// BULWARK. The point defence of a fabricator: it shoots incoming ordnance out of the air and never at soldiers.
//
//   SPECIAL   it unfolds for 2 s after it was put down.
//   IDLE      four rounds up, the head sweeps the sky.
//   WINDUP    it tracks something: `reactMs` later the shot goes out and the projectile is gone.
//   ATTACK    just fired; `gapMs` to the next one.
//   SPECIAL2  the magazine is empty: `reloadMs` with its vents open. Nothing is intercepted.
//   STAGGER   shot up (`jamDamage` within `jamWindowMs`): the lens has lost its track for `jamMs`.
//
// The way past it: more at once than it has rounds or time for, something too fast to track (a tank's
// shell; bullets are not tracked at all; a gunship's rockets are), a throw from inside `min` m, smoke or the kiln in its sight line,
// an EMP STRIKE, or a burst into the lens.
// fx: ['op_pd', unit, x, y, z, rounds left]: it shot down something at x y z.
import { UNIT_STATE as S } from '../../../../../../shared/invasion/wire.js';
import { settle } from './_static.js';

export const BULWARK = Object.freeze({
  deployMs: 2000,
  range: 36, min: 7,
  /** Faster than this (m/s) nothing is tracked. */
  maxSpeed: 130,
  reactMs: 260, gapMs: 480,
  rounds: 4, reloadMs: 4600,
  jamDamage: 110, jamWindowMs: 1500, jamMs: 3600, jamRestMs: 7000,
  turn: 9,
  /** The eye it needs a free line from, metres up. */
  eye: 3.4,
});
const B = BULWARK;

/** Ordnance it answers. Smoke stays out of it on purpose: a cloud is how one blinds the gun. */
const TRACKED = new Set(['frag', 'limpet', 'molotov', 'pulse', 'rocket', 'shell', 'archer', 'seed', 'atmine']);
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const round2 = n => Math.round(n * 100) / 100;

/** Is `p` (server/sim/projectiles.js) something in the air that this gun may shoot at? */
export function trackable(p, teamOf) {
  if (p.stuck || p.tf || !(TRACKED.has(p.type) || p.vehicleWeapon)) return false;
  // Laid charges and grenades that have come to rest are out of its reach.
  if (p.type === 'atmine' || (p.vx * p.vx + p.vy * p.vy + p.vz * p.vz) < 9) return false;
  if (Math.hypot(p.vx, p.vy, p.vz) > B.maxSpeed) return false;
  const owner = p.owner;
  return !!owner && !owner.unitBody && teamOf(owner) === 'alpha';
}

/** Rounds it could fire at something new right now. */
export function readyRounds(u) {
  if (!u.alive || u.data._emp || u.state === S.SPECIAL || u.state === S.SPECIAL2 || u.state === S.STAGGER) return 0;
  return u.data.rounds ?? 0;
}

export default {
  spawn(u, api) {
    u.data.rounds = B.rounds;
    u.aimYaw = u.yaw;
    u.aimPitch = 0.35;
    api.setState(u, S.SPECIAL, B.deployMs);
  },

  update(u, api, dt) {
    const d = u.data, now = api.now;
    settle(u, api, dt);
    if (u.state === S.STAGGER || u.state === S.SPECIAL || u.state === S.SPECIAL2) {
      if (u.state !== S.SPECIAL) u.aimPitch += (-0.35 - u.aimPitch) * Math.min(1, dt * 4);
      if (now < u.stateUntil) return;
      if (u.state === S.SPECIAL2) d.rounds = B.rounds;
      d.track = null;
      api.setState(u, S.IDLE);
    }
    const policy = api.policy, store = policy.engine.projectiles;
    let p = d.track ? store.active.get(d.track) ?? null : null;
    if (p && !this.sees(u, api, p)) p = null;
    if (!p) {
      p = store.active.size ? this.pick(u, api, store) : null;
      d.track = p ? p.id : null;
      d.fireAt = Math.max(now + B.reactMs, d.nextAt ?? 0);
      if (p) api.setState(u, S.WINDUP);
      else if (u.state !== S.IDLE && now >= (d.nextAt ?? 0)) api.setState(u, S.IDLE);
    }
    if (!p) {
      // Sweeping: a slow turn with the barrels up.
      u.aimYaw = wrap(u.aimYaw + dt * 0.5);
      u.aimPitch += (0.45 - u.aimPitch) * Math.min(1, dt * 3);
      return;
    }
    const dx = p.x - u.x, dy = p.y - (u.y + B.eye), dz = p.z - u.z;
    const turn = wrap(Math.atan2(-dx, -dz) - u.aimYaw), max = B.turn * dt;
    u.aimYaw = wrap(u.aimYaw + Math.max(-max, Math.min(max, turn)));
    u.aimPitch = Math.max(-0.5, Math.min(1.45, Math.atan2(dy, Math.hypot(dx, dz))));
    if (now < d.fireAt) return;
    const at = [p.x, p.y, p.z];
    d.track = null;
    if (store.intercept(p, policy.engine.contexts.projectiles)) this.spend(u, api, ...at);
  },

  /** One round gone, on something at (x, y, z). */
  spend(u, api, x, y, z) {
    const d = u.data;
    d.nextAt = api.now + B.gapMs;
    d.rounds--;
    api.fx('op_pd', u.n, round2(x), round2(y), round2(z), d.rounds);
    if (d.rounds > 0) api.setState(u, S.ATTACK, B.gapMs);
    else api.setState(u, S.SPECIAL2, B.reloadMs);
  },

  sees(u, api, p) {
    const dx = p.x - u.x, dy = p.y - (u.y + B.eye), dz = p.z - u.z, d2 = dx * dx + dy * dy + dz * dz;
    return d2 < B.range * B.range && d2 > B.min * B.min && api.canSee(u, p.x, p.y, p.z);
  },

  /** The nearest thing it can shoot at. Two guns do not take the same one. */
  pick(u, api, store) {
    const teamOf = p => api.policy.teamFor(p);
    let best = null, bd = B.range * B.range;
    for (const p of store.active.values()) {
      const d2 = (p.x - u.x) ** 2 + (p.y - u.y - B.eye) ** 2 + (p.z - u.z) ** 2;
      if (d2 >= bd || d2 <= B.min * B.min || !trackable(p, teamOf) || this.taken(u, api, p.id)) continue;
      if (!api.canSee(u, p.x, p.y, p.z)) continue;
      best = p; bd = d2;
    }
    return best;
  },

  taken(u, api, id) {
    for (const other of api.policy.units.units.values()) if (other !== u && other.type === 'bulwark' && other.data.track === id) return true;
    return false;
  },

  onDamage(u, hit, api) {
    const by = hit.attacker, d = u.data, now = api.now;
    // Splash from outside does not reach through a standing dome.
    if (hit.explosive && by && api.policy.outposts?.covers?.(u, by)) return 0;
    if (now - (d.hurtAt ?? -Infinity) > B.jamWindowMs) { d.hurtAt = now; d.hurt = 0; }
    d.hurt += hit.amount;
    if (d.hurt >= B.jamDamage && now >= (d.jamRest ?? 0) && u.state !== S.SPECIAL2) {
      d.jamRest = now + B.jamMs + B.jamRestMs;
      d.track = null;
      api.stagger(u, B.jamMs);
    }
    return hit.amount;
  },

  onDeath(u, api) { api.fx('boom', round2(u.x), round2(u.y + 2.6), round2(u.z), 3, 'core'); },
};
