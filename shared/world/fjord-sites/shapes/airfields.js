// Micro-shapes & 1:1 lattice-parts twin for BOTH Ironfjord HQ alpine airbases:
// Alpha (Koldvik Airbase, SITE_BOXES['alpha-hq']) and Bravo (Skarvheim Airbase,
// SITE_BOXES['bravo-hq']), authored in alpha frame and point-mirrored 180° for
// Bravo so both airbases are byte-symmetric and share canonical shape codes.
//
// Upgrades every HQ landmark at y >= 43 (never touching plateau floor y = 42,
// runways, helipads, taxiways, vehicle pads, spawns, or tower ladders):
//   - Control towers: framed recessed cab glazing (`nordicWindow`, checkWindow-safe),
//     stairwell windows, east door surround, undercut deck cornice, roof fascia,
//     and slim lattice radar mast (`airfieldParts`).
//   - Arched hangars: 7 smooth curved steel arch ribs + west portal beam
//     (`airfieldParts`), bevelled front/rear gable rims & eaves, east door surround,
//     and framed workshop glass screen.
//   - Fuel farms: 3 horizontal 12-sided cylindrical pressure tanks with steel
//     reinforcing hoops (`airfieldParts` tube twins) + shouldered bund wall coping.
//   - Command bunkers: bevelled south observation windows (`nordicWindow` + concrete
//     reveals), east blast-door surround, sandbag parapet `courses`, slim radio mast.
//   - Motor sheds, windsocks, AA pits & runway/helipad aviation beacons.
//
// Generator / shape-pass code: NEVER import `worlddata.js` or `templates.js`.

import {
  ACCENT, BARRICADE, CONCRETE, CORRUGATED_STEEL, DUST_SANDSTONE, GLASS, METAL, PALE, RUST,
} from '../../blocks.js';
import { createShape, isGlassMaterial, shapeHasMaterial } from '../../voxel-shapes.js';
import { coping, courses } from '../../shape-brushes.js';
import { writeParts } from '../../lattice-parts.js';
import { FJORD_PLAN } from '../../fjord-plan.js';
import { FJORD_HQ_LAYOUT, SITE_BOXES } from '../layout.js';
import {
  createDraft, corniceBand, doorReveal, nordicWindow, wallCell, wallQ,
} from './shared.js';

export const ENABLED = true;
export const SITE = 'airfields';

const { sx: SX, sz: SZ } = FJORD_PLAN.dimensions;
const Y = FJORD_PLAN.heights.hqPlateau; // 42
const Q = 4;
const SNAP = 0.125;
const snap = (v) => Math.round(v / SNAP) * SNAP + 0;

/** Individual non-overlapping Alpha & Bravo HQ footprints (y >= 43 only). */
export const HQ_BOXES = Object.freeze([
  Object.freeze({ ...SITE_BOXES['alpha-hq'], y0: Y + 1 }),
  Object.freeze({ ...SITE_BOXES['bravo-hq'], y0: Y + 1 }),
]);

/** Enclosing site box covering both Alpha and Bravo HQ airbases (`y >= 43`). */
export const BOX = Object.freeze({
  x0: Math.min(SITE_BOXES['alpha-hq'].x0, SITE_BOXES['bravo-hq'].x0),
  y0: Y + 1,
  z0: Math.min(SITE_BOXES['alpha-hq'].z0, SITE_BOXES['bravo-hq'].z0),
  x1: Math.max(SITE_BOXES['alpha-hq'].x1, SITE_BOXES['bravo-hq'].x1),
  y1: Math.max(SITE_BOXES['alpha-hq'].y1, SITE_BOXES['bravo-hq'].y1),
  z1: Math.max(SITE_BOXES['alpha-hq'].z1, SITE_BOXES['bravo-hq'].z1),
});

// ------------------------------------------------------ 180° mirror transforms

const FLIP_FACE = Object.freeze({ '-x': '+x', '+x': '-x', '-z': '+z', '+z': '-z' });

/** Cell coordinate in alpha frame -> world cell (identity or 180° point mirror). */
const cellX = (x, mirror) => (mirror ? SX - 1 - x : x);
const cellZ = (z, mirror) => (mirror ? SZ - 1 - z : z);
const pt = (p, mirror) => (mirror ? [snap(SX - p[0]), snap(p[1]), snap(SZ - p[2])] : [snap(p[0]), snap(p[1]), snap(p[2])]);
const faceOf = (face, mirror) => (mirror ? FLIP_FACE[face] : face);

function boxOf(x0, y0, z0, x1, y1, z1, mirror) {
  const ax = cellX(x0, mirror), bx = cellX(x1, mirror);
  const az = cellZ(z0, mirror), bz = cellZ(z1, mirror);
  return [Math.min(ax, bx), y0, Math.min(az, bz), Math.max(ax, bx), y1, Math.max(az, bz)];
}

/** Map an alpha-frame wall window/door spec into world coordinates. */
function wallSpec(face, line, u0, u1, y0, y1, mirror) {
  const f = faceOf(face, mirror);
  if (face[1] === 'z') {
    const a = cellX(u0, mirror), b = cellX(u1, mirror);
    return { face: f, line: cellZ(line, mirror), u0: Math.min(a, b), u1: Math.max(a, b), y0, y1 };
  }
  const a = cellZ(u0, mirror), b = cellZ(u1, mirror);
  return { face: f, line: cellX(line, mirror), u0: Math.min(a, b), u1: Math.max(a, b), y0, y1 };
}

// ------------------------------------------- shared 1:1 lattice-parts lists
// Both `shapes/airfields.js` (collision twin via `writeParts`) and
// `public/js/engine/mesh-pieces/sites/fjord-airfields.js` (smooth picture via
// `drawPartsSteps`) read these exact lists so picture and collision never drift.

function hqSteelParts(mirror, layout = FJORD_HQ_LAYOUT, y = Y) {
  const ribs = [];
  const tanks = [];
  const masts = [];
  const p = (x, py, z) => pt([x, py, z], mirror);

  // 1. Arched hangar exterior steel ribs (7 curved arches) + west doorway portal header
  {
    const { minX: x0, minZ: z0, maxX: x1, maxZ: z1 } = layout.hangar;
    const eave = y + 8, span = z1 - z0;
    const archTop = (z) => eave + Math.round(6 * Math.sin(Math.PI * (z - z0) / span));
    const ribStyle = { id: [METAL], mat: METAL, group: 'hangar-ribs' };
    for (let x = x0; x <= x1; x += 6) {
      // Merge consecutive segments with equal slope `dy` into single continuous bars (cleaner mesh + fewer tris!)
      let zStart = z0;
      while (zStart < z1) {
        const dy = archTop(zStart + 1) - archTop(zStart);
        let zEnd = zStart + 1;
        while (zEnd < z1 && archTop(zEnd + 1) - archTop(zEnd) === dy) zEnd++;
        const aZ = zStart === z0 ? z0 + 0.125 : zStart + 0.5;
        const bZ = zEnd === z1 ? z1 + 0.875 : zEnd + 0.5;
        ribs.push({
          kind: 'member',
          a: p(x + 0.5, archTop(zStart) + 1.5, aZ),
          b: p(x + 0.5, archTop(zEnd) + 1.5, bZ),
          w: 0.5, h: 0.5, up: [1, 0, 0], ...ribStyle,
        });
        zStart = zEnd;
      }
    }
    // Overhead west doorway portal beam (`x = x0, y = eave + 6, z = z0..z1`)
    ribs.push({
      kind: 'member', a: p(x0 + 0.5, eave + 6.5, z0), b: p(x0 + 0.5, eave + 6.5, z1 + 1),
      w: 0.5, h: 0.5, up: [0, 1, 0], ...ribStyle, tone: 0.94,
    });
  }

  // 2. Fuel farm: 3 horizontal 12-sided cylindrical pressure vessels with welded steel hoop bands
  {
    const { minX: x0, minZ: z0, maxX: x1 } = layout.fuel;
    const tx0 = x0 + 2, tx1 = x1 - 1; // covers cells x0+2 .. x1-2 (19 m long)
    const tankStyle = { id: [PALE, METAL], mat: PALE, group: 'fuel-tanks' };
    const bandStyle = { id: [PALE, METAL], mat: METAL, group: 'fuel-tanks', tone: 0.9 };
    // Split each tank cleanly at 3 reinforcing steel hoop rings (zero coplanar overlap!)
    const splits = [tx0, tx0 + 5, tx0 + 5.5, tx0 + 11, tx0 + 11.5, tx0 + 16, tx0 + 16.5, tx1];
    for (let i = 0; i < 3; i++) {
      const tz = z0 + 3 + i * 5 + 0.5;
      const cy = y + 2.5;
      for (let s = 0; s + 1 < splits.length; s++) {
        const isBand = (s & 1) === 1;
        tanks.push({
          kind: 'tube',
          a: p(splits[s], cy, tz),
          b: p(splits[s + 1], cy, tz),
          r: 1.5,
          sides: 12,
          ...(isBand ? bandStyle : tankStyle),
        });
      }
    }
  }

  // 3. Control tower radar mast, command bunker radio mast, motor shed steel columns, windsock & AA barrels
  {
    const mastStyle = { id: [METAL], mat: METAL, group: 'airfield-masts' };
    const accentStyle = { id: [ACCENT, PALE], mat: ACCENT, group: 'airfield-masts' };
    const barrelStyle = { id: [METAL, RUST], mat: METAL, group: 'airfield-masts', tone: 0.92 };

    // Control tower roof radar mast (`x0+5, y+19..y+25, z0+5`)
    const t = layout.tower;
    const rx = t.minX + 5.5, rz = t.minZ + 5.5;
    masts.push({ kind: 'tube', a: p(rx, y + 19, rz), b: p(rx, y + 25, rz), r: 0.25, sides: 8, ...mastStyle });
    masts.push({ kind: 'tube', a: p(rx, y + 25, rz), b: p(rx, y + 26, rz), r: 0.375, sides: 8, ...accentStyle });

    // Command bunker rooftop radio mast (`x0+2, y+7..y+12, z0+2`)
    const b = layout.bunker;
    masts.push({ kind: 'tube', a: p(b.minX + 2.5, y + 7, b.minZ + 2.5), b: p(b.minX + 2.5, y + 13, b.minZ + 2.5), r: 0.125, sides: 8, ...mastStyle });

    // Motor pool shed 4 corner steel H-columns (`y+1..y+4`)
    const s = layout.shed;
    for (const [px, pz] of [[s.minX, s.minZ], [s.maxX, s.minZ], [s.minX, s.maxZ], [s.maxX, s.maxZ]]) {
      masts.push({ kind: 'member', a: p(px + 0.5, y + 1, pz + 0.5), b: p(px + 0.5, y + 5, pz + 0.5), w: 0.5, h: 0.5, up: [0, 0, 1], ...mastStyle });
    }

    // Windsock pole (`y+1..y+9`) + tapering striped windsock cone
    if (layout.windsock) {
      const ws = layout.windsock;
      masts.push({ kind: 'tube', a: p(ws.x + 0.5, y + 1, ws.z + 0.5), b: p(ws.x + 0.5, y + 10, ws.z + 0.5), r: 0.125, sides: 8, ...mastStyle });
      masts.push({ kind: 'tube', a: p(ws.x + 1, y + 9.5, ws.z + 0.5), b: p(ws.x + 4, y + 8.5, ws.z + 0.5), r: 0.375, sides: 8, ...accentStyle });
      masts.push({ kind: 'tube', a: p(ws.x + 4, y + 8.5, ws.z + 0.5), b: p(ws.x + 6, y + 7.5, ws.z + 0.5), r: 0.25, sides: 8, id: [PALE, ACCENT], mat: PALE, group: 'airfield-masts' });
    }

    // Two AA pit twin swivel gun barrels + mount post
    for (const aa of layout.aa) {
      masts.push({ kind: 'tube', a: p(aa.x + 0.5, y + 2, aa.z + 0.5), b: p(aa.x + 0.5, y + 3, aa.z + 0.5), r: 0.25, sides: 8, id: [RUST, METAL], mat: RUST, group: 'airfield-masts' });
      masts.push({ kind: 'tube', a: p(aa.x + 0.5, y + 2.5, aa.z + 0.5), b: p(aa.x + 3.5, y + 5.5, aa.z - 2.5), r: 0.125, sides: 6, ...barrelStyle });
      masts.push({ kind: 'tube', a: p(aa.x + 1.5, y + 2.5, aa.z + 0.5), b: p(aa.x + 4.5, y + 5.5, aa.z - 2.5), r: 0.125, sides: 6, ...barrelStyle });
    }
  }

  return { ribs, tanks, masts };
}

/**
 * All lattice-parts lists for both Ironfjord HQ airbases (disjoint groups that
 * share no cell, so `mesh-pieces/sites/fjord-airfields.js` can draw each group
 * cleanly in its own async yield slice).
 */
export function airfieldPartGroups(layout = FJORD_HQ_LAYOUT, y = Y) {
  const alpha = hqSteelParts(false, layout, y);
  const bravo = hqSteelParts(true, layout, y);
  return {
    ribs: [...alpha.ribs, ...bravo.ribs],
    tanks: [...alpha.tanks, ...bravo.tanks],
    masts: [...alpha.masts, ...bravo.masts],
  };
}

/** Flat parts list written as the collision twin. */
export const airfieldParts = (layout = FJORD_HQ_LAYOUT, y = Y) => Object.values(airfieldPartGroups(layout, y)).flat();

// -------------------------------------------------- canonical micro-shapes

/** Slim aviation runway light pedestal (`METAL` cell at y = 43). */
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
 * Caged runway edge beacon (`GLASS` cell at y = 44): `METAL` collar + guard
 * frame + cap around a `GLASS` lantern lens (100% checkWindow-safe: holds both
 * GLASS and METAL with METAL as primary material!).
 */
const RUNWAY_BEACON_SHAPE = (() => {
  const cells = new Uint8Array(Q ** 3);
  for (let iz = 0; iz < Q; iz++) for (let iy = 0; iy < Q; iy++) for (let ix = 0; ix < Q; ix++) {
    if (ix < 1 || ix > 2 || iz < 1 || iz > 2) continue;
    let m = 0;
    if (iy === 0 || iy === 3) m = METAL;
    else if (iy === 1 || iy === 2) m = GLASS;
    cells[ix + Q * (iy + Q * iz)] = m;
  }
  // Add 4 outer collar tabs on iy = 0 so METAL clearly dominates non-glass count (12 METAL, 8 GLASS)
  cells[0 + Q * (0 + Q * 1)] = METAL;
  cells[3 + Q * (0 + Q * 2)] = METAL;
  cells[1 + Q * (0 + Q * 0)] = METAL;
  cells[2 + Q * (0 + Q * 3)] = METAL;
  return createShape(Q, cells);
})();

/** Low flush helipad perimeter dome beacon (`GLASS` cell at y = 43; checkWindow-safe!). */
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

/** Framed interior workshop glass partition cell (`GLASS` at y+3; checkWindow-safe!). */
const WORKSHOP_GLASS_SHAPE = (() => {
  const cells = new Uint8Array(Q ** 3);
  for (let iz = 0; iz < Q; iz++) for (let iy = 0; iy < Q; iy++) for (let ix = 0; ix < Q; ix++) {
    const edge = iy === 0 || iy === Q - 1 || ((ix === 0 || ix === Q - 1) && (iz === 0 || iz === Q - 1));
    if (edge) cells[ix + Q * (iy + Q * iz)] = METAL;
    else if (ix === 1 || ix === 2 || iz === 1 || iz === 2) cells[ix + Q * (iy + Q * iz)] = GLASS;
  }
  return createShape(Q, cells);
})();

/** Sleek 0.5 m corrugated motor-shed roof deck sitting flush on posts/wall (with optional top standing-seam rib). */
function shedDeckShape(rib) {
  const cells = new Uint8Array(Q ** 3);
  for (let iz = 0; iz < Q; iz++) for (let iy = 0; iy < Q; iy++) for (let ix = 0; ix < Q; ix++) {
    if (iy === 0 || iy === 1) cells[ix + Q * (iy + Q * iz)] = CORRUGATED_STEEL;
    else if (rib && iy === 2 && (ix === 1 || ix === 2)) cells[ix + Q * (iy + Q * iz)] = METAL;
  }
  return createShape(Q, cells);
}
const SHED_DECK_PLAIN = shedDeckShape(false);
const SHED_DECK_RIB = shedDeckShape(true);

/** Tapered cantilevered shed eave cell: `outMask` bits 1(-x), 2(+x), 4(-z), 8(+z) mark open outer edge(s). */
const SHED_EAVE_SHAPES = new Map();
function shedEaveShape(outMask) {
  let s = SHED_EAVE_SHAPES.get(outMask);
  if (s) return s;
  const cells = new Uint8Array(Q ** 3);
  for (let iz = 0; iz < Q; iz++) for (let iy = 0; iy <= 1; iy++) for (let ix = 0; ix < Q; ix++) {
    const outerX = ((outMask & 1) && ix === 0) || ((outMask & 2) && ix === Q - 1);
    const outerZ = ((outMask & 4) && iz === 0) || ((outMask & 8) && iz === Q - 1);
    if (iy === 1 && (outerX || outerZ)) continue; // 0.25 m top fascia bevel on cantilevered lip
    cells[ix + Q * (iy + Q * iz)] = iy === 0 && (outerX || outerZ) ? METAL : CORRUGATED_STEEL;
  }
  s = createShape(Q, cells);
  SHED_EAVE_SHAPES.set(outMask, s);
  return s;
}

// -------------------------------------------------- per-HQ shaping pass

const TOWER_WALLS = Object.freeze(new Set([PALE, CONCRETE, METAL]));

function shapeOneHq(pass, draft, mirror, layout = FJORD_HQ_LAYOUT, y = Y) {
  const cx = (x) => cellX(x, mirror);
  const cz = (z) => cellZ(z, mirror);

  // 1. Control Tower: framed observation cab glazing, stairwell windows, door reveal, cornice & fascia
  {
    const { minX: x0, minZ: z0, maxX: x1, maxZ: z1 } = layout.tower;
    const mz = (z0 + z1) >> 1;

    // 4-sided observation cab glazing (y+14..y+17 = 56..59)
    // North, South, East faces: full cab span
    nordicWindow(pass, null, { ...wallSpec('-z', z0, x0 + 1, x1 - 1, y + 14, y + 17, mirror), frame: METAL, sill: CONCRETE });
    nordicWindow(pass, null, { ...wallSpec('+z', z1, x0 + 1, x1 - 1, y + 14, y + 17, mirror), frame: METAL, sill: CONCRETE });
    nordicWindow(pass, null, { ...wallSpec('+x', x1, z0 + 1, z1 - 1, y + 14, y + 17, mirror), frame: METAL, sill: CONCRETE });
    // West face: split around ladder hatch (`z = mz-1..mz+1` at `y = 56` stays untouched inside ladder box!)
    nordicWindow(pass, null, { ...wallSpec('-x', x0, z0 + 1, mz - 2, y + 14, y + 17, mirror), frame: METAL, sill: CONCRETE });
    nordicWindow(pass, null, { ...wallSpec('-x', x0, mz + 2, z1 - 1, y + 14, y + 17, mirror), frame: METAL, sill: CONCRETE });
    nordicWindow(pass, null, { ...wallSpec('-x', x0, mz - 1, mz + 1, y + 15, y + 17, mirror), frame: METAL, sill: METAL });

    // East stairwell windows (`y+2, y+6, y+10`, `z0+2, z0+5, z0+8`)
    for (const wy of [y + 2, y + 6, y + 10]) {
      for (let z = z0 + 2; z < z1 - 1; z += 3) {
        nordicWindow(pass, draft, {
          ...wallSpec('+x', x1, z, z, wy, wy, mirror),
          frame: METAL, sill: DUST_SANDSTONE, lintel: DUST_SANDSTONE, wallIds: TOWER_WALLS,
        });
      }
    }

    // East doorway surround (`x1, y+1..y+3, mz-1..mz`)
    doorReveal(draft, pass, {
      ...wallSpec('+x', x1, mz - 1, mz, y + 1, y + 3, mirror),
      casing: CONCRETE, wallIds: TOWER_WALLS,
    });

    // Undercut concrete observation deck cornice (`y+13 = 55`, skipping west ladder zone `z = mz-2..mz+1` for Alpha & Bravo parity)
    const deckY = y + 13;
    corniceBand(draft, pass, { ...wallSpec('-z', z0 - 1, x0 - 1, x1 + 1, deckY, deckY, mirror), y: deckY, trim: PALE, wallIds: TOWER_WALLS });
    corniceBand(draft, pass, { ...wallSpec('+z', z1 + 1, x0 - 1, x1 + 1, deckY, deckY, mirror), y: deckY, trim: PALE, wallIds: TOWER_WALLS });
    corniceBand(draft, pass, { ...wallSpec('+x', x1 + 1, z0 - 1, z1 + 1, deckY, deckY, mirror), y: deckY, trim: PALE, wallIds: TOWER_WALLS });
    corniceBand(draft, pass, { ...wallSpec('-x', x0 - 1, z0 - 1, mz - 3, deckY, deckY, mirror), y: deckY, trim: PALE, wallIds: TOWER_WALLS });
    corniceBand(draft, pass, { ...wallSpec('-x', x0 - 1, mz + 2, z1 + 1, deckY, deckY, mirror), y: deckY, trim: PALE, wallIds: TOWER_WALLS });

    // Overhanging metal cab roof fascia (`y+18 = 60`, perimeter only)
    const roofY = y + 18;
    for (const b of [
      boxOf(x0 - 1, roofY, z0 - 1, x1 + 1, roofY, z0 - 1, mirror),
      boxOf(x0 - 1, roofY, z1 + 1, x1 + 1, roofY, z1 + 1, mirror),
      boxOf(x0 - 1, roofY, z0, x0 - 1, roofY, z1, mirror),
      boxOf(x1 + 1, roofY, z0, x1 + 1, roofY, z1, mirror),
    ]) coping(pass, b, { materials: METAL, style: 'shoulder' });
  }

  // 2. Arched Aircraft Hangar: bevelled front/back gable rims, eave trims, east door & workshop glazing
  {
    const { minX: x0, minZ: z0, maxX: x1, maxZ: z1 } = layout.hangar;
    const eave = y + 8, span = z1 - z0;
    const archTop = (z) => eave + Math.round(6 * Math.sin(Math.PI * (z - z0) / span));

    // Chamfered outer top edge of front (`x0`) and rear (`x1`) corrugated arch gables (where no METAL rib sits on top)
    for (const [gx, outFace] of [[x0, '-x'], [x1, '+x']]) {
      const f = faceOf(outFace, mirror);
      for (let z = z0 + 1; z < z1; z++) {
        const ty = archTop(z);
        const wx = cx(gx), wz = cz(z);
        if (pass.get(wx, ty, wz) !== CORRUGATED_STEEL) continue;
        // Bevel outer upper corner for crisp sheet-metal fascia
        draft.paint(wx, ty, wz, (ix, iy, iz) => {
          const [, d] = wallQ(f, ix, iz);
          return d === 0 && iy === Q - 1 ? 0 : undefined;
        });
      }
    }
    // North & south eave fascia bevels (`z0` & `z1` at `eave`)
    for (const [ez, outFace] of [[z0, '-z'], [z1, '+z']]) {
      const f = faceOf(outFace, mirror);
      for (let x = x0 + 1; x < x1; x++) {
        if ((x - x0) % 6 === 0) continue; // rib sits directly above every 6 m
        const wx = cx(x), wz = cz(ez);
        if (pass.get(wx, eave, wz) !== CORRUGATED_STEEL) continue;
        draft.paint(wx, eave, wz, (ix, iy, iz) => {
          const [, d] = wallQ(f, ix, iz);
          return d === 0 && iy === Q - 1 ? 0 : undefined;
        });
      }
    }

    // East personnel doorway surround (`x1, y+1..y+3, mid-1..mid`)
    const midZ = (z0 + z1) >> 1;
    doorReveal(draft, pass, {
      ...wallSpec('+x', x1, midZ - 1, midZ, y + 1, y + 3, mirror),
      casing: METAL, wallIds: new Set([CORRUGATED_STEEL]),
    });

    // Interior workshop workbench glass screen (`x1-3..x1-1, y+3, z0+2..z0+8`)
    nordicWindow(pass, null, {
      ...wallSpec('-x', x1 - 3, z0 + 2, z0 + 8, y + 3, y + 3, mirror),
      frame: METAL, sill: METAL,
    });
    for (let x = x1 - 2; x <= x1 - 1; x++) {
      for (let z = z0 + 2; z <= z0 + 8; z++) {
        const wx = cx(x), wz = cz(z);
        if (isGlassMaterial(pass.get(wx, y + 3, wz))) pass.put(wx, y + 3, wz, WORKSHOP_GLASS_SHAPE);
      }
    }
  }

  // 3. Fuel Farm: shouldered concrete containment bund wall coping (`y+1`)
  {
    const { minX: x0, minZ: z0, maxX: x1, maxZ: z1 } = layout.fuel;
    for (const b of [
      boxOf(x0, y + 1, z0, x1, y + 1, z0, mirror),
      boxOf(x0, y + 1, z1, x1, y + 1, z1, mirror),
      boxOf(x0, y + 1, z0 + 1, x0, y + 1, z1 - 1, mirror),
      boxOf(x1, y + 1, z0 + 1, x1, y + 1, z1 - 1, mirror),
    ]) coping(pass, b, { materials: CONCRETE, style: 'shoulder' });
  }

  // 4. Command Bunker: framed observation slits + concrete lintel/sill reveals, east door, beveled roof cap & sandbag parapet
  {
    const { minX: x0, minZ: z0, maxX: x1, maxZ: z1 } = layout.bunker;
    const mz = (z0 + z1) >> 1;
    // South observation windows (`z1, y+3, x = x0+2..x1-2 step 4`)
    for (let x = x0 + 2; x < x1 - 1; x += 4) {
      nordicWindow(pass, draft, {
        ...wallSpec('+z', z1, x, x, y + 3, y + 3, mirror),
        frame: METAL, sill: CONCRETE, lintel: CONCRETE, wallIds: new Set([CONCRETE]),
      });
    }
    // East blast doorway reveal (`x1, y+1..y+3, mz-1..mz`)
    doorReveal(draft, pass, {
      ...wallSpec('+x', x1, mz - 1, mz, y + 1, y + 3, mirror),
      casing: METAL, wallIds: new Set([CONCRETE]),
    });
    // Beveled concrete roof cap cornice around bunker perimeter (`y+5`)
    for (const [edge, face] of [
      [[x0, z0, x1, z0], '-z'], [[x0, z1, x1, z1], '+z'],
      [[x0, z0, x0, z1], '-x'], [[x1, z0, x1, z1], '+x'],
    ]) {
      const f = faceOf(face, mirror);
      for (let x = edge[0]; x <= edge[2]; x++) {
        for (let z = edge[1]; z <= edge[3]; z++) {
          const wx = cx(x), wz = cz(z);
          if (pass.get(wx, y + 5, wz) !== CONCRETE) continue;
          draft.paint(wx, y + 5, wz, (ix, iy, iz) => {
            const [, d] = wallQ(f, ix, iz);
            return d === 0 && (iy === 0 || iy === Q - 1) ? 0 : undefined;
          });
        }
      }
    }
    // Full rooftop sandbag parapet (`y+6`, rounds every BARRICADE cell on the roof)
    courses(pass, boxOf(x0 + 1, y + 6, z0 + 1, x1 - 1, y + 6, z1 - 1, mirror), { materials: BARRICADE });
  }

  // 5. Motor Pool Open Shed: sleek 0.5 m cantilevered corrugated canopy roof with underside steel purlins & tapered eaves
  {
    const s = layout.shed;
    for (let x = s.minX - 1; x <= s.maxX + 1; x++) {
      for (let z = s.minZ - 1; z <= s.maxZ + 1; z++) {
        const wx = cx(x), wz = cz(z);
        if (pass.get(wx, y + 5, wz) !== CORRUGATED_STEEL) continue;
        let outMask = 0;
        if (x === s.minX - 1) outMask |= mirror ? 2 : 1;
        if (x === s.maxX + 1) outMask |= mirror ? 1 : 2;
        if (z === s.minZ - 1) outMask |= mirror ? 8 : 4;
        if (z === s.maxZ + 1) outMask |= mirror ? 4 : 8;
        if (outMask) {
          pass.put(wx, y + 5, wz, shedEaveShape(outMask));
        } else {
          const rib = ((x - s.minX) % 3) === 0;
          pass.put(wx, y + 5, wz, rib ? SHED_DECK_RIB : SHED_DECK_PLAIN);
        }
      }
    }
  }

  // 6. Two AA Pits: sculpted sandbag courses (`y+1..y+2` full height)
  for (const aa of layout.aa) {
    courses(pass, boxOf(aa.x - 4, y + 1, aa.z - 4, aa.x + 4, y + 2, aa.z + 4, mirror), { materials: BARRICADE });
  }

  // 7. Runway & Helipad Aviation Beacons (strictly outside runway strip & AIR_PAD_RADIUS!)
  {
    const r = layout.runway, t = layout.tower, mz = (t.minZ + t.maxZ) >> 1;
    const rx0 = Math.floor(r.x - r.width / 2), rx1 = rx0 + r.width - 1;
    const startZ = Math.floor(r.takeoffStartZ);
    for (let z = r.z0; z < r.z1; z += 20) {
      for (const x of [rx0 - 3, rx1 + 3]) {
        if (x === rx1 + 3 && Math.abs(z - startZ) <= 1) continue;
        if (x === t.minX - 1 && z >= mz - 1 && z <= mz + 1) continue;
        const wx = cx(x), wz = cz(z);
        if (pass.get(wx, y + 1, wz) === METAL) pass.put(wx, y + 1, wz, RUNWAY_STEM_SHAPE);
        if (isGlassMaterial(pass.get(wx, y + 2, wz))) pass.put(wx, y + 2, wz, RUNWAY_BEACON_SHAPE);
      }
    }
    for (const pad of layout.helipads) {
      const hx = Math.floor(pad.x), hz = Math.floor(pad.z);
      for (const [dx, dz] of [[pad.radius + 2, 0], [-pad.radius - 2, 0], [0, pad.radius + 2], [0, -pad.radius - 2]]) {
        const wx = cx(hx + dx), wz = cz(hz + dz);
        if (isGlassMaterial(pass.get(wx, y + 1, wz))) pass.put(wx, y + 1, wz, HELIPAD_BEACON_SHAPE);
      }
    }
  }
}

export function shapeSite(pass, kit) {
  const draft = createDraft(pass);
  shapeOneHq(pass, draft, false);
  shapeOneHq(pass, draft, true);
  draft.commit();

  // Write the 1:1 lattice-parts collision twin (hangar arch ribs, 6 cylindrical
  // fuel tanks with hoops, tower/bunker/windsock masts, shed columns & AA barrels).
  const groups = airfieldPartGroups();
  writeParts(pass, groups.ribs);
  writeParts(pass, groups.tanks);
  writeParts(pass, groups.masts);
}
