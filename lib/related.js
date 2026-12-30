/**
 * Bacaan lanjutan untuk satu artikel: daftar referensinya dan artikel lain yang serupa.
 */
import { getJson } from './http.js';
import { normalizeDoi, stripHtml } from './parsers.js';
import { fromCrossrefWork, fromOpenAlexWork, OPENALEX_WORK_FIELDS } from './providers.js';
import { findRetraction } from './retractions.js';
import { attachVerificationToArticles } from './verification.js';

const DEADLINE_MS = 25_000;
const SIMILAR_LIMIT = 10;
const CROSSREF_BATCH = 40;
const MAX_CACHED = 300;

const plain = (text) => stripHtml(text || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/** Hasil disimpan di memori; kegagalan tidak, supaya bisa dicoba lagi. */
function remember(load) {
  const cache = new Map();
  return (article) => {
    const key = article.doi || article.id || article.title;
    if (!cache.has(key)) {
      if (cache.size >= MAX_CACHED) cache.delete(cache.keys().next().value);
      const pending = load(article, AbortSignal.timeout(DEADLINE_MS));
      cache.set(key, pending);
      pending.then((result) => result || cache.delete(key), () => cache.delete(key));
    }
    return cache.get(key);
  };
}

/** Artikel tanpa DOI dicarikan DOI-nya di Crossref; hanya dipakai bila judulnya persis sama. */
async function resolveDoi({ doi, title }, signal) {
  if (doi || !title) return doi;
  const url = `https://api.crossref.org/works?rows=3&select=DOI,title&query.bibliographic=${encodeURIComponent(title)}`;
  const data = await getJson(url, signal);
  return data?.message?.items?.find((work) => plain(work.title?.[0]) === plain(title))?.DOI.toLowerCase() || '';
}

const doiPath = (doi) => encodeURIComponent(doi);

// ---------- Metadata satu artikel ----------

async function loadWork(doi, signal) {
  const openAlex = await getJson(`https://api.openalex.org/works/doi:${doiPath(doi)}?select=${OPENALEX_WORK_FIELDS}`, signal);
  if (openAlex?.id) return fromOpenAlexWork(openAlex);
  const crossref = await getJson(`https://api.crossref.org/works/${doiPath(doi)}`, signal);
  return crossref?.message?.DOI ? fromCrossrefWork(crossref.message) : null;
}

/** Artikel lengkap dari DOI-nya, atau null bila tidak ditemukan. */
export const findArticle = remember(async ({ doi }, signal) => {
  const work = await loadWork(doi, signal);
  return work && (await attachVerificationToArticles([work], { signal }))[0];
});

// ---------- Referensi ----------

const reference = (fields) => {
  const item = { title: '', authors: '', year: null, journal: '', doi: '', text: '', ...fields };
  return { ...item, retraction: findRetraction({ doi: item.doi, title: item.title }) };
};

async function fillTitles(items, signal) {
  const missing = items.filter((i) => !i.title && /^10\.\d{4,9}\/[^\s,]+$/.test(i.doi));
  for (let i = 0; i < missing.length; i += CROSSREF_BATCH) {
    const batch = missing.slice(i, i + CROSSREF_BATCH);
    const filter = batch.map((b) => `doi:${b.doi}`).join(',');
    const data = await getJson(`https://api.crossref.org/works?rows=${CROSSREF_BATCH}&select=DOI,title,author,issued,container-title&filter=${encodeURIComponent(filter)}`, signal);
    for (const work of data?.message?.items || []) {
      const item = batch.find((b) => b.doi.toLowerCase() === work.DOI.toLowerCase());
      if (!item) continue;
      item.title = stripHtml(work.title?.[0] || '');
      item.authors ||= (work.author || []).slice(0, 3).map((a) => a.family || a.name).filter(Boolean).join(', ');
      item.year ||= work.issued?.['date-parts']?.[0]?.[0] || null;
      item.journal ||= work['container-title']?.[0] || '';
    }
  }
}

async function crossrefReferences(doi, signal) {
  const data = doi && (await getJson(`https://api.crossref.org/works/${doiPath(doi)}`, signal));
  const items = (data?.message?.reference || []).map((r) => ({
    title: stripHtml(r['article-title'] || r['volume-title'] || ''),
    authors: r.author || '',
    year: Number(String(r.year || '').slice(0, 4)) || null,
    journal: r['journal-title'] || '',
    doi: normalizeDoi(r.DOI || ''),
    text: stripHtml(r.unstructured || ''),
  }));
  await fillTitles(items, signal);
  return items;
}

async function pubmedReferences(id, signal) {
  const pmid = String(id || '').match(/^pubmed:(\d+)$/)?.[1];
  const data = pmid && (await getJson(`https://www.ebi.ac.uk/europepmc/webservices/rest/MED/${pmid}/references?format=json&pageSize=500`, signal));
  return (data?.referenceList?.reference || []).map((r) => ({
    title: stripHtml(r.title || '').replace(/\.$/, ''),
    authors: (r.authorString || '').replace(/\.$/, ''),
    year: r.pubYear || null,
    journal: r.journalAbbreviation || '',
    doi: normalizeDoi(r.doi || ''),
    text: r.unstructuredInformation || '',
  }));
}

async function scholarReferences(doi, signal) {
  const data = doi && (await getJson(`https://api.semanticscholar.org/graph/v1/paper/DOI:${doiPath(doi)}/references?limit=300&fields=title,year,authors,venue,externalIds`, signal));
  return (data?.data || []).map(({ citedPaper: p }) => ({
    title: p.title || '',
    authors: (p.authors || []).slice(0, 3).map((a) => a.name).join(', '),
    year: p.year || null,
    journal: p.venue || '',
    doi: normalizeDoi(p.externalIds?.DOI || ''),
  }));
}

/** Referensi dari sumber pertama yang memilikinya; null bila tidak ada satu pun. */
export const findReferences = remember(async (article, signal) => {
  const doi = await resolveDoi(article, signal);
  const attempts = [
    ['Crossref', () => crossrefReferences(doi, signal)],
    ['PubMed', () => pubmedReferences(article.id, signal)],
    ['Semantic Scholar', () => scholarReferences(doi, signal)],
  ];
  for (const [source, load] of attempts) {
    const items = (await load()).filter((i) => i.title || i.text || i.doi);
    if (items.length) return { source, items: items.map(reference) };
  }
  return null;
});

// ---------- Paper serupa ----------

async function scholarSimilar(doi, signal) {
  const data = await getJson(`https://api.semanticscholar.org/recommendations/v1/papers/forpaper/DOI:${doiPath(doi)}?limit=20&fields=externalIds`, signal);
  const dois = (data?.recommendedPapers || []).map((p) => normalizeDoi(p.externalIds?.DOI || '')).filter(Boolean);
  return Promise.all(dois.slice(0, SIMILAR_LIMIT + 4).map((d) => loadWork(d, signal)));
}

async function openAlexSimilar(doi, signal) {
  const work = await getJson(`https://api.openalex.org/works/doi:${doiPath(doi)}?select=related_works`, signal);
  const ids = (work?.related_works || []).slice(0, SIMILAR_LIMIT + 4).map((url) => url.split('/').pop());
  const works = await Promise.all(ids.map((id) => getJson(`https://api.openalex.org/works/${id}?select=${OPENALEX_WORK_FIELDS}`, signal)));
  return works.map((w) => w?.id && fromOpenAlexWork(w));
}

export const findSimilar = remember(async (article, signal) => {
  const doi = await resolveDoi(article, signal);
  if (!doi) return null;
  for (const [source, load] of [['Semantic Scholar', scholarSimilar], ['OpenAlex', openAlexSimilar]]) {
    const seen = new Set([plain(article.title)]);
    const found = (await load(doi, signal)).filter((a) => a && a.doi !== doi && !seen.has(plain(a.title)) && seen.add(plain(a.title)));
    if (found.length) return { source, items: await attachVerificationToArticles(found.slice(0, SIMILAR_LIMIT), { signal }) };
  }
  return null;
});
