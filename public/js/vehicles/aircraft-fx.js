// Tank-grade aircraft FX: swirling helicopter rotor downwash dust/water rings
// and turbine exhaust, plus fighter-jet Mach-diamond afterburner plumes, HDR
// nozzle glow sprites, cruise heat haze, high-G wingtip vortices, LERX vapor
// bursts and high-altitude contrails. Shares ParticleField & LightSprites (0
// extra draw calls; zero per-frame allocations in hot loops).
import { Vector3 } from '../vendor/three.module.js';
import { PARTICLE_CAPACITY } from '../fx/presets.js';

const finite = value => (Number.isFinite(value) ? value : 0);
const AB_CORE0 = Object.freeze([2.6, 2.0, 4.4]);
const AB_CORE1 = Object.freeze([3.4, 1.35, 0.35]);
const AB_TAIL0 = Object.freeze([3.8, 1.5, 0.32]);
const AB_TAIL1 = Object.freeze([2.0, 0.35, 0.08]);
const CRUISE_HAZE0 = Object.freeze([0.52, 0.54, 0.58]);
const CRUISE_HAZE1 = Object.freeze([0.7, 0.72, 0.74]);
const VAPOR_COL = Object.freeze([0.92, 0.95, 0.98]);

export class AircraftFx {
  constructor({ particles, sprites, tint, config, agl, rate, count }) {
    this.particles = particles;
    this.sprites = sprites;
    this.tint = tint;
    this.config = config;
    this.agl = agl;
    this.rate = rate;
    this.count = count;
    this.low = particles?.capacity <= PARTICLE_CAPACITY.low;
    this._v = new Vector3();
    this._w = new Vector3();
    this._pos = [0, 0, 0];
    this._dir = [0, 0, 0];
    this._vel = [0, 0, 0];
    this._glow = [0, 0, 0];
    this._dark = [0, 0, 0];
  }

  /** Swirling rotor downwash dust/spray ring + low-AGL grit + directional turbine exhaust. */
  updateHelicopter(item, state, step, time, engine) {
    const row = item.row, emitters = item.model.emitters || {};
    const rotor = Math.max(0, Math.min(1, finite(row.rotorSpeed)));
    if (rotor >= 0.3) {
      const agl = this.agl(item, state);
      if (agl.ground && agl.height <= this.config.rotorWashAgl) {
        const strength = rotor * (1 - Math.max(0, agl.height) / this.config.rotorWashAgl);
        const scaleLod = this.low ? 0.55 : 1;
        const count = this.rate(state, 'wash', 44 * strength * scaleLod, step);
        const p = item.root.position, radius = emitters.rotor?.radius ?? 5;
        const fluid = agl.ground.fluid;
        const tint = fluid ? null : this.tint(agl.ground.block);
        const swirlAngle = 0.42; // tangential swirl added to outward wash
        const cs = Math.cos(swirlAngle), sn = Math.sin(swirlAngle);
        for (let i = 0; i < count; i++) {
          const a = Math.random() * Math.PI * 2, r = radius * (0.35 + Math.random() * 0.58);
          const ca = Math.cos(a), sa = Math.sin(a);
          // Tangential + radial outflow creates a swirling billowing rotor ring.
          const ox = ca * cs - sa * sn, oz = sa * cs + ca * sn;
          this._pos[0] = p.x + ca * r; this._pos[1] = agl.ground.y + 0.16; this._pos[2] = p.z + sa * r;
          if (fluid) {
            this._dir[0] = ox; this._dir[1] = 0.48 + strength * 0.28; this._dir[2] = oz;
            this.particles?.emit('water', this._pos, {
              count: 1, dir: this._dir, speed: 1.5 + strength * 2.2,
              scale: 0.9 + strength * 0.75, alpha: 0.55, ground: agl.ground.y - 0.1,
            });
          } else {
            this._dir[0] = ox; this._dir[1] = 0.14 + strength * 0.12; this._dir[2] = oz;
            this.particles?.emit('dust', this._pos, {
              count: 1, dir: this._dir, speed: 2.4 + strength * 3.4,
              scale: 1.05 + strength * 0.55, alpha: 0.62,
              color0: tint, color1: tint, ground: agl.ground.y,
            });
            // Very low hover kicks loose grit flecks outward in the downwash.
            if (!this.low && agl.height < 5.5 && (i & 7) === 0) {
              this._dark[0] = tint[0] * 0.55; this._dark[1] = tint[1] * 0.55; this._dark[2] = tint[2] * 0.55;
              this._dir[1] = 0.55;
              this.particles?.emit('debris', this._pos, {
                count: 1, dir: this._dir, speed: 1.6 + strength * 2.2,
                scale: 0.3, life: 0.45, color0: this._dark, ground: agl.ground.y,
              });
            }
          }
        }
        if (count) this.count(fluid ? 'spray' : 'wash');
      }
    }

    // Twin turbine exhaust: pulled gently downward into downwash while hovering, swept aft in flight.
    if (engine && rotor > 0.2 && emitters.exhaust?.length) {
      const speed = Math.abs(finite(row.speed));
      const hoverDown = Math.max(0, 1 - speed / 10) * 0.55 * rotor;
      const count = this.rate(state, 'exhaust', (8 + rotor * 6) * (this.low ? 0.55 : 1), step);
      for (let i = 0; i < count; i++) {
        const source = emitters.exhaust[i % emitters.exhaust.length];
        if (!source) break;
        source.node.getWorldPosition(this._v);
        this._pos[0] = this._v.x; this._pos[1] = this._v.y; this._pos[2] = this._v.z;
        this._w.fromArray(source.direction).applyQuaternion(item.root.quaternion);
        this._dir[0] = this._w.x; this._dir[1] = this._w.y - hoverDown; this._dir[2] = this._w.z;
        this.particles?.emit('exhaust', this._pos, {
          count: 1, dir: this._dir, speed: 0.9 + speed * 0.04, scale: 0.58, alpha: 0.48, life: 0.65,
        });
      }
    }
  }

  /** Jet dynamic afterburner plume + HDR nozzle glow, cruise trail, contrails, wingtip vortices & LERX vapor. */
  updateJet(item, state, step, time, occupied) {
    const row = item.row, emitters = item.model.emitters || {};
    const power = Math.max(0, Math.min(1, finite(row.enginePower ?? row.throttle)));
    if (!occupied || row.engineOn === false || power <= 0.01) return;
    this._w.set(0, 0, 1).applyQuaternion(item.root.quaternion);
    const bx = this._w.x, by = this._w.y, bz = this._w.z;
    this._dir[0] = bx; this._dir[1] = by; this._dir[2] = bz;
    this._vel[0] = finite(row.vx); this._vel[1] = finite(row.vy); this._vel[2] = finite(row.vz);

    const nozzles = emitters.afterburner || [];
    if (power > 0.8 && nozzles.length) {
      const ab = (power - 0.8) / 0.2;
      const flicker = 0.88 + 0.12 * Math.sin(time * 59 + item.root.id * 2.3);
      // Additive HDR nozzle glow sprite at each burner mouth (0 extra draws).
      for (let n = 0; n < nozzles.length; n++) {
        nozzles[n].node.getWorldPosition(this._v);
        this._v.x += bx * 0.12; this._v.y += by * 0.12; this._v.z += bz * 0.12;
        const g = (0.75 + ab * 0.9) * flicker;
        this._glow[0] = 3.2 * g; this._glow[1] = 1.65 * g; this._glow[2] = 0.72 * g;
        this.sprites?.push(this._v, this._glow, 0.7 + ab * 0.55);
      }
      // Dual-layer Mach-diamond core + hot amber tail plume.
      const count = this.rate(state, 'burner', (95 * ab) * (this.low ? 0.55 : 1), step);
      for (let i = 0; i < count; i++) {
        const nozzle = nozzles[i % nozzles.length];
        nozzle.node.getWorldPosition(this._v);
        const core = (i & 1) === 0;
        const offset = core ? 0.08 : 0.45;
        this._pos[0] = this._v.x + bx * offset; this._pos[1] = this._v.y + by * offset; this._pos[2] = this._v.z + bz * offset;
        this.particles?.emit('fire', this._pos, {
          count: 1, dir: this._dir, speed: core ? 5.5 : 8.5,
          scale: core ? 0.62 + ab * 0.22 : 0.82 + ab * 0.35,
          life: core ? 0.18 : 0.38, spread: core ? 0.1 : 0.22,
          color0: core ? AB_CORE0 : AB_TAIL0, color1: core ? AB_CORE1 : AB_TAIL1,
          velocity: this._vel,
        });
      }
      if (count) this.count('afterburner');
    } else if (power > 0.28 && nozzles.length) {
      // Cruise turbine exhaust haze (never increments counts.afterburner).
      const count = this.rate(state, 'exhaust', 18 * power * (this.low ? 0.5 : 1), step);
      for (let i = 0; i < count; i++) {
        const nozzle = nozzles[i % nozzles.length];
        nozzle.node.getWorldPosition(this._v);
        this._pos[0] = this._v.x + bx * 0.15; this._pos[1] = this._v.y + by * 0.15; this._pos[2] = this._v.z + bz * 0.15;
        this.particles?.emit('exhaust', this._pos, {
          count: 1, dir: this._dir, speed: 3.5, scale: 0.45, alpha: 0.24, life: 0.35,
          color0: CRUISE_HAZE0, color1: CRUISE_HAZE1, velocity: this._vel,
        });
      }
    }

    const agl = this.agl(item, state);
    const wingtips = emitters.wingtips || [];
    if (agl.height > this.config.contrailAgl && wingtips.length) {
      const count = this.rate(state, 'contrail', 30 * (this.low ? 0.55 : 1), step);
      for (let i = 0; i < count; i++) {
        wingtips[i % wingtips.length].getWorldPosition(this._v);
        this._pos[0] = this._v.x; this._pos[1] = this._v.y; this._pos[2] = this._v.z;
        this.particles?.emit('water', this._pos, { count: 1, speed: 0.1, life: 3, scale: 0.6, alpha: 0.8, near: true });
      }
      if (count) this.count('contrail');
    }

    // Wingtip vortices & high-G over-wing condensation when pulling hard turns.
    if (state.vel && step > 0) {
      const g = Math.hypot(this._vel[0] - state.vel[0], this._vel[1] - state.vel[1], this._vel[2] - state.vel[2]) / step / 9.81;
      if (g > this.config.vortexG && wingtips.length) {
        const intensity = Math.min(2, (g - this.config.vortexG) / 2.5 + 0.5);
        const count = this.rate(state, 'vortex', 64 * intensity * (this.low ? 0.5 : 1), step);
        for (let i = 0; i < count; i++) {
          wingtips[i % wingtips.length].getWorldPosition(this._v);
          this._pos[0] = this._v.x; this._pos[1] = this._v.y; this._pos[2] = this._v.z;
          this.particles?.emit('water', this._pos, {
            count: 1, speed: 0.05, life: 0.55 + intensity * 0.15, scale: 0.32 + intensity * 0.1,
            alpha: 0.72, color0: VAPOR_COL, color1: VAPOR_COL,
          });
        }
        // Extreme-G (>4.5G) LERX / wing-root condensation puffs.
        if (!this.low && g > 4.5 && count) {
          const lerx = item.model.fxAnchors?.lerx;
          for (let s = 0; s < 2; s++) {
            if (lerx?.[s]) lerx[s].getWorldPosition(this._v);
            else this._v.set(s ? 1.35 : -1.35, 1.48, 0.35).applyMatrix4(item.root.matrixWorld);
            this._pos[0] = this._v.x; this._pos[1] = this._v.y; this._pos[2] = this._v.z;
            this.particles?.emit('water', this._pos, {
              count: 1, dir: this._dir, speed: 1.5, life: 0.22, scale: 0.95, alpha: 0.38,
              color0: VAPOR_COL, color1: VAPOR_COL, velocity: this._vel,
            });
          }
        }
        if (count) this.count('vortex');
      }
    }
    if (!state.vel) state.vel = [this._vel[0], this._vel[1], this._vel[2]];
    else { state.vel[0] = this._vel[0]; state.vel[1] = this._vel[1]; state.vel[2] = this._vel[2]; }
  }

  dispose() {
    this.particles = this.sprites = null;
  }
}
