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
const BRAKE_COL = Object.freeze([0.78, 0.82, 0.86]);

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

  /** Jet dynamic afterburner plume + HDR nozzle glow, cruise trail, contrails, continuous G-vortices, LERX vapor, airbrake/stall/mach & low-AGL wake. */
  updateJet(item, state, step, time, occupied) {
    const row = item.row, emitters = item.model.emitters || {};
    const power = Math.max(0, Math.min(1, finite(row.enginePower ?? row.throttle)));
    if (!occupied || row.engineOn === false || power <= 0.01) return;
    this._w.set(0, 0, 1).applyQuaternion(item.root.quaternion);
    const bx = this._w.x, by = this._w.y, bz = this._w.z;
    this._dir[0] = bx; this._dir[1] = by; this._dir[2] = bz;
    this._vel[0] = finite(row.vx); this._vel[1] = finite(row.vy); this._vel[2] = finite(row.vz);
    const speed = Number.isFinite(row.airspeed) ? row.airspeed : Math.hypot(this._vel[0], this._vel[1], this._vel[2]);
    const airborne = row.grounded === false;
    const scaleLod = this.low ? 0.55 : 1;

    const nozzles = emitters.afterburner || [];
    // Unified afterburner: authoritative `row.ab` when present, else legacy power > 0.8 fallback.
    const ab = Number.isFinite(row.ab) ? Math.max(0, Math.min(1, row.ab)) : (power > 0.8 ? (power - 0.8) / 0.2 : 0);
    if (ab > 0.01 && nozzles.length) {
      const flicker = 0.88 + 0.12 * Math.sin(time * 59 + item.root.id * 2.3);
      // Additive HDR nozzle glow sprite at each burner mouth (0 extra draws).
      for (let n = 0; n < nozzles.length; n++) {
        nozzles[n].node.getWorldPosition(this._v);
        this._v.x += bx * 0.12; this._v.y += by * 0.12; this._v.z += bz * 0.12;
        const g = (0.85 + ab * 0.95) * flicker;
        this._glow[0] = 3.2 * g; this._glow[1] = 1.65 * g; this._glow[2] = 0.72 * g;
        this.sprites?.push(this._v, this._glow, 0.72 + ab * 0.58);
      }
      // Dual-layer Mach-diamond core + hot amber tail plume (crisp light-off even at low ab).
      const count = this.rate(state, 'burner', (35 + 85 * ab) * scaleLod, step);
      for (let i = 0; i < count; i++) {
        const nozzle = nozzles[i % nozzles.length];
        nozzle.node.getWorldPosition(this._v);
        const core = (i & 1) === 0;
        const offset = core ? 0.08 : 0.48;
        this._pos[0] = this._v.x + bx * offset; this._pos[1] = this._v.y + by * offset; this._pos[2] = this._v.z + bz * offset;
        this.particles?.emit('fire', this._pos, {
          count: 1, dir: this._dir, speed: core ? 6.0 : 9.2,
          scale: core ? 0.64 + ab * 0.24 : 0.85 + ab * 0.36,
          life: core ? 0.18 : 0.38, spread: core ? 0.09 : 0.2,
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
      const count = this.rate(state, 'contrail', 30 * scaleLod, step);
      for (let i = 0; i < count; i++) {
        wingtips[i % wingtips.length].getWorldPosition(this._v);
        this._pos[0] = this._v.x; this._pos[1] = this._v.y; this._pos[2] = this._v.z;
        this.particles?.emit('water', this._pos, { count: 1, speed: 0.1, life: 3, scale: 0.6, alpha: 0.8, near: true });
      }
      if (count) this.count('contrail');
    }

    // Low-AGL jet-blast ground dust / water spray wake when skimming terrain or rivers.
    const wakeMax = this.config.jetWakeAgl ?? 14;
    if (airborne && speed > 20 && agl.ground && agl.height > 0.2 && agl.height <= wakeMax) {
      const strength = (1 - agl.height / wakeMax) * Math.min(1.2, speed / 55);
      const count = this.rate(state, 'jetWake', 28 * strength * scaleLod, step);
      if (count) {
        const p = item.root.position;
        const fluid = agl.ground.fluid;
        const tint = fluid ? null : this.tint(agl.ground.block);
        for (let i = 0; i < count; i++) {
          const spreadX = (Math.random() - 0.5) * 4.2, spreadZ = (Math.random() - 0.5) * 4.2;
          this._pos[0] = p.x + bx * 2.5 + spreadX;
          this._pos[1] = agl.ground.y + 0.18;
          this._pos[2] = p.z + bz * 2.5 + spreadZ;
          this._dir[0] = bx * 0.7 + (Math.random() - 0.5) * 0.5;
          this._dir[1] = fluid ? 0.55 + strength * 0.35 : 0.22 + strength * 0.18;
          this._dir[2] = bz * 0.7 + (Math.random() - 0.5) * 0.5;
          if (fluid) {
            this.particles?.emit('water', this._pos, {
              count: 1, dir: this._dir, speed: 2.5 + strength * 3.2,
              scale: 1.0 + strength * 0.8, alpha: 0.52, life: 0.65, ground: agl.ground.y - 0.1,
            });
          } else {
            this.particles?.emit('dust', this._pos, {
              count: 1, dir: this._dir, speed: 3.0 + strength * 3.8,
              scale: 1.15 + strength * 0.7, alpha: 0.55, life: 0.75,
              color0: tint, color1: tint, ground: agl.ground.y,
            });
          }
        }
        this._dir[0] = bx; this._dir[1] = by; this._dir[2] = bz;
        this.count(fluid ? 'spray' : 'jetWake');
      }
    }

    // Continuous G-load: prefer authoritative `row.gLoad`, else snapshot-delta-timed smooth acceleration + gravity
    // (eliminates 20 Hz snapshot quantization flicker on 60–144 fps renders).
    let g = 1;
    if (Number.isFinite(row.gLoad)) {
      g = Math.max(0, row.gLoad);
      state.gLoad = g;
    } else if (state.vel && step > 0) {
      state.velAge = (state.velAge ?? 0) + step;
      const dvx = this._vel[0] - state.vel[0], dvy = this._vel[1] - state.vel[1], dvz = this._vel[2] - state.vel[2];
      if (dvx * dvx + dvy * dvy + dvz * dvz > 1e-8) {
        const dtSnap = Math.max(step, state.velAge);
        const instG = Math.hypot(dvx / dtSnap, dvy / dtSnap + 9.81, dvz / dtSnap) / 9.81;
        state.gLoad = Number.isFinite(state.gLoad) ? state.gLoad + (instG - state.gLoad) * Math.min(1, dtSnap * 14) : instG;
        state.velAge = 0;
      } else if (state.velAge > 0.09) {
        state.gLoad = (state.gLoad ?? 1) + (1 - (state.gLoad ?? 1)) * (1 - Math.exp(-step * 8));
      }
      g = state.gLoad ?? 1;
    }

    const absAoa = Number.isFinite(row.aoa) ? Math.abs(row.aoa) : 0;
    const vortexTrigger = g > this.config.vortexG || (airborne && speed > 24 && absAoa > 0.19);
    // Wingtip vortices & high-G / high-AoA over-wing condensation ribbons.
    if (vortexTrigger && wingtips.length) {
      const gExcess = Math.max(0, g - this.config.vortexG) / 2.2;
      const aoaExcess = Math.max(0, absAoa - 0.19) / 0.11;
      const intensity = Math.min(2.2, Math.max(gExcess, aoaExcess) + 0.55);
      const count = this.rate(state, 'vortex', 76 * intensity * (this.low ? 0.5 : 1), step);
      for (let i = 0; i < count; i++) {
        wingtips[i % wingtips.length].getWorldPosition(this._v);
        this._pos[0] = this._v.x; this._pos[1] = this._v.y; this._pos[2] = this._v.z;
        this.particles?.emit('water', this._pos, {
          count: 1, speed: 0.05, life: 0.65 + intensity * 0.2, scale: 0.34 + intensity * 0.11,
          alpha: 0.72, color0: VAPOR_COL, color1: VAPOR_COL,
        });
      }
      // Sustained high-G (>3.4G) or high-AoA (>0.22 rad) LERX / wing-root condensation sheets.
      if (!this.low && (g > 3.4 || absAoa > 0.22) && count) {
        const lerx = item.model.fxAnchors?.lerx;
        const vaporAlpha = Math.min(0.46, 0.24 + intensity * 0.12);
        for (let s = 0; s < 2; s++) {
          if (lerx?.[s]) lerx[s].getWorldPosition(this._v);
          else this._v.set(s ? 1.35 : -1.35, 1.48, 0.35).applyMatrix4(item.root.matrixWorld);
          this._pos[0] = this._v.x; this._pos[1] = this._v.y; this._pos[2] = this._v.z;
          this.particles?.emit('water', this._pos, {
            count: 1, dir: this._dir, speed: 1.6, life: 0.24, scale: 0.95 + intensity * 0.18, alpha: vaporAlpha,
            color0: VAPOR_COL, color1: VAPOR_COL, velocity: this._vel,
          });
        }
      }
      if (count) this.count('vortex');
    }

    // Airbrake turbulent dorsal wake wisps when braking at speed.
    const airbrake = Number.isFinite(row.airbrake) ? Math.max(0, Math.min(1, row.airbrake)) : 0;
    if (airborne && airbrake > 0.15 && speed > 22) {
      const count = this.rate(state, 'airbrake', 24 * airbrake * scaleLod, step);
      for (let i = 0; i < count; i++) {
        this._v.set((Math.random() - 0.5) * 1.1, 1.88, 1.45).applyMatrix4(item.root.matrixWorld);
        this._pos[0] = this._v.x; this._pos[1] = this._v.y; this._pos[2] = this._v.z;
        this.particles?.emit('smoke', this._pos, {
          count: 1, dir: this._dir, speed: 3.2, spread: 0.28, life: 0.26, scale: 0.55 + airbrake * 0.25,
          alpha: 0.24, color0: BRAKE_COL, color1: VAPOR_COL, velocity: this._vel,
        });
      }
      if (count) this.count('airbrake');
    }

    // Stall separated-flow wing wisps when stalled airborne.
    if (airborne && row.stalled === true && speed > 8) {
      const count = this.rate(state, 'stall', 18 * scaleLod, step);
      for (let i = 0; i < count; i++) {
        const side = (i & 1) ? 1 : -1;
        this._v.set(side * (1.4 + Math.random() * 2.2), 1.52, 0.9 + Math.random() * 0.8).applyMatrix4(item.root.matrixWorld);
        this._pos[0] = this._v.x; this._pos[1] = this._v.y; this._pos[2] = this._v.z;
        this.particles?.emit('water', this._pos, {
          count: 1, dir: this._dir, speed: 1.8, spread: 0.45, life: 0.3, scale: 0.65,
          alpha: 0.32, color0: VAPOR_COL, color1: BRAKE_COL, velocity: this._vel,
        });
      }
      if (count) this.count('stall');
    }

    // Transonic / high-speed airflow condensation shimmer near top speed / afterburner dive.
    if (!this.low && airborne && speed > 66) {
      const machFrac = Math.min(1, (speed - 66) / 14);
      const count = this.rate(state, 'mach', 22 * machFrac, step);
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        this._v.set(Math.cos(a) * 1.45, 1.35 + Math.sin(a) * 0.65, 0.4).applyMatrix4(item.root.matrixWorld);
        this._pos[0] = this._v.x; this._pos[1] = this._v.y; this._pos[2] = this._v.z;
        this.particles?.emit('water', this._pos, {
          count: 1, dir: this._dir, speed: 2.2, spread: 0.14, life: 0.14, scale: 0.72 + machFrac * 0.25,
          alpha: 0.26 * machFrac, color0: VAPOR_COL, color1: VAPOR_COL, velocity: this._vel,
        });
      }
      if (count) this.count('mach');
    }

    if (!state.vel) state.vel = [this._vel[0], this._vel[1], this._vel[2]];
    else { state.vel[0] = this._vel[0]; state.vel[1] = this._vel[1]; state.vel[2] = this._vel[2]; }
  }

  dispose() {
    this.particles = this.sprites = null;
  }
}
