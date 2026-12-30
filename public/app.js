(() => {
  'use strict';

  const SAVED_KEY = 'jurnalscope_saved_v2';
  const COMPARE_KEY = 'jurnalscope_compare_v2';
  const THEME_KEY = 'jurnalscope_theme_v1';
  const CURRENT_YEAR = new Date().getFullYear();

  const ICONS = {
    cpu: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/></svg>`,
    spark: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/></svg>`,
    flask: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M10 2v7.31L4.6 18.6A2 2 0 0 0 6.3 21.5h11.4a2 2 0 0 0 1.7-2.9L14 9.31V2"/></svg>`,
    heart: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></svg>`,
    briefcase: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect width="20" height="14" x="2" y="7" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/></svg>`,
    leaf: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"/></svg>`,
    dna: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M15 2c-1.8 2-2.5 4-2.8 6"/><path d="M9 22c1.8-2 2.5-4 2.8-6"/></svg>`,
    book: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/></svg>`,
  };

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
    results: [],
    filtered: [],
    saved: [],
    compareIds: [],
    activeArticle: null,
    citeArticle: null,
    citeFormat: 'apa',
    eventSource: null,
    totalAvailable: null,
    currentKeyword: '',
  };

  const el = (id) => document.getElementById(id);

  el('sourcePills').innerHTML = PROVIDERS.map((p) => `<button type="button" class="source-pill" data-provider="${p.id}" title="${escapeHtml(p.hint)}">${p.label}</button>`).join('');
  el('drawerProviderGrid').innerHTML = PROVIDERS.map((p) => `<label class="f-pill-radio"><input type="radio" name="drawerProvider" value="${p.id}" /><span>${p.label}</span></label>`).join('');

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
    openVerifyBtn: el('openVerifyBtn'),
    activeProviderLabel: el('activeProviderLabel'),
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
    if (tier === 'excellent' || tier === 'good') return '✓';
    if (tier === 'caution') return '!';
    if (tier === 'low') return '✕';
    return '?';
  }

  function qualityBadge(v, clickable = true) {
    if (!v) return '';
    const tier = v.tier || 'unknown';
    const label = v.label || 'Belum Ada Skor';
    const score = typeof v.score === 'number' ? ` · ${v.score}` : '';
    return `<span class="q-badge q-${escapeHtml(tier)}" ${clickable ? `data-verify-q="${escapeHtml(v.issn || v.name || '')}"` : ''}>${qualityIcon(tier)} ${escapeHtml(label)}${score}</span>`;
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
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop();
        lines.filter(Boolean).forEach((line) => {
          const found = JSON.parse(line);
          setCover(found.key, found.id ? { url: `/api/cover/${found.id}`, kind: found.kind } : null);
        });
      }
    } catch {
      /* koneksi putus: sisanya memakai sampul buatan di bawah */
    }
    items.forEach((i) => coverPending.has(i.key) && setCover(i.key, null));
  }

  function highlight(text, kw) {
    const safe = escapeHtml(text || '');
    const tokens = String(kw || '').trim().split(/\s+/).filter((t) => t.length >= 2).slice(0, 5);
    if (!tokens.length) return safe;
    const re = new RegExp(`(${tokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
    return safe.replace(re, '<mark>$1</mark>');
  }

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

    state.nav = nav;
    refs.navItems.forEach((btn) => btn.classList.toggle('active', btn.dataset.nav === nav));
    refs.pageTitle.textContent = VIEW_TITLES[nav] || 'Dashboard';

    refs.viewDashboard.hidden = nav !== 'dashboard';
    refs.resultsSection.hidden = !(nav === 'dashboard' || nav === 'results');
    refs.viewFields.hidden = nav !== 'fields';
    refs.viewJournals.hidden = nav !== 'journals';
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
    try { state.saved = JSON.parse(localStorage.getItem(SAVED_KEY) || '[]'); } catch { state.saved = []; }
    try { state.compareIds = JSON.parse(localStorage.getItem(COMPARE_KEY) || '[]'); } catch { state.compareIds = []; }
    updateBadges();
  }

  function updateBadges() {
    refs.navSavedCount.textContent = String(state.saved.length);
    refs.navSavedCount.hidden = state.saved.length === 0;
    refs.compareBadge.textContent = String(state.compareIds.length);
    refs.compareBadge.hidden = state.compareIds.length === 0;
  }

  // Provider sync
  function setProvider(provider) {
    state.provider = provider;
    refs.activeProviderLabel.textContent = PROVIDER_LABELS[provider] || provider;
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
          `<span class="journal-chip">${escapeHtml(j.name)}<button type="button" data-rm="${idx}">×</button></span>`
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
      : '<div class="loading-box" style="padding:10px">Tidak ditemukan</div>';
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
          <span class="field-icon">${ICONS[f.icon] || ICONS.book}</span>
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
              <span style="margin-top:3px">${v ? qualityBadge(v, false) : ''}</span>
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
      chips.push(`<span class="active-chip">Jurnal: ${escapeHtml(j.name)} <button type="button" data-rmj="${idx}">×</button></span>`)
    );
    if (state.activeField) {
      chips.push(`<span class="active-chip">Bidang: ${escapeHtml(state.activeField.name)} <button type="button" data-rmf="1">×</button></span>`);
    }
    if (state.tierFilter) {
      chips.push(`<span class="active-chip">Kualitas: ${escapeHtml(state.tierFilter)} <button type="button" data-rmt="1">×</button></span>`);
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
      refs.yearChart.innerHTML = '<div class="loading-box" style="width:100%">Grafik muncul setelah hasil tersedia</div>';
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
      { key: 'excellent', label: 'Sangat Baik (≥80)', color: '#1bb6d6', count: state.results.filter((i) => i.verification?.tier === 'excellent').length },
      { key: 'good', label: 'Baik (60–79)', color: '#2f7fc4', count: state.results.filter((i) => i.verification?.tier === 'good').length },
      { key: 'caution', label: 'Perlu Dicek (40–59)', color: '#3bb8a6', count: state.results.filter((i) => i.verification?.tier === 'caution').length },
      { key: 'low', label: 'Kurang Bagus (<40)', color: '#10212e', count: state.results.filter((i) => i.verification?.tier === 'low' || i.verification?.tier === 'unknown').length },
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

  function startSearch({ isShowcase = false } = {}) {
    if (state.eventSource) {
      state.eventSource.close();
      state.eventSource = null;
    }
    refs.errorBar.hidden = true;
    refs.noteBar.hidden = true;

    const keyword = refs.keywordInput.value.trim();
    const yearFrom = refs.yearFromInput.value.trim();
    const yearTo = refs.yearToInput.value.trim();
    const limit = isShowcase ? '12' : refs.limitSelect.value;
    const minCitations = document.querySelector('input[name="minCitations"]:checked')?.value || '0';
    const minQuality = document.querySelector('input[name="minQuality"]:checked')?.value || '0';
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
    if (refs.hasDoiCheck.checked) params.set('hasDoi', 'true');
    if (refs.hasAbstractCheck.checked) params.set('hasAbstract', 'true');
    if (refs.hasPdfCheck.checked) params.set('hasPdf', 'true');

    state.results = [];
    state.filtered = [];
    state.currentKeyword = keyword;
    state.totalAvailable = null;
    refs.quickFilterInput.value = '';
    refs.resultsHeading.textContent = isShowcase ? 'Artikel Pilihan Terverifikasi' : `Hasil: "${keyword || state.selectedJournals[0]?.name || 'Jurnal'}"`;
    if (!isShowcase && keyword) {
      refs.heroHeadline.textContent = `Menampilkan artikel paling relevan untuk "${keyword}"`;
    }
    refs.cardsContainer.innerHTML = '<div class="loading-box">Mencari judul &amp; abstrak paling relevan…</div>';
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
      setLoading(false);
      if (summary.note) {
        refs.noteText.textContent = summary.note;
        refs.noteBar.hidden = false;
      }
      applyClientFiltersAndRender();
      if (!state.results.length) {
        refs.cardsContainer.innerHTML = '<div class="loading-box">Tidak ditemukan artikel relevan untuk filter tersebut. Coba ubah kata kunci atau rentang tahun.</div>';
      } else if (!isShowcase) {
        showToast(`${state.results.length} artikel relevan ditemukan.`);
      }
    });

    es.addEventListener('error', (e) => {
      let msg = 'Koneksi terputus saat mengambil data.';
      if (e.data) {
        try { msg = JSON.parse(e.data).message || msg; } catch {}
      }
      es.close();
      state.eventSource = null;
      setLoading(false);
      refs.errorText.textContent = msg;
      refs.errorBar.hidden = false;
      if (!state.results.length) {
        refs.cardsContainer.innerHTML = '<div class="loading-box">Pencarian gagal. Coba lagi, atau pilih sumber data lain di atas.</div>';
      }
    });
  }

  // Artikel dari indeks terkurasi tidak dianggap rendah hanya karena skor jurnalnya belum ada.
  const isLowQuality = (i) => (i.verification?.score ?? (i.isCurated ? 100 : 0)) < 40;

  /** "Terverifikasi: DOAJ 12, PubMed 9" untuk pencarian gabungan, atau nama sumbernya saja. */
  function sourceSummary() {
    const isCombined = state.provider === 'verified' || state.provider === 'all';
    if (!isCombined) return PROVIDER_LABELS[state.results[0]?.source || state.provider];
    const counts = new Map();
    for (const { source } of state.results) counts.set(source, (counts.get(source) || 0) + 1);
    const parts = [...counts].sort((a, b) => b[1] - a[1]).map(([source, n]) => `${PROVIDER_LABELS[source] || source} ${n}`);
    return `${PROVIDER_LABELS[state.provider]}${parts.length ? `: ${parts.join(', ')}` : ''}`;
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

    const kw = refs.quickFilterInput.value.trim() || state.currentKeyword;

    refs.cardsContainer.innerHTML = items
      .map((item, idx) => {
        const authors = item.authors.length ? item.authors.slice(0, 3).join(', ') + (item.authors.length > 3 ? ` +${item.authors.length - 3}` : '') : 'Penulis tidak tersedia';
        const isOutdated = typeof item.year === 'number' && item.year < state.upToDateMinYear;
        const isFresh = typeof item.year === 'number' && item.year >= CURRENT_YEAR - 1;
        const isSaved = state.saved.some((s) => s.id === item.id);
        const isCompared = state.compareIds.includes(item.id);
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
                    ${item.year ? `<span class="meta-pill">${escapeHtml(item.year)}</span>` : ''}
                    ${qualityBadge(item.verification)}
                    ${isOutdated ? `<span class="fresh-badge fresh-outdated">Kurang Up-to-Date</span>` : isFresh ? `<span class="fresh-badge fresh-new">Up-to-Date</span>` : ''}
                  </div>
                  <div class="ac-sub">${escapeHtml(item.journal || 'Jurnal')}${item.issn ? ` · ISSN ${escapeHtml(item.issn)}` : ''} · ${escapeHtml(authors)}</div>
                </div>
              </div>
              <div class="ac-right">
                <span class="cite-stat">Sitasi: <strong>${typeof item.citations === 'number' ? item.citations.toLocaleString('id-ID') : '—'}</strong></span>
                <button type="button" class="round-icon-btn${isCompared ? ' active' : ''}" data-cmp="${idx}" title="Bandingkan">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="M7 21h10"/><path d="M12 3v18"/></svg>
                </button>
                <button type="button" class="round-icon-btn${isSaved ? ' active' : ''}" data-save="${idx}" title="Simpan">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="${isSaved ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2"><path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/></svg>
                </button>
              </div>
            </div>
            <div class="ac-bottom">
              <div class="reasons-row">
                ${reasons
                  .map(
                    (r) => `<span class="reason-item"><span class="reason-dot"><svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5"><polyline points="20 6 9 17 4 12"/></svg></span><span>${escapeHtml(r)}</span></span>`
                  )
                  .join('')}
              </div>
              <div class="ac-bottom-actions">
                <button type="button" class="cite-btn" data-cite-open="${idx}" title="Kutip artikel ini">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M9.6 5.4C6.2 6.6 4 9.7 4 13.4V19h6.6v-6.6H7.4c.1-2 1.3-3.4 3.3-4.1L9.6 5.4Zm10 0c-3.4 1.2-5.6 4.3-5.6 8V19H20v-6.6h-3.4c.1-2 1.3-3.4 3.3-4.1l-.3-2.9Z"/></svg>
                  Kutip
                </button>
                <button type="button" class="cite-btn" data-preview="${idx}" title="Baca artikel di sini">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>
                  Preview
                </button>
                <button type="button" class="detail-btn" data-open="${idx}">Lihat detail →</button>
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
        const it = items[Number(b.dataset.save)];
        const idx = state.saved.findIndex((s) => s.id === it.id);
        if (idx >= 0) {
          state.saved.splice(idx, 1);
          showToast('Dihapus dari tersimpan.');
        } else {
          state.saved.unshift(it);
          showToast('Disimpan ke koleksi.');
        }
        localStorage.setItem(SAVED_KEY, JSON.stringify(state.saved));
        updateBadges();
        renderCards();
      })
    );
    refs.cardsContainer.querySelectorAll('[data-cmp]').forEach((b) =>
      b.addEventListener('click', () => {
        const it = items[Number(b.dataset.cmp)];
        const idx = state.compareIds.indexOf(it.id);
        if (idx >= 0) state.compareIds.splice(idx, 1);
        else {
          if (state.compareIds.length >= 4) return showToast('Maksimal 4 artikel.');
          state.compareIds.push(it.id);
          if (!state.saved.some((s) => s.id === it.id)) {
            state.saved.push(it);
            localStorage.setItem(SAVED_KEY, JSON.stringify(state.saved));
          }
        }
        localStorage.setItem(COMPARE_KEY, JSON.stringify(state.compareIds));
        updateBadges();
        renderCards();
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

  const formatNumber = (n) => (typeof n === 'number' ? n.toLocaleString('id-ID') : '—');

  function miniStat(label, value) {
    return `<div class="verify-mini-stat"><span>${label}</span><strong>${escapeHtml(value)}</strong></div>`;
  }

  function verifyListHtml(v) {
    const row = (kind, icon, text) => `<li class="${kind}"><span aria-hidden="true">${icon}</span><span>${escapeHtml(text)}</span></li>`;
    return `<ul class="verify-list">${(v.checks || []).map((c) => row('ok', '✓', c)).join('')}${(v.warnings || []).map((w) => row('warn', '!', w)).join('')}</ul>`;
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

  function openDetail(a) {
    state.activeArticle = a;
    closeOverlays();
    refs.drawerThumb.innerHTML = thumbHtml(a);
    refs.drawerBadges.innerHTML = [
      `<span class="meta-pill">${escapeHtml(PROVIDER_LABELS[a.source] || a.source || '')}</span>`,
      qualityBadge(a.verification, false),
    ].join('');
    refs.drawerJournal.textContent = [a.journal, a.year].filter(Boolean).join(' · ');
    refs.drawerTitle.textContent = a.title;
    renderDrawerAuthors(a.authors);

    const doiHref = a.doi ? `https://doi.org/${encodeURIComponent(a.doi)}` : safeHref(a.url);
    const pdfHref = safeHref(a.pdfUrl);
    refs.drawerActions.innerHTML = `<button type="button" class="btn-primary-grad">Preview artikel</button>${doiHref ? `<a class="soft-cta-pill" href="${doiHref}" target="_blank" rel="noopener">${a.doi ? 'Buka DOI' : 'Buka artikel'} ↗</a>` : ''}${pdfHref ? `<a class="soft-cta-pill" href="${pdfHref}" target="_blank" rel="noopener">Unduh PDF ↗</a>` : ''}`;

    refs.drawerActions.querySelector('button').addEventListener('click', () => openPreview(a));

    const [pageStart, pageEnd] = String(a.pages || '').split(/[-–]/);
    const pages = pageEnd && pageEnd !== pageStart ? `${pageStart}–${pageEnd}` : pageStart;
    const volume = [a.volume ? `Vol. ${a.volume}` : '', a.issue ? `No. ${a.issue}` : '', pages ? `hlm. ${pages}` : ''].filter(Boolean).join(', ');
    refs.drawerMeta.innerHTML = [
      ['DOI', a.doi],
      ['ISSN', a.issn],
      ['Indeks', (a.indexes || []).join(', ')],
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

    refs.drawerReasons.innerHTML = (a.matchReasons || ['Cocok pencarian']).map((r) => `<span class="reason-item"><span class="reason-dot">✓</span><span>${escapeHtml(r)}</span></span>`).join('');
    refs.drawerAbstract.innerHTML = a.abstract ? highlight(a.abstract, state.currentKeyword) : '<em>Abstrak tidak tersedia.</em>';
    if (a.keywords?.length) {
      refs.drawerKeywords.innerHTML = a.keywords.map((k) => `<span class="meta-pill">${escapeHtml(k)}</span>`).join('');
      refs.drawerKeywordsWrap.hidden = false;
    } else refs.drawerKeywordsWrap.hidden = true;

    syncCiteTabs();
    renderCiteBox();
    refs.backdrop.hidden = false;
    refs.detailDrawer.hidden = false;
    refs.detailDrawer.querySelector('.drawer-body').scrollTop = 0;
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
        <p class="drawer-abstract">${a.abstract ? highlight(a.abstract, state.currentKeyword) : 'Abstrak tidak tersedia untuk artikel ini.'}</p>
        ${a.keywords?.length ? `<div class="tags-wrap">${a.keywords.map((k) => `<span class="meta-pill">${escapeHtml(k)}</span>`).join('')}</div>` : ''}
      </div>`;
    refs.previewBody.scrollTop = 0;
  }

  async function openPreview(a) {
    closeOverlays();
    const session = { abort: new AbortController(), article: a, viewer: null, blobUrl: '' };
    preview = session;
    const { signal } = session.abort;

    refs.previewTitle.textContent = a.title;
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

  function openSavedDrawer() {
    closeOverlays();
    refs.savedFooter.hidden = !state.saved.length;
    refs.savedList.innerHTML = state.saved.length
      ? state.saved.map((a, idx) => `<div class="saved-item"><div class="saved-row">${thumbHtml(a, 'j-thumb-sm')}<div class="saved-info"><strong data-os="${idx}">${escapeHtml(a.title)}</strong><span class="f-hint">${escapeHtml(a.journal || '')} · ${a.year || '—'}</span></div><button type="button" class="text-link" data-rs="${idx}">Hapus</button></div></div>`).join('')
      : '<div class="loading-box">Belum ada artikel tersimpan.</div>';
    refs.savedList.querySelectorAll('[data-os]').forEach((n) => n.addEventListener('click', () => openDetail(state.saved[Number(n.dataset.os)])));
    refs.savedList.querySelectorAll('[data-rs]').forEach((n) => n.addEventListener('click', () => {
      state.saved.splice(Number(n.dataset.rs), 1);
      localStorage.setItem(SAVED_KEY, JSON.stringify(state.saved));
      updateBadges();
      renderCards();
      openSavedDrawer();
    }));
    refs.backdrop.hidden = false;
    refs.savedDrawer.hidden = false;
  }

  function openCompareModal() {
    closeOverlays();
    const pool = [...state.results, ...state.saved];
    const items = state.compareIds.map((id) => pool.find((x) => x.id === id)).filter(Boolean);
    refs.compareBody.innerHTML = items.length
      ? `<table class="compare-table"><tbody>
          <tr><th>Judul</th>${items.map((a) => `<td><strong>${escapeHtml(a.title)}</strong></td>`).join('')}</tr>
          <tr><th>Jurnal</th>${items.map((a) => `<td>${escapeHtml(a.journal || '—')}</td>`).join('')}</tr>
          <tr><th>Kualitas</th>${items.map((a) => `<td>${qualityBadge(a.verification, false)}</td>`).join('')}</tr>
          <tr><th>Tahun</th>${items.map((a) => `<td>${escapeHtml(a.year || '—')}</td>`).join('')}</tr>
          <tr><th>Sitasi</th>${items.map((a) => `<td>${typeof a.citations === 'number' ? a.citations.toLocaleString('id-ID') : '—'}</td>`).join('')}</tr>
          <tr><th>Aksi</th>${items.map((a) => `<td><button type="button" class="soft-cta-pill" data-uc="${escapeHtml(a.id)}">Hapus</button></td>`).join('')}</tr>
        </tbody></table>`
      : '<div class="loading-box">Klik ikon timbangan pada artikel untuk membandingkan hingga 4 artikel.</div>';
    refs.compareBody.querySelectorAll('[data-uc]').forEach((b) =>
      b.addEventListener('click', () => {
        state.compareIds = state.compareIds.filter((id) => id !== b.dataset.uc);
        localStorage.setItem(COMPARE_KEY, JSON.stringify(state.compareIds));
        updateBadges();
        renderCards();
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
    refs.verifyResult.innerHTML = '<div class="loading-box">Memeriksa OpenAlex &amp; DOAJ…</div>';
    try {
      const res = await fetch(`/api/verify?q=${encodeURIComponent(q.trim())}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal verifikasi');
      const p = data.primary;
      refs.verifyResult.innerHTML = `
        <div class="verify-report">
          <div class="vr-head">
            <div>
              <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><h3 style="margin:0">${escapeHtml(p.name || q)}</h3>${qualityBadge(p, false)}</div>
              <div class="vr-meta">${p.issn ? `ISSN ${escapeHtml(p.issn)}` : 'Tanpa ISSN'} ${p.publisher ? `· ${escapeHtml(p.publisher)}` : ''}</div>
              ${p.id ? `<button type="button" id="vrPickBtn" class="btn-primary-grad" style="margin-top:8px;height:32px;font-size:12px">Cari artikel di jurnal ini</button>` : ''}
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
      refs.verifyResult.innerHTML = `<div class="loading-box" style="color:var(--danger)">${escapeHtml(err.message)}</div>`;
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
      const h = ['Title', 'Authors', 'Journal', 'ISSN', 'Year', 'UpToDate', 'Citations', 'QualityScore', 'QualityTier', 'QualityLabel', 'IndexedIn', 'DOAJ', 'HIndex', 'TwoYrCitedness', 'OpenAccess', 'DOI', 'PDF_URL', 'Abstract'];
      const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const upToDate = (i) => (typeof i.year === 'number' && i.year >= state.upToDateMinYear ? 'Ya' : 'Tidak');
      dl(`\uFEFF${h.join(',')}\n${items.map((i) => [i.title, i.authors.join('; '), i.journal, i.issn, i.year ?? '', upToDate(i), i.citations ?? '', i.verification?.score ?? '', i.verification?.tier ?? '', i.verification?.label ?? '', (i.indexes || []).join('; '), i.verification?.inDoaj ?? '', i.verification?.stats?.hIndex ?? '', i.verification?.stats?.twoYrCitedness ?? '', i.isOpenAccess, i.doi, i.pdfUrl, i.abstract].map(esc).join(',')).join('\n')}`, `jurnallens-${stamp}.csv`, 'text/csv;charset=utf-8');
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
  refs.openVerifyBtn.addEventListener('click', () => openVerifyModal());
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
  refs.exportSavedCsvBtn.addEventListener('click', () => exportItems(state.saved, 'csv'));
  refs.clearSavedBtn.addEventListener('click', () => {
    state.saved = [];
    localStorage.setItem(SAVED_KEY, '[]');
    updateBadges();
    openSavedDrawer();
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
    refs.keywordInput.value = '';
    setYearRange(2022, CURRENT_YEAR);
    renderSelectedJournals();
    renderActiveChips();
    refs.heroHeadline.textContent = 'Riset & Verifikasi Jurnal Spesifik Berbasis Keyword';
    setNav('dashboard');
    loadShowcase();
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.export-wrap')) refs.exportMenu.hidden = true;
    if (!e.target.closest('#journalChipBox')) refs.journalDropdown.hidden = true;
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeOverlays();
  });

  function loadShowcase() {
    const typed = refs.keywordInput.value;
    refs.keywordInput.value = 'artificial intelligence';
    setYearRange(2022, CURRENT_YEAR);
    startSearch({ isShowcase: true });
    refs.keywordInput.value = typed;
  }

  async function init() {
    const savedTheme = localStorage.getItem(THEME_KEY) || 'light';
    setTheme(savedTheme);
    loadStorage();
    setProvider(DEFAULT_PROVIDER);
    syncYearSliderVisual();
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
    // Pengguna bisa sudah mencari selagi katalog dimuat; hasilnya jangan ditimpa contoh.
    if (!state.currentKeyword) loadShowcase();
  }

  init();
})();
