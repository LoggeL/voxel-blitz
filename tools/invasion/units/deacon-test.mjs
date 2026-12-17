// DEACON on a synthetic map: it spools, hops a wall line and lands behind it; the halo is the answer
// (hit while spooling, hit in flight, shot off).
//   node tools/invasion/units/deacon-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';
import { fireMountedRay } from '../../../server/sim/combat.js';
import { TUNE } from '../../../server/modes/conquest/invasion/units/behaviors/deacon.js';
import { UNIT_STATE } from '../../../shared/invasion/wire.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };

const SX = 420, SY = 40, SZ = 120, GROUND = 2, WALL_X = 334;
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
  const runUntil = (test, ms) => { let t = 0; while (t < ms && !test()) { game.step(TICK_MS); t += TICK_MS; } return t; };
  const soldier = (id, x, z) => {
    game.addClient(id, id);
    const p = game.entities.get(id);
    Object.assign(p, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0, lastDamage: null });
    return p;
  };
  const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
  return { game, world, policy, units: policy.units, events, run, runUntil, soldier, fx };
}

const f = fixture();
const { game, policy, units } = f;
f.run(100);
// A 16 m corridor closed by four WALL segments.
for (let x = 318; x <= 350; x++) for (let y = GROUND; y < GROUND + 7; y++) {
  for (let z = 0; z < 52; z++) f.world.setBlock(x, y, z, 1);
  for (let z = 68; z < SZ; z++) f.world.setBlock(x, y, z, 1);
}
const walls = [];
for (let i = 0; i < 4; i++) walls.push(policy.structures.place('wall', { x: WALL_X, y: GROUND, z: 54 + i * 4 }, 0, null, { free: true, instant: true }).structure);
units.nav.configure(policy.lines.region(f.world.dimensions), policy.lines.objective());

const shooter = f.soldier('h1', 40.5, 110.5);   // out of the unit's sight
const clear = () => { for (const u of units.list()) units.kill(u, { silent: true }); units.ordnance.length = 0; };
const deacon = () => units.spawn('deacon', 346.5, GROUND, 60.5);
const haloHit = (u, amount) => u.body.markHit('halo', null, 'small').takeDamage(amount, false, shooter, 'test');

// --- spool, telegraph, hop, land behind the wall ------------------------------------------------
{
  const u = deacon();
  f.run(100);
  ok(f.runUntil(() => u.state === UNIT_STATE.WINDUP, 15000) < 15000, 'it spools up in front of the wall');
  ok(u.x > WALL_X + 1 && !u.motion, 'on its own side of it');
  const t0 = game.now, plan = u.data.plan;
  ok(plan && plan.to[0] < WALL_X - 1, `the planned landing is behind the wall (${plan?.to})`);
  f.run(TICK_MS * 3);
  const tele = f.fx('telegraph').find(row => row[6] === 'core');
  ok(tele && tele[5] >= TUNE.spoolMs + TUNE.flightMsMin, 'a ring marks the landing spot for spool plus flight');
  ok(f.runUntil(() => u.motion?.kind === 'hop', 3000) < 3000, 'then it lifts off');
  ok(game.now - t0 >= 800, `after a readable windup (${Math.round(game.now - t0)} ms)`);
  ok(u.state === UNIT_STATE.JUMP, 'in JUMP');
  let peak = u.y;
  ok(f.runUntil(() => { peak = Math.max(peak, u.y); return !u.motion; }, 4000) < 4000, 'the flight ends');
  ok(peak > GROUND + 3 && u.x < WALL_X && u.y < GROUND + 1.2, `over the wall and down behind it (peak ${peak.toFixed(1)}, x ${u.x.toFixed(1)}, y ${u.y.toFixed(1)})`);
  ok(Math.hypot(u.x - plan.to[0], u.z - plan.to[2]) < 3.5, 'near the ring');
  ok(walls.every(s => s.hp === s.maxHp), 'without touching the wall');
  ok(u.data.landUntil > game.now && u.data.jumpAt > game.now + 5000, 'a landing recovery and a jump cooldown follow');
  clear();
}

// --- halo hit while spooling cancels the jump ----------------------------------------------------
{
  const u = deacon();
  ok(f.runUntil(() => u.state === UNIT_STATE.WINDUP, 15000) < 15000, 'a second one spools');
  haloHit(u, 10);
  ok(u.state === UNIT_STATE.STAGGER && !u.data.plan, 'a halo hit cancels the spool and staggers it');
  f.run(TUNE.spoolStaggerMs + 800);
  ok(!u.motion && u.x > WALL_X && u.data.jumpAt > game.now, 'no jump follows');
  clear();
}

// --- halo hit mid-jump: it crashes -----------------------------------------------------------------
{
  const u = deacon();
  ok(f.runUntil(() => u.motion?.kind === 'hop', 15000) < 15000, 'a third one is in the air');
  f.run(650);
  ok(u.motion?.kind === 'hop' && u.y > GROUND + 2, 'at height');
  const hp = u.hp;
  haloHit(u, 10);
  ok(u.motion?.kind === 'fallout', 'a halo hit knocks it out of the arc');
  ok(u.state === UNIT_STATE.SPECIAL2, 'into the tumbling pose');
  ok(!(u.parts & 1), 'without the halo being destroyed');
  ok(f.runUntil(() => !u.motion, 5000) < 5000, 'it falls');
  ok(u.state === UNIT_STATE.STAGGER, 'and is staggered on impact');
  ok(u.alive && u.hp <= hp - TUNE.crashDamage, `with impact damage (${hp} -> ${u.hp})`);
  f.run(1500);
  ok(u.state === UNIT_STATE.STAGGER, 'the stun is a real punish window');
  clear();
}

// --- killed mid-jump: the body comes down first -------------------------------------------------------
{
  const u = deacon();
  ok(f.runUntil(() => u.motion?.kind === 'hop', 15000) < 15000, 'a fourth one is in the air');
  f.run(650);
  u.body.markHit('body', null, 'explosive').takeDamage(5000, false, shooter, 'rocket');
  ok(u.alive && u.motion?.kind === 'crash', 'a lethal hit in the air turns into a crash');
  ok(f.runUntil(() => !u.alive, 6000) < 6000 && u.y < GROUND + 5, `and it dies where it lands (y ${u.y.toFixed(1)})`);
  clear();
}

// --- halo shot off: it walks and has to break the wall -------------------------------------------------
{
  for (const s of walls) policy.structures.repair(s.id, s.maxHp, null);
  const u = deacon();
  u.data.jumpAt = Infinity;
  f.run(100);
  u.body.markHit('halo', null, 'explosive').takeDamage(50, false, shooter, 'rocket');
  ok(u.parts & 1 && u.alive, 'the halo is a destructible part that breaks before the unit does');
  ok(u.state === UNIT_STATE.STAGGER, 'losing it staggers');
  ok(u.def.nav === 'infantry' && u.def.speed === TUNE.walkSpeed, 'and turns it into slower infantry');
  u.data.jumpAt = 0;
  let jumped = false;
  f.runUntil(() => { jumped ||= u.motion?.kind === 'hop' || u.state === UNIT_STATE.WINDUP; return false; }, 14000);
  ok(!jumped, 'it never spools or jumps again');
  ok(u.x > WALL_X, `the wall holds it (x ${u.x.toFixed(1)})`);
  ok(walls.some(s => s.hp < s.maxHp), 'and it hits the wall instead');
  ok(f.fx('shot').some(row => row[1] === u.n && row[8] === 'arc'), 'with bolts that show where the damage comes from');
  clear();
}

// --- hit zones: the ring is exposed from the front above the shoulders, everything from behind -------------
{
  shooter.bot = true; // no lag rewind
  const ctx = game.contexts.combat, weapon = { damage: 2, cls: 'small', range: 100, key: 'test' };
  const u = units.spawn('deacon', 380.5, GROUND, 40.5, { yaw: 0 });   // faces -Z
  u.behavior = { update() {} };
  u.body.record(game.now);
  const shot = (from, dir) => { u.lastHit = null; fireMountedRay(shooter, from, dir, weapon, ctx); return u.lastHit?.zone; };
  ok(shot([380.5, GROUND + 1.6, 35.5], [0, 0, 1]) === 'chest', 'front, chest height: plate');
  ok(shot([380.5, GROUND + 1.93, 35.5], [0, 0, 1]) === 'head', 'front, face: head');
  ok(shot([380.79, GROUND + 1.93, 35.5], [0, 0, 1]) === 'halo', 'front, beside the head: the ring');
  ok(shot([380.5, GROUND + 2.22, 35.5], [0, 0, 1]) === 'halo', 'front, above the head: the ring');
  ok(shot([380.5, GROUND + 1.6, 45.5], [0, 0, -1]) === 'halo', 'behind: the thruster');
  ok(shot([380.5, GROUND + 0.6, 45.5], [0, 0, -1]) === 'body', 'behind, legs: plain');
  clear();
}

// --- the carbine raises before it fires ----------------------------------------------------------------------
{
  const victim = f.soldier('h2', 376.5, 100.5);
  victim.takeDamage = () => false;
  const u = units.spawn('deacon', 392.5, GROUND, 100.5);
  ok(f.runUntil(() => u.state === UNIT_STATE.ATTACK, 4000) < 4000, 'it raises the carbine at a soldier in range');
  const t0 = game.now, shots = () => u.body.shotSeq;
  ok(f.runUntil(() => shots() > 0, 3000) < 3000 && game.now - t0 >= TUNE.aimMs - 2 * TICK_MS, `first bolt after the aim tell (${Math.round(game.now - t0)} ms)`);
  f.run(TUNE.burst * TUNE.gapMs + 300);
  ok(shots() === TUNE.burst, `one burst of ${TUNE.burst} (${shots()})`);
  clear();
}

assert.equal(units.errors, 0, `no behavior threw: ${units.lastError?.stack ?? ''}`);
console.log(`invasion deacon: ${checks} checks passed`);
