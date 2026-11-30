// Grid maths for Bento: sizes, the "reflow" every manual change uses, and the
// shape-aware packer behind Shuffle and the starting layouts.

export const SIZES = {
  '1:1': { w: 1080, h: 1080, name: 'Square post' },
  '4:5': { w: 1080, h: 1350, name: 'Portrait post' },
  '9:16': { w: 1080, h: 1920, name: 'Story' },
  '16:9': { w: 1920, h: 1080, name: 'Slide' },
};

export const PRESETS = [
  { id: 'fit', name: 'Fit' },
  { id: 'hero', name: 'Hero' },
  { id: 'band', name: 'Title band' },
  { id: 'even', name: 'Even' },
  { id: 'mosaic', name: 'Mosaic' },
];

export const MAX_COLS = 8;
export const MAX_ROWS = 12;
export const MAX_SPAN_H = 8;

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled(list, rand) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// Reflow: place tiles in order, each at the first spot (row by row) where it
// fits. Like a Figma or CSS grid with dense auto-placement.
export function flow(order, tiles, cols) {
  const occ = [];
  const free = (r, c, w, h) => {
    for (let y = r; y < r + h; y++) {
      const row = occ[y];
      if (!row) continue;
      for (let x = c; x < c + w; x++) if (row[x]) return false;
    }
    return true;
  };
  const mark = (r, c, w, h) => {
    for (let y = r; y < r + h; y++) {
      occ[y] = occ[y] || new Array(cols).fill(false);
      for (let x = c; x < c + w; x++) occ[y][x] = true;
    }
  };
  const place = {};
  let usedRows = 0;
  for (const id of order) {
    const t = tiles[id];
    if (!t) continue;
    const w = Math.max(1, Math.min(t.w, cols));
    const h = Math.max(1, t.h);
    let placed = false;
    for (let r = 0; !placed && r < 200; r++) {
      for (let c = 0; c <= cols - w; c++) {
        if (free(r, c, w, h)) {
          mark(r, c, w, h);
          place[id] = { x: c, y: r, w, h };
          usedRows = Math.max(usedRows, r + h);
          placed = true;
          break;
        }
      }
    }
  }
  return { place, usedRows };
}

// After a move or resize, a tile next to a hole grows into it, so the grid
// never shows empty gaps. It picks the neighbour whose new shape best suits
// its picture. The tile's own size setting is untouched; this is display only.
export function fillGaps(place, cols, rows, aspectOf, cellAspect, pinned = null) {
  const out = {};
  for (const id in place) out[id] = { ...place[id] };
  const grid = Array.from({ length: rows }, () => new Array(cols).fill(null));
  for (const id in out) {
    const p = out[id];
    for (let y = p.y; y < Math.min(rows, p.y + p.h); y++) for (let x = p.x; x < p.x + p.w; x++) grid[y][x] = id;
  }
  const free = (x, y, w, h) => {
    if (x < 0 || y < 0 || x + w > cols || y + h > rows) return false;
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (grid[j][i]) return false;
    return true;
  };
  const cost = (id, w, h) => Math.abs(Math.log((w * cellAspect) / h / (aspectOf(id) || 1)));
  for (let guard = 0; guard < 6000; guard++) {
    let hole = null;
    for (let y = 0; y < rows && !hole; y++) for (let x = 0; x < cols; x++) if (!grid[y][x]) { hole = { x, y }; break; }
    if (!hole) break;
    const { x, y } = hole;
    const options = [];
    // Left and upper neighbours take the whole run of free space at once, so
    // one tile fills a gap instead of several tiles stretching a little.
    const L = x > 0 ? grid[y][x - 1] : null;
    if (L) {
      const p = out[L];
      let k = 0;
      while (p.x + p.w === x && free(x + k, p.y, 1, p.h)) k++;
      if (k) options.push({ id: L, nx: p.x, ny: p.y, nw: p.w + k, nh: p.h });
    }
    const U = y > 0 ? grid[y - 1][x] : null;
    if (U) {
      const p = out[U];
      let k = 0;
      while (p.y + p.h === y && free(p.x, y + k, p.w, 1)) k++;
      if (k) options.push({ id: U, nx: p.x, ny: p.y, nw: p.w, nh: p.h + k });
    }
    const R = x < cols - 1 ? grid[y][x + 1] : null;
    if (R) { const p = out[R]; if (p.x === x + 1 && free(x, p.y, 1, p.h)) options.push({ id: R, nx: x, ny: p.y, nw: p.w + 1, nh: p.h }); }
    const B = y < rows - 1 ? grid[y + 1][x] : null;
    if (B) { const p = out[B]; if (p.y === y + 1 && free(p.x, y, p.w, 1)) options.push({ id: B, nx: p.x, ny: y, nw: p.w, nh: p.h + 1 }); }
    if (!options.length) {
      grid[y][x] = '__hole';
      continue;
    }
    const worse = (o) => cost(o.id, o.nw, o.nh) - cost(o.id, out[o.id].w, out[o.id].h) + (o.id === pinned ? 100 : 0);
    options.sort((a, b) => worse(a) - worse(b));
    const o = options[0];
    const p = out[o.id];
    Object.assign(p, { x: o.nx, y: o.ny, w: o.nw, h: o.nh });
    for (let j = p.y; j < p.y + p.h; j++) for (let i = p.x; i < p.x + p.w; i++) grid[j][i] = o.id;
  }
  return out;
}

// Which tile (if any) covers a cell, and where a dragged tile should go in
// the order when the pointer is over that cell.
export function orderForDrop(order, place, dragId, cell, cols) {
  const rest = order.filter((id) => id !== dragId);
  const from = order.indexOf(dragId);
  const over = rest.find((id) => {
    const p = place[id];
    return p && cell.x >= p.x && cell.x < p.x + p.w && cell.y >= p.y && cell.y < p.y + p.h;
  });
  let idx;
  if (over) {
    const overIdx = order.indexOf(over);
    idx = rest.indexOf(over) + (from < overIdx ? 1 : 0);
  } else {
    const key = cell.y * cols + cell.x;
    idx = rest.findIndex((id) => {
      const p = place[id];
      return p && p.y * cols + p.x > key;
    });
    if (idx < 0) idx = rest.length;
  }
  rest.splice(idx, 0, dragId);
  return rest;
}

// --- The packer -----------------------------------------------------------

const PRESET_RULES = {
  fit: { cellsPer: 2, aspectW: 1, sizeW: 0.55, jitter: 0.35, maxSpan: 3 },
  hero: { cellsPer: 2.2, aspectW: 0.7, sizeW: 0.9, jitter: 0.3, maxSpan: 4 },
  band: { cellsPer: 2, aspectW: 0.8, sizeW: 0.55, jitter: 0.35, maxSpan: 4 },
  even: { cellsPer: 1, aspectW: 0.15, sizeW: 2.5, jitter: 0.1, maxSpan: 2 },
  mosaic: { cellsPer: 2.6, aspectW: 0.2, sizeW: 0.25, jitter: 1.4, maxSpan: 3 },
};

function gridOptions(size, n, cellsPer) {
  const { w, h } = SIZES[size];
  const opts = [];
  for (let c = 1; c <= MAX_COLS; c++) {
    for (let r = 1; r <= MAX_ROWS; r++) {
      const ca = w / c / (h / r);
      if (ca < 0.68 || ca > 1.5) continue;
      const cells = c * r;
      if (cells < n || cells > Math.max(n * 4, n + 4)) continue;
      opts.push({ cols: c, rows: r, cells, ca, score: Math.abs(cells - cellsPer * n) / n + Math.abs(Math.log(ca)) * 1.5 });
    }
  }
  return opts.sort((a, b) => a.score - b.score);
}

// info: { aspect, aspectW, role } per tile. role: 'media' | 'empty' | 'title' | 'number'
function candidates(info, g, rule, rand, target, force) {
  const maxW = Math.min(g.cols, rule.maxSpan);
  const maxH = Math.min(g.rows, rule.maxSpan);
  const list = [];
  for (let w = 1; w <= maxW; w++) {
    for (let h = 1; h <= maxH; h++) {
      if (force && !force(w, h)) continue;
      const shape = (w * g.ca) / h;
      let cost = rule.aspectW * info.aspectW * Math.abs(Math.log(shape / info.aspect));
      cost += (rule.sizeW * Math.abs(w * h - target)) / Math.max(1, target);
      cost += rand() * rule.jitter;
      list.push({ w, h, cost });
    }
  }
  if (force && !list.length) {
    for (let w = 1; w <= g.cols; w++) for (let h = 1; h <= g.rows; h++) if (force(w, h)) list.push({ w, h, cost: 0 });
  }
  return list.sort((a, b) => a.cost - b.cost).slice(0, 9);
}

function packOnce(ids, cands, cols, rows, rand, budget) {
  const total = cols * rows;
  const occ = new Uint8Array(total);
  const place = {};
  const remaining = ids.slice();
  const maxArea = {};
  for (const id of ids) maxArea[id] = Math.max(...cands[id].map((s) => s.w * s.h));
  let filled = 0;
  let steps = 0;

  const fits = (i, w, h) => {
    const r = Math.floor(i / cols);
    const c = i % cols;
    if (c + w > cols || r + h > rows) return false;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (occ[(r + y) * cols + c + x]) return false;
    return true;
  };
  const set = (i, w, h, v) => {
    const r = Math.floor(i / cols);
    const c = i % cols;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) occ[(r + y) * cols + c + x] = v;
  };

  const rec = () => {
    if (++steps > budget) return false;
    let i = 0;
    while (i < total && occ[i]) i++;
    if (i >= total) return remaining.length === 0;
    if (!remaining.length) return false;
    const freeCells = total - filled;
    if (freeCells < remaining.length) return false;
    let reach = 0;
    for (const id of remaining) reach += maxArea[id];
    if (reach < freeCells) return false;
    for (const id of shuffled(remaining, rand)) {
      for (const s of cands[id]) {
        if (!fits(i, s.w, s.h)) continue;
        set(i, s.w, s.h, 1);
        filled += s.w * s.h;
        const k = remaining.indexOf(id);
        remaining.splice(k, 1);
        place[id] = { x: i % cols, y: Math.floor(i / cols), w: s.w, h: s.h, cost: s.cost };
        if (rec()) return true;
        remaining.splice(k, 0, id);
        delete place[id];
        filled -= s.w * s.h;
        set(i, s.w, s.h, 0);
        if (steps > budget) return false;
      }
    }
    return false;
  };
  return rec() ? place : null;
}

// tiles: { id: tile }, order: ids, infoFor(tile) -> { aspect, aspectW, role }
export function autoLayout(size, tiles, order, infoFor, preset, seed) {
  // Sorted, so the same tiles always give the same layout for a seed, whatever
  // order they are in now. That keeps the layout previews honest.
  const ids = order.filter((id) => tiles[id]).sort();
  const n = ids.length;
  if (!n) return { cols: 4, rows: 4, order: [], spans: {} };
  const rule = PRESET_RULES[preset] || PRESET_RULES.fit;
  const rand = rng(seed * 9973 + n * 131 + preset.length);
  const infos = {};
  for (const id of ids) infos[id] = infoFor(tiles[id]);

  const titleId = ids.find((id) => infos[id].role === 'title');
  const heroId =
    ids.filter((id) => infos[id].role === 'media').sort((a, b) => (infos[b].area || 0) - (infos[a].area || 0))[0] ||
    ids.find((id) => infos[id].role === 'empty') ||
    titleId;

  let grids = gridOptions(size, n, rule.cellsPer);
  if (!grids.length) grids = gridOptions(size, n, 1);
  const head = shuffled(grids.slice(0, 3), rand);
  grids = head.concat(grids.slice(3, 10));

  for (const g of grids) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const cands = {};
      for (const id of ids) {
        const info = infos[id];
        let target = g.cells / n;
        let force = null;
        if (info.role === 'number') target = Math.max(1, target * 0.6);
        if (info.role === 'title') target = target * 1.25;
        if (preset === 'hero' && n > 1) {
          target = id === heroId ? g.cells * 0.42 : (g.cells * 0.58) / (n - 1);
        }
        if (preset === 'band' && id === titleId) {
          force = (w) => w === g.cols;
          target = g.cols;
        }
        cands[id] = candidates(info, g, rule, rand, target, force);
      }
      const place = packOnce(ids, cands, g.cols, g.rows, rand, 2500);
      if (place) {
        const newOrder = ids.slice().sort((a, b) => place[a].y * g.cols + place[a].x - (place[b].y * g.cols + place[b].x));
        const spans = {};
        for (const id of ids) spans[id] = { w: place[id].w, h: place[id].h };
        return { cols: g.cols, rows: g.rows, order: newOrder, spans };
      }
    }
  }
  // Fallback: an even grid, filled in order.
  const { w, h } = SIZES[size];
  const cols = Math.max(1, Math.round(Math.sqrt((n * w) / h)));
  const spans = {};
  for (const id of ids) spans[id] = { w: 1, h: 1 };
  return { cols, rows: Math.ceil(n / cols), order: ids, spans };
}

export function signature(order, tiles) {
  return order.map((id) => `${id}:${tiles[id]?.w}x${tiles[id]?.h}`).join('|');
}
