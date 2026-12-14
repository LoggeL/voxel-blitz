// Shaped cells & 1:1 lattice-parts twin for BOTH Frontier HQ Airbases
// (Alpha West HQ + Bravo East HQ), plus reusable themeable builder shared with
// Redrock HQ (`shared/world/redrock-sites/shapes/hq.js`, matching how both maps
// share `shared/world/frontier-sites/hq-airfield.js`).
//
// Strictly replace-only at y >= 37 (plateau floor y <= 36, runways, helipads,
// taxiways, vehicle pads, spawns, and tower ladders stay untouched full blocks):
//   - Arched aircraft hangars: smooth 0.25 m barrel-vault corrugated roof shell
//     (skinned seamlessly by `mesh-pieces/roofs.js` `roofSkins`), 7 curved steel
//     arch ribs + west doorway portal beam (`lattice-parts.js` 1:1 twin),
//     chamfered gable rims, recessed east door reveal, circular thinned team
//     roundel medallion, and framed workshop glass partition (`checkWindow`-safe).
//   - Fuel farms: 3 horizontal 12-sided cylindrical pressure tanks per HQ with
//     welded steel reinforcing hoop bands (`horizontalTankParts`), sleek vent
//     standpipe, and shouldered concrete containment bund wall coping.
//   - Control towers: 4-sided recessed steel-framed cab glazing (`framedWindow`,
//     skipping west ladder hatch), stairwell windows with sills & lintels, east
//     door reveal, subtle shaft corner quoins, undercut observation deck cornice,
//     chamfered steel roof fascia, and tapered tubular steel radar mast.
//   - Command bunkers: recessed observation windows + beveled concrete reveals,
//     east blast-door surround, chamfered concrete roof brow, sculpted perimeter
//     sandbag parapet (`courses`), and slim rooftop radio antenna.
//   - Motor pool sheds: 4 steel H-columns (`lattice-parts`), tapered cantilevered
//     corrugated roof fascia, and rounded fuel bowser tank.
//   - AA pits: sculpted sandbag revetment `courses` + smooth tubular twin barrels.
//   - Windsocks & runway/helipad aviation beacons (`checkWindow`-safe).
//
// Generator / shape-pass code: NEVER import `worlddata.js` or `templates.js`.

import {
  ACCENT, BARRICADE, CONCRETE, CORRUGATED_STEEL, DUST_SANDSTONE, GLASS, METAL, PALE,
  POOL_TILE_BLUE, RUST, TRUCK_RED,
} from '../../blocks.js';
import { FRONTIER_PLAN } from '../../../conquest-contract.js';
import { HQ_LAYOUT } from '../hq-airfield.js';
import {
  Q, snap, createDraft, chamferEdge, coping, corniceBand, courses, createShape, doorReveal,
  framedWindow, horizontalTankParts, isGlassMaterial, shapeHasMaterial, writeParts,
} from '../../conquest-shape-shared.js';

export const ENABLED = true;

const { sx: SX, sz: SZ } = FRONTIER_PLAN.dimensions;
const Y = FRONTIER_PLAN.heights.hqPlateau; // 36

/** Non-overlapping Alpha & Bravo HQ footprints (y >= 37 only). */
export const HQ_BOXES = Object.freeze([
  Object.freeze({ x0: 26, y0: Y + 1, z0: 200, x1: 146, y1: 68, z1: 568 }),
  Object.freeze({ x0: 622, y0: Y + 1, z0: 200, x1: 742, y1: 68, z1: 568 }),
]);

/** Enclosing site box covering both Alpha and Bravo HQ airbases (`y >= 37`). */
export const BOX = Object.freeze({ x0: 26, y0: Y + 1, z0: 200, x1: 742, y1: 68, z1: 568 });

/** Tight roof-scan boxes for the two HQ hangars (used by `mesh-pieces/sites/*-hq.js`). */
export const HANGAR_ROOF_BOXES = Object.freeze([
  Object.freeze({
    x0: HQ_LAYOUT.hangar.minX, x1: HQ_LAYOUT.hangar.maxX,
    y0: Y + 8, y1: Y + 15,
    z0: HQ_LAYOUT.hangar.minZ, z1: HQ_LAYOUT.hangar.maxZ,
  }),
  Object.freeze({
    x0: SX - 1 - HQ_LAYOUT.hangar.maxX, x1: SX - 1 - HQ_LAYOUT.hangar.minX,
    y0: Y + 8, y1: Y + 15,
    z0: SZ - 1 - HQ_LAYOUT.hangar.maxZ, z1: SZ - 1 - HQ_LAYOUT.hangar.minZ,
  }),
]);

export const FRONTIER_HQ_THEME = Object.freeze({
  towerSill: CONCRETE,
  towerLintel: CONCRETE,
  towerQuoin: CONCRETE,
  corniceTrim: PALE,
  bunkerTrim: CONCRETE,
});

// ------------------------------------------------------ 180° mirror transforms

const FLIP_FACE = Object.freeze({ '-x': '+x', '+x': '-x', '-z': '+z', '+z': '-z' });

const cellX = (x, mirror) => (mirror ? SX - 1 - x : x);
const cellZ = (z, mirror) => (mirror ? SZ - 1 - z : z);
const pt = (p, mirror) => (mirror ? [snap(SX - p[0]), snap(p[1]), snap(SZ - p[2])] : [snap(p[0]), snap(p[1]), snap(p[2])]);
const faceOf = (face, mirror) => (mirror ? FLIP_FACE[face] : face);

function boxOf(x0, y0, z0, x1, y1, z1, mirror) {
  const ax = cellX(x0, mirror), bx = cellX(x1, mirror);
  const az = cellZ(z0, mirror), bz = cellZ(z1, mirror);
  return [Math.min(ax, bx), y0, Math.min(az, bz), Math.max(ax, bx), y1, Math.max(az, bz)];
}

function wallSpec(face, line, u0, u1, y0, y1, mirror) {
  const f = faceOf(face, mirror);
  if (face[1] === 'z') {
    const a = cellX(u0, mirror), b = cellX(u1, mirror);
    return { face: f, line: cellZ(line, mirror), u0: Math.min(a, b), u1: Math.max(a, b), y0, y1 };
  }
  const a = cellZ(u0, mirror), b = cellZ(u1, mirror);
  return { face: f, line: cellX(line, mirror), u0: Math.min(a, b), u1: Math.max(a, b), y0, y1 };
}

// ---------------------------------------------- hangar barrel-vault curve math

const HANGAR = HQ_LAYOUT.hangar;
const HANGAR_EAVE = Y + 8; // 44
const HANGAR_SPAN = HANGAR.maxZ - HANGAR.minZ; // 34
export const archTopAlpha = (z) => HANGAR_EAVE + Math.round(6 * Math.sin(Math.PI * (z - HANGAR.minZ) / HANGAR_SPAN));

/**
 * Exact C¹ monotone cubic Hermite barrel-vault profile passing cleanly through
 * every integer roof-row transition of `hq-airfield.js` (`d = |az - (z0 + 18)|`):
 *   - `d in [0, 2]` (`dz = 16..19`): exact flat crown `y = eave + 7.0 = 51.0`
 *     with zero slope, meeting `dz = 15` & `dz = 20` seamlessly.
 *   - `d in [2, 18]` (`dz = 0..15`, `20..34`): stays strictly inside `[hi, hi+1]`
 *     on every single row (`maxOver = 0`, `maxUnder = 0`, chord error `<= 0.119 m`),
 *     so both `shapes/hq.js` (0.25 m collision twin) and `frontier-hq.js` (analytic
 *     ~6k-tri smooth barrel shell) agree within Gate G1 with 0.00% holes.
 */
const BARREL_KNOTS = Object.freeze([
  [0, 7.0], [2, 7.0], [5, 6.0], [8, 5.0], [11, 4.0],
  [13, 3.0], [15, 2.0], [17, 1.0], [18, 0.5],
]);
const BARREL_TANGENTS = (() => {
  const sec = [];
  for (let i = 0; i + 1 < BARREL_KNOTS.length; i++) {
    sec.push((BARREL_KNOTS[i + 1][1] - BARREL_KNOTS[i][1]) / (BARREL_KNOTS[i + 1][0] - BARREL_KNOTS[i][0]));
  }
  const m = [0];
  for (let i = 1; i + 1 < BARREL_KNOTS.length; i++) {
    m.push((sec[i - 1] === 0 || sec[i] === 0) ? 0 : 0.5 * (sec[i - 1] + sec[i]));
  }
  m.push(sec[sec.length - 1]);
  for (let i = 0; i + 1 < BARREL_KNOTS.length; i++) {
    const s = sec[i];
    if (Math.abs(m[i]) > 3 * Math.abs(s)) m[i] = 3 * s;
    if (Math.abs(m[i + 1]) > 3 * Math.abs(s)) m[i + 1] = 3 * s;
  }
  return Object.freeze(m);
})();

function evalBarrel(az) {
  const zMid = HANGAR.minZ + 18.0;
  const signed = az - zMid;
  const d = Math.min(18.0, Math.abs(signed));
  let i = 0;
  while (i + 1 < BARREL_KNOTS.length - 1 && d > BARREL_KNOTS[i + 1][0]) i++;
  const h = BARREL_KNOTS[i + 1][0] - BARREL_KNOTS[i][0];
  const t = (d - BARREL_KNOTS[i][0]) / h;
  const t2 = t * t, t3 = t2 * t;
  const y = HANGAR_EAVE
    + (2 * t3 - 3 * t2 + 1) * BARREL_KNOTS[i][1]
    + (t3 - 2 * t2 + t) * h * BARREL_TANGENTS[i]
    + (-2 * t3 + 3 * t2) * BARREL_KNOTS[i + 1][1]
    + (t3 - t2) * h * BARREL_TANGENTS[i + 1];
  const dyd = ((6 * t2 - 6 * t) * BARREL_KNOTS[i][1]
    + (3 * t2 - 4 * t + 1) * h * BARREL_TANGENTS[i]
    + (-6 * t2 + 6 * t) * BARREL_KNOTS[i + 1][1]
    + (3 * t2 - 2 * t) * h * BARREL_TANGENTS[i + 1]) / h;
  const slope = signed === 0 ? 0 : (signed > 0 ? dyd : -dyd);
  return { y, slope };
}

export function barrelSmoothY(az) {
  return evalBarrel(az).y;
}

/** Exact analytic slope d(barrelSmoothY)/d(az) for smooth cylindrical vertex normals. */
export function barrelSlopeAz(az) {
  return evalBarrel(az).slope;
}

/** 0.25 m quantized barrel-vault height used by the shaped collision twin. */
function barrelRoofY(pz) {
  return Math.min(HANGAR_EAVE + 7.0, Math.round(barrelSmoothY(pz) * Q) / Q);
}

// Smooth symmetric 5-segment rational-slope arch rib knots (`[dz, centerY - eave, h]`)
// concentric with the Hermite barrel roof (`rBot === barrelSmoothY`, `rTop >= hi + 1`
// everywhere so the smooth arch rib hugs the barrel vault with 0.00 m gap on BOTH
// north & south slopes and completely encloses the flush METAL web!).
const RIB_SEGMENTS = Object.freeze([
  // [dzA, dyA, dzB, dyB, h]
  [0.0, 1.0, 7.0, 4.5, 1.0],     // exact +1:2 slope (`rBot` = 44.50 -> 48.00 = barrelSmoothY!)
  [7.0, 4.5, 16.0, 7.5, 1.0],    // exact +1:3 slope (`rBot` = 48.00 -> 51.00 = barrelSmoothY!)
  [16.0, 7.375, 20.0, 7.375, 0.75], // flat crown (`rBot` = 51.00 flush on crown!)
  [20.0, 7.5, 29.0, 4.5, 1.0],   // exact -1:3 slope (`rBot` = 51.00 -> 48.00 = barrelSmoothY!)
  [29.0, 4.5, 35.0, 1.5, 1.0],   // exact -1:2 slope (`rBot` = 48.00 -> 45.00 = barrelSmoothY!)
]);

// ------------------------------------------- shared 1:1 lattice-parts lists
// Both `shapes/hq.js` (collision twin via `writeParts`) and
// `public/js/engine/mesh-pieces/sites/{frontier,redrock}-hq.js` (smooth mesh
// picture via `drawPartsSteps`) read these exact lists so picture & collision
// agree within 0.125 m (Gate G1).

function oneHqSteelParts(mirror, y = Y) {
  const ribs = [];
  const tanks = [];
  const masts = [];
  const p = (x, py, z) => pt([x, py, z], mirror);

  // 1. Arched hangar exterior steel ribs (7 barrel-concentric 5-segment arches) + west portal header
  {
    const { minX: x0, minZ: z0, maxX: x1, maxZ: z1 } = HQ_LAYOUT.hangar;
    const eave = y + 8;
    const ribStyle = { id: [METAL], mat: METAL, group: 'hangar-ribs' };
    for (let x = x0; x <= x1; x += 6) {
      for (const [dzA, dyA, dzB, dyB, h] of RIB_SEGMENTS) {
        ribs.push({
          kind: 'member',
          a: p(x + 0.5, eave + dyA, z0 + dzA),
          b: p(x + 0.5, eave + dyB, z0 + dzB),
          w: 0.5, h, up: [0, 1, 0], ...ribStyle,
        });
      }
    }
    // West mouth structural portal lintel (`x = x0, y = 50, dz = 13..22`): solid 0.5 x 1.0 m steel
    // header fusing flush into the crown arch rib (`51.00`) & sealing the mouth crown (zero sky slit),
    // with slim 0.25 x 0.25 m industrial sliding-door guide track tucked cleanly along its lower lip (`50.125`).
    ribs.push({
      kind: 'member',
      a: p(x0 + 0.5, eave + 6.5, z0 + 13),
      b: p(x0 + 0.5, eave + 6.5, z0 + 23),
      w: 0.5, h: 1.0, up: [0, 1, 0], ...ribStyle, tone: 0.94,
    });
    ribs.push({
      kind: 'member',
      a: p(x0 + 0.375, eave + 6.125, z0),
      b: p(x0 + 0.375, eave + 6.125, z1 + 1),
      w: 0.25, h: 0.25, up: [0, 1, 0], ...ribStyle, tone: 0.90,
    });
  }

  // 2. Fuel farm: 3 horizontal 12-sided cylindrical pressure tanks with proud welded steel hoops + vent standpipe
  {
    const { minX: x0, minZ: z0, maxX: x1, maxZ: z1 } = HQ_LAYOUT.fuel;
    const tx0 = x0 + 2, tx1 = x1 - 1; // covers cells x0+2 .. x1-2 (19 m long)
    for (let i = 0; i < 3; i++) {
      const tz = z0 + 3 + i * 5 + 0.5;
      tanks.push(...horizontalTankParts({
        axis: 'x',
        start: tx0,
        end: tx1,
        cy: y + 2.5,
        cz: tz,
        r: 1.25,
        bandR: 1.375,
        sides: 12,
        bandOffsets: [5, 11, 16],
        bandWidth: 0.5,
        bodyMat: PALE,
        bandMat: METAL,
        ids: [PALE, METAL],
        group: 'fuel-tanks',
        transform: (q) => pt(q, mirror),
      }));
    }
    // Vertical pressure vent standpipe (`x1-1, y+1..y+3, z1-1`, ACCENT)
    tanks.push({
      kind: 'tube',
      a: p(x1 - 0.5, y + 1, z1 - 0.5),
      b: p(x1 - 0.5, y + 4, z1 - 0.5),
      r: 0.25, sides: 8,
      id: [ACCENT], mat: ACCENT, group: 'fuel-tanks',
    });
  }

  // 3. Control tower radar mast, command bunker radio mast, motor shed H-columns & bowser, windsock, AA barrels
  {
    const mastStyle = { id: [METAL], mat: METAL, group: 'airfield-masts' };
    const accentStyle = { id: [ACCENT, PALE], mat: ACCENT, group: 'airfield-masts' };
    const barrelStyle = { id: [METAL, RUST], mat: METAL, group: 'airfield-masts', tone: 0.92 };

    // Control tower roof radar mast (`x0+5, y+19..y+24, z0+5`; ACCENT beacon at y+25 shaped as micro-beacon below)
    const t = HQ_LAYOUT.tower;
    const rx = t.minX + 5.5, rz = t.minZ + 5.5;
    masts.push({ kind: 'tube', a: p(rx, y + 19, rz), b: p(rx, y + 25, rz), r: 0.25, sides: 8, ...mastStyle });

    // Command bunker rooftop radio mast (`x0+2, y+7..y+12, z0+2`; r=0.125 centered on sub-voxel ix=1,iz=1!)
    const b = HQ_LAYOUT.bunker;
    masts.push({ kind: 'tube', a: p(b.minX + 2.375, y + 7, b.minZ + 2.375), b: p(b.minX + 2.375, y + 13, b.minZ + 2.375), r: 0.125, sides: 8, ...mastStyle });

    // Motor pool shed 4 corner steel H-columns (`y+1..y+4`) + cylindrical RUST fuel bowser tank
    const s = HQ_LAYOUT.shed;
    for (const [px, pz] of [[s.minX, s.minZ], [s.maxX, s.minZ], [s.minX, s.maxZ], [s.maxX, s.maxZ]]) {
      masts.push({ kind: 'member', a: p(px + 0.5, y + 1, pz + 0.5), b: p(px + 0.5, y + 5, pz + 0.5), w: 0.5, h: 0.5, up: [0, 0, 1], ...mastStyle });
    }
    masts.push({
      kind: 'tube',
      a: p(s.minX + 2, y + 2.0, s.minZ + 4.5),
      b: p(s.minX + 7, y + 2.0, s.minZ + 4.5),
      r: 0.875, sides: 10,
      id: [RUST], mat: RUST, group: 'airfield-masts',
    });

    // Windsock pole (`62, y+1..y+9, 214`; r=0.125 centered on sub-voxel!) + exact 1:2 windsock cone (`63..67`)
    masts.push({ kind: 'tube', a: p(62.375, y + 1, 214.375), b: p(62.375, y + 10, 214.375), r: 0.125, sides: 8, ...mastStyle });
    masts.push({ kind: 'tube', a: p(63, y + 10, 214.5), b: p(68, y + 7.5, 214.5), r: 0.25, sides: 8, ...accentStyle });

    // Two AA pit twin swivel gun barrels + mount post
    for (const aa of HQ_LAYOUT.aa) {
      masts.push({ kind: 'tube', a: p(aa.x + 0.5, y + 2, aa.z + 0.5), b: p(aa.x + 0.5, y + 3, aa.z + 0.5), r: 0.25, sides: 8, id: [RUST, METAL], mat: RUST, group: 'airfield-masts' });
      masts.push({ kind: 'tube', a: p(aa.x + 0.5, y + 2.5, aa.z + 0.5), b: p(aa.x + 3.5, y + 5.5, aa.z - 2.5), r: 0.125, sides: 6, ...barrelStyle });
      masts.push({ kind: 'tube', a: p(aa.x + 1.5, y + 2.5, aa.z + 0.5), b: p(aa.x + 4.5, y + 5.5, aa.z - 2.5), r: 0.125, sides: 6, ...barrelStyle });
    }
  }

  return { ribs, tanks, masts };
}

/**
 * Disjoint lattice-parts groups for both HQ airbases (Alpha + Bravo).
 * Each group shares zero cells with any other group so `mesh-pieces/sites/*-hq.js`
 * draws each cleanly in its own async slice.
 */
export function hqPartGroups(y = Y) {
  const alpha = oneHqSteelParts(false, y);
  const bravo = oneHqSteelParts(true, y);
  return {
    ribs: [...alpha.ribs, ...bravo.ribs],
    tanks: [...alpha.tanks, ...bravo.tanks],
    masts: [...alpha.masts, ...bravo.masts],
  };
}

export const hqParts = (y = Y) => Object.values(hqPartGroups(y)).flat();

// -------------------------------------------------- canonical micro-shapes

/** Slim aviation runway light pedestal (`METAL` cell at y = 37). */
const RUNWAY_STEM_SHAPE = (() => {
  const cells = new Uint8Array(Q ** 3);
  for (let iz = 0; iz < Q; iz++) for (let iy = 0; iy < Q; iy++) for (let ix = 0; ix < Q; ix++) {
    const base = iy === 0 && ix >= 1 && ix <= 2 && iz >= 1 && iz <= 2;
    const stem = iy > 0 && ix === 1 && iz === 1;
    if (base || stem) cells[ix + Q * (iy + Q * iz)] = METAL;
  }
  return createShape(Q, cells);
})();

/**
 * Caged runway edge beacon (`GLASS` cell at y = 38): `METAL` collar + cap
 * around a `GLASS` lantern lens (`checkWindow`-safe: METAL dominates non-glass count).
 */
const RUNWAY_BEACON_SHAPE = (() => {
  const cells = new Uint8Array(Q ** 3);
  for (let iz = 0; iz < Q; iz++) for (let iy = 0; iy < Q; iy++) for (let ix = 0; ix < Q; ix++) {
    if (ix < 1 || ix > 2 || iz < 1 || iz > 2) continue;
    cells[ix + Q * (iy + Q * iz)] = (iy === 0 || iy === 3) ? METAL : GLASS;
  }
  cells[0 + Q * (0 + Q * 1)] = METAL;
  cells[3 + Q * (0 + Q * 2)] = METAL;
  cells[1 + Q * (0 + Q * 0)] = METAL;
  cells[2 + Q * (0 + Q * 3)] = METAL;
  return createShape(Q, cells);
})();

/** Low flush helipad perimeter dome beacon (`GLASS` cell at y = 37; `checkWindow`-safe). */
const HELIPAD_BEACON_SHAPE = (() => {
  const cells = new Uint8Array(Q ** 3);
  for (let iz = 0; iz < Q; iz++) for (let iy = 0; iy < Q; iy++) for (let ix = 0; ix < Q; ix++) {
    let m = 0;
    if (iy === 0) m = (ix === 0 && (iz === 0 || iz === 3)) || (ix === 3 && (iz === 0 || iz === 3)) ? 0 : METAL;
    else if (iy === 1 && ix >= 1 && ix <= 2 && iz >= 1 && iz <= 2) m = GLASS;
    cells[ix + Q * (iy + Q * iz)] = m;
  }
  return createShape(Q, cells);
})();

/** Aviation warning beacon dome atop the control tower radar mast (`ACCENT` at y+25). */
const TOWER_BEACON_SHAPE = (() => {
  const cells = new Uint8Array(Q ** 3);
  for (let iz = 1; iz <= 2; iz++) for (let ix = 1; ix <= 2; ix++) {
    cells[ix + Q * (0 + Q * iz)] = METAL;
    cells[ix + Q * (1 + Q * iz)] = ACCENT;
    cells[ix + Q * (2 + Q * iz)] = ACCENT;
  }
  return createShape(Q, cells);
})();

/** Tapered cantilevered shed perimeter eave cell (`outMask` bits: 1=-x, 2=+x, 4=-z, 8=+z). */
const SHED_EAVE_SHAPES = new Map();
function shedEaveShape(outMask) {
  let s = SHED_EAVE_SHAPES.get(outMask);
  if (s) return s;
  const cells = new Uint8Array(Q ** 3);
  for (let iz = 0; iz < Q; iz++) for (let iy = 0; iy < Q; iy++) for (let ix = 0; ix < Q; ix++) {
    const outerX = ((outMask & 1) && ix === 0) || ((outMask & 2) && ix === Q - 1);
    const outerZ = ((outMask & 4) && iz === 0) || ((outMask & 8) && iz === Q - 1);
    const midX = ((outMask & 1) && ix <= 1) || ((outMask & 2) && ix >= Q - 2);
    const midZ = ((outMask & 4) && iz <= 1) || ((outMask & 8) && iz >= Q - 2);
    // Smooth two-step industrial fascia taper (0.5 m lip -> 0.75 m -> 1.0 m deck, dark METAL drip edge)
    if (iy === 3 && (midX || midZ)) continue;
    if (iy === 2 && (outerX || outerZ)) continue;
    cells[ix + Q * (iy + Q * iz)] = (iy === 0 && (outerX || outerZ)) ? METAL : CORRUGATED_STEEL;
  }
  s = createShape(Q, cells);
  SHED_EAVE_SHAPES.set(outMask, s);
  return s;
}

/**
 * Continuous panoramic steel-framed curtain-wall glazing stamp (`checkWindow`-safe:
 * METAL frame/mullions strictly outnumber GLASS pane sub-voxels in every role).
 * Replaces 38 boxed `framedWindow` combinations across the 4-sided control tower cab
 * + hangar workshop partition with just 12 sleek architectural curtain-wall shapes!
 */
const CURTAIN_SHAPES = new Map();
function curtainGlassShape(face, role) {
  const key = `${face}:${role}`;
  let s = CURTAIN_SHAPES.get(key);
  if (s) return s;
  const cells = new Uint8Array(Q ** 3);
  const alongX = face[1] === 'z';
  const sign = face[0] === '+' ? 1 : -1;
  for (let iz = 0; iz < Q; iz++) for (let iy = 0; iy < Q; iy++) for (let ix = 0; ix < Q; ix++) {
    // Depth from outer face (0 = outer rim, 1 = recessed glazing plane, 2..3 = interior)
    const d = alongX ? (sign > 0 ? Q - 1 - iz : iz) : (sign > 0 ? Q - 1 - ix : ix);
    const u = alongX ? ix : iz;
    const isMullion = u === 0;
    const isTop = (role === 'top' || role === 'solo') && iy === Q - 1;
    const isBot = (role === 'bot' || role === 'solo') && iy === 0;
    const isTransom = role === 'mid' && iy === 0;
    let m = 0;
    if (d === 0) {
      if (isTop || isBot) m = METAL; // flush outer sill / header drip rail
    } else if (d === 1) {
      m = (isTop || isBot || isMullion || isTransom) ? METAL : GLASS;
    } else if (d === 2) {
      if (isTop || isBot || isMullion) m = METAL; // structural inner mullion/transom rib
    }
    cells[ix + Q * (iy + Q * iz)] = m;
  }
  s = createShape(Q, cells);
  CURTAIN_SHAPES.set(key, s);
  return s;
}

function curtainWall(pass, { face, line, u0, u1, y0, y1 }) {
  const alongX = face[1] === 'z';
  for (let yy = y0; yy <= y1; yy++) {
    const role = y0 === y1 ? 'solo' : yy === y0 ? 'bot' : yy === y1 ? 'top' : 'mid';
    const shape = curtainGlassShape(face, role);
    for (let u = u0; u <= u1; u++) {
      const x = alongX ? u : line, z = alongX ? line : u;
      if (isGlassMaterial(pass.get(x, yy, z))) pass.put(x, yy, z, shape);
    }
  }
}

/** Thin 0.25 m east-gable team roundel medallion plate (uniform 0.25 m slab -> 8 shapes total). */
const ROUNDEL_SLABS = new Map();
function roundelSlab(id, attachQ) {
  const key = `${id}:${attachQ}`;
  let s = ROUNDEL_SLABS.get(key);
  if (s) return s;
  const cells = new Uint8Array(Q ** 3);
  for (let iz = 0; iz < Q; iz++) for (let iy = 0; iy < Q; iy++) {
    cells[attachQ + Q * (iy + Q * iz)] = id;
  }
  s = createShape(Q, cells);
  ROUNDEL_SLABS.set(key, s);
  return s;
}

function shapeRoundel(pass, mirror, y = Y) {
  const { maxX: x1 } = HQ_LAYOUT.hangar;
  const rc = { y: y + HQ_LAYOUT.roundel.y, z: HQ_LAYOUT.roundel.z };
  const wx = cellX(x1 + 1, mirror);
  const attachQ = mirror ? Q - 1 : 0; // quarter flush against east gable wall
  const ROUNDEL_IDS = new Set([POOL_TILE_BLUE, PALE, ACCENT, TRUCK_RED]);
  for (let z = rc.z - 6; z <= rc.z + 6; z++) {
    for (let yy = rc.y - 6; yy <= rc.y + 6; yy++) {
      const wz = cellZ(z, mirror);
      const id = pass.get(wx, yy, wz);
      if (ROUNDEL_IDS.has(id)) pass.put(wx, yy, wz, roundelSlab(id, attachQ));
    }
  }
}

// -------------------------------------------------- per-HQ shaping pass

const TOWER_WALLS = Object.freeze(new Set([PALE, CONCRETE, METAL]));

function shapeOneHq(pass, draft, mirror, theme, y = Y) {
  const cx = (x) => cellX(x, mirror);
  const cz = (z) => cellZ(z, mirror);

  // 1. Control Tower: framed cab glazing, stairwell windows, door reveal, quoins, cornice & roof fascia
  {
    const { minX: x0, minZ: z0, maxX: x1, maxZ: z1 } = HQ_LAYOUT.tower;
    const mz = (z0 + z1) >> 1;

    // 4-sided steel-framed panoramic observation cab curtain wall (`y+14..y+17 = 50..53`)
    curtainWall(pass, wallSpec('-z', z0, x0 + 1, x1 - 1, y + 14, y + 17, mirror));
    curtainWall(pass, wallSpec('+z', z1, x0 + 1, x1 - 1, y + 14, y + 17, mirror));
    curtainWall(pass, wallSpec('+x', x1, z0 + 1, z1 - 1, y + 14, y + 17, mirror));
    // West face: split around protected ladder hatch (`z = mz-1..mz+1` at `y = 50`)
    curtainWall(pass, wallSpec('-x', x0, z0 + 1, mz - 2, y + 14, y + 17, mirror));
    curtainWall(pass, wallSpec('-x', x0, mz + 2, z1 - 1, y + 14, y + 17, mirror));
    curtainWall(pass, wallSpec('-x', x0, mz - 1, mz + 1, y + 15, y + 17, mirror));

    // East stairwell windows (`y+2, y+6, y+10`, `z0+2, z0+5, z0+8`)
    for (const wy of [y + 2, y + 6, y + 10]) {
      for (let z = z0 + 2; z < z1 - 1; z += 3) {
        framedWindow(pass, draft, {
          ...wallSpec('+x', x1, z, z, wy, wy, mirror),
          frame: METAL, sill: theme.towerSill, lintel: theme.towerLintel, wallIds: TOWER_WALLS,
        });
      }
    }

    // East entrance doorway surround (`x1, y+1..y+3, mz-1..mz`)
    doorReveal(draft, pass, {
      ...wallSpec('+x', x1, mz - 1, mz, y + 1, y + 3, mirror),
      casing: theme.towerSill, wallIds: TOWER_WALLS,
    });

    // Undercut observation deck cornice (`y+13 = 49`, skipping west ladder zone `z = mz-2..mz+1`)
    const deckY = y + 13;
    corniceBand(draft, pass, { ...wallSpec('-z', z0 - 1, x0 - 1, x1 + 1, deckY, deckY, mirror), y: deckY, trim: theme.corniceTrim, wallIds: TOWER_WALLS });
    corniceBand(draft, pass, { ...wallSpec('+z', z1 + 1, x0 - 1, x1 + 1, deckY, deckY, mirror), y: deckY, trim: theme.corniceTrim, wallIds: TOWER_WALLS });
    corniceBand(draft, pass, { ...wallSpec('+x', x1 + 1, z0 - 1, z1 + 1, deckY, deckY, mirror), y: deckY, trim: theme.corniceTrim, wallIds: TOWER_WALLS });
    corniceBand(draft, pass, { ...wallSpec('-x', x0 - 1, z0 - 1, mz - 3, deckY, deckY, mirror), y: deckY, trim: theme.corniceTrim, wallIds: TOWER_WALLS });
    corniceBand(draft, pass, { ...wallSpec('-x', x0 - 1, mz + 2, z1 + 1, deckY, deckY, mirror), y: deckY, trim: theme.corniceTrim, wallIds: TOWER_WALLS });

    // Overhanging metal cab roof fascia (`y+18 = 54`, perimeter only) + mast aviation warning dome (`y+25`)
    const roofY = y + 18;
    for (const b of [
      boxOf(x0 - 1, roofY, z0 - 1, x1 + 1, roofY, z0 - 1, mirror),
      boxOf(x0 - 1, roofY, z1 + 1, x1 + 1, roofY, z1 + 1, mirror),
      boxOf(x0 - 1, roofY, z0, x0 - 1, roofY, z1, mirror),
      boxOf(x1 + 1, roofY, z0, x1 + 1, roofY, z1, mirror),
    ]) coping(pass, b, { materials: METAL, style: 'shoulder' });
    const bx = cx(x0 + 5), bz = cz(z0 + 5);
    if (pass.get(bx, y + 25, bz) === ACCENT) pass.put(bx, y + 25, bz, TOWER_BEACON_SHAPE);
  }

  // 2. Arched Aircraft Hangar: smooth curved barrel-vault roof shell, gable rims, roundel, door & workshop glass
  {
    const { minX: x0, minZ: z0, maxX: x1, maxZ: z1 } = HQ_LAYOUT.hangar;
    const eave = y + 8;

    // Smooth curved corrugated barrel-vault flanks (`dz = 0..15` and `dz = 20..34`);
    // crown rows `dz = 16..19` sit exact & flush at `y = 51.0` (`dy/dz = 0`).
    for (let z = z0; z <= z1; z++) {
      const dz = z - z0;
      if (dz >= 16 && dz <= 19) continue; // flush flat crown at y = 51.0
      const top = archTopAlpha(z);
      const prev = archTopAlpha(Math.max(z0, z - 1));
      const hi = Math.max(top, prev);
      const wz = cz(z);
      // Precompute quarter heights along this z row (all 37 x-columns share exact same profile -> tiny distinct count!).
      // Note `hq === 0` is allowed on step-entry quarters where `y = hi - 1` directly below is solid CORRUGATED_STEEL.
      const hByIz = new Uint8Array(Q);
      let allFull = true;
      for (let iz = 0; iz < Q; iz++) {
        const az = z + (mirror ? (Q - 1 - iz + 0.5) : (iz + 0.5)) / Q;
        const target = barrelRoofY(az);
        const hq = Math.max(0, Math.min(Q, Math.round((target - hi) * Q)));
        hByIz[iz] = hq;
        if (hq < Q) allFull = false;
      }
      if (allFull) continue;

      for (let x = x0; x <= x1; x++) {
        const wx = cx(x);
        const isRib = ((x - x0) % 6) === 0;
        // On descending step rows of rib columns, METAL occupies `hi` while CORRUGATED_STEEL is at `top`
        const cellY = isRib && hi > top ? top : hi;
        if (pass.get(wx, cellY, wz) !== CORRUGATED_STEEL) continue;
        if (isRib && hi > top) continue; // METAL rib sits directly at `hi`, keep supporting corrugated block solid under it

        const cells = new Uint8Array(Q ** 3);
        for (let iz = 0; iz < Q; iz++) {
          const hq = hByIz[iz];
          for (let iy = 0; iy < Q; iy++) {
            for (let ix = 0; ix < Q; ix++) {
              if (iy < hq) {
                cells[ix + Q * (iy + Q * iz)] = CORRUGATED_STEEL;
              } else if (isRib && (ix === 1 || ix === 2)) {
                // Flush 0.5 m structural steel web bridging the curved roof right up to the METAL rib above
                cells[ix + Q * (iy + Q * iz)] = METAL;
              }
            }
          }
        }
        const shape = createShape(Q, cells);
        if (shape && shapeHasMaterial(shape, CORRUGATED_STEEL)) pass.put(wx, cellY, wz, shape);
      }
    }

    // East personnel doorway surround (`x1, y+1..y+3, mid-1..mid`)
    const midZ = (z0 + z1) >> 1;
    doorReveal(draft, pass, {
      ...wallSpec('+x', x1, midZ - 1, midZ, y + 1, y + 3, mirror),
      casing: METAL, wallIds: new Set([CORRUGATED_STEEL]),
    });

    // Interior workshop workbench front glass screen (`x1-3, y+3, z0+2..z0+8`)
    curtainWall(pass, wallSpec('-x', x1 - 3, z0 + 2, z0 + 8, y + 3, y + 3, mirror));

    // Thinned circular east-gable team roundel medallion (`x1 + 1`)
    shapeRoundel(pass, mirror, y);
  }

  // 3. Fuel Farm: shouldered concrete containment bund wall coping (`y+1`)
  {
    const { minX: x0, minZ: z0, maxX: x1, maxZ: z1 } = HQ_LAYOUT.fuel;
    for (const b of [
      boxOf(x0, y + 1, z0, x1, y + 1, z0, mirror),
      boxOf(x0, y + 1, z1, x1, y + 1, z1, mirror),
      boxOf(x0, y + 1, z0 + 1, x0, y + 1, z1 - 1, mirror),
      boxOf(x1, y + 1, z0 + 1, x1, y + 1, z1 - 1, mirror),
    ]) coping(pass, b, { materials: CONCRETE, style: 'shoulder' });
  }

  // 4. Command Bunker: framed observation windows + beveled reveals, east blast door, chamfered roof brow & perimeter sandbags
  {
    const { minX: x0, minZ: z0, maxX: x1, maxZ: z1 } = HQ_LAYOUT.bunker;
    const mz = (z0 + z1) >> 1;
    // South observation windows (`z1, y+3, x = x0+2..x1-2 step 4`)
    for (let x = x0 + 2; x < x1 - 1; x += 4) {
      framedWindow(pass, draft, {
        ...wallSpec('+z', z1, x, x, y + 3, y + 3, mirror),
        frame: METAL, sill: theme.bunkerTrim, lintel: theme.bunkerTrim, wallIds: new Set([CONCRETE]),
      });
    }
    // East blast doorway reveal (`x1, y+1..y+3, mz-1..mz`)
    doorReveal(draft, pass, {
      ...wallSpec('+x', x1, mz - 1, mz, y + 1, y + 3, mirror),
      casing: METAL, wallIds: new Set([CONCRETE]),
    });
    // Chamfered concrete roof blast brow around bunker perimeter (`y+5`)
    for (const [edge, face] of [
      [[x0, z0, x1, z0], '-z'], [[x0, z1, x1, z1], '+z'],
      [[x0, z0, x0, z1], '-x'], [[x1, z0, x1, z1], '+x'],
    ]) {
      const f = faceOf(face, mirror);
      for (let x = edge[0]; x <= edge[2]; x++) {
        for (let z = edge[1]; z <= edge[3]; z++) {
          chamferEdge(draft, pass, {
            x: cx(x), y: y + 5, z: cz(z), face: f, top: true, bottom: true,
            materials: new Set([CONCRETE]),
          });
        }
      }
    }
    // Sculpted perimeter sandbag parapet (`y+6` outer ring — saves ~286 flat interior roof cells!)
    for (const b of [
      boxOf(x0 + 1, y + 6, z0 + 1, x1 - 1, y + 6, z0 + 1, mirror),
      boxOf(x0 + 1, y + 6, z1 - 1, x1 - 1, y + 6, z1 - 1, mirror),
      boxOf(x0 + 1, y + 6, z0 + 2, x0 + 1, y + 6, z1 - 2, mirror),
      boxOf(x1 - 1, y + 6, z0 + 2, x1 - 1, y + 6, z1 - 2, mirror),
    ]) courses(pass, b, { materials: BARRICADE });
  }

  // 5. Motor Pool Open Shed: tapered cantilevered perimeter fascia (sleek beveled overhang)
  {
    const s = HQ_LAYOUT.shed;
    for (let x = s.minX - 1; x <= s.maxX + 1; x++) {
      for (let z = s.minZ - 1; z <= s.maxZ + 1; z++) {
        let outMask = 0;
        if (x === s.minX - 1) outMask |= mirror ? 2 : 1;
        if (x === s.maxX + 1) outMask |= mirror ? 1 : 2;
        if (z === s.minZ - 1) outMask |= mirror ? 8 : 4;
        if (z === s.maxZ + 1) outMask |= mirror ? 4 : 8;
        if (!outMask) continue;
        const wx = cx(x), wz = cz(z);
        if (pass.get(wx, y + 5, wz) === CORRUGATED_STEEL) pass.put(wx, y + 5, wz, shedEaveShape(outMask));
      }
    }
  }

  // 6. Two AA Pits: sculpted top sandbag parapet courses (`y+2`)
  for (const aa of HQ_LAYOUT.aa) {
    courses(pass, boxOf(aa.x - 4, y + 2, aa.z - 4, aa.x + 4, y + 2, aa.z + 4, mirror), { materials: BARRICADE });
  }

  // 7. Runway & Helipad Aviation Beacons (strictly outside runway strip & helipad protection boxes)
  {
    const r = HQ_LAYOUT.runway, t = HQ_LAYOUT.tower, mz = (t.minZ + t.maxZ) >> 1;
    const rx0 = Math.floor(r.x - r.width / 2), rx1 = rx0 + r.width - 1;
    for (let z = r.z0; z < r.z1; z += 20) {
      for (const x of [rx0 - 3, rx1 + 3]) {
        if (x === t.minX - 1 && z >= mz - 1 && z <= mz + 1) continue;
        const wx = cx(x), wz = cz(z);
        if (pass.get(wx, y + 1, wz) === METAL) pass.put(wx, y + 1, wz, RUNWAY_STEM_SHAPE);
        if (isGlassMaterial(pass.get(wx, y + 2, wz))) pass.put(wx, y + 2, wz, RUNWAY_BEACON_SHAPE);
      }
    }
    for (const pad of HQ_LAYOUT.helipads) {
      const hx = Math.floor(pad.x), hz = Math.floor(pad.z);
      for (const [dx, dz] of [[pad.radius + 2, 0], [-pad.radius - 2, 0], [0, pad.radius + 2], [0, -pad.radius - 2]]) {
        const wx = cx(hx + dx), wz = cz(hz + dz);
        if (isGlassMaterial(pass.get(wx, y + 1, wz))) pass.put(wx, y + 1, wz, HELIPAD_BEACON_SHAPE);
      }
    }
  }
}

/** Shared HQ shaping entry point parameterized by biome theme (used by Frontier & Redrock). */
export function shapeHqWorld(pass, kit, theme = FRONTIER_HQ_THEME) {
  const draft = createDraft(pass);
  shapeOneHq(pass, draft, false, theme);
  shapeOneHq(pass, draft, true, theme);
  draft.commit();

  // Write the 1:1 lattice-parts collision twin (hangar arch ribs, 6 cylindrical
  // fuel tanks with hoops & standpipes, tower/bunker/windsock masts, shed H-columns
  // & fuel bowser, and AA gun barrels).
  const groups = hqPartGroups();
  writeParts(pass, groups.ribs);
  writeParts(pass, groups.tanks);
  writeParts(pass, groups.masts);
}

export function shapeSite(pass, kit) {
  shapeHqWorld(pass, kit, FRONTIER_HQ_THEME);
}
