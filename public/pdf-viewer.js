/**
 * Penampil PDF ringan di atas pdf.js: halaman digambar saat mendekati layar dan dibuang saat menjauh,
 * supaya dokumen ratusan halaman tetap ringan di HP.
 */
import * as pdfjs from '/vendor/pdfjs/legacy/build/pdf.min.mjs';

pdfjs.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/legacy/build/pdf.worker.min.mjs';

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 3;
const MAX_PIXEL_RATIO = 2;

/** Mengembalikan null bila `signal` dibatalkan sebelum dokumen siap, tanpa menyentuh `scroller`. */
export async function openPdf(data, scroller, { signal, onPage, onZoom }) {
  const task = pdfjs.getDocument({
    data,
    cMapUrl: '/vendor/pdfjs/cmaps/',
    cMapPacked: true,
    standardFontDataUrl: '/vendor/pdfjs/standard_fonts/',
    isEvalSupported: false,
  });
  const doc = await task.promise;
  const first = (await doc.getPage(1)).getViewport({ scale: 1 });
  if (signal.aborted) {
    task.destroy();
    return null;
  }
  const pages = Array.from({ length: doc.numPages }, (_, i) => {
    const node = document.createElement('div');
    node.className = 'pdf-page';
    node.setAttribute('role', 'img');
    node.setAttribute('aria-label', `Halaman ${i + 1}`);
    return { number: i + 1, node, width: first.width, height: first.height, render: null, near: false };
  });
  const list = document.createElement('div');
  list.className = 'pdf-pages';
  list.append(...pages.map((p) => p.node));
  scroller.replaceChildren(list);

  let zoom = 1;

  const fitWidth = () => Math.min(scroller.clientWidth - 24, 900);

  function layout(page) {
    const width = Math.max(120, fitWidth() * zoom);
    page.node.style.width = `${width}px`;
    page.node.style.height = `${(width * page.height) / page.width}px`;
  }

  function clear(page) {
    page.render?.cancel();
    page.render = null;
    page.node.replaceChildren();
  }

  async function draw(page) {
    const token = { cancel: () => {} };
    page.render = token;
    const source = await doc.getPage(page.number);
    if (page.render !== token) return;
    const base = source.getViewport({ scale: 1 });
    if (base.width !== page.width || base.height !== page.height) {
      page.width = base.width;
      page.height = base.height;
      layout(page);
    }
    const cssWidth = page.node.clientWidth;
    const ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
    const viewport = source.getViewport({ scale: (cssWidth / base.width) * ratio });
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    const job = source.render({ canvasContext: canvas.getContext('2d'), viewport });
    token.cancel = () => job.cancel();
    try {
      await job.promise;
      if (page.render === token) page.node.replaceChildren(canvas);
    } catch (err) {
      if (err?.name !== 'RenderingCancelledException') throw err;
    }
  }

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        const page = pages[Number(entry.target.dataset.index)];
        page.near = entry.isIntersecting;
        if (!page.near) clear(page);
        else if (!page.render) draw(page);
      });
    },
    { root: scroller, rootMargin: '900px 0px' }
  );

  function reportPage() {
    const middle = scroller.scrollTop + scroller.clientHeight / 2;
    let current = 1;
    for (const page of pages) {
      if (page.node.offsetTop > middle) break;
      current = page.number;
    }
    onPage(current, pages.length);
  }

  function relayout() {
    const position = scroller.scrollTop / (scroller.scrollHeight || 1);
    pages.forEach(layout);
    scroller.scrollTop = position * scroller.scrollHeight;
    pages.filter((p) => p.near).forEach((p) => {
      p.render?.cancel();
      draw(p);
    });
    reportPage();
  }

  function setZoom(next) {
    zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(next * 100) / 100));
    onZoom(zoom, zoom <= MIN_ZOOM, zoom >= MAX_ZOOM);
    relayout();
  }

  let lastWidth = scroller.clientWidth;
  const resizer = new ResizeObserver(() => {
    if (scroller.clientWidth === lastWidth) return;
    lastWidth = scroller.clientWidth;
    relayout();
  });

  pages.forEach((page, i) => {
    page.node.dataset.index = i;
    layout(page);
    observer.observe(page.node);
  });
  scroller.scrollTop = 0;
  scroller.addEventListener('scroll', reportPage, { passive: true });
  resizer.observe(scroller);
  onZoom(zoom, false, false);
  reportPage();

  return {
    zoomBy: (step) => setZoom(zoom + step),
    destroy() {
      observer.disconnect();
      resizer.disconnect();
      scroller.removeEventListener('scroll', reportPage);
      pages.forEach(clear);
      task.destroy();
    },
  };
}
