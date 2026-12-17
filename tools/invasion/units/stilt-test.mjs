// STILT on a synthetic map: settle and tracking burst, the player's answers
// (sprint, break sight, punish the core), the wall kick, and both knee stages.
//   node tools/invasion/units/stilt-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';
import { TUNING as T, gunPoint } from '../../../server/modes/conquest/invasion/units/behaviors/stilt.js';
import * as THREE from '../../../public/js/vendor/three.module.js';
import { createUnitMaterial } from '../../../public/js/invasion/units/kit.js';
import { UNIT_MODELS } from '../../../public/js/invasion/units/models/index.js';
import { UnitType, Poser } from '../../../public/js/invasion/units/view.js';
import DEF from '../../../shared/invasion/units/stilt.js';
import { rayPlayerHitboxes } from '../../../shared/player-hitboxes.js';
import { UNIT_STATE as S } from '../../../shared/invasion/wire.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

const SX = 420, SY = 40, SZ = 120, GROUND = 2;
const spot = (x, z) => ({ x: x + 0.5, y: GROUND, z: z + 0.5 });
const ring = (x, z) => Array.from({ length: 8 }, (_, i) => ({ ...spot(x + Math.round(Math.cos(i * Math.PI / 4) * 5), z + Math.round(Math.sin(i * Math.PI / 4) * 5)), yaw: 0 }));
const lineRow = (n, flag, x) => ({
  n, name: `LINE ${n}`, flag, post: { ...spot(x, 60), radius: 12 },
  buildZone: { x0: x, z0: 20, x1: x + 70, z1: 100 },
  spawns: [{ side: 'north', x: x + 100, z: 30, w: 16, d: 14 }, { side: 'center', x: x + 100, z: 52, w: 16, d: 14 }, { side: 'south', x: x + 100, z: 76, w: 16, d: 14 }],
  deploy: ring(x - 25, 60), airEntry: [{ x: x + 110, y: 26, z: 60 }], vehiclePads: [],
});
const lines = [lineRow(1, 'E', 290), lineRow(2, 'D', 180), lineRow(3, 'C', 70)];
const flagRow = (id, x) => ({ id, name: `Flag ${id}`, ...spot(x, 60), radius: 12, home: 'alpha', spawns: ring(x - 25, 60) });
const mapMeta = {
  id: 'longwatch', dimensions: { sx: SX, sy: SY, sz: SZ },
  spawns: { conquest: { alpha: ring(30, 60), bravo: ring(400, 60) } },
  invasion: { lines, forge: null },
  conquest: { version: 2, bases: {}, combatArea: { minX: 2, maxX: SX - 2, minZ: 2, maxZ: SZ - 2 }, vehicleSpawns: [],
    flags: [flagRow('C', 70), flagRow('D', 180), flagRow('E', 290)] },
};

function makeWorld() {
  const cells = new Uint8Array(SX * SY * SZ);
  const index = (x, y, z) => (y * SZ + z) * SX + x;
  for (let x = 0; x < SX; x++) for (let z = 0; z < SZ; z++) for (let y = 0; y < GROUND; y++) cells[index(x, y, z)] = 1;
  return {
    dimensions: { sx: SX, sy: SY, sz: SZ },
    getBlock(x, y, z) {
      if (x < 0 || z < 0 || x >= SX || z >= SZ || y < 0) return 1;
      return y >= SY ? 0 : cells[index(x, y, z)];
    },
    setBlock(x, y, z, id) {
      if (x < 0 || z < 0 || x >= SX || z >= SZ || y < 0 || y >= SY) return false;
      cells[index(x, y, z)] = id;
      return true;
    },
    findSpawns: () => [spot(20, 20)],
  };
}

function fixture() {
  const events = [];
  const world = makeWorld();
  const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world,
    broadcast: snap => { events.push(...snap.events); } });
  const policy = game.mode.policy;
  const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
  const runUntil = (test, ms, each = () => {}) => { let t = 0; while (t < ms && !test()) { each(); game.step(TICK_MS); t += TICK_MS; } return t; };
  // Soldiers do not die here: what they take is summed up in `taken`.
  const soldier = (id, x, z) => {
    game.addClient(id, id);
    const p = game.entities.get(id);
    Object.assign(p, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0, lastDamage: null, taken: 0 });
    p.takeDamage = amount => { p.taken += amount; return false; };
    return p;
  };
  const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
  return { game, world, policy, units: policy.units, events, run, runUntil, soldier, fx };
}

const f = fixture();
const api = f.units.api;
f.run(100);
const p = f.soldier('h1', 338.5, 60.5);
const pin = (x = 338.5, z = 60.5) => Object.assign(p, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0, state: 'alive', hp: 100, spawnProtectedUntil: 0 });
let u = null;
function fresh() {
  if (u?.alive) f.units.kill(u, { silent: true });
  f.run(2000);
  pin();
  p.taken = 0;
  f.events.length = 0;
  u = f.units.spawn('stilt', 365.5, GROUND, 60.5, { force: true, yaw: Math.PI / 2 });
  u.data.fireAt = 0;
  u.data._far = false;
}
const settle = () => ok(f.runUntil(() => u.state === S.WINDUP, 4000, () => pin(p.x, p.z)) < 4000, 'it settles to fire');
const shots = () => f.fx('shot').filter(row => row[1] === u.n).length;
const zoneAt = (y, x = 0) => {
  const from = api.localToWorld(u, [x, y, -9]), to = api.localToWorld(u, [x, y, 0]);
  const d = { x: (to[0] - from[0]) / 9, y: 0, z: (to[2] - from[2]) / 9 };
  return rayPlayerHitboxes(from, d, u.body, 20)?.zone ?? null;
};

// --- shots leave the muzzle the model draws, standing and fallen ---------------------------
{
  const type = new UnitType(DEF, UNIT_MODELS.stilt, createUnitMaterial().material, new THREE.Group());
  const barrel = type.parts.findIndex(part => part.name === 'barrel');
  for (const [state, mask] of [[S.ATTACK, 0], [S.ATTACK, 3]]) {
    for (const [aimYaw, aimPitch] of [[0, 0], [0.4, -0.5], [-0.5, 0.3]]) {
      type.evaluate(new Poser(), { state, stateTime: 6, speed: 0, vy: 0, walk: 0, aimYaw, aimPitch, hp: 1, parts: mask,
        seed: 0, yaw: 0, shotTime: Infinity, hitTime: Infinity, age: 3, dist: 20, def: DEF, data: {},
        lost: id => ((mask >> type.zoneBits.get(id)) & 1) === 1 }, 0, 0, 0, 0, 0);
      const drawn = new THREE.Vector3(1.3, 5.02, -3.6).applyMatrix4(type.world[barrel]);
      const fired = gunPoint({ yaw: 0, aimYaw, aimPitch, data: { crippled: mask === 3 } }, [1.3, 5.02, -3.6]);
      ok(drawn.distanceTo(new THREE.Vector3(...fired)) < 0.1, `muzzle of pose ${mask} at aim ${aimYaw}/${aimPitch}`);
    }
  }
}

// --- weak points where the body has them ------------------------------------------------
fresh();
u.behavior = { update() {} };
eq(zoneAt(3.55), 'core', 'the core hangs under the belly');
eq(zoneAt(2.2, 0.95), 'kneeR', 'right knee');
eq(zoneAt(2.2, -0.95), 'kneeL', 'left knee');
eq(zoneAt(5.1), 'hull', 'the head is plating');

// --- WINDUP is long and telegraphed, then a burst walks onto a soldier who stands still ----
fresh();
settle();
f.run(T.gun.windupMs - 250);
ok(u.state === S.WINDUP && shots() === 0 && p.taken === 0, 'nothing is fired while it settles');
ok(f.fx('telegraph').some(row => Math.abs(row[1] - p.x) < 1 && row[5] === T.gun.windupMs), 'a ring marks the target for the whole windup');
eq(u.def.zones.find(z => z.id === 'core').min[1], 2.9, 'the hit zones drop with the firing stance');
ok(f.runUntil(() => u.state === S.ATTACK, 1500, () => pin()) < 1500, 'then it opens fire');
f.runUntil(() => u.state === S.IDLE || u.state === S.MOVE, 4000, () => pin());
f.run(100);
eq(shots(), T.gun.shots, 'one full burst');
const still = p.taken;
ok(still > 20 && still < 100, `standing in it hurts but does not one-burst a full soldier (${still.toFixed(0)})`);

// --- answer 1: sprint ----------------------------------------------------------------------
fresh();
settle();
f.runUntil(() => u.state === S.ATTACK, 2500, () => pin());
f.runUntil(() => u.state !== S.ATTACK, 4000, () => pin(338.5, p.z + 6.2 * TICK_MS / 1000));
f.run(100);
ok(p.taken < still * 0.4, `sprinting sideways outruns the tracking (${p.taken.toFixed(0)} vs ${still.toFixed(0)})`);

// --- answer 2: break line of sight while it settles ------------------------------------------
fresh();
settle();
for (let z = 30; z < 90; z++) for (let y = GROUND; y < GROUND + 14; y++) f.world.setBlock(352, y, z, 1);
f.runUntil(() => u.state === S.ATTACK, T.gun.windupMs + 400, () => pin());
ok(u.state !== S.ATTACK && shots() === 0, 'no sight, no burst');
for (let z = 30; z < 90; z++) for (let y = GROUND; y < GROUND + 14; y++) f.world.setBlock(352, y, z, 0);

// --- answer 3: punish the core while it settles ---------------------------------------------
fresh();
settle();
u.body.markHit('core', null, 'small').takeDamage(T.breakDamage / 3 + 10, false, p, 'test');
eq(u.state, S.STAGGER, 'enough core damage breaks the burst');
f.runUntil(() => false, T.breakStunMs, () => pin());
eq(shots(), 0, 'and nothing is fired');

// --- one knee: stagger, then a limp -----------------------------------------------------------
fresh();
u.body.markHit('kneeL', null, 'explosive').takeDamage(400, false, p, 'rocket');
ok(api.partLost(u, 'kneeL'), 'a knee breaks');
eq(u.state, S.STAGGER, 'it reels');
ok(Math.abs(api.speedOf(u) - u.def.speed * T.limp.speed) < 0.01, 'and limps at half speed');
eq(zoneAt(3.25, 0.28), 'core', 'the core hangs over with the body');
eq(u.hpZones.map(z => z.id), ['kneeL', 'kneeR', 'gun'], 'the knee bits keep their order, the gun follows');

// --- both knees: it drops and fights on as a turret -----------------------------------------
u.body.markHit('kneeR', null, 'explosive').takeDamage(400, false, p, 'rocket');
ok(u.alive && u.state === S.SPECIAL2, 'both knees gone: SPECIAL2');
eq(u.def.height, 3.2, 'the body is low now');
ok(api.partsLost(u, ['kneeL', 'kneeR']) === 2, 'the lost knees stay readable');
eq(zoneAt(0.7), 'core', 'the core is down at knee height');
ok(zoneAt(4.6) === null, 'and nothing is left standing at 4.6 m');
const at = { x: u.x, z: u.z };
f.events.length = 0;
p.taken = 0;
const seen = [];
f.runUntil(() => shots() > 0 && p.taken > 0, 9000, () => { pin(); if (seen.at(-1) !== u.state) seen.push(u.state); });
ok(shots() > 0 && p.taken > 0, 'the fallen turret keeps firing');
ok(f.fx('custom').some(row => row[1] === u.n && row[3] === 'fall'), 'the drop is announced to the model');
eq(seen, [S.SPECIAL2, S.IDLE, S.WINDUP, S.ATTACK], 'it drops once, then winds up and fires lying down');
eq(u.def.height, 3.2, 'and stays low while it does');
ok(Math.hypot(u.x - at.x, u.z - at.z) < 0.6, 'and it stays where it fell');

// --- SPECIAL: walls get kicked in --------------------------------------------------------------
{
  const k = fixture();
  k.run(100);
  for (let x = 318; x <= 350; x++) for (let y = GROUND; y < GROUND + 9; y++) {
    for (let z = 0; z < 52; z++) k.world.setBlock(x, y, z, 1);
    for (let z = 68; z < SZ; z++) k.world.setBlock(x, y, z, 1);
  }
  const walls = [];
  for (let i = 0; i < 4; i++) walls.push(k.policy.structures.place('wall', { x: 334, y: GROUND, z: 54 + i * 4 }, 0, null, { free: true, instant: true }).structure);
  k.units.nav.configure(k.policy.lines.region(k.world.dimensions), k.policy.lines.objective());
  const w = k.units.spawn('stilt', 340.5, GROUND, 60.5, { force: true, yaw: Math.PI / 2 });
  const hp = () => walls.reduce((sum, s) => sum + s.hp, 0), full = hp();
  ok(k.runUntil(() => w.state === S.SPECIAL, 15000) < 15000, `a wall in the way starts a kick (x ${w.x.toFixed(1)}, state ${w.state})`);
  k.run(T.kick.hitMs - 150);
  eq(hp(), full, 'the leg coils first');
  ok(k.fx('telegraph').some(row => row[6] === 'stomp' && row[5] === T.kick.hitMs), 'with a ring where the foot lands');
  k.run(300);
  ok(full - hp() >= T.kick.wall, `then the foot goes through (${Math.round(full - hp())} damage)`);
  ok(k.fx('custom').some(row => row[1] === w.n && row[3] === 'kick'), 'the kick is announced to the model');
  ok(k.runUntil(() => walls.some(s => !k.policy.structures.get(s.id)), 30000) < 30000, 'a few kicks bring a segment down');
  eq(k.units.errors, 0, `no behavior threw: ${k.units.lastError?.stack ?? ''}`);
}

eq(f.units.errors, 0, `no behavior threw: ${f.units.lastError?.stack ?? ''}`);
console.log(`stilt: ${checks} checks passed`);
