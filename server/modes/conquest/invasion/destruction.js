// Large-scale destruction of an Invasion match, for both sides. Heavy blasts dig craters, open walls and throw
// rubble clear (destruction/craters.js); map buildings that lose their footing fall, towers toward the side that
// was cut (buildings.js); big hulls flatten scenery and drive through masonry (trample.js); whatever falls is a
// weapon (falling.js); rubble slows light units (debris.js); titans leave a climbable heap (heaps.js).
// InvasionPolicy calls reset() per match and tick(dt) in seconds while the match is live.
// Extra inv_fx kinds: ['crater', x, y, z, radius], ['crush', x, y, z, 0 leaf|1 wood|2 stone],
// ['ram', x, y, z, dirX100, dirZ100, blocks], ['topple', x, y, z, dirX, dirZ, height, width],
// ['wallfall', id, x, y, z, dirX, dirZ, height, width, byChoir], ['collapse', x, y, z, size],
// ['rubble', x, ground, z, radius, height, buildMs].
import { mulberry32 } from '../../../../shared/noise.js';
import { BUILDING_RULES, createBuildings } from './destruction/buildings.js';
import { CRATER_RULES, craterFor, createCraters } from './destruction/craters.js';
import { createDebris } from './destruction/debris.js';
import { createFalling } from './destruction/falling.js';
import { RUBBLE_RULES, createRubble } from './destruction/heaps.js';
import { SOFT_BLAST, clamp, solid } from './destruction/materials.js';
import { TRAMPLE_RULES, createTrample } from './destruction/trample.js';

export { RUBBLE_RULES, craterFor };
export const DESTRUCTION_RULES = Object.freeze({
  /** Voxel writes per tick, over all of this module's work (one crater may finish past it). */
  editsPerTick: 260,
  crater: CRATER_RULES, trample: TRAMPLE_RULES, building: BUILDING_RULES,
  wreck: Object.freeze({ minRadius: 0.75, minHeight: 2.6 }),
  boss: Object.freeze({ chain: 7, everyMs: 550, radius: 2.6, finalAtMs: 4400, finalRadius: 7 }),
});
const RULES = DESTRUCTION_RULES;

/** True for units that crush scenery and leave a wreck. */
export function isLargeUnit(def) {
  return !!def && (def.boss === true || def.radius >= RULES.wreck.minRadius || def.height >= RULES.wreck.minHeight);
}

export function createDestruction(policy) {
  const engine = policy.engine;
  let random = mulberry32(0x0dec0de);

  /** What the parts share: world access, the edit budget and credit for what an edit brings down. */
  const site = {
    policy, engine, budget: 0,
    stats: { craters: 0, edits: 0, trees: 0, crushed: 0, collapses: 0, roofs: 0, rammed: 0, crushedUnits: 0 },
    rand: () => random(),
    block: (x, y, z) => engine.world.getBlock(x, y, z),
    templateBlock: (x, y, z) => (engine.world.templateBlock ? engine.world.templateBlock(x, y, z) : engine.world.getBlock(x, y, z)),
    owned: (x, y, z) => !!policy.structures?.atCell(x, y, z),
    fx: row => { policy.fx.push(row); },
    edit(x, y, z, id) {
      if (engine.world.setBlock(x, y, z, id) === false) return false;
      engine.pushBlockDelta(x, y, z, id);
      site.budget--;
      site.stats.edits++;
      return true;
    },
    /** Run `work` with every support loss it causes credited to `by`. */
    as(by, work) {
      const sim = engine.structure, before = sim?.cause ?? null;
      if (by == null || !sim?.attribute) return work();
      sim.attribute(by);
      try { return work(); } finally { sim.attribute(before); }
    },
  };
  const { block, stats } = site;
  site.heaps = createRubble(policy, site);
  site.debris = createDebris(site);
  site.craters = createCraters(site);
  site.buildings = createBuildings(site);
  site.falling = createFalling(site);
  site.trample = createTrample(site);
  const { heaps, debris, craters, buildings, falling, trample } = site;

  function onBlast(origin, blast) {
    if (policy.phase !== 'live' || !blast || blast.bullet || SOFT_BLAST.test(String(blast.key ?? ''))) return;
    if (!Array.isArray(origin) || !origin.every(Number.isFinite)) return;
    const by = blast.ownerId == null ? null : String(blast.ownerId), [x, y, z] = origin;
    falling.note(origin, blast);
    if (blast.radius >= CRATER_RULES.rubble.minBlast) craters.sweep(x, y, z, blast.radius);
    const size = craterFor(blast.radius);
    if (!size) return;
    if (blast.key === 'choir_mortar' || blast.key === 'choir_howitzer') buildings.dropRoof(x, y, z, by);
    craters.queue(x, y, z, size.radius, size.depth, { by, key: String(blast.key ?? '') });
    buildings.queue(x, y, z, blast.radius * 0.6, by);
  }

  function onUnitDead(u, info) {
    if (info?.silent || policy.phase !== 'live' || u.def.ownWreck || !isLargeUnit(u.def)) return;
    let ground = null;
    // `lean.drop`: a body that knelt has its origin that far under the ground it stands on.
    for (let y = Math.floor(u.y + (u.lean?.drop ?? 0) + 1), x = Math.floor(u.x), z = Math.floor(u.z); y > 0; y--) {
      if (solid(block(x, y - 1, z))) { ground = y; break; }
    }
    if (ground === null) return;
    const now = engine.now, def = u.def, by = info?.killer?.id ?? null;
    if (def.boss) {
      // A boss that leaves a heap has to be done digging before the heap covers the ground.
      const b = RULES.boss, early = heaps.leaves(def);
      for (let i = 0; i < b.chain; i++) {
        const a = random() * Math.PI * 2, d = def.radius * (0.5 + random() * 1.3);
        craters.queue(u.x + Math.cos(a) * d, ground + 0.5, u.z + Math.sin(a) * d, b.radius, 1, { at: now + (early ? 100 + i * 150 : 300 + i * b.everyMs), merge: false, by });
      }
      craters.queue(u.x, ground + 0.5, u.z, b.finalRadius, CRATER_RULES.maxDepth, { at: now + (early ? 1250 : b.finalAtMs), merge: false, by });
      heaps.add(u, ground, now);
    } else {
      // Flyers dig in where and when they come down.
      const fallMs = def.nav === 'air' ? Math.sqrt(2 * Math.max(0, u.y - ground) / 24) * 1000 : 0;
      craters.queue(u.x, ground + 0.5, u.z, clamp(def.radius * 1.1 + def.height * 0.25, 1.7, 5.5), def.radius >= 1.8 ? 2 : 1, { at: now + fallMs, merge: false, by });
      heaps.add(u, ground, now);
    }
    buildings.queue(u.x, ground, u.z, def.radius + 2, by);
  }

  // The finale's last wrecks are still piling up when the result screen stops the live tick.
  const baseBefore = policy.beforeTick?.bind(policy);
  policy.beforeTick = (...args) => {
    if (policy.phase === 'post' && heaps.busy && engine.world) heaps.tick(engine.now);
    return baseBefore?.(...args);
  };

  // The policy's own hooks stay in charge; destruction listens behind them.
  const baseBlast = policy.onBlast?.bind(policy);
  policy.onBlast = (origin, blast) => { baseBlast?.(origin, blast); onBlast(origin, blast); };
  const baseDead = policy.onUnitDead?.bind(policy);
  policy.onUnitDead = (u, info) => { baseDead?.(u, info); onUnitDead(u, info); };
  /** server/sim/structure.js asks this for the damage of a falling chunk. */
  policy.fallingMasonry = (chunk, victim, damage, killer) => falling.hit(chunk, victim, damage, killer);
  // Rubble costs the flow fields time, too.
  if (policy.units?.nav) {
    Object.assign(policy.units.nav.deps, {
      loose: debris.loose, journal: () => engine.blockJournal,
      size: () => engine.world?.dimensions ?? null,
    });
  }

  return {
    stats,
    rubble: heaps,
    debris,
    wallFall: falling.wallFall,
    /** A block of a wreck heap or of loose rubble: in the way, and nothing anybody built. */
    isRubble: (x, y, z) => (heaps.has(x, y, z) && solid(block(x, y, z))) || debris.loose(x, y, z),
    reset() {
      random = mulberry32(0x0dec0de);
      for (const part of [heaps, debris, craters, buildings, falling, trample]) part.reset();
      for (const key of Object.keys(stats)) stats[key] = 0;
    },
    tick(dt) {
      if (!engine?.world) return;
      const now = engine.now;
      site.budget = RULES.editsPerTick;
      craters.tick(now, dt);
      heaps.tick(now);
      trample.tick(now);
      debris.tick();
      falling.tick(now);
      buildings.tick(now);
    },
  };
}
