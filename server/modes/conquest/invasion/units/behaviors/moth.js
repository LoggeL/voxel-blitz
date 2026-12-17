// MOTH. A flock of drones circles erratically above the line; one or two at a time peel off,
// dive on a soldier and zap the ground around him with short lightning arcs.
//
//   MOVE     orbiting 6-12 m up, with random jinks (a hit makes it dart sideways)
//   WINDUP   the dive, 1 s: a blue ring marks where the arcs will land and fills up
//   ATTACK   three arc pulses from about 3 m away, into that ring
//   SPECIAL2 afterwards drained, low and slow for a moment: the punish window
//   STAGGER  hit during the dive or the zap: shorted out, it drops to head height
// Answers: step out of the ring, get behind cover, swat it mid-dive, or shoot off a fan wing: one and it
// limps (slow, low, no more dives), both and it spins down and crashes. A drone killed while charged
// bursts and hurts the flock around it.
import { UNIT_STATE } from '../../../../../../shared/invasion/wire.js';

export const MOTH = Object.freeze({
  sight: 45,
  altitude: Object.freeze([6, 12]),
  orbitRadius: Object.freeze([6, 11]),
  patrolRadius: Object.freeze([10, 17]),
  /** A dive starts from at most this far away (m, horizontal). */
  diveRange: 17,
  windupMs: 1000,
  zapMs: 750,
  pulsesMs: Object.freeze([120, 370, 620]),
  damage: 9,
  /** Reach of an arc from the drone, and the radius of the marked ring. */
  zapRange: 6.5,
  ring: 2.6,
  vehicleRing: 4,
  holdDist: 3,
  holdHeight: 2.6,
  recoverMs: 1200,
  cooldownMs: Object.freeze([3400, 5600]),
  /** Drones diving on or zapping the same target at once, and the gap between two dives. */
  maxDivers: 2,
  diverGapMs: 600,
  /** Damage taken during dive and zap that shorts the drone out. */
  interrupt: 12,
  staggerMs: 1000,
  /** One wing gone: it circles at this share of its speed, this low, and no longer dives. */
  limp: Object.freeze({ speed: 0.55, altitude: Object.freeze([2.6, 5]) }),
  burst: Object.freeze({ radius: 3, units: 40, delayMs: 120 }),
  crash: Object.freeze({ damage: 12, radius: 2.6, units: 35 }),
});

const TAU = Math.PI * 2;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const between = ([a, b], k) => a + (b - a) * k;
const aimY = target => (target.kind === 'vehicle' ? 1.4 : 1.1);
const round2 = n => Math.round(n * 100) / 100;
const attacking = phase => phase === 'dive' || phase === 'zap';
const WINGS = ['wingL', 'wingR'];

// Where the model draws its charge ball: the point on the head part, turned by the head and body
// angles of the model's ATTACK pose (models/moth.js).
const CHARGE_POINT = [0, 0.405, -0.4], HEAD_PIVOT = [0, 0.42, -0.085], BODY_PIVOT_Y = 0.4;
function muzzle(u, api) {
  const rel = u.aimYaw - u.yaw;
  const pitch = clamp(u.aimPitch, -0.9, 0.9), turn = clamp(Math.atan2(Math.sin(rel), Math.cos(rel)), -0.9, 0.9) * 0.85;
  const body = pitch * 0.6 - 0.06, head = clamp(pitch * 0.75 - body * 0.4, -0.85, 0.85);
  let y = CHARGE_POINT[1] - HEAD_PIVOT[1], z = CHARGE_POINT[2] - HEAD_PIVOT[2];
  [y, z] = [y * Math.cos(head) - z * Math.sin(head), y * Math.sin(head) + z * Math.cos(head)];
  const x = z * Math.sin(turn);
  z = z * Math.cos(turn) + HEAD_PIVOT[2];
  y += HEAD_PIVOT[1] - BODY_PIVOT_Y;
  [y, z] = [y * Math.cos(body) - z * Math.sin(body), y * Math.sin(body) + z * Math.cos(body)];
  return api.localToWorld(u, [x, y + BODY_PIVOT_Y, z]);
}

function init(u, api) {
  Object.assign(u.data, {
    phase: 'circle', size: api.rand(), dir: api.rand() < 0.5 ? -1 : 1, ang: api.rand() * TAU,
    p1: api.rand() * TAU, p2: api.rand() * TAU, p3: api.rand() * TAU,
    jx: 0, jy: 0, jz: 0, jinkAt: 0, sx: 0, sz: 0, sepAt: 0, dodgeAt: 0,
    // A fresh flock circles a moment before the first one peels off.
    readyAt: api.now + 1500 + api.rand() * 2500,
    until: 0, tid: null, diveAt: -Infinity, zapAt: 0, pulse: 0, hurt: 0, chargedUntil: 0, lock: null, hold: null,
  });
}

function recover(u, api, ms) {
  const d = u.data;
  d.phase = 'recover';
  d.until = api.now + ms;
  d.readyAt = d.until + between(MOTH.cooldownMs, api.rand());
}

function jink(u, api, strength, ms) {
  const d = u.data, a = api.rand() * TAU;
  d.jx = Math.cos(a) * strength;
  d.jz = Math.sin(a) * strength;
  d.jy = (api.rand() * 2 - 1) * strength * 0.5;
  d.jinkAt = api.now + ms;
}

/** Only a few drones may work on one target, and they take turns. */
function mayDive(u, api, target) {
  let divers = 0;
  for (const o of api.unitsNear(target.x, target.z, 45)) {
    if (o === u || o.type !== 'moth' || !o.alive || o.data.tid !== target.id || !attacking(o.data.phase)) continue;
    if (++divers >= MOTH.maxDivers || api.now - o.data.diveAt < MOTH.diverGapMs) return false;
  }
  return true;
}

/** Lock the spot the target stands on now, mark it, and pick the point to zap it from. */
function startDive(u, api, target) {
  const d = u.data;
  let dx = u.x - target.x, dz = u.z - target.z, len = Math.hypot(dx, dz);
  if (len < 0.1) { dx = 1; dz = 0; len = 1; }
  dx /= len; dz /= len;
  let hold = null;
  for (const lift of [0, 1.5, 3]) {
    const p = [target.x + dx * MOTH.holdDist, target.y + MOTH.holdHeight + lift, target.z + dz * MOTH.holdDist];
    if (!api.solid(p[0], p[1], p[2])) { hold = p; break; }
  }
  if (!hold) return false;
  d.phase = 'dive';
  d.diveAt = api.now;
  d.tid = target.id;
  d.hurt = 0;
  d.hold = hold;
  d.lock = { x: target.x, y: target.y, z: target.z, r: target.kind === 'vehicle' ? MOTH.vehicleRing : MOTH.ring };
  d.chargedUntil = api.now + MOTH.windupMs + MOTH.zapMs;
  api.setState(u, UNIT_STATE.WINDUP, MOTH.windupMs);
  api.telegraph(d.lock.x, d.lock.y, d.lock.z, d.lock.r, MOTH.windupMs + MOTH.pulsesMs[0], 'arc');
  api.custom(u, 'dive');
  return true;
}

/** One arc: it hits whoever stands in the ring, in reach and in sight, or earths itself. */
function zap(u, api) {
  const d = u.data, lock = d.lock;
  let victim = null, best = Infinity;
  for (const t of api.enemiesNear(lock.x, lock.y, lock.z, lock.r + 3)) {
    const off = Math.hypot(t.x - lock.x, t.z - lock.z), hull = t.kind === 'vehicle';
    if (off > lock.r + (hull ? 1.5 : 0.2) || Math.abs(t.y - lock.y) > 3) continue;
    if (Math.hypot(t.x - u.x, t.y + aimY(t) - u.y - 0.4, t.z - u.z) > MOTH.zapRange + (hull ? 2 : 0)) continue;
    const score = t.id === d.tid ? -1 : off;
    if (score >= best || !api.canSee(u, t.x, t.y + aimY(t), t.z)) continue;
    best = score;
    victim = t;
  }
  if (victim) {
    api.aim(u, victim.x, victim.y + aimY(victim), victim.z);
    api.hitscan(u, { from: muzzle(u, api), to: [victim.x, victim.y + aimY(victim), victim.z], damage: MOTH.damage, style: 'arc', range: MOTH.zapRange + 6 });
    return;
  }
  const a = api.rand() * TAU, r = api.rand() * lock.r * 0.8;
  const to = [lock.x + Math.cos(a) * r, lock.y + 0.05, lock.z + Math.sin(a) * r];
  api.aim(u, ...to);
  api.fx('shot', u.n, ...muzzle(u, api).map(round2), ...to.map(round2), 'arc');
}

function circle(u, api, dt, target) {
  const d = u.data, now = api.now, t = now / 1000;
  const centre = target ?? api.objective();
  if (d.ax === undefined) { d.ax = centre.x; d.az = centre.z; }
  const k = 1 - Math.exp(-dt * 1.5);
  d.ax += (centre.x - d.ax) * k;
  d.az += (centre.z - d.az) * k;
  if (now >= d.jinkAt) {
    if (api.rand() < 0.15) d.dir = -d.dir;
    jink(u, api, 1.2 + api.rand() * 1.4, 450 + api.rand() * 750);
  }
  if (now >= d.sepAt) {
    d.sepAt = now + 200;
    d.sx = d.sz = 0;
    for (const o of api.unitsNear(u.x, u.z, 2)) {
      if (o === u || o.type !== 'moth' || Math.abs(o.y - u.y) > 1.5) continue;
      const dx = u.x - o.x, dz = u.z - o.z, gap = Math.hypot(dx, dz) || 1;
      if (gap > 2) continue;
      d.sx += dx / gap * (2 - gap);
      d.sz += dz / gap * (2 - gap);
    }
  }
  const radius = between(target ? MOTH.orbitRadius : MOTH.patrolRadius, d.size) + 1.6 * Math.sin(t * 0.83 + d.p1);
  d.ang += d.dir * 6.5 / radius * (0.8 + 0.35 * Math.sin(t * 1.3 + d.p1)) * dt;
  const [low, high] = api.partsLost(u, WINGS) ? MOTH.limp.altitude : MOTH.altitude;
  const altitude = clamp((low + high) / 2 + 2.2 * Math.sin(t * 0.61 + d.p2) + 0.8 * Math.sin(t * 2.7 + d.p3) + d.jy, low, high);
  api.hover(u, dt, {
    x: d.ax + Math.cos(d.ang) * radius + d.jx + d.sx,
    z: d.az + Math.sin(d.ang) * radius + d.jz + d.sz,
    altitude,
  });
}

export default {
  spawn(u, api) {
    init(u, api);
  },

  update(u, api, dt) {
    const d = u.data;
    if (d.phase === undefined) init(u, api);
    if (u.state === UNIT_STATE.STAGGER) {
      if (attacking(d.phase)) recover(u, api, Math.max(0, u.stateUntil - api.now) + MOTH.recoverMs);
      if (api.staggered(u, dt)) {
        api.hover(u, dt, { altitude: 1.5, speed: 4, face: false });
        return;
      }
    }
    const now = api.now;
    const target = api.findEnemy(u, { range: MOTH.sight, los: true });
    u.target = target?.id ?? null;

    if (d.phase === 'dive') {
      const [x, y, z] = d.hold, left = (u.stateUntil - now) / 1000;
      api.aim(u, d.lock.x, d.lock.y + 1, d.lock.z);
      // It rears up first, then drops in, timed to arrive as the ring fills.
      if (now - d.diveAt < 250) api.fly(u, dt, { y: u.y + 1.2, speed: 4 });
      else if (api.dive(u, dt, { x, y, z, speed: clamp(Math.hypot(x - u.x, y - u.y, z - u.z) / Math.max(0.15, left - 0.1), u.def.speed, 20) })
        // "Arrived" far from the hold point means a wall is in the way: up and over it.
        && Math.hypot(x - u.x, y - u.y, z - u.z) > 1.5) api.fly(u, dt, { y: u.y + 3, speed: 9 });
      api.face(u, d.lock.x, d.lock.z, 10, dt);
      if (now >= u.stateUntil) {
        d.phase = 'zap';
        d.zapAt = now;
        d.pulse = 0;
        api.setState(u, UNIT_STATE.ATTACK, MOTH.zapMs);
      }
      return;
    }

    if (d.phase === 'zap') {
      const [x, y, z] = d.hold, t = now / 1000;
      api.fly(u, dt, { x: x + 0.25 * Math.sin(t * 17 + d.p1), y: y + 0.2 * Math.sin(t * 11 + d.p2), z: z + 0.25 * Math.cos(t * 13 + d.p3), speed: 6 });
      api.face(u, d.lock.x, d.lock.z, 10, dt);
      while (d.phase === 'zap' && d.pulse < MOTH.pulsesMs.length && now - d.zapAt >= MOTH.pulsesMs[d.pulse]) {
        d.pulse++;
        zap(u, api);
        if (!u.alive) return;
      }
      if (now >= u.stateUntil) {
        d.chargedUntil = 0;
        recover(u, api, MOTH.recoverMs);
        api.setState(u, UNIT_STATE.SPECIAL2, MOTH.recoverMs);
      }
      return;
    }

    if (target) api.aim(u, target.x, target.y + aimY(target), target.z);
    const drained = d.phase === 'recover' && now < d.until;
    if (drained) {
      if (u.state !== UNIT_STATE.SPECIAL2) api.setState(u, UNIT_STATE.SPECIAL2, d.until - now);
    } else if (u.state !== UNIT_STATE.MOVE) api.setState(u, UNIT_STATE.MOVE);

    if (d.phase === 'recover') {
      if (drained) {
        const from = target ?? api.objective();
        const dx = u.x - from.x, dz = u.z - from.z, len = Math.hypot(dx, dz) || 1;
        api.hover(u, dt, { x: u.x + dx / len * 3, z: u.z + dz / len * 3, altitude: 3.2, speed: 3.5 });
        return;
      }
      d.phase = 'circle';
    }

    circle(u, api, dt, target);
    if (target && now >= d.readyAt && !api.partsLost(u, WINGS) && Math.hypot(target.x - u.x, target.z - u.z) <= MOTH.diveRange) {
      if (mayDive(u, api, target) && startDive(u, api, target)) return;
      d.readyAt = now + 200 + api.rand() * 300;
    }
  },

  onDamage(u, hit, api) {
    const d = u.data;
    if (!(hit.amount > 0) || d.phase === undefined) return hit.amount;
    if (attacking(d.phase)) {
      d.hurt += hit.amount;
      // A killing blow is left alone: the drone dies charged and bursts (onDeath).
      if (d.hurt >= MOTH.interrupt && hit.amount < u.hp) {
        recover(u, api, MOTH.staggerMs + MOTH.recoverMs);
        d.chargedUntil = api.now + MOTH.staggerMs;
        api.stagger(u, MOTH.staggerMs);
        api.custom(u, 'short');
      }
    } else if (d.phase === 'circle' && api.now >= d.dodgeAt) {
      d.dodgeAt = api.now + 1500;
      jink(u, api, 3.2, 500);
    }
    return hit.amount;
  },

  onPartDestroyed(u, zoneId, api) {
    api.custom(u, 'part', zoneId);
    if (!WINGS.includes(zoneId)) return;
    u.data.chargedUntil = 0;
    if (api.partsLost(u, WINGS) < WINGS.length) {
      // One wing left: whatever it was doing is over, it wobbles on slowly.
      if (attacking(u.data.phase)) recover(u, api, MOTH.recoverMs);
      api.speedMul(u, 'limp', MOTH.limp.speed);
      return;
    }
    u.data.phase = 'down';
    api.crash(u, { ...MOTH.crash, structureDamage: 0, style: 'arc', spin: zoneId === 'wingL' ? -7 : 7 });
  },

  onDeath(u, api, hit) {
    if (!(u.data.chargedUntil > api.now)) return;
    u.data.chargedUntil = 0;
    api.explode(u.x, u.y + 0.4, u.z, { ...MOTH.burst, damage: 0, style: 'arc', owner: u, credit: hit?.attacker ?? null });
  },
};
