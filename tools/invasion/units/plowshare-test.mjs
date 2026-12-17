// PLOWSHARE on a synthetic map: run-up, telegraphed rev, breach, stun with the radiator open,
// and the answers to it (dodge, stall, tank traps, a wall that holds).
//   node tools/invasion/units/plowshare-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';
import { ARMOR_FACTOR, UNIT_STATE as S } from '../../../shared/invasion/wire.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const near = (actual, expected, message, eps = 0.5) => ok(Math.abs(actual - expected) <= eps, `${message}: ${actual} vs ${expected}`);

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
  const place = (kind, x, z) => {
    const placed = policy.structures.place(kind, { x, y: GROUND, z }, 0, null, { free: true, instant: true });
    ok(placed.ok, `${kind} placed: ${placed.reason}`);
    return placed.structure;
  };
  return { game, world, policy, units: policy.units, api: policy.units.api, run, runUntil, soldier, fx, place };
}
const revving = u => u.state === S.WINDUP && u.motion?.plowshare;
const stands = (f, s) => f.policy.structures.get(s.id) === s;
function ram(f, x = 362.5) {
  f.run(100);
  const u = f.units.spawn('plowshare', x, GROUND, 60.5, { force: true });
  u.data.readyAt = 0;
  return u;
}

// --- run-up, telegraph, breach, stun, vent ---------------------------------------------
{
  const f = fixture();
  const walls = [54, 58, 62].map(z => f.place('wall', 334, z));
  const flank = f.place('steelwall', 330, 67);
  const u = ram(f, 345.5);
  ok(f.runUntil(() => revving(u), 20000) < 20000, 'it revs at a wall');
  ok(u.x - 335 >= 10, `it backed off for a run-up first (x ${u.x.toFixed(1)})`);
  near(Math.abs(u.yaw), Math.PI / 2, 'it is squared up to the wall', 0.35);
  f.run(TICK_MS * 3);
  const rings = f.fx('telegraph').filter(row => row[6] === 'stomp');
  ok(rings.length >= 3, `the lane is telegraphed (${rings.length} rings)`);
  ok(rings.some(row => row[1] < 341), 'as far as the wall');
  const x0 = u.x, revMs = f.runUntil(() => u.state !== S.WINDUP, 5000) + TICK_MS * 3;
  ok(revMs > 1800 && revMs < 2400, `the rev takes about 2 s (${revMs.toFixed(0)} ms)`);
  ok(u.state === S.ATTACK, 'the charge itself is ATTACK');
  near(u.x, x0, 'it did not move before the rev was over', 1.2);
  ok(walls.every(s => stands(f, s)), 'and the walls stood until then');
  ok(f.runUntil(() => u.state === S.STAGGER, 6000) < 6000, 'the charge ends stunned');
  ok(walls.every(s => !stands(f, s)), 'it tore all three segments out at once');
  ok(!stands(f, flank) || flank.hp < flank.maxHp, 'the segment beside the breach is cracked');
  ok(u.x < 341, `it ended up in the breach (x ${u.x.toFixed(1)})`);
  ok(u.stateUntil - u.stateSince >= 4000, 'the stun lasts a few seconds');

  const hit = (zone, cls, amount = 100) => { const before = u.hp; u.body.markHit(zone, null, cls).takeDamage(amount, false, null, 'test'); return before - u.hp; };
  near(hit('radiator', 'small'), 300, 'stunned, the radiator is open');
  near(hit('hull', 'small'), 100 * ARMOR_FACTOR.siege, 'the hull is siege plating');
  near(hit('blade', 'small'), 100 * 0.02 * ARMOR_FACTOR.siege, 'bullets ring off the blade', 0.05);
  near(hit('blade', 'explosive'), 50, 'the blade takes half of a rocket');

  ok(f.runUntil(() => u.state !== S.STAGGER, 6000) < 6000, 'the stun ends');
  f.run(TICK_MS * 3);
  ok(u.state === S.SPECIAL2, 'then it vents');
  near(hit('radiator', 'small'), 300, 'the radiator stays open while it vents');
  ok(f.runUntil(() => u.state !== S.SPECIAL2, 3000) < 3000, 'venting ends');
  near(hit('radiator', 'small'), 100 * 2.2 * ARMOR_FACTOR.siege, 'shut, the radiator is only thin plating', 1);
  f.place('wall', 322, 58);
  ok(f.runUntil(() => revving(u), 3500) >= 3500, 'no second charge during the cooldown');
  ok(f.units.errors === 0, `no behavior threw: ${f.units.lastError?.stack ?? ''}`);
}

// --- the lane hits, a step to the side does not -------------------------------------------
{
  const f = fixture();
  for (const z of [54, 58, 62]) f.place('wall', 334, z);
  const u = ram(f);
  ok(f.runUntil(() => revving(u), 20000) < 20000, 'it revs');
  const inLane = f.soldier('a', 331.2, u.z), aside = f.soldier('b', 331.2, u.z + 10);
  ok(f.runUntil(() => u.state === S.STAGGER, 9000) < 9000, 'the charge runs out');
  ok(inLane.hp < 60, `a soldier behind the wall in the lane is run down (hp ${inLane.hp})`);
  ok(aside.hp === 100, 'a soldier who stepped out of the lane is not');
}

// --- shooting the radiator during the rev stalls it -----------------------------------------
{
  const f = fixture();
  const walls = [54, 58, 62].map(z => f.place('wall', 334, z));
  const u = ram(f);
  ok(f.runUntil(() => revving(u), 20000) < 20000, 'it revs');
  u.body.markHit('hull', null, 'small').takeDamage(300, false, null, 'test');
  ok(revving(u), 'bullets on the hull do not stop it');
  u.body.markHit('radiator', null, 'explosive').takeDamage(60, false, null, 'rocket');
  ok(u.state === S.STAGGER && !u.motion, 'a rocket into the radiator stalls the charge');
  f.run(2500);
  ok(u.state === S.STAGGER && walls.every(s => stands(f, s) && s.hp === s.maxHp), 'and the wall is untouched');
}

// --- tank traps stop it ---------------------------------------------------------------------
{
  const f = fixture();
  const walls = [54, 58, 62].map(z => f.place('wall', 334, z));
  const u = ram(f);
  ok(f.runUntil(() => revving(u), 20000) < 20000, 'it revs');
  const traps = f.place('traps', 341, Math.round(u.z));
  ok(f.runUntil(() => u.state === S.STAGGER, 9000) < 9000, 'the charge ends');
  ok(u.x > 342, `in front of the traps (x ${u.x.toFixed(1)})`);
  ok(!stands(f, traps) || traps.hp < traps.maxHp, 'the traps took the impact');
  ok(u.stateUntil - u.stateSince >= 6000, 'and it is stunned for longer');
  ok(walls.every(s => stands(f, s)), 'the wall behind them stands');
}

// --- a steel wall holds --------------------------------------------------------------------------
{
  const f = fixture();
  const walls = [54, 58, 62].map(z => f.place('steelwall', 334, z));
  const u = ram(f);
  ok(f.runUntil(() => u.state === S.STAGGER, 25000) < 25000, 'it charges a steel wall');
  ok(walls.every(s => stands(f, s)) && walls.some(s => s.hp < s.maxHp), 'the steel wall is hurt but holds');
  ok(u.x > 335, `and stops the ram (x ${u.x.toFixed(1)})`);
  ok(f.units.errors === 0, `no behavior threw: ${f.units.lastError?.stack ?? ''}`);
}

// --- up close the blade digs in first; the blow misses whoever got around it ---------------
for (const dodge of [false, true]) {
  const f = fixture();
  const u = ram(f);
  u.data.readyAt = Infinity;
  const p = f.soldier('a', u.x - 3.6, u.z);
  ok(f.runUntil(() => u.state === S.SPECIAL, 3000) < 3000, 'a defender in reach is answered with a heave');
  f.run(600);
  ok(p.hp === 100, 'nothing lands during the dig');
  if (dodge) Object.assign(p, { x: u.x + 3.6, vx: 0, vz: 0 });
  f.run(500);
  ok(dodge ? p.hp === 100 : p.hp < 100, dodge ? 'behind it the blow misses' : 'then the blade comes up');
  ok(f.units.errors === 0, `no behavior threw: ${f.units.lastError?.stack ?? ''}`);
}

console.log(`plowshare: ${checks} checks passed`);
