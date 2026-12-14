// Tank-grade patrol boat marine FX: turbulent twin-outboard prop-wash churn,
// angled expanding V-wake foam arms off the stern quarters, turn-amplified
// planing bow spray sheets, and outboard exhaust. Shares ParticleField (0
// extra draw calls; zero per-frame GC allocations in hot loops).
import { Vector3 } from '../vendor/three.module.js';
import { PARTICLE_CAPACITY } from '../fx/presets.js';

const FOAM0 = Object.freeze([0.88, 0.94, 0.97]);
const FOAM1 = Object.freeze([0.94, 0.97, 1.0]);

export class BoatWakeFx {
  constructor({ particles, config, rate }) {
    this.particles = particles;
    this.config = config;
    this.rate = rate;
    this.low = particles?.capacity <= PARTICLE_CAPACITY.low;
    this._v = new Vector3();
    this._back = new Vector3();
    this._right = new Vector3();
    this._pos = [0, 0, 0];
    this._dir = [0, 0, 0];
  }

  update(item, state, step, time, signedSpeed, engine) {
    const emitters = item.model.emitters || {};
    const speed = Math.abs(signedSpeed);
    const steer = Number.isFinite(item.row?.visualSteer) ? Math.max(-0.6, Math.min(0.6, item.row.visualSteer)) : 0;
    const scaleLod = this.low ? 0.55 : 1;
    const sign = signedSpeed >= 0 ? 1 : -1;
    this._back.set(0, 0, sign).applyQuaternion(item.root.quaternion);
    this._right.set(1, 0, 0).applyQuaternion(item.root.quaternion);
    const bx = this._back.x, by = this._back.y, bz = this._back.z;
    const rx = this._right.x, ry = this._right.y, rz = this._right.z;

    // 1. Twin stern prop-wash churn (starts at low throttle/speed + idling thrust) & V-wake foam arms.
    const wake = emitters.wake || [];
    if (wake.length && (speed > this.config.wakeSpeed || (engine && speed > 0.35))) {
      const activeSpeed = Math.max(0, speed - this.config.wakeSpeed * 0.45);
      const count = this.rate(state, 'wake', (2.5 + activeSpeed * 4.2) * scaleLod, step);
      const base = Math.floor(time * 13);
      for (let i = 0; i < count; i++) {
        const idx = (i + base) % wake.length;
        wake[idx].getWorldPosition(this._v);
        this._pos[0] = this._v.x; this._pos[1] = this._v.y; this._pos[2] = this._v.z;
        // Anchors 0..1 are twin outboards (focused aerated prop-wash), 2..3 are stern quarters (wide V-wake).
        const isProp = idx < 2;
        const side = idx % 2 === 0 ? -1 : 1;
        const spreadOut = isProp ? (steer * 0.45) : (side * 0.52);
        this._dir[0] = bx * (isProp ? 0.85 : 0.65) + rx * spreadOut;
        this._dir[1] = isProp ? 0.55 : 0.9;
        this._dir[2] = bz * (isProp ? 0.85 : 0.65) + rz * spreadOut;
        this.particles?.emit('water', this._pos, {
          count: 1, dir: this._dir,
          speed: isProp ? (0.9 + speed * 0.14) : (0.65 + speed * 0.095),
          scale: isProp ? (0.65 + speed * 0.04) : (0.8 + speed * 0.06),
          alpha: isProp ? 0.56 : 0.44, life: isProp ? 0.75 : 1.35,
          color0: FOAM0, color1: FOAM1, ground: this._pos[1] - 0.05,
        });
      }
    }

    // 2. Planing bow spray sheets flaring off both bow chines (outside chine throws more spray in turns).
    const spray = emitters.spray || [];
    if (spray.length && speed > this.config.spraySpeed) {
      const planing = speed - this.config.spraySpeed;
      const turnBoost = 1 + Math.abs(steer) * 0.85;
      const count = this.rate(state, 'spray', planing * 3.1 * turnBoost * scaleLod, step);
      const base = Math.floor(time * 15);
      for (let i = 0; i < count; i++) {
        const k = (i + base) % spray.length, side = k === 0 ? -1 : 1;
        // Outside chine digs deeper in a bank: boost its upward/outward flare.
        const chineLoad = 1 + Math.max(0, -side * steer) * 1.1;
        spray[k].getWorldPosition(this._v);
        this._pos[0] = this._v.x; this._pos[1] = this._v.y; this._pos[2] = this._v.z;
        this._dir[0] = rx * side * 1.15 + bx * 0.42;
        this._dir[1] = 0.78 * chineLoad;
        this._dir[2] = rz * side * 1.15 + bz * 0.42;
        this.particles?.emit('water', this._pos, {
          count: 1, dir: this._dir,
          speed: (1.55 + speed * 0.13) * chineLoad,
          scale: (0.52 + speed * 0.032) * (0.9 + chineLoad * 0.12),
          alpha: 0.58, color0: FOAM0, color1: FOAM1, ground: this._pos[1] - 0.1,
        });
      }
    }

    // 3. Twin outboard exhaust puffs.
    if (engine && emitters.exhaust?.length) {
      const exhaustRate = (this.config.exhaustIdle * 0.6 + Math.min(1, speed / 10) * this.config.exhaustMoving * 0.5) * scaleLod;
      const count = this.rate(state, 'exhaust', exhaustRate, step);
      for (let i = 0; i < count; i++) {
        const source = emitters.exhaust[i % emitters.exhaust.length];
        if (!source) break;
        source.node.getWorldPosition(this._v);
        this._pos[0] = this._v.x; this._pos[1] = this._v.y; this._pos[2] = this._v.z;
        this._back.fromArray(source.direction).applyQuaternion(item.root.quaternion);
        this._dir[0] = this._back.x; this._dir[1] = this._back.y; this._dir[2] = this._back.z;
        this.particles?.emit('exhaust', this._pos, { count: 1, dir: this._dir, speed: 0.55 + speed * 0.04, scale: 0.65 });
      }
    }
  }

  dispose() {
    this.particles = null;
  }
}
