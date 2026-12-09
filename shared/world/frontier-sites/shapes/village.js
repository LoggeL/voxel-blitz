// Shaped cells of St. Aldric (flag B): docs/voxel-shapes.md, "Authoring".
// The square's six houses and the church get tiled roofs in 0.25 courses with
// barge boards and rafter tails, windows recessed behind stone sills and
// lintels, louvred shutters, dressed corner stones and door surrounds, a
// patch of bare masonry here and there; the church adds its tracery, belfry
// surrounds and the spire; the square its well and capped field walls.
// The sixteen closed houses on the hill get the same tiled roof courses
// (HILL_ROOFS, owner decision 3 of _meta/bldg-study/plan.md: site cap 5,500);
// their walls stay full blocks.
//
// The spire is a parts list (shared/world/lattice-parts.js, kind 'revolve'):
// the largest square pyramid that fits inside its stacked tile rings, written
// as the twin through writeParts. The mesh pieces (public/js/engine/mesh-pieces/
// sites/frontier-village.js) read the same list (spireParts) and draw the
// smooth flanks from the twin's cells, so picture and collision agree (plan D2).
//
// A bullet meets the painted material: dressed sandstone (75) stops more than
// plaster (60) and a little less than the cobble (85) of corners and copings it
// faces, shutters (120) more than plaster; timber frames and rafter ends are
// weaker than roof tiles but stronger than glass. Cell hit points are unchanged.

import {
  BARRICADE, COBBLE_WALL, DUST_SANDSTONE, GLASS, METAL, PALE, PLANK, SOOT_BRICK, TERRACOTTA_ROOF, TIMBER,
  WHITE_PLASTER,
} from '../../blocks.js';
import { createShape, isGlassMaterial, shapeHasMaterial } from '../../voxel-shapes.js';
import { flight, member, roofPitch, slopeShape } from '../../shape-brushes.js';
import { lineCells } from '../props.js';
import { writeParts } from '../../lattice-parts.js';

export const ENABLED = true;
/** Where this site writes: an inclusive voxel box. */
export const BOX = Object.freeze({ x0: 191, y0: 1, z0: 464, x1: 334, y1: 79, z1: 603 });
/**
 * The hill houses' stair roofs become tiled courses (2,300 cells; off: they stay 1 m stairs). Their gables' lean-to
 * strips stay blocks: with them the site would need 5,745 cells, over the 5,500 site cap of owner decision 3.
 */
export const HILL_ROOFS = true;
/** Where the spire's tile rings stand (a search box: the rings themselves give axis, base and tip). */
export const SPIRE_SEARCH = Object.freeze({ x0: 254, x1: 270, z0: 538, z1: 555, y0: 52, y1: 90 });
/** The covered well on the square (frontier-sites/village.js WELL): the mesh pieces look for its kerb here. */
export const WELL_AT = Object.freeze({ x: 278.5, z: 523.5 });

const Q = 4;
const TRIM = DUST_SANDSTONE; // warm dressed stone: sills, lintels, quoins, casings, copings
const SHUTTER = BARRICADE;   // olive louvred boards
const FRAME = TIMBER;
const ROOFING = Object.freeze({ materials: TERRACOTTA_ROOF, eave: 2, ridge: SOOT_BRICK, rafters: TIMBER, verge: TIMBER });
/**
 * The gable overhang rows: the same courses without rafter tails and barge board (both hang under the board, one per
 * metre course, and drew a 1 m staircase of dark timber down every gable), and a board one quarter thick: a cell's
 * board cannot reach into the air cell under it, so a half-metre board steps up a quarter at every course, a quarter
 * board runs as one even staircase under the verge.
 */
const VERGE = Object.freeze({ materials: TERRACOTTA_ROOF, eave: 1, ridge: SOOT_BRICK });
const WALLS = new Set([WHITE_PLASTER, COBBLE_WALL]);

/** Position hash in 0..1 (no rng: the same map shapes the same way). */
function noise(x, y, z, salt = 0) {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(z, 0x9e3779b1) ^ Math.imul(salt + 1, 0x2545f491);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Collects quarter edits per cell and writes each cell once, so that several
 * features (shutter, sill, quoin) can share one.
 */
function createPainter(pass) {
  const edits = new Map();
  /** The editable sub-voxels of a solid, unglazed cell, or null. */
  function at(x, y, z) {
    const key = x + ',' + y + ',' + z;
    let edit = edits.get(key);
    if (edit) return edit;
    if (!pass.solid(x, y, z)) return null;
    const id = pass.get(x, y, z);
    if (isGlassMaterial(id)) return null;
    edit = { x, y, z, id, cells: new Uint8Array(Q ** 3).fill(id) };
    edits.set(key, edit);
    return edit;
  }
  /** Set the quarters of one cell for which materialAt(ix, iy, iz, current) answers a number. */
  function sculpt(x, y, z, materialAt) {
    const edit = at(x, y, z);
    if (!edit) return;
    for (let iz = 0; iz < Q; iz++) {
      for (let iy = 0; iy < Q; iy++) {
        for (let ix = 0; ix < Q; ix++) {
          const i = ix + Q * (iy + Q * iz);
          const next = materialAt(ix, iy, iz, edit.cells[i]);
          if (next !== undefined) edit.cells[i] = next;
        }
      }
    }
  }
  function commit() {
    for (const { x, y, z, id, cells } of edits.values()) {
      const shape = createShape(Q, cells);
      // The cell keeps its block id: a face that was painted over completely stays as it was.
      if (shape && shapeHasMaterial(shape, id)) pass.put(x, y, z, shape);
    }
    edits.clear();
  }
  return { at, sculpt, commit };
}

/**
 * One wall face in quarter metres: u runs along the wall from cell `start`,
 * v up from the floor of voxel row `base`, d inward from the face.
 */
function wallFace(pass, paint, { side, line, start, length, base }) {
  const alongX = side[1] === 'z';
  const cell = (c, row) => (alongX ? [start + c, base + row, line] : [line, base + row, start + c]);
  /** Quarter coordinates of a cell in face terms: [u along, d inward]. */
  const local = (ix, iz) => {
    const along = alongX ? ix : iz, across = alongX ? iz : ix;
    return [along, side[0] === '-' ? across : Q - 1 - across];
  };
  return {
    side, line, start, length, base, cell,
    get: (c, row) => pass.get(...cell(c, row)),
    solid: (c, row) => pass.solid(...cell(c, row)),
    /** Paint (material 0 carves) the quarters [u0, u1) x [v0, v1), `d0..d1` deep, onto wall cells. */
    box(u0, u1, v0, v1, material, d0 = 0, d1 = 1, only = WALLS) {
      for (let row = Math.floor(v0 / Q); row <= Math.floor((v1 - 1) / Q); row++) {
        for (let c = Math.max(0, Math.floor(u0 / Q)); c <= Math.min(length - 1, Math.floor((u1 - 1) / Q)); c++) {
          const [x, y, z] = cell(c, row);
          if (!pass.solid(x, y, z) || !only.has(pass.get(x, y, z))) continue;
          paint.sculpt(x, y, z, (ix, iy, iz) => {
            const [along, d] = local(ix, iz);
            const u = c * Q + along, v = row * Q + iy;
            return u >= u0 && u < u1 && v >= v0 && v < v1 && d >= d0 && d < d1 ? material : undefined;
          });
        }
      }
    },
    /** Write one glass cell from materialAt(u, v, d) in face terms. */
    pane(c, row, materialAt) {
      const [x, y, z] = cell(c, row);
      const glass = pass.get(x, y, z);
      if (!isGlassMaterial(glass)) return;
      const cells = new Uint8Array(Q ** 3);
      for (let iz = 0; iz < Q; iz++) {
        for (let iy = 0; iy < Q; iy++) {
          for (let ix = 0; ix < Q; ix++) {
            const [along, d] = local(ix, iz);
            cells[ix + Q * (iy + Q * iz)] = materialAt(c * Q + along, row * Q + iy, d, glass);
          }
        }
      }
      const shape = createShape(Q, cells);
      if (shape && shapeHasMaterial(shape, glass)) pass.put(x, y, z, shape);
    },
  };
}

/** Vertical runs of cells `is(c, row)` accepts, per column: [c, firstRow, lastRow]. */
function runs(length, rows, is) {
  const out = [];
  for (let c = 0; c < length; c++) {
    for (let row = 0; row < rows; row++) {
      if (!is(c, row)) continue;
      let last = row;
      while (last + 1 < rows && is(c, last + 1)) last++;
      out.push([c, row, last]);
      row = last;
    }
  }
  return out;
}

/**
 * A casement: a timber frame and pane 0.25 behind the face (the wall around it
 * reads as the reveal), a stone sill flush with the wall and a transom where
 * the two cells meet.
 */
function casement(face, c, r0, r1) {
  const top = (r1 - r0 + 1) * Q - 1;
  for (let row = r0; row <= r1; row++) {
    face.pane(c, row, (u, v, d, glass) => {
      const q = u - c * Q, h = v - r0 * Q;
      if (h === 0) return d < 2 ? TRIM : FRAME;
      if (d !== 1) return 0;
      return q === 0 || q === Q - 1 || h === top || h === Q ? FRAME : glass;
    });
  }
}

/** The stone lintel over a casement and, where asked, a pair of louvred shutters beside it. */
function surround(face, c, r0, r1, shutters) {
  const u = c * Q;
  face.box(u, u + Q, (r1 + 1) * Q, (r1 + 1) * Q + 1, TRIM);
  if (!shutters) return;
  for (const from of [u - 2, u + Q]) face.box(from, from + 2, r0 * Q, (r1 + 1) * Q, SHUTTER);
}

/** A door surround: stone jambs and lintel flush with the wall around the opening. */
function doorCase(face, c0, c1, height) {
  const left = c0 * Q, right = (c1 + 1) * Q, top = height * Q;
  face.box(left - 2, left, 0, top, TRIM);
  face.box(right, right + 2, 0, top, TRIM);
  face.box(left - 2, right + 2, top, top + 2, TRIM);
}

/** The faces of a house footprint between its floor and its eave. */
function houseFaces(pass, paint, b) {
  const w = b.maxX - b.minX + 1, d = b.maxZ - b.minZ + 1, base = b.floorY + 1;
  return [
    { side: '-z', line: b.minZ, start: b.minX, length: w, base },
    { side: '+z', line: b.maxZ, start: b.minX, length: w, base },
    { side: '-x', line: b.minX, start: b.minZ, length: d, base },
    { side: '+x', line: b.maxX, start: b.minZ, length: d, base },
  ].map((spec) => wallFace(pass, paint, spec));
}

/** Casements, surrounds, door cases, corner stones and a few patches of bare masonry. */
function dressHouse(pass, paint, b, square) {
  const rows = b.eave - b.floorY;
  for (const face of houseFaces(pass, paint, b)) {
    const { length, side } = face;
    // Faces that look at the flag carry their shutters on both floors.
    const outward = (side[1] === 'x' ? square.x - face.line : square.z - face.line) * (side[0] === '-' ? -1 : 1) > 0;
    for (const [c, r0, r1] of runs(length, rows, (col, row) => face.get(col, row) === GLASS)) {
      casement(face, c, r0, r1);
      surround(face, c, r0, r1, outward);
    }
    const open = (c) => c > 0 && c < length - 1 && !face.solid(c, 0) && !face.solid(c, 1) && !face.solid(c, 2);
    for (let c = 1; c < length - 1; c++) {
      if (!open(c)) continue;
      let last = c;
      while (open(last + 1)) last++;
      doorCase(face, c, last, 3);
      c = last;
    }
    // Dressed corner stones from the plinth up under the roof (also the first gable course).
    face.box(0, Q, Q, (rows + 1) * Q, TRIM);
    face.box(length * Q - Q, length * Q, Q, (rows + 1) * Q, TRIM);
    // Plaster that has come off in one place: the field stone shows.
    const [x, y, z] = face.cell(0, 0);
    const c = 1 + Math.floor(noise(x, y, z, side.charCodeAt(0) + side.charCodeAt(1)) * (length - 4));
    if (noise(x, y, z, 5 + side.charCodeAt(1)) < 0.7) bareStone(face, c * Q + 1, Q);
  }
}

/** A ragged patch of bare masonry above the plinth, quarters from (u, v). */
function bareStone(face, u, v) {
  face.box(u, u + 6, v, v + 1, COBBLE_WALL);
  face.box(u + 1, u + 5, v + 1, v + 2, COBBLE_WALL);
  face.box(u + 1, u + 3, v + 2, v + 3, COBBLE_WALL);
}

/** A loft hatch in one gable triangle (the first face that has one). */
function gableHatches(pass, paint, b) {
  for (const face of houseFaces(pass, paint, b)) {
    const rows = b.eave - b.floorY, middle = Math.floor(face.length * Q / 2);
    const c = Math.floor(middle / Q);
    if (face.get(c, rows + 2) !== WHITE_PLASTER || face.get(c, rows + 3) !== WHITE_PLASTER) continue;
    const v = (rows + 1) * Q;
    face.box(middle - 2, middle + 2, v + 2, v + 7, FRAME);
    face.box(middle - 3, middle + 3, v + 1, v + 2, TRIM);
    face.box(middle - 3, middle + 3, v + 7, v + 8, TRIM);
    return;
  }
}

/** Whether a roof's courses climb along x (its eaves are the two x faces). */
function climbsAlongX(pass, b) {
  const middle = Math.floor((b.minZ + b.maxZ) / 2);
  return pass.get(b.minX - 1, b.eave + 1, middle) === TERRACOTTA_ROOF && pass.get(b.minX, b.eave + 2, middle) === TERRACOTTA_ROOF;
}

/**
 * roofPitch over a building's roof box: the gable overhang rows as plain verges, the rest with the full trim. Then the
 * gable fill: the tile courses that sit on a gable wall show their stepped flank on the gable face under the verge
 * board, a 1 m staircase of tile between the plaster and the board. That flank's outer quarter becomes plaster up to
 * the board's underside (the top quarter stays tile, hidden behind the board), so the gable reads as one plaster
 * triangle under a straight verge. Materials only: no sub-voxel is added or removed.
 */
function pitchRoof(pass, b, alongX) {
  const [x0, y0, z0, x1, y1, z1] = [b.minX - 1, b.eave + 1, b.minZ - 1, b.maxX + 1, b.ridge + 1, b.maxZ + 1];
  const written = new Map();
  const record = {
    get: pass.get, solid: pass.solid,
    put(x, y, z, shape) {
      const ok = pass.put(x, y, z, shape);
      if (ok) written.set(`${x},${y},${z}`, shape);
      return ok;
    },
  };
  const verges = alongX ? [[x0, y0, z0, x1, y1, z0], [x0, y0, z1, x1, y1, z1]] : [[x0, y0, z0, x0, y1, z1], [x1, y0, z0, x1, y1, z1]];
  for (const row of verges) roofPitch(pass, row, VERGE);
  roofPitch(record, alongX ? [x0, y0, z0 + 1, x1, y1, z1 - 1] : [x0 + 1, y0, z0, x1 - 1, y1, z1], ROOFING);
  // The gable walls: [line, outward step] along the axis the courses do not climb.
  const gables = alongX ? [[b.minZ, -1], [b.maxZ, 1]] : [[b.minX, -1], [b.maxX, 1]];
  for (const [line, out] of gables) {
    for (const [key, shape] of written) {
      const [x, y, z] = key.split(',').map(Number);
      if (shape.res !== Q || (alongX ? z : x) !== line || !WALLS.has(pass.get(x, y - 1, z))) continue;
      const face = out < 0 ? 0 : Q - 1, cells = shape.cells.slice();
      const at = (u, iy) => (alongX ? u + Q * (iy + Q * face) : face + Q * (iy + Q * u));
      for (let u = 0; u < Q; u++) {
        let top = Q - 1;
        while (top >= 0 && !cells[at(u, top)]) top--;
        for (let iy = 0; iy < top; iy++) if (cells[at(u, iy)] === TERRACOTTA_ROOF) cells[at(u, iy)] = WHITE_PLASTER;
      }
      const filled = createShape(Q, cells);
      if (filled && filled.code !== shape.code && shapeHasMaterial(filled, TERRACOTTA_ROOF)) pass.put(x, y, z, filled);
    }
  }
}

/**
 * The tiled roof of a building: courses, the lean-to strip under each gable
 * (unless `strips` is false: it stays a row of blocks, cell budget), and the
 * two plaster stubs at the ridge ends as tiled ridge and chimney.
 */
function houseRoof(pass, b, chimney, strips = true) {
  const alongX = climbsAlongX(pass, b);
  // The gable ends' lean-to strip: a slab one course high, rising to the wall.
  const y = b.eave + 1;
  const lean = !strips ? [] : alongX
    ? [[b.minZ - 1, '+z'], [b.maxZ + 1, '-z']].map(([line, rise]) => ({ rise, cells: span(b.minX + 1, b.maxX - 1).map((x) => [x, y, line]) }))
    : [[b.minX - 1, '+x'], [b.maxX + 1, '-x']].map(([line, rise]) => ({ rise, cells: span(b.minZ + 1, b.maxZ - 1).map((z) => [line, y, z]) }));
  for (const { rise, cells } of lean) {
    for (const [x, cy, z] of cells) {
      if (pass.get(x, cy, z) !== TERRACOTTA_ROOF || pass.solid(x, cy + 1, z)) continue;
      pass.put(x, cy, z, leanTo(rise));
    }
  }
  pitchRoof(pass, b, alongX);
  ridgeEnds(pass, b, alongX, chimney);
}

/** The gable walls' last course pokes up through the ridge as white blocks: tile them, one with a chimney. */
function ridgeEnds(pass, b, alongX, chimney) {
  const across = alongX ? 0 : 2;
  const ends = alongX ? [b.minZ, b.maxZ] : [b.minX, b.maxX];
  for (let level = b.eave + 3; level <= b.ridge + 1; level++) {
    for (const line of ends) {
      for (let a = (alongX ? b.minX : b.minZ); a <= (alongX ? b.maxX : b.maxZ); a++) {
        const p = alongX ? [a, level, line] : [line, level, a];
        if (pass.get(...p) !== WHITE_PLASTER || pass.solid(p[0], level + 1, p[2])) continue;
        const step = (s) => { const n = [...p]; n[across] += s; return pass.solid(...n); };
        // The partner of a two-wide ridge lies at the same height beside it.
        const rise = step(1) && step(-1) ? 0 : step(1) ? 1 : step(-1) ? -1 : 0;
        const stack = chimney && line === ends[1] && rise > 0;
        pass.put(...p, ridgeStub(across, rise, stack));
      }
    }
  }
}

const span = (a, b) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);

/** A roof strip of four treads rising to the wall, 0.5 thick. */
function leanTo(rise) {
  const full = slopeShape(TERRACOTTA_ROOF, rise);
  const cells = full.cells.slice();
  const climbIndex = (ix, iz) => {
    const i = rise[1] === 'x' ? ix : iz;
    return rise[0] === '+' ? i : Q - 1 - i;
  };
  for (let iz = 0; iz < Q; iz++) {
    for (let ix = 0; ix < Q; ix++) {
      const h = climbIndex(ix, iz) + 1;
      for (let iy = 0; iy < h - 2; iy++) cells[ix + Q * (iy + Q * iz)] = 0;
    }
  }
  return createShape(Q, cells);
}

/** A gable stub: plaster under a tiled top that continues the roof, or with a stone chimney on it. */
function ridgeStub(across, rise, chimney) {
  const cells = new Uint8Array(Q ** 3);
  for (let iz = 0; iz < Q; iz++) {
    for (let ix = 0; ix < Q; ix++) {
      const i = across === 0 ? ix : iz, other = across === 0 ? iz : ix;
      const h = rise > 0 ? i + 1 : rise < 0 ? Q - i : 1 + Math.min(i, Q - 1 - i) * 2;
      const shaft = chimney && i < 2 && other >= 1 && other <= 2;
      for (let iy = 0; iy < Q; iy++) {
        let material = iy >= h ? 0 : iy >= h - 2 ? TERRACOTTA_ROOF : WHITE_PLASTER;
        if (shaft) material = iy === Q - 1 ? SOOT_BRICK : TRIM;
        cells[ix + Q * (iy + Q * iz)] = material;
      }
      // Keep the plaster the block id needs at the very bottom of the shaft.
      if (shaft && other === 1) cells[ix + Q * (0 + Q * iz)] = WHITE_PLASTER;
    }
  }
  return createShape(Q, cells);
}

// ------------------------------------------------------------------ church

/** A tall arched church window: leaded pane between stone jambs. */
function lancetWindow(face, c, r0, r1) {
  const rows = r1 - r0 + 1;
  for (let row = r0; row <= r1; row++) {
    face.pane(c, row, (u, v, d, glass) => {
      const q = u - c * Q, h = v - r0 * Q, top = rows * Q - 1;
      // A stepped pointed head over the last half metre.
      const head = h > top - 1 || (h > top - 3 && (q < 1 || q > 2));
      if (h === 0) return d < 2 ? TRIM : FRAME;
      if (d < 2 && (q === 0 || q === Q - 1 || head)) return TRIM;
      if (d !== 1) return 0;
      return h % Q === 0 ? FRAME : glass;
    });
  }
}

/** The east end's rose: stone ring and tracery around a recessed round pane. */
function roseWindow(face, c0, c1, r0, r1) {
  const mu = (c0 + c1 + 1) * Q / 2, mv = (r0 + r1 + 1) * Q / 2, radius = (c1 - c0 + 1) * Q / 2 - 0.4;
  for (let c = c0; c <= c1; c++) {
    for (let row = r0; row <= r1; row++) {
      face.pane(c, row, (u, v, d, glass) => {
        const du = u + 0.5 - mu, dv = v + 0.5 - mv, r = Math.hypot(du, dv);
        // Outside the circle the wall closes in stone; the sliver of glass behind
        // it lets a corner cell be shaped at all (a shape holds its block id).
        if (r > radius) return d < 2 ? TRIM : d === 2 ? glass : 0;
        const tracery = Math.abs(du) < 0.6 || Math.abs(dv) < 0.6 || Math.abs(r - radius * 0.5) < 0.55 || r > radius - 1;
        if (tracery && d < 2) return TRIM;
        return d === 1 ? glass : 0;
      });
    }
  }
}

/**
 * The spire as a parts list: one square `revolve` part, a straight pyramid
 * carved out of the stacked tile rings in `box` (both the twin and the picture
 * read it). `idAt(x, y, z)` is the block id of a cell; ids stay the same when
 * cells are shaped, so the shaped world gives the same list as the pass.
 *
 * The rings are one metre thick and step in by a metre every few layers, so a
 * flank that stays inside every ring would cut some ring cells away entirely
 * (the hollow shows through as a dark slit). The flank is therefore the
 * smallest pyramid that still leaves every ring cell matter in its top quarter
 * layer, with the taper (searched in 1/256 steps) that pokes least past the
 * rings' outer faces: about one eighth of a metre at each ring's foot. Axis:
 * the middle of the lowest ring. Empty when no spire is found.
 */
export function spireParts(idAt, box = SPIRE_SEARCH) {
  const levels = [];
  for (let y = box.y0; y <= box.y1; y++) {
    const cells = [];
    for (let z = box.z0; z <= box.z1; z++) {
      for (let x = box.x0; x <= box.x1; x++) if (idAt(x, y, z) === TERRACOTTA_ROOF) cells.push([x, z]);
    }
    if (cells.length) levels.push({ y, cells });
    else if (levels.length) break;
  }
  // A spire is a tall stack (the church roof's own tiles lie outside the box).
  if (levels.length < 6) return [];
  const y0 = levels[0].y, q = 1 / Q, half = q / 2;
  const xs = levels[0].cells.map((c) => c[0]), zs = levels[0].cells.map((c) => c[1]);
  const axis = [(Math.min(...xs) + Math.max(...xs) + 1) / 2, (Math.min(...zs) + Math.max(...zs) + 1) / 2];
  /** Chebyshev distance from the axis of a cell's nearest sub-voxel centre. */
  const nearest = (x, z) => Math.max(...[[x, axis[0]], [z, axis[1]]].map(([c, a]) => Math.max(0, Math.abs(Math.min(Math.max(a, c + half), c + 1 - half) - a))));
  const rings = levels.map(({ y, cells }) => {
    const x0 = Math.min(...cells.map((c) => c[0])), x1 = Math.max(...cells.map((c) => c[0])) + 1;
    const z0 = Math.min(...cells.map((c) => c[1])), z1 = Math.max(...cells.map((c) => c[1])) + 1;
    return {
      y, outer: Math.min(x1 - axis[0], axis[0] - x0, z1 - axis[1], axis[1] - z0),
      need: Math.max(...cells.map(([x, z]) => nearest(x, z))),
    };
  });
  let best = null;
  for (let k = 38; k <= 90; k++) {
    const slope = k / 256;
    // Every cell keeps matter: at its top quarter layer's middle the flank reaches its nearest sub-voxel centre.
    const r0 = Math.ceil(Math.max(...rings.map((l) => l.need + slope * (l.y + 1 - half - y0))) * 8) / 8;
    const over = Math.max(...rings.filter((l) => l.outer > 0).map((l) => r0 - slope * (l.y - y0) - l.outer));
    if (!best || over < best.over - 1e-9) best = { r0, slope, over };
  }
  const height = Math.round((best.r0 / best.slope) * 8) / 8;
  return [{
    kind: 'revolve', section: 'square', axis, y0, profile: [[best.r0, 0], [0, height]], id: TERRACOTTA_ROOF, group: 'spire',
  }];
}

function church(pass, paint, b, square) {
  const faces = houseFaces(pass, paint, { ...b, floorY: b.floorY });
  const rows = b.eave - b.floorY;
  const [north, south, , east] = faces;
  for (const face of [north, south]) {
    for (const [c, r0, r1] of runs(face.length, rows, (col, row) => face.get(col, row) === GLASS)) {
      lancetWindow(face, c, r0, r1);
      const u = c * Q;
      face.box(u - 1, u, r0 * Q, (r1 + 1) * Q, TRIM);
      face.box(u + Q, u + Q + 1, r0 * Q, (r1 + 1) * Q, TRIM);
      face.box(u - 1, u + Q + 1, (r1 + 1) * Q, (r1 + 1) * Q + 2, TRIM);
    }
  }
  const glazed = runs(east.length, rows + 1, (c, row) => east.get(c, row) === GLASS);
  if (glazed.length) {
    roseWindow(east, glazed[0][0], glazed.at(-1)[0], glazed[0][1], glazed[0][2]);
  }
  // The north door onto the square and a stone cross above it.
  const open = (c) => !north.solid(c, 0) && !north.solid(c, 1) && !north.solid(c, 2);
  const door = span(1, north.length - 2).filter(open);
  if (door.length) {
    doorCase(north, door[0], door.at(-1), 4);
    const middle = Math.floor((door[0] + door.at(-1) + 1) * Q / 2);
    const v = (rows - 3) * Q;
    north.box(middle - 1, middle + 1, v + 1, v + 11, TRIM);
    north.box(middle - 4, middle + 4, v + 6, v + 8, TRIM);
  }
  // Buttresses end in a weathered slope against the wall.
  for (const [line, rise] of [[b.minZ - 1, '+z'], [b.maxZ + 1, '-z']]) {
    for (let x = b.minX; x <= b.maxX; x++) {
      for (let y = b.floorY + 2; y <= b.eave; y++) {
        if (pass.get(x, y, line) === COBBLE_WALL && !pass.solid(x, y + 1, line) && pass.solid(x, y - 1, line)) {
          pass.put(x, y, line, slopeShape(COBBLE_WALL, rise));
        }
      }
    }
  }
  pitchRoof(pass, b, climbsAlongX(pass, b));
  // Ridge-end stub on the east gable.
  for (let z = b.minZ; z <= b.maxZ; z++) {
    const y = b.ridge;
    if (pass.get(b.maxX, y, z) === WHITE_PLASTER && !pass.solid(b.maxX, y + 1, z)) pass.put(b.maxX, y, z, ridgeStub(2, 0, false));
  }
}

/** The bell tower: light quoins, lancet and louvre surrounds and a cornice (the spire is its parts list, mast and cross ironwork). */
function tower(pass, paint, b) {
  const x0 = b.minX - 8, x1 = b.minX - 1, z0 = b.minZ + 2, z1 = z0 + 8;
  // The belfry row is the cornice, the first layer that juts out past the shaft.
  let belfry = b.floorY + 12;
  while (belfry < BOX.y1 && !pass.solid(x0 - 1, belfry, z0 - 1)) belfry++;
  const base = b.floorY + 1, rows = belfry - base;
  const face = (side, line, start, length) => wallFace(pass, paint, { side, line, start, length, base });
  const faces = [face('-z', z0, x0, x1 - x0 + 1), face('+x', x1, z0, z1 - z0 + 1), face('-x', x0, z0, z1 - z0 + 1)];
  const [north, east, west] = faces;
  // Quoins on the three faces the square and the river see.
  for (const f of faces) {
    f.box(0, Q, 4 * Q, rows * Q, TRIM);
    f.box(f.length * Q - Q, f.length * Q, 4 * Q, rows * Q, TRIM);
  }
  for (const f of [north, east, west]) {
    // Openings: a stone sill, jambs and a stepped lintel around lancets and louvres.
    for (const [c, r0, r1] of runs(f.length, rows, (col, row) => col > 0 && col < f.length - 1 && !f.solid(col, row) && row > 5)) {
      const left = c === 0 || f.solid(c - 1, r0), right = f.solid(c + 1, r0);
      const u = c * Q;
      if (left) f.box(u - 1, u, r0 * Q, (r1 + 1) * Q, TRIM);
      if (right) f.box(u + Q, u + Q + 1, r0 * Q, (r1 + 1) * Q, TRIM);
      f.box(left ? u - 1 : u, right ? u + Q + 1 : u + Q, (r1 + 1) * Q, (r1 + 1) * Q + 1, TRIM);
      f.box(left ? u - 1 : u, right ? u + Q + 1 : u + Q, r0 * Q - 1, r0 * Q, TRIM);
    }
    // Louvre boards: grooves in the face only, so the perch keeps its cover.
    for (let row = rows - 5; row < rows; row++) {
      for (let c = 0; c < f.length; c++) {
        if (f.get(c, row) !== TIMBER) continue;
        for (const v of [1, 3]) f.box(c * Q, c * Q + Q, row * Q + v, row * Q + v + 1, 0, 0, 1, new Set([TIMBER]));
      }
    }
  }
  // The cornice over the belfry: an undercut with a stone band on top.
  const ring = [x0 - 1, z0 - 1, x1 + 1, z1 + 1];
  const cornice = [
    wallFace(pass, paint, { side: '-z', line: ring[1], start: ring[0], length: ring[2] - ring[0] + 1, base: belfry }),
    wallFace(pass, paint, { side: '+z', line: ring[3], start: ring[0], length: ring[2] - ring[0] + 1, base: belfry }),
    wallFace(pass, paint, { side: '-x', line: ring[0], start: ring[1], length: ring[3] - ring[1] + 1, base: belfry }),
    wallFace(pass, paint, { side: '+x', line: ring[2], start: ring[1], length: ring[3] - ring[1] + 1, base: belfry }),
  ];
  for (const f of cornice) {
    f.box(0, f.length * Q, 0, 1, 0);
    f.box(0, f.length * Q, 3, 4, TRIM);
  }
  return { x0, x1, z0, z1, belfry };
}

/** The radar mast and dish on the cornice and the iron cross: slim steel, same cells and ids. */
function ironwork(pass, paint, { x1, z0, belfry }, church0) {
  const mx = x1 + 1, mz = z0 - 1;
  member(pass, [mx, belfry + 1, mz, mx, belfry + 10, mz], { materials: METAL, thickness: 1 });
  for (let y = belfry + 6; y <= belfry + 8; y++) {
    for (let z = mz - 1; z <= mz + 1; z++) {
      if (pass.get(mx + 1, y, z) !== PALE) continue;
      const dy = y - (belfry + 7), dz = z - mz;
      // A shallow bowl: a plate near the mast, its rim a quarter forward.
      paint.sculpt(mx + 1, y, z, (ix, iy, iz) => {
        const v = dy * Q + iy - 1.5, w = dz * Q + iz - 1.5, r = Math.hypot(v, w);
        if (r > 6.2) return 0;
        return ix === (r > 3.5 ? 1 : 0) ? undefined : 0;
      });
    }
  }
  // The hub in the middle of the bowl: its back plate and the feed horn in front.
  if (pass.get(mx + 1, belfry + 7, mz) === METAL) {
    paint.sculpt(mx + 1, belfry + 7, mz, (ix, iy, iz) => {
      if (ix === 0) return undefined;
      if (ix < 3) return iy === 1 && iz === 1 ? undefined : 0;
      return iy >= 1 && iy <= 2 && iz >= 1 && iz <= 2 ? undefined : 0;
    });
  }
  member(pass, [church0.x0, church0.belfry + 15, church0.cz, church0.x1, church0.belfry + 18, church0.cz], { materials: METAL, thickness: 1 });
}

// ------------------------------------------------------------------ square

/** The covered well: a round stone kerb with capstones, two slim posts and a small tiled roof. */
function well(pass, paint, kit, at) {
  const wx = Math.floor(at.x), wz = Math.floor(at.z), g = kit.top(at.x, at.z);
  for (let x = wx - 1; x <= wx + 1; x++) {
    for (let z = wz - 1; z <= wz + 1; z++) {
      if (pass.get(x, g + 1, z) !== COBBLE_WALL) continue;
      paint.sculpt(x, g + 1, z, (ix, iy, iz) => {
        const r = Math.hypot(x + (ix + 0.5) / Q - at.x, z + (iz + 0.5) / Q - at.z);
        if (r > 1.45) return 0;
        // The shaft: open to a quarter above the ground.
        if (r < 0.85) return iy === 0 ? undefined : 0;
        if (iy < Q - 1) return undefined;
        if (r > 1.3) return 0;
        // Eight capstones with a dark joint between them, not one grey disc.
        const turn = Math.atan2(z + (iz + 0.5) / Q - at.z, x + (ix + 0.5) / Q - at.x) / (Math.PI / 4);
        return Math.abs(turn - Math.round(turn)) < 0.16 ? undefined : TRIM;
      });
    }
  }
  // Pitched across z: the profile over the 12 quarters of the three rows.
  const profile = [1, 1, 2, 2, 3, 4, 4, 3, 2, 2, 1, 1];
  const posts = [[wx - 1, wz - 1, 2, 2], [wx + 1, wz + 1, 0, 0]];
  for (const [px, pz, ox, oz] of posts) {
    for (let y = g + 2; y <= g + 3; y++) {
      paint.sculpt(px, y, pz, (ix, iy, iz) => (ix >= ox && ix < ox + 2 && iz >= oz && iz < oz + 2 ? undefined : 0));
    }
  }
  for (let x = wx - 1; x <= wx + 1; x++) {
    for (let z = wz - 1; z <= wz + 1; z++) {
      if (pass.get(x, g + 4, z) !== TERRACOTTA_ROOF) continue;
      paint.sculpt(x, g + 4, z, (ix, iy, iz) => {
        const q = (z - wz + 1) * Q + iz, u = (x - wx + 1) * Q + ix;
        const h = profile[q];
        if (iy >= h) return 0;
        // Timber gable ends under the tiles.
        if ((u === 0 || u === 11) && iy < h - 1) return TIMBER;
        // The gable faces sit a quarter in from the tiles.
        if ((u === 0 || u === 11) && iy !== h - 1) return 0;
        return h === Q && iy === Q - 1 ? SOOT_BRICK : undefined;
      });
    }
  }
}

/** Field walls: capstones with ragged edges on every wall run (cover keeps its middle height). */
function cappedWalls(pass, paint, kit) {
  const inside = ([x, z]) => x >= BOX.x0 && x <= BOX.x1 && z >= BOX.z0 && z <= BOX.z1;
  for (const f of kit.features) {
    if (f.kind !== 'cover' || f.cover !== 'stone wall' || !f.points.every(inside)) continue;
    for (let i = 1; i < f.points.length; i++) {
      for (const [x, z] of lineCells(f.points[i - 1][0], f.points[i - 1][1], f.points[i][0], f.points[i][1])) {
        const y = kit.top(x, z) + f.height;
        if (pass.get(x, y, z) !== COBBLE_WALL || pass.solid(x, y + 1, z)) continue;
        const alongX = pass.solid(x - 1, y, z) || pass.solid(x + 1, y, z) || pass.solid(x - 1, y - 1, z) || pass.solid(x + 1, y - 1, z);
        const n = Math.floor(noise(x, y, z, 3) * 6);
        // Every other stone or so stands whole, so the top line runs uneven.
        if (n > 2) continue;
        paint.sculpt(x, y, z, (ix, iy, iz) => {
          const u = alongX ? ix : iz, across = alongX ? iz : ix;
          const edge = across === 0 || across === Q - 1;
          // Joints between the capstones, and a corner knocked off now and then.
          if (iy === Q - 1) {
            if (edge && (u === n || (n === 2 && u === 3))) return 0;
            return u === n ? undefined : TRIM;
          }
          return undefined;
        });
      }
    }
  }
}

export function shapeSite(pass, kit) {
  const within = (b) => b.minX >= BOX.x0 && b.maxX <= BOX.x1 && b.minZ >= BOX.z0 && b.maxZ <= BOX.z1;
  const buildings = kit.features.filter((f) => f.kind === 'building' && within(f) && !f.open && f.enterable);
  const nave = buildings.find((b) => b.id === 'st-aldric-church');
  const houses = buildings.filter((b) => b !== nave);
  const flag = { x: 272, z: 520 };
  const paint = createPainter(pass);

  for (const [i, b] of houses.entries()) {
    // Stairs first: house stairs climb along +x against the back wall. The foot
    // sits against the side wall, so it turns: up toward +z onto a full landing.
    flight(pass, [b.minX + 2, b.floorY + 1, b.maxZ - 2, b.minX + 4, b.floorY + 4, b.maxZ - 1], { rise: '+x', materials: PLANK });
    if (pass.get(b.minX + 1, b.floorY + 1, b.maxZ - 2) === PLANK) pass.put(b.minX + 1, b.floorY + 1, b.maxZ - 2, slopeShape(PLANK, '+z'));
    dressHouse(pass, paint, b, flag);
    gableHatches(pass, paint, b);
    paint.commit();
    houseRoof(pass, b, i % 3 !== 2);
  }
  for (const e of kit.features.filter((f) => f.kind === 'entrance' && f.x >= BOX.x0 && f.x <= BOX.x1 && f.z >= BOX.z0 && f.z <= BOX.z1)) {
    const x = e.x + e.nx * e.steps, z = e.z + e.nz * e.steps;
    const rise = e.nx > 0 ? '-x' : e.nx < 0 ? '+x' : e.nz > 0 ? '-z' : '+z';
    flight(pass, [e.x + e.nx, e.floorY - e.steps + 1, e.z + e.nz, x, e.floorY, z], { rise });
  }

  if (nave) {
    const stairZ = nave.maxZ - 2;
    flight(pass, [nave.minX + 4, nave.floorY + 1, stairZ, nave.minX + 8, nave.floorY + 5, stairZ + 1], { rise: '-x', materials: PLANK });
    church(pass, paint, nave, flag);
    paint.commit();
    const bell = tower(pass, paint, nave);
    paint.commit();
    // The spire's twin: replace-only, so the pyramid is carved out of the tile rings.
    writeParts(pass, spireParts((x, y, z) => (pass.solid(x, y, z) ? pass.get(x, y, z) : 0)));
    const cross = { x0: Math.floor((bell.x0 + bell.x1) / 2) - 1, x1: Math.floor((bell.x0 + bell.x1) / 2) + 1, cz: Math.floor((bell.z0 + bell.z1) / 2), belfry: bell.belfry };
    ironwork(pass, paint, bell, cross);
    paint.commit();
  }

  // The closed hill houses: tiled roof courses like the square's (their walls stay blocks), every other one a chimney.
  for (const [i, b] of kit.features.filter((f) => f.kind === 'building' && within(f) && !f.enterable).entries()) {
    if (HILL_ROOFS) houseRoof(pass, b, i % 2 === 0, false);
    else ridgeEnds(pass, b, climbsAlongX(pass, b), i % 2 === 0);
  }

  const spring = kit.features.find((f) => f.kind === 'cover' && f.cover === 'well');
  if (spring) well(pass, paint, kit, spring);
  cappedWalls(pass, paint, kit);
  paint.commit();
}
