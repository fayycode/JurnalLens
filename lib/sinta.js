/**
 * Peringkat SINTA jurnal, dari lampiran SK akreditasi Kemdiktisaintek (`data/sinta.json`).
 * Situs SINTA menolak akses program, jadi datanya memakai dokumen SK yang dipublikasikan.
 */
import { readFile } from 'node:fs/promises';
import { normalizeIssn } from './parsers.js';

const { decrees, journals } = JSON.parse(await readFile(new URL('./data/sinta.json', import.meta.url), 'utf8'));

/** Peringkat 1–3 setara nilai akreditasi 60 ke atas, sama dengan batas "Baik" skor jurnal di sini. */
const TRUSTED_RANK = 3;

/** Peringkat terbaru di antara ISSN sebuah jurnal, atau null bila tidak ada di SK mana pun. */
export function findSinta(issns) {
  const rows = [...new Set(issns.map(normalizeIssn))].map((issn) => journals[issn]).filter(Boolean);
  if (!rows.length) return null;
  const [rank, until, decree] = rows.reduce((best, row) => (row[2] > best[2] ? row : best));
  return { rank, until, expired: until < new Date().getFullYear(), decree: decrees[decree] };
}

export const isTrustedSinta = (sinta) => Boolean(sinta) && !sinta.expired && sinta.rank <= TRUSTED_RANK;
