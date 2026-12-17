// ASCENDED DEACON: its one new trick is JUDGEMENT. The ordinary one jumps walls to flank; this one
// also jumps at a soldier and comes down on them with an arc discharge. Hooks: ./README.md
//
// Tell: it spools like before a wall hop, but a wide blue ring closes on the soldier's position for
// the whole spool and flight.
// How to fight it:
//   - leave the ring: it is committed to the spot it locked at the start of the spool
//   - get under a roof: it only dives at soldiers with open sky above them
//   - hit the halo while it spools or flies: the dive is cancelled / it crashes, no discharge
//   - punish the landing: after the discharge it kneels, staggered, for recoverMs
import { UNIT_STATE } from '../../../../../../shared/invasion/wire.js';
import { TUNE } from '../behaviors/deacon.js';

export const DIVE = Object.freeze({
  minRange: 9, maxRange: 28,
  spoolMs: 1100,
  flightMsMin: 1400, flightMsMax: 2100,
  radius: 4.5, damage: 42, knockback: 13, vehicleDamage: 60,
  recoverMs: 1600,
  firstMs: 3000, cooldownMs: 10000, jitterMs: 2500,
  style: 'arc',            // blue ring and pulse; a wall hop's ring is orange
});

const READY = new Set([UNIT_STATE.IDLE, UNIT_STATE.MOVE, UNIT_STATE.ATTACK]);

/** Open sky over the target and nothing in the way of the arc (api.hop decides the rest). */
function canReach(u, api, t) {
  for (let y = t.y + 2.2; y <= t.y + TUNE.maxRise + 0.5; y += 0.5) if (api.solid(t.x, y, t.z)) return false;
  const top = Math.max(u.y, t.y) + TUNE.maxRise + 0.5;
  const n = Math.ceil(Math.hypot(t.x - u.x, t.z - u.z) / 0.75);
  for (let i = 0; i <= n; i++) {
    const x = u.x + (t.x - u.x) * i / n, z = u.z + (t.z - u.z) * i / n;
    if (api.solid(x, top, z) || api.topY(x, z) - u.y > TUNE.maxRise) return false;
  }
  return true;
}

function discharge(u, api, plan) {
  if (!u.alive) return;
  const [x, y, z] = plan.to;
  api.stomp(u, { x, y, z, radius: DIVE.radius, damage: DIVE.damage, knockback: DIVE.knockback,
    vehicleDamage: DIVE.vehicleDamage, style: DIVE.style });
  api.custom(u, 'slam');
  api.stagger(u, DIVE.recoverMs);
}

export default {
  scale: 1.3,

  spawn(u, api) {
    u.data.eliteDive = { at: api.now + DIVE.firstMs, lookAt: 0, plan: null, motion: null };
  },

  step(u, api) {
    const d = u.data, s = d.eliteDive, now = api.now;
    if (!s) return;
    if (s.plan) {
      // The behavior's spool owns the windup, the lift-off and both halo counters; this rides on its hop.
      if (d.plan === s.plan) return;
      const m = u.motion;
      if (m?.kind === 'hop') {
        if (s.motion === m) return;
        const plan = s.plan, land = m.onLand;
        s.motion = m;
        // A fall-out or a crash replaces the motion, so only a completed dive discharges.
        m.onLand = (unit, a) => { land?.(unit, a); discharge(unit, a, plan); };
        return;
      }
      s.plan = s.motion = null;
      return;
    }
    if (now < s.at || now < s.lookAt || now < (d.jumpAt ?? 0) || now < (d.landUntil ?? 0)) return;
    if (u.motion || d.plan || d.burst || !READY.has(u.state) || api.partLost(u, 'halo')) return;
    s.lookAt = now + 300;
    // Same query as the behavior's, so both share its cached answer.
    const t = api.findEnemy(u, { range: TUNE.sight, los: true });
    if (t?.kind !== 'soldier') return;
    const dist = Math.hypot(t.x - u.x, t.z - u.z);
    if (dist < DIVE.minRange || dist > DIVE.maxRange || !canReach(u, api, t)) return;
    const ms = Math.round(Math.min(DIVE.flightMsMax, Math.max(DIVE.flightMsMin, 900 + dist * 45)));
    s.plan = d.plan = { to: [t.x, t.y, t.z], ms };
    s.at = now + DIVE.cooldownMs + api.rand() * DIVE.jitterMs;
    api.setState(u, UNIT_STATE.WINDUP, DIVE.spoolMs);
    api.telegraph(t.x, t.y, t.z, DIVE.radius, DIVE.spoolMs + ms, DIVE.style);
    api.custom(u, 'jet');
  },
};
