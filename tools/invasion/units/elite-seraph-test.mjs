// ASCENDED SERAPH on a synthetic map: the JUDGEMENT beam, its tell and its three answers.
//   node tools/invasion/units/elite-seraph-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';
import { JUDGEMENT as J } from '../../../server/modes/conquest/invasion/units/elite/seraph.js';
import { UNIT_STATE } from '../../../shared/invasion/wire.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

const SX = 420, SY = 48, SZ = 120, GROUND = 2;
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
const said = why => fx('custom').some(row => row[3] === 'judgement' && row[4] === why);

game.addClient('h1', 'h1');
const victim = game.entities.get('h1');
const HOME = { x: 290.5, y: GROUND, z: 60.5 };
const hits = [];
victim.takeDamage = amount => { hits.push(amount); return false; };
const place = () => Object.assign(victim, { ...HOME, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0, lastDamage: null });
place();

function fresh(opts = { elite: true }) {
  for (const u of units.list()) units.kill(u, { silent: true });
  units.ordnance.length = 0;
  run(TICK_MS * 4);
  place();
  events.length = 0; hits.length = 0;
  const u = units.spawn('seraph', 318.5, GROUND + 16, 28.5, { force: true, ...opts });
  u.data.next = game.now + 1e7;
  return u;
}
const phase = u => u.data.eliteJudgement?.phase ?? null;
const lock = u => {
  ok(runUntil(() => phase(u) === 'lock', J.firstMs + 4000) < J.firstMs + 4000, 'the eye locks on a defender in sight');
  events.length = 0;
};
const settle = () => run(TICK_MS * 4);
const roof = id => {
  for (let x = HOME.x - 14.5; x < HOME.x + 40; x++) for (let z = HOME.z - 30.5; z < HOME.z + 30; z++) world.setBlock(x, 6, z, id);
};

// --- tell first, then the beam ----------------------------------------------------------------
{
  const u = fresh();
  lock(u);
  run(J.lockMs * 0.5);
  victim.x += 3;
  run(J.lockMs * 0.35);
  settle();
  const rings = fx('telegraph').filter(row => row[6] === 'beam');
  ok(rings.length >= 3, 'gold rings while it stares');
  ok(rings.at(-1)[4] < rings[0][4], 'the rings close in');
  ok(Math.abs(rings.at(-1)[1] - victim.x) < 0.1, 'and follow the defender');
  eq(hits.length, 0, 'nothing is fired during the lock');
  ok(runUntil(() => phase(u) === 'set', J.lockMs) < J.lockMs, 'then the last ring is set');
  run(J.setMs * 0.5);
  eq(hits.length, 0, 'still time to step off');
  ok(runUntil(() => phase(u) === null, J.setMs + 1000) < J.setMs + 1000, 'it fires');
  settle();
  eq(fx('shot').filter(row => row[8] === 'beam').length, 1, 'exactly one beam');
  eq(hits.length, 1, 'a defender who stood still is hit');
  ok(said('fire') && u.data.eliteJudgement.next > game.now + J.everyMs / 2, 'and the eye needs time to open again');
}

// --- answer 1: break line of sight --------------------------------------------------------------
{
  const u = fresh();
  lock(u);
  roof(1);
  run(J.lockMs + J.setMs + 600);
  settle();
  ok(said('cover') && phase(u) === null, 'a roof breaks the lock');
  eq(fx('shot').filter(row => row[8] === 'beam').length, 0, 'no beam');
  eq(hits.length, 0, 'no damage');
  roof(0);
}

// --- answer 2: step off the ring once it is set -------------------------------------------------
{
  const u = fresh();
  lock(u);
  ok(runUntil(() => phase(u) === 'set', J.lockMs + 1500) < J.lockMs + 1500, 'set');
  victim.z += 4.5;
  ok(runUntil(() => phase(u) === null, J.setMs + 1000) < J.setMs + 1000, 'it still fires');
  settle();
  eq(fx('shot').filter(row => row[8] === 'beam').length, 1, 'at the set spot');
  eq(hits.length, 0, 'and misses the defender who stepped off');
}

// --- answer 3: burn it down to a blink ----------------------------------------------------------
{
  const u = fresh();
  lock(u);
  u.body.markHit('hull', null, 'explosive').takeDamage(u.maxHp * J.blindAt * 6, false, victim, 'rocket');
  ok(u.alive && u.data.eliteJudgement.taken >= u.maxHp * J.blindAt, 'the damage is counted');
  ok(runUntil(() => u.state === UNIT_STATE.STAGGER, 800) < 800, 'enough damage blinds and staggers it');
  run(J.lockMs + J.setMs);
  settle();
  ok(said('blind'), 'announced as blinded');
  eq(fx('shot').filter(row => row[8] === 'beam').length, 0, 'the beam never comes');
}

// --- an ordinary Seraph has no eye for this -----------------------------------------------------
{
  const u = fresh({});
  run(J.firstMs + J.lockMs + J.setMs + 1500);
  ok(!u.elite && !u.data.eliteJudgement, 'ordinary units do not run the hooks');
  eq(fx('shot').filter(row => row[8] === 'beam').length, 0, 'and fire no beam');
}

eq(units.errors, 0, `no behavior errors: ${units.lastError?.stack ?? ''}`);
console.log(`elite-seraph: ${checks} checks passed`);
