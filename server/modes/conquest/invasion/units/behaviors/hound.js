// HOUND. Leaper: runs soldiers down, gathers itself (WINDUP), jumps walls in an arc (JUMP) and lands on them (ATTACK).
//
// What the player reads and can do about it:
//   - the crouch lasts 800 ms; after 450 ms the landing point is fixed and a ring fills up there until it lands
//   - stepping out of the ring makes it skid into STAGGER, core up
//   - enough damage on the core while it crouches breaks the pounce; in the air it drops out of the arc
//   - close up it only bites, after a shorter crouch
//   - shoot a leg pair off (legsF, legsR): it limps, slower, and cannot pounce or leap a wall any more
import { UNIT_STATE as S } from '../../../../../../shared/invasion/wire.js';

export const HOUND = Object.freeze({
  sight: 45,
  chase: 32,
  smell: 15, // soldiers this close are found through walls, so it can jump onto them
  maxHeight: 5.2, // clears a STEEL WALL
  pounce: Object.freeze({ min: 4.5, max: 15, gatherMs: 800, lockMs: 450, damage: 45, radius: 2.2, knockback: 10,
    cooldownMs: 4500, maxRise: 2.6, perTarget: 2 }),
  wall: Object.freeze({ gatherMs: 650, range: 12, cooldownMs: 3000, chewMs: 4000 }),
  bite: Object.freeze({ range: 1.3, windupMs: 520, damage: 24, knockback: 5, cooldownMs: 1400, recoverMs: 500 }),
  prowl: Object.freeze({ min: 3.5, max: 9, orbit: 6, speed: 0.6 }),
  interrupt: Object.freeze({ damage: 45, stunMs: 1100 }),
  shotDown: Object.freeze({ damage: 55, stunMs: 1800 }),
  missStunMs: 1300,
  mauledMs: 700,
  stall: Object.freeze({ ms: 2000, within: 2.5, pathMs: 6000 }),
});

const P = HOUND.pounce, B = HOUND.bite, W = HOUND.wall;
const LEGS = ['legsF', 'legsR'];
/** Lame: a pounce and a wall leap both push off with all four legs. */
const lame = (u, api) => api.partsLost(u, LEGS) > 0;
const WALL_SWING_MS = 500;
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const flightMs = dist => Math.round(clamp(450 + dist * 55, 800, 1250));

/** The nearest soldier on foot within smelling distance, walls or not. */
function nearbyPrey(u, api) {
  let best = null, bestD = Infinity;
  for (const t of api.enemiesNear(u.x, u.y, u.z, HOUND.smell)) {
    if (t.kind !== 'soldier' || t.ref.vehicleId) continue;
    const d = flat(u, t);
    if (d < bestD) { bestD = d; best = t; }
  }
  return best;
}

function canPounce(u, api, t) {
  if (t?.kind !== 'soldier' || t.ref.vehicleId || api.now < u.data.pounceAt || lame(u, api)) return false;
  const d = flat(u, t.ref);
  if (d < P.min || d > P.max || t.ref.y - u.y > P.maxRise || u.y - t.ref.y > 6) return false;
  // Not the whole pack at once: a soldier has at most `perTarget` rings on him.
  let busy = 0;
  for (const o of api.unitsNear(t.ref.x, t.ref.z, P.max + 4)) {
    if (o !== u && o.alive && o.type === u.type && o.data.pounce?.id === t.id) busy++;
  }
  return busy < P.perTarget;
}

/** True once chasing has got it nowhere for a while: a ledge it can see over, prey on a roof. */
function stalled(u, now) {
  const d = u.data, s = d.chase;
  // Sight may come and go while it jitters against the ledge, so only a longer pause starts over.
  if (!s || now - s.seen > 2500 || Math.hypot(u.x - s.x, u.z - s.z) > HOUND.stall.within) {
    d.chase = { x: u.x, z: u.z, at: now, seen: now };
    return false;
  }
  s.seen = now;
  if (now - s.at < HOUND.stall.ms) return false;
  d.chase = null;
  d.pathUntil = now + HOUND.stall.pathMs;
  return true;
}

function startPounce(u, api, t) {
  u.data.pounce = { id: t.id, ref: t.ref, land: null, flight: 0 };
  u.data.bite = null;
  u.data.jolt = 0;
  u.target = t.id;
  api.setState(u, S.WINDUP, P.gatherMs);
}

function touchdown(u, api, p) {
  u.data.pounce = null;
  api.custom(u, 'land');
  let victim = null, best = Infinity;
  for (const t of api.enemiesNear(p.land[0], p.land[1], p.land[2], P.radius + 2)) {
    if (t.kind !== 'soldier' || t.ref.vehicleId || Math.abs(t.y - u.y) > 2.2) continue;
    const d = Math.hypot(t.x - p.land[0], t.z - p.land[2]);
    if (d <= P.radius && d < best) { best = d; victim = t; }
  }
  if (victim && api.melee(u, victim, { damage: P.damage, range: P.radius + 1.5, knockback: P.knockback })) {
    api.face(u, victim.x, victim.z, 100, 1);
    api.custom(u, 'bite');
    api.setState(u, S.ATTACK, HOUND.mauledMs);
    u.data.biteAt = api.now + 1600;
  } else {
    // Dodged: it skids and stands there for a moment.
    api.stagger(u, HOUND.missStunMs);
  }
}

/** WINDUP before a jump: track, fix the landing point and show it, then leave the ground. */
function gather(u, api, dt) {
  const d = u.data, p = d.pounce, now = api.now;
  api.moveToward(u, dt, u.x, u.z);
  if (p.wall) {
    if (now < u.stateUntil) return;
    d.pounce = null;
    if (api.leapOver(u, { maxHeight: HOUND.maxHeight, range: W.range, onLand: (unit, a) => a.custom(unit, 'land') })) {
      d.leapAt = now + W.cooldownMs;
      d.jolt = 0;
      api.custom(u, 'leap');
    } else {
      d.chewUntil = now + W.chewMs;
      api.setState(u, S.IDLE);
    }
    return;
  }
  const t = p.ref;
  if (!p.land) {
    if (t.state !== 'alive' || t.vehicleId || flat(u, t) > P.max + 4) {
      d.pounce = null;
      api.setState(u, S.IDLE);
      return;
    }
    api.face(u, t.x, t.z, 9, dt);
    api.aim(u, t.x, t.y + 1.1, t.z);
    if (now - u.stateSince < P.lockMs) return;
    // A little lead: running on in a straight line is not a dodge.
    const lx = t.x + clamp((t.vx || 0) * 0.35, -2, 2), lz = t.z + clamp((t.vz || 0) * 0.35, -2, 2);
    p.land = [lx, t.y, lz];
    p.flight = flightMs(Math.hypot(lx - u.x, lz - u.z));
    api.telegraph(lx, t.y + 0.05, lz, P.radius, Math.max(0, u.stateUntil - now) + p.flight, 'core');
    return;
  }
  api.face(u, p.land[0], p.land[2], 9, dt);
  if (now < u.stateUntil) return;
  // It comes down just short of the mark, with the mark under its jaws.
  const [lx, ly, lz] = p.land, dist = Math.hypot(lx - u.x, lz - u.z) || 1, short = Math.min(0.8, dist * 0.5);
  if (api.leap(u, [lx - (lx - u.x) / dist * short, ly, lz - (lz - u.z) / dist * short],
    { maxHeight: HOUND.maxHeight, durationMs: p.flight, onLand: (unit, a) => touchdown(unit, a, p) })) {
    d.jolt = 0;
    d.pounceAt = now + P.cooldownMs + api.rand() * 1200;
    api.custom(u, 'leap');
  } else {
    d.pounce = null;
    d.pounceAt = now + 1500;
    api.setState(u, S.IDLE);
  }
}

function snap(u, api, dt) {
  const d = u.data, t = d.bite;
  api.moveToward(u, dt, u.x, u.z);
  api.face(u, t.ref.x, t.ref.z, 10, dt);
  if (api.now < u.stateUntil) return;
  d.bite = null;
  d.biteAt = api.now + B.cooldownMs;
  if (api.melee(u, t, { damage: B.damage, range: B.range + 0.5, knockback: B.knockback })) api.custom(u, 'bite');
  api.setState(u, S.ATTACK, B.recoverMs);
}

export default {
  spawn(u, api) {
    // A fresh pack does not leap in step.
    u.data.pounceAt = api.now + 800 + api.rand() * 1600;
  },

  update(u, api, dt) {
    const d = u.data, now = api.now;
    if (api.staggered(u, dt)) { d.pounce = null; d.bite = null; return; }
    if (u.state === S.WINDUP) {
      if (d.pounce) return gather(u, api, dt);
      if (d.bite) return snap(u, api, dt);
      api.setState(u, S.IDLE);
    }
    d.pounce = null;
    if (u.state === S.ATTACK && now < u.stateUntil) { api.moveToward(u, dt, u.x, u.z); return; }

    const enemy = api.findEnemy(u, { range: HOUND.sight, los: true, prefer: 'soldier' });
    u.target = enemy?.id ?? null;
    if (enemy) {
      const dist = flat(u, enemy), vehicle = enemy.kind === 'vehicle';
      api.aim(u, enemy.x, enemy.y + (vehicle ? 1.4 : 1.1), enemy.z);
      if (dist <= u.def.radius + B.range + (vehicle ? 2 : 0) && Math.abs(enemy.y - u.y) <= u.def.height + 1) {
        api.face(u, enemy.x, enemy.z, 10, dt);
        api.moveToward(u, dt, u.x, u.z);
        if (now >= (d.biteAt ?? 0)) {
          d.bite = enemy;
          d.jolt = 0;
          api.setState(u, S.WINDUP, B.windupMs);
        } else if (u.state !== S.IDLE && u.stateUntil <= now) api.setState(u, S.IDLE);
        return;
      }
      if (canPounce(u, api, enemy)) return startPounce(u, api, enemy);
      if (dist <= HOUND.chase && Math.abs(enemy.y - u.y) < 4 && now >= (d.pathUntil ?? 0) && !stalled(u, now) && !api.structureAhead(u, 0.9)) {
        let x = enemy.x, z = enemy.z, speed = u.def.speed;
        const o = HOUND.prowl;
        if (!vehicle && now < d.pounceAt && dist > o.min && dist < o.max) {
          // Between pounces it circles its prey.
          const a = Math.atan2(u.z - z, u.x - x) + (u.n & 1 ? 0.55 : -0.55);
          x += Math.cos(a) * o.orbit; z += Math.sin(a) * o.orbit; speed *= o.speed;
        }
        if (api.moveToward(u, dt, x, z, { speed })) {
          if (u.state !== S.MOVE) api.setState(u, S.MOVE);
          return;
        }
      }
    }
    if ((!enemy || flat(u, enemy) > P.max) && now >= d.pounceAt) {
      const prey = nearbyPrey(u, api);
      if (prey && canPounce(u, api, prey)) return startPounce(u, api, prey);
    }

    const move = api.advance(u, dt);
    if (move.status === 'blocked' && move.structure) {
      if (now >= d.pounceAt) {
        const prey = nearbyPrey(u, api);
        if (prey && canPounce(u, api, prey)) return startPounce(u, api, prey);
      }
      if (now >= (d.leapAt ?? 0) && now >= (d.chewUntil ?? 0) && !lame(u, api)) {
        d.pounce = { wall: true };
        d.jolt = 0;
        api.setState(u, S.WINDUP, W.gatherMs);
        return;
      }
      if (now >= (d.wallAt ?? 0)) {
        d.wallAt = now + WALL_SWING_MS;
        api.damageStructure(move.structure, u.def.wallDps * WALL_SWING_MS / 1000, u);
        api.setState(u, S.ATTACK, WALL_SWING_MS);
      }
      return;
    }
    if (u.stateUntil > now) return;
    const want = move.status === 'arrived' ? S.IDLE : S.MOVE;
    if (u.state !== want) api.setState(u, want);
  },

  onDamage(u, hit, api) {
    if (hit.amount >= u.hp) return hit.amount;
    const d = u.data, now = api.now;
    if (u.state === S.WINDUP && (hit.zone === 'core_low' || hit.explosive)) {
      d.jolt = (d.jolt ?? 0) + hit.amount;
      if (d.jolt >= HOUND.interrupt.damage) {
        d.pounce = null; d.bite = null; d.jolt = 0;
        d.pounceAt = now + 2500;
        api.stagger(u, HOUND.interrupt.stunMs);
      }
    } else if (u.motion?.kind === 'leap' && (hit.zone === 'core' || hit.explosive)) {
      d.jolt = (d.jolt ?? 0) + hit.amount;
      if (d.jolt >= HOUND.shotDown.damage) {
        // Shot out of the arc: it falls where it is and lies open.
        d.pounce = null; d.jolt = 0;
        d.pounceAt = now + 3500;
        api.stopMotion(u);
        u.vx = u.vz = 0; u.vy = Math.min(0, u.vy);
        api.stagger(u, HOUND.shotDown.stunMs);
      }
    }
    return hit.amount;
  },

  onPartDestroyed(u, zoneId, api) {
    const d = u.data;
    d.pounce = null; d.bite = null; d.jolt = 0;
    api.custom(u, 'part', zoneId);
  },
  onDeath() {},
};
