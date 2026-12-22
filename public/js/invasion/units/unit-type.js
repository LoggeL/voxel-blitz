/**
 * One Iron Choir unit type on the GPU: its model's parts as instanced meshes, the evaluation of its pose
 * and the part lists the view, the deaths and the battle damage ask for.
 */
import * as THREE from '../../vendor/three.module.js';
import { kit, merge } from './kit.js';
import { applyMotion } from './motion.js';

/** A distant unit drops small parts that do not glow: one part is one draw call per unit type. */
const LOD_KEEP = 4;

const _local = new THREE.Matrix4();
const _root = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const _tilt = new THREE.Quaternion(), _lift = new THREE.Vector3();
const Y = new THREE.Vector3(0, 1, 0);

/** Pose writer handed to model.pose(); reused for every unit. */
export class Poser {
  constructor() {
    this.r = new Float32Array(3 * 64);
    this.t = new Float32Array(3 * 64);
    this.s = new Float32Array(64);
    this.g = new Float32Array(64);
    this.h = new Uint8Array(64);
    this.index = null;
    this.count = 0;
    this.all = 1;
  }

  begin(index, count) {
    this.index = index;
    this.count = count;
    this.all = 1;
    this.r.fill(0, 0, count * 3);
    this.t.fill(0, 0, count * 3);
    this.s.fill(1, 0, count);
    this.g.fill(1, 0, count);
    this.h.fill(0, 0, count);
  }

  _i(part) {
    const i = typeof part === 'number' ? part : this.index.get(part);
    return i >= 0 && i < this.count ? i : -1;
  }

  rot(part, rx, ry, rz) {
    const i = this._i(part);
    if (i < 0) return;
    this.r[i * 3] = rx || 0; this.r[i * 3 + 1] = ry || 0; this.r[i * 3 + 2] = rz || 0;
  }

  move(part, dx, dy, dz) {
    const i = this._i(part);
    if (i < 0) return;
    this.t[i * 3] = dx || 0; this.t[i * 3 + 1] = dy || 0; this.t[i * 3 + 2] = dz || 0;
  }

  scale(part, k) { const i = this._i(part); if (i >= 0) this.s[i] = k; }
  hide(part) { const i = this._i(part); if (i >= 0) this.h[i] = 1; }
  glow(part, k) { const i = this._i(part); if (i >= 0) this.g[i] = k; }
  glowAll(k) { this.all = k; }
}

/** Geometry, instanced meshes and pose evaluation for one unit type. */
export class UnitType {
  constructor(def, model, material, group) {
    this.def = def;
    this.model = model;
    this.material = material;
    this.group = group;
    this.index = new Map();
    this.parts = [];
    this.world = [];
    this.hidden = new Uint8Array(64);
    this.zoneBits = new Map();
    let bit = 0;
    for (const zone of def.zones || []) if (zone.hp) this.zoneBits.set(zone.id, bit++);
    const built = model.build(kit);
    if (!built?.parts?.length || built.parts.length > 64) throw new Error(`model ${def.id}: invalid part list`);
    this.bounds = new THREE.Box3();
    built.parts.forEach((part, i) => {
      if (!(part.parent >= -1 && part.parent < i)) throw new Error(`model ${def.id}: part ${part.name} needs an earlier parent`);
      if (this.index.has(part.name)) throw new Error(`model ${def.id}: duplicate part ${part.name}`);
      const geometry = Array.isArray(part.geometry) ? merge(part.geometry)
        : part.geometry.getAttribute('surf') && part.geometry.index ? part.geometry : merge([part.geometry]);
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();
      this.bounds.union(geometry.boundingBox);
      const size = geometry.boundingSphere.radius;
      const shadow = part.shadow ?? (def.height > 1.5 && size > def.height * 0.16);
      this.index.set(part.name, i);
      this.parts.push({ name: part.name, parent: part.parent, pivot: Float32Array.from(part.pivot || [0, 0, 0]),
        geometry, shadow, mesh: null, fx: null, capacity: 0, count: 0, centre: geometry.boundingSphere.center.clone(), radius: size });
      this.world.push(new THREE.Matrix4());
    });
    const bySize = this.parts.map((part, i) => i).sort((a, b) => this.parts[b].radius - this.parts[a].radius);
    bySize.forEach((i, rank) => {
      const part = this.parts[i], surf = part.geometry.getAttribute('surf');
      let glows = false, flames = 0;
      for (let v = 3; surf && v < surf.array.length; v += 4) {
        if (surf.array[v] > 0.5) glows = true;
        if (surf.array[v] > 2.5) flames++;
      }
      // Nothing but fire or muzzle flash: it is no piece of a wreck.
      part.ghost = !!surf && flames * 4 > surf.array.length * 0.8;
      // Farther than lodRadius / LOD_RATIO the part is a pixel or two and is not drawn.
      part.lodRadius = rank < LOD_KEEP || glows ? Infinity : part.radius;
    });
    const capacity = def.height > 3 ? 4 : 16;
    for (const part of this.parts) this._allocate(part, capacity);
    // The part the others hang on when the unit is a ragdoll: the biggest one without a parent.
    this.trunk = 0;
    this.parts.forEach((part, i) => { if (part.parent < 0 && part.radius > this.parts[this.trunk].radius) this.trunk = i; });
    this.bySize = bySize;
    this.branches = new Map();
    this.poseFailed = false;
    this.breakCache = new Map();
    this.cullRadius = Math.max(def.height * 0.75, def.radius * 1.8, def.span ?? 0) + 1.2;
  }

  /** Part indices that come off when `zoneId` is destroyed: the named parts and everything parented to them. */
  breakParts(zoneId) {
    let out = this.breakCache.get(zoneId);
    if (out) return out;
    const names = this.model.breaks?.[zoneId] ?? (this.index.has(zoneId) ? [zoneId] : []);
    out = [];
    const taken = new Set();
    this.parts.forEach((part, i) => {
      if (names.includes(part.name) || taken.has(part.parent)) { taken.add(i); out.push(i); }
    });
    this.breakCache.set(zoneId, out);
    return out;
  }

  /** `i` and everything parented to it. */
  branch(i) {
    let out = this.branches.get(i);
    if (out) return out;
    out = [i];
    for (let k = i + 1; k < this.parts.length; k++) if (out.includes(this.parts[k].parent)) out.push(k);
    this.branches.set(i, out);
    return out;
  }

  /** What part `i` is joined to in a ragdoll, or -1 for the trunk. */
  joinedTo(i) {
    return i === this.trunk ? -1 : this.parts[i].parent >= 0 ? this.parts[i].parent : this.trunk;
  }

  /**
   * The part a killing hit in `zoneId` may tear off: the part named like the zone, or for "arms" and "legs"
   * one limb of that kind. -1 for the trunk and for anything too big to lose.
   */
  limbOf(zoneId, random = Math.random()) {
    if (!zoneId) return -1;
    let found = this.index.get(zoneId) ?? -1;
    if (found < 0) {
      const id = zoneId.toLowerCase(), side = /r$/i.test(zoneId) ? 'R' : /l$/i.test(zoneId) ? 'L' : random < 0.5 ? 'R' : 'L';
      const kinds = id.startsWith('head') ? ['head'] : id.startsWith('arm') || id.startsWith('gun') ? ['arm', 'upper', 'fore', 'gun']
        : id.startsWith('leg') || id.startsWith('knee') || id.startsWith('shin') ? ['thigh', 'leg', 'femur', 'shin'] : [];
      for (const kind of kinds) {
        const list = this.parts.map((part, i) => i).filter(i => this.parts[i].name.startsWith(kind));
        if (!list.length) continue;
        found = list.find(i => this.parts[i].name.includes(side)) ?? list[0];
        break;
      }
    }
    if (found < 0 || found === this.trunk || this.parts[found].radius > this.parts[this.trunk].radius * 1.15) return -1;
    return found;
  }

  /** The surface of part `i` nearest to a point in part space: { x, y, z, nx, ny, nz } in `out`. */
  surfaceNear(i, x, y, z, out) {
    const geometry = this.parts[i].geometry, p = geometry.getAttribute('position').array, n = geometry.getAttribute('normal').array;
    let best = 0, bd = Infinity;
    for (let v = 0; v < p.length; v += 3) {
      const dx = p[v] - x, dy = p[v + 1] - y, dz = p[v + 2] - z, d = dx * dx + dy * dy + dz * dz;
      if (d < bd) { bd = d; best = v; }
    }
    out.x = p[best]; out.y = p[best + 1]; out.z = p[best + 2];
    out.nx = n[best]; out.ny = n[best + 1]; out.nz = n[best + 2];
    return out;
  }

  _allocate(part, capacity) {
    const previous = part.mesh;
    const mesh = new THREE.InstancedMesh(part.geometry, this.material, capacity);
    mesh.name = `invasion:${this.def.id}:${part.name}`;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.castShadow = part.shadow;
    mesh.receiveShadow = true;
    if (!part.shadow) mesh.userData.noShadow = true;
    const fx = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    fx.setUsage(THREE.DynamicDrawUsage);
    if (previous) {
      mesh.instanceMatrix.array.set(previous.instanceMatrix.array.subarray(0, part.count * 16));
      fx.array.set(part.fx.array.subarray(0, part.count * 4));
      this.group.remove(previous);
      previous.dispose();
    }
    part.geometry.setAttribute('instanceFx', fx);
    mesh.count = part.count;
    mesh.visible = part.count > 0;
    part.mesh = mesh;
    part.fx = fx;
    part.capacity = capacity;
    this.group.add(mesh);
  }

  /** Evaluate model.pose into `poser`, then fill this.world[] with part world matrices. */
  evaluate(poser, u, t, x, y, z, yaw, scale = 1) {
    poser.begin(this.index, this.parts.length);
    if (!this.poseFailed) {
      try {
        this.model.pose(poser, u, t);
        if (u.mot) applyMotion(this, poser, u);
      } catch (error) {
        this.poseFailed = true;
        console.error(`[invasion] pose of ${this.def.id} failed`, error);
      }
    }
    _q.setFromAxisAngle(Y, yaw);
    // A dying heavy sags the way the last shot pushed it.
    if (u.tilt) {
      const { h = 0, lift = 0 } = u.tilt;
      _q.premultiply(_tilt.setFromAxisAngle(_v.set(u.tilt.x, 0, u.tilt.z), u.tilt.a));
      // An extra's body turns about a point `h` metres above its feet and lies `lift` metres higher.
      if (h || lift) { _lift.set(0, h, 0).applyQuaternion(_tilt); x -= _lift.x; y += h - _lift.y + lift; z -= _lift.z; }
    }
    _root.compose(_v.set(x, y, z), _q, _s.setScalar(scale));
    for (let i = 0; i < this.parts.length; i++) {
      const part = this.parts[i], p = part.pivot, r = i * 3, k = poser.s[i];
      this.hidden[i] = poser.h[i] || (part.parent >= 0 && this.hidden[part.parent]) ? 1 : 0;
      _q.setFromEuler(_e.set(poser.r[r], poser.r[r + 1], poser.r[r + 2], 'YXZ'));
      _local.compose(_v.set(p[0] + poser.t[r], p[1] + poser.t[r + 1], p[2] + poser.t[r + 2]), _q, _s.setScalar(k));
      const e = _local.elements;
      e[12] -= e[0] * p[0] + e[4] * p[1] + e[8] * p[2];
      e[13] -= e[1] * p[0] + e[5] * p[1] + e[9] * p[2];
      e[14] -= e[2] * p[0] + e[6] * p[1] + e[10] * p[2];
      this.world[i].multiplyMatrices(part.parent >= 0 ? this.world[part.parent] : _root, _local);
    }
  }

  begin() {
    for (const part of this.parts) part.count = 0;
  }

  push(i, matrix, flash, glow, dissolve, scorch) {
    const part = this.parts[i];
    if (part.count >= part.capacity) this._allocate(part, part.capacity * 2);
    matrix.toArray(part.mesh.instanceMatrix.array, part.count * 16);
    const a = part.fx.array, o = part.count * 4;
    a[o] = flash; a[o + 1] = glow; a[o + 2] = dissolve; a[o + 3] = scorch;
    part.count++;
  }

  end() {
    let draws = 0;
    for (const part of this.parts) {
      const mesh = part.mesh;
      mesh.count = part.count;
      mesh.visible = part.count > 0;
      if (!part.count) continue;
      draws++;
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0, part.count * 16);
      mesh.instanceMatrix.needsUpdate = true;
      part.fx.clearUpdateRanges();
      part.fx.addUpdateRange(0, part.count * 4);
      part.fx.needsUpdate = true;
    }
    return draws;
  }

  dispose() {
    for (const part of this.parts) {
      this.group.remove(part.mesh);
      part.mesh.dispose();
      part.geometry.dispose();
    }
  }
}
