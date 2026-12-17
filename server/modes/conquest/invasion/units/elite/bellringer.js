// ASCENDED BELLRINGER: LAST RITES. Shooting it dead through the body is no free dud: the first blow that
// would drop it leaves it standing on part of its health, and it tolls its own charge where it is. Once per unit.
//   Tell: gold embers once it is hurt (client file), then a burst of sparks, the toll and the filling bell ring.
//   Counters: shoot the rest off through the body before the ring is full (a dud after all), break the bell
//   (it cooks off at once, on the Choir), or get out of the ring.
import { UNIT_STATE } from '../../../../../../shared/invasion/wire.js';
import { BELLRINGER as B } from '../behaviors/bellringer.js';

export const RITES = Object.freeze({
  /** Health it holds on with, as a share of its maximum: what has to be shot off to snuff the fuse. */
  hold: 0.3,
  /** The rest of the burst that dropped it cannot snuff it. */
  graceMs: 450,
  /** A fuse that is already running is stretched to leave at least this much time for an answer. */
  minMs: 1400,
});

function light(u, api) {
  const d = u.data, now = api.now;
  if (d.fuseAt) {
    if (d.fuseAt - now < RITES.minMs) { d.fuseAt = now + RITES.minMs; d.final = false; }
  } else {
    Object.assign(d, { wall: null, fuseAt: now + B.fuseMs, tollAt: now, tollGap: B.toll.firstMs, tolls: 0, final: false });
    u.vx = u.vz = 0;
    api.speedMul(u, 'sprint', 1);
    api.setState(u, UNIT_STATE.WINDUP, B.fuseMs);
  }
  api.telegraph(u.x, u.y, u.z, B.charge.radius, d.fuseAt - now, 'bell');
  // The model answers a late toll with a big gold spray out of the bell.
  api.custom(u, 'toll', 10);
}

export default {
  spawn(u) {
    u.data.rites = { at: null };
  },

  // The fuse itself runs in the behavior's update.
  step() {},

  damaged(u, hit, api) {
    const d = u.data, r = d.rites;
    // `cooked`: the behavior has already made this hit the cookoff (bell broken, explosive kill).
    if (!r || d.cooked || d.blown || hit.zone === 'bell') return;
    if (r.at !== null) return api.now < r.at + RITES.graceMs ? 0 : undefined;
    if (hit.explosive || !(hit.amount > 0 && hit.amount >= u.hp)) return;
    r.at = api.now;
    light(u, api);
    u.hp = Math.max(1, Math.round(u.maxHp * RITES.hold)) + 1;
    return 1;
  },
};
