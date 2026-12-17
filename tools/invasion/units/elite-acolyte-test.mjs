// ASCENDED ACOLYTE on a synthetic map: the CENSURE shell over cover, its tell, and its three counters.
//   node tools/invasion/units/elite-acolyte-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';
import { CENSURE } from '../../../server/modes/conquest/invasion/units/elite/acolyte.js';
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
  spawns: [{ side: 'center', x: x + 100, z: 52, w: 16, d: 14 }],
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

const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world, broadcast: () => {} });
const policy = game.mode.policy, units = policy.units, api = units.api;
const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
const runUntil = (test, ms) => { let t = 0; while (t < ms && !test()) { game.step(TICK_MS); t += TICK_MS; } return t; };
run(100);

game.addClient('h1', 'h1');
const soldier = game.entities.get('h1');
let taken = 0;
soldier.takeDamage = amount => { taken += amount; return false; };
const place = (x, z) => Object.assign(soldier, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0 });
units.rand = () => 0.5;

let lobs = [], bolts = 0;
const { lob, hitscan } = api;
api.lob = (u, q) => { lobs.push({ at: game.now, ...q }); return lob(u, q); };
api.hitscan = (u, q) => { bolts++; return hitscan(u, q); };

const fill = (x0, x1, y0, y1, z0, z1, id) => {
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) world.setBlock(x, y, z, id);
};
const cover = id => fill(310, 310, GROUND, GROUND + 5, 30, 91, id);

function fresh(opts = { elite: true }) {
  for (const u of units.list()) units.kill(u, { silent: true });
  cover(0);
  place(300.5, 60.5);
  run(3000); // whatever was still in the air has landed
  const u = units.spawn('acolyte', 330.5, GROUND, 60.5, opts);
  u.data.readyAt = 0;
  lobs = []; bolts = 0; taken = 0;
  return u;
}
/** Let it raise at the soldier in the open, then put a wall between them. */
function duck(u) {
  ok(runUntil(() => u.state === S.WINDUP || u.state === S.SPECIAL, 6000) < 6000, 'it raises at a soldier in the open');
  cover(1);
}
const censuring = u => !!u.data.eliteCensure?.shell;

// The trick: sight broken during the raise -> a readable second raise, then one shell onto the soldier's spot.
let u = fresh();
ok(u.elite && u.scale >= 1.25 && u.scale <= 1.35, 'ascended, about 30% larger');
duck(u);
ok(runUntil(() => censuring(u), 3000) < 3000, 'breaking its sight starts the censure');
let started = game.now;
eq(u.state, S.WINDUP, 'it raises the rifle again');
run(200);
ok(u.aimPitch > 0.75, `at the sky (${u.aimPitch.toFixed(2)} rad)`);
eq(lobs.length, 0, 'no shell during the tell');
ok(runUntil(() => lobs.length > 0, 2500) < 2500, 'then it lobs');
ok(lobs[0].at - started >= CENSURE.windupMs - 80, `after the wind-up (${Math.round(lobs[0].at - started)} ms)`);
eq([lobs[0].to[0], lobs[0].to[2]], [300.5, 60.5], 'onto the spot the soldier ducked to');
ok(lobs[0].flightMs >= 1200 && lobs[0].telegraph !== false, 'with a ring for the whole flight');
ok(Math.abs(lobs[0].damage - CENSURE.damage * u.elite.damage) < 1e-6, 'elite damage, multiplied once');
eq([bolts, taken], [0, 0], 'no bolts, and nothing has landed yet');
run(CENSURE.flightMs + 300);
ok(taken > 0, 'a soldier who sits behind the cover is hit');
eq(lobs.length, 1, 'one shell');

// Cooldown: hiding again right away draws no second shell.
cover(0);
duck(u);
run(2200);
eq(lobs.length, 1, 'no second shell inside the cooldown');

// Counter 1: leave the ring.
u = fresh();
duck(u);
ok(runUntil(() => lobs.length > 0, 5000) < 5000, 'the shell is on its way');
place(300.5, 75.5);
run(CENSURE.flightMs + 300);
eq(taken, 0, 'a soldier who leaves the ring is not hit');

// Counter 2: a core hit while the rifle points at the sky.
u = fresh();
u.data.interruptAt = game.now + 60000;
duck(u);
ok(runUntil(() => censuring(u), 3000) < 3000, 'censure starts');
run(300);
u.body.markHit('core', null, 'small').takeDamage(12, false, soldier, 'test');
eq(u.state, S.STAGGER, 'a core hit during the tell interrupts it');
run(2500);
eq(lobs.length, 0, 'and there is no shell');

// Counter 3: a roof. The shell lands on top of the column.
u = fresh();
fill(297, 303, GROUND + 3, GROUND + 3, 57, 63, 1);
duck(u);
ok(runUntil(() => lobs.length > 0, 5000) < 5000, 'it lobs at a soldier under a roof');
eq(lobs[0].to[1], GROUND + 4, 'onto the roof');
fill(297, 303, GROUND + 3, GROUND + 3, 57, 63, 0);
run(CENSURE.flightMs + 300);

// An ordinary acolyte only aborts.
u = fresh({ elite: false });
duck(u);
run(4000);
eq(lobs.length, 0, 'an ordinary acolyte never lobs');

eq(units.errors, 0, `no hook threw: ${units.lastError?.stack ?? ''}`);
console.log(`elite acolyte: ${checks} checks passed`);
process.exit(0);
