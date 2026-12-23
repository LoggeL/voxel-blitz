// Less cubic trees, bushes and cacti on the large outdoor maps (docs/graphics.md,
// "Foliage"). Render only: collision, damage, bullets and bot sight keep whole
// voxels, and every drawn leaf voxel keeps its faces, so nothing opens a hole.
//
//  - Crowns: chunk meshing shades leaf faces by the shape of the whole leaf
//    mass (smooth normals), and a side layer adds one ragged leaf tuft per
//    face that opens into air. Tufts hang off their own cell: a destroyed or
//    cracked cell loses them. None sits on an underside and none reaches below
//    its cell. Close to the ground, where soldiers stand, they barely reach out.
//  - Trunks and cacti: free vertical edges are chamfered and shaded round.

import * as THREE from '../vendor/three.module.js';
import {
  AIR, LEAVES, PINE_LEAVES, WOOD, BIRCH_LOG, MC_LOG, MC_CACTUS, DUST_WOOD,
} from '../../../shared/world/blocks.js';
import { damageStage } from './block-damage-geometry.js';
import { tileColor } from './atlas.js';
import { patchVoxelLitMaterial } from './voxel-light.js';

/** Maps whose plants are softened; every other map keeps exact cubes. */
export const FOLIAGE_MAPS = new Set(['frontier', 'redrock', 'fjord', 'longwatch']);
export const LEAF_IDS = new Set([LEAVES, PINE_LEAVES]);
const TRUNK_IDS = Object.freeze({
  frontier: new Set([WOOD, BIRCH_LOG, MC_LOG]),
  redrock: new Set([DUST_WOOD, MC_CACTUS]),
  fjord: new Set([WOOD, BIRCH_LOG, MC_LOG]),
  longwatch: new Set([WOOD, BIRCH_LOG, MC_LOG]),
});

/**
 * Tuft reach in metres: sideways past the face, up past the cell top and out
 * from the face. `low` applies where the cell top is within `lowHeight` of the
 * ground, so a tuft never covers a standing or crouched soldier.
 */
export const TUFT = Object.freeze({
  lowHeight: 2.6,
  low: Object.freeze({ side: 0.08, up: 0.07, out: 0.08 }),
  high: Object.freeze({ side: 0.17, up: 0.14, out: 0.2 }),
});
/** Trunk corners are cut this far along both faces (corner moves 0.09 m in). */
export const CHAMFER = 0.13;

const FACE_N = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
// The mesher's face frames (chunks.js): origin corner, then u and v with u x v = n.
const FACE_O = [[1, 0, 1], [0, 0, 0], [0, 1, 0], [0, 0, 0], [0, 0, 1], [1, 0, 0]];
const FACE_U = [[0, 0, -1], [0, 0, 1], [0, 0, 1], [1, 0, 0], [1, 0, 0], [-1, 0, 0]];
const FACE_V = [[0, 1, 0], [0, 1, 0], [1, 0, 0], [0, 0, 1], [0, 1, 0], [0, 1, 0]];
const FACE_SHADE = [0.76, 0.76, 1.0, 0.58, 0.84, 0.84];
/** The leaf cube behind the tufts reads as the shaded inside of the crown. */
const CORE_TONE = 0.9;
/** Per-frame time the tuft layer may spend building regions. */
const BUILD_BUDGET_MS = 1.2;
/** Vertex colours are stored as bytes over this range. */
const COLOUR_RANGE = 1.4;

export function hash3(x, y, z, salt = 0) {
  let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1440662683) + Math.imul(salt, 1274126177)) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/** The mesher's directional shade, continuous over any normal. */
export function roundShade(nx, ny, nz) {
  return 0.76 * nx * nx + 0.84 * nz * nz + (ny > 0 ? 1 : 0.58) * ny * ny;
}

/** Smooth normals of the voxel mass around a point, cached per lattice point. */
export class CrownNormals {
  constructor(getBlock) {
    this.getBlock = getBlock;
    this.cache = new Map();
    this.out = [0, 0, 0];
  }

  lattice(ix, iy, iz) {
    const key = (ix + 4) + 2048 * ((iz + 4) + 2048 * (iy + 4));
    let n = this.cache.get(key);
    if (n !== undefined) return n;
    let gx = 0, gy = 0, gz = 0;
    for (let k = -2; k < 2; k++) {
      for (let j = -2; j < 2; j++) {
        for (let i = -2; i < 2; i++) {
          if (this.getBlock(ix + i, iy + j, iz + k) === AIR) continue;
          const cx = i + 0.5, cy = j + 0.5, cz = k + 0.5;
          const w = 1 / (cx * cx + cy * cy + cz * cz);
          gx -= cx * w; gy -= cy * w; gz -= cz * w;
        }
      }
    }
    const length = Math.hypot(gx, gy, gz);
    n = length > 0.2 ? [gx / length, gy / length, gz / length] : [0, 0, 0];
    this.cache.set(key, n);
    return n;
  }

  /** Normal at (x,y,z) on face `f`, leaning with the mass but never off its face. */
  at(x, y, z, f) {
    const ix = Math.floor(x + 0.001), iy = Math.floor(y + 0.001), iz = Math.floor(z + 0.001);
    const fx = Math.max(0, x - ix), fy = Math.max(0, y - iy), fz = Math.max(0, z - iz);
    let vx = 0, vy = 0, vz = 0;
    for (let c = 0; c < 8; c++) {
      const w = (c & 1 ? fx : 1 - fx) * (c & 2 ? fy : 1 - fy) * (c & 4 ? fz : 1 - fz);
      if (w < 0.01) continue;
      const n = this.lattice(ix + (c & 1), iy + ((c >> 1) & 1), iz + (c >> 2));
      vx += n[0] * w; vy += n[1] * w; vz += n[2] * w;
    }
    const face = FACE_N[f];
    let nx = 0.34 * face[0] + 0.66 * vx;
    let ny = 0.34 * face[1] + 0.66 * vy + 0.2;
    let nz = 0.34 * face[2] + 0.66 * vz;
    // Side faces stay "walls" and tops "floors" for the terrain shader's
    // macro tone, which picks its projection by the normal.
    const flat = Math.hypot(nx, nz);
    if (f === 2) ny = Math.max(ny, 0.8 * flat, 0.2);
    else if (f === 3) ny = Math.min(ny, -0.8 * flat, -0.2);
    else ny = Math.max(-0.5 * flat, Math.min(0.5 * flat, ny));
    let length = Math.hypot(nx, ny, nz) || 1;
    if ((nx * face[0] + ny * face[1] + nz * face[2]) / length < 0.35) {
      nx = nx / length + face[0]; ny = ny / length + face[1]; nz = nz / length + face[2];
      length = Math.hypot(nx, ny, nz);
    }
    const out = this.out;
    out[0] = nx / length; out[1] = ny / length; out[2] = nz / length;
    return out;
  }
}

/**
 * Re-shade the vertices a leaf face just added to a chunk bucket: smooth crown
 * normals, a matching continuous shade, a per-block tone and no edge highlight.
 */
export function softenLeafVerts(bucket, from, normals, x, y, z) {
  const pos = bucket.pos.array, nrm = bucket.nrm.array, col = bucket.col.array, aux = bucket.aux.array;
  const tone = CORE_TONE * (0.9 + 0.2 * hash3(x, y, z, 7));
  // Mottling per lattice point, so a broad underside is not one flat sheet.
  const mottle = (v) => 0.82 + 0.36 * hash3(Math.round(pos[v * 3]), Math.round(pos[v * 3 + 1]), Math.round(pos[v * 3 + 2]), 11);
  for (let v = from; v < bucket.verts; v++) {
    const p = v * 3;
    const ax = Math.abs(nrm[p]), ay = Math.abs(nrm[p + 1]), az = Math.abs(nrm[p + 2]);
    const f = ay >= ax && ay >= az ? (nrm[p + 1] > 0 ? 2 : 3)
      : ax >= az ? (nrm[p] > 0 ? 0 : 1) : (nrm[p + 2] > 0 ? 4 : 5);
    const n = normals.at(pos[p], pos[p + 1], pos[p + 2], f);
    const k = tone * mottle(v) * roundShade(n[0], n[1], n[2]) / FACE_SHADE[f];
    nrm[p] = n[0]; nrm[p + 1] = n[1]; nrm[p + 2] = n[2];
    col[p] *= k; col[p + 1] *= k; col[p + 2] *= k;
    aux[v * 4] = 0;
  }
}

// ------------------------------------------------------------------- trunks

const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
const cornerIndex = (dx, dz) => (dz < 0 ? (dx < 0 ? 0 : 1) : (dx > 0 ? 2 : 3));
const SIDES = [0, 1, 4, 5];

/** A trunk or cactus column, not a log wall, a beam or a post under a roof. */
function isStem(getBlock, id, x, y, z) {
  if (id !== MC_CACTUS) {
    if (getBlock(x + 1, y, z) === id || getBlock(x - 1, y, z) === id
      || getBlock(x, y, z + 1) === id || getBlock(x, y, z - 1) === id) return false;
  }
  let tx = x, ty = y, tz = z, leaned = false, run = 1;
  for (let k = 0; k < 24; k++) {
    if (getBlock(tx, ty + 1, tz) === id) { ty++; run++; continue; }
    if (id !== DUST_WOOD || leaned) break;
    // A date palm leans: one diagonal step.
    const step = CORNER_STEPS.find(([dx, dz]) => getBlock(tx + dx, ty + 1, tz + dz) === id);
    if (!step) break;
    tx += step[0]; tz += step[1]; ty++; leaned = true; run++;
  }
  const end = getBlock(tx, ty + 1, tz);
  if (LEAF_IDS.has(end)) return true;
  if (id === DUST_WOOD) return false;
  if (end !== AIR) return false;
  // Bare tops (dead trees, cacti) need a real column; a lone block is a crate.
  for (let by = y - 1; run < 3 && getBlock(x, by, z) === id; by--) run++;
  return run >= 3 || id === MC_CACTUS;
}
const CORNER_STEPS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/**
 * Which of the four vertical edges of a trunk cell are chamfered (bit per
 * CORNERS entry): only edges standing free in air on both faces and the
 * diagonal. `whole(x,y,z)` is false for cracked or shaped cells, which keep
 * their exact faces, as do their neighbours.
 */
export function trunkMask(getBlock, whole, mapId, x, y, z) {
  const id = getBlock(x, y, z);
  if (!TRUNK_IDS[mapId]?.has(id)) return 0;
  let mask = 0;
  for (let c = 0; c < 4; c++) {
    const [dx, dz] = CORNERS[c];
    if (getBlock(x + dx, y, z) === AIR && getBlock(x, y, z + dz) === AIR && getBlock(x + dx, y, z + dz) === AIR) mask |= 1 << c;
  }
  if (!mask || !whole(x, y, z)) return 0;
  for (const [dx, dy, dz] of FACE_N) if (!whole(x + dx, y + dy, z + dz)) return 0;
  return isStem(getBlock, id, x, y, z) ? mask : 0;
}

const ATTRIBUTES = [['pos', 3], ['nrm', 3], ['col', 3], ['uv', 2], ['layer', 1], ['aux', 4]];

/** Append a copy of vertex data blended between rows `a` and `b` of `rows`. */
function pushMix(bucket, rows, a, b, t) {
  for (const [name, size] of ATTRIBUTES) {
    for (let i = 0; i < size; i++) {
      const from = rows[name][a * size + i], to = rows[name][b * size + i];
      bucket[name].push(name === 'layer' || name === 'aux' ? from : from + (to - from) * t);
    }
  }
  bucket.verts++;
}

/** Tilt a side vertex normal towards the cut corner and re-shade it to match. */
function roundVertex(bucket, v, face, towards) {
  const p = v * 3;
  const n = FACE_N[face];
  let nx = n[0] + 0.62 * towards[0], nz = n[2] + 0.62 * towards[2];
  const length = Math.hypot(nx, nz);
  nx /= length; nz /= length;
  const nrm = bucket.nrm.array, col = bucket.col.array;
  nrm[p] = nx; nrm[p + 1] = 0; nrm[p + 2] = nz;
  const k = roundShade(nx, 0, nz) / FACE_SHADE[face];
  col[p] *= k; col[p + 1] *= k; col[p + 2] *= k;
}

/** A small triangle closing a notch where the cell above or below is not cut. */
function cap(bucket, x, y, z, corner, up, layer, shade) {
  const [dx, dz] = CORNERS[corner];
  const cx = x + (dx > 0 ? 1 : 0), cz = z + (dz > 0 ? 1 : 0);
  const points = [[cx, cz], [cx - dx * CHAMFER, cz], [cx, cz - dz * CHAMFER]];
  // Counter-clockwise seen from above has a negative x/z cross product.
  const turn = (points[1][0] - cx) * (points[2][1] - cz) - (points[1][1] - cz) * (points[2][0] - cx);
  if ((turn < 0) !== up) points.reverse();
  const first = bucket.verts;
  for (const [px, pz] of points) {
    bucket.pos.push(px, y, pz);
    bucket.nrm.push(0, up ? 1 : -1, 0);
    bucket.col.push(shade, shade, shade);
    bucket.uv.push(px - x, pz - z);
    bucket.layer.push(layer);
    bucket.aux.push(0, 0, 0, 0);
    bucket.verts++;
  }
  bucket.index.push(first, first + 1, first + 2);
}

/**
 * One chamfered trunk cell. `emit(face)` appends the whole face (four vertices,
 * p00 p10 p11 p01); this cuts it, rounds its shading, joins the faces over the
 * cut edges and closes the notches.
 */
export function emitTrunk(bucket, x, y, z, mask, { getBlock, whole, mapId, seeThrough, resolveTile, emit }) {
  const id = getBlock(x, y, z);
  const open = (f) => {
    const nb = getBlock(x + FACE_N[f][0], y + FACE_N[f][1], z + FACE_N[f][2]);
    return nb === AIR || (seeThrough(nb) && nb !== id);
  };
  // Per corner: the side face ending on it (u = 1) and the one starting there.
  const ending = [-1, -1, -1, -1], starting = [-1, -1, -1, -1];
  for (const f of SIDES) {
    if (!open(f)) continue;
    const first = bucket.verts;
    emit(f);
    const n = FACE_N[f], u = FACE_U[f];
    const c0 = cornerIndex(n[0] - u[0], n[2] - u[2]), c1 = cornerIndex(n[0] + u[0], n[2] + u[2]);
    const cut0 = (mask >> c0) & 1, cut1 = (mask >> c1) & 1;
    if (cut0) starting[c0] = first;
    if (cut1) ending[c1] = first;
    // Rows: 0 = u0 bottom, 1 = u1 bottom, 2 = u1 top, 3 = u0 top.
    const rows = {};
    for (const [name, size] of ATTRIBUTES) rows[name] = bucket[name].slice(first * size, (first + 4) * size);
    for (const [name, size] of ATTRIBUTES) {
      if (name === 'layer' || name === 'aux') continue;
      for (const [vertex, other, cut] of [[0, 1, cut0], [3, 2, cut0], [1, 0, cut1], [2, 3, cut1]]) {
        if (!cut) continue;
        for (let i = 0; i < size; i++) {
          const from = rows[name][vertex * size + i];
          bucket[name].array[(first + vertex) * size + i] = from + (rows[name][other * size + i] - from) * CHAMFER;
        }
      }
    }
    // A cactus arm beside its stem is shaded as its own rib, without geometry.
    const rib = (sign) => id === MC_CACTUS && getBlock(x + sign * u[0], y, z + sign * u[2]) === id;
    if (cut0 || rib(-1)) for (const v of [0, 3]) roundVertex(bucket, first + v, f, [-u[0], 0, -u[2]]);
    if (cut1 || rib(1)) for (const v of [1, 2]) roundVertex(bucket, first + v, f, u);
  }
  // The chamfer strips, continuing each face's edge colour and bark.
  for (let c = 0; c < 4; c++) {
    const a = ending[c], b = starting[c];
    if (a < 0 || b < 0) continue;
    const rows = {};
    for (const [name, size] of ATTRIBUTES) rows[name] = bucket[name].slice(a * size, (a + 4) * size);
    // Bottom and top of face A's edge, then of face B's (bark runs on past A).
    const first = bucket.verts;
    pushMix(bucket, rows, 1, 1, 0);
    pushMix(bucket, rows, 1, 0, -0.18);
    pushMix(bucket, rows, 2, 3, -0.18);
    pushMix(bucket, rows, 2, 2, 0);
    for (const [to, from] of [[first + 1, b], [first + 2, b + 3]]) {
      for (const name of ['pos', 'nrm', 'col']) {
        const { array } = bucket[name];
        for (let i = 0; i < 3; i++) array[to * 3 + i] = array[from * 3 + i];
      }
    }
    bucket.index.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }
  // Top and bottom: cut the open face; close the notch where the neighbour covers it.
  for (const [f, dy] of [[2, 1], [3, -1]]) {
    const other = getBlock(x, y + dy, z);
    if (open(f)) {
      const first = bucket.verts, index = bucket.index.length;
      emit(f);
      const rows = {};
      for (const [name, size] of ATTRIBUTES) {
        rows[name] = bucket[name].slice(first * size);
        bucket[name].length = first * size;
      }
      bucket.index.length = index;
      bucket.verts = first;
      // The face outline in its own (u, v) square, corners (0,0) (1,0) (1,1) (0,1).
      const o = FACE_O[f], u = FACE_U[f], v = FACE_V[f];
      const outline = [[0, 0], [1, 0], [1, 1], [0, 1]];
      const points = [];
      for (let k = 0; k < 4; k++) {
        const [cu, cv] = outline[k];
        const px = o[0] + cu * u[0] + cv * v[0], pz = o[2] + cu * u[2] + cv * v[2];
        if (!((mask >> cornerIndex(px * 2 - 1, pz * 2 - 1)) & 1)) { points.push([cu, cv]); continue; }
        for (const [nu, nv] of [outline[(k + 3) % 4], outline[(k + 1) % 4]]) {
          points.push([cu + (nu - cu) * CHAMFER, cv + (nv - cv) * CHAMFER]);
        }
      }
      for (const [pu, pv] of points) {
        for (const [name, size] of ATTRIBUTES) {
          for (let i = 0; i < size; i++) {
            const at = (k) => rows[name][k * size + i];
            bucket[name].push(name === 'layer' || name === 'aux' ? at(0)
              : (1 - pv) * ((1 - pu) * at(0) + pu * at(1)) + pv * ((1 - pu) * at(3) + pu * at(2)));
          }
        }
        bucket.verts++;
      }
      for (let i = 1; i + 1 < points.length; i++) bucket.index.push(first, first + i, first + i + 1);
    }
    if (other === AIR) continue;
    const covered = trunkMask(getBlock, whole, mapId, x, y + dy, z);
    for (let c = 0; c < 4; c++) {
      if (!((mask >> c) & 1) || (covered >> c) & 1) continue;
      // A ceiling under the cell above, or a floor on the cell below.
      const layer = dy < 0 && other !== id ? resolveTile(other, 2, x, y - 1, z) : resolveTile(id, 2, x, y, z);
      cap(bucket, x, dy > 0 ? y + 1 : y, z, c, dy < 0, layer, 0.42);
    }
  }
}

// -------------------------------------------------------------------- tufts

/** Surface height under (x,z) looking down from `y`, plants skipped. */
function groundUnder(getBlock, mapId, x, y, z) {
  const trunks = TRUNK_IDS[mapId];
  for (; y >= 0; y--) {
    const id = getBlock(x, y, z);
    if (id !== AIR && !LEAF_IDS.has(id) && !trunks?.has(id)) return y + 1;
  }
  return 0;
}

/** Whether the leaf cell is close enough to the ground to matter for cover. */
export function lowFoliage(getBlock, mapId, x, y, z) {
  const floor = y + 1 - TUFT.lowHeight;
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      // Highest ground around the cell, so slopes err on the side of "low".
      if (groundUnder(getBlock, mapId, x + dx, y, z + dz) > floor) return true;
    }
  }
  return false;
}

/**
 * Tufts of one leaf cell, appended to {position, normal, colour, uv, index}:
 * per face into air (never the underside) a shallow four-sided dome whose rim
 * reaches past the face and whose tip stands out of it.
 */
export function leafTufts(out, getBlock, normals, mapId, x, y, z, id) {
  let reach = null;
  const slot = id === PINE_LEAVES ? 1 : 0;
  const tone = 0.9 + 0.2 * hash3(x, y, z, 7);
  for (const f of [0, 1, 2, 4, 5]) {
    const n = FACE_N[f];
    if (getBlock(x + n[0], y + n[1], z + n[2]) !== AIR) continue;
    reach ||= lowFoliage(getBlock, mapId, x, y, z) ? TUFT.low : TUFT.high;
    const u = FACE_U[f], v = FACE_V[f];
    const rand = (s) => hash3(x, y, z, 100 + f * 31 + s);
    // How far the rim may pass the cell on each of the four edges: nothing
    // into a wall or another solid thing, and never below the cell.
    const past = (axis, sign, limit) => {
      const nb = getBlock(x + axis[0] * sign, y + axis[1] * sign, z + axis[2] * sign);
      if (axis[1] * sign < 0) return 0;
      if (nb !== AIR && !LEAF_IDS.has(nb)) return 0;
      return axis[1] * sign > 0 ? Math.min(limit, reach.up) : Math.min(limit, reach.side);
    };
    const um = past(u, -1, 1), up = past(u, 1, 1), vm = past(v, -1, 1), vp = past(v, 1, 1);
    const cx = x + 0.5 + n[0] * 0.5, cy = y + 0.5 + n[1] * 0.5, cz = z + 0.5 + n[2] * 0.5;
    // Under an overhang a face sits in the crown's own shade.
    const hooded = f !== 2 && getBlock(x + n[0], y + 1, z + n[2]) !== AIR ? 0.78 : 1;
    const bright = tone * hooded * (0.9 + 0.24 * rand(1));
    const first = out.position.length / 3;
    const turn = (rand(2) * 4) | 0, mirror = rand(3) < 0.5;
    const spin = (su, sv) => {
      let a = mirror ? -su : su, b = sv;
      for (let t = 0; t < turn; t++) [a, b] = [-b, a];
      return [(slot + 0.5 + a * 0.49) / 2, 0.5 + b * 0.49];
    };
    const vertex = (du, dv, depth, su, sv, lit) => {
      const px = cx + u[0] * du + v[0] * dv + n[0] * depth;
      const py = cy + u[1] * du + v[1] * dv + n[1] * depth;
      const pz = cz + u[2] * du + v[2] * dv + n[2] * depth;
      out.position.push(px, py, pz);
      const m = normals.at(px, py, pz, f);
      out.normal.push(m[0], m[1], m[2]);
      const k = bright * lit * roundShade(m[0], m[1], m[2]);
      out.colour.push(k, k, k);
      out.uv.push(...spin(su, sv));
      // The face and the plane it lies in, for the hole test.
      out.face.push(f + (slot ? 8 : 0), (f === 0 || f === 1 ? x : f === 2 ? y : z) + (f === 0 || f === 2 || f === 4 ? 1 : 0));
    };
    // Corners wander a little so neighbouring tufts do not line up; on the top
    // face they rest just above it, on a side they never drop below the cell.
    const lift = f === 2 ? 0.015 : -0.03;
    const wander = (s, limit) => limit * (0.45 + 0.55 * rand(s));
    vertex(-0.5 - wander(4, um), -0.5 - wander(5, vm), lift, -1, -1, 0.9);
    vertex(0.5 + wander(6, up), -0.5 - wander(7, vm), lift, 1, -1, 0.9);
    vertex(0.5 + wander(8, up), 0.5 + wander(9, vp), lift, 1, 1, 1);
    vertex(-0.5 - wander(10, um), 0.5 + wander(11, vp), lift, -1, 1, 1);
    vertex((rand(12) - 0.5) * 0.36, (rand(13) - 0.5) * 0.36, reach.out * (0.55 + 0.45 * rand(14)), 0, 0, 1.12);
    for (let e = 0; e < 4; e++) out.index.push(first + e, first + ((e + 1) % 4), first + 4);
  }
}

// ------------------------------------------------------------------ sprites

const SPRITE_PX = 256;

/** One ragged tuft: leaves, needles, small sage leaves or snow-dusted alpine boughs on a clear ground. */
function paintTuft(data, width, offsetX, kind, colour) {
  const base = [(colour >> 16) & 255, (colour >> 8) & 255, colour & 255];
  const half = SPRITE_PX / 2;
  let seed = 0;
  const random = () => hash3(kind, ++seed, 17, 3);
  for (let y = 0; y < SPRITE_PX; y++) {
    for (let x = 0; x < SPRITE_PX; x++) {
      const i = (y * width + offsetX + x) * 4;
      data[i] = base[0]; data[i + 1] = base[1]; data[i + 2] = base[2]; data[i + 3] = 0;
    }
  }
  const stamp = (cx, cy, long, short, angle, gain, rgb = base) => {
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const r = Math.ceil(long);
    for (let y = Math.max(0, (cy - r) | 0); y <= Math.min(SPRITE_PX - 1, cy + r); y++) {
      for (let x = Math.max(0, (cx - r) | 0); x <= Math.min(SPRITE_PX - 1, cx + r); x++) {
        const a = (x - cx) * cos + (y - cy) * sin, b = (y - cy) * cos - (x - cx) * sin;
        if ((a * a) / (long * long) + (b * b) / (short * short) > 1) continue;
        const i = (y * width + offsetX + x) * 4;
        // A midrib: one half of every leaf catches a little more light.
        const k = gain * (b > 0 ? 1.1 : 0.92);
        data[i] = Math.min(255, rgb[0] * k); data[i + 1] = Math.min(255, rgb[1] * k);
        data[i + 2] = Math.min(255, rgb[2] * k); data[i + 3] = 255;
      }
    }
  };
  const snowPine = kind === 3, frostLeaf = kind === 4;
  const count = kind === 1 || snowPine ? 620 : kind === 2 ? 900 : 380;
  for (let n = 0; n < count; n++) {
    const angle = random() * Math.PI * 2;
    const distance = Math.sqrt(random()) * half * 0.86;
    const cx = half + Math.cos(angle) * distance, cy = half + Math.sin(angle) * distance;
    // Later leaves lie on top and read brighter.
    const gain = 0.66 + 0.62 * (n / count) * (0.6 + 0.4 * random()) + 0.16 * random();
    // Sizes in sprite pixels: needles (plain or snow-dusted), small sage leaves, broad leaves.
    if (kind === 1 || snowPine) {
      const frosted = snowPine && n > count * 0.76 && (cy < half * 1.15 || random() < 0.35);
      const rgb = frosted ? [216, 228, 240] : base;
      const g = frosted ? 0.86 + 0.2 * random() : gain;
      stamp(cx, cy, 13 + random() * 8, (frosted ? 2.8 : 2.2) + random() * 1.4, angle + (random() - 0.5) * 1.3, g, rgb);
    } else if (kind === 2) stamp(cx, cy, 7 + random() * 5, 3.6 + random() * 2.4, random() * Math.PI, gain);
    else {
      const frosted = frostLeaf && n > count * 0.84;
      const rgb = frosted ? [210, 224, 236] : base;
      const g = frosted ? 0.85 + 0.2 * random() : gain;
      stamp(cx, cy, 11 + random() * 6, 5.4 + random() * 3, angle + (random() - 0.5) * 1.8, g, rgb);
    }
  }
}

/**
 * Mip chain that keeps the covered share of the alpha test, so tufts do not
 * thin out and vanish with distance.
 */
function coverageMipmaps(data, width, height) {
  const covered = (pixels, scale) => {
    let n = 0;
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i] * scale >= 127.5) n++;
    return n / (pixels.length / 4);
  };
  const target = covered(data, 1);
  const levels = [{ data, width, height }];
  let previous = levels[0];
  while (previous.width > 1 || previous.height > 1) {
    const w = Math.max(1, previous.width >> 1), h = Math.max(1, previous.height >> 1);
    const raw = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        for (let c = 0; c < 4; c++) {
          let sum = 0;
          for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
            const sx = Math.min(previous.width - 1, x * 2 + dx), sy = Math.min(previous.height - 1, y * 2 + dy);
            sum += previous.data[(sy * previous.width + sx) * 4 + c];
          }
          raw[(y * w + x) * 4 + c] = sum / 4;
        }
      }
    }
    previous = { data: raw, width: w, height: h };
    let low = 0.5, high = 4;
    for (let i = 0; i < 12; i++) {
      const mid = (low + high) / 2;
      if (covered(raw, mid) > target) high = mid; else low = mid;
    }
    const scaled = new Uint8Array(raw);
    for (let i = 3; i < scaled.length; i += 4) scaled[i] = Math.min(255, scaled[i] * low);
    levels.push({ data: scaled, width: w, height: h });
  }
  return levels;
}

/** Two sprites side by side: this map's broadleaf (or sage/frost birch) and its pine (or snow-dusted pine). */
export function paintTufts(mapId, resolveTile) {
  const width = SPRITE_PX * 2;
  const data = new Uint8Array(width * SPRITE_PX * 4);
  const colour = (id, fallback) => tileColor(resolveTile(id, 0, 0, 0, 0)) ?? fallback;
  paintTuft(data, width, 0, mapId === 'redrock' ? 2 : mapId === 'fjord' ? 4 : 0, colour(LEAVES, 0x52683a));
  paintTuft(data, width, SPRITE_PX, mapId === 'fjord' ? 3 : 1, colour(PINE_LEAVES, 0x26503a));
  return { data, width, height: SPRITE_PX };
}

function tuftTexture(mapId, resolveTile) {
  const sprite = paintTufts(mapId, resolveTile);
  const texture = new THREE.DataTexture(sprite.data, sprite.width, sprite.height, THREE.RGBAFormat);
  texture.mipmaps = coverageMipmaps(sprite.data, sprite.width, sprite.height);
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.needsUpdate = true;
  return texture;
}

function tuftGeometry(out) {
  const verts = out.position.length / 3;
  const normal = new Int8Array(verts * 4), colour = new Uint8Array(verts * 4), uv = new Uint16Array(verts * 2);
  for (let v = 0; v < verts; v++) {
    for (let i = 0; i < 3; i++) {
      normal[v * 4 + i] = Math.round(out.normal[v * 3 + i] * 127);
      colour[v * 4 + i] = Math.min(255, Math.round(out.colour[v * 3 + i] / COLOUR_RANGE * 255));
    }
    colour[v * 4 + 3] = 255;
    uv[v * 2] = Math.round(out.uv[v * 2] * 65535);
    uv[v * 2 + 1] = Math.round(out.uv[v * 2 + 1] * 65535);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(out.position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 4, true));
  geometry.setAttribute('color', new THREE.BufferAttribute(colour, 4, true));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2, true));
  geometry.setAttribute('tuftFace', new THREE.BufferAttribute(Int16Array.from(out.face), 2));
  geometry.setIndex(verts > 65535 ? new THREE.Uint32BufferAttribute(out.index, 1) : new THREE.Uint16BufferAttribute(out.index, 1));
  geometry.computeBoundingSphere();
  return geometry;
}

const newOut = () => ({ position: [], normal: [], colour: [], uv: [], face: [], index: [] });

/*
 * A tuft must not close the holes of the leaf face behind it: players would
 * lose sight of someone they could shoot. Each fragment follows its view ray to
 * the plane of the tuft's own face and drops out where the leaf texture there
 * (the same block hash as the mesher's UVs) has a hole. A tuft whose face is
 * turned away is not drawn at all, like the face.
 */
const HOLE_VERTEX_PARS = /* glsl */ `
attribute vec2 tuftFace;
varying vec3 vTuftWorld;
varying vec3 vTuftPlane;
const vec3 TUFT_N[6] = vec3[6]( vec3(1,0,0), vec3(-1,0,0), vec3(0,1,0), vec3(0,-1,0), vec3(0,0,1), vec3(0,0,-1) );
`;
const HOLE_VERTEX = /* glsl */ `
#include <project_vertex>
{
  int face = int( mod( tuftFace.x, 8.0 ) );
  vec3 n = TUFT_N[ face ];
  float offset = tuftFace.y * ( n.x + n.y + n.z );
  vTuftWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
  // x: face, with 8 added for solid (pine) leaves; y: plane offset along n.
  vTuftPlane = vec3( tuftFace.x, offset, 0.0 );
  if ( dot( n, cameraPosition ) <= offset ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
}
`;
const HOLE_FRAGMENT_PARS = /* glsl */ `
uniform highp sampler2DArray leafMap;
uniform vec3 leafTile;
varying vec3 vTuftWorld;
varying vec3 vTuftPlane;
const vec3 TUFT_N[6] = vec3[6]( vec3(1,0,0), vec3(-1,0,0), vec3(0,1,0), vec3(0,-1,0), vec3(0,0,1), vec3(0,0,-1) );
const vec3 TUFT_O[6] = vec3[6]( vec3(1,0,1), vec3(0,0,0), vec3(0,1,0), vec3(0,0,0), vec3(0,0,1), vec3(1,0,0) );
const vec3 TUFT_U[6] = vec3[6]( vec3(0,0,-1), vec3(0,0,1), vec3(0,0,1), vec3(1,0,0), vec3(1,0,0), vec3(-1,0,0) );
const vec3 TUFT_V[6] = vec3[6]( vec3(0,1,0), vec3(0,1,0), vec3(1,0,0), vec3(0,0,1), vec3(0,1,0), vec3(0,1,0) );
`;
// leafTile: x layer of the cutout leaf tile, y rotates tops, z mirrors sides.
const HOLE_FRAGMENT = /* glsl */ `
#include <clipping_planes_fragment>
if ( vTuftPlane.x < 7.5 ) {
  int face = int( vTuftPlane.x + 0.5 );
  vec3 n = TUFT_N[ face ];
  vec3 ray = vTuftWorld - cameraPosition;
  float along = dot( n, ray );
  vec3 hit = cameraPosition + ray * ( ( vTuftPlane.y - dot( n, cameraPosition ) ) / min( along, -1e-5 ) );
  vec2 plane = vec2( dot( hit, TUFT_U[ face ] ), dot( hit, TUFT_V[ face ] ) );
  vec3 cell = floor( hit - n * 0.5 );
  vec3 local = hit - cell - TUFT_O[ face ];
  float u = clamp( dot( local, TUFT_U[ face ] ), 0.0, 1.0 );
  float t = 1.0 - clamp( dot( local, TUFT_V[ face ] ), 0.0, 1.0 );
  uint h = uint( int( cell.x ) ) * 374761393u ^ uint( int( cell.y ) ) * 668265263u
    ^ uint( int( cell.z ) ) * 2147483647u ^ uint( face + 1 ) * 144665u;
  h = ( h ^ ( h >> 13u ) ) * 1274126177u;
  h ^= h >> 16u;
  vec2 uv = vec2( u, t );
  if ( face == 2 ) {
    uint turn = leafTile.y > 0.5 ? h & 3u : 0u;
    uv = turn == 1u ? vec2( 1.0 - t, u ) : turn == 2u ? vec2( 1.0 - u, 1.0 - t ) : turn == 3u ? vec2( t, 1.0 - u ) : uv;
  } else if ( leafTile.z > 0.5 && ( h & 1u ) == 1u ) uv.x = 1.0 - u;
  // The same mip lift as the terrain cutout, so distant crowns agree too.
  vec2 dx = dFdx( plane ), dy = dFdy( plane );
  float footprint = max( dot( dx, dx ), dot( dy, dy ) );
  float lod = max( 0.0, 0.5 * log2( footprint * 256.0 ) );
  float size = float( textureSize( leafMap, 0 ).x );
  float alpha = textureLod( leafMap, vec3( uv, leafTile.x ), max( 0.0, 0.5 * log2( footprint * size * size ) ) ).a;
  if ( alpha * ( 1.0 + lod * 0.35 ) < 0.5 ) discard;
}
`;

/**
 * The tuft layer: one mesh per detail chunk within `radius` chunks of the
 * viewer, rebuilt when its chunk remeshes (so edits and cracks follow).
 */
export class FoliageTufts {
  constructor(parent, store, { mapId, radius, lightUniforms, receiveShadow = false }) {
    const holes = store.leafHoles();
    this.store = store;
    this.mapId = mapId;
    this.radius = radius;
    this.receiveShadow = receiveShadow;
    this.regions = new Map();     // chunk key -> {serial, mesh, faces}
    this.pending = [];
    this.queued = 0;
    this.seen = { serial: -1, size: -1, cx: NaN, cz: NaN };
    this.group = new THREE.Group();
    this.group.name = 'foliage-tufts';
    // Stays at the origin: no per-frame matrix work for it and its regions.
    this.group.matrixAutoUpdate = false;
    this.texture = tuftTexture(mapId, store.FACE_MAP.resolveTile);
    const material = new THREE.MeshLambertMaterial({
      map: this.texture, vertexColors: true, alphaTest: 0.5, side: THREE.DoubleSide,
    });
    material.color.setScalar(COLOUR_RANGE);
    if (lightUniforms) patchVoxelLitMaterial(material, lightUniforms, 'foliage-tufts');
    // A leaf is lit from its crown's side, whichever side is looked at.
    const patch = material.onBeforeCompile;
    material.onBeforeCompile = (shader, renderer) => {
      patch?.call(material, shader, renderer);
      shader.uniforms.leafMap = holes.map;
      shader.uniforms.leafTile = { value: new THREE.Vector3(holes.tile, holes.rotate ? 1 : 0, holes.mirror ? 1 : 0) };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${HOLE_VERTEX_PARS}`)
        .replace('#include <project_vertex>', HOLE_VERTEX);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${HOLE_FRAGMENT_PARS}`)
        .replace('#include <clipping_planes_fragment>', HOLE_FRAGMENT);
      shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
  #ifdef DOUBLE_SIDED
    normal *= faceDirection;
    nonPerturbedNormal = normal;
  #endif`);
    };
    const key = material.customProgramCacheKey.bind(material);
    material.customProgramCacheKey = () => `${key()}|foliage-tuft`;
    this.material = material;
    // Links the program before play, like the grass tufts' warm mesh.
    const warm = tuftGeometry({ position: [0, 0, 0], normal: [0, 1, 0], colour: [1, 1, 1], uv: [0, 0], face: [0, 0], index: [0, 0, 0] });
    warm.setDrawRange(0, 0);
    this.warmMesh = this.makeMesh(warm, 'foliage-warmup');
    this.warmMesh.frustumCulled = false;
    this.group.add(this.warmMesh);
    parent.add(this.group);
  }

  makeMesh(geometry, name) {
    const mesh = new THREE.Mesh(geometry, this.material);
    mesh.name = name;
    mesh.matrixAutoUpdate = false;
    mesh.receiveShadow = this.receiveShadow;
    mesh.userData.noShadow = true;
    return mesh;
  }

  /** The store's drawn blocks: world edge and hidden (falling) cells are air. */
  drawn() {
    const { store } = this;
    const { sx, sz } = store.dimensions;
    const block = store.drawnBlock, hidden = store.hidden;
    return (x, y, z) => (x < 0 || z < 0 || x >= sx || z >= sz
      || (hidden.size && y >= 0 && hidden.has(x + sx * z + sx * sz * y)) ? AIR : block(x, y, z));
  }

  buildRegion(key, rec) {
    this.release(key);
    const getBlock = this.drawn();
    const normals = new CrownNormals(getBlock);
    const out = newOut();
    const x0 = rec.cx * 16, z0 = rec.cz * 16;
    // The mesher noted the layers that hold leaves: most chunks have none.
    for (let y = rec.leafLow; y <= rec.leafHigh; y++) {
      for (let z = z0; z < z0 + 16; z++) {
        for (let x = x0; x < x0 + 16; x++) {
          const id = getBlock(x, y, z);
          if (!LEAF_IDS.has(id) || damageStage(this.store.getBlockDamage(x, y, z)) > 0) continue;
          leafTufts(out, getBlock, normals, this.mapId, x, y, z, id);
        }
      }
    }
    const region = { serial: rec.serial, mesh: null, faces: out.index.length / 12 };
    if (region.faces) {
      region.mesh = this.makeMesh(tuftGeometry(out), `foliage-${key}`);
      this.group.add(region.mesh);
      // A real mesh now carries the program.
      this.warmMesh.visible = false;
    }
    this.regions.set(key, region);
  }

  release(key) {
    const region = this.regions.get(key);
    if (!region) return;
    if (region.mesh) {
      this.group.remove(region.mesh);
      region.mesh.geometry.dispose();
    }
    this.regions.delete(key);
  }

  /**
   * Follow the meshed chunks around the viewer. Without a count, regions build
   * (nearest first) while a small per-frame time budget lasts, at least one.
   */
  syncChunks(budget = null) {
    const view = this.store.viewChunk;
    if (!view) return;
    const chunks = this.store.chunks;
    // Nothing remeshed, loaded or dropped, the view chunk the same and nothing
    // left to build: the regions are current (most frames).
    const { serial } = this.store;
    if (budget !== Infinity && !this.queued && this.seen.serial === serial && this.seen.size === chunks.size
      && this.seen.cx === view.cx && this.seen.cz === view.cz) return;
    Object.assign(this.seen, { serial, size: chunks.size, cx: view.cx, cz: view.cz });
    const reach = (rec) => Math.max(Math.abs(rec.cx - view.cx), Math.abs(rec.cz - view.cz));
    for (const key of this.regions.keys()) {
      const rec = chunks.get(key);
      if (!rec || reach(rec) > this.radius + 1) this.release(key);
    }
    const pending = this.pending;
    pending.length = 0;
    for (const [key, rec] of chunks) {
      const region = this.regions.get(key);
      if (region ? region.serial !== rec.serial : reach(rec) <= this.radius) pending.push(key);
    }
    const distance = (key) => {
      const rec = chunks.get(key);
      return (rec.cx - view.cx) ** 2 + (rec.cz - view.cz) ** 2;
    };
    if (pending.length > 1) pending.sort((a, b) => distance(a) - distance(b));
    const started = budget === null && pending.length ? performance.now() : 0;
    let count = 0;
    while (count < pending.length && (budget === null
      ? !count || performance.now() - started < BUILD_BUDGET_MS : count < budget)) {
      this.buildRegion(pending[count], chunks.get(pending[count]));
      count++;
    }
    this.queued = pending.length - count;
  }

  /** Everything queued, now (map load, replay frames, captures). */
  flush() { this.syncChunks(Infinity); }

  get stats() {
    let meshes = 0, faces = 0;
    for (const region of this.regions.values()) {
      if (region.mesh) meshes++;
      faces += region.faces;
    }
    return { meshes, faces, regions: this.regions.size, queued: this.queued };
  }

  dispose() {
    for (const key of [...this.regions.keys()]) this.release(key);
    this.group.remove(this.warmMesh);
    this.warmMesh.geometry.dispose();
    this.group.parent?.remove(this.group);
    this.material.dispose();
    this.texture.dispose();
  }
}
