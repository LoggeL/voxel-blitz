// Titanic units leave a climbable voxel heap of their wreckage on the field. The mound rises in
// one-block steps (neighbouring columns differ by at most one, so soldiers climb it and
// the flow fields cross it); chunks, ribs or spires stick out of it off the lanes.
import { CORRUGATED_STEEL, FLUID_BLOCKS, MC_GOLD, PALE, RUST, SOOT_BRICK, WHITE_PLASTER } from '../../../../../shared/world/blocks.js';
import { rubbleMoundShape } from '../../../../../shared/world/voxel-shapes.js';
import { MAX_CHIPPED_CELLS } from '../../../../sim/damage-surfaces.js';
import { pack } from '../../../../sim/structure-field.js';
import { FOLIAGE, clamp, colKey, round1, solid } from './materials.js';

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
    templar: Object.freeze({ rx: 1.2, rz: 1.3, h: 1.1, pose: 2000, delay: 500, ms: 700, mix: [6, 3, 1], spikes: 1, reach: 2, debris: 6 }),
    censer: Object.freeze({ rx: 1.8, rz: 2.1, h: 1.6, pose: 1600, delay: 650, ms: 900, mix: [4, 5, 1], spikes: 2, reach: 2.5, debris: 8 }),
    stilt: Object.freeze({ rx: 3, rz: 5, h: 3.2, pose: 1750, delay: 650, ms: 1500, mix: [5, 4, 2], spikes: 6, reach: 4.5, debris: 24, kind: 'legs' }),
    plowshare: Object.freeze({ rx: 3.3, rz: 4.1, h: 2.7, pose: 1700, delay: 650, ms: 1300, mix: [3, 6, 1], spikes: 4, reach: 3.5, debris: 20, kind: 'blade' }),
    abbot: Object.freeze({ rx: 3.7, rz: 4.3, h: 3.2, pose: 1600, delay: 650, ms: 1500, mix: [5, 4, 2], spikes: 7, reach: 4, debris: 28 }),
    organist: Object.freeze({ rx: 4.2, rz: 4.6, h: 3.5, pose: 2300, delay: 650, ms: 1600, mix: [4, 4, 3], spikes: 4, reach: 3.5, debris: 32, kind: 'pipes' }),
    ark: Object.freeze({ rx: 5, rz: 7.2, h: 4.2, pose: 2400, delay: 650, ms: 1900, mix: [6, 4, 1], spikes: 5, reach: 4, debris: 44, kind: 'ribs' }),
    seraph: Object.freeze({ rx: 3.6, rz: 3.6, h: 2.5, pose: 1500, delay: 650, ms: 1300, mix: [6, 3, 2], spikes: 3, reach: 3, debris: 24, kind: 'wings' }),
    basilica: Object.freeze({ rx: 7.5, rz: 11.5, h: 6.5, pose: 5600, delay: 1450, ms: 2500, mix: [5, 5, 2], spikes: 16, reach: 5.5, debris: 150, kind: 'hulk' }),
    refectory: Object.freeze({ rx: 5.5, rz: 9, h: 4, pose: 5000, delay: 1450, ms: 2300, mix: [6, 4, 2], spikes: 8, reach: 4, debris: 110, kind: 'kitchen' }),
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

export function createRubble(policy, { block, owned, fx }) {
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
      case 'kitchen':
        // Four of its legs, bent at the knee, two chimneys and an oven arch that still stands.
        for (const [side, z, reach, knee] of [[-1, -6.4, 4.5, 6], [1, 0.8, 4, 7.5], [-1, 7, 3.6, 5], [1, 7.5, 4.8, 6.5]]) {
          const y = stand(side * 4, z);
          for (const off of [0, 1]) beam(side * 4, y, z + off, side * reach, knee, 0.4, Math.hypot(reach, knee), 1);
          beam(side * (4 + reach), y + knee, z, side * 0.5, -1, 0.2, knee - 1, 0);
        }
        for (const [x, z, len] of [[-2, 5.5, 7], [2.2, 4.5, 4.5]]) for (const off of [0, 1]) beam(x + off, stand(x, z), z, x * 0.07, 1, 0.12, len, 2);
        for (let a = 0, last = null; a <= Math.PI + 0.01; a += 0.16) {
          const lx = Math.cos(a) * 3, y = surface(0, -6.5) + 1 + Math.sin(a) * 3.4;
          if (last) for (const off of [0, 1]) beam(last[0], last[1], -6.5 + off, lx - last[0], y - last[1], 0, Math.hypot(lx - last[0], y - last[1]), 0);
          last = [lx, y];
        }
        for (const side of [-1, 1]) beam(side * 3, stand(side * 3, -6.5), -6.5, 0, 1, 0, 3, 0);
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
