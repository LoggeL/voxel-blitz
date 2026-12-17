// SERAPH on a synthetic map: telegraphed strafing run, rocket boxes, rotors, the crash spiral.
//   node tools/invasion/units/seraph-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';
import { TUNE } from '../../../server/modes/conquest/invasion/units/behaviors/seraph.js';
import { muzzleOf } from '../../../shared/invasion/units/seraph.js';
import { UNIT_STATE } from '../../../shared/invasion/wire.js';
import { rayPlayerHitboxes } from '../../../shared/player-hitboxes.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

const SX = 420, SY = 48, SZ = 120, GROUND = 2;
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
const api = units.api;
const victim = f.soldier('h1', 290.5, 60.5);
// The test reads where rockets go; the soldier only has to stay a valid target.
victim.takeDamage = () => false;
const settleFx = () => f.run(TICK_MS * 4);
const reset = () => { for (const u of units.list()) units.kill(u, { silent: true }); units.ordnance.length = 0; f.run(TICK_MS * 4); f.events.length = 0; };
const spawn = () => {
  const u = units.spawn('seraph', 318.5, GROUND + 16, 28.5, { force: true });
  u.data.next = game.now;
  return u;
};
const breakPart = (u, id) => {
  const zone = u.def.zones.find(z => z.id === id);
  u.body.markHit(id, null, 'explosive').takeDamage((zone.hp + 5) / (zone.weak ?? 1), false, victim, 'rocket');
};

// --- the run: line up, rings, hold, strafe, bank away -----------------------------------------
{
  const u = spawn();
  ok(f.runUntil(() => u.state === UNIT_STATE.WINDUP, 20000) < 20000, 'it lines up a run (WINDUP)');
  settleFx();
  const rings = f.fx('telegraph').filter(row => row[6] === 'rocket');
  eq(rings.length, TUNE.run.rockets, 'one ring per rocket, all shown when the windup starts');
  ok(rings.every(row => Math.abs(row[1] - victim.x) < 1.5), 'the rings lie on a lane parallel to the defensive line, through the defender');
  const zs = rings.map(row => row[3]);
  ok(Math.max(...zs) - Math.min(...zs) > TUNE.run.length - 1 && Math.min(...zs) < victim.z && Math.max(...zs) > victim.z, 'the lane spans the defender');
  ok(rings.every(row => row[5] >= TUNE.run.windupMs + 500), 'the earliest impact is well over two seconds out');
  const origins = [], missile = api.missile;
  api.missile = (unit, o) => {
    origins.push([o.from, api.localToWorld(unit, muzzleOf(origins.length & 1 ? 'podR' : 'podL', unit.aimPitch))]);
    return missile(unit, o);
  };
  f.run(TUNE.run.windupMs - 400);
  eq(u.state, UNIT_STATE.WINDUP, 'it hangs there for the whole windup');
  eq(f.fx('missile').length, 0, 'nothing is fired during the windup');
  ok(f.runUntil(() => u.state === UNIT_STATE.ATTACK, 1500) < 1500, 'then it attacks');
  const z0 = u.z;
  ok(f.runUntil(() => u.state === UNIT_STATE.MOVE, 12000) < 12000, 'the run ends in MOVE');
  settleFx();
  api.missile = missile;
  ok(origins.length === TUNE.run.rockets && origins.every(([a, b]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 0.01), 'rockets leave from the tube faces of the firing pose');
  ok(Math.abs(u.z - z0) > TUNE.run.length, 'it flew the lane');
  const shots = f.fx('missile');
  eq(shots.length, TUNE.run.rockets, 'both boxes emptied');
  ok(f.fx('custom').filter(row => row[3] === 'launch').length === TUNE.run.rockets, 'each launch reaches the model');
  ok(shots.every(row => rings.some(r => Math.abs(r[1] - row[6]) < 0.1 && Math.abs(r[3] - row[8]) < 0.1)), 'every rocket is aimed at a ring');
  f.run(1500);
  const booms = f.fx('boom').filter(row => row[5] === 'rocket');
  eq(booms.length, TUNE.run.rockets, 'every rocket lands');
  ok(booms.every(row => rings.some(r => Math.hypot(r[1] - row[1], r[3] - row[3]) < 1.6)), 'and lands inside its ring');
  const x0 = u.x;
  f.run(900);
  ok(u.x > x0 + 4, 'it banks away east');
  reset();
}

// --- zones: the rocket boxes can be shot on their own -----------------------------------------
{
  const u = spawn();
  u.yaw = 0;
  const at = (lx, ly) => rayPlayerHitboxes([u.x + lx, u.y + ly, u.z - 12], { x: 0, y: 0, z: 1 }, u.body, 40)?.zone;
  eq(at(-0.8, 0.7), 'podL', 'left box from the front');
  eq(at(0.8, 0.7), 'podR', 'right box from the front');
  eq(at(0, 1.5), 'hull', 'hull between them');
  eq(at(2.0, 1.95), 'fanFR', 'rotor on the corner');
  eq(at(0.98, 1.9), 'wingR', 'wing arm between hull and rotor');
  reset();
}

// --- losing a box breaks off the windup and halves the next salvo -----------------------------
{
  const u = spawn();
  ok(f.runUntil(() => u.state === UNIT_STATE.WINDUP, 20000) < 20000, 'winding up');
  breakPart(u, 'podL');
  eq(u.state, UNIT_STATE.STAGGER, 'a destroyed box staggers it out of the windup');
  f.run(TUNE.run.windupMs + 500);
  settleFx();
  eq(f.fx('missile').length, 0, 'the run is called off');
  f.events.length = 0;
  u.data.next = game.now;
  ok(f.runUntil(() => u.state === UNIT_STATE.WINDUP, 25000) < 25000, 'it tries again');
  settleFx();
  eq(f.fx('telegraph').filter(row => row[6] === 'rocket').length, TUNE.run.rockets / 2, 'half the rings');
  ok(f.runUntil(() => u.state === UNIT_STATE.MOVE, 16000) < 16000, 'second run done');
  settleFx();
  eq(f.fx('missile').length, TUNE.run.rockets / 2, 'half the rockets');
  reset();
}

// --- two rotors: spiral, ring at the impact point, explosion on the ground --------------------
{
  const u = spawn();
  f.run(1500);
  breakPart(u, 'fanFL');
  eq(u.state, UNIT_STATE.STAGGER, 'the first rotor staggers it');
  ok(u.alive && !u.motion, 'one rotor gone still flies');
  f.run(TUNE.rotor.staggerMs + 500);
  ok(u.alive && u.state === UNIT_STATE.MOVE, 'and it recovers');
  f.events.length = 0;
  const y0 = u.y;
  breakPart(u, 'fanRR');
  eq(u.motion?.kind, 'crash', 'the second rotor brings it down');
  eq(u.state, UNIT_STATE.DYING, 'in DYING, for the model');
  settleFx();
  const mark = f.fx('telegraph').find(row => row[6] === 'rocket');
  ok(mark && mark[4] === TUNE.crash.radius, 'the impact point gets a ring');
  const path = [];
  f.runUntil(() => { if (u.alive) path.push([u.x, u.y, u.z]); return !u.alive; }, 8000);
  ok(!u.alive, 'it ends on the ground');
  settleFx();
  ok(y0 - path.at(-1)[1] > 10 && path.at(-1)[1] < GROUND + 2.5, `it fell all the way (${path.at(-1)[1].toFixed(1)})`);
  let turned = 0;
  for (let i = 8; i < path.length; i += 4) {
    const a = Math.atan2(path[i - 4][2] - path[i - 8][2], path[i - 4][0] - path[i - 8][0]);
    const b = Math.atan2(path[i][2] - path[i - 4][2], path[i][0] - path[i - 4][0]);
    turned += Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)));
  }
  ok(turned > Math.PI, `the path spirals (${turned.toFixed(1)} rad)`);
  const boom = f.fx('boom').find(row => row[4] === TUNE.crash.radius);
  ok(boom, 'it explodes');
  ok(Math.hypot(boom[1] - mark[1], boom[3] - mark[3]) < 3, `inside its ring (${Math.hypot(boom[1] - mark[1], boom[3] - mark[3]).toFixed(1)} m off)`);
  reset();
}

// --- a killing blow is a crash too, and the wreck hurts the Choir -----------------------------
{
  const u = spawn();
  f.run(500);
  u.body.markHit('hull', null, 'explosive').takeDamage(5000, false, victim, 'rocket');
  ok(u.alive && u.motion?.kind === 'crash' && u.hp === 1, 'a lethal hit starts the crash instead of deleting it');
  ok(f.runUntil(() => !u.alive, 8000) < 8000, 'and it dies on impact');
  reset();
}

// --- both boxes gone: a telegraphed dive ------------------------------------------------------
{
  const u = spawn();
  u.data.next = game.now + 60000;
  f.run(300);
  breakPart(u, 'podL');
  breakPart(u, 'podR');
  f.run(TUNE.box.staggerMs + 300);
  f.events.length = 0;
  u.data.next = game.now;
  ok(f.runUntil(() => u.state === UNIT_STATE.WINDUP, 2000) < 2000, 'with no boxes it winds up a dive');
  settleFx();
  const mark = f.fx('telegraph').find(row => row[6] === 'rocket');
  ok(mark && Math.hypot(mark[1] - victim.x, mark[3] - victim.z) < 1, 'ring on the defender');
  ok(mark[5] > TUNE.dive.windupMs, 'with time to get out');
  ok(f.runUntil(() => u.state === UNIT_STATE.SPECIAL, 3000) < 3000, 'the dive has its own state, which the model draws burning');
  ok(f.runUntil(() => !u.alive, 14000) < 14000, 'it dives in and explodes');
  settleFx();
  const boom = f.fx('boom').find(row => row[4] === TUNE.dive.radius);
  ok(boom && Math.hypot(boom[1] - mark[1], boom[3] - mark[3]) < TUNE.dive.radius, 'on the marked spot');
}

eq(units.errors, 0, `no behavior errors: ${units.lastError?.stack ?? ''}`);
console.log(`seraph: ${checks} checks passed`);
