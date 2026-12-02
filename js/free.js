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
