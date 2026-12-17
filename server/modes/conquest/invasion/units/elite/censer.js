// ASCENDED CENSER, its one new trick: REKINDLE. Hooks: ./README.md
//
//   Every shell leaves its coal in the crater. When the shell has landed a flame ring, wider than
//   the mortar ring, fills over the crater for 2.6 s, and then the coal blows: the cover you stepped
//   out of is not safe to step back into.
//   Counters: stay out until the flame rings are full; hit the hanging censer (30 % of the core's
//   health while coals are out, its back is turned to you for most of that time) and every coal of
//   the salvo goes cold; or shoot the core out, or kill it, and nothing rekindles.
import { CENSER as C } from '../behaviors/censer.js';

export const REKINDLE = Object.freeze({
  fuseMs: 2600, radius: 6, damage: 44, structureDamage: 220,
  /** Share of the core's full health that puts the coals out. */
  snuff: 0.3,
});
const R = REKINDLE;

const state = u => (u.data.elite ??= { salvo: null, seen: 0, coals: [], heat: 0, cold: false });
const snuffAt = u => (u.def.zones.find(z => z.id === 'core')?.hp ?? 360) * (u.hpScale ?? 1) * R.snuff;

export default {
  spawn(u) {
    state(u);
  },

  step(u, api) {
    const e = state(u), now = api.now;
    if (api.partLost(u, 'core')) { e.coals.length = 0; e.heat = 0; return; }

    // The behavior counts the shells of its salvo as they leave the tube: one coal per shell.
    const s = u.data.salvo ?? null;
    if (s !== e.salvo) {
      e.salvo = s;
      if (s) { e.seen = 0; e.cold = false; }
    }
    if (s?.points) {
      for (; e.seen < s.fired; e.seen++) {
        if (e.cold) continue;
        const [x, y, z] = s.points[e.seen], landAt = now + C.flightMs;
        e.coals.push({ x, y, z, landAt, blowAt: landAt + R.fuseMs, lit: false });
      }
    }
    if (!e.coals.length) { e.heat = 0; return; }

    e.coals = e.coals.filter(coal => {
      if (!coal.lit && now >= coal.landAt) {
        coal.lit = true;
        coal.blowAt = Math.max(coal.blowAt, now + R.fuseMs);
        api.telegraph(coal.x, coal.y, coal.z, R.radius, Math.round(coal.blowAt - now), 'flame');
        return true;
      }
      if (!coal.lit || now < coal.blowAt) return true;
      api.explode(coal.x, coal.y + 0.3, coal.z,
        { radius: R.radius, damage: R.damage, structureDamage: R.structureDamage, style: 'flame', owner: u });
      return false;
    });
  },

  damaged(u, hit, api) {
    const e = state(u);
    if (!e.coals.length || hit.zone !== 'core' || !(hit.amount > 0) || api.partLost(u, 'core')) return;
    e.heat += hit.amount;
    if (e.heat < snuffAt(u)) return;
    e.coals.length = 0;
    e.heat = 0;
    e.cold = true;
    // The model answers this with sparks and smoke out of the hanging censer.
    api.custom(u, 'interrupt');
  },

  death(u) {
    state(u).coals.length = 0;
  },
};
