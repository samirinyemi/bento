// Reading dropped files, and drawing the sample set in the browser.

const MAX_EDGE = 3200;
// Longer clips are fine: each tile plays only the part you trim it to.
const MAX_VIDEO_SECONDS = 600;

function loadImageFromBlob(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('unreadable'));
    };
    img.src = url;
  });
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

function videoMeta(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.muted = true;
    v.playsInline = true;
    let finished = false;
    const done = (ok) => {
      if (finished) return;
      finished = true;
      const meta = { w: v.videoWidth, h: v.videoHeight, dur: Number.isFinite(v.duration) ? v.duration : 0 };
      URL.revokeObjectURL(url);
      ok ? resolve(meta) : reject(new Error('unreadable'));
    };
    v.onloadedmetadata = () => {
      if (Number.isFinite(v.duration)) return done(v.videoWidth > 0);
      // Some recordings (WebM made in a browser, some screen recorders) do not
      // store their length. Jumping far past the end makes the browser find it.
      v.ondurationchange = () => {
        if (Number.isFinite(v.duration)) {
          v.ondurationchange = null;
          done(v.videoWidth > 0);
        }
      };
      v.currentTime = 1e7;
    };
    v.onerror = () => done(false);
    setTimeout(() => done(v.videoWidth > 0), 8000);
    v.src = url;
  });
}

// Returns { type, blob, w, h, dur, name } or throws with a plain message.
export async function readFile(file) {
  const name = file.name || 'piece';
  if (file.type.startsWith('video/') || /\.(mp4|mov|webm|m4v)$/i.test(name)) {
    let meta;
    try {
      meta = await videoMeta(file);
    } catch {
      throw new Error(`${name} could not be played in this browser. Try an MP4.`);
    }
    if (meta.dur > MAX_VIDEO_SECONDS) throw new Error(`${name} is longer than 10 minutes. Use a shorter clip.`);
    return { type: 'video', blob: file, w: meta.w, h: meta.h, dur: meta.dur, name };
  }
  if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|avif|heic)$/i.test(name)) {
    let loaded;
    try {
      loaded = await loadImageFromBlob(file);
    } catch {
      throw new Error(`${name} could not be opened. Try a JPG or PNG.`);
    }
    const { img, url } = loaded;
    let w = img.naturalWidth;
    let h = img.naturalHeight;
    let blob = file;
    if (Math.max(w, h) > MAX_EDGE || !/^image\/(png|jpeg|webp|gif)$/.test(file.type)) {
      const s = Math.min(1, MAX_EDGE / Math.max(w, h));
      const c = document.createElement('canvas');
      c.width = Math.round(w * s);
      c.height = Math.round(h * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      const type = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
      blob = (await canvasToBlob(c, type, 0.92)) || file;
      w = c.width;
      h = c.height;
    }
    URL.revokeObjectURL(url);
    return { type: 'image', blob, w, h, dur: 0, name };
  }
  throw new Error(`${name} is not a picture or a video.`);
}

// --- Sample set --------------------------------------------------------------

const INK = '#121826';
const CREAM = '#F4F1EA';

function font(weight, size) {
  return `${weight} ${size}px Onest, ui-sans-serif, system-ui, sans-serif`;
}

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

const SAMPLES = [
  {
    name: 'Poster, Form and feeling',
    w: 1200,
    h: 1500,
    draw(ctx, w, h) {
      ctx.fillStyle = '#FF6B8B';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.arc(w * 0.62, h * 0.36, w * 0.42, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#F2C230';
      ctx.beginPath();
      ctx.arc(w * 0.3, h * 0.5, w * 0.16, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = CREAM;
      ctx.font = font(800, 150);
      ctx.fillText('Form', 80, h - 260);
      ctx.fillText('and feeling', 80, h - 110);
      ctx.font = font(500, 34);
      ctx.fillText('Studio season 04', 84, 110);
    },
  },
  {
    name: 'App, Plan screen',
    w: 900,
    h: 1600,
    draw(ctx, w, h) {
      ctx.fillStyle = '#7FA7C9';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = CREAM;
      rr(ctx, 90, 120, w - 180, h - 240, 64);
      ctx.fill();
      ctx.fillStyle = INK;
      ctx.font = font(700, 58);
      ctx.fillText('Today', 150, 260);
      ctx.font = font(400, 28);
      ctx.fillStyle = '#5B667A';
      ctx.fillText('Three things, done well', 150, 310);
      const rows = ['#FF6B8B', '#9CB59A', '#F2C230'];
      rows.forEach((c, i) => {
        const y = 380 + i * 230;
        ctx.fillStyle = '#FFFFFF';
        rr(ctx, 150, y, w - 300, 190, 36);
        ctx.fill();
        ctx.fillStyle = c;
        rr(ctx, 180, y + 30, 130, 130, 28);
        ctx.fill();
        ctx.fillStyle = INK;
        rr(ctx, 340, y + 55, 250, 26, 13);
        ctx.fill();
        ctx.fillStyle = '#C9D2DF';
        rr(ctx, 340, y + 105, 170, 22, 11);
        ctx.fill();
      });
      ctx.fillStyle = INK;
      rr(ctx, 150, h - 290, w - 300, 96, 48);
      ctx.fill();
      ctx.fillStyle = CREAM;
      ctx.font = font(600, 32);
      ctx.textAlign = 'center';
      ctx.fillText('Start the day', w / 2, h - 230);
      ctx.textAlign = 'left';
    },
  },
  {
    name: 'Dashboard, Q3 overview',
    w: 1600,
    h: 900,
    draw(ctx, w, h) {
      ctx.fillStyle = INK;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = CREAM;
      ctx.font = font(700, 60);
      ctx.fillText('Q3 overview', 90, 140);
      ctx.font = font(400, 28);
      ctx.fillStyle = '#8F9AB0';
      ctx.fillText('Weekly sign-ups', 92, 190);
      const vals = [0.35, 0.5, 0.42, 0.66, 0.58, 0.8, 0.72, 0.92, 0.86, 0.98];
      const cols = ['#7FA7C9', '#9CB59A', '#FF6B8B'];
      vals.forEach((v, i) => {
        const bw = 92;
        const x = 92 + i * 140;
        const bh = v * 520;
        ctx.fillStyle = cols[i % 3];
        rr(ctx, x, h - 90 - bh, bw, bh, 18);
        ctx.fill();
      });
    },
  },
  {
    name: 'Logo, Three rings',
    w: 1200,
    h: 1200,
    draw(ctx, w, h) {
      ctx.fillStyle = '#F2C230';
      ctx.fillRect(0, 0, w, h);
      ctx.lineWidth = 60;
      ctx.strokeStyle = INK;
      [
        [0.4, 0.42],
        [0.6, 0.42],
        [0.5, 0.6],
      ].forEach(([x, y]) => {
        ctx.beginPath();
        ctx.arc(w * x, h * y, w * 0.2, 0, Math.PI * 2);
        ctx.stroke();
      });
      ctx.fillStyle = INK;
      ctx.font = font(700, 64);
      ctx.textAlign = 'center';
      ctx.fillText('Commons', w / 2, h - 110);
      ctx.textAlign = 'left';
    },
  },
  {
    name: 'Type specimen',
    w: 1000,
    h: 1500,
    draw(ctx, w, h) {
      ctx.fillStyle = CREAM;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = INK;
      ctx.font = font(800, 520);
      ctx.fillText('Aa', 60, 640);
      ctx.font = font(500, 40);
      ctx.fillText('Onest, a type study', 70, 800);
      ctx.fillStyle = '#5B667A';
      ctx.font = font(400, 30);
      ['ABCDEFGHIJKLMNOPQR', 'abcdefghijklmnopqr', '0123456789 &?!'].forEach((t, i) => ctx.fillText(t, 70, 900 + i * 60));
      ctx.fillStyle = '#FF6B8B';
      ctx.fillRect(70, h - 200, w - 140, 14);
    },
  },
  {
    name: 'Palette, Spring',
    w: 1500,
    h: 1000,
    draw(ctx, w, h) {
      ctx.fillStyle = '#9CB59A';
      ctx.fillRect(0, 0, w, h);
      const sw = ['#121826', '#F4F1EA', '#FF6B8B', '#F2C230', '#7FA7C9'];
      sw.forEach((c, i) => {
        ctx.fillStyle = c;
        rr(ctx, 110 + i * 262, 200, 230, 520, 40);
        ctx.fill();
      });
      ctx.fillStyle = INK;
      ctx.font = font(700, 54);
      ctx.fillText('Spring palette', 110, 840);
    },
  },
];

export async function makeSamples(count) {
  try {
    await document.fonts.load(font(800, 40));
  } catch {}
  const out = [];
  for (const s of SAMPLES.slice(0, count)) {
    const c = document.createElement('canvas');
    c.width = s.w;
    c.height = s.h;
    const ctx = c.getContext('2d');
    s.draw(ctx, s.w, s.h);
    const blob = await canvasToBlob(c, 'image/jpeg', 0.9);
    out.push({ type: 'image', blob, w: s.w, h: s.h, dur: 0, name: s.name });
  }
  return out;
}
