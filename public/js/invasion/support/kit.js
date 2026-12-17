/**
 * Shared pieces of the support-call visuals: vertex-colored geometry helpers,
 * ground markers draped over the voxel terrain and the additive beam material.
 */
import * as THREE from '../../vendor/three.module.js';

const color = new THREE.Color();

/** `geometry` (consumed) non-indexed with one flat vertex color; glow > 1 is for unlit materials. */
export function paint(geometry, hex, glow = 1) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  if (g !== geometry) geometry.dispose();
  color.set(hex).multiplyScalar(glow);
  const n = g.attributes.position.count, data = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { data[i * 3] = color.r; data[i * 3 + 1] = color.g; data[i * 3 + 2] = color.b; }
  g.setAttribute('color', new THREE.BufferAttribute(data, 3));
  g.deleteAttribute('uv');
  return g;
}

/** One geometry from painted parts (consumed). */
export function merge(parts) {
  let n = 0;
  for (const g of parts) n += g.attributes.position.count;
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) {
    const data = new Float32Array(n * 3);
    let o = 0;
    for (const g of parts) { data.set(g.attributes[name].array, o); o += g.attributes[name].array.length; }
    out.setAttribute(name, new THREE.BufferAttribute(data, 3));
  }
  for (const g of parts) g.dispose();
  out.computeBoundingSphere();
  return out;
}

export const box = (w, h, d, x, y, z, hex, glow) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), hex, glow);
export const cyl = (top, bottom, h, seg, x, y, z, hex, glow) => paint(new THREE.CylinderGeometry(top, bottom, h, seg).translate(x, y, z), hex, glow);
/** A cylinder lying along Z (`front` is the radius at -Z). */
export const tube = (front, back, length, seg, x, y, z, hex, glow) =>
  paint(new THREE.CylinderGeometry(front, back, length, seg).rotateX(-Math.PI / 2).translate(x, y, z), hex, glow);

export function mesh(geometry, material, shadow = true) {
  const m = new THREE.Mesh(geometry, material);
  m.userData.noShadow = !shadow;
  return m;
}

const FLAT_VERTEX = `
attribute vec2 local;
varying vec2 vP;
void main() {
  vP = local;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}`;

const RING_FRAGMENT = `
uniform vec3 color;
uniform float opacity;
uniform float time;
uniform float progress;
uniform float cross_;
varying vec2 vP;
void main() {
  float d = length( vP );
  if ( d > 1.0 ) discard;
  float rim = smoothstep( 0.935, 0.955, d ) * ( 1.0 - smoothstep( 0.985, 1.0, d ) );
  float turn = atan( vP.y, vP.x ) / 6.28318;
  float dash = step( 0.38, fract( ( turn + time * 0.05 ) * 18.0 ) ) * smoothstep( 0.84, 0.855, d ) * ( 1.0 - smoothstep( 0.895, 0.91, d ) );
  float wave = 1.0 - fract( time * ( 0.55 + progress * 1.6 ) );
  float inward = smoothstep( wave - 0.07, wave, d ) * ( 1.0 - smoothstep( wave, wave + 0.015, d ) ) * step( d, 0.93 );
  float fill = ( 0.05 + 0.2 * progress ) * ( 0.35 + 0.65 * d );
  float lines = cross_ * ( 1.0 - smoothstep( 0.006, 0.016, min( abs( vP.x ), abs( vP.y ) ) ) ) * step( 0.16, d );
  float core = cross_ * progress * exp( - d * d * 40.0 );
  float a = ( rim + dash * 0.8 + inward * 0.85 + fill + lines * 0.75 + core ) * opacity;
  gl_FragColor = vec4( color, a );
}`;

export function ringMaterial(hex, cross = 0) {
  return new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(hex) }, opacity: { value: 1 }, time: { value: 0 }, progress: { value: 0 }, cross_: { value: cross } },
    vertexShader: FLAT_VERTEX, fragmentShader: RING_FRAGMENT,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
}

/** A flat grid over [-1, 1]^2 that drape() lays onto the terrain. */
export function patch(material, segX = 28, segZ = segX) {
  const g = new THREE.PlaneGeometry(2, 2, segX, segZ);
  const pos = g.attributes.position, local = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    local[i * 2] = pos.getX(i); local[i * 2 + 1] = pos.getY(i);
    pos.setXYZ(i, pos.getX(i), 0, pos.getY(i));
  }
  g.setAttribute('local', new THREE.BufferAttribute(local, 2));
  const m = new THREE.Mesh(g, material);
  m.frustumCulled = false;
  m.renderOrder = 3;
  m.userData.noShadow = true;
  return m;
}

/** Lay a patch of half extents (rx, rz), turned by `yaw`, onto the ground around (x, y, z). Big patches pass a low `rise` so they do not climb slopes as a sheet. */
export function drape(ctx, m, x, y, z, rx, rz = rx, yaw = 0, rise = 8) {
  const pos = m.geometry.attributes.position, local = m.geometry.attributes.local;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  for (let i = 0; i < pos.count; i++) {
    const lx = local.getX(i) * rx, lz = local.getY(i) * rz;
    const ox = lx * c + lz * s, oz = -lx * s + lz * c;
    const ground = ctx.groundAt ? ctx.groundAt(x + ox, y + 7, z + oz) : y;
    pos.setXYZ(i, ox, Math.max(-9, Math.min(rise, ground - y)) + 0.14, oz);
  }
  pos.needsUpdate = true;
  m.position.set(x, y, z);
}

const BEAM_VERTEX = `
varying vec2 vUv;
varying vec3 vN;
varying vec3 vView;
void main() {
  vUv = uv;
  vN = normalize( normalMatrix * normal );
  vec4 mv = modelViewMatrix * vec4( position, 1.0 );
  vView = - mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

const BEAM_FRAGMENT = `
uniform vec3 color;
uniform float opacity;
uniform float time;
uniform float power;
varying vec2 vUv;
varying vec3 vN;
varying vec3 vView;
void main() {
  float facing = abs( dot( normalize( vN ), normalize( vView ) ) );
  float body = pow( facing, power );
  float flow = 0.78 + 0.22 * sin( vUv.y * 90.0 + time * 34.0 ) * sin( vUv.x * 12.566 + time * 6.0 + vUv.y * 14.0 );
  float top = 1.0 - smoothstep( 0.55, 1.0, vUv.y );
  gl_FragColor = vec4( color, opacity * body * flow * top );
}`;

export function beamMaterial(hex, power = 1.6) {
  return new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(hex) }, opacity: { value: 1 }, time: { value: 0 }, power: { value: power } },
    vertexShader: BEAM_VERTEX, fragmentShader: BEAM_FRAGMENT,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
  });
}

/** An open cylinder of radius 1 and height 1 standing on the origin. */
export function beamGeometry(segments = 28) {
  return new THREE.CylinderGeometry(1, 1, 1, segments, 1, true).translate(0, 0.5, 0);
}

export const clamp01 = v => Math.max(0, Math.min(1, v));
export const smooth = v => { const t = clamp01(v); return t * t * (3 - 2 * t); };
