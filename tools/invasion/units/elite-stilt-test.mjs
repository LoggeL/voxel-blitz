// ASCENDED STILT on a synthetic map: its flush shell (a target that ducks behind cover is shelled
// where they vanished) and the answers to it: leave the ring, punish the core, take a knee.
//   node tools/invasion/units/elite-stilt-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';
import { TUNING as T } from '../../../server/modes/conquest/invasion/units/behaviors/stilt.js';
import { FLUSH } from '../../../server/modes/conquest/invasion/units/elite/stilt.js';
import FX from '../../../public/js/invasion/units/elite/stilt.js';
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

function fixture() {
  const events = [];
  const world = makeWorld();
  const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world,
    broadcast: snap => { events.push(...snap.events); } });
  const policy = game.mode.policy;
  const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
  const runUntil = (test, ms, each = () => {}) => { let t = 0; while (t < ms && !test()) { each(); game.step(TICK_MS); t += TICK_MS; } return t; };
  // Soldiers do not die here: what they take is summed up in `taken`.
  const soldier = (id, x, z) => {
    game.addClient(id, id);
    const p = game.entities.get(id);
    Object.assign(p, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0, lastDamage: null, taken: 0 });
    p.takeDamage = amount => { p.taken += amount; return false; };
    return p;
  };
  const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
  return { game, world, policy, units: policy.units, events, run, runUntil, soldier, fx };
}

const f = fixture();
const api = f.units.api;
f.run(100);
const p = f.soldier('h1', 338.5, 60.5);
const pin = (x = 338.5, z = 60.5) => Object.assign(p, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0, state: 'alive', hp: 100, spawnProtectedUntil: 0 });
const cover = id => {
  for (let z = 30; z < 90; z++) for (let y = GROUND; y < GROUND + 16; y++) f.world.setBlock(352, y, z, id);
};
let u = null;
function fresh(elite = true) {
  if (u?.alive) f.units.kill(u, { silent: true });
  cover(0);
  f.run(4000);
  pin();
  p.taken = 0;
  f.events.length = 0;
  u = f.units.spawn('stilt', 365.5, GROUND, 60.5, { force: true, yaw: Math.PI / 2, elite });
  u.data.fireAt = 0;
  u.data._far = false;
  ok(f.runUntil(() => u.state === S.WINDUP, 4000, () => pin()) < 4000, 'it settles its gun on the soldier');
  f.run(300);
  cover(1);
  f.events.length = 0;
  p.taken = 0;
}
const crank = () => u.data.flush?.crank ?? null;
const lobs = () => f.fx('lob').filter(row => row[1] === u.n);
const cranks = () => f.runUntil(() => !!crank(), 4000, () => pin()) < 4000;

// --- duck behind cover: it plants, cranks the gun up, then lobs one shell onto the spot --------
fresh();
ok(u.elite, 'ascended');
const waited = f.runUntil(() => !!crank(), 4000, () => pin());
ok(waited >= FLUSH.hideMs - FLUSH.lookMs && waited < 4000, `ducking out of sight makes it crank (after ${Math.round(waited)} ms)`);
eq(u.state, S.WINDUP, 'it settles for the shot');
const at = { x: u.x, z: u.z };
f.run(FLUSH.crankMs - 250);
ok(u.aimPitch > 0.75, 'the tell: the gun points at the sky');
ok(lobs().length === 0 && p.taken === 0, 'nothing is fired while it cranks');
ok(Math.hypot(u.x - at.x, u.z - at.z) < 0.4, 'it stands still for it');
ok(f.runUntil(() => lobs().length > 0, 800, () => pin()) < 800, 'then the shell leaves');
const mark = f.fx('telegraph').find(row => row[6] === 'mortar' && row[4] === FLUSH.radius);
ok(mark && mark[5] === FLUSH.flightMs, 'a ring is down for the whole flight');
ok(Math.hypot(mark[1] - 338.5, mark[3] - 60.5) < 1.5, 'on the spot they vanished at, behind the cover');
f.run(FLUSH.flightMs - 300);
eq(p.taken, 0, 'no damage before it lands');
f.runUntil(() => p.taken > 0, 900, () => pin());
ok(p.taken > 20, `staying put gets hit (${p.taken.toFixed(0)})`);
f.run(3000);
eq(lobs().length, 1, 'one shell, then the cooldown');

// --- answer: keep moving ---------------------------------------------------------------------
fresh();
ok(cranks(), 'cranks again');
ok(f.runUntil(() => lobs().length > 0, 2500, () => pin()) < 2500, 'shell in the air');
p.taken = 0;
f.runUntil(() => false, FLUSH.flightMs + 500, () => pin(338.5, 74.5));
eq(p.taken, 0, 'out of the ring: no damage');

// --- answer: punish the belly core while it cranks ---------------------------------------------
fresh();
ok(cranks(), 'cranks');
f.run(300);
u.body.markHit('core', null, 'small').takeDamage(T.breakDamage / 3 + 10, false, p, 'test');
eq(u.state, S.STAGGER, 'core damage knocks it out of the crank');
f.runUntil(() => false, FLUSH.crankMs + 1200, () => pin());
eq(lobs().length, 0, 'and no shell comes');

// --- answer: take a knee -----------------------------------------------------------------------
fresh();
ok(cranks(), 'cranks');
u.body.markHit('kneeL', null, 'explosive').takeDamage(2000, false, p, 'rocket');
ok(api.partLost(u, 'kneeL'), 'the knee breaks');
f.runUntil(() => false, 7000, () => pin());
eq(lobs().length, 0, 'no shell on one leg, then or later');

// --- the ordinary stilt has no such trick ---------------------------------------------------------
fresh(false);
f.runUntil(() => false, 5000, () => pin());
eq(lobs().length, 0, 'an ordinary stilt never lobs');

// --- client: embers only while the gun is cranked up ----------------------------------------------
{
  let sparks = 0;
  const ctx = { fx: { sparks() { sparks++; } }, partPoint: () => [0, 0, 0] };
  FX.frame({ state: S.WINDUP, aimPitch: -0.2, dist: 20, data: {} }, 0.1, ctx);
  FX.frame({ state: S.IDLE, aimPitch: 0.8, dist: 20, data: {} }, 0.1, ctx);
  eq(sparks, 0, 'no embers in an ordinary windup or at rest');
  FX.frame({ state: S.WINDUP, aimPitch: 0.8, dist: 20, data: {} }, 0.1, ctx);
  eq(sparks, 1, 'embers while it cranks');
}

eq(f.units.errors, 0, `no hook threw: ${f.units.lastError?.stack ?? ''}`);
console.log(`elite stilt: ${checks} checks passed`);
