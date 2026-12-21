// Line 1's set piece on the real Long Watch map: node tools/invasion/setpiece-dornfeld-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { DORNFELD as RULES } from '../../server/modes/conquest/invasion/setpieces/dornfeld.js';
import { FlowField } from '../../server/modes/conquest/invasion/units/nav.js';
import { AIR, isSolidBlock } from '../../shared/world/blocks.js';
import { createMapState, getMapMeta } from '../../shared/worlddata.js';

let checks = 0;
const ok = (value, message) => { checks++; assert.ok(value, message); };

const world = createMapState('longwatch'), mapMeta = getMapMeta('longwatch');
const events = [], deltas = [];
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world, broadcast: snap => events.push(...snap.events) });
const push = game.pushBlockDelta.bind(game);
game.pushBlockDelta = (x, y, z, id, ...rest) => { deltas.push([x, y, z, id]); return push(x, y, z, id, ...rest); };
// Cells the charges' own craters take; what collapses afterwards is the engine's business.
const craters = [];
const explode = game.projectiles.explode;
game.projectiles.explode = function (projectile, ctx) {
  if (!String(projectile?.id).startsWith('setpiece')) return explode.call(this, projectile, ctx);
  const scoped = Object.create(ctx), destroy = ctx.destroyBlock, row = { cap: projectile.blastRules.maxDestroyedBlocks, cells: 0 };
  scoped.destroyBlock = (...args) => { const hit = destroy(...args); if (hit) row.cells++; return hit; };
  craters.push(row);
  return explode.call(this, projectile, scoped);
};
const policy = game.mode.policy, units = policy.units;
const run = seconds => { for (let t = 0; t < seconds * 1000 - 1e-6; t += TICK_MS) game.step(TICK_MS); };
const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
const solid = (x, y, z) => isSolidBlock(world.getBlock(x, y, z));

game.addClient('h1', 'h1');
const soldier = game.entities.get('h1');
const stand = (x, z) => Object.assign(soldier, { x, y: units.api.groundY(x, z) + 0.02, z, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0 });
run(0.5);
units.step = () => {}; // Units stand still: whatever happens to them is the set piece's doing.
policy.waves.step = () => null;
policy.waves.wave = 3;
policy.waves.phase = 'assault';
policy.lines.step = () => {};
// A lost line also gets war damage, the next one its field works, and the Choir's batteries fire; only this piece's edits are counted.
for (const system of [policy.wardamage, policy.fieldworks, policy.barrage]) system.tick = () => {};
ok(policy.lines.front === 1, 'the front is Dornfeld');
stand(700.5, 160.5);
run(0.5);
for (const u of units.list()) units.kill(u, { silent: true });

const spawn = (type, x, z) => units.spawn(type, x, units.api.groundY(x, z), z, { force: true });
const horde = [];
for (let i = 0; i < 24; i++) horde.push(spawn(i % 3 ? 'acolyte' : 'hound', 790.5 + (i % 6) * 3, 148.5 + (i >> 2) * 4));
const atSilo = [0, 1, 2, 3].map(i => spawn('acolyte', 800.5 + i * 2, 243.5));
const abbot = spawn('abbot', 796.5, 162.5);
const far = spawn('acolyte', 868.5, 64.5);
ok([...horde, ...atSilo, abbot, far].every(Boolean), 'units placed');
units.grid?.rebuild?.(units.units.values());

ok(policy.lines.forceLoss(), 'line 1 falls');
run(0.2);
const armed = fx('banner').find(row => row[1] === 'setpiece:1');
ok(armed && armed[2] === 'DORNFELD CHARGE ARMED' && armed[5] >= 3000, 'a 3 s warning banner');
ok(fx('telegraph').filter(row => row[6] === 'napalm').length === 3, 'a ring on each charge');
const edits0 = deltas.length;
run(2.6);
ok(horde.every(u => u.alive && u.hp === u.maxHp) && atSilo.every(u => u.alive) && deltas.length === edits0, 'nothing happens before the warning is over');

run(2.6); // all three charges are off
const killed = horde.filter(u => !u.alive).length + atSilo.filter(u => !u.alive).length;
ok(killed >= 24, `the horde in the village is broken (${killed} of 28)`);
ok(abbot.alive && abbot.hp < abbot.maxHp, `a titan survives, hurt (${Math.round(abbot.hp)}/${abbot.maxHp})`);
ok(far.alive && far.hp === far.maxHp, 'units outside are untouched');
ok(soldier.state === 'alive' && soldier.hp === 100, 'the soldier who is clear is unhurt');
const holes = craters.reduce((n, c) => n + c.cells, 0);
ok(craters.length === 3, 'three craters');
ok(holes > 100, `the charges leave holes (${holes})`);
ok(craters.every(c => c.cells <= c.cap), `each crater is capped (${craters.map(c => `${c.cells}/${c.cap}`).join(', ')})`);
const fireRows = fx('sup_napalm');
ok(fireRows.length === RULES.fire.strips.length, `the village is alight (${fireRows.length} strips)`);
ok(fx('boom').filter(row => row[5] === 'napalm').length >= 6, 'fireballs');

// The fire: a unit that walks in later burns, one beside it does not, a soldier in it is safe.
for (const u of units.list()) units.kill(u, { silent: true });
const walker = spawn('censer', 785.5, 141.5), beside = spawn('censer', 746.5, 160.5);
stand(785.5, 180.5);
units.grid?.rebuild?.(units.units.values());
run(4);
const burnt = walker.maxHp - walker.hp;
ok(burnt > 30, `4 s in the field cost ${Math.round(burnt)} hp`);
ok(beside.alive && beside.hp === beside.maxHp, 'west of the field nothing burns');
ok(soldier.state === 'alive' && soldier.hp === 100, 'a soldier standing in the fire is unhurt');
units.kill(walker, { silent: true });
run(16);
ok(fx('sup_napalm').length === 2 * RULES.fire.strips.length, 'the flames are renewed for the second half');
const late = spawn('censer', 801.5, 141.5);
units.grid?.rebuild?.(units.units.values());
run(2);
ok(late.hp < late.maxHp, 'it still burns after 25 s');
run(9);
units.kill(late, { silent: true });
const after = spawn('censer', 801.5, 141.5);
units.grid?.rebuild?.(units.units.values());
run(3);
ok(after.alive && after.hp === after.maxHp, 'out after 30 s');
ok(policy.setpieces.busy === 0, 'no task is left running');

const total = deltas.slice(edits0).filter(d => d[3] === AIR).length;
ok(total < 2500, `bounded with what fell after (${total} cells)`);

// Every lane still leads the horde to line 2.
const post2 = policy.layout.lines.find(l => l.n === 2).post;
const field = new FlowField({ solid, blockAt: (a, b, c) => world.getBlock(a, b, c), structures: () => null }, 'infantry', { x0: 585, z0: 0, x1: 882, z1: 320 }, post2);
field.step(2e6);
for (const [name, x, z] of [['north', 846, 66], ['centre', 846, 157], ['south', 846, 252], ['post', 800, 160]]) {
  ok(field.cost[field.index(x, z)] < 1e8, `${name} still has a way to line 2`);
}

// Once per match.
ok(policy.lines.setFront(1) && policy.lines.forceLoss(), 'line 1 falls a second time');
run(0.3);
ok(fx('banner').filter(row => row[1] === 'setpiece:1').length === 1, 'the charge is spent');

console.log(`invasion setpiece-dornfeld-test: ${checks} checks OK (${killed}/28 killed, ${holes} crater voxels, ${total} incl. collapse, ${Math.round(burnt)} hp off a censer in 4 s)`);
process.exit(0);
