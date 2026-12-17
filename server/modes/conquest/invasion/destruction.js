// Large-scale destruction of an Invasion match: heavy blasts dig craters and
// scorch the ground, big units flatten trees, hedges and fences as they walk,
// big wrecks blow a hole where they come down, and map buildings that lost
// their footing are handed to the engine's structural collapse. Titanic units leave a climbable
// voxel heap of their wreckage (RUBBLE_RULES).
// InvasionPolicy calls reset() per match and tick(dt) in seconds while the match is live.
// Extra inv_fx kinds: ['crater', x, y, z, radius], ['crush', x, y, z, 0 leaf|1 wood|2 stone],
// ['collapse', x, y, z, size], ['rubble', x, ground, z, radius, height, buildMs].
import {
  AIR, ASPHALT, BAILEY_EARTH, BAILEY_GRAVEL, BAILEY_STRAW, BAILEY_TURF, BEDROCK, BIRCH_LOG, BRICK, MC_COBBLE, COBBLE_WALL, DIRT, DRY_GRASS, DUST_CRATE, DUST_WOOD, FIELD_WHEAT, FLUID_BLOCKS,
  CONCRETE, CORRUGATED_STEEL, GRASS, GRAVEL, LEAVES, MC_GOLD, MC_LEAVES, MC_LOG, MEADOW, METAL, MOLTEN, MUD, PALE, PINE_LEAVES, PINE_NEEDLES, PLANK, RUST, SAND,
  SCORCHED_EARTH, SOOT_BRICK, STONE, STRUCTURE_GROUND, TIMBER, WHITE_PLASTER, WOOD, isSolidBlock,
} from '../../../../shared/world/blocks.js';
import { mulberry32 } from '../../../../shared/noise.js';
import { rubbleMoundShape } from '../../../../shared/world/voxel-shapes.js';
import { MAX_CHIPPED_CELLS } from '../../../sim/damage-surfaces.js';
import { pack } from '../../../sim/structure-field.js';

export const DESTRUCTION_RULES = Object.freeze({
  /** Voxel writes per tick, over all of this module's work (one crater may finish past it). */
  editsPerTick: 260,
  crater: Object.freeze({
    minBlast: 3.5, maxRadius: 7, maxDepth: 3, perSecond: 4, burst: 10, perMatch: 1500,
    perTick: 3, queue: 48, mergeMs: 2500, postClear: 5,
    /** Masonry knocked out of walls per blast, by crater depth. */
    masonry: Object.freeze([0, 14, 32, 60]),
  }),
  trample: Object.freeze({ minRadius: 0.75, everyMs: 240, unitsPerTick: 8, treesPerTick: 2, editsPerUnit: 70, fxPerTick: 5 }),
  building: Object.freeze({
    queue: 16, everyMs: 160, delayMs: 700, maxCells: 7000, maxSide: 48, standing: 0.55, minBase: 8, gutted: 0.42,
    tower: Object.freeze({ height: 12, width: 10, minBase: 3, standing: 0.6 }), chunkCap: 12, gapMs: 900,
  }),
  wreck: Object.freeze({ minRadius: 0.75, minHeight: 2.6 }),
  boss: Object.freeze({ chain: 7, everyMs: 550, radius: 2.6, finalAtMs: 4400, finalRadius: 7 }),
});
const RULES = DESTRUCTION_RULES;

const FOLIAGE = new Set([LEAVES, PINE_LEAVES, MC_LEAVES]);
const TRUNK = new Set([WOOD, BIRCH_LOG, MC_LOG]);
const FENCE = new Set([WOOD, BIRCH_LOG, PLANK, TIMBER, DUST_WOOD, DUST_CRATE]);
const LOW_WALL = new Set([COBBLE_WALL, BRICK, PALE, WHITE_PLASTER]);
const SOIL = new Set([GRASS, DIRT, SAND, MEADOW, DRY_GRASS, FIELD_WHEAT, MUD, GRAVEL, PINE_NEEDLES]);
const DIGGABLE = new Set([...SOIL, SCORCHED_EARTH]);
/** Blast keys that move no earth. */
const SOFT_BLAST = /pulse|bubble|smoke|flash|sensor|molotov|bolt|arc|flame|bell/i;

/** Yard and road surfaces: ground to this module, or every house on a street would be one building. */
const PAVED = new Set([ASPHALT, MC_COBBLE, BAILEY_TURF, BAILEY_STRAW, BAILEY_EARTH, BAILEY_GRAVEL]);
const solid = id => id !== AIR && isSolidBlock(id);
const isGround = id => solid(id) && (STRUCTURE_GROUND.has(id) || PAVED.has(id));
const isBuilding = id => solid(id) && !STRUCTURE_GROUND.has(id) && !PAVED.has(id) && !FOLIAGE.has(id);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const colKey = (x, z) => x + z * 4096;
const round1 = n => Math.round(n * 10) / 10;

/** Crater of a blast with damage radius `radius`: { radius, depth }, or null for a light one. */
export function craterFor(radius) {
  const rules = RULES.crater;
  if (!(radius >= rules.minBlast)) return null;
  return {
    radius: clamp((radius - 2) * 0.55, 1.5, rules.maxRadius),
    depth: radius >= 10 ? 3 : radius >= 7.5 ? 2 : 1,
  };
}

/** True for units that crush scenery and leave a wreck. */
export function isLargeUnit(def) {
  return !!def && (def.boss === true || def.radius >= RULES.wreck.minRadius || def.height >= RULES.wreck.minHeight);
}

// --- titan rubble ----------------------------------------------------------
// A big unit stays on the field as a voxel heap of its own plating. The mound rises in
// one-block steps (neighbouring columns differ by at most one, so soldiers climb it and
// the flow fields cross it); chunks, ribs or spires stick out of it off the lanes.

/** Bone ceramic, gunmetal, burnt brass. */
const RUBBLE_FAMILIES = Object.freeze([
  Object.freeze([WHITE_PLASTER, WHITE_PLASTER, WHITE_PLASTER, PALE]),
  Object.freeze([CORRUGATED_STEEL, CORRUGATED_STEEL, SOOT_BRICK]),
  Object.freeze([RUST, RUST, RUST, RUST, MC_GOLD]),
]);
const RING = Object.freeze([[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]]);

export const RUBBLE_RULES = Object.freeze({
  /** Voxel writes per tick over all heaps together. */
  editsPerTick: 120,
  perMatch: 110000,
  /** Heaps waiting or building at once; a death beyond that leaves none. */
  active: 12,
  /** No column grows further than this above the ground its first heap found. */
  maxRise: 14,
  headroom: 4,
  shapes: 6000,
  clear: Object.freeze({ post: 7, deploy: 3, pad: 5, structure: 2, lane: 4.5 }),
  /**
   * Per unit: half extents rx (across) and rz (along the body), mound height h, build time ms. The heap
   * starts when the client's death pose ends (`pose`, DEATH_S in public/js/invasion/units/view.js) and
   * never before `delay`, so the wreck's craters are dug first.
   */
  units: Object.freeze({
    sexton: Object.freeze({ rx: 2.5, rz: 2.8, h: 2.2, pose: 1750, delay: 650, ms: 1100, mix: [5, 4, 1], spikes: 3, reach: 3, debris: 12 }),
    censer: Object.freeze({ rx: 1.8, rz: 2.1, h: 1.6, pose: 1600, delay: 650, ms: 900, mix: [4, 5, 1], spikes: 2, reach: 2.5, debris: 8 }),
    stilt: Object.freeze({ rx: 3, rz: 5, h: 3.2, pose: 1750, delay: 650, ms: 1500, mix: [5, 4, 2], spikes: 6, reach: 4.5, debris: 24, kind: 'legs' }),
    plowshare: Object.freeze({ rx: 3.3, rz: 4.1, h: 2.7, pose: 1700, delay: 650, ms: 1300, mix: [3, 6, 1], spikes: 4, reach: 3.5, debris: 20, kind: 'blade' }),
    abbot: Object.freeze({ rx: 3.7, rz: 4.3, h: 3.2, pose: 1600, delay: 650, ms: 1500, mix: [5, 4, 2], spikes: 7, reach: 4, debris: 28 }),
    organist: Object.freeze({ rx: 4.2, rz: 4.6, h: 3.5, pose: 2300, delay: 650, ms: 1600, mix: [4, 4, 3], spikes: 4, reach: 3.5, debris: 32, kind: 'pipes' }),
    ark: Object.freeze({ rx: 5, rz: 7.2, h: 4.2, pose: 2400, delay: 650, ms: 1900, mix: [6, 4, 1], spikes: 5, reach: 4, debris: 44, kind: 'ribs' }),
    seraph: Object.freeze({ rx: 3.6, rz: 3.6, h: 2.5, pose: 1500, delay: 650, ms: 1300, mix: [6, 3, 2], spikes: 3, reach: 3, debris: 24, kind: 'wings' }),
    basilica: Object.freeze({ rx: 7.5, rz: 11.5, h: 6.5, pose: 5600, delay: 1450, ms: 2500, mix: [5, 5, 2], spikes: 16, reach: 5.5, debris: 150, kind: 'hulk' }),
    cathedral: Object.freeze({ rx: 14, rz: 18, h: 11, pose: 6000, delay: 1450, ms: 2900, mix: [6, 4, 2], spikes: 30, reach: 6.5, debris: 260, kind: 'ruins' }),
  }),
});

function hash01(x, y, z, seed) {
  let h = (Math.imul(x, 0x9E3779B1) ^ Math.imul(y, 0xC2B2AE35) ^ Math.imul(z, 0x85EBCA6B) ^ seed) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x27D4EB2F) >>> 0;
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

function segmentDistance(px, pz, [ax, az], [bx, bz]) {
  const dx = bx - ax, dz = bz - az, t = clamp(((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
}

function createRubble(policy, { block, owned, fx }) {
  const engine = policy.engine, rules = RUBBLE_RULES;
  let jobs = [], cells = new Set(), ground = new Map(), shapes = 0;
  const stats = { heaps: 0, voxels: 0, skipped: 0 };
  const open = id => !solid(id) || FOLIAGE.has(id);

  /** Everything alive around (x, z) that a heap must neither bury nor wall in. */
  function bodiesNear(x, z, reach) {
    const out = [];
    const add = (b, r) => { if (Math.abs(b.x - x) < reach && Math.abs(b.z - z) < reach) out.push({ x: b.x, y: b.y, z: b.z, r }); };
    for (const p of engine.entities?.values() ?? []) if (p.state === 'alive') add(p, 1.2);
    for (const u of policy.units?.units.values() ?? []) add(u, u.def.radius + 0.6);
    for (const v of engine.vehicles?.vehicles?.values() ?? []) add(v, 3.5);
    return out;
  }

  /** Highest feet level a column may reach: a cone of one-block steps around every body. */
  function bodyCap(bodies, x, z) {
    let cap = Infinity;
    for (const b of bodies) {
      cap = Math.min(cap, Math.floor(b.y + 0.05) + Math.max(0, Math.floor(Math.max(Math.abs(x + 0.5 - b.x), Math.abs(z + 0.5 - b.z)) - b.r)));
    }
    return cap;
  }

  function keepFree(x, z) {
    const c = rules.clear, px = x + 0.5, pz = z + 0.5;
    for (const line of policy.layout?.lines ?? []) {
      const post = line.post;
      if (post && (px - post.x) ** 2 + (pz - post.z) ** 2 < c.post ** 2) return true;
      for (const p of line.deploy ?? []) if ((px - p.x) ** 2 + (pz - p.z) ** 2 < c.deploy ** 2) return true;
      for (const p of line.vehiclePads ?? []) if ((px - p.x) ** 2 + (pz - p.z) ** 2 < c.pad ** 2) return true;
    }
    return false;
  }

  function structureColumns(job, reach) {
    const out = new Set(), m = rules.clear.structure;
    for (const s of policy.structures?.near?.(job.x, job.z, reach + 10) ?? []) {
      for (const [x, , z] of s.cells ?? []) {
        for (let dz = -m; dz <= m; dz++) for (let dx = -m; dx <= m; dx++) out.add(colKey(x + dx, z + dz));
      }
    }
    return out;
  }

  function nearLane(x, z) {
    for (const line of policy.layout?.lines ?? []) {
      for (const lane of line.lanes ?? []) {
        const pts = lane.points ?? [];
        for (let i = 1; i < pts.length; i++) if (segmentDistance(x + 0.5, z + 0.5, pts[i - 1], pts[i]) < rules.clear.lane) return true;
      }
    }
    return false;
  }

  function material(job, x, y, z, family = -1) {
    let f = family;
    if (f < 0) {
      const mix = job.p.mix, r = hash01(x >> 1, y >> 1, z >> 1, job.seed) * (mix[0] + mix[1] + mix[2]);
      f = r < mix[0] ? 0 : r < mix[0] + mix[1] ? 1 : 2;
    }
    const list = RUBBLE_FAMILIES[f];
    return list[Math.floor(hash01(x, y, z, job.seed ^ 0x5bd1) * list.length)];
  }

  /** Lay out the heap on the ground as it is now: [x, y, z, block, shape tier, order] in the order it grows. */
  function plan(job) {
    const p = job.p, cos = Math.cos(job.yaw), sin = Math.sin(job.yaw);
    const reach = Math.ceil(Math.max(p.rx, p.rz) * 1.85) + 2, W = reach * 2 + 1;
    const x0 = Math.floor(job.x) - reach, z0 = Math.floor(job.z) - reach;
    const floor = new Int16Array(W * W), top = new Int16Array(W * W), free = new Uint8Array(W * W);
    const built = structureColumns(job, reach), bodies = bodiesNear(job.x, job.z, reach + 6);
    const sy = engine.world.dimensions?.sy ?? 96;
    const out = [], taken = new Set();
    for (let j = 0; j < W; j++) {
      for (let i = 0; i < W; i++) {
        const x = x0 + i, z = z0 + j, k = j * W + i;
        let y = Math.min(sy - 2, job.gy + 6);
        if (!open(block(x, y, z))) {
          // A wall or a house: nothing is piled here, and it holds nothing down.
          while (y < sy - 2 && y < job.gy + 30 && !open(block(x, y, z))) y++;
          floor[k] = top[k] = y;
          continue;
        }
        while (y > Math.max(1, job.gy - 10) && open(block(x, y - 1, z)) && !FLUID_BLOCKS.has(block(x, y - 1, z))) y--;
        floor[k] = top[k] = y;
        const below = block(x, y - 1, z);
        if (open(below) || FLUID_BLOCKS.has(below) || FLUID_BLOCKS.has(block(x, y, z))) continue;
        if (i === 0 || j === 0 || i === W - 1 || j === W - 1 || keepFree(x, z) || built.has(colKey(x, z))) continue;
        free[k] = 1;
        const dx = x + 0.5 - job.x, dz = z + 0.5 - job.z;
        const lx = dx * cos - dz * sin, lz = dx * sin + dz * cos;
        const d = Math.hypot(lx / p.rx, lz / p.rz) * (0.8 + hash01(x >> 2, 1, z >> 2, job.seed) * 0.42);
        if (d >= 1.12) continue;
        let add = Math.round(p.h * (1 - Math.min(1, d) ** 1.5) + hash01(x, 0, z, job.seed) * 1.3 - 0.35);
        add = Math.min(add, (ground.get(colKey(x, z)) ?? y) + rules.maxRise - y, bodyCap(bodies, x, z) - y);
        // Under a roof or a bridge the heap leaves room to walk.
        for (let s = 0, end = add + rules.headroom; s < end; s++) {
          if (!open(block(x, y + s, z))) { add = s - rules.headroom; break; }
        }
        top[k] = y + Math.max(0, add);
      }
    }
    // One-block steps: no column stands more than one above any of its eight neighbours.
    for (let pass = 0, changed = true; changed && pass < 8; pass++) {
      changed = false;
      for (let dir = 0; dir < 2; dir++) {
        for (let q = 0; q < W * W; q++) {
          const k = dir ? W * W - 1 - q : q;
          if (!free[k] || top[k] <= floor[k]) continue;
          let lim = top[k];
          for (const [di, dj] of RING) lim = Math.min(lim, top[k + dj * W + di] + 1);
          lim = Math.max(lim, floor[k]);
          if (lim < top[k]) { top[k] = lim; changed = true; }
        }
      }
    }
    let peak = 0;
    for (let k = 0; k < W * W; k++) {
      if (!free[k] || top[k] <= floor[k]) continue;
      const x = x0 + k % W, z = z0 + Math.floor(k / W);
      const d = Math.hypot(x + 0.5 - job.x, z + 0.5 - job.z) / Math.max(p.rx, p.rz);
      peak = Math.max(peak, top[k] - job.gy);
      for (let y = floor[k]; y < top[k]; y++) {
        const ragged = y === top[k] - 1 && hash01(x, y, z, job.seed ^ 0x99) < 0.4;
        out.push([x, y, z, material(job, x, y, z), ragged ? (hash01(z, y, x, job.seed) < 0.5 ? 2 : 3) : 0,
          y - job.gy + d * 2 + hash01(x, y, z, job.seed ^ 0x33) * 1.2]);
      }
    }
    const column = (lx, lz) => {
      const x = Math.floor(job.x + lx * cos + lz * sin), z = Math.floor(job.z - lx * sin + lz * cos);
      const i = x - x0, j = z - z0;
      return i < 0 || j < 0 || i >= W || j >= W ? -1 : j * W + i;
    };
    // Scattered debris: single blocks on open ground around the mound.
    for (let n = 0; n < p.debris; n++) {
      const a = hash01(n, 1, 0, job.seed) * Math.PI * 2, rr = 0.85 + hash01(n, 2, 0, job.seed) ** 1.4 * 0.95;
      const k = column(Math.cos(a) * p.rx * rr, Math.sin(a) * p.rz * rr);
      if (k < 0 || !free[k] || top[k] !== floor[k]) continue;
      const x = x0 + k % W, z = z0 + Math.floor(k / W), y = floor[k];
      if (y + 1 > bodyCap(bodies, x, z)) continue;
      top[k] = y + 1;
      out.push([x, y, z, material(job, x, y, z), hash01(n, 3, 0, job.seed) < 0.7 ? 2 : 0, p.h * 0.6 + hash01(n, 4, 0, job.seed) * 4]);
    }

    // Chunks sticking out of the mound, in the unit's own frame. They stay off the lanes unless high overhead.
    const laneAt = new Map();
    const put = (x, y, z, family, order) => {
      const i = x - x0, j = z - z0;
      if (i < 0 || j < 0 || i >= W || j >= W || y < 1 || y > sy - 3) return;
      const k = j * W + i, key = pack(x, y, z);
      if (!free[k] || y < top[k] || taken.has(key) || !open(block(x, y, z)) || y + 1 > bodyCap(bodies, x, z)) return;
      if (y < top[k] + 4) {
        let lane = laneAt.get(k);
        if (lane === undefined) laneAt.set(k, lane = nearLane(x, z));
        if (lane) return;
      }
      taken.add(key);
      out.push([x, y, z, material(job, x, y, z, family), 0, 1000 + order]);
    };
    const world = (lx, lz) => [job.x + lx * cos + lz * sin, job.z - lx * sin + lz * cos];
    const surface = (lx, lz) => { const k = column(lx, lz); return k < 0 ? job.gy : top[k]; };
    /** A face-connected run of cells from (lx, y, lz) along the local direction (ax, ay, az). */
    const beam = (lx, y, lz, ax, ay, az, length, family) => {
      const norm = Math.hypot(ax, ay, az);
      let last = null;
      for (let s = 0; s <= length; s += 0.4) {
        const [wx, wz] = world(lx + ax / norm * s, lz + az / norm * s);
        const cell = [Math.floor(wx), Math.floor(y + ay / norm * s), Math.floor(wz)];
        if (!last) { put(...cell, family, s); last = cell; continue; }
        for (const axis of [1, 0, 2]) {
          while (last[axis] !== cell[axis]) {
            last[axis] += Math.sign(cell[axis] - last[axis]);
            put(...last, family, s);
          }
        }
      }
    };
    const stand = (lx, lz, sink = 1) => surface(lx, lz) - sink;
    for (let n = 0; n < p.spikes; n++) {
      const a = hash01(n, 5, 0, job.seed) * Math.PI * 2, rr = 0.2 + hash01(n, 6, 0, job.seed) * 0.62;
      const lx = Math.cos(a) * p.rx * rr, lz = Math.sin(a) * p.rz * rr, f = hash01(n, 7, 0, job.seed);
      beam(lx, surface(lx, lz), lz, Math.cos(a) * 0.75, 0.7 + hash01(n, 8, 0, job.seed) * 0.8, Math.sin(a) * 0.75,
        2 + hash01(n, 9, 0, job.seed) * (p.reach - 2), f < 0.45 ? 1 : f < 0.8 ? 0 : 2);
    }
    switch (p.kind) {
      case 'legs':
        for (const [a, len] of [[-0.75, 7], [0.7, 6], [2.6, 5.5]]) {
          const lx = Math.sin(a) * 1.2, lz = Math.cos(a) * 1.2, y = stand(lx, lz);
          beam(lx, y, lz, Math.sin(a), 0.62, Math.cos(a), len, 1);
          beam(lx + 0.6, y, lz, Math.sin(a), 0.62, Math.cos(a), len - 1.5, 2);
        }
        break;
      case 'blade':
        for (let v = -2; v <= 2; v++) beam(v, stand(v, -p.rz * 0.5), -p.rz * 0.5, 0, 1, 0.45, 3.6, Math.abs(v) === 2 ? 2 : 1);
        break;
      case 'pipes':
        [2.5, 4, 5.5, 7, 4.5, 3.5, 2].forEach((len, n) => beam(n - 3, stand(n - 3, 0.5), 0.5, (n - 3) * 0.06, 1, 0.22, len, 2));
        break;
      case 'ribs':
        [-0.6, -0.2, 0.22, 0.6].forEach((t, n) => {
          const side = n & 1 ? -1 : 1, r = p.rx * 0.88, span = Math.PI * (0.55 + hash01(n, 10, 0, job.seed) * 0.35);
          for (let a = 0, last = null; a <= span; a += 0.12) {
            const lx = side * r * Math.cos(a), y = job.gy + 1 + r * 1.2 * Math.sin(a);
            if (last) beam(last[0], last[1], p.rz * t, lx - last[0], y - last[1], 0, Math.hypot(lx - last[0], y - last[1]), 0);
            last = [lx, y];
          }
        });
        break;
      case 'wings':
        for (const side of [-1, 1]) {
          for (let w = -1; w <= 1; w++) beam(side * 1.2, stand(side * 1.2, w), w, side, 0.55, 0.15, 4.8 - Math.abs(w), w ? 0 : 1);
        }
        break;
      case 'hulk':
        // Two burnt-out track frames, the organ pipes of the apse and the halo, half buried.
        for (const side of [-1, 1]) {
          for (let h = 0; h < 2; h++) beam(side * 5, stand(side * 5, -8, 0) + h, -8, 0, 0.04, 1, 15.5 - h * 3, 1);
        }
        [4, 6.5, 5.5, 3].forEach((len, n) => beam(n * 1.6 - 2.4, stand(n * 1.6 - 2.4, 9), 9, (n - 1.5) * 0.14, 1, 0.3, len, 2));
        for (let a = 0.2, last = null; a <= 2.5; a += 0.2) {
          const lx = Math.cos(a) * 4.2, y = surface(0, 5.5) - 1 + Math.sin(a) * 4.2;
          if (last) beam(last[0], last[1], 5.5, lx - last[0], y - last[1], 0.35, Math.hypot(lx - last[0], y - last[1]), 2);
          last = [lx, y];
        }
        break;
      case 'ruins': {
        // Spire fragments: tapering, leaning, brass at the tip.
        for (const [sx, sz, leanX, leanZ, len] of [[0, -7, 0.22, -0.4, 16], [-7, 6, -0.5, 0.3, 12], [8, 3, 0.6, 0.18, 10]]) {
          const y0 = stand(sx, sz, 2);
          for (let s = 0; s < len; s++) {
            const w = s < len * 0.4 ? 3 : s < len * 0.78 ? 2 : 1, family = s > len - 3 ? 2 : s % 5 === 3 ? 1 : 0;
            for (let u = 0; u < w; u++) for (let v = 0; v < w; v++) {
              const [wx, wz] = world(sx + leanX * s + u - (w - 1) / 2, sz + leanZ * s + v - (w - 1) / 2);
              put(Math.floor(wx), y0 + s, Math.floor(wz), family, s);
              if (s) {
                const [px, pz] = world(sx + leanX * (s - 1) + u - (w - 1) / 2, sz + leanZ * (s - 1) + v - (w - 1) / 2);
                put(Math.floor(px), y0 + s, Math.floor(pz), family, s);
                put(Math.floor(wx), y0 + s, Math.floor(pz), family, s);
              }
            }
          }
        }
        // Arches of the nave: two piers and what is left of the vault between them.
        for (const [ax, az, turn, span, height, whole] of [[-2, 11.5, 0.15, 9, 6, true], [10, -8, 1.25, 8, 5, false], [-10, -5, 2.2, 8, 5, true]]) {
          const dx = Math.cos(turn), dz = Math.sin(turn), r = span / 2;
          let springing = 0;
          for (const e of [-1, 1]) springing = Math.max(springing, surface(ax + dx * r * e, az + dz * r * e));
          springing += height;
          for (const e of whole ? [-1, 1] : [-1]) {
            for (const [ou, ov] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
              const lx = ax + dx * r * e + ou - 0.5, lz = az + dz * r * e + ov - 0.5, base = stand(lx, lz);
              beam(lx, base, lz, 0, 1, 0, springing - base, 0);
            }
          }
          for (let a = 0, last = null, end = whole ? Math.PI : Math.PI * 0.62; a <= end + 0.01; a += 0.1) {
            const t = -r * Math.cos(a), y = springing + r * 0.85 * Math.sin(a);
            if (last) for (const off of [0, 0.9]) {
              beam(ax + dx * last[0] - dz * off, last[1], az + dz * last[0] + dx * off, dx * (t - last[0]), y - last[1], dz * (t - last[0]),
                Math.hypot(t - last[0], y - last[1]), Math.abs(a - Math.PI / 2) < 0.16 ? 2 : 0);
            }
            last = [t, y];
          }
        }
        // Slabs of the hull half sunk into the slopes.
        for (let n = 0; n < 12; n++) {
          const a = hash01(n, 11, 0, job.seed) * Math.PI * 2, rr = 0.3 + hash01(n, 12, 0, job.seed) * 0.55;
          const cx = Math.cos(a) * p.rx * rr, cz = Math.sin(a) * p.rz * rr, family = n % 3 === 2 ? 1 : 0;
          const size = 3 + Math.floor(hash01(n, 13, 0, job.seed) * 3);
          for (let u = 0; u < size; u++) beam(cx + u, stand(cx + u, cz), cz, -Math.sin(a) * 0.25, 1, Math.cos(a) * 0.5, 2.5 + (u % 2) + hash01(n, u, 14, job.seed) * 2, family);
        }
        break;
      }
      default:
    }
    out.sort((a, b) => a[5] - b[5]);
    job.cells = out;
    job.peak = peak;
  }

  function write(job, cell, bodies) {
    const [x, y, z, id, tier] = cell, col = colKey(x, z);
    if (job.blocked.has(col) || stats.voxels >= rules.perMatch) return false;
    const now = block(x, y, z);
    if (!open(now)) return false;
    if (FLUID_BLOCKS.has(now) || owned(x, y, z) || y + 1 > bodyCap(bodies, x, z)) { job.blocked.add(col); return false; }
    // Nothing floats: a cell whose neighbours were skipped or shot away is skipped too.
    if (open(block(x, y - 1, z)) && open(block(x + 1, y, z)) && open(block(x - 1, y, z))
      && open(block(x, y, z + 1)) && open(block(x, y, z - 1)) && open(block(x, y + 1, z))) return false;
    const world = engine.world;
    let done = false;
    if (tier && world.fineDamage && shapes < rules.shapes && (world.shapeCount ?? 0) < MAX_CHIPPED_CELLS) {
      done = !!world.setShape(x, y, z, rubbleMoundShape(id, pack(x, y, z), tier));
      if (done) { engine.pushShapeDelta(x, y, z); shapes++; }
    }
    if (!done) {
      if (world.setBlock(x, y, z, id) === false) return false;
      engine.pushBlockDelta(x, y, z, id);
    }
    cells.add(pack(x, y, z));
    if (!ground.has(col)) ground.set(col, y);
    stats.voxels++;
    return true;
  }

  /** How long the dying unit is still a body on screen, from the kill. */
  function collapseMs(u, gy, p) {
    // Flyers fall first (the client drops them at 16 m/s2); a death staged alive (crash, the boss's kneel) is already over.
    if (u.def.nav === 'air' && u.y - gy > 0.3) return Math.min(4000, Math.sqrt(2 * (u.y - gy) / 16) * 1000 + 120);
    if (u.data?.mode === 'dying' || u.data?.mode === 'crash' || u.data?.crashing) return 0;
    return p.pose;
  }

  return {
    stats,
    get busy() { return jobs.length; },
    has: (x, y, z) => cells.has(pack(x, y, z)),
    leaves: def => !!rules.units[def?.id],
    add(u, gy, at) {
      const p = rules.units[u.def.id];
      if (!p) return false;
      if (jobs.length >= rules.active || stats.voxels >= rules.perMatch) { stats.skipped++; return false; }
      jobs.push({ x: u.x, z: u.z, gy, yaw: u.yaw || 0, p, at: at + Math.max(p.delay, collapseMs(u, gy, p)), seed: (Math.imul((u.n ?? 0) + 1, 2654435761) ^ Math.floor(u.x)) >>> 0,
        cells: null, i: 0, start: 0, peak: 0, blocked: new Set() });
      return true;
    },
    reset() {
      jobs = []; cells = new Set(); ground = new Map(); shapes = 0;
      for (const key of Object.keys(stats)) stats[key] = 0;
    },
    tick(now) {
      if (!jobs.length) return;
      let left = rules.editsPerTick, planned = false;
      for (let n = 0; n < jobs.length;) {
        const job = jobs[n];
        if (now < job.at) { n++; continue; }
        if (!job.cells) {
          // One layout per tick.
          if (planned) { n++; continue; }
          planned = true;
          plan(job);
          job.start = now;
          stats.heaps++;
          fx(['rubble', round1(job.x), job.gy, round1(job.z), round1(Math.max(job.p.rx, job.p.rz)), job.peak, job.p.ms]);
        }
        const t = Math.min(1, (now - job.start + 1) / job.p.ms);
        const want = Math.ceil(job.cells.length * t * t * (3 - 2 * t));
        if (job.i < want && left > 0) {
          const bodies = bodiesNear(job.x, job.z, Math.max(job.p.rx, job.p.rz) * 1.85 + 8);
          for (let looked = 0; job.i < want && left > 0 && looked < rules.editsPerTick * 3; looked++) {
            if (write(job, job.cells[job.i++], bodies)) left--;
          }
        }
        if (job.i >= job.cells.length) { jobs.splice(n, 1); continue; }
        n++;
      }
    },
  };
}

export function createDestruction(policy) {
  const engine = policy.engine;
  let rand = mulberry32(0x0dec0de);
  let craters = [], checks = [], recent = [], walkers = [], fallen = new Set();
  /** Column -> terrain top before the first crater touched it: depth is measured from there. */
  let original = new Map();
  let tokens = RULES.crater.burst, budget = 0, walkersAt = 0, cursor = 0, checkAt = 0, collapseAt = 0;
  const stats = { craters: 0, edits: 0, trees: 0, crushed: 0, collapses: 0 };

  const block = (x, y, z) => engine.world.getBlock(x, y, z);
  const owned = (x, y, z) => !!policy.structures?.atCell(x, y, z);
  const templateBlock = (x, y, z) => (engine.world.templateBlock ? engine.world.templateBlock(x, y, z) : engine.world.getBlock(x, y, z));

  function edit(x, y, z, id) {
    if (engine.world.setBlock(x, y, z, id) === false) return false;
    engine.pushBlockDelta(x, y, z, id);
    budget--;
    stats.edits++;
    return true;
  }

  const fx = row => { policy.fx.push(row); };
  const rubble = createRubble(policy, { block, owned, fx });

  function nearPost(x, z) {
    for (const line of policy.lines?.lines ?? []) {
      const post = line.def?.post;
      if (post && (x - post.x) ** 2 + (z - post.z) ** 2 < RULES.crater.postClear ** 2) return true;
    }
    return false;
  }

  // --- craters ---------------------------------------------------------------

  function queueCrater(x, y, z, radius, depth, at = engine.now, { merge = true } = {}) {
    const rules = RULES.crater;
    if (stats.craters + craters.length >= rules.perMatch || craters.length >= rules.queue) return false;
    if (merge) {
      recent = recent.filter(r => at - r.at < rules.mergeMs);
      if (recent.some(r => r.radius >= radius * 0.85 && (r.x - x) ** 2 + (r.z - z) ** 2 < (radius * 0.6) ** 2)) return false;
      if (tokens < 1) return false;
      tokens--;
      recent.push({ x, z, at, radius });
    }
    craters.push({ x, y, z, radius, depth, at });
    return true;
  }

  /** Top terrain voxel of column (x, z) near `ref`, or null when the column is covered or not terrain. */
  function terrainTop(x, z, ref) {
    for (let y = ref + 4; y >= Math.max(1, ref - 5); y--) {
      const id = block(x, y, z);
      if (!solid(id) || FOLIAGE.has(id)) continue;
      return isGround(id) && !owned(x, y, z) ? y : null;
    }
    return null;
  }

  /** Shellfire chews walls: heavier blasts take harder materials and more of them. */
  function chew(job) {
    const r = Math.min(5, job.radius + 0.9), cx = job.x, cy = job.y + 0.6, cz = job.z;
    let left = RULES.crater.masonry[job.depth] ?? 0;
    for (let y = Math.max(1, Math.floor(cy - r)); y <= Math.floor(cy + r) && left > 0; y++) {
      for (let z = Math.floor(cz - r); z <= Math.floor(cz + r) && left > 0; z++) {
        for (let x = Math.floor(cx - r); x <= Math.floor(cx + r) && left > 0; x++) {
          const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy, z + 0.5 - cz);
          if (d > r) continue;
          const id = block(x, y, z);
          if (!isBuilding(id) || TRUNK.has(id) || owned(x, y, z) || !isBuilding(templateBlock(x, y, z))) continue;
          if ((id === METAL || id === CONCRETE) && job.depth < 3) continue;
          if (id === COBBLE_WALL && job.depth < 2) continue;
          if (rand() > 1 - 0.75 * d / r) continue;
          edit(x, y, z, AIR);
          left--;
        }
      }
    }
  }

  function dig(job) {
    chew(job);
    const cx = Math.floor(job.x), cz = Math.floor(job.z);
    // The blast has to be at the ground: the first solid cell below it is terrain.
    let ground = null;
    for (let y = Math.floor(job.y) + 1, end = Math.max(1, Math.floor(job.y) - Math.ceil(job.radius) - 2); y >= end; y--) {
      const id = block(cx, y, cz);
      if (!solid(id) || FOLIAGE.has(id) || (TRUNK.has(id) && y > Math.floor(job.y) - 2)) continue;
      if (isGround(id)) ground = y;
      break;
    }
    if (ground === null) return false;
    const R = job.radius, reach = Math.ceil(R + 2.6), tops = [];
    let lo = Infinity, hi = -Infinity;
    for (let z = cz - reach; z <= cz + reach; z++) {
      for (let x = cx - reach; x <= cx + reach; x++) {
        const d = Math.hypot(x + 0.5 - job.x, z + 0.5 - job.z);
        if (d > R + 2.6) continue;
        const top = terrainTop(x, z, ground);
        if (top === null) continue;
        tops.push({ x, z, d, top });
        if (d <= R) {
          const base = original.get(colKey(x, z)) ?? top;
          lo = Math.min(lo, base); hi = Math.max(hi, base);
        }
      }
    }
    if (!tops.length) return false;
    // Only near-level ground is dug: a bowl on a slope leaves steps nobody can climb.
    const level = hi - lo <= 1;
    for (const c of tops) {
      let top = c.top;
      const inner = R - c.d - 0.5;
      // Ground under a standing wall is not dug away: units would walk beneath it.
      if (level && inner >= 0 && !nearPost(c.x + 0.5, c.z + 0.5) && !policy.structures?.blockingAt?.(c.x + 0.5, c.z + 0.5)) {
        const depth = Math.min(job.depth, 1 + Math.floor(inner / 1.6));
        const key = colKey(c.x, c.z);
        if (!original.has(key)) original.set(key, top);
        const floor = Math.max(2, original.get(key) - depth);
        while (top > floor) {
          const id = block(c.x, top, c.z);
          if (!DIGGABLE.has(id) && !(id === STONE && job.depth >= 2)) break;
          const below = block(c.x, top - 1, c.z);
          if (!isGround(below) || below === BEDROCK || below === MOLTEN || owned(c.x, top - 1, c.z)) break;
          if (FLUID_BLOCKS.has(block(c.x + 1, top, c.z)) || FLUID_BLOCKS.has(block(c.x - 1, top, c.z))
            || FLUID_BLOCKS.has(block(c.x, top, c.z + 1)) || FLUID_BLOCKS.has(block(c.x, top, c.z - 1))) break;
          edit(c.x, top, c.z, AIR);
          top--;
        }
      }
      // Scorch: solid in the bowl, ragged towards the rim.
      const id = block(c.x, top, c.z);
      if (SOIL.has(id) && (c.d <= R + 0.4 || rand() < 0.75 - (c.d - R) * 0.28)) edit(c.x, top, c.z, SCORCHED_EARTH);
      // The blast strips the leaves around it.
      if (c.d <= R + 1.6) {
        for (let y = top + 1; y <= top + 7; y++) if (FOLIAGE.has(block(c.x, y, c.z)) && rand() < 0.7) edit(c.x, y, c.z, AIR);
      }
    }
    stats.craters++;
    fx(['crater', round1(job.x), ground + 1, round1(job.z), round1(R)]);
    return true;
  }

  // --- buildings -------------------------------------------------------------

  function queueCheck(x, y, z, radius) {
    const rules = RULES.building;
    if (checks.length >= rules.queue || checks.some(c => Math.abs(c.x - x) < 3 && Math.abs(c.z - z) < 3)) return;
    checks.push({ x, y, z, radius, at: engine.now + rules.delayMs });
  }

  /** The template's connected building cells through (x, y, z), or null when it is too large to be a house. */
  function componentAt(x, y, z, visited) {
    const cells = [[x, y, z]];
    visited.add(pack(x, y, z));
    let big = false;
    for (let i = 0; i < cells.length; i++) {
      const [px, py, pz] = cells[i];
      for (let k = 0; k < 6; k++) {
        const nx = px + (k === 0) - (k === 1), ny = py + (k === 2) - (k === 3), nz = pz + (k === 4) - (k === 5);
        if (nx < 0 || ny < 1 || nz < 0 || nx > 1023 || nz > 1023) continue;
        const key = pack(nx, ny, nz);
        if (visited.has(key) || !isBuilding(templateBlock(nx, ny, nz))) continue;
        visited.add(key);
        if (cells.length >= RULES.building.maxCells) { big = true; continue; }
        cells.push([nx, ny, nz]);
      }
    }
    return big ? null : cells;
  }

  function assess(cells, job) {
    const rules = RULES.building;
    let base = 0, intact = 0, x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    let id = Infinity;
    for (const [x, y, z] of cells) {
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
      id = Math.min(id, pack(x, y, z));
      // Footing: cells on the ground that carry something. A floor slab holds nothing up.
      if (!isGround(templateBlock(x, y - 1, z)) || !isBuilding(templateBlock(x, y + 1, z)) || !isBuilding(templateBlock(x, y + 2, z))) continue;
      base++;
      if (solid(block(x, y, z)) && solid(block(x, y - 1, z))) intact++;
    }
    if (fallen.has(id)) return false;
    const tower = y1 - y0 + 1 >= rules.tower.height && x1 - x0 < rules.tower.width && z1 - z0 < rules.tower.width;
    // Bridges and long ramparts are not houses: the lanes over them must survive shelling.
    if (!tower && (x1 - x0 >= rules.maxSide || z1 - z0 >= rules.maxSide)) return false;
    if (base < (tower ? rules.tower.minBase : rules.minBase)) return false;
    const keys = [];
    for (const [x, y, z] of cells) if (isBuilding(block(x, y, z)) && !owned(x, y, z)) keys.push(pack(x, y, z));
    if (keys.length < 12) return false;
    // It falls when its footing is gone, or when so little of it is left that the shell gives way.
    if (intact / base >= (tower ? rules.tower.standing : rules.standing) && keys.length >= cells.length * rules.gutted) return false;
    fallen.add(id);
    const cx = (x0 + x1 + 1) / 2, cz = (z0 + z1 + 1) / 2;
    let fall = null;
    if (tower) {
      // Over the edge facing away from the blast.
      const dx = cx - job.x, dz = cz - job.z;
      const dir = Math.abs(dx) >= Math.abs(dz) ? [dx < 0 ? -1 : 1, 0] : [0, dz < 0 ? -1 : 1];
      fall = { hinge: [cx + dir[0] * (x1 - x0 + 1) / 2, y0, cz + dir[1] * (z1 - z0 + 1) / 2], dir, minRise: 3 };
    }
    const sim = engine.structure;
    if (sim?.active && typeof sim.bringDown === 'function') {
      sim.bringDown(keys, { origin: [Math.floor(cx), y0, Math.floor(cz)], chunkCap: rules.chunkCap, fall });
    } else {
      for (const key of keys) edit(key & 1023, key >> 20, (key >> 10) & 1023, AIR);
    }
    stats.collapses++;
    collapseAt = engine.now + rules.gapMs;
    fx(['collapse', round1(cx), y0, round1(cz), Math.round(clamp(Math.cbrt(keys.length) * 0.8, 2, 14))]);
    return true;
  }

  function checkBuilding(job) {
    const visited = new Set(), reach = Math.ceil(job.radius + 2);
    const cx = Math.floor(job.x), cy = Math.floor(job.y), cz = Math.floor(job.z);
    let seen = 0;
    for (let y = Math.max(1, cy - 3); y <= cy + 6; y++) {
      for (let z = Math.max(0, cz - reach); z <= cz + reach; z++) {
        for (let x = Math.max(0, cx - reach); x <= cx + reach; x++) {
          if (visited.has(pack(x, y, z)) || !isBuilding(templateBlock(x, y, z))) continue;
          const cells = componentAt(x, y, z, visited);
          if (cells && assess(cells, job)) return;
          if (++seen >= 8) return;
        }
      }
    }
  }

  // --- trampling -------------------------------------------------------------

  /** A free-standing column of at most `max` blocks on the ground: a fence, a rail, a low wall. */
  function lowColumn(x, y, z, max) {
    let height = 1, k = y - 1;
    for (; k > 0 && solid(block(x, k, z)) && !isGround(block(x, k, z)); k--) if (++height > max) return false;
    if (!isGround(block(x, k, z))) return false;
    for (k = y + 1; solid(block(x, k, z)) && !FOLIAGE.has(block(x, k, z)); k++) if (++height > max) return false;
    return true;
  }

  function isTree(x, y, z) {
    let top = y;
    while (top - y < 16 && TRUNK.has(block(x, top + 1, z))) top++;
    for (let dy = -1; dy <= 2; dy++) {
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) if (FOLIAGE.has(block(x + dx, top + dy, z + dz))) return true;
    }
    return false;
  }

  /** The whole tree goes over, away from the unit that walked into it. */
  function fellTree(x, y, z, u) {
    while (y > 1 && TRUNK.has(block(x, y - 1, z))) y--;
    const keys = [], stack = [[x, y, z]], seen = new Set([pack(x, y, z)]);
    while (stack.length && keys.length < 420) {
      const [px, py, pz] = stack.pop();
      if (!owned(px, py, pz)) keys.push(pack(px, py, pz));
      for (let k = 0; k < 6; k++) {
        const nx = px + (k === 0) - (k === 1), ny = py + (k === 2) - (k === 3), nz = pz + (k === 4) - (k === 5);
        if (Math.abs(nx - x) > 4 || Math.abs(nz - z) > 4 || ny < y || ny > y + 16 || nx < 0 || nz < 0) continue;
        const key = pack(nx, ny, nz), id = block(nx, ny, nz);
        if (seen.has(key) || !(FOLIAGE.has(id) || TRUNK.has(id))) continue;
        seen.add(key);
        stack.push([nx, ny, nz]);
      }
    }
    const sim = engine.structure;
    if (sim?.active && typeof sim.bringDown === 'function' && (sim.dooms?.length ?? 0) + (sim.creakQueue?.length ?? 0) < 24) {
      const dx = x + 0.5 - u.x, dz = z + 0.5 - u.z;
      const dir = Math.abs(dx) >= Math.abs(dz) ? [dx < 0 ? -1 : 1, 0] : [0, dz < 0 ? -1 : 1];
      sim.bringDown(keys, { origin: [x, y, z], chunkCap: 3, fall: { hinge: [x + 0.5 + dir[0] * 0.5, y, z + 0.5 + dir[1] * 0.5], dir, minRise: 1 } });
      // The foot snaps at once, so the walker is not held up while the crown creaks.
      for (let k = 0; k < 2; k++) if (TRUNK.has(block(x, y + k, z))) edit(x, y + k, z, AIR);
    } else {
      for (const key of keys) edit(key & 1023, key >> 20, (key >> 10) & 1023, AIR);
    }
    stats.trees++;
  }

  function trample(u, shared) {
    const rules = RULES.trample, size = u.def.radius;
    const reach = size + 0.8;
    const y0 = Math.floor(u.y + 0.01), y1 = y0 + Math.min(Math.ceil(u.def.height), size >= 4 ? 9 : 5) - 1;
    let left = rules.editsPerUnit * (size >= 4 ? 3 : 1), kind = -1, at = null, masonry = false;
    for (let z = Math.floor(u.z - reach); z <= Math.floor(u.z + reach) && left > 0; z++) {
      for (let x = Math.floor(u.x - reach); x <= Math.floor(u.x + reach) && left > 0; x++) {
        if ((x + 0.5 - u.x) ** 2 + (z + 0.5 - u.z) ** 2 > reach * reach) continue;
        for (let y = y0; y <= y1 && left > 0; y++) {
          const id = block(x, y, z);
          if (!solid(id) || owned(x, y, z) || rubble.has(x, y, z)) continue;
          let hit = -1;
          if (FOLIAGE.has(id)) hit = 0;
          else if (TRUNK.has(id) && isTree(x, y, z)) {
            if (shared.trees <= 0) continue;
            shared.trees--;
            fellTree(x, y, z, u);
            left -= 12; kind = 1; at = [x + 0.5, y + 1, z + 0.5];
            continue;
          } else if (FENCE.has(id) && lowColumn(x, y, z, 2)) hit = 1;
          else if (LOW_WALL.has(id) && size >= 1.8 && (size >= 4 || lowColumn(x, y, z, 2))) { hit = 2; masonry = true; }
          if (hit < 0) continue;
          edit(x, y, z, AIR);
          left--; stats.crushed++;
          if (hit >= kind) { kind = hit; at = [x + 0.5, y + 0.5, z + 0.5]; }
        }
      }
    }
    if (kind >= 0 && shared.fx > 0) {
      shared.fx--;
      fx(['crush', round1(at[0]), round1(at[1]), round1(at[2]), kind]);
    }
    if (masonry) queueCheck(u.x, u.y, u.z, size);
  }

  function walk(now) {
    const rules = RULES.trample;
    if (now >= walkersAt) {
      walkersAt = now + 400;
      walkers = [];
      for (const u of policy.units?.units.values() ?? []) {
        if (u.def.nav !== 'air' && u.def.radius >= rules.minRadius) walkers.push({ u, at: 0, x: NaN, z: NaN });
        const w = walkers[walkers.length - 1];
        if (w?.u === u && u.data) { w.at = u.data._trampleAt ?? 0; w.x = u.data._trampleX ?? NaN; w.z = u.data._trampleZ ?? NaN; }
      }
    }
    const shared = { trees: rules.treesPerTick, fx: rules.fxPerTick };
    let n = 0;
    for (let i = 0; i < walkers.length && n < rules.unitsPerTick && budget > 0; i++) {
      cursor = (cursor + 1) % walkers.length;
      const w = walkers[cursor], u = w.u;
      if (!u.alive || now < w.at || (u.x - w.x) ** 2 + (u.z - w.z) ** 2 < 0.12) continue;
      w.at = u.data._trampleAt = now + rules.everyMs;
      w.x = u.data._trampleX = u.x; w.z = u.data._trampleZ = u.z;
      n++;
      trample(u, shared);
    }
  }

  // --- hooks -----------------------------------------------------------------

  function onBlast(origin, blast) {
    if (policy.phase !== 'live' || !blast || blast.bullet || SOFT_BLAST.test(String(blast.key ?? ''))) return;
    const size = craterFor(blast.radius);
    if (!size || !Array.isArray(origin) || !origin.every(Number.isFinite)) return;
    queueCrater(origin[0], origin[1], origin[2], size.radius, size.depth);
    queueCheck(origin[0], origin[1], origin[2], blast.radius * 0.6);
  }

  function onUnitDead(u, info) {
    if (info?.silent || policy.phase !== 'live' || !isLargeUnit(u.def)) return;
    let ground = null;
    for (let y = Math.floor(u.y + 1), x = Math.floor(u.x), z = Math.floor(u.z); y > 0; y--) {
      if (solid(block(x, y - 1, z))) { ground = y; break; }
    }
    if (ground === null) return;
    const now = engine.now, def = u.def;
    if (def.boss) {
      // A boss that leaves a heap has to be done digging before the heap covers the ground.
      const b = RULES.boss, early = rubble.leaves(def);
      for (let i = 0; i < b.chain; i++) {
        const a = rand() * Math.PI * 2, d = def.radius * (0.5 + rand() * 1.3);
        craters.push({ x: u.x + Math.cos(a) * d, y: ground + 0.5, z: u.z + Math.sin(a) * d, radius: b.radius, depth: 1, at: now + (early ? 100 + i * 150 : 300 + i * b.everyMs) });
      }
      craters.push({ x: u.x, y: ground + 0.5, z: u.z, radius: b.finalRadius, depth: RULES.crater.maxDepth, at: now + (early ? 1250 : b.finalAtMs) });
      rubble.add(u, ground, now);
    } else {
      // Flyers dig in where and when they come down.
      const fallMs = def.nav === 'air' ? Math.sqrt(2 * Math.max(0, u.y - ground) / 24) * 1000 : 0;
      queueCrater(u.x, ground + 0.5, u.z, clamp(def.radius * 1.1 + def.height * 0.25, 1.7, 5.5), def.radius >= 1.8 ? 2 : 1, now + fallMs, { merge: false });
      rubble.add(u, ground, now);
    }
    queueCheck(u.x, ground, u.z, def.radius + 2);
  }

  // The finale's last wrecks are still piling up when the result screen stops the live tick.
  const baseBefore = policy.beforeTick?.bind(policy);
  policy.beforeTick = (...args) => {
    if (policy.phase === 'post' && rubble.busy && engine.world) rubble.tick(engine.now);
    return baseBefore?.(...args);
  };

  // The policy's own hooks stay in charge; destruction listens behind them.
  const baseBlast = policy.onBlast?.bind(policy);
  policy.onBlast = (origin, blast) => { baseBlast?.(origin, blast); onBlast(origin, blast); };
  const baseDead = policy.onUnitDead?.bind(policy);
  policy.onUnitDead = (u, info) => { baseDead?.(u, info); onUnitDead(u, info); };

  return {
    stats,
    rubble,
    reset() {
      rand = mulberry32(0x0dec0de);
      rubble.reset();
      craters = []; checks = []; recent = []; walkers = [];
      fallen = new Set(); original = new Map();
      tokens = RULES.crater.burst; walkersAt = 0; cursor = 0; checkAt = 0; collapseAt = 0;
      for (const key of Object.keys(stats)) stats[key] = 0;
    },
    tick(dt) {
      if (!engine?.world) return;
      const now = engine.now, rules = RULES.crater;
      budget = RULES.editsPerTick;
      tokens = Math.min(rules.burst, tokens + dt * rules.perSecond);
      if (craters.length) {
        let done = 0, keep = 0;
        for (const job of craters) {
          if (job.at <= now && done < rules.perTick && budget > 0) { dig(job); done++; }
          else craters[keep++] = job;
        }
        craters.length = keep;
      }
      rubble.tick(now);
      walk(now);
      if (checks.length && now >= checkAt && now >= collapseAt && checks[0].at <= now && budget > 0) {
        checkAt = now + RULES.building.everyMs;
        checkBuilding(checks.shift());
      }
    },
  };
}
