/**
 * Torn plating of the Iron Choir: bent plates and struts that fly, bounce, slide and then stay on the field.
 * Two instanced draws. SHARD_CAP pieces, fewer under load; a new one takes the place of the oldest. A piece at rest costs nothing
 * but a rare look at the ground beneath it: a crater takes it along, a rubble heap lifts it.
 *
 *   shards.burst(x, y, z, { count, size, force, dx, dz, vx, vz, up, soot })
 *     dx, dz  direction (unit length) most of them fly in; without it they fly all round
 *     vx, vz  speed they inherit
 *   shards.kick(x, y, z, radius, speed)
 */
import * as THREE from '../../vendor/three.module.js';
import { byLoad } from '../../engine/load-level.js';

export const SHARD_CAP = 480;
const SPLIT = 0.72;              // share of the pool that are plates, the rest struts
const GRAVITY = 19, WATCH = 4, LOOKUPS = 60;
/** Bone ceramic, its shaded side, gunmetal, burnt brass, soot. */
const COLORS = [0xd9cfbb, 0xd0c4ab, 0xb9ae99, 0x3c3f45, 0x2b2d31, 0x8a6a32].map(hex => new THREE.Color(hex));
const spread = r => (Math.random() * 2 - 1) * r;

/** A bent, ragged plate about 1 m across, lying in XZ. */
function plateGeometry() {
  let seed = 31;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const N = 9, rim = [];
  for (let i = 0; i < N; i++) {
    const a = (i + rand() * 0.7) / N * Math.PI * 2, r = 0.3 + rand() * 0.24;
    rim.push([Math.cos(a) * r * 1.25, Math.sin(a) * r * 0.85]);
  }
  const bend = (x, z) => 0.55 * x * x - 0.25 * z * z + 0.12 * x * z, position = [];
  const tri = (a, b, c) => position.push(...a, ...b, ...c);
  for (let i = 0; i < N; i++) {
    const [ax, az] = rim[i], [bx, bz] = rim[(i + 1) % N], T = 0.045;
    const top = [0, T, 0], low = [0, -T, 0];
    const at = [ax, bend(ax, az) + T, az], bt = [bx, bend(bx, bz) + T, bz], al = [ax * 0.96, bend(ax, az) - T, az * 0.96], bl = [bx * 0.96, bend(bx, bz) - T, bz * 0.96];
    tri(top, bt, at); tri(low, al, bl); tri(at, bt, bl); tri(at, bl, al);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/** A buckled strut about 1 m long, lying along X. */
function strutGeometry() {
  const geometry = new THREE.CylinderGeometry(0.07, 0.1, 1, 6, 4).rotateZ(Math.PI / 2).toNonIndexed(), p = geometry.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    p.setY(i, p.getY(i) + 0.14 * Math.cos(x * 4));
    p.setZ(i, p.getZ(i) + 0.08 * Math.sin(x * 7));
  }
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

export class Shards {
  constructor(parent, groundAt) {
    this.groundAt = groundAt;
    this.material = new THREE.MeshStandardMaterial({ roughness: 0.74, metalness: 0.25, flatShading: true });
    const plates = Math.round(SHARD_CAP * SPLIT);
    this.sets = [[plateGeometry(), plates], [strutGeometry(), SHARD_CAP - plates]].map(([geometry, capacity], i) => {
      const mesh = new THREE.InstancedMesh(geometry, this.material, capacity);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
      mesh.count = 0;
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      mesh.userData.noShadow = true;
      mesh.name = i ? 'invasion-shard-struts' : 'invasion-shard-plates';
      parent.add(mesh);
      return { mesh, capacity, items: [], next: 0, from: capacity, to: 0 };
    });
    this.moving = [];
    this.cursor = 0;
    this.matrix = new THREE.Matrix4();
    this.quaternion = new THREE.Quaternion();
    this.euler = new THREE.Euler();
    this.position = new THREE.Vector3();
    this.scale = new THREE.Vector3();
  }

  get count() { return this.sets[0].items.length + this.sets[1].items.length; }

  burst(x, y, z, { count = 6, size = 0.3, force = 1, dx = 0, dz = 0, vx = 0, vz = 0, up = 1, soot = 0.25 } = {}) {
    for (let i = 0; i < count; i++) {
      const set = this.sets[Math.random() < SPLIT ? 0 : 1], strut = set === this.sets[1];
      const room = Math.round(set.capacity * byLoad(1, 0.7, 0.45, 0.25)), slot = set.next < room ? set.next : 0;
      set.next = slot + 1;
      let it = set.items[slot];
      if (!it) { it = { set, slot, moving: false }; set.items[slot] = it; }
      const a = Math.random() * Math.PI * 2, out = (1.5 + Math.random() * 5.5) * force, s = size * (0.35 + Math.random() * Math.random() * 1.15);
      it.x = x + spread(size * 0.6); it.y = y + spread(size * 0.6); it.z = z + spread(size * 0.6);
      it.vx = vx + Math.cos(a) * out * 0.75 + dx * out * 1.2; it.vz = vz + Math.sin(a) * out * 0.75 + dz * out * 1.2;
      it.vy = (2 + Math.random() * 5.5) * force * up;
      it.rx = Math.random() * 6; it.ry = Math.random() * 6; it.rz = Math.random() * 6;
      it.ax = spread(13); it.ay = spread(9); it.az = spread(13);
      it.sx = s * (strut ? 1.4 : 1) * (0.8 + Math.random() * 0.6); it.sy = s * (0.8 + Math.random() * 0.5); it.sz = s * (0.7 + Math.random() * 0.6);
      it.low = strut ? it.sy * 0.09 : it.sy * 0.05;
      it.floor = -Infinity; it.probe = 0; it.tilt = spread(0.16); it.bounces = 0;
      const color = COLORS[strut ? 3 + Math.floor(Math.random() * 3) : Math.floor(Math.random() * 4.4)], shade = 1 - soot * (0.4 + Math.random() * 0.8);
      const c = set.mesh.instanceColor.array, o = slot * 3;
      c[o] = color.r * shade; c[o + 1] = color.g * shade; c[o + 2] = color.b * shade;
      set.mesh.instanceColor.addUpdateRange(o, 3);
      set.mesh.instanceColor.needsUpdate = true;
      set.mesh.count = set.items.length;
      set.mesh.visible = true;
      if (!it.moving) { it.moving = true; this.moving.push(it); }
    }
  }

  _write(it) {
    this.quaternion.setFromEuler(this.euler.set(it.rx, it.ry, it.rz));
    this.matrix.compose(this.position.set(it.x, it.y, it.z), this.quaternion, this.scale.set(it.sx, it.sy, it.sz));
    this.matrix.toArray(it.set.mesh.instanceMatrix.array, it.slot * 16);
    if (it.slot < it.set.from) it.set.from = it.slot;
    if (it.slot >= it.set.to) it.set.to = it.slot + 1;
  }

  update(dt) {
    let looks = LOOKUPS, keep = 0;
    const moving = this.moving;
    for (const it of moving) {
      it.vy -= GRAVITY * dt;
      it.x += it.vx * dt; it.y += it.vy * dt; it.z += it.vz * dt;
      it.rx += it.ax * dt; it.ry += it.ay * dt; it.rz += it.az * dt;
      it.probe -= dt;
      if (it.probe <= 0 && looks > 0 && (it.vy < 0 || it.bounces)) {
        it.probe = 0.12;
        looks--;
        const floor = this.groundAt(it.x, it.y + 1e-3, it.z);
        if (floor > it.y + 0.7 && it.floor > -Infinity) { it.vx *= -0.3; it.vz *= -0.3; it.x += it.vx * dt * 2; it.z += it.vz * dt * 2; }
        else it.floor = floor === it.y + 1e-3 ? -Infinity : floor;
      }
      const low = it.floor + it.low;
      if (it.vy < 0 && it.y < low) {
        it.y = low;
        if (it.vy > -3.2 || ++it.bounces > 3) {
          it.vy = 0;
          const k = Math.exp(-dt * 7);
          it.vx *= k; it.vz *= k; it.ay *= k; it.ax = it.az = 0;
          // It falls onto its flat side.
          const flat = 1 - Math.exp(-dt * 14);
          it.rx += (Math.round(it.rx / Math.PI) * Math.PI + it.tilt - it.rx) * flat;
          it.rz += (Math.round(it.rz / Math.PI) * Math.PI - it.tilt - it.rz) * flat;
          if (it.vx * it.vx + it.vz * it.vz < 0.04) { it.moving = false; this._write(it); continue; }
        } else { it.vy *= -0.3; it.vx *= 0.6; it.vz *= 0.6; it.ax = spread(9); it.az = spread(9); }
      }
      if (it.y < -30) { it.moving = false; it.sx = it.sy = it.sz = 0; }
      this._write(it);
      if (it.moving) moving[keep++] = it;
    }
    moving.length = keep;
    this._watch();
    for (const set of this.sets) {
      if (!set.to) continue;
      const { instanceMatrix } = set.mesh;
      instanceMatrix.addUpdateRange(set.from * 16, (set.to - set.from) * 16);
      instanceMatrix.needsUpdate = true;
      set.from = set.capacity; set.to = 0;
    }
  }

  /** A few resting pieces a frame: is the ground still there? */
  _watch() {
    const total = this.count;
    for (let n = Math.min(WATCH, total); n > 0; n--) {
      this.cursor = (this.cursor + 1) % total;
      const plates = this.sets[0].items, it = this.cursor < plates.length ? plates[this.cursor] : this.sets[1].items[this.cursor - plates.length];
      if (it.moving || !it.sx) continue;
      const from = it.y + 6 + 1e-3, floor = this.groundAt(it.x, from, it.z);
      if (floor === from) continue;
      const rise = floor + it.low - it.y;
      if (rise < -0.3) { it.vx = spread(0.4); it.vz = spread(0.4); it.vy = 0; it.ax = spread(3); it.az = spread(3); it.ay = 0; this._wake(it); }
      else if (rise > 0.3 && it.floor > -Infinity && floor > it.y) { it.y += rise; it.floor = floor; this._write(it); }
    }
  }

  _wake(it) { it.moving = true; it.probe = 0; it.bounces = 0; this.moving.push(it); }

  kick(x, y, z, radius, speed, most = 40) {
    for (const set of this.sets) {
      for (const it of set.items) {
        if (it.moving || !it.sx) continue;
        const dx = it.x - x, dy = it.y - y, dz = it.z - z, d = Math.hypot(dx, dy, dz);
        if (d > radius) continue;
        const k = speed * (1 - 0.7 * d / radius) * (0.6 + Math.random() * 0.6), l = 1 / Math.max(0.3, d);
        it.vx = dx * l * k; it.vz = dz * l * k; it.vy = k * 0.9; it.ax = spread(12); it.ay = spread(9); it.az = spread(12);
        this._wake(it);
        if (--most <= 0) return;
      }
    }
  }

  clear() {
    for (const set of this.sets) { set.items.length = 0; set.next = 0; set.mesh.count = 0; set.mesh.visible = false; }
    this.moving.length = 0;
  }

  dispose() {
    this.clear();
    for (const { mesh } of this.sets) { mesh.parent?.remove(mesh); mesh.dispose(); mesh.geometry.dispose(); }
    this.material.dispose();
  }
}
