// ASCENDED TEMPLAR: EXHAUST. The vent after a burst is no longer free to rush: TELL after the shutters open it
// blows the heat out in a ring on the ground that burns and throws whoever stands in it. Afterwards the furnace
// is open for the rest of the vent as usual.
// Answers: wait out the ring and then move in, shoot the furnace from outside it, or break the ammunition drum
// (short bursts, no heat to throw off) or anything else that staggers it during the tell.
import { UNIT_STATE as S } from '../../../../../../shared/invasion/wire.js';

export const EXHAUST = Object.freeze({ tellMs: 1000, radius: 4.8, damage: 26, vehicleDamage: 90, knockback: 11 });
const E = EXHAUST, round2 = n => Math.round(n * 100) / 100;

export default {
  spawn(u) { u.data.exhaust = { at: 0, spent: false }; },

  step(u, api) {
    const e = u.data.exhaust;
    if (!e) return;
    const venting = u.data.phase === 'vent' && u.state === S.SPECIAL2;
    if (!venting) {
      if (e.at) { e.at = 0; api.fx('tend', u.n); }
      e.spent = false;
      return;
    }
    if (!e.at) {
      if (e.spent || api.partLost(u, 'drum')) return;
      e.at = api.now + E.tellMs;
      api.fx('telegraph', round2(u.x), round2(u.y), round2(u.z), E.radius, E.tellMs, 'flame', u.n);
      return;
    }
    if (api.now < e.at) return;
    e.at = 0;
    e.spent = true;
    for (const t of api.enemiesNear(u.x, u.y, u.z, E.radius + 0.4)) {
      if (Math.abs(t.y - u.y) > 2.5 || !api.canSee(u, t.x, t.y + 1.1, t.z)) continue;
      if (t.kind === 'vehicle') api.damageVehicle(u, t, E.vehicleDamage, { cls: 'he' });
      else api.melee(u, t, { damage: E.damage, range: E.radius, knockback: E.knockback });
    }
    api.fx('boom', round2(u.x), round2(u.y + 0.5), round2(u.z), E.radius, 'flame');
  },
};
