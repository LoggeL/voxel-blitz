// Flag D, Bastion Citadel (512, 512) — DOWNTOWN ISLAND HIGH-RISE PLAZA!
// Iconic mid-fjord urban high-rise centerpiece of Ironfjord, blending sleek
// Nordic-modern glass-and-concrete skyscrapers with maritime harbor landmarks,
// engineered from the ground up for sub-voxel cratering, break edges, and
// dramatic rigid-chunk skyscraper collapses (SITE_BOXES.citadel: 404..620, 432..592).
//
// Major architectural zones:
//   1. Twin Armored Steel-Truss Causeway Bridges (`citadel-west` & `citadel-east`,
//      deckY = 31, 6 m tank headroom, 19 m clear boat channels) + Modernist
//      Bridgehead Security Portals with overhead pedestrian skywalks (y = 39).
//   2. Five Structurally Independent Nordic-Modern High-Rise Towers (36-50 m tall,
//      reaching y = 73..91 safely below SY = 112) framing Flag D Avenue & Plaza:
//      - `citadel-tower-south`: 48 m Citadel Command Spire (y = 36 -> 84, crown 89)
//        with flush `BASTION CITADEL` fascia (z = 521, y = 42..44), South Radar
//        Terrace (y = 54) carrying the exact Steel Naval Radar Mast (`CITADEL_RADAR_SPEC`,
//        y = 55..67, topples south), and a 9-story glass-and-concrete skyscraper slab.
//      - `citadel-tower-ne`: 50 m Nordic Exchange Tower (y = 36 -> 82, crown 91),
//        chalk-white & glass skyscraper with Floor 8 sky terrace & rooftop helipad spire.
//      - `citadel-tower-nw`: 41 m West Fjord Plaza Tower (y = 35 -> 71, crown 76),
//        Nordic clinker-brick & concrete commercial high-rise with plaza balconies.
//      - `citadel-tower-sw`: 38 m Harborview Tower (y = 35 -> 68, crown 73),
//        concrete & fjord-teal curtain-wall high-rise with rooftop skylight crown.
//      - `citadel-tower-se`: 39 m Borealis Commerce Tower (y = 35 -> 68, crown 74),
//        industrial soot-brick & corrugated-steel loft skyscraper overlooking East Bridge.
//   3. Three Elevated Glass-and-Concrete Skybridges spanning over Flag D Avenue
//      and both courtyards, engineered with zero-pin mid-span stepped expansion
//      joints (0.5 m walkable step, zero 6-face adjacency) so every skyscraper
//      topples independently and shears its skybridge half cleanly mid-air!
//   4. North Waterfront Retail Arcade (2-story open colonnade & rooftop terrace),
//      Striped Fjord Lighthouse (NE headland, y = 32 -> 66, 1:1 revolve twin),
//      South Waterfront Metro Tunnel & Armored Boat Landing Quay with twin piers,
//      North Amphibious Pier, smoking tank wreck, plaza barriers & waterfront promenade.
//
// Generator code: import block IDs ONLY from `../blocks.js` (zero worlddata/templates).

import {
  ACCENT, AIR, ASPHALT, BARRICADE, BRICK, COBBLE_WALL, CONCRETE, CORRUGATED_STEEL,
  DUST_CRATE, DUST_ROCK, DUST_SANDSTONE, GLASS, GRAVEL, MC_GLOWSTONE, MC_WATER, METAL,
  PALE, PLANK, ROOF, ROOFLIGHT, RUST, SOOT_BRICK, TEAL_SIDING, TERRACOTTA_ROOF, TIMBER,
  TRUCK_RED, WHITE_PLASTER, YELLOW_SIDING,
} from '../blocks.js';
import {
  FJORD_CELL_KIND as KIND, FJORD_CROSSINGS, SITE_BOXES, citadelIslandDist,
} from '../fjord-terrain.js';
import { FJORD_SITES, fjordReservedCells } from './layout.js';
import { roadClearance } from './plan.js';
import { pier, quayWall } from './kit.js';
import {
  arcticTruck, concreteBarrier, furnishConsole, furnishCrateShelf, furnishTable,
  mooringBollard, sandbagNest, supplyCrates, wreckTank,
} from './props.js';

const BOX = SITE_BOXES.citadel; // { minX: 404, maxX: 620, minZ: 432, maxZ: 592 }

// ------------------------------------------------ exported specs & layout data

/**
 * Exact Steel Naval Radar Mast specification on the Command Spire South Radar Deck,
 * exported for `radar-citadel` dynamic map event (Flag D).
 * Top voxel (512, 67, 534) is solid METAL with open air at y = 68..69 for the
 * Three.js rotating radar head (`mount`). Topples south off the deck away from
 * Flag D (512, 512) and the east-west axis highway.
 */
export const CITADEL_RADAR_SPEC = Object.freeze({
  x: 512.5,
  z: 534.5,
  baseY: 55,
  topY: 67,
  mount: Object.freeze({ x: 512.5, y: 68, z: 534.5, scale: 1.15 }),
  anchor: Object.freeze({ x: 512.5, y: 68, z: 534.5 }),
  box: Object.freeze({ x0: 510, y0: 55, z0: 532, x1: 514, y1: 67, z1: 536 }),
  blocks: Object.freeze([METAL, RUST, CONCRETE, PALE, ACCENT]),
  topple: Object.freeze({
    hinge: Object.freeze([512.5, 55, 536]),
    dir: Object.freeze([0, 1]),
    minRise: 3,
  }),
});

/** Shared authoritative geometry constants for `shapes/citadel.js` and `mesh-pieces/sites/fjord-citadel.js`. */
export const CITADEL_LAYOUT = Object.freeze({
  box: BOX,
  bridges: Object.freeze([
    Object.freeze({
      id: 'citadel-west',
      deckX0: 404, deckX1: 463, z0: 507, z1: 516, trussZ0: 506, trussZ1: 517, deckY: 31,
      piers: Object.freeze([[407, 409], [422, 424], [444, 446], [458, 460]]),
      trussX0: 416, trussX1: 452, trussY0: 32, trussY1: 38, bayEvery: 4,
      portalXs: Object.freeze([420, 424, 428, 440, 444, 448]),
    }),
    Object.freeze({
      id: 'citadel-east',
      deckX0: 560, deckX1: 619, z0: 507, z1: 516, trussZ0: 506, trussZ1: 517, deckY: 31,
      piers: Object.freeze([[563, 565], [577, 579], [599, 601], [614, 616]]),
      trussX0: 571, trussX1: 607, trussY0: 32, trussY1: 38, bayEvery: 4,
      portalXs: Object.freeze([575, 579, 583, 595, 599, 603]),
    }),
  ]),
  // Modernist Bridgehead Security Portals flanking both causeway approaches (clear of citadel-bh-* lights at x=467 & x=556!)
  gateways: Object.freeze([
    Object.freeze({ id: 'west-gateway-n', x0: 460, z0: 500, x1: 465, z1: 505, floorY: 32, topY: 39, door: '+x' }),
    Object.freeze({ id: 'west-gateway-s', x0: 460, z0: 518, x1: 465, z1: 523, floorY: 32, topY: 39, door: '+x' }),
    Object.freeze({ id: 'east-gateway-n', x0: 558, z0: 500, x1: 563, z1: 505, floorY: 32, topY: 39, door: '-x' }),
    Object.freeze({ id: 'east-gateway-s', x0: 558, z0: 518, x1: 563, z1: 523, floorY: 32, topY: 39, door: '-x' }),
  ]),
  gatewayWalks: Object.freeze([
    Object.freeze({ x0: 461, x1: 464, z0: 506, z1: 517, floorY: 39, parapetTop: 40 }),
    Object.freeze({ x0: 559, x1: 562, z0: 506, z1: 517, floorY: 39, parapetTop: 40 }),
  ]),
  // Five structurally independent Downtown High-Rise Towers (all ground-floor columns 100% blastable, ZERO METAL!)
  towers: Object.freeze([
    Object.freeze({
      id: 'citadel-tower-south',
      name: 'Citadel Command Spire',
      x0: 503, z0: 521, x1: 521, z1: 539,
      floorY: 36,
      // Floors 1-3 podium (19x19, y=36..54, South Radar Deck at z=531..539 y=54) + Floors 4-9 tower slab (19x10, z=521..530, y=54..84)
      floors: Object.freeze([36, 42, 48, 54, 59, 64, 69, 74, 79, 84]),
      upperBox: Object.freeze({ x0: 503, z0: 521, x1: 521, z1: 530, fromFloor: 3 }),
      crownY: 89,
      palette: Object.freeze({
        pier: PALE, corner: CONCRETE, spandrel: CONCRETE, upperWall: PALE,
        accent: TEAL_SIDING, sill: CONCRETE, mullion: CONCRETE, stair: PLANK, partition: WHITE_PLASTER,
      }),
      lobbyPiersX: Object.freeze([503, 504, 508, 509, 515, 516, 520, 521]),
      lobbyPiersZ: Object.freeze([521, 522, 525, 526, 530, 531, 534, 535, 538, 539]),
      signSkip: Object.freeze({ face: '-z', line: 521, u0: 505, u1: 519, y0: 42, y1: 44 }),
      hasRadarDeck: true,
      doors: Object.freeze([
        Object.freeze({ face: '-z', u0: 510, u1: 514 }),
        Object.freeze({ face: '-x', u0: 527, u1: 529 }),
        Object.freeze({ face: '+x', u0: 527, u1: 529 }),
        Object.freeze({ face: '+z', u0: 511, u1: 513 }),
      ]),
      skyPortals: Object.freeze([
        Object.freeze({ face: '-x', floorIdx: 4, u0: 525, u1: 526 }), // y=59 -> SW Plaza Skybridge
        Object.freeze({ face: '+x', floorIdx: 3, u0: 525, u1: 526 }), // y=54 -> SE Plaza Skybridge
      ]),
      balconies: Object.freeze([
        Object.freeze({ face: '-z', floorIdx: 5, u0: 507, u1: 517 }), // y=64 overlooking Flag D!
        Object.freeze({ face: '-z', floorIdx: 7, u0: 507, u1: 517 }), // y=74 overlooking Flag D!
      ]),
      spire: Object.freeze({ cx: 512, cz: 525, y0: 85, y1: 91 }),
    }),
    Object.freeze({
      id: 'citadel-tower-ne',
      name: 'Nordic Exchange Tower',
      x0: 522, z0: 487, x1: 535, z1: 503,
      floorY: 36,
      // 9 stories + step-back sky penthouse at Floor 7 (y=72..82) + crown spire to y=91 (55 m!)
      floors: Object.freeze([36, 42, 47, 52, 57, 62, 67, 72, 77, 82]),
      upperBox: Object.freeze({ x0: 523, z0: 489, x1: 534, z1: 501, fromFloor: 7 }),
      crownY: 87,
      palette: Object.freeze({
        pier: WHITE_PLASTER, corner: PALE, spandrel: CONCRETE, upperWall: WHITE_PLASTER,
        accent: TEAL_SIDING, sill: CONCRETE, mullion: CONCRETE, stair: PLANK, partition: WHITE_PLASTER,
      }),
      lobbyPiersX: Object.freeze([522, 523, 525, 526, 531, 532, 534, 535]),
      lobbyPiersZ: Object.freeze([487, 488, 491, 492, 497, 498, 502, 503]),
      doors: Object.freeze([
        Object.freeze({ face: '+z', u0: 527, u1: 530 }),
        Object.freeze({ face: '-x', u0: 493, u1: 496 }),
      ]),
      skyPortals: Object.freeze([]),
      balconies: Object.freeze([
        Object.freeze({ face: '+z', floorIdx: 3, u0: 525, u1: 532 }), // y=52 facing Flag D
        Object.freeze({ face: '-x', floorIdx: 5, u0: 491, u1: 499 }), // y=62 facing Tank Plaza
      ]),
      spire: Object.freeze({ cx: 528, cz: 495, y0: 83, y1: 91 }),
    }),
    Object.freeze({
      id: 'citadel-tower-nw',
      name: 'West Fjord Plaza Tower',
      x0: 472, z0: 487, x1: 486, z1: 503,
      floorY: 35,
      // 7 stories (y=35 -> 71, 36 m roof + 5 m penthouse = 41 m!)
      floors: Object.freeze([35, 41, 46, 51, 56, 61, 66, 71]),
      upperBox: Object.freeze({ x0: 474, z0: 489, x1: 484, z1: 501, fromFloor: 6 }),
      crownY: 76,
      palette: Object.freeze({
        pier: BRICK, corner: SOOT_BRICK, spandrel: CONCRETE, upperWall: BRICK,
        accent: YELLOW_SIDING, sill: CONCRETE, mullion: TIMBER, stair: PLANK, partition: WHITE_PLASTER,
      }),
      lobbyPiersX: Object.freeze([472, 473, 475, 476, 481, 482, 485, 486]),
      lobbyPiersZ: Object.freeze([487, 488, 491, 492, 497, 498, 502, 503]),
      doors: Object.freeze([
        Object.freeze({ face: '+z', u0: 477, u1: 480 }),
        Object.freeze({ face: '+x', u0: 493, u1: 496 }),
      ]),
      skyPortals: Object.freeze([
        Object.freeze({ face: '+z', floorIdx: 3, u0: 478, u1: 479 }), // y=51 -> West Avenue Skybridge North Half
      ]),
      balconies: Object.freeze([
        Object.freeze({ face: '+x', floorIdx: 4, u0: 491, u1: 499 }), // y=56 facing Plaza
        Object.freeze({ face: '-x', floorIdx: 5, u0: 491, u1: 499 }), // y=61 facing West Bridge
      ]),
      spire: null,
    }),
    Object.freeze({
      id: 'citadel-tower-sw',
      name: 'Harborview Tower',
      x0: 472, z0: 520, x1: 485, z1: 536,
      floorY: 35,
      // 6 stories (y=35 -> 68, crown 73 = 38 m!) — floors align with West Avenue Skybridge (y=52) & SW Plaza Skybridge (y=58)!
      floors: Object.freeze([35, 41, 47, 52, 58, 63, 68]),
      upperBox: null,
      crownY: 73,
      palette: Object.freeze({
        pier: COBBLE_WALL, corner: CONCRETE, spandrel: CONCRETE, upperWall: PALE,
        accent: TEAL_SIDING, sill: CONCRETE, mullion: CONCRETE, stair: PLANK, partition: WHITE_PLASTER,
      }),
      lobbyPiersX: Object.freeze([472, 473, 476, 481, 484, 485]),
      lobbyPiersZ: Object.freeze([520, 521, 524, 527, 531, 535, 536]),
      doors: Object.freeze([
        Object.freeze({ face: '-z', u0: 477, u1: 480 }),
        Object.freeze({ face: '+x', u0: 528, u1: 530 }),
      ]),
      skyPortals: Object.freeze([
        Object.freeze({ face: '-z', floorIdx: 3, u0: 478, u1: 479 }), // y=52 -> West Avenue Skybridge South Half
        Object.freeze({ face: '+x', floorIdx: 4, u0: 525, u1: 526 }), // y=58 -> SW Plaza Skybridge West Half
      ]),
      balconies: Object.freeze([
        Object.freeze({ face: '-x', floorIdx: 3, u0: 524, u1: 532 }), // y=52 facing West Bridge/Fjord
        Object.freeze({ face: '-z', floorIdx: 5, u0: 475, u1: 482 }), // y=63 facing Flag D Avenue
      ]),
      spire: null,
    }),
    Object.freeze({
      id: 'citadel-tower-se',
      name: 'Borealis Commerce Tower',
      x0: 537, z0: 520, x1: 550, z1: 536,
      floorY: 35,
      // 6 stories (y=35 -> 68, crown 74 = 39 m!) — Floor 3 (y=53) launches SE Plaza Skybridge to Command Spire (y=54)!
      floors: Object.freeze([35, 41, 47, 53, 58, 63, 68]),
      upperBox: null,
      crownY: 74,
      palette: Object.freeze({
        pier: SOOT_BRICK, corner: SOOT_BRICK, spandrel: CONCRETE, upperWall: SOOT_BRICK,
        accent: CORRUGATED_STEEL, sill: CONCRETE, mullion: CONCRETE, stair: PLANK, partition: WHITE_PLASTER,
      }),
      lobbyPiersX: Object.freeze([537, 538, 541, 546, 549, 550]),
      lobbyPiersZ: Object.freeze([520, 521, 524, 527, 531, 535, 536]),
      doors: Object.freeze([
        Object.freeze({ face: '-z', u0: 542, u1: 545 }),
        Object.freeze({ face: '-x', u0: 528, u1: 530 }),
      ]),
      skyPortals: Object.freeze([
        Object.freeze({ face: '-x', floorIdx: 3, u0: 525, u1: 526 }), // y=53 -> SE Plaza Skybridge East Half
      ]),
      balconies: Object.freeze([
        Object.freeze({ face: '+x', floorIdx: 4, u0: 524, u1: 532 }), // y=58 facing East Bridge
        Object.freeze({ face: '-z', floorIdx: 5, u0: 540, u1: 547 }), // y=63 facing Flag D Avenue
      ]),
      spire: Object.freeze({ cx: 543, cz: 528, y0: 69, y1: 75 }),
    }),
  ]),
  // Three cantilevered glass-and-concrete skybridges with zero-6-face mid-span 0.5 m step expansion joints!
  skybridges: Object.freeze([
    Object.freeze({
      id: 'skybridge-west-avenue',
      axis: 'z',
      u0: 477, u1: 480, // side walls 477 & 480, walkable deck 478..479
      low: Object.freeze({ start: 504, end: 511, y: 51, wallStart: 504, wallEnd: 510 }),  // North half from T3 (z=503, y=51)
      high: Object.freeze({ start: 512, end: 519, y: 52, stepAt: 512 }),                  // South half from T4 (z=520, y=52)
    }),
    Object.freeze({
      id: 'skybridge-sw-plaza',
      axis: 'x',
      u0: 524, u1: 527, // side walls 524 & 527, walkable deck 525..526
      low: Object.freeze({ start: 486, end: 494, y: 58, wallStart: 486, wallEnd: 493 }),  // West half from T4 (x=485, y=58)
      high: Object.freeze({ start: 495, end: 502, y: 59, stepAt: 495 }),                  // East half from T1 (x=503, y=59)
    }),
    Object.freeze({
      id: 'skybridge-se-plaza',
      axis: 'x',
      u0: 524, u1: 527,
      low: Object.freeze({ start: 530, end: 536, y: 53, wallStart: 531, wallEnd: 536 }),  // East half from T5 (x=537, y=53), open landing at 530
      high: Object.freeze({ start: 522, end: 529, y: 54, stepAt: 529 }),                  // West half from T1 (x=521, y=54), 0.5 m step at 529
    }),
  ]),
  arcade: Object.freeze({
    id: 'citadel-north-arcade',
    x0: 495, z0: 468, x1: 517, z1: 479,
    floorY: 34, midY: 39, roofY: 44,
  }),
  radar: CITADEL_RADAR_SPEC,
  lighthouse: Object.freeze({
    cx: 530.5, cz: 474.5, baseY: 32, plinthTop: 35, galleryY: 56, lanternY0: 57, lanternY1: 59, domeY0: 61, domeY1: 63, finialTop: 66,
    bands: Object.freeze([
      Object.freeze({ y0: 36, y1: 40, r: 3.5, thickness: 0.75, mat: WHITE_PLASTER }),
      Object.freeze({ y0: 40, y1: 44, r: 3.5, thickness: 0.75, mat: TRUCK_RED }),
      Object.freeze({ y0: 44, y1: 48, r: 3.5, thickness: 0.75, mat: WHITE_PLASTER }),
      Object.freeze({ y0: 48, y1: 52, r: 3.5, thickness: 0.75, mat: TRUCK_RED }),
      Object.freeze({ y0: 52, y1: 56, r: 3.5, thickness: 0.75, mat: WHITE_PLASTER }),
    ]),
    dome: Object.freeze({
      y0: 61,
      profile: Object.freeze([[2.5, 0], [2.5, 1], [1.5, 1], [1.5, 3]]),
      mat: TERRACOTTA_ROOF,
    }),
  }),
  quay: Object.freeze({ x0: 500, z0: 567, x1: 524, z1: 572, deckY: 25 }),
  tunnel: Object.freeze({ floorY: 27, ceilY: 31 }),
  plazaLamps: Object.freeze([
    Object.freeze({ x: 504, z: 505 }),
    Object.freeze({ x: 520, z: 505 }),
    Object.freeze({ x: 504, z: 518 }),
    Object.freeze({ x: 520, z: 518 }),
  ]),
  quayLamps: Object.freeze([
    Object.freeze({ x: 503, z: 571, y0: 26, y1: 28 }),
    Object.freeze({ x: 521, z: 571, y0: 26, y1: 28 }),
    Object.freeze({ x: 503, z: 458, y0: 25, y1: 27 }),
  ]),
  barriers: Object.freeze([
    Object.freeze({ x: 488, z: 505, alongX: true }),
    Object.freeze({ x: 536, z: 518, alongX: true }),
    Object.freeze({ x: 501, z: 547, alongX: true }),
    Object.freeze({ x: 521, z: 547, alongX: true }),
  ]),
});

// ------------------------------------------------------------ keep-out helpers

function inSiteBox(x, z) {
  return x >= BOX.minX && x <= BOX.maxX && z >= BOX.minZ && z <= BOX.maxZ;
}

/** Build an exact keep-out tester covering all Flag D spawns, tank pads, flag, cache & road. */
function createKeepOut() {
  const rects = fjordReservedCells().filter(
    (r) => r.maxX >= BOX.minX && r.minX <= BOX.maxX && r.maxZ >= BOX.minZ && r.minZ <= BOX.maxZ,
  );
  rects.push(
    { minX: 509, maxX: 515, minZ: 509, maxZ: 515 }, // Flag D (512, 512)
    { minX: 516, maxX: 521, minZ: 510, maxZ: 515 }, // Supply cache (518.5, 512.5)
    { minX: 494, maxX: 520, minZ: 492, maxZ: 507 }, // Both Flag D tank pads + drive-out corridor to highway
  );
  return (x, z, margin = 1) => {
    if (!inSiteBox(x, z)) return true;
    if (roadClearance(x + 0.5, z + 0.5) < margin) return true;
    for (const r of rects) {
      if (x >= r.minX - margin && x <= r.maxX + margin && z >= r.minZ - margin && z <= r.maxZ + margin) return true;
    }
    return false;
  };
}

/** Fill only voxel cells that overlap a circular revolve band [rOuter - thickness, rOuter]. */
function fillRevolveBand(kit, cx, cz, y0, y1, rOuter, thickness, mat) {
  const rInner = Math.max(0, rOuter - thickness);
  const xMin = Math.floor(cx - rOuter - 0.5), xMax = Math.ceil(cx + rOuter + 0.5);
  const zMin = Math.floor(cz - rOuter - 0.5), zMax = Math.ceil(cz + rOuter + 0.5);
  for (let z = zMin; z <= zMax; z++) {
    for (let x = xMin; x <= xMax; x++) {
      let hit = false;
      for (let iz = 0; iz < 4 && !hit; iz++) {
        for (let ix = 0; ix < 4 && !hit; ix++) {
          const px = x + (ix + 0.5) / 4, pz = z + (iz + 0.5) / 4;
          const d = Math.hypot(px - cx, pz - cz);
          if (d <= rOuter + 1e-6 && d >= rInner - 1e-6) hit = true;
        }
      }
      if (hit) kit.box(x, y0, z, x, y1, z, mat);
    }
  }
}

/** Fill only voxel cells overlapping a solid revolve dome profile (matching `lattice-parts.js`). */
function fillRevolveDome(kit, cx, cz, y0, profile, mat) {
  const maxR = Math.max(...profile.map((p) => p[0]));
  const maxH = profile[profile.length - 1][1];
  const radiusAt = (ry) => {
    for (let i = 0; i + 1 < profile.length; i++) {
      const [r0, h0] = profile[i], [r1, h1] = profile[i + 1];
      if (ry >= h0 && ry <= h1) return h1 === h0 ? Math.max(r0, r1) : r0 + ((r1 - r0) * (ry - h0)) / (h1 - h0);
    }
    return -1;
  };
  for (let y = y0; y < y0 + maxH; y++) {
    for (let z = Math.floor(cz - maxR - 0.5); z <= Math.ceil(cz + maxR + 0.5); z++) {
      for (let x = Math.floor(cx - maxR - 0.5); x <= Math.ceil(cx + maxR + 0.5); x++) {
        let hit = false;
        for (let iy = 0; iy < 4 && !hit; iy++) {
          const r = radiusAt(y - y0 + (iy + 0.5) / 4);
          if (r <= 0) continue;
          for (let iz = 0; iz < 4 && !hit; iz++) {
            for (let ix = 0; ix < 4 && !hit; ix++) {
              const d = Math.hypot(x + (ix + 0.5) / 4 - cx, z + (iz + 0.5) / 4 - cz);
              if (d <= r + 1e-6) hit = true;
            }
          }
        }
        if (hit) kit.set(x, y, z, mat);
      }
    }
  }
}

// ------------------------------------------------ 1. Twin bridges & bridgehead portals

function buildCausewayBridges(kit) {
  const { kind } = kit.terrain;
  for (const br of CITADEL_LAYOUT.bridges) {
    const { deckX0, deckX1, z0, z1, trussZ0, trussZ1, deckY, piers, trussX0, trussX1, trussY0, trussY1, bayEvery, portalXs } = br;

    // 1a. Grounded Nordic granite & concrete piers (leaving a 19 m clear boat channel in the center!)
    for (const [px0, px1] of piers) {
      for (let z = trussZ0; z <= trussZ1; z++) {
        for (let x = px0; x <= px1; x++) {
          const bed = Math.min(kit.bed(x, z), kit.top(x, z));
          for (let y = Math.max(1, bed); y <= deckY - 1; y++) {
            let m = CONCRETE;
            if (y <= 23) m = COBBLE_WALL;
            else if (y <= 28) m = DUST_SANDSTONE;
            kit.set(x, y, z, m);
          }
        }
      }
      // Pointed granite cutwater noses projecting 1 m N/S into the fjord current
      const midX = (px0 + px1) >> 1;
      for (const cz of [trussZ0 - 1, trussZ1 + 1]) {
        const bed = Math.min(kit.bed(midX, cz), kit.top(midX, cz));
        for (let y = Math.max(1, bed); y <= 27; y++) {
          kit.set(midX, y, cz, y <= 23 ? COBBLE_WALL : DUST_SANDSTONE);
        }
      }
    }

    // 1b. Heavy METAL structural bridge deck underside (y = 30, span 10 -> supports 19 m channel!)
    //     plus ASPHALT road deck (y = 31) with PALE curbs and CONCRETE outer parapet fenders.
    for (let x = deckX0; x <= deckX1; x++) {
      for (let z = trussZ0; z <= trussZ1; z++) {
        kit.set(x, deckY - 1, z, METAL);
        if (z >= z0 && z <= z1) {
          const edge = z === z0 || z === z1;
          kit.set(x, deckY, z, edge ? PALE : ASPHALT);
          kit.box(x, deckY + 1, z, x, deckY + 6, z, AIR);
        } else {
          kit.set(x, deckY, z, CONCRETE);
          kit.set(x, deckY + 1, z, CONCRETE);
        }
      }
    }

    const crossing = FJORD_CROSSINGS.find((c) => c.id === br.id);
    if (crossing) {
      for (let z = z0; z <= z1; z++) {
        for (let x = deckX0; x <= deckX1; x++) {
          if (kind[z * kit.SX + x] === KIND.BRIDGE) {
            kit.set(x, deckY - 1, z, METAL);
            kit.set(x, deckY, z, (z === z0 || z === z1) ? PALE : ASPHALT);
          }
        }
      }
    }

    // 1c. Twin armored overhead steel Warren trusses along trussZ0 & trussZ1 (y = 32..38)
    for (const tz of [trussZ0, trussZ1]) {
      kit.box(trussX0, trussY0, tz, trussX1, trussY0, tz, METAL);
      kit.box(trussX0, trussY1, tz, trussX1, trussY1, tz, METAL);
      let bay = 0;
      for (let x = trussX0; x <= trussX1; x += bayEvery, bay++) {
        kit.box(x, trussY0, tz, x, trussY1, tz, METAL);
        const nx = Math.min(trussX1, x + bayEvery);
        if (nx > x) {
          if (bay % 2 === 0) kit.orthoLine(x, trussY0, tz, nx, trussY1, tz, RUST);
          else kit.orthoLine(x, trussY1, tz, nx, trussY0, tz, RUST);
        }
      }
    }

    // Overhead portal cross-ties at y = 38 (7 m above deckY -> 6 m clear air y = 32..37!)
    for (const px of portalXs) {
      kit.box(px, trussY1, trussZ0, px, trussY1, trussZ1, METAL);
    }
    for (const px of [portalXs[1], portalXs[portalXs.length - 2]]) {
      kit.set(px, trussY1, 511, MC_GLOWSTONE);
      kit.set(px, trussY1, 512, MC_GLOWSTONE);
      kit.feature('citadel-lamp', { x: px, y: trussY1, z: 511, mount: 'ceiling' });
      kit.feature('citadel-lamp', { x: px, y: trussY1, z: 512, mount: 'ceiling' });
    }

    for (const tz of [trussZ0, trussZ1]) {
      for (let x = deckX0; x < trussX0; x++) kit.set(x, deckY + 1, tz, (x % 3 === 0) ? METAL : CONCRETE);
      for (let x = trussX1 + 1; x <= deckX1; x++) kit.set(x, deckY + 1, tz, (x % 3 === 0) ? METAL : CONCRETE);
    }

    kit.feature('bridge', { id: br.id, x: (deckX0 + deckX1) / 2, z: 512, deckY });
  }
}

/** Modernist Nordic concrete-and-glass Bridgehead Security Portals + overhead pedestrian skywalks (y=39). */
function buildBridgeheadGateways(kit) {
  for (const g of CITADEL_LAYOUT.gateways) {
    const { id, x0, z0, x1, z1, floorY, topY, door } = g;
    kit.foundation(x0, z0, x1, z1, floorY, CONCRETE, COBBLE_WALL, 12);
    kit.walls(x0, z0, x1, z1, floorY + 1, topY, PALE);
    for (const [cx, cz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) {
      kit.box(cx, floorY + 1, cz, cx, topY + 1, cz, CONCRETE);
    }
    // Roof / skywalk landing deck at y = topY (39) with crisp parapet rim at y = 40
    kit.box(x0 + 1, topY, z0 + 1, x1 - 1, topY, z1 - 1, CONCRETE);
    kit.walls(x0, z0, x1, z1, topY + 1, topY + 1, CONCRETE);
    // Open skywalk passage facing the avenue
    const roadZ = z0 < 512 ? z1 : z0;
    kit.box(x0 + 2, topY + 1, roadZ, x1 - 2, topY + 1, roadZ, AIR);

    // Ground-floor doorway facing the island plaza (2 wide x 3 tall)
    const doorX = door === '+x' ? x1 : x0;
    const mz = (z0 + z1) >> 1;
    kit.box(doorX, floorY + 1, mz - 1, doorX, floorY + 3, mz, AIR);
    // Framed observation GLASS windows facing bridge & fjord
    const bridgeX = door === '+x' ? x0 : x1;
    const bridgeFace = door === '+x' ? '-x' : '+x';
    const waterZ = z0 < 512 ? z0 : z1;
    const waterFace = z0 < 512 ? '-z' : '+z';
    const windows = [];
    kit.box(bridgeX, floorY + 2, mz - 1, bridgeX, floorY + 4, mz, GLASS);
    windows.push({ face: bridgeFace, line: bridgeX, u0: mz - 1, u1: mz, y0: floorY + 2, y1: floorY + 4, frame: CONCRETE });
    kit.box(x0 + 2, floorY + 2, waterZ, x1 - 2, floorY + 4, waterZ, GLASS);
    windows.push({ face: waterFace, line: waterZ, u0: x0 + 2, u1: x1 - 2, y0: floorY + 2, y1: floorY + 4, frame: CONCRETE });

    // Interior stairs rising floorY (32) -> topY (39) in two compact runs? 1 run of 4 + small landing -> actually 6 steps (33..38) on inner side:
    // Use compact straight stair on north/south inner side (4 steps x=x0+1..x0+4 -> wait 39-32=7! So add mid-landing at y=36 or make topY=38 -> 5 steps!)
    // Let's keep 4 steps on wall z (33..36) + 2 steps along x (37..38) -> clean walkable L-stair!
    const stZ = z0 < 512 ? z0 + 1 : z1 - 1;
    const innerZ = z0 < 512 ? z0 + 2 : z1 - 2;
    const stX = door === '+x' ? x0 + 1 : x1 - 1;
    const dirX = door === '+x' ? 1 : -1;
    kit.box(x0 + 1, topY, z0 + 1, x1 - 1, topY, z1 - 1, CONCRETE);
    // Cut stairwell hatch over the upper flight
    kit.box(stX, topY, stZ, stX + dirX * 3, topY, stZ, AIR);
    kit.box(stX + dirX * 3, topY, innerZ, stX + dirX * 3, topY, innerZ, AIR);
    // 4 steps along stZ (y = 33..36), 1 turning landing at (stX + dirX*3, 36, stZ) -> wait: make 4 steps 33..36 along stZ, then 2 steps 37..38 along innerZ!
    for (let s = 0; s < 4; s++) {
      const sx = stX + dirX * s;
      kit.box(sx, floorY + 1, stZ, sx, floorY + 1 + s, stZ, PLANK);
    }
    const turnX = stX + dirX * 3;
    const step5Z = z0 < 512 ? z0 + 2 : z1 - 2;
    const step6Z = z0 < 512 ? z0 + 3 : z1 - 3;
    kit.box(turnX, floorY + 1, step5Z, turnX, floorY + 5, step5Z, PLANK);
    kit.box(turnX, floorY + 1, step6Z, turnX, floorY + 6, step6Z, PLANK);
    kit.set(turnX, topY, step5Z, AIR);
    kit.set(turnX, topY, step6Z, AIR);

    const mx = (x0 + x1) >> 1;
    kit.set(mx, topY, mz, MC_GLOWSTONE);
    const lamps = [{ x: mx, y: topY, z: mz, mount: 'ceiling' }];
    const stairs = [
      {
        x0: Math.min(stX, turnX), y0: floorY + 1, z0: stZ,
        x1: Math.max(stX, turnX), y1: floorY + 4, z1: stZ,
        rise: dirX > 0 ? '+x' : '-x', material: PLANK,
      },
      {
        x0: turnX, y0: floorY + 5, z0: Math.min(step5Z, step6Z),
        x1: turnX, y1: floorY + 6, z1: Math.max(step5Z, step6Z),
        rise: z0 < 512 ? '+z' : '-z', material: PLANK,
      },
    ];
    kit.feature('building', {
      id, flag: 'D', minX: x0, minZ: z0, maxX: x1, maxZ: z1,
      floorY, eave: topY, ridge: topY + 1, floors: 1, storeyH: 7, axis: 'x',
      wall: PALE, roofMat: CONCRETE, quoin: CONCRETE, trimMat: CONCRETE, roofStyle: 'flat',
      enterable: true, hard: true,
      doors: [{ face: door, line: doorX, u0: mz - 1, u1: mz, y0: floorY + 1, y1: floorY + 3 }],
      stairs, windows, lamps,
    });
    kit.feature('hard-building', { flag: 'D', id, minX: x0, minZ: z0, maxX: x1, maxZ: z1 });
  }

  // Overhead concrete-and-glass pedestrian skywalks spanning z = 506..517 at y = 39 (7 m headroom over y=31 bridge!)
  for (const w of CITADEL_LAYOUT.gatewayWalks) {
    const { x0, x1, z0, z1, floorY, parapetTop } = w;
    // CONCRETE deck spans 12 m (max 6 m from gateways at z=505 & z=518 <= CONCRETE span 10 -> 0 pins, AND blastable!)
    kit.box(x0, floorY, z0, x1, floorY, z1, CONCRETE);
    for (let z = z0; z <= z1; z++) {
      kit.set(x0, parapetTop, z, ((z - z0) % 3 === 0) ? PALE : GLASS);
      kit.set(x1, parapetTop, z, ((z - z0) % 3 === 0) ? PALE : GLASS);
    }
    const mx = (x0 + x1) >> 1;
    kit.set(mx, floorY, 511, MC_GLOWSTONE);
    kit.set(mx, floorY, 512, MC_GLOWSTONE);
    kit.feature('citadel-lamp', { x: mx, y: floorY, z: 511, mount: 'ceiling' });
    kit.feature('citadel-lamp', { x: mx, y: floorY, z: 512, mount: 'ceiling' });
  }
}

// ------------------------------------------------ 2. Downtown High-Rise Skyscraper Engine

/**
 * Helper returning [x, z] along a building perimeter face.
 */
function faceCoord(face, line, u) {
  return (face === '-z' || face === '+z') ? [u, line] : [line, u];
}

/**
 * Build one complete, structurally independent, blast-collapsible multi-story
 * Nordic-Modern High-Rise Tower with:
 *   - Grounded plinth foundation (`y <= floorY`) so ZERO natural ground touches `y >= floorY + 1`.
 *   - Open double-height glass-and-column ground lobby (`NO METAL`, tuned masonry/concrete pier count
 *     for clean 50-65% blast topple/overload collapses!).
 *   - Walkable multi-story `CONCRETE` floor slabs, continuous switchback `PLANK` stairwell all the
 *     way to the rooftop deck + penthouse crown, destructible interior office partitions & furnishings,
 *     cantilevered firing balconies, and 100% `checkWindow`-safe framed `GLASS` curtain walls!
 */
function buildHighRiseTower(kit, spec) {
  const {
    id, x0, z0, x1, z1, floorY, floors, upperBox, crownY, palette,
    lobbyPiersX, lobbyPiersZ, signSkip, hasRadarDeck, doors: doorSpecs,
    skyPortals, balconies, spire,
  } = spec;
  const roofY = floors[floors.length - 1];
  const lobbyTopY = floors[1]; // y = floorY + 6

  const windows = [];
  const doors = [];
  const stairs = [];
  const lamps = [];

  // Helper returning active footprint [ax0, az0, ax1, az1] for floor index `fi`
  const boxForFloor = (fi) => (upperBox && fi >= upperBox.fromFloor
    ? { x0: upperBox.x0, z0: upperBox.z0, x1: upperBox.x1, z1: upperBox.z1 }
    : { x0, z0, x1, z1 });

  // 1. Grounded foundation plinth (solid COBBLE_WALL / CONCRETE from bed/ground up to floorY)
  kit.foundation(x0, z0, x1, z1, floorY, CONCRETE, COBBLE_WALL, crownY - floorY + 6);
  // Subtle lobby paving border on y = floorY
  kit.box(x0 + 1, floorY, z0 + 1, x1 - 1, floorY, z1 - 1, CONCRETE);

  // Build exact pier column lookup sets for the ground-floor colonnade
  const pierXSet = new Set(lobbyPiersX);
  const pierZSet = new Set(lobbyPiersZ);
  const isCorner = (x, z, b) => (x === b.x0 || x === b.x1) && (z === b.z0 || z === b.z1);
  const isLobbyPier = (x, z) => {
    const onX = x === x0 || x === x1;
    const onZ = z === z0 || z === z1;
    if (onX && onZ) return true;
    if (onZ && pierXSet.has(x)) return true;
    if (onX && pierZSet.has(z)) return true;
    return false;
  };

  // Pick a clean interior switchback stairwell shaft inside the upper tower footprint
  // (guaranteed clear of all perimeter doors, skybridge portals, and the South Radar Deck!)
  const shaftBox = upperBox ?? { x0, z0, x1, z1 };
  // Stairwell runs along X (4-5 steps + 2 m landings at both ends -> needs 9 m width inside shaftBox!)
  // Shaft occupies z = stZ0..stZ0+3 (2 m even flight + 2 m odd flight), x = stX0..stX0+4 (5 steps max)
  const stX0 = shaftBox.x0 + 3;
  const stZ0 = shaftBox.z0 + 2;
  const stZEven0 = stZ0, stZEven1 = stZ0 + 1;
  const stZOdd0 = stZ0 + 2, stZOdd1 = stZ0 + 3;

  // Determine the few slim interior structural columns aligned cleanly from ground to roof
  // (only 2-3 1x1 columns, flanking the stairwell/spine so floor slabs never exceed CONCRETE span 10,
  //  while keeping ground-floor bearing capacity tightly calibrated for 50-65% column collapses!)
  const midX = (shaftBox.x0 + shaftBox.x1) >> 1;
  const midZ = (shaftBox.z0 + shaftBox.z1) >> 1;
  const innerCols = [];
  if (hasRadarDeck) {
    // Support upper tower back wall (z = 530) and South Radar Terrace cleanly
    innerCols.push([508, 530], [516, 530], [512, 534]);
  } else {
    // 2 slim interior columns aligned outside the stairwell path
    innerCols.push([shaftBox.x0 + 2, shaftBox.z1 - 2], [shaftBox.x1 - 2, shaftBox.z1 - 2]);
  }

  // Helper: check if a perimeter cell (face, u) is inside a ground-floor doorway
  const inDoor = (face, u) => doorSpecs.some((d) => d.face === face && u >= d.u0 && u <= d.u1);

  // 2. Build Ground-Floor Open Glass Lobby (fi = 0: y = floorY + 1 .. lobbyTopY - 1)
  //    ONLY structural piers (blastable masonry/concrete, NO METAL!) + floor-to-ceiling GLASS (`LOAD = 2`)
  //    + wide open doorways + top spandrel transfer ring beam at y = lobbyTopY - 1 (CONCRETE)!
  {
    const y0 = floorY + 1, yTop = lobbyTopY - 1;
    // Continuous CONCRETE perimeter transfer ring beam right under Floor 2 slab (y = lobbyTopY - 1)
    kit.walls(x0, z0, x1, z1, yTop, yTop, palette.spandrel);
    // Floor 2 slab (y = lobbyTopY)
    kit.box(x0, lobbyTopY, z0, x1, lobbyTopY, z1, CONCRETE);

    // Perimeter piers & floor-to-ceiling lobby glass (y = y0 .. yTop - 1)
    const faces = [
      { face: '-z', line: z0, u0: x0, u1: x1 },
      { face: '+z', line: z1, u0: x0, u1: x1 },
      { face: '-x', line: x0, u0: z0 + 1, u1: z1 - 1 },
      { face: '+x', line: x1, u0: z0 + 1, u1: z1 - 1 },
    ];
    for (const f of faces) {
      let winRunStart = null;
      const flushWin = (endU) => {
        if (winRunStart !== null) {
          windows.push({
            face: f.face, line: f.line, u0: winRunStart, u1: endU,
            y0, y1: yTop - 1, frame: palette.mullion, sill: palette.sill,
          });
          winRunStart = null;
        }
      };
      for (let u = f.u0; u <= f.u1; u++) {
        const [px, pz] = faceCoord(f.face, f.line, u);
        if (isLobbyPier(px, pz)) {
          flushWin(u - 1);
          // Reinforced CONCRETE ground-floor structural piers (LOAD = 200, blastable res = 112, ZERO METAL!)
          // calibrated to ~1.35-1.55x tower mass so 50-60% ground-column blasts trigger massive collapses!
          kit.box(px, y0, pz, px, lobbyTopY, pz, CONCRETE);
        } else if (inDoor(f.face, u)) {
          flushWin(u - 1);
          kit.box(px, y0, pz, px, Math.min(y0 + 2, yTop - 1), pz, AIR);
          if (y0 + 3 <= yTop - 1) {
            kit.set(px, y0 + 3, pz, palette.spandrel);
          }
        } else {
          // Floor-to-ceiling shatterable GLASS curtain wall (rests directly on solid floorY -> 0 pins, LOAD = 2!)
          kit.box(px, y0, pz, px, yTop - 1, pz, GLASS);
          if (winRunStart === null) winRunStart = u;
        }
      }
      flushWin(f.u1);
    }

    // Record ground-floor doorway metadata for `doorReveal` shaping
    for (const d of doorSpecs) {
      const line = d.face === '-z' ? z0 : d.face === '+z' ? z1 : d.face === '-x' ? x0 : x1;
      doors.push({ face: d.face, line, u0: d.u0, u1: d.u1, y0, y1: y0 + 2 });
    }

    // Slim interior support columns (blastable CONCRETE, NO METAL!)
    for (const [cx, cz] of innerCols) {
      kit.box(cx, y0, cz, cx, lobbyTopY - 1, cz, CONCRETE);
    }

    // Lobby interior wooden reception desk (NO METAL on ground floor!) & ceiling panel lights
    if (x1 - x0 >= 12 && z1 - z0 >= 12) {
      const deskX = midX - 1, deskZ = Math.min(z1 - 3, stZOdd1 + 3);
      if (deskZ < z1 - 1 && !innerCols.some(([ix, iz]) => Math.abs(ix - deskX) <= 2 && Math.abs(iz - deskZ) <= 1)) {
        furnishTable(kit, deskX, floorY, deskZ, { w: 3, d: 1 });
      }
    }
    for (const [lx, lz] of [[x0 + 3, z0 + 3], [x1 - 3, z0 + 3], [x0 + 3, z1 - 3], [x1 - 3, z1 - 3]]) {
      if (kit.get(lx, lobbyTopY, lz) === CONCRETE) {
        kit.set(lx, lobbyTopY, lz, MC_GLOWSTONE);
        lamps.push({ x: lx, y: lobbyTopY, z: lz, mount: 'ceiling' });
      }
    }
  }

  // 3. Build All Upper Stories (fi = 1 .. floors.length - 2)
  for (let fi = 1; fi < floors.length - 1; fi++) {
    const fY = floors[fi];
    const nextY = floors[fi + 1];
    const b = boxForFloor(fi);
    const prevB = boxForFloor(fi - 1);
    const isStepBack = b.x0 !== prevB.x0 || b.x1 !== prevB.x1 || b.z0 !== prevB.z0 || b.z1 !== prevB.z1;

    // Ceiling / next floor CONCRETE slab at y = nextY
    kit.box(b.x0, nextY, b.z0, b.x1, nextY, b.z1, CONCRETE);

    // If this floor stepped back (e.g. Command Spire South Radar Deck at fi=3 y=54, or Exchange Sky Terrace at fi=7 y=72),
    // add a protective parapet rim around the exposed lower terrace!
    if (isStepBack) {
      kit.walls(prevB.x0, prevB.z0, prevB.x1, prevB.z1, fY + 1, fY + 1, CONCRETE);
      // Clear doorway from upper tower shaft out onto the open sky terrace!
      if (hasRadarDeck && fi === upperBox.fromFloor) {
        // South doorway out onto the y = 54 Command Radar Deck (x = 511..513, z = 530)
        kit.box(510, fY, 532, 514, fY, 536, METAL); // armored pad directly under radar mast at y = 54
      }
    }

    // Perimeter facade for this story: structural vertical pilasters + waist-high cover sill (fY + 1)
    // + panoramic framed GLASS windows (fY + 2 .. nextY - 2) + spandrel header (nextY - 1 & nextY)!
    const sillY = fY + 1;
    const winY0 = fY + 2;
    const winY1 = Math.max(winY0, nextY - 2);
    const headY = nextY - 1;

    const faces = [
      { face: '-z', line: b.z0, u0: b.x0, u1: b.x1 },
      { face: '+z', line: b.z1, u0: b.x0, u1: b.x1 },
      { face: '-x', line: b.x0, u0: b.z0 + 1, u1: b.z1 - 1 },
      { face: '+x', line: b.x1, u0: b.z0 + 1, u1: b.z1 - 1 },
    ];
    for (const f of faces) {
      let winStart = null;
      const flush = (endU) => {
        if (winStart !== null) {
          windows.push({
            face: f.face, line: f.line, u0: winStart, u1: endU,
            y0: winY0, y1: winY1, frame: palette.mullion, sill: palette.sill,
          });
          winStart = null;
        }
      };
      for (let u = f.u0; u <= f.u1; u++) {
        const [px, pz] = faceCoord(f.face, f.line, u);
        // Protect BASTION CITADEL sign backing (solid flush CONCRETE/PALE fascia on -z at y=42..44)
        const inSign = signSkip && f.face === signSkip.face && f.line === signSkip.line
          && u >= signSkip.u0 && u <= signSkip.u1 && fY <= signSkip.y1 && nextY >= signSkip.y0;
        const isSkyDoor = skyPortals.some((p) => p.face === f.face && p.floorIdx === fi && u >= p.u0 && u <= p.u1);
        const isBalconyDoor = balconies.some((bl) => bl.face === f.face && bl.floorIdx === fi
          && u >= ((bl.u0 + bl.u1) >> 1) && u <= ((bl.u0 + bl.u1) >> 1) + 1);
        const isTerraceDoor = isStepBack && hasRadarDeck && f.face === '+z' && u >= 511 && u <= 513;
        const isStepBackTerraceDoor = isStepBack && !hasRadarDeck && f.face === '+z' && u >= midX && u <= midX + 1;
        const cornerCell = isCorner(px, pz, b);
        // Structural vertical pilaster piers aligned every 4-5 blocks along each facade
        const onPier = cornerCell
          || ((f.face === '-z' || f.face === '+z') && (pierXSet.has(px) || (px - b.x0) % 4 === 0))
          || ((f.face === '-x' || f.face === '+x') && (pierZSet.has(pz) || (pz - b.z0) % 4 === 0));

        if (isSkyDoor || isBalconyDoor || isTerraceDoor || isStepBackTerraceDoor) {
          flush(u - 1);
          kit.box(px, fY + 1, pz, px, Math.min(fY + 3, headY), pz, AIR);
          kit.set(px, headY, pz, palette.spandrel);
          kit.set(px, nextY, pz, palette.spandrel);
        } else if (inSign) {
          flush(u - 1);
          kit.box(px, fY + 1, pz, px, nextY, pz, palette.spandrel);
        } else if (onPier) {
          flush(u - 1);
          const m = cornerCell ? palette.corner : palette.upperWall;
          kit.box(px, fY + 1, pz, px, nextY, pz, m);
        } else {
          // Solid waist-high sill (cover for snipers/defenders!) + tall panoramic GLASS + solid spandrel header
          kit.set(px, sillY, pz, (fi % 2 === 1 && !inSign) ? palette.accent : palette.upperWall);
          kit.box(px, winY0, pz, px, winY1, pz, GLASS);
          kit.set(px, headY, pz, palette.spandrel);
          kit.set(px, nextY, pz, palette.spandrel);
          if (winStart === null) winStart = u;
        }
      }
      flush(f.u1);
    }

    // Interior columns carried up cleanly inside the active footprint
    for (const [cx, cz] of innerCols) {
      if (cx > b.x0 && cx < b.x1 && cz > b.z0 && cz < b.z1) {
        kit.box(cx, fY + 1, cz, cx, nextY - 1, cz, palette.pier);
      }
    }

    // Destructible interior office/apartment partitions (WHITE_PLASTER / PLANK / GLASS) on alternating floors!
    // Always kept well clear of the stairwell (stX0-2 .. stX0+6, stZ0 .. stZ0+3) and doors.
    const partZ = b.z1 - 3;
    if (partZ > stZOdd1 + 2 && b.x1 - b.x0 >= 10) {
      for (let x = b.x0 + 2; x <= b.x1 - 2; x++) {
        if (x >= midX - 1 && x <= midX + 1) continue; // wide open central hallway doorway!
        if (kit.solid(x, fY + 1, partZ)) continue;
        kit.set(x, fY + 1, partZ, palette.partition);
        kit.set(x, fY + 2, partZ, (x % 3 === 0) ? GLASS : palette.partition);
        kit.set(x, fY + 3, partZ, palette.partition);
      }
      // Office desks / tactical crates inside upper rooms
      if (fi % 2 === 1 && b.x0 + 3 < midX - 2) {
        furnishTable(kit, b.x0 + 2, fY, b.z1 - 2, { w: 2, d: 1 });
        furnishCrateShelf(kit, b.x1 - 3, fY, b.z1 - 2, { alongX: true, length: 2 });
      }
    }

    // Exterior cantilevered firing balconies (1 m deep CONCRETE slab + PALE/GLASS guard rail -> span 1 <= 10!)
    for (const bl of balconies) {
      if (bl.floorIdx !== fi) continue;
      const bLine = bl.face === '-z' ? b.z0 - 1 : bl.face === '+z' ? b.z1 + 1 : bl.face === '-x' ? b.x0 - 1 : b.x1 + 1;
      for (let u = bl.u0; u <= bl.u1; u++) {
        const [bx, bz] = faceCoord(bl.face, bLine, u);
        kit.set(bx, fY, bz, CONCRETE);
        const isEnd = u === bl.u0 || u === bl.u1;
        kit.set(bx, fY + 1, bz, (isEnd || (u - bl.u0) % 3 === 0) ? PALE : GLASS);
      }
    }

    // Recessed ceiling lights on every story
    const lxA = b.x0 + 2, lxB = b.x1 - 2, lzB = b.z1 - 2;
    for (const [lx, lz] of [[lxA, lzB], [lxB, lzB]]) {
      if (kit.get(lx, nextY, lz) === CONCRETE) {
        kit.set(lx, nextY, lz, MC_GLOWSTONE);
        lamps.push({ x: lx, y: nextY, z: lz, mount: 'ceiling' });
      }
    }
  }

  // 4. Continuous Switchback Interior Stairwell climbing EVERY floor from floorY all the way to roofY!
  for (let fi = 0; fi < floors.length - 1; fi++) {
    const fY = floors[fi];
    const nextY = floors[fi + 1];
    const dh = nextY - fY; // 5 or 6
    const numSteps = dh - 1; // 4 or 5 steps
    const even = (fi % 2) === 0;
    const fz0 = even ? stZEven0 : stZOdd0;
    const fz1 = even ? stZEven1 : stZOdd1;
    // Ensure stairwell clears headroom slot in nextY slab cleanly
    kit.box(stX0, nextY, fz0, stX0 + numSteps - 1, nextY, fz1, AIR);
    // Keep top & bottom landings solid and unobstructed
    kit.box(stX0 - 1, fY + 1, stZ0, stX0 - 1, nextY - 1, stZOdd1, AIR);
    kit.box(stX0 + numSteps, fY + 1, stZ0, stX0 + numSteps, nextY - 1, stZOdd1, AIR);
    // Build solid walkable steps rising +x (even) or -x (odd)
    for (let s = 0; s < numSteps; s++) {
      const sx = even ? stX0 + s : stX0 + (numSteps - 1 - s);
      kit.box(sx, fY + 1, fz0, sx, fY + 1 + s, fz1, palette.stair);
      // Clear headroom directly above each step up through nextY
      kit.box(sx, fY + 2 + s, fz0, sx, nextY, fz1, AIR);
    }
    stairs.push({
      x0: stX0, y0: fY + 1, z0: fz0,
      x1: stX0 + numSteps - 1, y1: fY + numSteps, z1: fz1,
      rise: even ? '+x' : '-x', material: palette.stair,
    });
  }

  // 5. Rooftop Observation Deck, Parapet Crown, Glazed Stairwell Penthouse Bulkhead, HVAC & Communications Spire
  const rb = boxForFloor(floors.length - 2);
  // Armored concrete rooftop parapet rim (y = roofY + 1) with corner accent pilasters (y = roofY + 2)
  kit.walls(rb.x0, rb.z0, rb.x1, rb.z1, roofY + 1, roofY + 1, CONCRETE);
  for (const [cx, cz] of [[rb.x0, rb.z0], [rb.x1, rb.z0], [rb.x0, rb.z1], [rb.x1, rb.z1]]) {
    kit.set(cx, roofY + 2, cz, palette.corner);
  }
  // Stairwell rooftop penthouse bulkhead enclosing the top stair hatch cleanly (with doorway onto roof deck!)
  const phX0 = stX0 - 1, phX1 = stX0 + 5, phZ0 = stZ0 - 1, phZ1 = stZOdd1 + 1;
  if (phX1 < rb.x1 && phZ1 <= rb.z1) {
    kit.walls(phX0, phZ0, phX1, phZ1, roofY + 1, roofY + 3, CONCRETE);
    kit.box(phX0, roofY + 4, phZ0, phX1, roofY + 4, phZ1, CONCRETE);
    // Rooftop doorway exiting south (or east if tight) onto the open observation deck
    const exitZ = phZ1 < rb.z1 ? phZ1 : phZ0;
    const exitMidX = (phX0 + phX1) >> 1;
    kit.box(exitMidX, roofY + 1, exitZ, exitMidX + 1, roofY + 3, exitZ, AIR);
    // Clear interior of bulkhead above stair opening
    kit.box(phX0 + 1, roofY + 1, phZ0 + 1, phX1 - 1, roofY + 3, phZ1 - 1, AIR);
    // Rooftop beacon skylight inset
    kit.set(exitMidX, roofY + 4, (phZ0 + phZ1) >> 1, MC_GLOWSTONE);
  }
  // Rooftop HVAC mechanical unit on opposite corner of roof deck (CORRUGATED_STEEL + RUST vents)
  const hvX1 = rb.x1 - 2, hvX0 = Math.max(phX1 + 2, hvX1 - 3);
  const hvZ1 = rb.z1 - 2, hvZ0 = Math.max(rb.z0 + 2, hvZ1 - 2);
  if (hvX0 <= hvX1 && hvZ0 <= hvZ1 && hvX0 > phX1) {
    kit.box(hvX0, roofY + 1, hvZ0, hvX1, roofY + 2, hvZ1, CORRUGATED_STEEL);
    kit.set(hvX0, roofY + 3, hvZ0, RUST);
  }
  // Optional Architectural Rooftop Spire / Aviation Beacon Mast (blastable RUST/CORRUGATED_STEEL/ACCENT + MC_GLOWSTONE!)
  if (spire) {
    const { cx, cz, y0, y1 } = spire;
    // Ensure solid pedestal on roof deck / bulkhead
    const base = kit.solid(cx, roofY + 4, cz) ? roofY + 4 : roofY;
    kit.box(cx - 1, base + 1, cz - 1, cx + 1, base + 1, cz + 1, CONCRETE);
    kit.box(cx, base + 2, cz, cx, y1 - 1, cz, RUST);
    kit.set(cx, y1 - 2, cz, ACCENT);
    kit.set(cx, y1, cz, MC_GLOWSTONE);
    kit.feature('citadel-lamp', { x: cx, y: y1, z: cz, mount: 'post' });
  }

  // 6. If Command Spire, install the exact Steel Naval Radar Mast on the y = 54 South Radar Deck!
  if (hasRadarDeck) {
    // Low sandbag firing cover on South Radar Deck flanks (clear of radar box 510..514, 532..536!)
    kit.box(504, 55, 538, 508, 55, 538, BARRICADE);
    kit.box(516, 55, 538, 520, 55, 538, BARRICADE);
    // Rooftop skylight strip over the radar deck foyer (outside radar box!)
    for (let x = 505; x <= 519; x++) {
      if (x >= 509 && x <= 515) continue;
      kit.set(x, 54, 533, ROOFLIGHT);
      kit.set(x, 54, 534, ROOFLIGHT);
    }
    buildNavalRadarMast(kit);
    kit.feature('landmark', {
      id: 'bastion-radar-dome', kind: 'radar',
      x: CITADEL_RADAR_SPEC.x, y: CITADEL_RADAR_SPEC.topY, z: CITADEL_RADAR_SPEC.z,
    });
  }

  const rec = kit.feature('building', {
    id, flag: 'D', minX: x0, minZ: z0, maxX: x1, maxZ: z1,
    floorY, eave: roofY, ridge: spire ? spire.y1 : crownY,
    floors: floors.length - 1, storeyH: 5, axis: 'x',
    wall: palette.upperWall, roofMat: CONCRETE, quoin: palette.corner, trimMat: palette.spandrel,
    roofStyle: 'flat', enterable: true, hard: true,
    doors, stairs, windows, lamps,
  });
  kit.feature('hard-building', { flag: 'D', id, minX: x0, minZ: z0, maxX: x1, maxZ: z1 });
  return rec;
}

/** Exact Steel Naval Radar Mast on Command Spire South Deck (`CITADEL_RADAR_SPEC`, y = 55..67). */
function buildNavalRadarMast(kit) {
  const { box: rb, baseY, topY } = CITADEL_RADAR_SPEC;
  const cx = 512, cz = 534;
  for (const [dx, dz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) {
    kit.box(cx + dx, baseY, cz + dz, cx + dx, baseY + 1, cz + dz, CONCRETE);
    kit.box(cx + dx, baseY + 2, cz + dz, cx + dx, baseY + 5, cz + dz, METAL);
  }
  kit.walls(cx - 2, cz - 2, cx + 2, cz + 2, 58, 58, RUST);
  kit.walls(cx - 2, cz - 2, cx + 2, cz + 2, 61, 61, METAL);
  kit.walls(cx - 1, cz - 1, cx + 1, cz + 1, 61, 61, METAL);
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    kit.box(cx + dx, 62, cz + dz, cx + dx, topY, cz + dz, METAL);
  }
  kit.walls(cx - 1, cz - 1, cx + 1, cz + 1, 64, 64, RUST);
  for (const [dx, dz] of [[0, -2], [0, 2], [-2, 0], [2, 0]]) {
    kit.box(cx + dx, 58, cz + dz, cx + dx, 61, cz + dz, RUST);
  }
  for (const [dx, dz] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
    kit.box(cx + dx, 61, cz + dz, cx + dx, 67, cz + dz, RUST);
  }
  kit.box(cx - 1, topY, cz - 1, cx + 1, topY, cz + 1, METAL);
  kit.set(cx, topY, cz, METAL);
  kit.box(rb.x0, topY + 1, rb.z0, rb.x1, topY + 4, rb.z1, AIR);
}

// ------------------------------------------------ 3. Elevated Glass-and-Concrete Skybridges

/**
 * Build all 3 elevated glass-and-concrete skybridges spanning over Flag D Avenue & Plaza.
 * Each skybridge splits cleanly at mid-span with a 1-block vertical step (`low.y` -> `high.y = low.y + 1`)
 * and zero 6-face overlap:
 *   - Low half ends with 1 m open floor landing at `low.y` (walls/roof end 1 m earlier at `low.wallEnd`).
 *   - High half begins at `high.stepAt` with floor at `high.y` (shaped as a 0.5 m walkable step in shapes/citadel.js!).
 *   - Each cantilever is <= 9 m of CONCRETE (span 10 -> 0 structural pins!), AND ZERO 6-face adjacency
 *     exists between opposing towers so each skyscraper collapses independently!
 */
function buildSkybridges(kit) {
  const skyWindows = [];
  const skyLamps = [];

  for (const sb of CITADEL_LAYOUT.skybridges) {
    const { axis, u0, u1, low, high } = sb;
    const alongZ = axis === 'z';
    const setAt = (t, y, u, m) => (alongZ ? kit.set(u, y, t, m) : kit.set(t, y, u, m));
    const faceA = alongZ ? '-x' : '-z';
    const faceB = alongZ ? '+x' : '+z';

    // Build one cantilevered half of the skybridge
    const buildHalf = (t0, t1, y, wallT0, wallT1, isHigh, stepAt) => {
      for (let t = t0; t <= t1; t++) {
        // CONCRETE structural deck slab (span 10 -> 0 pins up to 9 m cantilever!)
        for (let u = u0; u <= u1; u++) setAt(t, y, u, CONCRETE);
        // Clear walking headroom inside skybridge
        for (let u = u0 + 1; u <= u1 - 1; u++) {
          for (let dy = 1; dy <= 3; dy++) setAt(t, y + dy, u, AIR);
        }
        // Enclosed glass curtain walls & skylit concrete roof on the covered segment [wallT0..wallT1]
        if (t >= wallT0 && t <= wallT1) {
          const isRib = (t - wallT0) % 3 === 0 || t === wallT0 || t === wallT1;
          for (const sideU of [u0, u1]) {
            if (isRib) {
              setAt(t, y + 1, sideU, PALE);
              setAt(t, y + 2, sideU, PALE);
              setAt(t, y + 3, sideU, CONCRETE);
            } else {
              setAt(t, y + 1, sideU, GLASS);
              setAt(t, y + 2, sideU, GLASS);
              setAt(t, y + 3, sideU, CONCRETE);
            }
          }
          // Overhead CONCRETE edge beams + ROOFLIGHT skylight ceiling strip!
          setAt(t, y + 3, u0, CONCRETE);
          setAt(t, y + 3, u1, CONCRETE);
          for (let u = u0 + 1; u <= u1 - 1; u++) {
            setAt(t, y + 3, u, isRib ? CONCRETE : ROOFLIGHT);
          }
          if (isRib && t !== stepAt) {
            const lmU = u0 + 1;
            setAt(t, y + 3, lmU, MC_GLOWSTONE);
            const [lx, lz] = alongZ ? [lmU, t] : [t, lmU];
            skyLamps.push({ x: lx, y: y + 3, z: lz, mount: 'ceiling' });
          }
        }
      }
      // Record framed GLASS runs on both sides of the skybridge
      for (const [face, sideU] of [[faceA, u0], [faceB, u1]]) {
        for (let t = wallT0; t <= wallT1; t++) {
          const [gx, gz] = alongZ ? [sideU, t] : [t, sideU];
          if (kit.get(gx, y + 1, gz) === GLASS) {
            skyWindows.push({ face, line: sideU, u0: t, u1: t, y0: y + 1, y1: y + 2, frame: CONCRETE, sill: CONCRETE });
          }
        }
      }
      // On the step cell itself (`stepAt`), leave outer edges clear of upper walls if adjacent to low half's roof?
      // Because low half's walls/roof stopped at `low.wallEnd` (1 m back!), `stepAt` at `high.y..high.y+3` has
      // ZERO 6-face overlap with `low.end` (which only has floor at `low.y = high.y - 1`)!
      void isHigh;
    };

    buildHalf(low.start, low.end, low.y, low.wallStart, low.wallEnd, false, null);
    buildHalf(high.start, high.end, high.y, high.start, high.end, true, high.stepAt);
  }

  for (const w of skyWindows) kit.feature('citadel-sky-window', w);
  for (const l of skyLamps) kit.feature('citadel-lamp', l);
}

// ------------------------------------------------ 4. North Waterfront Retail Arcade

function buildNorthArcade(kit) {
  const a = CITADEL_LAYOUT.arcade;
  const { id, x0, z0, x1, z1, floorY, midY, roofY } = a;
  const windows = [];
  const doors = [];
  const stairs = [];
  const lamps = [];

  kit.foundation(x0, z0, x1, z1, floorY, CONCRETE, COBBLE_WALL, 14);
  kit.box(x0 + 1, floorY, z0 + 1, x1 - 1, floorY, z1 - 1, CONCRETE);

  // Ground-floor open waterfront retail colonnade (y = 35..38, slab at y = 39) — ZERO METAL!
  kit.walls(x0, z0, x1, z1, midY - 1, midY, CONCRETE);
  kit.box(x0, midY, z0, x1, midY, z1, CONCRETE);
  const pierXs = new Set([x0, x0 + 4, x0 + 8, x0 + 14, x0 + 18, x1]);
  const pierZs = new Set([z0, z0 + 4, z0 + 7, z1]);

  // South & North facades: open arcade entries + large storefront GLASS bays
  for (const [face, zLine, doorU0, doorU1] of [['+z', z1, 504, 508], ['-z', z0, 505, 507]]) {
    for (let x = x0; x <= x1; x++) {
      if (pierXs.has(x)) {
        kit.box(x, floorY + 1, zLine, x, midY, zLine, WHITE_PLASTER);
      } else if (x >= doorU0 && x <= doorU1) {
        kit.box(x, floorY + 1, zLine, x, floorY + 3, zLine, AIR);
      } else {
        kit.box(x, floorY + 1, zLine, x, floorY + 3, zLine, GLASS);
        windows.push({ face, line: zLine, u0: x, u1: x, y0: floorY + 1, y1: floorY + 3, frame: TIMBER, sill: CONCRETE });
      }
    }
    doors.push({ face, line: zLine, u0: doorU0, u1: doorU1, y0: floorY + 1, y1: floorY + 3 });
  }
  for (const [face, xLine] of [['-x', x0], ['+x', x1]]) {
    for (let z = z0 + 1; z < z1; z++) {
      if (pierZs.has(z)) {
        kit.box(xLine, floorY + 1, z, xLine, midY, z, WHITE_PLASTER);
      } else {
        kit.box(xLine, floorY + 1, z, xLine, floorY + 3, z, GLASS);
        windows.push({ face, line: xLine, u0: z, u1: z, y0: floorY + 1, y1: floorY + 3, frame: TIMBER, sill: CONCRETE });
      }
    }
  }
  // Striped Nordic awning trim strip along south plaza front at y = 38 (TEAL_SIDING / WHITE_PLASTER)
  for (let x = x0 + 1; x < x1; x++) {
    kit.set(x, midY - 1, z1, ((x - x0) % 2 === 0) ? TEAL_SIDING : WHITE_PLASTER);
  }

  // Second floor gallery & cafe overlook (y = 39..44) with ROOFLIGHT skylights & rooftop promenade deck (y = 44)!
  kit.walls(x0, z0, x1, z1, midY + 1, roofY, WHITE_PLASTER);
  kit.box(x0, roofY, z0, x1, roofY, z1, CONCRETE);
  kit.walls(x0, z0, x1, z1, roofY + 1, roofY + 1, CONCRETE);
  // Panoramic 2nd-floor GLASS ribbon windows overlooking Flag D Plaza & North Fjord
  for (const [face, zLine] of [['+z', z1], ['-z', z0]]) {
    for (let x = x0 + 2; x <= x1 - 2; x++) {
      if (pierXs.has(x)) continue;
      kit.box(x, midY + 2, zLine, x, midY + 3, zLine, GLASS);
      windows.push({ face, line: zLine, u0: x, u1: x, y0: midY + 2, y1: midY + 3, frame: CONCRETE, sill: CONCRETE });
    }
  }
  // Skylight roof strip along center
  for (let x = x0 + 4; x <= x1 - 4; x++) {
    if ((x - x0) % 4 === 0) continue;
    kit.set(x, roofY, z0 + 5, ROOFLIGHT);
    kit.set(x, roofY, z0 + 6, ROOFLIGHT);
  }
  // Interior 2-flight stairwell climbing 34 -> 39 -> 44 on east end (x = 511..514)
  kit.box(511, midY, z0 + 2, 514, midY, z0 + 3, AIR);
  for (let s = 0; s < 4; s++) kit.box(511 + s, floorY + 1, z0 + 2, 511 + s, floorY + 1 + s, z0 + 3, PLANK);
  stairs.push({ x0: 511, y0: floorY + 1, z0: z0 + 2, x1: 514, y1: floorY + 4, z1: z0 + 3, rise: '+x', material: PLANK });

  kit.box(511, roofY, z0 + 8, 514, roofY, z0 + 9, AIR);
  for (let s = 0; s < 4; s++) kit.box(514 - s, midY + 1, z0 + 8, 514 - s, midY + 1 + s, z0 + 9, PLANK);
  stairs.push({ x0: 511, y0: midY + 1, z0: z0 + 8, x1: 514, y1: midY + 4, z1: z0 + 9, rise: '-x', material: PLANK });

  // Interior tables & ceiling lights
  furnishTable(kit, x0 + 3, floorY, z0 + 5, { w: 3, d: 2 });
  furnishCrateShelf(kit, x0 + 2, floorY, z0 + 2, { alongX: true, length: 4 });
  for (const lx of [x0 + 4, x0 + 11, x1 - 4]) {
    kit.set(lx, midY, z0 + 5, MC_GLOWSTONE);
    lamps.push({ x: lx, y: midY, z: z0 + 5, mount: 'ceiling' });
  }

  kit.feature('building', {
    id, flag: 'D', minX: x0, minZ: z0, maxX: x1, maxZ: z1,
    floorY, eave: roofY, ridge: roofY + 1, floors: 2, storeyH: 5, axis: 'x',
    wall: WHITE_PLASTER, roofMat: CONCRETE, quoin: CONCRETE, trimMat: TEAL_SIDING, roofStyle: 'flat',
    enterable: true, hard: true,
    doors, stairs, windows, lamps,
  });
  kit.feature('hard-building', { flag: 'D', id, minX: x0, minZ: z0, maxX: x1, maxZ: z1 });
}

// ------------------------------------------------ 5. Striped Fjord Lighthouse (NE Headland)

function buildFjordLighthouse(kit) {
  const lh = CITADEL_LAYOUT.lighthouse;
  const { cx, cz, baseY, plinthTop, galleryY, lanternY0, lanternY1, domeY0, finialTop, bands, dome } = lh;
  const fx = Math.floor(cx), fz = Math.floor(cz);

  for (let z = fz - 5; z <= fz + 5; z++) {
    for (let x = fx - 5; x <= fx + 5; x++) {
      const d = Math.hypot(x + 0.5 - cx, z + 0.5 - cz);
      if (d > 4.35) continue;
      const g = Math.min(kit.bed(x, z), kit.top(x, z));
      kit.box(x, Math.max(1, g), z, x, baseY, z, COBBLE_WALL);
      if (d >= 2.7) {
        kit.box(x, baseY + 1, z, x, plinthTop, z, ((x - fx) === 0 || (z - fz) === 0) ? CONCRETE : DUST_SANDSTONE);
      } else {
        kit.box(x, baseY + 1, z, x, plinthTop, z, AIR);
      }
    }
  }
  kit.box(fx - 1, baseY + 1, fz + 2, fx, baseY + 3, fz + 5, AIR);

  for (let y = baseY + 1; y < galleryY; y++) {
    for (let z = fz - 3; z <= fz + 3; z++) {
      for (let x = fx - 3; x <= fx + 3; x++) {
        if (Math.hypot(x + 0.5 - cx, z + 0.5 - cz) < 2.65) kit.set(x, y, z, AIR);
      }
    }
  }
  for (const band of bands) {
    fillRevolveBand(kit, cx, cz, band.y0, band.y1 - 1, band.r, band.thickness, band.mat);
  }

  kit.box(fx, baseY + 1, fz, fx, galleryY, fz, METAL);
  const ring = [
    [0, 2], [-1, 2], [-2, 1], [-2, 0], [-2, -1], [-1, -2], [0, -2], [1, -2], [2, -1], [2, 0], [2, 1], [1, 2],
  ];
  const innerRing = [
    [0, 1], [-1, 1], [-1, 0], [-1, 0], [-1, -1], [0, -1], [0, -1], [1, -1], [1, 0], [1, 0], [1, 1], [0, 1],
  ];
  for (let step = 0; step < 24; step++) {
    const sy = baseY + 1 + step;
    if (sy >= galleryY) break;
    const k = step % ring.length;
    const [dx, dz] = ring[k];
    const [ix, iz] = innerRing[k];
    if (ix !== 0 && iz !== 0) kit.set(fx + ix, sy, fz, PLANK);
    kit.set(fx + ix, sy, fz + iz, PLANK);
    kit.set(fx + dx, sy, fz + dz, PLANK);
    if (step % 6 === 3) kit.set(fx, sy, fz, MC_GLOWSTONE);
  }

  kit.cylinder(cx, cz, 4.0, galleryY, galleryY, METAL, false);
  kit.set(fx + 1, galleryY, fz + 1, AIR);
  kit.set(fx, galleryY, fz + 2, AIR);
  kit.cylinder(cx, cz, 4.0, galleryY + 1, galleryY + 1, RUST, true);

  for (let z = fz - 2; z <= fz + 2; z++) {
    for (let x = fx - 2; x <= fx + 2; x++) {
      const onRim = Math.abs(x - fx) === 2 || Math.abs(z - fz) === 2;
      const isCornerCell = Math.abs(x - fx) === 2 && Math.abs(z - fz) === 2;
      if (isCornerCell) kit.box(x, lanternY0, z, x, lanternY1, z, METAL);
      else if (onRim) kit.box(x, lanternY0, z, x, lanternY1, z, GLASS);
    }
  }
  kit.box(fx, lanternY0, fz + 2, fx, lanternY0 + 1, fz + 2, AIR);
  kit.set(fx, lanternY1, fz + 2, METAL);
  kit.box(fx - 1, lanternY0, fz - 1, fx + 1, lanternY1, fz + 1, MC_GLOWSTONE);
  kit.set(fx, lanternY0, fz, METAL);

  kit.cylinder(cx, cz, 3.0, domeY0 - 1, domeY0 - 1, METAL, false);
  fillRevolveDome(kit, cx, cz, dome.y0, dome.profile, dome.mat);
  kit.box(fx, domeY0 + 3, fz, fx, finialTop - 1, fz, METAL);
  kit.set(fx, finialTop, fz, TRUCK_RED);

  kit.feature('landmark', { id: 'bastion-lighthouse', kind: 'lighthouse', x: cx, y: finialTop, z: cz });
}

// ------------------------------------------------ 6. South Boat Quay, Waterfront Tunnel & North Pier

function buildWaterfrontQuays(kit) {
  const { floorY, ceilY } = CITADEL_LAYOUT.tunnel;
  const tunnelLamps = [];
  const tunnelStairs = [];

  // Glowing Waterfront Metro Sea-Gate Tunnel from South Boat Quay (z=566) up to South Plaza Promenade (z=542..549)
  // Completely decoupled from Tower 1 (z=521..539) so Tower 1 collapses cleanly!
  kit.box(510, floorY, 549, 514, ceilY, 566, CONCRETE);
  kit.clear(511, floorY + 1, 549, 513, ceilY - 1, 566);
  for (let z = 552; z <= 562; z += 5) {
    kit.set(512, ceilY, z, MC_GLOWSTONE);
    tunnelLamps.push({ x: 512, y: ceilY, z, mount: 'ceiling' });
  }
  // Open plaza stair rising from tunnel floor (y=27, z=549) up to South Promenade (y=32, z=544)
  for (let s = 0; s < 5; s++) {
    const z = 548 - s;
    const stepTop = floorY + 1 + s; // 28..32
    kit.box(510, floorY, z, 510, Math.max(33, stepTop + 1), z, CONCRETE);
    kit.box(514, floorY, z, 514, Math.max(33, stepTop + 1), z, CONCRETE);
    kit.box(511, floorY, z, 513, stepTop, z, CONCRETE);
    kit.clear(511, stepTop + 1, z, 513, 36, z);
  }
  tunnelStairs.push({ x0: 511, y0: 28, z0: 545, x1: 513, y1: 31, z1: 548, rise: '-z', material: CONCRETE });

  // South Sea-Gate Exit stepping down onto Boat Quay (z = 565..566, y = 27 -> 25)
  kit.box(510, 25, 565, 514, 31, 566, CONCRETE);
  kit.box(511, 25, 565, 513, 26, 565, CONCRETE);
  kit.box(511, 25, 566, 513, 25, 566, CONCRETE);
  kit.clear(511, 27, 565, 513, 30, 565);
  kit.clear(511, 26, 566, 513, 30, 566);
  kit.box(509, 26, 566, 510, 31, 566, PALE);
  kit.box(514, 26, 566, 515, 31, 566, PALE);
  kit.box(509, 31, 566, 515, 32, 566, PALE);
  tunnelStairs.push({ x0: 511, y0: 26, z0: 565, x1: 513, y1: 27, z1: 565, rise: '-z', material: CONCRETE });

  // Armored South Boat Landing Quay + Twin Finger Piers
  const q = CITADEL_LAYOUT.quay;
  quayWall(kit, q.x0, q.z0, q.x1, q.z1, q.deckY, {
    waterEdge: '+z', wallMat: CONCRETE, wetMat: COBBLE_WALL, copingMat: PALE, deckMat: CONCRETE,
    fenderEvery: 4, bollardEvery: 8,
  });
  pier(kit, 502, 573, 505, 578, 24, { axis: 'z', deckMat: PLANK, pileMat: TIMBER, pileEvery: 3, bollards: true });
  pier(kit, 519, 573, 522, 578, 24, { axis: 'z', deckMat: PLANK, pileMat: TIMBER, pileEvery: 3, bollards: true });
  for (const lx of [503, 521]) {
    kit.box(lx, 26, 571, lx, 28, 571, METAL);
    kit.set(lx, 29, 571, MC_GLOWSTONE);
    tunnelLamps.push({ x: lx, y: 29, z: 571, mount: 'post' });
  }
  supplyCrates(kit, 506, 568, { w: 2, d: 2, h: 2, floorY: 25 });
  supplyCrates(kit, 517, 568, { w: 2, d: 2, h: 2, floorY: 25 });

  // Twin exterior stone flank staircases climbing South Quay (y=25, z=567) -> Waterfront Promenade (y=32, z=561)
  for (const [sx0, sx1] of [[501, 503], [521, 523]]) {
    for (let s = 0; s < 7; s++) {
      const z = 567 - s;
      const topY = 26 + s;
      const g = Math.min(kit.bed(sx0, z), kit.top(sx0, z));
      kit.box(sx0, Math.max(1, g), z, sx1, topY, z, COBBLE_WALL);
      kit.box(sx0, topY, z, sx1, topY, z, CONCRETE);
      kit.clear(sx0, topY + 1, z, sx1, topY + 4, z);
    }
    tunnelStairs.push({ x0: sx0, y0: 26, z0: 562, x1: sx1, y1: 31, z1: 567, rise: '-z', material: CONCRETE });
  }

  // North Amphibious Timber Pier (x = 503..507, z = 451..458, deckY = 24)
  pier(kit, 503, 451, 507, 458, 24, { axis: 'z', deckMat: PLANK, pileMat: TIMBER, pileEvery: 3, bollards: true });
  mooringBollard(kit, 503, 452, 24);
  mooringBollard(kit, 507, 452, 24);
  kit.box(503, 25, 458, 503, 27, 458, METAL);
  kit.set(503, 28, 458, MC_GLOWSTONE);
  tunnelLamps.push({ x: 503, y: 28, z: 458, mount: 'post' });

  for (const l of tunnelLamps) kit.feature('citadel-lamp', l);
  for (const st of tunnelStairs) kit.feature('citadel-stair', st);
}

// ------------------------------------------------ 7. Downtown Plaza, Promenade & Street Cover

function buildPlazaAndPromenade(kit, isKeepOut) {
  // 7a. Flag D Ceremonial Plaza lantern stanchions & pale urban plaza curb accents
  for (const { x, z } of CITADEL_LAYOUT.plazaLamps) {
    if (isKeepOut(x, z, 0)) continue;
    const g = kit.top(x, z);
    kit.box(x, g + 1, z, x, g + 3, z, METAL);
    kit.set(x, g + 4, z, MC_GLOWSTONE);
    kit.feature('citadel-lamp', { x, y: g + 4, z, mount: 'post' });
  }
  for (let x = 504; x <= 520; x++) {
    if (x >= 510 && x <= 514) continue;
    if (!isKeepOut(x, 518, 0)) kit.set(x, kit.top(x, 518), 518, PALE);
  }

  // 7b. Modernist Waterfront Promenade seawall parapet along the outer y=32 coastal rim
  for (let z = 461; z <= 562; z++) {
    for (let x = 466; x <= 557; x++) {
      const d = citadelIslandDist(x + 0.5, z + 0.5);
      if (d < 0.80 || d > 0.85) continue;
      if (z >= 498 && z <= 525 && (x <= 472 || x >= 551)) continue;
      if (z < 467 && x >= 501 && x <= 519) continue;
      if (z > 556 && x >= 498 && x <= 526) continue;
      if (isKeepOut(x, z, 1)) continue;
      if (kit.top(x, z) !== 32) continue;
      if (kit.solid(x, 33, z) || kit.solid(x, 34, z)) continue;
      let nearCliff = false;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (kit.get(x + dx, 32, z + dz) === DUST_ROCK || kit.get(x + dx, 33, z + dz) === DUST_ROCK) nearCliff = true;
      }
      if (nearCliff) continue;
      kit.set(x, 33, z, COBBLE_WALL);
      kit.set(x, 34, z, PALE);
    }
  }

  // 7c. Iconic Smoking Tank Wreck in the West Plaza Courtyard (1:1 with FJORD_WRECK_SPECS!)
  wreckTank(kit, 489, 526, { alongX: true, smoking: true, id: 'citadel-wreck-tank', floorY: kit.top(489, 526) });

  // Parked Arctic Utility Truck near SE Promenade (clear of towers, spawns, and road)
  if (!kit.solid(528, 33, 545)) {
    arcticTruck(kit, 528, 545, { alongX: true, snowplow: true, floorY: kit.top(528, 545) });
  }

  // 7d. Tactical Plaza Sandbag Positions, Concrete Jersey Barriers & Munitions Crates
  const nests = [
    { x: 472, z: 479, facing: '-x' },
    { x: 547, z: 542, facing: '+x' },
    { x: 491, z: 552, facing: '+z' },
    { x: 531, z: 554, facing: '+z' },
    { x: 488, z: 473, facing: '-z' },
  ];
  for (const n of nests) {
    if (!isKeepOut(n.x, n.z, 2) && kit.top(n.x, n.z) === 32 && !kit.solid(n.x, 33, n.z)) {
      sandbagNest(kit, n.x, n.z, { facing: n.facing, snowCap: false, floorY: 32 });
    }
  }

  for (const b of CITADEL_LAYOUT.barriers) {
    if (!isKeepOut(b.x, b.z, 1) && !kit.solid(b.x, kit.top(b.x, b.z) + 1, b.z)) {
      concreteBarrier(kit, b.x, b.z, { alongX: b.alongX, length: 4, height: 2 });
    }
  }

  for (const [cx, cz] of [[494, 535], [527, 526], [520, 485], [471, 482]]) {
    if (!isKeepOut(cx, cz, 1) && !kit.solid(cx, kit.top(cx, cz) + 1, cz)) {
      supplyCrates(kit, cx, cz, { w: 2, d: 2, h: 2, tarp: true });
    }
  }

  // Sleek low concrete plaza curb planter beside East Courtyard walk (x=530..531, z=531)
  // Keeps Flag D spawn #11 (533.5, 36.02, 529.5) smooth ground corners cleanly pinned at y=36.00!
  for (const px of [530, 531]) {
    const g = kit.top(px, 531);
    if (!kit.solid(px, g + 1, 531)) kit.set(px, g + 1, 531, PALE);
  }
}

// --------------------------------------------------------------- public entry

/**
 * Build Flag D: Downtown Island High-Rise Plaza (`citadel`) strictly inside
 * `SITE_BOXES.citadel` (404..620, 432..592).
 */
export function buildCitadel(kit) {
  const isKeepOut = createKeepOut();
  buildCausewayBridges(kit);
  buildBridgeheadGateways(kit);
  for (const tower of CITADEL_LAYOUT.towers) {
    buildHighRiseTower(kit, tower);
  }
  buildSkybridges(kit);
  buildNorthArcade(kit);
  buildFjordLighthouse(kit);
  buildWaterfrontQuays(kit);
  buildPlazaAndPromenade(kit, isKeepOut);

  const siteD = FJORD_SITES.find((s) => s.flag === 'D');
  if (siteD) {
    kit.feature('site', { flag: 'D', site: 'citadel', x: siteD.x, z: siteD.z, radar: CITADEL_RADAR_SPEC });
  }
}
