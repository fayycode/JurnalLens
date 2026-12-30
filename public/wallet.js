/** Saldo token rangkuman AI milik akun yang sedang masuk. */
import { postJson } from './library.js';

export const wallet = { enabled: false, payment: 'off', tokenPrice: 100, packages: [], balance: null, history: [] };

const events = new EventTarget();
export const onWallet = (listener) => events.addEventListener('change', listener);

export function setBalance(balance) {
  wallet.balance = balance;
  events.dispatchEvent(new Event('change'));
}

export async function refreshWallet() {
  try {
    const res = await fetch('/api/tokens');
    if (!res.ok) return;
    Object.assign(wallet, await res.json());
    events.dispatchEvent(new Event('change'));
  } catch {
    /* server tidak terjangkau: saldo terakhir tetap ditampilkan */
  }
}

/** Membuka halaman pembayaran Midtrans di tab ini. */
export async function buyTokens(tokens) {
  const { url } = await postJson('/tokens/topup', { tokens });
  location.assign(url);
}

const CHECK_TIMES = 6;
const CHECK_EVERY_MS = 3000;

/** Sepulang dari Midtrans, pembayarannya kadang baru tercatat beberapa detik kemudian. */
export async function confirmTopup(orderId) {
  for (let i = 0; i < CHECK_TIMES; i++) {
    if (i) await new Promise((resolve) => setTimeout(resolve, CHECK_EVERY_MS));
    const result = await postJson('/tokens/check', { orderId });
    if (result.status === 'pending') continue;
    await refreshWallet();
    return result;
  }
  return { status: 'pending' };
}
