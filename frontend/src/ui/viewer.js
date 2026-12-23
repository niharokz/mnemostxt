// Viewer for files that are not text: images (zoom with the wheel, pinch or
// the buttons; drag to move), PDFs (Android's own renderer on the phone, pdf.js
// elsewhere — loaded only when needed), Excel .xlsx sheets (a table per sheet,
// read-only), binary files (with "Open as text anyway") and encrypted notes
// that are still locked (with "Unlock").
import { extname } from '../core/paths.js';
import { readXlsx, colName } from '../core/xlsx.js';
import { h } from './dom.js';

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.avif': 'image/avif', '.bmp': 'image/bmp', '.ico': 'image/x-icon' };

let pdfjs = null;
async function loadPdfjs() {
  if (pdfjs) return pdfjs;
  pdfjs = await import('pdfjs-dist');
  const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  return pdfjs;
}

const kb = (n) => (n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);

export class Viewer {
  constructor(app) {
    this.app = app;
    this.el = h('section.viewer');
    this.url = null;
    this.token = 0;
  }

  async show(doc) {
    const token = ++this.token;
    this.doc = doc;
    this.bytes = doc.bytes;
    if (this.url) { URL.revokeObjectURL(this.url); this.url = null; }
    this.io?.disconnect();
    this.el.replaceChildren();
    if (doc.kind === 'image') {
      this.url = URL.createObjectURL(new Blob([doc.bytes], { type: MIME[extname(doc.path)] || 'image/*' }));
      this.showImage(doc);
    } else if (doc.kind === 'sheet') {
      await this.showSheet(doc, token);
    } else if (doc.kind === 'pdf' && this.app.backend.android?.pdfOpen) {
      await this.showPdfAndroid(doc, token);
    } else if (doc.kind === 'pdf') {
      const pages = h('div.v-pdf');
      this.el.append(h('div.v-bar', {}, h('div.v-info.muted', {}, `PDF · ${kb(doc.size)}`), h('span.grow'), ...this.zoomButtons(pages)), pages);
      this.pinch(pages, pages);
      try {
        const lib = await loadPdfjs();
        const pdf = await lib.getDocument({ data: doc.bytes.slice() }).promise;
        if (token !== this.token) return;
        this.el.querySelector('.v-info').textContent = `PDF · ${pdf.numPages} page${pdf.numPages > 1 ? 's' : ''} · ${kb(doc.size)}`;
        const width = Math.min(this.el.clientWidth - 32, 980) || 800;
        pages.style.setProperty('--pw', width + 'px');
        for (let n = 1; n <= pdf.numPages; n++) {
          if (token !== this.token) return;
          const page = await pdf.getPage(n);
          const base = page.getViewport({ scale: 1 });
          const scale = (width / base.width) * (window.devicePixelRatio || 1) * 1.5; // sharp when zoomed in a little
          const vp = page.getViewport({ scale });
          const canvas = h('canvas', { width: Math.floor(vp.width), height: Math.floor(vp.height) });
          pages.append(canvas);
          await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
        }
      } catch (e) {
        pages.append(h('p.muted', {}, 'Cannot show this PDF: ' + (e?.message || e)));
      }
    } else if (doc.kind === 'locked') {
      this.el.append(h('div.v-binary', {},
        h('h3', {}, 'This note is encrypted'),
        h('p.muted', {}, 'Enter its passphrase to read and edit it. The passphrase is kept only while the app is open.'),
        h('button.primary', { onclick: () => this.app.unlock(doc) }, 'Unlock')));
    } else {
      this.el.append(h('div.v-binary', {},
        h('h3', {}, 'This looks like a binary file'),
        h('p.muted', {}, `${kb(doc.size)} — editing it as text may damage it.`),
        h('button', { onclick: () => this.app.openAsText(doc) }, 'Open as text anyway')));
    }
  }

  // ── images: fit, or zoom (wheel, pinch, + / −) and drag to move ──
  showImage(doc) {
    const img = h('img', { src: this.url, alt: doc.path, draggable: 'false' });
    const info = h('div.v-info.muted', {}, kb(doc.size));
    const stage = h('div.v-stage.zoomable');
    stage.append(img);
    let fit = true, scale = 1;
    const apply = () => {
      stage.classList.toggle('fit', fit);
      img.style.width = fit ? '' : `${Math.round(img.naturalWidth * scale)}px`;
      pct.textContent = fit ? 'Fit' : `${Math.round(scale * 100)}%`;
    };
    const zoomTo = (s, cx = stage.clientWidth / 2, cy = stage.clientHeight / 2) => {
      const before = fit ? img.clientWidth / (img.naturalWidth || 1) : scale;
      const x = (stage.scrollLeft + cx) / before, y = (stage.scrollTop + cy) / before;
      fit = false;
      scale = Math.min(16, Math.max(0.05, s));
      apply();
      stage.scrollLeft = x * scale - cx;
      stage.scrollTop = y * scale - cy;
    };
    const cur = () => (fit ? img.clientWidth / (img.naturalWidth || 1) : scale);
    const pct = h('button.ghost', { type: 'button', title: 'Fit the window / actual size', onclick: () => { if (fit) zoomTo(1); else { fit = true; apply(); } } }, 'Fit');
    img.onload = () => { info.textContent = `${img.naturalWidth} × ${img.naturalHeight} · ${kb(doc.size)}`; apply(); };
    stage.addEventListener('wheel', (e) => { if (!e.ctrlKey && fit) return; e.preventDefault(); const r = stage.getBoundingClientRect(); zoomTo(cur() * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
    stage.addEventListener('dblclick', (e) => { const r = stage.getBoundingClientRect(); if (fit) zoomTo(Math.max(1, cur() * 2), e.clientX - r.left, e.clientY - r.top); else { fit = true; apply(); } });
    // drag to move; two fingers pinch
    const pts = new Map();
    let pinch0 = null;
    stage.addEventListener('pointerdown', (e) => { pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); stage.setPointerCapture(e.pointerId); if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch0 = { d: Math.hypot(a.x - b.x, a.y - b.y), s: cur() }; } });
    stage.addEventListener('pointermove', (e) => {
      const p = pts.get(e.pointerId);
      if (!p) return;
      if (pts.size === 2 && pinch0) {
        pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const [a, b] = [...pts.values()];
        const r = stage.getBoundingClientRect();
        zoomTo(pinch0.s * (Math.hypot(a.x - b.x, a.y - b.y) / (pinch0.d || 1)), (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top);
        return;
      }
      if (!fit) { stage.scrollLeft -= e.clientX - p.x; stage.scrollTop -= e.clientY - p.y; stage.classList.add('dragging'); }
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    });
    const up = (e) => { pts.delete(e.pointerId); if (pts.size < 2) pinch0 = null; stage.classList.remove('dragging'); };
    stage.addEventListener('pointerup', up);
    stage.addEventListener('pointercancel', up);
    const bar = h('div.v-bar', {}, info, h('span.grow'),
      h('button.ghost', { type: 'button', title: 'Zoom out', onclick: () => zoomTo(cur() / 1.25) }, '−'), pct,
      h('button.ghost', { type: 'button', title: 'Zoom in', onclick: () => zoomTo(cur() * 1.25) }, '+'),
      extname(doc.path) === '.svg' ? h('button', { onclick: () => this.app.openAsText(doc) }, 'Edit source') : null);
    this.el.append(bar, stage);
  }

  // Zoom buttons for a box of pages (PDF): its CSS zoom changes.
  zoomButtons(box) {
    const set = (z) => { this.pageZoom = Math.min(4, Math.max(0.25, z)); box.style.setProperty('--pz', this.pageZoom); pct.textContent = `${Math.round(this.pageZoom * 100)}%`; };
    const pct = h('button.ghost', { type: 'button', title: 'Fit the width', onclick: () => set(1) }, '100%');
    this.pageZoom = 1;
    box.setZoom = set;
    return [h('button.ghost', { type: 'button', title: 'Zoom out', onclick: () => set(this.pageZoom / 1.25) }, '−'), pct, h('button.ghost', { type: 'button', title: 'Zoom in', onclick: () => set(this.pageZoom * 1.25) }, '+')];
  }

  // Pinch and Ctrl+wheel zoom the pages.
  pinch(stage, box) {
    stage.addEventListener('wheel', (e) => { if (!e.ctrlKey) return; e.preventDefault(); box.setZoom?.(this.pageZoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1)); }, { passive: false });
    let start = null;
    stage.addEventListener('touchstart', (e) => { if (e.touches.length === 2) { const [a, b] = e.touches; start = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), z: this.pageZoom }; } }, { passive: true });
    stage.addEventListener('touchmove', (e) => { if (e.touches.length === 2 && start) { const [a, b] = e.touches; box.setZoom?.(start.z * Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / (start.d || 1)); } }, { passive: true });
    stage.addEventListener('touchend', () => { start = null; }, { passive: true });
  }

  // ── PDF on Android: the phone's own renderer, one page image at a time ──
  async showPdfAndroid(doc, token) {
    const be = this.app.backend.android;
    const pages = h('div.v-pdf');
    const info = h('div.v-info.muted', {}, `PDF · ${kb(doc.size)}`);
    this.el.append(h('div.v-bar', {}, info, h('span.grow'), ...this.zoomButtons(pages)), pages);
    this.pinch(pages, pages);
    let n;
    try { n = await be.pdfOpen(doc.path); } catch (e) { pages.append(h('p.muted', {}, 'Cannot show this PDF: ' + (e?.message || e))); return; }
    if (token !== this.token) return;
    info.textContent = `PDF · ${n} page${n > 1 ? 's' : ''} · ${kb(doc.size)}`;
    const width = Math.round(Math.min(this.el.clientWidth - 32, 980) * (window.devicePixelRatio || 1) * 1.5) || 1200;
    // pages are drawn as they come into view
    const io = new IntersectionObserver((list) => {
      for (const it of list) {
        if (!it.isIntersecting || it.target.dataset.done) continue;
        it.target.dataset.done = '1';
        be.pdfPage(doc.path, Number(it.target.dataset.i), width).then((url) => { if (token === this.token && url) it.target.src = url; }).catch(() => {});
      }
    }, { root: pages, rootMargin: '600px' });
    this.io = io;
    for (let i = 0; i < n; i++) {
      const img = h('img.v-page', { alt: `Page ${i + 1}`, dataset: { i } });
      pages.append(img);
      io.observe(img);
    }
  }

  // ── Excel .xlsx: one table per sheet, read-only ──
  async showSheet(doc, token) {
    const tabs = h('div.v-sheets');
    const body = h('div.rd-body');
    const info = h('div.v-info.muted', {}, `Excel · ${kb(doc.size)}`);
    this.el.append(h('div.v-bar', {}, info, h('span.grow'), h('span.muted', {}, 'read-only')), tabs, body);
    let book;
    try { book = await readXlsx(doc.bytes); } catch (e) { body.append(h('p.muted.rd-empty', {}, 'Cannot show this workbook: ' + (e?.message || e))); return; }
    if (token !== this.token) return;
    const show = async (i) => {
      for (const [j, b] of [...tabs.children].entries()) b.classList.toggle('on', i === j);
      body.replaceChildren(h('p.muted.rd-empty', {}, 'Reading…'));
      let rows;
      try { rows = await book.sheets[i].load(); } catch (e) { body.replaceChildren(h('p.muted.rd-empty', {}, e.message)); return; }
      if (token !== this.token) return;
      doc.sheet = i;
      const width = rows.reduce((m, r) => Math.max(m, r.length), 0);
      info.textContent = `Excel · ${book.sheets.length} sheet${book.sheets.length > 1 ? 's' : ''} · ${rows.length.toLocaleString()} rows · ${kb(doc.size)}`;
      const draw = (limit) => {
        const num = (v) => v !== '' && !Number.isNaN(Number(v));
        const head = h('tr', {}, h('th.rn', {}, ''), Array.from({ length: width }, (_, c) => h('th', {}, colName(c))));
        const tb = h('tbody', {}, rows.slice(0, limit).map((r, n) => h('tr', {}, h('td.rn', {}, n + 1), r.map((v) => h('td', { class: num(v) ? 'num' : '', title: v.length > 40 ? v : null }, v)))));
        const more = rows.length > limit ? h('div.rd-more', {}, h('span.muted', {}, `Showing ${limit.toLocaleString()} of ${rows.length.toLocaleString()} rows `), h('button', { type: 'button', onclick: () => draw(limit + 5000) }, 'Show more')) : null;
        body.replaceChildren(...[h('div.rd-scroll', {}, h('table.rd-table', {}, h('thead', {}, head), tb)), more, rows.length ? null : h('p.muted.rd-empty', {}, 'This sheet is empty.')].filter(Boolean));
      };
      draw(2000);
    };
    tabs.replaceChildren(...book.sheets.map((s, i) => h('button.ghost', { type: 'button', onclick: () => show(i) }, s.name)));
    tabs.hidden = book.sheets.length < 2;
    if (book.sheets.length) await show(Math.min(doc.sheet || 0, book.sheets.length - 1));
    else body.append(h('p.muted.rd-empty', {}, 'No sheets.'));
  }

  clear() {
    this.token++;
    this.doc = null;
    this.io?.disconnect();
    this.io = null;
    if (this.url) { URL.revokeObjectURL(this.url); this.url = null; }
    this.el.replaceChildren();
  }
}
