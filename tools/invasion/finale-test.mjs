// The win moment: the CATHEDRAL's death in wave 12 cuts the power of every unit left, they go down in a ring
// from the boss outward, and victory waits for the last one. Client: flicker, dark wreck, ring, clean-up.
//   node tools/invasion/finale-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { FINALE } from '../../server/modes/conquest/invasion/finale.js';
import { create, powerAt, ringRadius } from '../../public/js/invasion/fx/finale.js';
import { UnitView } from '../../public/js/invasion/units/view.js';
import * as THREE from '../../public/js/vendor/three.module.js';
import { unitCode } from '../../shared/invasion/units/index.js';
import { UNIT_STATE, encodeUnit } from '../../shared/invasion/wire.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

const SX = 420, SY = 48, SZ = 120, GROUND = 2;
const spot = (x, z) => ({ x: x + 0.5, y: GROUND, z: z + 0.5 });
const ring = (x, z) => Array.from({ length: 8 }, (_, i) => ({ ...spot(x + Math.round(Math.cos(i * Math.PI / 4) * 5), z + Math.round(Math.sin(i * Math.PI / 4) * 5)), yaw: 0 }));
const lineRow = (n, flag, x) => ({
  n, name: `LINE ${n}`, flag, post: { ...spot(x, 60), radius: 12 },
  buildZone: { x0: x, z0: 20, x1: x + 70, z1: 100 },
  spawns: [{ side: 'center', x: x + 100, z: 52, w: 16, d: 14 }],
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
function fixture(wave) {
  const events = [];
  const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world: makeWorld(),
    broadcast: snap => { events.push(...snap.events); } });
  const policy = game.mode.policy, units = policy.units;
  game.addClient('p1', 'p1');
  const p = game.entities.get('p1');
  Object.assign(p, { x: 30, y: GROUND, z: 30, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0 });
  p.beforeDamage = () => 0;
  const step = () => game.step(TICK_MS);
  for (let i = 0; i < 5; i++) step();
  ok(policy.waves.jump(wave, game.now), `jump to wave ${wave}`);
  policy.waves.holdUntil = policy.waves.pushAt = Infinity; // nobody walks in by himself
  policy.extras.module('flagship').skip(); // the battleship has a test of its own (x-flagship-test.mjs)
  const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
  const add = (type, x, y = GROUND) => units.spawn(type, x, y, 60.5, { force: true });
  return { game, policy, units, step, fx, add };
}

// --- server: the run ---------------------------------------------------------------------------------
{
  const f = fixture(12), { game, policy, units } = f;
  const boss = f.add('cathedral', 300.5);
  const near = f.add('acolyte', 318.5), mid = f.add('acolyte', 345.5), far = f.add('acolyte', 385.5);
  const moth = f.add('moth', 352.5, 24);
  f.step();
  ok(!policy.finale.active && !f.fx('finale').length, 'no finale while the boss stands');
  ok(policy.waves.queue.length > 0, 'the wave still had units to send');

  units.kill(boss);
  f.step();
  const t0 = game.now;
  ok(policy.finale.active, 'the CATHEDRAL starts the finale');
  eq(policy.waves.queue.length, 0, 'nobody else enters');
  for (const u of [near, mid, far, moth]) {
    ok(u.alive && u.state === UNIT_STATE.STAGGER && u.motion?.kind === 'powerdown', `${u.type} stutters`);
    ok(!units.damage(u, { amount: 1e6, cls: 'he' }) && u.hp === u.maxHp, `${u.type} goes down by the ring, not by a shot`);
  }
  f.step();
  const [row] = f.fx('finale');
  ok(row && row[8].length === 8, 'one finale fx entry with a time for each unit');

  const downAt = new Map();
  let mothLowest = moth.y;
  for (let i = 0; i < 400 && policy.phase === 'live' && !policy.waves.held; i++) {
    f.step();
    if (moth.alive) mothLowest = moth.y;
    for (const u of [near, mid, far, moth]) if (!u.alive && !downAt.has(u)) downAt.set(u, game.now - t0);
    if (units.aliveCount) ok(policy.waves.phase === 'assault', 'no victory while a unit stands');
  }
  eq(downAt.size, 4, 'every unit goes down');
  ok(downAt.get(near) < downAt.get(mid) && downAt.get(mid) < downAt.get(far), 'the collapse spreads outward');
  ok(downAt.get(near) >= FINALE.leadMs, 'they stutter before the first one drops');
  ok(downAt.get(far) > 3500 && downAt.get(far) < 4200, `the farthest falls after about 4 s (${Math.round(downAt.get(far))} ms)`);
  ok(mothLowest < GROUND + 4, `a flyer comes down with it (${mothLowest.toFixed(1)})`);
  ok(policy.waves.held && policy.extras.get('encore').won, 'victory follows: it is booked, and the team is asked GO HOME or ENCORE (x-encore-test.mjs)');
  ok(game.now - t0 >= downAt.get(far) + FINALE.tailMs - 3 * TICK_MS, 'and only after a beat of quiet');
  f.step();
  eq(f.fx('powerdown').map(r => r[1]).sort(), [near, mid, far, moth].map(u => u.n).sort(), 'each collapse is a powerdown');
  eq(f.fx('death').map(r => r[1]), [boss.n], 'only the boss dies the loud way');
}

// --- server: no defeat during the run; nothing before wave 12, nothing on a silent kill ---------------
{
  const f = fixture(12), boss = f.add('cathedral', 300.5);
  f.add('acolyte', 340.5);
  f.units.kill(boss);
  f.step();
  for (const line of f.policy.lines.lines) line.state = 'lost';
  ok(f.policy.lines.overrun, 'all lines lost');
  f.step();
  ok(f.policy.phase === 'live' && f.policy.waves.phase === 'assault', 'a lost post cannot undo the win');
  f.policy.finale.reset();
  ok(!f.policy.finale.active, 'reset clears the run');
}
{
  const f = fixture(12), L = f.policy.lines;
  L.setFront(3);
  const boss = f.add('cathedral', 70.5), last = L.frontLine();
  last.capture = 0.999;
  boss.behavior.onLethal(boss, {}, boss.api);
  const counted = L._presence(last.def.post).units;
  f.add('acolyte', 70.5);
  for (let i = 0; i < 20; i++) f.step();
  ok(boss.alive && counted === 0 && last.state !== 'lost' && f.policy.phase === 'live', 'a collapsing CATHEDRAL does not capture, and the last post cannot fall under it');
}
{
  const f = fixture(11), boss = f.add('cathedral', 300.5), other = f.add('acolyte', 340.5);
  f.units.kill(boss);
  f.step();
  ok(!f.policy.finale.active && other.motion?.kind !== 'powerdown', 'no finale before the last wave');
  const g = fixture(12), quiet = g.add('cathedral', 300.5);
  g.add('acolyte', 340.5);
  g.units.kill(quiet, { silent: true });
  g.step();
  ok(!g.policy.finale.active, 'a silent removal is no win moment');
}

// --- client ------------------------------------------------------------------------------------------
{
  const dark = powerAt(2000, 2100, 0.3);
  ok(dark.power < 0.05 && dark.sag > 0.8, 'cores are out just before the collapse');
  ok(powerAt(100, 4000, 0.3).hz > powerAt(3900, 4000, 0.3).hz, 'the stutter slows down');
  ok(ringRadius(FINALE.leadMs + FINALE.spreadMs, FINALE.leadMs, FINALE.spreadMs, 80) === 80, 'the ring reaches the farthest unit on time');

  const root = new THREE.Group();
  const view = new UnitView({ parent: root });
  const calls = [];
  const ctx = { root, units: view, fx: { sparks: () => calls.push('sparks'), emit: kind => calls.push(kind), shakeAt() {}, explosion: () => calls.push('explosion') } };
  const fxModule = create(ctx);
  const code = unitCode('acolyte');
  const unitRow = encodeUnit({ id: 'choir:7', code, x: 10, y: 2, z: 10, yaw: 0, state: UNIT_STATE.STAGGER, hp: 1, maxHp: 1, parts: 0, aimYaw: 0, aimPitch: 0 });
  view.ingest({ t: 1000, rows: [unitRow] });
  view.update(0.016, { serverTime: 1000 });
  const type = view.get(7).type, evaluate = type.evaluate;
  fxModule.onEvent(['finale', 1000, 0, 2, 0, 600, 3200, 40, [7, 2000]]);
  ok(root.children.some(o => o.name === 'invasion-finale-ring'), 'the ring is in the scene');
  fxModule.update(0.016, { serverTime: 2900 });
  view.ingest({ t: 2900, rows: [unitRow] });
  view.update(0.016, { serverTime: 2900 });
  // Flash, glow, dissolve and scorch of every part drawn this frame (units/field.js).
  const looks = () => Array.from({ length: view.field.moving }, (_, i) => view.field.data.slice(i * 16, i * 16 + 16)).filter(p => p.some(Boolean)).map(p => p.slice(12));
  const [first] = looks();
  ok(first[1] < 0.2, `a unit about to drop is dark (glow ${first[1].toFixed(2)})`);
  ok(first[3] > 0.3, 'and its orange is scorched out');
  fxModule.onEvent(['powerdown', 7, code, 10, 2, 10, 0]);
  view.update(0.016, { serverTime: 2950 });
  ok(looks().length && looks().every(look => look[1] < 0.15), 'it dies with dark cores');
  let made = null;
  for (let i = 0, now = 2950; i < 120 && !made; i++) {
    view.update(0.1, { serverTime: now += 100 });
    made = view.wrecks[0] ?? null;
  }
  ok(made, 'and ends as a wreck');
  ok(made.parts.every(p => Math.abs(p.vx) < 1), 'the wreck drops instead of bursting');
  const lit = looks();
  ok(lit.length && lit.every(look => look[0] === 0 && look[1] < 0.05), 'no flash and no glow on the wreck');
  ok(!calls.includes('explosion') && calls.includes('dust'), 'dust, no blast');
  fxModule.update(0.016, { serverTime: 1000 + 600 + 3200 + 10000 });
  ok(type.evaluate === evaluate && !Object.hasOwn(view, '_wreck') && !fxModule.active, 'the view gets its own methods back');
  ok(!root.children.some(o => o.name === 'invasion-finale-ring'), 'the ring is gone');
  fxModule.dispose();
  view.dispose();
}

console.log(`invasion finale: ${checks} checks passed`);
