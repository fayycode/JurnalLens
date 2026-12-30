import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getJson, openAlexAuth } from './http.js';
import { normalizeIssn } from './parsers.js';
import { findRetraction } from './retractions.js';
import { findSinta, isTrustedSinta } from './sinta.js';

const DEFAULT_UA = 'JurnalScope/2.1 (+https://openalex.org; academic research tool)';
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // profil jurnal jarang berubah
const CACHE_MAX_ENTRIES = 10_000;
const CACHE_SAVE_DELAY_MS = 2000;
const LOOKUP_DEADLINE_MS = 20_000;
const CACHE_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.cache', 'journals-v2.json');
const CURRENT_YEAR = new Date().getFullYear();

// Disimpan ke disk supaya jurnal yang sama tidak ditanyakan ulang ke OpenAlex tiap server dijalankan.
const pendingLookups = new Map(); // sumber yang dicari bersamaan sering menanyakan jurnal yang sama
const sourceCache = new Map(await readFile(CACHE_FILE, 'utf8').then(JSON.parse).catch(() => []));
let saveTimer = null;

/** Data satu jurnal lewat ID/ISSN; gratis walau jatah harian OpenAlex habis. */
function lookupSource(ref, fields) {
  if (!pendingLookups.has(ref)) {
    const lookup = getJson(`https://api.openalex.org/sources/${ref}?select=${fields}`, AbortSignal.timeout(LOOKUP_DEADLINE_MS));
    pendingLookups.set(ref, lookup.finally(() => pendingLookups.delete(ref)));
  }
  return pendingLookups.get(ref);
}

function scheduleSave() {
  saveTimer ??= setTimeout(async () => {
    saveTimer = null;
    try {
      const temp = `${CACHE_FILE}.${process.pid}.tmp`;
      await mkdir(path.dirname(CACHE_FILE), { recursive: true });
      await writeFile(temp, JSON.stringify([...sourceCache]));
      await rename(temp, CACHE_FILE);
    } catch (err) {
      console.warn('Cache jurnal gagal disimpan:', err.message);
    }
  }, CACHE_SAVE_DELAY_MS).unref();
}

function getCached(key) {
  const hit = sourceCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    sourceCache.delete(key);
    return null;
  }
  return hit.data;
}

function setCached(key, data) {
  if (sourceCache.size > CACHE_MAX_ENTRIES) {
    const oldestKey = sourceCache.keys().next().value;
    sourceCache.delete(oldestKey);
  }
  sourceCache.set(key, { data, expiresAt: Date.now() + CACHE_TTL_MS });
  scheduleSave();
}

/**
 * Evaluate a raw OpenAlex source record (+ optional live DOAJ match) into a transparent verification profile.
 */
export function evaluateJournalSource(src, { doajListed = null } = {}) {
  if (!src) {
    return {
      verified: false,
      score: null,
      tier: 'unknown',
      label: 'Belum Ada Skor',
      isActive: null,
      lastYear: null,
      inDoaj: Boolean(doajListed),
      hasValidIssn: false,
      stats: { twoYrCitedness: null, hIndex: null, i10Index: null, worksCount: 0, citedByCount: 0 },
      yearlyCounts: [],
      checks: [],
      warnings: ['Jurnal tidak ditemukan di indeks OpenAlex sehingga kualitas belum dapat diverifikasi.'],
    };
  }

  const issn = normalizeIssn(src.issn_l || (Array.isArray(src.issn) ? src.issn[0] : ''));
  const hasValidIssn = Boolean(issn);
  const publisher = src.host_organization_name || '';
  const stats = src.summary_stats || {};
  const twoYr = typeof stats['2yr_mean_citedness'] === 'number' ? Number(stats['2yr_mean_citedness'].toFixed(2)) : 0;
  const hIndex = typeof stats.h_index === 'number' ? stats.h_index : 0;
  const i10Index = typeof stats.i10_index === 'number' ? stats.i10_index : 0;
  const worksCount = typeof src.works_count === 'number' ? src.works_count : 0;
  const citedByCount = typeof src.cited_by_count === 'number' ? src.cited_by_count : 0;
  const inDoaj = doajListed !== null ? Boolean(doajListed || src.is_in_doaj) : Boolean(src.is_in_doaj);

  const counts = Array.isArray(src.counts_by_year)
    ? [...src.counts_by_year]
        .filter((c) => typeof c.year === 'number' && c.works_count > 0)
        .sort((a, b) => a.year - b.year)
    : [];
  const lastYear = counts.length ? counts[counts.length - 1].year : null;
  const recentCounts = counts.slice(-6).map((c) => ({ year: c.year, works: c.works_count, cites: c.cited_by_count || 0 }));
  const isActive = lastYear !== null ? CURRENT_YEAR - lastYear <= 1 : null;

  const checks = [];
  const warnings = [];
  let score = 0;

  // 1. Identity & ISSN (max 20)
  if (hasValidIssn) {
    score += 14;
    checks.push(`ISSN terverifikasi (${issn})`);
  } else {
    warnings.push('Tidak memiliki ISSN valid di indeks');
  }
  if (publisher) {
    score += 6;
    checks.push(`Penerbit terdaftar: ${publisher}`);
  } else {
    warnings.push('Nama penerbit/institusi tidak tercatat');
  }

  // 2. 2-year mean citedness (max 30)
  if (twoYr >= 5.0) {
    score += 30;
    checks.push(`Sitasi 2 thn sangat tinggi (${twoYr.toLocaleString('id-ID')})`);
  } else if (twoYr >= 2.5) {
    score += 25;
    checks.push(`Sitasi 2 thn tinggi (${twoYr.toLocaleString('id-ID')})`);
  } else if (twoYr >= 1.0) {
    score += 20;
    checks.push(`Sitasi 2 thn baik (${twoYr.toLocaleString('id-ID')})`);
  } else if (twoYr >= 0.5) {
    score += 14;
    checks.push(`Sitasi 2 thn cukup (${twoYr.toLocaleString('id-ID')})`);
  } else if (twoYr >= 0.2) {
    score += 8;
    warnings.push(`Sitasi 2 thn masih rendah (${twoYr.toLocaleString('id-ID')})`);
  } else if (twoYr > 0) {
    score += 3;
    warnings.push(`Sitasi 2 thn sangat rendah (${twoYr.toLocaleString('id-ID')})`);
  } else {
    warnings.push('Rata-rata sitasi 2 tahun bernilai 0');
  }

  // 3. h-index reputation (max 25)
  if (hIndex >= 150) {
    score += 25;
    checks.push(`h-index sangat tinggi (${hIndex.toLocaleString('id-ID')})`);
  } else if (hIndex >= 60) {
    score += 21;
    checks.push(`h-index tinggi (${hIndex})`);
  } else if (hIndex >= 25) {
    score += 16;
    checks.push(`h-index baik (${hIndex})`);
  } else if (hIndex >= 10) {
    score += 11;
    checks.push(`h-index cukup (${hIndex})`);
  } else if (hIndex >= 3) {
    score += 6;
    warnings.push(`h-index relatif rendah (${hIndex})`);
  } else {
    score += 1;
    warnings.push(`h-index sangat rendah (${hIndex})`);
  }

  // 4. Publication freshness / activity (max 15)
  if (lastYear !== null) {
    const gap = CURRENT_YEAR - lastYear;
    if (gap <= 1) {
      score += 15;
      checks.push(`Aktif & up-to-date (terbit ${lastYear})`);
    } else if (gap <= 3) {
      score += 10;
      warnings.push(`Terakhir terindeks tahun ${lastYear} (${gap} thn lalu)`);
    } else if (gap <= 5) {
      score += 5;
      warnings.push(`Publikasi terakhir lama (${lastYear})`);
    } else {
      warnings.push(`Tidak aktif sejak ${lastYear} (kurang up-to-date)`);
    }
  } else {
    warnings.push('Riwayat tahun terbit tidak tersedia');
  }

  // 5. Indexing / curation bonus (max 10)
  if (inDoaj) {
    score += 10;
    checks.push('Terindeks resmi di DOAJ');
  } else if (i10Index >= 100) {
    score += 10;
    checks.push(`Reputasi kuat (i10-index ${i10Index.toLocaleString('id-ID')})`);
  } else if (i10Index >= 20) {
    score += 7;
    checks.push(`i10-index mapan (${i10Index})`);
  } else if (worksCount >= 50 && src.homepage_url) {
    score += 4;
  } else if (src.is_oa && !inDoaj) {
    warnings.push('Open Access tetapi belum terindeks DOAJ');
  }

  score = Math.min(100, Math.max(0, Math.round(score)));

  let tier;
  let label;
  let verified;
  if (score >= 80) {
    tier = 'excellent';
    label = 'Sangat Baik';
    verified = true;
  } else if (score >= 60) {
    tier = 'good';
    label = 'Baik';
    verified = true;
  } else if (score >= 40) {
    tier = 'caution';
    label = 'Perlu Dicek';
    verified = false;
  } else {
    tier = 'low';
    label = 'Kurang Bagus';
    verified = false;
  }

  return {
    id: src.id?.replace('https://openalex.org/', '') || '',
    name: src.display_name || '',
    issn,
    issns: [...new Set((src.issn || []).map(normalizeIssn).filter(Boolean))],
    publisher,
    homepageUrl: src.homepage_url || '',
    isOa: Boolean(src.is_oa),
    inDoaj,
    hasValidIssn,
    verified,
    score,
    tier,
    label,
    isActive,
    lastYear,
    stats: {
      twoYrCitedness: twoYr,
      hIndex,
      i10Index,
      worksCount,
      citedByCount,
    },
    yearlyCounts: recentCounts,
    checks,
    warnings,
  };
}

/**
 * Batch-verify multiple journals by OpenAlex Source ID and/or ISSN in a minimal number of HTTP requests.
 */
export async function batchVerifyJournals({ sourceIds = [], issns = [] } = {}, signal) {
  const resultMap = new Map();
  const cleanIds = [...new Set(sourceIds.map((id) => String(id || '').replace(/^https?:\/\/openalex\.org\//i, '').trim()).filter(Boolean))];
  const cleanIssns = [...new Set(issns.map((i) => normalizeIssn(i)).filter(Boolean))];

  const missingIds = [];
  for (const id of cleanIds) {
    const cached = getCached(`id:${id}`);
    if (cached) resultMap.set(id, cached);
    else missingIds.push(id);
  }

  const missingIssns = [];
  for (const issn of cleanIssns) {
    const cached = getCached(`issn:${issn}`);
    if (cached) resultMap.set(issn, cached);
    else missingIssns.push(issn);
  }

  const selectFields =
    'id,display_name,issn_l,issn,host_organization_name,works_count,cited_by_count,is_oa,is_in_doaj,summary_stats,counts_by_year,homepage_url';

  const fetchBatch = async (filterName, values) => {
    const url = `https://api.openalex.org/sources?filter=${encodeURIComponent(`${filterName}:${values.join('|')}`)}&per-page=50&select=${selectFields}`;
    const res = await fetch(url, {
      signal,
      headers: { 'User-Agent': DEFAULT_UA, ...openAlexAuth(url) },
    });
    if (res.status === 429) {
      // Jatah harian habis. Pencarian satu per satu lewat ID/ISSN gratis, jadi skor tetap bisa dihitung.
      const prefix = filterName === 'issn' ? 'issn:' : '';
      const rows = await Promise.all(values.map((v) => lookupSource(prefix + v, selectFields)));
      return rows.filter(Boolean);
    }
    if (!res.ok) return [];
    const data = await res.json();
    return data.results || [];
  };

  // Chunk by 40
  for (let i = 0; i < missingIds.length; i += 40) {
    const chunk = missingIds.slice(i, i + 40);
    try {
      const rows = await fetchBatch('ids.openalex', chunk);
      for (const src of rows) {
        const evaluated = evaluateJournalSource(src);
        if (evaluated.id) {
          setCached(`id:${evaluated.id}`, evaluated);
          resultMap.set(evaluated.id, evaluated);
        }
        if (evaluated.issn) {
          setCached(`issn:${evaluated.issn}`, evaluated);
          resultMap.set(evaluated.issn, evaluated);
        }
      }
    } catch {
      // ignore transient verification errors
    }
  }

  for (let i = 0; i < missingIssns.length; i += 40) {
    const chunk = missingIssns.slice(i, i + 40);
    try {
      const rows = await fetchBatch('issn', chunk);
      for (const src of rows) {
        const evaluated = evaluateJournalSource(src);
        if (evaluated.id) {
          setCached(`id:${evaluated.id}`, evaluated);
          resultMap.set(evaluated.id, evaluated);
        }
        if (evaluated.issn) {
          setCached(`issn:${evaluated.issn}`, evaluated);
          resultMap.set(evaluated.issn, evaluated);
        }
        for (const altIssn of src.issn || []) {
          const norm = normalizeIssn(altIssn);
          if (norm) {
            setCached(`issn:${norm}`, evaluated);
            resultMap.set(norm, evaluated);
          }
        }
      }
    } catch {
      // ignore transient verification errors
    }
  }

  return resultMap;
}

/**
 * Full verification lookup for a single journal (ISSN or name), including live DOAJ journal registry check.
 */
export async function verifySingleJournal(query, signal) {
  const q = String(query || '').trim();
  if (q.length < 2) {
    throw new Error('Masukkan nama jurnal atau ISSN minimal 2 karakter.');
  }

  const issn = normalizeIssn(q);
  const selectFields =
    'id,display_name,issn_l,issn,host_organization_name,works_count,cited_by_count,is_oa,is_in_doaj,summary_stats,counts_by_year,homepage_url';

  // Lewat ISSN gratis; pencarian nama memotong jatah harian OpenAlex.
  const url = new URL(issn ? `https://api.openalex.org/sources/issn:${issn}` : 'https://api.openalex.org/sources');
  if (!issn) {
    url.searchParams.set('search', q);
    url.searchParams.set('per-page', '5');
  }
  url.searchParams.set('select', selectFields);

  const res = await fetch(url.toString(), { signal, headers: { 'User-Agent': DEFAULT_UA, ...openAlexAuth(url) } });
  if (res.status === 429) {
    throw new Error('Jatah harian OpenAlex untuk pencarian nama sudah habis. Masukkan ISSN jurnalnya, itu tetap bisa dicek.');
  }
  if (!res.ok && res.status !== 404) {
    throw new Error(`Gagal menghubungi OpenAlex (HTTP ${res.status}).`);
  }
  const data = res.ok ? await res.json() : {};
  const sources = issn ? [data].filter((row) => row.id) : data.results || [];

  if (!sources.length) {
    return {
      query: q,
      primary: { ...evaluateJournalSource(null, { doajListed: false }), issn, sinta: findSinta([issn]) },
      candidates: [],
    };
  }

  const top = sources[0];
  const topIssn = normalizeIssn(top.issn_l || (top.issn || [])[0] || issn);

  // Live DOAJ registry check for the primary match
  let doajListed = null;
  if (topIssn) {
    try {
      const djRes = await fetch(`https://doaj.org/api/search/journals/issn:${encodeURIComponent(topIssn)}`, {
        signal,
        headers: { 'User-Agent': DEFAULT_UA },
      });
      if (djRes.ok) {
        const djData = await djRes.json();
        doajListed = (djData.total || 0) > 0;
      }
    } catch {
      doajListed = null;
    }
  }

  const primary = evaluateJournalSource(top, { doajListed });
  if (primary.id) setCached(`id:${primary.id}`, primary);
  if (primary.issn) setCached(`issn:${primary.issn}`, primary);

  return {
    query: q,
    primary: { ...primary, sinta: findSinta([issn, ...primary.issns]) },
    candidates: sources.slice(1).map((s) => evaluateJournalSource(s)),
  };
}

// Indeks yang menyeleksi isinya. Garuda, PubMed non-MEDLINE, dan J-STAGE hanya mencatat, jadi tidak dihitung.
const CURATED_INDEXES = new Set(['DOAJ', 'MEDLINE', 'ERIC', 'PLOS']);

/**
 * Attach verification profiles and freshness flags to a batch of normalized articles.
 */
export async function attachVerificationToArticles(articles, { signal, upToDateMinYear = 2022 } = {}) {
  if (!articles?.length) return articles;

  const sourceIds = articles.map((a) => a.sourceId).filter(Boolean);
  const issns = articles.map((a) => a.issn).filter(Boolean);
  const verifyMap = await batchVerifyJournals({ sourceIds, issns }, signal);

  return articles.map((a) => {
    const cleanId = a.sourceId ? String(a.sourceId).replace(/^https?:\/\/openalex\.org\//i, '') : '';
    const normIssn = normalizeIssn(a.issn);
    const verification =
      (cleanId && verifyMap.get(cleanId)) ||
      (normIssn && verifyMap.get(normIssn)) ||
      evaluateJournalSource(null);

    const isUpToDate = typeof a.year === 'number' ? a.year >= upToDateMinYear : null;
    const isOutdated = typeof a.year === 'number' ? a.year < upToDateMinYear : false;

    const indexes = [...new Set([...(a.indexes || []), ...(verification.inDoaj ? ['DOAJ'] : [])])];
    const sinta = findSinta([a.issn, ...(verification.issns || [])]);

    return {
      ...a,
      indexes,
      isCurated: indexes.some((name) => CURATED_INDEXES.has(name)) || isTrustedSinta(sinta),
      sinta,
      retraction: findRetraction(a),
      verification,
      qualityScore: verification.score,
      qualityTier: verification.tier,
      isUpToDate,
      isOutdated,
    };
  });
}
