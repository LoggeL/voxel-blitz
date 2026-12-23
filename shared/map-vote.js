// The vote for the next map on the result screen of a finished match. Pure rules, shared by server and client.
import { MAP_MODE_COMPATIBILITY, isModeMapCompatible } from './modes.js';
import { lobbyCapacity } from './lobby-limits.js';

export const MAP_VOTE = Object.freeze({
  /** Other maps on offer, beside "same map again". */
  choices: 3,
  /** A room does not offer the maps it played last (as long as enough others are left). */
  remember: 3,
  /** Time to change one's mind once the approval quorum is reached, and once everybody has voted. */
  countdownMs: 10000,
  allVotedMs: 3000,
});
/** The ballot entry for staying on the current map. */
export const SAME_MAP = 'same';

/** Longwatch belongs to Invasion, and Invasion to Longwatch: neither has anything to vote on. */
const EXCLUDED = Object.freeze(['longwatch']);

/** Every other map this match could move to. */
export function eligibleMaps({ gameMode, map, humans = 1 }) {
  if (EXCLUDED.includes(map)) return [];
  return Object.keys(MAP_MODE_COMPATIBILITY).filter(id => id !== map && !EXCLUDED.includes(id)
    && isModeMapCompatible(gameMode, id) && lobbyCapacity(gameMode, id) >= humans);
}

/**
 * The maps to offer: a random few, those not played lately first. `random(n)` returns an integer in [0, n).
 * Empty when the mode has no other map.
 */
export function mapBallot({ gameMode, map, humans, recent = [], random }) {
  const pool = eligibleMaps({ gameMode, map, humans });
  for (let i = pool.length - 1; i > 0; i--) {
    const j = random(i + 1);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const late = id => recent.lastIndexOf(id);
  return pool.sort((a, b) => late(a) - late(b)).slice(0, MAP_VOTE.choices);
}

/** Votes per ballot entry, in ballot order with SAME_MAP last. */
export function tallyMapVotes(options, votes) {
  const count = new Map([...options, SAME_MAP].map(id => [id, 0]));
  for (const id of votes) if (count.has(id)) count.set(id, count.get(id) + 1);
  return count;
}

/** The entry that wins as things stand: most votes, on a tie the one further left. Nobody voted: the same map. */
export function leadingMap(options, votes) {
  let lead = SAME_MAP, most = 0;
  for (const [id, count] of tallyMapVotes(options, votes)) if (count > most) { lead = id; most = count; }
  return lead;
}
