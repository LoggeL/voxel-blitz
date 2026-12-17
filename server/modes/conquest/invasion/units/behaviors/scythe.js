// SCYTHE. Blade runner: zig-zags in on anything it can see and cuts.
//
//   sprint  MOVE     jinks left and right toward its target, and breaks the other way when shot.
//   leap    WINDUP   from 4-6 m: blades go up, the landing spot locks and gets a ring, then JUMP and a
//                    slam on the ring. Stepping out of the ring makes it dig in: STAGGER, core open.
//   slash   WINDUP   in reach: blades go up, facing locks, then ATTACK. Backing off or getting
//                    behind it dodges the cut.
//   walls   ATTACK   hops sandbags, hacks at anything taller.
//
// Raised blades can be shot off: that staggers it out of the attack, and every lost blade weakens
// its cuts. With both gone it is disarmed: it never cuts, leaps or chases again, it just runs on for
// the post, climbs sandbags and shoulders walls (slowly).
import { UNIT_STATE as S } from '../../../../../../shared/invasion/wire.js';

export const SCYTHE = Object.freeze({
  sight: 36,
  jink: Object.freeze({ minMs: 520, spreadMs: 380, lateral: 0.85, straightWithin: 3, hitMs: 900 }),
  slash: Object.freeze({ damage: 30, range: 1.55, windupMs: 540, lockMs: 380, cutMs: 140, swingMs: 700,
    recoverMs: 550, arc: 0.3, knockback: 6, turn: 7 }),
  leap: Object.freeze({ min: 4, max: 6, damage: 46, radius: 1.9, windupMs: 750, lockMs: 450, flightMs: 560,
    cutMs: 110, swingMs: 700, maxHeight: 1.6, short: 0.9, reach: 7.5, cooldownMs: 5200, retryMs: 1800,
    perTarget: 2, whiffMs: 1100, knockback: 9 }),
  hack: Object.freeze({ swingMs: 700, cutMs: 140 }),
  climb: Object.freeze({ maxHeight: 1.3, speed: 3.2 }),
  prowlSpeed: 2.6,
  /** Cut damage by blades lost (the last entry is never used: with both gone it does not cut). */
  power: Object.freeze([1, 0.6, 0]),
  /** Disarmed: share of its wall damage that is left. */
  bare: 0.4,
  /** Core damage while it is staggered. */
  punish: 1.35,
});

const BLADES = ['bladeR', 'bladeL'];
const bladesLost = (u, api) => api.partsLost(u, BLADES);
const disarmed = (u, api) => bladesLost(u, api) >= BLADES.length;
const power = (u, api) => SCYTHE.power[bladesLost(u, api)];
const stand = (u, api, dt) => { api.moveToward(u, dt, u.x, u.z); };
const posOf = t => (t.kind === 'structure' ? t : t.ref);
const present = t => (t.kind === 'vehicle' ? t.ref.hp > 0 : t.ref.state === 'alive');

function startSlash(u, api, target) {
  const s = SCYTHE.slash, now = api.now;
  u.data.act = { kind: 'slash', target, lockAt: now + s.lockMs, at: now + s.windupMs };
  api.setState(u, S.WINDUP, s.windupMs);
}

function startHack(u, api, structure) {
  const h = SCYTHE.hack, now = api.now;
  u.data.act = { kind: 'hack', structure, hitAt: now + h.cutMs, until: now + h.swingMs, done: false };
  api.setState(u, S.ATTACK, h.swingMs);
}

function climbOver(u, api) {
  const d = u.data, now = api.now;
  if (now < (d.climbAt ?? 0)) return false;
  if (api.tryClimb(u, SCYTHE.climb)) return true;
  d.climbAt = now + 700;
  return false;
}

/** Room for the leap: nothing taller than a sandbag between here and the target, not too many leapers on it. */
function mayLeap(u, api, t) {
  const L = SCYTHE.leap;
  if (Math.abs(t.y - u.y) > L.maxHeight) return false;
  let others = 0;
  for (const o of api.unitsNear(u.x, u.z, 14)) {
    const a = o !== u && o.type === u.type ? o.data.act : null;
    if (a && (a.kind === 'crouch' || a.kind === 'air') && a.target.id === t.id) others++;
  }
  if (others >= L.perTarget) return false;
  const dx = t.x - u.x, dz = t.z - u.z, n = Math.ceil(Math.hypot(dx, dz) / 0.5);
  const low = Math.max(u.y, t.y) + L.maxHeight + 0.1;
  for (let i = 1; i < n; i++) {
    const x = u.x + dx * i / n, z = u.z + dz * i / n;
    if (api.solid(x, low, z) || api.solid(x, low + 0.9, z)) return false;
  }
  return true;
}

function startLeap(u, api, target) {
  const L = SCYTHE.leap, now = api.now;
  u.data.act = { kind: 'crouch', target, lockAt: now + L.lockMs, at: now + L.windupMs, spot: null };
  api.setState(u, S.WINDUP, L.windupMs);
}

function landed(u, api) {
  const d = u.data, a = d.act, L = SCYTHE.leap;
  if (d.clipped) {
    // A blade was shot off mid-leap: no slam, it comes down reeling.
    api.stagger(u, d.clipped);
    d.clipped = 0;
    return;
  }
  if (a?.kind !== 'air') return;
  u.data.act = { kind: 'slam', spot: a.spot, hitAt: api.now + L.cutMs, until: api.now + L.swingMs, done: false };
  api.setState(u, S.ATTACK, L.swingMs);
}

const ACTS = {
  slash(u, api, dt, a) {
    const s = SCYTHE.slash, now = api.now;
    stand(u, api, dt);
    if (now < a.lockAt) api.face(u, posOf(a.target).x, posOf(a.target).z, s.turn, dt);
    if (now < a.at) return;
    u.data.act = { kind: 'cut', target: a.target, hitAt: now + s.cutMs, until: now + s.swingMs, done: false };
    api.setState(u, S.ATTACK, s.swingMs);
  },

  cut(u, api, dt, a) {
    const s = SCYTHE.slash, now = api.now;
    stand(u, api, dt);
    if (!a.done && now >= a.hitAt) {
      a.done = true;
      const p = posOf(a.target), dx = p.x - u.x, dz = p.z - u.z, d = Math.hypot(dx, dz) || 1;
      const ahead = (-Math.sin(u.yaw) * dx - Math.cos(u.yaw) * dz) / d;
      if (ahead >= s.arc || d < u.def.radius + 0.3) api.melee(u, a.target, { damage: s.damage * power(u, api), range: s.range, knockback: s.knockback });
    }
    if (now < a.until) return;
    u.data.act = null;
    u.data.slashAt = now + s.recoverMs;
  },

  crouch(u, api, dt, a) {
    const L = SCYTHE.leap, d = u.data, now = api.now;
    stand(u, api, dt);
    if (!a.spot) {
      if (!present(a.target)) { d.act = null; api.setState(u, S.IDLE); return; }
      const p = posOf(a.target);
      api.face(u, p.x, p.z, 10, dt);
      if (now < a.lockAt) return;
      const dx = p.x - u.x, dz = p.z - u.z, k = Math.min(1, L.reach / (Math.hypot(dx, dz) || 1));
      a.spot = [u.x + dx * k, p.y, u.z + dz * k];
      api.telegraph(a.spot[0], a.spot[1], a.spot[2], L.radius, a.at - now + L.flightMs, 'stomp');
      return;
    }
    api.face(u, a.spot[0], a.spot[2], 10, dt);
    if (now < a.at) return;
    // Lands a blade's length short of the ring's centre, so the cut comes down on it.
    const [x, y, z] = a.spot, dx = x - u.x, dz = z - u.z, len = Math.hypot(dx, dz) || 1;
    const back = Math.min(L.short, len * 0.5) / len;
    if (api.leap(u, [x - dx * back, y, z - dz * back], { maxHeight: L.maxHeight, durationMs: L.flightMs, onLand: landed })) {
      d.act = { kind: 'air', target: a.target, spot: a.spot };
      d.leapAt = now + L.cooldownMs + api.rand() * 1500;
    } else {
      d.act = null;
      d.leapAt = now + L.retryMs;
      api.setState(u, S.IDLE);
    }
  },

  // Only reached if the leap was cancelled from outside.
  air(u) { u.data.act = null; },

  slam(u, api, dt, a) {
    const L = SCYTHE.leap, now = api.now;
    stand(u, api, dt);
    if (!a.done && now >= a.hitAt) {
      a.done = true;
      const [x, y, z] = a.spot;
      let hits = 0;
      for (const t of api.enemiesNear(x, y, z, L.radius + 3)) {
        const r = t.kind === 'vehicle' ? L.radius + 1.5 : L.radius;
        if (Math.hypot(t.x - x, t.z - z) > r || Math.abs(t.y - y) > 2.5) continue;
        if (api.melee(u, t, { damage: L.damage * power(u, api), range: 4, knockback: L.knockback })) hits++;
      }
      if (!hits) {
        u.data.act = null;
        api.stagger(u, L.whiffMs);
        return;
      }
    }
    if (now < a.until) return;
    u.data.act = null;
    u.data.slashAt = now + 400;
  },

  hack(u, api, dt, a) {
    const now = api.now, s = a.structure;
    stand(u, api, dt);
    api.face(u, s.x + 0.5, s.z + 0.5, 8, dt);
    if (!a.done && now >= a.hitAt) {
      a.done = true;
      const share = disarmed(u, api) ? SCYTHE.bare : Math.max(0.5, power(u, api));
      if (s.stage < 3) api.damageStructure(s, u.def.wallDps * SCYTHE.hack.swingMs / 1000 * share, u);
    }
    if (now >= a.until) u.data.act = null;
  },
};

/** Zig-zag sprint at a visible enemy. False when the flow field should take over. */
function chase(u, api, dt, enemy, dist) {
  const d = u.data, now = api.now, J = SCYTHE.jink;
  if (now >= (d.stuckAt ?? 0)) {
    const stuck = d.stuckAt !== undefined && now - d.stuckAt < 400 && Math.hypot(u.x - d.stuckX, u.z - d.stuckZ) < 1.2;
    d.stuckX = u.x; d.stuckZ = u.z; d.stuckAt = now + 800;
    if (stuck) {
      u.yaw = Math.atan2(u.x - enemy.x, u.z - enemy.z);
      const wall = api.structureAhead(u, 1.6);
      if (climbOver(u, api)) return true;
      if (wall) { startHack(u, api, wall); return true; }
      d.navUntil = now + 1500;
    }
  }
  if (now < (d.navUntil ?? 0)) return false;
  if (now >= (d.jinkAt ?? 0)) {
    d.side = -(d.side ?? (u.n & 1 ? 1 : -1));
    d.jinkAt = now + J.minMs + api.rand() * J.spreadMs;
  }
  const ex = (enemy.x - u.x) / dist, ez = (enemy.z - u.z) / dist;
  const k = d.side * J.lateral * Math.min(1, Math.max(0, (dist - J.straightWithin) / 4));
  if (!api.moveToward(u, dt, u.x + (ex - ez * k) * 3, u.z + (ez + ex * k) * 3)) d.jinkAt = 0;
  if (u.state !== S.MOVE) api.setState(u, S.MOVE);
  return true;
}

/** Between cuts it circles its target instead of standing still. */
function prowl(u, api, dt, enemy, dist) {
  const side = u.data.side ?? 1, ex = (enemy.x - u.x) / (dist || 1), ez = (enemy.z - u.z) / (dist || 1);
  const close = dist - 1.6;
  api.moveToward(u, dt, u.x - ez * side * 2 + ex * close, u.z + ex * side * 2 + ez * close, { speed: SCYTHE.prowlSpeed });
  api.face(u, enemy.x, enemy.z, 14, dt);
  if (u.state !== S.MOVE) api.setState(u, S.MOVE);
}

function march(u, api, dt) {
  const move = api.advance(u, dt);
  if (move.status === 'blocked') {
    if (climbOver(u, api)) return;
    if (move.structure) { startHack(u, api, move.structure); return; }
  }
  if (u.stateUntil > api.now) return;
  const want = move.status === 'arrived' ? S.IDLE : S.MOVE;
  if (u.state !== want) api.setState(u, want);
}

export default {
  spawn(u, api) {
    u.data.act = null;
    u.data.leapAt = api.now + 600 + api.rand() * 1400;
  },

  update(u, api, dt) {
    const d = u.data;
    if (api.staggered(u, dt)) { d.act = null; return; }
    if (d.act) { ACTS[d.act.kind](u, api, dt, d.act); return; }
    if (disarmed(u, api)) { u.target = null; march(u, api, dt); return; }
    const enemy = api.findEnemy(u, { range: SCYTHE.sight, los: true });
    u.target = enemy?.id ?? null;
    if (enemy && Math.abs(enemy.y - u.y) < 4) {
      const dist = Math.hypot(enemy.x - u.x, enemy.z - u.z);
      api.aim(u, enemy.x, enemy.y + 1.1, enemy.z);
      const s = SCYTHE.slash, L = SCYTHE.leap;
      if (enemy.kind === 'soldier' && enemy.y - u.y > 2.2 && dist < 4.5) {
        // Someone up on a wall is out of a blade's reach: it cuts the wall down instead.
        api.face(u, enemy.x, enemy.z, s.turn, dt);
        const wall = api.structureAhead(u, 1.6);
        if (wall) { startHack(u, api, wall); return; }
      }
      if (dist <= u.def.radius + s.range + (enemy.kind === 'vehicle' ? 2 : 0)) {
        api.face(u, enemy.x, enemy.z, s.turn, dt);
        if (api.now >= (d.slashAt ?? 0)) startSlash(u, api, enemy);
        else prowl(u, api, dt, enemy, dist);
        return;
      }
      if (enemy.kind === 'soldier' && dist >= L.min && dist <= L.max && api.now >= (d.leapAt ?? 0)) {
        if (mayLeap(u, api, enemy)) { startLeap(u, api, enemy); return; }
        d.leapAt = api.now + 500;
      }
      if (chase(u, api, dt, enemy, dist)) return;
    }
    march(u, api, dt);
  },

  onDamage(u, hit, api) {
    if (BLADES.includes(hit.zone)) {
      if (hit.explosive || hit.cls === 'fire') return hit.amount;
      // Outside the raised poses, and once a blade is off, its volume is a pauldron with air above it.
      const lost = api.partLost(u, hit.zone);
      if (lost || (u.state !== S.WINDUP && u.state !== S.JUMP)) {
        if (hit.point && hit.point.y - u.y > 1.78) return 0;
        if (!lost) u.partHp[hit.zone] += hit.amount; // body damage only: cancels the part's share
      }
    }
    if (u.state === S.STAGGER && hit.zone === 'core') return hit.amount * SCYTHE.punish;
    if (u.state === S.MOVE && !hit.explosive && api.now >= (u.data.hitJinkAt ?? 0)) {
      u.data.hitJinkAt = api.now + SCYTHE.jink.hitMs;
      u.data.jinkAt = 0;
    }
    return hit.amount;
  },

  onPartDestroyed(u, zoneId, api) {
    u.data.act = null;
    // A stagger cannot interrupt a leap; it is served on landing.
    if (u.motion?.kind === 'leap') u.data.clipped = u.def.zones.find(z => z.id === zoneId)?.stagger ?? 0;
    api.custom(u, 'part', zoneId);
  },

  onDeath() {},
};
