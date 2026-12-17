// ASCENDED ARK: BACKDRAFT. Its furnaces answer fire with fire. A furnace that has taken enough
// punishment marks the spot its last attacker stands on and sights it with a stream of embers from
// its nozzle; when the ring is full it vents a jet of flame there. Hooks: ./README.md
//
// The tell: a flame ring on the ground for 1.5 s and embers running from that furnace into it.
// The counters: step out of the ring, get something solid between nozzle and ring, or take the
// furnace (or stagger the ARK) before the ring is full.
import { UNIT_STATE } from '../../../../../../shared/invasion/wire.js';

export const BACKDRAFT = Object.freeze({
  /** Share of a furnace's full health it has to lose to make it vent. */
  heat: 0.12,
  tellMs: 1500,
  cooldownMs: 4500,
  sightEveryMs: 250,
  range: 75,
  radius: 4.5,
  damage: 42,
  structureDamage: 300,
  /** Unscaled model space. */
  nozzles: Object.freeze({ engineL: Object.freeze([-3.07, 2.1, 4.0]), engineR: Object.freeze([3.07, 2.1, 4.0]) }),
});

const ENGINES = Object.freeze(['engineL', 'engineR']);
const round2 = n => Math.round(n * 100) / 100;

/** Where the jet from `from` ends: `to`, or just short of the first solid block in between. */
function impact(api, from, to) {
  const d = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
  const n = Math.ceil(d / 0.35);
  let last = from;
  for (let i = 1; i <= n; i++) {
    const p = from.map((v, k) => v + (to[k] - v) * i / n);
    if (api.solid(p[0], p[1], p[2])) return last;
    last = p;
  }
  return to;
}

function jet(u, api, from, to) {
  api.fx('shot', u.n, round2(from[0]), round2(from[1]), round2(from[2]), round2(to[0]), round2(to[1]), round2(to[2]), 'flame');
}

/** Whoever last hurt this furnace if they are still around, else the nearest defender. */
function victim(u, api, by) {
  if (by?.state === 'alive' && Math.hypot(by.x - u.x, by.z - u.z) <= BACKDRAFT.range) return by;
  return api.findEnemy(u, { range: BACKDRAFT.range, los: false });
}

export default {
  spawn(u) {
    u.data.backdraft = { heat: { engineL: 0, engineR: 0 }, by: {}, readyAt: 0, vent: null };
  },

  step(u, api) {
    const b = u.data.backdraft;
    if (!b) return;
    const now = api.now, c = BACKDRAFT;
    if (u.motion?.kind === 'crash' || u.state === UNIT_STATE.DYING) { b.vent = null; return; }

    const v = b.vent;
    if (v) {
      // A dead furnace or a staggered ARK lets the charge fizzle.
      if (api.partLost(u, v.zone) || u.state === UNIT_STATE.STAGGER) {
        b.vent = null;
        b.readyAt = now + c.cooldownMs;
        return;
      }
      const from = api.localToWorld(u, c.nozzles[v.zone]);
      if (now < v.at) {
        if (now >= v.sightAt) {
          v.sightAt = now + c.sightEveryMs;
          jet(u, api, from, impact(api, from, v.to));
        }
        return;
      }
      const at = impact(api, from, v.to);
      b.vent = null;
      b.readyAt = now + c.cooldownMs;
      jet(u, api, from, at);
      api.explode(at[0], at[1], at[2], { radius: c.radius, damage: c.damage, structureDamage: c.structureDamage, style: 'flame', owner: u });
      return;
    }

    if (now < b.readyAt || u.state === UNIT_STATE.STAGGER) return;
    for (const zone of ENGINES) {
      const def = u.hpZones.find(z => z.id === zone);
      if (!def || api.partLost(u, zone) || b.heat[zone] < c.heat * def.hp * (u.hpScale ?? 1)) continue;
      const t = victim(u, api, b.by[zone]);
      if (!t) continue;
      b.heat[zone] = 0;
      b.vent = { zone, at: now + c.tellMs, sightAt: now, to: [t.x, t.y + 0.4, t.z] };
      api.telegraph(t.x, t.y, t.z, c.radius, c.tellMs, 'flame');
      return;
    }
  },

  damaged(u, hit, api) {
    const b = u.data.backdraft;
    if (!b || !ENGINES.includes(hit.zone) || !(hit.amount > 0) || api.partLost(u, hit.zone)) return;
    if (!hit.attacker || hit.attacker.unitBody) return;
    b.heat[hit.zone] += hit.amount;
    b.by[hit.zone] = hit.attacker;
  },
};
