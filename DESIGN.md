# Design system JurnalLens

Panduan ini menjaga tampilan JurnalLens tetap seragam setiap kali desainnya diubah.

| Berkas | Isi |
| --- | --- |
| `public/tokens.css` | Semua nilai desain: warna terang dan gelap, huruf, jarak, sudut, bayangan. Satu-satunya tempat mengubah nilai |
| `public/styles.css` | Komponen. Hanya memakai token, tidak menulis nilai sendiri |
| `/design.html` | Contoh hidup semua token dan komponen, dengan CSS aplikasi yang sebenarnya |
| `npm run check:design` | Pemeriksa otomatis. Jalankan setiap selesai mengubah tampilan |

## Cara mengubah desain

1. **Ganti nilai** (misalnya warna utama): ubah di `public/tokens.css`, di blok terang dan blok gelap. Seluruh aplikasi ikut berubah.
2. **Tambah tampilan baru**: pakai komponen di bawah. Buat komponen baru hanya bila tidak ada yang cocok, lalu tambahkan contohnya ke `public/design.html`.
3. Jalankan `npm run check:design`, lalu lihat hasilnya di tema terang, tema gelap, dan lebar layar HP (390px).

Pemeriksa menolak warna, ukuran huruf, jarak, sudut, bayangan, lapisan, dan durasi yang ditulis langsung, token yang tidak ada atau tidak terpakai, `style="..."` tetap di HTML, serta teks dengan kontras di bawah 4,5:1. Pengecualian yang disengaja diberi komentar `/* ds-izin: alasannya */` di baris yang sama.

## Karakter

Tenang, rapi, dan padat informasi, dengan warna cyan kebiruan. Judul artikel dan status mutunya adalah isi utama, jadi hiasan tidak boleh mengalahkannya.

- Gradien hanya untuk banner utama (`--hero-grad`), logo, tombol utama, batang grafik tertinggi, dan pilihan rentang waktu (`--promo-grad`).
- Kartu dibedakan dari latar dengan garis `--border` dan bayangan tipis `--shadow-card`. Bayangan tebal hanya untuk lapisan yang mengambang: menu, drawer, dan modal.
- Semua ikon berasal dari Solar, lihat bagian Ikon. Tidak memakai emoji, SVG gambar sendiri, atau huruf seperti × dan → sebagai ikon.

## Warna

- Teks: `--ink` untuk judul dan isi, `--ink-secondary` untuk pendukung, `--ink-muted` untuk label dan metadata.
- Teks di atas latar lunak memakai pasangan `-ink`-nya: `--aqua-ink` di atas `--aqua-soft`, `--ocean-ink` di atas `--ocean-soft`, dan seterusnya.
- Teks putih hanya di atas gradien, `--ocean-fill`, `--navy`, atau `--danger`. Jangan di atas `--aqua`, kontrasnya hanya 2,4:1.
- Aqua untuk navigasi, tautan, dan SINTA. Ocean untuk kontrol yang dipilih dan fokus.

Warna status selalu mengikuti arti yang sama di badge, batang skor, dan grafik:

| Arti | Token | Dipakai untuk |
| --- | --- | --- |
| Bagus | `--success-*` | Sangat Baik, Up-to-Date |
| Cukup | `--info-*` | Baik |
| Perlu perhatian | `--warning-*` | Perlu Dicek, artikel diragukan atau dikoreksi |
| Bermasalah | `--danger-*` | Kurang Bagus, artikel ditarik, hapus, pesan gagal |

Warna tidak pernah jadi satu-satunya penanda: selalu ada tulisan atau tanda (✓, !, ✕).

**Yang belum ideal:** teks putih di ujung kiri `--hero-grad` dan `--promo-grad` tema terang hanya 2,2 sampai 2,3:1. Gradien ini dipertahankan karena jadi ciri JurnalLens. Jangan menaruh teks kecil yang penting di ujung cyan-nya.

## Huruf

Inter untuk semua teks, JetBrains Mono untuk angka dan kode. Hanya tujuh ukuran, dari `--text-11` sampai `--text-22`; kegunaannya tertulis di `tokens.css`. Tebal huruf: 400 isi, 500 label, 600 tombol dan judul, 700 judul halaman dan angka besar. Label grup memakai huruf kapital dengan `--tracking-label`; tombol dan judul tidak.

## Jarak dan sudut

- Antarbagian halaman `--space-20`, isi panel `--space-16`, isi kartu `--space-10`, antartombol `--space-8`, ikon ke teks `--space-6`.
- Makin besar kotaknya, makin besar sudutnya: panel dan modal 20, kartu 14, input dan tombol besar 10, sampul 8. Tombol kecil, badge, dan chip selalu `--radius-pill`.

## Ikon

Ikon berasal dari [Solar](https://icon-sets.iconify.design/solar/) dan dikumpulkan di `public/icons.svg`. Warnanya mengikuti teks.

```html
<svg class="icon icon-sm" aria-hidden="true"><use href="/icons.svg#bookmark"></use></svg>
```

- Di `app.js` cukup `icon('bookmark', 'icon-sm')`.
- Gaya garis (`-linear`) untuk menu dan tindakan. Gaya isi (`-bold`) hanya untuk keadaan aktif, status, dan kartu angka.
- Ukuran: `.icon-sm` 14px di dalam tombol, badge, dan tautan; `.icon` 18px untuk tombol ikon; `.icon-lg` 20px untuk menu samping dan kartu angka.
- Menambah ikon: tulis namanya di `scripts/icons.js`, lalu jalankan `npm run icons`. Jangan mengubah `icons.svg` langsung.
- Tombol yang hanya berisi ikon wajib punya `aria-label`.
- Logo Google (`google.svg`) tetap memakai berkas resminya.

## Komponen

### Tombol: `.btn` + satu varian

| Varian | Kapan |
| --- | --- |
| `.btn-primary` | Tindakan utama. Satu per area |
| `.btn-secondary` | Tindakan pendamping di kartu dan kaki modal |
| `.btn-tonal` | Tindakan pendamping di drawer dan baris alat |
| `.btn-danger` | Menghapus atau menghentikan |
| `.btn-on-hero` | Hanya di atas banner utama |

Ukuran bawaan 32px berbentuk pil, untuk kartu dan baris alat. `.btn-lg` 40px bersudut 10, untuk drawer, modal, dan di samping input. Jangan campur dua ukuran dalam satu baris. Tindakan paling ringan memakai `.text-link`; ikon saja memakai `.round-icon-btn` dengan `aria-label`.

### Badge: `.badge` + satu varian

`badge-success`, `badge-info`, `badge-warning`, `badge-danger`, `badge-neutral` (tahun, sumber, kata kunci), `badge-aqua` (SINTA berlaku), `badge-expired` (SINTA yang masa berlakunya lewat), dan `badge-danger-solid` (khusus artikel ditarik). Urutan di kartu: ditarik, tahun, SINTA, mutu, up-to-date.

### Lainnya

- `.panel-card` untuk bagian halaman, `.article-card` untuk hasil, `.saved-item` untuk item di drawer.
- `.drawer` untuk detail dan daftar, `.modal` untuk tugas singkat. Keduanya memakai `.drawer-head`, tombol `.circle-close`, dan tertutup saat area luar diklik.
- Formulir: `.account-field` + `.text-input`, label grup `.f-label`, keterangan `.f-hint`.
- Pemberitahuan: `.inline-banner` di halaman, `.retraction-box` di detail, `.toast` untuk konfirmasi singkat.
- `.profile-chip` untuk tombol akun di kanan atas. Di HP hanya avatarnya yang tampil. `.sync-dot` di avatar menandai status sinkronisasi.
- `.google-btn` untuk masuk dengan Google. Warna, logo, dan kalimatnya ("Lanjutkan dengan Google") mengikuti panduan merek Google, jadi jangan diubah. Pisahkan dari formulir dengan `.or-line`.
- `.invite-box` untuk ajakan masuk di dalam drawer. Fitur di bawahnya harus tetap bisa dipakai tanpa masuk.
- `.pack-grid` berisi `.pack-btn` untuk pilihan yang punya harga. Harga selalu terlihat sebelum pengguna menekan tombol yang memotong token atau uang.
- `.review-table` di dalam `.review-wrap` untuk tabel yang diisi pengguna, dengan `.review-cell` berisi nama kolom dan `textarea`. Di layar HP tiap baris berubah jadi kartu, jadi nama kolom wajib ada di selnya.
- `.rule-grid` berisi `.verify-box` untuk hasil pemeriksaan. Batangnya hijau bila terpenuhi dan kuning bila belum, selalu disertai kalimat.
- `.ref-list` berisi `.ref-item` untuk daftar pustaka, dengan `.ref-text` yang baris keduanya menjorok.
- `.price-card` untuk harga yang hanya dibaca, tanpa bisa ditekan. `.reading-page` untuk halaman bacaan di luar aplikasi, contohnya `/harga.html` dan `/kontak.html`.
- `.contact-grid` berisi `.contact-link` untuk saluran kontak: ikon, nama saluran, lalu alamat atau nomornya.

## Tulisan

Bahasa Indonesia yang langsung dan sopan, menyapa dengan "Anda". Tombol memakai kata kerja: "Simpan", "Coba lagi". Pesan gagal menyebut apa yang terjadi dan langkah berikutnya. Judul dan tombol memakai huruf besar hanya di awal, kecuali nama.
