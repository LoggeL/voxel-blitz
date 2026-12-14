// Ironfjord layout and map metadata (the Fjord twin of
// shared/world/frontier-sites/layout.js and redrock-sites/layout.js). Pure data
// derived from FJORD_PLAN, the terrain heightfield (shared/world/fjord-terrain.js)
// and the authoritative site/place specs below: every y is read from the terrain
// (feet = top voxel + 1.02), never a constant. No voxels are built here, so the
// server and browser metadata worker publish mapMeta before allocating a world.

import { FJORD_PLAN } from '../fjord-plan.js';
import { FJORD_DIMENSIONS } from '../dimensions.js';
import {
  FJORD_ROAD_PLAN, FJORD_CROSSINGS, FJORD_RUNWAYS, SITE_BOXES,
  fjordTopY, fjordSurfaceY, fjordWaterY, fjordDrivable, fjordCentreX,
} from '../fjord-terrain.js';
import { BOAT_RULES } from '../../vehicle-handling/boat.js';
import {
  battlefieldLayoutKit, battlefieldMetadata, battlefieldReservedCells, createHqLayout, deepFreeze, round2,
} from '../battlefield-layout.js';
import { rect, pickSpawnCells } from './plan.js';

export { fjordSurfaceY, SITE_BOXES };

const { sx: SX, sz: SZ } = FJORD_PLAN.dimensions;
const WATER_Y = FJORD_PLAN.river.surfaceY; // 22 (water face 23)

/** Parameterized alpha-frame HQ layout for Ironfjord (Koldvik Airbase at 80,512, y42, 328 m runway). */
const ALPHA_RUNWAY = FJORD_RUNWAYS.find(r => r.team === 'alpha');
export const FJORD_HQ_LAYOUT = createHqLayout({
  base: FJORD_PLAN.hqs.alpha,
  runway: { x: ALPHA_RUNWAY.x, z0: ALPHA_RUNWAY.z0, z1: ALPHA_RUNWAY.z1, width: ALPHA_RUNWAY.width },
  plateauY: FJORD_PLAN.heights.hqPlateau,
});

const LAYOUT = battlefieldLayoutKit({
  dimensions: FJORD_PLAN.dimensions,
  topY: fjordTopY,
  waterY: fjordWaterY,
  hqLayout: FJORD_HQ_LAYOUT,
});
const { feet } = LAYOUT;
export { feet };

const BASE_NAMES = Object.freeze({
  alpha: FJORD_PLAN.hqs.alpha.name,
  bravo: FJORD_PLAN.hqs.bravo.name,
});
const AIRFIELD_NAMES = Object.freeze({
  alpha: 'Koldvik Airfield',
  bravo: 'Skarvheim Airfield',
});

// --------------------------------------------------------- flag site specs

const dryStandable = (x, z) => fjordWaterY(x, z) === 0 && fjordDrivable(x, z);
const vehicleExclude = v => [
  rect(Math.floor(v.x - 5), Math.floor(v.z - 5), Math.ceil(v.x + 5), Math.ceil(v.z + 5)),
  ...(Number.isFinite(v.altX) ? [rect(Math.floor(v.altX - 5), Math.floor(v.altZ - 5), Math.ceil(v.altX + 5), Math.ceil(v.altZ + 5))] : []),
];

function flagOf(id) {
  return FJORD_PLAN.flags.find(f => f.id === id);
}

/** Lazy 12-spawn picker on dry drivable ground (split 6+6 across bridge abutments when `splitX` is set). */
function lazySpawns(flag, { exclude = [], radii = [12, 16, 20, 24], splitX = false, accept = dryStandable } = {}) {
  let cached = null;
  return () => {
    if (cached) return cached;
    if (splitX) {
      const side = sign => pickSpawnCells(flag.x, flag.z, {
        exclude,
        count: 6,
        radii: [32, 36, 40, 44, 48],
        minGap: 4,
        accept: (x, z) => (x - flag.x) * sign > 28 && accept(x, z),
      });
      cached = Object.freeze([...side(-1), ...side(1)]);
    } else {
      cached = pickSpawnCells(flag.x, flag.z, { exclude, count: 12, radii, minGap: 4, accept });
    }
    return cached;
  };
}

function defineFlagSite({ id, vehicle, landmarks, radii, splitX = false, accept = dryStandable, spawns = null }) {
  const f = flagOf(id);
  const fixedSpawns = spawns ? Object.freeze(spawns.map(([x, z]) => Object.freeze([x, z]))) : null;
  const getSpawns = fixedSpawns ? () => fixedSpawns : lazySpawns(f, { exclude: vehicleExclude(vehicle), radii, splitX, accept });
  return Object.freeze({
    flag: f.id,
    name: f.name,
    site: f.site,
    x: f.x,
    z: f.z,
    radius: f.radius,
    home: f.home,
    box: SITE_BOXES[f.site],
    vehicle: Object.freeze({ ...vehicle }),
    landmarks: Object.freeze(landmarks.map(l => Object.freeze({ ...l }))),
    get spawns() { return getSpawns(); },
  });
}

/**
 * Authoritative 7 flag site specs (A-G). Wave 2B site builders import these
 * for exact flag anchors, vehicle pad reservations, landmark targets and
 * non-overlapping SITE_BOXES.
 */
export const FJORD_SITES = Object.freeze([
  defineFlagSite({
    id: 'A',
    vehicle: { id: 'flag-A-jeep', type: 'jeep', team: 'alpha', x: 268.5, z: 232.5, yaw: -Math.PI / 2 },
    landmarks: [
      { id: 'nordhavn-gantry-crane', kind: 'crane', x: 309.5, z: 264.5, rise: 28, primary: true },
      { id: 'nordhavn-drydock-hall', kind: 'hall',  x: 262.5, z: 268.5, rise: 16 },
    ],
    radii: [12, 16, 20, 24],
    accept: (x, z) => x < 311 && dryStandable(x, z),
  }),
  defineFlagSite({
    id: 'B',
    vehicle: { id: 'flag-B-jeep', type: 'jeep', team: 'alpha', x: 280.5, z: 792.5, yaw: -Math.PI / 2 },
    landmarks: [
      { id: 'solberg-stave-church', kind: 'church spire', x: 274.5, z: 754.5, rise: 30, primary: true },
      { id: 'solberg-lodge',        kind: 'lodge',        x: 314.5, z: 786.5, rise: 15 },
    ],
    radii: [11, 15, 19, 23],
  }),
  defineFlagSite({
    id: 'C',
    vehicle: {
      id: 'flag-C-jeep_at', type: 'jeep_at', team: null,
      x: 472.5, z: 220.5, yaw: -Math.PI / 2,
      altX: 551.5, altZ: 220.5, altYaw: Math.PI / 2,
    },
    landmarks: [
      { id: 'valkyrie-viaduct-arch',   kind: 'viaduct', x: 512.5, z: 236.5, y: 54, primary: true },
      { id: 'valkyrie-gatehouse-west', kind: 'tower',   x: 476.5, z: 248.5, rise: 22 },
    ],
    // Flat open-sky GroundField cells split 6 west / 6 east across Valkyrie Viaduct
    spawns: [
      [482.5, 224.5], [482.5, 215.5], [472.5, 208.5], [482.5, 268.5], [478.5, 257.5], [471.5, 261.5],
      [541.5, 203.5], [542.5, 216.5], [552.5, 210.5], [550.5, 244.5], [540.5, 261.5], [545.5, 210.5],
    ],
  }),
  defineFlagSite({
    id: 'D',
    vehicle: {
      id: 'flag-D-tank', type: 'tank', team: null,
      x: 498.5, z: 496.5, yaw: -Math.PI / 2,
      altX: 514.5, altZ: 496.5, altYaw: Math.PI / 2,
    },
    landmarks: [
      { id: 'bastion-keep-tower', kind: 'keep',  x: 512.5, z: 492.5, rise: 32, primary: true },
      { id: 'bastion-radar-dome', kind: 'radar', x: 512.5, z: 534.5, rise: 22 },
    ],
    // Flat open-sky GroundField cells on Citadel's y=36 upper terrace, clear of both tank pads & structures
    spawns: [
      [491.5, 503.5], [526.5, 512.5], [524.5, 519.5], [499.5, 519.5], [498.5, 512.5], [499.5, 505.5],
      [534.5, 512.5], [492.5, 523.5], [490.5, 515.5], [508.5, 490.5], [533.5, 529.5], [502.5, 485.5],
    ],
  }),
  defineFlagSite({
    id: 'E',
    vehicle: {
      id: 'flag-E-jeep_at', type: 'jeep_at', team: null,
      x: 472.5, z: 803.5, yaw: -Math.PI / 2,
      altX: 551.5, altZ: 803.5, altYaw: Math.PI / 2,
    },
    landmarks: [
      { id: 'glacier-hydro-intake', kind: 'intake tower', x: 512.5, z: 778.5, y: 56, primary: true },
      { id: 'glacier-hydro-gantry', kind: 'gantry',       x: 546.5, z: 774.5, rise: 20 },
    ],
    // Flat open-sky GroundField cells split 6 west / 6 east across Glacier Hydro
    spawns: [
      [465.5, 777.5], [482.5, 776.5], [476.5, 769.5], [469.5, 765.5], [479.5, 758.5], [479.5, 796.5],
      [541.5, 755.5], [545.5, 766.5], [552.5, 762.5], [541.5, 774.5], [557.5, 773.5], [543.5, 782.5],
    ],
  }),
  defineFlagSite({
    id: 'F',
    vehicle: { id: 'flag-F-jeep', type: 'jeep', team: 'bravo', x: 728.5, z: 226.5, yaw: Math.PI / 2 },
    landmarks: [
      { id: 'frostpeak-dome',       kind: 'observatory dome', x: 748.5, z: 238.5, rise: 24, primary: true },
      { id: 'frostpeak-radar-mast', kind: 'radio mast',       x: 722.5, z: 262.5, rise: 32 },
    ],
    radii: [11, 15, 19, 23],
  }),
  defineFlagSite({
    id: 'G',
    vehicle: { id: 'flag-G-jeep', type: 'jeep', team: 'bravo', x: 744.5, z: 792.5, yaw: Math.PI / 2 },
    landmarks: [
      { id: 'borealis-chimney-west', kind: 'chimney', x: 710.5, z: 754.5, rise: 38, primary: true },
      { id: 'borealis-chimney-east', kind: 'chimney', x: 748.5, z: 754.5, rise: 34 },
      { id: 'borealis-smelter-hall', kind: 'smelter', x: 730.5, z: 758.5, rise: 18 },
    ],
    radii: [12, 16, 20, 24],
  }),
]);

// -------------------------------------------------- 6 non-flag places

const PLACE_LANDMARKS = Object.freeze({
  'warden-depot':      { id: 'warden-depot-pylon',    kind: 'sign pylon',   dx: -10.5, dz: -12.5, rise: 20 },
  'skald-crossing':    { id: 'skald-watchtower',      kind: 'watchtower',   dx: -6.5,  dz: -14.5, rise: 18 },
  'rime-quarry':       { id: 'rime-crusher-tower',    kind: 'crusher tower', dx: 6.5,  dz: -8.5,  rise: 22 },
  'krag-depot':        { id: 'krag-depot-pylon',      kind: 'sign pylon',   dx: 10.5,  dz: 12.5,  rise: 20 },
  'avalanche-gallery': { id: 'avalanche-snowshed',    kind: 'gallery',      dx: 6.5,   dz: 14.5,  rise: 14 },
  'pylon-ridge':       { id: 'pylon-ridge-mast',      kind: 'cable pylon',  dx: 4.5,   dz: -8.5,  rise: 28 },
});

/** Six named intermediate locations between the flags (lazy landmarks; keep-out rects for forests). */
export const FJORD_LOCATIONS = Object.freeze(FJORD_PLAN.places.map(p => {
  const lm = PLACE_LANDMARKS[p.id];
  const footprint = SITE_BOXES[p.id];
  let cachedLandmark = null;
  return Object.freeze({
    id: p.id,
    name: p.name,
    x: p.x,
    z: p.z,
    targetY: p.targetY,
    ...(p.id === 'skald-crossing' ? { floorY: 28.25 } : {}),
    footprint,
    get landmark() {
      if (cachedLandmark) return cachedLandmark;
      const lx = p.x + lm.dx, lz = p.z + lm.dz;
      cachedLandmark = Object.freeze({
        id: lm.id, kind: lm.kind, x: lx, z: lz, y: fjordTopY(lx, lz) + lm.rise,
      });
      return cachedLandmark;
    },
  });
}));

export const FJORD_LOCATION_KEEP_OUT = Object.freeze(FJORD_LOCATIONS.map(l => l.footprint));

// ------------------------------------------------ patrol boats & waterway

/**
 * Four patrol boat moorings (2 per team):
 *  - alpha-boat-north: Nordhavn Shipyard harbor quay (x 314) inside western inlet
 *  - alpha-boat-south: sheltered SW central-basin cove beside skald-b
 *  - bravo-boat-north: sheltered NE central-basin cove beside avalanche-f
 *  - bravo-boat-south: sheltered SE Borealis cove approaching Borealis Foundry
 * Every pad clears a full 360° pivot in >= 4 m water and sits within boarding reach of shore.
 */
export const FJORD_BOAT_PADS = Object.freeze([
  Object.freeze({ id: 'alpha-boat-north', team: 'alpha', x: 318.5, z: 272, yaw: -2.2 }),
  Object.freeze({ id: 'alpha-boat-south', team: 'alpha', x: 383.5, z: 620, yaw: -0.75 }),
  Object.freeze({ id: 'bravo-boat-north', team: 'bravo', x: 640.5, z: 404, yaw:  2.39 }),
  Object.freeze({ id: 'bravo-boat-south', team: 'bravo', x: 641.5, z: 703, yaw:  0.85 }),
]);

const boatPadY = (x, z) => round2((fjordWaterY(x, z) || WATER_Y) + 1 - BOAT_RULES.draft + 0.02);

function buildVehicleSpawns(airfields) {
  const spawns = LAYOUT.hqVehicleSpawns(airfields);
  for (const pad of FJORD_BOAT_PADS) {
    spawns.push({
      id: pad.id, team: pad.team, type: 'boat',
      x: pad.x, y: boatPadY(pad.x, pad.z), z: pad.z, yaw: pad.yaw,
    });
  }
  spawns.push(...LAYOUT.siteVehicleSpawns(FJORD_SITES));
  return spawns;
}

/**
 * Continuous deep fjord boat lane from north edge (z36) to south edge (z988),
 * sweeping cleanly through the 52 m western basin channel (x434, under
 * citadel-west) around Bastion Citadel island and passing directly under all
 * high-clearance bridges (north-bridge, valkyrie-viaduct, citadel-west,
 * glacier-hydro, south-bridge) in >= 7 m water.
 */
const LANE_ENDS = Object.freeze([36, SZ - 36]);
const LANE_STEP = 8;
function buildWaterways() {
  const points = [];
  for (let z = LANE_ENDS[0]; z <= LANE_ENDS[1]; z += LANE_STEP) {
    const w = Math.max(0, Math.min(1, 1 - Math.abs(z - 512) / 172));
    const sw = w * w * (3 - 2 * w);
    const x = round2(fjordCentreX(z) * (1 - sw) + 434 * sw);
    points.push([x, WATER_Y + 1, z]);
  }
  return [{ id: 'fjord', kind: 'boat-lane', width: 8, points }];
}

// -------------------------------------------------------------- dressing

// Authoritative smoke anchors for all 17 Ironfjord smoking battlefield wrecks
// (7 site wrecks + 10 valley/shore wrecks synced 1:1 with dressing.js). Ordered
// so ConquestAmbience's 8-wreck cap places live smoke & ember columns across
// every major flag front (D, A, C, E, F, G) and both main valley axis approaches.
// Kept inline (no dressing.js/kit.js/props.js import) so metadata boot stays lean.
const FJORD_WRECK_SPECS = Object.freeze([
  // 6 iconic flag-site wrecks (A, C, D, E, F, G)
  Object.freeze({ id: 'citadel-wreck-tank',       type: 'tank',       near: 'D', x: 489, z: 526, y: 36 }),
  Object.freeze({ id: 'nordhavn-wreck-barge',     type: 'boat',       near: 'A', x: 326, z: 298, y: 28 }),
  Object.freeze({ id: 'viaduct-wreck-truck-west', type: 'truck',      near: 'C', x: 448, z: 242, rise: 4 }),
  Object.freeze({ id: 'hydro-wreck-truck',        type: 'truck',      near: 'E', x: 472, z: 825, rise: 4 }),
  Object.freeze({ id: 'frostpeak-wreck-heli',     type: 'helicopter', near: 'F', x: 701, z: 226, y: 57 }),
  Object.freeze({ id: 'borealis-wreck-truck',     type: 'truck',      near: 'G', x: 718, z: 786, y: 38 }),
  // 10 open-valley & fjord-shore wrecks (1:1 with fjord-sites/dressing.js WRECK_SPECS)
  Object.freeze({ id: 'wreck-tank-axis-west',     type: 'tank',       near: 'D', x: 316, z: 494, rise: 4 }),
  Object.freeze({ id: 'wreck-tank-axis-east',     type: 'tank',       near: 'D', x: 708, z: 530, rise: 4 }),
  Object.freeze({ id: 'wreck-truck-a-c',          type: 'truck',      near: 'A', x: 392, z: 240, rise: 4 }),
  Object.freeze({ id: 'wreck-heli-c-f',           type: 'helicopter', near: 'F', x: 612, z: 206, rise: 5 }),
  Object.freeze({ id: 'wreck-truck-b-e',          type: 'truck',      near: 'B', x: 398, z: 768, rise: 4 }),
  Object.freeze({ id: 'wreck-tank-e-g',           type: 'tank',       near: 'G', x: 624, z: 768, rise: 4 }),
  Object.freeze({ id: 'wreck-heli-west-flank',    type: 'helicopter', near: 'B', x: 298, z: 616, rise: 5 }),
  Object.freeze({ id: 'wreck-tank-east-flank',    type: 'tank',       near: 'F', x: 724, z: 394, rise: 4 }),
  Object.freeze({ id: 'wreck-boat-fjord-north',   type: 'boat',       near: 'C', x: 554, z: 326, rise: 5 }),
  Object.freeze({ id: 'wreck-boat-fjord-south',   type: 'boat',       near: 'E', x: 468, z: 702, rise: 5 }),
  // Outpost wreck (Skald Crossing)
  Object.freeze({ id: 'skald-wreck-truck',        type: 'truck',      near: 'skald-crossing', x: 362, z: 525, rise: 4 }),
]);

function buildDressing() {
  return FJORD_WRECK_SPECS.map(w => ({
    id: w.id,
    kind: 'wreck',
    type: w.type,
    near: w.near,
    x: w.x + 0.5,
    y: Number.isFinite(w.y) ? w.y : fjordTopY(w.x, w.z) + w.rise,
    z: w.z + 0.5,
  }));
}

// ------------------------------------------------------------ the bundle

let bundle = null;
function fjordBundle() {
  if (bundle) return bundle;
  const flags = LAYOUT.buildFlags(FJORD_PLAN.flags, FJORD_SITES);
  const bases = LAYOUT.buildBases(FJORD_PLAN.hqs, BASE_NAMES);
  const airfields = LAYOUT.buildAirfields(AIRFIELD_NAMES);
  const vehicleSpawns = buildVehicleSpawns(airfields);
  for (const field of airfields) delete field.routesByVehicle;
  const conquest = {
    version: 2,
    flags,
    bases,
    combatArea: { ...FJORD_PLAN.combatArea },
    vehicleSpawns,
    airfields,
    roads: LAYOUT.buildRoads(FJORD_ROAD_PLAN),
    crossings: LAYOUT.buildCrossings(FJORD_CROSSINGS),
    waterways: buildWaterways(),
    weather: 'arctic',
    dressing: buildDressing(),
  };
  const ladders = [
    ...airfields.map(f => f.tower.ladder),
  ];
  bundle = deepFreeze({
    conquest,
    landmarks: LAYOUT.buildLandmarks(flags, FJORD_SITES, FJORD_LOCATIONS),
    ladders,
  });
  return bundle;
}

/** Road polylines `[[x, z], ...]` (authored control points). */
export const FJORD_ROADS = Object.freeze(FJORD_ROAD_PLAN.map(r => Object.freeze(r.points.map(p => Object.freeze([p[0], p[1]])))));

/** Lazily derived (terrain builds on first access), stable frozen layout view. */
export const FJORD_LAYOUT = Object.freeze({
  get conquest()  { return fjordBundle().conquest; },
  get airfields() { return fjordBundle().conquest.airfields; },
  get landmarks() { return fjordBundle().landmarks; },
  get ladders()   { return fjordBundle().ladders; },
});

/** Map metadata for Ironfjord (`fjord`). Static: no voxel world needed. */
export function createFjordMetadata() {
  return battlefieldMetadata({
    id: 'fjord',
    name: 'Ironfjord',
    dimensions: FJORD_DIMENSIONS,
    groundLevel: FJORD_PLAN.heights.valleyMin,
    spawnBounds: { minX: 28, maxX: 995, minZ: 28, maxZ: 995, minY: 20, maxY: 110 },
  }, fjordBundle());
}

/** Cells the generator must leave open after every set piece. */
export function fjordReservedCells() {
  return battlefieldReservedCells(fjordBundle().conquest);
}
