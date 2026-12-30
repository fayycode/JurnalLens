import * as cheerio from 'cheerio';

/**
 * Reconstruct plain text abstract from OpenAlex inverted index.
 */
export function reconstructInvertedAbstract(invertedIndex) {
  if (!invertedIndex || typeof invertedIndex !== 'object') return '';
  const words = [];
  for (const [word, positions] of Object.entries(invertedIndex)) {
    if (!Array.isArray(positions)) continue;
    for (const pos of positions) {
      if (typeof pos === 'number' && pos >= 0 && pos < 5000) {
        words[pos] = word;
      }
    }
  }
  return words.filter((w) => w !== undefined).join(' ').replace(/\s+/g, ' ').trim();
}

/**
 * Strip XML/HTML tags (e.g. JATS abstracts from Crossref) into clean text.
 */
export function stripHtml(input) {
  if (!input || typeof input !== 'string') return '';
  const $ = cheerio.load(input, null, false);
  return $.text().replace(/\s+/g, ' ').trim();
}

/**
 * Normalize DOI into bare identifier (e.g. "10.1038/s41586-024-00001-x").
 */
export function normalizeDoi(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .trim()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')
    .replace(/^doi:\s*/i, '')
    .trim();
}

/**
 * Normalize ISSN input to XXXX-XXXX when valid.
 */
export function normalizeIssn(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const cleaned = raw.toUpperCase().replace(/[^0-9X]/g, '');
  if (cleaned.length === 8) {
    return `${cleaned.slice(0, 4)}-${cleaned.slice(4)}`;
  }
  return '';
}

/**
 * Safe absolute URL resolver.
 */
export function resolveUrl(href, baseUrl) {
  if (!href) return '';
  try {
    return new URL(href, baseUrl).toString();
  } catch {
    return '';
  }
}

/**
 * Detect common anti-bot / CAPTCHA / access-denied HTML responses.
 */
export function detectBlockedPage(status, html = '') {
  if (status === 403 || status === 429 || status === 503) {
    if (/cloudflare|cf-browser-verification|captcha|recaptcha|hcaptcha|turnstile|just a moment|verify you are human/i.test(html)) {
      return 'Situs dilindungi tantangan anti-bot/CAPTCHA sehingga tidak dapat di-scrape otomatis.';
    }
    if (status === 429) {
      return 'Situs membatasi kecepatan permintaan (HTTP 429 Too Many Requests). Coba lagi beberapa saat lagi.';
    }
    return `Akses ke situs ditolak oleh server target (HTTP ${status}).`;
  }
  if (/cf-challenge-running|g-recaptcha|h-captcha|challenges\.cloudflare\.com\/turnstile/i.test(html) && html.length < 25000) {
    return 'Halaman dibatasi oleh CAPTCHA atau pemeriksaan anti-bot.';
  }
  return '';
}

/**
 * Extract rich scholarly metadata from an article HTML page (OJS, Google Scholar citation_* tags, Dublin Core, JSON-LD).
 */
export function extractArticleMetadata(html, pageUrl, fallbackJournal = '') {
  const $ = cheerio.load(html);

  const metaAll = (names) => {
    const values = [];
    for (const name of names) {
      $(`meta[name="${name}" i], meta[property="${name}" i]`).each((_, el) => {
        const val = ($(el).attr('content') || '').trim();
        if (val) values.push(val);
      });
    }
    return [...new Set(values)];
  };

  const metaFirst = (names) => metaAll(names)[0] || '';

  // Parse JSON-LD if available
  let jsonLd = {};
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const parsed = JSON.parse($(el).text());
      const items = Array.isArray(parsed) ? parsed : parsed['@graph'] || [parsed];
      for (const item of items) {
        if (item && /Article|Publication|Scholarly/i.test(String(item['@type'] || ''))) {
          jsonLd = item;
          break;
        }
      }
    } catch {
      // Ignore malformed JSON-LD
    }
  });

  const title =
    metaFirst(['citation_title', 'DC.Title', 'og:title']) ||
    (typeof jsonLd.headline === 'string' ? jsonLd.headline : '') ||
    (typeof jsonLd.name === 'string' ? jsonLd.name : '') ||
    $('h1.page_title, h1').first().text().replace(/\s+/g, ' ').trim();

  if (!title) return null;

  let authors = metaAll(['citation_author', 'DC.Creator.PersonalName', 'DC.Creator']);
  if (!authors.length && Array.isArray(jsonLd.author)) {
    authors = jsonLd.author
      .map((a) => (typeof a === 'string' ? a : a?.name || ''))
      .filter(Boolean);
  }
  if (!authors.length) {
    $('.authors .name, ul.authors li .name').each((_, el) => {
      const name = $(el).text().replace(/\s+/g, ' ').trim();
      if (name) authors.push(name);
    });
  }

  const rawDate =
    metaFirst([
      'citation_publication_date',
      'citation_online_date',
      'citation_date',
      'DC.Date.issued',
      'DC.Date.created',
      'article:published_time',
    ]) ||
    (typeof jsonLd.datePublished === 'string' ? jsonLd.datePublished : '');

  const yearMatch = String(rawDate).match(/(19|20)\d{2}/);
  const year = yearMatch ? Number(yearMatch[0]) : null;

  const doi = normalizeDoi(
    metaFirst(['citation_doi', 'DC.Identifier.DOI', 'bepress_citation_doi']) ||
      (jsonLd.identifier && typeof jsonLd.identifier === 'string' ? jsonLd.identifier : '')
  );

  const rawPdfUrl = metaFirst(['citation_pdf_url', 'bepress_citation_pdf_url']);
  const pdfFallback = $('a.obj_galley_link.pdf, a[href*="/article/download/"], a[href$=".pdf"]').first().attr('href') || '';
  const pdfUrl = resolveUrl(rawPdfUrl || pdfFallback, pageUrl);

  const journal =
    metaFirst(['citation_journal_title', 'DC.Source', 'og:site_name']) ||
    jsonLd.isPartOf?.name ||
    fallbackJournal ||
    '';

  const issn = normalizeIssn(metaFirst(['citation_issn', 'DC.Source.ISSN']) || jsonLd.isPartOf?.issn || '');

  const abstract = stripHtml(
    metaFirst(['citation_abstract', 'DC.Description', 'description', 'og:description']) ||
      (typeof jsonLd.description === 'string' ? jsonLd.description : '') ||
      $('.item.abstract .value, .abstract p, #articleAbstract p').first().text()
  );

  const keywords = metaAll(['citation_keywords', 'citation_keyword', 'DC.Subject', 'keywords'])
    .flatMap((k) => k.split(/[,;]/))
    .map((k) => k.trim())
    .filter(Boolean)
    .slice(0, 12);

  const volume = metaFirst(['citation_volume', 'DC.Source.Volume']);
  const issue = metaFirst(['citation_issue', 'DC.Source.Issue']);
  const firstPage = metaFirst(['citation_firstpage']);
  const lastPage = metaFirst(['citation_lastpage']);
  const pages = firstPage && lastPage ? `${firstPage}-${lastPage}` : firstPage || '';

  return {
    id: doi || pageUrl,
    title: title.replace(/\s+/g, ' ').trim(),
    authors: [...new Set(authors)].slice(0, 30),
    year,
    date: rawDate || (year ? String(year) : ''),
    journal,
    issn,
    volume,
    issue,
    pages,
    doi,
    url: doi ? `https://doi.org/${doi}` : pageUrl,
    landingUrl: pageUrl,
    pdfUrl,
    abstract,
    keywords,
    citations: null,
    isOpenAccess: Boolean(pdfUrl),
    source: 'ojs',
  };
}

/**
 * Extract candidate article URLs from an OJS search/archive/issue page.
 */
export function extractOjsArticleLinks(html, baseUrl) {
  const $ = cheerio.load(html);
  const links = new Set();

  $('a[href]').each((_, el) => {
    const rawHref = ($(el).attr('href') || '').trim();
    if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('javascript:')) return;
    const abs = resolveUrl(rawHref, baseUrl);
    if (!abs) return;

    try {
      const target = new URL(abs);
      const base = new URL(baseUrl);
      if (target.hostname !== base.hostname) return;

      // Match standard OJS article view URLs (e.g. /article/view/1234) and common journal article paths
      if (
        /\/article\/view\/\d+(?:\/[^/?#]+)?\/?$/i.test(target.pathname) &&
        !/\/download\//i.test(target.pathname)
      ) {
        // Strip galley ID suffix if present (/article/view/1234/567 -> /article/view/1234)
        const normalizedPath = target.pathname.replace(/(\/article\/view\/\d+)\/\d+\/?$/i, '$1');
        target.pathname = normalizedPath;
        target.search = '';
        target.hash = '';
        links.add(target.toString());
      } else if (/\/(paper|articles|manuscript)\/(view|detail)\//i.test(target.pathname)) {
        target.hash = '';
        links.add(target.toString());
      }
    } catch {
      // ignore invalid URLs
    }
  });

  return [...links];
}
