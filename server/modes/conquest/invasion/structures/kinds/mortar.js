// MORTAR PIT: looks for the most valuable group of ground units far out and lobs a salvo at it,
// leading their march. Indirect fire: no sight line, only open sky over the tube.
// Client: ['mortar_fire', id, fx, fy, fz, tx, ty, tz, flightMs, radius]; the impact is a `boom`.
import { raycastVoxels } from '../../../../../../shared/raycast.js';
import { RUINED_SLOWDOWN, poweredKind, round2 } from './_powered.js';
import { blastOwner } from './mgturret.js';
import { towerSpecs } from '../../../../../../shared/invasion/tower-mods.js';

export const MORTAR_SPEC = Object.freeze({
  weapon: 'mortarpit', style: 'mortarpit', range: 115, minRange: 16, originY: 3.3,
  damage: 210, radius: 5.5, shells: 3, gapMs: 450, scatter: 2.3,
  intervalMs: 6200, scanMs: 500, skyClear: 28,
  /** A salvo needs this much in one blast: three light units, or one heavy. */
  minValue: 3, value: Object.freeze({ light: 1, medium: 1.8, heavy: 4, siege: 6 }), bossValue: 7,
  /** No shell is aimed this close to a defender on foot. */
  safety: 8.5,
});

const SPECS = towerSpecs('mortar', MORTAR_SPEC), specOf = s => SPECS[s.data.mod ?? 0];
const flightFor = d => Math.round(Math.max(1700, Math.min(3000, 1450 + d * 13)));

function predict(u, t) {
  const sec = flightFor(Math.hypot(u.x - t.x, u.z - t.z)) / 1000 * 0.85;
  return [u.x + (u.vx || 0) * sec, u.y, u.z + (u.vz || 0) * sec];
}

function friendsNear(ctx, x, z, r) {
  for (const p of ctx.engine.entities.values()) {
    if (p.state === 'alive' && ctx.policy.teamFor(p) === 'alpha' && (p.x - x) ** 2 + (p.z - z) ** 2 < r * r) return true;
  }
  return false;
}

function openSky(s, t, ctx) {
  const at = ctx.engine.solidAt, own = ctx.system;
  return !raycastVoxels((x, y, z) => at(x, y, z) && own.atCell(x, y, z) !== s, t.x, t.y, t.z, 0, 1, 0, MORTAR_SPEC.skyClear);
}

function acquire(s, t, ctx) {
  const S = specOf(s);
  let best = null, bestValue = S.minValue - 1e-6;
  for (const u of ctx.units.grid.query(t.x, t.z, S.range)) {
    if (!u.alive || u.def.nav === 'air' || ctx.system.arriving(u)) continue;
    const d = Math.hypot(u.x - t.x, u.z - t.z);
    if (d < S.minRange || d > S.range * (ctx.sight ?? 1)) continue;
    let value = 0;
    for (const o of ctx.units.grid.query(u.x, u.z, S.radius * 0.8)) {
      if (o.alive && o.def.nav !== 'air') value += o.def.boss ? S.bossValue : S.value[o.def.armor] ?? 1;
    }
    if (value <= bestValue) continue;
    const p = predict(u, t);
    if (friendsNear(ctx, p[0], p[2], S.safety) || Math.hypot(p[0] - t.x, p[2] - t.z) < S.minRange * 0.75) continue;
    best = u; bestValue = value;
  }
  return best;
}

function fire(s, t, ctx) {
  const S = specOf(s), api = ctx.api, salvo = t.salvo;
  const u = ctx.units.get(salvo.target);
  if (u?.alive) salvo.at = predict(u, t);
  const a = api.rand() * Math.PI * 2, r = salvo.left === S.shells ? 0 : S.scatter * (0.5 + 0.5 * api.rand());
  const x = salvo.at[0] + Math.cos(a) * r, z = salvo.at[2] + Math.sin(a) * r;
  if (friendsNear(ctx, x, z, S.safety - 2)) return;
  const top = api.topY(x, z), y = (Math.abs(top - salvo.at[1]) < 12 ? top : salvo.at[1]) + 0.3;
  const d = Math.hypot(x - t.x, z - t.z) || 1, flight = flightFor(d);
  const fx = t.x + (x - t.x) / d * 0.45, fz = t.z + (z - t.z) / d * 0.45;
  // Queued with the unit ordnance: a shell in the air still lands if the pit falls.
  api.explode(x, y, z, { radius: S.radius, damage: S.damage, style: S.style, owner: blastOwner(s, ctx), weapon: S.weapon, delayMs: flight,
    // For whoever can shoot it down on the way (lessons.js).
    lob: { from: [fx, t.y, fz], ms: flight } });
  ctx.fx('mortar_fire', s.id, round2(fx), round2(t.y), round2(fz), round2(x), round2(y), round2(z), flight, S.radius);
}

export default poweredKind('mortar', {
  originY: MORTAR_SPEC.originY,
  init: () => ({ readyAt: 0, salvo: null }),
  tick(s, t, dt, ctx) {
    const S = specOf(s), now = ctx.engine.now;
    if (t.salvo) {
      if (now < t.salvo.nextAt) return;
      fire(s, t, ctx);
      t.salvo.nextAt = now + S.gapMs;
      if (--t.salvo.left <= 0) t.salvo = null;
      return;
    }
    if (now < t.readyAt) return;
    t.readyAt = now + S.scanMs;
    if (!openSky(s, t, ctx)) return;
    const u = acquire(s, t, ctx);
    if (!u) return;
    t.salvo = { target: u.id, at: predict(u, t), left: S.shells, nextAt: now };
    t.readyAt = now + S.intervalMs * (s.stage === 2 ? RUINED_SLOWDOWN : 1);
  },
});
