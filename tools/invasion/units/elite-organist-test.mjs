// ASCENDED ORGANIST on a synthetic map: its counter-battery shell. Ring on the shooter's spot, one shell when the
// ring is full; moving out, staying close or making it misfire beats it.
//   node tools/invasion/units/elite-organist-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';
import { ORGANIST as O } from '../../../server/modes/conquest/invasion/units/behaviors/organist.js';
import { COUNTER as C } from '../../../server/modes/conquest/invasion/units/elite/organist.js';
import { UNIT_STATE as S } from '../../../shared/invasion/wire.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };

const SX = 420, SY = 40, SZ = 120, GROUND = 2;
const spot = (x, z) => ({ x: x + 0.5, y: GROUND, z: z + 0.5 });
const ring = (x, z) => Array.from({ length: 8 }, (_, i) => ({ ...spot(x + Math.round(Math.cos(i * Math.PI / 4) * 5), z + Math.round(Math.sin(i * Math.PI / 4) * 5)), yaw: 0 }));
const mapMeta = {
  id: 'longwatch', dimensions: { sx: SX, sy: SY, sz: SZ },
  spawns: { conquest: { alpha: ring(30, 60), bravo: ring(400, 60) } },
  invasion: { forge: null, lines: [{
    n: 1, name: 'LINE 1', flag: 'E', post: { ...spot(200, 60), radius: 12 }, buildZone: { x0: 200, z0: 20, x1: 270, z1: 100 },
    spawns: [{ side: 'center', x: 300, z: 52, w: 16, d: 14 }], deploy: ring(175, 60), airEntry: [{ x: 310, y: 26, z: 60 }], vehiclePads: [],
  }] },
  conquest: { version: 2, bases: {}, combatArea: { minX: 2, maxX: SX - 2, minZ: 2, maxZ: SZ - 2 }, vehicleSpawns: [],
    flags: [{ id: 'E', name: 'Flag E', ...spot(200, 60), radius: 12, home: 'alpha', spawns: ring(175, 60) }] },
};
const world = {
  dimensions: { sx: SX, sy: SY, sz: SZ },
  getBlock: (x, y, z) => (x < 0 || z < 0 || x >= SX || z >= SZ || y < GROUND ? 1 : 0),
  setBlock: () => false,
  findSpawns: () => [spot(20, 20)],
};

function fixture(opts = { elite: true }) {
  const events = [];
  const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world,
    broadcast: snap => { events.push(...snap.events); } });
  const units = game.mode.policy.units;
  const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
  const runUntil = (test, ms) => { let t = 0; while (t < ms && !test()) { game.step(TICK_MS); t += TICK_MS; } return t; };
  const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
  run(100);
  const u = units.spawn('organist', 330.5, GROUND, 60.5, { yaw: Math.PI / 2, force: true, ...opts });
  game.addClient('h1', 'h1');
  const p = game.entities.get('h1');
  const stand = (x, z) => Object.assign(p, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive',
    spawnProtected: false, spawnProtectedUntil: 0, lastDamage: null });
  stand(u.x - 55, 95.5);
  const shoot = (zone = 'body', amount = 40, weapon = 'rifle') => u.body.markHit(zone, null, 'small').takeDamage(amount, false, p, weapon);
  const rings = () => fx('telegraph').filter(row => row[6] === C.style);
  const answers = () => fx('lob').filter(row => Math.hypot(row[5] - p.data0.x, row[7] - p.data0.z) < 0.1);
  p.data0 = { x: p.x, z: p.z };
  const open = () => ok(runUntil(() => u.state === S.SPECIAL, 15000) < 15000, 'the pipes open');
  return { game, units, u, p, run, runUntil, fx, stand, shoot, rings, answers, open };
}
const clean = f => ok(f.units.errors === 0, `nothing threw: ${f.units.lastError?.stack ?? ''}`);
const total = C.leadMs + C.flightMs;

// --- ordinary organists do not answer
{
  const f = fixture({ elite: false });
  f.open();
  f.shoot();
  f.run(total + 400);
  ok(!f.rings().length && !f.answers().length, 'an ordinary organist has no counter-battery');
  clean(f);
}

// --- the trick: a ring on the firing spot, then one shell, which hurts whoever stayed
{
  const f = fixture();
  ok(f.u.elite, 'it spawns ascended');
  f.run(400);
  f.shoot();
  f.run(200);
  ok(!f.rings().length, 'it does not listen while it walks');
  f.open();
  f.shoot();
  f.run(200);
  const [r] = f.rings();
  ok(f.rings().length === 1 && Math.hypot(r[1] - f.p.x, r[3] - f.p.z) < 0.1, 'a shot from range puts a ring on the shooter');
  ok(r[4] === C.radius && r[5] === total, 'the ring fills for the whole lead and flight');
  ok(f.fx('shot').some(row => row[1] === f.u.n && row[8] === C.style && row[6] > row[3] + 5), 'and a flare leaves its pipes');
  ok(!f.answers().length, 'the shell has not left yet');
  f.shoot();
  f.run(200);
  ok(f.rings().length === 1, 'more hits do not stack rings');
  f.run(C.leadMs);
  ok(f.answers().length === 1, 'after the lead one shell flies at that spot');
  ok(f.p.hp === 100, 'no damage before the ring is full');
  ok(f.runUntil(() => f.p.hp < 100, C.flightMs + 500) < C.flightMs + 500, 'a shooter who stays is hit');
  clean(f);
}

// --- counter: shoot and move
{
  const f = fixture();
  f.open();
  f.shoot();
  f.run(900);
  ok(f.rings().length === 1, 'ring up');
  f.stand(f.p.x + 20, f.p.z - 15);
  f.run(total);
  ok(f.answers().length === 1 && f.p.hp === 100, 'a shooter who left the ring is unhurt');
  clean(f);
}

// --- counter: make it misfire before the shell has left
{
  const f = fixture();
  f.open();
  f.shoot();
  f.run(500);
  f.shoot('pipes', O.interrupt / 3 + 20);
  ok(f.u.state === S.STAGGER, 'the open core is cracked');
  f.run(total + 400);
  ok(!f.answers().length && f.p.hp === 100, 'a misfire cancels the answer');
  clean(f);
}

// --- counter: under its minimum range; and his turrets and calls do not give him away
{
  const f = fixture();
  f.open();
  f.stand(f.u.x - (O.minRange - 6), f.u.z);
  f.shoot();
  f.run(200);
  ok(!f.rings().length, 'no answer to a shooter inside its minimum range');
  f.stand(f.u.x - 55, 95.5);
  f.shoot('body', 40, 'mgturret');
  f.shoot('body', 40, 'airstrike');
  f.run(200);
  ok(!f.rings().length, 'no answer to turret or support hits');
  clean(f);
}

console.log(`elite organist: ${checks} checks passed`);
