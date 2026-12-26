/**
 * Routes the core `inv_fx` entries to visuals and owns `ctx.fx`, the effect helpers every other
 * Invasion module and every unit model uses.
 *
 *   ['shot', n, fx, fy, fz, tx, ty, tz, style]   muzzle flash + tracer + sparks at the end, recoil clock
 *   ['boom', x, y, z, radius, style]             ExplosionFX blast + camera shake
 *   ['telegraph', x, y, z, radius, ms, style]    ground ring that fills up over `ms`; an optional 8th
 *   value is a key, and ['tend', key] takes the ring away early (the windup was cancelled)
 *   ['death', n, code, x, y, z, yaw256, dir256, cause, over, zone]   how it goes down: units/deaths.js, its effects: death-fx.js
 *   ['custom', n, code, name, ...args]           -> UNIT_MODELS[id].custom(name, args, modelContext)
 *   ['lob', n, fx, fy, fz, tx, ty, tz, ms, style]           glowing shell on a parabola with a smoke trail
 *   ['missile', n, id, fx, fy, fz, tx, ty, tz, speed, style] rocket in flight; steered by
 *   ['mpos', id, x, y, z, dx, dy, dz] (homing) and removed by ['mend', id]
 * A destroyed part of a unit (UnitView.onBreak) throws sparks, chips and smoke.
 *
 * ctx.fx
 *   tracer(from, to, style, { flash = true })    from/to are [x, y, z]
 *   explosion(x, y, z, radius, style)
 *   sparks(x, y, z, count, { color, speed, size, life })
 *   shards(x, y, z, count, size)                 tumbling ceramic chips, gone after a second
 *   plates(x, y, z, options)                     torn plating that stays on the field (fx/shards.js)
 *   blast(x, y, z, radius, style, force)         an explosion within the ration of a mass death (death-fx.js)
 *   emit(kind, pos, params)                      ParticleField preset (smoke, fire, dust, ember, ...)
 *   telegraph(x, y, z, radius, ms, style, key)
 *   shake(amount) / shakeAt(x, y, z, radius)
 *   registerStyle(name, { color, width, len, blast })   add or override a style
 *   style(name)                                  the resolved style record
 *
 * modelContext (the ctx argument of model.custom() and model.frame()):
 *   { n, id, def, unit, ctx, fx, THREE, partPoint(part, [x, y, z]) -> world [x, y, z] | null }
 */
import * as THREE from '../../vendor/three.module.js';
import { BLAST_STYLE } from '../../weapons/explosion-fx.js';
import { unitIdFor } from '../../../../shared/invasion/wire.js';
import { unitDef } from '../../../../shared/invasion/units/index.js';
import { UNIT_MODELS } from '../units/models/index.js';
import { rememberUnitName } from '../unit-names.js';
import { SeekerModels } from './seekers.js';
import { Shards } from './shards.js';
import { createDeathFx } from './death-fx.js';

const DEFAULT_STYLES = {
  default: { color: '#ffc070', width: 1.6, len: 16, blast: 'frag' },
  bolt: { color: '#ffab3a', width: 1.7, len: 12, blast: 'bolt' },
  shell: { color: '#ffd08a', width: 2.6, len: 22, blast: 'shell' },
  rocket: { color: '#ff8a3a', width: 2.6, len: 14, blast: 'rocket' },
  mortar: { color: '#ffb060', width: 2.3, len: 10, blast: 'shell' },
  arc: { color: '#9fd8ff', width: 2.0, len: 30, blast: 'pulse' },
  beam: { color: '#ffd27a', width: 3.6, len: 90, blast: 'pulse' },
  flame: { color: '#ff6a1e', width: 3.0, len: 8, blast: 'seed' },
  bell: { color: '#ffcf70', width: 2.2, len: 12, blast: 'pulse' },
  core: { color: '#ff6a1e', width: 2.2, len: 12, blast: 'frag' },
  stomp: { color: '#ff9a3a', width: 2.2, len: 10, blast: 'shell' },
  smoke: { color: '#b9c0c4', width: 2, len: 8, blast: 'pulse' },
  // At aircraft: the seekers fly as models (seekers.js); flak draws long, thick, pinned
  // incendiary tracers from muzzle to sky plus flying GPU comets so pilots can spot the gun immediately.
  seeker: { color: '#ff8a3a', width: 2.6, len: 14, blast: 'rocket' },
  flak: { color: '#ff6e1a', width: 3.6, len: 220, life: 0.28, pinned: true, flashScale: 2.5, blast: 'seed' },
};

/** High-visibility flak flying tracer tuning (used with ctx.far GPU pools when present). */
export const FLAK_TRACER = Object.freeze({
  speed: 240,
  tailSeconds: 0.11,
  minWidth: 0.09,
  muzzleFlashSize: 3.6,
  muzzleFlashLife: 0.2,
  burstFlashSize: 5.8,
  burstFlashLife: 0.26,
  burstCloudSize: 4.8,
  burstCloudLife: 4.2,
});

const SPARK = 0xffc061;
const SHARD = 0xe6ddca;
const TELEGRAPH_POOL = 32;

const RING_VERTEX = `
varying vec2 vRing;
void main() {
  vRing = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}`;
const RING_FRAGMENT = `
uniform vec3 color;
uniform float progress;
uniform float opacity;
uniform float radius;
varying vec2 vRing;
void main() {
  float d = length( vRing );
  if ( d > 1.0 ) discard;
  float edge = 0.09 / max( radius * 0.35, 1.0 );
  float rim = smoothstep( 1.0 - edge * 2.0, 1.0 - edge, d ) * ( 1.0 - smoothstep( 1.0 - edge * 0.35, 1.0, d ) );
  float sweep = smoothstep( progress - edge, progress, d ) * ( 1.0 - smoothstep( progress, progress + edge, d ) );
  float fill = step( d, progress ) * ( 0.16 + 0.22 * d / max( progress, 0.05 ) );
  float a = ( rim * 0.95 + sweep * 0.8 + fill + 0.07 ) * opacity;
  gl_FragColor = vec4( color, a );
}`;

class Telegraphs {
  constructor(parent) {
    this.group = new THREE.Group();
    this.group.name = 'invasion-telegraphs';
    parent?.add(this.group);
    this.geometry = new THREE.PlaneGeometry(2, 2);
    this.items = [];
  }

  _take() {
    let item = this.items.find(i => !i.mesh.visible);
    if (item) return item;
    if (this.items.length >= TELEGRAPH_POOL) return this.items.reduce((a, b) => (a.age / a.life > b.age / b.life ? a : b));
    const material = new THREE.ShaderMaterial({
      uniforms: { color: { value: new THREE.Color() }, progress: { value: 0 }, opacity: { value: 1 }, radius: { value: 1 } },
      vertexShader: RING_VERTEX, fragmentShader: RING_FRAGMENT,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(this.geometry, material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.renderOrder = 3;
    mesh.userData.noShadow = true;
    mesh.visible = false;
    this.group.add(mesh);
    item = { mesh, age: 0, life: 1 };
    this.items.push(item);
    return item;
  }

  spawn(x, y, z, radius, ms, color, key = null) {
    if (![x, y, z].every(Number.isFinite)) return;
    const item = this._take();
    item.key = key;
    item.age = 0;
    item.life = Math.max(0.15, (Number(ms) || 1000) / 1000);
    const r = Math.max(0.3, Number(radius) || 1);
    item.mesh.position.set(x, y + 0.06, z);
    item.mesh.scale.set(r, r, 1);
    const u = item.mesh.material.uniforms;
    u.color.value.set(color);
    u.radius.value = r;
    u.progress.value = 0;
    u.opacity.value = 0;
    item.mesh.visible = true;
  }

  cancel(key) {
    if (key == null) return;
    for (const item of this.items) if (item.key === key) item.mesh.visible = false;
  }

  update(dt) {
    for (const item of this.items) {
      if (!item.mesh.visible) continue;
      item.age += dt;
      const k = item.age / item.life, u = item.mesh.material.uniforms;
      if (k >= 1.12) { item.mesh.visible = false; continue; }
      u.progress.value = Math.min(1, k);
      u.opacity.value = Math.min(1, item.age * 8) * (k > 1 ? 1 - (k - 1) / 0.12 : 1);
    }
  }

  dispose() {
    for (const item of this.items) item.mesh.material.dispose();
    this.items.length = 0;
    this.geometry.dispose();
    this.group.parent?.remove(this.group);
  }
}

const PROJECTILE_POOL = 96;
const TRAIL_S = 0.06;
const FORWARD = new THREE.Vector3(0, 0, -1);

/** Shells and missiles of the Choir while they fly. Damage is the server's; this only draws. */
class Projectiles {
  constructor(parent) {
    this.group = new THREE.Group();
    this.group.name = 'invasion-projectiles';
    parent?.add(this.group);
    this.geometry = new THREE.IcosahedronGeometry(1, 1);
    this.seekers = new SeekerModels(this.group);
    this.items = [];
    this.dir = new THREE.Vector3();
  }

  _take() {
    let item = this.items.find(i => !i.mesh.visible);
    if (item) return item;
    if (this.items.length >= PROJECTILE_POOL) return this.items.reduce((a, b) => (a.age > b.age ? a : b));
    const material = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    const mesh = new THREE.Mesh(this.geometry, material);
    mesh.userData.noShadow = true;
    mesh.visible = false;
    this.group.add(mesh);
    item = { mesh, age: 0 };
    this.items.push(item);
    return item;
  }

  _spawn(spec, color, size) {
    const item = this._take();
    this._bare(item);
    Object.assign(item, { age: 0, trail: 0, id: null }, spec);
    item.mesh.material.color.set(color);
    item.mesh.scale.set(size, size, size * 2.6);
    item.mesh.position.set(item.x, item.y, item.z);
    item.mesh.visible = true;
  }

  lob(from, to, ms, color) {
    if (![...from, ...to].every(Number.isFinite)) return;
    const dist = Math.hypot(to[0] - from[0], to[2] - from[2]);
    this._spawn({ kind: 'lob', from, to, x: from[0], y: from[1], z: from[2], life: Math.max(0.2, (Number(ms) || 1500) / 1000),
      arc: Math.min(34, 5 + dist * 0.32) }, color, 0.28);
  }

  /** Give back the model of a record that ends or is used again. */
  _bare(item) {
    if (item.model) this.seekers.give(item.model);
    item.model = null;
  }

  missile(id, from, to, speed, color, model = false) {
    if (![...from, ...to].every(Number.isFinite)) return;
    const d = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]) || 1;
    this._spawn({ kind: 'missile', x: from[0], y: from[1], z: from[2], speed: Number(speed) || 30, life: 8.5,
      dx: (to[0] - from[0]) / d, dy: (to[1] - from[1]) / d, dz: (to[2] - from[2]) / d }, color, 0.2);
    const item = this.items.find(i => i.mesh.visible && i.kind === 'missile' && i.age === 0 && i.id === null);
    item.id = id;
    if (!model) return;
    // The glowing ball stays as the light in its tail.
    item.model = this.seekers.take();
    item.gone = 0;
    item.mesh.scale.setScalar(0.16);
  }

  _find(id) { return this.items.find(i => i.mesh.visible && i.kind === 'missile' && i.id === id); }

  steer(id, x, y, z, dx, dy, dz) {
    const item = this._find(id);
    if (item) Object.assign(item, { x, y, z, dx, dy, dz });
  }

  end(id) {
    const item = this._find(id);
    if (!item) return;
    item.mesh.visible = false;
    this._bare(item);
  }

  update(dt, fx) {
    for (const item of this.items) {
      if (!item.mesh.visible) continue;
      item.age += dt;
      if (item.age >= item.life) { item.mesh.visible = false; this._bare(item); continue; }
      const p = item.mesh.position;
      if (item.kind === 'lob') {
        const k = item.age / item.life, a = item.from, b = item.to;
        item.x = a[0] + (b[0] - a[0]) * k;
        item.y = a[1] + (b[1] - a[1]) * k + item.arc * 4 * k * (1 - k);
        item.z = a[2] + (b[2] - a[2]) * k;
        this.dir.set(b[0] - a[0], b[1] - a[1] + item.arc * 4 * (1 - 2 * k), b[2] - a[2]);
      } else {
        item.x += item.dx * item.speed * dt; item.y += item.dy * item.speed * dt; item.z += item.dz * item.speed * dt;
        this.dir.set(item.dx, item.dy, item.dz);
      }
      p.set(item.x, item.y, item.z);
      if (this.dir.lengthSq() > 1e-8) item.mesh.quaternion.setFromUnitVectors(FORWARD, this.dir.normalize());
      if (item.model) {
        item.model.position.copy(p);
        item.model.quaternion.copy(item.mesh.quaternion);
        this.seekers.fly(item, dt, fx);
        p.addScaledVector(this.dir, -1);
        continue;
      }
      item.trail -= dt;
      if (item.trail <= 0) {
        item.trail = TRAIL_S;
        fx.emit('smoke', [item.x, item.y, item.z], { count: 1, scale: 0.35 });
      }
    }
  }

  dispose() {
    for (const item of this.items) item.mesh.material.dispose();
    this.items.length = 0;
    this.seekers.dispose();
    this.geometry.dispose();
    this.group.parent?.remove(this.group);
  }
}

/** The shared effect helpers, bound to the live FX systems behind `ctx`. */
export function createFx(ctx, telegraphs) {
  const styles = new Map(Object.entries(DEFAULT_STYLES));
  const direction = new THREE.Vector3();
  const style = name => styles.get(name) ?? styles.get('default');
  let flakSeq = 0;
  const fx = {
    style,
    registerStyle(name, spec) {
      styles.set(name, { ...style(name), ...spec });
    },
    tracer(from, to, name = 'default', { flash = true } = {}) {
      const tracers = ctx.effects?.tracers;
      direction.set(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
      const length = direction.length();
      if (!(length > 0.01)) return;
      direction.multiplyScalar(1 / length);
      const s = style(name);
      const flak = name === 'flak';
      if (tracers) {
        const tracerDef = { color: s.color, width: s.width, len: s.len, ...(s.life > 0 ? { life: s.life } : {}), ...(s.pinned ? { pinned: true } : {}) };
        tracers.spawnTracer(from, direction, Math.min(length, s.len), { tracer: tracerDef }, null, 1, 0, !!s.pinned);
        if (flash) tracers.spawnFlash(from, [direction.x, direction.y, direction.z], 0, s.flashScale ?? 1);
      }
      if (!flak) return;
      // Air-readable flak layer: alternating crimson/amber flying comet + bright ground muzzle flare
      // + subtle muzzle/mid-air smoke wisps so pilots can trace incoming AA fire straight back to its gun.
      const seq = flakSeq++;
      const far = ctx.far;
      if (far) {
        const flight = Math.max(0.08, length / FLAK_TRACER.speed);
        const kind = seq % 2 === 0 && far.DEFENDER != null ? far.DEFENDER : far.CHOIR;
        far.tracer(
          kind,
          from[0], from[1], from[2],
          far.clock,
          direction.x * FLAK_TRACER.speed, direction.y * FLAK_TRACER.speed, direction.z * FLAK_TRACER.speed,
          flight,
          0,
          Math.min(FLAK_TRACER.tailSeconds, Math.max(0.06, flight * 0.45)),
          FLAK_TRACER.minWidth,
        );
        if (flash) far.burst(far.FLASH, from[0], from[1], from[2], far.clock, FLAK_TRACER.muzzleFlashLife, FLAK_TRACER.muzzleFlashSize);
      }
      if (flash && seq % 2 === 0) {
        fx.emit('smoke', from, { count: 2, dir: [direction.x, direction.y, direction.z], speed: 1.4, scale: 0.9 });
      }
      if (length > 24 && seq % 3 === 0) {
        const mid = [from[0] + direction.x * length * 0.48, from[1] + direction.y * length * 0.48, from[2] + direction.z * length * 0.48];
        fx.emit('smoke', mid, { count: 1, scale: 0.95, speed: 0.35, color0: [0.16, 0.14, 0.13], color1: [0.28, 0.25, 0.23] });
      }
    },
    explosion(x, y, z, radius = 3, name = 'default') {
      const explosions = ctx.effects?.projectiles?.explosions;
      explosions?.spawn(x, y, z, BLAST_STYLE[style(name).blast] ?? BLAST_STYLE.frag, radius, ctx.camera?.position ?? null);
      fx.shakeAt(x, y, z, radius);
    },
    sparks(x, y, z, count = 6, { color = SPARK, speed = 6, size = 0.95, life = 0.34 } = {}) {
      ctx.effects?.impacts?.spawnParticles(x, y, z, count, color, { speed, gravity: 18, size, life, sparks: true });
    },
    shards(x, y, z, count = 10, size = 0.09) {
      ctx.effects?.impacts?.spawnParticles(x, y, z, count, SHARD, { speed: 5.5, gravity: 20, size, life: 1.3, debris: true, spread: size * 4, radial: 4 });
    },
    emit(kind, pos, params) {
      return ctx.particles?.emit(kind, pos, params) ?? 0;
    },
    telegraph(x, y, z, radius, ms, name = 'default', key = null) {
      telegraphs?.spawn(x, y, z, radius, ms, style(name).color, key);
    },
    /** The ring with that key goes out early. */
    tend(key) { telegraphs?.cancel(key); },
    shake(amount) {
      ctx.cameraShake?.add(amount);
    },
    shakeAt(x, y, z, radius = 3) {
      ctx.cameraShake?.addExplosion([x, y, z], radius, ctx.camera);
    },
  };
  return fx;
}

export function create(ctx) {
  const telegraphs = new Telegraphs(ctx.root);
  const fx = createFx(ctx, telegraphs);
  ctx.fx = fx;
  const shards = new Shards(ctx.root, (x, y, z) => (ctx.groundAt ? ctx.groundAt(x, y, z) : y));
  const deathFx = createDeathFx(ctx, fx, shards);
  fx.plates = (x, y, z, options) => shards.burst(x, y, z, options);
  fx.blast = deathFx.blast;
  if (ctx.units) ctx.units.fx = deathFx;
  /** What lies around jumps when something goes off next to it. */
  const kick = (x, y, z, radius) => {
    if (!(radius >= 1.5)) return;
    const speed = Math.min(9, 2.5 + radius * 0.8);
    ctx.units?.kick(x, y, z, radius * 1.1, speed);
    shards.kick(x, y, z, radius * 1.2, speed);
  };
  let lastPhase = null;
  const contexts = new Map();
  const failed = new Set();

  const modelContext = (n, def) => {
    let entry = contexts.get(def.id);
    if (!entry) {
      entry = { n: 0, id: '', def, unit: null, ctx, fx, THREE,
        partPoint(part, point) { return ctx.units.partPoint(this.n, part, point, []); } };
      contexts.set(def.id, entry);
    }
    entry.n = n; entry.id = unitIdFor(n); entry.unit = ctx.units.get(n);
    return entry;
  };
  if (ctx.units) ctx.units.frameHook = unit => modelContext(unit.n, unit.def);
  const projectiles = new Projectiles(ctx.root);
  if (ctx.units) ctx.units.onBreak = (unit, zoneId, [x, y, z]) => {
    const big = Math.min(4, Math.max(1, unit.def.height / 2));
    fx.sparks(x, y, z, Math.round(12 * big), { speed: 7, size: 1 + big * 0.15, life: 0.5 });
    fx.shards(x, y, z, Math.round(7 * big), 0.06 + big * 0.03);
    fx.emit('smoke', [x, y, z], { count: Math.round(3 * big), scale: 0.5 * big });
  };

  const handlers = {
    shot([, n, fxX, fxY, fxZ, tx, ty, tz, style]) {
      ctx.units.shot(n);
      fx.tracer([fxX, fxY, fxZ], [tx, ty, tz], style);
      fx.sparks(tx, ty, tz, 3, { speed: 4, size: 0.7, life: 0.22 });
    },
    lob([, n, fxX, fxY, fxZ, tx, ty, tz, ms, style]) {
      ctx.units.shot(n);
      fx.sparks(fxX, fxY, fxZ, 6, { speed: 4, size: 0.9, life: 0.3 });
      projectiles.lob([fxX, fxY, fxZ], [tx, ty, tz], ms, fx.style(style).color);
    },
    missile([, n, id, fxX, fxY, fxZ, tx, ty, tz, speed, style]) {
      ctx.units.shot(n);
      fx.sparks(fxX, fxY, fxZ, 6, { speed: 4, size: 0.9, life: 0.3 });
      projectiles.missile(id, [fxX, fxY, fxZ], [tx, ty, tz], speed, fx.style(style).color, style === 'seeker');
    },
    mpos([, id, x, y, z, dx, dy, dz]) {
      projectiles.steer(id, x, y, z, dx, dy, dz);
    },
    mend([, id]) {
      projectiles.end(id);
    },
    boom([, x, y, z, radius, style]) {
      fx.explosion(x, y, z, radius, style);
      // A fused flak shell in the sky leaves a crisp incendiary flash and a lingering dark flak cloud.
      if (style === 'flak') {
        const far = ctx.far;
        if (far) {
          far.burst(far.FLASH, x, y, z, far.clock, FLAK_TRACER.burstFlashLife, FLAK_TRACER.burstFlashSize);
          far.burst(far.FLAK, x, y, z, far.clock, FLAK_TRACER.burstCloudLife, FLAK_TRACER.burstCloudSize,
            (Math.random() - 0.5) * 1.4, (Math.random() - 0.3) * 0.9, (Math.random() - 0.5) * 1.4);
        }
        fx.emit('smoke', [x, y, z], { count: 7, scale: 1.7, speed: 0.9, spread: 1, color0: [0.06, 0.055, 0.055], color1: [0.18, 0.16, 0.15] });
        fx.sparks(x, y, z, 8, { color: 0xffa030, speed: 7, size: 0.85, life: 0.34 });
        return;
      }
      kick(x, y, z, radius);
    },
    crater([, x, y, z, radius]) { kick(x, y, z, radius * 1.4); },
    telegraph([, x, y, z, radius, ms, style, key]) {
      fx.telegraph(x, y, z, radius, ms, style, key);
    },
    tend([, key]) {
      telegraphs.cancel(key);
    },
    death([, n, code, x, y, z, yaw256, dir256, cause, over, zone]) {
      ctx.units.death(n, code, x, y, z, (yaw256 || 0) * Math.PI / 128,
        { dir: dir256 >= 0 ? dir256 * Math.PI / 128 : null, cause: cause || 'bullet', over: Number(over) || 0, zone: zone || null });
    },
    custom([, n, code, name, ...args]) {
      const def = unitDef(code);
      if (!def) return;
      // The view's def knows whether it is an ASCENDED one; the type's def is for a unit it has not seen.
      rememberUnitName(unitIdFor(n), (ctx.units?.get?.(n) ?? ctx.units?.dying?.get?.(n))?.def?.name ?? def.name);
      const model = UNIT_MODELS[def.id];
      if (!model?.custom) return;
      try {
        model.custom(name, args, modelContext(n, def));
      } catch (error) {
        const key = `${def.id}:${name}`;
        if (!failed.has(key)) { failed.add(key); console.error(`[invasion] custom '${name}' of ${def.id} failed`, error); }
      }
    },
  };

  return {
    update(dt) {
      telegraphs.update(dt);
      projectiles.update(dt, fx);
      deathFx.update(dt);
      shards.update(dt);
    },
    onState(state) {
      if (!state) return;
      // A rematch starts on a clean field.
      if ((lastPhase === 'victory' || lastPhase === 'defeat') && state.phase === 'build' && state.wave === 0) shards.clear();
      lastPhase = state.phase ?? null;
    },
    // The first ring and the first shell of both pools.
    warm() { telegraphs._take(); projectiles._take(); projectiles.seekers.give(projectiles.seekers.take()); },
    /** Live counts, for captures and tests. */
    stats() { return { shards: shards.count, flying: shards.moving.length }; },
    onEvent(entry) {
      handlers[entry[0]]?.(entry);
    },
    dispose() {
      telegraphs.dispose();
      projectiles.dispose();
      shards.dispose();
      contexts.clear();
      if (ctx.units) { ctx.units.frameHook = null; ctx.units.onBreak = null; ctx.units.fx = null; }
    },
  };
}
