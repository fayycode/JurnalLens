/**
 * Akun dan sinkronisasi koleksi antarperangkat, disimpan di SQLite pada server ini.
 *
 * Koleksi berupa catatan kecil (artikel, folder, riwayat) dengan waktu ubahnya sendiri;
 * perubahan terbaru yang menang, dan penghapusan dicatat supaya tidak muncul lagi dari perangkat lain.
 */
import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createLimiter } from './http.js';
import { isMailOn, sendAlreadyRegistered, sendCode } from './mail.js';

const DATA_DIR = process.env.DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const SESSION_MS = 90 * 24 * 60 * 60 * 1000;
const TOMBSTONE_MS = 180 * 24 * 60 * 60 * 1000;
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const KINDS = new Set(['saved', 'folder', 'history']);
const MAX_RECORDS = 5000;
const MAX_RECORD_CHARS = 60_000;
const ATTEMPT_WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = { account: 10, address: 40, mail: 4 };
const CODE_MINUTES = 15;
const MAX_CODE_TRIES = 5;

export class AccountError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
export const db = new DatabaseSync(path.join(DATA_DIR, 'jurnallens.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE,
    email_verified INTEGER NOT NULL,
    google_id TEXT UNIQUE,
    salt BLOB,
    hash BLOB,
    revision INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS records (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    id TEXT NOT NULL,
    data TEXT,
    updated_at INTEGER NOT NULL,
    revision INTEGER NOT NULL,
    PRIMARY KEY (user_id, kind, id)
  );
  CREATE INDEX IF NOT EXISTS records_by_revision ON records (user_id, revision);
`);

const sql = {
  userByEmail: db.prepare('SELECT * FROM users WHERE email = ?'),
  userByGoogle: db.prepare('SELECT * FROM users WHERE google_id = ?'),
  userById: db.prepare('SELECT * FROM users WHERE id = ?'),
  addUser: db.prepare('INSERT INTO users (email, email_verified, google_id, salt, hash, created_at) VALUES (?, ?, ?, ?, ?, ?)'),
  linkGoogle: db.prepare('UPDATE users SET google_id = ?, email_verified = MAX(email_verified, ?) WHERE id = ?'),
  confirmEmail: db.prepare('UPDATE users SET google_id = CASE WHEN email_verified THEN google_id END, email_verified = 1 WHERE id = ?'),
  setPassword: db.prepare('UPDATE users SET salt = ?, hash = ? WHERE id = ?'),
  deleteUser: db.prepare('DELETE FROM users WHERE id = ?'),
  addSession: db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)'),
  session: db.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?'),
  deleteSession: db.prepare('DELETE FROM sessions WHERE token_hash = ?'),
  deleteUserSessions: db.prepare('DELETE FROM sessions WHERE user_id = ?'),
  deleteExpired: db.prepare('DELETE FROM sessions WHERE expires_at <= ?'),
  setRevision: db.prepare('UPDATE users SET revision = ? WHERE id = ?'),
  record: db.prepare('SELECT updated_at FROM records WHERE user_id = ? AND kind = ? AND id = ?'),
  recordCount: db.prepare('SELECT COUNT(*) AS n FROM records WHERE user_id = ? AND data IS NOT NULL'),
  putRecord: db.prepare(`INSERT INTO records (user_id, kind, id, data, updated_at, revision) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (user_id, kind, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, revision = excluded.revision`),
  recordsSince: db.prepare('SELECT kind, id, data, updated_at AS updatedAt FROM records WHERE user_id = ? AND revision > ?'),
  deleteOldTombstones: db.prepare('DELETE FROM records WHERE data IS NULL AND updated_at < ?'),
};
sql.deleteExpired.run(Date.now());
sql.deleteOldTombstones.run(Date.now() - TOMBSTONE_MS);

// ---------- Kata sandi ----------

const scryptAsync = promisify(scrypt);
const hashQueue = createLimiter(2); // tiap hash memakai 32 MB memori
const hashPassword = (password, salt) => hashQueue(() => scryptAsync(password.normalize('NFKC'), salt, 32, SCRYPT));
const DUMMY_SALT = randomBytes(16);

async function passwordMatches(user, password) {
  // Akun yang tidak ada tetap dihitung, supaya lamanya jawaban tidak membocorkan email yang terdaftar.
  const hash = await hashPassword(password, user?.salt ?? DUMMY_SALT);
  return Boolean(user?.hash) && timingSafeEqual(hash, user.hash);
}

function readEmail(raw) {
  const email = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (email.length > 254 || !/^[^\s@<>(),;:"\\]+@[^\s@<>(),;:"\\]+\.[a-z0-9-]{2,}$/.test(email)) throw new AccountError(400, 'Alamat email tidak valid.');
  return email;
}

function readPassword(password) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 200) throw new AccountError(400, 'Kata sandi minimal 8 karakter.');
  return password;
}

// ---------- Pembatas percobaan masuk ----------

const attempts = new Map();

function countAttempt(key, max) {
  const now = Date.now();
  if (attempts.size > 10_000) for (const [k, v] of attempts) if (v.until <= now) attempts.delete(k);
  let entry = attempts.get(key);
  if (!entry || entry.until <= now) attempts.set(key, (entry = { count: 0, until: now + ATTEMPT_WINDOW_MS }));
  if (entry.count >= max) {
    throw new AccountError(429, `Terlalu banyak percobaan. Coba lagi sekitar ${Math.ceil((entry.until - now) / 60_000)} menit lagi.`);
  }
  entry.count++;
}

// ---------- Akun ----------

const tokenHash = (token) => createHash('sha256').update(token).digest('hex');

const toPublic = (user) => ({ id: user.id, email: user.email, hasPassword: Boolean(user.hash), hasGoogle: Boolean(user.google_id) });

function startSession(user) {
  const token = randomBytes(32).toString('base64url');
  sql.addSession.run(tokenHash(token), user.id, Date.now() + SESSION_MS);
  return { token, maxAge: SESSION_MS, user: toPublic(user) };
}

function addUser(email, { isVerified = false, googleId = null, salt = null, hash = null }) {
  try {
    sql.addUser.run(email, Number(isVerified), googleId, salt, hash, Date.now());
  } catch {
    throw new AccountError(409, 'Email itu sudah terdaftar. Silakan masuk.');
  }
  return sql.userByEmail.get(email);
}

/**
 * Bila pengiriman email aktif, panggilan pertama mengirim kode dan panggilan kedua (dengan `code`) membuat akunnya.
 * Jawabannya sama untuk email yang sudah terdaftar, supaya daftar pengguna tidak bisa ditebak.
 */
export async function register({ email: rawEmail, password: rawPassword, code }, address) {
  const email = readEmail(rawEmail);
  const password = readPassword(rawPassword);
  countAttempt(`ip:${address}`, MAX_ATTEMPTS.address);
  if (isMailOn && !code) {
    await mailCode(email, 'register', Boolean(sql.userByEmail.get(email)));
    return { needsCode: true };
  }
  if (isMailOn) checkCode(email, 'register', code);
  const salt = randomBytes(16);
  const hash = await hashPassword(password, salt);
  return startSession(addUser(email, { isVerified: isMailOn, salt, hash }));
}

export async function login({ email: rawEmail, password: rawPassword }, address) {
  const email = readEmail(rawEmail);
  const password = readPassword(rawPassword);
  const key = `user:${email}:${address}`;
  countAttempt(`ip:${address}`, MAX_ATTEMPTS.address);
  countAttempt(key, MAX_ATTEMPTS.account);
  const user = sql.userByEmail.get(email);
  if (!(await passwordMatches(user, password))) throw new AccountError(401, 'Email atau kata sandi salah.');
  attempts.delete(key);
  return startSession(user);
}

/** Masuk, mendaftar, atau (bila `linkUserId` diisi) menghubungkan Google ke akun yang sudah ada. */
export function loginWithGoogle({ googleId, email: rawEmail, ownsEmail }, linkUserId) {
  const linked = sql.userByGoogle.get(googleId);
  if (linkUserId) {
    const user = sql.userById.get(linkUserId);
    if (!user || user.google_id || linked) throw new AccountError(409, 'Akun Google itu sudah terhubung ke akun JurnalLens lain.');
    sql.linkGoogle.run(googleId, Number(ownsEmail && rawEmail.toLowerCase() === user.email), user.id);
    return startSession(sql.userById.get(user.id));
  }
  if (linked) return startSession(linked);
  const email = readEmail(rawEmail);
  const existing = sql.userByEmail.get(email);
  if (!existing) return startSession(addUser(email, { isVerified: ownsEmail, googleId }));
  // Digabung otomatis hanya bila kedua pihak terbukti memiliki emailnya; kalau tidak, akun orang lain bisa diambil alih.
  if (!ownsEmail || !existing.email_verified || existing.google_id) {
    throw new AccountError(409, 'Email ini sudah punya akun dengan kata sandi. Masuk dengan kata sandi dulu, lalu hubungkan Google dari menu akun.');
  }
  sql.linkGoogle.run(googleId, 1, existing.id);
  return startSession(sql.userById.get(existing.id));
}

export function findUser(token) {
  const user = token && sql.session.get(tokenHash(token), Date.now());
  return user ? toPublic(user) : null;
}

export const logout = (token) => sql.deleteSession.run(tokenHash(token));

async function confirmPassword(userId, password, address) {
  countAttempt(`confirm:${userId}:${address}`, MAX_ATTEMPTS.account);
  const user = sql.userById.get(userId);
  if (typeof password !== 'string' || !(await passwordMatches(user, password.slice(0, 200)))) throw new AccountError(403, 'Kata sandi saat ini salah.');
  return user;
}

async function savePassword(user, password) {
  const salt = randomBytes(16);
  const hash = await hashPassword(password, salt);
  sql.setPassword.run(salt, hash, user.id);
  sql.deleteUserSessions.run(user.id);
}

/** Mengganti kata sandi sekaligus mengeluarkan semua perangkat lain. */
export async function changePassword(userId, { password, newPassword }, address) {
  const next = readPassword(newPassword);
  const user = await confirmPassword(userId, password, address);
  await savePassword(user, next);
  return startSession(user);
}

/** Akun yang hanya memakai Google tidak punya kata sandi, jadi dikonfirmasi dengan mengetik emailnya. */
export async function deleteAccount(userId, { password, email }, address) {
  const user = sql.userById.get(userId);
  if (user.hash) await confirmPassword(userId, password, address);
  else if (readEmail(email) !== user.email) throw new AccountError(403, 'Email yang diketik tidak sama dengan email akun ini.');
  sql.deleteUser.run(userId);
}

// ---------- Kode lewat email ----------

const codes = new Map(); // "tujuan:email" → { hash, until, tries }

async function mailCode(email, purpose, isRegistered) {
  countAttempt(`mail:${email}`, MAX_ATTEMPTS.mail);
  if (purpose === 'register' && isRegistered) return deliver(sendAlreadyRegistered(email));
  const code = String(randomInt(1_000_000)).padStart(6, '0');
  const now = Date.now();
  for (const [key, { until }] of codes) if (until <= now) codes.delete(key);
  codes.set(`${purpose}:${email}`, { hash: tokenHash(code), until: now + CODE_MINUTES * 60_000, tries: 0 });
  return deliver(sendCode(email, code, purpose, CODE_MINUTES));
}

async function deliver(sending) {
  try {
    await sending;
  } catch (err) {
    console.error('Email tidak terkirim:', err.message);
    throw new AccountError(502, 'Email tidak bisa dikirim. Coba lagi sebentar lagi.');
  }
}

/** Kode hanya berlaku sekali dan hangus setelah beberapa tebakan salah. */
function checkCode(email, purpose, code) {
  const key = `${purpose}:${email}`;
  const entry = codes.get(key);
  const isUsable = entry && entry.until > Date.now() && entry.tries < MAX_CODE_TRIES;
  if (!isUsable || entry.hash !== tokenHash(String(code).trim())) {
    if (entry) entry.tries++;
    throw new AccountError(400, isUsable && entry.tries < MAX_CODE_TRIES ? 'Kodenya salah. Periksa lagi email Anda.' : 'Kodenya salah atau sudah tidak berlaku. Minta kode baru.');
  }
  codes.delete(key);
}

export async function forgotPassword({ email: rawEmail }, address) {
  if (!isMailOn) throw new AccountError(503, 'Server ini belum bisa mengirim email. Hubungi pemilik server.');
  const email = readEmail(rawEmail);
  countAttempt(`ip:${address}`, MAX_ATTEMPTS.address);
  // Tidak ditunggu, supaya lamanya jawaban tidak membocorkan email mana yang terdaftar.
  if (sql.userByEmail.get(email)) mailCode(email, 'reset').catch(() => {});
}

export async function resetWithCode({ email: rawEmail, password: rawPassword, code }, address) {
  const email = readEmail(rawEmail);
  const password = readPassword(rawPassword);
  countAttempt(`ip:${address}`, MAX_ATTEMPTS.address);
  checkCode(email, 'reset', code);
  const user = sql.userByEmail.get(email);
  if (!user) throw new AccountError(404, 'Akun tidak ditemukan.');
  await savePassword(user, password);
  // Email yang belum terbukti bisa saja didaftarkan orang lain; Google yang ia hubungkan ikut dilepas.
  sql.confirmEmail.run(user.id);
  return startSession(sql.userById.get(user.id));
}

/** Untuk skrip pemilik server: menetapkan kata sandi acak bila pengguna lupa. */
export async function resetPassword(email) {
  const user = sql.userByEmail.get(readEmail(email));
  if (!user) throw new AccountError(404, `Akun "${email}" tidak ditemukan.`);
  const password = randomBytes(9).toString('base64url');
  await savePassword(user, password);
  return password;
}

// ---------- Sinkronisasi ----------

function readChange(raw, now) {
  const { kind, id, data = null, updatedAt } = raw || {};
  const valid = KINDS.has(kind) && typeof id === 'string' && id && id.length <= 500 && Number.isFinite(updatedAt);
  if (!valid || (data !== null && typeof data !== 'object')) throw new AccountError(400, 'Data sinkronisasi tidak valid.');
  const json = data === null ? null : JSON.stringify(data);
  if (json && json.length > MAX_RECORD_CHARS) throw new AccountError(413, 'Salah satu item terlalu besar untuk disinkronkan.');
  // Jam perangkat yang terlalu cepat tidak boleh memenangkan semua perubahan berikutnya.
  return { kind, id, json, updatedAt: Math.min(updatedAt, now) };
}

/** Menerima perubahan perangkat, lalu mengembalikan semua yang berubah sejak revisi terakhirnya. */
export function sync(userId, { since, changes }) {
  if (!Number.isInteger(since) || since < 0 || !Array.isArray(changes) || changes.length > MAX_RECORDS) {
    throw new AccountError(400, 'Data sinkronisasi tidak valid.');
  }
  const now = Date.now();
  const incoming = changes.map((change) => readChange(change, now));
  db.exec('BEGIN IMMEDIATE');
  try {
    let { revision } = sql.userById.get(userId);
    const next = revision + 1;
    for (const { kind, id, json, updatedAt } of incoming) {
      const current = sql.record.get(userId, kind, id);
      if (current && current.updated_at >= updatedAt) continue;
      sql.putRecord.run(userId, kind, id, json, updatedAt, next);
      revision = next;
    }
    if (sql.recordCount.get(userId).n > MAX_RECORDS) throw new AccountError(413, `Koleksi di akun dibatasi ${MAX_RECORDS} item.`);
    sql.setRevision.run(revision, userId);
    const records = sql.recordsSince.all(userId, since).map((r) => ({ ...r, data: r.data && JSON.parse(r.data) }));
    db.exec('COMMIT');
    return { revision, records };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
