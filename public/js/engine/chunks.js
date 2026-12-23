import { DEFAULT_DIMENSIONS } from '../../../shared/world/dimensions.js';
// Column-chunk mesher: 16 x SY x 16 world slices -> one BufferGeometry per
// material bucket (opaque / cutout / glass / fluids). Vertex colours bake
// classic 4-sample ambient occlusion, per-face directional shading, a slow
// macro tone and floor grime. Solid buckets sample a per-tile texture array
// (no atlas bleeding, clean mips) with hashed rotation/mirroring against
// visible tiling, and read the voxel light volume for sky occlusion, sun
// shadows and block light. Fluids keep the 2D atlas sheet.
// Shaped cells (docs/voxel-shapes.md) mesh from their sub-voxels
// (shape-mesh.js), and the whole blocks around them cull and shade against them.
// A rebuild reads only the layers that can show a face (meshLayers).

import * as THREE from '../vendor/three.module.js';
import {
  AIR, GRASS, DIRT, LEAVES, GLASS, MC_GRASS, MC_GLASS, MC_LEAVES, MC_WATER, MC_LAVA, MC_PORTAL,
  MC_GHOST_GRASS, MC_GLOWSTONE, MC_GHOST_GLOWSTONE,
  BB_PINE_LEAF, BB_KELP, MOLTEN, ROOFLIGHT,
} from '../../../shared/world/blocks.js';
import { createFluidMaterial } from './fluid-material.js';
import { AdaptiveChunkRange } from './render-distance.js';
import { byLoad } from './load-level.js';
import { BreakEdges, BREAK_EDGES } from './break-edges.js';
import { ChunkRegions } from './chunk-regions.js';
import { DAMAGE_GRID, damageStage, damageCells } from './block-damage-geometry.js';
import { CUT, boundaryRects, erodedShape, pitchFace, shapePitch, shapeRects } from './shape-mesh.js';
import { dressChunk, dressTable, DRESS_MAPS, DRESS_RADIUS } from './dress-mesh.js';
import { GroundSurface, buildGroundMesh, createGroundMaterial, underOf } from './ground-surface.js';
import { TILE, mapSurface, BOUNDARY_SKIN, CLIFF_STRATA_TILES } from './atlas.js';
import {
  OrganicShapes, shapeTable, SHAPE, SPILL_FRAGMENT, ARRIS_FRAGMENT, DEBRIS_RANGE, SHAPE_RADIUS, CLIFF_SHAPE_RADIUS,
} from './organic-shapes.js';
import { FOLIAGE_MAPS, LEAF_IDS, CrownNormals, softenLeafVerts, trunkMask, emitTrunk } from './foliage.js';
import {
  createVoxelLightUniforms, VOXEL_LIGHT_PARS, VOXEL_LIGHT_SAMPLE, VOXEL_LIGHT_MODULATE,
  voxelLightsFragmentBegin,
} from './voxel-light.js';

export const CHUNK_X = 16;
export const CHUNK_Z = 16;
/** Frame budget: at most this many chunk rebuilds drained per update() call. */
export const MAX_REBUILDS_PER_FRAME = 3;
/** Chebyshev chunk radius around viewChunk treated as immediate near-view edits. */
export const NEAR_EDIT_RADIUS = 2;
/** Near-view edit cap on large streaming battlefields so a 4-chunk corner shot settles in one frame. */
export const MAX_NEAR_EDIT_REBUILDS = 4;
// Streaming/organic chunks mesh slower: far edits and chunk streaming loads
// stay within REBUILD_BUDGET_MS, while near-view edits get NEAR_EDIT_BUDGET_MS
// so nearby destruction never stalls behind a single heavy Conquest chunk.
const rebuildBudgetMs = () => byLoad(5, 4, 3, 2);
const nearEditBudgetMs = () => byLoad(8, 8, 6, 5);
// Steady fire dirties the same chunks with every batch of edits, one each 50 ms.
// The first edit shows at once; after it a chunk gathers further ones this long,
// near the view and beyond it.
const nearSettleMs = () => byLoad(60, 70, 80, 100);
const farSettleMs = () => byLoad(200, 300, 400, 600);
// While edits keep every frame busy, a streaming chunk still loads this often.
const LOAD_EVERY_MS = 60;
// The halo a rebuild samples (the chunk and one voxel around it), and the one
// the organic pin asks about shapes in (two voxels).
const STRIDE_X = CHUNK_X + 2, STRIDE_Z = CHUNK_Z + 2, HALO_LAYER = STRIDE_X * STRIDE_Z;
const PIN_X = CHUNK_X + 4, PIN_Z = CHUNK_Z + 4;
// A column cache entry nothing has read yet (heights are stored plus one).
const UNREAD = 255;
// A viewer with nothing this far below him is flying: the sub-block detail is
// not visible from there, so the detail rings stay where they are.
const ALOFT_METRES = 24;
// Ground this level throws no shadow: the shadow pass draws back faces, and a
// plain top face has none towards the sun.
const FLAT_CASTER_METRES = 0.3;

/** AO brightness by occupied-sample count (0..3). */
export const AO_LEVELS = [0.42, 0.62, 0.82, 1.0];

/**
 * Classic corner rule: when both adjacent sides are solid the corner sample is
 * ignored (count forced to 3) so AO cannot leak through diagonal gaps.
 */
export function aoIndex(side1, side2, corner) {
  return side1 && side2 ? 3 : side1 + side2 + corner;
}

/**
 * Brightness lookup: sample counts feed the classic rule (aoIndex above), then
 * the LUT is read 3-minus-count so open corners stay bright, occluded darken.
 */
export function aoLevel(side1, side2, corner) {
  return AO_LEVELS[3 - aoIndex(side1, side2, corner)];
}

/** Fixed directional shade per face id 0:+X 1:-X 2:+Y 3:-Y 4:+Z 5:-Z. */
export const FACE_SHADE = [0.76, 0.76, 1.0, 0.58, 0.84, 0.84];

// Tangent frame per face: origin corner offset within the voxel cube, then U
// and V edge directions such that U x V = N. Vertex order p00, p10, p11, p01
// is therefore guaranteed CCW seen from outside the block.
const FACES = [
  { n: [1, 0, 0], o: [1, 0, 1], u: [0, 0, -1], v: [0, 1, 0] }, // +X
  { n: [-1, 0, 0], o: [0, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },  // -X
  { n: [0, 1, 0], o: [0, 1, 0], u: [0, 0, 1], v: [1, 0, 0] },   // +Y
  { n: [0, -1, 0], o: [0, 0, 0], u: [1, 0, 0], v: [0, 0, 1] },  // -Y
  { n: [0, 0, 1], o: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] },   // +Z
  { n: [0, 0, -1], o: [1, 0, 0], u: [-1, 0, 0], v: [0, 1, 0] }, // -Z
];
// Convert each tangent edge to the direction of its adjacent voxel.
const BREAK_SIDES = FACES.map(({ u, v }) => [u, u, v, v].map((axis, edge) => {
  const sign = edge % 2 ? 1 : -1;
  return 1 << FACES.findIndex(({ n }) => n.every((value, i) => value === sign * axis[i]));
}));
const CORNER_UV = [[0, 0], [1, 0], [1, 1], [0, 1]];

const CUTOUT = new Set([LEAVES, MC_LEAVES, BB_PINE_LEAF, BB_KELP]);
const TRANSLUCENT = new Set([GLASS, MC_GLASS, MC_WATER, MC_PORTAL]);
/** Fluids render through their own animated materials, one bucket each. */
const FLUID_BUCKETS = Object.freeze({ [MC_WATER]: 'water', [MC_LAVA]: 'lava' });
// Neighbour faces next to any fluid stay visible: the animated surface dips
// below the block top, so a culled side would show the sky through the gap.
const isSeeThrough = (v) => CUTOUT.has(v) || TRANSLUCENT.has(v) || v === MC_LAVA;
/** Fluids and the portal film never darken neighbouring faces. */
const NO_OCCLUDE = new Set([AIR, MC_WATER, MC_PORTAL]);
const GRASS_TOPS = new Set([GRASS, MC_GRASS, MC_GHOST_GRASS]);
/** Self-lit blocks: no AO or face shade, an HDR emissive term in the shader. */
const EMISSIVE = new Set([MC_GLOWSTONE, MC_GHOST_GLOWSTONE, MC_PORTAL, MOLTEN]);
/**
 * Translucent sheets glow on their underside with the daylight behind them: a
 * partial emissive term (share of the full one, as an aux byte), evenly, so no
 * AO or face shade either. Every other face is lit like any block.
 */
const BACKLIT = new Map([[ROOFLIGHT, 56]]);
/**
 * The light bake lets the sun through these. With a shadow map they therefore
 * mesh apart (bucket `sheet`: the opaque material, casting nothing), or the
 * mapped sun near the viewer would disagree with the baked sun beyond it.
 */
const SUN_THROUGH = new Set([ROOFLIGHT]);
const glowByte = (id, face) => (EMISSIVE.has(id) ? 255 : face === 3 ? BACKLIT.get(id) ?? 0 : 0);

/** Isotropic tiles: tops and bottoms rotate per block so fields never tile. */
const ROTATABLE = new Set([
  TILE.GRASS_TOP, TILE.DIRT, TILE.STONE, TILE.SAND, TILE.CONCRETE, TILE.ASPHALT, TILE.PALE,
  TILE.LEAVES, TILE.MC_GRASS_TOP, TILE.MC_DIRT, TILE.MC_STONE, TILE.MC_SAND, TILE.MC_GRAVEL,
  TILE.MC_CLAY, TILE.MC_NETHERRACK, TILE.MC_OBSIDIAN, TILE.MC_COBBLE, TILE.MC_MOSSY, TILE.MC_LEAVES,
  TILE.DUST_PLASTER, TILE.DUST_FLOOR, TILE.MC_CLOUD, TILE.MC_WOOL_WHITE, TILE.MC_WOOL_RED,
  TILE.ARMOR_CONCRETE,
  TILE.MOLTEN, TILE.BASALT, TILE.ASH_PAVING,
  TILE.QUAY_PAVING, TILE.QUAY_PATCH, TILE.QUAY_STAIN, TILE.QUAY_LINE,
  TILE.CONC_SLAB, TILE.CONC_PATCH, TILE.CONC_STAIN, TILE.RUNWAY_MARKING, TILE.ASPHALT_PATCH,
  TILE.REDROCK_CONCRETE, TILE.REDROCK_CONC_PATCH, TILE.REDROCK_CONC_STAIN, TILE.REDROCK_ASPHALT_DUST,
  TILE.MEADOW_TOP, TILE.DRY_GRASS_TOP, TILE.MUD, TILE.SCORCHED_EARTH, TILE.GRAVEL, TILE.PINE_NEEDLES,
  TILE.FJORD_SNOW, TILE.FJORD_FROST_SNOW, TILE.FJORD_ICE, TILE.FJORD_TUNDRA_TOP, TILE.FJORD_HEATHER_TOP,
  TILE.FJORD_GRANITE, TILE.FJORD_GRANITE_SNOW, TILE.FJORD_CLIFF, TILE.FJORD_GRAVEL, TILE.FJORD_PERMAFROST,
  TILE.FJORD_SLUSH, TILE.FJORD_NEEDLES, TILE.FJORD_PINE, TILE.FJORD_PINE_TOP, TILE.FJORD_LEAVES,
  TILE.FJORD_CONCRETE, TILE.FJORD_CONC_FROST, TILE.FJORD_CONC_STAIN,
  TILE.FJORD_ASPHALT, TILE.FJORD_ASPHALT_FROST, TILE.FJORD_PALE, TILE.FJORD_COBBLE,
]);
/** Side tiles with lettering or handed detail keep their orientation. */
const NO_MIRROR = new Set([
  TILE.MC_TNT_SIDE, TILE.AIR_DEBUG,
  // Facade ribs and hazard stripes must line up across neighbouring blocks.
  TILE.FACADE_PANEL, TILE.FACADE_JOINT, TILE.FACADE_PILLAR, TILE.FACADE_BASE,
  // Basalt prisms and concrete formwork shuttering seams line up block to block.
  TILE.BASALT_COLUMN, TILE.CONC_SEAM, TILE.REDROCK_CONC_SEAM,
]);

/** Boundary skins cover cells this close to the map edge... */
export const BOUNDARY_SHELL = 4;
/**
 * ...in columns whose topmost block sits within this many cells of the world
 * ceiling (inner dressing layers may stop short of the outer shell)...
 */
export const BOUNDARY_TOP_SLACK = 10;
/** ...and whose solid run hangs down from that top at least this far. */
export const BOUNDARY_MIN_RUN = 10;
/** Every fourth cladding course carries a horizontal panel joint. */
const FACADE_JOINT_EVERY = 4;

/** Integer hash of a block position and salt -> 0..2^32. */
function blockHash(x, y, z, salt) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647) ^ Math.imul(salt, 144665);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Per-face UV transform: 0-3 quarter turns for rotatable tops/bottoms, a
 * mirror for side faces. Shared by intact and chipped faces, so a block never
 * visibly turns when its first damage stage appears.
 */
function faceUvTransform(wx, wy, wz, f, tile) {
  const h = blockHash(wx, wy, wz, f + 1);
  if (f === 2 || f === 3) return ROTATABLE.has(tile) ? (h & 3) : 0;
  return NO_MIRROR.has(tile) ? 0 : (h & 1) << 2;
}

/** Map face-local (u, t) through a transform: bits 0-1 rotation, bit 2 mirror. */
function transformUv(u, t, transform, out) {
  if (transform & 4) u = 1 - u;
  switch (transform & 3) {
    case 1: out[0] = 1 - t; out[1] = u; break;
    case 2: out[0] = 1 - u; out[1] = 1 - t; break;
    case 3: out[0] = t; out[1] = 1 - u; break;
    default: out[0] = u; out[1] = t;
  }
  return out;
}

function lattice(ix, iy, iz) {
  return blockHash(ix, iy, iz, 97) / 4294967295;
}

/**
 * Smooth 3D value noise in -1..1 with 11-voxel cells: large floors and walls
 * drift a few percent in tone, which breaks the repetition of identical tiles
 * without re-drawing the block grid that per-block jitter would.
 */
export function macroTone(x, y, z) {
  const s = 1 / 11;
  const gx = x * s, gy = y * s, gz = z * s;
  const ix = Math.floor(gx), iy = Math.floor(gy), iz = Math.floor(gz);
  let fx = gx - ix, fy = gy - iy, fz = gz - iz;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); fz = fz * fz * (3 - 2 * fz);
  // Each vertex samples these eight corners. Retain the first value of each
  // pair instead of hashing it twice or creating a closure per vertex.
  const l000 = lattice(ix, iy, iz), l010 = lattice(ix, iy + 1, iz);
  const l001 = lattice(ix, iy, iz + 1), l011 = lattice(ix, iy + 1, iz + 1);
  const x00 = l000 + (lattice(ix + 1, iy, iz) - l000) * fx;
  const x10 = l010 + (lattice(ix + 1, iy + 1, iz) - l010) * fx;
  const x01 = l001 + (lattice(ix + 1, iy, iz + 1) - l001) * fx;
  const x11 = l011 + (lattice(ix + 1, iy + 1, iz + 1) - l011) * fx;
  const y0 = x00 + (x10 - x00) * fy, y1 = x01 + (x11 - x01) * fy;
  return (y0 + (y1 - y0) * fz) * 2 - 1;
}
const MACRO_AMPLITUDE = 0.06;
/** Wall base grime and ceiling soot, as multipliers on the vertex colour. */
const GRIME_FLOOR = 0.86;
const GRIME_CEILING = 0.93;

const TERRAIN_VERTEX_PARS = /* glsl */ `
attribute float terrainLayer;
attribute vec4 terrainAux;
varying vec3 vTerrainUv;
varying vec4 vTerrainAux;
varying vec3 vVoxelWorld;
varying vec3 vVoxelNormal;
#ifdef TERRAIN_DETAIL
// The block as meshed: chunk meshes sit at the origin, so this is the world;
// a falling structure chunk keeps its own tones and patches while it moves.
varying vec3 vTerrainRest;
varying vec3 vTerrainFace;
#endif
`;

const TERRAIN_FRAGMENT_PARS = /* glsl */ `
uniform highp sampler2DArray terrainMap;
#ifdef TERRAIN_NORMALS
uniform highp sampler2DArray terrainNormalMap;
#endif
#ifdef TERRAIN_DETAIL
uniform sampler2D terrainMacroMap;
varying vec3 vTerrainRest;
varying vec3 vTerrainFace;
#endif
uniform float terrainEmissive;
uniform float terrainWet;
varying vec3 vTerrainUv;
varying vec4 vTerrainAux;
varying vec3 vVoxelWorld;
varying vec3 vVoxelNormal;
${VOXEL_LIGHT_PARS}
`;

// Stepped roofs and stairs (shape-mesh.js shapePitch): once a quarter-metre step
// covers only a few pixels, its treads and risers shade alike, as the area
// weighted average of what the eye sees of them. Shading only, so the geometry
// still matches what bullets and boots meet, and nothing pops in between.
/** Step size in screen pixels where the steps start to blend and where they are gone. */
const PITCH_PIXELS = Object.freeze({ near: 4, far: 2 });
/** Average corner shading of a step as meshed near by. */
const PITCH_AO = 0.84;
/** Share of a dark far colour given back for the tone mapper's toe. */
const PITCH_TOE = 0.4;

const PITCH_FRAGMENT = /* glsl */ `
#ifdef TERRAIN_PITCH
float pitchFar = 0.0;
// Visible shares of treads, x risers and z risers, and where those risers look.
vec3 pitchSeen = vec3( 1.0, 0.0, 0.0 );
vec3 pitchDownX = vec3( 0.0 ), pitchDownZ = vec3( 0.0 ), pitchSlope = vec3( 0.0, 1.0, 0.0 );
{
  // The angle one pixel spans, from the view rays alone: any surface, resolution
  // and zoom. The derivative stays outside the branch.
  float pixelAngle = length( dFdx( normalize( vViewPosition ) ) );
  float code = floor( floor( vTerrainAux.x * 255.0 + 0.5 ) / 16.0 );
  if ( code > 0.5 ) {
    float k = code < 4.5 ? code - 0.5 : code + 0.5;
    vec2 climb = floor( vec2( mod( k, 3.0 ), k / 3.0 ) ) - 1.0;
    float stepPixels = 0.25 / max( length( vViewPosition ) * pixelAngle, 1e-6 );
    pitchFar = 1.0 - smoothstep( ${PITCH_PIXELS.far.toFixed(1)}, ${PITCH_PIXELS.near.toFixed(1)}, stepPixels );
    pitchSlope = normalize( vec3( -climb.x, 1.0, -climb.y ) );
    pitchDownX = vec3( -climb.x, 0.0, 0.0 );
    pitchDownZ = vec3( 0.0, 0.0, -climb.y );
    vec3 eye = inverseTransformDirection( normalize( vViewPosition ), viewMatrix );
    pitchSeen = max( vec3( eye.y, dot( eye, pitchDownX ), dot( eye, pitchDownZ ) ), vec3( 1e-3, 0.0, 0.0 ) );
    pitchSeen /= pitchSeen.x + pitchSeen.y + pitchSeen.z;
  }
}
#endif
`;

// Far steps take their face and corner shade from the same average instead of
// the vertex colour. A step thinner than a pixel is shaded at a pixel centre
// outside its triangle under MSAA, where an interpolated colour runs to black.
const PITCH_COLOR = /* glsl */ `
#ifdef TERRAIN_PITCH
vec3 pitchBase = diffuseColor.rgb;
#include <color_fragment>
if ( pitchFar > 0.0 ) {
  float seenShade = dot( pitchSeen, vec3( 1.0, ${FACE_SHADE[0].toFixed(2)}, ${FACE_SHADE[4].toFixed(2)} ) );
  diffuseColor.rgb = mix( max( diffuseColor.rgb, vec3( 0.0 ) ), pitchBase * seenShade * ${PITCH_AO.toFixed(2)}, pitchFar );
}
#else
#include <color_fragment>
#endif
`;

// The normal is not unit length on purpose: its dot with a light is the area
// weighted light on treads and risers.
const PITCH_NORMAL = /* glsl */ `
#ifdef TERRAIN_PITCH
if ( pitchFar > 0.0 ) {
  vec3 seen = vec3( 0.0, pitchSeen.x, 0.0 ) + pitchSeen.y * pitchDownX + pitchSeen.z * pitchDownZ;
  #if NUM_DIR_LIGHTS > 0
    // A riser turned from the sun is dark; it takes nothing off the treads.
    vec3 sun = inverseTransformDirection( directionalLights[ 0 ].direction, viewMatrix );
    float lost = pitchSeen.y * max( -dot( pitchDownX, sun ), 0.0 ) + pitchSeen.z * max( -dot( pitchDownZ, sun ), 0.0 );
    vec3 across = vec3( sun.x, 0.0, sun.z );
    seen += across * ( lost / max( dot( across, across ), 0.05 ) );
  #endif
  normal = mix( normal, ( viewMatrix * vec4( seen, 0.0 ) ).xyz, pitchFar );
  terrainGloss *= 1.0 - pitchFar;
}
#endif
`;

/** VOXEL_LIGHT_SAMPLE, reading far steps from one side of their slope. */
const TERRAIN_LIGHT_SAMPLE = /* glsl */ `
#ifdef TERRAIN_PITCH
VoxelLight voxelLight = voxelLightAt(vVoxelWorld, normalize(mix(vVoxelNormal, pitchSlope, pitchFar)));
#else
${VOXEL_LIGHT_SAMPLE}
#endif
`;

const TERRAIN_MAP = /* glsl */ `
float terrainCreep = 0.0;
${PITCH_FRAGMENT}
vec4 terrainTexel = texture( terrainMap, vTerrainUv );
#ifdef TERRAIN_CUTOUT
  // Mip levels average leaf holes into half-alpha; lift alpha with the mip
  // level so distant canopies stay full instead of dissolving.
  vec2 terrainTexelUv = vTerrainUv.xy * 16.0;
  vec2 tdx = dFdx( terrainTexelUv ), tdy = dFdy( terrainTexelUv );
  float terrainLod = max( 0.0, 0.5 * log2( max( dot( tdx, tdx ), dot( tdy, tdy ) ) ) );
  terrainTexel.a *= 1.0 + terrainLod * 0.35;
#endif
${SPILL_FRAGMENT}
diffuseColor *= terrainTexel;
float terrainCliffMask = 0.0;
float terrainCliffRough = 1.0;
float terrainCliffLedge = 0.0;
#ifdef TERRAIN_STRATA
{
  // World-space geological strata color/roughness banding and vertical fracture
  // crevices on cliff side faces (all graphics tiers, 0 extra triangles).
  float tid = floor( vTerrainUv.z + 0.5 );
  float isCliff = step( ${CLIFF_STRATA_TILES.min}.0 - 0.5, tid ) * step( tid, ${CLIFF_STRATA_TILES.max}.0 + 0.5 );
  isCliff = max( isCliff, step( abs( tid - ${TILE.DUST_ROCK}.0 ), 0.5 ) );
  isCliff = max( isCliff, step( abs( tid - ${TILE.REDROCK_STRATA}.0 ), 0.5 ) );
  float sideMask = 1.0 - smoothstep( 0.35, 0.78, abs( normalize( vVoxelNormal ).y ) );
  float capScale = mix( 1.0, 0.6, step( abs( tid - ${TILE.REDROCK_CLIFF_CREAM}.0 ), 0.5 ) );
  terrainCliffMask = isCliff * sideMask * capScale;
  if ( terrainCliffMask > 0.001 ) {
    float dip = sin( vVoxelWorld.x * 0.023 + vVoxelWorld.z * 0.017 ) * 1.35
      + sin( vVoxelWorld.x * 0.067 - vVoxelWorld.z * 0.053 ) * 0.45;
    float sy = vVoxelWorld.y + dip;
    float bedBroad = sin( sy * 0.95 ) * 0.55 + sin( sy * 2.15 + 1.3 ) * 0.45;
    float bedWave = sy * 5.4 + sin( ( vVoxelWorld.x + vVoxelWorld.z ) * 0.35 ) * 0.8;
    float bedFine = sin( bedWave );
    float parting = smoothstep( 0.76, 0.98, -bedFine );
    vec3 wn = abs( vVoxelNormal );
    float horiz = wn.x > wn.z ? vVoxelWorld.z : vVoxelWorld.x;
    float c1 = abs( sin( horiz * 0.41 + sin( vVoxelWorld.y * 0.19 ) * 0.65 ) );
    float c2 = abs( sin( horiz * 1.13 + 2.1 + sin( vVoxelWorld.y * 0.31 ) * 0.45 ) );
    float crevice = ( 1.0 - smoothstep( 0.0, 0.14, c1 ) ) * 0.65 + ( 1.0 - smoothstep( 0.0, 0.11, c2 ) ) * 0.35;
    float fissureGate = 0.45 + 0.55 * smoothstep( -0.3, 0.6, sin( sy * 0.7 + horiz * 0.17 ) );
    float creviceDark = crevice * fissureGate * 0.18;
    float val = 1.0 + ( bedBroad * 0.11 - parting * 0.14 - creviceDark ) * terrainCliffMask;
    vec3 tint = vec3(
      1.0 + bedBroad * 0.045 * terrainCliffMask,
      1.0 + bedBroad * 0.010 * terrainCliffMask,
      1.0 - bedBroad * 0.050 * terrainCliffMask
    );
    diffuseColor.rgb *= val * tint;
    terrainCliffRough = clamp( 1.0 + bedBroad * 0.42 - parting * 0.65 - crevice * fissureGate * 0.65, 0.2, 1.55 );
    terrainCliffLedge = cos( bedWave ) * 0.14 * terrainCliffMask;
  }
}
#endif
#ifdef TERRAIN_DETAIL
{
  // World-space variation over many blocks hides the per-block repeat: broad
  // dry/damp patches, mid blotches and runoff streaks down walls.
  vec3 faceAxis = abs( vTerrainFace );
  vec2 macroUv = faceAxis.y > 0.5 ? vTerrainRest.xz : vec2( vTerrainRest.x + vTerrainRest.z, vTerrainRest.y );
  float lit = 1.0 - step( 0.5, vTerrainAux.y );
  #ifdef TERRAIN_PITCH
    lit *= 1.0 - 0.7 * pitchFar;  // treads and risers sample the macro map apart
  #endif
  float broad = ( texture( terrainMacroMap, macroUv / 41.0 ).r - 0.5 ) * lit;
  float patchy = ( texture( terrainMacroMap, macroUv / 11.0 + 0.37 ).g - 0.5 ) * lit;
  float streak = texture( terrainMacroMap, vec2( macroUv.x / 9.0, macroUv.y / 31.0 ) ).b;
  diffuseColor.rgb *= 1.0 + broad * 0.24 + patchy * 0.12;
  diffuseColor.rgb *= vec3( 1.0 + broad * 0.06, 1.0, 1.0 - broad * 0.08 );
  // Break the streaks up along the wall height so they never read as stripes.
  float run = smoothstep( 0.38, 0.66, texture( terrainMacroMap, macroUv / 17.0 + 0.71 ).g );
  diffuseColor.rgb *= 1.0 - ( 1.0 - faceAxis.y ) * smoothstep( 0.6, 0.86, streak ) * run * 0.12 * lit;
}
#endif
`;

// Convex block edges catch a one-texel highlight lip, anti-aliased with fwidth.
const TERRAIN_EDGES = /* glsl */ `
${PITCH_COLOR}
${BREAK_EDGES}
#ifdef TERRAIN_EDGES
{
  float mask = floor( vTerrainAux.x * 255.0 + 0.5 );
  vec2 tuv = vTerrainUv.xy;
  float edge = 4.0;
  if ( mod( mask, 2.0 ) >= 1.0 ) edge = min( edge, tuv.x );
  if ( mod( floor( mask * 0.5 ), 2.0 ) >= 1.0 ) edge = min( edge, 1.0 - tuv.x );
  if ( mod( floor( mask * 0.25 ), 2.0 ) >= 1.0 ) edge = min( edge, tuv.y );
  if ( mod( floor( mask * 0.125 ), 2.0 ) >= 1.0 ) edge = min( edge, 1.0 - tuv.y );
  float aa = fwidth( edge ) + 1e-4;
  #ifdef TERRAIN_DETAIL
    // Finer, softer lip: the relief maps already carry the block seams.
    float lip = 1.0 - smoothstep( 0.035 - aa, 0.035 + aa, edge );
    #ifdef TERRAIN_PITCH
      lip *= 1.0 - pitchFar;
    #endif
    #ifdef TERRAIN_ARRIS
      diffuseColor.rgb *= 1.0 + lip * 0.07;
    #else
      diffuseColor.rgb *= 1.0 + lip * 0.11;
    #endif
  #else
    float lip = 1.0 - smoothstep( 0.0625 - aa, 0.0625 + aa, edge );
    #ifdef TERRAIN_PITCH
      lip *= 1.0 - pitchFar;
    #endif
    diffuseColor.rgb *= 1.0 + lip * 0.17;
  #endif
}
#endif
`;

// Pixel relief from the per-layer normal array, in a derivative tangent frame.
const TERRAIN_NORMAL_MAP = /* glsl */ `
float terrainGloss = 0.0;
#ifdef TERRAIN_NORMALS
{
  vec3 q0 = dFdx( - vViewPosition ), q1 = dFdy( - vViewPosition );
  vec2 st0 = dFdx( vTerrainUv.xy ), st1 = dFdy( vTerrainUv.xy );
  vec3 q1perp = cross( q1, normal ), q0perp = cross( normal, q0 );
  vec3 T = q1perp * st0.x + q0perp * st1.x;
  vec3 B = q1perp * st0.y + q0perp * st1.y;
  float det = max( dot( T, T ), dot( B, B ) );
  float scale = det == 0.0 ? 0.0 : inversesqrt( det );
  vec4 surfaceTexel = texture( terrainNormalMap, vTerrainUv );
  vec3 mapN = surfaceTexel.xyz * 2.0 - 1.0;
  #ifdef TERRAIN_DETAIL
    terrainGloss = surfaceTexel.a;
    mapN.z = sqrt( max( 1.0 - dot( mapN.xy, mapN.xy ), 0.0 ) );
    // Panels (blue flag) differ block by block, so a metal wall or a crate
    // stack stops reading as one repeated stamp. Natural ground stays even.
    // The step back behind the face finds its own block: past the organic
    // displacement (0.125), short of a face 0.25 inside a shaped cell.
    vec3 cell = fract( floor( vTerrainRest - vTerrainFace * 0.18 ) * 0.1031 );
    cell += dot( cell, cell.yzx + 33.33 );
    float tone = fract( ( cell.x + cell.y ) * cell.z ) - 0.5;
    diffuseColor.rgb *= 1.0 + surfaceTexel.z * tone * vec3( 0.13, 0.11, 0.09 );
  #endif
  // Creeping material hides the relief and shine underneath it.
  mapN.xy *= 1.0 - terrainCreep;
  terrainGloss *= 1.0 - terrainCreep;
  #ifdef TERRAIN_STRATA
    if ( terrainCliffMask > 0.001 ) {
      mapN = normalize( vec3( mapN.x, mapN.y + terrainCliffLedge, mapN.z ) );
      terrainGloss *= mix( 1.0, terrainCliffRough, terrainCliffMask );
    }
  #endif
${ARRIS_FRAGMENT}
  normal = normalize( mat3( T * scale, B * scale, normal ) * mapN );
}
#endif
${PITCH_NORMAL}`;

// Glass thickens and picks up a faint sky reflection towards grazing angles
// (Schlick fresnel). Head-on panes keep their tile alpha, so sight lines
// through windows stay readable; the alpha lift is capped at +0.25.
const TERRAIN_GLASS_FRESNEL = /* glsl */ `
#if defined( TERRAIN_DETAIL ) && NUM_DIR_LIGHTS > 0
{
  // Per-material sun glint. The lit share of the sun's diffuse term carries the
  // baked and mapped shadows, so shaded faces never sparkle.
  vec3 sunDirection = directionalLights[ 0 ].direction;
  float sunFacing = max( dot( normal, sunDirection ), 0.0 );
  vec3 unshadowed = BRDF_Lambert( diffuseColor.rgb ) * directionalLights[ 0 ].color * sunFacing;
  float sunShare = clamp( dot( reflectedLight.directDiffuse, vec3( 1.0 ) ) / max( dot( unshadowed, vec3( 1.0 ) ), 1e-4 ), 0.0, 1.0 );
  // Muzzle flashes and blasts add direct light too: they must not light the
  // sun's glint inside baked shade.
  sunShare = min( sunShare, voxelLight.sun );
  float glint = pow( max( dot( normal, normalize( sunDirection + normalize( vViewPosition ) ) ), 0.0 ), mix( 8.0, 56.0, terrainGloss ) );
  outgoingLight += directionalLights[ 0 ].color * glint * terrainGloss * terrainGloss * sunShare * step( 0.001, sunFacing ) * 0.45;
}
#endif
#ifndef TERRAIN_GLASS
// Rain-soaked ground (Conquest weather, TERRAIN_WET): open faces darken, up
// faces most, and pick up a grazing sky sheen; covered cells stay dry.
if ( terrainWet > 0.0 ) {
  float wetOpen = smoothstep( 0.55, 0.9, voxelLight.sky ) * terrainWet;
  float wetUp = clamp( vVoxelNormal.y, 0.0, 1.0 );
  #ifdef TERRAIN_PITCH
    wetUp = mix( wetUp, pitchSeen.x, pitchFar );
  #endif
  float wetness = wetOpen * ( 0.3 + 0.7 * wetUp );
  outgoingLight *= 1.0 - 0.32 * wetness;
  float wetFacing = clamp( abs( dot( normal, normalize( vViewPosition ) ) ), 0.0, 1.0 );
  #if NUM_HEMI_LIGHTS > 0
    vec3 wetSky = hemisphereLights[ 0 ].skyColor;
  #else
    vec3 wetSky = vec3( 0.5 );
  #endif
  outgoingLight += wetSky * voxelLight.sky * pow( 1.0 - wetFacing, 4.0 ) * 0.3 * wetness * wetUp;
}
#endif
#ifdef TERRAIN_PITCH
// The tone mapper's toe takes more from one mean than from lit treads and dark
// risers mapped apart: give that back, or dark far roofs turn almost black.
if ( pitchFar > 0.0 ) {
  float toe = max( min( outgoingLight.r, min( outgoingLight.g, outgoingLight.b ) ), 0.0 );
  outgoingLight += pitchFar * ${PITCH_TOE.toFixed(2)} * toe * ( 1.0 - smoothstep( 0.05, 0.09, toe ) );
}
#endif
#ifdef TERRAIN_GLASS
{
  float glassFacing = clamp( abs( dot( normal, normalize( vViewPosition ) ) ), 0.0, 1.0 );
  // The emissive portal film shares this bucket and keeps its own glow.
  float glassFresnel = pow( 1.0 - glassFacing, 5.0 ) * ( 1.0 - step( 0.5, vTerrainAux.y ) );
  #if NUM_HEMI_LIGHTS > 0
    vec3 glassSky = hemisphereLights[ 0 ].skyColor * 0.55;
  #else
    vec3 glassSky = vec3( 0.36, 0.45, 0.55 );
  #endif
  glassSky *= voxelLight.sky;
  outgoingLight = mix( outgoingLight, glassSky, glassFresnel * 0.6 );
  diffuseColor.a = min( 1.0, diffuseColor.a + glassFresnel * 0.25 );
}
#endif
#include <opaque_fragment>
`;

const TERRAIN_EMISSIVE = /* glsl */ `
#include <emissivemap_fragment>
totalEmissiveRadiance += diffuseColor.rgb * vTerrainAux.y * terrainEmissive;
`;

/**
 * Ground wetness 0..1 every terrain material reads (one shared uniform):
 * Conquest weather (conquest-weather-view.js) raises it after rain; 0 skips the term.
 */
export const TERRAIN_WET = { value: 0 };

/**
 * Terrain material: MeshLambert lighting with the texture array, edge lip,
 * optional pixel normals and the voxel light volume patched in. One program
 * per bucket kind; the cache key never changes during a match.
 */
export function createTerrainMaterial(kind, {
  map = null, normalMap = null, macroMap = null, lightUniforms = createVoxelLightUniforms(), edgeShading = true,
  organic = false, plain = false,
} = {}) {
  const material = new THREE.MeshLambertMaterial({
    vertexColors: true,
    alphaTest: kind === 'cutout' ? 0.5 : 0,
    transparent: kind === 'glass',
    depthWrite: kind !== 'glass',
  });
  material.name = `terrain-${kind}`;
  const uniforms = {
    terrainMap: { value: map },
    terrainNormalMap: { value: normalMap },
    terrainMacroMap: { value: macroMap },
    terrainEmissive: { value: 1.7 },
    terrainWet: TERRAIN_WET,
    voxelLightMap: lightUniforms.voxelLightMap,
    voxelLightSize: lightUniforms.voxelLightSize,
    voxelLightParams: lightUniforms.voxelLightParams,
    voxelLightView: lightUniforms.voxelLightView,
    voxelSunMap: lightUniforms.voxelSunMap,
  };
  material.userData.terrainUniforms = uniforms;
  const defines = [
    kind === 'cutout' ? '#define TERRAIN_CUTOUT' : '',
    kind === 'opaque' && !plain ? '#define TERRAIN_PITCH' : '',
    kind === 'opaque' && !plain ? '#define TERRAIN_STRATA' : '',
    edgeShading && kind === 'opaque' ? '#define TERRAIN_EDGES' : '',
    normalMap && kind !== 'glass' ? '#define TERRAIN_NORMALS' : '',
    macroMap && kind !== 'glass' ? '#define TERRAIN_DETAIL' : '',
    organic && macroMap && kind === 'opaque' ? '#define TERRAIN_SPILL' : '',
    organic && normalMap && kind === 'opaque' ? '#define TERRAIN_ARRIS' : '',
    kind === 'glass' ? '#define TERRAIN_GLASS' : '',
  ].filter(Boolean).join('\n');
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `${defines}\n#include <common>\n${TERRAIN_VERTEX_PARS}`)
      .replace('#include <uv_vertex>', `#include <uv_vertex>
  vTerrainUv = vec3( uv, terrainLayer );
  vTerrainAux = terrainAux;
  // Chunk meshes sit at the origin (identity model matrix); falling structure
  // chunks (structure-fx.js) share these materials and move by their matrix.
  vVoxelWorld = ( modelMatrix * vec4( position, 1.0 ) ).xyz;
  vVoxelNormal = mat3( modelMatrix ) * normal;
  #ifdef TERRAIN_DETAIL
    vTerrainRest = position;
    vTerrainFace = normal;
  #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `${defines}\n#include <common>\n${TERRAIN_FRAGMENT_PARS}`)
      .replace('#include <map_fragment>', TERRAIN_MAP)
      .replace('#include <color_fragment>', TERRAIN_EDGES)
      .replace('#include <normal_fragment_maps>', TERRAIN_NORMAL_MAP)
      .replace('#include <emissivemap_fragment>', TERRAIN_EMISSIVE)
      .replace('#include <lights_fragment_begin>', `${TERRAIN_LIGHT_SAMPLE}\n${voxelLightsFragmentBegin()}`)
      .replace('#include <aomap_fragment>', VOXEL_LIGHT_MODULATE)
      .replace('#include <opaque_fragment>', TERRAIN_GLASS_FRESNEL);
  };
  material.customProgramCacheKey = () => `terrain|${kind}|${defines}`;
  return material;
}

/** Per-position hash jitter source for tint code paths -> 0..100. */
function posJitter(x, y, z) {
  return ((x * 7 + y * 13 + z * 31) % 101 + 101) % 101;
}

/** `shapeAt`, or null when it (or the getter carrying it) reports no shaped cell. */
function shapeLookup(shapeAt, getBlock) {
  if (!shapeAt) return null;
  const hasShapes = shapeAt.hasShapes ?? (shapeAt === getBlock.shapeAt ? getBlock.hasShapes : null);
  return hasShapes?.() === false ? null : shapeAt;
}

export class ChunkStore {
  /**
   * @param {THREE.Scene} scene parent; chunk meshes are added to a group at origin
   * @param atlas atlas surface from buildAtlas(): texture(), tileRect(), faceTile()
   * @param getBlockFn live voxel getter (x,y,z)->blockId closed over the CURRENT
   *        store, so rebuilds always read fresh blocks and chunk-border
   *        neighbours resolve exactly across chunk seams.
   * @param getBlockDamage optional live visual damage getter (x,y,z)->0..1
   * `shapeAt` gives the live shape of a cell (default: the getter's own).
   * `shapesIn(cx, cz, visit)` calls visit(x, y, z, shape) for every shaped cell
   * of one 16x16 column (default: the getter's own, when its shapeAt is used);
   * without it a rebuild probes every cell around its chunk.
   * `shapeRadius` is the organic detail ring, unrelated to shaped cells.
   */
  constructor(scene, atlas, getBlockFn, getBlockDamage = () => 0, dimensions = DEFAULT_DIMENSIONS, {
    lightUniforms = createVoxelLightUniforms(), edgeShading = true, plain = false, mapId = null, streamRange = null,
    rim = null, castShadows = false, organic = false, shapeRadius = SHAPE_RADIUS, shapeAt = null,
    shapesIn = null, foliage = false, meshPieces = null, dress = null, dressRadius = 0, nearEditRebuilds = null,
  } = {}) {
    // Rounded leaf shading and chamfered trunks (foliage.js), render only.
    this.foliage = !!foliage && FOLIAGE_MAPS.has(mapId);
    // Procedural mesh pieces (mesh-pieces/): they replace the picture of the cells they cover while those cells are
    // as generated; a changed, damaged or wounded cell shows its voxel body again. Render only, null = off.
    this.meshPieces = meshPieces;
    // High/Ultra: solid and foliage meshes cast into the sun's shadow map.
    this.castShadows = !!castShadows;
    this.dimensions = dimensions;
    // High/Ultra organic terrain (organic-shapes.js): render only. Streamed
    // maps shape the chunks `focus` comes near; the rest stay plain voxels.
    this.mapId = mapId;
    this.organicTable = organic ? shapeTable(mapId) : null;
    this.shapeRadius = shapeRadius;
    // Maps with rock landscapes keep lightweight cliff edge chamfering (zero
    // debris, flat interiors) out to CLIFF_SHAPE_RADIUS (80 m) even on HIGH.
    this.cliffRadius = this.organicTable?.includes(SHAPE.ROCK)
      ? Math.max(shapeRadius, CLIFF_SHAPE_RADIUS)
      : shapeRadius;
    // Whether rock is masonry depends on the cells around it, so edits next to
    // a chunk border reach one cell further.
    this.editReach = this.organicTable?.includes(SHAPE.ROCK) ? 1 : 0;
    // Wound mode 'halo' of the mesh pieces looks at the covered cells around a wound: one cell further.
    if (this.meshPieces?.wound === 'halo') this.editReach = Math.max(this.editReach, 1);
    this.focus = null;               // { cx, cz } the detail rings centre on
    // Render-only trim on plain built walls (dress-mesh.js): 'full' | 'lite' | null, the ring in chunks around the focus.
    this.dress = dressMode(mapId, dress);
    this.dressRadius = this.dress ? (dressRadius > 0 ? dressRadius : DRESS_RADIUS[this.dress]) : 0;
    this.dressSets = null;           // test and capture hook: TRIM_SETS bits instead of the mode's
    this.dressed = new Set();        // chunks that came into the ring; they keep their trim until dressRing sheds it
    this.dressStats = { boxes: 0, quads: 0, ms: 0, chunks: 0 };
    this.focusPinned = false;
    this.levels = new Map();         // chunk key -> 0 plain, 1 cliff chamfer, 2 full shapes, 3 + debris
    this.detailQueue = new Set();
    this.width = Math.ceil(dimensions.sx / CHUNK_X);
    this.depth = Math.ceil(dimensions.sz / CHUNK_Z);
    this.streaming = this.width * this.depth > 512;
    this.chunkRange = this.streaming && streamRange ? new AdaptiveChunkRange(streamRange) : null;
    this.streamRadius = this.chunkRange?.radius ?? 6;
    this.viewPosition = null;
    this.viewChunk = null;
    this.loadQueue = [];
    this.wanted = new Set();
    this.scene = scene;
    this.atlas = atlas;
    this.getBlock = getBlockFn;
    this.getBlockDamage = getBlockDamage;
    this.breakEdges = new BreakEdges(dimensions);
    // Perimeter shell cells above the drawn rim (shared/world/boundary-rim.js)
    // are meshed as air; the boundary-skin scan still reads the whole wall.
    this.rim = rim;
    this.drawnBlock = rim ? rim.wrap(getBlockFn) : getBlockFn;
    // Shaped cells (docs/voxel-shapes.md). Passed beside the getter because
    // rim.wrap drops properties; cells the drawn getter calls air stay air.
    this.shapeAt = shapeAt ?? getBlockFn.shapeAt ?? null;
    this.shapesIn = shapesIn ?? (this.shapeAt === getBlockFn.shapeAt ? getBlockFn.shapesIn ?? null : null);
    this.shapeScratch = null;
    this.stageScratch = null;
    // Per column: the lowest cell that is not an intact opaque block, and the
    // highest cell that is not air. Kept current by applyBlockDelta and trusted
    // by the rebuilds update() runs (shaped cells each rebuild adds itself).
    this.columnLow = new Uint8Array(dimensions.sx * dimensions.sz).fill(UNREAD);
    this.columnTop = new Uint8Array(dimensions.sx * dimensions.sz).fill(UNREAD);
    // FACE_MAP aligned with the atlas sheet via the atlas' own registry, then
    // the map's own surface treatment: whole-tile remaps and boundary skins.
    const surface = mapSurface(mapId);
    this.surface = surface;
    const remap = surface.remap;
    const sides = surface.sides;
    const baseTile = remap
      ? (id, face) => {
        const tile = atlas.faceTile(id, face);
        const skin = remap[tile] ?? tile;
        return face === 2 || face === 3 ? skin : sides?.[skin] ?? skin;
      }
      : (id, face) => atlas.faceTile(id, face);
    // Column cache for boundary walls: -2 unknown, -1 not a wall, else base y.
    // Decided once from the map as it stands when the view is built and never
    // reset by block deltas: the skin is decoration, so a destroyed cell only
    // removes its own faces instead of un-skinning its whole column.
    this.wallBase = surface.boundary ? new Int16Array(dimensions.sx * dimensions.sz).fill(-2) : null;
    if (this.wallBase) this.scanBoundaryWalls();
    const skinTile = surface.boundary
      ? (id, face, x, y, z) => this.boundaryTile(baseTile(id, face), face, x, y, z)
      : baseTile;
    const zone = surface.zone;
    this.FACE_MAP = {
      resolveTile: zone
        ? (id, face, x, y, z) => zone(skinTile(id, face, x, y, z), x, z, dimensions, face, y)
        : skinTile,
    };

    this.group = new THREE.Group();
    this.group.name = 'chunks';
    scene.add(this.group);

    this.chunks = new Map();     // "cx,cz" -> { cx, cz, meshes: [], serial }
    this.dirtyQueue = [];        // FIFO of keys awaiting rebuild
    this.queued = new Set();
    this.dirtyMeta = new Map();  // key -> { direct, srcCx, srcCz } for source-first near sorting
    // Cells the mesher draws as air although the store still holds a block
    // (structure-fx.js covers them with its own proxy meshes): cell index ->
    // reference count. `serial` counts rebuilds, so a caller can tell when
    // every chunk under a set of cells has been rebuilt since a change.
    this.hidden = new Map();
    this.serial = 0;
    /** Counts chunks entering or leaving `chunks`: per-frame followers skip while it stands still. */
    this.membership = 0;
    this.loadedAt = -Infinity;   // last streaming load (update)

    // three hands every plain caster ONE depth material and copies each caster's
    // alphaTest into it. Alpha-tested leaves would bump its version at every
    // switch to or from solid ground, re-resolving the program for most draws.
    this.cutoutDepth = this.castShadows ? new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }) : null;

    const tex = atlas.texture();
    const terrain = atlas.terrainTextures?.() || { map: null, normalMap: null };
    const terrainOptions = { ...terrain, lightUniforms, edgeShading, plain, organic: !!this.organicTable };
    this.lightUniforms = lightUniforms;
    this.materials = {
      opaque: createTerrainMaterial('opaque', terrainOptions),
      cutout: createTerrainMaterial('cutout', terrainOptions),
      glass: createTerrainMaterial('glass', terrainOptions),
      water: createFluidMaterial('water', { map: tex, tileRect: atlas.tileRect(atlas.faceTile(MC_WATER, 2)) }),
      lava: createFluidMaterial('lava', { map: tex, tileRect: atlas.tileRect(atlas.faceTile(MC_LAVA, 2)) }),
    };
    // Smooth walkable ground (docs/smooth-ground.md): where the getter carries
    // a ground field, its surface replaces the block faces it covers.
    const template = getBlockFn.groundField?.()?.template ?? null;
    this.ground = template ? new GroundSurface(template, {
      drawnBlock: this.drawnBlock, getBlockDamage, shapeAt: this.shapeAt, resolveTile: this.FACE_MAP.resolveTile,
      turnable: (tile) => ROTATABLE.has(tile),
    }) : null;
    if (this.ground) {
      this.materials.ground = createGroundMaterial({
        ...terrain, lightUniforms, wet: TERRAIN_WET, dirtLayer: surface.remap?.[TILE.DIRT] ?? TILE.DIRT,
        blend: edgeShading, ending: TERRAIN_GLASS_FRESNEL,
      });
      // The surface pins organic points one column beside it and shades its
      // corners from the cells around them.
      this.editReach = Math.max(this.editReach, this.organicTable ? 2 : 1);
    }
    // Far chunks of a streaming world draw in merged squares.
    this.regions = this.streaming ? new ChunkRegions(this) : null;
    // Streaming battlefields with heavy meshing features grant near-view edits an
    // extra rebuild slot so a 4-chunk corner shot settles in a single frame.
    this.nearEditRebuilds = nearEditRebuilds ?? (
      this.streaming && (this.organicTable || this.ground || this.meshPieces || this.chunkRange)
        ? MAX_NEAR_EDIT_REBUILDS
        : MAX_REBUILDS_PER_FRAME
    );
  }

  /** The bucket of a solid, opaque block. */
  solidBucket(buckets, id) {
    return this.castShadows && SUN_THROUGH.has(id) ? buckets.sheet : buckets.opaque;
  }

  /** The bucket a block, or one material of a shaped cell, meshes into. */
  bucketOf(buckets, id) {
    return FLUID_BUCKETS[id] ? buckets[FLUID_BUCKETS[id]]
      : TRANSLUCENT.has(id) ? buckets.glass
        : CUTOUT.has(id) ? buckets.cutout : this.solidBucket(buckets, id);
  }

  materialFor(bucketName) { return this.materials[bucketName === 'sheet' ? 'opaque' : bucketName]; }

  /** Shadow flags of one terrain mesh: solid ground and leaves cast, level ground need not. */
  setShadowFlags(mesh, bucketName) {
    mesh.receiveShadow = true;
    if (!this.castShadows) return;
    if (bucketName === 'cutout') {
      mesh.castShadow = true;
      mesh.customDepthMaterial = this.cutoutDepth;
    } else if (bucketName === 'opaque' || bucketName === 'ground') {
      mesh.geometry.computeBoundingBox();
      const { min, max } = mesh.geometry.boundingBox;
      mesh.castShadow = max.y - min.y >= FLAT_CASTER_METRES;
    }
  }

  chunkKey(cx, cz) { return cx + ',' + cz; }

  /**
   * Nearest-first bounded working set. Legacy arena maps retain all chunks.
   * `radius` (chunks, square ring around the view chunk) limits a streaming
   * store to the spawn area; the rest of the working set stays in loadQueue.
   */
  initialChunks({ radius = Infinity } = {}) {
    if (this.streaming) {
      if (!this.viewChunk) this.setViewPosition({ x: this.dimensions.sx / 2, z: this.dimensions.sz / 2 });
      const { cx, cz } = this.viewChunk;
      return [...this.wanted].map(key => key.split(',').map(Number))
        .filter(([x, z]) => Math.max(Math.abs(x - cx), Math.abs(z - cz)) <= radius);
    }
    const rows = [];
    for (let z = 0; z < this.depth; z++) for (let x = 0; x < this.width; x++) rows.push([x, z]);
    return rows;
  }

  /**
   * Centre organic detail somewhere other than the streaming point (captures
   * stream ahead of their camera). Follows setViewPosition until called.
   */
  setDetailFocus(position) {
    this.focusPinned = true;
    this.moveFocus(position);
  }

  /** True when no voxel lies within ALOFT_METRES below `position`. */
  aloft({ x, y, z }) {
    const bottom = Math.floor(y) - ALOFT_METRES;
    if (!(bottom > 0)) return false;
    const bx = Math.floor(x), bz = Math.floor(z);
    for (let by = Math.min(this.dimensions.sy - 1, Math.floor(y)); by >= bottom; by--) {
      if (this.drawnBlock(bx, by, bz) !== AIR) return false;
    }
    return true;
  }

  /**
   * Switch the trim of plain walls (dress-mesh.js) to `mode` ('full', 'lite' or null/false) with `radius` chunks of
   * ring (default per mode). Chunks keep the mesh they have until they are rebuilt: the ones that carry trim and
   * the new ring are queued like any detail-ring change (a store that does not stream: all of them). A map that is
   * not dressed ignores it.
   */
  setDress(mode, radius = 0) {
    const next = dressMode(this.mapId, mode);
    const nextRadius = next ? (radius > 0 ? radius : DRESS_RADIUS[next]) : 0;
    if (next === this.dress && nextRadius === this.dressRadius) return;
    const was = this.dress;
    for (const key of this.dressed) if (this.chunks.has(key)) this.detailQueue.add(key);
    this.dressed.clear();
    this.dress = next;
    this.dressRadius = nextRadius;
    if (!this.streaming) {
      if (next || was) for (const key of this.chunks.keys()) this.detailQueue.add(key);
      return;
    }
    // Without an organic ring the focus was never kept (moveFocus had nothing to do): the view chunk stands in.
    const at = this.focus ?? this.viewChunk;
    if (at) this.dressRing(at.cx, at.cz);
  }

  /**
   * Chunks that come within the trim radius of the focus get their trim in one rebuild and keep it until they are
   * DRESS_SHED chunks beyond the ring: then one rebuild sheds it, so the trim drawn stays bounded by the ring however far
   * a match walks.
   */
  dressRing(cx, cz) {
    if (!this.dress) return;
    const r = this.dressRadius;
    for (const key of this.dressed) {
      const [x, z] = key.split(',').map(Number);
      if (Math.max(Math.abs(x - cx), Math.abs(z - cz)) <= r + DRESS_SHED) continue;
      this.dressed.delete(key);
      if (this.chunks.has(key)) this.detailQueue.add(key);
    }
    for (let z = cz - r; z <= cz + r; z++) {
      for (let x = cx - r; x <= cx + r; x++) {
        const key = this.chunkKey(x, z);
        if (this.dressed.has(key)) continue;
        this.dressed.add(key);
        if (this.chunks.has(key)) this.detailQueue.add(key);
      }
    }
    // Nearest first, as the organic ring does (it sorts again below when there is one).
    this.detailQueue = new Set([...this.detailQueue].filter((key) => this.chunks.has(key))
      .sort((a, b) => {
        const p = this.chunks.get(a), q = this.chunks.get(b);
        return (p.cx - cx) ** 2 + (p.cz - cz) ** 2 - (q.cx - cx) ** 2 - (q.cz - cz) ** 2;
      }));
  }

  moveFocus(position, { follow = false } = {}) {
    if ((!this.organicTable && !this.dress) || !this.streaming) return;
    if (!position || !Number.isFinite(position.x) || !Number.isFinite(position.z)) return;
    const cx = Math.floor(position.x / CHUNK_X), cz = Math.floor(position.z / CHUNK_Z);
    if (this.focus?.cx === cx && this.focus?.cz === cz) return;
    // An aircraft crosses a chunk several times a second; remeshing a ring it
    // cannot see would cost a rebuild every frame. It recentres on the way down.
    if (follow && this.focus && this.aloft(position)) return;
    this.focus = { cx, cz };
    this.dressRing(cx, cz);
    if (!this.organicTable) return;
    // Chunks left behind keep their full shape and shed only their debris (3 -> 2):
    // meshing them plain again, and their neighbours with them, is work nobody sees.
    for (const [key, level] of this.levels) {
      if (level !== 3) continue;
      const [x, z] = key.split(',').map(Number);
      if (Math.max(Math.abs(x - cx), Math.abs(z - cz)) <= this.shapeRadius + 1) continue;
      this.levels.set(key, 2);
      this.disposeDebris(this.chunks.get(key));
    }
    // A chunk entering the near ring gets full organic shapes and debris in one rebuild.
    for (let z = cz - this.shapeRadius; z <= cz + this.shapeRadius; z++) {
      for (let x = cx - this.shapeRadius; x <= cx + this.shapeRadius; x++) {
        const key = this.chunkKey(x, z), before = this.levels.get(key) || 0;
        if (before === 3) continue;
        this.levels.set(key, 3);
        if (this.chunks.has(key)) this.detailQueue.add(key);
        if (before >= 2) continue;
        // Turning full-shaped (from plain 0 or cliff-only 1) moves the borders of
        // shaped neighbours. Plain ones pin every point they have, whatever lies beside.
        for (let dz = -1; dz <= 1; dz++) {
          for (let dx = -1; dx <= 1; dx++) {
            const other = this.chunkKey(x + dx, z + dz);
            const otherLevel = this.levels.get(other) || 0;
            const otherRec = this.chunks.get(other);
            if (otherRec && (otherLevel >= 2 || (otherLevel === 1 && otherRec.hasRock))) this.detailQueue.add(other);
          }
        }
      }
    }
    // Outer lightweight cliff ring: soften rock/cliff silhouettes out to cliffRadius
    // (64-80 m) with zero debris and zero wasted remeshes on rock-free chunks.
    if (this.cliffRadius > this.shapeRadius) {
      for (let z = cz - this.cliffRadius; z <= cz + this.cliffRadius; z++) {
        for (let x = cx - this.cliffRadius; x <= cx + this.cliffRadius; x++) {
          const key = this.chunkKey(x, z), before = this.levels.get(key) || 0;
          if (before >= 1) continue;
          this.levels.set(key, 1);
          const rec = this.chunks.get(key);
          if (!rec || !rec.hasRock) continue;
          this.detailQueue.add(key);
          for (let dz = -1; dz <= 1; dz++) {
            for (let dx = -1; dx <= 1; dx++) {
              if (!dx && !dz) continue;
              const other = this.chunkKey(x + dx, z + dz);
              const otherLevel = this.levels.get(other) || 0;
              const otherRec = this.chunks.get(other);
              if (otherRec && otherLevel >= 1 && (otherRec.hasRock || otherLevel >= 2)) {
                this.detailQueue.add(other);
              }
            }
          }
        }
      }
    }
    const distance = (key) => {
      const c = this.chunks.get(key);
      return (c.cx - cx) ** 2 + (c.cz - cz) ** 2;
    };
    this.detailQueue = new Set([...this.detailQueue].filter((key) => this.chunks.has(key))
      .sort((a, b) => distance(a) - distance(b)));
  }

  /** 0 plain voxels, 1 lightweight cliff chamfer, 2 full organic shapes, 3 shapes and debris. */
  levelOf(cx, cz) {
    if (!this.streaming) return 3;
    return this.levels.get(this.chunkKey(cx, cz)) || 0;
  }

  setViewPosition(position, { ensureNear = true } = {}) {
    if (!this.focusPinned) this.moveFocus(position, { follow: true });
    if (!position || !Number.isFinite(position.x) || !Number.isFinite(position.z)) return;
    const cx = Math.max(0, Math.min(this.width - 1, Math.floor(position.x / CHUNK_X)));
    const cz = Math.max(0, Math.min(this.depth - 1, Math.floor(position.z / CHUNK_Z)));
    this.breakEdges?.setView?.(cx, cz);
    if (!this.streaming) return;
    this.viewPosition = { x: position.x, z: position.z };
    if (this.viewChunk?.cx === cx && this.viewChunk?.cz === cz) return;
    this.viewChunk = { cx, cz };
    const rows = [];
    for (let z = Math.max(0, cz - this.streamRadius); z <= Math.min(this.depth - 1, cz + this.streamRadius); z++) {
      for (let x = Math.max(0, cx - this.streamRadius); x <= Math.min(this.width - 1, cx + this.streamRadius); x++) {
        rows.push({ x, z, distance: (x - cx) ** 2 + (z - cz) ** 2 });
      }
    }
    rows.sort((a, b) => a.distance - b.distance || a.z - b.z || a.x - b.x);
    this.wanted = new Set(rows.map(row => this.chunkKey(row.x, row.z)));
    for (const [key, rec] of this.chunks) {
      if (!this.wanted.has(key)) { this.disposeRecord(rec); this.chunks.delete(key); this.membership++; }
    }
    this.dirtyQueue = this.dirtyQueue.filter(key => this.chunks.has(key));
    this.queued = new Set(this.dirtyQueue);
    for (const key of this.dirtyMeta.keys()) if (!this.chunks.has(key)) this.dirtyMeta.delete(key);
    // Guaranteed collision-near geometry, including on respawn/vehicle teleport.
    if (ensureNear) for (const row of rows) {
      if (Math.abs(row.x - cx) <= 1 && Math.abs(row.z - cz) <= 1 && !this.chunks.has(this.chunkKey(row.x, row.z))) {
        this.rebuildChunk(row.x, row.z);
      }
    }
    this.loadQueue = rows.filter(row => !this.chunks.has(this.chunkKey(row.x, row.z)));
  }

  updateStreamingRange(frameSeconds, { targetFps = 0 } = {}) {
    if (!this.chunkRange) return;
    const radius = this.chunkRange.update(frameSeconds, {
      targetFps, pendingLoads: this.loadQueue.length, queued: this.dirtyQueue.length,
    });
    if (radius === this.streamRadius) return;
    this.streamRadius = radius;
    this.viewChunk = null;
    if (this.viewPosition) this.setViewPosition(this.viewPosition, { ensureNear: false });
  }

  buildAll() {
    for (const [cx, cz] of this.initialChunks()) this.rebuildChunk(cx, cz);
    this.loadQueue.length = 0;
    return this;
  }

  /**
   * True when an edit one cell inside a chunk (lx/lz === 1 or 14, distance 2 across
   * the border) can affect neighbour chunk (nx, nz): organic pins/rock masonry,
   * smooth-ground crater/pin halos, foliage crown normals or 'halo' mesh pieces.
   */
  needsHaloDirty(nx, nz, x, y, z) {
    if (!this.streaming || this.foliage || this.meshPieces?.wound === 'halo') return true;
    if (this.organicTable && this.levelOf(nx, nz) > 0) return true;
    if (this.ground) {
      const i = z * this.dimensions.sx + x;
      if (this.ground.template.smooth[i]) {
        const h = this.ground.template.top[i];
        if (y >= h - 4 && y <= h + 1) return true;
      }
    }
    return false;
  }

  /**
   * Queue-safe block mutation from netcode/events: remeshes own chunk plus any
   * neighbour when the changed voxel touches a chunk border. The new block id
   * is not needed: rebuilds read the live store through getBlock.
   */
  applyBlockDelta(x, y, z) {
    const { sx: SX, sy: SY, sz: SZ } = this.dimensions;
    if (x < 0 || z < 0 || x >= SX || z >= SZ || y < 0 || y >= SY) return;
    this.trackColumn(x, y, z);
    const cx = x >> 4, cz = z >> 4;
    this.markDirty(cx, cz, cx, cz);
    // Every cross-border sampler (organic 20x20 cache, ground 20x20 crater halo,
    // CrownNormals) reads at most two cells across the border (lx/lz 0..1 or 14..15).
    const lx = x & 15, lz = z & 15, reach = Math.min(this.editReach, 1);
    const dx = lx <= reach ? -1 : lx >= 15 - reach ? 1 : 0;
    const dz = lz <= reach ? -1 : lz >= 15 - reach ? 1 : 0;
    const distX = dx < 0 ? lx : dx > 0 ? 15 - lx : 0;
    const distZ = dz < 0 ? lz : dz > 0 ? 15 - lz : 0;
    if (dx && (distX === 0 || this.needsHaloDirty(cx + dx, cz, x, y, z))) this.markDirty(cx + dx, cz, cx, cz);
    if (dz && (distZ === 0 || this.needsHaloDirty(cx, cz + dz, x, y, z))) this.markDirty(cx, cz + dz, cx, cz);
    // Corner edits also feed the AO corner sample of the DIAGONAL chunk.
    if (dx && dz && (Math.max(distX, distZ) === 0 || this.needsHaloDirty(cx + dx, cz + dz, x, y, z))) {
      this.markDirty(cx + dx, cz + dz, cx, cz);
    }
  }

  /** True for a drawn, intact, opaque block: no face against it can show. */
  wholeAt(x, y, z) {
    const id = this.drawnBlock(x, y, z);
    if (id === AIR || isSeeThrough(id)) return false;
    if (y < 0) return true;
    const { sx: SX, sz: SZ } = this.dimensions;
    if (this.hidden.size && this.hidden.has(x + SX * (z + SZ * y))) return false;
    return damageStage(this.getBlockDamage(x, y, z)) === 0;
  }

  /** The first height from `y` up whose cell is not whole (SY when all are). */
  lowFrom(x, y, z) {
    const { sy: SY } = this.dimensions;
    while (y < SY && this.wholeAt(x, y, z)) y++;
    return y;
  }

  /** The highest height from `y` down whose cell is not air (-1 when none). */
  topFrom(x, y, z) {
    while (y >= 0 && this.drawnBlock(x, y, z) === AIR) y--;
    return y;
  }

  /** Keep the column cache current for a cell that changed, was damaged, hidden or shown. */
  trackColumn(x, y, z) {
    const column = x + this.dimensions.sx * z;
    const low = this.columnLow[column];
    if (low !== UNREAD && y <= low - 1) {
      if (!this.wholeAt(x, y, z)) this.columnLow[column] = y + 1;
      else if (y === low - 1) this.columnLow[column] = this.lowFrom(x, y + 1, z) + 1;
    }
    const top = this.columnTop[column];
    if (top === UNREAD) return;
    if (this.drawnBlock(x, y, z) !== AIR) this.columnTop[column] = Math.max(top, y + 1);
    else if (y === top - 1) this.columnTop[column] = this.topFrom(x, y - 1, z) + 1;
  }

  /**
   * The layers [first, last] of the chunk at (x0, z0) that can show a face.
   * Further down than one layer under the lowest cell around the chunk that is
   * not whole (`shapedLow`: its lowest shaped one) everything is buried, and
   * above its highest block there is nothing. `tracked` trusts the column cache.
   */
  meshLayers(x0, z0, shapedLow, tracked) {
    const { sx: SX, sy: SY, sz: SZ } = this.dimensions;
    const lows = this.columnLow, tops = this.columnTop;
    let low = shapedLow, top = -1;
    for (let z = z0 - 1; z <= z0 + CHUNK_Z; z++) {
      for (let x = x0 - 1; x <= x0 + CHUNK_X; x++) {
        // Beyond the world edge a chunk meshes against air.
        if (x < 0 || z < 0 || x >= SX || z >= SZ) { low = -1; continue; }
        const column = x + SX * z;
        if (!tracked || lows[column] === UNREAD) lows[column] = this.lowFrom(x, -1, z) + 1;
        if (lows[column] - 1 < low) low = lows[column] - 1;
        if (x < x0 || z < z0 || x >= x0 + CHUNK_X || z >= z0 + CHUNK_Z) continue;
        if (!tracked || tops[column] === UNREAD) tops[column] = this.topFrom(x, SY - 1, z) + 1;
        if (tops[column] - 1 > top) top = tops[column] - 1;
      }
    }
    return { first: Math.max(0, low - 1), last: top };
  }

  /** Resolves every perimeter column's wall base up front (initial map state). */
  scanBoundaryWalls() {
    const { sx: SX, sz: SZ } = this.dimensions;
    for (let z = 0; z < SZ; z++) {
      const edgeZ = Math.min(z, SZ - 1 - z) < BOUNDARY_SHELL;
      for (let x = 0; x < SX; x++) {
        if (edgeZ || Math.min(x, SX - 1 - x) < BOUNDARY_SHELL) this.wallBaseAt(x, z);
      }
    }
  }

  /**
   * Lowest y of the solid run that hangs down from a perimeter column's top,
   * or -1 when the column is no tall boundary wall. Cached per column for the
   * lifetime of the store (see constructor).
   */
  wallBaseAt(x, z) {
    const { sx: SX, sy: SY, sz: SZ } = this.dimensions;
    if (Math.min(x, z, SX - 1 - x, SZ - 1 - z) >= BOUNDARY_SHELL) return -1;
    const index = x + z * SX;
    let base = this.wallBase[index];
    if (base !== -2) return base;
    const solid = (y) => { const id = this.getBlock(x, y, z); return id !== AIR && !isSeeThrough(id); };
    let top = SY - 1;
    while (top >= SY - 1 - BOUNDARY_TOP_SLACK && !solid(top)) top--;
    let y = top;
    while (y >= 0 && solid(y)) y--;
    base = top >= SY - 1 - BOUNDARY_TOP_SLACK && top - y >= BOUNDARY_MIN_RUN ? y + 1 : -1;
    this.wallBase[index] = base;
    return base;
  }

  /**
   * Boundary skin for a side face of a tall perimeter wall: ribbed cladding
   * for the grey shell materials, steel pilasters for METAL, a hazard kick
   * band where the face meets the floor in front of it. Destructible METAL
   * cover inside the map is never a full-height perimeter column, so it keeps
   * its own tile.
   */
  boundaryTile(tile, f, x, y, z) {
    if (f === 2 || f === 3 || x === undefined) return tile;
    const skin = BOUNDARY_SKIN[tile];
    if (skin === undefined) return tile;
    const base = this.wallBaseAt(x, z);
    if (base < 0 || y < base) return tile;
    const n = FACES[f].n;
    const fx = x + n[0], fz = z + n[2];
    const { sx: SX, sz: SZ } = this.dimensions;
    if (fx >= 0 && fz >= 0 && fx < SX && fz < SZ && y > 0) {
      const below = this.getBlock(fx, y - 1, fz);
      // Kick band only where the face meets real floor: a hole blasted into
      // a neighbouring wall column is not floor.
      if (below !== AIR && !isSeeThrough(below) && this.getBlock(fx, y, fz) === AIR) {
        const neighbourBase = this.wallBaseAt(fx, fz);
        if (neighbourBase < 0 || y - 1 < neighbourBase) return TILE.FACADE_BASE;
      }
    }
    if (skin !== TILE.FACADE_PANEL) return skin;
    // Plain masses (BEDROCK walls) get steel pilasters at a fixed rhythm along
    // the wall; authored walls already carry their own METAL pilasters.
    const every = this.surface.pilasterEvery;
    if (every && tile !== TILE.CONCRETE && tile !== TILE.STONE) {
      const along = n[0] !== 0 ? z : x;
      if (along % every === 0) return TILE.FACADE_PILLAR;
    }
    return y % FACADE_JOINT_EVERY === 0 ? TILE.FACADE_JOINT : skin;
  }

  /** Flat cell index (the wire's `x + SX * (z + SZ * y)`); -1 outside the world. */
  cellIndex(x, y, z) {
    const { sx: SX, sy: SY, sz: SZ } = this.dimensions;
    if (x < 0 || z < 0 || y < 0 || x >= SX || z >= SZ || y >= SY) return -1;
    return x + SX * (z + SZ * y);
  }

  /**
   * Draw these cells (flat indices) as air until showCells() releases them.
   * Reference counted; the chunks under them remesh within the usual budget.
   */
  hideCells(cells) {
    const SX = this.dimensions.sx, SZ = this.dimensions.sz;
    for (let i = 0; i < cells.length; i++) {
      const index = cells[i];
      if (!(index >= 0)) continue;
      const count = this.hidden.get(index) || 0;
      this.hidden.set(index, count + 1);
      if (!count) this.applyBlockDelta(index % SX, Math.floor(index / (SX * SZ)), Math.floor(index / SX) % SZ);
    }
  }

  /**
   * Release hidden cells. A cell that is air in the store needs no remesh
   * (the mesh already shows air there); returns how many cells did.
   */
  showCells(cells) {
    const SX = this.dimensions.sx, SZ = this.dimensions.sz;
    let remeshed = 0;
    for (let i = 0; i < cells.length; i++) {
      const index = cells[i];
      const count = this.hidden.get(index);
      if (!count) continue;
      if (count > 1) { this.hidden.set(index, count - 1); continue; }
      this.hidden.delete(index);
      const x = index % SX, y = Math.floor(index / (SX * SZ)), z = Math.floor(index / SX) % SZ;
      if (this.getBlock(x, y, z) === AIR) continue;
      this.applyBlockDelta(x, y, z);
      remeshed++;
    }
    return remeshed;
  }

  /**
   * True once every built chunk holding one of `cells` has been rebuilt after
   * `serial` (a value of `this.serial` read when the cells changed). Chunks
   * that are not built draw nothing there, so they never hold a caller back.
   */
  cellsRebuiltSince(cells, serial) {
    const SX = this.dimensions.sx, SZ = this.dimensions.sz;
    let lastKey = -1;
    for (let i = 0; i < cells.length; i++) {
      const index = cells[i];
      if (!(index >= 0)) continue;
      const cx = (index % SX) >> 4, cz = (Math.floor(index / SX) % SZ) >> 4;
      const key = cx + cz * this.width;
      if (key === lastKey) continue;
      lastKey = key;
      const rec = this.chunks.get(this.chunkKey(cx, cz));
      if (rec && !(rec.serial > serial)) return false;
    }
    return true;
  }

  /**
   * Mesh an arbitrary set of cells with the terrain mesher and materials (one
   * mesh per material bucket, world coordinates). `getBlock` decides which
   * neighbours hide faces and darken AO: the live store for a proxy that must
   * look exactly like the chunk it covers, only the listed cells for a piece
   * that has broken loose. `cells` is a flat [x, y, z, type, ...] list.
   * `shapeAt` gives the shapes of listed cells and of their neighbours (default:
   * the getter's own); null meshes whole blocks.
   */
  meshCells(cells, getBlock, { loose = false, shapeAt = getBlock.shapeAt } = {}) {
    const buckets = newBuckets();
    const rectOf = this.atlas.tileRect;
    const resolveTile = this.FACE_MAP.resolveTile;
    const lookup = shapeLookup(shapeAt, getBlock);
    // A shaped cell of this view; undefined for whole blocks and air.
    const grid = lookup && ((x, y, z) => (getBlock(x, y, z) === AIR ? undefined : lookup(x, y, z) ?? undefined));
    // A piece that broke loose is not organic: it tumbles in dust, and organic
    // detail, debris and creeping material belong to the ground it left.
    // Damaged and shaped cells pin their points here as they do in the terrain
    // around a proxy, or the two would part along the seam.
    const organic = loose ? null : this.organicShapes(getBlock,
      (x, y, z) => damageStage(this.getBlockDamage(x, y, z)) > 0,
      grid && ((x, y, z) => grid(x, y, z) !== undefined));
    const details = organic ? { solid: buckets.opaque, leaf: buckets.cutout } : null;
    const fine = grid ? { gb: getBlock, grid, organic, bucketOf: (id) => this.bucketOf(buckets, id) } : null;
    for (let i = 0; i + 3 < cells.length; i += 4) {
      const wx = cells[i], wy = cells[i + 1], wz = cells[i + 2], id = cells[i + 3];
      if (id === AIR || FLUID_BUCKETS[id] || this.rim?.hides(wx, wy, wz)) continue;
      const shape = lookup?.(wx, wy, wz);
      if (shape) {
        emitShapedCell(wx, wy, wz, shape, fine, rectOf, resolveTile, null);
        continue;
      }
      const bucket = this.bucketOf(buckets, id);
      for (let f = 0; f < 6; f++) {
        const n = FACES[f].n;
        const nx = wx + n[0], ny = wy + n[1], nz = wz + n[2];
        const nb = getBlock(nx, ny, nz);
        if (nb === AIR || (isSeeThrough(nb) && nb !== id)) {
          if (fine && shapeNear(grid, wx, wy, wz, f)) {
            emitNearFace(bucket, wx, wy, wz, f, id, fine, rectOf, resolveTile, null);
          } else if (organic) emitOrganicFace(organic, details, bucket, wx, wy, wz, f, id, rectOf, resolveTile, getBlock);
          else emitFace(bucket, wx, wy, wz, f, id, rectOf, resolveTile, getBlock);
        } else if (fine && grid(nx, ny, nz)) {
          emitNearFace(bucket, wx, wy, wz, f, id, fine, rectOf, resolveTile, null);
        }
      }
    }
    const meshes = [];
    for (const name of ['opaque', 'sheet', 'cutout', 'glass']) {
      const b = buckets[name];
      if (b.index.length === 0) continue;
      const mesh = buildMesh(b, this.materialFor(name));
      mesh.name = `structure-${name}`;
      this.setShadowFlags(mesh, name);
      if (name === 'glass') mesh.renderOrder = 2;
      meshes.push(mesh);
    }
    return meshes;
  }

  /** The cutout leaf tile and its UV hashing, for the tuft layer's hole test (foliage.js). */
  leafHoles() {
    const tile = this.FACE_MAP.resolveTile(LEAVES, 0, 0, 0, 0);
    return { map: this.materials.cutout.userData.terrainUniforms.terrainMap, tile, rotate: ROTATABLE.has(tile), mirror: !NO_MIRROR.has(tile) };
  }

  /** Organic shape sampler over one voxel view, or null on Low/Medium. */
  organicShapes(getBlock, damagedAt = null, isShaped = null) {
    if (!this.organicTable) return null;
    // A shaped cell pins the ground one cell around it, so on a shaped world a
    // change near a chunk border reaches further.
    if (isShaped) this.editReach = 2;
    const wall = this.wallBase, far = this.streaming;
    // The ground surface and its skirts end on exact faces (ground-surface.js).
    const ground = this.ground?.pins(getBlock, shapeLookup(this.shapeAt, this.getBlock)) ?? null;
    return new OrganicShapes({
      mapId: this.mapId,
      table: this.organicTable,
      dimensions: this.dimensions,
      getBlock,
      isShaped,
      // Damaged cells, clad boundary walls and chunks outside the detail ring
      // keep their exact faces; points they touch are pinned from both sides.
      isPinned: damagedAt || wall || far || ground ? (x, y, z) => {
        if (ground?.(x, y, z)) return true;
        if (far && !this.levelOf(x >> 4, z >> 4)) return true;
        if (damagedAt?.(x, y, z)) return true;
        if (!wall) return false;
        const base = this.wallBaseAt(x, z);
        return base >= 0 && y >= base;
      } : null,
      rockOnly: far && this.cliffRadius > this.shapeRadius
        ? (x, _y, z) => this.levelOf(x >> 4, z >> 4) === 1
        : null,
    });
  }

  recordBreak(x, y, z, from, before, to, shape) {
    this.breakEdges.change(x, y, z, isSeeThrough(from) ? AIR : from, before, to, shape);
  }

  markDirty(cx, cz, srcCx = cx, srcCz = cz) {
    if (cx < 0 || cz < 0 || cx >= this.width || cz >= this.depth) return;
    const key = this.chunkKey(cx, cz);
    if (!this.chunks.has(key)) return;
    const direct = srcCx === cx && srcCz === cz;
    const prev = this.dirtyMeta.get(key);
    if (!prev) {
      this.dirtyMeta.set(key, { direct, srcCx, srcCz });
    } else if (direct) {
      prev.direct = true;
      prev.srcCx = cx;
      prev.srcCz = cz;
    } else if (!prev.direct && this.viewChunk) {
      const { cx: vcx, cz: vcz } = this.viewChunk;
      if ((srcCx - vcx) ** 2 + (srcCz - vcz) ** 2 < (prev.srcCx - vcx) ** 2 + (prev.srcCz - vcz) ** 2) {
        prev.srcCx = srcCx;
        prev.srcCz = srcCz;
      }
    }
    if (this.queued.has(key)) return;
    this.queued.add(key);
    this.dirtyQueue.push(key);
  }

  /**
   * Drain the rebuild queue up to MAX_REBUILDS_PER_FRAME entries per frame.
   * Streaming worlds rebuild the edited chunks nearest the view first (prioritizing
   * directly edited chunks over halo-only border neighbours, with extra burst room
   * for near-view edits within NEAR_EDIT_RADIUS), then stream in pending loads
   * while the frame's time budget lasts. Recorded terrain flushes with Infinity.
   */
  update(maxRebuilds = MAX_REBUILDS_PER_FRAME) {
    let n = 0;
    const live = maxRebuilds !== Infinity;
    const editBudget = live && (!!this.organicTable || this.streaming);
    const loadBudget = live && this.streaming;
    const nearMax = live
      ? (maxRebuilds === MAX_REBUILDS_PER_FRAME ? Math.max(maxRebuilds, this.nearEditRebuilds) : maxRebuilds)
      : Infinity;
    const started = live ? performance.now() : 0;
    const elapsed = () => performance.now() - started;
    const budget = rebuildBudgetMs(), nearBudget = nearEditBudgetMs();
    const spent = () => elapsed() >= budget;
    const view = this.streaming ? this.viewChunk : null;
    const isNear = (c, meta) => {
      if (!view) return false;
      const sx = meta ? meta.srcCx : c.cx, sz = meta ? meta.srcCz : c.cz;
      return Math.max(Math.abs(c.cx - view.cx), Math.abs(c.cz - view.cz)) <= NEAR_EDIT_RADIUS
        && Math.max(Math.abs(sx - view.cx), Math.abs(sz - view.cz)) <= NEAR_EDIT_RADIUS;
    };
    if (view && this.dirtyQueue.length > 1) {
      const { cx, cz } = view;
      const ranks = new Map();
      for (let i = 0; i < this.dirtyQueue.length; i++) {
        const key = this.dirtyQueue[i];
        const c = this.chunks.get(key);
        if (!c) { ranks.set(key, [Infinity, 1, Infinity]); continue; }
        const meta = this.dirtyMeta.get(key);
        const sx = meta ? meta.srcCx : c.cx, sz = meta ? meta.srcCz : c.cz;
        const direct = meta ? (meta.direct ? 0 : 1) : 0;
        ranks.set(key, [(sx - cx) ** 2 + (sz - cz) ** 2, direct, (c.cx - cx) ** 2 + (c.cz - cz) ** 2]);
      }
      this.dirtyQueue.sort((a, b) => {
        const pa = ranks.get(a), pb = ranks.get(b);
        return pa[0] - pb[0] || pa[1] - pb[1] || pa[2] - pb[2];
      });
    }
    const nearSettled = started - nearSettleMs(), farSettled = started - farSettleMs();
    let at = 0;
    while (at < this.dirtyQueue.length) {
      const key = this.dirtyQueue[at];
      const c = this.chunks.get(key);
      if (c === undefined) {
        this.dirtyQueue.splice(at, 1);
        this.queued.delete(key);
        this.dirtyMeta.delete(key);
        continue;
      }
      const near = isNear(c, this.dirtyMeta.get(key));
      const limit = near ? nearMax : maxRebuilds;
      if (n >= limit) break;
      if (view && c.editedAt > (near ? nearSettled : farSettled)) { at++; continue; }
      // Its last rebuild tells what this one will take: a frame never starts what it cannot fit.
      if (editBudget && n > 0 && elapsed() + c.buildMs > (near ? nearBudget : budget)) break;
      this.dirtyQueue.splice(at, 1);
      this.queued.delete(key);
      this.dirtyMeta.delete(key);
      this.rebuildChunk(c.cx, c.cz, true);
      if (view) c.editedAt = started;
      n++;
    }
    // One now and then even in busy frames, so a stream of edits never stops the loading.
    let loaded = 0;
    const due = !loadBudget || !n || started - this.loadedAt >= LOAD_EVERY_MS;
    while (due && this.loadQueue.length && n < maxRebuilds && !(loadBudget && loaded > 0 && spent())) {
      const row = this.loadQueue.shift();
      if (!this.chunks.has(this.chunkKey(row.x, row.z))) {
        this.rebuildChunk(row.x, row.z, true);
        this.loadedAt = started;
        n++; loaded++;
      }
    }
    // Detail-ring changes are cosmetic: one a frame, nearest first, and only in
    // a frame that rebuilt nothing else. A replay flush never drains them at once.
    if ((!n && maxRebuilds > 0) || maxRebuilds === Infinity) {
      for (const key of this.detailQueue) {
        this.detailQueue.delete(key);
        const c = this.chunks.get(key);
        if (c === undefined) continue;
        this.rebuildChunk(c.cx, c.cz, true);
        n++;
        break;
      }
    }
    if (live) this.regions?.update(started, n > 0);
    return n;
  }

  get stats() {
    return {
      chunks: this.chunks.size,
      queued: this.dirtyQueue.length,
      pendingLoads: this.loadQueue.length,
      streaming: this.streaming,
      maxChunks: this.streaming ? (2 * (this.chunkRange?.profile.maxRadius ?? this.streamRadius) + 1) ** 2 : this.width * this.depth,
      detailRadius: this.streaming ? this.streamRadius * CHUNK_X : null,
      wantedChunks: this.wanted.size,
      meshes: this.group.children.length,
    };
  }

  /**
   * A detached group with one zero-area triangle per terrain material (same
   * attributes and flags as a chunk mesh). Kept in the scene through shader
   * warm-up, it links every terrain program before play, including buckets
   * the spawn chunks lack (leaves near an HQ stream in later). Draws nothing.
   */
  warmupGroup() {
    const group = new THREE.Group();
    group.name = 'terrain-warmup';
    group.matrixAutoUpdate = false;
    const buckets = newBuckets();
    for (const name of Object.keys(this.materials)) {
      if (name === 'ground') {
        const mesh = buildGroundMesh({ pos: [0, -64, 0], nrm: [0, 127, 0, 0], shade: [204, 0, 0, 255], index: [0, 0, 0] }, this.materials.ground);
        mesh.name = 'terrain-warmup-ground';
        mesh.receiveShadow = true;
        group.add(mesh);
        continue;
      }
      const b = buckets[name];
      for (let i = 0; i < 3; i++) {
        b.pos.push(0, -64, 0); b.nrm.push(0, 1, 0); b.col.push(1, 1, 1); b.uv.push(0, 0);
        b.layer.push(0); b.aux.push(0, 0, 0, 0); b.index.push(i);
      }
      const mesh = buildMesh(b, this.materials[name]);
      mesh.name = `terrain-warmup-${name}`;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    return group;
  }

  dispose() {
    for (const rec of this.chunks.values()) this.disposeRecord(rec);
    this.chunks.clear();
    this.membership++;
    this.breakEdges.clear();
    this.loadQueue.length = 0;
    this.wanted.clear();
    this.dirtyQueue.length = 0;
    this.queued.clear();
    this.dirtyMeta.clear();
    this.hidden.clear();
    this.levels.clear();
    this.detailQueue.clear();
    this.dressed.clear();
    this.shapeScratch = null;
    this.stageScratch = null;
    this.scene.remove(this.group);
    this.regions?.dispose();
    for (const m of Object.values(this.materials)) m.dispose();
    this.cutoutDepth?.dispose();
    this.ground?.dispose();
  }

  disposeRecord(rec) {
    this.regions?.changed(rec.cx, rec.cz, performance.now());
    for (const mesh of rec.meshes) {
      this.group.remove(mesh);
      mesh.geometry.dispose();
    }
    rec.meshes.length = 0;
    this.disposeDebris(rec);
  }

  disposeDebris(rec) {
    if (!rec) return;
    for (const lod of rec.debris || []) {
      this.group.remove(lod);
      lod.levels[0].object.geometry.dispose();
    }
    rec.debris = null;
  }

  /** Debris is its own draw behind a distance LOD, dropped beyond DEBRIS_RANGE. */
  addDebris(rec, bucket, material) {
    if (bucket.index.length === 0) return;
    const mesh = buildMesh(bucket, material);
    mesh.name = 'debris';
    mesh.receiveShadow = true;
    const center = mesh.geometry.boundingSphere.center;
    const lod = new THREE.LOD();
    lod.name = 'debris-lod';
    lod.position.copy(center);
    lod.matrixAutoUpdate = false;
    lod.updateMatrix();
    mesh.position.copy(center).negate();
    mesh.updateMatrix();
    lod.addLevel(mesh, 0);
    const hidden = new THREE.Object3D();
    hidden.matrixAutoUpdate = false;
    lod.addLevel(hidden, DEBRIS_RANGE);
    (rec.debris ||= []).push(lod);
    this.group.add(lod);
  }

  /**
   * The shaped cells around the chunk at (x0, z0), or null when there are none
   * to consider. `fine` is what the faces near one are meshed against, null
   * without a shaped cell within one voxel: they are indexed like the rebuild's
   * halo, `slot` holding 1 + the position in `list` (0 for whole blocks and
   * air), and a damaged one is listed as it is drawn, eroded. `isShaped` answers
   * the organic pin, `low` is the lowest height in `list` (SY without one).
   * The arrays are reused by the next call.
   */
  chunkShapes(x0, z0, gb, lookup) {
    const { sy: SY } = this.dimensions;
    const scratch = this.shapeScratch ??= {
      slot: new Uint16Array(HALO_LAYER * (SY + 2)), at: [], list: [], damaged: [],
      pin: new Uint8Array(PIN_X * PIN_Z * SY), pins: [],
    };
    const { slot, at, list, damaged, pin, pins } = scratch;
    for (let i = 0; i < at.length; i++) slot[at[i]] = 0;
    for (let i = 0; i < pins.length; i++) pin[pins[i]] = 0;
    at.length = list.length = damaged.length = pins.length = 0;
    const bx = x0 - 1, bz = z0 - 1;
    let low = SY;
    const add = (x, y, z, shape) => {
      const hx = x - bx, hz = z - bz;
      if (hx < 0 || hz < 0 || hx >= STRIDE_X || hz >= STRIDE_Z) return;
      // Cells the drawn view calls air (hidden, above the rim) have no geometry.
      if (gb(x, y, z) === AIR) return;
      const index = hx + STRIDE_X * hz + HALO_LAYER * (y + 1);
      const stage = damageStage(this.getBlockDamage(x, y, z));
      at.push(index);
      damaged.push(stage > 0 ? 1 : 0);
      slot[index] = list.push(stage ? erodedShape(shape, x, y, z, stage) : shape);
      if (y < low) low = y;
    };
    let isShaped = (x, y, z) => !!lookup(x, y, z);
    if (this.shapesIn) {
      const visit = (x, y, z, shape) => {
        const px = x - x0 + 2, pz = z - z0 + 2;
        if (px < 0 || pz < 0 || px >= PIN_X || pz >= PIN_Z) return;
        const index = px + PIN_X * (pz + PIN_Z * y);
        pin[index] = 1;
        pins.push(index);
        add(x, y, z, shape);
      };
      const cx = x0 >> 4, cz = z0 >> 4;
      for (let z = Math.max(0, cz - 1); z <= Math.min(this.depth - 1, cz + 1); z++) {
        for (let x = Math.max(0, cx - 1); x <= Math.min(this.width - 1, cx + 1); x++) this.shapesIn(x, z, visit);
      }
      if (!pins.length) return null;
      // The same answers as the world's lookup, from this build's own bitmap.
      isShaped = (x, y, z) => {
        const px = x - x0 + 2, pz = z - z0 + 2;
        if (px < 0 || pz < 0 || px >= PIN_X || pz >= PIN_Z) return !!lookup(x, y, z);
        return y >= 0 && y < SY && pin[px + PIN_X * (pz + PIN_Z * y)] === 1;
      };
    } else {
      for (let y = 0; y < SY; y++) {
        for (let z = bz; z < bz + STRIDE_Z; z++) {
          for (let x = bx; x < bx + STRIDE_X; x++) {
            // Most of the volume is air, which has no shape to ask for.
            if (gb(x, y, z) === AIR) continue;
            const shape = lookup(x, y, z);
            if (shape) add(x, y, z, shape);
          }
        }
      }
    }
    const fine = list.length ? {
      gb,
      slot, list, damaged, at,
      // A shaped cell of the halo; undefined for whole blocks, air and outside.
      grid: (x, y, z) => {
        const hx = (x - bx) | 0, hz = (z - bz) | 0;
        if ((hx >>> 0) >= STRIDE_X || (hz >>> 0) >= STRIDE_Z || (y >>> 0) >= SY) return undefined;
        const found = slot[hx + STRIDE_X * hz + HALO_LAYER * (y + 1)];
        return found ? list[found - 1] : undefined;
      },
    } : null;
    return { fine, isShaped, low };
  }

  /**
   * Mesh one chunk from the live store. update() passes `tracked`: whatever
   * changed before its rebuilds came through applyBlockDelta. A direct call
   * reads the columns again.
   */
  rebuildChunk(cx, cz, tracked = false) {
    const { sy: SY } = this.dimensions;
    if (cx < 0 || cz < 0 || cx >= this.width || cz >= this.depth) return;
    const buildStarted = performance.now();
    const key = this.chunkKey(cx, cz);
    let rec = this.chunks.get(key);
    if (rec === undefined) {
      rec = { cx, cz, meshes: [], serial: 0, hasRock: false, buildMs: 0, editedAt: -Infinity, leafLow: 0, leafHigh: -1 };
      this.chunks.set(key, rec);
      this.membership++;
      this.regions?.changed(cx, cz, buildStarted);
    } else {
      this.disposeRecord(rec);          // dispose-safe: old geometry freed first
    }
    rec.serial = ++this.serial;
    this.detailQueue.delete(key);     // any rebuild applies the current level
    this.dirtyMeta.delete(key);

    const buckets = newBuckets();
    const x0 = cx << 4, z0 = cz << 4;
    // Beyond the world edge there is nothing to occlude or hide behind: the
    // store's out-of-range wall must not darken shoreline AO or cull the
    // outer faces an outside camera (spectator, captures) can see.
    const { sx: SX, sz: SZ } = this.dimensions;
    const store = this.drawnBlock, hidden = this.hidden, SXZ = SX * SZ;
    const inner = hidden.size
      ? (x, y, z) => (y >= 0 && hidden.has(x + SX * z + SXZ * y) ? AIR : store(x, y, z))
      : store;
    const gb = (x, y, z) => (x < 0 || z < 0 || x >= SX || z >= SZ ? AIR : inner(x, y, z));
    const rectOf = this.atlas.tileRect;
    const resolveTile = this.FACE_MAP.resolveTile;
    // `fine` is null unless a shaped cell is within reach: every other chunk
    // (and every map without shapes) takes the whole-block path below unchanged.
    const lookup = shapeLookup(this.shapeAt, this.getBlock);
    const shaped = lookup ? this.chunkShapes(x0, z0, gb, lookup) : null;
    const fine = shaped?.fine ?? null;
    const { first, last } = this.meshLayers(x0, z0, shaped?.low ?? SY, tracked);
    // Smooth columns of this chunk and beside it (ground-surface.js). A cell
    // under a column's surface keeps only the faces the surface cannot cover.
    const ground = this.ground;
    ground?.refresh(x0, z0);
    const smooth = ground?.beginChunk(x0, z0, gb, lookup) ?? false;
    // A one-voxel halo includes neighbour visibility and corner AO samples.
    // Cache intact results too: each block's live damage is read once per build.
    const strideX = CHUNK_X + 2, strideZ = CHUNK_Z + 2;
    const stageLen = strideX * strideZ * (SY + 2);
    const stages = this.stageScratch?.length === stageLen
      ? this.stageScratch
      : (this.stageScratch = new Int8Array(stageLen));
    stages.fill(-1);
    if (fine) for (const index of fine.at) stages[index] = SHAPED_STAGE;
    const damageAt = (x, y, z) => {
      // Top voxels of smooth columns stay whole (their damage darkens the smooth
      // ground surface), so adjacent chipped cells never emit faces into them.
      if (smooth && ground.top(x, z) === y) return null;
      const index = x - x0 + 1 + strideX * (z - z0 + 1 + strideZ * (y + 1));
      let stage = stages[index];
      if (stage === -1) {
        stage = damageStage(this.getBlockDamage(x, y, z));
        stages[index] = stage;
      }
      // A shaped cell erodes in its own grid (chunkShapes), not as a block.
      return stage > 0 ? damageCells(x, y, z, stage) : null;
    };
    damageAt.grid = fine?.grid ?? null;
    // Organic shapes see the store including hidden cells, so a structure proxy
    // and the terrain around it agree on every shared point. The damage halo is
    // one cell wide, which is as far as the sampler asks about damage; shaped
    // cells it knows two wide (and the world beyond), so both chunks at a border
    // agree.
    const solid = hidden.size ? (x, y, z) => (x < 0 || z < 0 || x >= SX || z >= SZ ? AIR : store(x, y, z)) : gb;
    // A shaped cell pins the ground one cell around it, so on a shaped world a
    // change near a chunk border reaches further.
    if (lookup && this.organicTable) this.editReach = 2;
    const organic = this.organicShapes(solid, (x, y, z) => damageAt(x, y, z) !== null,
      shaped?.isShaped ?? null)?.beginChunk(x0, z0);
    const details = organic && this.levelOf(cx, cz) === 3 ? newBuckets(DEBRIS_BUCKETS) : null;
    if (fine) {
      fine.organic = organic;
      fine.bucketOf = (id) => this.bucketOf(buckets, id);
    }
    const crowns = this.foliage ? new CrownNormals(gb) : null;
    // The tuft layer replaces the loose leaf clumps of the organic debris.
    if (crowns && organic) organic.leafClumps = false;
    const whole = (x, y, z) => !damageAt(x, y, z) && !damageAt.grid?.(x, y, z);
    // Mesh pieces of this chunk (null: none). A piece stands while its cell is as generated (same block, same shape,
    // no damage); wound mode 'halo' also wants the covered cells around it as generated.
    const pieces = this.meshPieces?.chunkHas(cx, cz) ? this.meshPieces : null;
    const pieceDamaged = (x, y, z, s) => (s
      ? !!fine.damaged[s - 1]
      : !!damageAt(x, y, z) || (smooth && ground.top(x, z) === y && damageStage(this.getBlockDamage(x, y, z)) > 0));
    const around = pieces?.wound === 'halo' ? (x, y, z) => {
      const at = fine ? fine.slot[x - x0 + 1 + strideX * (z - z0 + 1 + strideZ * (y + 1))] : 0;
      return { id: gb(x, y, z), shape: at ? fine.list[at - 1] : null, damaged: pieceDamaged(x, y, z, at) };
    } : null;

    // Trim (dress-mesh.js) once the chunk has come within the trim ring: this pass lists the cells it may dress.
    const fractures = this.breakEdges.begin(cx, cz, this.getBlock, this.shapeAt);
    const dressCells = this.dress && (!this.streaming || this.dressed.has(key)) ? [] : null;
    const dressable = dressCells !== null ? dressTable(this.mapId) : null;
    const rockTable = this.cliffRadius > this.shapeRadius ? this.organicTable : null;
    let hasRock = false, leafLow = last + 1, leafHigh = -1;
    for (let ly = first; ly <= last; ly++) {
      for (let lz = 0; lz < CHUNK_Z; lz++) {
        const wz = z0 + lz;
        for (let lx = 0; lx < CHUNK_X; lx++) {
          const wx = x0 + lx;
          const id = gb(wx, ly, wz);
          if (id === AIR) continue;
          if (crowns !== null && LEAF_IDS.has(id)) {
            leafHigh = ly;
            if (leafLow > ly) leafLow = ly;
          }
          if (fractures) buckets.opaque.breakMask = fractures[lx + 16 * (lz + 16 * ly)];
          if (dressCells !== null && dressable[id]) dressCells.push(wx, ly, wz);
          const at = lx + 1 + strideX * (lz + 1 + strideZ * (ly + 1));
          const slot = fine ? fine.slot[at] : 0;
          // A mesh piece draws instead of the cell's own faces (all of them, or the faces its skip lists).
          let skip = null;
          const piece = pieces ? pieces.pieceAt(wx, ly, wz) : undefined;
          if (piece && piece.id === id && pieces.intact(piece, slot ? fine.list[slot - 1] : null, pieceDamaged(wx, ly, wz, slot))
            && (!around || pieces.intactAround(piece, around))) {
            pieces.emit(this.bucketOf(buckets, id), piece, resolveTile, macroTone, MACRO_AMPLITUDE);
            if (piece.skip.all) continue;
            skip = piece.skip;
          }
          if (slot) {
            emitShapedCell(wx, ly, wz, fine.list[slot - 1], fine, rectOf, resolveTile, damageAt, skip);
            continue;
          }
          const bucket = this.bucketOf(buckets, id);
          const own = smooth ? ground.top(wx, wz) : -1;
          // The top voxel of a smooth column: the surface covers it, so its
          // damage shows on the surface (darkened) instead of as chipped cells.
          const capped = ly === own;
          if (!capped && damageAt(wx, ly, wz)) {
            emitDamagedBlock(bucket, wx, ly, wz, id, rectOf, resolveTile, gb, damageAt);
            continue;
          }
          const cut = crowns && ly > own ? trunkMask(gb, whole, this.mapId, wx, ly, wz) : 0;
          if (cut) {
            emitTrunk(bucket, wx, ly, wz, cut, {
              getBlock: gb, whole, mapId: this.mapId, seeThrough: isSeeThrough, resolveTile,
              emit: (f) => emitFace(bucket, wx, ly, wz, f, id, rectOf, resolveTile, gb, null, true),
            });
            continue;
          }
          const leafFrom = crowns && LEAF_IDS.has(id) ? bucket.verts : -1;
          for (let f = 0; f < 6; f++) {
            const fd = FACES[f];
            // Visible unless fully hidden: air, or see-through neighbour of another kind.
            const nx = wx + fd.n[0], ny = ly + fd.n[1], nz = wz + fd.n[2];
            const nb = gb(nx, ny, nz);
            const open = nb === AIR || (isSeeThrough(nb) && nb !== id);
            const faceId = capped && f !== 2 && f !== 3 && ground.raised(wx, wz, ly, f) ? underOf(id) : id;
            if (own >= 0 && ly <= own) {
              // Under the surface: no top face, and no wall towards a column
              // whose surface meets this one on the shared edge. Below that
              // column's top the wall stays: a blast may have opened a cavity.
              if (capped && f === 2) continue;
              const beside = f === 2 || f === 3 ? -1 : ground.top(nx, nz);
              if (beside >= 0 && ny >= beside) continue;
              if (capped && open && f !== 3) {
                // The wall below a raised edge: the soil under the turf, whose
                // rim the skirt draws further up.
                if (fine && shapesTouch(fine, f, at)) {
                  emitNearFace(bucket, wx, ly, wz, f, faceId, fine, rectOf, resolveTile, damageAt, true);
                } else emitFace(bucket, wx, ly, wz, f, faceId, rectOf, resolveTile, gb, null, true);
                continue;
              }
            }
            // The cell under a surface never shows through a chipped top voxel.
            if (!open && smooth && ground.top(nx, nz) === ny) continue;
            if (open) {
              if (!hasRock && rockTable && rockTable[id] === SHAPE.ROCK && organic && !organic.architectural(wx, ly, wz, id)) {
                hasRock = true;
              }
              // A shaped cell beside an open face, in the slab it opens onto or
              // along its edges changes culling or corner shading.
              if (fine && shapesTouch(fine, f, at)) {
                emitNearFace(bucket, wx, ly, wz, f, id, fine, rectOf, resolveTile, damageAt);
              } else if (organic) emitOrganicFace(organic, details, bucket, wx, ly, wz, f, id, rectOf, resolveTile, gb);
              else emitFace(bucket, wx, ly, wz, f, id, rectOf, resolveTile, gb);
            } else if (fine?.slot[at + TOUCH_NEIGHBOUR[f]]) {
              // A shaped neighbour leaves parts of the face open.
              emitNearFace(bucket, wx, ly, wz, f, faceId, fine, rectOf, resolveTile, damageAt, capped && f !== 3);
            } else if (damageAt(nx, ny, nz)) {
              // A chipped neighbour exposes parts of this otherwise hidden
              // intact face. Cover those holes, including across chunk seams.
              emitUncoveredFace(bucket, wx, ly, wz, f, faceId, rectOf, resolveTile, gb, damageAt);
            }
          }
          if (leafFrom >= 0) softenLeafVerts(bucket, leafFrom, crowns, wx, ly, wz);
        }
      }
    }

    rec.hasRock = hasRock;
    rec.leafLow = leafLow; rec.leafHigh = leafHigh;

    // Render-only trim on plain built walls (dress-mesh.js), once the chunk has come within the trim ring. A cell that is
    // shaped, damaged or covered by a mesh piece keeps its own picture; the rules read one cell around a cell.
    if (dressCells !== null) {
      const started = performance.now(), store = this.meshPieces, quads = buckets.opaque.verts;
      const skipDress = (x, y, z) => {
        if (store && store.pieceAt(x, y, z)) return true;
        // Beyond the one-cell halo the build's arrays know nothing: ask the store.
        if (x < x0 - 1 || z < z0 - 1 || x > x0 + CHUNK_X || z > z0 + CHUNK_Z) {
          return !!lookup?.(x, y, z) || damageStage(this.getBlockDamage(x, y, z)) > 0;
        }
        return !!fine?.grid(x, y, z) || damageAt(x, y, z) !== null;
      };
      const stats = this.dressStats;
      stats.boxes += dressChunk({
        bucket: buckets.opaque, gb, x0, z0, first, last, lite: this.dress === 'lite', flags: this.dressSets,
        skip: skipDress, tileOf: resolveTile, piece: store ? (x, y, z) => !!store.pieceAt(x, y, z) : null, cells: dressCells,
        mapId: this.mapId,
      });
      stats.quads += (buckets.opaque.verts - quads) / 4;
      stats.ms += performance.now() - started;
      stats.chunks++;
    }

    if (smooth) {
      // The surface itself; its skirts join the opaque bucket.
      const covered = (x, y, z) => {
        const id = gb(x, y, z);
        return id !== AIR && !isSeeThrough(id) && !damageAt(x, y, z) && !fine?.grid(x, y, z);
      };
      // The pebbles and foot rubble the covered top faces would have carried.
      if (details) {
        for (let wz = z0; wz < z0 + CHUNK_Z; wz++) {
          for (let wx = x0; wx < x0 + CHUNK_X; wx++) {
            const h = ground.top(wx, wz);
            if (h < 0 || gb(wx, h + 1, wz) !== AIR) continue;
            organic.scatter(details.solid, wx, h, wz, gb(wx, h, wz), resolveTile, FACE_SHADE[2],
              (x, z) => ground.heightAt(x, z, wx, wz) - (h + 1));
          }
        }
      }
      const surface = ground.emit(buckets.opaque, covered, { macroTone, faceShade: FACE_SHADE, faceUv: skirtUv });
      if (surface) {
        const mesh = buildGroundMesh(surface, this.materials.ground);
        mesh.name = 'ground';
        this.setShadowFlags(mesh, 'ground');
        rec.meshes.push(mesh);
        this.group.add(mesh);
      }
    }

    for (const name of Object.keys(buckets)) {
      const b = buckets[name];
      if (b.index.length === 0) continue;
      const mesh = buildMesh(b, this.materialFor(name));
      mesh.name = name;
      // The voxel light volume bakes the terrain's shade; with a shadow map the
      // solid and leaf meshes also cast, so near shadows have exact edges.
      this.setShadowFlags(mesh, name);
      if (name === 'glass') mesh.renderOrder = 2;
      if (name === 'water') mesh.renderOrder = 3;
      rec.meshes.push(mesh);
      this.group.add(mesh);
    }
    if (details) {
      this.addDebris(rec, details.solid, this.materials.opaque);
      this.addDebris(rec, details.leaf, this.materials.cutout);
    }
    rec.buildMs = performance.now() - buildStarted;
  }
}

/** Chunks beyond the trim ring a chunk keeps its trim before a rebuild sheds it (hysteresis against churn). */
const DRESS_SHED = 2;

/** The trim mode a map gets for a request ('full' | 'lite' | null): only the dressed maps, only known modes. */
function dressMode(mapId, mode) {
  return DRESS_MAPS.has(mapId) && (mode === 'full' || mode === 'lite') ? mode : null;
}

/** Skirt UVs with the same per-block mirror as the whole face (ground-surface.js). */
const skirtUv = (x, y, z, f, tile, u, t, out) => transformUv(u, t, faceUvTransform(x, y, z, f, tile), out);

/** A growing typed array: every rebuild fills the same memory again and leaves no garbage. */
class Stream {
  constructor(Type) {
    this.array = new Type(1024);
    this.length = 0;
  }

  /** Make room for `count` more values and take it; returns where they start. */
  take(count) {
    const from = this.length, to = this.length = from + count;
    if (to > this.array.length) {
      const grown = new this.array.constructor(Math.max(to, this.array.length * 2));
      grown.set(this.array);
      this.array = grown;
    }
    return from;
  }

  push(...values) {
    const count = values.length;
    let to = this.take(count);
    const { array } = this;
    for (let i = 0; i < count; i++) array[to++] = values[i];
  }

  slice(from = 0, to = this.length) { return this.array.slice(from, to); }
}

function newBucket(flags = {}) {
  return {
    pos: new Stream(Float32Array), nrm: new Stream(Float32Array), col: new Stream(Float32Array), uv: new Stream(Float32Array),
    layer: new Stream(Float32Array), aux: new Stream(Uint8Array), index: new Stream(Uint32Array), verts: 0, breakMask: 0,
    atlasUv: false, ...flags,
  };
}

function emptyBucket(bucket) {
  const { pos, nrm, col, uv, layer, aux, index } = bucket;
  pos.length = nrm.length = col.length = uv.length = layer.length = aux.length = index.length = 0;
  bucket.verts = bucket.breakMask = 0;
  return bucket;
}

// One set serves every mesh in turn: meshing never nests.
const BUCKETS = {
  opaque: newBucket(), sheet: newBucket(), cutout: newBucket({ cutout: true }), glass: newBucket({ glass: true }),
  water: newBucket({ atlasUv: true }), lava: newBucket({ atlasUv: true }),
};
const DEBRIS_BUCKETS = { solid: newBucket(), leaf: newBucket({ cutout: true }) };

function newBuckets(buckets = BUCKETS) {
  for (const name in buckets) emptyBucket(buckets[name]);
  return buckets;
}

// A chipped block and the quarter-cells around it, 6 x 6 x 6: bit 0 darkens
// corners, bit 1 hides the faces of the block being meshed.
const BITES = new Uint8Array(216);
/** Per neighbour offset -1, 0, 1: [first index in BITES, cells, the neighbour's own first cell]. */
const BITE_SPANS = [[0, 1, DAMAGE_GRID - 1], [1, DAMAGE_GRID, 0], [DAMAGE_GRID + 1, 1, 0]];
const biteStride = ([x, y, z]) => x + 6 * y + 36 * z;
/** Per face: the index of its first cell in the layer at 0, the strides along its frame and to the layer in front. */
const BITE_FACES = FACES.map(({ n, u, v }) => ({
  first: biteStride(n.map((side, i) => (side ? 1 : u[i] < 0 || v[i] < 0 ? DAMAGE_GRID : 1))),
  layer: biteStride(n.map(Math.abs)), out: biteStride(n), u: biteStride(u), v: biteStride(v),
}));
/** Corner shading of the 16 quarter-cells of one layer: 0 hidden, else 1 | four 2-bit AO indices. */
const BITE_CODES = new Uint16Array(DAMAGE_GRID * DAMAGE_GRID);

/** Fill BITES around block (wx, wy, wz); with `f` only the slab face f opens onto. */
function readBites(gb, damageAt, wx, wy, wz, id, f = -1) {
  const n = f < 0 ? null : FACES[f].n;
  for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (n && dx * n[0] + dy * n[1] + dz * n[2] !== 1) continue;
    const other = gb(wx + dx, wy + dy, wz + dz);
    // A shaped cell hides with the sub-voxel at the point, whatever its block id.
    const shape = other === AIR ? null : damageAt.grid?.(wx + dx, wy + dy, wz + dz);
    const mask = other === AIR || shape ? null : damageAt(wx + dx, wy + dy, wz + dz);
    const bits = (material) => (material === AIR ? 0 : isSeeThrough(material) && material !== id ? 1 : 3);
    const solid = shape ? 0 : bits(other);
    const [x0, w, ox] = BITE_SPANS[dx + 1], [y0, h, oy] = BITE_SPANS[dy + 1], [z0, d, oz] = BITE_SPANS[dz + 1];
    for (let z = 0; z < d; z++) for (let y = 0; y < h; y++) {
      const row = x0 + 6 * (y0 + y) + 36 * (z0 + z);
      for (let x = 0; x < w; x++) {
        const cx = ox + x, cy = oy + y, cz = oz + z;
        BITES[row + x] = shape
          ? bits(shape.cells[(cx * shape.res / DAMAGE_GRID | 0) + shape.res * ((cy * shape.res / DAMAGE_GRID | 0) + shape.res * (cz * shape.res / DAMAGE_GRID | 0))])
          : mask && !mask[cx + DAMAGE_GRID * (cy + DAMAGE_GRID * cz)] ? 0 : solid;
      }
    }
  }
}

function emitDamagedBlock(bucket, wx, wy, wz, id, rectOf, resolveTile, gb, damageAt) {
  readBites(gb, damageAt, wx, wy, wz, id);
  for (let f = 0; f < 6; f++) {
    for (let layer = 0; layer < DAMAGE_GRID; layer++) emitBites(bucket, wx, wy, wz, f, layer, id, false, rectOf, resolveTile);
  }
}

/** The parts of a whole block's face that a chipped neighbour leaves open. */
function emitUncoveredFace(bucket, wx, wy, wz, f, id, rectOf, resolveTile, gb, damageAt) {
  readBites(gb, damageAt, wx, wy, wz, id, f);
  emitBites(bucket, wx, wy, wz, f, f & 1 ? 0 : DAMAGE_GRID - 1, id, true, rectOf, resolveTile);
}

/**
 * The open quarter-cells of one layer of face f, with the original full-block
 * texture scale and cut AO. Neighbours whose corners all shade alike join into
 * one rectangle: that is the same picture with fewer quads.
 */
function emitBites(bucket, wx, wy, wz, f, layer, id, whole, tileRectFn, resolveTile) {
  const { first, layer: step, out, u: du, v: dv } = BITE_FACES[f];
  const emissive = glowByte(id, f) > 0, origin = first + layer * step;
  let any = false;
  for (let b = 0; b < DAMAGE_GRID; b++) for (let a = 0; a < DAMAGE_GRID; a++) {
    const i = origin + a * du + b * dv, front = i + out;
    let code = 0;
    if ((whole || BITES[i]) && !(BITES[front] & 2)) {
      code = 1;
      any = true;
      if (!emissive) {
        const u0 = BITES[front - du] & 1, u1 = BITES[front + du] & 1, v0 = BITES[front - dv] & 1, v1 = BITES[front + dv] & 1;
        code |= aoIndex(u0, v0, BITES[front - du - dv] & 1) << 1 | aoIndex(u1, v0, BITES[front + du - dv] & 1) << 3
          | aoIndex(u1, v1, BITES[front + du + dv] & 1) << 5 | aoIndex(u0, v1, BITES[front - du + dv] & 1) << 7;
      }
    }
    BITE_CODES[a + DAMAGE_GRID * b] = code;
  }
  if (!any) return;
  const plane = layer + Number((f & 1) === 0), isCut = plane > 0 && plane < DAMAGE_GRID;
  const tile = resolveTile(isCut && id === GRASS ? DIRT : id, f, wx, wy, wz);
  const rect = tileRectFn(tile), transform = faceUvTransform(wx, wy, wz, f, tile);
  for (let b = 0; b < DAMAGE_GRID; b++) for (let a = 0; a < DAMAGE_GRID; a++) {
    const code = BITE_CODES[a + DAMAGE_GRID * b];
    if (!code) continue;
    const corner = code >> 1 & 3;
    let a1 = a + 1, b1 = b + 1;
    if ((code >> 3 & 3) === corner && (code >> 5 & 3) === corner && code >> 7 === corner) {
      while (a1 < DAMAGE_GRID && BITE_CODES[a1 + DAMAGE_GRID * b] === code) a1++;
      grow: for (; b1 < DAMAGE_GRID; b1++) {
        for (let k = a; k < a1; k++) if (BITE_CODES[k + DAMAGE_GRID * b1] !== code) break grow;
      }
      for (let j = b; j < b1; j++) for (let k = a; k < a1; k++) BITE_CODES[k + DAMAGE_GRID * j] = 0;
    }
    emitBiteRect(bucket, wx, wy, wz, f, plane, a, b, a1, b1, code, id, tile, rect, transform);
  }
}

/** One rectangle of quarter-cells, (a0, b0) to (a1, b1) in the face's frame. */
function emitBiteRect(bucket, wx, wy, wz, f, plane, a0, b0, a1, b1, code, id, tile, rect, transform) {
  const fd = FACES[f], axis = f >> 1, base = bucket.verts;
  const isCut = plane > 0 && plane < DAMAGE_GRID;
  const grassTop = GRASS_TOPS.has(id) && f === 2 && !isCut;
  const glow = glowByte(id, f), emissive = glow > 0;
  const shade = emissive ? 1 : FACE_SHADE[f] * (isCut ? 0.82 : 1)
    * (1 + (grassTop ? (posJitter(wx, wy, wz) - 50) * 0.0006 : 0));
  const ao = AO_SCRATCH;
  for (let c = 0; c < 4; c++) {
    const level = ao[c] = AO_LEVELS[3 - (code >> (1 + 2 * c) & 3)];
    const u = (CORNER_UV[c][0] ? a1 : a0) / DAMAGE_GRID, v = (CORNER_UV[c][1] ? b1 : b0) / DAMAGE_GRID;
    locate(fd, axis, plane / DAMAGE_GRID, u, v);
    const px = wx + LOCAL[0], py = wy + LOCAL[1], pz = wz + LOCAL[2];
    bucket.pos.push(px, py, pz);
    bucket.nrm.push(fd.n[0], fd.n[1], fd.n[2]);
    const k = shade * level * (emissive ? 1 : 1 + macroTone(px, py, pz) * MACRO_AMPLITUDE);
    bucket.col.push(k * (grassTop ? 1.02 : 1), k, k * (grassTop ? 0.94 : 1));
    if (bucket.atlasUv) {
      bucket.uv.push(rect.u0 + (rect.u1 - rect.u0) * u, rect.v1 + (rect.v0 - rect.v1) * v);
    } else {
      transformUv(u, 1 - v, transform, UV_SCRATCH);
      bucket.uv.push(UV_SCRATCH[0], UV_SCRATCH[1]);
    }
    bucket.layer.push(tile);
    bucket.aux.push(0, glow, isCut && !emissive ? 16 : 0, 0);
  }
  if (ao[0] + ao[2] > ao[1] + ao[3]) {
    bucket.index.push(base + 1, base + 2, base + 3, base + 1, base + 3, base);
  } else {
    bucket.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  bucket.verts += 4;
}

/**
 * One visible face on High/Ultra: natural ground may take creeping material,
 * a subdivided organic shape and debris; everything else stays the plain quad.
 */
function emitOrganicFace(organic, details, bucket, wx, wy, wz, f, id, tileRectFn, resolveTile, gb) {
  if (bucket.atlasUv || bucket.glass || EMISSIVE.has(id)) {
    emitFace(bucket, wx, wy, wz, f, id, tileRectFn, resolveTile, gb);
    return;
  }
  const fd = FACES[f];
  const spill = bucket.cutout ? null : organic.spill(wx, wy, wz, f, fd, id, resolveTile);
  const grid = organic.cell(wx, wy, wz) !== SHAPE.CRISP ? organic.faceGrid(wx, wy, wz, fd) : null;
  if (grid) emitGridFace(bucket, wx, wy, wz, f, id, resolveTile, gb, grid, spill);
  // Natural ground gets no ruled edge lip, whether or not this face moved.
  else emitFace(bucket, wx, wy, wz, f, id, tileRectFn, resolveTile, gb, spill, !organic.built(wx, wy, wz, id));
  if (!details) return;
  // Both paths leave this face's corner AO in AO_SCRATCH.
  const light = FACE_SHADE[f] * (AO_SCRATCH[0] + AO_SCRATCH[1] + AO_SCRATCH[2] + AO_SCRATCH[3]) / 4;
  organic.debris(details.solid, details.leaf, wx, wy, wz, f, fd, id, resolveTile, light);
}

/** Creeping-material bits from face-frame edges/corners into tile UV space. */
function tileSpillMask(mask, cornerUv) {
  let out = 0;
  for (let e = 0; e < 4; e++) {
    if (!(mask & (1 << e))) continue;
    const [a, b] = FACE_EDGES[e];
    const A = cornerUv[a], B = cornerUv[b];
    out |= A[0] === B[0] ? (A[0] < 0.5 ? 1 : 2) : (A[1] < 0.5 ? 4 : 8);
  }
  for (let c = 0; c < 4; c++) {
    if (!(mask & (16 << c))) continue;
    const t = cornerUv[c];
    out |= 16 << (t[0] > 0.5 ? (t[1] > 0.5 ? 2 : 1) : (t[1] > 0.5 ? 3 : 0));
  }
  return out;
}

/** A face subdivided by organic-shapes.js: same shading as emitFace, per vertex. */
function emitGridFace(bucket, wx, wy, wz, f, id, resolveTile, gb, grid, spill) {
  const fd = FACES[f];
  const tile = resolveTile(id, f, wx, wy, wz);
  const sx = wx + fd.n[0], sy = wy + fd.n[1], sz = wz + fd.n[2];
  const ux = fd.u[0], uy = fd.u[1], uz = fd.u[2];
  const vx = fd.v[0], vy = fd.v[1], vz = fd.v[2];
  const grassTopFace = GRASS_TOPS.has(id) && f === 2;
  const shade = FACE_SHADE[f] * (1 + (grassTopFace ? (posJitter(wx, wy, wz) - 50) * 0.0006 : 0));
  const side = f !== 2 && f !== 3 && !bucket.cutout;
  const grimeBottom = side && occ(gb, sx, sy - 1, sz) ? GRIME_FLOOR : 1;
  const grimeTop = side && occ(gb, sx, sy + 1, sz) ? GRIME_CEILING : 1;
  const transform = faceUvTransform(wx, wy, wz, f, tile);
  const ao = AO_SCRATCH;
  for (let c = 0; c < 4; c++) {
    const su = CORNER_UV[c][0] ? 1 : -1, sv = CORNER_UV[c][1] ? 1 : -1;
    ao[c] = aoLevel(
      occ(gb, sx + su * ux, sy + su * uy, sz + su * uz),
      occ(gb, sx + sv * vx, sy + sv * vy, sz + sv * vz),
      occ(gb, sx + su * ux + sv * vx, sy + su * uy + sv * vy, sz + su * uz + sv * vz));
    transformUv(CORNER_UV[c][0], 1 - CORNER_UV[c][1], transform, CORNER_T[c]);
  }
  const creep = spill ? tileSpillMask(spill.mask, CORNER_T) : 0;
  const layer = spill ? spill.layer : 0;

  const { U, V, points } = grid;
  const base = bucket.verts;
  let p = 0;
  for (let j = 0; j < V.length; j++) {
    for (let i = 0; i < U.length; i++, p += 7) {
      const cu = U[i] / 4, cv = V[j] / 4;
      const px = wx + fd.o[0] + cu * ux + cv * vx + points[p];
      const py = wy + fd.o[1] + cu * uy + cv * vy + points[p + 1];
      const pz = wz + fd.o[2] + cu * uz + cv * vz + points[p + 2];
      bucket.pos.push(px, py, pz);
      bucket.nrm.push(points[p + 3], points[p + 4], points[p + 5]);
      const level = (1 - cv) * ((1 - cu) * ao[0] + cu * ao[1]) + cv * ((1 - cu) * ao[3] + cu * ao[2]);
      const k = level * shade * (1 + macroTone(px, py, pz) * MACRO_AMPLITUDE)
        * (grimeBottom + (grimeTop - grimeBottom) * cv) * points[p + 6];
      bucket.col.push(k * (grassTopFace ? 1.02 : 1), k, k * (grassTopFace ? 0.94 : 1));
      transformUv(cu, 1 - cv, transform, UV_SCRATCH);
      bucket.uv.push(UV_SCRATCH[0], UV_SCRATCH[1]);
      bucket.layer.push(tile);
      bucket.aux.push(0, 0, layer, creep);
    }
  }
  const row = U.length;
  for (let j = 0; j + 1 < V.length; j++) {
    for (let i = 0; i + 1 < row; i++) {
      const a = base + i + j * row, b = a + 1, c = b + row, d = a + row;
      // Split each cell towards the face centre, so rounded corners stay symmetric.
      if ((U[i] < 2) === (V[j] < 2)) bucket.index.push(a, b, c, a, c, d);
      else bucket.index.push(a, b, d, b, c, d);
    }
  }
  bucket.verts += U.length * V.length;
}

const UV_SCRATCH = [0, 0];
const AO_SCRATCH = [0, 0, 0, 0];
const CORNER_T = [[0, 0], [0, 0], [0, 0], [0, 0]];
/** Face-frame edges (-u, +u, -v, +v) as their two corner indices. */
const FACE_EDGES = [[0, 3], [1, 2], [0, 1], [3, 2]];

/**
 * Emit one visible quad into a bucket with per-vertex baked colour:
 * AO level x directional shade x macro tone x grime (+ grass-top warm tint and
 * hash jitter). Local UVs run u along the face, t down the tile image, then
 * through the block's hashed rotation/mirror; aux carries the convex-edge
 * mask and the emissive flag for the terrain shader.
 */
function emitFace(bucket, wx, wy, wz, f, id, tileRectFn, resolveTile, gb, spill = null, noLip = false) {
  const fd = FACES[f];
  const tile = resolveTile(id, f, wx, wy, wz);
  const rect = tileRectFn(tile);
  const base = bucket.verts;

  // Corner AO samples sit on the slab this face opens onto.
  const sx = wx + fd.n[0], sy = wy + fd.n[1], sz = wz + fd.n[2];
  const ux = fd.u[0], uy = fd.u[1], uz = fd.u[2];
  const vx = fd.v[0], vy = fd.v[1], vz = fd.v[2];

  const glow = glowByte(id, f);
  const emissive = glow > 0;
  const shade = emissive ? 1 : FACE_SHADE[f];
  const grassTopFace = GRASS_TOPS.has(id) && f === 2;
  const warmR = grassTopFace ? 1.02 : 1;
  const warmG = grassTopFace ? 1.0 : 1;
  const warmB = grassTopFace ? 0.94 : 1;
  const jitBase = grassTopFace ? (posJitter(wx, wy, wz) - 50) * 0.0006 : 0; // ±3%
  const solidBucket = !bucket.atlasUv && !bucket.cutout && !bucket.glass;
  // Walls darken towards the floor they stand on and under a ceiling.
  const side = f !== 2 && f !== 3 && solidBucket && !emissive;
  const grimeBottom = side && occ(gb, sx, sy - 1, sz) ? GRIME_FLOOR : 1;
  const grimeTop = side && occ(gb, sx, sy + 1, sz) ? GRIME_CEILING : 1;
  const transform = faceUvTransform(wx, wy, wz, f, tile);

  const ao = AO_SCRATCH;
  for (let c = 0; c < 4; c++) {
    const cu = CORNER_UV[c][0], cv = CORNER_UV[c][1];
    const su = cu === 1 ? 1 : -1;
    const sv = cv === 1 ? 1 : -1;
    let lvl = 1;
    if (!emissive) {
      const s1 = occ(gb, sx + su * ux, sy + su * uy, sz + su * uz);
      const s2 = occ(gb, sx + sv * vx, sy + sv * vy, sz + sv * vz);
      const co = occ(gb, sx + su * ux + sv * vx, sy + su * uy + sv * vy, sz + su * uz + sv * vz);
      lvl = aoLevel(s1, s2, co);
    }
    ao[c] = lvl;

    const px = wx + fd.o[0] + cu * ux + cv * vx;
    const py = wy + fd.o[1] + cu * uy + cv * vy;
    const pz = wz + fd.o[2] + cu * uz + cv * vz;
    bucket.pos.push(px, py, pz);
    bucket.nrm.push(fd.n[0], fd.n[1], fd.n[2]);

    let k = lvl * shade * (1 + jitBase);   // per-position variance, uniform per quad
    if (!emissive) k *= (1 + macroTone(px, py, pz) * MACRO_AMPLITUDE) * (cv ? grimeTop : grimeBottom);
    bucket.col.push(k * warmR, k * warmG, k * warmB);

    if (bucket.atlasUv) {
      bucket.uv.push(cu === 0 ? rect.u0 : rect.u1, cv === 0 ? rect.v1 : rect.v0);
    } else {
      transformUv(cu, 1 - cv, transform, CORNER_T[c]);
      bucket.uv.push(CORNER_T[c][0], CORNER_T[c][1]);
    }
  }

  const exposed = !emissive && !spill ? bucket.breakMask || 0 : 0;
  let fracture = exposed & (1 << f) ? 16 : 0;
  let edgeMask = 0;
  if (solidBucket && !noLip) {
    // A face edge is convex when the block beside it along that edge is open.
    for (let e = 0; e < 4; e++) {
      const du = e === 0 ? -1 : e === 1 ? 1 : 0;
      const dv = e === 2 ? -1 : e === 3 ? 1 : 0;
      if (occ(gb, wx + du * ux + dv * vx, wy + du * uy + dv * vy, wz + du * uz + dv * vz)) continue;
      const [a, b] = FACE_EDGES[e];
      const A = CORNER_T[a], B = CORNER_T[b];
      const bit = A[0] === B[0] ? (A[0] < 0.5 ? 1 : 2) : (A[1] < 0.5 ? 4 : 8);
      edgeMask |= bit;
      if (exposed & BREAK_SIDES[f][e]) fracture |= bit;
    }
  }
  const creep = spill ? tileSpillMask(spill.mask, CORNER_T) : 0;
  for (let c = 0; c < 4; c++) {
    bucket.layer.push(tile);
    bucket.aux.push(edgeMask, glow, spill ? spill.layer : fracture, creep);
  }

  // Standard anisotropy fix: flip the split diagonal so AO gradients interpolate cleanly.
  if (ao[0] + ao[2] > ao[1] + ao[3]) {
    bucket.index.push(base + 1, base + 2, base + 3, base + 1, base + 3, base);
  } else {
    bucket.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  bucket.verts += 4;
}

function occ(gb, x, y, z) {
  return NO_OCCLUDE.has(gb(x, y, z)) ? 0 : 1;
}

// ------------------------------------------------------------- shaped cells
// `fine` is what the faces near a shaped cell are meshed against: the block
// getter (gb), the Shape of a cell (grid(), undefined for a whole block or air),
// the organic sampler or null, and the bucket of a material (bucketOf).

/** stages[] mark of a shaped cell: its damage is already in its grid. */
const SHAPED_STAGE = -2;

/** Per face: the cells (offsets) whose shape can change that face of a whole block. */
const TOUCH_CELLS = FACES.map(({ n, u, v }) => {
  const cells = [];
  for (let a = -1; a <= 1; a++) {
    for (let b = -1; b <= 1; b++) {
      // The slab in front of the face (neighbour, AO and grime samples).
      cells.push([n[0] + a * u[0] + b * v[0], n[1] + a * u[1] + b * v[1], n[2] + a * u[2] + b * v[2]]);
      // The four cells beside the block along the face's edges (edge lip).
      if (Math.abs(a) + Math.abs(b) === 1) cells.push([a * u[0] + b * v[0], a * u[1] + b * v[1], a * u[2] + b * v[2]]);
    }
  }
  return cells;
});

/** TOUCH_CELLS as index offsets in the chunk's one-voxel halo. */
const TOUCH = TOUCH_CELLS.map((cells) => Int32Array.from(cells,
  ([x, y, z]) => x + (CHUNK_X + 2) * (z + (CHUNK_Z + 2) * y)));

/** Per face: the halo index offset of the neighbour it faces. */
const TOUCH_NEIGHBOUR = FACES.map(({ n }) => n[0] + (CHUNK_X + 2) * (n[2] + (CHUNK_Z + 2) * n[1]));

/**
 * Whether a shaped cell can change face f of the block at halo index `at`. The
 * halo covers every sample of an own cell, so the offsets stay inside it
 * (below and above the world the slots are empty).
 */
function shapesTouch(fine, f, at) {
  const offsets = TOUCH[f], slot = fine.slot;
  for (let i = 0; i < offsets.length; i++) {
    if (slot[at + offsets[i]]) return true;
  }
  return false;
}

/** shapesTouch() for cells meshed without a chunk halo: asks the shape getter. */
function shapeNear(grid, wx, wy, wz, f) {
  const cells = TOUCH_CELLS[f];
  for (let i = 0; i < cells.length; i++) {
    if (grid(wx + cells[i][0], wy + cells[i][1], wz + cells[i][2])) return true;
  }
  return false;
}

/** Sample distance for the corner, grime and edge probes: inside any sub-voxel up to res 8. */
const PROBE = 1 / 16;

/** occ() for a world point: in a shaped cell only its solid sub-voxels occlude. */
function occAt(fine, px, py, pz) {
  const x = Math.floor(px), y = Math.floor(py), z = Math.floor(pz);
  const grid = fine.grid(x, y, z);
  if (!grid) return occ(fine.gb, x, y, z);
  const { res, cells } = grid;
  return cells[(((px - x) * res) | 0) + res * ((((py - y) * res) | 0) + res * (((pz - z) * res) | 0))] ? 1 : 0;
}

const WHOLE = { res: 1, cells: [0] };
function wholeBlock(id) {
  WHOLE.cells[0] = id;
  return WHOLE;
}

/** The visible faces of a shaped cell: cached quads inside it, culled quads on its boundary. */
function emitShapedCell(wx, wy, wz, shape, fine, rectOf, resolveTile, damageAt, skip = null) {
  const cached = shapeRects(shape, isSeeThrough);
  const pitch = shapePitch(shape);
  for (let f = 0; f < 6; f++) {
    const marked = pitchFace(pitch, f) ? pitch : 0;
    // Mesh pieces: faces (of the listed materials) the piece draws instead.
    const hideInner = skip && ((skip.faces | skip.inner) >> f) & 1;
    const hideOpen = skip && (skip.faces >> f) & 1;
    if (!hideInner || skip.mats) emitShapeRects(wx, wy, wz, f, cached.inner[f], fine, rectOf, resolveTile, marked, hideInner ? skip.mats : null);
    const n = FACES[f].n;
    const nx = wx + n[0], ny = wy + n[1], nz = wz + n[2];
    const other = fine.grid(nx, ny, nz);
    let rects = null;
    if (other) rects = boundaryRects(shape, f, other, isSeeThrough);
    else {
      const nb = fine.gb(nx, ny, nz);
      if (nb === AIR) rects = cached.open[f];
      else {
        const eroded = damageAt?.(nx, ny, nz);
        if (eroded) {
          rects = boundaryRects(shape, f, { res: DAMAGE_GRID, cells: eroded.map(solid => (solid ? nb : 0)) }, isSeeThrough);
        } else if (isSeeThrough(nb)) rects = boundaryRects(shape, f, wholeBlock(nb), isSeeThrough);
      }
    }
    if (rects && (!hideOpen || skip.mats)) emitShapeRects(wx, wy, wz, f, rects, fine, rectOf, resolveTile, marked, hideOpen ? skip.mats : null);
  }
}

/** The rectangles of a shaped cell, each in the bucket of its own material. */
function emitShapeRects(wx, wy, wz, f, rects, fine, rectOf, resolveTile, pitch = 0, hide = null) {
  for (let i = 0; i < rects.length; i += 6) {
    const material = rects[i + 5] & (CUT - 1);
    if (hide && hide.has(material)) continue;
    // Natural ground gets no ruled edge lip, shaped or not.
    const noLip = !!fine.organic && fine.organic.natural(wx, wy, wz, material);
    emitRect(fine.bucketOf(material), wx, wy, wz, f, rects, i, fine, rectOf, resolveTile, null, noLip, pitch);
  }
}

/** Face f of a whole block with a shaped cell within reach: fine culling, corner shading and edges. */
function emitNearFace(bucket, wx, wy, wz, f, id, fine, rectOf, resolveTile, damageAt, forceNoLip = false) {
  const n = FACES[f].n;
  const nx = wx + n[0], ny = wy + n[1], nz = wz + n[2];
  const other = fine.grid(nx, ny, nz);
  let rects;
  if (other) rects = boundaryRects(wholeBlock(id), f, other, isSeeThrough);
  else {
    const nb = fine.gb(nx, ny, nz);
    if (nb !== AIR && !(isSeeThrough(nb) && nb !== id)) {
      if (damageAt?.(nx, ny, nz)) {
        emitUncoveredFace(bucket, wx, wy, wz, f, id, rectOf, resolveTile, fine.gb, damageAt);
      }
      return;
    }
    rects = [(f & 1) === 0 ? 1 : 0, 0, 0, 1, 1, id];
  }
  if (!rects.length) return;
  // Next to a shape it is still the ground it was (pinned flat): material still
  // creeps onto it and natural blocks still get no ruled lip (emitOrganicFace).
  const organic = bucket.atlasUv || bucket.glass || EMISSIVE.has(id) ? null : fine.organic;
  const spill = organic && !bucket.cutout ? organic.spill(wx, wy, wz, f, FACES[f], id, resolveTile) : null;
  const noLip = forceNoLip || (!!organic && !organic.built(wx, wy, wz, id));
  for (let i = 0; i < rects.length; i += 6) {
    emitRect(bucket, wx, wy, wz, f, rects, i, fine, rectOf, resolveTile, spill, noLip);
  }
}

const LOCAL = [0, 0, 0];

/** LOCAL = the cell-local point at face coordinates (u, v) of a face on `plane`. */
function locate(fd, axis, plane, u, v) {
  LOCAL[0] = fd.o[0] + u * fd.u[0] + v * fd.v[0];
  LOCAL[1] = fd.o[1] + u * fd.u[1] + v * fd.v[1];
  LOCAL[2] = fd.o[2] + u * fd.u[2] + v * fd.v[2];
  LOCAL[axis] = plane;
}

/**
 * emitFace() for a rectangle [plane, u0, v0, u1, v1, material] of a cell face:
 * the same tile transform (UVs are the sub-rectangle of the block's tile, so
 * textures run on across subdivided blocks), shading and split, with fine
 * probes. A whole face with nothing fine around comes out as emitFace's.
 * `pitch` (shapePitch) marks a stair face in the high bits of aux.x, for the
 * far look of the terrain shader (TERRAIN_PITCH).
 */
function emitRect(bucket, wx, wy, wz, f, rects, i, fine, tileRectFn, resolveTile, spill = null, noLip = false,
  pitch = 0) {
  const plane = rects[i], u0 = rects[i + 1], v0 = rects[i + 2], u1 = rects[i + 3], v1 = rects[i + 4];
  // `cut`: opened by damage, shaded as the inside of a chipped block.
  const id = rects[i + 5] & (CUT - 1), cut = rects[i + 5] >= CUT;
  const fd = FACES[f], axis = f >> 1;
  const nx = fd.n[0], ny = fd.n[1], nz = fd.n[2];
  const ux = fd.u[0], uy = fd.u[1], uz = fd.u[2];
  const vx = fd.v[0], vy = fd.v[1], vz = fd.v[2];
  // A face inside the cell cuts through the block: turf shows its soil there,
  // except on top, where an authored notched step stays turf.
  const textureId = plane > 0 && plane < 1 && (f !== 2 || cut) && id === GRASS ? DIRT : id;
  const tile = resolveTile(textureId, f, wx, wy, wz);
  const rect = tileRectFn(tile);
  const base = bucket.verts;
  const glow = glowByte(id, f);
  const emissive = glow > 0;
  const shade = emissive ? 1 : FACE_SHADE[f] * (cut ? 0.82 : 1);
  const grassTopFace = GRASS_TOPS.has(textureId) && f === 2;
  const warmR = grassTopFace ? 1.02 : 1;
  const warmB = grassTopFace ? 0.94 : 1;
  const jitBase = grassTopFace ? (posJitter(wx, wy, wz) - 50) * 0.0006 : 0;
  const solidBucket = !bucket.atlasUv && !bucket.cutout && !bucket.glass;
  const transform = faceUvTransform(wx, wy, wz, f, tile);
  let grimeBottom = 1, grimeTop = 1;
  if (f !== 2 && f !== 3 && solidBucket && !emissive) {
    locate(fd, axis, plane, (u0 + u1) / 2, v0);
    const gx = wx + LOCAL[0] + nx * PROBE, gz = wz + LOCAL[2] + nz * PROBE;
    if (occAt(fine, gx, wy - PROBE, gz)) grimeBottom = GRIME_FLOOR;
    if (occAt(fine, gx, wy + 1 + PROBE, gz)) grimeTop = GRIME_CEILING;
  }

  const ao = AO_SCRATCH;
  for (let c = 0; c < 4; c++) {
    const cu = CORNER_UV[c][0], cv = CORNER_UV[c][1];
    const su = cu === 1 ? 1 : -1, sv = cv === 1 ? 1 : -1;
    const u = cu ? u1 : u0, v = cv ? v1 : v0;
    locate(fd, axis, plane, u, v);
    const height = LOCAL[1];
    const px = wx + LOCAL[0], py = wy + LOCAL[1], pz = wz + LOCAL[2];
    let lvl = 1;
    if (!emissive) {
      const ax = su * ux * PROBE, ay = su * uy * PROBE, az = su * uz * PROBE;
      const bx = sv * vx * PROBE, by = sv * vy * PROBE, bz = sv * vz * PROBE;
      const fx = px + nx * PROBE, fy = py + ny * PROBE, fz = pz + nz * PROBE;
      lvl = aoLevel(occAt(fine, fx + ax - bx, fy + ay - by, fz + az - bz),
        occAt(fine, fx - ax + bx, fy - ay + by, fz - az + bz),
        occAt(fine, fx + ax + bx, fy + ay + by, fz + az + bz));
    }
    ao[c] = lvl;
    bucket.pos.push(px, py, pz);
    bucket.nrm.push(nx, ny, nz);
    let k = lvl * shade * (1 + jitBase);
    if (!emissive) {
      const grime = height <= 0 ? grimeBottom : height >= 1 ? grimeTop : grimeBottom + (grimeTop - grimeBottom) * height;
      k *= (1 + macroTone(px, py, pz) * MACRO_AMPLITUDE) * grime;
    }
    bucket.col.push(k * warmR, k, k * warmB);
    if (bucket.atlasUv) {
      bucket.uv.push(rect.u0 + (rect.u1 - rect.u0) * u, rect.v1 + (rect.v0 - rect.v1) * v);
    } else {
      transformUv(u, 1 - v, transform, CORNER_T[c]);
      bucket.uv.push(CORNER_T[c][0], CORNER_T[c][1]);
    }
  }

  const exposed = !emissive && !spill ? bucket.breakMask || 0 : 0;
  const interior = plane > 0 && plane < 1;
  let fracture = cut || (exposed & (interior ? 64 : 1 << f)) ? 16 : 0;
  let edgeMask = 0;
  if (solidBucket && !noLip) {
    // The lip lives on the tile border, so only sides on the cell boundary can
    // show one: where nothing solid lies just beyond them, behind the face.
    for (let e = 0; e < 4; e++) {
      const du = e === 0 ? -1 : e === 1 ? 1 : 0;
      const dv = e === 2 ? -1 : e === 3 ? 1 : 0;
      if (!(e === 0 ? u0 === 0 : e === 1 ? u1 === 1 : e === 2 ? v0 === 0 : v1 === 1)) continue;
      locate(fd, axis, plane, e === 0 ? u0 : e === 1 ? u1 : (u0 + u1) / 2,
        e === 2 ? v0 : e === 3 ? v1 : (v0 + v1) / 2);
      if (occAt(fine, wx + LOCAL[0] + (du * ux + dv * vx - nx) * PROBE,
        wy + LOCAL[1] + (du * uy + dv * vy - ny) * PROBE,
        wz + LOCAL[2] + (du * uz + dv * vz - nz) * PROBE)) continue;
      const [a, b] = FACE_EDGES[e];
      const A = CORNER_T[a], B = CORNER_T[b];
      const bit = A[0] === B[0] ? (A[0] < 0.5 ? 1 : 2) : (A[1] < 0.5 ? 4 : 8);
      edgeMask |= bit;
      if (exposed & BREAK_SIDES[f][e]) fracture |= bit;
    }
  }
  let creep = 0;
  if (spill) {
    // Its bits are in the space of the whole tile, whatever part this one shows.
    for (let c = 0; c < 4; c++) transformUv(CORNER_UV[c][0], 1 - CORNER_UV[c][1], transform, CORNER_T[c]);
    creep = tileSpillMask(spill.mask, CORNER_T);
  }
  const marks = solidBucket && !emissive ? edgeMask | (pitch << 4) : edgeMask;
  for (let c = 0; c < 4; c++) {
    bucket.layer.push(tile);
    bucket.aux.push(marks, glow, spill ? spill.layer : fracture, creep);
  }

  if (ao[0] + ao[2] > ao[1] + ao[3]) {
    bucket.index.push(base + 1, base + 2, base + 3, base + 1, base + 3, base);
  } else {
    bucket.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  bucket.verts += 4;
}

function buildMesh(b, material) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(b.pos.slice(), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(b.nrm.slice(), 3));
  g.setAttribute('color', new THREE.BufferAttribute(b.col.slice(), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(b.uv.slice(), 2));
  if (!b.atlasUv) {
    g.setAttribute('terrainLayer', new THREE.BufferAttribute(b.layer.slice(), 1));
    g.setAttribute('terrainAux', new THREE.BufferAttribute(b.aux.slice(), 4, true));
  }
  g.setIndex(new THREE.BufferAttribute(b.index.slice(), 1));
  g.computeBoundingSphere();   // meshes sit at origin using absolute world coords
  const mesh = new THREE.Mesh(g, material);
  mesh.matrixAutoUpdate = false;
  return mesh;
}
