// Choir cores: heavy, siege and boss units drop a glowing core when they are
// destroyed. The first living defender on foot who walks over it gets
// ammunition and the team gets supply; an unclaimed core expires.
// InvasionPolicy calls reset() per match, tick(dt) in seconds while live and
// onUnitKilled(unit, killer) once per destroyed unit. Deaths without a killer
// (a behavior's api.kill: crashes) are picked up from the unit system's dying list.
//
// Replication is `inv_fx` (drawn by public/js/invasion/fx/pickups.js):
//   ['core', id, tier, fromX, fromY, fromZ, x, y, z, msLeft]   a new core, or a lying one that moved
//   ['core_take', id, playerId, tier, mags, grenades, rockets, supply]
//   ['core_gone', id]                                          expired
//   ['cores', [[id, tier, x, y, z, msLeft], ...]]              all lying cores: keyframe for late joiners
import { DEFENDER_TEAM } from '../../../../shared/invasion/rules.js';
import { supplyDefender } from './supply.js';

export const CORE_RULES = Object.freeze({
  lifeMs: 30000,
  /** Nobody takes a core while it is still flying out of the wreck. */
  armMs: 700,
  /** Allied bots leave a fresh core to the humans this long. */
  botGraceMs: 8000,
  keyframeMs: 2000,
  /** How often a lying core checks that its floor is still there. */
  settleMs: 500,
  maxActive: 24,
  /** Pickup window: horizontal reach plus the core's radius, feet within [-below, above] of its floor. */
  reach: 1.5,
  below: 1.6,
  above: 2.4,
  /** Index = tier. */
  tiers: Object.freeze([
    null,
    Object.freeze({ radius: 0.3, mags: 3, sidearm: 2, grenades: 1, rocket: false, supply: 75 }),
    Object.freeze({ radius: 0.45, mags: 8, sidearm: 8, grenades: 3, rocket: true, supply: 200 }),
    Object.freeze({ radius: 0.75, mags: 8, sidearm: 8, grenades: 4, rocket: true, supply: 600 }),
  ]),
});

/** Core tier of a unit def: 0 none, 1 heavy, 2 siege, 3 boss. */
export function coreTier(def) {
  if (!def) return 0;
  if (def.boss) return 3;
  if (def.armor === 'siege') return 2;
  return def.armor === 'heavy' ? 1 : 0;
}

/** Where a core may come down, nearest first: under the wreck, then around it. */
const LANDING_OFFSETS = [[0, 0]];
for (const r of [1.5, 3, 5]) {
  for (let i = 0; i < 8; i++) LANDING_OFFSETS.push([Math.cos(i * Math.PI / 4) * r, Math.sin(i * Math.PI / 4) * r]);
}

const round2 = n => Math.round(n * 100) / 100;

export function createPickups(policy, rules = CORE_RULES) {
  /** id -> { id, tier, x, y, z, armedAt, botAt, expiresAt, settleAt }; y is the floor under it. */
  const cores = new Map();
  let dropped = new WeakSet();
  let nextId = 1;
  let keyframeAt = -Infinity;
  let humans = '';
  /** Clients may still draw cores: the set that empties goes out once more as an empty keyframe. */
  let drawn = false, emptyAt = -Infinity;
  function announceEmpty(now) {
    // The take or expiry event alone can be lost (background tab, hitch): the empty set repeats like a keyframe.
    if (!drawn || now - emptyAt < rules.keyframeMs) return;
    emptyAt = now;
    policy.fx.push(['cores', []]);
  }
  let clearPending = false;

  const solid = (x, y, z) => policy.engine.solidAt(Math.floor(x), Math.floor(y), Math.floor(z));

  /** Top of the first block under (x, y, z) with head room over it, or null (no floor, or y is inside a block). */
  function floorAt(x, y, z) {
    let cy = Math.floor(y);
    if (solid(x, cy, z)) return null;
    for (; cy > 0; cy--) if (solid(x, cy - 1, z)) return solid(x, cy + 1, z) ? null : cy;
    return null;
  }

  function landingFor(u) {
    const air = u.def.nav === 'air';
    const size = policy.engine.world.dimensions;
    let fallback = null;
    for (const [dx, dz] of LANDING_OFFSETS) {
      const x = u.x + dx, z = u.z + dz;
      if (size && (x < 1 || z < 1 || x > size.sx - 1 || z > size.sz - 1)) continue;
      const y = floorAt(x, u.y + (air ? 0 : 1.2), z);
      if (y === null) continue;
      const spot = { x, y, z };
      // Prefer ground a soldier can walk to over roofs, ledges and wall tops.
      if ((air || Math.abs(y - u.y) <= 3) && !policy.structures?.atCell?.(Math.floor(x), y - 1, Math.floor(z))) return spot;
      fallback ??= spot;
    }
    return fallback ?? { x: u.x, y: Math.max(1, u.y), z: u.z };
  }

  function drop(u) {
    if (!u || dropped.has(u)) return null;
    dropped.add(u);
    const tier = coreTier(u.def);
    if (!tier || policy.phase !== 'live' || ![u.x, u.y, u.z].every(Number.isFinite)) return null;
    const now = policy.now;
    const core = { id: nextId++, tier, ...landingFor(u),
      armedAt: now + rules.armMs, botAt: now + rules.botGraceMs, expiresAt: now + rules.lifeMs, settleAt: now + rules.settleMs };
    cores.set(core.id, core);
    drawn = true;
    while (cores.size > rules.maxActive) {
      const oldest = cores.keys().next().value;
      cores.delete(oldest);
      policy.fx.push(['core_gone', oldest]);
    }
    policy.fx.push(['core', core.id, tier, round2(u.x), round2(u.y + u.def.height * 0.5), round2(u.z),
      round2(core.x), round2(core.y), round2(core.z), rules.lifeMs]);
    return core;
  }

  /** A crater opened under the core, or something was built over it: move it to the new floor. */
  function settle(core, now) {
    const cy = Math.floor(core.y + 0.01);
    let y = null;
    if (solid(core.x, cy, core.z)) {
      for (let up = cy + 1; up < cy + 12 && y === null; up++) if (!solid(core.x, up, core.z)) y = up;
    } else {
      if (solid(core.x, cy - 1, core.z)) return;
      y = floorAt(core.x, core.y, core.z);
    }
    if (y === null || y === core.y) return;
    policy.fx.push(['core', core.id, core.tier, round2(core.x), round2(core.y), round2(core.z),
      round2(core.x), y, round2(core.z), Math.round(core.expiresAt - now)]);
    core.y = y;
  }

  /** The nearest defender on foot who may take this core now; humans before bots. */
  function collectorFor(core, tier, now) {
    const reach = rules.reach + tier.radius;
    let best = null, bestScore = Infinity;
    for (const p of policy.engine.entities.values()) {
      if (p.state !== 'alive' || p.vehicleId || p.npcRole || (p.bot && now < core.botAt)) continue;
      const dy = p.y - core.y;
      if (!(dy >= -rules.below && dy <= rules.above)) continue;
      const d = Math.hypot(p.x - core.x, p.z - core.z);
      if (!(d <= reach) || policy.teamFor(p) !== DEFENDER_TEAM) continue;
      const score = d + (p.bot ? 100 : 0);
      if (score < bestScore) { bestScore = score; best = p; }
    }
    return best;
  }

  /** Ammunition for the collector, one magazine and grenade at a time (each capped at the kit's issue). */
  function give(p, tier) {
    const got = { mags: 0, grenades: 0, rockets: 0 };
    for (let i = 0, steps = Math.max(tier.mags, tier.grenades, tier.sidearm); i < steps; i++) {
      const given = supplyDefender(policy, p, { mags: i < tier.mags ? 1 : 0, grenades: i < tier.grenades ? 1 : 0, gadgetRound: tier.rocket && i === 0, sidearm: i < tier.sidearm ? 1 : 0 });
      if (!given?.any) continue;
      if (given.reserve > 0) got.mags++;
      got.grenades += given.grenades;
      got.rockets += given.gadget;
    }
    return got;
  }

  return {
    get size() { return cores.size; },
    list: () => [...cores.values()],

    /** Lying cores within `reach` of `pos`, nearest first (allied bots). */
    near(pos, reach) {
      const out = [];
      for (const core of cores.values()) {
        const d = Math.hypot(core.x - pos.x, core.z - pos.z);
        if (d <= reach) out.push({ core, d });
      }
      return out.sort((a, b) => a.d - b.d).map(row => row.core);
    },

    /** Take a lying core away without giving it to anybody (extras/bestiary). Returns it, or null. */
    steal(id) {
      const core = cores.get(id);
      if (!core) return null;
      cores.delete(id);
      policy.fx.push(['core_gone', id]);
      return core;
    },

    reset() {
      // The policy empties its fx queue after reset(): the clearing keyframe goes out on the next tick.
      if (cores.size) clearPending = true;
      cores.clear();
      dropped = new WeakSet();
      keyframeAt = -Infinity;
      humans = '';
    },

    tick(_dt) {
      const now = policy.now;
      if (clearPending) {
        clearPending = false;
        policy.fx.push(['cores', []]);
      }
      for (const d of policy.units?.dying ?? []) if (!dropped.has(d.u)) drop(d.u);
      if (!cores.size) return announceEmpty(now);
      for (const core of cores.values()) {
        if (now >= core.expiresAt) {
          cores.delete(core.id);
          policy.fx.push(['core_gone', core.id]);
          continue;
        }
        if (now >= core.settleAt) {
          core.settleAt = now + rules.settleMs;
          settle(core, now);
        }
        if (now < core.armedAt) continue;
        const tier = rules.tiers[core.tier];
        const p = collectorFor(core, tier, now);
        if (!p) continue;
        cores.delete(core.id);
        const got = give(p, tier);
        const supply = policy.economy.income(tier.supply * (policy.terms?.corePay ?? 1));
        policy.fx.push(['core_take', core.id, String(p.id), core.tier, got.mags, got.grenades, got.rockets, supply]);
      }
      if (!cores.size) return announceEmpty(now);
      // Events are not replayed to a late joiner: repeat the whole set, at once when a human arrives.
      const ids = policy.humanIds?.().join(',') ?? '';
      if (ids === humans && now - keyframeAt < rules.keyframeMs) return;
      humans = ids;
      keyframeAt = now;
      policy.fx.push(['cores', [...cores.values()].map(c => [c.id, c.tier, round2(c.x), round2(c.y), round2(c.z), Math.round(c.expiresAt - now)])]);
    },

    onUnitKilled(unit, _killer) {
      drop(unit);
    },
  };
}
