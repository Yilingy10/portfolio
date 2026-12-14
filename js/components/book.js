/*
 * Flip book. Give it a list of single page images (cover first).
 * Click / tap the right page to turn forward, the left page to go back.
 * Arrow keys work when the book has focus; swipe works on touch.
 *
 * Fold-outs: { at, panels } — when the right-hand page `at` is showing, the next step unfolds
 * `panels` to the right of the left page instead of turning. If panels[0] is that same page the
 * sheet pulls out like an accordion; otherwise the right page is a flap (gatefold) that swings
 * open to show the panels underneath. The next step folds it away again and turns the page.
 */
import { h, clamp } from '../lib/util.js';
import { openLightbox } from './lightbox.js';

// A page can be a plain image or one cell of a sheet: 'sheet.webp#index/colsxrows'
// (several pages packed in one file keep big books under the host's file limit)
const SHEET = /^(.*)#(\d+)\/(\d+)x(\d+)$/;
function parseSheet(src) {
  const m = SHEET.exec(src || '');
  return m ? { url: m[1], i: +m[2], cols: +m[3], rows: +m[4] } : null;
}
function pageFace(src, alt, eager) {
  const sh = parseSheet(src);
  if (!sh) return h('img', { src, alt, loading: eager ? 'eager' : 'lazy', decoding: 'async', draggable: 'false' });
  const c = sh.i % sh.cols, r = Math.floor(sh.i / sh.cols);
  return h('div', { class: 'sheet-page', role: 'img', 'aria-label': alt, style: {
    backgroundImage: `url("${sh.url}")`, backgroundSize: `${sh.cols * 100}% ${sh.rows * 100}%`,
    backgroundPosition: `${sh.cols > 1 ? (c / (sh.cols - 1)) * 100 : 0}% ${sh.rows > 1 ? (r / (sh.rows - 1)) * 100 : 0}%` } });
}
// cut sheet cells into their own images for the full-size viewer
const sheetImgs = new Map(), crops = new Map();
function loadImg(url) {
  if (!sheetImgs.has(url)) sheetImgs.set(url, new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = url; }));
  return sheetImgs.get(url);
}
async function fullSrc(src) {
  const sh = parseSheet(src);
  if (!sh) return src;
  if (!crops.has(src)) crops.set(src, loadImg(sh.url).then((im) => {
    const w = im.naturalWidth / sh.cols, hh = im.naturalHeight / sh.rows;
    const cv = document.createElement('canvas'); cv.width = w; cv.height = hh;
    cv.getContext('2d').drawImage(im, (sh.i % sh.cols) * w, Math.floor(sh.i / sh.cols) * hh, w, hh, 0, 0, w, hh);
    return new Promise((res) => cv.toBlob((b) => res(URL.createObjectURL(b)), 'image/jpeg', 0.9));
  }));
  return crops.get(src);
}

export function createBook(pages, { title = 'Book', foldouts = [], allPages = null } = {}) {
  const leaves = [];
  const leafCount = Math.ceil(pages.length / 2);
  let flipped = 0; // number of leaves turned
  const inner = h('div', { class: 'book__inner' });
  const stage = h('div', { class: 'book__stage', tabindex: '0', role: 'group', 'aria-roledescription': 'book', 'aria-label': `${title}. Use the arrow keys to turn pages.` }, inner);
  const count = h('span', { class: 'book__count mono', 'aria-live': 'polite' });
  const prev = h('button', { class: 'icon-btn', 'aria-label': 'Previous page', onclick: () => step(-1) }, '←');
  const next = h('button', { class: 'icon-btn', 'aria-label': 'Next page', onclick: () => step(1) }, '→');
  const full = allPages || pages;
  const all = h('button', { class: 'btn btn--ghost', onclick: async () => {
    const label = all.textContent; all.textContent = 'Preparing pages…'; all.disabled = true;
    try {
      const srcs = await Promise.all(full.map(fullSrc));
      openLightbox(srcs.map((src, i) => ({ src, caption: `Page ${i + 1}` })), Math.max(0, full.indexOf(pages[pageIndex()])));
    } finally { all.textContent = label; all.disabled = false; }
  } }, 'View pages full size');

  for (let k = 0; k < leafCount; k++) {
    const front = pages[2 * k], back = pages[2 * k + 1];
    const leaf = h('div', { class: 'leaf' },
      h('div', { class: 'leaf__face leaf__face--front' }, pageFace(front, `Page ${2 * k + 1}`, k < 2)),
      h('div', { class: 'leaf__face leaf__face--back' }, back ? pageFace(back, `Page ${2 * k + 2}`) : null),
    );
    leaf.addEventListener('click', () => step(leaf.classList.contains('is-flipped') ? -1 : 1));
    leaves.push(leaf);
    inner.append(leaf);
  }

  // fold-outs
  const img = (src, alt) => pageFace(src, alt);
  const folds = foldouts.map((f) => {
    const gate = f.panels[0] !== pages[f.at];
    const el = h('div', { class: `bfold${gate ? ' bfold--gate' : ''}`, 'aria-hidden': 'true' });
    el.append(h('div', { class: 'bfold__base' }, img(f.panels[0], 'Fold-out')));
    let anchor = el, from = 1;
    if (gate) {
      el.append(h('div', { class: 'bfold__flap' },
        h('div', { class: 'bfold__face' }, img(pages[f.at], '')),
        h('div', { class: 'bfold__face bfold__face--back' }, img(f.panels[1], 'Fold-out'))));
      anchor = h('div', { class: 'bfold__after' }); el.append(anchor); from = 2;
    }
    const chain = [];
    for (let i = from; i < f.panels.length; i++) {
      const p = h('div', { class: 'bfold__p' }, h('div', { class: 'bfold__face' }, img(f.panels[i], 'Fold-out')));
      anchor.append(p); chain.push(p); anchor = p;
    }
    el.addEventListener('click', (e) => { e.stopPropagation(); step(1); });
    inner.append(el);
    return { ...f, el, gate, chain };
  });
  const tab = h('button', { class: 'book__tab mono', onclick: (e) => { e.stopPropagation(); step(1); } }, 'Unfold →');
  inner.append(tab);
  let open = null; // the fold-out that is unfolded
  const here = () => folds.find((f) => f.at === flipped * 2 && flipped > 0);
  function setFold(f, on) {
    if (on) {
      open = f;
      f.el.classList.add('is-on');
      requestAnimationFrame(() => requestAnimationFrame(() => {
        f.el.classList.add('is-open');
        f.chain.forEach((p, i) => { p.style.transitionDelay = `${(f.gate ? 350 : 0) + i * 160}ms`; });
      }));
    } else {
      open = null;
      f.chain.forEach((p, i, a) => { p.style.transitionDelay = `${(a.length - 1 - i) * 120}ms`; });
      f.el.classList.remove('is-open');
      clearTimeout(f.t);
      f.t = setTimeout(() => { if (open !== f) f.el.classList.remove('is-on'); }, 700 + f.chain.length * 120);
    }
    layout();
  }
  function step(d) {
    if (open) { const f = open; setFold(f, false); if (d < 0) return; }
    else if (d > 0 && here()) { setFold(here(), true); return; }
    turn(d);
  }

  const num = (i) => (allPages ? allPages.indexOf(pages[i]) + 1 : i + 1); // real page number, counting fold-out pages
  function pageIndex() { return clamp(flipped * 2 - 1, 0, pages.length - 1); }
  function layout() {
    leaves.forEach((leaf, k) => {
      const isF = k < flipped;
      leaf.classList.toggle('is-flipped', isF);
      leaf.style.zIndex = isF ? String(k + 1) : String(leafCount - k + 1);
    });
    // closed book sits centred; open book centres on the spine
    const shift = flipped === 0 ? '-25%' : flipped === leafCount && pages.length % 2 === 0 ? '25%' : '0%';
    if (open) {
      // unfolded: left page plus every panel; shrink to fit and centre the whole sheet
      const pw = parseFloat(inner.style.getPropertyValue('--pw')) || 300, n = open.panels.length;
      const sc = Math.min(1, ((stage.clientWidth || window.innerWidth) - 24) / ((1 + n) * pw));
      inner.style.transform = `translateX(${(-(n - 1) * pw / 2) * sc}px) scale(${sc})`;
    } else inner.style.transform = `translateX(${shift})`;
    prev.disabled = flipped === 0 && !open; next.disabled = flipped === leafCount;
    const fo = here();
    tab.classList.toggle('is-on', !!fo && !open);
    const l = flipped * 2, r = flipped * 2 + 1;
    count.textContent = open ? 'Fold-out · open'
      : flipped === 0 ? `Cover · ${full.length} pages`
      : r <= pages.length ? `Pages ${num(l - 1)}–${num(Math.min(r, pages.length) - 1)} of ${full.length}${fo ? ' · fold-out' : ''}` : `Back cover`;
  }
  function turn(d) { flipped = clamp(flipped + d, 0, leafCount); layout(); }

  stage.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
  });
  let sx = null;
  stage.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse') sx = e.clientX; });
  stage.addEventListener('pointerup', (e) => {
    if (sx != null && Math.abs(e.clientX - sx) > 40) step(e.clientX < sx ? 1 : -1);
    sx = null;
  });

  // size: pages fit the available width and ~70% of the viewport height
  const sh0 = parseSheet(pages[0]);
  const img0 = new Image();
  img0.src = sh0 ? sh0.url : pages[0];
  function size() {
    const ratio = ((img0.naturalHeight / (sh0 ? sh0.rows : 1)) / (img0.naturalWidth / (sh0 ? sh0.cols : 1))) || 1.5;
    const w = stage.clientWidth || window.innerWidth;
    const maxH = window.innerHeight * 0.7;
    const pw = Math.floor(Math.min((w - 40) / 2, maxH / ratio, 520));
    inner.style.setProperty('--pw', pw + 'px');
    inner.style.setProperty('--ratio', ratio);
    if (open) layout();
  }
  img0.onload = size;
  const ro = new ResizeObserver(size);
  ro.observe(stage);
  layout();

  return h('div', { class: 'book' }, stage, h('div', { class: 'book__ctrl' }, prev, count, next), all);
}
