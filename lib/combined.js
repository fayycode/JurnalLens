/**
 * Pencarian gabungan: menanyai banyak sumber sekaligus, menampilkan hasil begitu tiap sumber selesai,
 * dan menyatukan artikel kembar. Tiap sumber punya jatah supaya hasil tidak didominasi satu sumber.
 */
import { computeRelevance, scrapeCrossref, scrapeDoaj, scrapeOpenAlex, searchPhrases } from './providers.js';
import { GarudaBlockedError, isGarudaBlocked, scrapeEric, scrapeGaruda, scrapeJstage, scrapePlos, scrapePubmed } from './sources.js';

const DEADLINE_MS = 18_000;
const MAX_PER_SOURCE = 60;

const hasJournal = (c) => Boolean(c.issns || c.journalName);
const needsQuery = (c) => Boolean(c.keyword) || hasJournal(c);

const SOURCES = [
  { name: 'DOAJ', scrape: scrapeDoaj, supports: needsQuery },
  { name: 'PubMed', scrape: scrapePubmed, supports: needsQuery },
  { name: 'Garuda', scrape: scrapeGaruda, supports: (c) => Boolean(c.keyword) && !hasJournal(c) && !c.sourceIds },
  { name: 'OpenAlex', scrape: scrapeOpenAlex, supports: () => true },
  { name: 'ERIC', scrape: scrapeEric, supports: needsQuery },
  { name: 'PLOS', scrape: scrapePlos, supports: needsQuery, foreign: true },
  { name: 'J-STAGE', scrape: scrapeJstage, supports: needsQuery, foreign: true },
  // `foreign`: hanya berisi jurnal luar, jadi dilewati saat menyaring SINTA.
  // Crossref memuat semua penerbit tanpa seleksi, jadi hanya ikut di mode "Semua".
  { name: 'Crossref', scrape: scrapeCrossref, supports: needsQuery, uncurated: true },
];

/** Lolos mode Terverifikasi: ada di indeks terkurasi, atau skor jurnalnya minimal "Baik". */
const isTrusted = (a) => a.isCurated || a.verification.verified;

const titleKey = (item) => item.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '').slice(0, 120);

function mergeInto(target, extra) {
  for (const [key, value] of Object.entries(extra)) {
    const current = target[key];
    if (current === '' || current === null || current === undefined || (Array.isArray(current) && !current.length)) target[key] = value;
  }
  if (typeof extra.citations === 'number') target.citations = Math.max(target.citations ?? 0, extra.citations);
  target.isOpenAccess ||= extra.isOpenAccess;
  target.isCurated ||= extra.isCurated;
  target.indexes = [...new Set([...target.indexes, ...extra.indexes])];
  if (target.verification?.score == null && extra.verification?.score != null) {
    target.verification = extra.verification;
    target.qualityScore = extra.qualityScore;
    target.qualityTier = extra.qualityTier;
  }
}

/** Penyatu hasil: artikel yang sudah tampil dilengkapi, bukan digandakan. */
export function createMerger(limit) {
  const byKey = new Map();
  const items = [];

  const keysOf = (item) => {
    const title = titleKey(item);
    return [item.doi && `doi:${item.doi.toLowerCase()}`, title.length > 20 && `title:${title}`].filter(Boolean);
  };

  /** Menampung paling banyak `max` artikel baru; sisanya dikembalikan untuk mengisi tempat kosong nanti. */
  const offer = (list, max = Infinity) => {
    const added = [];
    const updated = new Set();
    const rest = [];
    for (const item of list) {
      const keys = keysOf(item);
      const twin = keys.map((k) => byKey.get(k)).find(Boolean);
      if (twin) {
        mergeInto(twin, item);
        if (!added.includes(twin)) updated.add(twin);
      } else if (added.length < max && items.length < limit) {
        items.push(item);
        added.push(item);
      } else {
        rest.push(item);
        continue;
      }
      for (const key of keys) byKey.set(key, twin || item);
    }
    return { added, updated: [...updated], rest };
  };

  return { items, offer };
}

/** Menggabungkan daftar dengan mengambil satu artikel dari tiap daftar secara bergiliran. */
const interleave = (lists) =>
  Array.from({ length: Math.max(0, ...lists.map((l) => l.length)) }, (_, rank) => lists.map((l) => l[rank]).filter(Boolean)).flat();

export async function scrapeCombined(criteria, { verifiedOnly }) {
  const { limit, sintaRanks, signal, onProgress, onBatch, onUpdate } = criteria;
  const phrases = searchPhrases(criteria);
  const wanted = SOURCES.filter((s) => s.supports(criteria) && !(verifiedOnly && s.uncurated) && !(sintaRanks && s.foreign));
  let garudaBlocked = isGarudaBlocked() && wanted.some((s) => s.name === 'Garuda');
  const active = garudaBlocked ? wanted.filter((s) => s.name !== 'Garuda') : wanted;
  // Peringkat SINTA yang dipilih pengguna sudah menjadi ukuran mutunya.
  const accept = criteria.accept ?? (verifiedOnly ? isTrusted : undefined);
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(DEADLINE_MS)]);
  const perSource = Math.min(MAX_PER_SOURCE, Math.max(12, Math.ceil(limit / 2)));
  const share = Math.ceil(limit / active.length); // jatah tiap sumber, supaya yang tercepat tidak mengisi semuanya
  const merger = createMerger(limit);
  const problems = [];
  let failed = 0;
  let finished = 0;
  let totalAvailable = 0;

  const emit = ({ added, updated }) => {
    if (added.length) onBatch?.(added);
    if (updated.length) onUpdate?.(updated);
  };
  const progress = () =>
    onProgress?.({ stage: 'fetch', message: `Mencari di ${active.length} sumber sekaligus (${finished} selesai)…`, current: merger.items.length, total: limit });
  progress();

  const leftovers = await Promise.all(
    active.map(async ({ name, scrape }) => {
      // Dikumpulkan lewat onBatch supaya hasil sebagian tetap terpakai bila sumbernya kehabisan waktu.
      const found = [];
      try {
        const outcome = await scrape({ ...criteria, accept, limit: perSource, signal: deadline, onProgress: undefined, onUpdate: undefined, onBatch: (batch) => found.push(...batch) });
        totalAvailable += outcome.totalAvailable || 0;
      } catch (err) {
        if (!signal.aborted) console.warn(`${name}: ${err.message}`);
        if (!found.length) {
          failed++;
          // Bukan gangguan sesaat, jadi cukup disebut di ringkasan sumber, bukan sebagai peringatan tiap pencarian.
          if (err instanceof GarudaBlockedError) garudaBlocked = true;
          else problems.push(err.name === 'OpenAlexLimitError' ? err.message : `${name} tidak merespons.`);
        }
      }
      signal.throwIfAborted();
      const ranked = found
        .filter((a) => computeRelevance(a, phrases).isRelevant && (!accept || accept(a)))
        .sort((a, b) => b.relevanceScore - a.relevanceScore || (b.qualityScore ?? 0) - (a.qualityScore ?? 0));
      const outcome = merger.offer(ranked, share);
      emit(outcome);
      finished++;
      progress();
      return outcome.rest;
    })
  );
  if (failed === active.length) throw new Error(problems.join(' '));
  emit(merger.offer(interleave(leftovers)));

  return {
    items: merger.items,
    totalAvailable: Math.max(merger.items.length, totalAvailable),
    note: problems.length ? `${problems.join(' ')} Hasil diambil dari sumber lainnya.` : null,
    garudaBlocked,
  };
}
