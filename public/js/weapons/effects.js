// Public effects facade. Each bounded pool has exactly one owner and the
// facade preserves the historic API consumed by the game composition root.
import { Vector3 } from '../vendor/three.module.js';
import { FlameFX } from './flame.js';
import { FireFieldFX } from './fire-fields.js';
import { TracerFX } from './ballistics.js';
import { BrassPool } from './brass.js';
import { GoreFX } from './gore.js';
import { ImpactFX, blockSoundFor, bulletSurfaceFor } from './impacts.js';
import { ProjectileFX } from './projectiles.js';
import { RailBeamFX } from './rail-beam.js';
import { SelvedgeFX } from './selvedge-fx.js';
import { BOLT_RULES } from '../../../shared/bolt-rules.js';
import { WEAPONS } from '../../../shared/combatmath.js';
import { withShapes } from '../../../shared/world/voxel-shapes.js';
import { rocketLaunch } from '../../../shared/rocket-rules.js';
import { GLAIVE_RULES, glaiveLaunch } from '../../../shared/glaive-rules.js';
import { bubbleLaunch } from '../../../shared/bubble-rules.js';
import { SEED_RULES, seedLaunch } from '../../../shared/seed-rules.js';

export { blockSoundFor, bulletSurfaceFor };

/**
 * Window events for the local player's RIPTIDE discs, so the viewmodel/HUD can react
 * without reaching into the FX layer. `detail` is `{pid, x, y, z}` plus `reason` on a
 * flip ('time'|'bounce'|'return'; predicted, then confirmed by authority at most once
 * per disc). Catch/embed/stock come from authoritative events only; `stock` carries
 * `{fab, pickups, restored}` from the server's `glaiveStock`.
 */
export const GLAIVE_EVENTS = Object.freeze({
  flip: 'vb-glaive-flip',
  catch: 'vb-glaive-catch',
  embed: 'vb-glaive-embed',
  stock: 'vb-glaive-stock',
});

function emitGlaive(name, detail) {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  window.dispatchEvent(new CustomEvent(name, { detail }));
}

const BLAST_PARTICLES = Object.freeze({
  frag: Object.freeze({ count: 34, tint: 0xff9f1c, speed: 8.2, size: 1.55, life: 0.72, shake: 0.95, reach: 26 }),
  limpet: Object.freeze({ count: 44, tint: 0xffc27a, speed: 9.5, size: 1.7, life: 0.8, shake: 1.05, reach: 28 }),
  pulse: Object.freeze({ count: 26, tint: 0x9ff4ff, speed: 11, size: 1.2, life: 0.45, shake: 0.7, reach: 24 }),
  rocket: Object.freeze({ count: 52, tint: 0xffb347, speed: 10.5, size: 1.8, life: 0.85, shake: 1.15, reach: 32 }),
  atmine: Object.freeze({ count: 50, tint: 0xffb347, speed: 10, size: 1.8, life: 0.85, shake: 1.2, reach: 32 }),
  seed: Object.freeze({ count: 26, tint: 0xb78cff, speed: 8, size: 1.1, life: 0.5, shake: 0.5, reach: 20 }),
  // Tank shells: VehicleFx adds the ground shock ring and its own camera shake.
  shell: Object.freeze({ count: 46, tint: 0xffc070, speed: 12, size: 1.7, life: 0.7, shake: 0.9, reach: 30 }),
  bolt: Object.freeze({ count: 10, tint: 0x7dfcff, speed: 5.5, size: 1.0, life: 0.4, shake: 0.18, reach: 14 }),
  molotov: Object.freeze({ count: 24, tint: 0xff9238, speed: 4.5, size: 1.1, life: 0.65, shake: 0.22, reach: 14 }),
  // RIPTIDE: remote catch sparkle and fizzle. No shake: nothing detonates.
  glaive: Object.freeze({ count: 8, tint: 0xff3fd0, speed: 3.2, size: 0.9, life: 0.35, shake: 0, reach: 1 }),
  // SUDSBLASTER pop: a soft droplet spray, barely a nudge of shake.
  bubble: Object.freeze({ count: 12, tint: 0xe6f9ff, speed: 3.2, size: 0.8, life: 0.45, shake: 0.05, reach: 10 }),
  // Titanfall AT rounds (WP4): the ARCHER missile and the THUNDERBOLT arc orb.
  archer: Object.freeze({ count: 48, tint: 0x9ef3ff, speed: 10.5, size: 1.7, life: 0.8, shake: 1.1, reach: 30 }),
  arcball: Object.freeze({ count: 30, tint: 0xa8c4ff, speed: 9, size: 1.1, life: 0.5, shake: 0.6, reach: 22 }),
  // Titan ordnance (WP5 views): blasts and pellet pops.
  t203: Object.freeze({ count: 40, tint: 0xff8a2a, speed: 7.5, size: 1.6, life: 0.85, shake: 0.9, reach: 30 }),
  cluster: Object.freeze({ count: 30, tint: 0xffb347, speed: 9, size: 1.4, life: 0.6, shake: 0.7, reach: 26 }),
  flightRocket: Object.freeze({ count: 24, tint: 0x9fdcff, speed: 9, size: 1.2, life: 0.5, shake: 0.6, reach: 24 }),
  leadwall: Object.freeze({ count: 5, tint: 0xffd27a, speed: 5, size: 0.8, life: 0.3, shake: 0, reach: 1 }),
});
/** CR-6 LONGBOW beam layers (core, sheath, veil) as [hex, linear HDR gain]. */
const LONGBOW_LAYERS = Object.freeze([[0xfff1e8, 3.2], [0xff5a3c, 1.7], [0xb3200f, 1]]);
/** Bubble trails only within this range of the camera (metres). */
const BUBBLE_TRAIL_RANGE = 30;

export class Effects {
  constructor(scene, camera, worldGetBlockFn, {
    getEntityPosition = null, onBounce = null, onGlaiveFlip = null, onGlaiveFlight = null,
    getGlaiveSeekBodies = null, onWallImpact = null, onMineArmed = null, onStitchArrival = null,
    mapId = null, rim = null,
  } = {}) {
    this.scene = scene;
    this.camera = camera;
    this.getBlockFn = worldGetBlockFn || (() => 0);
    this._disposed = false;
    this._trauma = 0;

    this.impacts = new ImpactFX(scene, camera, this.getBlockFn, mapId, rim);
    // Predicted tracers fly on over the drawn rim of the shell, and rounds the
    // authority stops in its hidden courses leave no dust or ring there.
    this.tracers = new TracerFX(
      scene,
      rim ? withShapes(rim.wrap(this.getBlockFn), this.getBlockFn) : this.getBlockFn,
      (hit, local, contactPoint) => {
        if (rim?.hides(hit.x, hit.y, hit.z)) return;
        // Callers with only a voxel and normal can still place feedback on the struck face.
        const point = contactPoint ?? [
          hit.x + 0.5 + hit.nx * 0.5,
          hit.y + 0.5 + hit.ny * 0.5,
          hit.z + 0.5 + hit.nz * 0.5,
        ];
        // A predicted hit in a shaped cell names the sub-voxel's material.
        const block = hit.type ?? hit.mat ?? this.getBlockFn(hit.x, hit.y, hit.z);
        this.impacts.wallDust(block, hit, point);
        if (typeof onWallImpact === 'function') {
          onWallImpact(bulletSurfaceFor(block), point, local);
        }
      },
    );
    if (typeof onWallImpact === 'function') {
      // Rounds cross water without stopping: the entry splash sound comes from a probe near the listener.
      this.tracers.onWaterImpact = (point, local) => onWallImpact('water', point, local);
      this.tracers.waterFocus = () => (camera?.position ? [camera.position.x, camera.position.y, camera.position.z] : null);
    }
    this.flames = new FlameFX(scene, this.getBlockFn);
    this.fireFields = new FireFieldFX(scene);
    this.railBeams = new RailBeamFX(scene, this.getBlockFn);
    this.selvedge = null;
    this._onStitchArrival = onStitchArrival;
    this._stitchMuzzle = new Vector3();
    /** CR-6 LONGBOW beams, built on the first charge-rifle shot (Titanfall only). */
    this.longbowBeams = null;
    this.goreFx = new GoreFX(scene, camera, this.getBlockFn);
    this.brass = new BrassPool(scene, this.getBlockFn);
    this.projectiles = new ProjectileFX(scene, this.getBlockFn, {
      camera,
      getEntityPosition,
      getGlaiveSeekBodies,
      onTrail: (x, y, z, projectile) => {
        if (projectile?.type === 'bubble') { this._bubbleTrail(x, y, z, projectile); return; }
        this.impacts.spawnParticles(
          x, y, z, 1, 0x8d8f94, { speed: 0.6, gravity: -0.4, size: 1.6, life: 0.55, softness: true },
        );
      },
      onBounce: (x, y, z, type, contact) => {
        // RIPTIDE wall contact: bright sparks plus a stone chip off the bitten face.
        if (type === 'glaive') this._glaiveSparks(x, y, z, contact);
        if (type === 'seed') this._seedSparks(x, y, z, contact);
        if (typeof onBounce === 'function') onBounce(x, y, z, type, contact);
      },
      onGlaiveFlip: (disc, reason) => {
        const detail = { pid: disc.id, x: disc.x, y: disc.y, z: disc.z, reason };
        emitGlaive(GLAIVE_EVENTS.flip, detail);
        if (typeof onGlaiveFlip === 'function') onGlaiveFlip(detail);
      },
      onGlaiveFlight: typeof onGlaiveFlight === 'function' ? onGlaiveFlight : null,
      onMineArmed: typeof onMineArmed === 'function' ? onMineArmed : null,
    });
    /** The local player's queued fabrications as `performance.now()` due times. */
    this._glaiveFabDue = [];

    this.stats = {};
    Object.defineProperties(this.stats, {
      shots: { enumerable: true, get: () => this.tracers?.stats?.shots || 0 },
      particlesSpawned: {
        enumerable: true,
        get: () => this.impacts?.particlesSpawned || 0,
      },
      projectiles: { enumerable: true, get: () => this.projectiles?.projectiles.size || 0 },
    });
  }

  shoot(event, options = {}) {
    if (this._disposed) return;
    if (event.w === 'selvedge') {
      // Prediction plays the draw mechanism immediately. The cast-end and pin
      // must agree with the actual surface or body the server accepted.
      if (Array.isArray(event.end)) {
        const origin = options.local ? this.muzzleProvider?.(this._stitchMuzzle)
          : this.remoteMuzzleProvider?.(event.id, this._stitchMuzzle);
        this._stitchFX().shot(event, origin);
      }
      return;
    }
    if (event.w === 'flamethrower') { this.flames.shoot(event, options); return; }
    this.tracers.shoot(event, options);
    if (event.w === 'lance') this.railBeams.shoot(event, options);
    else if (event.w === 'chargerifle') this._longbowShoot(event, options);
    // A rocket shot spawns the predicted projectile locally; remote rockets arrive as
    // authoritative `projectileLaunch` events and only get the muzzle flash here.
    const definition = WEAPONS[event?.w];
    if (options.local && definition?.projectile === 'rocket' && Array.isArray(event.o)) {
      const dir = event.spread || event.d;
      const direction = Array.isArray(dir)
        ? { x: dir[0], y: dir[1], z: dir[2] }
        : dir;
      const launch = rocketLaunch({ x: event.o[0], y: event.o[1], z: event.o[2], dir: direction });
      this.projectiles.launch({
        type: 'rocket',
        o: [launch.x, launch.y, launch.z],
        v: [launch.vx, launch.vy, launch.vz],
      }, { local: true });
    } else if (options.local && definition?.projectile === 'bolt' && Array.isArray(event.o)) {
      // A bolt shot spawns the predicted projectile locally with its reflection budget;
      // remote bolts arrive as authoritative `projectileLaunch` events instead.
      const dir = event.spread || event.d;
      const direction = Array.isArray(dir)
        ? { x: dir[0], y: dir[1], z: dir[2] }
        : dir;
      const length = Math.hypot(direction.x, direction.y, direction.z) || 1;
      this.projectiles.launch({
        type: 'bolt',
        o: [event.o[0], event.o[1], event.o[2]],
        v: [
          direction.x / length * BOLT_RULES.speed,
          direction.y / length * BOLT_RULES.speed,
          direction.z / length * BOLT_RULES.speed,
        ],
        bn: BOLT_RULES.bounces,
      }, { local: true });
    } else if (options.local && definition?.projectile === 'glaive' && Array.isArray(event.o)) {
      // A RIPTIDE throw spawns the predicted disc from the shared launch formula; the
      // authority `projectileLaunch` adopts it. Remote discs arrive as launch events.
      const dir = event.spread || event.d;
      const direction = Array.isArray(dir)
        ? { x: dir[0], y: dir[1], z: dir[2] }
        : dir;
      const length = Math.hypot(direction.x, direction.y, direction.z) || 1;
      const launch = glaiveLaunch({
        x: event.o[0], y: event.o[1], z: event.o[2],
        dir: { x: direction.x / length, y: direction.y / length, z: direction.z / length },
      });
      this.projectiles.launch({
        type: 'glaive',
        o: [launch.x, launch.y, launch.z],
        v: [launch.vx, launch.vy, launch.vz],
        bn: launch.bouncesLeft,
      }, { local: true });
    } else if (options.local && definition?.projectile === 'bubble' && Array.isArray(event.o)) {
      // A SUDSBLASTER pull spawns the predicted bubble from the shared launch (the same
      // wand offsets and point-blank wall clamp as authority), sized by the release charge.
      const dir = event.spread || event.d;
      const direction = Array.isArray(dir)
        ? { x: dir[0], y: dir[1], z: dir[2] }
        : dir;
      const launch = bubbleLaunch({
        x: event.o[0], y: event.o[1], z: event.o[2], dir: direction,
        charge01: Number(event.charge) || 0, raycast: this.projectiles.raycast,
      });
      this.projectiles.launch({
        type: 'bubble',
        o: [launch.x, launch.y, launch.z],
        v: [launch.vx, launch.vy, launch.vz],
        charge: launch.charge,
      }, { local: true });
    } else if (options.local && definition?.projectile === 'seed' && Array.isArray(event.o)) {
      const dir = event.spread || event.d;
      const direction = Array.isArray(dir)
        ? { x: dir[0], y: dir[1], z: dir[2] }
        : dir;
      const aim = Array.isArray(event.d) ? { x: event.d[0], y: event.d[1], z: event.d[2] }
        : direction || { x: 0, y: 0, z: -1 };
      const launch = seedLaunch({ x: event.o[0] - aim.x * 0.25,
        y: event.o[1] + 0.15 - aim.y * 0.25, z: event.o[2] - aim.z * 0.25, dir: direction });
      this.projectiles.launch({
        type: 'seed',
        o: [launch.x, launch.y, launch.z],
        v: [launch.vx, launch.vy, launch.vz],
        bn: launch.bouncesLeft,
        arm: SEED_RULES.armMs,
      }, { local: true });
    }
  }

  /** Rising micro-bubbles behind a flying bubble (three per puff for a big one). */
  _bubbleTrail(x, y, z, projectile) {
    const eye = this.camera?.position;
    if (eye && Math.hypot(eye.x - x, eye.y - y, eye.z - z) > BUBBLE_TRAIL_RANGE) return;
    this.impacts.spawnParticles(x, y, z, projectile.chargeMix > 0.5 ? 3 : 1, 0xdff8ff,
      { speed: 0.4, gravity: -2.5, size: 1.1, life: 0.8, softness: true, self: 0.65 });
  }

  /** Violet sparks leave the real contact face when a pod banks off it unarmed. */
  _seedSparks(x, y, z, contact) {
    const nx = contact?.nx || 0, ny = contact?.ny || 0, nz = contact?.nz || 0;
    const outward = [nx, ny, nz];
    const count = ny > 0.5 ? 12 : 9;
    this.impacts.spawnParticles(x + nx * 0.04, y + ny * 0.04, z + nz * 0.04,
      count, 0xa678ff, { speed: 5.8, gravity: 14, size: 0.8, life: 0.32, sparks: true, outward });
    this.impacts.spawnParticles(x, y, z, 4, 0xe6d7ff,
      { speed: 3.7, gravity: 12, size: 0.65, life: 0.2, sparks: true, outward });
  }

  /**
   * Predict R on the RIPTIDE: the local player's out-leg discs turn home at once
   * (each flip also emits `vb-glaive-flip`). Returns how many discs turned.
   */
  glaiveReturn() {
    return this._disposed ? 0 : this.projectiles.returnOwnGlaives();
  }

  /** Local player's discs currently in the air (predicted or confirmed). */
  glaivesInFlight() {
    return this._disposed ? 0 : this.projectiles.ownGlaivesInFlight();
  }

  /**
   * The HUD's RIPTIDE split beside the authoritative `mag`: discs in the air, how many
   * of them R can still turn (`outLeg`), embedded pickups and each fabrication's
   * progress 0..1. Shape matches `GameplayHud.setGlaiveDiscs` (`s.glaive`).
   */
  glaiveHudState(now = performance.now()) {
    let inFlight = 0, outLeg = 0, embedded = 0;
    for (const disc of this.projectiles.projectiles.values()) {
      if (disc.type !== 'glaive' || !disc.own || disc.parked) continue;
      inFlight++;
      if (disc.phase === 'out') outLeg++;
    }
    for (const pickup of this.projectiles.glaivePickups.values()) if (pickup.own) embedded++;
    const regen = GLAIVE_RULES.regenMs;
    const fab01 = this._glaiveFabDue.map(due => Math.max(0, Math.min(1, 1 - (due - now) / regen)));
    return { inFlight, outLeg, embedded, fab01 };
  }

  /**
   * Server `glaiveStock` for one owner: replace that owner's embedded discs and, for
   * the local player, the fabrication queue the HUD reads.
   */
  glaiveStock(event, { own = false } = {}) {
    if (this._disposed || !event) return;
    this.projectiles.syncGlaivePickups(event.id, event.pickups, own);
    if (!own) return;
    const now = performance.now();
    this._glaiveFabDue = Array.isArray(event.fab)
      ? event.fab.map(ms => now + Math.max(0, Number(ms) || 0)) : [];
    emitGlaive(GLAIVE_EVENTS.stock, { fab: event.fab || [], pickups: event.pickups || [], restored: event.restored || null });
  }

  _glaiveSparks(x, y, z, contact) {
    this.impacts.spawnParticles(x, y, z, 9, 0xffd6f4, { speed: 6, gravity: 12, size: 0.8, life: 0.3, sparks: true });
    this.impacts.spawnParticles(
      x + (contact?.nx || 0) * 0.05, y + (contact?.ny || 0) * 0.05, z + (contact?.nz || 0) * 0.05,
      5, 0x7b7670, { speed: 2.8, gravity: 16, size: 1.2, life: 0.55, debris: true },
    );
  }

  /** A flying round settled on the server (`bullet`): end its streak there, draw continuations. */
  settleRound(event, options) {
    if (!this._disposed) this.tracers.settleRound(event, options);
  }

  _stitchFX() {
    return this.selvedge ??= new SelvedgeFX(this.scene, this._onStitchArrival);
  }

  stitch(event) {
    if (this._disposed || (event.phase === 'clear' && !this.selvedge)) return;
    this._stitchFX().stitch(event);
  }

  stitchPinRemainingMs(ownerId) {
    return this.selvedge?.pinRemainingMs(ownerId) ?? 0;
  }

  stitchPinReason(ownerId) {
    return this.selvedge?.pinReason(ownerId) ?? null;
  }

  confirmShot(event) {
    if (this._disposed) return;
    if (event.w === 'selvedge') {
      this.shoot(event, { local: true });
      return;
    }
    if (event.roundId != null) { this.tracers.confirmRound(event); return; }
    if (!Array.isArray(event.paths)) return;
    // Prediction already drew the muzzle streak. The server resolves spread
    // and cover, so the first puff must use the accepted pellet's contact.
    const first = event.paths[0]?.[0];
    if (first?.hit && WEAPONS[event.w]?.tracer) this.tracers.onWallImpact?.(first.hit, true, first.end);
    this.tracers.resolvedShot(event, { continuationsOnly: true, local: true });
    if (event.w === 'lance') {
      // Replace the short-lived predicted rail with its authoritative terrain path.
      for (const beam of this.railBeams.pool) if (beam.local) beam.group.visible = false;
      this.railBeams.shoot(event);
    } else if (event.w === 'chargerifle') {
      for (const beam of this.longbowBeams?.pool || []) if (beam.local) beam.group.visible = false;
      this._longbowShoot(event);
    }
  }

  /**
   * CR-6 LONGBOW (Titanfall charge rifle): the rail beam pool, built on first use,
   * recoloured red and narrowed to the rifle's own hit and core radii. The muzzle
   * anchors follow whatever the rail beams are bridged to.
   */
  _longbowShoot(event, options = {}) {
    if (!this.longbowBeams) {
      const beams = new RailBeamFX(this.scene, this.getBlockFn);
      for (const beam of beams.pool) {
        beam.layers.forEach((mesh, i) => mesh.material.color.setHex(LONGBOW_LAYERS[i][0]).multiplyScalar(LONGBOW_LAYERS[i][1]));
        for (const ring of beam.rings) ring.material.color.setHex(0xffb08a).multiplyScalar(1.8);
        for (const glow of beam.glows) glow.material.color.setRGB(3.2, 0.9, 0.5);
      }
      beams.muzzleProvider = (out) => this.railBeams.muzzleProvider?.(out);
      beams.remoteMuzzleProvider = (id, out) => this.railBeams.remoteMuzzleProvider?.(id, out) ?? null;
      this.longbowBeams = beams;
    }
    const beams = this.longbowBeams;
    const first = beams.cursor;
    beams.shoot(event, options);
    const { hitRadius, coreRadius } = WEAPONS.chargerifle;
    for (let i = first; i < beams.cursor; i++) {
      const beam = beams.pool[i % beams.pool.length];
      beam.hitRadius = hitRadius;
      beam.coreRadius = coreRadius;
      beams._render(beam);
    }
  }

  impact(event) {
    if (this._disposed) return;
    if (event.w === 'selvedge') this._stitchFX().tag([event.vx, event.vy, event.vz]);
    else this.impacts.impact(event);
  }

  gore(event, options = {}) {
    if (!this._disposed) this.goreFx.gore(event, options);
  }

  explodeBlock(x, y, z, blockId) {
    if (!this._disposed) this.impacts.explodeBlock(x, y, z, blockId);
  }

  spawnBrass(position, velocity) {
    if (!this._disposed) this.brass.spawn(position, velocity);
  }

  /** `options.local` spawns a prediction; `options.fromSelf` lets authority adopt it. */
  projectileLaunch(event, options = {}) {
    if (!this._disposed) this.projectiles.launch(event, options);
  }

  /**
   * Predicted flight preview for a `{type,x,y,z,vx,vy,vz,fuseMs?,effectRadius?,chaosLevel?}`
   * launch, or `null` to hide it. Passed through whole, so the landing zone keeps the
   * caller's effect radius.
   */
  projectilePreview(launch) {
    if (this._disposed) return null;
    return this.projectiles.setPreview(launch);
  }

  /** `options.fromSelf` marks the local player's projectile (RIPTIDE catch/embed hooks). */
  projectileExplode(event, options = {}) {
    if (this._disposed) return;
    if (event?.type === 'glaive') { this._glaiveEnd(event, options); return; }
    // A Foam-party mini pops at half scale (read before the record is released).
    const mini = event?.type === 'bubble' && !!this.projectiles.projectiles?.get(String(event.pid || ''))?.child;
    this.projectiles.explode(event);
    // Smoke, a spent Leadwall pellet and a Recon MOTION SENSOR settling throw no blast.
    if (event?.type === 'smoke' || event?.type === 'sensor' || (event?.type === 'leadwall' && !(Number(event.radius) > 0))) return;
    if (event?.burst) {
      // A seed carrier bursting into seedlets: a small violet puff only (the
      // cluster precedent) — no full blast particles and no shake.
      this.impacts.spawnParticles(Number(event.x), Number(event.y), Number(event.z),
        10, 0xb78cff, { speed: 3.5, gravity: 4, size: 1.1, life: 0.4, sparks: true });
      return;
    }
    const style = BLAST_PARTICLES[event?.type] || BLAST_PARTICLES.frag;
    this.impacts.spawnParticles(
      Number(event.x), Number(event.y), Number(event.z),
      mini ? Math.ceil(style.count / 2) : style.count, style.tint,
      { speed: style.speed, gravity: event?.type === 'pulse' || event?.type === 'arcball' ? 2 : event?.type === 'bubble' ? 9 : 15,
        size: style.size, life: style.life, sparks: true },
    );
    if (event?.type === 'bubble') {
      // Foam puffs float up off whatever the bubble popped on.
      this.impacts.spawnParticles(Number(event.x), Number(event.y), Number(event.z), mini ? 3 : 6, 0xffffff,
        { speed: 0.8, gravity: -1.2, size: mini ? 0.8 : 1.6, life: 0.9, softness: true, self: 0.65 });
      // The flash, film ring and cartoon pop strokes come from ProjectileFX.explode.
    }
    if (event?.type === 'frag' || event?.type === 'limpet' || event?.type === 'rocket' || event?.type === 'shell'
      || event?.type === 'archer' || event?.type === 'atmine') {
      // Ground burst: fragments of whatever the blast dug into, around the sparks.
      // Energy blasts (pulse/bolt) throw none.
      this.impacts.blastDebris(Number(event.x), Number(event.y), Number(event.z));
    } else if (event?.type === 'seed') {
      // Violet-grey seedlet fragments sit between the flash and the rising smoke.
      this.impacts.spawnParticles(Number(event.x), Number(event.y), Number(event.z),
        14, 0x7a6a94, { speed: 5.5, gravity: 18, size: 0.9, life: 0.65, debris: true });
    }
    const position = this.camera?.position;
    if (position) {
      const distance = Math.hypot(
        position.x - Number(event.x),
        position.y - Number(event.y),
        position.z - Number(event.z),
      );
      this.shake(Math.max(0, style.shake - distance / style.reach));
    }
  }

  _glaiveEnd(event, { fromSelf } = {}) {
    const existing = this.projectiles.projectiles.get(String(event.pid ?? ''));
    const own = fromSelf ?? existing?.own ?? false;
    this.projectiles.explode(event, { fromSelf: own });
    const x = Number(event.x), y = Number(event.y), z = Number(event.z);
    const detail = { pid: String(event.pid ?? ''), x, y, z };
    if (event.picked || ![x, y, z].every(Number.isFinite)) return;
    if (event.caught) {
      if (own) emitGlaive(GLAIVE_EVENTS.catch, detail);
      else this._blastParticles(event, BLAST_PARTICLES.glaive);
      return;
    }
    if (event.embed || event.reason === 'embed') {
      this._glaiveSparks(x, y, z, Array.isArray(event.n) ? { nx: event.n[0], ny: event.n[1], nz: event.n[2] } : null);
      if (own) emitGlaive(GLAIVE_EVENTS.embed, detail);
      return;
    }
    this._blastParticles(event, BLAST_PARTICLES.glaive);
  }

  _blastParticles(event, style) {
    this.impacts.spawnParticles(
      Number(event.x), Number(event.y), Number(event.z),
      style.count, style.tint,
      { speed: style.speed, gravity: 6, size: style.size, life: style.life, sparks: true },
    );
  }


  syncMines(rows, selfId) {
    if (!this._disposed) this.projectiles.syncMines?.(rows, selfId);
  }

  syncFireFields(rows, serverNow) {
    if (!this._disposed) this.fireFields.sync(rows, serverNow);
  }

  update(dt, elapsed = dt) {
    if (this._disposed) return;
    this._trauma = Math.max(0, this._trauma - dt * 1.8);
    this.tracers.update(dt);
    this.railBeams.update(dt);
    this.selvedge?.update(elapsed);
    this.longbowBeams?.update(dt);
    this.flames.update(elapsed);
    this.fireFields.update(elapsed);
    this.impacts.update(dt);
    this.goreFx.update(dt);
    this.brass.update(dt);
    this.projectiles.update(dt);
  }

  shake(amount) {
    this._trauma = Math.min(1, this._trauma + amount);
  }

  get currentShakeXY() {
    const trauma = this._trauma * this._trauma;
    return {
      x: (Math.random() * 2 - 1) * trauma * 0.014,
      y: (Math.random() * 2 - 1) * trauma * 0.010,
    };
  }

  clearCombatHazards() {
    this.projectiles.clear();
    this.selvedge?.clear();
    this._glaiveFabDue = [];
    this.flames.localActive = false; this.flames.localEvent = null;
    for (const puff of this.flames.puffs) puff.life = 0;
    this.flames.geometry.instanceCount = 0;
    this.fireFields.sync([], 0);
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this.tracers.dispose();
    this.railBeams.dispose();
    this.selvedge?.dispose();
    this.longbowBeams?.dispose();
    this.flames.dispose();
    this.fireFields.dispose();
    this.impacts.dispose();
    this.goreFx.dispose();
    this.brass.dispose();
    this.projectiles.dispose();
  }
}

/** Wire the rig's live muzzle transform into the local tracer anchor. */
export function attachMuzzleBridge(effects, rig) {
  const provider = (out) => rig.getMuzzleWorldPos(out);
  effects.muzzleProvider = provider;
  if (effects.flames) effects.flames.muzzleProvider = provider;
  if (effects.railBeams) effects.railBeams.muzzleProvider = provider;
  effects.tracers.setMuzzleProvider(provider);
}

/** Wire the avatar roster's barrel tips into remote shot presentation. Hits
 *  stay authoritative; only tracer/flash/flame/beam origins move to the
 *  rendered muzzle. Safe to call before the roster exists (lazy lookup). */
export function attachRemoteMuzzleBridge(effects, getRoster) {
  const provider = (id, out) => getRoster()?.muzzleWorldPos?.(id, out) ?? null;
  effects.remoteMuzzleProvider = provider;
  if (effects.flames) effects.flames.remoteMuzzleProvider = provider;
  if (effects.railBeams) effects.railBeams.remoteMuzzleProvider = provider;
  if (effects.tracers) effects.tracers.remoteMuzzleProvider = provider;
}
