// Idle vehicle geometry prebuild (voxel-model/prewarm.js, plan D4): order (intact for every team,
// then wrecks, then fragments), slices, prioritize below 30 % hp, abort on leaving the match, and
// that a destruction before or after the prebuild uses the very same cached geometry object.
// Prints the per-slice and total cost of all Conquest types (both teams, every variant).
import assert from 'node:assert/strict';
import { VehicleView, VEHICLE_VIEW } from '../public/js/engine/vehicle-view.js';
import { partGeometry, clearVehicleGeometryCache, vehicleGeometryCacheSize } from '../public/js/vehicles/voxel-model/assemble.js';
import { prewarmVehicleGeometry, prioritize, vehiclePrewarmStats, PREWARM_DEFAULTS } from '../public/js/vehicles/voxel-model/prewarm.js';
import { createVehicleFragments } from '../public/js/vehicles/vehicle-fragments.js';
import { vehicleGeometryKey } from '../public/js/vehicles/voxel-model/geometry-profile.js';
import { vehicleDef } from '../shared/vehicle-defs.js';

globalThis.document ??= { createElement: () => ({ getContext: () => new Proxy({ measureText: () => ({ width: 60 }) }, { get: (o, k) => o[k] ?? (() => {}) }) }) };

let checks = 0;
const check = (fn) => { fn(); checks++; };
const TYPES = ['jeep', 'jeep_at', 'tank', 'aa', 'artillery', 'helicopter', 'transport', 'plane', 'boat', 'mortar', 'fpv'];
const row = (type, id = type, extra = {}) => ({ id, type, team: 'alpha', x: 0, y: 10, z: 0, yaw: 0, hp: vehicleDef(type).hp, seatOccupants: {}, ...extra });
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
/** A yieldControl the test opens one slice at a time. */
function gate() {
  const waiting = [];
  return { yieldControl: () => new Promise(resolve => waiting.push(resolve)),
    async step(n = 1) { for (let i = 0; i < n; i++) { while (!waiting.length) await tick(); waiting.shift()(null); await tick(); } },
    async drain() { for (let i = 0; i < 100000; i++) { await tick(); if (!waiting.length) { await tick(); if (!waiting.length) return; } waiting.shift()(null); } } };
}
const wreckGeometries = model => model.kit.parts.filter(entry => entry.mesh && entry.fragmentTags.length).map(entry => entry.mesh.geometry);

// 1. Prebuild, then destroy: the destruction meshes nothing and swaps in the prebuilt objects.
{
  clearVehicleGeometryCache();
  const view = new VehicleView();
  view.sync([row('jeep'), row('tank', 'tank', { team: 'bravo' })], [], { id: 'me', team: 'alpha' });
  const before = vehicleGeometryCacheSize();
  const order = [];
  const stats = await view.prewarmGeometry(null, { yieldControl: async () => { const s = vehiclePrewarmStats(); if (s?.next) order.push(s.next.split('|')[2]); return null; }, sliceMs: 0.001 });
  check(() => assert.ok(stats?.done && !stats.aborted && stats.built > 0 && stats.pending === 0, 'the prebuild finishes'));
  check(() => assert.deepEqual(stats.types, ['jeep', 'tank'], 'types come from the hulls on the map'));
  check(() => assert.equal(stats.discoveryMs, 0, 'live hulls supply the part list: no model is built for it'));
  const firstOf = phase => order.indexOf(phase), lastOf = phase => order.lastIndexOf(phase);
  check(() => assert.ok(lastOf('intact') < firstOf('wreck') && lastOf('wreck') < firstOf('frag'), `intact, then wreck, then fragments (${[...new Set(order)]})`));
  check(() => assert.ok(stats.built > 0 && vehicleGeometryCacheSize() === before + stats.built, 'every prebuilt entry lands in the shared cache'));
  check(() => assert.equal(view.prewarmStarted, true));
  check(() => assert.equal(view.prewarmStats.done, true, 'window.__vb.stats.vehiclePrewarm reads this'));
  const tank = view.items.get('tank').model, jeep = view.items.get('jeep').model;
  // Both teams of each type are prebuilt: a pad capture repaints without meshing.
  const size = vehicleGeometryCacheSize();
  for (const entry of tank.kit.parts) partGeometry('tank', 'alpha', entry.part, 'intact');
  for (const entry of jeep.kit.parts) partGeometry('jeep', 'bravo', entry.part, 'intact');
  check(() => assert.equal(vehicleGeometryCacheSize(), size, 'the other team is prebuilt'));
  const cachedWreck = tank.kit.parts.filter(entry => entry.mesh && entry.fragmentTags.length)
    .map(entry => partGeometry('tank', 'bravo', entry.part, 'wreck').opaque);
  tank.setWreck(true);
  const pieces = createVehicleFragments(tank);
  check(() => assert.equal(vehicleGeometryCacheSize(), size, 'the destruction frame meshes nothing'));
  check(() => assert.ok(pieces.length > 0 && pieces.every(piece => piece.geometry.userData.cached), 'fragments use cached geometry'));
  const live = wreckGeometries(tank);
  check(() => assert.ok(live.length > 0 && live.every((geometry, i) => cachedWreck[i] == null || geometry === cachedWreck[i]), 'the wreck swaps in the prebuilt objects'));
  view.dispose();
}

// 2. Destroy before the prebuild reaches the hull: today's synchronous path builds it, the
// prebuild finds that entry and keeps the same object.
{
  clearVehicleGeometryCache();
  const view = new VehicleView(), g = gate();
  view.sync([row('jeep'), row('tank')], [], { id: 'me', team: 'alpha' });
  const done = view.prewarmGeometry(null, { yieldControl: g.yieldControl });
  await g.step(1);
  const tank = view.items.get('tank').model;
  tank.setWreck(true);
  createVehicleFragments(tank);
  const lazy = wreckGeometries(tank);
  const fragments = tank.fragmentSources().map(source => tank.fragmentGeometry(source).opaque);
  const sizeAfterLazy = vehicleGeometryCacheSize();
  await g.drain();
  const stats = await done;
  check(() => assert.ok(stats.done, 'the prebuild still finishes'));
  const again = tank.kit.parts.filter(entry => entry.mesh && entry.fragmentTags.length).map(entry => partGeometry('tank', 'alpha', entry.part, 'wreck').opaque);
  check(() => assert.ok(lazy.every((geometry, i) => again[i] == null || geometry === again[i]), 'the lazily built wreck is the object the prebuild left in the cache'));
  check(() => assert.ok(tank.fragmentSources().every((source, i) => tank.fragmentGeometry(source).opaque === fragments[i]), 'and so are the fragments'));
  check(() => assert.ok(vehicleGeometryCacheSize() > sizeAfterLazy, 'the prebuild went on with the rest'));
  tank.setWreck(false);
  view.dispose();
}

// 3. Below 30 % hp a hull's wreck and fragments jump the queue; walkers are left alone.
{
  clearVehicleGeometryCache();
  const view = new VehicleView(), g = gate();
  view.sync([row('jeep'), row('helicopter'), row('tank', 'tank', { team: 'bravo' })], [], { id: 'me', team: 'alpha' });
  const done = view.prewarmGeometry([...TYPES.slice(0, 3), 'titan_ronin'], { yieldControl: g.yieldControl, sliceMs: 0.001 });
  check(() => assert.ok(!view.prewarmStats.types.includes('titan_ronin'), 'walkers keep their own presentation'));
  check(() => assert.ok(['discover', 'intact'].includes(vehiclePrewarmStats().next.split('|')[2]), 'intact geometry first'));
  view.sync([row('jeep'), row('helicopter'), row('tank', 'tank', { team: 'bravo', hp: vehicleDef('tank').hp * (VEHICLE_VIEW.prewarmPriorityHp - 0.05) })], [], { id: 'me', team: 'alpha' });
  check(() => assert.equal(vehiclePrewarmStats().next, 'tank|bravo|wreck', 'the badly hit tank is next'));
  check(() => assert.equal(vehiclePrewarmStats().prioritized, 1));
  check(() => assert.equal(prioritize('nonexistent', 'alpha'), false));
  // A deployed kind that shows up later joins the running prebuild.
  view.sync([row('jeep'), row('helicopter'), row('tank', 'tank', { team: 'bravo' }), row('mortar')], [], { id: 'me', team: 'alpha' });
  check(() => assert.ok(view.prewarmStats.types.includes('mortar'), 'a new kind joins'));
  await g.step(3);
  // Leaving the match stops it at the next slice.
  view.dispose();
  await g.step(1);
  const stats = await done;
  check(() => assert.ok(stats.aborted && !stats.done && stats.pending > 0, 'disposing the view aborts the prebuild'));
  // A new view's prebuild starts fresh instead of joining the dead job.
  const next = new VehicleView();
  next.sync([row('boat')], [], { id: 'me', team: 'alpha' });
  const fresh = await next.prewarmGeometry();
  check(() => assert.ok(fresh.done && fresh.types.join() === 'boat', 'a new match starts its own prebuild'));
  next.dispose();
}

// 4. Every Conquest type, both teams, every variant: per-slice and total cost (one live hull each).
{
  clearVehicleGeometryCache();
  const view = new VehicleView();
  const t0 = performance.now();
  view.sync(TYPES.map((type, i) => row(type, type, { x: i * 20 })), [], { id: 'me', team: 'alpha' });
  const intactMs = performance.now() - t0;
  const stats = await view.prewarmGeometry();
  check(() => assert.ok(stats.done && stats.pending === 0));
  check(() => assert.deepEqual([...stats.types].sort(), [...TYPES].sort()));
  // The slice budget is a soft one (the next unit's cost is estimated); one unit is the floor.
  check(() => assert.ok(stats.maxSliceMs <= PREWARM_DEFAULTS.sliceMs + stats.maxUnitMs, `slice ${stats.maxSliceMs} ms`));
  console.log(`prewarm all types (profile ${vehicleGeometryKey()}): live hulls ${intactMs.toFixed(1)} ms, prebuild ${stats.built} entries in ${stats.units} units,`
    + ` ${stats.slices} slices, work ${stats.workMs} ms, max slice ${stats.maxSliceMs} ms, max unit ${stats.maxUnitMs} ms (${stats.maxUnit}), wall ${stats.wallMs} ms`);
  if (process.env.PREWARM_STRICT === '1') check(() => assert.ok(stats.maxSliceMs <= PREWARM_DEFAULTS.sliceMs, `max slice ${stats.maxSliceMs} ms > ${PREWARM_DEFAULTS.sliceMs}`));
  // Titanfall still frees its own kinds; the prebuilt Conquest geometry stays.
  const size = vehicleGeometryCacheSize();
  clearVehicleGeometryCache(type => type.startsWith('titan_'));
  check(() => assert.equal(vehicleGeometryCacheSize(), size));
  clearVehicleGeometryCache(type => type === 'jeep');
  const jeep = view.items.get('jeep').model;
  jeep.setWreck(true);
  check(() => assert.ok(createVehicleFragments(jeep).length > 0, 'a cleared type rebuilds lazily'));
  view.dispose();
}

console.log(`vehicle prewarm test: ${checks} checks passed`);
