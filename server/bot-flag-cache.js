// Conquest bots restocking (docs/conquest.md "Infantry supply"): the flag
// supply caches (server/modes/conquest/flag-caches.js) and the friendly supply
// crates (server/modes/conquest/supply-crates.js). A bot on foot that runs low
// (primary reserve under FLAG_CACHE_RULES.botReserveShare of its issue, or no
// bandage left under botBandageHp) walks to a supply source: low on ammo to a
// friendly ammo crate within CRATE_RANGE, else to the cache of the nearest flag
// its side holds within botRange; for the bandage alone to a friendly medical
// crate within CRATE_RANGE first. A run does not start under a squad all-in
// order or in a zone the bot's side is taking. The bot stays until it is topped
// up (at the latest STAY_MS after it arrived); the cache going quiet (the flag
// contested or lost) or the crate gone ends the run.
import { FLAG_CACHE_RULES, inFlagCacheReach } from '../shared/flag-cache.js';
import { inCrateReach } from '../shared/supply-crates.js';
import { KIT_IDS } from '../shared/conquest-contract.js';
import { kitLoadout, normalizeKit, normalizeVariant } from '../shared/conquest-kits.js';

/** Topped up again: the run ends once the reserve is back over this share. */
const FULL_SHARE = 0.9;
/** ms a run may take to arrive (walk up to botRange). */
const RUN_MS = 45000;
/** ms at the supply once there (a pay tick every 3 s, one magazine each). */
const STAY_MS = 20000;
/** m: a friendly crate this close comes before any flag cache. */
const CRATE_RANGE = 40;
/** m: the walk ends this close to the cache or crate (well inside its reach). */
const ARRIVE = 1.5;

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// Gadget choice does not affect the primary. Keep just its slot and reserve cap
// from the shared kit definition, never an individual bot's inventory.
const primaryIssues = new Map(KIT_IDS.map(kit => [kit, new Map()]));
function primaryIssue(kit, variant) {
  const issues = primaryIssues.get(kit);
  if (!issues.has(variant)) {
    const { weapon: slot, reserve } = kitLoadout(kit, variant);
    issues.set(variant, { slot, cap: reserve[slot] || 0 });
  }
  return issues.get(variant);
}

/** Primary reserve share 0..1 of the bot's issue, and its bandages, from its authoritative inventory. */
export function botSupplyState(p, loadout) {
  if (!loadout?.kit) return null;
  const { slot, cap } = primaryIssue(normalizeKit(loadout.kit), normalizeVariant(loadout.variant));
  const reserve = Math.max(0, Number(p.reserve?.[slot]) || 0);
  return { share: cap > 0 ? reserve / cap : 1, bandages: Math.max(0, Math.trunc(Number(p.medkit?.remaining) || 0)), hp: p.hp };
}

/** The nearest friendly crate of `kind` (the one of a run: `crateId`) within CRATE_RANGE, or null. */
function nearestCrate(crates, p, team, kind, crateId = null) {
  let best = null, bestD = CRATE_RANGE;
  for (const crate of crates?.crates.values() ?? []) {
    if (crate.team !== team || crate.kind !== kind || (crateId != null && crate.id !== crateId)) continue;
    const d = flat(crate, p);
    if (d <= bestD && Math.abs(crate.y - p.y) <= 4) { best = crate; bestD = d; }
  }
  return best;
}

/**
 * The restock run goal of bot `p` on `team` (a commander goal), or null.
 * `runs` is the commander's Map of live runs (id -> {flagId | crateId, until}).
 */
export function flagCacheGoal(commander, p, team, { order = null, runs, now }) {
  const policy = commander.game.mode?.policy, caches = policy?.flagCaches;
  if (!caches || p.vehicleId || !runs) return null;
  const id = String(p.id), R = FLAG_CACHE_RULES;
  const state = botSupplyState(p, policy.roles?.loadoutOf?.(p));
  if (!state) return null;
  const needBandage = state.bandages === 0 && state.hp < R.botBandageHp;
  let run = runs.get(id);
  // A medical crate owes the bandage, an ammo crate the ammo, a flag cache both.
  const topped = run && (run.kind === 'medcrate' ? !needBandage
    : state.share >= FULL_SHARE && (run.kind === 'ammocrate' || !needBandage));
  if (run && (now > run.until || topped)) { runs.delete(id); run = null; }
  const needAmmo = state.share < (run ? FULL_SHARE : R.botReserveShare);
  if (!run) {
    if (!needAmmo && !needBandage) return null;
    // Something urgent comes first: an all-in order, or a zone the bot's side is taking.
    if (order?.allIn) return null;
    if (policy.capture.flags.some(f => f.owner !== team && flat(f, p) <= f.radius * 0.85 && Math.abs(p.y - f.y) <= 8)) return null;
  }
  const goalAt = (target, at, lookYaw) => {
    const point = commander.walkablePoint?.({ x: at.x, y: at.y, z: at.z }) ?? { x: at.x, y: at.y, z: at.z };
    return { kind: 'capture', target, interact: false, stance: 'defend', role: 'supply', point, arrive: ARRIVE, lookYaw };
  };
  // From the moment it is served the run has STAY_MS to fill up, however long the walk took.
  const served = there => { if (there && !run.served) { run.served = true; run.until = now + STAY_MS; } };
  const toCrate = crate => {
    if (!run) runs.set(id, run = { crateId: crate.id, kind: crate.kind, until: now + RUN_MS });
    served(inCrateReach(crate, p));
    return goalAt({ x: crate.x, y: crate.y, z: crate.z }, crate);
  };
  const toCache = () => {
    let best = null;
    for (const flag of policy.capture.flags) {
      if (!flag.cache || caches.servingTeam(flag) !== team || (run && run.flagId !== flag.id)) continue;
      const d = flat(flag.cache, p);
      if (d <= R.botRange && (!best || d < best.d)) best = { flag, d };
    }
    if (!best) return null;
    const { flag } = best, c = flag.cache;
    if (!run) runs.set(id, run = { flagId: flag.id, until: now + RUN_MS });
    served(inFlagCacheReach(c, p));
    const target = { id: flag.id, x: flag.x, y: flag.y, z: flag.z, radius: flag.radius, owner: flag.owner, state: flag.state };
    return goalAt(target, c, Math.atan2(-(c.x - flag.x), -(c.z - flag.z)));
  };

  let goal = null;
  if (run?.crateId != null) {
    const crate = nearestCrate(policy.supplyCrates, p, team, run.kind, run.crateId);
    goal = crate && toCrate(crate);
  } else if (run) goal = toCache();
  else {
    // Ammo first (an ammo crate close by, else a flag cache, which hands bandages back too);
    // a medical crate for the bandage alone, or when no ammo is to be had.
    const ammoCrate = needAmmo && nearestCrate(policy.supplyCrates, p, team, 'ammocrate');
    const medCrate = needBandage && nearestCrate(policy.supplyCrates, p, team, 'medcrate');
    goal = ammoCrate ? toCrate(ammoCrate)
      : (needAmmo ? toCache() : null) ?? (medCrate ? toCrate(medCrate) : needAmmo ? null : toCache());
  }
  if (!goal) runs.delete(id);
  return goal;
}
