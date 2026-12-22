// Ascended (elite) units: the generic part. What one unit type does differently lives in ./<id>.js
// (see README.md). A unit ascends when spawned with { elite: true }: the wave director rolls that for its
// spawns (shared/invasion/rules.js eliteChance). Without opts.elite, ELITE_RULES.chance (0) or
// `system.eliteChance = def => 0..1` decide.
import { HOOKS } from './index.js';

export const ELITE_RULES = {
  chance: 0,
  scale: 1.3,   // model, hit zones, radius, height
  hp: 1.8,      // body and part health, on top of the difficulty
  damage: 1.3,  // everything the unit deals through its api
};

/** `{scale, hp, damage}` of a unit about to spawn, or null for an ordinary one. opts.elite: true | false | {scale, hp, damage}. */
export function eliteFor(system, def, opts) {
  let want = opts.elite;
  if (want === undefined || want === null) {
    const chance = system.eliteChance ? system.eliteChance(def) : ELITE_RULES.chance;
    // No draw from the seeded stream while elites are off.
    want = chance > 0 && system.rand() < chance;
  }
  if (!want) return null;
  const own = HOOKS[def.id] ?? {}, over = typeof want === 'object' ? want : {};
  const pick = key => over[key] ?? own[key] ?? ELITE_RULES[key];
  // The wire carries the scale in percent (at most 2.55x): both sides use the rounded value.
  return { scale: Math.max(1.01, mouldScale(pick('scale'))), hp: pick('hp'), damage: pick('damage') };
}

/** A unit's scale as the wire carries it. */
export const mouldScale = scale => Math.min(2.55, Math.max(0.3, Math.round(scale * 100) / 100));

export function callElite(system, u, hook, ...args) {
  const fn = HOOKS[u.type]?.[hook];
  if (typeof fn !== 'function') return undefined;
  try { return fn.call(HOOKS[u.type], ...args); } catch (error) {
    system.errors++;
    system.lastError = error;
    if (system.errors <= 5) console.error(`[invasion] elite ${u.type}.${hook}:`, error);
    return undefined;
  }
}

/** The behavior api as one ascended or resized unit sees it: its damage is multiplied, its model-space points are scaled. */
export function eliteApi(api, u) {
  const k = u.power, s = u.scale;
  const hot = v => (Number.isFinite(v) ? v * k : v);
  const own = who => who === u || who === u.body;
  const e = Object.create(api);
  Object.assign(e, {
    base: api,
    localToWorld: (o, p) => api.localToWorld(o, own(o) ? [p[0] * s, p[1] * s, p[2] * s] : p),
    hitscan: (o, q) => api.hitscan(o, own(o) ? { ...q, damage: hot(q.damage ?? 10) } : q),
    lob(o, q) {
      if (!own(o)) return api.lob(o, q);
      const damage = q.damage ?? 60;
      return api.lob(o, { ...q, damage: hot(damage), structureDamage: hot(q.structureDamage ?? damage * 4) });
    },
    missile(o, q) {
      if (!own(o)) return api.missile(o, q);
      const damage = q.damage ?? 70;
      return api.missile(o, { ...q, damage: hot(damage), structureDamage: hot(q.structureDamage ?? damage * 3) });
    },
    strike(o, q) {
      if (!own(o)) return api.strike(o, q);
      const damage = q.damage ?? 80;
      return api.strike(o, { ...q, damage: hot(damage), structureDamage: hot(q.structureDamage ?? damage * 4) });
    },
    explode: (x, y, z, q = {}) => api.explode(x, y, z, q.owner == null || own(q.owner)
      ? { ...q, damage: hot(q.damage ?? 60), structureDamage: hot(q.structureDamage ?? 0) } : q),
    melee: (o, t, q = {}) => api.melee(o, t, own(o) ? { ...q, damage: hot(q.damage ?? 30) } : q),
    stomp(o, q = {}) {
      if (!own(o)) return api.stomp(o, q);
      const damage = q.damage ?? 60;
      return api.stomp(o, { ...q, damage: hot(damage), vehicleDamage: hot(q.vehicleDamage ?? damage * 2), structureDamage: hot(q.structureDamage ?? 0) });
    },
    charge(o, q) {
      if (!own(o)) return api.charge(o, q);
      const damage = q.damage ?? 90, onEnd = q.onEnd;
      return api.charge(o, { ...q, damage: hot(damage), vehicleDamage: hot(q.vehicleDamage ?? damage * 3),
        structureDamage: hot(q.structureDamage ?? 2000), onEnd: onEnd ? unit => onEnd(unit, e) : null });
    },
    crash: (o, q = {}) => api.crash(o, own(o) ? { ...q, damage: hot(q.damage ?? 100), structureDamage: hot(q.structureDamage ?? 600) } : q),
    crush: (o, dt, q = {}) => api.crush(o, dt, own(o) ? { ...q, structureDps: hot(q.structureDps ?? o.def.wallDps) } : q),
    damageVehicle: (o, t, amount, q) => api.damageVehicle(o, t, own(o) ? hot(amount) : amount, q),
    damageStructure: (t, amount, o) => api.damageStructure(t, own(o) ? hot(amount) : amount, o),
  });
  return e;
}
