// ASCENDED BELLRINGER, last rites: a body kill lights its own charge instead of dropping it. Shooting the rest off
// makes a dud, the bell cooks it off, doing nothing lets it detonate.
//   node tools/invasion/units/elite-bellringer-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';
import { BELLRINGER as B } from '../../../server/modes/conquest/invasion/units/behaviors/bellringer.js';
import { RITES } from '../../../server/modes/conquest/invasion/units/elite/bellringer.js';
import client from '../../../public/js/invasion/units/elite/bellringer.js';
import { UNIT_STATE } from '../../../shared/invasion/wire.js';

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
const flagRow = (id, x) => ({ id, name: `Flag ${id}`, ...spot(x, 60), radius: 12, home: 'alpha', spawns: ring(x - 25, 60) });
const mapMeta = {
  id: 'longwatch', dimensions: { sx: SX, sy: SY, sz: SZ },
  spawns: { conquest: { alpha: ring(30, 60), bravo: ring(400, 60) } },
  invasion: { lines: [lineRow(1, 'E', 290), lineRow(2, 'D', 180), lineRow(3, 'C', 70)], forge: null },
  conquest: { version: 2, bases: {}, combatArea: { minX: 2, maxX: SX - 2, minZ: 2, maxZ: SZ - 2 }, vehicleSpawns: [],
    flags: [flagRow('C', 70), flagRow('D', 180), flagRow('E', 290)] },
};
const cells = new Uint8Array(SX * SY * SZ);
cells.fill(1, 0, GROUND * SZ * SX);
const inside = (x, y, z) => x >= 0 && z >= 0 && x < SX && z < SZ && y >= 0 && y < SY;
const world = {
  dimensions: { sx: SX, sy: SY, sz: SZ },
  getBlock: (x, y, z) => (inside(x, y, z) ? cells[(y * SZ + z) * SX + x] : y >= SY ? 0 : 1),
  setBlock(x, y, z, id) { if (!inside(x, y, z)) return false; cells[(y * SZ + z) * SX + x] = id; return true; },
  findSpawns: () => [spot(20, 20)],
};

const events = [];
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world,
  broadcast: snap => { events.push(...snap.events); game.lastSnapshot = snap; } });
const policy = game.mode.policy, units = policy.units;
const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
const runUntil = (test, ms) => { let t = 0; while (t < ms && !test()) { game.step(TICK_MS); t += TICK_MS; } return t; };
const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
run(100);
game.addClient('h1', 'h1');
const shooter = game.entities.get('h1');
Object.assign(shooter, { x: 40.5, y: GROUND, z: 110.5, hp: 100, state: 'alive', bot: true, spawnProtected: false, spawnProtectedUntil: 0 });
const reset = () => {
  for (const u of units.list()) units.kill(u, { silent: true });
  for (const s of policy.structures.list()) policy.structures.remove(s.id);
  units.ordnance.length = 0;
  run(TICK_MS * 2);
  events.length = 0;
};
const hit = (u, zone, amount, cls = 'small') => {
  const lethal = u.body.markHit(zone, null, cls).takeDamage(amount, false, shooter, 'test');
  if (lethal) game.killPlayer(u.body, shooter, 'test', false);
  return lethal;
};
const ringer = (x, z, elite = true) => units.spawn('bellringer', x, GROUND, z, { force: true, yaw: 0, elite });
/** Stands where it was put until its fuse is lit; from then on the real behavior runs. */
const idle = u => {
  const real = u.behavior;
  u.behavior = { ...real, update(o, api, dt) { if (o.data.fuseAt || o.data.blown) real.update(o, api, dt); } };
  return u;
};

// --- ordinary: a body kill is final
{
  reset();
  ok(hit(idle(ringer(360.5, 60.5, false)), 'body', 5000), 'an ordinary bellringer drops');
}

// --- the tell: the killing blow lights the charge, and the rest of that burst does not snuff it
{
  reset();
  const u = idle(ringer(360.5, 60.5));
  run(TICK_MS * 2);
  events.length = 0;
  ok(!hit(u, 'body', 5000) && u.alive, 'ascended: the killing blow does not drop it');
  eq(u.state, UNIT_STATE.WINDUP, 'it plants and tolls where it stands');
  eq(u.hp, Math.round(u.maxHp * RITES.hold), 'it holds on with part of its health');
  ok(!hit(u, 'body', 5000) && u.alive, 'the same burst cannot snuff it');
  run(TICK_MS * 3);
  ok(fx('telegraph').some(r => r[6] === 'bell' && r[5] > B.fuseMs - 200), 'a bell ring fills over the fuse');
  ok(fx('custom').some(r => r[1] === u.n && r[3] === 'toll'), 'and it tolls');

  // --- left alone, it detonates
  ok(!fx('boom').length, 'no blast before the ring is full');
  ok(runUntil(() => u.state === UNIT_STATE.ATTACK, B.fuseMs + 500) < B.fuseMs + 500, 'left alone, it detonates');
  run(TICK_MS * 3);
  ok(fx('boom').length >= 1, 'with its charge');
}

// --- counter 1: shoot the rest off through the body, late in a real toll against a wall
{
  reset();
  const placed = policy.structures.place('wall', { x: 334, y: GROUND, z: 58 }, 0, null, { free: true, instant: true });
  ok(placed.ok, `wall placed: ${placed.reason}`);
  const s = placed.structure, u = ringer(340.5, 60.5);
  ok(runUntil(() => u.state === UNIT_STATE.WINDUP, 8000) < 8000, 'planted');
  run(2000);
  ok(!hit(u, 'body', 5000), 'killing blow in the last half second');
  ok(u.data.fuseAt - game.now >= RITES.minMs - TICK_MS, 'the fuse is stretched so there is time to answer');
  run(RITES.graceMs + TICK_MS * 2);
  events.length = 0;
  ok(hit(u, 'body', 5000) && !u.alive, 'emptied through the body it dies, once only');
  run(2500);
  eq(s.hp, s.maxHp, 'a dud: the wall is untouched');
  ok(!fx('boom').length, 'no blast');
}

// --- counter 2: the bell cooks it off at once, on the Choir
{
  reset();
  const u = idle(ringer(360.5, 60.5));
  const friend = units.spawn('acolyte', 363, GROUND, 60.5, { force: true });
  friend.behavior = { ...friend.behavior, update() {} };
  ok(!hit(u, 'body', 5000), 'lit');
  events.length = 0;
  ok(hit(u, 'bell', 500) && !u.alive, 'breaking the bell drops it, even inside the grace');
  run(B.cookoff.delayMs + 300);
  eq(fx('boom').length, 1, 'it cooks off');
  ok(!friend.alive, 'on the unit next to it');
}

// --- an explosive kill is not held
{
  reset();
  ok(hit(idle(ringer(360.5, 60.5)), 'body', 5000, 'explosive'), 'an explosive killing blow drops it at once');
}

// --- client: embers only when it is hurt
{
  let sparks = 0;
  const ctx = { partPoint: () => [0, 0, 0], fx: { sparks: (x, y, z, n) => { sparks += n; } } };
  client.frame({ dist: 10, hp: 1, state: UNIT_STATE.MOVE, data: {} }, 1, ctx);
  eq(sparks, 0, 'no embers at full health');
  client.frame({ dist: 10, hp: 0.3, state: UNIT_STATE.WINDUP, data: {} }, 0.2, ctx);
  ok(sparks > 0, 'embers pour off it while it tolls on its last health');
}

eq(units.errors, 0, `no hook or behavior threw: ${units.lastError?.stack ?? ''}`);
console.log(`elite bellringer: ${checks} checks passed`);
