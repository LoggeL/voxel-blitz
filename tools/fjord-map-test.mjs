// Ironfjord map contract: the third Conquest battlefield (1024 x 112 x 1024
// Nordic alpine glacial fjord). Verifies identity & wiring, flat y=42 HQ
// plateaus, all 7 flags A-G + 6 places dry spawns & supply caches, all 17 roads
// drivable, all 6 bridges & continuous 952 m boat-lane clearance, 27 vehicle
// hulls (including 4 patrol boats), V4 serialization round-trip, browser
// MapCache fit, SupportField 0 pins / 0 creaks, framed GLASS checkWindow,
// capture shots, atmosphere & audio, deploy options and a 60 s deterministic
// 16-bot match smoke.
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { MAP_IDS, MAP_MODE_COMPATIBILITY } from '../shared/modes.js';
import { MAP_PLAYER_LIMITS, lobbyCapacity } from '../shared/lobby-limits.js';
import { VEHICLE_TYPE_IDS, CONQUEST_RULES } from '../shared/conquest-contract.js';
import { createMapState, getMapMeta } from '../shared/world/templates.js';
import { FJORD_PLAN } from '../shared/world/fjord-plan.js';
import {
  FJORD_PLATEAUS, fjordTopY, fjordSurfaceY, fjordDrivable, fjordWaterY,
} from '../shared/world/fjord-terrain.js';
import { FJORD_HQ_LAYOUT } from '../shared/world/fjord-sites/layout.js';
import { BATTLEFIELD_MAP_IDS, BATTLEFIELD_INFO, isBattlefieldMap } from '../shared/world/battlefields.js';
import { conquestPlanFor } from '../shared/world/battlefield-plans.js';
import { getMapDimensions, FJORD_DIMENSIONS } from '../shared/world/dimensions.js';
import { AIRSPACE, APRON_KIND } from '../shared/world/airspace.js';
import { BEDROCK, BLOCK_HP, FLUID_BLOCKS, MC_WATER, isSolidBlock } from '../shared/world/blocks.js';
import { isGlassMaterial } from '../shared/world/voxel-shapes.js';
import { MAP_SHAPED_VERSION } from '../shared/world/serialize.js';
import { FLAG_CACHE_RULES } from '../shared/flag-cache.js';
import { BOAT_RULES } from '../shared/vehicle-handling/boat.js';
import { STRUCTURE_EVENT_KINDS } from '../shared/structure.js';
import { boxCollides, solidBelow } from '../shared/player-movement.js';
import { findMapCaptureShot, MAP_CAPTURE_SHOTS, resolveMapCaptureShot } from '../shared/map-capture-shots.js';
import { fjordCaptureSurface } from '../shared/fjord-capture-shots.js';
import { GameEngine } from '../server/game.js';
import { attachBots } from '../server/bots.js';
import { TICK_MS } from '../server/protocol/admission.js';
import { damageBlock } from '../server/sim/combat.js';
import { cellMaxHp, contactHp } from '../server/sim/voxel-damage.js';
import { mulberry32 } from '../shared/noise.js';
import { MAP_LABELS, MAP_PREVIEWS } from '../public/js/ui/hud-support.js';
import { OVERVIEW_URLS } from '../public/js/ui/conquest/map-painter.js';
import { mapAtmosphere, resolveWeather } from '../public/js/engine/map-atmosphere.js';
import { FJORD_WEATHER } from '../public/js/engine/fjord-atmosphere.js';
import { soundscapeSites } from '../public/js/audio/conquest-soundscape.js';
import { MapCache, MAP_CACHE_BYTE_BUDGET } from '../public/js/engine/map-cache.js';
import { breakthroughSectors } from '../shared/breakthrough.js';

const started = performance.now();
const meta = getMapMeta('fjord');
const plan = FJORD_PLAN;
const c = meta.conquest;
const WATER_Y = plan.river.surfaceY; // 22 (water face = 23)
const feetY = (x, z) => Math.round((fjordTopY(x, z) + 1.02) * 100) / 100;
const boatY = (x, z) => Math.round(((fjordWaterY(x, z) || WATER_Y) + 1 - BOAT_RULES.draft + 0.02) * 100) / 100;

// ------------------------------------------------- identity and wiring
assert.ok(MAP_IDS.includes('fjord'), 'fjord is registered in MAP_IDS');
assert.ok(BATTLEFIELD_MAP_IDS.includes('fjord'), 'fjord is registered in BATTLEFIELD_MAP_IDS');
assert.ok(isBattlefieldMap('fjord') && isBattlefieldMap('frontier') && isBattlefieldMap('redrock') && !isBattlefieldMap('harbor'));
assert.deepEqual([...MAP_MODE_COMPATIBILITY.fjord], ['conquest'], 'Ironfjord is Conquest-only');
assert.ok(MAP_PLAYER_LIMITS.fjord >= 16, `Ironfjord player limit ${MAP_PLAYER_LIMITS.fjord} >= 16`);
assert.ok(lobbyCapacity('conquest', 'fjord') >= 16);
assert.strictEqual(conquestPlanFor('fjord'), plan);
assert.equal(BATTLEFIELD_INFO.fjord.name, 'Ironfjord');
assert.equal(meta.id, 'fjord');
assert.equal(meta.name, 'Ironfjord');
assert.deepEqual(meta.dimensions, { sx: 1024, sy: 112, sz: 1024 });
assert.strictEqual(getMapDimensions('fjord'), FJORD_DIMENSIONS, '1024 x 112 x 1024 mega-map extent');
assert.ok(Object.isFrozen(meta) && Object.isFrozen(c) && Object.isFrozen(c.flags[0].spawns[0]));
assert.deepEqual(meta.navigation, { mode: 'surface', cell: 4, maxStep: 1 });
assert.ok(AIRSPACE.fjord && AIRSPACE.fjord.limit > AIRSPACE.fjord.combat);
assert.deepEqual(breakthroughSectors('fjord'), [['A', 'B'], ['C', 'D', 'E'], ['F', 'G']],
  'Breakthrough: [A, B] -> [C, D, E] -> [F, G]');

// ------------------------------------------------- flat y=42 HQ plateaus
for (const plateau of FJORD_PLATEAUS) {
  let checked = 0;
  for (let z = plateau.minZ + plateau.radius; z <= plateau.maxZ - plateau.radius; z += 4) {
    for (let x = plateau.minX + plateau.radius; x <= plateau.maxX - plateau.radius; x += 4) {
      assert.equal(fjordTopY(x, z), plan.heights.hqPlateau, `${plateau.team} HQ plateau (${x},${z}) is flat at y=42`);
      checked++;
    }
  }
  assert.ok(checked > 200, `${plateau.team} HQ plateau checked (${checked} points)`);
}
assert.equal(FJORD_HQ_LAYOUT.plateauY, 42);

// ----------------------------------------------------- mapMeta.conquest v2
assert.equal(c.version, 2);
assert.deepEqual(c.combatArea, plan.combatArea);
assert.ok(FJORD_WEATHER.includes(c.weather), `weather ${c.weather} is a Fjord mood`);
assert.deepEqual(c.flags.map(f => f.id), ['A', 'B', 'C', 'D', 'E', 'F', 'G']);
assert.deepEqual(c.flags.map(f => f.home), ['alpha', 'alpha', null, null, null, 'bravo', 'bravo']);
for (const f of c.flags) {
  const p = plan.flags.find(q => q.id === f.id);
  assert.deepEqual([f.name, f.site, f.x, f.z, f.radius, f.home], [p.name, p.site, p.x, p.z, p.radius, p.home]);
  assert.equal(f.y, feetY(f.x, f.z), `flag ${f.id} y is terrain feet height`);
  assert.equal(f.spawns.length, 12, `flag ${f.id} has 12 forward spawns`);
  for (const s of f.spawns) {
    const d = Math.hypot(s.x - f.x, s.z - f.z);
    assert.ok(d >= 8 && d <= f.radius + 32, `flag ${f.id} spawn ${s.x},${s.z} sits around the zone (${d.toFixed(1)} m)`);
    assert.equal(s.y, feetY(s.x, s.z));
  }
  const cache = f.cache;
  assert.ok(cache && [cache.x, cache.y, cache.z, cache.yaw].every(Number.isFinite), `flag ${f.id} has a supply cache`);
  const cd = Math.hypot(cache.x - f.x, cache.z - f.z);
  assert.ok(cd >= FLAG_CACHE_RULES.ringMin && cd <= FLAG_CACHE_RULES.ringMax,
    `flag ${f.id} supply cache within ring (${cd.toFixed(1)} m)`);
}
const flag = id => c.flags.find(f => f.id === id);
assert.deepEqual([flag('D').x, flag('D').z], [512, 512], 'Bastion Citadel sits at the centre of the map');
for (const team of ['alpha', 'bravo']) {
  const b = c.bases[team], hq = plan.hqs[team];
  assert.deepEqual([b.id, b.x, b.z, b.radius, b.name], [team, hq.x, hq.z, hq.radius, hq.name]);
  assert.equal(b.spawns.length, 8);
  for (const s of b.spawns) assert.ok(Math.hypot(s.x - b.x, s.z - b.z) < b.radius, `${team} spawn inside HQ`);
}

// ------------------------------------- fjord bridges & 952 m boat-lane
assert.equal(c.crossings.length, 6, 'all 6 fjord crossings');
assert.deepEqual(c.crossings.map(x => [x.id, x.kind, x.x, x.z, x.width]),
  plan.crossings.map(x => [x.id, x.kind, x.x, x.z, x.width]));
for (const x of c.crossings) {
  assert.equal(x.kind, 'bridge', `${x.id} is a high-clearance bridge`);
  assert.ok(x.y >= WATER_Y + 9, `${x.id} deck stands high over the fjord (y=${x.y})`);
}
const lane = c.waterways?.find(w => w.kind === 'boat-lane');
assert.ok(lane && lane.points.length >= 115, `continuous boat-lane (${lane?.points?.length ?? 0} points)`);
const laneSpan = lane.points.at(-1)[2] - lane.points[0][2];
assert.ok(laneSpan >= 950, `boat-lane spans ${laneSpan} m (>= 950 m)`);
for (const [lx, ly, lz] of lane.points) {
  assert.equal(ly, WATER_Y + 1, `boat-lane point (${lx},${lz}) tracks water face`);
  assert.equal(fjordWaterY(lx, lz), WATER_Y, `boat-lane (${lx},${lz}) sits in open fjord water`);
}

// --------------------------------------------------- fleet (27 hulls)
const fleet = c.vehicleSpawns;
assert.equal(fleet.length, 27, `Ironfjord fields 27 hulls (got ${fleet.length})`);
const expected = [
  ...['alpha', 'bravo'].flatMap(team => ['jeep', 'tank', 'helicopter', 'transport', 'plane', 'jeep_at', 'aa', 'artillery']
    .map(type => [`${team}-${type}`, team, type, undefined])),
  ['alpha-boat-north', 'alpha', 'boat', undefined], ['alpha-boat-south', 'alpha', 'boat', undefined],
  ['bravo-boat-north', 'bravo', 'boat', undefined], ['bravo-boat-south', 'bravo', 'boat', undefined],
  ['flag-A-jeep', 'alpha', 'jeep', 'A'], ['flag-B-jeep', 'alpha', 'jeep', 'B'],
  ['flag-C-jeep_at', null, 'jeep_at', 'C'], ['flag-D-tank', null, 'tank', 'D'], ['flag-E-jeep_at', null, 'jeep_at', 'E'],
  ['flag-F-jeep', 'bravo', 'jeep', 'F'], ['flag-G-jeep', 'bravo', 'jeep', 'G'],
];
assert.deepEqual(fleet.map(v => [v.id, v.team, v.type, v.flag]).sort(), expected.sort());
for (const v of fleet) {
  assert.ok(VEHICLE_TYPE_IDS.includes(v.type));
  if (v.type === 'boat') {
    assert.equal(v.y, boatY(v.x, v.z), `${v.id} floats at boat draft`);
    assert.equal(fjordWaterY(v.x, v.z), WATER_Y, `${v.id} sits in fjord water`);
  } else {
    assert.equal(v.y, feetY(v.x, v.z), `${v.id} rests on terrain`);
    assert.ok(fjordDrivable(v.x, v.z) || v.type === 'helicopter' || v.type === 'transport', `${v.id} pad is drivable ground`);
  }
  if (v.flag) {
    const f = flag(v.flag);
    assert.ok(Math.hypot(v.x - f.x, v.z - f.z) <= f.radius + 45, `${v.id} pad belongs to flag ${v.flag}`);
  }
}
for (const id of ['flag-C-jeep_at', 'flag-D-tank', 'flag-E-jeep_at']) {
  const pad = fleet.find(v => v.id === id);
  assert.ok(pad.x < 512 && pad.altX > 512, `${id}: west pad for alpha, east alt pad for bravo`);
  assert.equal(pad.altY, feetY(pad.altX, pad.altZ));
}
for (const type of ['jeep', 'tank', 'helicopter', 'transport', 'plane', 'jeep_at', 'aa', 'artillery']) {
  const a = fleet.find(v => v.id === `alpha-${type}`), b = fleet.find(v => v.id === `bravo-${type}`);
  assert.ok(Math.abs(a.x + b.x - 1024) < 1e-9 && Math.abs(a.z + b.z - 1024) < 1e-9, `${type} HQ pads are point-mirrored`);
}
assert.deepEqual(c.airfields.map(a => a.team), ['alpha', 'bravo']);

// ------------------------------------------------ all 17 roads drivable
assert.equal(c.roads.length, 17, '17 connected roads');
assert.equal(c.roads.find(r => r.id === 'axis')?.kind, 'paved');
for (const r of c.roads) {
  let samples = 0, drivable = 0, worstStep = 0, prev = null;
  for (let i = 1; i < r.points.length; i++) {
    const [x0, , z0] = r.points[i - 1], [x1, , z1] = r.points[i];
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 2));
    for (let k = 0; k <= n; k++) {
      const x = x0 + (x1 - x0) * k / n, z = z0 + (z1 - z0) * k / n;
      samples++;
      if (fjordDrivable(x, z)) drivable++;
      const y = fjordTopY(x, z);
      if (prev != null && !c.crossings.some(q => Math.hypot(q.x - x, q.z - z) < 34)) {
        worstStep = Math.max(worstStep, Math.abs(y - prev));
      }
      prev = y;
    }
  }
  assert.ok(drivable / samples >= 0.9, `${r.id} is drivable (${(100 * drivable / samples).toFixed(0)}%)`);
  assert.ok(worstStep <= 2, `${r.id} never climbs a cliff (worst step ${worstStep} m per 2 m)`);
}

// ------------------------------------------ landmarks and 6 named places
const ids = new Set(meta.landmarks.map(l => l.id));
for (const f of c.flags) assert.ok(ids.has(f.id), `landmarks include flag ${f.id}`);
for (const id of [
  'nordhavn-gantry-crane', 'solberg-stave-church', 'valkyrie-viaduct-arch', 'bastion-keep-tower',
  'glacier-hydro-intake', 'frostpeak-dome', 'borealis-chimney-west', 'borealis-chimney-east',
  'warden-depot', 'skald-crossing', 'rime-quarry', 'krag-depot', 'avalanche-gallery', 'pylon-ridge',
]) assert.ok(ids.has(id), `landmarks include ${id}`);
const places = meta.landmarks.filter(l => l.kind === 'place');
assert.equal(places.length, 6, '6 named non-flag places');
for (const p of places) {
  assert.ok(typeof p.name === 'string' && p.name.length > 3);
  assert.equal(fjordWaterY(p.x, p.z), 0, `place ${p.id} is on dry ground`);
}
for (const l of meta.landmarks) assert.ok([l.x, l.y, l.z].every(Number.isFinite), l.id);

// ------------------------------------ every y within the spawn bounds
const ys = [];
(function walk(value) {
  if (Array.isArray(value)) value.forEach(walk);
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) {
    if (k === 'y' || k === 'altY') ys.push(v);
    walk(v);
  }
})(meta);
assert.ok(ys.length > 300 && ys.every(y => Number.isFinite(y) && y >= meta.spawnBounds.minY && y <= meta.spawnBounds.maxY));

// ------------------------------------------------------- the voxel world
const world = createMapState('fjord');
assert.strictEqual(world.meta, meta);
const solid = (x, y, z) => isSolidBlock(world.getBlock(x, y, z));
const fluid = (x, y, z) => FLUID_BLOCKS.has(world.getBlock(x, y, z));

// Spawns: dry, solid below, non-colliding, 3-block headroom.
const standable = [...meta.spawns.fun, ...c.flags.flatMap(f => f.spawns), ...c.bases.alpha.spawns, ...c.bases.bravo.spawns];
for (const p of standable) {
  assert.ok(solidBelow(solid, p.x, p.y, p.z) && !boxCollides(solid, p.x, p.y, p.z), `spawn ${p.x},${p.y},${p.z} is standable`);
  const [ix, iy, iz] = [Math.floor(p.x), Math.floor(p.y), Math.floor(p.z)];
  assert.ok(!fluid(ix, iy, iz) && !fluid(ix, iy - 1, iz), `spawn ${p.x},${p.z} is dry`);
  for (let dy = 0; dy < 3; dy++) assert.ok(!solid(ix, iy + dy, iz), `spawn ${p.x},${p.z} has headroom`);
}
// Supply caches: solid dry 3x3 floor and 3-block headroom.
for (const f of c.flags) {
  const { x, y, z } = f.cache;
  const floor = Math.floor(y) - 1, ix = Math.floor(x), iz = Math.floor(z);
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
    assert.ok(solid(ix + dx, floor, iz + dz), `flag ${f.id} cache floor (${dx},${dz}) solid`);
    for (let dy = 1; dy <= 3; dy++) {
      assert.ok(!solid(ix + dx, floor + dy, iz + dz) && !fluid(ix + dx, floor + dy, iz + dz),
        `flag ${f.id} cache headroom (${dx},${dy},${dz}) clear & dry`);
    }
  }
}
// Vehicle pads & boat moorings in the real voxels.
for (const v of fleet) {
  const [ix, iy, iz] = [Math.floor(v.x), Math.floor(v.y), Math.floor(v.z)];
  if (v.type === 'boat') {
    assert.equal(world.getBlock(ix, WATER_Y, iz), MC_WATER, `${v.id} moored in water`);
    assert.ok(!solid(ix, WATER_Y + 1, iz) && !solid(ix, WATER_Y + 2, iz) && !solid(ix, WATER_Y + 3, iz), `${v.id} has open sky above water`);
  } else {
    assert.ok(solid(ix, iy - 1, iz) && !solid(ix, iy, iz) && !solid(ix, iy + 1, iz), `${v.id} pad is clear in the voxels`);
  }
}
// All 6 bridges: solid drivable deck with headroom AND >= 6 m boat clearance over the boat-lane.
for (const br of c.crossings) {
  const bx = Math.floor(br.x), bz = Math.floor(br.z), deckY = Math.floor(br.y) - 1;
  assert.ok(solid(bx, deckY, bz) && !solid(bx, deckY + 1, bz) && !solid(bx, deckY + 2, bz), `${br.id} deck solid with open air above`);
  assert.equal(world.getBlock(bx, WATER_Y, bz), MC_WATER, `${br.id} spans open fjord water`);
  for (let y = WATER_Y + 1; y <= WATER_Y + 6; y++) {
    assert.ok(!solid(bx, y, bz), `${br.id} keeps boat clearance at y=${y}`);
  }
}
// Continuous 952 m boat-lane: water depth >= 5 m and vertical boat clearance >= 6 m at every waypoint.
for (const [lx, , lz] of lane.points) {
  const ix = Math.floor(lx), iz = Math.floor(lz);
  for (let y = WATER_Y - 4; y <= WATER_Y; y++) {
    assert.equal(world.getBlock(ix, y, iz), MC_WATER, `boat-lane (${ix},${iz}) water column clear at y=${y}`);
  }
  for (let y = WATER_Y + 1; y <= WATER_Y + 6; y++) {
    assert.ok(!solid(ix, y, iz), `boat-lane (${ix},${iz}) overhead clear at y=${y}`);
  }
}
assert.equal(world.getBlock(0, 0, 0), BEDROCK);

// V4 serialization round-trip.
const serialized = world.serializeWorld();
assert.equal(serialized[2], MAP_SHAPED_VERSION, 'Ironfjord ships as VB v4 shaped world');
assert.ok(world.shapeCount > 0, `Ironfjord has shaped cells (${world.shapeCount})`);
assert.ok(serialized.length <= MAP_CACHE_BYTE_BUDGET, `payload ${serialized.length} B fits ${MAP_CACHE_BYTE_BUDGET} B budget`);
const decoded = createMapState('fjord', serialized);
assert.deepEqual(decoded.serializeWorld(), serialized, 'exact V4 round trip');

// -------------------- browser map cache: all 3 battlefields stay cached
{
  const cache = new MapCache({ storage: null });
  const frontierPrint = cache.remember(createMapState('frontier').mapFrame());
  const redrockPrint = cache.remember(createMapState('redrock').mapFrame());
  const fjordPrint = cache.remember(world.mapFrame());
  assert.ok(frontierPrint && redrockPrint && fjordPrint && new Set([frontierPrint, redrockPrint, fjordPrint]).size === 3);
  assert.equal(cache.stats.evicted, 0, `all 3 battlefields fit ${MAP_CACHE_BYTE_BUDGET} B cache with 0 evictions`);
}

// -------------------- SupportField 0 pins / 0 creaks & framed GLASS checkWindow
{
  const structEvents = [];
  const engine = new GameEngine({
    world: createMapState('fjord'), mode: 'conquest', mapMeta: meta,
    broadcast: s => { for (const e of s.events ?? []) structEvents.push(e); },
  });
  try {
    assert.ok(engine.structure.active, 'structural integrity is on by default');
    assert.equal(engine.structure.field.base.pins, 0, `Ironfjord has 0 SupportField pins (got ${engine.structure.field.base.pins})`);
    for (let i = 0; i < 30; i++) engine.step(TICK_MS);
    const creaks = structEvents.filter(e => STRUCTURE_EVENT_KINDS.includes(e.kind));
    assert.equal(creaks.length, 0, `nothing creaks or collapses at load (${creaks.length} events)`);
    assert.ok(engine.world.matchesTemplate() && engine.world.mutationCount === 0, 'load leaves template voxels untouched');

    // Framed GLASS checkWindow parity (tools/voxel-damage-live-test.mjs).
    const { world: w, contexts: { combat: ctx } } = engine;
    const { sx, sz } = w.dimensions;
    let checkedWindow = false;
    for (const [i, shape] of w.shapeEntries()) {
      const cx = i % sx, cz = Math.floor(i / sx) % sz, cy = Math.floor(i / (sx * sz));
      const type = w.getBlock(cx, cy, cz), frame = shape.material;
      if (!isGlassMaterial(type) || isGlassMaterial(frame)) continue;
      const sub = idx => [idx % shape.res, Math.floor(idx / shape.res) % shape.res, Math.floor(idx / (shape.res * shape.res))];
      const pane = { sub: sub(shape.cells.indexOf(type)), mat: type, d: [1, 0, 0] };
      const mullion = { sub: sub(shape.cells.indexOf(frame)), mat: frame, d: [1, 0, 0] };
      assert.equal(cellMaxHp(cx, cy, cz, type, ctx), BLOCK_HP[frame]);
      damageBlock(cx, cy, cz, type, 1, ctx, 'frame', mullion);
      damageBlock(cx, cy, cz, type, 1, ctx, 'pane', pane);
      assert.equal(contactHp(cx, cy, cz, type, type, ctx), BLOCK_HP[type] - 1);
      assert.equal(contactHp(cx, cy, cz, type, frame, ctx), BLOCK_HP[frame] - 1);
      damageBlock(cx, cy, cz, type, BLOCK_HP[type] - 1, ctx, 'pane', pane);
      assert.equal(w.getBlock(cx, cy, cz), frame, 'shattered framed GLASS leaves the frame');
      assert.equal(w.shapeAt(cx, cy, cz).count, shape.cells.filter(v => v && !isGlassMaterial(v)).length);
      assert.equal(engine.blockHp.get(`${cx},${cy},${cz}`), BLOCK_HP[frame] - 1);
      assert.equal(engine.blockGlass.has(`${cx},${cy},${cz}`), false);
      checkedWindow = true;
      break;
    }
    assert.ok(checkedWindow, 'Ironfjord contains at least one shaped framed GLASS window');
  } finally {
    engine.stop();
  }
}

// ------------------------------------------- presentation, capture & audio
assert.equal(MAP_PREVIEWS.fjord, './assets/maps/fjord.jpg');
assert.match(MAP_LABELS.fjord, /IRONFJORD/);
assert.equal(OVERVIEW_URLS.fjord, './assets/maps/fjord-overview.png');
const overview = findMapCaptureShot('fjord', 'overview');
assert.ok(overview?.kind === 'orthographic' && overview.scale === 1024, 'overview frames 1024 m extent');
const fjordShots = MAP_CAPTURE_SHOTS.filter(s => s.map === 'fjord');
assert.ok(fjordShots.length >= 20, `Ironfjord exposes ${fjordShots.length} capture shots (>= 20)`);
for (const authored of fjordShots) {
  assert.equal(authored.mode, 'conquest', `${authored.id} uses conquest layers`);
  if (authored.kind === 'orthographic' || authored.airspace) continue;
  const resolved = resolveMapCaptureShot(authored, { meta });
  const [x, y, z] = resolved.position;
  assert.ok(y >= fjordCaptureSurface(x, z) + 1.5, `capture ${authored.id} stands above ground/water (${y} over ${fjordCaptureSurface(x, z)})`);
}
const closeShots = fjordShots.filter(s => s.id.endsWith('-close'));
for (const f of plan.flags) {
  assert.equal(closeShots.filter(({ position }) => Math.hypot(position[0] - f.x, position[2] - f.z) <= f.radius + 12).length, 1,
    `flag ${f.id} has one close shot`);
}
assert.equal(resolveWeather(meta), c.weather);
const atmosphere = mapAtmosphere('fjord', { weather: c.weather });
assert.equal(atmosphere.backdrop.apron.colors.length, Object.keys(APRON_KIND).length, 'one apron colour per APRON_KIND');
{
  const sites = soundscapeSites('fjord');
  assert.strictEqual(sites.plan, plan, 'soundscape places its zones from FJORD_PLAN');
  assert.ok([...sites.birds, sites.bell, sites.industrial].every(id => plan.flags.some(f => f.id === id)));
  assert.notStrictEqual(soundscapeSites('frontier'), sites);
}

// --------------------------------------------- deploy on the real map
const EPOCH = 1_800_000_000_000;
const atEpoch = build => { const real = Date.now; Date.now = () => EPOCH; try { return build(); } finally { Date.now = real; } };
{
  const game = atEpoch(() => new GameEngine({ mode: 'conquest', world: createMapState('fjord'), mapMeta: meta, broadcast: () => {} }));
  try {
    game.addClient('p1', 'p1'); game.addClient('p2', 'p2');
    const a = game.entities.get('p1'), b = game.entities.get('p2');
    assert.deepEqual([a.team, b.team], ['alpha', 'bravo']);
    const policy = game.mode.policy;
    const optionsOf = p => policy.conquestView().deployOptions(p).filter(o => o.ok).map(o => o.spawn);
    assert.deepEqual(optionsOf(a).filter(s => !s.startsWith('vehicle:')).sort(), ['flag:A', 'flag:B', 'hq'], 'alpha deploys at HQ, A and B');
    assert.deepEqual(optionsOf(b).filter(s => !s.startsWith('vehicle:')).sort(), ['flag:F', 'flag:G', 'hq'], 'bravo deploys at HQ, F and G');
    for (const p of [a, b]) {
      const hq = c.bases[p.team];
      assert.ok(Math.hypot(p.x - hq.x, p.z - hq.z) < hq.radius, `${p.team} round start spawns at its HQ`);
    }
    game.killPlayer(a, b, 'rifle', false);
    assert.equal(game.mode.conquestIntent(a, { type: 'deploy', spawn: 'flag:F', kit: 'assault', variant: 0 }), false, 'enemy flag refused');
    assert.equal(game.mode.conquestIntent(a, { type: 'deploy', spawn: 'flag:B', kit: 'engineer', variant: 0 }), true);
    for (let t = 0; t < CONQUEST_RULES.respawnMs + 400; t += TICK_MS) game.step(TICK_MS);
    assert.equal(a.state, 'alive');
    const fb = flag('B');
    assert.ok(Math.hypot(a.x - fb.x, a.z - fb.z) <= fb.radius + 32, 'deployed at Solberg Village');
    assert.ok(solidBelow(solid, a.x, a.y, a.z) && !boxCollides(solid, a.x, a.y, a.z), 'the B deploy cell is standable');
  } finally {
    game.stop();
  }
}

// ----------------------------------------- 16-bot match smoke (60 s)
{
  Math.random = mulberry32(7);
  const events = [];
  const game = atEpoch(() => new GameEngine({
    mode: 'conquest', world: createMapState('fjord'), mapMeta: meta,
    broadcast: snap => { for (const e of snap.events ?? []) events.push(e); },
  }));
  const bots = attachBots(game, 16, { difficulties: new Map(Array.from({ length: 16 }, (_, i) => [`bot-${i}`, 'normal'])) });
  try {
    const owners0 = game.mode.policy.flags.map(f => f.owner);
    const seconds = 60, last = new Map();
    let stuck = 0, samples = 0, seated = 0;
    for (let tick = 0; tick < seconds * 1000 / TICK_MS; tick++) {
      game.step(TICK_MS);
      if (tick % Math.round(1000 / TICK_MS)) continue;
      for (const p of game.entities.values()) {
        if (p.state !== 'alive') { last.delete(p.id); continue; }
        samples++;
        if (p.vehicleId) { seated++; continue; }
        const prev = last.get(p.id);
        if (prev && Math.hypot(p.x - prev.x, p.z - prev.z) < 0.25 && p.y < WATER_Y + 1) stuck++;
        last.set(p.id, { x: p.x, z: p.z });
      }
    }
    const owners = game.mode.policy.flags.map(f => f.owner);
    const captures = events.filter(e => e.kind === 'flag_captured' || e.kind === 'capture' || e.kind === 'flag_neutralized').length;
    const kills = events.filter(e => e.kind === 'kill').length;
    const drowned = events.filter(e => e.kind === 'kill' && e.w === 'water').length;
    const contested = game.mode.policy.flags.some((f, i) => f.owner !== owners0[i] || f.control !== (owners0[i] === 'alpha' ? 1 : owners0[i] === 'bravo' ? -1 : 0));
    assert.ok(contested || captures > 0, `bots move the flags (${owners0.map(o => o?.[0] ?? '-').join('')} -> ${owners.map(o => o?.[0] ?? '-').join('')})`);
    assert.ok(kills >= 1, `bots fight (${kills} kills)`);
    assert.ok(drowned <= 3, `bots do not drown in the fjord (${drowned})`);
    assert.ok(seated / samples > 0.05, `bots crew the fleet (${(100 * seated / samples).toFixed(0)}% seated)`);
    assert.ok(stuck / samples < 0.05, `no bots wedged on the fjord shore (${stuck}/${samples})`);
    console.log(`Ironfjord bot smoke: ${kills} kills, flags ${owners.map(o => o?.[0] ?? '-').join('')}, ${(100 * seated / samples).toFixed(0)}% seated`);
  } finally {
    bots.dispose?.();
    game.stop();
  }
}

console.log(`Ironfjord map passed: ${(performance.now() - started).toFixed(0)}ms, ${serialized.byteLength} serialized bytes, ${world.shapeCount} shaped cells, ${ys.length} terrain y values.`);
