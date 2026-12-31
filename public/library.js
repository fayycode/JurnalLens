/**
 * Koleksi pengguna: artikel tersimpan (dengan folder dan catatan), folder, dan riwayat pencarian.
 *
 * Semuanya tersimpan di browser ini. Bila pengguna masuk ke akun, tiap perubahan juga dikirim ke server
 * dan perubahan dari perangkat lain diambil; kalau satu item diubah di dua tempat, yang terakhir menang.
 */
const KEYS = {
  saved: 'jurnalscope_saved_v2',
  folder: 'jurnallens_folders_v1',
  history: 'jurnallens_history_v1',
};
const SYNC_KEY = 'jurnallens_sync_v1';
const MAX_HISTORY = 50;
const SYNC_DELAY_MS = 1500;
const MAX_PARCEL_CHARS = 1_000_000;
const MAX_PARCEL_ITEMS = 300;
const SYNC_INTERVAL_MS = 60_000;

const events = new EventTarget();
/** Kejadian: `change` (isi koleksi berubah), `account` (status akun/sinkronisasi), `full` (penyimpanan penuh). */
export const onLibrary = (type, listener) => events.addEventListener(type, listener);
const emit = (type) => events.dispatchEvent(new Event(type));

function read(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    emit('full');
  }
}

// ---------- Isi koleksi ----------

const items = { saved: [], folder: [], history: [] };
const newestFirst = { saved: (a, b) => b.savedAt - a.savedAt, history: (a, b) => b.at - a.at, folder: (a, b) => a.name.localeCompare(b.name, 'id') };

/** Penanda sinkronisasi: `pending` berisi perubahan yang belum sampai di server ("jenis\nid" → waktu ubah). */
let link = { userId: null, revision: 0, pending: {}, deleted: {} };

function load() {
  for (const kind of Object.keys(KEYS)) items[kind] = read(KEYS[kind], []);
  // Artikel yang disimpan sebelum ada folder belum punya waktu simpan; urutannya dipertahankan.
  if (items.saved.some((item) => !item.savedAt)) {
    const now = Date.now();
    items.saved = items.saved.map((item, i) => ({ savedAt: now - i, updatedAt: now, folderId: '', note: '', ...item }));
    write(KEYS.saved, items.saved);
  }
  link = { ...link, ...read(SYNC_KEY, {}) };
}
load();

const titleKeys = new WeakMap();
function titleKey(item) {
  if (!titleKeys.has(item)) titleKeys.set(item, String(item.title || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''));
  return titleKeys.get(item);
}

/** Artikel yang sama bisa punya ID berbeda, tergantung sumber mana yang menjawab lebih dulu. */
export function isSameArticle(a, b) {
  if (a.id === b.id) return true;
  if (a.doi && b.doi) return a.doi.toLowerCase() === b.doi.toLowerCase();
  if (a.year && b.year && Math.abs(a.year - b.year) > 1) return false;
  return titleKey(a).length > 20 && titleKey(a) === titleKey(b);
}

export const library = {
  get saved() { return items.saved; },
  get folders() { return items.folder; },
  get history() { return items.history; },
  find: (id) => items.saved.find((item) => item.id === id),
  /** Salinan tersimpan dari artikel ini, walau ID-nya berbeda. */
  match: (article) => library.find(article.id) || items.saved.find((item) => isSameArticle(item, article)),
};

const keyOf = (kind, id) => `${kind}\n${id}`;

function commit(kind) {
  items[kind].sort(newestFirst[kind]);
  write(KEYS[kind], items[kind]);
}

function track(kind, id, updatedAt, isDeleted) {
  if (!link.userId) return;
  link.pending[keyOf(kind, id)] = updatedAt;
  if (isDeleted) link.deleted[keyOf(kind, id)] = updatedAt;
  else delete link.deleted[keyOf(kind, id)];
  write(SYNC_KEY, link);
  scheduleSync();
}

function put(kind, item) {
  const index = items[kind].findIndex((other) => other.id === item.id);
  const previous = items[kind][index];
  const next = { ...item, updatedAt: Math.max(Date.now(), (previous?.updatedAt || 0) + 1) };
  if (previous) items[kind][index] = next;
  else items[kind].push(next);
  commit(kind);
  track(kind, item.id, next.updatedAt, false);
}

function remove(kind, id) {
  const item = items[kind].find((other) => other.id === id);
  if (!item) return;
  items[kind] = items[kind].filter((other) => other !== item);
  commit(kind);
  track(kind, id, Math.max(Date.now(), item.updatedAt + 1), true);
}

export function saveArticle(article) {
  if (library.match(article)) return;
  put('saved', { ...article, savedAt: Date.now(), folderId: '', note: '' });
  emit('change');
}

export function updateSaved(id, changes) {
  const item = library.find(id);
  if (!item) return;
  put('saved', { ...item, ...changes });
  emit('change');
}

export function removeSaved(ids) {
  for (const id of [ids].flat()) remove('saved', id);
  emit('change');
}

const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(9)), (b) => b.toString(36).padStart(2, '0')).join('');

/** Membuat folder, atau memakai yang sudah ada bila namanya sama. */
export function addFolder(name) {
  const clean = name.trim().replace(/\s+/g, ' ').slice(0, 60);
  if (!clean) return null;
  const existing = items.folder.find((f) => f.name.toLowerCase() === clean.toLowerCase());
  if (existing) return existing.id;
  const id = newId();
  put('folder', { id, name: clean });
  emit('change');
  return id;
}

export function renameFolder(id, name) {
  const clean = name.trim().replace(/\s+/g, ' ').slice(0, 60);
  const folder = items.folder.find((f) => f.id === id);
  if (!clean || !folder) return;
  put('folder', { ...folder, name: clean });
  emit('change');
}

/** Pengaturan yang menempel di folder, misalnya syarat kampus di Ruang Skripsi. */
export function updateFolder(id, changes) {
  const folder = items.folder.find((f) => f.id === id);
  if (!folder) return;
  put('folder', { ...folder, ...changes });
  emit('change');
}

/** Folder dihapus, artikelnya tetap tersimpan di luar folder. */
export function deleteFolder(id) {
  for (const item of items.saved.filter((a) => a.folderId === id)) put('saved', { ...item, folderId: '' });
  remove('folder', id);
  emit('change');
}

/** `search` adalah isian formulir pencarian; pencarian yang sama hanya memindahkan catatannya ke atas. */
export function addHistory(search, count) {
  const id = JSON.stringify(search);
  let hash = 5381;
  let hash2 = 52711;
  for (let i = 0; i < id.length; i++) {
    hash = Math.imul(hash, 33) ^ id.charCodeAt(i);
    hash2 = Math.imul(hash2, 31) ^ id.charCodeAt(i);
  }
  put('history', { id: `${(hash >>> 0).toString(36)}${(hash2 >>> 0).toString(36)}`, search, count, at: Date.now() });
  for (const old of items.history.slice(MAX_HISTORY)) remove('history', old.id);
  emit('change');
}

export function removeHistory(ids) {
  for (const id of [ids].flat()) remove('history', id);
  emit('change');
}

// Tab lain di browser yang sama mengubah koleksi, atau masuk/keluar akun.
window.addEventListener('storage', (e) => {
  if (e.key && e.key !== SYNC_KEY && !Object.values(KEYS).includes(e.key)) return;
  const { userId } = link;
  load();
  if (link.userId !== userId) location.reload();
  else if (e.key !== SYNC_KEY) emit('change');
});

// ---------- Akun ----------

/** `status`: 'idle' | 'syncing' | 'offline' */
export const account = { user: null, status: 'idle', syncedAt: null, error: '' };
/** Cara masuk yang tersedia. `google`: 'on' | 'setup' | 'off'; `mail`: server bisa mengirim kode lewat email. */
export const signInMethods = { isAvailable: true, google: 'off', mail: false };

function setAccount(changes) {
  Object.assign(account, changes);
  emit('account');
}

export async function postJson(path, body = {}) {
  const res = await fetch(`/api${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Server tidak merespons.'), { status: res.status });
  return data;
}

function resetLink(userId) {
  link = { userId, revision: 0, pending: {}, deleted: {} };
}

function clearLocal() {
  for (const kind of Object.keys(KEYS)) {
    items[kind] = [];
    commit(kind);
  }
}

/** Menghubungkan browser ini ke akun; koleksi yang sudah ada di sini ikut digabungkan ke akun itu. */
function connect(user) {
  if (link.userId !== user.id) {
    if (link.userId) clearLocal(); // koleksi milik akun sebelumnya tidak boleh ikut pindah
    resetLink(user.id);
    for (const kind of Object.keys(KEYS)) for (const item of items[kind]) link.pending[keyOf(kind, item.id)] = item.updatedAt;
    write(SYNC_KEY, link);
  }
  setAccount({ user, error: '' });
  return syncNow();
}

/** `mode`: 'login', 'register', atau 'reset'. Mengembalikan `needsCode` bila kode dari email masih harus diisi. */
export async function signIn(mode, credentials) {
  const { user, needsCode } = await postJson(`/account/${mode}`, credentials);
  if (!needsCode) await connect(user);
  return { needsCode };
}

export const requestReset = (email) => postJson('/account/forgot', { email });

/** Membuka halaman masuk Google; bila sudah masuk, Google dihubungkan ke akun ini. */
export async function openGoogle() {
  const { url } = await postJson('/account/google');
  location.assign(url);
}

export const unsyncedCount = () => Object.keys(link.pending).length;

function disconnect() {
  clearLocal();
  resetLink(null);
  write(SYNC_KEY, link);
  setAccount({ user: null, status: 'idle', syncedAt: null, error: '' });
  emit('change');
}

/** Koleksi dihapus dari browser ini (tetap ada di akun), supaya aman di komputer bersama. */
export async function signOut() {
  await postJson('/account/logout');
  disconnect();
}

export const changePassword = (password, newPassword) => postJson('/account/password', { password, newPassword });

/** Akun dan salinannya di server dihapus; koleksi di browser ini tetap ada. */
export async function deleteAccount(proof) {
  await postJson('/account/delete', proof);
  resetLink(null);
  write(SYNC_KEY, link);
  setAccount({ user: null, status: 'idle', syncedAt: null, error: '' });
}

// ---------- Sinkronisasi ----------

let running = null;
let timer = null;

function scheduleSync() {
  clearTimeout(timer);
  timer = setTimeout(syncNow, SYNC_DELAY_MS);
}

function collectChanges(sent) {
  return Object.entries(sent).flatMap(([key, updatedAt]) => {
    const [kind, id] = key.split('\n');
    if (link.deleted[key]) return [{ kind, id, data: null, updatedAt }];
    const item = items[kind]?.find((other) => other.id === id);
    return item ? [{ kind, id, data: item, updatedAt }] : [];
  });
}

/** Koleksi besar dikirim beberapa kali, supaya tiap kiriman di bawah batas ukuran server. */
function nextParcel() {
  const sent = {};
  const changes = [];
  let size = 0;
  for (const [key, updatedAt] of Object.entries(link.pending)) {
    const change = collectChanges({ [key]: updatedAt });
    size += JSON.stringify(change).length;
    if (changes.length && (size > MAX_PARCEL_CHARS || changes.length >= MAX_PARCEL_ITEMS)) break;
    sent[key] = updatedAt;
    changes.push(...change);
  }
  return { sent, changes };
}

async function exchange() {
  const { sent, changes } = nextParcel();
  const { revision, records } = await postJson('/sync', { since: link.revision, changes });
  for (const [key, updatedAt] of Object.entries(sent)) {
    if (link.pending[key] !== updatedAt) continue; // diubah lagi selama pengiriman
    delete link.pending[key];
    delete link.deleted[key];
  }
  const touched = new Set();
  for (const { kind, id, data, updatedAt } of records) {
    if (!items[kind] || keyOf(kind, id) in link.pending) continue;
    if (data && items[kind].some((item) => item.id === id && item.updatedAt === updatedAt)) continue; // kiriman sendiri
    items[kind] = items[kind].filter((item) => item.id !== id);
    if (data) items[kind].push({ ...data, updatedAt });
    touched.add(kind);
  }
  touched.forEach(commit);
  link.revision = revision;
  write(SYNC_KEY, link);
  if (touched.size) emit('change');
}

/** Mengirim dan mengambil perubahan sekarang juga; kegagalan dicoba lagi otomatis. */
export function syncNow() {
  clearTimeout(timer);
  if (!account.user) return Promise.resolve();
  running ??= (async () => {
    setAccount({ status: 'syncing' });
    try {
      do await exchange(); while (unsyncedCount());
      setAccount({ status: 'idle', syncedAt: Date.now(), error: '' });
    } catch (err) {
      if (err.status === 401) setAccount({ user: null, status: 'idle', error: 'Sesi berakhir. Masuk lagi untuk melanjutkan sinkronisasi.' });
      else setAccount({ status: 'offline', error: err.status ? err.message : 'Server tidak terjangkau. Perubahan disimpan di perangkat ini dan dikirim nanti.' });
    } finally {
      running = null;
    }
    if (account.user && account.status === 'idle' && unsyncedCount()) scheduleSync();
  })();
  return running;
}

export async function startAccount() {
  try {
    const res = await fetch('/api/account');
    if (!res.ok) throw new Error();
    const { user, ...methods } = await res.json();
    Object.assign(signInMethods, methods);
    if (!signInMethods.isAvailable) return emit('account');
    if (user) await connect(user);
    else if (link.userId) setAccount({ error: 'Sesi berakhir. Masuk lagi untuk melanjutkan sinkronisasi.' });
  } catch {
    /* server tidak terjangkau: koleksi lokal tetap bisa dipakai */
  }
  const refresh = () => document.visibilityState === 'visible' && syncNow();
  setInterval(refresh, SYNC_INTERVAL_MS);
  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('online', refresh);
}
