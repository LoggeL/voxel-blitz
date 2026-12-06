// Shaped cells of Copperhead Mine (flag B):
// docs/voxel-shapes.md, "Authoring". Replace-only art over ../mine.js: a slim
// lattice headframe with latticed girders, a railed head platform, round sheave
// wheels, a thin hoist cable and raking back legs, a closed inclined conveyor, a
// sheet metal eave on the hoist house with its winding drum and round boiler
// stack, the mill's pitched roof, windows and door frames, the adobe office with
// recessed windows, timber lintels, round vigas and a worn coping, and the yard
// things (ore walls, wrecked truck, powder magazine). The lowest 2 m of every
// structural leg stay full blocks.

import {
  ASPHALT, BRICK, CONCRETE, CORRUGATED_STEEL, DUST_SANDSTONE, DUST_WOOD, GLASS, METAL, PLANK, RUST, SOOT_BRICK,
  STONE, TIMBER,
} from '../../blocks.js';
import { createShape } from '../../voxel-shapes.js';
import { coping, recessWindow, roofPitch } from '../../shape-brushes.js';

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

/** Start of a `width` quarter window whose centre is `delta` metres off the cell's middle. */
const slide = (delta, width) => Math.max(0, Math.min(4 - width, Math.round((delta + 0.5) * 4 - width / 2)));

/** The cells ../mine.js's kit.line writes between two cells. */
function lineCells(a, b) {
  const n = Math.max(1, Math.ceil(Math.max(...a.map((v, i) => Math.abs(b[i] - v)))));
  return Array.from({ length: n + 1 }, (_, i) => a.map((v, axis) => Math.round(v + (b[axis] - v) * i / n)));
}

/**
 * Where a part following a block line crosses from cell `a` into cell `b` on
 * `axis`: their shared edge when the line steps sideways there, else the true
 * line's value `ideal`, held inside the cell.
 */
function joint(a, b, axis, ideal) {
  if (a[axis] !== b[axis]) return Math.max(a[axis], b[axis]);
  return Math.max(a[axis], Math.min(a[axis] + 1, ideal));
}

/**
 * A straight strut `width` quarters square down the block line from `from` to
 * `to` (one cell per layer). In every cell it runs from where it comes in above
 * to where it leaves below, so both pieces reach the shared edge where the line
 * steps sideways (the block line only touches there). Cells under `floor` are
 * left alone.
 */
function strut(draft, from, to, width, material, floor = 0) {
  const cells = lineCells(from, to);
  const ideal = (axis, height) => from[axis] + 0.5 + (to[axis] - from[axis]) * (from[1] + 0.5 - height) / (from[1] - to[1]);
  cells.forEach((cell, i) => {
    const [x, y, z] = cell;
    if (y < floor) return;
    const above = cells[i - 1] ?? cell, below = cells[i + 1] ?? cell;
    const ends = [0, 2].map((axis) => [joint(cell, below, axis, ideal(axis, y)), joint(cell, above, axis, ideal(axis, y + 1))]);
    const at = (axis, iy) => {
      const [low, high] = ends[axis];
      return slide(low + (high - low) * (iy + 0.5) / 4 - (axis ? z : x) - 0.5, width);
    };
    draft.add(x, y, z, (ix, iy, iz) => {
      const xs = at(0, iy), zs = at(1, iy);
      if (ix >= xs && ix < xs + width && iz >= zs && iz < zs + width) return material;
      if (width > 1 || iy === 3) return 0;
      // A one quarter cable: join this layer to the one above, side by side.
      const nx = at(0, iy + 1), nz = at(1, iy + 1);
      const alongX = iz === zs && ix >= Math.min(xs, nx) && ix <= Math.max(xs, nx);
      const alongZ = ix === nx && iz >= Math.min(zs, nz) && iz <= Math.max(zs, nz);
      return alongX || alongZ ? material : 0;
    });
  });
}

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

// ----------------------------------------------------------------- headframe

// The lattice tower of ../mine.js: axis cell (230, 552), legs from y 33, 24
// high, four cells out at the foot and one at the head.
const HX = 230, HZ = 552, HEAD = G + 23;
const taper = (k) => Math.round(k / 24 * 3);
/** Leg axis distance from the tower axis at `h` metres above the foot. */
const reach = (h) => 4 - (h - 0.5) / 8;
const ringLevel = (k) => k % 4 === 3;
const CORNERS = [[-1, -1], [1, -1], [-1, 1], [1, 1]];

/** Slim legs leaning in smoothly, knee braces under and over every girder. */
function headframeLegs(draft) {
  for (const [sx, sz] of CORNERS) {
    // The lowest 2 m (k 0 and 1) stay full: cover.
    for (let k = 2; k < 24; k++) {
      const out = 4 - taper(k), x = HX + sx * out, z = HZ + sz * out, y = G + k;
      // One position per cell, so the lean steps in few repeating shapes.
      const lean = reach(k + 0.5) - out, xs = slide(sx * lean, 2), zs = slide(sz * lean, 2);
      const knee = (iy) => (k % 4 === 2 ? iy - 1 : k % 4 === 0 ? 2 - iy : 0);
      draft.add(x, y, z, (ix, iy, iz) => {
        const legX = ix >= xs && ix < xs + 2, legZ = iz >= zs && iz < zs + 2;
        if (legX && legZ) return ringLevel(k) && (iy === 0 || iy === 3) ? METAL : RUST;   // joint plates
        if (k === 2 && iy === 0) return RUST;                     // base plate on the full footing
        const inX = sx > 0 ? xs - ix : ix - (xs + 1), inZ = sz > 0 ? zs - iz : iz - (zs + 1);
        if (ringLevel(k)) {
          // The joint: gusset plates and the stubs of both girders' chords.
          const px = sx > 0 ? xs + 1 : xs, pz = sz > 0 ? zs + 1 : zs;
          if (iz === pz && inX > 0 && (iy === 0 || iy === 3 || inX === 1)) return METAL;
          if (ix === px && inZ > 0 && (iy === 0 || iy === 3 || inZ === 1)) return METAL;
          return 0;
        }
        const brace = knee(iy);
        if (brace > 0 && ((legZ && inX > 0 && inX <= brace) || (legX && inZ > 0 && inZ <= brace))) return RUST;
        return 0;
      });
    }
  }
}

/** The ring girders as 1 m deep Warren trusses: two chords and a zigzag web. */
function headframeGirders(draft) {
  for (let k = 3; k < 24; k += 4) {
    const out = 4 - taper(k), y = G + k;
    const lean = reach(k + 0.5) - out;
    for (let s = -out + 1; s < out; s++) {
      for (const side of [-1, 1]) {
        // The outer face of the legs' joint on that side.
        const plane = side > 0 ? slide(lean, 2) + 1 : slide(-lean, 2);
        const rising = (s + k) & 1;
        // Iron bottom flange, rusty top chord and diagonals.
        const web = (u, iy) => (iy === 0 ? METAL : iy === 3 || iy === (rising ? u : 3 - u) ? RUST : 0);
        draft.add(HX + s, y, HZ + side * out, (ix, iy, iz) => (iz === plane ? web(ix, iy) : 0));
        draft.add(HX + side * out, y, HZ + s, (ix, iy, iz) => (ix === plane ? web(iz, iy) : 0));
      }
    }
  }
}

/** The head platform: a thin deck with a guard rail round the full machine deck. */
function headPlatform(draft) {
  const y = HEAD + 1;
  for (let z = HZ - 3; z <= HZ + 3; z++) {
    for (let x = HX - 3; x <= HX + 3; x++) {
      const edges = [x === HX - 3, x === HX + 3, z === HZ - 3, z === HZ + 3];
      // The middle stays full: the machine deck the wheel posts stand on.
      if (!edges.includes(true)) continue;
      draft.add(x, y, z, (ix, iy, iz) => {
        if (iy === 0) return METAL;
        // Handrail along the open edge, a stanchion every half metre.
        const rails = [[ix, iz], [3 - ix, iz], [iz, ix], [3 - iz, ix]];
        for (let e = 0; e < 4; e++) {
          const [d, u] = rails[e];
          if (edges[e] && d === 0 && (iy === 3 || u === 1)) return RUST;
        }
        return 0;
      });
    }
  }
}

// The sheave ring ../mine.js draws (16 points on radius 2.5, rounded) and the
// circle that runs through those cells.
const SHEAVE = Object.freeze({ y: 60.75, z: 552.75, r: 2.5 });

function sheaveCells() {
  const cells = new Set();
  for (let k = 0; k < 16; k++) {
    const a = k * Math.PI / 8;
    cells.add(`${HEAD + 4 + Math.round(Math.sin(a) * 2.5)},${HZ + Math.round(Math.cos(a) * 2.5)}`);
  }
  for (let y = HEAD + 2; y <= HEAD + 4; y++) cells.add(`${y},${HZ}`);
  return cells;
}

/** The rim, its eight spokes and the hub as quarter pixels 'qy,qz' of the wheel plane. */
function sheavePixels(cells) {
  const rim = new Set(), spokes = new Set();
  const place = (set, angle, radius) => {
    const py = SHEAVE.y + Math.sin(angle) * radius, pz = SHEAVE.z + Math.cos(angle) * radius;
    if (!cells.has(`${Math.floor(py)},${Math.floor(pz)}`)) return false;
    set.add(`${Math.floor(py * 4)},${Math.floor(pz * 4)}`);
    return true;
  };
  for (let i = 0; i < 360; i++) {
    const angle = i * Math.PI / 180;
    // Where the true circle runs through air, bend to the nearest cell there is.
    for (const bend of [0, -0.25, 0.25, -0.5, 0.5]) {
      if (!place(rim, angle, SHEAVE.r + bend)) continue;
      place(rim, angle, SHEAVE.r + bend - 0.22);
      break;
    }
  }
  for (let spoke = 0; spoke < 8; spoke++) {
    for (let radius = 0.3; radius < SHEAVE.r; radius += 0.12) place(spokes, spoke * Math.PI / 4, radius);
  }
  return { rim, spokes };
}

/** Twin sheave wheels with their A posts. */
function sheaveWheels(draft) {
  const cells = sheaveCells(), { rim, spokes } = sheavePixels(cells);
  for (const x of [HX - 2, HX + 2]) {
    for (const key of cells) {
      const [y, z] = key.split(',').map(Number);
      draft.add(x, y, z, (ix, iy, iz, px, py, pz, id) => {
        const pixel = `${y * 4 + iy},${z * 4 + iz}`;
        const r = Math.hypot(py - SHEAVE.y, pz - SHEAVE.z);
        if (r < 0.45) return METAL;                                  // the axle through the hub
        if (rim.has(pixel) && (ix === 1 || ix === 2)) return RUST;
        if (spokes.has(pixel) && ix === 1) return RUST;
        if (z === HZ && y <= HEAD + 3 && (ix === 1 || ix === 2) && iz >= 2) return id;  // the post
        return 0;
      });
    }
  }
}

/** The two raking back legs: straight struts, full in their lowest 2 m. */
function backLegs(draft) {
  strut(draft, [227, HEAD, 555], [237, G, 559], 3, RUST, G + 2);
  strut(draft, [233, HEAD, 555], [241, G, 559], 3, RUST, G + 2);
}

/** The hoist cable, 0.25 thick and taut from the head to the drum house. */
function hoistCable(draft) {
  strut(draft, [HX, HEAD + 4, HZ + 2], [241, G + 6, 560], 1, METAL);
}

// ------------------------------------------------------------------ conveyor

/**
 * The conveyor from the headframe to the mill gable: a closed belt gallery
 * (iron chord, rusty sides, corrugated cover), falling evenly where
 * the block lines step by a whole metre. Open lattice read as a chain from below.
 */
function conveyor(draft, mill) {
  const from = [235, G + 8, 554], to = [mill.minX, mill.eave - 1, mill.minZ + 4];
  const cells = lineCells(from, to);
  const ideal = (x) => from[2] + 0.5 + (to[2] - from[2]) * (x - from[0] - 0.5) / (to[0] - from[0]);
  cells.forEach((cell, i) => {
    const [x, y, z] = cell;
    if (x >= mill.minX) return;                                   // the end is the mill wall
    const before = cells[i - 1] ?? cell, after = cells[i + 1] ?? cell;
    const z0 = joint(cell, before, 2, ideal(x)), z1 = joint(cell, after, 2, ideal(x + 1));
    // The gantry's foot in quarters, held for the whole cell and inside it.
    const fall = (x - from[0]) / (to[0] - from[0]);
    const bottom = Math.max(y * 4, Math.min(y * 4 + 3, Math.round((from[1] + 0.75 - 1.75 * fall) * 4)));
    for (const level of [y, y + 1]) {
      draft.add(x, level, z, (ix, iy, iz) => {
        const row = level * 4 + iy - bottom;
        const w = iz - slide(z0 + (z1 - z0) * (ix + 0.5) / 4 - z - 0.5, 3);
        if (row < 0 || row > 4 || w < 0 || w > 2) return 0;
        // Iron bottom chord, rusty sides, a pale sheet cover on top.
        return row === 0 ? METAL : row < 3 ? RUST : CORRUGATED_STEEL;
      });
    }
  });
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
  headframeLegs(draft);
  headframeGirders(draft);
  headPlatform(draft);
  sheaveWheels(draft);
  backLegs(draft);
  conveyor(draft, mill);
  hoistEave(draft, hoist);
  hoistCable(draft);                                     // after the eave it runs into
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
}
