// CANTOR on a synthetic map: the telegraphed salvo, dodging it, turret preference,
// keeping his distance, and what a shot-off rack does.
//   node tools/invasion/units/cantor-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';
import { CANTOR as C } from '../../../server/modes/conquest/invasion/units/behaviors/cantor.js';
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
  // Soldiers never die here: they count what hits them.
  const soldier = (id, x, z) => {
    game.addClient(id, id);
    const p = game.entities.get(id);
    Object.assign(p, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0, lastDamage: null });
    p.taken = 0;
    p.takeDamage = amount => { p.taken += amount; return false; };
    return p;
  };
  const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
  return { game, policy, units: policy.units, api: policy.units.api, events, run, runUntil, soldier, fx };
}
function setup(dist, x = 370.5) {
  const f = fixture();
  f.run(100);
  const p = f.soldier('h1', x - dist, 60.5);
  const u = f.units.spawn('cantor', x, GROUND, 60.5);
  f.run(TICK_MS * 2);
  f.events.length = 0;
  const hold = () => Object.assign(p, { vx: 0, vz: 0 });
  return { ...f, p, u, hold };
}
const rockets = f => f.fx('missile').filter(row => row.at(-1) === 'rocket');
const done = f => eq(f.units.errors, 0, `no behavior threw: ${f.units.lastError?.stack ?? ''}`);

// --- brace, ring, five rockets, reload -----------------------------------------------------------
{
  const f = setup(55), { u, p } = f;
  ok(f.runUntil(() => u.state === S.WINDUP, 9000) < 9000, 'he braces at a soldier 55 m away');
  const braced = f.game.now, x0 = u.x;
  const ringAt = f.runUntil(() => f.fx('telegraph').length > 0, 3000);
  ok(ringAt < C.windupMs && rockets(f).length === 0, 'the impact ring is up before the first rocket leaves');
  const [, tx, , tz, , ms, style] = f.fx('telegraph')[0];
  ok(style === 'rocket' && Math.hypot(tx - p.x, tz - p.z) < 2, 'the ring is on the soldier');
  ok(ms > 2000, `and leaves over two seconds to get out (${ms} ms)`);
  ok(f.runUntil(() => u.state === S.ATTACK, 3000) < 3000, 'then he fires');
  ok(f.game.now - braced >= C.windupMs - 100, 'after the full windup');
  ok(Math.abs(u.x - x0) < 1, 'he stands still while he braces');
  ok(f.runUntil(() => u.state === S.SPECIAL2, 3000) < 3000, 'and reloads afterwards');
  eq(rockets(f).length, 5, 'one rocket per pipe');
  ok(rockets(f).every(row => row.at(-2) <= 30), 'the rockets are slow');
  f.run(3000);
  eq(rockets(f).length, 5, 'no rockets during the reload');
  ok(p.taken > 15, `standing in the ring hurts (${p.taken.toFixed(0)})`);
  done(f);
}

// --- the ring can be dodged ----------------------------------------------------------------------
{
  const f = setup(55), { u, p } = f;
  ok(f.runUntil(() => f.fx('telegraph').length > 0, 12000) < 12000, 'a second cantor shows his ring');
  Object.assign(p, { z: p.z + 14, vx: 0, vz: 0 });
  p.taken = 0;
  ok(f.runUntil(() => u.state === S.SPECIAL2, 5000) < 5000, 'he empties his pipes at the old position');
  f.run(3200);
  eq(rockets(f).length, 5, 'all five were fired');
  eq(p.taken, 0, 'stepping out of the ring costs nothing');
  done(f);
}

// --- turrets come first --------------------------------------------------------------------------
{
  const f = setup(45), { u } = f;
  const placed = f.policy.structures.place('mgturret', { x: 315, y: GROUND, z: 76 }, 0, null, { free: true, instant: true });
  ok(placed.ok, `turret placed: ${placed.reason}`);
  f.policy.structures.tick = () => {};
  ok(f.runUntil(() => u.state === S.WINDUP, 9000) < 9000, 'he braces');
  eq(u.data.salvo.target.kind, 'structure', 'at the turret, although a soldier stands closer');
  eq(u.data.salvo.target.ref, placed.structure);
  ok(f.runUntil(() => placed.structure.hp < placed.structure.maxHp, 9000) < 9000, 'and the rockets damage it');
  done(f);
}

// --- he keeps his distance, but can be run down ------------------------------------------------------
{
  const f = setup(26, 350.5), { u, p } = f;
  u.data.salvoAt = Infinity;
  const d0 = Math.abs(u.x - p.x);
  f.run(2500);
  const d1 = Math.abs(u.x - p.x);
  ok(d1 > d0 + 3, `he gives ground to a close soldier (${d0.toFixed(1)} -> ${d1.toFixed(1)} m)`);
  p.x = u.x - 24;
  f.run(1600);
  p.x = u.x - 24;
  const x1 = u.x;
  f.run(2500);
  ok(Math.abs(u.x - x1) < 1.2, 'and then stands for a while');
  done(f);
}

// --- shooting the rack off while the pipes are lit ----------------------------------------------------
{
  const f = setup(55), { u, p } = f;
  ok(f.runUntil(() => u.state === S.WINDUP, 9000) < 9000, 'he braces');
  const friend = f.units.spawn('acolyte', u.x + 0.5, GROUND, u.z + 2);
  friend.behavior = { update() {} };
  const rack = u.def.zones.find(z => z.id === 'rack');
  u.body.markHit('rack', null, 'small').takeDamage(rack.hp / rack.weak + 2, false, p, 'test');
  ok(f.api.partLost(u, 'rack'), 'about three rifle hits break the rack');
  ok(u.alive && u.hp > u.maxHp * 0.3, `he survives it (${Math.round(u.hp)} hp)`);
  eq(u.state, S.STAGGER, 'and staggers');
  f.run(700);
  ok(!friend.alive, 'the loaded rack cooks off and takes the acolyte next to him');
  eq(rockets(f).length, 0, 'the braced salvo never leaves');
  p.x = u.x - 17;
  f.hold();
  p.taken = 0;
  f.events.length = 0;
  ok(f.runUntil(() => f.fx('shot').some(row => row[1] === u.n && row.at(-1) === 'bolt'), 9000) < 9000, 'afterwards he has a sidearm');
  f.run(9000);
  eq(rockets(f).length, 0, 'and never fires rockets again');
  eq(f.fx('telegraph').length, 0, 'or shows a ring');
  done(f);
}

console.log(`invasion cantor: ${checks} checks passed`);
