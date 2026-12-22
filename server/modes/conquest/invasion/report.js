// After-action counters of one Invasion match: waves survived, units destroyed per type, structures
// built and lost, and the best player. It listens behind the policy's own hooks and adds
// `match.conquest.invasion.report` to the snapshot on the result screen only:
//   { survived, waves, kills: { <unit id>: n }, titans, built, lost,
//     best: null | { name, bot, kills, titans, built },
//     overkill?: the best trick and rank of the style meter (extras/overkill/), when anybody had one }
import { INVASION_RULES } from '../../../../shared/invasion/rules.js';
import { isTitan } from '../../../../shared/invasion/report.js';

export function createReport(policy) {
  let kills = {}, players = new Map(), survived = 0, titans = 0, built = 0, lost = 0, frozen = null;

  const reset = () => {
    kills = {}; players = new Map(); survived = titans = built = lost = 0; frozen = null;
  };

  /** The tally of the soldier behind `who` (entity or id), or null for units and nobody. */
  const soldier = (who) => {
    if (who == null || who.unitBody) return null;
    const id = String(who.id ?? who);
    let row = players.get(id);
    const entity = policy._entities?.get(id);
    if (!row) {
      if (!entity || entity.npcRole || entity.unitBody) return null;
      players.set(id, row = { id, name: id, bot: !!entity.bot, kills: 0, titans: 0, built: 0 });
    }
    // Kept by value: the best player may have left by the time the match ends.
    if (entity?.name) row.name = String(entity.name);
    return row;
  };

  // Humans before bots; most units destroyed, then titans, then structures built.
  const best = () => {
    const active = [...players.values()].filter((p) => p.kills > 0 || p.built > 0);
    active.sort((a, b) => a.bot - b.bot || b.kills - a.kills || b.titans - a.titans || b.built - a.built || (a.id < b.id ? -1 : 1));
    const p = active[0];
    return p ? { name: p.name, bot: p.bot, kills: p.kills, titans: p.titans, built: p.built } : null;
  };

  const snapshot = () => {
    if (frozen) return frozen;
    const overkill = policy.extras?.get?.('overkill')?.report?.();
    return frozen = { survived, waves: INVASION_RULES.waves, kills: { ...kills }, titans, built, lost, best: best(), ...(overkill ? { overkill } : {}) };
  };

  // Every unit that dies loudly counts, crashes included; silent removals (wave skips, resets) do not.
  const baseDead = policy.onUnitDead?.bind(policy);
  policy.onUnitDead = (u, info) => {
    baseDead?.(u, info);
    if (info?.silent || policy.phase !== 'live') return;
    kills[u.def.id] = (kills[u.def.id] || 0) + 1;
    const titan = isTitan(u.def);
    if (titan) titans++;
    const row = soldier(info?.killer ?? u.lastHit?.attacker ?? null);
    if (!row) return;
    row.kills++;
    if (titan) row.titans++;
  };

  const baseCleared = policy._onWaveCleared.bind(policy);
  policy._onWaveCleared = () => {
    survived = Math.max(survived, policy.waves.wave);
    baseCleared();
  };

  const structures = policy.structures, place = structures.place.bind(structures);
  structures.place = (kind, cell, facing, by = null, opts) => {
    const result = place(kind, cell, facing, by, opts);
    // Map presets have no builder.
    if (result.ok && by != null && policy.phase === 'live') {
      built++;
      const row = soldier(by);
      if (row) row.built++;
    }
    return result;
  };

  // Collapses only: selling and spent mines go through remove().
  const baseLost = policy.onStructureLost?.bind(policy);
  policy.onStructureLost = (s, source) => {
    baseLost?.(s, source);
    if (s.by != null && policy.phase === 'live') lost++;
  };

  const baseReset = policy._resetInvasion.bind(policy);
  policy._resetInvasion = () => { baseReset(); reset(); };

  const baseExtras = policy._conquestExtras.bind(policy);
  policy._conquestExtras = () => {
    const out = baseExtras();
    if (policy.phase === 'post' && out?.invasion) out.invasion.report = snapshot();
    return out;
  };

  return { reset, snapshot };
}
