/**
 * Saldo token pengguna dan pengisiannya lewat Midtrans.
 *
 * Saldo selalu dijumlahkan dari buku catatan (`token_ledger`), jadi tidak ada angka saldo terpisah yang bisa meleset.
 * Token hanya masuk setelah server menanyakan status pembayarannya langsung ke Midtrans; pemberitahuan (webhook)
 * dan kabar dari browser cuma pemicu untuk bertanya, sehingga pemberitahuan palsu tidak ada gunanya.
 */
import { randomBytes } from 'node:crypto';
import { AccountError, db } from './accounts.js';
import { PACKAGES } from './pricing.js';

/** `TOKEN_BILLING=off` mengembalikan rangkuman gratis dengan batas harian. */
export const isBillingOn = process.env.TOKEN_BILLING !== 'off';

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

export const paymentMode = () => (SERVER_KEY ? (IS_LIVE ? 'live' : 'sandbox') : 'off');

// Catatan uang tetap ada walau akunnya dihapus, tetapi tidak lagi menunjuk siapa pemiliknya.
db.exec(`
  CREATE TABLE IF NOT EXISTS topups (
    order_id TEXT PRIMARY KEY,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    tokens INTEGER NOT NULL,
    price INTEGER NOT NULL,
    mode TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at INTEGER NOT NULL,
    paid_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS topups_by_user ON topups (user_id, created_at);
  CREATE TABLE IF NOT EXISTS token_ledger (
    id INTEGER PRIMARY KEY,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    kind TEXT NOT NULL,
    tokens INTEGER NOT NULL,
    note TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'done',
    cost_idr INTEGER,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS ledger_by_user ON token_ledger (user_id, created_at);
`);

const sql = {
  userByEmail: db.prepare('SELECT id FROM users WHERE email = ?'),
  balance: db.prepare("SELECT COALESCE(SUM(tokens), 0) AS n FROM token_ledger WHERE user_id = ? AND state != 'cancelled'"),
  addEntry: db.prepare('INSERT INTO token_ledger (user_id, kind, tokens, note, state, created_at) VALUES (?, ?, ?, ?, ?, ?)'),
  settle: db.prepare("UPDATE token_ledger SET state = 'done', cost_idr = ? WHERE id = ? AND state = 'hold'"),
  cancel: db.prepare("UPDATE token_ledger SET state = 'cancelled' WHERE id = ? AND state = 'hold'"),
  cancelAll: db.prepare("UPDATE token_ledger SET state = 'cancelled' WHERE state = 'hold'"),
  failures: db.prepare("SELECT COUNT(*) AS n FROM token_ledger WHERE user_id = ? AND kind = 'summary' AND state = 'cancelled' AND created_at > ?"),
  history: db.prepare("SELECT kind, tokens, note, state, created_at AS at FROM token_ledger WHERE user_id = ? AND state != 'cancelled' ORDER BY id DESC LIMIT 20"),
  addTopup: db.prepare('INSERT INTO topups (order_id, user_id, tokens, price, mode, created_at) VALUES (?, ?, ?, ?, ?, ?)'),
  deleteTopup: db.prepare("DELETE FROM topups WHERE order_id = ? AND status = 'pending'"),
  topup: db.prepare('SELECT * FROM topups WHERE order_id = ?'),
  recentTopups: db.prepare('SELECT COUNT(*) AS n FROM topups WHERE user_id = ? AND created_at > ?'),
  pendingTopups: db.prepare("SELECT * FROM topups WHERE status = 'pending' AND mode = ? AND created_at > ?"),
  setTopupPaid: db.prepare("UPDATE topups SET status = 'paid', paid_at = ? WHERE order_id = ? AND status IN ('pending', 'failed')"),
  setTopup: db.prepare('UPDATE topups SET status = ? WHERE order_id = ? AND status = ?'),
  sales: db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(price), 0) AS idr, COALESCE(SUM(tokens), 0) AS tokens FROM topups WHERE status = 'paid' AND mode = 'live'"),
  usage: db.prepare("SELECT COUNT(*) AS n, COALESCE(-SUM(tokens), 0) AS tokens, COALESCE(SUM(cost_idr), 0) AS costIdr FROM token_ledger WHERE kind = 'summary' AND state = 'done'"),
  outstanding: db.prepare("SELECT COALESCE(SUM(tokens), 0) AS n FROM token_ledger WHERE user_id IS NOT NULL AND state != 'cancelled'"),
};

function transaction(work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

// ---------- Saldo ----------

export const tokenBalance = (userId) => sql.balance.get(userId).n;
export const tokenHistory = (userId) => sql.history.all(userId);

/** Menahan token sebelum Claude dipanggil. Mengembalikan nomor catatan, atau null bila saldonya kurang. */
export function holdTokens(user, tokens, note) {
  return transaction(() => {
    if (tokenBalance(user.id) < tokens) return null;
    return Number(sql.addEntry.run(user.id, 'summary', -tokens, note, 'hold', Date.now()).lastInsertRowid);
  });
}
export const settleHold = (id, costIdr) => sql.settle.run(costIdr, id);
export const cancelHold = (id) => sql.cancel.run(id);

/** Rangkuman yang gagal tidak ditagih, tetapi tetap berbiaya bagi pemilik server, jadi jumlahnya dibatasi. */
export const hasTooManyFailures = (userId) => sql.failures.get(userId, Date.now() - DAY_MS).n >= MAX_FAILURES_PER_DAY;

// ---------- Isi token ----------

async function askMidtrans(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(15_000),
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', Authorization: `Basic ${Buffer.from(`${SERVER_KEY}:`).toString('base64')}` },
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

/** Membuat pesanan dan mengembalikan alamat halaman bayar Midtrans. */
export async function startTopup(user, tokens, returnUrl) {
  const pack = PACKAGES.find((item) => item.tokens === tokens);
  if (!pack) throw new AccountError(400, 'Paket token tidak dikenal.');
  if (!SERVER_KEY) throw new AccountError(503, 'Pembayaran belum diaktifkan di server ini.');
  if (sql.recentTopups.get(user.id, Date.now() - HOUR_MS).n >= MAX_TOPUPS_PER_HOUR) throw new AccountError(429, 'Terlalu banyak pesanan. Coba lagi satu jam lagi.');

  const orderId = `JL-${Date.now().toString(36)}-${randomBytes(8).toString('hex')}`;
  sql.addTopup.run(orderId, user.id, pack.tokens, pack.price, paymentMode(), Date.now());
  let reply;
  try {
    reply = await askMidtrans(SNAP_URL, {
      method: 'POST',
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
    sql.deleteTopup.run(orderId);
    console.error('Midtrans menolak pesanan:', reply.status, reply.data.error_messages);
    throw new AccountError(502, 'Midtrans menolak pesanan ini. Pemilik server perlu memeriksa pengaturan pembayarannya.');
  }
  return { orderId, url: reply.data.redirect_url };
}

const isPaid = (t) => t.status === 'settlement' || (t.status === 'capture' && t.fraud === 'accept');
const REVERSED = new Set(['refund', 'chargeback', 'deny', 'cancel']);
const FAILED = new Set(['expire', 'cancel', 'deny', 'failure']);

/** Mencocokkan satu pesanan dengan status di Midtrans. Aman dipanggil berkali-kali dan bersamaan. */
export async function checkTopup(orderId) {
  const order = sql.topup.get(orderId);
  if (!order || !SERVER_KEY || order.mode !== paymentMode()) return order?.status ?? null;
  const { status, data } = await askMidtrans(`${STATUS_URL}/${encodeURIComponent(orderId)}/status`);
  if (status === 404 || String(data.status_code) === '404') {
    // Metode bayarnya belum dipilih; setelah batas waktunya lewat, pesanannya dianggap batal.
    if (Date.now() - order.created_at > ABANDONED_AFTER_MS) sql.setTopup.run('failed', orderId, 'pending');
    return sql.topup.get(orderId).status;
  }
  if (status !== 200 || !data.transaction_status) throw new Error(`Midtrans menjawab ${status}`);

  const now = { status: String(data.transaction_status).toLowerCase(), fraud: String(data.fraud_status ?? '').toLowerCase() };
  const matches = data.order_id === orderId && Number(data.gross_amount) === order.price && (data.currency ?? 'IDR') === 'IDR';
  if (!matches) {
    console.error(`Pesanan ${orderId} tidak cocok dengan data Midtrans; tidak diproses.`);
    return order.status;
  }
  const record = (tokens, note) => sql.addEntry.run(order.user_id, 'topup', tokens, note, 'done', Date.now());
  transaction(() => {
    if (isPaid(now)) {
      if (sql.setTopupPaid.run(Date.now(), orderId).changes) record(order.tokens, 'Isi token');
    } else if (REVERSED.has(now.status) && sql.setTopup.run('reversed', orderId, 'paid').changes) {
      record(-order.tokens, 'Pembayaran dikembalikan');
    } else if (FAILED.has(now.status)) {
      sql.setTopup.run('failed', orderId, 'pending');
    }
  });
  if (now.status.startsWith('partial_')) console.error(`Pesanan ${orderId}: ${now.status}. Sesuaikan saldonya dengan "npm run tokens".`);
  return sql.topup.get(orderId).status;
}

export const ownsTopup = (user, orderId) => sql.topup.get(orderId)?.user_id === user.id;
export const topupTokens = (orderId) => sql.topup.get(orderId)?.tokens;

/** Dijalankan server saja (bukan skrip): membereskan sisa proses yang terputus dan memantau pembayaran yang belum selesai. */
export function startTokenService() {
  if (!isBillingOn) return;
  sql.cancelAll.run();
  if (!SERVER_KEY) return;
  if (!IS_LIVE) console.warn('Midtrans memakai mode uji coba: pembayarannya tidak sungguhan. Isi MIDTRANS_PRODUCTION=1 untuk menerima uang.');
  const recheck = async () => {
    for (const { order_id: orderId } of sql.pendingTopups.all(paymentMode(), Date.now() - RECHECK_FOR_MS)) {
      await checkTopup(orderId).catch(() => {}); // dicoba lagi di putaran berikutnya
    }
  };
  recheck();
  setInterval(recheck, RECHECK_EVERY_MS).unref();
}

// ---------- Untuk skrip pemilik server ----------

export function adjustTokens(email, tokens) {
  const user = sql.userByEmail.get(email.toLowerCase());
  if (!user) throw new AccountError(404, `Akun "${email}" tidak ditemukan.`);
  sql.addEntry.run(user.id, 'adjust', tokens, tokens > 0 ? 'Tambahan dari pemilik server' : 'Penyesuaian saldo', 'done', Date.now());
  return tokenBalance(user.id);
}

export const tokenReport = () => ({ sales: sql.sales.get(), usage: sql.usage.get(), outstanding: sql.outstanding.get().n });
