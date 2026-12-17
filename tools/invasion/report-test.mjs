// Invasion after-action report on a flat synthetic map: the server counters and what the result
// screen's snapshot carries.
//   node tools/invasion/report-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { reportModel } from '../../public/js/invasion/report/model.js';

const SX = 420, SY = 40, SZ = 120, GROUND = 2;
const spot = (x, z) => ({ x: x + 0.5, y: GROUND, z: z + 0.5 });
const ring = (x, z) => Array.from({ length: 8 }, (_, i) => ({ ...spot(x + Math.round(Math.cos(i * Math.PI / 4) * 5), z + Math.round(Math.sin(i * Math.PI / 4) * 5)), yaw: 0 }));
const lineRow = (n, flag, x) => ({
  n, name: `LINE ${n}`, flag, post: { ...spot(x, 60), radius: 12 },
  buildZone: { x0: x, z0: 20, x1: x + 70, z1: 100 },
  spawns: [{ side: 'center', x: x + 100, z: 52, w: 16, d: 14 }],
  deploy: ring(x - 25, 60), airEntry: [{ x: x + 110, y: 26, z: 60 }], vehiclePads: [],
});
const flagRow = (id, x) => ({ id, name: `Flag ${id}`, ...spot(x, 60), radius: 12, home: 'alpha', spawns: ring(x - 25, 60) });
const mapMeta = {
  id: 'longwatch', dimensions: { sx: SX, sy: SY, sz: SZ },
  spawns: { conquest: { alpha: ring(30, 60), bravo: ring(400, 60) } },
  invasion: { lines: [lineRow(1, 'E', 290), lineRow(2, 'D', 180)], forge: null },
  conquest: { version: 2, bases: {}, combatArea: { minX: 2, maxX: SX - 2, minZ: 2, maxZ: SZ - 2 }, vehicleSpawns: [],
    flags: [flagRow('D', 180), flagRow('E', 290)] },
};
const cells = new Uint8Array(SX * SY * SZ);
const index = (x, y, z) => (y * SZ + z) * SX + x;
for (let x = 0; x < SX; x++) for (let z = 0; z < SZ; z++) for (let y = 0; y < GROUND; y++) cells[index(x, y, z)] = 1;
const world = {
  dimensions: { sx: SX, sy: SY, sz: SZ },
  getBlock: (x, y, z) => (x < 0 || z < 0 || x >= SX || z >= SZ || y < 0 ? 1 : y >= SY ? 0 : cells[index(x, y, z)]),
  setBlock(x, y, z, id) {
    if (x < 0 || z < 0 || x >= SX || z >= SZ || y < 0 || y >= SY) return false;
    cells[index(x, y, z)] = id;
    return true;
  },
  findSpawns: () => [spot(20, 20)],
};

let snap = null;
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world, broadcast: s => { snap = s; } });
const policy = game.mode.policy;
const soldier = (id, name) => {
  game.addClient(id, name);
  const p = game.entities.get(id);
  Object.assign(p, { x: 40.5, y: GROUND, z: 100.5, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0 });
  return p;
};
const ada = soldier('p1', 'ADA'), bo = soldier('p2', 'BO');
game.step(TICK_MS);
assert.equal(policy.phase, 'live');
assert.equal(snap.match.conquest.invasion.report, undefined, 'no report while the match runs');

const spawn = type => policy.units.spawn(type, 380.5, GROUND, 60.5, { force: true });
for (let i = 0; i < 3; i++) assert.ok(policy.onUnitKilled(spawn('mite').body, ada, 'rifle'));
assert.ok(policy.onUnitKilled(spawn('plowshare').body, bo, 'rocket'));
policy.units.kill(spawn('acolyte'));                  // a crash: destroyed, credited to nobody
policy.units.kill(spawn('scythe'), { silent: true }); // a wave skip: not destroyed

const build = (z, by) => {
  const placed = policy.structures.place('wall', { x: 334, y: GROUND, z }, 0, by, { free: true, instant: true });
  assert.ok(placed.ok, placed.reason);
  return placed.structure;
};
const a = build(30, ada), b = build(44, bo), sold = build(58, bo), preset = build(72, null);
policy.structures.damage(a.id, a.hp, null);
policy.structures.damage(preset.id, preset.hp, null);
policy.structures.remove(sold.id);
assert.ok(policy.structures.get(b.id));

policy.waves.wave = 4;
policy._onWaveCleared();
policy.waves.wave = 5;
policy._finishMatch('bravo');
assert.equal(policy.phase, 'post');
game.step(TICK_MS);
const report = JSON.parse(JSON.stringify(snap.match.conquest.invasion.report));
assert.deepEqual(report, { survived: 4, waves: 12, kills: { mite: 3, plowshare: 1, acolyte: 1 }, titans: 1, built: 3, lost: 1,
  best: { name: 'ADA', bot: false, kills: 3, titans: 0, built: 1 } });

const model = reportModel(report);
assert.deepEqual(model.units.map(u => [u.id, u.name, u.count, u.titan]),
  [['mite', 'MITE', '3', false], ['acolyte', 'ACOLYTE', '1', false], ['plowshare', 'PLOWSHARE', '1', true]]);
assert.equal(model.wavesText, '4 / 12');

policy._resetInvasion();
assert.deepEqual(policy.report.snapshot(), { survived: 0, waves: 12, kills: {}, titans: 0, built: 0, lost: 0, best: null }, 'a rematch starts from zero');
console.log('invasion report: counters, result snapshot and display model ok');
