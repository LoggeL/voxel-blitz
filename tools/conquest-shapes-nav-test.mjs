// Bots on shaped cells (server/bot-locomotion.js, bot-unstick.js, bot-cover.js):
// the hop probe finds part-height ledges and thin walls against the body, carved
// flights are walked, a body in the carved part of a cell still gets a pit escape,
// cover rays pass the gaps. Whole-cell worlds answer as before.
import assert from 'node:assert/strict';
import { createShapeFixture, SHAPE_FIXTURE as F } from './lib/shape-fixture.mjs';
import { STONE } from '../shared/world/blocks.js';
import { shapeFromBoxes } from '../shared/world/voxel-shapes.js';
import { GameEngine } from '../server/game.js';
import { PlayerEntity } from '../server/sim/player.js';
import { stepMovement } from '../server/sim/movement.js';
import { canHopObstacle } from '../server/bot-locomotion.js';
import { pitEscape } from '../server/bot-unstick.js';
import { CoverIndex } from '../server/bot-cover.js';
import { attachBots } from '../server/bots.js';

const FEET = F.feet;
const EAST = -Math.PI / 2;
// Free floor of the fixture: rows along z, approached along +x from the west.
const ROW = Object.freeze({ z: [68, 78], at: 72.5, x: 61 });

const boxes = (...list) => shapeFromBoxes(list.map((box) => [...box, STONE]));
const ledge = (quarters) => boxes([0, 0, 0, 4, quarters, 4]);
const thinWall = boxes([1, 0, 0, 2, 4, 4]);
const quarterTreads = boxes(...[0, 1, 2, 3].map((i) => [i, 0, 0, i + 1, i + 1, 4]));
const halfTreads = boxes([0, 0, 0, 2, 2, 4], [2, 0, 0, 4, 4, 4]);

/** Fill one cell column of the row: a Shape, or a whole block for null. */
function put(world, x, y, shape = null) {
  for (let z = ROW.z[0]; z < ROW.z[1]; z++) {
    if (shape) world.setShape(x, y, z, shape);
    else world.setBlock(x, y, z, STONE);
  }
}

/** Walk a bot body east with the live movement step, jumping when the hop probe says so. */
function drive(author, { from = 58.5, to = 65 } = {}) {
  const world = createShapeFixture();
  author(world);
  const engine = new GameEngine({ world, mapMeta: world.meta });
  const start = { x: from, y: FEET, z: ROW.at };
  const p = Object.assign(new PlayerEntity('bot', 'Bot', start, true), start, { grounded: true, deployT: 0 });
  p.input = { yaw: EAST, pitch: 0, keys: { f: true } };
  const ctx = { solidAt: engine.solidAt, fluidAt: null, mapMeta: world.meta, now: 0, onFall: () => assert.fail('fell') };
  let jumps = 0, cooldown = 0;
  for (let i = 0; i < 300 && p.x < to; i++) {
    ctx.now += 1000 / 60;
    p.input.keys.jump = p.grounded && ctx.now >= cooldown && canHopObstacle(engine.solidAt, p, p.input);
    if (p.input.keys.jump) { cooldown = ctx.now + 650; jumps++; }
    stepMovement(p, 1 / 60, ctx);
  }
  return { passed: p.x >= to, rise: p.y - FEET, jumps };
}

// Ledges: up to half a metre is walked, higher ones are hopped, whole or part cell.
for (const [quarters, jumps] of [[1, 0], [2, 0], [3, 1], [4, 1]]) {
  const run = drive((world) => { for (let x = ROW.x; x < 70; x++) put(world, x, FEET, quarters < 4 ? ledge(quarters) : null); });
  assert.deepEqual([run.passed, run.jumps], [true, jumps], `${quarters / 4} m ledge`);
  assert.ok(Math.abs(run.rise - quarters / 4) < 0.01, `${quarters / 4} m ledge: stands on top, ${run.rise}`);
}

// A 0.25 m thin, 1 m high wall: from contact, close and a step away. One above grabbing
// height (2.05 m, the ledge grab) is neither hopped nor passed.
for (const gap of [0.001, 0.2, 0.4, 2]) {
  const run = drive((world) => put(world, ROW.x, FEET, thinWall), { from: ROW.x + 0.25 - 0.32 - gap });
  assert.deepEqual([run.passed, run.jumps], [true, 1], `thin wall, gap ${gap}`);
}
{
  const run = drive((world) => { for (let y = FEET; y < FEET + 3; y++) put(world, ROW.x, y, thinWall); });
  assert.deepEqual([run.passed, run.jumps], [false, 0], 'a 3 m thin wall');
}

// Two-metre flights of 0.25 and 0.5 m treads are walked without a single jump.
for (const [name, treads] of [['0.25 m treads', quarterTreads], ['0.5 m treads', halfTreads]]) {
  const run = drive((world) => {
    put(world, ROW.x, FEET, treads);
    put(world, ROW.x + 1, FEET);
    put(world, ROW.x + 1, FEET + 1, treads);
    for (let x = ROW.x + 2; x < 70; x++) { put(world, x, FEET); put(world, x, FEET + 1); }
  });
  assert.deepEqual([run.passed, run.jumps], [true, 0], name);
  assert.ok(Math.abs(run.rise - 2) < 0.01, `${name}: on the landing, ${run.rise}`);
}

/** A solidity function over a flat floor (top y = 10) with listed cells: shape or null (whole). */
function scene(cells, shaped) {
  const map = new Map(cells.map(([x, y, z, shape]) => [`${x},${y},${z}`, shape ?? null]));
  const solid = (x, y, z) => y < 10 || map.has(`${x},${y},${z}`);
  if (shaped) {
    solid.shapeAt = (x, y, z) => map.get(`${x},${y},${z}`) ?? null;
    solid.hasShapes = () => true;
  }
  return solid;
}

// Whole cells: the same answers with and without the fine path.
for (const [name, cells, expected] of [
  ['open floor', [], false],
  ['1 m block', [[1, 10, 0]], true],
  ['2 m wall (ledge grab)', [[1, 10, 0], [1, 11, 0]], true],
  ['3 m wall', [[1, 10, 0], [1, 11, 0], [1, 12, 0]], false],
  ['block under a low ceiling', [[1, 10, 0], [0, 13, 0]], false],
  ['block under a high ceiling', [[1, 10, 0], [0, 14, 0]], true],
  ['block out of reach', [[2, 10, 0]], false],
]) {
  for (const shaped of [false, true]) {
    assert.equal(canHopObstacle(scene(cells, shaped), { x: 0.5, y: 10, z: 0.5 }, { yaw: EAST, keys: { f: true } }),
      expected, `${name}${shaped ? ' (fine path)' : ''}`);
  }
}

// Pit escape: a body on a half-height part is not embedded in that cell.
{
  const ring = [];
  for (let x = -1; x <= 3; x++) {
    for (let z = -1; z <= 3; z++) if (x === -1 || x === 3 || z === -1 || z === 3) ring.push([x, 10, z], [x, 11, z]);
  }
  const nav = { startNode: () => 0, nodeAt: () => 0, height: [12], component: [0] };
  assert.equal(pitEscape(nav, scene(ring, true), { x: 1.5, y: 10, z: 1.5 })?.to.y, 12, 'from the pit floor');
  const slab = scene([...ring, [1, 10, 1, ledge(2)]], true);
  assert.equal(pitEscape(nav, slab, { x: 1.5, y: 10.5, z: 1.5 })?.to.y, 12, 'from a half step inside its cell');

  // A trench whose only low rim lies beyond a thin 1 m wall in the body's own cell: no way through it.
  const trench = [[3, 10, 0], [3, 11, 0]];
  for (const y of [10, 11, 12]) trench.push([-1, y, 0], ...[0, 1, 2].flatMap((x) => [[x, y, -1], [x, y, 1]]));
  const body = { x: 0.4, y: 10, z: 0.5 };
  assert.ok(pitEscape(nav, scene(trench, true), body), 'the open trench has a way out');
  assert.equal(pitEscape(nav, scene([...trench, [0, 10, 0, boxes([3, 0, 0, 4, 4, 4])]], true), body), null,
    'no escape through the wall in the cell');
}

// Following an escape: a carved tread is walked, a whole block step still hopped.
{
  for (const [name, cell, jump] of [['carved treads', [1, 10, 0, quarterTreads], false], ['block step', [1, 10, 0], true]]) {
    const solidAt = scene([cell, [2, 10, 0]], true);
    const br = { aim: { steer: (axis, current, target) => target },
      escape: { until: 1000, to: { y: 14 }, yaw: EAST, path: [{ x: 1.5, y: 11, z: 0.5 }, { x: 2.5, y: 11, z: 0.5 }] } };
    const p = { x: 0.5, y: 10, z: 0.5, yaw: EAST, grounded: true };
    const inp = { yaw: EAST, keys: {} };
    const { followEscape } = attachBots(new GameEngine({ world: createShapeFixture() }), 0);
    assert.equal(followEscape.call({ solidAt }, br, p, inp, 0, 6, 1 / 30), true);
    assert.equal(inp.keys.jump, jump, name);
  }
}

// Cover rays pass holes and the gaps of a fence, and stop at its rails and thin walls.
{
  const cover = new CoverIndex(new GameEngine({ world: createShapeFixture() }));
  const hole = (dy) => cover.ray([37.5, F.hole.y + dy, F.hole.z + 0.5], [44.5, F.hole.y + dy, F.hole.z + 0.5]);
  assert.deepEqual([hole(0.5), hole(0.1)], [false, true], 'peep hole and wall');
  const fence = (dy) => cover.ray([50.5, F.fence.y + dy, F.fence.z[0] + 2.5], [54.5, F.fence.y + dy, F.fence.z[0] + 2.5]);
  assert.deepEqual([fence(1.0), fence(0.6), fence(0.35)], [false, true, false], 'over, on and between the rails');
}

console.log('conquest shapes nav: ok');
