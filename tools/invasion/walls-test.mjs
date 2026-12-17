// Invasion walls on a synthetic map: fitted placement, snapping, damage stages in voxels,
// collapse and breach, construction, gate, razor wire and tank traps.
//   node tools/invasion/walls-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { BUILD_CATALOG, buildShape, checkPlacement, snapBuildCell } from '../../shared/invasion/build.js';
import { raycastVoxels } from '../../shared/raycast.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

const SX = 420, SY = 40, SZ = 120, GROUND = 8;
const spot = (x, z) => ({ x: x + 0.5, y: GROUND, z: z + 0.5 });
const ring = (x, z) => Array.from({ length: 8 }, (_, i) => ({ ...spot(x + Math.round(Math.cos(i * Math.PI / 4) * 5), z + Math.round(Math.sin(i * Math.PI / 4) * 5)), yaw: 0 }));
const line = { n: 1, name: 'LINE 1', flag: 'E', post: { ...spot(290, 60), radius: 12 },
  buildZone: { x0: 290, z0: 10, x1: 380, z1: 110 }, spawns: [{ side: 'center', x: 390, z: 52, w: 16, d: 14 }],
  deploy: ring(265, 60), airEntry: [{ x: 400, y: 26, z: 60 }], vehiclePads: [] };
const mapMeta = {
  id: 'longwatch', dimensions: { sx: SX, sy: SY, sz: SZ },
  spawns: { conquest: { alpha: ring(30, 60), bravo: ring(400, 60) } },
  invasion: { lines: [line], forge: null },
  conquest: { version: 2, bases: {}, combatArea: { minX: 2, maxX: SX - 2, minZ: 2, maxZ: SZ - 2 }, vehicleSpawns: [],
    flags: [{ id: 'E', name: 'Flag E', ...spot(290, 60), radius: 12, home: 'alpha', spawns: ring(265, 60) }] },
};
function makeWorld() {
  const cells = new Uint8Array(SX * SY * SZ);
  const index = (x, y, z) => (y * SZ + z) * SX + x;
  for (let x = 0; x < SX; x++) for (let z = 0; z < SZ; z++) for (let y = 0; y < GROUND; y++) cells[index(x, y, z)] = 3;
  return {
    dimensions: { sx: SX, sy: SY, sz: SZ },
    getBlock(x, y, z) {
      if (x < 0 || z < 0 || x >= SX || z >= SZ || y < 0) return 3;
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
const policy = game.mode.policy, units = policy.units, S = policy.structures;
const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
const runUntil = (test, ms) => { let t = 0; while (t < ms && !test()) { game.step(TICK_MS); t += TICK_MS; } return t; };
const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
const clear = () => { for (const u of units.list()) units.kill(u, { silent: true }); for (const s of S.list()) S.remove(s.id); };
const put = (kind, x, z, y = GROUND, opts = {}) => {
  const placed = S.place(kind, { x, y, z }, 0, null, { free: true, instant: true, ...opts });
  ok(placed.ok, `${kind} placed: ${placed.reason}`);
  return placed.structure;
};
const solid = (x, y, z) => world.getBlock(x, y, z) !== 0;

// --- snapping and uneven ground ----------------------------------------------------------
{
  const rows = [['s1', 'wall', 1, 330, GROUND, 40, 0]];
  eq(snapBuildCell('wall', { x: 331, y: GROUND, z: 45 }, 0, rows), { x: 330, y: GROUND, z: 44 }, 'snaps onto the right end');
  eq(snapBuildCell('wall', { x: 330, y: GROUND, z: 35 }, 0, rows), { x: 330, y: GROUND, z: 36 }, 'snaps onto the left end');
  eq(snapBuildCell('wall', { x: 330, y: GROUND, z: 80 }, 0, rows), { x: 330, y: GROUND, z: 80 }, 'far away: no snap');
  const bottom = (z0) => buildShape('wall', { x: 330, y: GROUND, z: z0 }, 0).filter(c => c.b === 0 && c.level === 0).map(c => c.z);
  eq([...bottom(40), ...bottom(44)].sort(), [38, 39, 40, 41, 42, 43, 44, 45], 'two snapped walls form one run');

  // A dip under one end gets foundation, a rise under the other buries the bottom row.
  for (let y = GROUND - 2; y < GROUND; y++) world.setBlock(350, y, 28, 0);
  world.setBlock(350, GROUND, 31, 3);
  const s = put('wall', 350, 30);
  ok(solid(350, GROUND - 1, 28) && solid(350, GROUND - 2, 28), 'foundation fills the dip');
  ok(!S.atCell(350, GROUND, 31) && S.atCell(350, GROUND + 1, 31) === s, 'rising ground buries a cell, the wall stands on it');
  const cliff = checkPlacement('wall', { x: 350, y: GROUND + 6, z: 90 }, 0, { solid: (x, y, z) => solid(x, y, z), block: (x, y, z) => world.getBlock(x, y, z), zones: [line.buildZone] });
  eq(cliff.reason, 'support', 'no ground within reach: refused');
  world.setBlock(371, GROUND, 30, 3);
  world.setBlock(371, GROUND - 1, 28, 0);
  put('wire', 370, 30);
  const bags = put('sandbags', 362, 70), front = put('steelwall', 363, 70);
  ok(front.parts.every(p => p.b === 0) && bags.cells.every(c => S.atCell(...c) === bags), 'a steel wall stands directly in front of sandbags, without its buttress');
  clear();
}

// --- stages are visible in the voxels ----------------------------------------------------
{
  const s = put('wall', 340, 60);
  const count = () => s.cells.filter(([x, y, z]) => solid(x, y, z)).length;
  const full = count(), ids = () => s.cells.map(([x, y, z]) => world.getBlock(x, y, z)).join();
  const pristine = ids();
  const open = () => {
    let n = 0;
    for (let z = 58; z < 62; z++) for (let y = GROUND; y < GROUND + 3; y++) if (!raycastVoxels(game.solidAt, 345.5, y + 0.5, z + 0.5, -1, 0, 0, 9)) n++;
    return n;
  };
  eq(open(), 1, 'intact: only the firing slit is open');
  S.damage(s.id, s.maxHp * 0.4, null);
  eq(s.stage, 1);
  ok(count() < full && ids() !== pristine, `cracked: chipped and discoloured (${count()} of ${full})`);
  S.damage(s.id, s.maxHp * 0.35, null);
  eq(s.stage, 2);
  ok(open() >= 3, `ruined: shoot-through holes (${open()} lines of sight)`);
  ok([58, 59, 60, 61].every(z => solid(340, GROUND + 1, z) || solid(340, GROUND + 2, z)), 'ruined: no column a unit can walk through');
  S.repair(s.id, s.maxHp, null);
  eq([s.stage, ids()], [0, pristine], 'repair restores every voxel');
  // Voxels taken by somebody else cost health and come back with a repair.
  const [x, y, z] = s.cells.find((c, i) => s.parts[i].level === 1);
  world.setBlock(x, y, z, 0);
  run(1200);
  ok(s.hp < s.maxHp, 'a blasted voxel costs health');
  ok(S.repairCost(s) > 0, 'and can be paid back');
  S.repair(s.id, s.maxHp, null);
  eq(ids(), pristine, 'repair puts the blasted voxel back');
  clear();
}

// --- collapse opens a path the flow field uses --------------------------------------------
{
  for (let x = 318; x <= 350; x++) for (let y = GROUND; y < GROUND + 7; y++) {
    for (let z = 0; z < 52; z++) world.setBlock(x, y, z, 3);
    for (let z = 68; z < SZ; z++) world.setBlock(x, y, z, 3);
  }
  const walls = [0, 1, 2, 3].map(i => put('wall', 334, 54 + i * 4));
  units.nav.configure(policy.lines.region(world.dimensions), policy.lines.objective());
  const u = units.spawn('acolyte', 345.5, GROUND, 60.5);
  run(6000);
  ok(u.x > 334.5, `the wall line holds (x ${u.x.toFixed(1)})`);
  events.length = 0;
  for (const s of walls) S.damage(s.id, s.hp, u);
  run(TICK_MS * 3);
  eq(fx('breach').length, 4, 'each segment announces its breach');
  ok(!S.blockingAt(334.5, 60.5), 'the columns are free for the field');
  let heap = 0, high = 0;
  for (let x = 333; x <= 335; x++) for (let z = 52; z < 68; z++) {
    if (solid(x, GROUND, z)) heap++;
    if (solid(x, GROUND + 1, z)) high++;
  }
  ok(heap >= 8, `a rubble heap is left (${heap} cells)`);
  eq(high, 0, 'and it is one block high: walkable');
  const t = runUntil(() => u.x < 326, 30000);
  ok(t < 30000, `the unit walks through the breach (x ${u.x.toFixed(1)})`);
  clear();
  for (let x = 318; x <= 350; x++) for (let y = GROUND; y < GROUND + 7; y++) for (let z = 0; z < SZ; z++) world.setBlock(x, y, z, 0);
}

// --- building during a wave takes time, bottom up -----------------------------------------
{
  policy.waves.phase = 'assault';
  policy.waves.step = () => null;
  const placed = S.place('steelwall', { x: 360, y: GROUND, z: 40 }, 0, null, { free: true });
  ok(placed.ok, 'placed in a wave');
  const s = placed.structure, top = s.cells.filter((c, i) => s.parts[i].level === 3);
  ok(s.building && s.hp < s.maxHp * 0.3, 'it starts weak');
  ok(!solid(360, GROUND, 40), 'no voxels yet');
  ok(S.snapshot()[0][10] > game.now, 'the row carries the finish time');
  run(BUILD_CATALOG.steelwall.buildMs * 0.5);
  ok(solid(360, GROUND, 40) && top.every(([x, y, z]) => !solid(x, y, z)), 'halfway: lower rows stand, the top does not');
  run(BUILD_CATALOG.steelwall.buildMs * 0.6);
  ok(!s.building && top.every(([x, y, z]) => solid(x, y, z)), 'finished: complete');
  eq(s.stage, 0);
  policy.waves.phase = 'build';
  clear();
}

// --- gate ----------------------------------------------------------------------------------
{
  const s = put('gate', 345, 60);
  const door = s.cells.filter((c, i) => s.parts[i].door);
  eq(door.length, 15);
  ok(door.every(([x, y, z]) => solid(x, y, z)), 'closed by default');
  game.addClient('h1', 'h1');
  const p = game.entities.get('h1');
  Object.assign(p, { x: 342.5, y: GROUND, z: 60.5, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0 });
  p.takeDamage = () => false;
  run(700);
  ok(door.every(([x, y, z]) => !solid(x, y, z)), 'opens for a soldier');
  eq(S.snapshot()[0][11], 1, 'the row says open');
  ok(S.blockingAt(345.5, 60.5) === s, 'it still blocks units');
  run(1500);
  eq(s.hp, s.maxHp, 'an open door is not damage');
  const u = units.spawn('acolyte', 351.5, GROUND, 60.5);
  u.behavior = { update() {} };
  run(700);
  ok(door.every(([x, y, z]) => solid(x, y, z)), 'closes when a unit comes');
  units.kill(u, { silent: true });
  run(700);
  ok(!solid(...door[0]), 'opens again');
  p.x = 300.5;
  run(2000);
  ok(door.every(([x, y, z]) => solid(x, y, z)), 'and closes behind the soldier');
  p.state = 'dead'; p.respawnAt = Infinity;
  clear();
}

// --- razor wire ----------------------------------------------------------------------------
{
  const walk = () => {
    const u = units.spawn('acolyte', 340.5, GROUND, 90.5);
    u.behavior = { update(unit, api, dt) { api.moveToward(unit, dt, 300.5, 90.5, { speed: 4 }); } };
    const x0 = u.x;
    run(1500);
    const d = x0 - u.x;
    units.kill(u, { silent: true });
    return d;
  };
  const free = walk();
  const wires = [put('wire', 339, 90), put('wire', 337, 90), put('wire', 335, 90), put('wire', 333, 90)];
  const slow = walk();
  ok(free > 3 && slow < free * 0.75, `wire slows a unit (${slow.toFixed(1)} m instead of ${free.toFixed(1)} m)`);
  ok(wires.some(s => !S.get(s.id) || s.hp < s.maxHp), 'and wears');
  clear();
}

// --- tank traps ----------------------------------------------------------------------------
{
  const s = put('traps', 340, 90);
  ok(!S.blockingAt(340.5, 90.5), 'traps do not close the field for infantry');
  const push = (type, speed, ms) => {
    const u = units.spawn(type, 347.5, GROUND, 89.5, { force: true });
    u.behavior = { update(unit, api, dt) { unit.x -= speed * dt; unit.vx = -speed; } };
    run(ms);
    const x = u.x;
    units.kill(u, { silent: true });
    return x;
  };
  ok(push('abbot', 3, 2600) > s.bounds.x1, 'a siege hull is held in front of them');
  ok(!S.get(s.id) || s.hp < s.maxHp, 'and breaks them down');
  clear();
}

eq(units.errors, 0, `no behavior threw: ${units.lastError?.stack ?? ''}`);
console.log(`invasion walls: ${checks} checks passed`);
