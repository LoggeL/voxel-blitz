// MOTH on a synthetic map: it circles the line, dives with a readable windup, zaps the marked ring,
// and every answer works (step out, swat it, clip a wing, pop it while it is charged).
//   node tools/invasion/units/moth-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';
import { MOTH } from '../../../server/modes/conquest/invasion/units/behaviors/moth.js';
import { UNIT_STATE } from '../../../shared/invasion/wire.js';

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
const { game, units } = f;
f.run(100);
const SXP = 200.5, SZP = 100.5;
const p = f.soldier('h1', SXP, SZP);
const reset = () => {
  for (const u of units.list()) units.kill(u, { silent: true });
  f.run(TICK_MS * 2);
  Object.assign(p, { x: SXP, y: GROUND, z: SZP, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0, lastDamage: null });
  f.events.length = 0;
};
const moth = (dx = 9, readyIn = 200) => {
  const u = units.spawn('moth', SXP + dx, GROUND + 9, SZP, { force: true });
  u.data.readyAt = game.now + readyIn;
  return u;
};
const hit = (u, zone, amount) => u.body.markHit(zone, null, 'small').takeDamage(amount, false, p, 'test');

// --- the flock circles 6-12 m up, erratically, over its target ---------------------------------
{
  reset();
  const u = moth(30, 1e9);
  f.run(6000);
  let low = Infinity, high = -Infinity, far = 0, near = Infinity, moved = 0, x = u.x, z = u.z, offState = 0;
  for (let i = 0; i < 60; i++) {
    f.run(120);
    low = Math.min(low, u.y - GROUND); high = Math.max(high, u.y - GROUND);
    const d = Math.hypot(u.x - p.x, u.z - p.z);
    far = Math.max(far, d); near = Math.min(near, d);
    moved += Math.hypot(u.x - x, u.z - z); x = u.x; z = u.z;
    if (u.state !== UNIT_STATE.MOVE) offState++;
  }
  ok(low > 5.2 && high < 12.8, `it holds 6-12 m (${low.toFixed(1)}..${high.toFixed(1)})`);
  ok(high - low > 1.2, `its height wanders (${(high - low).toFixed(1)} m)`);
  ok(far < 18 && moved > 25, `it keeps moving around its target (max ${far.toFixed(1)} m away, ${moved.toFixed(0)} m flown)`);
  eq(offState, 0, 'circling is MOVE');
  eq(p.hp, 100, 'circling does no damage');
}

// --- dive: marked ring, a second to react, then arcs -----------------------------------------
{
  reset();
  const u = moth();
  ok(f.runUntil(() => u.state === UNIT_STATE.WINDUP, 4000) < 4000, 'it peels off into a dive');
  const t = f.runUntil(() => u.state === UNIT_STATE.ATTACK, 3000);
  ok(t >= MOTH.windupMs - 100 && t < MOTH.windupMs + 150, `the windup lasts ${Math.round(t)} ms`);
  const marks = f.fx('telegraph').filter(row => row[6] === 'arc');
  eq(marks.length, 1, 'the dive marks the ground once');
  ok(Math.hypot(marks[0][1] - SXP, marks[0][3] - SZP) < 0.6 && marks[0][4] === MOTH.ring, 'the ring is on the soldier');
  eq(p.hp, 100, 'no damage before the ring has filled');
  ok(u.y - GROUND < 5.5 && Math.hypot(u.x - p.x, u.z - p.z) < 5.5, `it has come down to the soldier (${(u.y - GROUND).toFixed(1)} m up)`);
  f.run(MOTH.zapMs - 60);
  ok(f.fx('shot').filter(row => row[8] === 'arc').length >= 3, 'three arcs are drawn');
  ok(p.hp < 90 && p.hp > 65, `standing in the ring costs health (${p.hp.toFixed(0)})`);
  f.run(400);
  ok(u.state === UNIT_STATE.SPECIAL2 && u.data.phase === 'recover' && u.y - GROUND < 6, 'afterwards it hangs drained, low and slow');
  const from = f.fx('shot').filter(row => row[8] === 'arc').map(row => Math.hypot(row[2] - u.data.hold[0], row[3] - u.data.hold[1], row[4] - u.data.hold[2]));
  ok(from.length >= 3 && from.every(d => d < 1.6), `the arcs leave from the drone (${from.map(d => d.toFixed(1)).join(', ')} m from its hold point)`);
  f.run(MOTH.recoverMs);
  eq(u.state, UNIT_STATE.MOVE, 'and it circles again once the window has passed');
}

// --- answer 1: step out of the ring ----------------------------------------------------------------
{
  reset();
  const u = moth();
  f.runUntil(() => u.state === UNIT_STATE.WINDUP, 4000);
  f.run(450);
  p.x = SXP - 6.5;
  f.runUntil(() => u.data.phase === 'recover', 3500);
  f.run(TICK_MS * 2);
  eq(p.hp, 100, 'outside the ring the arcs miss');
  ok(f.fx('shot').filter(row => row[8] === 'arc').length >= 3, 'and earth themselves in the ground');
}

// --- answer 2: cover -------------------------------------------------------------------------------
{
  reset();
  const u = moth();
  f.runUntil(() => u.state === UNIT_STATE.WINDUP, 4000);
  for (let x = 194; x <= 207; x++) for (let z = 94; z <= 107; z++) f.world.setBlock(x, GROUND + 2, z, 1);
  u.data.hold = [SXP + MOTH.holdDist, GROUND + 4.2, SZP];
  f.runUntil(() => u.data.phase === 'recover', 3500);
  eq(p.hp, 100, 'a roof between drone and soldier stops the arcs');
  for (let x = 194; x <= 207; x++) for (let z = 94; z <= 107; z++) f.world.setBlock(x, GROUND + 2, z, 0);
}

// --- answer 3: swat it mid-dive --------------------------------------------------------------------
{
  reset();
  const u = moth();
  f.runUntil(() => u.state === UNIT_STATE.WINDUP, 4000);
  f.run(400);
  hit(u, 'body', 15);
  ok(u.alive && u.state === UNIT_STATE.STAGGER, 'a hit mid-dive shorts it out');
  f.run(MOTH.staggerMs - 100);
  ok(u.y - GROUND < 4, `it drops to head height (${(u.y - GROUND).toFixed(1)} m)`);
  f.run(900);
  eq(p.hp, 100, 'and never zaps');
  ok(f.fx('custom').some(row => row[1] === u.n && row[3] === 'short'), 'the short circuit is announced');
}

// --- answer 4: clip a wing ------------------------------------------------------------------------
{
  reset();
  const u = moth(9, 1e9);
  f.run(1500);
  hit(u, 'wingR', 10);
  ok(!u.motion, 'one hit on a wing is not enough');
  hit(u, 'wingR', 10);
  ok(u.alive && !u.motion && u.data._speed.limp.factor < 1, 'one wing gone: it limps on, slower');
  u.data.readyAt = game.now;
  let high = 0, dived = false;
  for (let i = 0; i < 50; i++) {
    f.run(120);
    dived ||= u.state === UNIT_STATE.WINDUP || u.state === UNIT_STATE.SPECIAL;
    if (i >= 25) high = Math.max(high, u.y - GROUND);
  }
  ok(!dived && u.alive, 'and it no longer dives');
  ok(high < MOTH.limp.altitude[1] + 1.5, `circling low (${high.toFixed(1)} m)`);
  hit(u, 'wingL', 10);
  hit(u, 'wingL', 10);
  ok(u.alive && u.motion?.kind === 'crash' && u.state === UNIT_STATE.DYING, 'the second wing sends it spinning down');
  ok(f.runUntil(() => !u.alive, 8000) < 8000 && u.y < GROUND + 3, 'and it crashes on the ground');
}

// --- answer 5: pop it while it is charged ---------------------------------------------------------
{
  reset();
  const a = moth(9, 0);
  f.runUntil(() => a.state === UNIT_STATE.WINDUP, 4000);
  const b = units.spawn('moth', a.x + 1.2, a.y, a.z, { force: true });
  b.behavior = { update() {} };
  const calm = units.spawn('moth', 260.5, GROUND + 9, 30.5, { force: true });
  calm.behavior = { update() {} };
  units.kill(a, { killer: p });
  f.run(400);
  ok(b.hp < b.maxHp || !b.alive, 'a charged drone bursts into the one next to it');
  eq(calm.hp, calm.maxHp, 'and not into the far one');
  const c = moth(9, 1e9);
  f.run(500);
  const d = units.spawn('moth', c.x + 1.2, c.y, c.z, { force: true });
  d.behavior = { update() {} };
  units.kill(c, { killer: p });
  f.run(400);
  eq(d.hp, d.maxHp, 'a circling drone dies without a burst');
}

// --- a flock takes turns ----------------------------------------------------------------------------
{
  reset();
  p.takeDamage = () => false;
  const flock = [];
  for (let i = 0; i < 8; i++) { const u = moth(7 + i, 0); u.z += i - 4; flock.push(u); }
  let most = 0, dives = 0;
  const was = new Set();
  for (let t = 0; t < 14000; t += TICK_MS) {
    game.step(TICK_MS);
    let now = 0;
    for (const u of flock) {
      const on = u.data.phase === 'dive' || u.data.phase === 'zap';
      if (on) { now++; if (!was.has(u)) { was.add(u); dives++; } } else was.delete(u);
    }
    most = Math.max(most, now);
  }
  ok(dives >= 5, `the flock keeps attacking (${dives} dives)`);
  ok(most >= 1 && most <= MOTH.maxDivers, `never more than ${MOTH.maxDivers} on one soldier at once (${most})`);
}

eq(units.errors, 0, `no behavior threw: ${units.lastError?.stack ?? ''}`);
console.log(`invasion moth: ${checks} checks passed`);
