import * as THREE from '../../vendor/three.module.js';

// Procedural photoreal surface maps for the SP-9 DANDELION (see dandelion.js).
// Five PBR triplets (colour / roughness / bump), 512x512 CanvasTextures drawn
// once with a seeded RNG so the gun looks identical in every capture. The set
// is a module singleton: created on first use, never disposed (15 textures
// total). Headless (no document) builds return null maps so node-side model
// construction stays usable, matching kit.makeReticleTexture's guard.
const SIZE = 512;
const EMPTY_SURFACE = Object.freeze({ map: null, roughnessMap: null, bumpMap: null });

/** Small deterministic PRNG; a distinct seed per surface keeps patterns independent. */
function mulberry32(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const grey = (v) => `rgb(${v},${v},${v})`;

function trio() {
  const mk = () => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIZE;
    return [canvas, canvas.getContext('2d')];
  };
  return [mk(), mk(), mk()];
}

function texture(canvas, srgb, name) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.name = name;
  // Singleton outlives every rig: disposeObjectTrees must never release it.
  tex.userData.pageOwned = true;
  return tex;
}

function surface(name, canvases) {
  return Object.freeze({
    map: texture(canvases[0][0], true, `${name}-map`),
    roughnessMap: texture(canvases[1][0], false, `${name}-roughness`),
    bumpMap: texture(canvases[2][0], false, `${name}-bump`),
  });
}

/** Fill a 1-2px speck wrapped in x so cylinder/sphere UV seams stay invisible. */
function dot(ctx, x, y, w, h) {
  ctx.fillRect(x, y, w, h);
  ctx.fillRect(x - SIZE, y, w, h);
  ctx.fillRect(x + SIZE, y, w, h);
}

function blotches(ctx, rng, count, palette, alpha, rMin, rMax) {
  for (let i = 0; i < count; i++) {
    const x = rng() * SIZE;
    const y = rng() * SIZE;
    const rx = rMin + rng() * (rMax - rMin);
    const ry = rx * (0.45 + rng() * 0.7);
    ctx.globalAlpha = alpha * (0.5 + rng() * 0.5);
    ctx.fillStyle = palette[(rng() * palette.length) | 0];
    for (const dx of [-SIZE, 0, SIZE]) {
      ctx.beginPath();
      ctx.ellipse(x + dx, y, rx, ry, rng() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

function grain(ctx, rng, count, palette, alpha) {
  for (let i = 0; i < count; i++) {
    ctx.globalAlpha = alpha * (0.4 + rng() * 0.6);
    ctx.fillStyle = palette[(rng() * palette.length) | 0];
    const s = rng() < 0.75 ? 1 : 2;
    dot(ctx, rng() * SIZE, rng() * SIZE, s, s);
  }
  ctx.globalAlpha = 1;
}

function stroke(ctx, x1, y1, x2, y2) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

// --- Teal-charcoal painted housing: blotchy value noise, fine grain, paint
// chips down to dark undercoat with bright metal specks, light scratches
// (smoother in roughness, scored in bump) and faint vertical grime streaks.
function paintSurface() {
  const t = trio();
  const [[, m], [, r], [, b]] = t;
  const rng = mulberry32(0x51A17);
  m.fillStyle = '#2f3b3a'; m.fillRect(0, 0, SIZE, SIZE);
  r.fillStyle = grey(150); r.fillRect(0, 0, SIZE, SIZE);
  b.fillStyle = grey(128); b.fillRect(0, 0, SIZE, SIZE);
  blotches(m, rng, 90, ['#26302e', '#3a4744', '#33413e', '#2a3634'], 0.16, 30, 110);
  blotches(m, rng, 380, ['#26302e', '#3d4b47', '#24302d'], 0.12, 4, 22);
  blotches(r, rng, 420, [grey(128), grey(150), grey(174)], 0.20, 5, 30);
  blotches(b, rng, 340, [grey(112), grey(144)], 0.18, 4, 20);
  grain(m, rng, 9000, ['#46554f', '#202825', '#55645e'], 0.16);
  grain(r, rng, 7000, [grey(122), grey(178)], 0.22);
  grain(b, rng, 7000, [grey(108), grey(148)], 0.20);
  // Vertical grime streaks running down the colour map only.
  for (let i = 0; i < 46; i++) {
    m.globalAlpha = 0.05 + rng() * 0.07;
    m.fillStyle = '#18201d';
    m.fillRect(rng() * SIZE, rng() * SIZE * 0.4, 1 + rng() * 2, 70 + rng() * 260);
  }
  m.globalAlpha = 1;
  // Scratches, paired across all three maps.
  for (let i = 0; i < 72; i++) {
    const x = rng() * SIZE, y = rng() * SIZE;
    const a = rng() * Math.PI * 2, len = 6 + rng() * 46;
    const x2 = x + Math.cos(a) * len, y2 = y + Math.sin(a) * len;
    m.strokeStyle = 'rgba(196,210,203,0.55)'; m.lineWidth = 1;
    for (const dx of [-SIZE, 0, SIZE]) stroke(m, x + dx, y, x2 + dx, y2);
    r.strokeStyle = 'rgba(84,84,84,0.7)'; r.lineWidth = 1;
    for (const dx of [-SIZE, 0, SIZE]) stroke(r, x + dx, y, x2 + dx, y2);
    b.strokeStyle = 'rgba(64,64,64,0.7)'; b.lineWidth = 1;
    for (const dx of [-SIZE, 0, SIZE]) stroke(b, x + dx, y, x2 + dx, y2);
  }
  // Paint chips: dark undercoat flecks with one bright metal speck each.
  for (let i = 0; i < 95; i++) {
    const x = rng() * SIZE, y = rng() * SIZE, w = 2 + rng() * 4, h = 1 + rng() * 3;
    m.fillStyle = '#141a18';
    dot(m, x, y, w, h);
    m.fillStyle = '#bcc8c2';
    dot(m, x + rng() * w, y + rng() * h, 1, 1);
    r.fillStyle = grey(96);
    dot(r, x, y, w, h);
    b.fillStyle = grey(58);
    dot(b, x, y, w, h);
  }
  return surface('dandelion-paint', t);
}

// --- Brushed barrel steel: dense horizontal 1px turning streaks paired in
// roughness and bump, short dash scratches, and a faint heat-tint gradient
// (straw -> blue -> violet) toward the muzzle end of the tube (canvas bottom
// is v=0, the muzzle end after the cylinder's rotateX).
function barrelSurface() {
  const t = trio();
  const [[, m], [, r], [, b]] = t;
  const rng = mulberry32(0x8A11E7);
  m.fillStyle = '#596066'; m.fillRect(0, 0, SIZE, SIZE);
  r.fillStyle = grey(108); r.fillRect(0, 0, SIZE, SIZE);
  b.fillStyle = grey(128); b.fillRect(0, 0, SIZE, SIZE);
  for (let y = 0; y < SIZE; y++) {
    const dark = rng() < 0.5;
    const a = 0.04 + rng() * 0.10;
    m.fillStyle = dark ? `rgba(20,24,28,${a})` : `rgba(208,218,226,${a})`;
    m.fillRect(0, y, SIZE, 1);
    const rv = dark ? 80 : 142;
    r.fillStyle = `rgba(${rv},${rv},${rv},${Math.min(1, a * 2.2)})`;
    r.fillRect(0, y, SIZE, 1);
    const bv = dark ? 116 : 140;
    b.fillStyle = `rgba(${bv},${bv},${bv},0.5)`;
    b.fillRect(0, y, SIZE, 1);
  }
  for (let i = 0; i < 1600; i++) {
    const x = rng() * SIZE, y = rng() * SIZE, len = 2 + rng() * 14;
    const light = rng() < 0.55;
    m.fillStyle = light ? 'rgba(215,224,232,0.20)' : 'rgba(24,28,32,0.20)';
    m.fillRect(x, y, len, 1);
    const rv = light ? 150 : 74;
    r.fillStyle = `rgba(${rv},${rv},${rv},0.45)`;
    r.fillRect(x, y, len, 1);
  }
  for (let i = 0; i < 38; i++) {
    const x = rng() * SIZE, y = rng() * SIZE;
    const a = (rng() - 0.5) * 0.5, len = 20 + rng() * 90;
    const x2 = x + Math.cos(a) * len, y2 = y + Math.sin(a) * len;
    m.strokeStyle = 'rgba(222,230,238,0.35)'; m.lineWidth = 1;
    stroke(m, x, y, x2, y2);
    r.strokeStyle = 'rgba(70,70,70,0.55)';
    stroke(r, x, y, x2, y2);
    b.strokeStyle = 'rgba(80,80,80,0.55)';
    stroke(b, x, y, x2, y2);
  }
  const heat = m.createLinearGradient(0, 350, 0, SIZE);
  heat.addColorStop(0, 'rgba(210,175,95,0)');
  heat.addColorStop(0.55, 'rgba(210,175,95,0.10)');
  heat.addColorStop(0.78, 'rgba(95,120,210,0.10)');
  heat.addColorStop(1, 'rgba(160,95,225,0.12)');
  m.fillStyle = heat;
  m.fillRect(0, 350, SIZE, SIZE - 350);
  const heatR = r.createLinearGradient(0, 350, 0, SIZE);
  heatR.addColorStop(0, 'rgba(155,155,155,0)');
  heatR.addColorStop(1, 'rgba(155,155,155,0.30)');
  r.fillStyle = heatR;
  r.fillRect(0, 350, SIZE, SIZE - 350);
  return surface('dandelion-barrel', t);
}

// --- Bone polymer: warm blotch, dense stipple, paired scuff arcs.
function polymerSurface() {
  const t = trio();
  const [[, m], [, r], [, b]] = t;
  const rng = mulberry32(0xB0BE5);
  m.fillStyle = '#d8cfb8'; m.fillRect(0, 0, SIZE, SIZE);
  r.fillStyle = grey(205); r.fillRect(0, 0, SIZE, SIZE);
  b.fillStyle = grey(128); b.fillRect(0, 0, SIZE, SIZE);
  blotches(m, rng, 240, ['#c9bb9c', '#e3dac3', '#d2c5a8'], 0.14, 8, 60);
  blotches(r, rng, 260, [grey(190), grey(220)], 0.16, 6, 40);
  blotches(b, rng, 220, [grey(116), grey(140)], 0.15, 5, 30);
  grain(m, rng, 8000, ['rgba(150,134,102,0.5)', 'rgba(246,240,220,0.5)', 'rgba(170,154,118,0.5)'], 0.22);
  grain(r, rng, 6000, [grey(184), grey(226)], 0.25);
  grain(b, rng, 6000, [grey(110), grey(146)], 0.22);
  for (let i = 0; i < 44; i++) {
    const x = rng() * SIZE, y = rng() * SIZE, rad = 10 + rng() * 70;
    const a0 = rng() * Math.PI * 2, a1 = a0 + 0.4 + rng() * 1.4;
    const arc = (ctx, style, width) => {
      ctx.strokeStyle = style; ctx.lineWidth = width;
      for (const dx of [-SIZE, 0, SIZE]) {
        ctx.beginPath();
        ctx.arc(x + dx, y, rad, a0, a1);
        ctx.stroke();
      }
    };
    arc(m, 'rgba(168,152,116,0.22)', 1);
    arc(r, 'rgba(172,172,172,0.5)', 1);
    arc(b, 'rgba(104,104,104,0.6)', 1);
  }
  return surface('dandelion-polymer', t);
}

// --- Rubber: dark base under a diamond knurl grid (spacing 16 tiles the
// canvas in both axes). Grooves are dark in bump and rougher; ridges catch a
// slight sheen wear in colour and sit smoother in roughness.
function rubberSurface() {
  const t = trio();
  const [[, m], [, r], [, b]] = t;
  const rng = mulberry32(0x9B8B1E);
  m.fillStyle = '#22252a'; m.fillRect(0, 0, SIZE, SIZE);
  r.fillStyle = grey(202); r.fillRect(0, 0, SIZE, SIZE);
  b.fillStyle = grey(128); b.fillRect(0, 0, SIZE, SIZE);
  const knurl = (ctx, groove, ridge) => {
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = groove;
    for (let i = -SIZE; i <= SIZE; i += 16) {
      stroke(ctx, i, 0, i + SIZE, SIZE);
      stroke(ctx, i, 0, i - SIZE, SIZE);
    }
    ctx.lineWidth = 1;
    ctx.strokeStyle = ridge;
    for (let i = -SIZE + 3; i <= SIZE; i += 16) {
      stroke(ctx, i, 0, i + SIZE, SIZE);
      stroke(ctx, i, 0, i - SIZE, SIZE);
    }
  };
  knurl(m, '#14171b', 'rgba(126,138,154,0.20)');
  knurl(r, grey(232), 'rgba(176,176,176,0.8)');
  knurl(b, grey(52), grey(168));
  grain(m, rng, 2200, ['rgba(150,160,175,0.14)', 'rgba(8,10,12,0.3)'], 0.5);
  grain(r, rng, 1600, [grey(184), grey(226)], 0.3);
  blotches(b, rng, 120, [grey(114), grey(142)], 0.14, 4, 18);
  return surface('dandelion-rubber', t);
}

// --- Seed pod shell: deep violet-black, pale violet seed speckles (raised in
// bump, rougher than the gloss base), fine glossy streaks.
function podSurface() {
  const t = trio();
  const [[, m], [, r], [, b]] = t;
  const rng = mulberry32(0x5EED07);
  m.fillStyle = '#17101f'; m.fillRect(0, 0, SIZE, SIZE);
  r.fillStyle = grey(70); r.fillRect(0, 0, SIZE, SIZE);
  b.fillStyle = grey(128); b.fillRect(0, 0, SIZE, SIZE);
  blotches(m, rng, 320, ['#201331', '#120a1a', '#2a1a40'], 0.20, 6, 44);
  blotches(r, rng, 300, [grey(56), grey(88)], 0.22, 6, 36);
  blotches(b, rng, 260, [grey(116), grey(140)], 0.16, 5, 28);
  grain(m, rng, 5000, ['rgba(120,90,200,0.20)', 'rgba(8,5,14,0.35)'], 0.5);
  // Raised seed speckles, paired across the three maps.
  for (let i = 0; i < 280; i++) {
    const x = rng() * SIZE, y = rng() * SIZE, s = rng() < 0.8 ? 1 : 2;
    m.globalAlpha = 0.35 + rng() * 0.45;
    m.fillStyle = rng() < 0.5 ? '#b79cff' : '#d9c6ff';
    dot(m, x, y, s, s);
    m.globalAlpha = 1;
    r.fillStyle = grey(128);
    dot(r, x, y, s, s);
    b.fillStyle = grey(162);
    dot(b, x, y, s, s);
  }
  for (let i = 0; i < 130; i++) {
    const x = rng() * SIZE, y = rng() * SIZE, len = 20 + rng() * 80;
    m.strokeStyle = 'rgba(205,180,255,0.08)'; m.lineWidth = 1;
    stroke(m, x, y, x, y + len);
    r.strokeStyle = 'rgba(42,42,42,0.5)';
    stroke(r, x, y, x, y + len);
  }
  return surface('dandelion-pod', t);
}

let singleton = null;

/** Frozen {paint, barrel, polymer, rubber, pod} PBR map triplets, built once. */
export function getDandelionMaps() {
  if (singleton) return singleton;
  if (typeof document === 'undefined') {
    singleton = Object.freeze({
      paint: EMPTY_SURFACE, barrel: EMPTY_SURFACE, polymer: EMPTY_SURFACE,
      rubber: EMPTY_SURFACE, pod: EMPTY_SURFACE,
    });
    return singleton;
  }
  singleton = Object.freeze({
    paint: paintSurface(),
    barrel: barrelSurface(),
    polymer: polymerSurface(),
    rubber: rubberSurface(),
    pod: podSurface(),
  });
  return singleton;
}
