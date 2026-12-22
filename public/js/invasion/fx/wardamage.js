/**
 * Fire, smoke and embers on war-damaged set pieces. The server changes the voxels and reports each
 * piece as ['war', `${sector}:${id}`, stage, fire, x, y, z] (shared/invasion/wardamage/index.js);
 * this draws the rest:
 *
 *   flames   animated tongues on the current surface of the piece plus a glow halo, scaled by fire 0..3
 *            and by the piece's temper, so only a few fires are big
 *   smoke    one column per damaged piece, 20..95 m, with its own haze so it reads across the whole map
 *            (fire 0 leaves a thin grey smoulder)
 *   embers   sparks climbing out of the flames, near the camera only
 *   dust     the cloud of a stage firing; a collapse adds a second wave when the mass lands
 *   debris   thrown masonry and charred wood at the moment a stage fires
 *   light    a fixed pool of flickering point lights on the strongest fires nearby (none on low)
 *
 * Five draw calls in total however many pieces burn: flames, smoke and embers are instanced and
 * animated in the vertex shader, so a burning piece costs nothing per frame on the CPU. A stage
 * plays its burst once; the 5 s resends only keep the piece alive (and light it for late joiners).
 */
import * as THREE from '../../vendor/three.module.js';
import { displaySettings } from '../../ui/display-settings.js';
import { byLoad, load } from '../../engine/load-level.js';
import { uploadInstances, uploadRange, uploadRing } from '../../weapons/instancing.js';

export const WAR_FX_CAPS = Object.freeze({
  low: Object.freeze({ pieces: 96, flames: 448, puffs: 640, embers: 480, dust: 192, debris: 120, lights: 0 }),
  medium: Object.freeze({ pieces: 96, flames: 896, puffs: 1152, embers: 1280, dust: 384, debris: 220, lights: 2 }),
  high: Object.freeze({ pieces: 96, flames: 1024, puffs: 1408, embers: 1792, dust: 512, debris: 280, lights: 3 }),
  ultra: Object.freeze({ pieces: 96, flames: 1024, puffs: 1408, embers: 1792, dust: 512, debris: 320, lights: 3 }),
});

/** Per fire level 0..3: flame tongues, flame height m, smoke puffs, column height m, puff width m, soot 0..1, embers. */
const LEVELS = [
  { flames: 0, flameH: 0, puffs: 8, column: 24, width: 5, soot: 0.15, embers: 0 },
  { flames: 2, flameH: 2.3, puffs: 13, column: 44, width: 8.5, soot: 0.6, embers: 7 },
  { flames: 3.5, flameH: 3.6, puffs: 18, column: 68, width: 12.5, soot: 0.8, embers: 13 },
  { flames: 5, flameH: 5.4, puffs: 23, column: 95, width: 17, soot: 0.95, embers: 22 },
];
/** How a piece takes the fire, fixed by its key: a few blaze, some burn, the most smoulder under their smoke. */
const TEMPERS = [
  { below: 0.2, flames: 1.25, height: 1.4, glow: 1, embers: 1.25 },
  { below: 0.52, flames: 0.65, height: 0.85, glow: 0.55, embers: 0.8 },
  { below: 1, flames: 0.26, height: 0.5, glow: 0.25, embers: 0.5 },
];
const temperOf = hash => TEMPERS.find(t => (hash >>> 8) % 1000 / 1000 < t.below);
/** Places a flame can stand on one piece. */
const SPOTS = 10;
/** Dust puffs, debris chunks and camera trauma by burst weight: damage, heavy damage, collapse. */
const BURSTS = [
  { dust: 12, debris: 14, size: 3.2, speed: 4, shake: 0.22, reach: 32 },
  { dust: 24, debris: 34, size: 5, speed: 6.5, shake: 0.42, reach: 55 },
  { dust: 38, debris: 58, size: 7.5, speed: 9, shake: 0.72, reach: 95 },
];
const DEBRIS_COLORS = [0x8d8a83, 0x6f6a61, 0x9a4f3a, 0xbcb1a0, 0x4a3b2c, 0x2b2623, 0x1b1918];
const TOPPLE = { north: [0, -1], south: [0, 1], west: [-1, 0], east: [1, 0] };
const WIND = [-0.96, 0, 0.28];
const GRAVITY = 24;
/** A late joiner hears of existing damage within one resend period; no bursts until then. */
const SETTLE_S = 6.5;
/** A piece the server stopped reporting while the match runs belongs to an earlier match. */
const STALE_S = 22;
const SMOKE_FADE_S = 12;
const LIGHT_RANGE = 150;
/** "Never" as an attribute value: shaders do arithmetic on it, so it has to be finite. */
const NEVER = 1e7;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, k) => a + (b - a) * k;
const smooth = (a, b, v) => { const k = clamp((v - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };

/** A value of LEVELS at a fractional fire level. */
function level(field, heat) {
  const h = clamp(heat, 0, 3), i = Math.min(2, Math.floor(h));
  return lerp(LEVELS[i][field], LEVELS[i + 1][field], h - i);
}

function hashString(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}
function mulberry(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --------------------------------------------------------------------------------------------------- shaders

const NOISE = /* glsl */ `
float hash21( vec2 p ) {
  p = fract( p * vec2( 123.34, 456.21 ) );
  p += dot( p, p + 45.32 );
  return fract( p.x * p.y );
}
float vnoise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( hash21( i ), hash21( i + vec2( 1.0, 0.0 ) ), f.x ),
              mix( hash21( i + vec2( 0.0, 1.0 ) ), hash21( i + vec2( 1.0 ) ), f.x ), f.y );
}`;

const CULL = 'gl_Position = vec4( 0.0, 0.0, 2.0, 1.0 ); return;';

const FLAME_VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec4 iSize; // width, height, seed, kind (0 tongue, 1 halo)
attribute vec3 iLife; // ignite, extinguish, strength
uniform float uTime;
varying vec2 vUv;
varying vec4 vInfo;   // seed, kind, strength, distance
void main() {
  float grow = smoothstep( 0.0, 1.6, uTime - iLife.x ) * ( 1.0 - smoothstep( iLife.y - 2.0, iLife.y, uTime ) ) * iLife.z;
  if ( grow <= 0.002 ) { ${CULL} }
  vec3 toCam = cameraPosition - iPos;
  float dist = max( length( toCam ), 0.001 );
  // Right in front of the eye it thins out: a fire one stands in must not white out the screen.
  grow *= iSize.w < 0.5 ? 0.12 + 0.88 * smoothstep( 2.0, 11.0, dist ) : smoothstep( 3.0, 22.0, dist );
  vInfo = vec4( iSize.z, iSize.w, grow, dist );
  if ( iSize.w < 0.5 ) {
    // Upright card turned toward the camera; far away it keeps a few pixels.
    float w = max( iSize.x * ( 0.6 + 0.4 * grow ), dist * 0.0024 );
    float h = max( iSize.y * ( 0.35 + 0.65 * grow ), dist * 0.0042 );
    vec2 flatDir = toCam.xz / max( length( toCam.xz ), 0.001 );
    vec3 side = vec3( flatDir.y, 0.0, -flatDir.x );
    vec3 world = iPos + side * position.x * w + vec3( 0.0, ( position.y - 0.07 ) * h, 0.0 );
    world += toCam / dist * min( 0.7, dist * 0.02 );
    vUv = vec2( position.x + 0.5, position.y );
    gl_Position = projectionMatrix * viewMatrix * vec4( world, 1.0 );
  } else {
    vec4 mv = viewMatrix * vec4( iPos + vec3( 0.0, iSize.y * 0.4, 0.0 ), 1.0 );
    float r = max( iSize.x, dist * 0.011 );
    mv.xyz += normalize( -mv.xyz ) * min( r * 0.6, dist * 0.3 );
    mv.xy += vec2( position.x, position.y - 0.5 ) * 2.0 * r;
    vUv = vec2( position.x + 0.5, position.y );
    gl_Position = projectionMatrix * mv;
  }
}`;

const FLAME_FRAG = /* glsl */ `
uniform float uTime;
uniform float uFlicker;
varying vec2 vUv;
varying vec4 vInfo;
${NOISE}
void main() {
  float seed = vInfo.x, grow = vInfo.z;
  float haze = exp( -vInfo.w / 1500.0 );
  float pulse = 1.0 + uFlicker * ( 0.22 * sin( uTime * 7.3 + seed * 40.0 ) + 0.14 * sin( uTime * 17.1 + seed * 13.0 ) );
  if ( vInfo.y > 0.5 ) {
    vec2 q = vUv * 2.0 - 1.0;
    float r2 = dot( q, q );
    if ( r2 >= 1.0 ) discard;
    float glow = ( exp( -r2 * 3.6 ) - exp( -3.6 ) ) * 0.34 * pulse * grow * haze;
    gl_FragColor = vec4( vec3( 1.0, 0.38, 0.07 ) * glow, 0.0 );
  } else {
    float t = uTime * ( 1.7 + seed * 0.9 );
    float n = vnoise( vec2( vUv.x * 3.0 + seed * 17.0, vUv.y * 2.6 - t ) ) * 0.65
            + vnoise( vec2( vUv.x * 6.5 + seed * 5.0, vUv.y * 5.0 - t * 1.7 ) ) * 0.35;
    float sway = ( vnoise( vec2( seed * 31.0, vUv.y * 1.6 - t * 0.7 ) ) - 0.5 ) * 0.75 * vUv.y;
    float x = ( vUv.x - 0.5 ) * 2.0 + sway;
    float width = 2.35 * sqrt( max( vUv.y, 0.0 ) ) * max( 1.0 - vUv.y, 0.0 ) + 0.02;
    float body = ( 1.0 - smoothstep( 0.3, 1.0, abs( x ) / width + ( n - 0.5 ) * 0.95 ) )
               * ( 1.0 - smoothstep( 0.5, 0.98, vUv.y + ( n - 0.5 ) * 0.75 ) );
    if ( body <= 0.004 ) discard;
    float heat = body * ( 1.0 - vUv.y * 0.75 ) * ( 0.7 + 0.6 * n );
    vec3 col = mix( vec3( 1.5, 0.2, 0.02 ), vec3( 3.1, 1.15, 0.22 ), smoothstep( 0.15, 0.55, heat ) );
    col = mix( col, vec3( 4.6, 3.1, 1.25 ), smoothstep( 0.55, 0.95, heat ) );
    float a = body * grow;
    gl_FragColor = vec4( col * a * pulse * haze, a * 0.38 * haze );
  }
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const SMOKE_VERT = /* glsl */ `
uniform float uNear;
attribute vec4 iBase;  // x, y, z, seed
attribute vec4 iShape; // column height, puff width, phase, opacity
attribute vec4 iLife;  // ignite, extinguish, soot, fire 0..1
uniform float uTime;
uniform vec3 uWind;
varying vec2 vUv;
varying vec4 vInfo;    // age, soot, seed, distance
varying vec2 vLook;    // alpha, fire
void main() {
  float period = 8.5 + iBase.w * 3.0;
  float s = uTime / period + iShape.z;
  float a = fract( s );
  float born = uTime - a * period;
  if ( born < iLife.x || born > iLife.y || iShape.w <= 0.002 ) { ${CULL} }
  float turn = iBase.w * 6.2832 + floor( s ) * 2.399 + iShape.z * 17.0;
  float h = iShape.x;
  vec3 p = iBase.xyz + vec3( 0.0, h * ( 1.0 - pow( 1.0 - a, 1.7 ) ), 0.0 );
  p.xz += uWind.xz * pow( a, 1.45 ) * h * 0.55;
  p.x += sin( turn + a * 4.0 ) * iShape.y * 0.32 * a;
  p.z += cos( turn * 1.3 + a * 3.1 ) * iShape.y * 0.32 * a;
  vec4 mv = viewMatrix * vec4( p, 1.0 );
  float dist = length( mv.xyz );
  float size = max( iShape.y * mix( 0.3, 1.0, sqrt( a ) ) * ( 0.8 + 0.4 * fract( turn ) ), dist * 0.009 );
  float spin = turn + uTime * 0.09 * ( fract( turn * 3.1 ) - 0.5 );
  float c = cos( spin ), k = sin( spin );
  mv.xy += mat2( c, k, -k, c ) * position.xy * size;
  // Puffs that would fill the screen thin out, so standing in the smoke stays playable.
  float near = smoothstep( size * 0.3 * uNear, size * 1.25 * uNear, dist );
  float alpha = iShape.w * smoothstep( 0.0, 0.07, a ) * pow( 1.0 - a, 1.15 ) * near
              * smoothstep( iLife.x, iLife.x + 1.0, born ) * ( 1.0 - smoothstep( iLife.y - 2.0, iLife.y, born ) );
  // Nothing to see: a puff round the eye would still shade the whole screen for it.
  if ( alpha < 0.005 ) { ${CULL} }
  vUv = position.xy * 2.0;
  vInfo = vec4( a, iLife.z, fract( turn ), dist );
  vLook = vec2( alpha, iLife.w );
  gl_Position = projectionMatrix * mv;
}`;

const SMOKE_FRAG = /* glsl */ `
uniform vec3 uFog;
uniform float uLight;
varying vec2 vUv;
varying vec4 vInfo;
varying vec2 vLook;
${NOISE}
void main() {
  float r = length( vUv );
  if ( r >= 1.0 ) discard;
  float a = vInfo.x, seed = vInfo.z;
  float n = vnoise( vUv * 2.3 + seed * 19.0 ) * 0.62 + vnoise( vUv * 5.1 + seed * 7.0 ) * 0.38;
  float body = ( 1.0 - smoothstep( 0.2, 0.96, r + ( n - 0.5 ) * 0.8 ) ) * ( 1.0 - smoothstep( 0.78, 1.0, r ) );
  float alpha = body * vLook.x * 0.82;
  if ( alpha <= 0.003 ) discard;
  vec3 pale = vec3( 0.3, 0.285, 0.265 );
  vec3 soot = vec3( 0.026, 0.022, 0.021 );
  vec3 col = mix( pale, soot, vInfo.y * ( 1.0 - 0.55 * a ) );
  col *= ( 0.72 + 0.55 * n + 0.22 * vUv.y ) * uLight;
  col = mix( col, uFog, ( 1.0 - exp( -vInfo.w / 1000.0 ) ) * 0.6 );
  vec3 underlight = vec3( 1.0, 0.34, 0.05 ) * vLook.y * exp( -a * 10.0 ) * ( 0.55 + 0.9 * n ) * ( 0.7 - 0.3 * vUv.y );
  gl_FragColor = vec4( ( col + underlight ) * alpha, alpha );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const EMBER_VERT = /* glsl */ `
attribute vec4 iBase;  // x, y, z, seed
attribute vec3 iShape; // spread m, rise m, phase
attribute vec2 iLife;  // ignite, extinguish
uniform float uTime;
uniform vec3 uWind;
varying vec2 vUv;
varying float vHeat;
void main() {
  float period = 1.5 + iBase.w * 2.2;
  float s = uTime / period + iShape.z;
  float a = fract( s );
  float born = uTime - a * period;
  if ( born < iLife.x || born > iLife.y ) { ${CULL} }
  float k = floor( s );
  vec3 r = fract( sin( vec3( k + iBase.w * 91.0 ) * vec3( 12.9898, 78.233, 37.719 ) ) * 43758.5453 );
  vec3 p = iBase.xyz + vec3( ( r.x - 0.5 ) * 2.0 * iShape.x, 0.2 + a * iShape.y * ( 0.55 + 0.9 * r.y ), ( r.z - 0.5 ) * 2.0 * iShape.x );
  p.xz += uWind.xz * a * a * iShape.y * 0.6 + vec2( sin( a * 9.0 + r.x * 6.28 ), cos( a * 7.0 + r.z * 6.28 ) ) * 0.4 * a;
  vec4 mv = viewMatrix * vec4( p, 1.0 );
  float dist = length( mv.xyz );
  if ( dist > 260.0 ) { ${CULL} }
  float size = max( 0.09 * ( 1.0 - a * 0.55 ), dist * 0.0016 );
  mv.xy += position.xy * size;
  vUv = position.xy * 2.0;
  vHeat = pow( 1.0 - a, 1.3 ) * ( 0.62 + 0.38 * sin( uTime * 13.0 + r.y * 40.0 ) )
        * ( 1.0 - smoothstep( 180.0, 260.0, dist ) ) * smoothstep( 0.4, 1.6, dist );
  gl_Position = projectionMatrix * mv;
}`;

const EMBER_FRAG = /* glsl */ `
varying vec2 vUv;
varying float vHeat;
void main() {
  float r2 = dot( vUv, vUv );
  if ( r2 >= 1.0 ) discard;
  float g = ( exp( -r2 * 5.0 ) + exp( -r2 * 30.0 ) ) * ( 1.0 - r2 ) * vHeat;
  gl_FragColor = vec4( vec3( 3.6, 1.3, 0.24 ) * g, 0.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const DUST_VERT = /* glsl */ `
uniform float uNear;
attribute vec4 iStart; // x, y, z, birth
attribute vec4 iVel;   // vx, vy, vz, life
attribute vec4 iLook;  // size at birth, size grown, tone (0 stone, 1 soot), seed
uniform float uTime;
uniform vec3 uWind;
varying vec2 vUv;
varying vec4 vInfo;    // alpha, tone, seed, distance
void main() {
  float t = uTime - iStart.w;
  if ( t < 0.0 || t >= iVel.w || iVel.w <= 0.0 ) { ${CULL} }
  float k = t / iVel.w;
  float reach = ( 1.0 - exp( -t * 1.7 ) ) / 1.7;
  vec3 p = iStart.xyz + iVel.xyz * reach + vec3( uWind.x, 0.0, uWind.z ) * t * 0.9;
  p.y += 0.3 * t;
  vec4 mv = viewMatrix * vec4( p, 1.0 );
  float dist = length( mv.xyz );
  float size = mix( iLook.x, iLook.y, 1.0 - exp( -t * 1.6 ) );
  float spin = iLook.w * 6.2832 + t * 0.2 * ( iLook.w - 0.5 );
  float c = cos( spin ), s = sin( spin );
  mv.xy += mat2( c, s, -s, c ) * position.xy * size;
  float near = smoothstep( size * 0.2 * uNear, size * 0.9 * uNear, dist );
  vUv = position.xy * 2.0;
  float alpha = smoothstep( 0.0, 0.12, t ) * pow( 1.0 - k, 1.35 ) * near;
  if ( alpha < 0.005 ) { ${CULL} }
  vInfo = vec4( alpha, iLook.z, iLook.w, dist );
  gl_Position = projectionMatrix * mv;
}`;

const DUST_FRAG = /* glsl */ `
uniform vec3 uFog;
uniform float uLight;
varying vec2 vUv;
varying vec4 vInfo;
${NOISE}
void main() {
  float r = length( vUv );
  if ( r >= 1.0 ) discard;
  float n = vnoise( vUv * 2.1 + vInfo.z * 23.0 ) * 0.6 + vnoise( vUv * 4.7 + vInfo.z * 11.0 ) * 0.4;
  float body = ( 1.0 - smoothstep( 0.22, 0.96, r + ( n - 0.5 ) * 0.7 ) ) * ( 1.0 - smoothstep( 0.78, 1.0, r ) );
  float alpha = body * vInfo.x * 0.72;
  if ( alpha <= 0.003 ) discard;
  vec3 col = mix( vec3( 0.5, 0.45, 0.37 ), vec3( 0.12, 0.1, 0.09 ), vInfo.y );
  col *= ( 0.75 + 0.5 * n + 0.2 * vUv.y ) * uLight;
  col = mix( col, uFog, ( 1.0 - exp( -vInfo.w / 900.0 ) ) * 0.6 );
  gl_FragColor = vec4( col * alpha, alpha );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export const WAR_FX_SHADERS = Object.freeze({
  flames: [FLAME_VERT, FLAME_FRAG], smoke: [SMOKE_VERT, SMOKE_FRAG], embers: [EMBER_VERT, EMBER_FRAG], dust: [DUST_VERT, DUST_FRAG],
});

// ----------------------------------------------------------------------------------------------------- pools

/** Under load a puff thins out from further away: what covers the screen costs the most. */
const nearness = { value: 1 };

/** One instanced quad draw with its attribute arrays; `set` writes one instance. */
export function quads(name, capacity, layout, [vertexShader, fragmentShader], uniforms, renderOrder, corners) {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(corners, 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const attributes = layout.map(([key, size]) => {
    const attribute = new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size);
    attribute.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(key, attribute);
    return attribute;
  });
  geometry.instanceCount = 0;
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  const material = new THREE.ShaderMaterial({
    uniforms: { ...uniforms, uNear: nearness }, vertexShader, fragmentShader,
    transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, forceSinglePass: true,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });
  material.name = `invasion-war-${name}`;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = material.name;
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = renderOrder;
  mesh.userData.noShadow = true;
  mesh.visible = false; // until it has instances
  return {
    mesh, geometry, material, capacity, attributes,
    set(index, values) {
      let k = 0;
      for (const { array, itemSize } of attributes) {
        for (let j = 0, o = index * itemSize; j < itemSize; j++) array[o + j] = values[k++];
      }
    },
    commit(count) {
      geometry.instanceCount = count;
      mesh.visible = count > 0;
      for (const attribute of attributes) uploadRange(attribute, count);
    },
    dispose() {
      mesh.parent?.remove(mesh);
      geometry.dispose();
      material.dispose();
    },
  };
}

const CARD = [-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0];
const SPRITE = [-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0];

/** Thrown masonry and charred wood: one instanced draw, ballistic with a bounce. */
class Debris {
  constructor(parent, capacity, groundAt) {
    this.capacity = capacity;
    this.groundAt = groundAt;
    this.items = [];
    this.geometry = new THREE.DodecahedronGeometry(0.5, 0);
    this.material = new THREE.MeshLambertMaterial({ flatShading: true });
    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, capacity);
    this.mesh.name = 'invasion-war-debris';
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.userData.noShadow = true;
    parent.add(this.mesh);
    this.matrix = new THREE.Matrix4();
    this.quaternion = new THREE.Quaternion();
    this.euler = new THREE.Euler();
    this.position = new THREE.Vector3();
    this.scale = new THREE.Vector3();
    this.color = new THREE.Color();
  }

  add(x, y, z, vx, vy, vz, size) {
    if (this.items.length >= this.capacity) this.items.shift();
    const rand = Math.random;
    this.items.push({
      x, y, z, vx, vy, vz, rx: rand() * 6, ry: rand() * 6, rz: rand() * 6,
      ax: (rand() - 0.5) * 16, ay: (rand() - 0.5) * 16, az: (rand() - 0.5) * 16,
      sx: size * (0.7 + rand() * 0.9), sy: size * (0.3 + rand() * 0.5), sz: size * (0.5 + rand() * 0.8),
      color: DEBRIS_COLORS[Math.floor(rand() * DEBRIS_COLORS.length)],
      age: 0, life: 9 + rand() * 10, floor: -Infinity, probe: 0, rest: false,
    });
  }

  update(dt) {
    const items = this.items, mesh = this.mesh;
    if (!items.length) { mesh.count = 0; mesh.visible = false; return; }
    let keep = 0;
    for (const it of items) {
      it.age += dt;
      if (it.age >= it.life) continue;
      if (!it.rest) {
        it.vy -= GRAVITY * dt;
        it.x += it.vx * dt; it.y += it.vy * dt; it.z += it.vz * dt;
        it.rx += it.ax * dt; it.ry += it.ay * dt; it.rz += it.az * dt;
        it.probe -= dt;
        if (it.probe <= 0 && it.vy < 0) { it.probe = 0.12; it.floor = this.groundAt(it.x, it.y + 0.5, it.z); }
        const low = it.floor + it.sy * 0.4;
        if (it.vy < 0 && it.y < low) {
          it.y = low;
          if (it.vy > -5) it.rest = true;
          else { it.vy *= -0.25; it.vx *= 0.45; it.vz *= 0.45; it.ax *= 0.5; it.ay *= 0.5; it.az *= 0.5; }
        }
      }
      items[keep++] = it;
    }
    items.length = keep;
    const colors = mesh.instanceColor.array;
    for (let i = 0; i < keep; i++) {
      const it = items[i], fade = Math.min(1, (it.life - it.age) / 1.5);
      this.quaternion.setFromEuler(this.euler.set(it.rx, it.ry, it.rz));
      this.matrix.compose(this.position.set(it.x, it.y, it.z), this.quaternion, this.scale.set(it.sx * fade, it.sy * fade, it.sz * fade));
      mesh.setMatrixAt(i, this.matrix);
      this.color.set(it.color);
      colors[i * 3] = this.color.r; colors[i * 3 + 1] = this.color.g; colors[i * 3 + 2] = this.color.b;
    }
    mesh.count = keep;
    mesh.visible = keep > 0;
    uploadInstances(mesh);
  }

  dispose() {
    this.mesh.parent?.remove(this.mesh);
    this.mesh.dispose();
    this.geometry.dispose();
    this.material.dispose();
    this.items.length = 0;
  }
}

// ---------------------------------------------------------------------------------------------------- module

/** `options.sectors` replaces the authored sector list (tests); by default it is loaded from shared/. */
export function create(ctx, options = {}) {
  const tier = ctx.worldview?.graphics?.tier;
  const caps = WAR_FX_CAPS[tier] ?? WAR_FX_CAPS.medium;

  const group = new THREE.Group();
  group.name = 'invasion-wardamage';
  ctx.root?.add(group);

  const time = { value: 0 };
  const fog = { value: new THREE.Color(ctx.worldview?.palette?.fog ?? '#8a7466') };
  const light = { value: 1 };
  const flicker = { value: 1 };
  const wind = { value: new THREE.Vector3(...WIND) };

  const smoke = quads('smoke', caps.puffs, [['iBase', 4], ['iShape', 4], ['iLife', 4]], WAR_FX_SHADERS.smoke,
    { uTime: time, uFog: fog, uLight: light, uWind: wind }, 4, SPRITE);
  const dust = quads('dust', caps.dust, [['iStart', 4], ['iVel', 4], ['iLook', 4]], WAR_FX_SHADERS.dust,
    { uTime: time, uFog: fog, uLight: light, uWind: wind }, 5, SPRITE);
  const flames = quads('flames', caps.flames, [['iPos', 3], ['iSize', 4], ['iLife', 3]], WAR_FX_SHADERS.flames,
    { uTime: time, uFlicker: flicker }, 6, CARD);
  const embers = quads('embers', caps.embers, [['iBase', 4], ['iShape', 3], ['iLife', 2]], WAR_FX_SHADERS.embers,
    { uTime: time, uWind: wind }, 7, SPRITE);
  const layers = [smoke, dust, flames, embers];
  for (const layer of layers) group.add(layer.mesh);
  const groundAt = (x, y, z) => (ctx.groundAt ? ctx.groundAt(x, y, z) : y);
  const debris = new Debris(group, caps.debris, groundAt);

  // Created once and only dimmed afterwards: the scene's light count is a program key. They live in
  // the scene, not in ctx.root, because the root is hidden during the killcam.
  const lights = [];
  for (let i = 0; ctx.scene && i < caps.lights; i++) {
    const lamp = new THREE.PointLight(0xff7a26, 0, 26, 1.6);
    lamp.name = 'invasion-war-light';
    lamp.castShadow = false;
    ctx.scene.add(lamp);
    lights.push({ lamp, piece: null, level: 0 });
  }

  /** key -> the piece's authored entry ({ box, anchor, stages }); empty until the data has loaded. */
  const authored = new Map();
  const learn = sectors => {
    for (const sector of sectors ?? []) {
      for (const piece of sector?.pieces ?? []) authored.set(`${sector.sector}:${piece.id}`, piece);
    }
    for (const piece of pieces.values()) { piece.spots = null; dirty = true; }
  };

  const pieces = new Map();
  const bursts = [];
  let clock = 0, dirty = false, dustNext = 0, dustLive = 0, dustNew = 0, dustUsed = 0, sortAt = 0;
  let settleUntil = null, lastWave = 0, phase = null;
  let disposed = false;

  const loaded = options.sectors
    ? Promise.resolve(learn(options.sectors))
    : import('../../../../shared/invasion/wardamage/index.js')
      .then(module => { if (!disposed) learn(module.WAR_SECTORS); })
      .catch(() => {}); // without the authored boxes a piece burns in a circle around its anchor

  const eye = () => (ctx.camera?.position ?? null);
  const distanceTo = (x, y, z) => {
    const at = eye();
    return at ? Math.hypot(x - at.x, y - at.y, z - at.z) : 0;
  };

  /** Footprint of a piece: the authored box, or a patch around the anchor. */
  function extent(piece) {
    const box = authored.get(piece.key)?.box;
    if (Array.isArray(box) && box.length === 6 && box.every(Number.isFinite)) {
      return [Math.min(box[0], box[3]), Math.min(box[1], box[4]), Math.min(box[2], box[5]),
        Math.max(box[0], box[3]) + 1, Math.max(box[1], box[4]) + 1, Math.max(box[2], box[5]) + 1];
    }
    return [piece.x - 4, piece.y - 3, piece.z - 4, piece.x + 4, piece.y + 6, piece.z + 4];
  }

  /** Top of the first block at or below `from` in the column, or `fallback` where nothing is loaded. */
  function surface(x, from, z, fallback) {
    if (!ctx.getBlock) return groundAt(x, from, z);
    const bx = Math.floor(x), bz = Math.floor(z);
    for (let y = Math.floor(from), i = 0; i < 64 && y >= 0; i++, y--) if (ctx.getBlock(bx, y, bz)) return y + 1;
    return fallback;
  }

  /** Where the tongues of a piece stand. The first is the anchor; the pattern is stable per piece. */
  function probe(piece) {
    const rand = mulberry(piece.hash);
    const [x0, , z0, x1, y1, z1] = extent(piece);
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const rx = clamp((x1 - x0) / 2 - 0.4, 0.6, 14), rz = clamp((z1 - z0) / 2 - 0.4, 0.6, 14);
    piece.size = clamp(Math.sqrt(rx * rz) / 4, 0.7, 1.9);
    piece.radius = Math.max(rx, rz);
    const spots = [{ x: piece.x + 0.5, y: surface(piece.x, piece.y + 3, piece.z, piece.y), z: piece.z + 0.5, seed: rand(), scale: 1.15 }];
    for (let i = 1; i < SPOTS; i++) {
      const a = rand() * Math.PI * 2, d = Math.sqrt(rand());
      // Alternate between the roofline and the height of the anchor, so walls and ruins both burn.
      const x = lerp(piece.x, cx + Math.cos(a) * d * rx, 0.9), z = lerp(piece.z, cz + Math.sin(a) * d * rz, 0.9);
      const from = i & 1 ? y1 + 1 : piece.y + 3;
      spots.push({ x, y: surface(x, from, z, piece.y), z, seed: rand(), scale: 0.32 + rand() * rand() * 0.75 });
    }
    piece.spots = spots;
    piece.base = spots[0].y;
  }

  /** What the pools were last filled for: over a cap the nearest fires win, so the order has to follow the eye closely. */
  let tight = false, drawnLevel = 0;
  function rebuild() {
    dirty = false;
    drawnLevel = load.level;
    // Under load a column has fewer, denser puffs and a fire fewer tongues; every damaged piece still burns and smokes.
    const thin = byLoad(1, 1, 0.65, 0.45), dense = 1 / Math.sqrt(thin), tongueShare = byLoad(1, 1, 0.75, 0.5), emberShare = byLoad(1, 1, 0.5, 0);
    const list = [...pieces.values()];
    for (const piece of list) piece.dist = distanceTo(piece.x, piece.y, piece.z);
    // Nearest first for the caps; smoke is written far to near so it blends in a sane order.
    list.sort((a, b) => a.dist - b.dist);
    let nf = 0, ne = 0, np = 0;
    const smokeList = [];
    for (const piece of list) {
      if (!piece.spots) probe(piece);
      const heat = piece.heat, out = Math.min(piece.out, NEVER), temper = piece.temper;
      const tongues = level('flames', heat) * piece.size * temper.flames * tongueShare;
      const count = Math.min(piece.spots.length, Math.ceil(tongues - 1e-3));
      const height = level('flameH', heat) * (0.75 + 0.25 * piece.size) * temper.height;
      for (let i = 0; i < count && nf < flames.capacity; i++) {
        const spot = piece.spots[i];
        const h = height * spot.scale, strength = clamp(tongues - i, 0, 1);
        flames.set(nf++, [spot.x, spot.y, spot.z, h * 0.72, h, spot.seed, 0, piece.ignite + i * 0.12, out, strength]);
      }
      if (heat > 0.05 && nf < flames.capacity) {
        flames.set(nf++, [piece.x + 0.5, piece.base, piece.z + 0.5, (2 + heat * 2.3 * (0.4 + 0.6 * temper.glow)) * piece.size, height, piece.spots[0].seed, 1, piece.ignite, out, Math.min(1, heat) * temper.glow]);
      }
      const rand = mulberry(piece.hash ^ 0x9e3779b9);
      const sparks = level('embers', heat) * temper.embers * emberShare;
      for (let i = 0; i < Math.ceil(sparks - 1e-3) && ne < embers.capacity; i++) {
        const spot = piece.spots[i % Math.max(1, count)];
        embers.set(ne++, [spot.x, spot.y, spot.z, rand(), 1.1 * piece.size, 4 + heat * 3.2, rand(), piece.ignite, out]);
      }
      smokeList.push(piece);
    }
    let budget = smoke.capacity;
    for (const piece of smokeList) {
      piece.puffs = Math.min(budget, Math.ceil(level('puffs', piece.heat) * thin - 1e-3));
      budget -= piece.puffs;
    }
    for (let p = smokeList.length - 1; p >= 0; p--) {
      const piece = smokeList[p], heat = piece.heat;
      const want = level('puffs', heat) * thin, height = level('column', heat), width = level('width', heat) * (0.7 + 0.3 * piece.size);
      const soot = level('soot', heat), seed = mulberry(piece.hash ^ 0x51ed27)();
      for (let i = 0; i < piece.puffs; i++) {
        const opacity = Math.min(1, clamp(want - i, 0, 1) * (heat < 1 ? lerp(0.5, 1, heat) : 1) * dense);
        // Golden-ratio phases stay put while the column gains or loses puffs.
        smoke.set(np++, [piece.x + 0.5, piece.base + 0.5, piece.z + 0.5, seed, height, width, (i * 0.618034) % 1, opacity,
          piece.smokeFrom, Math.min(piece.out, NEVER), soot, clamp(heat / 2, 0, 1)]);
      }
    }
    tight = budget <= 0 || nf >= flames.capacity || ne >= embers.capacity;
    flames.commit(nf);
    embers.commit(ne);
    smoke.commit(np);
  }

  function puff(x, y, z, vx, vy, vz, life, size0, size1, tone, delay = 0) {
    dust.set(dustNext, [x, y, z, clock + delay, vx, vy, vz, life, size0, size1, tone, Math.random()]);
    dustNext = (dustNext + 1) % dust.capacity;
    dustNew++;
    dustLive = Math.max(dustLive, clock + delay + life);
    dustUsed = Math.min(dust.capacity, dustUsed + 1);
  }

  /** How hard a stage hits: 0 damage, 1 heavy damage, 2 a collapse. */
  function weigh(piece, stage) {
    const ops = authored.get(piece.key)?.stages?.[stage - 1]?.ops;
    let topple = null;
    if (Array.isArray(ops)) {
      let cut = false;
      for (const op of ops) {
        if (op?.[0] === 'topple') topple = TOPPLE[op[1]] ?? [0, 0];
        else if (op?.[0] === 'cut') cut = true;
      }
      if (topple) return { weight: 2, topple };
      if (cut) return { weight: stage >= 3 ? 2 : 1, topple };
      return { weight: stage >= 3 ? 1 : 0, topple };
    }
    return { weight: clamp(stage - 1, 0, 2), topple };
  }

  function burst(piece, stage) {
    if (!piece.spots) probe(piece);
    const { weight, topple } = weigh(piece, stage);
    const look = BURSTS[weight], rand = Math.random;
    const [x0, y0, z0, x1, y1, z1] = extent(piece);
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const rx = clamp((x1 - x0) / 2, 1, 16), rz = clamp((z1 - z0) / 2, 1, 16);
    const ground = surface(cx, piece.y, cz, piece.y);
    const top = Math.max(ground + 2, Math.min(y1, ground + 26));
    const dist = distanceTo(cx, ground, cz), share = byLoad(1, 1, 0.65, 0.4);
    for (let i = 0; i < look.dust * share; i++) {
      const a = rand() * Math.PI * 2, d = 0.35 + rand() * 0.65, out = look.speed * (0.5 + rand());
      puff(cx + Math.cos(a) * d * rx, lerp(ground + 0.5, top, rand() * rand()), cz + Math.sin(a) * d * rz,
        Math.cos(a) * out, 0.6 + rand() * look.speed * 0.55, Math.sin(a) * out,
        3.5 + rand() * (2.5 + weight * 1.5), look.size * 0.35, look.size * (0.9 + rand() * 0.7), rand() < 0.22 ? 0.75 : rand() * 0.25, rand() * 0.35);
    }
    if (weight === 2) {
      // The second cloud belongs to the landing; a topple lands beside the piece.
      const reach = topple ? Math.min(18, (y1 - y0) * 0.55) : 0;
      const lx = cx + (topple?.[0] ?? 0) * reach, lz = cz + (topple?.[1] ?? 0) * reach;
      const ly = surface(lx, piece.y + 4, lz, ground);
      const ring = Math.ceil(26 * share);
      for (let i = 0; i < ring; i++) {
        const a = i / ring * Math.PI * 2, out = 8 + rand() * 7;
        puff(lx + Math.cos(a) * rx * 0.5, ly + 0.6, lz + Math.sin(a) * rz * 0.5, Math.cos(a) * out, 0.8 + rand() * 2.5, Math.sin(a) * out,
          5 + rand() * 4, 3, 9 + rand() * 6, rand() * 0.3, 1.05 + rand() * 0.45);
      }
    }
    if (dist < 240) {
      const chunks = look.debris * byLoad(1, 0.8, 0.5, 0.25);
      for (let i = 0; i < chunks; i++) {
        const a = rand() * Math.PI * 2, out = (1.5 + rand() * look.speed) * (topple ? 0.8 : 1);
        debris.add(cx + Math.cos(a) * rx * rand(), lerp(ground + 1, top, rand()), cz + Math.sin(a) * rz * rand(),
          Math.cos(a) * out + (topple?.[0] ?? 0) * 5 * rand(), 3 + rand() * (5 + weight * 4), Math.sin(a) * out + (topple?.[1] ?? 0) * 5 * rand(),
          0.22 + rand() * rand() * (0.55 + weight * 0.35));
      }
      ctx.fx?.sparks?.(piece.x + 0.5, piece.base + 1.5, piece.z + 0.5, 10 + weight * 14, { speed: 9 + weight * 3, size: 1.1, life: 0.7 });
    }
    // Felt from the nearest point of the piece, not from its centre.
    const at = eye();
    if (at) {
      const gap = Math.hypot(Math.max(x0 - at.x, 0, at.x - x1), Math.max(y0 - at.y, 0, at.y - y1), Math.max(z0 - at.z, 0, at.z - z1));
      const near = 1 - gap / look.reach;
      if (near > 0) {
        const trauma = look.shake * near * near;
        if (ctx.fx?.shake) ctx.fx.shake(trauma);
        else ctx.cameraShake?.add(trauma);
      }
    }
  }

  function report(entry) {
    const key = entry[1];
    let stage = Math.floor(entry[2]);
    const fire = clamp(Math.floor(entry[3]) || 0, 0, 3);
    const x = entry[4], y = entry[5], z = entry[6];
    if (typeof key !== 'string' || !(stage >= 1) || ![x, y, z].every(Number.isFinite)) return;
    stage = Math.min(stage, 3);
    const settling = settleUntil === null || clock < settleUntil;
    let piece = pieces.get(key);
    if (piece && piece.out < Infinity) { pieces.delete(key); piece = null; }
    let fresh;
    if (!piece) {
      if (pieces.size >= caps.pieces) return;
      fresh = !settling;
      piece = {
        key, hash: hashString(key), temper: temperOf(hashString(key)), stage, fire, x, y, z, heat: fresh ? Math.max(0, fire - 1) : fire,
        ignite: fresh ? clock + 0.35 : clock - 1000, smokeFrom: fresh ? clock + 0.6 : clock - 1000, out: Infinity,
        seen: clock, spots: null, size: 1, radius: 4, base: y, puffs: 0, dist: 0, probes: [],
      };
      pieces.set(key, piece);
      dirty = true;
    } else {
      // A lower stage than we know is a new match on the same map.
      fresh = stage > piece.stage || (stage < piece.stage && !settling);
      if (piece.fire !== fire || piece.stage !== stage || piece.x !== x || piece.y !== y || piece.z !== z) dirty = true;
      if (piece.fire === 0 && fire > 0) piece.ignite = clock + 0.35;
      if (piece.x !== x || piece.y !== y || piece.z !== z) piece.spots = null;
      Object.assign(piece, { stage, fire, x, y, z, seen: clock });
    }
    if (fresh) {
      // Several pieces often go at once (a wave starts, a line falls): let them go off in sequence.
      bursts.push({ key, stage, at: clock + Math.min(2.4, bursts.length * 0.22) });
      if (bursts.length > 48) bursts.shift();
    }
    // The voxels change over the next seconds: look for the new surface a few times.
    // Resends arrive together, so the routine look is spread over the pieces.
    if (fresh || !piece.probes.length) piece.probes = fresh ? [clock + 0.6, clock + 2.2, clock + 5.5] : [clock + 0.8 + (piece.hash % 997) / 997 * 3.6];
  }

  function clearPieces() {
    for (const piece of pieces.values()) if (piece.out === Infinity) { piece.out = clock + 2.5; dirty = true; }
    bursts.length = 0;
  }

  function observe(state) {
    if (!state) return;
    const wave = state.wave || 0;
    if (settleUntil === null) {
      // Joining a match that is already running: the first resends describe old damage.
      settleUntil = wave > 1 || (wave === 1 && state.phase === 'assault') ? clock + SETTLE_S : clock;
    } else if (wave < lastWave && wave <= 1) clearPieces();
    lastWave = wave;
    phase = state.phase ?? null;
  }

  /** The fires that deserve a lamp, best first; looked up a few times a second. */
  const ranked = [];
  let rankAt = 0;
  function rank() {
    ranked.length = 0;
    if (!eye()) return;
    for (const piece of pieces.values()) {
      if (piece.heat < 0.3 || piece.out < Infinity) continue;
      const d = distanceTo(piece.x, piece.y, piece.z);
      if (d >= LIGHT_RANGE) continue;
      piece.score = piece.heat * (0.3 + piece.temper.glow) / (1 + (d / 45) ** 2) * (slotOf(piece) ? 1.25 : 1);
      let i = ranked.length;
      while (i > 0 && ranked[i - 1].score < piece.score) i--;
      if (i >= lights.length) continue;
      ranked.splice(i, 0, piece);
      if (ranked.length > lights.length) ranked.length = lights.length;
    }
  }
  function slotOf(piece) {
    for (let i = 0; i < lights.length; i++) if (lights[i].piece === piece) return lights[i];
    return null;
  }

  function updateLights(dt, reduced) {
    if (!lights.length) return;
    if (clock >= rankAt) { rankAt = clock + 0.2; rank(); }
    for (let i = 0; i < lights.length; i++) {
      const slot = lights[i];
      if (!slot.piece || ranked.includes(slot.piece)) continue;
      // Fade out before the lamp moves to another fire.
      slot.level = Math.max(0, slot.level - dt * 3);
      if (slot.level <= 0) slot.piece = null;
    }
    for (let i = 0; i < ranked.length; i++) {
      if (slotOf(ranked[i])) continue;
      const slot = slotOf(null);
      if (!slot) break;
      slot.piece = ranked[i]; slot.level = 0;
    }
    const t = time.value, amp = reduced ? 0.25 : 1;
    for (let i = 0; i < lights.length; i++) {
      const slot = lights[i], lamp = slot.lamp, piece = slot.piece;
      if (!piece) { lamp.intensity = 0; continue; }
      if (ranked.includes(piece)) slot.level = Math.min(1, slot.level + dt * 2);
      const seed = (piece.hash % 1000) / 100;
      const wobble = 1 + amp * (0.2 * Math.sin(t * 6.1 + seed) + 0.13 * Math.sin(t * 13.7 + seed * 2.3) + 0.07 * Math.sin(t * 29.3 + seed * 4.1));
      lamp.position.set(piece.x + 0.5, piece.base + 2.2 + piece.heat * 0.7, piece.z + 0.5);
      lamp.distance = 16 + piece.heat * 8 + piece.radius;
      lamp.intensity = (28 + piece.heat * 34 * (0.35 + 0.65 * piece.temper.glow)) * slot.level * wobble;
    }
  }

  return {
    /** Resolves once the authored boxes are known (or could not be loaded). */
    loaded,
    update(dt, frame) {
      if (disposed) return;
      const step = clamp(Number(dt) || 0, 0, 0.1);
      clock += step;
      time.value = clock;
      nearness.value = byLoad(1, 1, 1.6, 2.4);
      observe(frame?.state ?? ctx.state);
      const reduced = displaySettings().reducedMotion === true;
      flicker.value = reduced ? 0.25 : 1;
      const sceneFog = ctx.scene?.fog?.color;
      if (sceneFog) {
        fog.value.copy(sceneFog);
        light.value = clamp((sceneFog.r * 0.3 + sceneFog.g * 0.55 + sceneFog.b * 0.15) * 3.2, 0.3, 1);
      }

      if (bursts.length) {
        for (let i = bursts.length - 1; i >= 0; i--) {
          if (bursts[i].at > clock) continue;
          const [{ key, stage }] = bursts.splice(i, 1);
          const piece = pieces.get(key);
          if (piece) burst(piece, stage);
        }
      }

      const running = phase === 'build' || phase === 'assault';
      for (const [key, piece] of pieces) {
        if (piece.out < Infinity) {
          if (clock > piece.out + SMOKE_FADE_S) { pieces.delete(key); dirty = true; }
          continue;
        }
        if (!running) piece.seen += step;
        else if (clock - piece.seen > STALE_S) { piece.out = clock + 2.5; dirty = true; continue; }
        if (piece.heat !== piece.fire) {
          const d = piece.fire - piece.heat;
          piece.heat = Math.abs(d) < 0.01 ? piece.fire : piece.heat + d * (1 - Math.exp(-step * 1.6));
          dirty = true;
        }
        if (piece.probes.length && piece.probes[0] <= clock) {
          piece.probes.shift();
          piece.spots = null;
          dirty = true;
        }
      }
      if (pieces.size && clock >= sortAt) { sortAt = clock + (tight ? 1.5 : 5); dirty = true; }
      if (load.level !== drawnLevel) dirty = true;
      if (dirty) rebuild();

      if (dustNew) {
        dust.geometry.instanceCount = dustUsed;
        dust.mesh.visible = true;
        const fresh = Math.min(dustNew, dust.capacity), start = (dustNext - fresh + dust.capacity) % dust.capacity;
        for (const attribute of dust.attributes) uploadRing(attribute, start, fresh);
        dustNew = 0;
      } else if (dustUsed && clock > dustLive) {
        dust.geometry.instanceCount = dustUsed = dustNext = 0;
        dust.mesh.visible = false;
      }
      debris.update(step);
      updateLights(step, reduced);
    },
    onEvent(entry) {
      if (disposed || entry[0] !== 'war') return;
      report(entry);
    },
    onState(state) {
      if (!disposed) observe(state);
    },
    /** Live counts, for captures and tests. */
    stats() {
      return {
        pieces: pieces.size, bursts: bursts.length,
        flames: flames.geometry.instanceCount, puffs: smoke.geometry.instanceCount, embers: embers.geometry.instanceCount,
        dust: dust.geometry.instanceCount, debris: debris.mesh.count, lights: lights.length,
        draws: layers.reduce((n, l) => n + (l.geometry.instanceCount ? 1 : 0), debris.mesh.count ? 1 : 0),
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const layer of layers) layer.dispose();
      debris.dispose();
      for (const { lamp } of lights) { lamp.parent?.remove(lamp); lamp.dispose(); }
      lights.length = 0;
      pieces.clear();
      bursts.length = 0;
      group.parent?.remove(group);
    },
  };
}
