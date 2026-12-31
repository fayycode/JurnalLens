/** Pemakaian: npm run tokens -- add <email> <jumlah>  |  npm run tokens -- report  |  npm run tokens -- harga */
import { priceBreakdown } from '../lib/pricing.js';
import { MODEL } from '../lib/summary.js';
import { adjustTokens, tokenReport } from '../lib/tokens.js';

const [command, email, amount] = process.argv.slice(2);
const rupiah = (n) => `${n < 0 ? '-' : ''}Rp${Math.abs(Math.round(n)).toLocaleString('id-ID')}`;

// Perkiraan token Claude yang dibaca per contoh; di aplikasi panjangnya dihitung persis per artikel.
const INPUT_PER_PAGE = 2250;
const EXAMPLES = [['Abstrak', 1300], ...[10, 20, 40, 60].map((pages) => [`PDF ${pages} halaman`, pages * INPUT_PER_PAGE])];

try {
  if (command === 'add' && email && Number.isInteger(Number(amount)) && Number(amount) !== 0) {
    console.log(`Saldo ${email} sekarang ${(await adjustTokens(email, Number(amount))).toLocaleString('id-ID')} token.`);
  } else if (command === 'report') {
    const { sales, usage, outstanding, reserve } = await tokenReport();
    console.log(
      [
        `Penjualan token  : ${rupiah(sales.idr)} dari ${sales.n} pembayaran (sebelum potongan Midtrans)`,
        `Rangkuman dibuat : ${usage.n}, memakai ${usage.tokens.toLocaleString('id-ID')} token senilai ${rupiah(usage.idr)}`,
        `Biaya Claude     : ${rupiah(usage.costIdr)} (termasuk pajak dan selisih kurs kartu)`,
        `Keuntungan       : ${rupiah(usage.profit)} (setelah biaya Claude dan potongan Midtrans)`,
        `Token belum pakai: ${outstanding.toLocaleString('id-ID')}, sisihkan ${rupiah(reserve)} untuk saldo Claude`,
      ].join('\n')
    );
  } else if (command === 'harga') {
    const rows = await Promise.all(EXAMPLES.map(async ([name, input]) => [name, await priceBreakdown(MODEL, input)]));
    console.table(Object.fromEntries(rows.map(([name, p]) => [name, { Token: p.tokens, 'Dibayar pengguna': rupiah(p.price), 'Biaya Claude': rupiah(p.cost), Midtrans: rupiah(p.fee), Untung: rupiah(p.profit) }])));
  } else {
    console.error('Pemakaian:\n  npm run tokens -- add <email> <jumlah>   (jumlah negatif untuk mengurangi)\n  npm run tokens -- report\n  npm run tokens -- harga');
    process.exitCode = 1;
  }
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
}
