// Simulation on shaped cells (server/sim/voxel-damage.js and its callers): fine
// damage carves, holes pass rays, glass, collapse, blast fringe, restore,
// hazards, mines and rubble on detail cells, the bot hop probe, and worlds
// without shapes keeping their old behaviour.
import assert from 'node:assert/strict';
import { createShapeFixture, SHAPE_FIXTURE as F } from './lib/shape-fixture.mjs';
import { GameEngine } from '../server/game.js';
import { PlayerEntity } from '../server/sim/player.js';
import { damageBlock, destroyBlockDirect, resolveWeaponIntent } from '../server/sim/combat.js';
import { solidPoint } from '../server/sim/voxel-damage.js';
import { canHopObstacle } from '../server/bot-locomotion.js';
import { placeClaymore } from '../shared/claymore-rules.js';
import { freshGrenadeLoadout } from '../shared/grenade-rules.js';
import { raycastVoxels } from '../shared/raycast.js';
import { WEAPONS } from '../shared/combatmath.js';
import { getMapMeta } from '../shared/worlddata.js';
import { createStateApi } from '../shared/world/state.js';
import { AIR, BLOCK_HP, GLASS, MC_WATER, PLANK, STONE } from '../shared/world/blocks.js';
import { shapeFromBoxes } from '../shared/world/voxel-shapes.js';

const FEET = F.feet;
const fresh = () => {
  const world = createShapeFixture();
  const engine = new GameEngine({ world, mapMeta: world.meta });
  return { world, engine, ctx: engine.contexts.combat, projectiles: engine.contexts.projectiles };
};
const keyOf = (x, y, z) => `${x},${y},${z}`;
/** Does a level ray along +x from x = 39 cross the wall at x = 40? */
const passes = (engine, y, z) => !raycastVoxels(engine.solidAt, 39.2, y, z, 1, 0, 0, 2);

// A long-lived bot holds the predicate even when the map or reader changes.
// The fast reader must see fresh edits and give way to a custom block filter.
{
  const { world, engine } = fresh();
  const solidAt = engine.solidAt;
  const cell = [F.wall.x, FEET, 22];
  const cast = () => raycastVoxels(solidAt, 39.2, FEET + 0.625, 22.625, 1, 0, 0, 2);
  const intact = cast();
  assert.ok(intact?.sub);
  world.setBlock(...cell, MC_WATER);
  assert.equal(cast(), null, 'non-solid replacement is visible on the next cast');
  world.setBlock(...cell, STONE);
  assert.equal(cast().x, F.wall.x);
  const original = world.getBlock;
  world.getBlock = () => AIR;
  assert.equal(cast(), null, 'a replacement reader suppresses the original wall');
  world.getBlock = original;
  assert.equal(cast().x, F.wall.x);
  engine.world = createShapeFixture();
  assert.deepEqual(cast(), intact, 'the new map supplies both the block and its shape');
  engine.world.setBlock(...cell, AIR);
  assert.equal(cast(), null);
}

// A bullet carves the struck sub-voxel per 1/16 of the cell's HP (thin wall:
// BLOCK_HP x 0.25 authored fill = 80), and the hole lets a ray through.
{
  const { world, engine, ctx } = fresh();
  const cell = [F.wall.x, FEET, 22];
  const template = world.shapeAt(...cell);
  const [y, z] = [FEET + 2.5 / 4, 22 + 2.5 / 4];
  const impact = (sy, sz) => ({ sub: [1, sy, sz], mat: STONE, d: [1, 0, 0] });
  assert.equal(passes(engine, y, z), false);
  damageBlock(...cell, STONE, 5.5, ctx, 'a', impact(2, 2));
  assert.equal(world.shapeAt(...cell).count, 15);
  assert.equal(passes(engine, y, z), true, 'the carved sub-voxel is a real hole');
  assert.equal(engine.blockHp.get(keyOf(...cell)), 80 - 5.5);
  assert.equal(engine.blockDamage.size, 0, 'no erosion row on a fine-damage map');
  assert.equal(engine.tickBlocks.at(-1).s, world.shapeAt(...cell).code);
  assert.ok(engine.tickEvents.some(e => e.kind === 'blockDamage' && e.from === STONE));

  // Fewer than a quarter of the authored voxels left: the whole cell goes.
  let hits = 1;
  for (const [sy, sz] of [0, 1, 2, 3].flatMap(a => [0, 1, 2, 3].map(b => [a, b]))) {
    if (world.getBlock(...cell) === AIR) break;
    if (sy === 2 && sz === 2) continue;
    damageBlock(...cell, STONE, 5, ctx, 'a', impact(sy, sz));
    hits++;
  }
  assert.equal(world.getBlock(...cell), AIR);
  assert.equal(hits, 13, '16 authored voxels: destroyed when only 3 would remain');
  assert.equal(engine.blockHp.has(keyOf(...cell)), false);
  engine.restoreWorld();
  assert.equal(world.shapeAt(...cell), template);
}

// Glass in a framed cell has its own HP; it shatters and the frame stays.
{
  const { world, engine, ctx } = fresh();
  const cell = [F.window.x, F.window.y, F.window.z];
  const pane = { sub: [1, 1, 1], mat: GLASS, d: [1, 0, 0] };
  damageBlock(...cell, PLANK, 4, ctx, 'a', pane);
  assert.equal(engine.blockGlass.get(keyOf(...cell)), 4);
  assert.equal(engine.blockHp.has(keyOf(...cell)), false, 'the frame keeps its HP');
  damageBlock(...cell, PLANK, 4, ctx, 'a', pane);
  assert.equal(world.shapeAt(...cell).count, 12, 'frame left, pane gone');
  assert.equal(world.getBlock(...cell), PLANK);
  assert.equal(passes({ solidAt: engine.solidAt }, F.window.y + 0.5, F.window.z + 0.5), true);
}

// A pickaxe swing takes the half-cell cube at the contact.
{
  const { world, engine, ctx } = fresh();
  const miner = { id: 'm', x: 20.5, z: 53.5, eyeY: FEET + 0.6, yaw: 0, pitch: 0, def: WEAPONS.knife, weapon: 9,
    cooldown: 0, deployT: 0, input: { wantFire: true }, shotSeq: 0, state: 'alive', mag: [], reserve: [] };
  resolveWeaponIntent(miner, 0.5, ctx);
  assert.equal(world.shapeAt(F.block.x, FEET, 51).count, 56);
  assert.equal(engine.blockMining.get(keyOf(F.block.x, FEET, 51)), 1);
}

// A blast destroys whole cells as before, then carves the ring around them.
{
  const { world, engine, projectiles } = fresh();
  const origin = [F.block.x - 2.2, FEET + 0.6, 48.5];
  const rules = { terrainRadius: 3.9, terrainPower: 165, maxDestroyedBlocks: 130 };
  const authored = new Set([...world.shapeEntries()].map(([i]) => i));
  engine.projectiles._destroyTerrain(origin, rules, projectiles, 'a');
  assert.ok(engine.tickEvents.some(e => e.kind === 'block' && e.v === AIR), 'cells near the blast are destroyed');
  const carved = [...world.shapeEntries()].filter(([i]) => !authored.has(i));
  assert.ok(carved.length > 0 && carved.length <= 48, `the fringe leaves partly carved cells (${carved.length})`);
  assert.ok(engine.tickBlocks.some(row => row.s), 'carved cells travel as shape deltas');
}

// A pressure ring chips the recessed face, a quarter metre inside this cell.
{
  const { world, engine, projectiles } = fresh();
  const owner = { id: 'p', state: 'alive', x: F.wall.x - 1, eyeY: FEET + 0.5, z: 24.5 };
  const ring = engine.projectiles.launchQuarry(owner, projectiles, [1, 0, 0]);
  engine.projectiles.step(1 / 30, projectiles);
  const contact = engine.tickEvents.find(e => e.kind === 'projectileExplode' && e.pid === ring.id);
  assert.equal(contact?.x, F.wall.x + 0.25);
  assert.ok(world.shapeAt(F.wall.x, FEET, 24).count < 16);
}

// Hazards and gadgets on detail cells.
{
  const { world, engine, projectiles } = fresh();
  const field = engine.projectiles.fire.ignite({ id: 'curb', x: F.curb.x + 0.5, y: FEET + 0.26, z: 24.5,
    ownerId: '', chaosLevel: 0 }, projectiles);
  assert.ok(field, 'a bottle breaking on a curb lights it');
  assert.ok(Math.abs(field.y - (FEET + 0.29)) < 1e-9);

  const aim = (x) => ({ x, eyeY: FEET + 0.6, z: 23.5, dir: { x: 1, y: 0, z: 0 } });
  assert.equal(placeClaymore(aim(F.wall.x - 1), engine.solidAt), null, 'no claymore on a detail cell');
  assert.ok(placeClaymore({ ...aim(F.block.x - 1), z: 47.5, eyeY: FEET + 0.5 }, engine.solidAt));

  // Hugging a 0.25 wall: the release point would be behind it.
  const thrower = new PlayerEntity('t', 'T', { x: F.wall.x + 0.25 - 0.32, y: FEET, z: 22.5 });
  thrower.yaw = -Math.PI / 2;
  thrower.pitch = 0;
  thrower.grenades = freshGrenadeLoadout();
  const grenade = engine.projectiles.throw(thrower, projectiles, 0.6, 0);
  assert.ok(grenade.x < F.wall.x + 0.25);
  for (let i = 0; i < 30; i++) engine.projectiles.step(1 / 60, projectiles);
  assert.ok(grenade.x < F.wall.x + 0.25, `grenade stays on the thrower's side (${grenade.x})`);

  // Projectiles still count fluids as solid, walking does not.
  const water = { getBlock: (x, y) => (y <= 5 ? MC_WATER : AIR), solidAt: () => false };
  assert.equal(solidPoint(water, 0.5, 5.5, 0.5), true);
  assert.equal(solidPoint(water, 0.5, 6.5, 0.5), false);
  assert.equal(world.matchesTemplate(), true, 'nothing above changed the map');
}

// Collapsed structures leave low shaped rubble on a fine-damage map.
{
  const { world, engine, ctx } = fresh();
  for (let y = FEET; y < FEET + 4; y++) world.setBlock(72, y, 72, PLANK);
  for (let x = 70; x <= 74; x++) for (let z = 70; z <= 74; z++) world.setBlock(x, FEET + 4, z, PLANK);
  for (let i = 0; i < 120; i++) engine.step();
  destroyBlockDirect(72, FEET + 1, 72, null, ctx, null);
  for (let i = 0; i < 600; i++) engine.step();
  assert.ok(engine.structure.stats.rubble > 0, 'the platform came down');
  let piles = 0;
  for (let y = FEET; y < FEET + 4; y++) for (let x = 66; x <= 78; x++) for (let z = 66; z <= 78; z++) {
    const shape = world.shapeAt(x, y, z);
    if (!shape) continue;
    assert.ok(shape.material === PLANK && shape.fill <= 0.5, `rubble at ${x},${y},${z} is a low pile`);
    piles++;
  }
  assert.equal(piles, engine.structure.stats.rubble);
}

// Bots walk up curbs and stairs and still jump at a 1 m block.
{
  const { engine } = fresh();
  const input = { yaw: -Math.PI / 2, keys: { f: true } };
  const body = (x, z) => ({ x, y: FEET, z, yaw: input.yaw, height: 1.8, grounded: true });
  assert.equal(canHopObstacle(engine.solidAt, body(F.curb.x - 0.6, 24.5), input), false);
  assert.equal(canHopObstacle(engine.solidAt, body(F.stair.x - 0.6, 36.5), input), false);
  assert.equal(canHopObstacle(engine.solidAt, body(F.block.x - 0.6, 48.5), input), true);
}

// A custom map that did not opt in still gets whole-cell damage with its erosion row.
{
  const { voxelShapes, ...meta } = getMapMeta('foundry');
  const { sx, sy, sz } = meta.dimensions;
  const world = createStateApi(new Uint8Array(sx * sy * sz), new Int16Array(sx * sz), meta.spawns.fun, meta.id, meta);
  const engine = new GameEngine({ world, mapMeta: world.meta });
  assert.equal(world.fineDamage, false);
  world.setBlock(30, 20, 30, STONE);
  damageBlock(30, 20, 30, STONE, 40, engine.contexts.combat, 'a');
  assert.equal(world.hasShapes, false);
  assert.equal(engine.blockHp.get('30,20,30'), BLOCK_HP[STONE] - 40);
  assert.equal(engine.blockDamage.get('30,20,30').progress, 40 / BLOCK_HP[STONE]);
}

// Authored shaped cells on balanced maps: substantial walls (fill >= 0.375)
// widen into connected craters scaled to authored count; thin rails stay exact.
{
  const { world, engine, ctx } = fresh();
  const thick = [30, FEET, 30], thin = [30, FEET, 34];
  // Thick 3x4x4 (48/64 = 0.75) wall vs thin 1x4x4 (16/64 = 0.25) slat.
  const thickShape = shapeFromBoxes([[0, 0, 0, 3, 4, 4, STONE]]);
  const thinShape = shapeFromBoxes([[0, 0, 0, 1, 4, 4, STONE]]);
  world.setBlock(...thick, STONE);
  world.setShape(...thick, thickShape);
  world.setBlock(...thin, STONE);
  world.setShape(...thin, thinShape);
  const templates = new Map([[thick.join(), thickShape], [thin.join(), thinShape]]);
  const balancedCtx = { ...ctx, preserveCellBalance: true, templateShape: (x, y, z) => templates.get(`${x},${y},${z}`) ?? null };
  const hp = BLOCK_HP[STONE];

  // Single 85% hit on thick authored wall widens beyond the 3-voxel ray path (~60% carved).
  damageBlock(...thick, STONE, hp * 0.85, balancedCtx, 'a', { sub: [0, 1, 1], mat: STONE, d: [1, 0, 0] });
  const thickNow = world.shapeAt(...thick);
  assert.ok(thickNow && thickNow.count >= Math.ceil(48 * 0.25) && thickNow.count <= 20,
    `thick authored wall should widen at 85% HP (left ${thickNow?.count}/48)`);
  assert.equal(engine.blockHp.get(thick.join()), hp * 0.15);

  // Same 85% hit on thin 16-voxel slat keeps the exact 1-voxel ray cut (no widening).
  damageBlock(...thin, STONE, hp * 0.85, balancedCtx, 'a', { sub: [0, 1, 1], mat: STONE, d: [1, 0, 0] });
  assert.equal(world.shapeAt(...thin).count, 15, 'thin authored slat keeps exact ray cut');
}

console.log('voxel damage test: ok');
