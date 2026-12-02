// Twenty layouts, each a fixed set of three to eight cells, after the bento
// grids people share (Pinterest, "bento grid"): one big hero, a title cell,
// sometimes a number, and a few pictures. Pictures fill the cells; anyone who
// wants more cells adds them by hand.
//
// Each cell is [x, y, w, h, role] on a small grid, drawn for a portrait post.
// Roles: 'hero' (the biggest picture), 'media', 'title', 'number'.

import { SIZES, rng } from './layout.js';

const T = (id, name, cols, rows, cells) => ({ id, name, cols, rows, cells });

export const TEMPLATES = [
  T('t-side', 'Side by side', 2, 2, [[0, 0, 1, 2, 'hero'], [1, 0, 1, 1, 'media'], [1, 1, 1, 1, 'title']]),
  T('t-spot', 'Spotlight', 2, 3, [[0, 0, 2, 2, 'hero'], [0, 2, 1, 1, 'media'], [1, 2, 1, 1, 'title']]),
  T('t-classic', 'Classic', 4, 4, [[0, 0, 2, 4, 'hero'], [2, 0, 2, 2, 'media'], [2, 2, 1, 2, 'media'], [3, 2, 1, 2, 'title']]),
  T('t-quad', 'Quad', 2, 2, [[0, 0, 1, 1, 'hero'], [1, 0, 1, 1, 'media'], [0, 1, 1, 1, 'title'], [1, 1, 1, 1, 'media']]),
  T('t-banner', 'Banner', 2, 3, [[0, 0, 2, 1, 'hero'], [0, 1, 1, 2, 'media'], [1, 1, 1, 1, 'media'], [1, 2, 1, 1, 'title']]),
  T('t-tower', 'Tower', 3, 4, [[0, 0, 2, 4, 'hero'], [2, 0, 1, 2, 'media'], [2, 2, 1, 1, 'number'], [2, 3, 1, 1, 'title']]),
  T('t-split', 'Split', 2, 4, [[0, 0, 1, 3, 'hero'], [1, 0, 1, 2, 'media'], [1, 2, 1, 1, 'number'], [0, 3, 2, 1, 'title']]),
  T('t-stack', 'Stack', 2, 5, [[0, 0, 2, 2, 'hero'], [0, 2, 1, 2, 'media'], [1, 2, 1, 1, 'media'], [1, 3, 1, 1, 'number'], [0, 4, 2, 1, 'title']]),
  T('t-feature', 'Feature', 4, 5, [[0, 0, 4, 3, 'hero'], [0, 3, 2, 2, 'media'], [2, 3, 2, 1, 'title'], [2, 4, 1, 1, 'number'], [3, 4, 1, 1, 'media']]),
  T('t-frame', 'Frame', 3, 4, [[0, 0, 2, 1, 'title'], [2, 0, 1, 1, 'media'], [0, 1, 1, 2, 'media'], [1, 1, 2, 3, 'hero'], [0, 3, 1, 1, 'number']]),
  T('t-centre', 'Centre', 3, 3, [[0, 0, 1, 2, 'media'], [1, 0, 1, 3, 'hero'], [2, 0, 1, 1, 'media'], [2, 1, 1, 2, 'number'], [0, 2, 1, 1, 'title']]),
  T('t-ribbon', 'Ribbon', 3, 4, [[0, 0, 3, 2, 'hero'], [0, 2, 1, 1, 'media'], [1, 2, 1, 1, 'media'], [2, 2, 1, 1, 'media'], [0, 3, 3, 1, 'title']]),
  T('t-columns', 'Columns', 3, 4, [[0, 0, 1, 2, 'media'], [1, 0, 1, 3, 'hero'], [2, 0, 1, 1, 'number'], [2, 1, 1, 2, 'media'], [0, 2, 1, 2, 'media'], [1, 3, 2, 1, 'title']]),
  T('t-magazine', 'Magazine', 4, 5, [[0, 0, 4, 1, 'title'], [0, 1, 2, 3, 'hero'], [2, 1, 2, 2, 'media'], [2, 3, 1, 1, 'media'], [3, 3, 1, 1, 'number'], [0, 4, 4, 1, 'media']]),
  T('t-mosaic', 'Mosaic', 3, 4, [[0, 0, 2, 1, 'title'], [2, 0, 1, 1, 'media'], [0, 1, 1, 1, 'media'], [1, 1, 2, 2, 'hero'], [0, 2, 1, 1, 'number'], [0, 3, 1, 1, 'media'], [1, 3, 2, 1, 'media']]),
  T('t-gallery', 'Gallery', 3, 4, [[0, 0, 2, 2, 'hero'], [2, 0, 1, 1, 'media'], [2, 1, 1, 1, 'media'], [0, 2, 1, 2, 'media'], [1, 2, 2, 1, 'title'], [1, 3, 1, 1, 'number'], [2, 3, 1, 1, 'media']]),
  T('t-spread', 'Spread', 4, 5, [[0, 0, 2, 3, 'hero'], [2, 0, 2, 1, 'media'], [2, 1, 1, 1, 'media'], [3, 1, 1, 1, 'number'], [2, 2, 2, 1, 'media'], [0, 3, 1, 2, 'title'], [1, 3, 3, 2, 'media']]),
  T('t-poster', 'Poster', 4, 6, [[0, 0, 2, 2, 'media'], [2, 0, 2, 1, 'title'], [2, 1, 1, 1, 'media'], [3, 1, 1, 1, 'media'], [0, 2, 4, 2, 'hero'], [0, 4, 1, 2, 'number'], [1, 4, 2, 2, 'media'], [3, 4, 1, 2, 'media']]),
  T('t-eight', 'Eight', 4, 4, [[0, 0, 2, 2, 'hero'], [2, 0, 1, 1, 'media'], [3, 0, 1, 1, 'media'], [2, 1, 2, 1, 'title'], [0, 2, 1, 2, 'media'], [1, 2, 1, 1, 'number'], [1, 3, 1, 1, 'media'], [2, 2, 2, 2, 'media']]),
  T('t-steps', 'Steps', 4, 4, [[0, 0, 1, 1, 'media'], [1, 0, 3, 1, 'title'], [0, 1, 2, 1, 'media'], [2, 1, 2, 2, 'hero'], [0, 2, 1, 2, 'media'], [1, 2, 1, 1, 'number'], [1, 3, 1, 1, 'media'], [2, 3, 2, 1, 'media']]),
];

export const isTemplate = (id) => TEMPLATES.some((t) => t.id === id);
export const templateOf = (id) => TEMPLATES.find((t) => t.id === id);

// A template's cells as fractions of the post. Wide posts turn it on its side,
// so its hero stays the biggest cell and nothing gets thin.
export function templateCells(tpl, size, flipX = false, flipY = false) {
  const S = SIZES[size];
  const wide = S.w / S.h > 1.2;
  return tpl.cells.map(([x, y, w, h, role]) => {
    let f = { x: x / tpl.cols, y: y / tpl.rows, w: w / tpl.cols, h: h / tpl.rows };
    if (wide) f = { x: f.y, y: f.x, w: f.h, h: f.w };
    if (flipX) f.x = 1 - f.x - f.w;
    if (flipY) f.y = 1 - f.y - f.h;
    return { ...f, role };
  });
}

// Fit the tiles into a template's cells. Text tiles take title cells, number
// tiles take number cells, and pictures take the rest, the hero first, each
// to the cell whose shape suits it best. Cells left over get a new empty tile
// of their kind (make(role)); tiles left over leave the grid (their pictures
// stay in Your work). Shuffle (seed) changes which picture goes where, and
// may mirror the layout.
export function fitTemplate(tpl, size, tiles, order, aspectOf, make, seed = 1) {
  const rand = rng(seed);
  const shuffled = seed > 1;
  const cells = templateCells(tpl, size, shuffled && rand() < 0.5, shuffled && rand() < 0.2);
  const S = SIZES[size];
  const cellAspect = (c) => (c.w * S.w) / (c.h * S.h);
  const pool = {
    title: order.filter((id) => tiles[id].kind === 'text'),
    number: order.filter((id) => tiles[id].kind === 'number'),
    media: order.filter((id) => tiles[id].kind === 'media'),
  };
  if (shuffled) {
    for (let i = pool.media.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [pool.media[i], pool.media[j]] = [pool.media[j], pool.media[i]];
    }
  }
  const place = {};
  const out = [];
  const take = (list, cell) => {
    if (!list.length) return null;
    // Shuffled: in turn. Otherwise: the picture whose shape suits the cell best.
    let best = 0;
    if (!shuffled) {
      const want = Math.log(cellAspect(cell));
      let bestD = Infinity;
      list.forEach((id, i) => {
        const d = Math.abs(Math.log(aspectOf(id)) - want);
        if (d < bestD - 1e-9) (bestD = d), (best = i);
      });
    }
    return list.splice(best, 1)[0];
  };
  // Biggest cells choose first, so the hero gets the best picture.
  const byArea = cells.map((c, i) => i).sort((a, b) => cells[b].w * cells[b].h - cells[a].w * cells[a].h);
  const chosen = new Array(cells.length).fill(null);
  for (const i of byArea) {
    const c = cells[i];
    const list = c.role === 'title' ? pool.title : c.role === 'number' ? pool.number : pool.media;
    chosen[i] = take(list, c);
  }
  // Text or number tiles with no cell of their own can sit in an empty picture cell.
  for (const i of byArea) {
    if (chosen[i] || (cells[i].role !== 'media' && cells[i].role !== 'hero')) continue;
    chosen[i] = pool.title.shift() || pool.number.shift() || null;
  }
  cells.forEach((c, i) => {
    const id = chosen[i] || make(c.role);
    place[id] = { x: c.x, y: c.y, w: c.w, h: c.h };
    out.push(id);
  });
  return { free: place, order: out.sort((a, b) => place[a].y - place[b].y || place[a].x - place[b].x) };
}
