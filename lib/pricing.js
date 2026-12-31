/**
 * Tarif rangkuman AI dalam token.
 *
 * Seluruh biayanya ditanggung pengguna:
 *   modal = tarif Claude × kurs × (1 + pajak) × (1 + selisih kurs kartu)
 *   harga = modal × (1 + keuntungan) ÷ (1 − potongan payment gateway)
 * 1 token selalu Rp100, jadi yang berubah mengikuti kurs dan panjang artikel adalah jumlah tokennya.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { queryOne } from './db.js';
import { CACHE_DIR } from './storage.js';

export const TOKEN_IDR = 100;
/** Harganya rata, tanpa diskon, supaya keuntungan tipisnya tidak habis di paket besar. */
export const PACKAGES = [100, 250, 500, 1000].map((tokens) => ({ tokens, price: tokens * TOKEN_IDR }));

const MARGIN = readPercent('TOKEN_MARGIN', 20);
const TAX = readPercent('TOKEN_TAX', 11); // PPN yang ditambahkan saat membeli saldo Claude
const CARD_FEE = readPercent('TOKEN_CARD_FEE', 3); // kurs bank penerbit kartu lebih mahal daripada kurs tengah
const GATEWAY_FEE = readPercent('MIDTRANS_FEE', 2, 50); // potongan tertinggi dari metode yang dibuka: GoPay dan ShopeePay 2%, QRIS 0,7%
const MIN_TOKENS = 5;

// Panjang jawaban Claude baru diketahui setelah selesai, jadi harganya memakai rata-rata rangkuman terakhir.
const USUAL_OUTPUT_TOKENS = 2000;
const USUAL_WEIGHT = 10; // tebakan awal dihitung setara 10 rangkuman, supaya satu yang panjang tidak langsung menaikkan harga
const RECENT_SUMMARIES = 50;

// Dolar per sejuta token Claude. Model cadangan dipakai bila model utama menolak.
const USD_PER_MILLION = {
  'claude-opus-5-6': [4, 20],
  'claude-opus-5-5': [4, 20],
};
const HIGHEST_PRICE = [5, 25];

const RATE_URL = 'https://api.frankfurter.dev/v1/latest?base=USD&symbols=IDR';
const RATE_FILE = path.join(CACHE_DIR, 'usd-idr.json');
const RATE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const RATE_RETRY_MS = 60 * 60 * 1000;
const FALLBACK_RATE = 18_500;
const isPlausibleRate = (rate) => Number.isFinite(rate) && rate > 12_000 && rate < 30_000;

function readPercent(name, fallback, max = 500) {
  const raw = process.env[name];
  const value = raw === undefined || raw === '' ? fallback : Number(raw);
  if (!Number.isFinite(value) || value < 0 || value > max) throw new Error(`${name} harus berupa persen antara 0 dan ${max}.`);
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

/** Rupiah yang benar-benar keluar dari kartu pemilik server untuk biaya Claude sebesar `usd`. */
const paidIdr = async (usd) => usd * (await usdToIdr()) * (1 + TAX) * (1 + CARD_FEE);

/** Tidak pernah di bawah tebakan awal, jadi rangkuman pendek tidak membuat harganya terlalu tipis. */
async function expectedOutputTokens() {
  const { n, total } = await queryOne(
    `SELECT COUNT(output) AS n, COALESCE(SUM(output), 0) AS total
      FROM (SELECT json_extract(data, '$.outputTokens') AS output FROM summaries ORDER BY created_at DESC LIMIT ?)`,
    RECENT_SUMMARIES
  );
  return Math.max(USUAL_OUTPUT_TOKENS, Math.ceil((USUAL_OUTPUT_TOKENS * USUAL_WEIGHT + total) / (USUAL_WEIGHT + n)));
}

/** Rincian harga satu rangkuman: `{tokens, price, cost, fee, profit}`, selain token semuanya rupiah. */
export async function priceBreakdown(model, inputTokens) {
  const cost = await paidIdr(usdCost(model, inputTokens, await expectedOutputTokens()));
  const tokens = Math.max(MIN_TOKENS, Math.ceil((cost * (1 + MARGIN)) / (1 - GATEWAY_FEE) / TOKEN_IDR));
  const price = tokens * TOKEN_IDR;
  const fee = gatewayFee(price);
  return { tokens, price, cost, fee, profit: price - fee - cost };
}

export const gatewayFee = (idr) => idr * GATEWAY_FEE;

/** Bagian penjualan yang perlu disisihkan untuk biaya Claude; sisanya keuntungan dan potongan pembayaran. */
export const claudeShare = (idr) => (idr * (1 - GATEWAY_FEE)) / (1 + MARGIN);

/** Harga satu rangkuman, dihitung sebelum dibuat dan tidak berubah setelah disetujui. */
export const priceInTokens = async (model, inputTokens) => (await priceBreakdown(model, inputTokens)).tokens;

/** Pemakaian Claude yang sebenarnya, termasuk percobaan yang dilanjutkan model cadangan. */
export async function actualUsage(message) {
  const runs = message.usage.iterations?.length ? message.usage.iterations : [message.usage];
  const usd = runs.reduce((sum, run) => sum + usdCost(run.model || message.model, run.input_tokens, run.output_tokens), 0);
  return { costIdr: Math.round(await paidIdr(usd)), outputTokens: runs.reduce((sum, run) => sum + run.output_tokens, 0) };
}
