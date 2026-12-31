/*
 * Penjaga design system. Gagal bila ada warna, ukuran huruf, jarak, sudut, bayangan, atau lapisan yang ditulis
 * langsung di luar public/tokens.css, bila sebuah token atau ikon tidak ada, atau bila kontras teksnya kurang.
 * Pengecualian yang disengaja: tulis /* ds-izin: alasan *\/ di baris yang sama.
 */
import fs from 'node:fs';
import path from 'node:path';

const PUBLIC = path.join(import.meta.dirname, '..', 'public');
const read = (name) => fs.readFileSync(path.join(PUBLIC, name), 'utf8');
const problems = [];
const report = (file, line, message) => problems.push(`${file}:${line}  ${message}`);

const parseTokens = (css) => Object.fromEntries([...css.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
const [lightCss, darkCss = ''] = read('tokens.css').split("html[data-theme='dark']");
const light = parseTokens(lightCss);
const dark = { ...light, ...parseTokens(darkCss) };

const COLOR = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch)\(/i;
const RULES = [
  { props: /^font-size$/, bad: /\d(px|rem|em)\b/, use: '--text-*' },
  { props: /^line-height$/, bad: /^(?!1$)[\d.]+/, use: '--leading-*' },
  { props: /^letter-spacing$/, bad: /\dem\b/, use: '--tracking-*' },
  { props: /^border(-[a-z]+)*-radius$/, bad: /[2-9]\d*px|1\d+px/, use: '--radius-*' },
  { props: /^((row-|column-)?gap|(padding|margin)(-[a-z]+)?)$/, bad: /(?<!-)\b([2-9]|\d{2,})(\.\d+)?px/, use: '--space-*' },
  { props: /^box-shadow$/, bad: /\dpx/, use: '--shadow-*' },
  { props: /^z-index$/, bad: /\d{2,}/, use: '--z-*' },
  { props: /^transition$/, bad: /[\d.]+m?s\b/, use: '--motion-*' },
];

/** Token boleh didefinisikan di berkasnya sendiri, misalnya nilai yang diisi JavaScript. */
function checkStyles(file, css) {
  const own = new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1].slice(2)));
  css.split('\n').forEach((raw, i) => {
    if (raw.includes('ds-izin')) return;
    const line = raw.replace(/\/\*.*?\*\//g, '');
    for (const [, name] of line.matchAll(/var\(--([\w-]+)/g)) {
      if (!(name in light) && !own.has(name)) report(file, i + 1, `token --${name} tidak ada di tokens.css`);
    }
    const decl = line.match(/^\s*([\w-]+)\s*:\s*(.+?);?\s*$/);
    if (!decl) return;
    const [, prop, value] = decl;
    if (COLOR.test(value)) report(file, i + 1, `warna ditulis langsung (${value.trim()}), pakai token`);
    for (const rule of RULES) {
      if (rule.props.test(prop) && rule.bad.test(value)) report(file, i + 1, `${prop}: ${value}, pakai ${rule.use}`);
    }
  });
}

const icons = new Set([...read('icons.svg').matchAll(/<symbol id="([\w-]+)"/g)].map((m) => m[1]));

/** Di JavaScript dan HTML, style="" hanya untuk nilai yang dihitung, seperti lebar batang. */
function checkMarkup(file, text) {
  text.split('\n').forEach((line, i) => {
    for (const [, style] of line.matchAll(/style="([^"]*)"/g)) {
      if (!style.includes('${')) report(file, i + 1, `style="${style}" sebaiknya jadi kelas di styles.css`);
    }
    for (const [, name] of line.matchAll(/(?:icons\.svg#|\bicon\(')([\w-]+)/g)) {
      if (!icons.has(name)) report(file, i + 1, `ikon "${name}" tidak ada di icons.svg, tambahkan di scripts/icons.js`);
    }
    if (/<svg[^>]*viewBox="0 0 24 24"/.test(line)) report(file, i + 1, 'ikon digambar langsung, pakai icons.svg');
    for (const [, classes] of line.matchAll(/class="([^"]*)"/g)) {
      const list = classes.split(/\s+/);
      if (list.includes('btn') && !/btn-(primary|secondary|tonal|danger|on-hero)/.test(classes)) report(file, i + 1, 'tombol .btn tanpa varian');
      if (list.includes('badge') && !/badge-|\$\{/.test(classes)) report(file, i + 1, 'badge tanpa varian');
    }
  });
}

// Kontras teks minimal 4,5:1 di kedua tema
const PAIRS = [
  ['ink', 'surface'], ['ink', 'surface-alt'], ['ink-secondary', 'surface'], ['ink-secondary', 'shell-bg'], ['ink-secondary', 'surface-hover'],
  ['ink-muted', 'surface'], ['ink-muted', 'surface-alt'], ['ink-muted', 'shell-bg'], ['aqua-ink', 'surface'], ['aqua-ink', 'aqua-soft'],
  ['ocean', 'surface'], ['ocean-ink', 'ocean-soft'], ['success-ink', 'success-soft'], ['info-ink', 'info-soft'], ['warning-ink', 'warning-soft'],
  ['danger-ink', 'danger-soft'], ['danger-ink', 'surface'], ['on-accent', 'ocean-fill'], ['on-accent', 'navy'], ['on-accent', 'danger'], ['ink', 'highlight'],
  ['google-ink', 'google-surface'],
];
const toRgba = (v) => (v[0] === '#' ? [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16)).concat(1) : v.match(/[\d.]+/g).map(Number));
const over = (top, base) => [0, 1, 2].map((i) => top[i] * (top[3] ?? 1) + base[i] * (1 - (top[3] ?? 1)));
const luminance = (c) => {
  const [r, g, b] = c.map((x) => (x / 255 <= 0.03928 ? x / 255 / 12.92 : ((x / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
for (const [theme, tokens] of [['terang', light], ['gelap', dark]]) {
  for (const [text, ground] of PAIRS) {
    const base = over(toRgba(tokens[ground]), toRgba(tokens.surface));
    const [hi, lo] = [luminance(over(toRgba(tokens[text]), base)), luminance(base)].sort((a, b) => b - a);
    const ratio = (hi + 0.05) / (lo + 0.05);
    if (ratio < 4.5) report('tokens.css', 1, `kontras --${text} di atas --${ground} (${theme}) hanya ${ratio.toFixed(2)}:1, minimal 4,5:1`);
  }
}

const styles = read('styles.css');
const markup = ['index.html', 'app.js', 'library.js', 'workspace.js', 'pdf-viewer.js', 'design.html', 'harga.html', 'harga.js', 'kontak.html'].map((name) => [name, read(name)]);
checkStyles('styles.css', styles);
checkStyles('design.css', read('design.css'));
for (const [name, text] of markup) checkMarkup(name, text);

const everything = [styles, ...markup.map(([, text]) => text)].join('\n');
for (const name of Object.keys(light)) {
  if (!everything.includes(`var(--${name})`)) report('tokens.css', lightCss.split('\n').findIndex((l) => l.includes(`--${name}:`)) + 1, `token --${name} tidak dipakai`);
}

if (problems.length) {
  console.error(`${problems.length} hal menyimpang dari design system:\n`);
  for (const p of problems) console.error(`  public/${p}`);
  process.exit(1);
}
console.log(`Design system aman: ${Object.keys(light).length} token, kontras lolos di kedua tema.`);
