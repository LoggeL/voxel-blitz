// Authoring brushes for shaped cells (voxel-shapes.js, docs/voxel-shapes.md).
// Every brush writes through an oriented target, so one description builds a
// structure and its exact 180 degree counterpart (flip). Brushes are authored in
// quarter metres (Q = 4 per cell) whatever the engine's default resolution is.
//
// Order matters: fillBox / setBlock drop shapes, so a map generator applies its
// brushes after the last whole-block write to those cells.
//
// Coarse code sees every shaped cell as a full block (spawn resolution, height
// map, pickup pads), so a brush that writes into former air changes those too.
//
// Two families: the target brushes (`shapeTarget`, may also write into air) and,
// further down, the replace-only pass brushes of the Conquest maps.

import { AIR, GROUND } from './blocks.js';
import {
  createShape, isGlassMaterial, isShapeMaterial, rotateShapeY, rubbleShape, shapeFromBoxes,
} from './voxel-shapes.js';

const Q = 4;
const SIDES = ['-x', '+x', '-z', '+z'];

/**
 * An oriented writing target. Cells are (x, y, z) with y relative to `base`;
 * `flip` rotates everything 180 degrees around the map's centre.
 */
export function shapeTarget(world, { flip = false, base = GROUND } = {}) {
  const { sx, sz } = world.dimensions;
  const wx = (x) => (flip ? sx - 1 - x : x);
  const wz = (z) => (flip ? sz - 1 - z : z);
  const turn = (shape) => (flip ? rotateShapeY(shape, 2) : shape);
  const target = {
    /** Coarse block id at a cell. */
    get: (x, y, z) => world.getBlock(wx(x), base + y, wz(z)),
    /** The cell's shape in the target's own orientation (null for full or empty cells). */
    shape: (x, y, z) => turn(world.shapeAt(wx(x), base + y, wz(z))),
    /** Put a shape (null = air) into a cell. */
    set: (x, y, z, shape) => world.setShape(wx(x), base + y, wz(z), turn(shape)),
    /** Full blocks, inclusive cell range (the map generators' fillBox, oriented). */
    box(x0, y0, z0, x1, y1, z1, type) {
      for (let y = y0; y <= y1; y++) {
        for (let z = z0; z <= z1; z++) {
          for (let x = x0; x <= x1; x++) world.setBlock(wx(x), base + y, wz(z), type);
        }
      }
    },
    /** Replace one cell by quarter boxes [x0,y0,z0,x1,y1,z1,mat] (later wins, mat 0 carves). */
    cell: (x, y, z, boxes) => target.set(x, y, z, shapeFromBoxes(boxes, Q)),
    /** Paint quarter boxes onto what the cell already holds. */
    add(x, y, z, boxes) {
      const shape = target.shape(x, y, z);
      if (shape && shape.res !== Q) throw new RangeError('brushes compose shapes of resolution 4 only');
      const cells = shape ? shape.cells.slice() : new Uint8Array(Q ** 3).fill(target.get(x, y, z));
      for (const [x0, y0, z0, x1, y1, z1, material] of boxes) {
        for (let iz = z0; iz < z1; iz++) {
          for (let iy = y0; iy < y1; iy++) cells.fill(material, x0 + Q * (iy + Q * iz), x1 + Q * (iy + Q * iz));
        }
      }
      return target.set(x, y, z, createShape(Q, cells));
    },
  };
  return target;
}

/**
 * A box in wall coordinates: u along the wall, v up, d from the face `face`
 * inward (quarters). `face` is the side of the cell the wall's front looks to.
 */
export function wallBox(face, u0, v0, d0, u1, v1, d1, material) {
  if (!SIDES.includes(face)) throw new RangeError(`unknown face: ${face}`);
  const [a, b] = face[0] === '-' ? [d0, d1] : [Q - d1, Q - d0];
  return face[1] === 'z' ? [u0, v0, a, u1, v1, b, material] : [a, v0, u0, b, v1, u1, material];
}

/** The cell at position u along a wall that faces `face` and stands in row `line`. */
const wallCell = (face, u, line) => (face[1] === 'z' ? [u, line] : [line, u]);

/**
 * A recessed pane with its frame, replacing the glass of an existing window.
 * Only cells that still hold the glass (or the mullion's block) are touched, so
 * a window that later furniture covered stays as authored.
 */
export function windowFrame(t, { face, line, u0, u1, y0, y1, mullion = null, frame, glass }) {
  for (let u = u0; u <= u1; u++) {
    const [x, z] = wallCell(face, u, line);
    for (let y = y0; y <= y1; y++) {
      const current = t.get(x, y, z);
      if (current !== glass && !(u === mullion && current === frame)) continue;
      const boxes = [wallBox(face, 0, 0, 1, Q, Q, 2, glass)];
      if (u === mullion) boxes.push(wallBox(face, 1, 0, 0, 3, Q, 2, frame));
      if (u === u0) boxes.push(wallBox(face, 0, 0, 0, 1, Q, 2, frame));
      if (u === u1) boxes.push(wallBox(face, 3, 0, 0, Q, Q, 2, frame));
      // The sill board runs through the whole wall: without it the half-metre
      // recess behind the pane is a ledge to vault onto and get stuck on.
      if (y === y0) boxes.push(wallBox(face, 0, 0, 0, Q, 1, Q, frame));
      if (y === y1) boxes.push(wallBox(face, 0, 3, 0, Q, Q, 2, frame));
      t.cell(x, y, z, boxes);
    }
  }
}

/**
 * Casing of an open window: slim jambs flush with the outer face. Height and
 * sill stay as they are, so what fits through the opening still does.
 */
export function openingJambs(t, { face, line, u0, u1, y0, y1, material }) {
  for (const [u, from] of [[u0, 0], [u1, Q - 1]]) {
    const [x, z] = wallCell(face, u, line);
    for (let y = y0; y <= y1; y++) {
      if (t.get(x, y, z) !== AIR) continue;
      t.cell(x, y, z, [wallBox(face, from, 0, 0, from + 1, Q, 1, material)]);
    }
  }
}

/**
 * Jambs and a header inside a doorway (cells that are air). `depth` is the
 * quarter range [from, to) measured from `face`. The clear width shrinks by
 * 0.5 m and the clear height by 0.25 m.
 */
export function doorFrame(t, { face, line, u0, u1, y0, y1, depth = [0, Q], material }) {
  for (let u = u0; u <= u1; u++) {
    const [x, z] = wallCell(face, u, line);
    for (let y = y0; y <= y1; y++) {
      if (t.get(x, y, z) !== AIR) continue;
      const boxes = [];
      if (u === u0) boxes.push(wallBox(face, 0, 0, depth[0], 1, Q, depth[1], material));
      if (u === u1) boxes.push(wallBox(face, 3, 0, depth[0], Q, Q, depth[1], material));
      if (y === y1) boxes.push(wallBox(face, 0, 3, depth[0], Q, Q, depth[1], material));
      if (boxes.length) t.cell(x, y, z, boxes);
    }
  }
}

/** Quarter columns of a cell rising toward `rise`: column j (0..3) from the low side. */
function riseSpan(rise, j) {
  return rise[0] === '+' ? [j, j + 1] : [Q - 1 - j, Q - j];
}

/**
 * One cell of a 45 degree incline in four 0.25 steps. With two `rise`
 * directions it is the hip corner of two inclines.
 */
export function slopeShape(material, ...rise) {
  const boxes = [];
  for (let a = 0; a < Q; a++) {
    for (let b = 0; b < (rise[1] ? Q : 1); b++) {
      const box = [0, 0, 0, Q, Math.min(a, rise[1] ? b : a) + 1, Q, material];
      for (const [direction, j] of [[rise[0], a], [rise[1], b]]) {
        if (!direction) continue;
        const [from, to] = riseSpan(direction, j);
        if (direction[1] === 'x') { box[0] = from; box[3] = to; } else { box[2] = from; box[5] = to; }
      }
      boxes.push(box);
    }
  }
  return shapeFromBoxes(boxes, Q);
}

/** Replace the cells of an inclusive range that hold `material` with a sloped edge. */
export function slopedRoofEdge(t, { x0, x1 = x0, y, z0, z1 = z0, rise, material }) {
  const shape = slopeShape(material, ...[rise].flat());
  for (let z = z0; z <= z1; z++) {
    for (let x = x0; x <= x1; x++) if (t.get(x, y, z) === material) t.set(x, y, z, shape);
  }
}

/**
 * Turn the top blocks of a one-block-per-cell stair into four real steps. The
 * run stays 1:1; (z, y) is the lowest stair block and the flight climbs toward
 * `rise` ('+z' or '-z').
 */
export function stairs(t, { x0, x1, y, z, steps, rise, material }) {
  const dz = rise === '+z' ? 1 : -1;
  const shape = slopeShape(material, rise);
  for (let i = 0; i < steps; i++) {
    for (let x = x0; x <= x1; x++) {
      if (t.get(x, y + i, z + i * dz) === material) t.set(x, y + i, z + i * dz, shape);
    }
  }
}

/**
 * A 1 m guard rail along the `face` side of a row of cells: posts at both ends,
 * 0.25 balusters with 0.25 gaps and a handrail. Cells holding `replace` (the old
 * solid parapet) or air are used; a corner cell keeps the rail it already has.
 */
export function railing(t, { face, line, u0, u1, y, material, replace = AIR, posts = [u0, u1] }) {
  for (let u = u0; u <= u1; u++) {
    const [x, z] = wallCell(face, u, line);
    const current = t.get(x, y, z);
    const boxes = [
      wallBox(face, 0, 0, 0, 1, Q, 1, material),
      wallBox(face, 2, 0, 0, 3, Q, 1, material),
      wallBox(face, 0, 3, 0, Q, Q, 1, material),
    ];
    if (posts.includes(u)) boxes.push(wallBox(face, u === u0 ? 0 : 3, 0, 0, u === u0 ? 1 : Q, Q, 2, material));
    if (t.shape(x, y, z)) t.add(x, y, z, boxes);
    else if (current === AIR || current === replace) t.cell(x, y, z, boxes);
  }
}

/**
 * A picket fence over a run of cells in the three rows y0 .. y0 + 2: pickets
 * 0.25 wide every 0.5 m from 0.75 m to 2 m with two rails behind them. In the
 * cells `post(u)` picks, one picket is a post: 0.5 m deep, down to the ground
 * and 0.25 m taller, so the rails run into it. Below 0.75 m only the posts
 * stand, so a prone body still fits under it. Cells that are air or hold the old
 * block fence (a full block of `material`) are rebuilt; anything else stays.
 */
export function picketFence(t, { face, line, u0, u1, y0, post, material }) {
  const pickets = (v0, v1) => [0, 2].map((u) => wallBox(face, u, v0, 1, u + 1, v1, 2, material));
  const column = (v0, v1) => wallBox(face, 2, v0, 1, 3, v1, 3, material);
  for (let u = u0; u <= u1; u++) {
    const [x, z] = wallCell(face, u, line);
    const isPost = post(u);
    const owned = (y) => t.get(x, y, z) === AIR || (t.get(x, y, z) === material && !t.shape(x, y, z));
    if (owned(y0)) t.cell(x, y0, z, [...pickets(3, Q), ...(isPost ? [column(0, Q)] : [])]);
    if (owned(y0 + 1)) {
      t.cell(x, y0 + 1, z, [
        ...pickets(0, Q),
        wallBox(face, 0, 0, 2, Q, 1, 3, material),
        wallBox(face, 0, 2, 2, Q, 3, 3, material),
        ...(isPost ? [column(0, Q)] : []),
      ]);
    }
    // A post that carries something (a trellis) keeps its full third block.
    if (isPost && owned(y0 + 2)) t.cell(x, y0 + 2, z, [column(0, t.get(x, y0 + 3, z) === AIR ? 1 : Q)]);
  }
}

/**
 * Slim an existing one-block wall of `material` to `thickness` quarters,
 * starting `offset` quarters from the `face` side.
 */
export function thinWall(t, { face, line, u0, u1, y0, y1, offset = 1, thickness = 1, material }) {
  for (let u = u0; u <= u1; u++) {
    const [x, z] = wallCell(face, u, line);
    for (let y = y0; y <= y1; y++) {
      if (t.get(x, y, z) !== material) continue;
      t.cell(x, y, z, [wallBox(face, 0, 0, offset, Q, Q, offset + thickness, material)]);
    }
  }
}

/** A 0.25 x 0.25 kerbstone along the given sides of an air cell (walked up without a jump). */
export function curb(t, x, y, z, sides, material) {
  if (t.get(x, y, z) !== AIR) return false;
  return t.cell(x, y, z, sides.map((side) => wallBox(side, 0, 0, 0, Q, 1, 1, material)));
}

/** A low debris pile (at most 0.5 m) in an air cell that stands on something. */
export function rubblePile(t, x, y, z, material, seed) {
  if (t.get(x, y, z) !== AIR || t.get(x, y - 1, z) === AIR) return false;
  return t.set(x, y, z, rubbleShape(material, seed, Q));
}

// ------------------------------------------------------------- pass brushes
// Replace-only brushes: `name(pass, box, options)` shapes cells that are solid
// already and returns how many it wrote. They read and write through pass.get,
// pass.solid and pass.put only (put keeps the cell's block id and may refuse),
// never write into air, never empty a cell, and decide from the coarse
// neighbours or a position hash (no rng), so calls do not depend on their order
// and a map always generates the same shapes. A cell takes one brush: a second
// one cannot see what the first left.
//
// box      [x0, y0, z0, x1, y1, z1] in inclusive cells, or { x0, y0, z0, x1,
//          y1, z1 } like a site module's BOX.
// materials  block id(s) the brush may shape; where it is optional the default
//          is every solid cell in the box except glass. Keep boxes tight.
// face     the side a wall's front looks to: '-x', '+x', '-z' or '+z'.

const STEP = Object.freeze({ '-x': [-1, 0], '+x': [1, 0], '-z': [0, -1], '+z': [0, 1] });
const OPPOSITE = Object.freeze({ '-x': '+x', '+x': '-x', '-z': '+z', '+z': '-z' });

function bounds(box) {
  const b = Array.isArray(box) ? box : [box?.x0, box?.y0, box?.z0, box?.x1, box?.y1, box?.z1];
  if (b.length !== 6 || !b.every(Number.isInteger)) throw new RangeError('invalid brush box');
  return [0, 1, 2, 0, 1, 2].map((axis, i) => (i < 3 ? Math.min : Math.max)(b[axis], b[axis + 3]));
}

function checkSide(side) {
  if (!SIDES.includes(side)) throw new RangeError(`unknown face: ${side}`);
}

function materialFilter(materials) {
  if (materials === undefined) return (id) => !isGlassMaterial(id);
  const wanted = new Set([materials].flat());
  return (id) => wanted.has(id);
}

function requireMaterials(brush, materials) {
  if (materials === undefined) throw new RangeError(`${brush} needs the materials it may shape`);
  return materialFilter(materials);
}

/** Visit the solid, matching cells of a box (y, z, x ascending); counts the writes. */
function eachCell(pass, box, match, visit) {
  const [x0, y0, z0, x1, y1, z1] = bounds(box);
  let written = 0;
  for (let y = y0; y <= y1; y++) {
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        if (!pass.solid(x, y, z)) continue;
        const id = pass.get(x, y, z);
        if (match(id) && visit(x, y, z, id)) written++;
      }
    }
  }
  return written;
}

/** Put the cell materialAt(ix, iy, iz, id) describes. Untouched and emptied cells stay as they are. */
function sculpt(pass, x, y, z, materialAt) {
  const id = pass.get(x, y, z);
  const cells = new Uint8Array(Q ** 3);
  let changed = false;
  for (let iz = 0; iz < Q; iz++) {
    for (let iy = 0; iy < Q; iy++) {
      for (let ix = 0; ix < Q; ix++) {
        const material = materialAt(ix, iy, iz, id);
        cells[ix + Q * (iy + Q * iz)] = material;
        if (material !== id) changed = true;
      }
    }
  }
  const shape = changed ? createShape(Q, cells) : null;
  return !!shape && pass.put(x, y, z, shape);
}

/** sculpt() that only removes: keep(ix, iy, iz) holds on to the cell's own material. */
const carve = (pass, x, y, z, keep) => sculpt(pass, x, y, z, (ix, iy, iz, id) => (keep(ix, iy, iz) ? id : 0));

/** Quarter coordinates in wall terms: [u along the wall, d inward from `face`]. */
function inWall(face, ix, iz) {
  const along = face[1] === 'z' ? ix : iz;
  const across = face[1] === 'z' ? iz : ix;
  return [along, face[0] === '-' ? across : Q - 1 - across];
}

/** The quarter column's index counted from the low side of an incline toward `rise`. */
function climb(rise, ix, iz) {
  const i = rise[1] === 'x' ? ix : iz;
  return rise[0] === '+' ? i : Q - 1 - i;
}

function cellHash(x, y, z) {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(z, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Pitched roofs built as one-block courses: every roof cell with sky above gets
 * four 0.25 treads. Pitches, hips (also the ring corners of a spire), valleys,
 * both kinds of ridge and the single cap of a pyramid follow from the courses
 * around the cell. Where a course overhangs (eave, gable verge) the board is
 * also thinned from below to `eave` quarters (0 keeps the underside).
 * Optional trim (block ids): `ridge` caps the top quarter of both kinds of
 * ridge, `rafters` hangs one rafter tail per metre under a thinned board and
 * `verge` runs a barge board along the open gable ends.
 */
export function roofPitch(pass, box, { materials, eave = 2, ridge, rafters, verge } = {}) {
  const roofing = requireMaterials('roofPitch', materials);
  const roof = (x, y, z) => pass.solid(x, y, z) && roofing(pass.get(x, y, z));
  return eachCell(pass, box, roofing, (x, y, z) => {
    if (pass.solid(x, y + 1, z)) return false;
    const open = (side) => !pass.solid(x + STEP[side][0], y, z + STEP[side][1]);
    const course = (side, dy) => roof(x + STEP[side][0], y + dy, z + STEP[side][1]);
    // A course with the next one above it, else the upper half of a two-wide ridge.
    let rises = SIDES.filter((to) => open(OPPOSITE[to]) && course(to, 1));
    if (!rises.length) {
      rises = SIDES.filter((to) => open(OPPOSITE[to]) && course(OPPOSITE[to], -1) && course(to, 0)
        && !pass.solid(x + STEP[to][0], y + 1, z + STEP[to][1]));
    }
    const crest = rises.length > 0 && SIDES.some((to) => rises.includes(to) && !course(to, 1));
    let height = rises.length ? (ix, iz) => {
      let highest = 0;
      for (const to of rises) highest = Math.max(highest, climb(to, ix, iz));
      return 1 + highest;
    } : null;
    let tented = false;
    if (!height) {
      // Hip: the higher course starts diagonally inward.
      for (const a of ['-x', '+x']) {
        for (const b of ['-z', '+z']) {
          if (height || !open(OPPOSITE[a]) || !open(OPPOSITE[b]) || !roof(x + STEP[a][0], y + 1, z + STEP[b][1])) continue;
          rises = [a, b];
          height = (ix, iz) => 1 + Math.min(climb(a, ix, iz), climb(b, ix, iz));
        }
      }
    }
    if (!height) {
      // A one-wide ridge (tent) or the tip of a pyramid: lower courses on both sides.
      const [tentX, tentZ] = ['x', 'z'].map((axis) => [`-${axis}`, `+${axis}`].every((s) => open(s) && course(s, -1)));
      if (!tentX && !tentZ) return false;
      const tent = (i) => 1 + Math.min(i, Q - 1 - i);
      height = (ix, iz) => Math.min(tentX ? tent(ix) : Q, tentZ ? tent(iz) : Q);
      tented = true;
    }
    const ends = rises.length === 1 ? SIDES.filter((side) => side[1] !== rises[0][1]) : [];
    const overhang = eave > 0 && !pass.solid(x, y - 1, z) && rises.length > 0
      && (rises.every((to) => !pass.solid(x - STEP[to][0], y - 1, z - STEP[to][1])) || ends.some(open));
    // Gable ends of this course that look out into the open (barge board).
    const gables = verge === undefined || !overhang ? [] : ends.filter(open);
    return sculpt(pass, x, y, z, (ix, iy, iz, id) => {
      const h = height(ix, iz);
      const low = overhang ? Math.max(0, h - eave) : 0;
      if (iy >= h) return 0;
      if (iy >= low) {
        if (gables.length && iy === low && gables.some((end) => inWall(end, ix, iz)[1] === 0)) return verge;
        return ridge !== undefined && (crest || tented) && h === Q && iy === Q - 1 ? ridge : id;
      }
      // A rafter tail under the thinned board, one per metre of eave.
      if (rafters === undefined || iy !== low - 1) return 0;
      const along = rises[0][1] === 'x' ? iz : ix;
      return along === 1 ? rafters : 0;
    });
  });
}

/**
 * A one-block-per-cell stair becomes four real steps per cell, climbing toward
 * `rise`. Covers the landing cell too (the floor edge or entrance landing the
 * top step leads to), so a flight ends flush. Keep the box on the flight.
 */
export function flight(pass, box, { rise, materials } = {}) {
  checkSide(rise);
  const [dx, dz] = STEP[rise];
  return eachCell(pass, box, materialFilter(materials), (x, y, z, id) => {
    if (pass.solid(x, y + 1, z)) return false;
    const step = pass.solid(x + dx, y + 1, z + dz) && !pass.solid(x + dx, y + 2, z + dz);
    const landing = !pass.solid(x - dx, y, z - dz) && pass.solid(x - dx, y - 1, z - dz);
    return (step || landing) && pass.put(x, y, z, slopeShape(id, rise));
  });
}

/**
 * Glass cells become a pane 0.25 behind the face with jambs, lintel and a sill
 * through the whole wall in `frame`; `bars` adds glazing bars where glass cells
 * of one window meet. The cell keeps its glass id. Without `face` the box is a
 * building footprint and each window faces the edge it sits on.
 */
export function recessWindow(pass, box, { frame, face, bars = true, materials } = {}) {
  if (!isShapeMaterial(frame)) throw new RangeError('recessWindow needs a frame material');
  if (face !== undefined) checkSide(face);
  const [x0, , z0, x1, , z1] = bounds(box);
  if (face === undefined && (x0 === x1 || z0 === z1)) throw new RangeError('a single wall needs its face');
  const match = materials === undefined ? isGlassMaterial : materialFilter(materials);
  return eachCell(pass, box, match, (x, y, z) => {
    const side = face ?? (z === z0 ? '-z' : z === z1 ? '+z' : x === x0 ? '-x' : x === x1 ? '+x' : null);
    if (!side) return false;
    const [ux, uz] = side[1] === 'z' ? [1, 0] : [0, 1];
    const glazed = (du, dy) => isGlassMaterial(pass.get(x + du * ux, y + dy, z + du * uz));
    const before = glazed(-1, 0), after = glazed(1, 0), below = glazed(0, -1), above = glazed(0, 1);
    return sculpt(pass, x, y, z, (ix, iy, iz, glass) => {
      const [u, d] = inWall(side, ix, iz);
      if (!below && iy === 0) return frame;
      if (d < 2 && ((!before && u === 0) || (!after && u === Q - 1) || (!above && iy === Q - 1))) return frame;
      if (d !== 1) return 0;
      return bars && ((before && u === 0) || (below && iy === 0)) ? frame : glass;
    });
  });
}

/**
 * A casing around the doorway `box` (the opening itself), carved into the wall
 * cells beside and above it: a 0.25 strip of `casing` flush with the wall and
 * next to it a rebate 0.25 deep at the opening's edge. The opening is not
 * written to and does not get narrower.
 */
export function reveal(pass, box, { face, casing, materials } = {}) {
  checkSide(face);
  if (!isShapeMaterial(casing)) throw new RangeError('reveal needs a casing material');
  const [x0, y0, z0, x1, y1, z1] = bounds(box);
  const alongX = face[1] === 'z';
  const line = alongX ? (face === '-z' ? z0 : z1) : (face === '-x' ? x0 : x1);
  const [u0, u1] = alongX ? [x0, x1] : [z0, z1];
  const ring = alongX ? [x0 - 1, y0, line, x1 + 1, y1 + 1, line] : [line, y0, z0 - 1, line, y1 + 1, z1 + 1];
  return eachCell(pass, ring, materialFilter(materials), (x, y, z) => {
    const u = alongX ? x : z;
    const beside = u < u0 || u > u1, over = y > y1;
    if (!beside && !over) return false;
    return sculpt(pass, x, y, z, (ix, iy, iz, wall) => {
      const [q, d] = inWall(face, ix, iz);
      // Quarters away from the opening, sideways and upward.
      const side = u < u0 ? Q - 1 - q : q;
      if (beside && over) return (side === 1 && iy <= 1) || (iy === 1 && side <= 1) ? casing : wall;
      const away = beside ? side : iy;
      if (away === 0 && d === 0) return 0;
      return away < 2 ? casing : wall;
    });
  });
}

/** The axis a wall runs along ('x', 'z', or 'both' for corners, pillars and junctions). */
function wallRun(pass, x, y, z) {
  const alongX = pass.solid(x - 1, y, z) || pass.solid(x + 1, y, z);
  const alongZ = pass.solid(x, y, z - 1) || pass.solid(x, y, z + 1);
  return alongX === alongZ ? 'both' : alongX ? 'x' : 'z';
}

// Quarters along the run a ragged coping drops from the two edges (bit u).
const COPING_NOTCHES = [[0b1100, 0b0001], [0b0110, 0b1000], [0b1111, 0b0110], [0b0001, 0b1110]];

/**
 * An uneven top for walls and parapets: parts of the two top edges go, at most
 * 0.25 deep; the middle half of the wall keeps its height, so cover does too.
 * style 'shoulder' takes both edges off evenly (a rounded cap, a roof edge).
 */
export function coping(pass, box, { materials, axis, style = 'ragged' } = {}) {
  return eachCell(pass, box, materialFilter(materials), (x, y, z) => {
    if (pass.solid(x, y + 1, z)) return false;
    const run = axis ?? wallRun(pass, x, y, z);
    const notches = COPING_NOTCHES[cellHash(x, y, z) % COPING_NOTCHES.length];
    return carve(pass, x, y, z, (ix, iy, iz) => {
      if (iy < Q - 1) return true;
      if (run === 'both') return (ix > 0 && ix < Q - 1) || (iz > 0 && iz < Q - 1);
      const [u, across] = run === 'x' ? [ix, iz] : [iz, ix];
      if (across > 0 && across < Q - 1) return true;
      return style === 'ragged' && !((notches[across ? 1 : 0] >> u) & 1);
    });
  });
}

// Heights in quarters along the run of the broken-wall variants (never under 2).
const BROKEN_PROFILES = [
  [4, 3, 2, 2], [2, 3, 4, 4], [4, 4, 3, 2], [2, 2, 3, 4], [3, 2, 2, 3], [4, 3, 3, 2], [2, 4, 4, 3], [3, 3, 2, 4],
];

/** Jagged ruin tops and charred joists: at most 0.5 comes off, picked by position. */
export function brokenTop(pass, box, { materials, axis } = {}) {
  return eachCell(pass, box, materialFilter(materials), (x, y, z) => {
    if (pass.solid(x, y + 1, z)) return false;
    const run = axis ?? wallRun(pass, x, y, z);
    const profile = BROKEN_PROFILES[cellHash(x, y, z) % BROKEN_PROFILES.length];
    return carve(pass, x, y, z, (ix, iy, iz) => iy < (run === 'x' ? profile[ix]
      : run === 'z' ? profile[iz] : Math.max(profile[ix], profile[iz])));
  });
}

// The face quarters (bit u, per quarter row from below) between two staggered
// bags of 0.5 m: rounded bag ends and the joint under the upper one.
const BAG_JOINTS = [0b0001, 0b1001, 0b0100, 0b0110];

/** Sandbag walls: rounded, staggered courses 0.25 deep on every open side, a rounded top. */
export function courses(pass, box, { materials } = {}) {
  return eachCell(pass, box, materialFilter(materials), (x, y, z) => {
    const faces = SIDES.filter((side) => !pass.solid(x + STEP[side][0], y, z + STEP[side][1]));
    const top = !pass.solid(x, y + 1, z);
    return carve(pass, x, y, z, (ix, iy, iz) => !faces.some((face) => {
      const [u, d] = inWall(face, ix, iz);
      return d === 0 && (((BAG_JOINTS[iy] >> u) & 1) === 1 || (top && iy === Q - 1));
    }));
  });
}

/** Is a quarter column on the 0.25 wide arm from the cell's post line to `side`? */
function onArm(side, ix, iz) {
  const [along, across] = side[1] === 'x' ? [ix, iz] : [iz, ix];
  return across === 1 && (side[0] === '+' ? along >= 1 : along <= 1);
}

/**
 * Thin out fence and railing cells. Rails run to the neighbours of the same
 * materials. style 'fence' (field fences): two 0.25 rails, and a post (`post`
 * quarters thick) in the cells that stand on something. style 'guard' (bridge
 * and catwalk railings): a baluster in every cell, a handrail on top and a kick
 * plate `kick` quarters high.
 */
export function railFence(pass, box, { materials, style = 'fence', post, kick = 0 } = {}) {
  const match = requireMaterials('railFence', materials);
  const guard = style === 'guard';
  const thick = post ?? (guard ? 1 : 2);
  return eachCell(pass, box, match, (x, y, z) => {
    let arms = SIDES.filter((side) => pass.solid(x + STEP[side][0], y, z + STEP[side][1])
      && match(pass.get(x + STEP[side][0], y, z + STEP[side][1])));
    const stands = guard || pass.solid(x, y - 1, z);
    if (!arms.length && !(stands && !guard)) arms = ['-x', '+x'];
    const inPost = (i) => i >= 1 && i < 1 + thick;
    return carve(pass, x, y, z, (ix, iy, iz) => {
      if (stands && inPost(ix) && inPost(iz)) return true;
      if (!arms.some((side) => onArm(side, ix, iz))) return false;
      return guard ? iy === Q - 1 || iy < kick : iy === 0 || iy === 2;
    });
  });
}

// The 26 neighbour offsets, face neighbours first.
const NEIGHBOURS = Object.freeze([-1, 0, 1]
  .flatMap((x) => [-1, 0, 1].flatMap((y) => [-1, 0, 1].map((z) => Object.freeze([x, y, z]))))
  .filter((o) => o.some(Boolean))
  .sort((a, b) => a.filter(Boolean).length - b.filter(Boolean).length));

/** The sub-voxel box [from, to) per axis of a member's centre node. */
const nodeBox = (thickness) => {
  if (thickness !== 1 && thickness !== 2) throw new RangeError('members are 1 or 2 quarters thick');
  return [[1, 1 + thickness], [1, 1 + thickness], [1, 1 + thickness]];
};

/** The node stretched to the cell face toward a face neighbour. */
function armBox(node, offset) {
  return node.map(([from, to], axis) => [offset[axis] < 0 ? 0 : from, offset[axis] > 0 ? Q : to]);
}

const inBoxes = (boxes) => (ix, iy, iz) => {
  for (const box of boxes) {
    if (ix >= box[0][0] && ix < box[0][1] && iy >= box[1][0] && iy < box[1][1] && iz >= box[2][0] && iz < box[2][1]) return true;
  }
  return false;
};

/** Node, arms to solid face neighbours and stepped links to members touching only by an edge or corner. */
function frameBoxes(pass, joins, x, y, z, thickness) {
  const node = nodeBox(thickness);
  const boxes = [node];
  let linked = false;
  for (const offset of NEIGHBOURS) {
    const [dx, dy, dz] = offset;
    if (offset.filter(Boolean).length === 1) {
      if (!pass.solid(x + dx, y + dy, z + dz)) continue;
      boxes.push(armBox(node, offset));
    } else {
      if (!joins(x + dx, y + dy, z + dz)) continue;
      // Not when a member in between already carries the line.
      const between = [[dx, 0, 0], [0, dy, 0], [0, 0, dz], [dx, dy, 0], [dx, 0, dz], [0, dy, dz]]
        .filter((o) => o.some(Boolean) && o.some((v, axis) => v !== offset[axis]));
      if (between.some(([a, b, c]) => joins(x + a, y + b, z + c))) continue;
      for (let k = 1; k < Q; k++) {
        boxes.push(node.map(([from], axis) => {
          const at = Math.max(0, Math.min(Q - thickness, from + k * offset[axis]));
          return [at, at + thickness];
        }));
      }
    }
    linked = true;
  }
  if (!linked) boxes.push(armBox(node, [0, -1, 0]), armBox(node, [0, 1, 0]));
  return boxes;
}

/**
 * Posts, beams, pipes, cables and lattices: each cell keeps a 0.25 or 0.5 m
 * member (`thickness` 1 or 2) joined to whatever it touches, also along
 * diagonal voxel lines.
 */
export function member(pass, box, { materials, thickness = 2 } = {}) {
  const match = requireMaterials('member', materials);
  const joins = (x, y, z) => pass.solid(x, y, z) && match(pass.get(x, y, z));
  return eachCell(pass, box, match, (x, y, z) => carve(pass, x, y, z,
    inBoxes(frameBoxes(pass, joins, x, y, z, thickness))));
}

/**
 * Straight 45 degree struts: a bar from corner to corner toward every member
 * diagonal in the x/y, z/y or x/z plane, with arms to face neighbours of the
 * same materials. Cells without a diagonal neighbour become a `member`.
 */
export function brace(pass, box, { materials, thickness = 2 } = {}) {
  const match = requireMaterials('brace', materials);
  const joins = (x, y, z) => pass.solid(x, y, z) && match(pass.get(x, y, z));
  const node = nodeBox(thickness);
  return eachCell(pass, box, match, (x, y, z) => {
    const struts = [];
    for (const offset of NEIGHBOURS) {
      if (offset.filter(Boolean).length !== 2 || !joins(x + offset[0], y + offset[1], z + offset[2])) continue;
      const [p, q] = [0, 1, 2].filter((axis) => offset[axis]);
      struts.push([p, q, 3 - p - q, offset[p] * offset[q] > 0]);
    }
    if (!struts.length) return carve(pass, x, y, z, inBoxes(frameBoxes(pass, joins, x, y, z, thickness)));
    const arms = inBoxes(NEIGHBOURS.filter((o) => o.filter(Boolean).length === 1
      && joins(x + o[0], y + o[1], z + o[2])).map((o) => armBox(node, o)));
    return carve(pass, x, y, z, (...at) => arms(...at) || struts.some(([p, q, r, same]) => (
      at[r] >= node[r][0] && at[r] < node[r][1]
      && Math.abs(at[p] - (same ? at[q] : Q - 1 - at[q])) < thickness)));
  });
}

/**
 * Carve what lies outside a round surface: mode 'cylinder' (vertical, axis at
 * cx/cz, radius r or r(y) per layer), 'sphere' (centre cx/cy/cz) or 'barrel'
 * (a half ellipse over cy, half width rx and height ry, lying along `axis`).
 * Radii and centres snap to 0.25 so shapes repeat. `grain` is the carving step
 * in quarters, 1 or 2; from radius 7 on it defaults to 2, because a large
 * surface meets every cell at its own angle and would use up the shape budget.
 * Hollow objects stay closed: no quarter that touches the air inside, even by a
 * corner, is removed.
 */
export function round(pass, box, {
  materials, mode = 'cylinder', cx, cy, cz, r, rx = r, ry = r, axis = 'z', grain,
} = {}) {
  const match = requireMaterials('round', materials);
  const [, y0, , , y1] = bounds(box);
  const snap = (v) => {
    if (!Number.isFinite(v)) throw new RangeError('round needs its centre and radius');
    return Math.round(v * Q) / Q;
  };
  // Metres outside the surface at a point; `layer` picks a tapering radius.
  let outside;
  if (mode === 'cylinder') {
    const [mx, mz] = [snap(cx), snap(cz)];
    const radius = typeof r === 'function' ? (layer) => snap(r(layer)) : ((fixed) => () => fixed)(snap(r));
    outside = (px, py, pz, layer) => Math.hypot(px - mx, pz - mz) - radius(layer);
  } else if (mode === 'sphere') {
    const [mx, my, mz, radius] = [snap(cx), snap(cy), snap(cz), snap(r)];
    outside = (px, py, pz) => Math.hypot(px - mx, py - my, pz - mz) - radius;
  } else if (mode === 'barrel') {
    const middle = snap(axis === 'z' ? cx : cz), base = snap(cy), wide = snap(rx), high = snap(ry);
    outside = (px, py, pz) => (Math.hypot(((axis === 'z' ? px : pz) - middle) / wide, Math.max(0, py - base) / high) - 1)
      * Math.min(wide, high);
  } else throw new RangeError(`unknown round mode: ${mode}`);

  const size = mode === 'barrel' ? Math.min(rx, ry)
    : typeof r === 'function' ? Math.max(...Array.from({ length: y1 - y0 + 1 }, (_, i) => r(y0 + i))) : r;
  const step = grain ?? (size >= 7 ? 2 : 1);
  const block = (i) => (Math.floor(i / step) + 0.5) * step / Q;
  // Nothing solid above, as far as any map is high.
  const openSky = (x, y, z) => {
    for (let up = 0; up < 96; up++) if (pass.solid(x, y + up, z)) return false;
    return true;
  };
  return eachCell(pass, box, match, (x, y, z) => {
    // Air inside the surface. Above and below a cylinder's box, air under open
    // sky only counts well inside, or the top of every rim would stay square;
    // covered air (the hollow under a cap) counts like the air beside.
    const inside = NEIGHBOURS.filter(([dx, dy, dz]) => {
      if (pass.solid(x + dx, y + dy, z + dz)) return false;
      const outdoors = mode !== 'sphere' && (y + dy < y0 || y + dy > y1) && openSky(x + dx, y + dy, z + dz);
      const at = [x + dx + 0.5, y + dy + 0.5, z + dz + 0.5];
      return Math.min(outside(...at, y), outside(...at, y + dy)) < (outdoors ? -1 : -0.2);
    });
    const touchesInside = (ix, iy, iz) => inside.some((o) => (o[0] === 0 || ix === (o[0] > 0 ? Q - 1 : 0))
      && (o[1] === 0 || iy === (o[1] > 0 ? Q - 1 : 0)) && (o[2] === 0 || iz === (o[2] > 0 ? Q - 1 : 0)));
    const depth = (ix, iy, iz) => outside(x + block(ix), y + block(iy), z + block(iz), y);
    let nearest = Infinity;
    for (let i = 0; i < Q ** 3; i++) nearest = Math.min(nearest, depth(i % Q, (i / Q | 0) % Q, i / (Q * Q) | 0));
    // A cell wholly outside keeps its innermost quarter layer: never empty.
    const limit = nearest > 0 ? nearest + 1 / Q : 0;
    return carve(pass, x, y, z, (ix, iy, iz) => depth(ix, iy, iz) <= limit || touchesInside(ix, iy, iz));
  });
}

/**
 * Grooves 0.25 wide and deep between boards or slats. face: 'sides' (every
 * open side), one side, or 'top' (a floor or duckboard; the boards stay flush).
 * along: the way the grooves run: on sides 'y' (upright boards, default) or
 * 'level'; on top 'x' (default) or 'z'. One groove every `every` quarters,
 * starting at `at`. `fill` puts a second material into the groove instead of
 * air. Side grooves stop under an open top.
 */
export function relief(pass, box, { materials, face = 'sides', along, every = Q, at = Q - 1, fill = 0 } = {}) {
  if (face !== 'sides' && face !== 'top') checkSide(face);
  const groove = (i) => (i - at + Q) % every === 0;
  return eachCell(pass, box, materialFilter(materials), (x, y, z) => {
    const top = !pass.solid(x, y + 1, z);
    if (face === 'top') {
      return top && sculpt(pass, x, y, z, (ix, iy, iz, id) => (
        iy === Q - 1 && groove(along === 'z' ? ix : iz) ? fill : id));
    }
    const faces = (face === 'sides' ? SIDES : [face])
      .filter((side) => !pass.solid(x + STEP[side][0], y, z + STEP[side][1]));
    return faces.length > 0 && sculpt(pass, x, y, z, (ix, iy, iz, id) => {
      if (top && iy === Q - 1) return id;
      return faces.some((side) => {
        const [u, d] = inWall(side, ix, iz);
        return d === 0 && groove(along === 'level' ? iy : u);
      }) ? fill : id;
    });
  });
}

/**
 * A firing slit `box` (the opening itself) in a wall facing `face`: the outer
 * half of the sill drops 0.25, jambs and lintel are chamfered 0.25 on the
 * outside. `roof` is the layer of a roof slab above, whose outer edge is
 * bevelled. The slit is not written to and nothing opens through the wall.
 */
export function embrasure(pass, box, { face, roof, materials } = {}) {
  checkSide(face);
  const [x0, y0, z0, x1, y1, z1] = bounds(box);
  const match = materialFilter(materials);
  const alongX = face[1] === 'z';
  const line = alongX ? (face === '-z' ? z0 : z1) : (face === '-x' ? x0 : x1);
  const [u0, u1] = alongX ? [x0, x1] : [z0, z1];
  const row = (y, y2, at) => (alongX ? [x0 - 1, y, at, x1 + 1, y2, at] : [at, y, z0 - 1, at, y2, z1 + 1]);
  let written = eachCell(pass, row(y0 - 1, y1 + 1, line), match, (x, y, z) => {
    const u = alongX ? x : z;
    const beside = u < u0 || u > u1, level = y >= y0 && y <= y1;
    if (beside !== level) return false; // the slit itself and the four corners stay
    return carve(pass, x, y, z, (ix, iy, iz) => {
      const [q, d] = inWall(face, ix, iz);
      if (beside) return d > 0 || q !== (u < u0 ? Q - 1 : 0);
      return y < y0 ? iy < Q - 1 || d > 1 : iy > 0 || d > 0;
    });
  });
  if (roof === undefined) return written;
  // The slab usually overhangs the wall by one cell.
  const out = line + (face[0] === '-' ? -1 : 1);
  const edge = pass.solid(alongX ? u0 : out, roof, alongX ? out : u0) ? out : line;
  written += eachCell(pass, row(roof, roof, edge), match, (x, y, z) => !pass.solid(x, y + 1, z)
    && carve(pass, x, y, z, (ix, iy, iz) => iy < Q - 1 || inWall(face, ix, iz)[1] > 0));
  return written;
}

/** A lone debris block that stands on something becomes a low pile (at most 0.5 m). */
export function debrisPile(pass, box, { materials } = {}) {
  return eachCell(pass, box, materialFilter(materials), (x, y, z, id) => !pass.solid(x, y + 1, z)
    && pass.solid(x, y - 1, z) && pass.put(x, y, z, rubbleShape(id, cellHash(x, y, z), Q)));
}

/**
 * Round-looking beam ends (vigas): the block sticking out of a wall becomes a
 * 0.5 x 0.5 log, `length` quarters out from the wall.
 */
export function viga(pass, box, { materials, length = 3 } = {}) {
  const match = requireMaterials('viga', materials);
  return eachCell(pass, box, match, (x, y, z) => {
    const wall = SIDES.find((side) => pass.solid(x + STEP[side][0], y, z + STEP[side][1]));
    return !!wall && carve(pass, x, y, z, (ix, iy, iz) => {
      const across = wall[1] === 'x' ? iz : ix;
      return iy >= 1 && iy <= 2 && across >= 1 && across <= 2 && Q - 1 - climb(wall, ix, iz) < length;
    });
  });
}

/**
 * A ladder column: two stiles and rungs on the side the climber faces
 * (`face`), carved away from the far side only.
 */
export function ladderProfile(pass, box, { face, materials, rungs = [1, 3] } = {}) {
  checkSide(face);
  return eachCell(pass, box, materialFilter(materials), (x, y, z) => carve(pass, x, y, z, (ix, iy, iz) => {
    const [u, d] = inWall(face, ix, iz);
    return (d < 2 && (u === 0 || u === Q - 1)) || (d === 0 && rungs.includes(iy));
  }));
}
