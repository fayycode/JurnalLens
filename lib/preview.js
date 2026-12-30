/**
 * Mencari PDF artikel yang terbuka untuk umum, untuk ditampilkan di modal preview.
 *
 * Urutan: tautan PDF dari hasil pencarian + salinan terbuka lain yang dicatat OpenAlex (termasuk
 * arsip PubMed Central), lalu halaman artikelnya sendiri.
 */
import * as cheerio from 'cheerio';
import { getJson, getPage, safeGet } from './http.js';

const MAX_PDF_BYTES = 40 * 1024 * 1024;
const PDF_TIMEOUT_MS = 25_000;
const RESOLVE_DEADLINE_MS = 40_000;
const MAX_DIRECT_CANDIDATES = 6;
const MAX_CACHED = 8;

const isPdf = (buf) => buf.subarray(0, 1024).includes('%PDF-');
const isHttp = (url) => /^https?:\/\//i.test(url || '');

/** Tautan PDF yang diumumkan halaman artikel (meta Google Scholar, atau tombol galley OJS). */
export function pdfLinksInPage($, pageUrl) {
  const raw = [
    $('meta[name="citation_pdf_url"]').attr('content'),
    ...$('a.obj_galley_link, a.galley-link, a[href*="/article/download/"], iframe[src*="/article/download/"]')
      .filter((_, el) => /pdf|download/i.test(`${$(el).text()} ${$(el).attr('class') || ''} ${$(el).attr('src') || ''}`))
      .map((_, el) => $(el).attr('href') || $(el).attr('src'))
      .get(),
  ].filter(Boolean);
  const urls = raw.flatMap((link) => {
    try {
      // OJS: /article/view/12/34 adalah halaman pembaca, /article/download/12/34 berkasnya.
      return [new URL(link.trim(), pageUrl).href.replace(/(\/article\/)view(\/[^/?#]+\/[^/?#]+)/, '$1download$2')];
    } catch {
      return [];
    }
  });
  return [...new Set(urls)].slice(0, 2);
}

async function fetchPdf(url, signal, followPage = true) {
  const res = await safeGet(url, { signal, timeout: PDF_TIMEOUT_MS, accept: 'application/pdf,text/html;q=0.8', maxBytes: MAX_PDF_BYTES });
  if (!res) throw new Error('Ditolak situs asal.');
  if (isPdf(res.body)) return { url: res.url, body: res.body };
  if (followPage && /html/i.test(res.type)) {
    const links = pdfLinksInPage(cheerio.load(res.body.toString('utf8')), res.url).filter((l) => l !== url);
    if (links.length) return Promise.any(links.map((link) => fetchPdf(link, signal, false)));
  }
  throw new Error('Bukan berkas PDF.');
}

/** Memakai PDF pertama yang berhasil, lalu membatalkan unduhan lainnya. Daftar boleh menyusul (promise). */
async function firstPdf(sources, signal) {
  const others = new AbortController();
  const combined = AbortSignal.any([signal, others.signal]);
  const tried = new Map();
  const attempt = async (source) => {
    const urls = [await source].flat().filter(isHttp).slice(0, MAX_DIRECT_CANDIDATES);
    return Promise.any(
      urls.map((url) => {
        if (!tried.has(url)) tried.set(url, fetchPdf(url, combined));
        return tried.get(url);
      })
    );
  };
  try {
    return await Promise.any(sources.map(attempt));
  } catch {
    return null;
  } finally {
    others.abort();
  }
}

/** Arsip Open Data PMC: jalur resmi NCBI untuk program; halaman PDF di situs PMC hanya untuk browser. */
const pmcArchiveUrl = (id) => `https://pmc-oa-opendata.s3.amazonaws.com/PMC${id}.1/PMC${id}.1.pdf`;

async function openAccessCopies(item, signal) {
  const ref = item.doi ? `doi:${encodeURI(item.doi)}` : item.id.match(/openalex\.org\/(W\d+)$/i)?.[1];
  if (!ref) return [];
  const work = await getJson(`https://api.openalex.org/works/${ref}?select=locations,ids`, signal);
  const locations = work?.locations || [];
  const pmcId = [work?.ids?.pmcid, ...locations.map((l) => l.landing_page_url)]
    .map((u) => String(u || '').match(/ncbi\.nlm\.nih\.gov\/(?:pmc\/)?articles\/(?:PMC)?(\d+)/i)?.[1])
    .find(Boolean);
  return [
    ...(pmcId ? [pmcArchiveUrl(pmcId)] : []),
    ...locations.map((l) => l.pdf_url).filter((u) => u && !/ncbi\.nlm\.nih\.gov/i.test(u)),
  ];
}

async function resolvePdf(item) {
  const signal = AbortSignal.timeout(RESOLVE_DEADLINE_MS);
  const pmcId = item.pdf.match(/europepmc\.org\/articles\/PMC(\d+)/i)?.[1];
  const direct = await firstPdf([pmcId ? pmcArchiveUrl(pmcId) : item.pdf, openAccessCopies(item, signal)], signal);
  if (direct) return direct;

  const pages = [item.landing, item.doi && `https://doi.org/${encodeURI(item.doi)}`].filter((u) => isHttp(u) && u !== item.pdf);
  for (const url of new Set(pages)) {
    const page = await getPage(url, signal);
    const found = page && (await firstPdf(pdfLinksInPage(page.$, page.url), signal));
    if (found) return found;
  }
  return null;
}

// PDF terakhir disimpan di memori supaya membuka ulang preview tidak mengunduh lagi.
const cache = new Map();

export async function findPdf(raw) {
  const text = (value) => (typeof value === 'string' ? value.trim().slice(0, 1000) : '');
  const item = { id: text(raw.id), doi: text(raw.doi), pdf: text(raw.pdf), landing: text(raw.landing) };
  const key = JSON.stringify(item);
  if (!cache.has(key)) {
    cache.set(key, resolvePdf(item).catch(() => null));
    if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value);
  }
  const found = await cache.get(key);
  if (!found) cache.delete(key);
  return found;
}
