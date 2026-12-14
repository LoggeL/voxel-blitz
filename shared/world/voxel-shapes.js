// Shaped cells: the 1 m voxel grid stays the coarse level, and a cell MAY carry
// a fine occupancy grid (res^3 sub-voxels, SHAPE_RES = 4 => 0.25 m) where
// authored detail or damage needs it. docs/voxel-shapes.md has the rules.
//
// A Shape is immutable and interned: { res, cells, count, fill, material, code }.
//   cells     Uint8Array(res^3), index x + res * (y + res * z); material or 0.
//             Treat it as read-only (typed arrays cannot be frozen).
//   count     solid sub-voxels; fill = count / res^3
//   material  the primary material (what the coarse cell reads as by default)
//   code      canonical base64 of shapeBytes(); equal codes = equal shapes
//
// A shaped cell keeps a coarse block id the shape holds (shapeHasMaterial):
// the primary material, or another one an author kept, such as GLASS for a
// framed window.
//
// Support travels with the getter: a solidity or block function that is passed
// around on its own carries `.shapeAt(x, y, z)` (Shape or null, integer cell
// coordinates, callable without `this`) and `.hasShapes()`. A function without
// them sees full cells, which is always safe.

import { GLASS, MC_GLASS, isSolidBlock } from './blocks.js';

export const SHAPE_RES = 4;
// Authored arenas use full-cell hit points and mining counts. Partial damage
// cuts their geometry without changing which cells count as structural support.
export const VOXEL_DAMAGE = Object.freeze({ damage: true, preserveCellBalance: true });
const RESOLUTIONS = new Set([2, 4, 8]);
const GLASS_MATERIALS = new Set([GLASS, MC_GLASS]);
// Interned shapes keep one object per code; beyond the cap new ones stay unshared.
// About 520 B each, so a full cache stays under 3 MB (a long fight makes ~600).
const INTERN_LIMIT = 4096;
// Longest canonical code: 3 + 2 * 8^3 bytes in base64.
const MAX_CODE_LENGTH = 1372;
const interned = new Map();

/** True for glass sub-voxels (they break separately and let light through). */
export const isGlassMaterial = (material) => GLASS_MATERIALS.has(material);

/** Materials a sub-voxel may hold: solid block ids only (no air, fluid or ghost ids). */
export const isShapeMaterial = (material) => Number.isInteger(material)
  && material > 0 && material < 256 && isSolidBlock(material);

/**
 * True when a sub-voxel of `shape` is `id`: the block ids a shaped cell may
 * carry. False for no shape and for AIR.
 */
export const shapeHasMaterial = (shape, id) => !!shape && id > 0 && shape.cells.includes(id);

function checkResolution(res) {
  if (!RESOLUTIONS.has(res)) throw new RangeError('invalid shape resolution');
}

/** Run-length bytes: [res u8, runCount u16le, (length u8, material u8)*]. */
function encodeCells(res, cells) {
  const out = [res, 0, 0];
  let runs = 0;
  for (let i = 0; i < cells.length;) {
    const material = cells[i];
    let length = 1;
    while (length < 255 && i + length < cells.length && cells[i + length] === material) length++;
    out.push(length, material);
    runs++;
    i += length;
  }
  out[1] = runs & 255;
  out[2] = runs >> 8;
  return Uint8Array.from(out);
}

/** Most frequent non-glass material (ties: lowest id); a glass-only shape reads as its glass. */
function primaryMaterial(cells) {
  const counts = new Map();
  for (const material of cells) if (material) counts.set(material, (counts.get(material) || 0) + 1);
  let best = 0, bestCount = 0, glass = 0, glassCount = 0;
  for (const [material, count] of counts) {
    if (GLASS_MATERIALS.has(material)) {
      if (count > glassCount || (count === glassCount && material < glass)) { glass = material; glassCount = count; }
    } else if (count > bestCount || (count === bestCount && material < best)) { best = material; bestCount = count; }
  }
  return best || glass;
}

/** The interned Shape of a fine grid, or null when it is empty (the cell is then air). */
export function createShape(res, cells) {
  checkResolution(res);
  if (!cells || cells.length !== res ** 3) throw new RangeError('invalid shape cells');
  let count = 0;
  for (let i = 0; i < cells.length; i++) {
    const material = cells[i];
    if (material === 0) continue;
    if (!isShapeMaterial(material)) throw new RangeError(`invalid shape material: ${String(material)}`);
    count++;
  }
  if (!count) return null;
  const code = btoa(String.fromCharCode.apply(null, encodeCells(res, cells)));
  const found = interned.get(code);
  if (found) return found;
  const own = Uint8Array.from(cells);
  const shape = Object.freeze({ res, cells: own, count, fill: count / res ** 3, material: primaryMaterial(own), code });
  if (interned.size < INTERN_LIMIT) interned.set(code, shape);
  return shape;
}

/** A writable full grid of one material (carve it, then createShape). */
export function fullShapeCells(material, res = SHAPE_RES) {
  checkResolution(res);
  return new Uint8Array(res ** 3).fill(material);
}

/** The Shape of a full cell of one material (setShape stores it as a plain block). */
export function fullShape(material, res = SHAPE_RES) {
  return createShape(res, fullShapeCells(material, res));
}

/**
 * A shape from boxes [x0, y0, z0, x1, y1, z1, material] in sub-voxel units
 * (max exclusive). Later boxes win; material 0 carves. Null when nothing is left.
 */
export function shapeFromBoxes(boxes, res = SHAPE_RES) {
  checkResolution(res);
  const cells = new Uint8Array(res ** 3);
  for (const [x0, y0, z0, x1, y1, z1, material] of boxes) {
    const ranged = (a, b) => Number.isInteger(a) && Number.isInteger(b) && a >= 0 && a < b && b <= res;
    if (!ranged(x0, x1) || !ranged(y0, y1) || !ranged(z0, z1)
        || (material !== 0 && !isShapeMaterial(material))) throw new RangeError('invalid shape box');
    for (let z = z0; z < z1; z++) {
      for (let y = y0; y < y1; y++) cells.fill(material, x0 + res * (y + res * z), x1 + res * (y + res * z));
    }
  }
  return createShape(res, cells);
}

/** The material id when the shape is a completely full single-material cell, else 0. */
export function uniformMaterial(shape) {
  if (!shape || shape.count !== shape.cells.length) return 0;
  const first = shape.cells[0];
  for (let i = 1; i < shape.cells.length; i++) if (shape.cells[i] !== first) return 0;
  return first;
}

/**
 * Rotate about the cell's vertical axis. A positive quarter turn matches
 * three.js rotation.y (+X turns to -Z); 2 is the 180 degree Nuketown mirror.
 */
export function rotateShapeY(shape, quarterTurns) {
  if (!shape) return null;
  const turns = ((Math.trunc(quarterTurns) % 4) + 4) % 4;
  if (!turns) return shape;
  const { res } = shape;
  let cells = shape.cells;
  for (let turn = 0; turn < turns; turn++) {
    const out = new Uint8Array(cells.length);
    for (let z = 0; z < res; z++) {
      for (let y = 0; y < res; y++) {
        for (let x = 0; x < res; x++) out[z + res * (y + res * (res - 1 - x))] = cells[x + res * (y + res * z)];
      }
    }
    cells = out;
  }
  return createShape(res, cells);
}

/**
 * Remove the sub-voxels `remove(ix, iy, iz, material)` selects, in index order.
 * Returns { shape (null when emptied), removed: [[ix, iy, iz, material]] }.
 */
export function carveShape(shape, remove) {
  const { res } = shape;
  const cells = shape.cells.slice();
  const removed = [];
  for (let iz = 0; iz < res; iz++) {
    for (let iy = 0; iy < res; iy++) {
      for (let ix = 0; ix < res; ix++) {
        const i = ix + res * (iy + res * iz);
        const material = cells[i];
        if (!material || !remove(ix, iy, iz, material)) continue;
        cells[i] = 0;
        removed.push([ix, iy, iz, material]);
      }
    }
  }
  return removed.length ? { shape: createShape(res, cells), removed } : { shape, removed };
}

function hash32(value) {
  value = Math.imul(value ^ (value >>> 16), 0x45d9f3b);
  value = Math.imul(value ^ (value >>> 16), 0x45d9f3b);
  return (value ^ (value >>> 16)) >>> 0;
}

/**
 * A deterministic low pile (at most half a cell high). The seed picks one of 16
 * variants, so landed rubble stays a small set of shapes per material.
 */
export function rubbleShape(material, seed, res = SHAPE_RES) {
  checkResolution(res);
  const variant = hash32(Number(seed) | 0) & 15;
  const half = res >> 1;
  const cells = new Uint8Array(res ** 3);
  for (let z = 0; z < res; z++) {
    for (let x = 0; x < res; x++) {
      const dx = (x + 0.5) / res - 0.5, dz = (z + 0.5) / res - 0.5;
      const middle = 1 - Math.min(1, Math.hypot(dx, dz) * 1.6);
      const noise = hash32((variant * 977 + z * 31 + x) | 0) / 0x100000000;
      const height = Math.max(0, Math.min(half, Math.round(half * (0.1 + 0.6 * middle + 0.7 * noise))));
      for (let y = 0; y < height; y++) cells[x + res * (y + res * z)] = material;
    }
  }
  // Never empty: the middle always keeps a chip.
  cells[half + res * res * half] = material;
  return createShape(res, cells);
}

/**
 * Tier of a rubble shape: 0 none, 1 low pile (<= 0.5 m), 2 mid pile (~0.75 m),
 * 3 full-height rugged mound (~1 m with at least half its top solid to carry stacked rubble).
 */
export function rubbleTier(shape) {
  if (!shape) return 0;
  const { res, cells } = shape, half = res >> 1;
  let maxY = -1, top = 0;
  for (let z = 0; z < res; z++) {
    for (let y = 0; y < res; y++) {
      const row = res * (y + res * z);
      for (let x = 0; x < res; x++) {
        if (!cells[row + x]) continue;
        if (y > maxY) maxY = y;
        if (y === res - 1) top++;
      }
    }
  }
  if (maxY >= res - 1 && top * 2 >= res * res) return 3;
  if (maxY >= half) return 2;
  return 1;
}

/**
 * Deterministic tiered rubble shape (tier 1 low 0.25-0.5 m, tier 2 mid 0.5-0.75 m,
 * tier 3 rugged 0.75-1.0 m mound). Uses a small variant pool per tier and material
 * (16 for tier 1, 8 each for tiers 2 and 3) so the interned shape table stays tiny.
 */
export function rubbleMoundShape(material, seed, tier = 1, res = SHAPE_RES) {
  checkResolution(res);
  if (tier <= 1) return rubbleShape(material, seed, res);
  const variant = hash32(Number(seed) | 0) & 7;
  const half = res >> 1;
  const cells = new Uint8Array(res ** 3);
  if (tier === 2) {
    const maxH = Math.max(half, res - 1);
    for (let z = 0; z < res; z++) {
      for (let x = 0; x < res; x++) {
        const dx = (x + 0.5) / res - 0.5, dz = (z + 0.5) / res - 0.5;
        const middle = 1 - Math.min(1, Math.hypot(dx, dz) * 1.6);
        const noise = hash32((variant * 977 + 131 + z * 31 + x) | 0) / 0x100000000;
        const height = Math.max(middle > 0.25 ? 1 : 0, Math.min(maxH, Math.round(maxH * (0.35 + 0.45 * middle + 0.35 * noise))));
        for (let y = 0; y < height; y++) cells[x + res * (y + res * z)] = material;
      }
    }
    // Guarantee the crest reaches tier-2 height (and stays non-uniform at res = 2).
    const crest = Math.max(half, res - 2);
    for (let y = 0; y <= crest; y++) cells[half + res * (y + res * half)] = material;
    if (res === 2) cells[res * (res - 1)] = 0;
    return createShape(res, cells);
  }
  // Tier 3: solid lower half, rugged top half with >= 62.5% crown so stacked rubble stays grounded,
  // while chipping outer corners so it never collapses to a uniform cube.
  for (let z = 0; z < res; z++) {
    for (let x = 0; x < res; x++) {
      const dx = (x + 0.5) / res - 0.5, dz = (z + 0.5) / res - 0.5;
      const middle = 1 - Math.min(1, Math.hypot(dx, dz) * 1.6);
      const noise = hash32((variant * 977 + 263 + z * 31 + x) | 0) / 0x100000000;
      const height = Math.max(half, Math.min(res, Math.round(half + (res - half) * (0.3 + 0.7 * middle + 0.5 * noise))));
      for (let y = 0; y < height; y++) cells[x + res * (y + res * z)] = material;
    }
  }
  const cx = variant & 1 ? res - 1 : 0, cz = variant & 2 ? res - 1 : 0;
  cells[cx + res * (res - 1 + res * cz)] = 0;
  if (res >= 4) cells[(res - 1 - cx) + res * (res - 1 + res * cz)] = 0;
  let top = 0;
  for (let z = 0; z < res; z++) for (let x = 0; x < res; x++) if (cells[x + res * (res - 1 + res * z)]) top++;
  const need = Math.max(Math.ceil(res * res * 0.5), res >= 4 ? Math.ceil(res * res * 0.625) : res * res - 1);
  if (top < need) {
    const order = [];
    for (let z = 0; z < res; z++) for (let x = 0; x < res; x++) {
      if ((x === cx && z === cz) || (res >= 4 && x === res - 1 - cx && z === cz)) continue;
      if (cells[x + res * (res - 1 + res * z)]) continue;
      const d = Math.hypot((x + 0.5) / res - 0.5, (z + 0.5) / res - 0.5);
      order.push([d, x, z]);
    }
    order.sort((a, b) => a[0] - b[0]);
    for (const [, x, z] of order) {
      for (let y = half; y < res; y++) cells[x + res * (y + res * z)] = material;
      if (++top >= need) break;
    }
  }
  return createShape(res, cells);
}

/**
 * Thicken an existing rubble shape by one tier (1 -> 2 -> 3). Returns null
 * once `existing` is already a full-height tier-3 mound (caller stacks on y + 1).
 */
export function growRubbleShape(existing, material, seed) {
  if (!existing) return rubbleShape(material, seed);
  const tier = rubbleTier(existing);
  if (tier >= 3) return null;
  const mat = isShapeMaterial(material) ? material : existing.material;
  return rubbleMoundShape(mat, seed, tier + 1, existing.res);
}

/** Wire bytes of a shape: [res u8, runCount u16le, (length u8, material u8)*]. */
export function shapeBytes(shape) {
  return encodeCells(shape.res, shape.cells);
}

/** Decode shapeBytes() into an interned Shape; throws on anything malformed or empty. */
export function shapeFromBytes(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 3) throw new Error('invalid shape');
  const res = bytes[0];
  checkResolution(res);
  const runs = bytes[1] | (bytes[2] << 8);
  if (bytes.length !== 3 + runs * 2) throw new Error('invalid shape length');
  const cells = new Uint8Array(res ** 3);
  let at = 0;
  for (let offset = 3; offset < bytes.length; offset += 2) {
    const length = bytes[offset], material = bytes[offset + 1];
    if (!length || length > cells.length - at) throw new Error('invalid shape runs');
    cells.fill(material, at, at + length);
    at += length;
  }
  if (at !== cells.length) throw new Error('invalid shape runs');
  const shape = createShape(res, cells);
  if (!shape) throw new Error('empty shape');
  return shape;
}

/** The base64 form used by live block deltas. */
export function encodeShape(shape) {
  return shape.code;
}

/** Interned Shape of a code string; throws on anything malformed. */
export function decodeShape(code) {
  if (typeof code !== 'string' || !code.length || code.length > MAX_CODE_LENGTH) throw new Error('invalid shape code');
  const found = interned.get(code);
  if (found) return found;
  const text = atob(code);
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return shapeFromBytes(bytes);
}

// ------------------------------------------------------------------ geometry
// All coordinates below are local to the cell (0..1 per axis).

/** True when the open box (x0..x1, y0..y1, z0..z1) overlaps a solid sub-voxel. */
export function boxHitsShape(shape, x0, y0, z0, x1, y1, z1) {
  const { res, cells } = shape;
  const ix0 = Math.max(0, Math.floor(x0 * res)), ix1 = Math.min(res - 1, Math.ceil(x1 * res) - 1);
  const iy0 = Math.max(0, Math.floor(y0 * res)), iy1 = Math.min(res - 1, Math.ceil(y1 * res) - 1);
  const iz0 = Math.max(0, Math.floor(z0 * res)), iz1 = Math.min(res - 1, Math.ceil(z1 * res) - 1);
  for (let iz = iz0; iz <= iz1; iz++) {
    for (let iy = iy0; iy <= iy1; iy++) {
      for (let ix = ix0; ix <= ix1; ix++) if (cells[ix + res * (iy + res * iz)]) return true;
    }
  }
  return false;
}

/**
 * Walk a ray through one shaped cell. (ox, oy, oz) is the ray origin in cell
 * coordinates, (dx, dy, dz) its unit direction, t0 the distance at which it
 * enters the cell (0 when it starts inside) and (nx, ny, nz) the entry face.
 * Returns null on a miss (or a hit beyond maxDist), else
 * { t, nx, ny, nz, sub: [ix, iy, iz], mat, exit }, `exit` being where the
 * contiguous solid run inside this cell ends.
 */
export function raycastShape(shape, ox, oy, oz, dx, dy, dz, t0 = 0, nx = 0, ny = 0, nz = 0, maxDist = Infinity) {
  const { res, cells } = shape;
  // The sub-voxel the ray is entering: pinned on the entry axis, nudged along the
  // direction elsewhere so a point on a fine face picks the side it moves into.
  const first = (o, d, n) => {
    if (n !== 0) return n < 0 ? 0 : res - 1;
    const i = Math.floor((o + d * t0) * res + (d > 0 ? 1e-9 : d < 0 ? -1e-9 : 0));
    return i < 0 ? 0 : i >= res ? res - 1 : i;
  };
  let ix = first(ox, dx, nx), iy = first(oy, dy, ny), iz = first(oz, dz, nz);
  const stepX = dx > 0 ? 1 : -1, stepY = dy > 0 ? 1 : -1, stepZ = dz > 0 ? 1 : -1;
  const tDeltaX = dx !== 0 ? 1 / (res * Math.abs(dx)) : Infinity;
  const tDeltaY = dy !== 0 ? 1 / (res * Math.abs(dy)) : Infinity;
  const tDeltaZ = dz !== 0 ? 1 / (res * Math.abs(dz)) : Infinity;
  let tMaxX = dx !== 0 ? ((ix + (dx > 0 ? 1 : 0)) / res - ox) / dx : Infinity;
  let tMaxY = dy !== 0 ? ((iy + (dy > 0 ? 1 : 0)) / res - oy) / dy : Infinity;
  let tMaxZ = dz !== 0 ? ((iz + (dz > 0 ? 1 : 0)) / res - oz) / dz : Infinity;
  let t = t0, mx = nx, my = ny, mz = nz, hit = null;
  for (;;) {
    const material = cells[ix + res * (iy + res * iz)];
    if (!hit) {
      if (t > maxDist) return null;
      if (material) hit = { t, nx: mx, ny: my, nz: mz, sub: [ix, iy, iz], mat: material, exit: t };
    } else if (!material) {
      hit.exit = t;
      return hit;
    }
    if (tMaxX <= tMaxY && tMaxX <= tMaxZ) {
      ix += stepX; t = Math.max(t, tMaxX); tMaxX += tDeltaX; mx = -stepX; my = 0; mz = 0;
      if (ix < 0 || ix >= res) break;
    } else if (tMaxY <= tMaxZ) {
      iy += stepY; t = Math.max(t, tMaxY); tMaxY += tDeltaY; mx = 0; my = -stepY; mz = 0;
      if (iy < 0 || iy >= res) break;
    } else {
      iz += stepZ; t = Math.max(t, tMaxZ); tMaxZ += tDeltaZ; mx = 0; my = 0; mz = -stepZ;
      if (iz < 0 || iz >= res) break;
    }
  }
  if (hit) hit.exit = t;
  return hit;
}

/** Highest solid height (0..1) of the fine column under (lx, lz); 0 when the column is empty. */
export function shapeTopAt(shape, lx, lz) {
  const { res, cells } = shape;
  const ix = Math.max(0, Math.min(res - 1, Math.floor(lx * res)));
  const iz = Math.max(0, Math.min(res - 1, Math.floor(lz * res)));
  for (let iy = res - 1; iy >= 0; iy--) if (cells[ix + res * (iy + res * iz)]) return (iy + 1) / res;
  return 0;
}

/**
 * How the voxel light treats a shaped cell. `barrier`: opaque fill of at least
 * 0.75, or at most 0.5 with one completely opaque x or z plane (a thin wall).
 * `side`: where the cell's air leans (voxel-light cellClass coding: 1 +x, 2 -x,
 * 3 +y, 4 -y, 5 +z, 6 -z, 0 none). Glass counts as air.
 */
export function shapeLightClass(shape) {
  const { res, cells } = shape;
  const half = (res - 1) / 2;
  let opaque = 0, ax = 0, ay = 0, az = 0;
  const planeX = new Uint16Array(res), planeZ = new Uint16Array(res);
  for (let z = 0; z < res; z++) {
    for (let y = 0; y < res; y++) {
      for (let x = 0; x < res; x++) {
        const material = cells[x + res * (y + res * z)];
        if (material && !GLASS_MATERIALS.has(material)) { opaque++; planeX[x]++; planeZ[z]++; }
        else { ax += x - half; ay += y - half; az += z - half; }
      }
    }
  }
  const fill = opaque / cells.length;
  const wall = planeX.includes(res * res) || planeZ.includes(res * res);
  const barrier = fill >= 0.75 || (fill <= 0.5 && wall);
  const bx = Math.abs(ax), by = Math.abs(ay), bz = Math.abs(az);
  let side = 0;
  if (by >= bx && by >= bz && by > 0) side = ay > 0 ? 3 : 4;
  else if (bx >= bz && bx > 0) side = ax > 0 ? 1 : 2;
  else if (bz > 0) side = az > 0 ? 5 : 6;
  return { barrier, side };
}

// -------------------------------------------------------------- column index

/** Edge of the columns `shapesIn(cx, cz, visit)` is asked for (the mesher's chunks). */
export const SHAPE_COLUMN = 16;

/**
 * Which cells of a map are shaped, per 16x16 column: the lookup behind
 * `shapesIn`, so a mesher need not probe every cell. Cells are voxel indices
 * ((y * sz + z) * sx + x). `set(index, shape)` records a shape, or forgets the
 * cell without one; `visit(cx, cz, visit)` calls visit(x, y, z, shape) for the
 * shaped cells of column (cx, cz), in no particular order. The visitor must not
 * change shapes.
 */
export function createShapeColumns({ sx, sz }) {
  const width = Math.ceil(sx / SHAPE_COLUMN), depth = Math.ceil(sz / SHAPE_COLUMN), layer = sx * sz;
  const columns = new Map(); // cz * width + cx -> Map<voxel index, Shape>
  const columnOf = (index) => Math.floor(((index % layer) / sx | 0) / SHAPE_COLUMN) * width
    + Math.floor((index % sx) / SHAPE_COLUMN);
  return {
    set(index, shape) {
      const key = columnOf(index);
      let cells = columns.get(key);
      if (shape) {
        if (!cells) columns.set(key, cells = new Map());
        cells.set(index, shape);
      } else if (cells?.delete(index) && !cells.size) columns.delete(key);
    },
    visit(cx, cz, visit) {
      if (!(cx >= 0 && cz >= 0 && cx < width && cz < depth)) return;
      const cells = columns.get(cz * width + cx);
      if (!cells) return;
      for (const [index, shape] of cells) visit(index % sx, index / layer | 0, (index % layer) / sx | 0, shape);
    },
  };
}

// ------------------------------------------------------------ getter helpers

/** True when a solidity function may report shaped cells (movement then takes the fine path). */
export function usesShapes(solidAt) {
  return solidAt.hasShapes ? solidAt.hasShapes() : !!solidAt.shapeAt;
}

/**
 * Give `predicate` the shape support of `source` (a getter carrying .shapeAt /
 * .hasShapes(), or a world object with shapeAt and a hasShapes getter) and its
 * smooth ground (.groundField(), ground-field.js). A source without them leaves
 * the predicate as it is. Returns the predicate.
 */
export function withShapes(predicate, source) {
  if (typeof source?.groundField === 'function') predicate.groundField = () => source.groundField();
  if (typeof source?.shapeAt !== 'function') return predicate;
  predicate.shapeAt = (x, y, z) => source.shapeAt(x, y, z);
  predicate.hasShapes = () => (typeof source.hasShapes === 'function' ? source.hasShapes()
    : source.hasShapes === undefined || !!source.hasShapes);
  return predicate;
}

/** A solidity function over a block getter, carrying the getter's shapes. */
export function solidFrom(getBlock, isSolid = isSolidBlock) {
  return withShapes((x, y, z) => isSolid(getBlock(x, y, z)), getBlock);
}

/**
 * Is a world-space point inside solid matter: the solidity predicate on its
 * cell and, in a shaped cell, the sub-voxel holding the point. Pass the same
 * predicate the caller used for whole cells.
 */
export function pointSolid(solidAt, x, y, z) {
  const cx = Math.floor(x), cy = Math.floor(y), cz = Math.floor(z);
  if (!solidAt(cx, cy, cz)) return false;
  const shape = solidAt.shapeAt ? solidAt.shapeAt(cx, cy, cz) : null;
  if (!shape) return true;
  const { res } = shape;
  const at = (v, c) => Math.max(0, Math.min(res - 1, Math.floor((v - c) * res)));
  return shape.cells[at(x, cx) + res * (at(y, cy) + res * at(z, cz))] !== 0;
}
