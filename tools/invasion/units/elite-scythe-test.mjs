// ASCENDED SCYTHE, the reaping wheel: flanking a cut sets it off, and its three answers
// (stay and be cut, back out of the ring, shoot a raised blade off).
//   node tools/invasion/units/elite-scythe-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';
import { SCYTHE } from '../../../server/modes/conquest/invasion/units/behaviors/scythe.js';
import { WHEEL } from '../../../server/modes/conquest/invasion/units/elite/scythe.js';
import { combatDamage } from '../../../shared/combat-balance.js';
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
game.addClient('h1', 'h1');
const soldier = game.entities.get('h1');
const place = (x, z) => Object.assign(soldier, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0, lastDamage: null });
const rings = () => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list)
  .filter(row => row[0] === 'telegraph' && row[4] === WHEEL.radius);

/** A scythe winds up a slash, and the soldier dodges it by getting behind it. Runs until the cut is over. */
function flank(elite) {
  for (const u of units.list()) units.kill(u, { silent: true });
  place(360.5, 30.5);
  run(200);
  events.length = 0;
  const u = units.spawn('scythe', 360.5 + 1.8, GROUND, 30.5, { yaw: Math.PI / 2, elite });
  u.data.leapAt = Infinity;
  place(360.5, 30.5);
  ok(runUntil(() => u.state === S.WINDUP && u.data.act?.kind === 'slash', 1500) < 1500, 'it winds up a slash');
  run(SCYTHE.slash.lockMs + 60);
  place(u.x + 1.6, u.z);
  ok(runUntil(() => u.data.act?.kind === 'cut', 800) < 800, 'it cuts');
  const cut = u.data.act;
  ok(runUntil(() => u.data.act !== cut, 1500) < 1500, 'the cut ends');
  eq(soldier.hp, 100, 'getting behind it dodged the cut');
  run(TICK_MS * 3);
  return u;
}

// --- an ordinary scythe has no answer to the flank ------------------------------------------
{
  const u = flank(false);
  eq(u.elite, null, 'ordinary unit');
  run(900);
  eq(rings().length, 0, 'an ordinary scythe does not spin');
}

// --- the ascended one tells it, then cuts who stayed ----------------------------------------
{
  const u = flank(true);
  ok(u.elite, 'ascended unit');
  eq(u.state, S.WINDUP, 'flanked: blades up again');
  eq(rings().length, 1, 'with a ring around it');
  const ringRow = rings()[0];
  ok(Math.hypot(ringRow[1] - u.x, ringRow[3] - u.z) < 0.2, 'centred on the scythe');
  ok(ringRow[5] >= 900, 'that fills for most of a second');
  run(600);
  eq(soldier.hp, 100, 'no damage during the tell');
  place(u.x + 1.6, u.z);
  const yaw = u.yaw;
  let turned = 0;
  ok(runUntil(() => { turned = Math.max(turned, Math.abs(u.yaw - yaw)); return soldier.hp < 100; }, 1200) < 1200, 'who stays behind it is cut');
  ok(Math.abs(100 - soldier.hp - combatDamage(WHEEL.damage * u.elite.damage)) < 2, `for wheel damage, elite multiplier once (${100 - soldier.hp})`);
  ok(turned > 1, `it spins into the cut (${turned.toFixed(2)} rad)`);
}

// --- answer 1: back out of the ring ------------------------------------------------------------
{
  const u = flank(true);
  eq(u.state, S.WINDUP, 'wheel windup');
  place(u.x + WHEEL.radius + 1.5, u.z);
  ok(runUntil(() => u.state === S.STAGGER, 2500) < 2500, 'a wheel that cuts nobody leaves it dizzy');
  eq(soldier.hp, 100, 'and did no damage');
  eq(u.data.act, null, 'the act is released');
}

// --- answer 2: shoot a raised blade off ----------------------------------------------------------
{
  const u = flank(true);
  eq(u.state, S.WINDUP, 'wheel windup');
  run(300);
  u.body.markHit('bladeR', null, 'small').takeDamage(400, false, soldier, 'test');
  ok(u.alive, 'it survives losing the blade');
  eq(u.parts & 1, 1, 'the raised blade comes off');
  eq(u.state, S.STAGGER, 'which staggers it');
  place(u.x + 1.6, u.z);
  run(1100);
  eq(soldier.hp, 100, 'no wheel happened');
  eq(u.data.eliteWheel.wheel, null, 'the wheel is cancelled');
}

eq(units.errors, 0, `no behavior or hook errors: ${units.lastError?.stack}`);
console.log(`invasion elite scythe: ${checks} checks passed`);
