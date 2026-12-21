// Material classes of the Invasion destruction modules: what is ground, what is masonry, what a hull flattens.
import {
  AIR, ASPHALT, BAILEY_EARTH, BAILEY_GRAVEL, BAILEY_STRAW, BAILEY_TURF, BIRCH_LOG, BRICK, MC_COBBLE, COBBLE_WALL, CONCRETE, DIRT, DRY_GRASS, DUST_CRATE, DUST_WOOD, FIELD_WHEAT,
  GRASS, GRAVEL, LEAVES, MC_LEAVES, MC_LOG, MEADOW, METAL, MUD, PALE, PINE_LEAVES, PINE_NEEDLES, PLANK, SAND,
  SCORCHED_EARTH, STRUCTURE_GROUND, TIMBER, WHITE_PLASTER, WOOD, isSolidBlock,
} from '../../../../../shared/world/blocks.js';

export const FOLIAGE = new Set([LEAVES, PINE_LEAVES, MC_LEAVES]);
export const TRUNK = new Set([WOOD, BIRCH_LOG, MC_LOG]);
export const FENCE = new Set([WOOD, BIRCH_LOG, PLANK, TIMBER, DUST_WOOD, DUST_CRATE]);
export const LOW_WALL = new Set([COBBLE_WALL, BRICK, PALE, WHITE_PLASTER]);
/** Dams, bunkers and steel: no hull drives through these. */
export const HARD_MASONRY = new Set([CONCRETE, METAL]);
export const SOIL = new Set([GRASS, DIRT, SAND, MEADOW, DRY_GRASS, FIELD_WHEAT, MUD, GRAVEL, PINE_NEEDLES]);
export const DIGGABLE = new Set([...SOIL, SCORCHED_EARTH]);
/** Yard and road surfaces: ground to this module, or every house on a street would be one building. */
const PAVED = new Set([ASPHALT, MC_COBBLE, BAILEY_TURF, BAILEY_STRAW, BAILEY_EARTH, BAILEY_GRAVEL]);
/** Blast keys that move no earth and break no stone. */
export const SOFT_BLAST = /pulse|bubble|smoke|flash|sensor|molotov|bolt|arc|flame|bell/i;

export const solid = id => id !== AIR && isSolidBlock(id);
export const isGround = id => solid(id) && (STRUCTURE_GROUND.has(id) || PAVED.has(id));
export const isBuilding = id => solid(id) && !STRUCTURE_GROUND.has(id) && !PAVED.has(id) && !FOLIAGE.has(id);
/** Masonry and timber a heavy hull drives through. */
export const isRammable = id => isBuilding(id) && !HARD_MASONRY.has(id) && !TRUNK.has(id);
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const colKey = (x, z) => x + z * 4096;
export const round1 = n => Math.round(n * 10) / 10;
