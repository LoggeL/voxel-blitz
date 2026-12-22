/**
 * UnitView: renders every Iron Choir unit from `snapshot.units`.
 *
 * field.js draws them, one draw per type and level of detail; a type (unit-type.js) is built on first sight. Unit
 * rows are buffered per unit and sampled at the presented server time, so units move as smoothly as remote players.
 * Units outside the camera frustum are neither posed nor uploaded, and a far one is posed a few times less often than
 * it is moved. A dead unit leaves `units` at once and belongs to deaths.js from then on; what shots do to a living
 * one is battle-damage.js.
 * When a zone with `hp` is destroyed, the model parts listed in the model's `breaks[zoneId]` (default: the part
 * named like the zone) and their children break off as debris and stay hidden; `view.onBreak(unit, zoneId, [x, y, z])`
 * fires for the sparks.
 *
 *   const view = new UnitView({ parent, groundAt, surfaceAt, onBuild, frameHook });
 *     groundAt(x, y, z)         height of the first block at or below y + 1
 *     surfaceAt(x, y, z, out)   the same as a plane { y, sx, sz } on the drawn surface; default groundAt
 *   view.ingest(snapshot.units)                 // { t, rows }, once per snapshot
 *   view.update(dt, { serverTime, camera })     // once per rendered frame
 *   view.hit(id, event) / view.shot(n)          // hit flash and battle damage, recoil clock
 *   view.death(n, code, x, y, z, yaw, impact)   // -> { n, def, x, y, z } | null; impact: see deaths.js
 *   view.kick(x, y, z, radius, speed)           // a blast throws the scrap around it
 *   view.get(n)                                 // presented unit record, or null
 *   view.partPoint(n, part, [x, y, z], out)     // model-space point of a part -> world [x, y, z]
 *   view.aimTargets()                           // [{ id, x, y, z, height, radius }]
 *   view.fx                                     // sink for the effects of damage and death (fx/death-fx.js), or null
 */
import * as THREE from '../../vendor/three.module.js';
import { createUnitMaterial } from './kit.js';
import { UNIT_MODELS } from './models/index.js';
import { UnitType, Poser } from './unit-type.js';
import { UnitField } from './field.js';
import { byLoad } from '../../engine/load-level.js';
import { Deaths, ELITE_FLAG } from './deaths.js';
import { BattleDamage, BATTLE, patchSoot } from './battle-damage.js';
import { isAscended, decodeUnit, unitIdFor, unitNumber, isUnitId, UNIT_STATE } from '../../../../shared/invasion/wire.js';
import { unitDef } from '../../../../shared/invasion/units/index.js';
import { scaledUnitDef } from '../../../../shared/player-hitboxes.js';
import { rememberUnitName } from '../unit-names.js';
import { stepMotion } from './motion.js';
import { ELITE_FX } from './elite/index.js';
import { isPosed } from '../../../../shared/invasion/extras/bestiary.js';

export { UnitType, Poser, ELITE_FLAG };

const SAMPLES = 12;
const EXTRAPOLATE_MS = 150;
const SPAWN_S = 0.7;
/** Seconds between two poses of a unit by distance, for one of a man's size (a tall one looks nearer): moved every frame all the same. */
const POSE_EVERY = [[40, 0], [70, 1 / 45], [110, 1 / 30], [Infinity, 1 / 20]];
/** What projectionMatrix[5] is at a field of view of 75 degrees. */
const WIDE = 1 / Math.tan(75 * Math.PI / 360);
const TOMBSTONE_MS = 15000;
const FLASH_S = 0.16;

const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const smooth = x => { const t = x < 0 ? 0 : x > 1 ? 1 : x; return t * t * (3 - 2 * t); };
const seedOf = n => { const s = Math.sin(n * 12.9898 + 4.1414) * 43758.5453; return s - Math.floor(s); };

const _m = new THREE.Matrix4();
const _v = new THREE.Vector3();
const _frustum = new THREE.Frustum();
const _sphere = new THREE.Sphere();
const _span = { A: null, B: null, k: 1 };
const _hole = { x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0 };

/** The read-only record handed to pose() and frame(); one instance, refilled per unit. */
function createPoseInput() {
  return {
    state: 0, stateTime: 0, speed: 0, vy: 0, walk: 0, aimYaw: 0, aimPitch: 0, hp: 1, parts: 0, seed: 0,
    yaw: 0, x: 0, y: 0, z: 0, mot: null, shotTime: Infinity, hitTime: Infinity, age: 0, dist: 0,
    def: null, n: 0, id: '', flags: 0, data: null, tilt: null, lean: null, _bits: null,
    lost(zoneId) { const bit = this._bits?.get(zoneId); return bit !== undefined && (this.parts >> bit & 1) === 1; },
  };
}

export class UnitView {
  constructor({ parent = null, groundAt = null, surfaceAt = null, onBuild = null, frameHook = null } = {}) {
    this.group = new THREE.Group();
    this.group.name = 'invasion-units';
    parent?.add(this.group);
    const { material, uniforms } = createUnitMaterial();
    this.material = patchSoot(material);
    this.uniforms = uniforms;
    this.groundAt = groundAt;
    this.onBuild = onBuild;
    this.frameHook = frameHook;
    this.onBreak = null;
    /** (unit) => void: takes over a dead unit whose definition says `ownWreck`. */
    this.ownWreck = null;
    this.types = new Map();
    this.units = new Map();
    this.field = new UnitField(this.group);
    this.damage = new BattleDamage(material, this.group);
    this.deaths = new Deaths(this, surfaceAt ?? ((x, y, z, out) => {
      out.y = groundAt ? groundAt(x, y, z) : y;
      out.sx = out.sz = 0;
      return out;
    }));
    this.dying = this.deaths.dying;
    this.wrecks = this.deaths.wrecks;
    this.scrap = this.deaths.scrap;
    this.fx = null;
    this.tombstones = new Map();
    this.poser = new Poser();
    this.input = createPoseInput();
    this.latest = -Infinity;
    this.now = 0;
    this.clock = 0;
    this.frame = 0;
    this.zoom = 1;
    this.stats = { units: 0, visible: 0, dying: 0, wrecks: 0, scrap: 0, bodies: 0, marks: 0, draws: 0 };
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
        type = new UnitType(def, model, this.material, this.group, this.field);
        this.onBuild?.(type);
      } catch (error) {
        console.error(`[invasion] model ${def.id} failed to build`, error);
      }
    }
    this.types.set(def.id, type);
    return type;
  }

  /** Link the programs before the first unit walks into the picture. `target`: what the scene is drawn into, part of the program key. */
  warm(renderer, scene, camera, target = null) {
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    void renderer.compileAsync(this.group, camera, scene).catch(() => {});
    renderer.setRenderTarget(previous);
    this.field.warm(renderer);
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
        const def = scaledUnitDef(base, d.scale, isAscended(d));
        rememberUnitName(d.id, def.name);
        unit = { n: d.n, id: d.id, code: d.code, def, scale: d.scale, type: this.typeFor(base), samples: [], seen: true, goneAt: null,
          born: null, state: d.state, stateSince: t, speed: 0, vx: 0, vy: 0, vz: 0, walk: 0, seed: seedOf(d.n), broken: null,
          marks: null, burn: null, hits: null, hitPart: -1, plates: 0, dist: 0, kept: null, poseAt: 0, unposed: 0, posedState: -1, posedParts: 0,
          shotAt: -Infinity, hitAt: -Infinity, data: {}, x: d.x, y: d.y, z: d.z, yaw: d.yaw,
          hp: d.hp, parts: d.parts, aimYaw: wrap(d.aimYaw - d.yaw), aimPitch: d.aimPitch, visible: false, present: false };
        this.units.set(d.n, unit);
      }
      unit.seen = true;
      unit.goneAt = null;
      unit.flags = d.flags;
      const samples = unit.samples;
      const s = samples.length >= SAMPLES ? samples.shift() : {};
      s.t = t; s.x = d.x; s.y = d.y; s.z = d.z; s.yaw = d.yaw; s.state = d.state; s.hp = d.hp; s.parts = d.parts;
      s.aimYaw = d.aimYaw; s.aimPitch = d.aimPitch;
      if (d.lean) { s.roll = d.roll; s.pitch = d.pitch; s.drop = d.drop; }
      samples.push(s);
    }
    for (const unit of this.units.values()) if (!unit.seen && unit.goneAt === null) unit.goneAt = t;
  }

  /** The two rows around `rt` and how far it is from the first to the second, into _span. */
  _between(unit, rt) {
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
    _span.A = A; _span.B = B; _span.k = k;
    return _span;
  }

  _lean(out, A, B, k) {
    out.roll = A.roll + (B.roll - A.roll) * k; out.pitch = A.pitch + (B.pitch - A.pitch) * k; out.drop = A.drop + (B.drop - A.drop) * k;
    return out;
  }

  /** Where the body of a unit with `lean` is drawn at `rt`: { x, y, z, yaw, roll, pitch, drop }; null without rows. */
  poseAt(unit, rt, out) {
    if (!(unit.samples.at(-1)?.drop >= 0)) return null;
    const { A, B, k } = this._between(unit, rt), kc = Math.min(1, k);
    out.x = A.x + (B.x - A.x) * k; out.y = A.y + (B.y - A.y) * k; out.z = A.z + (B.z - A.z) * k;
    out.yaw = A.yaw + wrap(B.yaw - A.yaw) * kc;
    return this._lean(out, A, B, kc);
  }

  _sample(unit, rt, dt) {
    const { A, B, k } = this._between(unit, rt);
    const x = A.x + (B.x - A.x) * k, y = A.y + (B.y - A.y) * k, z = A.z + (B.z - A.z) * k;
    const kc = Math.min(1, k);
    if (unit.present && dt > 0) {
      const dx = x - unit.x, dz = z - unit.z, moved = Math.hypot(dx, dz);
      if (moved < 4) {
        unit.walk += moved;
        const blend = 1 - Math.exp(-dt * 10);
        unit.speed += (moved / dt - unit.speed) * blend;
        unit.vx += (dx / dt - unit.vx) * blend;
        unit.vy += ((y - unit.y) / dt - unit.vy) * blend;
        unit.vz += (dz / dt - unit.vz) * blend;
      }
    }
    unit.x = x; unit.y = y; unit.z = z;
    unit.yaw = A.yaw + wrap(B.yaw - A.yaw) * kc;
    unit.aimYaw = wrap(A.aimYaw + wrap(B.aimYaw - A.aimYaw) * kc - unit.yaw);
    unit.aimPitch = A.aimPitch + wrap(B.aimPitch - A.aimPitch) * kc;
    if (B.drop !== undefined) this._lean(unit.lean ??= {}, A, B, kc);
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
    u.seed = unit.seed; u.yaw = unit.yaw;
    // In step: everybody walks the same way from the same foot (extras/litany PROCESSION).
    if (unit.step != null) { u.walk = unit.step / size; u.seed = 0; }
    u.x = unit.x; u.y = unit.y; u.z = unit.z;
    u.shotTime = this.clock - unit.shotAt; u.hitTime = this.clock - unit.hitAt;
    u.age = unit.born === null ? 0 : this.clock - unit.born; u.dist = dist;
    u.def = size !== 1 ? unit.type?.def ?? unit.def : unit.def; u.n = unit.n; u.id = unit.id; u.data = unit.data; u._bits = unit.type?.zoneBits ?? null; u.lean = unit.lean ?? null; u.mot = unit.mot ?? null; u.flags = unit.flags | 0; u.tilt = unit.tilt ?? null;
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
    this.uniforms.unitTime.value = this.field.uniforms.unitTime.value = t;
    this.frame = (this.frame + 1) % 1e9;
    this.field.begin(camera);
    // Below 1 through a scope, which brings the units nearer than they stand.
    this.zoom = camera ? Math.min(1, WIDE / camera.projectionMatrix.elements[5]) : 1;
    if (camera) _frustum.setFromProjectionMatrix(_m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    this.damage.begin();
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
      // `pin`: this frame's rider already moved with the body at that time (extras/strider/deck.js).
      this._sample(unit, unit.pin ?? rt, step);
      unit.pin = null;
      if (unit.born === null) unit.born = this.clock;
      const type = unit.type;
      if (!type) continue;
      const fresh = !unit.visible;
      if (!this.inSight(unit, camera)) continue;
      const dist = unit.dist;
      visible++;
      // `hold` = { at (server ms), speed } freezes the animation (EMP STRIKE); the position keeps following the server.
      const hold = unit.hold ?? null;
      const u = this._input(unit, hold ? Math.min(rt, hold.at) : rt, dist);
      if (hold && hold.speed != null) u.speed = hold.speed / (unit.scale || 1);
      let scale = 1, dissolve = 0, boost = 1;
      if (u.age < SPAWN_S) {
        const a = smooth(u.age / SPAWN_S);
        scale = 0.9 + 0.1 * a; dissolve = 1 - a; boost = 1 + 2.5 * (1 - a);
      }
      unit.unposed += step;
      if (fresh || this.clock >= unit.poseAt || this._startled(unit, u)) {
        if (!hold) stepMotion(unit, u, Math.min(0.2, unit.unposed));
        type.evaluate(this.poser, u, hold ? (hold.at / 1000) % 3600 : t, unit.x, unit.y, unit.z, unit.yaw, scale * (unit.scale || 1));
        const every = this._poseEvery(unit);
        // Units that came in together take turns.
        unit.poseAt = every ? this.clock + every * (fresh ? 0.5 + unit.seed : 1) : 0;
        unit.unposed = 0; unit.posedState = unit.state; unit.posedParts = unit.parts;
        if (every) unit.kept = type.keep(this.poser, unit.kept, unit.x, unit.y, unit.z, unit.yaw);
      } else type.carry(this.poser, unit.kept, unit.x, unit.y, unit.z, unit.yaw);
      type.posed = unit; type.posedAt = this.frame;
      this.damage.resolve(unit, type);
      this._plates(unit, type, fresh);
      // The struck part lights up, the rest of the body only a little.
      const flash = u.hitTime < FLASH_S ? (1 - u.hitTime / FLASH_S) * (type.model.flash ?? 0.8) : 0, struck = unit.hitPart;
      const soot = Math.max((1 - unit.hp) * 0.34, type.scorch), elite = isAscended(unit) ? ELITE_FLAG : 0, glow = boost * this.poser.all, burn = unit.burn;
      const { field } = this, count = type.parts.length, at = field.open(count);
      if (at >= 0) {
        for (let i = 0; i < count; i++) {
          if (type.hidden[i] || unit.broken?.has(i)) { field.none(at + i); continue; }
          field.part(at + i, type.world[i].elements, flash && struck >= 0 && struck !== i ? flash * 0.35 : flash, glow * this.poser.g[i], dissolve,
            elite + (burn ? soot + burn[i] * 0.55 : soot));
        }
        field.show(type, at, unit.x, unit.y + unit.def.height / 2, unit.z, type.cullRadius * (unit.scale || 1), dist - unit.def.radius, unit.scale || 1);
      }
      if (unit.marks) this.damage.draw(unit, type, step, dist, 0.85 + 0.25 * Math.sin(this.clock * 7 + unit.seed * 40), dissolve);
      this.runFrame(unit, type, u, step);
    }
    this.deaths.update(step, rt, t, camera);
    const draws = this.damage.end() + this.field.end();
    if (this.tombstones.size) {
      const limit = this.clock - TOMBSTONE_MS / 1000;
      for (const [n, at] of this.tombstones) if (at < limit) this.tombstones.delete(n);
    }
    const stats = this.stats;
    stats.units = this.units.size; stats.visible = visible; stats.dying = this.dying.size;
    stats.wrecks = this.wrecks.length; stats.scrap = this.scrap.length; stats.draws = draws;
    stats.bodies = this.deaths.rigid.awake.length; stats.marks = this.damage.count;
    return stats;
  }

  /** Seconds between two poses of a unit at its distance. */
  _poseEvery(unit) {
    const near = unit.dist * this.zoom * 2 / Math.max(1.6, unit.def.height) * byLoad(1, 1.4, 1.9, 2.6);
    let i = 0;
    while (near > POSE_EVERY[i][0]) i++;
    return POSE_EVERY[i][1];
  }

  /** What happens to a unit shows at once, however far it is. */
  _startled(unit, u) {
    return unit.state !== unit.posedState || unit.parts !== unit.posedParts || u.stateTime < 0.2 || u.shotTime < 0.3 || u.hitTime < 0.3
      || u.age < SPAWN_S || !!unit.tilt || !!unit.lean || !!unit.hits?.length;
  }

  /** Is a unit (or its corpse in the making) on screen? Keeps `visible` and `dist` of the record. */
  inSight(unit, camera, extra = 0) {
    const dist = this.sight(unit.x, unit.y + unit.def.height / 2, unit.z, unit.type.cullRadius * (unit.scale || 1) + extra, camera);
    unit.visible = dist >= 0;
    if (unit.visible) unit.dist = dist;
    return unit.visible;
  }

  /** Distance of a sphere from the camera, or -1 when it is off screen. 0 without a camera. */
  sight(x, y, z, radius, camera) {
    if (!camera) return 0;
    _sphere.center.set(x, y, z);
    _sphere.radius = radius;
    return _frustum.intersectsSphere(_sphere) ? _sphere.center.distanceTo(camera.position) : -1;
  }

  /** The model's own continuous effects, and an ascended unit's. */
  runFrame(unit, type, u, dt) {
    if (!this.frameHook) return;
    if (type.model.frame && !type.frameFailed) {
      try { type.model.frame(u, dt, this.frameHook(unit)); } catch (error) {
        type.frameFailed = true;
        console.error(`[invasion] frame of ${unit.def.id} failed`, error);
      }
    }
    if (isAscended(unit) && !unit.die && !type.eliteFailed) {
      try { ELITE_FX[unit.def.id]?.frame?.(u, dt, this.frameHook(unit)); } catch (error) {
        type.eliteFailed = true;
        console.error(`[invasion] elite frame of ${unit.def.id} failed`, error);
      }
    }
  }

  /** Plates come off as the unit's health passes the thresholds. One that came into view without them just lacks them. */
  _plates(unit, type, quiet) {
    const { thresholds } = BATTLE;
    while (unit.plates < thresholds.length && unit.hp < thresholds[unit.plates]) {
      const part = this.damage.plateOff(unit, type, unit.plates++, _hole);
      if (!quiet) this.fx?.plate(unit, _hole, unit.plates);
      if (part < 0) continue;
      if (!quiet) this.deaths.drop(unit, type, part, 3.2);
      else for (const i of type.branch(part)) (unit.broken ??= new Set()).add(i);
    }
  }

  /** Freeze a unit's current pose into a wreck (`mode` 'wreck') or a short dissolve ('fade'). fx/finale.js wraps this. */
  _wreck(unit, mode, only = null) {
    this.deaths.wreck(unit, mode, only);
  }

  _number(key) {
    return typeof key === 'number' ? key : isUnitId(key) ? unitNumber(key) : -1;
  }

  /** Presented record of a unit (by number or 'choir:<n>'), or null. */
  get(key) {
    return this.units.get(this._number(key)) ?? null;
  }

  /** A `hit` event on a unit: flash, flinch, and with its impact point a hole where it struck. */
  hit(key, event = null) {
    const unit = this.get(key);
    if (!unit) return unit;
    unit.hitAt = this.clock;
    if (event && unit.type) {
      this.damage.hit(unit, event, this.clock);
      // The push goes from where it struck through the body (motion.js).
      const dx = unit.x - event.vx, dz = unit.z - event.vz;
      if (dx * dx + dz * dz > 0.0025) unit.hitDir = Math.atan2(-dx, -dz);
    }
    return unit;
  }

  /** A blast makes the scrap around it jump. */
  kick(x, y, z, radius, speed) {
    return this.deaths.rigid.kick(x, y, z, radius, speed);
  }

  shot(n) {
    const unit = this.get(n);
    if (unit) unit.shotAt = this.clock;
    return unit;
  }

  /** A `death` fx: from here on the unit is deaths.js's. An unknown unit falls apart in its rest pose. */
  death(n, code, x, y, z, yaw, impact = null) {
    if (this.tombstones.has(n)) return null;
    this.tombstones.set(n, this.clock);
    let unit = this.units.get(n);
    if (unit) this.units.delete(n);
    else {
      const def = unitDef(code);
      if (!def) return null;
      unit = { n, id: unitIdFor(n), code, def, type: this.typeFor(def), samples: [], state: UNIT_STATE.IDLE, stateSince: this.now,
        speed: 0, vx: 0, vy: 0, vz: 0, walk: 0, seed: seedOf(n), dist: 0, shotAt: -Infinity, hitAt: -Infinity, data: {}, born: null, broken: null,
        x, y, z, yaw, hp: 0, parts: 0, aimYaw: 0, aimPitch: 0, present: false };
    }
    if (!unit.present && Number.isFinite(x)) { unit.x = x; unit.y = y; unit.z = z; unit.yaw = yaw; }
    rememberUnitName(unit.id, unit.def.name);
    unit.impact = impact;
    this.deaths.start(unit, impact);
    return { n, def: unit.def, x: unit.x, y: unit.y, z: unit.z };
  }

  /** World position of a model-space point on a part (number or name), in the unit's current pose. */
  partPoint(key, part, point = [0, 0, 0], out = [0, 0, 0]) {
    const unit = this.get(key) ?? this.dying.get(this._number(key)), type = unit?.type;
    if (!type) return null;
    const i = typeof part === 'number' ? part : type.index.get(part);
    if (!(i >= 0 && i < type.parts.length)) return null;
    // Usually asked for the unit that was just drawn: its pose is still there.
    if (type.posed !== unit || type.posedAt !== this.frame) {
      const u = this._input(unit, this.now, 0);
      type.evaluate(this.poser, u, (this.now / 1000) % 3600, unit.x, unit.y, unit.z, unit.yaw, unit.scale || 1);
      type.posed = unit; type.posedAt = this.frame;
    }
    _v.set(point[0], point[1], point[2]).applyMatrix4(type.world[i]);
    out[0] = _v.x; out[1] = _v.y; out[2] = _v.z;
    return out;
  }

  /** Live units for aim assist, at their presented position. The array is reused. */
  aimTargets() {
    const out = this._targets;
    let n = 0;
    for (const unit of this.units.values()) {
      if (!unit.present || unit.state === UNIT_STATE.DYING || isPosed(unit.def.id, unit.flags)) continue;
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
    this.deaths.clear();
    this.tombstones.clear();
    this.latest = -Infinity;
    this.field.clear();
    this.field.begin(null);
    this.field.end();
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this.units.clear();
    this.deaths.clear();
    for (const type of this.types.values()) type?.dispose();
    this.types.clear();
    this.damage.dispose();
    this.field.dispose();
    this.material.dispose();
    this.group.parent?.remove(this.group);
  }
}
