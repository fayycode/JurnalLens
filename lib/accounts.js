/**
 * Akun dan sinkronisasi koleksi antarperangkat, disimpan di basis data (lihat `db.js`).
 *
 * Koleksi berupa catatan kecil (artikel, folder, riwayat) dengan waktu ubahnya sendiri;
 * perubahan terbaru yang menang, dan penghapusan dicatat supaya tidak muncul lagi dari perangkat lain.
 */
import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { waitUntil } from '@vercel/functions';
import { batch, countUp, forget, isDuplicate, query, queryOne, remember } from './db.js';
import { createLimiter } from './http.js';
import { isMailOn, sendAlreadyRegistered, sendCode } from './mail.js';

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

const userById = (id) => queryOne('SELECT * FROM users WHERE id = ?', id);
const userByEmail = (email) => queryOne('SELECT * FROM users WHERE email = ?', email);

// ---------- Kata sandi ----------

const scryptAsync = promisify(scrypt);
const hashQueue = createLimiter(2); // tiap hash memakai 32 MB memori
const hashPassword = (password, salt) => hashQueue(() => scryptAsync(password.normalize('NFKC'), salt, 32, SCRYPT));
const DUMMY_SALT = randomBytes(16);

async function passwordMatches(user, password) {
  // Akun yang tidak ada tetap dihitung, supaya lamanya jawaban tidak membocorkan email yang terdaftar.
  const hash = await hashPassword(password, user?.salt ? Buffer.from(user.salt) : DUMMY_SALT);
  return Boolean(user?.hash) && timingSafeEqual(hash, Buffer.from(user.hash));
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

async function countAttempt(key, max) {
  const { count, until } = await countUp(key, ATTEMPT_WINDOW_MS);
  if (count > max) throw new AccountError(429, `Terlalu banyak percobaan. Coba lagi sekitar ${Math.ceil((until - Date.now()) / 60_000)} menit lagi.`);
}

// ---------- Akun ----------

const tokenHash = (token) => createHash('sha256').update(token).digest('hex');

const toPublic = (user) => ({ id: user.id, email: user.email, hasPassword: Boolean(user.hash), hasGoogle: Boolean(user.google_id) });

async function startSession(user) {
  const token = randomBytes(32).toString('base64url');
  const now = Date.now();
  await batch(
    ['DELETE FROM sessions WHERE expires_at <= ?', now],
    ['INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)', tokenHash(token), user.id, now + SESSION_MS]
  );
  return { token, maxAge: SESSION_MS, user: toPublic(user) };
}

async function addUser(email, { isVerified = false, googleId = null, salt = null, hash = null }) {
  try {
    return await queryOne(
      'INSERT INTO users (email, email_verified, google_id, salt, hash, created_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING *',
      email, Number(isVerified), googleId, salt, hash, Date.now()
    );
  } catch (err) {
    if (!isDuplicate(err)) throw err;
    throw new AccountError(409, 'Email itu sudah terdaftar. Silakan masuk.');
  }
}

/**
 * Bila pengiriman email aktif, panggilan pertama mengirim kode dan panggilan kedua (dengan `code`) membuat akunnya.
 * Jawabannya sama untuk email yang sudah terdaftar, supaya daftar pengguna tidak bisa ditebak.
 */
export async function register({ email: rawEmail, password: rawPassword, code }, address) {
  const email = readEmail(rawEmail);
  const password = readPassword(rawPassword);
  await countAttempt(`ip:${address}`, MAX_ATTEMPTS.address);
  if (isMailOn && !code) {
    await mailCode(email, 'register', Boolean(await userByEmail(email)));
    return { needsCode: true };
  }
  if (isMailOn) await checkCode(email, 'register', code);
  const salt = randomBytes(16);
  const hash = await hashPassword(password, salt);
  return startSession(await addUser(email, { isVerified: isMailOn, salt, hash }));
}

export async function login({ email: rawEmail, password: rawPassword }, address) {
  const email = readEmail(rawEmail);
  const password = readPassword(rawPassword);
  const key = `user:${email}:${address}`;
  await countAttempt(`ip:${address}`, MAX_ATTEMPTS.address);
  await countAttempt(key, MAX_ATTEMPTS.account);
  const user = await userByEmail(email);
  if (!(await passwordMatches(user, password))) throw new AccountError(401, 'Email atau kata sandi salah.');
  await forget(key);
  return startSession(user);
}

async function linkGoogle(user, googleId, isVerified) {
  try {
    const linked = await queryOne('UPDATE users SET google_id = ?, email_verified = MAX(email_verified, ?) WHERE id = ? AND google_id IS NULL RETURNING *', googleId, Number(isVerified), user.id);
    if (linked) return startSession(linked);
  } catch (err) {
    if (!isDuplicate(err)) throw err;
  }
  throw new AccountError(409, 'Akun Google itu sudah terhubung ke akun JurnalLens lain.');
}

/** Masuk, mendaftar, atau (bila `linkUserId` diisi) menghubungkan Google ke akun yang sudah ada. */
export async function loginWithGoogle({ googleId, email: rawEmail, ownsEmail }, linkUserId) {
  if (linkUserId) {
    const user = await userById(linkUserId);
    if (!user) throw new AccountError(404, 'Akun tidak ditemukan.');
    return linkGoogle(user, googleId, ownsEmail && rawEmail.toLowerCase() === user.email);
  }
  const linked = await queryOne('SELECT * FROM users WHERE google_id = ?', googleId);
  if (linked) return startSession(linked);
  const email = readEmail(rawEmail);
  const existing = await userByEmail(email);
  if (!existing) return startSession(await addUser(email, { isVerified: ownsEmail, googleId }));
  // Digabung otomatis hanya bila kedua pihak terbukti memiliki emailnya; kalau tidak, akun orang lain bisa diambil alih.
  if (!ownsEmail || !existing.email_verified) {
    throw new AccountError(409, 'Email ini sudah punya akun dengan kata sandi. Masuk dengan kata sandi dulu, lalu hubungkan Google dari menu akun.');
  }
  return linkGoogle(existing, googleId, true);
}

export async function findUser(token) {
  const user = token && (await queryOne('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?', tokenHash(token), Date.now()));
  return user ? toPublic(user) : null;
}

export const logout = (token) => query('DELETE FROM sessions WHERE token_hash = ?', tokenHash(token));

async function confirmPassword(userId, password, address) {
  await countAttempt(`confirm:${userId}:${address}`, MAX_ATTEMPTS.account);
  const user = await userById(userId);
  if (typeof password !== 'string' || !(await passwordMatches(user, password.slice(0, 200)))) throw new AccountError(403, 'Kata sandi saat ini salah.');
  return user;
}

async function savePassword(user, password) {
  const salt = randomBytes(16);
  const hash = await hashPassword(password, salt);
  await batch(['UPDATE users SET salt = ?, hash = ? WHERE id = ?', salt, hash, user.id], ['DELETE FROM sessions WHERE user_id = ?', user.id]);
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
  const user = await userById(userId);
  if (user.hash) await confirmPassword(userId, password, address);
  else if (readEmail(email) !== user.email) throw new AccountError(403, 'Email yang diketik tidak sama dengan email akun ini.');
  await batch(
    ['DELETE FROM sessions WHERE user_id = ?', userId],
    ['DELETE FROM records WHERE user_id = ?', userId],
    ['UPDATE topups SET user_id = NULL WHERE user_id = ?', userId],
    ['UPDATE token_ledger SET user_id = NULL WHERE user_id = ?', userId],
    ['DELETE FROM users WHERE id = ?', userId]
  );
}

// ---------- Kode lewat email ----------

async function mailCode(email, purpose, isRegistered) {
  await countAttempt(`mail:${email}`, MAX_ATTEMPTS.mail);
  if (purpose === 'register' && isRegistered) return deliver(sendAlreadyRegistered(email));
  const code = String(randomInt(1_000_000)).padStart(6, '0');
  await remember(`code:${purpose}:${email}`, tokenHash(code), CODE_MINUTES * 60_000);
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
async function checkCode(email, purpose, code) {
  const key = `code:${purpose}:${email}`;
  const entry = await queryOne('UPDATE short_lived SET count = count + 1 WHERE key = ? AND until > ? AND count < ? RETURNING value, count', key, Date.now(), MAX_CODE_TRIES);
  if (entry && JSON.parse(entry.value) === tokenHash(String(code).trim())) {
    if (await queryOne('DELETE FROM short_lived WHERE key = ? RETURNING key', key)) return;
  }
  throw new AccountError(400, entry && entry.count < MAX_CODE_TRIES ? 'Kodenya salah. Periksa lagi email Anda.' : 'Kodenya salah atau sudah tidak berlaku. Minta kode baru.');
}

export async function forgotPassword({ email: rawEmail }, address) {
  if (!isMailOn) throw new AccountError(503, 'Server ini belum bisa mengirim email. Hubungi pemilik server.');
  const email = readEmail(rawEmail);
  await countAttempt(`ip:${address}`, MAX_ATTEMPTS.address);
  // Tidak ditunggu, supaya lamanya jawaban tidak membocorkan email mana yang terdaftar.
  if (await userByEmail(email)) waitUntil(mailCode(email, 'reset').catch(() => {}));
}

export async function resetWithCode({ email: rawEmail, password: rawPassword, code }, address) {
  const email = readEmail(rawEmail);
  const password = readPassword(rawPassword);
  await countAttempt(`ip:${address}`, MAX_ATTEMPTS.address);
  await checkCode(email, 'reset', code);
  const user = await userByEmail(email);
  if (!user) throw new AccountError(404, 'Akun tidak ditemukan.');
  await savePassword(user, password);
  // Email yang belum terbukti bisa saja didaftarkan orang lain; Google yang ia hubungkan ikut dilepas.
  return startSession(await queryOne('UPDATE users SET google_id = CASE WHEN email_verified THEN google_id END, email_verified = 1 WHERE id = ? RETURNING *', user.id));
}

/** Untuk skrip pemilik server: menetapkan kata sandi acak bila pengguna lupa. */
export async function resetPassword(email) {
  const user = await userByEmail(readEmail(email));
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

const PUT_RECORD = `INSERT INTO records (user_id, kind, id, data, updated_at, revision)
  VALUES (?, ?, ?, ?, ?, (SELECT revision + 1 FROM users WHERE id = ?))
  ON CONFLICT (user_id, kind, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, revision = excluded.revision
  WHERE excluded.updated_at > records.updated_at`;

async function checkRoom(userId, incoming) {
  const added = incoming.filter(({ json }) => json !== null);
  const { n } = await queryOne('SELECT COUNT(*) AS n FROM records WHERE user_id = ? AND data IS NOT NULL', userId);
  if (n + added.length <= MAX_RECORDS) return;
  const live = new Set((await query('SELECT kind, id FROM records WHERE user_id = ? AND data IS NOT NULL', userId)).map(({ kind, id }) => `${kind}\n${id}`));
  for (const { kind, id, json } of incoming) live[json === null ? 'delete' : 'add'](`${kind}\n${id}`);
  if (live.size > MAX_RECORDS) throw new AccountError(413, `Koleksi di akun dibatasi ${MAX_RECORDS} item.`);
}

/** Menerima perubahan perangkat, lalu mengembalikan semua yang berubah sejak revisi terakhirnya. */
export async function sync(userId, { since, changes }) {
  if (!Number.isInteger(since) || since < 0 || !Array.isArray(changes) || changes.length > MAX_RECORDS) {
    throw new AccountError(400, 'Data sinkronisasi tidak valid.');
  }
  const now = Date.now();
  const incoming = changes.map((change) => readChange(change, now));
  if (incoming.length) await checkRoom(userId, incoming);
  const writes = incoming.map(({ kind, id, json, updatedAt }) => [PUT_RECORD, userId, kind, id, json, updatedAt, userId]);
  if (writes.length) {
    writes.push(
      // Nomor revisi hanya naik bila memang ada yang tersimpan.
      ['UPDATE users SET revision = revision + 1 WHERE id = ? AND EXISTS (SELECT 1 FROM records WHERE user_id = users.id AND records.revision = users.revision + 1)', userId],
      ['DELETE FROM records WHERE user_id = ? AND data IS NULL AND updated_at < ?', userId, now - TOMBSTONE_MS]
    );
  }
  const results = await batch(
    ...writes,
    ['SELECT revision FROM users WHERE id = ?', userId],
    ['SELECT kind, id, data, updated_at AS updatedAt FROM records WHERE user_id = ? AND revision > ?', userId, since]
  );
  const [[user], records] = results.slice(-2);
  if (!user) throw new AccountError(401, 'Sesi berakhir. Silakan masuk lagi.');
  return { revision: user.revision, records: records.map((r) => ({ ...r, data: r.data && JSON.parse(r.data) })) };
}
