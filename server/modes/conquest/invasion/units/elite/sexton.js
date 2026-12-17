// ASCENDED SEXTON. Hooks: ./README.md
//
// The trick is a backdraft. Behind a drilling SEXTON is the safe place to empty a magazine into its core;
// behind this one it is not. Somebody who stays at its back makes the core flare and a ring fill up on the
// ground over them, the unit plants itself, and when the ring is full the core vents through it.
//
// The answers: step out of the ring, or stay and put enough into the open core to choke the vent, which
// staggers it. Anything else that staggers it (an arm off, a heavy explosion) puts the vent out as well.
import { UNIT_STATE as S } from '../../../../../../shared/invasion/wire.js';

export const BACKDRAFT = Object.freeze({
  /** Metres beyond its hull in which a soldier behind it counts, and how far off straight back (cosine: 60 degrees). */
  reach: 5.5,
  rearCos: -0.5,
  /** Time somebody has to spend back there before the core flares; it runs down at half the rate. */
  loadMs: 700,
  tellMs: 1400,
  cooldownMs: 6500,
  /** Ring radius in metres per unit of scale (3.5 m at the default 1.3). */
  radius: 2.7,
  damage: 55,
  vehicleDamage: 150,
  knockback: 15,
  /** Share of max health dealt to the core during the tell that chokes the vent. */
  choke: 0.12,
  chokeStaggerMs: 1800,
});

/** Model space, unscaled: api.localToWorld scales it. */
const CORE = [0, 1.9, 0.7];
const round2 = n => Math.round(n * 100) / 100;

function flare(u, api, size) {
  const [x, y, z] = api.localToWorld(u, CORE);
  api.fx('boom', round2(x), round2(y), round2(z), round2(size * u.scale), 'core');
}

/** The nearest soldier in its rear arc that it has a line to, or null. */
function soldierBehind(u, api) {
  const bx = Math.sin(u.yaw), bz = Math.cos(u.yaw);
  let best = null, bestD = Infinity;
  for (const t of api.enemiesNear(u.x, u.y, u.z, u.def.radius + BACKDRAFT.reach)) {
    if (t.kind !== 'soldier' || Math.abs(t.y - u.y) > u.def.height) continue;
    const dx = t.x - u.x, dz = t.z - u.z, d = Math.hypot(dx, dz);
    if (d < 1e-4 || d >= bestD || -(bx * dx + bz * dz) / d > BACKDRAFT.rearCos) continue;
    if (!api.canSee(u, t.x, t.y + 1.1, t.z)) continue;
    best = t; bestD = d;
  }
  return best;
}

function ignite(u, api, v, t) {
  const B = BACKDRAFT, dx = t.x - u.x, dz = t.z - u.z, d = Math.hypot(dx, dz) || 1;
  v.r = B.radius * u.scale;
  const out = u.def.radius + v.r * 0.8;
  v.x = u.x + dx / d * out;
  v.z = u.z + dz / d * out;
  v.yaw = u.yaw;
  v.core = 0;
  v.load = 0;
  v.until = api.now + B.tellMs;
  v.flareAt = api.now + B.tellMs / 2;
  api.telegraph(v.x, u.y + 0.05, v.z, v.r, B.tellMs, 'flame');
  flare(u, api, 0.7);
}

function end(u, api, v) {
  v.until = 0;
  v.load = 0;
  v.readyAt = api.now + BACKDRAFT.cooldownMs;
  api.speedMul(u, 'backdraft', 1);
}

function vent(u, api, v) {
  const B = BACKDRAFT;
  for (const t of api.enemiesNear(v.x, u.y, v.z, v.r + 3)) {
    if (t.kind !== 'soldier' && t.kind !== 'vehicle') continue;
    // Outside the ring that was shown is safe, and so is cover.
    if (Math.hypot(t.x - v.x, t.z - v.z) > v.r + (t.kind === 'vehicle' ? 2 : 0.3) || Math.abs(t.y - u.y) > u.def.height) continue;
    if (t.kind === 'soldier' && !api.canSee(u, t.x, t.y + 1.1, t.z)) continue;
    api.melee(u, t, { damage: t.kind === 'vehicle' ? B.vehicleDamage : B.damage, range: v.r * 2 + 3, knockback: B.knockback });
  }
  api.fx('boom', round2(v.x), round2(u.y + 0.6), round2(v.z), round2(v.r), 'flame');
  flare(u, api, 1.4);
}

export default {
  spawn(u) {
    u.data.eliteBackdraft = { load: 0, readyAt: 0, until: 0, flareAt: 0, core: 0, x: 0, z: 0, r: 0, yaw: 0 };
  },

  step(u, api, dt) {
    const v = u.data.eliteBackdraft, B = BACKDRAFT, now = api.now;
    if (!v || !u.alive) return;
    if (u.motion || u.state === S.STAGGER || u.state === S.DEAD) {
      if (v.until) end(u, api, v);
      v.load = 0;
      return;
    }
    if (v.until) {
      if (now >= v.until) { vent(u, api, v); end(u, api, v); return; }
      // Planted until it has vented: no walking off, no whirling round, no swat on top of it.
      u.yaw = v.yaw;
      u.vx = u.vz = 0;
      api.speedMul(u, 'backdraft', 0.01, v.until - now);
      u.data.swatAt = Math.max(u.data.swatAt ?? 0, v.until + 500);
      if (v.flareAt && now >= v.flareAt) { v.flareAt = 0; flare(u, api, 1.05); }
      return;
    }
    if (now < v.readyAt || u.data.act === 'swatWindup' || u.data.act === 'swat') return;
    const t = soldierBehind(u, api);
    if (!t) { v.load = Math.max(0, v.load - dt * 500); return; }
    v.load += dt * 1000;
    if (v.load >= B.loadMs) ignite(u, api, v, t);
  },

  damaged(u, hit, api) {
    const v = u.data.eliteBackdraft;
    if (!v?.until || hit.zone !== 'core' || !(hit.amount > 0)) return;
    v.core += hit.amount;
    if (v.core < u.maxHp * BACKDRAFT.choke || hit.amount >= u.hp) return;
    end(u, api, v);
    api.stagger(u, BACKDRAFT.chokeStaggerMs);
    flare(u, api, 1.6);
  },
};
