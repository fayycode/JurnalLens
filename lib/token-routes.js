/** Rute `/api/tokens/*`: saldo, paket, dan pembayaran. */
import express from 'express';
import { currentUser, handle, requireUser, sameOriginOnly } from './account-routes.js';
import { AccountError } from './accounts.js';
import { PACKAGES, TOKEN_IDR } from './pricing.js';
import { checkTopup, findTopup, isBillingOn, salesFor, startTopup, tokenBalance, walletOf } from './tokens.js';

export const tokenRoutes = express.Router();
const orderIdOf = (body) => (typeof body?.orderId === 'string' ? body.orderId : body?.order_id);
const isOrderId = (id) => typeof id === 'string' && /^JL-[a-z0-9]+-[0-9a-f]{16}$/.test(id);

tokenRoutes.get('/tokens', handle(async (req, res) => {
  const user = isBillingOn ? await currentUser(req) : null;
  res.setHeader('Cache-Control', 'no-store');
  return {
    enabled: isBillingOn,
    payment: isBillingOn ? await salesFor(user) : 'off',
    tokenPrice: TOKEN_IDR,
    packages: PACKAGES,
    ...(user ? await walletOf(user.id) : { balance: null, history: [] }),
  };
}));

tokenRoutes.post('/tokens/topup', sameOriginOnly, handle(async (req) => startTopup(await requireUser(req), Number(req.body.tokens), `${req.protocol}://${req.get('host')}`)));

/** Halaman aplikasi menanyakan apakah pembayarannya sudah masuk. */
tokenRoutes.post('/tokens/check', sameOriginOnly, handle(async (req) => {
  const user = await requireUser(req);
  const orderId = orderIdOf(req.body);
  const order = isOrderId(orderId) && (await findTopup(user, orderId));
  if (!order) throw new AccountError(404, 'Pesanan tidak ditemukan.');
  const status = await checkTopup(orderId);
  return { status, tokens: order.tokens, balance: await tokenBalance(user.id) };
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
