// Flag B, Solberg Village (294, 774, targetY = 36) in Ironfjord (`fjord`):
// picture-postcard Norwegian alpine village terraced across the snowy western
// slope around a cobbled market square, crowned by a multi-tier Borgund-style
// Nordic Stave Church (spire finial y71) and a patinated-copper Grand Town Hall
// Lodge. Strictly bounded inside `SITE_BOXES.village` (216..374, 696..854),
// keeping all four converging roads, all 12 spawns, Flag B, supply cache, and
// the `flag-B-jeep` pad (280.5, 792.5) completely unobstructed.
//
// Generator code: import block IDs ONLY from `../blocks.js` (never
// `worlddata.js` or `templates.js`).

import {
  AIR, ACCENT, BARRICADE, BUS_YELLOW, COBBLE_WALL, DUST_CRATE, DUST_PLASTER,
  DUST_SANDSTONE, DUST_WOOD, GLASS, GRAVEL, MC_CLAY, MC_COBBLE, MC_GLOWSTONE,
  MC_WATER, MC_WOOL_RED, MC_WOOL_WHITE, METAL, MOLTEN, PLANK, ROOF, RUST,
  SAND, SOOT_BRICK, TEAL_SIDING, TERRACOTTA_ROOF, TIMBER, WHITE_PLASTER, WOOD,
} from '../blocks.js';
import { SITE_BOXES } from '../fjord-terrain.js';
import { FJORD_SITES } from './layout.js';
import { rect, roadClearance } from './plan.js';
import { FJORD_PALETTE, nordicBuilding, seededRandom, snowDrift } from './kit.js';
import {
  alpineBirch, arcticTruck, furnishBunk, furnishCrateShelf, furnishFurnaceHearth,
  furnishTable, furnishWorkbench, graniteBoulder, lineCells, nordicPine,
  sandbagLine, sandbagNest, stoneWall, supplyCrates, timberFence, timberStack,
} from './props.js';

/** Authoritative inclusive bounding box for Solberg Village (`SITE_BOXES.village`). */
export const VILLAGE_BOX = SITE_BOXES.village;

const SITE = FJORD_SITES.find((s) => s.site === 'village');
const FLAG = Object.freeze({ x: SITE.x, z: SITE.z });
const JEEP = SITE.vehicle;

/**
 * Iconic multi-tier Nordic Stave Church footprint in the triangular churchyard
 * wedge between `hq-west-b` and `warden-b` (completely clear of roads and spawns).
 * Centered symmetrically on `x = 272` (`cx = 272.5`).
 */
export const CHURCH_SPEC = Object.freeze({
  id: 'solberg-stave-church',
  floorY: 36,
  cx: 272,
  apse:     Object.freeze(rect(269, 730, 275, 735)),
  cloister: Object.freeze(rect(266, 735, 278, 744)),
  nave:     Object.freeze(rect(268, 735, 276, 744)),
  tower:    Object.freeze(rect(269, 744, 275, 750)),
  apseEave: 42,
  cloisterEave: 40,
  naveEave: 46,
  naveRidge: 52,
  belfryFloorY: 50,
  belfryY: 55,
  spireBaseY: 56,
  spireTopY: 68,
  crossTopY: 71,
});

/** Dressed granite village fountain / covered well on the cobbled Market Square. */
export const WELL_AT = Object.freeze({ x: 286.5, z: 779.5 });

/**
 * Twelve distinct enterable Nordic civic lodges, inns, bakeries, smithies,
 * hillside chalets & cottages framing the cobbled square and ascending the
 * snowy alpine slope (`y = 36..43`). Every lot stays >= 2 m clear of all roads,
 * spawns, flag, supply cache, and the `flag-B-jeep` pad.
 */
export const VILLAGE_BUILDINGS = Object.freeze([
  // Core Market Square & Civic Ring (courses = true in mesh-pieces 'full' tier)
  Object.freeze({
    id: 'solberg-lodge', name: 'Town Hall Lodge', tier: 'core', hard: true,
    r: rect(313, 785, 329, 796), floors: 2, storeyH: 4, axis: 'x',
    doors: ['n', 'w', 's'], wall: WHITE_PLASTER, roofMat: TERRACOTTA_ROOF,
    shutters: TEAL_SIDING, halfTimber: true, stairCorner: 'se',
    hearth: { side: 'e', molten: true }, role: 'townhall', snowDrifts: true,
  }),
  Object.freeze({
    id: 'solberg-inn', name: 'Fjellstua Alpine Inn', tier: 'core', hard: false,
    r: rect(253, 766, 267, 779), floors: 2, storeyH: 4, axis: 'z',
    doors: ['e', 's'], wall: DUST_WOOD, roofMat: ROOF,
    shutters: BARRICADE, halfTimber: false, stairCorner: 'nw',
    hearth: { side: 'w', molten: true }, role: 'inn', snowDrifts: true,
  }),
  Object.freeze({
    id: 'solberg-bakery', name: 'Solberg Bakery & Store', tier: 'core', hard: false,
    r: rect(258, 785, 271, 796), floors: 2, storeyH: 4, axis: 'x',
    doors: ['e', 'n'], wall: DUST_PLASTER, roofMat: ROOF,
    shutters: DUST_WOOD, halfTimber: false, stairCorner: 'sw',
    hearth: { side: 'w', molten: true }, role: 'bakery', snowDrifts: true,
  }),
  Object.freeze({
    id: 'solberg-south-chalet', name: 'Square Timber Chalet', tier: 'core', hard: false,
    r: rect(287, 800, 299, 810), floors: 2, storeyH: 4, axis: 'x',
    doors: ['n', 'e'], wall: WHITE_PLASTER, roofMat: ROOF,
    shutters: TEAL_SIDING, halfTimber: true, stairCorner: 'sw',
    hearth: { side: 's', molten: true }, role: 'quarters', snowDrifts: false,
  }),
  Object.freeze({
    id: 'solberg-post-house', name: 'Post & Apothecary', tier: 'core', hard: false,
    r: rect(320, 752, 331, 764), floors: 2, storeyH: 4, axis: 'z',
    doors: ['w', 's'], wall: DUST_WOOD, roofMat: ROOF,
    shutters: BARRICADE, halfTimber: false, stairCorner: 'ne',
    hearth: { side: 'n', molten: true }, role: 'office', snowDrifts: true,
  }),
  // Outer Terraced Chalets, Barn & Cottages (smooth slate/copper planes in mesh-pieces)
  Object.freeze({
    id: 'solberg-north-chalet', name: 'North Ridge Chalet', tier: 'outer', hard: false,
    r: rect(291, 720, 303, 731), floors: 2, storeyH: 4, axis: 'x',
    doors: ['s', 'w'], wall: DUST_PLASTER, roofMat: ROOF,
    shutters: TEAL_SIDING, halfTimber: false, stairCorner: 'ne',
    hearth: { side: 'n', molten: true }, role: 'quarters', snowDrifts: true,
  }),
  Object.freeze({
    id: 'solberg-east-barn', name: 'Alpine Smithy & Barn', tier: 'outer', hard: false,
    r: rect(336, 761, 348, 771), floors: 2, storeyH: 4, axis: 'x',
    doors: ['w', 's'], wall: TIMBER, roofMat: ROOF,
    shutters: null, halfTimber: false, stairCorner: 'ne',
    hearth: { side: 'e', molten: true }, role: 'smithy', snowDrifts: true,
  }),
  Object.freeze({
    id: 'solberg-hill-west', name: 'West Terrace Chalet', tier: 'outer', hard: false,
    r: rect(232, 765, 244, 776), floors: 2, storeyH: 4, axis: 'z',
    doors: ['s', 'w'], wall: DUST_WOOD, roofMat: ROOF,
    shutters: BARRICADE, halfTimber: false, stairCorner: 'ne',
    hearth: { side: 'n', molten: true }, role: 'quarters', snowDrifts: true,
  }),
  Object.freeze({
    id: 'solberg-hill-sw', name: 'Highland Copper Villa', tier: 'outer', hard: false,
    r: rect(236, 790, 248, 801), floors: 2, storeyH: 4, axis: 'x',
    doors: ['s', 'w'], wall: WHITE_PLASTER, roofMat: TERRACOTTA_ROOF,
    shutters: TEAL_SIDING, halfTimber: true, stairCorner: 'ne',
    hearth: { side: 'n', molten: true }, role: 'quarters', snowDrifts: true,
  }),
  Object.freeze({
    id: 'solberg-south-lodge', name: 'Woodcutter Lodge', tier: 'outer', hard: false,
    r: rect(273, 814, 285, 824), floors: 2, storeyH: 4, axis: 'x',
    doors: ['s', 'w'], wall: DUST_PLASTER, roofMat: ROOF,
    shutters: DUST_WOOD, halfTimber: false, stairCorner: 'ne',
    hearth: { side: 'n', molten: true }, role: 'smithy', snowDrifts: true,
  }),
]);

/** Covered Nordic timber market stalls around the Market Square margins. */
export const MARKET_STALLS = Object.freeze([
  Object.freeze({ id: 'stall-south', x0: 286, z0: 784, x1: 292, z1: 787, axis: 'x', trim: DUST_WOOD }),
  Object.freeze({ id: 'stall-west',  x0: 270, z0: 780, x1: 273, z1: 784, axis: 'z', trim: DUST_WOOD }),
]);

/** Alpine woodpile sheds (roofed timber racks near the chalets). */
export const WOODPILE_SHEDS = Object.freeze([
  Object.freeze({ x0: 263, z0: 814, x1: 269, z1: 817, axis: 'x' }),
  Object.freeze({ x0: 337, z0: 753, x1: 343, z1: 756, axis: 'x' }),
]);

/** Village street lantern posts casting warm golden pools onto the snow & cobbles. */
export const LANTERN_POSTS = Object.freeze([
  Object.freeze({ x: 282, z: 777 }),
  Object.freeze({ x: 294, z: 784 }),
  Object.freeze({ x: 306, z: 774 }),
  Object.freeze({ x: 272, z: 753 }),
  Object.freeze({ x: 311, z: 785 }),
  Object.freeze({ x: 273, z: 792 }),
  Object.freeze({ x: 251, z: 776 }),
  Object.freeze({ x: 284, z: 801 }),
]);

/** Stepped cobble village lanes connecting the Market Square to the church & hillside terraces. */
const VILLAGE_LANES = Object.freeze([
  [[286, 774], [272, 774], [268, 774]],          // Square -> Fjellstua Inn
  [[288, 776], [282, 785], [273, 790]],          // Square -> Bakery & Jeep Yard
  [[296, 780], [312, 790]],                      // Square -> Town Hall Lodge
  [[292, 786], [292, 799]],                      // Square -> South Chalet
  [[272, 751], [272, 757]],                      // Stave Church South Portal path
  [[252, 774], [245, 774], [242, 784], [242, 790]], // Hillside upper terrace lane
  [[286, 811], [280, 814]],                      // South Chalet -> Woodcutter Lodge
  [[320, 797], [320, 806]],                      // Town Hall -> SE Cottage
]);

// -------------------------------------------------------- helpers

function inBox(x, z) {
  return x >= VILLAGE_BOX.minX && x <= VILLAGE_BOX.maxX && z >= VILLAGE_BOX.minZ && z <= VILLAGE_BOX.maxZ;
}

/**
 * Fix the horizontal `roofMat` band that `steepGableRoof` places across gable
 * walls at `y = eave + 1` (directly under the triangular gable wall): replacing
 * interior gable-wall cells with a dark `TIMBER` tie-beam keeps gables visually
 * crisp and leaves zero unshaped `roofMat` cells touching `roofSkins`.
 */
function finishGableEaveBeam(kit, b) {
  const y = b.eave + 1;
  const beam = b.trimMat ?? TIMBER;
  if (b.axis === 'x') {
    for (let z = b.minZ + 1; z <= b.maxZ - 1; z++) {
      if (kit.get(b.minX, y, z) === b.roofMat) kit.set(b.minX, y, z, beam);
      if (kit.get(b.maxX, y, z) === b.roofMat) kit.set(b.maxX, y, z, beam);
    }
  } else {
    for (let x = b.minX + 1; x <= b.maxX - 1; x++) {
      if (kit.get(x, y, b.minZ) === b.roofMat) kit.set(x, y, b.minZ, beam);
      if (kit.get(x, y, b.maxZ) === b.roofMat) kit.set(x, y, b.maxZ, beam);
    }
  }
}

/**
 * Build a grounded 1:1 gable roof with zero unshaped `roofMat` gable bands
 * (cleanly compatible with `roofPitch` + `mesh-pieces/roofs.js`).
 */
function cleanGableRoof(kit, x0, z0, x1, z1, eaveY, axis, roofMat, gableMat, { overhang = 1, rafterMat = TIMBER, trussEvery = 5 } = {}) {
  const rx0 = x0 - overhang, rx1 = x1 + overhang;
  const rz0 = z0 - overhang, rz1 = z1 + overhang;
  // Support the eaves along the two load-bearing side walls only (never across gable ends)
  if (axis === 'x') {
    kit.box(x0, eaveY, z0, x1, eaveY, z0, roofMat);
    kit.box(x0, eaveY, z1, x1, eaveY, z1, roofMat);
    kit.box(x0, eaveY, z0 + 1, x0, eaveY, z1 - 1, rafterMat);
    kit.box(x1, eaveY, z0 + 1, x1, eaveY, z1 - 1, rafterMat);
  } else {
    kit.box(x0, eaveY, z0, x0, eaveY, z1, roofMat);
    kit.box(x1, eaveY, z0, x1, eaveY, z1, roofMat);
    kit.box(x0 + 1, eaveY, z0, x1 - 1, eaveY, z0, rafterMat);
    kit.box(x0 + 1, eaveY, z1, x1 - 1, eaveY, z1, rafterMat);
  }
  return kit.gableRoof(rx0, rz0, rx1, rz1, eaveY, axis, roofMat, gableMat, { trussMat: rafterMat, trussEvery });
}

/** Check whether interior footprint `[x0..x1] x [z0..z1]` avoids building doors & stairs. */
function interiorClear(b, x0, z0, x1, z1) {
  for (const s of b.stairs ?? []) {
    if (x0 <= s.x1 + 1 && x1 >= s.x0 - 1 && z0 <= s.z1 + 1 && z1 >= s.z0 - 1) return false;
  }
  for (const d of b.doors ?? []) {
    const dx0 = d.face[1] === 'z' ? d.u0 - 1 : d.line - 2;
    const dx1 = d.face[1] === 'z' ? d.u1 + 1 : d.line + 2;
    const dz0 = d.face[1] === 'z' ? d.line - 2 : d.u0 - 1;
    const dz1 = d.face[1] === 'z' ? d.line + 2 : d.u1 + 1;
    if (x0 <= dx1 && x1 >= dx0 && z0 <= dz1 && z1 >= dz0) return false;
  }
  return true;
}

// --------------------------------------------------- 1. Iconic Nordic Stave Church

/**
 * Multi-tier Borgund-inspired Norwegian Stave Church (`solberg-stave-church`):
 *  - Tier 1: Lower cloister ambulatory (`Svalgang`) with 1:1 dark slate lean-to roofs
 *  - Tier 2: Soaring dark tarred `TIMBER` stave nave with arched clerestory windows,
 *    warm amber `MC_GLOWSTONE` chandeliers, pews, north altar apse w/ `MOLTEN`
 *    sanctuary brazier, and steep 1:1 Norwegian slate gable roofs
 *  - Tier 3: South bell tower (`y36..55`) with walkable interior spiral stairs up
 *    to the open belfry perch (`y50`), bronze bell, flared cornice, tapered slate
 *    spire (`y56..68`, revolved smoothly in `fjord-village.js`), and iron cross (`y71`).
 */
function buildStaveChurch(kit) {
  const C = CHURCH_SPEC;
  const y = C.floorY; // 36
  const { apse, cloister, nave, tower } = C;
  const windowRuns = [];
  const doorRecords = [];
  const lampRecords = [];
  const stairRecords = [];

  // 1. Solid grounded granite cobble plinth & interior plank/ashlar floor
  kit.foundation(apse.minX, apse.minZ, apse.maxX, apse.maxZ, y, DUST_SANDSTONE, COBBLE_WALL, 18);
  kit.foundation(cloister.minX, cloister.minZ, cloister.maxX, cloister.maxZ, y, PLANK, COBBLE_WALL, 22);
  kit.foundation(tower.minX, tower.minZ, tower.maxX, tower.maxZ, y, DUST_SANDSTONE, COBBLE_WALL, 38);

  // Dressed granite sanctuary aisle running south portal -> nave -> north altar
  kit.box(C.cx - 1, y, apse.minZ + 1, C.cx + 1, y, tower.maxZ, DUST_SANDSTONE);

  // 2. North Chancel / Altar Apse (269..275, 730..735, eave y42)
  kit.walls(apse.minX, apse.minZ, apse.maxX, apse.maxZ, y + 1, C.apseEave, TIMBER);
  kit.walls(apse.minX, apse.minZ, apse.maxX, apse.maxZ, y + 1, y + 2, COBBLE_WALL);
  for (const [qx, qz] of [[apse.minX, apse.minZ], [apse.maxX, apse.minZ]]) {
    kit.box(qx, y + 1, qz, qx, C.apseEave, qz, DUST_SANDSTONE);
  }
  // Open chancel arch into the nave (z = 735)
  kit.clear(C.cx - 2, y + 1, apse.maxZ, C.cx + 2, y + 5, apse.maxZ);
  // Arched apse sanctuary windows (north triple lancet + east/west single lancets)
  kit.box(C.cx - 1, y + 3, apse.minZ, C.cx + 1, y + 5, apse.minZ, GLASS);
  windowRuns.push({ face: '-z', line: apse.minZ, u0: C.cx - 1, u1: C.cx + 1, y0: y + 3, y1: y + 5, arched: true });
  kit.box(apse.minX, y + 3, 732, apse.minX, y + 5, 732, GLASS);
  kit.box(apse.maxX, y + 3, 732, apse.maxX, y + 5, 732, GLASS);
  windowRuns.push({ face: '-x', line: apse.minX, u0: 732, u1: 732, y0: y + 3, y1: y + 5, arched: true });
  windowRuns.push({ face: '+x', line: apse.maxX, u0: 732, u1: 732, y0: y + 3, y1: y + 5, arched: true });

  // Raised altar dais, ornate altar table, glowing MOLTEN brazier & warm candle pedestals
  kit.box(apse.minX + 1, y + 1, apse.minZ + 1, apse.maxX - 1, y + 1, apse.minZ + 3, DUST_SANDSTONE);
  kit.box(C.cx - 1, y + 2, apse.minZ + 1, C.cx + 1, y + 2, apse.minZ + 1, TIMBER);
  kit.set(C.cx, y + 3, apse.minZ + 1, MOLTEN);
  kit.box(C.cx - 2, y + 2, apse.minZ + 1, C.cx - 2, y + 2, apse.minZ + 1, DUST_SANDSTONE);
  kit.box(C.cx + 2, y + 2, apse.minZ + 1, C.cx + 2, y + 2, apse.minZ + 1, DUST_SANDSTONE);
  kit.set(C.cx - 2, y + 3, apse.minZ + 1, MC_GLOWSTONE);
  kit.set(C.cx + 2, y + 3, apse.minZ + 1, MC_GLOWSTONE);
  lampRecords.push(
    { x: C.cx - 2, y: y + 3, z: apse.minZ + 1, mount: 'post', material: MC_GLOWSTONE },
    { x: C.cx + 2, y: y + 3, z: apse.minZ + 1, mount: 'post', material: MC_GLOWSTONE },
  );

  // Chancel pitched slate roof (eave y43 -> ridge y47)
  cleanGableRoof(kit, apse.minX, apse.minZ, apse.maxX, apse.maxZ, C.apseEave + 1, 'z', ROOF, TIMBER, { overhang: 1 });

  // 3. Lower Cloister Ambulatory / Svalgang Wings (x = 266..268 & 276..278, z = 735..744)
  // Walls rise up to `cloisterEave` (y40) so the outer 1 m overhanging eave blocks connect face-to-face (0 pins!).
  kit.walls(cloister.minX, cloister.minZ, cloister.maxX, cloister.maxZ, y + 1, C.cloisterEave, TIMBER);
  kit.walls(cloister.minX, cloister.minZ, cloister.maxX, cloister.maxZ, y + 1, y + 1, COBBLE_WALL);
  kit.clear(cloister.minX + 1, y + 1, cloister.minZ + 1, cloister.maxX - 1, C.cloisterEave, cloister.maxZ - 1);
  // Cloister outer doors (west & east tactical flanks) + glazed cloister windows
  kit.clear(cloister.minX, y + 1, 739, cloister.minX, y + 3, 740);
  kit.clear(cloister.maxX, y + 1, 739, cloister.maxX, y + 3, 740);
  doorRecords.push(
    { face: '-x', line: cloister.minX, u0: 739, u1: 740, y0: y + 1, y1: y + 3, arch: true },
    { face: '+x', line: cloister.maxX, u0: 739, u1: 740, y0: y + 1, y1: y + 3, arch: true },
  );
  for (const wz of [737, 742]) {
    kit.box(cloister.minX, y + 2, wz, cloister.minX, y + 3, wz, GLASS);
    kit.box(cloister.maxX, y + 2, wz, cloister.maxX, y + 3, wz, GLASS);
    windowRuns.push(
      { face: '-x', line: cloister.minX, u0: wz, u1: wz, y0: y + 2, y1: y + 3, arched: false },
      { face: '+x', line: cloister.maxX, u0: wz, u1: wz, y0: y + 2, y1: y + 3, arched: false },
    );
  }
  // Cloister north/south end walls solid up to lean-to slope
  kit.box(cloister.minX + 1, y + 1, cloister.minZ, nave.minX - 1, C.cloisterEave + 1, cloister.minZ, TIMBER);
  kit.box(nave.maxX + 1, y + 1, cloister.minZ, cloister.maxX - 1, C.cloisterEave + 1, cloister.minZ, TIMBER);
  kit.box(cloister.minX + 1, y + 1, cloister.maxZ, nave.minX - 1, C.cloisterEave + 1, cloister.maxZ, TIMBER);
  kit.box(nave.maxX + 1, y + 1, cloister.maxZ, cloister.maxX - 1, C.cloisterEave + 1, cloister.maxZ, TIMBER);

  // 4. Main Vaulted Stave Nave (268..276, 735..744, eave y46)
  kit.walls(nave.minX, nave.minZ, nave.maxX, nave.maxZ, y + 1, C.naveEave, TIMBER);
  kit.walls(nave.minX, nave.minZ, nave.maxX, nave.maxZ, y + 1, y + 2, COBBLE_WALL);
  for (const [qx, qz] of [[nave.minX, nave.minZ], [nave.maxX, nave.minZ], [nave.minX, nave.maxZ], [nave.maxX, nave.maxZ]]) {
    kit.box(qx, y + 1, qz, qx, C.naveEave, qz, DUST_SANDSTONE);
  }
  // Re-open chancel arch (north) and side cloister arches (west & east) inside nave
  kit.clear(C.cx - 2, y + 1, nave.minZ, C.cx + 2, y + 5, nave.minZ);
  kit.clear(nave.minX, y + 1, 738, nave.minX, y + 3, 741);
  kit.clear(nave.maxX, y + 1, 738, nave.maxX, y + 3, 741);

  // Tier 1 Cloister lean-to slate skirt roofs (1:1 slope against nave walls -> roofPitch + roofSkins!)
  for (let z = cloister.minZ; z <= cloister.maxZ; z++) {
    // West skirt climbing +x: x=265@y40, x=266@y41, x=267@y42
    kit.set(cloister.minX - 1, C.cloisterEave, z, ROOF);
    kit.set(cloister.minX,     C.cloisterEave + 1, z, ROOF);
    kit.set(cloister.minX + 1, C.cloisterEave + 2, z, ROOF);
    // Support purlin under inner skirt course
    kit.set(cloister.minX + 1, C.cloisterEave + 1, z, TIMBER);
    // East skirt climbing -x: x=279@y40, x=278@y41, x=277@y42
    kit.set(cloister.maxX + 1, C.cloisterEave, z, ROOF);
    kit.set(cloister.maxX,     C.cloisterEave + 1, z, ROOF);
    kit.set(cloister.maxX - 1, C.cloisterEave + 2, z, ROOF);
    kit.set(cloister.maxX - 1, C.cloisterEave + 1, z, TIMBER);
  }

  // Tall arched clerestory lancet windows on east & west upper nave walls (y43..45)
  for (const wz of [737, 740, 742]) {
    kit.box(nave.minX, y + 7, wz, nave.minX, y + 9, wz, GLASS);
    kit.box(nave.maxX, y + 7, wz, nave.maxX, y + 9, wz, GLASS);
    windowRuns.push(
      { face: '-x', line: nave.minX, u0: wz, u1: wz, y0: y + 7, y1: y + 9, arched: true },
      { face: '+x', line: nave.maxX, u0: wz, u1: wz, y0: y + 7, y1: y + 9, arched: true },
    );
  }

  // Sanctuary interior: blonde spruce pews (leaving chancel arch z=735 & side doors z=739..740 clear!)
  // + heavy nave timber stave pillars, collar beams, king-post truss & hanging amber chandeliers
  for (const pz of [737, 742]) {
    kit.box(nave.minX + 1, y + 1, pz, C.cx - 2, y + 1, pz, PLANK);
    kit.box(C.cx + 2, y + 1, pz, nave.maxX - 1, y + 1, pz, PLANK);
    kit.box(nave.minX + 1, y + 1, pz, nave.minX + 1, C.naveEave, pz, TIMBER);
    kit.box(nave.maxX - 1, y + 1, pz, nave.maxX - 1, C.naveEave, pz, TIMBER);
    kit.box(nave.minX + 1, C.naveEave, pz, nave.maxX - 1, C.naveEave, pz, TIMBER);
    // Authentic Nordic stave king-post rising from collar-beam to ridge (0 roof pins!)
    kit.box(C.cx, C.naveEave + 1, pz, C.cx, C.naveRidge - 1, pz, TIMBER);
    // Warm amber chandelier block recessed in centre of collar beam + hanging glow globe
    kit.set(C.cx, C.naveEave, pz, MC_GLOWSTONE);
    kit.set(C.cx, C.naveEave - 1, pz, MC_GLOWSTONE);
    lampRecords.push({ x: C.cx, y: C.naveEave - 1, z: pz, mount: 'ceiling', material: MC_GLOWSTONE });
  }
  // Tier 2 Nave steep 1:1 Norwegian slate roof (eave y47 -> ridge y52)
  cleanGableRoof(kit, nave.minX, nave.minZ, nave.maxX, nave.maxZ, C.naveEave + 1, 'z', ROOF, TIMBER, { overhang: 1, trussEvery: 12 });
  // Carved dark-timber Nordic dragon-prow gable finial on north ridge peak
  kit.set(C.cx, C.naveRidge + 1, nave.minZ - 1, TIMBER);

  // 5. Grand South Stave Belfry & Soaring Spire Tower (269..275, 744..750, belfry y55, cross y71)
  kit.walls(tower.minX, tower.minZ, tower.maxX, tower.maxZ, y + 1, C.belfryY, TIMBER);
  kit.walls(tower.minX, tower.minZ, tower.maxX, tower.maxZ, y + 1, y + 2, COBBLE_WALL);
  for (const [qx, qz] of [[tower.minX, tower.minZ], [tower.maxX, tower.minZ], [tower.minX, tower.maxZ], [tower.maxX, tower.maxZ]]) {
    kit.box(qx, y + 1, qz, qx, C.belfryY, qz, DUST_SANDSTONE);
  }
  kit.clear(tower.minX + 1, y + 1, tower.minZ + 1, tower.maxX - 1, C.belfryY - 1, tower.maxZ - 1);

  // Grand South Portal (3 wide x 4 tall) facing Market Square + Nave Vestibule Arch (north)
  kit.clear(C.cx - 1, y + 1, tower.maxZ, C.cx + 1, y + 4, tower.maxZ);
  kit.clear(C.cx - 1, y + 1, tower.minZ, C.cx + 1, y + 4, tower.minZ);
  doorRecords.push({ face: '+z', line: tower.maxZ, u0: C.cx - 1, u1: C.cx + 1, y0: y + 1, y1: y + 4, arch: true });

  // Tall arched tower shaft lancet windows (south, west & east faces)
  for (const [wy0, wy1] of [[y + 7, y + 9], [y + 11, y + 13]]) {
    kit.box(C.cx, wy0, tower.maxZ, C.cx, wy1, tower.maxZ, GLASS);
    kit.box(tower.minX, wy0, 747, tower.minX, wy1, 747, GLASS);
    kit.box(tower.maxX, wy0, 747, tower.maxX, wy1, 747, GLASS);
    windowRuns.push(
      { face: '+z', line: tower.maxZ, u0: C.cx, u1: C.cx, y0: wy0, y1: wy1, arched: true },
      { face: '-x', line: tower.minX, u0: 747, u1: 747, y0: wy0, y1: wy1, arched: true },
      { face: '+x', line: tower.maxX, u0: 747, u1: 747, y0: wy0, y1: wy1, arched: true },
    );
  }

  // Walkable interior spiral wooden staircase climbing 5x5 tower shaft from y36 -> y50 Belfry Overlook!
  // Flight 1 (west inner wall x=270, rising -z from z=749 to z=746 onto NW landing 745@y40)
  for (let s = 0; s < 4; s++) kit.box(270, y + 1, 749 - s, 270, y + 1 + s, 749 - s, PLANK);
  kit.set(270, y + 4, 745, PLANK); // NW landing y40
  stairRecords.push({ x0: 270, y0: y + 1, z0: 746, x1: 270, y1: y + 4, z1: 749, rise: '-z', material: PLANK });

  // Flight 2 (north inner wall z=745, rising +x from x=271 to x=273 onto NE landing 274@y43)
  for (let s = 0; s < 3; s++) kit.set(271 + s, y + 5 + s, 745, PLANK);
  kit.set(274, y + 7, 745, PLANK); // NE landing y43
  stairRecords.push({ x0: 271, y0: y + 5, z0: 745, x1: 273, y1: y + 7, z1: 745, rise: '+x', material: PLANK });

  // Flight 3 (east inner wall x=274, rising +z from z=746 to z=748 onto SE landing 749@y46)
  for (let s = 0; s < 3; s++) kit.set(274, y + 8 + s, 746 + s, PLANK);
  kit.set(274, y + 10, 749, PLANK); // SE landing y46
  stairRecords.push({ x0: 274, y0: y + 8, z0: 746, x1: 274, y1: y + 10, z1: 748, rise: '+z', material: PLANK });

  // Flight 4 (south inner wall z=749, rising -x from x=273 to x=271 onto SW Belfry Deck y50)
  for (let s = 0; s < 3; s++) kit.set(273 - s, y + 11 + s, 749, PLANK);
  stairRecords.push({ x0: 271, y0: y + 11, z0: 749, x1: 273, y1: y + 13, z1: 749, rise: '-x', material: PLANK });

  // Belfry Overlook Floor (y = 50) with clean open stairwell hatch above Flight 4 (271..273, 749)
  kit.box(tower.minX + 1, C.belfryFloorY, tower.minZ + 1, tower.maxX - 1, C.belfryFloorY, tower.maxZ - 1, PLANK);
  kit.clear(271, C.belfryFloorY, 749, 274, C.belfryFloorY, 749);
  // Warm tower wall sconces lighting the stairwell
  kit.set(274, y + 5, 747, MC_GLOWSTONE);
  kit.set(270, y + 10, 747, MC_GLOWSTONE);
  lampRecords.push(
    { x: 274, y: y + 5, z: 747, mount: 'wall', face: '-x', material: MC_GLOWSTONE },
    { x: 270, y: y + 10, z: 747, mount: 'wall', face: '+x', material: MC_GLOWSTONE },
  );

  // Belfry Bell Chamber (y = 51..55): open panoramic 3x3 arches on all 4 sides + timber louvre bar
  for (const [ax, az, bx, bz] of [
    [C.cx - 1, tower.minZ, C.cx + 1, tower.minZ],
    [C.cx - 1, tower.maxZ, C.cx + 1, tower.maxZ],
    [tower.minX, 746, tower.minX, 748],
    [tower.maxX, 746, tower.maxX, 748],
  ]) {
    kit.clear(ax, C.belfryFloorY + 2, az, bx, C.belfryY - 1, bz);
    kit.box(ax, C.belfryY - 1, az, bx, C.belfryY - 1, bz, TIMBER);
  }
  // Flared belfry cornice (y = 55) + heavy iron ceiling crossbeams carrying the hanging bronze bell (0 pins!)
  kit.box(tower.minX - 1, C.belfryY, tower.minZ - 1, tower.maxX + 1, C.belfryY, tower.maxZ + 1, TIMBER);
  kit.clear(tower.minX + 1, C.belfryY, tower.minZ + 1, tower.maxX - 1, C.belfryY, tower.maxZ - 1);
  kit.box(tower.minX + 1, C.belfryY, 747, tower.maxX - 1, C.belfryY, 747, METAL);
  kit.box(C.cx, C.belfryY, tower.minZ + 1, C.cx, C.belfryY, tower.maxZ - 1, METAL);
  // Hanging bronze church bell (matches conquest-soundscape.js bell at Flag B!) + belfry lamp
  kit.set(C.cx, C.belfryY - 1, 747, METAL);
  kit.set(C.cx, C.belfryY - 2, 747, BUS_YELLOW);
  kit.set(C.cx, C.belfryY - 1, 746, MC_GLOWSTONE);
  lampRecords.push({ x: C.cx, y: C.belfryY - 1, z: 746, mount: 'ceiling', material: MC_GLOWSTONE });

  // 6. Tier 3 Soaring Tapered Norwegian Slate Spire (y = 56..68, ROOF) + Iron Cross (y = 69..71)
  // Four clean concentric square pyramid rings (0.25m twin + smooth revolve piece in fjord-village.js)
  const spireTiers = [
    [56, 58, 3], // 7x7: 269..275, 744..750
    [59, 62, 2], // 5x5: 270..274, 745..749
    [63, 66, 1], // 3x3: 271..273, 746..748
    [67, 68, 0], // 1x1: 272, 747
  ];
  for (const [y0, y1, half] of spireTiers) {
    for (let yy = y0; yy <= y1; yy++) {
      if (half >= 1) {
        kit.walls(C.cx - half, 747 - half, C.cx + half, 747 + half, yy, yy, ROOF);
        // Step-in ring cap on transition layers guarantees 100% vertical face-contact support (0 pins!)
        if (yy === y1 && half >= 1) {
          kit.walls(C.cx - (half - 1), 747 - (half - 1), C.cx + (half - 1), 747 + (half - 1), yy, yy, ROOF);
        }
      } else {
        kit.set(C.cx, yy, 747, ROOF);
      }
    }
  }
  // Slender Norwegian iron cross finial topping out at y71
  kit.box(C.cx, C.spireTopY + 1, 747, C.cx, C.crossTopY, 747, METAL);
  kit.box(C.cx - 1, C.crossTopY - 1, 747, C.cx + 1, C.crossTopY - 1, 747, METAL);

  // Windward snowdrift against west & north church plinth
  snowDrift(kit, apse.minX - 2, apse.minZ - 1, apse.minX - 1, apse.maxZ - 1, { height: 2, wallEdge: '+x' });

  kit.feature('building', {
    id: C.id,
    flag: 'B',
    church: true,
    minX: cloister.minX, minZ: cloister.minZ, maxX: cloister.maxX, maxZ: cloister.maxZ,
    floorY: y, eave: C.naveEave, ridge: C.crossTopY,
    enterable: true, hard: true,
    windows: windowRuns,
    doors: doorRecords,
    stairs: stairRecords,
    lamps: lampRecords,
  });
  kit.feature('hard-building', {
    flag: 'B', id: C.id,
    minX: nave.minX, minZ: nave.minZ, maxX: nave.maxX, maxZ: tower.maxZ,
  });
  kit.feature('landmark', {
    id: C.id, kind: 'church spire', x: C.cx + 0.5, y: C.crossTopY, z: 747.5, primary: true,
  });
}

// --------------------------------------------------- 2. Chalets, Inn, Bakery & Town Hall

/**
 * Add bespoke warm interiors (glowing `MOLTEN` fireplace hearths w/ soot-brick
 * chimneys rising cleanly through the roofline, oak banquet tables, barracks
 * bunks, workbenches, crate shelving) to each enterable Nordic building while
 * preserving unobstructed doorways and stairs.
 */
function furnishNordicInterior(kit, b, spec) {
  const { minX: ax, maxX: bx, minZ: az, maxZ: bz, floorY: y, floors, storeyH } = b;
  const mx = (ax + bx) >> 1, mz = (az + bz) >> 1;
  const hearths = [];

  // 1. Glowing MOLTEN fireplace hearth + vertical soot-brick chimney breast
  if (spec.hearth) {
    let hx = mx, hz = mz, face = '-z';
    if (spec.hearth.side === 'e') { hx = bx - 2; hz = mz; face = '-x'; }
    else if (spec.hearth.side === 'w') { hx = ax + 2; hz = mz; face = '+x'; }
    else if (spec.hearth.side === 'n') { hx = mx; hz = az + 2; face = '+z'; }
    else if (spec.hearth.side === 's') { hx = mx; hz = bz - 2; face = '-z'; }

    if (interiorClear(b, hx - 1, hz - 1, hx + 1, hz + 1)) {
      furnishFurnaceHearth(kit, hx, y, hz, { face, height: storeyH - 1, molten: spec.hearth.molten });
      // Narrow 1x1 soot-brick chimney flue rising cleanly through the roofline with a dressed granite cap
      const flueTop = b.ridge + 1;
      kit.box(hx, y + storeyH, hz, hx, flueTop, hz, SOOT_BRICK);
      kit.set(hx, flueTop + 1, hz, DUST_SANDSTONE); // stone chimney cap
      const grateX = face === '-x' ? hx - 1 : face === '+x' ? hx + 1 : hx;
      const grateZ = face === '-z' ? hz - 1 : face === '+z' ? hz + 1 : hz;
      hearths.push({ x: grateX, y: y + 2, z: grateZ, face });
    }
  }

  // 2. Role-specific interior furnishings (strictly clear of doors, stairs & hearth)
  const avoidHearth = (x0, z0, x1, z1) => !hearths.some((h) => x0 <= h.x + 2 && x1 >= h.x - 2 && z0 <= h.z + 2 && z1 >= h.z - 2);
  const canPlace = (x0, z0, x1, z1) => x0 > ax && x1 < bx && z0 > az && z1 < bz && interiorClear(b, x0, z0, x1, z1) && avoidHearth(x0, z0, x1, z1);

  if (spec.role === 'townhall') {
    // Grand council banquet table on ground floor + warm upstairs study/crates
    if (canPlace(ax + 4, mz - 1, ax + 7, mz + 1)) furnishTable(kit, ax + 4, y, mz - 1, { w: 4, d: 2 });
    if (canPlace(ax + 2, az + 1, ax + 5, az + 1)) furnishCrateShelf(kit, ax + 2, y, az + 1, { alongX: true, length: 4 });
    if (floors >= 2) {
      const y2 = y + storeyH;
      if (canPlace(ax + 3, az + 2, ax + 5, az + 3)) furnishTable(kit, ax + 3, y2, az + 2, { w: 3, d: 2 });
      if (canPlace(bx - 5, az + 1, bx - 3, az + 1)) furnishBunk(kit, bx - 5, y2, az + 1, { alongX: true, blanket: MC_WOOL_RED });
    }
  } else if (spec.role === 'inn') {
    // Long alpine tavern tables & upstairs guest bunks
    if (canPlace(mx - 1, az + 2, mx + 1, az + 4)) furnishTable(kit, mx - 1, y, az + 2, { w: 3, d: 2 });
    if (canPlace(mx - 1, bz - 4, mx + 1, bz - 3)) furnishTable(kit, mx - 1, y, bz - 4, { w: 3, d: 2 });
    if (floors >= 2) {
      const y2 = y + storeyH;
      if (canPlace(bx - 4, az + 1, bx - 2, az + 1)) furnishBunk(kit, bx - 4, y2, az + 1, { alongX: true, blanket: MC_WOOL_RED });
      if (canPlace(bx - 4, bz - 2, bx - 2, bz - 2)) furnishBunk(kit, bx - 4, y2, bz - 2, { alongX: true, blanket: MC_WOOL_WHITE });
    }
  } else if (spec.role === 'bakery') {
    if (canPlace(ax + 4, bz - 2, ax + 7, bz - 2)) furnishCrateShelf(kit, ax + 4, y, bz - 2, { alongX: true, length: 4 });
    if (canPlace(bx - 4, az + 2, bx - 2, az + 3)) furnishTable(kit, bx - 4, y, az + 2, { w: 3, d: 2 });
  } else if (spec.role === 'smithy') {
    if (canPlace(ax + 2, az + 1, ax + 5, az + 1)) furnishWorkbench(kit, ax + 2, y, az + 1, { alongX: true, length: 4 });
    if (canPlace(ax + 2, bz - 2, ax + 5, bz - 2)) furnishCrateShelf(kit, ax + 2, y, bz - 2, { alongX: true, length: 4 });
  } else if (spec.role === 'office') {
    if (canPlace(mx - 1, mz - 1, mx + 1, mz)) furnishTable(kit, mx - 1, y, mz - 1, { w: 3, d: 2 });
    if (canPlace(bx - 4, bz - 2, bx - 1, bz - 2)) furnishCrateShelf(kit, bx - 4, y, bz - 2, { alongX: true, length: 3 });
  } else {
    // Cozy Nordic quarters: bunk bed + table or supply rack
    if (canPlace(ax + 2, bz - 2, ax + 4, bz - 2)) furnishBunk(kit, ax + 2, y, bz - 2, { alongX: true, blanket: MC_WOOL_RED });
    if (canPlace(bx - 4, az + 2, bx - 2, az + 3)) furnishTable(kit, bx - 4, y, az + 2, { w: 3, d: 2 });
  }

  b.hearths = hearths;
  b.villageSpec = spec;
}

function buildBuildings(kit) {
  for (const spec of VILLAGE_BUILDINGS) {
    const { r } = spec;
    const b = nordicBuilding(kit, r.minX, r.minZ, r.maxX, r.maxZ, {
      id: spec.id,
      flag: 'B',
      hard: spec.hard,
      floors: spec.floors,
      storeyH: spec.storeyH,
      axis: spec.axis,
      doors: spec.doors,
      wall: spec.wall,
      plinth: COBBLE_WALL,
      quoin: DUST_SANDSTONE,
      floorMat: PLANK,
      roofMat: spec.roofMat,
      gableMat: spec.wall,
      trimMat: TIMBER,
      roofStyle: 'gable',
      pitchOverhang: 1,
      skylights: false,
      lights: true,
      lightMat: MC_GLOWSTONE,
      partitions: false,
      stairs: spec.floors > 1,
      stairCorner: spec.stairCorner,
      windows: true,
      windowH: 2,
      snowDrifts: spec.snowDrifts,
      interior: 'empty',
    });
    finishGableEaveBeam(kit, b);
    furnishNordicInterior(kit, b, spec);
  }
}

// --------------------------------------------------- 3. Cobbled Market Square, Well & Stalls

function buildMarketSquare(kit) {
  // Organic cobbled market plaza centered on Flag B (294, 774), leaving roads untouched
  for (let z = FLAG.z - 22; z <= FLAG.z + 24; z++) {
    for (let x = FLAG.x - 24; x <= FLAG.x + 22; x++) {
      if (!inBox(x, z)) continue;
      if (kit.isRoad(x, z, 0.2) || kit.isWater(x, z)) continue;
      const dx = (x + 0.5 - (FLAG.x - 1)) / 21;
      const dz = (z + 0.5 - (FLAG.z + 2)) / 20;
      const d = Math.hypot(dx, dz);
      if (d > 1.0) continue;
      const g = kit.top(x, z);
      // Only paint exposed natural terrain top (never overwrite building floors)
      if (kit.surface(x, z) !== g) continue;
      // Decorative dressed granite border curb around the inner flag plaza
      const ring = Math.hypot(x + 0.5 - FLAG.x, z + 0.5 - FLAG.z);
      kit.paint(x, z, ring >= 6.5 && ring <= 7.5 ? DUST_SANDSTONE : MC_COBBLE);
    }
  }

  // Stepped cobble village lanes connecting square -> church, inn, bakery, town hall & upper terraces
  for (const lane of VILLAGE_LANES) {
    for (let i = 1; i < lane.length; i++) {
      for (const [x, z] of lineCells(lane[i - 1][0], lane[i - 1][1], lane[i][0], lane[i][1])) {
        for (let dz = -1; dz <= 1; dz++) {
          for (let dx = -1; dx <= 1; dx++) {
            const cx = x + dx, cz = z + dz;
            if (!inBox(cx, cz) || kit.isRoad(cx, cz, 0.2)) continue;
            if (kit.surface(cx, cz) !== kit.top(cx, cz)) continue;
            kit.paint(cx, cz, MC_COBBLE);
          }
        }
      }
    }
  }

  // Dressed Granite Village Well / Fountain (WELL_AT = 286.5, 779.5) — smooth revolved kerb + roof!
  const wx = Math.floor(WELL_AT.x), wz = Math.floor(WELL_AT.z);
  const wg = kit.top(wx, wz);
  kit.cylinder(WELL_AT.x, WELL_AT.z, 1.6, wg + 1, wg + 1, COBBLE_WALL);
  kit.set(wx, wg, wz, MC_CLAY); // frozen glacial ice / cold water mirror at basin center
  for (const [dx, dz] of [[-1, -1], [1, 1]]) {
    kit.box(wx + dx, wg + 2, wz + dz, wx + dx, wg + 3, wz + dz, TIMBER);
  }
  kit.box(wx - 1, wg + 4, wz - 1, wx + 1, wg + 4, wz + 1, ROOF);
  kit.feature('cover', { cover: 'well', x: WELL_AT.x, z: WELL_AT.z, y: wg + 1, height: 1 });

  // Covered Nordic Timber Market Stalls (solid posts, plank counter, crate wares, striped timber awning + lantern)
  for (const st of MARKET_STALLS) {
    const g = kit.maxTop(st.x0, st.z0, st.x1, st.z1);
    kit.foundation(st.x0, st.z0, st.x1, st.z1, g, MC_COBBLE, COBBLE_WALL, 5);
    // 4 dark timber corner posts
    for (const [px, pz] of [[st.x0, st.z0], [st.x1, st.z0], [st.x0, st.z1], [st.x1, st.z1]]) {
      kit.box(px, g + 1, pz, px, g + 3, pz, TIMBER);
    }
    // Counter bench + Nordic goods crates + vibrant Nordic painted awning canopy
    if (st.axis === 'x') {
      kit.box(st.x0 + 1, g + 1, st.z1, st.x1 - 1, g + 1, st.z1, PLANK);
      kit.set(st.x0 + 1, g + 1, st.z0, DUST_CRATE);
      kit.set(st.x1 - 1, g + 1, st.z0, DUST_CRATE);
      kit.box(st.x0, g + 3, st.z0, st.x1, g + 3, st.z0, TIMBER);
      for (let x = st.x0; x <= st.x1; x++) {
        kit.box(x, g + 4, st.z0, x, g + 4, st.z1, (x & 1) === 0 ? st.trim : WHITE_PLASTER);
      }
      kit.set((st.x0 + st.x1) >> 1, g + 3, st.z1, MC_GLOWSTONE);
    } else {
      kit.box(st.x1, g + 1, st.z0 + 1, st.x1, g + 1, st.z1 - 1, PLANK);
      kit.set(st.x0, g + 1, st.z0 + 1, DUST_CRATE);
      kit.set(st.x0, g + 1, st.z1 - 1, DUST_CRATE);
      kit.box(st.x0, g + 3, st.z0, st.x0, g + 3, st.z1, TIMBER);
      for (let z = st.z0; z <= st.z1; z++) {
        kit.box(st.x0, g + 4, z, st.x1, g + 4, z, (z & 1) === 0 ? st.trim : WHITE_PLASTER);
      }
      kit.set(st.x1, g + 3, (st.z0 + st.z1) >> 1, MC_GLOWSTONE);
    }
    kit.feature('cover', { cover: 'stall', id: st.id, minX: st.x0, minZ: st.z0, maxX: st.x1, maxZ: st.z1, floorY: g, height: 4 });
  }

  // Alpine Woodpile Sheds (timber log stacks under sheltered plank canopies)
  for (const sh of WOODPILE_SHEDS) {
    const g = kit.maxTop(sh.x0, sh.z0, sh.x1, sh.z1);
    kit.foundation(sh.x0, sh.z0, sh.x1, sh.z1, g, GRAVEL, COBBLE_WALL, 4);
    for (const [px, pz] of [[sh.x0, sh.z0], [sh.x1, sh.z0], [sh.x0, sh.z1], [sh.x1, sh.z1]]) {
      kit.box(px, g + 1, pz, px, g + 3, pz, TIMBER);
    }
    kit.box(sh.x0 + 1, g + 1, sh.z0 + 1, sh.x1 - 1, g + 2, sh.z1 - 1, WOOD);
    kit.box(sh.x0, g + 3, sh.z0, sh.x1, g + 3, sh.z1, PLANK);
    kit.feature('cover', { cover: 'woodpile', minX: sh.x0, minZ: sh.z0, maxX: sh.x1, maxZ: sh.z1, height: 3 });
  }

  // Warm Nordic street lantern posts lighting the square, churchyard & lanes
  for (const lp of LANTERN_POSTS) {
    if (!inBox(lp.x, lp.z) || kit.isRoad(lp.x, lp.z, 1.0)) continue;
    const g = kit.top(lp.x, lp.z);
    if (kit.surface(lp.x, lp.z) !== g) continue;
    kit.box(lp.x, g + 1, lp.z, lp.x, g + 3, lp.z, TIMBER);
    kit.set(lp.x, g + 4, lp.z, MC_GLOWSTONE);
    kit.feature('lantern-post', { x: lp.x, y: g + 4, z: lp.z });
    kit.recordLight({ x: lp.x + 0.5, y: g + 4.5, z: lp.z + 0.5, color: 0xffc87a, range: 14 });
  }

  // Jeep gravel parking apron (keeps flag-B-jeep pad 277..284, 789..796 clean & readable)
  kit.paintRect(277, 789, 284, 796, GRAVEL);
}

// --------------------------------------------------- 4. Terraced Walls, Fences, Tactics & Flora

function buildVillageDefensesAndNature(kit, rng) {
  // Terraced granite cobble retaining walls & churchyard stone walls
  stoneWall(kit, [[262, 730], [262, 746]], { height: 2, snowCap: false, roadMargin: 1.8 });
  stoneWall(kit, [[267, 752], [270, 752]], { height: 1, snowCap: false, roadMargin: 1.5 });
  stoneWall(kit, [[275, 752], [277, 752]], { height: 1, snowCap: false, roadMargin: 1.5 });
  stoneWall(kit, [[248, 764], [248, 784], [252, 784]], { height: 2, snowCap: false, roadMargin: 1.8 });
  stoneWall(kit, [[251, 790], [251, 806], [262, 806]], { height: 2, snowCap: false, roadMargin: 1.8 });
  stoneWall(kit, [[288, 814], [308, 814]], { height: 2, snowCap: false, roadMargin: 1.8 });
  stoneWall(kit, [[331, 785], [338, 785], [338, 802]], { height: 2, snowCap: false, roadMargin: 1.8 });
  stoneWall(kit, [[316, 748], [334, 748]], { height: 1, snowCap: false, roadMargin: 1.8 });

  // Nordic post-and-rail timber fences bordering yards, lanes & upper pasture terraces
  timberFence(kit, [[230, 758], [248, 758]], { roadMargin: 2.0 });
  timberFence(kit, [[230, 782], [244, 782]], { roadMargin: 2.0 });
  timberFence(kit, [[260, 828], [292, 828]], { roadMargin: 2.0 });
  timberFence(kit, [[312, 821], [336, 821]], { roadMargin: 2.0 });
  timberFence(kit, [[289, 715], [307, 715]], { roadMargin: 2.0 });
  timberFence(kit, [[348, 754], [354, 754], [354, 772]], { roadMargin: 2.0 });

  // Tactical sandbag barricades & arctic MG nests covering eastern & northern approaches
  // (keeps eastern roads wide open for infantry/vehicles while giving crisp urban firefights!)
  sandbagLine(kit, [[320, 770], [328, 770]], { height: 2, roadMargin: 2.0 });
  sandbagLine(kit, [[331, 782], [339, 782]], { height: 2, roadMargin: 2.0 });
  sandbagLine(kit, [[286, 742], [294, 742]], { height: 2, roadMargin: 2.0 });
  sandbagLine(kit, [[299, 761], [303, 761]], { height: 1, roadMargin: 2.0 });
  sandbagNest(kit, 344, 790, { facing: '+x', snowCap: false });
  sandbagNest(kit, 320, 742, { facing: '+x', snowCap: false });

  // Parked Arctic Supply Truck / Snowplow near Bakery & Jeep Yard (off road & clear of jeep!)
  arcticTruck(kit, 267, 800, { alongX: true, snowplow: true, colour: BUS_YELLOW });

  // Supply crate stacks & timber log stacks providing crisp micro-cover
  supplyCrates(kit, 289, 793, { w: 2, d: 2, h: 2, tarp: true });
  supplyCrates(kit, 309, 796, { w: 2, d: 2, h: 1 });
  supplyCrates(kit, 333, 766, { w: 2, d: 2, h: 2 });
  timberStack(kit, 250, 799, { alongX: false, length: 5, rows: 2 });
  timberStack(kit, 244, 718, { alongX: false, length: 5, rows: 2 });

  // Scenic windward snowdrifts banking along outer hillside fences & walls
  snowDrift(kit, 224, 765, 229, 776, { height: 2, wallEdge: '+x' });
  snowDrift(kit, 228, 792, 233, 802, { height: 2, wallEdge: '+x' });
  snowDrift(kit, 274, 826, 286, 829, { height: 2, wallEdge: '-z' });

  // Snow-dusted Boreal Spruces (`nordicPine`, height <= 13 keeps crown span <= 4 -> 0 pins!),
  // Alpine Birches (`alpineBirch`) & Granite Boulders framing the village & hillside terraces.
  const pines = [
    [224, 744, 13], [228, 756, 12], [222, 782, 13], [226, 808, 13], [234, 824, 12],
    [252, 832, 13], [270, 838, 12], [296, 834, 13], [322, 832, 12], [344, 822, 12],
    [354, 804, 13], [358, 776, 12], [356, 748, 13], [346, 734, 12], [318, 714, 13],
    [298, 706, 13], [266, 708, 12], [240, 708, 12], [232, 728, 13], [260, 728, 11],
    [308, 726, 12], [336, 808, 12], [254, 812, 12], [226, 836, 13], [362, 816, 12],
    [254, 718, 13], [320, 812, 12], [328, 814, 11], [248, 722, 11],
  ];
  for (const [tx, tz, h] of pines) {
    if (!inBox(tx, tz) || roadClearance(tx + 0.5, tz + 0.5) < 3.5) continue;
    if (kit.surface(tx, tz) !== kit.top(tx, tz)) continue;
    nordicPine(kit, tx, tz, h, rng, { snowCap: false });
  }

  const birches = [
    [262, 755, 8], [283, 732, 9], [316, 744, 8], [306, 808, 9],
    [252, 758, 8], [278, 806, 8], [334, 796, 8], [244, 784, 9],
    [304, 718, 8], [346, 778, 8],
  ];
  for (const [bx, bz, h] of birches) {
    if (!inBox(bx, bz) || roadClearance(bx + 0.5, bz + 0.5) < 2.5) continue;
    if (kit.surface(bx, bz) !== kit.top(bx, bz)) continue;
    alpineBirch(kit, bx, bz, h, rng);
  }

  const boulders = [
    [224, 794], [248, 822], [306, 828], [348, 798], [350, 740], [236, 738], [278, 710],
  ];
  for (const [rx, rz] of boulders) {
    if (!inBox(rx, rz) || roadClearance(rx + 0.5, rz + 0.5) < 3.0) continue;
    graniteBoulder(kit, rx, rz, rng, { radius: 1.8, snow: true });
  }
}

// --------------------------------------------------- public entry point

/**
 * Build Flag B: Solberg Village (`fjord`), strictly inside `SITE_BOXES.village`.
 */
export function buildVillage(kit) {
  const rng = seededRandom(0x501b39);

  // 1. Iconic Multi-Tier Nordic Stave Church
  buildStaveChurch(kit);

  // 2. Twelve Terraced Nordic Chalets, Town Hall Lodge, Inn, Bakery & Smithy Barn
  buildBuildings(kit);

  // 3. Cobbled Market Square, Dressed Granite Well, Market Stalls, Woodpile Sheds & Street Lanterns
  buildMarketSquare(kit);

  // 4. Terraced Granite Retaining Walls, Timber Fences, Sandbag Barricades, Truck, Snowdrifts & Pines
  buildVillageDefensesAndNature(kit, rng);

  // 5. Explicit safety reservations for Flag B, Supply Cache & Jeep Pad
  kit.reserve(FLAG.x - 2, FLAG.z - 2, FLAG.x + 2, FLAG.z + 2, 5, 'flag-B');
  kit.reserve(JEEP.x - 3.5, JEEP.z - 3.5, JEEP.x + 3.5, JEEP.z + 3.5, 5, 'flag-B-jeep');
}
