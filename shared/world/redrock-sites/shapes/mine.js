// Shaped cells of Copperhead Mine (flag B):
// docs/voxel-shapes.md, "Authoring". Replace-only art over ../mine.js. The
// steelwork (the lattice headframe with its Warren ring girders, the railed head
// platform, the round sheave wheels on their posts, the raking back legs, the
// taut hoist rope and the closed belt gallery to the mill) is one parts list,
// `mineParts()`, carved by shared/world/lattice-parts.js writeParts and drawn
// from the same list by the mesh pieces (plan _meta/bldg-study/plan.md, S-RB).
// Drafted cells: a sheet metal eave on the hoist house with its winding drum
// and round boiler stack, the mill's pitched roof, windows and door frames, the
// adobe office with recessed windows, timber lintels, round vigas and a worn
// coping, and the yard things (ore walls, wrecked truck, powder magazine). The
// lowest 2 m of every structural leg stay full blocks.

import {
  ASPHALT, BRICK, CONCRETE, CORRUGATED_STEEL, DUST_SANDSTONE, DUST_WOOD, GLASS, METAL, PLANK, RUST, SOOT_BRICK,
  STONE, TIMBER,
} from '../../blocks.js';
import { createShape } from '../../voxel-shapes.js';
import { coping, recessWindow, roofPitch } from '../../shape-brushes.js';
import { writeParts } from '../../lattice-parts.js';
import { MINE_SITE } from '../mine.js';

export const ENABLED = true;
/** Where this site writes: an inclusive voxel box. */
export const BOX = Object.freeze({ x0: 200, y0: 1, z0: 521, x1: 298, y1: 79, z1: 592 });

/** First layer above the yard floor. */
const G = 33;

// ------------------------------------------------------------------ drafting

/**
 * Cells being shaped, so that several parts can meet in one cell. `add` starts
 * from an empty cell and puts matter in (steelwork), `paint` starts from the
 * full block and changes it (walls): the function returns a material, 0 to
 * remove the sub-voxel, or null to leave it. Both visit every sub-voxel with
 * its centre in world metres and its index in the cell.
 */
function createDraft(pass) {
  const cells = new Map();
  const visit = (x, y, z, full, fn) => {
    if (!pass.solid(x, y, z)) return;
    const key = `${x},${y},${z}`;
    let cell = cells.get(key);
    if (!cell) {
      const id = pass.get(x, y, z);
      cells.set(key, cell = { x, y, z, id, grid: new Uint8Array(64).fill(full ? id : 0) });
    }
    for (let iz = 0; iz < 4; iz++) {
      for (let iy = 0; iy < 4; iy++) {
        for (let ix = 0; ix < 4; ix++) {
          const material = fn(ix, iy, iz, x + (ix + 0.5) / 4, y + (iy + 0.5) / 4, z + (iz + 0.5) / 4, cell.id);
          if (material !== null && material !== undefined && material !== false) cell.grid[ix + 4 * (iy + 4 * iz)] = material;
        }
      }
    }
  };
  return {
    add: (x, y, z, fn) => visit(x, y, z, false, (...args) => fn(...args) || null),
    paint: (x, y, z, fn) => visit(x, y, z, true, fn),
    commit() {
      for (const { x, y, z, id, grid } of cells.values()) {
        // A shape must hold the cell's block id; a cell it did not reach stays full.
        if (!grid.includes(id)) continue;
        pass.put(x, y, z, createShape(4, grid));
      }
    },
  };
}

/** [u along the wall, d inward from `face`] of a quarter column. */
function wallQ(face, ix, iz) {
  if (face === '-z') return [ix, iz];
  if (face === '+z') return [ix, 3 - iz];
  if (face === '-x') return [iz, ix];
  return [iz, 3 - ix];
}

/** The cell `u` along a wall facing `face` that stands in row `line`. */
const wallCell = (face, u, line) => (face[1] === 'z' ? [u, line] : [line, u]);

/**
 * A door frame in the wall around the opening u0..u1, y0..y1 (never written):
 * a 0.25 rebate at the edge and a casing strip beside it.
 */
function doorFrame(draft, pass, { face, line, u0, u1, y0, y1, casing, slim = false }) {
  for (let u = u0 - 1; u <= u1 + 1; u++) {
    for (let y = y0; y <= y1 + 1; y++) {
      const beside = u < u0 || u > u1, over = y > y1;
      if (!beside && !over) continue;
      const [x, z] = wallCell(face, u, line);
      if (pass.get(x, y, z) === GLASS) continue;
      draft.paint(x, y, z, (ix, iy, iz) => {
        const [q, d] = wallQ(face, ix, iz);
        const side = u < u0 ? 3 - q : q;
        // Adobe: slim jambs flush in the plaster under a heavier lintel beam.
        if (slim) {
          if (over) return d === 0 && iy <= 1 && (!beside || side <= 1) ? casing : null;
          return d === 0 && side === 0 ? casing : null;
        }
        if (beside && over) return side <= 1 && iy <= 1 && d === 0 ? casing : null;
        const away = beside ? side : iy;
        if (away === 0) return d === 0 ? 0 : casing;
        return away === 1 && d === 0 ? casing : null;
      });
    }
  }
}

/** A lintel above and a sill below the one cell wide window at u, rows y0..y1, flush in the wall. */
function windowDressing(draft, pass, { face, line, u, y0, y1, lintel, sill }) {
  const [x, z] = wallCell(face, u, line);
  const course = (y, row, material) => {
    if (pass.get(x, y, z) === GLASS) return;
    draft.paint(x, y, z, (ix, iy, iz) => (wallQ(face, ix, iz)[1] === 0 && iy === row ? material : null));
  };
  course(y1 + 1, 0, lintel);
  course(y0 - 1, 3, sill);
}

/**
 * A window faked into a solid wall (nothing opens through it): a framed pane
 * 0.25 behind the face before a dark reveal, the inner half of the wall stays.
 */
function blindWindow(draft, { face, line, u0, u1, y0, y1, frame }) {
  for (let u = u0; u <= u1; u++) {
    for (let y = y0; y <= y1; y++) {
      const [x, z] = wallCell(face, u, line);
      draft.paint(x, y, z, (ix, iy, iz) => {
        const [q, d] = wallQ(face, ix, iz);
        if (d > 2) return null;
        const rim = (u === u0 && q === 0) || (u === u1 && q === 3) || (y === y0 && iy === 0) || (y === y1 && iy === 3);
        if (rim) return d < 2 ? frame : null;
        if (d === 0) return 0;
        if (d === 2) return SOOT_BRICK;
        return (u !== u0 && q === 0) || (y !== y0 && iy === 0) ? frame : GLASS;
      });
    }
  }
}

// ------------------------------------------------- steelwork: the parts list
//
// The head frame, the hoist rope and the belt gallery are ONE parts list
// (shared/world/lattice-parts.js): writeParts carves it into the steel cells of
// ../mine.js as the collision twin, and the mesh pieces
// (public/js/engine/mesh-pieces/sites/redrock-mine.js) draw the same list, so
// picture and collision cannot drift apart (plan D2/D3 of
// _meta/bldg-study/plan.md, package S-RB). The parts follow the voxel skeleton
// of ../mine.js: a part only carves cells that are steel already, and the
// picture shows only what the twin holds. Where a block line of the skeleton
// steps sideways its cells touch at an edge only, so a straight member is cut
// back to that edge there (a notch in the picture and in the collision alike).

/** Layout read from ../mine.js: the head frame axis cell, the head layer, the hoist house and the mill. */
const [HOIST, MILL] = MINE_SITE.buildings;
const FRAME = MINE_SITE.landmarks.find((l) => l.id === 'copperhead-headframe');
const HX = Math.floor(FRAME.x), HZ = Math.floor(FRAME.z), HEAD = G + 23;
/** The mill's eave and the hoist house's eave layers (floor G - 1, ../mine.js mill() and hoistHouse()). */
export const MINE_LAYOUT = Object.freeze({
  hx: HX, hz: HZ, ground: G, head: HEAD,
  hoist: Object.freeze({ ...HOIST, floorY: G - 1, eave: G + 5 }),
  mill: Object.freeze({ ...MILL, floorY: G - 1, eave: G + 8 }),
});

/**
 * Leg runs of latticeTower (../props.js): the leg cell steps one cell in at
 * the layers 4, 12 and 20 above the foot (`out` cells from the axis). Inside a
 * run a leg leans in from a quarter outside the cell middle to a quarter
 * inside; the step between runs is a diagonal one (x and z), so the legs meet
 * at the girder corner. The lowest 2 m stay full blocks.
 */
const LEG_RUNS = Object.freeze([[G + 2, G + 4, 4], [G + 4, G + 12, 3], [G + 12, G + 20, 2], [G + 20, G + 24, 1]]);
/** Ring girder layers (every fourth layer from the fourth) and their half width in cells. */
const GIRDERS = Object.freeze([[G + 3, 4], [G + 7, 3], [G + 11, 3], [G + 15, 2], [G + 19, 2], [G + 23, 1]]);
/** The sheave wheels: the circle that best runs through the 16 rim cells of ../mine.js (95 % of its rim). */
const SHEAVE_PART = Object.freeze({ y: HEAD + 4.625, z: HZ + 0.625, R: 2.5, r: 0.25 });

const legDistance = (y) => {
  for (const [y0, y1, out] of LEG_RUNS) if (y >= y0 && y <= y1) return out + 0.25 - 0.5 * (y - y0) / (y1 - y0);
  return null;
};
/** A point at height y on the straight line through two cell centres. */
const along = (a, b, y) => {
  const t = (a[1] - y) / (a[1] - b[1]);
  return [a[0] + (b[0] - a[0]) * t, y, a[2] + (b[2] - a[2]) * t];
};
const centre = (cell) => cell.map((v) => v + 0.5);
/** The eighth grid line nearest v that lies in the middle of a quarter (where a 0.25 m member is centred). */
const quarterMiddle = (v) => Math.round((v - 0.125) / 0.25) * 0.25 + 0.125;

/**
 * The steelwork of Copperhead Mine as two parts lists that share no cell
 * (plain data, fresh lists on every call): `frame` (legs, ring girders, head
 * platform and rail, sheave wheels and posts, back legs, and the hoist rope,
 * which runs through the deck and crosses a back leg) and `gallery` (the belt
 * gallery). Deviation groups 'headframe', 'rope' and 'conveyor'. Lists that
 * share no cell may be drawn one by one (mesh-pieces/lattice.js drawParts needs
 * the parts that share a cell in one call).
 */
export function mineSteel(layout = MINE_LAYOUT) {
  const { hx, hz, ground, head, hoist, mill } = layout;
  const cx = hx + 0.5, cz = hz + 0.5, deck = ground + 24;
  const rust = { id: [RUST, METAL], mat: RUST, group: 'headframe' };
  const iron = { id: [METAL, RUST], mat: METAL, group: 'headframe' };
  const frame = [], gallery = [];
  let parts = frame;
  // Four legs, 0.5 m square, one straight member per run.
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    for (const [y0, y1, out] of LEG_RUNS) {
      const d0 = out + 0.25, d1 = out - 0.25;
      parts.push({ kind: 'member', a: [cx + sx * d0, y0, cz + sz * d0], b: [cx + sx * d1, y1, cz + sz * d1], w: 0.5, h: 0.5, up: [0, 0, 1], ...rust });
    }
  }
  // Ring girders: Warren trusses 1 m deep in the plane of the legs, iron bottom flange, rusty top chord and web.
  for (const [y, half] of GIRDERS) {
    const d = Math.max(half - 0.375, Math.min(half + 0.375, quarterMiddle(legDistance(y + 0.5))));
    const low = y + 0.125, high = y + 0.875, panels = Math.max(2, Math.round(2 * d));
    for (const side of [0, 1, 2, 3]) {
      const at = (s, yy) => (side < 2 ? [cx + s, yy, cz + (side ? d : -d)] : [cx + (side === 3 ? d : -d), yy, cz + s]);
      const plane = side < 2 ? [0, 0, 1] : [1, 0, 0];
      parts.push({ kind: 'member', a: at(-d, low), b: at(d, low), w: 0.25, h: 0.25, ...iron });
      parts.push({ kind: 'member', a: at(-d, high), b: at(d, high), w: 0.25, h: 0.25, ...rust });
      for (let i = 0; i < panels; i++) {
        const s0 = -d + (2 * d * i) / panels, s1 = -d + (2 * d * (i + 1)) / panels, rising = (i + side) & 1;
        parts.push({ kind: 'brace', a: at(s0, rising ? low : high), b: at(s1, rising ? high : low), w: 0.25, h: 0.25, up: plane, ...rust, tone: 0.95 });
      }
    }
  }
  // The head platform: a thin plate over the whole deck with a hand rail round it.
  parts.push({ kind: 'platform', min: [hx - 3, deck, hz - 3], max: [hx + 4, deck + 0.25, hz + 4], ...iron, id: [METAL] });
  const e = 0.125, rim = [[hx - 3 + e, hz - 3 + e], [hx + 4 - e, hz - 3 + e], [hx + 4 - e, hz + 4 - e], [hx - 3 + e, hz + 4 - e]];
  parts.push({
    kind: 'rail', path: rim.map(([x, z]) => [x, deck + 0.25, z]), closed: true, rails: [0.625], w: 0.25, postEvery: 1, postH: 0.75,
    ...rust, id: [METAL],
  });
  // Twin sheave wheels (rim and hub; the skeleton has no cells for spokes) on their posts.
  for (const wx of [hx - 2, hx + 2]) {
    const c = [wx + 0.5, SHEAVE_PART.y, SHEAVE_PART.z];
    parts.push({ kind: 'wheel', c, axis: 'x', R: SHEAVE_PART.R, r: SHEAVE_PART.r, spokes: 0, hubR: 0.375, hubL: 0.5, ...rust });
    parts.push({ kind: 'member', a: [c[0], deck + 0.25, c[2]], b: c, w: 0.5, h: 0.5, up: [0, 0, 1], ...iron, id: [METAL] });
  }
  // The raking back legs: straight 0.75 m struts from under the deck down to their full feet (lowest 2 m).
  for (const dx of [-3, 3]) {
    const top = centre([hx + dx, head, hz + 3]), foot = centre([hoist.minX + (dx < 0 ? 1 : 5), ground, hoist.minZ - 1]);
    parts.push({ kind: 'member', a: along(top, foot, deck), b: along(top, foot, ground + 2), w: 0.75, h: 0.75, ...rust, id: [RUST, METAL] });
  }
  // The hoist rope, taut from between the sheaves down onto the hoist house roof (a quarter off the block line's
  // centres: it then stays inside its cells over 92 % of its length).
  {
    const a = centre([hx, head + 4, hz + 2]), b = centre([(hoist.minX + hoist.maxX) >> 1, ground + 6, hoist.minZ]);
    a[0] += 0.25; b[0] -= 0.25;
    parts.push({ kind: 'rope', a, b: along(a, b, hoist.eave + 2), r: 0.125, id: [METAL], group: 'rope' });
  }
  // The belt gallery to the mill gable: iron bottom chord, rusty sides, corrugated cover, 0.75 m wide and 1.5 m
  // high, straight along its two block lines (they fall one layer half way) and ending at the mill wall.
  parts = gallery;
  {
    const from = [hx + 5, ground + 8, hz + 2], to = [mill.minX, mill.eave - 1, mill.minZ + 4];
    const span = to[0] - from[0], z = (x) => from[2] + 0.5 + ((to[2] - from[2]) * (x - from[0] - 0.5)) / span;
    const foot = (x) => from[1] + 0.25 - ((from[1] - to[1]) * (x - from[0] - 0.5)) / span;
    const x0 = from[0], x1 = to[0];
    for (const [lo, hi, mat] of [[0, 0.25, METAL], [0.25, 1.25, RUST], [1.25, 1.5, CORRUGATED_STEEL]]) {
      const mid = (lo + hi) / 2;
      parts.push({
        kind: 'member', a: [x0, foot(x0) + mid, z(x0)], b: [x1, foot(x1) + mid, z(x1)], w: 0.75, h: hi - lo,
        id: [METAL, CORRUGATED_STEEL], mat, group: 'conveyor', tone: mat === RUST ? 0.95 : 1,
      });
    }
  }
  return { frame, gallery };
}

/** The whole steelwork as one parts list (what the twin writes). */
export const mineParts = (layout = MINE_LAYOUT) => Object.values(mineSteel(layout)).flat();

/** Whether the site kit's buildings are where MINE_LAYOUT expects them (else the steel keeps its voxel twin). */
function layoutMatches(hoist, mill) {
  const { hoist: h, mill: m } = MINE_LAYOUT;
  return ['minX', 'maxX', 'minZ', 'maxZ', 'floorY', 'eave'].every((k) => hoist[k] === h[k] && mill[k] === m[k]);
}

// ----------------------------------------------------------------- hoist house

/**
 * The hoist house slab gets a sheet metal eave: a stepped fascia of corrugated
 * sheet with a rusty drip edge along the front and sides (the rest stays the
 * flat slab).
 */
function hoistEave(draft, hoist) {
  const { minX, maxX, minZ, maxZ, eave } = hoist;
  for (let z = minZ; z <= maxZ; z++) {
    for (let x = minX; x <= maxX; x++) {
      // Not along the back wall, where the boiler stack stands.
      if (x !== minX && x !== maxX && z !== minZ) continue;
      draft.paint(x, eave + 1, z, (ix, iy, iz, px, py, pz, id) => {
        // Quarters in from the nearest outer edge.
        const edge = Math.min(x === minX ? ix : 4, x === maxX ? 3 - ix : 4, z === minZ ? iz : 4, z === maxZ ? 3 - iz : 4);
        if (iy === 3) return edge < 2 ? 0 : CORRUGATED_STEEL;
        if (iy === 2) return edge === 0 ? RUST : CORRUGATED_STEEL;
        return iy === 1 && edge === 0 ? RUST : id;
      });
    }
  }
}

/** The winding drum: a round barrel of wound rope between two flanges. */
function windingDrum(draft, hoist) {
  const x0 = hoist.minX + 2, x1 = hoist.maxX - 2, axisY = hoist.floorY + 3, axisZ = hoist.minZ + 5.5;
  for (let x = x0; x <= x1; x++) {
    for (let y = axisY - 2; y <= axisY + 1; y++) {
      for (let z = hoist.minZ + 4; z <= hoist.minZ + 6; z++) {
        if ((y + 0.5 - axisY) ** 2 + (z + 0.5 - axisZ) ** 2 > 1.8 * 1.8) continue;
        // Between the flanges the core is buried and the far side faces the back wall.
        if (x > x0 && x < x1 && (y === axisY - 1 || y === axisY) && z >= hoist.minZ + 5) continue;
        draft.add(x, y, z, (ix, iy, iz, px, py, pz) => {
          const along = (x - x0) * 4 + ix, r = Math.hypot(py - axisY, pz - axisZ);
          if (along < 2 || along >= (x1 - x0 + 1) * 4 - 2) return r <= 1.85 ? RUST : 0;
          const groove = along % 2 === 1;
          return r <= (groove ? 1.4 : 1.6) ? (groove ? RUST : METAL) : 0;
        });
      }
    }
  }
}

/** A round brick boiler stack with a base ring, an iron band and an open cap. */
function boilerStack(draft, hoist) {
  const cx = hoist.maxX - 1, cz = hoist.maxZ - 1, foot = hoist.eave + 2, top = hoist.eave + 7;
  for (let y = foot; y <= top; y++) {
    for (let x = cx - 1; x <= cx; x++) {
      for (let z = cz - 1; z <= cz; z++) {
        draft.add(x, y, z, (ix, iy, iz, px, py, pz) => {
          const r = Math.hypot(px - cx, pz - cz);
          if (y === foot && iy === 0) return r <= 0.95 ? CONCRETE : 0;
          if (y === top && iy === 2) return r <= 0.98 ? CONCRETE : 0;
          if (y === top && iy === 3) return r <= 0.8 && r > 0.4 ? BRICK : 0;
          if (y === top - 2 && iy === 2) return r <= 0.88 ? METAL : 0;
          return r <= 0.75 ? BRICK : 0;
        });
      }
    }
  }
}

function hoistWalls(draft, pass, hoist) {
  const { minX, maxX, minZ, maxZ, floorY } = hoist;
  const y0 = floorY + 1;
  // The three doors of ../mine.js in heavy timber.
  doorFrame(draft, pass, { face: '-z', line: minZ, u0: minX + 4, u1: minX + 6, y0, y1: y0 + 3, casing: TIMBER });
  doorFrame(draft, pass, { face: '+x', line: maxX, u0: maxZ - 4, u1: maxZ - 3, y0, y1: y0 + 2, casing: TIMBER });
  doorFrame(draft, pass, { face: '-x', line: minX, u0: minZ + 4, u1: minZ + 5, y0, y1: y0 + 2, casing: TIMBER });
  for (let x = minX + 2; x < maxX; x += 3) {
    windowDressing(draft, pass, { face: '+z', line: maxZ, u: x, y0: y0 + 3, y1: y0 + 4, lintel: CONCRETE, sill: CONCRETE });
  }
}

// ---------------------------------------------------------------------- mill

function millWalls(draft, pass, mill) {
  const { minX, maxX, minZ, maxZ, floorY } = mill;
  const y0 = floorY + 1;
  // The truck door and the door toward the hoist house in rusty steel.
  doorFrame(draft, pass, { face: '-z', line: minZ, u0: minX + 7, u1: minX + 11, y0, y1: y0 + 4, casing: RUST });
  doorFrame(draft, pass, { face: '-x', line: minX, u0: maxZ - 5, u1: maxZ - 4, y0, y1: y0 + 2, casing: RUST });
  // The blank south wall gets the north wall's windows, as blind ones.
  for (let x = minX + 2; x < maxX; x += 4) {
    blindWindow(draft, { face: '+z', line: maxZ, u0: x, u1: x + 1, y0: floorY + 6, y1: floorY + 7, frame: RUST });
  }
  // Gable lofts: a blind window in each end wall.
  for (const [face, line] of [['-x', minX], ['+x', maxX]]) {
    blindWindow(draft, { face, line, u0: minZ + 6, u1: minZ + 8, y0: mill.eave + 3, y1: mill.eave + 4, frame: RUST });
  }
  // The hatch the conveyor runs into.
  const hz = minZ + 4;
  for (let y = mill.eave - 2; y <= mill.eave + 1; y++) {
    for (let z = hz - 1; z <= hz + 1; z++) {
      if (z === hz && (y === mill.eave - 1 || y === mill.eave)) continue;
      draft.paint(minX, y, z, (ix, iy, iz) => {
        if (ix !== 0) return null;
        const nearZ = z < hz ? iz >= 2 : z > hz ? iz <= 1 : true;
        const nearY = y < mill.eave - 1 ? iy >= 2 : y > mill.eave ? iy <= 1 : true;
        return nearZ && nearY ? RUST : null;
      });
    }
  }
}

// -------------------------------------------------------------------- office

// Ragged patches where the plaster has come off the adobe bricks (rows from the
// floor, bit u along the wall).
const PEELED = Object.freeze([[0b0111, 0b1111, 0b0110, 0b0100], [0b1110, 0b0111, 0b0011, 0], [0b1111, 0b1100, 0b1110, 0b0100]]);

function officeWalls(draft, pass, office) {
  const { minX, maxX, minZ, maxZ, floorY } = office;
  const y0 = floorY + 1, mx = (minX + maxX) >> 1, mz = (minZ + maxZ) >> 1;
  const patches = [['-z', minZ, minX, 0], ['-z', minZ, maxX - 2, 1], ['-x', minX, mz - 1, 2], ['+z', maxZ, minX + 1, 1],
    ['+z', maxZ, maxX - 1, 2], ['+x', maxX, minZ + 1, 0]];
  for (const [face, line, u, kind] of patches) {
    const [x, z] = wallCell(face, u, line);
    draft.paint(x, y0, z, (ix, iy, iz) => {
      const [q, d] = wallQ(face, ix, iz);
      return d === 0 && ((PEELED[kind][iy] >> q) & 1) ? BRICK : null;
    });
  }
  doorFrame(draft, pass, { face: '+x', line: maxX, u0: mz - 1, u1: mz, y0, y1: y0 + 2, casing: TIMBER, slim: true });
  doorFrame(draft, pass, { face: '+z', line: maxZ, u0: mx - 1, u1: mx, y0, y1: y0 + 2, casing: TIMBER, slim: true });
  // The adobe's windows (props.js): one every fourth cell, one high.
  const windows = [];
  for (let x = minX + 2; x < maxX - 1; x += 4) windows.push(['-z', minZ, x], ['+z', maxZ, x]);
  for (let z = minZ + 2; z < maxZ - 1; z += 4) windows.push(['-x', minX, z], ['+x', maxX, z]);
  for (const [face, line, u] of windows) {
    windowDressing(draft, pass, { face, line, u, y0: y0 + 1, y1: y0 + 1, lintel: PLANK, sill: DUST_SANDSTONE });
  }
}

/** The vigas: slim beam ends out of the north and south walls, sawn face pale. */
function vigas(draft, pass, office) {
  for (const [z, outward] of [[office.minZ - 1, -1], [office.maxZ + 1, 1]]) {
    for (let x = office.minX; x <= office.maxX; x++) {
      if (pass.get(x, office.eave, z) !== DUST_WOOD) continue;
      draft.paint(x, office.eave, z, (ix, iy, iz) => {
        const out = outward > 0 ? iz : 3 - iz;                     // quarters from the wall
        if (ix < 1 || ix > 2 || iy < 1 || iy > 2 || out > 2) return 0;
        return out === 2 ? PLANK : null;
      });
    }
  }
}

/** A worn coping of darker stone on the parapet, its edges chipped. */
function officeCoping(draft, office) {
  const { minX, maxX, minZ, maxZ, eave } = office;
  const y = eave + 2;
  for (let z = minZ; z <= maxZ; z++) {
    for (let x = minX; x <= maxX; x++) {
      if (x !== minX && x !== maxX && z !== minZ && z !== maxZ) continue;
      const chip = (x + z) % 2 ? 1 : 3;
      draft.paint(x, y, z, (ix, iy, iz) => {
        if (iy < 2) return null;
        // The wall under the cap steps back 0.25 on the weather side.
        const outer = (x === minX && ix === 0) || (x === maxX && ix === 3) || (z === minZ && iz === 0) || (z === maxZ && iz === 3);
        if (iy === 2) return outer ? 0 : null;
        const along = z === minZ || z === maxZ ? ix : iz;
        return outer && along === chip ? 0 : DUST_SANDSTONE;
      });
    }
  }
}

// ---------------------------------------------------------------------- yard

/** The dumped truck of ../mine.js: wheels, ground clearance, a grille and a rounded cab. */
function wreck(draft) {
  for (let z = 536; z <= 544; z++) {
    for (const [face, x] of [['-x', 279], ['+x', 281]]) {
      draft.paint(x, G, z, (ix, iy, iz, px, py, pz) => {
        const [, d] = wallQ(face, ix, iz);
        // Two tyres five quarters across (cut corners), a hub, a gap round them.
        const dz = Math.min(Math.abs(pz - 538.125), Math.abs(pz - 542.875)), dy = Math.abs(py - 33.5);
        const r = Math.hypot(dz, dy);
        const clear = pz > 539 && pz < 542 && iy === 0;
        if (d > 0) return d === 1 && clear ? 0 : null;
        if (r <= 0.56) return dz < 0.1 && dy < 0.2 ? RUST : ASPHALT;
        if (r <= 0.8) return 0;
        return clear ? 0 : null;
      });
    }
  }
  for (let x = 279; x <= 281; x++) {
    for (const z of [542, 544]) {
      draft.paint(x, 35, z, (ix, iy, iz) => {
        const edge = (x === 279 && ix === 0) || (x === 281 && ix === 3) || (z === 542 ? iz === 0 : iz === 3);
        return edge && iy === 3 ? 0 : null;
      });
    }
    draft.paint(x, 34, 544, (ix, iy, iz) => (iz === 3 && (iy === 1 || iy === 2) && ix % 2 === 0 ? METAL : null));
  }
}

/** The powder magazine keeps its full body; only an iron door faces the office. */
function magazine(draft) {
  for (let x = 217; x <= 218; x++) {
    for (let y = G; y <= G + 1; y++) {
      draft.paint(x, y, 550, (ix, iy, iz, px, py) => {
        if (iz !== 0 || px < 217.5 || px > 219 || py > 34.75) return null;
        if (px < 217.75 || px > 218.75 || py > 34.5) return RUST;
        return iy === 1 && y === G ? RUST : METAL;
      });
    }
  }
}

export function shapeSite(pass, kit) {
  const building = (id) => kit.features.find((f) => f.kind === 'building' && f.id === id);
  const hoist = building('copperhead-hoist-house');
  const mill = building('copperhead-mill');
  const office = building('copperhead-office');

  // Whole-brush parts first: their cells are not drafted below.
  roofPitch(pass, [mill.minX - 1, mill.eave + 1, mill.minZ - 1, mill.maxX + 1, mill.ridge + 1, mill.maxZ + 1],
    { materials: CORRUGATED_STEEL, eave: 2, ridge: RUST, rafters: RUST, verge: RUST });
  recessWindow(pass, [mill.minX, mill.floorY + 6, mill.minZ, mill.maxX, mill.floorY + 7, mill.minZ], { face: '-z', frame: RUST });
  recessWindow(pass, [hoist.minX + 1, hoist.floorY + 4, hoist.maxZ, hoist.maxX - 1, hoist.floorY + 5, hoist.maxZ],
    { face: '+z', frame: TIMBER });
  recessWindow(pass, [office.minX, office.floorY + 2, office.minZ, office.maxX, office.floorY + 2, office.maxZ],
    { frame: TIMBER });
  // The ore walls and the wreck's cargo side keep their height but for the edges.
  coping(pass, [204, G, 548, 204, G + 2, 590], { materials: STONE });
  coping(pass, [232, G, 584, 262, G + 2, 584], { materials: STONE });
  coping(pass, [279, G + 1, 536, 279, G + 1, 541], { materials: CORRUGATED_STEEL });
  for (const [face, x] of [['-x', 279], ['+x', 281]]) recessWindow(pass, [x, 35, 543, x, 35, 543], { face, frame: RUST });

  const draft = createDraft(pass);
  hoistEave(draft, hoist);
  hoistWalls(draft, pass, hoist);
  windingDrum(draft, hoist);
  boilerStack(draft, hoist);
  millWalls(draft, pass, mill);
  officeWalls(draft, pass, office);
  officeCoping(draft, office);
  vigas(draft, pass, office);
  wreck(draft);
  magazine(draft);
  draft.commit();
  // The steelwork twin (its cells are not drafted above).
  if (layoutMatches(hoist, mill)) writeParts(pass, mineParts());
}
