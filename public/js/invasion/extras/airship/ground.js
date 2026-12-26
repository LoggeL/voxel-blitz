// What the EVENSONG puts on the ground: its shadow, the strip it is going to come down on, and the pools of its two
// searchlights. All of it lies on the ground as it is drawn (a drape of one quad a block, bent like the smoothed ground
// where there is some), so it climbs over parapets and into craters. One draw call each for the shadow and the pools.
import * as THREE from '../../../vendor/three.module.js';
import { uploadRange } from '../../../weapons/instancing.js';
import { AIRSHIP } from '../../../../../shared/invasion/extras/airship.js';

const HIDDEN = -500;
const mod = (a, n) => ((a % n) + n) % n;

/**
 * Windows of size x size blocks that follow a point. A block keeps its instance while the window moves (the lattice
 * wraps round), so a step costs one row of new heights. `from(x, y, z, corners)` gives the top of a block and how much
 * higher than that its four corners are drawn.
 */
export class Drape {
  constructor(parent, { size, slots = 1, material, order, from }) {
    this.size = size; this.slots = slots; this.from = from;
    this.windows = Array.from({ length: slots }, () => ({ ox: NaN, oz: NaN, todo: 0, y: 0, on: false }));
    const base = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0.5, 0, 0.5);
    this.geometry = new THREE.InstancedBufferGeometry();
    this.geometry.index = base.index;
    this.geometry.setAttribute('position', base.getAttribute('position'));
    this.cell = new THREE.InstancedBufferAttribute(new Float32Array(size * size * slots * 4).fill(HIDDEN), 4).setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('cell', this.cell);
    this.bend = new THREE.InstancedBufferAttribute(new Float32Array(size * size * slots * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('bend', this.bend);
    this.corners = [0, 0, 0, 0];
    this.geometry.instanceCount = size * size * slots;
    this.mesh = new THREE.Mesh(this.geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
    this.mesh.userData.noShadow = true;
    this.mesh.visible = false;
    this.cursor = 0;
    parent.add(this.mesh);
  }

  /** Follow (x, z); y is where the look for the ground begins. `budget`: heights read in one frame. */
  follow(slot, x, z, y, budget) {
    const { size } = this, n = size * size, w = this.windows[slot], a = this.cell.array;
    const ox = Math.floor(x - size / 2), oz = Math.floor(z - size / 2);
    if (ox !== w.ox || oz !== w.oz || !w.on) { w.ox = ox; w.oz = oz; w.todo = n; w.on = true; }
    w.y = y;
    this.low = Infinity; this.high = -1;
    // Heights of a few blocks again and again: the ground is being shot at.
    const old = Math.min(24, n);
    for (let k = 0; k < old; k++) this._read(slot, (this.cursor + k) % n, true);
    this.cursor = (this.cursor + old) % n;
    for (; w.todo > 0 && budget > 0; w.todo--) {
      const o = (slot * n + w.todo - 1) * 4, i = (w.todo - 1) % size, j = Math.floor((w.todo - 1) / size);
      if (a[o] === ox + mod(i - ox, size) && a[o + 2] === oz + mod(j - oz, size)) continue;
      budget--;
      this._read(slot, w.todo - 1, false);
    }
    for (const attribute of [this.cell, this.bend]) uploadRange(attribute, this.high + 1, this.low);
  }

  _read(slot, k, again) {
    const { size } = this, w = this.windows[slot], a = this.cell.array, o = (slot * size * size + k) * 4;
    const cx = w.ox + mod(k % size - w.ox, size), cz = w.oz + mod(Math.floor(k / size) - w.oz, size);
    if (again && a[o] !== cx) return;
    const c = this.corners, b = this.bend.array, y = this.from(cx + 0.5, w.y, cz + 0.5, c);
    if (a[o] === cx && a[o + 2] === cz && a[o + 1] === y && Math.abs(b[o] - c[0]) + Math.abs(b[o + 3] - c[3]) < 0.02) return;
    b[o] = c[0]; b[o + 1] = c[1]; b[o + 2] = c[2]; b[o + 3] = c[3];
    a[o] = cx; a[o + 1] = y; a[o + 2] = cz; a[o + 3] = slot;
    this.low = Math.min(this.low, o / 4); this.high = Math.max(this.high, o / 4);
  }

  /** Nothing of a slot is left to see. */
  drop(slot) {
    const w = this.windows[slot];
    if (!w.on) return;
    w.on = false; w.ox = NaN;
    const n = this.size * this.size * 4;
    this.cell.array.fill(HIDDEN, slot * n, (slot + 1) * n);
    uploadRange(this.cell, (slot + 1) * n / 4, slot * n / 4);
  }

  dispose() { this.mesh.removeFromParent(); this.geometry.dispose(); }
}

const VERTEX = `
attribute vec4 cell;
attribute vec4 bend;
varying vec3 vAt;
varying float vSlot;
void main() {
  vAt = vec3( cell.x + position.x, cell.y + mix( mix( bend.x, bend.y, position.x ), mix( bend.z, bend.w, position.x ), position.z ), cell.z + position.z );
  vSlot = cell.w;
  gl_Position = cell.y < -400.0 ? vec4( 2.0, 2.0, 2.0, 1.0 ) : projectionMatrix * viewMatrix * vec4( vAt + vec3( 0.0, 0.06, 0.0 ), 1.0 );
}`;

const SHADOW = `
uniform vec4 uShip;   // x, z, yaw, darkness
uniform vec4 uStrip;  // x, z, yaw, share of the fall that is over (below 0: none)
uniform float uSoft;
uniform float uTime;
varying vec3 vAt;
vec2 turned( vec2 at, vec3 frame ) {
  vec2 d = at - frame.xy;
  float c = cos( frame.z ), s = sin( frame.z );
  return vec2( d.x * c - d.y * s, d.x * s + d.y * c );
}
float hullAt( vec2 p ) {
  float t = clamp( ( p.y + 35.0 ) / 70.0, 0.0, 1.0 );
  float r = t < 0.4 ? pow( 1.0 - pow( 1.0 - t / 0.4, 2.3 ), 0.56 ) : pow( max( 1.0 - pow( ( t - 0.4 ) / 0.6, 2.1 ), 0.0 ), 0.78 );
  float d = max( abs( p.x ) - 8.3 * r, abs( p.y ) - 35.0 );
  d = min( d, max( abs( p.x ) - 9.4, max( 25.5 + ( abs( p.x ) - 2.0 ) * 0.5 - p.y, p.y - 34.6 ) ) );
  vec2 e = vec2( abs( p.x ) - 10.5, min( abs( p.y + 13.0 ), abs( p.y - 13.5 ) ) );
  d = min( d, max( abs( e.x ) - 1.0, e.y - 2.4 ) );
  return min( d, max( abs( p.x ) - 10.5, e.y - 0.6 ) );
}
void main() {
  float dark = uShip.w * ( 1.0 - smoothstep( -uSoft, uSoft * 0.6, hullAt( turned( vAt.xz, uShip.xyz ) ) ) );
  vec3 color = vec3( 0.0 );
  float a = dark;
  if ( uStrip.w >= 0.0 ) {
    vec2 p = turned( vAt.xz, uStrip.xyz ), q = vec2( abs( p.x ), abs( p.y ) ) - vec2( 7.4, 32.0 );
    float d = max( q.x, q.y ), over = uStrip.w;
    float edge = 1.0 - smoothstep( 0.12, 0.42, abs( d + 0.3 ) );
    float bars = step( 0.5, fract( ( p.y + abs( p.x ) ) * 0.14 - uTime * 0.7 ) );
    float full = step( abs( p.y ), 32.0 * over );
    float inside = step( d, 0.0 );
    float mark = max( edge * 0.95, inside * ( 0.1 + 0.16 * bars + 0.2 * full ) ) * ( 0.75 + 0.25 * sin( uTime * ( 6.0 + 10.0 * over ) ) );
    color = mix( vec3( 1.0, 0.42, 0.06 ), vec3( 1.0, 0.08, 0.02 ), over ) * mark / max( mark + a * ( 1.0 - mark ), 1e-3 );
    a = mark + a * ( 1.0 - mark );
  }
  a *= exp( -distance( cameraPosition, vAt ) * 0.0035 );
  if ( a < 0.004 ) discard;
  gl_FragColor = vec4( color, a );
  #include <colorspace_fragment>
}`;

const POOL = `
uniform vec4 uPool[ 2 ];  // x, z, radius, brightness
uniform vec4 uTone[ 2 ];  // colour, share of the mark
uniform float uTime;
varying vec3 vAt;
varying float vSlot;
void main() {
  bool first = vSlot < 0.5;
  vec4 pool = first ? uPool[ 0 ] : uPool[ 1 ], tone = first ? uTone[ 0 ] : uTone[ 1 ];
  vec2 p = vAt.xz - pool.xy;
  float r = length( p ) / max( pool.z, 0.1 );
  if ( r > 1.25 ) discard;
  float a = 0.13 * ( 1.0 - smoothstep( 0.5, 1.0, r ) ) + 0.36 * ( 1.0 - smoothstep( 0.0, 0.07, abs( r - 0.95 ) ) );
  // The rim closes round whoever stands in it: a full circle, and the guns know.
  float turn = fract( atan( p.y, p.x ) / 6.2831853 + 0.5 );
  a += 1.1 * step( turn, tone.w ) * ( 1.0 - smoothstep( 0.03, 0.1, abs( r - 1.1 ) ) );
  gl_FragColor = vec4( tone.rgb * a * pool.w * exp( -distance( cameraPosition, vAt ) * 0.0022 ), 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const SIZE = 92, SPOT = Math.ceil(AIRSHIP.lamp.radius * 1.25 * 2) + 2;

export function createGround(parent, { getBlock, groundAt, sun }) {
  /** Top of a column, and the bend of the smoothed ground over it. */
  function heights(x, y, z, corners) {
    const top = groundAt(x, y, z), field = getBlock?.groundField?.() ?? null, bx = Math.floor(x), bz = Math.floor(z);
    const smooth = field && field.topY(bx, bz) + 1 === top;
    for (let i = 0; i < 4; i++) corners[i] = smooth ? field.cornerY(bx + (i & 1), bz + (i >> 1)) - top : 0;
    return top;
  }
  const look = { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 };
  const shadowMat = new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: SHADOW, ...look,
    uniforms: { uShip: { value: new THREE.Vector4() }, uStrip: { value: new THREE.Vector4(0, 0, 0, -1) }, uSoft: { value: 2 }, uTime: { value: 0 } } });
  const poolMat = new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: POOL, ...look, blending: THREE.AdditiveBlending,
    uniforms: { uPool: { value: [new THREE.Vector4(), new THREE.Vector4()] }, uTone: { value: [new THREE.Vector4(), new THREE.Vector4()] }, uTime: { value: 0 } } });
  const shadow = new Drape(parent, { size: SIZE, material: shadowMat, order: 2, from: heights });
  const pools = new Drape(parent, { size: SPOT, slots: 2, material: poolMat, order: 4, from: heights });
  // A low sun would throw it out of sight of everybody under the ship: it falls steeper than that.
  const steep = Math.min(0.55, Math.hypot(sun.x, sun.z) / Math.max(0.2, sun.y)), flat = Math.hypot(sun.x, sun.z) || 1;
  const ox = -sun.x / flat * steep, oz = -sun.z / flat * steep;
  let clock = 0;

  return {
    shadow, pools,
    /** ship: { x, y, z, yaw } with y over the ground; strip: { x, z, yaw, k } while it falls. */
    update(dt, ship, strip, level, sunny) {
      clock = (clock + dt) % 600;
      shadowMat.uniforms.uTime.value = poolMat.uniforms.uTime.value = clock;
      if (!ship && !strip) {
        if (shadow.mesh.visible) { shadow.mesh.visible = false; shadow.drop(0); }
        return;
      }
      const u = shadowMat.uniforms, up = ship ? Math.max(0, ship.y - level) : 0;
      if (ship) {
        const h = up + 14;
        u.uShip.value.set(ship.x + ox * h, ship.z + oz * h, ship.yaw, 0.58 * sunny * Math.max(0.25, 1 - up / 150));
        u.uSoft.value = 0.9 + up * 0.05;
      } else u.uShip.value.w = 0;
      if (strip) u.uStrip.value.set(strip.x, strip.z, strip.yaw, strip.k); else u.uStrip.value.w = -1;
      shadow.mesh.visible = true;
      // One window for both: over the strip while there is one.
      if (strip) shadow.follow(0, strip.x, strip.z, level + 14, 900);
      else shadow.follow(0, u.uShip.value.x, u.uShip.value.y, level + 14, 900);
    },
    /** lamps: [{ x, z, bright, tone: [r, g, b], held }] or null, in the order of PARTS.lamps. */
    light(lamps, level) {
      let any = false;
      for (let i = 0; i < 2; i++) {
        const l = lamps?.[i];
        if (!l || l.bright < 0.01) { pools.drop(i); poolMat.uniforms.uPool.value[i].w = 0; continue; }
        any = true;
        poolMat.uniforms.uPool.value[i].set(l.x, l.z, AIRSHIP.lamp.radius, l.bright);
        poolMat.uniforms.uTone.value[i].set(l.tone[0], l.tone[1], l.tone[2], l.held);
        pools.follow(i, l.x, l.z, level + 14, 400);
      }
      pools.mesh.visible = any;
    },
    dispose() { shadow.dispose(); pools.dispose(); shadowMat.dispose(); poolMat.dispose(); },
  };
}

// ---- the beams in the air --------------------------------------------------------------------------

const BEAM_VERTEX = `
attribute vec4 iTone;
varying float vT;
varying vec4 vTone;
varying vec3 vN;
varying vec3 vV;
void main() {
  mat4 m = modelMatrix * instanceMatrix;
  vec4 wp = m * vec4( position, 1.0 );
  vT = position.z;
  vTone = iTone;
  vN = mat3( m ) * vec3( normalize( position.xy + vec2( 1e-6, 0.0 ) ), 0.0 );
  vV = cameraPosition - wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const BEAM_FRAGMENT = `
varying float vT;
varying vec4 vTone;
varying vec3 vN;
varying vec3 vV;
void main() {
  float d = length( vV );
  float facing = abs( dot( normalize( vN ), vV / max( d, 1e-3 ) ) );
  float a = vTone.a * pow( max( facing, 1e-4 ), 1.6 ) * ( 0.32 + 0.68 * pow( max( 1.0 - vT, 1e-4 ), 1.4 ) ) * smoothstep( 0.0, 0.012, vT );
  a *= smoothstep( 1.0, 9.0, d ) * exp( -d * 0.0022 );
  gl_FragColor = vec4( vTone.rgb * a, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Beams {
  constructor(parent, max = 2) {
    this.max = max;
    this.geometry = new THREE.CylinderGeometry(1, 0.2, 1, 26, 1, true).translate(0, 0.5, 0).rotateX(Math.PI / 2);
    this.tone = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('iTone', this.tone);
    this.material = new THREE.ShaderMaterial({ vertexShader: BEAM_VERTEX, fragmentShader: BEAM_FRAGMENT, transparent: true, depthWrite: false,
      side: THREE.DoubleSide, forceSinglePass: true, blending: THREE.AdditiveBlending });
    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, max);
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.mesh.userData.noShadow = true;
    parent.add(this.mesh);
    this.m = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.p = new THREE.Vector3(); this.s = new THREE.Vector3(); this.z = new THREE.Vector3(0, 0, 1); this.d = new THREE.Vector3();
  }

  begin() { this.mesh.count = 0; }
  add(from, to, radius, tone, alpha) {
    if (this.mesh.count >= this.max) return;
    const i = this.mesh.count++, d = this.d.set(to[0] - from[0], to[1] - from[1], to[2] - from[2]), length = d.length() || 1;
    this.q.setFromUnitVectors(this.z, d.multiplyScalar(1 / length));
    this.mesh.setMatrixAt(i, this.m.compose(this.p.set(...from), this.q, this.s.set(radius, radius, length)));
    this.tone.setXYZW(i, tone[0], tone[1], tone[2], alpha);
  }
  end() {
    this.mesh.visible = this.mesh.count > 0;
    if (!this.mesh.visible) return;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.tone.needsUpdate = true;
  }

  dispose() { this.mesh.removeFromParent(); this.mesh.dispose(); this.geometry.dispose(); this.material.dispose(); }
}
