import {
  account, addFolder, addHistory, changePassword, deleteAccount, deleteFolder, library, onLibrary, openGoogle, removeHistory,
  removeSaved, renameFolder, requestReset, saveArticle, signIn, signInMethods, signOut, startAccount, syncNow, unsyncedCount, updateSaved,
} from '/library.js';
import { buyTokens, confirmTopup, onWallet, refreshWallet, setBalance, wallet } from '/wallet.js';

(() => {
  'use strict';

  const COMPARE_KEY = 'jurnalscope_compare_v2';
  const THEME_KEY = 'jurnalscope_theme_v1';
  const BILINGUAL_KEY = 'jurnallens_bilingual_v1';
  const CURRENT_YEAR = new Date().getFullYear();

  /** Ikon Solar dari public/icons.svg. Daftarnya ada di scripts/icons.js. */
  const icon = (name, extra = '') => `<svg class="icon${extra && ` ${extra}`}" aria-hidden="true"><use href="/icons.svg#${name}"></use></svg>`;

  const PALETTE = ['#0e7490', '#2563eb', '#0f8fa8', '#1d4ed8', '#0d9488', '#1e78c8', '#155e75', '#1e3a5f'];

  const PROVIDERS = [
    { id: 'verified', label: 'Terverifikasi', hint: 'DOAJ, PubMed, Garuda, OpenAlex, ERIC, PLOS, dan J-STAGE sekaligus. Hanya jurnal dari indeks terkurasi atau dengan skor 60 ke atas.' },
    { id: 'all', label: 'Semua', hint: 'Semua sumber termasuk Crossref, tanpa menyaring mutu jurnal.' },
    { id: 'openalex', label: 'OpenAlex', hint: 'Indeks terbesar, lintas bidang.' },
    { id: 'doaj', label: 'DOAJ', hint: 'Jurnal Open Access yang lolos seleksi DOAJ.' },
    { id: 'pubmed', label: 'PubMed', hint: 'Kedokteran dan kesehatan. Label MEDLINE berarti jurnalnya lolos seleksi. Pakai kata kunci bahasa Inggris.' },
    { id: 'garuda', label: 'Garuda', hint: 'Jurnal Indonesia yang terdaftar di Kemdiktisaintek. Mutunya beragam, jadi perhatikan skornya.' },
    { id: 'eric', label: 'ERIC', hint: 'Pendidikan, hanya artikel yang sudah peer review. Pakai kata kunci bahasa Inggris.' },
    { id: 'plos', label: 'PLOS', hint: 'Jurnal PLOS, semuanya Open Access. Pakai kata kunci bahasa Inggris.' },
    { id: 'jstage', label: 'J-STAGE', hint: 'Jurnal ilmiah Jepang, dicari dari judul. Powered by J-STAGE.' },
    { id: 'crossref', label: 'Crossref', hint: 'Semua penerbit yang punya DOI, tanpa seleksi mutu.' },
    { id: 'ojs', label: 'URL OJS', hint: 'Ambil langsung dari situs jurnal OJS.' },
  ];
  const DEFAULT_PROVIDER = 'verified';
  const PROVIDER_LABELS = Object.fromEntries(PROVIDERS.map((p) => [p.id, p.label]));

  const state = {
    catalog: { topJournals: [], fieldsOfStudy: [], popularPresets: [] },
    nav: 'dashboard',
    provider: DEFAULT_PROVIDER,
    selectedJournals: [],
    activeField: null,
    tierFilter: null,
    upToDateMinYear: CURRENT_YEAR - 4,
    hideOutdated: false,
    hideLowQuality: false,
    hasSearched: false, // sebelum pencarian pertama, Dashboard menampilkan pilihan bidang dan jurnal
    results: [],
    filtered: [],
    compared: [], // artikel yang dibandingkan, terpisah dari Tersimpan
    activeArticle: null,
    detailStack: [], // artikel sebelumnya saat menelusuri paper serupa atau referensi
    savedFolder: '', // '' semua, 'none' tanpa folder, selain itu id folder
    editingFolder: null, // null, 'new', atau id folder yang sedang diganti namanya
    retractions: new Map(), // status terbaru artikel tersimpan
    citeArticle: null,
    citeFormat: 'apa',
    eventSource: null,
    totalAvailable: null,
    currentKeyword: '',
    translation: null,
  };

  const el = (id) => document.getElementById(id);

  el('sourcePills').innerHTML = PROVIDERS.map((p) => `<button type="button" class="source-pill" data-provider="${p.id}" title="${escapeHtml(p.hint)}">${p.label}</button>`).join('');
  el('drawerProviderGrid').innerHTML = PROVIDERS.map((p) => `<label class="f-pill-radio"><input type="radio" name="drawerProvider" value="${p.id}" /><span>${p.label}</span></label>`).join('');

  el('sintaGrid').innerHTML = [1, 2, 3, 4, 5, 6].map((n) => `<label class="f-pill-radio"><input type="checkbox" name="sinta" value="${n}" aria-label="SINTA ${n}" /><span>${n}</span></label>`).join('');

  const refs = {
    sourcePillsRow: el('sourcePills'),
    providerHint: el('providerHint'),
    sidebar: el('sidebar'),
    mobileMenuBtn: el('mobileMenuBtn'),
    navItems: document.querySelectorAll('.nav-item'),
    navSavedCount: el('navSavedCount'),
    pageTitle: el('pageTitle'),
    pageDate: el('pageDate'),
    topSearchForm: el('topSearchForm'),
    keywordInput: el('keywordInput'),
    searchBtn: el('searchBtn'),
    stopBtn: el('stopBtn'),
    themeBtns: document.querySelectorAll('.theme-btn'),
    openFilterBtn: el('openFilterBtn'),
    openFilterDrawerBtn2: el('openFilterDrawerBtn2'),
    sidebarSettingsBtn: el('sidebarSettingsBtn'),
    heroFilterBtn: el('heroFilterBtn'),
    resetAllBtn: el('resetAllBtn'),
    openCompareBtn: el('openCompareBtn'),
    compareBadge: el('compareBadge'),
    progressBar: el('progressBar'),
    progressText: el('progressText'),
    progressStat: el('progressStat'),
    progressFill: el('progressFill'),
    errorBar: el('errorBar'),
    errorText: el('errorText'),
    closeErrorBtn: el('closeErrorBtn'),
    noteBar: el('noteBar'),
    noteText: el('noteText'),
    viewDashboard: el('viewDashboard'),
    kpiGrid: el('kpiGrid'),
    analyticsGrid: el('analyticsGrid'),
    resultsSection: el('resultsSection'),
    viewFields: el('viewFields'),
    viewJournals: el('viewJournals'),
    heroEyebrow: el('heroEyebrow'),
    heroHeadline: el('heroHeadline'),
    popularPills: el('popularPills'),
    kpiTotal: el('kpiTotal'),
    kpiTotalPill: el('kpiTotalPill'),
    kpiVerified: el('kpiVerified'),
    kpiFresh: el('kpiFresh'),
    kpiFreshPill: el('kpiFreshPill'),
    kpiOa: el('kpiOa'),
    yearChart: el('yearChart'),
    chartSubtitle: el('chartSubtitle'),
    timePills: document.querySelectorAll('.time-pill'),
    distAvgScore: el('distAvgScore'),
    distVerifiedLabel: el('distVerifiedLabel'),
    distMeta: el('distMeta'),
    distVerifyLink: el('distVerifyLink'),
    qualityBars: el('qualityBars'),
    resultsHeading: el('resultsHeading'),
    resultsSubtitle: el('resultsSubtitle'),
    sortSelect: el('sortSelect'),
    exportBtn: el('exportBtn'),
    exportMenu: el('exportMenu'),
    sourcePills: document.querySelectorAll('.source-pill'),
    toggleHideOutdatedBtn: el('toggleHideOutdatedBtn'),
    toggleHideLowBtn: el('toggleHideLowBtn'),
    outdatedCountBadge: el('outdatedCountBadge'),
    lowQualityCountBadge: el('lowQualityCountBadge'),
    quickFilterInput: el('quickFilterInput'),
    activeChipsRow: el('activeChipsRow'),
    cardsContainer: el('cardsContainer'),
    fieldsGrid: el('fieldsGrid'),
    topJournalsGrid: el('topJournalsGrid'),
    backdrop: el('backdrop'),
    filterDrawer: el('filterDrawer'),
    closeFilterBtn: el('closeFilterBtn'),
    drawerProviders: document.querySelectorAll('input[name="drawerProvider"]'),
    journalFilterGroup: el('journalFilterGroup'),
    ojsFilterGroup: el('ojsFilterGroup'),
    selectedJournalsList: el('selectedJournalsList'),
    journalInput: el('journalInput'),
    journalSpinner: el('journalSpinner'),
    journalChevronBtn: el('journalChevronBtn'),
    journalDropdown: el('journalDropdown'),
    ojsUrlInput: el('ojsUrlInput'),
    yearMinSlider: el('yearMinSlider'),
    yearMaxSlider: el('yearMaxSlider'),
    yearRangeFill: el('yearRangeFill'),
    yearFromInput: el('yearFromInput'),
    yearToInput: el('yearToInput'),
    openAccessCheck: el('openAccessCheck'),
    hasDoiCheck: el('hasDoiCheck'),
    hasAbstractCheck: el('hasAbstractCheck'),
    hasPdfCheck: el('hasPdfCheck'),
    limitSelect: el('limitSelect'),
    applyFilterBtn: el('applyFilterBtn'),
    detailDrawer: el('detailDrawer'),
    closeDetailBtn: el('closeDetailBtn'),
    drawerBadges: el('drawerBadges'),
    drawerJournal: el('drawerJournal'),
    drawerTitle: el('drawerTitle'),
    drawerAuthors: el('drawerAuthors'),
    drawerMeta: el('drawerMeta'),
    drawerActions: el('drawerActions'),
    drawerVerifyBox: el('drawerVerifyBox'),
    inspectJournalBtn: el('inspectJournalBtn'),
    drawerReasons: el('drawerReasons'),
    drawerAbstract: el('drawerAbstract'),
    drawerKeywordsWrap: el('drawerKeywordsWrap'),
    drawerKeywords: el('drawerKeywords'),
    citeTabs: document.querySelectorAll('.cite-tab'),
    citationBox: el('citationBox'),
    copyCiteBtn: el('copyCiteBtn'),
    downloadCiteBtnDrawer: el('downloadCiteBtnDrawer'),
    previewModal: el('previewModal'),
    previewTitle: el('previewTitle'),
    previewSub: el('previewSub'),
    previewToolbar: el('previewToolbar'),
    previewPage: el('previewPage'),
    previewZoom: el('previewZoom'),
    zoomOutBtn: el('zoomOutBtn'),
    zoomInBtn: el('zoomInBtn'),
    previewDownload: el('previewDownload'),
    previewBody: el('previewBody'),
    previewCiteBtn: el('previewCiteBtn'),
    previewDetailBtn: el('previewDetailBtn'),
    previewOpenLink: el('previewOpenLink'),
    closePreviewBtn: el('closePreviewBtn'),
    citeModal: el('citeModal'),
    closeCiteBtn: el('closeCiteBtn'),
    citeArticle: el('citeArticle'),
    citeModalBox: el('citeModalBox'),
    copyModalCiteBtn: el('copyModalCiteBtn'),
    downloadCiteBtn: el('downloadCiteBtn'),
    drawerThumb: el('drawerThumb'),
    savedDrawer: el('savedDrawer'),
    closeSavedBtn: el('closeSavedBtn'),
    savedList: el('savedList'),
    savedFooter: el('savedFooter'),
    exportSavedCsvBtn: el('exportSavedCsvBtn'),
    clearSavedBtn: el('clearSavedBtn'),
    compareModal: el('compareModal'),
    closeCompareBtn: el('closeCompareBtn'),
    compareBody: el('compareBody'),
    verifyModal: el('verifyModal'),
    closeVerifyBtn: el('closeVerifyBtn'),
    verifyForm: el('verifyForm'),
    verifyQueryInput: el('verifyQueryInput'),
    verifySubmitBtn: el('verifySubmitBtn'),
    verifyResult: el('verifyResult'),
    toast: el('toast'),
    translationBar: el('translationBar'),
    translationText: el('translationText'),
    translationOffBtn: el('translationOffBtn'),
    bilingualCheck: el('bilingualCheck'),
    sintaChecks: document.querySelectorAll('input[name="sinta"]'),
    accountBtn: el('accountBtn'),
    accountBtnLabel: el('accountBtnLabel'),
    accountBtnInfo: el('accountBtnInfo'),
    savedInvite: el('savedInvite'),
    accountDot: el('accountDot'),
    accountModal: el('accountModal'),
    accountHeading: el('accountHeading'),
    accountBody: el('accountBody'),
    closeAccountBtn: el('closeAccountBtn'),
    historyDrawer: el('historyDrawer'),
    historyList: el('historyList'),
    closeHistoryBtn: el('closeHistoryBtn'),
    clearHistoryBtn: el('clearHistoryBtn'),
    savedFolders: el('savedFolders'),
    folderForm: el('folderForm'),
    folderNameInput: el('folderNameInput'),
    folderCancelBtn: el('folderCancelBtn'),
    detailBackBtn: el('detailBackBtn'),
    drawerRetraction: el('drawerRetraction'),
    drawerLibrary: el('drawerLibrary'),
    summaryBox: el('summaryBox'),
    summaryRedoBtn: el('summaryRedoBtn'),
    similarDetails: el('similarDetails'),
    referencesDetails: el('referencesDetails'),
    previewRetraction: el('previewRetraction'),
    citeRetraction: el('citeRetraction'),
  };

  let toastTimer = null;
  function showToast(msg) {
    refs.toast.textContent = msg;
    refs.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (refs.toast.hidden = true), 2500);
  }

  function escapeHtml(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeHref(url) {
    if (!url) return '';
    try {
      const p = new URL(url);
      return p.protocol === 'http:' || p.protocol === 'https:' ? p.toString() : '';
    } catch {
      return '';
    }
  }

  function qualityIcon(tier) {
    if (tier === 'excellent' || tier === 'good') return 'status-ok';
    if (tier === 'caution') return 'status-warning';
    if (tier === 'low') return 'status-bad';
    return 'status-unknown';
  }

  // Tingkat mutu selalu memakai warna status yang sama: badge, batang skor, dan grafik (lihat DESIGN.md)
  const TIER_BADGE = { excellent: 'badge-success', good: 'badge-info', caution: 'badge-warning', low: 'badge-danger' };

  function qualityBadge(v, clickable = true) {
    if (!v) return '';
    const tier = v.tier || 'unknown';
    const label = v.label || 'Belum Ada Skor';
    const score = typeof v.score === 'number' ? ` · ${v.score}` : '';
    return `<span class="badge ${TIER_BADGE[tier] || 'badge-neutral'}" ${clickable ? `data-verify-q="${escapeHtml(v.issn || v.name || '')}"` : ''}>${icon(qualityIcon(tier), 'icon-sm')} ${escapeHtml(label)}${score}</span>`;
  }

  function sintaBadge(sinta) {
    if (!sinta) return '';
    const status = sinta.expired ? `Di SK terakhir yang kami punya, masa berlakunya sampai ${sinta.until}` : `Berlaku sampai ${sinta.until}`;
    return `<span class="badge ${sinta.expired ? 'badge-expired' : 'badge-aqua'}" title="${status}">SINTA ${sinta.rank}</span>`;
  }

  // Hitungan jurnal yang peringkat SINTA-nya setara nilai 60 ke atas dan masih berlaku.
  const isTrustedSinta = (sinta) => Boolean(sinta) && !sinta.expired && sinta.rank <= 3;

  const formatDate = (iso) => new Date(iso).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });

  const RETRACTION = {
    retracted: { label: 'Ditarik', title: 'Artikel ini sudah ditarik', advice: 'Jangan dipakai sebagai rujukan, kecuali untuk membahas penarikannya.' },
    concern: { label: 'Diragukan', title: 'Editor menyatakan keraguan atas artikel ini', advice: 'Periksa pemberitahuannya sebelum mengutip.' },
    corrected: { label: 'Ada koreksi', title: 'Artikel ini punya koreksi resmi', advice: 'Pastikan Anda memakai versi yang sudah dikoreksi.' },
  };

  const retractionOf = (a) => state.retractions.get(a.id) || a.retraction || null;

  /** Koreksi biasa cukup disebut di detail; label di kartu hanya untuk yang mengubah boleh-tidaknya dikutip. */
  function retractionBadge(retraction, { withCorrections = false } = {}) {
    const info = RETRACTION[retraction?.status];
    if (!info || (retraction.status === 'corrected' && !withCorrections)) return '';
    return `<span class="badge ${retraction.status === 'retracted' ? 'badge-danger-solid' : 'badge-warning'}" title="${info.title}">${info.label}</span>`;
  }

  function retractionBox(retraction) {
    const info = RETRACTION[retraction?.status];
    if (!info) return '';
    const notice = retraction.notice ? ` <a href="https://doi.org/${encodeURI(retraction.notice)}" target="_blank" rel="noopener">Baca pemberitahuannya ${icon('external', 'icon-sm')}</a>` : '';
    return `<div class="retraction-box is-${retraction.status}" role="note">
      <strong>${info.title}${retraction.date ? ` pada ${formatDate(retraction.date)}` : ''}.</strong>
      <span>${info.advice}${notice}</span>
      ${retraction.reason ? `<span class="retraction-reason">Alasan tercatat: ${escapeHtml(retraction.reason)}</span>` : ''}
    </div>`;
  }

  function journalColor(name) {
    const k = state.catalog.topJournals.find((j) => j.name.toLowerCase() === String(name || '').toLowerCase());
    if (k?.color) return k.color;
    let h = 0;
    const str = String(name || 'J');
    for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
    return PALETTE[h % PALETTE.length];
  }

  function journalInitials(name) {
    const k = state.catalog.topJournals.find((j) => j.name.toLowerCase() === String(name || '').toLowerCase());
    if (k?.initials) return k.initials;
    const words = String(name || 'J').replace(/[^a-zA-Z0-9\s]/g, '').trim().split(/\s+/).filter((w) => w && !/^(of|and|the|for|in)$/i.test(w));
    return words.length > 1 ? (words[0][0] + words[1][0]).toUpperCase() : (words[0] || 'J').slice(0, 2).toUpperCase();
  }

  // --- Sampul buatan (SVG): hanya dipakai bila tidak ada gambar asli yang ditemukan ---
  function hexToRgb(hex) {
    const h = String(hex || '#0e7490').replace('#', '');
    const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.padEnd(6, '0').slice(0, 6);
    const n = parseInt(full, 16) || 0;
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }

  function mixHex(hex, target, ratio) {
    const a = hexToRgb(hex);
    const b = hexToRgb(target);
    const m = (x, y) => Math.round(x + (y - x) * ratio);
    return `rgb(${m(a.r, b.r)}, ${m(a.g, b.g)}, ${m(a.b, b.b)})`;
  }

  function hashString(str) {
    let h = 0;
    const s = String(str || 'jurnal');
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return h;
  }

  function journalCoverSvg(name, year) {
    const base = journalColor(name);
    const initials = journalInitials(name);
    const seed = hashString(name);
    const c1 = mixHex(base, '#ffffff', 0.22);
    const c2 = mixHex(base, '#06182b', 0.48);
    const c3 = mixHex(base, '#04101e', 0.66);
    const fs = initials.length > 2 ? 30 : 40;
    const motifs = [
      `<circle cx="98" cy="22" r="34" fill="rgba(255,255,255,.13)"/><circle cx="98" cy="22" r="52" fill="none" stroke="rgba(255,255,255,.2)" stroke-width="1.4"/><circle cx="14" cy="132" r="30" fill="rgba(255,255,255,.07)"/>`,
      `<path d="M0 104 L120 38 L120 60 L0 126 Z" fill="rgba(255,255,255,.1)"/><path d="M0 128 L120 62 L120 72 L0 138 Z" fill="rgba(255,255,255,.07)"/><circle cx="100" cy="26" r="26" fill="rgba(255,255,255,.12)"/>`,
      `<path d="M-10 120 Q40 78 120 96 L120 150 L-10 150 Z" fill="rgba(255,255,255,.1)"/><path d="M-10 136 Q55 100 120 116 L120 150 L-10 150 Z" fill="rgba(255,255,255,.07)"/><circle cx="22" cy="24" r="38" fill="none" stroke="rgba(255,255,255,.16)" stroke-width="1.4"/>`,
      `<path d="M0 0 L120 0 L120 46 Z" fill="rgba(255,255,255,.1)"/><path d="M60 150 L120 60 L120 150 Z" fill="rgba(255,255,255,.08)"/><circle cx="26" cy="112" r="34" fill="none" stroke="rgba(255,255,255,.16)" stroke-width="1.4"/>`,
    ];
    const yearBadge = year
      ? `<rect x="30" y="112" width="60" height="21" rx="10.5" fill="rgba(255,255,255,.18)" stroke="rgba(255,255,255,.28)" stroke-width="1"/><text x="60" y="126.5" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="11.5" font-weight="700" fill="#ffffff" letter-spacing=".6">${escapeHtml(String(year))}</text>`
      : `<rect x="24" y="116" width="50" height="3.2" rx="1.6" fill="rgba(255,255,255,.6)"/><rect x="34" y="125" width="40" height="3.2" rx="1.6" fill="rgba(255,255,255,.32)"/>`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 150" width="120" height="150">
      <defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset=".55" stop-color="${c2}"/><stop offset="1" stop-color="${c3}"/></linearGradient></defs>
      <rect width="120" height="150" fill="url(#bg)"/>
      ${motifs[seed % motifs.length]}
      <rect x="7" y="7" width="106" height="136" rx="10" fill="none" stroke="rgba(255,255,255,.26)" stroke-width="1.2"/>
      <rect x="15" y="16" width="20" height="3.4" rx="1.7" fill="rgba(255,255,255,.72)"/>
      <rect x="15" y="23" width="12" height="3.4" rx="1.7" fill="rgba(255,255,255,.36)"/>
      <text x="60" y="86" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="${fs}" font-weight="800" fill="#ffffff" letter-spacing=".5">${escapeHtml(initials)}</text>
      ${yearBadge}
    </svg>`;
  }

  function journalCoverUri(name, year) {
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(journalCoverSvg(name, year))}`;
  }

  // --- Gambar asli jurnal/buku, dicari server lewat /api/covers ---
  const covers = new Map(); // key -> { url, kind } | null (tidak ditemukan)
  const coverQueue = new Map();
  const coverPending = new Set();
  let coverTimer = null;

  function coverKey(a) {
    const isBook = /97[89](?:-?\d){10}/.test(a.doi || '') || (!a.issn && /ebooks?\b/i.test(a.journal || ''));
    if (isBook) return `b:${a.doi || a.landingUrl || a.id}`;
    return `j:${a.issn || a.sourceId || a.journal || a.landingUrl || a.id}`;
  }

  function thumbInner(key, name, year) {
    const cover = covers.get(key);
    if (cover === undefined) return '<span class="j-thumb-loading"></span>';
    const src = cover ? cover.url : journalCoverUri(name, year);
    const label = !cover || cover.kind === 'cover' ? 'Sampul' : 'Logo';
    return `<img src="${escapeHtml(src)}" alt="${label} ${escapeHtml(name || 'jurnal')}" draggable="false" />`;
  }

  function thumbKind(key) {
    const cover = covers.get(key);
    return cover ? cover.kind : cover === null ? 'cover' : 'loading';
  }

  function thumbHtml(a, extraClass = '') {
    const key = coverKey(a);
    if (!covers.has(key) && !coverPending.has(key)) {
      coverQueue.set(key, {
        key,
        journal: a.journal || '',
        issn: a.issn || '',
        doi: a.doi || '',
        sourceId: a.sourceId || a.verification?.id || '',
        home: a.verification?.homepageUrl || '',
        landing: a.landingUrl || '',
        volume: a.volume || '',
        issue: a.issue || '',
      });
      clearTimeout(coverTimer);
      coverTimer = setTimeout(loadCovers, 80);
    }
    const name = a.journal || '';
    return `<span class="j-thumb${extraClass ? ` ${extraClass}` : ''}" data-cover="${escapeHtml(key)}" data-kind="${thumbKind(key)}" data-name="${escapeHtml(name)}" data-year="${escapeHtml(a.year || '')}">${thumbInner(key, name, a.year)}</span>`;
  }

  function setCover(key, cover) {
    covers.set(key, cover);
    coverPending.delete(key);
    document.querySelectorAll('.j-thumb[data-cover]').forEach((node) => {
      if (node.dataset.cover !== key) return;
      node.dataset.kind = thumbKind(key);
      node.innerHTML = thumbInner(key, node.dataset.name, node.dataset.year);
    });
  }

  /** Membaca jawaban server yang dikirim bertahap, satu JSON per baris. */
  async function* readLines(res) {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) if (line) yield JSON.parse(line);
    }
  }

  async function loadCovers() {
    const items = [...coverQueue.values()];
    coverQueue.clear();
    if (!items.length) return;
    items.forEach((i) => coverPending.add(i.key));
    try {
      const res = await fetch('/api/covers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      for await (const found of readLines(res)) setCover(found.key, found.url ? { url: found.url, kind: found.kind } : null);
    } catch {
      /* koneksi putus: sisanya memakai sampul buatan di bawah */
    }
    items.forEach((i) => coverPending.has(i.key) && setCover(i.key, null));
  }

  const COMMON_WORDS = new Set(['dan', 'dari', 'yang', 'pada', 'untuk', 'dengan', 'dalam', 'the', 'and', 'for', 'with', 'from']);

  function highlight(text, kw) {
    const safe = escapeHtml(text || '');
    const tokens = [...new Set(String(kw || '').toLowerCase().split(/\s+/))].filter((t) => t.length >= 3 && !COMMON_WORDS.has(t)).slice(0, 8);
    if (!tokens.length) return safe;
    const re = new RegExp(`(${tokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
    return safe.replace(re, '<mark>$1</mark>');
  }

  /** Kata kunci beserta terjemahannya, untuk disorot di hasil. */
  const searchedText = () => (state.translation ? `${state.translation.id} ${state.translation.en}` : state.currentKeyword);

  function detectIssn(str) {
    const c = String(str || '').trim().toUpperCase();
    return /^\d{4}-?\d{3}[\dX]$/.test(c) ? c.replace(/(\d{4})-?(\d{3}[\dX])/, '$1-$2') : '';
  }

  // Theme switcher
  function setTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem(THEME_KEY, theme);
    refs.themeBtns.forEach((b) => b.classList.toggle('active', b.dataset.themeSet === theme));
  }

  refs.themeBtns.forEach((b) => b.addEventListener('click', () => setTheme(b.dataset.themeSet)));

  // View Navigation
  const VIEW_TITLES = {
    dashboard: 'Dashboard',
    results: 'Hasil Artikel',
    fields: 'Bidang Ilmu',
    journals: 'Jurnal Teratas',
  };

  function setNav(nav) {
    if (refs.sidebar.classList.contains('open')) closeOverlays();
    if (nav === 'verify') return openVerifyModal();
    if (nav === 'saved') return openSavedDrawer();
    if (nav === 'history') return openHistoryDrawer();

    state.nav = nav;
    refs.navItems.forEach((btn) => btn.classList.toggle('active', btn.dataset.nav === nav));
    refs.pageTitle.textContent = VIEW_TITLES[nav] || 'Dashboard';

    showSections();
  }

  function showSections() {
    const { nav, hasSearched } = state;
    const isStart = nav === 'dashboard' && !hasSearched;
    refs.viewDashboard.hidden = nav !== 'dashboard';
    refs.kpiGrid.hidden = !hasSearched;
    refs.analyticsGrid.hidden = !hasSearched;
    refs.resultsSection.hidden = !(nav === 'results' || (nav === 'dashboard' && hasSearched));
    refs.viewFields.hidden = !(nav === 'fields' || isStart);
    refs.viewJournals.hidden = !(nav === 'journals' || isStart);
  }

  /** Kembali ke keadaan sebelum ada pencarian. */
  function clearSearch() {
    state.eventSource?.close();
    state.eventSource = null;
    setLoading(false);
    for (const bar of [refs.errorBar, refs.noteBar, refs.translationBar]) bar.hidden = true;
    Object.assign(state, { hasSearched: false, results: [], currentKeyword: '', translation: null, totalAvailable: null });
    refs.quickFilterInput.value = '';
    refs.resultsHeading.textContent = 'Hasil Artikel Jurnal';
    applyClientFiltersAndRender();
  }

  refs.navItems.forEach((btn) => btn.addEventListener('click', () => setNav(btn.dataset.nav)));

  // Di layar sempit sidebar melayang di atas konten, jadi ditutup lewat backdrop seperti drawer lain.
  function openSidebar() {
    closeOverlays();
    refs.sidebar.classList.add('open');
    refs.mobileMenuBtn.setAttribute('aria-expanded', 'true');
    refs.backdrop.hidden = false;
  }

  refs.mobileMenuBtn.addEventListener('click', openSidebar);
  window.matchMedia('(min-width: 901px)').addEventListener('change', (e) => {
    if (e.matches && refs.sidebar.classList.contains('open')) closeOverlays();
  });

  // Storage
  function loadStorage() {
    state.compared = loadCompared();
    updateBadges();
  }

  /** Versi lama hanya menyimpan ID dan menitipkan artikelnya di Tersimpan, jadi isinya diambil dari sana. */
  function loadCompared() {
    try {
      const stored = JSON.parse(localStorage.getItem(COMPARE_KEY) || '[]');
      return stored.map((entry) => (typeof entry === 'string' ? library.find(entry) : entry)).filter((entry) => entry?.id);
    } catch {
      return [];
    }
  }

  function setCompared(articles) {
    state.compared = articles;
    try {
      localStorage.setItem(COMPARE_KEY, JSON.stringify(articles));
    } catch {
      showToast('Penyimpanan browser penuh. Perbandingan ini hilang bila halaman ditutup.');
    }
    updateBadges();
    renderCards();
  }

  const isCompared = (id) => state.compared.some((a) => a.id === id);

  function updateBadges() {
    refs.navSavedCount.textContent = String(library.saved.length);
    refs.navSavedCount.hidden = library.saved.length === 0;
    refs.compareBadge.textContent = String(state.compared.length);
    refs.compareBadge.hidden = state.compared.length === 0;
  }

  // Provider sync
  function setProvider(provider) {
    state.provider = provider;
    refs.providerHint.textContent = PROVIDERS.find((p) => p.id === provider)?.hint || '';
    refs.sourcePills.forEach((p) => {
      const active = p.dataset.provider === provider;
      p.classList.toggle('active', active);
      if (active) refs.sourcePillsRow.scrollLeft = p.offsetLeft - (refs.sourcePillsRow.clientWidth - p.offsetWidth) / 2;
    });
    refs.drawerProviders.forEach((r) => (r.checked = r.value === provider));
    const isOjs = provider === 'ojs';
    refs.journalFilterGroup.hidden = isOjs;
    refs.ojsFilterGroup.hidden = !isOjs;
  }

  refs.sourcePills.forEach((p) =>
    p.addEventListener('click', () => {
      setProvider(p.dataset.provider);
      if (p.dataset.provider === 'ojs') {
        openFilterDrawer();
      } else if (state.results.length || refs.keywordInput.value.trim()) {
        startSearch();
      }
    })
  );

  refs.drawerProviders.forEach((r) => r.addEventListener('change', () => setProvider(r.value)));

  // Year slider sync
  function syncYearSliderVisual() {
    const minV = Number(refs.yearMinSlider.value);
    const maxV = Number(refs.yearMaxSlider.value);
    const lo = Number(refs.yearMinSlider.min);
    const hi = Number(refs.yearMinSlider.max);
    refs.yearRangeFill.style.left = `${((minV - lo) / (hi - lo)) * 100}%`;
    refs.yearRangeFill.style.width = `${Math.max(0, ((maxV - minV) / (hi - lo)) * 100)}%`;
  }

  function setYearRange(from, to) {
    const f = Math.min(CURRENT_YEAR, Math.max(1950, Number(from) || 2022));
    const t = Math.min(CURRENT_YEAR, Math.max(f, Number(to) || CURRENT_YEAR));
    refs.yearFromInput.value = String(f);
    refs.yearToInput.value = String(t);
    refs.yearMinSlider.value = String(Math.max(2000, f));
    refs.yearMaxSlider.value = String(Math.max(2000, t));
    syncYearSliderVisual();
    if (f >= 2020) state.upToDateMinYear = f;
    refs.kpiFreshPill.textContent = `≥${state.upToDateMinYear}`;
  }

  refs.yearMinSlider.addEventListener('input', () => {
    let minV = Number(refs.yearMinSlider.value);
    if (minV > Number(refs.yearMaxSlider.value)) minV = Number(refs.yearMaxSlider.value);
    refs.yearMinSlider.value = String(minV);
    refs.yearFromInput.value = String(minV);
    state.upToDateMinYear = minV;
    syncYearSliderVisual();
  });

  refs.yearMaxSlider.addEventListener('input', () => {
    let maxV = Number(refs.yearMaxSlider.value);
    if (maxV < Number(refs.yearMinSlider.value)) maxV = Number(refs.yearMinSlider.value);
    refs.yearMaxSlider.value = String(maxV);
    refs.yearToInput.value = String(maxV);
    syncYearSliderVisual();
  });

  refs.timePills.forEach((pill) => {
    pill.addEventListener('click', () => {
      refs.timePills.forEach((p) => p.classList.toggle('active', p === pill));
      const val = pill.dataset.years;
      if (val === 'all') {
        state.upToDateMinYear = 2022;
        setYearRange(2000, CURRENT_YEAR);
      } else {
        const minY = CURRENT_YEAR - (Number(val) - 1);
        state.upToDateMinYear = minY;
        setYearRange(minY, CURRENT_YEAR);
      }
      applyClientFiltersAndRender();
    });
  });

  // Multi-journal picker
  function renderSelectedJournals() {
    refs.selectedJournalsList.innerHTML = state.selectedJournals
      .map(
        (j, idx) =>
          `<span class="journal-chip">${escapeHtml(j.name)}<button type="button" data-rm="${idx}" aria-label="Hapus jurnal">${icon('close', 'icon-sm')}</button></span>`
      )
      .join('');
    refs.selectedJournalsList.querySelectorAll('button[data-rm]').forEach((b) =>
      b.addEventListener('click', () => {
        state.selectedJournals.splice(Number(b.dataset.rm), 1);
        renderSelectedJournals();
        renderActiveChips();
        renderTopJournals();
      })
    );
  }

  function addJournal(j) {
    const key = j.id || j.issn || j.name;
    if (state.selectedJournals.some((x) => (x.id || x.issn || x.name) === key)) return;
    state.selectedJournals.push(j);
    renderSelectedJournals();
    renderActiveChips();
    renderTopJournals();
    refs.journalInput.value = '';
    refs.journalDropdown.hidden = true;
  }

  let acTimer = null;
  let acAbort = null;
  function renderJournalDropdown(list) {
    refs.journalDropdown.innerHTML = list.length
      ? list
          .map(
            (j, idx) =>
              `<button type="button" class="ac-item" data-idx="${idx}"><strong>${escapeHtml(j.name)}</strong><span>${j.issn ? `ISSN ${escapeHtml(j.issn)}` : ''} ${j.publisher ? `· ${escapeHtml(j.publisher)}` : ''}</span></button>`
          )
          .join('')
      : '<div class="loading-box">Tidak ditemukan</div>';
    refs.journalDropdown.querySelectorAll('.ac-item').forEach((b) =>
      b.addEventListener('click', () => addJournal(list[Number(b.dataset.idx)]))
    );
    refs.journalDropdown.hidden = false;
  }

  refs.journalInput.addEventListener('input', () => {
    const v = refs.journalInput.value.trim();
    clearTimeout(acTimer);
    if (v.length < 2) {
      refs.journalDropdown.hidden = true;
      return;
    }
    acTimer = setTimeout(async () => {
      if (acAbort) acAbort.abort();
      acAbort = new AbortController();
      refs.journalSpinner.hidden = false;
      try {
        const res = await fetch(`/api/journals?q=${encodeURIComponent(v)}`, { signal: acAbort.signal });
        const data = await res.json();
        renderJournalDropdown(data.journals || []);
      } catch {
        // ignore abort
      } finally {
        refs.journalSpinner.hidden = true;
      }
    }, 260);
  });

  refs.journalChevronBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!refs.journalDropdown.hidden) refs.journalDropdown.hidden = true;
    else renderJournalDropdown(state.catalog.topJournals);
  });

  // Render Catalog views
  function renderPopular() {
    refs.popularPills.innerHTML = state.catalog.popularPresets
      .map(
        (p, idx) => `<button type="button" class="hero-pill" data-p="${idx}">${escapeHtml(p.label)}</button>`
      )
      .join('');
    refs.popularPills.querySelectorAll('.hero-pill').forEach((btn) =>
      btn.addEventListener('click', () => {
        const p = state.catalog.popularPresets[Number(btn.dataset.p)];
        setProvider(p.provider || DEFAULT_PROVIDER);
        state.selectedJournals = (p.journals || []).map((j) => ({ ...j }));
        state.activeField = null;
        state.tierFilter = null;
        refs.keywordInput.value = p.keyword || '';
        setYearRange(p.yearFrom || 2022, p.yearTo || CURRENT_YEAR);
        renderSelectedJournals();
        renderActiveChips();
        setNav('dashboard');
        startSearch();
      })
    );
  }

  function renderFields() {
    refs.fieldsGrid.innerHTML = state.catalog.fieldsOfStudy
      .map(
        (f) => `
        <button type="button" class="field-card${state.activeField?.id === f.id ? ' active' : ''}" data-fid="${escapeHtml(f.id)}">
          <span class="field-icon">${icon(f.icon || 'book', 'icon-lg')}</span>
          <span class="field-info"><strong>${escapeHtml(f.name)}</strong><span>${escapeHtml(f.subtitle)}</span></span>
        </button>`
      )
      .join('');
    refs.fieldsGrid.querySelectorAll('.field-card').forEach((c) =>
      c.addEventListener('click', () => {
        const f = state.catalog.fieldsOfStudy.find((x) => x.id === c.dataset.fid);
        setProvider('openalex');
        state.activeField = f;
        if (!refs.keywordInput.value.trim()) refs.keywordInput.value = f.defaultKeyword || '';
        renderFields();
        renderActiveChips();
        setNav('results');
        startSearch();
      })
    );
  }

  function renderTopJournals() {
    refs.topJournalsGrid.innerHTML = state.catalog.topJournals
      .map((j) => {
        const sel = state.selectedJournals.some((s) => s.id === j.id);
        const v = j.verification;
        return `
          <button type="button" class="tj-card${sel ? ' selected' : ''}" data-jid="${escapeHtml(j.id)}">
            ${thumbHtml({ journal: j.name, issn: j.issn, sourceId: j.id, verification: v })}
            <span class="tj-info">
              <strong>${escapeHtml(j.name)}</strong>
              <span class="mono">ISSN ${escapeHtml(j.issn)}</span>
              <span>${v ? qualityBadge(v, false) : ''}</span>
            </span>
          </button>`;
      })
      .join('');
    refs.topJournalsGrid.querySelectorAll('.tj-card').forEach((c) =>
      c.addEventListener('click', () => {
        const j = state.catalog.topJournals.find((x) => x.id === c.dataset.jid);
        setProvider(DEFAULT_PROVIDER);
        const idx = state.selectedJournals.findIndex((s) => s.id === j.id);
        if (idx >= 0) state.selectedJournals.splice(idx, 1);
        else state.selectedJournals.push({ id: j.id, name: j.name, issn: j.issn, publisher: j.publisher });
        renderSelectedJournals();
        renderActiveChips();
        renderTopJournals();
        setNav('results');
        startSearch();
      })
    );
  }

  function renderActiveChips() {
    const chips = [];
    state.selectedJournals.forEach((j, idx) =>
      chips.push(`<span class="active-chip">Jurnal: ${escapeHtml(j.name)} <button type="button" data-rmj="${idx}" aria-label="Hapus filter jurnal">${icon('close', 'icon-sm')}</button></span>`)
    );
    if (state.activeField) {
      chips.push(`<span class="active-chip">Bidang: ${escapeHtml(state.activeField.name)} <button type="button" data-rmf="1" aria-label="Hapus filter bidang">${icon('close', 'icon-sm')}</button></span>`);
    }
    const sinta = selectedSinta();
    if (sinta.length) {
      chips.push(`<span class="active-chip">SINTA ${sinta.join(', ')} <button type="button" data-rms="1" aria-label="Hapus filter SINTA">${icon('close', 'icon-sm')}</button></span>`);
    }
    if (state.tierFilter) {
      chips.push(`<span class="active-chip">Kualitas: ${escapeHtml(state.tierFilter)} <button type="button" data-rmt="1" aria-label="Hapus filter kualitas">${icon('close', 'icon-sm')}</button></span>`);
    }
    refs.activeChipsRow.innerHTML = chips.join('');
    refs.activeChipsRow.hidden = chips.length === 0;
    refs.activeChipsRow.querySelectorAll('[data-rmj]').forEach((b) =>
      b.addEventListener('click', () => {
        state.selectedJournals.splice(Number(b.dataset.rmj), 1);
        renderSelectedJournals();
        renderActiveChips();
        startSearch();
      })
    );
    refs.activeChipsRow.querySelectorAll('[data-rmf]').forEach((b) =>
      b.addEventListener('click', () => {
        state.activeField = null;
        renderActiveChips();
        renderFields();
        startSearch();
      })
    );
    refs.activeChipsRow.querySelectorAll('[data-rms]').forEach((b) =>
      b.addEventListener('click', () => {
        setSinta([]);
        renderActiveChips();
        startSearch();
      })
    );
    refs.activeChipsRow.querySelectorAll('[data-rmt]').forEach((b) =>
      b.addEventListener('click', () => {
        state.tierFilter = null;
        renderActiveChips();
        applyClientFiltersAndRender();
      })
    );
  }

  // Analytics & KPI Renderers
  function renderAnalytics() {
    const list = state.filtered;
    const total = list.length;
    refs.kpiTotal.textContent = total.toLocaleString('id-ID');
    refs.kpiTotalPill.textContent = state.currentKeyword ? 'Relevan' : 'Aktif';

    const verifiedCount = list.filter((i) => (i.verification?.score ?? 0) >= 60).length;
    const freshCount = list.filter((i) => typeof i.year === 'number' && i.year >= state.upToDateMinYear).length;
    const oaCount = list.filter((i) => i.isOpenAccess).length;

    refs.kpiVerified.textContent = total ? `${Math.round((verifiedCount / total) * 100)}%` : '0%';
    refs.kpiFresh.textContent = total ? `${Math.round((freshCount / total) * 100)}%` : '0%';
    refs.kpiOa.textContent = total ? `${Math.round((oaCount / total) * 100)}%` : '0%';

    // Yearly bar chart
    const yearMap = new Map();
    for (const a of state.results) {
      if (typeof a.year === 'number') {
        yearMap.set(a.year, (yearMap.get(a.year) || 0) + 1);
      }
    }
    const years = [...yearMap.keys()].sort((a, b) => a - b).slice(-10);
    if (!years.length) {
      refs.yearChart.innerHTML = '<div class="loading-box">Grafik muncul setelah hasil tersedia</div>';
    } else {
      const maxVal = Math.max(1, ...years.map((y) => yearMap.get(y)));
      refs.yearChart.innerHTML = years
        .map((y) => {
          const cnt = yearMap.get(y);
          const pct = Math.max(8, Math.round((cnt / maxVal) * 86));
          return `
            <div class="yc-col">
              <div class="yc-bar-wrap">
                <div class="yc-bar${cnt === maxVal ? ' peak' : ''}" style="height:${pct}%" data-yr="${y}" title="Tahun ${y}: ${cnt} artikel"></div>
              </div>
              <span class="yc-val">${cnt}</span>
              <span class="yc-year">${y}</span>
            </div>`;
        })
        .join('');
      refs.yearChart.querySelectorAll('.yc-bar').forEach((bar) =>
        bar.addEventListener('click', () => {
          const y = bar.dataset.yr;
          refs.quickFilterInput.value = y;
          applyClientFiltersAndRender();
          showToast(`Memfilter tahun ${y}`);
        })
      );
    }

    // Quality distribution bars
    const scores = state.results.map((i) => i.verification?.score).filter((s) => typeof s === 'number');
    const avg = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null;
    refs.distAvgScore.textContent = avg !== null ? `${avg}/100` : '—';
    refs.distVerifiedLabel.textContent = `${scores.length} terindeks`;

    const tiers = [
      { key: 'excellent', label: 'Sangat Baik (≥80)', color: 'var(--success)', count: state.results.filter((i) => i.verification?.tier === 'excellent').length },
      { key: 'good', label: 'Baik (60–79)', color: 'var(--info)', count: state.results.filter((i) => i.verification?.tier === 'good').length },
      { key: 'caution', label: 'Perlu Dicek (40–59)', color: 'var(--warning)', count: state.results.filter((i) => i.verification?.tier === 'caution').length },
      { key: 'low', label: 'Kurang Bagus (<40)', color: 'var(--danger)', count: state.results.filter((i) => i.verification?.tier === 'low' || i.verification?.tier === 'unknown').length },
    ];
    const base = Math.max(1, state.results.length);
    const peakPct = Math.round((Math.max(0, ...tiers.map((t) => t.count)) / base) * 100);
    refs.qualityBars.innerHTML = tiers
      .map((t) => {
        const pct = Math.round((t.count / base) * 100);
        const isPin = pct > 0 && pct === peakPct;
        return `
          <button type="button" class="qb-row${isPin ? ' has-pin' : ''}" data-tier="${t.key}">
            <div class="qb-top"><span class="qb-label">${t.label}</span><span class="qb-count">${t.count}</span></div>
            <div class="qb-track">
              <div class="qb-fill" style="width:${pct}%;background:${t.color}"></div>
              ${isPin ? `<span class="qb-pin" style="left:${Math.min(94, Math.max(10, pct))}%">${pct}%</span>` : ''}
            </div>
          </button>`;
      })
      .join('');
    refs.qualityBars.querySelectorAll('.qb-row').forEach((row) =>
      row.addEventListener('click', () => {
        const k = row.dataset.tier;
        state.tierFilter = state.tierFilter === k ? null : k;
        renderActiveChips();
        applyClientFiltersAndRender();
      })
    );
  }

  // Search / Scrape SSE
  function setLoading(active) {
    refs.searchBtn.hidden = active;
    refs.stopBtn.hidden = !active;
    refs.progressBar.hidden = !active;
  }

  const selectedSinta = () => [...refs.sintaChecks].filter((c) => c.checked).map((c) => Number(c.value));
  const setSinta = (ranks) => refs.sintaChecks.forEach((c) => (c.checked = ranks.includes(Number(c.value))));

  const radioValue = (name) => document.querySelector(`input[name="${name}"]:checked`)?.value || '0';
  const setRadio = (name, value) => document.querySelectorAll(`input[name="${name}"]`).forEach((input) => (input.checked = input.value === String(value)));

  /** Isian formulir pencarian, untuk riwayat. */
  function readSearch() {
    return {
      provider: state.provider,
      keyword: refs.keywordInput.value.trim(),
      journals: state.selectedJournals.map(({ id, name, issn, publisher }) => ({ id, name, issn, publisher })),
      journalText: refs.journalInput.value.trim(),
      field: state.activeField?.id || null,
      url: state.provider === 'ojs' ? refs.ojsUrlInput.value.trim() : '',
      yearFrom: refs.yearFromInput.value,
      yearTo: refs.yearToInput.value,
      sinta: selectedSinta(),
      minQuality: radioValue('minQuality'),
      minCitations: radioValue('minCitations'),
      openAccess: refs.openAccessCheck.checked,
      hasDoi: refs.hasDoiCheck.checked,
      hasAbstract: refs.hasAbstractCheck.checked,
      hasPdf: refs.hasPdfCheck.checked,
      limit: refs.limitSelect.value,
    };
  }

  function restoreSearch(search) {
    setProvider(PROVIDER_LABELS[search.provider] ? search.provider : DEFAULT_PROVIDER);
    refs.keywordInput.value = search.keyword;
    state.selectedJournals = search.journals.map((j) => ({ ...j }));
    refs.journalInput.value = search.journalText;
    state.activeField = state.catalog.fieldsOfStudy.find((f) => f.id === search.field) || null;
    refs.ojsUrlInput.value = search.url;
    setYearRange(search.yearFrom, search.yearTo);
    setSinta(search.sinta);
    setRadio('minQuality', search.minQuality);
    setRadio('minCitations', search.minCitations);
    refs.openAccessCheck.checked = search.openAccess;
    refs.hasDoiCheck.checked = search.hasDoi;
    refs.hasAbstractCheck.checked = search.hasAbstract;
    refs.hasPdfCheck.checked = search.hasPdf;
    refs.limitSelect.value = search.limit;
    state.tierFilter = null;
    renderSelectedJournals();
    renderFields();
    renderTopJournals();
  }

  function startSearch() {
    if (state.eventSource) {
      state.eventSource.close();
      state.eventSource = null;
    }
    refs.errorBar.hidden = true;
    refs.noteBar.hidden = true;
    refs.translationBar.hidden = true;
    renderActiveChips();

    const search = readSearch();
    const keyword = refs.keywordInput.value.trim();
    const yearFrom = refs.yearFromInput.value.trim();
    const yearTo = refs.yearToInput.value.trim();
    const limit = refs.limitSelect.value;
    const { minCitations, minQuality, sinta } = search;
    const sort = refs.sortSelect.value;

    const params = new URLSearchParams({
      provider: state.provider,
      limit,
      sort,
      upToDateMinYear: String(state.upToDateMinYear),
    });

    if (state.provider === 'ojs') {
      const u = refs.ojsUrlInput.value.trim();
      if (!u) {
        refs.errorText.textContent = 'Masukkan URL jurnal OJS terlebih dahulu.';
        refs.errorBar.hidden = false;
        return;
      }
      params.set('url', u);
    } else {
      const typed = refs.journalInput.value.trim();
      const typedIssn = detectIssn(typed);
      const sourceIds = state.selectedJournals.map((j) => j.id).filter(Boolean);
      const issns = state.selectedJournals.map((j) => j.issn).filter(Boolean);
      if (typedIssn && !issns.includes(typedIssn)) issns.push(typedIssn);
      if (sourceIds.length) params.set('sourceIds', sourceIds.join(','));
      if (issns.length) params.set('issns', issns.join(','));
      if (!sourceIds.length && !issns.length && typed) params.set('journal', typed);
      if (state.activeField) {
        params.set('conceptId', state.activeField.id);
        params.set('conceptName', state.activeField.name);
      }
      if (!sourceIds.length && !issns.length && !typed && !state.activeField && !keyword) {
        refs.errorText.textContent = 'Masukkan keyword, pilih jurnal spesifik, atau bidang ilmu.';
        refs.errorBar.hidden = false;
        return;
      }
      if (refs.openAccessCheck.checked) params.set('openAccess', 'true');
      if (Number(minCitations) > 0) params.set('minCitations', minCitations);
    }

    if (keyword) params.set('keyword', keyword);
    if (yearFrom) params.set('yearFrom', yearFrom);
    if (yearTo) params.set('yearTo', yearTo);
    if (Number(minQuality) > 0) params.set('minQuality', minQuality);
    if (sinta.length) params.set('sinta', sinta.join(','));
    if (refs.bilingualCheck.checked) params.set('bilingual', 'true');
    if (refs.hasDoiCheck.checked) params.set('hasDoi', 'true');
    if (refs.hasAbstractCheck.checked) params.set('hasAbstract', 'true');
    if (refs.hasPdfCheck.checked) params.set('hasPdf', 'true');

    state.hasSearched = true;
    state.results = [];
    state.filtered = [];
    state.currentKeyword = keyword;
    state.translation = null;
    state.totalAvailable = null;
    state.withoutGaruda = false;
    refs.quickFilterInput.value = '';
    refs.resultsHeading.textContent = `Hasil: "${keyword || state.selectedJournals[0]?.name || 'Jurnal'}"`;
    refs.resultsSubtitle.textContent = 'Mencari…';
    if (keyword) {
      refs.heroHeadline.textContent = `Menampilkan artikel paling relevan untuk "${keyword}"`;
    }
    refs.cardsContainer.innerHTML = '<div class="loading-box">Mencari judul &amp; abstrak paling relevan…</div>';
    renderAnalytics();
    showSections();
    refs.progressFill.style.width = '12%';
    refs.progressStat.textContent = `0 / ${limit}`;
    setLoading(true);

    const es = new EventSource(`/api/scrape?${params.toString()}`);
    state.eventSource = es;

    es.addEventListener('progress', (e) => {
      const info = JSON.parse(e.data);
      refs.progressText.textContent = info.message || 'Memproses…';
      if (info.total > 0) {
        refs.progressFill.style.width = `${Math.max(12, Math.min(100, Math.round((info.current / info.total) * 100)))}%`;
        refs.progressStat.textContent = `${info.current} / ${info.total}`;
      }
      if (typeof info.totalAvailable === 'number') state.totalAvailable = info.totalAvailable;
    });

    es.addEventListener('translation', (e) => {
      state.translation = JSON.parse(e.data);
      const { id, en, from } = state.translation;
      refs.translationText.innerHTML = from === 'id' ? `Dicari juga dalam bahasa Inggris: <strong>${escapeHtml(en)}</strong>` : `Dicari juga dalam bahasa Indonesia: <strong>${escapeHtml(id)}</strong>`;
      refs.translationBar.hidden = false;
    });

    es.addEventListener('batch', (e) => {
      const payload = JSON.parse(e.data);
      if (payload.items?.length) {
        state.results.push(...payload.items);
        applyClientFiltersAndRender();
      }
    });

    es.addEventListener('update', (e) => {
      const byId = new Map(JSON.parse(e.data).items.map((i) => [i.id, i]));
      state.results = state.results.map((i) => byId.get(i.id) || i);
      applyClientFiltersAndRender();
    });

    es.addEventListener('done', (e) => {
      const summary = JSON.parse(e.data);
      es.close();
      state.eventSource = null;
      state.totalAvailable = summary.totalAvailable;
      state.withoutGaruda = Boolean(summary.garudaBlocked);
      setLoading(false);
      addHistory(search, summary.count);
      if (summary.note) {
        refs.noteText.textContent = summary.note;
        refs.noteBar.hidden = false;
      }
      applyClientFiltersAndRender();
      if (!state.results.length) {
        refs.cardsContainer.innerHTML = '<div class="loading-box">Tidak ditemukan artikel relevan untuk filter tersebut. Coba ubah kata kunci atau rentang tahun.</div>';
      } else {
        showToast(`${state.results.length} artikel relevan ditemukan.`);
      }
    });

    es.addEventListener('error', (e) => {
      let failure = {};
      if (e.data) {
        try { failure = JSON.parse(e.data); } catch {}
      }
      es.close();
      state.eventSource = null;
      setLoading(false);
      refs.errorText.textContent = failure.message || 'Koneksi terputus saat mengambil data.';
      if (failure.code === 'garuda-blocked') refs.errorText.insertAdjacentHTML('beforeend', ` ${garudaSearchLink(keyword)}`);
      refs.errorBar.hidden = false;
      if (!state.results.length) {
        refs.cardsContainer.innerHTML = '<div class="loading-box">Pencarian gagal. Coba lagi, atau pilih sumber data lain di atas.</div>';
      }
    });
  }

  // Artikel dari indeks terkurasi tidak dianggap rendah hanya karena skor jurnalnya belum ada.
  const isLowQuality = (i) => !isTrustedSinta(i.sinta) && (i.verification?.score ?? (i.isCurated ? 100 : 0)) < 40;

  /** "Terverifikasi: DOAJ 12, PubMed 9" untuk pencarian gabungan, atau nama sumbernya saja. */
  function sourceSummary() {
    const isCombined = state.provider === 'verified' || state.provider === 'all';
    if (!isCombined) return PROVIDER_LABELS[state.results[0]?.source || state.provider];
    const counts = new Map();
    for (const { source } of state.results) counts.set(source, (counts.get(source) || 0) + 1);
    const parts = [...counts].sort((a, b) => b[1] - a[1]).map(([source, n]) => `${PROVIDER_LABELS[source] || source} ${n}`);
    return `${PROVIDER_LABELS[state.provider]}${parts.length ? `: ${parts.join(', ')}` : ''}${state.withoutGaruda ? ' · tanpa Garuda' : ''}`;
  }

  function applyClientFiltersAndRender() {
    const q = refs.quickFilterInput.value.trim().toLowerCase();
    const sortMode = refs.sortSelect.value;

    const outdatedCount = state.results.filter((i) => typeof i.year === 'number' && i.year < state.upToDateMinYear).length;
    const lowCount = state.results.filter(isLowQuality).length;
    refs.outdatedCountBadge.textContent = String(outdatedCount);
    refs.lowQualityCountBadge.textContent = String(lowCount);
    refs.toggleHideOutdatedBtn.classList.toggle('active', state.hideOutdated);
    refs.toggleHideLowBtn.classList.toggle('active', state.hideLowQuality);

    let list = state.results.filter((i) => {
      if (state.hideOutdated && typeof i.year === 'number' && i.year < state.upToDateMinYear) return false;
      if (state.hideLowQuality && isLowQuality(i)) return false;
      if (state.tierFilter) {
        const tier = i.verification?.tier || 'unknown';
        if (state.tierFilter === 'low' ? !(tier === 'low' || tier === 'unknown') : tier !== state.tierFilter) return false;
      }
      if (q) {
        const hay = `${i.title} ${i.authors.join(' ')} ${i.journal} ${i.abstract} ${i.year || ''} ${i.doi}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (sortMode === 'newest') {
      list = [...list].sort((a, b) => (b.year || 0) - (a.year || 0) || (b.relevanceScore || 0) - (a.relevanceScore || 0));
    } else if (sortMode === 'oldest') {
      list = [...list].sort((a, b) => (a.year || 9999) - (b.year || 9999) || (b.relevanceScore || 0) - (a.relevanceScore || 0));
    } else if (sortMode === 'quality') {
      list = [...list].sort((a, b) => (b.verification?.score ?? -1) - (a.verification?.score ?? -1) || (b.relevanceScore || 0) - (a.relevanceScore || 0));
    } else if (sortMode === 'citations') {
      list = [...list].sort((a, b) => (b.citations ?? -1) - (a.citations ?? -1));
    } else {
      list = [...list].sort((a, b) => (b.relevanceScore ?? 0) - (a.relevanceScore ?? 0) || (b.citations ?? 0) - (a.citations ?? 0));
    }

    state.filtered = list;
    if (!state.hasSearched) {
      refs.resultsSubtitle.textContent = 'Belum ada pencarian';
      refs.cardsContainer.innerHTML = '<div class="loading-box">Ketik kata kunci di kotak pencarian di atas, atau pilih bidang ilmu di Dashboard.</div>';
      return;
    }
    const avail = state.totalAvailable && state.totalAvailable > state.results.length ? ` dari ${state.totalAvailable.toLocaleString('id-ID')} kandidat` : '';
    refs.resultsSubtitle.textContent = `${list.length} artikel ditampilkan${avail} · ${sourceSummary()}`;

    renderAnalytics();
    renderCards();
  }

  function renderCards() {
    const items = state.filtered;
    if (!items.length) {
      if (!state.eventSource) {
        refs.cardsContainer.innerHTML = '<div class="loading-box">Tidak ada artikel yang cocok dengan filter aktif.</div>';
      }
      return;
    }

    const kw = refs.quickFilterInput.value.trim() || searchedText();

    refs.cardsContainer.innerHTML = items
      .map((item, idx) => {
        const authors = item.authors.length ? item.authors.slice(0, 3).join(', ') + (item.authors.length > 3 ? ` +${item.authors.length - 3}` : '') : 'Penulis tidak tersedia';
        const isOutdated = typeof item.year === 'number' && item.year < state.upToDateMinYear;
        const isFresh = typeof item.year === 'number' && item.year >= CURRENT_YEAR - 1;
        const isSaved = Boolean(library.find(item.id));
        const reasons = [
          ...(item.indexes?.length ? [`Terindeks di ${item.indexes.join(', ')}`] : []),
          ...(item.matchReasons?.length ? item.matchReasons : ['Metadata terindeks']),
        ];

        return `
          <article class="article-card">
            <div class="ac-top">
              <div class="ac-left">
                ${thumbHtml(item)}
                <div class="ac-titles">
                  <div class="ac-title-line">
                    <h3 class="ac-title" data-open="${idx}">${highlight(item.title, kw)}</h3>
                    ${retractionBadge(retractionOf(item))}
                    ${item.year ? `<span class="badge badge-neutral">${escapeHtml(item.year)}</span>` : ''}
                    ${sintaBadge(item.sinta)}
                    ${qualityBadge(item.verification)}
                    ${isOutdated ? `<span class="badge badge-danger">Kurang Up-to-Date</span>` : isFresh ? `<span class="badge badge-success">Up-to-Date</span>` : ''}
                  </div>
                  <div class="ac-sub">${escapeHtml(item.journal || 'Jurnal')}${item.issn ? ` · ISSN ${escapeHtml(item.issn)}` : ''} · ${escapeHtml(authors)}</div>
                </div>
              </div>
              <div class="ac-right">
                <span class="cite-stat">Sitasi: <strong>${typeof item.citations === 'number' ? item.citations.toLocaleString('id-ID') : '—'}</strong></span>
                <button type="button" class="round-icon-btn${isCompared(item.id) ? ' active' : ''}" data-cmp="${idx}" title="Bandingkan">
                  ${icon('compare')}
                </button>
                <button type="button" class="round-icon-btn${isSaved ? ' active' : ''}" data-save="${idx}" title="Simpan">
                  ${icon(isSaved ? 'bookmark-filled' : 'bookmark')}
                </button>
              </div>
            </div>
            <div class="ac-bottom">
              <div class="reasons-row">
                ${reasons
                  .map(
                    (r) => `<span class="reason-item">${icon('status-ok', 'reason-icon')}<span>${escapeHtml(r)}</span></span>`
                  )
                  .join('')}
              </div>
              <div class="ac-bottom-actions">
                <button type="button" class="btn btn-secondary" data-cite-open="${idx}" title="Kutip artikel ini">
                  ${icon('quote', 'icon-sm')}
                  Kutip
                </button>
                <button type="button" class="btn btn-secondary" data-preview="${idx}" title="Baca artikel di sini">
                  ${icon('eye', 'icon-sm')}
                  Preview
                </button>
                <button type="button" class="btn btn-primary" data-open="${idx}">Lihat detail ${icon('arrow-right', 'icon-sm')}</button>
              </div>
            </div>
          </article>`;
      })
      .join('');

    refs.cardsContainer.querySelectorAll('[data-open]').forEach((n) =>
      n.addEventListener('click', () => openDetail(items[Number(n.dataset.open)]))
    );
    refs.cardsContainer.querySelectorAll('[data-preview]').forEach((n) =>
      n.addEventListener('click', () => openPreview(items[Number(n.dataset.preview)]))
    );
    refs.cardsContainer.querySelectorAll('[data-cite-open]').forEach((n) =>
      n.addEventListener('click', () => openCiteModal(items[Number(n.dataset.citeOpen)]))
    );
    refs.cardsContainer.querySelectorAll('[data-verify-q]').forEach((b) =>
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        if (b.dataset.verifyQ) openVerifyModal(b.dataset.verifyQ);
      })
    );
    refs.cardsContainer.querySelectorAll('[data-save]').forEach((b) =>
      b.addEventListener('click', () => {
        toggleSaved(items[Number(b.dataset.save)]);
      })
    );
    refs.cardsContainer.querySelectorAll('[data-cmp]').forEach((b) =>
      b.addEventListener('click', () => {
        const it = items[Number(b.dataset.cmp)];
        if (isCompared(it.id)) return setCompared(state.compared.filter((a) => a.id !== it.id));
        if (state.compared.length >= 4) return showToast('Maksimal 4 artikel.');
        setCompared([...state.compared, it]);
      })
    );
  }

  // Citations
  function splitPerson(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return { given: '', family: '' };
    if (parts.length === 1) return { given: '', family: parts[0] };
    const family = parts.pop();
    return { given: parts.join(' '), family };
  }

  function givenInitials(given) {
    return String(given || '')
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => w.split('-').filter(Boolean).map((p) => `${p[0].toUpperCase()}.`).join('-'))
      .join(' ');
  }

  function endDot(s) {
    const t = String(s || '').trim();
    return /[.!?]$/.test(t) ? t : `${t}.`;
  }

  function apaAuthors(authors) {
    const list = (authors || []).map((n) => {
      const { given, family } = splitPerson(n);
      return given ? `${family}, ${givenInitials(given)}` : family;
    }).filter(Boolean);
    if (!list.length) return 'Anonim';
    if (list.length > 20) return `${list.slice(0, 19).join(', ')}, … ${list[list.length - 1]}`;
    if (list.length === 1) return list[0];
    if (list.length === 2) return `${list[0]}, & ${list[1]}`;
    return `${list.slice(0, -1).join(', ')}, & ${list[list.length - 1]}`;
  }

  function formatApa(a) {
    const year = a.year || 'n.d.';
    const journal = a.journal || '';
    const vol = a.volume ? `${a.volume}${a.issue ? `(${a.issue})` : ''}` : '';
    const pages = a.pages ? `, ${a.pages}` : '';
    const doi = a.doi ? ` https://doi.org/${a.doi}` : safeHref(a.url) ? ` ${a.url}` : '';
    const source = journal ? `${journal}${vol ? `, ${vol}` : ''}${pages}` : '';
    return `${apaAuthors(a.authors)} (${year}). ${endDot(a.title)}${source ? ` ${endDot(source)}` : ''}${doi}`.trim();
  }

  function mlaAuthors(authors) {
    const list = (authors || []).map(splitPerson).filter((p) => p.family);
    if (!list.length) return 'Anonim.';
    const first = list[0].given ? `${list[0].family}, ${list[0].given}` : list[0].family;
    if (list.length === 1) return `${first}.`;
    if (list.length === 2) {
      const second = list[1].given ? `${list[1].given} ${list[1].family}` : list[1].family;
      return `${first}, and ${second}.`;
    }
    return `${first}, et al.`;
  }

  function formatMla(a) {
    const vol = a.volume ? `, vol. ${a.volume}` : '';
    const issue = a.issue ? `, no. ${a.issue}` : '';
    const year = a.year ? `, ${a.year}` : '';
    const pages = a.pages ? `, pp. ${a.pages}` : '';
    const doi = a.doi ? ` https://doi.org/${a.doi}.` : '';
    return `${mlaAuthors(a.authors)} "${endDot(a.title)}" ${a.journal || 'Journal'}${vol}${issue}${year}${pages}.${doi}`.trim();
  }

  function chicagoAuthors(authors) {
    const list = (authors || []).map(splitPerson).filter((p) => p.family);
    if (!list.length) return 'Anonim.';
    const format = (p, inverted) => {
      if (!p.given) return p.family;
      return inverted ? `${p.family}, ${p.given}` : `${p.given} ${p.family}`;
    };
    if (list.length === 1) return `${format(list[0], true)}.`;
    if (list.length === 2) return `${format(list[0], true)}, and ${format(list[1], false)}.`;
    return `${list.slice(0, -1).map((p, i) => (i === 0 ? format(p, true) : format(p, false))).join(', ')}, and ${format(list[list.length - 1], false)}.`;
  }

  function formatChicago(a) {
    const year = a.year || 'n.d.';
    const vol = a.volume ? ` ${a.volume}` : '';
    const issue = a.issue ? `, no. ${a.issue}` : '';
    const pages = a.pages ? `: ${a.pages}` : '';
    const doi = a.doi ? ` https://doi.org/${a.doi}.` : '';
    return `${chicagoAuthors(a.authors)} ${year}. "${endDot(a.title)}" ${a.journal || 'Journal'}${vol}${issue}${pages}.${doi}`.trim();
  }

  function harvardAuthors(authors) {
    const list = (authors || []).map((n) => {
      const { given, family } = splitPerson(n);
      return given ? `${family}, ${givenInitials(given)}` : family;
    }).filter(Boolean);
    if (!list.length) return 'Anonim';
    if (list.length === 1) return list[0];
    return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
  }

  function formatHarvard(a) {
    const year = a.year || 'n.d.';
    const vol = a.volume ? `, ${a.volume}` : '';
    const issue = a.issue ? `(${a.issue})` : '';
    const pages = a.pages ? `, pp. ${a.pages}` : '';
    const doi = a.doi ? ` doi: ${a.doi}.` : '';
    return `${harvardAuthors(a.authors)} (${year}) '${String(a.title || '').replace(/[.]+$/, '')}', ${a.journal || 'Journal'}${vol}${issue}${pages}.${doi}`.trim();
  }

  function ieeeAuthors(authors) {
    const list = (authors || []).map((n) => {
      const { given, family } = splitPerson(n);
      return `${givenInitials(given)} ${family}`.trim();
    }).filter(Boolean);
    if (!list.length) return 'Anonim';
    if (list.length === 1) return list[0];
    if (list.length === 2) return `${list[0]} and ${list[1]}`;
    return `${list.slice(0, -1).join(', ')}, and ${list[list.length - 1]}`;
  }

  function formatIeee(a) {
    const vol = a.volume ? `, vol. ${a.volume}` : '';
    const issue = a.issue ? `, no. ${a.issue}` : '';
    const pages = a.pages ? `, pp. ${a.pages}` : '';
    const year = a.year ? `, ${a.year}` : '';
    const doi = a.doi ? `, doi: ${a.doi}` : '';
    return `${ieeeAuthors(a.authors)}, "${String(a.title || '').replace(/[.]+$/, '')}," ${a.journal || 'Journal'}${vol}${issue}${pages}${year}${doi}.`;
  }

  function bibtexKey(a, i = 1) {
    const family = splitPerson(a.authors?.[0] || 'paper').family.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'paper';
    return `${family}${a.year || 'nd'}${i}`;
  }

  function formatBibtex(a, i = 1) {
    const lines = [
      `@article{${bibtexKey(a, i)},`,
      `  title = {${a.title || ''}},`,
      a.authors?.length ? `  author = {${a.authors.join(' and ')}},` : '',
      a.journal ? `  journal = {${a.journal}},` : '',
      a.year ? `  year = {${a.year}},` : '',
      a.volume ? `  volume = {${a.volume}},` : '',
      a.issue ? `  number = {${a.issue}},` : '',
      a.pages ? `  pages = {${a.pages}},` : '',
      a.issn ? `  issn = {${a.issn}},` : '',
      a.doi ? `  doi = {${a.doi}},` : '',
      a.doi ? `  url = {https://doi.org/${a.doi}},` : safeHref(a.url) ? `  url = {${a.url}},` : '',
      retractionOf(a)?.status === 'retracted' ? '  note = {Artikel ini sudah ditarik (retracted)},' : '',
      '}',
    ];
    return lines.filter(Boolean).join('\n');
  }

  function formatRis(a) {
    const pages = String(a.pages || '').split(/[-–]/).map((p) => p.trim()).filter(Boolean);
    const lines = [
      'TY  - JOUR',
      `TI  - ${a.title || ''}`,
      ...(a.authors || []).map((au) => `AU  - ${au}`),
      a.journal ? `JO  - ${a.journal}` : '',
      a.year ? `PY  - ${a.year}` : '',
      a.volume ? `VL  - ${a.volume}` : '',
      a.issue ? `IS  - ${a.issue}` : '',
      pages[0] ? `SP  - ${pages[0]}` : '',
      pages[1] ? `EP  - ${pages[1]}` : '',
      a.issn ? `SN  - ${a.issn}` : '',
      a.doi ? `DO  - ${a.doi}` : '',
      a.doi ? `UR  - https://doi.org/${a.doi}` : safeHref(a.url) ? `UR  - ${a.url}` : '',
      ...(a.keywords || []).slice(0, 6).map((k) => `KW  - ${k}`),
      retractionOf(a)?.status === 'retracted' ? 'N1  - Artikel ini sudah ditarik (retracted)' : '',
      'ER  -',
    ];
    return lines.filter(Boolean).join('\n');
  }

  const CITE_STYLES = [
    { key: 'apa', label: 'APA 7', ext: 'txt', mime: 'text/plain;charset=utf-8', format: formatApa },
    { key: 'mla', label: 'MLA 9', ext: 'txt', mime: 'text/plain;charset=utf-8', format: formatMla },
    { key: 'chicago', label: 'Chicago', ext: 'txt', mime: 'text/plain;charset=utf-8', format: formatChicago },
    { key: 'harvard', label: 'Harvard', ext: 'txt', mime: 'text/plain;charset=utf-8', format: formatHarvard },
    { key: 'ieee', label: 'IEEE', ext: 'txt', mime: 'text/plain;charset=utf-8', format: formatIeee },
    { key: 'bibtex', label: 'BibTeX', ext: 'bib', mime: 'application/x-bibtex;charset=utf-8', format: formatBibtex },
    { key: 'ris', label: 'RIS', ext: 'ris', mime: 'application/x-research-info-systems;charset=utf-8', format: formatRis },
  ];

  function citeStyle(key) {
    return CITE_STYLES.find((s) => s.key === key) || CITE_STYLES[0];
  }

  function citationFor(a, formatKey = state.citeFormat) {
    if (!a) return '';
    return String(citeStyle(formatKey).format(a) || '').trim();
  }

  // Overlays
  function closeOverlays() {
    refs.sidebar.classList.remove('open');
    refs.mobileMenuBtn.setAttribute('aria-expanded', 'false');
    refs.filterDrawer.hidden = true;
    refs.detailDrawer.hidden = true;
    refs.savedDrawer.hidden = true;
    refs.historyDrawer.hidden = true;
    refs.accountModal.hidden = true;
    refs.compareModal.hidden = true;
    refs.verifyModal.hidden = true;
    refs.citeModal.hidden = true;
    refs.previewModal.hidden = true;
    stopPreview();
    refs.backdrop.hidden = true;
  }

  function openFilterDrawer() {
    closeOverlays();
    refs.backdrop.hidden = false;
    refs.filterDrawer.hidden = false;
  }

  const MAX_AUTHORS_SHOWN = 6;

  const rupiah = (n) => `Rp${n.toLocaleString('id-ID')}`;
  const formatNumber = (n) => (typeof n === 'number' ? n.toLocaleString('id-ID') : '—');

  function miniStat(label, value) {
    return `<div class="verify-mini-stat"><span>${label}</span><strong>${escapeHtml(value)}</strong></div>`;
  }

  function verifyListHtml(v) {
    const row = (kind, name, text) => `<li class="${kind}">${icon(name)}<span>${escapeHtml(text)}</span></li>`;
    return `<ul class="verify-list">${(v.checks || []).map((c) => row('ok', 'status-ok', c)).join('')}${(v.warnings || []).map((w) => row('warn', 'status-warning', w)).join('')}</ul>`;
  }

  function renderDrawerAuthors(authors, expanded = false) {
    if (!authors.length) {
      refs.drawerAuthors.textContent = 'Penulis tidak tersedia';
      return;
    }
    const hidden = authors.length - MAX_AUTHORS_SHOWN;
    if (expanded || hidden <= 1) {
      refs.drawerAuthors.textContent = authors.join(', ');
      return;
    }
    refs.drawerAuthors.textContent = `${authors.slice(0, MAX_AUTHORS_SHOWN).join(', ')}, `;
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'text-link';
    more.textContent = `+${hidden} lainnya`;
    more.addEventListener('click', () => renderDrawerAuthors(authors, true));
    refs.drawerAuthors.append(more);
  }

  function openDetail(a, { stack = [] } = {}) {
    state.activeArticle = a;
    state.detailStack = stack;
    closeOverlays();
    refs.detailBackBtn.hidden = !stack.length;
    refs.drawerThumb.innerHTML = thumbHtml(a);
    refs.drawerBadges.innerHTML = [
      retractionBadge(retractionOf(a), { withCorrections: true }),
      `<span class="badge badge-neutral">${escapeHtml(PROVIDER_LABELS[a.source] || a.source || '')}</span>`,
      sintaBadge(a.sinta),
      qualityBadge(a.verification, false),
    ].join('');
    refs.drawerRetraction.innerHTML = retractionBox(retractionOf(a));
    refs.drawerJournal.textContent = [a.journal, a.year].filter(Boolean).join(' · ');
    refs.drawerTitle.textContent = a.title;
    renderDrawerAuthors(a.authors);

    const doiHref = a.doi ? `https://doi.org/${encodeURIComponent(a.doi)}` : safeHref(a.url);
    const pdfHref = safeHref(a.pdfUrl);
    refs.drawerActions.innerHTML = `<button type="button" class="btn btn-primary btn-lg">Preview artikel</button>${doiHref ? `<a class="btn btn-tonal btn-lg" href="${doiHref}" target="_blank" rel="noopener">${a.doi ? 'Buka DOI' : 'Buka artikel'} ${icon('external', 'icon-sm')}</a>` : ''}${pdfHref ? `<a class="btn btn-tonal btn-lg" href="${pdfHref}" target="_blank" rel="noopener">Unduh PDF ${icon('external', 'icon-sm')}</a>` : ''}`;

    refs.drawerActions.querySelector('button').addEventListener('click', () => openPreview(a));
    showGarudaLink(a);

    const [pageStart, pageEnd] = String(a.pages || '').split(/[-–]/);
    const pages = pageEnd && pageEnd !== pageStart ? `${pageStart}–${pageEnd}` : pageStart;
    const volume = [a.volume ? `Vol. ${a.volume}` : '', a.issue ? `No. ${a.issue}` : '', pages ? `hlm. ${pages}` : ''].filter(Boolean).join(', ');
    refs.drawerMeta.innerHTML = [
      ['DOI', a.doi],
      ['ISSN', a.issn],
      ['Indeks', (a.indexes || []).join(', ')],
      ['SINTA', a.sinta ? sintaText(a.sinta) : ''],
      ['Terbitan', volume],
      ['Sitasi', typeof a.citations === 'number' ? formatNumber(a.citations) : ''],
    ]
      .filter(([, value]) => value)
      .map(([label, value]) => `<div><dt>${label}</dt><dd>${escapeHtml(value)}</dd></div>`)
      .join('');

    const v = a.verification;
    refs.drawerVerifyBox.innerHTML = v && v.tier !== 'unknown'
      ? `<div class="verify-score">
           <span>Skor kualitas</span><strong>${v.score}<small>/100</small></strong>
           <div class="verify-score-bar q-bar-${escapeHtml(v.tier)}"><i style="width:${Number(v.score) || 0}%"></i></div>
         </div>
         <div class="verify-mini-grid">
           ${miniStat('Sitasi 2 thn', formatNumber(v.stats?.twoYrCitedness))}
           ${miniStat('h-index', formatNumber(v.stats?.hIndex))}
           ${miniStat('Terbit terakhir', v.lastYear ?? '—')}
         </div>
         ${verifyListHtml(v)}`
      : '<span class="f-hint">Skor belum tersedia karena jurnal ini tidak ditemukan di OpenAlex.</span>';

    refs.drawerReasons.innerHTML = (a.matchReasons || ['Cocok pencarian']).map((r) => `<span class="reason-item">${icon('status-ok', 'reason-icon')}<span>${escapeHtml(r)}</span></span>`).join('');
    refs.drawerAbstract.innerHTML = a.abstract ? highlight(a.abstract, searchedText()) : '<em>Abstrak tidak tersedia.</em>';
    if (a.keywords?.length) {
      refs.drawerKeywords.innerHTML = a.keywords.map((k) => `<span class="badge badge-neutral">${escapeHtml(k)}</span>`).join('');
      refs.drawerKeywordsWrap.hidden = false;
    } else refs.drawerKeywordsWrap.hidden = true;

    renderSummary();
    renderDrawerLibrary();
    resetLookup(refs.similarDetails);
    resetLookup(refs.referencesDetails);

    syncCiteTabs();
    renderCiteBox();
    refs.backdrop.hidden = false;
    refs.detailDrawer.hidden = false;
    refs.detailDrawer.querySelector('.drawer-body').scrollTop = 0;
  }

  const sintaText = (sinta) => `SINTA ${sinta.rank}, ${sinta.expired ? `tercatat sampai ${sinta.until}` : `berlaku sampai ${sinta.until}`}`;

  // --- Tautan Garuda ---
  /** Dipakai saat Garuda menolak server ini: pengguna mencarinya sendiri di situs Garuda. */
  const garudaSearchLink = (text, className = '') =>
    `<a class="${className}" href="https://garuda.kemdiktisaintek.go.id/documents?${escapeHtml(new URLSearchParams({ select: 'title', q: text }))}" target="_blank" rel="noopener">Cari di GARUDA ${icon('external', 'icon-sm')}</a>`;

  async function showGarudaLink(a) {
    const add = (url) => refs.drawerActions.insertAdjacentHTML('beforeend', `<a class="btn btn-tonal btn-lg" href="${escapeHtml(url)}" target="_blank" rel="noopener">Lihat di GARUDA ${icon('external', 'icon-sm')}</a>`);
    const known = a.garudaUrl ?? (/^garuda:\d+$/.test(a.id) ? `https://garuda.kemdiktisaintek.go.id/documents/detail/${a.id.slice(7)}` : undefined);
    if (known !== undefined) return safeHref(known) && add(known);
    try {
      const res = await fetch(`/api/garuda?${new URLSearchParams({ doi: a.doi || '', title: a.title })}`);
      const found = await res.json();
      if (found.code === 'garuda-blocked' && a.sinta && state.activeArticle === a) {
        const words = a.title.replace(/[^\p{L}\p{N}\s-]/gu, ' ').split(/\s+/).filter(Boolean).slice(0, 12);
        refs.drawerActions.insertAdjacentHTML('beforeend', garudaSearchLink(words.join(' '), 'btn btn-tonal btn-lg'));
      }
      if (!res.ok) return;
      a.garudaUrl = found.url;
      if (safeHref(a.garudaUrl) && state.activeArticle === a) add(a.garudaUrl);
    } catch {
      /* tautan tambahan; tanpa koneksi cukup tidak ditampilkan */
    }
  }

  // --- Rangkuman AI ---
  const summaries = new Map(); // id artikel → { text, basis, status, error, busy }

  /** Markdown sederhana (judul, butir, tebal); isinya sudah di-escape lebih dulu. */
  function summaryHtml(text) {
    const inline = (line) => escapeHtml(line).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    let html = '';
    let inList = false;
    for (const line of text.split('\n').map((l) => l.trim())) {
      const bullet = line.match(/^[-*]\s+(.*)/);
      if (inList && !bullet) html += '</ul>';
      if (bullet && !inList) html += '<ul>';
      inList = Boolean(bullet);
      if (bullet) html += `<li>${inline(bullet[1])}</li>`;
      else if (/^#+\s/.test(line)) html += `<h4>${inline(line.replace(/^#+\s*/, ''))}</h4>`;
      else if (line) html += `<p>${inline(line)}</p>`;
    }
    return inList ? `${html}</ul>` : html;
  }

  const SUMMARY_FIX = {
    login: '<button type="button" class="btn btn-primary" data-summary-account>Masuk atau buat akun</button>',
    balance: '<button type="button" class="btn btn-primary" data-summary-account>Isi token</button>',
    unavailable: '',
  };

  function quoteHtml({ quote, previous }) {
    const { tokens, balance, basis, pages, reason } = quote;
    const source = basis === 'pdf' ? `dari PDF lengkap (${pages} halaman)` : `dari abstraknya saja karena ${escapeHtml(reason)}`;
    const isEnough = balance >= tokens;
    return `<p class="account-text">Rangkuman ${source}: <strong>${formatNumber(tokens)} token</strong> (${rupiah(tokens * wallet.tokenPrice)}). Saldo Anda ${formatNumber(balance)} token${isEnough ? '' : ', belum cukup'}.</p>
      <div class="account-actions">
        ${isEnough ? `<button type="button" class="btn btn-primary" data-summary-agree>Buat, pakai ${formatNumber(tokens)} token</button>` : SUMMARY_FIX.balance}
        ${previous ? '<button type="button" class="btn btn-tonal" data-summary-cancel>Batal</button>' : ''}
      </div>`;
  }

  function renderSummary() {
    const summary = summaries.get(state.activeArticle?.id);
    refs.summaryRedoBtn.hidden = !summary?.text || summary.busy;
    if (summary?.quote) {
      refs.summaryBox.innerHTML = quoteHtml(summary);
      return;
    }
    if (!summary) {
      refs.summaryBox.innerHTML = `<p class="f-hint">Dibuat Claude dari PDF lengkapnya bila tersedia, atau dari abstraknya.${wallet.enabled ? ' Harganya ditampilkan dulu sebelum dibuat.' : ''}</p><button type="button" class="btn btn-tonal" data-summarize>Rangkum artikel ini</button>`;
      return;
    }
    const basis = summary.basis === 'pdf'
      ? `Dirangkum dari PDF lengkap (${summary.pages} halaman).`
      : `Dirangkum dari abstraknya saja karena ${escapeHtml(summary.reason || 'PDF-nya tidak tersedia')}.`;
    const setup = '<span class="f-hint">Pemilik server bisa mengaktifkannya dengan masuk lewat <code>ant auth login</code> atau mengisi <code>ANTHROPIC_API_KEY</code> di file <code>.env</code>. Langkahnya ada di README.</span>';
    refs.summaryBox.innerHTML = [
      summary.busy ? `<div class="preview-status" role="status"><span class="chip-spinner"></span><span>${escapeHtml(summary.status)}</span></div>` : '',
      summary.text ? `<div class="summary-text">${summaryHtml(summary.text)}</div>` : '',
      summary.text && !summary.busy && !summary.error ? `<p class="f-hint">${basis} AI bisa keliru, jadi cocokkan dengan naskah aslinya sebelum mengutip.</p>` : '',
      summary.error ? `<p class="summary-error" role="alert">${escapeHtml(summary.error.message)}</p>${summary.error.code === 'setup' ? setup : ''}${SUMMARY_FIX[summary.error.code] ?? '<button type="button" class="btn btn-tonal" data-summarize>Coba lagi</button>'}` : '',
    ].join('');
  }

  /** Tetap berjalan walau detailnya ditutup; hasilnya muncul saat artikel dibuka lagi. */
  async function summarize(a, { refresh = false, agreedTokens = null } = {}) {
    const before = summaries.get(a.id);
    const summary = { text: '', status: 'Menyiapkan…', busy: true, error: null, quote: null, refresh, previous: before?.text ? before : before?.previous };
    summaries.set(a.id, summary);
    const show = () => state.activeArticle?.id === a.id && renderSummary();
    show();
    let isDone = false;
    try {
      const { id, doi, title, authors, journal, year, abstract, pdfUrl, landingUrl } = a;
      const res = await fetch('/api/summary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, doi, title, authors, journal, year, abstract, pdfUrl, landingUrl, refresh, agreedTokens }),
      });
      if (!res.ok) throw new Error();
      for await (const event of readLines(res)) {
        if (event.type === 'status') summary.status = event.text;
        else if (event.type === 'basis') Object.assign(summary, { basis: event.basis, reason: event.reason, pages: event.pages });
        else if (event.type === 'text') summary.text += event.text;
        else if (event.type === 'error') summary.error = event;
        else if (event.type === 'quote') summary.quote = event;
        else if (event.type === 'done') isDone = true;
        if (event.balance !== undefined) setBalance(event.balance);
        if (!summary.quote) show();
      }
    } catch {
      /* ditangani di bawah */
    }
    if (!isDone && !summary.error && !summary.quote) summary.error = { message: 'Koneksi ke server terputus.' };
    if (summary.error) summary.text = '';
    summary.busy = false;
    show();
  }

  // --- Paper serupa dan daftar referensi ---
  const REFERENCES_SHOWN = 15;

  function resetLookup(details) {
    details.open = false;
    details.dataset.state = '';
    details.querySelector('.lookup-body').replaceChildren();
    details.querySelector('summary').textContent = details === refs.similarDetails ? 'Paper serupa' : 'Daftar referensi';
  }

  async function loadLookup(details, path, render) {
    const a = state.activeArticle;
    const body = details.querySelector('.lookup-body');
    details.dataset.state = 'loading';
    body.innerHTML = '<div class="preview-status" role="status"><span class="chip-spinner"></span><span>Mencari…</span></div>';
    let data = null;
    let error = 'Tidak bisa terhubung ke server.';
    try {
      const res = await fetch(`${path}?${new URLSearchParams({ id: a.id || '', doi: a.doi || '', title: a.title })}`);
      data = await res.json();
      if (!res.ok) {
        error = data.error;
        data = null;
      }
    } catch {
      data = null;
    }
    if (state.activeArticle !== a) return;
    details.dataset.state = data ? 'loaded' : ''; // yang gagal dicoba lagi saat dibuka ulang
    if (data) render(body, data);
    else body.innerHTML = `<p class="f-hint">${escapeHtml(error)}</p>`;
  }

  const deeper = () => ({ stack: [...state.detailStack, state.activeArticle] });

  function renderSimilar(body, { source, items }) {
    body.innerHTML = `${items
      .map(
        (a, i) => `<div class="lookup-item">
          <button type="button" class="lookup-title" data-similar="${i}">${escapeHtml(a.title)}</button>
          <span class="f-hint">${escapeHtml([a.authors[0] && `${a.authors[0]}${a.authors.length > 1 ? ' dkk.' : ''}`, a.year, a.journal].filter(Boolean).join(' · '))}</span>
          <span class="lookup-badges">${retractionBadge(a.retraction)}${sintaBadge(a.sinta)}${qualityBadge(a.verification, false)}</span>
        </div>`
      )
      .join('')}<p class="f-hint">Rekomendasi ${escapeHtml(source)}. Mutu jurnalnya beragam, jadi perhatikan skornya.</p>`;
    body.querySelectorAll('[data-similar]').forEach((b) => b.addEventListener('click', () => openDetail(items[Number(b.dataset.similar)], deeper())));
  }

  function renderReferences(body, { source, items }) {
    refs.referencesDetails.querySelector('summary').textContent = `Daftar referensi (${items.length})`;
    const retracted = items.filter((r) => r.retraction?.status === 'retracted').length;
    const row = (r, i) => {
      const title = escapeHtml(r.title || r.text || r.doi);
      return `<li class="lookup-item" ${i >= REFERENCES_SHOWN ? 'hidden' : ''}>
        ${r.doi ? `<button type="button" class="lookup-title" data-ref="${i}">${title}</button>` : `<span class="lookup-title is-plain">${title}</span>`}
        <span class="f-hint">${escapeHtml([r.authors, r.year, r.journal].filter(Boolean).join(' · '))}${r.doi ? ` <a href="https://doi.org/${encodeURI(r.doi)}" target="_blank" rel="noopener">DOI ${icon('external', 'icon-sm')}</a>` : ''}</span>
        ${r.retraction ? `<span class="lookup-badges">${retractionBadge(r.retraction, { withCorrections: true })}</span>` : ''}
      </li>`;
    };
    body.innerHTML = `${retracted ? `<div class="retraction-box is-retracted"><strong>${retracted} referensi sudah ditarik.</strong></div>` : ''}
      <ol class="lookup-list">${items.map(row).join('')}</ol>
      ${items.length > REFERENCES_SHOWN ? `<button type="button" class="btn btn-tonal" data-all>Tampilkan semua ${items.length} referensi</button>` : ''}
      <p class="f-hint">Data referensi dari ${escapeHtml(source)}.</p>`;
    body.querySelector('[data-all]')?.addEventListener('click', (e) => {
      body.querySelectorAll('li[hidden]').forEach((li) => (li.hidden = false));
      e.currentTarget.remove();
    });
    body.querySelectorAll('[data-ref]').forEach((b) => b.addEventListener('click', () => openReference(items[Number(b.dataset.ref)], b)));
  }

  async function openReference({ doi }, button) {
    const from = state.activeArticle;
    button.disabled = true;
    try {
      const res = await fetch(`/api/article?${new URLSearchParams({ doi })}`);
      if (!res.ok) throw new Error();
      const found = await res.json();
      if (state.activeArticle === from && !refs.detailDrawer.hidden) openDetail(found, deeper());
    } catch {
      showToast('Detailnya tidak ditemukan. Coba buka lewat tautan DOI.');
    }
    button.disabled = false;
  }

  // --- Folder dan catatan ---
  const folderName = (id) => library.folders.find((f) => f.id === id)?.name || '';

  function toggleSaved(a) {
    const saved = library.find(a.id);
    if (!saved) {
      saveArticle(a);
      showToast(account.user ? 'Disimpan ke akun Anda. Folder dan catatan bisa diatur di Tersimpan.' : signInMethods.isAvailable ? 'Disimpan di browser ini. Masuk supaya tersimpan di akun Anda.' : 'Disimpan di browser ini.');
    } else if (!saved.note || window.confirm('Artikel ini punya catatan. Hapus dari Tersimpan beserta catatannya?')) {
      removeSaved(a.id);
      showToast('Dihapus dari Tersimpan.');
    }
  }

  function libraryControls(item) {
    return `<div class="lib-controls" data-lib="${escapeHtml(item.id)}">
      <select class="text-input" data-lib-folder aria-label="Folder">
        <option value="">Tanpa folder</option>
        ${library.folders.map((f) => `<option value="${escapeHtml(f.id)}"${f.id === item.folderId ? ' selected' : ''}>${escapeHtml(f.name)}</option>`).join('')}
        <option value="+">+ Folder baru…</option>
      </select>
      <form class="folder-form" data-lib-new hidden>
        <input type="text" class="text-input" maxlength="60" placeholder="Nama folder baru" aria-label="Nama folder baru" />
        <button type="submit" class="btn btn-primary btn-lg">Buat</button>
      </form>
      <textarea class="text-input lib-note" data-lib-note rows="2" maxlength="5000" placeholder="Tulis catatan…" aria-label="Catatan">${escapeHtml(item.note || '')}</textarea>
    </div>`;
  }

  // Catatan disimpan sesaat setelah berhenti mengetik, atau saat kolomnya ditinggalkan.
  const pendingNotes = new Map();
  function saveNote(id) {
    const entry = pendingNotes.get(id);
    if (!entry) return;
    clearTimeout(entry.timer);
    pendingNotes.delete(id);
    updateSaved(id, { note: entry.note });
  }

  function bindLibraryControls(root) {
    const idOf = (node) => node.closest('[data-lib]')?.dataset.lib;
    root.addEventListener('change', (e) => {
      const id = idOf(e.target);
      if (e.target.matches('[data-lib-note]')) return saveNote(id);
      if (!e.target.matches('[data-lib-folder]')) return;
      if (e.target.value !== '+') return updateSaved(id, { folderId: e.target.value });
      const form = e.target.closest('[data-lib]').querySelector('[data-lib-new]');
      form.hidden = false;
      form.querySelector('input').focus();
    });
    root.addEventListener('input', (e) => {
      if (!e.target.matches('[data-lib-note]')) return;
      const id = idOf(e.target);
      clearTimeout(pendingNotes.get(id)?.timer);
      pendingNotes.set(id, { note: e.target.value, timer: setTimeout(saveNote, 700, id) });
    });
    root.addEventListener('submit', (e) => {
      if (!e.target.matches('[data-lib-new]')) return;
      e.preventDefault();
      const folderId = addFolder(e.target.querySelector('input').value);
      if (folderId) updateSaved(idOf(e.target), { folderId });
    });
  }

  function renderDrawerLibrary() {
    const a = state.activeArticle;
    const saved = a && library.find(a.id);
    refs.drawerLibrary.innerHTML = saved
      ? `${libraryControls(saved)}<button type="button" class="text-link" data-toggle-saved>Hapus dari Tersimpan</button>`
      : '<button type="button" class="btn btn-tonal" data-toggle-saved>Simpan artikel ini</button>';
  }


  function syncCiteTabs() {
    refs.citeTabs.forEach((tab) => tab.classList.toggle('active', tab.dataset.cite === state.citeFormat));
  }

  function setCitation(box, article) {
    box.textContent = citationFor(article);
    box.classList.toggle('is-code', ['bibtex', 'ris'].includes(state.citeFormat));
  }

  function renderCiteBox() {
    if (!state.activeArticle) return;
    setCitation(refs.citationBox, state.activeArticle);
  }

  function renderCiteModal() {
    if (!state.citeArticle) return;
    setCitation(refs.citeModalBox, state.citeArticle);
  }

  function openCiteModal(a) {
    state.citeArticle = a;
    closeOverlays();
    refs.citeArticle.innerHTML = `${thumbHtml(a, 'j-thumb-sm')}<div class="cite-article-info"><strong>${escapeHtml(a.title)}</strong><span class="f-hint">${escapeHtml(a.journal || 'Jurnal')}${a.year ? ` · ${escapeHtml(a.year)}` : ''}${a.issn ? ` · ISSN ${escapeHtml(a.issn)}` : ''}</span></div>`;
    refs.citeRetraction.innerHTML = retractionBox(retractionOf(a));
    syncCiteTabs();
    renderCiteModal();
    refs.backdrop.hidden = false;
    refs.citeModal.hidden = false;
  }

  // --- Preview artikel ---
  let preview = null; // { abort, viewer, blobUrl } milik preview yang sedang terbuka

  function stopPreview() {
    if (!preview) return;
    preview.abort.abort();
    preview.viewer?.destroy();
    if (preview.blobUrl) URL.revokeObjectURL(preview.blobUrl);
    preview = null;
    refs.previewBody.replaceChildren();
  }

  /** Abstrak tampil selama PDF dicari, dan tetap menjadi isi preview bila PDF tidak tersedia. */
  function renderPreviewSummary(a, status) {
    refs.previewToolbar.hidden = true;
    refs.previewBody.innerHTML = `
      <div class="preview-summary">
        ${status}
        <h3>${escapeHtml(a.title)}</h3>
        <p class="drawer-authors">${escapeHtml(a.authors?.length ? a.authors.join(', ') : 'Penulis tidak tersedia')}</p>
        <h4>Abstrak</h4>
        <p class="drawer-abstract">${a.abstract ? highlight(a.abstract, searchedText()) : 'Abstrak tidak tersedia untuk artikel ini.'}</p>
        ${a.keywords?.length ? `<div class="tags-wrap">${a.keywords.map((k) => `<span class="badge badge-neutral">${escapeHtml(k)}</span>`).join('')}</div>` : ''}
      </div>`;
    refs.previewBody.scrollTop = 0;
  }

  async function openPreview(a) {
    closeOverlays();
    const session = { abort: new AbortController(), article: a, viewer: null, blobUrl: '' };
    preview = session;
    const { signal } = session.abort;

    refs.previewTitle.textContent = a.title;
    refs.previewRetraction.innerHTML = retractionBox(retractionOf(a));
    refs.previewSub.textContent = [a.journal, a.year].filter(Boolean).join(' · ');
    const href = a.doi ? `https://doi.org/${encodeURIComponent(a.doi)}` : safeHref(a.url);
    refs.previewOpenLink.hidden = !href;
    if (href) refs.previewOpenLink.href = href;
    renderPreviewSummary(a, '<div class="preview-status" role="status"><span class="chip-spinner"></span><span>Mengambil PDF artikel. Situs jurnal yang lambat bisa butuh sampai 40 detik.</span></div>');
    refs.backdrop.hidden = false;
    refs.previewModal.hidden = false;

    try {
      const query = new URLSearchParams({ id: a.id || '', doi: a.doi || '', pdf: a.pdfUrl || '', landing: a.landingUrl || '' });
      const [res, { openPdf }] = await Promise.all([fetch(`/api/preview?${query}`, { signal }), import('/pdf-viewer.js')]);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const data = new Uint8Array(await blob.arrayBuffer());
      if (signal.aborted) return;
      const viewer = await openPdf(data, refs.previewBody, {
        signal,
        onPage: (page, total) => (refs.previewPage.textContent = `Halaman ${page} dari ${total}`),
        onZoom: (zoom, atMin, atMax) => {
          refs.previewZoom.textContent = `${Math.round(zoom * 100)}%`;
          refs.zoomOutBtn.disabled = atMin;
          refs.zoomInBtn.disabled = atMax;
        },
      });
      if (!viewer) return;
      session.viewer = viewer;
      session.blobUrl = URL.createObjectURL(blob);
      refs.previewDownload.href = session.blobUrl;
      refs.previewDownload.download = `${citationSlug(a)}.pdf`;
      refs.previewToolbar.hidden = false;
      const host = res.headers.get('X-Pdf-Host');
      if (host) refs.previewSub.textContent += ` · PDF dari ${host.replace(/^www\./, '')}`;
    } catch {
      if (signal.aborted) return;
      const reason = a.isOpenAccess
        ? 'Situs penerbitnya tidak mengizinkan PDF dibuka dari aplikasi lain, atau sedang lambat.'
        : 'Artikel ini kemungkinan berbayar, jadi hanya abstraknya yang bisa ditampilkan.';
      renderPreviewSummary(a, `<div class="preview-status is-empty" role="status"><span><strong>PDF tidak tersedia di sini.</strong> ${reason}</span></div>`);
    }
  }

  function citationSlug(a) {
    return String(a.title || 'sitasi')
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'sitasi';
  }

  function downloadCitation(a) {
    if (!a) return;
    const style = citeStyle(state.citeFormat);
    const url = URL.createObjectURL(new Blob([`${citationFor(a)}\n`], { type: style.mime }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `sitasi-${citationSlug(a)}.${style.ext}`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    showToast(`Sitasi ${style.label} diunduh (.${style.ext}).`);
  }

  async function copyCitation(text, style) {
    let ok = false;
    if (navigator.clipboard?.writeText) {
      try {
        ok = await Promise.race([
          navigator.clipboard.writeText(text).then(() => true),
          new Promise((resolve) => setTimeout(() => resolve(false), 700)),
        ]);
      } catch {
        ok = false;
      }
    }
    if (!ok) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { ok = document.execCommand('copy'); } catch { ok = false; }
      ta.remove();
    }
    showToast(ok ? `Kutipan ${style.label} disalin.` : 'Gagal menyalin — pilih teks kutipan secara manual.');
  }

  const savedInFolder = () =>
    library.saved.filter((a) => !state.savedFolder || (state.savedFolder === 'none' ? !folderName(a.folderId) : a.folderId === state.savedFolder));

  function renderFolderBar() {
    if (state.savedFolder && state.savedFolder !== 'none' && !folderName(state.savedFolder)) state.savedFolder = '';
    const chip = (id, label, count) => `<button type="button" class="folder-chip${state.savedFolder === id ? ' active' : ''}" data-folder="${escapeHtml(id)}" aria-pressed="${state.savedFolder === id}">${escapeHtml(label)} <span>${count}</span></button>`;
    const countIn = (id) => library.saved.filter((a) => a.folderId === id).length;
    const isCustom = state.savedFolder && state.savedFolder !== 'none';
    refs.savedFolders.innerHTML = [
      chip('', 'Semua', library.saved.length),
      ...library.folders.map((f) => chip(f.id, f.name, countIn(f.id))),
      library.folders.length ? chip('none', 'Tanpa folder', library.saved.filter((a) => !folderName(a.folderId)).length) : '',
      '<button type="button" class="folder-chip is-add" data-folder-new>+ Folder</button>',
      isCustom ? '<span class="folder-tools"><button type="button" class="text-link" data-folder-rename>Ganti nama</button><button type="button" class="text-link" data-folder-delete>Hapus folder</button></span>' : '',
    ].join('');
  }

  function renderSaved() {
    renderFolderBar();
    const items = savedInFolder();
    const retracted = items.filter((a) => retractionOf(a)?.status === 'retracted').length;
    refs.savedFooter.hidden = !items.length;
    refs.clearSavedBtn.textContent = state.savedFolder ? 'Hapus isi folder' : 'Hapus semua';
    refs.savedList.innerHTML = `${retracted ? `<div class="retraction-box is-retracted"><strong>${retracted} artikel di daftar ini sudah ditarik.</strong><span>Periksa sebelum mengutipnya.</span></div>` : ''}${
      items.length
        ? items
            .map(
              (a) => `<div class="saved-item">
                <div class="saved-row">${thumbHtml(a, 'j-thumb-sm')}
                  <div class="saved-info">
                    <button type="button" class="lookup-title" data-os="${escapeHtml(a.id)}">${escapeHtml(a.title)}</button>
                    <span class="f-hint">${escapeHtml([a.journal, a.year].filter(Boolean).join(' · '))}</span>
                    <span class="lookup-badges">${retractionBadge(retractionOf(a))}${sintaBadge(a.sinta)}</span>
                  </div>
                  <button type="button" class="text-link" data-rs="${escapeHtml(a.id)}">Hapus</button>
                </div>
                ${libraryControls(a)}
              </div>`
            )
            .join('')
        : `<div class="loading-box">${library.saved.length ? 'Folder ini masih kosong.' : 'Belum ada artikel tersimpan.'}</div>`
    }`;
  }

  function openSavedDrawer() {
    closeOverlays();
    editFolder(null);
    renderSaved();
    checkSavedRetractions();
    refs.backdrop.hidden = false;
    refs.savedDrawer.hidden = false;
  }

  function editFolder(id) {
    state.editingFolder = id;
    refs.folderForm.hidden = !id;
    refs.folderNameInput.value = id && id !== 'new' ? folderName(id) : '';
    if (id) refs.folderNameInput.focus();
  }

  /** Artikel bisa ditarik setelah disimpan, jadi statusnya selalu ditanyakan ulang. */
  async function checkSavedRetractions() {
    if (!library.saved.length) return;
    try {
      const items = library.saved.map(({ id, doi, title }) => ({ id, doi, title }));
      const res = await fetch('/api/retractions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items }) });
      const { found } = await res.json();
      state.retractions = new Map(Object.entries(found));
      if (state.retractions.size) refreshLibraryViews();
    } catch {
      /* tetap memakai status saat artikel disimpan */
    }
  }

  // --- Riwayat ---
  function historyText({ search }) {
    const journals = search.journals.map((j) => j.name).join(', ') || search.journalText;
    const field = state.catalog.fieldsOfStudy.find((f) => f.id === search.field)?.name;
    const title = search.keyword || journals || field || search.url;
    const detail = [
      PROVIDER_LABELS[search.provider],
      search.keyword && journals,
      search.keyword && field,
      `${search.yearFrom}–${search.yearTo}`,
      search.sinta.length && `SINTA ${search.sinta.join(', ')}`,
      Number(search.minQuality) > 0 && `skor ≥${search.minQuality}`,
      Number(search.minCitations) > 0 && `sitasi ≥${search.minCitations}`,
    ].filter(Boolean).join(' · ');
    return { title, detail };
  }

  const formatWhen = (time) => new Date(time).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  function renderHistory() {
    refs.clearHistoryBtn.hidden = !library.history.length;
    refs.historyList.innerHTML = library.history.length
      ? library.history
          .map((entry) => {
            const { title, detail } = historyText(entry);
            return `<div class="saved-item"><div class="saved-row">
              <div class="saved-info">
                <button type="button" class="lookup-title" data-rerun="${escapeHtml(entry.id)}">${escapeHtml(title)}</button>
                <span class="f-hint">${escapeHtml(detail)}</span>
                <span class="f-hint">${formatWhen(entry.at)} · ${entry.count} artikel</span>
              </div>
              <button type="button" class="text-link" data-forget="${escapeHtml(entry.id)}" aria-label="Hapus ${escapeHtml(title)} dari riwayat">Hapus</button>
            </div></div>`;
          })
          .join('')
      : '<div class="loading-box">Pencarian Anda akan muncul di sini.</div>';
  }

  function openHistoryDrawer() {
    closeOverlays();
    renderHistory();
    refs.backdrop.hidden = false;
    refs.historyDrawer.hidden = false;
  }

  // --- Akun ---
  /** 'login', 'register', 'forgot', lalu 'code' (kode pendaftaran) atau 'reset' (kode dan kata sandi baru). */
  let accountMode = 'login';
  let accountDraft = {}; // isian yang dibawa antarlangkah
  let walletOwner;

  function accountStatusText() {
    if (account.status === 'syncing') return 'Menyinkronkan…';
    if (account.status === 'offline') return account.error;
    return account.syncedAt ? `Tersinkron pukul ${new Date(account.syncedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}.` : '';
  }

  const TOKEN_ENTRY = { summary: 'Rangkuman', topup: '', adjust: '' };

  function walletHtml() {
    if (!wallet.enabled || wallet.balance === null) return '';
    const notice = {
      off: 'Pembayaran belum diaktifkan di server ini. Untuk sementara, minta token ke pemilik server.',
      testing: 'Pembayaran masih diuji coba dan belum dibuka untuk umum.',
      'no-ai': 'Isi token dibuka setelah rangkuman AI aktif di server ini.',
      sandbox: 'Mode uji coba: pembayarannya tidak memakai uang sungguhan.',
    }[wallet.payment];
    const canBuy = wallet.payment === 'live' || wallet.payment === 'sandbox';
    const packs = wallet.packages.map(({ tokens, price }) => `<button type="button" class="pack-btn" data-buy="${tokens}" ${canBuy ? '' : 'disabled'}><strong>${formatNumber(tokens)} token</strong><span>${rupiah(price)}</span></button>`).join('');
    const rows = wallet.history.map(({ kind, tokens, note, at }) => `<li><span>${escapeHtml([TOKEN_ENTRY[kind], note].filter(Boolean).join(': '))}<span class="f-hint">${formatWhen(at)}</span></span><strong>${tokens > 0 ? '+' : ''}${formatNumber(tokens)}</strong></li>`).join('');
    return `<section class="wallet" aria-label="Token">
        <p class="wallet-balance"><strong>${formatNumber(wallet.balance)}</strong> token</p>
        <p class="account-text">Token dipakai untuk rangkuman AI: sekitar 10 token dari abstrak, atau 50 token dari PDF 20 halaman. Harga pastinya ditampilkan sebelum rangkuman dibuat.</p>
        <div class="pack-grid">${packs}</div>
        <p class="f-hint">${notice || 'Bayar dengan QRIS, GoPay, atau ShopeePay lewat Midtrans.'} <a href="/harga.html">Ketentuan token</a></p>
        <p class="summary-error" id="walletError" role="alert" hidden></p>
        ${rows ? `<details class="lookup"><summary>Riwayat token</summary><ul class="wallet-history">${rows}</ul></details>` : ''}
      </section>`;
  }

  async function buy(button) {
    const buttons = refs.accountBody.querySelectorAll('.pack-btn');
    buttons.forEach((b) => (b.disabled = true));
    try {
      await buyTokens(Number(button.dataset.buy));
    } catch (err) {
      el('walletError').textContent = err.status ? err.message : 'Server tidak terjangkau. Coba lagi.';
      el('walletError').hidden = false;
      buttons.forEach((b) => (b.disabled = false));
    }
  }

  /** Midtrans mengembalikan pengguna ke `/?topup=<nomor pesanan>`. */
  async function finishTopup() {
    const orderId = location.search.match(/JL-[a-z0-9]+-[0-9a-f]{16}/)?.[0];
    if (!orderId) return;
    history.replaceState(null, '', location.pathname);
    showToast('Memeriksa pembayaran…');
    try {
      const { status, tokens } = await confirmTopup(orderId);
      if (status === 'paid') showToast(`${formatNumber(tokens)} token sudah masuk.`);
      else if (status === 'pending') showToast('Pembayaran belum diterima. Kalau sudah dibayar, token masuk otomatis dalam beberapa menit.');
      else showToast('Pembayaran tidak selesai, jadi token tidak ditambahkan.');
    } catch (err) {
      showToast(err.status ? err.message : 'Pembayaran belum bisa diperiksa. Token tetap masuk otomatis setelah lunas.');
    }
  }

  function renderAccountButton() {
    const { user, status } = account;
    const info = !user ? 'Simpan jurnal Anda' : wallet.enabled && wallet.balance !== null ? `${formatNumber(wallet.balance)} token` : 'Koleksi tersinkron';
    refs.accountBtnLabel.textContent = user ? user.email.split('@')[0] : 'Masuk';
    refs.accountBtnInfo.textContent = info;
    refs.accountBtn.setAttribute('aria-label', user ? `Akun ${user.email}, ${info}` : 'Masuk ke akun');
    refs.accountDot.hidden = !user;
    refs.accountDot.className = `sync-dot is-${status}`;
    refs.accountBtn.title = user ? accountStatusText() : 'Masuk atau buat akun';
    refs.savedInvite.hidden = Boolean(user) || !signInMethods.isAvailable;
    refs.accountBtn.hidden = !signInMethods.isAvailable;
  }

  const passwordField = (name, label, autocomplete) => `<label class="account-field"><span>${label}</span><input type="password" name="${name}" class="text-input" minlength="${autocomplete === 'new-password' ? 8 : 1}" maxlength="200" autocomplete="${autocomplete}" required /></label>`;

  const ACCOUNT_STEPS = {
    login: { heading: 'Masuk', button: 'Masuk', text: 'Masuk untuk menyimpan artikel, folder, dan catatan di akun Anda, lalu membukanya di perangkat mana pun.' },
    register: { heading: 'Buat akun', button: 'Buat akun', text: 'Koleksi yang sudah ada di browser ini ikut masuk ke akun baru.' },
    forgot: { heading: 'Lupa kata sandi', button: 'Kirim kode', text: 'Kami kirim kode ke email Anda untuk membuat kata sandi baru.' },
    code: { heading: 'Periksa email Anda', button: 'Buat akun' },
    reset: { heading: 'Periksa email Anda', button: 'Simpan dan masuk' },
  };

  function googleHtml(label) {
    if (signInMethods.google === 'off') return '';
    const isReady = signInMethods.google === 'on';
    return `<button type="button" class="google-btn" data-account="google" ${isReady ? '' : 'disabled'}><img src="/google.svg" width="18" height="18" alt="" />${label}</button>
      ${isReady ? '' : '<p class="f-hint">Belum aktif. Isi <code>GOOGLE_CLIENT_ID</code> dan <code>GOOGLE_CLIENT_SECRET</code> di file <code>.env</code>; langkahnya ada di README.</p>'}`;
  }

  function signInHtml() {
    const { button, text } = ACCOUNT_STEPS[accountMode];
    const isFirstStep = accountMode === 'login' || accountMode === 'register';
    const needsCode = accountMode === 'code' || accountMode === 'reset';
    const isPlainHttp = location.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
    const newPassword = passwordField('password', accountMode === 'reset' ? 'Kata sandi baru (minimal 8 karakter)' : 'Kata sandi (minimal 8 karakter)', 'new-password');
    const link = (mode, label) => `<button type="button" class="text-link" data-account-mode="${mode}">${label}</button>`;
    return `
      ${account.error ? `<p class="account-text">${escapeHtml(account.error)}</p>` : ''}
      <p class="account-text" ${account.error && text ? 'hidden' : ''}>${text || `Kalau <strong>${escapeHtml(accountDraft.email)}</strong> bisa dipakai, kode 6 angka sudah kami kirim ke sana. Cek juga folder spam.`}</p>
      ${isFirstStep && signInMethods.google !== 'off' ? `${googleHtml('Lanjutkan dengan Google')}<p class="or-line">atau dengan email</p>` : ''}
      <form class="account-form" data-account-form="${accountMode}">
        ${needsCode
          ? `<input type="email" name="email" value="${escapeHtml(accountDraft.email)}" autocomplete="username" hidden />
             <label class="account-field"><span>Kode dari email</span><input type="text" name="code" class="text-input" inputmode="numeric" pattern="\\s*[0-9]{6}\\s*" maxlength="10" title="6 angka" autocomplete="one-time-code" required /></label>`
          : `<label class="account-field"><span>Email</span><input type="email" name="email" value="${escapeHtml(accountDraft.email ?? '')}" class="text-input" maxlength="254" placeholder="nama@contoh.com" autocomplete="username" required /></label>`}
        ${accountMode === 'login' ? passwordField('password', 'Kata sandi', 'current-password') : ''}
        ${accountMode === 'register' || accountMode === 'reset' ? newPassword : ''}
        ${accountMode === 'register' && !signInMethods.mail ? '<p class="f-hint">Server ini belum bisa mengirim email, jadi simpan kata sandinya baik-baik.</p>' : ''}
        ${isPlainHttp ? '<p class="f-hint">Alamat ini belum memakai HTTPS, jadi kata sandi terkirim tanpa enkripsi. Jangan pakai kata sandi yang sama dengan akun lain.</p>' : ''}
        <p class="summary-error" role="alert" hidden></p>
        <button type="submit" class="btn btn-primary btn-lg">${button}</button>
        <div class="account-links">
          ${accountMode === 'login' ? `${link('register', 'Belum punya akun? Buat akun')}${signInMethods.mail ? link('forgot', 'Lupa kata sandi') : ''}` : ''}
          ${accountMode === 'register' ? link('login', 'Sudah punya akun? Masuk') : ''}
          ${accountMode === 'code' ? link('register', 'Ganti email atau kirim ulang') : ''}
          ${accountMode === 'reset' ? link('forgot', 'Kirim ulang kode') : ''}
          ${accountMode === 'forgot' ? link('login', 'Kembali ke halaman masuk') : ''}
        </div>
      </form>`;
  }

  function renderAccount() {
    const { user } = account;
    refs.accountHeading.textContent = user ? 'Akun' : ACCOUNT_STEPS[accountMode].heading;
    if (!user) {
      refs.accountBody.innerHTML = signInHtml();
      return;
    }
    const wasOpen = refs.accountBody.querySelector('.wallet details')?.open;
    const hiddenEmail = `<input type="email" name="username" value="${escapeHtml(user.email)}" autocomplete="username" hidden />`;
    refs.accountBody.innerHTML = `
      <p class="account-email">${escapeHtml(user.email)}</p>
      ${walletHtml()}
      <p class="account-text">Artikel tersimpan, folder, catatan, dan riwayat Anda tersinkron ke semua perangkat yang masuk dengan akun ini.</p>
      <p class="account-text" id="accountStatus" role="status"></p>
      <div class="account-actions">
        <button type="button" class="btn btn-tonal" data-account="sync">Sinkronkan sekarang</button>
        <button type="button" class="btn btn-tonal" data-account="logout">Keluar</button>
      </div>
      ${user.hasGoogle ? '<p class="account-text">Akun Google sudah terhubung.</p>' : googleHtml('Hubungkan dengan Google')}
      <p class="summary-error" id="googleError" role="alert" hidden></p>
      ${user.hasPassword ? `<details class="lookup"><summary>Ganti kata sandi</summary>
        <form class="account-form" data-account-form="password">
          ${hiddenEmail}
          ${passwordField('password', 'Kata sandi saat ini', 'current-password')}
          ${passwordField('newPassword', 'Kata sandi baru (minimal 8 karakter)', 'new-password')}
          <p class="summary-error" role="alert" hidden></p>
          <button type="submit" class="btn btn-tonal">Ganti kata sandi</button>
        </form>
      </details>` : ''}
      <details class="lookup"><summary>Hapus akun</summary>
        <form class="account-form" data-account-form="delete">
          ${user.hasPassword ? hiddenEmail : ''}
          <p class="account-text">Akun dan salinan koleksinya di server dihapus permanen${wallet.balance > 0 ? `, dan sisa ${formatNumber(wallet.balance)} token hangus` : ''}. Koleksi di perangkat ini tetap ada.</p>
          ${user.hasPassword
            ? passwordField('password', 'Kata sandi', 'current-password')
            : '<label class="account-field"><span>Ketik email akun ini untuk memastikan</span><input type="email" name="email" class="text-input" autocomplete="off" required /></label>'}
          <p class="summary-error" role="alert" hidden></p>
          <button type="submit" class="btn btn-danger">Hapus akun</button>
        </form>
      </details>`;
    el('accountStatus').textContent = accountStatusText();
    if (wasOpen) refs.accountBody.querySelector('.wallet details').open = true;
  }

  async function goToGoogle(button) {
    const errorLine = el('googleError') || refs.accountBody.querySelector('.summary-error');
    button.disabled = true;
    try {
      await openGoogle();
    } catch (err) {
      errorLine.textContent = err.status ? err.message : 'Server tidak terjangkau. Coba lagi.';
      errorLine.hidden = false;
      button.disabled = false;
    }
  }

  const GOOGLE_RESULTS = {
    linked: 'Google sudah terhubung ke akun Anda.',
    taken: 'Akun Google itu sudah dipakai akun JurnalLens lain.',
    cancelled: 'Masuk dengan Google dibatalkan.',
    expired: 'Waktu masuk habis. Coba lagi.',
    failed: 'Google tidak bisa memastikan akun Anda. Coba lagi.',
  };

  /** Google mengembalikan pengguna ke `/?login=<hasil>`. */
  function finishGoogle() {
    const result = new URLSearchParams(location.search).get('login');
    if (!result) return;
    history.replaceState(null, '', location.pathname);
    if (result === 'continue') {
      account.error = 'Ini alamat utama JurnalLens. Silakan lanjutkan masuk dari sini.';
      return openAccountModal();
    }
    if (result === 'exists') {
      account.error = 'Email Google itu sudah punya akun dengan kata sandi. Masuk dengan kata sandi dulu, lalu pilih "Hubungkan dengan Google" di menu akun.';
      return openAccountModal();
    }
    if (result === 'ok' && account.user) return showToast(`Masuk sebagai ${account.user.email}. Koleksi tersinkron.`);
    showToast(GOOGLE_RESULTS[result] || GOOGLE_RESULTS.failed);
  }

  let afterSignIn = null;

  /** `next` dijalankan setelah berhasil masuk, misalnya kembali ke artikel yang tadi dibuka. */
  function openAccountModal(next = null, mode = 'login') {
    closeOverlays();
    afterSignIn = next;
    accountMode = mode;
    accountDraft = {};
    renderAccount();
    if (account.user) refreshWallet();
    refs.backdrop.hidden = false;
    refs.accountModal.hidden = false;
    refs.accountBody.querySelector('.text-input')?.focus();
  }

  async function logOut() {
    await syncNow();
    if (unsyncedCount() && !window.confirm(`${unsyncedCount()} perubahan belum terkirim ke server dan akan hilang. Tetap keluar?`)) return;
    try {
      await signOut();
      closeOverlays();
      showToast('Anda sudah keluar. Koleksi tetap tersimpan di akun.');
    } catch (err) {
      showToast(err.message);
    }
  }

  function showAccountStep(mode) {
    accountMode = mode;
    account.error = '';
    renderAccount();
    refs.accountBody.querySelector('.text-input')?.focus();
  }

  async function submitAccountForm(form) {
    const kind = form.dataset.accountForm;
    const values = Object.fromEntries(new FormData(form));
    const errorLine = form.querySelector('.summary-error');
    const button = form.querySelector('button[type="submit"]');
    errorLine.hidden = true;
    button.disabled = true;
    try {
      if (kind === 'password') {
        await changePassword(values.password, values.newPassword);
        form.reset();
        showToast('Kata sandi diganti. Perangkat lain perlu masuk lagi.');
      } else if (kind === 'delete') {
        await deleteAccount(values);
        closeOverlays();
        showToast('Akun dihapus.');
      } else if (kind === 'forgot') {
        await requestReset(values.email);
        accountDraft = values;
        showAccountStep('reset');
      } else {
        const next = afterSignIn;
        const { needsCode } = await signIn(kind === 'code' ? 'register' : kind, { ...accountDraft, ...values });
        if (needsCode) {
          accountDraft = values;
          showAccountStep('code');
          return;
        }
        accountDraft = {};
        closeOverlays();
        next?.();
        showToast(account.status === 'offline' ? account.error : `Masuk sebagai ${account.user.email}. Koleksi tersinkron.`);
      }
    } catch (err) {
      errorLine.textContent = err.status ? err.message : 'Server tidak terjangkau. Coba lagi.';
      errorLine.hidden = false;
    }
    button.disabled = false;
  }

  function refreshLibraryViews() {
    updateBadges();
    renderCards();
    // Jangan menggambar ulang kolom catatan yang sedang diketik.
    const isTyping = (root) => root.contains(document.activeElement) && document.activeElement.matches('textarea, input');
    if (!refs.savedDrawer.hidden && !isTyping(refs.savedList)) renderSaved();
    if (!refs.detailDrawer.hidden && !isTyping(refs.drawerLibrary)) renderDrawerLibrary();
    if (!refs.historyDrawer.hidden) renderHistory();
  }


  function openCompareModal() {
    closeOverlays();
    // Data mutu di hasil pencarian bisa lebih baru daripada saat artikel ditambahkan
    const items = state.compared.map((a) => state.results.find((x) => x.id === a.id) || a);
    refs.compareBody.innerHTML = items.length
      ? `<table class="compare-table"><tbody>
          <tr><th>Judul</th>${items.map((a) => `<td><strong>${escapeHtml(a.title)}</strong></td>`).join('')}</tr>
          <tr><th>Jurnal</th>${items.map((a) => `<td>${escapeHtml(a.journal || '—')}</td>`).join('')}</tr>
          <tr><th>Status</th>${items.map((a) => `<td>${retractionBadge(retractionOf(a), { withCorrections: true }) || 'Tidak ada catatan penarikan'}</td>`).join('')}</tr>
          <tr><th>SINTA</th>${items.map((a) => `<td>${sintaBadge(a.sinta) || '—'}</td>`).join('')}</tr>
          <tr><th>Kualitas</th>${items.map((a) => `<td>${qualityBadge(a.verification, false)}</td>`).join('')}</tr>
          <tr><th>Tahun</th>${items.map((a) => `<td>${escapeHtml(a.year || '—')}</td>`).join('')}</tr>
          <tr><th>Sitasi</th>${items.map((a) => `<td>${typeof a.citations === 'number' ? a.citations.toLocaleString('id-ID') : '—'}</td>`).join('')}</tr>
          <tr><th>Aksi</th>${items.map((a) => `<td><button type="button" class="btn btn-tonal" data-uc="${escapeHtml(a.id)}">Hapus</button></td>`).join('')}</tr>
        </tbody></table>`
      : '<div class="loading-box">Klik ikon timbangan pada artikel untuk membandingkan hingga 4 artikel.</div>';
    refs.compareBody.querySelectorAll('[data-uc]').forEach((b) =>
      b.addEventListener('click', () => {
        setCompared(state.compared.filter((a) => a.id !== b.dataset.uc));
        openCompareModal();
      })
    );
    refs.backdrop.hidden = false;
    refs.compareModal.hidden = false;
  }

  function openVerifyModal(q = '') {
    closeOverlays();
    refs.backdrop.hidden = false;
    refs.verifyModal.hidden = false;
    if (q) {
      refs.verifyQueryInput.value = q;
      runVerify(q);
    } else refs.verifyQueryInput.focus();
  }

  async function runVerify(q) {
    if (q.trim().length < 2) return;
    refs.verifyResult.innerHTML = '<div class="loading-box">Memeriksa OpenAlex, DOAJ, dan SINTA…</div>';
    try {
      const res = await fetch(`/api/verify?q=${encodeURIComponent(q.trim())}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal verifikasi');
      const p = data.primary;
      refs.verifyResult.innerHTML = `
        <div class="verify-report">
          <div class="vr-head">
            <div>
              <div class="vr-title"><h3>${escapeHtml(p.name || q)}</h3>${sintaBadge(p.sinta)}${qualityBadge(p, false)}</div>
              <div class="vr-meta">${p.issn ? `ISSN ${escapeHtml(p.issn)}` : 'Tanpa ISSN'} ${p.publisher ? `· ${escapeHtml(p.publisher)}` : ''}</div>
              ${p.id ? `<button type="button" id="vrPickBtn" class="btn btn-primary">Cari artikel di jurnal ini</button>` : ''}
            </div>
            <div class="vr-score"><strong>${p.score ?? '—'}</strong><span>${escapeHtml(p.label)}</span></div>
          </div>
          <div class="verify-mini-grid">
            ${miniStat('Sitasi 2 thn', formatNumber(p.stats?.twoYrCitedness))}
            ${miniStat('h-index', formatNumber(p.stats?.hIndex))}
            ${miniStat('Terbit terakhir', p.lastYear ?? '—')}
            ${miniStat('DOAJ', p.inDoaj ? 'Ya' : 'Tidak')}
            ${miniStat('i10-index', formatNumber(p.stats?.i10Index))}
            ${miniStat('Total karya', formatNumber(p.stats?.worksCount || 0))}
          </div>
          <p class="vr-sinta">${p.sinta ? `<strong>${sintaText(p.sinta)}.</strong> Sumber: <a href="${escapeHtml(p.sinta.decree.url)}" target="_blank" rel="noopener">${escapeHtml(p.sinta.decree.name)} ${icon('external', 'icon-sm')}</a>` : 'Tidak ditemukan di SK akreditasi SINTA 2022–2025.'}</p>
          ${verifyListHtml(p)}
        </div>`;
      const pick = el('vrPickBtn');
      if (pick) pick.addEventListener('click', () => {
        setProvider(DEFAULT_PROVIDER);
        state.selectedJournals = [{ id: p.id, name: p.name, issn: p.issn, publisher: p.publisher }];
        renderSelectedJournals();
        renderActiveChips();
        closeOverlays();
        setNav('results');
        startSearch();
      });
    } catch (err) {
      refs.verifyResult.innerHTML = `<div class="loading-box is-error">${escapeHtml(err.message)}</div>`;
    }
  }

  // Export
  function exportItems(items, fmt) {
    if (!items.length) return showToast('Tidak ada data untuk diexport.');
    const stamp = new Date().toISOString().slice(0, 10);
    const dl = (txt, name, mime) => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([txt], { type: mime }));
      a.download = name;
      a.click();
    };
    if (fmt === 'csv') {
      const h = ['Title', 'Authors', 'Journal', 'ISSN', 'Year', 'UpToDate', 'Citations', 'SINTA', 'SINTA_Until', 'Retraction', 'QualityScore', 'QualityTier', 'QualityLabel', 'IndexedIn', 'DOAJ', 'HIndex', 'TwoYrCitedness', 'OpenAccess', 'DOI', 'PDF_URL', 'Abstract', 'Folder', 'Note'];
      const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const upToDate = (i) => (typeof i.year === 'number' && i.year >= state.upToDateMinYear ? 'Ya' : 'Tidak');
      dl(`\uFEFF${h.join(',')}\n${items.map((i) => [i.title, i.authors.join('; '), i.journal, i.issn, i.year ?? '', upToDate(i), i.citations ?? '', i.sinta?.rank ?? '', i.sinta?.until ?? '', RETRACTION[retractionOf(i)?.status]?.label ?? '', i.verification?.score ?? '', i.verification?.tier ?? '', i.verification?.label ?? '', (i.indexes || []).join('; '), i.verification?.inDoaj ?? '', i.verification?.stats?.hIndex ?? '', i.verification?.stats?.twoYrCitedness ?? '', i.isOpenAccess, i.doi, i.pdfUrl, i.abstract, folderName(library.find(i.id)?.folderId), library.find(i.id)?.note ?? ''].map(esc).join(',')).join('\n')}`, `jurnallens-${stamp}.csv`, 'text/csv;charset=utf-8');
    } else if (fmt === 'json') dl(JSON.stringify(items, null, 2), `jurnallens-${stamp}.json`, 'application/json');
    else if (fmt === 'bib') dl(items.map((i, idx) => formatBibtex(i, idx + 1)).join('\n\n'), `jurnallens-${stamp}.bib`, 'application/x-bibtex');
    else if (fmt === 'ris') dl(items.map((i) => formatRis(i)).join('\n\n'), `jurnallens-${stamp}.ris`, 'application/x-research-info-systems');
    showToast(`Export ${items.length} artikel (.${fmt}) selesai.`);
  }

  // Bindings
  refs.topSearchForm.addEventListener('submit', (e) => {
    e.preventDefault();
    if (state.nav !== 'dashboard' && state.nav !== 'results') setNav('results');
    startSearch();
  });
  refs.stopBtn.addEventListener('click', () => {
    state.eventSource?.close();
    state.eventSource = null;
    setLoading(false);
    applyClientFiltersAndRender();
  });
  refs.sortSelect.addEventListener('change', applyClientFiltersAndRender);
  refs.quickFilterInput.addEventListener('input', applyClientFiltersAndRender);
  refs.toggleHideOutdatedBtn.addEventListener('click', () => {
    state.hideOutdated = !state.hideOutdated;
    applyClientFiltersAndRender();
  });
  refs.toggleHideLowBtn.addEventListener('click', () => {
    state.hideLowQuality = !state.hideLowQuality;
    applyClientFiltersAndRender();
  });

  [refs.openFilterBtn, refs.openFilterDrawerBtn2, refs.sidebarSettingsBtn, refs.heroFilterBtn].forEach((b) =>
    b.addEventListener('click', openFilterDrawer)
  );
  refs.applyFilterBtn.addEventListener('click', () => {
    closeOverlays();
    if (state.nav !== 'dashboard' && state.nav !== 'results') setNav('results');
    startSearch();
  });

  refs.closeFilterBtn.addEventListener('click', closeOverlays);
  refs.closeDetailBtn.addEventListener('click', closeOverlays);
  refs.closeSavedBtn.addEventListener('click', closeOverlays);
  refs.closeHistoryBtn.addEventListener('click', closeOverlays);
  refs.closeAccountBtn.addEventListener('click', closeOverlays);
  refs.closeCompareBtn.addEventListener('click', closeOverlays);
  refs.closeVerifyBtn.addEventListener('click', closeOverlays);
  refs.closeCiteBtn.addEventListener('click', closeOverlays);
  refs.closePreviewBtn.addEventListener('click', closeOverlays);
  refs.zoomOutBtn.addEventListener('click', () => preview?.viewer?.zoomBy(-0.25));
  refs.zoomInBtn.addEventListener('click', () => preview?.viewer?.zoomBy(0.25));
  refs.previewCiteBtn.addEventListener('click', () => preview && openCiteModal(preview.article));
  refs.previewDetailBtn.addEventListener('click', () => preview && openDetail(preview.article));
  refs.backdrop.addEventListener('click', closeOverlays);
  refs.closeErrorBtn.addEventListener('click', () => (refs.errorBar.hidden = true));

  refs.openCompareBtn.addEventListener('click', openCompareModal);
  refs.distVerifyLink.addEventListener('click', () => openVerifyModal());
  refs.inspectJournalBtn.addEventListener('click', () => openVerifyModal(state.activeArticle?.issn || state.activeArticle?.journal || ''));
  refs.verifyForm.addEventListener('submit', (e) => {
    e.preventDefault();
    runVerify(refs.verifyQueryInput.value);
  });

  refs.exportBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    refs.exportMenu.hidden = !refs.exportMenu.hidden;
  });
  refs.exportMenu.querySelectorAll('button[data-export]').forEach((b) =>
    b.addEventListener('click', () => {
      refs.exportMenu.hidden = true;
      exportItems(state.filtered, b.dataset.export);
    })
  );
  refs.exportSavedCsvBtn.addEventListener('click', () => exportItems(savedInFolder(), 'csv'));
  refs.clearSavedBtn.addEventListener('click', () => {
    const items = savedInFolder();
    if (window.confirm(`Hapus ${items.length} artikel ini beserta catatannya?`)) removeSaved(items.map((a) => a.id));
  });

  refs.citeTabs.forEach((t) =>
    t.addEventListener('click', () => {
      state.citeFormat = t.dataset.cite;
      syncCiteTabs();
      renderCiteBox();
      renderCiteModal();
    })
  );
  refs.copyCiteBtn.addEventListener('click', () => {
    if (state.activeArticle) copyCitation(citationFor(state.activeArticle), citeStyle(state.citeFormat));
  });
  refs.downloadCiteBtnDrawer.addEventListener('click', () => downloadCitation(state.activeArticle));
  refs.copyModalCiteBtn.addEventListener('click', () => {
    if (state.citeArticle) copyCitation(citationFor(state.citeArticle), citeStyle(state.citeFormat));
  });
  refs.downloadCiteBtn.addEventListener('click', () => downloadCitation(state.citeArticle));

  refs.resetAllBtn.addEventListener('click', () => {
    setProvider(DEFAULT_PROVIDER);
    state.selectedJournals = [];
    state.activeField = null;
    state.tierFilter = null;
    state.hideOutdated = false;
    state.hideLowQuality = false;
    setSinta([]);
    refs.keywordInput.value = '';
    setYearRange(2022, CURRENT_YEAR);
    renderSelectedJournals();
    renderActiveChips();
    refs.heroHeadline.textContent = 'Riset & Verifikasi Jurnal Spesifik Berbasis Keyword';
    renderFields();
    renderTopJournals();
    clearSearch();
    setNav('dashboard');
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.export-wrap')) refs.exportMenu.hidden = true;
    if (!e.target.closest('#journalChipBox')) refs.journalDropdown.hidden = true;
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeOverlays();
  });

  // Koleksi, riwayat, dan akun
  onLibrary('change', refreshLibraryViews);
  onLibrary('full', () => showToast('Penyimpanan browser penuh. Hapus sebagian artikel tersimpan.'));
  onLibrary('account', () => {
    const { user } = account;
    if (user?.id !== walletOwner) {
      walletOwner = user?.id;
      wallet.balance = null;
      // Harga dan pesan "masuk dulu" milik akun sebelumnya tidak berlaku lagi.
      for (const [id, summary] of summaries) if (summary.quote || summary.error) summaries.delete(id);
      refreshWallet();
    }
    renderAccountButton();
    if (user && !refs.accountModal.hidden && el('accountStatus')) el('accountStatus').textContent = accountStatusText();
  });
  onWallet(() => {
    renderAccountButton();
    if (!refs.detailDrawer.hidden) renderSummary();
    if (account.user && !refs.accountModal.hidden && !refs.accountBody.contains(document.activeElement?.closest('form'))) renderAccount();
  });
  refs.savedInvite.addEventListener('click', (e) => {
    const mode = e.target.closest('[data-invite]')?.dataset.invite;
    if (!mode) return;
    openAccountModal(openSavedDrawer, mode);
  });
  bindLibraryControls(refs.savedList);
  bindLibraryControls(refs.drawerLibrary);
  window.addEventListener('pagehide', () => [...pendingNotes.keys()].forEach(saveNote));

  refs.savedList.addEventListener('click', (e) => {
    const { os, rs } = e.target.closest('[data-os], [data-rs]')?.dataset || {};
    if (os) openDetail(library.find(os));
    if (rs) toggleSaved(library.find(rs));
  });
  refs.savedFolders.addEventListener('click', (e) => {
    const button = e.target.closest('button');
    if (!button) return;
    if ('folderNew' in button.dataset) return editFolder('new');
    if ('folderRename' in button.dataset) return editFolder(state.savedFolder);
    if ('folderDelete' in button.dataset) {
      if (window.confirm(`Hapus folder "${folderName(state.savedFolder)}"? Artikelnya tetap tersimpan.`)) deleteFolder(state.savedFolder);
      return;
    }
    state.savedFolder = button.dataset.folder;
    editFolder(null);
    renderSaved();
  });
  refs.folderForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = refs.folderNameInput.value;
    if (!name.trim()) return;
    if (state.editingFolder === 'new') state.savedFolder = addFolder(name);
    else renameFolder(state.editingFolder, name);
    editFolder(null);
    renderSaved();
  });
  refs.folderCancelBtn.addEventListener('click', () => editFolder(null));

  refs.drawerLibrary.addEventListener('click', (e) => {
    if (e.target.closest('[data-toggle-saved]')) toggleSaved(state.activeArticle);
  });
  refs.summaryBox.addEventListener('click', (e) => {
    const a = state.activeArticle;
    const summary = summaries.get(a.id);
    if (e.target.closest('[data-summarize]')) summarize(a, { refresh: summary?.refresh });
    if (e.target.closest('[data-summary-agree]')) summarize(a, { refresh: summary.refresh, agreedTokens: summary.quote.tokens });
    if (e.target.closest('[data-summary-account]')) openAccountModal(() => openDetail(a));
    if (e.target.closest('[data-summary-cancel]')) {
      summaries.set(a.id, summary.previous);
      renderSummary();
    }
  });
  refs.summaryRedoBtn.addEventListener('click', () => summarize(state.activeArticle, { refresh: true }));
  refs.similarDetails.addEventListener('toggle', () => {
    if (refs.similarDetails.open && !refs.similarDetails.dataset.state) loadLookup(refs.similarDetails, '/api/similar', renderSimilar);
  });
  refs.referencesDetails.addEventListener('toggle', () => {
    if (refs.referencesDetails.open && !refs.referencesDetails.dataset.state) loadLookup(refs.referencesDetails, '/api/references', renderReferences);
  });
  refs.detailBackBtn.addEventListener('click', () => {
    const stack = [...state.detailStack];
    openDetail(stack.pop(), { stack });
  });

  refs.historyList.addEventListener('click', (e) => {
    const { rerun, forget } = e.target.closest('[data-rerun], [data-forget]')?.dataset || {};
    if (forget) removeHistory(forget);
    if (!rerun) return;
    restoreSearch(library.history.find((h) => h.id === rerun).search);
    closeOverlays();
    setNav('results');
    startSearch();
  });
  refs.clearHistoryBtn.addEventListener('click', () => removeHistory(library.history.map((h) => h.id)));

  refs.accountBtn.addEventListener('click', () => openAccountModal());
  refs.accountBody.addEventListener('click', (e) => {
    const pack = e.target.closest('[data-buy]');
    if (pack) buy(pack);
    const action = e.target.closest('[data-account]')?.dataset.account;
    if (action === 'sync') syncNow();
    if (action === 'logout') logOut();
    if (action === 'google') goToGoogle(e.target.closest('button'));
    const mode = e.target.closest('[data-account-mode]')?.dataset.accountMode;
    if (mode) {
      accountDraft = { email: refs.accountBody.querySelector('[name="email"]').value };
      showAccountStep(mode);
    }
  });
  refs.accountBody.addEventListener('submit', (e) => {
    e.preventDefault();
    submitAccountForm(e.target);
  });

  const setBilingual = (on) => {
    refs.bilingualCheck.checked = on;
    localStorage.setItem(BILINGUAL_KEY, on ? 'on' : 'off');
  };
  refs.bilingualCheck.addEventListener('change', () => setBilingual(refs.bilingualCheck.checked));
  refs.translationOffBtn.addEventListener('click', () => {
    setBilingual(false);
    startSearch();
  });


  async function init() {
    const savedTheme = localStorage.getItem(THEME_KEY) || 'light';
    setTheme(savedTheme);
    loadStorage();
    refs.bilingualCheck.checked = localStorage.getItem(BILINGUAL_KEY) !== 'off';
    refreshWallet();
    startAccount().then(() => {
      finishTopup();
      finishGoogle();
      if (new URLSearchParams(location.search).has('isi-token')) {
        history.replaceState(null, '', location.pathname);
        openAccountModal();
      }
    });
    checkSavedRetractions();
    setProvider(DEFAULT_PROVIDER);
    setYearRange(2022, CURRENT_YEAR);
    refs.pageDate.textContent = new Date().toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' });

    try {
      const res = await fetch('/api/catalog');
      state.catalog = await res.json();
      renderPopular();
      renderFields();
      renderTopJournals();
    } catch {
      refs.errorText.textContent = 'Gagal memuat katalog jurnal.';
      refs.errorBar.hidden = false;
    }
  }

  init();
})();
