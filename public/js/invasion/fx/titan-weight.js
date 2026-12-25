/**
 * Weight of the heavy and siege ground units: dust where a foot comes down and camera shake scaled by
 * the unit's size and its distance to the camera. Presentation only, nothing is read back.
 *
 * Footfalls come off the clock the models pose with (presented `walk` + `seed`, the model's stride and
 * leg offsets): a leg lands whenever floor(walk / stride + seed + offset) steps up. Tracked hulls have
 * no feet and hold a low rumble while they drive; their dust is drawn by their models. Flyers are skipped.
 *
 * Dust goes into the shared pooled ParticleField, for units on screen only and at most MAX_BURSTS feet a
 * frame. Shake is a floor on the shared trauma bus, not a sum: a frame raises trauma to the strongest
 * single footfall, so a column of walkers cannot saturate it. Off with REDUCED MOTION.
 */
import { UNIT_STATE } from '../../../../shared/invasion/wire.js';
import { displaySettings } from '../../ui/display-settings.js';

export const MAX_BURSTS = 12;
export const MAX_TRAUMA = 0.6;
const RUMBLE = 0.55;

// feet: [cycle offset, x, z] in model space where the foot touches down (forward is -Z); copied from the
// gait of units/models/<id>.js. `own`: the model draws and shakes its steps itself while it is on screen,
// so only the steps behind the camera are added here.
export const GAITS = {
  sexton: { stride: 2.05, feet: [[0, 0.55, -0.5], [0.5, -0.55, -0.5]] },
  stilt: { stride: 4, feet: [[0, 0.88, -1.36], [0.5, -0.88, -1.36]], down: ['kneeR', 'kneeL'] },
  censer: { stride: 1.45, feet: [[0, -1.01, 0.41], [0.25, -1.01, -1.57], [0.5, 1.01, 0.41], [0.75, 1.01, -1.57]] },
  organist: { stride: 2.5, feet: [
    [0, 2.74, -3.44], [0.5, -2.74, -3.44], [0.5, 2.98, -0.5], [0, -2.98, -0.5], [0, 2.72, 2], [0.5, -2.72, 2],
  ] },
  cathedral: { stride: 6, own: true, feet: [[0.25, 0, 0], [0.75, 0, 0], [0, 0, 0], [0.5, 0, 0]] },
  abbot: { tracked: true },
  plowshare: { tracked: true },
  carillon: { tracked: true },
  basilica: { tracked: true },
  refectory: { stride: 3.6, own: true, feet: [[0, 0, 0], [0.5, 0, 0]] },
};

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/** Per-def tuning, or null for units without ground weight. */
export function weightOf(def) {
  // A light unit twice its size (extras/litany GIANTS' MASS) has weight too.
  const grown = def.eliteScale ?? 1, giant = grown >= 1.6;
  if ((def.armor !== 'heavy' && def.armor !== 'siege' && !giant) || def.nav === 'air') return null;
  const size = Math.sqrt(def.height * def.radius), r = def.radius;
  // A heavy unit added later without a row above walks as a plain biped.
  const gait = GAITS[def.id] ?? { stride: def.height * 0.7, feet: [[0, r * 0.5, -r * 0.4], [0.5, -r * 0.5, -r * 0.4]] };
  return {
    stride: (gait.stride ?? 1) * (GAITS[def.id] ? grown : 1), feet: gait.feet ?? [], tracked: !!gait.tracked, own: !!gait.own, down: gait.down ?? null,
    peak: clamp(0.24 + 0.09 * size, 0.25, MAX_TRAUMA),
    range: 8 + 8 * size,
    dustRange: 60 + 20 * size,
    count: Math.round(2.5 + 1.6 * size),
    scale: 0.5 + 0.32 * size,
    speed: 0.9 + 0.25 * size,
    grit: size >= 2.5 ? Math.round(size) : 0,
  };
}

/** Trauma of a source `distance` metres from the eye: `peak` up close, nothing at `range`. Linear: the bus squares it. */
export function traumaAt(peak, range, distance) {
  const k = 1 - Math.max(0, distance) / range;
  return k > 0 ? peak * k : 0;
}

function grounded(unit, w) {
  const s = unit.state;
  if (s === UNIT_STATE.DYING || s === UNIT_STATE.JUMP || s === UNIT_STATE.CLIMB || unit.hold) return false;
  if (!w.down) return true;
  if (s === UNIT_STATE.SPECIAL2) return false;
  const bits = unit.type?.zoneBits;
  if (!bits || !unit.parts) return true;
  for (const zone of w.down) {
    const bit = bits.get(zone);
    if (bit === undefined || !(unit.parts >> bit & 1)) return true;
  }
  return false;
}

export function create(ctx) {
  const weights = new Map();
  // Step counters per unit record; they go with the record.
  let steps = new WeakMap();
  const at = [0, 0, 0];
  const dust = { count: 0, scale: 1, speed: 1, spread: 1.45, alpha: 1 };
  const grit = { count: 0, scale: 1, speed: 0.55, spread: 1.1 };

  function burst(unit, w, x, z, strength, far) {
    let y = unit.y;
    if (ctx.groundAt) {
      const g = ctx.groundAt(x, unit.y + 0.5, z);
      if (Math.abs(g - unit.y) < 2.5) y = g;
    }
    at[0] = x; at[1] = y + 0.15; at[2] = z;
    dust.count = Math.max(2, Math.round(w.count * (far ? 0.5 : 1)));
    dust.scale = w.scale; dust.speed = w.speed; dust.alpha = strength;
    ctx.particles.emit('dust', at, dust);
    if (w.grit && !far) {
      grit.count = w.grit; grit.scale = 0.6 + w.scale * 0.4;
      ctx.particles.emit('debris', at, grit);
    }
  }

  return {
    update(dt, frame) {
      const view = ctx.units, camera = frame?.camera ?? ctx.camera;
      if (!view || !camera || !(dt > 0)) return;
      const eye = camera.position;
      let strongest = 0, bursts = 0;
      for (const unit of view.units.values()) {
        if (!unit.present) continue;
        const def = unit.def;
        let w = weights.get(def);
        if (w === undefined) weights.set(def, w = weightOf(def));
        if (!w) continue;
        const moving = unit.speed > 0.4 && grounded(unit, w);
        const pace = clamp(unit.speed / (def.speed * 0.8), 0, 1);
        if (w.tracked) {
          if (!moving) continue;
          const d = Math.hypot(unit.x - eye.x, unit.y - eye.y, unit.z - eye.z) - def.radius;
          strongest = Math.max(strongest, traumaAt(w.peak * RUMBLE * pace, w.range, d));
          continue;
        }
        const feet = w.feet;
        let counts = steps.get(unit);
        const fresh = !counts;
        if (fresh) steps.set(unit, counts = new Int32Array(feet.length));
        const clock = unit.walk / w.stride + unit.seed;
        let c = 1, s = 0, turned = false;
        for (let i = 0; i < feet.length; i++) {
          // Counted even while gated, so no stale step fires when the unit gets going again.
          const n = Math.floor(clock + feet[i][0]), landed = !fresh && n > counts[i];
          counts[i] = n;
          if (!landed || !moving) continue;
          if (!turned) { c = Math.cos(unit.yaw); s = Math.sin(unit.yaw); turned = true; }
          const fx = feet[i][1], fz = feet[i][2], x = unit.x + fx * c + fz * s, z = unit.z - fx * s + fz * c;
          const d = Math.hypot(x - eye.x, unit.y - eye.y, z - eye.z);
          const strength = 0.45 + 0.55 * pace;
          if (!w.own || !unit.visible) strongest = Math.max(strongest, traumaAt(w.peak * strength, w.range, d - def.radius));
          if (w.own || !unit.visible || d > w.dustRange || bursts >= MAX_BURSTS || !ctx.particles) continue;
          burst(unit, w, x, z, strength, d > w.dustRange * 0.5);
          bursts++;
        }
      }
      if (strongest <= 0 || displaySettings().reducedMotion || ctx.player?.alive === false || ctx.root?.visible === false) return;
      const shake = ctx.cameraShake;
      if (shake && strongest > shake.trauma) shake.add(strongest - shake.trauma);
    },
    dispose() {
      weights.clear();
      steps = new WeakMap();
    },
  };
}
