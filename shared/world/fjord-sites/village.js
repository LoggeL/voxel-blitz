// Flag B, Solberg City West (294, 774, targetY = 36) in Ironfjord (`fjord`):
// dense multi-block Nordic urban high-rise district flanking paved city avenues
// and Solberg Central Transit Plaza. Seven distinct 5-to-9 story skyscrapers,
// apartment blocks, commercial towers and a civic clock spire (24-42 m tall,
// reaching y 64-79), linked over East Boulevard (`b-e`) by twin staggered
// destructible glass pedestrian skybridges.
//
// Strictly bounded inside `SITE_BOXES.village` (216..374, 696..854), keeping
// all four converging roads (`hq-west-b`, `warden-b`, `skald-b`, `b-e`),
// `south-loop`, all 12 Flag B spawns, Flag B, supply cache, `flag-B-jeep` pad
// (280.5, 792.5), capture sightlines and LARGE_MAP_LIGHTS unobstructed.
//
// Engineered for zero structural pins at load and dramatic full-building rigid
// chunk collapses (blastable CONCRETE/masonry/plaster columns, zero METAL on
// load-bearing ground-floor piers, per-tower structural size ~1,400-5,200).
//
// Generator code: import block IDs ONLY from `../blocks.js` (never
// `worlddata.js` or `templates.js`).

import {
  AIR, ACCENT, ASPHALT, BARRICADE, BRICK, BUS_YELLOW, COBBLE_WALL, CONCRETE,
  CORRUGATED_STEEL, DUST_CRATE, DUST_PLASTER, DUST_SANDSTONE, DUST_WOOD, GLASS,
  GRAVEL, MC_CLAY, MC_COBBLE, MC_GLOWSTONE, MC_WOOL_RED, MC_WOOL_WHITE, METAL,
  PALE, PLANK, ROOF, ROOFLIGHT, RUST, SAND, SOOT_BRICK, TEAL_SIDING,
  TERRACOTTA_ROOF, TIMBER, TRUCK_RED, WHITE_PLASTER, WOOD, YELLOW_SIDING,
} from '../blocks.js';
import { SITE_BOXES } from '../fjord-terrain.js';
import { FJORD_SITES } from './layout.js';
import { rect, roadClearance } from './plan.js';
import { seededRandom } from './kit.js';
import {
  alpineBirch, arcticTruck, concreteBarrier, furnishBunk, furnishCrateShelf,
  furnishTable, graniteBoulder, lineCells, nordicPine, sandbagLine, sandbagNest,
  stoneWall, supplyCrates,
} from './props.js';

/** Authoritative inclusive bounding box for Solberg City West (`SITE_BOXES.village`). */
export const VILLAGE_BOX = SITE_BOXES.village;

const SITE = FJORD_SITES.find((s) => s.site === 'village');
const FLAG = Object.freeze({ x: SITE.x, z: SITE.z });
const JEEP = SITE.vehicle;

/** Dressed granite Nordic Transit Plaza fountain pavilion (revolve.well compatible). */
export const WELL_AT = Object.freeze({ x: 286.5, z: 779.5 });

/**
 * Civic Clock & Bell Spire Tower (`solberg-civic-spire`) anchoring the NW civic
 * wedge between `hq-west-b` and `warden-b` (completely clear of roads/spawns).
 * Tapered Norwegian slate spire (`y = 62..74`) drives `spireParts` + `ringStacks`.
 */
export const CHURCH_SPEC = Object.freeze({
  id: 'solberg-civic-spire',
  name: 'Solberg Civic Clock Spire',
  floorY: 37,
  cx: 270,
  cz: 737,
  r: Object.freeze(rect(265, 730, 275, 744)),
  tower: Object.freeze(rect(267, 734, 273, 740)),
  floors: 6,
  storeyH: 4,
  eaveY: 61,
  spireBaseY: 62,
  spireTopY: 74,
  crossTopY: 77,
});

/**
 * Six major urban high-rise & mid-rise city blocks flanking Solberg Transit Plaza
 * and converging avenues. Every tower sits cleanly separated by wide drivable
 * avenues/alleys (>= 8 m), with zero road, spawn, vehicle pad or light conflicts.
 */
export const VILLAGE_BUILDINGS = Object.freeze([
  // 1. Flagship 9-story Glass Curtain-Wall & Frost-Concrete Office Skyscraper (STANDALONE, 42 m!)
  Object.freeze({
    id: 'solberg-nordlys-tower',
    name: 'Nordlys Glass Spire Tower',
    tier: 'core',
    style: 'glass-office',
    hard: true,
    r: rect(249, 768, 263, 783),
    floorY: 36,
    floors: 9,
    lobbyH: 5,
    storeyH: 4,
    setbackAt: 6,         // Floors 7-9 step inward -> scenic 7F balcony terrace
    setback: { w: 0, e: 2, n: 1, s: 1 },
    colMat: CONCRETE,
    wallMat: PALE,
    plinthMat: COBBLE_WALL,
    bandMat: CONCRETE,
    partitionMat: WHITE_PLASTER,
    doors: ['e', 's', 'n'],
    stairCorner: 'nw',
    awnings: [{ face: '+x', mat: TEAL_SIDING }, { face: '+z', mat: TEAL_SIDING }],
    balconies: [],
    roofStyle: 'spire-penthouse',
    roofMat: null,
  }),
  // 2. Flagship 8-story Stepped Clinker-Brick & Plaster Apartment High-Rise (STANDALONE, 38 m!)
  Object.freeze({
    id: 'solberg-plaza-apartments',
    name: 'Solberg Grand Plaza Apartments',
    tier: 'core',
    style: 'brick-residential',
    hard: true,
    r: rect(288, 803, 303, 815),
    floorY: 36,
    floors: 8,
    lobbyH: 5,
    storeyH: 4,
    setbackAt: 6,         // Floors 7-8 step back -> penthouse terrace
    setback: { w: 1, e: 1, n: 1, s: 1 },
    colMat: CONCRETE,
    wallMat: BRICK,
    altWallMat: WHITE_PLASTER,
    plinthMat: COBBLE_WALL,
    bandMat: PALE,
    partitionMat: PLANK,
    doors: ['n', 'w', 'e'],
    stairCorner: 'sw',
    awnings: [{ face: '-z', mat: DUST_WOOD }, { face: '-x', mat: DUST_WOOD }],
    balconies: [
      { face: '-z', floors: [2, 4] },
      { face: '+z', floors: [2, 4] },
    ],
    roofStyle: 'water-tower',
    roofMat: null,
  }),
  // 3. Flagship 7-story Nordic White-Plaster & Dark-Slate Commercial Tower (STANDALONE, 35 m!)
  Object.freeze({
    id: 'solberg-nord-exchange',
    name: 'Nordic Exchange Center',
    tier: 'core',
    style: 'nordic-commercial',
    hard: true,
    r: rect(289, 710, 307, 728),
    floorY: 36,
    floors: 7,
    lobbyH: 5,
    storeyH: 4,
    setbackAt: 5,         // Floors 6-7 recessed executive levels
    setback: { w: 2, e: 2, n: 2, s: 2 },
    colMat: CONCRETE,
    wallMat: WHITE_PLASTER,
    altWallMat: SOOT_BRICK,
    plinthMat: COBBLE_WALL,
    bandMat: SOOT_BRICK,
    partitionMat: WHITE_PLASTER,
    doors: ['s', 'w', 'e'],
    stairCorner: 'ne',
    awnings: [{ face: '+z', mat: TEAL_SIDING }],
    balconies: [{ face: '+z', floors: [2, 4] }],
    roofStyle: 'comms-skylight',
    roofMat: null,
  }),
  // 4. 6-story Nordic Ochre-Plaster & Concrete Corner Block (North side of East Blvd Skybridges, 31 m!)
  Object.freeze({
    id: 'solberg-east-north',
    name: 'Fjordview Commerce North',
    tier: 'core',
    style: 'ochre-commercial',
    hard: false,
    r: rect(325, 750, 341, 769),
    floorY: 36,
    floors: 6,
    lobbyH: 4,
    storeyH: 4,
    setbackAt: 99,
    colMat: CONCRETE,
    wallMat: DUST_PLASTER,
    plinthMat: COBBLE_WALL,
    bandMat: PALE,
    partitionMat: PLANK,
    doors: ['s', 'w', 'n'],
    stairCorner: 'ne',
    awnings: [{ face: '+z', mat: DUST_WOOD }, { face: '-x', mat: DUST_WOOD }],
    balconies: [{ face: '-x', floors: [2, 4] }],
    roofStyle: 'copper-crown',
    roofMat: TERRACOTTA_ROOF,
    roofAxis: 'z',
  }),
  // 5. 7-story Soot-Brick & Glass Corporate Tower (South side of East Blvd Skybridges, 35 m!)
  Object.freeze({
    id: 'solberg-east-south',
    name: 'Borealis West Corporate Tower',
    tier: 'core',
    style: 'soot-corporate',
    hard: false,
    r: rect(325, 787, 341, 805),
    floorY: 36,
    floors: 7,
    lobbyH: 4,
    storeyH: 4,
    setbackAt: 5,
    setback: { w: 1, e: 1, n: 1, s: 2 },
    colMat: CONCRETE,
    wallMat: SOOT_BRICK,
    altWallMat: PALE,
    plinthMat: COBBLE_WALL,
    bandMat: CONCRETE,
    partitionMat: WHITE_PLASTER,
    doors: ['n', 'w', 's'],
    stairCorner: 'se',
    awnings: [{ face: '-z', mat: YELLOW_SIDING }, { face: '-x', mat: YELLOW_SIDING }],
    balconies: [{ face: '-x', floors: [2, 4] }],
    roofStyle: 'glass-pavilion',
    roofMat: null,
  }),
  // 6. 5-story Falu-Red & Chalk-Plaster Stepped Residential Lofts (STANDALONE SW Block, 26 m!)
  Object.freeze({
    id: 'solberg-vest-apartments',
    name: 'Vestbro Stepped Lofts',
    tier: 'outer',
    style: 'falu-apartments',
    hard: false,
    r: rect(257, 792, 272, 808),
    floorY: 38,
    floors: 5,
    lobbyH: 4,
    storeyH: 4,
    setbackAt: 99,
    colMat: CONCRETE,
    wallMat: DUST_WOOD,
    altWallMat: WHITE_PLASTER,
    plinthMat: COBBLE_WALL,
    bandMat: WHITE_PLASTER,
    partitionMat: PLANK,
    doors: ['n', 'e', 's'],
    stairCorner: 'sw',
    awnings: [{ face: '-z', mat: TEAL_SIDING }, { face: '+x', mat: TEAL_SIDING }],
    balconies: [{ face: '+x', floors: [2, 3] }],
    roofStyle: 'slate-crown',
    roofMat: ROOF,
    roofAxis: 'x',
  }),
]);

/**
 * Twin staggered destructible glass pedestrian skybridges spanning directly
 * across East Boulevard (`b-e`) between `solberg-east-north` (z1=769) and
 * `solberg-east-south` (z0=787). Both sit >= 12 m over the roadway so tanks
 * and convoys drive freely underneath while infantry battle across the glass
 * walkways above. Max hop = 9 <= CONCRETE span 10 -> 0 structural pins!
 */
export const SKYBRIDGES = Object.freeze([
  Object.freeze({
    id: 'east-blvd-skywalk-lower',
    x0: 327, x1: 330,
    z0: 770, z1: 786,
    northWallZ: 769, southWallZ: 787,
    deckY: 48, // aligns cleanly with 4F slab of both East Blvd towers (36 + 4 + 2*4 = 48!)
    height: 4,
  }),
  Object.freeze({
    id: 'east-blvd-skywalk-upper',
    x0: 335, x1: 338,
    z0: 770, z1: 786,
    northWallZ: 769, southWallZ: 787,
    deckY: 56, // aligns cleanly with 6F slab of both East Blvd towers (36 + 4 + 4*4 = 56!)
    height: 4,
  }),
]);

/** Modern glass-and-timber Transit Plaza kiosks / bus shelters on the plaza edge. */
export const MARKET_STALLS = Object.freeze([
  Object.freeze({ id: 'plaza-kiosk-south', x0: 288, z0: 786, x1: 294, z1: 789, axis: 'x', trim: TEAL_SIDING }),
  Object.freeze({ id: 'plaza-kiosk-west',  x0: 272, z0: 779, x1: 275, z1: 784, axis: 'z', trim: DUST_WOOD }),
]);

/** Kept as an empty frozen export for compatibility with legacy callers. */
export const WOODPILE_SHEDS = Object.freeze([]);

/** Sleek urban streetlamp posts flanking avenues, crosswalks & Solberg Transit Plaza. */
export const LANTERN_POSTS = Object.freeze([
  Object.freeze({ x: 282, z: 777 }),
  Object.freeze({ x: 294, z: 784 }),
  Object.freeze({ x: 272, z: 753 }),
  Object.freeze({ x: 274, z: 792 }),
  Object.freeze({ x: 247, z: 775 }),
  Object.freeze({ x: 281, z: 804 }),
  Object.freeze({ x: 318, z: 770 }),
  Object.freeze({ x: 318, z: 786 }),
  Object.freeze({ x: 344, z: 771 }),
  Object.freeze({ x: 344, z: 787 }),
  Object.freeze({ x: 285, z: 728 }),
  Object.freeze({ x: 311, z: 730 }),
  Object.freeze({ x: 312, z: 806 }),
]);

/** Paved urban cross-streets connecting all city blocks around Solberg Transit Plaza. */
const CITY_AVENUES = Object.freeze([
  [[246, 787], [284, 787], [318, 787]],   // West-to-South Avenue (between W1/SW1 & Plaza/S1)
  [[278, 774], [278, 820]],               // West Plaza North-South Street (past Jeep apron & S1)
  [[312, 740], [312, 822]],               // Central East-Side Street (between S1 & SE1)
  [[246, 756], [246, 814]],               // West Perimeter Avenue
  [[280, 736], [322, 742]],               // North Commercial Cross-Street
  [[254, 814], [344, 814]],               // South Crosstown Avenue
  [[346, 748], [346, 810]],               // East Perimeter Service Avenue
]);

// -------------------------------------------------------- helpers

function inBox(x, z) {
  return x >= VILLAGE_BOX.minX && x <= VILLAGE_BOX.maxX && z >= VILLAGE_BOX.minZ && z <= VILLAGE_BOX.maxZ;
}

/**
 * Grounded 1:1 gable roof crown with zero unshaped `roofMat` gable bands
 * (cleanly compatible with `roofPitch` + `mesh-pieces/roofs.js` `roofSkins`).
 */
function cleanGableCrown(kit, x0, z0, x1, z1, eaveY, axis, roofMat, gableMat, { overhang = 1, rafterMat = TIMBER, trussEvery = 5 } = {}) {
  const rx0 = x0 - overhang, rx1 = x1 + overhang;
  const rz0 = z0 - overhang, rz1 = z1 + overhang;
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

/**
 * Build a structurally lightweight walkable floor slab inside [ax+1..bx-1] x [az+1..bz-1]:
 * outer perimeter ring, 3 m grid joists, and deep-interior core (`minDist >= 7` from walls)
 * of CONCRETE (span 10, blastable!) filled with warm PLANK flooring (density 0.5, HP 30,
 * every PLANK cell <= 1 m from a <= 6-hop CONCRETE joist -> guaranteed 0 pins!).
 */
function buildFloorSlab(kit, ax, az, bx, bz, fy) {
  const ix0 = ax + 1, ix1 = bx - 1, iz0 = az + 1, iz1 = bz - 1;
  if (ix0 > ix1 || iz0 > iz1) return;
  kit.box(ix0, fy, iz0, ix1, fy, iz1, PLANK);
  kit.box(ix0, fy, iz0, ix1, fy, iz0, CONCRETE);
  kit.box(ix0, fy, iz1, ix1, fy, iz1, CONCRETE);
  kit.box(ix0, fy, iz0, ix0, fy, iz1, CONCRETE);
  kit.box(ix1, fy, iz0, ix1, fy, iz1, CONCRETE);
  for (let x = ix0 + 3; x <= ix1 - 2; x += 3) kit.box(x, fy, iz0, x, fy, iz1, CONCRETE);
  for (let z = iz0 + 3; z <= iz1 - 2; z += 3) kit.box(ix0, fy, z, ix1, fy, z, CONCRETE);
  // Deep-interior cells (dist >= 7 from every perimeter wall) use CONCRETE so no PLANK exceeds span!
  for (let z = iz0; z <= iz1; z++) {
    const dz = Math.min(z - az, bz - z);
    if (dz < 7) continue;
    for (let x = ix0; x <= ix1; x++) {
      if (Math.min(x - ax, bx - x) >= 7) kit.set(x, fy, z, CONCRETE);
    }
  }
}

/**
 * Compute stair slot coordinates inside [ax+1..bx-1] x [az+1..bz-1] for one corner,
 * keeping a compact 2-wide switchback stairwell tucked snugly along one interior wall.
 */
function stairSlot(ax, az, bx, bz, corner, run) {
  const east = corner.endsWith('e');
  const south = corner.startsWith('s');
  const sz0 = south ? bz - 2 : az + 1;
  const sz1 = sz0 + 1;
  const sxStart = east ? bx - 1 - run : ax + 1;
  const rise = east ? '-x' : '+x';
  return { sxStart, sz0, sz1, east, south, rise, run };
}

/**
 * Place one walkable stair flight rising from `baseY` to `nextY` (run = nextY - baseY - 1 steps),
 * opening a clean stairwell hatch in `nextY` so players never bump their heads.
 */
function placeStairFlight(kit, ax, az, bx, bz, baseY, nextY, corner, stairRecords, { isGround = false } = {}) {
  const run = nextY - baseY - 1; // 3 steps for storeyH=4, 4 steps for lobbyH=5
  const s = stairSlot(ax, az, bx, bz, corner, run);
  // Open stairwell hatch in upper slab (steps + 1 m arrival clearance)
  const openX0 = s.east ? s.sxStart - 1 : s.sxStart;
  const openX1 = s.east ? s.sxStart + run : s.sxStart + run + 1;
  kit.box(Math.max(ax + 1, openX0), nextY, s.sz0, Math.min(bx - 1, openX1), nextY, s.sz1, AIR);
  // Solid walkable tread blocks (under-filled on upper floors; light stringer on ground floor so it doesn't over-reinforce load!)
  for (let i = 0; i < run; i++) {
    const sx = s.east ? s.sxStart + run - 1 - i : s.sxStart + i;
    const stepTop = baseY + 1 + i;
    if (isGround && i > 0) {
      // Lightweight open-riser plank steps on ground floor (1 block thick, supported via adjacent step & side wall -> 0 pins, minimal load!)
      kit.box(sx, stepTop, s.sz0, sx, stepTop, s.sz1, PLANK);
      kit.box(sx, stepTop - 1, s.sz0, sx, stepTop - 1, s.sz1, PLANK);
    } else {
      kit.box(sx, baseY + 1, s.sz0, sx, stepTop, s.sz1, PLANK);
    }
  }
  stairRecords.push({
    x0: s.sxStart, y0: baseY + 1, z0: s.sz0,
    x1: s.sxStart + run - 1, y1: baseY + run, z1: s.sz1,
    rise: s.rise, material: PLANK,
  });
  return { x0: Math.max(ax + 1, openX0) - 1, x1: Math.min(bx - 1, openX1) + 1, z0: s.sz0 - 1, z1: s.sz1 + 1 };
}

// --------------------------------------------------- 1. Modular Nordic High-Rise Builder

/**
 * Build one multi-story Nordic high-rise / mid-rise city block:
 *  - Double-height ground storefront & open colonnade lobby (blastable piers, zero METAL!)
 *  - Walkable upper floors with glass curtain-wall bays, crisp cornice bands & cantilevered balconies
 *  - Interior destructible PLANK / WHITE_PLASTER office & apartment partitions + furnishings
 *  - Continuous walkable corner stairwell climbing from street lobby all the way to the rooftop
 *  - Distinct architectural rooftop crowns (mechanical penthouses, HVAC, water tower, antennas, copper/slate gables)
 *
 * Returns the recorded `building` feature descriptor consumed by `shapes/village.js`.
 */
function buildHighRise(kit, spec) {
  const { minX: ax, minZ: az, maxX: bx, maxZ: bz } = spec.r;
  const floorY = spec.floorY ?? kit.maxTop(ax, az, bx, bz);
  const lobbyH = spec.lobbyH ?? 4;
  const storeyH = spec.storeyH ?? 4;
  const floors = spec.floors;
  const roofY = floorY + lobbyH + (floors - 1) * storeyH;

  const floorTopY = (f) => (f === 0 ? floorY : floorY + lobbyH + (f - 1) * storeyH);
  const floorBounds = (f) => {
    if (f < (spec.setbackAt ?? 99) || !spec.setback) return { x0: ax, z0: az, x1: bx, z1: bz };
    const sb = spec.setback;
    return { x0: ax + (sb.w ?? 0), z0: az + (sb.n ?? 0), x1: bx - (sb.e ?? 0), z1: bz - (sb.s ?? 0) };
  };

  const windowRuns = [];
  const doorRecords = [];
  const stairRecords = [];
  const lampRecords = [];
  const corniceLines = [];
  const awningRuns = [];
  const balconyRuns = [];

  // 1. Grounded structural foundation & cleared vertical air envelope
  kit.foundation(ax, az, bx, bz, floorY, CONCRETE, COBBLE_WALL, (roofY - floorY) + 14);

  // 2. Build storey by storey (ground floor f=0 through top floor f=floors-1)
  for (let f = 0; f < floors; f++) {
    const by = floorTopY(f);
    const topY = floorTopY(f + 1);
    const { x0, z0, x1, z1 } = floorBounds(f);
    const isGround = f === 0;
    const isSetbackStart = f === (spec.setbackAt ?? 99);
    const wallMat = (spec.altWallMat && (f % 2 === 1)) ? spec.altWallMat : spec.wallMat;

    // Exterior perimeter shell for this storey (by+1 .. topY)
    kit.walls(x0, z0, x1, z1, by + 1, topY, wallMat);

    // Solid sill / plinth base at by+1 (ground floor uses dressed COBBLE_WALL plinth)
    kit.walls(x0, z0, x1, z1, by + 1, by + 1, isGround ? spec.plinthMat : wallMat);

    // Architectural belt course / concrete spandrel band at floor slab topY
    kit.walls(x0, z0, x1, z1, topY, topY, spec.bandMat);
    if (isGround || isSetbackStart || f === floors - 1 || f === 3) {
      const cTrim = PALE;
      corniceLines.push(
        { face: '-z', line: z0, u0: x0 + 1, u1: x1 - 1, y: topY, trim: cTrim },
        { face: '+z', line: z1, u0: x0 + 1, u1: x1 - 1, y: topY, trim: cTrim },
        { face: '-x', line: x0, u0: z0 + 1, u1: z1 - 1, y: topY, trim: cTrim },
        { face: '+x', line: x1, u0: z0 + 1, u1: z1 - 1, y: topY, trim: cTrim },
      );
    }

    // Structural blastable corner piers (CONCRETE on all 4 corners -> crisp urban pilasters, NO METAL!)
    for (const [cx, cz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) {
      kit.box(cx, by + 1, cz, cx, topY, cz, spec.colMat);
    }

    // Window bays & vertical facade structural piers along all 4 faces
    // Ground floor: sturdy colonnade piers (bayStep = 4 -> L1 & L2 intact capacity > 1.25x mass!)
    // Upper floors: tall 2-high panoramic curtain-wall & apartment bays
    const wy0 = by + 2;
    const wy1 = isGround ? Math.min(topY - 1, by + 3) : by + 3;
    const bayStep = (!isGround && spec.style === 'glass-office') ? 3 : 4;
    const bayW = 2;

    // North & South faces (along X)
    for (let u = x0 + 2; u + bayW - 1 <= x1 - 2; u += bayStep) {
      const u1 = u + bayW - 1;
      // Ground-floor structural concrete columns flanking every storefront bay (high intact capacity, 100% blastable!)
      if (isGround) {
        kit.box(u - 1, by + 1, z0, u - 1, topY, z0, spec.colMat);
        kit.box(u - 1, by + 1, z1, u - 1, topY, z1, spec.colMat);
        kit.box(u1 + 1, by + 1, z0, u1 + 1, topY, z0, spec.colMat);
        kit.box(u1 + 1, by + 1, z1, u1 + 1, topY, z1, spec.colMat);
      } else if (spec.style === 'glass-office' || spec.style === 'soot-corporate') {
        kit.box(u - 1, by + 1, z0, u - 1, topY, z0, spec.colMat);
        kit.box(u - 1, by + 1, z1, u - 1, topY, z1, spec.colMat);
      }
      kit.box(u, wy0, z0, u1, wy1, z0, GLASS);
      kit.box(u, wy0, z1, u1, wy1, z1, GLASS);
      windowRuns.push(
        { face: '-z', line: z0, u0: u, u1, y0: wy0, y1: wy1, floor: f },
        { face: '+z', line: z1, u0: u, u1, y0: wy0, y1: wy1, floor: f },
      );
    }
    // West & East faces (along Z)
    for (let u = z0 + 2; u + bayW - 1 <= z1 - 2; u += bayStep) {
      const u1 = u + bayW - 1;
      if (isGround) {
        kit.box(x0, by + 1, u - 1, x0, topY, u - 1, spec.colMat);
        kit.box(x1, by + 1, u - 1, x1, topY, u - 1, spec.colMat);
        kit.box(x0, by + 1, u1 + 1, x0, topY, u1 + 1, spec.colMat);
        kit.box(x1, by + 1, u1 + 1, x1, topY, u1 + 1, spec.colMat);
      } else if (spec.style === 'glass-office' || spec.style === 'soot-corporate') {
        kit.box(x0, by + 1, u - 1, x0, topY, u - 1, spec.colMat);
        kit.box(x1, by + 1, u - 1, x1, topY, u - 1, spec.colMat);
      }
      kit.box(x0, wy0, u, x0, wy1, u1, GLASS);
      kit.box(x1, wy0, u, x1, wy1, u1, GLASS);
      windowRuns.push(
        { face: '-x', line: x0, u0: u, u1, y0: wy0, y1: wy1, floor: f },
        { face: '+x', line: x1, u0: u, u1, y0: wy0, y1: wy1, floor: f },
      );
    }

    // Floor slab at topY (setback upper floors use solid CONCRETE so inset steps never starve PLANK span!)
    if (f < floors - 1) {
      if (f >= (spec.setbackAt ?? 99)) {
        kit.box(x0 + 1, topY, z0 + 1, x1 - 1, topY, z1 - 1, CONCRETE);
      } else {
        buildFloorSlab(kit, x0, z0, x1, z1, topY);
      }
      // If the NEXT floor steps inward, add a low safety parapet along the exposed setback terrace edges
      const next = floorBounds(f + 1);
      if (next.x0 > x0 || next.x1 < x1 || next.z0 > z0 || next.z1 < z1) {
        kit.walls(x0, z0, x1, z1, topY + 1, topY + 1, PALE);
        // Walkable terrace doorway opening from next floor out onto the setback terrace
        const midX = (next.x0 + next.x1) >> 1;
        const midZ = (next.z0 + next.z1) >> 1;
        if (next.x1 < x1) kit.clear(next.x1, topY + 1, midZ - 1, next.x1, topY + 3, midZ);
        else if (next.z0 > z0) kit.clear(midX - 1, topY + 1, next.z0, midX, topY + 3, next.z0);
      }
    } else {
      // Top roof slab: solid CONCRETE + light roof gravel/asphalt weather deck (never ROOF/TERRACOTTA_ROOF on flat roofs!)
      kit.box(x0 + 1, topY, z0 + 1, x1 - 1, topY, z1 - 1, CONCRETE);
    }

    // Walkable interior staircase rising from this floor up to the next floor (continuous to rooftop!)
    // Use the smaller of current/next floor bounds so stairs always stay cleanly inside upper setback shafts
    const stairBounds = f < floors - 1 ? floorBounds(f + 1) : { x0, z0, x1, z1 };
    const stairAvoid = placeStairFlight(
      kit, stairBounds.x0, stairBounds.z0, stairBounds.x1, stairBounds.z1,
      by, topY, spec.stairCorner, stairRecords, { isGround },
    );

    // Interior furnishings & destructible partition walls (skip on ground floor except low lobby desks!)
    const midX = (x0 + x1) >> 1;
    const midZ = (z0 + z1) >> 1;
    const hitsStair = (px0, pz0, px1, pz1) => px0 <= stairAvoid.x1 && px1 >= stairAvoid.x0 && pz0 <= stairAvoid.z1 && pz1 >= stairAvoid.z0;

    if (isGround) {
      // Wide ground-floor lobby entrances (3 wide x 3 tall on primary facades -> effortless CQB & vehicle visibility)
      const doorH = 3;
      for (const dir of spec.doors) {
        if (dir === 'n') {
          kit.clear(midX - 1, by + 1, z0, midX + 1, by + doorH, z0);
          doorRecords.push({ face: '-z', line: z0, u0: midX - 1, u1: midX + 1, y0: by + 1, y1: by + doorH });
        } else if (dir === 's') {
          kit.clear(midX - 1, by + 1, z1, midX + 1, by + doorH, z1);
          doorRecords.push({ face: '+z', line: z1, u0: midX - 1, u1: midX + 1, y0: by + 1, y1: by + doorH });
        } else if (dir === 'w') {
          kit.clear(x0, by + 1, midZ - 1, x0, by + doorH, midZ + 1);
          doorRecords.push({ face: '-x', line: x0, u0: midZ - 1, u1: midZ + 1, y0: by + 1, y1: by + doorH });
        } else if (dir === 'e') {
          kit.clear(x1, by + 1, midZ - 1, x1, by + doorH, midZ + 1);
          doorRecords.push({ face: '+x', line: x1, u0: midZ - 1, u1: midZ + 1, y0: by + 1, y1: by + doorH });
        }
      }
      // Low lobby reception counter (height 1 — NEVER connects to ceiling slab so it cannot interfere with topple physics!)
      if (!hitsStair(midX - 2, midZ - 1, midX + 2, midZ + 1)) {
        kit.box(midX - 1, by + 1, midZ, midX + 1, by + 1, midZ, PLANK);
        kit.set(midX - 1, by + 1, midZ - 1, DUST_CRATE);
      }
      // Street-facing storefront awnings cantilevered 1 m out at topY (y = floorY+lobbyH >= floorY+4, clear of doors!)
      for (const aw of spec.awnings ?? []) {
        const awY = topY;
        if (aw.face === '-z') {
          for (let x = x0 + 1; x <= x1 - 1; x++) kit.set(x, awY, z0 - 1, (x & 1) ? WHITE_PLASTER : aw.mat);
          awningRuns.push({ face: '-z', x0: x0 + 1, x1: x1 - 1, z0: z0 - 1, z1: z0 - 1, y: awY });
        } else if (aw.face === '+z') {
          for (let x = x0 + 1; x <= x1 - 1; x++) kit.set(x, awY, z1 + 1, (x & 1) ? WHITE_PLASTER : aw.mat);
          awningRuns.push({ face: '+z', x0: x0 + 1, x1: x1 - 1, z0: z1 + 1, z1: z1 + 1, y: awY });
        } else if (aw.face === '-x') {
          for (let z = z0 + 1; z <= z1 - 1; z++) kit.set(x0 - 1, awY, z, (z & 1) ? WHITE_PLASTER : aw.mat);
          awningRuns.push({ face: '-x', x0: x0 - 1, x1: x0 - 1, z0: z0 + 1, z1: z1 - 1, y: awY });
        } else if (aw.face === '+x') {
          for (let z = z0 + 1; z <= z1 - 1; z++) kit.set(x1 + 1, awY, z, (z & 1) ? WHITE_PLASTER : aw.mat);
          awningRuns.push({ face: '+x', x0: x1 + 1, x1: x1 + 1, z0: z0 + 1, z1: z1 - 1, y: awY });
        }
      }
    } else {
      // Upper-floor destructible office / apartment partition walls (PLANK / WHITE_PLASTER — shreds under rifle fire!)
      const partMat = (f & 1) ? PLANK : spec.partitionMat;
      if (x1 - x0 >= 11 && z1 - z0 >= 11) {
        // Transverse partition with wide 2x3 interior doorway (leaving stairwell bay 100% open!)
        if (!hitsStair(midX, z0 + 2, midX, z1 - 2)) {
          kit.box(midX, by + 1, z0 + 1, midX, topY - 1, z1 - 1, partMat);
          kit.clear(midX, by + 1, midZ - 1, midX, by + 3, midZ);
        } else if (!hitsStair(x0 + 2, midZ, x1 - 2, midZ)) {
          kit.box(x0 + 1, by + 1, midZ, x1 - 1, topY - 1, midZ, partMat);
          kit.clear(midX - 1, by + 1, midZ, midX, by + 3, midZ);
        }
        // Tactical interior desks, crates & apartment bunks (strictly clear of stair bay & center doorway)
        const fx = midX > stairAvoid.x1 ? x0 + 2 : x1 - 4;
        const fz = midZ > stairAvoid.z1 ? z0 + 2 : z1 - 4;
        if (fx > x0 + 1 && fx + 2 < x1 - 1 && fz > z0 + 1 && fz + 1 < z1 - 1 && !hitsStair(fx, fz, fx + 2, fz + 1)) {
          if (spec.style.includes('residential') || spec.style.includes('apartment')) {
            furnishBunk(kit, fx, by, fz, { alongX: true, blanket: (f & 1) ? MC_WOOL_RED : MC_WOOL_WHITE });
          } else {
            furnishTable(kit, fx, by, fz, { w: 3, d: 2 });
          }
        }
      }
    }

    // Cantilevered exterior balconies on designated upper floors (1 m concrete deck + guard railing + full 3m door!)
    for (const bal of spec.balconies ?? []) {
      if (!bal.floors.includes(f)) continue;
      if (bal.face === '-z' && z0 === az) {
        const bx0 = midX - 2, bx1 = midX + 2;
        kit.box(bx0, by, z0 - 1, bx1, by, z0 - 1, CONCRETE);
        kit.box(bx0, by + 1, z0 - 1, bx1, by + 1, z0 - 1, RUST);
        kit.clear(midX - 1, by + 1, z0, midX, by + 3, z0); // full 3m doorway clears any upper window glass!
        balconyRuns.push({ x0: bx0, y: by + 1, z0: z0 - 1, x1: bx1, z1: z0 - 1 });
      } else if (bal.face === '+z' && z1 === bz) {
        const bx0 = midX - 2, bx1 = midX + 2;
        kit.box(bx0, by, z1 + 1, bx1, by, z1 + 1, CONCRETE);
        kit.box(bx0, by + 1, z1 + 1, bx1, by + 1, z1 + 1, RUST);
        kit.clear(midX - 1, by + 1, z1, midX, by + 3, z1);
        balconyRuns.push({ x0: bx0, y: by + 1, z0: z1 + 1, x1: bx1, z1: z1 + 1 });
      } else if (bal.face === '-x' && x0 === ax) {
        const bz0 = midZ - 2, bz1 = midZ + 2;
        kit.box(x0 - 1, by, bz0, x0 - 1, by, bz1, CONCRETE);
        kit.box(x0 - 1, by + 1, bz0, x0 - 1, by + 1, bz1, RUST);
        kit.clear(x0, by + 1, midZ - 1, x0, by + 3, midZ);
        balconyRuns.push({ x0: x0 - 1, y: by + 1, z0: bz0, x1: x0 - 1, z1: bz1 });
      } else if (bal.face === '+x' && x1 === bx) {
        const bz0 = midZ - 2, bz1 = midZ + 2;
        kit.box(x1 + 1, by, bz0, x1 + 1, by, bz1, CONCRETE);
        kit.box(x1 + 1, by + 1, bz0, x1 + 1, by + 1, bz1, RUST);
        kit.clear(x1, by + 1, midZ - 1, x1, by + 3, midZ);
        balconyRuns.push({ x0: x1 + 1, y: by + 1, z0: bz0, x1: x1 + 1, z1: bz1 });
      }
    }

    // Recessed warm ceiling lamps (inside solid ceiling slab -> 0 pins, lights whole floor!)
    const lampCandidates = [
      [x0 + 3, z0 + 3], [x1 - 3, z1 - 3],
    ];
    for (const [lx, lz] of lampCandidates) {
      if (lx <= x0 || lx >= x1 || lz <= z0 || lz >= z1) continue;
      if (hitsStair(lx, lz, lx, lz)) continue;
      if (kit.solid(lx, topY, lz)) {
        kit.set(lx, topY, lz, MC_GLOWSTONE);
        lampRecords.push({ x: lx, y: topY, z: lz, mount: 'ceiling', material: MC_GLOWSTONE });
      }
    }
  }

  // 3. Rooftop parapet, stair bulkhead & bespoke architectural crown
  const topB = floorBounds(floors - 1);
  const { x0: rx0, z0: rz0, x1: rx1, z1: rz1 } = topB;
  const rmx = (rx0 + rx1) >> 1;
  const rmz = (rz0 + rz1) >> 1;
  let ridge = roofY + 2;

  if (spec.roofStyle === 'copper-crown' || spec.roofStyle === 'slate-crown') {
    // 1:1 pitched Nordic crown roof directly lifted by `roofSkins()` in fjord-village.js!
    const roofMat = spec.roofMat ?? ROOF;
    const axis = spec.roofAxis ?? 'x';
    // Leave top stair bulkhead landing enclosed safely underneath the pitched attic gable!
    ridge = cleanGableCrown(kit, rx0, rz0, rx1, rz1, roofY + 1, axis, roofMat, spec.wallMat, {
      overhang: 1, rafterMat: TIMBER, trussEvery: 3,
    });
  } else {
    // Flat urban high-rise rooftop with protective concrete parapet, stair penthouse, HVAC & landmark crown
    kit.walls(rx0, rz0, rx1, rz1, roofY + 1, roofY + 1, CONCRETE);
    kit.walls(rx0, rz0, rx1, rz1, roofY + 1, roofY + 1, spec.bandMat);

    // Rooftop Stairhouse Bulkhead covering the top stairwell opening with an exit door onto the roof!
    const sTop = stairSlot(rx0, rz0, rx1, rz1, spec.stairCorner, storeyH - 1);
    const shX0 = Math.max(rx0 + 1, sTop.east ? sTop.sxStart - 2 : sTop.sxStart - 1);
    const shX1 = Math.min(rx1 - 1, sTop.east ? sTop.sxStart + sTop.run + 1 : sTop.sxStart + sTop.run + 2);
    const shZ0 = Math.max(rz0 + 1, sTop.sz0 - 1);
    const shZ1 = Math.min(rz1 - 1, sTop.sz1 + 1);
    kit.walls(shX0, shZ0, shX1, shZ1, roofY + 1, roofY + 3, CONCRETE);
    kit.box(shX0, roofY + 4, shZ0, shX1, roofY + 4, shZ1, CONCRETE);
    // Open door facing the center of the roof deck
    const exitZ = sTop.south ? shZ0 : shZ1;
    const exitX = (shX0 + shX1) >> 1;
    kit.clear(exitX, roofY + 1, exitZ, Math.min(shX1 - 1, exitX + 1), roofY + 3, exitZ);
    // Rooftop bulkhead door lamp
    const blZ = sTop.south ? exitZ - 1 : exitZ + 1;
    if (kit.solid(exitX, roofY + 3, exitZ)) {
      kit.set(exitX, roofY + 3, exitZ, MC_GLOWSTONE);
      lampRecords.push({ x: exitX, y: roofY + 3, z: exitZ, mount: 'wall', face: sTop.south ? '-z' : '+z', material: MC_GLOWSTONE });
    }
    void blZ;

    // Rooftop HVAC chiller box (CORRUGATED_STEEL + RUST louver top) placed clear of stairhouse
    const hx = sTop.east ? rx0 + 2 : rx1 - 4;
    const hz = sTop.south ? rz0 + 2 : rz1 - 4;
    if (hx >= rx0 + 2 && hx + 2 <= rx1 - 2 && hz >= rz0 + 2 && hz + 2 <= rz1 - 2) {
      kit.box(hx, roofY + 1, hz, hx + 2, roofY + 2, hz + 2, CORRUGATED_STEEL);
      kit.set(hx + 1, roofY + 3, hz + 1, RUST);
    }

    if (spec.roofStyle === 'spire-penthouse') {
      // Modern mechanical crown & sleek broadcast telecom mast reaching y = roofY + 6 (y79!)
      kit.box(rmx - 2, roofY + 1, rmz - 2, rmx + 2, roofY + 3, rmz + 2, CONCRETE);
      kit.box(rmx - 1, roofY + 2, rmz - 2, rmx + 1, roofY + 2, rmz - 2, CORRUGATED_STEEL);
      kit.box(rmx - 1, roofY + 2, rmz + 2, rmx + 1, roofY + 2, rmz + 2, CORRUGATED_STEEL);
      kit.box(rmx, roofY + 4, rmz, rmx, roofY + 6, rmz, RUST);
      kit.set(rmx, roofY + 7, rmz, TRUCK_RED);
      kit.set(rmx, roofY + 8, rmz, MC_GLOWSTONE); // red/amber aviation beacon
      lampRecords.push({ x: rmx, y: roofY + 8, z: rmz, mount: 'post', material: MC_GLOWSTONE });
      ridge = roofY + 8;
    } else if (spec.roofStyle === 'water-tower') {
      // Classic rooftop Nordic timber-stave water tank on 4 sturdy concrete-braced legs (y = roofY+1 .. roofY+6)
      const wx0 = rmx - 1, wx1 = rmx + 1, wz0 = rmz - 1, wz1 = rmz + 1;
      for (const [lx, lz] of [[wx0, wz0], [wx1, wz0], [wx0, wz1], [wx1, wz1]]) {
        kit.box(lx, roofY + 1, lz, lx, roofY + 2, lz, CONCRETE);
      }
      kit.box(wx0, roofY + 3, wz0, wx1, roofY + 3, wz1, CONCRETE);
      kit.box(wx0, roofY + 4, wz0, wx1, roofY + 5, wz1, DUST_WOOD);
      kit.walls(wx0, wz0, wx1, wz1, roofY + 4, roofY + 4, RUST); // iron tension hoop
      kit.set(rmx, roofY + 6, rmz, SOOT_BRICK);
      ridge = roofY + 6;
    } else if (spec.roofStyle === 'comms-skylight') {
      // Skylight atrium + twin rooftop communications masts
      kit.box(rmx - 2, roofY, rmz - 2, rmx + 2, roofY, rmz + 2, ROOFLIGHT);
      kit.box(rmx, roofY, rmz - 2, rmx, roofY, rmz + 2, CONCRETE);
      kit.box(rmx - 2, roofY, rmz, rmx + 2, roofY, rmz, CONCRETE);
      kit.box(rx0 + 2, roofY + 1, rz0 + 2, rx0 + 2, roofY + 5, rz0 + 2, RUST);
      kit.set(rx0 + 2, roofY + 6, rz0 + 2, MC_GLOWSTONE);
      kit.box(rx1 - 2, roofY + 1, rz1 - 2, rx1 - 2, roofY + 4, rz1 - 2, RUST);
      lampRecords.push({ x: rx0 + 2, y: roofY + 6, z: rz0 + 2, mount: 'post', material: MC_GLOWSTONE });
      ridge = roofY + 6;
    } else if (spec.roofStyle === 'glass-pavilion') {
      // Glazed corporate observation pavilion + rooftop beacon mast
      kit.walls(rmx - 2, rmz - 2, rmx + 2, rmz + 2, roofY + 1, roofY + 3, GLASS);
      for (const [cx, cz] of [[rmx - 2, rmz - 2], [rmx + 2, rmz - 2], [rmx - 2, rmz + 2], [rmx + 2, rmz + 2]]) {
        kit.box(cx, roofY + 1, cz, cx, roofY + 3, cz, CONCRETE);
      }
      kit.box(rmx - 2, roofY + 1, rmz - 2, rmx + 2, roofY + 1, rmz + 2, CONCRETE);
      kit.clear(rmx - 1, roofY + 1, rmz - 1, rmx + 1, roofY + 3, rmz + 1);
      kit.clear(rmx, roofY + 1, rmz - 2, rmx, roofY + 3, rmz - 2);
      kit.box(rmx - 2, roofY + 4, rmz - 2, rmx + 2, roofY + 4, rmz + 2, CONCRETE);
      kit.box(rmx, roofY + 5, rmz, rmx, roofY + 7, rmz, RUST);
      kit.set(rmx, roofY + 8, rmz, MC_GLOWSTONE);
      lampRecords.push({ x: rmx, y: roofY + 8, z: rmz, mount: 'post', material: MC_GLOWSTONE });
      ridge = roofY + 8;
    }
  }

  const feature = kit.feature('building', {
    id: spec.id,
    flag: 'B',
    highrise: true,
    minX: ax, minZ: az, maxX: bx, maxZ: bz,
    floorY,
    eave: roofY,
    ridge,
    floors,
    storeyH,
    enterable: true,
    hard: !!spec.hard,
    wall: spec.wallMat,
    roofMat: spec.roofMat,
    roofAxis: spec.roofAxis ?? 'x',
    windows: windowRuns,
    doors: doorRecords,
    stairs: stairRecords,
    lamps: lampRecords,
    cornices: corniceLines,
    awnings: awningRuns,
    balconies: balconyRuns,
    villageSpec: spec,
  });
  if (spec.hard) {
    kit.feature('hard-building', { flag: 'B', id: spec.id, minX: ax, minZ: az, maxX: bx, maxZ: bz });
  }
  return feature;
}

// --------------------------------------------------- 2. Civic Clock & Bell Spire Tower (NW1)

/**
 * Solberg Civic Clock Spire (`solberg-civic-spire`): sleek 6-story Nordic granite,
 * white-plaster & Falu-timber civic tower in the NW wedge between `hq-west-b` and
 * `warden-b`, crowned by a soaring tapered Norwegian dark-slate spire (`y = 62..74`,
 * lifted smoothly by `spireParts` + `revolve.ringStacks` in `fjord-village.js`!).
 * Zero METAL on ground floor -> blasts & topples cleanly as a standalone landmark!
 */
function buildCivicSpire(kit) {
  const C = CHURCH_SPEC;
  const { minX: ax, minZ: az, maxX: bx, maxZ: bz } = C.r;
  const y = C.floorY; // 37
  const mx = C.cx;    // 270
  const mz = C.cz;    // 737
  const windowRuns = [];
  const doorRecords = [];
  const stairRecords = [];
  const lampRecords = [];
  const corniceLines = [];

  // 1. Grounded foundation & open shaft clearance
  kit.foundation(ax, az, bx, bz, y, CONCRETE, COBBLE_WALL, 44);

  // 2. Lower Civic Podium (Floors 1-3: y = 37..49, 11x15 footprint)
  for (let f = 0; f < 3; f++) {
    const by = y + f * 4;
    const topY = by + 4;
    kit.walls(ax, az, bx, bz, by + 1, topY, f === 0 ? COBBLE_WALL : WHITE_PLASTER);
    kit.walls(ax, az, bx, bz, topY, topY, PALE);
    for (const [cx, cz] of [[ax, az], [bx, az], [ax, bz], [bx, bz]]) {
      kit.box(cx, by + 1, cz, cx, topY, cz, CONCRETE);
    }
    // Tall arched civic lancets on north, south, west, east walls
    if (f >= 1) {
      for (const ux of [ax + 2, mx, bx - 2]) {
        kit.box(ux, by + 2, az, ux, by + 3, az, GLASS);
        kit.box(ux, by + 2, bz, ux, by + 3, bz, GLASS);
        windowRuns.push(
          { face: '-z', line: az, u0: ux, u1: ux, y0: by + 2, y1: by + 3, arched: true },
          { face: '+z', line: bz, u0: ux, u1: ux, y0: by + 2, y1: by + 3, arched: true },
        );
      }
      for (const uz of [az + 3, mz, bz - 3]) {
        kit.box(ax, by + 2, uz, ax, by + 3, uz, GLASS);
        kit.box(bx, by + 2, uz, bx, by + 3, uz, GLASS);
        windowRuns.push(
          { face: '-x', line: ax, u0: uz, u1: uz, y0: by + 2, y1: by + 3, arched: true },
          { face: '+x', line: bx, u0: uz, u1: uz, y0: by + 2, y1: by + 3, arched: true },
        );
      }
    }
    buildFloorSlab(kit, ax, az, bx, bz, topY);
    if (f === 0) {
      // Grand South Portal facing Flag B Plaza + East & West side entrances
      kit.clear(mx - 1, y + 1, bz, mx + 1, y + 3, bz);
      kit.clear(bx, y + 1, mz - 1, bx, y + 3, mz);
      kit.clear(ax, y + 1, mz - 1, ax, y + 3, mz);
      doorRecords.push(
        { face: '+z', line: bz, u0: mx - 1, u1: mx + 1, y0: y + 1, y1: y + 3, arch: true },
        { face: '+x', line: bx, u0: mz - 1, u1: mz, y0: y + 1, y1: y + 3, arch: false },
        { face: '-x', line: ax, u0: mz - 1, u1: mz, y0: y + 1, y1: y + 3, arch: false },
      );
      // Ground-floor arched storefront windows flanking portal
      for (const uz of [az + 3, bz - 3]) {
        kit.box(ax, y + 2, uz, ax, y + 3, uz, GLASS);
        kit.box(bx, y + 2, uz, bx, y + 3, uz, GLASS);
        windowRuns.push(
          { face: '-x', line: ax, u0: uz, u1: uz, y0: y + 2, y1: y + 3, arched: true },
          { face: '+x', line: bx, u0: uz, u1: uz, y0: y + 2, y1: y + 3, arched: true },
        );
      }
    }
    // Walkable interior stairs climbing along inner west/north shaft inside 7x7 upper tower footprint
    placeStairFlight(kit, C.tower.minX, C.tower.minZ, C.tower.maxX, C.tower.maxZ, by, topY, (f & 1) ? 'ne' : 'sw', stairRecords, { isGround: f === 0 });
    if (kit.solid(mx, topY, mz)) {
      kit.set(mx, topY, mz, MC_GLOWSTONE);
      lampRecords.push({ x: mx, y: topY, z: mz, mount: 'ceiling', material: MC_GLOWSTONE });
    }
  }
  // Podium roof parapet around upper tower base (y = 50)
  kit.walls(ax, az, bx, bz, y + 13, y + 13, PALE);

  // 3. Upper Clock & Belfry Tower Shaft (7x7: 267..273, 734..740, y = 49..61)
  const T = C.tower;
  for (let f = 3; f < 6; f++) {
    const by = y + f * 4;
    const topY = by + 4;
    kit.walls(T.minX, T.minZ, T.maxX, T.maxZ, by + 1, topY, f === 5 ? DUST_WOOD : WHITE_PLASTER);
    for (const [cx, cz] of [[T.minX, T.minZ], [T.maxX, T.minZ], [T.minX, T.maxZ], [T.maxX, T.maxZ]]) {
      kit.box(cx, by + 1, cz, cx, topY, cz, CONCRETE);
    }
    if (f < 5) {
      // Clockface / observation arched windows on all 4 sides
      kit.box(mx - 1, by + 2, T.minZ, mx + 1, by + 3, T.minZ, GLASS);
      kit.box(mx - 1, by + 2, T.maxZ, mx + 1, by + 3, T.maxZ, GLASS);
      kit.box(T.minX, by + 2, mz - 1, T.minX, by + 3, mz + 1, GLASS);
      kit.box(T.maxX, by + 2, mz - 1, T.maxX, by + 3, mz + 1, GLASS);
      windowRuns.push(
        { face: '-z', line: T.minZ, u0: mx - 1, u1: mx + 1, y0: by + 2, y1: by + 3, arched: true },
        { face: '+z', line: T.maxZ, u0: mx - 1, u1: mx + 1, y0: by + 2, y1: by + 3, arched: true },
        { face: '-x', line: T.minX, u0: mz - 1, u1: mz + 1, y0: by + 2, y1: by + 3, arched: true },
        { face: '+x', line: T.maxX, u0: mz - 1, u1: mz + 1, y0: by + 2, y1: by + 3, arched: true },
      );
      buildFloorSlab(kit, T.minX, T.minZ, T.maxX, T.maxZ, topY);
      placeStairFlight(kit, T.minX, T.minZ, T.maxX, T.maxZ, by, topY, (f & 1) ? 'ne' : 'sw', stairRecords);
    } else {
      // Open panoramic belfry sniper perch at y = 57..61!
      kit.clear(mx - 1, by + 2, T.minZ, mx + 1, by + 3, T.minZ);
      kit.clear(mx - 1, by + 2, T.maxZ, mx + 1, by + 3, T.maxZ);
      kit.clear(T.minX, by + 2, mz - 1, T.minX, by + 3, mz + 1);
      kit.clear(T.maxX, by + 2, mz - 1, T.maxX, by + 3, mz + 1);
      // Hanging bronze bell + belfry lamp under concrete crossbeams (zero pins!)
      kit.box(T.minX - 1, C.eaveY, T.minZ - 1, T.maxX + 1, C.eaveY, T.maxZ + 1, CONCRETE);
      kit.clear(T.minX + 1, C.eaveY, T.minZ + 1, T.maxX - 1, C.eaveY, T.maxZ - 1);
      kit.box(T.minX + 1, C.eaveY, mz, T.maxX - 1, C.eaveY, mz, CONCRETE);
      kit.box(mx, C.eaveY, T.minZ + 1, mx, C.eaveY, T.maxZ - 1, CONCRETE);
      kit.set(mx, C.eaveY - 1, mz, RUST);
      kit.set(mx, C.eaveY - 2, mz, BUS_YELLOW);
      kit.set(mx, C.eaveY - 1, mz - 1, MC_GLOWSTONE);
      lampRecords.push({ x: mx, y: C.eaveY - 1, z: mz - 1, mount: 'ceiling', material: MC_GLOWSTONE });
      corniceLines.push(
        { face: '-z', line: T.minZ - 1, u0: T.minX, u1: T.maxX, y: C.eaveY, trim: PALE },
        { face: '+z', line: T.maxZ + 1, u0: T.minX, u1: T.maxX, y: C.eaveY, trim: PALE },
        { face: '-x', line: T.minX - 1, u0: T.minZ, u1: T.maxZ, y: C.eaveY, trim: PALE },
        { face: '+x', line: T.maxX + 1, u0: T.minZ, u1: T.maxZ, y: C.eaveY, trim: PALE },
      );
    }
  }

  // 4. Tapered Norwegian Dark-Slate Square-Pyramid Spire (y = 62..74 -> spireParts + ringStacks!)
  // Grounded concrete ring at y=61 + internal central concrete core post inside y=62..73 keeps spire & finial 0 pins!
  const spireTiers = [
    [62, 64, 3], // 7x7: 267..273, 734..740
    [65, 68, 2], // 5x5: 268..272, 735..739
    [69, 72, 1], // 3x3: 269..271, 736..738
    [73, 74, 0], // 1x1: 270, 737
  ];
  for (const [y0, y1, half] of spireTiers) {
    for (let yy = y0; yy <= y1; yy++) {
      if (half >= 1) {
        kit.walls(mx - half, mz - half, mx + half, mz + half, yy, yy, ROOF);
        if (yy === y1) {
          kit.walls(mx - (half - 1), mz - (half - 1), mx + (half - 1), mz + (half - 1), yy, yy, ROOF);
        }
      } else {
        kit.set(mx, yy, mz, ROOF);
      }
    }
  }
  // Slender finial spire mast & beacon (y = 75..77), supported via internal concrete king-post stopping at y=71 (strictly below y=72 ROOF cap!)
  kit.box(mx, C.eaveY + 1, mz, mx, C.spireTopY - 3, mz, CONCRETE);
  kit.box(mx, C.spireTopY + 1, mz, mx, C.crossTopY, mz, RUST);
  kit.box(mx - 1, C.crossTopY - 1, mz, mx + 1, C.crossTopY - 1, mz, RUST);

  kit.feature('building', {
    id: C.id,
    flag: 'B',
    church: true,
    minX: ax, minZ: az, maxX: bx, maxZ: bz,
    floorY: y,
    eave: C.eaveY,
    ridge: C.crossTopY,
    enterable: true,
    hard: true,
    windows: windowRuns,
    doors: doorRecords,
    stairs: stairRecords,
    lamps: lampRecords,
    cornices: corniceLines,
  });
  kit.feature('hard-building', { flag: 'B', id: C.id, minX: ax, minZ: az, maxX: bx, maxZ: bz });
  kit.feature('landmark', { id: C.id, kind: 'civic spire', x: mx + 0.5, y: C.crossTopY, z: mz + 0.5, primary: true });
}

// --------------------------------------------------- 3. Twin Staggered Destructible Skybridges

/**
 * Build twin staggered glazed pedestrian skybridges spanning East Boulevard (`b-e`)
 * between `solberg-east-north` and `solberg-east-south`. Blastable CONCRETE decks
 * and roofs (`span 10`, max hop 9 -> 0 pins!), panoramic GLASS corridors, structural
 * frame ribs every 4 m, warm overhead lights, and open walk-through portals at both ends.
 */
function buildSkybridges(kit) {
  for (const sb of SKYBRIDGES) {
    const { x0, x1, z0, z1, northWallZ, southWallZ, deckY, height } = sb;
    const roofY = deckY + height;
    const windowRuns = [];
    const lampRecords = [];

    // 1. Continuous blastable CONCRETE floor deck & roof slab (ties cleanly into both tower walls!)
    kit.box(x0, deckY, northWallZ, x1, deckY, southWallZ, CONCRETE);
    kit.box(x0, roofY, northWallZ, x1, roofY, southWallZ, CONCRETE);

    // 2. Clear walkable interior corridor (2 m wide x 3 m tall) + punch walk-through portals in both towers!
    kit.clear(x0 + 1, deckY + 1, northWallZ, x1 - 1, roofY - 1, southWallZ);

    // 3. Low solid PALE/CONCRETE sill (deckY+1) + full panoramic GLASS walls (deckY+2..deckY+3)
    kit.box(x0, deckY + 1, z0, x0, deckY + 1, z1, PALE);
    kit.box(x1, deckY + 1, z0, x1, deckY + 1, z1, PALE);
    kit.box(x0, deckY + 2, z0, x0, roofY - 1, z1, GLASS);
    kit.box(x1, deckY + 2, z0, x1, roofY - 1, z1, GLASS);

    // 4. Rhythmic CONCRETE portal frame ribs every 4 m (breaking glass into sleek 3 m glazed bays!)
    let segStart = z0;
    for (let z = z0 + 3; z <= z1; z += 4) {
      if (z - 1 >= segStart) {
        windowRuns.push(
          { face: '-x', line: x0, u0: segStart, u1: z - 1, y0: deckY + 2, y1: roofY - 1 },
          { face: '+x', line: x1, u0: segStart, u1: z - 1, y0: deckY + 2, y1: roofY - 1 },
        );
      }
      kit.box(x0, deckY + 1, z, x0, roofY - 1, z, CONCRETE);
      kit.box(x1, deckY + 1, z, x1, roofY - 1, z, CONCRETE);
      segStart = z + 1;
    }
    if (segStart <= z1) {
      windowRuns.push(
        { face: '-x', line: x0, u0: segStart, u1: z1, y0: deckY + 2, y1: roofY - 1 },
        { face: '+x', line: x1, u0: segStart, u1: z1, y0: deckY + 2, y1: roofY - 1 },
      );
    }

    // 5. Recessed overhead corridor lamps spaced every 4 m
    const mx = (x0 + x1) >> 1;
    for (let lz = z0 + 2; lz <= z1 - 2; lz += 4) {
      kit.set(mx, roofY, lz, MC_GLOWSTONE);
      lampRecords.push({ x: mx, y: roofY, z: lz, mount: 'ceiling', material: MC_GLOWSTONE });
    }

    kit.feature('skybridge', {
      id: sb.id,
      flag: 'B',
      minX: x0, maxX: x1, minZ: z0, maxZ: z1,
      deckY, roofY,
      windows: windowRuns,
      lamps: lampRecords,
    });
  }
}

// --------------------------------------------------- 4. Urban Avenues, Transit Plaza & Street Furniture

function buildUrbanPlazaAndStreets(kit) {
  // 1. Paved urban sidewalk apron & Solberg Central Transit Plaza centered on Flag B (294, 774)
  for (let z = 708; z <= 822; z++) {
    for (let x = 246; x <= 346; x++) {
      if (!inBox(x, z) || kit.isRoad(x, z, 0.2) || kit.isWater(x, z)) continue;
      const g = kit.top(x, z);
      if (kit.surface(x, z) !== g) continue; // never overwrite building foundations!
      const ring = Math.hypot(x + 0.5 - FLAG.x, z + 0.5 - FLAG.z);
      if (ring <= 26) {
        // Central Transit Plaza: dressed granite cobbles + crisp PALE concentric plaza inlays
        const inlay = (ring >= 6.5 && ring <= 7.5) || (ring >= 15.5 && ring <= 16.5);
        kit.paint(x, z, inlay ? PALE : MC_COBBLE);
      } else if (x >= 248 && x <= 344 && z >= 710 && z <= 818) {
        // City block sidewalks surrounding every high-rise
        kit.paint(x, z, ((x + z) & 3) === 0 ? MC_COBBLE : CONCRETE);
      }
    }
  }

  // 2. Paved ASPHALT urban cross-streets with crosswalk zebra stripes connecting every block
  for (const avenue of CITY_AVENUES) {
    for (let i = 1; i < avenue.length; i++) {
      for (const [x, z] of lineCells(avenue[i - 1][0], avenue[i - 1][1], avenue[i][0], avenue[i][1])) {
        for (let dz = -2; dz <= 2; dz++) {
          for (let dx = -2; dx <= 2; dx++) {
            const cx = x + dx, cz = z + dz;
            if (!inBox(cx, cz) || kit.isRoad(cx, cz, 0.2) || kit.isWater(cx, cz)) continue;
            if (kit.surface(cx, cz) !== kit.top(cx, cz)) continue;
            // Subtle pale lane markings along street centerlines
            const center = dx === 0 && dz === 0 && (((cx + cz) % 5) < 2);
            kit.paint(cx, cz, center ? PALE : ASPHALT);
          }
        }
      }
    }
  }

  // 3. Dressed Granite Plaza Fountain Pavilion (`WELL_AT = 286.5, 779.5`, revolve.well compatible!)
  const wx = Math.floor(WELL_AT.x), wz = Math.floor(WELL_AT.z);
  const wg = kit.top(wx, wz);
  kit.cylinder(WELL_AT.x, WELL_AT.z, 1.6, wg + 1, wg + 1, COBBLE_WALL);
  kit.set(wx, wg, wz, MC_CLAY);
  for (const [dx, dz] of [[-1, -1], [1, 1]]) {
    kit.box(wx + dx, wg + 2, wz + dz, wx + dx, wg + 3, wz + dz, TIMBER);
  }
  kit.box(wx - 1, wg + 4, wz - 1, wx + 1, wg + 4, wz + 1, ROOF);
  kit.feature('cover', { cover: 'well', x: WELL_AT.x, z: WELL_AT.z, y: wg + 1, height: 1 });

  // 4. Covered Transit Plaza Kiosks / Bus Shelters (clean urban cover & warm glow)
  for (const st of MARKET_STALLS) {
    const g = kit.maxTop(st.x0, st.z0, st.x1, st.z1);
    kit.foundation(st.x0, st.z0, st.x1, st.z1, g, CONCRETE, COBBLE_WALL, 5);
    for (const [px, pz] of [[st.x0, st.z0], [st.x1, st.z0], [st.x0, st.z1], [st.x1, st.z1]]) {
      kit.box(px, g + 1, pz, px, g + 3, pz, TIMBER);
    }
    if (st.axis === 'x') {
      kit.box(st.x0 + 1, g + 1, st.z1, st.x1 - 1, g + 1, st.z1, CONCRETE);
      kit.box(st.x0 + 1, g + 2, st.z1, st.x1 - 1, g + 3, st.z1, GLASS);
      kit.box(st.x0, g + 3, st.z0, st.x1, g + 3, st.z0, TIMBER);
      for (let x = st.x0; x <= st.x1; x++) {
        kit.box(x, g + 4, st.z0, x, g + 4, st.z1, (x & 1) === 0 ? st.trim : WHITE_PLASTER);
      }
      kit.set((st.x0 + st.x1) >> 1, g + 3, st.z1, MC_GLOWSTONE);
    } else {
      kit.box(st.x1, g + 1, st.z0 + 1, st.x1, g + 1, st.z1 - 1, CONCRETE);
      kit.box(st.x1, g + 2, st.z0 + 1, st.x1, g + 3, st.z1 - 1, GLASS);
      kit.box(st.x0, g + 3, st.z0, st.x0, g + 3, st.z1, TIMBER);
      for (let z = st.z0; z <= st.z1; z++) {
        kit.box(st.x0, g + 4, z, st.x1, g + 4, z, (z & 1) === 0 ? st.trim : WHITE_PLASTER);
      }
      kit.set(st.x1, g + 3, (st.z0 + st.z1) >> 1, MC_GLOWSTONE);
    }
    kit.feature('cover', { cover: 'stall', id: st.id, minX: st.x0, minZ: st.z0, maxX: st.x1, maxZ: st.z1, floorY: g, height: 4 });
  }

  // 5. Sleek Urban Streetlights flanking avenues & plaza margins
  for (const lp of LANTERN_POSTS) {
    if (!inBox(lp.x, lp.z) || kit.isRoad(lp.x, lp.z, 1.0)) continue;
    const g = kit.top(lp.x, lp.z);
    if (kit.surface(lp.x, lp.z) !== g) continue;
    kit.box(lp.x, g + 1, lp.z, lp.x, g + 3, lp.z, RUST);
    kit.set(lp.x, g + 4, lp.z, MC_GLOWSTONE);
    kit.feature('lantern-post', { x: lp.x, y: g + 4, z: lp.z });
    kit.recordLight({ x: lp.x + 0.5, y: g + 4.5, z: lp.z + 0.5, color: 0xffd28a, range: 15 });
  }

  // 6. Clean paved Jeep motor-pool parking bay (`flag-B-jeep` at 280.5, 792.5)
  kit.paintRect(277, 789, 284, 796, ASPHALT);
}

// --------------------------------------------------- 5. Urban Defenses, Street Cover & Framing Nature

function buildUrbanDefensesAndNature(kit, rng) {
  // Concrete Jersey barriers & urban sandbag checkpoints along main avenue approaches
  concreteBarrier(kit, 319, 772, { alongX: true, length: 4, height: 2 });
  concreteBarrier(kit, 319, 784, { alongX: true, length: 4, height: 2 });
  concreteBarrier(kit, 290, 746, { alongX: true, length: 4, height: 2 });
  concreteBarrier(kit, 270, 758, { alongX: false, length: 4, height: 2 });
  concreteBarrier(kit, 282, 799, { alongX: true, length: 4, height: 1 });

  sandbagLine(kit, [[318, 764], [322, 764]], { height: 2, roadMargin: 2.0 });
  sandbagLine(kit, [[344, 766], [350, 766]], { height: 2, roadMargin: 2.0 });
  sandbagLine(kit, [[344, 790], [350, 790]], { height: 2, roadMargin: 2.0 });
  sandbagNest(kit, 351, 796, { facing: '+x', snowCap: false });
  sandbagNest(kit, 318, 738, { facing: '+x', snowCap: false });

  // Low granite street-edge planter retaining walls framing outer avenues
  stoneWall(kit, [[244, 766], [244, 783]], { height: 1, snowCap: false, roadMargin: 2.0 });
  stoneWall(kit, [[284, 822], [302, 822]], { height: 2, snowCap: false, roadMargin: 2.0 });
  stoneWall(kit, [[322, 812], [342, 812]], { height: 2, snowCap: false, roadMargin: 2.0 });

  // Parked Nordic City Utility Snowplow Truck on the SW avenue (clear of jeep & buildings!)
  arcticTruck(kit, 276, 814, { alongX: false, snowplow: true, colour: BUS_YELLOW });

  // Urban supply crates near plaza corners & boulevard checkpoints
  supplyCrates(kit, 287, 796, { w: 2, d: 2, h: 2, tarp: true });
  supplyCrates(kit, 319, 792, { w: 2, d: 2, h: 1 });
  supplyCrates(kit, 344, 756, { w: 2, d: 2, h: 2 });

  // Boreal pines, alpine birches & granite boulders framing the outer city perimeter
  const pines = [
    [224, 744, 13], [228, 756, 12], [222, 782, 13], [226, 808, 13], [234, 824, 12],
    [252, 832, 13], [270, 838, 12], [296, 834, 13], [322, 832, 12], [344, 822, 12],
    [358, 806, 13], [360, 774, 12], [358, 748, 13], [350, 734, 12], [318, 712, 13],
    [298, 704, 13], [266, 708, 12], [240, 708, 12], [232, 728, 13], [254, 720, 12],
    [238, 770, 12], [240, 798, 12], [250, 818, 12], [354, 760, 12], [356, 790, 12],
  ];
  for (const [tx, tz, h] of pines) {
    if (!inBox(tx, tz) || roadClearance(tx + 0.5, tz + 0.5) < 3.5) continue;
    if (kit.surface(tx, tz) !== kit.top(tx, tz)) continue;
    nordicPine(kit, tx, tz, h, rng, { snowCap: false });
  }

  const birches = [
    [244, 754, 8], [283, 734, 9], [316, 744, 8], [308, 808, 9],
    [248, 796, 8], [278, 826, 8], [346, 806, 8], [314, 720, 8],
  ];
  for (const [bx, bz, h] of birches) {
    if (!inBox(bx, bz) || roadClearance(bx + 0.5, bz + 0.5) < 2.5) continue;
    if (kit.surface(bx, bz) !== kit.top(bx, bz)) continue;
    alpineBirch(kit, bx, bz, h, rng);
  }

  const boulders = [
    [224, 794], [248, 826], [306, 832], [354, 814], [354, 738], [236, 738], [278, 708],
  ];
  for (const [rx, rz] of boulders) {
    if (!inBox(rx, rz) || roadClearance(rx + 0.5, rz + 0.5) < 3.0) continue;
    graniteBoulder(kit, rx, rz, rng, { radius: 1.8, snow: true });
  }
}

// --------------------------------------------------- public entry point

/**
 * Build Flag B: Solberg City West (`fjord`), strictly inside `SITE_BOXES.village`.
 */
export function buildVillage(kit) {
  const rng = seededRandom(0x501b39);

  // 1. Six Distinct Urban High-Rise & Mid-Rise City Blocks (26-42 m tall)
  for (const spec of VILLAGE_BUILDINGS) buildHighRise(kit, spec);

  // 2. Iconic NW Nordic Civic Clock & Bell Spire Tower (tapered slate spire y74, finial y77)
  buildCivicSpire(kit);

  // 3. Twin Staggered Destructible Glass Pedestrian Skybridges over East Boulevard (`b-e`)
  buildSkybridges(kit);

  // 4. Solberg Central Transit Plaza, Paved Avenues, Fountain Pavilion, Kiosks & Streetlights
  buildUrbanPlazaAndStreets(kit);

  // 5. Urban Barriers, Sandbag Checkpoints, Utility Truck & Framing Alpine Pines/Birches
  buildUrbanDefensesAndNature(kit, rng);

  // 6. Explicit safety reservations for Flag B, Supply Cache & Jeep Pad
  kit.reserve(FLAG.x - 2, FLAG.z - 2, FLAG.x + 2, FLAG.z + 2, 5, 'flag-B');
  kit.reserve(JEEP.x - 3.5, JEEP.z - 3.5, JEEP.x + 3.5, JEEP.z + 3.5, 5, 'flag-B-jeep');
}
