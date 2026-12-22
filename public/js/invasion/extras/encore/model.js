// What the vote panel shows (pure, tested by tools/invasion/x-encore-test.mjs): the three doctrine cards of the
// first build phase and GO HOME or ENCORE after wave 12, out of `match.conquest.invasion.x.encore`.
import { DOCTRINES, NO_DOCTRINE, encoreOf, recordKey, recordLabel } from '../../../../../shared/invasion/extras/encore.js';

/**
 * The key of every place on the panel: the cards from left to right, then the plain answer. Whoever walks with the
 * arrows votes with the block above them (on small keyboards the same arrows with fn), or a step would be a vote.
 */
const ARROWS = Object.freeze([['\u2190', 'ArrowLeft'], ['\u2193', 'ArrowDown'], ['\u2192', 'ArrowRight'], ['\u2191', 'ArrowUp']]);
const BLOCK = Object.freeze([['HOME', 'Home'], ['PG DN', 'PageDown'], ['END', 'End'], ['PG UP', 'PageUp']]);
export const voteKeys = bindings => (Object.entries(bindings ?? {}).some(([action, codes]) => !action.startsWith('spectate') && codes.some(code => code.startsWith('Arrow'))) ? BLOCK : ARROWS)
  .map(([key, code]) => ({ key, code }));

const rowsOf = players => (players instanceof Map ? [...players.values()] : Array.isArray(players) ? players : []);
const isHuman = p => p && p.id != null && p.bot !== true && !p.npcRole && !String(p.id).startsWith('bot');

/**
 * { id, kind, title, sub, seconds, urgent, cards, none, mine, given, of }, or null without a vote.
 * A card is { option, index, key, code, name, up, down, votes, who, mine }; `none` is the answer that keeps the game as it is.
 */
export function voteModel(state, { selfId = null, players = null, nowMs = null, bindings = null } = {}) {
  const vote = encoreOf(state)?.vote;
  if (!vote || !Array.isArray(vote.options)) return null;
  const keys = voteKeys(bindings);
  const people = rowsOf(players).filter(isHuman), votes = Array.isArray(vote.votes) ? vote.votes : [];
  const nameOf = id => (String(id) === String(selfId) ? 'YOU' : String(people.find(p => String(p.id) === String(id))?.name ?? 'SOMEBODY').toUpperCase());
  const answer = (option, extra) => {
    const index = vote.options.indexOf(option), given = votes.filter(row => row[1] === index);
    return { option, index, votes: given.length, who: given.map(row => nameOf(row[0])).sort((a, b) => (b === 'YOU') - (a === 'YOU')),
      mine: given.some(row => String(row[0]) === String(selfId)), ...extra };
  };
  const left = Number.isFinite(vote.endsAt) && Number.isFinite(nowMs) ? Math.max(0, vote.endsAt - nowMs) : null;
  const seconds = left === null ? null : Math.ceil(left / 1000);
  const encore = vote.kind === 'encore';
  const cards = encore ? [
    answer('home', { ...keys[0], name: 'GO HOME', up: 'THE TRUCKS ARE RUNNING', down: 'NOBODY WILL SAY A WORD' }),
    answer('encore', { ...keys[2], name: 'ENCORE', up: vote.next ? `WAVE ${(state.wave | 0) + 1}: ${vote.next}` : `WAVE ${(state.wave | 0) + 1}`, down: 'IT GOES ON UNTIL THE LAST LINE FALLS' }),
  ] : vote.options.filter(id => id !== NO_DOCTRINE && DOCTRINES[id]).map((id, i) => (
    answer(id, { ...keys[i], name: DOCTRINES[id].name, up: DOCTRINES[id].up, down: DOCTRINES[id].down })));
  const none = encore ? null : answer(NO_DOCTRINE, { ...keys[3], name: 'BY THE BOOK', up: 'THE GAME AS IT IS', down: '' });
  const mine = [...cards, ...(none ? [none] : [])].find(card => card.mine) ?? null;
  return {
    id: `${vote.kind}:${vote.options.join()}`, kind: vote.kind,
    title: encore ? `WAVE ${state.wave | 0} HELD. YOU WON` : 'PICK A DOCTRINE',
    sub: encore ? 'A TIE OR SILENCE GOES HOME' : 'IT COUNTS FOR THE WHOLE MATCH',
    seconds, urgent: seconds !== null && seconds <= 5, cards, none, mine, given: votes.length, of: Math.max(people.length, votes.length),
  };
}

/**
 * The line about records on the final screen, or null: { fresh, title, detail }.
 * `before` is the best of the profile when the match began, by record key.
 */
export function recordModel(state, before) {
  const survived = state?.report?.survived | 0, key = recordKey(state?.difficulty, encoreOf(state)?.team);
  if (!key || survived < 1) return null;
  const old = before?.[key] | 0, { text } = recordLabel(key), fresh = survived > old;
  return {
    key, wave: survived, fresh, title: fresh ? 'NEW RECORD' : 'YOUR RECORD',
    detail: fresh ? `${text} \u00b7 WAVE ${survived}${old ? `, BEFORE THAT ${old}` : ''}` : `${text} \u00b7 WAVE ${old}`,
  };
}
