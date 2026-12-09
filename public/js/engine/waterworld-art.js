import * as THREE from '../vendor/three.module.js';

/**
 * Canvas art for WATERWORLD: the print atlas (vending front, kiosk menu,
 * lifeguard sign, depth markers, hanging banners), the wall murals and the
 * tiling caustic light. Everything is drawn once at load; nothing is random.
 * Returns null without a canvas (Node tests), and the callers skip the part.
 */
const canvasOf = (width, height) => {
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    return canvas;
  }
  return typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(width, height) : null;
};

function textureOf(canvas, { repeat = false, anisotropy = 4, srgb = true } = {}) {
  const texture = new THREE.CanvasTexture(canvas);
  if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  if (repeat) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

const hash = (a, b) => {
  const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

const FONT = '"Trebuchet MS", "Avenir Next", Verdana, sans-serif';

function label(ctx, text, x, y, size, fill, { stroke = null, maxWidth = 1e4, align = 'center' } = {}) {
  ctx.font = `bold ${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  if (stroke) {
    ctx.lineJoin = 'round';
    ctx.strokeStyle = stroke;
    ctx.lineWidth = size * 0.2;
    ctx.strokeText(text, x, y, maxWidth);
  }
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y, maxWidth);
}

function wave(ctx, width, base, amplitude, length, phase, bottom, fill) {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(0, bottom);
  for (let x = 0; x <= width + 4; x += 4) ctx.lineTo(x, base + Math.sin(x / length * Math.PI * 2 + phase) * amplitude);
  ctx.lineTo(width, bottom);
  ctx.closePath();
  ctx.fill();
}

function palm(ctx, x, ground, height, lean) {
  const topX = x + lean, topY = ground - height;
  ctx.strokeStyle = '#7a5433';
  ctx.lineWidth = height * 0.07;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x, ground);
  ctx.quadraticCurveTo(x + lean * 0.2, ground - height * 0.55, topX, topY);
  ctx.stroke();
  for (let f = 0; f < 7; f++) {
    const angle = -Math.PI * 1.15 + f / 6 * Math.PI * 1.3;
    const reach = height * 0.52;
    const tx = topX + Math.cos(angle) * reach, ty = topY + Math.sin(angle) * reach * 0.55 + reach * 0.22;
    ctx.fillStyle = f % 2 ? '#2f8f47' : '#48ab4c';
    ctx.beginPath();
    ctx.moveTo(topX, topY);
    ctx.quadraticCurveTo((topX + tx) / 2, topY - reach * 0.38, tx, ty);
    ctx.quadraticCurveTo((topX + tx) / 2, topY - reach * 0.06, topX, topY);
    ctx.fill();
  }
}

/** One 1024 x 512 sheet for every printed face; `rect(name)` gives its UVs. */
export function createPrintAtlas() {
  const W = 1024, H = 512;
  const canvas = canvasOf(W, H);
  const ctx = canvas?.getContext('2d');
  if (!ctx) return null;
  const regions = {};
  const region = (name, x, y, w, h, paint) => {
    regions[name] = [x / W, 1 - (y + h) / H, (x + w) / W, 1 - y / H];
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.translate(x, y);
    paint(w, h);
    ctx.restore();
  };

  region('vending', 0, 0, 128, 256, (w, h) => {
    ctx.fillStyle = '#c32f3b'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#f7f9f8'; ctx.fillRect(0, 8, w, 52);
    label(ctx, 'SPLASH', w / 2, 24, 26, '#c32f3b');
    label(ctx, 'COLA', w / 2, 47, 22, '#1d5f92');
    ctx.fillStyle = '#122636'; ctx.fillRect(10, 70, 82, 138);
    for (let row = 0; row < 4; row++) {
      ctx.fillStyle = '#8fa6b4'; ctx.fillRect(12, 100 + row * 34, 78, 3);
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = ['#e5483c', '#f2b824', '#31b3d2', '#4cbf66'][(row + i) % 4];
        ctx.fillRect(17 + i * 19, 77 + row * 34, 11, 23);
        ctx.fillRect(20 + i * 19, 72 + row * 34, 5, 6);
      }
    }
    ctx.fillStyle = '#e7ecee'; ctx.fillRect(99, 74, 20, 92);
    ctx.fillStyle = '#2a343c';
    for (let i = 0; i < 10; i++) ctx.fillRect(102 + (i % 2) * 8, 80 + Math.floor(i / 2) * 11, 6, 7);
    ctx.fillRect(105, 144, 8, 14);
    ctx.fillStyle = '#122636'; ctx.fillRect(14, 218, 74, 24);
    wave(ctx, w, 248, 3, 40, 0, h, '#f7f9f8');
  });

  region('menu', 128, 0, 384, 96, (w, h) => {
    ctx.fillStyle = '#17405a'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#f7f1e4'; ctx.fillRect(6, 6, w - 12, 3); ctx.fillRect(6, h - 9, w - 12, 3);
    label(ctx, 'ICE CREAM · HOT DOGS · JUICE', w / 2, 34, 22, '#ffe7a8', { maxWidth: w - 24 });
    for (let i = 0; i < 6; i++) {
      const x = 52 + i * 56;
      ctx.fillStyle = '#d99a52';
      ctx.beginPath(); ctx.moveTo(x - 10, 62); ctx.lineTo(x + 10, 62); ctx.lineTo(x, 84); ctx.fill();
      ctx.fillStyle = ['#ff8fa3', '#fff1c9', '#8fe0c2'][i % 3];
      ctx.beginPath(); ctx.arc(x, 59, 11, 0, Math.PI * 2); ctx.fill();
    }
  });

  region('guard', 512, 0, 96, 96, (w, h) => {
    ctx.fillStyle = '#fbfbf8'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#e5483c'; ctx.fillRect(36, 8, 24, 60); ctx.fillRect(18, 26, 60, 24);
    label(ctx, 'LIFEGUARD', w / 2, 82, 16, '#17405a', { maxWidth: w - 4 });
  });

  // Painted depth markers, one per whole metre of water.
  for (let depth = 1; depth <= 8; depth++) {
    region(`depth${depth}`, 128 + (depth - 1) * 100, 104, 96, 44, (w, h) => {
      ctx.fillStyle = '#f2f6f4'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = depth >= 3 ? '#c32f3b' : '#17608c';
      ctx.fillRect(0, 0, w, 5); ctx.fillRect(0, h - 5, w, 5);
      label(ctx, `${depth} m`, w / 2, h / 2 + 1, 28, depth >= 3 ? '#c32f3b' : '#17608c');
    });
  }

  const banners = [
    ['WAVE POOL', '‹ SWIM HERE', '#1673b0'], ['FLUMES', 'TOWER ▲', '#e0503f'],
    ['LAGOON', 'FAMILY SPLASH ›', '#148f83'], ['POOL CAFE', 'CHANGING ROOMS ›', '#d98a14'],
    ['RECEPTION', 'TICKETS · TOWELS · SWIM HIRE', '#17608c'],
  ];
  banners.forEach(([title, sub, colour], i) => {
    region(`banner${i}`, (i % 2) * 512, 156 + Math.floor(i / 2) * 118, 512, 114, (w, h) => {
      ctx.fillStyle = colour; ctx.fillRect(0, 0, w, h);
      wave(ctx, w, h - 20, 6, 96, i, h, 'rgba(255,255,255,0.28)');
      wave(ctx, w, h - 10, 5, 80, i + 2, h, 'rgba(255,255,255,0.85)');
      label(ctx, title, w / 2, 40, 52, '#ffffff', { maxWidth: w - 40 });
      label(ctx, sub, w / 2, 80, 24, '#fff3c4', { maxWidth: w - 40 });
    });
  });

  const texture = textureOf(canvas);
  return { texture, rect: (name) => regions[name], dispose: () => texture.dispose() };
}

function paintPanorama(ctx, w, h) {
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#3f9bd8'); sky.addColorStop(0.62, '#bfe6f2'); sky.addColorStop(1, '#d8f1ee');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#ffd45a';
  ctx.beginPath(); ctx.arc(w * 0.13, h * 0.3, h * 0.17, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  for (let i = 0; i < 11; i++) {
    const x = hash(i, 1) * w, y = h * (0.12 + hash(i, 2) * 0.22), r = h * (0.05 + hash(i, 3) * 0.05);
    for (let k = -2; k <= 2; k++) { ctx.beginPath(); ctx.arc(x + k * r * 0.9, y + Math.abs(k) * r * 0.2, r * (1.1 - Math.abs(k) * 0.2), 0, Math.PI * 2); ctx.fill(); }
  }
  for (let i = 0; i < 7; i++) {
    const x = (i + 0.2 + hash(i, 4) * 0.6) / 7 * w, radius = h * (0.55 + hash(i, 5) * 0.7);
    ctx.fillStyle = i % 2 ? '#2f8a63' : '#3d9b6a';
    ctx.beginPath(); ctx.ellipse(x, h * 0.72, radius, h * (0.14 + hash(i, 6) * 0.16), 0, Math.PI, 0); ctx.fill();
  }
  wave(ctx, w, h * 0.7, h * 0.025, w / 22, 0, h, '#2fb2cc');
  for (let i = 0; i < 12; i++) {
    const x = (i + 0.5) / 12 * w + (hash(i, 7) - 0.5) * h;
    if (Math.abs(x - w / 2) < w * 0.2) continue;
    palm(ctx, x, h * 0.8, h * (0.4 + hash(i, 8) * 0.22), (hash(i, 9) - 0.5) * h * 0.4);
  }
  wave(ctx, w, h * 0.8, h * 0.04, w / 17, 2, h, '#168fb8');
  wave(ctx, w, h * 0.9, h * 0.035, w / 26, 4, h, '#0f6f9c');
  label(ctx, 'LEITH WATERWORLD', w / 2, h * 0.44, h * 0.36, '#ffffff', { stroke: '#0f5c8c', maxWidth: w * 0.42 });
}

function paintStripes(ctx, w, h, { title, background, bands, ink }) {
  ctx.fillStyle = background; ctx.fillRect(0, 0, w, h);
  bands.forEach(([level, amplitude, colour], i) => wave(ctx, w, h * level, h * amplitude, w / (5 + i * 2), i * 1.7, h, colour));
  for (let i = 0; i < 70; i++) {
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(hash(i, 11) * w, h * (0.45 + hash(i, 12) * 0.5), 2 + hash(i, 13) * 6, 0, Math.PI * 2); ctx.stroke();
  }
  label(ctx, title, w / 2, h * 0.24, h * 0.24, ink, { stroke: '#ffffff', maxWidth: w * 0.6 });
}

function paintFish(ctx, x, y, size, colour, dir) {
  ctx.fillStyle = colour;
  ctx.beginPath(); ctx.ellipse(x, y, size, size * 0.55, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.moveTo(x - dir * size * 0.8, y); ctx.lineTo(x - dir * size * 1.6, y - size * 0.55); ctx.lineTo(x - dir * size * 1.6, y + size * 0.55); ctx.fill();
  ctx.fillStyle = '#17304a';
  ctx.beginPath(); ctx.arc(x + dir * size * 0.5, y - size * 0.1, size * 0.1, 0, Math.PI * 2); ctx.fill();
}

const MURALS = Object.freeze({
  panorama: paintPanorama,
  lagoon(ctx, w, h) {
    paintStripes(ctx, w, h, { title: 'THE LAGOON', background: '#cdeef0', ink: '#10708f',
      bands: [[0.46, 0.05, '#8fd9dd'], [0.6, 0.06, '#45bccf'], [0.74, 0.05, '#1f98bd'], [0.88, 0.04, '#13719c']] });
    for (let i = 0; i < 16; i++) paintFish(ctx, (i + 0.5) / 16 * w, h * (0.56 + hash(i, 14) * 0.34), h * (0.03 + hash(i, 15) * 0.025), ['#ffb02e', '#ff6f59', '#ffe066'][i % 3], i % 2 ? 1 : -1);
    for (const x of [0.07, 0.93]) palm(ctx, w * x, h, h * 0.72, h * (x < 0.5 ? 0.12 : -0.12));
  },
  flumeBay(ctx, w, h) {
    paintStripes(ctx, w, h, { title: 'FLUME BAY', background: '#ffe2ae', ink: '#d5482f',
      bands: [[0.44, 0.04, '#ffbe72'], [0.58, 0.05, '#ff9364'], [0.72, 0.05, '#2fb2cc'], [0.87, 0.04, '#14779f']] });
    for (let i = 0; i < 5; i++) palm(ctx, (i + 0.5) / 5 * w + (i === 2 ? w * 0.09 : 0), h * 0.82, h * (0.36 + hash(i, 16) * 0.16), (hash(i, 17) - 0.5) * h * 0.3);
  },
  welcome(ctx, w, h) {
    paintStripes(ctx, w, h, { title: 'SPLASH IN!', background: '#d9f3f1', ink: '#0f6f9c',
      bands: [[0.62, 0.05, '#62cbd4'], [0.76, 0.05, '#259fc0'], [0.9, 0.04, '#13719c']] });
    const x = w / 2, y = h * 0.52, r = h * 0.15;
    ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#17405a'; ctx.lineWidth = r * 0.14;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x, y - r * 0.72); ctx.lineTo(x, y); ctx.lineTo(x + r * 0.5, y + r * 0.2); ctx.stroke();
    for (const side of [-1, 1]) palm(ctx, x + side * w * 0.39, h, h * 0.66, -side * h * 0.1);
  },
});

/** A wall painting at `pixels` per metre. */
export function createMural(name, widthM, heightM, pixels = 15) {
  const width = Math.min(2048, Math.round(widthM * pixels)), height = Math.round(heightM * width / widthM);
  const canvas = canvasOf(width, height);
  const ctx = canvas?.getContext('2d');
  if (!ctx) return null;
  MURALS[name](ctx, width, height);
  ctx.strokeStyle = '#f7fbfa';
  ctx.lineWidth = height * 0.045;
  ctx.strokeRect(0, 0, width, height);
  return textureOf(canvas);
}

/** Seamless caustic web: bright where two wrapped Voronoi cells meet. */
export function createCausticTexture(size = 128, cells = 5) {
  const canvas = canvasOf(size, size);
  const ctx = canvas?.getContext('2d');
  if (!ctx) return null;
  const image = ctx.createImageData(size, size);
  const step = size / cells;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const cx = Math.floor(x / step), cy = Math.floor(y / step);
      let first = 1e9, second = 1e9;
      for (let j = cy - 1; j <= cy + 1; j++) {
        for (let i = cx - 1; i <= cx + 1; i++) {
          const wi = (i + cells) % cells, wj = (j + cells) % cells;
          const d = Math.hypot(x - (i + hash(wi, wj)) * step, y - (j + hash(wj + 31, wi + 7)) * step);
          if (d < first) { second = first; first = d; } else if (d < second) second = d;
        }
      }
      const edge = Math.max(0, 1 - (second - first) / (step * 0.34));
      const value = Math.round(255 * edge * edge * edge);
      image.data.set([value, value, value, 255], (y * size + x) * 4);
    }
  }
  ctx.putImageData(image, 0, 0);
  return textureOf(canvas, { repeat: true, srgb: false });
}
