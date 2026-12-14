// Ironfjord's six intermediate non-flag tactical combat pockets (the Fjord twin
// of frontier-sites/locations.js & redrock-sites/locations.js). Each pocket
// stays strictly inside its non-overlapping SITE_BOXES[id], keeps all 17 roads
// unobstructed (with >= 6 m vertical clearance through Avalanche Gallery),
// builds every landmark in FJORD_LOCATIONS, and guarantees 0 structural pins:
//
//   1. warden-depot      (200..278, 472..552, y=34)  — West forward supply & fuel depot (hosts `depot-w`)
//   2. krag-depot        (746..824, 472..552, y=34)  — East armored supply & fuel depot (hosts `depot`)
//   3. skald-crossing    (350..402, 472..552, y=28)  — West Citadel bridgehead pillboxes & watchtower
//   4. avalanche-gallery (622..674, 472..552, y=30)  — East Citadel bridgehead alpine snow-shed tunnel
//   5. rime-quarry       (160..214, 298..366, y=36)  — NW terraced granite quarry & steel rock-crusher
//   6. pylon-ridge       (814..864, 660..726, y=42)  — SE alpine cableway pylon, Falu-red cabin & overlook
//
// Generator code: NEVER import `worlddata.js` or `templates.js`.

import {
  AIR, ACCENT, BARRICADE, BB_SAND, BUS_YELLOW, COBBLE_WALL, CONCRETE, CORRUGATED_STEEL,
  DUST_CRATE, DUST_ROCK, DUST_SANDSTONE, DUST_WOOD, GLASS, GRAVEL, MC_GLOWSTONE,
  METAL, PALE, PLANK, ROOF, ROOFLIGHT, RUST, SAND, SOOT_BRICK, STONE,
  TEAL_SIDING, TIMBER, TRUCK_RED, WHITE_PLASTER, YELLOW_SIDING,
} from '../blocks.js';
import { SITE_BOXES } from '../fjord-terrain.js';
import { FJORD_LOCATIONS } from './layout.js';
import {
  FJORD_PALETTE, nordicBuilding, concreteBunker, trussScaffold, snowDrift, seededRandom,
} from './kit.js';
import {
  groundWall, sandbagLine, snowBerm, timberFence, czechHedgehog, concreteBarrier,
  graniteBoulder, shippingContainer, timberStack, supplyCrates, fuelTankHoriz,
  transformerRack, cablePylon, arcticTruck, wreckTruck, sandbagNest, checkpointGate,
  furnishBunk, furnishWorkbench, furnishConsole, furnishFurnaceHearth, furnishTable,
  furnishCrateShelf, paintedRing,
} from './props.js';

const box = (x0, y0, z0, x1, y1, z1) => Object.freeze({ x0, y0, z0, x1, y1, z1 });

const landmarkOf = (id) => FJORD_LOCATIONS.find((l) => l.id === id)?.landmark ?? null;

// --------------------------------------------------- forward service depot specs

// Exact horizontal fuel tank pool at Warden Depot (west, `depot-w`) and upright
// cylindrical fuel tank pool at Krag Depot (east, `depot`). Every tank keeps
// solid `PALE` at `(Math.floor(t.x), t.y0 + 2..t.y0 + 6, Math.floor(t.z))` so
// DepotController & `conquest-map-event-depot-test` match 1:1.
const WARDEN_TANKS = Object.freeze([
  Object.freeze({
    id: 'tank-nw', shape: 'horiz', x: 210.5, z: 528.5, y0: 34, length: 9, r: 2.4,
    box: box(206, 35, 526, 214, 41, 530),
  }),
  Object.freeze({
    id: 'tank-ne', shape: 'horiz', x: 222.5, z: 528.5, y0: 34, length: 9, r: 2.4,
    box: box(218, 35, 526, 226, 41, 530),
  }),
  Object.freeze({
    id: 'tank-s', shape: 'horiz', x: 216.5, z: 539.5, y0: 34, length: 11, r: 2.4,
    box: box(211, 35, 537, 221, 41, 541),
  }),
]);

const KRAG_TANKS = Object.freeze([
  Object.freeze({
    id: 'tank-w', shape: 'upright', x: 802.5, z: 483.5, y0: 35, r: 3.8,
    box: box(798, 36, 479, 806, 42, 487),
  }),
  Object.freeze({
    id: 'tank-e', shape: 'upright', x: 814.5, z: 483.5, y0: 35, r: 3.8,
    box: box(810, 36, 479, 818, 42, 487),
  }),
  Object.freeze({
    id: 'tank-s', shape: 'upright', x: 808.5, z: 495.5, y0: 35, r: 3.8,
    box: box(804, 36, 491, 812, 42, 499),
  }),
]);

const WARDEN_DEPOT_SPEC = Object.freeze({
  id: 'depot-w',
  siteId: 'warden-depot',
  side: 'west',
  name: 'WARDEN DEPOT',
  flag: 'A',
  center: Object.freeze({ x: 236, y: 34, z: 512 }),
  pump: Object.freeze({ x: 217.5, y: 34, z: 495.5 }),
  anchor: Object.freeze({ x: 216.5, y: 35, z: 532.5 }),
  padBox: box(206, 34, 488, 226, 42, 503),
  canopy: Object.freeze({ x: 217, z: 494, r: 6 }),
  bund: Object.freeze({ x0: 203, z0: 522, x1: 229, z1: 548 }),
  road: Object.freeze({ shape: 'box', x0: 206, z0: 506, x1: 230, z1: 518 }),
  wreck: Object.freeze([
    Object.freeze({ id: 'canopy', x0: 209, y0: 34, z0: 488, x1: 225, y1: 42, z1: 500 }),
    Object.freeze({ id: 'pipes', x0: 215, y0: 34, z0: 519, x1: 217, y1: 41, z1: 526 }),
  ]),
  tanks: WARDEN_TANKS,
  fuelBoxes: Object.freeze(WARDEN_TANKS.map((t) => t.box)),
  crateBoxes: Object.freeze([
    box(250, 35, 480, 260, 39, 488),
    box(263, 35, 480, 273, 39, 488),
  ]),
});

const KRAG_DEPOT_SPEC = Object.freeze({
  id: 'depot',
  siteId: 'krag-depot',
  side: 'east',
  name: 'KRAG DEPOT',
  flag: 'G',
  center: Object.freeze({ x: 788, y: 34, z: 512 }),
  pump: Object.freeze({ x: 808.5, y: 34, z: 528.5 }),
  anchor: Object.freeze({ x: 808.5, y: 36, z: 488.5 }),
  padBox: box(800, 34, 521, 816, 42, 535),
  canopy: Object.freeze({ x: 808, z: 528, r: 6 }),
  bund: Object.freeze({ x0: 795, z0: 475, x1: 821, z1: 503 }),
  road: Object.freeze({ shape: 'box', x0: 794, z0: 506, x1: 818, z1: 518 }),
  wreck: Object.freeze([
    Object.freeze({ id: 'canopy', x0: 800, y0: 34, z0: 522, x1: 816, y1: 42, z1: 534 }),
    Object.freeze({ id: 'pipes', x0: 807, y0: 34, z0: 500, x1: 809, y1: 42, z1: 505 }),
  ]),
  tanks: KRAG_TANKS,
  fuelBoxes: Object.freeze(KRAG_TANKS.map((t) => t.box)),
  crateBoxes: Object.freeze([
    box(750, 36, 476, 758, 40, 483),
    box(762, 36, 476, 772, 40, 483),
  ]),
});

/**
 * Authoritative Ironfjord forward service depot specs for `@engine-limits`
 * (`shared/map-events/depot.js` — `depot-w` at Warden Depot & `depot` at Krag Depot).
 */
export const FJORD_DEPOT_SPECS = Object.freeze({
  west: WARDEN_DEPOT_SPEC,
  east: KRAG_DEPOT_SPEC,
  'depot-w': WARDEN_DEPOT_SPEC,
  depot: KRAG_DEPOT_SPEC,
});

/**
 * Shared static layout geometry for `shapes/locations.js` so micro-shapes align
 * 1:1 with authored bunkers, gallery colonnades, pylons, trusses, lamps & booths.
 */
export const FJORD_LOCATION_PLANS = Object.freeze({
  warden: Object.freeze({
    box: SITE_BOXES['warden-depot'],
    canopy: Object.freeze({ x0: 210, z0: 489, x1: 224, z1: 499, floorY: 34, roofY: 41 }),
    gateBooth: Object.freeze({ cx: 268, cz: 520, floorY: 34 }),
    crateBunkers: Object.freeze([
      box(250, 34, 480, 260, 39, 488),
      box(263, 34, 480, 273, 39, 488),
    ]),
    bund: WARDEN_DEPOT_SPEC.bund,
    lamps: Object.freeze([
      { x: 214, y: 41, z: 494, mount: 'ceiling' },
      { x: 220, y: 41, z: 494, mount: 'ceiling' },
      { x: 255, y: 39, z: 484, mount: 'ceiling' },
      { x: 268, y: 39, z: 484, mount: 'ceiling' },
      { x: 268, y: 38, z: 520, mount: 'ceiling' },
    ]),
  }),
  krag: Object.freeze({
    box: SITE_BOXES['krag-depot'],
    canopy: Object.freeze({ x0: 801, z0: 523, x1: 815, z1: 533, floorY: 34, roofY: 41 }),
    gateBooth: Object.freeze({ cx: 756, cz: 520, floorY: 34 }),
    crateBunkers: Object.freeze([
      box(750, 35, 476, 758, 40, 483),
      box(762, 35, 476, 772, 40, 483),
    ]),
    bund: KRAG_DEPOT_SPEC.bund,
    lamps: Object.freeze([
      { x: 805, y: 41, z: 528, mount: 'ceiling' },
      { x: 811, y: 41, z: 528, mount: 'ceiling' },
      { x: 754, y: 40, z: 480, mount: 'ceiling' },
      { x: 767, y: 40, z: 480, mount: 'ceiling' },
      { x: 756, y: 38, z: 520, mount: 'ceiling' },
    ]),
  }),
  skald: Object.freeze({
    box: SITE_BOXES['skald-crossing'],
    trenchBox: box(352, 27, 475, 401, 34, 548),
  }),
  avalanche: Object.freeze({
    box: SITE_BOXES['avalanche-gallery'],
    westWing: Object.freeze({ x0: 623, x1: 634, zN: 504, zS: 518, ceilingY: 38 }),
    eastWing: Object.freeze({ x0: 647, x1: 673, zN: 504, zS: 518, ceilingY: 38 }),
    pillarXs: Object.freeze([623, 627, 631, 634, 647, 651, 655, 659, 663, 667, 671]),
    lamps: Object.freeze([
      { x: 628, y: 38, z: 511, mount: 'ceiling' },
      { x: 649, y: 38, z: 511, mount: 'ceiling' },
      { x: 660, y: 38, z: 511, mount: 'ceiling' },
      { x: 671, y: 38, z: 511, mount: 'ceiling' },
      { x: 628, y: 36, z: 506, mount: 'wall', face: '+z' },
      { x: 653, y: 36, z: 506, mount: 'wall', face: '+z' },
      { x: 665, y: 36, z: 506, mount: 'wall', face: '+z' },
    ]),
  }),
  quarry: Object.freeze({
    box: SITE_BOXES['rime-quarry'],
    crusher: Object.freeze({ x0: 196, z0: 325, x1: 204, z1: 333, floorY: 36, topY: 58 }),
    conveyor: Object.freeze({ minX: 198, maxX: 202, minZ: 333, maxZ: 347, y0: 41, y1: 45, axis: 'z', bayEvery: 4 }),
    lamps: Object.freeze([
      { x: 200, y: 53, z: 329, mount: 'ceiling' },
      { x: 196, y: 44, z: 329, mount: 'wall', face: '-x' },
    ]),
  }),
  pylon: Object.freeze({
    box: SITE_BOXES['pylon-ridge'],
    mainPylon: Object.freeze({ cx: 851, cz: 684, baseY: 42, height: 28 }),
    southPylon: Object.freeze({ cx: 851, cz: 708, baseY: 42, height: 18 }),
    hearth: Object.freeze({ x: 820, y: 44, z: 678, face: '+x' }),
  }),
});

// ------------------------------------------------------------ shared helpers

/** Restore solid upper-floor landing slabs flush against each `nordicBuilding` stair top step. */
function fixBuildingLandings(kit, b) {
  for (const s of b.stairs ?? []) {
    const fy = s.y1 + 1;
    if (s.rise === '+x') kit.box(s.x1 + 1, fy, s.z0, Math.min(b.maxX - 1, s.x1 + 2), fy, s.z1, s.material);
    else if (s.rise === '-x') kit.box(Math.max(b.minX + 1, s.x0 - 1), fy, s.z0, s.x0 - 1, fy, s.z1, s.material);
  }
}

/** Structurally 6-connected anti-tank steel hedgehog (links hub to ground & top). */
function groundedHedgehog(kit, x, z, opts = {}) {
  const g = opts.floorY ?? kit.top(x, z);
  const [ux, uz] = (opts.acrossX ?? true) ? [1, 0] : [0, 1];
  // Ground each leg down to terrain on sloped shoulders so zero feet float
  for (const [dx, dz] of [[0, 0], [ux, uz], [-ux, -uz], [uz, ux], [-uz, -ux]]) {
    const lg = kit.top(x + dx, z + dz);
    if (lg < g) kit.box(x + dx, lg + 1, z + dz, x + dx, g, z + dz, CONCRETE);
  }
  const rec = czechHedgehog(kit, x, z, { ...opts, floorY: g });
  kit.set(x, g + 1, z, METAL);
  kit.set(x, g + 3, z, METAL);
  return rec;
}

/** Checkpoint gate raised to 6 m clear headroom for tanks over the axis highway. */
function armoredCheckpointGate(kit, cx, cz, { width = 12, floorY = 34 } = {}) {
  const rec = checkpointGate(kit, cx, cz, { axis: 'x', width, floorY });
  const fx = Math.floor(cx), fz = Math.floor(cz);
  const half = Math.ceil(width / 2);
  // Raise overhead clearance bar from y=floorY+6 to floorY+7 (6 m clear headroom!)
  kit.clear(fx, floorY + 6, fz - half, fx, floorY + 6, fz + half);
  kit.set(fx, floorY + 7, fz - half - 1, METAL);
  kit.set(fx, floorY + 7, fz + half + 1, METAL);
  kit.box(fx, floorY + 7, fz - half - 1, fx, floorY + 7, fz + half + 1, METAL);
  kit.set(fx, floorY + 6, fz - half - 1, ACCENT);
  kit.set(fx, floorY + 6, fz + half + 1, ACCENT);
  // Ensure guard booth glass windows are grounded cleanly & framed
  const bz = fz + half + 2;
  kit.set(fx, floorY + 4, bz, MC_GLOWSTONE);
  kit.recordLight({ x: fx + 0.5, y: floorY + 4, z: bz + 0.5, color: 'warm', kind: 'booth' });
  return rec;
}

/**
 * Reinforced open-front munitions crate bunker: concrete blast walls, steel roof,
 * interior munitions crates, sandbag flank, and caged overhead lamp.
 */
function munitionsBunker(kit, x0, z0, x1, z1, floorY, { openSide = 's' } = {}) {
  const roofY = floorY + 5;
  kit.foundation(x0, z0, x1, z1, floorY, CONCRETE, CONCRETE, 6);
  kit.walls(x0, z0, x1, z1, floorY + 1, roofY - 1, CONCRETE);
  kit.walls(x0, z0, x1, z1, floorY + 1, floorY + 1, FJORD_PALETTE.granite);
  // Open front drive/walk-in bay
  if (openSide === 's') kit.clear(x0 + 1, floorY + 1, z1, x1 - 1, roofY - 1, z1);
  else if (openSide === 'n') kit.clear(x0 + 1, floorY + 1, z0, x1 - 1, roofY - 1, z0);
  else if (openSide === 'w') kit.clear(x0, floorY + 1, z0 + 1, x0, roofY - 1, z1 - 1);
  else kit.clear(x1, floorY + 1, z0 + 1, x1, roofY - 1, z1 - 1);
  // Heavy steel beam lintel & corrugated roof + sandbag top rim
  kit.box(x0, roofY, z0, x1, roofY, z1, CORRUGATED_STEEL);
  kit.box(x0, roofY, openSide === 's' ? z1 : z0, x1, roofY, openSide === 's' ? z1 : z0, METAL);
  kit.walls(x0, z0, x1, z1, roofY + 1, roofY + 1, BARRICADE);
  kit.box(x0 + 1, roofY + 1, z0 + 1, x1 - 1, roofY + 1, z1 - 1, SAND);
  // Recessed warm ceiling lamp
  const mx = (x0 + x1) >> 1, mz = (z0 + z1) >> 1;
  kit.set(mx, roofY, mz, MC_GLOWSTONE);
  kit.recordLight({ x: mx + 0.5, y: roofY, z: mz + 0.5, color: 'warm', kind: 'bunker' });
  // Interior munitions crate stacks (clear walking aisle in middle)
  const backZ = openSide === 's' ? z0 + 1 : z1 - 2;
  supplyCrates(kit, x0 + 1, backZ, { w: 3, d: 2, h: 2, floorY, mat: DUST_CRATE, tarp: true });
  supplyCrates(kit, x1 - 3, backZ, { w: 3, d: 2, h: 2, floorY, mat: DUST_CRATE });
  kit.feature('cover', { cover: 'munitions-bunker', minX: x0, minZ: z0, maxX: x1, maxZ: z1, x: mx + 0.5, z: mz + 0.5, height: 5 });
}

/**
 * Heavy open-sided arctic vehicle service canopy with 6 m tank headroom,
 * ROOFLIGHT skylight bays, steel purlin ribs, fuel pump islands & caged lamps.
 */
function vehicleServiceCanopy(kit, {
  x0, z0, x1, z1, floorY, fasciaSide = '+z', fasciaMat = ACCENT, trimMat = CORRUGATED_STEEL, pumpZ,
}) {
  const roofY = floorY + 7; // y = floorY+1..floorY+6 (6 m clear headroom for tanks!)
  const mx = (x0 + x1) >> 1;
  // 6 grounded heavy steel portal columns (max span 7 m <= METAL safe span 10)
  for (const px of [x0, mx, x1]) {
    for (const pz of [z0, z1]) {
      kit.box(px, floorY + 1, pz, px, roofY, pz, METAL);
      kit.set(px, floorY + 2, pz, ACCENT); // reflective hazard band
    }
  }
  // Full perimeter steel frame & transverse girders across the 10 m span
  kit.walls(x0, z0, x1, z1, roofY, roofY, METAL);
  kit.box(mx, roofY, z0, mx, roofY, z1, METAL);
  // Roof deck: corrugated overhang + translucent ROOFLIGHT skylight panels between steel ribs
  kit.box(x0 - 1, roofY, z0 - 1, x1 + 1, roofY, z1 + 1, trimMat);
  // Restore steel girder grid (every 3-4 m) so ROOFLIGHT (span 6) is 100% supported
  kit.walls(x0, z0, x1, z1, roofY, roofY, METAL);
  kit.box(mx, roofY, z0, mx, roofY, z1, METAL);
  const mz = (z0 + z1) >> 1;
  kit.box(x0, roofY, mz, x1, roofY, mz, METAL);
  for (let x = x0 + 1; x <= x1 - 1; x++) {
    if (x === mx) continue;
    for (let z = z0 + 1; z <= z1 - 1; z++) {
      if (z === mz) continue;
      kit.set(x, roofY, z, ROOFLIGHT);
    }
  }
  // Safety-orange / coloured front fascia strip
  if (fasciaSide === '+z') kit.box(x0 - 1, roofY, z1 + 1, x1 + 1, roofY, z1 + 1, fasciaMat);
  else kit.box(x0 - 1, roofY, z0 - 1, x1 + 1, roofY, z0 - 1, fasciaMat);
  // Recessed caged MC_GLOWSTONE ceiling lamps set into central steel spine
  for (const lx of [x0 + 4, x1 - 4]) {
    kit.set(lx, roofY, mz, MC_GLOWSTONE);
    kit.recordLight({ x: lx + 0.5, y: roofY, z: mz + 0.5, color: 'warm', kind: 'canopy' });
  }
  // Twin arctic fuel pump islands along the back edge (leaving full drive-in apron clear!)
  for (const px of [x0 + 3, x1 - 3]) {
    kit.box(px, floorY + 1, pumpZ, px, floorY + 2, pumpZ, PALE);
    kit.set(px, floorY + 3, pumpZ, ACCENT);
    kit.feature('cover', { cover: 'pump', x: px + 0.5, z: pumpZ + 0.5, height: 3 });
  }
  // High-visibility painted bay lane stripes on the concrete apron
  kit.box(x0 + 1, floorY, z0 + 1, x1 - 1, floorY, z0 + 1, PALE);
  kit.box(x0 + 1, floorY, z1 - 1, x1 - 1, floorY, z1 - 1, PALE);
}

/** Grounded steel sign pylon matching a depot landmark height. */
function depotSignPylon(kit, x, z, targetTopY, boardMat = ACCENT, stripeMat = PALE) {
  const g = kit.top(x, z);
  const topY = Math.max(g + 18, targetTopY);
  kit.foundation(x - 1, z - 1, x + 1, z + 1, g, CONCRETE, CONCRETE);
  kit.box(x, g + 1, z, x + 1, topY - 1, z, METAL);
  kit.box(x, topY - 6, z - 2, x + 1, topY - 1, z + 2, boardMat);
  kit.box(x, topY - 4, z - 2, x + 1, topY - 3, z + 2, stripeMat);
  kit.box(x, topY, z - 1, x + 1, topY, z + 1, METAL);
  kit.set(x, topY + 1, z, MC_GLOWSTONE);
  kit.recordLight({ x: x + 0.5, y: topY + 1, z: z + 0.5, color: 'warm', kind: 'pylon' });
}

// --------------------------------------------------- 1. Warden Depot (depot-w)

function buildWardenDepot(kit) {
  const y = 34;

  // NW Quadrant: Concrete service apron + drive-through corrugated vehicle service bay
  kit.foundation(206, 488, 226, 503, y, CONCRETE, CONCRETE, 9);
  paintedRing(kit, 217.5, 495.5, 3.2, 4.0, y, PALE);
  vehicleServiceCanopy(kit, {
    x0: 210, z0: 489, x1: 224, z1: 499, floorY: y,
    fasciaSide: '+z', fasciaMat: ACCENT, trimMat: CORRUGATED_STEEL, pumpZ: 490,
  });

  // Service Workshop & Dispatch Garage (2-storey enterable with recessed mechanic repair pit!)
  const workshop = nordicBuilding(kit, 203, 475, 217, 485, {
    id: 'warden-workshop',
    floors: 2, storeyH: 4, axis: 'x',
    doors: ['s', 'e'],
    wall: CORRUGATED_STEEL, plinth: CONCRETE, quoin: DUST_SANDSTONE,
    floorMat: PLANK, roofMat: ROOF, trimMat: TIMBER,
    roofStyle: 'gable', pitchOverhang: 1,
    skylights: true, lights: true, partitions: false, stairs: true, stairCorner: 'nw',
    windows: true, windowH: 2, floorY: y, snowDrifts: true, interior: 'workshop',
  });
  workshop.location = 'warden-depot';
  fixBuildingLandings(kit, workshop);
  // Recessed 1 m mechanic repair pit on the workshop concrete floor (with steel wheel rails)
  kit.box(208, y, 479, 213, y, 481, CONCRETE);
  kit.box(209, y, 480, 212, y, 480, AIR);
  kit.box(209, y - 1, 480, 212, y - 1, 480, SOOT_BRICK);
  kit.box(208, y, 479, 213, y, 479, METAL);
  kit.box(208, y, 481, 213, y, 481, METAL);
  furnishWorkbench(kit, 212, y, 476, { alongX: true, length: 4 });
  furnishCrateShelf(kit, 204, y, 482, { alongX: false, length: 3 });
  furnishConsole(kit, 212, y + 4, 477, { alongX: true, length: 4, lit: true });
  furnishBunk(kit, 205, y + 4, 482, { alongX: true });

  // Warden Sign Pylon landmark at exact (225.5, 499.5), y=54
  const mark = landmarkOf('warden-depot');
  depotSignPylon(kit, 225, 499, mark?.y ?? 54, ACCENT, PALE);
  if (mark) kit.feature('landmark', { ...mark });

  // SW Quadrant: Sandbagged Fuel-Tank Farm (3 horizontal pressurized fuel tanks for `depot-w`!)
  const b = WARDEN_DEPOT_SPEC.bund;
  kit.foundation(b.x0, b.z0, b.x1, b.z1, y, CONCRETE, STONE, 9);
  // Concrete footing + BARRICADE sandbag blast bund with 3 tactical entry breaches
  for (let x = b.x0; x <= b.x1; x++) {
    for (let z = b.z0; z <= b.z1; z++) {
      if (x !== b.x0 && x !== b.x1 && z !== b.z0 && z !== b.z1) continue;
      const gap = (z === b.z0 && x >= 214 && x <= 218)
        || (x === b.x1 && z >= 532 && z <= 536)
        || (x === b.x0 && z >= 532 && z <= 536);
      if (gap) continue;
      kit.set(x, y + 1, z, CONCRETE);
      kit.set(x, y + 2, z, BARRICADE);
    }
  }
  kit.feature('cover', { cover: 'bund', x: (b.x0 + b.x1 + 1) / 2, z: (b.z0 + b.z1 + 1) / 2, height: 2 });

  // 3 horizontal fuel tanks (`fuelTankHoriz`, r=2.4 -> solid PALE at y=36..40 on center column!)
  for (const t of WARDEN_TANKS) {
    const cx = Math.floor(t.x), cz = Math.floor(t.z);
    fuelTankHoriz(kit, cx, cz, { alongX: true, length: t.length, r: t.r, floorY: t.y0, mat: PALE });
    // Keep center crown y=40 strictly PALE (`checkSites`) and raise safety relief valve to y=41!
    kit.set(cx, t.y0 + 6, cz, PALE);
    kit.set(cx, t.y0 + 7, cz, ACCENT);
    // Ground concrete cradles cleanly to slab
    const half = Math.floor(t.length / 2);
    for (const sx of [cx - half + 1, cx - half + t.length - 2]) {
      kit.box(sx, t.y0 + 1, cz - 1, sx, t.y0 + 2, cz + 1, CONCRETE);
    }
  }
  // Overhead steel fuel pipe rack running north from tank farm toward highway
  kit.box(216, y + 1, 520, 216, y + 5, 520, METAL);
  kit.box(216, y + 1, 525, 216, y + 5, 525, METAL);
  kit.box(216, y + 5, 519, 216, y + 5, 526, RUST);

  // NE Quadrant: Twin Munitions Crate Bunkers + Arctic Yard
  munitionsBunker(kit, 250, 480, 260, 488, y, { openSide: 's' });
  munitionsBunker(kit, 263, 480, 273, 488, y, { openSide: 's' });
  shippingContainer(kit, 258, 496, { alongX: true, length: 8, colour: TEAL_SIDING, openEnds: true, floorY: y });
  kit.foundation(263, 493, 274, 499, y, CONCRETE, CONCRETE);
  arcticTruck(kit, 268, 496, { alongX: true, snowplow: true, colour: BUS_YELLOW, floorY: y });
  timberStack(kit, 250, 496, { alongX: false, length: 5, floorY: y });

  // SE Quadrant: Armored Guard Bunker + Perimeter Checkpoint Gate + Sandbag Defenses
  const guard = concreteBunker(kit, 253, 525, 263, 533, {
    id: 'warden-guardhouse', slits: ['e', 's'], door: 'w', height: 4,
    parapet: true, snowCap: true, lights: true, floorY: y,
  });
  guard.location = 'warden-depot';
  armoredCheckpointGate(kit, 268, 512, { width: 12, floorY: y });
  concreteBarrier(kit, 256, 504, { alongX: true, length: 4, floorY: y });
  concreteBarrier(kit, 256, 519, { alongX: true, length: 4, floorY: y });
  sandbagLine(kit, [[250, 540], [268, 540], [272, 530]], { height: 2, snowCap: true });
  groundedHedgehog(kit, 272, 504, { floorY: y });
  groundedHedgehog(kit, 272, 524, { floorY: y });
  snowDrift(kit, 203, 549, 229, 550, { height: 2, wallEdge: '-z' });
}

// ------------------------------------------------------ 2. Krag Depot (depot)

function buildKragDepot(kit) {
  const y = 34;
  const tankY = 35;

  // SE Quadrant: Concrete Service Forecourt + Double-Bay Armored Canopy + Monitor-Roof Maintenance Garage
  kit.foundation(800, 521, 816, 535, y, CONCRETE, STONE, 10);
  paintedRing(kit, 808.5, 528.5, 3.2, 4.0, y, PALE);
  vehicleServiceCanopy(kit, {
    x0: 801, z0: 523, x1: 815, z1: 533, floorY: y,
    fasciaSide: '-z', fasciaMat: TEAL_SIDING, trimMat: CORRUGATED_STEEL, pumpZ: 532,
  });

  // Armored Maintenance Garage (asymmetric monitor-roof industrial hall!)
  const garage = nordicBuilding(kit, 797, 537, 815, 548, {
    id: 'krag-garage',
    floors: 2, storeyH: 4, axis: 'x',
    doors: ['n', 'w'],
    wall: CONCRETE, plinth: COBBLE_WALL, quoin: DUST_SANDSTONE,
    floorMat: CONCRETE, roofMat: CORRUGATED_STEEL, trimMat: METAL,
    roofStyle: 'monitor', pitchOverhang: 1,
    skylights: true, lights: true, partitions: false, stairs: true, stairCorner: 'se',
    windows: true, windowH: 2, floorY: 35, snowDrifts: false, interior: 'workshop',
  });
  garage.location = 'krag-depot';
  fixBuildingLandings(kit, garage);
  furnishWorkbench(kit, 799, 35, 546, { alongX: true, length: 5 });
  furnishCrateShelf(kit, 807, 35, 546, { alongX: true, length: 4 });
  furnishConsole(kit, 800, 39, 539, { alongX: true, length: 4, lit: true });
  furnishTable(kit, 806, 39, 541, { w: 3, d: 2 });

  // Krag Sign Pylon landmark at exact (798.5, 524.5), y=54
  const mark = landmarkOf('krag-depot');
  depotSignPylon(kit, 798, 524, mark?.y ?? 54, YELLOW_SIDING, ACCENT);
  if (mark) kit.feature('landmark', { ...mark });

  // NE Quadrant: Upright Cylindrical Fuel-Tank Cluster inside Reinforced Concrete/Sandbag Bund (`depot`!)
  const b = KRAG_DEPOT_SPEC.bund;
  kit.foundation(b.x0, b.z0, b.x1, b.z1, tankY, CONCRETE, STONE, 10);
  for (let x = b.x0; x <= b.x1; x++) {
    for (let z = b.z0; z <= b.z1; z++) {
      if (x !== b.x0 && x !== b.x1 && z !== b.z0 && z !== b.z1) continue;
      const gap = (z === b.z1 && x >= 806 && x <= 810)
        || (x === b.x0 && z >= 486 && z <= 490)
        || (z === b.z0 && x >= 806 && x <= 810);
      if (gap) continue;
      kit.set(x, tankY + 1, z, CONCRETE);
      kit.set(x, tankY + 2, z, BARRICADE);
    }
  }
  kit.feature('cover', { cover: 'bund', x: (b.x0 + b.x1 + 1) / 2, z: (b.z0 + b.z1 + 1) / 2, height: 2 });

  // 3 squat cylindrical arctic fuel storage tanks (100% PALE body y=36..41 + cap y=42)
  for (const t of KRAG_TANKS) {
    kit.cylinder(t.x, t.z, t.r + 0.4, t.y0, t.y0, CONCRETE);
    kit.cylinder(t.x, t.z, t.r, t.y0 + 1, t.y0 + 6, PALE);
    kit.cylinder(t.x, t.z, t.r - 0.8, t.y0 + 7, t.y0 + 7, PALE);
    // Exterior rust tension ring around mid-height (hollow so interior center stays pure PALE!)
    kit.cylinder(t.x, t.z, t.r + 0.15, t.y0 + 3, t.y0 + 3, RUST, true);
    kit.feature('cover', { cover: 'tank', x: t.x, z: t.z, height: 7 });
  }
  // Overhead steel fuel transfer rack running south toward axis highway
  kit.box(808, tankY + 1, 501, 808, tankY + 5, 501, METAL);
  kit.box(808, y + 1, 504, 808, tankY + 5, 504, METAL);
  kit.box(808, tankY + 5, 500, 808, tankY + 5, 505, RUST);

  // NW Quadrant: Sandbagged Guardhouse Bunker + Twin Munitions Crate Bunkers
  const guard = concreteBunker(kit, 754, 488, 766, 498, {
    id: 'krag-guardhouse', slits: ['w', 's'], door: 'n', height: 4,
    parapet: true, snowCap: true, lights: true, floorY: 35,
  });
  guard.location = 'krag-depot';
  munitionsBunker(kit, 750, 476, 758, 483, 35, { openSide: 's' });
  munitionsBunker(kit, 762, 476, 772, 483, 35, { openSide: 's' });
  shippingContainer(kit, 771, 494, { alongX: false, length: 8, colour: YELLOW_SIDING, openEnds: true, floorY: y });

  // SW Quadrant: West Perimeter Checkpoint Gate + Motor Pool Staging Yard
  armoredCheckpointGate(kit, 756, 512, { width: 12, floorY: y });
  shippingContainer(kit, 766, 526, { alongX: true, length: 8, colour: TRUCK_RED, openEnds: true, floorY: y });
  arcticTruck(kit, 762, 536, { alongX: true, snowplow: true, colour: TEAL_SIDING, floorY: y });
  concreteBarrier(kit, 768, 504, { alongX: true, length: 4, floorY: y });
  concreteBarrier(kit, 768, 519, { alongX: true, length: 4, floorY: y });
  sandbagLine(kit, [[750, 528], [750, 544], [768, 544]], { height: 2, snowCap: true });
  groundedHedgehog(kit, 751, 504, { floorY: y });
  groundedHedgehog(kit, 751, 524, { floorY: y });
  snowDrift(kit, 796, 549, 816, 550, { height: 2, wallEdge: '-z' });
}

// ---------------------------------------------------------- 3. Skald Crossing

function buildSkaldCrossing(kit) {
  const y = 28;

  // Main North Concrete Twin-Embrasure Coastal Pillbox overlooking Citadel bridge & road
  const pillboxN = concreteBunker(kit, 387, 491, 399, 501, {
    id: 'skald-pillbox-n', slits: ['e', 's'], door: 'n', height: 4,
    parapet: true, snowCap: true, lights: true, floorY: y,
  });
  pillboxN.location = 'skald-crossing';

  // Secondary South Coastal Pillbox giving bridgehead crossfire
  const pillboxS = concreteBunker(kit, 389, 522, 399, 532, {
    id: 'skald-pillbox-s', slits: ['e', 'n'], door: 's', height: 4,
    parapet: true, snowCap: true, lights: true, floorY: y,
  });
  pillboxS.location = 'skald-crossing';

  // Skald Armored Watchtower (`skald-watchtower` landmark at exact 379.5, 497.5, y=46!)
  // Alternating south/north stair flights so all 3 floors have full >= 2 m walking headroom.
  const mark = landmarkOf('skald-crossing');
  const tower = nordicBuilding(kit, 376, 494, 382, 500, {
    id: 'skald-watchtower-bldg',
    floors: 3, storeyH: 4, axis: 'x',
    doors: ['w', 'n'],
    wall: CONCRETE, plinth: COBBLE_WALL, quoin: DUST_SANDSTONE,
    floorMat: PLANK, roofMat: ROOF, trimMat: TIMBER,
    roofStyle: 'gable', pitchOverhang: 1,
    skylights: false, lights: true, partitions: false, stairs: false,
    windows: true, windowH: 2, floorY: y, snowDrifts: false, interior: 'empty',
  });
  tower.location = 'skald-crossing';
  // Flight 1 (Ground y=28 -> Floor 2 y=32): south wall z=498..499 rising -x (open y=32 at x=378..381)
  kit.clear(378, y + 4, 498, 381, y + 4, 499);
  for (let s = 0; s < 3; s++) kit.box(380 - s, y + 1, 498, 380 - s, y + 1 + s, 499, PLANK);
  tower.stairs.push({ x0: 378, y0: y + 1, z0: 498, x1: 380, y1: y + 3, z1: 499, rise: '-x', material: PLANK });
  // Flight 2 (Floor 2 y=32 -> Floor 3 y=36): north wall z=495..496 rising +x (open y=36 at x=377..380)
  kit.clear(377, y + 8, 495, 380, y + 8, 496);
  for (let s = 0; s < 3; s++) kit.box(378 + s, y + 5, 495, 378 + s, y + 5 + s, 496, PLANK);
  tower.stairs.push({ x0: 378, y0: y + 5, z0: 495, x1: 380, y1: y + 7, z1: 496, rise: '+x', material: PLANK });
  // Compact lookout console on Floor 3 south-east wall (clear of Flight 2 landing at x=381, z=495..496)
  furnishConsole(kit, 381, y + 8, 497, { alongX: false, length: 3, lit: true });
  // Rooftop steel observation mast & beacon reaching landmark y = 46+
  const topR = Math.max(tower.ridge + 1, mark?.y ?? 46);
  kit.box(379, tower.ridge, 497, 379, topR, 497, METAL);
  kit.set(379, topR + 1, 497, MC_GLOWSTONE);
  kit.recordLight({ x: 379.5, y: topR + 1, z: 497.5, color: 'warm', kind: 'beacon' });
  if (mark) kit.feature('landmark', { ...mark, y: topR });

  // Armored Observation & Garrison Shelter tucked behind the north trench
  const shelter = nordicBuilding(kit, 356, 482, 368, 491, {
    id: 'skald-observation-shelter',
    floors: 1, storeyH: 4, axis: 'x',
    doors: ['s', 'e'],
    wall: CONCRETE, plinth: COBBLE_WALL, quoin: DUST_SANDSTONE,
    floorMat: PLANK, roofMat: ROOF, trimMat: TIMBER,
    roofStyle: 'gable', pitchOverhang: 1,
    skylights: false, lights: true, partitions: false, stairs: false,
    windows: true, windowH: 2, floorY: 29, snowDrifts: true, interior: 'quarters',
  });
  shelter.location = 'skald-crossing';
  furnishConsole(kit, 364, 29, 484, { alongX: true, length: 3, lit: true });
  furnishBunk(kit, 358, 29, 484, { alongX: true });

  // Forward zig-zag concrete & sandbag trench wall protecting the north bridgehead
  groundWall(kit, [[397, 476], [394, 483], [394, 488]], 2, CONCRETE, { cap: BARRICADE, kind: 'trench-wall' });
  groundWall(kit, [[354, 502], [372, 502]], 2, CONCRETE, { gapEvery: 7, gapWidth: 2, cap: BARRICADE, kind: 'trench-wall' });
  sandbagLine(kit, [[355, 496], [371, 496]], { height: 2, gapEvery: 6, gapWidth: 2, snowCap: true });
  // Timber duckboards behind the north trench wall
  kit.paintRect(356, 500, 371, 501, PLANK);

  // Czech hedgehogs & concrete Jersey barriers flanking BOTH shoulders of the axis highway (off-road!)
  for (const hx of [355, 363, 371, 392]) groundedHedgehog(kit, hx, 504, { acrossX: true });
  for (const hx of [355, 367, 395]) groundedHedgehog(kit, hx, 519, { acrossX: true });
  concreteBarrier(kit, 359, 504, { alongX: true, length: 4 });
  concreteBarrier(kit, 381, 504, { alongX: true, length: 4 });
  concreteBarrier(kit, 361, 519, { alongX: true, length: 4 });
  concreteBarrier(kit, 391, 519, { alongX: true, length: 4 });

  // Smoking wrecked supply truck on the SW shoulder (`ConquestAmbience` smoke plume!)
  wreckTruck(kit, 362, 525, { alongX: true, smoking: true, id: 'skald-wreck-truck' });
  sandbagNest(kit, 362, 539, { facing: '+x', snowCap: true });
  supplyCrates(kit, 372, 484, { w: 2, d: 2, h: 2, tarp: true });
  supplyCrates(kit, 388, 537, { w: 3, d: 2, h: 2 });
  snowBerm(kit, [[353, 536], [353, 548], [364, 548]], { height: 2, packed: true });
}

// -------------------------------------------------------- 4. Avalanche Gallery

/**
 * Heavy reinforced-concrete Alpine Avalanche Snow-Shed Gallery wing arching
 * directly OVER the `axis` highway (`z = 507..516`), preserving >= 6 m vertical
 * clearance (`y = 32..37` 100% open air!) and full road width for tanks.
 * Sloped snow-laden concrete roof rests on transverse METAL I-beam girders
 * carried by a solid uphill retaining wall (north, z=504..505) and a downhill
 * dressed Nordic granite pillar colonnade (south, z=518..519) creating wide
 * arched firing embrasures overlooking the fjord!
 */
function buildSnowShedWing(kit, x0, x1, pillarXs, ceilingY = 38) {
  const zN = 504;
  const zS = 518;

  // 1. Uphill (north) heavy concrete retaining abutment wall (z=504..505)
  for (let x = x0; x <= x1; x++) {
    for (let z = zN; z <= zN + 1; z++) {
      const g = kit.top(x, z);
      kit.box(x, Math.min(g, 28), z, x, ceilingY, z, CONCRETE);
      if (z === zN + 1) kit.box(x, g + 1, z, x, g + 2, z, FJORD_PALETTE.granite);
    }
    // External concrete counterfort ribs on the north uphill side every 4 m
    if (pillarXs.includes(x)) {
      const g = kit.top(x, zN - 1);
      kit.box(x, Math.min(g, 28), zN - 1, x, ceilingY + 1, zN - 1, CONCRETE);
    }
  }

  // 2. Downhill (south) granite pillar colonnade (z=518..519) with wide fjord firing embrasures
  for (let x = x0; x <= x1; x++) {
    const g0 = kit.top(x, zS), g1 = kit.top(x, zS + 1);
    const baseG = Math.min(g0, g1, 29);
    // Solid dressed-granite & concrete foundation + waist-high firing parapet sill (y <= 32)
    kit.box(x, baseG, zS, x, 31, zS + 1, COBBLE_WALL);
    kit.box(x, 32, zS, x, 32, zS + 1, DUST_SANDSTONE);
    // Clear open panoramic embrasures between pillars (y = 33..ceilingY - 1)
    kit.clear(x, 33, zS, x, ceilingY - 1, zS + 1);
  }
  for (const px of pillarXs) {
    if (px < x0 || px > x1) continue;
    const px1 = Math.min(x1, px + 1);
    kit.box(px, 29, zS, px1, 31, zS + 1, COBBLE_WALL);
    kit.box(px, 32, zS, px1, ceilingY, zS + 1, DUST_SANDSTONE);
  }
  // Continuous heavy reinforced concrete lintel beam crowning the south colonnade
  kit.box(x0, ceilingY, zS, x1, ceilingY, zS + 1, CONCRETE);

  // 3. Coffered steel-girder tunnel soffit at y = ceilingY (38) -> >= 6 m headroom over road y=29..31!
  // Longitudinal steel spine beams + transverse METAL I-beams every 4 m guarantee 0 pins!
  for (let x = x0; x <= x1; x++) {
    kit.box(x, ceilingY, zN + 2, x, ceilingY, zS - 1, CONCRETE);
    kit.set(x, ceilingY, zN + 2, METAL);
    kit.set(x, ceilingY, 511, METAL);
    kit.set(x, ceilingY, 512, METAL);
    kit.set(x, ceilingY, zS - 1, METAL);
  }
  for (const px of pillarXs) {
    if (px < x0 || px > x1) continue;
    kit.box(px, ceilingY, zN + 1, px, ceilingY, zS, METAL);
  }
  // Portal mouth steel fascia frames & safety-orange tunnel clearance stripes
  for (const mx of [x0, x1]) {
    kit.box(mx, ceilingY, zN, mx, ceilingY, zS + 1, METAL);
    kit.box(mx, ceilingY, 509, mx, ceilingY, 514, ACCENT);
    kit.set(mx, 35, zN + 1, ACCENT);
    kit.set(mx, 35, zS, ACCENT);
  }

  // 4. Heavy sloped reinforced-concrete avalanche deck (sloping downhill north -> south!)
  // Every cell rests directly on solid y = ceilingY -> 0 pins!
  kit.box(x0, ceilingY + 1, zN, x1, ceilingY + 4, zN + 3, CONCRETE);     // z 504..507: y 39..42
  kit.box(x0, ceilingY + 1, zN + 4, x1, ceilingY + 3, zN + 7, CONCRETE); // z 508..511: y 39..41
  kit.box(x0, ceilingY + 1, zN + 8, x1, ceilingY + 2, zN + 11, CONCRETE);// z 512..515: y 39..40
  kit.box(x0, ceilingY + 1, zN + 12, x1, ceilingY + 1, zS + 1, CONCRETE);// z 516..519: y 39

  // 5. Snow-laden avalanche drift blanket over the sloped concrete deck
  for (let x = x0; x <= x1; x++) {
    const wave = ((Math.imul(x, 19) ^ 7) & 3) === 0 ? 1 : 0;
    kit.box(x, ceilingY + 5, zN, x, ceilingY + 5 + wave, zN + 3, SAND);
    kit.box(x, ceilingY + 4, zN + 4, x, ceilingY + 4, zN + 7, SAND);
    kit.box(x, ceilingY + 3, zN + 8, x, ceilingY + 3, zN + 11, BB_SAND);
    if (x % 2 === 0) kit.set(x, ceilingY + 2, zN + 12, BB_SAND);
  }
  // Guarantee road envelope y = 32..37 is 100% open air across the entire wing
  kit.clear(x0, 32, 506, x1, ceilingY - 1, 517);
}

function buildAvalancheGallery(kit) {
  const P = FJORD_LOCATION_PLANS.avalanche;

  // West Bridgehead Snow-Shed Wing (x = 623..634) & Grand East Main Gallery (x = 647..673)
  buildSnowShedWing(kit, P.westWing.x0, P.westWing.x1, P.pillarXs, P.westWing.ceilingY);
  buildSnowShedWing(kit, P.eastWing.x0, P.eastWing.x1, P.pillarXs, P.eastWing.ceilingY);

  // South granite parapet balustrade linking the two wings across the open avalanche-f junction
  for (let x = 635; x <= 646; x++) {
    const g = Math.min(kit.top(x, 518), kit.top(x, 519), 29);
    kit.box(x, g, 518, x, 31, 519, COBBLE_WALL);
    kit.box(x, 32, 518, x, 32, 519, DUST_SANDSTONE);
  }

  // Recessed warm MC_GLOWSTONE tunnel lamps every ~11-12 m + inner north wall sconces
  for (const l of P.lamps) {
    kit.set(l.x, l.y, l.z, MC_GLOWSTONE);
    kit.recordLight({ x: l.x + 0.5, y: l.y, z: l.z + 0.5, color: 'warm', kind: 'tunnel' });
  }

  // Attached 2-storey Concrete Checkpoint Booth & Avalanche Watchtower (`avalanche-snowshed` landmark!)
  const mark = landmarkOf('avalanche-gallery');
  const booth = nordicBuilding(kit, 639, 520, 650, 531, {
    id: 'avalanche-checkpoint',
    floors: 2, storeyH: 4, axis: 'x',
    doors: ['w', 'e', 's'],
    wall: CONCRETE, plinth: COBBLE_WALL, quoin: DUST_SANDSTONE,
    floorMat: CONCRETE, roofMat: ROOF, trimMat: TIMBER,
    roofStyle: 'gable', pitchOverhang: 1,
    skylights: false, lights: true, partitions: false, stairs: true, stairCorner: 'sw',
    windows: true, windowH: 2, floorY: 30, snowDrifts: false, interior: 'office',
  });
  booth.location = 'avalanche-gallery';
  fixBuildingLandings(kit, booth);
  furnishConsole(kit, 643, 30, 522, { alongX: true, length: 4, lit: true });
  furnishBunk(kit, 646, 30, 528, { alongX: true });
  furnishConsole(kit, 642, 34, 522, { alongX: true, length: 5, lit: true });
  // Ensure beacon mast reaches landmark y = 44+ at (644.5, 526.5)
  const mastTop = Math.max(booth.ridge + 1, mark?.y ?? 44);
  kit.box(644, booth.ridge, 526, 644, mastTop, 526, METAL);
  kit.set(644, mastTop + 1, 526, MC_GLOWSTONE);
  kit.recordLight({ x: 644.5, y: mastTop + 1, z: 526.5, color: 'warm', kind: 'beacon' });
  if (mark) kit.feature('landmark', { ...mark, y: mastTop });

  // North Flank Fortifications flanking the `avalanche-f` fork
  const neBunker = concreteBunker(kit, 657, 484, 668, 494, {
    id: 'avalanche-north-bunker', slits: ['w', 'n'], door: 's', height: 4,
    parapet: true, snowCap: true, lights: true, floorY: 31,
  });
  neBunker.location = 'avalanche-gallery';

  const nwShelter = nordicBuilding(kit, 625, 485, 635, 494, {
    id: 'avalanche-nw-shelter',
    floors: 1, storeyH: 4, axis: 'x',
    doors: ['e', 's'],
    wall: WHITE_PLASTER, plinth: COBBLE_WALL, quoin: DUST_SANDSTONE,
    floorMat: PLANK, roofMat: ROOF, trimMat: TIMBER,
    roofStyle: 'gable', pitchOverhang: 1,
    skylights: false, lights: true, partitions: false, stairs: false,
    windows: true, windowH: 2, floorY: 30, snowDrifts: true, interior: 'quarters',
  });
  nwShelter.location = 'avalanche-gallery';

  // Tactical road-shoulder barriers, hedgehogs & snow-berm firing positions (strictly off-road!)
  concreteBarrier(kit, 629, 522, { alongX: true, length: 4 });
  concreteBarrier(kit, 661, 522, { alongX: true, length: 4 });
  groundedHedgehog(kit, 626, 525, { acrossX: true });
  groundedHedgehog(kit, 633, 525, { acrossX: true });
  groundedHedgehog(kit, 655, 524, { acrossX: true });
  sandbagLine(kit, [[625, 535], [636, 535]], { height: 2, snowCap: true });
  sandbagLine(kit, [[654, 534], [669, 534], [669, 525]], { height: 2, snowCap: true });
  snowBerm(kit, [[654, 476], [670, 476]], { height: 2, packed: true });
  timberFence(kit, [[624, 476], [638, 476]], { postEvery: 3 });
  supplyCrates(kit, 654, 521, { w: 2, d: 2, h: 2, tarp: true });
}

// ------------------------------------------------------------- 5. Rime Quarry

function buildRimeQuarry(kit) {
  const rng = seededRandom(0x52494d45);
  const floorY = 36;

  // 1. Terraced Granite Quarry Benches carved into the rising west granite hillside (x=162..175, z=306..356)
  const level = new Map();
  for (let z = 306; z <= 356; z++) {
    for (let x = 162; x <= 175; x++) {
      // Smooth entry/exit tapers at north & south ends so vehicles & infantry walk up freely
      const endDist = Math.min(z - 306, 356 - z);
      let target;
      if (x <= 165) target = 42;            // upper granite bench
      else if (x <= 170) target = 39;       // mid granite bench
      else target = floorY;                 // lower quarry working floor (flush with road y=36)
      if (endDist < 4) target = Math.max(target, floorY + (4 - endDist));
      const g = kit.top(x, z);
      if (target < g) {
        kit.clear(x, target + 1, z, x, g, z);
        const surf = target === floorY ? ((x + z) % 7 === 0 ? STONE : GRAVEL) : ((x + z) % 5 === 0 ? DUST_ROCK : STONE);
        kit.set(x, target, z, surf);
        level.set(z * kit.SX + x, target);
      } else if (x >= 171) {
        kit.paint(x, z, GRAVEL);
      }
    }
  }
  // Re-skin exposed vertical quarry faces in banded Nordic granite & dark fjord gneiss
  for (const [key, y0] of level) {
    const x = key % kit.SX, z = (key / kit.SX) | 0;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, nz = z + dz;
      const ny = level.get(nz * kit.SX + nx) ?? kit.top(nx, nz);
      for (let yy = y0 + 1; yy < ny; yy++) {
        kit.set(nx, yy, nz, ((yy >> 1) & 1) ? STONE : DUST_ROCK);
      }
      if (ny - y0 >= 2 && !level.has(nz * kit.SX + nx)) kit.set(nx, ny, nz, STONE);
    }
  }
  // Walkable stepped granite ramp climbing from lower floor (y=36) up to mid bench (y=39) at z=346..351
  for (let s = 0; s < 3; s++) {
    kit.box(170 - s, floorY, 346 + s * 2, 171 - s, floorY + s + 1, 347 + s * 2, GRAVEL);
  }
  // Timber safety guardrail posts along upper quarry rim (strictly inside 160..214)
  timberFence(kit, [[161, 308], [161, 354]], { postEvery: 3, roadMargin: 0 });

  // 2. Tall Steel Rock-Crusher Tower & Hopper (x=196..204, z=325..333, rises to y=58!)
  const C = FJORD_LOCATION_PLANS.quarry.crusher;
  const mark = landmarkOf('rime-quarry');
  kit.foundation(C.x0, C.z0, C.x1, C.z1, floorY, CONCRETE, STONE, 24);
  // 4 heavy steel portal legs (y=37..44, open drive-through chute bay underneath!)
  for (const [lx, lz] of [[C.x0, C.z0], [C.x1, C.z0], [C.x0, C.z1], [C.x1, C.z1]]) {
    kit.box(lx, floorY + 1, lz, lx, floorY + 8, lz, METAL);
  }
  kit.walls(C.x0, C.z0, C.x1, C.z1, floorY + 8, floorY + 8, METAL);
  // Central steel crusher hopper funnel hanging inside the portal legs (solidly joined to y=44!)
  kit.box(C.x0 + 1, floorY + 7, C.z0 + 1, C.x1 - 1, floorY + 8, C.z1 - 1, RUST);
  kit.box(C.x0 + 2, floorY + 5, C.z0 + 2, C.x1 - 2, floorY + 6, C.z1 - 2, METAL);
  // Upper corrugated steel crusher house (y=45..53) with glazed control-cab window band
  kit.walls(C.x0, C.z0, C.x1, C.z1, floorY + 9, floorY + 17, CORRUGATED_STEEL);
  kit.box(C.x0, floorY + 9, C.z0, C.x1, floorY + 9, C.z1, METAL);
  kit.box(C.x0, floorY + 17, C.z0, C.x1, floorY + 17, C.z1, METAL);
  // Grounded GLASS observation band on west & north faces (sits on y=49 solid course!)
  kit.box(C.x0, floorY + 13, C.z0 + 2, C.x0, floorY + 14, C.z1 - 2, GLASS);
  kit.box(C.x0 + 2, floorY + 13, C.z0, C.x1 - 2, floorY + 14, C.z0, GLASS);
  // Safety-orange hopper rim stripe + gabled corrugated headhouse cap rising to y=58
  kit.walls(C.x0, C.z0, C.x1, C.z1, floorY + 11, floorY + 11, ACCENT);
  const ridge = kit.gableRoof(C.x0 - 1, C.z0 - 1, C.x1 + 1, C.z1 + 1, floorY + 18, 'x', RUST, CORRUGATED_STEEL, { trussMat: METAL, trussEvery: 4 });
  const beaconY = Math.max(ridge + 1, mark?.y ?? 58);
  kit.box(200, ridge, 329, 200, beaconY, 329, METAL);
  kit.set(200, beaconY + 1, 329, TRUCK_RED);
  // Overhead & exterior crusher lamps (recessed into ceiling deck & portal beam -> 0 pins!)
  kit.set(200, floorY + 17, 329, MC_GLOWSTONE);
  kit.set(196, floorY + 8, 329, MC_GLOWSTONE);
  kit.recordLight({ x: 196.5, y: floorY + 8, z: 329.5, color: 'warm', kind: 'crusher' });
  if (mark) kit.feature('landmark', { ...mark, y: beaconY });

  // 3. Inclined Steel Conveyor Truss (`trussScaffold`) + Feed Hopper feeding the Crusher Tower
  const T = FJORD_LOCATION_PLANS.quarry.conveyor;
  trussScaffold(kit, T.minX, T.minZ, T.maxX, T.maxZ, T.y0, T.y1, {
    axis: T.axis, bayEvery: T.bayEvery, chordMat: METAL, webMat: RUST, deckY: T.y0, deckMat: RUST, legs: true,
  });
  // Inclined steel conveyor chute climbing cleanly (6-connected) from south hopper into crusher house
  kit.orthoLine(200, 41, 347, 200, 48, 333, METAL);
  kit.orthoLine(199, 41, 347, 199, 48, 333, RUST);
  kit.orthoLine(201, 41, 347, 201, 48, 333, RUST);
  // Grounded granite feed hopper at south end of conveyor (x=197..203, z=345..349)
  kit.foundation(197, 345, 203, 349, 38, CONCRETE, STONE, 6);
  kit.walls(197, 345, 203, 349, 39, 41, RUST);
  kit.box(198, 39, 346, 202, 40, 348, GRAVEL);

  // 4. Crushed Granite Scree Cone Heap east of the crusher (x=205..213, z=334..342)
  const hg = kit.top(209, 338);
  for (let k = 0; k < 5; k++) {
    kit.cylinder(209.5, 338.5, 4.0 * (1 - k / 5.6), hg + 1 + k, hg + 1 + k, k % 2 === 0 ? GRAVEL : STONE);
  }
  kit.orthoLine(204, 46, 332, 209, hg + 6, 338, METAL); // discharge chute from crusher onto heap
  kit.box(207, kit.top(207, 335) + 1, 335, 207, 45, 335, METAL); // grounded chute stanchion

  // 5. Blasting Shed (`nordicBuilding`, Falu-red Nordic timber with framed `nordicWindow`s!)
  const shed = nordicBuilding(kit, 191, 352, 203, 361, {
    id: 'rime-blasting-shed',
    floors: 1, storeyH: 4, axis: 'x',
    doors: ['w', 'n'],
    wall: DUST_WOOD, plinth: COBBLE_WALL, quoin: DUST_SANDSTONE,
    floorMat: PLANK, roofMat: CORRUGATED_STEEL, trimMat: TIMBER,
    roofStyle: 'gable', pitchOverhang: 1,
    skylights: false, lights: true, partitions: false, stairs: false,
    windows: true, windowH: 2, floorY: 39, snowDrifts: true, interior: 'workshop',
  });
  shed.location = 'rime-quarry';
  furnishWorkbench(kit, 198, 39, 359, { alongX: true, length: 4 });
  furnishCrateShelf(kit, 193, 39, 359, { alongX: true, length: 3 });

  // 6. Parked Arctic Dump Truck loaded with granite blocks + Boulder Piles & Blasting Crates
  arcticTruck(kit, 192, 340, { alongX: false, snowplow: false, colour: BUS_YELLOW, floorY });
  kit.box(191, floorY + 2, 336, 193, floorY + 2, 339, STONE); // crushed granite load in dump bed
  for (const [bx, bz, r] of [
    [168, 314, 1.8], [173, 322, 1.6], [167, 334, 2.0], [173, 342, 1.5],
    [167, 352, 1.7], [207, 351, 2.0], [209, 359, 1.6],
  ]) {
    graniteBoulder(kit, bx, bz, rng, { radius: r, snow: false });
    const topY = kit.surface(bx, bz);
    if (topY > kit.top(bx, bz)) kit.set(bx, topY + 1, bz, SAND);
  }
  supplyCrates(kit, 173, 330, { w: 2, d: 2, h: 2, floorY, mat: DUST_CRATE, tarp: true });
  supplyCrates(kit, 206, 326, { w: 2, d: 2, h: 2, mat: ACCENT }); // bright red-orange blasting powder crates!
  sandbagLine(kit, [[189, 326], [194, 326]], { height: 2, snowCap: true });
}

// -------------------------------------------------------------- 6. Pylon Ridge

function buildPylonRidge(kit) {
  const P = FJORD_LOCATION_PLANS.pylon;
  const y = 42;
  const mark = landmarkOf('pylon-ridge');

  // 1. Towering Steel Alpine Cableway/Power Pylon (`cablePylon`, rises from y=42 to y=70+!)
  const mainPylon = cablePylon(kit, P.mainPylon.cx, P.mainPylon.cz, P.mainPylon.height, {
    axis: 'z', floorY: P.mainPylon.baseY, legMat: METAL, braceMat: RUST,
  });
  // Secondary South Tension Anchor Pylon framing the alpine cableway corridor
  cablePylon(kit, P.southPylon.cx, P.southPylon.cz, P.southPylon.height, {
    axis: 'z', floorY: P.southPylon.baseY, legMat: METAL, braceMat: RUST,
  });
  kit.recordLight({ x: mainPylon.x, y: mainPylon.topY + 3, z: mainPylon.z, color: 'cool', kind: 'beacon' });
  if (mark) kit.feature('landmark', { ...mark, y: mainPylon.topY + 3 });

  // Electrical substation transformer rack & cable tension winch yard between the two pylons
  transformerRack(kit, 857, 696, { alongX: false, bays: 2, floorY: y });
  supplyCrates(kit, 848, 695, { w: 2, d: 3, h: 2, floorY: y, tarp: true });

  // 2. Cozy Falu-Red Mountain Guard Cabin (`nordicBuilding` with glowing MOLTEN hearth!)
  const cabin = nordicBuilding(kit, 817, 672, 829, 683, {
    id: 'pylon-guard-cabin',
    floors: 2, storeyH: 4, axis: 'z',
    doors: ['e', 's'],
    wall: DUST_WOOD, plinth: COBBLE_WALL, quoin: DUST_SANDSTONE,
    floorMat: PLANK, roofMat: ROOF, trimMat: TIMBER,
    roofStyle: 'gable', pitchOverhang: 1,
    skylights: false, lights: true, partitions: false, stairs: true, stairCorner: 'ne',
    windows: true, windowH: 2, floorY: y, snowDrifts: true, interior: 'empty',
  });
  cabin.location = 'pylon-ridge';
  fixBuildingLandings(kit, cabin);
  // Warm glowing MOLTEN hearth against west interior wall + chimney rising through the slate roof!
  furnishFurnaceHearth(kit, 819, y, 678, { face: '+x', height: 4, molten: true });
  kit.box(819, y + 5, 678, 819, cabin.ridge + 2, 678, SOOT_BRICK);
  kit.set(819, cabin.ridge + 3, 678, COBBLE_WALL);
  furnishTable(kit, 823, y, 677, { w: 3, d: 2 });
  furnishBunk(kit, 819, y + 4, 674, { alongX: true });
  furnishBunk(kit, 819, y + 4, 681, { alongX: true });
  furnishConsole(kit, 825, y + 4, 679, { alongX: false, length: 3, lit: true });
  // Stacked birch/spruce firewood outside the cabin's north wall
  timberStack(kit, 823, 668, { alongX: true, length: 6, rows: 2 });

  // 3. Overlook Concrete Bunker commanding Borealis Foundry (G) & the eastern plain!
  const bunker = concreteBunker(kit, 816, 688, 825, 696, {
    id: 'pylon-overlook-bunker', slits: ['w', 's'], door: 'n', height: 4,
    parapet: true, snowCap: true, lights: true, floorY: y,
  });
  bunker.location = 'pylon-ridge';

  // 4. Snow-Berm & Sandbag Firing Line along the western crest + south Y-junction MG nest!
  snowBerm(kit, [[816, 663], [816, 670]], { height: 2, packed: true });
  sandbagLine(kit, [[816, 665], [828, 665]], { height: 2, gapEvery: 6, gapWidth: 2, snowCap: true });
  snowBerm(kit, [[816, 699], [816, 706]], { height: 2, packed: true });
  sandbagLine(kit, [[817, 700], [824, 700]], { height: 2, snowCap: true });
  const nestY = kit.top(827, 720);
  kit.foundation(825, 718, 829, 722, nestY, GRAVEL, STONE);
  sandbagNest(kit, 827, 720, { facing: '-x', snowCap: true, floorY: nestY });
  concreteBarrier(kit, 833, 678, { alongX: false, length: 4 });
  concreteBarrier(kit, 833, 690, { alongX: false, length: 4 });
  snowDrift(kit, 855, 672, 862, 676, { height: 2, wallEdge: '-x' });
}

// ------------------------------------------------------------ master entrypoint

/**
 * Build all 6 Ironfjord non-flag tactical combat pockets strictly inside their
 * respective `SITE_BOXES`. Called after the 7 flag sites and before wilderness flora.
 */
export function buildLocations(kit) {
  buildWardenDepot(kit);
  buildKragDepot(kit);
  buildSkaldCrossing(kit);
  buildAvalancheGallery(kit);
  buildRimeQuarry(kit);
  buildPylonRidge(kit);

  for (const loc of FJORD_LOCATIONS) {
    kit.feature('location', {
      id: loc.id, name: loc.name, x: loc.x, z: loc.z, landmark: loc.landmark.id,
    });
  }
}
