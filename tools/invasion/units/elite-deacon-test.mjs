// ASCENDED DEACON on a synthetic map: it dives at a soldier in the open and discharges on landing;
// stepping out of the ring, a roof and the halo are the answers.
//   node tools/invasion/units/elite-deacon-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';
import { DIVE } from '../../../server/modes/conquest/invasion/units/elite/deacon.js';
import { UNIT_STATE } from '../../../shared/invasion/wire.js';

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
  invasion: { lines: [lineRow(1, 'E', 290), lineRow(2, 'D', 180), lineRow(3, 'C', 70)], forge: null },
  conquest: { version: 2, bases: {}, combatArea: { minX: 2, maxX: SX - 2, minZ: 2, maxZ: SZ - 2 }, vehicleSpawns: [],
    flags: [flagRow('C', 70), flagRow('D', 180), flagRow('E', 290)] },
};
const cells = new Uint8Array(SX * SY * SZ);
const index = (x, y, z) => (y * SZ + z) * SX + x;
for (let x = 0; x < SX; x++) for (let z = 0; z < SZ; z++) for (let y = 0; y < GROUND; y++) cells[index(x, y, z)] = 1;
const world = {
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

const events = [];
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world,
  broadcast: snap => { events.push(...snap.events); } });
const units = game.mode.policy.units;
const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
const runUntil = (test, ms) => { let t = 0; while (t < ms && !test()) { game.step(TICK_MS); t += TICK_MS; } return t; };
const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
run(100);

game.addClient('h1', 'h1');
const victim = game.entities.get('h1');
let hurt = [];
victim.takeDamage = amount => { hurt.push(amount); return false; };
const place = (x, z) => Object.assign(victim, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0 });
/** A deacon 18 m east of the soldier, carbine locked so only the discharge can hurt. */
function deacon(opts = { elite: true }) {
  for (const u of units.list()) units.kill(u, { silent: true });
  units.ordnance.length = 0;
  run(1500);
  events.length = 0; hurt = [];
  place(360.5, 100.5);
  const u = units.spawn('deacon', 378.5, GROUND, 100.5, opts);
  u.data.fireAt = Infinity;
  const step = u.behavior.update;
  // Stands where it spawned until it decides to jump.
  u.behavior = { ...u.behavior, update(unit, api, dt) {
    if (unit.data.plan || unit.state === UNIT_STATE.STAGGER) return step.call(this, unit, api, dt);
  } };
  return u;
}
const hold = test => () => { place(victim.x, victim.z); return test(); };
const haloHit = (u, amount) => u.body.markHit('halo', null, 'small').takeDamage(amount, false, victim, 'test');
const booms = () => fx('boom').filter(row => row[5] === DIVE.style);

// An ordinary deacon has no dive.
{
  const u = deacon({});
  ok(runUntil(hold(() => u.state === UNIT_STATE.WINDUP || u.motion?.kind === 'hop'), 7000) >= 7000, 'an ordinary deacon does not jump at a soldier');
}

// Spool with a ring on the soldier, hop, discharge, kneel.
{
  const u = deacon();
  ok(runUntil(hold(() => u.state === UNIT_STATE.WINDUP), 8000) < 8000, 'the ascended one spools up at a soldier in the open');
  ok(u.data.plan && Math.hypot(u.data.plan.to[0] - 360.5, u.data.plan.to[2] - 100.5) < 0.6, 'locked onto where the soldier stands');
  const t0 = game.now;
  run(TICK_MS * 3);
  const tele = fx('telegraph').find(row => row[6] === DIVE.style);
  ok(tele && tele[4] === DIVE.radius && tele[5] >= DIVE.spoolMs + DIVE.flightMsMin, 'the tell: a wide blue ring for spool plus flight');
  ok(runUntil(hold(() => u.motion?.kind === 'hop'), 3000) < 3000 && game.now - t0 >= DIVE.spoolMs - 200, 'it lifts off after the spool');
  ok(!hurt.length && !booms().length, 'nothing happens before it lands');
  ok(runUntil(() => u.motion?.kind !== 'hop', 4000) < 4000, 'the dive lands');
  ok(hurt.length === 1 && hurt[0] > 0, `a soldier who stayed in the ring takes the discharge (${hurt})`);
  ok(u.state === UNIT_STATE.STAGGER && u.stateUntil - game.now > DIVE.recoverMs - 300, 'and it kneels afterwards');
  run(TICK_MS * 3);
  ok(booms().length === 1, 'one discharge');
}

// Counter: leave the ring.
{
  const u = deacon();
  ok(runUntil(hold(() => u.state === UNIT_STATE.WINDUP), 8000) < 8000, 'a second one spools');
  place(360.5, 100.5 - DIVE.radius - 3);
  ok(runUntil(hold(() => booms().length > 0), 6000) < 6000, 'it still comes down on the ring');
  ok(!hurt.length, 'a soldier who left the ring takes nothing');
}

// Counter: halo hit while spooling.
{
  const u = deacon();
  ok(runUntil(hold(() => u.state === UNIT_STATE.WINDUP), 8000) < 8000, 'a third one spools');
  haloHit(u, 10);
  ok(u.state === UNIT_STATE.STAGGER && !u.data.plan, 'a halo hit cancels the dive');
  run(3500);
  ok(!u.motion && !booms().length && !hurt.length, 'no jump, no discharge');
}

// Counter: halo hit in flight.
{
  const u = deacon();
  ok(runUntil(hold(() => u.motion?.kind === 'hop'), 10000) < 10000, 'a fourth one is in the air');
  run(400);
  haloHit(u, 10);
  ok(u.motion?.kind === 'fallout', 'a halo hit knocks it out of the dive');
  run(5000);
  ok(!booms().length && !hurt.length, 'a crashed dive does not discharge');
}

// Counter: a roof.
{
  const roof = y => { for (let x = 358; x <= 363; x++) for (let z = 98; z <= 103; z++) world.setBlock(x, GROUND + 5, z, y); };
  const u = deacon();
  roof(1);
  ok(runUntil(hold(() => u.state === UNIT_STATE.WINDUP), 8000) >= 8000, 'it does not dive at a soldier under a roof');
  roof(0);
  ok(runUntil(hold(() => u.state === UNIT_STATE.WINDUP), 4000) < 4000, 'and does as soon as the sky is open');
}

assert.equal(units.errors, 0, `no hook threw: ${units.lastError?.stack ?? ''}`);
console.log(`invasion elite deacon: ${checks} checks passed`);
