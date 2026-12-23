// The drawn smooth ground (docs/smooth-ground.md): the collision surface of
// shared/world/ground-field.js as a mesh, vertex for vertex and with the same
// diagonal, plus the skirts that close it against voxel columns.
//
// The mesher (chunks.js) asks this module which columns of a rebuild are smooth,
// drops the voxel faces the surface covers and lets it emit the rest: one shared
// vertex per lattice corner (position, relief normal, one shade byte for contact
// occlusion and curvature) in its own bucket, and ordinary opaque quads for the
// skirts. Materials do not come from the vertices: one RGBA texel per column
// holds its tile, and the fragment shader warps that lookup with noise, so the
// borders between grass, dirt, sand, road and rock are ragged and soft instead
// of following the block grid. The same texel carries the corner height for the
// effects that drape themselves over the ground (scorch marks).

import * as THREE from '../vendor/three.module.js';
import {
  AIR, ASPHALT, FLUID_BLOCKS, GRASS, DIRT, STONE, SAND, BB_SAND, DUST_ROCK, DUST_SANDSTONE, MEADOW, DRY_GRASS, FIELD_WHEAT, MUD,
  SCORCHED_EARTH, GRAVEL, PINE_NEEDLES, MC_GRASS, MC_DIRT, MC_STONE, MC_SAND, MC_GRAVEL, MC_CLAY,
  BAILEY_TURF, BAILEY_STRAW, BAILEY_EARTH, BAILEY_GRAVEL, isSolidBlock,
} from '../../../shared/world/blocks.js';
import { GROUND_UNIT } from '../../../shared/world/ground-field.js';
import { VOXEL_LIGHT_PARS, VOXEL_LIGHT_MODULATE, voxelLightsFragmentBegin, bindForUpload, textureLive } from './voxel-light.js';

/** Column texel with no smooth ground. */
export const NO_GROUND = 255;
/**
 * Texel flags (green): crisp borders (paving, planks), the warm grass-top tint,
 * a tile without direction that may be turned (strata and joints may not), and
 * paved road surfaces (asphalt) whose outer shoulder softens into a gravel verge.
 */
const HARD = 1, WARM = 2, TURNABLE = 4, ROAD = 8;
const SOFT_IDS = new Set([
  GRASS, MEADOW, DRY_GRASS, FIELD_WHEAT, PINE_NEEDLES, DIRT, MUD, SCORCHED_EARTH, SAND, BB_SAND, GRAVEL, STONE, DUST_ROCK,
  DUST_SANDSTONE, MC_GRASS, MC_DIRT, MC_STONE, MC_SAND, MC_GRAVEL, MC_CLAY, BAILEY_TURF, BAILEY_STRAW, BAILEY_EARTH,
  BAILEY_GRAVEL,
]);
const WARM_IDS = new Set([GRASS, MC_GRASS]);
/** What shows under a turf block's rim on a wall beside it. */
const UNDER = new Map([
  [GRASS, DIRT], [MEADOW, DIRT], [DRY_GRASS, DIRT], [FIELD_WHEAT, DIRT], [PINE_NEEDLES, DIRT], [MC_GRASS, MC_DIRT],
  [BAILEY_TURF, BAILEY_EARTH], [BAILEY_STRAW, BAILEY_EARTH],
]);
export const underOf = (id) => UNDER.get(id) ?? id;

/** Vertex shade is stored as shade / SHADE_RANGE so the macro tone may exceed 1. */
const SHADE_RANGE = 1.25;
/** A surface edge this close (m) to the block top needs no skirt. */
const FLUSH = 1 / 128;
const STRIDE = 18, CRATER_STRIDE = 20, CORNERS = 17;

/** Deterministic [0, 1) hash for subtle organic crater-floor undulation. */
function craterHash(x, z) {
  let h = Math.imul(x, 374761393) ^ Math.imul(z, 668265263) ^ 0x517cc1b7;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
// Side faces 0 +X, 1 -X, 4 +Z, 5 -Z: neighbour column and the face's two corner
// columns, u = 0 first (chunks.js FACES order).
const SIDES = Object.freeze([
  Object.freeze({ f: 0, dx: 1, dz: 0, a: Object.freeze([1, 1]), b: Object.freeze([1, 0]) }),
  Object.freeze({ f: 1, dx: -1, dz: 0, a: Object.freeze([0, 0]), b: Object.freeze([0, 1]) }),
  Object.freeze({ f: 4, dx: 0, dz: 1, a: Object.freeze([0, 1]), b: Object.freeze([1, 1]) }),
  Object.freeze({ f: 5, dx: 0, dz: -1, a: Object.freeze([1, 0]), b: Object.freeze([0, 0]) }),
]);
const SIDE_OF_FACE = [SIDES[0], SIDES[1], null, null, SIDES[2], SIDES[3]];

function dummyColumns() {
  const texture = new THREE.DataTexture(new Uint8Array([NO_GROUND, 0, 0, 0]), 1, 1);
  texture.name = 'ground-columns-none';
  texture.needsUpdate = true;
  return texture;
}
const NO_COLUMNS = dummyColumns();
/**
 * The column texture of the loaded map, shared with effects that drape over the
 * ground (scorch-decals.js): one uniform object, a 1x1 "no ground" without one.
 */
export const GROUND_COLUMNS = { value: NO_COLUMNS };
/** Resolved GRAVEL tile layer of the loaded map for worn asphalt road shoulders. */
const GROUND_GRAVEL = { value: 0 };

/** GLSL: height of the surface at world (x, z) from the column texture; needs `uniform sampler2D groundColumns`. */
export const GROUND_HEIGHT_GLSL = /* glsl */ `
float groundCorner( ivec2 c ) {
  vec4 t = texelFetch( groundColumns, c, 0 );
  return ( floor( t.b * 255.0 + 0.5 ) * 256.0 + floor( t.a * 255.0 + 0.5 ) ) / ${GROUND_UNIT.toFixed(1)};
}
// Surface height at p, or "fallback" where the column carries no smooth ground.
float groundHeightAt( vec2 p, float fallback ) {
  ivec2 c = ivec2( floor( p ) );
  ivec2 size = textureSize( groundColumns, 0 );
  if ( c.x < 0 || c.y < 0 || c.x >= size.x - 1 || c.y >= size.y - 1 ) return fallback;
  if ( texelFetch( groundColumns, c, 0 ).r > 0.998 ) return fallback;
  vec2 f = p - vec2( c );
  if ( f.x + f.y <= 1.0 ) {
    float h = groundCorner( c );
    return h + ( groundCorner( c + ivec2( 1, 0 ) ) - h ) * f.x + ( groundCorner( c + ivec2( 0, 1 ) ) - h ) * f.y;
  }
  float h = groundCorner( c + ivec2( 1, 1 ) );
  return h + ( groundCorner( c + ivec2( 0, 1 ) ) - h ) * ( 1.0 - f.x ) + ( groundCorner( c + ivec2( 1, 0 ) ) - h ) * ( 1.0 - f.y );
}
`;

// ------------------------------------------------------------------- material

const VERTEX_PARS = /* glsl */ `
attribute vec4 groundShade;
varying vec4 vGroundShade;
varying vec3 vVoxelWorld;
varying vec3 vVoxelNormal;
#ifdef TERRAIN_DETAIL
varying vec3 vTerrainRest;
varying vec3 vTerrainFace;
#endif
`;

const FRAGMENT_PARS = /* glsl */ `
uniform highp sampler2DArray terrainMap;
#ifdef TERRAIN_NORMALS
uniform highp sampler2DArray terrainNormalMap;
#endif
#ifdef TERRAIN_DETAIL
uniform sampler2D terrainMacroMap;
varying vec3 vTerrainRest;
varying vec3 vTerrainFace;
#endif
uniform float terrainWet;
uniform highp sampler2D groundColumns;
uniform float groundDirtLayer;
uniform float groundGravelLayer;
varying vec4 vGroundShade;
varying vec3 vVoxelWorld;
varying vec3 vVoxelNormal;
${VOXEL_LIGHT_PARS}
float groundHash( vec2 p ) {
  vec3 q = fract( vec3( p.xyx ) * 0.1031 );
  q += dot( q, q.yzx + 33.33 );
  return fract( ( q.x + q.y ) * q.z );
}
float groundNoise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( groundHash( i ), groundHash( i + vec2( 1.0, 0.0 ) ), f.x ),
    mix( groundHash( i + vec2( 0.0, 1.0 ) ), groundHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
}
// Layer (r) and flags (g) of a column; "own" where it has no smooth ground.
vec2 groundTexel( ivec2 c, vec2 own ) {
  vec2 t = floor( texelFetch( groundColumns, max( c, ivec2( 0 ) ), 0 ).rg * 255.0 + 0.5 );
  return t.x > 254.5 ? own : t;
}
`;

const MAP_FRAGMENT = /* glsl */ `
vec2 groundP = vVoxelWorld.xz;
// One tile per metre, turned like an unrotated block top (u along +Z).
vec2 groundUv = vec2( groundP.y, - groundP.x );
vec2 groundDx = dFdx( groundUv ), groundDy = dFdy( groundUv );
float groundLayer = 0.0;
float groundLayer2 = 0.0;
float groundBlend = 0.0;
float groundTurn = 0.0;
vec2 groundTurnedUv = groundUv;
float groundVerge = 0.0;
float groundTorn = 0.0;
float groundWarm = 0.0;
{
  vec2 own = floor( texelFetch( groundColumns, ivec2( floor( groundP ) ), 0 ).rg * 255.0 + 0.5 );
  // A fragment on a column edge may round into the neighbour that has no ground.
  if ( own.x > 254.5 ) own = groundTexel( ivec2( floor( groundP - 0.03 ) ), own );
  if ( own.x > 254.5 ) own = groundTexel( ivec2( floor( groundP + 0.03 ) ), own );
  vec2 warp = vec2( groundNoise( groundP * 1.7 ), groundNoise( groundP * 1.7 + 41.3 ) ) - 0.5;
  #ifdef GROUND_BLEND
    float fine = groundNoise( groundP * 6.3 + 17.0 );
    float micro = groundNoise( groundP * 14.5 + 31.7 );
    warp += ( vec2( fine, groundNoise( groundP * 6.3 + 71.0 ) ) - 0.5 ) * 0.22;
    // Continuous hard/road presence from the unwarped 2x2 neighbourhood so warp
    // never jumps across an integer block line (eliminating jagged diagonal roads).
    vec2 base0 = floor( groundP - 0.5 );
    vec2 f0 = groundP - 0.5 - base0;
    ivec2 c0 = ivec2( base0 );
    vec2 u0 = groundTexel( c0, own ), u1 = groundTexel( c0 + ivec2( 1, 0 ), own );
    vec2 u2 = groundTexel( c0 + ivec2( 0, 1 ), own ), u3 = groundTexel( c0 + ivec2( 1, 1 ), own );
    vec4 w0 = vec4( ( 1.0 - f0.x ) * ( 1.0 - f0.y ), f0.x * ( 1.0 - f0.y ), ( 1.0 - f0.x ) * f0.y, f0.x * f0.y );
    vec4 hard4 = vec4( mod( u0.y, 2.0 ), mod( u1.y, 2.0 ), mod( u2.y, 2.0 ), mod( u3.y, 2.0 ) );
    vec4 road4 = vec4(
      mod( floor( u0.y * 0.125 ), 2.0 ), mod( floor( u1.y * 0.125 ), 2.0 ),
      mod( floor( u2.y * 0.125 ), 2.0 ), mod( floor( u3.y * 0.125 ), 2.0 )
    );
    float hardMask = dot( w0, hard4 );
    float roadMask = dot( w0, road4 );
    float nonRoadHard = max( hardMask - roadMask, 0.0 );
    float warpAmp = mix( 0.88, 0.36, clamp( roadMask * 1.4, 0.0, 1.0 ) );
    warpAmp = mix( warpAmp, 0.06, clamp( nonRoadHard * 1.6, 0.0, 1.0 ) );
    warp *= warpAmp;
  #else
    warp *= mod( own.y, 2.0 ) > 0.5 ? 0.08 : 0.9;
  #endif
  vec2 q = groundP + warp;
  #ifdef GROUND_BLEND
    vec2 base = floor( q - 0.5 );
    vec2 f = q - 0.5 - base;
    ivec2 c = ivec2( base );
    vec2 t0 = groundTexel( c, own ), t1 = groundTexel( c + ivec2( 1, 0 ), own );
    vec2 t2 = groundTexel( c + ivec2( 0, 1 ), own ), t3 = groundTexel( c + ivec2( 1, 1 ), own );
    vec4 w = vec4( ( 1.0 - f.x ) * ( 1.0 - f.y ), f.x * ( 1.0 - f.y ), ( 1.0 - f.x ) * f.y, f.x * f.y );
    vec2 first = t0;
    float top = w.x;
    if ( w.y > top ) { first = t1; top = w.y; }
    if ( w.z > top ) { first = t2; top = w.z; }
    if ( w.w > top ) { first = t3; }
    vec4 same = vec4( t0.x == first.x, t1.x == first.x, t2.x == first.x, t3.x == first.x );
    vec4 rest = w * ( 1.0 - same );
    vec2 second = first;
    float next = 0.0;
    if ( rest.x > next ) { second = t0; next = rest.x; }
    if ( rest.y > next ) { second = t1; next = rest.y; }
    if ( rest.z > next ) { second = t2; next = rest.z; }
    if ( rest.w > next ) { second = t3; next = rest.w; }
    float firstWeight = dot( w, same );
    float secondWeight = dot( w, vec4( t0.x == second.x, t1.x == second.x, t2.x == second.x, t3.x == second.x ) * ( 1.0 - same ) );
    float share = secondWeight / max( firstWeight + secondWeight, 1e-4 );
  #else
    vec2 first = groundTexel( ivec2( floor( q ) ), own ), second = first;
    float share = 0.0;
  #endif
  vec2 uvA = fract( groundUv );
  #ifndef GROUND_BLEND
    // The cheap tier turns each metre like a block top does.
    if ( mod( floor( first.y * 0.25 ), 2.0 ) > 0.5 ) {
      float turns = floor( groundHash( floor( groundP ) ) * 4.0 );
      if ( mod( turns, 2.0 ) > 0.5 ) uvA = vec2( 1.0 - uvA.y, uvA.x );
      if ( turns > 1.5 ) uvA = 1.0 - uvA;
    }
  #endif
  // Two paved materials (road paint, kerbs, planks, concrete slabs) meet on their
  // block joint; two road-asphalt variants (patches, dust, skids) blend softly.
  float road1 = mod( floor( first.y * 0.125 ), 2.0 );
  float road2 = mod( floor( second.y * 0.125 ), 2.0 );
  if ( share > 0.0 && mod( first.y, 2.0 ) * mod( second.y, 2.0 ) > 0.5 && road1 * road2 < 0.5 ) {
    share = 0.0;
    first = own;
    road1 = mod( floor( first.y * 0.125 ), 2.0 );
  }
  vec4 texel = textureGrad( terrainMap, vec3( uvA, first.x ), groundDx, groundDy );
  #ifdef GROUND_BLEND
    if ( mod( floor( first.y * 0.25 ), 2.0 ) > 0.5 && ( mod( first.y, 2.0 ) < 0.5 || road1 > 0.5 ) ) {
      // A quarter-turned, shifted copy in ragged patches hides the one metre repeat.
      float turn = smoothstep( 0.4, 0.6, groundNoise( groundP * 0.8 + 5.0 ) + ( fine - 0.5 ) * 0.25 );
      if ( turn > 0.0 ) {
        groundTurnedUv = vec2( - groundUv.y, groundUv.x ) + vec2( 0.4375, 0.1875 );
        texel = mix( texel, textureGrad( terrainMap, vec3( fract( groundTurnedUv ), first.x ),
          vec2( - groundDx.y, groundDx.x ), vec2( - groundDy.y, groundDy.x ) ), turn );
        groundTurn = turn;
      }
    }
  #endif
  groundLayer = first.x;
  groundLayer2 = second.x;
  float warm1 = mod( floor( first.y * 0.5 ), 2.0 );
  groundWarm = warm1;
  if ( share > 0.0 ) {
    float hard1 = mod( first.y, 2.0 );
    float hard2 = mod( second.y, 2.0 );
    float hard = max( hard1, hard2 );
    float roadEdge = max( road1 * ( 1.0 - hard2 ), road2 * ( 1.0 - hard1 ) );
    float roadPatch = road1 * road2;
    vec4 other = textureGrad( terrainMap, vec3( fract( groundUv ), second.x ), groundDx, groundDy );
    #ifdef GROUND_BLEND
      // Height/luminance-modulated splat mask, canonicalized by layer id so noise
      // perturbations stay C-infinity continuous where first and second swap at share=0.5.
      float l1 = dot( texel.rgb, vec3( 0.299, 0.587, 0.114 ) );
      float l2 = dot( other.rgb, vec3( 0.299, 0.587, 0.114 ) );
      float heightMod = clamp( ( l2 - l1 ) * 0.48, -0.18, 0.18 );
      float softBorder = max( 1.0 - hard, max( roadEdge * 0.85, roadPatch ) );
      float edge = mix( 0.055, 0.17, softBorder );
      float dir = first.x < second.x ? 1.0 : -1.0;
      float jitter = dir * ( ( fine - 0.5 ) * mix( 0.06, 0.28, softBorder )
        + ( micro - 0.5 ) * mix( 0.04, 0.14, softBorder ) )
        + heightMod * mix( 0.35, 1.0, softBorder );
      float blend = smoothstep( 0.5 - edge, 0.5 + edge, share + jitter );
    #else
      float edge = mix( 0.22, 0.06, hard );
      float blend = smoothstep( 0.5 - edge, 0.5 + edge, share );
    #endif
    if ( blend > 0.0 ) {
      float warm2 = mod( floor( second.y * 0.5 ), 2.0 );
      groundWarm = mix( warm1, warm2, blend );
      groundBlend = blend;
      // A thin contact shade along natural fronts gives the upper layer a subtle lip.
      texel.rgb = mix( texel.rgb, other.rgb, blend ) * ( 1.0 - 0.06 * blend * ( 1.0 - blend ) * 4.0 * ( 1.0 - hard ) );
    }
    #ifdef GROUND_BLEND
      // Worn gravel-verge shoulder along ASPHALT <-> natural ground borders:
      // driven by continuous rawRoadShare (0..1 across the 1 m border) so it never
      // flips at share=0.5 and frames diagonal roads with an organic gravel shoulder.
      if ( roadEdge > 0.5 && first.x != groundGravelLayer && second.x != groundGravelLayer ) {
        float rawRoadShare = road1 > 0.5 ? ( 1.0 - share ) : share;
        float rVerge = rawRoadShare + ( fine - 0.5 ) * 0.24 + ( micro - 0.5 ) * 0.12;
        float verge = smoothstep( 0.06, 0.32, rVerge ) * ( 1.0 - smoothstep( 0.48, 0.78, rVerge ) );
        verge *= 0.66 + 0.34 * groundNoise( groundP * 0.45 + 3.0 );
        if ( verge > 0.01 ) {
          vec3 gravelCol = textureGrad( terrainMap, vec3( fract( groundUv ), groundGravelLayer ), groundDx, groundDy ).rgb;
          float vergeMix = verge * 0.88;
          texel.rgb = mix( texel.rgb, gravelCol * 0.96, vergeMix );
          groundVerge = vergeMix;
        }
      }
    #endif
  }
  diffuseColor.rgb *= texel.rgb * mix( vec3( 1.0 ), vec3( 1.02, 1.0, 0.94 ), groundWarm );
}
#ifdef TERRAIN_DETAIL
{
  vec2 macroUv = vTerrainRest.xz;
  float broad = texture( terrainMacroMap, macroUv / 41.0 ).r - 0.5;
  float patchy = texture( terrainMacroMap, macroUv / 11.0 + 0.37 ).g - 0.5;
  diffuseColor.rgb *= 1.0 + broad * 0.24 + patchy * 0.12;
  diffuseColor.rgb *= vec3( 1.0 + broad * 0.06, 1.0, 1.0 - broad * 0.08 );
}
#endif
// Contact occlusion and curvature from the mesh; damage and shell craters turn the ground over.
diffuseColor.rgb *= vGroundShade.r * ${SHADE_RANGE.toFixed(2)};
if ( vGroundShade.g > 0.004 ) {
  float tornNoise = groundNoise( groundP * 3.1 + 9.0 ) * 0.72 + groundNoise( groundP * 8.7 + 23.0 ) * 0.28;
  float torn = smoothstep( 0.14, 0.48, vGroundShade.g * ( 0.46 + 1.15 * tornNoise ) );
  // Deepest near a crater lip (vGroundShade.g -> 1): charred earth + churned dirt.
  vec3 soil = textureGrad( terrainMap, vec3( fract( groundUv * 1.31 ), groundDirtLayer ), groundDx * 1.31, groundDy * 1.31 ).rgb;
  float charShade = mix( 0.66, 0.50, smoothstep( 0.50, 0.96, vGroundShade.g ) );
  diffuseColor.rgb = mix( diffuseColor.rgb, soil * charShade, torn );
  groundTorn = torn;
}
`;

const NORMAL_FRAGMENT = /* glsl */ `
float terrainGloss = 0.0;
#ifdef TERRAIN_NORMALS
{
  vec3 q0 = dFdx( - vViewPosition ), q1 = dFdy( - vViewPosition );
  vec2 st0 = groundDx, st1 = groundDy;
  vec3 q1perp = cross( q1, normal ), q0perp = cross( normal, q0 );
  vec3 T = q1perp * st0.x + q0perp * st1.x;
  vec3 B = q1perp * st0.y + q0perp * st1.y;
  float det = max( dot( T, T ), dot( B, B ) );
  float scale = det == 0.0 ? 0.0 : inversesqrt( det );
  vec2 baseUv = fract( groundUv );
  vec4 surfaceTexel;
  #ifdef GROUND_BLEND
    if ( groundBlend >= 0.999 ) {
      surfaceTexel = textureGrad( terrainNormalMap, vec3( baseUv, groundLayer2 ), st0, st1 );
    } else {
      surfaceTexel = textureGrad( terrainNormalMap, vec3( baseUv, groundLayer ), st0, st1 );
      if ( groundTurn > 0.001 ) {
        vec4 sTurn = textureGrad( terrainNormalMap, vec3( fract( groundTurnedUv ), groundLayer ),
          vec2( - st0.y, st0.x ), vec2( - st1.y, st1.x ) );
        vec2 nTurn = sTurn.xy * 2.0 - 1.0;
        sTurn.xy = vec2( nTurn.y, - nTurn.x ) * 0.5 + 0.5;
        surfaceTexel = mix( surfaceTexel, sTurn, groundTurn );
      }
      if ( groundBlend > 0.001 ) {
        vec4 s2 = textureGrad( terrainNormalMap, vec3( baseUv, groundLayer2 ), st0, st1 );
        surfaceTexel = mix( surfaceTexel, s2, groundBlend );
      }
    }
    if ( groundVerge > 0.01 ) {
      vec4 sVerge = textureGrad( terrainNormalMap, vec3( baseUv, groundGravelLayer ), st0, st1 );
      surfaceTexel = mix( surfaceTexel, sVerge, groundVerge );
    }
    if ( groundTorn > 0.01 ) {
      vec4 sTorn = textureGrad( terrainNormalMap, vec3( fract( groundUv * 1.31 ), groundDirtLayer ), st0 * 1.31, st1 * 1.31 );
      surfaceTexel = mix( surfaceTexel, sTorn, groundTorn );
    }
  #else
    surfaceTexel = textureGrad( terrainNormalMap, vec3( baseUv, groundLayer ), st0, st1 );
  #endif
  vec3 mapN = surfaceTexel.xyz * 2.0 - 1.0;
  #ifdef TERRAIN_DETAIL
    terrainGloss = surfaceTexel.a;
    mapN.z = sqrt( max( 1.0 - dot( mapN.xy, mapN.xy ), 0.0 ) );
  #else
    mapN = normalize( mapN );
  #endif
  normal = normalize( mat3( T * scale, B * scale, normal ) * mapN );
}
#endif
`;

// The baked light volume is read a little above the surface: its cells are
// blocks, and the terraces under a slope must not draw their steps into it.
const LIGHT_SAMPLE = /* glsl */ `
VoxelLight voxelLight = voxelLightAt( vVoxelWorld + vec3( 0.0, 0.4, 0.0 ), normalize( vVoxelNormal ) );
`;

/**
 * The surface material: the terrain's own lighting (voxel light volume, wet
 * ground, glint) over a per-pixel material lookup. One program per map and tier.
 * `ending` is the terrain's opaque_fragment replacement (chunks.js).
 */
export function createGroundMaterial({
  map = null, normalMap = null, macroMap = null, lightUniforms, columns = GROUND_COLUMNS, wet = { value: 0 },
  dirtLayer = 0, blend = true, ending = '#include <opaque_fragment>',
} = {}) {
  const material = new THREE.MeshLambertMaterial();
  material.name = 'terrain-ground';
  const uniforms = {
    terrainMap: { value: map },
    terrainNormalMap: { value: normalMap },
    terrainMacroMap: { value: macroMap },
    terrainWet: wet,
    groundColumns: columns,
    groundDirtLayer: { value: dirtLayer },
    groundGravelLayer: GROUND_GRAVEL,
    voxelLightMap: lightUniforms.voxelLightMap,
    voxelLightSize: lightUniforms.voxelLightSize,
    voxelLightParams: lightUniforms.voxelLightParams,
    voxelLightView: lightUniforms.voxelLightView,
    voxelSunMap: lightUniforms.voxelSunMap,
  };
  material.userData.groundUniforms = uniforms;
  const defines = [
    blend ? '#define GROUND_BLEND' : '',
    normalMap ? '#define TERRAIN_NORMALS' : '',
    macroMap ? '#define TERRAIN_DETAIL' : '',
  ].filter(Boolean).join('\n');
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `${defines}\n#include <common>\n${VERTEX_PARS}`)
      .replace('#include <uv_vertex>', `#include <uv_vertex>
  vGroundShade = groundShade;
  vVoxelWorld = ( modelMatrix * vec4( position, 1.0 ) ).xyz;
  vVoxelNormal = mat3( modelMatrix ) * normal;
  #ifdef TERRAIN_DETAIL
    vTerrainRest = position;
    vTerrainFace = normal;
  #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `${defines}\n#include <common>\n${FRAGMENT_PARS}`)
      .replace('#include <map_fragment>', MAP_FRAGMENT)
      .replace('#include <normal_fragment_maps>', NORMAL_FRAGMENT)
      .replace('#include <lights_fragment_begin>', `${LIGHT_SAMPLE}\n${voxelLightsFragmentBegin()}`)
      .replace('#include <aomap_fragment>', VOXEL_LIGHT_MODULATE)
      .replace('#include <opaque_fragment>', ending);
  };
  material.customProgramCacheKey = () => `terrain|ground|${defines}`;
  return material;
}

// -------------------------------------------------------------------- surface

const newBucket = () => ({ pos: [], nrm: [], shade: [], index: [], verts: 0 });

/**
 * Chunks per side of one merged surface draw. The mesher still builds and keeps
 * one surface mesh per chunk (its record, tests and fingerprints read it), but
 * that mesh is not drawn: the surfaces of a GROUND_REGION x GROUND_REGION block
 * of chunks are drawn as one mesh (GroundRegions). Per-chunk surface draws were
 * about a third of all terrain draw calls on Frontier and Redrock, and in a live
 * match each one costs CPU time in culling, the shadow pass and submission.
 */
export const GROUND_REGION = 4;

function groundGeometry(bucket) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(bucket.pos, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(bucket.nrm), 4, true));
  geometry.setAttribute('groundShade', new THREE.BufferAttribute(new Uint8Array(bucket.shade), 4, true));
  geometry.setIndex(new THREE.BufferAttribute(new Uint16Array(bucket.index), 1));
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * Geometry of one chunk's surface bucket: 20 bytes a vertex, 16 bit indices.
 * A bucket from GroundSurface.emit joins its store's merged region draw: the
 * mesh returned is then the chunk's record of its surface (same geometry, never
 * drawn itself); disposing its geometry takes it out of the region again.
 */
export function buildGroundMesh(bucket, material) {
  const mesh = new THREE.Mesh(groundGeometry(bucket), material);
  mesh.matrixAutoUpdate = false;
  bucket.regions?.join(mesh, bucket.x0, bucket.z0);
  return mesh;
}

/**
 * The merged surface draws of one chunk store. Chunk surface meshes join by
 * their chunk origin; a changed region is rebuilt once, right before the next
 * render traverses the scene (the group's updateMatrixWorld, which
 * WebGLRenderer.render runs ahead of culling and the shadow pass). The group
 * hangs beside the store's chunk group in the same scene.
 */
export class GroundRegions {
  constructor() {
    this.regions = new Map();     // region key -> { members: Map<chunk key, mesh>, mesh }
    this.dirty = new Set();
    this.group = new THREE.Group();
    this.group.name = 'ground-regions';
    this.group.matrixAutoUpdate = false;
    const update = this.group.updateMatrixWorld;
    this.group.updateMatrixWorld = (force) => {
      if (this.dirty.size) this.flush();
      update.call(this.group, force);
    };
    this.rebuilds = 0;
  }

  /** Take chunk (x0, z0)'s surface mesh into its region; it stops being drawn on its own. */
  join(mesh, x0, z0) {
    const size = GROUND_REGION * 16;
    const rx = Math.floor(x0 / size), rz = Math.floor(z0 / size);
    const key = rx + ',' + rz, member = x0 + ',' + z0;
    let region = this.regions.get(key);
    if (!region) this.regions.set(key, region = { members: new Map(), mesh: null });
    region.members.set(member, mesh);
    // Not drawn, and never moved: culling and the per-frame matrix pass skip it.
    mesh.visible = false;
    mesh.matrixWorldAutoUpdate = false;
    this.dirty.add(key);
    const leave = () => {
      mesh.geometry.removeEventListener('dispose', leave);
      if (region.members.get(member) !== mesh) return;
      region.members.delete(member);
      this.dirty.add(key);
    };
    mesh.geometry.addEventListener('dispose', leave);
    // The chunk group's scene carries the merged draws.
    const attach = () => {
      mesh.removeEventListener('added', attach);
      const scene = mesh.parent?.parent;
      if (scene && this.group.parent !== scene) scene.add(this.group);
    };
    if (!this.group.parent) mesh.addEventListener('added', attach);
  }

  /** Rebuild every changed region from its members' geometry. */
  flush() {
    for (const key of this.dirty) this.rebuild(key);
    this.dirty.clear();
  }

  rebuild(key) {
    const region = this.regions.get(key);
    if (!region) return;
    let verts = 0, indices = 0, cast = false, material = null;
    for (const mesh of region.members.values()) {
      verts += mesh.geometry.attributes.position.count;
      indices += mesh.geometry.index.count;
      cast ||= mesh.castShadow;
      material = mesh.material;
    }
    if (!indices) {
      if (region.mesh) {
        this.group.remove(region.mesh);
        region.mesh.geometry.dispose();
      }
      if (!region.members.size) this.regions.delete(key);
      else region.mesh = null;
      return;
    }
    const pos = new Float32Array(verts * 3), nrm = new Int8Array(verts * 4), shade = new Uint8Array(verts * 4);
    const index = verts > 65535 ? new Uint32Array(indices) : new Uint16Array(indices);
    let v = 0, i = 0;
    for (const mesh of region.members.values()) {
      const { attributes, index: own } = mesh.geometry;
      pos.set(attributes.position.array, v * 3);
      nrm.set(attributes.normal.array, v * 4);
      shade.set(attributes.groundShade.array, v * 4);
      const src = own.array;
      for (let k = 0; k < src.length; k++) index[i + k] = src[k] + v;
      v += attributes.position.count;
      i += src.length;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(nrm, 4, true));
    geometry.setAttribute('groundShade', new THREE.BufferAttribute(shade, 4, true));
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    geometry.computeBoundingSphere();
    if (!region.mesh) {
      region.mesh = new THREE.Mesh(geometry, material);
      region.mesh.name = 'ground';
      region.mesh.matrixAutoUpdate = false;
      region.mesh.receiveShadow = true;
      this.group.add(region.mesh);
    } else {
      region.mesh.geometry.dispose();
      region.mesh.geometry = geometry;
      region.mesh.material = material;
    }
    // A region casts where any of its chunks would have: flat ground has no
    // back face towards the sun, so the flat ones it adds draw no shadow.
    region.mesh.castShadow = cast;
    this.rebuilds++;
  }

  get stats() {
    let draws = 0, members = 0;
    for (const region of this.regions.values()) {
      if (region.mesh) draws++;
      members += region.members.size;
    }
    return { regions: this.regions.size, draws, members, rebuilds: this.rebuilds, dirty: this.dirty.size };
  }

  dispose() {
    for (const region of this.regions.values()) region.mesh?.geometry.dispose();
    this.regions.clear();
    this.dirty.clear();
    this.group.clear();
    this.group.removeFromParent();
  }
}

export class GroundSurface {
  /**
   * @param {object} template ground-field.js template (H corner lattice, top, smooth)
   * @param {{drawnBlock:Function, getBlockDamage:Function, shapeAt:Function|null, resolveTile:Function,
   *   turnable?:Function}} view the mesher's own voxel view and tile lookup; turnable(tile) as its block tops
   */
  constructor(template, { drawnBlock, getBlockDamage, shapeAt = null, resolveTile, turnable = () => false }) {
    this.turnable = turnable;
    this.template = template;
    this.H = template.H;
    this.width = template.width;
    this.sx = template.sx;
    this.sz = template.sz;
    this.drawnBlock = drawnBlock;
    this.getBlockDamage = getBlockDamage;
    this.shapeAt = shapeAt;
    this.resolveTile = resolveTile;
    // Live tops of the 18 x 18 columns around the chunk being built, and live
    // floor heights of any blasted smooth-ground craters in a 20 x 20 halo.
    this.halo = new Int16Array(STRIDE * STRIDE);
    this.craterHalo = new Int16Array(CRATER_STRIDE * CRATER_STRIDE);
    this.hasCrater = false;
    this.x0 = 0;
    this.z0 = 0;
    this.vertex = new Int32Array(CORNERS * CORNERS);
    this.changed = [];           // texel boxes the GPU has not seen: [x0, x1, z0, z1]
    this.texture = this.createTexture();
    GROUND_COLUMNS.value = this.texture;
    GROUND_GRAVEL.value = this.resolveTile(GRAVEL, 2, 0, 0, 0);
    // The surfaces this store meshes are drawn merged (buildGroundMesh).
    this.regions = new GroundRegions();
  }

  /** Top voxel y of a smooth column in `getBlock`'s view, or -1 (GroundField.topY's rule). */
  liveTop(getBlock, shapeAt, x, z) {
    if (x < 0 || z < 0 || x >= this.sx || z >= this.sz) return -1;
    const i = z * this.sx + x;
    if (!this.template.smooth[i]) return -1;
    const h = this.template.top[i];
    return isSolidBlock(getBlock(x, h, z)) && !shapeAt?.(x, h, z) ? h : -1;
  }

  createTexture() {
    const W = this.width, D = this.sz + 1, data = new Uint8Array(W * D * 4);
    for (let z = 0; z < D; z++) {
      for (let x = 0; x < W; x++) {
        const k = z * W + x, o = k * 4;
        data[o] = NO_GROUND;
        data[o + 2] = this.H[k] >> 8;
        data[o + 3] = this.H[k] & 255;
      }
    }
    for (let z = 0; z < this.sz; z++) for (let x = 0; x < this.sx; x++) this.writeTexel(data, x, z);
    const texture = new THREE.DataTexture(data, W, D, THREE.RGBAFormat, THREE.UnsignedByteType);
    texture.name = 'ground-columns';
    texture.magFilter = texture.minFilter = THREE.NearestFilter;
    texture.needsUpdate = true;
    return texture;
  }

  /** Write column (x, z)'s tile and flags; returns whether they changed. */
  writeTexel(data, x, z) {
    const o = (z * this.width + x) * 4;
    const h = this.liveTop(this.drawnBlock, this.shapeAt, x, z);
    let layer = NO_GROUND, flags = 0;
    if (h >= 0) {
      const id = this.drawnBlock(x, h, z);
      layer = this.resolveTile(id, 2, x, h, z);
      flags = (SOFT_IDS.has(id) ? 0 : HARD) | (WARM_IDS.has(id) ? WARM : 0) | (this.turnable(layer) ? TURNABLE : 0)
        | (id === ASPHALT ? ROAD : 0);
    }
    if (data[o] === layer && data[o + 1] === flags) return false;
    data[o] = layer;
    data[o + 1] = flags;
    return true;
  }

  /** Bring the column texels of the chunk at (x0, z0) up to the drawn voxels. */
  refresh(x0, z0) {
    const data = this.texture.image.data;
    let left = Infinity, right = -1, near = Infinity, far = -1;
    for (let z = z0; z < Math.min(this.sz, z0 + 16); z++) {
      for (let x = x0; x < Math.min(this.sx, x0 + 16); x++) {
        if (!this.writeTexel(data, x, z)) continue;
        if (x < left) left = x;
        if (x > right) right = x;
        if (z < near) near = z;
        far = z;
      }
    }
    if (far >= 0) this.changed.push([left, right, near, far]);
  }

  /** Send the changed texels to the GPU, before the frame that draws the new surfaces. */
  upload(renderer) {
    const { changed, texture, width } = this, { data } = texture.image;
    if (!changed.length) return;
    if (!textureLive(renderer, texture)) texture.needsUpdate = true;   // the whole image is still to come
    else {
      const gl = bindForUpload(renderer, texture, 'TEXTURE_2D');
      for (const [x0, x1, z0, z1] of changed) {
        const row = (x1 - x0 + 1) * 4, bytes = new Uint8Array(row * (z1 - z0 + 1));
        for (let z = z0; z <= z1; z++) bytes.set(data.subarray((z * width + x0) * 4, (z * width + x0) * 4 + row), (z - z0) * row);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, z0, x1 - x0 + 1, z1 - z0 + 1, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
      }
    }
    changed.length = 0;
  }

  /**
   * Live crater floor top Y (integer metres) of a blasted smooth-ground column,
   * or -1 when the column is intact, never smooth, flooded, or a deep shaft (> 4 m).
   */
  craterFloor(getBlock, shapeAt, x, z) {
    if (x < 0 || z < 0 || x >= this.sx || z >= this.sz) return -1;
    const i = z * this.sx + x;
    if (!this.template.smooth[i]) return -1;
    const h0 = this.template.top[i];
    if (getBlock(x, h0, z) !== AIR || shapeAt?.(x, h0, z)) return -1;
    if (isSolidBlock(getBlock(x, h0 + 1, z))) return -1;
    const minY = Math.max(0, h0 - 4);
    for (let y = h0 - 1; y >= minY; y--) {
      const id = getBlock(x, y, z);
      if (id === AIR) continue;
      if (FLUID_BLOCKS.has(id)) return -1;
      if (isSolidBlock(id)) return y + 1;
    }
    return -1;
  }

  /** Read the smooth columns of the chunk at (x0, z0) and one around it (plus any blasted craters). */
  beginChunk(x0, z0, getBlock, shapeAt) {
    this.x0 = x0;
    this.z0 = z0;
    this.hasCrater = false;
    let any = false;
    for (let hz = 0; hz < STRIDE; hz++) {
      const wz = z0 + hz - 1;
      for (let hx = 0; hx < STRIDE; hx++) {
        const h = this.liveTop(getBlock, shapeAt, x0 + hx - 1, wz);
        this.halo[hz * STRIDE + hx] = h;
        if (h >= 0) any = true;
      }
    }
    const smooth = this.template.smooth;
    for (let cz = 0; cz < CRATER_STRIDE; cz++) {
      const wz = z0 + cz - 2;
      const inZ = wz >= 0 && wz < this.sz;
      for (let cx = 0; cx < CRATER_STRIDE; cx++) {
        const wx = x0 + cx - 2;
        let floor = -1;
        if (inZ && wx >= 0 && wx < this.sx && smooth[wz * this.sx + wx]) {
          const inHalo = cx >= 1 && cx <= STRIDE && cz >= 1 && cz <= STRIDE;
          const live = inHalo ? this.halo[(cz - 1) * STRIDE + (cx - 1)] : this.liveTop(getBlock, shapeAt, wx, wz);
          if (live < 0) {
            floor = this.craterFloor(getBlock, shapeAt, wx, wz);
            if (floor >= 0) { this.hasCrater = true; any = true; }
          }
        }
        this.craterHalo[cz * CRATER_STRIDE + cx] = floor;
      }
    }
    return any;
  }

  /** Live top of a column within the chunk being built or beside it, -1 when voxel. */
  top(x, z) {
    const hx = x - this.x0 + 1, hz = z - this.z0 + 1;
    if (hx < 0 || hz < 0 || hx >= STRIDE || hz >= STRIDE) return -1;
    return this.halo[hz * STRIDE + hx];
  }

  /** Live floor top Y of a blasted smooth-ground crater column in the 20 x 20 halo, or -1. */
  craterAt(x, z) {
    const hx = x - this.x0 + 2, hz = z - this.z0 + 2;
    if (hx < 0 || hz < 0 || hx >= CRATER_STRIDE || hz >= CRATER_STRIDE) return -1;
    return this.craterHalo[hz * CRATER_STRIDE + hx];
  }

  cornerY(cx, cz) { return this.H[cz * this.width + cx] / GROUND_UNIT; }

  /** True when the surface edge on side face `f` of smooth column (x, z) stands above the block top. */
  raised(x, z, h, f) {
    const side = SIDE_OF_FACE[f];
    return this.cornerY(x + side.a[0], z + side.a[1]) > h + 1 + FLUSH || this.cornerY(x + side.b[0], z + side.b[1]) > h + 1 + FLUSH;
  }

  /**
   * Shape pins for the organic rounding. In a smooth column only the top voxel
   * keeps its exact faces (the surface ends on them); whatever stands on it is
   * rounded as before, the surface running on underneath. In a voxel column a
   * cell is pinned where a smooth neighbour's surface climbs into it. Bank and
   * step walls stay rounded. `getBlock` is the view meshed.
   */
  pins(getBlock, shapeAt) {
    const { smooth, top } = this.template, { sx, sz } = this;
    return (x, y, z) => {
      const own = this.liveTop(getBlock, shapeAt, x, z);
      if (own >= 0) return y === own;
      for (let cz = z - 1; cz <= z + 1; cz++) {
        for (let cx = x - 1; cx <= x + 1; cx++) {
          if (cx < 0 || cz < 0 || cx >= sx || cz >= sz) continue;
          // The template first: most cells are nowhere near a surface.
          const i = cz * sx + cx, h = top[i];
          if (!smooth[i] || y !== h + 1 || !this.climbs(cx, cz, x, z, h)) continue;
          if (this.liveTop(getBlock, shapeAt, cx, cz) >= 0) return true;
        }
      }
      return false;
    };
  }

  /** The surface of column (cx, cz) rises above its block top on an edge or corner shared with cell (x, z). */
  climbs(cx, cz, x, z, h) {
    for (let kz = Math.max(cz, z); kz <= Math.min(cz, z) + 1; kz++) {
      for (let kx = Math.max(cx, x); kx <= Math.min(cx, x) + 1; kx++) {
        if (this.cornerY(kx, kz) > h + 1 + FLUSH) return true;
      }
    }
    return false;
  }

  /** Drawn height at (x, z), on the plane of its own column when that is smooth, else of column (cx, cz). */
  heightAt(x, z, cx, cz) {
    let ix = Math.floor(x), iz = Math.floor(z);
    if (this.top(ix, iz) < 0) { ix = cx; iz = cz; }
    const fx = Math.min(1, Math.max(0, x - ix)), fz = Math.min(1, Math.max(0, z - iz));
    const b = this.cornerY(ix + 1, iz), c = this.cornerY(ix, iz + 1);
    if (fx + fz <= 1) {
      const a = this.cornerY(ix, iz);
      return a + (b - a) * fx + (c - a) * fz;
    }
    const d = this.cornerY(ix + 1, iz + 1);
    return d + (c - d) * (1 - fx) + (b - d) * (1 - fz);
  }

  /** Relief normal and shade of a lattice corner, appended to the bucket. */
  corner(bucket, cx, cz, covered, macroTone) {
    const slot = (cz - this.z0) * CORNERS + (cx - this.x0);
    let index = this.vertex[slot];
    if (index >= 0) return index;
    index = this.vertex[slot] = bucket.verts++;
    const H = this.H, W = this.width, k = cz * W + cx, h = H[k];
    // A zero height marks a corner no smooth column ever uses.
    const l = cx > 0 ? H[k - 1] : 0, r = cx < this.sx ? H[k + 1] : 0;
    const u = cz > 0 ? H[k - W] : 0, d = cz < this.sz ? H[k + W] : 0;
    const gx = ((r || h) - (l || h)) / GROUND_UNIT / (l && r ? 2 : 1);
    const gz = ((d || h) - (u || h)) / GROUND_UNIT / (u && d ? 2 : 1);
    const length = Math.hypot(gx, 1, gz);
    const y = h / GROUND_UNIT;
    bucket.pos.push(cx, y, cz);
    bucket.nrm.push(Math.round(-gx / length * 127), Math.round(127 / length), Math.round(-gz / length * 127), 0);
    // Solid cells standing over the surface around this corner shade it.
    const above = Math.floor(y + 0.01);
    let walls = 0;
    for (let z = cz - 1; z <= cz; z++) for (let x = cx - 1; x <= cx; x++) if (covered(x, above, z)) walls++;
    // Hollows sit a little darker than ridges.
    const bend = ((l || h) + (r || h) + (u || h) + (d || h) - 4 * h) / (4 * GROUND_UNIT);
    let shade = [1, 0.84, 0.68, 0.55][Math.min(3, walls)]
      * (1 - Math.max(-0.05, Math.min(0.1, bend * 0.7))) * (1 + macroTone(cx, y, cz) * 0.06);
    let damage = 0;
    for (let z = cz - 1; z <= cz; z++) {
      for (let x = cx - 1; x <= cx; x++) {
        const top = this.liveTop(this.drawnBlock, this.shapeAt, x, z);
        if (top >= 0) damage = Math.max(damage, this.getBlockDamage(x, top, z) || 0);
      }
    }
    if (this.hasCrater) {
      let rimHits = 0;
      for (let z = cz - 1; z <= cz; z++) {
        for (let x = cx - 1; x <= cx; x++) if (this.craterAt(x, z) >= 0) rimHits++;
      }
      if (rimHits > 0) {
        // Surviving crater lip turns to dark churned earth so it meets the sloped crater bank seamlessly.
        damage = Math.max(damage, 0.98);
        shade *= rimHits >= 2 ? 0.84 : 0.91;
      } else {
        let minDist = Infinity;
        for (let z = cz - 2; z <= cz + 1; z++) {
          for (let x = cx - 2; x <= cx + 1; x++) {
            if (this.craterAt(x, z) < 0) continue;
            const dist = Math.hypot(x + 0.5 - cx, z + 0.5 - cz);
            if (dist < minDist) minDist = dist;
          }
        }
        if (minDist < 2.15) damage = Math.max(damage, Math.max(0, 1 - (minDist - 0.7) / 1.45) * 0.66);
      }
    }
    bucket.shade.push(Math.min(255, Math.round(shade / SHADE_RANGE * 255)), Math.min(255, Math.round(damage * 255)), 0, 255);
    return index;
  }

  /**
   * Emit the surface of the chunk begun last, and its skirts into `walls` (an
   * ordinary opaque terrain bucket). `covered(x, y, z)` is true for a whole
   * opaque cell. `tools`: { macroTone, faceShade, faceUv(x, y, z, f, tile, u, t, out) }.
   * Returns the surface bucket, or null when no column of the chunk is smooth.
   */
  emit(walls, covered, { macroTone, faceShade, faceUv }) {
    const bucket = newBucket();
    this.vertex.fill(-1);
    const uv = [0, 0];
    const { x0, z0 } = this;
    for (let z = z0; z < Math.min(this.sz, z0 + 16); z++) {
      for (let x = x0; x < Math.min(this.sx, x0 + 16); x++) {
        const h = this.top(x, z);
        if (h < 0) continue;
        const base = (h + 1) * GROUND_UNIT;
        const k = z * this.width + x, W = this.width;
        const flat = this.H[k] === base && this.H[k + 1] === base && this.H[k + W] === base && this.H[k + W + 1] === base;
        // Flat under a whole block: nothing of it can show.
        if (!(flat && covered(x, h + 1, z))) {
          const a = this.corner(bucket, x, z, covered, macroTone), b = this.corner(bucket, x + 1, z, covered, macroTone);
          const c = this.corner(bucket, x, z + 1, covered, macroTone), d = this.corner(bucket, x + 1, z + 1, covered, macroTone);
          // The collision triangles: split along fx + fz = 1.
          bucket.index.push(a, c, b, b, c, d);
        }
        for (const side of SIDES) {
          const nx = x + side.dx, nz = z + side.dz;
          if (this.top(nx, nz) >= 0 || covered(nx, h + 1, nz)) continue;
          // Blasted smooth-ground crater neighbours close this rim edge with a sloped bowl collar.
          if (this.hasCrater && this.craterAt(nx, nz) >= 0) continue;
          const ax = x + side.a[0], az = z + side.a[1], bx = x + side.b[0], bz = z + side.b[1];
          const ya = this.cornerY(ax, az), yb = this.cornerY(bx, bz);
          if (ya <= h + 1 + FLUSH && yb <= h + 1 + FLUSH) continue;
          this.skirt(walls, x, h, z, side.f, ax, az, ya, bx, bz, yb, macroTone, faceShade, faceUv, uv);
        }
      }
    }
    if (this.hasCrater) {
      for (let z = z0; z < Math.min(this.sz, z0 + 16); z++) {
        for (let x = x0; x < Math.min(this.sx, x0 + 16); x++) {
          const floorY = this.craterAt(x, z);
          if (floorY >= 0) this.emitCraterCell(walls, x, z, floorY, covered, macroTone, faceShade, faceUv, uv);
        }
      }
    }
    if (!bucket.index.length) return null;
    bucket.regions = this.regions;
    bucket.x0 = x0;
    bucket.z0 = z0;
    return bucket;
  }

  /** The side of the wedge over one edge: the turf rim of the column's own side tile. */
  skirt(walls, x, h, z, f, ax, az, ya, bx, bz, yb, macroTone, faceShade, faceUv, uv) {
    const id = this.drawnBlock(x, h, z);
    const tile = this.resolveTile(id, f, x, h, z);
    const nx = f === 0 ? 1 : f === 1 ? -1 : 0, nz = f === 4 ? 1 : f === 5 ? -1 : 0;
    const floor = h + 1;
    const first = walls.verts;
    const push = (px, py, pz, u, t, tone) => {
      walls.pos.push(px, py, pz);
      walls.nrm.push(nx, 0, nz);
      const k = faceShade[f] * tone * (1 + macroTone(px, py, pz) * 0.06);
      walls.col.push(k, k, k);
      faceUv(x, h, z, f, tile, u, t, uv);
      walls.uv.push(uv[0], uv[1]);
      walls.layer.push(tile);
      walls.aux.push(0, 0, 0, 0);
    };
    push(ax, floor, az, 0, Math.min(1, ya - floor), 0.92);
    push(bx, floor, bz, 1, Math.min(1, yb - floor), 0.92);
    push(bx, yb, bz, 1, 0, 1);
    push(ax, ya, az, 0, 0, 1);
    walls.index.push(first, first + 1, first + 2, first, first + 2, first + 3);
    walls.verts += 4;
  }

  /** Live top of any world column, reading the 18 x 18 chunk halo first when in range. */
  topAny(cx, cz) {
    const hx = cx - this.x0 + 1, hz = cz - this.z0 + 1;
    if (hx >= 0 && hz >= 0 && hx < STRIDE && hz < STRIDE) return this.halo[hz * STRIDE + hx];
    return this.liveTop(this.drawnBlock, this.shapeAt, cx, cz);
  }

  /**
   * Corner height of a blasted smooth-ground crater lattice vertex (kx, kz):
   * - If any adjacent column is an intact drawn smooth column, matches its exact
   *   lattice height so the crater rim closes watertight against the smooth ground.
   * - Otherwise sits just above the highest adjacent blasted crater floor (bridging
   *   multi-depth steps smoothly while staying flush at masonry/building bases).
   */
  craterCorner(kx, kz, covered) {
    if (kx < 0 || kz < 0 || kx > this.sx || kz > this.sz) return { y: null, rim: false };
    const W = this.width;
    for (let cz = kz - 1; cz <= kz; cz++) {
      for (let cx = kx - 1; cx <= kx; cx++) {
        const th = this.topAny(cx, cz);
        if (th < 0) continue;
        const base = (th + 1) * GROUND_UNIT, k = cz * W + cx;
        const flat = this.H[k] === base && this.H[k + 1] === base && this.H[k + W] === base && this.H[k + W + 1] === base;
        if (!(flat && covered(cx, th + 1, cz))) return { y: this.cornerY(kx, kz), rim: true };
      }
    }
    let maxFloor = -1, minFloor = 999, count = 0;
    for (let cz = kz - 1; cz <= kz; cz++) {
      for (let cx = kx - 1; cx <= kx; cx++) {
        const f = this.craterAt(cx, cz);
        if (f < 0) continue;
        if (f > maxFloor) maxFloor = f;
        if (f < minFloor) minFloor = f;
        count++;
      }
    }
    if (!count) return { y: null, rim: false };
    const bump = count === 4 && maxFloor === minFloor ? 0.025 + 0.055 * craterHash(kx, kz) : 0.02;
    return { y: maxFloor + bump, rim: false };
  }

  /** Smooth cross-cell normal at crater lattice corner (kx, kz), matching across chunk seams. */
  craterNormal(kx, kz, h, covered, out) {
    const l = this.craterCorner(kx - 1, kz, covered).y;
    const r = this.craterCorner(kx + 1, kz, covered).y;
    const u = this.craterCorner(kx, kz - 1, covered).y;
    const d = this.craterCorner(kx, kz + 1, covered).y;
    const gx = ((r ?? h) - (l ?? h)) / (l !== null && r !== null ? 2 : 1);
    const gz = ((d ?? h) - (u ?? h)) / (u !== null && d !== null ? 2 : 1);
    const len = Math.hypot(gx, 1, gz) || 1;
    out[0] = -gx / len; out[1] = 1 / len; out[2] = -gz / len;
    return out;
  }

  /**
   * Organic sloped bowl/collar for one blasted smooth-ground column (x, z),
   * emitted into the chunk's opaque bucket (zero extra draw calls).
   */
  emitCraterCell(walls, x, z, floorY, covered, macroTone, faceShade, faceUv, uv) {
    const c00 = this.craterCorner(x, z, covered);
    const c10 = this.craterCorner(x + 1, z, covered);
    const c01 = this.craterCorner(x, z + 1, covered);
    const c11 = this.craterCorner(x + 1, z + 1, covered);
    const rimCount = (c00.rim ? 1 : 0) + (c10.rim ? 1 : 0) + (c01.rim ? 1 : 0) + (c11.rim ? 1 : 0);
    const avg = (c00.y + c10.y + c01.y + c11.y) * 0.25;
    const maxC = Math.max(c00.y, c10.y, c01.y, c11.y);
    const baseFloor = floorY + 0.02;
    let midY;
    if (rimCount === 4) midY = floorY + 0.045;
    else if (rimCount === 3) midY = baseFloor + (avg - baseFloor) * 0.34;
    else if (rimCount > 0) midY = baseFloor + (avg - baseFloor) * 0.60;
    else if (maxC > floorY + 0.45) midY = baseFloor + (avg - baseFloor) * 0.38;
    else midY = floorY + 0.02 + 0.04 * craterHash(x * 3 + 7, z * 5 + 13);
    if (midY < baseFloor) midY = baseFloor;

    // Exposed subsoil beneath the blast (dirt on Frontier, sand/ochre/dirt on Redrock).
    const floorId = this.drawnBlock(x, floorY - 1, z);
    const soilId = underOf(floorId);
    const tile = this.resolveTile(soilId, 2, x, floorY - 1, z);
    const h0 = this.template.top[z * this.sx + x];

    const pts = [
      [x, c00.y, z, 0, 0, c00.rim],
      [x + 1, c10.y, z, 0, 1, c10.rim],
      [x, c01.y, z + 1, 1, 0, c01.rim],
      [x + 1, c11.y, z + 1, 1, 1, c11.rim],
      [x + 0.5, midY, z + 0.5, 0.5, 0.5, false],
    ];
    // Four CCW upward fan triangles: N (0,4,1), E (1,4,3), S (3,4,2), W (2,4,0).
    const tris = [[0, 4, 1], [1, 4, 3], [3, 4, 2], [2, 4, 0]];
    const nrm = [[0, 1, 0], [0, 1, 0], [0, 1, 0], [0, 1, 0], [0, 1, 0]];
    this.craterNormal(x, z, c00.y, covered, nrm[0]);
    this.craterNormal(x + 1, z, c10.y, covered, nrm[1]);
    this.craterNormal(x, z + 1, c01.y, covered, nrm[2]);
    this.craterNormal(x + 1, z + 1, c11.y, covered, nrm[3]);
    // Smooth cell-centre bowl normal from the four corners' slopes.
    const mgx = ((c10.y + c11.y) - (c00.y + c01.y)) * 0.5;
    const mgz = ((c01.y + c11.y) - (c00.y + c10.y)) * 0.5;
    const mlen = Math.hypot(mgx, 1, mgz) || 1;
    nrm[4][0] = -mgx / mlen; nrm[4][1] = 1 / mlen; nrm[4][2] = -mgz / mlen;

    const first = walls.verts;
    for (let i = 0; i < 5; i++) {
      const [px, py, pz, u, v, isRim] = pts[i];
      const [nx, ny, nz] = nrm[i];
      walls.pos.push(px, py, pz);
      walls.nrm.push(nx, ny, nz);
      const depth = Math.max(0, h0 + 1 - py);
      const dirShade = 0.88 + 0.12 * Math.max(0, ny);
      const bowl = isRim ? 0.58 : Math.max(0.42, 0.62 - depth * 0.13);
      const k = dirShade * bowl * (1 + macroTone(px, py, pz) * 0.06);
      walls.col.push(k, k, k);
      walls.uv.push(u, v);
      walls.layer.push(tile);
      walls.aux.push(0, 0, 0, 0);
    }
    for (const [ia, ib, ic] of tris) walls.index.push(first + ia, first + ib, first + ic);
    walls.verts += 5;

    // Close any open edge where a crater rim overlooks a lower non-smooth drop (riverbank/cliff).
    const cArr = [c00, c10, c01, c11];
    for (const side of SIDES) {
      const nx = x + side.dx, nz = z + side.dz;
      if (this.top(nx, nz) >= 0 || this.craterAt(nx, nz) >= 0 || covered(nx, floorY, nz)) continue;
      const ca = cArr[side.a[1] * 2 + side.a[0]], cb = cArr[side.b[1] * 2 + side.b[0]];
      if (ca.y <= floorY + 0.05 && cb.y <= floorY + 0.05) continue;
      const ax = x + side.a[0], az = z + side.a[1], bx = x + side.b[0], bz = z + side.b[1];
      const sideTile = this.resolveTile(soilId, side.f, x, floorY - 1, z);
      const fnx = side.f === 0 ? 1 : side.f === 1 ? -1 : 0;
      const fnz = side.f === 4 ? 1 : side.f === 5 ? -1 : 0;
      const sFirst = walls.verts;
      const pushSide = (px, py, pz, su, st, tone) => {
        walls.pos.push(px, py, pz);
        walls.nrm.push(fnx, 0, fnz);
        const k = faceShade[side.f] * tone * (1 + macroTone(px, py, pz) * 0.06);
        walls.col.push(k, k, k);
        faceUv(x, floorY - 1, z, side.f, sideTile, su, st, uv);
        walls.uv.push(uv[0], uv[1]);
        walls.layer.push(sideTile);
        walls.aux.push(0, 0, 0, 0);
      };
      pushSide(ax, floorY, az, 0, Math.min(1, ca.y - floorY), 0.62);
      pushSide(bx, floorY, bz, 1, Math.min(1, cb.y - floorY), 0.62);
      pushSide(bx, cb.y, bz, 1, 0, 0.66);
      pushSide(ax, ca.y, az, 0, 0, 0.66);
      walls.index.push(sFirst, sFirst + 1, sFirst + 2, sFirst, sFirst + 2, sFirst + 3);
      walls.verts += 4;
    }
  }

  dispose() {
    if (GROUND_COLUMNS.value === this.texture) GROUND_COLUMNS.value = NO_COLUMNS;
    this.texture.dispose();
    this.regions.dispose();
  }
}
