/**
 * Invasion destruction presentation: what a wrecked battlefield looks like on top of the voxels
 * the server already changed (server/modes/conquest/invasion/destruction.js).
 *
 *   ['death', n, code, ...]           large units: secondary blasts, thrown plating, fire, a wreck that smokes
 *                                     (flyers when they hit the ground); a boss: chain blasts, shockwave,
 *                                     screen shake and a smoke column
 *   ['boom', x, y, z, radius, style]  heavy blasts keep smoking for a while
 *   ['crater', x, y, z, radius]       dirt thrown out of the hole, then a smoulder
 *   ['crush', x, y, z, kind]          leaves, splinters or grit under a big unit's feet
 *   ['collapse', x, y, z, size]       the dust of a building coming down
 *   ['powerdown', n, code, ...]       the finale's units: a smoking wreck without blasts
 *   Both wait for the unit's death pose in units/view.js to end.
 *   ['rubble', x, y, z, radius, height, ms]  a titanic wreck piling up as voxels: dust while it grows,
 *                                     then smoke off the heap; our wreck meshes ride on top of it
 *
 * Everything is pooled or capped: DESTRUCTION_FX_CAPS holds for a wave of 120 units.
 */
import * as THREE from '../../vendor/three.module.js';
import { unitDef } from '../../../../shared/invasion/units/index.js';

export const DESTRUCTION_FX_CAPS = Object.freeze({
  parts: 260, wrecks: 14, emitters: 30, tasks: 160, shockwaves: 4, range: 320,
});
const CAPS = DESTRUCTION_FX_CAPS;
const GRAVITY = 24;
const WRECK_LIFE = 75, BOSS_WRECK_LIFE = 300, WRECK_SINK = 6;
/** Bone ceramic, gunmetal, burnt brass, soot: the Choir's plating after a fire. */
const PART_COLORS = [0xd9cfbb, 0xb9ae99, 0x3c3f45, 0x2b2d31, 0x8a6a32, 0x1d1c1b];
const CRUSH = [
  { color: 0x4f7a2e, count: 16, size: 0.13, speed: 5, dust: 0 },
  { color: 0x7a5a34, count: 14, size: 0.12, speed: 6, dust: 4 },
  { color: 0x8d8a83, count: 16, size: 0.14, speed: 5, dust: 9 },
];
const DUST_STONE = [0.6, 0.56, 0.49];

const isLarge = def => !!def && (def.boss === true || def.radius >= 0.75 || def.height >= 2.6);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const spread = r => (Math.random() * 2 - 1) * r;

/** A heap of torn plating in unit space: about 2 m wide, 1 m high, base at y = 0. */
function wreckGeometry(seed) {
  let s = seed >>> 0;
  const rand = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const position = [], normal = [], color = [], glowPosition = [];
  const m = new THREE.Matrix4(), e = new THREE.Euler(), q = new THREE.Quaternion();
  const p = new THREE.Vector3(), k = new THREE.Vector3(), tint = new THREE.Color();
  const add = (geometry, hex, x, y, z, sx, sy, sz, glow = false) => {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    e.set(rand() * 3, rand() * 6.28, rand() * 3);
    m.compose(p.set(x, y, z), q.setFromEuler(e), k.set(sx, sy, sz));
    g.applyMatrix4(m);
    g.computeVertexNormals();
    const pos = g.getAttribute('position'), nor = g.getAttribute('normal');
    if (glow) for (let i = 0; i < pos.array.length; i++) glowPosition.push(pos.array[i]);
    else {
      tint.set(hex);
      for (let i = 0; i < pos.array.length; i++) { position.push(pos.array[i]); normal.push(nor.array[i]); }
      for (let i = 0; i < pos.count; i++) {
        // Soot gathers low and in patches.
        const shade = 0.45 + 0.55 * clamp(pos.getY(i) * 1.3 + rand() * 0.35, 0, 1);
        color.push(tint.r * shade, tint.g * shade, tint.b * shade);
      }
    }
    if (g !== geometry) g.dispose();
    geometry.dispose();
  };
  add(new THREE.IcosahedronGeometry(0.62, 1), 0x26272b, 0, 0.22, 0, 1.25, 0.6, 1.05);
  for (let i = 0; i < 9; i++) {
    const a = rand() * 6.28, d = 0.25 + rand() * 0.75;
    add(new THREE.CylinderGeometry(0.42, 0.5, 0.09, 7, 1), PART_COLORS[rand() < 0.55 ? 1 : 3],
      Math.cos(a) * d, 0.1 + rand() * 0.55, Math.sin(a) * d, 0.55 + rand() * 0.65, 1, 0.4 + rand() * 0.55);
  }
  for (let i = 0; i < 6; i++) {
    const a = rand() * 6.28, d = rand() * 0.6;
    add(new THREE.CylinderGeometry(0.07, 0.09, 1, 6, 1), PART_COLORS[rand() < 0.5 ? 4 : 2],
      Math.cos(a) * d, 0.5 + rand() * 0.45, Math.sin(a) * d, 1, 0.8 + rand() * 0.9, 1);
  }
  for (let i = 0; i < 7; i++) {
    const a = rand() * 6.28, d = rand() * 0.75;
    add(new THREE.OctahedronGeometry(0.11, 0), 0, Math.cos(a) * d, 0.16 + rand() * 0.5, Math.sin(a) * d, 1.4, 0.8, 1.1, true);
  }
  const body = new THREE.BufferGeometry();
  body.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  body.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  body.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  body.computeBoundingSphere();
  const glow = new THREE.BufferGeometry();
  glow.setAttribute('position', new THREE.Float32BufferAttribute(glowPosition, 3));
  glow.computeBoundingSphere();
  return { body, glow };
}

/** Thrown plating: one instanced draw, simple ballistics with one ground bounce or two. */
class Parts {
  constructor(parent, groundAt) {
    this.groundAt = groundAt;
    this.items = [];
    this.geometry = new THREE.DodecahedronGeometry(0.5, 0);
    this.material = new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0.25, flatShading: true });
    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, CAPS.parts);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CAPS.parts * 3), 3);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.name = 'invasion-destruction-parts';
    parent.add(this.mesh);
    this.matrix = new THREE.Matrix4();
    this.quaternion = new THREE.Quaternion();
    this.euler = new THREE.Euler();
    this.position = new THREE.Vector3();
    this.scale = new THREE.Vector3();
    this.color = new THREE.Color();
  }

  burst(x, y, z, count, size, force = 1) {
    for (let i = 0; i < count; i++) {
      if (this.items.length >= CAPS.parts) this.items.shift();
      const a = Math.random() * Math.PI * 2, out = (2.5 + Math.random() * 7.5) * force;
      const s = size * (0.18 + Math.random() * Math.random() * 0.75);
      this.items.push({
        x: x + spread(size * 0.5), y: y + spread(size * 0.4), z: z + spread(size * 0.5),
        vx: Math.cos(a) * out, vy: (4 + Math.random() * 9) * force, vz: Math.sin(a) * out,
        rx: Math.random() * 6, ry: Math.random() * 6, rz: Math.random() * 6,
        ax: spread(9), ay: spread(9), az: spread(9),
        sx: s * (0.8 + Math.random()), sy: s * (0.22 + Math.random() * 0.4), sz: s * (0.6 + Math.random() * 0.8),
        color: PART_COLORS[Math.floor(Math.random() * PART_COLORS.length)],
        age: 0, life: 12 + Math.random() * 16, floor: -Infinity, probe: 0, rest: false,
      });
    }
  }

  update(dt) {
    const items = this.items;
    if (!items.length) { this.mesh.count = 0; return; }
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
          if (it.vy > -4.5) { it.rest = true; it.rx *= 0.1; it.rz *= 0.1; }
          else { it.vy *= -0.28; it.vx *= 0.5; it.vz *= 0.5; it.ax *= 0.5; it.ay *= 0.5; it.az *= 0.5; }
        }
      }
      items[keep++] = it;
    }
    items.length = keep;
    const mesh = this.mesh, colors = mesh.instanceColor.array;
    for (let i = 0; i < keep; i++) {
      const it = items[i], fade = Math.min(1, (it.life - it.age) / 1.5);
      this.quaternion.setFromEuler(this.euler.set(it.rx, it.ry, it.rz));
      this.matrix.compose(this.position.set(it.x, it.y, it.z), this.quaternion, this.scale.set(it.sx * fade, it.sy * fade, it.sz * fade));
      mesh.setMatrixAt(i, this.matrix);
      this.color.set(it.color);
      colors[i * 3] = this.color.r; colors[i * 3 + 1] = this.color.g; colors[i * 3 + 2] = this.color.b;
    }
    mesh.count = keep;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
  }

  dispose() {
    this.mesh.parent?.remove(this.mesh);
    this.mesh.dispose();
    this.geometry.dispose();
    this.material.dispose();
    this.items.length = 0;
  }
}

const WAVE_VERTEX = `
varying vec2 vRing;
void main() {
  vRing = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}`;
const WAVE_FRAGMENT = `
uniform float opacity;
varying vec2 vRing;
void main() {
  float d = length( vRing );
  if ( d > 1.0 ) discard;
  float front = smoothstep( 0.72, 0.97, d ) * ( 1.0 - smoothstep( 0.97, 1.0, d ) );
  float fill = 0.12 * d * d;
  gl_FragColor = vec4( vec3( 1.0, 0.66, 0.3 ), ( front + fill ) * opacity );
}`;

/** Expanding ground rings of a boss death. */
class Shockwaves {
  constructor(parent) {
    this.geometry = new THREE.PlaneGeometry(2, 2);
    this.items = [];
    for (let i = 0; i < CAPS.shockwaves; i++) {
      const material = new THREE.ShaderMaterial({
        uniforms: { opacity: { value: 0 } }, vertexShader: WAVE_VERTEX, fragmentShader: WAVE_FRAGMENT,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(this.geometry, material);
      mesh.rotation.x = -Math.PI / 2;
      mesh.visible = false;
      mesh.renderOrder = 3;
      mesh.userData.noShadow = true;
      mesh.name = 'invasion-destruction-shockwave';
      parent.add(mesh);
      this.items.push({ mesh, age: 0, life: 1, radius: 1 });
    }
  }

  spawn(x, y, z, radius, life) {
    const item = this.items.find(i => !i.mesh.visible) ?? this.items[0];
    Object.assign(item, { age: 0, life, radius });
    item.mesh.position.set(x, y + 0.35, z);
    item.mesh.scale.set(0.5, 0.5, 1);
    item.mesh.visible = true;
  }

  update(dt) {
    for (const item of this.items) {
      if (!item.mesh.visible) continue;
      item.age += dt;
      const k = item.age / item.life;
      if (k >= 1) { item.mesh.visible = false; continue; }
      const r = Math.max(0.5, item.radius * (1 - (1 - k) ** 3));
      item.mesh.scale.set(r, r, 1);
      item.mesh.material.uniforms.opacity.value = 0.85 * (1 - k) ** 1.5;
    }
  }

  dispose() {
    for (const item of this.items) {
      item.mesh.parent?.remove(item.mesh);
      item.mesh.material.dispose();
    }
    this.items.length = 0;
    this.geometry.dispose();
  }
}

export function create(ctx) {
  const root = new THREE.Group();
  root.name = 'invasion-destruction';
  ctx.root.add(root);
  const parts = new Parts(root, (x, y, z) => ctx.groundAt(x, y, z));
  const waves = new Shockwaves(root);
  const variants = [wreckGeometry(11), wreckGeometry(29), wreckGeometry(47)];
  const bodyMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0.2, flatShading: true, side: THREE.DoubleSide });
  const glowMaterial = new THREE.MeshBasicMaterial({ color: 0xff6a1e, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
  const wrecks = [], emitters = [], tasks = [], heaps = [];
  // All wrecks are instances: two draw calls per geometry variant instead of two per wreck.
  const wreckMeshes = variants.map(variant => {
    const body = new THREE.InstancedMesh(variant.body, bodyMaterial, CAPS.wrecks);
    body.castShadow = body.receiveShadow = true;
    const glow = new THREE.InstancedMesh(variant.glow, glowMaterial, CAPS.wrecks);
    glow.userData.noShadow = true;
    for (const mesh of [body, glow]) {
      mesh.name = 'invasion-wreck';
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.visible = false;
      root.add(mesh);
    }
    return { body, glow };
  });
  const wreckMatrix = new THREE.Matrix4(), wreckTurn = new THREE.Quaternion();
  const wreckUp = new THREE.Vector3(0, 1, 0), wreckSize = new THREE.Vector3();
  function drawWrecks() {
    for (const { body, glow } of wreckMeshes) body.count = glow.count = 0;
    for (const wreck of wrecks) {
      const { body, glow } = wreckMeshes[wreck.variant];
      wreckMatrix.compose(wreck.position, wreckTurn.setFromAxisAngle(wreckUp, wreck.yaw), wreckSize.set(wreck.width, wreck.height, wreck.width));
      body.setMatrixAt(body.count++, wreckMatrix);
      if (wreck.glowing) glow.setMatrixAt(glow.count++, wreckMatrix);
    }
    for (const pair of wreckMeshes) {
      for (const mesh of [pair.body, pair.glow]) {
        mesh.visible = mesh.count > 0;
        if (mesh.count) mesh.instanceMatrix.needsUpdate = true;
      }
    }
  }
  let lastPhase = null;
  let time = 0;

  /** How high a growing or finished rubble heap has lifted what lies at (x, z), or null. */
  const heapLift = (x, z) => {
    let lift = null;
    for (const heap of heaps) {
      if (Math.hypot(x - heap.x, z - heap.z) > heap.radius * 0.8) continue;
      const k = clamp((time - heap.at) / heap.seconds, 0, 1);
      const top = heap.y + heap.height * 0.75 * k * k * (3 - 2 * k);
      if (lift === null || top > lift) lift = top;
    }
    return lift;
  };

  const distanceTo = (x, z) => {
    const eye = ctx.camera?.position;
    return eye ? Math.hypot(x - eye.x, z - eye.z) : 0;
  };
  const after = (seconds, fn) => {
    if (tasks.length < CAPS.tasks) tasks.push({ at: time + seconds, fn });
  };
  /** A continuous particle source for `seconds`; the oldest of ours makes room. */
  const source = (kind, pos, rate, seconds, params) => {
    const field = ctx.particles;
    if (!field?.addEmitter) return;
    if (emitters.length >= CAPS.emitters) field.removeEmitter(emitters.shift().handle);
    const handle = field.addEmitter({ kind, pos, rate, params, until: seconds });
    if (handle) emitters.push({ handle, field });
  };
  const blast = (x, y, z, radius, style) => ctx.fx?.explosion(x, y, z, radius, style);
  const dust = (x, y, z, count, scale, color) => ctx.fx?.emit('dust', [x, y, z], {
    count, scale, speed: 1.6, life: 1.6, jitter: scale, ...(color ? { color0: color, color1: color } : {}),
  });

  function addWreck(x, y, z, yaw, width, height, life, fire) {
    if (wrecks.length >= CAPS.wrecks) wrecks.shift();
    const position = new THREE.Vector3(x, y - height * 0.06, z);
    wrecks.push({ position, variant: Math.floor(Math.random() * variants.length), yaw, width, glowing: true,
      age: 0, life, fire, y: position.y, height });
    drawWrecks();
  }

  /** Fire, a smoke column and the wreck itself, where the unit came to rest. */
  function burn(x, ground, z, yaw, def, size, boss) {
    const width = boss ? def.radius * 1.35 : Math.max(0.9, def.radius * 1.2);
    const height = boss ? 6.5 : clamp(def.height * 0.42, 0.9, 3);
    const fireSeconds = boss ? 45 : 9 + size * 4;
    addWreck(x, ground, z, yaw, width, height, boss ? BOSS_WRECK_LIFE : WRECK_LIFE, fireSeconds);
    const flames = boss ? 6 : size > 1.5 ? 3 : 2;
    for (let i = 0; i < flames; i++) {
      source('fire', [x + spread(width * 0.55), ground + height * (0.25 + Math.random() * 0.4), z + spread(width * 0.55)],
        boss ? 14 : 8, fireSeconds * (0.7 + Math.random() * 0.3), { scale: 0.75 + size * 0.45, jitter: 0.3 + size * 0.15 });
    }
    source('smokeColumn', [x, ground + height * 0.6, z], boss ? 4.5 : 1.3 + size * 0.5, boss ? 120 : 30 + size * 10,
      { scale: boss ? 2.6 : 0.65 + size * 0.38, jitter: boss ? 3 : 0.5, near: true });
    source('ember', [x, ground + height * 0.5, z], boss ? 22 : 4 + size * 3, fireSeconds, { scale: 1 + size * 0.2, jitter: width * 0.5 });
    dust(x, ground + 0.4, z, Math.round(8 + size * 6), 1 + size * 0.7);
  }

  function unitDied(def, x, y, z, yaw) {
    const ground = ctx.groundAt(x, y, z);
    const far = distanceTo(x, z) > CAPS.range;
    if (def.boss) return bossDied(def, x, ground, z, yaw);
    const size = clamp(def.radius * 0.6 + def.height * 0.18, 0.8, 3.2);
    const air = def.nav === 'air';
    const mid = y + def.height * 0.5;
    if (!far) {
      parts.burst(x, mid, z, Math.round(6 + size * 9), 0.55 + size * 0.45, 0.8 + size * 0.12);
      const pops = 1 + Math.round(size * 1.5);
      for (let i = 0; i < pops; i++) {
        after(0.14 + Math.random() * 0.9, () => blast(x + spread(def.radius), mid + spread(def.height * 0.3), z + spread(def.radius), 1.6 + size * 1.2, 'core'));
      }
    }
    if (air && y - ground > 2) {
      // It comes down burning.
      after(Math.sqrt(2 * (y - ground) / GRAVITY), () => {
        blast(x, ground + 1, z, 3.5 + size * 1.6, 'rocket');
        parts.burst(x, ground + 1, z, Math.round(8 + size * 8), 0.6 + size * 0.4);
        burn(x, ground, z, yaw, def, size, false);
      });
    } else {
      blast(x, ground + 0.8, z, 2.5 + size * 1.9, size > 1.6 ? 'shell' : 'core');
      burn(x, ground, z, yaw, def, size, false);
    }
  }

  function bossDied(def, x, ground, z, yaw) {
    const r = def.radius, h = def.height;
    ctx.fx?.shake(0.55 * clamp(1.4 - distanceTo(x, z) / 180, 0.15, 1));
    for (let i = 0; i < 13; i++) {
      after(0.15 + i * 0.32 + Math.random() * 0.12, () => {
        const k = i / 12, px = x + spread(r), pz = z + spread(r), py = ground + 2 + Math.random() * h * (1 - k * 0.55);
        blast(px, py, pz, 4 + Math.random() * 4 + k * 3, i % 3 ? 'core' : 'shell');
        parts.burst(px, py, pz, 9, 1.6 + k, 1.25);
        ctx.fx?.sparks(px, py, pz, 26, { speed: 16, size: 1.6, life: 0.8 });
        ctx.fx?.shakeAt(px, py, pz, 14);
      });
    }
    after(4.4, () => {
      blast(x, ground + h * 0.35, z, 16, 'shell');
      for (let i = 0; i < 4; i++) blast(x + spread(r * 1.4), ground + 2 + Math.random() * 6, z + spread(r * 1.4), 9, 'rocket');
      waves.spawn(x, ground, z, 85, 2);
      after(0.35, () => waves.spawn(x, ground, z, 55, 1.6));
      parts.burst(x, ground + h * 0.3, z, 90, 2.6, 1.7);
      burn(x, ground, z, yaw, def, 3.2, true);
      for (let i = 0; i < 14; i++) {
        const a = i / 14 * Math.PI * 2;
        dust(x + Math.cos(a) * (r + 5), ground + 0.5, z + Math.sin(a) * (r + 5), 7, 4.5);
      }
      ctx.fx?.shake(clamp(1.5 - distanceTo(x, z) / 200, 0.2, 1));
    });
  }

  function crater(x, y, z, radius) {
    if (distanceTo(x, z) > CAPS.range) return;
    ctx.effects?.impacts?.spawnParticles(x, y + 0.3, z, Math.round(clamp(radius * 9, 12, 48)), 0x54412d,
      { speed: 6 + radius, gravity: 20, size: 0.12 + radius * 0.02, life: 1.6, debris: true, spread: radius * 0.5, radial: 5 });
    dust(x, y + 0.4, z, Math.round(clamp(radius * 4, 6, 26)), 0.9 + radius * 0.5);
    source('smoke', [x, y - 0.5, z], 1.2 + radius * 0.35, 7 + radius * 2.5, { scale: 0.7 + radius * 0.22, jitter: radius * 0.55, alpha: 0.7 });
    if (radius >= 3) source('ember', [x, y - 0.4, z], 3, 6, { jitter: radius * 0.6 });
  }

  function crush(x, y, z, kind) {
    const look = CRUSH[kind];
    if (!look || distanceTo(x, z) > 160) return;
    ctx.effects?.impacts?.spawnParticles(x, y, z, look.count, look.color,
      { speed: look.speed, gravity: 17, size: look.size, life: 1.4, debris: true, spread: 0.9, radial: 4 });
    if (look.dust) dust(x, y, z, look.dust, 1.3, kind === 2 ? DUST_STONE : null);
  }

  function collapse(x, y, z, size) {
    ctx.fx?.shakeAt(x, y + 2, z, size * 2.4);
    dust(x, y + 1, z, Math.round(size * 2), size * 0.45, DUST_STONE);
    // The creak runs first; the cloud belongs to the landing.
    after(0.9, () => {
      for (let i = 0; i < 7; i++) {
        const a = i / 7 * Math.PI * 2;
        dust(x + Math.cos(a) * size * 0.8, y + 0.8, z + Math.sin(a) * size * 0.8, Math.round(3 + size), 1.4 + size * 0.5, DUST_STONE);
      }
      source('dust', [x, y + 1.5, z], 5 + size, 6, { scale: 1 + size * 0.45, jitter: size * 0.9, color0: DUST_STONE, color1: DUST_STONE });
      ctx.fx?.shakeAt(x, y + 1, z, size * 3);
    });
  }

  function rubble(x, y, z, radius, height, ms) {
    if (heaps.length >= CAPS.wrecks) heaps.shift();
    const seconds = ms / 1000, big = radius >= 10;
    heaps.push({ x, y, z, radius, height, seconds, at: time });
    if (distanceTo(x, z) > CAPS.range) return;
    ctx.fx?.shakeAt(x, y + 2, z, radius * 2.2);
    source('dust', [x, y + 1 + height * 0.3, z], 6 + radius, seconds + 1.5,
      { scale: 1 + radius * 0.28, jitter: radius * 0.8, color0: DUST_STONE, color1: DUST_STONE });
    const steps = Math.min(16, Math.ceil(seconds / 0.18));
    for (let i = 0; i < steps; i++) {
      after(i * seconds / steps, () => {
        const k = i / steps, a = Math.random() * Math.PI * 2, out = radius * (0.5 + Math.random() * 0.6);
        dust(x + Math.cos(a) * out, y + 0.6 + height * k * 0.5, z + Math.sin(a) * out, big ? 7 : 4, 1.2 + radius * 0.22, DUST_STONE);
        ctx.effects?.impacts?.spawnParticles(x + spread(radius * 0.6), y + 1 + height * k, z + spread(radius * 0.6), big ? 26 : 10, PART_COLORS[i % 5],
          { speed: 5 + radius * 0.3, gravity: 19, size: 0.14 + radius * 0.012, life: 1.4, debris: true, spread: radius * 0.3, radial: 4 });
      });
    }
    // It settles: a ring of dust rolls off the foot, then the heap smokes.
    after(seconds, () => {
      const puffs = big ? 14 : 7;
      for (let i = 0; i < puffs; i++) {
        const a = i / puffs * Math.PI * 2;
        dust(x + Math.cos(a) * (radius + 1), y + 0.5, z + Math.sin(a) * (radius + 1), big ? 7 : 4, 1.5 + radius * 0.25, DUST_STONE);
      }
      source('smokeColumn', [x, y + height + 0.5, z], big ? 4 : 1.2 + radius * 0.2, big ? 150 : 35 + radius * 6,
        { scale: big ? 2.4 : 0.6 + radius * 0.18, jitter: radius * 0.3, near: true });
      for (let i = 0; i < (big ? 4 : 2); i++) {
        const sx = x + spread(radius * 0.6), sz = z + spread(radius * 0.6);
        source('smoke', [sx, ctx.groundAt(sx, y + height + 24, sz) + 0.4, sz], 1.4, 25 + radius * 3, { scale: 0.7 + radius * 0.11, jitter: 0.7, alpha: 0.7 });
      }
      source('ember', [x, y + height * 0.8, z], 3 + radius * 0.8, 12 + radius, { jitter: radius * 0.5 });
      ctx.fx?.shakeAt(x, y + 2, z, radius * 3);
    });
  }

  /** Deaths whose unit is still playing its collapse; the blasts and the wreck wait for it. */
  const collapsing = [];
  function fallen(def, x, y, z, yaw, quiet) {
    if (!quiet) return unitDied(def, x, y, z, yaw);
    const ground = ctx.groundAt(x, y, z), size = clamp(def.radius * 0.6 + def.height * 0.18, 0.8, 3.2);
    const height = clamp(def.height * 0.42, 0.9, 3);
    addWreck(x, ground, z, yaw, Math.max(0.9, def.radius * 1.2), height, WRECK_LIFE, 0);
    source('smokeColumn', [x, ground + height * 0.6, z], 0.9 + size * 0.4, 25 + size * 8, { scale: 0.6 + size * 0.32, jitter: 0.5, near: true });
    dust(x, ground + 0.4, z, Math.round(8 + size * 6), 1 + size * 0.7);
  }
  function down([, n, code, x, y, z, yaw256], quiet) {
    const def = unitDef(code);
    if (!isLarge(def) || ![x, y, z].every(Number.isFinite)) return;
    const yaw = (yaw256 || 0) * Math.PI / 128;
    const unit = ctx.units?.dying?.get(n);
    if (!unit || collapsing.length >= CAPS.tasks) return fallen(def, x, y, z, yaw, quiet);
    collapsing.push({ n, unit, def, yaw, quiet, at: time });
  }

  const handlers = {
    powerdown(entry) { down(entry, true); },
    rubble([, x, y, z, radius, height, ms]) {
      if ([x, y, z, radius, height, ms].every(Number.isFinite)) rubble(x, y, z, radius, height, ms);
    },
    death(entry) { down(entry, false); },
    boom([, x, y, z, radius]) {
      if (!(radius >= 6) || distanceTo(x, z) > CAPS.range) return;
      source('smoke', [x, ctx.groundAt(x, y, z) + 0.6, z], 2.2, 5 + radius * 0.6, { scale: 0.6 + radius * 0.14, jitter: radius * 0.3 });
    },
    crater([, x, y, z, radius]) { crater(x, y, z, radius); },
    crush([, x, y, z, kind]) { crush(x, y, z, kind); },
    collapse([, x, y, z, size]) { collapse(x, y, z, size); },
  };

  return {
    update(dt) {
      time += dt;
      for (let i = collapsing.length - 1; i >= 0; i--) {
        const c = collapsing[i];
        if (ctx.units.dying.has(c.n) && time - c.at < 10) continue;
        collapsing.splice(i, 1);
        fallen(c.def, c.unit.x, c.unit.y, c.unit.z, c.yaw, c.quiet);
      }
      if (tasks.length) {
        let keep = 0;
        const due = [];
        for (const task of tasks) {
          if (task.at <= time) due.push(task);
          else tasks[keep++] = task;
        }
        tasks.length = keep;
        for (const task of due) task.fn();
      }
      parts.update(dt);
      waves.update(dt);
      for (let i = emitters.length - 1; i >= 0; i--) if (!emitters[i].handle.active) emitters.splice(i, 1);
      if (wrecks.length) {
        glowMaterial.opacity = 0.7 + 0.2 * Math.sin(time * 5.3) + 0.1 * Math.sin(time * 13.7);
        for (let i = wrecks.length - 1; i >= 0; i--) {
          const wreck = wrecks[i];
          wreck.age += dt;
          if (wreck.age >= wreck.life) { wrecks.splice(i, 1); continue; }
          const lift = heaps.length ? heapLift(wreck.position.x, wreck.position.z) : null;
          if (lift !== null && lift > wreck.y) wreck.position.y = wreck.y = lift;
          wreck.glowing = wreck.age < wreck.fire + 8;
          const left = wreck.life - wreck.age;
          if (left < WRECK_SINK) wreck.position.y = wreck.y - wreck.height * 1.3 * (1 - left / WRECK_SINK);
        }
        drawWrecks();
      }
    },
    onEvent(entry) {
      handlers[entry[0]]?.(entry);
    },
    onGameEvent() {},
    onState(state) {
      if (!state) return;
      // A rematch starts on a clean field: the last match's wrecks, fires and debris go.
      if ((lastPhase === 'victory' || lastPhase === 'defeat') && state.phase === 'build' && state.wave === 0) {
        for (const { handle, field } of emitters) field.removeEmitter(handle);
        emitters.length = tasks.length = heaps.length = collapsing.length = 0;
        wrecks.length = 0;
        drawWrecks();
        parts.items.length = 0;
      }
      lastPhase = state.phase ?? null;
    },
    /** Live counts, for captures and tests. */
    stats() {
      return { parts: parts.items.length, wrecks: wrecks.length, emitters: emitters.length, tasks: tasks.length, heaps: heaps.length };
    },
    dispose() {
      for (const { handle, field } of emitters) field.removeEmitter(handle);
      emitters.length = tasks.length = heaps.length = collapsing.length = 0;
      wrecks.length = 0;
      for (const { body, glow } of wreckMeshes) { body.dispose(); glow.dispose(); }
      parts.dispose();
      waves.dispose();
      for (const variant of variants) { variant.body.dispose(); variant.glow.dispose(); }
      bodyMaterial.dispose();
      glowMaterial.dispose();
      root.parent?.remove(root);
    },
  };
}
