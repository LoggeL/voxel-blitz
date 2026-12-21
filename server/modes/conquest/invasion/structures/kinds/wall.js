// WALL: 4 x 3 m concrete on a brick plinth, pale coping, a firing slit and a buttress
// behind. Cracks below 66 %, is holed below 33 %, falls into a walkable heap at 0.
import { AIR } from '../../../../../../shared/world/blocks.js';
import { rubbleHeap, voxelKind, wallLook } from './_voxel.js';

/** How far below the anchor row rubble looks for ground: past the foundation and a crater. */
const MAX_DROP = 8;

/**
 * The foundation goes down with the wall, and the heap lies on whatever ground is left: kept
 * in place, fill over a dip is a step no unit climbs and rubble over a crater hangs in the air.
 */
function collapse(s, ctx) {
  rubbleHeap(s, ctx);
  const world = ctx.engine.world;
  for (let i = 0; i < s.cells.length; i++) {
    if (s.parts[i].level < 0) ctx.setBlock(...s.cells[i], AIR);
  }
  for (let i = 0; i < s.cells.length; i++) {
    if (s.parts[i].level !== 0) continue;
    const [x, y, z] = s.cells[i], id = world.getBlock(x, y, z);
    if (id === AIR || world.getBlock(x, y - 1, z) !== AIR) continue;
    ctx.setBlock(x, y, z, AIR);
    let low = y;
    while (low > y - MAX_DROP && world.getBlock(x, low - 1, z) === AIR) low--;
    if (world.getBlock(x, low - 1, z) === AIR || ctx.system.atCell(x, low, z) || ctx.system.bodyIn(x, low, z)) continue;
    ctx.setBlock(x, low, z, id);
    ctx.rubble?.(x, low, z);
  }
}

export default voxelKind('wall', { look: wallLook, collapse });
