// Line 3's set piece on the real Long Watch map: node tools/invasion/setpiece-brueckenau-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { BRUECKENAU_RULES as RULES, SPAN } from '../../server/modes/conquest/invasion/setpieces/brueckenau.js';
import { FlowField } from '../../server/modes/conquest/invasion/units/nav.js';
import { AIR, FLUID_BLOCKS, isSolidBlock } from '../../shared/world/blocks.js';
import { createMapState, getMapMeta } from '../../shared/worlddata.js';

let checks = 0;
const ok = (value, message) => { checks++; assert.ok(value, message); };

const world = createMapState('longwatch'), mapMeta = getMapMeta('longwatch');
const events = [], deltas = [];
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world, broadcast: snap => events.push(...snap.events) });
const push = game.pushBlockDelta.bind(game);
game.pushBlockDelta = (x, y, z, id, ...rest) => { deltas.push([x, y, z, id]); return push(x, y, z, id, ...rest); };
const policy = game.mode.policy, units = policy.units;
const run = seconds => { for (let t = 0; t < seconds * 1000 - 1e-6; t += TICK_MS) game.step(TICK_MS); };
const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
const deckCells = () => {
  let n = 0;
  for (let x = SPAN.x0; x <= SPAN.x1; x++) for (let z = SPAN.z0; z <= SPAN.z1; z++) for (let y = SPAN.deckY - 2; y <= SPAN.deckY; y++) if (world.getBlock(x, y, z) !== AIR) n++;
  return n;
};
const solid = (x, y, z) => isSolidBlock(world.getBlock(x, y, z));
/** Infantry walking cost from (x, z) to line 3's command post. */
const march = (x, z) => {
  const post = policy.layout.lines.find(l => l.n === 3).post;
  const field = new FlowField({ solid, blockAt: (a, b, c) => world.getBlock(a, b, c), structures: () => null }, 'infantry', { x0: 392, z0: 0, x1: 580, z1: 320 }, post);
  field.step(1e6);
  const cost = field.cost[field.index(x, z)];
  return cost < 1e8 ? cost / 10 * 2 : Infinity;
};

game.addClient('h1', 'h1');
const soldier = game.entities.get('h1');
const stand = (x, z, y = SPAN.deckY + 1.02) => Object.assign(soldier, { x, y, z, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0 });
run(0.5);
units.step = () => {}; // Units stand still: whatever changes below is the set piece's doing.
policy.waves.step = () => null;
policy.waves.wave = 4;
policy.waves.phase = 'assault';
ok(policy.lines.setFront(3), 'the front is Brückenau');
stand(440.5, 200.5, 33.02);
run(0.5);
for (const u of units.list()) units.kill(u, { silent: true });

ok(deckCells() > 800, 'the main bridge stands');
const before = march(552, 160);
ok(Number.isFinite(before), 'the horde walks over the main bridge');

const spawn = (type, x, y, z) => units.spawn(type, x, y, z, { force: true });
const riders = [0, 1, 2, 3, 4, 5].map(i => spawn('acolyte', 516.5 + i * 3, SPAN.deckY + 1.02, 158.5 + i));
const abbot = spawn('abbot', 524.5, SPAN.deckY + 1.02, 163.5);
const north = spawn('acolyte', 524.5, SPAN.deckY + 1.02, 64.5);
const far = spawn('acolyte', 556.5, SPAN.deckY + 1.5, 120.5);
ok(riders.every(Boolean) && abbot && north && far, 'units placed');
units.grid?.rebuild?.(units.units.values());

ok(policy.lines.forceLoss(), 'line 3 falls');
run(0.2);
const armed = fx('banner').find(row => row[1] === 'setpiece:3:armed');
ok(armed && armed[5] === RULES.warnSeconds * 1000, 'a 3 s warning banner');
ok(fx('telegraph').filter(row => row[5] === RULES.warnSeconds * 1000).length >= 3, 'rings on the deck');
run(2.4);
ok(deckCells() > 800 && riders.every(u => u.alive), 'nothing happens before the warning is over');

// A soldier still on the span holds the charge for a moment.
stand(522.5, 160.5);
run(1.2);
ok(deckCells() > 800 && riders.every(u => u.alive), 'the charge waits for a soldier on the span');
stand(498.5, 160.5);
const edits0 = deltas.length;
run(1.6);
ok(deckCells() === 0, 'the span is down');
ok(riders.every(u => !u.alive) && !abbot.alive, 'the units on it are gone');
ok(north.alive && north.hp === north.maxHp && far.alive && far.hp === far.maxHp, 'units elsewhere are untouched');
ok(soldier.state === 'alive' && soldier.hp === 100, 'the soldier who got clear is unhurt');
const cut = deltas.slice(edits0).filter(([x, y, z, id]) => id === AIR && x >= SPAN.x0 && x <= SPAN.x1 && z >= SPAN.z0 && z <= SPAN.z1 && y >= SPAN.y0 && y <= SPAN.y1);
ok(cut.length > 800 && cut.length <= RULES.maxEdits, `capped, replicated edits (${cut.length})`);
ok(![...FLUID_BLOCKS].includes(world.getBlock(524, SPAN.deckY, 160)), 'air where the deck was');
ok(fx('boom').filter(row => row[5] === 'shell' && row[1] >= SPAN.x0 && row[1] <= SPAN.x1).length >= 5, 'the span explodes');
ok(fx('banner').some(row => row[1] === 'setpiece:3:down' && /FLANKS/.test(row[3])), 'the result is announced');

// The longer way round, and never no way at all.
const after = march(552, 160);
ok(Number.isFinite(after) && after > before + 60, `centre entry: ${before.toFixed(0)} m -> ${after.toFixed(0)} m`);
for (const z of [65, 257]) ok(Number.isFinite(march(552, z)), `the bridge at z ${z} still carries the horde`);

// Through the next wave the new front has no centre entry; the wave after has it back.
const op = policy.outposts, waves = policy.waves;
ok(policy.lines.front === 4, 'the front is Staustufe');
ok(!op.sideOpen(4, 'center') && op.sideOpen(4, 'north') && op.sideOpen(4, 'south'), 'main road closed, flanks open');
waves.wave = 5;
ok(!op.sideOpen(4, 'center'), 'closed for the next wave');
for (let wave = 5; wave <= 5; wave++) ok(waves._plan(wave).pushes.every(p => !p.sides.includes('center') && p.sides.length), 'its pushes are announced from the flanks');
waves.plan = waves._plan(5);
waves.queue = Array(12).fill('acolyte');
waves.pushIndex = 0;
waves.pushLeft = 12;
for (const u of units.list()) units.kill(u, { silent: true });
for (let i = 0; i < 6 && waves.queue.length; i++) waves._releaseGroup(game.now + i * 5000);
const entered = units.list();
ok(entered.length > 0 && entered.every(u => u.z < 100 || u.z > 220), `all ${entered.length} enter north or south`);
waves.wave = 6;
ok(op.sideOpen(4, 'center'), 'open again after that wave');

console.log(`invasion setpiece-brueckenau-test: ${checks} checks OK (${cut.length} voxels, centre walk ${before.toFixed(0)} m -> ${after.toFixed(0)} m)`);
process.exit(0);
