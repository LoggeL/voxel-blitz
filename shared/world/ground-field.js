// Smooth walkable ground for the Conquest maps (docs/smooth-ground.md).
//
// The surface is ADDITIVE: solid = voxel OR (h + 1 <= y < S(x, z)), where h is
// the column's template top terrain voxel and h + 1 <= S <= h + 2. The voxels,
// map hashes, navigation and destruction stay as they are; a caller that does
// not ask the field behaves as before, minus a wedge of at most 1 m.
//
// Geometry: one corner lattice (sx + 1) x (sz + 1) of heights in 1/256 m. A
// column is two triangles split along fx + fz = 1 (corner +x to corner +z):
//   A: (x, z) (x+1, z) (x, z+1)      B: (x+1, z) (x+1, z+1) (x, z+1)
//
// Derivation is integer only, from the template voxels plus the pure terrain
// builder (cell kinds, water, top heights), so server and client agree. A
// column is smooth when it is dry, no cliff, no bridge, not carved, not a dry
// step of 2 m or more and not under (or climbing into) a low canopy. Corners
// are pinned to the block top near built things, carved columns and water,
// under plants and overhangs, and then relaxed in 64 two-buffer sweeps,
// clamped to [max h + 1, min h + 2]. Under what rests on a column the corners
// stay at its block top; neighbours one higher than that stay voxel.
//
// At run time a column stops being smooth while its top voxel is gone (or only
// partly there): the view reads the live voxels, so block deltas and a rematch
// restore need no bookkeeping.
//
// Support travels with the getter, as shaped cells do: a solidity or block
// function carries `.groundField()` (a GroundField or null).

import {
  AIR, FLUID_BLOCKS, isSolidBlock, LEAVES, PINE_LEAVES, MC_LEAVES, BB_PINE_LEAF, BB_KELP, MC_CACTUS,
  WOOD, MC_LOG, BIRCH_LOG, DUST_WOOD, PLANK, TIMBER, COBBLE_WALL,
} from './blocks.js';
import { frontierTerrain, FRONTIER_CELL_KIND as KIND } from './frontier-terrain.js';
import { redrockTerrain } from './redrock-terrain.js';
import { fjordTerrain } from './fjord-terrain.js';
import { longwatchTerrain } from './longwatch/terrain.js';
import { pointSolid } from './voxel-shapes.js';

/** Lattice units per metre. */
export const GROUND_UNIT = 256;
export const GROUND_SWEEPS = 64;
/** Objects whose bottom is at most this far over the block top count (m). */
export const GROUND_HEADROOM = 4;
/**
 * Pin radius in cells per reason (0: only the column's own four corners).
 * built: solid non-plant voxels on the column or within 2 m over it, bridges.
 * carved: pits, trenches, quarry, mine (the lip stays as high as today).
 * wet: water columns (the four water-edge corners stay at block top, while
 *   inland corners relax into a gradual shoreline slope).
 * under: plants, trunks, low fences and overhead parts within GROUND_HEADROOM.
 * step: a column left voxel because it stands 2 m or more over a neighbour.
 * canopy: two free cells and a solid third one (low crowns): a standing body
 * only just fits, so the ground there must not rise. The same holds for one
 * free cell and a solid second one (crawl gaps, bush undersides): a prone body
 * only just fits.
 */
export const GROUND_PINS = Object.freeze({ built: 2, carved: 1, wet: 0, under: 0, step: 0, canopy: 1 });
/** Cells around a built low canopy or crawl gap within which a column one higher stays voxel (the ramp up to it would reach in). */
export const GROUND_CANOPY_REACH = 2;
/** Tighter reach for natural foliage canopies/bushes so forest slopes stay smooth outside the drip line. */
export const GROUND_CANOPY_PLANT_REACH = 1;
/** Room a prone and a standing body need (0.75 and 1.9 m), in lattice units rounded up. */
const GROUND_BODY = Object.freeze([192, 487]);

const whole = Object.freeze([Object.freeze({ minX: 0, minZ: 0, maxX: Infinity, maxZ: Infinity })]);
const NONE = Object.freeze([]);
/** Smooth regions per map (inclusive cell rectangles); a map without one stays blocky. */
export const GROUND_REGIONS = Object.freeze({ frontier: whole, redrock: whole, fjord: whole, longwatch: whole });
export const groundRegions = (mapId) => (Object.hasOwn(GROUND_REGIONS, mapId) ? GROUND_REGIONS[mapId] : NONE);

const TERRAINS = { frontier: frontierTerrain, redrock: redrockTerrain, fjord: fjordTerrain, longwatch: longwatchTerrain };

const table = (ids) => { const t = new Uint8Array(256); for (const id of ids) t[id] = 1; return t; };
const PLANT = table([LEAVES, PINE_LEAVES, MC_LEAVES, BB_PINE_LEAF, BB_KELP, MC_CACTUS]);
// Trunk woods also build things; a log is a trunk only with foliage over it.
const TRUNK = table([WOOD, MC_LOG, BIRCH_LOG, DUST_WOOD]);
const FENCE = table([PLANK, TIMBER, COBBLE_WALL, WOOD, DUST_WOOD]);
const TRUNK_REACH = 24;
const FLUID = table(FLUID_BLOCKS);

/**
 * Derive a map's field from its pristine voxels (y/z/x order) and template
 * shapes. Null for a map without a smooth region. The result is shared and
 * read-only: { mapId, sx, sy, sz, width, H (corner lattice, Uint16, 1/256 m),
 * top (h per smooth column), smooth (flag per column), stats }.
 */
export function deriveGroundField(mapId, blocks, dimensions, {
  shapes = null, regions = groundRegions(mapId), terrain = TERRAINS[mapId]?.() ?? null, sweeps = GROUND_SWEEPS,
} = {}) {
  const { sx: SX, sy: SY, sz: SZ } = dimensions;
  const N = SX * SZ;
  if (!regions.length || !terrain || terrain.heights.length !== N || blocks.length !== N * SY) return null;
  const started = globalThis.performance?.now() ?? 0;
  const W = SX + 1, D = SZ + 1, U = GROUND_UNIT;
  const { heights, ground, kind, water } = terrain;
  const smooth = new Uint8Array(N), top = new Uint8Array(N), pinned = new Uint8Array(W * D), overhead = new Uint8Array(N);
  const pin = (x, z, r) => {
    const x1 = Math.min(SX, x + 1 + r), z1 = Math.min(SZ, z + 1 + r);
    for (let cz = Math.max(0, z - r); cz <= z1; cz++) {
      for (let cx = Math.max(0, x - r); cx <= x1; cx++) pinned[cz * W + cx] = 1;
    }
  };
  const leafOver = (i, y) => {
    const end = Math.min(SY - 1, y + TRUNK_REACH);
    for (let v = y + 1; v <= end; v++) if (PLANT[blocks[v * N + i]]) return true;
    return false;
  };
  const cellBlock = (x, y, z) => (x >= 0 && z >= 0 && x < SX && z < SZ && y >= 0 && y < SY ? blocks[y * N + z * SX + x] : AIR);
  // Thin standalone 1-2 m field wall or timber fence (never attached to a building or under a roof).
  const isLowFence = (x, z, h) => {
    const b1 = cellBlock(x, h + 1, z);
    if (!FENCE[b1]) return false;
    const b2 = cellBlock(x, h + 2, z);
    if (isSolidBlock(b2) && !FENCE[b2]) return false;
    if (isSolidBlock(cellBlock(x, h + 3, z)) || isSolidBlock(cellBlock(x, h + 4, z))) return false;
    const e = cellBlock(x + 1, h + 1, z), w = cellBlock(x - 1, h + 1, z);
    const s = cellBlock(x, h + 1, z + 1), n = cellBlock(x, h + 1, z - 1);
    const openEW = !isSolidBlock(e) && !isSolidBlock(w);
    const openNS = !isSolidBlock(s) && !isSolidBlock(n);
    if (!(openEW || openNS)) return false;
    // Stay pinned as built whenever joined to non-fence masonry/structures.
    for (const nb of [e, w, s, n]) if (isSolidBlock(nb) && !FENCE[nb] && !PLANT[nb]) return false;
    return true;
  };
  const stats = { smooth: 0, outside: 0, wet: 0, cliff: 0, bridge: 0, carved: 0, shaped: 0, step: 0, builtOn: 0, under: 0,
    canopy: 0, resting: 0, corners: 0, pinned: 0, free: 0, ms: 0 };
  const canopies = [], plantCanopies = [];
  const free3 = (i, h) => h >= 1 && h + 3 < SY && !isSolidBlock(blocks[(h + 1) * N + i])
    && !isSolidBlock(blocks[(h + 2) * N + i]) && isSolidBlock(blocks[(h + 3) * N + i]);
  const free1 = (i, h) => h >= 1 && h + 2 < SY && !isSolidBlock(blocks[(h + 1) * N + i]) && isSolidBlock(blocks[(h + 2) * N + i]);

  // 1. Classify every column and place the pins.
  for (let z = 0, i = 0; z < SZ; z++) {
    const row = regions.filter(r => z >= r.minZ && z <= r.maxZ);
    for (let x = 0; x < SX; x++, i++) {
      const k = kind[i], bridge = k === KIND.BRIDGE;
      const h = bridge ? ground[i] : heights[i];
      let wet = water[i] > 0, built = bridge, under = false;
      // Carved: the terrain's top voxel is missing, or it is a thin roof.
      let carved = !(h >= 1 && h < Math.min(SY - 1, 254) && isSolidBlock(blocks[h * N + i]));
      if (!carved) for (let y = h - 1; y >= Math.max(0, h - 3); y--) if (!isSolidBlock(blocks[y * N + i])) { carved = true; break; }
      const shaped = !!shapes?.has(h * N + i);
      if (shaped) built = true;
      const head = Math.min(SY - 1, h + GROUND_HEADROOM);
      const fence = !built && !carved && isLowFence(x, z, h);
      for (let y = Math.max(1, h + 1); y <= head; y++) {
        const v = blocks[y * N + i];
        if (v === AIR) continue;
        if (FLUID[v]) wet = true;
        else if (!isSolidBlock(v)) continue;
        else if (PLANT[v] || (TRUNK[v] && leafOver(i, y)) || (fence && y - h <= 2)) under = true;
        // Doors, sills, walls and props stand within 2 m; higher parts only overhang.
        else if (y - h <= 2) built = true;
        else under = true;
      }
      if (built || under) overhead[i] = 1;
      if (built) { pin(x, z, GROUND_PINS.built); stats.builtOn++; }
      else if (under) { pin(x, z, GROUND_PINS.under); stats.under++; }
      if (carved) pin(x, z, GROUND_PINS.carved);
      if (wet) pin(x, z, GROUND_PINS.wet);
      const hasFree1 = !wet && !carved && !bridge && free1(i, h);
      const hasFree3 = !built && free3(i, h);
      if (hasFree1 || hasFree3) {
        const plantOnly = (hasFree1 ? PLANT[blocks[(h + 2) * N + i]] : true)
          && (hasFree3 ? PLANT[blocks[(h + 3) * N + i]] : true);
        if (plantOnly) { pin(x, z, 0); plantCanopies.push(i); }
        else { pin(x, z, GROUND_PINS.canopy); canopies.push(i); }
      }
      let why = null;
      if (!row.some(r => x >= r.minX && x <= r.maxX)) why = 'outside';
      else if (bridge) why = 'bridge';
      else if (wet) why = 'wet';
      else if (k === KIND.CLIFF) why = 'cliff';
      else if (carved) why = 'carved';
      else if (shaped) why = 'shaped';
      if (why) {
        stats[why]++;
        // A region's rim ends flush with the blocks beyond it.
        if (why === 'outside') pin(x, z, 0);
      } else { smooth[i] = 1; top[i] = h; }
    }
  }
  // Under a low canopy or over a crawl gap the next level stays a block step: set-wise, so the order does not matter.
  const demoteCanopy = (list, r) => {
    for (const c of list) {
      const cx = c % SX, cz = (c / SX) | 0, over = heights[c] + 1;
      for (let z = Math.max(0, cz - r); z <= Math.min(SZ - 1, cz + r); z++) {
        for (let x = Math.max(0, cx - r); x <= Math.min(SX - 1, cx + r); x++) {
          const i = z * SX + x;
          if (smooth[i] && top[i] === over) { smooth[i] = 0; top[i] = 0; stats.canopy++; }
        }
      }
    }
  };
  demoteCanopy(canopies, GROUND_CANOPY_REACH);
  demoteCanopy(plantCanopies, GROUND_CANOPY_PLANT_REACH);
  // The map rim stays flush with the apron beyond it.
  for (let cx = 0; cx < W; cx++) pinned[cx] = pinned[(D - 1) * W + cx] = 1;
  for (let cz = 0; cz < D; cz++) pinned[cz * W] = pinned[cz * W + SX] = 1;

  // 2. A corner whose columns differ by 2 m or more cannot serve both: the
  // higher ones stay voxel. Marked per pass, applied after it (symmetric).
  const lo = new Uint16Array(W * D), hi = new Uint16Array(W * D), H = new Uint16Array(W * D);
  const around = [0, 0, 0, 0];
  const adjacent = (cx, cz) => {
    let n = 0;
    for (let z = cz - 1; z <= cz; z++) {
      if (z < 0 || z >= SZ) continue;
      for (let x = cx - 1; x <= cx; x++) {
        if (x >= 0 && x < SX && smooth[z * SX + x]) around[n++] = z * SX + x;
      }
    }
    return n;
  };
  for (;;) {
    const demote = [];
    for (let cz = 0; cz < D; cz++) {
      for (let cx = 0; cx < W; cx++) {
        const n = adjacent(cx, cz);
        let min = 255, max = 0;
        for (let j = 0; j < n; j++) { const h = top[around[j]]; if (h < min) min = h; if (h > max) max = h; }
        if (max - min >= 2) for (let j = 0; j < n; j++) if (top[around[j]] === max) demote.push(around[j]);
      }
    }
    if (!demote.length) break;
    for (const i of demote) {
      if (!smooth[i]) continue;
      smooth[i] = 0; top[i] = 0; stats.step++;
      pin(i % SX, (i / SX) | 0, GROUND_PINS.step);
    }
  }

  // 3. Flat under what rests on a column (wall, bush, trunk, prop): its corners
  // stay at its block top, so the ground neither buries it nor creeps up its
  // sides. For buildings/walls/props a neighbour one higher cannot share such a
  // corner and stays voxel; for natural shrubs, tree trunks and standalone low
  // fences on a slope, only the covered column itself stays voxel so the open
  // uphill slope around it stays smooth instead of breaking into 1 m steps.
  // Marked first, applied after (order-free).
  const resting = [], higher = [], selfDemote = [];
  for (let z = 0, i = 0; z < SZ; z++) {
    for (let x = 0; x < SX; x++, i++) {
      if (!smooth[i]) continue;
      const b1 = blocks[(top[i] + 1) * N + i];
      if (!isSolidBlock(b1)) continue;
      let hasHigher = false;
      for (let nz = Math.max(0, z - 1); nz <= Math.min(SZ - 1, z + 1); nz++) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(SX - 1, x + 1); nx++) {
          const n = nz * SX + nx;
          if (smooth[n] && top[n] > top[i]) hasHigher = true;
        }
      }
      if (hasHigher && (PLANT[b1] || (TRUNK[b1] && leafOver(i, top[i] + 1)) || isLowFence(x, z, top[i]))) {
        selfDemote.push(i);
        continue;
      }
      resting.push(i);
      if (!hasHigher) continue;
      for (let nz = Math.max(0, z - 1); nz <= Math.min(SZ - 1, z + 1); nz++) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(SX - 1, x + 1); nx++) {
          const n = nz * SX + nx;
          if (smooth[n] && top[n] > top[i]) higher.push(n);
        }
      }
    }
  }
  for (const i of selfDemote) {
    if (!smooth[i]) continue;
    smooth[i] = 0; top[i] = 0; stats.resting++;
  }
  for (const i of resting) pin(i % SX, (i / SX) | 0, 0);
  for (const n of higher) {
    if (!smooth[n]) continue;
    smooth[n] = 0; top[n] = 0; stats.resting++;
  }

  // 4. Bounds and start values: the average standing height, pinned corners at
  // the lowest allowed height. lo === 0 marks a corner no smooth column uses.
  const free = new Int32Array(W * D), links = new Uint8Array(W * D);
  let count = 0;
  for (let cz = 0, k = 0; cz < D; cz++) {
    for (let cx = 0; cx < W; cx++, k++) {
      const n = adjacent(cx, cz);
      if (!n) continue;
      let min = 255, max = 0, sum = 0;
      for (let j = 0; j < n; j++) { const h = top[around[j]]; if (h < min) min = h; if (h > max) max = h; sum += (h + 1) * U; }
      lo[k] = (max + 1) * U; hi[k] = (min + 2) * U;
      // The start value (the average standing height), clamped below.
      H[k] = ((sum + (n >> 1)) / n) | 0;
    }
  }
  capHeadroom(blocks, dimensions, smooth, top, overhead, lo, hi);
  for (let k = 0; k < W * D; k++) {
    const low = lo[k], high = hi[k];
    if (!low) continue;
    stats.corners++;
    if (pinned[k]) { H[k] = low; stats.pinned++; continue; }
    if (H[k] < low) H[k] = low; else if (H[k] > high) H[k] = high;
    if (low < high) free[count++] = k;
  }
  for (let j = 0; j < count; j++) {
    const k = free[j];
    links[j] = (lo[k - 1] ? 1 : 0) | (lo[k + 1] ? 2 : 0) | (lo[k - W] ? 4 : 0) | (lo[k + W] ? 8 : 0);
  }
  stats.free = count;

  // 5. Relax: the average of the neighbouring corners, clamped. Two buffers, so
  // the result does not depend on the visiting order (mirrored stays mirrored).
  let from = H, to = H.slice();
  for (let sweep = 0; sweep < sweeps; sweep++) {
    for (let j = 0; j < count; j++) {
      const k = free[j], m = links[j];
      let v;
      if (m === 15) v = (from[k - 1] + from[k + 1] + from[k - W] + from[k + W] + 2) >> 2;
      else {
        let sum = 0, n = 0;
        if (m & 1) { sum += from[k - 1]; n++; }
        if (m & 2) { sum += from[k + 1]; n++; }
        if (m & 4) { sum += from[k - W]; n++; }
        if (m & 8) { sum += from[k + W]; n++; }
        v = n ? ((sum + (n >> 1)) / n) | 0 : from[k];
      }
      to[k] = v < lo[k] ? lo[k] : v > hi[k] ? hi[k] : v;
    }
    const swap = from; from = to; to = swap;
  }

  for (let i = 0; i < N; i++) stats.smooth += smooth[i];
  stats.ms = Math.round((globalThis.performance?.now() ?? 0) - started);
  return Object.freeze({ mapId, sx: SX, sy: SY, sz: SZ, width: W, H: from, top, smooth, stats: Object.freeze(stats) });
}

/**
 * A body that fits on the blocks still fits on the ground. Beside an overhead
 * part that leaves only 2 m (1 m) over a column's block top, its corners stay low
 * enough for a standing (prone) body to pass under it.
 */
function capHeadroom(blocks, { sx: SX, sy: SY, sz: SZ }, smooth, top, overhead, lo, hi) {
  const N = SX * SZ, W = SX + 1;
  const solid = (i, y) => y < SY && isSolidBlock(blocks[y * N + i]);
  for (let z = 0, i = 0; z < SZ; z++) {
    for (let x = 0; x < SX; x++, i++) {
      if (!smooth[i]) continue;
      const floor = top[i] + 1;
      for (let cz = Math.max(0, z - 1); cz <= Math.min(SZ - 1, z + 1); cz++) {
        for (let cx = Math.max(0, x - 1); cx <= Math.min(SX - 1, x + 1); cx++) {
          const c = cz * SX + cx;
          if (!overhead[c] || solid(c, floor)) continue; // open, or a wall as on the blocks
          const gap = solid(c, floor + 1) ? 1 : solid(c, floor + 2) ? 2 : 0;
          if (!gap) continue;
          const cap = (floor + gap) * GROUND_UNIT - GROUND_BODY[gap - 1];
          const k = z * W + x;
          for (const corner of [k, k + 1, k + W, k + W + 1]) {
            if (cap < hi[corner] && cap >= lo[corner]) hi[corner] = cap;
          }
        }
      }
    }
  }
}

const TEMPLATE_FIELDS = new WeakMap();
/** The field of a template, derived once per pristine voxel array (server rooms share it). */
export function templateGroundField(mapId, blocks, dimensions, shapes = null) {
  if (!groundRegions(mapId).length) return null;
  let field = TEMPLATE_FIELDS.get(blocks);
  if (field === undefined) TEMPLATE_FIELDS.set(blocks, field = deriveGroundField(mapId, blocks, dimensions, { shapes }));
  return field;
}

/** FNV-1a over the lattice, tops and flags: equal on server and client. */
export function groundFieldHash(field) {
  let h = 0x811c9dc5;
  for (const array of [field.H, field.top, field.smooth]) {
    const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
    for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

const EPS = 1e-6;

const PEAKS = new WeakMap();
/**
 * Per column its highest corner in lattice units, 0 where it is never smooth:
 * a ray that crosses a column above it cannot meet its surface (raycast.js
 * asks this before hitColumn, for almost every column a ray crosses).
 */
function columnPeaks(template) {
  let peaks = PEAKS.get(template);
  if (!peaks) {
    const { sx, sz, width: W, H, smooth } = template;
    PEAKS.set(template, peaks = new Uint16Array(sx * sz));
    for (let z = 0, i = 0; z < sz; z++) {
      for (let x = 0; x < sx; x++, i++) {
        const k = z * W + x;
        if (smooth[i]) peaks[i] = Math.max(H[k], H[k + 1], H[k + W], H[k + W + 1]);
      }
    }
  }
  return peaks;
}

/**
 * One world's view of a template field: the lattice plus the live voxels that
 * say whether a column is still smooth. Queries take world coordinates in
 * metres; `cx, cz` are integer columns. Nothing here allocates except a hit.
 */
export class GroundField {
  constructor(template, getBlock, shapeAt = null) {
    this.template = template;
    this.getBlock = getBlock;
    this.shapeAt = shapeAt;
    this.sx = template.sx;
    this.sz = template.sz;
    this.width = template.width;
    this.H = template.H;
    this.peaks = columnPeaks(template);
  }

  /** The same field over another voxel source (a replay's recorded terrain). */
  view(getBlock, shapeAt = null) { return new GroundField(this.template, getBlock, shapeAt); }

  /** Top voxel y of a smooth column, or -1: never smooth, or its top voxel is gone or partial. */
  topY(cx, cz) {
    if (!(cx >= 0 && cz >= 0 && cx < this.sx && cz < this.sz)) return -1;
    const i = cz * this.sx + cx;
    if (!this.template.smooth[i]) return -1;
    const h = this.template.top[i];
    return isSolidBlock(this.getBlock(cx, h, cz)) && !this.shapeAt?.(cx, h, cz) ? h : -1;
  }

  /** topY by the template alone, without the live voxel: topY is this or -1. */
  topAt(cx, cz) {
    if (!(cx >= 0 && cz >= 0 && cx < this.sx && cz < this.sz)) return -1;
    const i = cz * this.sx + cx;
    return this.template.smooth[i] ? this.template.top[i] : -1;
  }

  isSmooth(cx, cz) { return this.topY(cx, cz) >= 0; }

  /** Lattice height in metres (meaningful only on corners of smooth columns). */
  cornerY(cx, cz) { return this.H[cz * this.width + cx] / GROUND_UNIT; }

  // The triangle plane of a column at local (fx, fz); no smoothness test.
  _y(cx, cz, fx, fz) {
    const H = this.H, W = this.width, k = cz * W + cx;
    return (fx + fz <= 1
      ? H[k] + (H[k + 1] - H[k]) * fx + (H[k + W] - H[k]) * fz
      : H[k + W + 1] + (H[k + W] - H[k + W + 1]) * (1 - fx) + (H[k + 1] - H[k + W + 1]) * (1 - fz)) / GROUND_UNIT;
  }

  // Upward unit normal of the triangle holding local (fx, fz), written into `out`.
  _normal(cx, cz, fx, fz, out) {
    const H = this.H, W = this.width, k = cz * W + cx;
    const lower = fx + fz <= 1;
    const gx = (lower ? H[k + 1] - H[k] : H[k + W + 1] - H[k + W]) / GROUND_UNIT;
    const gz = (lower ? H[k + W] - H[k] : H[k + W + 1] - H[k + 1]) / GROUND_UNIT;
    const length = Math.hypot(gx, 1, gz);
    out.x = -gx / length || 0; out.y = 1 / length; out.z = -gz / length || 0;
    return out;
  }

  /** S(x, z) in metres, or null where the column is not smooth. */
  surfaceY(x, z) {
    const cx = Math.floor(x), cz = Math.floor(z);
    return this.topY(cx, cz) < 0 ? null : this._y(cx, cz, x - cx, z - cz);
  }

  /** The surface normal {x, y, z} at (x, z), or null where the column is not smooth. */
  normalAt(x, z, out = { x: 0, y: 1, z: 0 }) {
    const cx = Math.floor(x), cz = Math.floor(z);
    return this.topY(cx, cz) < 0 ? null : this._normal(cx, cz, x - cx, z - cz, out);
  }

  /**
   * A standing height found on the voxels, raised onto the surface:
   * max(y, S) for y at or above the column's block top. A y below it (a tunnel
   * under the ground) and a null y come back unchanged.
   */
  groundY(x, z, y) {
    if (!Number.isFinite(y)) return y;
    const cx = Math.floor(x), cz = Math.floor(z), h = this.topY(cx, cz);
    if (h < 0 || y < h + 1 - EPS) return y;
    return Math.max(y, this._y(cx, cz, x - cx, z - cz));
  }

  /** True inside the added wedge (above the block top, below S). Voxels are not tested. */
  inGround(x, y, z) {
    const cx = Math.floor(x), cz = Math.floor(z), h = this.topY(cx, cz);
    return h >= 0 && y >= h + 1 && y < this._y(cx, cz, x - cx, z - cz);
  }

  /**
   * The highest S under the footprint [minX, maxX] x [minZ, maxZ], over smooth
   * columns whose wedge starts below `below`; -Infinity when there is none.
   */
  footprintY(minX, minZ, maxX, maxZ, below = Infinity) {
    let best = -Infinity;
    const x0 = Math.floor(minX), x1 = Math.max(x0, Math.ceil(maxX) - 1);
    const z0 = Math.floor(minZ), z1 = Math.max(z0, Math.ceil(maxZ) - 1);
    for (let cz = z0; cz <= z1; cz++) {
      const az = Math.max(0, minZ - cz), bz = Math.min(1, maxZ - cz);
      for (let cx = x0; cx <= x1; cx++) {
        const h = this.topY(cx, cz);
        if (h < 0 || h + 1 >= below) continue;
        const ax = Math.max(0, minX - cx), bx = Math.min(1, maxX - cx);
        // Piecewise linear: the maximum sits on a rectangle corner or where the diagonal crosses an edge.
        best = Math.max(best, this._y(cx, cz, ax, az), this._y(cx, cz, bx, az),
          this._y(cx, cz, ax, bz), this._y(cx, cz, bx, bz));
        const d0 = Math.max(ax, 1 - bz), d1 = Math.min(bx, 1 - az);
        if (d0 <= d1) best = Math.max(best, this._y(cx, cz, d0, 1 - d0), this._y(cx, cz, d1, 1 - d1));
      }
    }
    return best;
  }

  /**
   * The highest S of column (cx, cz) inside a convex `outline` ([x, z] corners
   * in order), -Infinity when they do not overlap or the column is not smooth.
   */
  outlineY(cx, cz, outline) {
    if (this.topY(cx, cz) < 0) return -Infinity;
    let polygon = outline;
    for (let k = 0; k < 4 && polygon.length; k++) {
      const axis = k < 2 ? 0 : 1, edge = (axis ? cz : cx) + (k & 1), sign = k & 1 ? -1 : 1, next = [];
      for (let i = 0; i < polygon.length; i++) {
        const a = polygon[i], b = polygon[(i + 1) % polygon.length];
        const da = (a[axis] - edge) * sign, db = (b[axis] - edge) * sign;
        if (da >= 0) next.push(a);
        if ((da >= 0) !== (db >= 0)) { const t = da / (da - db); next.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
      }
      polygon = next;
    }
    // Piecewise linear: a corner of the cut outline or a crossing of the diagonal.
    let best = -Infinity;
    for (let i = 0; i < polygon.length; i++) {
      const p = polygon[i], q = polygon[(i + 1) % polygon.length];
      best = Math.max(best, this._y(cx, cz, p[0] - cx, p[1] - cz));
      const d0 = p[0] - cx + p[1] - cz - 1, d1 = q[0] - cx + q[1] - cz - 1;
      if (d0 * d1 < 0) { const t = d0 / (d0 - d1), fx = p[0] + (q[0] - p[0]) * t - cx; best = Math.max(best, this._y(cx, cz, fx, 1 - fx)); }
    }
    return best;
  }

  /** True when an axis box overlaps the added wedge (test the voxels first). */
  boxHits(minX, minY, minZ, maxX, maxY, maxZ) {
    return this.footprintY(minX, minZ, maxX, maxZ, maxY) > minY;
  }

  /**
   * One column's two triangles against a ray (unit or not) over [t0, t1], the
   * stretch in which it crosses that column. A ray already under the surface at
   * t0 (it came through the side, or starts inside) hits there with the side
   * normal (nx, 0, nz) given. Returns { x, y: h, z, nx, ny, nz, t, ground: true }
   * with the column's top voxel as the cell, or null.
   */
  hitColumn(cx, cz, ox, oy, oz, dx, dy, dz, t0, t1, nx = 0, nz = 0) {
    if (!(cx >= 0 && cz >= 0 && cx < this.sx && cz < this.sz) || !this.template.smooth[cz * this.sx + cx]) return null;
    // Height range first (from the template): most rays never read the live voxel.
    const H = this.H, k = cz * this.width + cx;
    const ya = oy + dy * t0, yb = oy + dy * t1;
    const low = this.template.top[cz * this.sx + cx] + 1;
    if (ya < low && yb < low) return null;
    const peak = Math.max(H[k], H[k + 1], H[k + this.width], H[k + this.width + 1]) / GROUND_UNIT;
    if (ya > peak && yb > peak) return null;
    const h = this.topY(cx, cz);
    if (h < 0) return null;
    const lx = ox - cx, lz = oz - cz;
    // Height over the surface along the ray: continuous, linear on each side of the diagonal.
    const over = (t) => oy + dy * t - this._y(cx, cz, lx + dx * t, lz + dz * t);
    let a = t0, fa = over(t0);
    if (fa < -EPS && ya > h + 1 - EPS) return { x: cx, y: h, z: cz, nx, ny: 0, nz, t: t0, ground: true };
    const slant = dx + dz;
    const split = slant ? (1 - lx - lz) / slant : -1;
    for (let part = split > t0 && split < t1 ? 0 : 1; part < 2; part++) {
      const b = part ? t1 : split, fb = over(b);
      if (fb < -1e-9) {
        const t = fa > 0 ? a + (b - a) * fa / (fa - fb) : a;
        if (oy + dy * t < h + 1 - EPS) return null;
        const mid = (a + b) / 2;
        const n = this._normal(cx, cz, lx + dx * mid, lz + dz * mid, { x: 0, y: 1, z: 0 });
        return { x: cx, y: h, z: cz, nx: n.x, ny: n.y, nz: n.z, t, ground: true };
      }
      a = b; fa = fb;
    }
    return null;
  }

  /**
   * Where a ray that struck this column's ground leaves its solid run: back out
   * of the surface, out of the bottom of the top voxel, or at `leave`, where it
   * crosses an x/z wall of the column.
   */
  exitDistance(hit, ox, oy, oz, dx, dy, dz, leave) {
    const { x: cx, y: h, z: cz, t: t0 } = hit;
    let end = dy < 0 ? Math.min(leave, (h - oy) / dy) : leave;
    if (!Number.isFinite(end)) end = t0 + 2;
    const lx = ox - cx, lz = oz - cz;
    const over = (t) => oy + dy * t - this._y(cx, cz, lx + dx * t, lz + dz * t);
    const slant = dx + dz;
    const split = slant ? (1 - lx - lz) / slant : -1;
    let a = t0, fa = Math.min(0, over(t0));
    for (let part = split > t0 && split < end ? 0 : 1; part < 2; part++) {
      const b = part ? end : split, fb = over(b);
      if (fb > 1e-9) return a + (b - a) * -fa / (fb - fa);
      a = b; fa = fb;
    }
    return Math.max(t0, end);
  }

  /**
   * First hit of a ray on the added surface within maxDist (direction is
   * normalised, t is metres, as raycastVoxels). The voxels are not tested: take
   * the nearer of this and raycastVoxels.
   */
  raycast(ox, oy, oz, dx, dy, dz, maxDist) {
    const length = Math.hypot(dx, dy, dz);
    if (!(length > 0) || !Number.isFinite(ox + oy + oz + length) || !(maxDist >= 0)) return null;
    dx /= length; dy /= length; dz /= length;
    let x = Math.floor(ox), z = Math.floor(oz), t = 0, nx = 0, nz = 0;
    const stepX = dx > 0 ? 1 : -1, stepZ = dz > 0 ? 1 : -1;
    const deltaX = dx ? Math.abs(1 / dx) : Infinity, deltaZ = dz ? Math.abs(1 / dz) : Infinity;
    let nextX = dx ? (stepX > 0 ? x + 1 - ox : ox - x) * deltaX : Infinity;
    let nextZ = dz ? (stepZ > 0 ? z + 1 - oz : oz - z) * deltaZ : Infinity;
    for (let i = 0; i < 16384; i++) {
      const end = Math.min(nextX, nextZ, maxDist);
      const hit = this.hitColumn(x, z, ox, oy, oz, dx, dy, dz, t, end, nx, nz);
      if (hit) return hit;
      if (end >= maxDist) return null;
      if (nextX <= nextZ) { x += stepX; t = nextX; nextX += deltaX; nx = -stepX; nz = 0; }
      else { z += stepZ; t = nextZ; nextZ += deltaZ; nx = 0; nz = -stepZ; }
      // Gone for good: leaving the map, or above every possible surface and climbing.
      if ((x < 0 && dx <= 0) || (x >= this.sx && dx >= 0) || (z < 0 && dz <= 0) || (z >= this.sz && dz >= 0)) return null;
      const y = oy + dy * t;
      if ((y > 256 && dy >= 0) || (y < 0 && dy <= 0)) return null;
    }
    return null;
  }
}

/** The ground field a getter or world carries, or null. */
export const groundFieldOf = (source) => source?.groundField?.() ?? null;

/**
 * The `.groundField()` of a getter that wraps other voxel data (a replay's
 * recorded terrain): the live field of `source`, seen through `getBlock`.
 */
export function groundViewAccessor(source, getBlock) {
  let view = null;
  return () => {
    const live = source() ?? null;
    if (view?.template !== live?.template) view = live?.view(getBlock, getBlock.shapeAt) ?? null;
    return view;
  };
}

/**
 * Is a world-space point inside solid matter, ground wedge included:
 * pointSolid (voxels and shaped cells) or the surface of the field the
 * solidity function carries.
 */
export function solidPoint(solidAt, x, y, z) {
  return pointSolid(solidAt, x, y, z) || !!solidAt.groundField?.()?.inGround(x, y, z);
}

/** GroundField.groundY through a carrier: y unchanged without a field. */
export function liftToGround(source, x, z, y) {
  const field = source?.groundField?.();
  return field ? field.groundY(x, z, y) : y;
}

/**
 * Where a body of half width `halfW`, placed at height y on the voxels, rests:
 * raised onto the highest surface under its footprint, never lowered. (The point
 * value of liftToGround would leave its uphill side inside the slope.)
 */
export function restOnGround(source, x, y, z, halfW) {
  const field = source?.groundField?.();
  if (!field || !Number.isFinite(y)) return y;
  const top = field.footprintY(x - halfW + 1e-4, z - halfW + 1e-4, x + halfW - 1e-4, z + halfW - 1e-4, y + 0.05);
  return top > y ? top : y;
}
