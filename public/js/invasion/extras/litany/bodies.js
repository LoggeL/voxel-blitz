/**
 * What a litany does to the drawn bodies: the tumbling, bowing and falling over of units that carry the flag `act`, the
 * common step of a procession, and how a unit full of helium dies. The server moves them; this only turns them.
 */
import { LITANY_FLAG } from '../../../../../shared/invasion/extras/litany.js';

const TAU = Math.PI * 2;
const ease = (a, b, dt, seconds) => a + (b - a) * (1 - Math.exp(-dt / seconds));

export const acts = unit => (unit.flags & LITANY_FLAG.act) !== 0;

/** One tilt per unit that needs one, thrown away with the unit's record. */
function tiltOf(unit) {
  if (!unit.tilt || !unit.tilt.sung) unit.tilt = { x: 1, z: 0, a: 0, h: 0, lift: 0, turn: 0, sung: true };
  return unit.tilt;
}

export const POSES = {
  /** Head over heels about its own middle, slowly; it lands on its feet, more or less. */
  gravity(unit, on, dt) {
    if (!on && !unit.tilt?.sung) return;
    const t = tiltOf(unit), way = unit.seed < 0.5 ? -1 : 1;
    t.h = unit.def.height * 0.5;
    if (on) {
      if (!t.turn) { const a = unit.seed * TAU; t.x = Math.cos(a); t.z = Math.sin(a); t.turn = 1; }
      t.a += way * (1.5 + unit.seed * 1.2) * dt;
      return;
    }
    const home = Math.round(t.a / TAU) * TAU;
    t.a = ease(t.a, home, dt, 0.12);
    if (Math.abs(t.a - home) < 0.02) unit.tilt = null;
  },

  /** So light that every step throws it from one foot to the other. */
  helium(unit, on, dt) {
    if (!(unit.scale < 0.95) || unit.def.nav === 'air') return;
    const t = tiltOf(unit), go = Math.min(1, unit.speed / 2), k = Math.sin(unit.walk * 4.4 / Math.max(0.5, unit.scale * 1.6) + unit.seed * TAU);
    // Rolls about the line it walks along.
    t.x = -Math.sin(unit.yaw); t.z = -Math.cos(unit.yaw);
    t.a = ease(t.a, 0.3 * k * go, dt, 0.03);
    t.lift = 0.13 * go * Math.abs(k);
  },

  /** Down on its knees and bowed towards wherever it was going. */
  hour(unit, on, dt) {
    if (!on && !unit.tilt?.sung) return;
    const t = tiltOf(unit), c = Math.cos(unit.yaw), s = Math.sin(unit.yaw);
    t.x = c; t.z = -s; t.h = unit.def.height * 0.18;
    t.a = ease(t.a, on ? -(0.42 + 0.14 * unit.seed) : 0, dt, on ? 0.16 : 0.22);
    if (!on && t.a > -0.02) unit.tilt = null;
  },

  /** Feet from under it, flat on its back or its face, and turning as it slides. */
  oil(unit, on, dt) {
    if (!on && !unit.tilt?.sung) return;
    const t = tiltOf(unit);
    if (on) {
      if (!t.turn) { t.turn = unit.yaw + (unit.seed < 0.7 ? Math.PI : 0); }
      else t.turn += (unit.seed - 0.5) * 2.6 * Math.min(6, unit.speed) * dt;
      // Falls towards (-sin, -cos) of `turn`: the axis lies square to that.
      t.x = Math.cos(t.turn); t.z = -Math.sin(t.turn);
    } else if (t.a > -0.03) { unit.tilt = null; return; }
    t.a = ease(t.a, on ? -1.42 : 0, dt, on ? 0.09 : 0.16);
    const down = Math.min(1, -t.a / 1.42), half = unit.def.height * 0.5;
    t.h = half;
    t.lift = -(half - Math.min(half, unit.def.radius * 0.75)) * down;
  },
};

/** Straighten everybody up (the litany is over). */
export function straighten(units) {
  for (const unit of units) {
    if (unit.tilt?.sung && !unit.die) unit.tilt = null;
    if (unit.step != null) unit.step = null;
  }
}

/** The death of a unit filled with helium: round and round, up, smaller and smaller, and pop. */
export function balloon(unit, ctx) {
  if (!(unit.scale < 0.95) || unit.def.boss) return null;
  const life = 0.8 + Math.random() * 0.75, size = unit.scale, spin = (Math.random() < 0.5 ? -1 : 1) * (5 + Math.random() * 5);
  const at = [0, 0, 0], puff = { count: 1, scale: 0.35, speed: 0.6 };
  let heading = Math.random() * TAU, next = 0, popped = false;
  const phase = Math.random() * TAU, tilt = unit.tilt = { x: 1, z: 0, a: 0, h: unit.def.height * 0.5, lift: 0 };
  ctx.sound?.('litanyDeflate', [unit.x, unit.y + 1, unit.z], { args: [life, unit.def.radius], cat: 'whistle', gain: 0.5, ref: 7, max: 75, priority: 0.7 });
  return { life, step(u, t, dt) {
    const k = Math.min(1, t / life), v = 5 + 10 * k;
    heading += spin * (0.6 + 0.8 * Math.sin(t * 7 + phase)) * dt;
    u.x += Math.cos(heading) * v * dt;
    u.z += Math.sin(heading) * v * dt;
    u.y += (4.2 + 5.5 * Math.sin(t * 8 + phase)) * dt;
    const floor = ctx.groundAt?.(u.x, u.y + 0.5, u.z);
    if (Number.isFinite(floor) && u.y < floor + 0.1) u.y = floor + 0.1;
    // It gives off air: thinner all the time, with a flutter.
    u.scale = size * (1 - 0.5 * k + 0.07 * Math.sin(t * 46));
    tilt.x = Math.cos(heading + 1.57); tilt.z = Math.sin(heading + 1.57);
    tilt.a += (9 + 9 * k) * dt;
    if (t >= next) { next = t + 0.07; at[0] = u.x; at[1] = u.y + 0.4; at[2] = u.z; ctx.fx?.emit('smoke', at, puff); }
    if (t < life || popped) return;
    popped = true;
    ctx.fx?.sparks(u.x, u.y + 0.5, u.z, 10, { color: 0xffd9a0, speed: 6, size: 0.9, life: 0.28 });
    ctx.sound?.('litanyPop', [u.x, u.y + 0.5, u.z], { args: [unit.def.radius], cat: 'impact', gain: 0.75, ref: 8, max: 90, priority: 0.8 });
  } };
}
