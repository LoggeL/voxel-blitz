// Invasion destruction on a synthetic map: craters and scorch from heavy blasts,
// trampling by big units, building and tower collapse, wreck craters, caps.
//   node tools/invasion/destruction-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { DESTRUCTION_RULES, craterFor } from '../../server/modes/conquest/invasion/destruction.js';
import { createStateApi } from '../../shared/world/state.js';
import {
  AIR, BRICK, COBBLE_WALL, GRASS, LEAVES, METAL, PLANK, SCORCHED_EARTH, WOOD,
} from '../../shared/world/blocks.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };

const SX = 240, SY = 48, SZ = 120, GROUND = 9; // feet level; top terrain voxel is GROUND - 1
const dims = { sx: SX, sy: SY, sz: SZ };
const idx = (x, y, z) => (y * SZ + z) * SX + x;
const pristine = new Uint8Array(SX * SY * SZ);
const box = (x0, y0, z0, x1, y1, z1, id) => {
  for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) pristine[idx(x, y, z)] = id;
};
box(0, 0, 0, SX - 1, GROUND - 1, SZ - 1, GRASS);
// A brick house, 14 x 10, walls 6 high with a roof.
const house = { x0: 120, z0: 20, x1: 133, z1: 29, h: 6 };
box(house.x0, GROUND, house.z0, house.x1, GROUND + house.h, house.z1, BRICK);
box(house.x0 + 1, GROUND, house.z0 + 1, house.x1 - 1, GROUND + house.h - 1, house.z1 - 1, AIR);
// A steel mast on four legs, 18 high.
const mast = { x0: 170, z0: 30, x1: 173, z1: 33, h: 18 };
for (const [x, z] of [[170, 30], [173, 30], [170, 33], [173, 33]]) box(x, GROUND, z, x, GROUND + mast.h, z, METAL);
box(170, GROUND + mast.h, 30, 173, GROUND + mast.h, 33, METAL);
for (let y = GROUND + 4; y < GROUND + mast.h; y += 4) {
  box(170, y, 30, 173, y, 30, METAL); box(170, y, 33, 173, y, 33, METAL);
  box(170, y, 30, 170, y, 33, METAL); box(173, y, 30, 173, y, 33, METAL);
}
// Hedge, fence and a tree on the walking strip.
box(60, GROUND, 96, 61, GROUND + 1, 104, LEAVES);
box(66, GROUND, 96, 66, GROUND, 104, PLANK);
box(73, GROUND, 99, 75, GROUND + 6, 101, LEAVES);
box(74, GROUND, 100, 74, GROUND + 4, 100, WOOD);

const spot = (x, z) => ({ x: x + 0.5, y: GROUND, z: z + 0.5 });
const lines = [{
  n: 1, name: 'LINE 1', flag: 'E', post: { ...spot(20, 60), radius: 12 },
  buildZone: { x0: 20, z0: 20, x1: 40, z1: 100 },
  spawns: [{ side: 'center', x: 220, z: 52, w: 16, d: 14 }],
  deploy: [{ ...spot(8, 60), yaw: 0 }], airEntry: [{ x: 230, y: 30, z: 60 }], vehiclePads: [],
}];
const mapMeta = {
  id: 'longwatch', dimensions: dims,
  spawns: { conquest: { alpha: [{ ...spot(8, 60), yaw: 0 }], bravo: [{ ...spot(230, 60), yaw: 0 }] } },
  invasion: { lines, forge: null },
  conquest: { version: 2, bases: {}, combatArea: { minX: 2, maxX: SX - 2, minZ: 2, maxZ: SZ - 2 }, vehicleSpawns: [],
    flags: [{ id: 'E', name: 'Flag E', ...spot(20, 60), radius: 12, home: 'alpha', spawns: [{ ...spot(8, 60), yaw: 0 }] }] },
};

const world = createStateApi(pristine.slice(), new Int16Array(SX * SZ).fill(GROUND - 1), [spot(8, 60)], 'longwatch', mapMeta, dims, pristine);
const events = [];
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world,
  broadcast: snap => { events.push(...snap.events); } });
const policy = game.mode.policy, units = policy.units, d = policy.destruction;
const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
const top = (x, z) => { for (let y = SY - 1; y >= 0; y--) if (world.getBlock(x, y, z) !== AIR) return y; return -1; };
const blast = (x, z, radius, key = 'choir_shell') => game.mode.onBlast([x + 0.5, GROUND + 0.4, z + 0.5], { key, radius });
const clear = () => { for (const u of units.list()) units.kill(u, { silent: true }); };
// Edits the structure system does not see, so a collapse can only come from the module under test.
const unseen = fn => {
  const listener = world.onBlockChange;
  world.onBlockChange = null;
  fn((x, y, z) => { world.setBlock(x, y, z, AIR); game.pushBlockDelta(x, y, z, AIR); });
  world.onBlockChange = listener;
};
game.addClient('h1', 'h1');
run(200);
ok(policy.phase === 'live', 'the match is live');
ok(game.structure.active, 'structural collapse is active');

// --- craters ----------------------------------------------------------------
ok(craterFor(2) === null, 'a light blast has no crater');
ok(craterFor(12).depth === 3 && craterFor(5).depth === 1, 'depth grows with the blast');
blast(60, 40, 2);
blast(70, 40, 9, 'pulse');
run(300);
ok(d.stats.craters === 0, 'light and soft blasts leave the ground alone');
blast(90, 60, 10);
run(400);
ok(d.stats.craters === 1 && top(90, 60) === GROUND - 1 - 3, `a heavy blast digs a 3 m bowl (top ${top(90, 60)})`);
ok(world.getBlock(90, top(90, 60), 60) === SCORCHED_EARTH, 'the bowl is scorched');
ok(fx('crater').length === 1, 'the crater is announced');
let steepest = 0;
for (let x = 80; x < 100; x++) for (let z = 50; z < 70; z++) steepest = Math.max(steepest, Math.abs(top(x, z) - top(x + 1, z)), Math.abs(top(x, z) - top(x, z + 1)));
ok(steepest <= 1, `the bowl is walkable (steepest step ${steepest})`);
for (let i = 0; i < 4; i++) { run(2700); blast(90, 60, 10); }
run(400);
ok(top(90, 60) === GROUND - 1 - 3, 'repeated hits do not dig past the depth cap');
blast(20, 60, 10);
run(400);
ok(top(20, 60) === GROUND - 1, 'the command post stays level');

// --- caps -------------------------------------------------------------------
run(3000);
{
  const before = d.stats.craters;
  for (let i = 0; i < 200; i++) blast(40 + (i % 20) * 4, 72 + Math.floor(i / 20) * 2, 6);
  let peak = 0;
  for (let i = 0; i < 90; i++) { const e = d.stats.edits; game.step(TICK_MS); peak = Math.max(peak, d.stats.edits - e); }
  ok(d.stats.craters - before <= DESTRUCTION_RULES.crater.burst + 7, `a barrage is rate limited (${d.stats.craters - before} craters)`);
  ok(peak < DESTRUCTION_RULES.editsPerTick + 700, `voxel writes per tick stay bounded (peak ${peak})`);
}

// --- trampling --------------------------------------------------------------
clear();
{
  const small = units.spawn('acolyte', 58.5, GROUND, 97.5, { force: true });
  small.behavior = {};
  for (let i = 0; i < 20; i++) { small.x += 0.2; game.step(TICK_MS); }
  ok(world.getBlock(60, GROUND, 97) === LEAVES, 'infantry leaves a hedge standing');
  clear();
  const big = units.spawn('abbot', 55.5, GROUND, 100.5, { force: true });
  big.behavior = {};
  for (let i = 0; i < 260; i++) { big.x += 0.08; big.y = GROUND; game.step(TICK_MS); }
  ok(world.getBlock(60, GROUND, 100) === AIR && world.getBlock(61, GROUND + 1, 100) === AIR, 'a tank walks a hole into the hedge');
  ok(world.getBlock(66, GROUND, 100) === AIR, 'the fence is flattened');
  ok(world.getBlock(66, GROUND, 96) === PLANK, 'only where it walked');
  ok(d.stats.trees >= 1 && world.getBlock(74, GROUND, 100) !== WOOD, 'the tree is felled');
  ok(fx('crush').length > 0, 'crushing is announced');
  clear();
}

// --- wrecks -----------------------------------------------------------------
{
  const before = d.stats.craters;
  const small = units.spawn('acolyte', 100.5, GROUND, 100.5, { force: true });
  units.kill(small);
  run(500);
  ok(d.stats.craters === before, 'a soldier-sized unit leaves no crater');
  const big = units.spawn('abbot', 108.5, GROUND, 100.5, { force: true });
  units.kill(big);
  run(500);
  ok(d.stats.craters === before + 1 && top(108, 100) === GROUND - 3, `a dying tank blows a crater (top ${top(108, 100)})`);
  const boss = units.spawn('cathedral', 140.5, GROUND, 92.5, { force: true });
  units.kill(boss);
  run(6500);
  ok(d.stats.craters >= before + 1 + DESTRUCTION_RULES.boss.chain, 'a boss death rips a chain of craters');
  let floor = SY - 1; // under the rubble the boss leaves
  while (floor > 0 && (world.getBlock(140, floor, 92) === AIR || d.rubble.has(140, floor, 92))) floor--;
  ok(floor === GROUND - 1 - 3, 'and a deep one in the middle');
}

// --- buildings --------------------------------------------------------------
const standing = () => {
  let n = 0;
  for (let x = house.x0; x <= house.x1; x++) for (let z = house.z0; z <= house.z1; z++) if (world.getBlock(x, GROUND + house.h, z) === BRICK) n++;
  return n;
};
const roof = standing();
ok(roof > 100, 'the house has its roof');
// A hole in one wall: the house stays.
unseen(cut => {
  for (let x = house.x0 + 2; x <= house.x0 + 5; x++) for (let y = GROUND; y < GROUND + 2; y++) cut(x, y, house.z0);
});
run(4500);
blast(house.x0 + 3, house.z0 - 1, 4, 'rocket');
run(2500);
ok(d.stats.collapses === 0, 'a house with most of its footing stays up');
// Two thirds of the ground floor gone: it comes down.
unseen(cut => {
  for (let x = house.x0; x <= house.x1; x++) for (let z = house.z0; z <= house.z1; z++) {
    const wall = x === house.x0 || x === house.x1 || z === house.z0 || z === house.z1;
    if (wall && x < house.x1 - 2) cut(x, GROUND, z);
  }
});
run(3000);
blast(house.x0 + 3, house.z0 - 1, 6, 'rocket');
run(7000);
ok(d.stats.collapses === 1, 'a house that lost its footing is brought down');
ok(standing() < roof * 0.25, `the roof came down (${standing()} of ${roof} cells left)`);
ok(fx('collapse').length === 1, 'the collapse is announced');

// A mast with two of its four legs shot away topples.
unseen(cut => {
  for (const [x, z] of [[170, 30], [170, 33], [173, 33]]) for (let y = GROUND; y < GROUND + 2; y++) cut(x, y, z);
});
run(3000);
blast(169, 31, 6, 'rocket');
run(7000);
ok(d.stats.collapses === 2, 'a mast without its legs is brought down');
ok(world.getBlock(173, GROUND + mast.h, 30) === AIR, 'its head is no longer up there');

// --- reset ------------------------------------------------------------------
d.reset();
ok(d.stats.craters === 0 && d.stats.collapses === 0, 'reset clears the match');
console.log(`destruction-test: ${checks} checks passed`);
process.exit(0);
