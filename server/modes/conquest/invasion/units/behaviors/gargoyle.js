// The latch lives on the structure and carries the owner's id so that two
// gargoyles never release each other's turrets. A falling line frees it too.
import { UNIT_STATE as S } from '../../../../../../shared/invasion/wire.js';
import { flat } from '../util.js';
import { show } from './_common.js';

function release(u, api) {
  const d = u.data, s = api.policy.structures?.get(d.perch);
  if (s?.data.gargoyle === u.id) {
    delete s.data.gargoyle;
    if (s.kind === 'gate') s.data.checkAt = 0;
  }
  d.perch = null; d.latched = false;
}
function choose(api, line) {
  let best = null, rank = 0;
  for (const s of api.policy.structures?.items?.values() ?? []) {
    if (s.stage >= 3 || s.building || s.line !== line || s.data.gargoyle) continue;
    const value = s.data.turret ? s.maxHp + s.hp + (s.kind === 'railgun' ? 10000 : 1000) : s.kind === 'gate' ? 1 : 0;
    if (value > rank) { rank = value; best = s; }
  }
  return best;
}
export default {
  spawn(u, api) { u.data.next = api.now + 1; api.setState(u, S.MOVE); },
  update(u, api, dt) {
    const d = u.data, post = api.objective();
    if (d.kick) {
      const turret = api.policy.structures?.get(d.kick.id)?.data.turret;
      if (turret && Math.abs(turret.yaw - d.kick.yaw) > .07) {
        d.kick = null;
        u.vx = -Math.sin(turret.yaw)*12; u.vz = -Math.cos(turret.yaw)*12;
        return api.crash(u, { radius: 2, damage: 0, structureDamage: 0, units: 110, spin: 3 });
      }
      if (api.now > d.kick.until || !turret) d.kick = null;
      else return;
    }
    if (api.staggered(u, dt)) return;
    let s = d.perch ? api.policy.structures?.get(d.perch) : null;
    if (!s || s.stage >= 3 || s.line !== post.line || (s.data.gargoyle && s.data.gargoyle !== u.id)) {
      if (d.perch) release(u, api);
      s = null;
      if (!api.partLost(u, 'clawL') && api.now >= (d.seek || 0)) {
        d.seek = api.now + 1250;
        s = choose(api, post.line);
        if (s) d.perch = s.id;
      }
    }
    if (s) {
      const t = s.data.turret ?? { x: (s.bounds.x0+s.bounds.x1)/2, z: (s.bounds.z0+s.bounds.z1)/2, y: s.y+4 };
      if (flat(u, t) > 1.15) { show(u, api, S.MOVE); api.hover(u, dt, { x: t.x, z: t.z, altitude: 5 }); return; }
      const y = t.y + (s.kind === 'gate' ? .4 : .62);
      if (u.y > y + .24) { u.vx = u.vz = 0; u.vy = -9; u.y -= 9*dt; return; }
      u.x = t.x; u.y = y; u.z = t.z; u.vx = u.vy = u.vz = 0;
      // The wings guard the front. Aim from inside the yard for the spine.
      api.face(u, post.x + 100, post.z, 7, dt);
      if (!d.latched) {
        d.latched = true;
        s.data.gargoyle = u.id;
        s.data.checkAt = 0;
        api.setState(u, S.SPECIAL);
        api.fx('banner', 'gargoyle:' + u.n, s.kind === 'gate' ? 'GATE WEDGED' : 'TURRET JAMMED',
          'GARGOYLE • BREAK THE LEFT TALON', 'danger', 3100, t.x, t.z, 0, 3);
      }
      if (api.now >= d.next) { api.damageStructure(s, 48, u); d.next = api.now + 1250; }
      return;
    }
    // With no gun or gate left it swoops at the people on the point.
    show(u, api, S.MOVE);
    api.orbit(u, dt, { ...post, radius: 5, speed: 9, altitude: 5, faceCentre: true });
    if (api.now < d.next) return;
    d.next = api.now + 2850;
    const t = api.enemiesNear(u.x, u.y, u.z, 18)[0];
    if (t) api.strike(u, { x: t.x, y: t.y, z: t.z, radius: 2.8, ms: 1150, damage: 38, style: 'bolt' });
  },
  onDamage(u, hit) {
    if (u.data.latched && !hit.explosive && hit.zone !== 'back' && hit.zone !== 'clawL') return hit.amount * .28;
    return hit.amount;
  },
  onPartDestroyed(u, id, api) {
    const s = api.policy.structures?.get(u.data.perch), turret = s?.data.turret;
    u.data.kick = turret && u.data.latched ? { id: s.id, yaw: turret.yaw, until: api.now + 2600 } : null;
    release(u, api);
    api.stagger(u, 550);
  },
  onDeath(u, api) { release(u, api); },
};
