// Rocket artillery truck (shared/artillery-rules.js, hull `artillery`): the
// contract and defs, the truck's own drive numbers, the stowed pod raising
// before it fires, tap and hold cadence, a shared serial refill, depot service,
// HE rockets landing and the cluster carrier bursting into bomblets over the
// target, and the client's indirect-fire controls and sight read model.
//
//   node tools/conquest-artillery-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../server/game.js';
import { TICK_MS } from '../server/protocol/admission.js';
import { CONQUEST_CONTRACT_VERSION, VEHICLE_TOPOLOGY, VEHICLE_TYPE_IDS, VEHICLE_WEAPON_META, seatWeaponList, vehicleHullType } from '../shared/conquest-contract.js';
import { VEHICLE_DEFS, VEHICLE_WEAPONS } from '../shared/vehicle-defs.js';
import { ARTILLERY_RULES, CLUSTER_BEAT, indirectFireRules, artilleryRackPending, artilleryTargetRefusal, artilleryFlatImpact } from '../shared/artillery-rules.js';
import { IRON_BRIDGE_RULES } from '../shared/conquest-bridge.js';
import { DEPOT_EVENT, DEPOT_SUPPORT_DAMAGE, DEPOT_SERVICE_TYPES } from '../shared/map-events/depot.js';
import { DepotController } from '../server/modes/conquest/map-events/depot.js';
import { fireMountedRay } from '../server/sim/combat.js';
import { MORTAR_RULES, mortarAim, mortarFlatRange, mortarRangeEnvelope } from '../shared/mortar-rules.js';
import { stepJeepDrive, JEEP_RULES } from '../shared/vehicle-handling/jeep.js';
import { bombletVelocities, bombletFallSeconds } from '../server/sim/cluster-fuse.js';
import { mortarSightModel } from '../public/js/ui/conquest/mortar-sight.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (a, b, message) => { assert.deepEqual(a, b, message); checks++; };
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);

// ------------------------------------------------------------ contract --
eq(CONQUEST_CONTRACT_VERSION, 17, 'contract v9 adds the rocket truck');
eq(VEHICLE_TYPE_IDS.at(-1), 'artillery', 'appended to the pad roster');
eq(vehicleHullType('artillery'), 'jeep', 'rides the jeep gear');
eq(VEHICLE_TOPOLOGY.artillery.map(s => [s.id, s.role, s.drives, s.exposed]),
  [['driver', 'driver', true, false], ['launcher', 'gunner', false, false], ['top-gunner', 'gunner', false, true]]);
eq(seatWeaponList('artillery', 'launcher').map(w => w.weapon), ['artyRocket', 'artyCluster']);
eq([VEHICLE_WEAPON_META.artyRocket.speed, VEHICLE_WEAPON_META.artyRocket.gravity],
  [VEHICLE_WEAPON_META.artyCluster.speed, VEHICLE_WEAPON_META.artyCluster.gravity], 'both stores fly one arc');
const def = VEHICLE_DEFS.artillery;
ok(def.handling === 'wheeled' && def.hp === 520 && !def.openCrew && def.mounts.pod.stow === true, 'a closed wheeled hull with a stowing pod');
ok(indirectFireRules('artillery', 'launcher') === ARTILLERY_RULES && !indirectFireRules('artillery', 'driver')
  && indirectFireRules('mortar', 'operator').minPitch === MORTAR_RULES.minPitch, 'indirect-fire seats');
{
  const band = mortarRangeEnvelope(ARTILLERY_RULES);
  ok(band.min > 120 && band.min < 150 && band.max > 390 && band.max < 410, `range band ${band.min.toFixed(0)}..${band.max.toFixed(0)} m`);
}

// ---------------------------------------------------------------- drive --
{
  const truck = { speed: 0, yaw: 0 }, jeep = { speed: 0, yaw: 0 };
  for (let i = 0; i < 20 * 30; i++) { stepJeepDrive(truck, { throttle: 1 }, 1 / 30, null, def.rules); stepJeepDrive(jeep, { throttle: 1 }, 1 / 30); }
  ok(Math.abs(truck.speed - def.rules.speed) < 0.01 && Math.abs(jeep.speed - JEEP_RULES.speed) < 0.01 && truck.speed < jeep.speed,
    `the truck tops out at ${truck.speed.toFixed(1)} m/s, under the jeep`);
}

// -------------------------------------------------------------- cluster --
{
  const c = VEHICLE_WEAPONS.artyCluster.cluster, g = VEHICLE_WEAPONS.artyBomblet.gravity;
  const fall = bombletFallSeconds(c.height, c.sink, g), carrier = [35, -45, 0];
  const out = bombletVelocities(carrier, c.height, c, g);
  eq(out.length, c.count);
  // The pattern's centre lands where the carrier was heading.
  const cx = out.reduce((sum, v) => sum + v[0], 0) / out.length * fall, expected = carrier[0] * c.height / -carrier[1];
  ok(Math.abs(cx - expected) < 3, `pattern centre ${cx.toFixed(1)} m ahead, carrier impact ${expected.toFixed(1)} m`);
  const reach = Math.max(...out.map(v => Math.hypot(v[0] * fall - expected, v[2] * fall)));
  ok(reach > 10 && reach < 22, `bomblets cover ${reach.toFixed(1)} m around it`);
}

// ---------------------------------------------------------- server rig --
const frames = [], dimensions = { sx: 768, sy: 96, sz: 768 };
const world = { dimensions, getBlock: (x, y, z) => y === 0 ? 3 : 0, setBlock() { return true; }, findSpawns: () => [{ x: 20, y: 1, z: 20 }] };
const game = new GameEngine({ mode: 'conquest', world, broadcast: frame => frames.push(frame),
  mapMeta: { id: 'frontier', dimensions, spawns: { conquest: { alpha: [{ x: 20, y: 1, z: 20 }], bravo: [{ x: 30, y: 1, z: 20 }] } },
    conquest: { flags: [], bases: {}, vehicleSpawns: [{ id: 'truck', type: 'artillery', team: 'alpha', x: 380.5, y: 1, z: 600.5, yaw: 0 }] } } });
const join = (id, team, at) => {
  game.addClient(id, id);
  const p = game.entities.get(id);
  game.mode.policy.setLobbyTeam(p, team);
  Object.assign(p, { x: at[0], y: at[1], z: at[2], yaw: 0, grounded: true, hp: 100, armor: 0, spawnProtectedUntil: 0, input: { keys: {}, yaw: 0, pitch: 0 } });
  return p;
};
const step = (n = 1) => { for (let i = 0; i < n; i++) game.step(TICK_MS); };
const events = () => frames.flatMap(f => f.events || []);
const vehicles = game.vehicles;
const op = join('op', 'alpha', [380.5, 1, 603]);
step();
const truck = [...vehicles.vehicles.values()].find(v => v.type === 'artillery');
ok(truck, 'the truck stands on its pad');
const pod = () => vehicles.mounts.state(truck, 'pod');
const podRow = () => vehicles.row(truck, vehicles.nowMs()).mounts[def.mounts.pod.index];
const select = index => vehicles.action(op, { type: 'weapon', index });
ok(Math.abs(pod().pitch) < 0.01, 'unmanned: the pod lies flat');
ok(vehicles.enter(op, truck.id, 'launcher'), 'the operator takes the launcher seat');
const target = [380.5, 1, 600.5 - 260];
const aim = mortarAim(truck, def.mounts.pod, target, ARTILLERY_RULES);
ok(Number.isFinite(aim.pitch) && aim.pitch >= ARTILLERY_RULES.minPitch && aim.pitch <= ARTILLERY_RULES.maxPitch, 'a 260 m target is inside the band');
op.input = { keys: {}, yaw: aim.yaw, pitch: aim.pitch, wantFire: true };
step(2);
ok(pod().ammo === 6 && pod().pitch < ARTILLERY_RULES.minPitch, 'no rocket leaves the pod while it is still raising');
const launches = () => events().filter(e => e.kind === 'projectileLaunch' && e.vehicleWeapon === 'artyRocket').length;
const waitFor = (test, ticks) => { for (let i = 0; i < ticks && !test(); i++) step(); return test(); };
ok(waitFor(() => pod().shots === 1, 80), 'raised and laid: the first rocket goes');
const firstAt = game.now;
ok(Math.abs(pod().pitch - aim.pitch) < 0.02, 'the pod is on the laid elevation');
op.input.wantFire = false;
eq(podRow().slice(2), [5, 0, 100], 'a tap starts the opening delay');
eq(pod().rearm, [2], 'one charge pending on a partly full rack');
for (let i = 0; i < 10; i++) {
  ok(select(1) && pod().ammo === 0 && podRow()[4] === 12, 'cluster waits for the missing charge');
  ok(select(0) && pod().ammo === 5 && podRow()[4] === 100, 'changing modes cannot bypass the opening delay');
}
step(60);
eq(podRow().slice(2), [5, 0, 0], 'another single is available during refill');
ok(select(1), 'choose cluster while waiting for the last charge');
op.input.wantFire = true;
step(59);
eq([pod().shots, pod().ammo, podRow()[4]], [1, 0, 1], 'no cluster or false READY one tick before the rack fills');
op.input.wantFire = false;
step();
eq(podRow().slice(2), [1, 0, 0], 'the last charge returns at two seconds even in cluster mode');
ok(select(0) && pod().ammo === 6 && launches() === 1, 'tap release never auto-fires');
ok(waitFor(() => !game.projectiles.active.size, 300), 'the rocket lands');
{
  const hit = events().find(e => e.kind === 'projectileExplode' && e.vehicleWeapon === 'artyRocket');
  const flight = (game.now - firstAt) / 1000;
  ok(flight > 5.7 && flight < 6.3, `HE feedback in ${flight.toFixed(2)} s`);
  const miss = flat([hit.x, hit.y, hit.z], target);
  ok(miss < 12, `the rocket lands ${miss.toFixed(1)} m from the laid target`);
}

// A hold gets an opening pause and then a fast ripple until release or depletion.
{
  const at = [];
  op.input.wantFire = true;
  for (let tick = 0; tick < 100; tick++) {
    const shots = pod().shots;
    step();
    if (pod().shots !== shots) at.push(tick);
  }
  eq(at.length, 6, 'one complete volley, no extra shots');
  for (const [i, seconds] of [0, 0.36, 0.54, 0.72, 0.90, 1.08].entries()) {
    ok(Math.abs(at[i] * TICK_MS - seconds * 1000) < TICK_MS, `held volley shot ${i + 1} at tick ${at[i]}`);
  }
  const rockets = [...game.projectiles.active.values()];
  ok(rockets.length === 6 && rockets[0].salvo && rockets.every(r => r.salvo === rockets[0].salvo), 'the volley shares one chain exclusion');
  ok(podRow()[2] === 0 && podRow()[4] > 0, 'empty HE reports time to the next charge');
  step(20);
  eq([pod().shots, pod().ammo], [7, 0], 'no early seventh round in the volley');
  op.input.wantFire = false;
  step();
  eq(pod().ammo, 1, 'first refill two seconds from the first shot');
  ok(select(1) && pod().ammo === 0 && podRow()[4] === 62, 'cluster still needs the other five');
  step(5 * 120 - 1);
  ok(select(0) && pod().ammo === 5, 'no switch exploit at the end of recharge');
  step();
  eq([pod().ammo, pod().rearm.length], [6, 0], 'full HE cycle takes twelve seconds');
  const hits = events().filter(e => e.kind === 'projectileExplode' && e.vehicleWeapon === 'artyRocket');
  ok(hits.length === 7 && hits.every(hit => hit.y < 2), 'all six follow-up shots reach the ground');
}

// Releasing halfway stops the ripple. A new press gets its own opening delay.
{
  op.input.wantFire = true;
  step(24);
  op.input.wantFire = false;
  step(20);
  eq(pod().ammo, 4, 'release after two shots preserves the other four');
  op.input.wantFire = true;
  step(18);
  op.input.wantFire = false;
  eq(pod().ammo, 3, 'a new press starts with a single shot');
  const shots = [...game.projectiles.active.values()];
  ok(shots[0].salvo === shots[1].salvo && shots[1].salvo !== shots[2].salvo, 'separate holds have distinct volley ids');
  ok(vehicles.switchSeat(op, 'driver'), 'back to driving while refilling');
  step(360);
  eq([pod().ammo, pod().pitch], [6, 0], 'a partial volley tops up unattended while the pod stows');
  ok(vehicles.switchSeat(op, 'launcher'), 'back to the launcher');
  step(90);
}

// On a full rack selection is instant. A cluster spends the whole rack.
ok(select(1) && pod().ammo === 1, 'cluster available immediately on a full rack');
op.input.wantFire = true;
step();
op.input.wantFire = false;
ok(events().some(e => e.kind === 'projectileLaunch' && e.vehicleWeapon === 'artyCluster'), 'the cluster launches on the first tick');
const clusterAt = game.now;
eq(pod().rearm, [6, 8, 10, 12, 14, 16], 'cluster reserves all six charge slots');
eq(podRow().slice(2), [0, 0, 100], 'cluster reports a full cycle');
{
  // Exercise every quantisation boundary on a copy of the running timer queue.
  const state = { ...pod(), rearm: [...pod().rearm] };
  const row = { type: truck.type, mounts: [state] };
  for (let tick = 0; tick <= 16 * 60; tick++) {
    const raw = vehicles.mounts.rows(row)[0], missing = Math.min(6, Math.ceil((16 * 60 - tick) / 120));
    assert.equal(artilleryRackPending(raw[4]), missing, `cluster row reports missing charges at tick ${tick}`);
    assert.equal(raw[2], Number(!missing), `cluster availability at tick ${tick}`);
    vehicles.mounts.tickTimers(state, TICK_MS / 1000);
  }
}
ok(select(0) && pod().ammo === 0 && podRow()[4] === 100, 'no immediate HE after cluster');
step(180);
eq(podRow().slice(2), [0, 0, 50], 'HE halfway to its first charge after cluster');
ok(select(1) && pod().ammo === 0 && podRow()[4] === 81, 'cluster still waits thirteen seconds');
ok(waitFor(() => events().some(e => e.kind === 'projectileExplode' && e.vehicleWeapon === 'artyCluster'), 900), 'the carrier opens');
{
  const burst = events().find(e => e.kind === 'projectileExplode' && e.vehicleWeapon === 'artyCluster');
  const c = VEHICLE_WEAPONS.artyCluster.cluster;
  ok(burst.burst === 1 && burst.y > 1 + c.height * 0.5 && burst.y <= 1 + c.height + 6, `it bursts ${(burst.y - 1).toFixed(1)} m over the ground`);
  eq(events().filter(e => e.kind === 'projectileLaunch' && e.vehicleWeapon === 'artyBomblet').length, c.count, 'every bomblet is thrown');
  step(240);
  const blasts = events().filter(e => e.kind === 'projectileExplode' && e.vehicleWeapon === 'artyBomblet');
  eq(blasts.length, c.count, 'every bomblet goes off on the ground');
  const far = Math.max(...blasts.map(e => flat([e.x, e.y, e.z], target)));
  ok(far < 35, `the pattern lies within ${far.toFixed(1)} m of the laid target`);
  const spread = Math.max(...blasts.map(a => Math.max(...blasts.map(b => flat([a.x, 0, a.z], [b.x, 0, b.z])))));
  ok(spread > 12, `and is ${spread.toFixed(1)} m across`);
  ok(select(0) && pod().ammo >= 1 && pod().ammo < 6, 'HE available before the next cluster');
  ok(select(1) && pod().ammo === 0, 'no second cluster until every charge is back');
  step(16 * 60 - Math.round((game.now - clusterAt) / TICK_MS) - 1);
  eq(pod().ammo, 0, 'cluster unavailable one tick before the full cycle');
  step();
  eq(pod().ammo, 1, 'cluster ready in sixteen seconds');
}

// Check the server gate while both modes are loaded. A refused shot costs nothing.
{
  const meta = game.mapMeta.conquest, bases = meta.bases;
  meta.bases = { bravo: { x: target[0], z: target[2], radius: 56 } };
  const before = pod().shots;
  op.input.wantFire = true;
  for (const mode of [0, 1]) {
    select(mode);
    vehicles.mounts.step(truck, TICK_MS / 1000);
    eq([pod().shots, pod().rearm.length], [before, 0], 'server refuses an HQ target in either mode');
    eq(vehicles.row(truck, vehicles.nowMs()).podBeat, undefined, 'a refused shot never starts a timing challenge');
  }
  op.input.wantFire = false;
  meta.bases = bases;
}

// Service counts the same physical charges in either mode, even across a swap.
{
  const depot = new DepotController({ def: DEPOT_EVENT }), serving = { carry: [] };
  const seconds = DEPOT_EVENT.tuning.service.rearmMs / 1000;
  op.input.wantFire = true;
  step();
  op.input.wantFire = false;
  step(60);
  depot._rearm(truck, serving, seconds / 2, game.now);
  eq([pod().ammo, pod().rearm.length], [0, 3], 'half a service is not enough for a cluster');
  eq(artilleryRackPending(podRow()[4]), 3, 'serviced charges also appear in the cluster row');
  ok(select(0) && pod().ammo === 3, 'three serviced HE charges survive a mode switch');
  depot._rearm(truck, serving, seconds / 2, game.now);
  eq([pod().ammo, pod().rearm.length], [6, 0], 'service removes the pending timers');
  ok(select(1) && pod().ammo === 1, 'a fully serviced rack covers either mode');

  select(0);
  op.input.wantFire = true;
  step();
  op.input.wantFire = false;
  serving.carry[def.mounts.pod.index] = 0.75;
  depot._rearm(truck, serving, 0.25, game.now);
  ok(select(1) && pod().ammo === 0 && podRow()[4] > 0, 'a depot tick cannot skip the opening delay or show a false READY');
  step(22);
  eq(podRow().slice(2), [1, 0, 0], 'the serviced charge is usable as soon as the delay ends');
}

// ------------------------------------------- hatch gunner, HQ, structures --
{
  // The exposed hatch gunner's body rises above the cab roof: a .50 from the side hits him, not the hull.
  const gunner = join('g', 'alpha', [380.5, 1, 604]), shooter = join('x', 'bravo', [360.5, 1, 600.5]);
  ok(vehicles.enter(gunner, truck.id, 'top-gunner'), 'the hatch gunner boards');
  step();
  const head = [gunner.x, truck.y + def.height + 0.25, gunner.z], from = [truck.x - 20, head[1] + 2, gunner.z];
  const d = head.map((n, i) => n - from[i]), l = Math.hypot(...d);
  const shot = fireMountedRay(shooter, from, d.map(n => n / l), VEHICLE_WEAPONS.hmg, vehicles.combatContext());
  ok(gunner.hp < 100, `the hatch gunner is hit above the armour (hp ${gunner.hp.toFixed(0)}, ${JSON.stringify(shot?.hit ?? null).slice(0, 60)})`);
  // No fire into an HQ circle; structure tables know the stores.
  const meta = { bases: { bravo: { x: 100, z: 100, radius: 56 } } };
  eq([artilleryTargetRefusal(meta, 100, 100 + 56 + ARTILLERY_RULES.hqPad - 1), artilleryTargetRefusal(meta, 100, 100 + 56 + ARTILLERY_RULES.hqPad + 1)], ['hq', null]);
  const flatImpact = artilleryFlatImpact([0, 0, 0], 0, Math.PI / 4);
  ok(Math.abs(flatImpact[1] + mortarFlatRange(Math.PI / 4, ARTILLERY_RULES)) < 1e-6 && Math.abs(flatImpact[0]) < 1e-9, 'the gate aims where the sight does');
  for (const key of ['artyRocket', 'artyCluster', 'artyBomblet']) ok(IRON_BRIDGE_RULES.supportDamage[key] > 0 && DEPOT_SUPPORT_DAMAGE[key] > 0, `${key} wears structures`);
  ok(DEPOT_SERVICE_TYPES.includes('artillery'), 'the depots service the truck');
}

// ------------------------------------------------------- client sight --
{
  const row = vehicles.row(truck, vehicles.nowMs());
  const seated = { row, seat: def.seats.find(s => s.id === 'launcher') };
  const model = mortarSightModel(seated, {});
  ok(model && model.title === 'ROCKET FIRE-CONTROL' && model.icon === 'artillery' && model.weaponLabel === 'CLUSTER', 'the launcher seat gets the fire-control sight');
  ok(Math.abs(model.range - mortarFlatRange(pod().pitch, ARTILLERY_RULES)) < 6 && model.envelope.max > 390, `sight range ${model.range} m`);
  const c = VEHICLE_WEAPONS.artyCluster.cluster;
  const radius = c.spread * bombletFallSeconds(c.height, c.sink, VEHICLE_WEAPONS[c.weapon].gravity) + 3;
  ok(Math.abs(model.blastRadius - radius) < 0.01 && model.rounds.magazine === 1, 'the cluster footprint follows the falling bomblets');
  eq(mortarSightModel({ row, seat: def.seats.find(s => s.id === 'driver') }, {}), null, 'no sight for the driver');
}

// A network burst can contain both edges between two simulation ticks.
{
  select(0);
  const shots = pod().shots;
  const send = (wantFire, extra = {}) => game.applyInput(op.id, { wantFire, yaw: aim.yaw, pitch: aim.pitch,
    vehicleControlId: truck.id, vehicleControlSeatId: 'launcher', ...extra });
  send(true); send(false); send(false); step();
  eq(pod().shots, shots + 1, 'a batched tap reaches the pod exactly once');
  send(true); send(false); step(60);
  eq(pod().shots, shots + 1, 'no late replay of a tap refused during cooldown');
  send(true); send(false, { vehicleControlSeatId: 'driver' }); step();
  eq(pod().shots, shots + 1, 'a stale seat packet drops the pending tap');
  step(120);
  send(true); send(false, { vehicleAction: { type: 'weapon', index: 1 } }); step();
  eq([pod().shots, pod().weapon], [shots + 1, 'artyCluster'], 'an ammo change cannot inherit the last tap');
}

// Optional cluster timing bonus. Exercise the mounted packet path through
// GameEngine, including press and release edges batched into one tick.
{
  eq(CLUSTER_BEAT, { openMs: 2000, closeMs: 2900, bonusSeconds: 4, resultMs: 1400 }, 'shared timing rules');
  const open = Math.round(CLUSTER_BEAT.openMs / TICK_MS), close = Math.round(CLUSTER_BEAT.closeMs / TICK_MS);
  const visible = Math.round(CLUSTER_BEAT.resultMs / TICK_MS);
  const beat = () => vehicles.row(truck, vehicles.nowMs()).podBeat;
  const remaining = () => pod().rearm.at(-1) ?? 0;
  let seq = 0;
  const send = (wantFire, extra = {}) => game.applyInput(op.id, { seq: ++seq, wantFire, yaw: aim.yaw, pitch: aim.pitch,
    vehicleControlId: truck.id, vehicleControlSeatId: 'launcher', ...extra });
  const mode = index => send(false, { vehicleAction: { type: 'weapon', index } });
  const tap = () => { send(true); send(false); };
  const launch = (hold = false) => {
    vehicles.mounts.reset(truck);
    mode(1);
    step(90);
    send(true);
    const launchSeq = seq;
    if (!hold) send(false);
    step();
    const start = Math.round(vehicles.nowMs());
    eq([pod().shots, remaining(), beat()], [1, 16, [start, 0, 0]], 'only the accepted cluster starts a pending beat');
    eq(frames.at(-1).vehicles.find(row => row.id === truck.id).podBeat, [start, 0, 0], 'the snapshot carries the server clock');
    return launchSeq;
  };

  launch();
  const start = beat()[0];
  step(open - 1);
  tap(); send(false); step();
  const success = [start, 1, Math.round(vehicles.nowMs())];
  eq(beat(), success, 'a batched second tap on the opening tick succeeds');
  eq([pod().shots, pod().ammo, artilleryRackPending(podRow()[4])], [1, 0, 5], 'one HE ready, cluster still charging');
  ok(Math.abs(remaining() - 10) < 1e-8, 'exactly four seconds credited to every timer');
  tap(); step();
  eq(beat(), success, 'a repeat tap cannot claim the bonus twice');
  step(visible - 2);
  eq(beat(), success, 'success remains visible for the result interval');
  step();
  eq(beat(), undefined, 'success ends on time');
  step(12 * 60 - open - visible - 1);
  eq(pod().ammo, 0, 'no early or repeated bonus');
  step();
  eq(podRow().slice(2), [1, 0, 0], 'a successful cluster cycle takes twelve seconds');

  launch();
  step(open - 2); tap(); step();
  const missed = beat();
  eq(missed?.slice(1), [-1, Math.round(vehicles.nowMs())], 'one tick early is a miss');
  tap(); step();
  eq(beat(), missed, 'a miss uses the one attempt');
  ok(Math.abs(remaining() - 14) < 1e-8, 'a miss does not slow normal refill');
  step(visible - 1);
  eq(beat(), undefined, 'the miss clears on time');

  launch();
  step(close - 1); tap(); step();
  eq(beat()?.[1], 1, 'the closing tick is included');
  mode(0);
  eq([podRow()[2], beat()], [1, undefined], 'HE is available immediately, switching ends the result');
  mode(1);
  eq([podRow()[2], beat()], [0, undefined], 'returning to cluster cannot revive the beat');

  launch(true);
  step(open - 1); send(true); step();
  eq(beat()?.[1], 0, 'holding the initial press is not a second press');
  step(close - open);
  send(false); tap(); step();
  eq(beat(), undefined, 'one tick late expires silently');
  ok(Math.abs(remaining() - (16 - (close + 1) / 60)) < 1e-8, 'ignoring the beat has no cost');

  const old = launch();
  step(open - 1);
  send(true, { seq: old }); send(false); step();
  eq(beat()?.[1], 0, 'a newer batched release cannot make an old launch press fresh');
  send(true, { vehicleControlSeatId: 'driver' }); send(false); step();
  send(true, { vehicleControlId: 'other' }); send(false); step();
  game.applyInput(op.id, { seq: ++seq, wantFire: true, launcherTap: true }); send(false); step();
  eq(beat()?.[1], 0, 'wrong seat, hull, and unmounted inputs never claim a beat');
  tap(); step();
  eq(beat()?.[1], 1, 'the next valid press still counts');

  launch();
  step(open - 1); mode(0); mode(1); tap(); step();
  eq(beat(), undefined, 'switching modes twice between ticks cancels the chance');
  ok(Math.abs(remaining() - 14) < 1e-8, 'no bonus through switching');
  launch();
  step(open - 1);
  send(false, { vehicleAction: { type: 'seat', seatId: 'driver' } });
  send(false, { vehicleControlSeatId: 'driver', vehicleAction: { type: 'seat', seatId: 'launcher' } });
  tap(); step();
  eq([op.vehicleSeatId, beat()], ['launcher', undefined], 'leaving the seat ends the beat even after an immediate return');
  ok(Math.abs(remaining() - 14) < 1e-8, 'no bonus through a seat swap');

  launch();
  step(open - 1);
  const relief = join('relief', 'alpha', [truck.x, truck.y, truck.z + 3]);
  ok(vehicles.switchSeat(op, 'driver') && vehicles.enter(relief, truck.id, 'launcher'), 'a teammate takes over the launcher');
  game.applyInput(relief.id, { wantFire: true, seq: 1, vehicleControlId: truck.id, vehicleControlSeatId: 'launcher',
    yaw: aim.yaw, pitch: aim.pitch });
  step();
  ok(!beat() && Math.abs(remaining() - 14) < 1e-8, 'another player cannot inherit the timing bonus');
  vehicles.release(relief);
  ok(vehicles.switchSeat(op, 'launcher'), 'the original operator returns');

  launch();
  step(open - 1);
  const depot = new DepotController({ def: DEPOT_EVENT });
  depot._rearm(truck, { carry: [] }, 1, game.now);
  eq(beat(), undefined, 'a charge delivered after the mount tick cancels the challenge immediately');
  const served = remaining();
  tap(); step();
  ok(Math.abs(remaining() - (served - 1 / 60)) < 1e-8, 'no extra credit on a serviced rack');

  launch();
  step(open - 1);
  const canOperate = vehicles.canOperate;
  vehicles.canOperate = () => false;
  tap(); step();
  vehicles.canOperate = canOperate;
  step();
  eq(beat(), undefined, 'no delayed attempt after a blocked press');
  ok(Math.abs(remaining() - (14 - 1 / 60)) < 1e-8, 'a blocked operator gets no credit');

  launch();
  vehicles.destroy(truck, null);
  eq(beat(), undefined, 'a wreck carries no challenge');
  vehicles.respawnAt(truck, truck.spawn, truck.team);
  eq([beat(), pod().ammo], [undefined, 6], 'a respawn starts fresh');
}

console.log(`conquest-artillery-test: ${checks} checks passed`);
