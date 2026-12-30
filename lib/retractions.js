/**
 * Artikel yang ditarik, dari basis data Retraction Watch yang dirilis terbuka oleh Crossref.
 * Berkasnya (sekitar 70 MB) diunduh di latar belakang lalu diringkas ke `.cache`.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CACHE_DIR, isServerless } from './storage.js';

const SOURCE_URL = 'https://gitlab.com/crossref/retraction-watch-data/-/raw/main/retraction_watch.csv';
const CACHE_FILE = path.join(CACHE_DIR, 'retractions.json');
/** Dibuat saat deploy (`npm run build`), karena di Vercel tidak ada proses latar belakang untuk mengunduhnya. */
const BUNDLED_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'data', 'retractions.json');
const MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;
const RETRY_MS = 60 * 60 * 1000;
const DOWNLOAD_TIMEOUT_MS = 10 * 60 * 1000;
const MIN_RECORDS = 50_000; // berkas yang jauh lebih kecil berarti unduhannya rusak

const STATUS = { Retraction: 'retracted', 'Expression of concern': 'concern', Correction: 'corrected' };

let data = { updatedAt: 0, records: {} };

/** CSV baris demi baris; nilai berkutip boleh memuat koma dan ganti baris. */
export function* parseCsv(text) {
  let row = [];
  let start = 0;
  while (start < text.length) {
    let value;
    let end;
    if (text[start] === '"') {
      end = start + 1;
      while (end < text.length && (text[end] !== '"' || text[end + 1] === '"')) end += text[end] === '"' ? 2 : 1;
      value = text.slice(start + 1, end).replaceAll('""', '"');
      end++;
    } else {
      end = start;
      while (end < text.length && text[end] !== ',' && text[end] !== '\n') end++;
      value = text.slice(start, end).replace(/\r$/, '');
    }
    row.push(value);
    if (text[end] === '\r') end++;
    if (text[end] !== ',') {
      yield row;
      row = [];
    }
    start = end + 1;
  }
  if (row.length) yield row;
}

const cleanDoi = (doi) => (/^10\.\d{4,9}\//.test(doi.trim()) ? doi.trim().toLowerCase() : '');

/** "2/10/2026 0:00" → "2026-02-10" */
function isoDate(text) {
  const [, month, day, year] = text.match(/^(\d+)\/(\d+)\/(\d{4})/) || [];
  return year ? `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}` : '';
}

/** Satu status per artikel: peristiwa terakhir yang berlaku, dengan penarikan mengalahkan koreksi. */
export function summarize(csv) {
  const rows = parseCsv(csv);
  const header = rows.next().value;
  const column = (name) => header.indexOf(name);
  const at = Object.fromEntries(['RetractionDate', 'RetractionDOI', 'OriginalPaperDOI', 'OriginalPaperPubMedID', 'RetractionNature', 'Reason'].map((n) => [n, column(n)]));
  if (Object.values(at).includes(-1)) throw new Error('Format data Retraction Watch berubah.');

  const events = [];
  for (const row of rows) {
    const nature = row[at.RetractionNature];
    const doi = cleanDoi(row[at.OriginalPaperDOI] || '');
    const pmid = Number(row[at.OriginalPaperPubMedID]) || 0;
    if (!doi && !pmid) continue;
    events.push({
      keys: [doi, pmid && `pmid:${pmid}`].filter(Boolean),
      nature,
      date: isoDate(row[at.RetractionDate] || ''),
      notice: cleanDoi(row[at.RetractionDOI] || ''),
      reason: (row[at.Reason] || '').split(';').map((r) => r.trim()).filter(Boolean).slice(0, 4).join('; '),
    });
  }
  events.sort((a, b) => a.date.localeCompare(b.date));

  const strength = ['corrected', 'concern', 'retracted'];
  const records = {};
  for (const { keys, nature, date, notice, reason } of events) {
    const status = STATUS[nature];
    for (const key of keys) {
      if (nature === 'Reinstatement') delete records[key];
      else if (status && strength.indexOf(status) >= strength.indexOf(records[key]?.[0])) records[key] = [status, date, notice, reason];
    }
  }
  return { count: events.length, records };
}

async function download(file = CACHE_FILE) {
  const res = await fetch(SOURCE_URL, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const { count, records } = summarize(await res.text());
  if (count < MIN_RECORDS) throw new Error(`hanya ${count} catatan, kemungkinan tidak lengkap`);
  data = { updatedAt: Date.now(), records };
  const temp = `${file}.${process.pid}.tmp`;
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(temp, JSON.stringify(data));
  await rename(temp, file);
}

export const bundleRetractions = () => download(BUNDLED_FILE);

/** Memuat data tersimpan, lalu memperbaruinya di latar belakang selama server hidup. */
export async function startRetractionUpdates() {
  if (isServerless) {
    data = await readFile(BUNDLED_FILE, 'utf8').then(JSON.parse).catch(() => data);
    return;
  }
  data = await readFile(CACHE_FILE, 'utf8').then(JSON.parse).catch(() => data);
  const refresh = async () => {
    let wait = data.updatedAt + MAX_AGE_MS - Date.now();
    if (wait <= 0) {
      try {
        await download();
        wait = MAX_AGE_MS;
      } catch (err) {
        console.warn('Data artikel ditarik gagal diperbarui:', err.message);
        wait = RETRY_MS;
      }
    }
    setTimeout(refresh, wait).unref();
  };
  refresh();
}

/** Tanggal data terakhir (ISO), atau null bila belum pernah terunduh. */
export const retractionDataDate = () => (data.updatedAt ? new Date(data.updatedAt).toISOString().slice(0, 10) : null);

export function findRetraction(article) {
  const pmid = String(article.id || '').match(/^pubmed:(\d+)$/)?.[1];
  const record = data.records[(article.doi || '').toLowerCase()] || (pmid && data.records[`pmid:${pmid}`]);
  if (record) {
    const [status, date, notice, reason] = record;
    return { status, date, notice, reason };
  }
  // Penerbit menandai judulnya sendiri sebelum tercatat di basis data.
  if (/^\W*(retracted|withdrawn)\b(?:\s+article)?\s*[:\]]/i.test(article.title || '')) return { status: 'retracted', date: '', notice: '', reason: '' };
  return article.retraction || null;
}
