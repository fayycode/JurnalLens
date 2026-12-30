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
- **Simpan & bandingkan** — simpan artikel ke koleksi lokal dan bandingkan hingga 4 artikel.
- **Export** — CSV, JSON, BibTeX, dan RIS.
- **Tema & responsif** — mode terang/gelap dan tampilan mobile dengan sidebar drawer.

## Teknologi

- **Backend:** Node.js, Express, Cheerio
- **Frontend:** HTML, CSS, vanilla JavaScript (tanpa build step)
- **Sumber data:** OpenAlex, Crossref, DOAJ, Europe PMC (PubMed), ERIC, PLOS, J-STAGE (Powered by J-STAGE), Garuda, dan halaman jurnal OJS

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
