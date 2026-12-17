// ASCENDED WARDEN on a synthetic map: bullets into the door arm a reckoning, which is marked before it lands,
// misses whoever leaves the rings, is cancelled by breaking the door and never starts on an ordinary warden.
//   node tools/invasion/units/elite-warden-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';
import { RECKONING as R } from '../../../server/modes/conquest/invasion/units/elite/warden.js';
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
  broadcast: snap => { events.push(...snap.events); game.lastSnapshot = snap; } });
const units = game.mode.policy.units, api = units.api;
const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
const rings = () => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === 'telegraph' && row.at(-1) === 'flame').length;
run(100);

game.addClient('w1', 'w1');
const p = game.entities.get('w1');
Object.assign(p, { state: 'alive', spawnProtected: false, spawnProtectedUntil: 0, lastDamage: null });
const hold = (x, z) => Object.assign(p, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0, spawnProtected: false, spawnProtectedUntil: 0 });
const pin = (test, ms, x, z) => { let t = 0; while (t < ms && !test()) { hold(x, z); game.step(TICK_MS); t += TICK_MS; } return t; };
let u = null;
function fresh(elite = true) {
  for (const o of units.list()) units.kill(o, { silent: true });
  run(200);
  u = units.spawn('warden', 340.5, GROUND, 60.5, { force: true, yaw: Math.PI / 2, elite });
  u.data.fireAt = u.data.bashAt = Infinity;
  u.hp = u.maxHp = 1e6;
  Object.assign(p, { state: 'alive', hp: 100 });
  hold(u.x - 6, 60.5);
  return u;
}
const shootDoor = door => {
  const from = u.partHp.shield;
  for (let i = 0; i < 400 && from - u.partHp.shield < door; i++) u.body.markHit('shield', null, 'small').takeDamage(5, false, p, 'test');
};
const full = () => u.partHp.shield * R.fill;

// --- a burst short of the threshold does nothing and bleeds off --------------------------------------
fresh();
eq(u.def.name, 'ASCENDED WARDEN', 'it spawns ascended');
let arm = full();
shootDoor(arm * 0.6);
ok(u.data.reckoning.stored > arm * 0.5, 'the door stores what it soaks');
pin(() => false, 600, u.x - 6, 60.5);
ok(!u.data.reckoning.phase, 'a short burst starts nothing');
pin(() => false, R.bleedAfterMs + R.bleedMs, u.x - 6, 60.5);
eq(u.data.reckoning.stored, 0, 'holding fire empties the store again');

// --- enough bullets: tell first, then the slam -------------------------------------------------------
fresh();
arm = full();
let before = rings();
shootDoor(arm + 5);
ok(pin(() => u.data.reckoning.phase === 'tell', 1500, u.x - 6, 60.5) < 1500, 'a full door starts the reckoning');
eq(u.state, S.IDLE, 'it plants the door');
ok(u.aimPitch < -1.25, 'and bows behind it: the client lights the door on this');
pin(() => rings() - before >= 3, 400, u.x - 6, 60.5);
eq(rings() - before, R.rings.length, 'the blast area is marked on the ground');
const yaw = u.yaw;
pin(() => false, R.tellMs - R.swingMs - 300, u.x - 6, 60.5);
eq(Math.round(p.hp), 100, 'nothing lands during the tell');
ok(pin(() => u.state === S.SPECIAL2, 700, u.x - 6, 60.5) < 700, 'the door swing shows before the blow');
ok(pin(() => p.hp < 100, 900, u.x - 6, 60.5) < 900, 'whoever stays in the rings is hit');
ok(p.hp > 0, 'and survives it from full health');
ok(Math.abs(u.yaw - yaw) < 0.05, 'the facing stayed locked');
ok(pin(() => !u.data.reckoning.phase, 1500, u.x - 6, 72.5) < 1500, 'it recovers');
shootDoor(20);
eq(u.data.reckoning.stored, 0, 'nothing is stored during the cooldown');

// --- stepping out of the rings dodges it -------------------------------------------------------------
fresh();
shootDoor(full() + 5);
ok(pin(() => u.data.reckoning.phase === 'tell', 1500, u.x - 6, 60.5) < 1500, 'it arms again on a new unit');
pin(() => u.data.reckoning.phase === 'recover', 2500, u.x - 4, 66.5);
eq(u.data.reckoning.phase, 'recover', 'the blow fell');
eq(Math.round(p.hp), 100, 'a sidestep out of the rings dodges it');

// --- breaking the door during the tell cancels it ----------------------------------------------------
fresh();
shootDoor(full() + 5);
ok(pin(() => u.data.reckoning.phase === 'tell', 1500, u.x - 6, 60.5) < 1500, 'armed');
u.body.markHit('shield', null, 'explosive').takeDamage(5000, false, p, 'test');
ok(api.partLost(u, 'shield'), 'explosives break the door');
p.hp = 100;
u.data.charged = true;
pin(() => false, R.tellMs + 300, u.x - 6, 72.5);
eq(u.data.reckoning.phase, null, 'no door, no reckoning');

// --- an ordinary warden has none of it ---------------------------------------------------------------
fresh(false);
before = rings();
shootDoor(u.partHp.shield * 0.6);
pin(() => false, 2500, u.x - 6, 60.5);
ok(!u.data.reckoning && rings() === before, 'an ordinary warden only soaks');

eq(units.errors, 0, `no hook threw: ${units.lastError?.stack ?? ''}`);
console.log(`invasion elite warden: ${checks} checks passed`);
