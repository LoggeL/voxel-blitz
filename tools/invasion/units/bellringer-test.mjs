// BELLRINGER on a synthetic map: it plants at a wall and detonates after the toll, a body kill is a dud,
// a broken bell goes off at once on the Choir around it, and bells chain.
//   node tools/invasion/units/bellringer-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';
import { fireMountedRay } from '../../../server/sim/combat.js';
import { BELLRINGER as B } from '../../../server/modes/conquest/invasion/units/behaviors/bellringer.js';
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
  const events = [], frames = [];
  const world = makeWorld();
  const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world,
    broadcast: snap => { events.push(...snap.events); if (snap.units) frames.push(snap.units); game.lastSnapshot = snap; } });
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
  return { game, world, policy, units: policy.units, events, frames, run, runUntil, soldier, fx };
}

const f = fixture();
const { game, policy, units } = f;
f.run(100);
const shooter = f.soldier('h1', 40.5, 110.5);
shooter.bot = true; // no lag rewind
const reset = () => {
  for (const u of units.list()) units.kill(u, { silent: true });
  for (const s of policy.structures.list()) policy.structures.remove(s.id);
  units.ordnance.length = 0;
  f.run(TICK_MS * 2);
  f.events.length = 0;
};
const wall = (z, x = 334) => {
  const placed = policy.structures.place('wall', { x, y: GROUND, z }, 0, null, { free: true, instant: true });
  ok(placed.ok, `wall placed: ${placed.reason}`);
  return placed.structure;
};
const ringer = (x, z) => units.spawn('bellringer', x, GROUND, z, { force: true, yaw: 0 });
const still = u => { u.behavior = { ...u.behavior, update() {} }; return u; };
/** A hit on a named zone through the combat body, with the kill reported like a weapon path does. */
const hit = (u, zone, amount) => {
  const lethal = u.body.markHit(zone, null, 'small').takeDamage(amount, false, shooter, 'test');
  if (lethal) game.killPlayer(u.body, shooter, 'test', false);
  return lethal;
};

// --- it runs for the wall, plants, tolls, detonates ------------------------------------
{
  reset();
  const walls = [wall(54), wall(58), wall(62)];
  const u = ringer(356.5, 60.5);
  ok(f.runUntil(() => u.state === UNIT_STATE.WINDUP, 15000) < 15000, 'it reaches a wall and plants');
  ok(u.x < 338.5 && walls.includes(u.data.wall), `it planted against a wall segment (x ${u.x.toFixed(1)})`);
  const target = u.data.wall, x = u.x, z = u.z;
  f.run(B.fuseMs - 300);
  ok(u.alive && u.state === UNIT_STATE.WINDUP, 'it is still tolling shortly before the fuse ends');
  ok(Math.hypot(u.x - x, u.z - z) < 0.3, 'planted: it does not move');
  ok(walls.every(s => s.hp === s.maxHp), 'the walls are untouched during the toll');
  const rings = f.fx('telegraph');
  ok(rings.some(r => r[5] === B.fuseMs && r[6] === 'bell'), 'a ring fills over the whole fuse');
  ok(rings.some(r => r[5] <= B.finalMs && r[6] === 'core'), 'and a hot ring announces the end');
  ok(f.fx('custom').filter(r => r[1] === u.n && r[3] === 'toll').length >= 6, 'the tolls speed up');
  ok(!f.fx('boom').length, 'no blast yet');
  ok(f.runUntil(() => u.state === UNIT_STATE.ATTACK, 800) < 800, 'the fuse ends in ATTACK');
  eq(target.stage, 3, 'the segment it was set against collapses');
  const rest = walls.filter(s => s !== target);
  ok(rest.some(s => s.hp < s.maxHp), 'the blast chips the wall next to it');
  ok(policy.structures.list().length >= 1, 'but does not level the whole line');
  ok(!hit(u, 'body', 5000) && u.alive, 'the fireball cannot be shot for a kill');
  ok(f.runUntil(() => !u.alive, 1500) < 1500, 'the body is gone after the burst');
  f.run(TICK_MS * 2);
  ok(!f.fx('death').some(r => r[1] === u.n), 'without a death pose (the bell is gone)');
}

// --- killed through the body while tolling: a dud ------------------------------------------
{
  reset();
  const s = wall(58);
  const u = ringer(340.5, 60.5);
  ok(f.runUntil(() => u.state === UNIT_STATE.WINDUP, 8000) < 8000, 'planted');
  f.run(1500);
  f.events.length = 0;
  ok(hit(u, 'body', 5000) && !u.alive, 'a body kill');
  f.run(2500);
  eq(s.hp, s.maxHp, 'the charge never goes off');
  ok(!f.fx('boom').length, 'no blast');
}

// --- the bell shot: it goes off at once, on its friends --------------------------------------------
{
  reset();
  const u = still(ringer(360.5, 60.5));
  const friends = [[358, 60.5], [363, 60.5], [360.5, 57.5], [362.5, 58.5]].map(([x, z]) => still(units.spawn('acolyte', x, GROUND, z, { force: true })));
  const far = still(units.spawn('acolyte', 360.5, GROUND, 90.5, { force: true }));
  u.body.record(game.now);
  const kills = shooter.kills, weapon = { damage: 30, cls: 'small', range: 100, key: 'test' };
  let shots = 0;
  while (u.alive && shots < 12) {
    // From behind, into the bell on its back.
    const ray = fireMountedRay(shooter, [360.5, GROUND + 2, 67.5], [0, 0, -1], weapon, game.contexts.combat);
    eq(ray.victimId, u.id, 'the ray hits the bellringer');
    shots++;
  }
  ok(shots >= 2 && shots <= 4, `a short burst on the bell sets it off (${shots} rounds)`);
  ok(u.parts & 1, 'the bell part is gone');
  eq(shooter.kills, kills + 1, 'the shooter gets the kill');
  ok(friends.every(c => c.alive), 'the blast comes a beat later');
  f.run(B.cookoff.delayMs + 200);
  ok(friends.every(c => !c.alive), 'and takes the Choir units around it');
  ok(far.alive, 'but not the ones outside its radius');
  eq(shooter.kills, kills + 1 + friends.length, 'their kills go to the shooter');
  ok(f.fx('boom').length === 1, 'one blast');
}

// --- the weak box does not steal shots at the front plate ---------------------------------------------
{
  reset();
  const u = still(ringer(360.5, 60.5));
  u.body.record(game.now);
  const bell = u.partHp.bell, hp = u.hp;
  const ray = fireMountedRay(shooter, [360.8, GROUND + 1.38, 53.5], [0, 0, 1], { damage: 30, cls: 'small', range: 100, key: 'test' }, game.contexts.combat);
  ok(ray.victimId === u.id && u.hp < hp, 'a chest shot from the front hurts it');
  eq(u.partHp.bell, bell, 'and leaves the bell alone');
}

// --- a hurt bellringer still cooks off on a bell hit ---------------------------------------------------
{
  reset();
  const u = still(ringer(360.5, 60.5));
  u.hp = 20;
  ok(hit(u, 'bell', 12), 'a bell hit that kills counts as breaking the bell');
  f.run(B.cookoff.delayMs + 200);
  ok(f.fx('boom').length === 1, 'and it goes off');
}

// --- bells chain ---------------------------------------------------------------------------------------
{
  reset();
  const a = still(ringer(360.5, 60.5)), b = still(ringer(363.5, 60.5));
  f.run(TICK_MS * 2);
  hit(a, 'bell', 500);
  ok(!a.alive && b.alive, 'the second one outlives the shot');
  f.run(900);
  ok(!b.alive, 'and goes up in the blast of the first');
  eq(f.fx('boom').length, 2, 'two blasts');
}

// --- broken late in the toll, the wall suffers but stands ----------------------------------------------
{
  reset();
  const s = wall(58);
  const u = ringer(340.5, 60.5);
  ok(f.runUntil(() => u.state === UNIT_STATE.WINDUP, 8000) < 8000, 'planted');
  f.run(1600);
  ok(hit(u, 'bell', 500), 'bell broken in the toll');
  f.run(B.cookoff.delayMs + 300);
  ok(s.stage < 3 && s.hp < s.maxHp - 400, `the wall is hurt but stands (${Math.ceil(s.hp)} / ${s.maxHp})`);
}

// --- no wall: it carries the charge to the command post -------------------------------------------------
{
  reset();
  const post = policy.lines.objective();
  const u = ringer(post.x + 30, post.z);
  ok(f.runUntil(() => u.state === UNIT_STATE.WINDUP, 20000) < 20000, 'it plants without any wall');
  ok(Math.hypot(u.x - post.x, u.z - post.z) < post.radius, 'inside the command post ring');
}

eq(units.errors, 0, `no behavior threw: ${units.lastError?.stack ?? ''}`);
console.log(`bellringer: ${checks} checks passed`);
