// CARILLON. The Choir's flak carriage: it rolls behind the front rank and keeps the sky.
//
//   MOVE      it rolls to `standoff` from the front post and stays there.
//   WINDUP    it has seen an aircraft (or, with an empty sky, somebody on the ground): the pipes swing up and hum.
//   ATTACK    a long wild stream from four pipes. It opens wide of the target and walks onto it, so whoever keeps a
//             steady course is in it by the end; a hard change of course throws it wide again. Every few rounds a
//             fused shell bursts near the target.
//   SPECIAL2  the pipes come down and vent: `ventMs` in which nothing fires.
// At soldiers it fires a short burst into a ring that is shown first.
// Answers: it is slow to start and slow to vent, the magazine at its back takes 2.6 times the damage, and without
// its pipes it is a tractor that drives at the post.
import { UNIT_STATE as S } from '../../../../../../shared/invasion/wire.js';
import { aimY, hold, present, show } from './_common.js';
import { ANTI_AIR, airborne, findAircraft } from './_antiair.js';
import { flat, round2, wrap, yawToward } from '../util.js';

export const CARILLON = Object.freeze({
  standoff: 66,
  air: Object.freeze({ range: 135, windupMs: 1000, burstMs: 2800, gapMs: 70, damage: 26, spread: 0.014, velocity: 210,
    /** m off the target at the start of a burst, what is left at its end, and how long that takes. */
    wide: 11, tight: 1.2, settleS: 1.9,
    /** m/s of a change of course that throws the stream fully wide again. */
    jink: 26,
    fuse: Object.freeze({ every: 7, damage: 36, radius: 6, scatter: 5 }) }),
  ground: Object.freeze({ range: 50, windupMs: 1200, burstMs: 1100, gapMs: 90, damage: 7, spread: 0.05, ring: 2.4, everyMs: 5200 }),
  ventMs: 2400, restMs: 700,
  /** rad/s the turret turns and the pipes rise. */
  turn: 2.4, pitch: Object.freeze([-0.2, 1.4]),
  /** Out of sight this long and the burst is over. */
  breakMs: 700,
  /** Pivot of the pipes above the feet, their length, and half the space between them. */
  muzzle: Object.freeze({ up: 2.08, ahead: 2.35, side: 0.24 }),
  bashMs: 1500,
});

const C = CARILLON, TRACKS = ['trackL', 'trackR'];
const ringKey = u => `carillon:${u.n}`;

function muzzle(u, i) {
  const m = C.muzzle, ahead = m.ahead * Math.cos(u.aimPitch), side = i % 2 ? m.side : -m.side, s = Math.sin(u.aimYaw), c = Math.cos(u.aimYaw);
  return [u.x - s * ahead + c * side, u.y + m.up + m.ahead * Math.sin(u.aimPitch) + (i % 4 < 2 ? 0.18 : -0.18) * Math.cos(u.aimPitch), u.z - c * ahead - s * side];
}

/** Turn turret and pipes toward a point; true once they point at it. */
function lay(u, [x, y, z], dt) {
  const dx = x - u.x, dz = z - u.z, max = C.turn * dt, turn = wrap(yawToward(dx, dz) - u.aimYaw);
  const pitch = Math.max(C.pitch[0], Math.min(C.pitch[1], Math.atan2(y - u.y - C.muzzle.up, Math.hypot(dx, dz)))), rise = pitch - u.aimPitch;
  u.aimYaw = wrap(u.aimYaw + Math.max(-max, Math.min(max, turn)));
  u.aimPitch += Math.max(-max, Math.min(max, rise));
  return Math.abs(turn) < 0.2 && Math.abs(rise) < 0.2;
}

function stop(u, api, restMs = C.restMs) {
  const d = u.data;
  if (d.lock && !d.lock.air) api.fx('tend', ringKey(u));
  d.lock = null;
  d.nextAt = api.now + restMs;
  api.setState(u, S.IDLE);
}

/** Is the target still there, in range and in sight (within `breakMs`)? */
function holds(u, api, dt, lock) {
  const t = lock.t, now = api.now;
  if (!present(t) || airborne(t) !== lock.air) return false;
  t.x = t.ref.x; t.y = t.ref.y; t.z = t.ref.z;
  if (flat(u, t) > (lock.air ? C.air.range : C.ground.range) + 12) return false;
  if (now >= lock.seeAt) { lock.seeAt = now + 150; lock.seen = api.canSee(u, t.x, t.y + aimY(t), t.z); }
  lock.hidden = lock.seen ? 0 : lock.hidden + dt * 1000;
  return lock.hidden < C.breakMs;
}

/** An aircraft first; with an empty sky, now and then, whoever is near on the ground. */
function pick(u, api) {
  const d = u.data, now = api.now;
  if (now < (d.scanAt ?? 0)) return null;
  d.scanAt = now + ANTI_AIR.scanMs + (u.n % 5) * 30;
  const v = findAircraft(u, api, C.air.range);
  if (v) return { air: true, t: { kind: 'vehicle', id: v.id, x: v.x, y: v.y, z: v.z, ref: v } };
  if (now < (d.groundAt ?? 0)) return null;
  const t = api.findEnemy(u, { range: C.ground.range, los: true });
  if (!t || t.kind === 'structure' || airborne(t)) return null;
  d.groundAt = now + C.ground.everyMs;
  return { air: false, t: { kind: t.kind, id: t.id, x: t.x, y: t.y, z: t.z, ref: t.ref } };
}

function open(u, api, lock) {
  const d = u.data, gun = lock.air ? C.air : C.ground, t = lock.t;
  d.lock = Object.assign(lock, { phase: 'windup', seeAt: api.now + 150, seen: true, hidden: 0 });
  if (!lock.air) {
    lock.at = [t.x, t.y + 0.4, t.z];
    api.fx('telegraph', round2(t.x), round2(t.y), round2(t.z), gun.ring, gun.windupMs, 'bolt', ringKey(u));
  }
  api.setState(u, S.WINDUP, gun.windupMs);
}

/** Where the stream points: ahead of the aircraft, off it by what is left of the error, circling. */
function streamAt(u, api, dt, lock) {
  const A = C.air, t = lock.t, r = t.ref, vx = r.vx || 0, vy = r.vy || 0, vz = r.vz || 0;
  if (lock.v) lock.off = Math.min(A.wide, lock.off + Math.hypot(vx - lock.v[0], vy - lock.v[1], vz - lock.v[2]) / A.jink * A.wide);
  lock.v = [vx, vy, vz];
  lock.off = Math.max(A.tight, lock.off - (A.wide - A.tight) / A.settleS * dt);
  lock.turn += dt * 5;
  const lead = Math.hypot(t.x - u.x, t.y - u.y, t.z - u.z) / A.velocity, side = u.aimYaw;
  return [t.x + vx * lead + Math.cos(side) * Math.cos(lock.turn) * lock.off, t.y + aimY(t) + vy * lead + Math.sin(lock.turn) * lock.off * 0.7,
    t.z + vz * lead - Math.sin(side) * Math.cos(lock.turn) * lock.off];
}

function burst(u, api, lock, at) {
  if (api.policy.extras?.get('sortie')?.backfire(u)) return;
  const gun = lock.air ? C.air : C.ground, i = lock.shots++;
  api.hitscan(u, { from: muzzle(u, i), to: at, damage: gun.damage, spread: gun.spread, style: 'flak', range: (lock.air ? C.air.range : C.ground.range) + 40, suppress: !lock.air });
  const F = C.air.fuse;
  if (!lock.air || i % F.every !== F.every - 1) return;
  const jitter = () => (api.rand() * 2 - 1) * F.scatter;
  api.explode(at[0] + jitter(), at[1] + jitter() * 0.6, at[2] + jitter(), { radius: F.radius, damage: F.damage, style: 'flak', owner: u });
}

function fight(u, api, dt, lock) {
  const now = api.now, gun = lock.air ? C.air : C.ground, t = lock.t;
  hold(u, api, dt);
  if (!holds(u, api, dt, lock)) { stop(u, api); return; }
  u.target = t.id;
  if (lock.phase === 'windup') {
    const lead = lock.air ? flat(u, t) / C.air.velocity : 0;
    lay(u, lock.at ?? [t.x + (t.ref.vx || 0) * lead, t.y + aimY(t), t.z + (t.ref.vz || 0) * lead], dt);
    if (now < u.stateUntil) return;
    Object.assign(lock, { phase: 'burst', shots: 0, shotAt: now, off: C.air.wide, turn: api.rand() * 6, v: null });
    api.setState(u, S.ATTACK, gun.burstMs);
    return;
  }
  const at = lock.air ? streamAt(u, api, dt, lock) : lock.at, laid = lay(u, at, dt);
  while (now >= lock.shotAt && now < u.stateUntil) {
    lock.shotAt += gun.gapMs;
    if (laid && lock.seen) burst(u, api, lock, at);
  }
  if (now < u.stateUntil) return;
  u.data.lock = null;
  u.data.nextAt = now + C.ventMs + C.restMs;
  api.setState(u, S.SPECIAL2, C.ventMs);
}

/** Roll on; a wall in the way gets rammed. */
function roll(u, api, dt, opts) {
  const d = u.data, now = api.now;
  if (api.partsLost(u, TRACKS) === 2) { hold(u, api, dt); show(u, api, S.IDLE); return; }
  const move = api.advance(u, dt, opts);
  if (move.status === 'blocked' && move.structure && now >= (d.bashAt ?? 0)) {
    d.bashAt = now + C.bashMs;
    api.damageStructure(move.structure, u.def.wallDps * C.bashMs / 1000, u);
  }
  show(u, api, move.status === 'arrived' || move.status === 'blocked' ? S.IDLE : S.MOVE);
}

export default {
  spawn(u, api) { u.aimYaw = u.yaw; u.data.nextAt = api.now + 1500; },

  update(u, api, dt) {
    const d = u.data, now = api.now;
    if (api.staggered(u, dt)) { if (d.lock) stop(u, api, 1500); return; }
    if (d.lock) { fight(u, api, dt, d.lock); return; }
    const rest = Math.min(1, dt * 2.5);
    u.aimYaw = wrap(u.aimYaw + wrap(u.yaw - u.aimYaw) * rest);
    u.aimPitch += (0.12 - u.aimPitch) * rest;
    if (u.state === S.SPECIAL2) { hold(u, api, dt); if (now < u.stateUntil) return; api.setState(u, S.IDLE); }
    u.target = null;
    if (api.partLost(u, 'pipes')) { roll(u, api, dt); return; }
    if (now >= (d.nextAt ?? 0)) {
      const lock = pick(u, api);
      if (lock) { open(u, api, lock); return; }
    }
    if (flat(u, api.objective()) > C.standoff) { roll(u, api, dt, { stopRange: C.standoff }); return; }
    hold(u, api, dt);
    show(u, api, S.IDLE);
  },

  onPartDestroyed(u, zoneId, api) {
    if (zoneId === 'pipes' && u.data.lock) stop(u, api);
    api.custom(u, 'part', zoneId);
  },

  onDeath(u, api) {
    if (u.data.lock) api.fx('tend', ringKey(u));
    api.explode(u.x, u.y + 1.4, u.z, { radius: 4, damage: 20, units: 90, credit: u.data._credit?.attacker ?? null, style: 'shell', owner: u, delayMs: 200 });
  },
};
