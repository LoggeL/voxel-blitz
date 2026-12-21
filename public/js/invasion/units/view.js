/**
 * UnitView: renders every Iron Choir unit from `snapshot.units`.
 *
 * One InstancedMesh per part per unit type (created on first sight of the type). Unit rows are buffered
 * per unit and sampled at the presented server time, so units move as smoothly as remote players.
 * Units outside the camera frustum are neither posed nor uploaded. A dead unit leaves `units` at once,
 * plays its model's DYING pose for DEATH_S seconds (falling if it died in the air) and then breaks from
 * that pose into a wreck whose parts fall, scorch and dissolve. A heavy or siege unit keeps its biggest few parts:
 * they stay on the field, dark and unmoving, until the match ends or newer scrap pushes them out (SCRAP_CAP).
 * When a zone with `hp` is destroyed, the model parts
 * listed in the model's `breaks[zoneId]` (default: the part named like the zone) and their children break
 * off as debris and stay hidden; `view.onBreak(unit, zoneId, [x, y, z])` fires for the sparks.
 *
 *   const view = new UnitView({ parent, groundAt, onBuild, frameHook });
 *   view.ingest(snapshot.units)                 // { t, rows }, once per snapshot
 *   view.update(dt, { serverTime, camera })     // once per rendered frame
 *   view.hit(id) / view.shot(n)                 // hit flash, recoil clock
 *   view.death(n, code, x, y, z, yaw)           // -> { n, def, x, y, z } | null
 *   view.get(n)                                 // presented unit record, or null
 *   view.partPoint(n, part, [x, y, z], out)     // model-space point of a part -> world [x, y, z]
 *   view.aimTargets()                           // [{ id, x, y, z, height, radius }]
 */
import * as THREE from '../../vendor/three.module.js';
import { kit, merge, createUnitMaterial } from './kit.js';
import { UNIT_MODELS } from './models/index.js';
import { decodeUnit, unitIdFor, unitNumber, isUnitId, UNIT_STATE } from '../../../../shared/invasion/wire.js';
import { unitDef } from '../../../../shared/invasion/units/index.js';
import { scaledUnitDef } from '../../../../shared/player-hitboxes.js';
import { rememberUnitName } from '../unit-names.js';
import { applyMotion, stepMotion } from './motion.js';
import { ELITE_FX } from './elite/index.js';

const SAMPLES = 12;
const EXTRAPOLATE_MS = 150;
const SPAWN_S = 0.7;
const FADE_S = 0.55;
const WRECK_CAP = 28;
/**
 * Draw-call budget: one part is one draw call per unit type. A wreck keeps only its largest parts after
 * WRECK_SHED_AT seconds (the rest dissolve), and a distant unit drops small parts that do not glow.
 */
const WRECK_KEEP = 3, BREAK_KEEP = 2;
const WRECK_SHED_AT = 1.4, WRECK_SHED_FAST = 0.35, WRECK_SHED_S = 0.6;
const LOD_FROM = 40, LOD_RATIO = 0.0042, LOD_KEEP = 4;
const TOMBSTONE_MS = 15000;
/**
 * Scrap: the largest parts of a heavy or siege wreck (not the giant ones, not the specks) are frozen where they
 * lie when the wreck ends. They are pushed with the live units every frame, no simulation, up to SCRAP_CAP
 * pieces for the whole field, oldest out first. A shot-off part of such a unit leaves one piece.
 */
const SCRAP_ARMOR = new Set(['heavy', 'siege']);
const SCRAP_CAP = 40, SCRAP_PER_WRECK = 3, SCRAP_PER_BOSS = 4, SCRAP_PER_BREAK = 1;
const SCRAP_MIN_RADIUS = 0.35, SCRAP_MAX_RADIUS = 4.5;
const SCRAP_FAR = 160, SCRAP_GLOW = 0.04, SCRAP_SCORCH = 1;
const GRAVITY = 16;
/** Added to the scorch channel of an ascended unit's instances (see createUnitMaterial). */
export const ELITE_FLAG = 2;
/** Seconds the DYING pose plays before the unit breaks apart, by unit id (a model's `deathTime` wins). */
const DEATH_S = {
  mite: 1.05, acolyte: 1.35, scythe: 1.35, moth: 1, hound: 1.25, warden: 1.35, cantor: 1.5, deacon: 1.4,
  bellringer: 1.4, stilt: 1.75, censer: 1.6, sexton: 1.75, plowshare: 1.7, abbot: 1.6, organist: 2.3,
  seraph: 1.5, ark: 2.4, cathedral: 6, candle: 0.6, zealot: 1.2,
};
const DEATH_DEFAULT_S = 1;
/** Deaths animating at once; beyond this a unit breaks apart immediately. */
const DYING_CAP = 64;
/** A unit presented as DYING for longer than this played its death alive (api.crash) and breaks on arrival. */
const CRASHED_MS = 250;
const FALL_CAP_S = 4;

const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const smooth = x => { const t = x < 0 ? 0 : x > 1 ? 1 : x; return t * t * (3 - 2 * t); };
const seedOf = n => { const s = Math.sin(n * 12.9898 + 4.1414) * 43758.5453; return s - Math.floor(s); };

/** Where a wreck part is now: its pose matrix spun around its own centre and moved by its drift. */
function wreckMatrix(p, out) {
  const c = p.centre;
  out.makeRotationAxis(_axis.copy(p.axis), p.angle);
  const e = out.elements;
  e[12] = c.x + p.ox - (e[0] * c.x + e[4] * c.y + e[8] * c.z);
  e[13] = c.y + p.oy - (e[1] * c.x + e[5] * c.y + e[9] * c.z);
  e[14] = c.z + p.oz - (e[2] * c.x + e[6] * c.y + e[10] * c.z);
  return out.multiply(p.matrix);
}

const _m = new THREE.Matrix4();
const _local = new THREE.Matrix4();
const _root = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _frustum = new THREE.Frustum();
const _sphere = new THREE.Sphere();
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
      let glows = false;
      for (let v = 3; surf && v < surf.array.length && !glows; v += 4) glows = surf.array[v] > 0.5;
      // Farther than lodRadius / LOD_RATIO the part is a pixel or two and is not drawn.
      part.lodRadius = rank < LOD_KEEP || glows ? Infinity : part.radius;
    });
    const capacity = def.height > 3 ? 4 : 16;
    for (const part of this.parts) this._allocate(part, capacity);
    this.poseFailed = false;
    this.breakCache = new Map();
    this.cullRadius = Math.max(def.height * 0.75, def.radius * 1.8) + 1.2;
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
    _root.compose(_v.set(x, y, z), _q.setFromAxisAngle(Y, yaw), _s.setScalar(scale));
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

/** The read-only record handed to pose() and frame(); one instance, refilled per unit. */
function createPoseInput() {
  return {
    state: 0, stateTime: 0, speed: 0, vy: 0, walk: 0, aimYaw: 0, aimPitch: 0, hp: 1, parts: 0, seed: 0,
    yaw: 0, x: 0, y: 0, z: 0, mot: null, shotTime: Infinity, hitTime: Infinity, age: 0, dist: 0,
    def: null, n: 0, id: '', data: null, _bits: null,
    lost(zoneId) { const bit = this._bits?.get(zoneId); return bit !== undefined && (this.parts >> bit & 1) === 1; },
  };
}

export class UnitView {
  constructor({ parent = null, groundAt = null, onBuild = null, frameHook = null } = {}) {
    this.group = new THREE.Group();
    this.group.name = 'invasion-units';
    parent?.add(this.group);
    const { material, uniforms } = createUnitMaterial();
    this.material = material;
    this.uniforms = uniforms;
    this.groundAt = groundAt;
    this.onBuild = onBuild;
    this.frameHook = frameHook;
    this.onBreak = null;
    this.types = new Map();
    this.units = new Map();
    this.dying = new Map();
    this.wrecks = [];
    this.scrap = [];
    this.tombstones = new Map();
    this.poser = new Poser();
    this.input = createPoseInput();
    this.latest = -Infinity;
    this.now = 0;
    this.clock = 0;
    this.stats = { units: 0, visible: 0, dying: 0, wrecks: 0, scrap: 0, draws: 0 };
    this._scratch = {};
    this._targets = [];
    this._disposed = false;
  }

  /** The UnitType of a def, built on first use. */
  typeFor(def) {
    let type = this.types.get(def.id);
    if (type !== undefined) return type;
    type = null;
    const model = UNIT_MODELS[def.id];
    if (model) {
      try {
        type = new UnitType(def, model, this.material, this.group);
        this.onBuild?.(type);
      } catch (error) {
        console.error(`[invasion] model ${def.id} failed to build`, error);
      }
    }
    this.types.set(def.id, type);
    return type;
  }

  ingest(units) {
    if (this._disposed || !units || !Array.isArray(units.rows) || !Number.isFinite(units.t)) return;
    const t = units.t;
    if (t <= this.latest) return;
    this.latest = t;
    for (const unit of this.units.values()) unit.seen = false;
    for (const row of units.rows) {
      const d = decodeUnit(row, this._scratch);
      if (this.tombstones.has(d.n)) continue;
      let unit = this.units.get(d.n);
      if (unit && unit.code !== d.code) { this.units.delete(d.n); unit = null; }
      if (!unit) {
        const base = unitDef(d.code);
        if (!base) continue;
        const def = scaledUnitDef(base, d.scale);
        rememberUnitName(d.id, def.name);
        unit = { n: d.n, id: d.id, code: d.code, def, scale: d.scale, type: this.typeFor(base), samples: [], seen: true, goneAt: null,
          born: null, state: d.state, stateSince: t, speed: 0, vy: 0, walk: 0, seed: seedOf(d.n), broken: null,
          shotAt: -Infinity, hitAt: -Infinity, data: {}, x: d.x, y: d.y, z: d.z, yaw: d.yaw,
          hp: d.hp, parts: d.parts, aimYaw: wrap(d.aimYaw - d.yaw), aimPitch: d.aimPitch, visible: false, present: false };
        this.units.set(d.n, unit);
      }
      unit.seen = true;
      unit.goneAt = null;
      const samples = unit.samples;
      const s = samples.length >= SAMPLES ? samples.shift() : {};
      s.t = t; s.x = d.x; s.y = d.y; s.z = d.z; s.yaw = d.yaw; s.state = d.state; s.hp = d.hp; s.parts = d.parts;
      s.aimYaw = d.aimYaw; s.aimPitch = d.aimPitch;
      samples.push(s);
    }
    for (const unit of this.units.values()) if (!unit.seen && unit.goneAt === null) unit.goneAt = t;
  }

  _sample(unit, rt, dt) {
    const samples = unit.samples, last = samples.length - 1;
    let b = last;
    while (b > 0 && samples[b - 1].t > rt) b--;
    const B = samples[b], A = b > 0 ? samples[b - 1] : B;
    let k = B.t > A.t ? (rt - A.t) / (B.t - A.t) : 1;
    if (k < 0) k = 0;
    else if (k > 1) {
      // Past the newest row: extend the last segment a little, then hold.
      k = unit.goneAt === null && b === last && B.t > A.t ? 1 + Math.min(rt - B.t, EXTRAPOLATE_MS) / (B.t - A.t) : 1;
    }
    const x = A.x + (B.x - A.x) * k, y = A.y + (B.y - A.y) * k, z = A.z + (B.z - A.z) * k;
    const kc = Math.min(1, k);
    if (unit.present && dt > 0) {
      const dx = x - unit.x, dz = z - unit.z, moved = Math.hypot(dx, dz);
      if (moved < 4) {
        unit.walk += moved;
        const blend = 1 - Math.exp(-dt * 10);
        unit.speed += (moved / dt - unit.speed) * blend;
        unit.vy += ((y - unit.y) / dt - unit.vy) * blend;
      }
    }
    unit.x = x; unit.y = y; unit.z = z;
    unit.yaw = A.yaw + wrap(B.yaw - A.yaw) * kc;
    unit.aimYaw = wrap(A.aimYaw + wrap(B.aimYaw - A.aimYaw) * kc - unit.yaw);
    unit.aimPitch = A.aimPitch + wrap(B.aimPitch - A.aimPitch) * kc;
    const src = rt >= B.t ? B : A;
    if (src.state !== unit.state) { unit.state = src.state; unit.stateSince = src.t; }
    // Before the new mask is stored: the debris is posed with the part still attached.
    const lost = unit.present ? src.parts & ~unit.parts : 0;
    if (unit.type && src.parts && (lost || !unit.present)) this._break(unit, src.parts, lost);
    unit.hp = src.hp; unit.parts = src.parts;
    unit.present = true;
  }

  _break(unit, parts, fresh) {
    const type = unit.type;
    for (const [zoneId, bit] of type.zoneBits) {
      if (!((parts >> bit) & 1)) continue;
      const indices = type.breakParts(zoneId);
      const isFresh = (fresh >> bit) & 1;
      if (isFresh && indices.length) {
        const only = new Set(indices.filter(i => !unit.broken?.has(i)));
        if (only.size) this._wreck(unit, 'wreck', only);
      }
      if (indices.length) {
        unit.broken ??= new Set();
        for (const i of indices) unit.broken.add(i);
      }
      if (!isFresh || !this.onBreak) continue;
      const zone = unit.def.zones.find(z => z.id === zoneId);
      const x = (zone.min[0] + zone.max[0]) / 2, y = (zone.min[1] + zone.max[1]) / 2, z = (zone.min[2] + zone.max[2]) / 2;
      const c = Math.cos(unit.yaw), s = Math.sin(unit.yaw);
      this.onBreak(unit, zoneId, [unit.x + x * c + z * s, unit.y + y, unit.z - x * s + z * c]);
    }
  }

  _input(unit, rt, dist) {
    const u = this.input;
    u.state = unit.state; u.stateTime = unit.die ? unit.die.t : Math.max(0, (rt - unit.stateSince) / 1000);
    // Models pose in their own space: an ascended unit's gait and def are the unscaled ones.
    const size = unit.scale || 1;
    u.speed = unit.speed / size; u.vy = unit.vy / size; u.walk = unit.walk / size;
    u.aimYaw = unit.aimYaw; u.aimPitch = unit.aimPitch; u.hp = unit.hp; u.parts = unit.parts;
    u.seed = unit.seed; u.yaw = unit.yaw; u.x = unit.x; u.y = unit.y; u.z = unit.z;
    u.shotTime = this.clock - unit.shotAt; u.hitTime = this.clock - unit.hitAt;
    u.age = unit.born === null ? 0 : this.clock - unit.born; u.dist = dist;
    u.def = size > 1 ? unit.type?.def ?? unit.def : unit.def; u.n = unit.n; u.id = unit.id; u.data = unit.data; u._bits = unit.type?.zoneBits ?? null; u.mot = unit.mot ?? null;
    return u;
  }

  /** `serverTime` is the presented server time in ms (null before the clock is known). */
  update(dt, { serverTime = null, camera = null } = {}) {
    if (this._disposed) return this.stats;
    const step = Math.min(0.1, Math.max(0, dt || 0));
    this.clock += step;
    let rt = Number.isFinite(serverTime) ? serverTime : this.latest - 100;
    if (!Number.isFinite(rt)) rt = 0;
    this.now = rt;
    const t = (rt / 1000) % 3600;
    this.uniforms.unitTime.value = t;
    for (const type of this.types.values()) type?.begin();
    let cull = false;
    if (camera) {
      _frustum.setFromProjectionMatrix(_m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      cull = true;
    }
    let visible = 0;
    for (const unit of this.units.values()) {
      const samples = unit.samples;
      if (!samples.length) continue;
      if (unit.goneAt !== null && rt >= unit.goneAt) {
        if (unit.present && unit.type) this._wreck(unit, 'fade');
        this.units.delete(unit.n);
        continue;
      }
      if (rt < samples[0].t - 250) { unit.visible = false; continue; }
      this._sample(unit, rt, step);
      if (unit.born === null) unit.born = this.clock;
      const type = unit.type;
      if (!type) continue;
      let dist = 0;
      if (cull) {
        _sphere.center.set(unit.x, unit.y + unit.def.height / 2, unit.z);
        _sphere.radius = type.cullRadius * (unit.scale || 1);
        unit.visible = _frustum.intersectsSphere(_sphere);
        if (!unit.visible) continue;
        dist = _sphere.center.distanceTo(camera.position);
      } else unit.visible = true;
      visible++;
      // `hold` = { at (server ms), speed } freezes the animation (EMP STRIKE); the position keeps following the server.
      const hold = unit.hold ?? null;
      const u = this._input(unit, hold ? Math.min(rt, hold.at) : rt, dist);
      if (hold && hold.speed != null) u.speed = hold.speed / (unit.scale || 1);
      if (!hold) stepMotion(unit, u, step);
      let scale = 1, dissolve = 0, boost = 1;
      if (u.age < SPAWN_S) {
        const a = smooth(u.age / SPAWN_S);
        scale = 0.9 + 0.1 * a; dissolve = 1 - a; boost = 1 + 2.5 * (1 - a);
      }
      type.evaluate(this.poser, u, hold ? (hold.at / 1000) % 3600 : t, unit.x, unit.y, unit.z, unit.yaw, scale * (unit.scale || 1));
      const flash = u.hitTime < 0.16 ? (1 - u.hitTime / 0.16) * 0.75 : 0;
      const scorch = (1 - unit.hp) * 0.28 + (unit.scale > 1 ? ELITE_FLAG : 0), glow = boost * this.poser.all;
      const lod = dist > LOD_FROM ? dist * LOD_RATIO / (unit.scale || 1) : 0;
      for (let i = 0; i < type.parts.length; i++) {
        if (type.hidden[i] || unit.broken?.has(i) || type.parts[i].lodRadius < lod) continue;
        type.push(i, type.world[i], flash, glow * this.poser.g[i], dissolve, scorch);
      }
      if (this.frameHook && type.model.frame && !type.frameFailed) {
        try { type.model.frame(u, step, this.frameHook(unit)); } catch (error) {
          type.frameFailed = true;
          console.error(`[invasion] frame of ${unit.def.id} failed`, error);
        }
      }
      if (unit.scale > 1 && this.frameHook && !type.eliteFailed) {
        try { ELITE_FX[unit.def.id]?.frame?.(u, step, this.frameHook(unit)); } catch (error) {
          type.eliteFailed = true;
          console.error(`[invasion] elite frame of ${unit.def.id} failed`, error);
        }
      }
    }
    if (this.dying.size) this._updateDying(step, rt, t, cull ? camera : null);
    this._updateWrecks(step, cull);
    if (this.scrap.length) this._updateScrap(cull ? camera : null);
    let draws = 0;
    for (const type of this.types.values()) if (type) draws += type.end();
    if (this.tombstones.size) {
      const limit = this.clock - TOMBSTONE_MS / 1000;
      for (const [n, at] of this.tombstones) if (at < limit) this.tombstones.delete(n);
    }
    const stats = this.stats;
    stats.units = this.units.size; stats.visible = visible; stats.dying = this.dying.size;
    stats.wrecks = this.wrecks.length; stats.scrap = this.scrap.length; stats.draws = draws;
    return stats;
  }

  /** Start the death animation of a presented unit. False if it has to break apart at once. */
  _die(unit) {
    const type = unit.type;
    if (!type || !unit.present || type.poseFailed || this.dying.size >= DYING_CAP) return false;
    let t = 0;
    if (unit.state === UNIT_STATE.DYING) {
      const played = this.now - unit.stateSince;
      if (played > CRASHED_MS) return false;
      t = Math.max(0, played / 1000);
    }
    const life = type.model.deathTime ?? DEATH_S[unit.def.id] ?? DEATH_DEFAULT_S;
    if (!(life > t)) return false;
    const air = unit.def.nav === 'air';
    const ground = this.groundAt ? this.groundAt(unit.x, unit.y, unit.z) : unit.y;
    const falls = unit.y - ground > (air ? 0.3 : 0.9);
    unit.die = { t, life, ground, falls, air, landed: null, vy: falls ? Math.min(0, unit.vy) : 0 };
    unit.state = UNIT_STATE.DYING;
    unit.hold = null;
    unit.hp = 0;
    unit.speed = 0;
    unit.vy = unit.die.vy;
    this.dying.set(unit.n, unit);
    return true;
  }

  /** Pose and draw the units playing their death; the finished ones become wrecks. */
  _updateDying(dt, rt, t, camera) {
    for (const unit of this.dying.values()) {
      const die = unit.die, type = unit.type;
      die.t += dt;
      let end = die.life;
      if (die.falls) {
        if (die.landed === null) {
          die.vy -= GRAVITY * dt;
          unit.y = Math.max(die.ground, unit.y + die.vy * dt);
          unit.vy = die.vy;
          if (unit.y <= die.ground) { die.landed = die.t; unit.vy = 0; }
        }
        // A flyer spins all the way down and bursts on the ground; a walker also gets to finish its collapse.
        if (die.landed === null) end = FALL_CAP_S;
        else end = die.air ? die.landed + 0.12 : Math.max(die.life, die.landed + 0.5);
      }
      if (die.t >= end) {
        this.dying.delete(unit.n);
        this._wreck(unit, 'wreck');
        continue;
      }
      let dist = 0;
      if (camera) {
        _sphere.center.set(unit.x, unit.y + unit.def.height / 2, unit.z);
        _sphere.radius = type.cullRadius * (unit.scale || 1) + unit.def.height * 0.4;
        unit.visible = _frustum.intersectsSphere(_sphere);
        if (!unit.visible) continue;
        dist = _sphere.center.distanceTo(camera.position);
      } else unit.visible = true;
      const u = this._input(unit, rt, dist);
      stepMotion(unit, u, dt);
      type.evaluate(this.poser, u, t, unit.x, unit.y, unit.z, unit.yaw, unit.scale || 1);
      const flash = u.hitTime < 0.16 ? (1 - u.hitTime / 0.16) * 0.75 : 0;
      const scorch = 0.28 + 0.27 * smooth(die.t / die.life) + (unit.scale > 1 ? ELITE_FLAG : 0);
      for (let i = 0; i < type.parts.length; i++) {
        if (type.hidden[i] || unit.broken?.has(i)) continue;
        type.push(i, type.world[i], flash, this.poser.all * this.poser.g[i], 0, scorch);
      }
      if (this.frameHook && type.model.frame && !type.frameFailed) {
        try { type.model.frame(u, dt, this.frameHook(unit)); } catch (error) {
          type.frameFailed = true;
          console.error(`[invasion] frame of ${unit.def.id} failed`, error);
        }
      }
    }
  }

  /** Freeze a unit's current pose into a wreck (`mode` 'wreck') or a short dissolve ('fade'). */
  _wreck(unit, mode, only = null) {
    const type = unit.type;
    if (!type) return;
    const u = this._input(unit, this.now, 0);
    type.evaluate(this.poser, u, (this.now / 1000) % 3600, unit.x, unit.y, unit.z, unit.yaw, unit.scale || 1);
    const height = unit.def.height;
    const falls = mode === 'wreck';
    const ground = falls ? (this.groundAt ? this.groundAt(unit.x, unit.y, unit.z) : unit.y) : unit.y;
    const big = Math.min(1, 2.5 / Math.max(2.5, height));
    const played = falls && !only && !!unit.die;
    const calm = played ? 0.5 : 1;
    const parts = [];
    for (let i = 0; i < type.parts.length; i++) {
      if (type.hidden[i] || (only ? !only.has(i) : unit.broken?.has(i))) continue;
      const part = type.parts[i];
      const centre = part.centre.clone().applyMatrix4(type.world[i]);
      const out = _v.set(centre.x - unit.x, 0, centre.z - unit.z);
      const len = out.length() || 1;
      out.multiplyScalar(1 / len);
      const floor = ground + Math.min(part.radius * 0.35, Math.max(0.05, centre.y - ground));
      parts.push({
        i, matrix: type.world[i].clone(), centre, rest: floor - ground,
        ox: 0, oy: 0, oz: 0, angle: 0,
        vx: falls ? (out.x * (0.6 + Math.random() * 1.8) + (Math.random() - 0.5)) * (0.4 + big) * calm : 0,
        vy: falls ? (0.6 + Math.random() * 2.6) * big * calm : 0,
        vz: falls ? (out.z * (0.6 + Math.random() * 1.8) + (Math.random() - 0.5)) * (0.4 + big) * calm : 0,
        axis: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(),
        spin: falls ? (Math.random() * 5 + 1.2) * big * calm : 0,
        lit: played ? Math.min(1, this.poser.all * this.poser.g[i]) : 1,
        floor: played ? Math.min(floor, centre.y) : floor,
      });
    }
    if (this.wrecks.length >= WRECK_CAP) this.wrecks.shift();
    if (!parts.length) return;
    if (falls) {
      const bySize = parts.slice().sort((a, b) => type.parts[b.i].radius - type.parts[a.i].radius);
      const keep = only || height < 2.8 ? BREAK_KEEP : WRECK_KEEP;
      for (let k = keep; k < bySize.length; k++) bySize[k].shed = k < keep + 4 ? WRECK_SHED_AT : WRECK_SHED_FAST;
      if (SCRAP_ARMOR.has(unit.def.armor)) {
        const size = unit.scale || 1;
        const pieces = bySize.filter(p => { const r = type.parts[p.i].radius * size; return r >= SCRAP_MIN_RADIUS && r <= SCRAP_MAX_RADIUS; });
        for (const p of pieces.slice(0, only ? SCRAP_PER_BREAK : unit.def.boss ? SCRAP_PER_BOSS : SCRAP_PER_WRECK)) { p.scrap = true; p.shed = 0; }
      }
    }
    this.wrecks.push({ type, parts, mode, elite: unit.scale > 1, scale: unit.scale || 1, ground,
      x: unit.x, y: unit.y + height / 2, z: unit.z, radius: height + unit.def.radius * 2 + 4, age: 0, scorch: played ? 0.55 : 0, flash: played ? 0.4 : 1,
      life: !falls ? FADE_S : only ? 6 : 10 + Math.min(8, height * 0.5) });
  }

  _updateWrecks(dt, cull = false) {
    for (let w = this.wrecks.length - 1; w >= 0; w--) {
      const wreck = this.wrecks[w];
      wreck.age += dt;
      if (wreck.age >= wreck.life) { this._settle(wreck); this.wrecks.splice(w, 1); continue; }
      let seen = true;
      if (cull) {
        _sphere.center.set(wreck.x, wreck.y, wreck.z);
        _sphere.radius = wreck.radius;
        seen = _frustum.intersectsSphere(_sphere);
      }
      const fade = wreck.mode === 'fade';
      const tail = fade ? wreck.life : Math.min(1.6, wreck.life * 0.4);
      const dissolve = Math.max(0, (wreck.age - (wreck.life - tail)) / tail);
      const scorch = fade ? 0 : Math.min(1, wreck.scorch + wreck.age / 0.35);
      const glow = fade ? 1 : Math.max(0.04, 1 - wreck.age * 1.4);
      const flash = fade ? 0 : Math.max(0, 0.9 - wreck.age * 4) * wreck.flash;
      for (const p of wreck.parts) {
        if (!fade) {
          p.vy -= GRAVITY * dt;
          p.ox += p.vx * dt; p.oy += p.vy * dt; p.oz += p.vz * dt;
          p.angle += p.spin * dt;
          if (p.centre.y + p.oy < p.floor) {
            p.oy = p.floor - p.centre.y;
            p.vy = p.vy < -3 ? -p.vy * 0.22 : 0;
            const drag = Math.exp(-dt * 6);
            p.vx *= drag; p.vz *= drag; p.spin *= drag;
          }
        }
        const shed = p.shed ? (wreck.age - p.shed) / WRECK_SHED_S : 0;
        if (!seen || shed >= 1) continue;
        wreckMatrix(p, _local);
        // Scrap stays whole to the end, where it is handed to _settle.
        wreck.type.push(p.i, _local, flash, glow * p.lit, p.scrap ? 0 : shed > dissolve ? shed : dissolve, scorch + (wreck.elite ? ELITE_FLAG : 0));
      }
    }
  }

  /** A wreck is over: its scrap pieces stay where they lie, on top of whatever has been piled up there since. */
  _settle(wreck) {
    if (wreck.mode !== 'wreck') return;
    for (const p of wreck.parts) {
      if (!p.scrap) continue;
      const part = wreck.type.parts[p.i], c = p.centre;
      let oy = p.oy;
      if (this.groundAt) {
        // The rubble heap of the death rises in the seconds after it (server destruction.js): rest on it, not in it.
        const from = c.y + p.oy + 6, top = this.groundAt(c.x + p.ox, from, c.z + p.oz);
        // groundAt answers `from` itself when the column holds no block.
        if (top < from && top > wreck.ground - 3) oy += Math.min(top + p.rest - (c.y + p.oy), 14);
      }
      p.oy = oy;
      const matrix = wreckMatrix(p, new THREE.Matrix4());
      const radius = part.radius * wreck.scale + 0.2;
      this.scrap.push({ type: wreck.type, i: p.i, matrix, x: c.x + p.ox, y: c.y + oy, z: c.z + p.oz, radius,
        lit: p.lit, scorch: SCRAP_SCORCH + (wreck.elite ? ELITE_FLAG : 0) });
    }
    if (this.scrap.length > SCRAP_CAP) this.scrap.splice(0, this.scrap.length - SCRAP_CAP);
  }

  _updateScrap(camera) {
    const eye = camera?.position;
    for (const piece of this.scrap) {
      if (eye) {
        if ((piece.x - eye.x) ** 2 + (piece.y - eye.y) ** 2 + (piece.z - eye.z) ** 2 > SCRAP_FAR * SCRAP_FAR) continue;
        _sphere.center.set(piece.x, piece.y, piece.z);
        _sphere.radius = piece.radius;
        if (!_frustum.intersectsSphere(_sphere)) continue;
      }
      piece.type.push(piece.i, piece.matrix, 0, SCRAP_GLOW * piece.lit, 0, piece.scorch);
    }
  }

  _number(key) {
    return typeof key === 'number' ? key : isUnitId(key) ? unitNumber(key) : -1;
  }

  /** Presented record of a unit (by number or 'choir:<n>'), or null. */
  get(key) {
    return this.units.get(this._number(key)) ?? null;
  }

  hit(key) {
    const unit = this.get(key);
    if (unit) unit.hitAt = this.clock;
    return unit;
  }

  shot(n) {
    const unit = this.get(n);
    if (unit) unit.shotAt = this.clock;
    return unit;
  }

  /** A `death` fx: the unit plays its death from its presented pose, then breaks into a wreck. Unknown units get a rest-pose wreck. */
  death(n, code, x, y, z, yaw) {
    if (this.tombstones.has(n)) return null;
    this.tombstones.set(n, this.clock);
    let unit = this.units.get(n);
    if (unit) this.units.delete(n);
    else {
      const def = unitDef(code);
      if (!def) return null;
      unit = { n, id: unitIdFor(n), code, def, type: this.typeFor(def), samples: [], state: UNIT_STATE.IDLE, stateSince: this.now,
        speed: 0, vy: 0, walk: 0, seed: seedOf(n), shotAt: -Infinity, hitAt: -Infinity, data: {}, born: null, broken: null,
        x, y, z, yaw, hp: 0, parts: 0, aimYaw: 0, aimPitch: 0, present: false };
    }
    if (!unit.present && Number.isFinite(x)) { unit.x = x; unit.y = y; unit.z = z; unit.yaw = yaw; }
    rememberUnitName(unit.id, unit.def.name);
    if (!this._die(unit)) this._wreck(unit, 'wreck');
    return { n, def: unit.def, x: unit.x, y: unit.y, z: unit.z };
  }

  /** World position of a model-space point on a part (number or name), in the unit's current pose. */
  partPoint(key, part, point = [0, 0, 0], out = [0, 0, 0]) {
    const unit = this.get(key) ?? this.dying.get(this._number(key)), type = unit?.type;
    if (!type) return null;
    const i = typeof part === 'number' ? part : type.index.get(part);
    if (!(i >= 0 && i < type.parts.length)) return null;
    const u = this._input(unit, this.now, 0);
    type.evaluate(this.poser, u, (this.now / 1000) % 3600, unit.x, unit.y, unit.z, unit.yaw, unit.scale || 1);
    _v.set(point[0], point[1], point[2]).applyMatrix4(type.world[i]);
    out[0] = _v.x; out[1] = _v.y; out[2] = _v.z;
    return out;
  }

  /** Live units for aim assist, at their presented position. The array is reused. */
  aimTargets() {
    const out = this._targets;
    let n = 0;
    for (const unit of this.units.values()) {
      if (!unit.present || unit.state === UNIT_STATE.DYING) continue;
      const entry = out[n] ??= {};
      entry.id = unit.id; entry.x = unit.x; entry.y = unit.y; entry.z = unit.z;
      entry.height = unit.def.height; entry.radius = unit.def.radius;
      n++;
    }
    out.length = n;
    return out;
  }

  clear() {
    this.units.clear();
    this.dying.clear();
    this.wrecks.length = 0;
    this.scrap.length = 0;
    this.tombstones.clear();
    this.latest = -Infinity;
    for (const type of this.types.values()) { type?.begin(); type?.end(); }
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this.units.clear();
    this.dying.clear();
    this.wrecks.length = 0;
    this.scrap.length = 0;
    for (const type of this.types.values()) type?.dispose();
    this.types.clear();
    this.material.dispose();
    this.group.parent?.remove(this.group);
  }
}
