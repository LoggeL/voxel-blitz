// ASCENDED MOTH: LIVE GROUND. A zap it gets to finish leaves the marked ring charged. The ring fills
// up again and discharges through whoever stands in it, four times over, and an arc from the drone
// down to the ring shows which moth is feeding it: the spot is lost until that moth is dealt with.
//   Tell:     the blue ring stays on the ground and fills before every discharge (0.9 s, then 0.8 s).
//   Counters: leave the ring and stay out; kill the feeding moth or shoot off a fan wing and the ground
//             goes dead; short it out during the dive or the zap and it never charges the ground.
import { UNIT_STATE } from '../../../../../../shared/invasion/wire.js';

export const FIELD = Object.freeze({
  armMs: 900,
  gapMs: 800,
  pulses: 4,
  damage: 7,
  /** How far below and above the ring's ground a target's feet still conduct (m). */
  below: 1.5,
  above: 1.6,
  sparks: 3,
});

const TAU = Math.PI * 2;
const round2 = n => Math.round(n * 100) / 100;
const fresh = () => ({ phase: null, field: null });

function arc(u, api, from, to) {
  api.fx('shot', u.n, ...from.map(round2), ...to.map(round2), 'arc');
}

/** The tether from the drone to its field, and a few sparks crawling out to the rim. */
function feed(u, api, field) {
  arc(u, api, api.localToWorld(u, [0, 0.3, 0.05]), [field.x, field.y + 0.05, field.z]);
  for (let i = 0; i < FIELD.sparks; i++) {
    const a = api.rand() * TAU;
    arc(u, api, [field.x, field.y + 0.12, field.z], [field.x + Math.cos(a) * field.r, field.y + 0.05, field.z + Math.sin(a) * field.r]);
  }
}

function discharge(u, api, field) {
  for (const t of api.enemiesNear(field.x, field.y, field.z, field.r + 3)) {
    if (!u.alive) return;
    const hull = t.kind === 'vehicle', dy = t.y - field.y;
    if (dy < -FIELD.below || dy > FIELD.above || Math.hypot(t.x - field.x, t.z - field.z) > field.r + (hull ? 1.5 : 0.2)) continue;
    if (hull) {
      arc(u, api, [field.x, field.y + 0.12, field.z], [t.x, t.y + 1.4, t.z]);
      api.damageVehicle(u, t, FIELD.damage, { cls: 'mg' });
    } else {
      // Up out of the ground, into whoever stands on it.
      api.hitscan(u, { from: [t.x, t.y + 0.05, t.z], to: [t.x, t.y + 1.1, t.z], damage: FIELD.damage, style: 'arc', range: 3 });
    }
  }
}

export default {
  scale: 1.3,
  spawn(u) {
    u.data.elite = fresh();
  },
  step(u, api) {
    const d = u.data, e = d.elite ??= fresh();
    const was = e.phase;
    e.phase = d.phase;
    if (u.motion?.kind === 'crash' || d.phase === 'down') { e.field = null; return; }
    // Only a zap that ran its course charges the ground: a drone shorted out of it is in STAGGER here.
    if (was === 'zap' && d.phase === 'recover' && u.state === UNIT_STATE.SPECIAL2 && d.lock) {
      const { x, y, z, r } = d.lock;
      e.field = { x, y, z, r, left: FIELD.pulses, at: api.now + FIELD.armMs };
      api.telegraph(x, y, z, r, FIELD.armMs, 'arc');
      feed(u, api, e.field);
      return;
    }
    const field = e.field;
    if (!field || api.now < field.at) return;
    discharge(u, api, field);
    if (--field.left <= 0 || !u.alive) { e.field = null; return; }
    field.at = api.now + FIELD.gapMs;
    api.telegraph(field.x, field.y, field.z, field.r, FIELD.gapMs, 'arc');
    feed(u, api, field);
  },
  death(u) {
    if (u.data.elite) u.data.elite.field = null;
  },
};
