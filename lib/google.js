/**
 * Masuk dengan Google lewat alur kode otorisasi OpenID Connect di sisi server.
 * Aktif bila GOOGLE_CLIENT_ID dan GOOGLE_CLIENT_SECRET diisi.
 */
import { createHash, randomBytes } from 'node:crypto';

const CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
const CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || '';
const AUTH_URL = process.env.GOOGLE_TEST_URL ? `${process.env.GOOGLE_TEST_URL}/auth` : 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = process.env.GOOGLE_TEST_URL ? `${process.env.GOOGLE_TEST_URL}/token` : 'https://oauth2.googleapis.com/token';
const ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);
export const GOOGLE_WAIT_MS = 10 * 60 * 1000;
const MAX_WAITING = 5000;

/** 'on', 'setup' (belum diatur; hanya terlihat di komputer server), atau 'off'. */
export function googleStatus({ protocol, hostname }) {
  const isLocal = hostname === 'localhost' || hostname === '127.0.0.1';
  if (!CLIENT_ID || !CLIENT_SECRET) return isLocal ? 'setup' : 'off';
  return isLocal || protocol === 'https' ? 'on' : 'off'; // Google menolak alamat lain yang tanpa HTTPS
}

const waiting = new Map(); // state → permintaan masuk yang sedang berlangsung
const random = () => randomBytes(32).toString('base64url');

/** Menyiapkan alamat halaman masuk Google. `linkUserId` diisi bila Google dihubungkan ke akun yang sudah masuk. */
export function startGoogle(redirectUri, linkUserId = null) {
  const now = Date.now();
  for (const [state, { until }] of waiting) if (until <= now || waiting.size >= MAX_WAITING) waiting.delete(state);
  const state = random();
  const verifier = random();
  const nonce = random();
  waiting.set(state, { verifier, nonce, redirectUri, linkUserId, until: now + GOOGLE_WAIT_MS });
  const query = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    nonce,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    prompt: 'select_account',
  });
  return { state, url: `${AUTH_URL}?${query}` };
}

/** Tiap `state` hanya bisa dipakai sekali. */
export function takeGoogleRequest(state) {
  const request = waiting.get(state);
  waiting.delete(state);
  return request && request.until > Date.now() ? request : null;
}

/** Menukar kode dengan identitas pengguna. */
export async function readGoogleIdentity(code, { verifier, nonce, redirectUri }) {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    signal: AbortSignal.timeout(15_000),
    body: new URLSearchParams({ code, client_id: CLIENT_ID, client_secret: CLIENT_SECRET, redirect_uri: redirectUri, grant_type: 'authorization_code', code_verifier: verifier }),
  });
  const reply = await res.json().catch(() => ({}));
  if (!res.ok || !reply.id_token) throw new Error(`Google menjawab ${res.status} ${reply.error ?? ''}`);

  // Token diterima langsung dari Google lewat HTTPS, jadi tanda tangannya tidak perlu diperiksa lagi; isinya tetap diperiksa.
  const claims = JSON.parse(Buffer.from(reply.id_token.split('.')[1], 'base64url').toString());
  if (!ISSUERS.has(claims.iss) || claims.aud !== CLIENT_ID || !(claims.exp * 1000 > Date.now()) || claims.nonce !== nonce || !claims.sub) {
    throw new Error('Token identitas dari Google tidak cocok.');
  }
  const isVerified = String(claims.email_verified) === 'true';
  return {
    googleId: String(claims.sub),
    email: isVerified ? claims.email : null,
    // Selain Gmail dan Google Workspace, pemilik alamatnya bisa sudah berganti sejak diverifikasi Google.
    ownsEmail: isVerified && (/@gmail\.com$/i.test(claims.email) || Boolean(claims.hd)),
  };
}
