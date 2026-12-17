import { SX, SY, SZ } from './blocks.js';

export const DEFAULT_DIMENSIONS = Object.freeze({ sx: SX, sy: SY, sz: SZ });
export const LARGE_DIMENSIONS = Object.freeze({ sx: 192, sy: SY, sz: 144 });
/** Minecraft B5 stacks the Nether under the island and the lighthouse above it. */
export const TALL_DIMENSIONS = Object.freeze({ sx: SX, sy: 88, sz: SZ });
/** Leith Waterworld: the whole leisure centre and its foyer at 32 Source units per voxel. */
export const WATERWORLD_DIMENSIONS = Object.freeze({ sx: 200, sy: 36, sz: 188 });
/** Frontier v2: the 768 x 80 x 768 river valley (FRONTIER_PLAN.dimensions). */
export const FRONTIER_DIMENSIONS = Object.freeze({ sx: 768, sy: 80, sz: 768 });
/** Ironfjord: the 1024 x 112 x 1024 Nordic alpine glacial fjord battlefield. */
export const FJORD_DIMENSIONS = Object.freeze({ sx: 1024, sy: 112, sz: 1024 });
/** The Long Watch: the 1024 x 96 x 320 Invasion battlefield, five defence lines west to east. */
export const LONGWATCH_DIMENSIONS = Object.freeze({ sx: 1024, sy: 96, sz: 320 });
/** Ashfall: the Titanfall arena, a 224 x 176 m colony (shared/world/ashfall-layout.js). */
export const ASHFALL_DIMENSIONS = Object.freeze({ sx: 224, sy: SY, sz: 176 });
export const KNOWN_DIMENSIONS = Object.freeze([DEFAULT_DIMENSIONS, LARGE_DIMENSIONS, TALL_DIMENSIONS, WATERWORLD_DIMENSIONS, FRONTIER_DIMENSIONS, FJORD_DIMENSIONS, LONGWATCH_DIMENSIONS, ASHFALL_DIMENSIONS]);

/** Authored extents. Legacy maps keep their original voxel scale and footprint. */
export function getMapDimensions(mapId) {
  if (mapId === 'fjord') return FJORD_DIMENSIONS;
  if (mapId === 'longwatch') return LONGWATCH_DIMENSIONS;
  // Redrock Canyon shares Frontier's battlefield extents.
  if (mapId === 'frontier' || mapId === 'redrock') return FRONTIER_DIMENSIONS;
  if (mapId === 'harbor' || mapId === 'canyon' || mapId === 'causeway') return LARGE_DIMENSIONS;
  if (mapId === 'minecraft_b5') return TALL_DIMENSIONS;
  if (mapId === 'waterworld') return WATERWORLD_DIMENSIONS;
  if (mapId === 'ashfall') return ASHFALL_DIMENSIONS;
  return DEFAULT_DIMENSIONS;
}

export function worldDimensions(world) {
  return world?.dimensions || world?.meta?.dimensions || DEFAULT_DIMENSIONS;
}
