// CANDLE. A small, quick suicide drone: a wax-white body, a brass warhead and a flame for a tail. They come
// in swarms, each on its own curve toward the nearest soldier, hull or wall.
//
//   MOVE     cruises in an arc, 4-9 m up, a spark trail behind it
//   SPECIAL  the dive from about 20 m out: a scream, then straight at the target. It follows him until it is
//            6 m away, then the aim is fixed; on contact it goes off (3.5 m, lethal in the middle, hurts hulls and walls)
// Parts: one fan pod shot off and it tumbles; its dive lands 5-8 m beside the target. Both pods, or the body
// shot to pieces: it falls burning and goes off on the ground 0.6 s after it lands, smaller, with a hiss and
// a ring on the ground as the tell.
// Answers: shoot it (small and quick, but 45 hp; a hit makes it jink), break its sight line with cover, flak and
// air defence. A drone that is shot down pays out supply; one that blows up on its target does not.
import { UNIT_STATE as S } from '../../../../../../shared/invasion/wire.js';
import { present } from './_common.js';
import { clamp } from '../util.js';

export const CANDLE = Object.freeze({
  /** Looks for soldiers and hulls this far (m), for walls this far, counting a wall this much farther away. */
  sight: 90,
  wallSight: 50,
  wallBias: 1.6,
  altitude: Object.freeze([4, 9]),
  /** Sideways share of the distance to the target at the start of the arc; 0 at the dive. */
  curve: 0.38,
  /** Horizontal distance (m) at which the dive starts, its speed, and the distance (m) from which the aim is fixed. */
  diveRange: 20,
  diveSpeed: 20,
  lockRange: 6,
  blast: Object.freeze({ radius: 3.5, damage: 150, structureDamage: 420, style: 'shell' }),
  fall: Object.freeze({ radius: 2.4, damage: 55, structureDamage: 160, style: 'shell', delayMs: 600 }),
  /** One pod lost: the dive is aimed this far (m) beside the target, the flight wobbles by `wobble` m. */
  tumble: Object.freeze({ scatter: Object.freeze([5, 8]), wobble: 2.2, speed: 0.85 }),
  jink: Object.freeze({ strength: 3, ms: 450, cooldownMs: 700 }),
});

const TAU = Math.PI * 2;
const C = CANDLE;
const pointOn = t => (t.kind === 'structure' ? [t.x, t.ref.y + 1.5, t.z]
  : [t.ref.x, t.ref.y + (t.kind === 'vehicle' ? 1.2 : 1), t.ref.z]);

/** The nearest soldier or hull, or a wall that is close enough to count for more. */
function pick(u, api) {
  let best = api.findEnemy(u, { range: C.sight, los: false });
  let least = best ? Math.hypot(best.x - u.x, best.z - u.z) : Infinity;
  const goal = api.objective(), activeZone = (goal.radius ?? 12) + 85;
  for (const s of api.structuresNear(u.x, u.z, C.wallSight)) {
    const dist = Math.hypot(s.x + 0.5 - u.x, s.z + 0.5 - u.z) * C.wallBias;
    if (s.stage >= 3 || !(s.hp > 0) || dist >= least) continue;
    const gun = !!(s.data?.turret || s.data?.gun || String(s.kind).includes('turret'));
    if (!gun && s.standard && s.line && s.line < goal.line) continue;
    if (!gun && Math.hypot(goal.x - (s.x + 0.5), goal.z - (s.z + 0.5)) > activeZone) continue;
    least = dist;
    best = { kind: 'structure', id: String(s.id), x: s.x + 0.5, y: s.y, z: s.z + 0.5, ref: s };
  }
  return best;
}

function init(u, api) {
  Object.assign(u.data, {
    phase: 'cruise', tgt: null, retargetAt: 0, side: api.rand() < 0.5 ? -1 : 1, pace: 0.92 + 0.16 * api.rand(),
    p1: api.rand() * TAU, p2: api.rand() * TAU, jx: 0, jz: 0, jinkAt: 0, dodgeAt: 0, lock: null, scatter: null,
  });
}

/** A fan pod lost: the drone loses its heading, and the dive aims wide. */
function tumble(u, api) {
  const d = u.data, a = api.rand() * TAU, [lo, hi] = C.tumble.scatter, r = lo + (hi - lo) * api.rand();
  d.scatter = [Math.cos(a) * r, Math.sin(a) * r];
  api.speedMul(u, 'pod', C.tumble.speed);
}

function fall(u, api, spin) {
  u.data.phase = 'down';
  api.crash(u, { ...C.fall, spin });
}

/** Goes off on its target; stopped short by a wall it goes off there. */
function detonate(u, api, [x, y, z]) {
  const home = Math.hypot(x - u.x, y - u.y, z - u.z) <= 2;
  u.data.phase = 'spent';
  api.explode(home ? x : u.x, home ? y : u.y, home ? z : u.z, { ...C.blast, owner: u });
  api.kill(u);
}

export default {
  spawn(u, api) {
    init(u, api);
    api.setState(u, S.MOVE);
  },

  update(u, api, dt) {
    const d = u.data, now = api.now, t = now / 1000;
    if (d.phase === undefined) init(u, api);
    if (!d.tgt || !present(d.tgt) || (d.phase === 'cruise' && now >= d.retargetAt)) {
      d.tgt = pick(u, api);
      d.retargetAt = now + 1500;
    }
    const target = d.tgt;
    u.target = target?.id ?? null;
    if (!target) {
      // Nothing to burn: wait over the objective.
      const goal = api.objective();
      api.hover(u, dt, { x: goal.x + Math.cos(t * 0.6 + d.p1) * 14, z: goal.z + Math.sin(t * 0.6 + d.p1) * 14, altitude: u.def.flyHeight });
      return;
    }
    const at = pointOn(target);
    // A drone with a pod gone is not in control: the aim point drifts and, in the dive, lands beside the target.
    if (d.scatter) {
      at[0] += d.scatter[0] + Math.sin(t * 6 + d.p1) * C.tumble.wobble;
      at[2] += d.scatter[1] + Math.cos(t * 5 + d.p2) * C.tumble.wobble;
    }
    const flat = Math.hypot(at[0] - u.x, at[2] - u.z) || 1;

    if (d.phase === 'dive') {
      if (!d.lock && Math.hypot(at[0] - u.x, at[1] - u.y, at[2] - u.z) <= C.lockRange) d.lock = at.slice();
      const aim = d.lock ?? at;
      api.aim(u, aim[0], aim[1], aim[2]);
      if (api.dive(u, dt, { x: aim[0], y: aim[1], z: aim[2], speed: C.diveSpeed * d.pace })) detonate(u, api, aim);
      return;
    }

    if (flat <= C.diveRange) {
      d.phase = 'dive';
      api.setState(u, S.SPECIAL);
      api.custom(u, 'boost');
      return;
    }
    // The arc: aim beside the target, less so the closer it gets.
    const far = clamp((flat - C.diveRange) / 45, 0, 1), side = d.side * C.curve * flat * far;
    const jinking = now < d.jinkAt;
    api.aim(u, at[0], at[1], at[2]);
    api.hover(u, dt, {
      x: at[0] - (at[2] - u.z) / flat * side + (jinking ? d.jx : 0),
      z: at[2] + (at[0] - u.x) / flat * side + (jinking ? d.jz : 0),
      altitude: C.altitude[0] + (C.altitude[1] - C.altitude[0]) * far + 0.8 * Math.sin(t * 2.1 + d.p2),
      speed: u.def.speed * d.pace,
    });
  },

  onDamage(u, hit, api) {
    const d = u.data, now = api.now;
    if (hit.amount > 0 && d.phase === 'cruise' && now >= d.dodgeAt) {
      const a = api.rand() * TAU;
      d.dodgeAt = now + C.jink.cooldownMs;
      d.jinkAt = now + C.jink.ms;
      d.jx = Math.cos(a) * C.jink.strength;
      d.jz = Math.sin(a) * C.jink.strength;
    }
    return hit.amount;
  },

  onPartDestroyed(u, zoneId, api) {
    api.custom(u, 'part', zoneId);
    if (zoneId !== 'wingL' && zoneId !== 'wingR') return;
    if (api.partsLost(u, ['wingL', 'wingR']) >= 2) fall(u, api, zoneId === 'wingL' ? -9 : 9);
    else tumble(u, api);
  },

  /** Shot to pieces in the air: it falls like a drone that lost both pods. */
  onLethal(u, hit, api) {
    fall(u, api, u.n & 1 ? 8 : -8);
    return true;
  },

  /** The fuse of a drone that has come down: a hiss and a ring on the ground until it goes off. */
  onDeath(u, api) {
    if (u.data.phase !== 'down') return;
    api.custom(u, 'prime');
    api.telegraph(u.x, u.y, u.z, C.fall.radius, C.fall.delayMs);
  },
};
