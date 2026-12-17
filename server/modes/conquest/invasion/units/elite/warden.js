// ASCENDED WARDEN: RECKONING. Hooks and a worked example: ./README.md
// Its door keeps what it soaks. Enough bullets into the door (from soldiers, in a short time) and it plants
// the door, bows its head behind it and marks three rings on the ground in front; TELL later it slams the
// door down and everything in those rings is burned and thrown. The facing is locked from the first moment.
// Answers: hold your fire on the door (the store bleeds off), step out of the rings, get behind it (it is
// rooted, core to you), or break the door during the tell (that cancels it). No door, no trick.
import { UNIT_STATE as S } from '../../../../../../shared/invasion/wire.js';

export const RECKONING = Object.freeze({
  /** Share of the door's full health it has to soak to be armed. */
  fill: 0.3,
  /** Without a hit on the door for this long the store starts to drain, and is empty bleedMs later. */
  bleedAfterMs: 900,
  bleedMs: 2200,
  tellMs: 1400,
  /** The slam starts this long before the blow: the model's shove (SPECIAL2) lands 480 ms in. */
  swingMs: 480,
  recoverMs: 700,
  cooldownMs: 6000,
  /** A cancelled reckoning cannot start again this soon. */
  cancelMs: 2500,
  /** It only slams when someone in front of it is this close. */
  triggerRange: 11,
  triggerCone: 0.9,
  /** [metres ahead, radius]: what is drawn is what is hit. */
  rings: Object.freeze([[1.9, 1.5], [4.3, 2], [7.2, 2.5]].map(Object.freeze)),
  damage: 34,
  vehicleDamage: 140,
  knockback: 15,
  /** aimPitch while the tell runs. The model clamps it to a bowed head; the client file lights the door on it. */
  tellPitch: -1.45,
});
const R = RECKONING;

const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

function armAt(u) {
  return (u.hpZones.find(zone => zone.id === 'shield')?.hp ?? 240) * (u.hpScale ?? 1) * R.fill;
}

function someoneInFront(u, api) {
  return api.enemiesNear(u.x, u.y, u.z, R.triggerRange).some(t => Math.abs(t.y - u.y) < 3
    && Math.abs(wrap(Math.atan2(u.x - t.x, u.z - t.z) - u.yaw)) < R.triggerCone
    && api.canSee(u, t.x, t.y + 1.1, t.z));
}

function begin(u, api, r) {
  const now = api.now, d = u.data;
  r.phase = 'tell';
  r.hitAt = now + R.tellMs;
  r.yaw = u.yaw;
  r.fx = -Math.sin(u.yaw);
  r.fz = -Math.cos(u.yaw);
  r.x = u.x; r.y = u.y; r.z = u.z;
  // The behavior roots a unit in an action it does not know, without turning it, until actUntil.
  d.act = 'reckon';
  d.actUntil = r.hitAt + R.recoverMs;
  d.victim = null;
  d.wall = null;
  api.setState(u, S.IDLE);
  u.aimYaw = u.yaw;
  u.aimPitch = R.tellPitch;
  for (const [ahead, radius] of R.rings) api.telegraph(r.x + r.fx * ahead, r.y, r.z + r.fz * ahead, radius, R.tellMs, 'flame');
}

function blow(u, api, r) {
  const marked = t => Math.abs(t.y - r.y) < 3 && R.rings.some(([ahead, radius]) =>
    Math.hypot(t.x - (r.x + r.fx * ahead), t.z - (r.z + r.fz * ahead)) <= radius + (t.kind === 'vehicle' ? 1.5 : 0.3));
  const reach = R.rings.at(-1)[0] + R.rings.at(-1)[1] + 2;
  for (const t of api.enemiesNear(r.x, r.y, r.z, reach)) {
    if (!marked(t) || !api.canSee(u, t.x, t.y + 1.1, t.z)) continue;
    if (t.kind === 'vehicle') api.damageVehicle(u, t, R.vehicleDamage, { cls: 'he' });
    else api.melee(u, t, { damage: R.damage, range: reach, knockback: R.knockback });
  }
  for (const [ahead, radius] of R.rings) {
    api.fx('boom', Math.round((r.x + r.fx * ahead) * 100) / 100, r.y + 0.6, Math.round((r.z + r.fz * ahead) * 100) / 100, radius, 'flame');
  }
}

function end(u, api, r, coolMs) {
  r.phase = null;
  r.swung = false;
  r.stored = 0;
  r.readyAt = api.now + coolMs;
}

export default {
  // scale: 1.3, hp: 1.8, damage: 1.3,
  spawn(u) {
    u.data.reckoning = { phase: null, swung: false, stored: 0, hitAt: 0, lastHitAt: 0, readyAt: 0 };
  },

  step(u, api, dt) {
    const r = u.data.reckoning, now = api.now;
    if (!r) return;
    if (r.phase) {
      const cut = u.data.act !== 'reckon' || u.motion || u.state === S.STAGGER;
      if (r.phase === 'tell') {
        if (cut || api.partLost(u, 'shield')) {
          if (u.data.act === 'reckon') u.data.act = null;
          // The clients read the bowed aim as the tell: it must not outlast it.
          if (u.aimPitch === R.tellPitch) u.aimPitch = 0;
          return end(u, api, r, R.cancelMs);
        }
        u.yaw = r.yaw;
        if (!r.swung && now >= r.hitAt - R.swingMs) {
          r.swung = true;
          u.aimPitch = 0;
          api.setState(u, S.SPECIAL2, R.swingMs + R.recoverMs);
        }
        if (now >= r.hitAt) {
          blow(u, api, r);
          r.phase = 'recover';
        }
      } else if (cut) end(u, api, r, R.cooldownMs);
      return;
    }
    if (!(r.stored > 0)) return;
    const arm = armAt(u);
    if (r.stored < arm) {
      if (now - r.lastHitAt > R.bleedAfterMs) r.stored = Math.max(0, r.stored - arm * dt * 1000 / R.bleedMs);
      return;
    }
    if (api.partLost(u, 'shield')) { r.stored = 0; return; }
    if (!someoneInFront(u, api)) {
      // Armed with nobody to hit: it keeps the charge only as long as it keeps being shot.
      if (now - r.lastHitAt > R.bleedAfterMs) r.stored = Math.min(r.stored, arm * 0.99);
      return;
    }
    if (u.motion || u.state === S.STAGGER) return;
    if (u.data.act) {
      // Armed: whatever it is doing now is the last thing before the reckoning.
      u.data.fireAt = Math.max(u.data.fireAt ?? 0, now + 300);
      u.data.bashAt = Math.max(u.data.bashAt ?? 0, now + 300);
      return;
    }
    begin(u, api, r);
  },

  damaged(u, hit, api) {
    const r = u.data.reckoning;
    if (!r || r.phase || api.now < r.readyAt || hit.zone !== 'shield' || hit.explosive || hit.cls === 'fire') return;
    if (!hit.attacker || hit.attacker.unitBody || api.partLost(u, 'shield')) return;
    r.stored = Math.min(armAt(u), r.stored + hit.amount);
    r.lastHitAt = api.now;
  },
};
