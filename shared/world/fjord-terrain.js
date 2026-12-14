// Ironfjord terrain: pure, deterministic heightfield for the 1024 x 112 x 1024
// Nordic alpine glacial fjord battlefield (FJORD_PLAN in shared/world/fjord-plan.js).
// Reuses Frontier's noise, chamfer relax, graded-road solver and cell kinds so
// the site kit, generator, map metadata, bot navigation, ground-field and far
// terrain all consume the exact same surface contract without building voxels.
//
// Height convention: `heights[i]` is the y of the top solid terrain voxel of
// the column (fjord bed, ground, road, pad or bridge deck). Standing feet are
// at `heights + 1`; `fjordSurfaceY(x, z)` returns that standing height.
//
// Surface block IDs match `MAP_SURFACES.fjord` (public/js/engine/atlas.js):
//   SAND          -> Alpine snow / snowdrifts (above snowline, no grass tufts)
//   BB_SAND       -> Wind-packed frost snow / slush-snow verges & moraines
//   MC_CLAY       -> Glacial blue ice (glacier tongues, hydro ice gorge shelves)
//   STONE         -> Cold Nordic alpine granite (auto-snow-capped y >= 46)
//   DUST_ROCK     -> Dark wet fjord gneiss / slate cliff (auto-snow-capped y >= 44)
//   MEADOW        -> Sub-alpine moss & frosted tundra (y 25..38)
//   DRY_GRASS     -> Frosted upland heather & sedge (y 30..44)
//   GRAVEL        -> Glacial scree / crushed slate tracks / shingle beaches
//   DIRT          -> Frozen alpine peat / permafrost
//   MUD           -> Dark wet fjord silt / bed
//   PINE_NEEDLES  -> Frost-dusted pine needle forest floor
//   ASPHALT       -> Frost-cracked arctic tarmac (axis highway & runways)
//   CONCRETE      -> Frost-weathered naval/bunker concrete (decks & aprons)
//   MC_COBBLE     -> Cold dry-laid granite stonework (village square & plazas)

import { FJORD_PLAN } from './fjord-plan.js';
import {
  valueNoise, fbm, polylineAt, polylineLength, relax, gradedRoadLevels, FRONTIER_CELL_KIND,
} from './frontier-terrain.js';
import {
  ASPHALT, CONCRETE, DIRT, STONE, DUST_ROCK, MC_WATER, MC_CLAY, MC_COBBLE,
  SAND, BB_SAND, MEADOW, DRY_GRASS, MUD, SCORCHED_EARTH, GRAVEL, PINE_NEEDLES,
} from './blocks.js';

const { sx: SX, sy: SY, sz: SZ } = FJORD_PLAN.dimensions;
const H = FJORD_PLAN.heights;
const RIVER = FJORD_PLAN.river;
const BASIN = RIVER.basin;
const AREA = FJORD_PLAN.combatArea;
/** Deterministic terrain salt distinct from Frontier (0) and Redrock (5000). */
const SALT = 11000;
export const FJORD_TERRAIN_SEED = 0x464a5244;

/** Continuous point mirror about the map centre (512, 512). */
export const mirrorPoint = ([x, z]) => [SX - x, SZ - z];
/** Cell mirror: cell (x, z) maps to (1023 - x, 1023 - z). */
export const mirrorCell = (x, z) => [SX - 1 - x, SZ - 1 - z];

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const smoothstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const noise = (x, z, salt) => valueNoise(x, z, salt + SALT);
const fractal = (x, z, octaves, salt) => fbm(x, z, octaves, salt + SALT);

function ridged(x, z, octaves, salt) {
  let sum = 0, amp = 1, norm = 0, f = 1;
  for (let o = 0; o < octaves; o++) {
    const n = 1 - Math.abs(noise(x * f + o * 5.3, z * f + o * 3.9, salt + o * 31));
    sum += n * n * amp; norm += amp; amp *= 0.5; f *= 2.08;
  }
  return sum / norm;
}

const rect = (minX, minZ, maxX, maxZ) => ({ minX, minZ, maxX, maxZ });
const mirrorRect = r => rect(SX - r.maxX, SZ - r.maxZ, SX - r.minX, SZ - r.minZ);

function segmentDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  const t = l2 ? clamp(((px - ax) * dx + (pz - az) * dz) / l2, 0, 1) : 0;
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
}

function polylineDist(px, pz, pts) {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const d = segmentDist(px, pz, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
    if (d < best) best = d;
  }
  return best;
}

// ------------------------------------------------------------- the fjord

const WATER_Y = RIVER.surfaceY; // 22 (water face = 23)
const DEEP_BED = H.fjordBed;    // 15 -> 7 m depth below water face 23
const CHAN_BED = 16;            // 16 -> 6 m depth (guaranteed <= 16 across navigable lane)

/** 0 at a narrow bridge crossing, 1 on open fjord reaches. */
export function fjordReach(z) {
  let w = 1;
  for (const c of FJORD_PLAN.crossings) {
    if (c.id === 'citadel-west' || c.id === 'citadel-east') continue;
    w = Math.min(w, smoothstep(18, 48, Math.abs(z - c.z)));
  }
  return w;
}

/** Smooth fjord meander along north and south reaches (straight at bridges & central basin). */
const MEANDER = [
  [0, 106, 10],
  [106, 236, -12],
  [236, 355, 8],
  [669, 788, -8],
  [788, 918, 12],
  [918, SZ, -10],
];
export function fjordMeander(z) {
  for (const [a, b, amp] of MEANDER) {
    if (z >= a && z <= b) return amp * Math.sin(Math.PI * (z - a) / (b - a)) ** 2;
  }
  return 0;
}

function fjordHalfExact(z) {
  // Narrow to 18 m half-width (36 m channel) at Valkyrie Viaduct (z236), Glacier Hydro (z788),
  // north-bridge (z106) and south-bridge (z918); widen to 34 m on open reaches and 104 m across
  // the grand central basin (z 360..660) surrounding Bastion Citadel island.
  const reachHalf = 18 + 15 * fjordReach(z) * (0.86 + 0.14 * Math.cos((z - SZ / 2) / 29));
  const basinIn = smoothstep(BASIN.z0 - 24, BASIN.z0 + 54, z);
  const basinOut = 1 - smoothstep(BASIN.z1 - 54, BASIN.z1 + 24, z);
  const basinEnv = basinIn * basinOut;
  const basinHalf = BASIN.halfWidth * basinEnv + 3 * Math.sin(z / 21) * basinEnv;
  return Math.max(reachHalf, basinHalf);
}

const HALF_ROWS = Float64Array.from({ length: SZ + 1 }, (_, zi) => fjordHalfExact(zi + 0.5));
/** Half width of the main fjord at continuous z. */
export function fjordHalfAt(z) {
  const t = clamp(z - 0.5, 0, SZ), zi = Math.min(SZ - 1, Math.floor(t));
  return lerp(HALF_ROWS[zi], HALF_ROWS[zi + 1], t - zi);
}

const FJORD_X = new Float64Array(SZ + 1);
const FJORD_SLOPE = new Float64Array(SZ + 1);
for (let zi = 0; zi <= SZ; zi++) FJORD_X[zi] = 512 + fjordMeander(Math.min(zi + 0.5, SZ));
for (let zi = 0; zi <= SZ; zi++) {
  const a = Math.max(0, zi - 1), b = Math.min(SZ, zi + 1);
  FJORD_SLOPE[zi] = (FJORD_X[b] - FJORD_X[a]) / (b - a);
}

/** Main fjord centre x at continuous z. */
export function fjordCentreX(z) {
  const zi = clamp(Math.floor(z - 0.5), 0, SZ - 1), t = clamp(z - 0.5 - zi, 0, 1);
  return lerp(FJORD_X[zi], FJORD_X[zi + 1], t);
}
/** Signed horizontal offset from fjord centreline (+ east). */
export function fjordOffset(x, z) {
  const zi = clamp(Math.floor(z), 0, SZ - 1);
  return (x - fjordCentreX(z)) / Math.sqrt(1 + FJORD_SLOPE[zi] ** 2);
}
// Compatibility aliases for shared battlefield helpers/tests.
export const riverCentreX = fjordCentreX;
export const riverOffset = fjordOffset;
export const riverHalfAt = fjordHalfAt;

/**
 * Normalised elliptical distance to Bastion Citadel island (512, 512).
 * <= 1.0 lies inside the island; bridgehead bands stay clean and symmetrical.
 */
export function citadelIslandDist(x, z) {
  const dx = x - 512, dz = z - 512;
  const raw = Math.hypot(dx / BASIN.islandRx, dz / BASIN.islandRz);
  if (raw > 1.25) return raw;
  const bridgeFade = smoothstep(8, 22, Math.abs(dz));
  const crag = 1 + 0.055 * noise(x / 11, z / 11, 211) * bridgeFade;
  return raw / crag;
}

/**
 * Nordhavn Western Harbor Inlet (touches Flag A's east quay wall at x = 314)
 * and the three protected boat coves (SW Basin, NE Basin, SE Borealis Cove).
 */
const HARBOR_CHANNEL = Object.freeze([[442, 366], [398, 334], [358, 294], [336, 272]]);
const SE_COVE_CHANNEL = Object.freeze([[584, 656], [616, 682], [634, 696]]);

/** Signed distance into Nordhavn Harbor Inlet (<= 0 is open deep harbor water). */
export function harborInletDist(x, z) {
  // Rectangular shipyard quay basin right against x = 314 (flag A east quay): x 314..362, z 248..296.
  const qx = Math.max(314 - x, x - 362, 0), qz = Math.max(248 - z, z - 296, 0);
  const inQuay = (qx === 0 && qz === 0) ? -Math.min(x - 314, 362 - x, z - 248, 296 - z) : Math.hypot(qx, qz);
  const chanDist = polylineDist(x, z, HARBOR_CHANNEL) - 18;
  return Math.min(inQuay, chanDist);
}
export const inHarborInlet = (x, z) => harborInletDist(x, z) <= 0;

/** Protected boat coves (exact fair access for Alpha & Bravo patrol boats). */
export const FJORD_COVES = Object.freeze([
  Object.freeze({ id: 'sw-basin-cove', team: 'alpha', cx: 396, cz: 620, rx: 18, rz: 22 }),
  Object.freeze({ id: 'ne-basin-cove', team: 'bravo', cx: 628, cz: 404, rx: 18, rz: 22 }),
]);

/** Signed distance into any protected boat cove or SE Borealis Cove (<= 0 is water). */
export function boatCoveDist(x, z) {
  let best = polylineDist(x, z, SE_COVE_CHANNEL) - 16;
  for (const c of FJORD_COVES) {
    const d = (Math.hypot((x - c.cx) / c.rx, (z - c.cz) / c.rz) - 1) * Math.min(c.rx, c.rz);
    if (d < best) best = d;
  }
  return best;
}
export const inBoatCove = (x, z) => boatCoveDist(x, z) <= 0;

/** Signed distance to any fjord water body (<= 0 is open water; excludes Bastion Citadel island). */
export function fjordWaterDist(x, z) {
  const island = citadelIslandDist(x, z);
  if (island <= 1) return (1 - island) * BASIN.islandRx; // dry island interior
  const main = Math.abs(fjordOffset(x, z)) - fjordHalfAt(z);
  const inlet = harborInletDist(x, z);
  const cove = boatCoveDist(x, z);
  return Math.min(main, inlet, cove);
}

// --------------------------------------------------------- authored plan

/**
 * HQ airbase plateaus at y42 (rounded rectangles, continuous coordinates).
 * Alpha: Koldvik Airbase (80, 512), 328 m runway along z (348..676 at x=52);
 * Bravo: Skarvheim Airbase (944, 512), exact point mirror.
 */
const ALPHA_PLATEAU = { ...rect(30, 316, 158, 708), radius: 24 };
export const FJORD_PLATEAUS = Object.freeze([
  Object.freeze({ team: 'alpha', y: H.hqPlateau, ...ALPHA_PLATEAU }),
  Object.freeze({ team: 'bravo', y: H.hqPlateau, ...mirrorRect(ALPHA_PLATEAU), radius: ALPHA_PLATEAU.radius }),
]);

const ALPHA_RUNWAY = { team: 'alpha', x: 52, z0: 348, z1: 676, width: 26 };
export const FJORD_RUNWAYS = Object.freeze([
  Object.freeze(ALPHA_RUNWAY),
  Object.freeze({ ...ALPHA_RUNWAY, team: 'bravo', x: SX - ALPHA_RUNWAY.x, z0: SZ - ALPHA_RUNWAY.z1, z1: SZ - ALPHA_RUNWAY.z0 }),
]);

/** Flag pads: target level, flat radius and smoothstep falloff. */
export const PAD_HEIGHTS = Object.freeze({
  shipyard: 26,
  village: 36,
  viaduct: 34,
  citadel: 32,
  hydro: 34,
  observatory: 52,
  foundry: 34,
});
const PAD_RADII = Object.freeze({
  shipyard: 44,
  village: 42,
  viaduct: 48,
  citadel: 46, // island handled explicitly with outer y32 + inner y36 terrace
  hydro: 48,
  observatory: 42,
  foundry: 44,
});
export const FJORD_PADS = Object.freeze(FJORD_PLAN.flags.map(f => Object.freeze({
  flag: f.id, site: f.site, x: f.x, z: f.z,
  radius: PAD_RADII[f.site],
  y: PAD_HEIGHTS[f.site],
  falloff: f.site === 'observatory' ? 32 : 22,
})));

/** Six intermediate non-flag place pads (smoothly graded pockets between the flags). */
export const FJORD_PLACE_PADS = Object.freeze(FJORD_PLAN.places.map(p => Object.freeze({
  id: p.id, name: p.name, x: p.x, z: p.z,
  radius: p.id.endsWith('-depot') ? 24 : (p.id === 'skald-crossing' || p.id === 'avalanche-gallery') ? 13 : 20,
  y: p.targetY,
  falloff: 14,
})));

/**
 * Exact non-overlapping site & place bounding boxes (inclusive voxel bounds)
 * for Wave 2B's parallel site builders and shape-pass BOX contracts.
 */
const makeBox = (minX, minZ, maxX, maxZ, targetY) => Object.freeze({
  minX, minZ, maxX, maxZ, x0: minX, y0: 1, z0: minZ, x1: maxX, y1: SY - 1, z1: maxZ, targetY,
});
export const SITE_BOXES = Object.freeze({
  // HQs
  'alpha-hq':          makeBox(30,  316, 158, 708, H.hqPlateau),
  'bravo-hq':          makeBox(866, 316, 994, 708, H.hqPlateau),
  // 7 Flag Sites (A-G)
  shipyard:            makeBox(218, 168, 366, 316, PAD_HEIGHTS.shipyard),
  village:             makeBox(216, 696, 374, 854, PAD_HEIGHTS.village),
  viaduct:             makeBox(432, 164, 592, 308, 36),
  citadel:             makeBox(404, 432, 620, 592, 36),
  hydro:               makeBox(432, 716, 592, 860, 36),
  observatory:         makeBox(656, 168, 816, 328, PAD_HEIGHTS.observatory),
  foundry:             makeBox(650, 696, 810, 854, PAD_HEIGHTS.foundry),
  // 6 Non-Flag Intermediate Places
  'warden-depot':      makeBox(200, 472, 278, 552, 34),
  'skald-crossing':    makeBox(350, 472, 402, 552, 28),
  'rime-quarry':       makeBox(160, 298, 214, 366, 36),
  'krag-depot':        makeBox(746, 472, 824, 552, 34),
  'avalanche-gallery': makeBox(622, 472, 674, 552, 30),
  'pylon-ridge':       makeBox(814, 660, 864, 726, 42),
});

/**
 * Connected road network (17 roads). Every junction shares an exact vertex so
 * the bot road graph links every HQ, flag (A-G), place and fjord crossing.
 * Switchbacks on c-f and hq-east-f climb cleanly to Frostpeak Observatory (y52).
 */
export const FJORD_ROAD_PLAN = Object.freeze([
  // 1. Grand east-west paved axis: Koldvik HQ -> Warden -> Skald -> Citadel -> Avalanche -> Krag -> Skarvheim HQ.
  { id: 'axis', kind: 'paved', width: 10, points: [
    [80, 512], [162, 512], [236, 512], [320, 512], [386, 512], [434, 512],
    [512, 512], [590, 512], [638, 512], [704, 512], [788, 512], [862, 512], [944, 512],
  ] },
  // 2-3. West HQ radial routes (via Rime Quarry to A, and SW to B).
  { id: 'hq-west-a', kind: 'gravel', width: 7, points: [[162, 512], [174, 424], [184, 332], [224, 282], [286, 248]] },
  { id: 'hq-west-b', kind: 'gravel', width: 7, points: [[162, 512], [178, 614], [216, 704], [254, 746], [294, 774]] },
  // 4-5. Warden Depot north/south links to A & B (clear of Nordhavn Harbor Inlet).
  { id: 'warden-a', kind: 'gravel', width: 7, points: [[236, 512], [244, 420], [260, 330], [286, 248]] },
  { id: 'warden-b', kind: 'gravel', width: 7, points: [[236, 512], [252, 608], [274, 694], [294, 774]] },
  // 6-7. Northern cross-fjord corridor: A -> Valkyrie Viaduct (C) -> switchback climb -> Frostpeak Observatory (F).
  { id: 'a-c', kind: 'gravel', width: 8, points: [[286, 248], [336, 224], [412, 226], [460, 236], [512, 236]] },
  { id: 'c-f', kind: 'gravel', width: 8, points: [[512, 236], [564, 236], [614, 224], [654, 274], [692, 290], [738, 248]] },
  // 8-9. Southern cross-fjord corridor: Solberg Village (B) -> Glacier Hydro (E) -> Borealis Foundry (G).
  { id: 'b-e', kind: 'gravel', width: 8, points: [[294, 774], [362, 782], [448, 788], [512, 788]] },
  { id: 'e-g', kind: 'gravel', width: 8, points: [[512, 788], [576, 788], [654, 782], [730, 774]] },
  // 10-11. East HQ radial routes (scenic switchback to F, and via Pylon Ridge to G).
  { id: 'hq-east-f', kind: 'gravel', width: 7, points: [[862, 512], [854, 412], [834, 344], [866, 282], [818, 240], [738, 248]] },
  { id: 'hq-east-g', kind: 'gravel', width: 7, points: [[862, 512], [852, 606], [840, 692], [794, 742], [730, 774]] },
  // 12-13. Krag Depot north/south links to F & G.
  { id: 'krag-f', kind: 'gravel', width: 7, points: [[788, 512], [778, 418], [760, 332], [738, 248]] },
  { id: 'krag-g', kind: 'gravel', width: 7, points: [[788, 512], [774, 608], [754, 694], [730, 774]] },
  // 14-15. Bridgehead flank diagonals (clear of SW & NE boat coves).
  { id: 'skald-b', kind: 'gravel', width: 7, points: [[386, 512], [358, 594], [336, 686], [294, 774]] },
  { id: 'avalanche-f', kind: 'gravel', width: 7, points: [[638, 512], [668, 428], [696, 346], [738, 248]] },
  // 16-17. Grand northern & southern perimeter alpine loops over north-bridge and south-bridge.
  { id: 'north-loop', kind: 'gravel', width: 7, points: [
    [184, 332], [184, 226], [242, 146], [356, 114], [456, 106], [512, 106],
    [568, 106], [668, 114], [782, 146], [840, 226], [834, 344],
  ] },
  { id: 'south-loop', kind: 'gravel', width: 7, points: [
    [216, 704], [194, 796], [254, 876], [360, 910], [456, 918], [512, 918],
    [568, 918], [664, 910], [770, 876], [830, 796], [840, 692],
  ] },
].map(r => Object.freeze({ ...r, points: Object.freeze(r.points.map(p => Object.freeze(p))) })));

/** Bridge decks (top voxel y) and half spans along x (all 6 crossings are high-clearance bridges). */
const DECKS = Object.freeze({
  'north-bridge':     { y: 32, halfSpan: 24 },
  'valkyrie-viaduct': { y: 36, halfSpan: 28 },
  'citadel-west':     { y: 31, halfSpan: 30 },
  'citadel-east':     { y: 31, halfSpan: 30 },
  'glacier-hydro':    { y: 36, halfSpan: 28 },
  'south-bridge':     { y: 32, halfSpan: 24 },
});
export const FJORD_CROSSINGS = Object.freeze(FJORD_PLAN.crossings.map(c => Object.freeze({
  ...c,
  deckY: DECKS[c.id].y,
  bedY: null,
  surfaceY: WATER_Y,
  halfSpan: DECKS[c.id].halfSpan,
})));

/** Bounding rectangle (inclusive cells) of a bridge's deck cells. */
function deckRect(c) {
  return rect(
    Math.floor(c.x - c.halfSpan),
    Math.floor(c.z - c.width / 2),
    Math.ceil(c.x + c.halfSpan) - 1,
    Math.ceil(c.z + c.width / 2) - 1,
  );
}
export function fjordDeckBox(kind, c) {
  const r = c.halfSpan + c.width;
  let minX = INF, minZ = INF, maxX = -INF, maxZ = -INF;
  for (let z = Math.floor(c.z - r); z <= Math.ceil(c.z + r); z++) {
    for (let x = Math.floor(c.x - r); x <= Math.ceil(c.x + r); x++) {
      if (x < 0 || z < 0 || x >= SX || z >= SZ) continue;
      if (kind[z * SX + x] !== KIND.BRIDGE) continue;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    }
  }
  return minX === INF ? null : { minX, minZ, maxX, maxZ };
}

// --------------------------------------------------- alpine features & woods

/** Boreal conifer woodland stands across lower valleys, foothills & fjord slopes. */
export const FJORD_WOODS = Object.freeze([
  // West valley & Solberg pines
  { id: 'nordhavn-north-pine', x: 356, z: 168, rx: 58, rz: 30, angle: 0.15 },
  { id: 'rime-foothill',       x: 132, z: 224, rx: 52, rz: 66, angle: -0.2 },
  { id: 'warden-north-wood',   x: 296, z: 388, rx: 46, rz: 48, angle: 0.3 },
  { id: 'warden-south-wood',   x: 298, z: 626, rx: 48, rz: 52, angle: -0.25 },
  { id: 'solberg-west-pine',   x: 160, z: 750, rx: 46, rz: 68, angle: 0.18 },
  { id: 'solberg-south-wood',  x: 344, z: 866, rx: 64, rz: 34, angle: -0.1 },
  { id: 'skald-north-copse',   x: 354, z: 438, rx: 32, rz: 30, angle: 0.4 },
  { id: 'hydro-west-pine',     x: 424, z: 706, rx: 34, rz: 44, angle: -0.3 },
  // East valley & Borealis pines
  { id: 'frostpeak-west-wood', x: 642, z: 162, rx: 50, rz: 32, angle: -0.15 },
  { id: 'frostpeak-south-wood',x: 716, z: 396, rx: 44, rz: 44, angle: -0.25 },
  { id: 'krag-south-wood',     x: 712, z: 620, rx: 46, rz: 48, angle: 0.25 },
  { id: 'foundry-south-pine',  x: 684, z: 868, rx: 64, rz: 34, angle: 0.12 },
  { id: 'pylon-east-pine',     x: 896, z: 792, rx: 48, rz: 60, angle: -0.2 },
  { id: 'avalanche-south-copse', x: 672, z: 584, rx: 30, rz: 28, angle: -0.35 },
  { id: 'hydro-east-pine',     x: 600, z: 716, rx: 34, rz: 42, angle: 0.3 },
  { id: 'north-east-upland',   x: 888, z: 196, rx: 54, rz: 58, angle: 0.2 },
].map(w => Object.freeze(w)));

function ellipseWeight(e, x, z) {
  const dx = x - e.x, dz = z - e.z, reach = Math.max(e.rx, e.rz) * 1.25;
  if (dx > reach || dx < -reach || dz > reach || dz < -reach) return -1;
  const c = Math.cos(e.angle), s = Math.sin(e.angle);
  const u = (dx * c + dz * s) / e.rx, v = (-dx * s + dz * c) / e.rz;
  const edge = 1 + 0.18 * noise(x / 25, z / 25, 77);
  return 1 - Math.hypot(u, v) / edge;
}

/** Boreal conifer density 0..1 at continuous (x, z). */
export function fjordWoodDensity(x, z) {
  let d = 0;
  for (const w of FJORD_WOODS) {
    const wt = ellipseWeight(w, x, z);
    if (wt > 0) d = Math.max(d, smoothstep(0, 0.24, wt));
  }
  // Sparse spruce strips along open fjord banks (outside bridges & basin coves).
  const wd = fjordWaterDist(x, z);
  if (wd > 3 && wd < 24) {
    const island = citadelIslandDist(x, z);
    if (island > 1.05) {
      let bridge = 1;
      for (const c of FJORD_PLAN.crossings) bridge = Math.min(bridge, smoothstep(18, 34, Math.abs(z - c.z)));
      const stands = smoothstep(-0.65, -0.25, noise(z / 28, x / 28, 433));
      d = Math.max(d, 0.85 * bridge * stands * smoothstep(3, 7, wd) * (1 - smoothstep(16, 24, wd)));
    }
  }
  return d > 0 ? clamp(d * (0.72 + 0.42 * fractal(x / 40, z / 40, 2, 401)), 0, 1) : 0;
}

/** Glacial blue ice tongues (`MC_CLAY`) descending from alpine cirques & flanking Glacier Hydro. */
export const FJORD_GLACIERS = Object.freeze([
  // Flanking Glacier Hydro ice gorge (flag E)
  { id: 'hydro-west-glacier',  x: 442, z: 846, rx: 46, rz: 36, angle: 0.45 },
  { id: 'hydro-east-glacier',  x: 582, z: 846, rx: 46, rz: 36, angle: -0.45 },
  // Southern alpine icefield tongue
  { id: 'south-glacier-west',  x: 344, z: 956, rx: 78, rz: 36, angle: 0.1 },
  { id: 'south-glacier-east',  x: 680, z: 956, rx: 78, rz: 36, angle: -0.1 },
  // Northern glacier tongues & Frostpeak glacial chute
  { id: 'frostpeak-glacier',   x: 656, z: 122, rx: 56, rz: 44, angle: -0.4 },
  { id: 'north-glacier-west',  x: 368, z: 68,  rx: 74, rz: 34, angle: -0.15 },
].map(g => Object.freeze(g)));

export function fjordIceWeight(x, z) {
  let w = 0;
  for (const g of FJORD_GLACIERS) {
    const wt = ellipseWeight(g, x, z);
    if (wt > 0) w = Math.max(w, smoothstep(0, 0.3, wt));
  }
  return w;
}

/** Interior granite outcrops (dramatic rocky crags away from roads/pads). */
export const FJORD_OUTCROPS = Object.freeze([
  { x: 356, z: 374, r: 14, h: 9 },
  { x: 668, z: 650, r: 14, h: 9 },
  { x: 264, z: 658, r: 12, h: 7 },
  { x: 760, z: 370, r: 12, h: 8 },
  { x: 410, z: 162, r: 13, h: 8 },
  { x: 614, z: 862, r: 13, h: 8 },
  { x: 140, z: 860, r: 18, h: 12 },
  { x: 884, z: 164, r: 18, h: 12 },
].map(o => Object.freeze(o)));

/** Battle-scarred artillery shell craters near the contested central approaches. */
export const FJORD_CRATERS = Object.freeze([
  { x: 346, z: 492, r: 3.5, scorch: true },
  { x: 360, z: 534, r: 3,   scorch: true },
  { x: 678, z: 532, r: 3.5, scorch: true },
  { x: 664, z: 490, r: 3,   scorch: true },
  { x: 454, z: 210, r: 3,   scorch: true },
  { x: 570, z: 262, r: 3,   scorch: true },
  { x: 454, z: 762, r: 3,   scorch: true },
  { x: 570, z: 814, r: 3,   scorch: true },
  { x: 298, z: 490, r: 3,   scorch: true },
  { x: 726, z: 534, r: 3,   scorch: true },
].map(c => Object.freeze(c)));

/** Points: within the combat area? */
export const insideCombatArea = (x, z) => x >= AREA.minX && x < AREA.maxX && z >= AREA.minZ && z < AREA.maxZ;

function inRoundedRect(x, z, r) {
  const cx = clamp(x, r.minX + r.radius, r.maxX - r.radius);
  const cz = clamp(z, r.minZ + r.radius, r.maxZ - r.radius);
  return Math.hypot(x - cx, z - cz) - r.radius;
}

// ------------------------------------------------------------ base relief

/** Authored alpine hill masses inside the 1024x1024 valley. */
const HILLS = [
  // Commanding Frostpeak Massif rising smoothly under Flag F (738, 248, y52)
  { x: 744, z: 242, rx: 148, rz: 128, h: 20, ridge: 4 },
  // Solberg alpine terrace shoulder (Flag B, 294, 774, y36)
  { x: 274, z: 792, rx: 124, rz: 108, h: 9, ridge: 3 },
  // Pylon Ridge highland (840, 692, y42)
  { x: 846, z: 688, rx: 92, rz: 82, h: 11, ridge: 4 },
  // Rime Quarry upland bluff (184, 332, y36)
  { x: 178, z: 326, rx: 86, rz: 78, h: 8, ridge: 3 },
  // Valkyrie Viaduct gorge shoulders (C, 512, 236)
  { x: 458, z: 236, rx: 56, rz: 66, h: 8, ridge: 2 },
  { x: 566, z: 236, rx: 56, rz: 66, h: 8, ridge: 2 },
  // Glacier Hydro gorge shoulders (E, 512, 788)
  { x: 458, z: 788, rx: 56, rz: 66, h: 8, ridge: 2 },
  { x: 566, z: 788, rx: 56, rz: 66, h: 8, ridge: 2 },
  // Scenic alpine foothills framing the four corners inside the combat rim
  { x: 112, z: 112, rx: 126, rz: 112, h: 22, ridge: 14 },
  { x: 912, z: 112, rx: 126, rz: 112, h: 24, ridge: 16 },
  { x: 112, z: 912, rx: 126, rz: 112, h: 22, ridge: 14 },
  { x: 912, z: 912, rx: 126, rz: 112, h: 22, ridge: 14 },
];

function baseHeight(x, z) {
  const dr = Math.abs(fjordOffset(x, z));
  // Valley floor rises gently away from the central fjord toward the alpine flanks.
  let h = 25 + 11 * smoothstep(24, 290, dr);
  h += 5.5 * fractal(x / 260, z / 260, 4, 11);
  h += 1.8 * fractal(x / 64, z / 64, 3, 23);
  for (const hill of HILLS) {
    const q = ((x - hill.x) / hill.rx) ** 2 + ((z - hill.z) / hill.rz) ** 2;
    if (q >= 1) continue;
    const bump = (1 - q) * (1 - q);
    h += bump * hill.h + (hill.ridge ? bump * hill.ridge * ridged(x / 120, z / 120, 3, 41) ** 2 : 0);
  }
  // Dramatic alpine mountain ring rising outside the combat area (28..996) up to y 78..92,
  // opening cleanly at the northern and southern fjord sea-gates (|x - 512| < 76).
  const e = Math.min(x, z, SX - x, SZ - z);
  const fjordGate = (z < 120 || z > SZ - 120) ? smoothstep(42, 118, Math.abs(x - 512)) : 1;
  h += 18 * fjordGate * (1 - smoothstep(AREA.minX, 148, e)) ** 2;
  if (e < AREA.minX + 16) {
    const t = clamp((AREA.minX + 16 - e) / (AREA.minX + 16), 0, 1);
    const peaks = 20 + 26 * ridged(x / 72, z / 72, 4, 57);
    h += t * peaks * fjordGate;
  }
  return clamp(h, H.coastMin - 2, H.ridgeMax);
}

// ------------------------------------------------------------ the builder

const INF = 1e9;
const SENTINEL = 30000;
const KIND = FRONTIER_CELL_KIND;
export const FJORD_CELL_KIND = KIND;

function buildTerrain() {
  const N = SX * SZ;
  const raw = new Float32Array(N);

  // 1. Base alpine fjord relief.
  for (let z = 0; z < SZ; z++) {
    for (let x = 0; x < SX; x++) {
      raw[z * SX + x] = Math.fround(baseHeight(x + 0.5, z + 0.5));
    }
  }

  const kind = new Uint8Array(N);
  const fixed = new Uint8Array(N);
  const fixedY = new Int16Array(N);
  const water = new Uint8Array(N);
  const roadIndex = new Uint8Array(N);
  const roadDist = new Float32Array(N).fill(INF);
  const ground = new Int16Array(N);
  const cliffWall = new Uint8Array(N);

  // 2. Flag pads, intermediate place pads & HQ airbase plateaus.
  const blendArea = (minX, minZ, maxX, maxZ, signed, y, falloff, cellKind) => {
    for (let z = Math.max(0, Math.floor(minZ - falloff)); z <= Math.min(SZ - 1, Math.ceil(maxZ + falloff)); z++) {
      for (let x = Math.max(0, Math.floor(minX - falloff)); x <= Math.min(SX - 1, Math.ceil(maxX + falloff)); x++) {
        const i = z * SX + x, d = signed(x + 0.5, z + 0.5);
        if (d <= 0) { kind[i] = cellKind; fixed[i] = 1; fixedY[i] = y; raw[i] = y; }
        else if (d < falloff && !fixed[i]) raw[i] = lerp(y, raw[i], smoothstep(0, falloff, d));
      }
    }
  };
  for (const pad of FJORD_PADS) {
    if (pad.site === 'citadel') continue; // Bastion Citadel island crafted explicitly in step 3
    blendArea(pad.x - pad.radius, pad.z - pad.radius, pad.x + pad.radius, pad.z + pad.radius,
      (px, pz) => Math.hypot(px - pad.x, pz - pad.z) - pad.radius, pad.y, pad.falloff, KIND.PAD);
  }
  for (const pp of FJORD_PLACE_PADS) {
    blendArea(pp.x - pp.radius, pp.z - pp.radius, pp.x + pp.radius, pp.z + pp.radius,
      (px, pz) => Math.hypot(px - pp.x, pz - pp.z) - pp.radius, pp.y, pp.falloff, KIND.GROUND);
  }
  for (const plateau of FJORD_PLATEAUS) {
    blendArea(plateau.minX, plateau.minZ, plateau.maxX, plateau.maxZ,
      (px, pz) => inRoundedRect(px, pz, plateau), plateau.y, 24, KIND.PLATEAU);
  }
  // Runway departure/approach glide corridors: level with y42 plateau for 110 m, then 1:5 climb.
  for (const runway of FJORD_RUNWAYS) {
    for (let z = 0; z < SZ; z++) {
      const pz = z + 0.5;
      const beyond = pz < runway.z0 ? runway.z0 - pz : pz > runway.z1 ? pz - runway.z1 : 0;
      if (!beyond) continue;
      const cap = H.hqPlateau + Math.max(0, beyond - 110) / 5;
      for (let x = Math.max(0, Math.floor(runway.x - 24)); x <= Math.min(SX - 1, Math.ceil(runway.x + 24)); x++) {
        const i = z * SX + x;
        if (!fixed[i] && raw[i] > cap) raw[i] = cap;
      }
    }
  }

  // 3. Glacial Fjord, Central Basin, Bastion Citadel Island, Nordhavn Harbor Inlet & Boat Coves.
  for (let z = 0; z < SZ; z++) {
    const pz = z + 0.5;
    const half = fjordHalfAt(pz);
    const inNarrowsC = Math.abs(pz - 236) < 28;
    const inNarrowsE = Math.abs(pz - 788) < 28;
    const sheerGorge = inNarrowsC || inNarrowsE;
    for (let x = 0; x < SX; x++) {
      const i = z * SX + x, px = x + 0.5;

      // 3a. Bastion Citadel Island (flag D, 512, 512): outer bastion y32, inner keep terrace y36,
      // steep perimeter sea cliffs + walkable north/south amphibious landing beaches.
      const island = citadelIslandDist(px, pz);
      if (island <= 1) {
        const amphib = Math.abs(px - 512) < 15 && (pz < 466 || pz > 558);
        if (island <= 0.42) {
          kind[i] = KIND.PAD; fixed[i] = 1; fixedY[i] = 36; raw[i] = 36;
        } else if (island <= 0.72) {
          const t = smoothstep(0.42, 0.72, island);
          const y = Math.round(lerp(36, 32, t));
          kind[i] = KIND.PAD; fixed[i] = 1; fixedY[i] = y; raw[i] = y;
        } else if (island <= 0.88) {
          kind[i] = KIND.PAD; fixed[i] = 1; fixedY[i] = 32; raw[i] = 32;
        } else if (amphib) {
          const y = Math.round(lerp(32, WATER_Y + 1, smoothstep(0.86, 1.0, island)));
          kind[i] = KIND.GROUND; fixed[i] = 0; raw[i] = y;
        } else {
          // Dramatic sheer coastal bastion cliff dropping straight into the fjord basin.
          const y = Math.round(lerp(32, WATER_Y + 2, smoothstep(0.88, 1.0, island)));
          kind[i] = KIND.GROUND; fixed[i] = 0; raw[i] = y; cliffWall[i] = 1;
        }
        continue;
      }

      // 3b. Open fjord water, Nordhavn Harbor Inlet & protected boat coves.
      const offset = fjordOffset(px, pz), dr = Math.abs(offset);
      const mainDist = dr - half;
      const inletDist = harborInletDist(px, pz);
      const coveDist = boatCoveDist(px, pz);
      const wd = Math.min(mainDist, inletDist, coveDist);

      if (wd <= 0) {
        kind[i] = KIND.RIVER; fixed[i] = 0; water[i] = WATER_Y;
        // Deep navigable channel everywhere: <= 16 (6 m+ depth) across all lanes, shelving only
        // within 2 m of the shoreline (18..19) except right along the Nordhavn quay wall (x 314)
        // and boat moorings where deep water hugs the dock.
        const depthIn = -wd;
        const atQuay = px >= 314 && px <= 322 && pz >= 248 && pz <= 296;
        const bed = (atQuay || depthIn >= 4.5) ? DEEP_BED : depthIn >= 2.2 ? CHAN_BED : depthIn >= 1.0 ? 18 : 19;
        raw[i] = bed;
        continue;
      }

      // 3c. Fjord shorelines & harbor/cove banks.
      if (inletDist > 0 && inletDist < 18) {
        // Nordhavn Shipyard east quay (x < 314, z 248..296) stays crisply at y26 (fixed by pad A);
        // the rest of the inlet rises gently from a y23 shingle beach so boats/swimmers have low banks.
        const cap = WATER_Y + 1 + inletDist * 0.8;
        if (!fixed[i] && raw[i] > cap) raw[i] = cap;
      } else if (coveDist > 0 && coveDist < 16) {
        // Low walkable shingle landing beaches around the protected boat coves (boarding range!).
        const cap = WATER_Y + 1 + Math.max(0, coveDist - 3) * 0.75;
        if (!fixed[i] && raw[i] > cap) raw[i] = cap;
      } else if (mainDist > 0 && mainDist < 22) {
        if (sheerGorge) {
          // Steep ice-gorge / viaduct cliff walls directly beneath Valkyrie Viaduct & Glacier Hydro.
          if (mainDist < 8 && !fixed[i]) {
            const wallY = lerp(WATER_Y + 2, 34, smoothstep(0, 7, mainDist));
            if (raw[i] > wallY) raw[i] = wallY;
            cliffWall[i] = 1;
          }
        } else {
          // Walkable 1:1 fjord banks everywhere outside the two gorge narrows so swimmers never trap.
          const cap = WATER_Y + 1 + mainDist;
          if (!fixed[i] && raw[i] > cap) raw[i] = cap;
        }
      }
    }
  }

  // 3d. Bridge decks over all six fjord crossings (keeping deep water & bed in ground[i] below).
  for (const c of FJORD_CROSSINGS) {
    const r = deckRect(c);
    for (let z = r.minZ; z <= r.maxZ; z++) {
      for (let x = r.minX; x <= r.maxX; x++) {
        if (x < 0 || z < 0 || x >= SX || z >= SZ) continue;
        const i = z * SX + x;
        if (kind[i] !== KIND.RIVER && raw[i] >= c.deckY - 0.5) continue;
        kind[i] = KIND.BRIDGE; fixed[i] = 1; fixedY[i] = c.deckY;
        ground[i] = Math.round(raw[i]);
        cliffWall[i] = 0;
      }
    }
  }

  // 4. Graded road network (<= 1 voxel per 3 m along every road, pinned to bridges/pads/plateaus).
  const roads = [];
  const grade = 1 / 3;
  FJORD_ROAD_PLAN.forEach((plan, index) => {
    const length = polylineLength(plan.points), n = Math.max(2, Math.ceil(length) + 1);
    const target = new Float64Array(n), pin = new Float64Array(n).fill(NaN);
    for (let k = 0; k < n; k++) {
      const p = polylineAt(plan.points, k * length / (n - 1));
      const xi = clamp(Math.floor(p.x), 0, SX - 1), zi = clamp(Math.floor(p.z), 0, SZ - 1), i = zi * SX + xi;
      target[k] = raw[i];
      let nearBridgeRamp = false;
      for (const c of FJORD_CROSSINGS) {
        if (Math.abs(p.z - c.z) <= c.width / 2 + 2 && Math.abs(p.x - c.x) <= c.halfSpan) pin[k] = c.deckY;
        else if (Math.abs(p.z - c.z) <= c.width / 2 + 4 && Math.abs(p.x - c.x) <= c.halfSpan + 14) nearBridgeRamp = true;
      }
      if (Number.isNaN(pin[k]) && !nearBridgeRamp) {
        if (roadIndex[i]) pin[k] = fixedY[i];
        else if (fixed[i] && kind[i] !== KIND.RIVER) pin[k] = fixedY[i];
      }
    }
    const step = length / (n - 1);
    const level = gradedRoadLevels(target, pin, step, grade);
    const hw = plan.width / 2, shoulder = 5;
    for (let s = 1; s < plan.points.length; s++) {
      const a = plan.points[s - 1], b = plan.points[s];
      const before = polylineLength(plan.points.slice(0, s));
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const minX = Math.floor(Math.min(a[0], b[0]) - hw - shoulder), maxX = Math.ceil(Math.max(a[0], b[0]) + hw + shoulder);
      const minZ = Math.floor(Math.min(a[1], b[1]) - hw - shoulder), maxZ = Math.ceil(Math.max(a[1], b[1]) + hw + shoulder);
      for (let z = Math.max(0, minZ); z <= Math.min(SZ - 1, maxZ); z++) {
        for (let x = Math.max(0, minX); x <= Math.min(SX - 1, maxX); x++) {
          const px = x + 0.5, pz = z + 0.5;
          const t = clamp(((px - a[0]) * (b[0] - a[0]) + (pz - a[1]) * (b[1] - a[1])) / (len * len), 0, 1);
          const d = Math.hypot(px - lerp(a[0], b[0], t), pz - lerp(a[1], b[1], t));
          const i = z * SX + x;
          if (d > hw + shoulder) continue;
          const k = clamp(Math.round((before + t * len) / step), 0, n - 1);
          if (d <= hw) {
            if (roadIndex[i] && roadIndex[i] !== index + 1) continue;
            if (roadIndex[i] === index + 1 && d >= roadDist[i]) continue;
            if (kind[i] === KIND.BRIDGE) { roadIndex[i] = index + 1; roadDist[i] = d; continue; }
            if (kind[i] === KIND.RIVER) continue;
            roadIndex[i] = index + 1; roadDist[i] = d;
            if (kind[i] !== KIND.PLATEAU && kind[i] !== KIND.PAD) kind[i] = KIND.ROAD;
            fixed[i] = 1; cliffWall[i] = 0;
            fixedY[i] = level[k];
            raw[i] = level[k];
          } else if (!fixed[i] && kind[i] !== KIND.RIVER && kind[i] !== KIND.BRIDGE) {
            raw[i] = lerp(level[k], raw[i], smoothstep(hw, hw + shoulder, d));
            cliffWall[i] = 0;
          }
        }
      }
    }
    roads.push({ ...plan, index: index + 1, length, step, level });
  });

  // 5. Drivability clamp: neighbour steps <= 1 everywhere inside combat area except
  // perimeter alpine peaks, sheer gorge/island cliffs and granite outcrops.
  const active = new Uint8Array(N);
  for (let i = 0; i < N; i++) active[i] = kind[i] === KIND.RIVER || kind[i] === KIND.BRIDGE || cliffWall[i] ? 0 : 1;
  const U = new Int16Array(N), L = new Int16Array(N);
  for (let i = 0; i < N; i++) {
    U[i] = fixed[i] ? fixedY[i] : SENTINEL;
    L[i] = fixed[i] ? fixedY[i] : -SENTINEL;
  }
  relax(U, active, -1, SX, SZ);
  relax(L, active, 1, SX, SZ);
  const natural = raw;
  const heights = new Int16Array(N);
  for (let i = 0; i < N; i++) {
    natural[i] = Math.round(raw[i]);
    heights[i] = fixed[i] ? fixedY[i] : clamp(natural[i], L[i], U[i]);
  }
  relax(heights, active, -1, SX, SZ);
  for (let i = 0; i < N; i++) {
    if (active[i]) heights[i] = Math.max(L[i], heights[i]);
    else if (kind[i] === KIND.BRIDGE) heights[i] = fixedY[i];
    else heights[i] = natural[i];
    if (cliffWall[i]) kind[i] = KIND.CLIFF;
  }
  // Restore dramatic alpine mountain cliffs beyond the combat rim (clamped <= 94 inside sy=112).
  for (let z = 0; z < SZ; z++) {
    for (let x = 0; x < SX; x++) {
      const i = z * SX + x;
      if (!active[i] || fixed[i] || insideCombatArea(x + 0.5, z + 0.5)) continue;
      const peak = Math.min(94, natural[i]);
      if (peak > heights[i]) { heights[i] = peak; kind[i] = KIND.CLIFF; }
    }
  }
  // Interior granite crags (never overriding fixed roads/pads/plateaus).
  for (const o of FJORD_OUTCROPS) {
    for (let z = Math.max(0, Math.floor(o.z - o.r)); z <= Math.min(SZ - 1, Math.ceil(o.z + o.r)); z++) {
      for (let x = Math.max(0, Math.floor(o.x - o.r)); x <= Math.min(SX - 1, Math.ceil(o.x + o.r)); x++) {
        const i = z * SX + x, px = x + 0.5, pz = z + 0.5, d = Math.hypot(px - o.x, pz - o.z);
        if (d >= o.r || !active[i] || fixed[i] || roadIndex[i]) continue;
        const crag = Math.round(o.h * (1 - (d / o.r) ** 2) * (0.75 + 0.25 * noise(px / 4, pz / 4, 91)));
        if (crag > 0) { heights[i] = Math.min(94, heights[i] + crag); kind[i] = KIND.CLIFF; }
      }
    }
  }
  // Pre-recorded battle scars (scorch only, never digging potholes into bot routes).
  const crater = new Uint8Array(N);
  for (const c of FJORD_CRATERS) {
    for (let z = Math.max(0, Math.floor(c.z - c.r - 2)); z <= Math.min(SZ - 1, Math.ceil(c.z + c.r + 2)); z++) {
      for (let x = Math.max(0, Math.floor(c.x - c.r - 2)); x <= Math.min(SX - 1, Math.ceil(c.x + c.r + 2)); x++) {
        const i = z * SX + x, d = Math.hypot(x + 0.5 - c.x, z + 0.5 - c.z);
        if (d > c.r + 1.5 || roadIndex[i] || !active[i] || kind[i] === KIND.CLIFF) continue;
        crater[i] = d < c.r * 0.7 ? 2 : Math.max(crater[i], 1);
      }
    }
  }
  // Preserve bed elevation under bridge decks; everywhere else ground = heights.
  for (let i = 0; i < N; i++) if (kind[i] !== KIND.BRIDGE) ground[i] = heights[i];

  // Flood-fill water to any dry column below WATER_Y touching the fjord.
  const wet = [];
  for (let i = 0; i < N; i++) if (water[i] && kind[i] !== KIND.BRIDGE) wet.push(i);
  while (wet.length) {
    const i = wet.pop(), x = i % SX;
    for (const j of [x > 0 ? i - 1 : -1, x < SX - 1 ? i + 1 : -1, i - SX, i + SX]) {
      if (j < 0 || j >= N || water[j] || kind[j] === KIND.BRIDGE || heights[j] >= WATER_Y) continue;
      water[j] = WATER_Y;
      wet.push(j);
    }
  }

  // 6. Drivable cells: dry, non-cliff, every 8-neighbour within 1 voxel.
  const drivable = new Uint8Array(N);
  for (let z = 0; z < SZ; z++) {
    for (let x = 0; x < SX; x++) {
      const i = z * SX + x;
      if (kind[i] === KIND.RIVER || kind[i] === KIND.CLIFF || (water[i] && kind[i] !== KIND.BRIDGE)) continue;
      let ok = true;
      for (let dz = -1; dz <= 1 && ok; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, nz = z + dz;
          if ((!dx && !dz) || nx < 0 || nz < 0 || nx >= SX || nz >= SZ) continue;
          const j = nz * SX + nx;
          if (kind[j] === KIND.RIVER) continue;
          if (Math.abs(heights[j] - heights[i]) > 1) { ok = false; break; }
        }
      }
      drivable[i] = ok ? 1 : 0;
    }
  }

  // 7. Nordic Alpine Surfaces (1:1 aligned with MAP_SURFACES.fjord in atlas.js).
  const surface = new Uint8Array(N);
  const padMask = new Uint8Array(N);
  FJORD_PADS.forEach((p, n) => {
    for (let z = Math.max(0, Math.floor(p.z - p.radius)); z <= Math.min(SZ - 1, Math.ceil(p.z + p.radius)); z++) {
      for (let x = Math.max(0, Math.floor(p.x - p.radius)); x <= Math.min(SX - 1, Math.ceil(p.x + p.radius)); x++) {
        if (Math.hypot(x + 0.5 - p.x, z + 0.5 - p.z) <= p.radius) padMask[z * SX + x] = n + 1;
      }
    }
  });
  // Woodland & ice densities cached on a 2 m lattice for fast surface painting.
  const woodBlocks = new Float32Array((SX / 2) * (SZ / 2)).fill(-1);
  const woodAt = (x, z) => {
    const b = (z >> 1) * (SX / 2) + (x >> 1);
    if (woodBlocks[b] < 0) woodBlocks[b] = fjordWoodDensity(x | 1, z | 1);
    return woodBlocks[b];
  };
  const slopeAt = (x, z) => {
    const h = heights[z * SX + x];
    const step = j => (kind[j] === KIND.RIVER ? 0 : Math.abs(heights[j] - h));
    return Math.max(
      step(z * SX + Math.min(SX - 1, x + 1)),
      step(z * SX + Math.max(0, x - 1)),
      step(Math.min(SZ - 1, z + 1) * SX + x),
      step(Math.max(0, z - 1) * SX + x),
    );
  };

  for (let z = 0; z < SZ; z++) {
    for (let x = 0; x < SX; x++) {
      const i = z * SX + x, px = x + 0.5, pz = z + 0.5, h = heights[i], k = kind[i];
      if (k === KIND.RIVER) { surface[i] = MC_WATER; continue; }
      if (k === KIND.BRIDGE) { surface[i] = CONCRETE; continue; }
      if (water[i]) { surface[i] = MC_WATER; continue; }
      if (roadIndex[i]) { surface[i] = roads[roadIndex[i] - 1].kind === 'paved' ? ASPHALT : GRAVEL; continue; }
      const slope = slopeAt(x, z);
      const ice = fjordIceWeight(px, pz);
      if (k === KIND.CLIFF || slope >= 2) {
        if (ice > 0.52) { surface[i] = MC_CLAY; continue; } // Glacial blue ice serac cliffs
        surface[i] = h <= 46 ? DUST_ROCK : (((h / 4) | 0) % 2 ? STONE : DUST_ROCK);
        continue;
      }
      if (crater[i] === 2) { surface[i] = SCORCHED_EARTH; continue; }
      if (crater[i] === 1) { surface[i] = DIRT; continue; }
      if (k === KIND.PAD && padMask[i]) { surface[i] = padSurface(FJORD_PADS[padMask[i] - 1], px, pz, h); continue; }
      if (k === KIND.PLATEAU) {
        // Arctic airbase hardstand: gravel, wind-packed snowbanks & alpine snow.
        const n = noise(px / 18, pz / 18, 151);
        surface[i] = n > 0.35 ? GRAVEL : n > -0.15 ? BB_SAND : SAND;
        continue;
      }
      // Glacier tongues & frozen moraines
      if (ice > 0.45) {
        const n = noise(px / 8, pz / 8, 161);
        surface[i] = ice > 0.65 || n > 0.15 ? MC_CLAY : n > -0.35 ? BB_SAND : SAND;
        continue;
      }
      // Shoreline shingle beaches, wet fjord silt & coastal frost-snow
      const wd = fjordWaterDist(px, pz);
      if (h <= WATER_Y + 2 && wd <= 5) {
        const n = noise(px / 8, pz / 8, 133);
        surface[i] = n > 0.25 ? GRAVEL : n > -0.3 ? MUD : BB_SAND;
        continue;
      }
      // Elevation-stratified Nordic alpine snowline (noise-feathered around y42)
      const snowline = 42 + 4 * fractal(px / 54, pz / 54, 2, 139);
      if (!insideCombatArea(px, pz) || h >= snowline) {
        const n = noise(px / 11, pz / 11, 143);
        if (slope === 1 && n < -0.25) surface[i] = h >= 54 ? STONE : DUST_ROCK;
        else surface[i] = n > 0.45 ? BB_SAND : SAND;
        continue;
      }
      // Boreal pine forest floor below snowline
      if (h <= 46 && woodAt(x, z) > 0.38) {
        surface[i] = noise(px / 9, pz / 9, 149) > 0.45 ? BB_SAND : PINE_NEEDLES;
        continue;
      }
      // Mid-alpine transition belt (y 36..42): wind-packed frost snow, heather & scree
      if (h >= snowline - 6) {
        const n = noise(px / 13, pz / 13, 153);
        surface[i] = n > 0.2 ? BB_SAND : n > -0.25 ? DRY_GRASS : n > -0.55 ? SAND : GRAVEL;
        continue;
      }
      // Lower fjord valley (y 25..36): sub-alpine moss tundra, frosted heather, glacial scree & snow patches
      const n = noise(px / 15, pz / 15, 173);
      const moisture = 0.6 - smoothstep(16, 190, wd) * 0.75 + 0.5 * fractal(px / 68, pz / 68, 3, 157);
      if (n > 0.62) surface[i] = GRAVEL;
      else if (n < -0.52) surface[i] = BB_SAND;
      else surface[i] = moisture > -0.1 ? MEADOW : DRY_GRASS;
    }
  }

  return {
    sx: SX, sz: SZ, heights, ground, surface, drivable, water, kind, roadIndex, crater,
    roads: roads.map(r => ({ id: r.id, kind: r.kind, width: r.width, index: r.index, points: r.points, length: r.length, step: r.step, level: r.level })),
  };
}

function padSurface(pad, x, z, h) {
  const d = Math.hypot(x - pad.x, z - pad.z);
  const n = noise(x / 7, z / 7, 171);
  switch (pad.site) {
    case 'shipyard':    return d < 22 ? CONCRETE : n > 0.15 ? GRAVEL : BB_SAND;
    case 'village':     return d < 16 ? MC_COBBLE : n > 0.25 ? GRAVEL : n > -0.2 ? BB_SAND : MEADOW;
    case 'viaduct':     return n > 0.25 ? GRAVEL : n > -0.2 ? CONCRETE : BB_SAND;
    case 'citadel':     return h >= 35 ? CONCRETE : d < 32 ? MC_COBBLE : n > 0.2 ? GRAVEL : BB_SAND;
    case 'hydro':       return d < 24 ? CONCRETE : n > 0.2 ? GRAVEL : BB_SAND;
    case 'observatory': return d < 18 ? CONCRETE : n > 0.35 ? BB_SAND : SAND;
    case 'foundry':     return d < 22 ? CONCRETE : n > 0.2 ? GRAVEL : n > -0.3 ? SCORCHED_EARTH : BB_SAND;
    default:            return GRAVEL;
  }
}

let built = null;
/** Memoised terrain build (pure: the same typed arrays on every call). */
export function fjordTerrain() {
  built ??= buildTerrain();
  return built;
}

/** Lazy view: the heightfield is built on first access, never at import. */
export const FJORD_TERRAIN = Object.freeze({
  get heights()  { return fjordTerrain().heights; },
  get surface()  { return fjordTerrain().surface; },
  get drivable() { return fjordTerrain().drivable; },
  get water()    { return fjordTerrain().water; },
  get ground()   { return fjordTerrain().ground; },
  get kind()     { return fjordTerrain().kind; },
  get roads()    { return fjordTerrain().roads; },
  sx: SX, sz: SZ,
});

const cellIndex = (x, z) => clamp(Math.floor(z), 0, SZ - 1) * SX + clamp(Math.floor(x), 0, SX - 1);

/** Standing height (y of the first free voxel above the terrain) at x, z. */
export function fjordSurfaceY(x, z) { return fjordTerrain().heights[cellIndex(x, z)] + 1; }
/** Top terrain voxel y at x, z (fjord bed, ground, road, pad or bridge deck). */
export function fjordTopY(x, z) { return fjordTerrain().heights[cellIndex(x, z)]; }
/** Block id of the terrain top at x, z (MC_WATER on open water). */
export function fjordSurfaceBlock(x, z) { return fjordTerrain().surface[cellIndex(x, z)]; }
/** Water surface y at x, z, or 0 on dry ground. */
export function fjordWaterY(x, z) { return fjordTerrain().water[cellIndex(x, z)]; }
export function fjordDrivable(x, z) { return fjordTerrain().drivable[cellIndex(x, z)] === 1; }
