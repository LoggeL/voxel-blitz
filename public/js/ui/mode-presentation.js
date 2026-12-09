import { GUN_GAME_WEAPON_ORDER } from '../../../shared/modes.js';

export const MODE_TITLES = Object.freeze({
  conquest: 'CONQUEST',
  ttt: 'TROUBLE IN TERRORIST TOWN',
  chaos: 'CHAOS LAB',
  duel: '1V1 DUEL', bastion: 'BASTION',
  fun: 'FREE FOR ALL', tdm: 'TEAM DEATHMATCH', snd: 'SEARCH & DESTROY',
  gungame: 'GUN GAME', training: 'PRACTICE RANGE',
  titanfall: 'ATTRITION',
});

export function gunLevel(player) {
  return Math.min(GUN_GAME_WEAPON_ORDER.length, Math.max(1, (player?.score | 0) + 1));
}

export function rankPlayers(players, mode) {
  // TTT order must not reveal who has killed or who died unseen.
  if (mode === 'ttt') return [...players].sort((a, b) =>
    String(a.name ?? '').localeCompare(String(b.name ?? '')) || String(a.id).localeCompare(String(b.id)));
  return [...players].sort((a, b) =>
    (mode === 'gungame' || mode === 'conquest' || mode === 'titanfall' ? (b.score | 0) - (a.score | 0) : 0)
    || (b.kills | 0) - (a.kills | 0)
    || (a.deaths | 0) - (b.deaths | 0)
    || String(a.id).localeCompare(String(b.id)));
}

/** Modes ranked by one player's own score: the touch match header names the leader. */
const SOLO_RACE_MODES = new Set(['fun', 'chaos', 'gungame']);

/** The leader of a free-for-all race from the same ranking as the scoreboard; null until somebody has scored. */
export function matchLeader(players, mode, selfId) {
  if (!SOLO_RACE_MODES.has(mode)) return null;
  const top = rankPlayers(players, mode)[0];
  if (!top || !(mode === 'gungame' ? gunLevel(top) > 1 : (top.kills | 0) > 0)) return null;
  return {
    self: String(top.id) === String(selfId),
    name: String(top.name || 'PLAYER'),
    score: mode === 'gungame' ? `${gunLevel(top)}/${GUN_GAME_WEAPON_ORDER.length}` : String(top.kills | 0),
  };
}
