// Sight-guided AT missiles (SACLOS): the attack helicopter gunner's wingtip
// GUIDED MSL (cycled with the chin cannon, steered by the chin gimbal) and the
// AT jeep's TOW on the pintle. The missile leaves along the launcher, then
// rides the gunner's live sight ray; it flies straight on once the gunner
// leaves the seat. Aircraft flares popped at the right moment blind the
// gunner's tracker (BEAM_JAM_RULES).
import assert from 'node:assert/strict';
import { GameEngine } from '../server/game.js';
import { beamCountermeasure } from '../server/bot-aircraft.js';
import { missileWarning } from '../public/js/ui/conquest-hud-state.js';
import { VEHICLE_WEAPONS, VEHICLE_DEFS, BEAM_JAM_RULES, vehicleMaxHp } from '../shared/vehicle-defs.js';
import { CONQUEST_CONTRACT_VERSION, VEHICLE_TYPE_IDS, seatWeaponList, vehicleHullType, vehicleMountOrder } from '../shared/conquest-contract.js';

const TICK = 1000 / 60;
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log(`ok - ${name}`); };

function fixture(spawns) {
  const dimensions = { sx: 640, sy: 64, sz: 640 }, frames = [];
  const world = { dimensions, getBlock: (x, y, z) => y === 0 ? 3 : 0, setBlock: () => true, findSpawns: () => [{ x: 20, y: 1, z: 20 }] };
  const game = new GameEngine({ mode: 'conquest', world, broadcast: frame => frames.push(frame),
    mapMeta: { id: 'frontier', dimensions, spawns: { conquest: { alpha: [{ x: 20, y: 1, z: 20 }], bravo: [{ x: 30, y: 1, z: 20 }] } },
      conquest: { flags: [], bases: {}, vehicleSpawns: spawns } } });
  const player = (id, team, extra = {}) => {
    game.addClient(id, id);
    const p = game.entities.get(id);
    game.mode.policy.setLobbyTeam(p, team);
    Object.assign(p, { hp: 100, armor: 0, spawnProtectedUntil: 0, spawnProtected: false, grounded: true, input: { keys: {}, yaw: 0, pitch: 0 }, ...extra });
    return p;
  };
  const vehicle = id => game.vehicles.vehicles.get(id);
  const board = (p, id, seatId) => {
    const v = vehicle(id);
    Object.assign(p, { x: v.x, y: v.y, z: v.z });
    game.applyInput(p.id, { keys: {}, yaw: v.yaw, pitch: 0, vehicleAction: { type: 'enter', vehicleId: id, seatId } });
    assert.equal(p.vehicleSeatId, seatId);
    return p;
  };
  const events = kind => frames.flatMap(frame => frame.events).filter(event => event.kind === kind);
  return { game, frames, player, vehicle, board, events };
}
/** World aim from a mount's pivot to a point. */
const aimAt = (f, v, seatId, mountId, point) => {
  const o = f.game.vehicles.mountPose(v, seatId, mountId).pivot, d = point.map((n, i) => n - o[i]);
  return { yaw: Math.atan2(-d[0], -d[2]), pitch: Math.atan2(d[1], Math.hypot(d[0], d[2])) };
};
const missiles = f => [...f.game.projectiles.active.values()].filter(r => r.weaponKey === 'guidedMissile' || r.weaponKey === 'towMissile');
/** Hold the gunner's aim on `aim()` for `ticks`, optionally pulling the trigger on the first. */
function hold(f, p, aim, ticks, { fire = false } = {}) {
  for (let i = 0; i < ticks; i++) {
    f.game.applyInput(p.id, { keys: {}, ...aim(), wantFire: fire && i === 0 });
    f.game.step(TICK);
  }
}
const heliSpawns = extra => [{ id: 'heli', type: 'helicopter', team: 'alpha', x: 300, y: 1, z: 400, yaw: 0 }, ...extra];

test('contract: version 6, the gunner cycles chin cannon and guided missile, the AT jeep is a jeep hull with a TOW', () => {
  assert.equal(CONQUEST_CONTRACT_VERSION, 11);
  assert.deepEqual(seatWeaponList('helicopter', 'gunner'), [{ mount: 'chin', weapon: 'chinCannon' }, { mount: 'atgm', weapon: 'guidedMissile' }]);
  assert.deepEqual(vehicleMountOrder('helicopter'), ['driver:pods', 'gunner:chin', 'gunner:atgm'], 'the new mount is appended');
  assert.ok(VEHICLE_TYPE_IDS.includes('jeep_at'));
  assert.equal(vehicleHullType('jeep_at'), 'jeep');
  assert.deepEqual(seatWeaponList('jeep_at', 'gunner'), [{ mount: 'pintle', weapon: 'towMissile' }]);
  const jeep = VEHICLE_DEFS.jeep, at = VEHICLE_DEFS.jeep_at;
  assert.deepEqual([at.handling, at.armor, at.hp, at.collider], [jeep.handling, jeep.armor, jeep.hp, jeep.collider]);
  assert.deepEqual(at.seats.map(s => [s.id, s.position]), jeep.seats.map(s => [s.id, s.position]));
  assert.equal(VEHICLE_DEFS.helicopter.mounts.atgm.sight, 'chin');
  for (const key of ['guidedMissile', 'towMissile']) {
    const w = VEHICLE_WEAPONS[key];
    assert.equal(w.cls, 'at'); assert.equal(w.kind, 'missile'); assert.ok(w.beam?.turnRate > 0 && w.beam.lead > 0);
    // One missile kills a jeep; a tank takes four on the front plate (x0.75..0.85), three on the side.
    assert.ok(w.damage + w.splash >= vehicleMaxHp('jeep'));
    assert.ok((w.damage + w.splash) * 0.85 * 3 < vehicleMaxHp('tank') && (w.damage + w.splash) * 0.75 * 4 > vehicleMaxHp('tank') * 0.95);
  }
});

test('the heli gunner selects the guided missile and it curves onto a tank off the nose when the sight moves onto it', () => {
  const tankAt = [300 + 90, 1, 400 - 130];
  const f = fixture(heliSpawns([{ id: 'tank', type: 'tank', team: 'bravo', x: tankAt[0], y: tankAt[1], z: tankAt[2], yaw: 0 }]));
  const heli = f.vehicle('heli'), tank = f.vehicle('tank');
  const gunner = f.board(f.player('gunner', 'alpha'), 'heli', 'gunner');
  f.game.applyInput(gunner.id, { keys: {}, yaw: 0, pitch: 0, vehicleAction: { type: 'weapon', index: 1 } });
  f.game.step(TICK);
  assert.equal(heli.sel.gunner, 1, 'weapon index 1 is the guided missile');
  assert.equal(f.game.vehicles.mounts.selected(heli, 'gunner').weapon, 'guidedMissile');
  const ahead = () => ({ yaw: heli.yaw, pitch: -0.02 });
  hold(f, gunner, ahead, 40);
  hold(f, gunner, ahead, 1, { fire: true });
  const [missile] = missiles(f);
  assert.ok(missile, 'the missile launches');
  assert.ok(missile.beam && !missile.guidance, 'sight guidance, no lock');
  const launch = f.events('projectileLaunch').find(e => e.pid === missile.id);
  assert.equal(launch.vehicleWeapon, 'guidedMissile'); assert.equal(launch.beam, 1);
  assert.ok(launch.v[2] < -70 && Math.abs(launch.v[0]) < 1, 'it leaves the rail along the hull nose');
  const shot = f.events('shoot').find(e => e.vehicleWeapon === 'guidedMissile');
  assert.equal(shot.mount, 'atgm');
  const atgm = f.game.vehicles.mounts.state(heli, 'atgm');
  assert.equal(atgm.ammo, 1, 'one of two rails spent'); assert.equal(atgm.rearm.length, 1);
  // Fly 0.35 s along the nose, then swing the sight onto the tank (~35 degrees right).
  hold(f, gunner, ahead, 21);
  const hp = tank.hp;
  const target = () => aimAt(f, heli, 'gunner', 'chin', [tank.x, tank.y + 1.4, tank.z]);
  let updates = 0;
  for (let i = 0; i < 300 && f.game.projectiles.active.has(missile.id); i++) hold(f, gunner, target, 1);
  updates = f.events('projectileUpdate').filter(e => e.pid === missile.id).length;
  assert.ok(!f.game.projectiles.active.has(missile.id), 'the missile detonated');
  assert.ok(hp - tank.hp > 200, `the guided missile hits the tank off the initial heading (${hp - tank.hp})`);
  assert.ok(updates >= 5, `clients receive 100 ms path corrections (${updates})`);
  for (let i = 0; i < 8; i++) f.game.step(TICK);
  const hit = f.events('vehicle_hit').find(e => e.vehicleId === 'tank');
  assert.equal(hit.cls, 'at'); assert.equal(hit.attacker, 'gunner');
});

test('guidance ends when the gunner leaves the seat: the missile flies straight on', () => {
  const tankAt = [300 + 90, 1, 400 - 130];
  const f = fixture(heliSpawns([{ id: 'tank', type: 'tank', team: 'bravo', x: tankAt[0], y: tankAt[1], z: tankAt[2], yaw: 0 }]));
  const heli = f.vehicle('heli'), tank = f.vehicle('tank');
  const gunner = f.board(f.player('gunner', 'alpha'), 'heli', 'gunner');
  f.game.applyInput(gunner.id, { keys: {}, yaw: 0, pitch: 0, vehicleAction: { type: 'weapon', index: 1 } });
  const ahead = () => ({ yaw: heli.yaw, pitch: -0.02 });
  hold(f, gunner, ahead, 40);
  hold(f, gunner, ahead, 1, { fire: true });
  const [missile] = missiles(f);
  hold(f, gunner, ahead, 6);
  f.game.applyInput(gunner.id, { keys: {}, yaw: 0, pitch: 0, vehicleAction: { type: 'exit' } });
  f.game.step(TICK);
  assert.equal(gunner.vehicleId, null, 'the gunner got out');
  for (let i = 0; i < 20; i++) f.game.step(TICK);
  assert.equal(missile.beam, null, 'guidance is gone');
  const v0 = [missile.vx, missile.vy, missile.vz];
  for (let i = 0; i < 30 && f.game.projectiles.active.has(missile.id); i++) f.game.step(TICK);
  assert.deepEqual([missile.vx, missile.vy, missile.vz].map(n => Math.round(n * 1e6)), v0.map(n => Math.round(n * 1e6)), 'it keeps its heading');
  for (let i = 0; i < 400 && f.game.projectiles.active.has(missile.id); i++) f.game.step(TICK);
  assert.equal(tank.hp, vehicleMaxHp('tank'), 'the unguided missile misses the tank off its heading');
});

test('aircraft flares blind the tracker only when timed: warned, too early and too late still hit, in the window misses', () => {
  // A GUIDED MSL at a hovering enemy helicopter (340 m out unless `at` says otherwise); its pilot flares once the
  // warning reads `popAt` s to impact. `at.high` hangs the shooter that high, for a dive onto the target.
  const run = (popAt, brain = null, at = { range: 340, y: 20, high: 0 }) => {
    const f = fixture(heliSpawns([{ id: 'enemy', type: 'helicopter', team: 'bravo', x: 300, y: 1, z: 400 - at.range, yaw: 0 }]));
    const heli = f.vehicle('heli'), enemy = f.vehicle('enemy');
    const pilot = f.board(f.player('pilot', 'bravo'), 'enemy', 'driver');
    const gunner = f.board(f.player('gunner', 'alpha'), 'heli', 'gunner');
    const air = { vx: 0, vy: 0, vz: 0, speed: 0, grounded: false, rotorSpeed: 1, pitch: 0, roll: 0 };
    const pin = () => {
      Object.assign(enemy, { x: 300, y: at.y, z: 400 - at.range, ...air });
      if (at.high) Object.assign(heli, { x: 300, y: at.high, z: 400, yaw: 0, engineOn: true, ...air });
    };
    pin();
    f.game.applyInput(gunner.id, { keys: {}, yaw: 0, pitch: 0, vehicleAction: { type: 'weapon', index: 1 } });
    const target = () => { pin(); return aimAt(f, heli, 'gunner', 'chin', f.game.vehicles.hullCenter(enemy)); };
    hold(f, gunner, target, 40);
    hold(f, gunner, target, 1, { fire: true });
    const [missile] = missiles(f);
    const hp = enemy.hp, plans = new Map();
    let warned = null, popped = null, blinded = false, closest = Infinity;
    for (let i = 0; i < 480 && f.game.projectiles.active.has(missile.id); i++) {
      const input = { keys: {}, yaw: 0, pitch: 0 };
      if (brain) beamCountermeasure(plans, brain, enemy, f.game.now, input);
      else if (popAt != null && !popped && enemy.msl?.tti <= popAt) input.vehicleAction = { type: 'cm' };
      if (input.vehicleAction) { popped = enemy.msl.tti; f.game.applyInput(pilot.id, input); }
      hold(f, gunner, target, 1);
      const c = f.game.vehicles.hullCenter(enemy);
      closest = Math.min(closest, Math.hypot(missile.x - c[0], missile.y - c[1], missile.z - c[2]));
      const row = f.frames.at(-1).vehicles.find(r => r.id === 'enemy');
      warned ??= row.msl ?? null;
      blinded ||= row.msl?.[4] === 1;
      assert.equal(f.frames.at(-1).vehicles.find(r => r.id === 'heli').msl, undefined, 'the shooter is not warned');
    }
    assert.ok((popped != null || popAt == null && !brain) && warned, 'the aircraft was warned, and flared when it meant to');
    return { f, hit: hp - enemy.hp > 200, warned, popped, blinded, missile, closest };
  };
  const [low, high] = BEAM_JAM_RULES.window;
  const timed = run((low + high) / 2);
  assert.ok(!timed.hit, 'flares in the window beat the missile');
  assert.ok(timed.blinded, 'the row says the tracker is blinded');
  assert.equal(timed.warned.length, 5);
  assert.ok(timed.warned[0] > 200 && timed.warned[1] > 200 && timed.warned[4] === 0, `warning: metres, time to impact, position (${timed.warned})`);
  assert.deepEqual(timed.f.events('beam_jammed').map(e => [e.pid, e.owner, e.vehicleId]), [[timed.missile.id, 'gunner', 'enemy']]);
  assert.ok(run(9).hit, 'flares at launch: the tracker reacquires and the missile comes back');
  assert.ok(run(0.25).hit, 'flares in the last quarter second are too late');
  const ace = run(null, { id: 'pilot', difficulty: 'hard', rng: () => 0.5 });
  assert.ok(!ace.hit && ace.popped >= low && ace.popped <= high, `a hard bot pilot flares inside the window (${ace.popped})`);
  // A steep dive: the flares fall behind the hull, on the far side from the round, so it must not be steered at them.
  const dive = { range: 60, y: 10, high: 80 };
  const [bare, flared] = [run(null, null, dive), run(1.2, null, dive)];
  assert.ok(!flared.hit && flared.closest > 5, `the blinded round of a dive passes wide (${flared.closest.toFixed(1)} m)`);
});

test('the pilot prompt follows the window and flare readiness, and never holds flares against a homing missile', () => {
  const [low, high] = BEAM_JAM_RULES.window;
  const phase = (tti, row = {}) => missileWarning({ msl: [100, Math.round(tti * 100), 0, 0, 0], cmr: 100, ...row }).phase;
  assert.deepEqual([phase(high + 0.2), phase(high), phase(low), phase(low - 0.2)], ['hold', 'now', 'now', 'late']);
  assert.equal(phase(1.2, { cmr: 40 }), 'reloading');
  assert.equal(missileWarning({ msl: [100, 120, 0, 0, 1], cmr: 40 }).phase, 'blinded');
  assert.equal(phase(high + 1, { lk: 3 }), 'now', 'a Stinger in flight on top: flare at once');
  assert.equal(phase(high + 1, { lk: 2 }), 'hold', 'a mere lock does not');
  assert.equal(missileWarning({ cmr: 100 }), null);
});

test('the AT jeep gunner fires the TOW from the pintle; it rides the launcher sight and the box reloads after three', () => {
  const f = fixture([{ id: 'atj', type: 'jeep_at', team: 'alpha', x: 300, y: 1, z: 400, yaw: 0 },
    { id: 'tank', type: 'tank', team: 'bravo', x: 420, y: 1, z: 330, yaw: 0 },
    { id: 'jeep', type: 'jeep', team: 'bravo', x: 220, y: 1, z: 300, yaw: 0 }]);
  const atj = f.vehicle('atj'), tank = f.vehicle('tank'), jeep = f.vehicle('jeep');
  const gunner = f.board(f.player('gunner', 'alpha'), 'atj', 'gunner');
  assert.equal(f.game.vehicles.mounts.selected(atj, 'gunner').weapon, 'towMissile');
  const pintle = () => f.game.vehicles.mounts.state(atj, 'pintle');
  assert.equal(pintle().ammo, 3);
  const onTank = () => aimAt(f, atj, 'gunner', 'pintle', [tank.x, tank.y + 1.4, tank.z]);
  hold(f, gunner, onTank, 90);
  hold(f, gunner, onTank, 1, { fire: true });
  const [missile] = missiles(f);
  assert.ok(missile?.beam, 'the TOW launches sight-guided');
  assert.equal(missile.weaponKey, 'towMissile'); assert.equal(pintle().ammo, 2);
  const hp = tank.hp;
  for (let i = 0; i < 500 && f.game.projectiles.active.has(missile.id); i++) hold(f, gunner, onTank, 1);
  assert.ok(hp - tank.hp > 200, `the TOW hits the tank (${hp - tank.hp})`);
  // A light hull dies to one TOW.
  const onJeep = () => aimAt(f, atj, 'gunner', 'pintle', [jeep.x, jeep.y + 1, jeep.z]);
  hold(f, gunner, onJeep, 150);
  hold(f, gunner, onJeep, 1, { fire: true });
  const second = missiles(f)[0];
  for (let i = 0; i < 500 && f.game.projectiles.active.has(second.id); i++) hold(f, gunner, onJeep, 1);
  assert.ok(!(jeep.hp > 0), 'one TOW destroys a jeep');
  hold(f, gunner, onTank, 200);
  hold(f, gunner, onTank, 1, { fire: true });
  assert.equal(pintle().ammo, 0);
  assert.ok(pintle().reloadT > 11, 'the empty box reloads');
  const row = f.frames.at(-1).vehicles.find(r => r.id === 'atj');
  assert.equal(row.type, 'jeep_at'); assert.equal(row.mounts.length, 1);
});

console.log(`conquest guided missile test: ${passed} passed`);
