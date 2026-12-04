import * as THREE from '../vendor/three.module.js';

// Procedural surfaces for the Bastion objective and supply props: painted steel
// (plate seams, rivets, edge wear, rust runs), hazard chevrons for plinths and a
// stencil plate. One small canvas each, painted once per view at map load. All
// maps are near-white so the material colour still sets the paint colour.
const SIZE = 128;

/** World metres covered by one texture repeat on box faces. */
const TILE_M = 1.1;

function canvasTexture(width, height, paint) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  paint(canvas.getContext('2d'));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

/** Deterministic 0..1 noise: every client paints the same wear. */
function noise(seed) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

function paintedSteel(ctx) {
  const rnd = noise(7);
  ctx.fillStyle = '#d9d9d6'; ctx.fillRect(0, 0, SIZE, SIZE);
  // Mottled paint.
  for (let i = 0; i < 900; i++) {
    const v = rnd() < 0.5 ? '0,0,0' : '255,255,255';
    ctx.fillStyle = `rgba(${v},${0.04 + rnd() * 0.07})`;
    ctx.fillRect(rnd() * SIZE, rnd() * SIZE, 1 + rnd() * 4, 1 + rnd() * 4);
  }
  // Plate seam with a lit lip, and corner rivets.
  ctx.strokeStyle = 'rgba(20,22,24,0.7)'; ctx.lineWidth = 3; ctx.strokeRect(1.5, 1.5, SIZE - 3, SIZE - 3);
  ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 1.5; ctx.strokeRect(4, 4, SIZE - 8, SIZE - 8);
  for (const x of [11, SIZE / 2, SIZE - 11]) for (const y of [11, SIZE - 11]) {
    ctx.fillStyle = 'rgba(30,32,34,0.75)'; ctx.beginPath(); ctx.arc(x + 1, y + 1, 3.4, 0, 7); ctx.fill();
    ctx.fillStyle = '#f4f4f0'; ctx.beginPath(); ctx.arc(x, y, 2.2, 0, 7); ctx.fill();
  }
  // Scratches and rust running down from the lower rivets.
  ctx.lineWidth = 1;
  for (let i = 0; i < 26; i++) {
    const x = rnd() * SIZE, y = rnd() * SIZE;
    ctx.strokeStyle = `rgba(255,255,255,${0.25 + rnd() * 0.35})`;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 3 + rnd() * 16, y + (rnd() - 0.5) * 6); ctx.stroke();
  }
  for (let i = 0; i < 9; i++) {
    const x = rnd() * SIZE, y = rnd() * SIZE * 0.55 + SIZE * 0.2, length = 14 + rnd() * 34;
    const width = 1.5 + rnd() * 3;
    // Fades out in steps as the run dries.
    for (let part = 0; part < 4; part++) {
      ctx.fillStyle = `rgba(122,66,30,${0.55 - part * 0.13})`;
      ctx.fillRect(x, y + part * length / 4, width * (1 - part * 0.18), length / 4);
    }
  }
}

function hazard(ctx) {
  const rnd = noise(11);
  ctx.fillStyle = '#e0a82a'; ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.fillStyle = '#20211f';
  for (let x = -SIZE; x < SIZE * 2; x += SIZE / 2) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + SIZE / 4, 0); ctx.lineTo(x + SIZE / 4 - SIZE, SIZE); ctx.lineTo(x - SIZE, SIZE); ctx.fill();
  }
  for (let i = 0; i < 500; i++) {
    ctx.fillStyle = `rgba(90,86,76,${rnd() * 0.5})`; ctx.fillRect(rnd() * SIZE, rnd() * SIZE, 1 + rnd() * 3, 1 + rnd() * 2);
  }
}

function stencil(ctx) {
  ctx.fillStyle = '#59633f'; ctx.fillRect(0, 0, 256, 96);
  ctx.strokeStyle = '#e9e4c8'; ctx.lineWidth = 4; ctx.strokeRect(7, 7, 242, 82);
  ctx.fillStyle = '#e9e4c8'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = 'bold 40px monospace'; ctx.fillText('AMMO / MED', 128, 38, 220);
  ctx.font = 'bold 20px monospace'; ctx.fillText('FIELD SUPPLY', 128, 70, 220);
  // Worn paint breaks up the lettering.
  const rnd = noise(23);
  ctx.fillStyle = '#59633f';
  for (let i = 0; i < 240; i++) ctx.fillRect(rnd() * 256, rnd() * 96, 1 + rnd() * 3, 1 + rnd() * 2);
}

export function bastionSurfaces() {
  return { steel: canvasTexture(SIZE, SIZE, paintedSteel), hazard: canvasTexture(SIZE, SIZE, hazard),
    stencil: canvasTexture(256, 96, stencil) };
}

/** A box whose faces repeat the surface in metres instead of stretching it once. */
export function tiledBox(w, h, d) {
  const geometry = new THREE.BoxGeometry(w, h, d), uv = geometry.attributes.uv;
  // BoxGeometry face order: +x, -x, +y, -y, +z, -z; four vertices each.
  const faces = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  faces.forEach(([u, v], face) => {
    for (let i = face * 4; i < face * 4 + 4; i++) {
      uv.setXY(i, uv.getX(i) * Math.max(1, Math.round(u / TILE_M)), uv.getY(i) * Math.max(0.25, v / TILE_M));
    }
  });
  return geometry;
}

/** Static detail merged into one draw call per material. */
export function mergeParts(parts) {
  const merged = new THREE.BufferGeometry();
  const flat = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2]]) {
    const data = new Float32Array(flat.reduce((n, g) => n + g.attributes[name].count * size, 0));
    let at = 0;
    for (const g of flat) { data.set(g.attributes[name].array, at); at += g.attributes[name].array.length; }
    merged.setAttribute(name, new THREE.BufferAttribute(data, size));
  }
  for (const [i, g] of flat.entries()) { g.dispose(); if (g !== parts[i]) parts[i].dispose(); }
  return merged;
}
