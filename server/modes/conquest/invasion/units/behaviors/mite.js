// MITE, the swarm crawler. What it does, and what the player can do about it:
// - It crouches (WINDUP) before every leap and every bite. A solid hit knocks it out of the crouch.
// - The leap (JUMP) goes to where the soldier stood shortly before take-off. Step aside and it lands
//   on nothing and lies there (STAGGER); stand still and it bites (ATTACK).
// - Only `maxLeapers` mites go for the same soldier at once. The others circle until it is their turn.
// - It climbs sandbags and concrete walls (CLIMB). Shot while scaling one, it drops back off.
// - Steel walls, gates and turrets it chews instead (ATTACK).
// - A soldier it cannot get closer to (up on a ledge) it leaves alone for a while and marches on.
import { UNIT_STATE } from '../../../../../../shared/invasion/wire.js';

export const MITE = Object.freeze({
  sight: 32,
  chase: 20,
  giveUp: Object.freeze({ afterMs: 5000, forMs: 6000, gain: 0.75, forgetMs: 3000 }),
  weave: 1.3,
  leap: Object.freeze({ min: 2.4, max: 7.5, windupMs: 600, lockMs: 220, lead: 0.25, damage: 18, knockback: 5,
    maxHeight: 2.2, baseMs: 460, msPerMetre: 40, cooldownMs: Object.freeze([2600, 4200]),
    biteRadius: 1.15, landMs: 500, whiffMs: 950 }),
  bite: Object.freeze({ range: 0.75, windupMs: 450, damage: 12, knockback: 2, cooldownMs: 1100, attackMs: 450 }),
  maxLeapers: 3,
  ring: Object.freeze({ radius: 4.6, ms: 900 }),
  interrupt: Object.freeze({ minDamage: 6, staggerMs: 520, fallMs: 950, leapCooldownMs: 1800 }),
  climb: Object.freeze({ kinds: Object.freeze(['sandbags', 'wall']), maxHeight: 3.2, maxDepth: 4, speed: 2.6, afterFallMs: 1400 }),
  chewMs: 500,
  pack: Object.freeze({ radius: 6, size: 4, speed: 1.1, everyMs: 500 }),
});

const S = UNIT_STATE;
const stand = (u, api, dt) => api.moveToward(u, dt, u.x, u.z);
const gone = t => (t.kind === 'soldier' ? t.ref.state !== 'alive' || !!t.ref.vehicleId : !(t.ref.hp > 0));

/** How many other mites are crouching for, or flying at, soldier `id`. */
function leapersOn(u, api, t) {
  let n = 0;
  for (const o of api.unitsNear(t.ref.x, t.ref.z, MITE.leap.max + 3)) {
    if (o !== u && o.alive && o.type === u.type && o.data.claim === t.id) n++;
  }
  return n;
}

function land(u, api) {
  const d = u.data, L = MITE.leap;
  d.claim = null;
  let best = null, bestD = u.def.radius + L.biteRadius;
  for (const t of api.enemiesNear(u.x, u.y, u.z, bestD + 1.5)) {
    if (t.kind !== 'soldier' || Math.abs(t.y - u.y) > 1.6) continue;
    const dist = Math.hypot(t.x - u.x, t.z - u.z);
    if (dist <= bestD) { bestD = dist; best = t; }
  }
  if (best && api.melee(u, best, { damage: L.damage, range: L.biteRadius, knockback: L.knockback })) {
    d.busyUntil = api.now + L.landMs;
    d.biteAt = api.now + MITE.bite.cooldownMs;
    api.setState(u, S.ATTACK, L.landMs);
  } else {
    api.stagger(u, L.whiffMs);
  }
}

/** False while chasing `enemy` gets the mite nowhere: it then marches on and ignores that enemy for a while. */
function worthChasing(u, api, enemy, dist, circling) {
  const d = u.data, now = api.now, G = MITE.giveUp;
  if (enemy.id === d.ignore && now < d.ignoreUntil) return false;
  let c = d.chase;
  if (!c || c.id !== enemy.id || circling || now - c.seen > G.forgetMs) c = d.chase = { id: enemy.id, best: dist, at: now, seen: now };
  c.seen = now;
  if (dist < c.best - G.gain) { c.best = dist; c.at = now; }
  if (now - c.at <= G.afterMs) return true;
  d.chase = null;
  d.ignore = enemy.id;
  d.ignoreUntil = now + G.forMs;
  return false;
}

/** The crouch before a leap or a bite, and what follows it. */
function windup(u, api, dt) {
  const d = u.data, act = d.act, t = act.target, now = api.now;
  stand(u, api, dt);
  if (gone(t)) {
    d.act = d.claim = null;
    api.setState(u, S.IDLE);
    return;
  }
  const r = t.ref, left = u.stateUntil - now;
  if (!act.to) api.face(u, r.x, r.z, 10, dt);
  api.aim(u, r.x, r.y + 1.1, r.z);
  if (act.kind === 'bite') {
    if (left > 0) return;
    const B = MITE.bite;
    d.act = null;
    d.biteAt = now + B.cooldownMs;
    d.busyUntil = now + B.attackMs;
    api.melee(u, t, { damage: B.damage, range: B.range + 0.5, knockback: B.knockback });
    api.setState(u, S.ATTACK, B.attackMs);
    return;
  }
  const L = MITE.leap;
  // The landing point is fixed before take-off: that is the window to dodge.
  if (!act.to && left <= L.lockMs) act.to = [r.x + (r.vx || 0) * L.lead, r.y, r.z + (r.vz || 0) * L.lead];
  if (left > 0) return;
  d.act = null;
  d.leapAt = now + L.cooldownMs[0] + api.rand() * (L.cooldownMs[1] - L.cooldownMs[0]);
  const durationMs = Math.round(L.baseMs + Math.hypot(act.to[0] - u.x, act.to[2] - u.z) * L.msPerMetre);
  if (!api.leap(u, act.to, { maxHeight: L.maxHeight, durationMs, onLand: land })) {
    d.claim = null;
    api.setState(u, S.IDLE);
  }
}

/** Bite, leap or close in on a soldier or hull. False when the flow field has to take over. */
function hunt(u, api, dt, enemy) {
  const d = u.data, now = api.now, t = enemy.ref, L = MITE.leap;
  const soldier = enemy.kind === 'soldier';
  const dist = Math.hypot(t.x - u.x, t.z - u.z), dy = t.y - u.y;
  api.aim(u, t.x, t.y + 1.1, t.z);
  if (dist <= u.def.radius + MITE.bite.range + (soldier ? 0.35 : 2) && Math.abs(dy) <= 1.4) {
    d.chase = null;
    api.face(u, t.x, t.z, 12, dt);
    stand(u, api, dt);
    if (now >= (d.biteAt ?? 0)) {
      d.act = { kind: 'bite', target: enemy };
      api.setState(u, S.WINDUP, MITE.bite.windupMs);
    } else if (now >= u.stateUntil && u.state !== S.IDLE) api.setState(u, S.IDLE);
    return true;
  }
  if (soldier && !t.vehicleId && dist >= L.min && dist <= L.max && dy < L.maxHeight && dy > -6 && now >= (d.leapAt ?? 0)) {
    if (leapersOn(u, api, enemy) < MITE.maxLeapers) {
      d.act = { kind: 'leap', target: enemy, to: null };
      d.claim = enemy.id;
      d.chase = null;
      stand(u, api, dt);
      api.setState(u, S.WINDUP, L.windupMs);
      return true;
    }
    d.leapAt = now + 250 + api.rand() * 300;
    d.ringUntil = now + MITE.ring.ms;
  }
  if (dist > MITE.chase || Math.abs(dy) >= 4 || api.structureAhead(u, 0.6)) return false;
  // Right under a soldier on a low ledge there is no room to jump: back out to leap range.
  if (soldier && dy > 1.4 && dy < L.maxHeight && dist < L.min + 0.3) d.ringUntil = now + 500;
  const circling = soldier && now < (d.ringUntil ?? 0);
  if (!worthChasing(u, api, enemy, dist, circling)) return false;
  let x = t.x, z = t.z;
  if (circling) {
    const a = Math.atan2(u.z - t.z, u.x - t.x) + (u.n & 1 ? 0.7 : -0.7);
    x += Math.cos(a) * MITE.ring.radius;
    z += Math.sin(a) * MITE.ring.radius;
  } else {
    // Skitter: a sideways weave that dies out as it gets close.
    const w = Math.sin(now / 240 + u.n * 1.7) * Math.min(MITE.weave, dist * 0.3) / (dist || 1);
    x -= (t.z - u.z) * w;
    z += (t.x - u.x) * w;
  }
  if (!api.moveToward(u, dt, x, z)) return false;
  if (now >= u.stateUntil && u.state !== S.MOVE) api.setState(u, S.MOVE);
  return true;
}

/** Run at the defence that shot it and chew on it, in the way or not. False when the flow field has to take over. */
function gnaw(u, api, dt, enemy) {
  const d = u.data, now = api.now, s = enemy.ref;
  if (Math.abs(s.y - u.y) > 2) return false;
  let x = u.x, z = u.z, dist = Infinity;
  for (const [cx, , cz] of s.cells) {
    const k = Math.hypot(cx + 0.5 - u.x, cz + 0.5 - u.z);
    if (k < dist) { dist = k; x = cx + 0.5; z = cz + 0.5; }
  }
  if (dist <= u.def.radius + MITE.bite.range + 0.5) {
    d.chase = null;
    api.face(u, x, z, 12, dt);
    stand(u, api, dt);
    if (now >= (d.chewAt ?? 0)) {
      d.chewAt = now + MITE.chewMs;
      api.damageStructure(s, u.def.wallDps * MITE.chewMs / 1000, u);
    }
    if (u.state !== S.ATTACK) api.setState(u, S.ATTACK);
    return true;
  }
  const ahead = api.structureAhead(u, 0.6);
  if (dist > MITE.chase || (ahead && ahead !== s) || !worthChasing(u, api, enemy, dist, false)) return false;
  if (!api.moveToward(u, dt, x, z)) return false;
  if (now >= u.stateUntil && u.state !== S.MOVE) api.setState(u, S.MOVE);
  return true;
}

function march(u, api, dt) {
  const d = u.data, now = api.now, C = MITE.climb;
  // Onto the post itself: stopping at the edge of the ring leaves them idle out of everybody's sight.
  const move = api.advance(u, dt, { stopRange: 1.5 });
  if (move.status === 'blocked') {
    const s = move.structure;
    if ((!s || C.kinds.includes(s.kind)) && now >= (d.climbAt ?? 0)) {
      const from = { x: u.x, z: u.z };
      const opts = { maxHeight: C.maxHeight, maxDepth: C.maxDepth, speed: C.speed };
      if (api.tryClimb(u, { ...opts, toward: api.objective() }) || api.tryClimb(u, opts)) {
        d.climbFrom = from;
        return;
      }
      d.climbAt = now + 500;
    }
    if (s) {
      if (now >= (d.chewAt ?? 0)) {
        d.chewAt = now + MITE.chewMs;
        api.damageStructure(s, u.def.wallDps * MITE.chewMs / 1000, u);
      }
      if (u.state !== S.ATTACK) api.setState(u, S.ATTACK);
      return;
    }
  }
  if (u.stateUntil > now) return;
  const want = move.status === 'arrived' ? S.IDLE : S.MOVE;
  if (u.state !== want) api.setState(u, want);
}

export default {
  spawn(u, api) {
    // Spread the first leaps, so a pack does not crouch in unison.
    u.data.leapAt = api.now + 500 + api.rand() * 1400;
  },

  update(u, api, dt) {
    const d = u.data, now = api.now;
    if (api.staggered(u, dt)) { d.act = d.claim = null; return; }
    if (u.state === S.WINDUP && d.act) { windup(u, api, dt); return; }
    // update() does not run during a leap, so nothing is in flight here.
    d.act = d.claim = null;
    if (now < (d.busyUntil ?? 0)) { stand(u, api, dt); return; }
    if (now >= (d.packAt ?? 0)) {
      const P = MITE.pack;
      d.packAt = now + P.everyMs + (u.n % 5) * 40;
      let n = 0;
      for (const o of api.unitsNear(u.x, u.z, P.radius)) if (o.alive && o.type === u.type) n++;
      api.speedMul(u, 'pack', n >= P.size ? P.speed : 1);
    }
    const enemy = api.findEnemy(u, { range: MITE.sight, los: true });
    u.target = enemy?.id ?? null;
    if (enemy && (enemy.kind === 'structure' ? gnaw : hunt)(u, api, dt, enemy)) return;
    march(u, api, dt);
  },

  onDamage(u, hit, api) {
    const d = u.data, I = MITE.interrupt;
    if (hit.cls === 'fire' || hit.amount < I.minDamage || hit.amount >= u.hp) return hit.amount;
    if (u.state === S.WINDUP && d.act) {
      if (d.act.kind === 'leap') d.leapAt = api.now + I.leapCooldownMs;
      else d.biteAt = api.now + MITE.bite.cooldownMs;
      d.act = d.claim = null;
      api.stagger(u, I.staggerMs);
    } else if (u.state === S.CLIMB && u.motion?.kind === 'climb' && d.climbFrom
      && Math.hypot(u.x - d.climbFrom.x, u.z - d.climbFrom.z) < 0.1) {
      // Still going up the near face: it lets go and falls back.
      d.climbFrom = null;
      d.climbAt = api.now + MITE.climb.afterFallMs;
      api.stagger(u, I.fallMs);
    }
    return hit.amount;
  },

  onPartDestroyed() {},
  onDeath() {},
};
