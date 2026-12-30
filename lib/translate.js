/**
 * Padanan kata kunci Indonesia–Inggris lewat MyMemory (gratis, tanpa akun).
 * Yang dikirim ke sana hanya kata kuncinya.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CACHE_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.cache', 'translations.json');
const TIMEOUT_MS = 5000;
const MAX_LENGTH = 200;
const MAX_CACHED = 5000;

const cache = new Map(await readFile(CACHE_FILE, 'utf8').then(JSON.parse).catch(() => []));

const plain = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Membuang noda memori terjemahan: "A. Character Education", "Kecerdasan Buatan.", "k a t a". */
export function cleanTranslation(text, original) {
  const clean = String(text || '')
    .replace(/^\s*(?:\d+|[a-z])[.)]\s+/i, '')
    .replace(/[\s.,;:!?]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  const words = clean.split(' ');
  const spelledOut = words.length > 3 && words.filter((w) => w.length === 1).length > words.length / 2;
  if (!clean || spelledOut || clean.length > original.length * 4 + 20 || /[<>{}|=]/.test(clean)) return '';
  return clean.toLowerCase();
}

async function request(text, pair, signal) {
  const url = new URL('https://api.mymemory.translated.net/get');
  url.searchParams.set('q', text);
  url.searchParams.set('langpair', pair);
  const res = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]) });
  if (!res.ok) throw new Error(`MyMemory HTTP ${res.status}`);
  const data = await res.json();
  if (Number(data.responseStatus) !== 200) throw new Error(String(data.responseDetails || 'MyMemory gagal.'));
  const options = [data.responseData?.translatedText, ...(data.matches || []).map((m) => m.translation)];
  return options.map((option) => cleanTranslation(option, text)).find(Boolean) || '';
}

/**
 * @returns {Promise<{id: string, en: string, from: 'id'|'en'} | null>} null bila tidak ada padanan yang berbeda.
 */
export async function translateKeyword(keyword, signal) {
  const text = keyword.trim().replace(/\s+/g, ' ');
  if (!/\p{L}{2}/u.test(text) || text.length > MAX_LENGTH) return null;
  const key = text.toLowerCase();
  if (cache.has(key)) return cache.get(key);

  const [en, id] = await Promise.all([request(text, 'id|en', signal), request(text, 'en|id', signal)]);
  // Kata kunci Inggris kembali apa adanya bila diterjemahkan "dari Indonesia", dan sebaliknya.
  let result = null;
  if (en && plain(en) !== plain(text)) result = { id: text, en, from: 'id' };
  else if (id && plain(id) !== plain(text)) result = { id, en: text, from: 'en' };

  if (cache.size >= MAX_CACHED) cache.delete(cache.keys().next().value);
  cache.set(key, result);
  mkdir(path.dirname(CACHE_FILE), { recursive: true })
    .then(() => writeFile(CACHE_FILE, JSON.stringify([...cache])))
    .catch((err) => console.warn('Cache terjemahan gagal disimpan:', err.message));
  return result;
}
