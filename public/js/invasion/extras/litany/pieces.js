/**
 * Meshes of the litanies, each one instanced draw with the Choir's own material (units/kit.js), so nothing new has to be
 * compiled in the middle of a wave: the bell, the banners, the candles, the pebbles that float. The oil on the ground and
 * the ring of the bell's stroke have shaders of their own.
 */
import * as THREE from '../../../vendor/three.module.js';
import { GROUND_COLUMNS, GROUND_HEIGHT_GLSL } from '../../../engine/ground-surface.js';
import { geo, merge } from '../../units/kit.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _e = new THREE.Euler();

/** `capacity` copies of one kit geometry. begin(), put(...) for each, end(). */
export class Pieces {
  constructor(parent, geometry, material, capacity, name) {
    this.capacity = capacity;
    this.geometry = geometry;
    this.fx = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('instanceFx', this.fx);
    this.mesh = new THREE.InstancedMesh(geometry, material, capacity);
    this.mesh.name = `litany-${name}`;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.userData.noShadow = true;
    this.mesh.visible = false;
    this.count = this.mesh.count = 0;
    parent?.add(this.mesh);
  }

  begin() { this.count = 0; }

  matrix(matrix, glow = 1, scorch = 0) {
    if (this.count >= this.capacity) return;
    matrix.toArray(this.mesh.instanceMatrix.array, this.count * 16);
    const a = this.fx.array, o = this.count * 4;
    a[o] = 0; a[o + 1] = glow; a[o + 2] = 0; a[o + 3] = scorch;
    this.count++;
  }

  put(x, y, z, yaw, scale = 1, glow = 1, pitch = 0, roll = 0) {
    this.matrix(_m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(pitch, yaw, roll, 'YXZ')), _s.setScalar(scale)), glow);
  }

  end() {
    this.mesh.count = this.count;
    this.mesh.visible = this.count > 0;
    if (!this.count) return;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.fx.needsUpdate = true;
  }

  dispose() { this.mesh.removeFromParent(); this.mesh.dispose(); this.geometry.dispose(); }
}

// ---- shapes ---------------------------------------------------------------------------------------

/** Bell, nine metres of it, hanging from (0, 0, 0): crown and yoke at the top, the mouth 8.4 m further down. */
export const BELL = Object.freeze({ drop: 8.4, mouth: 4.7 });
export function bellGeometry() {
  const profile = [
    [0, -1.9], [1.7, -2.1], [2.05, -3.2], [2.35, -5], [2.9, -6.8], [4.1, -8.1], [4.25, -8.35],
    [4.7, -8.4], [4.78, -8.15], [4.3, -7.6], [3.4, -6.5], [2.85, -4.9], [2.62, -3.1], [2.4, -1.9], [1.75, -1.25], [0.8, -1.02], [0, -1],
  ];
  const parts = [
    geo.lathe(profile, { mat: 'brass', seg: 40 }),
    geo.torus(4.6, 0.17, { at: [0, -8.05, 0], seg: 48, tubeSeg: 8 }),
    geo.torus(3.5, 0.12, { at: [0, -6.55, 0], seg: 44, mat: 'steel' }),
    geo.torus(2.92, 0.12, { at: [0, -5.05, 0], seg: 40 }),
    geo.torus(2.62, 0.14, { at: [0, -2.45, 0], seg: 40, mat: 'ceramic' }),
    // The crown it hangs by.
    geo.cyl(0.95, 0.7, { at: [0, -0.8, 0], mat: 'steel', bevel: 0.16, seg: 18 }),
    geo.torus(0.62, 0.2, { axis: 'z', at: [0, -0.1, 0], seg: 22, tubeSeg: 8 }),
    geo.limb([-1.9, -0.72, 0], [1.9, -0.72, 0], 0.3, { mat: 'steel', seg: 12 }),
  ];
  for (let i = 0; i < 12; i++) {
    // Lancets with the fire behind them, and ceramic teeth over the lip.
    const a = i / 12 * Math.PI * 2, s = Math.sin(a), c = Math.cos(a);
    parts.push(geo.slit(0.3, 1.15, { d: 0.22, rot: [0.12, a, 0], at: [s * 2.86, -3.85, c * 2.86] }));
    parts.push(geo.box(0.7, 0.55, 0.2, { mat: 'ceramic', bevel: 0.08, rot: [-0.62, a, 0], at: [s * 4.12, -7.25, c * 4.12] }));
  }
  return merge(parts);
}

export function clapperGeometry() {
  return merge([
    geo.limb([0, -1.6, 0], [0, -7.6, 0], 0.16, { r2: 0.24, mat: 'steel', seg: 10 }),
    geo.sphere(0.85, { at: [0, -8.2, 0], mat: 'steel', seg: [18, 12] }),
    geo.sphere(0.36, { at: [0, -9.1, 0], mat: 'core', seg: [12, 8] }),
  ]);
}

/** One link of the chain, 2 m long; the next one hangs a quarter turn on. */
export const LINK = 1.62;
export const linkGeometry = () => merge([geo.torus(0.55, 0.15, { axis: 'z', scale: [0.72, 1.62, 1], seg: 20, tubeSeg: 7, mat: 'steel' })]);

/** Votive candles on a brass dish, a hand wide; the flames burn as long as the unit does. */
export function candleGeometry() {
  const parts = [geo.lathe([[0, 0], [0.24, 0], [0.3, 0.05], [0.27, 0.07], [0.22, 0.035], [0, 0.035]], { mat: 'brass', seg: 18 })];
  for (const [x, z, h, r] of [[0, 0, 0.36, 0.062], [0.14, 0.05, 0.2, 0.052], [-0.11, 0.1, 0.25, 0.05], [-0.04, -0.14, 0.16, 0.055]]) {
    parts.push(geo.cyl(r * 1.12, h, { r2: r, at: [x, 0.03 + h / 2, z], mat: 'ceramic', bevel: 0.015, seg: 12 }));
    parts.push(geo.sphere(r * 0.45, { at: [x + r * 0.9, 0.03 + h * 0.7, z], scale: [1, 1, 1], mat: 'ceramic', seg: [8, 6] }));
    parts.push(geo.lathe([[0, 0], [0.028, 0.03], [0.034, 0.06], [0.02, 0.11], [0, 0.17]], { mat: 'flame', seg: 10, at: [x, 0.05 + h, z] }));
  }
  return merge(parts);
}

/** The gas bag a small machine is filled from, on its string: the origin is where the string is tied, the bag a metre up. */
export function balloonGeometry() {
  const bag = [[0, 0.78], [0.05, 0.8], [0.09, 0.86], [0.24, 1.02], [0.36, 1.24], [0.4, 1.46], [0.35, 1.68], [0.21, 1.84], [0, 1.9]];
  return merge([
    geo.lathe(bag, { mat: 'ceramic', seg: 16 }),
    geo.torus(0.405, 0.022, { at: [0, 1.46, 0], seg: 20, tubeSeg: 5, mat: 'cloth' }),
    geo.torus(0.3, 0.022, { at: [0, 1.13, 0], seg: 18, tubeSeg: 5, mat: 'cloth' }),
    geo.torus(0.3, 0.022, { at: [0, 1.75, 0], seg: 18, tubeSeg: 5, mat: 'cloth' }),
    geo.cyl(0.055, 0.12, { at: [0, 0.75, 0], mat: 'brass', seg: 10 }),
    geo.tube([0, 0, 0], [0, 0.72, 0], 0.012, { mat: 'dark', seg: 5 }),
  ]);
}

/** Pole, crossbar and lantern of the banner; the cloth hangs from y = POLE.bar. */
export const POLE = Object.freeze({ height: 6.6, bar: 6.05, width: 2.1, length: 3.5, lamp: 6.95 });
export function poleGeometry() {
  const half = POLE.width / 2 + 0.16;
  return merge([
    geo.limb([0, 0.5, 0], [0, POLE.height, 0], 0.055, { mat: 'steel', seg: 10 }),
    geo.limb([-half, POLE.bar + 0.05, 0], [half, POLE.bar + 0.05, 0], 0.05, { mat: 'brass', seg: 10 }),
    geo.sphere(0.1, { at: [-half, POLE.bar + 0.05, 0] }), geo.sphere(0.1, { at: [half, POLE.bar + 0.05, 0] }),
    geo.torus(0.34, 0.045, { axis: 'z', at: [0, POLE.lamp, 0], seg: 26 }),
    geo.sphere(0.17, { at: [0, POLE.lamp, 0], mat: 'amber' }),
    geo.cone(0.09, 0.42, { at: [0, POLE.lamp + 0.55, 0] }),
  ]);
}

const COLS = 8, ROWS = 12;
/** The cloth: front and back, dark red with a brass hem and the Choir's bell on it, glowing. wave(t) moves it. */
export function clothGeometry() {
  const wide = COLS + 1, n = wide * (ROWS + 1);
  const position = new Float32Array(n * 6), normal = new Float32Array(n * 6), color = new Float32Array(n * 6), surf = new Float32Array(n * 8), index = [];
  const red = new THREE.Color(0x7a2118), brass = new THREE.Color(0xc08a3a), fire = new THREE.Color(0xffa028), tone = new THREE.Color();
  for (let side = 0; side < 2; side++) for (let r = 0; r <= ROWS; r++) for (let c = 0; c <= COLS; c++) {
    const i = side * n + r * wide + c, u = c / COLS * 2 - 1, v = r / ROWS;
    const hem = c === 0 || c === COLS || r === 0, bell = Math.abs(u) < 0.3 + 0.35 * Math.max(0, v - 0.42) && v > 0.26 && v < 0.62;
    tone.copy(bell ? fire : hem ? brass : red);
    color.set([tone.r, tone.g, tone.b], i * 3);
    surf.set(bell ? [0.6, 0, 1.3, 1] : hem ? [0.5, 0.4, 0, 0] : [0.92, 0, 0, 0], i * 4);
    if (r === ROWS || c === COLS) continue;
    const a = i, b = i + 1, d = i + wide, e = d + 1;
    if (side) index.push(a, d, b, b, d, e); else index.push(a, b, d, b, e, d);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
  geometry.setAttribute('surf', new THREE.BufferAttribute(surf, 4));
  geometry.setIndex(index);
  waveCloth(geometry, 0);
  return geometry;
}

export function waveCloth(geometry, t) {
  const wide = COLS + 1, n = wide * (ROWS + 1), p = geometry.getAttribute('position'), q = geometry.getAttribute('normal');
  for (let r = 0; r <= ROWS; r++) for (let c = 0; c <= COLS; c++) {
    const u = c / COLS * 2 - 1, v = r / ROWS, i = r * wide + c, a = t * 4.2 - v * 5.2 + u * 1.3, b = t * 2.7 + u * 3 - v * 2;
    // It hangs from the bar and streams out behind the one who carries it; the lower edge is cut to two tails.
    const z = v * (0.5 + 0.28 * Math.sin(a) + 0.12 * Math.sin(b)) * 1.15;
    const dv = (0.5 + 0.28 * Math.sin(a) + 0.12 * Math.sin(b)) * 1.15 + v * 1.15 * (-5.2 * 0.28 * Math.cos(a) - 2 * 0.12 * Math.cos(b));
    const du = v * 1.15 * (1.3 * 0.28 * Math.cos(a) + 3 * 0.12 * Math.cos(b));
    const x = u * POLE.width / 2, y = POLE.bar - v * POLE.length * (1 - 0.16 * (1 - Math.abs(u)) * v);
    const nx = -du / (POLE.width / 2), ny = dv / POLE.length, k = 1 / Math.hypot(nx, ny, 1);
    // Front faces -Z, the way it marches.
    p.setXYZ(i, x, y, z - 0.012); p.setXYZ(i + n, x, y, z + 0.012);
    q.setXYZ(i, -nx * k, -ny * k, -k); q.setXYZ(i + n, nx * k, ny * k, k);
  }
  p.needsUpdate = q.needsUpdate = true;
}

/** A pebble: a ball somebody has leaned on. */
export function pebbleGeometry() {
  const g = geo.sphere(1, { mat: 'shade', seg: [10, 7] }), p = g.getAttribute('position'), color = g.getAttribute('color'), surf = g.getAttribute('surf');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + 0.13 * Math.sin(x * 2.7 + 1) * Math.cos(z * 2.3) + 0.1 * Math.sin(y * 3.1 + x);
    p.setXYZ(i, x * k, y * k * 0.72, z * k * 0.88);
    color.setXYZ(i, 0.17 + 0.03 * Math.sin(y * 4), 0.15, 0.13);
    surf.setXYZW(i, 0.93, 0, 0, 0);
  }
  g.computeVertexNormals();
  return merge([g]);
}

// ---- the stroke of the bell -----------------------------------------------------------------------

/** A wall of light that runs out from under the bell over the field. */
export class Stroke {
  constructor(parent) {
    this.geometry = new THREE.CylinderGeometry(1, 1, 1, 72, 1, true).translate(0, 0.5, 0);
    this.material = new THREE.ShaderMaterial({
      uniforms: { k: { value: 0 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float k; varying vec2 vUv;
void main() {
  // The interpolated edge may lie a hair past 1, and pow of a negative number is not a number.
  float a = pow(clamp(1.0 - vUv.y, 0.0, 1.0), 2.2) * k;
  gl_FragColor = vec4(vec3(1.0, 0.5, 0.12) * a, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
    });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'litany-stroke';
    this.mesh.renderOrder = 5;
    this.mesh.userData.noShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    parent?.add(this.mesh);
    this.age = Infinity;
  }

  fire(x, y, z) { this.mesh.position.set(x, y - 3, z); this.age = 0; this.mesh.visible = true; }

  update(dt) {
    if (!this.mesh.visible) return;
    this.age += dt;
    const k = this.age / 1.5;
    if (k >= 1) { this.mesh.visible = false; return; }
    const r = 4 + 116 * (1 - (1 - k) ** 1.7);
    this.mesh.scale.set(r, 9 + 4 * k, r);
    this.material.uniforms.k.value = 0.95 * (1 - k) ** 1.2;
  }

  dispose() { this.mesh.removeFromParent(); this.geometry.dispose(); this.material.dispose(); }
}

// ---- oil ------------------------------------------------------------------------------------------

const SLICKS = 190, CELL = 4.6, REACH = 7;

/** Pools of oil on the ground round the viewer, always the same ones in the same places, with the colours oil has. */
export class Slicks {
  constructor(parent, ctx) {
    this.ctx = ctx;
    this.geometry = new THREE.RingGeometry(0.001, 1, 30, 5).rotateX(-Math.PI / 2);
    this.seed = new THREE.InstancedBufferAttribute(new Float32Array(SLICKS), 1).setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('iSeed', this.seed);
    this.material = new THREE.ShaderMaterial({
      uniforms: { time: { value: 0 }, light: { value: new THREE.Color(1, 1, 1) }, k: { value: 0 }, groundColumns: GROUND_COLUMNS },
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4,
      vertexShader: `attribute float iSeed; varying vec2 vAt; varying vec3 vWorld; varying float vSeed;
uniform highp sampler2D groundColumns;
${GROUND_HEIGHT_GLSL}
void main() {
  vAt = position.xz; vSeed = iSeed;
  vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
  // Draped on the drawn, smooth ground, like a scorch mark (weapons/scorch-decals.js).
  float ground = groundHeightAt(w.xz, w.y);
  if (abs(ground - w.y) < 1.6) w.y = ground + 0.04;
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`,
      fragmentShader: `uniform float time, k; uniform vec3 light; varying vec2 vAt; varying vec3 vWorld; varying float vSeed;
void main() {
  float r = length(vAt), a = atan(vAt.y, vAt.x);
  float rim = 0.72 + 0.12 * sin(a * 3.0 + vSeed) + 0.09 * sin(a * 5.0 - vSeed * 2.3) + 0.05 * sin(a * 8.0 + vSeed * 5.1);
  float body = 1.0 - smoothstep(rim - 0.13, rim, r);
  if (body < 0.01) discard;
  vec3 eye = normalize(cameraPosition - vWorld);
  float graze = pow(1.0 - clamp(eye.y, 0.0, 1.0), 2.0), d = distance(cameraPosition, vWorld);
  vec2 p = vWorld.xz * 0.85 + vec2(sin(vWorld.z * 1.3 + time * 0.25), cos(vWorld.x * 1.1 - time * 0.2)) * 0.55;
  float film = sin(p.x * 1.7 + vSeed) * 0.35 + sin(p.y * 2.1 - p.x) * 0.3 + r / rim * 1.25 + graze * 0.9;
  vec3 colours = 0.5 + 0.5 * cos(6.2832 * (film + vec3(0.0, 0.33, 0.62)));
  float edge = smoothstep(0.35, 0.95, r / rim);
  vec3 c = vec3(0.012, 0.010, 0.007) + (colours * (0.05 + 0.55 * edge) + vec3(0.62, 0.42, 0.18) * graze * 0.75) * light;
  gl_FragColor = vec4(c, body * (0.94 - 0.2 * edge) * k * (1.0 - smoothstep(22.0, 31.0, d)));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
    });
    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, SLICKS);
    this.mesh.name = 'litany-oil';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.userData.noShadow = true;
    this.mesh.visible = false;
    this.mesh.count = 0;
    parent?.add(this.mesh);
    this.k = 0;
    this.cx = this.cz = NaN;
  }

  _lay(cx, cz, y) {
    let n = 0;
    for (let i = -REACH; i <= REACH; i++) for (let j = -REACH; j <= REACH; j++) {
      const gx = cx + i, gz = cz + j, h = Math.abs(Math.sin(gx * 127.1 + gz * 311.7) * 43758.5453) % 1, h2 = h * 97.3 % 1, h3 = h * 641.7 % 1;
      if (h < 0.2 || n >= SLICKS) continue;
      const x = (gx + h2) * CELL, z = (gz + h3) * CELL, g = this.ctx.groundAt(x, y + 7, z), r = 1.0 + 1.9 * h * h2 + 0.6 * h3;
      if (!(Math.abs(g - y) < 9)) continue;
      _m.makeScale(r, 1, r).setPosition(x, g + 0.045, z);
      this.mesh.setMatrixAt(n, _m);
      this.seed.array[n++] = h * 50;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = this.seed.needsUpdate = true;
  }

  update(dt, on, eye, light) {
    this.k += ((on ? 1 : 0) - this.k) * (1 - Math.exp(-dt / 0.9));
    if (!on && this.k < 0.01) { this.k = 0; this.mesh.visible = false; this.cx = NaN; return; }
    if (!eye) return;
    this.mesh.visible = true;
    const cx = Math.floor(eye.x / CELL), cz = Math.floor(eye.z / CELL);
    if (cx !== this.cx || cz !== this.cz) { this.cx = cx; this.cz = cz; this._lay(cx, cz, eye.y - 1.6); }
    const u = this.material.uniforms;
    u.k.value = this.k; u.time.value = (u.time.value + dt) % 3600;
    if (light) u.light.value.copy(light.color).multiplyScalar(Math.min(4, light.intensity * 2.2));
  }

  dispose() { this.mesh.removeFromParent(); this.mesh.dispose(); this.geometry.dispose(); this.material.dispose(); }
}
