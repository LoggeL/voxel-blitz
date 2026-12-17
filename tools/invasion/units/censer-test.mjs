// CENSER on a synthetic map: it winds up, lobs ringed shells that can be dodged, turns its
// back to stoke, is interrupted through the core and disarmed through the barrel.
//   node tools/invasion/units/censer-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';
import { CENSER as C } from '../../../server/modes/conquest/invasion/units/behaviors/censer.js';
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
  invasion: { lines: [lineRow(1, 'E', 250), lineRow(2, 'D', 160), lineRow(3, 'C', 70)], forge: null },
  conquest: { version: 2, bases: {}, combatArea: { minX: 2, maxX: SX - 2, minZ: 2, maxZ: SZ - 2 }, vehicleSpawns: [],
    flags: [flagRow('C', 70), flagRow('D', 160), flagRow('E', 250)] },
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

const POST = 250.5, Z = 60.5, YAW_WEST = Math.PI / 2;
const censerAt = (f, x) => f.units.spawn('censer', x, GROUND, Z, { yaw: YAW_WEST });
const move = (p, x, z) => Object.assign(p, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0 });
const hit = (u, zone, amount, cls = 'small') => u.body.markHit(zone, null, cls).takeDamage(amount, false, null, 'test');

// --- the salvo: windup, three rings, damage only when a ring is full, then the back is turned
{
  const f = fixture();
  f.run(100);
  const p = f.soldier('h1', POST + 10, Z);
  const u = censerAt(f, POST + 87.5);
  ok(f.runUntil(() => u.state === S.WINDUP, 8000) < 8000, 'it winds up on a soldier 78 m away');
  const windupAt = f.game.now;
  f.run(C.windupMs - 200);
  ok(u.state === S.WINDUP && f.fx('lob').length === 0, 'nothing is fired before the swing is over');
  ok(f.runUntil(() => u.state === S.ATTACK, 800) < 800 && f.game.now - windupAt >= C.windupMs - 50, 'then ATTACK');
  f.runUntil(() => f.units.ordnance.length === C.shells, 1600);
  f.run(100);
  const rings = f.fx('telegraph').filter(row => row[6] === 'mortar');
  ok(rings.length === C.shells && rings.every(row => row[5] === C.flightMs), 'one 2.5 s ring per shell');
  ok(f.fx('lob').length === C.shells, 'and one shell in the air per ring');
  ok(Math.hypot(rings[0][1] - p.x, rings[0][3] - p.z) < 0.6, 'the first ring is on the soldier');
  ok(rings.slice(1).every(row => Math.abs(row[3] - p.z) > 3.5 && Math.abs(row[1] - p.x) < 3), 'the others lie across the line of fire');
  ok(p.hp === 100 && f.fx('boom').length === 0, 'the rings do no damage while they fill');
  ok(f.runUntil(() => p.hp < 100, 2800) < 2800, 'standing in the ring hurts when it is full');
  p.hp = 100; p.takeDamage = () => false;
  ok(f.runUntil(() => u.state === S.SPECIAL, 2500) < 2500, 'after the salvo it stokes');
  f.run(1800);
  const facing = (-Math.sin(u.yaw)) * (p.x - u.x) + (-Math.cos(u.yaw)) * (p.z - u.z);
  ok(u.state === S.SPECIAL && facing / Math.hypot(p.x - u.x, p.z - u.z) < -0.9, 'with its back, and the censer, to the defenders');
  const hp = u.hp;
  hit(u, 'core', 40);
  ok(Math.abs(hp - u.hp - 120) < 1, 'the censer core takes triple damage through heavy armour');
  ok(f.runUntil(() => u.state !== S.SPECIAL, 2500) < 2500, 'and the window closes');
  ok(f.units.errors === 0, `no behavior threw: ${f.units.lastError?.stack ?? ''}`);
}

// --- the answer: walk out of the rings
{
  const f = fixture();
  f.run(100);
  const p = f.soldier('h1', POST + 10, Z);
  censerAt(f, POST + 87.5);
  ok(f.runUntil(() => f.fx('telegraph').some(row => row[6] === 'mortar'), 10000) < 10000, 'the first ring appears');
  f.run(1500);
  move(p, POST - 8, Z);
  f.run(3200);
  ok(f.fx('boom').length >= C.shells, 'all shells land');
  ok(p.hp === 100, 'a soldier who left the rings in 1.5 s is unhurt');
}

// --- the answer: hit the core during the swing and the salvo never comes
{
  const f = fixture();
  f.run(100);
  f.soldier('h1', POST + 10, Z);
  const u = censerAt(f, POST + 87.5);
  ok(f.runUntil(() => u.state === S.WINDUP, 8000) < 8000, 'second censer winds up');
  hit(u, 'core', 40);
  ok(u.state === S.STAGGER, 'a few core hits during the windup stagger it');
  f.run(3500);
  ok(f.fx('lob').length === 0, 'and no shell is fired');
}

// --- parts: no core = one shell per salvo, no barrel = no shells, it walks in
{
  const f = fixture();
  f.run(100);
  f.soldier('h1', POST + 10, Z).takeDamage = () => false;
  const u = censerAt(f, POST + 87.5);
  hit(u, 'core', 125, 'explosive');
  ok(f.units.api.partLost(u, 'core'), 'the core can be shot out');
  ok(f.runUntil(() => u.state === S.ATTACK, 14000) < 14000, 'it still fires');
  f.run(1900);
  ok(f.fx('lob').length === 1, 'but only one shell');
  hit(u, 'barrel', 270, 'explosive');
  ok(f.units.api.partLost(u, 'barrel'), 'the barrel can be shot off');
  const x = u.x;
  f.run(12000);
  ok(f.fx('lob').length === 1, 'without a barrel nothing is lobbed');
  ok(u.x < x - 12, `and it marches on the post (${x.toFixed(0)} -> ${u.x.toFixed(0)})`);
  ok(f.units.errors === 0, `no behavior threw: ${f.units.lastError?.stack ?? ''}`);
}

// --- distance: walks in to the standoff and stays there; stomps whoever walks up to it
{
  const f = fixture();
  f.run(100);
  const u = censerAt(f, POST + 135);
  f.run(32000);
  const d = Math.hypot(u.x - POST, u.z - Z);
  ok(d > C.nearest && d < C.standoff + 4, `it holds ${d.toFixed(0)} m from the post`);
  f.runUntil(() => !u.data.salvo && u.stateUntil <= f.game.now, 9000);
  u.data.nextAt = Infinity;
  const p = f.soldier('h1', u.x - 3.2, Z);
  ok(f.runUntil(() => u.state === S.SPECIAL2 && u.data.slam, 2500) < 2500, 'a soldier at its feet makes it rear up');
  f.run(C.stomp.windupMs - 250);
  ok(p.hp === 100, 'which gives 1.1 s');
  move(p, u.x - 3.2, u.z);
  ok(f.runUntil(() => p.hp < 100, 900) < 900, 'and then stamps');
  ok(f.units.errors === 0, `no behavior threw: ${f.units.lastError?.stack ?? ''}`);
}

// --- a wall in its way: it stamps it down, with the stamp's animation and no shell
{
  const f = fixture();
  f.policy.debugEnabled = true;
  f.run(100);
  const u = censerAt(f, POST + 87.5);
  hit(u, 'barrel', 270, 'explosive');
  const wall = [];
  for (let z = 20; z < 101; z += 4) {
    const r = f.policy.structures.place('wall', { x: 318, y: GROUND, z }, 0, null, { free: true, instant: true });
    if (r.ok) wall.push(r.structure);
  }
  ok(wall.length > 3, 'a wall stands across its way');
  const hp = () => wall.reduce((sum, s) => sum + (f.policy.structures.get(s.id) === s ? s.hp : 0), 0), full = hp();
  const seen = new Set();
  ok(f.runUntil(() => { seen.add(u.state); return hp() < full; }, 30000) < 30000, 'it walks up and damages the wall');
  ok(seen.has(S.SPECIAL2) && !seen.has(S.ATTACK), 'by stamping, not with the mortar animation');
  ok(f.units.errors === 0, `no behavior threw: ${f.units.lastError?.stack ?? ''}`);
}

// --- disarmed, it goes for a soldier off its path and stamps him
{
  const f = fixture();
  f.run(100);
  const u = censerAt(f, POST + 87.5);
  hit(u, 'barrel', 270, 'explosive');
  const p = f.soldier('h1', u.x, Z + 15);
  ok(f.runUntil(() => p.hp < 100, 15000) < 15000, 'it walks over to him and stamps');
  ok(f.units.errors === 0, `no behavior threw: ${f.units.lastError?.stack ?? ''}`);
}

console.log(`invasion censer: ${checks} checks passed`);
