// ASCENDED MOTH on a synthetic map: a finished zap leaves the ring live, it discharges on a readable
// beat, and every answer works (stay out, kill the feeding drone, clip a wing, short it mid-dive).
//   node tools/invasion/units/elite-moth-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';
import { MOTH } from '../../../server/modes/conquest/invasion/units/behaviors/moth.js';
import { FIELD } from '../../../server/modes/conquest/invasion/units/elite/moth.js';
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
const runUntil = (test, ms) => { let t = 0; while (t < ms && !test()) { game.step(TICK_MS); t += TICK_MS; } return t; };
const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
const rings = ms => fx('telegraph').filter(row => row[6] === 'arc' && row[5] === ms).length;

run(100);
const SXP = 200.5, SZP = 100.5, IN = SXP, OUT = SXP - 6.5;
game.addClient('h1', 'h1');
const p = game.entities.get('h1');
let hits = 0;
p.takeDamage = (amount, head, attacker, key) => { if (key === 'choir_arc') hits++; return false; };
const reset = () => {
  for (const u of units.list()) units.kill(u, { silent: true });
  run(TICK_MS * 2);
  Object.assign(p, { x: IN, y: GROUND, z: SZP, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0, lastDamage: null });
  events.length = 0;
  hits = 0;
};
const hit = (u, zone, amount) => u.body.markHit(zone, null, 'small').takeDamage(amount, false, p, 'test');
const diving = elite => {
  reset();
  const u = units.spawn('moth', SXP + 9, GROUND + 9, SZP, { force: true, elite });
  u.data.readyAt = game.now + 200;
  ok(runUntil(() => u.state === UNIT_STATE.WINDUP, 4000) < 4000, 'it peels off into a dive');
  return u;
};
/** A full dive and zap that the soldier steps out of; returns right as the drone goes drained. */
const zapped = elite => {
  const u = diving(elite);
  run(450);
  p.x = OUT;
  ok(runUntil(() => u.data.phase === 'recover', 4000) < 4000, 'the zap runs its course');
  u.data.readyAt = Infinity;
  eq(hits, 0, 'the zap itself was dodged');
  return u;
};

// --- the ring stays live and discharges on a beat ---------------------------------------------
{
  const u = zapped(true);
  eq([u.def.name, u.scale], ['ASCENDED MOTH', 1.3], 'it is the ascended drone');
  const field = u.data.elite.field;
  ok(field && Math.hypot(field.x - IN, field.z - SZP) < 0.6 && field.r === MOTH.ring, 'the marked ring is charged');
  p.x = IN;
  run(FIELD.armMs - 200);
  eq(hits, 0, 'walking back in is safe while the ring fills');
  eq(rings(FIELD.armMs), 1, 'the ring is telegraphed');
  ok(fx('shot').some(row => row[1] === u.n && row[8] === 'arc' && row[3] > GROUND + 1.5 && Math.hypot(row[5] - field.x, row[7] - field.z) < 0.1),
    'an arc from the drone shows which moth is feeding it');
  run(400);
  eq(hits, 1, 'the first discharge hits who stands in it');
  p.x = OUT;
  run(FIELD.gapMs);
  eq(hits, 1, 'outside the ring the next one misses');
  p.x = IN;
  run(FIELD.gapMs * 2 + 300);
  eq(hits, 3, 'back inside it bites again');
  run(2500);
  eq(hits, FIELD.pulses - 1, 'and after four discharges the ground is dead');
  eq([u.data.elite.field, rings(FIELD.gapMs)], [null, FIELD.pulses - 1], 'every later discharge had its own ring');
}

// --- answer: kill the feeding drone --------------------------------------------------------------
{
  const u = zapped(true);
  p.x = IN;
  run(300);
  units.kill(u, { killer: p });
  run(4500);
  eq(hits, 0, 'the ground goes dead with its drone');
}

// --- answer: shoot off a fan wing ----------------------------------------------------------------
{
  const u = zapped(true);
  run(300);
  for (let i = 0; i < 10 && !u.motion; i++) hit(u, i < 5 ? 'wingR' : 'wingL', 8);
  ok(u.alive && u.motion?.kind === 'crash', 'both wings come off before the body gives');
  run(TICK_MS * 4);
  eq(u.data.elite.field, null, 'a drone that is going down feeds nothing');
}

// --- answer: short it out mid-dive ---------------------------------------------------------------
{
  const u = diving(true);
  run(400);
  hit(u, 'body', 15);
  ok(u.alive && u.state === UNIT_STATE.STAGGER, 'a hit mid-dive shorts it out');
  u.data.readyAt = Infinity;
  p.x = OUT;
  run(3500);
  eq([u.data.elite.field, rings(FIELD.armMs)], [null, 0], 'and no ground is charged');
}

// --- an ordinary moth has none of it -------------------------------------------------------------
{
  const u = zapped(false);
  p.x = IN;
  run(3500);
  eq([u.elite, u.data.elite, rings(FIELD.armMs), hits], [null, undefined, 0, 0], 'an ordinary moth leaves no live ground');
}

eq(units.errors, 0, `no hook threw: ${units.lastError?.stack ?? ''}`);
console.log(`invasion elite moth: ${checks} checks passed`);
