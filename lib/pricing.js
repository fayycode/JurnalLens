/**
 * Tarif rangkuman AI dalam token.
 *
 * Harga jual = perkiraan biaya Claude × kurs × (1 + keuntungan), lalu ditambah potongan payment gateway.
 * 1 token selalu Rp100, jadi yang berubah mengikuti kurs dan panjang artikel adalah jumlah tokennya.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const TOKEN_IDR = 100;
/** Harganya rata, tanpa diskon, supaya keuntungan tipisnya tidak habis di paket besar. */
export const PACKAGES = [100, 250, 500, 1000].map((tokens) => ({ tokens, price: tokens * TOKEN_IDR }));

const MARGIN = readPercent(process.env.TOKEN_MARGIN, 20);
const GATEWAY_FEE = 0.02; // potongan tertinggi dari metode yang dibuka: GoPay dan ShopeePay 2%, QRIS 0,7%
const MIN_TOKENS = 5;
const EXPECTED_OUTPUT_TOKENS = 2000;

// Dolar per sejuta token Claude. Model cadangan dipakai bila model utama menolak.
const USD_PER_MILLION = {
  'claude-opus-5-6': [4, 20],
  'claude-opus-5-5': [4, 20],
};
const HIGHEST_PRICE = [5, 25];

const RATE_URL = 'https://api.frankfurter.dev/v1/latest?base=USD&symbols=IDR';
const RATE_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.cache', 'usd-idr.json');
const RATE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const RATE_RETRY_MS = 60 * 60 * 1000;
const FALLBACK_RATE = 18_500;
const isPlausibleRate = (rate) => Number.isFinite(rate) && rate > 12_000 && rate < 30_000;

function readPercent(raw, fallback) {
  const value = raw === undefined || raw === '' ? fallback : Number(raw);
  if (!Number.isFinite(value) || value < 0 || value > 500) throw new Error('TOKEN_MARGIN harus berupa persen antara 0 dan 500.');
  return value / 100;
}

let saved = null; // { rate, at }
let nextAttempt = 0;

/** Kurs dolar terbaru (diperbarui harian), atau nilai tetap dari USD_IDR. */
export async function usdToIdr() {
  const fixed = Number(process.env.USD_IDR);
  if (isPlausibleRate(fixed)) return fixed;
  saved ??= await readFile(RATE_FILE, 'utf8').then(JSON.parse).catch(() => ({ rate: null, at: 0 }));
  const now = Date.now();
  if (now - saved.at > RATE_MAX_AGE_MS && now >= nextAttempt) {
    nextAttempt = now + RATE_RETRY_MS;
    try {
      const { rates } = await (await fetch(RATE_URL, { signal: AbortSignal.timeout(5000) })).json();
      if (isPlausibleRate(rates?.IDR)) {
        saved = { rate: rates.IDR, at: now };
        await mkdir(path.dirname(RATE_FILE), { recursive: true });
        await writeFile(RATE_FILE, JSON.stringify(saved));
      }
    } catch {
      /* memakai kurs terakhir */
    }
  }
  return isPlausibleRate(saved.rate) ? saved.rate : FALLBACK_RATE;
}

const usdCost = (model, input, output) => {
  const [inputPrice, outputPrice] = USD_PER_MILLION[model] || HIGHEST_PRICE;
  return (input * inputPrice + output * outputPrice) / 1_000_000;
};

/** Harga satu rangkuman, dihitung sebelum dibuat dan tidak berubah setelah disetujui. */
export async function priceInTokens(model, inputTokens) {
  const cost = usdCost(model, inputTokens, EXPECTED_OUTPUT_TOKENS) * (await usdToIdr());
  return Math.max(MIN_TOKENS, Math.ceil((cost * (1 + MARGIN)) / (1 - GATEWAY_FEE) / TOKEN_IDR));
}

/** Biaya Claude yang sebenarnya, termasuk percobaan yang dilanjutkan model cadangan. */
export async function actualCostIdr(message) {
  const runs = message.usage.iterations?.length ? message.usage.iterations : [message.usage];
  const usd = runs.reduce((sum, run) => sum + usdCost(run.model || message.model, run.input_tokens, run.output_tokens), 0);
  return Math.round(usd * (await usdToIdr()));
}
