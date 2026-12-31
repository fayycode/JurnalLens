/**
 * Saldo token pengguna dan pengisiannya lewat Midtrans.
 *
 * Saldo selalu dijumlahkan dari buku catatan (`token_ledger`), jadi tidak ada angka saldo terpisah yang bisa meleset.
 * Token hanya masuk setelah server menanyakan status pembayarannya langsung ke Midtrans; pemberitahuan (webhook)
 * dan kabar dari browser cuma pemicu untuk bertanya, sehingga pemberitahuan palsu tidak ada gunanya.
 */
import { randomBytes } from 'node:crypto';
import { AccountError } from './accounts.js';
import { batch, forget, isPersistent, query, queryOne, remember } from './db.js';
import { claudeShare, gatewayFee, PACKAGES, TOKEN_IDR } from './pricing.js';
import { isServerless } from './storage.js';

/** `TOKEN_BILLING=off` mengembalikan rangkuman gratis dengan batas harian. */
export const isBillingOn = isPersistent && process.env.TOKEN_BILLING !== 'off';

const SERVER_KEY = process.env.MIDTRANS_SERVER_KEY || '';
const IS_LIVE = process.env.MIDTRANS_PRODUCTION === '1';
const HOST = IS_LIVE ? 'midtrans.com' : 'sandbox.midtrans.com';
const SNAP_URL = `${process.env.MIDTRANS_TEST_URL || `https://app.${HOST}`}/snap/v1/transactions`;
const STATUS_URL = `${process.env.MIDTRANS_TEST_URL || `https://api.${HOST}`}/v2`;
// Virtual account (Rp4.000 per transaksi) dan kartu (2,9% + Rp2.000) terlalu mahal untuk nominal sekecil ini.
const PAYMENT_METHODS = ['other_qris', 'gopay', 'shopeepay'];
const PAY_WITHIN_MINUTES = 60;
const MAX_TOPUPS_PER_HOUR = 10;
const MAX_FAILURES_PER_DAY = 5;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const RECHECK_EVERY_MS = 10 * 60 * 1000;
const RECHECK_FOR_MS = 2 * DAY_MS;
const ABANDONED_AFTER_MS = 3 * HOUR_MS;
const HOLD_FOR_MS = 15 * 60 * 1000;

const paymentMode = () => (SERVER_KEY ? (IS_LIVE ? 'live' : 'sandbox') : 'off');

// Pembayaran uji coba tidak memakai uang, tetapi tokennya sungguhan. Di server publik hanya akun ini yang boleh mencobanya.
const TESTERS = new Set((process.env.MIDTRANS_TESTERS || '').toLowerCase().split(/[\s,]+/).filter(Boolean));
const hasClaudeKey = Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);

// Saldo Claude yang habis baru ketahuan saat merangkum. Penandanya hilang setelah satu jam atau begitu ada rangkuman yang berhasil.
const NO_CREDIT = 'claude-credit-empty';
export const noteClaudeCredit = (hasCredit) => (hasCredit ? forget(NO_CREDIT) : remember(NO_CREDIT, true, HOUR_MS));

/** Boleh tidaknya pengguna ini membeli: 'live' dan 'sandbox' boleh; 'off', 'testing', 'no-ai', dan 'paused' tidak. */
export async function salesFor(user) {
  const mode = paymentMode();
  if (mode === 'sandbox' && (isServerless || TESTERS.size) && !TESTERS.has(user?.email)) return 'testing';
  // Token tidak dijual selama rangkumannya belum bisa dibuat.
  if (mode === 'live' && isServerless && !hasClaudeKey) return 'no-ai';
  if (mode === 'live' && (await queryOne('SELECT 1 AS found FROM short_lived WHERE key = ? AND until > ?', NO_CREDIT, Date.now()))) return 'paused';
  return mode;
}
const CLOSED = {
  off: 'Pembayaran belum diaktifkan di server ini.',
  testing: 'Pembayaran masih diuji coba dan belum dibuka untuk umum.',
  'no-ai': 'Isi token dibuka setelah rangkuman AI aktif di server ini.',
  paused: 'Isi token ditutup sementara karena rangkuman AI sedang berhenti. Coba lagi nanti.',
};

const ADD_ENTRY = 'INSERT INTO token_ledger (user_id, kind, tokens, note, state, created_at)';
const BALANCE = "SELECT COALESCE(SUM(tokens), 0) AS balance FROM token_ledger WHERE user_id = ? AND state != 'cancelled'";

// ---------- Saldo ----------

export const tokenBalance = async (userId) => (await queryOne(BALANCE, userId)).balance;

/** Token yang tertahan oleh proses yang terputus (server mati atau kehabisan waktu) dikembalikan. */
const releaseStaleHolds = (userId) => ["UPDATE token_ledger SET state = 'cancelled' WHERE user_id = ? AND state = 'hold' AND created_at < ?", userId, Date.now() - HOLD_FOR_MS];

export async function walletOf(userId) {
  const pending = SERVER_KEY
    ? await query("SELECT order_id FROM topups WHERE user_id = ? AND status = 'pending' AND created_at > ? ORDER BY created_at DESC LIMIT 3", userId, Date.now() - RECHECK_FOR_MS)
    : [];
  await Promise.all(pending.map(({ order_id: orderId }) => checkTopup(orderId).catch(() => {})));
  const [, [{ balance }], history] = await batch(
    releaseStaleHolds(userId),
    [BALANCE, userId],
    ["SELECT kind, tokens, note, state, created_at AS at FROM token_ledger WHERE user_id = ? AND state != 'cancelled' ORDER BY id DESC LIMIT 20", userId]
  );
  return { balance, history };
}

/** Menahan token sebelum Claude dipanggil. Mengembalikan `{id}`, atau `{problem: 'busy'|'balance'}`. */
export async function holdTokens(userId, tokens, note) {
  const now = Date.now();
  const [, [entry], [running]] = await batch(
    releaseStaleHolds(userId),
    [
      `${ADD_ENTRY} SELECT ?, 'summary', ?, ?, 'hold', ? WHERE (${BALANCE}) >= ?
        AND NOT EXISTS (SELECT 1 FROM token_ledger WHERE user_id = ? AND state = 'hold' AND note = ?) RETURNING id`,
      userId, -tokens, note, now, userId, tokens, userId, note,
    ],
    ["SELECT id FROM token_ledger WHERE user_id = ? AND state = 'hold' AND note = ?", userId, note]
  );
  if (entry) return { id: entry.id };
  return { problem: running ? 'busy' : 'balance' };
}
export const settleHold = (id, costIdr) => query("UPDATE token_ledger SET state = 'done', cost_idr = ? WHERE id = ? AND state = 'hold'", costIdr, id);
export const cancelHold = (id) => query("UPDATE token_ledger SET state = 'cancelled' WHERE id = ? AND state = 'hold'", id);
/** Batal tanpa dihitung sebagai kegagalan. */
export const dropHold = (id) => query("DELETE FROM token_ledger WHERE id = ? AND state = 'hold'", id);

/** Rangkuman yang gagal tidak ditagih, tetapi tetap berbiaya bagi pemilik server, jadi jumlahnya dibatasi. */
export async function hasTooManyFailures(userId) {
  const { n } = await queryOne("SELECT COUNT(*) AS n FROM token_ledger WHERE user_id = ? AND kind = 'summary' AND state = 'cancelled' AND created_at > ?", userId, Date.now() - DAY_MS);
  return n >= MAX_FAILURES_PER_DAY;
}

// ---------- Isi token ----------

async function askMidtrans(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(15_000),
    headers: { ...options.headers, Accept: 'application/json', 'Content-Type': 'application/json', Authorization: `Basic ${Buffer.from(`${SERVER_KEY}:`).toString('base64')}` },
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

/** Membuat pesanan dan mengembalikan alamat halaman bayar Midtrans. */
export async function startTopup(user, tokens, returnUrl) {
  const pack = PACKAGES.find((item) => item.tokens === tokens);
  if (!pack) throw new AccountError(400, 'Paket token tidak dikenal.');
  const closed = CLOSED[await salesFor(user)];
  if (closed) throw new AccountError(503, closed);
  const recent = await queryOne('SELECT COUNT(*) AS n FROM topups WHERE user_id = ? AND created_at > ?', user.id, Date.now() - HOUR_MS);
  if (recent.n >= MAX_TOPUPS_PER_HOUR) throw new AccountError(429, 'Terlalu banyak pesanan. Coba lagi satu jam lagi.');

  const orderId = `JL-${Date.now().toString(36)}-${randomBytes(8).toString('hex')}`;
  await query('INSERT INTO topups (order_id, user_id, tokens, price, mode, created_at) VALUES (?, ?, ?, ?, ?, ?)', orderId, user.id, pack.tokens, pack.price, paymentMode(), Date.now());
  let reply;
  try {
    reply = await askMidtrans(SNAP_URL, {
      method: 'POST',
      // Mengalahkan alamat di dashboard Midtrans, jadi tidak perlu diatur di sana.
      headers: returnUrl.startsWith('https://') ? { 'X-Override-Notification': `${returnUrl}/api/tokens/notify` } : {},
      body: JSON.stringify({
        transaction_details: { order_id: orderId, gross_amount: pack.price },
        item_details: [{ id: `token-${pack.tokens}`, name: `${pack.tokens} token JurnalLens`, price: pack.price, quantity: 1 }],
        enabled_payments: PAYMENT_METHODS,
        callbacks: { finish: `${returnUrl}/?topup=${orderId}` },
        expiry: { unit: 'minutes', duration: PAY_WITHIN_MINUTES },
      }),
    });
  } catch {
    // Pesanannya dibiarkan: bila ternyata sampai di Midtrans, pembayarannya tetap dikenali.
    throw new AccountError(502, 'Midtrans tidak bisa dihubungi. Coba lagi sebentar lagi.');
  }
  if (reply.status !== 201 || !reply.data.redirect_url) {
    await query("DELETE FROM topups WHERE order_id = ? AND status = 'pending'", orderId);
    console.error('Midtrans menolak pesanan:', reply.status, reply.data.error_messages);
    throw new AccountError(502, 'Midtrans menolak pesanan ini. Pemilik server perlu memeriksa pengaturan pembayarannya.');
  }
  return { orderId, url: reply.data.redirect_url };
}

const isPaid = (t) => t.status === 'settlement' || (t.status === 'capture' && t.fraud === 'accept');
const REVERSED = new Set(['refund', 'chargeback', 'deny', 'cancel']);
const FAILED = new Set(['expire', 'cancel', 'deny', 'failure']);

const topupOf = (orderId) => queryOne('SELECT * FROM topups WHERE order_id = ?', orderId);
const failTopup = (orderId) => query("UPDATE topups SET status = 'failed' WHERE order_id = ? AND status = 'pending'", orderId);

/** Token dicatat dan status pesanan diubah dalam satu transaksi, jadi pemeriksaan bersamaan tidak bisa mencatat dua kali. */
const creditTopup = (orderId, now = Date.now()) =>
  batch(
    [`${ADD_ENTRY} SELECT user_id, 'topup', tokens, 'Isi token', 'done', ? FROM topups WHERE order_id = ? AND status IN ('pending', 'failed')`, now, orderId],
    ["UPDATE topups SET status = 'paid', paid_at = ? WHERE order_id = ? AND status IN ('pending', 'failed')", now, orderId]
  );
const reverseTopup = (orderId) =>
  batch(
    [`${ADD_ENTRY} SELECT user_id, 'topup', -tokens, 'Pembayaran dikembalikan', 'done', ? FROM topups WHERE order_id = ? AND status = 'paid'`, Date.now(), orderId],
    ["UPDATE topups SET status = 'reversed' WHERE order_id = ? AND status = 'paid'", orderId]
  );

/** Mencocokkan satu pesanan dengan status di Midtrans. Aman dipanggil berkali-kali dan bersamaan. */
export async function checkTopup(orderId) {
  const order = await topupOf(orderId);
  if (!order || !SERVER_KEY || order.mode !== paymentMode()) return order?.status ?? null;
  const { status, data } = await askMidtrans(`${STATUS_URL}/${encodeURIComponent(orderId)}/status`);
  if (status === 404 || String(data.status_code) === '404') {
    // Metode bayarnya belum dipilih; setelah batas waktunya lewat, pesanannya dianggap batal.
    if (Date.now() - order.created_at > ABANDONED_AFTER_MS) await failTopup(orderId);
    return (await topupOf(orderId)).status;
  }
  if (status !== 200 || !data.transaction_status) throw new Error(`Midtrans menjawab ${status}`);

  const now = { status: String(data.transaction_status).toLowerCase(), fraud: String(data.fraud_status ?? '').toLowerCase() };
  const matches = data.order_id === orderId && Number(data.gross_amount) === order.price && (data.currency ?? 'IDR') === 'IDR';
  if (!matches) {
    console.error(`Pesanan ${orderId} tidak cocok dengan data Midtrans; tidak diproses.`);
    return order.status;
  }
  if (isPaid(now)) await creditTopup(orderId);
  else if (order.status === 'paid' && REVERSED.has(now.status)) await reverseTopup(orderId);
  else if (FAILED.has(now.status)) await failTopup(orderId);
  if (now.status.startsWith('partial_')) console.error(`Pesanan ${orderId}: ${now.status}. Sesuaikan saldonya dengan "npm run tokens".`);
  return (await topupOf(orderId)).status;
}

/** Pesanan milik pengguna ini, atau null. */
export async function findTopup(user, orderId) {
  const order = await topupOf(orderId);
  return order?.user_id === user.id ? order : null;
}

/**
 * Memantau pembayaran yang belum selesai, untuk server yang terus hidup.
 * Di Vercel pemeriksaannya terjadi lewat webhook dan setiap kali pengguna membuka akunnya.
 */
export function startTokenService() {
  if (!isBillingOn || !SERVER_KEY) return;
  if (!IS_LIVE) console.warn('Midtrans memakai mode uji coba: pembayarannya tidak sungguhan. Isi MIDTRANS_PRODUCTION=1 untuk menerima uang.');
  if (isServerless) return;
  const recheck = async () => {
    const pending = await query("SELECT order_id FROM topups WHERE status = 'pending' AND mode = ? AND created_at > ?", paymentMode(), Date.now() - RECHECK_FOR_MS);
    for (const { order_id: orderId } of pending) await checkTopup(orderId).catch(() => {}); // dicoba lagi di putaran berikutnya
  };
  const run = () => recheck().catch((err) => console.error('Pemeriksaan pembayaran:', err.message));
  run();
  setInterval(run, RECHECK_EVERY_MS).unref();
}

// ---------- Untuk skrip pemilik server ----------

export async function adjustTokens(email, tokens) {
  const user = await queryOne('SELECT id FROM users WHERE email = ?', email.toLowerCase());
  if (!user) throw new AccountError(404, `Akun "${email}" tidak ditemukan.`);
  await query(`${ADD_ENTRY} VALUES (?, 'adjust', ?, ?, 'done', ?)`, user.id, tokens, tokens > 0 ? 'Tambahan dari pemilik server' : 'Penyesuaian saldo', Date.now());
  return tokenBalance(user.id);
}

export async function tokenReport() {
  const [[sales], [usage], [{ outstanding }]] = await batch(
    ["SELECT COUNT(*) AS n, COALESCE(SUM(price), 0) AS idr FROM topups WHERE status = 'paid' AND mode = 'live'"],
    ["SELECT COUNT(*) AS n, COALESCE(-SUM(tokens), 0) AS tokens, COALESCE(SUM(cost_idr), 0) AS costIdr FROM token_ledger WHERE kind = 'summary' AND state = 'done'"],
    ["SELECT COALESCE(SUM(tokens), 0) AS outstanding FROM token_ledger WHERE user_id IS NOT NULL AND state != 'cancelled'"]
  );
  const used = usage.tokens * TOKEN_IDR;
  return {
    sales,
    usage: { ...usage, idr: used, profit: used - gatewayFee(used) - usage.costIdr },
    outstanding,
    reserve: claudeShare(Math.max(0, outstanding) * TOKEN_IDR),
  };
}
