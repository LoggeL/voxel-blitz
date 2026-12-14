// HQ airbase builder (spec 4.3): a runway along z, two helipads, an arched
// aircraft hangar with the team roundel, a control tower with an exterior
// ladder, a fuel farm, the motor pool and AA dressing. Alpha is authored here;
// bravo is its exact point mirror (mirroredKit). Defaults match Frontier and
// Redrock (768x768, HQ at (72, 384), plateau y36, 312 m runway); pass options
// via `createHqLayout(...)` and `buildAirfields(kit, options)` for other maps
// such as Ironfjord (1024x1024, HQ at (80, 512), plateau y42, 328 m runway).

import {
  AIR, ASPHALT, CONCRETE, PALE, METAL, RUST, GLASS, CORRUGATED_STEEL, BARRICADE, ACCENT, PLANK,
  POOL_TILE_BLUE, TRUCK_RED, DUST_CRATE, TIMBER,
} from '../blocks.js';
import { FRONTIER_PLAN } from '../../conquest-contract.js';
import { FRONTIER_RUNWAYS } from '../frontier-terrain.js';
import { mirroredKit } from './kit.js';
import { rect } from './plan.js';
import { groundWall, ring, crateStack } from './props.js';

const HQ = FRONTIER_PLAN.hqs.alpha;
const RUNWAY = FRONTIER_RUNWAYS.find(r => r.team === 'alpha');

/** Default voxel materials for the HQ structures (Frontier/Redrock palette). */
export const DEFAULT_HQ_MATERIALS = Object.freeze({
  asphalt: ASPHALT,
  concrete: CONCRETE,
  pale: PALE,
  metal: METAL,
  rust: RUST,
  glass: GLASS,
  corrugated: CORRUGATED_STEEL,
  barricade: BARRICADE,
  accent: ACCENT,
  plank: PLANK,
  crate: DUST_CRATE,
  timber: TIMBER,
});

/** Default team roundel and spawn-court stripe palettes. */
export const HQ_PALETTES = Object.freeze({
  alpha: Object.freeze({ outer: POOL_TILE_BLUE, inner: PALE, centre: POOL_TILE_BLUE, stripe: POOL_TILE_BLUE }),
  bravo: Object.freeze({ outer: ACCENT, inner: PALE, centre: TRUCK_RED, stripe: ACCENT }),
});

/**
 * Derive a frozen alpha-frame HQ layout around `base` (default Frontier's
 * `(72, 384)`) with optional `runway` bounds/length (default 312 m), optional
 * `plateauY`, and per-field overrides. Bravo mirrors every entry about the
 * map centre (`mirroredKit` / `battlefieldLayoutKit`).
 */
export function createHqLayout({
  base = HQ,
  runway: runwayOpt = null,
  runwayLength = null,
  plateauY = null,
  helipads = null,
  aa = null,
  spawns = null,
  overrides = null,
} = {}) {
  const bx = base?.x ?? HQ.x, bz = base?.z ?? HQ.z;
  const dx = bx - HQ.x, dz = bz - HQ.z;
  const shiftRect = (x0, z0, x1, z1, ox = dx, oz = dz) => rect(x0 + ox, z0 + oz, x1 + ox, z1 + oz);

  const rwX = runwayOpt?.x ?? (RUNWAY.x + dx);
  const rwWidth = runwayOpt?.width ?? RUNWAY.width;
  let rwZ0, rwZ1;
  if (Number.isFinite(runwayOpt?.z0) && Number.isFinite(runwayOpt?.z1)) {
    rwZ0 = runwayOpt.z0;
    rwZ1 = runwayOpt.z1;
  } else {
    const rwLen = runwayOpt?.length ?? runwayLength ?? (RUNWAY.z1 - RUNWAY.z0);
    rwZ0 = Number.isFinite(runwayOpt?.z0) ? runwayOpt.z0 : Math.round(bz - rwLen / 2);
    rwZ1 = Number.isFinite(runwayOpt?.z1) ? runwayOpt.z1 : rwZ0 + rwLen;
  }
  const takeoffStartZ = runwayOpt?.takeoffStartZ ?? (rwZ1 - 8);
  const takeoffEndZ = runwayOpt?.takeoffEndZ ?? (rwZ0 + 4);

  const hangar = overrides?.hangar ?? rect(70 + dx, rwZ0, 106 + dx, rwZ0 + 34);
  const motorPool = overrides?.motorPool ?? shiftRect(112, 396, 146, 436);
  const jeep = overrides?.jeep ?? Object.freeze({ x: 126.5 + dx, z: 404.5 + dz, yaw: -Math.PI / 2 });

  const layout = {
    base: Object.freeze({ x: bx, z: bz }),
    ...(Number.isFinite(plateauY) ? { plateauY } : {}),
    plateau: rect(26 + dx, rwZ0 - 28, 146 + dx, rwZ1 + 28, { radius: 22 }),
    runway: Object.freeze({ x: rwX, z0: rwZ0, z1: rwZ1, width: rwWidth, takeoffStartZ, takeoffEndZ }),
    helipads: Object.freeze((helipads ?? [
      { x: 112.5 + dx, z: 300.5 + dz, radius: 11, rotorClearance: 6 },
      { x: 112.5 + dx, z: 468.5 + dz, radius: 11, rotorClearance: 6 },
    ]).map(h => Object.freeze({ ...h }))),
    hangar,
    tower: shiftRect(60, 292, 70, 302),
    fuel: shiftRect(64, 270, 86, 286),
    bunker: shiftRect(74, 340, 90, 354),
    motorPool,
    shed: shiftRect(96, 432, 108, 446),
    jeep,
    tank: Object.freeze({ x: 126.5 + dx, z: 424.5 + dz, yaw: -Math.PI / 2 }),
    // The AT jeep parks on the concrete between the jeep and tank bays.
    jeep_at: Object.freeze({ x: 126.5 + dx, z: 414.5 + dz, yaw: -Math.PI / 2 }),
    // The mobile AA parks in the motor pool's south bay, past the tank (not the
    // static AA pits in `aa` below).
    aaVehicle: Object.freeze({ x: 126.5 + dx, z: 433.5 + dz, yaw: -Math.PI / 2 }),
    // The rocket artillery truck parks on the pool's west apron, nose into the lane between the jeep and AT jeep bays.
    artillery: Object.freeze({ x: 117.5 + dx, z: 409.5 + dz, yaw: -Math.PI / 2 }),
    aa: Object.freeze((aa ?? [{ x: 134 + dx, z: rwZ0 - 2 }, { x: 134 + dx, z: rwZ1 + 2 }]).map(p => Object.freeze({ ...p }))),
    spawns: Object.freeze((spawns ?? [
      [84.5 + dx, 374.5 + dz], [90.5 + dx, 374.5 + dz], [96.5 + dx, 374.5 + dz], [102.5 + dx, 374.5 + dz],
      [84.5 + dx, 393.5 + dz], [90.5 + dx, 393.5 + dz], [96.5 + dx, 393.5 + dz], [102.5 + dx, 393.5 + dz],
    ]).map(s => Object.freeze([s[0], s[1]]))),
    roundel: Object.freeze({ x: hangar.maxX, y: 9, z: (hangar.minZ + hangar.maxZ) >> 1 }),
    spawnCourt: Object.freeze({ minX: 80 + dx, maxX: 106 + dx, z0: 371 + dz, z1: 396 + dz }),
    windsock: Object.freeze({ x: rwX + Math.floor(rwWidth / 2) + 5, z: rwZ0 - 14 }),
    timberDeck: shiftRect(60, 318, 64, 320),
    walkX: motorPool.minX - 1.5,
    planeWalkX: rwX + rwWidth / 2 + 5.5,
    exitLaneX: jeep.x + 12,
    ...overrides,
  };
  return Object.freeze(layout);
}

/** Alpha HQ layout in continuous coordinates (Frontier/Redrock default); bravo mirrors every entry. */
export const HQ_LAYOUT = createHqLayout();

/** Ladder volume on the tower's west face (alpha frame). */
export function hqTowerLadder(floorY, layout = HQ_LAYOUT) {
  const t = layout.tower, z = (t.minZ + t.maxZ) >> 1;
  return { minX: t.minX - 1, maxX: t.minX, minY: floorY + 1, maxY: floorY + 13.2, minZ: z - 1, maxZ: z + 1, face: 'x-' };
}

function runway(kit, y, layout, mat) {
  const r = layout.runway, t = layout.tower, mz = (t.minZ + t.maxZ) >> 1;
  const x0 = Math.floor(r.x - r.width / 2), x1 = x0 + r.width - 1;
  kit.box(x0, y, r.z0, x1, y, r.z1 - 1, mat.asphalt);
  kit.box(x0 + 1, y, r.z0, x0 + 1, y, r.z1 - 1, mat.pale);
  kit.box(x1 - 1, y, r.z0, x1 - 1, y, r.z1 - 1, mat.pale);
  for (let z = r.z0 + 14; z < r.z1 - 14; z += 12) kit.box(Math.floor(r.x) - 1, y, z, Math.floor(r.x), y, z + 5, mat.pale);
  for (const zEnd of [r.z0 + 2, r.z1 - 9]) for (let x = x0 + 3; x <= x1 - 3; x += 3) kit.box(x, y, zEnd, x + 1, y, zEnd + 6, mat.pale);
  // Edge lights beside the strip, never inside the wing sweep, tower ladder, or pilot walk-in.
  const light = mat.edgeLight ?? mat.glass;
  const startZ = Math.floor(r.takeoffStartZ);
  for (let z = r.z0; z < r.z1; z += 20) for (const x of [x0 - 3, x1 + 3]) {
    if (x === x1 + 3 && Math.abs(z - startZ) <= 1) continue;
    if (x === t.minX - 1 && z >= mz - 1 && z <= mz + 1) continue;
    kit.set(x, y + 1, z, mat.metal); kit.set(x, y + 2, z, light);
  }
  kit.reserve(x0, r.z0, x1, r.z1 - 1, 12, 'runway');
  kit.feature('runway', { team: kit.mirrored ? 'bravo' : 'alpha', minX: x0, maxX: x1, minZ: r.z0, maxZ: r.z1 - 1, y });
}

function helipad(kit, pad, y, mat) {
  ring(kit, pad.x, pad.z, 0, pad.radius + 1, y, mat.concrete);
  ring(kit, pad.x, pad.z, pad.radius - 2, pad.radius - 1, y, mat.pale);
  const cx = Math.floor(pad.x), cz = Math.floor(pad.z);
  kit.box(cx - 3, y, cz - 4, cx - 2, y, cz + 4, mat.pale);
  kit.box(cx + 2, y, cz - 4, cx + 3, y, cz + 4, mat.pale);
  kit.box(cx - 1, y, cz - 1, cx + 1, y, cz, mat.pale);
  const light = mat.helipadLight ?? mat.glass;
  for (const [dx, dz] of [[pad.radius + 2, 0], [-pad.radius - 2, 0], [0, pad.radius + 2], [0, -pad.radius - 2]]) kit.set(cx + dx, y + 1, cz + dz, light);
  const r = pad.radius + pad.rotorClearance;
  kit.reserve(cx - r + 4, cz - r + 4, cx + r - 4, cz + r - 4, 22, 'helipad');
}

/** Arched hangar open toward the taxiway, the team roundel on the east gable. */
function hangar(kit, y, palette, layout, mat) {
  const { minX: x0, minZ: z0, maxX: x1, maxZ: z1 } = layout.hangar;
  const r = layout.runway;
  const taxiX0 = Math.min(x0 - 1, Math.floor(r.x - r.width / 2) + r.width - 1);
  const roofMat = mat.hangarRoof ?? mat.corrugated;
  const wallMat = mat.hangarWall ?? mat.corrugated;
  kit.box(taxiX0, y, z0 + 10, x0 - 1, y, z0 + 22, mat.asphalt);              // taxiway to the strip
  kit.box(x0, y, z0, x1, y, z1, mat.concrete);
  const eave = y + 8, span = z1 - z0;
  const archTop = z => eave + Math.round(6 * Math.sin(Math.PI * (z - z0) / span));
  for (let z = z0; z <= z1; z++) {
    const top = archTop(z);
    kit.box(x0, top, z, x1, top, z, roofMat);
    if (z === z0 || z === z1) kit.box(x0, y + 1, z, x1, top, z, wallMat);
    kit.box(x1, y + 1, z, x1, top, z, wallMat);                              // east gable
    const prev = archTop(Math.max(z0, z - 1));
    if (prev !== top) kit.box(x0, Math.min(prev, top), z, x1, Math.max(prev, top), z, roofMat);
  }
  // Roof ribs, the open west door frame and a personnel door east.
  for (let x = x0; x <= x1; x += 6) for (let z = z0; z <= z1; z++) kit.set(x, archTop(z) + 1, z, mat.metal);
  kit.box(x0, eave + 6, z0, x0, eave + 6, z1, mat.metal);
  kit.box(x1, y + 1, ((z0 + z1) >> 1) - 1, x1, y + 3, (z0 + z1) >> 1, AIR);
  // Roundel: concentric rings on the east gable facing the valley.
  const rc = { y: y + layout.roundel.y, z: layout.roundel.z };
  for (let z = rc.z - 6; z <= rc.z + 6; z++) for (let yy = rc.y - 6; yy <= rc.y + 6; yy++) {
    const d = Math.hypot(z + 0.5 - rc.z - 0.5, yy + 0.5 - rc.y - 0.5);
    if (d > 6) continue;
    kit.set(x1 + 1, yy, z, d > 4.2 ? palette.outer : d > 2.2 ? palette.inner : palette.centre);
  }
  // Workshop furniture: benches, an engine stand, tool racks, crates.
  kit.box(x1 - 3, y + 1, z0 + 2, x1 - 1, y + 2, z0 + 8, mat.metal);
  kit.box(x1 - 3, y + 3, z0 + 2, x1 - 1, y + 3, z0 + 8, mat.glass);
  kit.box(x0 + 10, y + 1, z1 - 3, x0 + 20, y + 1, z1 - 1, mat.plank);
  kit.box(x0 + 14, y + 1, z0 + 12, x0 + 16, y + 3, z0 + 14, mat.rust);
  crateStack(kit, x0 + 24, z1 - 4, 3, 2, 2, mat.crate);
  kit.feature('building', { id: 'hq-hangar', minX: x0, minZ: z0, maxX: x1, maxZ: z1, floorY: y, eave, ridge: eave + 6, enterable: true });
  kit.feature('landmark', { id: kit.mirrored ? 'east-hq-hangar' : 'west-hq-hangar', x: (x0 + x1 + 1) / 2, y: eave + 6, z: (z0 + z1 + 1) / 2 });
}

function controlTower(kit, y, layout, mat) {
  const { minX: x0, minZ: z0, maxX: x1, maxZ: z1 } = layout.tower;
  const mz = (z0 + z1) >> 1;
  kit.box(x0, y, z0, x1, y, z1, mat.concrete);
  kit.walls(x0, z0, x1, z1, y + 1, y + 12, mat.towerWall ?? mat.pale);
  kit.box(x1, y + 1, mz - 1, x1, y + 3, mz, AIR);                            // door toward the base
  for (const fy of [y + 4, y + 8]) { kit.box(x0 + 1, fy, z0 + 1, x1 - 1, fy, z1 - 1, mat.plank); kit.box(x0 + 1, fy, mz - 1, x0 + 2, fy, mz + 1, AIR); }
  for (const wy of [y + 2, y + 6, y + 10]) for (let z = z0 + 2; z < z1 - 1; z += 3) kit.set(x1, wy, z, mat.glass);
  // Glazed cab and roof.
  kit.box(x0 - 1, y + 13, z0 - 1, x1 + 1, y + 13, z1 + 1, mat.concrete);
  kit.walls(x0, z0, x1, z1, y + 14, y + 17, mat.glass);
  for (const [cx, cz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) kit.box(cx, y + 14, cz, cx, y + 17, cz, mat.metal);
  kit.box(x0 - 1, y + 18, z0 - 1, x1 + 1, y + 18, z1 + 1, mat.metal);
  kit.box(x0 + 5, y + 19, z0 + 5, x0 + 5, y + 24, z0 + 5, mat.metal);
  kit.set(x0 + 5, y + 25, z0 + 5, mat.beacon ?? mat.accent);
  kit.box(x0 + 2, y + 14, z0 + 2, x0 + 4, y + 14, z0 + 3, mat.metal);        // console
  // Exterior ladder up the west face into the cab.
  const l = hqTowerLadder(y, layout);
  kit.box(x0 - 1, y + 1, l.minZ, x0 - 1, y + 14, l.minZ, mat.metal);
  kit.box(x0 - 1, y + 1, l.maxZ, x0 - 1, y + 14, l.maxZ, mat.metal);
  for (let yy = y + 2; yy <= y + 12; yy += 2) kit.set(x0 - 1, yy, mz, mat.metal);
  kit.box(x0, y + 13, mz, x0, y + 14, mz, AIR);
  kit.box(x0 - 2, y + 1, l.minZ, x0 - 2, y + 14, l.maxZ, AIR);
  kit.feature('building', { id: 'hq-control-tower', minX: x0, minZ: z0, maxX: x1, maxZ: z1, floorY: y, eave: y + 18, enterable: true });
}

function fuelFarm(kit, y, layout, mat) {
  const { minX: x0, minZ: z0, maxX: x1, maxZ: z1 } = layout.fuel;
  kit.walls(x0, z0, x1, z1, y + 1, y + 1, mat.concrete);
  for (let i = 0; i < 3; i++) {
    const tz = z0 + 3 + i * 5;
    for (let x = x0 + 2; x <= x1 - 2; x++) kit.cylinderAlongX(x, y + 2.5, tz + 0.5, 1.6, mat.tankBody ?? mat.pale);
    kit.box(x0 + 2, y + 1, tz, x0 + 2, y + 1, tz, mat.metal);
  }
  kit.box(x1 - 1, y + 1, z1 - 1, x1 - 1, y + 3, z1 - 1, mat.accent);
}

function motorPool(kit, y, layout, mat) {
  const m = layout.motorPool;
  kit.box(m.minX, y, m.minZ, m.maxX, y, m.maxZ, mat.concrete);
  for (const p of [layout.jeep, layout.tank]) {
    const z = Math.floor(p.z);
    kit.box(m.minX + 2, y, z - 7, m.maxX - 2, y, z - 7, mat.pale);
    kit.box(Math.floor(p.x) - 6, y, z + 3 + (p === layout.tank ? 3 : 0), Math.floor(p.x) - 6, y, z + 3 + (p === layout.tank ? 3 : 0), mat.pale);
    kit.reserve(Math.floor(p.x) - 5, z - 5, Math.floor(p.x) + 5, z + 5, 6, 'motor bay');
  }
  // Workshop shed with a fuel bowser and tyre stack.
  const s = layout.shed;
  const shedWall = mat.shedWall ?? mat.corrugated, shedRoof = mat.shedRoof ?? mat.corrugated;
  for (const [px, pz] of [[s.minX, s.minZ], [s.maxX, s.minZ], [s.minX, s.maxZ], [s.maxX, s.maxZ]]) kit.box(px, y + 1, pz, px, y + 4, pz, mat.metal);
  kit.box(s.minX, y + 1, s.maxZ, s.maxX, y + 4, s.maxZ, shedWall);
  kit.box(s.minX - 1, y + 5, s.minZ - 1, s.maxX + 1, y + 5, s.maxZ + 1, shedRoof);
  kit.box(s.minX + 2, y + 1, s.minZ + 3, s.minX + 6, y + 2, s.minZ + 5, mat.rust);
  kit.box(s.maxX - 3, y + 1, s.maxZ - 3, s.maxX - 2, y + 2, s.maxZ - 2, mat.metal);
  kit.feature('building', { id: 'hq-motor-shed', minX: s.minX, minZ: s.minZ, maxX: s.maxX, maxZ: s.maxZ, floorY: y, eave: y + 5, enterable: true, open: true });
}

function commandBunker(kit, y, layout, mat) {
  const { minX: x0, minZ: z0, maxX: x1, maxZ: z1 } = layout.bunker;
  kit.walls(x0, z0, x1, z1, y + 1, y + 4, mat.bunkerWall ?? mat.concrete);
  kit.box(x0, y + 5, z0, x1, y + 5, z1, mat.bunkerRoof ?? mat.concrete);
  kit.box(x0 + 1, y + 6, z0 + 1, x1 - 1, y + 6, z1 - 1, mat.barricade);
  kit.box(x1, y + 1, ((z0 + z1) >> 1) - 1, x1, y + 3, (z0 + z1) >> 1, AIR);
  kit.box(x0 + 2, y + 1, z0 + 2, x0 + 6, y + 1, z0 + 4, mat.plank);          // map table
  kit.box(x0 + 3, y + 2, z0 + 3, x0 + 5, y + 2, z0 + 3, mat.pale);
  for (let x = x0 + 2; x < x1 - 1; x += 4) kit.set(x, y + 3, z1, mat.glass);
  kit.box(x0 + 2, y + 7, z0 + 2, x0 + 2, y + 12, z0 + 2, mat.metal);         // radio mast
  kit.feature('building', { id: 'hq-command-bunker', minX: x0, minZ: z0, maxX: x1, maxZ: z1, floorY: y, eave: y + 6, enterable: true, hard: true });
}

function aaPit(kit, p, y, mat) {
  groundWall(kit, [[p.x - 4, p.z - 4], [p.x + 4, p.z - 4], [p.x + 4, p.z + 4], [p.x - 4, p.z + 4], [p.x - 4, p.z - 1]],
    2, mat.barricade, { gapEvery: 0, gapWidth: 2, kind: 'sandbags', roads: 0 });
  kit.box(p.x - 1, y + 1, p.z - 1, p.x + 1, y + 1, p.z + 1, mat.metal);
  kit.box(p.x, y + 2, p.z, p.x, y + 2, p.z, mat.rust);
  kit.line(p.x, y + 2, p.z, p.x + 3, y + 5, p.z - 3, mat.metal);
  kit.line(p.x + 1, y + 2, p.z, p.x + 4, y + 5, p.z - 3, mat.metal);
  crateStack(kit, p.x - 3, p.z + 2, 2, 1, 1, mat.crate);
}

function resolveAirfieldConfig(options = {}) {
  const layout = options.layout ?? HQ_LAYOUT;
  const materials = options.materials ? { ...DEFAULT_HQ_MATERIALS, ...options.materials } : DEFAULT_HQ_MATERIALS;
  const palettes = options.palettes ? {
    alpha: { ...HQ_PALETTES.alpha, ...options.palettes.alpha },
    bravo: { ...HQ_PALETTES.bravo, ...options.palettes.bravo },
  } : HQ_PALETTES;
  const plateauY = options.plateauY ?? layout.plateauY ?? null;
  return { layout, materials, palettes, plateauY };
}

function buildHq(kit, team, cfg) {
  const { layout, materials: mat, palettes } = cfg;
  const y = Number.isFinite(cfg.plateauY)
    ? cfg.plateauY
    : (layout === HQ_LAYOUT ? FRONTIER_PLAN.heights.hqPlateau : kit.top(Math.floor(layout.base.x), Math.floor(layout.base.z)));
  const palette = palettes[team];
  runway(kit, y, layout, mat);
  for (const pad of layout.helipads) helipad(kit, pad, y, mat);
  hangar(kit, y, palette, layout, mat);
  controlTower(kit, y, layout, mat);
  fuelFarm(kit, y, layout, mat);
  motorPool(kit, y, layout, mat);
  commandBunker(kit, y, layout, mat);
  for (const p of layout.aa) aaPit(kit, p, y, mat);
  // Spawn court: painted stripe in team colour along the axis road edge.
  if (layout.spawnCourt) {
    const sc = layout.spawnCourt;
    for (let x = sc.minX; x <= sc.maxX; x++) { kit.set(x, y, sc.z0, palette.stripe); kit.set(x, y, sc.z1, palette.stripe); }
  }
  // Windsock by the strip.
  if (layout.windsock) {
    const ws = layout.windsock;
    kit.box(ws.x, y + 1, ws.z, ws.x, y + 9, ws.z, mat.metal);
    for (let i = 0; i < 5; i++) kit.set(ws.x + 1 + i, y + 9 - (i >> 1), ws.z, i % 2 ? mat.pale : mat.accent);
  }
  if (layout.timberDeck) {
    const td = layout.timberDeck;
    kit.box(td.minX, y + 1, td.minZ, td.maxX, y + 1, td.maxZ, mat.timber);
  }
  for (const [x, z] of layout.spawns) kit.reserve(Math.floor(x) - 1, Math.floor(z) - 1, Math.floor(x) + 1, Math.floor(z) + 1, 4, 'hq spawn');
}

export function buildAirfields(kit, options = {}) {
  const cfg = resolveAirfieldConfig(options);
  buildHq(kit, 'alpha', cfg);
  buildHq(mirroredKit(kit), 'bravo', cfg);
}
