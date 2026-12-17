// MITE: crouch, dodgeable leap, pack turn-taking, climbing and chewing, on a synthetic map.
//   node tools/invasion/units/mite-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';
import { fireMountedRay } from '../../../server/sim/combat.js';
import { UNIT_DEFS } from '../../../shared/invasion/units/index.js';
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
  const world = makeWorld();
  const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world, broadcast() {} });
  const policy = game.mode.policy;
  const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
  const runUntil = (test, ms) => { let t = 0; while (t < ms && !test()) { game.step(TICK_MS); t += TICK_MS; } return t; };
  const soldier = (id, x, z) => {
    game.addClient(id, id);
    const p = game.entities.get(id);
    Object.assign(p, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0, lastDamage: null });
    return p;
  };
  return { game, world, policy, units: policy.units, run, runUntil, soldier };
}
const clear = f => { for (const u of f.units.list()) f.units.kill(u, { silent: true }); };

const def = UNIT_DEFS.find(d => d.id === 'mite');
ok(def.nav === 'climber' && def.armor === 'light' && !def.zones.some(z => z.weak), 'a light climber without a weak point');

// --- crouch, leap, bite; the dodge; the interrupt -------------------------------------------
const f = fixture();
f.run(100);
const p = f.soldier('h1', 370.5, 100.5);
const reset = () => {
  clear(f);
  Object.assign(p, { x: 370.5, y: GROUND, z: 100.5, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive' });
  f.run(400);
  const u = f.units.spawn('mite', 376.5, GROUND, 100.5);
  u.data.leapAt = 0;
  ok(f.runUntil(() => u.state === S.WINDUP, 2500) < 2500, 'a mite in leap range crouches');
  eq(u.data.act?.kind, 'leap', 'and the crouch is for a leap');
  return u;
};
{
  const u = reset();
  const crouch = f.runUntil(() => u.state === S.JUMP, 2500);
  ok(crouch >= 450 && crouch < 900, `the crouch is long enough to react to (${Math.round(crouch)} ms)`);
  eq(p.hp, 100, 'no damage before it arrives');
  ok(f.runUntil(() => u.state === S.ATTACK, 2500) < 2500, 'it lands on a standing soldier and bites');
  ok(p.hp < 100, 'the bite hurts');
}
{
  const u = reset();
  f.runUntil(() => u.state === S.JUMP, 2500);
  p.z += 4.5;
  ok(f.runUntil(() => !u.motion, 2500) < 2500, 'the leap ends');
  eq(u.state, S.STAGGER, 'a soldier who steps aside makes it whiff');
  eq(p.hp, 100, 'and takes nothing');
}
{
  const u = reset();
  f.run(250);
  u.body.markHit(null, null, 'small').takeDamage(12, false, p, 'test');
  ok(u.alive && u.state === S.STAGGER, 'a hit knocks it out of the crouch');
  let jumped = false;
  f.runUntil(() => { jumped ||= u.state === S.JUMP; return false; }, 1400);
  ok(!jumped, 'and the leap does not happen');
}
{
  // Close up it crouches and bites without leaping.
  clear(f);
  Object.assign(p, { x: 370.5, y: GROUND, z: 100.5, hp: 100, state: 'alive' });
  f.run(400);
  const u = f.units.spawn('mite', 371.7, GROUND, 100.5);
  ok(f.runUntil(() => u.state === S.WINDUP, 1500) < 1500 && u.data.act?.kind === 'bite', 'adjacent: crouch for a bite');
  ok(f.runUntil(() => u.state === S.ATTACK, 1500) < 1500 && p.hp < 100, 'then the bite');
}

{
  // Two rifle hits end it, through the real hitscan path: shell first, then the legs.
  clear(f);
  const u = f.units.spawn('mite', 390.5, GROUND, 30.5, { yaw: 0 });
  u.behavior = { update() {} };
  u.body.record(f.game.now);
  p.bot = true; // no lag rewind
  const shot = y => fireMountedRay(p, [390.5, GROUND + y, 25.5], [0, 0, 1], { damage: 25, cls: 'small', range: 100, key: 'test' }, f.game.contexts.combat);
  eq(shot(0.48).victimId, u.id, 'a shot at the shell hits');
  ok(u.alive && u.hp < u.maxHp, 'one hit does not kill it');
  shot(0.2);
  ok(!u.alive, 'the second one, in the legs, does');
  p.bot = false;
}

// --- a pack takes turns ----------------------------------------------------------------------
{
  clear(f);
  Object.assign(p, { x: 370.5, y: GROUND, z: 85.5, hp: 100, state: 'alive' });
  p.takeDamage = () => false;
  f.run(400);
  const pack = [];
  for (let i = 0; i < 10; i++) {
    const a = i / 10 * Math.PI * 2;
    const u = f.units.spawn('mite', p.x + Math.cos(a) * 7, GROUND, p.z + Math.sin(a) * 7);
    u.data.leapAt = 0;
    pack.push(u);
  }
  let most = 0, jumps = 0;
  const last = new Map();
  f.runUntil(() => {
    Object.assign(p, { x: 370.5, y: GROUND, z: 85.5, vx: 0, vy: 0, vz: 0 });
    let n = 0;
    for (const u of pack) {
      if (u.data.claim != null) n++;
      if (u.state === S.JUMP && last.get(u) !== S.JUMP) jumps++;
      last.set(u, u.state);
    }
    most = Math.max(most, n);
    return false;
  }, 6000);
  ok(most >= 2 && most <= 3, `at most three go for one soldier at once (saw ${most})`);
  ok(jumps >= 4, `and the pack keeps leaping (${jumps} leaps in 6 s)`);
  p.state = 'dead'; p.respawnAt = Infinity;
  clear(f);
}
eq(f.units.errors, 0, `no behavior threw: ${f.units.lastError?.stack ?? ''}`);

// --- walls: climb concrete, fall off when shot, chew steel ------------------------------------
{
  const g = fixture();
  g.run(100);
  for (let x = 318; x <= 350; x++) for (let y = GROUND; y < GROUND + 7; y++) {
    for (let z = 0; z < 52; z++) g.world.setBlock(x, y, z, 1);
    for (let z = 68; z < SZ; z++) g.world.setBlock(x, y, z, 1);
  }
  const build = kind => {
    for (const s of g.policy.structures.list()) g.policy.structures.remove(s.id);
    const out = [];
    for (let i = 0; i < 4; i++) {
      const placed = g.policy.structures.place(kind, { x: 334, y: GROUND, z: 54 + i * 4 }, 0, null, { free: true, instant: true });
      ok(placed.ok, `${kind} ${i} placed: ${placed.reason}`);
      out.push(placed.structure);
    }
    g.units.nav.configure(g.policy.lines.region(g.world.dimensions), g.policy.lines.objective());
    return out;
  };

  let walls = build('wall');
  let u = g.units.spawn('mite', 338.5, GROUND, 60.5);
  ok(g.runUntil(() => u.state === S.CLIMB, 8000) < 8000, `it climbs a concrete wall (x ${u.x.toFixed(1)}, state ${u.state})`);
  ok(g.runUntil(() => u.x < 333.5 && !u.motion, 9000) < 9000, `and gets over it (x ${u.x.toFixed(1)})`);
  clear(g);

  walls = build('wall');
  u = g.units.spawn('mite', 338.5, GROUND, 60.5);
  g.runUntil(() => u.state === S.CLIMB, 8000);
  g.run(300);
  u.body.markHit(null, null, 'small').takeDamage(12, false, null, 'test');
  ok(u.alive && u.state === S.STAGGER && !u.motion, 'shot on the way up, it lets go');
  g.run(850);
  ok(u.x > 334.5 && u.y < GROUND + 0.1, `and drops back on the near side (x ${u.x.toFixed(1)}, y ${u.y.toFixed(1)})`);
  clear(g);

  walls = build('steelwall');
  u = g.units.spawn('mite', 338.5, GROUND, 60.5);
  let climbed = false;
  const t = g.runUntil(() => { climbed ||= u.state === S.CLIMB; return walls.some(s => s.hp < s.maxHp); }, 12000);
  ok(t < 12000 && u.state === S.ATTACK, `a steel wall gets chewed (state ${u.state})`);
  ok(!climbed && u.x > 334, 'and not climbed');
  eq(g.units.errors, 0, `no behavior threw: ${g.units.lastError?.stack ?? ''}`);
}

// --- a soldier out of reach does not park the swarm -------------------------------------------
{
  const g = fixture();
  g.run(100);
  for (let x = 322; x <= 328; x++) for (let z = 56; z <= 64; z++) for (let y = GROUND; y < GROUND + 3; y++) g.world.setBlock(x, y, z, 1);
  const q = g.soldier('h2', 325.5, 60.5);
  g.units.nav.configure(g.policy.lines.region(g.world.dimensions), g.policy.lines.objective());
  g.run(400);
  const u = g.units.spawn('mite', 343.5, GROUND, 57.5);
  const t = g.runUntil(() => {
    Object.assign(q, { x: 325.5, y: GROUND + 3, z: 60.5, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive' });
    return u.x < 304;
  }, 30000);
  ok(t < 30000, `it gives up on a soldier up a ledge and marches on (x ${u.x.toFixed(1)})`);
  eq(g.units.errors, 0, `no behavior threw: ${g.units.lastError?.stack ?? ''}`);
}

// --- a turret that shot it gets chewed, although it is not in the way -------------------------
{
  const g = fixture();
  g.run(100);
  g.units.nav.configure(g.policy.lines.region(g.world.dimensions), g.policy.lines.objective());
  const placed = g.policy.structures.place('mgturret', { x: 344, y: GROUND, z: 74 }, 0, null, { free: true, instant: true });
  ok(placed.ok, `mgturret placed: ${placed.reason}`);
  const s = placed.structure, u = g.units.spawn('mite', 344.5, GROUND, 64.5);
  u.body.takeDamage = () => false;
  u.data._enemy = { until: Infinity, range: 32, prefer: null, target: { kind: 'structure', id: String(s.id), x: s.x + 0.5, y: s.y, z: s.z + 0.5, ref: s } };
  const t = g.runUntil(() => s.hp < s.maxHp, 12000);
  ok(t < 12000 && u.state === S.ATTACK, `it bites the turret (x ${u.x.toFixed(1)}, z ${u.z.toFixed(1)}, state ${u.state})`);
  eq(g.units.errors, 0, `no behavior threw: ${g.units.lastError?.stack ?? ''}`);
}

console.log(`mite: ${checks} checks passed`);
