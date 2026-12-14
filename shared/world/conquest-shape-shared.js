// Standardized, budget-disciplined 0.25 m micro-geometry & lattice-parts stamp
// library shared by all Frontier & Redrock Conquest site shape modules.
// Every stamp snaps cleanly to 0.25 m quarters (0.125 m for lattice-parts) so
// all sites reuse the same interned shape codes and stay comfortably inside
// SHAPE_CAPS (shared/world/shape-pass.js).
//
// Generator / shape-pass code: NEVER import `worlddata.js` or `templates.js`.

import {
  BARRICADE, BRICK, COBBLE_WALL, CONCRETE, CORRUGATED_STEEL, DUST_PLASTER, DUST_SANDSTONE,
  DUST_TILE, DUST_TRIM, DUST_WOOD, GLASS, MC_GLOWSTONE, METAL, MOLTEN, PALE, PLANK, ROOF, RUST,
  SOOT_BRICK, STONE, TERRACOTTA_ROOF, TIMBER, WHITE_PLASTER,
} from './blocks.js';
import {
  createShape, fullShape, isGlassMaterial, rotateShapeY, rubbleShape, shapeFromBoxes,
  shapeHasMaterial, uniformMaterial,
} from './voxel-shapes.js';
import {
  brokenTop, coping, courses, debrisPile, embrasure, flight, ladderProfile, member, brace,
  railFence, recessWindow, relief, reveal, roofPitch, round, slopeShape, viga,
} from './shape-brushes.js';
import { archTrussParts, normalizeParts, twinCells, writeParts } from './lattice-parts.js';

export const Q = 4;
export const SNAP = 0.125;
export const snap = (v) => Math.round(v / SNAP) * SNAP + 0;
export const snapQuarter = (v) => Math.round(v * Q) / Q + 0;

/** Default wall block IDs that facade trim stamps may paint onto. */
export const DEFAULT_WALL_IDS = Object.freeze(new Set([
  WHITE_PLASTER, DUST_PLASTER, COBBLE_WALL, CONCRETE, PALE, BRICK, SOOT_BRICK,
  DUST_SANDSTONE, DUST_TRIM, STONE, TIMBER, DUST_WOOD, PLANK, CORRUGATED_STEEL,
]));

// -------------------------------------------------------------- cell draft API

/** [u along wall, d inward from `face`] for sub-voxel (ix, iz). */
export function wallQ(face, ix, iz) {
  if (face === '-z') return [ix, iz];
  if (face === '+z') return [ix, Q - 1 - iz];
  if (face === '-x') return [iz, ix];
  if (face === '+x') return [iz, Q - 1 - ix];
  throw new RangeError(`unknown face: ${face}`);
}

/** Cell [x, z] at position `u` along a wall facing `face` in row `line`. */
export const wallCell = (face, u, line) => (face[1] === 'z' ? [u, line] : [line, u]);

/**
 * Multi-feature quarter-voxel accumulator for a Conquest shape pass.
 * Allows multiple stamps (quoins, lintels, shutters, door casings, cornice,
 * bevels) to compose onto the same wall cell and commit once through `pass.put`.
 *
 * - `paint(x, y, z, fn)` starts from the cell's full block (`id`) and mutates quarters
 * - `add(x, y, z, fn)` starts from an empty cell (`0`) and adds matter
 * - `box(x, y, z, x0, y0, z0, x1, y1, z1, mat)` paints a quarter box in cell-local [0..4]
 * - `wallFace(spec)` returns a wall-local `(u, v, d)` painter helper
 * - `commit()` writes every edited cell through `pass.put`, ensuring `shapeHasMaterial(shape, id)`
 */
export function createDraft(pass) {
  const edits = new Map();

  function ensure(x, y, z, full) {
    if (!pass.solid(x, y, z)) return null;
    const key = `${x},${y},${z}`;
    let edit = edits.get(key);
    if (edit) return edit;
    const id = pass.get(x, y, z);
    edit = { x, y, z, id, cells: new Uint8Array(Q ** 3).fill(full ? id : 0) };
    edits.set(key, edit);
    return edit;
  }

  function visit(x, y, z, full, fn) {
    const edit = ensure(x, y, z, full);
    if (!edit) return;
    const { id, cells } = edit;
    for (let iz = 0; iz < Q; iz++) {
      for (let iy = 0; iy < Q; iy++) {
        for (let ix = 0; ix < Q; ix++) {
          const i = ix + Q * (iy + Q * iz);
          const next = fn(ix, iy, iz, cells[i], id, x + (ix + 0.5) / Q, y + (iy + 0.5) / Q, z + (iz + 0.5) / Q);
          if (next !== undefined && next !== null && next !== false) cells[i] = next;
        }
      }
    }
  }

  const draft = {
    paint(x, y, z, fn) { visit(x, y, z, true, fn); },
    add(x, y, z, fn) { visit(x, y, z, false, (...args) => fn(...args) || null); },
    box(x, y, z, x0, y0, z0, x1, y1, z1, material, { full = true } = {}) {
      const edit = ensure(x, y, z, full);
      if (!edit) return;
      for (let iz = Math.max(0, z0); iz < Math.min(Q, z1); iz++) {
        for (let iy = Math.max(0, y0); iy < Math.min(Q, y1); iy++) {
          edit.cells.fill(material, Math.max(0, x0) + Q * (iy + Q * iz), Math.min(Q, x1) + Q * (iy + Q * iz));
        }
      }
    },
    /** Wall-face coordinate helper: u along wall from `start`, v up from `base`, d inward from `side`. */
    wallFace({ side, line, start, length, base, wallIds = DEFAULT_WALL_IDS }) {
      const alongX = side[1] === 'z';
      const cellOf = (c, row) => (alongX ? [start + c, base + row, line] : [line, base + row, start + c]);
      return {
        side, line, start, length, base, cell: cellOf,
        get: (c, row) => pass.get(...cellOf(c, row)),
        solid: (c, row) => pass.solid(...cellOf(c, row)),
        box(u0, u1, v0, v1, material, d0 = 0, d1 = 1, only = wallIds) {
          for (let row = Math.floor(v0 / Q); row <= Math.floor((v1 - 1) / Q); row++) {
            for (let c = Math.max(0, Math.floor(u0 / Q)); c <= Math.min(length - 1, Math.floor((u1 - 1) / Q)); c++) {
              const [x, y, z] = cellOf(c, row);
              if (!pass.solid(x, y, z) || isGlassMaterial(pass.get(x, y, z))) continue;
              if (only && !only.has(pass.get(x, y, z))) continue;
              draft.paint(x, y, z, (ix, iy, iz) => {
                const [along, d] = wallQ(side, ix, iz);
                const u = c * Q + along, v = row * Q + iy;
                return u >= u0 && u < u1 && v >= v0 && v < v1 && d >= d0 && d < d1 ? material : undefined;
              });
            }
          }
        },
      };
    },
    /** Commit all accumulated edits through `pass.put`. Returns `{ written, skipped }`. */
    commit() {
      let written = 0, skipped = 0;
      for (const { x, y, z, id, cells } of edits.values()) {
        const shape = createShape(Q, cells);
        if (shape && shapeHasMaterial(shape, id) && pass.put(x, y, z, shape)) written++;
        else skipped++;
      }
      edits.clear();
      return { written, skipped };
    },
    get size() { return edits.size; },
  };
  return draft;
}

// ----------------------------------------------- windows (checkWindow-safe!)

/**
 * Framed recessed window over GLASS cells `[u0..u1] x [y0..y1]` on wall `line`
 * facing `face`.
 *
 * CRITICAL CONTRACT (`tools/voxel-damage-live-test.mjs` `checkWindow`):
 * - Every GLASS cell keeps `GLASS` as its coarse block ID (via `pass.put`),
 *   holds `GLASS` sub-voxels at depth `d = 1`, AND has `frame` as its primary
 *   non-glass material (`shape.material === frame !== GLASS`).
 * - Full-depth sill (`iy = 0, d = 0..3`, outer quarter `sill`, inner 3 quarters
 *   `frame` so `frame` strictly dominates non-glass count on every cell!) keeps
 *   players from getting stuck on the 0.5 m inner recess.
 * - Optional `draft` paints a stone/concrete/timber lintel above and shutters
 *   (`shutters` block ID, e.g. `BARRICADE` or `TIMBER`) beside.
 */
export function framedWindow(pass, draft, {
  face,
  line,
  u0,
  u1 = u0,
  y0,
  y1 = y0,
  frame = TIMBER,
  sill = DUST_SANDSTONE,
  lintel = DUST_SANDSTONE,
  shutters = null,
  mullions = true,
  wallIds = DEFAULT_WALL_IDS,
} = {}) {
  let written = 0;
  for (let u = u0; u <= u1; u++) {
    const [x, z] = wallCell(face, u, line);
    for (let y = y0; y <= y1; y++) {
      const glass = pass.get(x, y, z);
      if (!isGlassMaterial(glass)) continue;
      const isLeft = u === u0, isRight = u === u1;
      const isBottom = y === y0, isTop = y === y1;
      const cells = new Uint8Array(Q ** 3);
      for (let iz = 0; iz < Q; iz++) {
        for (let iy = 0; iy < Q; iy++) {
          for (let ix = 0; ix < Q; ix++) {
            const [q, d] = wallQ(face, ix, iz);
            let m = 0;
            if (isBottom && iy === 0) {
              // Outer quarter sill lip + inner 3 quarters frame -> frame strictly dominates sill even without mullions!
              m = d === 0 ? sill : frame;
            } else if (d < 2 && ((isLeft && q === 0) || (isRight && q === Q - 1) || (isTop && iy === Q - 1))) {
              m = frame;
            } else if (d === 1) {
              const bar = mullions && ((!isLeft && q === 0) || (!isBottom && iy === 0));
              m = bar ? frame : glass;
            }
            cells[ix + Q * (iy + Q * iz)] = m;
          }
        }
      }
      const shape = createShape(Q, cells);
      if (shape && shapeHasMaterial(shape, glass) && pass.put(x, y, z, shape)) written++;
    }
  }

  if (draft) {
    for (let u = u0; u <= u1; u++) {
      const [lx, lz] = wallCell(face, u, line);
      if (lintel && pass.solid(lx, y1 + 1, lz) && wallIds.has(pass.get(lx, y1 + 1, lz))) {
        draft.paint(lx, y1 + 1, lz, (ix, iy, iz) => (wallQ(face, ix, iz)[1] === 0 && iy === 0 ? lintel : undefined));
      }
    }
    if (shutters) {
      for (const [su, qMin, qMax] of [[u0 - 1, 2, 4], [u1 + 1, 0, 2]]) {
        const [sx, sz] = wallCell(face, su, line);
        for (let y = y0; y <= y1; y++) {
          if (!pass.solid(sx, y, sz) || !wallIds.has(pass.get(sx, y, sz))) continue;
          draft.paint(sx, y, sz, (ix, iy, iz) => {
            const [q, d] = wallQ(face, ix, iz);
            return d === 0 && q >= qMin && q < qMax ? shutters : undefined;
          });
        }
      }
    }
  }
  return written;
}

/** Tall arched mission / church / depot window over GLASS column(s) (checkWindow-safe). */
export function archedWindow(pass, draft, {
  face,
  line,
  u0,
  u1 = u0,
  y0,
  y1,
  frame = DUST_SANDSTONE,
  barMat = TIMBER,
  wallIds = DEFAULT_WALL_IDS,
} = {}) {
  let written = 0;
  const spanU = (u1 - u0 + 1) * Q;
  const rows = (y1 - y0 + 1) * Q;
  for (let u = u0; u <= u1; u++) {
    const [x, z] = wallCell(face, u, line);
    for (let y = y0; y <= y1; y++) {
      const glass = pass.get(x, y, z);
      if (!isGlassMaterial(glass)) continue;
      const cells = new Uint8Array(Q ** 3);
      for (let iz = 0; iz < Q; iz++) {
        for (let iy = 0; iy < Q; iy++) {
          for (let ix = 0; ix < Q; ix++) {
            const [q, d] = wallQ(face, ix, iz);
            const gu = (u - u0) * Q + q;
            const gv = (y - y0) * Q + iy;
            const edgeDist = Math.min(gu, spanU - 1 - gu);
            const head = gv === rows - 1 || (gv >= rows - 3 && edgeDist < 1) || (gv === rows - 2 && edgeDist < 2);
            let m = 0;
            if (gv === 0) m = frame;
            else if (d < 2 && (gu === 0 || gu === spanU - 1 || head)) m = frame;
            else if (d === 1) m = (gv % Q === 0 || (u > u0 && q === 0)) ? barMat : glass;
            cells[ix + Q * (iy + Q * iz)] = m;
          }
        }
      }
      const shape = createShape(Q, cells);
      if (shape && shapeHasMaterial(shape, glass) && pass.put(x, y, z, shape)) written++;
    }
  }
  if (draft) {
    for (let u = u0; u <= u1; u++) {
      const [lx, lz] = wallCell(face, u, line);
      if (pass.solid(lx, y1 + 1, lz) && wallIds.has(pass.get(lx, y1 + 1, lz))) {
        draft.paint(lx, y1 + 1, lz, (ix, iy, iz) => (wallQ(face, ix, iz)[1] === 0 && iy <= 1 ? frame : undefined));
      }
    }
  }
  return written;
}

/** Industrial steel-mullioned clerestory window band (reuses canonical `recessWindow`). */
export function industrialClerestory(pass, box, { face, frame = RUST, bars = true } = {}) {
  return recessWindow(pass, box, { face, frame, bars });
}

/** Fake recessed window painted onto a solid outer wall (never opens a hole). */
export function blindWindow(draft, pass, {
  face, line, u0, u1 = u0, y0, y1 = y0, frame = RUST, backing = SOOT_BRICK,
} = {}) {
  for (let u = u0; u <= u1; u++) {
    const [x, z] = wallCell(face, u, line);
    for (let y = y0; y <= y1; y++) {
      if (!pass.solid(x, y, z) || isGlassMaterial(pass.get(x, y, z))) continue;
      draft.paint(x, y, z, (ix, iy, iz) => {
        const [q, d] = wallQ(face, ix, iz);
        if (d > 2) return undefined;
        const rim = (u === u0 && q === 0) || (u === u1 && q === Q - 1) || (y === y0 && iy === 0) || (y === y1 && iy === Q - 1);
        if (rim) return d < 2 ? frame : undefined;
        if (d === 0) return 0;
        if (d === 2) return backing;
        return (u !== u0 && q === 0) || (y !== y0 && iy === 0) ? frame : GLASS;
      });
    }
  }
}

// ---------------------------------------- doorways, quoins, cornices & timber

/**
 * Doorway reveal & surround painted into the wall cells beside & above an
 * opening `[u0..u1] x [y0..y1]`. Never writes into the opening itself so walk
 * width & clearance stay 100% preserved.
 * - `arch: true` adds stepped corner corbels.
 * - `slim: true` paints flush adobe/timber jambs + heavier lintel beam without rebate.
 */
export function doorReveal(draft, pass, {
  face,
  line,
  u0,
  u1,
  y0,
  y1,
  casing = DUST_SANDSTONE,
  arch = false,
  slim = false,
  wallIds = DEFAULT_WALL_IDS,
} = {}) {
  for (let u = u0 - 1; u <= u1 + 1; u++) {
    const [x, z] = wallCell(face, u, line);
    for (let y = y0; y <= y1 + 1; y++) {
      const beside = u < u0 || u > u1;
      const over = y > y1;
      if (!beside && !over) continue;
      if (!pass.solid(x, y, z) || !wallIds.has(pass.get(x, y, z))) continue;
      draft.paint(x, y, z, (ix, iy, iz) => {
        const [q, d] = wallQ(face, ix, iz);
        const side = u < u0 ? Q - 1 - q : q;
        if (slim) {
          if (over) return d === 0 && iy <= 1 && (!beside || side <= 1) ? casing : undefined;
          return d === 0 && side === 0 ? casing : undefined;
        }
        if (beside && over) return d === 0 && side <= 1 && iy <= 1 ? casing : undefined;
        const away = beside ? side : iy;
        if (arch && over && (u === u0 || u === u1) && iy === 0 && ((u === u0 && q === 0) || (u === u1 && q === Q - 1))) {
          return d === 0 ? casing : undefined;
        }
        if (away === 0 && d === 0) return 0; // crisp 0.25 m rebate
        return away < 2 && d < 2 ? casing : undefined;
      });
    }
  }
}

/** Classic alternating dressed stone corner quoins (only 2 canonical shapes per face!). */
export function quoinStrip(draft, pass, {
  face,
  line,
  u,
  edge = 'left',
  y0,
  y1,
  trim = DUST_SANDSTONE,
  alternating = true,
  wallIds = DEFAULT_WALL_IDS,
} = {}) {
  const [x, z] = wallCell(face, u, line);
  for (let y = y0; y <= y1; y++) {
    if (!pass.solid(x, y, z) || !wallIds.has(pass.get(x, y, z))) continue;
    const wide = alternating && ((y - y0) & 1) === 1 ? 3 : 2;
    draft.paint(x, y, z, (ix, iy, iz) => {
      const [q, d] = wallQ(face, ix, iz);
      if (d !== 0) return undefined;
      const hit = edge === 'left' ? q < wide : q >= Q - wide;
      return hit ? trim : undefined;
    });
  }
}

/** Undercut stone/concrete cornice molding running along a wall top or belt line. */
export function corniceBand(draft, pass, {
  face, line, u0, u1, y, trim = DUST_SANDSTONE, undercut = true, wallIds = DEFAULT_WALL_IDS,
} = {}) {
  for (let u = u0; u <= u1; u++) {
    const [x, z] = wallCell(face, u, line);
    if (!pass.solid(x, y, z) || !wallIds.has(pass.get(x, y, z))) continue;
    draft.paint(x, y, z, (ix, iy, iz) => {
      const [, d] = wallQ(face, ix, iz);
      if (d !== 0) return undefined;
      if (undercut && iy === 0) return 0;
      if (iy === Q - 1) return trim;
      return undefined;
    });
  }
}

/** Chamfer outer upper and/or lower 0.25 m lip on a cornice, roof brow, or gable edge. */
export function chamferEdge(draft, pass, { x, y, z, face, top = true, bottom = false, materials = null } = {}) {
  if (!pass.solid(x, y, z)) return;
  if (materials && !materials.has(pass.get(x, y, z))) return;
  draft.paint(x, y, z, (ix, iy, iz) => {
    const [, d] = wallQ(face, ix, iz);
    if (d !== 0) return undefined;
    if ((top && iy === Q - 1) || (bottom && iy === 0)) return 0;
    return undefined;
  });
}

/** Half-timbered vertical posts & horizontal belt rails flush in a wall face. */
export function timberFraming(draft, pass, {
  face, line, u0, u1, y0, y1, beam = TIMBER, postEvery = 3, wallIds = DEFAULT_WALL_IDS,
} = {}) {
  for (let u = u0; u <= u1; u++) {
    const [x, z] = wallCell(face, u, line);
    const hasPost = (u - u0) % postEvery === 0 || u === u1;
    for (let y = y0; y <= y1; y++) {
      if (!pass.solid(x, y, z) || !wallIds.has(pass.get(x, y, z))) continue;
      const isRail = y === y0 || y === y1;
      if (!hasPost && !isRail) continue;
      draft.paint(x, y, z, (ix, iy, iz) => {
        const [q, d] = wallQ(face, ix, iz);
        if (d !== 0) return undefined;
        if (hasPost && q === 1) return beam;
        if (isRail && ((y === y0 && iy === 0) || (y === y1 && iy === Q - 1))) return beam;
        return undefined;
      });
    }
  }
}

// Bounded 3-pattern peeled plaster table (keeps distinct shape count tiny!)
const PEEL_MASKS = Object.freeze([
  [0b0111, 0b1111, 0b0110, 0b0100],
  [0b1110, 0b0111, 0b0011, 0b0000],
  [0b1111, 0b1100, 0b1110, 0b0100],
]);

/** Ragged patch of weathered/peeled plaster exposing masonry or brick underneath. */
export function weatheredPlaster(draft, pass, {
  face, line, u, y, underMat = COBBLE_WALL, variant = 0, wallIds = DEFAULT_WALL_IDS,
} = {}) {
  const [x, z] = wallCell(face, u, line);
  if (!pass.solid(x, y, z) || !wallIds.has(pass.get(x, y, z))) return;
  const mask = PEEL_MASKS[Math.abs(variant) % PEEL_MASKS.length];
  draft.paint(x, y, z, (ix, iy, iz) => {
    const [q, d] = wallQ(face, ix, iz);
    return d === 0 && ((mask[iy] >> q) & 1) ? underMat : undefined;
  });
}

/** Sculpt a solid `MC_GLOWSTONE` or `MOLTEN` cell into a 0.25 m caged lamp (keeps emissive ID). */
export function cagedLamp(pass, x, y, z, { cage = METAL, mount = 'ceiling', face = '-z' } = {}) {
  const id = pass.get(x, y, z);
  if (id !== MC_GLOWSTONE && id !== MOLTEN) return false;
  const cells = new Uint8Array(Q ** 3);
  for (let iz = 0; iz < Q; iz++) {
    for (let iy = 0; iy < Q; iy++) {
      for (let ix = 0; ix < Q; ix++) {
        let m = 0;
        if (mount === 'ceiling') {
          if (iy === 3) m = (ix === 0 || ix === 3 || iz === 0 || iz === 3) ? cage : id;
          else if (iy === 2 && ix >= 1 && ix <= 2 && iz >= 1 && iz <= 2) m = id;
          else if (iy === 2 && ((ix === 0 || ix === 3) && (iz === 1 || iz === 2))) m = cage;
        } else if (mount === 'post') {
          if (iy === 0 || iy === 3) m = (ix >= 1 && ix <= 2 && iz >= 1 && iz <= 2) ? cage : 0;
          else if (ix >= 1 && ix <= 2 && iz >= 1 && iz <= 2) m = id;
        } else {
          const [q, d] = wallQ(face, ix, iz);
          if (d === 3 && q >= 1 && q <= 2 && iy >= 1 && iy <= 2) m = cage;
          else if (d === 2 && q >= 1 && q <= 2 && iy >= 1 && iy <= 2) m = id;
          else if (d === 1 && q >= 1 && q <= 2 && (iy === 0 || iy === 3)) m = cage;
        }
        cells[ix + Q * (iy + Q * iz)] = m;
      }
    }
  }
  const shape = createShape(Q, cells);
  return !!shape && shapeHasMaterial(shape, id) && pass.put(x, y, z, shape);
}

// ----------------------------------------- fortifications, roofs & stairs API

export const shapeBunkerSlit = (pass, box, opts) => embrasure(pass, box, opts);
export const shapeSandbags = (pass, box, { materials = BARRICADE } = {}) => courses(pass, box, { materials });
export const shapeWallCoping = (pass, box, opts) => coping(pass, box, opts);
export const shapeRuinTop = (pass, box, opts) => brokenTop(pass, box, opts);
export const shapeRubble = (pass, box, opts) => debrisPile(pass, box, opts);
export const shapeStairs = (pass, box, opts) => flight(pass, box, opts);
export const shapeGuardRail = (pass, box, { materials = [RUST, METAL], kick = 1, post = 1 } = {}) => railFence(
  pass, box, { materials, style: 'guard', kick, post },
);
export const shapeFence = (pass, box, { materials = [TIMBER, PLANK, DUST_WOOD], post = 2 } = {}) => railFence(
  pass, box, { materials, style: 'fence', post },
);

/**
 * Shape a 1:1 gable/pitched roof with `roofPitch` (directly compatible with
 * `mesh-pieces/roofs.js` `roofSkins()`!).
 */
export function shapeRoof(pass, box, {
  materials = [ROOF, TERRACOTTA_ROOF, CORRUGATED_STEEL, DUST_TILE],
  eave = 2,
  ridge = SOOT_BRICK,
  rafters = TIMBER,
  verge = TIMBER,
} = {}) {
  return roofPitch(pass, box, { materials, eave, ridge, rafters, verge });
}

/** Shape every `'entrance'` flight recorded inside `box` into 0.25 m smooth stairs. */
export function shapeEntrances(pass, kit, box) {
  let written = 0;
  for (const e of kit.features) {
    if (e.kind !== 'entrance') continue;
    if (e.x < box.x0 || e.x > box.x1 || e.z < box.z0 || e.z > box.z1) continue;
    const x1 = e.x + e.nx * e.steps, z1 = e.z + e.nz * e.steps;
    const rise = e.nx > 0 ? '-x' : e.nx < 0 ? '+x' : e.nz > 0 ? '-z' : '+z';
    written += flight(pass, [e.x + e.nx, e.floorY - e.steps + 1, e.z + e.nz, x1, e.floorY, z1], { rise });
  }
  return written;
}

// ----------------------------------------- standardized lattice-parts builders
// Pure data lists (JSON-able, snapped to 0.125 m / 0.25 m) so a site's
// `shapes/<site>.js` writes the collision twin (`applyLatticeParts`) AND the
// client's `public/js/engine/mesh-pieces/sites/<map>-<site>.js` draws the exact
// same parts via `drawPartsSteps` / `revolve.drawParts` with 0 collision drift!

/** Warren truss bridge / gantry span parts list (twin truss planes + top cross-ties). */
export function trussSpanParts({
  minX, maxX, minZ, maxZ, y0, y1,
  axis = 'x',
  bayEvery = 4,
  chordW = 0.5,
  webW = 0.25,
  chordMat = METAL,
  webMat = RUST,
  ids = [METAL, RUST],
  group = 'truss',
}) {
  const parts = [];
  const chord = { id: ids, mat: chordMat, group };
  const web = { id: ids, mat: webMat, group, tone: 0.95 };
  const by0 = snap(y0 + 0.5), by1 = snap(y1 + 0.5);

  if (axis === 'x') {
    const zA = snap(minZ + 0.5), zB = snap(maxZ + 0.5);
    const xA = snap(minX + 0.5), xB = snap(maxX + 0.5);
    for (const z of [zA, zB]) {
      parts.push({ kind: 'member', a: [xA, by0, z], b: [xB, by0, z], w: chordW, h: chordW, up: [0, 0, 1], ...chord });
      parts.push({ kind: 'member', a: [xA, by1, z], b: [xB, by1, z], w: chordW, h: chordW, up: [0, 0, 1], ...chord });
      let idx = 0;
      for (let x = minX; x <= maxX; x += bayEvery, idx++) {
        const px = snap(x + 0.5);
        parts.push({ kind: 'member', a: [px, by0, z], b: [px, by1, z], w: chordW, h: chordW, up: [0, 0, 1], ...chord, tone: 0.95 });
        const nx = Math.min(maxX, x + bayEvery);
        if (nx > x) {
          const qx = snap(nx + 0.5);
          const a = idx % 2 === 0 ? [px, by0, z] : [px, by1, z];
          const b = idx % 2 === 0 ? [qx, by1, z] : [qx, by0, z];
          parts.push({ kind: 'brace', a, b, w: webW, h: chordW, up: [0, 0, 1], ...web });
        }
      }
    }
    for (let x = minX; x <= maxX; x += bayEvery) {
      const px = snap(x + 0.5);
      parts.push({ kind: 'member', a: [px, by1, zA], b: [px, by1, zB], w: chordW, h: chordW, up: [1, 0, 0], ...chord, tone: 0.95 });
    }
  } else {
    const xA = snap(minX + 0.5), xB = snap(maxX + 0.5);
    const zA = snap(minZ + 0.5), zB = snap(maxZ + 0.5);
    for (const x of [xA, xB]) {
      parts.push({ kind: 'member', a: [x, by0, zA], b: [x, by0, zB], w: chordW, h: chordW, up: [1, 0, 0], ...chord });
      parts.push({ kind: 'member', a: [x, by1, zA], b: [x, by1, zB], w: chordW, h: chordW, up: [1, 0, 0], ...chord });
      let idx = 0;
      for (let z = minZ; z <= maxZ; z += bayEvery, idx++) {
        const pz = snap(z + 0.5);
        parts.push({ kind: 'member', a: [x, by0, pz], b: [x, by1, pz], w: chordW, h: chordW, up: [1, 0, 0], ...chord, tone: 0.95 });
        const nz = Math.min(maxZ, z + bayEvery);
        if (nz > z) {
          const qz = snap(nz + 0.5);
          const a = idx % 2 === 0 ? [x, by0, pz] : [x, by1, pz];
          const b = idx % 2 === 0 ? [x, by1, qz] : [x, by0, qz];
          parts.push({ kind: 'brace', a, b, w: webW, h: chordW, up: [1, 0, 0], ...web });
        }
      }
    }
    for (let z = minZ; z <= maxZ; z += bayEvery) {
      const pz = snap(z + 0.5);
      parts.push({ kind: 'member', a: [xA, by1, pz], b: [xB, by1, pz], w: chordW, h: chordW, up: [0, 0, 1], ...chord, tone: 0.95 });
    }
  }
  return parts;
}

/** Tapered steel lattice pylon / windpump / water-tower / radar mast parts list. */
export function latticeTowerParts({
  cx, cz, y0, y1,
  baseHalf = 3,
  topHalf = 1,
  ringEvery = 4,
  legW = 0.5,
  ringW = 0.25,
  legMat = METAL,
  braceMat = RUST,
  ids = [METAL, RUST],
  group = 'tower',
}) {
  const parts = [];
  const leg = { id: ids, mat: legMat, group };
  const ring = { id: ids, mat: braceMat, group, tone: 0.95 };
  const halfAt = (y) => snap(baseHalf + (topHalf - baseHalf) * ((y - y0) / Math.max(1, y1 - y0)));

  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    parts.push({
      kind: 'member',
      a: [snap(cx + sx * baseHalf), snap(y0), snap(cz + sz * baseHalf)],
      b: [snap(cx + sx * topHalf), snap(y1), snap(cz + sz * topHalf)],
      w: legW, h: legW, up: [0, 0, 1], ...leg,
    });
  }
  for (let y = y0 + ringEvery; y <= y1; y += ringEvery) {
    const h = halfAt(y);
    const yy = snap(y + 0.5);
    const corners = [[cx - h, yy, cz - h], [cx + h, yy, cz - h], [cx + h, yy, cz + h], [cx - h, yy, cz + h]];
    for (let i = 0; i < 4; i++) {
      parts.push({ kind: 'member', a: corners[i].map(snap), b: corners[(i + 1) % 4].map(snap), w: ringW, h: ringW, ...ring });
    }
  }
  return parts;
}

/** Elevated catwalk platform (`0.25 m` plate) with perimeter steel handrails. */
export function catwalkParts({
  min, max,
  railSides = ['+z', '-z'],
  deckMat = METAL,
  railMat = RUST,
  ids = [METAL, RUST],
  group = 'catwalk',
}) {
  const parts = [];
  const deckTop = snap(min[1] + 0.25);
  parts.push({ kind: 'platform', min: min.map(snap), max: [snap(max[0]), deckTop, snap(max[2])], id: ids, mat: deckMat, group });
  const e = 0.125;
  for (const side of railSides) {
    let path;
    if (side === '-z') path = [[min[0] + e, deckTop, min[2] + e], [max[0] - e, deckTop, min[2] + e]];
    else if (side === '+z') path = [[min[0] + e, deckTop, max[2] - e], [max[0] - e, deckTop, max[2] - e]];
    else if (side === '-x') path = [[min[0] + e, deckTop, min[2] + e], [min[0] + e, deckTop, max[2] - e]];
    else if (side === '+x') path = [[max[0] - e, deckTop, min[2] + e], [max[0] - e, deckTop, max[2] - e]];
    if (path) {
      parts.push({
        kind: 'rail', path: path.map((p) => p.map(snap)), closed: false,
        rails: [0.5, 0.875], w: 0.25, postEvery: 1.5, postH: 0.875,
        id: ids, mat: railMat, group,
      });
    }
  }
  return parts;
}

/** Sagging catenary power/telegraph wire parts list. */
export function cableSpanParts({ a, b, r = 0.125, sag = 1.5, segments = 6, mat = METAL, ids = [METAL, RUST], group = 'cable' }) {
  return [{ kind: 'rope', a: a.map(snap), b: b.map(snap), r, sag, segments, id: ids, mat, group }];
}

/** Smooth cylindrical/conical/spherical/square body of revolution (silo, radome, spire, cooling tower, tank). */
export function revolveShellParts({
  cx, cz, y0, profile, thickness = 0.5, section = 'round', grain = 1, id, mat = null, group = 'revolve',
}) {
  return [{
    kind: 'revolve',
    axis: [snap(cx), snap(cz)],
    y0: snap(y0),
    profile: profile.map(([r, y]) => [snap(r), snap(y)]),
    thickness,
    grain,
    section,
    id,
    ...(mat ? { mat } : {}),
    group,
  }];
}

/**
 * Horizontal cylindrical pressure/fuel tank with optional proud welded steel
 * hoop bands. Emits ONE continuous inner body tube (`bodyR`) plus overlapping
 * proud hoop collar tubes (`bandR = bodyR + 0.125`) so `lattice.js` subtracts
 * every internal overlap face automatically (zero buried end-cap disks -> clean
 * Gate G1!). Ensure `bandR / cos(pi / sides) < halfBox` so vertices stay
 * strictly clear of a solid floor plane underneath.
 */
export function horizontalTankParts({
  axis = 'x',
  start,
  end,
  cx,
  cy,
  cz,
  r = 1.25,
  bandR = r + 0.125,
  sides = 12,
  bandOffsets = [],
  bandWidth = 0.5,
  bodyMat = PALE,
  bandMat = METAL,
  ids = [PALE, METAL],
  group = 'tank',
  transform = (p) => p,
}) {
  const pt = (along) => transform(axis === 'x' ? [snap(along), snap(cy), snap(cz)] : [snap(cx), snap(cy), snap(along)]);
  const parts = [{
    kind: 'tube',
    a: pt(start),
    b: pt(end),
    r: snap(r),
    sides,
    id: ids,
    mat: bodyMat,
    tone: 1,
    group,
  }];
  for (const off of bandOffsets) {
    const s0 = start + off, s1 = s0 + bandWidth;
    if (s0 > start && s1 < end) {
      parts.push({
        kind: 'tube',
        a: pt(s0),
        b: pt(s1),
        r: snap(bandR),
        sides,
        id: ids,
        mat: bandMat,
        tone: 0.88,
        group,
      });
    }
  }
  return parts;
}

/** 3-beam steel Czech anti-tank hedgehog parts list centred at (cx, y, cz). */
export function hedgehogParts({
  cx, y, cz, r = 0.875, w = 0.25, ids = [METAL, RUST], mat = RUST, group = 'hedgehog',
}) {
  const c = [snap(cx), snap(y), snap(cz)];
  const d = snap(r);
  const dirs = [[d, d, d], [-d, d, d], [d, d, -d]];
  return dirs.map(([dx, dy, dz]) => ({
    kind: 'brace',
    a: [snap(c[0] - dx), snap(c[1] - dy), snap(c[2] - dz)],
    b: [snap(c[0] + dx), snap(c[1] + dy), snap(c[2] + dz)],
    w, h: w,
    id: ids, mat, group,
  }));
}

/** Write one or more `lattice-parts.js` lists into the shape pass. */
export const applyLatticeParts = (pass, parts) => writeParts(pass, parts);

// Re-export pass brushes & core primitives so site shape modules only need one import.
export {
  brokenTop, coping, courses, debrisPile, embrasure, flight, ladderProfile, member, brace,
  railFence, recessWindow, relief, reveal, roofPitch, round, slopeShape, viga,
  createShape, fullShape, isGlassMaterial, rotateShapeY, rubbleShape, shapeFromBoxes,
  shapeHasMaterial, uniformMaterial, archTrussParts, normalizeParts, twinCells, writeParts,
};
