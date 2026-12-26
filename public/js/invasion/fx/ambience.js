/**
 * Far-field battle life for Invasion: flak and tracer arcs on the horizon, Choir dropships crossing the far sky
 * toward the front, drop pods raining down far behind it, artillery behind the Forge (+X), stray shells and burning
 * scrap coming down beside the lanes, and embers and ash drifting near the front, heavier with every wave. Presentation only; nothing here touches gameplay. See the MODULES note in ../index.js.
 *
 * Four draw calls, all pooled:
 *   bursts   instanced billboards: flak, gun flashes, exploding dropships, smoke puffs (premultiplied: light + smoke)
 *   tracers  instanced streaks on ballistic arcs, integrated in the vertex shader from the birth time
 *   ships    one InstancedMesh of a low-poly Choir dropship
 *   motes    embers and ash, one Points cloud that wraps around the camera
 * Births may lie in the future, so a salvo or a burst of fire is written once and plays out on the GPU. Dead slots
 * collapse in the vertex shader: every program compiles on the first frame and the draw count never changes.
 * Far effects use their own haze instead of the scene fog, which would swallow everything past a kilometre.
 */
import * as THREE from '../../vendor/three.module.js';
import { displaySettings } from '../../ui/display-settings.js';
import { byLoad } from '../../engine/load-level.js';
import { uploadRing } from '../../weapons/instancing.js';

export const AMBIENCE_POOLS = Object.freeze({
  low: Object.freeze({ bursts: 160, tracers: 200, ships: 7, motes: 360 }),
  medium: Object.freeze({ bursts: 288, tracers: 400, ships: 11, motes: 900 }),
  high: Object.freeze({ bursts: 400, tracers: 560, ships: 14, motes: 1500 }),
  ultra: Object.freeze({ bursts: 480, tracers: 640, ships: 14, motes: 2000 }),
});

const FLAK = 0, FLASH = 1, KILL = 2, PUFF = 3;
const DEFENDER = 0, CHOIR = 1, SHELL = 2;
const WIND = [-2.4, 0.4, 0.7];

const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a, b, k) => a + (b - a) * k;
const smooth = (a, b, v) => { const k = clamp01((v - a) / (b - a)); return k * k * (3 - 2 * k); };

/** How busy the front is, 0..1, from the authoritative match state. */
export function battleIntensity(state) {
  if (!state) return 0.15;
  const w = clamp01((state.wave || 0) / (state.waves || 12));
  switch (state.phase) {
    case 'victory': return 0.05;
    case 'defeat': return 0.8;
    case 'assault': return state.boss ? 1 : 0.42 + 0.53 * w;
    default: return 0.16 + 0.32 * w;
  }
}

/** Share of the ember and ash field that is visible: grows with the waves and toward the front (+X). */
export function moteDensity(state, cameraX, frontX) {
  if (!state) return 0;
  const w = clamp01((state.wave || 0) / (state.waves || 12));
  const phase = state.phase === 'victory' ? 0.25 : state.phase === 'build' ? 0.7 : 1;
  const near = 0.15 + 0.85 * smooth(-380, -60, cameraX - frontX);
  return (0.14 + 0.86 * Math.pow(w, 0.8)) * phase * near;
}

// ---------------------------------------------------------------------------------------------------- shaders

const COMMON = /* glsl */ `
float farFade( float d ) { return 1.0 - smoothstep( 2500.0, 3300.0, d ); }`;

const BURST_VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec4 iData; // birth, life, size, kind
attribute vec4 iVel;  // drift xyz, seed
uniform float uTime;
uniform vec3 uWind;
varying vec2 vUv;
varying vec4 vInfo;   // age, age / life, kind, seed
varying float vDist;
void main() {
  float t = uTime - iData.x;
  float k = t / max( iData.y, 0.001 );
  if ( t < 0.0 || k >= 1.0 || iData.y <= 0.0 ) { gl_Position = vec4( 0.0, 0.0, 2.0, 1.0 ); return; }
  float kind = iData.w;
  vec3 p = iPos + iVel.xyz * ( 1.0 - exp( -t * 1.1 ) ) / 1.1;
  float grow = 1.0;
  vec2 squash = vec2( 1.0 );
  float spin = iVel.w * 6.2832;
  if ( kind < 0.5 ) {
    grow = 0.35 + 0.65 * ( 1.0 - exp( -t * 4.0 ) ) + t * 0.07;
    p += uWind * t;
  } else if ( kind < 1.5 ) {
    grow = 0.75 + 0.25 * k;
    squash = vec2( 1.0, 0.62 );
    spin = 0.0;
  } else if ( kind < 2.5 ) {
    grow = 0.4 + 0.9 * ( 1.0 - exp( -t * 2.2 ) ) + t * 0.05;
    p += uWind * t;
  } else {
    grow = 0.45 + 1.2 * k;
    p += uWind * t + vec3( 0.0, 2.5 * t, 0.0 );
  }
  vec4 mv = viewMatrix * vec4( p, 1.0 );
  float dist = length( mv.xyz );
  float r = max( iData.z * grow, dist * 0.0018 );
  vec2 c = position.xy;
  mv.xy += mat2( cos( spin ), sin( spin ), -sin( spin ), cos( spin ) ) * c * r * squash;
  vUv = c;
  vInfo = vec4( t, k, kind, iVel.w );
  vDist = dist;
  gl_Position = projectionMatrix * mv;
}`;

const BURST_FRAG = /* glsl */ `
uniform vec3 uFog;
uniform float uFlash;
varying vec2 vUv;
varying vec4 vInfo;
varying float vDist;
${COMMON}
float hash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float noise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( hash( i ), hash( i + vec2( 1.0, 0.0 ) ), f.x ),
              mix( hash( i + vec2( 0.0, 1.0 ) ), hash( i + vec2( 1.0 ) ), f.x ), f.y );
}
void main() {
  float r2 = dot( vUv, vUv );
  if ( r2 >= 1.0 ) discard;
  float r = sqrt( r2 );
  float t = vInfo.x, k = vInfo.y, kind = vInfo.z, seed = vInfo.w;
  float edge = 1.0 - smoothstep( 0.7, 1.0, r );
  vec3 emit = vec3( 0.0 );
  float smoke = 0.0;
  vec3 smokeCol = vec3( 0.0 );
  if ( kind > 0.5 && kind < 1.5 ) {
    float env = exp( -t * 7.0 ) + 0.35 * exp( -t * 2.2 );
    emit = vec3( 1.0, 0.43, 0.13 ) * ( exp( -r2 * 3.0 ) * 0.7 + exp( -r2 * 18.0 ) * 2.3 ) * env * uFlash * edge;
  } else {
    float n = noise( vUv * 2.6 + seed * 19.0 ) * 0.62 + noise( vUv * 5.7 + seed * 7.0 ) * 0.38;
    float body = ( 1.0 - smoothstep( 0.22, 0.95, r + ( n - 0.5 ) * 0.75 ) ) * edge;
    smokeCol = mix( vec3( 0.028, 0.024, 0.024 ), vec3( 0.105, 0.09, 0.085 ), n );
    if ( kind < 0.5 ) {
      smoke = body * 0.78 * pow( 1.0 - k, 1.3 ) * smoothstep( 0.02, 0.12, t );
      float flash = exp( -t * 14.0 );
      emit = vec3( 1.0, 0.5, 0.15 ) * ( ( exp( -r2 * 5.0 ) * 3.0 + exp( -r2 * 30.0 ) * 7.0 ) * flash
        + exp( -r2 * 6.0 ) * exp( -t * 3.2 ) * 0.8 * body ) * uFlash;
    } else if ( kind < 2.5 ) {
      smoke = body * 0.85 * pow( 1.0 - k, 1.2 ) * smoothstep( 0.05, 0.3, t );
      emit = vec3( 1.0, 0.4, 0.09 ) * ( exp( -t * 2.6 ) * exp( -r2 * 4.0 ) * 5.0 + exp( -t * 8.0 ) * exp( -r2 * 1.6 ) * 2.2 ) * uFlash * edge;
    } else {
      smoke = body * 0.6 * smoothstep( 0.0, 0.08, k ) * pow( 1.0 - k, 1.5 );
      emit = vec3( 1.0, 0.38, 0.09 ) * exp( -t * 4.0 ) * exp( -r2 * 8.0 ) * 2.4 * uFlash;
    }
  }
  float fade = farFade( vDist );
  smokeCol = mix( smokeCol, uFog, ( 1.0 - exp( -vDist / 1500.0 ) ) * 0.68 );
  smoke *= fade;
  emit *= exp( -vDist / 2600.0 ) * fade;
  gl_FragColor = vec4( emit + smokeCol * smoke, smoke );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const TRACER_VERT = /* glsl */ `
attribute vec4 iStart; // origin xyz, birth
attribute vec4 iVel;   // velocity xyz, life
attribute vec4 iInfo;  // gravity, tail seconds, kind, min width
uniform float uTime;
varying vec2 vUv;
varying vec3 vColor;
varying float vAlpha;
${COMMON}
vec3 pathAt( float s ) { return iStart.xyz + iVel.xyz * s - vec3( 0.0, 0.5 * iInfo.x * s * s, 0.0 ); }
void main() {
  float t = uTime - iStart.w;
  float life = iVel.w;
  if ( t < 0.0 || t >= life || life <= 0.0 ) { gl_Position = vec4( 0.0, 0.0, 2.0, 1.0 ); return; }
  vec3 head = ( viewMatrix * vec4( pathAt( t ), 1.0 ) ).xyz;
  vec3 tail = ( viewMatrix * vec4( pathAt( max( 0.0, t - iInfo.y ) ), 1.0 ) ).xyz;
  vec3 mid = mix( tail, head, position.x );
  vec3 side = cross( head - tail, mid );
  float sl = length( side );
  side = sl > 1e-5 ? side / sl : vec3( 0.0, 1.0, 0.0 );
  float dist = length( mid );
  float w = max( iInfo.w, dist * 0.0015 );
  vUv = position.xy;
  vColor = iInfo.z < 0.5 ? vec3( 1.0, 0.24, 0.06 ) : iInfo.z < 1.5 ? vec3( 1.0, 0.6, 0.14 ) : vec3( 1.0, 0.76, 0.42 );
  vAlpha = smoothstep( 0.0, 0.08, t ) * ( 1.0 - smoothstep( 0.72, 1.0, t / life ) ) * exp( -dist / 2600.0 ) * farFade( dist );
  gl_Position = projectionMatrix * vec4( mid + side * position.y * w, 1.0 );
}`;

const TRACER_FRAG = /* glsl */ `
uniform float uFlash;
varying vec2 vUv;
varying vec3 vColor;
varying float vAlpha;
void main() {
  float g = 1.0 - vUv.y * vUv.y;
  float a = vAlpha * g * g * ( 0.12 + 0.88 * vUv.x * vUv.x ) * mix( 0.7, 1.0, uFlash );
  float core = pow( vUv.x, 6.0 ) * 1.4;
  gl_FragColor = vec4( ( vColor * 3.4 + vec3( core ) ) * a, 0.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const SHIP_VERT = /* glsl */ `
attribute vec3 tint;
attribute float glow;
attribute float iFade;
varying vec3 vNormalW;
varying vec3 vTint;
varying float vGlow;
varying float vFade;
varying float vDist;
void main() {
  mat4 m = modelMatrix;
  #ifdef USE_INSTANCING
    m = modelMatrix * instanceMatrix;
  #endif
  vec4 mv = viewMatrix * m * vec4( position, 1.0 );
  vNormalW = mat3( m ) * normal;
  vTint = tint;
  vGlow = glow;
  vFade = iFade;
  vDist = length( mv.xyz );
  gl_Position = iFade <= 0.0 ? vec4( 0.0, 0.0, 2.0, 1.0 ) : projectionMatrix * mv;
}`;

const SHIP_FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uSun;
uniform vec3 uSky;
uniform vec3 uGround;
uniform vec3 uFog;
varying vec3 vNormalW;
varying vec3 vTint;
varying float vGlow;
varying float vFade;
varying float vDist;
void main() {
  if ( vFade < 0.999 ) {
    float dither = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
    if ( dither >= vFade ) discard;
  }
  vec3 n = normalize( vNormalW ) * ( gl_FrontFacing ? 1.0 : -1.0 );
  vec3 lit = vTint * ( mix( uGround, uSky, n.y * 0.5 + 0.5 ) + uSun * max( dot( n, uSunDir ), 0.0 ) );
  float pulse = 0.82 + 0.18 * sin( uTime * 7.0 + vDist * 0.02 );
  vec3 col = mix( lit, vTint * 4.5 * pulse, vGlow );
  float haze = ( 1.0 - exp( -vDist / 1250.0 ) ) * 0.74 * ( 1.0 - vGlow * 0.65 );
  col = mix( col, uFog, max( haze, smoothstep( 2500.0, 3300.0, vDist ) ) );
  gl_FragColor = vec4( col, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const MOTE_VERT = /* glsl */ `
attribute float seed;
uniform float uTime;
uniform float uDensity;
uniform float uViewH;
uniform float uFloor;
uniform highp sampler3D voxelLightMap;
uniform vec3 voxelLightSize;
varying float vAlpha;
varying float vAsh;
varying float vSpin;
varying float vDist;
void main() {
  float gate = smoothstep( seed, seed + 0.04, uDensity * 1.04 );
  if ( gate <= 0.0 ) { gl_Position = vec4( 0.0, 0.0, 2.0, 1.0 ); gl_PointSize = 1.0; return; }
  float ash = step( 0.45, fract( seed * 5.31 ) );
  vec3 box = vec3( 64.0, 28.0, 64.0 );
  float pace = 0.6 + 0.8 * fract( seed * 7.13 );
  vec3 p = position * box + mix( vec3( -1.7, 1.05, 0.45 ), vec3( -1.25, -0.42, 0.3 ), ash ) * uTime * pace;
  float w = uTime * ( 0.45 + 0.5 * fract( seed * 3.7 ) ) + seed * 61.0;
  p += 0.75 * vec3( sin( w * 1.3 + position.y * 9.0 ), 0.4 * sin( w * 0.9 + position.x * 7.0 ), cos( w * 1.1 + position.z * 8.0 ) );
  vec3 halfBox = box * 0.5;
  vec3 rel = mod( p - cameraPosition + halfBox, box ) - halfBox;
  vec3 world = cameraPosition + rel;
  vec3 e = abs( rel ) / halfBox;
  float alpha = gate * ( 1.0 - smoothstep( 0.72, 1.0, max( max( e.x, e.y ), e.z ) ) );
  float h = world.y - uFloor;
  alpha *= smoothstep( -3.0, 0.5, h ) * ( 1.0 - smoothstep( 32.0, 60.0, h ) );
  // Ash stays out of covered cells; embers only dim there.
  vec3 lp = world / voxelLightSize;
  float sky = texture( voxelLightMap, lp ).r;
  float outside = step( 1.0, lp.y ) + step( lp.x, 0.0 ) + step( 1.0, lp.x ) + step( lp.z, 0.0 ) + step( 1.0, lp.z );
  sky = mix( sky, 1.0, min( outside, 1.0 ) );
  alpha *= mix( mix( 0.35, 1.0, smoothstep( 0.35, 0.85, sky ) ), smoothstep( 0.45, 0.9, sky ), ash );
  vec4 mv = viewMatrix * vec4( world, 1.0 );
  float dist = max( -mv.z, 0.05 );
  alpha *= smoothstep( 0.5, 1.8, dist );
  float size = mix( 0.062, 0.105, ash ) * ( 0.7 + 0.6 * fract( seed * 13.7 ) );
  float px = size * uViewH * projectionMatrix[1][1] * 0.5 / dist;
  alpha *= min( 1.0, px * px / 2.25 );
  gl_PointSize = clamp( px, 1.5, 42.0 );
  float flicker = 0.62 + 0.38 * sin( w * 7.0 + seed * 100.0 );
  vAlpha = alpha * mix( flicker, 0.62, ash );
  vAsh = ash;
  vSpin = w * 1.7;
  vDist = dist;
  gl_Position = projectionMatrix * mv;
}`;

const MOTE_FRAG = /* glsl */ `
uniform vec3 uFog;
varying float vAlpha;
varying float vAsh;
varying float vSpin;
varying float vDist;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float shape;
  if ( vAsh > 0.5 ) {
    // A tumbling flake: a rotated ellipse that narrows as it turns edge on.
    float s = sin( vSpin ), k = cos( vSpin );
    vec2 q = mat2( k, s, -s, k ) * c;
    q.y /= 0.35 + 0.65 * abs( sin( vSpin * 0.7 ) );
    shape = 1.0 - smoothstep( 0.28, 0.48, length( q ) );
  } else {
    float r = length( c );
    shape = ( 1.0 - smoothstep( 0.08, 0.5, r ) ) * ( 0.55 + 1.6 * exp( -r * r * 60.0 ) );
  }
  float a = vAlpha * shape;
  if ( a < 0.003 ) discard;
  float fog = 1.0 - exp( -vDist * vDist * 0.0002 );
  vec3 ashCol = mix( vec3( 0.17, 0.155, 0.15 ), uFog, fog * 0.6 );
  gl_FragColor = mix( vec4( vec3( 3.4, 1.15, 0.24 ) * a, 0.0 ), vec4( ashCol * a, a ), vAsh );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function premultiplied(options) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    ...options,
  });
}

// --------------------------------------------------------------------------------------------------- dropship

const BONE = '#d8cfbb', STEEL = '#2e2f34', BRASS = '#8a6a34', AMBER = '#ffa024', CORE = '#ff5a10';

/** The far dropship, model space nose -Z, about 40 m: arched ceramic hull, organ pipes, a bell under the belly. */
function dropshipGeometry() {
  const position = [], normal = [], tint = [], glow = [];
  const color = new THREE.Color(), matrix = new THREE.Matrix4(), rotation = new THREE.Euler();
  const part = (source, hex, emit, at, rot = [0, 0, 0], scale = [1, 1, 1]) => {
    const g = source.index ? source.toNonIndexed() : source;
    if (g !== source) source.dispose();
    matrix.compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(rotation.set(...rot)), new THREE.Vector3(...scale));
    g.applyMatrix4(matrix);
    color.set(hex);
    const p = g.getAttribute('position'), n = g.getAttribute('normal');
    for (let i = 0; i < p.count; i++) {
      position.push(p.getX(i), p.getY(i), p.getZ(i));
      normal.push(n.getX(i), n.getY(i), n.getZ(i));
      tint.push(color.r, color.g, color.b);
      glow.push(emit);
    }
    g.dispose();
  };
  const H = Math.PI / 2;
  // Keel and the arched ceramic back.
  part(new THREE.CylinderGeometry(3.6, 3.6, 28, 10), STEEL, 0, [0, 0, 1], [H, 0, 0], [1.25, 1, 0.85]);
  part(new THREE.CylinderGeometry(4.6, 4.9, 23, 12, 1, false, H, Math.PI), BONE, 0, [0, 0.9, 0], [H, 0, 0], [1.3, 1, 1.05]);
  // Nose with the amber sight slit.
  part(new THREE.SphereGeometry(4.4, 12, 8), BONE, 0, [0, 0.3, -13.5], [0, 0, 0], [1.2, 0.85, 1.6]);
  part(new THREE.BoxGeometry(6.4, 0.7, 1.2), AMBER, 1, [0, 1.1, -20.1]);
  // Organ pipes along the spine.
  [5, 7.5, 10, 7.5, 5].forEach((h, i) => {
    part(new THREE.CylinderGeometry(0.75, 0.75, h, 7), BRASS, 0, [(i - 2) * 1.75, 4.6 + h / 2, 6]);
    part(new THREE.CylinderGeometry(0.6, 0.6, 0.3, 7), AMBER, 0.75, [(i - 2) * 1.75, 4.7 + h, 6]);
  });
  // Bell under the belly with a burning core.
  const bell = [[0.2, 0], [2.4, -0.3], [3.2, -2.2], [3.7, -4.6], [5.2, -6.6], [5.6, -7.2]].map(([x, y]) => new THREE.Vector2(x, y));
  part(new THREE.LatheGeometry(bell, 14), BRASS, 0, [0, -2.6, 2]);
  part(new THREE.SphereGeometry(2.1, 10, 6), CORE, 1, [0, -8.4, 2]);
  // Two engine pods on arched struts, rings burning aft.
  for (const side of [-1, 1]) {
    part(new THREE.BoxGeometry(8, 1.3, 5), STEEL, 0, [side * 7.6, 0.8, 4], [0, 0, -side * 0.22]);
    part(new THREE.CylinderGeometry(2.7, 2.3, 15, 10), BONE, 0, [side * 12, -0.4, 5], [H, 0, 0]);
    part(new THREE.CylinderGeometry(2.9, 2.9, 2.2, 10), STEEL, 0, [side * 12, -0.4, 13], [H, 0, 0]);
    part(new THREE.CylinderGeometry(2.3, 2.3, 0.5, 12), AMBER, 1, [side * 12, -0.4, 14.3], [H, 0, 0]);
    part(new THREE.CylinderGeometry(2.1, 0.4, 9, 10, 1, true), AMBER, 0.85, [side * 12, -0.4, 19], [-H, 0, 0]);
    part(new THREE.BoxGeometry(0.6, 6.5, 5.5), BONE, 0, [side * 4.2, 4.6, 15], [0.35, 0, -side * 0.5]);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('tint', new THREE.Float32BufferAttribute(tint, 3));
  geometry.setAttribute('glow', new THREE.Float32BufferAttribute(glow, 1));
  return geometry;
}

// ----------------------------------------------------------------------------------------------------- pools

function quadGeometry(corners, capacity, attributes) {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(corners, 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  for (const [name, size] of attributes) {
    const attribute = new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size);
    attribute.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(name, attribute);
  }
  geometry.instanceCount = capacity;
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  return geometry;
}

/** Ring buffer over the instance attributes of a pooled quad mesh. `take(until)` is the next slot, in use until that time. */
function ringPool(mesh, names) {
  const { geometry } = mesh;
  const attributes = names.map(name => geometry.getAttribute(name));
  const capacity = geometry.instanceCount;
  let next = 0, fresh = 0, busyUntil = 0;
  return {
    take(until) {
      const slot = next;
      next = (next + 1) % capacity;
      fresh++;
      if (until > busyUntil) busyUntil = until;
      return slot;
    },
    flush(clock) {
      mesh.visible = clock <= busyUntil;
      if (!fresh) return;
      const start = (next - Math.min(fresh, capacity) + capacity) % capacity;
      for (const attribute of attributes) uploadRing(attribute, start, fresh);
      fresh = 0;
    },
  };
}

// ---------------------------------------------------------------------------------------------------- module

export function create(ctx) {
  const tier = ctx.worldview?.graphics?.tier;
  const pool = AMBIENCE_POOLS[tier] ?? AMBIENCE_POOLS.medium;
  const palette = ctx.worldview?.palette ?? {};
  const rand = Math.random;
  const between = (a, b) => a + (b - a) * rand();

  const group = new THREE.Group();
  group.name = 'invasion-ambience';
  ctx.root?.add(group);

  const time = { value: 0 };
  const fog = { value: new THREE.Color(palette.fog ?? '#9a6c5c') };
  const flash = { value: 1 };

  const burstGeometry = quadGeometry([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], pool.bursts, [['iPos', 3], ['iData', 4], ['iVel', 4]]);
  const burstMaterial = premultiplied({
    uniforms: { uTime: time, uFog: fog, uFlash: flash, uWind: { value: new THREE.Vector3(...WIND) } },
    vertexShader: BURST_VERT, fragmentShader: BURST_FRAG,
  });
  burstMaterial.name = 'invasion-ambience-bursts';
  const bursts = new THREE.Mesh(burstGeometry, burstMaterial);
  bursts.renderOrder = 2;
  const burstPool = ringPool(bursts, ['iPos', 'iData', 'iVel']);
  const { iPos: burstPos, iData: burstData, iVel: burstVel } = burstGeometry.attributes;
  const burst = (kind, x, y, z, birth, life, size, vx = 0, vy = 0, vz = 0) => {
    const slot = burstPool.take(birth + life);
    burstPos.setXYZ(slot, x, y, z);
    burstData.setXYZW(slot, birth, life, size, kind);
    burstVel.setXYZW(slot, vx, vy, vz, rand());
  };

  const tracerGeometry = quadGeometry([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], pool.tracers, [['iStart', 4], ['iVel', 4], ['iInfo', 4]]);
  const tracerMaterial = premultiplied({
    uniforms: { uTime: time, uFlash: flash },
    vertexShader: TRACER_VERT, fragmentShader: TRACER_FRAG, side: THREE.DoubleSide, forceSinglePass: true,
  });
  tracerMaterial.name = 'invasion-ambience-tracers';
  const tracers = new THREE.Mesh(tracerGeometry, tracerMaterial);
  tracers.renderOrder = 3;
  const tracerPool = ringPool(tracers, ['iStart', 'iVel', 'iInfo']);
  const { iStart: tracerStart, iVel: tracerVel, iInfo: tracerInfo } = tracerGeometry.attributes;
  const tracer = (kind, x, y, z, birth, vx, vy, vz, life, gravity, tail, width) => {
    const slot = tracerPool.take(birth + life + 1);
    tracerStart.setXYZW(slot, x, y, z, birth);
    tracerVel.setXYZW(slot, vx, vy, vz, life);
    tracerInfo.setXYZW(slot, gravity, tail, kind, width);
  };

  // Near effects of other modules (fx/incoming.js, fx/router.js flak tracers) go through the same pools and clock.
  ctx.far = { burst, tracer, get clock() { return time.value; }, FLAK, FLASH, KILL, PUFF, DEFENDER, CHOIR, SHELL };

  const shipGeometry = dropshipGeometry();
  const shipFade = new THREE.InstancedBufferAttribute(new Float32Array(pool.ships), 1);
  shipFade.setUsage(THREE.DynamicDrawUsage);
  shipGeometry.setAttribute('iFade', shipFade);
  const shipMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uTime: time, uFog: fog,
      uSunDir: { value: ctx.worldview?.sunDir?.clone?.() ?? new THREE.Vector3(-0.8, 0.5, 0.3).normalize() },
      uSun: { value: new THREE.Color(palette.sun ?? '#ffab6c').multiplyScalar(1.15) },
      uSky: { value: new THREE.Color(palette.skyLight ?? '#9288b4') },
      uGround: { value: new THREE.Color(palette.groundLight ?? '#70473a') },
    },
    vertexShader: SHIP_VERT, fragmentShader: SHIP_FRAG, side: THREE.DoubleSide, fog: false,
  });
  shipMaterial.name = 'invasion-ambience-dropships';
  const shipMesh = new THREE.InstancedMesh(shipGeometry, shipMaterial, pool.ships);
  shipMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  const moteGeometry = new THREE.BufferGeometry();
  {
    const points = new Float32Array(pool.motes * 3), seeds = new Float32Array(pool.motes);
    for (let i = 0; i < pool.motes; i++) {
      points[i * 3] = rand(); points[i * 3 + 1] = rand(); points[i * 3 + 2] = rand();
      seeds[i] = (i + rand()) / pool.motes; // even spread: the density gate reveals them one by one
    }
    moteGeometry.setAttribute('position', new THREE.BufferAttribute(points, 3));
    moteGeometry.setAttribute('seed', new THREE.BufferAttribute(seeds, 1));
    moteGeometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  }
  const light = ctx.worldview?.lightUniforms;
  const fallbackLight = light?.voxelLightMap ? null : new THREE.Data3DTexture(new Uint8Array([255, 255, 0, 0]), 1, 1, 1);
  if (fallbackLight) fallbackLight.needsUpdate = true;
  const moteClock = { value: 0 };
  const moteMaterial = premultiplied({
    uniforms: {
      uTime: moteClock, uFog: fog, uDensity: { value: 0 }, uViewH: { value: 800 }, uFloor: { value: 28 },
      // Shared by reference: the voxel light volume binds its texture after the world bakes.
      voxelLightMap: light?.voxelLightMap ?? { value: fallbackLight },
      voxelLightSize: light?.voxelLightSize ?? { value: new THREE.Vector3(1, 1, 1) },
    },
    vertexShader: MOTE_VERT, fragmentShader: MOTE_FRAG,
  });
  moteMaterial.name = 'invasion-ambience-motes';
  const motes = new THREE.Points(moteGeometry, moteMaterial);
  motes.renderOrder = 5;
  const drawSize = new THREE.Vector2();
  motes.onBeforeRender = (renderer) => {
    const target = renderer.getRenderTarget();
    moteMaterial.uniforms.uViewH.value = target ? target.height : renderer.getDrawingBufferSize(drawSize).y;
  };

  for (const object of [bursts, tracers, shipMesh, motes]) {
    object.frustumCulled = false;
    object.matrixAutoUpdate = false;
    object.userData.noShadow = true;
    group.add(object);
  }

  // ------------------------------------------------------------------------------------------ battle director
  let clock = 0;
  let intensity = 0.15, boost = 0, density = 0;
  let nextFlak = 1.2, nextFire = 0.6, nextSalvo = 2.2, nextShips = 1.5, nextPods = 6, nextStray = 3;
  let phase = null;
  let disposed = false;

  const forge = ctx.mapMeta?.invasion?.forge ?? { x0: 882, x1: 1024 };
  const east = Number.isFinite(forge.x1) ? forge.x1 : 1024;
  const depth = 320;
  let front = { x: 800, y: 31 };
  const readFront = (state) => {
    const lines = ctx.mapMeta?.invasion?.lines;
    const post = Array.isArray(lines) ? (lines.find(l => l.n === state?.front) ?? lines[0])?.post : null;
    if (post && Number.isFinite(post.x)) front = post;
  };

  const ships = Array.from({ length: pool.ships }, () => ({ active: false }));
  const dummy = new THREE.Object3D();
  dummy.rotation.order = 'YXZ';
  for (let i = 0; i < pool.ships; i++) shipMesh.setMatrixAt(i, dummy.matrix);

  /** Where a ship will be `ahead` seconds from now (for flak and tracers that lead it). */
  const shipAt = (ship, ahead) => {
    const t = clock + ahead - ship.born;
    return [ship.x + ship.vx * t, ship.y + ship.vy * t, ship.z + ship.vz * t];
  };
  const pickShip = () => {
    let found = null, seen = 0;
    for (const ship of ships) {
      if (!ship.active || ship.doomed || clock - ship.born < 3 || ship.life - (clock - ship.born) < 6) continue;
      if (rand() * ++seen < 1) found = ship;
    }
    return found;
  };

  function launchShips(route = null, head = 0) {
    route ??= rand() < 0.4 ? 'north' : rand() < 0.66 ? 'south' : 'forge';
    let from, to;
    if (route === 'forge') {
      from = [between(1850, 2150), between(300, 400), between(20, 300)];
      to = [Math.max(front.x + 280, 1090), between(125, 175), between(-60, depth + 60)];
    } else {
      const s = route === 'north' ? -1 : 1, edge = s < 0 ? 0 : depth;
      const off = between(330, 720);
      from = [Math.min(front.x + between(950, 1350), 1980), between(220, 340), edge + s * off];
      to = [front.x - between(150, 520), between(160, 225), edge + s * (off - between(40, 170))];
    }
    const speed = between(42, 60);
    const length = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
    const life = length / speed;
    const v = [(to[0] - from[0]) / life, (to[1] - from[1]) / life, (to[2] - from[2]) / life];
    const count = 1 + Math.floor(rand() * (1.6 + 2.2 * intensity));
    let launched = 0;
    for (const ship of ships) {
      if (launched >= count) break;
      if (ship.active) continue;
      const wing = launched ? (launched % 2 ? 1 : -1) * Math.ceil(launched / 2) : 0;
      Object.assign(ship, {
        active: true, doomed: false, born: clock - head * life, life,
        x: from[0] + Math.abs(wing) * between(55, 90), y: from[1] + between(-18, 18), z: from[2] + wing * between(50, 85),
        vx: v[0], vy: v[1], vz: v[2], scale: between(1.05, 1.45), bob: between(0, 6.28),
        doomAt: 0, puffAt: 0,
      });
      // Some never make it: the more the front burns, the more often.
      if (!head && rand() < 0.06 + 0.2 * intensity) ship.doomAt = ship.born + life * between(0.3, 0.68);
      launched++;
    }
  }

  function flakCluster() {
    const ship = rand() < 0.55 ? pickShip() : null;
    const lead = between(0.2, 0.9);
    let cx, cy, cz;
    if (ship) [cx, cy, cz] = shipAt(ship, lead);
    else {
      const side = rand();
      if (side < 0.6) [cx, cy, cz] = [between(east + 40, east + 680), between(150, 410), between(-450, depth + 450)];
      else {
        const s = side < 0.8 ? -1 : 1, edge = s < 0 ? 0 : depth;
        [cx, cy, cz] = [front.x + between(-450, 750), between(150, 340), edge + s * between(260, 720)];
      }
    }
    const count = 3 + Math.floor(rand() * (3 + 6 * intensity));
    const spread = between(30, 75);
    for (let i = 0; i < count; i++) {
      const delay = i ? rand() * (0.5 + count * 0.16) : 0, t = lead + delay;
      const [bx, by, bz] = ship ? shipAt(ship, t) : [cx, cy, cz];
      burst(FLAK, bx + between(-spread, spread), by + between(-spread, spread) * 0.55, bz + between(-spread, spread),
        clock + t, between(4.5, 7.5), between(9, 17), between(-6, 6), between(-2, 6), between(-6, 6));
    }
  }

  function fireStream() {
    const side = rand();
    let x, z, kind;
    if (side < 0.5) {
      [x, z] = [between(east + 60, east + 560), between(-260, depth + 260)];
      kind = rand() < 0.65 ? CHOIR : DEFENDER;
    } else {
      const s = side < 0.75 ? -1 : 1, edge = s < 0 ? 0 : depth;
      [x, z] = [front.x + between(-260, 620), edge + s * between(240, 700)];
      kind = rand() < 0.7 ? DEFENDER : CHOIR;
    }
    const y = between(38, 70);
    const gravity = between(40, 70);
    let speed = between(280, 390);
    let azimuth = rand() * Math.PI * 2, elevation = between(0.68, 1.28), life = between(1.7, 2.8);
    const ship = kind === DEFENDER && rand() < 0.75 ? pickShip() : null;
    if (ship) {
      // Lead the ship and lift the barrel by the drop.
      let flight = 1.5;
      let target = shipAt(ship, flight);
      for (let i = 0; i < 3; i++) {
        flight = Math.hypot(target[0] - x, target[1] - y, target[2] - z) / speed;
        target = shipAt(ship, flight);
      }
      if (flight < 3.6) {
        const dx = target[0] - x, dz = target[2] - z, dy = target[1] - y + 0.5 * gravity * flight * flight;
        azimuth = Math.atan2(dz, dx);
        elevation = Math.atan2(dy, Math.hypot(dx, dz));
        speed = Math.hypot(dx, dy, dz) / flight;
        life = flight * 1.12;
      }
    }
    const rounds = Math.round(between(8, 14) + 10 * intensity);
    const spacing = between(0.07, 0.12), sweep = between(-0.011, 0.011), climb = ship ? 0 : between(-0.006, 0.006);
    for (let i = 0; i < rounds; i++) {
      const a = azimuth + sweep * (i - rounds / 2) + between(-0.008, 0.008);
      const e = elevation + climb * (i - rounds / 2) + between(-0.012, 0.012);
      const flat = Math.cos(e) * speed;
      tracer(kind, x, y, z, clock + i * spacing, Math.cos(a) * flat, Math.sin(e) * speed, Math.sin(a) * flat,
        life * between(0.9, 1.05), gravity, 0.13, 0.55);
    }
  }

  function salvo(delay = 0) {
    const x = between(east + 60, east + 470), y = between(42, 75), z = between(-190, depth + 190);
    const count = 2 + Math.floor(rand() * (2 + 4 * intensity));
    for (let i = 0; i < count; i++) {
      const t = clock + delay + (i ? rand() * 1.5 : 0);
      const fx = x + between(-90, 90), fz = z + between(-110, 110);
      burst(FLASH, fx, y, fz, t, between(0.75, 1.25), between(95, 210));
      if (rand() < 0.45) {
        // Outgoing: a slow, high shell arc toward the lines, burning out long before it lands.
        const a = Math.PI + between(-0.55, 0.55), up = between(150, 205), flat = between(55, 100);
        tracer(SHELL, fx, y, fz, t + 0.1, Math.cos(a) * flat, up, Math.sin(a) * flat, between(3.6, 5.6), 34, 0.55, 1.1);
      }
    }
    if (intensity > 0.2 && rand() < 0.7) ctx.app?.conquestSoundscape?.artillery?.([x, y, z]);
  }

  /** Decorative drop pods: a stick of burning streaks into the far country, each ending in a flash and a smoke. */
  function podRain() {
    const side = rand();
    let x, z;
    if (side < 0.5) [x, z] = [between(east + 120, east + 700), between(-320, depth + 320)];
    else {
      const s = side < 0.75 ? -1 : 1, edge = s < 0 ? 0 : depth;
      [x, z] = [front.x + between(60, 700), edge + s * between(260, 640)];
    }
    const count = 3 + Math.floor(rand() * (2 + 4 * intensity));
    for (let i = 0; i < count; i++) {
      const px = x + between(-110, 110), pz = z + between(-110, 110), born = clock + i * between(0.25, 0.6);
      const fall = between(3.4, 4.4), top = between(430, 560), vx = between(-34, -18), vz = between(-8, 8), low = 45;
      tracer(SHELL, px - vx * fall, top, pz - vz * fall, born, vx, (low - top) / fall, vz, fall * 1.02, 0, 0.42, 1.9);
      // The trail hangs in the sky after it.
      for (let k = 0; k < 4; k++) {
        const t = fall * (0.3 + k * 0.17);
        burst(PUFF, px - vx * (fall - t), top + (low - top) * t / fall, pz - vz * (fall - t), born + t, between(4, 6), between(7, 11));
      }
      burst(FLASH, px, low + 4, pz, born + fall, 0.9, between(70, 110));
      burst(KILL, px, low, pz, born + fall, between(5, 7), between(26, 38), 0, 9, 0);
    }
  }

  /** A stray shell, or a burning piece of something shot down, comes to ground beside the fight. */
  function stray(camera) {
    const eye = camera?.position;
    if (!eye) return;
    for (let tries = 0; tries < 6; tries++) {
      const a = between(-1.3, 1.3), r = between(90, 230), x = eye.x + Math.cos(a) * r, z = eye.z + Math.sin(a) * r;
      if (z < 6 || z > depth - 6 || x > east + 200 || laneDistance(x, z) < 26) continue;
      const y = ctx.groundAt ? ctx.groundAt(x, 94, z) : front.y;
      if (!(y > 1 && y < 90)) continue;
      const scrap = rand() < 0.45, fall = scrap ? between(3, 4.2) : 1.1, vx = scrap ? between(-16, -6) : between(-120, -70), vz = between(-12, 12);
      const drop = scrap ? between(26, 34) : between(130, 170), t = clock + 0.05, gravity = scrap ? 9 : 0;
      tracer(SHELL, x - vx * fall, y + drop * fall + 0.5 * gravity * fall * fall, z - vz * fall, t, vx, -drop, vz, fall, gravity, scrap ? 0.5 : 0.2, scrap ? 0.5 : 0.35);
      if (scrap) for (let k = 0; k < 5; k++) {
        const s = fall * (0.35 + k * 0.13), left = fall - s;
        burst(PUFF, x - vx * left, y + drop * left + 0.5 * gravity * (fall * fall - s * s), z - vz * left, t + s, between(2.4, 3.6), between(2.2, 3.6));
      }
      burst(FLASH, x, y + 1.5, z, t + fall, 0.7, scrap ? 14 : 24);
      burst(KILL, x, y + 1.5, z, t + fall, between(4, 6), scrap ? 6 : 10, 0, scrap ? 3 : 7, 0);
      burst(PUFF, x, y + 2, z, t + fall + 0.15, between(4, 6), scrap ? 5 : 9);
      return;
    }
  }

  const laneSegments = (ctx.mapMeta?.invasion?.lines ?? []).flatMap(line => (line.lanes ?? []).flatMap(lane => (lane.points ?? []).slice(1).map((b, i) => [lane.points[i], b])));
  function laneDistance(x, z) {
    let best = Infinity;
    for (const [a, b] of laneSegments) {
      const dx = b[0] - a[0], dz = b[1] - a[1], k = clamp01(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1));
      best = Math.min(best, Math.hypot(x - a[0] - dx * k, z - a[1] - dz * k));
    }
    return best;
  }

  function updateShips() {
    const elapsed = clock;
    let flying = false;
    for (const ship of ships) flying ||= ship.active;
    shipMesh.visible = flying;
    if (!flying) return;
    for (let i = 0; i < ships.length; i++) {
      const ship = ships[i];
      if (!ship.active) { shipFade.array[i] = 0; continue; }
      const t = elapsed - ship.born;
      if (!ship.doomed && ship.doomAt && elapsed >= ship.doomAt) {
        ship.doomed = true;
        ship.doomAt = elapsed;
        burst(FLAK, ...shipAt(ship, 0), elapsed, 5, 26, 0, 4, 0);
      }
      if (t >= ship.life && !ship.doomed) { ship.active = false; shipFade.array[i] = 0; continue; }
      let x = ship.x + ship.vx * t, y = ship.y + ship.vy * t + Math.sin(t * 0.55 + ship.bob) * 2.4, z = ship.z + ship.vz * t;
      let roll = Math.sin(t * 0.37 + ship.bob) * 0.06;
      let pitch = Math.atan2(ship.vy, Math.hypot(ship.vx, ship.vz));
      let fade = Math.min(1, t / 4, (ship.life - t) / 4);
      if (ship.doomed) {
        const d = elapsed - ship.doomAt;
        y -= 7 * d * d;
        roll += 0.14 * d * d;
        pitch -= Math.min(0.9, 0.2 * d);
        fade = 1;
        if (y < 75 || d > 7) {
          burst(KILL, x, Math.max(y, 60), z, elapsed, 7.5, between(55, 80), 0, 10, 0);
          burst(FLASH, x, Math.max(y, 60), z, elapsed, 1.1, 190);
          ship.active = false;
          shipFade.array[i] = 0;
          continue;
        }
        if (elapsed >= ship.puffAt) {
          ship.puffAt = elapsed + 0.14;
          burst(PUFF, x, y, z, elapsed, between(3, 4.6), between(9, 15));
        }
      }
      dummy.position.set(x, y, z);
      dummy.rotation.set(pitch, Math.atan2(-ship.vx, -ship.vz), roll);
      dummy.scale.setScalar(ship.scale);
      dummy.updateMatrix();
      shipMesh.setMatrixAt(i, dummy.matrix);
      shipFade.array[i] = Math.max(0, fade);
    }
    shipMesh.instanceMatrix.needsUpdate = true;
    shipFade.needsUpdate = true;
  }

  function onPhase(next) {
    if (next === phase) return;
    const first = phase === null;
    phase = next;
    if (next === 'victory') {
      // The Choir breaks: whatever is still in the air comes down.
      for (const ship of ships) if (ship.active && !ship.doomed) ship.doomAt = clock + between(0.4, 5);
    } else if (next === 'assault' && !first) {
      boost = Math.max(boost, 0.35);
      salvo(0.3); salvo(2.1); salvo(4.4);
      nextFlak = Math.min(nextFlak, clock + 1);
      nextFire = Math.min(nextFire, clock + 0.4);
      nextShips = Math.min(nextShips, clock + 2.5);
    }
  }

  return {
    update(dt, frame) {
      if (disposed) return;
      const step = Math.min(0.1, Math.max(0, Number(dt) || 0));
      clock += step;
      time.value = clock;
      const state = frame?.state ?? ctx.state;
      const camera = frame?.camera ?? ctx.camera;
      const reduced = displaySettings().reducedMotion === true;
      flash.value = reduced ? 0.35 : 1;
      moteClock.value += step * (reduced ? 0.2 : 1);
      const sceneFog = ctx.scene?.fog?.color;
      if (sceneFog) fog.value.copy(sceneFog);
      readFront(state);
      onPhase(state?.phase ?? null);

      boost *= Math.exp(-step / 14);
      intensity += (clamp01(battleIntensity(state) + boost) - intensity) * (1 - Math.exp(-step / 3));
      const busy = intensity * (reduced ? 0.6 : 1), rest = byLoad(1, 1, 1.6, 2.6);
      if (clock >= nextFlak) {
        flakCluster();
        nextFlak = clock + lerp(3.4, 0.7, busy) * rest * between(0.6, 1.4);
      }
      if (clock >= nextFire) {
        fireStream();
        nextFire = clock + lerp(3.4, 0.62, busy) * rest * between(0.6, 1.4);
      }
      if (clock >= nextSalvo) {
        salvo();
        nextSalvo = clock + lerp(8, 1.6, busy) * rest * between(0.6, 1.5);
      }
      if (clock >= nextShips) {
        if (state?.phase !== 'victory') {
          // The very first formations are already under way, so the sky is not empty on arrival.
          if (clock < 2.5) { launchShips('forge', 0.35); launchShips(rand() < 0.5 ? 'north' : 'south', 0.3); }
          else launchShips();
        }
        nextShips = clock + lerp(28, 8, busy) * rest * between(0.7, 1.3);
      }
      if (clock >= nextPods) {
        if (state?.phase !== 'victory') podRain();
        nextPods = clock + lerp(34, 9, busy) * rest * between(0.7, 1.4);
      }
      if (clock >= nextStray) {
        if (state?.phase !== 'victory') stray(camera);
        nextStray = clock + lerp(16, 2.6, busy) * rest * between(0.6, 1.5);
      }
      updateShips();

      const cameraX = camera?.position?.x ?? front.x;
      density += (moteDensity(state, cameraX, front.x) - density) * (1 - Math.exp(-step / 2));
      const drawn = density * byLoad(1, 1, 0.5, 0.25);
      moteMaterial.uniforms.uDensity.value = drawn;
      // The seeds rise with the index: past the density nothing passes the gate.
      moteGeometry.setDrawRange(0, Math.min(pool.motes, Math.ceil(drawn * 1.04 * pool.motes) + 1));
      motes.visible = drawn > 0.005;
      moteMaterial.uniforms.uFloor.value = Math.min((camera?.position?.y ?? 40) - 6, front.y ?? 31);

      burstPool.flush(clock);
      tracerPool.flush(clock);
    },
    onEvent(entry) {
      if (disposed) return;
      if (entry[0] === 'line' && entry[2] === 'lost') {
        boost = Math.max(boost, 0.4);
        salvo(); salvo(1.4);
      } else if (entry[0] === 'breach') {
        boost = Math.max(boost, 0.2);
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      ctx.far = null;
      group.parent?.remove(group);
      burstGeometry.dispose(); burstMaterial.dispose();
      tracerGeometry.dispose(); tracerMaterial.dispose();
      shipGeometry.dispose(); shipMaterial.dispose(); shipMesh.dispose();
      moteGeometry.dispose(); moteMaterial.dispose();
      fallbackLight?.dispose();
    },
  };
}
