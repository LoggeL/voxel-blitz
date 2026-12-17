// ORGANIST on a synthetic map: it stops far out, plants, opens its pipes (the only time the core
// is weak), shells walls and the post with ringed volleys, packs up, and can be interrupted or silenced.
//   node tools/invasion/units/organist-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';
import { ORGANIST as C } from '../../../server/modes/conquest/invasion/units/behaviors/organist.js';
import { UNIT_STATE as S } from '../../../shared/invasion/wire.js';
import DEF from '../../../shared/invasion/units/organist.js';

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
  invasion: { lines: [lineRow(1, 'E', 200), lineRow(2, 'D', 130), lineRow(3, 'C', 60)], forge: null },
  conquest: { version: 2, bases: {}, combatArea: { minX: 2, maxX: SX - 2, minZ: 2, maxZ: SZ - 2 }, vehicleSpawns: [],
    flags: [flagRow('C', 60), flagRow('D', 130), flagRow('E', 200)] },
};

function makeWorld() {
  const cells = new Uint8Array(SX * SY * SZ);
  const index = (x, y, z) => (y * SZ + z) * SX + x;
  cells.fill(1, 0, GROUND * SX * SZ);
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

const POST = 200.5, Z = 60.5, YAW_WEST = Math.PI / 2;
const at = (f, x) => f.units.spawn('organist', x, GROUND, Z, { yaw: YAW_WEST });
const hit = (u, zone, amount, cls = 'small') => {
  const before = u.hp;
  u.body.markHit(zone, null, cls).takeDamage(amount, false, null, 'test');
  return before - u.hp;
};
const rings = f => f.fx('telegraph').filter(row => row[6] === 'mortar');
const wallAt = (f, z) => {
  const placed = f.policy.structures.place('wall', { x: 225, y: GROUND, z }, 0, null, { free: true, instant: true });
  ok(placed.ok, `wall placed: ${placed.reason}`);
  return placed.structure;
};
const clean = f => ok(f.units.errors === 0, `no behavior threw: ${f.units.lastError?.stack ?? ''}`);

// --- the cycle: stop far out, plant, open, ringed volley at walls and post, twice, pack up, move
{
  const f = fixture();
  f.run(100);
  const walls = [48, 54, 60, 66].map(z => wallAt(f, z));
  const u = at(f, POST + 141);
  f.run(1000);
  ok(u.state === S.MOVE, 'it marches first');
  ok(f.runUntil(() => u.state === S.WINDUP, 15000) < 15000, 'it plants its legs');
  const dist = Math.hypot(u.x - POST, u.z - Z);
  ok(dist >= 120 && dist <= C.standoff + 1, `it stops more than 120 m out (${dist.toFixed(1)})`);
  const plantAt = f.game.now;
  ok(Math.abs(hit(u, 'pipes', 100) - 10) < 0.5, 'planted: the pipe core is armoured plating');
  ok(f.runUntil(() => u.state === S.SPECIAL, 4000) < 4000 && f.game.now - plantAt >= 2400, 'then, after a readable windup, the pipes open');
  ok(f.fx('lob').length === 0, 'nothing has been fired yet');
  ok(Math.abs(hit(u, 'pipes', 100) - 300) < 1, 'open: the pipe core takes triple damage through siege armour');
  ok(Math.abs(hit(u, 'body', 100) - 10) < 0.5, 'the hull does not');
  const openAt = f.game.now;
  ok(f.runUntil(() => u.state === S.ATTACK, 6000) < 6000 && f.game.now - openAt >= C.openMs - 200, 'the window lasts, then it fires');
  ok(Math.abs(hit(u, 'pipes', 100) - 10) < 0.5, 'firing: the core is closed again');
  f.runUntil(() => u.state !== S.ATTACK || rings(f).length >= C.shells, 4000);
  f.run(100);
  const first = rings(f);
  ok(first.length === C.shells && f.fx('lob').length === C.shells, 'six shells, each with its ring');
  const c = Math.cos(u.yaw), s = Math.sin(u.yaw);
  ok(f.fx('lob').every((row, i) => {
    const [mx, my, mz] = DEF.volley.muzzles[i];
    return Math.hypot(row[2] - (u.x + mx * c + mz * s), row[3] - (u.y + my), row[4] - (u.z - mx * s + mz * c)) < 0.6;
  }), 'every shell leaves a drawn pipe mouth');
  ok(first.every(row => row[4] === C.radius && row[5] === C.flightMs), 'the rings fill for 3.6 s');
  const onWalls = first.filter(row => Math.abs(row[1] - 225.5) < 4), onPost = first.filter(row => Math.hypot(row[1] - POST, row[3] - Z) <= 12);
  ok(onWalls.length === C.shells - C.postShells, `most shells go at the walls (${onWalls.length})`);
  ok(onPost.length === C.postShells, `the rest at the command post (${onPost.length})`);
  ok(f.runUntil(() => walls.some(s => s.hp < s.maxHp), 6000) < 6000, 'the walls take the hits when the rings are full');
  ok(f.runUntil(() => u.state === S.SPECIAL, 5000) < 5000, 'the pipes open again for a second volley');
  ok(f.runUntil(() => u.state === S.SPECIAL2, 9000) < 9000, 'after the second volley it packs up');
  const from = { x: u.x, z: u.z };
  ok(f.runUntil(() => u.state === S.MOVE && Math.hypot(u.x - from.x, u.z - from.z) > 6, 12000) < 12000, 'and moves to another spot');
  ok(Math.hypot(u.x - POST, u.z - Z) > 118, 'without closing in');
  ok(f.runUntil(() => u.state === S.WINDUP, 14000) < 14000, 'where it plants again');
  clean(f);
}

// --- entering too close, it backs out before it plants
{
  const f = fixture();
  f.run(100);
  const u = at(f, POST + 104);
  ok(f.runUntil(() => u.state === S.WINDUP, 25000) < 25000, 'a close entry still ends in a plant');
  ok(Math.hypot(u.x - POST, u.z - Z) >= C.nearest - 1, `at 120 m or more (${Math.hypot(u.x - POST, u.z - Z).toFixed(1)})`);
  clean(f);
}

// --- the answer: walk out of the ring
{
  const f = fixture();
  f.run(100);
  const p = f.soldier('h1', POST, Z);
  at(f, POST + 130);
  ok(f.runUntil(() => rings(f).length > 0, 15000) < 15000, 'a ring appears on the post');
  const r = rings(f)[0];
  Object.assign(p, { x: r[1], z: r[3] });
  f.run(1800);
  ok(p.hp === 100, 'a filling ring does no damage');
  Object.assign(p, { x: POST - 40, z: Z });
  f.run(5500);
  ok(f.fx('boom').length >= C.shells, 'the volley lands');
  ok(p.hp === 100, 'a soldier who left the ring is unhurt');
  clean(f);
}

// --- the answer: enough fire into the open pipes and the volley misfires
{
  const f = fixture();
  f.run(100);
  const u = at(f, POST + 130);
  ok(f.runUntil(() => u.state === S.SPECIAL, 10000) < 10000, 'the pipes open');
  hit(u, 'pipes', C.interrupt / 3 - 20);
  ok(u.state === S.SPECIAL, 'a scratch does not stop it');
  hit(u, 'pipes', 40);
  ok(u.state === S.STAGGER, 'enough core damage in one window makes it misfire');
  ok(Math.abs(hit(u, 'pipes', 100) - 10) < 0.5, 'and the pipes slam shut');
  f.run(C.misfireMs - 400);
  ok(f.fx('lob').length === 0 && f.fx('boom').length === 1, 'no shells, only the cook-off');
  ok(f.runUntil(() => u.state === S.SPECIAL2, 2000) < 2000, 'it packs up to try again elsewhere');
  clean(f);
}

// --- the other answer: destroy the core and it never fires again
{
  const f = fixture();
  f.run(100);
  const u = at(f, POST + 130);
  ok(f.runUntil(() => u.state === S.SPECIAL, 10000) < 10000, 'the pipes open once more');
  hit(u, 'pipes', 900);
  ok(u.alive && f.units.api.partLost(u, 'pipes') && u.state === S.STAGGER, 'the pipe core breaks before the hull does');
  const x = u.x;
  f.run(12000);
  ok(f.fx('lob').length === 0, 'silenced: no volley');
  ok(u.state === S.MOVE && u.x < x - 8, `and it walks in instead (${(x - u.x).toFixed(1)} m)`);
  clean(f);
}

// --- under its legs: a ringed stomp, and the cook-off when it dies
{
  const f = fixture();
  f.run(100);
  const u = at(f, POST + 130);
  const p = f.soldier('h1', u.x - 4.5, Z);
  ok(f.runUntil(() => f.fx('telegraph').some(row => row[6] === 'stomp'), 2000) < 2000, 'a soldier under it gets a stomp ring');
  ok(p.hp === 100, 'with time to run');
  ok(f.runUntil(() => p.hp < 100, C.stomp.windupMs + 500) < C.stomp.windupMs + 500, 'and is stomped if he stays');
  p.state = 'dead'; p.respawnAt = Infinity;
  const mite = f.units.spawn('mite', u.x + 3, GROUND, Z + 3, { force: true });
  mite.behavior = { update() {} };
  u.hp = 5;
  hit(u, 'body', 1000, 'explosive');
  f.game.killPlayer(u.body, null, 'test', false);
  f.run(C.death.delayMs - 300);
  ok(!u.alive && mite.alive, 'the wreck waits before it cooks off');
  f.run(700);
  ok(!mite.alive, 'then takes the Choir around it along');
  clean(f);
}

console.log(`organist: ${checks} checks passed`);
