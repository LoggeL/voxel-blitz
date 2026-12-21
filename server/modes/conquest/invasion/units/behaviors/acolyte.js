// ACOLYTE. Iron Choir line infantry with a three-round burst rifle.
//
// What a player reads and can answer:
//   march   loose ranks: own pace, own halt distance (25-40 m), own spot on the post
//   raise   halts and raises the rifle (WINDUP). The aim point locks shortly before the first bolt:
//           strafe then and the volley goes past you, break its sight before and it aborts
//   kneel   sometimes, at range, it drops to a knee instead (SPECIAL): slower, tighter, four bolts
//   volley  bolts at the locked point, each only partly following the target (ATTACK)
//   pin     while its band's runners flank: long loose bursts at the last place somebody was seen (raise, volley)
//   shift   a sidestep and a pause; after a few volleys, or waiting too long for a turn, it bounds closer
// Answers: a chest-core hit while it raises or kneels knocks it out of the volley (STAGGER), and a
// shot-off rifle leaves a frame that has to run in and club. Only a few fire at one soldier at a time.
// Up close: an armed frame strikes with the stock (SPECIAL2, blow at windupMs), a disarmed one slams
// both fists (WINDUP, then ATTACK).
import { UNIT_STATE as S } from '../../../../../../shared/invasion/wire.js';
import { airborne } from './_antiair.js';
import { throwVeil } from './_veil.js';
import { WRECK_NOTICE } from '../../wreckers.js';
import { present, show, structureTarget } from './_common.js';
import { flat } from '../util.js';

export const TUNE = Object.freeze({
  sight: 55,
  halt: Object.freeze([25, 40]),
  minHalt: 10,
  /** Its band storms: it halts at this share of its distance. */
  pushHalt: 0.6,
  bound: Object.freeze([6, 10]),
  patienceMs: 3500,
  shootersPerTarget: 4,
  /** Share of the target's movement since the lock that each further bolt takes up. */
  follow: 0.25,
  shiftMs: Object.freeze([1100, 1900]),
  stand: Object.freeze({ windupMs: 900, lockMs: 220, shots: 3, gapMs: 150, damage: 9, spread: 0.022, tailMs: 350 }),
  kneel: Object.freeze({ chance: 0.3, minRange: 18, windupMs: 1250, lockMs: 260, shots: 4, gapMs: 150, damage: 10, spread: 0.012, tailMs: 600 }),
  /** Against a wall: `damage` per bolt is structure damage, together about def.wallDps. */
  wall: Object.freeze({ windupMs: 600, lockMs: 150, shots: 3, gapMs: 150, damage: 13, spread: 0.01, tailMs: 250, pauseMs: 400 }),
  /**
   * On its band's order (squads/), while the runners go around: a long loose burst at whoever shows himself or at the
   * place somebody was last seen. Little damage, but every round that passes a soldier rattles him.
   */
  pin: Object.freeze({ windupMs: 550, lockMs: 200, shots: 8, gapMs: 125, damage: 5, spread: 0.045, tailMs: 350, shooters: 3, minRange: 14, maxRange: 42 }),
  interrupt: Object.freeze({ minDamage: 10, staggerMs: 800, cooldownMs: 3500 }),
  club: Object.freeze({ range: 1.3, windupMs: 600, recoverMs: 400, damage: 22, cooldownMs: 1500, knockback: 7,
    disarmedPace: 1.35, chase: 30 }),
});

const between = (api, [a, b]) => a + (b - a) * api.rand();
const pointOn = (d, t) => (t.kind === 'structure' ? d.wallPoint.slice()
  : [t.ref.x, t.ref.y + (t.kind === 'vehicle' ? 1.4 : 1.1), t.ref.z]);

// Firing turns: api -> target id -> Map(unit id -> { u, until }).
const rosters = new WeakMap();

function claim(api, u, target, ms, most = TUNE.shootersPerTarget) {
  // An aircraft in the air draws no more rifles than a soldier does, nor does a turret; the wall in the way takes them all.
  const gun = target.kind === 'structure' && !!(target.ref.data?.turret || target.ref.data?.gun);
  if (target.kind !== 'soldier' && !gun && !airborne(target)) return true;
  // An ascended unit has an api of its own over the shared one; the turns are shared.
  const shared = api.base ?? api;
  let targets = rosters.get(shared);
  if (!targets) rosters.set(shared, targets = new Map());
  let seats = targets.get(target.id);
  if (!seats) targets.set(target.id, seats = new Map());
  for (const [id, seat] of seats) if (seat.until <= api.now || !seat.u.alive) seats.delete(id);
  if (!seats.has(u.id) && seats.size >= most) return false;
  seats.set(u.id, { u, until: api.now + ms });
  u.data.seats = seats;
  return true;
}

function release(u) {
  u.data.seats?.delete(u.id);
  u.data.seats = null;
}

/** Drop whatever the unit was in the middle of. */
function drop(u) {
  release(u);
  u.data.phase = null;
  u.data.target = null;
}

function stand(u, api, dt) {
  api.moveToward(u, dt, u.x, u.z);
  show(u, api, S.IDLE);
}

function bound(u, api) {
  const d = u.data;
  d.halt = Math.max(TUNE.minHalt, d.halt - between(api, TUNE.bound));
  d.volleys = api.rand() < 0.5 ? 2 : 3;
  d.waitSince = 0;
}

function startAim(u, api, target, dist) {
  const d = u.data, wall = target.kind === 'structure';
  const pin = !wall && !!u.squad?.suppress && dist >= TUNE.pin.minRange;
  const kneel = !wall && !pin && dist >= TUNE.kneel.minRange && api.rand() < TUNE.kneel.chance;
  const v = wall ? TUNE.wall : pin ? TUNE.pin : kneel ? TUNE.kneel : TUNE.stand;
  const burstMs = (v.shots - 1) * v.gapMs + v.tailMs;
  if (!claim(api, u, target, v.windupMs + burstMs + 300, pin ? TUNE.pin.shooters : undefined)) return false;
  Object.assign(d, { phase: kneel ? 'kneel' : 'raise', target, volley: v, locked: null, shot: 0,
    fireAt: api.now + v.windupMs, doneAt: api.now + v.windupMs + burstMs, waitSince: 0 });
  api.setState(u, kneel ? S.SPECIAL : S.WINDUP, kneel ? v.windupMs + burstMs : v.windupMs);
  return true;
}

function aimStep(u, api, dt) {
  const d = u.data, t = d.target, now = api.now;
  if (!present(t)) return abort(u, api);
  if (!d.locked) {
    const p = pointOn(d, t);
    api.face(u, p[0], p[2], 7, dt);
    api.aim(u, p[0], p[1], p[2]);
    if (now >= d.fireAt - d.volley.lockMs) {
      if (t.kind !== 'structure' && !t.place && !api.canSee(u, p[0], p[1], p[2])) return abort(u, api);
      d.locked = p;
    }
  }
  api.moveToward(u, dt, u.x, u.z);
  if (now < d.fireAt) return;
  d.locked ??= pointOn(d, t);
  if (d.phase === 'raise') api.setState(u, S.ATTACK, d.doneAt - now);
  d.phase = 'volley';
  d.shotAt = now;
  volleyStep(u, api, dt);
}

/** The drawn muzzle of the raised rifle, which the model turns by the relative aim. */
function muzzle(u, api, wall) {
  const kneel = u.state === S.SPECIAL, y = kneel ? 1.01 : 1.43;
  const rel = u.aimYaw - u.yaw, yaw = Math.max(-1.3, Math.min(1.3, Math.atan2(Math.sin(rel), Math.cos(rel))));
  const pitch = Math.max(-0.9, Math.min(1.1, u.aimPitch));
  const x = kneel ? 0.21 : 0.19, len = wall ? 0.3 : 1.08, z = -Math.cos(pitch) * len;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const at = api.localToWorld(u, [x * c + z * s, y + Math.sin(pitch) * len, z * c - x * s]);
  return api.solid(at[0], at[1], at[2]) ? [u.x, u.y + y, u.z] : at;
}

function volleyStep(u, api, dt) {
  const d = u.data, t = d.target, v = d.volley, now = api.now;
  api.moveToward(u, dt, u.x, u.z);
  if (d.shot < v.shots && now >= d.shotAt) {
    const wall = t.kind === 'structure';
    let to = d.locked;
    if (!wall && present(t)) {
      const live = pointOn(d, t), k = Math.min(1, TUNE.follow * d.shot);
      to = to.map((c, i) => c + (live[i] - c) * k);
    }
    api.aim(u, to[0], to[1], to[2]);
    // Loopholes and missing stones must not stall a siege: the wall takes its damage directly.
    api.hitscan(u, { from: muzzle(u, api, wall), to, damage: wall ? 0 : v.damage, spread: v.spread, style: 'bolt', range: TUNE.sight + 20, suppress: v === TUNE.pin });
    if (wall && present(t)) api.damageStructure(t.ref, v.damage, u);
    d.shot++;
    d.shotAt = now + v.gapMs;
  }
  if (now < d.doneAt || d.shot < v.shots) return;

  release(u);
  api.setState(u, S.IDLE);
  d.phase = 'shift';
  d.stepX = u.x; d.stepZ = u.z;
  if (t.kind === 'structure') { d.shiftUntil = now + v.pauseMs; return; }
  d.shiftUntil = now + between(api, TUNE.shiftMs);
  const dx = t.ref.x - u.x, dz = t.ref.z - u.z, len = Math.hypot(dx, dz) || 1;
  const side = (api.rand() < 0.5 ? -1 : 1) * (1.5 + 1.5 * api.rand());
  d.stepX = u.x - dz / len * side; d.stepZ = u.z + dx / len * side;
  if (--d.volleys <= 0) bound(u, api);
}

function abort(u, api) {
  drop(u);
  u.data.readyAt = api.now + 600;
  api.setState(u, S.IDLE);
}

function startClub(u, api, target) {
  const armed = !api.partLost(u, 'gun'), c = TUNE.club;
  Object.assign(u.data, { phase: 'club', target, swung: false,
    fireAt: api.now + c.windupMs, clubAt: api.now + c.cooldownMs });
  api.setState(u, armed ? S.SPECIAL2 : S.WINDUP, armed ? c.windupMs + c.recoverMs : c.windupMs);
}

function clubStep(u, api, dt) {
  const d = u.data, t = d.target, now = api.now;
  if (t.kind !== 'structure' && present(t)) api.face(u, t.ref.x, t.ref.z, 8, dt);
  api.moveToward(u, dt, u.x, u.z);
  if (now < d.fireAt) return;
  if (!d.swung) {
    d.swung = true;
    if (present(t)) {
      if (t.kind === 'structure') api.damageStructure(t.ref, u.def.wallDps * TUNE.club.cooldownMs / 1000, u);
      else api.melee(u, t, { damage: TUNE.club.damage, range: TUNE.club.range + 0.4, knockback: TUNE.club.knockback });
    }
    // The stock strike is one animation; the fist slam starts its second half here.
    if (u.state === S.WINDUP) api.setState(u, S.ATTACK, TUNE.club.recoverMs);
  }
  if (now >= d.fireAt + TUNE.club.recoverMs) {
    drop(u);
    api.setState(u, S.IDLE);
  }
}

function wallPoint(u, s) {
  let best = [s.x + 0.5, s.y + 1.2, s.z + 0.5], least = Infinity;
  for (const [x, y, z] of s.cells ?? []) {
    const cost = (x + 0.5 - u.x) ** 2 + (z + 0.5 - u.z) ** 2 + 3 * (y + 0.5 - (u.y + 1.3)) ** 2;
    if (cost < least) { least = cost; best = [x + 0.5, y + 0.5, z + 0.5]; }
  }
  return best;
}

/** Nobody in sight, but the band pins somebody down: the place he was last seen, as a target. */
function placeOf(u) {
  const at = u.squad?.suppress ? u.squad.band.contact : null;
  return at && { kind: 'soldier', id: `place:${u.squad.band.id}`, x: at.x, y: at.y, z: at.z, place: true, ref: { x: at.x, y: at.y, z: at.z, state: 'alive' } };
}

function march(u, api, dt) {
  const d = u.data, now = api.now, armed = !api.partLost(u, 'gun');
  const enemy = api.findEnemy(u, { range: TUNE.sight, los: true });
  u.target = enemy?.id ?? null;
  if (throwVeil(u, api, enemy)) return stand(u, api, dt);
  if (!enemy && armed && now >= d.readyAt && u.squad?.suppress) {
    const place = placeOf(u), dist = place ? flat(u, place) : 0;
    if (dist > TUNE.pin.minRange && dist <= TUNE.pin.maxRange && startAim(u, api, place, dist)) return;
  }
  // Sent to tear down a light work, it leaves the soldiers further off to its band.
  if (enemy && !(api.wreckTarget(u) && flat(u, enemy.ref) > WRECK_NOTICE)) {
    const who = enemy.ref, dist = flat(u, who);
    const reach = u.def.radius + TUNE.club.range + (enemy.kind === 'vehicle' ? 2 : 0);
    if (dist <= reach && Math.abs(who.y - u.y) < 2.5) {
      api.face(u, who.x, who.z, 10, dt);
      if (now >= (d.clubAt ?? 0)) startClub(u, api, enemy);
      else stand(u, api, dt);
      return;
    }
    if (armed && dist <= d.halt * (u.squad?.push ? TUNE.pushHalt : 1)) {
      if (enemy.kind === 'structure') d.wallPoint = wallPoint(u, enemy.ref);
      const p = pointOn(d, enemy);
      api.aim(u, p[0], p[1], p[2]);
      api.face(u, who.x, who.z, 7, dt);
      if (now >= d.readyAt) {
        if (startAim(u, api, enemy, dist)) return;
        // No firing turn: wait a while, then push closer instead of standing in the rank forever.
        d.waitSince ||= now;
        if (now - d.waitSince > TUNE.patienceMs) bound(u, api);
      }
      stand(u, api, dt);
      return;
    }
    if (!armed && dist <= TUNE.club.chase && Math.abs(who.y - u.y) < 4) {
      // A wall in the way is clubbed down below; sliding along it would never get there.
      const wall = api.structureAhead(u, 0.9);
      if (!wall && api.moveToward(u, dt, who.x, who.z, { speed: u.def.speed * TUNE.club.disarmedPace })) {
        show(u, api, S.MOVE);
        return;
      }
      if (wall) {
        api.moveToward(u, dt, u.x, u.z);
        if (now >= (d.clubAt ?? 0)) startClub(u, api, structureTarget(wall));
        else show(u, api, S.IDLE);
        return;
      }
    }
  }
  const move = api.advance(u, dt, { speed: u.def.speed * (armed ? d.pace : TUNE.club.disarmedPace), stopRange: d.stopRange });
  if (move.status === 'blocked' && move.structure) {
    const target = structureTarget(move.structure);
    if (armed && now >= d.readyAt) {
      d.wallPoint = wallPoint(u, move.structure);
      startAim(u, api, target, 0);
    } else if (!armed && now >= (d.clubAt ?? 0)) startClub(u, api, target);
    else show(u, api, S.IDLE);
    return;
  }
  show(u, api, move.status === 'arrived' ? S.IDLE : S.MOVE);
}

export default {
  spawn(u, api) {
    Object.assign(u.data, {
      phase: null, target: null, seats: null, waitSince: 0,
      pace: 0.9 + 0.22 * api.rand(),
      halt: between(api, TUNE.halt),
      volleys: api.rand() < 0.5 ? 2 : 3,
      stopRange: 2.5 + 6 * api.rand(),
      readyAt: api.now + 900 * api.rand(),
    });
  },

  update(u, api, dt) {
    const d = u.data;
    if (api.staggered(u, dt)) { drop(u); return; }
    switch (d.phase) {
      case 'raise': case 'kneel': return aimStep(u, api, dt);
      case 'volley': return volleyStep(u, api, dt);
      case 'club': return clubStep(u, api, dt);
      case 'shift':
        if (api.now < d.shiftUntil) {
          if (Math.hypot(d.stepX - u.x, d.stepZ - u.z) > 0.3 && api.moveToward(u, dt, d.stepX, d.stepZ, { speed: u.def.speed * 0.7 })) show(u, api, S.MOVE);
          else stand(u, api, dt);
          return;
        }
        drop(u);
        return march(u, api, dt);
      default: return march(u, api, dt);
    }
  },

  onDamage(u, hit, api) {
    const d = u.data, kneeling = u.state === S.SPECIAL;
    // A carried rifle hangs low across the body: what hits the raised-rifle box is a chest hit.
    if (hit.zone === 'gun' && !hit.explosive && !api.partLost(u, 'gun') && hit.state !== S.WINDUP && hit.state !== S.ATTACK) {
      u.partHp.gun += hit.amount;
    }
    const open = u.state === S.WINDUP ? hit.zone === 'core' && (d.phase === 'raise' || d.phase === 'club')
      : u.state === S.SPECIAL2 ? hit.zone === 'core' && d.phase === 'club' && !d.swung
      : kneeling && hit.zone === 'coreKneel' && d.phase === 'kneel';
    if (open && hit.amount >= TUNE.interrupt.minDamage && hit.amount < u.hp && api.now >= (d.interruptAt ?? 0)) {
      d.interruptAt = api.now + TUNE.interrupt.cooldownMs;
      drop(u);
      api.stagger(u, TUNE.interrupt.staggerMs);
      api.custom(u, 'interrupt');
    }
    return hit.amount;
  },

  onPartDestroyed(u, zoneId, api) {
    if (zoneId === 'gun') drop(u);
    api.custom(u, 'part', zoneId);
  },

  onDeath(u) {
    release(u);
  },
};
