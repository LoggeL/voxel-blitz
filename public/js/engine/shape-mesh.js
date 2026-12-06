// Client geometry of shaped cells (shared/world/voxel-shapes.js). Pure data:
// which parts of each face direction show, greedy-merged into rectangles that
// chunks.js turns into vertices, the damaged look of a shape, plus the fine
// surface heights effects rest on.
//
// A grid is { res, cells } with cells indexed x + res * (y + res * z); every
// Shape is one, and a full block is { res: 1, cells: [id] }. An eroded shape
// also has `intact`, its cells before the damage.
// A rectangle is 6 numbers [plane, u0, v0, u1, v1, material]: the face plane's
// offset along its normal axis and the face-frame extent, all in cell units.
// The face frames are those of chunks.js FACES (u x v = outward normal).

import { DAMAGE_GRID, DAMAGE_THRESHOLDS, damageCells } from './block-damage-geometry.js';

/** Added to a rectangle's material where damage cut the face open. */
export const CUT = 256;

/** Per face 0:+X 1:-X 2:+Y 3:-Y 4:+Z 5:-Z: [normal axis, normal sign, u axis, u sign, v axis, v sign]. */
export const FACE_FRAMES = Object.freeze([
  [0, 1, 2, -1, 1, 1], [0, -1, 2, 1, 1, 1],
  [1, 1, 2, 1, 0, 1], [1, -1, 0, 1, 2, 1],
  [2, 1, 0, 1, 1, 1], [2, -1, 0, -1, 1, 1],
]);

/** Material at slice k along the face normal and face coordinates (u, v). */
function sample(grid, frame, k, u, v) {
  const { res, cells } = grid;
  const stride = (axis) => (axis === 0 ? 1 : axis === 1 ? res : res * res);
  return cells[k * stride(frame[0])
    + (frame[3] > 0 ? u : res - 1 - u) * stride(frame[2])
    + (frame[5] > 0 ? v : res - 1 - v) * stride(frame[4])];
}

/** A face of material a shows against b: open air, or see-through matter of another kind. */
const shows = (a, b, seeThrough) => a !== 0 && (b === 0 || (b !== a && seeThrough(b)));

/** Greedy-merge a size x size material mask into rectangles on `plane` (the mask is consumed). */
function mergeMask(mask, size, plane, out) {
  for (let v = 0; v < size; v++) {
    for (let u = 0; u < size; u++) {
      const material = mask[u + size * v];
      if (!material) continue;
      let width = 1;
      while (u + width < size && mask[u + width + size * v] === material) width++;
      let height = 1;
      grow: while (v + height < size) {
        for (let i = 0; i < width; i++) if (mask[u + i + size * (v + height)] !== material) break grow;
        height++;
      }
      for (let j = 0; j < height; j++) mask.fill(0, u + size * (v + j), u + width + size * (v + j));
      out.push(plane, u / size, v / size, (u + width) / size, (v + height) / size, material);
    }
  }
  return out;
}

/** Faces of one direction strictly inside the cell: no neighbour can change them. */
function interiorRects(grid, f, seeThrough) {
  const frame = FACE_FRAMES[f], sign = frame[1], { res } = grid;
  const intact = grid.intact ? { res, cells: grid.intact } : null;
  const out = [], mask = new Uint16Array(res * res);
  for (let k = 0; k < res; k++) {
    const next = k + sign;
    if (next < 0 || next >= res) continue;
    for (let v = 0; v < res; v++) {
      for (let u = 0; u < res; u++) {
        const a = sample(grid, frame, k, u, v), b = sample(grid, frame, next, u, v);
        const cut = intact && !b && sample(intact, frame, next, u, v) ? CUT : 0;
        mask[u + res * v] = shows(a, b, seeThrough) ? a | cut : 0;
      }
    }
    mergeMask(mask, res, (sign > 0 ? k + 1 : k) / res, out);
  }
  return out;
}

/**
 * Faces of one direction on the cell boundary that show against `neighbour`,
 * the grid of the adjacent cell (null for air). Resolutions may differ.
 */
export function boundaryRects(grid, f, neighbour, seeThrough) {
  const frame = FACE_FRAMES[f], sign = frame[1];
  const own = grid.res, other = neighbour ? neighbour.res : 1;
  const size = Math.max(own, other);
  const slice = sign > 0 ? own - 1 : 0;
  const facing = sign > 0 ? 0 : other - 1;
  const mask = new Uint8Array(size * size);
  for (let v = 0; v < size; v++) {
    for (let u = 0; u < size; u++) {
      const a = sample(grid, frame, slice, (u * own / size) | 0, (v * own / size) | 0);
      const b = neighbour ? sample(neighbour, frame, facing, (u * other / size) | 0, (v * other / size) | 0) : 0;
      mask[u + size * v] = shows(a, b, seeThrough) ? a : 0;
    }
  }
  return mergeMask(mask, size, sign > 0 ? 1 : 0, []);
}

// Shapes are immutable and interned, so one entry per code; unshared shapes
// beyond the intern cap are collected with their entry.
const CACHE = new WeakMap();

/**
 * The cached rectangles of a Shape, per face: `inner` (inside the cell) and
 * `open` (on the boundary with air beyond). `seeThrough` must be the same
 * predicate on every call (the mesher has one).
 */
export function shapeRects(shape, seeThrough) {
  let entry = CACHE.get(shape);
  if (!entry) {
    entry = { inner: [], open: [] };
    for (let f = 0; f < 6; f++) {
      entry.inner.push(interiorRects(shape, f, seeThrough));
      entry.open.push(boundaryRects(shape, f, null, seeThrough));
    }
    CACHE.set(shape, entry);
  }
  return entry;
}

/** The sub-voxels of `shape` that a whole block's erosion mask still holds. */
function bite(shape, mask) {
  const res = Math.max(shape.res, DAMAGE_GRID), from = shape.res;
  const cells = new Uint8Array(res ** 3), intact = new Uint8Array(res ** 3);
  let count = 0, whole = 0;
  for (let z = 0, i = 0; z < res; z++) {
    for (let y = 0; y < res; y++) {
      for (let x = 0; x < res; x++, i++) {
        const material = shape.cells[((x * from / res) | 0)
          + from * (((y * from / res) | 0) + from * ((z * from / res) | 0))];
        if (!material) continue;
        intact[i] = material;
        whole++;
        if (!mask[((x * DAMAGE_GRID / res) | 0)
          + DAMAGE_GRID * (((y * DAMAGE_GRID / res) | 0) + DAMAGE_GRID * ((z * DAMAGE_GRID / res) | 0))]) continue;
        cells[i] = material;
        count++;
      }
    }
  }
  return { res, cells, intact, count, whole };
}

// Shape -> Map<erosion mask of a position and stage, the grid drawn>.
const ERODED = new WeakMap();

/**
 * The shaped cell at (x, y, z) as damage `stage` draws it (render only, the
 * collider keeps the shape): the shape cut by the block's erosion mask. It
 * never vanishes (a thin shape keeps the last bite that left something), and a
 * shape the stage's mask would miss shows the first bite that does not.
 */
export function erodedShape(shape, x, y, z, stage) {
  if (!(stage > 0)) return shape;
  const mask = damageCells(x, y, z, stage);
  let byMask = ERODED.get(shape);
  if (!byMask) ERODED.set(shape, byMask = new Map());
  let drawn = byMask.get(mask);
  if (drawn) return drawn;
  drawn = shape;
  for (let s = 1; s <= DAMAGE_THRESHOLDS.length; s++) {
    const next = bite(shape, damageCells(x, y, z, s));
    if (!next.count) break;
    if (next.count < next.whole) drawn = next;
    if (drawn !== shape && s >= stage) break;
  }
  byMask.set(mask, drawn);
  return drawn;
}

// Far off, a quarter-metre step is smaller than a pixel: lit treads and shaded
// risers then alias into moire. The mesher marks the stair faces of stepped
// cells and the terrain shader (chunks.js, TERRAIN_PITCH) lets them read as the
// one slope they average to. Shading only: the geometry stays what is hit.

const PITCHES = new WeakMap();

/** Whether three column heights along a line climb one sub-voxel each. */
function stairRun(height, res, from, stride) {
  for (let i = 0; i + 2 < res; i++) {
    const a = height[from + stride * i];
    if (a && height[from + stride * (i + 1)] === a + 1 && height[from + stride * (i + 2)] === a + 2) return true;
  }
  return false;
}

/**
 * How a stepped cell climbs: 0 when it is no stair, else 1..8 for (a, b) in
 * {-1, 0, 1} along x and z, counted as (a + 1) + 3 * (b + 1) with the (0, 0)
 * slot left out. Pitches, hips and valleys read; tents and flat tops do not.
 */
export function shapePitch(shape) {
  let code = PITCHES.get(shape);
  if (code !== undefined) return code;
  const { res, cells } = shape;
  const height = new Uint8Array(res * res);
  for (let z = 0; z < res; z++) {
    for (let x = 0; x < res; x++) {
      let top = res;
      while (top > 0 && !cells[x + res * (top - 1 + res * z)]) top--;
      height[x + res * z] = top;
    }
  }
  const climb = [0, 0];
  for (let axis = 0; axis < 2; axis++) {
    const along = axis ? res : 1, across = axis ? 1 : res;
    let up = false, down = false;
    for (let line = 0; line < res; line++) {
      up ||= stairRun(height, res, line * across, along);
      down ||= stairRun(height, res, line * across + (res - 1) * along, -along);
    }
    climb[axis] = Number(up) - Number(down);
  }
  const k = climb[0] + 1 + 3 * (climb[1] + 1);
  code = k === 4 ? 0 : k < 4 ? k + 1 : k;
  PITCHES.set(shape, code);
  return code;
}

/** Whether face f of a cell with pitch `code` is a tread or a downhill riser. */
export function pitchFace(code, f) {
  if (!code || f === 3) return false;
  if (f === 2) return true;
  const k = code <= 4 ? code - 1 : code;
  const climb = f < 2 ? (k % 3) - 1 : Math.floor(k / 3) - 1;
  // Downhill is against the climb: faces 0 and 4 look up their axis, 1 and 5 down.
  return climb === (f === 0 || f === 4 ? -1 : 1);
}

const clampSub = (value, res) => Math.max(0, Math.min(res - 1, Math.floor(value * res)));

/**
 * World height of the surface above a point that lies inside solid matter: the
 * cell top, or in a shaped cell the top of the sub-voxel run holding the point.
 */
export function surfaceAbove(shapeAt, x, y, z) {
  const cx = Math.floor(x), cy = Math.floor(y), cz = Math.floor(z);
  const shape = shapeAt ? shapeAt(cx, cy, cz) : null;
  if (!shape) return cy + 1;
  const { res, cells } = shape;
  const column = clampSub(x - cx, res) + res * res * clampSub(z - cz, res);
  let iy = clampSub(y - cy, res);
  while (iy < res && cells[column + res * iy]) iy++;
  return cy + iy / res;
}

/** Height (0..1) of the highest solid sub-voxel at or below local height `ly` in a column; 0 when none. */
export function columnTopBelow(shape, lx, ly, lz) {
  const { res, cells } = shape;
  const column = clampSub(lx, res) + res * res * clampSub(lz, res);
  for (let iy = Math.min(res - 1, Math.floor(ly * res)); iy >= 0; iy--) {
    if (cells[column + res * iy]) return (iy + 1) / res;
  }
  return 0;
}

/** The height of a shape whose top is level over the whole cell (a slab or curb); 0 otherwise. */
export function flatTop(shape) {
  const { res, cells } = shape;
  let height = -1;
  for (let z = 0; z < res; z++) {
    for (let x = 0; x < res; x++) {
      let top = res;
      while (top > 0 && !cells[x + res * (top - 1 + res * z)]) top--;
      if (height < 0) height = top;
      else if (top !== height) return 0;
    }
  }
  return height / res;
}
