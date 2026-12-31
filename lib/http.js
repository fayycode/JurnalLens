/**
 * Permintaan keluar ke situs dan API publik: aman dari SSRF, dibatasi ukuran, waktu, dan antreannya.
 */
import { setTimeout as sleep } from 'node:timers/promises';
import * as cheerio from 'cheerio';
import { validatePublicUrl } from './security.js';

const USER_AGENT = 'Mozilla/5.0 (compatible; JurnalLens/1.0; academic research tool)';
const PAGE_TIMEOUT_MS = 10_000;
const MAX_HTML_BYTES = 3 * 1024 * 1024;
const MAX_PER_SERVICE = 4;
const MAX_OPENALEX = 8;
const MAX_RETRY_WAIT_S = 4;

// ---------- Pembatas antrean ----------

export function createLimiter(max) {
  let active = 0;
  const waiting = [];
  return async (task) => {
    if (active >= max) await new Promise((resolve) => waiting.push(resolve));
    else active++;
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  };
}

// API bersama menolak permintaan serentak (429), jadi tiap layanan diberi antrean sendiri.
const serviceLimiters = new Map(
  ['wikimedia.org', 'wikipedia.org', 'wikidata.org', 'crossref.org', 'openalex.org'].map((d) => [
    d,
    createLimiter(d === 'openalex.org' ? MAX_OPENALEX : MAX_PER_SERVICE),
  ])
);

/** `timeout` baru dihitung saat permintaan dikirim, supaya yang masih mengantre tidak ikut gugur. */
function politeFetch(url, { signal, timeout, ...rest }) {
  const withTimeout = () => ({ ...rest, signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]) });
  const domain = new URL(url).hostname.split('.').slice(-2).join('.');
  const limiter = serviceLimiters.get(domain);
  if (!limiter) return fetch(url, withTimeout());
  return limiter(async () => {
    signal.throwIfAborted();
    const res = await fetch(url, withTimeout());
    if (res.status !== 429 && res.status !== 503) return res;
    await res.body?.cancel();
    const wait = Number(res.headers.get('retry-after')) || 1.5;
    if (wait > MAX_RETRY_WAIT_S) return new Response(null, { status: res.status }); // jatah harian habis, percuma diulang
    await sleep(wait * 1000, null, { signal });
    return fetch(url, withTimeout());
  });
}

// ---------- HTTP ----------

/** Header API key OpenAlex (opsional, OPENALEX_API_KEY); hanya dikirim ke api.openalex.org. */
export function openAlexAuth(url) {
  const key = process.env.OPENALEX_API_KEY;
  return key && new URL(url).origin === 'https://api.openalex.org' ? { Authorization: `Bearer ${key}` } : {};
}

async function readLimited(res, maxBytes) {
  const chunks = [];
  let size = 0;
  for await (const chunk of res.body) {
    size += chunk.length;
    if (size > maxBytes) throw new Error('Respons terlalu besar.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** GET dengan validasi SSRF pada setiap lompatan redirect. Null bila redirect-nya tidak berujung. */
async function followSafely(rawUrl, { signal, timeout, accept = '*/*', headers }) {
  let url = rawUrl;
  for (let hop = 0; hop < 7; hop++) {
    url = await validatePublicUrl(url);
    const res = await politeFetch(url, {
      redirect: 'manual',
      signal,
      timeout,
      headers: { 'User-Agent': USER_AGENT, Accept: accept, ...headers, ...openAlexAuth(url) },
    });
    const location = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && location) {
      await res.body?.cancel();
      url = new URL(location, url).href;
      continue;
    }
    return { url, res };
  }
  return null;
}

export async function safeGet(rawUrl, { maxBytes, ...options }) {
  const found = await followSafely(rawUrl, options);
  if (!found) return null;
  const { url, res } = found;
  if (!res.ok) {
    await res.body?.cancel();
    return null;
  }
  return { url, type: res.headers.get('content-type') || '', body: await readLimited(res, maxBytes) };
}

/** Halaman dari alamat yang diketik pengguna. Isinya tetap dibaca walau statusnya gagal, untuk mengenali halaman blokir. */
export async function getUserPage(rawUrl, { signal, timeout }) {
  const accept = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8';
  const found = await followSafely(rawUrl, { signal, timeout, accept, headers: { 'Accept-Language': 'id,en;q=0.8' } });
  if (!found) throw new Error('Halaman ini terus dialihkan.');
  const { url, res } = found;
  return { url, status: res.status, ok: res.ok, html: (await readLimited(res, MAX_HTML_BYTES)).toString('utf8') };
}

export async function getJson(url, signal) {
  try {
    const res = await safeGet(url, { signal, timeout: 9000, accept: 'application/json', maxBytes: MAX_HTML_BYTES });
    return res ? JSON.parse(res.body.toString('utf8')) : null;
  } catch {
    return null;
  }
}

export async function getPage(url, signal) {
  if (!/^https?:\/\//i.test(url || '')) return null;
  try {
    const res = await safeGet(url, {
      signal,
      timeout: PAGE_TIMEOUT_MS,
      accept: 'text/html,application/xhtml+xml',
      maxBytes: MAX_HTML_BYTES,
    });
    if (!res || !/html/i.test(res.type)) return null;
    const html = res.body.toString('utf8');
    return { url: res.url, html, $: cheerio.load(html) };
  } catch {
    return null;
  }
}
