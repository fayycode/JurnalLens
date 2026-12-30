import {
  reconstructInvertedAbstract,
  stripHtml,
  normalizeDoi,
  normalizeIssn,
  detectBlockedPage,
  extractArticleMetadata,
  extractOjsArticleLinks,
} from './parsers.js';
import { validatePublicUrl } from './security.js';
import { attachVerificationToArticles } from './verification.js';
import { openAlexAuth } from './http.js';

const DEFAULT_UA = 'JurnalScope/2.2 (+https://openalex.org; academic research tool)';

const STOPWORDS = new Set([
  'dan', 'di', 'ke', 'dari', 'yang', 'untuk', 'pada', 'dengan', 'dalam', 'atas',
  'atau', 'sebagai', 'oleh', 'adalah', 'terhadap', 'tentang', 'antara', 'serta',
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'over', 'about',
  'using', 'based', 'study', 'analysis', 'of', 'in', 'on', 'to', 'by', 'at', 'as',
]);

export class OpenAlexLimitError extends Error {
  constructor(retryAfterSeconds) {
    const hours = Math.ceil(retryAfterSeconds / 3600);
    super(
      retryAfterSeconds > 600
        ? `Jatah gratis harian OpenAlex sudah habis dan pulih sekitar ${hours} jam lagi.`
        : 'OpenAlex sedang membatasi permintaan. Coba lagi sebentar lagi.'
    );
    this.name = 'OpenAlexLimitError';
  }
}

export async function fetchWithTimeout(url, options = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  const externalSignal = options.signal;
  const onAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timeout);
      throw new DOMException('Aborted', 'AbortError');
    }
    externalSignal.addEventListener('abort', onAbort, { once: true });
  }

  const request = () =>
    fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        'User-Agent': DEFAULT_UA,
        ...openAlexAuth(url),
        ...(options.headers || {}),
      },
    });

  try {
    const res = await request();
    const wait = Number(res.headers.get('retry-after')) || 1.5;
    if ((res.status !== 429 && res.status !== 503) || wait > 4) return res;
    await res.body?.cancel();
    await sleep(wait * 1000, controller.signal);
    return await request();
  } finally {
    clearTimeout(timeout);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onAbort);
    }
  }
}

export function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    if (signal) {
      signal.addEventListener(
        'abort',
        () => {
          clearTimeout(timer);
          reject(new DOMException('Aborted', 'AbortError'));
        },
        { once: true }
      );
    }
  });
}

export function parseListParam(val) {
  if (!val) return [];
  if (Array.isArray(val)) return val.map((s) => String(s).trim()).filter(Boolean);
  return String(val)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Extract meaningful search tokens (lowercased, punctuation stripped, stopwords removed).
 */
export function tokenizeKeyword(keyword) {
  const raw = String(keyword || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
  const meaningful = raw.filter((t) => !STOPWORDS.has(t));
  return [...new Set(meaningful.length ? meaningful : raw)].slice(0, 8);
}

/**
 * Relevance against the user's keyword; given several phrases (a keyword and its translation), the best match counts.
 */
export function computeRelevance(item, phrases) {
  return [phrases]
    .flat()
    .map((phrase) => scorePhrase(item, phrase))
    .reduce((best, rel) => (rel.isRelevant - best.isRelevant || rel.score - best.score) > 0 ? rel : best);
}

/** The keyword plus its translation, when the search runs in two languages. */
export const searchPhrases = ({ keyword, translation }) =>
  translation ? [...new Set([keyword, translation.id, translation.en])] : [(keyword || '').trim()];

/** Honest 0-100 relevance score of one phrase. */
function scorePhrase(item, keyword) {
  const cleanPhrase = String(keyword || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const tokens = tokenizeKeyword(keyword);
  if (!cleanPhrase || !tokens.length) {
    return { score: 100, matchedTokens: 0, totalTokens: 0, exactInTitle: false, exactInAbstract: false, inTitleCount: 0, inAbsCount: 0, isRelevant: true };
  }

  const title = (item.title || '').toLowerCase();
  const abstract = (item.abstract || '').toLowerCase();
  const keywordsStr = (item.keywords || []).join(' ').toLowerCase();
  const combined = `${title} ${abstract} ${keywordsStr}`;

  const exactInTitle = cleanPhrase.length >= 3 && title.includes(cleanPhrase);
  const exactInAbstract = cleanPhrase.length >= 3 && abstract.includes(cleanPhrase);

  let inTitleCount = 0;
  let inAbsCount = 0;
  let inKwCount = 0;
  let matchedTokens = 0;

  for (const tok of tokens) {
    const tHit = title.includes(tok);
    const aHit = abstract.includes(tok);
    const kHit = keywordsStr.includes(tok);
    if (tHit) inTitleCount++;
    if (aHit) inAbsCount++;
    if (kHit) inKwCount++;
    if (tHit || aHit || kHit) matchedTokens++;
  }

  const total = tokens.length;
  let score = 0;
  if (exactInTitle) score += 55;
  if (inTitleCount === total) score += 30;
  else score += (inTitleCount / total) * 24;

  if (exactInAbstract) score += 25;
  if (inAbsCount === total) score += 15;
  else score += (inAbsCount / total) * 10;

  score += (inKwCount / total) * 10;
  score += (matchedTokens / total) * 12;

  score = Math.min(100, Math.round(score));

  // Strict relevance: require ALL meaningful tokens present (or exact phrase match).
  // For single-token queries, must appear in title, abstract, or keywords.
  const isStrict = exactInTitle || exactInAbstract || matchedTokens === total;
  const isLoose = total >= 2 ? matchedTokens >= Math.ceil(total * 0.6) && inTitleCount + inAbsCount > 0 : matchedTokens >= 1;

  return {
    score,
    matchedTokens,
    totalTokens: total,
    exactInTitle,
    exactInAbstract,
    inTitleCount,
    inAbsCount,
    isRelevant: isStrict,
    isLooseRelevant: isLoose,
    hasAnyHit: combined.trim().length > 0 && matchedTokens > 0,
  };
}

/**
 * Deterministic match reasons explaining why each article matches the user's filters.
 */
export function buildMatchReasons(item, criteria, rel) {
  const reasons = [];
  if (criteria.keyword && rel && rel.totalTokens > 0) {
    if (rel.exactInTitle) {
      reasons.push('Frasa persis di judul');
    } else if (rel.inTitleCount === rel.totalTokens) {
      reasons.push(`Semua kata (${rel.totalTokens}/${rel.totalTokens}) di judul`);
    } else if (rel.exactInAbstract) {
      reasons.push('Frasa persis di abstrak');
    } else if (rel.matchedTokens === rel.totalTokens) {
      reasons.push(`Semua kata (${rel.matchedTokens}/${rel.totalTokens}) cocok`);
    } else if (rel.matchedTokens > 0) {
      reasons.push(`${rel.matchedTokens}/${rel.totalTokens} kata cocok`);
    }
  }
  if (criteria.journalScoped && item.journal) {
    reasons.push(`Jurnal: ${item.journal}`);
  }
  if (criteria.conceptName) {
    reasons.push(`Bidang: ${criteria.conceptName}`);
  }
  if (item.isOpenAccess) {
    reasons.push(item.pdfUrl ? 'Open Access (PDF)' : 'Open Access');
  }
  if (typeof criteria.minCitations === 'number' && criteria.minCitations > 0 && typeof item.citations === 'number' && item.citations >= criteria.minCitations) {
    reasons.push(`Sitasi ${item.citations.toLocaleString('id-ID')} (≥${criteria.minCitations})`);
  } else if (typeof item.citations === 'number' && item.citations >= 50) {
    reasons.push(`Sitasi tinggi (${item.citations.toLocaleString('id-ID')})`);
  }
  if (criteria.hasDoi && item.doi) reasons.push('DOI terverifikasi');
  if (criteria.hasPdf && item.pdfUrl) reasons.push('PDF tersedia');
  return [...new Set(reasons)].slice(0, 4);
}

/**
 * Post-filter safety net so every sidebar requirement is strictly enforced.
 */
export function passesPrecisionFilters(item, criteria) {
  if (criteria.yearFrom && item.year && item.year < criteria.yearFrom) return false;
  if (criteria.yearTo && item.year && item.year > criteria.yearTo) return false;
  if (criteria.openAccessOnly && !item.isOpenAccess) return false;
  if (criteria.minCitations > 0 && (item.citations === null || item.citations < criteria.minCitations)) {
    return false;
  }
  if (criteria.hasDoi && !item.doi) return false;
  if (criteria.hasAbstract && !item.abstract) return false;
  if (criteria.hasPdf && !item.pdfUrl) return false;
  return true;
}

/**
 * Autocomplete specific journals via OpenAlex Sources API.
 */
export async function searchJournals(query, signal) {
  const q = (query || '').trim();
  if (q.length < 2) return [];

  const maybeIssn = normalizeIssn(q);
  const url = new URL('https://api.openalex.org/sources');
  if (maybeIssn) {
    url.searchParams.set('filter', `issn:${maybeIssn}`);
  } else {
    url.searchParams.set('search', q);
  }
  url.searchParams.set('per-page', '10');
  url.searchParams.set(
    'select',
    'id,display_name,issn_l,issn,host_organization_name,works_count,cited_by_count,is_oa,type,homepage_url'
  );

  const res = await fetchWithTimeout(url.toString(), { signal }, 12000);
  if (!res.ok) {
    throw new Error(`OpenAlex gagal merespons (HTTP ${res.status}).`);
  }
  const data = await res.json();
  return (data.results || []).map((s) => ({
    id: s.id?.replace('https://openalex.org/', '') || '',
    name: s.display_name || 'Untitled Journal',
    issn: s.issn_l || (Array.isArray(s.issn) ? s.issn[0] : '') || '',
    allIssns: Array.isArray(s.issn) ? s.issn : [],
    publisher: s.host_organization_name || '',
    worksCount: s.works_count || 0,
    citedByCount: s.cited_by_count || 0,
    isOa: Boolean(s.is_oa),
    type: s.type || 'journal',
    homepageUrl: s.homepage_url || '',
  }));
}

export const OPENALEX_WORK_FIELDS =
  'id,title,doi,publication_year,publication_date,authorships,primary_location,open_access,cited_by_count,abstract_inverted_index,biblio,keywords,concepts';

/** Satu karya OpenAlex → bentuk artikel aplikasi ini; `scope` mengisi jurnal yang kosong. */
export function fromOpenAlexWork(w, scope = {}) {
  const doi = normalizeDoi(w.doi);
  const src = w.primary_location?.source || {};
  const bib = w.biblio || {};
  const pages = bib.first_page && bib.last_page ? `${bib.first_page}-${bib.last_page}` : bib.first_page || '';
  const keywordsList = (w.keywords || []).map((k) => k.display_name).filter(Boolean);
  const conceptsList = (w.concepts || []).slice(0, 6).map((c) => c.display_name).filter(Boolean);

  return {
    id: w.id || doi || w.title,
    title: stripHtml(w.title || '') || 'Untitled',
    authors: (w.authorships || []).map((a) => a.author?.display_name).filter(Boolean),
    year: w.publication_year || null,
    date: w.publication_date || (w.publication_year ? String(w.publication_year) : ''),
    journal: src.display_name || scope.journal || '',
    sourceId: src.id ? String(src.id).replace(/^https?:\/\/openalex\.org\//i, '') : scope.sourceId || '',
    issn: src.issn_l || scope.issn || '',
    volume: bib.volume || '',
    issue: bib.issue || '',
    pages,
    doi,
    url: doi ? `https://doi.org/${doi}` : w.primary_location?.landing_page_url || w.id || '',
    landingUrl: w.primary_location?.landing_page_url || '',
    pdfUrl: w.primary_location?.pdf_url || w.open_access?.oa_url || '',
    abstract: reconstructInvertedAbstract(w.abstract_inverted_index),
    keywords: (keywordsList.length ? keywordsList : conceptsList).slice(0, 10),
    citations: typeof w.cited_by_count === 'number' ? w.cited_by_count : null,
    isOpenAccess: Boolean(w.open_access?.is_oa),
    source: 'openalex',
  };
}

/**
 * Scrape papers from OpenAlex using strict title_and_abstract.search + local relevance gating.
 */
export async function scrapeOpenAlex({
  sourceIds,
  issns,
  journalName,
  conceptId,
  conceptName,
  keyword,
  translation,
  sintaRanks,
  yearFrom,
  yearTo,
  openAccessOnly = false,
  minCitations = 0,
  minQuality = 0,
  accept,
  hideOutdated = false,
  upToDateMinYear = 2022,
  hasDoi = false,
  hasAbstract = false,
  hasPdf = false,
  sort = 'relevance',
  limit = 40,
  onProgress,
  onBatch,
  signal,
}) {
  let cleanSourceIds = parseListParam(sourceIds).map((id) =>
    id.replace(/^https?:\/\/openalex\.org\//i, '')
  );
  const cleanIssns = parseListParam(issns).map(normalizeIssn).filter(Boolean);
  let resolvedJournalName = (journalName || '').trim();
  let resolvedJournalObj = null;

  if (!cleanSourceIds.length && !cleanIssns.length && resolvedJournalName) {
    onProgress?.({
      stage: 'resolve',
      message: `Memetakan jurnal "${resolvedJournalName}" ke OpenAlex…`,
      current: 0,
      total: limit,
    });
    const matches = await searchJournals(resolvedJournalName, signal);
    if (matches.length > 0) {
      cleanSourceIds = [matches[0].id];
      resolvedJournalName = matches[0].name;
      resolvedJournalObj = matches[0];
      onProgress?.({
        stage: 'resolve',
        message: `Terpetakan: ${resolvedJournalName}${matches[0].issn ? ` (ISSN ${matches[0].issn})` : ''}`,
        current: 0,
        total: limit,
        resolvedJournal: matches[0],
      });
    } else {
      throw new Error(`Jurnal "${resolvedJournalName}" tidak ditemukan di OpenAlex. Coba gunakan ISSN atau pilih dari saran.`);
    }
  }

  const baseFilters = [];
  if (cleanSourceIds.length) {
    baseFilters.push(`primary_location.source.id:${cleanSourceIds.join('|')}`);
  } else if (cleanIssns.length) {
    baseFilters.push(`primary_location.source.issn:${cleanIssns.join('|')}`);
  }
  if (conceptId) {
    const cleanConcept = String(conceptId).replace(/^https?:\/\/openalex\.org\//i, '');
    baseFilters.push(`concepts.id:${cleanConcept}`);
  }
  const effectiveYearFrom = hideOutdated ? Math.max(yearFrom || 0, upToDateMinYear) : yearFrom;
  if (effectiveYearFrom && yearTo) {
    baseFilters.push(`publication_year:${effectiveYearFrom}-${yearTo}`);
  } else if (effectiveYearFrom) {
    baseFilters.push(`publication_year:>${Number(effectiveYearFrom) - 1}`);
  } else if (yearTo) {
    baseFilters.push(`publication_year:<${Number(yearTo) + 1}`);
  }
  if (openAccessOnly || hasPdf) {
    baseFilters.push('open_access.is_oa:true');
  }
  if (minCitations > 0) {
    baseFilters.push(`cited_by_count:>${minCitations - 1}`);
  }
  // Jurnal SINTA terbit di Indonesia; tanpa ini hasilnya habis terisi jurnal luar.
  if (sintaRanks) baseFilters.push('authorships.countries:ID');
  if (hasDoi) baseFilters.push('has_doi:true');
  if (hasAbstract) baseFilters.push('has_abstract:true');

  const criteria = {
    keyword: (keyword || '').trim(),
    journalScoped: cleanSourceIds.length > 0 || cleanIssns.length > 0,
    conceptName,
    yearFrom: effectiveYearFrom,
    yearTo,
    openAccessOnly,
    minCitations,
    hasDoi,
    hasAbstract,
    hasPdf,
  };

  const phrases = searchPhrases({ keyword: criteria.keyword, translation });

  // ALWAYS fetch by relevance_score when a keyword is provided so results never become random newest noise.
  const openAlexSort = criteria.keyword
    ? 'relevance_score:desc'
    : sort === 'oldest'
      ? 'publication_date:asc'
      : sort === 'newest'
        ? 'publication_date:desc'
        : 'cited_by_count:desc';

  const filters = [...baseFilters];
  if (criteria.keyword) {
    // Use strict title_and_abstract.search with AND between meaningful tokens (no noisy fulltext reference hits!)
    const clauses = phrases.map((phrase) => tokenizeKeyword(phrase).join(' AND ') || phrase);
    const taQuery = clauses.length > 1 ? clauses.map((c) => `(${c})`).join(' OR ') : clauses[0];
    filters.push(`title_and_abstract.search:${taQuery}`);
  }

  const results = [];
  const looseFallback = [];
  const fetchPerPage = 50;
  // Fetch enough candidate pages so strict relevance filtering still delivers crisp results
  const maxPages = criteria.keyword ? Math.min(5, Math.ceil((limit * 3) / fetchPerPage)) : Math.ceil(limit / fetchPerPage);
  let totalAvailable = null;

  for (let page = 1; page <= maxPages; page++) {
    const url = new URL('https://api.openalex.org/works');
    if (filters.length) url.searchParams.set('filter', filters.join(','));
    url.searchParams.set('sort', openAlexSort);
    url.searchParams.set('per-page', String(fetchPerPage));
    url.searchParams.set('page', String(page));
    url.searchParams.set('select', OPENALEX_WORK_FIELDS);

    onProgress?.({
      stage: 'fetch',
      message: criteria.keyword
        ? `Mencari judul & abstrak relevan (halaman ${page}/${maxPages})…`
        : `Mengambil data OpenAlex halaman ${page}/${maxPages}…`,
      current: results.length,
      total: limit,
    });

    const res = await fetchWithTimeout(url.toString(), { signal }, 18000);
    if (!res.ok) {
      if (res.status === 429) {
        throw new OpenAlexLimitError(Number(res.headers.get('retry-after')) || 0);
      }
      throw new Error(`OpenAlex mengembalikan error HTTP ${res.status}.`);
    }

    const data = await res.json();
    if (totalAvailable === null && typeof data.meta?.count === 'number') {
      totalAvailable = data.meta.count;
    }

    const rawItems = data.results || [];
    if (!rawItems.length) break;

    const strictBatch = [];
    for (const w of rawItems) {
      const item = fromOpenAlexWork(w, { journal: resolvedJournalName, sourceId: cleanSourceIds[0], issn: cleanIssns[0] });

      if (!passesPrecisionFilters(item, criteria)) continue;

      const rel = computeRelevance(item, phrases);
      item.relevanceScore = rel.score;
      item.matchReasons = buildMatchReasons(item, criteria, rel);

      if (rel.isRelevant) {
        strictBatch.push(item);
      } else if (rel.isLooseRelevant && looseFallback.length < limit) {
        looseFallback.push(item);
      }
    }

    if (strictBatch.length) {
      // Highest relevance first within each page
      strictBatch.sort((a, b) => (b.relevanceScore || 0) - (a.relevanceScore || 0) || (b.citations || 0) - (a.citations || 0));
      const verifiedBatch = await attachVerificationToArticles(strictBatch, { signal, upToDateMinYear });
      const filteredBatch = verifiedBatch.filter((entry) => {
        if (accept && !accept(entry)) return false;
        if (minQuality > 0 && (entry.qualityScore === null || entry.qualityScore < minQuality)) return false;
        if (hideOutdated && entry.isOutdated) return false;
        return true;
      });
      const take = filteredBatch.slice(0, Math.max(0, limit - results.length));
      if (take.length) {
        results.push(...take);
        onBatch?.(take);
      }
    }

    onProgress?.({
      stage: 'fetch',
      message: `Terkumpul ${results.length} artikel relevan dari ${totalAvailable?.toLocaleString('id-ID') ?? '?'} kandidat judul & abstrak.`,
      current: results.length,
      total: Math.min(limit, totalAvailable ?? limit),
      totalAvailable,
    });

    if (results.length >= limit || rawItems.length < fetchPerPage) break;
    if (page < maxPages) await sleep(160, signal);
  }

  let note = null;
  // Only fall back to loose matches (still requiring keyword hit in title/abstract!) if strict returned very few items
  if (results.length === 0 && looseFallback.length > 0) {
    looseFallback.sort((a, b) => (b.relevanceScore || 0) - (a.relevanceScore || 0));
    const verifiedLoose = await attachVerificationToArticles(looseFallback, { signal, upToDateMinYear });
    const kept = verifiedLoose
      .filter((entry) => {
        if (accept && !accept(entry)) return false;
        if (minQuality > 0 && (entry.qualityScore === null || entry.qualityScore < minQuality)) return false;
        if (hideOutdated && entry.isOutdated) return false;
        return true;
      })
      .slice(0, limit);
    if (kept.length) {
      results.push(...kept);
      onBatch?.(kept);
      note = 'Tidak ditemukan artikel yang memuat semua kata persis; menampilkan kecocokan parsial terdekat di judul/abstrak.';
    }
  }

  return {
    items: results.slice(0, limit),
    totalAvailable: results.length > 0 ? Math.max(results.length, totalAvailable ?? 0) : 0,
    resolvedJournal: resolvedJournalObj?.name || resolvedJournalName || cleanIssns.join(', ') || '',
    note,
  };
}

/** Satu karya Crossref → bentuk artikel aplikasi ini. */
export function fromCrossrefWork(item, scope = {}) {
  const doi = normalizeDoi(item.DOI);
  const dateParts =
    item.published?.['date-parts']?.[0] ||
    item['published-print']?.['date-parts']?.[0] ||
    item['published-online']?.['date-parts']?.[0] ||
    item.created?.['date-parts']?.[0] ||
    [];
  const year = dateParts[0] || null;
  const dateStr = dateParts.length
    ? dateParts.map((n, i) => (i === 0 ? String(n) : String(n).padStart(2, '0'))).join('-')
    : '';
  const authors = (item.author || [])
    .map((a) => [a.given, a.family].filter(Boolean).join(' ') || a.name || '')
    .filter(Boolean);
  const pdfLink = (item.link || []).find((l) => /pdf/i.test(l['content-type'] || ''))?.URL || '';

  return {
    id: doi || item.URL || Math.random().toString(36).slice(2),
    title: stripHtml((item.title || ['Untitled'])[0]),
    authors,
    year,
    date: dateStr,
    journal: (item['container-title'] || [])[0] || scope.journal || '',
    issn: (item.ISSN || [])[0] || scope.issn || '',
    volume: item.volume || '',
    issue: item.issue || '',
    pages: item.page || '',
    doi,
    url: doi ? `https://doi.org/${doi}` : item.URL || '',
    landingUrl: item.URL || '',
    pdfUrl: pdfLink,
    abstract: stripHtml(item.abstract || ''),
    keywords: Array.isArray(item.subject) ? item.subject.slice(0, 10) : [],
    citations: typeof item['is-referenced-by-count'] === 'number' ? item['is-referenced-by-count'] : null,
    isOpenAccess: Boolean(pdfLink || (item.license || []).some((l) => /creativecommons/i.test(l.URL || ''))),
    source: 'crossref',
  };
}

/**
 * Scrape papers from Crossref API scoped to 1+ journal ISSNs or container-title, fetched by relevance score first.
 */
export async function scrapeCrossref({
  issns,
  journalName,
  keyword,
  translation,
  yearFrom,
  yearTo,
  minCitations = 0,
  minQuality = 0,
  accept,
  hideOutdated = false,
  upToDateMinYear = 2022,
  hasDoi = false,
  hasAbstract = false,
  hasPdf = false,
  sort = 'relevance',
  limit = 40,
  onProgress,
  onBatch,
  signal,
}) {
  const cleanIssns = parseListParam(issns).map(normalizeIssn).filter(Boolean);
  const filters = ['type:journal-article'];
  for (const issn of cleanIssns) filters.push(`issn:${issn}`);
  const crYearFrom = hideOutdated ? Math.max(yearFrom || 0, upToDateMinYear) : yearFrom;
  if (crYearFrom) filters.push(`from-pub-date:${crYearFrom}-01-01`);
  if (yearTo) filters.push(`until-pub-date:${yearTo}-12-31`);
  if (hasAbstract) filters.push('has-abstract:true');

  const criteria = {
    keyword: (keyword || '').trim(),
    journalScoped: cleanIssns.length > 0 || Boolean(journalName),
    yearFrom: crYearFrom,
    yearTo,
    openAccessOnly: false,
    minCitations,
    hasDoi,
    hasAbstract,
    hasPdf,
  };

  const phrases = searchPhrases({ keyword: criteria.keyword, translation });
  // Always prefer score sorting when keyword is given
  const crSort = criteria.keyword
    ? 'score'
    : sort === 'citations' || sort === 'quality'
      ? 'is-referenced-by-count'
      : 'published';
  const crOrder = !criteria.keyword && sort === 'oldest' ? 'asc' : 'desc';

  const results = [];
  const fetchPerPage = 50;
  const maxPages = criteria.keyword ? Math.min(4, Math.ceil((limit * (accept ? 5 : 2)) / fetchPerPage)) : Math.ceil(limit / fetchPerPage);
  let totalAvailable = null;

  for (let page = 0; page < maxPages; page++) {
    const url = new URL('https://api.crossref.org/works');
    if (criteria.keyword) url.searchParams.set('query.bibliographic', phrases.join(' '));
    if (!cleanIssns.length && journalName) {
      url.searchParams.set('query.container-title', journalName);
    }
    url.searchParams.set('filter', filters.join(','));
    url.searchParams.set('rows', String(fetchPerPage));
    url.searchParams.set('offset', String(page * fetchPerPage));
    url.searchParams.set('sort', crSort);
    url.searchParams.set('order', crOrder);
    url.searchParams.set('mailto', 'research-tool@example.org');

    onProgress?.({
      stage: 'fetch',
      message: `Mengambil data relevan Crossref halaman ${page + 1}/${maxPages}…`,
      current: results.length,
      total: limit,
    });

    const res = await fetchWithTimeout(url.toString(), { signal }, 18000);
    if (!res.ok) throw new Error(`Crossref mengembalikan error HTTP ${res.status}.`);

    const data = await res.json();
    const message = data.message || {};
    if (totalAvailable === null && typeof message['total-results'] === 'number') {
      totalAvailable = message['total-results'];
    }

    const rawItems = message.items || [];
    if (!rawItems.length) break;

    const batch = [];
    for (const item of rawItems) {
      const mapped = fromCrossrefWork(item, { journal: journalName, issn: cleanIssns[0] });

      if (!passesPrecisionFilters(mapped, criteria)) continue;
      const rel = computeRelevance(mapped, phrases);
      if (criteria.keyword && !rel.hasAnyHit) continue;
      mapped.relevanceScore = rel.score;
      mapped.matchReasons = buildMatchReasons(mapped, criteria, rel);
      batch.push(mapped);
    }

    if (batch.length) {
      batch.sort((a, b) => (b.relevanceScore || 0) - (a.relevanceScore || 0));
      const verifiedBatch = await attachVerificationToArticles(batch, { signal, upToDateMinYear });
      const filteredBatch = verifiedBatch.filter((entry) => {
        if (accept && !accept(entry)) return false;
        if (minQuality > 0 && (entry.qualityScore === null || entry.qualityScore < minQuality)) return false;
        if (hideOutdated && entry.isOutdated) return false;
        return true;
      });
      const take = filteredBatch.slice(0, Math.max(0, limit - results.length));
      if (take.length) {
        results.push(...take);
        onBatch?.(take);
      }
    }

    onProgress?.({
      stage: 'fetch',
      message: `Terkumpul ${results.length} artikel relevan dari Crossref.`,
      current: results.length,
      total: Math.min(limit, totalAvailable ?? limit),
      totalAvailable,
    });

    if (results.length >= limit || rawItems.length < fetchPerPage) break;
    if (page + 1 < maxPages) await sleep(180, signal);
  }

  return {
    items: results.slice(0, limit),
    totalAvailable: totalAvailable ?? results.length,
    resolvedJournal: journalName || cleanIssns.join(', ') || '',
  };
}

/**
 * Scrape open-access articles from DOAJ with strict title/abstract AND keyword matching.
 */
export async function scrapeDoaj({
  issns,
  journalName,
  keyword,
  translation,
  sintaRanks,
  yearFrom,
  yearTo,
  minQuality = 0,
  accept,
  hideOutdated = false,
  upToDateMinYear = 2022,
  hasDoi = false,
  hasAbstract = false,
  hasPdf = false,
  limit = 40,
  onProgress,
  onBatch,
  signal,
}) {
  const cleanIssns = parseListParam(issns).map(normalizeIssn).filter(Boolean);
  const clauses = [];

  if (cleanIssns.length === 1) {
    clauses.push(`bibjson.journal.issns:"${cleanIssns[0]}"`);
  } else if (cleanIssns.length > 1) {
    clauses.push(`(${cleanIssns.map((i) => `bibjson.journal.issns:"${i}"`).join(' OR ')})`);
  } else if (journalName) {
    clauses.push(`bibjson.journal.title:"${journalName.replace(/"/g, '')}"`);
  }

  const phrases = searchPhrases({ keyword, translation });
  const phraseClauses = phrases
    .map((phrase) => tokenizeKeyword(phrase).map((tok) => `(bibjson.title:"${tok}" OR bibjson.abstract:"${tok}")`).join(' AND '))
    .filter(Boolean);
  if (phraseClauses.length) clauses.push(`(${phraseClauses.map((c) => `(${c})`).join(' OR ')})`);
  if (sintaRanks) clauses.push('bibjson.journal.country:ID');

  const doajYearFrom = hideOutdated ? Math.max(yearFrom || 0, upToDateMinYear) : yearFrom;
  if (doajYearFrom || yearTo) {
    clauses.push(`bibjson.year:[${doajYearFrom || 1900} TO ${yearTo || 3000}]`); // DOAJ menolak rentang terbuka (*)
  }

  const criteria = {
    keyword: (keyword || '').trim(),
    journalScoped: cleanIssns.length > 0 || Boolean(journalName),
    yearFrom: doajYearFrom,
    yearTo,
    openAccessOnly: false,
    minCitations: 0,
    hasDoi,
    hasAbstract,
    hasPdf,
  };

  const query = clauses.length ? clauses.join(' AND ') : '*';
  const results = [];
  const fetchPerPage = Math.min(50, Math.max(30, limit));
  const maxPages = Math.min(4, Math.ceil((limit * (accept ? 5 : 2)) / fetchPerPage));
  let totalAvailable = null;

  for (let page = 1; page <= maxPages; page++) {
    const url = new URL(`https://doaj.org/api/search/articles/${encodeURIComponent(query)}`);
    url.searchParams.set('page', String(page));
    url.searchParams.set('pageSize', String(fetchPerPage));

    onProgress?.({
      stage: 'fetch',
      message: `Mengambil data relevan DOAJ halaman ${page}/${maxPages}…`,
      current: results.length,
      total: limit,
    });

    const res = await fetchWithTimeout(url.toString(), { signal }, 18000);
    if (!res.ok) throw new Error(`DOAJ mengembalikan error HTTP ${res.status}.`);
    const data = await res.json();
    if (totalAvailable === null && typeof data.total === 'number') {
      totalAvailable = data.total;
    }

    const rawItems = data.results || [];
    if (!rawItems.length) break;

    const batch = [];
    for (const entry of rawItems) {
      const b = entry.bibjson || {};
      const j = b.journal || {};
      const doiId = (b.identifier || []).find((i) => i.type === 'doi')?.id || '';
      const doi = normalizeDoi(doiId);
      const htmlLink = (b.link || []).find((l) => l.type === 'fulltext')?.url || '';
      const startPage = b.start_page || '';
      const endPage = b.end_page || '';
      const pages = startPage && endPage && endPage !== startPage ? `${startPage}-${endPage}` : startPage;

      const mapped = {
        id: entry.id || doi || htmlLink || b.title,
        title: stripHtml(b.title || '') || 'Untitled',
        authors: (b.author || []).map((a) => (a.name || '').replace(/\s+/g, ' ').trim()).filter(Boolean),
        year: b.year ? Number(b.year) : null,
        date: b.year ? `${b.year}${b.month ? `-${String(b.month).padStart(2, '0')}` : ''}` : '',
        journal: j.title || journalName || '',
        issn: (j.issns || [])[0] || cleanIssns[0] || '',
        volume: j.volume || '',
        issue: j.number || '',
        pages,
        doi,
        url: doi ? `https://doi.org/${doi}` : htmlLink,
        landingUrl: htmlLink,
        pdfUrl: htmlLink.endsWith('.pdf') ? htmlLink : '',
        abstract: stripHtml(b.abstract || ''),
        keywords: Array.isArray(b.keywords) ? b.keywords.slice(0, 10) : [],
        citations: null,
        isOpenAccess: true,
        indexes: ['DOAJ'],
        source: 'doaj',
      };

      if (!passesPrecisionFilters(mapped, criteria)) continue;
      const rel = computeRelevance(mapped, phrases);
      if (criteria.keyword && !rel.hasAnyHit) continue;
      mapped.relevanceScore = rel.score;
      mapped.matchReasons = buildMatchReasons(mapped, criteria, rel);
      batch.push(mapped);
    }

    if (batch.length) {
      batch.sort((a, b) => (b.relevanceScore || 0) - (a.relevanceScore || 0));
      const verifiedBatch = await attachVerificationToArticles(batch, { signal, upToDateMinYear });
      const filteredBatch = verifiedBatch.filter((entry) => {
        if (accept && !accept(entry)) return false;
        if (minQuality > 0 && (entry.qualityScore === null || entry.qualityScore < minQuality)) return false;
        if (hideOutdated && entry.isOutdated) return false;
        return true;
      });
      const take = filteredBatch.slice(0, Math.max(0, limit - results.length));
      if (take.length) {
        results.push(...take);
        onBatch?.(take);
      }
    }

    onProgress?.({
      stage: 'fetch',
      message: `Terkumpul ${results.length} artikel relevan dari DOAJ.`,
      current: results.length,
      total: Math.min(limit, totalAvailable ?? limit),
      totalAvailable,
    });

    if (results.length >= limit || rawItems.length < fetchPerPage) break;
    if (page < maxPages) await sleep(180, signal);
  }

  return {
    items: results.slice(0, limit),
    totalAvailable: totalAvailable ?? results.length,
    resolvedJournal: journalName || cleanIssns.join(', ') || '',
  };
}

/**
 * Scrape a custom journal URL (OJS 2/3 or standard scholarly HTML pages).
 */
export async function scrapeOjsUrl({
  url: rawUrl,
  keyword = '',
  yearFrom,
  yearTo,
  minQuality = 0,
  accept,
  hideOutdated = false,
  upToDateMinYear = 2022,
  hasDoi = false,
  hasAbstract = false,
  hasPdf = false,
  limit = 20,
  onProgress,
  onBatch,
  signal,
}) {
  const safeLimit = Math.min(40, Math.max(1, limit));
  const validatedStartUrl = await validatePublicUrl(rawUrl);
  const kw = keyword.trim();

  const criteria = {
    keyword: kw,
    journalScoped: true,
    yearFrom,
    yearTo,
    openAccessOnly: false,
    minCitations: 0,
    hasDoi,
    hasAbstract,
    hasPdf,
  };

  const candidateUrls = [];
  if (kw && !/\/search(\/|$|\?)/i.test(validatedStartUrl)) {
    const cleanBase = validatedStartUrl.replace(/\/+$/, '');
    candidateUrls.push(`${cleanBase}/search/search?query=${encodeURIComponent(kw)}`);
    candidateUrls.push(`${cleanBase}/search?query=${encodeURIComponent(kw)}`);
  }
  candidateUrls.push(validatedStartUrl);

  let articleLinks = [];
  let chosenListingUrl = validatedStartUrl;
  let usedSearchEndpoint = false;
  let blockedReason = '';

  for (const candidate of candidateUrls) {
    try {
      await validatePublicUrl(candidate);
      onProgress?.({
        stage: 'discover',
        message: `Membuka halaman jurnal: ${candidate}`,
        current: 0,
        total: safeLimit,
      });

      const res = await fetchWithTimeout(candidate, {
        signal,
        headers: {
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'id,en;q=0.8',
        },
      }, 15000);

      const html = await res.text();
      const blocked = detectBlockedPage(res.status, html);
      if (blocked) {
        blockedReason = blocked;
        continue;
      }
      if (!res.ok) continue;

      const found = extractOjsArticleLinks(html, res.url || candidate);
      if (found.length > 0) {
        articleLinks = found;
        chosenListingUrl = res.url || candidate;
        usedSearchEndpoint = candidate !== validatedStartUrl;
        break;
      }

      if (candidate === validatedStartUrl) {
        const directMeta = extractArticleMetadata(html, res.url || candidate);
        if (directMeta && directMeta.doi) {
          const rel = computeRelevance(directMeta, kw);
          directMeta.relevanceScore = rel.score;
          directMeta.matchReasons = buildMatchReasons(directMeta, criteria, rel);
          onBatch?.([directMeta]);
          return {
            items: [directMeta],
            totalAvailable: 1,
            resolvedJournal: directMeta.journal || new URL(validatedStartUrl).hostname,
          };
        }
      }
    } catch (err) {
      if (err.name === 'AbortError') throw err;
    }
  }

  if (!articleLinks.length) {
    if (blockedReason) throw new Error(blockedReason);
    throw new Error(
      'Tidak ditemukan tautan artikel OJS pada URL tersebut. Pastikan URL mengarah ke beranda jurnal, halaman arsip/edisi, atau pencarian OJS.'
    );
  }

  const targetLinks = usedSearchEndpoint
    ? articleLinks.slice(0, safeLimit)
    : articleLinks.slice(0, Math.min(articleLinks.length, Math.max(safeLimit * 2, 25)));

  onProgress?.({
    stage: 'scrape',
    message: `Ditemukan ${articleLinks.length} tautan artikel dari ${usedSearchEndpoint ? 'pencarian OJS' : 'halaman jurnal'}. Mengambil metadata…`,
    current: 0,
    total: Math.min(safeLimit, targetLinks.length),
  });

  const results = [];
  const hostLabel = new URL(chosenListingUrl).hostname;
  let processed = 0;

  for (let i = 0; i < targetLinks.length && results.length < safeLimit; i += 2) {
    const chunk = targetLinks.slice(i, i + 2);
    const settled = await Promise.allSettled(
      chunk.map(async (link) => {
        const safeLink = await validatePublicUrl(link);
        const res = await fetchWithTimeout(safeLink, {
          signal,
          headers: {
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'id,en;q=0.8',
          },
        }, 12000);
        const html = await res.text();
        const blocked = detectBlockedPage(res.status, html);
        if (blocked) return { __blocked: blocked };
        if (!res.ok) return null;
        return extractArticleMetadata(html, res.url || safeLink, hostLabel);
      })
    );

    const newBatch = [];
    for (const outcome of settled) {
      processed++;
      if (outcome.status !== 'fulfilled' || !outcome.value) continue;
      if (outcome.value.__blocked) {
        if (results.length === 0) throw new Error(outcome.value.__blocked);
        onProgress?.({
          stage: 'warning',
          message: `${outcome.value.__blocked} Menghentikan scraping sisa halaman.`,
          current: results.length,
          total: safeLimit,
        });
        return { items: results, totalAvailable: results.length, resolvedJournal: hostLabel };
      }

      const item = outcome.value;
      const rel = computeRelevance(item, kw);
      if (kw && !rel.hasAnyHit) continue;
      if (!passesPrecisionFilters(item, criteria)) continue;
      item.relevanceScore = rel.score;
      item.matchReasons = buildMatchReasons(item, criteria, rel);
      newBatch.push(item);
    }

    if (newBatch.length) {
      const verifiedBatch = await attachVerificationToArticles(newBatch, { signal, upToDateMinYear });
      const kept = verifiedBatch.filter((entry) => {
        if (accept && !accept(entry)) return false;
        if (minQuality > 0 && (entry.qualityScore === null || entry.qualityScore < minQuality)) return false;
        if (hideOutdated && entry.isOutdated) return false;
        return true;
      });
      const take = kept.slice(0, Math.max(0, safeLimit - results.length));
      if (take.length) {
        results.push(...take);
        onBatch?.(take);
      }
    }

    onProgress?.({
      stage: 'scrape',
      message: `Memproses artikel ${processed}/${targetLinks.length} — ${results.length} cocok.`,
      current: results.length,
      total: Math.min(safeLimit, targetLinks.length),
    });

    if (i + 2 < targetLinks.length && results.length < safeLimit) {
      await sleep(300, signal);
    }
  }

  return {
    items: results,
    totalAvailable: results.length,
    resolvedJournal: results[0]?.journal || hostLabel,
    note: usedSearchEndpoint
      ? undefined
      : kw
        ? 'Endpoint pencarian OJS tidak mengembalikan hasil, sehingga filter keyword dilakukan pada daftar artikel di halaman yang diberikan.'
        : undefined,
  };
}
