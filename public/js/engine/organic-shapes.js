// High/Ultra "organic" terrain, render only. Natural materials get softened and
// ragged edges, small talus fills, rough rock faces, ragged borders between
// materials and sub-block debris (pebbles, rubble, hanging grass, leaf clumps).
// Collision, hit tests, damage, navigation and the wire stay whole voxels, so
// no drawn point leaves the voxel surface by more than MAX_DEVIATION.
//
// The shape is a pure function of a surface point and the voxels around it.
// Every face that shares a point therefore moves it identically, which keeps
// the mesh closed across blocks and chunks without any stitching. Any
// manufactured, architectural, damaged, fluid or map-border voxel at a point
// pins it to the voxel surface, so built things keep crisp edges and nothing
// can open a gap. A shaped cell (docs/voxel-shapes.md) pins every cell around
// it too: its sub-voxel faces lie exactly on the voxel surface.

import {
  AIR, GRASS, DIRT, STONE, SAND, LEAVES, DUST_ROCK, DUST_SANDSTONE, BB_SAND, BB_ROCK,
  MEADOW, DRY_GRASS, FIELD_WHEAT, MUD, SCORCHED_EARTH, GRAVEL, PINE_NEEDLES, PINE_LEAVES, BEDROCK, FLUID_BLOCKS,
  MC_CLAY, BAILEY_TURF, BAILEY_STRAW, BAILEY_EARTH, BAILEY_GRAVEL,
} from '../../../shared/world/blocks.js';
import { TILE } from './atlas.js';

/** Largest distance (m) any organic vertex or debris point leaves the voxel surface. */
export const MAX_DEVIATION = 0.125;
/** Longest displacement of a shaped vertex; a margin under MAX_DEVIATION. */
const REACH = 0.12;
/** Debris (pebbles, fringes, leaf clumps) is drawn within this camera distance. */
export const DEBRIS_RANGE = 46;
/**
 * Streamed battlefields shape the chunks this close to the viewer (square ring,
 * in 16 m chunks), debris included; farther out a shape is about two pixels.
 * Chunks left behind stay shaped and drop their debris past one ring more.
 * This is the ULTRA ring; HIGH passes its smaller `organicRadius`, which keeps
 * the ring's remeshes and triangles within the frame budget.
 */
export const SHAPE_RADIUS = 4;
/**
 * Outer lightweight cliff-chamfer ring (in 16 m chunks): rock silhouettes stay
 * naturally beveled out to 80 m even on HIGH (where `shapeRadius` is 2), with
 * zero interior roughness subdivision and zero pebble/rubble debris.
 */
export const CLIFF_SHAPE_RADIUS = 5;

export const SHAPE = Object.freeze({
  AIR: 0, CRISP: 1, TURF: 2, SOIL: 3, SAND: 4, GRAVEL: 5, ROCK: 6, FOLIAGE: 7, ROCK_FAR: 8,
});

// Per shape: convex rounding, concave fill, roughness (m), roughness damping on
// level surfaces (1 = tops stay flat) and edge raggedness (0..1).
// ROCK_FAR matches ROCK's edge chamfer and talus fill with zero face roughness,
// so flat cliff interiors stay single quads while silhouettes stay softened.
const CONVEX = [0, 0, 0.44, 0.45, 0.50, 0.44, 0.42, 0.34, 0.42];
const CONCAVE = [0, 0, 0.42, 0.48, 0.56, 0.50, 0.28, 0.00, 0.28];
const ROUGH = [0, 0, 0.000, 0.045, 0.000, 0.000, 0.080, 0.000, 0.000];
const LEVEL_DAMP = [0, 0, 1, 1, 1, 1, 0.7, 0, 1];
const RAGGED = [0, 0, 0.55, 0.60, 0.30, 0.70, 0.70, 0.55, 0.65];

// BAILEY_* (Citadel's ward) is concrete to the rules but is drawn as the ground
// it looks like.
const TURF_IDS = [GRASS, MEADOW, DRY_GRASS, FIELD_WHEAT, PINE_NEEDLES, BAILEY_TURF, BAILEY_STRAW];
const SOIL_IDS = [DIRT, MUD, SCORCHED_EARTH, BAILEY_EARTH];
/** Stone is architecture on arena maps; these maps use it as landscape. */
const ROCK_BY_MAP = Object.freeze({
  frontier: [STONE, DUST_ROCK],
  redrock: [STONE, DUST_ROCK, DUST_SANDSTONE],
  fjord: [STONE, DUST_ROCK, MC_CLAY],
  longwatch: [STONE, DUST_ROCK],
  canyon: [DUST_ROCK],
  bikini_bottom: [BB_ROCK],
});
/**
 * Footprints [x0, z0, x1, z1] (inclusive) where natural blocks are masonry and
 * stay exact: the Canyon aqueduct has DUST_ROCK piers (flatmap-canyon.js).
 */
const MASONRY_BY_MAP = Object.freeze({ canyon: [[75, 66, 118, 74]] });

/** Block id -> SHAPE for one map. Everything unlisted stays crisp. */
export function shapeTable(mapId = null) {
  const table = new Uint8Array(256).fill(SHAPE.CRISP);
  table[AIR] = SHAPE.AIR;
  for (const id of TURF_IDS) table[id] = SHAPE.TURF;
  for (const id of SOIL_IDS) table[id] = SHAPE.SOIL;
  table[SAND] = table[BB_SAND] = SHAPE.SAND;
  table[GRAVEL] = table[BAILEY_GRAVEL] = SHAPE.GRAVEL;
  table[LEAVES] = table[PINE_LEAVES] = SHAPE.FOLIAGE;
  for (const id of ROCK_BY_MAP[mapId] || []) table[id] = SHAPE.ROCK;
  return table;
}

// Which material creeps over which: a higher rank spills onto a lower one.
const SPILL_RANK = new Uint8Array(256);
for (const [id, rank] of [
  [GRASS, 16], [MEADOW, 16], [FIELD_WHEAT, 15], [DRY_GRASS, 14], [PINE_NEEDLES, 12],
  [MUD, 10], [SCORCHED_EARTH, 9], [DIRT, 8], [SAND, 6], [BB_SAND, 6], [GRAVEL, 4],
  [MC_CLAY, 3], [STONE, 2], [DUST_SANDSTONE, 2], [DUST_ROCK, 1],
  [BAILEY_TURF, 16], [BAILEY_STRAW, 14], [BAILEY_EARTH, 8], [BAILEY_GRAVEL, 4],
]) SPILL_RANK[id] = rank;
/** Ranks below this only receive (rock never creeps over anything). */
const MIN_GIVER = 4;

function hash(a, b, c, d) {
  let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(c, 1442695041) ^ Math.imul(d + 7, 144665);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Roughness noise on the half-block lattice, linear in between (quarter units). */
function roughNoise(qx, qy, qz) {
  if (qx & 1) return (roughNoise(qx - 1, qy, qz) + roughNoise(qx + 1, qy, qz)) / 2;
  if (qy & 1) return (roughNoise(qx, qy - 1, qz) + roughNoise(qx, qy + 1, qz)) / 2;
  if (qz & 1) return (roughNoise(qx, qy, qz - 1) + roughNoise(qx, qy, qz + 1)) / 2;
  return hash(qx >> 1, qy >> 1, qz >> 1, 11);
}

const EPS = 0.004;

/**
 * Shape sampler over one voxel view. `getBlock` is the view being meshed
 * (AIR outside the map), `isPinned(x, y, z)` marks cells that must stay exact
 * for this build (damage, boundary skins, chunks outside the detail ring).
 * `isShaped(x, y, z)` tells which cells carry a sub-voxel shape, at any
 * distance from the cells meshed; null when none does.
 * All lattice coordinates `q` are in quarter blocks.
 */
export class OrganicShapes {
  constructor({ mapId = null, table = shapeTable(mapId), dimensions, getBlock, isPinned = null, isShaped = null, rockOnly = null }) {
    this.mapId = mapId;
    this.table = table;
    this.masonry = MASONRY_BY_MAP[mapId] || null;
    this.dimensions = dimensions;
    this.getBlock = getBlock;
    this.isPinned = isPinned;
    this.isShaped = isShaped;
    this.rockOnly = rockOnly;
    this.cache = null;
    this.scratch = new Float64Array(8);   // dx, dy, dz, shape sign, dir xyz, rough amplitude
  }

  /** Cache cell shapes for one chunk build (a two-cell halo around it). */
  beginChunk(x0, z0) {
    const SY = this.dimensions.sy;
    const w = 20, h = SY + 4;
    if (!this.cacheData || this.cacheData.length !== w * w * h) this.cacheData = new Uint8Array(w * w * h);
    this.cacheData.fill(255);
    this.cache = { x0: x0 - 2, z0: z0 - 2, w, h };
    return this;
  }

  cell(x, y, z) {
    const c = this.cache;
    if (c) {
      const lx = x - c.x0, lz = z - c.z0, ly = y + 2;
      if (lx >= 0 && lz >= 0 && ly >= 0 && lx < c.w && lz < c.w && ly < c.h) {
        const i = lx + c.w * (lz + c.w * ly);
        let v = this.cacheData[i];
        if (v === 255) v = this.cacheData[i] = this.sample(x, y, z);
        return v;
      }
    }
    return this.sample(x, y, z);
  }

  sample(x, y, z) {
    const { sx: SX, sy: SY, sz: SZ } = this.dimensions;
    if (y < 0) return SHAPE.CRISP;
    if (y >= SY || x < 0 || z < 0 || x >= SX || z >= SZ) return SHAPE.AIR;
    const id = this.getBlock(x, y, z);
    if (id === AIR) return SHAPE.AIR;
    if (this.isPinned?.(x, y, z) || this.besideShaped(x, y, z) || this.architectural(x, y, z, id)) return SHAPE.CRISP;
    const shape = this.table[id] ?? SHAPE.CRISP;
    if (this.rockOnly?.(x, y, z)) return shape === SHAPE.ROCK ? SHAPE.ROCK_FAR : SHAPE.CRISP;
    return shape;
  }

  /** A shaped cell within Chebyshev distance 1 (the cell itself included). */
  besideShaped(x, y, z) {
    const isShaped = this.isShaped;
    if (!isShaped) return false;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) if (isShaped(x + dx, y + dy, z + dz)) return true;
      }
    }
    return false;
  }

  /**
   * Natural material used as building material: inside a masonry footprint, or
   * rock that touches a manufactured block (mixed masonry, foundations,
   * buttresses) or is not part of any solid 2x2 footprint (walls, their
   * corners, piers). Reads one cell around, so an edit next to a chunk border
   * can change it from the other side.
   */
  architectural(x, y, z, id) {
    if (this.masonry) {
      for (const [x0, z0, x1, z1] of this.masonry) if (x >= x0 && x <= x1 && z >= z0 && z <= z1) return true;
    }
    if (this.table[id] !== SHAPE.ROCK) return false;
    // Ironfjord glacial blue ice (MC_CLAY) is purely natural landscape — even thin coastal shelves round organically
    // (shared edges against crisp masonry stay watertight via displace()).
    if (this.mapId === 'fjord' && id === MC_CLAY) return false;
    for (let d = 0; d < 6; d++) {
      const [ox, oy, oz] = AXIS_DIRS[d];
      const other = this.getBlock(x + ox, y + oy, z + oz);
      if (this.table[other] === SHAPE.CRISP && other !== BEDROCK && !FLUID_BLOCKS.has(other)) return true;
    }
    // Ironfjord architecture uses DUST_SANDSTONE/COBBLE_WALL/CONCRETE, never raw STONE/DUST_ROCK walls, so standalone
    // granite boulders and alpine ridge crests stay organic instead of being pinned by the 2x2 wall heuristic.
    if (this.mapId === 'fjord') return false;
    const solid = (ox, oz) => this.getBlock(x + ox, y, z + oz) !== AIR;
    for (let c = 0; c < 4; c++) {
      const [ox, oz] = CORNER_DIRS[c];
      if (solid(ox, 0) && solid(0, oz) && solid(ox, oz)) return false;
    }
    return true;
  }

  /** True for natural ground material (not rock used as masonry): drawn without the ruled edge lip. */
  natural(x, y, z, id) {
    return this.table[id] !== SHAPE.CRISP && !this.architectural(x, y, z, id);
  }

  /**
   * True for blocks that are built: they keep flat faces and the edge lip, and
   * no material creeps onto or from them. Every shaped cell counts, so spill and
   * debris never grow on a sill or a curb.
   */
  built(x, y, z, id) {
    return !!this.isShaped?.(x, y, z) || !this.natural(x, y, z, id);
  }

  /**
   * Offset of the surface point q into `scratch`. Returns false (zero offset)
   * for pinned points and points off the surface. The offset runs along a unit
   * vector and is at most REACH long, so corners deviate no more than faces.
   */
  displace(qx, qy, qz) {
    const out = this.scratch;
    out[0] = out[1] = out[2] = out[3] = out[7] = 0;
    const { sx: SX, sz: SZ } = this.dimensions;
    if (qx <= 0 || qz <= 0 || qy <= 0 || qx >= SX * 4 || qz >= SZ * 4) return false;
    const ax = (qx & 3) === 0, ay = (qy & 3) === 0, az = (qz & 3) === 0;
    const xh = qx >> 2, yh = qy >> 2, zh = qz >> 2;
    let solid = 0, foliage = 0, gx = 0, gy = 0, gz = 0;
    let convex = 0, concave = 0, rough = 0, damp = 0, ragged = 0;
    for (let x = ax ? xh - 1 : xh; x <= xh; x++) {
      for (let y = ay ? yh - 1 : yh; y <= yh; y++) {
        for (let z = az ? zh - 1 : zh; z <= zh; z++) {
          const s = this.cell(x, y, z);
          if (s === SHAPE.AIR) continue;
          if (s === SHAPE.CRISP) return false;
          solid++;
          if (s === SHAPE.FOLIAGE) foliage++;
          if (ax) gx += x === xh ? 1 : -1;
          if (ay) gy += y === yh ? 1 : -1;
          if (az) gz += z === zh ? 1 : -1;
          convex += CONVEX[s]; concave += CONCAVE[s]; rough += ROUGH[s]; damp += LEVEL_DAMP[s]; ragged += RAGGED[s];
        }
      }
    }
    const n = (ax ? 2 : 1) * (ay ? 2 : 1) * (az ? 2 : 1);
    if (solid === 0 || solid === n) return false;
    // Foliage is see-through towards other blocks: both draw there, so pin.
    if (foliage > 0 && foliage !== solid) return false;
    const len = Math.sqrt(gx * gx + gy * gy + gz * gz);
    if (len < 1e-6) return false;
    // Unit vector into the solid; the occupancy ratio says how convex the point is.
    const dx = gx / len, dy = gy / len, dz = gz / len;
    const sign = 0.5 - solid / n;
    const inv = 1 / solid;
    let amp = 0;
    if (sign !== 0) {
      const jitter = hash(qx, qy, qz, 3) * 2 - 1;
      amp = sign * (sign > 0 ? convex : concave) * inv * (1 + ragged * inv * jitter);
    }
    let roughAmp = 0;
    if (rough > 0) {
      roughAmp = rough * inv * (1 - Math.abs(dy) * damp * inv);
      if (roughAmp > 1e-4) amp += roughAmp * roughNoise(qx, qy, qz);
    }
    // Offsets too small to see are exactly zero, so "does this edge bend" and
    // the vertex itself can never disagree between two faces.
    if (Math.abs(amp) < EPS) amp = 0;
    else amp = Math.max(-REACH, Math.min(REACH, amp));
    out[0] = dx * amp;
    out[1] = dy * amp;
    out[2] = dz * amp;
    out[3] = sign;
    out[4] = dx; out[5] = dy; out[6] = dz;
    out[7] = roughAmp;
    return true;
  }

  moved(qx, qy, qz) {
    if (!this.displace(qx, qy, qz)) return false;
    const o = this.scratch;
    return o[0] !== 0 || o[1] !== 0 || o[2] !== 0;
  }

  /**
   * The quarter steps (0..4) a block edge needs. A pure function of the edge,
   * so both faces on it agree: feature lines get their midpoint, an edge
   * leaving a rounded corner gets a chamfer step next to it.
   */
  edgeSteps(qx, qy, qz, ex, ey, ez) {
    if (this.moved(qx + 2 * ex, qy + 2 * ey, qz + 2 * ez)) return 0b10101;
    let mask = 0b10001;
    if (this.moved(qx, qy, qz)) mask |= 0b00010;
    if (this.moved(qx + 4 * ex, qy + 4 * ey, qz + 4 * ez)) mask |= 0b01000;
    return mask;
  }

  /** True when a face of this cell cannot move at all: skips the sampling. */
  flatFace(wx, wy, wz, fd) {
    const own = this.cell(wx, wy, wz);
    if (own === SHAPE.CRISP) return true;
    if (ROUGH[own] > 0) return false;
    const [nx, ny, nz] = fd.n, [ux, uy, uz] = fd.u, [vx, vy, vz] = fd.v;
    for (let a = -1; a <= 1; a++) {
      for (let b = -1; b <= 1; b++) {
        const x = wx + a * ux + b * vx, y = wy + a * uy + b * vy, z = wz + a * uz + b * vz;
        const under = this.cell(x, y, z);
        if (under === SHAPE.AIR || ROUGH[under] > 0 || (under === SHAPE.FOLIAGE) !== (own === SHAPE.FOLIAGE)) return false;
        if (this.cell(x + nx, y + ny, z + nz) !== SHAPE.AIR) return false;
      }
    }
    return true;
  }

  /**
   * Subdivided shape of one visible face, or null when it stays a flat quad.
   * `U`/`V` are quarter steps along the face frame; `points` holds per grid
   * vertex (row = V) offset xyz, normal xyz and a rim tone.
   */
  faceGrid(wx, wy, wz, fd) {
    if (this.flatFace(wx, wy, wz, fd)) return null;
    const [ux, uy, uz] = fd.u, [vx, vy, vz] = fd.v;
    const bx = (wx + fd.o[0]) * 4, by = (wy + fd.o[1]) * 4, bz = (wz + fd.o[2]) * 4;
    const bottom = this.edgeSteps(bx, by, bz, ux, uy, uz);
    const top = this.edgeSteps(bx + 4 * vx, by + 4 * vy, bz + 4 * vz, ux, uy, uz);
    const left = this.edgeSteps(bx, by, bz, vx, vy, vz);
    const right = this.edgeSteps(bx + 4 * ux, by + 4 * uy, bz + 4 * uz, vx, vy, vz);
    let um = bottom | top, vm = left | right;
    if (this.moved(bx + 2 * (ux + vx), by + 2 * (uy + vy), bz + 2 * (uz + vz))) { um |= 0b100; vm |= 0b100; }
    if (um === 0b10001 && vm === 0b10001
      && !this.moved(bx, by, bz) && !this.moved(bx + 4 * ux, by + 4 * uy, bz + 4 * uz)
      && !this.moved(bx + 4 * vx, by + 4 * vy, bz + 4 * vz)
      && !this.moved(bx + 4 * (ux + vx), by + 4 * (uy + vy), bz + 4 * (uz + vz))) return null;

    const U = STEPS[um], V = STEPS[vm];
    const points = new Float32Array(U.length * V.length * 7);
    let at = 0;
    for (let j = 0; j < V.length; j++) {
      for (let i = 0; i < U.length; i++, at += 7) {
        const a = U[i], b = V[j];
        // A boundary vertex the shared edge does not use lies on that edge's
        // straight segment, so a finer face never leaves a crack beside it.
        if ((b === 0 || b === 4) && !((b ? top : bottom) >> a & 1)) {
          this.between(points, at, b ? top : bottom, a, bx + b * vx, by + b * vy, bz + b * vz, ux, uy, uz, fd);
        } else if ((a === 0 || a === 4) && !((a ? right : left) >> b & 1)) {
          this.between(points, at, a ? right : left, b, bx + a * ux, by + a * uy, bz + a * uz, vx, vy, vz, fd);
        } else {
          this.vertex(points, at, bx + a * ux + b * vx, by + a * uy + b * vy, bz + a * uz + b * vz, fd);
        }
      }
    }
    return { U, V, points };
  }

  between(points, at, mask, step, qx, qy, qz, ex, ey, ez, fd) {
    let lo = step - 1, hi = step + 1;
    while (!(mask >> lo & 1)) lo--;
    while (!(mask >> hi & 1)) hi++;
    const t = (step - lo) / (hi - lo);
    this.vertex(BETWEEN_A, 0, qx + lo * ex, qy + lo * ey, qz + lo * ez, fd);
    this.vertex(BETWEEN_B, 0, qx + hi * ex, qy + hi * ey, qz + hi * ez, fd);
    for (let k = 0; k < 7; k++) points[at + k] = BETWEEN_A[k] + (BETWEEN_B[k] - BETWEEN_A[k]) * t;
  }

  vertex(points, at, qx, qy, qz, fd) {
    const hit = this.displace(qx, qy, qz);
    const o = this.scratch;
    let nx = fd.n[0], ny = fd.n[1], nz = fd.n[2], tone = 1;
    points[at] = o[0]; points[at + 1] = o[1]; points[at + 2] = o[2];
    if (hit) {
      const axes = Number((qx & 3) === 0) + Number((qy & 3) === 0) + Number((qz & 3) === 0);
      if (axes > 1 && o[3] !== 0) {
        // Feature points shade towards the outward diagonal, which is what
        // reads as a rounded edge rather than a chamfer.
        const w = o[3] > 0 ? 0.74 : 0.5;
        nx += (-o[4] - nx) * w; ny += (-o[5] - ny) * w; nz += (-o[6] - nz) * w;
        tone = o[3] > 0 ? 1.05 : 0.9;
      }
      if (o[7] > 0) {
        const [ux, uy, uz] = fd.u, [vx, vy, vz] = fd.v;
        const du = (roughNoise(qx + 2 * ux, qy + 2 * uy, qz + 2 * uz) - roughNoise(qx - 2 * ux, qy - 2 * uy, qz - 2 * uz)) * o[7] * 1.6;
        const dv = (roughNoise(qx + 2 * vx, qy + 2 * vy, qz + 2 * vz) - roughNoise(qx - 2 * vx, qy - 2 * vy, qz - 2 * vz)) * o[7] * 1.6;
        nx += du * ux + dv * vx; ny += du * uy + dv * vy; nz += du * uz + dv * vz;
        // Recesses catch less light than the proud facets around them.
        tone *= 1.05 - 0.15 * roughNoise(qx, qy, qz);
      }
    }
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    points[at + 3] = nx / len; points[at + 4] = ny / len; points[at + 5] = nz / len;
    points[at + 6] = tone;
  }

  /**
   * Material creeping onto a visible face of natural ground from its in-plane
   * neighbours: { layer, mask } in face-frame terms (mask bits 0-3 edges -u,
   * +u, -v, +v; bits 4-7 corners in vertex order), or null. Built blocks never
   * receive or give, so paving, floors and walls keep exact joints.
   */
  spill(wx, wy, wz, f, fd, id, resolveTile) {
    const rank = SPILL_RANK[id];
    if (f === 3 || !rank || this.built(wx, wy, wz, id)) return null;
    const up = f === 2, tile = resolveTile(id, f, wx, wy, wz);
    const [nx, ny, nz] = fd.n, [ux, uy, uz] = fd.u, [vx, vy, vz] = fd.v;
    let best = 0, layer = -1, mask = 0;
    const consider = (du, dv, bit) => {
      const x = wx + du * ux + dv * vx, y = wy + du * uy + dv * vy, z = wz + du * uz + dv * vz;
      const other = this.getBlock(x, y, z);
      if (other === AIR || other === id) return;
      const theirs = SPILL_RANK[other];
      // Tops: loose ground creeps downhill in rank. Sides: strata drip, turf never.
      if (!theirs || (up ? theirs <= rank || theirs < MIN_GIVER : theirs > 10)) return;
      if (this.getBlock(x + nx, y + ny, z + nz) !== AIR || this.built(x, y, z, other)) return;
      const skin = resolveTile(other, f, x, y, z);
      if (skin === tile) return;
      // One material per face. An edge neighbour outranks any corner one, or a
      // stronger corner blob would leave a whole side of the face straight.
      const score = bit < 16 ? theirs + 32 : theirs;
      if (score > best) { best = score; layer = skin; mask = 0; }
      if (skin === layer) mask |= bit;
    };
    if (up) {
      for (let e = 0; e < 4; e++) consider(EDGE_DIRS[e][0], EDGE_DIRS[e][1], 1 << e);
      for (let c = 0; c < 4; c++) consider(CORNER_DIRS[c][0], CORNER_DIRS[c][1], 16 << c);
    } else {
      // The face frame of every side face has +v pointing up.
      consider(0, 1, 8);
    }
    return layer < 0 ? null : { layer, mask };
  }

  // -------------------------------------------------------------- debris

  /**
   * Sub-block debris belonging to one visible face, appended to terrain
   * buckets: `solid` (opaque material) or `leaf` (cutout material). Placement
   * hashes the cell, so it survives every remesh unchanged and goes with it.
   * Only natural cells carry it; built floors stay clean.
   */
  debris(solid, leaf, wx, wy, wz, f, fd, id, resolveTile, light) {
    const shape = this.cell(wx, wy, wz);
    if (shape === SHAPE.AIR || shape === SHAPE.CRISP) return;
    if (shape === SHAPE.FOLIAGE) {
      // Only into open air: a canopy face against glass or other leaves is
      // drawn too, and a clump there would stick into that block.
      const [nx, ny, nz] = fd.n;
      if (this.leafClumps !== false && this.getBlock(wx + nx, wy + ny, wz + nz) === AIR) {
        this.clumps(leaf, wx, wy, wz, f, fd, id, resolveTile, light);
      }
      return;
    }
    if (f !== 2 || this.getBlock(wx, wy + 1, wz) !== AIR) return;
    // Rubble gathers at the foot of natural walls.
    for (let d = 0; d < 4; d++) {
      const [dx, dz] = SIDE_DIRS[d];
      const wall = this.cell(wx + dx, wy + 1, wz + dz);
      if (wall === SHAPE.ROCK || wall === SHAPE.ROCK_FAR || wall === SHAPE.SOIL || wall === SHAPE.GRAVEL || wall === SHAPE.TURF) {
        this.footRubble(solid, wx, wy, wz, dx, dz, wall, this.getBlock(wx + dx, wy + 1, wz + dz), resolveTile, light);
      }
    }
    const tile = resolveTile(id, 2, wx, wy, wz);
    if (shape === SHAPE.TURF) {
      for (let d = 0; d < 4; d++) {
        const [dx, dz] = SIDE_DIRS[d];
        if (this.cell(wx + dx, wy, wz + dz) === SHAPE.AIR && this.cell(wx + dx, wy + 1, wz + dz) === SHAPE.AIR) {
          this.fringe(solid, wx, wy, wz, dx, dz, tile, light);
        }
      }
    }
    // Keep clear of rounded edges, where the surface drops away, and of the
    // strip a stronger neighbour creeps onto.
    const rank = SPILL_RANK[this.getBlock(wx, wy, wz)];
    const inset = (dx, dz) => (this.cell(wx + dx, wy, wz + dz) === SHAPE.AIR
      || SPILL_RANK[this.getBlock(wx + dx, wy, wz + dz)] > Math.max(rank, MIN_GIVER - 1) ? 0.26 : 0.06);
    const kind = this.debrisKind(shape);
    this.pebbles(solid, wx, wy, wz, kind, kind.block ? resolveTile(kind.block, 2, wx, wy, wz) : tile, light,
      inset(-1, 0), 1 - inset(1, 0), inset(0, -1), 1 - inset(0, 1));
  }

  /**
   * Pebbles and foot rubble of a smooth column's surface (docs/smooth-ground.md,
   * its top voxel is pinned): placed as on a flat top at h + 1, then each vertex
   * is raised by `lift(x, z)`, the surface height above that level.
   */
  scatter(bucket, wx, h, wz, id, resolveTile, light, lift) {
    const shape = this.table[id] ?? SHAPE.CRISP, kind = this.debrisKind(shape);
    if (!kind) return;
    const first = bucket.verts;
    for (let d = 0; d < 4; d++) {
      const [dx, dz] = SIDE_DIRS[d];
      const wall = this.cell(wx + dx, h + 1, wz + dz);
      if (wall === SHAPE.ROCK || wall === SHAPE.ROCK_FAR || wall === SHAPE.SOIL || wall === SHAPE.GRAVEL || wall === SHAPE.TURF) {
        this.footRubble(bucket, wx, h, wz, dx, dz, wall, this.getBlock(wx + dx, h + 1, wz + dz), resolveTile, light);
      }
    }
    const tile = kind.block ? resolveTile(kind.block, 2, wx, h, wz) : resolveTile(id, 2, wx, h, wz);
    this.pebbles(bucket, wx, h, wz, kind, tile, light, 0.06, 0.94, 0.06, 0.94);
    const pos = bucket.pos.array;
    for (let v = first; v < bucket.verts; v++) pos[v * 3 + 1] += lift(pos[v * 3], pos[v * 3 + 2]);
  }

  debrisKind(shape) {
    if (this.mapId === 'fjord') {
      if (shape === SHAPE.SAND) return FJORD_SNOW_DEBRIS;
      if (shape === SHAPE.TURF) return FJORD_TURF_DEBRIS;
    }
    return DEBRIS[shape];
  }

  pebbles(bucket, wx, wy, wz, kind, tile, light, x0, x1, z0, z1) {
    const count = Math.floor(kind.count) + (hash(wx, wy, wz, 40) < kind.count % 1 ? 1 : 0);
    for (let n = 0; n < count; n++) {
      const salt = 50 + n * 7;
      const size = hash(wx, wy, wz, salt + 2);
      const r = kind.min + (kind.max - kind.min) * size * size;
      const x = wx + x0 + hash(wx, wy, wz, salt) * (x1 - x0);
      const z = wz + z0 + hash(wx, wy, wz, salt + 1) * (z1 - z0);
      const shade = light * (kind.tone[0] + hash(wx, wy, wz, salt + 3) * (kind.tone[1] - kind.tone[0]));
      pebble(bucket, x, wy + 1, z, r, Math.min(MAX_DEVIATION - 0.012, r * (0.4 + 0.3 * hash(wx, wy, wz, salt + 4))),
        tile, shade, kind.tint, wx * 92821 + wy * 68917 + wz * 31337 + salt);
    }
  }

  footRubble(bucket, wx, wy, wz, dx, dz, wallShape, wallId, resolveTile, light) {
    const salt = 200 + (dx + 1) * 11 + (dz + 1) * 5;
    const count = Math.floor(hash(wx, wy, wz, salt) * 3);
    const layer = (wallShape === SHAPE.ROCK || wallShape === SHAPE.ROCK_FAR) ? resolveTile(wallId, 0, wx + dx, wy + 1, wz + dz)
      : wallShape === SHAPE.GRAVEL ? resolveTile(GRAVEL, 2, wx + dx, wy + 1, wz + dz)
      : resolveTile(DIRT, 2, wx + dx, wy + 1, wz + dz);
    for (let n = 0; n < count; n++) {
      const s = salt + 1 + n * 9;
      const r = 0.04 + hash(wx, wy, wz, s) * 0.06;
      const along = 0.08 + hash(wx, wy, wz, s + 1) * 0.84;
      const out = 0.5 - r * 0.55 - hash(wx, wy, wz, s + 2) * 0.16;
      const x = wx + 0.5 + dx * out + (dz ? along - 0.5 : 0);
      const z = wz + 0.5 + dz * out + (dx ? along - 0.5 : 0);
      pebble(bucket, x, wy + 1, z, r, Math.min(MAX_DEVIATION - 0.012, r * 0.72), layer,
        light * (0.78 + hash(wx, wy, wz, s + 3) * 0.24), NEUTRAL, wx * 7919 + wz * 104729 + wy + s);
    }
  }

  /** Grass hanging over a turf block's rounded edge, in uneven tufts. */
  fringe(bucket, wx, wy, wz, dx, dz, layer, light) {
    const blades = 7;
    for (let n = 0; n < blades; n++) {
      const s = 300 + (dx + 1) * 40 + (dz + 1) * 17 + n * 5;
      const size = hash(wx, wy, wz, s + 3);
      if (size < 0.18) continue;
      const along = (n + hash(wx, wy, wz, s)) / blades;
      const width = 0.025 + hash(wx, wy, wz, s + 1) * 0.045;
      const out = 0.01 + hash(wx, wy, wz, s + 2) * 0.06;
      const drop = 0.08 + size * size * 0.2;
      const ex = wx + 0.5 + dx * 0.5, ez = wz + 0.5 + dz * 0.5;
      const ax = dz ? 1 : 0, az = dx ? 1 : 0;
      const t = along - 0.5, y = wy + 1 - 0.06;
      const bx = ex - dx * 0.11 + ax * t, bz = ez - dz * 0.11 + az * t;
      const lean = (hash(wx, wy, wz, s + 4) - 0.5) * 0.16;
      const k = light * (0.84 + hash(wx, wy, wz, s + 2) * 0.2);
      doubleTriangle(bucket,
        [bx - ax * width, y, bz - az * width], [bx + ax * width, y, bz + az * width],
        [ex + dx * out + ax * (t + lean), wy + 1 - drop, ez + dz * out + az * (t + lean)],
        [dx * 0.45, 0.89, dz * 0.45], layer, [k, k, k * 0.92], [k * 0.94, k * 0.93, k * 0.82]);
    }
  }

  /**
   * Leaf clumps that break up the flat faces of a canopy block: small tilted
   * cards cut out of the leaf tile, so their outline is leaves, not a point.
   */
  clumps(bucket, wx, wy, wz, f, fd, id, resolveTile, light) {
    const [nx, ny, nz] = fd.n, [ux, uy, uz] = fd.u, [vx, vy, vz] = fd.v;
    const bx = wx + fd.o[0], by = wy + fd.o[1], bz = wz + fd.o[2];
    // Pine foliage has a solid tile: borrow the broadleaf holes, tinted to pine.
    const pine = id === PINE_LEAVES;
    const layer = pine ? TILE.FRONTIER_LEAVES : resolveTile(id, f, wx, wy, wz);
    const tint = pine ? PINE_TINT : NEUTRAL;
    for (let n = 0; n < 2; n++) {
      const s = 400 + f * 23 + n * 9;
      const a = 0.24 + hash(wx, wy, wz, s) * 0.52, b = 0.24 + hash(wx, wy, wz, s + 1) * 0.52;
      const spin = hash(wx, wy, wz, s + 2) * Math.PI * 2;
      const cu = Math.cos(spin), cv = Math.sin(spin);
      const half = 0.11 + hash(wx, wy, wz, s + 3) * 0.05;
      const reach = 0.065 + hash(wx, wy, wz, s + 4) * 0.045;
      // Root edge sunk into the canopy, outer edge standing proud of the face.
      const px = bx + a * ux + b * vx, py = by + a * uy + b * vy, pz = bz + a * uz + b * vz;
      const corner = (side, along, depth) => {
        const du = side * cu - along * cv, dv = side * cv + along * cu;
        return [
          px + half * (du * ux + dv * vx) + nx * depth,
          py + half * (du * uy + dv * vy) + ny * depth,
          pz + half * (du * uz + dv * vz) + nz * depth,
        ];
      };
      const k = light * (0.94 + hash(wx, wy, wz, s + 5) * 0.3);
      leafCard(bucket,
        [corner(-1, -1, -0.03), corner(1, -1, -0.03), corner(1, 1, reach), corner(-1, 1, reach)],
        [nx * 0.8, Math.max(ny * 0.8, 0.35), nz * 0.8], layer,
        hash(wx, wy, wz, s + 6) * 0.55, hash(wx, wy, wz, s + 7) * 0.55,
        [k * 0.86 * tint[0], k * 0.86 * tint[1], k * 0.86 * tint[2]],
        [k * 1.1 * tint[0], k * 1.1 * tint[1], k * tint[2]]);
    }
  }
}

const STEPS = Array.from({ length: 32 }, (_, mask) => Object.freeze([0, 1, 2, 3, 4].filter((i) => mask >> i & 1)));
const BETWEEN_A = new Float32Array(7), BETWEEN_B = new Float32Array(7);
const EDGE_DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const CORNER_DIRS = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
const SIDE_DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const AXIS_DIRS = [[-1, 0, 0], [1, 0, 0], [0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1]];
const NEUTRAL = [1, 1, 1];
/** Linear-space ratio of the pine needle colour to the borrowed leaf tile. */
const PINE_TINT = [0.46, 1.05, 1.7];
// Pebbles per exposed top block, radius range, brightness range, tint, optional block override.
const DEBRIS = {
  [SHAPE.TURF]: { count: 0.16, min: 0.025, max: 0.06, tone: [0.5, 0.7], tint: [1, 0.95, 0.86], block: STONE },
  [SHAPE.SOIL]: { count: 1.1, min: 0.022, max: 0.075, tone: [0.78, 1.08], tint: [1.02, 1, 0.96], block: null },
  [SHAPE.SAND]: { count: 0.3, min: 0.016, max: 0.045, tone: [0.7, 0.92], tint: [1, 0.96, 0.9], block: null },
  [SHAPE.GRAVEL]: { count: 0.9, min: 0.046, max: 0.08, tone: [0.9, 1.1], tint: NEUTRAL, block: null },
  [SHAPE.ROCK]: { count: 0.5, min: 0.03, max: 0.085, tone: [0.76, 1.02], tint: NEUTRAL, block: null },
};
const FJORD_SNOW_DEBRIS = { count: 0.3, min: 0.016, max: 0.045, tone: [0.86, 1.02], tint: [0.95, 0.98, 1.03], block: null };
const FJORD_TURF_DEBRIS = { count: 0.16, min: 0.025, max: 0.06, tone: [0.56, 0.78], tint: [0.95, 0.98, 1.02], block: STONE };

function pushVertex(bucket, x, y, z, nx, ny, nz, r, g, b, u, v, layer) {
  bucket.pos.push(x, y, z);
  bucket.nrm.push(nx, ny, nz);
  bucket.col.push(r, g, b);
  bucket.uv.push(u, v);
  bucket.layer.push(layer);
  bucket.aux.push(0, 0, 0, 0);
}

/**
 * Low rounded stone: a ring on the ground and a crown of three points, shaded
 * smooth and only slightly darker where it meets the floor.
 */
function pebble(bucket, cx, cy, cz, r, h, layer, shade, tint, seed) {
  const spin = hash(seed, 1, 2, 3) * Math.PI * 2;
  // The whole tile shrunk onto the stone: a small cut-out of it can land on one
  // dark patch and read as a hole in the floor.
  const texel = 0.36 / r;
  const base = bucket.verts;
  const add = (turn, radius, y, out, up, light) => {
    const a = spin - turn * Math.PI * 2;
    const dx = Math.cos(a), dz = Math.sin(a);
    // Normals stay close to upright: under a low sun a shaded flank reads as a
    // pinhole.
    pushVertex(bucket, cx + dx * radius, y, cz + dz * radius, dx * out, up, dz * out,
      light * tint[0], light * tint[1], light * tint[2], 0.5 + dx * radius * texel, 0.5 + dz * radius * texel, layer);
  };
  // Crumbs are only a few pixels wide: three sides and a point are enough.
  if (r < 0.05) {
    for (let i = 0; i < 3; i++) {
      add(i / 3, r * (0.9 + hash(seed, i, 5, 7) * 0.45), cy - 0.008, 0.15, 0.99, shade * 0.95);
    }
    add(0, 0, cy + h * 0.8, 0, 1, shade);
    bucket.index.push(base, base + 1, base + 3, base + 1, base + 2, base + 3, base + 2, base, base + 3);
    bucket.verts += 4;
    return;
  }
  for (let i = 0; i < 5; i++) {
    add(i / 5, r * (0.82 + hash(seed, i, 5, 7) * 0.4), cy - 0.008, 0.22, 0.975, shade * 0.92);
  }
  const crown = [0.2, 0.6, 0.9];
  for (let i = 0; i < 3; i++) {
    add(crown[i], r * (0.42 + hash(seed, i, 7, 11) * 0.24), cy + h * (0.8 + hash(seed, i, 11, 13) * 0.2),
      0.12, 0.993, shade * 1.03);
  }
  for (const [a, b, c] of PEBBLE_TRIANGLES) bucket.index.push(base + a, base + b, base + c);
  bucket.verts += 8;
}

// 0-4 ground ring, 5-7 crown.
const PEBBLE_TRIANGLES = [
  [0, 1, 5], [1, 2, 5], [2, 6, 5], [2, 3, 6], [3, 4, 6], [4, 7, 6], [4, 0, 7], [0, 5, 7], [5, 6, 7],
];

/** One thin blade, visible from both sides. */
function doubleTriangle(bucket, a, b, tip, normal, layer, rootColor, tipColor) {
  const len = Math.hypot(normal[0], normal[1], normal[2]) || 1;
  const nx = normal[0] / len, ny = normal[1] / len, nz = normal[2] / len;
  const base = bucket.verts;
  pushVertex(bucket, a[0], a[1], a[2], nx, ny, nz, rootColor[0], rootColor[1], rootColor[2], 0.28, 0.12, layer);
  pushVertex(bucket, b[0], b[1], b[2], nx, ny, nz, rootColor[0], rootColor[1], rootColor[2], 0.5, 0.12, layer);
  pushVertex(bucket, tip[0], tip[1], tip[2], nx, ny, nz, tipColor[0], tipColor[1], tipColor[2], 0.39, 0.3, layer);
  bucket.index.push(base, base + 1, base + 2, base, base + 2, base + 1);
  bucket.verts += 3;
}

/** A two-sided quad showing a 0.45 tile window; the cutout holes shape it. */
function leafCard(bucket, corners, normal, layer, tu, tv, rootColor, tipColor) {
  const len = Math.hypot(normal[0], normal[1], normal[2]) || 1;
  const nx = normal[0] / len, ny = normal[1] / len, nz = normal[2] / len;
  const base = bucket.verts;
  for (let c = 0; c < 4; c++) {
    const p = corners[c], color = c < 2 ? rootColor : tipColor;
    pushVertex(bucket, p[0], p[1], p[2], nx, ny, nz, color[0], color[1], color[2],
      tu + (c === 1 || c === 2 ? 0.45 : 0), tv + (c < 2 ? 0 : 0.45), layer);
  }
  bucket.index.push(base, base + 1, base + 2, base, base + 2, base + 3,
    base, base + 2, base + 1, base, base + 3, base + 2);
  bucket.verts += 4;
}

/**
 * Fragment code for creeping materials. terrainAux.z holds the neighbour's
 * texture layer, .w the tile-space edge (1,2,4,8) and corner (16..128) bits.
 * Tops get a ragged fringe about 0.2 block wide, sides about half that.
 * Sets `terrainCreep` (0..1 coverage) and rewrites terrainTexel.
 */
export const SPILL_FRAGMENT = /* glsl */ `
#ifdef TERRAIN_SPILL
{
  float bits = floor( vTerrainAux.w * 255.0 + 0.5 );
  vec2 st = vTerrainUv.xy;
  float d = 4.0;
  if ( mod( bits, 2.0 ) >= 1.0 ) d = min( d, st.x );
  if ( mod( floor( bits / 2.0 ), 2.0 ) >= 1.0 ) d = min( d, 1.0 - st.x );
  if ( mod( floor( bits / 4.0 ), 2.0 ) >= 1.0 ) d = min( d, st.y );
  if ( mod( floor( bits / 8.0 ), 2.0 ) >= 1.0 ) d = min( d, 1.0 - st.y );
  if ( mod( floor( bits / 16.0 ), 2.0 ) >= 1.0 ) d = min( d, length( st ) );
  if ( mod( floor( bits / 32.0 ), 2.0 ) >= 1.0 ) d = min( d, length( st - vec2( 1.0, 0.0 ) ) );
  if ( mod( floor( bits / 64.0 ), 2.0 ) >= 1.0 ) d = min( d, length( st - vec2( 1.0, 1.0 ) ) );
  if ( mod( floor( bits / 128.0 ), 2.0 ) >= 1.0 ) d = min( d, length( st - vec2( 0.0, 1.0 ) ) );
  vec3 an = abs( vVoxelNormal );
  vec2 wp = an.y >= max( an.x, an.z ) ? vVoxelWorld.xz
    : an.x > an.z ? vec2( vVoxelWorld.z, - vVoxelWorld.y ) : vec2( vVoxelWorld.x, - vVoxelWorld.y );
  vec2 wdx = dFdx( wp ), wdy = dFdy( wp );
  float fine = textureGrad( terrainMacroMap, wp * 0.61, wdx * 0.61, wdy * 0.61 ).g;
  float aa = min( fwidth( d ), 0.25 ) + 0.004;
  if ( bits > 0.0 ) {
    float layer = floor( vTerrainAux.z * 255.0 + 0.5 );
    vec4 over = textureGrad( terrainMap, vec3( fract( wp ), layer ), wdx, wdy );
    float width = an.y > 0.6 ? 0.19 : 0.1;
    // Bright tufts and stones of the incoming material reach a little further.
    float lum = dot( over.rgb, vec3( 0.3, 0.59, 0.11 ) );
    float reach = clamp( width * clamp( ( fine - 0.5 ) * 3.4 + 0.6, 0.1, 1.1 ) + ( lum - 0.2 ) * 0.08, 0.0, width * 1.25 );
    terrainCreep = 1.0 - smoothstep( reach - aa, reach + aa, d );
    // A thin contact shadow along the creeping front gives it thickness.
    float lip = ( 1.0 - smoothstep( 0.0, 0.05, d - reach ) ) * ( 1.0 - terrainCreep );
    terrainTexel.rgb = mix( terrainTexel.rgb * ( 1.0 - 0.22 * lip ), over.rgb, terrainCreep );
  }
}
#endif
`;

/**
 * Rounded arris on built blocks, shading only: the normal turns outward within
 * a few centimetres of a convex edge (terrainAux.x bits 0-3, tile space). The
 * geometry, the silhouette and what a shot hits stay the exact cube. Edits
 * `mapN` in the tile's tangent frame.
 */
export const ARRIS_FRAGMENT = /* glsl */ `
#ifdef TERRAIN_ARRIS
{
  float edgeBits = floor( vTerrainAux.x * 255.0 + 0.5 );
  if ( edgeBits > 0.0 ) {
    vec4 convex = mod( floor( edgeBits / vec4( 1.0, 2.0, 4.0, 8.0 ) ), 2.0 );
    vec4 inward = vec4( vTerrainUv.x, 1.0 - vTerrainUv.x, vTerrainUv.y, 1.0 - vTerrainUv.y );
    vec4 bend = convex * clamp( 1.0 - inward / 0.075, 0.0, 1.0 );
    vec2 tilt = vec2( bend.y - bend.x, bend.w - bend.z );
    mapN = normalize( vec3( mapN.xy + tilt * abs( tilt ) * 0.95, mapN.z ) );
  }
}
#endif
`;
