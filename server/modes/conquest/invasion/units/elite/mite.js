// ASCENDED MITE: REBOUND. An ordinary mite that leaps at nothing lies there, free to shoot. This one
// catches itself, turns after the soldier and pounces a second time.
// - Tell: instead of going down it rears in SPECIAL for `coilMs`, shell flared off a blazing furnace
//   and throwing embers. The landing point locks `lockMs` before take-off.
// - Counter: a solid hit into the flare knocks it flat, or sidestep again after the lock. A second
//   miss leaves it lying far longer than an ordinary whiff.
// One rebound per leap. Hooks: ./README.md
import { UNIT_STATE as S } from '../../../../../../shared/invasion/wire.js';
import { MITE } from '../behaviors/mite.js';

export const REBOUND = Object.freeze({
  range: 9.5, reach: 8.5, coilMs: 750, lockMs: 260, lead: 0.25, baseMs: 380, msPerMetre: 36,
  whiffMs: 1700, interruptMs: 1400, cooldownMs: 2400,
});

const open = t => t.kind === 'soldier' && t.ref.state === 'alive' && !t.ref.vehicleId;

function prey(u, api) {
  let best = null, bestD = REBOUND.range;
  for (const t of api.enemiesNear(u.x, u.y, u.z, REBOUND.range)) {
    if (!open(t) || t.y - u.y > MITE.leap.maxHeight || u.y - t.y > 6) continue;
    const dist = Math.hypot(t.x - u.x, t.z - u.z);
    if (dist <= bestD) { bestD = dist; best = t; }
  }
  if (!best) return null;
  // It takes one of the pack's turns on that soldier, it does not add one.
  let others = 0;
  for (const o of api.unitsNear(best.x, best.z, MITE.leap.max + 3)) {
    if (o !== u && o.alive && o.type === u.type && o.data.claim === best.id) others++;
  }
  return others < MITE.maxLeapers ? best : null;
}

function rest(u, api) {
  u.data.claim = null;
  u.data.leapAt = Math.max(u.data.leapAt ?? 0, api.now + REBOUND.cooldownMs);
}

function land(u, api) {
  const L = MITE.leap, e = u.data.eliteRebound;
  e.phase = 'spent';
  rest(u, api);
  let best = null, bestD = u.def.radius + L.biteRadius;
  for (const t of api.enemiesNear(u.x, u.y, u.z, bestD + 1.5)) {
    if (t.kind !== 'soldier' || Math.abs(t.y - u.y) > 1.6) continue;
    const dist = Math.hypot(t.x - u.x, t.z - u.z);
    if (dist <= bestD) { bestD = dist; best = t; }
  }
  if (best && api.melee(u, best, { damage: L.damage, range: L.biteRadius, knockback: L.knockback })) {
    u.data.busyUntil = api.now + L.landMs;
    u.data.biteAt = api.now + MITE.bite.cooldownMs;
    api.setState(u, S.ATTACK, L.landMs);
  } else {
    api.stagger(u, REBOUND.whiffMs);
  }
}

function coil(u, api, dt, e) {
  const t = e.target, r = t.ref, left = u.stateUntil - api.now;
  if (!open(t)) {
    e.phase = e.target = e.to = null;
    u.data.busyUntil = 0;
    rest(u, api);
    api.setState(u, S.IDLE);
    return;
  }
  u.data.claim = t.id;
  if (!e.to) api.face(u, r.x, r.z, 12, dt);
  api.aim(u, r.x, r.y + 1.1, r.z);
  if (!e.to && left <= REBOUND.lockMs) {
    let x = r.x + (r.vx || 0) * REBOUND.lead, z = r.z + (r.vz || 0) * REBOUND.lead;
    const dist = Math.hypot(x - u.x, z - u.z);
    if (dist > REBOUND.reach) {
      x = u.x + (x - u.x) * REBOUND.reach / dist;
      z = u.z + (z - u.z) * REBOUND.reach / dist;
    }
    e.to = [x, r.y, z];
  }
  if (left > 0 || !e.to) return;
  const to = e.to;
  e.target = e.to = null;
  u.data.busyUntil = 0;
  const durationMs = Math.round(REBOUND.baseMs + Math.hypot(to[0] - u.x, to[2] - u.z) * REBOUND.msPerMetre);
  if (api.leap(u, to, { maxHeight: MITE.leap.maxHeight, durationMs, onLand: land })) {
    e.phase = 'leap';
  } else {
    e.phase = null;
    rest(u, api);
    api.setState(u, S.IDLE);
  }
}

export default {
  scale: 1.35,

  spawn(u) {
    u.data.eliteRebound = { phase: null, prev: u.state, target: null, to: null };
  },

  step(u, api, dt) {
    const e = u.data.eliteRebound;
    if (!e) return;
    if (e.phase === 'coil') {
      if (u.state === S.SPECIAL && !u.motion) coil(u, api, dt, e);
      else { e.phase = e.target = e.to = null; u.data.busyUntil = 0; }
    } else if (e.phase === 'spent') {
      e.phase = null;
    } else if (e.phase === 'leap') {
      if (!u.motion) e.phase = null;
    } else if (e.prev === S.JUMP && u.state === S.STAGGER && !u.motion) {
      // A leap cannot be staggered in flight: this one just landed on nothing.
      const t = prey(u, api);
      if (t) {
        e.phase = 'coil';
        e.target = t;
        e.to = null;
        u.data.claim = t.id;
        u.data.busyUntil = api.now + REBOUND.coilMs + 300;
        api.setState(u, S.SPECIAL, REBOUND.coilMs);
      }
    }
    e.prev = u.state;
  },

  damaged(u, hit, api) {
    const e = u.data.eliteRebound;
    if (e?.phase !== 'coil' || u.state !== S.SPECIAL) return;
    if (hit.cls === 'fire' || hit.amount < MITE.interrupt.minDamage || hit.amount >= u.hp) return;
    e.phase = e.target = e.to = null;
    u.data.busyUntil = 0;
    rest(u, api);
    api.stagger(u, REBOUND.interruptMs);
    e.prev = u.state;
  },

  death() {},
};
