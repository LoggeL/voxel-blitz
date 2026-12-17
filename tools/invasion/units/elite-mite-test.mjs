// ASCENDED MITE: the rebound pounce after a whiff, its tell, and both counters, on a synthetic map.
//   node tools/invasion/units/elite-mite-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';
import { UNIT_STATE as S } from '../../../shared/invasion/wire.js';
import client from '../../../public/js/invasion/units/elite/mite.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

const SX = 200, SY = 40, SZ = 120, GROUND = 2;
const spot = (x, z) => ({ x: x + 0.5, y: GROUND, z: z + 0.5 });
const ring = (x, z) => Array.from({ length: 8 }, (_, i) => ({ ...spot(x + i, z), yaw: 0 }));
const mapMeta = {
  id: 'longwatch', dimensions: { sx: SX, sy: SY, sz: SZ },
  spawns: { conquest: { alpha: ring(30, 60), bravo: ring(180, 60) } },
  invasion: { forge: null, lines: [{
    n: 1, name: 'LINE 1', flag: 'E', post: { ...spot(70, 60), radius: 12 }, buildZone: { x0: 70, z0: 20, x1: 130, z1: 100 },
    spawns: [{ side: 'center', x: 160, z: 52, w: 16, d: 14 }], deploy: ring(45, 60), airEntry: [{ x: 180, y: 26, z: 60 }], vehiclePads: [],
  }] },
  conquest: { version: 2, bases: {}, combatArea: { minX: 2, maxX: SX - 2, minZ: 2, maxZ: SZ - 2 }, vehicleSpawns: [],
    flags: [{ id: 'E', name: 'Flag E', ...spot(70, 60), radius: 12, home: 'alpha', spawns: ring(45, 60) }] },
};
const world = {
  dimensions: { sx: SX, sy: SY, sz: SZ },
  getBlock: (x, y, z) => (x < 0 || z < 0 || x >= SX || z >= SZ || y < GROUND ? 1 : 0),
  setBlock: () => false,
  findSpawns: () => [spot(20, 20)],
};
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world, broadcast() {} });
const units = game.mode.policy.units;
const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
const runUntil = (test, ms) => { let t = 0; while (t < ms && !test()) { game.step(TICK_MS); t += TICK_MS; } return t; };
const clear = () => { for (const u of units.list()) units.kill(u, { silent: true }); };

run(100);
game.addClient('h1', 'h1');
const p = game.entities.get('h1');
const place = (x, z) => Object.assign(p, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0, lastDamage: null });
place(150.5, 100.5);

/** A mite that has leapt at the soldier and will miss: he steps aside as it takes off. */
function whiff(opts = { elite: true }) {
  clear();
  place(150.5, 100.5);
  run(400);
  place(150.5, 100.5);
  const u = units.spawn('mite', 156.5, GROUND, 100.5, { force: true, ...opts });
  u.data.leapAt = 0;
  ok(runUntil(() => u.state === S.JUMP, 3500) < 3500, 'it leaps');
  p.z += 4.5;
  ok(runUntil(() => !u.motion, 2500) < 2500, 'the first leap ends');
  eq(p.hp, 100, 'and misses');
  run(120);
  return u;
}

{
  const u = whiff({ elite: false });
  eq(u.state, S.STAGGER, 'an ordinary mite lies there after a miss');
  let special = false;
  runUntil(() => { special ||= u.state === S.SPECIAL; return false; }, 900);
  ok(!special, 'and never rebounds');
}
{
  const u = whiff();
  eq(u.elite?.scale, 1.35, 'ascended mites are 35% larger');
  eq(u.state, S.SPECIAL, 'an ascended mite flares up instead of going down');
  const tell = runUntil(() => u.state === S.JUMP, 2000);
  ok(tell >= 450 && tell < 1100, `the flare is long enough to react to (${Math.round(tell)} ms)`);
  eq(p.hp, 100, 'no damage during the tell');
  ok(runUntil(() => !u.motion, 2500) < 2500, 'the rebound lands');
  ok(p.hp < 100 && u.state === S.ATTACK, 'and bites a soldier who stood still after the first dodge');
}
{
  const u = whiff();
  ok(runUntil(() => u.state === S.JUMP, 2000) < 2000, 'second pounce');
  p.z += 5;
  ok(runUntil(() => !u.motion, 2500) < 2500, 'it ends');
  eq(p.hp, 100, 'a second sidestep beats it');
  eq(u.state, S.STAGGER, 'the second miss puts it down');
  run(1300);
  eq(u.state, S.STAGGER, 'for much longer than an ordinary whiff, without a third pounce');
}
{
  const u = whiff();
  run(200);
  eq(u.state, S.SPECIAL, 'still flaring');
  u.body.markHit(null, null, 'small').takeDamage(12, false, p, 'test');
  ok(u.alive && u.state === S.STAGGER, 'a hit into the flare knocks it flat');
  let jumped = false;
  runUntil(() => { jumped ||= u.state === S.JUMP; return false; }, 1500);
  ok(!jumped, 'and the rebound does not happen');
}
{
  const u = whiff();
  p.state = 'dead'; p.respawnAt = Infinity;
  let jumped = false;
  runUntil(() => { jumped ||= u.state === S.JUMP; return false; }, 1500);
  ok(!jumped && u.state !== S.SPECIAL, 'it drops the pounce when its soldier is gone');
}
{
  const bursts = [];
  const ctx = { fx: { sparks: (...a) => bursts.push(a) } };
  const u = { state: S.SPECIAL, x: 1, y: 2, z: 3, data: {} };
  client.frame(u, 0.05, ctx);
  ok(bursts.length === 1, 'embers while flaring');
  client.frame(u, 0.03, ctx);
  ok(bursts.length === 1, 'throttled');
  client.frame({ ...u, state: S.MOVE, data: {} }, 0.2, ctx);
  ok(bursts.length === 1, 'and none otherwise');
}
eq(units.errors, 0, `nothing threw: ${units.lastError?.stack ?? ''}`);
console.log(`elite mite: ${checks} checks passed`);
