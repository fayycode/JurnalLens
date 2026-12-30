/** Pemakaian: npm run tokens -- add <email> <jumlah>  |  npm run tokens -- report */
import { adjustTokens, tokenReport } from '../lib/tokens.js';

const [command, email, amount] = process.argv.slice(2);
const rupiah = (n) => `Rp${Math.round(n).toLocaleString('id-ID')}`;

try {
  if (command === 'add' && email && Number.isInteger(Number(amount)) && Number(amount) !== 0) {
    console.log(`Saldo ${email} sekarang ${(await adjustTokens(email, Number(amount))).toLocaleString('id-ID')} token.`);
  } else if (command === 'report') {
    const { sales, usage, outstanding } = await tokenReport();
    console.log(
      [
        `Penjualan token  : ${rupiah(sales.idr)} dari ${sales.n} pembayaran (sebelum potongan Midtrans)`,
        `Rangkuman dibuat : ${usage.n}, memakai ${usage.tokens.toLocaleString('id-ID')} token senilai ${rupiah(usage.tokens * 100)}`,
        `Biaya Claude     : ${rupiah(usage.costIdr)}`,
        `Selisih          : ${rupiah(usage.tokens * 100 - usage.costIdr)} (nilai token terpakai dikurangi biaya Claude)`,
        `Token belum pakai: ${outstanding.toLocaleString('id-ID')}`,
      ].join('\n')
    );
  } else {
    console.error('Pemakaian:\n  npm run tokens -- add <email> <jumlah>   (jumlah negatif untuk mengurangi)\n  npm run tokens -- report');
    process.exitCode = 1;
  }
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
}
