import { SIZES, PRESETS, MAX_COLS, MAX_ROWS, MAX_SPAN_H, flow, fillGaps, autoLayout, orderForDrop, signature } from './layout.js';
import {
  toFree, cloneFree, lineThrough, slideLine, moveEdge, snapTo, tileAt, emptySpaces,
  ownerOf, armsOf, newArmKey, armEdges, tidyArms, swapPlaces, armSpots, shapeSides, moveStretch, sideStretches,
} from './free.js';
import { RECIPES, isRecipe, buildRecipe } from './recipes.js';
import { TEMPLATES, isTemplate, templateOf, templateCells, fitTemplate } from './templates.js';
import { PRESETS as MOTIONS, ORDERS, SPEEDS, HOLD, defaultMotion, motionPlan, motionAt, countText } from './motion.js';
import { putBlob, getBlob, delBlob, loadState, saveState } from './store.js';
import { readFile, makeSamples } from './media.js';
import {
  geometry, freeGeometry, radiusFor, tileShape, shapePath, textLines, textColorFor, isLight, grain, GRAIN_PX, cssBackground, mediaBox,
  renderPNG, renderVideo, shareOrDownload, wantsShareSheet, videoMime,
} from './draw.js';

const $ = (sel) => document.querySelector(sel);
const uid = () => Math.random().toString(36).slice(2, 10);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const phone = matchMedia('(max-width: 860px)');

const TILE_COLORS = ['#E8ECF4', '#0B1019', '#FF6B8B', '#F2C230', '#7FA7C9', '#9CB59A', '#C9B8D9', '#F5F3EF'];
const BG_SOLIDS = ['#1E2638', '#0B1019', '#F5F3EF', '#FFFFFF', '#FF6B8B', '#7FA7C9', '#9CB59A', '#F2C230'];
const BG_GRADIENTS = [
  ['#1E2638', '#FF6B8B'],
  ['#7FA7C9', '#C9B8D9'],
  ['#F2C230', '#FF6B8B'],
  ['#9CB59A', '#7FA7C9'],
  ['#0B1019', '#2E3950'],
  ['#F5F3EF', '#E7C9A9'],
];

let D; // the design: everything undo and redo cover
let media = []; // your work: [{ id, type, name, w, h, dur }]
const urls = new Map();
const imageCache = new Map();
// The longest an exported video can be, and so the longest a trim can be.
const MAX_CLIP = 30;
// The part of a video a tile plays, in seconds.
function trimOf(t, m) {
  const dur = (m && m.dur) || 0;
  if (!dur) return { a: 0, b: 0, dur: 0 };
  const a = clamp(t.trim ? t.trim.a : 0, 0, Math.max(0, dur - 0.5));
  const b = clamp(t.trim ? t.trim.b : Math.min(dur, MAX_CLIP), Math.min(dur, a + 0.5), Math.min(dur, a + MAX_CLIP));
  return { a, b, dur };
}
const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const tileEls = new Map();
let selected = null;
let undoStack = [];
let redoStack = [];
let gestureOpen = false;
let live = { place: {}, rows: 1, usedRows: 1, geo: null, scale: 1 };
let drag = null;
let resize = null;
let quality = localStorage.getItem('bento:quality') === 'hd' ? 'hd' : '4k'; // export size
const exportScale = () => (quality === '4k' ? 2 : 1);
// The exported video's length: 'auto', or a fixed number of seconds.
let videoLength = ['6', '10', '15', '30'].includes(localStorage.getItem('bento:length')) ? localStorage.getItem('bento:length') : 'auto';
let pan = null; // dragging a picture inside its tile
let divider = null; // sliding the line between tiles
let adjust = null; // the tile whose picture is being moved
let firstPaint = true;
let pickTarget = null;

// --- Tiles ---------------------------------------------------------------------

const newMediaTile = () => ({ id: uid(), kind: 'media', w: 1, h: 1, media: null, zoom: 1, empty: '#2A344A' });
const newTextTile = (text = 'Your title') => ({ id: uid(), kind: 'text', w: 2, h: 1, text, color: '#E8ECF4' });
const newNumberTile = () => ({ id: uid(), kind: 'number', w: 1, h: 1, num: '12', label: 'screens', color: '#FF6B8B' });

const mediaById = (id) => media.find((m) => m.id === id);
const urlFor = (t) => (t && t.kind === 'media' && t.media ? urls.get(t.media) : null);

function infoFor(t) {
  if (t.kind === 'media') {
    const m = urlFor(t) && mediaById(t.media);
    if (m && m.w && m.h) return { role: 'media', aspect: m.w / m.h, aspectW: 1, area: m.w * m.h };
    return { role: 'empty', aspect: 1, aspectW: 0.25 };
  }
  if (t.kind === 'number') return { role: 'number', aspect: 1, aspectW: 0.8 };
  return { role: 'title', aspect: 1.7, aspectW: 0.6 };
}

function kindName(t) {
  if (t.kind === 'text') return 'Text';
  if (t.kind === 'number') return 'Number';
  const m = urlFor(t) && mediaById(t.media);
  return m ? (m.type === 'video' ? 'Video' : 'Photo') : 'Empty';
}

function defaultDesign() {
  const d = {
    v: 1, size: '4:5', cols: 4, rows: 5, gap: 16, radius: 28,
    bg: { type: 'color', c1: '#1E2638', c2: '#FF6B8B', angle: 135, grain: 18 },
    tiles: {}, order: [], preset: 't-magazine', auto: true, seed: 1,
  };
  for (const t of [newTextTile(), newNumberTile(), newMediaTile(), newMediaTile(), newMediaTile(), newMediaTile()]) {
    d.tiles[t.id] = t;
    d.order.push(t.id);
  }
  relayout(d, 't-magazine', 1);
  return d;
}

// Layouts are worked out on a coarse grid, then every cell is split FINE
// times each way. The picture looks the same, but tiles can then be resized
// in small steps and the lines between them slid almost anywhere.
const FINE = 6;
const MAX_H = MAX_ROWS * FINE;
const MIN_SPAN = 2; // the smallest a tile can get, in fine steps

function relayout(d, preset = d.preset, seed = d.seed) {
  if (isTemplate(preset)) {
    // A fixed set of cells: tiles fill them, empty cells get a new tile, and
    // tiles beyond the cells leave the grid (their pictures stay in Your work).
    const res = fitTemplate(templateOf(preset), d.size, d.tiles, d.order, (id) => infoFor(d.tiles[id]).aspect, (role) => {
      const t = role === 'title' ? newTextTile() : role === 'number' ? newNumberTile() : newMediaTile();
      d.tiles[t.id] = t;
      return t.id;
    }, seed);
    for (const id of Object.keys(d.tiles)) if (!res.free[id]) delete d.tiles[id];
    d.free = res.free;
    d.order = res.order;
    d.preset = preset;
    d.seed = seed;
    d.auto = true;
    d.pin = null;
    return;
  }
  if (isRecipe(preset)) {
    // A hand-shaped starting layout: exact places, editable straight away.
    const F = buildRecipe(preset, d.size, d.tiles, d.order, infoFor, seed);
    d.free = F;
    d.order = d.order.filter((id) => F[id]).sort((a, b) => F[a].y - F[b].y || F[a].x - F[b].x);
    d.preset = preset;
    d.seed = seed;
    d.auto = true;
    d.pin = null;
    return;
  }
  const res = autoLayout(d.size, d.tiles, d.order, infoFor, preset, seed);
  d.cols = res.cols * FINE;
  d.rows = res.rows * FINE;
  d.order = res.order;
  for (const id in res.spans) Object.assign(d.tiles[id], { w: res.spans[id].w * FINE, h: res.spans[id].h * FINE });
  d.fine = FINE;
  d.free = null;
  d.preset = preset;
  d.seed = seed;
  d.auto = true;
  d.pin = null;
}

// Two ways a layout is held. Layouts, Shuffle and moving tiles let them flow
// into the grid (like a Figma grid). Once a person drags an edge or the line
// between tiles, each tile keeps an exact place in D.free (see free.js), and
// nothing fills empty space by itself.
function compute() {
  if (D.free && !D.order.every((id) => D.free[id])) D.free = null;
  if (D.free) {
    tidyArms(D.free);
    live.place = D.free;
    live.usedRows = live.rows = Math.max(1, D.rows);
    live.geo = freeGeometry(D);
    return;
  }
  const { place, usedRows } = flow(D.order, D.tiles, D.cols);
  live.usedRows = usedRows;
  live.rows = Math.max(D.rows, usedRows, 1);
  const { w: W, h: H } = SIZES[D.size];
  const cw = (W - 2 * D.gap - (D.cols - 1) * D.gap) / D.cols;
  const rh = (H - 2 * D.gap - (live.rows - 1) * D.gap) / live.rows;
  live.place = fillGaps(place, D.cols, live.rows, (id) => infoFor(D.tiles[id]).aspect, cw / rh, D.pin);
  live.geo = geometry(D, live.place, live.rows);
}

// Flow mode only: keep the sizes and order on screen, so moving a tile starts
// from exactly what the person sees.
function unpin() {
  if (D.free) return;
  const P = live.place;
  for (const id of D.order) if (P[id]) Object.assign(D.tiles[id], { w: P[id].w, h: P[id].h });
  const key = (id) => (P[id] ? P[id].y * 10000 + P[id].x : 1e9);
  D.order = D.order.slice().sort((a, b) => key(a) - key(b));
  D.rows = live.rows;
  D.pin = null;
}

// Switch to holding exact places, starting from what is on screen.
function goFree() {
  if (D.free) return;
  unpin();
  D.free = toFree(live.place, D.cols, live.rows);
  D.auto = false;
  compute();
}

const currentFree = () => D.free || toFree(live.place, D.cols, live.rows);

// The smallest a tile can get, as a fraction of the frame, across or down.
function minFrac(dir) {
  const { w: W, h: H } = SIZES[D.size];
  return 56 / ((dir === 'v' ? W : H) - D.gap);
}

// The box a tile's picture fills: the main piece, or all pieces of a shape.
function pictureRect(id) {
  const shape = tileShape(D, live.geo, id);
  return shape ? shape.box : live.geo.rects[id];
}

// A tile's real size in the 1x post, in pixels, for labels.
function pxOf(id) {
  const r = live.geo && live.geo.rects[id];
  return r ? { w: Math.round(r.w), h: Math.round(r.h) } : { w: 0, h: 0 };
}

// --- History and saving ----------------------------------------------------------

const snapshot = () => JSON.stringify(D);
function pushHistory() {
  undoStack.push(snapshot());
  if (undoStack.length > 80) undoStack.shift();
  redoStack = [];
}
function beginGesture() {
  if (!gestureOpen) {
    pushHistory();
    gestureOpen = true;
  }
}
const endGesture = () => (gestureOpen = false);

function undo() {
  if (!undoStack.length) return;
  redoStack.push(snapshot());
  D = JSON.parse(undoStack.pop());
  restored();
}
function redo() {
  if (!redoStack.length) return;
  undoStack.push(snapshot());
  D = JSON.parse(redoStack.pop());
  restored();
}
function restored() {
  if (selected && !D.tiles[selected]) selected = null;
  persist();
  render();
}

let saveTimer = null;
let warnedFull = false;
function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    if (!saveState({ design: D, media }) && !warnedFull) {
      warnedFull = true;
      toast('This browser is out of space, so changes are not being saved.');
    }
  }, 200);
}

function change(fn, { history = true, panels = true } = {}) {
  if (history) pushHistory();
  fn(D);
  persist();
  render({ panels });
}

// --- Rendering -------------------------------------------------------------------

function icons() {
  if (window.lucide) window.lucide.createIcons({ attrs: { 'aria-hidden': 'true' } });
}

function render({ panels = true } = {}) {
  compute();
  renderTop();
  renderFrame();
  renderToolbar();
  if (panels) {
    renderWork();
    renderTilePanel();
    renderGridPanel();
    renderBgPanel();
    renderMotionPanel();
    scheduleLayouts();
  }
  icons();
}

// How long the exported video will be, in seconds. Automatic: long enough
// for the animation and its hold, and for the longest trimmed clip.
function autoLength() {
  let len = 0;
  if (live.geo) {
    const plan = motionPlan(D, live.geo.rects, live.geo.W, live.geo.H);
    if (plan.on) len = (plan.total * (plan.loop ? 2 : 1) + HOLD) / 1000;
  }
  for (const id of D.order) {
    const t = D.tiles[id];
    const m = t && t.kind === 'media' && mediaById(t.media);
    if (m && m.type === 'video' && urls.has(m.id)) {
      const tr = trimOf(t, m);
      len = Math.max(len, tr.b - tr.a);
    }
  }
  return Math.min(MAX_CLIP, len || 5);
}
const exportLength = () => (videoLength === 'auto' ? Math.round(autoLength() * 10) / 10 : Number(videoLength));

function hasVideoTile() {
  return D.order.some((id) => {
    const t = D.tiles[id];
    const m = urlFor(t) && mediaById(t.media);
    return m && m.type === 'video';
  });
}

function renderTop() {
  const seg = $('#sizeSeg');
  if (!seg.children.length) {
    for (const k of Object.keys(SIZES)) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = k;
      b.dataset.size = k;
      b.setAttribute('role', 'radio');
      b.title = SIZES[k].name;
      seg.append(b);
    }
  }
  for (const b of seg.children) b.setAttribute('aria-checked', String(b.dataset.size === D.size));
  const s = SIZES[D.size];
  const k = exportScale();
  $('#sizePx').textContent = `${s.w * k} × ${s.h * k} px`;
  $('#pngSize').textContent = `PNG, ${s.w * k} × ${s.h * k}`;
  for (const b of document.querySelectorAll('#qualitySeg button')) b.setAttribute('aria-checked', String(b.dataset.quality === quality));
  for (const b of document.querySelectorAll('#lengthSeg button')) b.setAttribute('aria-checked', String(b.dataset.length === videoLength));
  const vid = hasVideoTile() || hasMotion();
  const mime = videoMime(k > 1);
  const fmt = mime && mime.startsWith('video/mp4') ? 'MP4' : 'WebM';
  $('#videoSize').textContent = vid ? `${fmt}, ${s.w * k} × ${s.h * k}, ${exportLength()} seconds` : 'Add a video, or choose an animation';
  $('#exportVideo').setAttribute('aria-disabled', String(!vid));
}

function renderFrame() {
  const stage = $('#stage');
  const frame = $('#frame');
  const { W, H } = live.geo;
  const pad = phone.matches ? 30 : 40;
  const sw = Math.max(40, stage.clientWidth - pad * 2);
  const sh = Math.max(40, stage.clientHeight - pad * 2);
  const scale = Math.min(sw / W, sh / H);
  live.scale = scale;
  frame.classList.toggle('is-free', !!D.free);
  frame.style.width = `${W * scale}px`;
  frame.style.height = `${H * scale}px`;

  let bg = frame.querySelector('.frame-bg');
  if (!bg) {
    bg = document.createElement('div');
    bg.className = 'frame-bg';
    bg.innerHTML = '<div class="frame-grain"></div>';
    frame.prepend(bg);
  }
  bg.style.background = cssBackground(D.bg);
  const gEl = bg.firstChild;
  gEl.style.cssText = `position:absolute;inset:0;background-image:url(${grain().url});background-size:${256 * GRAIN_PX * scale}px;opacity:${D.bg.type === 'grain' ? D.bg.grain / 100 : 0}`;

  const seen = new Set();
  D.order.forEach((id, i) => {
    const t = D.tiles[id];
    const r = live.geo.rects[id];
    if (!t || !r) return;
    seen.add(id);
    let rec = tileEls.get(id);
    let fresh = false;
    if (!rec) {
      rec = makeTileEl(id, i);
      tileEls.set(id, rec);
      frame.append(rec.el);
      fresh = true;
    }
    const el = rec.el;
    if (fresh) el.style.transition = 'none';
    const rad = radiusFor(D, r) * scale;
    const dragging = (drag && drag.moving && drag.id === id);
    if (!dragging) {
      el.style.left = `${r.x * scale}px`;
      el.style.top = `${r.y * scale}px`;
    }
    el.style.width = `${r.w * scale}px`;
    el.style.height = `${r.h * scale}px`;
    el.style.borderRadius = `${rad}px`;
    const shape = tileShape(D, live.geo, id);
    shapeTile(rec, shape, r, scale, rad);
    fillTile(rec, t, shape && t.kind === 'media' ? shape.box : r, scale, shape ? { x: r.x - shape.box.x, y: r.y - shape.box.y } : null);
    decorate(rec, id, i, t);
    if (fresh) {
      void el.offsetWidth;
      el.style.transition = '';
    }
  });
  for (const [id, rec] of tileEls) {
    if (!seen.has(id)) {
      rec.el.remove();
      tileEls.delete(id);
    }
  }
  renderHoles(scale);
}

// A dashed space with a plus wherever tiles have been pulled apart.
const PLUS = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
function renderHoles(scale) {
  const frame = $('#frame');
  for (const el of frame.querySelectorAll('.hole')) el.remove();
  if (drag && drag.moving) return;
  const { AW, AH } = live.geo;
  const g = D.gap;
  for (const f of holes()) {
    const x = g + f.x * AW;
    const y = g + f.y * AH;
    const w = Math.max(1, f.w * AW - g);
    const h = Math.max(1, f.h * AH - g);
    const el = document.createElement('div');
    el.className = 'hole';
    el.style.cssText = `left:${x * scale}px;top:${y * scale}px;width:${w * scale}px;height:${h * scale}px;border-radius:${radiusFor(D, { w, h }) * scale}px`;
    el.dataset.space = JSON.stringify(f);
    el.innerHTML = `<button type="button" class="hole-add" aria-label="Add a tile to this empty space">${PLUS}</button>`;
    frame.append(el);
  }
}

function makeTileEl(id, i) {
  const el = document.createElement('div');
  el.className = 'tile';
  el.dataset.id = id;
  el.tabIndex = 0;
  el.setAttribute('role', 'button');
  const inner = document.createElement('div');
  inner.className = 'tile-in';
  el.append(inner);
  // Unclipped pictures live here: the same box, but nothing is cut off.
  const spill = document.createElement('div');
  spill.className = 'tile-spill';
  el.append(spill);
  if (firstPaint && !reduceMotion.matches) {
    el.classList.add('settle');
    el.style.setProperty('--d', `${120 + i * 70}ms`);
  }
  return { el, inner, spill, sig: '', deco: null };
}

// A shaped tile (an L, say): the tile box stays on its main piece, so the
// handles and label sit where they always do; the picture and its outline
// cover every piece and are cut to the shape.
function shapeTile(rec, shape, r, scale, rad) {
  const { el, inner, spill } = rec;
  el.classList.toggle('is-shaped', !!shape);
  if (!shape) {
    for (const node of [inner, spill]) node.style.left = node.style.top = node.style.width = node.style.height = '';
    inner.style.clipPath = '';
    inner.style.borderRadius = `${rad}px`;
    if (rec.ring) rec.ring.remove(), (rec.ring = null);
    return;
  }
  const b = shape.box;
  const box = `left:${(b.x - r.x) * scale}px;top:${(b.y - r.y) * scale}px;width:${b.w * scale}px;height:${b.h * scale}px`;
  inner.style.cssText += `;${box}`;
  spill.style.cssText += `;${box}`;
  inner.style.borderRadius = '0';
  const d = shapePath(shape, b.x, b.y, scale);
  inner.style.clipPath = `path('${d}')`;
  if (!rec.ring) {
    rec.ring = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    rec.ring.setAttribute('class', 'tile-ring');
    rec.ring.setAttribute('aria-hidden', 'true');
    rec.ring.innerHTML = '<path/>';
    el.append(rec.ring);
  }
  rec.ring.style.cssText = box;
  rec.ring.setAttribute('viewBox', `0 0 ${b.w * scale} ${b.h * scale}`);
  rec.ring.firstChild.setAttribute('d', d);
}

function fillTile(rec, t, r, scale, textOff = null, count = null) {
  const url = urlFor(t);
  const m = url && mediaById(t.media);
  const unclipped = t.kind === 'media' && t.clip === false;
  const sig = t.kind === 'media' ? `m|${m ? m.id : ''}|${unclipped}` : `t|${t.kind}`;
  const { inner, spill } = rec;
  rec.el.style.zIndex = unclipped ? '3' : '';
  if (rec.sig !== sig) {
    rec.sig = sig;
    inner.innerHTML = '';
    spill.innerHTML = '';
    if (t.kind === 'media') {
      if (m && m.type === 'video') {
        const v = document.createElement('video');
        fixLength(v);
        v.src = url;
        v.muted = true;
        v.loop = true;
        v.playsInline = true;
        v.autoplay = true;
        v.setAttribute('playsinline', '');
        v.setAttribute('muted', '');
        v.dataset.media = m.id;
        (unclipped ? spill : inner).append(v);
        v.play().catch(() => {});
        const mark = document.createElement('span');
        mark.className = 'video-mark';
        mark.innerHTML = '<i data-lucide="play"></i>Video';
        inner.append(mark);
      } else if (m) {
        const img = document.createElement('img');
        img.src = url;
        img.alt = '';
        img.draggable = false;
        (unclipped ? spill : inner).append(img);
      } else {
        inner.innerHTML = '<div class="empty"><button type="button" class="add" aria-label="Add a picture or video to this tile"><i data-lucide="image-plus"></i></button></div>';
      }
    } else {
      inner.innerHTML = '<div class="text-box"></div>';
    }
  }
  if (t.kind === 'media') {
    inner.style.background = t.empty || '#2A344A';
    const vid = (unclipped ? spill : inner).querySelector('video');
    if (vid && m) {
      const tr = trimOf(t, m);
      vid.dataset.a = tr.a;
      vid.dataset.b = tr.b;
    }
    const media = (unclipped ? spill : inner).querySelector('img, video');
    const b = media && m && mediaBox(m.w, m.h, r.w * scale, r.h * scale, t);
    if (b) {
      media.style.left = `${b.x}px`;
      media.style.top = `${b.y}px`;
      media.style.width = `${b.w}px`;
      media.style.height = `${b.h}px`;
    }
    const add = inner.querySelector('.add');
    if (add) add.classList.toggle('on-light', isLight(t.empty || '#2A344A'));
  } else {
    inner.style.background = t.color;
    const box = inner.querySelector('.text-box');
    const ink = textColorFor(t.color);
    const ox = textOff ? textOff.x : 0;
    const oy = textOff ? textOff.y : 0;
    const lines = textLines(t, r.w, r.h);
    if (count !== null && t.kind === 'number' && lines[0]) lines[0] = { ...lines[0], text: countText(lines[0].text, count) };
    box.innerHTML = lines
      .map(
        (l) =>
          `<div class="text" style="left:${(l.x + ox) * scale}px;top:${(l.y + oy) * scale}px;font-weight:${l.weight};font-size:${l.size * scale}px;line-height:${l.lh};color:${ink};opacity:${l.soft ? 0.78 : 1}">${esc(l.text) || '&nbsp;'}</div>`
      )
      .join('');
  }
}

function decorate(rec, id, i, t) {
  const sel = selected === id;
  rec.el.classList.toggle('is-selected', sel);
  const px = pxOf(id);
  rec.el.setAttribute('aria-label', `Tile ${i + 1}, ${kindName(t).toLowerCase()}, ${px.w} by ${px.h} pixels`);
  rec.el.setAttribute('aria-pressed', String(sel));
  if (sel && !rec.deco) {
    const deco = document.createElement('div');
    deco.style.display = 'contents';
    deco.innerHTML =
      '<span class="tag"></span>' +
      ['n', 'e', 's', 'w', 'nw', 'ne', 'se', 'sw'].map((d) => `<span class="handle handle-${d}" data-dir="${d}"></span>`).join('');
    rec.el.append(deco);
    rec.deco = deco;
  } else if (!sel && rec.deco) {
    rec.deco.remove();
    rec.deco = null;
  }
  renderArmHandles(rec, id, sel);
  const adjusting = sel && adjust === id;
  rec.el.classList.toggle('is-adjusting', adjusting);
  if (sel) rec.deco.querySelector('.tag').textContent = adjusting ? 'Drag to move the picture' : `Tile ${i + 1} · ${kindName(t)} · ${px.w} × ${px.h}`;
}

// A handle on only part of the tile's own side (other parts of the shape
// cover the rest of it).
// Returns the piece whose side it is, or null.
function isStretch(F, id, s) {
  if (s.pieces.length !== 1) return null;
  const key = s.pieces[0][0];
  const m = F[key];
  const v = s.side === 'w' || s.side === 'e';
  const lo = v ? m.y : m.x;
  const hi = lo + (v ? m.h : m.w);
  return s.a > lo + 1e-6 || s.b < hi - 1e-6 ? key : null;
}

// Hollow handles for growing part of a side into empty space (an L shape),
// and for the free edge of each part already grown.
function renderArmHandles(rec, id, sel) {
  for (const h of rec.el.querySelectorAll('.handle-arm')) h.remove();
  if (!sel || !D.free || !D.free[id] || adjust === id) return;
  const { AW, AH } = live.geo;
  const g = D.gap;
  const r = live.geo.rects[id];
  const k = live.scale;
  const place = (side, at, a, b, data, cls = 'handle-arm', title = 'Drag to grow this part into the empty space') => {
    const v = side === 'w' || side === 'e';
    const mid = (a + b) / 2;
    // The visible edge: the line's place, moved half a gap toward the tile side.
    const across = v ? g / 2 + at * AW + (side === 'w' ? g / 2 : -g / 2) : g / 2 + at * AH + (side === 'n' ? g / 2 : -g / 2);
    const along = v ? g / 2 + mid * AH : g / 2 + mid * AW;
    const x = v ? across : along;
    const y = v ? along : across;
    const h = document.createElement('span');
    h.className = `handle ${cls} ${v ? 'is-v' : 'is-h'}`;
    h.style.left = `${(x - r.x) * k}px`;
    h.style.top = `${(y - r.y) * k}px`;
    Object.assign(h.dataset, data);
    h.title = title;
    rec.el.append(h);
  };
  // One handle per side, or per stretch where a side faces different things.
  for (const s of sideStretches(D.free, id, minFrac('v'))) {
    const title = s.faces === null ? 'Drag to grow into the empty space, or pull in' : 'Drag to move this side';
    place(s.side, s.at, s.a, s.b, { side: JSON.stringify(s) }, 'handle-arm handle-side', title);
  }
}

// The exported video's length, chosen in Motion or in the Export menu.
function chooseLength(v) {
  videoLength = v;
  try {
    localStorage.setItem('bento:length', v);
  } catch {}
  renderTop();
  renderMotionPanel();
  icons();
}

// --- Light and dark ------------------------------------------------------------------

// The look in use: the one chosen with the button, else the device's own.
function currentTheme() {
  const t = document.documentElement.dataset.theme;
  if (t === 'light' || t === 'dark') return t;
  return matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

function setTheme(t) {
  document.documentElement.dataset.theme = t;
  try {
    localStorage.setItem('bento:theme', t);
  } catch {}
  renderThemeBtn();
}

// The phone's browser bar takes the page colour of the look in use.
function syncThemeColor() {
  const c = getComputedStyle(document.documentElement).getPropertyValue('--color-surface').trim();
  if (c) document.querySelectorAll('meta[name="theme-color"]').forEach((m) => (m.content = c));
}

function renderThemeBtn() {
  syncThemeColor();
  const b = $('#themeBtn');
  if (!b) return;
  const next = currentTheme() === 'dark' ? 'light' : 'dark';
  const label = `Switch to ${next} mode`;
  b.setAttribute('aria-label', label);
  b.title = label;
  b.innerHTML = `<i data-lucide="${next === 'light' ? 'sun' : 'moon'}"></i>`;
  icons();
}

// --- Video trim ---------------------------------------------------------------------

// A row of frames from a clip, for the trim strip. Made once per clip.
const strips = new Map();
const stripJobs = new Set();
async function makeStrip(mid) {
  if (strips.has(mid) || stripJobs.has(mid)) return;
  const m = mediaById(mid);
  if (!m || !m.dur || !urls.has(mid)) return;
  stripJobs.add(mid);
  const v = makeVideo(mid);
  try {
    await new Promise((res, rej) => {
      const ready = () => v.readyState >= 2 && Number.isFinite(v.duration) && res();
      v.addEventListener('loadeddata', ready);
      v.addEventListener('durationchange', ready);
      v.addEventListener('seeked', ready);
      v.addEventListener('error', rej, { once: true });
      setTimeout(res, 6000);
    });
    const n = 8;
    const h = 56;
    const w = Math.max(1, Math.round((h * m.w) / m.h));
    const c = document.createElement('canvas');
    c.width = w * n;
    c.height = h;
    const ctx = c.getContext('2d');
    for (let i = 0; i < n; i++) {
      v.currentTime = Math.min(m.dur - 0.05, ((i + 0.5) / n) * m.dur);
      await new Promise((res) => {
        v.addEventListener('seeked', res, { once: true });
        setTimeout(res, 1500);
      });
      ctx.drawImage(v, i * w, 0, w, h);
    }
    strips.set(mid, c.toDataURL('image/jpeg', 0.7));
    for (const el of document.querySelectorAll(`.trim-strip[data-strip="${mid}"]`)) el.style.backgroundImage = `url(${strips.get(mid)})`;
  } catch {
    // No strip: the trim still works on its own.
  } finally {
    stripJobs.delete(mid);
    v.removeAttribute('src');
    v.load();
    v.remove();
  }
}

// Each tile's video loops only its trimmed part.
function watchTrims() {
  for (const v of document.querySelectorAll('#frame video[data-b]')) {
    if (v.dataset.hold) continue;
    const a = Number(v.dataset.a);
    const b = Number(v.dataset.b);
    if (!(b > a)) continue;
    if (!Number.isFinite(v.duration)) continue; // still finding its length
    if (v.currentTime < a - 0.25 || v.currentTime >= b) {
      v.currentTime = a;
      if (v.paused) v.play().catch(() => {});
    }
  }
  requestAnimationFrame(watchTrims);
}

// --- Motion ------------------------------------------------------------------------

const motionOf = () => ({ ...defaultMotion(), ...(D.motion || {}) });

function hasMotion() {
  return !!live.geo && motionPlan(D, live.geo.rects, live.geo.W, live.geo.H).on;
}

function renderMotionPanel() {
  const m = motionOf();
  const on = hasMotion();
  const seg = (attr, list, cur, label) =>
    `<div class="seg" role="radiogroup" aria-label="${label}">${list
      .map(([k, l]) => `<button type="button" role="radio" ${attr}="${k}" aria-checked="${cur === k}">${l}</button>`)
      .join('')}</div>`;
  let html = `<div class="section-head"><h2>Motion</h2><button type="button" class="btn btn-soft btn-play" data-play${on ? '' : ' aria-disabled="true"'}><i data-lucide="${playing ? 'square' : 'play'}"></i>${playing ? 'Stop' : 'Play'}</button></div>
    <div class="field-label">How tiles come in</div>
    <div class="motion-grid" role="radiogroup" aria-label="How tiles come in">${MOTIONS.map(
      ([k, l]) => `<button type="button" role="radio" data-motion-preset="${k}" aria-checked="${m.preset === k}">${l}</button>`
    ).join('')}</div>`;
  if (on) {
    html += `<div class="field-label">Order</div>${seg('data-motion-order', ORDERS, m.order, 'Order')}
      <div class="field-label">Speed</div>${seg('data-motion-speed', Object.entries(SPEEDS).map(([k, v]) => [k, v.label]), m.speed, 'Speed')}
      <div class="field-row"><span>Loop the video</span>${seg('data-motion-loop', [['off', 'Off'], ['on', 'On']], m.loop ? 'on' : 'off', 'Loop the video')}</div>
      <p class="hint">Exported videos play this, then hold the finished grid. Pictures show the finished grid. Each tile can have its own in the Tile panel.</p>`;
  } else html += `<p class="hint">Pick how tiles come in, then export a video. A tile can also have its own in the Tile panel.</p>`;
  // The video's length, here as well as in the Export menu: the same setting.
  if (on || hasVideoTile()) {
    html += `<div class="field-label trim-label">Video length <span>${exportLength()} seconds</span></div>
      <div class="seg seg-length" role="radiogroup" aria-label="Video length">${[['auto', 'Auto'], ['6', '6s'], ['10', '10s'], ['15', '15s'], ['30', '30s']]
        .map(([k, l]) => `<button type="button" role="radio" data-video-length="${k}" aria-checked="${videoLength === k}">${l}</button>`)
        .join('')}</div>
      <p class="hint">Auto fits the animation and your longest clip. A fixed length loops shorter clips to fill it.</p>`;
  }
  $('#secMotion').innerHTML = html;
  const pb = $('#playBtn');
  if (pb) {
    pb.setAttribute('aria-disabled', String(!on));
    pb.innerHTML = `<i data-lucide="${playing ? 'square' : 'play'}"></i><span>${playing ? 'Stop' : 'Play'}</span>`;
  }
}

// Preview on the canvas: the same timing and looks as the video.
let playing = null;
function playMotion() {
  if (playing) return stopMotion();
  compute();
  const plan = motionPlan(D, live.geo.rects, live.geo.W, live.geo.H);
  if (!plan.on) return toast('Choose how tiles come in, under Motion.');
  const frame = $('#frame');
  frame.classList.add('is-playing', 'no-anim');
  const t0 = performance.now();
  playing = { raf: 0 };
  renderMotionPanel();
  icons();
  const k = live.scale;
  const step = () => {
    const time = performance.now() - t0;
    for (const id of D.order) {
      const rec = tileEls.get(id);
      const t = D.tiles[id];
      if (!rec || !t) continue;
      const st = motionAt(plan.tiles[id], time, t.kind);
      const el = rec.el;
      el.style.opacity = st ? String(st.alpha) : '';
      const moves = [];
      if (st && (st.dx || st.dy)) moves.push(`translate(${(st.dx || 0) * k}px, ${(st.dy || 0) * k}px)`);
      if (st && st.scale !== undefined) moves.push(`scale(${st.scale})`);
      el.style.transform = moves.join(' ');
      const wipe = st && st.reveal !== undefined ? `linear-gradient(to right, #000 ${st.reveal * 100}%, transparent ${st.reveal * 100}%)` : '';
      rec.inner.style.maskImage = wipe;
      rec.inner.style.webkitMaskImage = wipe;
      if (t.kind === 'number' && plan.tiles[id] && plan.tiles[id].preset === 'count') {
        const shape = tileShape(D, live.geo, id);
        const r = live.geo.rects[id];
        fillTile(rec, t, r, k, shape ? { x: r.x - shape.box.x, y: r.y - shape.box.y } : null, st && st.count !== undefined ? st.count : 1);
      }
    }
    if (time > plan.total + 60) return stopMotion();
    playing.raf = requestAnimationFrame(step);
  };
  playing.raf = requestAnimationFrame(step);
}

function stopMotion() {
  if (!playing) return;
  cancelAnimationFrame(playing.raf);
  playing = null;
  for (const rec of tileEls.values()) {
    rec.el.style.opacity = '';
    rec.el.style.transform = '';
    rec.inner.style.maskImage = '';
    rec.inner.style.webkitMaskImage = '';
  }
  $('#frame').classList.remove('is-playing', 'no-anim');
  render();
}

function renderToolbar() {
  const tiles = D.order.map((id) => D.tiles[id]).filter(Boolean);
  const mediaTiles = tiles.filter((t) => t.kind === 'media');
  const filled = mediaTiles.filter((t) => urlFor(t)).length;
  $('#status').innerHTML = `<span class="st-tiles">${tiles.length} tiles · </span>${filled} of ${mediaTiles.length} filled`;
  $('#undoBtn').disabled = !undoStack.length;
  $('#redoBtn').disabled = !redoStack.length;
}

// --- Panels ----------------------------------------------------------------------

function fmtDur(s) {
  if (!s || !isFinite(s)) return '';
  const r = Math.round(s);
  return r < 60 ? `${r}s` : `${Math.floor(r / 60)}:${String(r % 60).padStart(2, '0')}`;
}

function thumbInner(m) {
  const url = urls.get(m.id);
  return m.type === 'video'
    ? `<video src="${url}#t=0.1" muted playsinline preload="metadata"></video><span class="badge"><i data-lucide="play"></i>${fmtDur(m.dur)}</span>`
    : `<img src="${url}" alt="" draggable="false" />`;
}

let workKey = '';
function renderWork() {
  // How many tiles show each picture: one picture can be in several tiles.
  const uses = new Map();
  for (const id of D.order) {
    const t = D.tiles[id];
    if (t && t.kind === 'media' && t.media) uses.set(t.media, (uses.get(t.media) || 0) + 1);
  }
  const usedCount = media.filter((m) => uses.has(m.id)).length;
  const key = media.map((m) => m.id + ':' + (uses.get(m.id) || 0)).join(',');
  $('#workCount').textContent = media.length ? `${usedCount} of ${media.length} used` : '';
  $('#workHint').hidden = media.length > 0;
  if (key === workKey) return;
  workKey = key;
  $('#workGrid').innerHTML =
    media
      .map((m) => {
        const n = uses.get(m.id) || 0;
        const label = n ? `${esc(m.name)}, in ${n} tile${n > 1 ? 's' : ''}` : `${esc(m.name)}, not used yet`;
        const mark = n ? `<span class="used-mark"><i data-lucide="check"></i>${n > 1 ? `${n}×` : 'Used'}</span>` : '';
        return `<div class="thumb${n ? ' is-used' : ' is-unused'}" draggable="true" data-media="${m.id}" tabindex="0" role="button" aria-label="Put ${label} in a tile">${thumbInner(m)}${mark}<button type="button" class="remove" data-remove-media="${m.id}" aria-label="Remove ${esc(m.name)}"><i data-lucide="x"></i></button></div>`;
      })
      .join('') +
    '<button type="button" class="thumb add-thumb" id="addMediaBtn" aria-label="Add pictures or videos"><i data-lucide="plus"></i></button>';
}

function swatchesHTML(list, current, attr) {
  return `<div class="swatches">${list
    .map((c) => `<button type="button" class="swatch" style="background:${c}" ${attr}="${c}" aria-label="Colour ${c}" aria-pressed="${c.toLowerCase() === (current || '').toLowerCase()}"></button>`)
    .join('')}</div>`;
}

function colorFieldHTML(id, value, label) {
  return `<label class="color-field"><input type="color" id="${id}" value="${value}" aria-label="${label}" /><span>${value}</span></label>`;
}

function stepperHTML(key, value, minus, plus) {
  return `<div class="stepper" data-span="${key}"><button type="button" data-step="-1" aria-label="${minus}">−</button><output>${value}</output><button type="button" data-step="1" aria-label="${plus}">+</button></div>`;
}

function renderTilePanel() {
  const sec = $('#secTile');
  const t = selected && D.tiles[selected];
  if (!t) {
    sec.innerHTML = `<div class="section-head"><h2>Tile</h2></div><p class="empty-note">Select a tile to change it. Drag a tile to move it, and pull its orange handles to make it bigger or smaller.</p>
      <div class="field-label">Add a tile</div>
      <div class="add-row">
        <button type="button" class="btn btn-soft" data-new="media"><i data-lucide="image"></i>Picture</button>
        <button type="button" class="btn btn-soft" data-new="text"><i data-lucide="type"></i>Text</button>
        <button type="button" class="btn btn-soft" data-new="number"><i data-lucide="hash"></i>Number</button>
      </div>`;
    return;
  }
  const i = D.order.indexOf(selected);
  let html = `<div class="section-head"><h2>Tile ${i + 1}</h2><span class="count">${kindName(t)}</span></div>
    <div class="seg" role="radiogroup" aria-label="Tile type">${[
      ['media', 'Picture'],
      ['text', 'Text'],
      ['number', 'Number'],
    ]
      .map(([k, l]) => `<button type="button" role="radio" data-kind="${k}" aria-checked="${t.kind === k}">${l}</button>`)
      .join('')}</div>`;
  if (t.kind === 'media') {
    html += '<div class="field-label">Picture or video</div>';
    // Only what is in this tile. Every picture lives in Your work, and
    // clicking one there puts it in the selected tile.
    const cur = urlFor(t) && mediaById(t.media);
    html += cur
      ? `<div class="current-media"><div class="thumb">${thumbInner(cur)}</div><span class="current-name">${esc(cur.name)}</span><button type="button" class="btn btn-soft" data-add><i data-lucide="replace"></i>Replace</button></div>`
      : '<button type="button" class="btn btn-soft btn-block" data-add><i data-lucide="image-plus"></i>Add a picture or video</button>';
    if (media.length) html += `<p class="hint">Or click a picture in Your work to put it here.</p>`;
    if (cur && cur.type === 'video' && cur.dur) {
      const tr = trimOf(t, cur);
      const pa = (tr.a / tr.dur) * 100;
      const pb = (tr.b / tr.dur) * 100;
      html += `<div class="field-label trim-label">Trim <span id="trimOut">${fmtTime(tr.a)} to ${fmtTime(tr.b)} · ${Math.round((tr.b - tr.a) * 10) / 10}s</span></div>
        <div class="trim" style="--a:${pa}%;--b:${pb}%">
          <div class="trim-strip" data-strip="${cur.id}"${strips.has(cur.id) ? ` style="background-image:url(${strips.get(cur.id)})"` : ''}></div>
          <div class="trim-shade trim-shade-a"></div><div class="trim-shade trim-shade-b"></div><div class="trim-sel"></div>
          <input type="range" class="trim-in" data-trim-end="a" min="0" max="${tr.dur}" step="0.1" value="${tr.a}" aria-label="Start of the clip" />
          <input type="range" class="trim-in" data-trim-end="b" min="0" max="${tr.dur}" step="0.1" value="${tr.b}" aria-label="End of the clip" />
        </div>
        <p class="hint">This tile plays only this part, on a loop, in the editor and in the video. Up to ${MAX_CLIP} seconds.</p>`;
      if (!strips.has(cur.id)) makeStrip(cur.id);
    }
    if (urlFor(t)) {
      const z = Math.round((t.zoom || 1) * 100);
      const fit = t.fit === 'fit' ? 'fit' : 'fill';
      const moving = adjust === selected;
      html += `<div class="field-label">How it sits in the tile</div>
        <div class="seg" role="radiogroup" aria-label="How the picture sits in the tile">${[
          ['fill', 'Fill'],
          ['fit', 'Fit'],
        ]
          .map(([k, l]) => `<button type="button" role="radio" data-fit="${k}" aria-checked="${fit === k}">${l}</button>`)
          .join('')}</div>
        <div class="field-row"><span>Clip content</span><div class="seg seg-small" role="radiogroup" aria-label="Clip content">${[
          ['on', 'On'],
          ['off', 'Off'],
        ]
          .map(([k, l]) => `<button type="button" role="radio" data-clip="${k}" aria-checked="${(t.clip === false ? 'off' : 'on') === k}">${l}</button>`)
          .join('')}</div></div>
        ${t.clip === false ? '<p class="hint">The picture can now spill over the tiles around it. Move picture lets you drag it past the edges.</p>' : ''}
        <label class="slider"><span>Zoom</span><input type="range" min="${t.clip === false ? 20 : 100}" max="400" step="1" value="${z}" id="zoomIn" /><output id="zoomOut">${z}%</output></label>
        <div class="row-actions">
          <button type="button" class="btn ${moving ? 'btn-accent' : 'btn-soft'}" data-adjust aria-pressed="${moving}"><i data-lucide="${moving ? 'check' : 'move'}"></i>${moving ? 'Done' : 'Move picture'}</button>
          <button type="button" class="btn btn-ghost" data-recenter><i data-lucide="rotate-ccw"></i>Reset</button>
        </div>
        ${moving ? '<p class="hint">Drag inside the tile to choose what shows. Arrow keys nudge it.</p>' : ''}`;
    }
    html += `<div class="field-row"><span>Tile colour</span>${colorFieldHTML('emptyIn', t.empty, 'Tile colour')}</div>`;
  } else {
    if (t.kind === 'text') {
      html += `<label class="field-label" for="tileText">Text</label><textarea id="tileText" class="text-in" rows="3" maxlength="140">${esc(t.text)}</textarea>`;
    } else {
      html += `<label class="field-label" for="tileNum">Number</label><input id="tileNum" class="text-in" value="${esc(t.num)}" maxlength="10" />
        <label class="field-label" for="tileLabel">Label</label><input id="tileLabel" class="text-in" value="${esc(t.label)}" maxlength="40" />`;
    }
    html += `<div class="field-label">Tile colour</div>${swatchesHTML(TILE_COLORS, t.color, 'data-tile-color')}
      <div class="field-row"><span>Custom</span>${colorFieldHTML('tileColorIn', t.color, 'Custom tile colour')}</div>`;
  }
  const gridPreset = MOTIONS.find(([k]) => k === motionOf().preset)[1];
  html += `<label class="field-label" for="tileMotion">Animation</label>
    <select id="tileMotion" class="text-in" data-tile-motion>
      <option value="">Same as the grid (${gridPreset})</option>
      ${MOTIONS.map(([k, l]) => `<option value="${k}"${t.motion === k ? ' selected' : ''}>${l}</option>`).join('')}
    </select>`;
  const px = pxOf(selected);
  html += `<div class="field-row"><span>Width</span>${stepperHTML('w', px.w, 'Narrower', 'Wider')}</div>
    <div class="field-row"><span>Height</span>${stepperHTML('h', px.h, 'Shorter', 'Taller')}</div>
    <div class="row-actions"><button type="button" class="btn btn-danger" data-remove-tile><i data-lucide="trash-2"></i>Remove tile</button></div>`;
  sec.innerHTML = html;
  sec.querySelectorAll('input[type=range]:not(.trim-in)').forEach(fillRange);
}

// Dragging a trim handle: the tile shows that exact frame.
function onTrimInput(input, t) {
  const m = mediaById(t.media);
  if (!m || !m.dur) return;
  const box = input.closest('.trim');
  const ins = box.querySelectorAll('.trim-in');
  let a = Number(ins[0].value);
  let b = Number(ins[1].value);
  const moving = input.dataset.trimEnd;
  if (moving === 'a') a = clamp(a, Math.max(0, b - MAX_CLIP), b - 0.5);
  else b = clamp(b, a + 0.5, Math.min(m.dur, a + MAX_CLIP));
  ins[0].value = a;
  ins[1].value = b;
  t.trim = { a: Math.round(a * 10) / 10, b: Math.round(b * 10) / 10 };
  box.style.setProperty('--a', `${(a / m.dur) * 100}%`);
  box.style.setProperty('--b', `${(b / m.dur) * 100}%`);
  $('#trimOut').textContent = `${fmtTime(a)} to ${fmtTime(b)} · ${Math.round((b - a) * 10) / 10}s`;
  persist();
  const vid = document.querySelector(`#frame .tile[data-id="${selected}"] video`);
  if (vid) {
    vid.dataset.hold = '1';
    vid.dataset.a = a;
    vid.dataset.b = b;
    vid.pause();
    vid.currentTime = moving === 'a' ? a : b;
  }
}

function fillRange(input) {
  const pct = ((input.value - input.min) / (input.max - input.min)) * 100;
  input.style.setProperty('--fill', `${pct}%`);
}

function renderGridPanel() {
  const gap = $('#gapIn');
  const rad = $('#radiusIn');
  if (document.activeElement !== gap) gap.value = D.gap;
  if (document.activeElement !== rad) rad.value = D.radius;
  $('#gapOut').textContent = D.gap;
  $('#radiusOut').textContent = D.radius;
  fillRange(gap);
  fillRange(rad);
}

function renderBgPanel() {
  const seg = $('#bgSeg');
  if (!seg.children.length) {
    seg.innerHTML = [
      ['color', 'Colour'],
      ['gradient', 'Gradient'],
      ['grain', 'Grain'],
    ]
      .map(([k, l]) => `<button type="button" role="radio" data-bg="${k}">${l}</button>`)
      .join('');
  }
  for (const b of seg.children) b.setAttribute('aria-checked', String(b.dataset.bg === D.bg.type));
  const sw = $('#bgSwatches');
  if (D.bg.type === 'gradient') {
    sw.innerHTML = BG_GRADIENTS.map(
      ([a, b]) =>
        `<button type="button" class="swatch" style="background:linear-gradient(135deg,${a},${b})" data-grad="${a},${b}" aria-label="Gradient ${a} to ${b}" aria-pressed="${a === D.bg.c1 && b === D.bg.c2}"></button>`
    ).join('');
  } else {
    sw.innerHTML = BG_SOLIDS.map(
      (c) => `<button type="button" class="swatch" style="background:${c}" data-solid="${c}" aria-label="Colour ${c}" aria-pressed="${c === D.bg.c1}"></button>`
    ).join('');
  }
  const cols = $('#bgColors');
  cols.innerHTML =
    D.bg.type === 'gradient'
      ? `${colorFieldHTML('bgC1', D.bg.c1, 'First colour')}${colorFieldHTML('bgC2', D.bg.c2, 'Second colour')}`
      : colorFieldHTML('bgC1', D.bg.c1, 'Background colour');
  $('#grainRow').hidden = D.bg.type !== 'grain';
  const gi = $('#grainIn');
  if (document.activeElement !== gi) gi.value = D.bg.grain;
  $('#grainOut').textContent = D.bg.grain;
  fillRange(gi);
}

let layoutsTimer = null;
let layoutsKey = '';
function scheduleLayouts() {
  clearTimeout(layoutsTimer);
  layoutsTimer = setTimeout(renderLayouts, 80);
}
function renderLayouts() {
  const key = `${D.size}|${D.preset}|${D.auto}`;
  if (key === layoutsKey) return;
  layoutsKey = key;
  const S = SIZES[D.size];
  $('#layouts').innerHTML = TEMPLATES.map((tpl) => {
    const cells = templateCells(tpl, D.size)
      .map((c) => {
        return `<span style="left:calc(${c.x * 100}% + 1.5px);top:calc(${c.y * 100}% + 1.5px);width:calc(${c.w * 100}% - 3px);height:calc(${c.h * 100}% - 3px)"></span>`;
      })
      .join('');
    const active = D.auto && D.preset === tpl.id;
    return `<button type="button" class="layout-btn" data-preset="${tpl.id}" aria-pressed="${active}" aria-label="${tpl.name}, ${tpl.cells.length} cells"><span class="mini" style="aspect-ratio:${S.w}/${S.h}">${cells}</span><span class="layout-name">${tpl.name}</span></button>`;
  }).join('');
}

// --- Actions ---------------------------------------------------------------------

function select(id) {
  if (selected === id) return;
  selected = id;
  if (adjust !== id) adjust = null;
  render();
  if (id && openTab && openTab !== 'tile') openSheet('tile');
}

// A new tile re-fits the whole grid in the current layout style, so it lands
// at a sensible size. Undo puts the grid back as it was.
function addTile(tile) {
  // A layout keeps its shape: the new tile fills the biggest empty space, or
  // takes half of the biggest tile.
  if (D.free) {
    const space = holes()[0];
    if (space) return fillSpace(space, tile);
    return splitBiggest(tile);
  }
  change((d) => {
    d.tiles[tile.id] = tile;
    d.order.push(tile.id);
    relayout(d, d.preset, d.seed);
  });
  select(tile.id);
}

// Halve the biggest plain tile along its longer side; the new tile takes one half.
function splitBiggest(tile) {
  const { w: W, h: H } = SIZES[D.size];
  const shaped = new Set(Object.keys(D.free).filter((k) => k.includes('~')).map((k) => k.split('~')[0]));
  const big = D.order
    .filter((id) => D.free[id] && !shaped.has(id))
    .sort((a, b) => D.free[b].w * W * D.free[b].h * H - D.free[a].w * W * D.free[a].h * H)[0];
  if (!big) return;
  change((d) => {
    const f = d.free[big];
    const across = f.w * W >= f.h * H;
    const half = across ? { x: f.x + f.w / 2, y: f.y, w: f.w / 2, h: f.h } : { x: f.x, y: f.y + f.h / 2, w: f.w, h: f.h / 2 };
    if (across) f.w /= 2;
    else f.h /= 2;
    d.tiles[tile.id] = tile;
    d.order.push(tile.id);
    d.free[tile.id] = half;
    d.auto = false;
  });
  select(tile.id);
}

// Empty spaces in a hand-shaped grid, big enough for a tile.
function holes() {
  if (!D.free) return [];
  return emptySpaces(D.free, minFrac('v'), minFrac('h'));
}

function fillSpace(space, tile = newMediaTile()) {
  change((d) => {
    d.tiles[tile.id] = tile;
    d.order.push(tile.id);
    d.free[tile.id] = { x: space.x, y: space.y, w: space.w, h: space.h };
    d.auto = false;
  });
  select(tile.id);
}

function removeTile(id) {
  if (!D.tiles[id]) return;
  change((d) => {
    delete d.tiles[id];
    if (d.free) {
      delete d.free[id];
      for (const k of armsOf(d.free, id)) delete d.free[k];
    }
    d.order = d.order.filter((x) => x !== id);
    if (d.auto && d.order.length && !d.free) relayout(d);
  });
  if (selected === id) select(null);
}

function moveSelected(delta) {
  if (D.free) {
    // Hand-shaped: swap places with the next tile in reading order.
    const F = D.free;
    const ord = D.order.slice().sort((p, q) => F[p].y - F[q].y || F[p].x - F[q].x);
    const i = ord.indexOf(selected);
    const other = ord[clamp(i + delta, 0, ord.length - 1)];
    if (!other || other === selected) return;
    return change((d) => {
      swapPlaces(d.free, selected, other);
      d.auto = false;
    });
  }
  const i = D.order.indexOf(selected);
  const j = clamp(i + delta, 0, D.order.length - 1);
  if (i === j) return;
  change((d) => {
    unpin();
    const from = d.order.indexOf(selected);
    d.order.splice(from, 1);
    d.order.splice(clamp(from + delta, 0, d.order.length), 0, selected);
    d.auto = false;
  });
}

// Width and Height buttons, and Shift + arrow keys: a small step, the same way
// as pulling the edge (into empty space it grows; a neighbour shrinks).
function stepSize(id, key, dir) {
  pushHistory();
  goFree();
  const start = cloneFree(D.free);
  const f = start[id];
  const edge = key === 'w' ? 'e' : 's';
  const now = key === 'w' ? f.x + f.w : f.y + f.h;
  moveEdge(D.free, start, id, edge, now + dir * 0.03, minFrac(key === 'w' ? 'v' : 'h'));
  D.auto = false;
  persist();
  render();
}

function shuffle() {
  const before = signature(D.order, D.tiles);
  pushHistory();
  for (let k = 0; k < 10; k++) {
    relayout(D, D.preset, 1 + Math.floor(Math.random() * 1e6));
    if (signature(D.order, D.tiles) !== before) break;
  }
  persist();
  render();
  const b = $('#shuffleBtn');
  b.classList.remove('spin');
  void b.offsetWidth;
  b.classList.add('spin');
}

function placeMedia(ids, targetId) {
  let kept = 0;
  const placed = new Map(); // media id -> the tile it went into
  change((d) => {
    const q = ids.slice();
    const target = targetId && d.tiles[targetId];
    if (target && q.length) {
      if (target.kind !== 'media') Object.assign(target, { kind: 'media', zoom: 1, empty: '#2A344A' });
      target.media = q.shift();
      target.zoom = 1;
      fitClip(target);
      placed.set(target.media, targetId);
    }
    for (const id of d.order) {
      const t = d.tiles[id];
      if (!q.length) break;
      if (t.kind === 'media' && !urlFor(t)) {
        t.media = q.shift();
        t.zoom = 1;
        fitClip(t);
        placed.set(t.media, id);
      }
    }
    // A hand-shaped grid keeps its shape: new pictures fill its empty spaces,
    // and any more wait in Your work, ready to drag onto a tile.
    if (d.free) {
      for (const space of emptySpaces(d.free, minFrac('v'), minFrac('h'))) {
        if (!q.length) break;
        const t = newMediaTile();
        t.media = q.shift();
        fitClip(t);
        placed.set(t.media, t.id);
        d.tiles[t.id] = t;
        d.order.push(t.id);
        d.free[t.id] = { x: space.x, y: space.y, w: space.w, h: space.h };
      }
      kept = q.length;
      return;
    }
    while (q.length) {
      const t = newMediaTile();
      t.media = q.shift();
      fitClip(t);
      placed.set(t.media, t.id);
      d.tiles[t.id] = t;
      d.order.push(t.id);
    }
    if (d.auto) relayout(d);
  });
  // One video added: select its tile, so its trim is right there.
  const vids = ids.filter((mid) => mediaById(mid)?.type === 'video' && placed.has(mid));
  if (ids.length === 1 && vids.length === 1) {
    select(placed.get(vids[0]));
    const m = mediaById(vids[0]);
    if (m.dur > MAX_CLIP) toast(`Trimmed to the first ${MAX_CLIP} seconds. Change it under Trim in the Tile panel.`);
  } else if (vids.some((mid) => mediaById(mid).dur > MAX_CLIP)) {
    toast(`Long videos play their first ${MAX_CLIP} seconds. Select a tile to trim it.`);
  }
  if (kept) toast(`${kept === 1 ? 'One is' : `${kept} are`} waiting in Your work. Drag onto a tile, or add a tile with the plus.`);
}

// A new clip in a tile starts from the beginning, at most MAX_CLIP long.
function fitClip(t) {
  const m = mediaById(t.media);
  if (m && m.type === 'video' && m.dur > MAX_CLIP) t.trim = { a: 0, b: MAX_CLIP };
  else delete t.trim;
}

async function storeMedia(rec) {
  const id = uid();
  try {
    await putBlob(id, rec.blob);
  } catch {
    toast('This browser is out of space, so this piece will not be kept after a refresh.');
  }
  urls.set(id, URL.createObjectURL(rec.blob));
  const m = { id, type: rec.type, name: rec.name, w: rec.w, h: rec.h, dur: rec.dur };
  media.push(m);
  return m;
}

async function addFiles(fileList, targetId = null) {
  const files = [...fileList];
  if (!files.length) return;
  const errors = [];
  const added = [];
  for (const f of files) {
    try {
      added.push(await storeMedia(await readFile(f)));
    } catch (e) {
      errors.push(e.message);
    }
  }
  if (added.length) placeMedia(added.map((m) => m.id), targetId);
  if (errors.length) toast(errors[0]);
}

async function addSamples() {
  const btn = $('#sampleBtn');
  btn.disabled = true;
  const recs = await makeSamples(6);
  const added = [];
  for (const r of recs) added.push(await storeMedia(r));
  btn.disabled = false;
  placeMedia(added.map((m) => m.id));
}

async function removeMedia(mid) {
  const m = mediaById(mid);
  if (!m) return;
  media = media.filter((x) => x.id !== mid);
  const url = urls.get(mid);
  urls.delete(mid);
  imageCache.delete(mid);
  change((d) => {
    for (const id of d.order) if (d.tiles[id].media === mid) d.tiles[id].media = null;
    if (d.auto && !d.free) relayout(d);
  });
  setTimeout(() => url && URL.revokeObjectURL(url), 1000);
  delBlob(mid).catch(() => {});
  toast(`${m.name} removed`);
}

function useMediaInTile(mid) {
  const sel = selected && D.tiles[selected];
  if (sel && (sel.kind === 'media' || !urlFor(sel))) return placeMedia([mid], selected);
  const empty = D.order.find((id) => D.tiles[id].kind === 'media' && !urlFor(D.tiles[id]));
  if (empty) return placeMedia([mid], empty);
  placeMedia([mid]);
}

function openPicker(targetId = null) {
  pickTarget = targetId;
  $('#fileInput').click();
}

// --- Export ----------------------------------------------------------------------

function imageEl(mid) {
  let img = imageCache.get(mid);
  if (!img) {
    img = new Image();
    img.src = urls.get(mid);
    imageCache.set(mid, img);
  }
  return img;
}

// Some recordings (WebM made in a browser, some screen recorders) do not
// store their length, and the browser cannot jump around in them until it
// has found it. Jump past the end once, so it does, then come back.
function fixLength(v) {
  v.addEventListener(
    'loadedmetadata',
    () => {
      if (Number.isFinite(v.duration)) return;
      const back = () => {
        if (!Number.isFinite(v.duration)) return;
        v.removeEventListener('durationchange', back);
        v.currentTime = 0;
      };
      v.addEventListener('durationchange', back);
      v.currentTime = 1e7;
    },
    { once: true }
  );
}

function makeVideo(mid) {
  const v = document.createElement('video');
  fixLength(v);
  v.src = urls.get(mid);
  v.muted = true;
  v.playsInline = true;
  v.setAttribute('playsinline', '');
  v.preload = 'auto';
  $('#offscreen').append(v);
  return v;
}

async function exportSources() {
  const map = new Map();
  for (const m of media) {
    if (!urls.has(m.id)) continue;
    if (m.type === 'image') {
      const img = imageEl(m.id);
      try {
        await img.decode();
      } catch {}
      map.set(m.id, img);
    } else {
      const v = document.querySelector(`.tile-in video[data-media="${m.id}"]`);
      map.set(m.id, v || makeVideo(m.id));
    }
  }
  return map;
}

const fileName = (ext) => `bento-${D.size.replace(':', 'x')}.${ext}`;

let progressCancel = null;
function openProgress(title, text, onCancel) {
  $('#progressTitle').textContent = title;
  $('#progressText').textContent = text;
  $('#progressBar').style.width = '0%';
  $('#progressBar').parentElement.hidden = false;
  const btn = $('#progressCancel');
  btn.textContent = 'Cancel';
  btn.className = 'btn btn-soft';
  progressCancel = onCancel;
  $('#progressVeil').hidden = false;
}
function closeProgress() {
  $('#progressVeil').hidden = true;
  progressCancel = null;
}
function showReady(title, text, label, onSave) {
  $('#progressTitle').textContent = title;
  $('#progressText').textContent = text;
  $('#progressBar').parentElement.hidden = true;
  const btn = $('#progressCancel');
  btn.textContent = label;
  btn.className = 'btn btn-accent';
  progressCancel = async () => {
    closeProgress();
    await onSave();
  };
  $('#progressVeil').hidden = false;
}

async function deliver(blob, name, what, note) {
  const file = new File([blob], name, { type: blob.type });
  if (wantsShareSheet(file)) {
    showReady(`Your ${what} is ready`, 'Save it to your photos or send it on.', `Save ${what}`, () => shareOrDownload(blob, name));
  } else {
    closeProgress();
    await shareOrDownload(blob, name);
    toast(note || `${what[0].toUpperCase()}${what.slice(1)} saved`);
  }
}

async function exportPicture() {
  closeMenu();
  openProgress('Making your picture', quality === '4k' ? 'Drawing it in 4K, so it stays sharp.' : 'Drawing it in Full HD.', closeProgress);
  try {
    const blob = await renderPNG(JSON.parse(snapshot()), live.place, live.rows, await exportSources(), exportScale());
    if (!blob) throw new Error('The picture could not be made.');
    await deliver(blob, fileName('png'), 'picture');
  } catch (e) {
    closeProgress();
    toast(e.message || 'The picture could not be made.');
  }
}

async function exportVideo() {
  if (!hasVideoTile() && !hasMotion()) return toast('Add a video to a tile, or choose an animation in Motion.');
  closeMenu();
  const ctrl = new AbortController();
  openProgress('Making your video', 'It records in real time, so it takes as long as the video. Keep this tab open.', () => {
    ctrl.abort();
    closeProgress();
  });
  try {
    const sources = await exportSources();
    const out = await renderVideo(JSON.parse(snapshot()), live.place, live.rows, sources, makeVideo, (p) => {
      $('#progressBar').style.width = `${Math.round(p * 100)}%`;
    }, ctrl.signal, exportScale(), videoLength === 'auto' ? null : Number(videoLength));
    if (!out) return;
    await deliver(out.blob, fileName(out.ext), 'video', out.ext === 'mp4' ? 'Video saved' : 'Video saved as WebM, because this browser cannot make MP4');
  } catch (e) {
    closeProgress();
    toast(e.message || 'The video could not be made.');
  }
}

function closeAddMenu() {
  $('#addMenu').hidden = true;
  $('#addBtn').setAttribute('aria-expanded', 'false');
}

function closeMenu() {
  $('#exportMenu').hidden = true;
  $('#exportBtn').setAttribute('aria-expanded', 'false');
}

// --- Phone sheet -------------------------------------------------------------------

const TAB_SECTIONS = { work: ['secWork'], layouts: ['secLayouts'], tile: ['secTile'], style: ['secGrid', 'secBg', 'secMotion'] };
const homes = new Map();
let openTab = null;

function openSheet(tab) {
  if (openTab === tab) return closeSheet();
  closeSheet();
  openTab = tab;
  const body = $('#sheetBody');
  for (const id of TAB_SECTIONS[tab]) {
    const el = document.getElementById(id);
    homes.set(id, { parent: el.parentNode, next: el.nextSibling });
    body.append(el);
  }
  $('#sheet').hidden = false;
  $('#sheet').scrollTop = 0;
  updateTabs();
}

function closeSheet() {
  for (const [id, h] of homes) {
    const el = document.getElementById(id);
    h.parent.insertBefore(el, h.next && h.next.parentNode === h.parent ? h.next : null);
  }
  homes.clear();
  $('#sheet').hidden = true;
  openTab = null;
  updateTabs();
}

function updateTabs() {
  document.querySelectorAll('#tabbar button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tab === openTab)));
}

// --- Toast -----------------------------------------------------------------------

let toastTimer = null;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  el.style.animation = 'none';
  void el.offsetWidth;
  el.style.animation = '';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 2800);
}

// --- Pointer: select, move, resize -------------------------------------------------

function cellAt(clientX, clientY) {
  const fr = $('#frame').getBoundingClientRect();
  const g = live.geo;
  const px = (clientX - fr.left) / live.scale;
  const py = (clientY - fr.top) / live.scale;
  return {
    x: clamp(Math.floor((px - g.pad + g.gap / 2) / (g.cw + g.gap)), 0, D.cols - 1),
    y: clamp(Math.floor((py - g.pad + g.gap / 2) / (g.rh + g.gap)), 0, live.rows - 1),
  };
}

// --- Lines, edges and moving tiles ---------------------------------------------------

// A screen point as fractions of the frame's content area.
function fracAt(clientX, clientY) {
  const fr = $('#frame').getBoundingClientRect();
  const { w: W, h: H } = SIZES[D.size];
  const g = D.gap;
  const px = (clientX - fr.left) / live.scale;
  const py = (clientY - fr.top) / live.scale;
  return { x: (px - g / 2) / (W - g), y: (py - g / 2) / (H - g), AW: W - g, AH: H - g };
}

function lineAt(clientX, clientY) {
  if (!live.geo) return null;
  const F = currentFree();
  const p = fracAt(clientX, clientY);
  const tolPx = Math.max(D.gap / 2 + 1, (phone.matches ? 12 : 7) / live.scale);
  const tx = tolPx / p.AW;
  const ty = tolPx / p.AH;
  // The join inside a shaped tile is not a line between tiles.
  const sameTile = (id, x, y) => {
    const o = tileAt(F, x, y, id);
    return o && ownerOf(o) === ownerOf(id);
  };
  for (const id in F) {
    const f = F[id];
    const right = f.x + f.w;
    if (right < 1 - 1e-4 && Math.abs(p.x - right) <= tx && p.y >= f.y && p.y <= f.y + f.h && !sameTile(id, right + 1e-3, p.y)) {
      const l = lineThrough(F, 'v', right, p.y);
      if (l) return l;
    }
    const bottom = f.y + f.h;
    if (bottom < 1 - 1e-4 && Math.abs(p.y - bottom) <= ty && p.x >= f.x && p.x <= f.x + f.w && !sameTile(id, p.x, bottom + 1e-3)) {
      const l = lineThrough(F, 'h', bottom, p.x);
      if (l) return l;
    }
  }
  return null;
}

// The pink line along a tile edge, and the thin snap guides across the frame.
function frameMark(cls) {
  const frame = $('#frame');
  let el = frame.querySelector(`.${cls}`);
  if (!el) {
    el = document.createElement('div');
    el.className = cls;
    frame.append(el);
  }
  return el;
}

function showLine(s) {
  const frame = $('#frame');
  const el = frameMark('split-line');
  if (!s) {
    el.hidden = true;
    frame.classList.remove('over-v', 'over-h');
    return;
  }
  const { w: W, h: H } = SIZES[D.size];
  const g = D.gap;
  const k = live.scale;
  const v = s.dir === 'v';
  const AW = W - g;
  const AH = H - g;
  const across = g / 2 + s.at * (v ? AW : AH);
  const from = g / 2 + s.a * (v ? AH : AW) + g / 2;
  const to = g / 2 + s.b * (v ? AH : AW) - g / 2;
  el.hidden = false;
  el.style.cssText = v
    ? `left:${across * k - 2}px;top:${from * k}px;width:4px;height:${Math.max(4, (to - from) * k)}px`
    : `top:${across * k - 2}px;left:${from * k}px;height:4px;width:${Math.max(4, (to - from) * k)}px`;
  frame.classList.toggle('over-v', v);
  frame.classList.toggle('over-h', !v);
}

function showGuides(list) {
  const frame = $('#frame');
  frame.querySelectorAll('.snap-guide').forEach((g) => g.remove());
  const { w: W, h: H } = SIZES[D.size];
  const g = D.gap;
  for (const s of list || []) {
    const el = document.createElement('div');
    el.className = 'snap-guide';
    const v = s.dir === 'v';
    const at = (g / 2 + s.at * ((v ? W : H) - g)) * live.scale;
    el.style.cssText = v ? `left:${at - 0.5}px;top:0;bottom:0;width:1px` : `top:${at - 0.5}px;left:0;right:0;height:1px`;
    frame.append(el);
  }
}

function onPointerDown(e) {
  if (playing) stopMotion();
  if (e.button !== 0 || drag || resize || pan || divider) return;
  if (e.target.closest('.add, .hole-add')) return;
  const frame = $('#frame');
  const handle = e.target.closest('.handle');
  const line = !handle && adjust === null ? lineAt(e.clientX, e.clientY) : null;
  if (line) {
    e.preventDefault();
    const before = snapshot();
    goFree();
    const p = fracAt(e.clientX, e.clientY);
    const l = lineThrough(D.free, line.dir, line.at, line.dir === 'v' ? p.y : p.x) || line;
    divider = { line: l, start: cloneFree(D.free), x: e.clientX, y: e.clientY, before, moved: false };
    showLine(l);
    frame.classList.add('no-anim');
    capture(frame, e.pointerId);
    return;
  }
  const tileEl = e.target.closest('.tile');
  if (!tileEl) return select(null);
  const id = tileEl.dataset.id;
  if (handle && handle.dataset.side) {
    e.preventDefault();
    const s = JSON.parse(handle.dataset.side);
    const before = snapshot();
    const start = cloneFree(D.free);
    // A part's free end alone: it can be pushed back in until it goes away.
    const [k0, side0] = s.pieces[0];
    const stretch = isStretch(start, id, s);
    const lone = !stretch && s.pieces.length === 1 && start[k0].side === side0 ? k0 : null;
    resize = lone
      ? { id, arm: lone, x: e.clientX, y: e.clientY, start, before, moved: false }
      : { id, side: s, stretch, x: e.clientX, y: e.clientY, start, before, moved: false };
    frame.classList.add('no-anim');
    capture(frame, e.pointerId);
    return;
  }
  if (handle && (handle.dataset.spot || handle.dataset.arm)) {
    e.preventDefault();
    const before = snapshot();
    const start = cloneFree(D.free);
    let key = handle.dataset.arm;
    if (!key) {
      // A new part, no size yet, growing out of the open stretch of the side.
      const s = JSON.parse(handle.dataset.spot);
      key = newArmKey(start, id);
      const v = s.side === 'w' || s.side === 'e';
      start[key] = v ? { x: s.at, y: s.a, w: 0, h: s.b - s.a, side: s.side } : { x: s.a, y: s.at, w: s.b - s.a, h: 0, side: s.side };
    }
    resize = { id, arm: key, x: e.clientX, y: e.clientY, start, before, moved: false };
    frame.classList.add('no-anim');
    capture(frame, e.pointerId);
    return;
  }
  if (handle) {
    e.preventDefault();
    const before = snapshot();
    goFree();
    resize = { id, dir: handle.dataset.dir, x: e.clientX, y: e.clientY, start: cloneFree(D.free), before, moved: false };
    frame.classList.add('no-anim');
    capture(frame, e.pointerId);
    return;
  }
  if (selected !== id) select(id);
  const el = tileEls.get(id).el;
  if (adjust === id) {
    e.preventDefault();
    const t = D.tiles[id];
    const m = mediaById(t.media);
    const r = pictureRect(id);
    const b = m && mediaBox(m.w, m.h, r.w * live.scale, r.h * live.scale, t);
    if (b) {
      pan = {
        id, el, x: e.clientX, y: e.clientY, pushed: false, free: t.clip === false,
        fx0: t.fx ?? 0.5, fy0: t.fy ?? 0.5, ox: r.w * live.scale - b.w, oy: r.h * live.scale - b.h,
        dx0: t.dx || 0, dy0: t.dy || 0, w: r.w * live.scale, h: r.h * live.scale,
      };
      el.classList.add('is-panning');
      capture(frame, e.pointerId);
    }
    return;
  }
  drag = { id, el, x: e.clientX, y: e.clientY, left: parseFloat(el.style.left), top: parseFloat(el.style.top), moving: false, cell: '', target: null };
  capture(frame, e.pointerId);
}

// Keep receiving the pointer while dragging; harmless if the browser says no.
function capture(el, id) {
  try {
    el.setPointerCapture(id);
  } catch {}
}

function firstMove(state) {
  if (state.moved) return;
  state.moved = true;
  D.auto = false;
  undoStack.push(state.before);
  if (undoStack.length > 80) undoStack.shift();
  redoStack = [];
}

// One redraw per screen frame while dragging, with the newest position.
let moveQueued = null;
function onPointerMove(e) {
  if (divider || resize) {
    const first = !moveQueued;
    moveQueued = { clientX: e.clientX, clientY: e.clientY, altKey: e.altKey, target: e.target, pointerType: e.pointerType };
    if (first) {
      requestAnimationFrame(() => {
        const ev = moveQueued;
        moveQueued = null;
        if (divider || resize) applyMove(ev);
      });
    }
    return;
  }
  applyMove(e);
}

function applyMove(e) {
  if (divider) {
    const { line, start } = divider;
    const v = line.dir === 'v';
    const { w: W, h: H } = SIZES[D.size];
    const A = (v ? W : H) - D.gap;
    let to = line.at + (v ? e.clientX - divider.x : e.clientY - divider.y) / live.scale / A;
    const snapped = e.altKey ? null : snapTo(to, start, line.dir, new Set([...line.A, ...line.B]), 4 / live.scale / A, { a: line.a, b: line.b });
    if (snapped !== null) to = snapped;
    firstMove(divider);
    D.free = cloneFree(start);
    const at = slideLine(D.free, start, line, to, minFrac(line.dir));
    compute();
    renderFrame();
    showLine({ ...line, at });
    showGuides(snapped !== null && Math.abs(at - snapped) < 1e-9 ? [{ dir: line.dir, at }] : []);
    return;
  }
  if (!drag && !resize && !pan && e.pointerType === 'mouse') {
    showLine(adjust === null && !e.target.closest('.handle') ? lineAt(e.clientX, e.clientY) : null);
  }
  if (pan) {
    const t = D.tiles[pan.id];
    const dx = e.clientX - pan.x;
    const dy = e.clientY - pan.y;
    if (!pan.pushed && Math.hypot(dx, dy) > 2) {
      pushHistory();
      pan.pushed = true;
    }
    if (!pan.pushed) return;
    if (pan.free) {
      t.dx = pan.dx0 + dx / pan.w;
      t.dy = pan.dy0 + dy / pan.h;
    } else {
      if (Math.abs(pan.ox) > 0.5) t.fx = clamp(pan.fx0 + dx / pan.ox, 0, 1);
      if (Math.abs(pan.oy) > 0.5) t.fy = clamp(pan.fy0 + dy / pan.oy, 0, 1);
    }
    renderFrame();
    return;
  }
  if (resize && resize.side) {
    // One straight side of a shaped tile: every piece along it moves together.
    const { start, side: s } = resize;
    const { w: W, h: H } = SIZES[D.size];
    const v = s.side === 'w' || s.side === 'e';
    const A = (v ? W : H) - D.gap;
    let to = s.at + (v ? e.clientX - resize.x : e.clientY - resize.y) / live.scale / A;
    const own = new Set([resize.id, ...armsOf(start, resize.id)]);
    const sn = e.altKey ? null : snapTo(to, start, v ? 'v' : 'h', own, 4 / live.scale / A, { a: s.a, b: s.b });
    if (sn !== null) to = sn;
    firstMove(resize);
    const min = minFrac(v ? 'v' : 'h');
    // Part of a side: only that stretch moves, when the shape allows it.
    const stretch = resize.stretch ? moveStretch(start, resize.stretch, s, to, min) : null;
    D.free = stretch || cloneFree(start);
    let at = stretch ? to : null;
    let cur = start;
    if (!stretch) {
      for (const [k, side] of s.pieces) {
        if (!D.free[k]) continue;
        at = moveEdge(D.free, cur, k, side, to, min);
        cur = cloneFree(D.free);
      }
    }
    compute();
    renderFrame();
    showGuides(sn !== null && at !== null && Math.abs(at - sn) < 1e-9 ? [{ dir: v ? 'v' : 'h', at }] : []);
    return;
  }
  if (resize && resize.arm) {
    // Grow (or shrink) one part of the tile, as with any edge: into empty space
    // it grows; into a neighbour, the neighbour shrinks. Back past its start, it goes.
    const { start, arm } = resize;
    const { w: W, h: H } = SIZES[D.size];
    const f0 = start[arm];
    const v = f0.side === 'w' || f0.side === 'e';
    const A = (v ? W : H) - D.gap;
    const { inner, outer } = armEdges(f0);
    let to = outer + (v ? e.clientX - resize.x : e.clientY - resize.y) / live.scale / A;
    const near = v ? { a: f0.y, b: f0.y + f0.h } : { a: f0.x, b: f0.x + f0.w };
    const sn = e.altKey ? null : snapTo(to, start, v ? 'v' : 'h', new Set([arm, resize.id]), 4 / live.scale / A, near);
    if (sn !== null) to = sn;
    firstMove(resize);
    D.free = cloneFree(start);
    const min = minFrac(v ? 'v' : 'h');
    const outward = f0.side === 'n' || f0.side === 'w' ? inner - to : to - inner;
    let at = null;
    if (outward < min / 2) delete D.free[arm];
    else at = moveEdge(D.free, start, arm, f0.side, to, min);
    compute();
    renderFrame();
    showGuides(sn !== null && at !== null && Math.abs(at - sn) < 1e-9 ? [{ dir: v ? 'v' : 'h', at }] : []);
    return;
  }
  if (resize) {
    const { id, start, dir } = resize;
    const { w: W, h: H } = SIZES[D.size];
    const AW = W - D.gap;
    const AH = H - D.gap;
    const me = start[id];
    const skip = new Set([id]);
    const guides = [];
    firstMove(resize);
    D.free = cloneFree(start);
    // Left or right edge first, then top or bottom, so corners do both.
    const hx = dir.includes('e') ? 'e' : dir.includes('w') ? 'w' : null;
    const hy = dir.includes('s') ? 's' : dir.includes('n') ? 'n' : null;
    if (hx) {
      let to = (hx === 'e' ? me.x + me.w : me.x) + (e.clientX - resize.x) / live.scale / AW;
      const sn = e.altKey ? null : snapTo(to, start, 'v', skip, 4 / live.scale / AW, { a: me.y, b: me.y + me.h });
      if (sn !== null) to = sn;
      const at = moveEdge(D.free, start, id, hx, to, minFrac('v'));
      if (sn !== null && Math.abs(at - sn) < 1e-9) guides.push({ dir: 'v', at });
    }
    if (hy) {
      const mid = cloneFree(D.free);
      const now = mid[id];
      let to = (hy === 's' ? me.y + me.h : me.y) + (e.clientY - resize.y) / live.scale / AH;
      const sn = e.altKey ? null : snapTo(to, start, 'h', skip, 4 / live.scale / AH, { a: now.x, b: now.x + now.w });
      if (sn !== null) to = sn;
      const at = moveEdge(D.free, mid, id, hy, to, minFrac('h'));
      if (sn !== null && Math.abs(at - sn) < 1e-9) guides.push({ dir: 'h', at });
    }
    compute();
    renderFrame();
    showGuides(guides);
    return;
  }
  if (!drag) return;
  const dx = e.clientX - drag.x;
  const dy = e.clientY - drag.y;
  if (!drag.moving) {
    if (Math.hypot(dx, dy) < 5) return;
    drag.moving = true;
    pushHistory();
    unpin();
    drag.el.classList.add('is-dragging');
  }
  drag.el.style.left = `${drag.left + dx}px`;
  drag.el.style.top = `${drag.top + dy}px`;
  if (D.free) {
    // Hand-shaped: drop on another tile to swap places.
    const p = fracAt(e.clientX, e.clientY);
    const hit = tileAt(D.free, p.x, p.y, drag.id);
    const target = hit && ownerOf(hit) !== drag.id ? ownerOf(hit) : null;
    if (target !== drag.target) {
      if (drag.target) tileEls.get(drag.target)?.el.classList.remove('is-drop');
      if (target) tileEls.get(target)?.el.classList.add('is-drop');
      drag.target = target;
    }
    return;
  }
  const cell = cellAt(e.clientX, e.clientY);
  const key = `${cell.x},${cell.y}`;
  if (key === drag.cell) return;
  drag.cell = key;
  const next = orderForDrop(D.order, live.place, drag.id, cell, D.cols);
  if (next.join() !== D.order.join()) {
    D.order = next;
    D.auto = false;
    compute();
    renderFrame();
    renderToolbar();
  }
}

function onPointerUp() {
  if (divider || resize) {
    const moved = (divider || resize).moved;
    divider = null;
    resize = null;
    showLine(null);
    showGuides([]);
    $('#frame').classList.remove('no-anim');
    if (moved) persist();
    render();
    return;
  }
  if (pan) {
    pan.el.classList.remove('is-panning');
    const pushed = pan.pushed;
    pan = null;
    if (pushed) persist();
    return;
  }
  if (!drag) return;
  const { moving, el, target, id } = drag;
  drag = null;
  if (moving) {
    el.classList.remove('is-dragging');
    if (target) {
      tileEls.get(target)?.el.classList.remove('is-drop');
      if (D.free) {
        swapPlaces(D.free, id, target);
        D.auto = false;
      }
    }
    persist();
    requestAnimationFrame(() => render());
  }
}

// --- Wiring ----------------------------------------------------------------------

function wire() {
  const frame = $('#frame');
  frame.addEventListener('pointerdown', onPointerDown);
  frame.addEventListener('pointermove', onPointerMove);
  frame.addEventListener('pointerup', onPointerUp);
  frame.addEventListener('pointercancel', onPointerUp);
  frame.addEventListener('lostpointercapture', onPointerUp);
  frame.addEventListener('pointerleave', () => {
    if (!divider) showLine(null);
  });
  frame.addEventListener('click', (e) => {
    const add = e.target.closest('.add');
    if (add) {
      const id = add.closest('.tile').dataset.id;
      selected = id;
      openPicker(id);
    }
  });
  frame.addEventListener('dblclick', (e) => {
    const tileEl = e.target.closest('.tile');
    if (!tileEl) return;
    const id = tileEl.dataset.id;
    if (!urlFor(D.tiles[id])) return;
    selected = id;
    adjust = adjust === id ? null : id;
    render();
  });
  $('#stage').addEventListener('pointerdown', (e) => {
    if (e.target === $('#stage')) select(null);
  });

  // Drops: files from the computer, or a piece dragged from Your work.
  let dragDepth = 0;
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  window.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return;
    dragDepth++;
    $('#dropVeil').hidden = false;
  });
  window.addEventListener('dragleave', (e) => {
    if (!hasFiles(e)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) $('#dropVeil').hidden = true;
  });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    $('#dropVeil').hidden = true;
    clearDropMarks();
    if (e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files);
  });
  const clearDropMarks = () => document.querySelectorAll('.tile.is-drop').forEach((t) => t.classList.remove('is-drop'));
  frame.addEventListener('dragover', (e) => {
    e.preventDefault();
    const tile = e.target.closest('.tile');
    clearDropMarks();
    if (tile) tile.classList.add('is-drop');
  });
  frame.addEventListener('dragleave', (e) => {
    if (!frame.contains(e.relatedTarget)) clearDropMarks();
  });
  frame.addEventListener('drop', (e) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepth = 0;
    $('#dropVeil').hidden = true;
    clearDropMarks();
    const tile = e.target.closest('.tile');
    const tileId = tile ? tile.dataset.id : null;
    const data = e.dataTransfer.getData('text/plain');
    if (data && data.startsWith('bento-media:')) {
      const mid = data.slice(12);
      if (tileId) placeMedia([mid], tileId);
      else useMediaInTile(mid);
    } else if (e.dataTransfer.files?.length) addFiles(e.dataTransfer.files, tileId);
  });

  // Your work
  $('#sampleBtn').addEventListener('click', addSamples);
  $('#fileInput').addEventListener('change', (e) => {
    const files = e.target.files;
    const target = pickTarget;
    pickTarget = null;
    addFiles(files, target).finally(() => (e.target.value = ''));
  });
  const work = $('#workGrid');
  work.addEventListener('click', (e) => {
    const rm = e.target.closest('[data-remove-media]');
    if (rm) return removeMedia(rm.dataset.removeMedia);
    if (e.target.closest('#addMediaBtn')) return openPicker(null);
    const th = e.target.closest('.thumb');
    if (th) useMediaInTile(th.dataset.media);
  });
  work.addEventListener('keydown', (e) => {
    const th = e.target.closest('.thumb');
    if (th && (e.key === 'Enter' || e.key === ' ') && e.target === th) {
      e.preventDefault();
      useMediaInTile(th.dataset.media);
    }
  });
  work.addEventListener('dragstart', (e) => {
    const th = e.target.closest('.thumb');
    if (!th) return;
    e.dataTransfer.setData('text/plain', `bento-media:${th.dataset.media}`);
    e.dataTransfer.effectAllowed = 'copy';
  });

  // Layouts
  $('#layouts').addEventListener('click', (e) => {
    const b = e.target.closest('[data-preset]');
    if (b) change((d) => relayout(d, b.dataset.preset, 1));
  });

  // Top bar
  $('#sizeSeg').addEventListener('click', (e) => {
    const b = e.target.closest('[data-size]');
    if (!b || b.dataset.size === D.size) return;
    change((d) => {
      d.size = b.dataset.size;
      if (d.auto) relayout(d);
    });
  });
  $('#exportBtn').addEventListener('click', (e) => {
    e.stopPropagation();
    const menu = $('#exportMenu');
    menu.hidden = !menu.hidden;
    $('#exportBtn').setAttribute('aria-expanded', String(!menu.hidden));
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.export-wrap')) closeMenu();
  });
  $('#lengthSeg').addEventListener('click', (e) => {
    const b = e.target.closest('[data-length]');
    if (b) chooseLength(b.dataset.length);
  });
  $('#qualitySeg').addEventListener('click', (e) => {
    const b = e.target.closest('[data-quality]');
    if (!b) return;
    quality = b.dataset.quality;
    localStorage.setItem('bento:quality', quality);
    renderTop();
  });
  $('#exportPng').addEventListener('click', exportPicture);
  $('#exportVideo').addEventListener('click', exportVideo);
  $('#progressCancel').addEventListener('click', () => progressCancel && progressCancel());

  // Toolbar
  $('#undoBtn').addEventListener('click', undo);
  $('#redoBtn').addEventListener('click', redo);
  $('#addBtn').addEventListener('click', (e) => {
    e.stopPropagation();
    const menu = $('#addMenu');
    menu.hidden = !menu.hidden;
    $('#addBtn').setAttribute('aria-expanded', String(!menu.hidden));
  });
  document.addEventListener('click', (e) => {
    const space = e.target.closest('.hole-add');
    if (space) return fillSpace(JSON.parse(space.parentElement.dataset.space));
    const make = e.target.closest('[data-new]');
    if (make) {
      closeAddMenu();
      const kind = make.dataset.new;
      return addTile(kind === 'text' ? newTextTile('New text') : kind === 'number' ? newNumberTile() : newMediaTile());
    }
    if (!e.target.closest('.add-wrap')) closeAddMenu();
  });
  $('#shuffleBtn').addEventListener('click', shuffle);
  $('#themeBtn').addEventListener('click', () => {
    setTheme(currentTheme() === 'dark' ? 'light' : 'dark');
  });
  matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => renderThemeBtn());
  renderThemeBtn();
  $('#playBtn').addEventListener('click', playMotion);
  $('#secMotion').addEventListener('click', (e) => {
    if (e.target.closest('[data-play]')) return playMotion();
    const len = e.target.closest('[data-video-length]');
    if (len) return chooseLength(len.dataset.videoLength);
    const pre = e.target.closest('[data-motion-preset]');
    const ord = e.target.closest('[data-motion-order]');
    const spd = e.target.closest('[data-motion-speed]');
    const loop = e.target.closest('[data-motion-loop]');
    if (!pre && !ord && !spd && !loop) return;
    if (playing) stopMotion();
    change((d) => {
      d.motion = { ...defaultMotion(), ...(d.motion || {}) };
      if (pre) d.motion.preset = pre.dataset.motionPreset;
      if (ord) d.motion.order = ord.dataset.motionOrder;
      if (spd) d.motion.speed = spd.dataset.motionSpeed;
      if (loop) d.motion.loop = loop.dataset.motionLoop === 'on';
    });
    // Show the new choice straight away.
    if (pre && pre.dataset.motionPreset !== 'none') playMotion();
  });

  // Tile panel (rebuilt often, so listen on the section)
  const tileSec = $('#secTile');
  tileSec.addEventListener('click', (e) => {
    const t = selected && D.tiles[selected];
    if (!t) return;
    const kind = e.target.closest('[data-kind]');
    if (kind && kind.dataset.kind !== t.kind) {
      return change((d) => {
        const x = d.tiles[selected];
        x.kind = kind.dataset.kind;
        if (x.kind === 'text') {
          x.text = x.text || 'New text';
          x.color = x.color || '#E8ECF4';
        }
        if (x.kind === 'number') {
          x.num = x.num || '12';
          x.label = x.label ?? 'screens';
          x.color = x.color || '#FF6B8B';
        }
        if (x.kind === 'media') {
          x.zoom = x.zoom || 1;
          x.empty = x.empty || '#2A344A';
        }
      });
    }
    const clip = e.target.closest('[data-clip]');
    if (clip) {
      return change((d) => {
        const x = d.tiles[selected];
        if (clip.dataset.clip === 'off') x.clip = false;
        else {
          delete x.clip;
          delete x.dx;
          delete x.dy;
          x.zoom = Math.max(1, x.zoom || 1);
        }
      });
    }
    const fit = e.target.closest('[data-fit]');
    if (fit) return change((d) => (d.tiles[selected].fit = fit.dataset.fit));
    if (e.target.closest('[data-adjust]')) {
      adjust = adjust === selected ? null : selected;
      return render();
    }
    if (e.target.closest('[data-recenter]')) {
      return change((d) => Object.assign(d.tiles[selected], { fx: 0.5, fy: 0.5, zoom: 1 }));
    }
    const pick = e.target.closest('[data-pick]');
    if (pick) return placeMedia([pick.dataset.pick], selected);
    if (e.target.closest('[data-add]')) return openPicker(selected);
    const sw = e.target.closest('[data-tile-color]');
    if (sw) return change((d) => (d.tiles[selected].color = sw.dataset.tileColor));
    const step = e.target.closest('[data-step]');
    if (step) {
      const key = step.closest('.stepper').dataset.span;
      return stepSize(selected, key, Number(step.dataset.step));
    }
    if (e.target.closest('[data-remove-tile]')) removeTile(selected);
  });
  tileSec.addEventListener('focusin', (e) => {
    if (e.target.matches('input, textarea')) beginGesture();
  });
  tileSec.addEventListener('focusout', (e) => {
    if (e.target.matches('input, textarea')) endGesture();
  });
  tileSec.addEventListener('pointerdown', (e) => {
    if (e.target.matches('input[type=range]')) beginGesture();
  });
  tileSec.addEventListener('input', (e) => {
    const t = selected && D.tiles[selected];
    if (!t) return;
    beginGesture();
    const v = e.target.value;
    if (e.target.classList.contains('trim-in')) return onTrimInput(e.target, t);
    if (e.target.id === 'tileText') t.text = v;
    else if (e.target.id === 'tileNum') t.num = v;
    else if (e.target.id === 'tileLabel') t.label = v;
    else if (e.target.id === 'zoomIn') {
      t.zoom = Number(v) / 100;
      $('#zoomOut').textContent = `${v}%`;
      fillRange(e.target);
    } else if (e.target.id === 'emptyIn') {
      t.empty = v;
      e.target.nextElementSibling.textContent = v;
    } else if (e.target.id === 'tileColorIn') {
      t.color = v;
      e.target.nextElementSibling.textContent = v;
      tileSec.querySelectorAll('[data-tile-color]').forEach((s) => s.setAttribute('aria-pressed', 'false'));
    } else return;
    persist();
    render({ panels: false });
  });
  tileSec.addEventListener('change', (e) => {
    if (e.target.classList.contains('trim-in')) {
      // Let go: the tile plays its new part again, from its start.
      const vid = selected && document.querySelector(`#frame .tile[data-id="${selected}"] video`);
      if (vid) {
        delete vid.dataset.hold;
        vid.currentTime = Number(vid.dataset.a) || 0;
        vid.play().catch(() => {});
      }
      endGesture();
      return;
    }
    if (e.target.matches('[data-tile-motion]')) {
      const v = e.target.value;
      return change((d) => {
        if (v) d.tiles[selected].motion = v;
        else delete d.tiles[selected].motion;
      });
    }
    if (e.target.matches('input[type=range], input[type=color]')) endGesture();
  });

  // Grid panel
  for (const [id, key] of [
    ['#gapIn', 'gap'],
    ['#radiusIn', 'radius'],
  ]) {
    const input = $(id);
    input.addEventListener('pointerdown', beginGesture);
    input.addEventListener('focus', beginGesture);
    input.addEventListener('input', () => {
      beginGesture();
      D[key] = Number(input.value);
      persist();
      render({ panels: false });
      renderGridPanel();
    });
    input.addEventListener('change', endGesture);
    input.addEventListener('blur', endGesture);
  }

  // Background panel
  $('#bgSeg').addEventListener('click', (e) => {
    const b = e.target.closest('[data-bg]');
    if (!b || b.dataset.bg === D.bg.type) return;
    change((d) => {
      d.bg.type = b.dataset.bg;
      if (d.bg.type === 'grain' && !d.bg.grain) d.bg.grain = 18;
    });
  });
  $('#bgSwatches').addEventListener('click', (e) => {
    const s = e.target.closest('[data-solid]');
    const g = e.target.closest('[data-grad]');
    if (s) change((d) => (d.bg.c1 = s.dataset.solid));
    if (g) {
      const [a, b] = g.dataset.grad.split(',');
      change((d) => {
        d.bg.c1 = a;
        d.bg.c2 = b;
      });
    }
  });
  $('#bgColors').addEventListener('focusin', beginGesture);
  $('#bgColors').addEventListener('input', (e) => {
    beginGesture();
    if (e.target.id === 'bgC1') D.bg.c1 = e.target.value;
    if (e.target.id === 'bgC2') D.bg.c2 = e.target.value;
    e.target.nextElementSibling.textContent = e.target.value;
    document.querySelectorAll('#bgSwatches .swatch').forEach((s) => s.setAttribute('aria-pressed', 'false'));
    persist();
    render({ panels: false });
  });
  $('#bgColors').addEventListener('change', endGesture);
  const gi = $('#grainIn');
  gi.addEventListener('pointerdown', beginGesture);
  gi.addEventListener('input', () => {
    beginGesture();
    D.bg.grain = Number(gi.value);
    $('#grainOut').textContent = gi.value;
    fillRange(gi);
    persist();
    render({ panels: false });
  });
  gi.addEventListener('change', endGesture);

  // Phone tabs
  $('#tabbar').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (b) openSheet(b.dataset.tab);
  });
  $('#sheetGrip').addEventListener('click', closeSheet);
  phone.addEventListener('change', () => {
    if (!phone.matches) closeSheet();
  });

  // Keyboard
  document.addEventListener('keydown', (e) => {
    const typing = e.target.matches('input, textarea, select, [contenteditable]');
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'z' && !typing) {
      e.preventDefault();
      return e.shiftKey ? redo() : undo();
    }
    if (mod && e.key.toLowerCase() === 'y' && !typing) {
      e.preventDefault();
      return redo();
    }
    if (e.key === 'Escape') {
      if (!$('#exportMenu').hidden) return closeMenu();
      if (!$('#addMenu').hidden) return closeAddMenu();
      if (adjust) {
        adjust = null;
        return render();
      }
      if (openTab) return closeSheet();
      if (!typing) return select(null);
    }
    if (typing) return;
    const tileEl = e.target.closest && e.target.closest('.tile');
    if (tileEl && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      const id = tileEl.dataset.id;
      if (selected !== id) return select(id);
      if (D.tiles[id].kind === 'media' && !urlFor(D.tiles[id])) openPicker(id);
      return;
    }
    if (!selected) return;
    const t = D.tiles[selected];
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      return removeTile(selected);
    }
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (arrows[e.key]) {
      e.preventDefault();
      const [x, y] = arrows[e.key];
      if (adjust === selected) {
        // Nudge the picture: the arrow moves it the way it points.
        const r = pictureRect(selected);
        const m = mediaById(t.media);
        const b = m && mediaBox(m.w, m.h, r.w, r.h, t);
        if (!b) return;
        beginGesture();
        const step = e.shiftKey ? 0.15 : 0.05;
        if (t.clip === false) {
          t.dx = (t.dx || 0) + x * step * 0.5;
          t.dy = (t.dy || 0) + y * step * 0.5;
          endGesture();
          persist();
          return render({ panels: false });
        }
        if (x && Math.abs(r.w - b.w) > 0.5) t.fx = clamp((t.fx ?? 0.5) + x * step * Math.sign(r.w - b.w), 0, 1);
        if (y && Math.abs(r.h - b.h) > 0.5) t.fy = clamp((t.fy ?? 0.5) + y * step * Math.sign(r.h - b.h), 0, 1);
        endGesture();
        persist();
        return render({ panels: false });
      }
      if (e.shiftKey) {
        if (x) stepSize(selected, 'w', x);
        if (y) stepSize(selected, 'h', y);
      } else moveSelected(x || y * (D.free ? 2 : Math.max(1, Math.round(D.cols / 2))));
      requestAnimationFrame(() => tileEls.get(selected)?.el.focus({ preventScroll: true }));
    }
  });
  $('#frame').addEventListener('focusin', (e) => {
    const tileEl = e.target.closest('.tile');
    if (tileEl && selected !== tileEl.dataset.id && !drag) select(tileEl.dataset.id);
  });

  // Fit the preview when the space changes.
  const ro = new ResizeObserver(() => {
    if (!D) return;
    const frame = $('#frame');
    frame.classList.add('no-anim');
    compute();
    renderFrame();
    requestAnimationFrame(() => frame.classList.remove('no-anim'));
  });
  ro.observe($('#stage'));
}

// --- Start -----------------------------------------------------------------------

async function init() {
  wire();
  const saved = loadState();
  if (saved && saved.design && saved.design.v === 1 && saved.design.order) {
    D = saved.design;
    media = Array.isArray(saved.media) ? saved.media : [];
  }
  const kept = [];
  for (const m of media) {
    try {
      const blob = await getBlob(m.id);
      if (blob) {
        urls.set(m.id, URL.createObjectURL(blob));
        kept.push(m);
      }
    } catch {}
  }
  media = kept;
  if (!D) D = defaultDesign();
  if (!D.fine) {
    // Work saved before the finer grid: split every cell the same way.
    D.cols *= FINE;
    D.rows *= FINE;
    for (const id in D.tiles) {
      D.tiles[id].w *= FINE;
      D.tiles[id].h *= FINE;
    }
    D.fine = FINE;
  }
  if (D.pos) {
    // Work saved with exact places in grid steps: keep them, as fractions.
    let rows = D.rows || 1;
    for (const id in D.pos) rows = Math.max(rows, D.pos[id].y + D.pos[id].h);
    D.free = toFree(D.pos, D.cols, rows);
    D.rows = rows;
    delete D.pos;
  }
  await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))]);
  render();
  requestAnimationFrame(watchTrims);
  firstPaint = false;
  setTimeout(() => document.querySelectorAll('.tile.settle').forEach((t) => t.classList.remove('settle')), 2000);
}

init();
