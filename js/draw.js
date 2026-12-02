// One set of drawing rules for the screen and the downloads, so the picture
// you download matches what you see.

import { SIZES } from './layout.js';
import { armsOf, outlineOf } from './free.js';
import { motionPlan, motionAt, playhead, countText, HOLD } from './motion.js';

export const FONT_STACK = 'Onest, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
export const fontStr = (weight, size) => `${weight} ${size}px ${FONT_STACK}`;

// --- Colour ------------------------------------------------------------------

export function hexToRgb(hex) {
  const h = (hex || '#000').replace('#', '');
  const v = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.padEnd(6, '0');
  return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)];
}

export function isLight(hex) {
  const [r, g, b] = hexToRgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.36;
}

export const textColorFor = (hex) => (isLight(hex) ? '#0B1019' : '#F5F3EF');

// --- Geometry ----------------------------------------------------------------

export function geometry(design, place, rows) {
  const { w: W, h: H } = SIZES[design.size];
  const g = design.gap;
  const pad = g;
  const cols = design.cols;
  const cw = (W - 2 * pad - (cols - 1) * g) / cols;
  const rh = (H - 2 * pad - (rows - 1) * g) / rows;
  const rects = {};
  for (const id in place) {
    const p = place[id];
    rects[id] = {
      x: pad + p.x * (cw + g),
      y: pad + p.y * (rh + g),
      w: p.w * cw + (p.w - 1) * g,
      h: p.h * rh + (p.h - 1) * g,
    };
  }
  return { W, H, pad, cw, rh, gap: g, rects };
}

// Hand-shaped layouts: each tile's place is a fraction of the content area,
// tiles touching edge to edge; half the gap is taken from each side here.
// For a layout that came from the grid, this gives exactly the same boxes.
export function freeGeometry(design) {
  const { w: W, h: H } = SIZES[design.size];
  const g = design.gap;
  const AW = W - g;
  const AH = H - g;
  const rects = {};
  for (const id in design.free) {
    const f = design.free[id];
    rects[id] = {
      x: g / 2 + f.x * AW + g / 2,
      y: g / 2 + f.y * AH + g / 2,
      w: Math.max(1, f.w * AW - g),
      h: Math.max(1, f.h * AH - g),
    };
  }
  return { W, H, pad: g, gap: g, AW, AH, rects, free: true };
}

export const radiusFor = (design, r) => Math.max(0, Math.min(design.radius, r.w / 2, r.h / 2));

// A tile with arms (an L shape, say): its pieces in pixels, joined with no gap
// between them, the box around them, and the outline to cut it to.
export function tileShape(design, geo, id) {
  if (!design.free || !geo.rects[id]) return null;
  const arms = armsOf(design.free, id).filter((k) => design.free[k]);
  if (!arms.length) return null;
  const g = design.gap;
  const { AW, AH } = geo;
  // The pieces touch edge to edge on the lines between tiles, so their union
  // has no seams. Pull that one outline in by half the gap, as every tile is.
  const lines = [id, ...arms].map((k) => {
    const f = design.free[k];
    return { x: g / 2 + f.x * AW, y: g / 2 + f.y * AH, w: f.w * AW, h: f.h * AH };
  });
  const loops = outlineOf(lines).map((pts) => insetLoop(pts, g / 2)).filter((pts) => pts.length >= 4);
  if (!loops.length) return null;
  const all = loops.flat();
  const x0 = Math.min(...all.map((p) => p.x));
  const y0 = Math.min(...all.map((p) => p.y));
  const x1 = Math.max(...all.map((p) => p.x));
  const y1 = Math.max(...all.map((p) => p.y));
  const box = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  return { box, main: geo.rects[id], loops, radius: Math.max(0, design.radius), gap: g };
}

// Move every edge of a clockwise outline inward by d (square corners only).
function insetLoop(pts, d) {
  const n = pts.length;
  const unit = (a, b) => {
    const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: (b.x - a.x) / l, y: (b.y - a.y) / l };
  };
  return pts.map((v, i) => {
    const e1 = unit(pts[(i - 1 + n) % n], v);
    const e2 = unit(v, pts[(i + 1) % n]);
    // Inside is on the right of each edge, going clockwise on screen.
    return { x: v.x + (-e1.y - e2.y) * d, y: v.y + (e1.x + e2.x) * d };
  });
}

// Each corner's radius. An outer corner takes the Corners setting, like every
// tile. An inner corner wraps around a neighbour's outer corner across the
// gap, so it takes that radius plus the gap: both curves then share a centre
// and the gap stays even all the way round (at very small radii it eases in,
// so a near-square grid stays near-square). Where an edge is too short for
// both of its corners, they share it in proportion.
function cornerRadii(pts, R, g) {
  const n = pts.length;
  const want = pts.map((v, i) => {
    const a = pts[(i - 1 + n) % n];
    const b = pts[(i + 1) % n];
    const turn = (v.x - a.x) * (b.y - v.y) - (v.y - a.y) * (b.x - v.x);
    return turn > 0 ? R : R + Math.min(R, g);
  });
  const fit = pts.map(() => 1);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const len = Math.hypot(pts[j].x - pts[i].x, pts[j].y - pts[i].y);
    const sum = want[i] + want[j];
    if (sum > len && sum > 0) {
      const f = len / sum;
      fit[i] = Math.min(fit[i], f);
      fit[j] = Math.min(fit[j], f);
    }
  }
  return want.map((w, i) => w * fit[i]);
}

export function traceShape(ctx, shape, scale) {
  ctx.beginPath();
  for (const pts of shape.loops) {
    const P = pts.map((p) => ({ x: p.x * scale, y: p.y * scale }));
    const rs = cornerRadii(P, shape.radius * scale, shape.gap * scale);
    const last = P[P.length - 1];
    ctx.moveTo((last.x + P[0].x) / 2, (last.y + P[0].y) / 2);
    P.forEach((v, i) => {
      const n = P[(i + 1) % P.length];
      ctx.arcTo(v.x, v.y, n.x, n.y, rs[i]);
    });
    ctx.closePath();
  }
}

// The same outline as an SVG path, in pixels from (ox, oy), times k.
export function shapePath(shape, ox, oy, k) {
  let d = '';
  const f = (n) => Math.round(n * 100) / 100;
  for (const pts of shape.loops) {
    const P = pts.map((p) => ({ x: (p.x - ox) * k, y: (p.y - oy) * k }));
    const rs = cornerRadii(P, shape.radius * k, shape.gap * k);
    P.forEach((v, i) => {
      const a = P[(i - 1 + P.length) % P.length];
      const b = P[(i + 1) % P.length];
      const r = rs[i];
      const la = Math.hypot(a.x - v.x, a.y - v.y) || 1;
      const lb = Math.hypot(b.x - v.x, b.y - v.y) || 1;
      const p1 = { x: v.x + ((a.x - v.x) / la) * r, y: v.y + ((a.y - v.y) / la) * r };
      const p2 = { x: v.x + ((b.x - v.x) / lb) * r, y: v.y + ((b.y - v.y) / lb) * r };
      const turn = (v.x - a.x) * (b.y - v.y) - (v.y - a.y) * (b.x - v.x);
      d += `${i ? 'L' : 'M'}${f(p1.x)} ${f(p1.y)}A${f(r)} ${f(r)} 0 0 ${turn > 0 ? 1 : 0} ${f(p2.x)} ${f(p2.y)}`;
    });
    d += 'Z';
  }
  return d;
}

// --- Text --------------------------------------------------------------------

const measureCtx = document.createElement('canvas').getContext('2d');

function wrap(text, size, weight, maxW) {
  measureCtx.font = fontStr(weight, size);
  const lines = [];
  for (const para of String(text).split('\n')) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) {
      lines.push('');
      continue;
    }
    let line = words[0];
    for (let i = 1; i < words.length; i++) {
      const next = `${line} ${words[i]}`;
      if (measureCtx.measureText(next).width <= maxW) line = next;
      else {
        lines.push(line);
        line = words[i];
      }
    }
    lines.push(line);
  }
  let widest = 0;
  for (const l of lines) widest = Math.max(widest, measureCtx.measureText(l).width);
  return { lines, widest };
}

function fit(text, weight, maxW, maxH, maxSize, minSize, lh) {
  let lo = minSize;
  let hi = Math.max(minSize, maxSize);
  let best = { size: minSize, ...wrap(text, minSize, weight, maxW) };
  for (let i = 0; i < 16; i++) {
    const mid = (lo + hi) / 2;
    const r = wrap(text, mid, weight, maxW);
    if (r.widest <= maxW && r.lines.length * mid * lh <= maxH) {
      best = { size: mid, ...r };
      lo = mid;
    } else hi = mid;
  }
  return best;
}

// Lines for a text or number tile, in post pixels, relative to the tile.
export function textLines(tile, w, h) {
  const pad = Math.max(14, Math.min(w, h) * 0.09);
  const innerW = Math.max(10, w - pad * 2);
  const innerH = Math.max(10, h - pad * 2);
  const out = [];
  if (tile.kind === 'text') {
    const lh = 1.04;
    const f = fit(tile.text || ' ', 700, innerW, innerH, Math.min(h * 0.42, w * 0.34, 280), 6, lh);
    const total = f.lines.length * f.size * lh;
    let y = h - pad - total;
    for (const line of f.lines) {
      out.push({ text: line, x: pad, y, size: f.size, weight: 700, lh });
      y += f.size * lh;
    }
  } else if (tile.kind === 'number') {
    const n = fit(String(tile.num ?? ''), 800, innerW, innerH * 0.66, Math.min(h * 0.62, 420), 6, 1);
    const hasLabel = Boolean((tile.label || '').trim());
    const l = hasLabel ? fit(tile.label, 500, innerW, innerH * 0.3, Math.max(10, n.size * 0.3), 6, 1.15) : null;
    const space = hasLabel ? n.size * 0.1 : 0;
    const total = n.size + space + (l ? l.lines.length * l.size * 1.15 : 0);
    let y = h - pad - total;
    out.push({ text: n.lines.join(' '), x: pad, y, size: n.size, weight: 800, lh: 1 });
    y += n.size + space;
    if (l) {
      for (const line of l.lines) {
        out.push({ text: line, x: pad, y, size: l.size, weight: 500, lh: 1.15, soft: true });
        y += l.size * 1.15;
      }
    }
  }
  return out;
}

// --- Grain -------------------------------------------------------------------

let grainCanvas = null;
let grainUrl = null;
export const GRAIN_PX = 2;

export function grain() {
  if (!grainCanvas) {
    grainCanvas = document.createElement('canvas');
    grainCanvas.width = grainCanvas.height = 256;
    const ctx = grainCanvas.getContext('2d');
    const img = ctx.createImageData(256, 256);
    let s = 1234567;
    for (let i = 0; i < img.data.length; i += 4) {
      s = (s * 1103515245 + 12345) & 0x7fffffff;
      const v = s / 0x7fffffff;
      const on = v > 0.5 ? 255 : 0;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = on;
      img.data[i + 3] = Math.round(Math.abs(v - 0.5) * 2 * 255);
    }
    ctx.putImageData(img, 0, 0);
    grainUrl = grainCanvas.toDataURL('image/png');
  }
  return { canvas: grainCanvas, url: grainUrl };
}

export function cssBackground(bg) {
  if (bg.type === 'gradient') return `linear-gradient(${bg.angle}deg, ${bg.c1}, ${bg.c2})`;
  return bg.c1;
}

// --- Canvas drawing ----------------------------------------------------------

function roundRect(ctx, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawBackground(ctx, bg, W, H, scale) {
  if (bg.type === 'gradient') {
    const a = (bg.angle * Math.PI) / 180;
    const len = Math.abs(W * Math.sin(a)) + Math.abs(H * Math.cos(a));
    const dx = (Math.sin(a) * len) / 2;
    const dy = (-Math.cos(a) * len) / 2;
    const grad = ctx.createLinearGradient(W / 2 - dx, H / 2 - dy, W / 2 + dx, H / 2 + dy);
    grad.addColorStop(0, bg.c1);
    grad.addColorStop(1, bg.c2);
    ctx.fillStyle = grad;
  } else ctx.fillStyle = bg.c1;
  ctx.fillRect(0, 0, W, H);
  if (bg.type === 'grain' && bg.grain > 0) {
    const pat = ctx.createPattern(grain().canvas, 'repeat');
    if (pat.setTransform) pat.setTransform(new DOMMatrix().scale(scale * GRAIN_PX));
    ctx.save();
    ctx.globalAlpha = bg.grain / 100;
    ctx.fillStyle = pat;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }
}

// Where a picture sits inside its tile. Fill covers the tile and crops; Fit
// shows the whole picture. fx and fy (0 to 1) choose which part shows, the
// same way CSS object-position does. Used by the screen and the downloads.
export function mediaBox(sw, sh, w, h, t) {
  if (!sw || !sh) return null;
  const base = t.fit === 'fit' ? Math.min(w / sw, h / sh) : Math.max(w / sw, h / sh);
  const s = base * (t.zoom || 1);
  const dw = sw * s;
  const dh = sh * s;
  if (t.clip === false) {
    // Unclipped: the picture can sit anywhere, even past the tile's edges.
    return { x: (w - dw) / 2 + (t.dx || 0) * w, y: (h - dh) / 2 + (t.dy || 0) * h, w: dw, h: dh };
  }
  const fx = t.fx ?? 0.5;
  const fy = t.fy ?? 0.5;
  return { x: (w - dw) * fx, y: (h - dh) * fy, w: dw, h: dh };
}

// sources: Map mediaId -> HTMLImageElement | HTMLVideoElement
// `time` (ms) draws the grid partway through its animation; leave it out for
// the finished grid. `length` is the whole video's length, for looping.
export function drawDesign(ctx, design, place, rows, scale, sources, time = null, length = Infinity) {
  const geo = design.free ? freeGeometry(design) : geometry(design, place, rows);
  const W = geo.W * scale;
  const H = geo.H * scale;
  drawBackground(ctx, design.bg, W, H, scale);
  const plan = time === null ? null : motionPlan(design, geo.rects, geo.W, geo.H);
  const at = plan ? playhead(plan, time, length) : 0;
  const spill = [];
  for (const id of design.order) {
    const t = design.tiles[id];
    const main = geo.rects[id];
    if (!t || !main) continue;
    const st = plan ? motionAt(plan.tiles[id], at, t.kind) : null;
    if (st && st.alpha <= 0) continue;
    const shape = tileShape(design, geo, id);
    // A shaped tile's picture fills the box around all its pieces.
    const r0 = shape && t.kind === 'media' ? shape.box : main;
    const r = { x: r0.x * scale, y: r0.y * scale, w: r0.w * scale, h: r0.h * scale };
    const box = shape ? shape.box : main;
    const alpha = st ? st.alpha : 1;
    ctx.save();
    if (st) applyMotion(ctx, st, box, scale);
    ctx.globalAlpha = alpha;
    if (shape) traceShape(ctx, shape, scale);
    else roundRect(ctx, r.x, r.y, r.w, r.h, radiusFor(design, r0) * scale);
    ctx.clip();
    if (t.kind === 'media') {
      // A tile's own copy of a video (its own trim), else the shared one.
      const src = t.media ? sources.get(`tile:${id}`) || sources.get(t.media) : null;
      ctx.fillStyle = t.empty || '#2A344A';
      ctx.fillRect(r.x, r.y, r.w, r.h);
      if (src) {
        const sw = src.videoWidth || src.naturalWidth;
        const sh = src.videoHeight || src.naturalHeight;
        const b = mediaBox(sw, sh, r.w, r.h, t);
        if (b && t.clip === false) spill.push({ src, x: r.x + b.x, y: r.y + b.y, w: b.w, h: b.h, st, box });
        else if (b) ctx.drawImage(src, r.x + b.x, r.y + b.y, b.w, b.h);
      }
    } else {
      ctx.fillStyle = t.color;
      if (shape) ctx.fillRect(shape.box.x * scale, shape.box.y * scale, shape.box.w * scale, shape.box.h * scale);
      else ctx.fillRect(r.x, r.y, r.w, r.h);
      const ink = textColorFor(t.color);
      ctx.textBaseline = 'middle';
      const lines = textLines(t, r0.w, r0.h);
      // Count up: the number changes, its size and place do not.
      if (st && st.count !== undefined && t.kind === 'number' && lines[0]) lines[0] = { ...lines[0], text: countText(lines[0].text, st.count) };
      for (const line of lines) {
        ctx.font = fontStr(line.weight, line.size * scale);
        ctx.fillStyle = ink;
        ctx.globalAlpha = alpha * (line.soft ? 0.78 : 1);
        ctx.fillText(line.text, r.x + line.x * scale, r.y + (line.y + (line.size * line.lh) / 2) * scale);
      }
    }
    ctx.restore();
  }
  // Unclipped pictures go on top of every tile, uncut.
  for (const p of spill) {
    ctx.save();
    if (p.st) {
      applyMotion(ctx, { ...p.st, reveal: undefined }, p.box, scale);
      ctx.globalAlpha = p.st.alpha;
    }
    ctx.drawImage(p.src, p.x, p.y, p.w, p.h);
    ctx.restore();
  }
}

// Move, grow and reveal one tile as its animation says.
function applyMotion(ctx, st, box, scale) {
  ctx.translate((st.dx || 0) * scale, (st.dy || 0) * scale);
  if (st.scale !== undefined) {
    const cx = (box.x + box.w / 2) * scale;
    const cy = (box.y + box.h / 2) * scale;
    ctx.translate(cx, cy);
    ctx.scale(st.scale, st.scale);
    ctx.translate(-cx, -cy);
  }
  if (st.reveal !== undefined) {
    ctx.beginPath();
    ctx.rect(box.x * scale, box.y * scale, box.w * scale * st.reveal, box.h * scale);
    ctx.clip();
  }
}

// --- Saving files ------------------------------------------------------------

export function wantsShareSheet(file) {
  return (
    window.matchMedia('(pointer: coarse)').matches &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [file] })
  );
}

export async function shareOrDownload(blob, name) {
  const file = new File([blob], name, { type: blob.type });
  if (wantsShareSheet(file)) {
    try {
      await navigator.share({ files: [file] });
      return 'shared';
    } catch (e) {
      if (e && e.name === 'AbortError') return 'cancelled';
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return 'downloaded';
}

export async function fontsReady() {
  try {
    await Promise.race([
      Promise.all([document.fonts.load(fontStr(800, 40)), document.fonts.load(fontStr(700, 40)), document.fonts.load(fontStr(500, 40))]),
      new Promise((r) => setTimeout(r, 2500)),
    ]);
  } catch {}
}

export async function renderPNG(design, place, rows, sources, scale = 2) {
  await fontsReady();
  const { w, h } = SIZES[design.size];
  const canvas = document.createElement('canvas');
  canvas.width = w * scale;
  canvas.height = h * scale;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  drawDesign(ctx, design, place, rows, scale, sources);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}

export function videoMime(big = false) {
  if (typeof MediaRecorder === 'undefined') return null;
  const list = [
    ...(big ? ['video/mp4;codecs=avc1.640033', 'video/mp4;codecs=avc1.640032'] : []),
    'video/mp4;codecs=avc1.640028',
    'video/mp4;codecs=avc1.4d0028',
    'video/mp4;codecs=avc1.42E01F',
    'video/mp4',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  return list.find((t) => MediaRecorder.isTypeSupported(t)) || null;
}

// Plays every video from the start and records the design in real time.
// `length` (seconds) fixes the video's length; leave it out for automatic.
export async function renderVideo(design, place, rows, sources, makeVideo, onProgress, signal, scale = 1, length = null) {
  await fontsReady();
  const mime = videoMime(scale > 1);
  if (!mime) throw new Error('This browser cannot record video. Try Chrome or Safari.');
  const { w, h } = SIZES[design.size];
  const canvas = document.createElement('canvas');
  canvas.width = w * scale;
  canvas.height = h * scale;
  const ctx = canvas.getContext('2d');

  const geo = design.free ? freeGeometry(design) : geometry(design, place, rows);
  const plan = motionPlan(design, geo.rects, geo.W, geo.H);
  // Every video tile gets its own copy, so each can play its own trimmed part.
  const local = new Map(sources);
  const videos = [];
  const clips = [];
  for (const id of design.order) {
    const t = design.tiles[id];
    if (!t || t.kind !== 'media' || !t.media) continue;
    const src = sources.get(t.media);
    if (!src || src.tagName !== 'VIDEO') continue;
    const v = makeVideo(t.media);
    local.set(`tile:${id}`, v);
    videos.push(v);
    clips.push({ v, trim: t.trim || null });
  }
  if (!videos.length && !plan.on) throw new Error('Add a video to a tile, or choose an animation, first.');
  await Promise.all(
    videos.map(
      (v) =>
        new Promise((res) => {
          // Ready, and its length known (some recordings take a moment).
          const ready = () => v.readyState >= 2 && Number.isFinite(v.duration) && res();
          ready();
          v.addEventListener('loadeddata', ready);
          v.addEventListener('durationchange', ready);
          v.addEventListener('seeked', ready);
          v.addEventListener('error', res, { once: true });
          setTimeout(res, 6000);
        })
    )
  );
  // Long enough for the videos, and for the animation in (and out, if it
  // loops) with the finished grid held in between.
  const motionLen = plan.on ? (plan.total * (plan.loop ? 2 : 1) + HOLD) / 1000 : 0;
  for (const c of clips) {
    const dur = Number.isFinite(c.v.duration) ? c.v.duration : 30;
    c.a = c.trim ? Math.max(0, Math.min(c.trim.a, dur)) : 0;
    c.b = c.trim ? Math.max(c.a + 0.5, Math.min(c.trim.b, dur)) : Math.min(dur, 30);
  }
  const videoLen = clips.length ? Math.max(...clips.map((c) => c.b - c.a)) || 5 : 0;
  const duration = length ? Math.min(30, length) : Math.min(30, Math.max(videoLen, motionLen) || 5);
  for (const c of clips) {
    c.v.currentTime = c.a;
    c.v.loop = true;
  }
  await Promise.all(videos.map((v) => v.play().catch(() => {})));

  const stream = canvas.captureStream(30);
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: scale > 1 ? 45_000_000 : 14_000_000 });
  const chunks = [];
  let failed = false;
  rec.ondataavailable = (e) => e.data && e.data.size && chunks.push(e.data);
  rec.onerror = () => (failed = true);
  const stopped = new Promise((res) => (rec.onstop = res));

  const lengthMs = duration * 1000;
  drawDesign(ctx, design, place, rows, scale, local, 0, lengthMs);
  rec.start(250);
  const t0 = performance.now();
  let hiddenMidway = false;
  await new Promise((resolve) => {
    // Browsers stop drawing in a hidden tab, which would freeze the video.
    const onHide = () => {
      if (document.hidden) {
        hiddenMidway = true;
        resolve();
      }
    };
    document.addEventListener('visibilitychange', onHide, { once: true });
    const tick = () => {
      if (hiddenMidway) return;
      const t = (performance.now() - t0) / 1000;
      // Each clip loops its own trimmed part.
      for (const c of clips) if (c.v.currentTime >= c.b || c.v.currentTime < c.a - 0.25) c.v.currentTime = c.a;
      drawDesign(ctx, design, place, rows, scale, local, t * 1000, lengthMs);
      onProgress(Math.min(1, t / duration));
      if (signal.aborted || failed || t >= duration) {
        document.removeEventListener('visibilitychange', onHide);
        return resolve();
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  if (rec.state !== 'inactive') rec.stop();
  await stopped;
  for (const v of videos) {
    v.pause();
    v.removeAttribute('src');
    v.load();
    v.remove();
  }
  stream.getTracks().forEach((t) => t.stop());
  if (signal.aborted) return null;
  if (hiddenMidway) throw new Error('The video stopped because Bento was hidden. Keep this tab open while it records.');
  if (failed || !chunks.length) {
    throw new Error(scale > 1 ? 'This browser could not record 4K video. Choose Full HD and try again.' : 'The video could not be made.');
  }
  const type = mime.split(';')[0];
  return { blob: new Blob(chunks, { type }), ext: type === 'video/mp4' ? 'mp4' : 'webm' };
}
