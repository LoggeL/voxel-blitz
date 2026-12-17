// ASCENDED CENSER on a synthetic map: every shell's coal blows a second time under a flame ring,
// stepping back into the crater hurts, and hits on the core, a lost core or a kill put the coals out.
//   node tools/invasion/units/elite-censer-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';
import { CENSER as C } from '../../../server/modes/conquest/invasion/units/behaviors/censer.js';
import { REKINDLE as R } from '../../../server/modes/conquest/invasion/units/elite/censer.js';
import { UNIT_STATE as S } from '../../../shared/invasion/wire.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };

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
  invasion: { lines: [lineRow(1, 'E', 250), lineRow(2, 'D', 160), lineRow(3, 'C', 70)], forge: null },
  conquest: { version: 2, bases: {}, combatArea: { minX: 2, maxX: SX - 2, minZ: 2, maxZ: SZ - 2 }, vehicleSpawns: [],
    flags: [flagRow('C', 70), flagRow('D', 160), flagRow('E', 250)] },
};

function makeWorld() {
  const cells = new Uint8Array(SX * SY * SZ);
  const index = (x, y, z) => (y * SZ + z) * SX + x;
  cells.fill(1, 0, GROUND * SX * SZ);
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

const POST = 250.5, Z = 60.5;
const move = (p, x, z) => Object.assign(p, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0, hp: 100 });
const hit = (u, zone, amount, cls = 'small') => u.body.markHit(zone, null, cls).takeDamage(amount, false, null, 'test');

/** A censer that has just fired its whole salvo at a soldier; it will not start another. */
function salvo({ elite = true } = {}) {
  const events = [];
  const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world: makeWorld(),
    broadcast: snap => { events.push(...snap.events); } });
  const units = game.mode.policy.units;
  const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
  const runUntil = (test, ms) => { let t = 0; while (t < ms && !test()) { game.step(TICK_MS); t += TICK_MS; } return t; };
  const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
  run(100);
  game.addClient('h1', 'h1');
  const p = game.entities.get('h1');
  Object.assign(p, { state: 'alive', spawnProtected: false, spawnProtectedUntil: 0, lastDamage: null });
  move(p, POST + 10, Z);
  const taken = [];
  p.takeDamage = amount => { taken.push(amount); return false; };
  const u = units.spawn('censer', POST + 87.5, GROUND, Z, { yaw: Math.PI / 2, elite });
  assert.ok(runUntil(() => u.state === S.WINDUP, 8000) < 8000, 'the censer winds up');
  assert.ok(runUntil(() => u.data.salvo?.fired === C.shells, 4500) < 4500, 'and fires its salvo');
  run(100);
  u.data.nextAt = Infinity;
  return {
    game, units, u, p, taken, run, runUntil,
    rings: () => fx('telegraph').filter(row => row[6] === 'flame'),
    mortarRings: () => fx('telegraph').filter(row => row[6] === 'mortar'),
    blows: () => fx('boom').filter(row => row[5] === 'flame'),
    custom: name => fx('custom').filter(row => row[3] === name),
  };
}

// --- the trick: a flame ring per crater once the shell has landed, a second blast when it is full
{
  const f = salvo();
  ok(f.u.def.name === 'ASCENDED CENSER' && f.u.scale > 1.24 && f.u.scale < 1.36, 'it spawns ascended, about 30 % larger');
  ok(f.rings().length === 0, 'no flame ring while the shells are in the air');
  ok(f.runUntil(() => f.rings().length > 0, 3000) < 3000, 'the first crater lights up');
  const litAt = f.game.now;
  move(f.p, POST - 25, Z);
  f.run(1500);
  ok(f.rings().length === C.shells, 'one flame ring per shell');
  const mortar = f.mortarRings();
  ok(f.rings().every((row, i) => Math.hypot(row[1] - mortar[i][1], row[3] - mortar[i][3]) < 0.05), 'on the spots the shells hit');
  ok(f.rings().every(row => row[4] === R.radius && row[4] > C.radius && row[5] >= R.fuseMs - 100), 'wider than the mortar ring, with a 2.6 s tell');
  ok(f.blows().length === 0, 'nothing rekindles while the rings fill');
  f.run(litAt + R.fuseMs - f.game.now - 300);
  // Back into the cover too early.
  const [, x, , z] = f.rings()[0], before = f.taken.length;
  move(f.p, x, z);
  ok(f.runUntil(() => f.blows().length > 0, 800) < 800, 'then the coal blows');
  ok(f.taken.length > before, 'and hurts the soldier who stepped back into the crater');
  move(f.p, POST - 25, Z);
  const hurt = f.taken.length;
  f.run(2500);
  ok(f.blows().length === C.shells, 'every coal blows once');
  ok(f.taken.length === hurt, 'and whoever stays out is unhurt');
  f.run(4000);
  ok(f.blows().length === C.shells && f.rings().length === C.shells, 'and that is the end of it');
  ok(f.units.errors === 0, `nothing threw: ${f.units.lastError?.stack ?? ''}`);
}

// --- the counter: hit the hanging censer while the coals are out
{
  const f = salvo();
  ok(f.runUntil(() => f.rings().length > 0, 3000) < 3000, 'coals are burning');
  move(f.p, POST - 25, Z);
  hit(f.u, 'body', 400);
  hit(f.u, 'core', 40);
  f.run(100);
  ok(f.custom('interrupt').length === 0, 'hull hits and a single core hit do not put them out');
  hit(f.u, 'core', 40);
  f.run(100);
  ok(f.custom('interrupt').length === 1 && !f.units.api.partLost(f.u, 'core'), 'a third of the core does, before the core breaks');
  const lit = f.rings().length;
  f.run(7000);
  ok(f.blows().length === 0, 'no coal of that salvo blows');
  ok(f.rings().length === lit, 'and the shells still coming down light nothing');
  ok(f.units.errors === 0, `nothing threw: ${f.units.lastError?.stack ?? ''}`);
}

// --- no core, no coals; no censer, no coals
{
  const f = salvo();
  hit(f.u, 'core', 260, 'explosive');
  ok(f.units.api.partLost(f.u, 'core'), 'the core can be shot out');
  f.run(8000);
  ok(f.rings().length === 0 && f.blows().length === 0, 'without it nothing rekindles');
}
{
  const f = salvo();
  ok(f.runUntil(() => f.rings().length > 0, 3000) < 3000, 'coals are burning again');
  f.units.kill(f.u);
  f.run(6000);
  ok(f.blows().length === 0, 'and go cold with the censer that fed them');
  ok(f.units.errors === 0, `nothing threw: ${f.units.lastError?.stack ?? ''}`);
}

// --- the ordinary censer is unchanged
{
  const f = salvo({ elite: false });
  f.run(8000);
  ok(f.rings().length === 0 && f.blows().length === 0, 'an ordinary censer leaves no coals');
}

console.log(`invasion elite censer: ${checks} checks passed`);
