// Hand-shaped starting layouts, from how the best bento grids people share
// are built: pieces that interlock, three clear sizes, the headline as the
// hero, seams that do not line up. Some are trees of cuts ('v' side by side,
// 'h' stacked); the most distinctive (pinwheel, interlock, orbit) are exact
// pieces. Either way any number of tiles fills the frame with no holes, and
// the result is a hand-shaped layout (fractions), so everything stays
// editable.

import { SIZES, rng } from './layout.js';

export const RECIPES = [
  { id: 'pinwheel', name: 'Pinwheel' },
  { id: 'spiral', name: 'Golden spiral' },
  { id: 'headline', name: 'Headline' },
  { id: 'brick', name: 'Brick' },
  { id: 'interlock', name: 'Interlock' },
  { id: 'orbit', name: 'Orbit' },
  { id: 'filmstrip', name: 'Filmstrip' },
  { id: 'spine', name: 'Spine' },
  { id: 'tbar', name: 'T-bar' },
  { id: 'diptych', name: 'Diptych' },
  { id: 'spotlight', name: 'Spotlight' },
  { id: 'frame', name: 'Frame' },
  { id: 'sidebar', name: 'Sidebar' },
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
  frame: (r) => {
    const [t, b, l, rr] = deal(r.small, 4);
    return H(P(1, row(t)), P(2.6, V(P(1, col(l)), P(3, one(r.hero)), P(1, col(rr)))), P(1, row(b)));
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


// --- Exact-piece layouts -----------------------------------------------------
// Drawn for a portrait frame; on wide frames they turn on their side.
// pool: where extra pictures go when there are more pictures than pieces.
const S = (role, x, y, w, h, pool = false) => ({ role, x, y, w, h, pool });
const SLOTS = {
  pinwheel: [S('hero', 0, 0, 0.68, 0.36), S('media', 0.68, 0, 0.32, 0.62, true), S('media', 0.32, 0.62, 0.68, 0.38, true), S('title', 0, 0.36, 0.32, 0.64), S('number', 0.32, 0.36, 0.36, 0.26)],
  spiral: [S('hero', 0, 0, 0.618, 1), S('media', 0.618, 0, 0.382, 0.618, true), S('title', 0.764, 0.618, 0.236, 0.382), S('number', 0.618, 0.764, 0.146, 0.236), S('media', 0.618, 0.618, 0.146, 0.146)],
  headline: [S('title', 0, 0, 0.66, 0.42), S('number', 0.66, 0, 0.34, 0.21), S('media', 0.66, 0.21, 0.34, 0.21), S('hero', 0, 0.42, 0.5, 0.58), S('media', 0.5, 0.42, 0.25, 0.29, true), S('media', 0.75, 0.42, 0.25, 0.29), S('media', 0.5, 0.71, 0.5, 0.29, true)],
  brick: [S('hero', 0, 0, 0.36, 0.56), S('media', 0, 0.56, 0.36, 0.44, true), S('title', 0.36, 0, 0.32, 0.3), S('media', 0.36, 0.3, 0.32, 0.4), S('number', 0.36, 0.7, 0.32, 0.3), S('media', 0.68, 0, 0.32, 0.44), S('media', 0.68, 0.44, 0.32, 0.56, true)],
  interlock: [S('hero', 0, 0, 0.3, 0.6), S('number', 0.3, 0, 0.2, 0.3), S('media', 0.5, 0, 0.2, 0.3), S('title', 0.3, 0.3, 0.4, 0.3), S('media', 0.7, 0, 0.3, 0.74), S('media', 0, 0.6, 0.7, 0.4, true), S('media', 0.7, 0.74, 0.3, 0.26)],
  orbit: [S('media', 0, 0, 0.4, 0.24), S('number', 0.4, 0, 0.24, 0.24), S('media', 0.64, 0, 0.36, 0.4, true), S('title', 0, 0.24, 0.24, 0.46), S('hero', 0.24, 0.24, 0.4, 0.5), S('media', 0.64, 0.4, 0.36, 0.34), S('media', 0, 0.7, 0.24, 0.3), S('media', 0.24, 0.74, 0.76, 0.26, true)],
  filmstrip: [S('hero', 0, 0, 1, 0.6), S('title', 0, 0.6, 0.62, 0.2), S('number', 0.62, 0.6, 0.38, 0.2), S('media', 0, 0.8, 1, 0.2, 'row')],
  spine: [S('title', 0, 0, 0.26, 1), S('hero', 0.26, 0, 0.74, 0.52), S('media', 0.26, 0.52, 0.37, 0.48, true), S('number', 0.63, 0.52, 0.37, 0.2), S('media', 0.63, 0.72, 0.185, 0.28), S('media', 0.815, 0.72, 0.185, 0.28)],
  tbar: [S('hero', 0, 0, 1, 0.44), S('title', 0, 0.44, 0.38, 0.56), S('media', 0.38, 0.44, 0.31, 0.26), S('media', 0.38, 0.7, 0.31, 0.3, true), S('number', 0.69, 0.44, 0.31, 0.36), S('media', 0.69, 0.8, 0.31, 0.2)],
  diptych: [S('hero', 0, 0, 0.5, 0.74), S('media', 0.5, 0, 0.5, 0.74, true), S('title', 0, 0.74, 0.58, 0.26), S('number', 0.58, 0.74, 0.21, 0.26), S('media', 0.79, 0.74, 0.21, 0.26)],
};

const near = (a, b) => Math.abs(a - b) < 1e-6;

// An empty piece is taken over by the pieces along one of its sides, when
// together they cover that side exactly. Returns false if one is stuck.
function absorbEmpty(slots) {
  for (let guard = 0; guard < 40; guard++) {
    const e = slots.find((s) => !s.ids.length);
    if (!e) return true;
    const sides = [
      { pick: (s) => near(s.y + s.h, e.y) && s.x >= e.x - 1e-6 && s.x + s.w <= e.x + e.w + 1e-6, len: (s) => s.w, total: e.w, grow: (s) => (s.h += e.h) },
      { pick: (s) => near(s.y, e.y + e.h) && s.x >= e.x - 1e-6 && s.x + s.w <= e.x + e.w + 1e-6, len: (s) => s.w, total: e.w, grow: (s) => { s.y = e.y; s.h += e.h; } },
      { pick: (s) => near(s.x + s.w, e.x) && s.y >= e.y - 1e-6 && s.y + s.h <= e.y + e.h + 1e-6, len: (s) => s.h, total: e.h, grow: (s) => (s.w += e.w) },
      { pick: (s) => near(s.x, e.x + e.w) && s.y >= e.y - 1e-6 && s.y + s.h <= e.y + e.h + 1e-6, len: (s) => s.h, total: e.h, grow: (s) => { s.x = e.x; s.w += e.w; } },
    ];
    // Prefer a side whose pieces are filled and do not include the hero.
    const options = sides
      .map((side) => ({ side, group: slots.filter((s) => s !== e && side.pick(s)) }))
      .filter(({ side, group }) => group.length && near(group.reduce((a, s) => a + side.len(s), 0), side.total))
      .sort((a, b) => (a.group.some((s) => s.role === 'hero') - b.group.some((s) => s.role === 'hero')) || (a.group.some((s) => !s.ids.length) - b.group.some((s) => !s.ids.length)));
    if (!options.length) return false;
    const { side, group } = options[0];
    group.forEach(side.grow);
    slots.splice(slots.indexOf(e), 1);
  }
  return !slots.some((s) => !s.ids.length);
}

function buildSlots(id, size, ids, info, rand, seed) {
  const { w: W, h: H } = SIZES[size];
  const wide = W / H > 1.2;
  let slots = SLOTS[id].map((s) => ({ ...s, ids: [] }));
  if (wide) slots = slots.map((s) => ({ ...s, x: s.y, y: s.x, w: s.h, h: s.w }));
  const cellAspect = (s) => (s.w * W) / (s.h * H);
  const fitCost = (tile, s) => Math.abs(Math.log((info[tile].aspect || 1) / cellAspect(s)));
  const text = ids.filter((x) => info[x].role === 'title');
  const nums = ids.filter((x) => info[x].role === 'number');
  const media = ids.filter((x) => info[x].role === 'media' || info[x].role === 'empty');
  for (let i = media.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [media[i], media[j]] = [media[j], media[i]];
  }
  const used = new Set();
  const heroSlot = slots.find((s) => s.role === 'hero');
  const real = media.filter((x) => info[x].role === 'media').sort((a, b) => fitCost(a, heroSlot) - fitCost(b, heroSlot));
  const hero = real[seed % 2 === 0 ? 0 : Math.min(1, real.length - 1)] || media[0] || text[0];
  if (hero) {
    heroSlot.ids.push(hero);
    used.add(hero);
  }
  const titleSlot = slots.find((s) => s.role === 'title');
  const t = text.find((x) => !used.has(x));
  if (titleSlot && t) {
    titleSlot.ids.push(t);
    used.add(t);
  }
  const numberSlot = slots.find((s) => s.role === 'number');
  if (numberSlot && nums[0]) {
    numberSlot.ids.push(nums[0]);
    used.add(nums[0]);
  }
  // Fill the open pieces, biggest first, with the picture that fits it best.
  const rest = [...media, ...text, ...nums].filter((x) => !used.has(x));
  const open = slots.filter((s) => !s.ids.length).sort((a, b) => b.w * b.h - a.w * a.h);
  for (const s of open) {
    if (!rest.length) break;
    rest.sort((a, b) => fitCost(a, s) - fitCost(b, s));
    s.ids.push(rest.shift());
  }
  // More pictures than pieces: the pool pieces share them out.
  // Each extra goes to the picture piece with the most room per tile, so
  // pieces split once at most and the layout's shape stays readable.
  if (rest.length) {
    let pools = slots.filter((s) => s.role !== 'hero' && s.role !== 'title' && s.role !== 'number' && s.ids.length);
    if (!pools.length) pools = slots.filter((s) => s.role !== 'hero' && s.ids.length);
    const room = (s) => ((s.w * s.h) / (s.ids.length + 1)) * (s.pool ? 1.3 : 1);
    for (const x of rest) pools.reduce((a, b) => (room(b) > room(a) ? b : a)).ids.push(x);
  }
  if (!absorbEmpty(slots)) return null;
  const px = { w: W, h: H, aspect: (x) => info[x].aspect || 1 };
  const out = {};
  for (const s of slots) {
    // The filmstrip's strip turns with the frame; past five it becomes a small grid.
    const mode = s.pool === 'row' && s.ids.length <= 5 ? (wide ? 'col' : 'row') : 'grid';
    place({ ids: s.ids, mode }, { x: s.x, y: s.y, w: s.w, h: s.h }, px, out);
  }
  return out;
}

// infoFor(tile) -> { role: 'media' | 'empty' | 'title' | 'number', aspect, area }
export function buildRecipe(id, size, tiles, order, infoFor, seed) {
  const rand = rng(seed * 7919 + id.length * 31);
  const ids = order.filter((x) => tiles[x]).sort();
  const info = Object.fromEntries(ids.map((x) => [x, infoFor(tiles[x])]));
  if (SLOTS[id]) {
    const fixed = buildSlots(id, size, ids, info, rand, seed);
    if (fixed) {
      const flipX = rand() < 0.5;
      const flipY = rand() < 0.2;
      for (const x in fixed) {
        if (flipX) fixed[x].x = 1 - fixed[x].x - fixed[x].w;
        if (flipY) fixed[x].y = 1 - fixed[x].y - fixed[x].h;
      }
      return fixed;
    }
    id = 'split'; // too few tiles for this layout's pieces
  }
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
