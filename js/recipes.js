// Fifteen hand-shaped starting layouts, in the spirit of the bento grids
// people share (a hero picture, stat boards, specimen sheets, phone rows,
// frames, galleries). Each recipe is a tree of cuts: side by side ('v') or
// stacked ('h'), with weights. Empty branches give their space to their
// neighbours, so any number of tiles fills the frame with no holes. The
// result is a hand-shaped layout (fractions), so everything stays editable.

import { SIZES, rng } from './layout.js';

export const RECIPES = [
  { id: 'spotlight', name: 'Spotlight' },
  { id: 'sidebar', name: 'Sidebar' },
  { id: 'columns', name: 'Columns' },
  { id: 'bands', name: 'Bands' },
  { id: 'stats', name: 'Stats' },
  { id: 'specimen', name: 'Specimen' },
  { id: 'product', name: 'Product' },
  { id: 'phones', name: 'Phones' },
  { id: 'portrait', name: 'Portrait' },
  { id: 'frame', name: 'Frame' },
  { id: 'magazine', name: 'Magazine' },
  { id: 'gallery', name: 'Gallery' },
  { id: 'staircase', name: 'Staircase' },
  { id: 'lshape', name: 'L shape' },
  { id: 'split', name: 'Split' },
];
export const isRecipe = (id) => RECIPES.some((r) => r.id === id);

const V = (...parts) => ({ split: 'v', parts });
const H = (...parts) => ({ split: 'h', parts });
const P = (w, node) => ({ w, node });
const row = (ids) => ({ ids, mode: 'row' });
const col = (ids, weights) => ({ ids, mode: 'col', weights });
const grid = (ids) => ({ ids, mode: 'grid' });
const one = (ids) => ({ ids, mode: 'grid' });

// Split a list into k groups, round robin, so each group gets a fair share.
function deal(list, k) {
  const out = Array.from({ length: k }, () => []);
  list.forEach((id, i) => out[i % k].push(id));
  return out;
}

const TREES = {
  spotlight: (r) => {
    const [top, bottom] = deal(r.small, 2);
    return H(P(1, row(top)), P(2.6, one(r.hero)), P(1, row(bottom)));
  },
  sidebar: (r) => V(P(1, H(P(1.5, one(r.title)), P(1, one(r.number)))), P(2.4, grid([...r.hero, ...r.media]))),
  columns: (r) => {
    const g = deal([...r.hero, ...r.small], 3);
    return V(P(1, col(g[0], [1.4, 1, 1.2])), P(1, col(g[1], [1, 1.3, 1])), P(1, col(g[2], [1.2, 1, 1.4])));
  },
  bands: (r) => {
    const [a, b] = deal([...r.hero, ...r.media], 2);
    return H(P(0.9, row([...r.title, ...r.number])), P(1.6, row(a)), P(1.6, row(b)));
  },
  stats: (r) => {
    const [a, b] = deal(r.media, 2);
    return H(P(1, row([...r.number, ...r.title, ...a])), P(2.4, V(P(2.2, one(r.hero)), P(1, col(b)))));
  },
  specimen: (r) => H(P(1.4, V(P(2.2, one(r.title)), P(1, one(r.number)))), P(2.2, grid([...r.hero, ...r.media]))),
  product: (r) => V(P(2.1, H(P(3, one(r.hero)), P(1, one(r.title)))), P(1, col([...r.number, ...r.media]))),
  phones: (r) => H(P(0.9, V(P(2.2, one(r.title)), P(1, one(r.number)))), P(3, row([...r.hero, ...r.media]))),
  portrait: (r) => {
    const [l, rr] = deal(r.small, 2);
    return V(P(1, col(l)), P(1.7, one(r.hero)), P(1, col(rr)));
  },
  frame: (r) => {
    const [t, b, l, rr] = deal(r.small, 4);
    return H(P(1, row(t)), P(2.6, V(P(1, col(l)), P(3, one(r.hero)), P(1, col(rr)))), P(1, row(b)));
  },
  magazine: (r) => {
    const [a, b] = deal(r.media, 2);
    return V(P(1.1, H(P(1.3, one(r.title)), P(1, grid(a)))), P(1.4, H(P(2, one(r.hero)), P(1, row([...r.number, ...b])))));
  },
  gallery: (r) => {
    const g = deal([...r.hero, ...r.media, ...r.title, ...r.number], 3);
    return V(P(1, col(g[0], [1.5, 1, 1.25])), P(1, col(g[1], [1, 1.6, 1])), P(1, col(g[2], [1.25, 1, 1.5])));
  },
  staircase: (r) => {
    const [a, b] = deal(r.media, 2);
    return H(P(2, V(P(2.2, one(r.hero)), P(1, col(a)))), P(1.25, V(P(1, row([...r.number, ...b])), P(1.7, one(r.title)))));
  },
  lshape: (r) => {
    const [a, b] = deal([...r.title, ...r.number, ...r.media], 2);
    return V(P(2.3, H(P(2.3, one(r.hero)), P(1, row(a)))), P(1, col(b)));
  },
  split: (r) => V(P(1, one(r.hero)), P(1, grid([...r.title, ...r.number, ...r.media]))),
};

// Drop empty branches; their space goes to their neighbours.
function prune(node) {
  if (node.ids) return node.ids.length ? node : null;
  const parts = node.parts.map((p) => ({ w: p.w, node: prune(p.node) })).filter((p) => p.node);
  if (!parts.length) return null;
  if (parts.length === 1) return parts[0].node;
  return { split: node.split, parts };
}

// Cells for one leaf, inside rect (fractions), with the frame's real shape.
function cells(leaf, rect, px) {
  const n = leaf.ids.length;
  const out = [];
  if (leaf.mode === 'row' || (leaf.mode === 'grid' && n <= 1)) {
    for (let i = 0; i < n; i++) out.push({ x: rect.x + (rect.w * i) / n, y: rect.y, w: rect.w / n, h: rect.h });
    return out;
  }
  if (leaf.mode === 'col') {
    const ws = leaf.ids.map((_, i) => (leaf.weights ? leaf.weights[i % leaf.weights.length] : 1));
    const sum = ws.reduce((a, b) => a + b, 0);
    let y = rect.y;
    ws.forEach((w) => {
      const h = (rect.h * w) / sum;
      out.push({ x: rect.x, y, w: rect.w, h });
      y += h;
    });
    return out;
  }
  // grid: as square as possible; the last row stretches, so no holes
  const RW = rect.w * px.w;
  const RH = rect.h * px.h;
  let best = 1;
  let bestCost = Infinity;
  for (let c = 1; c <= n; c++) {
    const rows = Math.ceil(n / c);
    const cost = Math.abs(Math.log(RW / c / (RH / rows)));
    if (cost < bestCost) {
      bestCost = cost;
      best = c;
    }
  }
  const rows = Math.ceil(n / best);
  let k = 0;
  for (let r = 0; r < rows; r++) {
    const inRow = Math.min(best, n - k);
    for (let c = 0; c < inRow; c++) {
      out.push({ x: rect.x + (rect.w * c) / inRow, y: rect.y + (rect.h * r) / rows, w: rect.w / inRow, h: rect.h / rows });
      k++;
    }
  }
  return out;
}

function place(node, rect, px, out) {
  if (node.ids) {
    const cs = cells(node, rect, px);
    // Tall pictures to the tall cells, wide ones to the wide cells.
    const ids = node.ids.slice().sort((a, b) => px.aspect(a) - px.aspect(b));
    const order = cs.map((c, i) => ({ i, a: (c.w * px.w) / (c.h * px.h) })).sort((p, q) => p.a - q.a);
    order.forEach((o, k) => (out[ids[k]] = cs[o.i]));
    return;
  }
  const sum = node.parts.reduce((a, p) => a + p.w, 0);
  let at = node.split === 'v' ? rect.x : rect.y;
  for (const p of node.parts) {
    const size = ((node.split === 'v' ? rect.w : rect.h) * p.w) / sum;
    const r = node.split === 'v' ? { x: at, y: rect.y, w: size, h: rect.h } : { x: rect.x, y: at, w: rect.w, h: size };
    place(p.node, r, px, out);
    at += size;
  }
}

// infoFor(tile) -> { role: 'media' | 'empty' | 'title' | 'number', aspect, area }
export function buildRecipe(id, size, tiles, order, infoFor, seed) {
  const rand = rng(seed * 7919 + id.length * 31);
  const ids = order.filter((x) => tiles[x]).sort();
  const info = Object.fromEntries(ids.map((x) => [x, infoFor(tiles[x])]));
  const title = ids.filter((x) => info[x].role === 'title');
  const number = ids.filter((x) => info[x].role === 'number');
  let media = ids.filter((x) => info[x].role === 'media' || info[x].role === 'empty');
  for (let i = media.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [media[i], media[j]] = [media[j], media[i]];
  }
  const { w, h } = SIZES[size];
  const px = { w, h, aspect: (x) => info[x].aspect || 1 };
  const build = (heroId) => {
    let hero = heroId ? [heroId] : [];
    let rest = media.filter((x) => x !== heroId);
    if (!hero.length && rest.length) hero = [rest.shift()];
    let r = { hero, title, number, media: rest, small: [...title, ...number, ...rest] };
    if (!hero.length && title.length) r = { ...r, hero: [title[0]], title: title.slice(1), small: [...title.slice(1), ...number, ...rest] };
    const tree = prune(TREES[id](r)) || grid(ids);
    const out = {};
    place(tree, { x: 0, y: 0, w: 1, h: 1 }, px, out);
    return { out, hero: r.hero[0] };
  };
  // The hero: the real picture whose shape best fits the hero cell. Build
  // once to measure that cell, then pick (Shuffle varies between the best two).
  const real = media.filter((x) => info[x].role === 'media');
  let { out, hero } = build(real[0]);
  if (real.length > 1 && hero && out[hero]) {
    const c = out[hero];
    const cellAspect = (c.w * w) / (c.h * h);
    const ranked = real.slice().sort((a, b) => Math.abs(Math.log(info[a].aspect / cellAspect)) - Math.abs(Math.log(info[b].aspect / cellAspect)));
    const pick = ranked[seed % 2 === 0 ? 0 : Math.min(1, ranked.length - 1)];
    if (pick !== real[0]) out = build(pick).out;
  }
  // Mirror some of the time, so Shuffle gives real variety.
  const flipX = rand() < 0.5;
  const flipY = rand() < 0.25;
  for (const x in out) {
    const f = out[x];
    if (flipX) f.x = 1 - f.x - f.w;
    if (flipY) f.y = 1 - f.y - f.h;
  }
  return out;
}
