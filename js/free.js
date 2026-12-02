// Hand-shaped layouts. Once a person drags an edge or the line between two
// tiles, each tile keeps an exact place, as fractions (0 to 1) of the frame's
// content area. Tiles touch edge to edge here; the gap is added when drawn,
// so the gap slider still works. Nothing fills empty space by itself.

export const EPS = 1e-6;

// From a grid placement (whole cells) to fractions.
export function toFree(place, cols, rows) {
  const out = {};
  for (const id in place) {
    const p = place[id];
    out[id] = { x: p.x / cols, y: p.y / rows, w: p.w / cols, h: p.h / rows };
  }
  return out;
}

export const cloneFree = (F) => Object.fromEntries(Object.entries(F).map(([k, v]) => [k, { ...v }]));

const overlaps = (a0, a1, b0, b1) => Math.min(a1, b1) - Math.max(a0, b0) > EPS;

// The line along tile edges at position `at` ('v' = vertical, at an x).
// It reaches as far as tiles touch it on either side, starting from `pos`.
export function lineThrough(F, dir, at, pos) {
  const v = dir === 'v';
  const lo = (f) => (v ? f.y : f.x);
  const len = (f) => (v ? f.h : f.w);
  const end = (f) => (v ? f.x + f.w : f.y + f.h);
  const start = (f) => (v ? f.x : f.y);
  const near = (a, b) => Math.abs(a - b) < 1e-4;
  const ids = Object.keys(F);
  const A = ids.filter((id) => near(end(F[id]), at));
  const B = ids.filter((id) => near(start(F[id]), at));
  const covers = (id, k) => k >= lo(F[id]) - EPS && k <= lo(F[id]) + len(F[id]) + EPS;
  const seedA = A.filter((id) => covers(id, pos));
  const seedB = B.filter((id) => covers(id, pos));
  if (!seedA.length || !seedB.length) return null;
  const inA = new Set(seedA);
  const inB = new Set(seedB);
  let a = Infinity;
  let b = -Infinity;
  for (const id of [...seedA, ...seedB]) {
    a = Math.min(a, lo(F[id]));
    b = Math.max(b, lo(F[id]) + len(F[id]));
  }
  for (let grew = true; grew; ) {
    grew = false;
    for (const [list, set] of [
      [A, inA],
      [B, inB],
    ]) {
      for (const id of list) {
        if (set.has(id)) continue;
        const f = F[id];
        if (overlaps(lo(f), lo(f) + len(f), a, b)) {
          set.add(id);
          a = Math.min(a, lo(f));
          b = Math.max(b, lo(f) + len(f));
          grew = true;
        }
      }
    }
  }
  return { dir, at, a, b, A: [...inA], B: [...inB] };
}

// Slide a line to `to`, keeping every tile at least `min` wide (or tall).
export function slideLine(F, start, line, to, min) {
  const v = line.dir === 'v';
  const p = v ? 'x' : 'y';
  const s = v ? 'w' : 'h';
  let lo = -Infinity;
  let hi = Infinity;
  for (const id of line.A) lo = Math.max(lo, start[id][p] + min);
  for (const id of line.B) hi = Math.min(hi, start[id][p] + start[id][s] - min);
  const at = Math.max(lo, Math.min(hi, to));
  for (const id of line.A) F[id][s] = at - start[id][p];
  for (const id of line.B) {
    F[id][p] = at;
    F[id][s] = start[id][p] + start[id][s] - at;
  }
  return at;
}

// Move one tile's edge to `to`: right ('e'), bottom ('s'), left ('w') or
// top ('n'). Into empty space it simply grows. Into a neighbour, the
// neighbour shrinks to make room. The opposite edge stays where it is.
export function moveEdge(F, start, id, edge, to, min) {
  const v = edge === 'e' || edge === 'w';
  const p = v ? 'x' : 'y';
  const s = v ? 'w' : 'h';
  const q = v ? 'y' : 'x';
  const t = v ? 'h' : 'w';
  const me = start[id];
  if (edge === 'w' || edge === 'n') {
    const far = me[p] + me[s];
    const from = me[p];
    let target = Math.min(far - min, Math.max(0, to));
    const pushed = [];
    if (target < from) {
      for (const other in start) {
        if (other === id) continue;
        const o = start[other];
        if (!overlaps(me[q], me[q] + me[t], o[q], o[q] + o[t])) continue;
        const oEnd = o[p] + o[s];
        if (oEnd > from + 1e-4) continue; // not on this side
        if (oEnd <= target) continue; // not reached
        pushed.push(other);
        target = Math.max(target, o[p] + min);
      }
    }
    target = Math.min(far - min, target);
    F[id][p] = target;
    F[id][s] = far - target;
    for (const other in start) {
      if (other === id) continue;
      F[other][p] = start[other][p];
      F[other][s] = start[other][s];
    }
    for (const other of pushed) {
      const o = start[other];
      if (o[p] + o[s] > target) F[other][s] = target - o[p];
    }
    return target;
  }
  const from = me[p] + me[s];
  let target = Math.max(me[p] + min, Math.min(1, to));
  const pushed = [];
  if (target > from) {
    for (const other in start) {
      if (other === id) continue;
      const o = start[other];
      if (!overlaps(me[q], me[q] + me[t], o[q], o[q] + o[t])) continue;
      if (o[p] < from - 1e-4) continue; // not on this side
      if (o[p] >= target) continue; // not reached
      pushed.push(other);
      target = Math.min(target, o[p] + o[s] - min);
    }
  }
  target = Math.max(me[p] + min, target);
  F[id][s] = target - me[p];
  for (const other in start) {
    if (other === id) continue;
    F[other][p] = start[other][p];
    F[other][s] = start[other][s];
  }
  for (const other of pushed) {
    const o = start[other];
    if (o[p] < target) {
      F[other][p] = target;
      F[other][s] = o[p] + o[s] - target;
    }
  }
  return target;
}

// Gentle snap: the closest edge of another tile, if within `tol`.
// Only edges of tiles near the moving edge count (`near` is the span along
// the edge, from a to b), so a grid-shaped layout does not feel stepped.
export function snapTo(value, F, dir, skip, tol, near) {
  const v = dir === 'v';
  let best = null;
  const cands = [0, 1];
  for (const id in F) {
    if (skip.has(id)) continue;
    const f = F[id];
    if (near) {
      const lo = v ? f.y : f.x;
      const hi = lo + (v ? f.h : f.w);
      const reach = (near.b - near.a) * 0.6 + 0.05;
      if (hi < near.a - reach || lo > near.b + reach) continue;
    }
    cands.push(v ? f.x : f.y, v ? f.x + f.w : f.y + f.h);
  }
  for (const c of cands) {
    const d = Math.abs(c - value);
    if (d <= tol && (!best || d < best.d)) best = { d, at: c };
  }
  return best ? best.at : null;
}

// Empty spaces left between tiles, as rectangles (fractions), biggest first.
// Spaces smaller than minW across or minH down are left out.
export function emptySpaces(F, minW, minH) {
  const uniq = (vals) => {
    const out = [];
    for (const v of vals.sort((a, b) => a - b)) if (!out.length || v - out[out.length - 1] > 1e-4) out.push(v);
    return out;
  };
  const tiles = Object.values(F);
  const xs = uniq([0, 1, ...tiles.flatMap((f) => [f.x, f.x + f.w])].map((v) => Math.min(1, Math.max(0, v))));
  const ys = uniq([0, 1, ...tiles.flatMap((f) => [f.y, f.y + f.h])].map((v) => Math.min(1, Math.max(0, v))));
  const nx = xs.length - 1;
  const ny = ys.length - 1;
  const free = [];
  for (let j = 0; j < ny; j++) {
    const row = [];
    const cy = (ys[j] + ys[j + 1]) / 2;
    for (let i = 0; i < nx; i++) {
      const cx = (xs[i] + xs[i + 1]) / 2;
      row.push(!tiles.some((f) => cx > f.x && cx < f.x + f.w && cy > f.y && cy < f.y + f.h));
    }
    free.push(row);
  }
  const used = free.map((r) => r.map(() => false));
  const open = (i, j) => free[j][i] && !used[j][i];
  const out = [];
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      if (!open(i, j)) continue;
      let i2 = i;
      while (i2 + 1 < nx && open(i2 + 1, j)) i2++;
      let j2 = j;
      while (j2 + 1 < ny) {
        let ok = true;
        for (let k = i; k <= i2; k++) if (!open(k, j2 + 1)) ok = false;
        if (!ok) break;
        j2++;
      }
      for (let b = j; b <= j2; b++) for (let k = i; k <= i2; k++) used[b][k] = true;
      const r = { x: xs[i], y: ys[j], w: xs[i2 + 1] - xs[i], h: ys[j2 + 1] - ys[j] };
      if (r.w >= minW && r.h >= minH) out.push(r);
    }
  }
  return out.sort((a, b) => b.w * b.h - a.w * a.h);
}

// Which tile is under a point (fractions).
export function tileAt(F, x, y, skip) {
  for (const id in F) {
    if (id === skip) continue;
    const f = F[id];
    if (x >= f.x && x <= f.x + f.w && y >= f.y && y <= f.y + f.h) return id;
  }
  return null;
}

// --- Shaped tiles (an L, or more) -------------------------------------------
// A tile can grow an extra part ("arm") out of one side, into empty space.
// Arms sit in the same map, keyed "<tile id>~<n>", with the side they grow
// from, so lines, edges and empty spaces treat them like any other piece.

export const isArm = (key) => key.includes('~');
export const ownerOf = (key) => key.split('~')[0];
export const armsOf = (F, id) => Object.keys(F).filter((k) => k.startsWith(`${id}~`));
// The piece an arm grows from: the tile itself, or another of its arms.
export const parentOf = (F, key) => (F[key] && F[key].parent) || ownerOf(key);

export function newArmKey(F, id) {
  let n = 0;
  while (F[`${id}~${n}`]) n++;
  return `${id}~${n}`;
}

// The edge an arm grows from (inner) and its free edge (outer).
export function armEdges(f) {
  if (f.side === 'n') return { inner: f.y + f.h, outer: f.y };
  if (f.side === 's') return { inner: f.y, outer: f.y + f.h };
  if (f.side === 'w') return { inner: f.x + f.w, outer: f.x };
  return { inner: f.x, outer: f.x + f.w };
}

// Keep every arm attached to its tile: its inner edge stays on the tile's
// side, and it keeps touching the tile along that side (it may reach past the
// tile's ends, as long as it does not run into another tile). An arm exactly
// as wide as the whole side becomes part of the tile; one with no size left,
// or no longer touching, goes away.
export function tidyArms(F) {
  for (let pass = 0; pass < 4; pass++) if (!tidyOnce(F)) break;
}

function tidyOnce(F) {
  let changed = false;
  for (const k of Object.keys(F)) {
    if (!isArm(k) || !F[k]) continue;
    const a = F[k];
    const m = F[parentOf(F, k)];
    if (!m) {
      delete F[k];
      changed = true;
      continue;
    }
    const v = a.side === 'n' || a.side === 's';
    if (a.side === 'n') a.h = m.y - a.y;
    else if (a.side === 's') {
      const outer = a.y + a.h;
      a.y = m.y + m.h;
      a.h = outer - a.y;
    } else if (a.side === 'w') a.w = m.x - a.x;
    else {
      const outer = a.x + a.w;
      a.x = m.x + m.w;
      a.w = outer - a.x;
    }
    const p = v ? 'x' : 'y';
    const s = v ? 'w' : 'h';
    const touch = Math.min(a[p] + a[s], m[p] + m[s]) - Math.max(a[p], m[p]);
    if (a.w < 1e-3 || a.h < 1e-3 || touch < 1e-3) {
      delete F[k];
      changed = true;
      continue;
    }
    // Reaching past the tile's end only where nothing else is.
    const own = ownerOf(k);
    const bumps = Object.keys(F).some((o) => o !== k && ownerOf(o) !== own && overlaps(a.x, a.x + a.w, F[o].x, F[o].x + F[o].w) && overlaps(a.y, a.y + a.h, F[o].y, F[o].y + F[o].h));
    if (bumps) {
      const lo = Math.max(a[p], m[p]);
      const hi = Math.min(a[p] + a[s], m[p] + m[s]);
      a[p] = lo;
      a[s] = hi - lo;
    }
    const lo = a[p];
    const hi = a[p] + a[s];
    if (Math.abs(lo - m[p]) < 1e-4 && Math.abs(hi - (m[p] + m[s])) < 1e-4) {
      // As wide as the tile: the tile simply grows.
      if (a.side === 'n') m.h += m.y - a.y, (m.y = a.y);
      else if (a.side === 's') m.h += a.h;
      else if (a.side === 'w') m.w += m.x - a.x, (m.x = a.x);
      else m.w += a.w;
      // Its own arms now grow from the piece it joined.
      for (const c of Object.keys(F)) if (F[c].parent === k) F[c].parent = a.parent;
      delete F[k];
      changed = true;
    }
  }
  return changed;
}

// Swap two tiles' places, shapes and all.
export function swapPlaces(F, a, b) {
  const fa = F[a];
  F[a] = F[b];
  F[b] = fa;
  const armsA = armsOf(F, a).map((k) => [k, F[k]]);
  const armsB = armsOf(F, b).map((k) => [k, F[k]]);
  for (const [k] of [...armsA, ...armsB]) delete F[k];
  const rename = new Map([[a, b], [b, a]]);
  for (const [k, f] of armsA) {
    const nk = newArmKey(F, b);
    F[nk] = f;
    rename.set(k, nk);
  }
  for (const [k, f] of armsB) {
    const nk = newArmKey(F, a);
    F[nk] = f;
    rename.set(k, nk);
  }
  for (const [, f] of [...armsA, ...armsB]) if (f.parent) f.parent = rename.get(f.parent) || f.parent;
}

// Where a tile can grow an arm: the parts of a side that face empty space,
// when only part of that side is open (a fully open side just grows the tile).
export function armSpots(F, id, min) {
  const m = F[id];
  const out = [];
  for (const side of ['n', 's', 'w', 'e']) {
    const v = side === 'w' || side === 'e';
    const at = side === 'n' ? m.y : side === 's' ? m.y + m.h : side === 'w' ? m.x : m.x + m.w;
    if (at < 1e-4 || at > 1 - 1e-4) continue;
    const lo = v ? m.y : m.x;
    const hi = lo + (v ? m.h : m.w);
    const covered = [];
    for (const k in F) {
      if (k === id) continue;
      const f = F[k];
      const end = side === 'n' ? f.y + f.h : side === 's' ? f.y : side === 'w' ? f.x + f.w : f.x;
      if (Math.abs(end - at) > 1e-4) continue;
      const a = v ? f.y : f.x;
      const b = a + (v ? f.h : f.w);
      if (Math.min(b, hi) - Math.max(a, lo) > 1e-6) covered.push([Math.max(a, lo), Math.min(b, hi)]);
    }
    if (!covered.length) continue;
    covered.sort((p, q) => p[0] - q[0]);
    const gaps = [];
    let cur = lo;
    for (const [a, b] of covered) {
      if (a - cur > 1e-6) gaps.push([cur, a]);
      cur = Math.max(cur, b);
    }
    if (hi - cur > 1e-6) gaps.push([cur, hi]);
    for (const [a, b] of gaps) {
      if (b - a < min) continue;
      // Room to grow: up to the nearest piece in the way.
      let room = side === 'n' || side === 'w' ? at : 1 - at;
      for (const k in F) {
        const f = F[k];
        const fa = v ? f.y : f.x;
        const fb = fa + (v ? f.h : f.w);
        if (Math.min(fb, b) - Math.max(fa, a) <= 1e-6) continue;
        const near = side === 'n' ? at - (f.y + f.h) : side === 's' ? f.y - at : side === 'w' ? at - (f.x + f.w) : f.x - at;
        if (near > -1e-4) room = Math.min(room, Math.max(0, near));
      }
      if (room >= min) out.push({ side, at, a, b });
    }
  }
  return out;
}

// The outline of a set of rectangles (pixels), as loops of corner points,
// going clockwise on screen.
export function outlineOf(rects, eps = 0.01) {
  const uniq = (vals) => {
    const out = [];
    for (const v of vals.sort((a, b) => a - b)) if (!out.length || v - out[out.length - 1] > eps) out.push(v);
    return out;
  };
  const xs = uniq(rects.flatMap((r) => [r.x, r.x + r.w]));
  const ys = uniq(rects.flatMap((r) => [r.y, r.y + r.h]));
  const nx = xs.length - 1;
  const ny = ys.length - 1;
  const on = (i, j) => {
    if (i < 0 || j < 0 || i >= nx || j >= ny) return false;
    const cx = (xs[i] + xs[i + 1]) / 2;
    const cy = (ys[j] + ys[j + 1]) / 2;
    return rects.some((r) => cx > r.x && cx < r.x + r.w && cy > r.y && cy < r.y + r.h);
  };
  const edges = new Map();
  const add = (x1, y1, x2, y2) => {
    const key = `${x1},${y1}`;
    if (!edges.has(key)) edges.set(key, []);
    edges.get(key).push([x2, y2]);
  };
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      if (!on(i, j)) continue;
      if (!on(i, j - 1)) add(xs[i], ys[j], xs[i + 1], ys[j]);
      if (!on(i + 1, j)) add(xs[i + 1], ys[j], xs[i + 1], ys[j + 1]);
      if (!on(i, j + 1)) add(xs[i + 1], ys[j + 1], xs[i], ys[j + 1]);
      if (!on(i - 1, j)) add(xs[i], ys[j + 1], xs[i], ys[j]);
    }
  }
  const loops = [];
  for (const [startKey, list] of edges) {
    while (list.length) {
      const pts = [];
      let [x, y] = startKey.split(',').map(Number);
      for (let guard = 0; guard < 4000; guard++) {
        const from = edges.get(`${x},${y}`);
        if (!from || !from.length) break;
        pts.push({ x, y });
        [x, y] = from.shift();
        if (`${x},${y}` === startKey) break;
      }
      // Keep only the corners.
      const corners = pts.filter((p, i) => {
        const a = pts[(i - 1 + pts.length) % pts.length];
        const b = pts[(i + 1) % pts.length];
        return !((a.x === p.x && p.x === b.x) || (a.y === p.y && p.y === b.y));
      });
      if (corners.length >= 4) loops.push(corners);
    }
  }
  return loops;
}

// The straight sides of a shaped tile's outline (fractions), one per side,
// each with the pieces whose edge lies along it. Pieces lined up in a
// straight row share one side, and so one handle.
export function shapeSides(F, id) {
  const keys = [id, ...armsOf(F, id)];
  const loops = outlineOf(keys.map((k) => F[k]), 1e-6);
  const edgeOf = (f, side) => (side === 'n' ? f.y : side === 's' ? f.y + f.h : side === 'w' ? f.x : f.x + f.w);
  const out = [];
  for (const pts of loops) {
    pts.forEach((p, i) => {
      const q = pts[(i + 1) % pts.length];
      const flat = Math.abs(p.y - q.y) < 1e-9;
      // Clockwise on screen: rightward is a top, downward a right side.
      const side = flat ? (q.x > p.x ? 'n' : 's') : q.y > p.y ? 'e' : 'w';
      const at = flat ? p.y : p.x;
      const a = flat ? Math.min(p.x, q.x) : Math.min(p.y, q.y);
      const b = flat ? Math.max(p.x, q.x) : Math.max(p.y, q.y);
      const pieces = [];
      for (const k of keys) {
        const f = F[k];
        if (Math.abs(edgeOf(f, side) - at) > 1e-4) continue;
        const lo = flat ? f.x : f.y;
        const hi = lo + (flat ? f.w : f.h);
        if (Math.min(hi, b) - Math.max(lo, a) > 1e-6) pieces.push([k, side]);
      }
      if (pieces.length) out.push({ side, at, a, b, pieces });
    });
  }
  return out;
}

// Drag just one stretch of a tile's side (the part of a side between other
// parts of the shape), leaving the rest of that side where it is.
// Outward, the stretch grows a new part. Inward, the stretch is split off the
// tile as its own part and pushed in. Returns the new places, or null when the
// shape cannot be split that way (the whole side moves instead).
export function moveStretch(start, piece, s, to, min) {
  const F = cloneFree(start);
  const id = ownerOf(piece);
  const m = start[piece];
  const side = s.side;
  const v = side === 'w' || side === 'e';
  const lo = v ? m.y : m.x;
  const hi = lo + (v ? m.h : m.w);
  const out = side === 'w' || side === 'n' ? s.at - to : to - s.at;
  if (out > 0) {
    if (out < min / 2) return F;
    const key = newArmKey(F, id);
    F[key] = v
      ? { x: s.at, y: s.a, w: 0, h: s.b - s.a, side }
      : { x: s.a, y: s.at, w: s.b - s.a, h: 0, side };
    if (piece !== id) F[key].parent = piece;
    moveEdge(F, cloneFree(F), key, side, to, min);
    return F;
  }
  if (piece !== id) return null; // pulling part of an arm in: the whole side moves
  const atStart = Math.abs(s.a - lo) < 1e-6;
  const atEnd = Math.abs(s.b - hi) < 1e-6;
  if (atStart === atEnd) return null; // a stretch in the middle, or the whole side
  // The rest of the tile stays the main part; the stretch hangs off it.
  const r0 = atStart ? s.b : lo;
  const r1 = atStart ? hi : s.a;
  const main = v ? { ...m, y: r0, h: r1 - r0 } : { ...m, x: r0, w: r1 - r0 };
  const stripSide = v ? (atStart ? 'n' : 's') : atStart ? 'w' : 'e';
  const strip = v
    ? { x: m.x, y: s.a, w: m.w, h: s.b - s.a, side: stripSide }
    : { x: s.a, y: m.y, w: s.b - s.a, h: m.h, side: stripSide };
  // Every other part must still sit on the new main part.
  for (const k of armsOf(start, id)) {
    if (parentOf(start, k) !== id) continue;
    const f = start[k];
    const inner = armEdges(f).inner;
    const edge = f.side === 'n' ? main.y : f.side === 's' ? main.y + main.h : f.side === 'w' ? main.x : main.x + main.w;
    const a = f.side === 'n' || f.side === 's' ? f.x : f.y;
    const b = a + (f.side === 'n' || f.side === 's' ? f.w : f.h);
    const mlo = f.side === 'n' || f.side === 's' ? main.x : main.y;
    const mhi = mlo + (f.side === 'n' || f.side === 's' ? main.w : main.h);
    if (Math.abs(inner - edge) > 1e-6 || Math.min(b, mhi) - Math.max(a, mlo) < 1e-3) return null;
  }
  F[id] = main;
  const key = newArmKey(F, id);
  F[key] = strip;
  moveEdge(F, cloneFree(F), key, side, to, min);
  return F;
}

// The handles along a tile's outline: one per straight side, or, where a side
// faces different things (a tile here, empty space there), one per stretch,
// so each stretch can be dragged on its own. Very short stretches join the
// longer one next to them.
export function sideStretches(F, id, min) {
  const own = new Set([id, ...armsOf(F, id)]);
  const out = [];
  for (const s of shapeSides(F, id)) {
    const flat = s.side === 'n' || s.side === 's';
    const marks = [];
    if (s.at > 1e-4 && s.at < 1 - 1e-4) {
      for (const k in F) {
        if (own.has(k)) continue;
        const f = F[k];
        const end = s.side === 'n' ? f.y + f.h : s.side === 's' ? f.y : s.side === 'w' ? f.x + f.w : f.x;
        if (Math.abs(end - s.at) > 1e-4) continue;
        const lo = flat ? f.x : f.y;
        const hi = lo + (flat ? f.w : f.h);
        const a = Math.max(lo, s.a);
        const b = Math.min(hi, s.b);
        if (b - a > 1e-6) marks.push([a, b, ownerOf(k)]);
      }
    }
    marks.sort((p, q) => p[0] - q[0]);
    let segs = [];
    let cur = s.a;
    for (const [a, b, who] of marks) {
      if (a - cur > 1e-6) segs.push([cur, a, null]);
      if (b > cur) segs.push([Math.max(a, cur), b, who]);
      cur = Math.max(cur, b);
    }
    if (s.b - cur > 1e-6) segs.push([cur, s.b, null]);
    const join = () => {
      const merged = [];
      for (const g of segs) {
        const last = merged[merged.length - 1];
        if (last && last[2] === g[2]) last[1] = g[1];
        else merged.push([...g]);
      }
      segs = merged;
    };
    join();
    for (let guard = 0; guard < 50 && segs.length > 1; guard++) {
      const i = segs.findIndex((g) => g[1] - g[0] < min);
      if (i < 0) break;
      const left = segs[i - 1];
      const right = segs[i + 1];
      const into = !right || (left && left[1] - left[0] >= right[1] - right[0]) ? left : right;
      if (into === left) left[1] = segs[i][1];
      else right[0] = segs[i][0];
      segs.splice(i, 1);
      join();
    }
    for (const [a, b, faces] of segs) {
      const pieces = s.pieces.filter(([k]) => {
        const f = F[k];
        const lo = flat ? f.x : f.y;
        const hi = lo + (flat ? f.w : f.h);
        return Math.min(hi, b) - Math.max(lo, a) > 1e-6;
      });
      if (pieces.length) out.push({ side: s.side, at: s.at, a, b, pieces, faces });
    }
  }
  return out;
}
