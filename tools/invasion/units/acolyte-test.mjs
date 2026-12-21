// ACOLYTE on a synthetic map: halts and raises, volleys, dodge and cover, core interrupt,
// kneeling, firing turns, the shot-off rifle.
//   node tools/invasion/units/acolyte-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';
import { TUNE } from '../../../server/modes/conquest/invasion/units/behaviors/acolyte.js';
import { rayPlayerHitboxes } from '../../../shared/player-hitboxes.js';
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

function makeWorld() {
  const cells = new Uint8Array(SX * SY * SZ);
  const index = (x, y, z) => (y * SZ + z) * SX + x;
  for (let x = 0; x < SX; x++) for (let z = 0; z < SZ; z++) for (let y = 0; y < GROUND; y++) cells[index(x, y, z)] = 1;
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

const world = makeWorld();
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

// 0.5 is dead centre for hitscan spread and above the kneel chance.
let roll = 0.5;
units.rand = () => roll;
let shots = [];
const hitscan = api.hitscan;
api.hitscan = (u, opts) => { shots.push({ at: game.now, state: u.state, n: u.n }); return hitscan(u, opts); };

function fresh(distance = 30) {
  for (const u of units.list()) units.kill(u, { silent: true });
  roll = 0.5;
  place(300.5, 60.5);
  run(400);
  const u = units.spawn('acolyte', 300.5 + distance, GROUND, 60.5);
  u.data.readyAt = 0;
  shots = []; taken = 0;
  return u;
}
const untilState = (u, state, ms = 6000) => runUntil(() => u.state === state, ms) < ms;
const zoneHit = (u, zone, amount, cls = 'small') => { const before = u.hp; u.body.markHit(zone, null, cls).takeDamage(amount, false, soldier, 'test'); return before - u.hp; };

// It marches to its halt distance, stops, raises the rifle and only then fires three bolts.
let u = fresh(50);
ok(untilState(u, S.WINDUP, 12000), 'it raises the rifle');
let dist = u.x - soldier.x;
ok(dist <= 40.5 && dist >= 24, `it halts at 25-40 m (${dist.toFixed(1)})`);
let raisedAt = game.now;
eq(shots.length, 0, 'nothing is fired on the way or while raising');
ok(untilState(u, S.ATTACK, 2000), 'the raise ends in ATTACK');
ok(game.now - raisedAt >= 800, `the raise is readable (${Math.round(game.now - raisedAt)} ms)`);
run(TUNE.stand.shots * TUNE.stand.gapMs + 150);
eq(shots.length, 3, 'a volley is three bolts');
ok(taken > 0, 'a soldier who stands still is hit');
ok(runUntil(() => u.data.phase === 'shift', 1500) < 1500, 'after the volley it shifts');

// Strafing once the aim has locked makes the volley miss.
u = fresh();
ok(untilState(u, S.WINDUP), 'raises again');
ok(runUntil(() => u.data.locked, 2000) < 2000, 'the aim point locks before the first bolt');
eq(shots.length, 0, 'the lock comes before the first bolt');
place(300.5, 66.5);
run(TUNE.stand.lockMs + TUNE.stand.shots * TUNE.stand.gapMs + 250);
eq(shots.length, 3, 'it still fires');
eq(taken, 0, 'but a dodged volley does no damage');

// Cover before the lock aborts the volley.
u = fresh();
ok(untilState(u, S.WINDUP), 'raises at a soldier in the open');
const cover = (id) => { for (let z = 30; z < 92; z++) for (let y = GROUND; y < GROUND + 6; y++) world.setBlock(310, y, z, id); };
cover(1);
run(TUNE.stand.windupMs + 500);
eq(shots.length, 0, 'breaking its sight during the raise aborts the volley');
cover(0);

// A chest-core hit during the raise knocks it out of the volley; a body hit does not.
u = fresh();
ok(untilState(u, S.WINDUP), 'raises');
ok(Math.abs(zoneHit(u, 'body', 15) - 15) < 0.1, 'a body hit is plain damage');
eq(u.state, S.WINDUP, 'and does not interrupt');
ok(Math.abs(zoneHit(u, 'core', 15) - 37.5) < 0.1, 'the chest core takes 2.5x');
eq(u.state, S.STAGGER, 'and interrupts the raise');
run(TUNE.interrupt.staggerMs - 100);
eq(shots.length, 0, 'no bolts while staggered');

// Sometimes it kneels: SPECIAL, four bolts, the core is open lower down.
u = fresh();
u.data.phase = null; roll = 0.1;
ok(untilState(u, S.SPECIAL), 'a low roll at range makes it kneel');
roll = 0.5;
ok(Math.abs(zoneHit(u, 'core', 4) - 4) < 0.1, 'kneeling: the standing core box is closed');
ok(Math.abs(zoneHit(u, 'coreKneel', 3) - 7.5) < 0.1, 'kneeling: the low core box is weak');
const kneelRay = y => rayPlayerHitboxes([u.x + 0.03, GROUND + y, u.z - 5], { x: 0, y: 0, z: 1 }, { ...u.body, x: u.x, y: u.y, z: u.z, yaw: 0, unitState: u.state, unitParts: 0 }, 20)?.zone ?? null;
eq([kneelRay(1.75), kneelRay(1.3), kneelRay(0.85)], [null, 'head', 'coreKneel'], 'kneeling: the head is where it is drawn, over it is air');
run(TUNE.kneel.windupMs - 200);
eq(shots.length, 0, 'the kneel is a long telegraph');
run(200 + TUNE.kneel.shots * TUNE.kneel.gapMs + 200);
eq(shots.length, 4, 'a kneeling volley is four bolts');
ok(shots.every(s => s.state === S.SPECIAL), 'fired from the knee');

// The boxes agree with the body: a ray at chest height finds the core, one at the shins the legs.
u = fresh();
u.yaw = 0;
const rayAt = y => rayPlayerHitboxes([u.x, GROUND + y, u.z - 5], { x: 0, y: 0, z: 1 }, u.body, 20)?.zone;
eq([rayAt(1.33), rayAt(0.4), rayAt(1.75)], ['core', 'legs', 'head'], 'front rays find core, legs and head');

// A shot-off rifle: no more bolts, it runs in and clubs.
u = fresh(14);
zoneHit(u, 'gun', 45, 'explosive');
ok(api.partLost(u, 'gun'), 'the rifle can be shot off');
eq(u.state, S.STAGGER, 'losing it staggers the frame');
ok(runUntil(() => taken > 0, 9000) < 9000, 'it closes in and clubs');
ok(u.x - soldier.x < 3, `from melee range (${(u.x - soldier.x).toFixed(1)} m)`);
eq(shots.length, 0, 'and never fires again');

// Firing turns: a rank of ten puts at most four rifles on one soldier at once.
fresh();
const rank = [units.list()[0]];
for (let i = 1; i < 10; i++) rank.push(units.spawn('acolyte', 328.5, GROUND, 46.5 + i * 3));
for (const a of rank) a.data.readyAt = 0;
let most = 0;
runUntil(() => { most = Math.max(most, rank.filter(a => ['raise', 'kneel', 'volley'].includes(a.data.phase)).length); return false; }, 5000);
eq(most, TUNE.shootersPerTarget, 'only four aim at one soldier at a time');

// Running carries the core lower; a carried rifle cannot be shot off through the raised-rifle box.
u = fresh();
api.setState(u, S.MOVE);
ok(Math.abs(zoneHit(u, 'coreRun', 4) - 10) < 0.1, 'running: the low core box is weak');
api.setState(u, S.IDLE);
ok(Math.abs(zoneHit(u, 'coreRun', 4) - 4) < 0.1, 'standing: it is plain plating');
zoneHit(u, 'gun', 45);
ok(!api.partLost(u, 'gun'), 'a chest hit on a marching frame does not take the rifle');
api.setState(u, S.ATTACK);
zoneHit(u, 'gun', 45);
ok(api.partLost(u, 'gun'), 'hits on the raised rifle do');

// Up close an armed frame strikes with the stock: SPECIAL2, and the blow comes late enough to back off.
u = fresh(1.5);
u.data.readyAt = 1e12;
ok(untilState(u, S.SPECIAL2, 2000), 'it winds up the stock');
raisedAt = game.now; taken = 0;
ok(runUntil(() => taken > 0, 2000) < 2000, 'and lands it');
ok(game.now - raisedAt >= TUNE.club.windupMs - 80, `after the wind-up (${Math.round(game.now - raisedAt)} ms)`);

eq(units.errors, 0, `no behavior threw: ${units.lastError?.stack ?? ''}`);
console.log(`acolyte: ${checks} checks passed`);
process.exit(0);
