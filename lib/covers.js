/**
 * Mencari gambar asli (sampul jurnal/buku, atau logo bila sampul tidak ada) dari sumber publik,
 * lalu menyimpannya di cache disk supaya browser memuatnya dari server sendiri.
 *
 * Urutan: sampul penerbit → sampul edisi di situs jurnal (OJS dll.) → Wikipedia → logo jurnal →
 * logo penerbit/institusi → ikon situs.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createLimiter, getJson, getPage, safeGet } from './http.js';
import { CACHE_DIR, isServerless } from './storage.js';

const COVER_DIR = path.join(CACHE_DIR, 'covers');
const FOUND_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const FALLBACK_TTL_MS = 3 * 24 * 60 * 60 * 1000; // logo: coba lagi nanti, mungkin situsnya sedang lambat
const MISSING_TTL_MS = 6 * 60 * 60 * 1000;
const RESOLVE_DEADLINE_MS = 20_000;
const LAST_RESORT_DEADLINE_MS = 8_000;
const IMAGE_TIMEOUT_MS = 9_000;
const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
const MAX_PARALLEL = 28;

// Gambar generik yang bukan milik jurnalnya.
const PLACEHOLDER_MD5 = new Set([
  '4b30b6f0074d64c217510512b9c5f292', // Springer: sampul tidak tersedia
  'e89e0e364e83c0ecfba5da41007c9a2c', // Google Books: sampul tidak tersedia
  '95fb8d75a6ca10ee393694a3008c364a', // ikon bawaan OJS (PKP)
  '38aa930e2cd559868d5b97aae7e7e2bb', // ikon bawaan OJS (PKP), versi .ico
  '8022c2f4a9e56b9b4a2b527feb21550b', // ikon dokumen kosong
]);

const withSlot = createLimiter(MAX_PARALLEL);

// ---------- Validasi gambar ----------

function jpegSize(buf) {
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) {
      i++;
      continue;
    }
    const marker = buf[i + 1];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) };
    }
    if (marker === 0xff || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) {
      i += marker === 0xff ? 1 : 2;
      continue;
    }
    i += 2 + buf.readUInt16BE(i + 2);
  }
  return null;
}

/** Jenis gambar ditentukan dari isi berkas, bukan dari header situs asal. */
export function inspectImage(buf) {
  if (!buf || buf.length < 32) return null;
  if (buf.readUInt32BE(0) === 0x89504e47) {
    return { type: 'image/png', width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    const size = jpegSize(buf);
    return size && { type: 'image/jpeg', ...size };
  }
  if (buf.toString('latin1', 0, 4) === 'GIF8') {
    return { type: 'image/gif', width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
  }
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') {
    const format = buf.toString('latin1', 12, 16);
    if (format === 'VP8X') {
      return { type: 'image/webp', width: buf.readUIntLE(24, 3) + 1, height: buf.readUIntLE(27, 3) + 1 };
    }
    if (format === 'VP8L') {
      const bits = buf.readUInt32LE(21);
      return { type: 'image/webp', width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
    return { type: 'image/webp', width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
  }
  const head = buf.toString('utf8', 0, 1024);
  if (/<svg[\s>]/i.test(head) && !/<html[\s>]/i.test(head)) {
    const box = head.match(/viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i);
    return { type: 'image/svg+xml', width: Number(box?.[1]) || 100, height: Number(box?.[2]) || 100, vector: true };
  }
  return null;
}

async function tryImage(url, wanted, signal, source) {
  if (!/^https?:\/\//i.test(url || '')) return null;
  try {
    const res = await safeGet(url, { signal, timeout: IMAGE_TIMEOUT_MS, accept: 'image/*', maxBytes: MAX_IMAGE_BYTES });
    const info = res && inspectImage(res.body);
    if (!info || PLACEHOLDER_MD5.has(createHash('md5').update(res.body).digest('hex'))) return null;

    const ratio = info.width / info.height;
    if (!info.vector && Math.min(info.width, info.height) < (wanted === 'cover' ? 60 : 16)) return null;
    // Sampul harus berbentuk halaman; gambar melebar diperlakukan sebagai logo.
    const kind = wanted === 'cover' && ratio >= 0.5 && ratio <= 1.05 ? 'cover' : ratio > 2.4 ? 'banner' : 'logo';
    return { body: res.body, type: info.type, kind, source };
  } catch {
    return null;
  }
}

async function firstImage(candidates, signal) {
  for (const [url, wanted, source] of candidates) {
    if (signal.aborted) return null;
    const image = await tryImage(url, wanted, signal, source);
    if (image) return image;
  }
  return null;
}

// ---------- Kandidat per sumber ----------

const compactIsbn = (value) => String(value || '').replace(/[^0-9Xx]/g, '');
const compactIssn = (value) => String(value || '').replace(/[^0-9Xx]/g, '').toUpperCase();

export function isbnFromDoi(doi) {
  const match = String(doi || '').match(/97[89](?:-?\d){10}/);
  return match ? compactIsbn(match[0]) : '';
}

function springerCover(kind, id) {
  return `https://media.springernature.com/w316/springer-static/cover-hires/${kind}/${id}`;
}

function springerJournalId({ doi, home }) {
  return (
    String(doi).match(/^10\.(?:1007|1038|1186|1057|1365|1140)\/s(\d{5})-/i)?.[1] ||
    String(home).match(/(?:springer|springeropen|biomedcentral)\.com\/journal\/(\d+)/i)?.[1] ||
    ''
  );
}

/** Menilai <img>/<meta> pada halaman jurnal: sampul asli di atas, logo di bawah. */
export function extractPageImages($, pageUrl) {
  const found = new Map();
  const add = (raw, wanted, score) => {
    if (!raw || /^data:/i.test(raw)) return;
    try {
      const url = new URL(raw.trim(), pageUrl).href;
      if (!found.has(url) || found.get(url).score < score) found.set(url, { url, wanted, score });
    } catch {
      /* URL rusak dilewati */
    }
  };

  $('img').each((_, el) => {
    const src = $(el).attr('data-src') || $(el).attr('src') || '';
    const hint = `${src} ${$(el).attr('class') || ''} ${$(el).attr('id') || ''} ${$(el).attr('alt') || ''}`;
    if (/journalThumbnail/i.test(src)) add(src, 'cover', 100);
    else if (/cover_issue|cover-hires\/journal|springer-static\/cover/i.test(src)) add(src, 'cover', 95);
    else if (/coverImage|submission_|article_\d+_cover/i.test(src)) return;
    else if (/(^|[^a-z])(cover|sampul)([^a-z]|$)/i.test(hint)) add(src, 'cover', 80);
    else if (/pageHeaderLogoImage|homepageImage|homeHeader/i.test(src)) add(src, 'logo', 45);
    else if (/logo/i.test(hint) && !/crossref|scopus|sinta|garuda|doaj|google|scholar|mendeley|turnitin|orcid|creative|footer|grammarly|ojs|pkp|dimensions|issn/i.test(hint)) {
      add(src, 'logo', 35);
    }
  });

  const ogImage = $('meta[property="og:image"], meta[name="og:image"]').first().attr('content');
  if (/cover/i.test(ogImage || '')) add(ogImage, 'cover', 90);
  else if (/logo/i.test(ogImage || '')) add(ogImage, 'logo', 50);
  $('link[rel="apple-touch-icon"], link[rel="apple-touch-icon-precomposed"]').each((_, el) => add($(el).attr('href'), 'logo', 20));
  $('link[rel="icon"], link[rel="shortcut icon"]').each((_, el) => {
    const size = Number.parseInt($(el).attr('sizes') || '0', 10) || 0;
    add($(el).attr('href'), 'logo', 5 + Math.min(size, 192) / 20);
  });

  return [...found.values()].sort((a, b) => b.score - a.score);
}

const toCandidates = (images, wanted, source) =>
  images.filter((i) => i.wanted === wanted).slice(0, 4).map((i) => [i.url, wanted, source]);

function ojsHome(url) {
  return String(url || '').match(/^(https?:\/\/.*?\/index\.php\/[^/?#]+)/i)?.[1] || '';
}

/** Situs jurnal: beranda dulu, lalu arsip edisi OJS bila beranda tidak memajang sampul. */
async function siteImages(startUrl, signal) {
  const page = await getPage(startUrl, signal);
  if (!page) return { cover: null, logos: [] };
  const images = extractPageImages(page.$, page.url);
  let cover = await firstImage(toCandidates(images, 'cover', 'situs jurnal'), signal);
  if (cover?.kind === 'cover') return { cover, logos: [] };

  const extra = [];
  const base = ojsHome(page.url);
  if (base) extra.push(`${base}/issue/archive`);
  else if (/pkp|open journal systems|\/issue\/archive/i.test(page.html)) {
    const archive = page.$('a[href*="/issue/archive"]').first().attr('href');
    if (archive) extra.push(new URL(archive, page.url).href);
  }
  if (base && !/\/index\.php\/[^/]+\/?$/.test(page.url)) extra.unshift(base);

  for (const url of extra) {
    const next = await getPage(url, signal);
    if (!next) continue;
    const more = extractPageImages(next.$, next.url);
    images.push(...more);
    const found = await firstImage(toCandidates(more, 'cover', 'situs jurnal'), signal);
    if (found?.kind === 'cover') return { cover: found, logos: [] };
    cover ||= found;
  }

  images.sort((a, b) => b.score - a.score);
  // Gambar berlabel "cover" yang ternyata melebar tetap berguna sebagai logo.
  return { cover: null, logos: toCandidates(images, 'logo', 'logo situs jurnal'), wide: cover };
}

async function wikipediaImages(issns, signal) {
  const values = issns.filter((i) => /^\d{4}-\d{3}[\dX]$/.test(i)).map((i) => `"${i}"`).join(' ');
  if (!values) return { cover: null, logos: [] };
  const query = `SELECT ?logo ?art WHERE { VALUES ?issn { ${values} } ?i wdt:P236 ?issn.
    OPTIONAL { ?i wdt:P154 ?logo } OPTIONAL { ?art schema:about ?i; schema:isPartOf <https://en.wikipedia.org/> } } LIMIT 5`;
  const data = await getJson(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(query)}`, signal);
  const rows = data?.results?.bindings || [];
  const logos = rows
    .map((r) => r.logo?.value)
    .filter(Boolean)
    .map((u) => [`${u.replace(/^http:/, 'https:')}?width=300`, 'logo', 'Wikimedia']);

  const article = rows.find((r) => r.art)?.art.value;
  if (!article) return { cover: null, logos };
  const title = decodeURIComponent(article.split('/wiki/')[1] || '');
  const info = await getJson(
    `https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&prop=pageimages&piprop=thumbnail&pithumbsize=400&pilicense=any&redirects=1&titles=${encodeURIComponent(title)}`,
    signal
  );
  const image = await tryImage(info?.query?.pages?.[0]?.thumbnail?.source, 'cover', signal, 'Wikipedia');
  if (image?.kind === 'cover') return { cover: image, logos };
  return { cover: null, logos, wide: image };
}

/** Ikon situs, lalu ikon domain induknya (mis. jurnal.kampus.ac.id → kampus.ac.id). */
function siteIcons(url) {
  let labels;
  try {
    labels = new URL(url).hostname.split('.');
  } catch {
    return [];
  }
  if (/(^|\.)(doi\.org|openalex\.org|handle\.net)$/i.test(labels.join('.'))) return [];
  const minLabels = /^(ac|co|go|or|web|sch|edu|gov|org|com|net)$/i.test(labels.at(-2)) ? 3 : 2;
  const domains = [];
  for (; labels.length >= minLabels; labels = labels.slice(1)) domains.push(labels.join('.'));
  domains.push(`www.${domains.at(-1)}`);
  return [...new Set(domains)]
    .slice(-4)
    .map((d) => [`https://www.google.com/s2/favicons?domain=${encodeURIComponent(d)}&sz=256`, 'logo', 'ikon situs']);
}

async function resolveBook(item, signal) {
  const doiIsbn = isbnFromDoi(item.doi);
  if (doiIsbn && /^10\.1007\//.test(item.doi)) {
    const id = item.doi.match(/97[89][-\d]+/)[0];
    const image = await tryImage(springerCover('book', id), 'cover', signal, 'Springer');
    if (image) return image;
  }
  if (doiIsbn && /^10\.1017\//.test(item.doi)) {
    const page = await getPage(`https://www.cambridge.org/core/product/identifier/${doiIsbn}/type/book`, signal);
    const og = page?.$('meta[property="og:image"]').attr('content');
    if (/assets\.cambridge\.org/.test(og || '')) {
      const image = await tryImage(og, 'cover', signal, 'Cambridge');
      if (image) return image;
    }
  }

  const isbns = new Set(doiIsbn ? [doiIsbn] : []);
  if (item.doi) {
    const work = await getJson(`https://api.crossref.org/works/${encodeURIComponent(item.doi)}`, signal);
    for (const isbn of work?.message?.ISBN || []) isbns.add(compactIsbn(isbn));
  }
  for (const isbn of [...isbns].slice(0, 4)) {
    const [google, openLibrary] = await Promise.all([
      tryImage(`https://books.google.com/books/content?vid=ISBN${isbn}&printsec=frontcover&img=1&zoom=1`, 'cover', signal, 'Google Books'),
      tryImage(`https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg?default=false`, 'cover', signal, 'Open Library'),
    ]);
    if (google || openLibrary) return google || openLibrary;
  }
  return null;
}

/** Penerbit yang sampulnya tidak dipajang di beranda, tetapi alamatnya bisa disusun. */
async function publisherSiteCover(item, home, signal) {
  const mdpi = home.match(/mdpi\.com\/journal\/([a-z0-9_-]+)/i)?.[1];
  if (mdpi && item.volume && item.issue) {
    const file = `big_cover-${mdpi}-v${item.volume}-i${item.issue}.png`;
    return tryImage(`https://mdpi-res.com/data/covers/${mdpi}/${file}`, 'cover', signal, 'MDPI');
  }
  const nature = home.match(/nature\.com\/([a-z]+)\/?$/i)?.[1];
  if (nature) {
    const page = await getPage(`https://www.nature.com/${nature}/volumes`, signal);
    const id = page?.html.match(/journal_id(?:=|&#x3D;?|%3D)(\d+)/i)?.[1];
    if (id) return tryImage(springerCover('journal', id), 'cover', signal, 'Springer Nature');
  }
  return null;
}

async function resolveJournal(item, signal) {
  const source = item.sourceId
    ? await getJson(`https://api.openalex.org/sources/${item.sourceId}?select=issn,homepage_url`, signal)
    : null;
  const issns = [...new Set([item.issn, ...(source?.issn || [])].filter(Boolean))].slice(0, 4);
  const home = item.home || source?.homepage_url || '';

  const springerId = springerJournalId({ doi: item.doi, home });
  const direct = await firstImage(
    [
      ...(springerId ? [[springerCover('journal', springerId), 'cover', 'Springer Nature']] : []),
      ...issns.map((i) => [`https://ars.els-cdn.com/content/image/X${compactIssn(i)}.jpg`, 'cover', 'Elsevier']),
    ],
    signal
  );
  if (direct) return direct;

  const publisherCover = await publisherSiteCover(item, home, signal);
  if (publisherCover) return publisherCover;

  const [site, wiki] = await Promise.all([siteImages(home, signal), wikipediaImages(issns, signal)]);
  if (site.cover || wiki.cover) return site.cover || wiki.cover;

  // Beranda tidak tercatat atau gagal dibuka: coba dari halaman artikelnya.
  const articleUrl = item.landing || (item.doi ? `https://doi.org/${item.doi}` : '');
  let article = { cover: null, logos: [] };
  if (!site.logos.length && articleUrl) {
    article = await siteImages(ojsHome(articleUrl) || articleUrl, signal);
    if (article.cover) return article.cover;
  }

  return (
    wiki.wide ||
    site.wide ||
    article.wide ||
    firstImage([...wiki.logos, ...site.logos, ...article.logos], signal)
  );
}

/** Dijalankan dengan batas waktu sendiri, supaya situs lambat tidak menghabiskan jatah cadangan. */
async function resolveFallback(item, signal) {
  const source = item.sourceId
    ? await getJson(`https://api.openalex.org/sources/${item.sourceId}?select=homepage_url,host_organization`, signal)
    : null;
  // Logo penerbit/kampus lebih tajam daripada ikon situs yang sering hanya 16px.
  const host = await hostLogo(source, signal);
  if (host) return host;
  const sites = [item.home || source?.homepage_url, item.landing, await doiTarget(item.doi, signal)];
  return firstImage(sites.flatMap(siteIcons), signal);
}

/** Alamat tujuan DOI tanpa membuka situsnya, karena situs itu bisa lambat atau menolak dibaca. */
async function doiTarget(doi, signal) {
  if (!doi) return '';
  const data = await getJson(`https://doi.org/api/handles/${encodeURI(doi)}?type=URL`, signal);
  return data?.values?.[0]?.data?.value || '';
}

async function hostLogo(source, signal) {
  const host = source?.host_organization?.split('/').pop();
  if (!host) return null;
  const kind = host.startsWith('P') ? 'publishers' : 'institutions';
  const org = await getJson(`https://api.openalex.org/${kind}/${host}?select=image_thumbnail_url,homepage_url`, signal);
  return firstImage(
    [
      ...(org?.image_thumbnail_url ? [[org.image_thumbnail_url, 'logo', 'logo penerbit']] : []),
      ...siteIcons(org?.homepage_url),
    ],
    signal
  );
}

// ---------- Cache & antarmuka modul ----------

const text = (value, max = 600) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

function normalizeItem(raw) {
  const sourceId = text(raw?.sourceId, 20);
  return {
    key: text(raw?.key),
    journal: text(raw?.journal, 300),
    issn: text(raw?.issn, 12).toUpperCase(),
    doi: text(raw?.doi, 300),
    sourceId: /^S\d+$/.test(sourceId) ? sourceId : '',
    home: text(raw?.home),
    landing: text(raw?.landing),
    volume: /^\d{1,4}$/.test(raw?.volume) ? String(raw.volume) : '',
    issue: /^\d{1,3}$/.test(raw?.issue) ? String(raw.issue) : '',
  };
}

/** Buku punya sampul sendiri-sendiri; artikel berbagi sampul jurnalnya. */
function isBook(item) {
  return Boolean(isbnFromDoi(item.doi)) || (!item.issn && /ebooks?\b/i.test(item.journal));
}

function cacheIdentity(item) {
  if (isBook(item)) return `book:${isbnFromDoi(item.doi) || item.doi || item.landing}`;
  return `journal:${item.issn || item.sourceId || item.journal.toLowerCase() || item.landing}`;
}

const ttlFor = (kind) => (kind === 'cover' ? FOUND_TTL_MS : kind ? FALLBACK_TTL_MS : MISSING_TTL_MS);

const inflight = new Map();
const metaPath = (id) => path.join(COVER_DIR, `${id}.json`);
const bodyPath = (id) => path.join(COVER_DIR, `${id}.img`);

async function readMeta(id) {
  try {
    const meta = JSON.parse(await readFile(metaPath(id), 'utf8'));
    return Date.now() - meta.savedAt < ttlFor(meta.kind) ? meta : null;
  } catch {
    return null;
  }
}

async function resolveAndStore(id, item) {
  const signal = AbortSignal.timeout(RESOLVE_DEADLINE_MS);
  let image = null;
  try {
    if (isBook(item)) image = await resolveBook(item, signal);
    image ||= await resolveJournal(item, signal);
  } catch {
    /* satu sumber gagal tidak boleh menggagalkan daftar */
  }
  image ||= await resolveFallback(item, AbortSignal.timeout(LAST_RESORT_DEADLINE_MS)).catch(() => null);
  await mkdir(COVER_DIR, { recursive: true });
  if (image) await writeFile(bodyPath(id), image.body);
  const meta = image
    ? { kind: image.kind, type: image.type, source: image.source, savedAt: Date.now() }
    : { kind: null, savedAt: Date.now() };
  await writeFile(metaPath(id), JSON.stringify(meta));
  return meta;
}

export async function findCover(raw) {
  const item = normalizeItem(raw);
  const id = createHash('sha1').update(cacheIdentity(item)).digest('hex');
  let meta = await readMeta(id);
  if (!meta) {
    if (!inflight.has(id)) {
      inflight.set(id, withSlot(() => resolveAndStore(id, item)).finally(() => inflight.delete(id)));
    }
    meta = await inflight.get(id);
  }
  // Di Vercel gambarnya bisa diminta dari proses yang belum menyimpannya, jadi keterangan jurnalnya ikut dibawa.
  const query = isServerless ? `?item=${encodeURIComponent(JSON.stringify({ ...item, key: '' }))}` : '';
  return { key: item.key, url: meta.kind ? `/api/cover/${id}${query}` : null, kind: meta.kind, source: meta.source || null };
}

/** `rawItem` (JSON dari alamat gambar) dipakai untuk mencari ulang bila gambarnya tidak ada di sini. */
export async function readCover(id, rawItem) {
  if (!/^[0-9a-f]{40}$/.test(id)) return null;
  return (await readStored(id)) || (rawItem && (await findAgain(id, rawItem)) ? readStored(id) : null);
}

async function findAgain(id, rawItem) {
  try {
    const { url } = await findCover(JSON.parse(rawItem));
    return url?.startsWith(`/api/cover/${id}`);
  } catch {
    return false;
  }
}

async function readStored(id) {
  try {
    const meta = JSON.parse(await readFile(metaPath(id), 'utf8'));
    return meta.kind ? { type: meta.type, body: await readFile(bodyPath(id)) } : null;
  } catch {
    return null;
  }
}
