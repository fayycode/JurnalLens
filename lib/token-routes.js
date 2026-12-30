/** Rute `/api/tokens/*`: saldo, paket, dan pembayaran. */
import express from 'express';
import { currentUser, handle, requireUser, sameOriginOnly } from './account-routes.js';
import { AccountError } from './accounts.js';
import { PACKAGES, TOKEN_IDR } from './pricing.js';
import { checkTopup, isBillingOn, ownsTopup, paymentMode, startTopup, tokenBalance, tokenHistory, topupTokens } from './tokens.js';

export const tokenRoutes = express.Router();
const orderIdOf = (body) => (typeof body?.orderId === 'string' ? body.orderId : body?.order_id);
const isOrderId = (id) => typeof id === 'string' && /^JL-[a-z0-9]+-[0-9a-f]{16}$/.test(id);

tokenRoutes.get('/tokens', (req, res) => {
  const user = currentUser(req);
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    enabled: isBillingOn,
    payment: paymentMode(),
    tokenPrice: TOKEN_IDR,
    packages: PACKAGES,
    balance: user ? tokenBalance(user.id) : null,
    history: user ? tokenHistory(user.id) : [],
  });
});

tokenRoutes.post('/tokens/topup', sameOriginOnly, handle((req) => startTopup(requireUser(req), Number(req.body.tokens), `${req.protocol}://${req.get('host')}`)));

/** Halaman aplikasi menanyakan apakah pembayarannya sudah masuk. */
tokenRoutes.post('/tokens/check', sameOriginOnly, handle(async (req) => {
  const user = requireUser(req);
  const orderId = orderIdOf(req.body);
  if (!isOrderId(orderId) || !ownsTopup(user, orderId)) throw new AccountError(404, 'Pesanan tidak ditemukan.');
  const status = await checkTopup(orderId);
  return { status, tokens: topupTokens(orderId), balance: tokenBalance(user.id) };
}));

/** Pemberitahuan dari Midtrans. Isinya tidak dipercaya; hanya nomor pesanannya yang dipakai untuk bertanya balik. */
tokenRoutes.post('/tokens/notify', async (req, res) => {
  const orderId = orderIdOf(req.body);
  try {
    if (isOrderId(orderId)) await checkTopup(orderId);
    res.send('OK');
  } catch (err) {
    console.error('Pemberitahuan Midtrans:', err.message);
    res.status(503).send('Coba lagi'); // Midtrans akan mengirim ulang
  }
});
