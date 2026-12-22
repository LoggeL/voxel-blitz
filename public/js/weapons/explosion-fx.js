// Blast presentation for every projectile end: an HDR core flash and a thin
// pressure-wave ring (instanced, opacity carried by the per-instance colour under additive
// blending, so each blast fades on its own clock), a dust front that stands up behind
// the ring where a flat view angle would swallow it, a fireball-and-smoke
// billboard batch over a procedurally generated puff atlas, scorch decals on
// the ground under real explosions, and the light envelope that
// ProjectileFX feeds into its fixed projectile point-light pool.
// Every pool is fixed at construction; update() allocates nothing.
import * as THREE from '../vendor/three.module.js';
import { byLoad } from '../engine/load-level.js';
import { uploadInstances, uploadRange } from './instancing.js';
import { ScorchDecals } from './scorch-decals.js';
import { usesShapes } from '../../../shared/world/voxel-shapes.js';

const GLAIVE_COLOR = 0xff3fd0;
export const BLAST_CAPACITY = 96;
const FIRE_CAPACITY = 192;
const SMOKE_CAPACITY = 320;
const DUST_CAPACITY = 144;
const DUST_PER_BLAST = 18;
// Pressure wave cross-section: [metres from the front radius, metres above the
// ring plane, brightness]. Fixed in world units, so a wide blast never turns into
// a thick slab; the low fading lip keeps the front readable at grazing angles.
const WAVE_PROFILE = Object.freeze([[-0.5, 0, 0], [-0.14, 0.02, 0.22], [0, 0.04, 1], [0.03, 0.24, 0]]);
const WAVE_SEGMENTS = 64;
// Explosive waves are compressed air and dust: keep only a hint of the style hue.
const WAVE_AIR = new THREE.Color(0xfff0d8);
// Dust front of a ground explosion. A flat ring projects to a hairline at eye level,
// so the wave also lifts a billowing, knee-to-waist band of dust that is alpha blended
// (it reads on bright sand as well as on dark floors). Walls clip it per sector.
export const FRONT_SECTORS = 16;
const FRONT_HEIGHT = Object.freeze([0.7, 1.4]); // metres, at the blast and fully run out
const FRONT_LIFE = 1.4; // times the style's ring life: the dust hangs after the flash of air
const FRONT_OPACITY = 0.9;
// Ground under a blast whose own crater is already dug: probed on three circles around
// it (frag and rocket craters reach about 4 m), and a gap that close is the crater.
const GROUND_PROBES = Object.freeze([2.5, 4, 5.5].flatMap((r) => Array.from({ length: 8 },
  (_, i) => Object.freeze([Math.cos(i * Math.PI / 4) * r, Math.sin(i * Math.PI / 4) * r]))));
const GROUND_SUPPORT = 5; // probes that make a level the ground
const CRATER_REACH = 4.5;
const ATLAS_CELL = 128;
const ATLAS_CELLS = 2; // 2 x 2 puff variants

const FIRE_HOT = Object.freeze([1, 1, 1]);
const FIRE_OILY = Object.freeze([1, 0.82, 0.62]);

/**
 * Blast presentation per projectile type. `color/grow/life/ring/ringColor/wireframe`
 * drive the flash sphere and ring; `flash` is the core's HDR peak and `flashLife`
 * its (shorter) life where a fireball carries the look. `fire`/`smoke` describe the
 * billboard burst, `light` the pool light (range m, peak intensity, life s) and
 * `scorch` the ground mark diameter at the default radius.
 */
export const BLAST_STYLE = Object.freeze({
  frag: Object.freeze({
    color: 0xff9f1c, grow: 0.38, life: 0.42, ring: true, ringColor: 0xffc56b, flash: 2.4, flashLife: 0.13,
    fire: Object.freeze({ count: 8, size: 1.7, speed: 5.5, life: 0.55, tint: FIRE_HOT }),
    smoke: Object.freeze({ count: 12, size: 1.5, speed: 2.6, life: 2.4, shade: 0.2 }),
    light: Object.freeze({ color: 0xff9a3c, range: 9, intensity: 16, life: 0.5 }),
    scorch: 3.4,
  }),
  limpet: Object.freeze({
    color: 0xffd9a8, grow: 0.46, life: 0.5, ring: true, ringColor: 0xff5a3c, flash: 2.6, flashLife: 0.14,
    fire: Object.freeze({ count: 9, size: 1.8, speed: 6, life: 0.6, tint: FIRE_HOT }),
    smoke: Object.freeze({ count: 12, size: 1.6, speed: 2.8, life: 2.5, shade: 0.18 }),
    light: Object.freeze({ color: 0xffa24a, range: 9.5, intensity: 18, life: 0.55 }),
    scorch: 3.6,
  }),
  pulse: Object.freeze({
    color: 0x59e8ff, grow: 0.65, life: 0.42, wireframe: true, ring: true, ringColor: 0x9ff4ff, flash: 1.5,
    light: Object.freeze({ color: 0x59e8ff, range: 8, intensity: 11, life: 0.45 }),
  }),
  bolt: Object.freeze({ color: 0x7dfcff, grow: 0.16, life: 0.28, ring: false, flash: 1.4 }),
  glaive: Object.freeze({ color: GLAIVE_COLOR, grow: 0.08, life: 0.22, ring: false, flash: 1.2 }),
  glaiveCatch: Object.freeze({ color: GLAIVE_COLOR, grow: 0.05, life: 0.32, ring: true, ringColor: 0xff8ae6, flash: 1 }),
  // SB-1 SUDSBLASTER pop: a brief soft soapy blink; the pop strokes and droplets in
  // projectiles.js carry the cartoon read (smoke billboards tint warm, so no puff).
  bubble: Object.freeze({
    color: 0xd6f6ff, grow: 0.14, life: 0.09, ring: false, flash: 0.35,
    light: Object.freeze({ color: 0x9fe9ff, range: 4, intensity: 0.6, life: 0.08 }),
  }),
  rocket: Object.freeze({
    color: 0xffb347, grow: 0.5, life: 0.55, ring: true, ringColor: 0xff7a1c, flash: 2.6, flashLife: 0.15,
    fire: Object.freeze({ count: 10, size: 2.0, speed: 6.5, life: 0.65, tint: FIRE_HOT }),
    smoke: Object.freeze({ count: 16, size: 1.8, speed: 3, life: 2.8, shade: 0.19 }),
    light: Object.freeze({ color: 0xffa040, range: 10, intensity: 20, life: 0.55 }),
    scorch: 3.8,
  }),
  // Conquest AT MINE: a ground-hugging dirt-brown fireball with a dark, heavy column.
  atmine: Object.freeze({
    color: 0xffc98a, grow: 0.55, life: 0.55, ring: true, ringColor: 0xff7a1c, ringPeak: 0.85, flash: 3, flashLife: 0.14,
    fire: Object.freeze({ count: 10, size: 2.1, speed: 6, life: 0.6, tint: FIRE_HOT }),
    smoke: Object.freeze({ count: 18, size: 2, speed: 3.2, life: 3.2, shade: 0.12 }),
    light: Object.freeze({ color: 0xffa040, range: 10, intensity: 20, life: 0.55 }),
    scorch: 4,
  }),
  // Conquest 120 mm tank shell (AP and HE; the event radius scales it): a hard
  // white-hot flash, a dirtier, darker smoke column and a wide scorch.
  shell: Object.freeze({
    color: 0xffd9a0, grow: 0.55, life: 0.5, ring: true, ringColor: 0xff8a2c, ringPeak: 0.8, flash: 3.2, flashLife: 0.12,
    fire: Object.freeze({ count: 10, size: 2.1, speed: 7, life: 0.55, tint: FIRE_HOT }),
    smoke: Object.freeze({ count: 18, size: 2, speed: 3.4, life: 3.2, shade: 0.14 }),
    light: Object.freeze({ color: 0xffa648, range: 11, intensity: 22, life: 0.5 }),
    scorch: 4,
  }),
  // Conquest jet bomb (9 m blast radius): a long white-hot flash, a wide fireball
  // and a tall dark column that lingers over the crater.
  bomb: Object.freeze({
    color: 0xffd08a, grow: 0.6, life: 0.7, ring: true, ringColor: 0xff7a1c, ringPeak: 0.85, flash: 3.6, flashLife: 0.18,
    fire: Object.freeze({ count: 16, size: 2.6, speed: 9, life: 0.8, tint: FIRE_HOT }),
    smoke: Object.freeze({ count: 26, size: 2.6, speed: 4.2, life: 5, shade: 0.12 }),
    light: Object.freeze({ color: 0xffa040, range: 22, intensity: 30, life: 0.8 }),
    scorch: 5,
  }),
  // Conquest chin cannon and flak share this compact shell flash. A short
  // dust tail keeps successive contacts legible in a sustained burst.
  seed: Object.freeze({
    color: 0xffdb9c, grow: 0.35, life: 0.23, ring: true, ringColor: 0xff9f40,
    ringPeak: 0.43, flash: 2.0, flashLife: 0.08,
    fire: Object.freeze({ count: 4, size: 1.2, speed: 5.5, life: 0.31, tint: FIRE_HOT }),
    smoke: Object.freeze({ count: 5, size: 1.2, speed: 2.4, life: 0.91, shade: 0.2 }),
    light: Object.freeze({ color: 0xffb35a, range: 6, intensity: 12, life: 0.23 }),
    scorch: 0,
  }),
  // Titanfall AT rounds (WP4). ARCHER: a rocket blast with a cyan shock ring.
  archer: Object.freeze({
    color: 0xffc27a, grow: 0.5, life: 0.55, ring: true, ringColor: 0x4ee6ff, flash: 2.8, flashLife: 0.15,
    fire: Object.freeze({ count: 10, size: 2.0, speed: 6.5, life: 0.6, tint: FIRE_HOT }),
    smoke: Object.freeze({ count: 14, size: 1.8, speed: 3, life: 2.6, shade: 0.19 }),
    light: Object.freeze({ color: 0xffb060, range: 10, intensity: 20, life: 0.55 }),
    scorch: 3.6,
  }),
  // THUNDERBOLT arc orb: an electric-blue wire burst with a ring, no fire or scorch.
  arcball: Object.freeze({
    color: 0x7aa8ff, grow: 0.6, life: 0.45, wireframe: true, ring: true, ringColor: 0xc4d8ff, flash: 2,
    light: Object.freeze({ color: 0x7aa8ff, range: 10, intensity: 16, life: 0.5 }),
  }),
  // Titan ordnance (WP5 projectile views): T-203 thermite shell, cluster missile,
  // Flight Core rocket and leadwall pellet pops. Titanfall only.
  t203: Object.freeze({
    color: 0xffb347, grow: 0.42, life: 0.5, ring: true, ringColor: 0xff5a10, flash: 2.6, flashLife: 0.14,
    fire: Object.freeze({ count: 10, size: 1.9, speed: 4.5, life: 0.8, tint: FIRE_OILY }),
    smoke: Object.freeze({ count: 10, size: 1.6, speed: 2.2, life: 2.4, shade: 0.12 }),
    light: Object.freeze({ color: 0xff7a24, range: 10, intensity: 18, life: 0.7 }),
    scorch: 3.6,
  }),
  cluster: Object.freeze({
    color: 0xffc070, grow: 0.4, life: 0.45, ring: true, ringColor: 0xff8a2c, flash: 2.4, flashLife: 0.12,
    fire: Object.freeze({ count: 8, size: 1.6, speed: 5.5, life: 0.5, tint: FIRE_HOT }),
    smoke: Object.freeze({ count: 10, size: 1.5, speed: 2.6, life: 2.2, shade: 0.18 }),
    light: Object.freeze({ color: 0xffa040, range: 9, intensity: 16, life: 0.45 }),
    scorch: 3,
  }),
  flightRocket: Object.freeze({
    color: 0xbfe6ff, grow: 0.36, life: 0.4, ring: true, ringColor: 0x8fdcff, flash: 2.2, flashLife: 0.11,
    fire: Object.freeze({ count: 6, size: 1.4, speed: 5, life: 0.45, tint: FIRE_HOT }),
    smoke: Object.freeze({ count: 8, size: 1.3, speed: 2.4, life: 1.8, shade: 0.2 }),
    light: Object.freeze({ color: 0x8fdcff, range: 8, intensity: 13, life: 0.4 }),
    scorch: 2.4,
  }),
  leadwall: Object.freeze({ color: 0xffd27a, grow: 0.06, life: 0.14, ring: false, flash: 1.2 }),
  molotov: Object.freeze({
    color: 0xff7924, grow: 0.2, life: 0.3, ring: false, flash: 1.6, flashLife: 0.12,
    fire: Object.freeze({ count: 6, size: 1.3, speed: 3.2, life: 0.5, tint: FIRE_OILY }),
    smoke: Object.freeze({ count: 10, size: 1.25, speed: 1.6, life: 2.2, shade: 0.11 }),
    light: Object.freeze({ color: 0xff7a2a, range: 7.5, intensity: 10, life: 0.5 }),
    scorch: 2.3,
  }),
});

/**
 * What a point light adds to the view, for ranking the fixed light pool:
 * intensity x range^2 / (range^2 + d^2) with d the distance from `eye` to
 * `at`. Monotonic in distance, so equal lights still rank nearest first.
 */
export function lightWeight(intensity, range, at, eye) {
  const d2 = eye ? (at.x - eye.x) ** 2 + (at.y - eye.y) ** 2 + (at.z - eye.z) ** 2 : 0;
  const r2 = range * range;
  return intensity * r2 / (r2 + d2);
}

/**
 * Billboard scale for a blast radius against the style's reference radius.
 * Above 1 it only grows with a soft knee: the fireball and smoke read as
 * "bigger" for chaos-sized blasts without swallowing the screen at the real
 * 7.5 m frag/rocket radius.
 */
export function spriteScale(radius, style) {
  const raw = radius / (style.grow * 12);
  return raw <= 1 ? Math.max(0.6, raw) : Math.min(1.6, 1 + (raw - 1) * 0.35);
}

/* ---------------------------------------------------------------- atlas -- */

let atlasPixels = null;

function hash(x, y, seed) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function noise(x, y, seed) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi, seed), b = hash(xi + 1, yi, seed);
  const c = hash(xi, yi + 1, seed), d = hash(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm(x, y, seed, octaves) {
  let sum = 0, amp = 0.5, norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * noise(x, y, seed + o * 17);
    norm += amp;
    x = x * 2.03 + 3.1; y = y * 2.03 - 1.7; amp *= 0.5;
  }
  return sum / norm;
}

const smooth = (edge0, edge1, x) => {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

/**
 * 2 x 2 atlas of billowing puffs. R: density (lumpy silhouette, cauliflower
 * detail), G: heat (noisy hot core for the fire ramp), B: erosion noise that
 * eats the puff from its thin parts as it ages. Pure data, so it builds the
 * same in Node tests and in every browser.
 */
export function explosionAtlasData() {
  if (atlasPixels) return atlasPixels;
  const size = ATLAS_CELL * ATLAS_CELLS;
  const data = new Uint8Array(size * size * 4);
  for (let cell = 0; cell < ATLAS_CELLS * ATLAS_CELLS; cell++) {
    const cx = (cell % ATLAS_CELLS) * ATLAS_CELL, cy = Math.floor(cell / ATLAS_CELLS) * ATLAS_CELL;
    const seed = 101 + cell * 57;
    for (let y = 0; y < ATLAS_CELL; y++) {
      for (let x = 0; x < ATLAS_CELL; x++) {
        const px = (x + 0.5) / ATLAS_CELL * 2 - 1, py = (y + 0.5) / ATLAS_CELL * 2 - 1;
        const r = Math.hypot(px, py);
        // Low-frequency warp gives each variant its own lumpy outline.
        const lump = fbm(px * 1.6 + cell * 4.3, py * 1.6 - cell * 2.1, seed, 3);
        const outline = 0.76 + (lump - 0.5) * 0.5;
        const rr = r / outline;
        let density = Math.max(0, 1 - rr * rr);
        // Cauliflower detail: rounded billows on the surface of the dome.
        const billow = 1 - Math.abs(fbm(px * 3.4 + 7.7, py * 3.4 + cell, seed + 5, 4) * 2 - 1);
        density = density * (0.62 + billow * 0.55) + (billow - 0.55) * 0.18 * density;
        density *= smooth(0.99, 0.84, r);
        const core = fbm(px * 2.6 - 3.3, py * 2.6 + 5.9, seed + 9, 3);
        const heat = Math.pow(Math.max(0, 1 - r / (0.34 + core * 0.46)), 0.75);
        const erosion = fbm(px * 4.6 + 1.3, py * 4.6 - 8.2, seed + 13, 4);
        const i = ((cy + y) * size + cx + x) * 4;
        data[i] = Math.round(Math.max(0, Math.min(1, density)) * 255);
        data[i + 1] = Math.round(Math.max(0, Math.min(1, heat)) * 255);
        data[i + 2] = Math.round(Math.max(0, Math.min(1, erosion)) * 255);
        data[i + 3] = 255;
      }
    }
  }
  atlasPixels = data;
  return data;
}

function createExplosionAtlas() {
  const size = ATLAS_CELL * ATLAS_CELLS;
  const texture = new THREE.DataTexture(explosionAtlasData(), size, size, THREE.RGBAFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/* ------------------------------------------------------------- sprites -- */

const SPRITE_VERTEX = `
  attribute vec3 center;
  attribute vec4 shape;   // size, rotation, atlas cell, kind (0 fire, 1 smoke)
  attribute vec4 tint;    // rgb (HDR for fire), opacity
  attribute vec2 params;  // normalised age, fire glow on smoke
  varying vec2 puffUv;
  varying vec2 puffCell;
  varying vec4 puffTint;
  varying vec2 puffParams;
  varying vec2 puffLight;
  varying float puffKind;
  #include <fog_pars_vertex>
  void main() {
    float cell = shape.z;
    puffUv = uv;
    puffCell = (uv + vec2(mod(cell, 2.0), floor(cell * 0.5))) * 0.5;
    puffParams = params;
    puffKind = shape.w;
    float c = cos(shape.y), s = sin(shape.y);
    vec2 local = mat2(c, s, -s, c) * (position.xy * shape.x);
    vec4 view = modelViewMatrix * vec4(center, 1.0);
    view.xy += local;
    // Readability: fade by how much of the screen the puff covers, not by its
    // centre's depth alone. cover is the sprite's projected half-size in NDC
    // (1 = it spans the full screen height), so a big puff a few metres off
    // thins out while the same puff down a lane keeps its full density. Fire
    // keeps a visible floor (the blast must still read); smoke nearly vanishes.
    float depth = -view.z;
    float cover = shape.x * 0.5 * projectionMatrix[1][1] / max(depth, 0.05);
    float floorAlpha = shape.w < 0.5 ? 0.25 : 0.1;
    float near = smoothstep(0.3, 1.2, depth) * mix(1.0, floorAlpha, smoothstep(0.2, 0.9, cover));
    puffTint = vec4(tint.rgb, tint.a * near);
    vec4 mvPosition = view;
    #include <fog_vertex>
    // World up in the sprite's rotated frame, for the fake top light on smoke.
    vec3 up = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
    puffLight = vec2(c * up.x + s * up.y, -s * up.x + c * up.y);
    gl_Position = projectionMatrix * view;
  }
`;

const SPRITE_FRAGMENT = `
  uniform sampler2D puffAtlas;
  #include <fog_pars_fragment>
  varying vec2 puffUv;
  varying vec2 puffCell;
  varying vec4 puffTint;
  varying vec2 puffParams;
  varying vec2 puffLight;
  varying float puffKind;
  vec3 fireRamp(float x) {
    vec3 c = mix(vec3(0.07, 0.012, 0.0), vec3(0.85, 0.16, 0.012), smoothstep(0.0, 0.36, x));
    c = mix(c, vec3(1.0, 0.44, 0.05), smoothstep(0.32, 0.66, x));
    return mix(c, vec3(1.0, 0.72, 0.32), smoothstep(0.66, 1.0, x));
  }
  void main() {
    vec4 puff = texture2D(puffAtlas, puffCell);
    float density = puff.r, heat = puff.g, grain = puff.b;
    float t = puffParams.x;
    vec4 color;
    if (puffKind < 0.5) {
      float edge = t * 0.62 * (0.55 + 0.45 * grain);
      float a = smoothstep(edge, edge + 0.2, density) * puffTint.a;
      float temp = clamp(heat * (1.2 - t * 1.05) + (density - 0.5) * 0.35 - t * 0.12, 0.0, 1.0);
      vec3 fire = fireRamp(temp) * puffTint.rgb;
      // Mostly additive while hot, sootier (more coverage) as it cools.
      color = vec4(fire * a, a * (0.3 + 0.55 * t));
    } else {
      float edge = t * t * 0.6 + t * 0.14 * (1.0 - grain);
      float a = smoothstep(edge, edge + 0.42, density * (0.8 + 0.2 * grain)) * (0.5 + 0.5 * density) * puffTint.a;
      vec2 p = puffUv * 2.0 - 1.0;
      float lit = clamp(dot(p, puffLight) * 0.55 + 0.62 + (density - 0.5) * 0.3, 0.25, 1.15);
      vec3 smoke = puffTint.rgb * lit * (0.85 + 0.3 * grain);
      // Young smoke is under-lit by the fireball it rose out of.
      smoke += vec3(1.9, 0.62, 0.16) * puffParams.y * (1.1 - lit * 0.6) * density;
      color = vec4(smoke * a, a);
    }
    if (color.a < 0.003 && max(color.r, max(color.g, color.b)) < 0.003) discard;
    gl_FragColor = color;
    #include <fog_fragment>
    #ifdef USE_FOG
      // Premultiplied: fade towards fog colour at this puff's own coverage.
      gl_FragColor = vec4(mix(color.rgb, fogColor * color.a, fogFactor), color.a);
    #endif
  }
`;

function createSpritePool(capacity, kind) {
  return Array.from({ length: capacity }, () => ({
    kind, active: false, age: 0, life: 1,
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
    size0: 1, size1: 1, rotation: 0, spin: 0, cell: 0,
    r: 1, g: 1, b: 1, opacity: 1, drag: 1, rise: 0, glow: 0,
  }));
}

/* ----------------------------------------------------------------- wave -- */

/** Flat unit circle with soft edges; `edge` holds each row's offset in metres. */
function createWaveGeometry() {
  const rows = WAVE_PROFILE.length;
  const positions = [], colors = [], edges = [], index = [];
  for (let i = 0; i <= WAVE_SEGMENTS; i++) {
    const a = (i / WAVE_SEGMENTS) * Math.PI * 2;
    for (const [edge, height, level] of WAVE_PROFILE) {
      positions.push(Math.cos(a), height, Math.sin(a));
      colors.push(level, level, level);
      edges.push(edge);
    }
  }
  for (let i = 0; i < WAVE_SEGMENTS; i++) {
    for (let r = 0; r < rows - 1; r++) {
      const a = i * rows + r, b = a + rows;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('edge', new THREE.Float32BufferAttribute(edges, 1));
  geometry.setIndex(index);
  return geometry;
}

/** The instance scale is the front radius; keep each row's offsets in metres. */
function widenWave(shader) {
  shader.vertexShader = `attribute float edge;\n${shader.vertexShader.replace('#include <begin_vertex>',
    `#include <begin_vertex>
    float front = max(0.001, length(instanceMatrix[0].xyz));
    transformed.xz *= max(0.0, 1.0 + edge / front);
    transformed.y /= front;`)}`;
}

/* ---------------------------------------------------------------- front -- */

const FRONT_VERTEX = `
  attribute float arc;    // 0..1 around the circle
  attribute vec3 center;  // on the floor under the blast
  attribute vec4 front;   // radius (m), height (m), opacity, dust shade
  attribute vec4 reach0;  // open distance (m) per 22.5 degree sector
  attribute vec4 reach1;
  attribute vec4 reach2;
  attribute vec4 reach3;
  varying vec2 dustUv;    // around the circle (in billows), up the band
  varying float dustAlpha;
  varying float dustShade;
  #include <fog_pars_vertex>
  float openAt(int sector) {
    int i = sector % ${FRONT_SECTORS};
    return i < 4 ? reach0[i] : i < 8 ? reach1[i - 4] : i < 12 ? reach2[i - 8] : reach3[i - 12];
  }
  void main() {
    float angle = arc * 6.28318530718;
    vec2 dir = vec2(cos(angle), sin(angle));
    int sector = int(floor(arc * ${FRONT_SECTORS}.0));
    float open = min(openAt(sector), openAt(sector + 1));
    float rise = position.y;
    // A wall or a ledge holds this stretch where it is while the open sides run on.
    float run = min(front.x, open);
    // The top trails the foot, like dust being thrown up and left behind.
    float radius = max(0.05, run - rise * min(0.5, run * 0.25));
    vec3 world = center + vec3(dir.x * radius, rise * front.y, dir.y * radius);
    vec3 toEye = cameraPosition - world;
    float distanceToEye = max(length(toEye), 0.001);
    toEye /= distanceToEye;
    // Seen from above the ring already reads; the band only matters at flat angles.
    float grazing = 1.0 - smoothstep(0.14, 0.55, abs(toEye.y));
    // Edge-on flanks carry it; the face between the viewer and the blast stays thinner
    // so it never walls off whoever stands there.
    float facing = abs(dot(dir, normalize(toEye.xz + vec2(0.00001))));
    // Where the band turns edge-on to the eye its single sheet would end in a hard curved
    // outline (a sail beside a close blast): thin it out towards that silhouette.
    dustAlpha = front.z * mix(0.2, 1.0, grazing) * (1.0 - 0.35 * facing * facing)
      * smoothstep(0.04, 0.55, facing)
      * (1.0 - smoothstep(0.0, 2.5, front.x - open)) // what was held thins out
      * smoothstep(1.2, 4.5, distanceToEye);
    dustUv = vec2(arc, rise);
    dustShade = front.w;
    vec4 mvPosition = modelViewMatrix * vec4(world, 1.0);
    #include <fog_vertex>
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const FRONT_FRAGMENT = `
  uniform sampler2D puffAtlas;
  #include <fog_pars_fragment>
  varying vec2 dustUv;
  varying float dustAlpha;
  varying float dustShade;
  // One row of billows from the smoke atlas: each column is a puff cut at its middle, so
  // the dense half sits on the ground and its lumpy outline makes the ragged top edge.
  // count is a whole number of puffs around the circle, so there is no seam.
  float billows(float count, float shift) {
    float x = dustUv.x * count + shift;
    float column = mod(floor(x), count);
    // Every puff stands a different height, so the row never reads as a comb.
    float tall = 0.6 + 0.65 * fract(sin(column * 91.7 + count) * 4375.85);
    vec2 p = vec2(x, 0.5 + dustUv.y * 0.4 / tall);
    float cell = mod(column, 4.0);
    vec2 uv = (vec2(fract(p.x), min(p.y, 0.98)) + vec2(mod(cell, 2.0), floor(cell * 0.5))) * 0.5;
    // Gradients of the unwrapped coordinates, so a column edge picks no blurry mip.
    return textureGrad(puffAtlas, uv, dFdx(p) * 0.5, dFdy(p) * 0.5).r;
  }
  void main() {
    float body = max(max(billows(13.0, 0.0), billows(9.0, 0.43)), billows(21.0, 0.71) * 0.8);
    float a = dustAlpha * smoothstep(0.03, 0.55, body) * smoothstep(0.0, 0.05, dustUv.y)
      * (1.0 - 0.2 * dustUv.y) * (1.0 - smoothstep(0.82, 1.0, dustUv.y));
    if (a < 0.004) discard;
    // Slightly shaded foot; the lifted crest catches the sky.
    vec3 dust = vec3(1.0, 0.86, 0.66) * dustShade * mix(0.66, 1.3, dustUv.y) * (0.7 + body * 0.45);
    gl_FragColor = vec4(dust * a, a);
    #ifdef USE_FOG
      #include <fog_fragment>
      gl_FragColor = vec4(mix(dust * a, fogColor * a, fogFactor), a);
    #endif
  }
`;

/** Open unit band; the vertex shader places it from the per-instance attributes. */
function createFrontGeometry() {
  const positions = [], arcs = [], index = [];
  for (let i = 0; i <= WAVE_SEGMENTS; i++) {
    for (const rise of [0, 0.5, 1]) {
      positions.push(0, rise, 0);
      arcs.push(i / WAVE_SEGMENTS);
    }
  }
  for (let i = 0; i < WAVE_SEGMENTS; i++) {
    for (let r = 0; r < 2; r++) {
      const a = i * 3 + r, b = a + 3;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('arc', new THREE.Float32BufferAttribute(arcs, 1));
  geometry.setIndex(index);
  const instanced = (name, size) => {
    const attribute = new THREE.InstancedBufferAttribute(new Float32Array(BLAST_CAPACITY * size), size);
    attribute.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(name, attribute);
  };
  instanced('center', 3);
  instanced('front', 4);
  for (let i = 0; i < 4; i++) instanced(`reach${i}`, 4);
  geometry.instanceCount = 0;
  return geometry;
}

/* --------------------------------------------------------------- class -- */

export class ExplosionFX {
  /**
   * @param {THREE.Object3D} scene
   * @param {(x:number, y:number, z:number) => boolean} isSolid world-space solidity (floors itself)
   */
  constructor(scene, isSolid = () => false) {
    this.root = new THREE.Group();
    this.root.name = 'explosion-fx';
    this.isSolid = isSolid;
    scene.add(this.root);
    this._seed = 0x5eed1234;
    this._matrix = new THREE.Matrix4();
    this._color = new THREE.Color();
    this._recent = 0;

    // Active blast records, oldest first, compacted in place (no splice).
    this.blasts = [];
    this._blastPool = Array.from({ length: BLAST_CAPACITY }, () => ({
      isBlast: true, style: null, material: null, ring: false,
      x: 0, y: 0, z: 0, age: 0, life: 0, flashLife: 0, span: 0, radius: 0, grow: 0,
      r: 1, g: 1, b: 1, rr: 1, rg: 1, rb: 1, lightRank: 0,
      front: false, floor: 0, shade: 0, reach: new Float32Array(FRONT_SECTORS),
    }));
    this._freeBlasts = this._blastPool.slice();

    // Flash core, the pulse's wire core and the pressure wave: one instanced draw each.
    this.coreGeometry = new THREE.IcosahedronGeometry(1, 2);
    this.ringGeometry = createWaveGeometry();
    const additive = (wireframe) => new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, depthWrite: false, wireframe,
      blending: THREE.AdditiveBlending, toneMapped: false, fog: false,
    });
    this.coreMaterial = additive(false);
    this.wireMaterial = additive(true);
    this.ringMaterial = additive(false);
    this.ringMaterial.vertexColors = true;
    this.ringMaterial.side = THREE.DoubleSide;
    this.ringMaterial.forceSinglePass = true;
    this.ringMaterial.onBeforeCompile = widenWave;
    this.ringMaterial.customProgramCacheKey = () => 'explosion-wave';
    this.cores = this._instanced(this.coreGeometry, this.coreMaterial, 'explosion-core');
    this.wires = this._instanced(this.coreGeometry, this.wireMaterial, 'explosion-wire');
    this.rings = this._instanced(this.ringGeometry, this.ringMaterial, 'explosion-ring');
    // The dust front: premultiplied alpha like the sprites, one draw for every blast.
    this.frontGeometry = createFrontGeometry();
    this.frontMaterial = new THREE.ShaderMaterial({
      name: 'explosion-front', transparent: true, depthTest: true, depthWrite: false, toneMapped: false,
      fog: true, side: THREE.DoubleSide, forceSinglePass: true,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { puffAtlas: { value: null } }]),
      vertexShader: FRONT_VERTEX,
      fragmentShader: FRONT_FRAGMENT,
    });
    this._frontCenter = this.frontGeometry.getAttribute('center');
    this._frontShape = this.frontGeometry.getAttribute('front');
    this._frontAttributes = [this._frontCenter, this._frontShape,
      ...[0, 1, 2, 3].map((i) => this.frontGeometry.getAttribute(`reach${i}`))];
    this.fronts = new THREE.Mesh(this.frontGeometry, this.frontMaterial);
    this.fronts.frustumCulled = false;
    this.fronts.name = 'explosion-front';
    // Behind the fireball and smoke batch (6), which should sit in front of it.
    this.fronts.renderOrder = 5;
    this.root.add(this.fronts);

    // Fireball + smoke billboards: one draw; dust, then smoke, fire over both.
    this.fire = createSpritePool(FIRE_CAPACITY, 0);
    this.smoke = createSpritePool(SMOKE_CAPACITY, 1);
    this._fireCursor = 0;
    this._smokeCursor = 0;
    // Ground dust has its own pool so it never evicts a smoke column.
    this.dust = createSpritePool(DUST_CAPACITY, 1);
    this._dustCursor = 0;
    const capacity = FIRE_CAPACITY + SMOKE_CAPACITY + DUST_CAPACITY;
    this.spriteGeometry = new THREE.InstancedBufferGeometry();
    const plane = new THREE.PlaneGeometry(1, 1);
    this.spriteGeometry.index = plane.index.clone();
    this.spriteGeometry.setAttribute('position', plane.attributes.position.clone());
    this.spriteGeometry.setAttribute('uv', plane.attributes.uv.clone());
    plane.dispose();
    this.centers = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.shapes = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    this.tints = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    this.params = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 2), 2);
    for (const attribute of [this.centers, this.shapes, this.tints, this.params]) attribute.setUsage(THREE.DynamicDrawUsage);
    this.spriteGeometry.setAttribute('center', this.centers);
    this.spriteGeometry.setAttribute('shape', this.shapes);
    this.spriteGeometry.setAttribute('tint', this.tints);
    this.spriteGeometry.setAttribute('params', this.params);
    this.spriteGeometry.instanceCount = 0;
    this.spriteMaterial = new THREE.ShaderMaterial({
      transparent: true, depthTest: true, depthWrite: false, toneMapped: false, fog: true,
      // Premultiplied: fire adds light, smoke covers what is behind it.
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { puffAtlas: { value: null } }]),
      vertexShader: SPRITE_VERTEX,
      fragmentShader: SPRITE_FRAGMENT,
    });
    // Set after the merge: UniformsUtils.merge would clone the texture.
    this.spriteMaterial.uniforms.puffAtlas.value = createExplosionAtlas();
    this.frontMaterial.uniforms.puffAtlas.value = this.spriteMaterial.uniforms.puffAtlas.value;
    this.sprites = new THREE.Mesh(this.spriteGeometry, this.spriteMaterial);
    this.sprites.frustumCulled = false;
    this.sprites.name = 'explosion-sprites';
    // With the flame stream: after opaque bodies, before additive dust (8) and flashes (9).
    this.sprites.renderOrder = 6;
    this.root.add(this.sprites);

    this.scorch = new ScorchDecals(this.root, isSolid);
  }

  _instanced(geometry, material, name) {
    const mesh = new THREE.InstancedMesh(geometry, material, BLAST_CAPACITY);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // Colour attribute exists from the start: its define is part of the program key.
    mesh.setColorAt(0, this._color.setRGB(0, 0, 0));
    mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.renderOrder = 9;
    mesh.name = name;
    this.root.add(mesh);
    return mesh;
  }

  /** Deterministic per-instance PRNG (mulberry32): captures and tests replay exactly. */
  _rand() {
    let t = (this._seed = (this._seed + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  seed(value) {
    this._seed = value | 0;
  }

  /**
   * One blast at a world point: flash, ring, fireball, smoke and (explosives) a
   * scorch. `eye` (optional world position) thins the smoke of a blast that goes
   * off on top of the viewer so it cannot hide the fight for seconds.
   */
  spawn(x, y, z, style, radius, eye = null) {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z) || !style) return null;
    const size = Number.isFinite(radius) && radius > 0 ? radius : style.grow * 12;
    // Cluster salvos and bumper bombs share a bounded visual budget.
    if (!this._freeBlasts.length) this._freeBlasts.push(this.blasts.shift());
    const blast = this._freeBlasts.pop();
    blast.style = style;
    blast.material = style.wireframe ? this.wireMaterial : this.coreMaterial;
    blast.ring = !!style.ring;
    blast.x = x; blast.y = y; blast.z = z;
    blast.age = 0;
    blast.life = style.life;
    blast.flashLife = style.flashLife || style.life;
    blast.front = false;
    blast.span = Math.max(style.life, style.light?.life || 0, style.fire && style.ring ? style.life * FRONT_LIFE : 0);
    blast.radius = size;
    blast.grow = style.grow;
    this._color.setHex(style.color);
    blast.r = this._color.r; blast.g = this._color.g; blast.b = this._color.b;
    this._color.setHex(style.ringColor ?? style.color);
    if (style.fire) this._color.lerp(WAVE_AIR, 0.65);
    blast.rr = this._color.r; blast.rg = this._color.g; blast.rb = this._color.b;
    this.blasts.push(blast);

    // Many blasts in one moment (chaos salvos) thin out their sprites instead of
    // overwriting each other's fireballs a frame after they appear.
    const scale = spriteScale(size, style);
    const thin = byLoad(1, 1, 0.65, 0.45) / (1 + Math.max(0, this._recent - 2) * 0.4);
    const d = eye ? Math.sqrt((x - eye.x) ** 2 + (y - eye.y) ** 2 + (z - eye.z) ** 2) : Infinity;
    if (style.fire || style.smoke) this._recent += 1;
    if (style.fire) this._spawnFire(blast, style.fire, scale, thin);
    if (style.smoke) {
      // Viewer inside the inner blast: thinner, shorter-lived smoke (0.45x opacity,
      // 0.6x life at point blank, full from ~0.75 radius out).
      const close = Math.max(0, Math.min(1, (d - size * 0.25) / (size * 0.5)));
      this._spawnSmoke(blast, style.smoke, scale, thin, 0.4 + 0.6 * this._skyOpenness(x, y, z),
        0.45 + 0.55 * close, 0.6 + 0.4 * close);
    }
    // Only ground blasts big enough to light the room kick up dust, and only where a
    // knee-high band of it is more than a few pixels tall.
    if (style.ring && style.light && (!eye || d < byLoad(220, 160, 90, 60))) {
      const floor = this._groundUnder(blast);
      if (floor !== null) {
        this._spawnDust(blast, floor, thin, eye);
        // Energy waves (no fireball) keep their bare light ring.
        if (style.fire) this._raiseFront(blast, floor);
      }
    }
    if (style.scorch) {
      this.scorch.place(x, y, z, style.scorch * Math.sqrt(scale), 0.95, this._rand() * Math.PI * 2,
        Math.max(2, Math.round(size * 0.55)));
    }
    return blast;
  }

  _spawnFire(blast, fire, scale, thin) {
    const count = Math.max(2, Math.round(fire.count * thin));
    for (let i = 0; i < count; i++) {
      const p = this.fire[this._fireCursor];
      this._fireCursor = (this._fireCursor + 1) % FIRE_CAPACITY;
      // Upward-biased directions: a ground burst throws its fire up and out.
      const theta = this._rand() * Math.PI * 2;
      const up = 0.15 + this._rand() * 0.85;
      const flat = Math.sqrt(1 - up * up);
      const speed = fire.speed * scale * (0.35 + this._rand() * 0.65);
      p.active = true;
      p.age = -this._rand() * 0.04;
      p.life = fire.life * (0.7 + this._rand() * 0.5);
      p.vx = Math.cos(theta) * flat * speed;
      p.vy = up * speed * 0.8;
      p.vz = Math.sin(theta) * flat * speed;
      p.x = blast.x + p.vx * 0.03;
      p.y = blast.y + 0.1 + p.vy * 0.03;
      p.z = blast.z + p.vz * 0.03;
      p.size0 = fire.size * scale * (0.55 + this._rand() * 0.45);
      p.size1 = p.size0 * (1.6 + this._rand() * 0.6);
      p.rotation = this._rand() * Math.PI * 2;
      p.spin = (this._rand() - 0.5) * 2.4;
      p.cell = Math.floor(this._rand() * 4);
      p.r = fire.tint[0]; p.g = fire.tint[1]; p.b = fire.tint[2];
      p.opacity = 1;
      p.drag = 5.5;
      p.rise = 2.2;
      p.glow = 0;
    }
  }

  _spawnSmoke(blast, smoke, scale, thin, ambient, density = 1, linger = 1) {
    const count = Math.max(3, Math.round(smoke.count * thin));
    for (let i = 0; i < count; i++) {
      const p = this.smoke[this._smokeCursor];
      this._smokeCursor = (this._smokeCursor + 1) % SMOKE_CAPACITY;
      const theta = this._rand() * Math.PI * 2;
      const spread = Math.sqrt(this._rand());
      const speed = smoke.speed * scale * (0.35 + spread * 0.75);
      p.active = true;
      // Smoke appears as the fireball cools, not before it.
      p.age = -(0.05 + this._rand() * 0.18);
      p.life = smoke.life * linger * (0.8 + this._rand() * 0.35);
      p.vx = Math.cos(theta) * speed;
      p.vy = (0.6 + this._rand() * 1.1) * scale;
      p.vz = Math.sin(theta) * speed;
      p.x = blast.x + Math.cos(theta) * spread * 0.5 * scale;
      p.y = blast.y + 0.25 + this._rand() * 0.6 * scale;
      p.z = blast.z + Math.sin(theta) * spread * 0.5 * scale;
      p.size0 = smoke.size * scale * (0.6 + this._rand() * 0.4);
      p.size1 = p.size0 * (2.1 + this._rand() * 0.8);
      p.rotation = this._rand() * Math.PI * 2;
      p.spin = (this._rand() - 0.5) * 0.8;
      p.cell = Math.floor(this._rand() * 4);
      const shade = smoke.shade * ambient * (0.85 + this._rand() * 0.3);
      const tint = smoke.tint;
      p.r = shade * (tint ? tint[0] : 1); p.g = shade * (tint ? tint[1] : 0.97); p.b = shade * (tint ? tint[2] : 0.93);
      p.opacity = (0.5 + this._rand() * 0.2) * density;
      p.drag = 2.1;
      p.rise = 0.45;
      p.glow = 0.55 + this._rand() * 0.3;
    }
  }

  /** Ground to run on: matter just under the level, room just above it. */
  _standsOn(x, level, z) {
    return this.isSolid(x, level - 0.125, z) && !this.isSolid(x, level + 0.125, z);
  }

  /**
   * Something carries the dust within `drop` (1 or 2) metres under `floor`:
   * one probe per whole block, every quarter height where cells may be shaped.
   */
  _carries(x, floor, z, drop) {
    if (!usesShapes(this.isSolid)) return this.isSolid(x, floor - 0.5, z) || (drop > 1 && this.isSolid(x, floor - 1.5, z));
    for (let depth = 0.125; depth < drop; depth += 0.25) if (this.isSolid(x, floor - depth, z)) return true;
    return false;
  }

  /**
   * Top face of the ground a blast went off on, or null in the air. Terrain deltas are
   * applied before their blast event, so a crater may already gape under the centre:
   * then the highest level the surroundings stand on is the ground.
   */
  _groundUnder(blast) {
    // A blast on smooth ground (ground-field.js) went off on its surface.
    const surface = this.isSolid.groundField?.()?.surfaceY(blast.x, blast.z) ?? null;
    if (surface !== null && blast.y > surface - 0.5 && blast.y < surface + 0.75) return surface;
    // Shaped ground (curbs, slabs) has its surfaces between the cell tops.
    const per = usesShapes(this.isSolid) ? 4 : 1;
    const high = Math.floor((blast.y + 0.25) * per);
    // Straight under the blast first; on shaped ground also a curb up to 0.75 m below it.
    const near = per > 1 ? Math.ceil((blast.y - 0.75) * per) : high;
    for (let step = high; step >= near; step--) if (this._standsOn(blast.x, step / per, blast.z)) return step / per;
    for (let step = high; step >= (blast.y - 1.5) * per; step--) {
      const level = step / per;
      let support = 0;
      for (const [dx, dz] of GROUND_PROBES) {
        if (this._standsOn(blast.x + dx, level, blast.z + dz) && ++support === GROUND_SUPPORT) return level;
      }
    }
    return null;
  }

  /**
   * How far the dust front may run in each sector: a wall stops it, and so does a
   * ledge (more than one block down), where it would hang in mid-air. Once per blast.
   */
  _raiseFront(blast, floor) {
    const max = blast.radius * 1.1 + 0.1;
    const intact = this._carries(blast.x, floor, blast.z, 1);
    // A shaped wall may be a quarter block thin: probe for it every 0.2 m there.
    const parts = usesShapes(this.isSolid) ? 3 : 1;
    for (let i = 0; i < FRONT_SECTORS; i++) {
      const angle = (i / FRONT_SECTORS) * Math.PI * 2;
      const cos = Math.cos(angle), sin = Math.sin(angle);
      let open = max + 1, grounded = intact;
      for (let t = 0.6; t <= max && open > max; t += 0.6) {
        for (let part = 1; part <= parts; part++) {
          const d = t - (parts - part) * 0.6 / parts;
          if (!this.isSolid(blast.x + cos * d, floor + 0.5, blast.z + sin * d)) continue;
          open = d - 0.3 / parts;
          break;
        }
        if (open <= max) break;
        const ground = this._carries(blast.x + cos * t, floor, blast.z + sin * t, 2);
        if (!ground && (grounded || t > CRATER_REACH)) open = t - 0.3;
        grounded ||= ground;
      }
      blast.reach[i] = open;
    }
    blast.front = true;
    blast.floor = floor;
    blast.shade = 0.62 * (0.4 + 0.6 * this._skyOpenness(blast.x, floor + 0.3, blast.z));
  }

  /**
   * Low dust racing out behind the pressure wave. Skipped per direction where
   * there is no floor or a wall in the way.
   */
  _spawnDust(blast, floor, thin, eye) {
    const count = Math.max(4, Math.round(DUST_PER_BLAST * thin));
    const reach = Math.min(1, blast.radius / 7.5);
    const ambient = 0.4 + 0.6 * this._skyOpenness(blast.x, floor + 0.3, blast.z);
    const d = eye ? Math.sqrt((blast.x - eye.x) ** 2 + (blast.y - eye.y) ** 2 + (blast.z - eye.z) ** 2) : Infinity;
    const density = 0.45 + 0.55 * Math.max(0, Math.min(1, (d - blast.radius * 0.25) / (blast.radius * 0.5)));
    for (let i = 0; i < count; i++) {
      const theta = ((i + this._rand() * 0.8) / count) * Math.PI * 2;
      const cos = Math.cos(theta), sin = Math.sin(theta);
      const start = (0.7 + this._rand() * 0.7) * reach;
      const x = blast.x + cos * start, z = blast.z + sin * start;
      // Over the blast's own crater the dust boils up out of it.
      if (!this._carries(x, floor, z, 2) || this.isSolid(x, floor + 0.4, z)) continue;
      const p = this.dust[this._dustCursor];
      this._dustCursor = (this._dustCursor + 1) % DUST_CAPACITY;
      const speed = (9 + this._rand() * 6) * reach;
      p.active = true;
      p.age = -this._rand() * 0.04;
      p.life = 0.9 + this._rand() * 0.5;
      p.vx = cos * speed; p.vy = 0.2 + this._rand() * 0.4; p.vz = sin * speed;
      p.x = x; p.y = (this.isSolid.groundField?.()?.groundY(x, z, floor) ?? floor) + 0.22; p.z = z;
      p.size0 = (0.4 + this._rand() * 0.3) * Math.max(0.6, reach);
      p.size1 = p.size0 * (2.4 + this._rand() * 0.8);
      p.rotation = this._rand() * Math.PI * 2;
      p.spin = (this._rand() - 0.5) * 0.9;
      p.cell = Math.floor(this._rand() * 4);
      const shade = 0.5 * ambient * (0.85 + this._rand() * 0.3);
      p.r = shade; p.g = shade * 0.89; p.b = shade * 0.72;
      p.opacity = (0.3 + this._rand() * 0.14) * density;
      p.drag = 3.4;
      p.rise = 0.35;
      p.glow = 0;
    }
  }

  /**
   * Share of five upward probes (straight up and four 45-degree leans, 24 m)
   * that reach open sky. Smoke under a roof is lit by the room, not the sun,
   * so it spawns darker. Runs once per blast, never per frame.
   */
  _skyOpenness(x, y, z) {
    let open = 0;
    for (let probe = 0; probe < 5; probe++) {
      const dx = probe === 1 ? 0.7071 : probe === 2 ? -0.7071 : 0;
      const dz = probe === 3 ? 0.7071 : probe === 4 ? -0.7071 : 0;
      const dy = probe === 0 ? 1 : 0.7071;
      let blocked = false;
      for (let t = 1.5; t <= 24 && !blocked; t += 0.75) blocked = this.isSolid(x + dx * t, y + dy * t, z + dz * t);
      if (!blocked) open++;
    }
    return open / 5;
  }

  /** Light envelope 0..1 for a blast: a quick attack, then a ~0.5 s decay. */
  lightLevel(blast) {
    const light = blast.style?.light;
    if (!light || blast.age >= light.life) return 0;
    const attack = 0.035;
    if (blast.age < attack) return blast.age / attack;
    const tail = 1 - (blast.age - attack) / (light.life - attack);
    return Math.exp(-(blast.age - attack) / 0.13) * Math.min(1, tail * 4);
  }

  /** `eye` (optional world position) caps a flash that goes off in the viewer's face. */
  update(dt, eye = null) {
    const step = Math.max(0, dt);
    this._recent = Math.max(0, this._recent - step * 12);
    this._updateBlasts(step, eye);
    this._updateSprites(step);
    this.scorch.update(step);
  }

  _updateBlasts(step, eye) {
    let write = 0, cores = 0, wires = 0, rings = 0, fronts = 0;
    const blasts = this.blasts;
    for (let read = 0; read < blasts.length; read++) {
      const blast = blasts[read];
      blast.age += step;
      if (blast.age >= blast.span) { this._freeBlasts.push(blast); continue; }
      blasts[write++] = blast;
      const style = blast.style;
      // Readability: a point-blank flash and wave dim instead of whiting out the screen.
      const near = eye ? Math.max(0.3, Math.min(1, (Math.sqrt((blast.x - eye.x) ** 2
        + (blast.y - eye.y) ** 2 + (blast.z - eye.z) ** 2) - 0.5) / 3)) : 1;
      const t = Math.min(1, blast.age / blast.flashLife);
      if (t < 1) {
        const eased = 1 - Math.pow(1 - t, 3);
        const scale = 0.08 + blast.radius * blast.grow * eased * (style.flashLife ? 0.3 : 1);
        // Additive: the colour is the opacity. HDR peak for bloom, then a fast fall.
        const level = (1 - t) * (1 - t) * 0.9 * (style.flash || 1) * (t < 0.12 ? 1.25 : 1) * near;
        this._matrix.makeScale(scale, scale, scale).setPosition(blast.x, blast.y, blast.z);
        this._color.setRGB(blast.r * level, blast.g * level, blast.b * level);
        const mesh = style.wireframe ? this.wires : this.cores;
        const index = style.wireframe ? wires++ : cores++;
        mesh.setMatrixAt(index, this._matrix);
        mesh.setColorAt(index, this._color);
      }
      if (blast.ring) {
        const rt = Math.min(1, blast.age / blast.life);
        if (rt < 1) {
          const eased = 1 - Math.pow(1 - rt, 3);
          const scale = 0.1 + blast.radius * 1.1 * eased;
          // A faint cue, not a surface: energy bursts read a touch brighter.
          const fade = 1 - rt;
          const level = fade * fade * (style.fire ? style.ringPeak || 0.55 : 0.8) * near;
          // A grounded wave hugs the floor, so its dust stands above the crest.
          this._matrix.makeScale(scale, scale, scale).setPosition(blast.x,
            blast.front ? blast.floor + 0.12 : blast.y + 0.15, blast.z);
          this._color.setRGB(blast.rr * level, blast.rg * level, blast.rb * level);
          this.rings.setMatrixAt(rings, this._matrix);
          this.rings.setColorAt(rings, this._color);
          rings++;
        }
      }
      if (blast.front) {
        if (blast.age < blast.life * FRONT_LIFE) this._writeFront(fronts++, blast, near);
      }
    }
    blasts.length = write;
    this._commit(this.cores, cores);
    this._commit(this.wires, wires);
    this._commit(this.rings, rings);
    this.frontGeometry.instanceCount = fronts;
    this.fronts.visible = fronts > 0;
    if (fronts) for (let i = 0; i < this._frontAttributes.length; i++) uploadRange(this._frontAttributes[i], fronts);
  }

  _writeFront(index, blast, near) {
    // Rides the ring's own curve, then keeps hanging where the ring ended.
    const run = Math.min(1, blast.age / blast.life);
    const eased = 1 - Math.pow(1 - run, 3);
    const t = blast.age / (blast.life * FRONT_LIFE);
    this._frontCenter.setXYZ(index, blast.x, blast.floor, blast.z);
    this._frontShape.setXYZW(index,
      0.05 + blast.radius * 1.1 * eased,
      FRONT_HEIGHT[0] + (FRONT_HEIGHT[1] - FRONT_HEIGHT[0]) * t,
      FRONT_OPACITY * (1 - t) * near,
      blast.shade);
    // reach0..reach3 hold four sectors each.
    for (let i = 0; i < FRONT_SECTORS; i++) {
      this._frontAttributes[2 + (i >> 2)].array[index * 4 + (i & 3)] = blast.reach[i];
    }
  }

  _commit(mesh, count) {
    mesh.count = count;
    mesh.visible = count > 0;
    uploadInstances(mesh);
  }

  _updateSprites(step) {
    let count = 0;
    count = this._writeSprites(this.dust, step, count);
    count = this._writeSprites(this.smoke, step, count);
    count = this._writeSprites(this.fire, step, count);
    this.spriteGeometry.instanceCount = count;
    this.sprites.visible = count > 0;
    uploadRange(this.centers, count);
    uploadRange(this.shapes, count);
    uploadRange(this.tints, count);
    uploadRange(this.params, count);
  }

  _writeSprites(pool, step, count) {
    for (let i = 0; i < pool.length; i++) {
      const p = pool[i];
      if (!p.active) continue;
      p.age += step;
      if (p.age >= p.life) { p.active = false; continue; }
      if (p.age < 0) continue;
      const damp = Math.exp(-p.drag * step);
      p.vx *= damp; p.vz *= damp;
      p.vy = p.vy * damp + p.rise * step;
      p.x += p.vx * step; p.y += p.vy * step; p.z += p.vz * step;
      p.rotation += p.spin * step;
      const t = p.age / p.life;
      const grow = 1 - (1 - t) * (1 - t) * (1 - t);
      const size = p.size0 + (p.size1 - p.size0) * grow;
      let r = p.r, g = p.g, b = p.b, opacity = p.opacity, glow = 0;
      if (p.kind === 0) {
        // HDR while hot so bloom catches the fireball; it cools as it grows.
        const heat = 1.75 - t * 0.95;
        r *= heat; g *= heat; b *= heat;
        // Thins over its second half so a close fireball never reads as a wall.
        const late = t > 0.5 ? (t - 0.5) * 2 : 0;
        opacity *= Math.min(1, p.age / 0.03 + 0.35) * (1 - late * late * 0.7);
      } else {
        opacity *= Math.min(1, p.age / 0.2) * (1 - t * t);
        glow = p.glow * Math.max(0, 1 - p.age / 0.45);
      }
      this.centers.setXYZ(count, p.x, p.y, p.z);
      this.shapes.setXYZW(count, size, p.rotation, p.cell, p.kind);
      this.tints.setXYZW(count, r, g, b, opacity);
      this.params.setXY(count, t, glow);
      count++;
    }
    return count;
  }

  get activeSprites() {
    return this.spriteGeometry.instanceCount;
  }

  clear() {
    for (const blast of this.blasts) this._freeBlasts.push(blast);
    this.blasts.length = 0;
    for (const p of this.fire) p.active = false;
    for (const p of this.smoke) p.active = false;
    for (const p of this.dust) p.active = false;
    this.cores.count = this.wires.count = this.rings.count = 0;
    this.frontGeometry.instanceCount = 0;
    this.spriteGeometry.instanceCount = 0;
    this._recent = 0;
    this.scorch.clear();
  }

  dispose() {
    this.clear();
    this.scorch.dispose();
    for (const mesh of [this.cores, this.wires, this.rings]) mesh.dispose();
    this.root.removeFromParent();
    this.coreGeometry.dispose();
    this.ringGeometry.dispose();
    this.coreMaterial.dispose();
    this.wireMaterial.dispose();
    this.ringMaterial.dispose();
    this.frontGeometry.dispose();
    this.frontMaterial.dispose();
    this.spriteGeometry.dispose();
    this.spriteMaterial.uniforms.puffAtlas.value.dispose();
    this.spriteMaterial.dispose();
  }
}
