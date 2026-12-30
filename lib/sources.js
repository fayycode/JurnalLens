/**
 * Sumber jurnal tambahan: PubMed (lewat Europe PMC), ERIC, PLOS, Garuda, dan J-STAGE.
 *
 * Tiap sumber cukup menerjemahkan kueri dan metadatanya; saringan, relevansi, verifikasi jurnal,
 * dan pengiriman hasil ditangani `runSource`.
 */
import * as cheerio from 'cheerio';
import { normalizeDoi, normalizeIssn, resolveUrl, stripHtml } from './parsers.js';
import {
  buildMatchReasons,
  computeRelevance,
  fetchWithTimeout,
  parseListParam,
  passesPrecisionFilters,
  searchPhrases,
  sleep,
  tokenizeKeyword,
} from './providers.js';
import { attachVerificationToArticles } from './verification.js';

const PAGE_PAUSE_MS = 200;
const CROSSREF_BATCH = 40;

// ---------- Kerangka bersama ----------

const quoted = (text) => `"${String(text).replace(/["\\]/g, ' ').trim()}"`;
const anyOf = (clauses) => (clauses.length > 1 ? `(${clauses.join(' OR ')})` : clauses[0]);

/** Klausa pencarian: semua kata dari salah satu frasa (kata kunci asli atau terjemahannya) harus ada. */
const matchPhrases = (query, clauseFor) => {
  const clauses = query.phrases.filter((tokens) => tokens.length).map((tokens) => tokens.map(clauseFor).join(' AND '));
  return clauses.length > 1 ? [anyOf(clauses.map((c) => `(${c})`))] : clauses;
};

async function request(url, name, signal, accept = 'application/json') {
  const res = await fetchWithTimeout(url.toString(), { signal, headers: { Accept: accept } }, 18_000);
  if (!res.ok) throw new Error(`${name} mengembalikan error HTTP ${res.status}.`);
  return res;
}

function buildUrl(base, params) {
  const url = new URL(base);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') url.searchParams.set(key, String(value));
  }
  return url;
}

/** Melengkapi ISSN, sitasi, dan terbitan yang kosong dari Crossref. Mengembalikan artikel yang berubah. */
export async function fillFromCrossref(items, signal) {
  const targets = items.filter((i) => /^10\.\d{4,9}\/[^\s,]+$/.test(i.doi) && (!i.issn || i.citations === null));
  const changed = [];
  const found = new Map();
  for (let i = 0; i < targets.length; i += CROSSREF_BATCH) {
    const url = buildUrl('https://api.crossref.org/works', {
      filter: targets.slice(i, i + CROSSREF_BATCH).map((t) => `doi:${t.doi}`).join(','),
      select: 'DOI,ISSN,is-referenced-by-count,license,volume,issue,page',
      rows: CROSSREF_BATCH,
    });
    try {
      const data = await (await request(url, 'Crossref', signal)).json();
      for (const work of data.message?.items || []) found.set(work.DOI.toLowerCase(), work);
    } catch (err) {
      if (signal?.aborted) throw err;
      // Metadata tambahan boleh kosong; artikelnya tetap ditampilkan.
    }
  }
  for (const item of targets) {
    const work = found.get(item.doi.toLowerCase());
    if (!work) continue;
    item.issn ||= work.ISSN?.[0] || '';
    item.citations ??= work['is-referenced-by-count'] ?? null;
    item.volume ||= work.volume || '';
    item.issue ||= work.issue || '';
    item.pages ||= work.page || '';
    item.isOpenAccess ||= (work.license || []).some((l) => /creativecommons/i.test(l.URL || ''));
    changed.push(item);
  }
  return changed;
}

/**
 * @param source.fetchPage (page, query) => { items, total, last }; `last` menandai halaman terakhir.
 */
async function runSource(source, criteria) {
  const { keyword = '', journalName = '', limit, minQuality = 0, accept, upToDateMinYear, hideOutdated, signal, onProgress, onBatch } = criteria;
  const phrases = searchPhrases(criteria);
  const query = {
    phrases: phrases.map((phrase) => (phrase ? tokenizeKeyword(phrase) : [])),
    textIn: (language) => tokenizeKeyword(criteria.translation?.[language] || keyword).join(' '),
    issns: parseListParam(criteria.issns).map(normalizeIssn).filter(Boolean),
    journalName: journalName.trim(),
    yearFrom: hideOutdated ? Math.max(criteria.yearFrom || 0, upToDateMinYear) : criteria.yearFrom,
    yearTo: criteria.yearTo,
    signal,
  };
  const journalScoped = query.issns.length > 0 || Boolean(query.journalName);
  if (!query.phrases[0].length && (source.keywordOnly || !journalScoped)) {
    throw new Error(`${source.name} butuh kata kunci untuk mencari.`);
  }
  if (journalScoped && source.keywordOnly) {
    throw new Error(`${source.name} tidak bisa dibatasi ke jurnal tertentu. Hapus pilihan jurnalnya atau pakai sumber lain.`);
  }

  const filters = { ...criteria, keyword: keyword.trim(), journalScoped, conceptName: '', yearFrom: query.yearFrom };
  const results = [];
  const maxPages = Math.min(source.maxPages, Math.ceil((limit * (accept ? 5 : 2)) / source.pageSize));
  let total = null;

  for (let page = 1; page <= maxPages && results.length < limit; page++) {
    onProgress?.({ stage: 'fetch', message: `Mencari di ${source.name} halaman ${page}/${maxPages}…`, current: results.length, total: limit });
    const fetched = await source.fetchPage(page, query);
    const raw = fetched.items;
    total ??= fetched.total;
    if (!raw.length) break;

    // Crossref lambat (sekitar 5 detik), jadi di sini hanya untuk yang wajib: ISSN penentu mutu jurnal
    // dan saringan sitasi. Data lain dilengkapi server setelah hasilnya tampil.
    await fillFromCrossref(criteria.minCitations > 0 ? raw : raw.filter((i) => !i.issn), signal);
    const batch = [];
    for (const item of raw) {
      if (!passesPrecisionFilters(item, filters)) continue;
      const rel = computeRelevance(item, phrases);
      if (filters.keyword && !rel.hasAnyHit) continue;
      batch.push({ ...item, relevanceScore: rel.score, matchReasons: buildMatchReasons(item, filters, rel) });
    }
    batch.sort((a, b) => b.relevanceScore - a.relevanceScore);

    const room = limit - results.length;
    const candidates = minQuality > 0 || accept ? batch : batch.slice(0, room);
    const verified = await attachVerificationToArticles(candidates, { signal, upToDateMinYear });
    const take = verified.filter((a) => (a.qualityScore ?? 0) >= minQuality && (!accept || accept(a))).slice(0, room);
    if (take.length) {
      results.push(...take);
      onBatch?.(take);
    }
    onProgress?.({ stage: 'fetch', message: `Terkumpul ${results.length} artikel relevan dari ${source.name}.`, current: results.length, total: Math.min(limit, total ?? limit), totalAvailable: total });

    if (fetched.last ?? raw.length < source.pageSize) break;
    if (page < maxPages) await sleep(PAGE_PAUSE_MS, signal);
  }

  return {
    items: results,
    totalAvailable: total ?? results.length,
    resolvedJournal: query.journalName || query.issns.join(', '),
    note: !results.length && source.englishOnly && !criteria.translation ? `${source.name} hampir seluruhnya berbahasa Inggris. Coba kata kunci bahasa Inggris.` : null,
  };
}

function article(source, fields) {
  const doi = normalizeDoi(fields.doi || '');
  const landingUrl = fields.landingUrl || '';
  return {
    authors: [],
    year: null,
    date: fields.year ? String(fields.year) : '',
    journal: '',
    issn: '',
    volume: '',
    issue: '',
    pages: '',
    pdfUrl: '',
    abstract: '',
    keywords: [],
    citations: null,
    isOpenAccess: false,
    indexes: [],
    source,
    ...fields,
    title: stripHtml(fields.title || '') || 'Untitled',
    doi,
    url: doi ? `https://doi.org/${doi}` : landingUrl,
    landingUrl,
  };
}

// ---------- PubMed ----------

const pubmed = {
  name: 'PubMed',
  pageSize: 50,
  maxPages: 6,
  englishOnly: true,
  async fetchPage(page, query) {
    const clauses = [
      'SRC:MED',
      ...matchPhrases(query, (t) => `(TITLE:${quoted(t)} OR ABSTRACT:${quoted(t)})`),
      ...(query.issns.length ? [anyOf(query.issns.map((i) => `ISSN:${quoted(i)}`))] : query.journalName ? [`JOURNAL:${quoted(query.journalName)}`] : []),
      ...(query.yearFrom || query.yearTo ? [`PUB_YEAR:[${query.yearFrom || 1800} TO ${query.yearTo || 3000}]`] : []),
    ];
    const url = buildUrl('https://www.ebi.ac.uk/europepmc/webservices/rest/search', {
      query: clauses.join(' AND '),
      format: 'json',
      resultType: 'core',
      pageSize: this.pageSize,
      cursorMark: page === 1 ? '*' : query.cursor,
    });
    const data = await (await request(url, 'PubMed (Europe PMC)', query.signal)).json();
    query.cursor = data.nextCursorMark;
    const items = (data.resultList?.result || []).map((r) => {
      const info = r.journalInfo || {};
      // "IM" (Index Medicus) menandai jurnal yang lolos seleksi MEDLINE; PubMed sendiri lebih longgar.
      const isRetracted = [r.pubTypeList?.pubType].flat().includes('Retracted Publication');
      const inMedline = (r.subsetList?.subset || []).some((s) => s.code === 'IM');
      return article('pubmed', {
        id: `pubmed:${r.pmid || r.id}`,
        title: (r.title || '').replace(/\.$/, ''),
        authors: (r.authorList?.author || []).map((a) => [a.firstName, a.lastName].filter(Boolean).join(' ') || a.collectiveName || a.fullName).filter(Boolean),
        year: Number(r.pubYear) || null,
        date: r.firstPublicationDate || r.pubYear || '',
        journal: info.journal?.title || '',
        issn: info.journal?.issn || info.journal?.essn || '',
        volume: info.volume || '',
        issue: info.issue || '',
        pages: r.pageInfo || '',
        doi: r.doi,
        landingUrl: `https://pubmed.ncbi.nlm.nih.gov/${r.pmid || r.id}/`,
        pdfUrl: r.isOpenAccess === 'Y' && r.pmcid ? `https://europepmc.org/articles/${r.pmcid}?pdf=render` : '',
        abstract: stripHtml(String(r.abstractText || '').replace(/<\/h4>/gi, ': ')),
        keywords: (r.keywordList?.keyword || []).slice(0, 10),
        citations: typeof r.citedByCount === 'number' ? r.citedByCount : null,
        isOpenAccess: r.isOpenAccess === 'Y',
        indexes: [inMedline ? 'MEDLINE' : 'PubMed'],
        retraction: isRetracted ? { status: 'retracted', date: '', notice: '', reason: '' } : null,
      });
    });
    return { items, total: data.hitCount ?? null };
  },
};

// ---------- ERIC ----------

const eric = {
  name: 'ERIC',
  pageSize: 50,
  maxPages: 6,
  englishOnly: true,
  async fetchPage(page, query) {
    const clauses = [
      'peerreviewed:T',
      'publicationtype:"Journal Articles"',
      ...matchPhrases(query, (t) => `(title:${quoted(t)} OR description:${quoted(t)})`),
      ...(query.issns.length ? [anyOf(query.issns.map((i) => `issn:"ISSN-${i}"`))] : query.journalName ? [`source:${quoted(query.journalName)}`] : []),
      ...(query.yearFrom || query.yearTo ? [`publicationdateyear:[${query.yearFrom || 1900} TO ${query.yearTo || 3000}]`] : []),
    ];
    const url = buildUrl('https://api.ies.ed.gov/eric/', {
      search: clauses.join(' AND '),
      format: 'json',
      rows: this.pageSize,
      start: (page - 1) * this.pageSize,
      fields: 'id,title,author,source,publicationdateyear,description,issn,url,e_fulltextauth,subject',
    });
    const { response } = await (await request(url, 'ERIC', query.signal)).json();
    const items = (response?.docs || []).map((d) => {
      const link = d.url || '';
      return article('eric', {
        id: `eric:${d.id}`,
        title: d.title,
        // Sebagian nama ditulis "Belakang, Depan".
        authors: (d.author || []).map((a) => a.split(', ').reverse().join(' ')),
        year: d.publicationdateyear || null,
        journal: stripHtml(d.source || ''),
        issn: normalizeIssn((d.issn || []).map((i) => i.replace(/^E?ISSN-/i, ''))[0] || ''),
        doi: /doi\.org\/10\./i.test(link) ? link : '',
        landingUrl: `https://eric.ed.gov/?id=${d.id}`,
        pdfUrl: d.e_fulltextauth ? `https://files.eric.ed.gov/fulltext/${d.id}.pdf` : '',
        abstract: stripHtml(d.description || ''),
        keywords: (d.subject || []).slice(0, 10),
        isOpenAccess: Boolean(d.e_fulltextauth),
        indexes: ['ERIC'],
      });
    });
    return { items, total: response?.numFound ?? null };
  },
};

// ---------- PLOS ----------

const plos = {
  name: 'PLOS',
  pageSize: 50,
  maxPages: 6,
  englishOnly: true,
  async fetchPage(page, query) {
    const clauses = [
      'doc_type:full',
      ...matchPhrases(query, (t) => `(title:${quoted(t)} OR abstract:${quoted(t)})`),
      ...(query.issns.length ? [anyOf(query.issns.map((i) => `eissn:${quoted(i)}`))] : query.journalName ? [`journal:${quoted(query.journalName)}`] : []),
      ...(query.yearFrom || query.yearTo
        ? [`publication_date:[${query.yearFrom || 2000}-01-01T00:00:00Z TO ${query.yearTo || 3000}-12-31T23:59:59Z]`]
        : []),
    ];
    const url = buildUrl('https://api.plos.org/search', {
      q: `${clauses.join(' AND ')} AND -article_type:("Correction" OR "Retraction" OR "Expression of Concern")`,
      wt: 'json',
      rows: this.pageSize,
      start: (page - 1) * this.pageSize,
      fl: 'id,title,journal,eissn,publication_date,author_display,abstract,volume,issue,elocation_id',
    });
    const { response } = await (await request(url, 'PLOS', query.signal)).json();
    const items = (response?.docs || []).map((d) =>
      article('plos', {
        id: `plos:${d.id}`,
        title: d.title,
        authors: d.author_display || [],
        year: Number(String(d.publication_date || '').slice(0, 4)) || null,
        date: String(d.publication_date || '').slice(0, 10),
        journal: d.journal || '',
        issn: d.eissn || '',
        volume: String(d.volume ?? ''),
        issue: String(d.issue ?? ''),
        pages: d.elocation_id || '',
        doi: d.id,
        landingUrl: `https://doi.org/${d.id}`,
        pdfUrl: `https://journals.plos.org/plosone/article/file?id=${encodeURIComponent(d.id)}&type=printable`,
        abstract: stripHtml([d.abstract].flat().filter(Boolean).join(' ')),
        isOpenAccess: true,
        indexes: ['PLOS'],
      })
    );
    return { items, total: response?.numFound ?? null };
  },
};

// ---------- Garuda ----------

const GARUDA_ORIGIN = 'https://garuda.kemdiktisaintek.go.id';
const GARUDA_PAGE_SIZE = 10;
const GARUDA_PAUSE_MS = 60 * 60 * 1000;

/** Garuda menolak server ini (403), misalnya server Vercel. Keputusannya dihormati: tidak ditanya lagi selama sejam. */
export class GarudaBlockedError extends Error {
  name = 'GarudaBlockedError';
  code = 'garuda-blocked';
  message = 'GARUDA menolak permintaan dari server JurnalLens.';
}
let garudaPausedUntil = 0;
export const isGarudaBlocked = () => Date.now() < garudaPausedUntil;

async function requestGaruda(url, signal) {
  if (isGarudaBlocked()) throw new GarudaBlockedError();
  const res = await fetchWithTimeout(url.toString(), { signal, headers: { Accept: 'text/html' } }, 18_000);
  if (res.status === 403) {
    garudaPausedUntil = Date.now() + GARUDA_PAUSE_MS;
    throw new GarudaBlockedError();
  }
  if (!res.ok) throw new Error(`Garuda mengembalikan error HTTP ${res.status}.`);
  return res;
}

/** "Media Gizi Indonesia Vol. 13 No. 2 (2018): JURNAL …" → nama jurnal, volume, nomor, tahun. */
export function parseGarudaIssue(text) {
  const clean = text.replace(/\s+/g, ' ').trim();
  const [, journal = ''] = clean.match(/^(.+?)[\s,:]+Vol\b/i) || clean.match(/^(.+?)\s*\(\d{4}\)/) || [];
  return {
    journal: journal || clean,
    volume: clean.match(/\bVol\.?\s*([\w-]+)/i)?.[1] || '',
    issue: clean.match(/\bNo\.?\s*([\w-]+)/i)?.[1] || '',
    year: Number((clean.match(/\((\d{4})\)/) || clean.match(/\b((?:19|20)\d{2})\b/))?.[1]) || null,
  };
}

/** Garuda sering menulis judul dua kali: "Pola Asuh Anak: POLA ASUH ANAK". */
export function dedupeTitle(text) {
  const title = text.replace(/[\s:]+$/, '');
  const plain = (s) => s.toLowerCase().replace(/\s+/g, ' ').trim();
  for (let i = title.indexOf(':'); i !== -1; i = title.indexOf(':', i + 1)) {
    if (plain(title.slice(0, i)) === plain(title.slice(i + 1))) return title.slice(0, i).trim();
  }
  return title;
}

/** "Nurkhasanah, Siti" → "Siti Nurkhasanah"; gelar seperti "Budi, S.Kom" dibiarkan. */
const naturalName = (name) => name.replace(/^([^,.]+),\s*([^,.]+)$/, '$2 $1').trim();

const garuda = {
  name: 'Garuda',
  pageSize: 4 * GARUDA_PAGE_SIZE,
  maxPages: 4,
  keywordOnly: true, // Garuda tidak punya saringan ISSN atau nama jurnal.
  async fetchPage(page, query) {
    // Garuda mencari judul atau abstrak, tidak keduanya; hasil judul didahulukan.
    const pages = await Promise.all(
      ['title', 'abstract'].flatMap((field) => [2 * page - 1, 2 * page].map((n) => this.search(field, query.textIn('id'), n, query)))
    );
    query.seen ??= new Set();
    const items = pages.flatMap((p) => p.items).filter((a) => !query.seen.has(a.id) && query.seen.add(a.id));
    return { items, total: Math.max(...pages.map((p) => p.total ?? 0)), last: pages.every((p) => p.items.length < GARUDA_PAGE_SIZE) };
  },
  async search(field, text, page, query) {
    const url = buildUrl(`${GARUDA_ORIGIN}/documents`, { q: text, select: field, from: query.yearFrom, to: query.yearTo, page });
    const $ = cheerio.load(await (await requestGaruda(url, query.signal)).text());
    const items = $('.article-item')
      .map((_, el) => {
        const row = $(el);
        // Isi <xmp> dibaca mentah, jadi entitas HTML di dalamnya diurai oleh stripHtml.
        const text = (selector) => stripHtml(row.find(selector).first().text());
        const linkFor = (label) => row.find('a.title-citation').filter((__, a) => $(a).text().includes(label)).attr('href') || '';
        const pdf = resolveUrl(linkFor('Download Original'), GARUDA_ORIGIN);
        const detail = resolveUrl(row.find('a.title-article').attr('href'), GARUDA_ORIGIN);
        return article('garuda', {
          ...parseGarudaIssue(text('xmp.subtitle-article')),
          id: `garuda:${detail.split('/').pop()}`,
          title: dedupeTitle(text('a.title-article')),
          authors: row.find('a.author-article').map((__, a) => naturalName(stripHtml($(a).text()))).get().filter(Boolean),
          doi: linkFor('DOI:').trim(),
          landingUrl: resolveUrl(linkFor('Original Source'), GARUDA_ORIGIN) || detail,
          pdfUrl: pdf,
          abstract: text('xmp.abstract-article'),
          isOpenAccess: Boolean(pdf),
          indexes: ['Garuda'],
          garudaUrl: detail,
        });
      })
      .get();
    const total = $.text().match(/Total Record\s*:\s*(\d+)/)?.[1];
    return { items, total: total ? Number(total) : null };
  },
};

const plainTitle = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/** Halaman Garuda untuk artikel dari sumber lain, dicocokkan lewat DOI lalu judul persis; '' bila tidak tercatat. */
export async function findGarudaUrl({ doi, title }, signal) {
  if (doi) {
    const { items } = await garuda.search('doi', doi, 1, { signal });
    const match = items.find((i) => i.doi.toLowerCase() === doi.toLowerCase());
    if (match) return match.garudaUrl;
  }
  const words = (title || '').replace(/[^\p{L}\p{N}\s-]/gu, ' ').split(/\s+/).filter(Boolean);
  if (words.length < 4) return '';
  const { items } = await garuda.search('title', words.slice(0, 12).join(' '), 1, { signal });
  return items.find((i) => plainTitle(i.title) === plainTitle(title))?.garudaUrl || '';
}

// ---------- J-STAGE ----------

const jstage = {
  name: 'J-STAGE',
  pageSize: 50,
  maxPages: 4,
  englishOnly: true,
  async fetchPage(page, query) {
    const url = buildUrl('https://api.jstage.jst.go.jp/searchapi/do', {
      service: 3,
      // Abstrak tidak ikut dikirim API ini, jadi pencarian dibatasi ke judul supaya relevansinya bisa dinilai.
      article: query.textIn('en'),
      issn: query.issns[0],
      material: query.issns.length ? '' : query.journalName,
      pubyearfrom: query.yearFrom,
      pubyearto: query.yearTo,
      start: (page - 1) * this.pageSize + 1,
      count: this.pageSize,
    });
    const $ = cheerio.load(await (await request(url, 'J-STAGE', query.signal, 'application/xml')).text(), { xml: true });
    const items = $('entry')
      .map((_, el) => {
        const row = $(el);
        const text = (selector) => row.find(selector).first().text().trim();
        const local = (tag) => text(`${tag} > en`) || text(`${tag} > ja`);
        const authorLang = row.find('author > en > name').length ? 'en' : 'ja';
        const [start, end] = [text('prism\\:startingPage'), text('prism\\:endingPage')];
        const link = local('article_link');
        return article('jstage', {
          id: `jstage:${link}`,
          title: local('article_title'),
          authors: row.find(`author > ${authorLang} > name`).map((__, n) => $(n).text().trim()).get(),
          year: Number(text('pubyear')) || null,
          journal: local('material_title'),
          issn: normalizeIssn(text('prism\\:eIssn')) || normalizeIssn(text('prism\\:issn')),
          volume: text('prism\\:volume'),
          issue: text('prism\\:number'),
          pages: end && end !== start ? `${start}-${end}` : start,
          doi: text('prism\\:doi'),
          landingUrl: link,
          indexes: ['J-STAGE'],
        });
      })
      .get();
    return { items, total: Number($('opensearch\\:totalResults').text()) || 0 };
  },
};

export const scrapePubmed = (criteria) => runSource(pubmed, criteria);
export const scrapeEric = (criteria) => runSource(eric, criteria);
export const scrapePlos = (criteria) => runSource(plos, criteria);
export const scrapeGaruda = (criteria) => runSource(garuda, criteria);
export const scrapeJstage = (criteria) => runSource(jstage, criteria);
