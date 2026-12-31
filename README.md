# JurnalLens

**JurnalLens** adalah web app lokal untuk mencari, memverifikasi, dan mengutip artikel jurnal ilmiah berdasarkan keyword. Pencarian dapat dibatasi ke jurnal spesifik (lewat ISSN, nama jurnal, atau URL OJS), lalu hasilnya dianalisis relevansinya, diberi skor kualitas jurnal, dan dilengkapi sitasi siap pakai.

## Fitur

- **Pencarian multi-sumber** — mode `Terverifikasi` (default) mencari di DOAJ, PubMed, Garuda, OpenAlex, ERIC, PLOS, dan J-STAGE sekaligus, menyatukan artikel kembar, dan hanya menampilkan jurnal dari indeks terkurasi (DOAJ, MEDLINE, ERIC peer review, PLOS) atau dengan skor 60 ke atas. Mode `Semua` menambah Crossref tanpa saringan mutu. Tiap sumber dan URL OJS juga bisa dipilih sendiri.
- **Pemetaan jurnal akurat** — filter berdasarkan nama jurnal, ISSN, atau bidang ilmu.
- **Relevansi cerdas** — skor relevansi judul/abstrak + alasan kecocokan per artikel.
- **Verifikasi & kualitas jurnal** — skor 0–100 dengan tier (`Sangat Baik`, `Baik`, `Perlu Dicek`, `Kurang Bagus`) berdasarkan metrik OpenAlex (h-index, 2yr citedness, keaktifan terbit, DOAJ).
- **Filter & urutan** — urutkan berdasarkan relevansi, terbaru, terlama, kualitas, atau jumlah sitasi; filter up-to-date dan kualitas rendah.
- **Gambar asli jurnal** — sampul jurnal/buku dari penerbit, situs jurnal (OJS), Wikipedia, Google Books, atau Open Library; bila sampul tidak ada, dipakai logo jurnal/penerbit. Gambar disimpan di `.cache/covers`.
- **Kutipan jurnal** — tombol **Kutip** pada setiap kartu membuka modal sitasi dengan 7 gaya: **APA 7, MLA 9, Chicago, Harvard, IEEE, BibTeX, RIS**. Sitasi bisa disalin atau diunduh sebagai `.txt`, `.bib`, atau `.ris`.
- **Preview artikel** — baca PDF langsung di aplikasi (pdf.js) untuk artikel yang terbuka untuk umum; bila PDF tidak bisa diambil, yang tampil abstraknya.
- **Detail artikel** — abstrak, kata kunci, alasan cocok, verifikasi jurnal, dan panel kutipan.
- **Peringkat SINTA** — badge dan filter SINTA 1–6 untuk 14.632 jurnal, diambil dari SK akreditasi 2022–2025. Peringkat yang masa berlakunya sudah lewat ditandai garis putus-putus.
- **Label artikel ditarik** — artikel yang ditarik, diragukan, atau dikoreksi ditandai berdasarkan data Retraction Watch, lengkap dengan alasan dan tautan pemberitahuannya.
- **Pencarian dua bahasa** — keyword Indonesia ikut dicari dalam bahasa Inggris, dan sebaliknya. Bisa dimatikan di filter.
- **Tautan GARUDA** — buka halaman artikel di GARUDA dari detail artikel.
- **Paper serupa & daftar referensi** — di detail artikel, lengkap dengan mutu jurnalnya.
- **Rangkuman AI** — inti, metode, temuan, dan keterbatasan artikel dari PDF atau abstraknya, memakai Claude (opsional, berbayar).
- **Simpan, folder, & catatan** — kelompokkan artikel tersimpan ke folder, beri catatan, dan bandingkan hingga 4 artikel.
- **Ruang Skripsi** — olah satu folder artikel tersimpan jadi tiga hal:
  - *Tabel penelitian terdahulu* dengan kolom pilihan (metode, variabel, hasil, dan lainnya), bisa disalin atau diunduh sebagai Word.
  - *Syarat kampus*: jumlah artikel, persentase terbitan terbaru, dan jumlah jurnal SINTA sesuai angka yang diisi pengguna. Artikel yang sudah ditarik atau tersimpan ganda tidak dihitung.
  - *Daftar pustaka* yang sudah urut dalam APA, MLA, Chicago, Harvard, atau IEEE, lengkap dengan kutipan dalam teks, unduhan Word, dan RIS.
- **Riwayat pencarian** — 50 pencarian terakhir, bisa dijalankan ulang dengan filter yang sama.
- **Token** — rangkuman AI dibayar dengan token yang diisi lewat QRIS, GoPay, atau ShopeePay (Midtrans).
- **Akun & sinkronisasi** — masuk dengan Google atau email; koleksi, folder, catatan, dan riwayat sama di semua perangkat yang membuka server ini (opsional).
- **Export** — CSV, JSON, BibTeX, dan RIS.
- **Tema & responsif** — mode terang/gelap dan tampilan mobile dengan sidebar drawer.

## Teknologi

- **Backend:** Node.js 22.13 ke atas, Express, Cheerio, SQLite bawaan Node
- **Frontend:** HTML, CSS, vanilla JavaScript (tanpa build step)
- **Sumber data:** OpenAlex, Crossref, DOAJ, Europe PMC (PubMed), ERIC, PLOS, J-STAGE (Powered by J-STAGE), Garuda, dan halaman jurnal OJS
- **Data pendukung:** [Retraction Watch](https://gitlab.com/crossref/retraction-watch-data) lewat Crossref, SK akreditasi jurnal Kemdiktisaintek, dan MyMemory untuk terjemahan keyword

## Menjalankan Lokal

```bash
npm install
npm start
```

Buka [http://localhost:3456](http://localhost:3456).

Port dapat diubah lewat environment variable:

```bash
PORT=4000 npm start
```

### API key OpenAlex (disarankan)

Tanpa key, OpenAlex memberi jatah sekitar 100 pencarian per hari untuk satu alamat IP. Bila habis, mode gabungan tetap jalan dengan sumber lainnya, dan pencarian khusus OpenAlex otomatis memakai Crossref atau DOAJ. Key gratis dari [openalex.org/settings/api](https://openalex.org/settings/api) memberi jatah sekitar 10 kali lipat. Simpan di berkas `.env` (tidak ikut ter-commit):

```
OPENALEX_API_KEY=key-kamu
```

### Rangkuman AI (opsional)

Rangkuman memakai Claude API dan ditagihkan ke akun Claude Console Anda. Masuk sekali di komputer server:

```bash
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
```

Model yang dipakai, Claude Opus 5.6, mensyaratkan retensi data 30 hari. Rangkuman yang sudah jadi disimpan dan gratis dibuka lagi. Untuk server yang dibuka ke publik, pakai `ANTHROPIC_API_KEY`, bukan login pribadi.

### Token dan pembayaran

Rangkuman AI memakai token, dan 1 token selalu Rp100. Pengguna harus masuk, melihat harganya, lalu menyetujui sebelum token dipotong. Rangkuman yang gagal tidak memotong token.

Seluruh biaya Claude ditanggung pembeli token:

- Modal = tarif Claude × kurs dolar hari ini × pajak 11% × selisih kurs kartu 3%.
- Harga = modal × keuntungan 20%, ditambah potongan Midtrans 2%, dibulatkan ke atas, minimal 5 token.

Semua persennya bisa diubah (lihat [Pengaturan](#pengaturan)); cocokkan pajak dan kursnya dengan tagihan Claude Anda yang pertama. Panjang artikel dihitung persis sebelum harganya ditampilkan. Panjang rangkumannya diperkirakan 2.000 token Claude, dan naik sendiri bila rata-rata rangkuman terakhir lebih panjang.

Claude API tidak perlu langganan, tetapi saldonya dibeli di muka (minimal $5, berlaku setahun). Aktifkan auto-reload di Claude Console supaya tidak kehabisan. Bila saldonya habis, penjualan token tertutup sendiri dan token pengguna tidak terpotong.

Untuk menerima pembayaran:

1. Daftar di [Midtrans](https://midtrans.com), lalu ambil Server Key di Settings → Access Keys. Mulai dari lingkungan Sandbox untuk mencoba.
2. Isi `MIDTRANS_SERVER_KEY` di `.env` atau di Environment Variables Vercel, dan `MIDTRANS_TESTERS` dengan email akun yang boleh mencoba. Pembayaran Sandbox tidak memakai uang tetapi tokennya sungguhan, jadi di Vercel hanya akun itu yang bisa membeli. Daftarkan akunnya dulu sebelum emailnya ditulis di sini.
3. Setelah siap menerima uang sungguhan, ganti dengan key Production dan tambahkan `MIDTRANS_PRODUCTION=1`. Di Vercel, penjualan baru terbuka setelah `ANTHROPIC_API_KEY` juga terisi, supaya token yang dibeli bisa dipakai.

Alamat notifikasi dikirim bersama setiap pesanan, jadi tidak perlu diatur di dashboard Midtrans. Harga dan ketentuan token bisa dibaca siapa saja di `/harga.html`.

Perintah untuk pemilik server:

```bash
npm run tokens -- add nama@contoh.com 100   # menambah saldo; angka negatif mengurangi
npm run tokens -- report                 # penjualan, keuntungan, dan uang yang perlu disisihkan untuk saldo Claude
npm run tokens -- harga                  # contoh harga, modal, dan keuntungan per rangkuman
```

Untuk pemakaian pribadi, `TOKEN_BILLING=off` mematikan token. Rangkuman lalu gratis bagi semua yang membuka server, dengan batas 30 per hari.

### Akun

Akun dan koleksi tersimpan di `data/jurnallens.db` di komputer server. Perangkat lain perlu membuka alamat server yang sama, misalnya `http://192.168.1.10:3456`. Daftar dengan email dan kata sandi langsung bisa dipakai. Dua hal berikut opsional.

**Masuk dengan Google**

1. Buka [Google Auth Platform → Clients](https://console.developers.google.com/auth/clients), buat proyek bila diminta, lalu pilih Create client dengan jenis Web application.
2. Di Authorized redirect URIs, tambahkan `http://localhost:3456/api/account/google/callback`. Untuk server publik, tambahkan juga alamat HTTPS-nya, misalnya `https://alamat-anda/api/account/google/callback`. Alamatnya harus persis sama.
3. Salin Client ID dan Client secret ke `.env` sebagai `GOOGLE_CLIENT_ID` dan `GOOGLE_CLIENT_SECRET`, lalu jalankan ulang server. Secret-nya hanya ditampilkan sekali.
4. Sebelum dibuka ke umum, tekan Publish app di bagian Audience.

Google hanya menerima `localhost` atau alamat HTTPS, jadi tombolnya tidak muncul bila server dibuka lewat alamat seperti `http://192.168.1.10:3456`.

**Kode lewat email**

Isi `SMTP_URL` supaya pendaftaran memastikan pemilik emailnya dengan kode, dan "Lupa kata sandi" aktif. Contoh dengan Gmail, memakai [sandi aplikasi](https://myaccount.google.com/apppasswords) (`@` ditulis `%40`):

```
SMTP_URL=smtps://nama%40gmail.com:sandiaplikasi@smtp.gmail.com:465
```

Tanpa `SMTP_URL`, siapa pun bisa mendaftar dengan email yang bukan miliknya, jadi isi ini sebelum server dibuka ke publik. Kata sandi yang lupa diganti dari server:

```bash
npm run reset-password -- nama@contoh.com
```

Untuk dipakai lewat internet, pasang di belakang HTTPS dan atur `TRUST_PROXY=1`.

### Pengaturan

Semua opsional, ditulis di `.env`:

| Variabel | Bawaan | Kegunaan |
| --- | --- | --- |
| `PORT` | `3456` | Port server |
| `OPENALEX_API_KEY` | – | Jatah OpenAlex yang lebih besar |
| `ANTHROPIC_API_KEY` | – | Pengganti `ant auth login` untuk rangkuman AI |
| `TOKEN_BILLING` | `on` | `off` untuk rangkuman tanpa token |
| `TOKEN_MARGIN` | `20` | Keuntungan dalam persen |
| `TOKEN_TAX` | `11` | Pajak pembelian saldo Claude, dalam persen |
| `TOKEN_CARD_FEE` | `3` | Selisih kurs kartu, dalam persen |
| `MIDTRANS_FEE` | `2` | Potongan Midtrans, dalam persen |
| `USD_IDR` | kurs harian | Kurs tetap, misalnya `18500` |
| `MIDTRANS_SERVER_KEY` | – | Mengaktifkan pembayaran |
| `MIDTRANS_PRODUCTION` | – | `1` untuk menerima uang sungguhan |
| `MIDTRANS_TESTERS` | – | Email yang boleh membeli dalam mode uji coba, dipisah koma |
| `AI_DAILY_LIMIT` | `30` | Batas rangkuman baru per hari saat `TOKEN_BILLING=off` |
| `AI_MAX_PAGES` | `60` | Batas halaman PDF yang dikirim |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | – | Mengaktifkan masuk dengan Google |
| `SMTP_URL` | – | Mengaktifkan kode lewat email |
| `MAIL_FROM` | akun SMTP | Alamat pengirim |
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | – | Basis data online; wajib di Vercel untuk akun dan token |
| `DATA_DIR` | `./data` | Folder basis data akun |
| `TRUST_PROXY` | – | Jumlah proxy di depan server |

### Memasang di Vercel

Paket Hobby (gratis) [hanya untuk pemakaian pribadi atau nonkomersial](https://vercel.com/legal/terms), jadi pindah ke paket Pro atau hosting lain sebelum menjual token.

Hubungkan repo ini ke Vercel; pengaturan build-nya sudah ada di `vercel.json`. Pencarian, preview PDF, dan simpan artikel di browser langsung jalan.

GARUDA menolak permintaan dari server Vercel (HTTP 403, dicoba dari Amerika dan Singapura). Di sana pencarian berjalan tanpa Garuda dan pengguna diberi tautan untuk mencari langsung di situsnya. Di komputer sendiri Garuda tetap ikut dicari.

Vercel tidak punya disk tetap, jadi akun, token, dan rangkuman AI perlu basis data [Turso](https://turso.tech) dan mati selama belum ada. Cara mengaktifkannya:

1. Pasang [Turso dari Vercel Marketplace](https://vercel.com/marketplace/tursocloud) dan hubungkan ke proyeknya. `TURSO_DATABASE_URL` dan `TURSO_AUTH_TOKEN` terisi otomatis.
2. Tambahkan variabel lain yang dipakai (tabel di atas) di Settings → Environment Variables. Berkas `.env` di komputer tidak ikut terkirim ke Vercel.
3. Untuk masuk dengan Google, daftarkan juga `https://alamat-vercel-anda/api/account/google/callback` di Google. Pakai alamat utama situsnya, bukan alamat tiap deploy.
4. Deploy ulang.

Untuk menjalankan `npm run tokens` atau `npm run reset-password` terhadap basis data itu, isi kedua variabel Turso di `.env` komputer Anda. Server lokal lalu ikut memakai basis data yang sama. Data artikel yang ditarik diperbarui setiap kali deploy.

### Memasang di hosting cPanel

Butuh hosting dengan menu Setup Node.js App, Node.js 22.13 atau lebih baru, dan RAM minimal 1 GB. Di DomaiNesia, menu itu [tersedia mulai paket Nimbus Go](https://www.domainesia.com/panduan/cara-install-nodejs-di-hosting/).

1. Buat subdomain di cPanel, lalu arahkan DNS-nya ke hosting dan aktifkan SSL.
2. Salin repo ini ke folder di luar `public_html`, misalnya `~/jurnallens`, lewat Git atau File Manager.
3. Di Setup Node.js App, pilih Node.js 22 atau lebih baru, mode Production, folder tadi sebagai Application root, dan `app.cjs` sebagai Application startup file.
4. Isi Environment variables di halaman yang sama (tabel di atas), termasuk `TRUST_PROXY=1`. Tambahkan juga `DATA_DIR` ke folder di luar aplikasi, misalnya `/home/nama-akun/jurnallens-data`, atau isi kedua variabel Turso untuk memakai basis data online yang sudah ada.
5. Tekan Run NPM Install, lalu Restart. Setiap kali kodenya diperbarui, ulangi langkah ini.

Mode pengembangan dengan auto-restart:

```bash
npm run dev
```

## Struktur Proyek

```
.
├── server.js            # Express server + endpoint API
├── lib/
│   ├── covers.js        # Pencari gambar sampul/logo asli + cache disk
│   ├── http.js          # Permintaan keluar yang aman (SSRF, batas ukuran/waktu/antrean)
│   ├── preview.js       # Pencari PDF artikel open access
│   ├── catalog.js       # Katalog jurnal terverifikasi, bidang ilmu, preset populer
│   ├── parsers.js       # Parser metadata artikel & link OJS
│   ├── providers.js     # Scraper OpenAlex, Crossref, DOAJ, OJS + skor relevansi
│   ├── sources.js       # PubMed, ERIC, PLOS, Garuda, J-STAGE
│   ├── combined.js      # Pencarian gabungan + penyatuan artikel kembar
│   ├── security.js      # Validasi URL keluar (SSRF guard)
│   ├── sinta.js         # Peringkat SINTA dari data/sinta.json
│   ├── retractions.js   # Data penarikan artikel, diperbarui tiap 3 hari
│   ├── translate.js     # Terjemahan keyword Indonesia–Inggris
│   ├── related.js       # Paper serupa dan daftar referensi
│   ├── summary.js       # Rangkuman AI
│   ├── db.js            # Basis data: SQLite lokal atau Turso
│   ├── storage.js       # Folder data dan cache
│   ├── accounts.js      # Akun dan sinkronisasi
│   ├── account-routes.js
│   ├── google.js        # Masuk dengan Google
│   ├── mail.js          # Kode lewat email
│   ├── pricing.js       # Tarif rangkuman dan kurs dolar
│   ├── tokens.js        # Saldo token dan pembayaran Midtrans
│   ├── token-routes.js
│   └── verification.js  # Verifikasi & skor kualitas jurnal
├── scripts/             # Kata sandi, saldo token, build, dan pemeriksa design system
└── public/
    ├── index.html       # Struktur halaman & modal
    ├── tokens.css       # Warna, huruf, jarak, sudut (terang & gelap)
    ├── styles.css       # Komponen
    ├── design.html      # Contoh hidup design system
    ├── library.js       # Koleksi, folder, riwayat, dan sinkronisasi
    ├── wallet.js        # Saldo dan isi token
    ├── harga.html       # Harga dan ketentuan token
    ├── kontak.html      # Kontak pengelola
    └── app.js           # Logika pencarian, filter, kutipan, export, tema
```

## Design System

Aturan tampilan ada di [DESIGN.md](DESIGN.md), dan contoh hidupnya di `/design.html`. Setiap selesai mengubah tampilan, jalankan:

```bash
npm run check:design
```

Ikon memakai [Solar Icons](https://icon-sets.iconify.design/solar/) oleh 480 Design, lisensi [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Daftarnya ada di `scripts/icons.js`; setelah mengubahnya, jalankan `npm run icons`.

## Endpoint API

| Endpoint | Keterangan |
| --- | --- |
| `GET /api/health` | Cek status server |
| `GET /api/catalog` | Katalog jurnal teratas, bidang ilmu, dan preset |
| `GET /api/journals?q=` | Autocomplete jurnal via OpenAlex |
| `GET /api/verify?q=` | Verifikasi kualitas jurnal berdasarkan nama/ISSN |
| `GET /api/scrape?...` | Stream SSE hasil pencarian artikel |
| `GET /api/references`, `/api/similar` | Daftar referensi dan paper serupa |
| `GET /api/garuda` | Halaman artikel di GARUDA |
| `/api/summary` | Rangkuman AI |
| `/api/account*`, `/api/sync` | Akun dan sinkronisasi |
| `/api/tokens*` | Saldo, isi token, dan notifikasi Midtrans |

## Catatan

- Peringkat SINTA bukan data langsung dari situs SINTA. Jurnal yang diakreditasi ulang setelah SK terakhir bisa berbeda, jadi cek ke situs SINTA untuk keperluan resmi.
- Saat pencarian dua bahasa aktif, keyword dikirim ke layanan MyMemory.
- Aplikasi ini untuk keperluan riset dan produktivitas; selalu periksa kembali metadata dan sitasi sebelum digunakan dalam publikasi resmi.
- Scraping halaman OJS dapat terhalang oleh proteksi anti-bot/CAPTCHA pada sebagian situs.

## Kontributor

- [FayyCode](https://github.com/fayycode), pembuat dan pengelola JurnalLens

## Kontak

- WhatsApp: [0851-9810-8583](https://wa.me/6285198108583)
- Email: [faycodee@gmail.com](mailto:faycodee@gmail.com)
- Instagram: [@fay.code_](https://www.instagram.com/fay.code_/)
- TikTok: [@fay.code_](https://www.tiktok.com/@fay.code_)
