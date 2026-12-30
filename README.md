# JurnalLens

**JurnalLens** adalah web app lokal untuk mencari, memverifikasi, dan mengutip artikel jurnal ilmiah berdasarkan keyword. Pencarian dapat dibatasi ke jurnal spesifik (via OpenAlex, Crossref, DOAJ, atau URL OJS), lalu hasilnya dianalisis relevansinya, diberi skor kualitas jurnal, dan dilengkapi sitasi siap pakai.

## Fitur

- **Pencarian multi-sumber** — OpenAlex, Crossref, DOAJ, dan scraper halaman jurnal OJS.
- **Pemetaan jurnal akurat** — filter berdasarkan nama jurnal, ISSN, atau bidang ilmu.
- **Relevansi cerdas** — skor relevansi judul/abstrak + alasan kecocokan per artikel.
- **Verifikasi & kualitas jurnal** — skor 0–100 dengan tier (`Sangat Baik`, `Baik`, `Perlu Dicek`, `Kurang Bagus`) berdasarkan metrik OpenAlex (h-index, 2yr citedness, keaktifan terbit, DOAJ).
- **Filter & urutan** — urutkan berdasarkan relevansi, terbaru, terlama, kualitas, atau jumlah sitasi; filter up-to-date dan kualitas rendah.
- **Thumbnail sampul jurnal** — thumbnail generated SVG per artikel (monogram + tahun) di kartu hasil, drawer detail, dan daftar tersimpan.
- **Kutipan jurnal** — tombol **Kutip** pada setiap kartu membuka modal sitasi dengan 7 gaya: **APA 7, MLA 9, Chicago, Harvard, IEEE, BibTeX, RIS**. Sitasi bisa disalin atau diunduh sebagai `.txt`, `.bib`, atau `.ris`.
- **Detail artikel** — abstrak, kata kunci, alasan cocok, verifikasi jurnal, dan panel kutipan.
- **Simpan & bandingkan** — simpan artikel ke koleksi lokal dan bandingkan hingga 4 artikel.
- **Export** — CSV, JSON, BibTeX, dan RIS.
- **Tema & responsif** — mode terang/gelap dan tampilan mobile dengan sidebar drawer.

## Teknologi

- **Backend:** Node.js, Express, Cheerio
- **Frontend:** HTML, CSS, vanilla JavaScript (tanpa build step)
- **Sumber data:** OpenAlex API, Crossref API, DOAJ API, halaman jurnal OJS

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

Mode pengembangan dengan auto-restart:

```bash
npm run dev
```

## Struktur Proyek

```
.
├── server.js            # Express server + endpoint API
├── lib/
│   ├── catalog.js       # Katalog jurnal terverifikasi, bidang ilmu, preset populer
│   ├── parsers.js       # Parser metadata artikel & link OJS
│   ├── providers.js     # Scraper OpenAlex, Crossref, DOAJ, OJS + skor relevansi
│   ├── security.js      # Validasi URL keluar (SSRF guard)
│   └── verification.js  # Verifikasi & skor kualitas jurnal
└── public/
    ├── index.html       # Struktur halaman & modal
    ├── styles.css       # Tema cyan/ocean-blue, terang & gelap
    └── app.js           # Logika pencarian, filter, kutipan, export, tema
```

## Endpoint API

| Endpoint | Keterangan |
| --- | --- |
| `GET /api/health` | Cek status server |
| `GET /api/catalog` | Katalog jurnal teratas, bidang ilmu, dan preset |
| `GET /api/journals?q=` | Autocomplete jurnal via OpenAlex |
| `GET /api/verify?q=` | Verifikasi kualitas jurnal berdasarkan nama/ISSN |
| `GET /api/scrape?...` | Stream SSE hasil pencarian artikel |

## Catatan

- Aplikasi ini untuk keperluan riset dan produktivitas; selalu periksa kembali metadata dan sitasi sebelum digunakan dalam publikasi resmi.
- Scraping halaman OJS dapat terhalang oleh proteksi anti-bot/CAPTCHA pada sebagian situs.
