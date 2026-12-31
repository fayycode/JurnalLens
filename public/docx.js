/**
 * Membuat berkas Word (.docx) di browser, tanpa pustaka tambahan.
 *
 * Berkas .docx adalah ZIP berisi XML. Isinya di sini sederhana: judul, paragraf, dan tabel,
 * dengan Times New Roman 12 seperti kebanyakan pedoman skripsi.
 */
export const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const encoder = new TextEncoder();

// ---------- ZIP (tanpa kompresi) ----------

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** Angka little-endian: pasangan [nilai, jumlah byte]. */
const pack = (...fields) => Uint8Array.from(fields.flatMap(([value, size]) => Array.from({ length: size }, (_, i) => (value >>> (8 * i)) & 255)));

function zip(files) {
  const parts = [];
  const directory = [];
  let offset = 0;
  const DATE = 0x21; // 1 Januari 1980, tanggal paling awal di format ZIP
  for (const [name, text] of files) {
    const path = encoder.encode(name);
    const data = encoder.encode(text);
    const shared = [[20, 2], [0, 2], [0, 2], [0, 2], [DATE, 2], [crc32(data), 4], [data.length, 4], [data.length, 4], [path.length, 2], [0, 2]];
    const header = pack([0x04034b50, 4], ...shared);
    parts.push(header, path, data);
    directory.push(pack([0x02014b50, 4], [20, 2], ...shared, [0, 2], [0, 2], [0, 2], [0, 4], [offset, 4]), path);
    offset += header.length + path.length + data.length;
  }
  const size = directory.reduce((sum, part) => sum + part.length, 0);
  return [...parts, ...directory, pack([0x06054b50, 4], [0, 2], [0, 2], [files.length, 2], [files.length, 2], [size, 4], [offset, 4], [0, 2])];
}

// ---------- Isi dokumen ----------

// XML tidak menerima karakter kendali, yang kadang terbawa dari abstrak hasil salin-tempel.
const escapeXml = (text) =>
  String(text ?? '')
    .replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
    .replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function run({ text, italic, bold }, size) {
  const style = `${bold ? '<w:b/>' : ''}${italic ? '<w:i/>' : ''}${size ? `<w:sz w:val="${size * 2}"/>` : ''}`;
  const lines = String(text ?? '').split(/\r?\n/).map((line) => `<w:t xml:space="preserve">${escapeXml(line)}</w:t>`);
  return `<w:r>${style && `<w:rPr>${style}</w:rPr>`}${lines.join('<w:br/>')}</w:r>`;
}

const CM = 567; // 1 cm dalam twip
const asRuns = (content) => (Array.isArray(content) ? content : [{ text: content }]);

function paragraph(content, { align, hanging, after = 0, size } = {}) {
  const indent = hanging ? `<w:ind w:left="${Math.round(1.27 * CM)}" w:hanging="${Math.round(1.27 * CM)}"/>` : '';
  return `<w:p><w:pPr><w:spacing w:before="0" w:after="${after}"/>${indent}${align ? `<w:jc w:val="${align}"/>` : ''}</w:pPr>${asRuns(content).map((r) => run(r, size)).join('')}</w:p>`;
}

function table({ columns, rows }, width) {
  const total = columns.reduce((sum, c) => sum + c.width, 0);
  const widths = columns.map((c) => Math.round((c.width / total) * width));
  const cell = (content, i, options) => `<w:tc><w:tcPr><w:tcW w:w="${widths[i]}" w:type="dxa"/></w:tcPr>${paragraph(content, { size: 10, ...options })}</w:tc>`;
  const border = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((side) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="000000"/>`).join('');
  return `<w:tbl><w:tblPr><w:tblW w:w="${width}" w:type="dxa"/><w:tblBorders>${border}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="40" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="40" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr>
<w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>
<w:tr><w:trPr><w:cantSplit/><w:tblHeader/></w:trPr>${columns.map((c, i) => cell([{ text: c.label, bold: true }], i, { align: 'center' })).join('')}</w:tr>
${rows.map((row) => `<w:tr>${row.map((content, i) => cell(content, i, columns[i].align && { align: columns[i].align })).join('')}</w:tr>`).join('\n')}</w:tbl>${paragraph('')}`;
}

const MAIN = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006';
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

/**
 * @param blocks { heading } | { text, hanging } | { table: { columns: [{ label, width, align }], rows } }.
 *   Isi paragraf dan sel berupa teks, atau daftar { text, italic, bold }.
 */
export function createDocx({ blocks, isLandscape = false }) {
  const [short, long] = [Math.round(21 * CM), Math.round(29.7 * CM)]; // A4
  const [width, height] = isLandscape ? [long, short] : [short, long];
  const margin = 3 * CM;
  const body = blocks
    .map((block) => {
      if (block.heading) return paragraph([{ text: block.heading, bold: true }], { align: 'center', after: 240 });
      if (block.table) return table(block.table, width - 2 * margin);
      return paragraph(block.text, { hanging: block.hanging, after: 160 });
    })
    .join('\n');
  const files = [
    ['[Content_Types].xml', `${XML}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="${DOCX_MIME}.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`],
    ['_rels/.rels', `${XML}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${OFFICE}/officeDocument" Target="word/document.xml"/></Relationships>`],
    ['word/_rels/document.xml.rels', `${XML}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${OFFICE}/styles" Target="styles.xml"/></Relationships>`],
    ['word/styles.xml', `${XML}<w:styles xmlns:w="${MAIN}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="24"/><w:lang w:val="id-ID"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>`],
    ['word/document.xml', `${XML}<w:document xmlns:w="${MAIN}"><w:body>${body}<w:sectPr><w:pgSz w:w="${width}" w:h="${height}"${isLandscape ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="${margin}" w:right="${margin}" w:bottom="${margin}" w:left="${margin}" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`],
  ];
  return new Blob(zip(files), { type: DOCX_MIME });
}
