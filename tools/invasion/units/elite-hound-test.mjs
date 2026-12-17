// ASCENDED HOUND on a synthetic map: the rebound after a dodged pounce, and the answers to it.
//   node tools/invasion/units/elite-hound-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';
import { HOUND } from '../../../server/modes/conquest/invasion/units/behaviors/hound.js';
import { REBOUND } from '../../../server/modes/conquest/invasion/units/elite/hound.js';
import { UNIT_STATE as S } from '../../../shared/invasion/wire.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

const SX = 420, SY = 40, SZ = 120, GROUND = 2;
const spot = (x, z) => ({ x: x + 0.5, y: GROUND, z: z + 0.5 });
const around = (x, z) => Array.from({ length: 8 }, (_, i) => ({ ...spot(x + Math.round(Math.cos(i * Math.PI / 4) * 5), z + Math.round(Math.sin(i * Math.PI / 4) * 5)), yaw: 0 }));
const lineRow = (n, flag, x) => ({
  n, name: `LINE ${n}`, flag, post: { ...spot(x, 60), radius: 12 },
  buildZone: { x0: x, z0: 20, x1: x + 70, z1: 100 },
  spawns: [{ side: 'north', x: x + 100, z: 30, w: 16, d: 14 }, { side: 'center', x: x + 100, z: 52, w: 16, d: 14 }, { side: 'south', x: x + 100, z: 76, w: 16, d: 14 }],
  deploy: around(x - 25, 60), airEntry: [{ x: x + 110, y: 26, z: 60 }], vehiclePads: [],
});
const flagRow = (id, x) => ({ id, name: `Flag ${id}`, ...spot(x, 60), radius: 12, home: 'alpha', spawns: around(x - 25, 60) });
const mapMeta = {
  id: 'longwatch', dimensions: { sx: SX, sy: SY, sz: SZ },
  spawns: { conquest: { alpha: around(30, 60), bravo: around(400, 60) } },
  invasion: { lines: [lineRow(1, 'E', 290), lineRow(2, 'D', 180), lineRow(3, 'C', 70)], forge: null },
  conquest: { version: 2, bases: {}, combatArea: { minX: 2, maxX: SX - 2, minZ: 2, maxZ: SZ - 2 }, vehicleSpawns: [],
    flags: [flagRow('C', 70), flagRow('D', 180), flagRow('E', 290)] },
};
const world = {
  dimensions: { sx: SX, sy: SY, sz: SZ },
  getBlock: (x, y, z) => (x < 0 || z < 0 || x >= SX || z >= SZ || y < GROUND ? 1 : 0),
  setBlock: () => false,
  findSpawns: () => [spot(20, 20)],
};

const events = [];
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world,
  broadcast: snap => { events.push(...snap.events); } });
const units = game.mode.policy.units;
const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
const runUntil = (test, ms) => { let t = 0; while (t < ms && !test()) { game.step(TICK_MS); t += TICK_MS; } return t < ms; };
const rings = () => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === 'telegraph' && row[6] === 'core');
run(100);
game.addClient('h1', 'h1');
const victim = game.entities.get('h1');
victim.bot = true;
const stand = (z, x = 328.5) => Object.assign(victim, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0, lastDamage: null });
const reset = (opts = { elite: true }) => {
  for (const u of units.list()) units.kill(u, { silent: true });
  stand(60.5);
  run(TICK_MS * 2);
  events.length = 0;
  const u = units.spawn('hound', 339.5, GROUND, 60.5, { yaw: Math.PI / 2, ...opts });
  u.data.pounceAt = game.now;
  return u;
};
/** Waits for the next ring, steps the soldier to `z` and waits until the pounce has come down. */
const dodge = (u, z, what) => {
  const seen = rings().length;
  ok(runUntil(() => rings().length > seen, 4000), `${what}: ring`);
  stand(z);
  ok(runUntil(() => u.state === S.JUMP, 3000), `${what}: it jumps at the mark`);
  ok(runUntil(() => u.state !== S.JUMP, 4000), `${what}: it comes down`);
  eq(victim.hp, 100, `${what}: and hurts nobody`);
};

// an ordinary hound skids
{
  const u = reset({});
  dodge(u, 66.5, 'ordinary');
  eq(u.state, S.STAGGER, 'an ordinary hound skids after the miss');
}

// the ascended one crouches again, rings the new position, and is spent only after a second miss
{
  const u = reset();
  dodge(u, 66.5, 'first');
  eq(u.state, S.WINDUP, 'the ascended one lands straight back in the crouch');
  ok(u.data.pounce?.rebound && u.data.pounce.id === 'h1', 'on the same soldier');
  const before = rings().length;
  run(HOUND.pounce.lockMs - TICK_MS * 3);
  eq(rings().length, before, 'there is a moment before the second mark is fixed');
  ok(runUntil(() => rings().length > before, 1500) && u.state === S.WINDUP, 'then a second ring, still crouched');
  const [, rx, , rz, , ms] = rings().at(-1);
  ok(Math.hypot(rx - victim.x, rz - victim.z) < 1, 'where the soldier dodged to');
  ok(ms >= 900, `with time to step out again (${ms} ms)`);
  stand(58.5);
  ok(runUntil(() => u.state === S.JUMP, 3000), 'second jump');
  ok(runUntil(() => u.state !== S.JUMP, 4000), 'second landing');
  eq(victim.hp, 100, 'two dodges cost nothing');
  eq(u.state, S.STAGGER, 'the second miss ends it: no third pounce');
  ok(u.stateUntil - game.now > REBOUND.spentMs - 200, 'and it lies open much longer than a plain skid');
}

// standing still after one dodge is punished
{
  const u = reset();
  dodge(u, 66.5, 'one dodge');
  ok(runUntil(() => u.state === S.ATTACK, 5000), 'the second pounce lands on a soldier who stopped moving');
  ok(victim.hp < 100, 'and hurts');
}

// the low core breaks the second crouch
{
  const u = reset();
  dodge(u, 66.5, 'break');
  eq(u.state, S.WINDUP, 'crouched again');
  u.body.markHit('core_low', null, 'small').takeDamage(25, false, victim, 'test');
  eq(u.state, S.STAGGER, 'a hit on the low core breaks the rebound');
  ok(!u.data.pounce && !u.motion, 'no second leap is pending');
}

// out of pounce range there is no second one
{
  const u = reset();
  dodge(u, 60.5 + HOUND.pounce.max + 8, 'far');
  eq(u.state, S.STAGGER, 'prey out of range: the plain skid');
  ok(!u.data.pounce?.rebound, 'and no rebound');
}

eq(units.errors, 0, `no hook threw: ${units.lastError?.stack ?? ''}`);
console.log(`invasion elite hound: ${checks} checks passed`);
