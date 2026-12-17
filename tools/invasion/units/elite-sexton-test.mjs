// ASCENDED SEXTON on a synthetic map: standing behind it while it drills draws a backdraft. A ring first,
// damage only when the ring is full, safe outside it, and choked by shooting the core during the tell.
//   node tools/invasion/units/elite-sexton-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';
import { UNIT_STATE as S } from '../../../shared/invasion/wire.js';
import { BACKDRAFT as B } from '../../../server/modes/conquest/invasion/units/elite/sexton.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };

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

const events = [];
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world: makeWorld(),
  broadcast: snap => { events.push(...snap.events); } });
const policy = game.mode.policy, units = policy.units;
const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
const runUntil = (test, ms) => { let t = 0; while (t < ms && !test()) { game.step(TICK_MS); t += TICK_MS; } return t; };
const rings = () => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === 'telegraph' && row[6] === 'flame');
run(100);
units.nav.configure(policy.lines.region(game.world.dimensions), policy.lines.objective());

let serial = 0;
/** A SEXTON drilling a wall, with a soldier standing 5 m behind it. */
function scene(z, elite) {
  for (const u of units.list()) units.kill(u, { silent: true });
  for (const s of policy.structures.list()) policy.structures.remove(s.id);
  for (const p of game.entities.values()) { p.state = 'dead'; p.respawnAt = Infinity; }
  run(200);
  const placed = policy.structures.place('steelwall', { x: 334, y: GROUND, z }, 0, null, { free: true, instant: true });
  ok(placed.ok, `wall placed: ${placed.reason}`);
  const u = units.spawn('sexton', 340.5, GROUND, z + 1.5, { force: true, elite });
  ok(runUntil(() => u.state === S.ATTACK, 15000) < 15000, `it drills (x ${u.x.toFixed(1)} z ${u.z.toFixed(1)})`);
  const id = `back${++serial}`;
  game.addClient(id, id);
  const p = game.entities.get(id);
  Object.assign(p, { x: u.x + Math.sin(u.yaw) * 5, y: GROUND, z: u.z + Math.cos(u.yaw) * 5, vx: 0, vy: 0, vz: 0,
    hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0, lastDamage: null });
  return { u, p };
}

// --- an ordinary one leaves you alone back there ----------------------------------------------------
{
  const { p } = scene(30, false);
  const before = rings().length;
  run(5000);
  ok(rings().length === before && p.hp === 100, 'behind an ordinary sexton is safe');
}

// --- ascended: a ring first, the blast when it is full, then a pause --------------------------------
{
  const { u, p } = scene(46, true);
  ok(u.elite && u.def.name === 'ASCENDED SEXTON', 'spawned ascended');
  let before = rings().length;
  const waited = runUntil(() => rings().length > before, 4000);
  ok(waited >= B.loadMs - 2 * TICK_MS && waited < 4000, `the core flares only after somebody stayed back there (${Math.round(waited)} ms)`);
  const mark = rings().at(-1);
  ok(Math.hypot(p.x - mark[1], p.z - mark[3]) < mark[4], 'the ring is over the soldier');
  const yaw = u.yaw;
  run(B.tellMs - 300);
  ok(p.hp === 100, 'nothing hurts while the ring fills');
  ok(Math.abs(u.yaw - yaw) < 0.05, 'it stands planted while it loads the vent');
  ok(runUntil(() => p.hp < 100, 900) < 900, 'the vent hits whoever stayed in the ring');
  ok(p.hp > 0, 'and does not kill a soldier at full health');
  p.hp = 100;
  before = rings().length;
  run(B.cooldownMs - 2500);
  ok(rings().length === before, 'no second vent during the cooldown');
}

// --- stepping out of the ring ----------------------------------------------------------------------------
{
  const { p } = scene(62, true);
  const before = rings().length;
  ok(runUntil(() => rings().length > before, 4000) < 4000, 'another one flares');
  const mark = rings().at(-1);
  Object.assign(p, { x: mark[1] + 1, z: mark[3] + mark[4] + 3, vx: 0, vz: 0 });
  run(B.tellMs + 400);
  ok(p.hp === 100, 'outside the ring is safe');
}

// --- shooting the core chokes it -------------------------------------------------------------------------
{
  const { u, p } = scene(78, true);
  const before = rings().length;
  ok(runUntil(() => rings().length > before, 4000) < 4000, 'another one flares');
  const need = u.maxHp * B.choke / 3;
  u.body.markHit('core', null, 'small').takeDamage(need * 0.4, false, null, 'test');
  run(100);
  ok(u.state !== S.STAGGER, 'a few hits are not enough');
  u.body.markHit('core', null, 'small').takeDamage(need * 0.8, false, null, 'test');
  ok(u.alive && u.state === S.STAGGER, 'enough into the open core chokes it');
  run(B.tellMs + 300);
  ok(p.hp === 100, 'and the vent never comes');
}

ok(units.errors === 0, `no unit errors: ${units.lastError?.stack ?? ''}`);
console.log(`elite sexton: ${checks} checks ok`);
