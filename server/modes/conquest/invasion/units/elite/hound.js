// ASCENDED HOUND: REBOUND. A dodged pounce does not end in a skid: it comes down already crouched and
// pounces a second time, at wherever its prey went. Hooks: ./README.md
//
// What the player reads and can do about it:
//   - no skid: it lands straight back in the crouch, spitting embers, and a second ring locks under the prey
//   - keep a dodge in hand: stepping out of the second ring too leaves it spent, core up, for much longer
//   - or do not wait for it: the low core breaks the second crouch like the first, a core hit drops it from the air
//   - no second pounce if the first one landed, or if the prey is out of pounce range, in a vehicle or down
import { UNIT_STATE as S } from '../../../../../../shared/invasion/wire.js';
import { HOUND } from '../behaviors/hound.js';

export const REBOUND = Object.freeze({
  crouchMs: 1000, // the behavior fixes the mark after HOUND.pounce.lockMs of it
  spentMs: 2600,
});

/** Runs right after the behavior's own touchdown, which has put a miss into STAGGER and a hit into ATTACK. */
function landed(u, api, p) {
  if (!u.alive || u.state !== S.STAGGER) return;
  if (p.rebound) { api.setState(u, S.STAGGER, REBOUND.spentMs); return; }
  const t = p.ref, P = HOUND.pounce;
  if (t.state !== 'alive' || t.vehicleId || Math.hypot(t.x - u.x, t.z - u.z) > P.max || t.y - u.y > P.maxRise) return;
  if (!api.enemiesNear(t.x, t.y, t.z, 0.5).some(e => e.ref === t)) return;
  // A pounce without a mark: from here the behavior tracks, locks, rings and leaps as it always does.
  u.data.pounce = { id: p.id, ref: t, land: null, flight: 0, rebound: true };
  u.data.bite = null;
  u.data.jolt = 0;
  u.target = p.id;
  api.setState(u, S.WINDUP, REBOUND.crouchMs);
}

export default {
  step(u) {
    const m = u.motion, p = u.data.pounce;
    if (m?.kind !== 'leap' || !p?.ref || m.rebound) return;
    m.rebound = true;
    const touchdown = m.onLand;
    m.onLand = (unit, api) => {
      touchdown?.(unit, api);
      landed(unit, api, p);
    };
  },
};
