// Invasion powered defences on a flat synthetic map: tesla coil, flame turret, mortar pit.
//   node tools/invasion/powered-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { TESLA_SPEC } from '../../server/modes/conquest/invasion/structures/kinds/tesla.js';
import { FLAME_SPEC } from '../../server/modes/conquest/invasion/structures/kinds/flame.js';
import { MORTAR_SPEC } from '../../server/modes/conquest/invasion/structures/kinds/mortar.js';
import { UNIT_DEFS } from '../../shared/invasion/units/index.js';
import { BUILD_KINDS } from '../../shared/invasion/build.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

const SX = 420, SY = 40, SZ = 120, GROUND = 2;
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

const events = [];
const world = makeWorld();
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world,
  broadcast: snap => { events.push(...snap.events); } });
const policy = game.mode.policy, units = policy.units, structures = policy.structures;
const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
const runUntil = (test, ms) => { let t = 0; while (t < ms && !test()) { game.step(TICK_MS); t += TICK_MS; } return t; };
const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
const soldier = (id, x, z) => {
  game.addClient(id, id);
  const p = game.entities.get(id);
  Object.assign(p, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0, lastDamage: null });
  return p;
};
const dummy = (type, x, z, opts = {}) => {
  const def = UNIT_DEFS.find(d => d.id === type);
  const u = units.spawn(type, x, def.nav === 'air' ? GROUND + 6 : GROUND, z, { force: true, yaw: Math.PI / 2, ...opts });
  u.behavior = { update() {} };
  return u;
};
const place = (kind, x, z, by = null) => {
  const placed = structures.place(kind, { x, y: GROUND, z }, 0, by, { free: true, instant: true });
  ok(placed.ok, `${kind} placed: ${placed.reason}`);
  return placed.structure;
};
const clear = () => {
  for (const u of units.list()) units.kill(u, { silent: true });
  for (const s of structures.list()) structures.remove(s.id);
  // Collapses leave rubble where the next case builds.
  for (let x = 290; x < 360; x++) for (let z = 30; z < 80; z++) for (let y = GROUND; y < GROUND + 4; y++) world.setBlock(x, y, z, 0);
  run(TICK_MS * 3);
  events.length = 0;
};

run(100);
policy.waves.phaseEndsAt = 1e12;


// --- tesla coil: one discharge runs through a group, ends at heavy plating, credits the builder
{
  const owner = soldier('b1', 40.5, 110.5);
  owner.state = 'dead'; owner.respawnAt = Infinity;
  const s = place('tesla', 310, 60, owner);
  ok(world.getBlock(310, GROUND + 1, 60) !== 0, 'the plinth is solid');
  const group = [0, 1, 2, 3, 4].map(i => dummy('acolyte', 326.5 + i * 3, 60.5));
  const far = dummy('acolyte', 326.5, 98.5);
  ok(runUntil(() => fx('tesla_arc').length > 0, 3000) < 3000, 'the coil discharges');
  run(TICK_MS * 2);
  const [, id, points, numbers] = fx('tesla_arc')[0];
  eq(id, s.id, 'the arc names its coil');
  eq(numbers.length, 5, 'one discharge reaches all five of the group');
  eq(points.length, 6 * 3, 'the coil top and one point per struck unit');
  ok(group.filter(u => u.hp < u.maxHp || !u.alive).length === 5, 'every unit of the chain is hurt');
  ok(far.alive && far.hp === far.maxHp, 'a unit outside every jump is not');
  ok(events.some(e => e.kind === 'kill' && e.killer === 'b1' && e.w === 'tesla'), 'the kills are the builder\'s');
  clear();
  place('tesla', 310, 60);
  const heavy = dummy('sexton', 322.5, 60.5);
  runUntil(() => fx('tesla_arc').length > 0, 3000);
  run(TICK_MS * 2);
  eq(fx('tesla_arc')[0][3], [heavy.n], 'heavy plating ends the chain');
  ok(heavy.maxHp - heavy.hp <= TESLA_SPEC.damage * 0.3 + 1, 'and armor takes most of it');
  clear();
}

// --- flame turret: cone, burn over time, nothing behind it or out of range
{
  const s = place('flame', 310, 60);
  const swarm = [0, 1, 2].map(i => dummy('scythe', 320.5, 59.5 + i, { hp: 100000 }));
  const far = dummy('scythe', 311.5 + FLAME_SPEC.range + 8, 60.5);
  ok(runUntil(() => swarm.every(u => u.hp < 100000), 4000) < 4000, 'the cone burns the whole swarm');
  run(TICK_MS * 3);
  ok(fx('flame_jet').some(row => row[1] === s.id && row[4] === 1), 'the jet goes to the client');
  const lit = new Set(fx('flame_burn').flatMap(row => row.slice(2)));
  ok(swarm.every(u => lit.has(u.n)), 'the burning units are named');
  eq(far.hp, far.maxHp, 'out of range is safe');
  ok(!lit.has(far.n), 'and not lit');
  for (let z = 20; z < 100; z++) for (let y = GROUND; y < GROUND + 14; y++) world.setBlock(316, y, z, 1);
  const before = swarm[0].hp;
  run(1400);
  ok(swarm[0].hp < before, 'ignited units keep burning once the jet is cut off');
  run(4000);
  const cold = swarm[0].hp;
  run(1500);
  eq(swarm[0].hp, cold, 'and the fire goes out');
  for (let z = 20; z < 100; z++) for (let y = GROUND; y < GROUND + 14; y++) world.setBlock(316, y, z, 0);
  clear();
}

// --- mortar pit: salvo at a distant group, lands after the flight, ignores singles and close units
{
  const s = place('mortar', 300, 60);
  eq(s.cells.length, 17, 'floor and a ring of bags');
  dummy('acolyte', 345.5, 40.5);
  dummy('acolyte', 309.5, 60.5); dummy('acolyte', 309.5, 61.5); dummy('acolyte', 309.5, 62.5);
  run(2500);
  eq(fx('mortar_fire').length, 0, 'no salvo for a lone unit or a group under the minimum range');
  clear();
  place('mortar', 300, 60);
  const group = [0, 1, 2, 3].map(i => dummy('acolyte', 352.5 + (i & 1) * 1.5, 59.5 + (i >> 1) * 1.5));
  ok(runUntil(() => fx('mortar_fire').length > 0, 3000) < 3000, 'a distant group draws a salvo');
  ok(group.every(u => u.hp === u.maxHp), 'nothing is hurt while the shell flies');
  const [, , , , , tx, , tz, ms, radius] = fx('mortar_fire')[0];
  ok(Math.hypot(tx - 353, tz - 60) < 3 && radius === MORTAR_SPEC.radius, 'the first shell is aimed at the group');
  run(ms + 400);
  ok(group.some(u => !u.alive), 'the impact kills');
  ok(fx('boom').some(row => row[5] === 'mortarpit'), 'and is drawn as a boom');
  clear();
  place('mortar', 300, 60);
  dummy('sexton', 360.5, 60.5);
  ok(runUntil(() => fx('mortar_fire').length > 0, 3000) < 3000, 'a single heavy unit is worth a salvo');
  run(MORTAR_SPEC.gapMs * 3 + 200);
  eq(fx('mortar_fire').length, MORTAR_SPEC.shells, 'three shells a salvo');
  clear();
  place('mortar', 300, 60);
  soldier('near', 362.5, 61.5);
  dummy('sexton', 360.5, 60.5);
  run(2500);
  eq(fx('mortar_fire').length, 0, 'no shells next to a defender');
  game.entities.get('near').state = 'dead';
  clear();
}

// --- all three fall to unit explosions, wire order stays appended
{
  eq(BUILD_KINDS.slice(10, 14), ['tesla', 'flame', 'mortar', 'railgun'], 'new kinds are appended');
  for (const kind of ['tesla', 'flame', 'mortar', 'railgun']) {
    const t = place(kind, 310, 60);
    units.api.explode(t.bounds.x0 + 1, GROUND + 1, t.bounds.z0 + 0.5, { radius: 4, damage: 1, structureDamage: 9000, owner: dummy('acolyte', 395.5, 110.5) });
    run(TICK_MS * 2);
    ok(!structures.get(t.id), `a unit explosion destroys the ${kind}`);
    clear();
  }
}

// --- flame turret sold or destroyed: clients are told its burns are over
for (const end of [s => structures.remove(s.id), s => structures.damage(s.id, 1e9)]) {
  const s = place('flame', 310, 60);
  const u = dummy('scythe', 320.5, 60.5, { hp: 100000 });
  ok(runUntil(() => fx('flame_burn').some(row => row[1] > 0 && row.includes(u.n, 2)), 4000) < 4000, 'the unit is shown burning');
  run(TICK_MS * 3);
  events.length = 0;
  end(s);
  run(TICK_MS * 3);
  eq(fx('flame_burn'), [['flame_burn', 0, u.n]], 'its fire is put out with the turret');
  clear();
}

eq(units.errors, 0, `no behavior threw: ${units.lastError?.stack ?? ''}`);
console.log(`invasion powered defences: ${checks} checks passed`);
