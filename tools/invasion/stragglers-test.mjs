// End of a wave: the last units stop holding range and walk at the nearest human,
// the server counts them and the HUD says how many are left and where.
//   node tools/invasion/stragglers-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { STRAGGLERS } from '../../server/modes/conquest/invasion/units/stragglers.js';
import { stragglersModel } from '../../public/js/invasion/hud/model.js';
import { UNIT_STATE, encodeUnit } from '../../shared/invasion/wire.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

const SX = 440, SY = 56, SZ = 140, GROUND = 2;
const spot = (x, z) => ({ x: x + 0.5, y: GROUND, z: z + 0.5 });
const ring = (x, z) => Array.from({ length: 8 }, (_, i) => ({ ...spot(x + Math.round(Math.cos(i * Math.PI / 4) * 5), z + Math.round(Math.sin(i * Math.PI / 4) * 5)), yaw: 0 }));
const lineRow = (n, flag, x) => ({
  n, name: `LINE ${n}`, flag, post: { ...spot(x, 60), radius: 12 },
  buildZone: { x0: x, z0: 20, x1: x + 70, z1: 120 },
  spawns: [{ side: 'center', x: x + 100, z: 52, w: 16, d: 14 }],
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

const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world: makeWorld(), broadcast: () => {} });
const policy = game.mode.policy, units = policy.units, waves = policy.waves;
const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
const runUntil = (test, ms) => { let t = 0; while (t < ms && !test()) { game.step(TICK_MS); t += TICK_MS; } return t; };
const soldier = (id, x, z) => {
  game.addClient(id, id);
  const p = game.entities.get(id);
  Object.assign(p, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0, lastDamage: null });
  p.beforeDamage = () => 0;
  return p;
};
const clear = () => { for (const u of units.list()) units.kill(u, { silent: true }); };
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
/** An assault with nothing left to enter. */
const endOfWave = () => {
  clear();
  waves.jump(1, game.now);
  waves.queue = [];
  waves.pushLeft = 0;
};
const idlers = n => Array.from({ length: n }, (_, i) => {
  const u = units.spawn('mite', 420.5, GROUND, 10.5 + i * 4, { force: true });
  u.behavior = {};
  return u;
});

game.step(TICK_MS);
const human = soldier('h1', 300.5, 110.5);
ok(policy.humanIds().includes('h1'), 'the fixture has a human');

// --- when it starts, and what the snapshot says -----------------------------------------
{
  eq(waves.snapshot(game.now).stragglers, 0, 'nothing in the build phase');
  endOfWave();
  const set = idlers(STRAGGLERS.count + 1);
  ok(!units.stragglers.active, 'six units are a wave');
  units.kill(set[0], { silent: true });
  ok(units.stragglers.active, 'five are stragglers');
  eq(waves.snapshot(game.now).stragglers, 5, 'the snapshot counts them');
  waves.queue = ['mite'];
  ok(!units.stragglers.active, 'not while something is still to enter');
  waves.queue = [];
  units.kill(set[1], { silent: true });
  units.kill(set[2], { silent: true });
  eq(policy._conquestExtras().invasion.stragglers, 3, 'the count rides match.conquest.invasion');
}

// --- artillery at its standoff ----------------------------------------------------------------
{
  endOfWave();
  const others = idlers(STRAGGLERS.count);
  const u = units.spawn('organist', 415.5, GROUND, 60.5, { force: true });
  const start = dist(u, human);
  run(15000);
  ok(u.alive && dist(u, human) > start - 20, `in a wave it keeps its range (${start.toFixed(0)} -> ${dist(u, human).toFixed(0)} m)`);
  for (const o of others) units.kill(o, { silent: true });
  const reach = STRAGGLERS.engageByType.organist + STRAGGLERS.leash;
  const t = runUntil(() => dist(u, human) <= reach, 40000);
  ok(t < 40000, `alone it walks to the human (${dist(u, human).toFixed(0)} m after ${(t / 1000).toFixed(0)} s)`);
}

// --- riflemen give up their firing line ---------------------------------------------------
{
  endOfWave();
  Object.assign(human, { x: 320.5, z: 110.5 });
  const u = units.spawn('acolyte', 360.5, GROUND, 110.5, { force: true });
  let closest = Infinity;
  const t = runUntil(() => (closest = Math.min(closest, dist(u, human))) <= STRAGGLERS.engage + 1, 30000);
  ok(t < 30000, `an acolyte closes to ${closest.toFixed(1)} m`);
}

// --- flyers come over, to the nearer of two humans ----------------------------------------
{
  endOfWave();
  Object.assign(human, { x: 250.5, z: 15.5 });
  const near = soldier('h2', 370.5, 125.5);
  const u = units.spawn('moth', 425.5, 24, 20.5, { force: true });
  eq(units.stragglers.nearestHuman(u)?.id, 'h2', 'the nearer human is the one');
  const t = runUntil(() => dist(u, near) <= STRAGGLERS.engageAir + STRAGGLERS.leash, 20000);
  ok(t < 20000, `a moth comes over (${dist(u, near).toFixed(0)} m)`);
  near.state = 'dead';
  eq(units.stragglers.nearestHuman(u)?.id, 'h1', 'a dead human is no target');
}

// --- who is left to their own script -----------------------------------------------------
{
  endOfWave();
  Object.assign(human, { x: 100.5, z: 60.5, state: 'alive' });
  for (const type of ['cathedral', 'ark']) {
    const u = units.spawn(type, 400.5, GROUND, 60.5, { force: true });
    ok(!units.stragglers.drive(u, 0.05), `${type} is not taken over`);
    units.kill(u, { silent: true });
  }
  const u = units.spawn('acolyte', 400.5, GROUND, 60.5, { force: true });
  units.api.setState(u, UNIT_STATE.WINDUP, 800);
  ok(!units.stragglers.drive(u, 0.05), 'an action under way plays out');
  units.api.setState(u, UNIT_STATE.IDLE);
  ok(units.stragglers.drive(u, 0.05) && u.state === UNIT_STATE.MOVE, 'then it marches');
  eq(units.errors, 0, `no behavior errors: ${units.lastError?.stack ?? ''}`);
}

// --- HUD model ---------------------------------------------------------------------------
{
  const row = (n, x, z, state = UNIT_STATE.MOVE) => encodeUnit({ id: `choir:${n}`, code: 1, x, y: 2, z, yaw: 0, state, hp: 50, maxHp: 100, parts: 0 });
  const rows = [row(1, 80, 0), row(2, 20, 0), row(3, 45, 0), row(4, 5, 0, UNIT_STATE.DYING)];
  const eye = { x: 0, z: 0 };
  const model = stragglersModel({ phase: 'assault', stragglers: 3 }, rows, eye);
  eq(model.label, '3 LEFT', 'the count is the server count');
  eq(model.targets.map(t => t.n), [2, 3, 1], 'nearest first, the dying are not marked');
  eq(stragglersModel({ phase: 'assault', stragglers: 0 }, rows, eye), null, 'hidden during the wave');
  eq(stragglersModel({ phase: 'build', stragglers: 3 }, rows, eye), null, 'hidden in the build phase');
  eq(stragglersModel(null, rows, eye), null, 'hidden without state');
}

console.log(`invasion stragglers: ${checks} checks passed`);
