// What the four contraptions share: throwing machines with api.fling and charging them for the fall, the row of
// state the clients get (extras/contraptions/index.js), and who is standing where.
import { FALL } from '../../../../../../shared/invasion/extras/contraptions.js';
import { hurtUnit, round2 } from './_powered.js';

const TRICK_MS = 6000;

/** The rows every client keeps: [mode, server ms it began at, ...numbers]. */
export function setRow(s, ctx, mode, ...numbers) {
  s.data.row = [mode, Math.round(ctx.engine.now), ...numbers];
  ctx.policy.extras?.get('contraptions')?.changed();
}

export const fx = (ctx, what, ...numbers) => ctx.fx(`x_contraptions_${what}`, ...numbers.map(n => (Number.isInteger(n) || typeof n === 'string' ? n : round2(n))));

/** During the last collapse of a match nothing new starts. */
export const resting = ctx => !!ctx.policy.finale?.active;

/** A throw worth telling about: the builder's trick, at most one every few seconds and contraption. */
export function trick(s, ctx) {
  const now = ctx.engine.now;
  if (!s.by || now < (s.data.trickAt ?? 0)) return;
  s.data.trickAt = now + TRICK_MS;
  ctx.policy.extras?.get('overkill')?.trick?.(s.by, 'homerun');
}

/**
 * Throw `u` and charge it for the landing: by the height it falls from, more at the foot of a wall, all of it in water
 * (they do not swim). Whoever stands where it comes down is bowled over. onEnd(u, dead, landing).
 */
export function throwUnit(s, ctx, u, { dx, dz, dist, apex, weapon, onEnd = null }) {
  const flight = ctx.api.fling(u, { dx, dz, dist, apex, onLand(unit, land) {
    const at = [unit.x, unit.y + 0.2, unit.z];
    fx(ctx, 'fall', unit.x, unit.y, unit.z, land.wet ? 2 : land.slam ? 1 : 0, unit.def.radius);
    const cost = land.wet ? unit.maxHp * 10 : FALL.base + FALL.perMetre * land.drop + (land.slam ? FALL.slam : 0);
    const dead = hurtUnit(s, ctx, unit, cost, at, land.wet ? 'explosive' : 'collision', weapon);
    if (!dead) ctx.api.stagger(unit, FALL.staggerMs);
    let bowled = 0;
    if (!land.wet) for (const o of ctx.units.grid.query(unit.x, unit.z, FALL.bowlRadius)) {
      if (o === unit || !o.alive || o.motion || o.def.nav === 'air' || Math.abs(o.y - unit.y) > 1.5 || ctx.system.arriving(o)) continue;
      if (o.def.armor !== 'light' && o.def.armor !== 'medium') continue;
      if (!hurtUnit(s, ctx, o, FALL.bowl, at, 'collision', weapon)) ctx.api.stagger(o, FALL.bowlMs);
      bowled++;
    }
    if (dead || bowled > 1) trick(s, ctx);
    onEnd?.(unit, dead, land);
  } });
  if (flight) fx(ctx, 'fly', u.n, flight.ms);
  return flight;
}

/** Soldiers on their feet for whom `inside(p)` holds. */
export function* soldiers(ctx, inside) {
  for (const p of ctx.engine.entities.values()) {
    if (p.state === 'alive' && !p.vehicleId && ctx.policy.teamFor(p) === 'alpha' && inside(p)) yield p;
  }
}

/** The breakable part of `u` nearest to `point`, still on it; null when it has none left. */
export function partNear(u, point) {
  const c = Math.cos(u.yaw), si = Math.sin(u.yaw);
  let best = null, near = Infinity;
  u.hpZones.forEach((zone, i) => {
    if ((u.parts >> i) & 1) return;
    const x = (zone.min[0] + zone.max[0]) / 2, y = (zone.min[1] + zone.max[1]) / 2, z = (zone.min[2] + zone.max[2]) / 2;
    const d = (u.x + x * c + z * si - point[0]) ** 2 + (u.y + y - point[1]) ** 2 + (u.z - x * si + z * c - point[2]) ** 2;
    if (d < near) { near = d; best = zone.id; }
  });
  return best;
}
