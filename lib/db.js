/**
 * Basis data: SQLite di komputer ini, atau Turso (libSQL) bila TURSO_DATABASE_URL diisi.
 *
 * Keduanya dipakai lewat `query` dan `batch` yang sama. Isi satu `batch` berlaku seluruhnya atau tidak sama sekali;
 * logika yang rawan rebutan ditulis dalam satu batch, karena di Vercel beberapa proses bisa berjalan bersamaan.
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DATA_DIR, isServerless } from './storage.js';

const REMOTE_URL = process.env.TURSO_DATABASE_URL || '';

/** Tanpa ini, akun dan saldo token bisa lenyap sewaktu-waktu, jadi keduanya dimatikan. */
export const isPersistent = Boolean(REMOTE_URL) || !isServerless;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE,
    email_verified INTEGER NOT NULL,
    google_id TEXT UNIQUE,
    salt BLOB,
    hash BLOB,
    revision INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS records (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    id TEXT NOT NULL,
    data TEXT,
    updated_at INTEGER NOT NULL,
    revision INTEGER NOT NULL,
    PRIMARY KEY (user_id, kind, id)
  )`,
  'CREATE INDEX IF NOT EXISTS records_by_revision ON records (user_id, revision)',
  // Catatan uang tetap ada walau akunnya dihapus, tetapi tidak lagi menunjuk siapa pemiliknya.
  `CREATE TABLE IF NOT EXISTS topups (
    order_id TEXT PRIMARY KEY,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    tokens INTEGER NOT NULL,
    price INTEGER NOT NULL,
    mode TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at INTEGER NOT NULL,
    paid_at INTEGER
  )`,
  'CREATE INDEX IF NOT EXISTS topups_by_user ON topups (user_id, created_at)',
  `CREATE TABLE IF NOT EXISTS token_ledger (
    id INTEGER PRIMARY KEY,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    kind TEXT NOT NULL,
    tokens INTEGER NOT NULL,
    note TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'done',
    cost_idr INTEGER,
    created_at INTEGER NOT NULL
  )`,
  'CREATE INDEX IF NOT EXISTS ledger_by_user ON token_ledger (user_id, created_at)',
  `CREATE TABLE IF NOT EXISTS summaries (
    id TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  // Penghitung percobaan, kode email, dan proses masuk Google yang sedang berlangsung.
  `CREATE TABLE IF NOT EXISTS short_lived (
    key TEXT PRIMARY KEY,
    value TEXT,
    count INTEGER NOT NULL DEFAULT 0,
    until INTEGER NOT NULL
  )`,
];

async function openLocal() {
  const { DatabaseSync } = await import('node:sqlite');
  mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path.join(DATA_DIR, 'jurnallens.db'));
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000');
  const prepared = new Map();
  const run = ([sql, ...args]) => {
    if (!prepared.has(sql)) prepared.set(sql, db.prepare(sql));
    return prepared.get(sql).all(...args);
  };
  return (statements) => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const results = statements.map(run);
      db.exec('COMMIT');
      return results;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  };
}

async function openRemote() {
  const { createClient } = await import('@libsql/client/web');
  const client = createClient({ url: REMOTE_URL, authToken: process.env.TURSO_AUTH_TOKEN });
  return async (statements) => {
    const results = await client.batch(statements.map(([sql, ...args]) => ({ sql, args })), 'write');
    return results.map(({ rows }) => rows.map((row) => ({ ...row })));
  };
}

let opening = null;

function open() {
  opening ??= (async () => {
    const run = await (REMOTE_URL ? openRemote() : openLocal());
    await run(SCHEMA.map((sql) => [sql]));
    return run;
  })().catch((err) => {
    opening = null; // dicoba lagi pada permintaan berikutnya
    throw err;
  });
  return opening;
}

/** Menjalankan `[sql, ...nilai]` berurutan dalam satu transaksi; hasilnya daftar baris per perintah. */
export const batch = async (...statements) => (await open())(statements);

/** Menjalankan satu perintah. Perintah yang mengubah data mengembalikan baris bila memakai RETURNING. */
export const query = async (sql, ...args) => (await batch([sql, ...args]))[0];

export const queryOne = async (sql, ...args) => (await query(sql, ...args))[0] ?? null;

export const isDuplicate = (err) => /UNIQUE constraint/i.test(err.message);

// ---------- Data berumur pendek ----------

/** Menambah penghitung dan mengembalikan `{count, until}`; penghitungnya mulai lagi setelah `ttl` lewat. */
export function countUp(key, ttl) {
  const now = Date.now();
  return queryOne(
    `INSERT INTO short_lived (key, count, until) VALUES (?, 1, ?)
      ON CONFLICT (key) DO UPDATE SET count = CASE WHEN until <= ? THEN 1 ELSE count + 1 END, until = CASE WHEN until <= ? THEN excluded.until ELSE until END
      RETURNING count, until`,
    key, now + ttl, now, now
  );
}

export async function remember(key, value, ttl) {
  const now = Date.now();
  await batch(
    ['DELETE FROM short_lived WHERE until <= ?', now],
    ['INSERT INTO short_lived (key, value, until) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, count = 0, until = excluded.until', key, JSON.stringify(value), now + ttl]
  );
}

/** Mengambil sekaligus menghapus, jadi nilainya hanya bisa dipakai sekali. */
export async function takeOnce(key) {
  const row = await queryOne('DELETE FROM short_lived WHERE key = ? RETURNING value, until', key);
  return row && row.until > Date.now() ? JSON.parse(row.value) : null;
}

export const forget = (key) => query('DELETE FROM short_lived WHERE key = ?', key);
