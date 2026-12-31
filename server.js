import express from 'express';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { waitUntil } from '@vercel/functions';
import {
  searchJournals,
  scrapeOpenAlex,
  scrapeCrossref,
  scrapeDoaj,
  scrapeOjsUrl,
  OpenAlexLimitError,
} from './lib/providers.js';
import { fillFromCrossref, findGarudaUrl, scrapeEric, scrapeGaruda, scrapeJstage, scrapePlos, scrapePubmed } from './lib/sources.js';
import { scrapeCombined } from './lib/combined.js';
import { TOP_JOURNALS, FIELDS_OF_STUDY, POPULAR_PRESETS } from './lib/catalog.js';
import { verifySingleJournal, batchVerifyJournals } from './lib/verification.js';
import { findCover, readCover } from './lib/covers.js';
import { findPdf } from './lib/preview.js';
import { findRetraction, retractionDataDate, startRetractionUpdates } from './lib/retractions.js';
import { findArticle, findReferences, findSimilar } from './lib/related.js';
import { translateKeyword } from './lib/translate.js';
import { summarizeArticle } from './lib/summary.js';
import { accountRoutes, currentUser, sameOriginOnly } from './lib/account-routes.js';
import { tokenRoutes } from './lib/token-routes.js';
import { isBillingOn, startTokenService } from './lib/tokens.js';
import { isPersistent } from './lib/db.js';
import { isServerless } from './lib/storage.js';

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
const GARUDA_TIMEOUT_MS = 15_000;

const app = express();
const PORT = Number(process.env.PORT) || 3456;

// Isi TRUST_PROXY (mis. 1) bila server berada di belakang proxy HTTPS.
const proxies = process.env.TRUST_PROXY || (isServerless ? '1' : '');
if (proxies) app.set('trust proxy', Number(proxies) || proxies);

app.use('/api', accountRoutes); // punya batas ukuran sendiri, jadi dipasang sebelum pembaca JSON umum
app.use(express.json({ limit: '1mb' }));
app.use('/api', tokenRoutes);
// Alamat halaman tanpa .html: /harga, /kontak. Di Vercel hal yang sama diatur `cleanUrls` di vercel.json.
app.get(/^\/([\w-]+)\.html$/, (req, res) => {
  const page = req.params[0] === 'index' ? '' : req.params[0];
  res.redirect(308, `/${page}${req.originalUrl.slice(req.path.length)}`);
});
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));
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
  const cover = await readCover(req.params.id, req.query.item);
  if (!cover) return res.status(404).end();
  res.setHeader('Content-Type', cover.type);
  res.setHeader('Cache-Control', 'public, max-age=604800, s-maxage=604800');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // SVG dari situs luar tidak boleh menjalankan skrip bila dibuka langsung.
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
  res.send(cover.body);
});

function* chunksOf(buffer, size = 256 * 1024) {
  for (let at = 0; at < buffer.length; at += size) yield buffer.subarray(at, at + size);
}

/** PDF artikel untuk modal preview; hanya berkas yang isinya benar-benar PDF yang diteruskan. */
app.get('/api/preview', async (req, res) => {
  const pdf = await findPdf(req.query);
  if (!pdf) return res.status(404).json({ error: 'PDF artikel ini tidak bisa diambil.' });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Pdf-Host', new URL(pdf.url).hostname);
  // Dikirim bertahap, karena Vercel membatasi jawaban sekali kirim sampai 4,5 MB.
  Readable.from(chunksOf(pdf.body)).pipe(res);
});

const textParam = (value, max = 1000) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const readRef = (query) => ({ id: textParam(query.id), doi: textParam(query.doi, 300), title: textParam(query.title) });

/** Data tambahan untuk satu artikel; 404 berarti sumbernya tidak punya. */
const lookup = (find, missing) => async (req, res) => {
  const ref = readRef(req.query);
  if (!ref.doi && !ref.title) return res.status(400).json({ error: 'Butuh DOI atau judul artikel.' });
  const found = await find(ref).catch(() => null);
  if (!found) return res.status(404).json({ error: missing });
  res.json(found);
};

app.get('/api/references', lookup(findReferences, 'Daftar referensi artikel ini tidak tersedia di Crossref, PubMed, maupun Semantic Scholar.'));
app.get('/api/similar', lookup(findSimilar, 'Belum ada rekomendasi untuk artikel ini.'));
app.get('/api/article', lookup((ref) => ref.doi && findArticle(ref), 'Detail artikel ini tidak ditemukan.'));

/** `url` kosong berarti artikelnya tidak tercatat di Garuda; 502 berarti Garuda tidak bisa ditanya. */
app.get('/api/garuda', async (req, res) => {
  try {
    res.json({ url: await findGarudaUrl(readRef(req.query), AbortSignal.timeout(GARUDA_TIMEOUT_MS)) });
  } catch (err) {
    console.warn(`Garuda: ${err.message}`);
    res.status(502).json({ error: 'Garuda tidak merespons.', code: err.code });
  }
});

/** Status penarikan terbaru untuk artikel tersimpan. */
app.post('/api/retractions', (req, res) => {
  const items = Array.isArray(req.body?.items) ? req.body.items.slice(0, 5000) : [];
  const found = items.map((item) => [textParam(item?.id), findRetraction(readRef(item || {}))]).filter(([, retraction]) => retraction);
  res.json({ date: retractionDataDate(), found: Object.fromEntries(found) });
});

/** Rangkuman AI; satu baris NDJSON per potongan teks. */
app.post('/api/summary', sameOriginOnly, async (req, res) => {
  const body = req.body || {};
  const article = {
    ...readRef(body),
    authors: Array.isArray(body.authors) ? body.authors.slice(0, 20).map((a) => textParam(a, 200)) : [],
    journal: textParam(body.journal, 300),
    year: Number(body.year) || null,
    abstract: textParam(body.abstract, 20_000),
    pdfUrl: textParam(body.pdfUrl),
    landingUrl: textParam(body.landingUrl),
  };
  if (!article.title) return res.status(400).json({ error: 'Artikel tidak valid.' });

  const controller = new AbortController();
  res.on('close', () => controller.abort());
  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Accel-Buffering', 'no'); // Nginx meneruskan tiap potongan tanpa menahannya
  const send = (event) => !res.destroyed && res.write(`${JSON.stringify(event)}\n`);
  try {
    const billing = isBillingOn ? { user: await currentUser(req), agreedTokens: Number.isInteger(body.agreedTokens) ? body.agreedTokens : null } : null;
    const work = summarizeArticle(article, { signal: controller.signal, send, refresh: body.refresh === true, billing });
    waitUntil(work.catch(() => {})); // Vercel tidak menghentikannya walau pembacanya pergi
    await work;
  } catch (err) {
    if (!controller.signal.aborted) send({ type: 'error', code: err.code, message: err.message });
  }
  res.end();
});

/**
 * SSE endpoint for live journal scraping progress and incremental results.
 */
app.get('/api/scrape', async (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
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
  const sintaRanks = [...new Set(String(req.query.sinta || '').split(',').map(Number))].filter((n) => n >= 1 && n <= 6);
  const bilingual = req.query.bilingual === 'true';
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
    sintaRanks: sintaRanks.length ? sintaRanks : undefined,
    accept: sintaRanks.length ? (a) => sintaRanks.includes(a.sinta?.rank) : undefined,
    ...callbacks,
  };

  try {
    const scrape = SCRAPERS[provider];
    if (!scrape) throw new Error(`Sumber data "${provider}" tidak dikenal.`);

    let translationNote = null;
    if (bilingual && keyword && provider !== 'ojs') {
      sendEvent('progress', { stage: 'translate', message: 'Mencari padanan kata kunci…', current: 0, total: limit });
      try {
        criteria.translation = await translateKeyword(keyword, controller.signal);
        if (criteria.translation) sendEvent('translation', criteria.translation);
      } catch (err) {
        if (controller.signal.aborted) throw err;
        translationNote = 'Penerjemah kata kunci tidak merespons, jadi hanya kata kunci asli yang dicari.';
      }
    }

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
      garudaBlocked: outcome.garudaBlocked,
      note: [outcome.note, translationNote].filter(Boolean).join(' ') || null,
    });
  } catch (err) {
    if (err.name === 'AbortError') return;
    sendEvent('error', { message: err.message || 'Terjadi kesalahan saat men-scrape jurnal.', code: err.code });
  } finally {
    if (!res.writableEnded) res.end();
  }
});

// SPA fallback
app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

await startRetractionUpdates();
if (!isPersistent) console.warn('Akun, token, dan rangkuman AI mati karena TURSO_DATABASE_URL belum diisi. Langkahnya ada di README.');
startTokenService();

app.listen(PORT, () => {
  console.log(`JurnalLens berjalan di http://localhost:${PORT}`);
});
