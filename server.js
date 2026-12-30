import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  searchJournals,
  scrapeOpenAlex,
  scrapeCrossref,
  scrapeDoaj,
  scrapeOjsUrl,
} from './lib/providers.js';
import { TOP_JOURNALS, FIELDS_OF_STUDY, POPULAR_PRESETS } from './lib/catalog.js';
import { verifySingleJournal, batchVerifyJournals } from './lib/verification.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3456;

app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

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

  const provider = String(req.query.provider || 'openalex').toLowerCase();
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
  const callbacks = {
    signal: controller.signal,
    onProgress: (info) => sendEvent('progress', info),
    onBatch: (items) => sendEvent('batch', { items }),
  };

  try {
    let outcome;
    if (provider === 'openalex') {
      outcome = await scrapeOpenAlex({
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
      });
    } else if (provider === 'crossref') {
      outcome = await scrapeCrossref({
        issns,
        journalName,
        keyword,
        yearFrom,
        yearTo,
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
      });
    } else if (provider === 'doaj') {
      outcome = await scrapeDoaj({
        issns,
        journalName,
        keyword,
        yearFrom,
        yearTo,
        minQuality,
        hideOutdated,
        upToDateMinYear,
        hasDoi,
        hasAbstract,
        hasPdf,
        limit,
        ...callbacks,
      });
    } else if (provider === 'ojs') {
      outcome = await scrapeOjsUrl({
        url: customUrl,
        keyword,
        yearFrom,
        yearTo,
        minQuality,
        hideOutdated,
        upToDateMinYear,
        hasDoi,
        hasAbstract,
        hasPdf,
        limit,
        ...callbacks,
      });
    } else {
      throw new Error(`Sumber data "${provider}" tidak dikenal.`);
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
