// FLAME TURRET: swings onto the nearest swarm and hoses it with a short cone. Everything in
// the cone takes fire damage and keeps burning for a while. The tank empties and refills.
// Client: ['flame_jet', id, yaw, pitch, firing 0|1], ['flame_burn', ms, unitNumber, ...].
import { FACING_YAW, RUINED_SLOWDOWN, aimPoint, clearLine, hurtUnit, poweredKind, round2, wrap } from './_powered.js';
import { losCandidates } from './_voxel.js';
import { towerSpecs } from '../../../../../../shared/invasion/tower-mods.js';

export const FLAME_SPEC = Object.freeze({
  weapon: 'flameturret', cls: 'fire', range: 17, originY: 4.25, muzzle: 1.3,
  halfAngle: 0.38, pitch: Object.freeze([-1.3, 0.5]), turn: 3.4, aligned: 0.3,
  damage: 24, hitMs: 200, burnMs: 2600, burnDamage: 16, burnTickMs: 500,
  fuelMs: 4200, refillMs: 1600, scanMs: 220, resendMs: 300,
  weight: Object.freeze({ light: 1, medium: 2, heavy: 6, siege: 12 }), bossWeight: 14,
});

const LOS_CANDIDATES = 6;
const SPECS = towerSpecs('flame', FLAME_SPEC), specOf = s => SPECS[s.data.mod ?? 0];

const visible = (s, t, ctx, u) => clearLine(s, ctx, [t.x, t.y, t.z], aimPoint(u)) || clearLine(s, ctx, [t.x, t.y, t.z], aimPoint(u, 0.95));

function acquire(s, t, ctx) {
  const S = specOf(s), found = [];
  for (const u of ctx.units.grid.query(t.x, t.z, S.range)) {
    if (!u.alive) continue;
    const p = aimPoint(u), flat = Math.hypot(p[0] - t.x, p[2] - t.z), d = Math.hypot(flat, p[1] - t.y);
    if (d - u.def.radius > S.range * 0.95) continue;
    const pitch = Math.atan2(p[1] - t.y, flat);
    if (pitch < S.pitch[0] - S.halfAngle || pitch > S.pitch[1] + S.halfAngle) continue;
    let score = d * (u.def.boss ? S.bossWeight : S.weight[u.def.armor] ?? 1);
    if (u.id === t.target) score *= 0.75;
    found.push({ u, score });
  }
  found.sort((a, b) => a.score - b.score);
  const los = losCandidates(t, found, ctx.engine.now, LOS_CANDIDATES);
  for (const { u } of los.rows) {
    if (visible(s, t, ctx, u)) return u;
    los.blocked(u);
  }
  return null;
}

function spray(s, t, ctx, now) {
  const S = specOf(s), cp = Math.cos(t.pitch), ignited = [];
  const dx = -Math.sin(t.yaw) * cp, dy = Math.sin(t.pitch), dz = -Math.cos(t.yaw) * cp;
  for (const u of ctx.units.grid.query(t.x, t.z, S.range)) {
    if (!u.alive) continue;
    const p = aimPoint(u), vx = p[0] - t.x, vy = p[1] - t.y, vz = p[2] - t.z, d = Math.hypot(vx, vy, vz) || 1;
    if (d - u.def.radius > S.range) continue;
    const off = Math.acos(Math.max(-1, Math.min(1, (vx * dx + vy * dy + vz * dz) / d)));
    if (off > S.halfAngle + Math.atan2(u.def.radius + u.def.height * 0.25, d) || !visible(s, t, ctx, u)) continue;
    if (hurtUnit(s, ctx, u, S.damage * (1 - 0.35 * Math.min(1, d / S.range)), p, S.cls, S.weapon)) continue;
    let burn = t.burns.get(u.id);
    if (!burn) t.burns.set(u.id, burn = { until: 0, shownUntil: 0 });
    burn.until = now + S.burnMs;
    if (now > burn.shownUntil - 500) { burn.shownUntil = burn.until; ignited.push(u.n); }
  }
  // A kill above may have brought the turret down: extinguish() has spoken, nothing new is lit.
  if (ignited.length && s.stage < 3) ctx.fx('flame_burn', S.burnMs, ...ignited);
}

function smoulder(s, t, ctx, now) {
  const S = specOf(s);
  if (!t.burns.size || now < t.burnAt) return;
  t.burnAt = now + S.burnTickMs;
  for (const [id, burn] of t.burns) {
    const u = ctx.units.get(id);
    if (!u?.alive || now > burn.until) { t.burns.delete(id); continue; }
    hurtUnit(s, ctx, u, S.burnDamage, aimPoint(u), S.cls, S.weapon);
  }
}

/** Burns end with their turret: clients get what another turret still keeps going, usually 0 ms. */
function extinguish(s, ctx) {
  const t = s.data.gun, now = ctx.engine.now;
  if (!t?.burns.size) return;
  const shown = new Map();
  for (const [id, burn] of t.burns) {
    const u = ctx.units.get(id);
    if (!u?.alive || burn.shownUntil <= now) continue;
    let other = null;
    for (const o of ctx.system.items.values()) {
      const b = o.kind === 'flame' && o !== s ? o.data.gun?.burns.get(id) : null;
      if (b && b.until > (other?.until ?? now)) other = b;
    }
    if (other) other.shownUntil = other.until;
    const ms = other ? Math.round(other.until - now) : 0;
    if (!shown.has(ms)) shown.set(ms, []);
    shown.get(ms).push(u.n);
  }
  t.burns.clear();
  for (const [ms, numbers] of shown) ctx.fx('flame_burn', ms, ...numbers);
}

const kind = poweredKind('flame', {
  originY: FLAME_SPEC.originY,
  init: s => ({ yaw: FACING_YAW[s.facing] ?? 0, pitch: 0, target: null, scanAt: 0, hitAt: 0, burnAt: 0,
    fuel: FLAME_SPEC.fuelMs, dryUntil: 0, firing: false, sendAt: 0, burns: new Map() }),
  tick(s, t, dt, ctx) {
    const S = specOf(s), now = ctx.engine.now;
    smoulder(s, t, ctx, now);
    let u = t.target ? ctx.units.get(t.target) : null;
    if (now >= t.scanAt || (t.target && !u?.alive)) {
      t.scanAt = now + S.scanMs;
      u = acquire(s, t, ctx);
      t.target = u?.id ?? null;
    }
    if (t.dryUntil && now >= t.dryUntil) { t.dryUntil = 0; t.fuel = S.fuelMs; }
    let firing = false;
    if (u?.alive) {
      const p = aimPoint(u, 0.5), dx = p[0] - t.x, dz = p[2] - t.z;
      const dyaw = wrap(Math.atan2(-dx, -dz) - t.yaw), max = S.turn * dt;
      t.yaw = wrap(t.yaw + Math.max(-max, Math.min(max, dyaw)));
      const want = Math.max(S.pitch[0], Math.min(S.pitch[1], Math.atan2(p[1] - t.y, Math.hypot(dx, dz))));
      t.pitch += Math.max(-max, Math.min(max, want - t.pitch));
      firing = !t.dryUntil && Math.abs(dyaw) < S.aligned;
    }
    if (firing) {
      t.fuel -= dt * 1000;
      if (t.fuel <= 0) t.dryUntil = now + S.refillMs * (s.stage === 2 ? RUINED_SLOWDOWN : 1);
      if (now >= t.hitAt) { t.hitAt = now + S.hitMs; spray(s, t, ctx, now); }
    } else if (!t.dryUntil) t.fuel = Math.min(S.fuelMs, t.fuel + dt * 500);
    if (firing !== t.firing || (firing && now >= t.sendAt)) {
      t.firing = firing;
      t.sendAt = now + S.resendMs;
      ctx.fx('flame_jet', s.id, round2(t.yaw), round2(t.pitch), firing ? 1 : 0);
    }
  },
});

export default {
  ...kind,
  stage(s, stage, ctx) {
    if (stage >= 3) extinguish(s, ctx);
    kind.stage.call(this, s, stage, ctx);
  },
  remove(s, ctx) {
    extinguish(s, ctx);
    kind.remove.call(this, s, ctx);
  },
};
