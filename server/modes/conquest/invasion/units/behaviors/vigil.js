// VIGIL. A field gun the Choir leaves standing: it never moves and only its head turns.
//
//   SPECIAL   it unfolds for 2.5 s after it was put down: no gun yet.
//   IDLE      the head sweeps the approach, or swings round to whoever it sees or whoever hit it.
//   WINDUP    it has somebody: a sight line and a ring at their feet for 1 s. Break line of sight and the lock is gone.
//   ATTACK    six bolts at a point that follows the target slowly, so running sideways beats most of them.
//   SPECIAL2  the gun vents for 1.4 s. Nothing fires.
// Explosives do 1.6 times their damage, the lantern on top takes double. Shoot the gun head to pieces (the
// `head` part) and it never locks or fires again: a dead gun that still blocks the post and the shots.
import { UNIT_STATE as S } from '../../../../../../shared/invasion/wire.js';

export const VIGIL = Object.freeze({
  range: 46,
  deployMs: 2500,
  /** rad/s the head turns, and how close to on target it must be to start a lock. */
  turn: 2.6, aligned: 0.12,
  /** Idle sweep around the body's facing: half angle and period. */
  sweep: 0.75, sweepMs: 7000,
  lockMs: 1000,
  /** Out of sight this long and a lock or a burst is over. */
  breakMs: 350,
  rounds: 6, gapMs: 140, damage: 7, spread: 0.028,
  /** m/s the aim point of a running burst follows its target. */
  track: 5.5,
  ventMs: 1400, restMs: 700,
  explosive: 1.6,
  /** How long a hit from somebody it cannot see keeps the head turned their way. */
  alertMs: 2200,
  ring: 1.5,
  /** Muzzle in the head's own frame: metres up from the feet, metres ahead of the axis. */
  muzzle: Object.freeze({ up: 1.84, ahead: 1.3 }),
});

const V = VIGIL;
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const yawToward = (dx, dz) => Math.atan2(-dx, -dz);
const round2 = n => Math.round(n * 100) / 100;
const aimUp = t => (t.kind === 'vehicle' ? 1.4 : 1.1);
const standing = t => (t.kind === 'vehicle' ? t.ref.hp > 0 : t.ref.state === 'alive');
const ringKey = u => `vigil:${u.n}`;

/** Turn the head toward (yaw, pitch) at `rate`. Returns the yaw error left. */
function swing(u, yaw, pitch, dt, rate = V.turn) {
  const delta = wrap(yaw - u.aimYaw), max = rate * dt;
  u.aimYaw = wrap(u.aimYaw + Math.max(-max, Math.min(max, delta)));
  u.aimPitch += Math.max(-max, Math.min(max, pitch - u.aimPitch));
  return Math.abs(wrap(yaw - u.aimYaw));
}

function anglesTo(u, x, y, z) {
  const dx = x - u.x, dz = z - u.z;
  return [yawToward(dx, dz), Math.max(-0.6, Math.min(0.8, Math.atan2(y - (u.y + V.muzzle.up), Math.hypot(dx, dz))))];
}

function muzzleOf(u) {
  const ahead = V.muzzle.ahead * Math.cos(u.aimPitch);
  return [u.x - Math.sin(u.aimYaw) * ahead, u.y + V.muzzle.up + V.muzzle.ahead * Math.sin(u.aimPitch), u.z - Math.cos(u.aimYaw) * ahead];
}

/** It stands on voxels like anything else: shoot the ground away and it drops. */
function settle(u, api, dt) {
  if (api.solid(u.x, u.y - 0.05, u.z)) { u.vy = 0; return; }
  u.vy = Math.max(-30, (u.vy ?? 0) - 24 * dt);
  const next = u.y + u.vy * dt;
  for (let y = Math.floor(u.y - 0.05); y >= Math.floor(next - 0.05); y--) {
    if (api.solid(u.x, y + 0.5, u.z)) { u.y = y + 1; u.vy = 0; return; }
  }
  u.y = next;
}

function idle(u, api) {
  const d = u.data;
  if (d.lock) api.fx('tend', ringKey(u));
  d.lock = null;
  d.phase = 'scan';
  if (u.state !== S.IDLE) api.setState(u, S.IDLE);
}

/** True while the locked target stands, is in range and has not been out of sight for too long. */
function holds(u, api, dt) {
  const d = u.data, t = d.lock;
  if (!t || !standing(t)) return false;
  t.x = t.ref.x; t.y = t.ref.y; t.z = t.ref.z;
  if (Math.hypot(t.x - u.x, t.y - u.y, t.z - u.z) > V.range + 4) return false;
  if (api.now >= (d.seeAt ?? 0)) {
    d.seeAt = api.now + 120;
    d.seen = api.canSee(u, t.x, t.y + aimUp(t), t.z);
  }
  d.hidden = d.seen ? 0 : (d.hidden ?? 0) + dt * 1000;
  return d.hidden < V.breakMs;
}

function scan(u, api, dt) {
  const d = u.data, now = api.now;
  const t = api.findEnemy(u, { range: V.range, los: true });
  u.target = t?.id ?? null;
  if (u.state !== S.IDLE) api.setState(u, S.IDLE);
  if (!t) {
    if (now < (d.alertUntil ?? 0)) { swing(u, d.alertYaw, 0, dt); return; }
    swing(u, u.yaw + Math.sin((now + u.n * 977) / V.sweepMs * Math.PI * 2) * V.sweep, 0, dt, V.turn * 0.35);
    return;
  }
  const [yaw, pitch] = anglesTo(u, t.x, t.y + aimUp(t), t.z);
  if (swing(u, yaw, pitch, dt) > V.aligned || now < (d.nextAt ?? 0)) return;
  d.lock = { kind: t.kind, id: t.id, x: t.x, y: t.y, z: t.z, ref: t.ref };
  d.phase = 'lock';
  d.hidden = 0; d.seen = true; d.seeAt = now + 120;
  api.setState(u, S.WINDUP, V.lockMs);
  api.fx('telegraph', round2(t.x), round2(t.y), round2(t.z), t.kind === 'vehicle' ? V.ring * 2 : V.ring, V.lockMs, 'bolt', ringKey(u));
  api.custom(u, 'lock', round2(t.x), round2(t.y + aimUp(t)), round2(t.z));
}

export default {
  spawn(u, api) {
    const d = u.data, ms = d.deployMs ?? V.deployMs;
    u.aimYaw = u.yaw;
    u.aimPitch = 0;
    d.phase = 'unfold';
    d.readyAt = api.now + ms;
    api.setState(u, S.SPECIAL, ms);
  },

  update(u, api, dt) {
    const d = u.data, now = api.now;
    settle(u, api, dt);
    u.vx = u.vz = 0;
    if (api.partLost(u, 'head')) { u.target = null; return; }
    if (d.phase === 'unfold') {
      if (now < d.readyAt) return;
      idle(u, api);
    }
    if (d.phase === 'scan') { scan(u, api, dt); return; }
    if (d.phase === 'vent') {
      swing(u, u.aimYaw, -0.25, dt, V.turn * 0.5);
      if (now >= u.stateUntil) { d.nextAt = now + V.restMs; idle(u, api); }
      return;
    }
    if (!holds(u, api, dt)) { d.nextAt = now + V.restMs; idle(u, api); return; }
    const t = d.lock;
    u.target = t.id;
    if (d.phase === 'lock') {
      const [yaw, pitch] = anglesTo(u, t.x, t.y + aimUp(t), t.z);
      swing(u, yaw, pitch, dt);
      if (now < u.stateUntil) return;
      d.phase = 'burst';
      d.left = V.rounds;
      d.shotAt = now;
      d.at = [t.x, t.y + aimUp(t), t.z];
      api.setState(u, S.ATTACK);
    }
    const want = [t.x, t.y + aimUp(t), t.z], far = Math.hypot(want[0] - d.at[0], want[1] - d.at[1], want[2] - d.at[2]);
    const k = far > 1e-6 ? Math.min(1, V.track * dt / far) : 0;
    for (let i = 0; i < 3; i++) d.at[i] += (want[i] - d.at[i]) * k;
    const [yaw, pitch] = anglesTo(u, ...d.at);
    swing(u, yaw, pitch, dt);
    if (now < d.shotAt || !d.seen) return;
    d.shotAt = now + V.gapMs;
    api.hitscan(u, { from: muzzleOf(u), to: d.at, damage: V.damage, spread: V.spread, style: 'bolt', range: V.range + 20 });
    if (--d.left > 0) return;
    d.lock = null;
    d.phase = 'vent';
    api.setState(u, S.SPECIAL2, V.ventMs);
  },

  onDamage(u, hit, api) {
    const by = hit.attacker;
    if (by && !by.unitBody && Number.isFinite(by.x) && Number.isFinite(by.z)) {
      u.data.alertYaw = yawToward(by.x - u.x, by.z - u.z);
      u.data.alertUntil = api.now + V.alertMs;
    }
    return hit.explosive ? hit.amount * V.explosive : hit.amount;
  },

  onPartDestroyed(u, zoneId, api) {
    idle(u, api);
    api.custom(u, 'part', zoneId);
  },

  onDeath(u, api) {
    api.fx('tend', ringKey(u));
    api.fx('boom', round2(u.x), round2(u.y + 1.7), round2(u.z), 2.6, 'core');
  },
};
