// How tiles animate in. One set of rules for the preview on the canvas and
// for the exported video, so the video matches what you saw.

export const PRESETS = [
  ['none', 'None'],
  ['fade', 'Fade'],
  ['rise', 'Rise'],
  ['pop', 'Pop'],
  ['slide', 'Slide in'],
  ['wipe', 'Wipe'],
  ['count', 'Count up'],
];

export const ORDERS = [
  ['reading', 'In order'],
  ['centre', 'From centre'],
  ['together', 'Together'],
];

// Milliseconds each tile takes, the wait before the next one starts, and the
// longest the whole cascade may spread over (many tiles start closer together).
export const SPEEDS = {
  calm: { dur: 950, gap: 150, spread: 1800, label: 'Calm' },
  normal: { dur: 680, gap: 95, spread: 1200, label: 'Normal' },
  snappy: { dur: 440, gap: 55, spread: 700, label: 'Snappy' },
};

// How long the finished grid holds in a video with no video tiles.
export const HOLD = 2500;

export const defaultMotion = () => ({ preset: 'none', order: 'reading', speed: 'normal', loop: false });

const clamp01 = (n) => Math.max(0, Math.min(1, n));
const easeOut = (p) => 1 - Math.pow(1 - p, 3);
const backOut = (p) => {
  const s = 1.6;
  const q = p - 1;
  return 1 + q * q * ((s + 1) * q + s);
};

// Each tile's preset, when it starts, and from which way it slides.
// `rects` are tile boxes in post pixels; W and H are the post's size.
export function motionPlan(design, rects, W, H) {
  const m = { ...defaultMotion(), ...(design.motion || {}) };
  const sp = SPEEDS[m.speed] || SPEEDS.normal;
  const presetOf = (id) => {
    const own = design.tiles[id] && design.tiles[id].motion;
    return own || m.preset;
  };
  const ids = design.order.filter((id) => rects[id] && presetOf(id) !== 'none');
  const centre = (r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
  if (m.order === 'centre') {
    const d = (id) => {
      const c = centre(rects[id]);
      return Math.hypot(c.x - W / 2, c.y - H / 2);
    };
    ids.sort((a, b) => d(a) - d(b));
  } else {
    // Reading order: top to bottom, then left to right.
    ids.sort((a, b) => Math.round(rects[a].y) - Math.round(rects[b].y) || rects[a].x - rects[b].x);
  }
  const gap = ids.length > 1 ? Math.min(sp.gap, sp.spread / (ids.length - 1)) : 0;
  const tiles = {};
  let total = 0;
  ids.forEach((id, i) => {
    const r = rects[id];
    const delay = m.order === 'together' ? 0 : i * gap;
    // Slide in from the nearest edge of the post, starting just outside it.
    const edges = [
      { x: -1, y: 0, d: r.x, size: r.w },
      { x: 1, y: 0, d: W - (r.x + r.w), size: r.w },
      { x: 0, y: -1, d: r.y, size: r.h },
      { x: 0, y: 1, d: H - (r.y + r.h), size: r.h },
    ].sort((a, b) => a.d - b.d)[0];
    tiles[id] = {
      preset: presetOf(id),
      delay,
      dur: sp.dur,
      slide: { x: edges.x * (edges.d + edges.size), y: edges.y * (edges.d + edges.size) },
    };
    total = Math.max(total, delay + sp.dur);
  });
  return { tiles, total, loop: !!m.loop, on: ids.length > 0 };
}

// Where the animation is at `time` ms into a video `length` ms long (looping
// videos play the animation backwards at the end, so they loop cleanly).
export function playhead(plan, time, length = Infinity) {
  if (plan.loop && Number.isFinite(length) && time > length - plan.total) return Math.max(0, length - time);
  return time;
}

// A tile's look at `time` ms: null once it has fully arrived.
export function motionAt(step, time, kind) {
  if (!step) return null;
  const p = clamp01((time - step.delay) / step.dur);
  if (p >= 1) return null;
  const e = easeOut(p);
  switch (step.preset) {
    case 'fade':
      return { alpha: e };
    case 'rise':
      return { alpha: e, dy: (1 - e) * 36 };
    case 'pop':
      return { alpha: clamp01(p * 2.5), scale: 0.8 + 0.2 * backOut(p) };
    case 'slide':
      return { alpha: 1, dx: step.slide.x * (1 - e), dy: step.slide.y * (1 - e) };
    case 'wipe':
      return { alpha: 1, reveal: e };
    case 'count':
      return kind === 'number' ? { alpha: clamp01(p * 3), count: e } : { alpha: e };
    default:
      return null;
  }
}

// "12", "5K", "$1,200", "98.6%": the number counts up, the rest stays put.
export function countText(text, e) {
  const s = String(text);
  const m = s.match(/\d[\d,]*(\.\d+)?/);
  if (!m) return s;
  const raw = m[0];
  const value = parseFloat(raw.replace(/,/g, ''));
  const decimals = m[1] ? m[1].length - 1 : 0;
  let out = (value * e).toFixed(decimals);
  if (raw.includes(',')) {
    const [whole, frac] = out.split('.');
    out = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (frac ? `.${frac}` : '');
  }
  return s.slice(0, m.index) + out + s.slice(m.index + raw.length);
}
