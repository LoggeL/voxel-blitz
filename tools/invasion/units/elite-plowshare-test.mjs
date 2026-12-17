// ASCENDED PLOWSHARE on a synthetic map: shooting the open radiator sets off a telegraphed backfire
// over the lane behind it, and the answers to that (step out, rear quarter, kill it first).
//   node tools/invasion/units/elite-plowshare-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';
import { BACKFIRE } from '../../../server/modes/conquest/invasion/units/elite/plowshare.js';
import { UNIT_STATE as S } from '../../../shared/invasion/wire.js';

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
const world = {
  dimensions: { sx: SX, sy: SY, sz: SZ },
  getBlock: (x, y, z) => (x < 0 || z < 0 || x >= SX || z >= SZ || y < GROUND ? 1 : 0),
  setBlock: () => false,
  findSpawns: () => [spot(20, 20)],
};

function fixture(elite = true) {
  const events = [];
  const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world,
    broadcast: snap => { events.push(...snap.events); } });
  const units = game.mode.policy.units;
  const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
  const soldier = (id, x, z) => {
    game.addClient(id, id);
    const p = game.entities.get(id);
    Object.assign(p, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0, lastDamage: null });
    return p;
  };
  const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
  run(100);
  const u = units.spawn('plowshare', 362.5, GROUND, 60.5, { force: true, elite });
  u.yaw = 0; // blade to -Z, radiator to +Z
  units.api.stagger(u, 12000);
  run(TICK_MS * 2);
  const shoot = amount => u.body.markHit('radiator', null, 'small').takeDamage(amount, false, null, 'test');
  const rings = () => fx('telegraph').filter(row => row[6] === 'flame');
  return { game, units, u, run, soldier, fx, shoot, rings };
}
const clean = f => ok(f.units.errors === 0, `no hook threw: ${f.units.lastError?.stack ?? ''}`);

// --- pressure, tell, blast over the lane; a rear quarter and the front are safe ----------
{
  const f = fixture(), u = f.u;
  ok(u.elite && u.def.name === 'ASCENDED PLOWSHARE', 'it spawns ascended');
  ok(u.state === S.STAGGER, 'stunned, radiator open');
  f.shoot(100);
  f.run(TICK_MS * 3);
  ok(f.rings().length === 0 && !u.data.backfire.at, 'a few rounds do not set it off');
  f.run(6000);
  ok(u.data.backfire.pressure === 0, 'letting off bleeds the pressure away');
  u.stateUntil = f.game.now + 12000;
  const behind = f.soldier('a', u.x, u.z + 8), quarter = f.soldier('b', u.x + 7.5, u.z + 7), front = f.soldier('c', u.x, u.z - 9);
  f.shoot(100); f.shoot(100);
  ok(u.data.backfire.at > 0, 'sustained fire into the open radiator arms the backfire');
  f.run(TICK_MS * 3);
  const rings = f.rings();
  ok(rings.length === BACKFIRE.rings, `the lane is telegraphed (${rings.length} rings)`);
  ok(rings.every(row => row[3] > u.z + 2 && Math.abs(row[1] - u.x) < 0.1), 'and it lies behind the radiator');
  ok(f.fx('custom').some(row => row[3] === 'stall'), 'with sparks out of the louvres');
  f.run(BACKFIRE.tellMs - 400);
  ok(behind.hp === 100, 'nothing burns while the rings fill');
  f.run(700);
  ok(behind.hp < 100, `then whoever stayed in the lane is hit (hp ${behind.hp})`);
  ok(quarter.hp === 100, 'a soldier on the rear quarter is not');
  ok(front.hp === 100, 'nor one in front of the blade');
  ok(f.fx('boom').filter(row => row[5] === 'flame').length === BACKFIRE.rings, 'flame is drawn over every ring');
  f.shoot(200);
  ok(!u.data.backfire.at, 'no second backfire straight away');
  clean(f);
}

// --- stepping out during the tell ---------------------------------------------------------
{
  const f = fixture(), u = f.u;
  const p = f.soldier('a', u.x, u.z + 8);
  f.shoot(200);
  ok(u.data.backfire.at > 0, 'armed');
  f.run(500);
  Object.assign(p, { x: u.x - 8, vx: 0, vz: 0 });
  f.run(BACKFIRE.tellMs);
  ok(!u.data.backfire.at && p.hp === 100, 'a soldier who stepped out of the rings is unhurt');
  clean(f);
}

// --- killing it before the rings are full cancels the blast -------------------------------
{
  const f = fixture(), u = f.u;
  f.soldier('a', u.x + 30, u.z);
  f.shoot(200);
  ok(u.data.backfire.at > 0, 'armed');
  f.units.kill(u);
  f.run(BACKFIRE.tellMs + 500);
  ok(f.fx('boom').every(row => row[5] !== 'flame'), 'a dead ram does not backfire');
  clean(f);
}

// --- a shut radiator builds nothing, and neither does an ordinary plowshare ---------------
{
  const f = fixture(), u = f.u;
  f.units.api.setState(u, S.MOVE);
  f.shoot(1500);
  ok(!u.data.backfire.at && u.data.backfire.pressure === 0, 'hits on the shut louvres build no pressure');
  const plain = fixture(false);
  plain.shoot(400);
  plain.run(TICK_MS * 3);
  ok(plain.rings().length === 0 && !plain.u.data.backfire, 'an ordinary plowshare has no backfire');
  clean(f); clean(plain);
}

console.log(`elite-plowshare: ${checks} checks passed`);
