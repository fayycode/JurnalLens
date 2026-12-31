/** Halaman harga: paket dan status penjualannya mengikuti server; isi HTML-nya dipakai bila server tidak terjangkau. */
document.documentElement.dataset.theme = localStorage.getItem('jurnalscope_theme_v1') || 'light';

const NOTES = {
  off: 'Pembayaran belum dibuka.',
  testing: 'Pembayaran masih diuji coba dan belum dibuka untuk umum.',
  'no-ai': 'Pembayaran dibuka setelah rangkuman AI aktif.',
  paused: 'Isi token ditutup sementara karena rangkuman AI sedang berhenti.',
};
const number = (n) => n.toLocaleString('id-ID');

const res = await fetch('/api/tokens').catch(() => null);
if (res?.ok) {
  const { payment, packages } = await res.json();
  document.getElementById('packs').replaceChildren(
    ...packages.map(({ tokens, price }) => {
      const card = document.createElement('div');
      card.className = 'price-card';
      const name = document.createElement('strong');
      name.textContent = `${number(tokens)} token`;
      const cost = document.createElement('span');
      cost.textContent = `Rp${number(price)}`;
      card.append(name, cost);
      return card;
    })
  );
  if (NOTES[payment]) document.getElementById('saleNote').textContent = NOTES[payment];
}
