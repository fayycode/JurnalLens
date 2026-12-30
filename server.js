import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  searchJournals,
  scrapeOpenAlex,
  scrapeCrossref,
  scrapeDoaj,
  scrapeOjsUrl,
  OpenAlexLimitError,
} from './lib/providers.js';
import { fillFromCrossref, scrapeEric, scrapeGaruda, scrapeJstage, scrapePlos, scrapePubmed } from './lib/sources.js';
import { scrapeCombined } from './lib/combined.js';
import { TOP_JOURNALS, FIELDS_OF_STUDY, POPULAR_PRESETS } from './lib/catalog.js';
import { verifySingleJournal, batchVerifyJournals } from './lib/verification.js';
import { findCover, readCover } from './lib/covers.js';
import { findPdf } from './lib/preview.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SCRAPERS = {
  verified: (criteria) => scrapeCombined(criteria, { verifiedOnly: true }),
  all: (criteria) => scrapeCombined(criteria, { verifiedOnly: false }),
  openalex: scrapeOpenAlex,
  doaj: scrapeDoaj,
  pubmed: scrapePubmed,
  garuda: scrapeGaruda,
  eric: scrapeEric,
  plos: scrapePlos,
  jstage: scrapeJstage,
  crossref: scrapeCrossref,
  ojs: scrapeOjsUrl,
};

const DETAILS_TIMEOUT_MS = 12_000;

const app = express();
const PORT = Number(process.env.PORT) || 3456;

app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/vendor/pdfjs', express.static(path.join(__dirname, 'node_modules', 'pdfjs-dist')));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, time: new Date().toISOString() });
});

app.get('/api/catalog', async (_req, res) => {
  try {
    const verifyMap = await batchVerifyJournals({
      sourceIds: TOP_JOURNALS.map((j) => j.id),
      issns: TOP_JOURNALS.map((j) => j.issn),
    });
    const enriched = TOP_JOURNALS.map((j) => ({
      ...j,
      verification: verifyMap.get(j.id) || verifyMap.get(j.issn) || null,
    }));
    res.json({
      topJournals: enriched,
      fieldsOfStudy: FIELDS_OF_STUDY,
      popularPresets: POPULAR_PRESETS,
    });
  } catch {
    res.json({
      topJournals: TOP_JOURNALS,
      fieldsOfStudy: FIELDS_OF_STUDY,
      popularPresets: POPULAR_PRESETS,
    });
  }
});

app.get('/api/verify', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 2) {
    return res.status(400).json({ error: 'Masukkan nama jurnal atau ISSN minimal 2 karakter.' });
  }
  const controller = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) controller.abort();
  });
  try {
    const report = await verifySingleJournal(q, controller.signal);
    res.json(report);
  } catch (err) {
    if (err.name === 'AbortError') return;
    res.status(502).json({ error: err.message || 'Gagal memverifikasi jurnal.' });
  }
});

app.get('/api/journals', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 2) return res.json({ journals: [] });

  const controller = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) controller.abort();
  });

  try {
    const journals = await searchJournals(q, controller.signal);
    res.json({ journals });
  } catch (err) {
    if (err.name === 'AbortError') return;
    res.status(502).json({ error: err.message || 'Gagal mencari daftar jurnal.' });
  }
});

/**
 * Resolve real journal/book cover images; streams one NDJSON line per item as soon as it is known.
 */
app.post('/api/covers', async (req, res) => {
  const items = Array.isArray(req.body?.items) ? req.body.items.slice(0, 200) : [];
  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.flushHeaders();
  await Promise.all(
    items.map(async (item) => {
      const found = await findCover(item).catch(() => null);
      if (found && !res.destroyed) res.write(`${JSON.stringify(found)}\n`);
    })
  );
  res.end();
});

app.get('/api/cover/:id', async (req, res) => {
  const cover = await readCover(req.params.id);
  if (!cover) return res.status(404).end();
  res.setHeader('Content-Type', cover.type);
  res.setHeader('Cache-Control', 'public, max-age=604800');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // SVG dari situs luar tidak boleh menjalankan skrip bila dibuka langsung.
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
  res.send(cover.body);
});

/** PDF artikel untuk modal preview; hanya berkas yang isinya benar-benar PDF yang diteruskan. */
app.get('/api/preview', async (req, res) => {
  const pdf = await findPdf(req.query);
  if (!pdf) return res.status(404).json({ error: 'PDF artikel ini tidak bisa diambil.' });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Pdf-Host', new URL(pdf.url).hostname);
  res.send(pdf.body);
});

/**
 * SSE endpoint for live journal scraping progress and incremental results.
 */
app.get('/api/scrape', async (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const sendEvent = (event, data) => {
    if (res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  const controller = new AbortController();
  req.on('close', () => {
    if (!res.writableEnded) controller.abort();
  });

  const provider = String(req.query.provider || 'verified').toLowerCase();
  const sourceIds = String(req.query.sourceIds || req.query.sourceId || '').trim();
  const issns = String(req.query.issns || req.query.issn || '').trim();
  const journalName = String(req.query.journal || '').trim();
  const conceptId = String(req.query.conceptId || '').trim();
  const conceptName = String(req.query.conceptName || '').trim();
  const keyword = String(req.query.keyword || '').trim();
  const customUrl = String(req.query.url || '').trim();
  const yearFrom = req.query.yearFrom ? Number(req.query.yearFrom) : undefined;
  const yearTo = req.query.yearTo ? Number(req.query.yearTo) : undefined;
  const openAccessOnly = req.query.openAccess === 'true';
  const minCitations = Math.max(0, Number(req.query.minCitations) || 0);
  const minQuality = Math.max(0, Number(req.query.minQuality) || 0);
  const hideOutdated = req.query.hideOutdated === 'true';
  const upToDateMinYear = Number(req.query.upToDateMinYear) || 2022;
  const hasDoi = req.query.hasDoi === 'true';
  const hasAbstract = req.query.hasAbstract === 'true';
  const hasPdf = req.query.hasPdf === 'true';
  const sort = String(req.query.sort || 'relevance');
  const requestedLimit = Number(req.query.limit) || 40;
  const limit = Math.min(200, Math.max(1, requestedLimit));

  if (provider === 'ojs' && !customUrl) {
    sendEvent('error', { message: 'Masukkan URL jurnal OJS terlebih dahulu.' });
    return res.end();
  }

  if (provider !== 'ojs' && !sourceIds && !issns && !journalName && !conceptId && !keyword) {
    sendEvent('error', { message: 'Pilih jurnal/ISSN, bidang ilmu, atau masukkan minimal satu keyword.' });
    return res.end();
  }

  if (yearFrom && yearTo && yearFrom > yearTo) {
    sendEvent('error', { message: 'Tahun awal tidak boleh lebih besar dari tahun akhir.' });
    return res.end();
  }

  const startedAt = Date.now();
  let sentCount = 0;
  const callbacks = {
    signal: controller.signal,
    onProgress: (info) => sendEvent('progress', info),
    onBatch: (items) => {
      sentCount += items.length;
      sendEvent('batch', { items });
    },
    onUpdate: (items) => sendEvent('update', { items }),
  };

  const criteria = {
    url: customUrl,
    sourceIds,
    issns,
    journalName,
    conceptId,
    conceptName,
    keyword,
    yearFrom,
    yearTo,
    openAccessOnly,
    minCitations,
    minQuality,
    hideOutdated,
    upToDateMinYear,
    hasDoi,
    hasAbstract,
    hasPdf,
    sort,
    limit,
    ...callbacks,
  };

  try {
    const scrape = SCRAPERS[provider];
    if (!scrape) throw new Error(`Sumber data "${provider}" tidak dikenal.`);
    let outcome;
    try {
      outcome = await scrape(criteria);
    } catch (err) {
      if (!(err instanceof OpenAlexLimitError) || sentCount > 0 || !(keyword || issns || journalName)) throw err;
      // DOAJ hanya berisi jurnal Open Access, jadi filter Open Access tetap terpenuhi.
      const [name, fallback] = openAccessOnly ? ['DOAJ', scrapeDoaj] : ['Crossref', scrapeCrossref];
      sendEvent('progress', { stage: 'fetch', message: `OpenAlex sedang tidak tersedia, mencari lewat ${name}…`, current: 0, total: limit });
      outcome = await fallback(criteria);
      outcome.note = `${err.message} Hasil ini diambil dari ${name}.`;
    }

    // Artikel sudah tampil; sitasi dan nomor terbitan yang kosong menyusul.
    if (outcome.items.some((a) => a.doi && a.citations === null)) {
      sendEvent('progress', { stage: 'details', message: 'Melengkapi sitasi dan nomor terbitan…', current: outcome.items.length, total: outcome.items.length });
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(DETAILS_TIMEOUT_MS)]);
      const items = await fillFromCrossref(outcome.items, signal).catch(() => []);
      if (items.length) callbacks.onUpdate(items);
    }

    sendEvent('done', {
      count: outcome.items.length,
      totalAvailable: outcome.totalAvailable,
      resolvedJournal: outcome.resolvedJournal || journalName || issns,
      durationMs: Date.now() - startedAt,
      note: outcome.note || null,
    });
  } catch (err) {
    if (err.name === 'AbortError') return;
    sendEvent('error', { message: err.message || 'Terjadi kesalahan saat men-scrape jurnal.' });
  } finally {
    if (!res.writableEnded) res.end();
  }
});

// SPA fallback
app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`JurnalLens berjalan di http://localhost:${PORT}`);
});
