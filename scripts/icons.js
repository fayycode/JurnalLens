/*
 * Membuat public/icons.svg dari ikon Solar (480 Design, CC BY 4.0).
 * Menambah ikon: cari namanya di https://icon-sets.iconify.design/solar/, tambahkan di ICONS, lalu jalankan `npm run icons`.
 */
import fs from 'node:fs';
import path from 'node:path';

// Nama yang dipakai di aplikasi → nama di Solar. Garis untuk tindakan dan menu, `-bold` untuk keadaan aktif dan status.
const ICONS = {
  logo: 'book-bookmark-bold',

  // Menu
  dashboard: 'widget-linear',
  article: 'document-text-linear',
  verify: 'shield-check-linear',
  fields: 'layers-minimalistic-linear',
  journals: 'medal-ribbon-star-linear',
  bookmark: 'bookmark-linear',
  'bookmark-filled': 'bookmark-bold',
  history: 'history-linear',
  workspace: 'notebook-linear',
  settings: 'settings-linear',
  reset: 'restart-linear',
  menu: 'hamburger-menu-linear',

  // Tindakan
  search: 'magnifer-linear',
  filter: 'tuning-2-linear',
  sun: 'sun-2-linear',
  moon: 'moon-linear',
  compare: 'justice-scale-linear',
  user: 'user-linear',
  wallet: 'wallet-linear',
  quote: 'quote-linear',
  eye: 'eye-linear',
  close: 'close-linear',
  more: 'menu-dots-bold',
  'chevron-down': 'alt-arrow-down-linear',
  'arrow-left': 'arrow-left-linear',
  'arrow-right': 'arrow-right-linear',
  external: 'arrow-right-up-linear',
  download: 'download-minimalistic-linear',

  // Kontak. Solar tidak punya logo merek, jadi Instagram dan TikTok memakai ikon umum
  mail: 'letter-linear',
  chat: 'chat-round-dots-linear',
  camera: 'camera-linear',
  music: 'music-note-linear',

  // Status dan angka ringkasan
  'status-ok': 'check-circle-bold',
  'status-warning': 'danger-circle-bold',
  'status-bad': 'close-circle-bold',
  'status-unknown': 'question-circle-bold',
  'stat-article': 'document-text-bold',
  'stat-verified': 'shield-check-bold',
  'stat-fresh': 'calendar-bold',
  'stat-open': 'lock-keyhole-minimalistic-unlocked-bold',

  // Bidang ilmu, namanya mengikuti `icon` di lib/catalog.js
  cpu: 'cpu-linear',
  spark: 'stars-linear',
  flask: 'flask-linear',
  heart: 'heart-pulse-linear',
  briefcase: 'case-minimalistic-linear',
  leaf: 'leaf-linear',
  dna: 'dna-linear',
  book: 'book-2-linear',
  flag: 'flag-linear',
};

const names = [...new Set(Object.values(ICONS))].sort();
const res = await fetch(`https://api.iconify.design/solar.json?icons=${names.join(',')}`);
if (!res.ok) throw new Error(`Iconify menjawab ${res.status}`);
const set = await res.json();

const symbols = Object.entries(ICONS).map(([id, name]) => {
  const icon = set.icons[name] || set.icons[set.aliases?.[name]?.parent];
  if (!icon) throw new Error(`Ikon Solar "${name}" tidak ada`);
  return `  <symbol id="${id}" viewBox="0 0 24 24">${icon.body}</symbol>`;
});
const file = path.join(import.meta.dirname, '..', 'public', 'icons.svg');
fs.writeFileSync(file, `<svg xmlns="http://www.w3.org/2000/svg">
  <!-- Solar Icons oleh 480 Design, CC BY 4.0. Dibuat oleh scripts/icons.js, jangan diubah langsung. -->
${symbols.join('\n')}
</svg>
`);
console.log(`${symbols.length} ikon ditulis ke public/icons.svg`);
