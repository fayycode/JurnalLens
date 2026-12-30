# JurnalLens

Web app Node/Express dengan HTML, CSS, dan JavaScript biasa (tanpa build). Jalankan dengan `npm start`, alamatnya http://localhost:3456. Teks antarmuka dan komentar kode berbahasa Indonesia.

## Desain

Sebelum mengubah tampilan, baca `DESIGN.md`.

- Nilai desain hanya ada di `public/tokens.css`, untuk tema terang dan gelap. Jangan menulis warna, ukuran huruf, jarak, sudut, atau bayangan langsung di tempat lain.
- Pakai komponen yang sudah ada (`.btn`, `.badge`, `.panel-card`, dan lainnya). Komponen baru harus ditambahkan ke `public/design.html` dan `DESIGN.md`.
- Setelah mengubah tampilan, jalankan `npm run check:design` dan periksa tema terang, tema gelap, serta lebar 390px.
