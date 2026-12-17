// Invasion war damage on a synthetic map with fixture sector files: stage triggers (wave, front,
// lost, explosion damage), the voxel ops, collapse, protected cells, the per-tick edit cap,
// the 'war' fx rows with their resend, and the generic wear after each wave.
//   node tools/invasion/wardamage-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { WAR_DAMAGE_RULES, blastDamageOf } from '../../server/modes/conquest/invasion/wardamage.js';
import { WAR_SECTORS } from '../../shared/invasion/wardamage/index.js';
import { createStateApi } from '../../shared/world/state.js';
import {
  AIR, BEDROCK, BRICK, GLASS, GRASS, LEAVES, PLANK, SCORCHED_EARTH, SOOT_BRICK, TIMBER,
} from '../../shared/world/blocks.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };

const SX = 260, SY = 48, SZ = 140, GROUND = 9; // feet level; top terrain voxel is GROUND - 1
const dims = { sx: SX, sy: SY, sz: SZ };
const idx = (x, y, z) => (y * SZ + z) * SX + x;
const pristine = new Uint8Array(SX * SY * SZ);
const fill = (x0, y0, z0, x1, y1, z1, id) => {
  for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) pristine[idx(x, y, z)] = id;
};
fill(0, 0, 0, SX - 1, GROUND - 1, SZ - 1, GRASS);
// A brick house with a roof (line 1), a brick tower (line 1), a timber shed (Forge), a hut (line 2).
const house = { x0: 100, z0: 14, x1: 111, z1: 23, h: 7 };
fill(house.x0, GROUND, house.z0, house.x1, GROUND + house.h, house.z1, BRICK);
fill(house.x0 + 1, GROUND, house.z0 + 1, house.x1 - 1, GROUND + house.h - 1, house.z1 - 1, AIR);
fill(house.x0, GROUND + 3, house.z0 + 4, house.x0, GROUND + 4, house.z0 + 5, GLASS);
const tower = { x0: 130, z0: 112, x1: 134, z1: 116, h: 18 };
fill(tower.x0, GROUND, tower.z0, tower.x1, GROUND + tower.h, tower.z1, BRICK);
fill(tower.x0 + 1, GROUND, tower.z0 + 1, tower.x1 - 1, GROUND + tower.h - 1, tower.z1 - 1, AIR);
fill(240, GROUND, 10, 247, GROUND + 3, 16, PLANK);
fill(30, GROUND, 120, 36, GROUND + 3, 126, BRICK);
pristine[idx(33, GROUND + 1, 123)] = BEDROCK;
// Trees on the approach.
for (let x = 190; x < 215; x += 6) fill(x, GROUND + 3, 58, x + 2, GROUND + 5, 60, LEAVES);

const spot = (x, z) => ({ x: x + 0.5, y: GROUND, z: z + 0.5 });
const line = (n, flag, x) => ({
  n, name: `LINE ${n}`, flag, post: { ...spot(x, 70), radius: 12 },
  buildZone: { x0: x - 30, z0: 40, x1: x + 25, z1: 100 },
  spawns: [{ side: 'center', x: x + 80, z: 52, w: 16, d: 30 }],
  deploy: [{ ...spot(x - 24, 70), yaw: 0 }], airEntry: [{ x: x + 90, y: 30, z: 70 }], vehiclePads: [],
  lanes: [{ id: 'mid', points: [[x + 90, 70], [x + 10, 70]] }],
});
const lines = [line(1, 'E', 140), line(2, 'D', 50)];
const mapMeta = {
  id: 'longwatch', dimensions: dims,
  spawns: { conquest: { alpha: [{ ...spot(8, 70), yaw: 0 }], bravo: [{ ...spot(250, 70), yaw: 0 }] } },
  invasion: { lines, forge: null },
  conquest: { version: 2, bases: {}, combatArea: { minX: 2, maxX: SX - 2, minZ: 2, maxZ: SZ - 2 }, vehicleSpawns: [],
    flags: [{ id: 'E', name: 'Flag E', ...spot(140, 70), radius: 12, home: 'alpha', spawns: [{ ...spot(116, 70), yaw: 0 }] },
      { id: 'D', name: 'Flag D', ...spot(50, 70), radius: 12, home: 'alpha', spawns: [{ ...spot(26, 70), yaw: 0 }] }] },
};

const world = createStateApi(pristine.slice(), new Int16Array(SX * SZ).fill(GROUND - 1), [spot(8, 70)], 'longwatch', mapMeta, dims, pristine);
const events = [];
let deltas = 0;
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world,
  broadcast: snap => { events.push(...snap.events); deltas += snap.blocks?.length ?? 0; } });
const policy = game.mode.policy, war = policy.wardamage, waves = policy.waves;
let peak = 0;
const step = () => {
  const before = war.stats.edits;
  game.step(TICK_MS);
  peak = Math.max(peak, war.stats.edits - before);
};
const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) step(); };
const settle = (ms = 120000) => { run(100); for (let t = 0; t < ms && (war.busy || !game.structure.idle); t += TICK_MS) step(); run(200); };
const rows = key => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === 'war' && (!key || row[1] === key));
const count = (test, x0, y0, z0, x1, y1, z1) => {
  let n = 0;
  for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) if (test(world.getBlock(x, y, z), x, y, z)) n++;
  return n;
};
const top = (x, z) => { for (let y = SY - 1; y >= 0; y--) if (world.getBlock(x, y, z) !== AIR && world.getBlock(x, y, z) !== LEAVES) return y; return -1; };
const piece = key => war.pieces.find(p => p.key === key);

// --- the shipped sector files compile ----------------------------------------
ok(Array.isArray(WAR_SECTORS) && WAR_SECTORS.length === 6, 'six sector files');
war.setSectors(WAR_SECTORS);
ok(war.pieces.every(p => p.stages.length >= 1 && p.stages.length <= 3 && p.anchor.length === 3), 'shipped pieces compile');

const houseBox = [house.x0, GROUND, house.z0, house.x1, GROUND + house.h, house.z1];
const towerBox = [tower.x0, GROUND, tower.z0, tower.x1, GROUND + tower.h, tower.z1];
const fixtures = [{ sector: 'test', line: 1, pieces: [
  { id: 'house', box: houseBox, anchor: [105, GROUND + 8, 18], stages: [
    { at: { front: 1, damage: 1e9 }, fire: 1, ops: [['erode', 0.12], ['scorch', 0.3]] },
    { at: { front: 3 }, fire: 2, ops: [['cut', [house.x0, GROUND, house.z0, house.x1, GROUND + 2, house.z1]], ['rubble', 118, 19, 4, 3]] },
    { at: { lost: true }, fire: 3, ops: [['crater', 92, 30, 4]] },
  ] },
  { id: 'tower', box: towerBox, anchor: [132, GROUND + 19, 114], stages: [
    { at: { damage: 600 }, fire: 1, ops: [['scorch', 0.4]] },
    { at: { damage: 1800 }, fire: 3, ops: [['topple', 'west']] },
  ] },
  { id: 'broken', box: [1, 2] },
] }, { sector: 'hut', line: 2, pieces: [
  { id: 'hut', box: [30, GROUND, 120, 36, GROUND + 3, 126], stages: [{ at: { wave: 5 }, fire: 2, ops: [['cut', [29, 1, 119, 37, GROUND + 4, 127]]] }] },
] }, { sector: 'forge', line: 0, pieces: [
  { id: 'shed', box: [240, GROUND, 10, 247, GROUND + 3, 16], stages: [{ at: { front: 4 }, fire: 1, ops: [['scorch', 1]] }] },
] }];

game.addClient('h1', 'h1');
run(200);
ok(policy.phase === 'live', 'the match is live');
ok(game.structure.active, 'structural collapse is active');
// The test drives the wave counter and the lines itself.
waves.step = () => null;
policy.lines.step = () => {};
waves.wave = 0; waves.phase = 'build';
policy.layout = { lines, forge: null };
policy.lines.reset(policy.layout);
const warn = console.warn;
console.warn = () => {};
war.setSectors(fixtures);
console.warn = warn;
ok(war.pieces.length === 4, 'a malformed piece is skipped');

// --- nothing before wave 1 ----------------------------------------------------
run(1000);
ok(war.stats.stages === 0 && war.stats.edits === 0 && !rows().length, 'no damage before the first wave');

// --- front: 1 -> erode + scorch ----------------------------------------------
const bricks = count(id => id === BRICK, ...houseBox);
waves.wave = 1; waves.phase = 'assault';
run(100);
ok(JSON.stringify(rows('test:house')[0]) === JSON.stringify(['war', 'test:house', 1, 1, 105, GROUND + 8, 18]), 'stage 1 is announced with fire and anchor');
settle();
ok(piece('test:house').stage === 1, 'only stage 1 fired');
ok(count(id => id === BRICK, ...houseBox) < bricks * 0.9, 'the house is eroded');
ok(count(id => id === SOOT_BRICK, ...houseBox) > 20, 'the house is scorched');
ok(deltas >= war.stats.edits && war.stats.edits > 0, 'every edit replicates as a block delta');

// --- 5 s resend -----------------------------------------------------------------
{
  const before = rows('test:house').length;
  run(5300);
  ok(rows('test:house').length > before && rows('test:house').at(-1)[2] === 1, 'damaged pieces are resent for late joiners');
  ok(!rows('test:tower').length, 'untouched pieces are not');
}

// --- explosion damage -> scorch, then topple ----------------------------------
policy.units.api.explode(200.5, GROUND + 2, 120.5, { radius: 3, damage: 5000 });
run(100);
ok(piece('test:tower').damage === 0, 'a blast outside the box does not count');
policy.units.api.explode(132.5, GROUND + 6, 117.6, { radius: 1, damage: 700 });
run(100);
ok(piece('test:tower').damage === 700 && piece('test:tower').stage === 1 && piece('test:tower').fire === 1, 'explosion damage inside the box fires stage 1');
ok(blastDamageOf({ type: 'rocket', weaponKey: 'lance', blastRules: { damage: 0 } }) > 1000, 'a support crater counts the call damage');
ok(blastDamageOf({ type: 'smoke' }) === 0 && blastDamageOf({ type: 'frag' }) > 0, 'grenades count, smoke does not');
settle();
policy.units.api.explode(132.5, GROUND + 9, 117.6, { radius: 1, damage: 1200 });
run(100);
ok(piece('test:tower').stage === 2 && piece('test:tower').fire === 3, 'more damage fires stage 2');
settle();
ok(count(id => id !== AIR, tower.x0, GROUND + 10, tower.z0, tower.x1, GROUND + tower.h, tower.z1) === 0, 'the tower came down');
ok(war.stats.collapses >= 1, 'through the collapse system');

// --- player structures and bedrock stay ---------------------------------------
const placed = policy.structures.place('sandbags', { x: 33, y: GROUND, z: 129 }, 0, null, { free: true, instant: true });
let own = null;
if (placed.ok) {
  own = placed.structure.cells.map(([x, y, z]) => [x, y, z, world.getBlock(x, y, z)]);
  const xs = own.map(c => c[0]), ys = own.map(c => c[1]), zs = own.map(c => c[2]);
  fixtures[1].pieces[0].stages[0].ops.push(['cut', [Math.min(...xs), Math.min(...ys), Math.min(...zs), Math.max(...xs), Math.max(...ys), Math.max(...zs)]]);
}
ok(placed.ok && own.length > 0, `a player structure stands there (${placed.reason ?? 'ok'})`);

// --- front: 3 -> cut, the roof falls, rubble ----------------------------------
waves.wave = 3;
run(100);
ok(piece('test:house').stage === 2 && piece('test:house').fire === 2, 'a wave jump counts the skipped waves for the front line');
ok(piece('forge:shed').stage === 0, 'the Forge waits for wave 4');
settle();
ok(count(id => id !== AIR, house.x0, GROUND + house.h, house.z0, house.x1, GROUND + house.h, house.z1) === 0, 'what lost its support came down');
ok(count(id => id !== AIR, 115, GROUND, 16, 121, GROUND + 2, 22) > 25, 'rubble is heaped on the ground');

// --- wave: 5 and the Forge's front --------------------------------------------
waves.wave = 5;
run(100);
ok(piece('forge:shed').stage === 1, 'for the Forge, front means wave');
ok(piece('hut:hut').stage === 1, 'a wave condition fires');
settle();
ok(count(id => id === TIMBER, 240, GROUND, 10, 247, GROUND + 3, 16) > 40, 'wood burns to dark timber');
ok(count(id => id === BRICK, 30, GROUND, 120, 36, GROUND + 3, 126) === 0, 'the hut is cut away');
ok(world.getBlock(33, GROUND + 1, 123) === BEDROCK, 'bedrock stays');
ok(world.getBlock(33, 3, 123) === GRASS, 'a cut does not dig natural ground');
ok(own.every(([x, y, z, id]) => world.getBlock(x, y, z) === id), 'player-built cells are untouched');

// --- lost -> crater ------------------------------------------------------------
ok(piece('test:house').stage === 2, 'no stage 3 while the line is held');
policy.lines.get(1).state = 'lost';
policy.lines.front = 2;
run(1000);
ok(piece('test:house').stage === 2 && piece('test:house').lag > 1, 'a lost line does not go up at once');
run((piece('test:house').lag - 0.8) * 1000);
ok(piece('test:house').stage === 3 && piece('test:house').fire === 3, 'its pieces follow within the stagger');
settle();
ok(top(92, 30) <= GROUND - 3 && world.getBlock(92, top(92, 30), 30) === SCORCHED_EARTH, 'the crater is dug and scorched');
war.setSectors(WAR_SECTORS);
{
  const lags = war.pieces.filter(p => p.line === 5).map(p => p.lag).sort((a, b) => a - b);
  ok(lags.length > 10 && lags[0] < 6 && lags.at(-1) > 25 && lags.at(-1) < 40 && new Set(lags).size === lags.length, 'the Keep falls piece by piece over half a minute');
  const last = war.pieces.filter(p => p.line === 5).map(p => p.stages.at(-1).at.front);
  ok(Math.max(...last) >= 10, 'and is not finished before its tenth wave as the front');
}
war.setSectors([{ sector: 'burn', line: 0, pieces: [
  { id: 'shed', box: [240, GROUND, 10, 247, GROUND + 3, 16], stages: [{ at: { wave: 5 }, fire: 3, ops: [] }] },
] }]);
waves.wave = 5;
run(200);
ok(piece('burn:shed').fire === 3, 'a fresh stage burns at full strength');
waves.wave = 7;
run(200);
ok(piece('burn:shed').fire === 1 && rows('burn:shed').at(-1)[3] === 1, 'two waves later it has died down, and clients are told');
waves.wave = 9;
run(200);
ok(piece('burn:shed').fire === 0, 'then it is a smouldering ruin');

// --- generic wear ---------------------------------------------------------------
policy.lines.get(1).state = 'held';
policy.lines.front = 1;
war.setSectors([]);
waves.wave = 0; waves.phase = 'build';
// Fresh grass: the waves above have scarred this ground already.
for (let x = 105; x < 250; x++) for (let z = 25; z < 112; z++) {
  for (let y = GROUND + 8; y >= GROUND - 4; y--) {
    const id = y < GROUND ? GRASS : pristine[idx(x, y, z)];
    if (world.getBlock(x, y, z) !== id || world.shapeAt(x, y, z)) world.setBlock(x, y, z, id);
  }
}
settle();
const scorched = (x0, x1) => count(id => id === SCORCHED_EARTH, x0, GROUND - 4, 30, x1, GROUND + 3, 110);
const a0 = scorched(153, 240), b0 = scorched(110, 150);
waves.wave = 1; waves.phase = 'assault';
run(500);
ok(war.stats.waves === 0 && war.stats.edits === 0, 'no wear while the wave runs');
waves.phase = 'build';
settle();
const a1 = scorched(153, 240);
ok(war.stats.waves === 1 && a1 > a0 + 100, `wave 1 scars the approach (${a1 - a0} burnt cells)`);
const craters1 = war.stats.craters;
peak = 0;
waves.wave = 9;
settle();
const a9 = scorched(153, 240);
ok(war.stats.waves === 9, 'a jump applies the wear of the skipped waves');
ok(a9 > a1 * 2 && war.stats.craters > craters1 * 6, `it grows with the waves (${a1 - a0} -> ${a9 - a0} burnt cells, ${war.stats.craters} craters)`);
ok(scorched(110, 150) > b0 + 60, `the players' base gets rougher too (${scorched(110, 150) - b0} burnt cells)`);
ok(top(140, 70) === GROUND - 1, 'the command post stays level');
ok(peak > 0 && peak <= WAR_DAMAGE_RULES.editsPerTick, `voxel writes per tick stay under the cap (peak ${peak})`);
ok(war.stats.errors === 0, 'no job failed');

// --- a new match starts clean -------------------------------------------------
war.setSectors(fixtures.slice(2));
ok(war.pieces.length === 1 && war.pieces[0].stage === 0 && war.pieces[0].damage === 0 && !war.busy, 'reset clears stages and queued work');

console.log(`invasion war damage: ${checks} checks ok`);
process.exit(0);
