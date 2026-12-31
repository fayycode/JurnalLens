/**
 * Ruang Skripsi: mengolah artikel tersimpan jadi tabel penelitian terdahulu, pemeriksaan syarat kampus,
 * dan daftar pustaka. Isi tabel menempel di artikelnya, pengaturannya di foldernya, jadi ikut tersinkron.
 */
import { bibliography, CITE_STYLES, toPlain, toRuns } from '/citation.js';
import { createDocx } from '/docx.js';
import { isSameArticle, library, updateFolder, updateSaved } from '/library.js';

const SETTINGS_KEY = 'jurnallens_workspace_v1'; // pengaturan untuk "Semua" dan "Tanpa folder"
const SAVE_DELAY_MS = 700;
const MAX_CELL_CHARS = 1500;
const YEAR = new Date().getFullYear();

const TABS = [
  { key: 'table', label: 'Penelitian terdahulu' },
  { key: 'rules', label: 'Syarat kampus' },
  { key: 'references', label: 'Daftar pustaka' },
];

/** Kolom yang diisi pengguna. `width` adalah perbandingan lebar di Word. */
const COLUMNS = [
  { key: 'method', label: 'Metode', width: 16, hint: 'Misalnya kuantitatif, regresi linear' },
  { key: 'variables', label: 'Variabel', width: 16, hint: 'Misalnya X: literasi digital, Y: minat baca' },
  { key: 'place', label: 'Tempat', width: 12, hint: 'Lokasi penelitian' },
  { key: 'sample', label: 'Sampel', width: 12, hint: 'Misalnya 120 siswa SMA' },
  { key: 'results', label: 'Hasil', width: 26, hint: 'Temuan utama dengan kalimat Anda sendiri' },
  { key: 'similarities', label: 'Persamaan', width: 18, hint: 'Yang sama dengan penelitian Anda' },
  { key: 'differences', label: 'Perbedaan', width: 18, hint: 'Yang berbeda dari penelitian Anda' },
];

const DEFAULTS = {
  style: 'apa',
  columns: ['method', 'variables', 'results'],
  rules: { minCount: 20, years: 5, recentShare: 50, minSinta: 0, sintaRank: 6 },
};

const TEXT_STYLES = CITE_STYLES.filter((s) => !s.isData);

/** Artikel yang cocok dengan syarat, sebagai bahan tampilan. Dipisah supaya mudah diuji. */
export function checkRules(articles, rules, { year = YEAR, isRetracted = (a) => a.retraction?.status === 'retracted' } = {}) {
  const usable = articles.filter((a, i) => !isRetracted(a) && !articles.slice(0, i).some((other) => isSameArticle(other, a)));
  const since = year - rules.years + 1;
  const recent = usable.filter((a) => a.year >= since).length;
  const share = usable.length ? (recent / usable.length) * 100 : 0;
  const sinta = usable.filter((a) => a.sinta?.rank <= rules.sintaRank).length;
  const results = [];
  if (rules.minCount > 0) {
    const missing = rules.minCount - usable.length;
    results.push({ label: 'Jumlah artikel', value: usable.length, target: `/${rules.minCount}`, progress: usable.length / rules.minCount, isMet: missing <= 0, text: missing > 0 ? `Kurang ${missing} artikel lagi.` : 'Sudah terpenuhi.' });
  }
  if (rules.years > 0 && rules.recentShare > 0) {
    // Menambah artikel baru juga menambah totalnya: (recent + n) / (total + n) ≥ target.
    const target = rules.recentShare / 100;
    const needed = target >= 1 ? null : Math.ceil((target * usable.length - recent) / (1 - target) - 1e-9);
    const isMet = usable.length > 0 && share >= rules.recentShare;
    const tooOld = usable.length - recent;
    results.push({
      label: `Terbit sejak ${since}`,
      value: `${Math.floor(share)}%`,
      target: ` dari ${rules.recentShare}%`,
      progress: share / rules.recentShare,
      isMet,
      text: isMet ? `${recent} dari ${usable.length} artikel. Sudah terpenuhi.` : !usable.length ? 'Belum ada artikel.' : needed === null ? `Ganti ${tooOld} artikel yang lebih lama atau tanpa tahun.` : `${recent} dari ${usable.length} artikel. Tambah ${needed} artikel baru.`,
    });
  }
  if (rules.minSinta > 0) {
    const missing = rules.minSinta - sinta;
    results.push({ label: rules.sintaRank > 1 ? `Jurnal SINTA 1–${rules.sintaRank}` : 'Jurnal SINTA 1', value: sinta, target: `/${rules.minSinta}`, progress: sinta / rules.minSinta, isMet: missing <= 0, text: missing > 0 ? `Kurang ${missing} artikel lagi.` : 'Sudah terpenuhi.' });
  }

  const notes = articles.flatMap((a, i) => {
    const reasons = [
      isRetracted(a) && { kind: 'danger', text: 'Sudah ditarik, tidak dihitung' },
      articles.slice(0, i).some((other) => isSameArticle(other, a)) && { kind: 'warning', text: 'Tersimpan dua kali, dihitung satu' },
      !a.year && { kind: 'warning', text: 'Tahun tidak diketahui' },
      rules.years > 0 && a.year && a.year < since && { kind: 'neutral', text: `Terbit ${a.year}` },
      a.sinta?.expired && { kind: 'neutral', text: `SINTA tercatat sampai ${a.sinta.until}` },
    ].filter(Boolean);
    return reasons.length ? [{ article: a, reasons }] : [];
  });
  return { results, notes };
}

const missingData = (a) =>
  [!a.authors?.length && 'penulis', !a.year && 'tahun', !a.journal && 'nama jurnal', !a.volume && 'volume', !a.pages && 'halaman'].filter(Boolean);

const readLocal = () => {
  try {
    return JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {};
  } catch {
    return {};
  }
};

/** `ui` berisi pembantu tampilan dari app.js: escapeHtml, icon, showToast, openDetail, dan lainnya. */
export function createWorkspace(root, ui) {
  const { escapeHtml, icon, showToast } = ui;
  const state = { folder: '', tab: 'table' };
  const pending = new Map(); // isian yang belum disimpan: "id\nkolom" → { value, timer }
  let isQuiet = false;

  /** Menyimpan tanpa menggambar ulang, supaya kolom yang sedang diisi dan tombol yang sedang ditekan tidak hilang. */
  function quietly(save) {
    isQuiet = true;
    try {
      save();
    } finally {
      isQuiet = false;
    }
  }

  const isFolder = () => library.folders.some((f) => f.id === state.folder);
  const folderName = () => library.folders.find((f) => f.id === state.folder)?.name || '';
  const inFolder = (id) => library.saved.filter((a) => !id || (id === 'none' ? !library.folders.some((f) => f.id === a.folderId) : a.folderId === id));
  const articles = () => inFolder(state.folder);
  /** Artikel yang tersimpan dua kali cukup tampil sekali; yang dipakai yang sudah ada isinya. */
  function uniqueArticles() {
    const items = articles();
    const weight = (a) => Object.values(a.review || {}).join('').length + (a.note || '').length;
    return items.filter((a, i) => !items.some((o, j) => j !== i && isSameArticle(o, a) && (weight(o) > weight(a) || (weight(o) === weight(a) && j < i))));
  }

  function settings() {
    const stored = (isFolder() ? library.folders.find((f) => f.id === state.folder).workspace : readLocal()) || {};
    return { ...DEFAULTS, ...stored, rules: { ...DEFAULTS.rules, ...stored.rules } };
  }

  function saveSettings(changes) {
    const next = { ...settings(), ...changes };
    if (isFolder()) return updateFolder(state.folder, { workspace: next });
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
    } catch {
      showToast('Penyimpanan browser penuh. Pengaturan ini belum tersimpan.');
    }
    render();
  }

  // ---------- Penelitian terdahulu ----------

  const chosenColumns = () => COLUMNS.filter((c) => settings().columns.includes(c.key));
  const valueOf = (a, key) => pending.get(`${a.id}\n${key}`)?.value ?? a.review?.[key] ?? '';
  const byYear = () => uniqueArticles().sort((a, b) => (b.year || 0) - (a.year || 0) || a.title.localeCompare(b.title, 'id'));
  /** Nama dan tahun untuk kolom pertama, dengan pembeda yang sama seperti di daftar pustaka. */
  const researchers = (items) => new Map(bibliography(items, 'apa').map((e) => [e.article, e.narrative]));

  function progressText() {
    const columns = chosenColumns();
    const items = uniqueArticles();
    const done = items.filter((a) => columns.every((c) => valueOf(a, c.key).trim())).length;
    return `${done} dari ${items.length} artikel sudah lengkap`;
  }

  function tableHtml() {
    const items = byYear();
    const columns = chosenColumns();
    const names = researchers(items);
    return `
      <div class="review-tools">
        <div class="folder-bar" role="group" aria-label="Kolom yang ditampilkan">
          ${COLUMNS.map((c) => `<button type="button" class="folder-chip${columns.includes(c) ? ' active' : ''}" data-column="${c.key}" aria-pressed="${columns.includes(c)}">${c.label}</button>`).join('')}
        </div>
        <div class="cite-actions">
          <button type="button" class="btn btn-tonal" data-do="copy-table">Salin tabel</button>
          <button type="button" class="btn btn-primary" data-do="word-table">Unduh Word ${icon('download', 'icon-sm')}</button>
        </div>
      </div>
      <p class="f-hint"><strong data-progress>${progressText()}</strong>. Pilih kolom sesuai pedoman kampus. Isian tersimpan otomatis.</p>
      <div class="review-wrap">
        <table class="review-table">
          <thead><tr><th>No</th><th>Peneliti</th><th>Judul</th>${columns.map((c) => `<th>${c.label}</th>`).join('')}</tr></thead>
          <tbody>
            ${items
              .map(
                (a, i) => `<tr>
                  <td class="review-no">${i + 1}</td>
                  <td class="review-people">${escapeHtml(names.get(a))}</td>
                  <td class="review-title">
                    <button type="button" class="lookup-title" data-open="${escapeHtml(a.id)}">${escapeHtml(a.title)}</button>
                    <span class="f-hint">${escapeHtml(a.journal || 'Nama jurnal tidak ada')}</span>
                    <span class="lookup-badges">${ui.retractionBadge(ui.retractionOf(a))}${ui.sintaBadge(a.sinta)}</span>
                    ${a.abstract ? `<details class="review-abstract"><summary>Abstrak</summary><p>${escapeHtml(a.abstract)}</p></details>` : ''}
                  </td>
                  ${columns
                    .map(
                      (c) => `<td><label class="review-cell"><span>${c.label}</span><textarea class="text-input lib-note" rows="3" maxlength="${MAX_CELL_CHARS}" data-cell="${escapeHtml(a.id)}" data-key="${c.key}" placeholder="${c.hint}" aria-label="${c.label}: ${escapeHtml(a.title)}">${escapeHtml(valueOf(a, c.key))}</textarea></label></td>`
                    )
                    .join('')}
                </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>`;
  }

  function tableData() {
    const items = byYear();
    const names = researchers(items);
    const columns = chosenColumns();
    return {
      columns: [{ label: 'No', width: 5, align: 'center' }, { label: 'Peneliti (Tahun)', width: 16 }, { label: 'Judul dan Jurnal', width: 26 }, ...columns],
      rows: items.map((a, i) => [
        String(i + 1),
        names.get(a),
        [{ text: `${a.title}${/[.?!]$/.test(a.title) ? '' : '.'} ` }, { text: a.journal || '', italic: true }, { text: a.sinta ? ` (SINTA ${a.sinta.rank})` : '' }],
        ...columns.map((c) => valueOf(a, c.key)),
      ]),
    };
  }

  // ---------- Syarat kampus ----------

  function rulesHtml() {
    const { rules } = settings();
    const number = (key, label, max) => `<label class="account-field"><span>${label}</span><input type="number" class="text-input" name="${key}" min="0" max="${max}" step="1" inputmode="numeric" value="${rules[key] || ''}" placeholder="Tidak dicek" /></label>`;
    return `
      <form class="rule-form" data-rules>
        ${number('minCount', 'Minimal artikel', 500)}
        ${number('years', 'Terbit berapa tahun terakhir', 50)}
        ${number('recentShare', 'Minimal artikel terbaru (%)', 100)}
        ${number('minSinta', 'Minimal artikel jurnal SINTA', 500)}
        <label class="account-field"><span>Peringkat SINTA terendah</span><select class="text-input" name="sintaRank">${[1, 2, 3, 4, 5, 6].map((n) => `<option value="${n}"${n === rules.sintaRank ? ' selected' : ''}>SINTA ${n}</option>`).join('')}</select></label>
      </form>
      <p class="f-hint">Angka awalnya hanya contoh. Tiap kampus punya aturan sendiri, jadi sesuaikan dengan pedoman Anda. Kosongkan yang tidak diminta.</p>
      <div class="rule-results" data-rule-results>${ruleResultsHtml()}</div>`;
  }

  function ruleResultsHtml() {
    const { results, notes } = checkRules(articles(), settings().rules, { isRetracted: (a) => ui.retractionOf(a)?.status === 'retracted' });
    return `
      ${
        results.length
          ? `<div class="rule-grid">${results
              .map(
                (r) => `<div class="verify-box">
                  <div class="verify-score">
                    <span>${r.label}</span><strong>${r.value}<small>${r.target}</small></strong>
                    <div class="verify-score-bar${r.isMet ? '' : ' q-bar-caution'}"><i style="width:${Math.min(100, Math.round(r.progress * 100))}%"></i></div>
                  </div>
                  <ul class="verify-list"><li class="${r.isMet ? 'ok' : 'warn'}">${icon(r.isMet ? 'status-ok' : 'status-warning')}<span>${r.text}</span></li></ul>
                </div>`
              )
              .join('')}</div>`
          : '<div class="loading-box">Isi minimal satu syarat di atas.</div>'
      }
      ${
        notes.length
          ? `<h3 class="panel-title">Perlu dilihat (${notes.length})</h3>
             <div class="saved-list">${notes
               .map(
                 ({ article, reasons }) => `<div class="saved-item">
                   <button type="button" class="lookup-title" data-open="${escapeHtml(article.id)}">${escapeHtml(article.title)}</button>
                   <span class="lookup-badges">${reasons.map((r) => `<span class="badge badge-${r.kind}">${escapeHtml(r.text)}</span>`).join('')}</span>
                 </div>`
               )
               .join('')}</div>`
          : ''
      }`;
  }

  // ---------- Daftar pustaka ----------

  /** Yang lama disimpan didahulukan, karena IEEE memakai urutan ini sebagai nomor. */
  const entries = () => bibliography(uniqueArticles().reverse(), settings().style);
  const richHtml = (rich) => toRuns(rich).map((r) => (r.italic ? `<i>${escapeHtml(r.text)}</i>` : escapeHtml(r.text))).join('');

  function referencesHtml() {
    const { style } = settings();
    return `
      <div class="review-tools">
        <div class="cite-tabs cite-tabs-pills" role="group" aria-label="Gaya pengutipan">
          ${TEXT_STYLES.map((s) => `<button type="button" class="cite-tab${s.key === style ? ' active' : ''}" data-style="${s.key}" aria-pressed="${s.key === style}">${s.label}</button>`).join('')}
        </div>
        <div class="cite-actions">
          <button type="button" class="btn btn-tonal" data-do="ris">RIS untuk Mendeley/Zotero</button>
          <button type="button" class="btn btn-tonal" data-do="copy-references">Salin semua</button>
          <button type="button" class="btn btn-primary" data-do="word-references">Unduh Word ${icon('download', 'icon-sm')}</button>
        </div>
      </div>
      <p class="f-hint">${style === 'ieee' ? 'Nomornya mengikuti urutan artikel disimpan. Sesuaikan dengan urutan kemunculannya di naskah Anda.' : 'Sudah urut abjad.'} Tekan kutipan di bawah tiap rujukan untuk menyalinnya ke naskah.</p>
      <ol class="ref-list">
        ${entries()
          .map((e) => {
            const missing = missingData(e.article);
            return `<li class="ref-item">
              <p class="ref-text">${richHtml(e.rich)}</p>
              <div class="folder-bar">
                <button type="button" class="folder-chip" data-copy="${escapeHtml(e.paren)}" title="Salin untuk akhir kalimat">${escapeHtml(e.paren)}</button>
                ${e.narrative === e.paren ? '' : `<button type="button" class="folder-chip" data-copy="${escapeHtml(e.narrative)}" title="Salin untuk awal kalimat">${escapeHtml(e.narrative)}</button>`}
                ${ui.retractionBadge(ui.retractionOf(e.article))}
                ${missing.length ? `<span class="badge badge-warning">Data kosong: ${missing.join(', ')}</span>` : ''}
              </div>
            </li>`;
          })
          .join('')}
      </ol>`;
  }

  // ---------- Salin dan unduh ----------

  const stamp = () => new Date().toISOString().slice(0, 10);
  const fileName = (what, ext) => `${what}${folderName() ? `-${folderName().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')}` : ''}-${stamp()}.${ext}`;

  /** Menyalin dengan format, supaya tabel dan huruf miringnya utuh saat ditempel di Word. */
  async function copyRich(html, text, message) {
    let ok = false;
    try {
      const blob = (value, type) => new Blob([value], { type });
      await navigator.clipboard.write([new ClipboardItem({ 'text/html': blob(html, 'text/html'), 'text/plain': blob(text, 'text/plain') })]);
      ok = true;
    } catch {
      const onCopy = (e) => {
        e.clipboardData.setData('text/html', html);
        e.clipboardData.setData('text/plain', text);
        e.preventDefault();
        ok = true;
      };
      document.addEventListener('copy', onCopy, { once: true });
      document.execCommand('copy');
      document.removeEventListener('copy', onCopy);
    }
    showToast(ok ? message : 'Gagal menyalin. Coba Unduh Word.');
  }

  const SERIF = "font-family:'Times New Roman',serif";
  const cellText = (content) => (Array.isArray(content) ? content : [{ text: content }]).map((r) => r.text).join('');

  const ACTIONS = {
    'copy-table'() {
      const { columns, rows } = tableData();
      const html = (content) => (Array.isArray(content) ? content : [{ text: content }]).map((r) => (r.italic ? `<i>${escapeHtml(r.text)}</i>` : escapeHtml(r.text))).join('').replace(/\n/g, '<br>');
      return copyRich(
        `<table border="1" cellspacing="0" cellpadding="4" style="${SERIF};border-collapse:collapse"><tr>${columns.map((c) => `<th>${c.label}</th>`).join('')}</tr>${rows.map((row) => `<tr>${row.map((cell) => `<td valign="top">${html(cell)}</td>`).join('')}</tr>`).join('')}</table>`,
        [columns.map((c) => c.label), ...rows.map((row) => row.map((cell) => cellText(cell).replace(/\s+/g, ' ')))].map((row) => row.join('\t')).join('\n'),
        'Tabel disalin. Tempel di Word atau Excel.'
      );
    },
    'word-table'() {
      ui.download(createDocx({ isLandscape: true, blocks: [{ heading: 'Penelitian Terdahulu' }, { table: tableData() }] }), fileName('penelitian-terdahulu', 'docx'));
      showToast('Tabel diunduh sebagai Word.');
    },
    'copy-references'() {
      const list = entries();
      const indent = settings().style === 'ieee' ? SERIF : `${SERIF};margin-left:1.27cm;text-indent:-1.27cm`;
      return copyRich(list.map((e) => `<p style="${indent}">${richHtml(e.rich)}</p>`).join(''), list.map((e) => toPlain(e.rich)).join('\n\n'), `${list.length} rujukan disalin.`);
    },
    'word-references'() {
      ui.download(createDocx({ blocks: [{ heading: 'Daftar Pustaka' }, ...entries().map((e) => ({ text: toRuns(e.rich), hanging: true }))] }), fileName('daftar-pustaka', 'docx'));
      showToast('Daftar pustaka diunduh sebagai Word.');
    },
    ris: () => ui.exportItems(entries().map((e) => e.article), 'ris'),
    search: () => ui.goSearch(),
  };

  // ---------- Isian ----------

  function saveCell(key) {
    const entry = pending.get(key);
    if (!entry) return;
    clearTimeout(entry.timer);
    const [id, column] = key.split('\n');
    const item = library.find(id);
    pending.delete(key);
    if (item) quietly(() => updateSaved(id, { review: { ...item.review, [column]: entry.value.trim() } }));
  }

  const cellKey = (node) => `${node.dataset.cell}\n${node.dataset.key}`;

  root.addEventListener('input', (e) => {
    if (e.target.matches('[data-cell]')) {
      const key = cellKey(e.target);
      clearTimeout(pending.get(key)?.timer);
      pending.set(key, { value: e.target.value, timer: setTimeout(saveCell, SAVE_DELAY_MS, key) });
      root.querySelector('[data-progress]').textContent = progressText();
    }
    const form = e.target.closest('[data-rules]');
    if (form) {
      const limit = (input) => Math.min(Number(input.max), Math.max(0, Math.floor(Number(input.value) || 0)));
      const rules = Object.fromEntries([...form.elements].map((f) => [f.name, f.type === 'number' ? limit(f) : Number(f.value)]));
      quietly(() => saveSettings({ rules }));
      root.querySelector('[data-rule-results]').innerHTML = ruleResultsHtml();
    }
  });
  root.addEventListener('change', (e) => {
    if (e.target.matches('[data-cell]')) saveCell(cellKey(e.target));
  });
  root.addEventListener('submit', (e) => e.preventDefault());
  window.addEventListener('pagehide', () => [...pending.keys()].forEach(saveCell));

  root.addEventListener('click', (e) => {
    const button = e.target.closest('button');
    if (!button) return;
    const { folder, tab, column, style, open, copy, do: action } = button.dataset;
    if (folder !== undefined) state.folder = folder;
    if (tab) state.tab = tab;
    if (folder !== undefined || tab) return render({ isForced: true });
    if (column) {
      const chosen = settings().columns;
      return saveSettings({ columns: chosen.includes(column) ? chosen.filter((c) => c !== column) : [...chosen, column] });
    }
    if (style) return saveSettings({ style });
    if (open) return ui.openDetail(library.find(open));
    if (copy) return ui.copyText(copy, `${copy} disalin.`);
    if (action) ACTIONS[action]();
  });

  function render({ isForced = false } = {}) {
    if (root.hidden || isQuiet) return;
    // Isian yang sedang diketik tidak boleh digambar ulang.
    if (!isForced && root.contains(document.activeElement) && document.activeElement.matches('textarea, input, select')) return;
    if (state.folder && state.folder !== 'none' && !isFolder()) state.folder = '';
    const chip = (id, label) => `<button type="button" class="folder-chip${state.folder === id ? ' active' : ''}" data-folder="${escapeHtml(id)}" aria-pressed="${state.folder === id}">${escapeHtml(label)} <span>${inFolder(id).length}</span></button>`;
    // Menggambar ulang tidak boleh memindahkan fokus keyboard atau menggulung tabel kembali ke kiri.
    const focused = root.contains(document.activeElement) ? Object.entries(document.activeElement.dataset)[0] : null;
    const scrollLeft = root.querySelector('.review-wrap')?.scrollLeft || 0;
    root.innerHTML = `
      <div class="panel-head">
        <div>
          <h2 class="panel-title">Bahan tinjauan pustaka</h2>
          <p class="panel-sub">Semua di sini berasal dari artikel yang Anda simpan.</p>
        </div>
      </div>
      ${
        library.saved.length
          ? `<div class="folder-bar" role="group" aria-label="Folder">${chip('', 'Semua')}${library.folders.map((f) => chip(f.id, f.name)).join('')}${library.folders.length ? chip('none', 'Tanpa folder') : ''}</div>
             <div class="time-pills" role="group" aria-label="Bagian Ruang Skripsi">${TABS.map((t) => `<button type="button" class="time-pill${state.tab === t.key ? ' active' : ''}" data-tab="${t.key}" aria-pressed="${state.tab === t.key}">${t.label}</button>`).join('')}</div>
             ${articles().length ? { table: tableHtml, rules: rulesHtml, references: referencesHtml }[state.tab]() : '<div class="loading-box">Folder ini masih kosong. Pindahkan artikel ke sini lewat menu Tersimpan.</div>'}`
          : `<div class="loading-box">
               <p>Belum ada artikel tersimpan. Cari artikel, lalu tekan ikon simpan di kartunya.</p>
               <button type="button" class="btn btn-primary" data-do="search">Cari artikel</button>
             </div>`
      }`;
    if (focused) root.querySelector(`[data-${focused[0]}="${CSS.escape(focused[1])}"]`)?.focus({ preventScroll: true });
    const wrap = root.querySelector('.review-wrap');
    if (wrap) wrap.scrollLeft = scrollLeft;
  }

  return {
    render,
    show(folder) {
      if (folder !== undefined) state.folder = folder;
      render({ isForced: true });
    },
  };
}
