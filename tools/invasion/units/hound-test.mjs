// HOUND on a synthetic map: the pounce over a wall (crouch, ring, arc, bite) and the three answers to it.
//   node tools/invasion/units/hound-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';
import { fireMountedRay } from '../../../server/sim/combat.js';
import { HOUND } from '../../../server/modes/conquest/invasion/units/behaviors/hound.js';
import { combatDamage } from '../../../shared/combat-balance.js';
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
const { game, policy, units, world } = f;
f.run(100);
const clear = () => { for (const u of units.list()) units.kill(u, { silent: true }); };
const place = z => {
  const placed = policy.structures.place('wall', { x: 334, y: GROUND, z }, 0, null, { free: true, instant: true });
  ok(placed.ok, `wall placed: ${placed.reason}`);
};
for (let z = 42; z <= 74; z += 4) place(z);
const victim = f.soldier('h1', 328.5, 60.5);
victim.bot = true; // no lag rewind when he shoots
const reset = () => {
  clear();
  Object.assign(victim, { x: 328.5, y: GROUND, z: 60.5, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0, lastDamage: null });
  f.run(TICK_MS * 2);
  f.events.length = 0;
  const u = units.spawn('hound', 339.5, GROUND, 60.5, { yaw: Math.PI / 2 });
  u.data.pounceAt = game.now;
  return u;
};
const until = (u, state, ms = 6000) => f.runUntil(() => u.state === state, ms) < ms;
const rings = () => f.fx('telegraph').filter(row => row[6] === 'core');

// --- the pounce: crouch, ring, arc over the wall, bite ------------------------------------------
{
  const u = reset();
  ok(until(u, S.WINDUP, 2000), 'a soldier behind a wall makes it gather itself');
  eq(u.data.pounce?.id, 'h1', 'and he is the target');
  const t0 = game.now;
  eq(rings().length, 0, 'the landing point is not fixed yet');
  ok(f.runUntil(() => rings().length > 0, 1500) < 1500 && u.state === S.WINDUP, 'the ring appears while it is still crouched');
  const [, rx, , rz, radius, ms] = rings()[0];
  ok(Math.hypot(rx - victim.x, rz - victim.z) < 1 && radius === HOUND.pounce.radius, 'on the soldier');
  ok(ms >= 900, `with time to step out of it (${ms} ms)`);
  ok(until(u, S.JUMP), 'then it jumps');
  ok(game.now - t0 >= HOUND.pounce.gatherMs - TICK_MS * 3, `after a crouch one can read (${Math.round(game.now - t0)} ms)`);
  eq(victim.hp, 100, 'nothing hurts before it lands');
  let peak = u.y;
  ok(f.runUntil(() => { peak = Math.max(peak, u.y); return u.state !== S.JUMP; }, 4000) < 4000, 'the jump ends');
  ok(peak > GROUND + 3, `the arc clears the wall (peak ${peak.toFixed(1)})`);
  ok(u.x < 334, `it lands behind the wall (x ${u.x.toFixed(1)})`);
  eq(u.state, S.ATTACK, 'and pounces');
  const lost = 100 - victim.hp;
  ok(lost >= combatDamage(HOUND.pounce.damage) * 0.6 && victim.hp > 0, `the pounce hurts but does not kill (${lost.toFixed(0)})`);
}

// --- answer 1: step out of the ring ---------------------------------------------------------------
{
  const u = reset();
  ok(f.runUntil(() => rings().length > 0, 3000) < 3000, 'ring');
  victim.z += 6;
  ok(until(u, S.JUMP), 'it jumps at the mark');
  f.runUntil(() => u.state !== S.JUMP, 4000);
  eq(u.state, S.STAGGER, 'a dodged pounce ends in a skid');
  eq(victim.hp, 100, 'and hurts nobody');
}

// --- answer 2: the core while it crouches ----------------------------------------------------------
{
  const u = reset();
  ok(until(u, S.WINDUP, 2000), 'crouched');
  u.body.markHit('body', null, 'small').takeDamage(30, false, victim, 'test');
  eq(u.state, S.WINDUP, 'body hits do not break the crouch');
  let hp = u.hp;
  u.body.markHit('core', null, 'small').takeDamage(20, false, victim, 'test');
  eq(Math.round(hp - u.hp), 20, 'the upright core box is closed while it crouches');
  hp = u.hp;
  u.body.markHit('core_low', null, 'small').takeDamage(20, false, victim, 'test');
  eq(Math.round(hp - u.hp), 60, 'the lowered core is the weak zone');
  eq(u.state, S.STAGGER, 'and hitting it breaks the pounce');
  f.run(HOUND.interrupt.stunMs - 200);
  ok(!u.motion && u.x > 334.5, 'it stays on its side of the wall');
}

// --- answer 3: shoot it out of the air ----------------------------------------------------------------
{
  const u = reset();
  ok(until(u, S.JUMP), 'airborne');
  f.runUntil(() => u.y > GROUND + 2.2, 1500);
  u.body.markHit('core', null, 'small').takeDamage(25, false, victim, 'test');
  eq(u.state, S.STAGGER, 'a core hit in the air drops it out of the arc');
  ok(!u.motion, 'the leap is over');
  f.run(1500);
  ok(u.alive && u.y < GROUND + 3.6, `it falls (y ${u.y.toFixed(1)})`);
  eq(victim.hp, 100, 'and never reaches the soldier');
}

// --- the hit volumes through the real ray path -----------------------------------------------------------
{
  clear();
  const u = units.spawn('hound', 390.5, GROUND, 30.5, { yaw: 0, hp: 5000 });
  u.behavior = { update() {} };
  Object.assign(victim, { state: 'alive', hp: 100 });
  const shot = (origin, dir) => {
    u.body.record(game.now);
    const before = u.hp;
    const hit = fireMountedRay(victim, origin, dir, { damage: 20, cls: 'small', range: 100, key: 'test' }, game.contexts.combat);
    eq(hit.victimId, u.id, 'the ray finds the hound');
    return (before - u.hp) / combatDamage(20);
  };
  ok(Math.abs(shot([386.5, GROUND + 1.14, 30.05], [1, 0, 0]) - 2.5) < 0.2, 'side shot at the neck core is weak');
  ok(Math.abs(shot([386.5, GROUND + 0.7, 30.9], [1, 0, 0]) - 1) < 0.1, 'the flank is plain');
  ok(Math.abs(shot([386.5, GROUND + 1.0, 29.55], [1, 0, 0]) - 1) < 0.1, 'the skull is plain');
  units.api.setState(u, S.WINDUP);
  ok(Math.abs(shot([386.5, GROUND + 0.8, 30.15], [1, 0, 0]) - 3) < 0.2, 'crouched, the core is weak where it has dropped to');
}

// --- no prey: it jumps a wall that is in its way --------------------------------------------------------
{
  clear();
  victim.state = 'dead';
  victim.respawnAt = Infinity;
  for (let x = 318; x <= 350; x++) for (let y = GROUND; y < GROUND + 7; y++) {
    for (let z = 0; z < 42; z++) world.setBlock(x, y, z, 1);
    for (let z = 78; z < SZ; z++) world.setBlock(x, y, z, 1);
  }
  units.nav.configure(policy.lines.region(world.dimensions), policy.lines.objective());
  const u = units.spawn('hound', 346.5, GROUND, 60.5);
  let crouched = false, jumped = false;
  const t = f.runUntil(() => {
    crouched ||= u.state === S.WINDUP;
    jumped ||= u.state === S.JUMP;
    return u.x < 332;
  }, 20000);
  ok(t < 20000 && crouched && jumped, `it gathers itself and leaps the wall (x ${u.x.toFixed(1)}, ${Math.round(t)} ms)`);
}

// --- the drawn core sits in the weak box that is open in that state ---------------------------------------
{
  const { kit } = await import('../../../public/js/invasion/units/kit.js');
  const { default: model } = await import('../../../public/js/invasion/units/models/hound.js');
  const { default: def } = await import('../../../shared/invasion/units/hound.js');
  const { Vector3, Euler } = kit.THREE, pivot = new Vector3(0, 0.78, -0.12);
  const poses = [[S.IDLE, 1, 0], [S.MOVE, 1, 0], [S.WINDUP, 0.15, 0], [S.WINDUP, 0.7, 0], [S.JUMP, 0.2, 9], [S.JUMP, 0.6, -3],
    [S.JUMP, 1.1, -10], [S.ATTACK, 0.2, 0], [S.ATTACK, 0.6, 0], [S.STAGGER, 0.5, 0]];
  for (const [state, stateTime, vy] of poses) {
    let rot = [0, 0, 0], move = [0, 0, 0];
    model.pose({ rot: (i, ...r) => { if (i === 'body') rot = r; }, move: (i, ...m) => { if (i === 'body') move = m; }, hide() {}, glow() {}, glowAll() {} },
      { state, stateTime, vy, speed: state === S.MOVE ? def.speed : 0, walk: 0.6, seed: 0.3, aimYaw: 0, aimPitch: 0, hp: 1,
        hitTime: Infinity, shotTime: Infinity, lost: () => false, def, data: {} }, 1.7);
    const at = new Vector3(0, 1.122, -0.45).sub(pivot).applyEuler(new Euler(...rot, 'YXZ')).add(pivot).add(new Vector3(...move)).toArray();
    const zone = def.zones.find(z => z.weak && z.states.includes(state));
    ok(at.every((v, i) => v >= zone.min[i] && v <= zone.max[i]), `state ${state} at ${stateTime}s: core ${at.map(v => v.toFixed(2))} is inside ${zone.id}`);
  }
}

eq(units.errors, 0, `no behavior threw: ${units.lastError?.stack ?? ''}`);
console.log(`invasion hound: ${checks} checks passed`);
