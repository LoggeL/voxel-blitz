// Titan rubble on a synthetic map: big units leave a climbable heap that grows over time,
// keeps off the command post, player walls and soldiers, leaves lanes and the flow field open
// and stays inside its voxel caps.
//   node tools/invasion/titan-rubble-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { RUBBLE_RULES } from '../../server/modes/conquest/invasion/destruction.js';
import { FlowField } from '../../server/modes/conquest/invasion/units/nav.js';
import { createStateApi } from '../../shared/world/state.js';
import { AIR, GRASS, PALE, WHITE_PLASTER, CORRUGATED_STEEL, SOOT_BRICK, RUST, isSolidBlock } from '../../shared/world/blocks.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };

const SX = 320, SY = 64, SZ = 200, G = 9; // G: feet level on flat ground
const dims = { sx: SX, sy: SY, sz: SZ };
const pristine = new Uint8Array(SX * SY * SZ);
pristine.fill(GRASS, 0, G * SZ * SX);
const spot = (x, z) => ({ x: x + 0.5, y: G, z: z + 0.5 });
const lines = [{
  n: 1, name: 'LINE 1', flag: 'E', post: { ...spot(20, 90), radius: 12 },
  buildZone: { x0: 40, z0: 130, x1: 80, z1: 190 },
  spawns: [{ side: 'center', x: 296, z: 82, w: 16, d: 14 }],
  lanes: [{ id: 'north', points: [[300, 40], [20, 40]] }],
  deploy: [{ ...spot(8, 90), yaw: 0 }], airEntry: [{ x: 300, y: 40, z: 90 }], vehiclePads: [],
}];
const mapMeta = {
  id: 'longwatch', dimensions: dims,
  spawns: { conquest: { alpha: [{ ...spot(8, 90), yaw: 0 }], bravo: [{ ...spot(300, 90), yaw: 0 }] } },
  invasion: { lines, forge: null },
  conquest: { version: 2, bases: {}, combatArea: { minX: 2, maxX: SX - 2, minZ: 2, maxZ: SZ - 2 }, vehicleSpawns: [],
    flags: [{ id: 'E', name: 'Flag E', ...spot(20, 90), radius: 12, home: 'alpha', spawns: [{ ...spot(8, 90), yaw: 0 }] }] },
};
const world = createStateApi(pristine.slice(), new Int16Array(SX * SZ).fill(G - 1), [spot(8, 90)], 'longwatch', mapMeta, dims, pristine);
const events = [];
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world,
  broadcast: snap => { events.push(...snap.events); } });
const policy = game.mode.policy, units = policy.units, d = policy.destruction, rubble = d.rubble;
policy.waves.tick = () => {};
let soldier = null, peakWrites = 0;
const step = () => {
  if (soldier) Object.assign(soldier.p, { state: 'alive', hp: 100, x: soldier.x, y: G + 0.02, z: soldier.z, vx: 0, vy: 0, vz: 0 });
  const before = rubble.stats.voxels;
  game.step(TICK_MS);
  peakWrites = Math.max(peakWrites, rubble.stats.voxels - before);
};
const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) step(); };
const settle = () => { for (let i = 0; i < 1800 && rubble.busy; i++) step(); run(100); };
const kill = (type, x, z, y = G) => {
  const u = units.spawn(type, x + 0.5, y, z + 0.5, { force: true });
  u.behavior = {}; u.y = y; u.yaw = 0;
  units.kill(u);
  return u;
};
const solid = (x, y, z) => { const id = world.getBlock(x, y, z); return id !== AIR && isSolidBlock(id); };
/** Rubble cells in a box: { count, height (above G), ids }. */
const survey = (x, z, r) => {
  let count = 0, height = 0; const ids = new Set();
  for (let cz = z - r; cz <= z + r; cz++) for (let cx = x - r; cx <= x + r; cx++) for (let y = G - 4; y < SY; y++) {
    if (!rubble.has(cx, y, cz) || !solid(cx, y, cz)) continue;
    count++; height = Math.max(height, y - G + 1); ids.add(world.getBlock(cx, y, cz));
  }
  return { count, height, ids };
};
/** Highest feet level reachable from (sx, sz) by walking in one-block steps inside the box. */
const climb = (sx, sz, x0, z0, x1, z1) => {
  const seen = new Set([`${sx},${G},${sz}`]), queue = [[sx, G, sz]];
  let best = G, far = sx;
  for (const [x, y, z] of queue) {
    best = Math.max(best, y); far = Math.min(far, x);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, nz = z + dz;
      if (nx < x0 || nx > x1 || nz < z0 || nz > z1) continue;
      let ny = y + 1;
      if (solid(nx, ny, nz) || solid(nx, ny + 1, nz)) continue;
      while (ny > 1 && !solid(nx, ny - 1, nz)) ny--;
      const key = `${nx},${ny},${nz}`;
      if (!seen.has(key) && !solid(nx, ny, nz)) { seen.add(key); queue.push([nx, ny, nz]); }
    }
  }
  return { best: best - G, far };
};

game.addClient('h1', 'h1');
run(200);
ok(policy.phase === 'live', 'the match is live');

// --- a stilt: grows over time, climbable, its own materials ------------------
kill('acolyte', 70, 110);
run(1500);
ok(rubble.stats.heaps === 0, 'a soldier-sized unit leaves no rubble');
kill('stilt', 110, 100);
run(1500);
ok(rubble.stats.voxels === 0, 'nothing lies there while the death pose is still playing');
run(1100);
const half = rubble.stats.voxels;
ok(half > 0, 'the heap has started');
ok(events.some(e => e.kind === 'inv_fx' && e.list.some(row => row[0] === 'rubble')), 'the heap is announced');
settle();
const stilt = survey(110, 100, 14);
ok(half < stilt.count, `the heap grows over time (${half} of ${stilt.count})`);
ok(stilt.count > 80 && stilt.height >= 4, `a stilt leaves a heap with chunks sticking out (${stilt.count} voxels, ${stilt.height} high)`);
ok([WHITE_PLASTER, PALE].some(id => stilt.ids.has(id)) && [CORRUGATED_STEEL, SOOT_BRICK].some(id => stilt.ids.has(id)) && stilt.ids.has(RUST), 'ceramic, gunmetal and brass');
ok(climb(128, 100, 95, 85, 130, 115).best >= 2, 'a soldier walks up the heap in one-block steps');

// --- on a lane: the way stays open -----------------------------------------
kill('ark', 200, 40);
settle();
ok(survey(200, 40, 16).count > 200, 'an ark leaves a big heap');
ok(climb(230, 40, 170, 30, 232, 50).far < 182, 'the lane over it stays passable');

// --- air: only once it has come down ---------------------------------------
kill('seraph', 260, 150, G + 30);
run(1500);
ok(survey(260, 150, 10).count === 0, 'a falling seraph has not left anything yet');
run(2000);
settle();
ok(survey(260, 150, 10).count > 40, 'it lies where it crashed');

// --- what must stay clear ---------------------------------------------------
kill('abbot', 25, 90);
settle();
let onPost = 0;
for (let x = 10; x < 32; x++) for (let z = 80; z < 101; z++) {
  if ((x + 0.5 - 20.5) ** 2 + (z + 0.5 - 90.5) ** 2 >= RUBBLE_RULES.clear.post ** 2) continue;
  for (let y = G; y < G + 12; y++) if (rubble.has(x, y, z)) onPost++;
}
ok(onPost === 0, 'the command post is not buried');

const placed = policy.structures.place('wall', { x: 60, y: G, z: 160 }, 0, null, { free: true, instant: true });
ok(placed.ok, `a wall stands (${placed.reason})`);
kill('abbot', placed.structure.cells[0][0], placed.structure.cells[0][2] + 9);
settle();
let onWall = 0;
for (const [x, , z] of placed.structure.cells) {
  for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) for (let y = G; y < G + 14; y++) if (rubble.has(x + dx, y, z + dz)) onWall++;
}
ok(onWall === 0, 'nothing is piled onto or against a player wall');
ok(survey(60, 168, 12).count > 40, 'the heap still lies beside it');

const p = game.entities.get('h1');
ok(!!p, 'the soldier exists');
soldier = { p, x: 111.5, z: 171.5 };
kill('abbot', 110, 170);
settle();
let buried = 0, walled = 0;
for (let y = G; y < G + 14; y++) {
  if (solid(111, y, 171)) buried++;
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) if (y > G && solid(111 + dx, y, 171 + dz)) walled++;
}
ok(buried === 0, 'a soldier standing there is not buried');
ok(walled === 0, 'and not walled in');
soldier = null;

// --- the basilica: it dies staged alive, so the heap follows its blast -------
peakWrites = 0;
kill('basilica', 265, 105);
run(5000);
settle();
const hulk = survey(265, 105, 24);
ok(hulk.count > 700 && hulk.height >= 6, `a basilica leaves a hulk (${hulk.count} voxels, ${hulk.height} high)`);
ok([CORRUGATED_STEEL, SOOT_BRICK].some(id => hulk.ids.has(id)) && hulk.ids.has(RUST), 'of gunmetal and brass');
ok(peakWrites <= RUBBLE_RULES.editsPerTick, `its heap stays inside the per-tick cap (peak ${peakWrites})`);
d.reset();

// --- the cathedral ----------------------------------------------------------
peakWrites = 0;
// The shape of a heap is seeded by the unit's number: this one keeps the heap the checks below were set for.
units.next = 9;
kill('cathedral', 160, 130);
run(8000);
settle();
const ruin = survey(160, 130, 32);
ok(ruin.count > 2500 && ruin.height >= 14, `the cathedral leaves a mountain of ruins (${ruin.count} voxels, ${ruin.height} high)`);
ok(climb(196, 130, 125, 95, 198, 165).best >= 7, 'it can be climbed');
ok(peakWrites <= RUBBLE_RULES.editsPerTick, `voxel writes per tick stay capped (peak ${peakWrites})`);

// Every class of walker still finds its way to the post from all around the heaps.
for (const cls of ['infantry', 'heavy']) {
  const field = new FlowField({ solid: (x, y, z) => solid(x, y, z), blockAt: (x, y, z) => world.getBlock(x, y, z), structures: () => policy.structures },
    cls, { x0: 0, z0: 0, x1: SX, z1: SZ }, { x: 20.5, y: G, z: 90.5, radius: 12 });
  field.step(1e7);
  for (const [x, z] of [[300, 130], [300, 40], [230, 100], [196, 130], [160, 175], [160, 80], [280, 185]]) {
    ok(field.cost[field.index(x, z)] < 1e8, `${cls}: (${x}, ${z}) still reaches the command post`);
  }
}

// --- a wave of deaths -------------------------------------------------------
peakWrites = 0;
const skipped = rubble.stats.skipped;
for (let i = 0; i < 40; i++) kill('abbot', 210 + (i % 8) * 12, 70 + Math.floor(i / 8) * 14);
ok(rubble.busy <= RUBBLE_RULES.active && rubble.stats.skipped > skipped, `only ${RUBBLE_RULES.active} heaps build at once`);
settle();
ok(peakWrites <= RUBBLE_RULES.editsPerTick, `a wave of deaths stays inside the per-tick cap (peak ${peakWrites})`);
ok(rubble.stats.voxels <= RUBBLE_RULES.perMatch, 'and inside the match cap');

// --- staged deaths and the finale -------------------------------------------
d.reset();
{
  const u = units.spawn('abbot', 280.5, G, 185.5, { force: true });
  u.behavior = {}; u.data.mode = 'dying';
  units.kill(u);
  run(1100);
  ok(rubble.stats.voxels > 0, 'a death that was staged alive piles up without waiting for a second pose');
  settle();
  const before = rubble.stats.voxels;
  kill('abbot', 240, 185);
  // On the result screen the mode controller skips policy.tick() and only calls beforeTick().
  Object.defineProperty(policy, 'phase', { value: 'post', writable: true, configurable: true });
  for (let i = 0; i < 900 && rubble.busy; i++) { game.step(TICK_MS); }
  ok(rubble.stats.voxels > before && !rubble.busy, 'wrecks of the finale still pile up on the result screen');
}
d.reset();
ok(rubble.stats.voxels === 0 && !rubble.busy, 'reset clears the match');
console.log(`titan-rubble-test: ${checks} checks passed`);
process.exit(0);
