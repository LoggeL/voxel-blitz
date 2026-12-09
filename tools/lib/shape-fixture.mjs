// A small authored world with shaped cells (shared/world/voxel-shapes.js) for
// the shape tests of every layer: a template-backed DEFAULT_DIMENSIONS state on
// a flat stone floor with fine damage enabled. Player routes run along +x.

import { BEDROCK, GLASS, GROUND, PLANK, STONE } from '../../shared/world/blocks.js';
import { DEFAULT_DIMENSIONS } from '../../shared/world/dimensions.js';
import { rebuildHeights } from '../../shared/world/serialize.js';
import { createStateApi } from '../../shared/world/state.js';
import { shapeFromBoxes } from '../../shared/world/voxel-shapes.js';
import { getMapMeta } from '../../shared/worlddata.js';

/** First air layer above the floor: the feet height of a player on it. */
const FEET = GROUND + 1;

/**
 * Cell coordinates of the features. Rows span `z` (inclusive start, exclusive
 * end) and are meant to be approached along +x.
 */
export const SHAPE_FIXTURE = Object.freeze({
  feet: FEET,
  /** Quarter-block kerb (full cell footprint, 0.25 high). */
  curb: Object.freeze({ x: 20, y: FEET, z: [20, 28] }),
  /** One cell with four 0.25 steps rising along +x, then a full 1 m ledge. */
  stair: Object.freeze({ x: 30, y: FEET, z: [32, 40], ledge: [31, 38] }),
  /** A plain 1 m block: too high to walk up from the floor. */
  block: Object.freeze({ x: 20, y: FEET, z: [44, 52] }),
  /** 0.25 m stone wall in the cell's second quarter (x + 0.25 .. x + 0.5), two cells high. */
  wall: Object.freeze({ x: 40, y: [FEET, FEET + 2], z: [20, 28] }),
  /** A 0.5 m square peep hole (local y, z 0.25..0.75) in one wall cell. */
  hole: Object.freeze({ x: 40, y: FEET + 1, z: 24 }),
  /** Plank frame with a glass pane in the same cell, same plane as the wall. */
  window: Object.freeze({ x: 46, y: FEET + 1, z: 24 }),
  /** 0.75 m fence: two rails and a post per cell. */
  fence: Object.freeze({ x: 52, y: FEET, z: [20, 28] }),
});

const SPAWNS = [[8.5, 24.5], [8.5, 36.5], [8.5, 48.5], [8.5, 60.5], [60.5, 24.5], [60.5, 36.5]]
  .map(([x, z]) => Object.freeze({ x, y: FEET + 0.02, z }));

const SHAPES = Object.freeze({
  curb: shapeFromBoxes([[0, 0, 0, 4, 1, 4, STONE]]),
  stair: shapeFromBoxes([0, 1, 2, 3].map((step) => [step, 0, 0, step + 1, step + 1, 4, STONE])),
  wall: shapeFromBoxes([[1, 0, 0, 2, 4, 4, STONE]]),
  hole: shapeFromBoxes([[1, 0, 0, 2, 4, 4, STONE], [1, 1, 1, 2, 3, 3, 0]]),
  window: shapeFromBoxes([[1, 0, 0, 2, 4, 4, PLANK], [1, 1, 1, 2, 3, 3, GLASS]]),
  fence: shapeFromBoxes([[1, 0, 0, 2, 3, 1, PLANK], [1, 0, 1, 2, 1, 4, PLANK], [1, 2, 1, 2, 3, 4, PLANK]]),
});

function author(world) {
  const row = ([from, to], place) => { for (let z = from; z < to; z++) place(z); };
  const { curb, stair, block, wall, hole, window, fence } = SHAPE_FIXTURE;
  row(curb.z, (z) => world.setShape(curb.x, curb.y, z, SHAPES.curb));
  row(stair.z, (z) => {
    world.setShape(stair.x, stair.y, z, SHAPES.stair);
    for (let x = stair.ledge[0]; x < stair.ledge[1]; x++) world.setBlock(x, stair.y, z, STONE);
  });
  row(block.z, (z) => world.setBlock(block.x, block.y, z, STONE));
  row(wall.z, (z) => { for (let y = wall.y[0]; y < wall.y[1]; y++) world.setShape(wall.x, y, z, SHAPES.wall); });
  world.setShape(hole.x, hole.y, hole.z, SHAPES.hole);
  world.setShape(window.x, window.y, window.z, SHAPES.window);
  row(fence.z, (z) => world.setShape(fence.x, fence.y, z, SHAPES.fence));
}

/**
 * A fresh state (as createMapState gives one: template, divergence, map frames).
 * Its id stays 'foundry' so the wire accepts it as a DEFAULT_DIMENSIONS map.
 */
export function createShapeFixture() {
  const dimensions = DEFAULT_DIMENSIONS;
  const { sx, sy, sz } = dimensions;
  const blocks = new Uint8Array(sx * sy * sz);
  blocks.fill(STONE, 0, sx * sz * FEET);
  blocks.fill(BEDROCK, 0, sx * sz);
  const heights = new Int16Array(sx * sz);
  const draft = createStateApi(blocks, heights, null, 'foundry', null, dimensions);
  author(draft);
  rebuildHeights(blocks, heights, dimensions);
  const pool = () => SPAWNS.map((spawn) => ({ ...spawn }));
  const meta = Object.freeze({
    ...getMapMeta('foundry'),
    voxelShapes: Object.freeze({ damage: true }),
    ladders: [],
    sites: [],
    traps: [],
    landmarks: [],
    dummyPosts: [],
    spawns: { fun: pool(), tdm: { alpha: pool(), bravo: pool() }, snd: { attackers: pool(), defenders: pool() } },
  });
  return createStateApi(blocks.slice(), heights.slice(), meta.spawns.fun, 'foundry', meta, dimensions,
    blocks, new Map(draft.shapeEntries()));
}
