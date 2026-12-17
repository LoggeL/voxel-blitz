// The Long Watch voxel generator: terrain columns from terrain.js, bridge
// decks, then every sector's paint() through the guarded api in paint.js.
// Generator code: never import worlddata.js or templates.js (import cycle).
import { AIR, BEDROCK, COBBLE_WALL, CONCRETE, DIRT, MC_COBBLE, MC_WATER, STONE } from '../blocks.js';
import { LONGWATCH_BRIDGES, LONGWATCH_DIMENSIONS, LONGWATCH_SECTORS, sectorAt } from './plan.js';
import { longwatchTerrain, LONGWATCH_CELL_KIND as KIND } from './terrain.js';
import { createPaintApi, longwatchGuard } from './paint.js';

/** Fill the terrain columns layer by layer (y/z/x order). */
export function fillLongwatchTerrain(blocks, dimensions, terrain) {
  const { sx: SX, sy: SY, sz: SZ } = dimensions, plane = SX * SZ;
  const { heights, ground, surface, kind, water } = terrain;
  let top = 0;
  for (let i = 0; i < plane; i++) top = Math.max(top, heights[i], water[i]);
  blocks.fill(AIR);
  for (let y = 0; y <= Math.min(SY - 1, top); y++) {
    const layer = y * plane;
    for (let i = 0; i < plane; i++) {
      const k = kind[i], h = k === KIND.BRIDGE ? ground[i] : heights[i];
      let m = AIR;
      if (y === 0) m = BEDROCK;
      else if (y < h - 3) m = STONE;
      else if (y < h) {
        if (k === KIND.CLIFF) { const x = i % SX, z = (i - x) / SX; m = sectorAt(x).rock?.(x, y, z) ?? STONE; }
        else m = DIRT;
      } else if (y === h) m = surface[i];
      else if (water[i] && y <= water[i]) m = MC_WATER;
      if (m !== AIR) blocks[layer + i] = m;
    }
  }
}

/** Decks of the plan's bridges: paved top, concrete soffit, piers every 10 m, a 1 m parapet. */
export function buildLongwatchBridges(blocks, dimensions, terrain) {
  const { sx: SX, sz: SZ } = dimensions, plane = SX * SZ;
  const put = (x, y, z, id) => { blocks[y * plane + z * SX + x] = id; };
  for (const b of LONGWATCH_BRIDGES) {
    for (let z = b.z0; z <= b.z1; z++) {
      for (let x = b.x0; x <= b.x1; x++) {
        const i = z * SX + x;
        if (terrain.kind[i] !== KIND.BRIDGE) continue;
        const bed = terrain.ground[i], edge = z === b.z0 || z === b.z1;
        put(x, b.deckY, z, MC_COBBLE);
        for (let y = b.deckY - 1; y >= Math.max(bed + 1, b.deckY - 2); y--) put(x, y, z, CONCRETE);
        const pier = ((x - b.x0) % 10 === 5) && z > b.z0 && z < b.z1;
        if (pier) for (let y = bed + 1; y < b.deckY; y++) put(x, y, z, STONE);
        if (edge) put(x, b.deckY + 1, z, COBBLE_WALL);
      }
    }
  }
}

/** Fill `blocks` (y/z/x) with the complete Long Watch world. */
export function generateLongwatchInto(world, blocks, heights) {
  const dimensions = world?.dimensions ?? LONGWATCH_DIMENSIONS;
  const terrain = longwatchTerrain();
  fillLongwatchTerrain(blocks, dimensions, terrain);
  buildLongwatchBridges(blocks, dimensions, terrain);
  const guard = longwatchGuard(dimensions);
  for (const sector of LONGWATCH_SECTORS) sector.paint(createPaintApi({ blocks, dimensions, terrain, sector, guard }));
  if (heights) heights.set(terrain.heights);
  return terrain;
}
