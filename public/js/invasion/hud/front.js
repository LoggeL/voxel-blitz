/**
 * Where the Choir comes from, for the lines panel (./index.js) and the minimap's compass (ui/conquest-hud.js).
 * Pure, and light enough for the Conquest HUD to import: the values are match.conquest.invasion.
 */

/** The Choir's three entries by the compass: the centre lane runs due east. */
export const SIDES = Object.freeze([
  Object.freeze({ side: 'north', letter: 'N', word: 'NORTH' }),
  Object.freeze({ side: 'center', letter: 'E', word: 'EAST' }),
  Object.freeze({ side: 'south', letter: 'S', word: 'SOUTH' }),
]);
export const sideWord = side => SIDES.find(s => s.side === side)?.word ?? String(side || 'EAST').toUpperCase();

/** The sides a push really uses: the planned ones that are open, or (as the director does) any open one. */
export function openSides(planned, closed) {
  const shut = new Set(closed);
  const sides = (planned || []).filter(side => !shut.has(side));
  return sides.length || !(planned || []).length ? sides : SIDES.map(s => s.side).filter(side => !shut.has(side));
}

/**
 * Where the Choir comes from, for the lines panel and the minimap's compass: the running push (or the
 * first one of the next wave) and the entries a fabricator keeps shut. `rows` are N, E, S with
 * `state` push | closed | quiet; null when there is nothing to say.
 */
export function frontModel(state) {
  if (!state || state.phase === 'victory' || state.phase === 'defeat') return null;
  const assault = state.phase === 'assault', info = assault ? state.push : state.next;
  const closed = new Map((Array.isArray(state.closed) ? state.closed : []).map(c => [c.side, c.through | 0]));
  const using = new Set(openSides(info?.sides, [...closed.keys()]));
  if (!using.size && !closed.size) return null;
  const rows = SIDES.map(s => ({ ...s, state: closed.has(s.side) ? 'closed' : using.has(s.side) ? 'push' : 'quiet', through: closed.get(s.side) ?? 0 }));
  const list = rows.filter(r => r.state === 'push').map(r => r.word).join(' + ');
  const waves = state.x?.encore?.on ? 0 : state.waves | 0;
  return {
    rows,
    title: assault ? (info?.of > 1 ? `PUSH ${info.n}/${info.of}` : 'PUSH') : 'FIRST PUSH',
    text: list ? `FROM ${list}` : '',
    closed: rows.filter(r => r.state === 'closed')
      .map(r => `${r.word} CLOSED THROUGH WAVE ${waves > 0 ? Math.min(waves, r.through) : r.through}`).join(' · '),
  };
}
