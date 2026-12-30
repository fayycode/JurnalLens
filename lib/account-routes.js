/** Rute `/api/account/*` dan `/api/sync`: cookie sesi dan perlindungan dari situs lain. */
import express from 'express';
import { AccountError, changePassword, deleteAccount, findUser, forgotPassword, login, loginWithGoogle, logout, register, resetWithCode, sync } from './accounts.js';
import { GOOGLE_WAIT_MS, googleStatus, readGoogleIdentity, startGoogle, takeGoogleRequest } from './google.js';
import { isPersistent } from './db.js';
import { isMailOn } from './mail.js';

const COOKIE = 'jurnallens_session';
const GOOGLE_COOKIE = 'jurnallens_google';
const GOOGLE_PATH = '/api/account/google';
/** Tiap deploy Vercel punya alamat sendiri, sedangkan Google hanya mengenal alamat utama situsnya. */
const MAIN_HOST = process.env.VERCEL_PROJECT_PRODUCTION_URL;

const readCookie = (req, name) => req.headers.cookie?.split(/;\s*/).find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1);
const readToken = (req) => readCookie(req, COOKIE);

function setCookie(req, res, token, maxAge) {
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'strict', secure: req.secure, path: '/', maxAge });
}

/** Permintaan yang mengubah data harus datang dari halaman aplikasi ini sendiri. */
export function sameOriginOnly(req, res, next) {
  const { origin, host } = req.headers;
  const fromHere = !origin || (URL.canParse(origin) && new URL(origin).host === host);
  if (fromHere && req.is('application/json')) return next();
  res.status(403).json({ error: 'Permintaan ditolak.' });
}

export const handle = (action) => async (req, res) => {
  try {
    res.json((await action(req, res)) ?? { ok: true });
  } catch (err) {
    if (!(err instanceof AccountError)) console.error('Akun:', err);
    res.status(err.status || 500).json({ error: err instanceof AccountError ? err.message : 'Terjadi kesalahan di server.' });
  }
};

export const currentUser = async (req) => (isPersistent ? findUser(readToken(req)) : null);

export async function requireUser(req) {
  const user = await currentUser(req);
  if (!user) throw new AccountError(401, 'Sesi berakhir. Silakan masuk lagi.');
  return user;
}

export const accountRoutes = express.Router();

accountRoutes.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

accountRoutes.get('/account', handle(async (req) => ({
  isAvailable: isPersistent,
  user: await currentUser(req),
  google: isPersistent ? googleStatus(req) : 'off',
  mail: isMailOn,
})));

/** Google mengembalikan pengguna ke sini. Hasilnya diteruskan ke halaman utama lewat `?login=`. */
accountRoutes.get('/account/google/callback', async (req, res) => {
  const { state, code } = req.query;
  const isSameBrowser = typeof state === 'string' && state === readCookie(req, GOOGLE_COOKIE);
  res.clearCookie(GOOGLE_COOKIE, { path: GOOGLE_PATH });
  let request = null;
  try {
    request = isSameBrowser ? await takeGoogleRequest(state) : null;
    if (!request) return res.redirect('/?login=expired');
    if (typeof code !== 'string') return res.redirect('/?login=cancelled');
    const session = await loginWithGoogle(await readGoogleIdentity(code, request), request.linkUserId);
    setCookie(req, res, session.token, session.maxAge);
    res.redirect(request.linkUserId ? '/?login=linked' : '/?login=ok');
  } catch (err) {
    if (!(err instanceof AccountError)) console.error('Masuk dengan Google:', err.message);
    const isConflict = err.status === 409;
    res.redirect(`/?login=${isConflict ? (request.linkUserId ? 'taken' : 'exists') : 'failed'}`);
  }
});

accountRoutes.use(['/account', '/sync'], sameOriginOnly, express.json({ limit: '15mb' }), (_req, res, next) => {
  if (isPersistent) return next();
  res.status(503).json({ error: 'Akun belum aktif di server ini.' });
});

for (const [path, start] of [['register', register], ['login', login], ['reset', resetWithCode]]) {
  accountRoutes.post(`/account/${path}`, handle(async (req, res) => {
    const session = await start(req.body, req.ip);
    if (session.needsCode) return session;
    setCookie(req, res, session.token, session.maxAge);
    return { user: session.user };
  }));
}

accountRoutes.post('/account/forgot', handle((req) => forgotPassword(req.body, req.ip)));

accountRoutes.post('/account/google', handle(async (req, res) => {
  if (googleStatus(req) !== 'on') throw new AccountError(503, 'Masuk dengan Google belum diaktifkan di server ini.');
  if (MAIN_HOST && req.get('host') !== MAIN_HOST) return { url: `https://${MAIN_HOST}/?login=continue` };
  const { state, url } = await startGoogle(`${req.protocol}://${req.get('host')}${GOOGLE_PATH}/callback`, (await currentUser(req))?.id);
  // Lax, karena cookie ini harus ikut terkirim saat pengguna kembali dari Google.
  res.cookie(GOOGLE_COOKIE, state, { httpOnly: true, sameSite: 'lax', secure: req.secure, path: GOOGLE_PATH, maxAge: GOOGLE_WAIT_MS });
  return { url };
}));

accountRoutes.post('/account/logout', handle(async (req, res) => {
  const token = readToken(req);
  if (token) await logout(token);
  res.clearCookie(COOKIE, { path: '/' });
}));

accountRoutes.post('/account/password', handle(async (req, res) => {
  const session = await changePassword((await requireUser(req)).id, req.body, req.ip);
  setCookie(req, res, session.token, session.maxAge);
}));

accountRoutes.post('/account/delete', handle(async (req, res) => {
  await deleteAccount((await requireUser(req)).id, req.body, req.ip);
  res.clearCookie(COOKIE, { path: '/' });
}));

accountRoutes.post('/sync', handle(async (req) => sync((await requireUser(req)).id, req.body)));
