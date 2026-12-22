// What the after-action report shows, from `match.conquest.invasion.report` (server/modes/conquest/invasion/report.js).
import { isTitan } from '../../../../shared/invasion/report.js';
import { UNIT_DEFS } from '../../../../shared/invasion/units/index.js';

const count = value => Math.max(0, Math.floor(Number(value)) || 0);
const fmt = value => value.toLocaleString('en-US');
const plural = (n, one, many) => `${fmt(n)} ${n === 1 ? one : many}`;

/** Display rows of a report, or null without one. Unit types come in registry order, destroyed ones only. */
export function reportModel(report) {
  if (!report || typeof report !== 'object') return null;
  const waves = count(report.waves), survived = count(report.survived), extra = Math.max(0, survived - waves);
  const units = [];
  let hostiles = 0;
  for (const def of UNIT_DEFS) {
    const n = count(report.kills?.[def.id]);
    if (!n) continue;
    hostiles += n;
    units.push({ id: def.id, name: def.name, count: fmt(n), titan: isTitan(def) });
  }
  const best = report.best?.name ? {
    name: String(report.best.name), bot: !!report.best.bot,
    kills: plural(count(report.best.kills), 'KILL', 'KILLS'),
    titans: count(report.best.titans) ? plural(count(report.best.titans), 'TITAN', 'TITANS') : '',
    built: plural(count(report.best.built), 'STRUCTURE', 'STRUCTURES'),
  } : null;
  return {
    waves, survived, extra, wavesText: extra ? `${survived}` : `${survived} / ${waves}`,
    stats: [
      { id: 'titans', label: 'TITANS DESTROYED', value: fmt(count(report.titans)) },
      { id: 'built', label: 'STRUCTURES BUILT', value: fmt(count(report.built)) },
      { id: 'lost', label: 'STRUCTURES LOST', value: fmt(count(report.lost)) },
      { id: 'hostiles', label: 'HOSTILES DESTROYED', value: fmt(hostiles) },
    ],
    units, best,
  };
}
