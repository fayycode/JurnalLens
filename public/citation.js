/**
 * Sitasi: membaca nama penulis, menulis daftar pustaka dalam tujuh gaya, dan kutipan di dalam teks.
 *
 * Bagian yang dicetak miring ditandai dengan karakter kendali, supaya satu pembuat sitasi bisa dipakai
 * untuk teks biasa (`toPlain`) maupun Word dan HTML (`toRuns`).
 */
const ITALIC_ON = '\u0001';
const ITALIC_OFF = '\u0002';
const italic = (text) => (text ? `${ITALIC_ON}${text}${ITALIC_OFF}` : '');

export const toPlain = (rich) => rich.replace(/[\u0001\u0002]/g, '');

/** → [{ text, italic }] */
export const toRuns = (rich) =>
  rich.split(/(\u0001[^\u0002]*\u0002)/).filter(Boolean).map((part) => ({ text: toPlain(part), italic: part.startsWith(ITALIC_ON) }));

// ---------- Nama penulis ----------

const PARTICLES = new Set(['van', 'von', 'der', 'den', 'de', 'del', 'della', 'di', 'da', 'dos', 'das', 'du', 'la', 'le', 'ter', 'ten', 'al', 'el', 'ibn']);
const SUFFIX = /^(jr|sr|ii|iii|iv)\.?$/i;
const GROUP = /\b(kementerian|badan|dinas|direktorat|universitas|university|organi[sz]ation|organisasi|consortium|committee|institut|institute|association|collaboration|society|council|ministry|group|centre|center)\b/i;
/** Gelar di belakang nama: "S.Kom", "M.Pd.I", "Ph.D", "Dr". Inisial biasa ("J.K.") bukan gelar. */
const DEGREE = /^(?:(?:[SM]|Ph|Dr|Drs|Dra|Sp|Ed|A)\.\s?[A-Z][\w.]*[a-z][\w.]*|Ph\.?\s?D\.?|M\.?\s?Sc\.?|S\.E\.?|M\.M\.?|S\.H\.?|M\.H\.?|S\.T\.?|M\.T\.?|M\.A\.?|B\.A\.?|MBA|Dr\.?)$/;
const TITLE = /^(?:(?:prof|dr|drs|dra|ir)\.\s*)+/i;

/** Nama tampilan → nama belakang dan depan. Lembaga tidak dibelah. */
export function parsePerson(raw) {
  const parts = String(raw || '').replace(/\s+/g, ' ').trim().split(/\s*,\s*/).filter(Boolean);
  // "Lee, S.E." berisi inisial, sedangkan "Dewi Lestari, S.E." dan "Dewi, S.E., M.M." berisi gelar.
  const isInitials = parts.length === 2 && !parts[0].includes(' ') && /^(\p{Lu}\.?)+$/u.test(parts[1]);
  const [name = '', ...rest] = parts.filter((part, i) => i === 0 || isInitials || !DEGREE.test(part));
  if (GROUP.test(name)) return { given: '', family: name, isGroup: true };
  const suffix = rest.find((part) => SUFFIX.test(part)) || '';
  const inverted = rest.find((part) => !SUFFIX.test(part));
  if (inverted) return { given: [inverted, suffix].filter(Boolean).join(', '), family: name.replace(TITLE, '') };

  const words = name.replace(TITLE, '').split(' ').filter(Boolean);
  const ending = words.length > 1 && SUFFIX.test(words.at(-1)) ? words.pop() : suffix;
  // "Smith J" atau "Smith J.": huruf tunggal di belakang adalah inisial, bukan nama keluarga.
  const initials = [];
  while (words.length > 1 && /^\p{Lu}\.?$/u.test(words.at(-1))) initials.unshift(words.pop());
  let start = initials.length ? 0 : words.length - 1;
  while (start > 1 && PARTICLES.has(words[start - 1].toLowerCase())) start--;
  const given = initials.length ? initials.join(' ') : words.slice(0, start).join(' ');
  const family = words.slice(start).join(' ');
  // OJS mewajibkan dua kolom nama, jadi pemilik nama tunggal tercatat "Sutini Sutini".
  const isDoubled = given.toLowerCase() === family.toLowerCase();
  return { given: [isDoubled ? '' : given, ending].filter(Boolean).join(', '), family };
}

const people = (authors) => (authors || []).map(parsePerson).filter((p) => p.family);

/** "Vincent Jan-Paul, Jr." → "V. J.-P., Jr." */
function initialsOf(given) {
  const [names, suffix] = given.split(', ');
  const short = names
    .replace(/\.(?=\p{L})/gu, '. ')
    .split(/\s+/)
    .map((word) => word.split('-').map((part) => part.match(/\p{L}/u)?.[0]).filter(Boolean).map((letter) => `${letter.toUpperCase()}.`).join('-'))
    .filter(Boolean)
    .join(' ');
  return [short, suffix].filter(Boolean).join(', ');
}

const inverted = (p, given = p.given) => (given ? `${p.family}, ${given}` : p.family);
/** Urutan biasa: "Martin King, Jr." */
function natural(p, shorten = false) {
  const given = shorten ? initialsOf(p.given) : p.given;
  if (!given) return p.family;
  const [names, suffix] = given.split(', ');
  return `${names} ${p.family}${suffix ? ` ${suffix}` : ''}`;
}

// ---------- Gaya daftar pustaka ----------

const NO_AUTHOR = 'Anonim';
const yearText = (a, mark = '') => (a.year ? `${a.year}${mark}` : `n.d.${mark && `-${mark}`}`);
const isWeb = (url) => /^https?:\/\//i.test(url || '');
const endDot = (text) => (/[.!?]$/.test(toPlain(String(text)).trim()) ? String(text).trim() : `${String(text).trim()}.`);
const titleOf = (a) => String(a.title || '').trim();
const undotted = (a) => titleOf(a).replace(/\.+$/, '');
const pagesOf = (a) => String(a.pages || '').replace(/(\d)\s*-+\s*(?=\w)/, '$1–');
const joinParts = (parts) => parts.filter(Boolean).join(', ');

function formatApa(a, { mark } = {}) {
  const list = people(a.authors).map((p) => inverted(p, initialsOf(p.given)));
  const authors =
    list.length > 20 ? `${list.slice(0, 19).join(', ')}, … ${list.at(-1)}` : list.length > 1 ? `${list.slice(0, -1).join(', ')}, & ${list.at(-1)}` : list[0] || NO_AUTHOR;
  const volume = a.volume ? `${italic(a.volume)}${a.issue ? `(${a.issue})` : ''}` : a.issue ? `(${a.issue})` : '';
  const source = joinParts([italic(a.journal), volume, pagesOf(a)]);
  const link = a.doi ? `https://doi.org/${a.doi}` : isWeb(a.url) ? a.url : '';
  return [`${authors} (${yearText(a, mark)}).`, endDot(titleOf(a)), source && endDot(source), link].filter(Boolean).join(' ');
}

function formatMla(a) {
  const list = people(a.authors);
  const first = list.length ? inverted(list[0]) : NO_AUTHOR;
  const authors = list.length > 2 ? `${first}, et al.` : list.length === 2 ? `${first}, and ${natural(list[1])}` : first;
  const source = joinParts([italic(a.journal), a.volume && `vol. ${a.volume}`, a.issue && `no. ${a.issue}`, a.year, a.pages && `pp. ${pagesOf(a)}`]);
  return [endDot(authors), `"${endDot(titleOf(a))}"`, source && endDot(source), a.doi && `https://doi.org/${a.doi}.`].filter(Boolean).join(' ');
}

function formatChicago(a, { mark } = {}) {
  const list = people(a.authors).map((p, i) => (i ? natural(p) : inverted(p)));
  const authors = list.length > 1 ? `${list.slice(0, -1).join(', ')}, and ${list.at(-1)}` : list[0] || NO_AUTHOR;
  const place = `${joinParts([[italic(a.journal), a.volume].filter(Boolean).join(' '), a.issue && `no. ${a.issue}`])}${a.pages ? `: ${pagesOf(a)}` : ''}`;
  return [endDot(authors), endDot(yearText(a, mark)), `"${endDot(titleOf(a))}"`, place && endDot(place.replace(/^: /, '')), a.doi && `https://doi.org/${a.doi}.`].filter(Boolean).join(' ');
}

function formatHarvard(a, { mark } = {}) {
  const list = people(a.authors).map((p) => inverted(p, initialsOf(p.given)));
  const authors = list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0] || NO_AUTHOR;
  const volume = `${a.volume || ''}${a.issue ? `(${a.issue})` : ''}`;
  const source = joinParts([`'${undotted(a)}'`, italic(a.journal), volume, a.pages && `pp. ${pagesOf(a)}`]);
  return [`${authors} (${yearText(a, mark)})`, `${source}.`, a.doi && `doi: ${a.doi}.`].filter(Boolean).join(' ');
}

function formatIeee(a) {
  const list = people(a.authors).map((p) => natural(p, true));
  const authors = list.length > 6 ? `${list[0]} et al.` : list.length > 2 ? `${list.slice(0, -1).join(', ')}, and ${list.at(-1)}` : list.join(' and ') || NO_AUTHOR;
  const source = joinParts([italic(a.journal), a.volume && `vol. ${a.volume}`, a.issue && `no. ${a.issue}`, a.pages && `pp. ${pagesOf(a)}`, a.year, a.doi && `doi: ${a.doi}`]);
  const title = undotted(a);
  const comma = /[?!]$/.test(title) ? '' : ',';
  return `${authors}, "${title}${source ? `${comma}" ${source}.` : `${comma && '.'}"`}`;
}

const TEX = { '\\': '\\textbackslash{}', '~': '\\textasciitilde{}', '^': '\\textasciicircum{}' };
const tex = (text) => String(text).replace(/[\\~^&%$#_{}]/g, (c) => TEX[c] || `\\${c}`);

function bibtexKey(a, index) {
  const family = (people(a.authors)[0]?.family || 'paper').normalize('NFKD').replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'paper';
  return `${family}${a.year || 'nd'}${index}`;
}

function formatBibtex(a, { index = 1, isRetracted = false } = {}) {
  const authors = people(a.authors).map((p) => {
    const [names, suffix] = p.given.split(', ');
    return p.isGroup ? `{${tex(p.family)}}` : [p.family, suffix, names].filter(Boolean).map(tex).join(', ');
  });
  const fields = [
    ['title', tex(titleOf(a))],
    ['author', authors.join(' and ')],
    ['journal', tex(a.journal || '')],
    ['year', a.year],
    ['volume', a.volume],
    ['number', a.issue],
    ['pages', a.pages && String(a.pages).replace(/\s*[-–]+\s*/, '--')],
    ['issn', a.issn],
    ['doi', a.doi],
    ['url', a.doi ? `https://doi.org/${a.doi}` : isWeb(a.url) ? a.url : ''],
    ['note', isRetracted && 'Artikel ini sudah ditarik (retracted)'],
  ];
  return `@article{${bibtexKey(a, index)},\n${fields.filter(([, value]) => value).map(([name, value]) => `  ${name} = {${value}},`).join('\n')}\n}`;
}

function formatRis(a, { isRetracted = false } = {}) {
  const [first, last] = String(a.pages || '').split(/[-–]/).map((p) => p.trim()).filter(Boolean);
  const rows = [
    ['TY', 'JOUR'],
    ['TI', titleOf(a)],
    ...people(a.authors).map((p) => ['AU', inverted(p)]),
    ['JO', a.journal],
    ['PY', a.year],
    ['VL', a.volume],
    ['IS', a.issue],
    ['SP', first],
    ['EP', last],
    ['SN', a.issn],
    ['DO', a.doi],
    ['UR', a.doi ? `https://doi.org/${a.doi}` : isWeb(a.url) ? a.url : ''],
    ...(a.keywords || []).slice(0, 6).map((k) => ['KW', k]),
    ['N1', isRetracted && 'Artikel ini sudah ditarik (retracted)'],
  ];
  return `${rows.filter(([, value]) => value).map(([tag, value]) => `${tag}  - ${value}`).join('\n')}\nER  -`;
}

const TEXT = { ext: 'txt', mime: 'text/plain;charset=utf-8' };
export const CITE_STYLES = [
  { key: 'apa', label: 'APA 7', format: formatApa, ...TEXT },
  { key: 'mla', label: 'MLA 9', format: formatMla, ...TEXT },
  { key: 'chicago', label: 'Chicago', format: formatChicago, ...TEXT },
  { key: 'harvard', label: 'Harvard', format: formatHarvard, ...TEXT },
  { key: 'ieee', label: 'IEEE', format: formatIeee, ...TEXT },
  { key: 'bibtex', label: 'BibTeX', ext: 'bib', mime: 'application/x-bibtex;charset=utf-8', format: formatBibtex, isData: true },
  { key: 'ris', label: 'RIS', ext: 'ris', mime: 'application/x-research-info-systems;charset=utf-8', format: formatRis, isData: true },
];
export const citeStyle = (key) => CITE_STYLES.find((s) => s.key === key) || CITE_STYLES[0];

/** Satu sitasi sebagai teks biasa. */
export const cite = (article, key, options) => toPlain(citeStyle(key).format(article, options));

// ---------- Kutipan di dalam teks ----------

/** Berapa nama yang ditulis sebelum memakai "et al." */
const NAMES_SHOWN = { apa: 2, mla: 2, chicago: 3, harvard: 3, ieee: 2 };

/** `shown` menambah jumlah nama dan `isFull` memakai inisial, untuk membedakan rujukan yang mirip. */
function nameLabel(authors, style, { shown = 1, isFull = false, and = 'and' } = {}) {
  const names = authors.map((p, i) => (isFull && i === 0 ? natural(p, true) : p.family));
  if (!names.length) return NO_AUTHOR;
  if (names.length === 1) return names[0];
  if (names.length <= Math.max(NAMES_SHOWN[style], shown)) {
    const comma = names.length > 2 && style !== 'harvard' ? ',' : '';
    return `${names.slice(0, -1).join(', ')}${comma} ${and} ${names.at(-1)}`;
  }
  return `${names.slice(0, shown).join(', ')}${shown > 1 ? ',' : ''} et al.`;
}

const fold = (text) => text.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '');

/**
 * Daftar pustaka lengkap: diurutkan, dengan pembeda untuk rujukan yang kutipannya akan sama.
 * → [{ article, rich, paren, narrative }]; `rich` dibaca dengan toPlain atau toRuns.
 */
export function bibliography(articles, key) {
  const { format } = citeStyle(key);
  const entries = articles.map((article) => ({ article, authors: people(article.authors), shown: 1, isFull: false, mark: '' }));
  const orderKey = (e) => fold(e.authors.map((p) => `${p.family} ${initialsOf(p.given)}`).join(' ') || NO_AUTHOR);
  if (key !== 'ieee') {
    for (const e of entries) e.order = orderKey(e);
    entries.sort((a, b) => a.order.localeCompare(b.order, 'id') || (a.article.year || 9999) - (b.article.year || 9999) || titleOf(a.article).localeCompare(titleOf(b.article), 'id'));
  }

  if (key === 'mla') {
    // MLA tidak memakai tahun, jadi rujukan yang mirip dibedakan dengan potongan judulnya.
    for (const e of entries) {
      const isAlone = entries.every((o) => o === e || nameLabel(o.authors, key) !== nameLabel(e.authors, key));
      if (!isAlone) e.hint = `, "${undotted(e.article).split(/\s+/).slice(0, 4).join(' ').replace(/[^\p{L}\p{N}]+$/u, '')}"`;
    }
  } else if (key !== 'ieee') {
    // Penulis dan tahunnya sama persis: 2023a, 2023b.
    for (const e of entries) {
      const twins = entries.filter((o) => o.order === e.order && o.article.year === e.article.year);
      if (twins.length > 1) e.mark = String.fromCharCode(97 + (twins.indexOf(e) % 26));
    }
    // Nama belakangnya sama tetapi orangnya lain: pakai inisial, lalu tambah nama penulis berikutnya.
    const isAmbiguous = (e, other) => other.order !== e.order && other.article.year === e.article.year && nameLabel(other.authors, key, other) === nameLabel(e.authors, key, e);
    for (let round = 0; round < 6; round++) {
      const clashes = entries.filter((e) => entries.some((other) => isAmbiguous(e, other)));
      if (!clashes.length) break;
      for (const e of clashes) {
        const hasNamesake = clashes.some((o) => o !== e && fold(o.authors[0]?.family || '') === fold(e.authors[0]?.family || '') && initialsOf(o.authors[0]?.given || '') !== initialsOf(e.authors[0]?.given || ''));
        e.next = hasNamesake && !e.isFull ? { isFull: true } : { shown: e.shown + 1 };
      }
      for (const e of clashes) Object.assign(e, e.next);
    }
  }

  return entries.map((e, i) => {
    const { article, authors, mark } = e;
    const inside = nameLabel(authors, key, { ...e, and: key === 'apa' ? '&' : 'and' });
    const running = nameLabel(authors, key, { ...e, and: 'dan' });
    const year = yearText(article, mark);
    const [paren, narrative] = {
      mla: [`(${inside}${e.hint || ''})`, `${running}${e.hint ? ` (${e.hint.slice(2)})` : ''}`],
      chicago: [`(${inside} ${year})`, `${running} (${year})`],
      ieee: [`[${i + 1}]`, `${running} [${i + 1}]`],
    }[key] || [`(${inside}, ${year})`, `${running} (${year})`];
    return { article, rich: `${key === 'ieee' ? `[${i + 1}] ` : ''}${format(article, { mark })}`, paren, narrative };
  });
}
