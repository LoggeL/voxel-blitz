// The shortcuts of Invasion's server tick give the plain answers: floor searches over whole columns, flow fields
// that end past the entries, the bots' graph taken up a few cells per tick, and the pads of a new front served in turn.
//   node tools/invasion/tick-cost-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { createMapState, getMapMeta } from '../../shared/worlddata.js';
import { attachBots } from '../../server/bots.js';
import { SurfaceNav } from '../../server/bot-surface-nav.js';
import { FlowField, findFloor } from '../../server/modes/conquest/invasion/units/nav.js';

const world = createMapState('longwatch'), { sx, sy, sz } = world.dimensions;
const plain = (x, y, z) => world.getBlock.solidVoxel(x, y, z);
const solid = Object.assign((x, y, z) => plain(x, y, z), { columns: () => world.getBlock.solidColumns() });
let seed = 7;
const roll = n => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };

// Columns stay current through edits, and off the map.
for (let i = 0; i < 60000; i++) {
  if (i % 5 === 0) world.setBlock(roll(sx), roll(sy), roll(sz), roll(3) ? 0 : 3);
  const x = roll(sx + 16) - 8, z = roll(sz + 16) - 8, ref = (world.heightAt(x, z) | 0) + roll(16) - 10, up = roll(15), down = roll(13), clear = 1 + roll(4);
  assert.equal(findFloor(solid, x, z, ref, up, down, clear), findFloor(plain, x, z, ref, up, down, clear), `floor of ${x},${z} from ${ref}`);
}

// A field with entries to cover holds what the full one holds, up to its end, and goes on from there when asked to.
const deps = { solid, blockAt: (x, y, z) => world.getBlock(x, y, z), structures: () => null }, region = { x0: 412, z0: 0, x1: 815, z1: sz };
const goal = { x: 497, y: world.heightAt(497, 160), z: 160, radius: 12 }, entries = [{ x: 564, z: 46 }, { x: 640, z: 156 }, { x: 563, z: 287 }];
const full = new FlowField(deps, 'infantry', region, goal), short = new FlowField(deps, 'infantry', region, goal, entries);
while (!full.step(1e6));
const slow = new FlowField({ ...deps, solid: plain }, 'infantry', region, goal);
while (!slow.step(1e6));
assert.ok(slow.cost.every((cost, id) => cost === full.cost[id] && slow.height[id] === full.height[id]), 'with or without the columns');
while (!short.step(700));
assert.ok(!short.done && short.cells < full.cells * 0.7, `the short field ends early (${short.cells} of ${full.cells} cells)`);
for (const { x, z } of entries) assert.ok(short.beside(short.index(x, z)), `the entry at ${x},${z} is covered`);
const same = () => short.closed.forEach((closed, id) => { if (closed) assert.ok(short.cost[id] === full.cost[id] && short.height[id] === full.height[id], `cell ${id}`); });
same();
const beyond = full.closed.findIndex((closed, id) => closed && short.cost[id] >= 1e9 && !short.beside(id) && full.x0 + id % full.w * 2 > 780), at = full.centre(beyond);
assert.equal(short.next(at[0], full.height[beyond], at[1]), null, 'no way from beyond its end');
assert.ok(short.short, 'a body beyond the end asks for the rest');
short.limit = Infinity;
while (!short.step(700));
assert.equal(short.cells, full.cells);
same();

// Craters taken up in slices leave the same graph as all at once.
const slices = new SurfaceNav(world), once = new SurfaceNav(world), columns = new Set();
for (let i = 0; i < 40; i++) {
  const cx = 430 + roll(300), cz = 20 + roll(280), top = world.heightAt(cx, cz) | 0;
  for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) for (let y = top - 2; y <= top + 3; y++) world.setBlock(cx + dx, y, cz + dz, 0);
  for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) columns.add(cx + dx + (cz + dz) * sx);
}
once.applyChanges(columns);
slices.queueChanges(columns);
let steps = 0;
while (slices.queued.size) { slices.applyQueued(20); steps++; }
assert.ok(steps > 5, 'the slices take several ticks');
for (const key of ['flags', 'height', 'edges']) assert.deepEqual(slices[key], once[key], `graph ${key}`);

// A new front sets its hulls down one per tick; a hull that waits is not on the wire, least of all as a wreck.
let rows = [];
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta: getMapMeta('longwatch'), world: createMapState('longwatch'), broadcast: s => { rows = s.vehicles ?? []; } });
attachBots(game, 1);
for (let i = 0; i < 30; i++) game.step(1000 / 60);
const standing = () => [...game.vehicles.vehicles.values()].filter(v => v.hp > 0).length;
game.mode.policy.waves.jump(9, game.now);
game.mode.policy.lines.setFront(2);
let before = standing(), set = 0;
for (let i = 0; i < 60; i++) {
  game.step(1000 / 60);
  const now = standing();
  assert.ok(now - before <= 1, 'one hull per tick');
  set += Math.max(0, now - before);
  before = now;
  assert.equal(rows.filter(r => !(r.hp > 0)).length, 0, 'no wreck of a hull that never stood');
}
assert.ok(set >= 3, `the pads of the new front are served within a second (${set})`);
console.log(`invasion tick cost: ok (${set} pads in turn, field ${short.cells} cells, graph in ${steps} slices)`);
process.exit(0);
