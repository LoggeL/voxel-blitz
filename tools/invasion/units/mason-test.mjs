// MASON on the real Long Watch map: it lays a blown bridge again and a heavy crosses, it levels a
// crater without burying anybody or touching player work, it stops when killed, and it puts up a VIGIL.
//   node tools/invasion/units/mason-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';
import { FlowField } from '../../../server/modes/conquest/invasion/units/nav.js';
import { UNIT_STATE as S } from '../../../shared/invasion/wire.js';
import { LONGWATCH_BRIDGES } from '../../../shared/world/longwatch/plan.js';
import { AIR, MC_COBBLE, isSolidBlock } from '../../../shared/world/blocks.js';
import { createMapState, getMapMeta } from '../../../shared/worlddata.js';
import { unitDef } from '../../../shared/invasion/units/index.js';

let checks = 0;
const ok = (value, message) => { checks++; assert.ok(value, message); };

const world = createMapState('longwatch'), mapMeta = getMapMeta('longwatch');
const events = [];
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world, broadcast: snap => events.push(...snap.events) });
let deltas = 0;
const push = game.pushBlockDelta.bind(game);
game.pushBlockDelta = (...args) => { deltas++; return push(...args); };
const policy = game.mode.policy, units = policy.units;
const run = seconds => { for (let t = 0; t < seconds * 1000 - 1e-6; t += TICK_MS) game.step(TICK_MS); };
const runUntil = (test, seconds, each = () => {}) => {
  let t = 0;
  while (t < seconds * 1000 && !test()) { each(); game.step(TICK_MS); t += TICK_MS; }
  return t / 1000;
};
const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
const solid = (x, y, z) => isSolidBlock(world.getBlock(x, y, z));
const set = (x, y, z, id) => { game.structure.authored(() => world.setBlock(x, y, z, id)); push(x, y, z, id); };
const spawn = (type, x, z, y = units.api.groundY(x, z)) => units.spawn(type, x, y, z, { force: true, elite: false });
const clear = () => { for (const u of units.list()) units.kill(u, { silent: true }); };

game.addClient('h1', 'h1');
const soldier = game.entities.get('h1');
let home = { x: 150.5, y: 45, z: 40.5 };
const park = () => Object.assign(soldier, { ...home, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0 });
park();
run(0.3);
policy.waves.step = () => null;
// One mason alone would count as the end of a wave and be marched to the post.
units.stragglers.drive = () => false;
policy.waves.wave = 4;
policy.waves.phase = 'assault';
ok(policy.lines.setFront(3), 'the front is Brückenau');
policy.emplacements.tick = () => {};
// The guns of the line (fieldworks.js) would shoot it off the river bank.
policy.fieldworks.tick = () => {};
clear();

ok(unitDef('mason').unlockWave === 4, 'masons walk in from wave 4');

// --- a blown bridge deck ---------------------------------------------------------------
const post = policy.layout.lines.find(l => l.n === 3).post;
const heavyWalk = () => {
  const field = new FlowField({ solid, blockAt: (a, b, c) => world.getBlock(a, b, c), structures: () => null }, 'heavy', { x0: 420, z0: 0, x1: 572, z1: 320 }, post);
  field.step(1e6);
  return field.cost[field.index(552.5, 160.5)] < 1e8;
};
ok(heavyWalk(), 'a heavy can walk to the post over the standing bridges');
const span = { x0: 512, x1: 536 };
for (const b of LONGWATCH_BRIDGES) {
  for (let x = span.x0; x <= span.x1; x++) for (let z = b.z0; z <= b.z1; z++) for (let y = b.deckY - 3; y <= b.deckY + 1; y++) if (world.getBlock(x, y, z) !== AIR) set(x, y, z, AIR);
}
ok(!heavyWalk(), 'with the decks blown it cannot');

const mason = spawn('mason', 550.5, 160.5);
mason.data.gunAt = Infinity;
const middle = LONGWATCH_BRIDGES.find(b => b.id === 'brueckenau-center');
const strip = () => {
  let missing = 0;
  for (let x = span.x0; x <= span.x1; x++) for (let z = middle.z0 + 4; z <= middle.z0 + 11; z++) if (!solid(x, middle.deckY, z)) missing++;
  return missing;
};
ok(strip() === 200, 'the middle strip is gone');
const masonry = units.api.masonry;
let welding = false, peak = 0, last = masonry.stats.edits;
const before = deltas;
const took = runUntil(() => strip() === 0, 90, () => {
  park();
  welding ||= mason.state === S.SPECIAL;
  peak = Math.max(peak, masonry.stats.edits - last);
  last = masonry.stats.edits;
});
ok(mason.alive && strip() === 0, `the mason laid the middle of the deck again (${took.toFixed(1)} s, ${strip()} cells missing)`);
ok(took > 4, 'over several seconds, not in one frame');
ok(peak <= 24, `edits stay inside the tick budget (${peak})`);
ok(deltas - before >= 400, 'every cell was replicated');
ok(welding && fx('custom').some(row => row[1] === mason.n && row[3] === 'weld'), 'it stood and welded');
ok(heavyWalk(), 'the heavy flow field crosses again');

units.kill(mason, { silent: true });
const heavy = spawn('sexton', 551.5, 160.5);
ok(heavy && heavy.def.nav === 'heavy', 'a heavy on the east bank');
const crossed = runUntil(() => heavy.x < 508, 120, park);
ok(heavy.alive && heavy.x < 508, `the heavy crossed (${crossed.toFixed(1)} s, at ${heavy.x.toFixed(1)}, ${heavy.z.toFixed(1)})`);
clear();

// --- killing the mason stops the work ---------------------------------------------------
for (let x = span.x0; x <= span.x1; x++) for (let z = middle.z0; z <= middle.z1; z++) for (let y = middle.deckY - 3; y <= middle.deckY; y++) if (world.getBlock(x, y, z) !== AIR) set(x, y, z, AIR);
const second = spawn('mason', 545.5, 160.5);
second.data.gunAt = Infinity;
runUntil(() => strip() <= 160, 40, park);
const partial = strip();
ok(partial > 0 && partial <= 160, 'a second mason is at work');
units.kill(second);
run(6);
ok(strip() === partial, 'its death stops the work where it was');
clear();
for (let x = span.x0; x <= span.x1; x++) for (const b of LONGWATCH_BRIDGES) for (let z = b.z0; z <= b.z1; z++) { set(x, b.deckY - 1, z, MC_COBBLE); set(x, b.deckY, z, MC_COBBLE); }

// --- a crater on a lane, with a soldier and player work in it ----------------------------
const cx = 448, cz = 160, ground = units.api.groundY(cx + 0.5, cz + 0.5);
ok(ground > 20 && ground < 45, 'open lane west of the post');
policy.lines.setFront(4);
clear();
const pit = [];
for (let x = cx - 2; x <= cx + 1; x++) for (let z = cz - 3; z <= cz + 3; z++) {
  const top = units.api.groundY(x + 0.5, z + 0.5);
  for (let y = top + 3; y >= ground - 3; y--) if (world.getBlock(x, y, z) !== AIR) set(x, y, z, AIR);
  pit.push([x, z]);
}
const depthAt = (x, z) => ground - units.api.groundY(x + 0.5, z + 0.5);
ok(depthAt(cx, cz) >= 3, 'a crater three deep lies across the lane');
const owned = `${cx},${ground - 3},${cz + 2}`;
const atCell = policy.structures.atCell.bind(policy.structures);
policy.structures.atCell = (x, y, z) => (`${x},${y},${z}` === owned ? { id: 'mine' } : atCell(x, y, z));
home = { x: cx + 0.5, y: ground - 3, z: cz - 1.5 };
soldier.godMode = true;
const prior = soldier.beforeDamage;
soldier.beforeDamage = () => 0;
park();
const third = spawn('mason', cx + 8.5, 160.5);
third.data.gunAt = Infinity;
// The soldier stands behind it in the pit; the torch is for people next to the mason, so keep it off.
third.behavior = { ...third.behavior, update(u, api, dt) { const find = api.findEnemy; api.findEnemy = () => null; try { return Object.getPrototypeOf(this).update(u, api, dt); } finally { api.findEnemy = find; } } };
Object.setPrototypeOf(third.behavior, (await import('../../../server/modes/conquest/invasion/units/behaviors/mason.js')).default);
let buried = false;
const filled = runUntil(() => depthAt(cx, cz + 1) <= 1 && depthAt(cx, cz) <= 1, 70, () => {
  park();
  if (solid(cx, ground - 3, cz - 2) || solid(cx, ground - 2, cz - 2)) buried = true;
});
ok(depthAt(cx, cz) <= 1 && depthAt(cx, cz + 1) <= 1, `the mason filled the crater to a step (${filled.toFixed(1)} s, depth ${depthAt(cx, cz)})`);
run(2);
ok(!buried, 'no voxel was put where the soldier stood');
ok(world.getBlock(cx, ground - 3, cz + 2) === AIR, 'the cell the defenders own was left alone');
policy.structures.atCell = atCell;
soldier.beforeDamage = prior;
home = { x: 150.5, y: 45, z: 40.5 };
clear();

// --- nothing to fix: a field gun ---------------------------------------------------------
policy.units.api.masonry.findJob = () => null;
ok(policy.lines.setFront(2), 'the front is line 2');
const builder = spawn('mason', 714.5, 120.5);
builder.data.gunAt = 0;
// The guards of fabricators (data.guard) are VIGILs too; the mason's is the other kind.
const fieldGuns = () => units.list().filter(u => u.type === 'vigil' && !u.data.guard);
const built = runUntil(() => fieldGuns().length > 0, 60, park);
const gun = fieldGuns()[0];
ok(gun, `a VIGIL went up (${built.toFixed(1)} s)`);
ok(built >= 5, 'after the welding time, not at once');
ok(gun.state === S.SPECIAL && Math.abs(gun.yaw - Math.PI / 2) < 0.01, 'it unfolds facing west');
const front = policy.lines.objective();
ok(Math.hypot(gun.x - front.x, gun.z - front.z) > 50, 'well short of the command post');
ok(units.errors === 0, `no behavior threw: ${units.lastError?.stack ?? ''}`);

console.log(`invasion mason: ${checks} checks passed (bridge ${took.toFixed(1)} s, heavy across in ${crossed.toFixed(1)} s, crater ${filled.toFixed(1)} s, gun after ${built.toFixed(1)} s)`);
