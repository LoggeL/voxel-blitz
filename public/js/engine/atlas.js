// Procedural block-texture atlas: 256x256 canvas, 16x16 grid of 16px tiles.
// Every pixel is a pure function of its tile-local coordinates driven by
// integer-hash wobble (no Math.random anywhere) so the sheet is bit-identical
// on every boot and fully testable headless without a canvas.

import * as THREE from '../vendor/three.module.js';
import { DETAIL_PX, MACRO_PX, paintDetailLayers, paintMacroNoise } from './terrain-detail.js';
import {
  AIR, BEDROCK, GRASS, DIRT, STONE, SAND, WOOD, LEAVES,
  CONCRETE, METAL, ACCENT, PLANK, GLASS, PALE, RUST, BRICK,
  YELLOW_SIDING, TEAL_SIDING, ASPHALT, ROOF, BUS_YELLOW, TRUCK_RED,
  DUST_SANDSTONE, DUST_PLASTER, DUST_ROCK, DUST_FLOOR,
  DUST_TRIM, DUST_TILE, DUST_CRATE, DUST_WOOD,
  MC_GRASS, MC_DIRT, MC_STONE, MC_COBBLE, MC_MOSSY, MC_SAND, MC_GRAVEL, MC_CLAY,
  MC_LOG, MC_LEAVES, MC_PLANKS, MC_GLASS, MC_BRICK, MC_BOOKSHELF, MC_WOOL_WHITE,
  MC_WOOL_RED, MC_IRON, MC_GOLD, MC_DIAMOND, MC_DIAMOND_ORE, MC_COAL_ORE,
  MC_OBSIDIAN, MC_NETHERRACK, MC_GLOWSTONE, MC_CLOUD, MC_CACTUS, MC_CHEST,
  MC_FURNACE, MC_CRAFTING, MC_TNT, MC_WATER, MC_LAVA, MC_PORTAL, MC_GHOST_SOLID,
  POOL_TILE_BLUE, POOL_TILE_WHITE, POOL_FLOOR, SLIDE_BLUE, SLIDE_YELLOW, POOL_PANEL,
  BARRICADE,
  BB_SAND, BB_CORAL, BB_PINEAPPLE, BB_PINE_LEAF, BB_KELP, BB_MOAI, BB_ROCK, BB_HULL, BB_CHUM, BB_ROAD,
} from '../../../shared/world/blocks.js';
import {
  MEADOW, DRY_GRASS, FIELD_WHEAT, MUD, SCORCHED_EARTH, GRAVEL, PINE_NEEDLES, PINE_LEAVES,
  BIRCH_LOG, WHITE_PLASTER, TERRACOTTA_ROOF, COBBLE_WALL, TIMBER, CORRUGATED_STEEL, SOOT_BRICK, MOLTEN,
  BAILEY_TURF, BAILEY_STRAW, BAILEY_EARTH, BAILEY_GRAVEL, GROUND, ROOFLIGHT,
} from '../../../shared/world/blocks.js';

export const ATLAS_SIZE = 256;
export const TILE_PX = 16;
export const GRID = ATLAS_SIZE / TILE_PX;

/** Stable slot indices on the sheet. Face maps elsewhere reference these names. */
export const TILE = {
  YELLOW_SIDING: 17, TEAL_SIDING: 18, ASPHALT: 19, ROOF: 20, BUS_YELLOW: 21, TRUCK_RED: 22,
  BEDROCK: 31,
  AIR_DEBUG: 0, GRASS_TOP: 1, GRASS_SIDE: 2, DIRT: 3, STONE: 4, SAND: 5,
  WOOD_BARK: 6, WOOD_RINGS: 7, LEAVES: 8, CONCRETE: 9, METAL: 10,
  ACCENT: 11, PLANK: 12, GLASS: 13, PALE: 14, RUST: 15, BRICK: 16,
  DUST_SANDSTONE: 23, DUST_PLASTER: 24, DUST_ROCK: 25, DUST_FLOOR: 26,
  DUST_TRIM: 27, DUST_TILE: 28, DUST_CRATE: 29, DUST_WOOD: 30,
  // Minecraft B5 block faces (slots 32 to 37 belonged to the retired Substation).
  MC_GRASS_TOP: 32, MC_GRASS_SIDE: 33, MC_DIRT: 34, MC_STONE: 35, MC_COBBLE: 36, MC_MOSSY: 37,
  MC_SAND: 38, MC_GRAVEL: 39, MC_CLAY: 40, MC_LOG_SIDE: 41, MC_LOG_TOP: 42, MC_LEAVES: 43,
  MC_PLANKS: 44, MC_GLASS: 45, MC_BRICK: 46, MC_BOOKSHELF: 47, MC_WOOL_WHITE: 48, MC_WOOL_RED: 49,
  MC_IRON: 50, MC_GOLD: 51, MC_DIAMOND: 52, MC_DIAMOND_ORE: 53, MC_COAL_ORE: 54, MC_OBSIDIAN: 55,
  MC_NETHERRACK: 56, MC_GLOWSTONE: 57, MC_CLOUD: 58, MC_CACTUS_SIDE: 59, MC_CACTUS_TOP: 60,
  MC_CHEST_SIDE: 61, MC_CHEST_TOP: 62, MC_FURNACE_SIDE: 63, MC_FURNACE_TOP: 64, MC_CRAFT_SIDE: 65,
  MC_CRAFT_TOP: 66, MC_TNT_SIDE: 67, MC_TNT_TOP: 68, MC_WATER: 69, MC_LAVA: 70, MC_PORTAL: 71,
  // Leith Waterworld finishes.
  POOL_TILE_BLUE: 72, POOL_TILE_WHITE: 73, POOL_FLOOR: 74, SLIDE_BLUE: 75, SLIDE_YELLOW: 76, POOL_PANEL: 77,
  // Bastion sandbag barricade (walls and sandbag lines share one block).
  BARRICADE: 78,
  // Per-map surfaces: lighter armoured concrete for BEDROCK streets and walls,
  // and the boundary skin (ribbed cladding, steel pilasters, hazard kick band).
  ARMOR_CONCRETE: 79, FACADE_PANEL: 80, FACADE_JOINT: 81, FACADE_PILLAR: 82, FACADE_BASE: 83,
  // Bikini Bottom cartoon seafloor materials.
  BB_SAND: 84, BB_CORAL: 85, BB_PINEAPPLE: 86, BB_PINE_LEAF: 87, BB_KELP: 88,
  BB_MOAI: 89, BB_ROCK: 90, BB_HULL: 91, BB_CHUM: 92, BB_ROAD: 93,
  // Bikini Bottom's per-map GLASS remap: a clean pane with no diagonal streaks.
  BB_DOME_GLASS: 94,
  // Frontier v2 valley grounds, forest, village, farm and works materials.
  MEADOW_TOP: 95, MEADOW_SIDE: 96, DRY_GRASS_TOP: 97, DRY_GRASS_SIDE: 98,
  FIELD_WHEAT_TOP: 99, FIELD_WHEAT_SIDE: 100, MUD: 101, SCORCHED_EARTH: 102, GRAVEL: 103,
  PINE_NEEDLES: 104, PINE_LEAVES: 105, BIRCH_LOG_SIDE: 106, BIRCH_LOG_TOP: 107,
  WHITE_PLASTER: 108, TERRACOTTA_ROOF: 109, COBBLE_WALL: 110, TIMBER: 111,
  CORRUGATED_STEEL: 112, SOOT_BRICK: 113,
  // Frontier's per-map LEAVES remap: olive broadleaf hedges, shrubs and crowns.
  FRONTIER_LEAVES: 114,
  // Redrock Canyon's per-map remaps: red canyon strata (DUST_ROCK), orange
  // desert sand (SAND), cream cap-rock bands (DUST_SANDSTONE) and grey-green
  // sage scrub and palm fronds (LEAVES).
  REDROCK_STRATA: 115, REDROCK_SAND: 116, REDROCK_BAND: 117, REDROCK_SAGE: 118,
  // Caldera: glowing crust, and its per-map STONE and CONCRETE remaps
  // (STONE keeps hexagonal plates on top and vertical prisms on its sides).
  MOLTEN: 119, BASALT: 120, ASH_PAVING: 121, BASALT_COLUMN: 122,
  // Harbor: sun-bleached quay paving and the two extra quadrant sidings, then
  // the quay's slab joints (along the low-x and/or low-z edge), resurfaced
  // slabs, oil stains, worn lane paint and the pale roof soffit.
  QUAY_PAVING: 123, OXIDE_SIDING: 124, MARINE_SIDING: 125,
  QUAY_JOINT_X: 126, QUAY_JOINT_Z: 127, QUAY_JOINT_XZ: 128, QUAY_PATCH: 129,
  QUAY_STAIN: 130, QUAY_LINE: 131, QUAY_SOFFIT: 132,
  // Translucent roof lights: the weathered sheet, and daylight through it from below.
  ROOFLIGHT: 133, ROOFLIGHT_GLOW: 134,
  // Leith Waterworld's per-map remaps (150 up leaves room for other maps).
  WW_STEEL: 150, WW_CLADDING: 151, WW_MOSAIC: 152, WW_DECK: 153, WW_CERAMIC: 154,
  WW_SLIDE_BLUE: 155, WW_SLIDE_YELLOW: 156, WW_RENDER: 157, WW_GLASS: 158,
  WW_PALM_BARK: 159, WW_PALM_TOP: 160, WW_PLANTER: 161, WW_KIOSK: 162, WW_MATS: 163, WW_COUNTER: 164,
  // Frontier & Redrock surface zoning: expansion-jointed concrete slabs, oil stains,
  // formwork lift seams, runway markings, worn asphalt and altitude-banded cliff
  // strata (183..188 contiguous for the opaque cliff-strata chunk shader).
  CONC_SLAB: 165, CONC_JOINT_X: 166, CONC_JOINT_Z: 167, CONC_JOINT_XZ: 168,
  CONC_PATCH: 169, CONC_STAIN: 170, CONC_SEAM: 171,
  RUNWAY_MARKING: 172, ASPHALT_PATCH: 173, ASPHALT_SKID: 174,
  REDROCK_CONCRETE: 175, REDROCK_CONC_JOINT_X: 176, REDROCK_CONC_JOINT_Z: 177, REDROCK_CONC_JOINT_XZ: 178,
  REDROCK_CONC_PATCH: 179, REDROCK_CONC_STAIN: 180, REDROCK_CONC_SEAM: 181,
  REDROCK_ASPHALT_DUST: 182,
  FRONTIER_CLIFF_STONE: 183, FRONTIER_CLIFF_SHALE: 184, FRONTIER_CLIFF_DARK: 185,
  REDROCK_CLIFF_RED: 186, REDROCK_CLIFF_OCHRE: 187, REDROCK_CLIFF_CREAM: 188,
  // Ironfjord's Nordic Alpine Glacial Fjord palette (slots 189..233).
  FJORD_SNOW: 189, FJORD_SNOW_DRIFT: 190, FJORD_SNOW_CRUST: 191,
  FJORD_ICE: 192, FJORD_ICE_CLIFF: 193, FJORD_FROST_SNOW: 194,
  FJORD_TUNDRA_TOP: 195, FJORD_TUNDRA_SIDE: 196, FJORD_HEATHER_TOP: 197, FJORD_HEATHER_SIDE: 198,
  FJORD_GRANITE: 199, FJORD_GRANITE_SNOW: 200, FJORD_CLIFF: 201, FJORD_CLIFF_STRATA: 202,
  FJORD_ASHLAR: 203, FJORD_GRAVEL: 204, FJORD_PERMAFROST: 205, FJORD_SLUSH: 206, FJORD_NEEDLES: 207,
  FJORD_PINE: 208, FJORD_PINE_TOP: 209, FJORD_LEAVES: 210,
  FJORD_SLATE_ROOF: 211, FJORD_SLATE_SNOW: 212, FJORD_COPPER_ROOF: 213,
  FJORD_DARK_TIMBER: 214, FJORD_HONEY_PLANK: 215, FJORD_FALU_TIMBER: 216,
  FJORD_OCHRE_TIMBER: 217, FJORD_FROST_PLASTER: 218, FJORD_BRICK: 219, FJORD_COBBLE: 220,
  FJORD_NAVAL_SIDING: 221, FJORD_OCHRE_SIDING: 222,
  FJORD_CONCRETE: 223, FJORD_CONC_JOINT_X: 224, FJORD_CONC_JOINT_Z: 225, FJORD_CONC_JOINT_XZ: 226,
  FJORD_CONC_FROST: 227, FJORD_CONC_STAIN: 228, FJORD_CONC_SEAM: 229,
  FJORD_ASPHALT: 230, FJORD_ASPHALT_FROST: 231, FJORD_PALE: 232, FJORD_RUNWAY_LINE: 233,
};

/** Contiguous TILE slot span for vertical cliff strata side faces (chunks.js). */
export const CLIFF_STRATA_TILES = Object.freeze({
  min: TILE.FRONTIER_CLIFF_STONE,
  max: TILE.REDROCK_CLIFF_CREAM,
});

/** Deterministic integer wobble -> 0..k-1. The atlas' only "randomness". */
export function wob(x, y, salt, k) {
  const v = (x * 7 + y * 13 + salt * 31) % k;
  return v < 0 ? v + k : v;
}

const clamp255 = (v) => (v < 0 ? 0 : v > 255 ? 255 : v | 0);

// ------------------------------------------------------------------ painters
// Each painter is a pure (x, y) -> [r, g, b, a] over one 16px tile.

// Joint and seam texels of the structured tiles. The painters draw from them and
// the High/Ultra materials keep exactly these crisp and recessed.
const brickJoint = (x, y) => (y & 3) === 3 || ((x + ((y >> 2) & 1) * 4) & 7) === 0;
const sootBrickJoint = (x, y) => (y & 3) === 3 || ((x + ((y >> 2) & 1) * 4) & 7) === 0;
const sandstoneJoint = (x, y) => (y & 7) === 7 || ((x + (y >> 3) * 8) & 15) === 0;
const cobbleShift = (y) => grain(y >> 2, 0, 221, 4);
const cobbleJoint = (x, y) => {
  const shifted = x + cobbleShift(y);
  return (y & 3) === 3 || shifted % 5 === 0 || (shifted + (y >> 2)) % 7 === 0;
};
const roofJoint = (x, y) => y % 4 === 3 || (x + (Math.floor(y / 4) % 2) * 8) % 16 === 0;
const dustTileJoint = (x, y) => (x & 7) === 7 || (y & 7) === 7;
const boardRowJoint = (x, y) => (y & 3) === 3;
const boardColumnJoint = (x) => (x & 3) === 3;
const sidingJoint = (x, y) => y % 8 === 7;
const metalSeam = (x, y) => (x & 7) === 0 || (y & 7) === 0;
const metalBolt = (x, y) => Math.abs((x & 7) - 6) <= 1 && Math.abs((y & 7) - 2) <= 1;

function airDebug(x, y) {
  return (((x >> 2) + (y >> 2)) & 1) ? [34, 34, 38, 255] : [255, 0, 222, 255];
}

// Tile-local hash and smooth value noise. The lattice wraps at the tile edge,
// so low-frequency mottling never shows a seam where two blocks meet.
function grain(x, y, salt, range) {
  let value = Math.imul(x + 17, 374761393) ^ Math.imul(y + 29, 668265263) ^ Math.imul(salt, 1274126177);
  value = Math.imul(value ^ (value >>> 13), 1274126177);
  return ((value ^ (value >>> 16)) >>> 0) % range;
}

function tileNoise(x, y, cell, salt) {
  const period = TILE_PX / cell;
  const gx = x / cell, gy = y / cell;
  const x0 = Math.floor(gx), y0 = Math.floor(gy);
  const fx = gx - x0, fy = gy - y0;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const at = (ix, iy) => grain(((ix % period) + period) % period, ((iy % period) + period) % period, salt, 1024) / 1023;
  const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * sx;
  const bottom = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * sx;
  return top + (bottom - top) * sy;
}

/** Two octaves of tile-wrapped mottle in -1..1. */
function mottle(x, y, salt) {
  return (tileNoise(x, y, 8, salt) - 0.5) * 1.3 + (tileNoise(x, y, 4, salt + 1) - 0.5) * 0.7;
}

function grassTop(x, y) {
  const m = mottle(x, y, 1);
  const g = grain(x, y, 2, 17) - 8;
  let r = 83 + m * 10 + (g >> 1);
  let gr = 128 + m * 14 + g;
  let b = 51 + m * 6 + (g >> 2);
  if (grain(x, y, 3, 29) < 2) { r *= 0.8; gr *= 0.84; b *= 0.78; }                 // damp shade
  if (grain(x, y, 4, 23) < 2) { r = 124 + m * 8; gr = 166 + m * 8; b = 80; }        // blade flecks
  return [clamp255(r), clamp255(gr), clamp255(b), 255];
}

function dirtPix(x, y) {
  const m = mottle(x, y, 5);
  const g = grain(x, y, 6, 19) - 9;
  let r = 120 + m * 12 + g;
  let gr = 86 + m * 9 + (g * 0.7);
  let b = 58 + m * 6 + (g >> 1);
  if (grain(x, y, 7, 37) < 2) { r = 134; gr = 109; b = 87; }   // pebbles, kept low: bright ones sparkle in motion
  return [clamp255(r), clamp255(gr), clamp255(b), 255];
}

/** Grass side = dirt with a ragged green lip drooping over the top edge. */
function grassSide(x, y) {
  const lip = 3 + grain(x, 0, 9, 3);         // fringe depth 3..5 per column
  if (y < lip - 1) {
    const p = grassTop(x, y);
    return [p[0] * 0.92 | 0, p[1] * 0.94 | 0, p[2] * 0.9 | 0, 255];
  }
  if (y < lip) return [63, 97, 43, 255];    // dark fringe underside
  return dirtPix(x, y);
}

function stone(x, y) {
  const m = mottle(x, y, 7);
  let v = 124 + m * 14 + (grain(x, y, 8, 13) - 6);
  if (tileNoise(x, y, 2, 10) > 0.86) v -= 12;             // darker flecks
  if (grain(x, y, 9, 97) === 0) v -= 24;                   // hairline pits
  return [clamp255(v), clamp255(v + 2), clamp255(v + 5), 255];
}

// Dense charcoal strata with pale mineral seams distinguish the world foundation.
function bedrock(x, y) {
  const band = (y + ((x >> 2) & 1)) % 6;
  const g = grain(x, y, 93, 15);
  const seam = band === 0;
  const value = seam ? 80 + g : 30 + g + (band === 1 ? 10 : 0) + mottle(x, y, 94) * 6;
  return [clamp255(value), clamp255(value + 5), clamp255(value + 12), 255];
}

function sand(x, y) {
  const m = mottle(x, y, 11);
  const g = grain(x, y, 12, 13) - 6;
  let r = 214 + m * 9 + g;
  let gr = 198 + m * 8 + g;
  let b = 154 + m * 6 + (g >> 1);
  if (grain(x, y, 13, 31) < 2) { r += 14; gr += 14; b += 12; }   // sparkle
  if (grain(x, y, 14, 43) < 2) { r -= 22; gr -= 20; b -= 18; }   // grit
  return [clamp255(r), clamp255(gr), clamp255(b), 255];
}

function woodBark(x, y) {
  const streak = grain(x, 0, 14, 8);
  let r = 104 + streak * 4 + mottle(x, y, 15) * 6;
  let g = 74 + streak * 3;
  let b = 46 + (streak & 3) * 3;
  if (((y * 5 + grain(x, y, 15, 3)) % 16) < 1) { r -= 26; g -= 20; b -= 14; } // broken rings
  if (grain(x, y, 16, 67) < 2) { r = 62; g = 42; b = 26; }                    // knots
  return [clamp255(r), clamp255(g), clamp255(b), 255];
}

function woodRings(x, y) {
  const dx = x - 7.5, dy = y - 7.5;
  const d = Math.sqrt(dx * dx + dy * dy) + grain(x, y, 17, 5) * 0.08;
  const ring = d * 1.9 | 0;
  const dark = ring & 1;
  let r = dark ? 148 : 174;
  let g = dark ? 108 : 132;
  let b = dark ? 64 : 82;
  if (d < 1.2) { r = 96; g = 68; b = 40; }       // centre pith
  if (ring > 13) { r = 120; g = 88; b = 54; }    // bark rim
  return [clamp255(r), clamp255(g), clamp255(b), 255];
}

/** Mottled leaf clusters with scattered holes, without repeating diagonal bands. */
function leaves(x, y) {
  // An invertible byte shuffle distributes exactly 38 cutouts over the tile.
  let grain = x + y * 16;
  grain ^= grain >> 4;
  grain = (grain * 157) & 255;
  grain ^= grain >> 3;
  grain = (grain * 109) & 255;
  if (grain < 38) return [0, 0, 0, 0];
  const cluster = ((x >> 1) * 13 ^ (y >> 1) * 23 ^ ((x + y) >> 2) * 7) % 3;
  const shade = (grain % 15) - 7;
  const base = [[42, 94, 35], [55, 114, 43], [70, 134, 51]][cluster];
  return [base[0] + shade, base[1] + shade, base[2] + (shade >> 1), 255];
}

// Poured concrete reads as one continuous slab: cloudy mottle, fine aggregate
// and the odd pore, with no painted bevel. Convex block edges get their
// highlight from the terrain shader instead, so flat floors carry no grid.
function concrete(x, y) {
  const m = mottle(x, y, 22);
  let v = 170 + m * 11 + (grain(x, y, 23, 9) - 4);
  if (grain(x, y, 24, 61) === 0) v -= 16;        // pores
  if (tileNoise(x, y, 2, 25) > 0.9) v += 7;      // lighter aggregate
  return [clamp255(v), clamp255(v + 2), clamp255(v + 4), 255];
}

function metal(x, y) {
  const panel = ((x >> 3) + (y >> 3)) & 1;
  const m = mottle(x, y, 26) * 4;
  let r = 106 + panel * 7 + m, g = 121 + panel * 8 + m, b = 138 + panel * 9 + m;
  const lx = x & 7, ly = y & 7;
  if (metalSeam(x, y)) { r = 62; g = 72; b = 86; }               // cross seams
  else if (lx === 1 || ly === 1) { r += 14; g += 14; b += 14; }  // seam catch-light
  if (metalBolt(x, y)) {                                         // corner bolt per panel
    if (Math.abs(lx - 6) === 1 || Math.abs(ly - 2) === 1) { r = 52; g = 60; b = 74; }
    else { r = 186; g = 198; b = 212; }
  }
  return [clamp255(r), clamp255(g), clamp255(b), 255];
}

function accent(x, y) {
  let r = 224, g = 122, b = 30;
  if ((((x + y) >> 2) & 1) === 0) { r -= 12; g -= 6; b -= 3; }   // subtle hazard stripes
  const m = mottle(x, y, 27) * 8;
  const g2 = grain(x, y, 28, 7) - 3;
  r += m + g2; g += m * 0.6 + g2; b += m * 0.3;
  if (grain(x, y, 29, 53) === 0) { r -= 40; g -= 26; b -= 10; }  // paint chips
  if (x === 0 || y === 0) { r += 10; g += 6; b += 3; }
  if (x === 15 || y === 15) { r -= 14; g -= 9; b -= 5; }
  return [clamp255(r), clamp255(g), clamp255(b), 255];
}

function plank(x, y) {
  const board = (y >> 2) & 3;
  const tone = grain(board, 0, 25, 11);
  let r = 168 + tone * 4 - (board & 1) * 10;
  let g = 122 + tone * 3 - (board & 1) * 8;
  let b = 78 + tone * 2;
  if (boardRowJoint(x, y)) { r = 104; g = 72; b = 44; }          // board seam gap
  else {
    const fiber = tileNoise(x, y * 4 + board * 5, 4, 26) - 0.5;  // stretched grain
    r += fiber * 22 + grain(x, y, 27, 7) - 3;
    g += fiber * 16;
  }
  if ((x === 2 || x === 13) && ((y + board * 3) % 9) === 2) { r = 150; g = 150; b = 154; } // nails
  return [clamp255(r), clamp255(g), clamp255(b), 255];
}

/** Clear bluish pane: uniform alpha 200 base, diagonal shine streaks, bright frame. */
function glass(x, y) {
  if (x === 0 || x === 15 || y === 0 || y === 15) return [222, 240, 250, 235];
  let r = 165, g = 202, b = 224;
  let a = 200;
  const d = (x + y) % 16;
  if (d < 3) { r += 55; g += 45; b += 32; a = Math.min(255, a + 30); }     // shine streak
  else if ((d + 6) % 16 < 2) { r += 30; g += 24; b += 16; }                // echo streak
  return [clamp255(r), clamp255(g), clamp255(b), a];
}

function pale(x, y) {
  const m = mottle(x, y, 28);
  let v = 208 + m * 9 + (grain(x, y, 29, 7) - 3);
  if (grain(x, y, 30, 73) < 2) v -= 18;          // worn scuffs
  return [clamp255(v), clamp255(v + 1), clamp255(v + 2), 255];
}

/** Weathered corrugated steel: vertical ridges every 4px, orange-brown rust, dark seams. */
function rust(x, y) {
  const ridge = x & 3;
  let r = 122, g = 112, b = 118;
  if (ridge === 0) { r -= 34; g -= 30; b -= 28; }        // ridge valley shadow
  else if (ridge === 1) { r += 22; g += 22; b += 24; }   // ridge catch-light
  const bloom = tileNoise(x, y, 4, 31);
  if (bloom > 0.7) {                                     // rust bloom clusters
    const k = (bloom - 0.7) / 0.3;
    r += (160 - r) * k; g += (88 - g) * k; b += (40 - b) * k;
  } else if (bloom > 0.55) {                             // fading rust tint
    r += 20; g -= 6; b -= 12;
  }
  const g2 = grain(x, y, 32, 13) - 6;
  r += g2; g += g2; b += g2 >> 1;
  if (y === 15) { r -= 18; g -= 16; b -= 14; }           // lower seam edge
  return [clamp255(r), clamp255(g), clamp255(b), 255];
}

/** Stacked hessian sandbags: 4-row bags with a dark stitched seam and a bulge highlight. */
function barricade(x, y) {
  const fiber = grain(x, y, 44, 11) - 5 + mottle(x, y, 45) * 5;
  let r = 122 + fiber, g = 108 + fiber, b = 74 + fiber * 0.5;
  if (y % 4 === 3) { r = 96; g = 84; b = 58; }
  else if (y % 4 === 1) { r += 16; g += 16; b += 16; }
  return [clamp255(r), clamp255(g), clamp255(b), 255];
}

/**
 * Armoured concrete: the indestructible street and wall mass of Reactor and
 * Causeway. Mid grey with a cool cast, dense aggregate and the odd tie pore,
 * light enough to take sun and shade instead of reading as a black void.
 */
function armorConcrete(x, y) {
  const m = mottle(x, y, 150);
  let v = 112 + m * 9 + (grain(x, y, 151, 9) - 4);
  if (tileNoise(x, y, 2, 152) > 0.86) v += 9;             // pale aggregate
  if (grain(x, y, 153, 67) === 0) v -= 18;                // pores
  return [clamp255(v - 2), clamp255(v + 1), clamp255(v + 6), 255];
}

/**
 * Boundary cladding: vertical ribs every 8px (half a block), so the rib
 * rhythm hides the voxel grid on long perimeter walls. No horizontal seams;
 * weathering streaks run down each rib column.
 */
function facadePanel(x, y) {
  const lx = x & 7;
  const rib = lx === 0 ? -22 : lx === 1 ? 12 : lx === 2 ? 5 : lx === 7 ? -7 : 0;
  const streak = (grain(x, 0, 154, 9) - 4) + (tileNoise(x, y, 4, 155) - 0.5) * 8;
  const v = 150 + rib + streak + (grain(x, y, 156, 5) - 2);
  return [clamp255(v - 4), clamp255(v), clamp255(v + 6), 255];
}

/** Cladding with a recessed horizontal panel joint along the block's lower edge. */
function facadeJoint(x, y) {
  const c = facadePanel(x, y);
  const k = y === 15 ? -32 : y === 14 ? -10 : 0;
  return [clamp255(c[0] + k), clamp255(c[1] + k), clamp255(c[2] + k), 255];
}

/** Dark steel pilaster: two broad vertical plates with seam and catch-light. */
function facadePillar(x, y) {
  const lx = x & 7;
  const seam = lx === 0 ? -26 : lx === 1 ? 18 : lx === 6 ? -6 : 0;
  const streak = (grain(x, 0, 157, 7) - 3) + mottle(x, y, 158) * 4;
  const v = 96 + seam + streak;
  return [clamp255(v - 6), clamp255(v + 2), clamp255(v + 14), 255];
}

/** Cladding over a muted amber/graphite hazard kick band at the wall foot. */
function facadeBase(x, y) {
  if (y < 9) return facadePanel(x, y);
  if (y === 9) return [58, 60, 64, 255];                  // kick-plate lip shadow
  const wear = grain(x, y, 159, 7) - 3 + (grain(x, y, 160, 29) === 0 ? -20 : 0);
  // Diagonal stripes with an 8px period stay continuous across block seams.
  return (((x + y) >> 2) & 1)
    ? [clamp255(186 + wear), clamp255(138 + wear), clamp255(54 + wear), 255]
    : [clamp255(50 + wear), clamp255(52 + wear), clamp255(56 + wear), 255];
}

/** Running-bond red masonry: offset mortar lines every 4-row course, per-brick variance. */
function brick(x, y) {
  const course = (y >> 2) & 7;
  const headOff = (course & 1) * 4;                     // half-brick stagger per course
  if (brickJoint(x, y)) {
    const m = grain(x, y, 33, 9) - 4;
    return [clamp255(170 + m), clamp255(166 + m), clamp255(160 + m), 255];
  }
  // Per-brick identity: course row + staggered column bucket drives hue/value.
  const brickCol = ((x + headOff) >> 3) & 1;
  const tone = grain(brickCol, course, 34, 13);
  let r = 148 + tone * 3, g = 66 + tone * 2, b = 52;
  const fleck = grain(x, y, 35, 13) - 6 + mottle(x, y, 36) * 5;
  r += fleck; g += fleck * 0.5; b += fleck * 0.5;
  if ((y & 3) === 0) { r -= 14; g -= 8; b -= 6; }         // shadow under mortar above
  return [clamp255(r), clamp255(g), clamp255(b), 255];
}

function siding(base, x, y) {
  const n = grain(x, y, 40, 7) - 3 + mottle(x, y, 41) * 5;
  const shade = y % 8 === 7 ? -35 : y % 8 === 0 ? 15 : 0;
  return [...base.map(v => clamp255(v + n + shade)), 255];
}

function asphalt(x, y) {
  const n = grain(x, y, 41, 11) - 5 + mottle(x, y, 42) * 6 + (grain(x, y, 43, 29) === 0 ? 14 : 0);
  return [clamp255(52 + n), clamp255(55 + n), clamp255(58 + n), 255];
}

function roof(x, y) {
  const seam = roofJoint(x, y);
  const n = seam ? -14 : grain(x, y, 42, 9) - 4 + mottle(x, y, 46) * 6;
  return [clamp255(91 + n), clamp255(74 + n), clamp255(62 + n), 255];
}

/**
 * Harbor's quay: sun-bleached, salt-stained asphalt-concrete with fine
 * aggregate, pale chippings and dark pores. Seamless, mid-grey, so soldiers
 * stand out against it and the painted lane lines still read.
 */
function quayPaving(x, y) {
  const n = grain(x, y, 301, 9) - 4 + mottle(x, y, 302) * 4;
  const speck = grain(x, y, 303, 29);
  const v = n + (speck === 0 ? 14 : speck === 1 ? -13 : 0);
  return [clamp255(126 + v), clamp255(126 + v), clamp255(121 + v), 255];
}

/**
 * Paving with an expansion joint: a dark sealed gap and a lit arris beside it.
 * On top faces u runs along world +z and the last row lies on the low-x edge,
 * so `alongX` (the edge at low x) is that row and `alongZ` is column 0.
 */
function quayJoint(x, y, alongX, alongZ) {
  const c = quayPaving(x, y);
  const gap = (alongX && y === 15) || (alongZ && x === 0);
  const arris = (alongX && y === 14) || (alongZ && x === 1);
  const d = gap ? -38 + grain(x, y, 304, 9) : arris ? 11 : 0;
  return [clamp255(c[0] + d), clamp255(c[1] + d), clamp255(c[2] + d), 255];
}

/** A resurfaced slab: newer, finer and a step darker than the quay around it. */
function quayPatch(x, y) {
  const v = grain(x, y, 305, 7) - 3 + mottle(x, y, 306) * 3;
  return [clamp255(110 + v), clamp255(111 + v), clamp255(109 + v), 255];
}

/** A soft-edged drip of old oil soaked into the paving. */
function quayStain(x, y) {
  const c = quayPaving(x, y);
  const reach = Math.hypot((x - 7) * 1.1, y - 8) + (tileNoise(x, y, 4, 307) - 0.5) * 7;
  const dark = Math.max(0, Math.min(1, (6.5 - reach) / 3)) * 30;
  return [clamp255(c[0] - dark), clamp255(c[1] - dark), clamp255(c[2] - dark * 0.85), 255];
}

/** Weathered road paint on the quay: dulled, with a few chips down to the paving. */
function quayLine(x, y) {
  if (grain(x, y, 308, 47) === 0) return quayPaving(x, y);
  const v = grain(x, y, 309, 7) - 3 + mottle(x, y, 310) * 5;
  return [clamp255(178 + v), clamp255(177 + v), clamp255(167 + v), 255];
}

/**
 * Underside of the sheet roofs: white-lined sheeting with shallow ribs. It only
 * ever sees skylight and bounce, so it is pale enough not to read as a slab.
 */
function quaySoffit(x, y) {
  const ridge = x & 3;
  const v = (ridge === 0 ? -26 : ridge === 2 ? 10 : 0) + grain(x, y, 312, 7) - 3 + mottle(x, y, 313) * 4;
  return [clamp255(222 + v), clamp255(224 + v), clamp255(217 + v), 255];
}

/**
 * Translucent roof light from outside and on its edges: milky fibreglass sheet
 * on the steel sheet's 4 px rib pitch, with dirt settled in the troughs.
 */
function rooflight(x, y) {
  const ridge = x & 3;
  const rib = ridge === 0 ? -34 : ridge === 2 ? 20 : 0;
  const v = rib + grain(x, y, 315, 7) - 3 + mottle(x, y, 316) * 7;
  const dirt = ridge === 0 && grain(x, y, 317, 5) === 0 ? -20 : 0;
  return [clamp255(178 + v + dirt), clamp255(196 + v + dirt), clamp255(188 + v + dirt), 255];
}

/**
 * The same sheet from below, glowing with the daylight behind it: soft ribs, one
 * purlin showing through as a shadow and a faint sheet joint per metre.
 */
function rooflightGlow(x, y) {
  const ridge = x & 3;
  const rib = ridge === 0 ? -20 : ridge === 2 ? 10 : 0;
  const purlin = y === 7 || y === 8 ? -34 : y === 6 || y === 9 ? -10 : 0;
  const joint = y === 0 ? -26 : 0;
  const v = rib + purlin + joint + grain(x, y, 318, 5) - 2 + mottle(x, y, 319) * 5;
  return [clamp255(216 + v), clamp255(234 + v), clamp255(228 + v), 255];
}

// Dust II's Kasbah stone and sun-faded plaster have soft mineral variation.
// Keep them separate from the existing industrial tiles: their visible faces
// have no artificial bevel or dark ring around every voxel.
function dustGrain(x, y, salt, range) {
  let value = Math.imul(x + 17, 374761393) ^ Math.imul(y + 29, 668265263) ^ Math.imul(salt, 1274126177);
  value = Math.imul(value ^ (value >>> 13), 1274126177);
  return ((value ^ (value >>> 16)) >>> 0) % range;
}

function dustColor(base, shade) {
  return [clamp255(base[0] + shade), clamp255(base[1] + shade), clamp255(base[2] + shade), 255];
}

function dustSandstone(x, y) {
  const joint = sandstoneJoint(x, y);
  let shade = dustGrain(x, y, 51, 11) - 5;
  shade += dustGrain(x >> 2, y >> 1, 52, 7) - 3;
  if (joint) return dustColor([162, 139, 104], shade >> 1);
  // Slightly eroded, rounded stone courses, without embossed block outlines.
  if ((y & 7) === 6 && dustGrain(x, y, 53, 5) === 0) shade -= 9;
  return dustColor([188, 163, 122], shade);
}

function dustPlaster(x, y) {
  const grain = dustGrain(x, y, 54, 9) - 4;
  const mottle = dustGrain(x >> 2, y >> 2, 55, 7) - 3;
  const pore = dustGrain(x, y, 56, 71) === 0 ? -12 : 0;
  return dustColor([205, 187, 155], grain + mottle + pore);
}

function dustRock(x, y) {
  const drift = [0, 0, 1, 1, 0, 0, -1, -1][x >> 1];
  const layer = (y + drift + 16) & 7;
  const strata = [3, 7, 4, -2, -7, -4, 0, 2][layer];
  const grain = dustGrain(x, y, 57, 15) - 7;
  return dustColor([160, 132, 90], strata + grain);
}

function dustFloor(x, y) {
  const grain = dustGrain(x, y, 58, 11) - 5;
  const mottle = dustGrain(x >> 2, y >> 2, 59, 9) - 4;
  // Fine aggregate under a film of dust, without a tile-size paving grid.
  const aggregate = dustGrain(x, y, 60, 83) === 0 ? -13 : 0;
  return dustColor([172, 160, 138], grain + mottle + aggregate);
}

function dustTrim(x, y) {
  const grain = dustGrain(x, y, 61, 7) - 3;
  const pore = dustGrain(x, y, 62, 101) === 0 ? -10 : 0;
  return dustColor([220, 209, 180], grain + pore);
}

function dustTile(x, y) {
  const grout = dustTileJoint(x, y);
  const grain = dustGrain(x, y, 63, 7) - 3;
  if (grout) return dustColor([171, 175, 155], grain);
  const glaze = dustGrain(x >> 3, y >> 3, 64, 9) - 4;
  return dustColor([77, 119, 137], grain + glaze);
}

function dustCrate(x, y) {
  const grain = dustGrain(x, y, 65, 9) - 4;
  const slat = x === 2 || x === 13 || y === 2 || y === 13;
  const joint = (y & 3) === 3;
  const worn = dustGrain(x, y, 66, 59) === 0 ? 15 : 0;
  if ((x === 2 || x === 13) && (y === 3 || y === 12)) return [71, 72, 53, 255];
  return dustColor(slat ? [124, 123, 80] : [104, 106, 69], grain + worn - (joint && !slat ? 11 : 0));
}

function dustWood(x, y) {
  const grain = dustGrain(x, y >> 2, 67, 13) - 6;
  if (y === 4 || y === 11) {
    if (x === 2 || x === 13) return [103, 95, 74, 255];
    return dustColor([60, 58, 47], grain >> 1);
  }
  const seam = (x & 3) === 3 ? -17 : 0;
  const scratch = dustGrain(x, y, 68, 67) === 0 ? 18 : 0;
  return dustColor([91, 73, 49], grain + seam + scratch);
}

// MINECRAFT B5 tiles: flat 16px pixel-art materials in the spirit of the
// original block set, drawn from the same deterministic grain as Dust II so
// the sheet stays bit-identical without any texture download.
function mcNoise(base, x, y, salt, range) {
  return dustColor(base, dustGrain(x, y, salt, range) - (range >> 1));
}

function mcGrassTop(x, y) {
  const shade = dustGrain(x, y, 70, 25) - 12 + (dustGrain(x >> 1, y >> 1, 71, 9) - 4);
  return dustColor([104, 158, 66], shade);
}

function mcDirt(x, y) {
  const pebble = dustGrain(x, y, 72, 23) === 0 ? 18 : 0;
  return dustColor([121, 88, 60], dustGrain(x, y, 73, 21) - 10 + pebble);
}

function mcGrassSide(x, y) {
  const fringe = 3 + dustGrain(x, 0, 74, 3);
  if (y < fringe - 1) return mcGrassTop(x, y);
  if (y < fringe) return dustGrain(x, 0, 75, 2) ? mcGrassTop(x, y) : mcDirt(x, y);
  return mcDirt(x, y);
}

function mcStone(x, y) {
  const patch = dustGrain(x >> 1, y >> 1, 76, 13) - 6;
  return dustColor([125, 125, 125], dustGrain(x, y, 77, 11) - 5 + patch);
}

function mcCobble(x, y) {
  // Rounded stones separated by a dark mortar web.
  const cx = (x + (y >> 3) * 4) & 7, cy = y & 7;
  const rim = cx === 0 || cy === 0 || (cx === 7 && cy > 3) || (cy === 7 && cx > 3);
  if (rim) return dustColor([74, 74, 74], dustGrain(x, y, 78, 9) - 4);
  return dustColor([132, 132, 132], dustGrain(x, y, 79, 19) - 9 + (cx === 1 || cy === 1 ? 10 : 0));
}

function mcMossy(x, y) {
  const moss = dustGrain(x >> 1, y >> 1, 80, 7) < 3;
  const base = mcCobble(x, y);
  if (!moss) return base;
  return [base[0] * 0.55 | 0, base[1] * 0.85 | 0, base[2] * 0.4 | 0, 255];
}

function mcSand(x, y) {
  return dustColor([219, 210, 160], dustGrain(x, y, 81, 15) - 7 + (dustGrain(x >> 2, y >> 2, 82, 7) - 3));
}

function mcGravel(x, y) {
  const pebble = dustGrain(x >> 1, y >> 1, 83, 5);
  return dustColor([132, 126, 124], pebble * 9 - 18 + dustGrain(x, y, 84, 9) - 4);
}

function mcClay(x, y) {
  return dustColor([158, 164, 176], dustGrain(x >> 1, y >> 1, 85, 11) - 5);
}

function mcLogSide(x, y) {
  const streak = dustGrain(x, 0, 86, 7) - 3;
  const knot = dustGrain(x, y, 87, 53) === 0 ? -18 : 0;
  return dustColor([104, 82, 50], streak * 4 + (dustGrain(x, y >> 2, 88, 7) - 3) + knot);
}

function mcLogTop(x, y) {
  const dx = x - 7.5, dy = y - 7.5;
  const ring = Math.sqrt(dx * dx + dy * dy) * 1.5 | 0;
  if (x === 0 || y === 0 || x === 15 || y === 15) return dustColor([104, 82, 50], dustGrain(x, y, 89, 9) - 4);
  return dustColor(ring & 1 ? [168, 138, 84] : [190, 158, 100], dustGrain(x, y, 90, 7) - 3);
}

function mcLeaves(x, y) {
  let grain = x + y * 16;
  grain ^= grain >> 4;
  grain = (grain * 173) & 255;
  grain ^= grain >> 3;
  grain = (grain * 97) & 255;
  if (grain < 44) return [0, 0, 0, 0];
  return dustColor([46, 110, 32], (grain % 21) - 10);
}

function mcPlanks(x, y) {
  const board = (y >> 2) & 3;
  const seam = (y & 3) === 3 || ((x + board * 5) & 15) === 0;
  if (seam) return dustColor([96, 72, 42], dustGrain(x, y, 91, 7) - 3);
  return dustColor([173, 138, 84], dustGrain(x, y >> 1, 92, 13) - 6 + (board & 1 ? -6 : 0));
}

function mcGlass(x, y) {
  if (x === 0 || x === 15 || y === 0 || y === 15) return [220, 236, 244, 240];
  const streak = ((x + y) & 15) < 2 || ((x + y + 8) & 15) < 1;
  return streak ? [232, 244, 250, 190] : [182, 212, 228, 88];
}

function mcBrick(x, y) {
  const course = y >> 2;
  const mortar = (y & 3) === 3 || ((x + (course & 1) * 4) & 7) === 7;
  if (mortar) return dustColor([170, 168, 160], dustGrain(x, y, 93, 7) - 3);
  return dustColor([150, 72, 58], dustGrain(x >> 2, course, 94, 15) - 7 + dustGrain(x, y, 95, 5) - 2);
}

function mcBookshelf(x, y) {
  if (y < 2 || y > 13 || (y > 5 && y < 10)) return mcPlanks(x, y);
  const slot = (x + (y > 7 ? 3 : 0)) % 5;
  const palette = [[168, 48, 44], [58, 92, 160], [72, 134, 70], [190, 160, 70], [120, 76, 130]];
  const spine = x % 3 === 0 ? -22 : 0;
  return dustColor(palette[slot], spine + dustGrain(x, y, 96, 9) - 4);
}

function mcWool(base, x, y) {
  const weave = ((x + y) & 3) === 0 ? -10 : ((x - y) & 3) === 0 ? 6 : 0;
  return dustColor(base, weave + dustGrain(x >> 1, y >> 1, 97, 7) - 3);
}

function mcMetal(base, x, y, salt) {
  if (x === 0 || y === 0) return dustColor(base, 34);
  if (x === 15 || y === 15) return dustColor(base, -42);
  const panel = (x > 2 && x < 13 && y > 2 && y < 13) ? 0 : -12;
  return dustColor(base, panel + dustGrain(x, y, salt, 9) - 4);
}

function mcOre(gem, x, y, salt) {
  // Four small crystals embedded in stone.
  const cx = x & 7, cy = y & 7, cluster = ((x >> 3) + (y >> 3) * 2 + salt) & 3;
  const ox = 2 + (cluster & 1) * 2, oy = 2 + (cluster >> 1) * 2;
  if (cx >= ox && cx < ox + 3 && cy >= oy && cy < oy + 3 && !(cx === ox && cy === oy) && !(cx === ox + 2 && cy === oy + 2)) {
    return dustColor(gem, (cx - ox) * 12 - 12);
  }
  return mcStone(x, y);
}

function mcObsidian(x, y) {
  return dustColor([24, 14, 36], dustGrain(x >> 1, y >> 1, 98, 13) - 6 + (dustGrain(x, y, 99, 41) === 0 ? 14 : 0));
}

function mcNetherrack(x, y) {
  const vein = dustGrain(x >> 1, y >> 1, 100, 9) < 3 ? -22 : 0;
  return dustColor([116, 52, 48], vein + dustGrain(x, y, 101, 13) - 6);
}

function mcGlowstone(x, y) {
  const cell = dustGrain(x >> 2, y >> 2, 102, 11) - 5;
  const spark = dustGrain(x, y, 103, 13) < 3 ? 26 : 0;
  return dustColor([232, 190, 92], cell * 3 + spark);
}

function mcCloud(x, y) {
  return dustColor([246, 248, 252], dustGrain(x >> 2, y >> 2, 104, 5) - 2);
}

function mcCactusSide(x, y) {
  if (x === 0 || x === 15) return dustColor([82, 128, 46], -8);
  const spine = (x & 3) === 1 && (y & 3) === 2 ? -40 : 0;
  return dustColor([94, 148, 54], spine + dustGrain(x, y >> 1, 105, 9) - 4);
}

function mcCactusTop(x, y) {
  if (x === 0 || x === 15 || y === 0 || y === 15) return dustColor([82, 128, 46], -8);
  return dustColor([132, 176, 78], dustGrain(x, y, 106, 9) - 4 + (((x ^ y) & 3) === 0 ? -10 : 0));
}

function mcChestSide(x, y) {
  if (x === 0 || x === 15 || y === 0 || y === 15) return dustColor([62, 44, 24], 0);
  if (y === 6 || y === 7) return dustColor([54, 38, 20], dustGrain(x, 0, 107, 5) - 2);
  if (x >= 6 && x <= 9 && y >= 5 && y <= 9) return dustColor([170, 170, 178], (x === 6 || y === 5) ? 20 : -14);
  return dustColor([152, 106, 52], dustGrain(x, y >> 1, 108, 9) - 4);
}

function mcChestTop(x, y) {
  if (x === 0 || x === 15 || y === 0 || y === 15) return dustColor([62, 44, 24], 0);
  return dustColor([152, 106, 52], dustGrain(x, y >> 1, 109, 9) - 4);
}

function mcFurnaceSide(x, y) {
  return mcCobble(x, y);
}

function mcFurnaceTop(x, y) {
  if (x >= 4 && x <= 11 && y >= 8 && y <= 13) return y === 8 ? dustColor([40, 40, 40], 0) : dustColor([18, 18, 18], dustGrain(x, y, 110, 7));
  return mcCobble(x, y);
}

function mcCraftTop(x, y) {
  if (x === 7 || x === 8 || y === 7 || y === 8) return dustColor([84, 62, 40], 0);
  return dustColor([132, 100, 62], dustGrain(x, y, 111, 11) - 5);
}

function mcCraftSide(x, y) {
  if (y >= 8) return mcPlanks(x, y);
  if ((x > 1 && x < 6 && y > 1 && y < 6) || (x > 9 && x < 14 && y > 1 && y < 6)) return dustColor([168, 172, 176], (x & 1) ? 12 : -8);
  return dustColor([150, 112, 66], dustGrain(x, y, 112, 9) - 4);
}

function mcTntSide(x, y) {
  if (y < 3 || y > 12) return dustColor([196, 46, 40], dustGrain(x, y, 113, 11) - 5);
  if (y >= 6 && y <= 9) {
    const letter = (x >= 2 && x <= 4 && (y === 6 || x === 3)) || (x >= 6 && x <= 9 && (x === 6 || x === 9 || y === 6))
      || (x >= 11 && x <= 13 && (y === 6 || x === 12));
    return letter ? [24, 20, 18, 255] : dustColor([224, 220, 208], 0);
  }
  return dustColor([224, 220, 208], dustGrain(x, y, 114, 7) - 3);
}

function mcTntTop(x, y) {
  const fuse = (x & 3) === 1 && (y & 3) === 1;
  return fuse ? [40, 34, 30, 255] : dustColor([196, 46, 40], dustGrain(x, y, 115, 11) - 5);
}

function mcWater(x, y) {
  const ripple = ((x + (y << 1)) & 7) < 2 ? 18 : 0;
  const [r, g, b] = dustColor([46, 88, 190], ripple + dustGrain(x >> 1, y >> 1, 116, 11) - 5);
  return [r, g, b, 176];
}

function mcLava(x, y) {
  const crust = dustGrain(x >> 1, y >> 1, 117, 9) < 3;
  return crust ? dustColor([176, 62, 18], dustGrain(x, y, 118, 9) - 4) : dustColor([242, 150, 36], dustGrain(x, y, 119, 21) - 10);
}

function mcPortal(x, y) {
  const swirl = (x * 3 + y * 5 + (dustGrain(x, y, 120, 5))) & 7;
  const [r, g, b] = dustColor([112, 42, 186], swirl < 2 ? 40 : swirl > 5 ? -30 : 0);
  return [r, g, b, 196];
}

// Caldera's volcanic ground. Plates are the cells of a few fixed seeds on a
// wrapping tile; the seam is where the two nearest seeds are equally far.
const PLATE_SEEDS = [[2, 2], [9, 1], [14, 6], [6, 7], [1, 11], [11, 11], [7, 14]];
function plateAt(x, y) {
  let first = Infinity, second = Infinity, id = 0;
  PLATE_SEEDS.forEach(([sx, sy], i) => {
    const dx = Math.min(Math.abs(x - sx), 16 - Math.abs(x - sx));
    const dy = Math.min(Math.abs(y - sy), 16 - Math.abs(y - sy));
    const d = Math.hypot(dx, dy);
    if (d < first) { second = first; first = d; id = i; } else if (d < second) second = d;
  });
  return { seam: second - first, id };
}

/** Dark basalt seen from above: charcoal plates, black joints, grey vesicles. */
function basalt(x, y) {
  const { seam, id } = plateAt(x, y);
  const g = (dustGrain(x, y, 201, 11) - 5) >> 1;
  const v = seam < 0.7 ? 62 + g : 84 + (id % 3) * 4 + g + (dustGrain(x, y, 202, 29) < 2 ? 9 : 0);
  return dustColor([v + 5, v, v - 1], 0);
}

/** Trodden ash paving: warm mid-grey grit, a step lighter than the basalt. */
function ashPaving(x, y) {
  const g = dustGrain(x, y, 203, 13) - 6;
  const patch = dustGrain(x >> 2, y >> 2, 204, 9) - 4;
  const grit = dustGrain(x, y, 205, 31) < 2 ? -22 : 0;
  return dustColor([120, 108, 98], g + patch + grit);
}

/**
 * Columnar basalt seen from the side: four weathered upright prisms, each
 * lighter on its left arris and shaded towards its right. Joints run the full
 * height, so stacked blocks read as tall columns; two prisms carry a fracture.
 */
const PRISMS = [
  { x: 0, w: 5, tone: 116, crack: 11 }, { x: 5, w: 4, tone: 107, crack: null },
  { x: 9, w: 5, tone: 112, crack: 4 }, { x: 14, w: 2, tone: 104, crack: null },
];
function basaltColumn(x, y) {
  const prism = PRISMS.findLast((p) => x >= p.x);
  const u = x - prism.x;
  const g = dustGrain(x, y, 207, 15) - 7;
  let v = prism.tone + g + (dustGrain(x >> 1, y >> 2, 208, 5) - 2) * 3;
  if (u === 0) v = 78 + (g >> 1);
  else if (u === 1) v += 7;
  else if (u === prism.w - 1) v -= 7;
  // A broken, one-pixel-jittered fracture rather than a ruled course line.
  if (u && prism.crack !== null && y === prism.crack + (u > 2 ? 1 : 0)) v -= 22;
  if (dustGrain(x, y, 212, 31) < 2) v += 12; // grey vesicles
  return dustColor([v + 5, v, v - 3], 0);
}

/** Smooth value noise over a lattice that wraps with the tile, 0..1. */
function lavaNoise(x, y, cells, salt) {
  const k = TILE_PX / cells;
  const x0 = Math.floor(x / k), y0 = Math.floor(y / k), fx = x / k - x0, fy = y / k - y0;
  const at = (i, j) => dustGrain(i % cells, j % cells, salt, 1000) / 999;
  const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * fx;
  const bottom = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * fx;
  return top + (bottom - top) * fy;
}

/** Heat levels (about the 30th, 50th and 84th percentile of the noise). */
const MOLTEN_HEAT = Object.freeze({ rim: 0.43, melt: 0.49, hot: 0.62 });

/** Lava: irregular dark cooled rafts floating in a hot orange melt. */
function molten(x, y) {
  const heat = lavaNoise(x, y, 4, 209) * 0.7 + lavaNoise(x, y, 8, 210) * 0.3;
  const g = dustGrain(x, y, 206, 13) - 6;
  // Kept deep: the terrain shader adds this colour again as HDR emission.
  if (heat > MOLTEN_HEAT.hot) return dustColor([244, 142, 22], g);
  if (heat > MOLTEN_HEAT.melt) return dustColor([214, 82, 8], g * 2);
  if (heat > MOLTEN_HEAT.rim) return dustColor([138, 34, 6], g);
  return dustColor([54, 24, 20], g);
}

/** Tile-id -> painter registry. Keys are TILE slot values. */
// Leith Waterworld: glazed pool tiles, small white deck tiles, beige ceramic
// floors and the glossy plastic flumes.
function poolTileBlue(x, y) {
  const grout = (x & 7) === 7 || (y & 7) === 7;
  if (grout) return dustColor([196, 210, 220], dustGrain(x, y, 131, 7) - 3);
  const sheen = (x & 7) === 0 || (y & 7) === 0 ? 14 : 0;
  return dustColor([84, 158, 214], sheen + dustGrain(x >> 1, y >> 1, 132, 11) - 5);
}
function poolTileWhite(x, y) {
  const grout = (x & 3) === 3 || (y & 3) === 3;
  if (grout) return dustColor([198, 202, 206], dustGrain(x, y, 133, 5) - 2);
  return dustColor([233, 236, 238], dustGrain(x >> 2, y >> 2, 134, 9) - 4);
}
function poolFloor(x, y) {
  const grout = (x & 7) === 7 || (y & 7) === 7;
  if (grout) return dustColor([146, 142, 132], dustGrain(x, y, 135, 7) - 3);
  return dustColor([194, 184, 166], dustGrain(x >> 1, y >> 1, 136, 13) - 6);
}
function poolPanel(x, y) {
  // Painted steel cladding: wide pale panels, a shadowed seam and a dark foot rail.
  if (y === 7 || y === 15) return dustColor([118, 128, 138], dustGrain(x, y, 139, 5) - 2);
  if (x === 0) return dustColor([206, 214, 222], 0);
  return dustColor([174, 184, 194], (y > 7 ? -6 : 0) + dustGrain(x >> 2, y >> 1, 140, 7) - 3);
}
function slidePlastic(base, x, y, salt) {
  const highlight = y < 2 ? 34 : y === 2 ? 12 : y > 13 ? -26 : 0;
  return dustColor(base, highlight + dustGrain(x, y >> 2, salt, 5) - 2);
}

// Waterworld's own finishes: soft grout and low grain, so large walls, decks
// and basins read as smooth surfaces rather than a grid of noisy cubes.
const wwShade = (x, y, salt, range) => dustGrain(x, y, salt, range) - (range >> 1);
/** White painted structural steel: a top catch-light and a soft underside. */
function wwSteel(x, y) {
  const light = y === 0 ? 14 : y === 15 ? -30 : y === 14 ? -14 : 0;
  return dustColor([218, 226, 232], light + wwShade(x >> 2, y >> 2, 241, 3));
}
/** Powder-coated wall and roof panels, two courses per block. */
function wwCladding(x, y) {
  if (y === 7 || y === 15) return dustColor([190, 202, 208], wwShade(x >> 2, y, 242, 3));
  const light = y === 0 || y === 8 ? 8 : 0;
  return dustColor(x === 0 ? [205, 215, 220] : [214, 223, 227], light + wwShade(x >> 2, y >> 2, 243, 3));
}
/** Glass mosaic: four small tiles per metre in close blues. */
function wwMosaic(x, y) {
  if ((x & 3) === 3 || (y & 3) === 3) return dustColor([102, 174, 204], wwShade(x, y, 244, 3));
  const tones = [[62, 150, 192], [68, 156, 196], [74, 162, 200], [80, 168, 204]];
  return dustColor(tones[dustGrain(x >> 2, y >> 2, 245, 4)], (x & 3) === 0 || (y & 3) === 0 ? 5 : 0);
}
/** Pale non-slip deck tiles with a quiet joint. */
function wwDeck(x, y) {
  if ((x & 7) === 7 || (y & 7) === 7) return dustColor([194, 202, 200], wwShade(x, y, 246, 3));
  return dustColor([216, 221, 217], wwShade(x >> 3, y >> 3, 247, 7) + wwShade(x >> 1, y >> 1, 248, 5));
}
/** Warm sand ceramic of the foyer and changing rooms. */
function wwCeramic(x, y) {
  if ((x & 7) === 7 || (y & 7) === 7) return dustColor([188, 176, 155], wwShade(x, y, 249, 3));
  return dustColor([201, 190, 168], wwShade(x >> 3, y >> 3, 250, 7) + wwShade(x >> 1, y >> 1, 251, 3));
}
/** Moulded flume plastic: one even colour with a faint moulded rib. */
const wwFlume = (base, salt) => (x, y) => dustColor(base, (y === 2 || y === 3 ? 12 : y === 15 ? -12 : 0) + wwShade(x >> 3, y >> 3, salt, 3));
/** Warm painted render on the masonry walls. */
function wwRender(x, y) {
  return dustColor([222, 207, 180], wwShade(x >> 2, y >> 2, 252, 5) + wwShade(x, y, 253, 3));
}
/** Clear hall glazing: a faint pane with a thin glazing bar on two edges. */
function wwGlass(x, y) {
  if (x === 0 || y === 0) return [232, 244, 248, 190];
  return [186, 226, 242, 62];
}
function wwPalmBark(x, y) {
  const ring = (y + (dustGrain(x >> 2, y >> 2, 254, 2))) % 4;
  return dustColor(ring === 3 ? [108, 78, 50] : ring === 0 ? [164, 124, 82] : [142, 104, 68], wwShade(x, y >> 1, 255, 9));
}
function wwPalmTop(x, y) {
  const d = Math.hypot(x - 7.5, y - 7.5);
  return dustColor((d | 0) % 3 === 0 ? [138, 104, 66] : [176, 140, 96], wwShade(x, y, 256, 7));
}
function wwPlanter(x, y) {
  if (y < 3) return dustColor([206, 128, 90], y === 0 ? 14 : y === 2 ? -22 : 0);
  return dustColor([184, 104, 72], wwShade(x >> 2, y >> 2, 257, 7));
}
function wwKiosk(x, y) {
  return dustColor((x & 3) === 3 ? [150, 108, 68] : [198, 150, 98], wwShade(x >> 2, y >> 3, 258, 11));
}
/** A stack of foam float mats, one colour per layer. */
function wwMats(x, y) {
  if ((y & 3) === 3) return dustColor([60, 70, 82], 0);
  const layers = [[34, 146, 208], [240, 184, 42], [222, 84, 66], [66, 170, 112]];
  return dustColor(layers[y >> 2], (y & 3) === 0 ? 18 : wwShade(x >> 2, y, 259, 5));
}

/** The foyer reception counter: glossy white front, teal kick band. */
function wwCounter(x, y) {
  if (y < 2) return dustColor([244, 248, 247], y === 0 ? 6 : -4);
  if (y > 11) return dustColor([24, 128, 150], y === 12 ? 22 : 0);
  return dustColor(x === 0 ? [208, 222, 224] : [228, 236, 236], wwShade(x >> 2, y >> 2, 262, 3));
}

// Bikini Bottom: flat cartoon colours with few grain levels, like the
// Waterworld finishes. Flecks, pits and chips come from a pure pixel hash.
const bbHash = (x, y, salt) => dustGrain(x, y, salt, 1000) / 1000;
/**
 * Coral pores: one candidate per 4px cell on a staggered grid, kept by hash
 * (about 60%) and nudged +-1px, so faces never knit into a regular checker.
 */
function bbCoralPore(x, y) {
  const cy = y >> 2, cx = (x + (cy & 1) * 2) >> 2;
  if (bbHash(cx, cy, 149) >= 0.6) return false;
  const jitter = dustGrain(cx, cy, 150, 9);
  const px = ((cx << 2) - (cy & 1) * 2 + 1 + (jitter % 3) - 1 + 16) & 15;
  const py = ((cy << 2) + 1 + ((jitter / 3) | 0) - 1 + 16) & 15;
  return x === px && y === py;
}
function bbSand(x, y) {
  // Every voxel repeats this tile, so shell flecks stay faint (a tint, not a
  // dot) and sparse enough never to line up into a visible lattice.
  const ripple = Math.round(4 * Math.sin((x + y) * 0.4));
  const base = [232, 220, 176], shade = ripple + dustGrain(x >> 1, y >> 1, 142, 7) - 3;
  const fleck = bbHash(x >> 1, y >> 1, 141);
  const shell = fleck < 0.02 ? [206, 216, 206] : fleck < 0.04 ? [238, 208, 192] : null;
  return dustColor(shell ?? base, shell ? 0 : shade);
}
function bbCoral(x, y) {
  if (bbCoralPore(x, y)) return dustColor([184, 86, 106], 0);
  if (bbCoralPore(x, y + 1)) return dustColor([246, 160, 174], 0);  // rim above the pore
  return dustColor([232, 122, 140], dustGrain(x >> 2, y >> 1, 151, 5) - 2);
}
function bbPineapple(x, y) {
  const a = (x + y) % 8;
  const b = (x - y + 16) % 8;
  if (a === 4 && b === 4) return dustColor([255, 241, 191], 0);
  if (a === 0 || b === 0) return dustColor([201, 122, 28], 0);
  return dustColor([240, 160, 48], 0);
}
function bbPineLeaf(x, y) {
  const lane = x % 4;
  if ((lane !== 1 && lane !== 2) || y < (x * 7) % 5) return [0, 0, 0, 0];   // ragged tips
  return lane === 2 ? dustColor([108, 192, 112], 0) : dustColor([63, 154, 74], 0);
}
function bbKelp(x, y) {
  const off = Math.abs(x - 7.5 - 2 * Math.sin(y * 0.8));
  if (off >= 4.5) return [0, 0, 0, 0];
  if (off < 1) return y % 8 === 3 ? dustColor([201, 180, 74], 0) : dustColor([79, 154, 90], 0);
  return dustColor([47, 111, 58], 0);
}
function bbMoai(x, y) {
  if (bbHash(x, y, 143) < 0.06) return dustColor([95, 115, 133], 0);
  return dustColor([125, 147, 166], dustGrain(x, y, 144, 17) - 8);
}
const BB_ROCK_TONES = [[128, 84, 56], [138, 90, 60], [148, 98, 66]];
function bbRock(x, y) {
  // Short hash-placed cracks inside the tile (never touching its edges).
  if (x > 1 && x < 14 && y > 1 && y < 14 && bbHash(x >> 2, y >> 2, 148) < 0.08
    && (x & 3) === ((y + (bbHash(x >> 2, y >> 2, 152) < 0.5 ? 0 : 2)) & 3)) return dustColor([94, 59, 39], 0);
  if (bbHash(x >> 1, y, 145) < 0.05) return dustColor([168, 118, 79], 0);   // 2x1 pebbles
  return dustColor(BB_ROCK_TONES[dustGrain(x >> 2, y >> 1, 145, 3)], 0);
}
function bbHull(x, y) {
  if (x % 8 === 1 && y % 4 === 2) return dustColor([46, 36, 26], 0);   // nails
  if (y % 8 === 2) return dustColor([63, 143, 138], 0);                // teal stripe
  if (y % 4 === 0) return dustColor([74, 56, 38], 0);                  // plank seam
  return dustColor([107, 82, 56], 0);
}
function bbChum(x, y) {
  if ((x === 2 || x === 13) && (y === 2 || y === 13)) return dustColor([201, 210, 214], 0);   // rivets
  if (x === 15 || y === 15) return dustColor([62, 72, 76], 0);
  if (x === 0 || y === 0) return dustColor([122, 138, 144], 0);
  return dustColor([93, 107, 112], 0);
}
function bbRoad(x, y) {
  // Warm blue-grey tarmac with sparse dark grit, clearly not ice.
  if (bbHash(x, y, 146) < 0.02) return dustColor([112, 124, 136], 0);
  return dustColor([132, 146, 160], dustGrain(x, y, 147, 13) - 6);
}
/** Clean pane for the Treedome and windows: faint cyan, no streaks, 1px top/left frame. */
function bbDomeGlass(x, y) {
  if (x === 0 || y === 0) return [214, 240, 248, 170];
  return [clamp255(190 + dustGrain(x >> 2, y >> 2, 153, 5)), 228, 240, 120];
}

// ------------------------------------------------------- Frontier v2 valley
// Warm late-summer palette: lush river meadow, sun-dried upland grass, ripe
// wheat rows, wet river mud, gravel tracks and a needle-strewn forest floor.
// Village, farm and works facades share the same low-sun warmth.

/** Earth under every Frontier grass lip: browner and drier than DIRT. */
function frontierSoil(x, y, salt) {
  const m = mottle(x, y, salt);
  const g = grain(x, y, salt + 1, 15) - 7;
  let r = 112 + m * 10 + g, gr = 84 + m * 8 + g * 0.7, b = 58 + m * 5 + (g >> 1);
  if (grain(x, y, salt + 2, 41) < 2) { r = 125; gr = 104; b = 82; }       // pebbles, low contrast
  return [clamp255(r), clamp255(gr), clamp255(b), 255];
}

function meadowTop(x, y) {
  const m = mottle(x, y, 160);
  const g = grain(x, y, 161, 17) - 8;
  // Olive late-summer meadow (the redesign references): green only in the
  // clover hollows, golden where the blades have dried.
  let r = 116 + m * 12 + (g >> 1), gr = 126 + m * 13 + g, b = 56 + m * 6 + (g >> 2);
  if (grain(x, y, 162, 31) < 2) { r *= 0.74; gr *= 0.82; b *= 0.72; }        // clover shade
  if (grain(x, y, 163, 47) === 0) { r = 222; gr = 196; b = 104; }             // buttercup
  else if (grain(x, y, 164, 61) === 0) { r = 226; gr = 220; b = 196; }        // daisy
  else if (grain(x, y, 165, 23) < 2) { r = 160; gr = 150; b = 78; }           // dry blade flecks
  return [clamp255(r), clamp255(gr), clamp255(b), 255];
}

function meadowSide(x, y) {
  const lip = 3 + grain(x, 0, 166, 3);
  if (y < lip - 1) { const p = meadowTop(x, y); return [p[0] * 0.9 | 0, p[1] * 0.92 | 0, p[2] * 0.88 | 0, 255]; }
  if (y < lip) return [80, 88, 42, 255];
  return frontierSoil(x, y, 167);
}

function dryGrassTop(x, y) {
  const m = mottle(x, y, 170);
  const g = grain(x, y, 171, 15) - 7;
  let r = 172 + m * 14 + g, gr = 150 + m * 12 + g, b = 80 + m * 8 + (g >> 1);
  if (tileNoise(x, y, 4, 172) > 0.72) { r -= 40; gr -= 22; b -= 8; }          // olive tufts
  if (grain(x, y, 173, 37) < 2) { r = 120; gr = 96; b = 58; }                 // bare soil
  if (grain(x, y, 174, 29) < 2) { r = 216; gr = 188; b = 116; }               // bleached stalks
  return [clamp255(r), clamp255(gr), clamp255(b), 255];
}

function dryGrassSide(x, y) {
  const lip = 2 + grain(x, 0, 175, 3);
  if (y < lip - 1) { const p = dryGrassTop(x, y); return [p[0] * 0.9 | 0, p[1] * 0.9 | 0, p[2] * 0.88 | 0, 255]; }
  if (y < lip) return [118, 98, 56, 255];
  return frontierSoil(x, y, 176);
}

/** Ripe wheat drills: furrows every 4px with ears catching the low sun. */
function fieldWheatTop(x, y) {
  const row = x & 3;
  if (row === 0) return frontierSoil(x, y, 180);                              // furrow
  const g = grain(x, y, 181, 13) - 6;
  let r = 214 + g, gr = 178 + g, b = 92 + (g >> 1);
  if (row === 1) { r -= 26; gr -= 26; b -= 16; }                               // stalk shade
  if (((y + grain(x >> 2, 0, 182, 4)) & 3) === 0) { r += 18; gr += 14; b += 6; } // ears
  return [clamp255(r), clamp255(gr), clamp255(b), 255];
}

function fieldWheatSide(x, y) {
  if (y < 6) {
    const g = grain(x, y, 183, 11) - 5;
    const stalk = (x + (y >> 1)) & 1;
    return dustColor(stalk ? [198, 162, 82] : [168, 132, 66], g);
  }
  if (y === 6) return [104, 86, 50, 255];
  return frontierSoil(x, y, 184);
}

function mud(x, y) {
  const m = mottle(x, y, 186);
  const g = grain(x, y, 187, 11) - 5;
  let r = 86 + m * 9 + g, gr = 68 + m * 7 + g, b = 50 + m * 5 + (g >> 1);
  if (tileNoise(x, y, 4, 188) > 0.74) { r -= 16; gr -= 12; b -= 6; }           // wet hollow
  if (tileNoise(x, y, 2, 189) > 0.9) { r += 34; gr += 32; b += 30; }           // sky glint
  return [clamp255(r), clamp255(gr), clamp255(b), 255];
}

function scorchedEarth(x, y) {
  const m = mottle(x, y, 190);
  const g = grain(x, y, 191, 9) - 4;
  let v = 46 + m * 10 + g;
  let r = v + 6, gr = v + 2, b = v - 2;
  if (grain(x, y, 192, 53) < 2) { r = 168; gr = 82; b = 34; }                 // embers
  else if (grain(x, y, 193, 37) < 2) { r = 112; gr = 104; b = 96; }           // ash
  return [clamp255(r), clamp255(gr), clamp255(b), 255];
}

/** Track gravel: rounded stones on fine grit, warmer than MC_GRAVEL. */
function gravel(x, y) {
  const cell = grain(x >> 1, y >> 1, 195, 7);
  const g = grain(x, y, 196, 9) - 4;
  let v = 134 + cell * 7 + g;
  if (((x ^ y) & 3) === 0 && cell > 4) v -= 26;                                // stone shadow
  return [clamp255(v + 8), clamp255(v + 2), clamp255(v - 8), 255];
}

function pineNeedles(x, y) {
  const m = mottle(x, y, 198);
  const g = grain(x, y, 199, 13) - 6;
  let r = 112 + m * 12 + g, gr = 78 + m * 8 + g, b = 44 + m * 5;
  const d = (x * 3 + y * 5 + grain(x >> 2, y >> 2, 200, 7)) % 7;
  if (d === 0) { r += 30; gr += 22; b += 10; }                                 // fresh needles
  if (grain(x, y, 201, 59) < 2) { r = 70; gr = 50; b = 32; }                   // cone
  return [clamp255(r), clamp255(gr), clamp255(b), 255];
}

/** Frontier broadleaf (LEAVES remap): the generic leaf cutouts in late-summer olive. */
function frontierLeaves(x, y) {
  const leaf = leaves(x, y);
  if (!leaf[3]) return leaf;
  const cluster = ((x >> 1) * 13 ^ (y >> 1) * 23 ^ ((x + y) >> 2) * 7) % 3;
  const base = [[44, 60, 30], [58, 76, 36], [76, 92, 44]][cluster];
  const shade = (leaf[0] - [42, 55, 70][cluster]);
  return [clamp255(base[0] + shade), clamp255(base[1] + shade), clamp255(base[2] + (shade >> 1)), 255];
}

/** Redrock strata: deep red sandstone in thin wavy beds with darker partings. */
function redrockStrata(x, y) {
  const drift = [0, 1, 1, 2, 1, 0, -1, -1, -2, -1, 0, 1, 1, 0, -1, 0][x];
  const bed = (y + drift + 16) & 15;
  const tone = [6, 9, 4, -3, -8, -2, 3, 7, 5, 0, -6, -10, -4, 2, 5, 3][bed];
  const grain = dustGrain(x, y, 231, 13) - 6;
  if (bed === 11 && dustGrain(x, y, 232, 5) < 3) return dustColor([112, 52, 34], grain >> 1);   // parting line
  return dustColor([166, 82, 52], tone + grain);
}

/** Redrock sand: warm orange wind-blown sand with fine ripples and dark grit. */
function redrockSand(x, y) {
  const ripple = ((y * 2 + (x >> 2) + dustGrain(x >> 3, y >> 3, 233, 3)) & 7) === 0 ? -6 : 0;
  const grain = dustGrain(x, y, 234, 11) - 5;
  let c = dustColor([212, 146, 94], grain + ripple);
  if (dustGrain(x, y, 235, 61) === 0) c = dustColor([150, 92, 60], 0);
  return c;
}

/** Redrock cap-rock band: pale cream sandstone, natural (no masonry joints), faint cross-bedding. */
function redrockBand(x, y) {
  const cross = ((x + y * 2 + dustGrain(x >> 2, 0, 236, 4)) % 9) === 0 ? -6 : 0;
  const grain = dustGrain(x, y, 237, 9) - 4;
  const mottle = dustGrain(x >> 2, y >> 2, 238, 7) - 3;
  return dustColor([214, 184, 140], grain + mottle + cross);
}

/** Redrock sage: the leaf cutout in dusty grey-green, sun-bleached at the tips. */
function redrockSage(x, y) {
  const leaf = leaves(x, y);
  if (!leaf[3]) return leaf;
  const cluster = ((x >> 1) * 7 ^ (y >> 1) * 17 ^ ((x + y) >> 2) * 5) % 3;
  const base = [[92, 104, 70], [112, 122, 82], [132, 136, 96]][cluster];
  const shade = (leaf[0] - [42, 55, 70][cluster]);
  return [clamp255(base[0] + shade), clamp255(base[1] + shade), clamp255(base[2] + (shade >> 1)), 255];
}

/** Dense conifer foliage: opaque, cool dark greens with needle highlights. */
function pineLeaves(x, y) {
  const cluster = (((x >> 1) * 11 ^ (y >> 1) * 19 ^ ((x - y + 16) >> 2) * 5) >>> 0) % 3;
  const base = [[30, 66, 42], [38, 80, 50], [48, 94, 58]][cluster];
  const shade = grain(x, y, 205, 13) - 6;
  if (grain(x, y, 206, 17) < 2) return dustColor([18, 40, 28], 0);           // depth gaps
  return dustColor(base, shade);
}

function birchSide(x, y) {
  const g = grain(x, y, 208, 9) - 4;
  let r = 222 + g, gr = 218 + g, b = 204 + g;
  const band = (y + grain(x >> 2, 0, 209, 5)) % 7;
  if (band === 0 && grain(x, y, 210, 3) < 2) { r = 46; gr = 44; b = 40; }      // lenticel dashes
  if (grain(x, y, 211, 71) < 2) { r = 70; gr = 62; b = 54; }                   // knot
  return [clamp255(r), clamp255(gr), clamp255(b), 255];
}

function birchTop(x, y) {
  const d = Math.hypot(x - 7.5, y - 7.5);
  if (d > 6.8) return dustColor([214, 210, 196], grain(x, y, 212, 7) - 3);
  const ring = (d * 1.8) | 0;
  return dustColor(ring & 1 ? [196, 168, 118] : [214, 188, 136], grain(x, y, 213, 5) - 2);
}

/** Lime-washed plaster over rubble: soft cream with faint trowel clouds. */
function whitePlaster(x, y) {
  const m = mottle(x, y, 215);
  let r = 226 + m * 8, gr = 218 + m * 8, b = 198 + m * 7;
  if (tileNoise(x, y, 4, 216) > 0.82) { r -= 22; gr -= 22; b -= 20; }          // weathering
  if (grain(x, y, 217, 89) === 0) { r -= 40; gr -= 40; b -= 36; }              // chip
  return [clamp255(r), clamp255(gr), clamp255(b), 255];
}

/** Overlapping clay pantiles in 4px courses, offset every other course. */
function terracottaRoof(x, y) {
  const course = y >> 2, ly = y & 3;
  const tile = ((x + (course & 1) * 2) >> 2);
  const tone = grain(tile, course, 219, 5) * 6;
  let r = 178 + tone, gr = 86 + tone * 0.5, b = 52;
  if (ly === 3) { r = 112; gr = 52; b = 34; }                                  // course shadow
  else if (ly === 0) { r += 20; gr += 12; b += 8; }                            // tile lip
  if (((x + (course & 1) * 2) & 3) === 0) { r -= 24; gr -= 14; b -= 8; }       // gap
  return [clamp255(r), clamp255(gr), clamp255(b), 255];
}

/** Dry-laid field stone: irregular grey cobbles with dark joints. */
function cobbleWall(x, y) {
  const course = y >> 2;
  const shift = cobbleShift(y);
  if (cobbleJoint(x, y)) return dustColor([70, 68, 64], grain(x, y, 222, 7) - 3);
  const stoneTone = grain((x + shift) >> 2, course, 223, 5) * 9;
  const base = grain((x + shift) >> 2, course, 224, 3) === 0 ? [150, 138, 118] : [132, 132, 128];
  return dustColor(base, stoneTone - 18 + grain(x, y, 225, 9) - 4 + ((y & 3) === 0 ? 10 : 0));
}

/** Heavy timber frame: vertical boards with deep grain and iron spikes. */
function timber(x, y) {
  const board = x >> 2;
  const tone = grain(board, 0, 227, 7) * 5;
  let r = 120 + tone, gr = 84 + tone * 0.8, b = 52 + tone * 0.4;
  if (boardColumnJoint(x)) { r = 64; gr = 44; b = 28; }                        // board seam
  else { const fiber = tileNoise(x * 4 + board, y, 4, 228) - 0.5; r += fiber * 26; gr += fiber * 18; }
  if ((x & 3) === 1 && (y === 2 || y === 13)) { r = 72; gr = 74; b = 78; }      // spikes
  return [clamp255(r), clamp255(gr), clamp255(b), 255];
}

/** Galvanised corrugated sheet with grey-blue ridges and drip streaks. */
function corrugatedSteel(x, y) {
  const ridge = x & 3;
  let r = 138, gr = 146, b = 150;
  if (ridge === 0) { r -= 40; gr -= 40; b -= 38; }
  else if (ridge === 2) { r += 26; gr += 26; b += 26; }
  const streak = tileNoise(x, y >> 2, 4, 230);
  if (streak > 0.74) { r += 28; gr += 4; b -= 22; }                            // rust drip
  const g = grain(x, y, 231, 9) - 4;
  return [clamp255(r + g), clamp255(gr + g), clamp255(b + g), 255];
}

/** Smoke-stained engineering brick for the Kessler Works stacks and halls. */
function sootBrick(x, y) {
  const row = y >> 2;
  const offset = (row & 1) * 4;
  if (sootBrickJoint(x, y)) return dustColor([46, 40, 38], grain(x, y, 233, 5) - 2);
  const brickTone = grain((x + offset) >> 3, row, 234, 5) * 6;
  const soot = tileNoise(x, y, 8, 235) * 46;
  return dustColor([132 - soot, 70 - soot * 0.5, 54 - soot * 0.4], brickTone - 12 + grain(x, y, 236, 7) - 3);
}

// -------------------------------------- Conquest surface zoning & cliff strata

/** Poured temperate concrete (no 1 m block-edge ring; matches CONCRETE mean tone). */
function concSlab(x, y) {
  const m = mottle(x, y, 601);
  let v = 169 + m * 10 + (grain(x, y, 602, 9) - 4);
  if (grain(x, y, 603, 61) === 0) v -= 15;
  if (tileNoise(x, y, 2, 604) > 0.89) v += 7;
  return [clamp255(v), clamp255(v + 2), clamp255(v + 4), 255];
}

/** Sun-baked desert buff concrete for Redrock Dam, Radar & desert airbases. */
function redrockConcrete(x, y) {
  const m = mottle(x, y, 621);
  let v = 172 + m * 10 + (grain(x, y, 622, 9) - 4);
  if (grain(x, y, 623, 59) === 0) v -= 15;
  if (tileNoise(x, y, 2, 624) > 0.88) v += 7;
  return [clamp255(v + 5), clamp255(v - 1), clamp255(v - 12), 255];
}

/** Expansion joint on a 4 m slab: dark sealed groove + lit arris (y=15 low-x, x=0 low-z). */
function concJoint(baseFn, x, y, alongX, alongZ, salt) {
  const c = baseFn(x, y);
  const gap = (alongX && y === 15) || (alongZ && x === 0);
  const arris = (alongX && y === 14) || (alongZ && x === 1);
  const d = gap ? -38 + grain(x, y, salt, 9) : arris ? 11 : 0;
  return [clamp255(c[0] + d), clamp255(c[1] + d), clamp255(c[2] + d), 255];
}

/** Resurfaced/aged concrete slab patch (slightly darker and finer). */
function concPatch(baseFn, x, y, salt) {
  const c = baseFn(x, y);
  const d = -13 + (grain(x, y, salt, 5) - 2);
  return [clamp255(c[0] + d), clamp255(c[1] + d), clamp255(c[2] + d + 1), 255];
}

/** Soft-edged oil/hydraulic stain soaked into an airbase or dam deck. */
function concStain(baseFn, x, y, salt) {
  const c = baseFn(x, y);
  const reach = Math.hypot((x - 7) * 1.1, y - 8) + (tileNoise(x, y, 4, salt) - 0.5) * 7;
  const dark = Math.max(0, Math.min(1, (6.5 - reach) / 3)) * 34;
  return [clamp255(c[0] - dark), clamp255(c[1] - dark), clamp255(c[2] - dark * 0.86), 255];
}

/**
 * Poured-concrete vertical formwork lift seam: recessed horizontal pour joint
 * at the lower course edge (y=15), catch-light lip (y=14), subtle plywood
 * panel seam, recessed tie-rod cone holes and gentle weathering streaks.
 */
function concSeam(baseFn, x, y, salt) {
  const c = baseFn(x, y);
  const panel = x === 0 ? -9 : x >= 8 ? 3 : -2;
  const streak = tileNoise(x, y >> 2, 4, salt) > 0.72 ? -10 : 0;
  const tie = (x === 4 || x === 12) && y === 7 ? -26 : (x === 4 || x === 12) && y === 8 ? 8 : 0;
  const lift = y === 15 ? -34 + grain(x, y, salt + 1, 7) : y === 14 ? 11 : 0;
  const d = lift || (panel + streak + tie);
  return [clamp255(c[0] + d), clamp255(c[1] + d), clamp255(c[2] + d), 255];
}

/** Weathered airfield runway/helipad/motor-pool line paint with worn aggregate scuffs. */
function runwayMarking(x, y) {
  const scuff = tileNoise(x, y, 4, 609) > 0.72 ? -16 : 0;
  const chip = grain(x, y, 608, 41) === 0 ? -34 : 0;
  const v = grain(x, y, 610, 7) - 3 + mottle(x, y, 611) * 5 + scuff + chip;
  return [clamp255(212 + v), clamp255(210 + v), clamp255(200 + v), 255];
}

/** Resurfaced/tar-sealed asphalt patch breaking up long roads and runways. */
function asphaltPatch(x, y) {
  const n = grain(x, y, 612, 9) - 4 + mottle(x, y, 613) * 5;
  const speck = grain(x, y, 614, 23) === 0 ? 12 : 0;
  return [clamp255(61 + n + speck), clamp255(64 + n + speck), clamp255(67 + n + speck), 255];
}

/**
 * Tyre touchdown skid marks along the runway axis (on top faces, tile u/x runs
 * along world +Z, matching the north-south HQ runways).
 */
function asphaltSkid(x, y) {
  const c = asphalt(x, y);
  const lane = grain(0, y, 615, 7);
  const streak = lane < 3 ? -14 - (grain(x >> 2, y, 616, 7)) : 0;
  return [clamp255(c[0] + streak), clamp255(c[1] + streak), clamp255(c[2] + streak), 255];
}

/** Desert canyon dust drifted across Redrock asphalt highways and runways. */
function redrockAsphaltDust(x, y) {
  const c = asphalt(x, y);
  const fine = tileNoise(x, y, 2, 628);
  const wisp = tileNoise(x, y >> 1, 4, 629);
  const drift = 0.08 + Math.max(0, fine * 0.55 + wisp * 0.45 - 0.35) * 0.24;
  return [
    clamp255(c[0] + (164 - c[0]) * drift),
    clamp255(c[1] + (126 - c[1]) * drift),
    clamp255(c[2] + (96 - c[2]) * drift),
    255,
  ];
}

// --------------------------------------------------- Ironfjord (Nordic Alpine)
// Sunlit glacial snowfields, sapphire glacier ice, dark wet Norwegian fjord
// gneiss & alpine granite, frosted tundra, snow-laden spruce, dark slate &
// patinated copper roofs, Falu-red/ochre/tarred timber and weathered arctic
// naval concrete with expansion joints, frost drifts and oil stains.

function fjordSnow(x, y) {
  const m = mottle(x, y, 401);
  const wave = Math.sin(((x + y * 2) / 16) * Math.PI * 2) * 5;
  const g = grain(x, y, 402, 7) - 3;
  let r = 225 + m * 10 + wave * 0.8 + g;
  let gr = 233 + m * 9 + wave * 0.9 + g;
  let b = 243 + m * 7 + wave + g;
  if (grain(x, y, 403, 47) === 0) { r += 10; gr += 10; b += 8; }                // ice crystal glint
  return [clamp255(r), clamp255(gr), clamp255(b), 255];
}

function fjordSnowDrift(x, y) {
  const drift = [0, 0, 1, 1, 0, -1, -1, 0][x >> 1];
  const layer = (y + drift + 16) & 7;
  const band = [5, 7, 3, -3, -9, -6, -1, 3][layer];
  const m = mottle(x, y, 404) * 7 + (grain(x, y, 405, 7) - 3);
  return [clamp255(216 + band + m), clamp255(226 + band * 0.9 + m), clamp255(239 + band * 0.7 + m), 255];
}

function fjordSnowCrust(x, y) {
  const m = mottle(x, y, 406);
  const ridge = Math.sin(((x * 2 - y) / 16) * Math.PI * 2);
  const g = grain(x, y, 407, 7) - 3;
  const s = ridge > 0.45 ? 11 : ridge < -0.55 ? -13 : ridge * 6;
  return [clamp255(212 + m * 10 + s + g), clamp255(225 + m * 9 + s * 0.9 + g), clamp255(240 + m * 7 + s * 0.7 + g), 255];
}

function fjordIce(x, y) {
  const m = mottle(x, y, 408);
  const g = grain(x, y, 409, 9) - 4;
  let r = 126 + m * 18 + g, gr = 182 + m * 16 + g, b = 214 + m * 14 + g;
  const crack = ((x * 2 + y + (grain(x >> 2, y >> 2, 410, 3) - 1)) & 15);
  if (crack === 0 && tileNoise(x, y, 4, 411) > 0.35) { r = 204; gr = 232; b = 246; } // frost pressure vein
  else if (crack === 8 && tileNoise(x, y, 4, 412) > 0.42) { r -= 38; gr -= 36; b -= 30; } // sapphire fracture
  return [clamp255(r), clamp255(gr), clamp255(b), 255];
}

function fjordIceCliff(x, y) {
  const m = mottle(x, y, 413);
  const g = grain(x, y, 414, 7) - 3;
  const facet = Math.sin(((x * 2 + y * 3) / 16) * Math.PI * 2) * 7
    + Math.cos(((x * 3 - y * 2) / 16) * Math.PI * 2) * 5;
  let r = 122 + m * 16 + facet * 0.85 + g;
  let gr = 180 + m * 15 + facet * 0.9 + g;
  let b = 214 + m * 12 + facet * 0.75 + g;
  const vein = ((x * 2 + y + (grain(x >> 2, y >> 2, 415, 3) - 1)) & 15);
  if (vein === 0 && tileNoise(x, y, 4, 411) > 0.46) { r += 26; gr += 22; b += 15; }  // translucent frost fracture
  else if (vein === 9 && tileNoise(x, y, 4, 412) > 0.48) { r -= 20; gr -= 15; b -= 8; } // deep sapphire facet shadow
  else if (grain(x, y, 403, 53) === 0) { r += 16; gr += 14; b += 10; }              // ice crystal glint
  return [clamp255(r), clamp255(gr), clamp255(b), 255];
}

function fjordFrostSnow(x, y) {
  const m = mottle(x, y, 416);
  const g = grain(x, y, 417, 11) - 5;
  let r = 196 + m * 14 + g, gr = 208 + m * 13 + g, b = 222 + m * 11 + g;
  if (grain(x, y, 418, 29) === 0) { r = 116; gr = 124; b = 134; }               // exposed slate grit
  else if (tileNoise(x, y, 4, 419) > 0.74) { r += 20; gr += 20; b += 18; }      // snow drift patch
  return [clamp255(r), clamp255(gr), clamp255(b), 255];
}

function fjordPermafrost(x, y) {
  const m = mottle(x, y, 420);
  const g = grain(x, y, 421, 13) - 6;
  let r = 74 + m * 10 + g, gr = 68 + m * 9 + g, b = 66 + m * 8 + g;
  if (grain(x, y, 422, 37) === 0) { r = 122; gr = 126; b = 132; }               // granite grit
  else if (grain(x, y, 423, 53) === 0) { r = 166; gr = 176; b = 186; }          // frost vein
  return [clamp255(r), clamp255(gr), clamp255(b), 255];
}

function fjordTundraTop(x, y) {
  const m = mottle(x, y, 424);
  const g = grain(x, y, 425, 13) - 6;
  let r = 76 + m * 12 + (g >> 1), gr = 98 + m * 14 + g, b = 72 + m * 9 + (g >> 1);
  if (tileNoise(x, y, 4, 426) > 0.72) { r = 178 + m * 8; gr = 190 + m * 8; b = 198 + m * 6; } // rime frost patch
  else if (grain(x, y, 427, 23) < 2) { r = 112 + g; gr = 126 + g; b = 98 + g; } // pale lichen
  return [clamp255(r), clamp255(gr), clamp255(b), 255];
}

function fjordTundraSide(x, y) {
  const lip = 3 + grain(x, 0, 428, 3);
  if (y < lip - 1) { const p = fjordTundraTop(x, y); return [p[0] * 0.92 | 0, p[1] * 0.93 | 0, p[2] * 0.94 | 0, 255]; }
  if (y < lip) return [56, 70, 58, 255];
  return fjordPermafrost(x, y);
}

function fjordHeatherTop(x, y) {
  const m = mottle(x, y, 429);
  const g = grain(x, y, 430, 13) - 6;
  let r = 132 + m * 14 + g, gr = 120 + m * 12 + g, b = 92 + m * 9 + (g >> 1);
  if (tileNoise(x, y, 4, 431) > 0.68) { r = 190 + m * 8; gr = 200 + m * 8; b = 208 + m * 6; } // snow-frost dusting
  else if (grain(x, y, 432, 19) < 2) { r -= 28; gr -= 24; b -= 18; }            // dark heather tufts
  return [clamp255(r), clamp255(gr), clamp255(b), 255];
}

function fjordHeatherSide(x, y) {
  const lip = 2 + grain(x, 0, 433, 3);
  if (y < lip - 1) { const p = fjordHeatherTop(x, y); return [p[0] * 0.92 | 0, p[1] * 0.92 | 0, p[2] * 0.93 | 0, 255]; }
  if (y < lip) return [84, 78, 66, 255];
  return fjordPermafrost(x, y);
}

function fjordGranite(x, y) {
  const m = mottle(x, y, 434);
  let v = 98 + m * 16 + (grain(x, y, 435, 13) - 6);
  if (tileNoise(x, y, 2, 436) > 0.84) v += 16;                                  // pale quartz flecks
  if (grain(x, y, 437, 43) === 0) v -= 24;                                      // biotite pits
  return [clamp255(v - 2), clamp255(v + 4), clamp255(v + 12), 255];
}

function fjordGraniteSnow(x, y) {
  const cover = tileNoise(x, y, 8, 438) * 0.65 + tileNoise(x, y, 4, 439) * 0.35;
  if (cover < 0.28) return fjordGranite(x, y);
  const s = fjordSnow(x, y);
  if (cover < 0.36) {
    const r = fjordGranite(x, y);
    return [(s[0] + r[0]) >> 1, (s[1] + r[1]) >> 1, (s[2] + r[2]) >> 1, 255];
  }
  return s;
}

function fjordCliff(x, y) {
  const m = mottle(x, y, 440);
  let v = 84 + m * 16 + (grain(x, y, 441, 13) - 6);
  if (tileNoise(x, y, 4, 442) > 0.72) v += 18;                                  // pale gneiss quartz bands
  else if (grain(x, y, 446, 31) === 0) v -= 14;                                 // dark mica flecks
  if (grain(x, y, 443, 41) === 0) return [162, 178, 194, 255];                  // alpine frost grain
  return [clamp255(v - 3), clamp255(v + 3), clamp255(v + 13), 255];
}

function fjordCliffStrata(x, y) {
  const fold = Math.sin(((y * 2 + x) / 16) * Math.PI * 2) * 7
    + Math.sin(((y - x * 2) / 16) * Math.PI * 2) * 4;
  const m = mottle(x, y, 445) * 14 + (grain(x, y, 444, 13) - 6);
  let v = 80 + fold + m;
  if (tileNoise(x, y, 4, 442) > 0.74) v += 18;                                  // pale metamorphic quartz vein
  else if (grain(x, y, 446, 37) === 0) v -= 16;                                 // dark gneiss cleavage grain
  if (tileNoise(x, y, 4, 447) > 0.78 && grain(x, y, 446, 3) === 0) {
    return [168, 184, 198, 255];                                                // windblown rime-frost grain
  }
  return [clamp255(v - 3), clamp255(v + 3), clamp255(v + 13), 255];
}

function fjordAshlar(x, y) {
  if (sandstoneJoint(x, y)) return dustColor([96, 104, 114], grain(x, y, 447, 7) - 3);
  const blockTone = (grain((x + (y >> 3) * 8) >> 4, y >> 3, 448, 5) - 2) * 5;
  const bevel = (y & 7) === 0 ? 10 : (y & 7) === 6 ? -8 : 0;
  const v = 148 + blockTone + bevel + mottle(x, y, 449) * 7 + (grain(x, y, 450, 7) - 3);
  return [clamp255(v - 4), clamp255(v + 1), clamp255(v + 9), 255];
}

function fjordGravel(x, y) {
  const cell = grain(x >> 1, y >> 1, 451, 7);
  const g = grain(x, y, 452, 9) - 4;
  let v = 104 + cell * 8 + g;
  if (((x ^ y) & 3) === 0 && cell > 4) v -= 22;
  if (grain(x, y, 453, 29) === 0) v += 36;                                      // frost grit
  return [clamp255(v - 2), clamp255(v + 2), clamp255(v + 9), 255];
}

function fjordSlush(x, y) {
  const m = mottle(x, y, 454);
  const g = grain(x, y, 455, 11) - 5;
  let r = 64 + m * 10 + g, gr = 70 + m * 10 + g, b = 78 + m * 10 + g;
  if (tileNoise(x, y, 4, 456) > 0.72) { r += 48; gr += 56; b += 64; }           // icy slush puddle glint
  return [clamp255(r), clamp255(gr), clamp255(b), 255];
}

function fjordNeedles(x, y) {
  const m = mottle(x, y, 457);
  if (tileNoise(x, y, 4, 458) > 0.72) return fjordFrostSnow(x, y);
  const g = grain(x, y, 459, 11) - 5;
  let r = 82 + m * 10 + g, gr = 68 + m * 8 + g, b = 56 + m * 6;
  if ((x * 3 + y * 5) % 7 === 0) { r += 18; gr += 14; b += 10; }
  return [clamp255(r), clamp255(gr), clamp255(b), 255];
}

function fjordPine(x, y) {
  const cluster = (((x >> 1) * 11 ^ (y >> 1) * 19 ^ ((x - y + 16) >> 2) * 5) >>> 0) % 3;
  const base = [[22, 50, 42], [30, 64, 52], [40, 78, 62]][cluster];
  const shade = grain(x, y, 460, 11) - 5;
  if (y < 4 && tileNoise(x, y, 4, 461) > 0.62) return dustColor([204, 218, 230], shade); // snow-rimmed upper bough
  if (grain(x, y, 462, 13) === 0) return dustColor([196, 212, 224], shade);              // frost-dusted tips
  if (grain(x, y, 463, 17) < 2) return [14, 34, 28, 255];                                // deep bough gap
  return dustColor(base, shade);
}

function fjordPineTop(x, y) {
  if (tileNoise(x, y, 4, 464) > 0.44) return fjordSnow(x, y);
  return fjordPine(x, y);
}

function fjordLeaves(x, y) {
  const leaf = leaves(x, y);
  if (!leaf[3]) return leaf;
  const cluster = ((x >> 1) * 13 ^ (y >> 1) * 23 ^ ((x + y) >> 2) * 7) % 3;
  const base = [[62, 82, 74], [82, 102, 94], [116, 134, 126]][cluster];
  const shade = leaf[0] - [42, 55, 70][cluster];
  return [clamp255(base[0] + shade), clamp255(base[1] + shade), clamp255(base[2] + (shade >> 1)), 255];
}

function fjordSlateRoof(x, y) {
  const course = y >> 2, ly = y & 3;
  if (roofJoint(x, y)) return dustColor([34, 40, 50], grain(x, y, 465, 5) - 2);
  const tile = (x + (course & 1) * 8) >> 3;
  const tone = (grain(tile, course, 466, 5) - 2) * 5;
  const lip = ly === 0 ? 12 : 0;
  const g = grain(x, y, 467, 7) - 3 + mottle(x, y, 468) * 5;
  return [clamp255(54 + tone + lip + g), clamp255(62 + tone + lip + g), clamp255(74 + tone + lip + g), 255];
}

function fjordSlateSnow(x, y) {
  const ly = y & 3;
  if (ly <= 1 && tileNoise(x, y, 4, 469) > 0.36) return fjordSnow(x, y);
  return fjordSlateRoof(x, y);
}

function fjordCopperRoof(x, y) {
  const seam = x & 3;
  const m = mottle(x, y, 470) * 12 + (grain(x, y, 471, 7) - 3);
  const delta = seam === 0 ? -24 : seam === 1 ? 16 : 0;
  return [clamp255(70 + delta + m), clamp255(114 + delta + m), clamp255(110 + delta + m), 255];
}

function fjordDarkTimber(x, y) {
  const board = x >> 2;
  const tone = (grain(board, 0, 472, 5) - 2) * 4;
  if (boardColumnJoint(x)) return [36, 30, 28, 255];
  const fiber = (tileNoise(x * 4 + board, y, 4, 473) - 0.5) * 18;
  let r = 62 + tone + fiber, g = 54 + tone * 0.9 + fiber * 0.85, b = 48 + tone * 0.8 + fiber * 0.7;
  if ((x & 3) === 1 && (y === 2 || y === 13)) { r = 84; g = 88; b = 94; }
  return [clamp255(r), clamp255(g), clamp255(b), 255];
}

function fjordHoneyPlank(x, y) {
  const board = (y >> 2) & 3;
  const tone = (grain(board, 0, 474, 7) - 3) * 4;
  if (boardRowJoint(x, y)) return [108, 82, 54, 255];
  const fiber = (tileNoise(x, y * 4 + board * 5, 4, 475) - 0.5) * 20;
  const g = grain(x, y, 476, 7) - 3;
  return [clamp255(172 + tone + fiber + g), clamp255(138 + tone * 0.85 + fiber * 0.8 + g), clamp255(96 + tone * 0.6 + g), 255];
}

function fjordFaluTimber(x, y) {
  const board = x >> 2;
  const tone = (grain(board, 0, 477, 5) - 2) * 5;
  if (boardColumnJoint(x)) return [78, 24, 22, 255];
  const fiber = (tileNoise(x * 4 + board, y, 4, 478) - 0.5) * 18;
  const g = grain(x, y, 479, 7) - 3;
  let r = 144 + tone + fiber + g, gr = 48 + tone * 0.4 + fiber * 0.4, b = 42 + tone * 0.3 + fiber * 0.3;
  if (y === 14 && grain(x, 0, 480, 3) === 0) { r += 26; gr += 36; b += 40; }    // faint bottom frost rim
  return [clamp255(r), clamp255(gr), clamp255(b), 255];
}

function fjordOchreTimber(x, y) {
  const n = grain(x, y, 481, 9) - 4 + mottle(x, y, 482) * 7;
  const clap = sidingJoint(x, y) ? -28 : (y & 7) === 0 ? 12 : 0;
  return [clamp255(188 + n + clap), clamp255(146 + n + clap), clamp255(74 + n + clap), 255];
}

function fjordFrostPlaster(x, y) {
  const m = mottle(x, y, 483);
  const g = grain(x, y, 484, 7) - 3;
  let r = 218 + m * 8 + g, gr = 224 + m * 8 + g, b = 230 + m * 7 + g;
  if (tileNoise(x, y, 4, 485) > 0.84) { r -= 18; gr -= 16; b -= 14; }
  return [clamp255(r), clamp255(gr), clamp255(b), 255];
}

function fjordBrick(x, y) {
  const course = (y >> 2) & 7;
  const headOff = (course & 1) * 4;
  if (brickJoint(x, y)) {
    const m = grain(x, y, 486, 7) - 3;
    return [clamp255(162 + m), clamp255(166 + m), clamp255(172 + m), 255];
  }
  const brickCol = ((x + headOff) >> 3) & 1;
  const tone = grain(brickCol, course, 487, 11) * 3;
  const fleck = grain(x, y, 488, 11) - 5 + mottle(x, y, 489) * 5;
  let r = 122 + tone + fleck, gr = 64 + tone * 0.6 + fleck * 0.5, b = 56 + fleck * 0.5;
  if ((y & 3) === 0) { r -= 12; gr -= 7; b -= 6; }
  return [clamp255(r), clamp255(gr), clamp255(b), 255];
}

function fjordCobble(x, y) {
  const course = y >> 2;
  const shift = cobbleShift(y);
  if (cobbleJoint(x, y)) return dustColor([58, 64, 72], grain(x, y, 490, 7) - 3);
  const stoneTone = grain((x + shift) >> 2, course, 491, 5) * 8 - 16;
  const base = grain((x + shift) >> 2, course, 492, 3) === 0 ? [124, 130, 138] : [104, 112, 122];
  return dustColor(base, stoneTone + grain(x, y, 493, 9) - 4 + ((y & 3) === 0 ? 10 : 0));
}

function fjordConcrete(x, y) {
  const m = mottle(x, y, 494);
  let v = 148 + m * 10 + (grain(x, y, 495, 9) - 4);
  if (grain(x, y, 496, 61) === 0) v -= 16;
  if (tileNoise(x, y, 2, 497) > 0.88) v += 8;
  return [clamp255(v - 3), clamp255(v + 2), clamp255(v + 8), 255];
}

function fjordConcJoint(x, y, alongX, alongZ) {
  const c = fjordConcrete(x, y);
  const gap = (alongX && y === 15) || (alongZ && x === 0);
  const arris = (alongX && y === 14) || (alongZ && x === 1);
  const d = gap ? -36 + grain(x, y, 498, 9) : arris ? 13 : 0;
  return [clamp255(c[0] + d), clamp255(c[1] + d), clamp255(c[2] + d + (arris ? 4 : 0)), 255];
}

function fjordConcFrost(x, y) {
  const c = fjordConcrete(x, y);
  const frost = Math.max(0, (tileNoise(x, y, 4, 499) - 0.35) / 0.65);
  return [
    clamp255(c[0] + (214 - c[0]) * frost * 0.72),
    clamp255(c[1] + (224 - c[1]) * frost * 0.72),
    clamp255(c[2] + (236 - c[2]) * frost * 0.72),
    255,
  ];
}

/** Frontier stratified mountain granite cliff face (STONE side). */
function frontierCliffStone(x, y) {
  const drift = [0, 0, 1, 1, 1, 0, 0, -1, -1, -1, 0, 0, 1, 0, 0, -1][x];
  const bed = (y + drift + 16) & 15;
  const strata = [5, 8, 3, -2, -5, 1, 6, -12, -3, 4, 7, 2, -4, 1, 5, -14][bed];
  const m = mottle(x, y, 631) * 10 + (grain(x, y, 632, 11) - 5);
  let v = 120 + strata + m;
  if (bed === 7 || bed === 15) v -= 10;                                    // bedding parting shadow
  else if (tileNoise(x, y, 4, 633) > 0.78) v += 12;                       // pale quartz vein
  if ((x === 5 || x === 13) && (y & 7) > 1 && grain(x, y, 634, 3) === 0) v -= 16; // vertical cleavage
  return [clamp255(v - 1), clamp255(v + 2), clamp255(v + 5), 255];
}

/** Frontier warm ochre-brown sedimentary shale cliff face (DUST_ROCK side). */
function frontierCliffShale(x, y) {
  const drift = [0, 1, 1, 0, -1, -1, 0, 1, 1, 0, 0, -1, -1, 0, 1, 0][x];
  const bed = (y + drift + 16) & 15;
  const strata = [4, 7, 2, -4, -10, -2, 5, 8, 3, -3, -6, 2, 6, -12, -4, 3][bed];
  const g = dustGrain(x, y, 636, 13) - 6 + mottle(x, y, 637) * 6;
  if ((bed === 4 || bed === 13) && dustGrain(x, y, 638, 4) < 3) return dustColor([102, 82, 54], g >> 1);
  return dustColor([150, 124, 86], strata + g);
}

/** Frontier damp/mineralized lower gorge & dark altitude-band cliff strata. */
function frontierCliffDark(x, y) {
  const drift = [0, 0, 1, 1, 0, -1, -1, 0, 0, 1, 1, 0, -1, 0, 0, 1][x];
  const bed = (y + drift + 16) & 15;
  const strata = [4, 7, 2, -4, -9, -1, 5, -13, -3, 3, 6, 1, -5, 0, 4, -12][bed];
  const m = mottle(x, y, 641) * 9 + (grain(x, y, 642, 11) - 5);
  const v = 94 + strata + m;
  const moss = (bed === 0 || bed === 8) && tileNoise(x, y, 4, 643) > 0.68 ? 10 : 0;
  return [clamp255(v - 3), clamp255(v + 2 + moss), clamp255(v + 5), 255];
}

/** Redrock Navajo terracotta sandstone cliff face (REDROCK_STRATA side). */
function redrockCliffRed(x, y) {
  const drift = [0, 1, 1, 2, 1, 0, -1, -1, -2, -1, 0, 1, 1, 0, -1, 0][x];
  const bed = (y + drift + 16) & 15;
  const tone = [8, 12, 5, -4, -11, -3, 6, 10, 4, -2, -8, -14, -5, 4, 9, 3][bed];
  const g = dustGrain(x, y, 646, 13) - 6;
  const varnish = tileNoise(x, y >> 2, 4, 647) > 0.78 ? -14 : 0;          // desert-varnish vertical streak
  if ((bed === 4 || bed === 11) && dustGrain(x, y, 648, 5) < 4) return dustColor([104, 46, 30], g >> 1);
  return dustColor([168, 82, 50], tone + g + varnish);
}

/** Redrock altitude-banded deep rust/iron-ochre geological cliff horizon. */
function redrockCliffOchre(x, y) {
  const drift = [0, 0, 1, 1, 1, 0, -1, -1, -1, 0, 1, 1, 0, -1, -1, 0][x];
  const bed = (y + drift + 16) & 15;
  const tone = [6, 10, 4, -5, -12, -4, 5, 9, 3, -3, -9, -13, -4, 3, 7, 2][bed];
  const g = dustGrain(x, y, 651, 13) - 6;
  const varnish = tileNoise(x, y >> 2, 4, 652) > 0.76 ? -12 : 0;
  if ((bed === 4 || bed === 11) && dustGrain(x, y, 653, 5) < 4) return dustColor([86, 36, 26], g >> 1);
  return dustColor([142, 64, 44], tone + g + varnish);
}

/** Redrock buff/cream cross-bedded sandstone cliff & masonry side (REDROCK_BAND side). */
function redrockCliffCream(x, y) {
  const drift = [0, 0, 1, 1, 0, 0, -1, -1, 0, 1, 1, 0, -1, -1, 0, 0][x];
  const bed = (y + drift + 16) & 15;
  const tone = [4, 7, 3, -3, -8, -1, 4, 6, 2, -2, -6, -10, -3, 3, 5, 2][bed];
  const cross = ((x + y * 2 + dustGrain(x >> 2, 0, 656, 4)) % 9) === 0 ? -5 : 0;
  const g = dustGrain(x, y, 657, 9) - 4 + (dustGrain(x >> 2, y >> 2, 658, 7) - 3);
  if (bed === 11 && dustGrain(x, y, 659, 4) < 3) return dustColor([176, 146, 106], g >> 1);
  return dustColor([214, 184, 140], tone + cross + g);
}

function fjordConcStain(x, y) {
  const c = fjordConcrete(x, y);
  const reach = Math.hypot((x - 7) * 1.1, y - 8) + (tileNoise(x, y, 4, 500) - 0.5) * 7;
  const dark = Math.max(0, Math.min(1, (6.5 - reach) / 3)) * 34;
  return [clamp255(c[0] - dark), clamp255(c[1] - dark), clamp255(c[2] - dark * 0.85), 255];
}

function fjordConcSeam(x, y) {
  const c = fjordConcrete(x, y);
  const k = y === 15 ? -30 : y === 14 ? 10 : ((x === 4 || x === 12) && y === 7) ? -22 : 0;
  return [clamp255(c[0] + k), clamp255(c[1] + k), clamp255(c[2] + k), 255];
}

function fjordAsphalt(x, y) {
  const n = grain(x, y, 501, 11) - 5 + mottle(x, y, 502) * 6;
  const speck = grain(x, y, 503, 29) === 0 ? 18 : 0;
  return [clamp255(56 + n + speck), clamp255(62 + n + speck), clamp255(70 + n + speck), 255];
}

function fjordAsphaltFrost(x, y) {
  const c = fjordAsphalt(x, y);
  const drift = Math.max(0, (tileNoise(x, y, 4, 504) - 0.38) / 0.62) * 0.58;
  return [
    clamp255(c[0] + (194 - c[0]) * drift),
    clamp255(c[1] + (206 - c[1]) * drift),
    clamp255(c[2] + (220 - c[2]) * drift),
    255,
  ];
}

function fjordPale(x, y) {
  const m = mottle(x, y, 505);
  let v = 206 + m * 8 + (grain(x, y, 506, 7) - 3);
  if (grain(x, y, 507, 73) < 2) v -= 14;
  return [clamp255(v - 2), clamp255(v + 3), clamp255(v + 10), 255];
}

function fjordRunwayLine(x, y) {
  if (grain(x, y, 508, 37) === 0) return fjordAsphalt(x, y);
  const v = grain(x, y, 509, 7) - 3 + mottle(x, y, 510) * 5;
  return [clamp255(212 + v), clamp255(218 + v), clamp255(222 + v), 255];
}

export const TILE_PAINTERS = Object.freeze({
  [TILE.AIR_DEBUG]: airDebug,
  [TILE.GRASS_TOP]: grassTop,
  [TILE.GRASS_SIDE]: grassSide,
  [TILE.DIRT]: dirtPix,
  [TILE.STONE]: stone,
  [TILE.SAND]: sand,
  [TILE.WOOD_BARK]: woodBark,
  [TILE.WOOD_RINGS]: woodRings,
  [TILE.LEAVES]: leaves,
  [TILE.CONCRETE]: concrete,
  [TILE.METAL]: metal,
  [TILE.ACCENT]: accent,
  [TILE.PLANK]: plank,
  [TILE.GLASS]: glass,
  [TILE.PALE]: pale,
  [TILE.RUST]: rust,
  [TILE.BRICK]: brick,
  [TILE.YELLOW_SIDING]: (x,y) => siding([226,190,87],x,y),
  [TILE.TEAL_SIDING]: (x,y) => siding([93,177,156],x,y),
  [TILE.QUAY_PAVING]: quayPaving,
  [TILE.QUAY_JOINT_X]: (x,y) => quayJoint(x, y, true, false),
  [TILE.QUAY_JOINT_Z]: (x,y) => quayJoint(x, y, false, true),
  [TILE.QUAY_JOINT_XZ]: (x,y) => quayJoint(x, y, true, true),
  [TILE.QUAY_PATCH]: quayPatch,
  [TILE.QUAY_STAIN]: quayStain,
  [TILE.QUAY_LINE]: quayLine,
  [TILE.QUAY_SOFFIT]: quaySoffit,
  [TILE.ROOFLIGHT]: rooflight,
  [TILE.ROOFLIGHT_GLOW]: rooflightGlow,
  [TILE.OXIDE_SIDING]: (x,y) => siding([180,82,62],x,y),
  [TILE.MARINE_SIDING]: (x,y) => siding([76,122,184],x,y),
  [TILE.ASPHALT]: asphalt,
  [TILE.ROOF]: roof,
  [TILE.BUS_YELLOW]: (x,y) => siding([242,177,38],x,y),
  [TILE.TRUCK_RED]: (x,y) => siding([167,52,42],x,y),
  [TILE.DUST_SANDSTONE]: dustSandstone,
  [TILE.DUST_PLASTER]: dustPlaster,
  [TILE.DUST_ROCK]: dustRock,
  [TILE.DUST_FLOOR]: dustFloor,
  [TILE.DUST_TRIM]: dustTrim,
  [TILE.DUST_TILE]: dustTile,
  [TILE.DUST_CRATE]: dustCrate,
  [TILE.DUST_WOOD]: dustWood,
  [TILE.MC_GRASS_TOP]: mcGrassTop,
  [TILE.MC_GRASS_SIDE]: mcGrassSide,
  [TILE.MC_DIRT]: mcDirt,
  [TILE.MC_STONE]: mcStone,
  [TILE.MC_COBBLE]: mcCobble,
  [TILE.MC_MOSSY]: mcMossy,
  [TILE.MC_SAND]: mcSand,
  [TILE.MC_GRAVEL]: mcGravel,
  [TILE.MC_CLAY]: mcClay,
  [TILE.MC_LOG_SIDE]: mcLogSide,
  [TILE.MC_LOG_TOP]: mcLogTop,
  [TILE.MC_LEAVES]: mcLeaves,
  [TILE.MC_PLANKS]: mcPlanks,
  [TILE.MC_GLASS]: mcGlass,
  [TILE.MC_BRICK]: mcBrick,
  [TILE.MC_BOOKSHELF]: mcBookshelf,
  [TILE.MC_WOOL_WHITE]: (x, y) => mcWool([228, 228, 228], x, y),
  [TILE.MC_WOOL_RED]: (x, y) => mcWool([176, 46, 40], x, y),
  [TILE.MC_IRON]: (x, y) => mcMetal([214, 214, 214], x, y, 121),
  [TILE.MC_GOLD]: (x, y) => mcMetal([246, 206, 62], x, y, 122),
  [TILE.MC_DIAMOND]: (x, y) => mcMetal([96, 222, 214], x, y, 123),
  [TILE.MC_DIAMOND_ORE]: (x, y) => mcOre([98, 226, 220], x, y, 1),
  [TILE.MC_COAL_ORE]: (x, y) => mcOre([34, 34, 34], x, y, 2),
  [TILE.MC_OBSIDIAN]: mcObsidian,
  [TILE.MC_NETHERRACK]: mcNetherrack,
  [TILE.MC_GLOWSTONE]: mcGlowstone,
  [TILE.MC_CLOUD]: mcCloud,
  [TILE.MC_CACTUS_SIDE]: mcCactusSide,
  [TILE.MC_CACTUS_TOP]: mcCactusTop,
  [TILE.MC_CHEST_SIDE]: mcChestSide,
  [TILE.MC_CHEST_TOP]: mcChestTop,
  [TILE.MC_FURNACE_SIDE]: mcFurnaceSide,
  [TILE.MC_FURNACE_TOP]: mcFurnaceTop,
  [TILE.MC_CRAFT_SIDE]: mcCraftSide,
  [TILE.MC_CRAFT_TOP]: mcCraftTop,
  [TILE.MC_TNT_SIDE]: mcTntSide,
  [TILE.MC_TNT_TOP]: mcTntTop,
  [TILE.MC_WATER]: mcWater,
  [TILE.MC_LAVA]: mcLava,
  [TILE.MC_PORTAL]: mcPortal,
  [TILE.POOL_TILE_BLUE]: poolTileBlue,
  [TILE.POOL_TILE_WHITE]: poolTileWhite,
  [TILE.POOL_FLOOR]: poolFloor,
  [TILE.SLIDE_BLUE]: (x, y) => slidePlastic([40, 118, 226], x, y, 137),
  [TILE.SLIDE_YELLOW]: (x, y) => slidePlastic([244, 198, 42], x, y, 138),
  [TILE.POOL_PANEL]: poolPanel,
  [TILE.BARRICADE]: barricade,
  [TILE.BEDROCK]: bedrock,
  [TILE.ARMOR_CONCRETE]: armorConcrete,
  [TILE.FACADE_PANEL]: facadePanel,
  [TILE.FACADE_JOINT]: facadeJoint,
  [TILE.FACADE_PILLAR]: facadePillar,
  [TILE.FACADE_BASE]: facadeBase,
  [TILE.BB_SAND]: bbSand,
  [TILE.BB_CORAL]: bbCoral,
  [TILE.BB_PINEAPPLE]: bbPineapple,
  [TILE.BB_PINE_LEAF]: bbPineLeaf,
  [TILE.BB_KELP]: bbKelp,
  [TILE.BB_MOAI]: bbMoai,
  [TILE.BB_ROCK]: bbRock,
  [TILE.BB_HULL]: bbHull,
  [TILE.BB_CHUM]: bbChum,
  [TILE.BB_ROAD]: bbRoad,
  [TILE.BB_DOME_GLASS]: bbDomeGlass,
  [TILE.MEADOW_TOP]: meadowTop,
  [TILE.MEADOW_SIDE]: meadowSide,
  [TILE.DRY_GRASS_TOP]: dryGrassTop,
  [TILE.DRY_GRASS_SIDE]: dryGrassSide,
  [TILE.FIELD_WHEAT_TOP]: fieldWheatTop,
  [TILE.FIELD_WHEAT_SIDE]: fieldWheatSide,
  [TILE.MUD]: mud,
  [TILE.SCORCHED_EARTH]: scorchedEarth,
  [TILE.GRAVEL]: gravel,
  [TILE.PINE_NEEDLES]: pineNeedles,
  [TILE.PINE_LEAVES]: pineLeaves,
  [TILE.FRONTIER_LEAVES]: frontierLeaves,
  [TILE.REDROCK_STRATA]: redrockStrata,
  [TILE.REDROCK_SAND]: redrockSand,
  [TILE.REDROCK_BAND]: redrockBand,
  [TILE.REDROCK_SAGE]: redrockSage,
  [TILE.BIRCH_LOG_SIDE]: birchSide,
  [TILE.BIRCH_LOG_TOP]: birchTop,
  [TILE.WHITE_PLASTER]: whitePlaster,
  [TILE.TERRACOTTA_ROOF]: terracottaRoof,
  [TILE.COBBLE_WALL]: cobbleWall,
  [TILE.TIMBER]: timber,
  [TILE.CORRUGATED_STEEL]: corrugatedSteel,
  [TILE.SOOT_BRICK]: sootBrick,
  [TILE.MOLTEN]: molten,
  [TILE.BASALT]: basalt,
  [TILE.ASH_PAVING]: ashPaving,
  [TILE.BASALT_COLUMN]: basaltColumn,
  [TILE.WW_STEEL]: wwSteel,
  [TILE.WW_CLADDING]: wwCladding,
  [TILE.WW_MOSAIC]: wwMosaic,
  [TILE.WW_DECK]: wwDeck,
  [TILE.WW_CERAMIC]: wwCeramic,
  [TILE.WW_SLIDE_BLUE]: wwFlume([30, 148, 224], 260),
  [TILE.WW_SLIDE_YELLOW]: wwFlume([248, 194, 36], 261),
  [TILE.WW_RENDER]: wwRender,
  [TILE.WW_GLASS]: wwGlass,
  [TILE.WW_PALM_BARK]: wwPalmBark,
  [TILE.WW_PALM_TOP]: wwPalmTop,
  [TILE.WW_PLANTER]: wwPlanter,
  [TILE.WW_KIOSK]: wwKiosk,
  [TILE.WW_MATS]: wwMats,
  [TILE.WW_COUNTER]: wwCounter,
  [TILE.CONC_SLAB]: concSlab,
  [TILE.CONC_JOINT_X]: (x, y) => concJoint(concSlab, x, y, true, false, 605),
  [TILE.CONC_JOINT_Z]: (x, y) => concJoint(concSlab, x, y, false, true, 605),
  [TILE.CONC_JOINT_XZ]: (x, y) => concJoint(concSlab, x, y, true, true, 605),
  [TILE.CONC_PATCH]: (x, y) => concPatch(concSlab, x, y, 606),
  [TILE.CONC_STAIN]: (x, y) => concStain(concSlab, x, y, 607),
  [TILE.CONC_SEAM]: (x, y) => concSeam(concSlab, x, y, 618),
  [TILE.RUNWAY_MARKING]: runwayMarking,
  [TILE.ASPHALT_PATCH]: asphaltPatch,
  [TILE.ASPHALT_SKID]: asphaltSkid,
  [TILE.REDROCK_CONCRETE]: redrockConcrete,
  [TILE.REDROCK_CONC_JOINT_X]: (x, y) => concJoint(redrockConcrete, x, y, true, false, 625),
  [TILE.REDROCK_CONC_JOINT_Z]: (x, y) => concJoint(redrockConcrete, x, y, false, true, 625),
  [TILE.REDROCK_CONC_JOINT_XZ]: (x, y) => concJoint(redrockConcrete, x, y, true, true, 625),
  [TILE.REDROCK_CONC_PATCH]: (x, y) => concPatch(redrockConcrete, x, y, 626),
  [TILE.REDROCK_CONC_STAIN]: (x, y) => concStain(redrockConcrete, x, y, 627),
  [TILE.REDROCK_CONC_SEAM]: (x, y) => concSeam(redrockConcrete, x, y, 629),
  [TILE.REDROCK_ASPHALT_DUST]: redrockAsphaltDust,
  [TILE.FRONTIER_CLIFF_STONE]: frontierCliffStone,
  [TILE.FRONTIER_CLIFF_SHALE]: frontierCliffShale,
  [TILE.FRONTIER_CLIFF_DARK]: frontierCliffDark,
  [TILE.REDROCK_CLIFF_RED]: redrockCliffRed,
  [TILE.REDROCK_CLIFF_OCHRE]: redrockCliffOchre,
  [TILE.REDROCK_CLIFF_CREAM]: redrockCliffCream,
  [TILE.FJORD_SNOW]: fjordSnow,
  [TILE.FJORD_SNOW_DRIFT]: fjordSnowDrift,
  [TILE.FJORD_SNOW_CRUST]: fjordSnowCrust,
  [TILE.FJORD_ICE]: fjordIce,
  [TILE.FJORD_ICE_CLIFF]: fjordIceCliff,
  [TILE.FJORD_FROST_SNOW]: fjordFrostSnow,
  [TILE.FJORD_TUNDRA_TOP]: fjordTundraTop,
  [TILE.FJORD_TUNDRA_SIDE]: fjordTundraSide,
  [TILE.FJORD_HEATHER_TOP]: fjordHeatherTop,
  [TILE.FJORD_HEATHER_SIDE]: fjordHeatherSide,
  [TILE.FJORD_GRANITE]: fjordGranite,
  [TILE.FJORD_GRANITE_SNOW]: fjordGraniteSnow,
  [TILE.FJORD_CLIFF]: fjordCliff,
  [TILE.FJORD_CLIFF_STRATA]: fjordCliffStrata,
  [TILE.FJORD_ASHLAR]: fjordAshlar,
  [TILE.FJORD_GRAVEL]: fjordGravel,
  [TILE.FJORD_PERMAFROST]: fjordPermafrost,
  [TILE.FJORD_SLUSH]: fjordSlush,
  [TILE.FJORD_NEEDLES]: fjordNeedles,
  [TILE.FJORD_PINE]: fjordPine,
  [TILE.FJORD_PINE_TOP]: fjordPineTop,
  [TILE.FJORD_LEAVES]: fjordLeaves,
  [TILE.FJORD_SLATE_ROOF]: fjordSlateRoof,
  [TILE.FJORD_SLATE_SNOW]: fjordSlateSnow,
  [TILE.FJORD_COPPER_ROOF]: fjordCopperRoof,
  [TILE.FJORD_DARK_TIMBER]: fjordDarkTimber,
  [TILE.FJORD_HONEY_PLANK]: fjordHoneyPlank,
  [TILE.FJORD_FALU_TIMBER]: fjordFaluTimber,
  [TILE.FJORD_OCHRE_TIMBER]: fjordOchreTimber,
  [TILE.FJORD_FROST_PLASTER]: fjordFrostPlaster,
  [TILE.FJORD_BRICK]: fjordBrick,
  [TILE.FJORD_COBBLE]: fjordCobble,
  [TILE.FJORD_NAVAL_SIDING]: (x, y) => siding([54, 88, 116], x, y),
  [TILE.FJORD_OCHRE_SIDING]: (x, y) => siding([192, 148, 60], x, y),
  [TILE.FJORD_CONCRETE]: fjordConcrete,
  [TILE.FJORD_CONC_JOINT_X]: (x, y) => fjordConcJoint(x, y, true, false),
  [TILE.FJORD_CONC_JOINT_Z]: (x, y) => fjordConcJoint(x, y, false, true),
  [TILE.FJORD_CONC_JOINT_XZ]: (x, y) => fjordConcJoint(x, y, true, true),
  [TILE.FJORD_CONC_FROST]: fjordConcFrost,
  [TILE.FJORD_CONC_STAIN]: fjordConcStain,
  [TILE.FJORD_CONC_SEAM]: fjordConcSeam,
  [TILE.FJORD_ASPHALT]: fjordAsphalt,
  [TILE.FJORD_ASPHALT_FROST]: fjordAsphaltFrost,
  [TILE.FJORD_PALE]: fjordPale,
  [TILE.FJORD_RUNWAY_LINE]: fjordRunwayLine,
});

// ------------------------------------------------------------- face mapping

const MC_BLOCK_TILES = Object.freeze({
  [MC_GRASS]: { top: TILE.MC_GRASS_TOP, bottom: TILE.MC_DIRT, side: TILE.MC_GRASS_SIDE },
  [MC_DIRT]: { all: TILE.MC_DIRT },
  [MC_STONE]: { all: TILE.MC_STONE },
  [MC_COBBLE]: { all: TILE.MC_COBBLE },
  [MC_MOSSY]: { all: TILE.MC_MOSSY },
  [MC_SAND]: { all: TILE.MC_SAND },
  [MC_GRAVEL]: { all: TILE.MC_GRAVEL },
  [MC_CLAY]: { all: TILE.MC_CLAY },
  [MC_LOG]: { top: TILE.MC_LOG_TOP, bottom: TILE.MC_LOG_TOP, side: TILE.MC_LOG_SIDE },
  [MC_LEAVES]: { all: TILE.MC_LEAVES },
  [MC_PLANKS]: { all: TILE.MC_PLANKS },
  [MC_GLASS]: { all: TILE.MC_GLASS },
  [MC_BRICK]: { all: TILE.MC_BRICK },
  [MC_BOOKSHELF]: { top: TILE.MC_PLANKS, bottom: TILE.MC_PLANKS, side: TILE.MC_BOOKSHELF },
  [MC_WOOL_WHITE]: { all: TILE.MC_WOOL_WHITE },
  [MC_WOOL_RED]: { all: TILE.MC_WOOL_RED },
  [MC_IRON]: { all: TILE.MC_IRON },
  [MC_GOLD]: { all: TILE.MC_GOLD },
  [MC_DIAMOND]: { all: TILE.MC_DIAMOND },
  [MC_DIAMOND_ORE]: { all: TILE.MC_DIAMOND_ORE },
  [MC_COAL_ORE]: { all: TILE.MC_COAL_ORE },
  [MC_OBSIDIAN]: { all: TILE.MC_OBSIDIAN },
  [MC_NETHERRACK]: { all: TILE.MC_NETHERRACK },
  [MC_GLOWSTONE]: { all: TILE.MC_GLOWSTONE },
  [MC_CLOUD]: { all: TILE.MC_CLOUD },
  [MC_CACTUS]: { top: TILE.MC_CACTUS_TOP, bottom: TILE.MC_CACTUS_TOP, side: TILE.MC_CACTUS_SIDE },
  [MC_CHEST]: { top: TILE.MC_CHEST_TOP, bottom: TILE.MC_CHEST_TOP, side: TILE.MC_CHEST_SIDE },
  [MC_FURNACE]: { top: TILE.MC_FURNACE_TOP, bottom: TILE.MC_FURNACE_SIDE, side: TILE.MC_FURNACE_SIDE },
  [MC_CRAFTING]: { top: TILE.MC_CRAFT_TOP, bottom: TILE.MC_PLANKS, side: TILE.MC_CRAFT_SIDE },
  [MC_TNT]: { top: TILE.MC_TNT_TOP, bottom: TILE.MC_TNT_TOP, side: TILE.MC_TNT_SIDE },
  [MC_WATER]: { all: TILE.MC_WATER },
  [MC_LAVA]: { all: TILE.MC_LAVA },
  [MC_PORTAL]: { all: TILE.MC_PORTAL },
});

/** Default blockId -> face-tile table. chunks.js consumes this exact table. */
export const DEFAULT_BLOCK_TILES = Object.freeze({
  [AIR]: { all: TILE.AIR_DEBUG },
  [GRASS]: { top: TILE.GRASS_TOP, bottom: TILE.DIRT, side: TILE.GRASS_SIDE },
  [DIRT]: { all: TILE.DIRT },
  [STONE]: { all: TILE.STONE },
  [SAND]: { all: TILE.SAND },
  [WOOD]: { top: TILE.WOOD_RINGS, bottom: TILE.WOOD_RINGS, side: TILE.WOOD_BARK },
  [LEAVES]: { all: TILE.LEAVES },
  [CONCRETE]: { all: TILE.CONCRETE },
  [METAL]: { all: TILE.METAL },
  [ACCENT]: { all: TILE.ACCENT },
  [PLANK]: { all: TILE.PLANK },
  [GLASS]: { all: TILE.GLASS },
  [PALE]: { all: TILE.PALE },
  [RUST]: { all: TILE.RUST },
  [BRICK]: { all: TILE.BRICK },
  [YELLOW_SIDING]: { all: TILE.YELLOW_SIDING },
  [TEAL_SIDING]: { all: TILE.TEAL_SIDING },
  [ASPHALT]: { all: TILE.ASPHALT },
  [ROOF]: { all: TILE.ROOF },
  [BUS_YELLOW]: { all: TILE.BUS_YELLOW },
  [TRUCK_RED]: { all: TILE.TRUCK_RED },
  [DUST_SANDSTONE]: { all: TILE.DUST_SANDSTONE },
  [DUST_PLASTER]: { all: TILE.DUST_PLASTER },
  [DUST_ROCK]: { all: TILE.DUST_ROCK },
  [DUST_FLOOR]: { all: TILE.DUST_FLOOR },
  [DUST_TRIM]: { all: TILE.DUST_TRIM },
  [DUST_TILE]: { all: TILE.DUST_TILE },
  [DUST_CRATE]: { all: TILE.DUST_CRATE },
  [DUST_WOOD]: { all: TILE.DUST_WOOD },
  [BEDROCK]: { all: TILE.BEDROCK },
  [POOL_TILE_BLUE]: { all: TILE.POOL_TILE_BLUE },
  [POOL_TILE_WHITE]: { all: TILE.POOL_TILE_WHITE },
  [POOL_FLOOR]: { all: TILE.POOL_FLOOR },
  [SLIDE_BLUE]: { all: TILE.SLIDE_BLUE },
  [SLIDE_YELLOW]: { all: TILE.SLIDE_YELLOW },
  [POOL_PANEL]: { all: TILE.POOL_PANEL },
  [BARRICADE]: { all: TILE.BARRICADE },
  [BB_SAND]: { all: TILE.BB_SAND },
  [BB_CORAL]: { all: TILE.BB_CORAL },
  [BB_PINEAPPLE]: { all: TILE.BB_PINEAPPLE },
  [BB_PINE_LEAF]: { all: TILE.BB_PINE_LEAF },
  [BB_KELP]: { all: TILE.BB_KELP },
  [BB_MOAI]: { all: TILE.BB_MOAI },
  [BB_ROCK]: { all: TILE.BB_ROCK },
  [BB_HULL]: { all: TILE.BB_HULL },
  [BB_CHUM]: { all: TILE.BB_CHUM },
  [BB_ROAD]: { all: TILE.BB_ROAD },
  [MEADOW]: { top: TILE.MEADOW_TOP, bottom: TILE.DIRT, side: TILE.MEADOW_SIDE },
  [DRY_GRASS]: { top: TILE.DRY_GRASS_TOP, bottom: TILE.DIRT, side: TILE.DRY_GRASS_SIDE },
  [FIELD_WHEAT]: { top: TILE.FIELD_WHEAT_TOP, bottom: TILE.DIRT, side: TILE.FIELD_WHEAT_SIDE },
  [MUD]: { all: TILE.MUD },
  [SCORCHED_EARTH]: { all: TILE.SCORCHED_EARTH },
  [GRAVEL]: { all: TILE.GRAVEL },
  [PINE_NEEDLES]: { top: TILE.PINE_NEEDLES, bottom: TILE.DIRT, side: TILE.DIRT },
  [PINE_LEAVES]: { all: TILE.PINE_LEAVES },
  [BIRCH_LOG]: { top: TILE.BIRCH_LOG_TOP, bottom: TILE.BIRCH_LOG_TOP, side: TILE.BIRCH_LOG_SIDE },
  [WHITE_PLASTER]: { all: TILE.WHITE_PLASTER },
  [TERRACOTTA_ROOF]: { all: TILE.TERRACOTTA_ROOF },
  [COBBLE_WALL]: { all: TILE.COBBLE_WALL },
  [TIMBER]: { top: TILE.WOOD_RINGS, bottom: TILE.WOOD_RINGS, side: TILE.TIMBER },
  [CORRUGATED_STEEL]: { all: TILE.CORRUGATED_STEEL },
  [SOOT_BRICK]: { all: TILE.SOOT_BRICK },
  [MOLTEN]: { all: TILE.MOLTEN },
  // Citadel's ward ground reuses the natural tiles (see blocks.js).
  [BAILEY_TURF]: { top: TILE.MEADOW_TOP, bottom: TILE.DIRT, side: TILE.MEADOW_SIDE },
  [BAILEY_STRAW]: { top: TILE.DRY_GRASS_TOP, bottom: TILE.DIRT, side: TILE.DRY_GRASS_SIDE },
  [BAILEY_EARTH]: { all: TILE.DIRT },
  [BAILEY_GRAVEL]: { all: TILE.GRAVEL },
  [ROOFLIGHT]: { top: TILE.ROOFLIGHT, bottom: TILE.ROOFLIGHT_GLOW, side: TILE.ROOFLIGHT },
  ...MC_BLOCK_TILES,
  // Ghost blocks look exactly like the material they imitate.
  ...Object.fromEntries(Object.entries(MC_GHOST_SOLID).map(([ghost, solid]) => [ghost, MC_BLOCK_TILES[solid]])),
});

/**
 * Resolve the sheet tile for a block face.
 * face codes match chunks.js FACES order: 0:+X 1:-X 2:+Y(top) 3:-Y(bottom) 4:+Z 5:-Z.
 */
export function faceTile(blockId, face) {
  const m = DEFAULT_BLOCK_TILES[blockId] || DEFAULT_BLOCK_TILES[AIR];
  if (m.all !== undefined) return m.all;
  if (face === 2) return m.top;
  if (face === 3) return m.bottom !== undefined ? m.bottom : m.top;
  return m.side;
}

/**
 * Harbor's quadrant landmark colours, [north-west, north-east, south-west,
 * south-east]: every painted siding (halls, containers, quay wall) takes its
 * quadrant's colour. The central gantry yard keeps its authored paint.
 */
const HARBOR_QUADRANTS = Object.freeze([TILE.TEAL_SIDING, TILE.YELLOW_SIDING, TILE.OXIDE_SIDING, TILE.MARINE_SIDING]);
/** Quay slabs are this many blocks square, jointed on their low-x and low-z edges. */
const QUAY_SLAB = 4;
const QUAY_JOINTS = Object.freeze([null, TILE.QUAY_JOINT_X, TILE.QUAY_JOINT_Z, TILE.QUAY_JOINT_XZ]);
/** Fixed position hash: the same slabs are patched and stained on every client. */
const quayHash = (x, z, salt) => grain(x, z, salt, 1000);

/**
 * Harbor's looks that depend on place and face (blocks stay what they are):
 * quadrant sidings, a slabbed quay with patches and stains, worn lane paint
 * on the floor and pale undersides on the roofs.
 */
function harborSurface(tile, x, z, { sx, sz }, face, y) {
  if (tile === TILE.TEAL_SIDING || tile === TILE.YELLOW_SIDING) {
    if (Math.abs(x + 0.5 - sx / 2) < 14 && Math.abs(z + 0.5 - sz / 2) < 8) return tile;
    return HARBOR_QUADRANTS[(x < sx / 2 ? 0 : 1) + (z < sz / 2 ? 0 : 2)];
  }
  if (tile === TILE.CORRUGATED_STEEL) return face === 3 ? TILE.QUAY_SOFFIT : tile;
  if (face !== 2) return tile;
  if (tile === TILE.PALE) return y === GROUND ? TILE.QUAY_LINE : tile;
  if (tile !== TILE.QUAY_PAVING) return tile;
  const joint = (x % QUAY_SLAB === 0 ? 1 : 0) + (z % QUAY_SLAB === 0 ? 2 : 0);
  if (joint) return QUAY_JOINTS[joint];
  if (quayHash(Math.floor(x / QUAY_SLAB), Math.floor(z / QUAY_SLAB), 314) < 110) return TILE.QUAY_PATCH;
  return quayHash(x, z, 315) < 22 ? TILE.QUAY_STAIN : tile;
}

const CONC_JOINTS = Object.freeze([null, TILE.CONC_JOINT_X, TILE.CONC_JOINT_Z, TILE.CONC_JOINT_XZ]);
const REDROCK_CONC_JOINTS = Object.freeze([null, TILE.REDROCK_CONC_JOINT_X, TILE.REDROCK_CONC_JOINT_Z, TILE.REDROCK_CONC_JOINT_XZ]);

/**
 * Frontier's location- and elevation-aware surface zoning (looks only):
 * 4 m expansion-joint concrete slabs + resurfaced patches + oil stains on HQ
 * airfields, bridge decks and works aprons; 3 m vertical concrete formwork lift
 * seams on Ridge Bunkers pillboxes, HQ bunkers and abutments; weathered runway
 * markings and touchdown tyre skids; altitude-banded dark mineral cliff strata;
 * bright ribbed hangar/shed soffits.
 */
function frontierSurface(tile, x, z, { sx }, face, y) {
  if (tile === TILE.CORRUGATED_STEEL) return face === 3 ? TILE.QUAY_SOFFIT : tile;
  if (tile === TILE.CONC_SLAB) {
    if (face !== 2 && face !== 3) return y % 3 === 0 ? TILE.CONC_SEAM : tile;
    if (face !== 2) return tile;
    const joint = (x % QUAY_SLAB === 0 ? 1 : 0) + (z % QUAY_SLAB === 0 ? 2 : 0);
    if (joint) return CONC_JOINTS[joint];
    if (quayHash(x >> 2, z >> 2, 614) < 120) return TILE.CONC_PATCH;
    return (y === 36 || y <= 28) && quayHash(x, z, 615) < 32 ? TILE.CONC_STAIN : tile;
  }
  if (tile === TILE.FRONTIER_CLIFF_STONE && face !== 2 && face !== 3) {
    return (y <= 24 || y % 9 === 0 || y % 9 === 1) ? TILE.FRONTIER_CLIFF_DARK : tile;
  }
  if (face !== 2) return tile;
  if (tile === TILE.PALE) {
    return y === 36 && (x < 160 || x > sx - 160) ? TILE.RUNWAY_MARKING : tile;
  }
  if (tile === TILE.ASPHALT) {
    const runwayTouchdown = y === 36 && (x < 64 || x > sx - 64)
      && ((z >= 244 && z <= 290) || (z >= 478 && z <= 524));
    if (runwayTouchdown && quayHash(x, z >> 2, 616) < 420) return TILE.ASPHALT_SKID;
    return quayHash(x >> 2, z >> 2, 617) < 130 ? TILE.ASPHALT_PATCH : tile;
  }
  return tile;
}

/**
 * Redrock Canyon's location- and elevation-aware surface zoning (looks only):
 * sun-baked desert concrete with 4 m slab joints, weathered patches and oil
 * stains on HQ airfields, dam decks and radar pads; 3 m horizontal formwork
 * lift seams on Redrock Dam's 14 m downstream wall, buttresses and bunkers;
 * weathered runway markings, touchdown skids and wind-blown red dust on desert
 * tarmac; altitude-banded rust/iron-ochre geological cliff horizons.
 */
function redrockSurface(tile, x, z, { sx }, face, y) {
  if (tile === TILE.CORRUGATED_STEEL) return face === 3 ? TILE.QUAY_SOFFIT : tile;
  if (tile === TILE.REDROCK_CONCRETE) {
    if (face !== 2 && face !== 3) return y % 3 === 0 ? TILE.REDROCK_CONC_SEAM : tile;
    if (face !== 2) return tile;
    const joint = (x % QUAY_SLAB === 0 ? 1 : 0) + (z % QUAY_SLAB === 0 ? 2 : 0);
    if (joint) return REDROCK_CONC_JOINTS[joint];
    if (quayHash(x >> 2, z >> 2, 714) < 130) return TILE.REDROCK_CONC_PATCH;
    return y <= 36 && quayHash(x, z, 715) < 32 ? TILE.REDROCK_CONC_STAIN : tile;
  }
  if (face !== 2 && face !== 3) {
    if (tile === TILE.REDROCK_CLIFF_RED) {
      return (y <= 23 || y % 11 === 0 || y % 11 === 1 || (y >= 42 && y <= 44)) ? TILE.REDROCK_CLIFF_OCHRE : tile;
    }
    if (tile === TILE.STONE) return TILE.FRONTIER_CLIFF_DARK;
    return tile;
  }
  if (face !== 2) return tile;
  if (tile === TILE.PALE) {
    return y === 36 && (x < 160 || x > sx - 160) ? TILE.RUNWAY_MARKING : tile;
  }
  if (tile === TILE.ASPHALT) {
    const runwayTouchdown = y === 36 && (x < 64 || x > sx - 64)
      && ((z >= 244 && z <= 290) || (z >= 478 && z <= 524));
    if (runwayTouchdown && quayHash(x, z >> 2, 716) < 420) return TILE.ASPHALT_SKID;
    if (quayHash(x >> 1, z >> 1, 717) < 210) return TILE.REDROCK_ASPHALT_DUST;
    return quayHash(x >> 2, z >> 2, 718) < 110 ? TILE.ASPHALT_PATCH : tile;
  }
  return tile;
}

const FJORD_JOINTS = Object.freeze([null, TILE.FJORD_CONC_JOINT_X, TILE.FJORD_CONC_JOINT_Z, TILE.FJORD_CONC_JOINT_XZ]);

/**
 * Ironfjord's location- and elevation-aware surface weathering (looks only):
 * snow-capped high granite & fjord cliffs, snow-laden pine crowns, frosted
 * slate roofs, 4 m harbour/airbase concrete slab joints + frost patches + oil
 * stains, 4 m vertical formwork lift seams, runway/quay lane stripes and pale
 * hangar soffits.
 */
function fjordSurface(tile, x, z, { sx }, face, y) {
  if (tile === TILE.CORRUGATED_STEEL) return face === 3 ? TILE.QUAY_SOFFIT : tile;
  if (tile === TILE.FJORD_CONCRETE) {
    if (face !== 2 && face !== 3) return y % 4 === 0 ? TILE.FJORD_CONC_SEAM : tile;
    if (face !== 2) return tile;
    const joint = (x % QUAY_SLAB === 0 ? 1 : 0) + (z % QUAY_SLAB === 0 ? 2 : 0);
    if (joint) return FJORD_JOINTS[joint];
    const slab = quayHash(Math.floor(x / QUAY_SLAB), Math.floor(z / QUAY_SLAB), 514);
    if (slab < 140) return TILE.FJORD_CONC_FROST;
    return y <= 43 && quayHash(x, z, 515) < 24 ? TILE.FJORD_CONC_STAIN : tile;
  }
  if (face !== 2) return tile;
  if (tile === TILE.FJORD_PINE) return TILE.FJORD_PINE_TOP;
  if (tile === TILE.FJORD_GRANITE) return y >= 46 ? TILE.FJORD_GRANITE_SNOW : tile;
  if (tile === TILE.FJORD_CLIFF) return y >= 44 ? TILE.FJORD_GRANITE_SNOW : tile;
  if (tile === TILE.FJORD_SNOW) {
    return y >= 56 || quayHash(x >> 2, z >> 2, 516) < 220 ? TILE.FJORD_SNOW_CRUST : tile;
  }
  if (tile === TILE.FJORD_SLATE_ROOF) {
    return y >= 34 && quayHash(x >> 1, z >> 1, 517) < 620 ? TILE.FJORD_SLATE_SNOW : tile;
  }
  if (tile === TILE.FJORD_TUNDRA_TOP || tile === TILE.FJORD_HEATHER_TOP) {
    return y >= 46 ? TILE.FJORD_FROST_SNOW : tile;
  }
  if (tile === TILE.FJORD_ASPHALT) {
    return quayHash(x >> 1, z >> 1, 518) < 240 ? TILE.FJORD_ASPHALT_FROST : tile;
  }
  if (tile === TILE.FJORD_PALE) {
    const airfield = y === 42 && (x < 180 || x > sx - 180);
    return airfield || y <= 27 ? TILE.FJORD_RUNWAY_LINE : tile;
  }
  return tile;
}

/**
 * Per-map surface treatment, applied by the chunk mesher on top of faceTile:
 * `remap` swaps whole tiles (for example the near-black BEDROCK streets of
 * Reactor and Causeway), `boundary` opts the map into boundary skins on its
 * tall perimeter shell, `zone` re-skins a tile by where it stands. Maps
 * without an entry render the default tiles.
 */
export const MAP_SURFACES = Object.freeze({
  reactor: Object.freeze({ remap: Object.freeze({ [TILE.BEDROCK]: TILE.ARMOR_CONCRETE }), boundary: true, pilasterEvery: 8 }),
  causeway: Object.freeze({ remap: Object.freeze({ [TILE.BEDROCK]: TILE.ARMOR_CONCRETE }), boundary: true, pilasterEvery: 8 }),
  killhouse: Object.freeze({ remap: null, boundary: true, pilasterEvery: 0 }),
  // Pale slabbed quay and galvanised sheet roofs instead of near-black asphalt
  // and brown slabs, plus one siding colour per quadrant (looks only).
  harbor: Object.freeze({
    remap: Object.freeze({ [TILE.ASPHALT]: TILE.QUAY_PAVING, [TILE.ROOF]: TILE.CORRUGATED_STEEL }),
    zone: harborSurface, boundary: false, pilasterEvery: 0,
  }),
  // Volcanic ground: STONE reads as columnar basalt and CONCRETE as trodden
  // ash, on the floor, structures and lava-cut boundary alike (looks only).
  // `sides` re-skins vertical faces after the remap.
  caldera: Object.freeze({
    remap: Object.freeze({ [TILE.STONE]: TILE.BASALT, [TILE.CONCRETE]: TILE.ASH_PAVING }),
    sides: Object.freeze({ [TILE.BASALT]: TILE.BASALT_COLUMN }), boundary: true, pilasterEvery: 0,
  }),
  // The METAL shell (parapet and the cells behind wall kelp) reads as reef
  // rock; GLASS drops the global streaked pane for a clean one. Safe while the
  // map authors no METAL inside the reef (tools/bikini-bottom-test.mjs).
  bikini_bottom: Object.freeze({
    remap: Object.freeze({ [TILE.METAL]: TILE.BB_ROCK, [TILE.GLASS]: TILE.BB_DOME_GLASS }), boundary: false, pilasterEvery: 0,
  }),
  // Frontier's valley palette: stray generic GRASS (hedge banks, yard lawns)
  // reads as the same late-summer meadow as the generated terrain around it,
  // generic LEAVES turn olive, CONCRETE pours into jointed slabs/formwork walls
  // and cliff rock sides pick up stratified mountain bedding.
  // The open perimeter is mountains, never a tall shell, so no boundary skin.
  frontier: Object.freeze({
    remap: Object.freeze({
      [TILE.GRASS_TOP]: TILE.MEADOW_TOP, [TILE.GRASS_SIDE]: TILE.MEADOW_SIDE,
      [TILE.LEAVES]: TILE.FRONTIER_LEAVES, [TILE.CONCRETE]: TILE.CONC_SLAB,
    }),
    sides: Object.freeze({
      [TILE.STONE]: TILE.FRONTIER_CLIFF_STONE, [TILE.DUST_ROCK]: TILE.FRONTIER_CLIFF_SHALE,
    }),
    zone: frontierSurface, boundary: false, pilasterEvery: 0,
  }),
  // The Long Watch: Frontier's late-summer valley materials under a war dusk.
  longwatch: Object.freeze({
    remap: Object.freeze({
      [TILE.GRASS_TOP]: TILE.MEADOW_TOP, [TILE.GRASS_SIDE]: TILE.MEADOW_SIDE,
      [TILE.LEAVES]: TILE.FRONTIER_LEAVES, [TILE.CONCRETE]: TILE.CONC_SLAB,
    }),
    sides: Object.freeze({
      [TILE.STONE]: TILE.FRONTIER_CLIFF_STONE, [TILE.DUST_ROCK]: TILE.FRONTIER_CLIFF_SHALE,
    }),
    boundary: false, pilasterEvery: 0,
  }),
  // Leith Waterworld: white hall steel, powder-coated cladding, warm render,
  // glass mosaic basins, pale deck tiles, smooth flume plastic, clear glazing
  // and the reception counter (PALE). The wood, brick, plank and accent blocks
  // only occur in its cover pieces (shared/world/waterworld-dressing.js).
  waterworld: Object.freeze({
    remap: Object.freeze({
      [TILE.METAL]: TILE.WW_STEEL, [TILE.POOL_PANEL]: TILE.WW_CLADDING, [TILE.CONCRETE]: TILE.WW_RENDER,
      [TILE.POOL_TILE_BLUE]: TILE.WW_MOSAIC, [TILE.POOL_TILE_WHITE]: TILE.WW_DECK, [TILE.POOL_FLOOR]: TILE.WW_CERAMIC,
      [TILE.SLIDE_BLUE]: TILE.WW_SLIDE_BLUE, [TILE.SLIDE_YELLOW]: TILE.WW_SLIDE_YELLOW, [TILE.GLASS]: TILE.WW_GLASS,
      [TILE.WOOD_BARK]: TILE.WW_PALM_BARK, [TILE.WOOD_RINGS]: TILE.WW_PALM_TOP, [TILE.BRICK]: TILE.WW_PLANTER,
      [TILE.PLANK]: TILE.WW_KIOSK, [TILE.ACCENT]: TILE.WW_MATS, [TILE.PALE]: TILE.WW_COUNTER,
    }),
    boundary: false, pilasterEvery: 0,
  }),
  // Redrock Canyon's desert palette: canyon walls, mesas and slickrock
  // (DUST_ROCK) turn red with altitude-banded horizontal cliff strata,
  // DUST_SANDSTONE becomes cream cap-rock, SAND the orange desert floor,
  // LEAVES dusty sage and CONCRETE sun-baked desert concrete with formwork
  // lift seams on Redrock Dam and 4 m slab joints on airbases/decks.
  redrock: Object.freeze({
    remap: Object.freeze({
      [TILE.DUST_ROCK]: TILE.REDROCK_STRATA, [TILE.SAND]: TILE.REDROCK_SAND,
      [TILE.DUST_SANDSTONE]: TILE.REDROCK_BAND, [TILE.LEAVES]: TILE.REDROCK_SAGE,
      [TILE.CONCRETE]: TILE.REDROCK_CONCRETE,
    }),
    sides: Object.freeze({
      [TILE.REDROCK_STRATA]: TILE.REDROCK_CLIFF_RED, [TILE.REDROCK_BAND]: TILE.REDROCK_CLIFF_CREAM,
    }),
    zone: redrockSurface, boundary: false, pilasterEvery: 0,
  }),
  // Ironfjord's Nordic Alpine Glacial Fjord palette: sunlit alpine snow (SAND),
  // frost-packed snow (BB_SAND), blue glacial ice (MC_CLAY), cold granite &
  // dark fjord cliffs (STONE/DUST_ROCK), dressed pale granite ashlar
  // (DUST_SANDSTONE), frosted tundra/heather, snow-dusted spruce (PINE_LEAVES),
  // Norwegian slate & copper roofs, Falu-red/ochre/tarred timber, and frost-
  // weathered harbour/airfield concrete with slab joints, frost & oil stains.
  fjord: Object.freeze({
    remap: Object.freeze({
      [TILE.SAND]: TILE.FJORD_SNOW,
      [TILE.BB_SAND]: TILE.FJORD_FROST_SNOW,
      [TILE.MC_CLAY]: TILE.FJORD_ICE,
      [TILE.STONE]: TILE.FJORD_GRANITE,
      [TILE.DUST_ROCK]: TILE.FJORD_CLIFF,
      [TILE.DUST_SANDSTONE]: TILE.FJORD_ASHLAR,
      [TILE.GRASS_TOP]: TILE.FJORD_TUNDRA_TOP,
      [TILE.GRASS_SIDE]: TILE.FJORD_TUNDRA_SIDE,
      [TILE.MEADOW_TOP]: TILE.FJORD_TUNDRA_TOP,
      [TILE.MEADOW_SIDE]: TILE.FJORD_TUNDRA_SIDE,
      [TILE.DRY_GRASS_TOP]: TILE.FJORD_HEATHER_TOP,
      [TILE.DRY_GRASS_SIDE]: TILE.FJORD_HEATHER_SIDE,
      [TILE.GRAVEL]: TILE.FJORD_GRAVEL,
      [TILE.DIRT]: TILE.FJORD_PERMAFROST,
      [TILE.MUD]: TILE.FJORD_SLUSH,
      [TILE.PINE_NEEDLES]: TILE.FJORD_NEEDLES,
      [TILE.PINE_LEAVES]: TILE.FJORD_PINE,
      [TILE.LEAVES]: TILE.FJORD_LEAVES,
      [TILE.ROOF]: TILE.FJORD_SLATE_ROOF,
      [TILE.TERRACOTTA_ROOF]: TILE.FJORD_COPPER_ROOF,
      [TILE.TIMBER]: TILE.FJORD_DARK_TIMBER,
      [TILE.PLANK]: TILE.FJORD_HONEY_PLANK,
      [TILE.DUST_WOOD]: TILE.FJORD_FALU_TIMBER,
      [TILE.DUST_PLASTER]: TILE.FJORD_OCHRE_TIMBER,
      [TILE.WHITE_PLASTER]: TILE.FJORD_FROST_PLASTER,
      [TILE.BRICK]: TILE.FJORD_BRICK,
      [TILE.COBBLE_WALL]: TILE.FJORD_COBBLE,
      [TILE.TEAL_SIDING]: TILE.FJORD_NAVAL_SIDING,
      [TILE.YELLOW_SIDING]: TILE.FJORD_OCHRE_SIDING,
      [TILE.CONCRETE]: TILE.FJORD_CONCRETE,
      [TILE.ASPHALT]: TILE.FJORD_ASPHALT,
      [TILE.PALE]: TILE.FJORD_PALE,
    }),
    sides: Object.freeze({
      [TILE.FJORD_SNOW]: TILE.FJORD_SNOW_DRIFT,
      [TILE.FJORD_ICE]: TILE.FJORD_ICE_CLIFF,
      [TILE.FJORD_CLIFF]: TILE.FJORD_CLIFF_STRATA,
    }),
    zone: fjordSurface,
    boundary: false, pilasterEvery: 0,
  }),
});
const NO_SURFACE = Object.freeze({ remap: null, boundary: false, pilasterEvery: 0 });

export function mapSurface(mapId) {
  return MAP_SURFACES[mapId] || NO_SURFACE;
}

/**
 * Boundary skin by resolved side tile. Only the plain grey shell materials
 * are reclad; authored trims (ACCENT bands, BRICK, RUST, numerals) keep their
 * own tiles, so a map's perimeter design survives the skin.
 */
export const BOUNDARY_SKIN = Object.freeze({
  [TILE.CONCRETE]: TILE.FACADE_PANEL,
  [TILE.STONE]: TILE.FACADE_PANEL,
  [TILE.BEDROCK]: TILE.FACADE_PANEL,
  [TILE.ARMOR_CONCRETE]: TILE.FACADE_PANEL,
  [TILE.METAL]: TILE.FACADE_PILLAR,
});

// --------------------------------------------------------------------- UVs

const EDGE_INSET = 0.5;                // atlas pixels; normalized exactly once below
const rectCache = new Array(GRID * GRID);

/**
 * Pure UV-space rect for a tile, half-texel-inset.
 * Returns {u0,v0,u1,v1} where v0 corresponds to the tile image TOP row and
 * u grows rightwards (callers map world-up faces onto v0).
 */
export function tileRect(tile) {
  let r = rectCache[tile];
  if (r !== undefined) return r;
  const pu0 = (tile % GRID) * TILE_PX;
  const pv0 = ((tile / GRID) | 0) * TILE_PX;
  const u0 = (pu0 + EDGE_INSET) / ATLAS_SIZE;
  const u1 = (pu0 + TILE_PX - EDGE_INSET) / ATLAS_SIZE;
  const vTopPx = pv0 + EDGE_INSET;
  const vBotPx = pv0 + TILE_PX - EDGE_INSET;
  r = { u0, u1, v0: 1 - vTopPx / ATLAS_SIZE, v1: 1 - vBotPx / ATLAS_SIZE };
  rectCache[tile] = r;
  return r;
}

// ---------------------------------------------------------------- assembly

/** These tiles supply their own seams or deliberately have a seamless surface. */
const NO_RING_DARKEN = new Set([
  TILE.AIR_DEBUG, TILE.GLASS,
  TILE.ASPHALT, TILE.SAND, TILE.DIRT, TILE.GRASS_TOP, TILE.BEDROCK, TILE.RUST,
  TILE.DUST_SANDSTONE, TILE.DUST_PLASTER, TILE.DUST_ROCK, TILE.DUST_FLOOR,
  TILE.DUST_TRIM, TILE.DUST_TILE, TILE.DUST_CRATE, TILE.DUST_WOOD,
  TILE.FACADE_PANEL, TILE.FACADE_JOINT, TILE.FACADE_PILLAR, TILE.FACADE_BASE,
  // Cutout blades read as foliage; seafloor sand and road stay seamless like SAND/ASPHALT.
  TILE.BB_PINE_LEAF, TILE.BB_KELP, TILE.BB_SAND, TILE.BB_ROAD, TILE.BB_DOME_GLASS,
  // Frontier ground and foliage are continuous fields, not masonry courses.
  TILE.MEADOW_TOP, TILE.MEADOW_SIDE, TILE.DRY_GRASS_TOP, TILE.DRY_GRASS_SIDE, TILE.FIELD_WHEAT_TOP,
  TILE.FIELD_WHEAT_SIDE, TILE.MUD, TILE.SCORCHED_EARTH, TILE.GRAVEL, TILE.PINE_NEEDLES, TILE.PINE_LEAVES,
  TILE.BIRCH_LOG_SIDE, TILE.BIRCH_LOG_TOP, TILE.WHITE_PLASTER, TILE.TERRACOTTA_ROOF, TILE.COBBLE_WALL,
  TILE.TIMBER, TILE.CORRUGATED_STEEL, TILE.SOOT_BRICK, TILE.MOLTEN, TILE.BASALT, TILE.ASH_PAVING, TILE.BASALT_COLUMN,
  TILE.QUAY_PAVING, TILE.QUAY_JOINT_X, TILE.QUAY_JOINT_Z, TILE.QUAY_JOINT_XZ, TILE.QUAY_PATCH,
  TILE.QUAY_STAIN, TILE.QUAY_LINE, TILE.QUAY_SOFFIT, TILE.ROOFLIGHT, TILE.ROOFLIGHT_GLOW,
  // Redrock's strata, sand, cap rock and sage are natural surfaces too.
  TILE.REDROCK_STRATA, TILE.REDROCK_SAND, TILE.REDROCK_BAND, TILE.REDROCK_SAGE,
  // Conquest surface zoning & stratified cliff faces carry their own slab/lift seams.
  TILE.CONC_SLAB, TILE.CONC_JOINT_X, TILE.CONC_JOINT_Z, TILE.CONC_JOINT_XZ,
  TILE.CONC_PATCH, TILE.CONC_STAIN, TILE.CONC_SEAM,
  TILE.RUNWAY_MARKING, TILE.ASPHALT_PATCH, TILE.ASPHALT_SKID,
  TILE.REDROCK_CONCRETE, TILE.REDROCK_CONC_JOINT_X, TILE.REDROCK_CONC_JOINT_Z, TILE.REDROCK_CONC_JOINT_XZ,
  TILE.REDROCK_CONC_PATCH, TILE.REDROCK_CONC_STAIN, TILE.REDROCK_CONC_SEAM,
  TILE.REDROCK_ASPHALT_DUST,
  TILE.FRONTIER_CLIFF_STONE, TILE.FRONTIER_CLIFF_SHALE, TILE.FRONTIER_CLIFF_DARK,
  TILE.REDROCK_CLIFF_RED, TILE.REDROCK_CLIFF_OCHRE, TILE.REDROCK_CLIFF_CREAM,
  // Waterworld's finishes carry their own joints, or none at all.
  ...Object.entries(TILE).filter(([name]) => name.startsWith('WW_')).map(([, slot]) => slot),
  // Ironfjord's alpine & industrial finishes supply their own seamless surfaces or joints.
  ...Object.entries(TILE).filter(([name]) => name.startsWith('FJORD_')).map(([, slot]) => slot),
  ...Object.entries(TILE).filter(([name]) => name.startsWith('MC_')).map(([, slot]) => slot),
]);
const RING_DARKEN = 0.9;
/**
 * Poured and cut stone keep a faint block rhythm, enough to read wall courses
 * and distances, too weak to draw graph paper across a floor.
 */
const SOFT_RING = new Map([[TILE.CONCRETE, 0.95], [TILE.PALE, 0.95], [TILE.STONE, 0.94], [TILE.ARMOR_CONCRETE, 0.95],
  [TILE.BB_ROCK, 0.96], [TILE.BB_CORAL, 0.96]]);

const ringOf = (tile) => (NO_RING_DARKEN.has(tile) ? 1 : SOFT_RING.get(tile) ?? RING_DARKEN);

const JOINTS = new Map([
  [TILE.BRICK, brickJoint], [TILE.SOOT_BRICK, sootBrickJoint], [TILE.DUST_SANDSTONE, sandstoneJoint],
  [TILE.COBBLE_WALL, cobbleJoint], [TILE.ROOF, roofJoint], [TILE.TERRACOTTA_ROOF, boardRowJoint],
  [TILE.DUST_TILE, dustTileJoint], [TILE.PLANK, boardRowJoint], [TILE.TIMBER, boardColumnJoint],
  // Only the iron bands: with the shallow column seams recessed too, doors and
  // palm trunks turn into a grid of puffed squares.
  [TILE.DUST_WOOD, (x, y) => y === 4 || y === 11],
  [TILE.BARRICADE, boardRowJoint],
  [TILE.YELLOW_SIDING, sidingJoint], [TILE.TEAL_SIDING, sidingJoint], [TILE.BUS_YELLOW, sidingJoint], [TILE.TRUCK_RED, sidingJoint],
  [TILE.METAL, metalSeam], [TILE.RUST, (x, y) => y === 15], [TILE.FIELD_WHEAT_TOP, (x) => (x & 3) === 0],
  [TILE.FACADE_PANEL, (x) => (x & 7) === 0], [TILE.FACADE_PILLAR, (x) => (x & 7) === 0],
  [TILE.FACADE_JOINT, (x, y) => (x & 7) === 0 || y === 15], [TILE.FACADE_BASE, (x, y) => y === 9 || (y < 9 && (x & 7) === 0)],
  [TILE.CONC_JOINT_X, (_x, y) => y === 15], [TILE.CONC_JOINT_Z, (x) => x === 0],
  [TILE.CONC_JOINT_XZ, (x, y) => y === 15 || x === 0], [TILE.CONC_SEAM, (_x, y) => y === 15],
  [TILE.REDROCK_CONC_JOINT_X, (_x, y) => y === 15], [TILE.REDROCK_CONC_JOINT_Z, (x) => x === 0],
  [TILE.REDROCK_CONC_JOINT_XZ, (x, y) => y === 15 || x === 0], [TILE.REDROCK_CONC_SEAM, (_x, y) => y === 15],
  [TILE.FJORD_ASHLAR, sandstoneJoint], [TILE.FJORD_BRICK, brickJoint], [TILE.FJORD_COBBLE, cobbleJoint],
  [TILE.FJORD_SLATE_ROOF, roofJoint], [TILE.FJORD_COPPER_ROOF, (x) => (x & 3) === 0],
  [TILE.FJORD_DARK_TIMBER, boardColumnJoint], [TILE.FJORD_FALU_TIMBER, boardColumnJoint],
  [TILE.FJORD_HONEY_PLANK, boardRowJoint], [TILE.FJORD_OCHRE_TIMBER, sidingJoint],
  [TILE.FJORD_NAVAL_SIDING, sidingJoint], [TILE.FJORD_OCHRE_SIDING, sidingJoint],
]);
/** Texels raised above their surroundings: bolt heads and crate slats. */
const RAISED = new Map([
  [TILE.METAL, metalBolt],
  [TILE.DUST_CRATE, (x, y) => x === 2 || x === 13 || y === 2 || y === 13],
]);

/**
 * Structure bits per texel for terrain-detail.js: 1 joint, 2 block-edge ring,
 * 4 raised; null for tiles that are one continuous surface.
 */
export function tileStructure(tile) {
  const joint = JOINTS.get(tile), raised = RAISED.get(tile), ring = ringOf(tile) < 1;
  if (!joint && !raised && !ring) return null;
  const bits = new Uint8Array(TILE_PX * TILE_PX);
  for (let y = 0; y < TILE_PX; y++) {
    for (let x = 0; x < TILE_PX; x++) {
      const edge = x === 0 || y === 0 || x === TILE_PX - 1 || y === TILE_PX - 1;
      const up = raised?.(x, y);
      bits[y * TILE_PX + x] = (joint?.(x, y) && !up ? 1 : 0) | (ring && edge ? 2 : 0) | (up ? 4 : 0);
    }
  }
  return bits;
}

/** Paint one tile, ring darkening included, through write(px, py, rgba). */
function paintTile(tile, write) {
  const paint = TILE_PAINTERS[tile];
  const ring = ringOf(tile);
  for (let py = 0; py < TILE_PX; py++) {
    for (let px = 0; px < TILE_PX; px++) {
      const c = paint(px, py);
      if (ring < 1 && (px === 0 || py === 0 || px === TILE_PX - 1 || py === TILE_PX - 1)) {
        write(px, py, [c[0] * ring, c[1] * ring, c[2] * ring, c[3]]);
      } else write(px, py, c);
    }
  }
}

const tileColors = new Map();

/** Mean opaque colour of one tile (sRGB 0xRRGGBB), so debris matches its block; null without one. */
export function tileColor(tile) {
  if (tileColors.has(tile)) return tileColors.get(tile);
  let r = 0, g = 0, b = 0, n = 0;
  if (TILE_PAINTERS[tile]) paintTile(tile, (px, py, c) => { if (c[3] > 0) { r += c[0]; g += c[1]; b += c[2]; n++; } });
  const mean = sum => Math.max(0, Math.min(255, Math.round(sum / n)));
  const color = n ? (mean(r) << 16) | (mean(g) << 8) | mean(b) : null;
  tileColors.set(tile, color);
  return color;
}

function paintSheet(data) {
  for (const key of Object.keys(TILE_PAINTERS)) {
    const tile = Number(key);
    const col = (tile % GRID) * TILE_PX;
    const row = ((tile / GRID) | 0) * TILE_PX;
    paintTile(tile, (px, py, c) => {
      const i = ((row + py) * ATLAS_SIZE + col + px) * 4;
      data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = c[3];
    });
  }
}

/** One texture-array layer per TILE slot; the mesher's layer index is the slot. */
export const TERRAIN_LAYERS = Math.max(...Object.values(TILE)) + 1;

/** RGBA8 layers, top image row first, for a DataArrayTexture. */
export function paintTerrainLayers() {
  const data = new Uint8Array(TILE_PX * TILE_PX * 4 * TERRAIN_LAYERS);
  for (const key of Object.keys(TILE_PAINTERS)) {
    const tile = Number(key);
    const base = tile * TILE_PX * TILE_PX * 4;
    paintTile(tile, (px, py, c) => {
      const i = base + (py * TILE_PX + px) * 4;
      data[i] = clamp255(c[0]); data[i + 1] = clamp255(c[1]); data[i + 2] = clamp255(c[2]); data[i + 3] = clamp255(c[3]);
    });
  }
  return data;
}

/**
 * Tangent-space pixel normals from each layer's luminance: mortar, seams and
 * rivets read as relief under grazing sun. Sobel samples wrap inside the tile,
 * so neighbouring blocks never disagree at a seam. +X follows u, +Y follows
 * the image rows downward (the mesher's t coordinate).
 */
export function paintTerrainNormals(albedo, strength = 1.0) {
  const data = new Uint8Array(albedo.length);
  const lum = (layer, x, y) => {
    const i = layer * TILE_PX * TILE_PX * 4 + (((y + TILE_PX) % TILE_PX) * TILE_PX + ((x + TILE_PX) % TILE_PX)) * 4;
    return (albedo[i] * 0.299 + albedo[i + 1] * 0.587 + albedo[i + 2] * 0.114) / 255;
  };
  for (let layer = 0; layer < TERRAIN_LAYERS; layer++) {
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const dx = (lum(layer, x + 1, y - 1) + 2 * lum(layer, x + 1, y) + lum(layer, x + 1, y + 1))
          - (lum(layer, x - 1, y - 1) + 2 * lum(layer, x - 1, y) + lum(layer, x - 1, y + 1));
        const dy = (lum(layer, x - 1, y + 1) + 2 * lum(layer, x, y + 1) + lum(layer, x + 1, y + 1))
          - (lum(layer, x - 1, y - 1) + 2 * lum(layer, x, y - 1) + lum(layer, x + 1, y - 1));
        let nx = -dx * strength, ny = -dy * strength, nz = 1;
        const len = Math.hypot(nx, ny, nz);
        nx /= len; ny /= len; nz /= len;
        const i = layer * TILE_PX * TILE_PX * 4 + (y * TILE_PX + x) * 4;
        data[i] = Math.round((nx * 0.5 + 0.5) * 255);
        data[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
        data[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
        data[i + 3] = 255;
      }
    }
  }
  return data;
}

function arrayTexture(data, colorSpace, anisotropy, size = TILE_PX) {
  const texture = new THREE.DataArrayTexture(data, size, size, TERRAIN_LAYERS);
  texture.format = THREE.RGBAFormat;
  texture.type = THREE.UnsignedByteType;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestMipmapLinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = true;
  texture.colorSpace = colorSpace;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Terrain texture arrays: every tile is its own layer, so mip levels never
 * bleed across neighbouring tiles and anisotropic filtering stays clean at
 * grazing angles. The 2D sheet remains for fluids, debris and detail props.
 * `detail` (High/Ultra) re-synthesises each layer at DETAIL_PX with per-material
 * relief and gloss, plus the world-space macro variation sheet.
 */
export function buildTerrainTextures({ anisotropy = 4, normals = false, detail = false } = {}) {
  if (detail && normals) return buildDetailTextures(anisotropy);
  const albedo = paintTerrainLayers();
  const map = arrayTexture(albedo, THREE.SRGBColorSpace, anisotropy);
  map.name = 'terrain-albedo';
  const normalMap = normals ? arrayTexture(paintTerrainNormals(albedo), THREE.NoColorSpace, anisotropy) : null;
  if (normalMap) {
    normalMap.name = 'terrain-normals';
    normalMap.magFilter = THREE.LinearFilter;
    normalMap.minFilter = THREE.LinearMipmapLinearFilter;
  }
  return { map, normalMap, macroMap: null };
}

function buildDetailTextures(anisotropy) {
  const names = [];
  for (const [name, slot] of Object.entries(TILE)) names[slot] = name;
  const base = paintTerrainLayers();
  const { albedo, surface } = paintDetailLayers(base, TILE_PX, names, tileStructure, paintTerrainNormals(base));
  const map = arrayTexture(albedo, THREE.SRGBColorSpace, anisotropy, DETAIL_PX);
  const normalMap = arrayTexture(surface, THREE.NoColorSpace, anisotropy, DETAIL_PX);
  map.name = 'terrain-albedo';
  normalMap.name = 'terrain-normals';
  for (const texture of [map, normalMap]) {
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
  }
  const macroMap = new THREE.DataTexture(paintMacroNoise(), MACRO_PX, MACRO_PX);
  macroMap.name = 'terrain-macro';
  macroMap.wrapS = macroMap.wrapT = THREE.RepeatWrapping;
  macroMap.magFilter = THREE.LinearFilter;
  macroMap.minFilter = THREE.LinearMipmapLinearFilter;
  macroMap.generateMipmaps = true;
  macroMap.needsUpdate = true;
  return { map, normalMap, macroMap };
}

/**
 * Paint every tile into a fresh canvas, wrap it in a THREE.CanvasTexture and
 * hand back the accessor surface the mesher/renderer needs.
 */
export function buildAtlas({ anisotropy = 4, normals = false, detail = false } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_SIZE;
  canvas.height = ATLAS_SIZE;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(ATLAS_SIZE, ATLAS_SIZE);
  paintSheet(img.data);
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  let disposed = false;
  let terrain = null;

  return {
    canvas,
    /** THREE.CanvasTexture configured for crisp voxel texels under minification. */
    texture() { return tex; },
    /** Lazily built texture arrays for the chunk mesher's terrain material. */
    terrainTextures() {
      terrain ??= buildTerrainTextures({ anisotropy, normals, detail });
      return terrain;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      tex.dispose();
      terrain?.map.dispose();
      terrain?.normalMap?.dispose();
      terrain?.macroMap?.dispose();
    },
    tileRect,
    faceTile,
  };
}
