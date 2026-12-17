#!/usr/bin/env node
// Top-down preview of The Long Watch, rendered in Node (no WebGL, no browser).
//
//   node tools/invasion/map-preview.mjs                          whole map, 2 px/m
//   node tools/invasion/map-preview.mjs --sector kalkbruch       one sector, 5 px/m
//   node tools/invasion/map-preview.mjs --out /tmp/x.png --scale 3 [--clean] [--no-walk]
//
// Hillshaded block colours with the invasion layout drawn over them: posts
// (yellow), enemy spawn rectangles (red), build zones (cyan), deploy points
// (green), vehicle pads (magenta, T/J/A/H), ground lanes (white) and Conquest
// HQ spawns (blue). `--clean` draws the ground only (minimap overview).
// The walkability report runs a BFS from every post: infantry on every
// standing level (steps of 1 m), heavy units (radius 6) on the ground, and
// each lane's clearance. Exit code 1 when anything fails.

import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import * as B from '../../shared/world/blocks.js';
import { createMapState, getMapMeta } from '../../shared/world/templates.js';
import { longwatchTerrain, LONGWATCH_CELL_KIND as KIND } from '../../shared/world/longwatch/terrain.js';
import { LONGWATCH_SECTORS } from '../../shared/world/longwatch/plan.js';

export const HEAVY_RADIUS = 6;

/** Voxels of a fresh Long Watch world with its metadata and terrain. */
export function loadLongwatch() {
  const t0 = performance.now();
  const world = createMapState('longwatch');
  const generateMs = Math.round(performance.now() - t0);
  const meta = getMapMeta('longwatch');
  const { sx, sy, sz } = meta.dimensions;
  return { world, meta, terrain: longwatchTerrain(), sx, sy, sz, generateMs,
    get: (x, y, z) => (x < 0 || z < 0 || x >= sx || z >= sz || y < 0 || y >= sy ? B.AIR : world.getBlock(x, y, z)) };
}

// ------------------------------------------------------------- walkability

/** Standing levels of every column: feet y with a solid floor, two free cells and no deep water. */
function standingLevels(map) {
  const { sx, sy, sz, get } = map, N = sx * sz;
  const start = new Int32Array(N + 1), ys = [];
  for (let z = 0, i = 0; z < sz; z++) {
    for (let x = 0; x < sx; x++, i++) {
      start[i] = ys.length;
      let below = B.isSolidBlock(get(x, 0, z)), here = get(x, 1, z);
      for (let y = 1; y < sy - 1; y++) {
        const head = get(x, y + 1, z);
        const solidHere = B.isSolidBlock(here);
        if (below && !solidHere && !B.isSolidBlock(head) && !(here === B.MC_WATER && head === B.MC_WATER)) ys.push(y);
        below = solidHere; here = head;
      }
    }
  }
  start[N] = ys.length;
  return { start, ys: Int16Array.from(ys) };
}

/** Steps from the given standing nodes over 4-neighbours that differ by at most one voxel. */
function bfsLevels(map, levels, seeds) {
  const { sx, sz } = map, { start, ys } = levels;
  const steps = new Int32Array(ys.length).fill(-1), column = new Int32Array(ys.length);
  for (let i = 0; i < sx * sz; i++) for (let n = start[i]; n < start[i + 1]; n++) column[n] = i;
  const queue = new Int32Array(ys.length);
  let head = 0, tail = 0;
  for (const n of seeds) if (steps[n] < 0) { steps[n] = 0; queue[tail++] = n; }
  while (head < tail) {
    const n = queue[head++], i = column[n], x = i % sx, z = (i - x) / sx, y = ys[n];
    for (let d = 0; d < 4; d++) {
      const nx = x + (d === 0) - (d === 1), nz = z + (d === 2) - (d === 3);
      if (nx < 0 || nz < 0 || nx >= sx || nz >= sz) continue;
      const j = nz * sx + nx;
      for (let m = start[j]; m < start[j + 1]; m++) {
        if (steps[m] >= 0 || Math.abs(ys[m] - y) > 1) continue;
        steps[m] = steps[n] + 1; queue[tail++] = m;
      }
    }
  }
  return steps;
}

/** 1D squared-distance transform (Felzenszwalb). */
function edt1(f, n, out, v, zs) {
  let k = 0; v[0] = 0; zs[0] = -Infinity; zs[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= zs[k]) { k--; s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
    k++; v[k] = q; zs[k] = s; zs[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (zs[k + 1] < q) k++;
    out[q] = (q - v[k]) ** 2 + f[v[k]];
  }
}

/**
 * Ground for heavy units: per column the walking height (1 m curbs count as
 * ground) and the flat clearance to the nearest column that blocks them
 * (cliff, water, or anything solid 2..5 m over the walking height).
 */
function heavyGround(map) {
  const { sx, sz, get, terrain } = map, N = sx * sz;
  const floor = new Int16Array(N), clearance = new Float32Array(N);
  const f = new Float64Array(N);
  for (let z = 0, i = 0; z < sz; z++) {
    for (let x = 0; x < sx; x++, i++) {
      const k = terrain.kind[i], g = terrain.heights[i];
      let y = g + 1;
      while (y > 1 && !B.isSolidBlock(get(x, y, z))) y--;
      let blocked = k === KIND.CLIFF || (terrain.water[i] > 0 && k !== KIND.BRIDGE);
      for (let v = y + 2; v <= y + 5 && !blocked; v++) if (B.isSolidBlock(get(x, v, z))) blocked = true;
      floor[i] = y;
      f[i] = blocked || x === 0 || z === 0 || x === sx - 1 || z === sz - 1 ? 0 : 1e12;
    }
  }
  const size = Math.max(sx, sz), line = new Float64Array(size), out = new Float64Array(size), v = new Int32Array(size), zs = new Float64Array(size + 1);
  for (let x = 0; x < sx; x++) {
    for (let z = 0; z < sz; z++) line[z] = f[z * sx + x];
    edt1(line, sz, out, v, zs);
    for (let z = 0; z < sz; z++) f[z * sx + x] = out[z];
  }
  for (let z = 0; z < sz; z++) {
    for (let x = 0; x < sx; x++) line[x] = f[z * sx + x];
    edt1(line, sx, out, v, zs);
    for (let x = 0; x < sx; x++) clearance[z * sx + x] = Math.sqrt(out[x]);
  }
  return { floor, clearance };
}

function bfsHeavy(map, heavy, seeds, radius) {
  const { sx, sz } = map, N = sx * sz;
  const steps = new Int32Array(N).fill(-1), queue = new Int32Array(N);
  let head = 0, tail = 0;
  for (const i of seeds) if (steps[i] < 0 && heavy.clearance[i] >= radius) { steps[i] = 0; queue[tail++] = i; }
  while (head < tail) {
    const i = queue[head++], x = i % sx, z = (i - x) / sx;
    for (let d = 0; d < 4; d++) {
      const nx = x + (d === 0) - (d === 1), nz = z + (d === 2) - (d === 3);
      if (nx < 0 || nz < 0 || nx >= sx || nz >= sz) continue;
      const j = nz * sx + nx;
      if (steps[j] >= 0 || heavy.clearance[j] < radius || Math.abs(heavy.floor[j] - heavy.floor[i]) > 1) continue;
      steps[j] = steps[i] + 1; queue[tail++] = j;
    }
  }
  return steps;
}

/**
 * Walkability of the whole map: for every spawn rectangle whether infantry and
 * heavy units reach its post, and for every lane its narrowest clearance.
 */
export function walkabilityReport(map, { radius = HEAVY_RADIUS } = {}) {
  const { sx, meta } = map;
  const levels = standingLevels(map), heavy = heavyGround(map);
  const spawns = [], lanes = [];
  for (const line of meta.invasion.lines) {
    const { post } = line, px = Math.floor(post.x), pz = Math.floor(post.z);
    const pi = pz * sx + px, seeds = [];
    for (let n = levels.start[pi]; n < levels.start[pi + 1]; n++) if (Math.abs(levels.ys[n] - post.y) < 2) seeds.push(n);
    const foot = bfsLevels(map, levels, seeds);
    const heavySeeds = [];
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) heavySeeds.push(pi + dz * sx + dx);
    const big = bfsHeavy(map, heavy, heavySeeds, radius);
    for (const r of line.spawns) {
      let cells = 0, reached = 0, steps = Infinity, heavySteps = Infinity;
      for (let z = r.z; z < r.z + r.d; z++) {
        for (let x = r.x; x < r.x + r.w; x++) {
          const i = z * sx + x;
          cells++;
          let best = Infinity;
          for (let n = levels.start[i]; n < levels.start[i + 1]; n++) if (foot[n] >= 0) best = Math.min(best, foot[n]);
          if (best < Infinity) { reached++; steps = Math.min(steps, best); }
          if (big[i] >= 0) heavySteps = Math.min(heavySteps, big[i]);
        }
      }
      spawns.push({ line: line.n, name: line.name, side: r.side, reached: reached / cells,
        infantry: reached / cells >= 0.95, steps: Number.isFinite(steps) ? steps : -1,
        heavy: Number.isFinite(heavySteps), heavySteps: Number.isFinite(heavySteps) ? heavySteps : -1 });
    }
  }
  for (const sector of LONGWATCH_SECTORS) {
    for (const lane of sector.lanes) {
      let min = Infinity, at = null, step = 0, last = null;
      for (let k = 1; k < lane.points.length; k++) {
        const [ax, az] = lane.points[k - 1], [bx, bz] = lane.points[k], n = Math.ceil(Math.hypot(bx - ax, bz - az));
        for (let j = 0; j <= n; j++) {
          const x = Math.floor(ax + (bx - ax) * j / n), z = Math.floor(az + (bz - az) * j / n);
          if (x < 16 || x > sx - 17) { last = null; continue; }
          const i = z * sx + x;
          if (heavy.clearance[i] < min) { min = heavy.clearance[i]; at = [x, z]; }
          if (last != null) step = Math.max(step, Math.abs(heavy.floor[i] - heavy.floor[last]));
          last = i;
        }
      }
      lanes.push({ sector: sector.id, id: lane.id, clearance: Math.round(min * 10) / 10, at, maxStep: step, ok: min >= radius && step <= 1 });
    }
  }
  return { spawns, lanes, ok: spawns.every(s => s.infantry && s.heavy) && lanes.every(l => l.ok) };
}

export function printWalkability(report, log = console.log) {
  for (const s of report.spawns) {
    log(`  line ${s.line} ${s.name.padEnd(14)} ${s.side.padEnd(6)}  infantry ${s.infantry ? 'PASS' : 'FAIL'} ${String(s.steps).padStart(4)} m ${(s.reached * 100).toFixed(0).padStart(3)}%   heavy r${HEAVY_RADIUS} ${s.heavy ? 'PASS' : 'FAIL'} ${String(s.heavySteps).padStart(4)} m`);
  }
  for (const l of report.lanes) {
    log(`  lane ${l.sector.padEnd(10)} ${l.id.padEnd(6)}  ${l.ok ? 'PASS' : 'FAIL'}  clearance ${String(l.clearance).padStart(4)} m at ${l.at ? l.at.join(',') : '-'}  max step ${l.maxStep}`);
  }
}

// --------------------------------------------------------------- rendering

const COLOURS = new Map(Object.entries({
  GRASS: '#5d7f3a', DIRT: '#7a5c3e', STONE: '#7d7f80', SAND: '#c9b383', WOOD: '#5b4128', LEAVES: '#3f6b2a',
  CONCRETE: '#9d9b95', METAL: '#6f7b86', ACCENT: '#c9772e', PLANK: '#9b7a4d', GLASS: '#9cc3cc', PALE: '#ddd8c6',
  RUST: '#8a4a2c', BRICK: '#9a4b39', ASPHALT: '#4a4c50', ROOF: '#55565e', BUS_YELLOW: '#e0b020',
  DUST_SANDSTONE: '#cdbb8f', DUST_PLASTER: '#d8c9a6', DUST_ROCK: '#8e7a62',
  MEADOW: '#6c8a3f', DRY_GRASS: '#9a9a4e', FIELD_WHEAT: '#c8aa4f', MUD: '#5e4a35', SCORCHED_EARTH: '#3f3632',
  GRAVEL: '#8f8a82', PINE_NEEDLES: '#5a5a35', PINE_LEAVES: '#26482c', BIRCH_LOG: '#d0cec4',
  WHITE_PLASTER: '#e6e0d2', TERRACOTTA_ROOF: '#b3562f', COBBLE_WALL: '#8b8880', TIMBER: '#6b4f31',
  CORRUGATED_STEEL: '#7c8a93', SOOT_BRICK: '#4a3a35', MOLTEN: '#ff6a1f', MC_COBBLE: '#9a958b',
  MC_GLOWSTONE: '#ffe27a', MC_WATER: '#3d6f8f', BEDROCK: '#222222',
  BAILEY_TURF: '#6f8540', BAILEY_STRAW: '#b7a35a', BAILEY_EARTH: '#8a6c48', BAILEY_GRAVEL: '#a49b8b',
}).map(([name, hex]) => [B[name], [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)]]));

function groundImage(map, x0, z0, x1, z1, scale) {
  const { sy, get } = map, w = (x1 - x0) * scale, h = (z1 - z0) * scale;
  const rgb = new Uint8Array(w * h * 3);
  const top = (x, z) => {
    for (let y = sy - 1; y >= 0; y--) { const id = get(x, y, z); if (id !== B.AIR) return [y, id]; }
    return [0, B.AIR];
  };
  const cache = new Map();
  const at = (x, z) => {
    const key = z * 4096 + x;
    let hit = cache.get(key);
    if (!hit) cache.set(key, hit = top(x, z));
    return hit;
  };
  for (let z = z0; z < z1; z++) {
    for (let x = x0; x < x1; x++) {
      const [y, id] = at(x, z);
      const [hw] = at(Math.max(0, x - 1), z), [hn] = at(x, Math.max(0, z - 1));
      let shade = 0.88 + 0.07 * ((y - hw) + (y - hn)) + (y - 34) * 0.006;
      let c = COLOURS.get(id) ?? [200, 0, 200];
      if (id === B.MC_WATER) {
        let bed = y;
        while (bed > 0 && get(x, bed, z) === B.MC_WATER) bed--;
        shade = 1.05 - (y - bed) * 0.05;
      }
      shade = Math.max(0.35, Math.min(1.35, shade));
      for (let py = 0; py < scale; py++) {
        let o = (((z - z0) * scale + py) * w + (x - x0) * scale) * 3;
        for (let px = 0; px < scale; px++) {
          rgb[o++] = Math.min(255, c[0] * shade); rgb[o++] = Math.min(255, c[1] * shade); rgb[o++] = Math.min(255, c[2] * shade);
        }
      }
    }
  }
  return { w, h, rgb };
}

// 3 x 5 glyphs for labels, one hex digit (3 bits) per row.
const FONT = {
  A: '25755', B: '65656', C: '34443', D: '65556', E: '74647', F: '74644', G: '34553', H: '55755',
  I: '72227', J: '11152', K: '55655', L: '44447', M: '57755', N: '65555', O: '25552', P: '65644',
  Q: '25563', R: '65655', S: '34216', T: '72222', U: '55557', V: '55552', W: '55775', X: '55255',
  Y: '55222', Z: '71247', 0: '75557', 1: '26227', 2: '71747', 3: '71717', 4: '55711', 5: '74717',
  6: '74757', 7: '71111', 8: '75757', 9: '75717', '-': '00700', ' ': '00000',
};

function overlay(img, map, x0, z0, scale, sectorId) {
  const { w, h, rgb } = img, { meta } = map;
  const put = (px, py, c) => {
    if (px < 0 || py < 0 || px >= w || py >= h) return;
    const o = (Math.floor(py) * w + Math.floor(px)) * 3;
    rgb[o] = c[0]; rgb[o + 1] = c[1]; rgb[o + 2] = c[2];
  };
  const P = (x, z) => [(x - x0) * scale, (z - z0) * scale];
  const seg = (ax, az, bx, bz, c, dash = 0) => {
    const [a0, a1] = P(ax, az), [b0, b1] = P(bx, bz), n = Math.ceil(Math.hypot(b0 - a0, b1 - a1)) || 1;
    for (let k = 0; k <= n; k++) {
      if (dash && Math.floor(k / dash) & 1) continue;
      put(a0 + (b0 - a0) * k / n, a1 + (b1 - a1) * k / n, c);
    }
  };
  const rect = (ax, az, bx, bz, c, dash = 0) => {
    seg(ax, az, bx, az, c, dash); seg(bx, az, bx, bz, c, dash); seg(bx, bz, ax, bz, c, dash); seg(ax, bz, ax, az, c, dash);
  };
  const ring = (x, z, r, c) => {
    for (let k = 0; k < 360; k++) {
      const a = k * Math.PI / 180, [px, py] = P(x + Math.cos(a) * r, z + Math.sin(a) * r);
      put(px, py, c); put(px + 1, py, c);
    }
  };
  const dot = (x, z, r, c) => {
    const [px, py] = P(x, z);
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dy * dy <= r * r) put(px + dx, py + dy, c);
  };
  const text = (x, z, str, c, size) => {
    let [px, py] = P(x, z);
    for (const ch of str.toUpperCase().replace(/Ü/g, 'U')) {
      const rows = FONT[ch] ?? FONT[' '];
      for (let ry = 0; ry < 5; ry++) {
        const bits = parseInt(rows[ry], 16);
        for (let rx = 0; rx < 3; rx++) {
          if (!(bits & (4 >> rx))) continue;
          for (let sy = 0; sy < size; sy++) for (let sx = 0; sx < size; sx++) put(px + rx * size + sx, py + ry * size + sy, c);
        }
      }
      px += 4 * size;
    }
  };
  const size = Math.max(2, Math.round(scale * 0.8));
  for (const sector of LONGWATCH_SECTORS) {
    if (sector.bounds.x0 > 0) seg(sector.bounds.x0, 0, sector.bounds.x0, map.sz, [255, 255, 255], 3);
    for (const lane of sector.lanes) {
      for (let k = 1; k < lane.points.length; k++) seg(...lane.points[k - 1], ...lane.points[k], [235, 235, 235], 6);
    }
    text(sector.bounds.x0 + 4, sectorId ? 3 : 2, sector.id, [255, 255, 255], size);
  }
  for (const line of meta.invasion.lines) {
    const b = line.buildZone;
    rect(b.x0, b.z0, b.x1 + 1, b.z1 + 1, [40, 225, 235], 8);
    ring(line.post.x, line.post.z, line.post.radius, [255, 220, 40]);
    dot(line.post.x, line.post.z, scale, [255, 220, 40]);
    text(line.post.x - 2, line.post.z - line.post.radius - 7, `${line.n}${line.flag}`, [255, 220, 40], size);
    for (const r of line.spawns) {
      rect(r.x, r.z, r.x + r.w, r.z + r.d, [255, 60, 50]);
      text(r.x + 2, r.z + 2, r.side[0], [255, 60, 50], size);
    }
    for (const d of line.deploy) dot(d.x, d.z, Math.max(2, scale - 1), [70, 230, 90]);
    for (const p of line.vehiclePads) {
      const r = p.type === 'helicopter' ? 7 : 4.5;
      rect(p.x - r, p.z - r, p.x + r, p.z + r, [240, 70, 230]);
      text(p.x - 1, p.z - 2, ({ tank: 'T', jeep: 'J', jeep_at: 'A', helicopter: 'H' })[p.type] ?? '-', [240, 70, 230], size);
    }
  }
  for (const b of Object.values(meta.conquest.bases)) {
    ring(b.x, b.z, b.radius, [90, 140, 255]);
    for (const s of b.spawns) dot(s.x, s.z, Math.max(2, scale - 1), [90, 140, 255]);
  }
  for (const v of meta.conquest.vehicleSpawns) {
    const r = v.type === 'helicopter' ? 7 : 4.5;
    rect(v.x - r, v.z - r, v.x + r, v.z + r, [90, 140, 255]);
  }
  const f = meta.invasion.forge;
  rect(f.x0, f.z0, f.x1, f.z1, [255, 140, 40], 5);
}

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  let c = 0xffffffff;
  for (let i = 4; i < 8 + data.length; i++) c = CRC[(c ^ out[i]) & 255] ^ (c >>> 8);
  out.writeUInt32BE((c ^ 0xffffffff) >>> 0, 8 + data.length);
  return out;
}
export function encodePng({ w, h, rgb }) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) Buffer.from(rgb.buffer, rgb.byteOffset + y * w * 3, w * 3).copy(raw, y * (w * 3 + 1) + 1);
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

export function renderPreview(map, { sector = null, scale = null, clean = false } = {}) {
  let x0 = 0, x1 = map.sx;
  if (sector) {
    const s = LONGWATCH_SECTORS.find(x => x.id === sector);
    if (!s) throw new Error(`unknown sector ${sector}; one of ${LONGWATCH_SECTORS.map(x => x.id).join(', ')}`);
    x0 = Math.max(0, s.bounds.x0 - 6); x1 = Math.min(map.sx, s.bounds.x1 + 6);
  }
  const px = scale ?? (sector ? 5 : 2);
  const img = groundImage(map, x0, 0, x1, map.sz, px);
  if (!clean) overlay(img, map, x0, 0, px, sector);
  return encodePng(img);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const opt = (name) => { const k = args.indexOf(name); return k >= 0 ? args[k + 1] : null; };
  const sector = opt('--sector');
  const out = resolve(opt('--out') ?? `longwatch${sector ? `-${sector}` : ''}.png`);
  const scale = opt('--scale') ? Math.max(1, parseInt(opt('--scale'), 10)) : null;
  const map = loadLongwatch();
  console.log(`generated in ${map.generateMs} ms`);
  writeFileSync(out, renderPreview(map, { sector, scale, clean: args.includes('--clean') }));
  console.log(`wrote ${out}`);
  if (!args.includes('--no-walk')) {
    const t0 = performance.now();
    const report = walkabilityReport(map);
    printWalkability(report);
    console.log(`walkability ${report.ok ? 'PASS' : 'FAIL'} (${Math.round(performance.now() - t0)} ms)`);
    process.exitCode = report.ok ? 0 : 1;
  }
}
