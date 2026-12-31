/**
 * Berkas pembuka untuk hosting cPanel ("Setup Node.js App"), yang memuat aplikasi dengan require().
 * server.js memakai ES module dengan await di tingkat atas, jadi harus dimuat lewat import().
 * Di tempat lain, jalankan `npm start`.
 */
const { existsSync } = require('node:fs');
const path = require('node:path');

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 13)) throw new Error(`JurnalLens butuh Node.js 22.13 atau lebih baru; yang dipakai ${process.version}.`);

const envFile = path.join(__dirname, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

import('./server.js').catch((err) => {
  console.error(err);
  process.exit(1);
});
