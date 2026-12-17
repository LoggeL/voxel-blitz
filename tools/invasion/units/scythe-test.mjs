// SCYTHE on a synthetic map: zig-zag sprint, the telegraphed leap and its two answers
// (step out of the ring, shoot a raised blade off), the dodgeable slash, core zones, walls.
//   node tools/invasion/units/scythe-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';
import { fireMountedRay } from '../../../server/sim/combat.js';
import { SCYTHE } from '../../../server/modes/conquest/invasion/units/behaviors/scythe.js';
import { combatDamage } from '../../../shared/combat-balance.js';
import { UNIT_STATE as S } from '../../../shared/invasion/wire.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };
const near = (actual, expected, message, eps = 0.5) => ok(Math.abs(actual - expected) <= eps, `${message}: ${actual} vs ${expected}`);

const SX = 420, SY = 40, SZ = 120, GROUND = 2;
const spot = (x, z) => ({ x: x + 0.5, y: GROUND, z: z + 0.5 });
const ring = (x, z) => Array.from({ length: 8 }, (_, i) => ({ ...spot(x + Math.round(Math.cos(i * Math.PI / 4) * 5), z + Math.round(Math.sin(i * Math.PI / 4) * 5)), yaw: 0 }));
const lineRow = (n, flag, x) => ({
  n, name: `LINE ${n}`, flag, post: { ...spot(x, 60), radius: 12 },
  buildZone: { x0: x, z0: 20, x1: x + 70, z1: 100 },
  spawns: [{ side: 'north', x: x + 100, z: 30, w: 16, d: 14 }, { side: 'center', x: x + 100, z: 52, w: 16, d: 14 }, { side: 'south', x: x + 100, z: 76, w: 16, d: 14 }],
  deploy: ring(x - 25, 60), airEntry: [{ x: x + 110, y: 26, z: 60 }], vehiclePads: [],
});
const flagRow = (id, x) => ({ id, name: `Flag ${id}`, ...spot(x, 60), radius: 12, home: 'alpha', spawns: ring(x - 25, 60) });
const mapMeta = {
  id: 'longwatch', dimensions: { sx: SX, sy: SY, sz: SZ },
  spawns: { conquest: { alpha: ring(30, 60), bravo: ring(400, 60) } },
  invasion: { lines: [lineRow(1, 'E', 290), lineRow(2, 'D', 180), lineRow(3, 'C', 70)], forge: null },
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
  const runUntil = (test, ms) => { let t = 0; while (t < ms && !test()) { game.step(TICK_MS); t += TICK_MS; } return t; };
  const soldier = (id, x, z) => {
    game.addClient(id, id);
    const p = game.entities.get(id);
    Object.assign(p, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0, lastDamage: null });
    return p;
  };
  const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
  return { game, world, policy, units: policy.units, events, run, runUntil, soldier, fx };
}

const f = fixture();
const { game, units } = f;
const clear = () => { for (const u of units.list()) units.kill(u, { silent: true }); f.events.length = 0; };
const place = (p, x, z) => Object.assign(p, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0 });
const soldier = f.soldier('h1', 360.5, 30.5);
const park = () => place(soldier, 40.5, 110.5);
const hit = (u, zone, amount, cls = 'small') => u.body.markHit(zone, null, cls).takeDamage(amount, false, soldier, 'test');
/** A scythe at `dist` metres east of the soldier, looking at it, with its leap ready or not. */
function scene(dist, { leap = false } = {}) {
  clear();
  place(soldier, 360.5, 30.5);
  const u = units.spawn('scythe', 360.5 + dist, GROUND, 30.5, { yaw: Math.PI / 2 });
  u.data.leapAt = leap ? 0 : Infinity;
  return u;
}

// --- sprint: it closes in and weaves ------------------------------------------------------
{
  const u = scene(30);
  let min = 0, max = 0;
  const t = f.runUntil(() => {
    min = Math.min(min, u.z - 30.5); max = Math.max(max, u.z - 30.5);
    return Math.hypot(u.x - soldier.x, u.z - soldier.z) < 8;
  }, 12000);
  ok(t < 12000, 'it closes on a visible soldier');
  ok(max - min > 1.2, `it zig-zags (lateral spread ${(max - min).toFixed(2)} m)`);
  eq(u.state, S.MOVE, 'sprinting is MOVE');
}

// --- leap: blades up, ring, jump, slam ----------------------------------------------------
{
  const u = scene(5.5, { leap: true });
  ok(f.runUntil(() => u.state === S.WINDUP, 1500) < 1500, 'from 5.5 m it raises its blades');
  eq(u.data.act.kind, 'crouch', 'as a leap');
  const t = f.runUntil(() => u.state === S.JUMP, 2000);
  ok(t >= 650 && t < 1000, `the windup is long enough to react (${Math.round(t)} ms)`);
  f.run(TICK_MS * 2);
  const ringRow = f.fx('telegraph').at(-1);
  ok(ringRow && ringRow[4] === SCYTHE.leap.radius && ringRow[6] === 'stomp', 'the landing spot is telegraphed before the jump');
  eq(soldier.hp, 100, 'no damage before it lands');
  ok(f.runUntil(() => u.state === S.ATTACK, 1500) < 1500, 'it lands into ATTACK');
  f.runUntil(() => soldier.hp < 100, 400);
  near(100 - soldier.hp, combatDamage(SCYTHE.leap.damage), 'the slam hits who stayed in the ring', 1.5);
}

// --- answer 1: step out of the ring ---------------------------------------------------------
{
  const u = scene(5.5, { leap: true });
  f.runUntil(() => u.data.act?.spot, 2000);
  place(soldier, 360.5, 36.5);
  ok(f.runUntil(() => u.state === S.STAGGER, 2500) < 2500, 'a leap that misses digs in: STAGGER');
  eq(soldier.hp, 100, 'and does no damage');
  const before = u.hp;
  hit(u, 'core', 20);
  near(before - u.hp, 20 * 2.5 * SCYTHE.punish, 'the core takes extra while it is dug in', 0.1);
}

// --- answer 2: shoot a raised blade off ------------------------------------------------------
{
  const u = scene(5.5, { leap: true });
  f.run(TICK_MS);
  u.state = S.MOVE;
  let before = u.hp;
  u.body.markHit('bladeR', [u.x, GROUND + 2.1, u.z], 'small').takeDamage(60, false, soldier, 'test');
  eq(u.hp, before, 'above the shoulder of a running scythe there is only air');
  u.body.markHit('bladeR', [u.x, GROUND + 1.65, u.z], 'small').takeDamage(60, false, soldier, 'test');
  near(before - u.hp, 60, 'its pauldron is plain body', 0.1);
  eq(u.parts, 0, 'and no blade is lost while it is not raised');
  u.data.act = null;
  u.data.leapAt = 0;
  ok(f.runUntil(() => u.state === S.WINDUP, 1500) < 1500, 'windup');
  f.run(380);
  // A real bullet at the raised right blade (unit-local +X is the unit's right).
  const c = Math.cos(u.yaw), s = Math.sin(u.yaw);
  const from = [u.x + 0.7 * c - 6 * s, u.y + 2.25, u.z - 0.7 * s - 6 * c];
  soldier.bot = true; // no lag rewind
  f.policy.holdSimulation = () => false; // with its only soldier a bot the room would wait for humans
  u.body.record(game.now);
  const ray = fireMountedRay(soldier, from, [s, 0, c], { damage: 90, cls: 'small', range: 40, key: 'test' }, game.contexts.combat);
  eq(ray?.victimId, u.id, `a bullet finds the raised blade `);
  eq(u.parts & 1, 1, 'and shoots it off');
  eq(u.state, S.STAGGER, 'which staggers it out of the leap');
  f.run(900);
  eq(u.state, S.STAGGER, 'for long enough to punish');
  eq(soldier.hp, 100, 'no slam happened');
  hit(u, 'bladeL', 60, 'explosive');
  ok(!u.alive || u.parts === 3, 'explosives take the other blade');
  soldier.bot = false;
}

// --- a blade lost mid-leap is served on landing -----------------------------------------------
{
  const u = scene(5.5, { leap: true });
  ok(f.runUntil(() => u.state === S.JUMP, 2500) < 2500, 'it leaps');
  hit(u, 'bladeR', 60, 'explosive');
  eq(u.parts & 1, 1, 'a blade comes off in the air');
  ok(f.runUntil(() => !u.motion, 1500) < 1500, 'the leap still lands');
  f.run(TICK_MS * 2);
  eq(u.state, S.STAGGER, 'and it comes down staggered');
  f.run(400);
  eq(soldier.hp, 100, 'without a slam');
}

// --- without blades there is no leap ----------------------------------------------------------
{
  const u = scene(5.5, { leap: true });
  u.parts = 3;
  let leapt = false;
  f.runUntil(() => (leapt ||= u.data.act?.kind === 'crouch' || u.state === S.JUMP), 2500);
  ok(!leapt, 'both blades gone: it never leaps');
}

// --- slash: hits who stays, misses who gets behind it ------------------------------------------
{
  let u = scene(1.7);
  ok(f.runUntil(() => u.state === S.WINDUP, 1500) < 1500, 'in reach it winds up a slash');
  eq(soldier.hp, 100, 'no damage during the windup');
  ok(f.runUntil(() => soldier.hp < 100, 1500) < 1500, 'then the cut lands');
  near(100 - soldier.hp, combatDamage(SCYTHE.slash.damage), 'for slash damage', 1.5);

  u = scene(1.7);
  f.runUntil(() => u.state === S.WINDUP, 1500);
  f.run(SCYTHE.slash.lockMs + 60);
  place(soldier, u.x + 1.6, u.z);
  f.runUntil(() => u.state === S.ATTACK, 800);
  f.run(SCYTHE.slash.cutMs + 120);
  eq(soldier.hp, 100, 'getting behind it after the facing locks dodges the cut');
}

// --- core zones: upright and leaning into the sprint ---------------------------------------------
{
  const u = scene(60);
  park();
  soldier.bot = true;
  const shot = (state, y) => {
    Object.assign(u, { x: 390.5, y: GROUND, z: 30.5, yaw: 0, state, hp: 160 });
    u.body.hist.length = 0;
    u.body.record(game.now);
    fireMountedRay(soldier, [390.5, GROUND + y, 24.5], [0, 0, 1], { damage: 20, cls: 'small', range: 40, key: 'test' }, game.contexts.combat);
    return (160 - u.hp) / combatDamage(20);
  };
  near(shot(S.IDLE, 1.4), 2.5, 'upright: the chest core is weak', 0.1);
  near(shot(S.WINDUP, 1.45), 2.5, 'windup: the chest core is weak', 0.1);
  near(shot(S.IDLE, 1.2), 2.5, 'upright: the lower half of the core is weak too', 0.1);
  near(shot(S.MOVE, 1.08), 2.5, 'sprinting: the dropped core is weak', 0.1);
  near(shot(S.STAGGER, 1.1), 2.5 * SCYTHE.punish, 'dug in: the core is open', 0.15);
  near(shot(S.IDLE, 0.45), 1, 'the legs are plain', 0.1);
  soldier.bot = false;
}

// --- blocked: it hacks at the wall -----------------------------------------------------------------
{
  clear();
  park();
  for (let x = 318; x <= 350; x++) for (let y = GROUND; y < GROUND + 7; y++) {
    for (let z = 0; z < 52; z++) f.world.setBlock(x, y, z, 1);
    for (let z = 68; z < SZ; z++) f.world.setBlock(x, y, z, 1);
  }
  const walls = [];
  for (let i = 0; i < 4; i++) {
    const placed = f.policy.structures.place('wall', { x: 334, y: GROUND, z: 54 + i * 4 }, 0, null, { free: true, instant: true });
    ok(placed.ok, `wall ${i} placed: ${placed.reason}`);
    walls.push(placed.structure);
  }
  units.nav.configure(f.policy.lines.region(f.world.dimensions), f.policy.lines.objective());
  const u = units.spawn('scythe', 338.5, GROUND, 60.5);
  let hacked = false;
  f.runUntil(() => (hacked ||= u.state === S.ATTACK && u.data.act?.kind === 'hack') && walls.some(s => s.hp < s.maxHp), 9000);
  ok(hacked, 'a wall in the way gets ATTACK swings');
  ok(walls.some(s => s.hp < s.maxHp), 'that damage it');
  ok(u.x > 334.5, 'and it does not jump a 3 m wall');
  clear();
  const top = Math.max(...walls[1].cells.map(c => c[1])) + 1;
  Object.assign(soldier, { x: 334.5, y: top, z: 59.5, hp: 100, state: 'alive' });
  const v = units.spawn('scythe', 336.6, GROUND, 59.5, { yaw: Math.PI / 2 });
  v.data.leapAt = Infinity;
  hacked = false;
  f.runUntil(() => {
    Object.assign(soldier, { x: 334.5, y: top, z: 59.5, vx: 0, vy: 0, vz: 0 });
    return (hacked ||= v.data.act?.kind === 'hack');
  }, 5000);
  ok(hacked, `a soldier up on the wall (${top - GROUND} m) gets the wall cut down under them`);
}

eq(units.errors, 0, `no behavior errors: ${units.lastError?.stack}`);
console.log(`invasion scythe: ${checks} checks passed`);
