// OVERKILL, the style meter of Invasion: ranks, tricks and numbers for both sides.
// Server: server/modes/conquest/invasion/extras/overkill/. Client: public/js/invasion/extras/overkill/.
//
// State, match.conquest.invasion.x.overkill (absent while every meter is empty):
//   { r: [[playerId, rank 0..5, bar 0..100, chain, stopsUntil]], t: tuttiUntil }   times are server ms, 0 = not running
// Events:
//   ['x_overkill_trick', playerId, trick, points, n, supply]   `trick` is an index into TRICKS, n = units it took (0: no number)
//   ['x_overkill_stops', playerId, ms]                         the top rank: that soldier has ALL STOPS OUT
//   ['x_overkill_tutti', ms, soldiers, supply]                 the whole line has
//   ['x_overkill_wave', wave, trick, n, playerId]              the trick of the wave

const rank = (letter, word, at, drain) => Object.freeze({ letter, word, at, drain });
/** `at` meter points where the rank begins, `drain` points lost per second in it. */
export const RANKS = Object.freeze([
  rank('D', 'DULL', 0, 2), rank('C', 'CRUDE', 60, 4), rank('B', 'BRUTAL', 140, 6),
  rank('A', 'AWFUL', 250, 9), rank('S', 'SACRILEGE', 390, 13), rank('SS', 'SCHISM', 560, 17),
]);
export const TOP_RANK = RANKS.length - 1;

/**
 * points    on the meter, once per award; `per` more for every unit past the first step
 * supply    for the team, at most (see OVERKILL.supply)
 * steps     unit counts at which a trick that is still growing is awarded (again)
 */
const trick = (id, name, note, points, supply, extra = {}) => Object.freeze({ id, name, note, points, supply, per: 0, ...extra });
export const TRICKS = Object.freeze([
  trick('bowling', 'BOWLING', 'Three or more run over in one go.', 90, 12, { steps: Object.freeze([3, 6, 10]), per: 12 }),
  trick('sender', 'RETURN TO SENDER', 'Killed by the Choir\'s own ordnance.', 45, 6),
  trick('skeet', 'SKEET', 'A flyer brought down with something that is not meant for it.', 60, 8),
  trick('timber', 'TIMBER', 'Killed by a falling tower or wall.', 100, 12, { steps: Object.freeze([1, 4, 8]), per: 14 }),
  trick('domino', 'DOMINO', 'One explosion sets off the next, and the next.', 110, 12, { steps: Object.freeze([2, 4, 6]), per: 20 }),
  trick('shave', 'CLOSE SHAVE', 'A kill with next to no health left.', 80, 8),
  trick('opener', 'LETTER OPENER', 'A heavy machine finished by hand.', 150, 20),
  trick('holeinone', 'HOLE IN ONE', 'A shell or grenade straight into an open weak point.', 100, 12),
  trick('leftovers', 'LEFTOVERS', 'Finished what had no parts left to lose.', 45, 6),
  trick('highdive', 'HIGH DIVE', 'A kill on the way down.', 75, 8),
  trick('baptism', 'BAPTISM', 'Wounded first, then the river took it.', 70, 8),
  trick('gravedigger', 'GRAVEDIGGER', 'A kill from beyond your own last moment.', 120, 12),
  trick('lightning', 'FRIENDLY LIGHTNING', 'Struck down by a MOTH\'s discharge.', 80, 8),
  trick('delivery', 'SPECIAL DELIVERY', 'A flyer you shot down landed on its friends.', 110, 12),
  trick('congregation', 'CONGREGATION', 'Five or more in one blast.', 90, 12, { steps: Object.freeze([5, 10, 15]), per: 10 }),
  trick('needlework', 'NEEDLEWORK', 'Three or more on one shot.', 100, 12, { steps: Object.freeze([3, 5, 7]), per: 20 }),
  trick('distance', 'LONG DISTANCE', 'One shot from very far away.', 45, 6),
  trick('cutshort', 'CUT SHORT', 'A heavy machine killed as it took aim.', 70, 10),
  trick('toolbox', 'WHOLE TOOLBOX', 'Four different weapons, one breath.', 90, 10),
  // Awarded by other extras through policy.extras.get('overkill')?.trick(playerId, id).
  trick('homerun', 'HOME RUN', 'Out of the park.', 110, 10),
  trick('bellhop', 'BELL HOP', 'Carried the bell to the wrong room.', 110, 10),
  trick('allaboard', 'ALL ABOARD', 'The whole platform left together.', 110, 10),
  trick('express', 'EXPRESS', 'Arrived ahead of schedule.', 110, 10),
  trick('shortcircuit', 'SHORT CIRCUIT', 'The wrong wire, on purpose.', 90, 10),
  trick('boarding', 'BOARDING PARTY', 'Went over and did it in person.', 130, 10),
  trick('icarus', 'ICARUS', 'Up was the easy part.', 110, 10),
  trick('bigone', 'THE BIG ONE', 'You will hear about this one.', 160, 10),
]);
export const TRICK_INDEX = Object.freeze(Object.fromEntries(TRICKS.map((t, i) => [t.id, i])));

export const OVERKILL = Object.freeze({
  /** The meter ends a little above the last threshold. */
  max: 640,
  /** Points of a plain kill by the armour of the unit. */
  kill: Object.freeze({ light: 10, medium: 22, heavy: 55, siege: 110, boss: 250 }),
  /** A torn-off part, and what a kill by a support call keeps of its points. Built defences earn their owner nothing. */
  part: 6, call: 0.35,
  /** Each of the last `memory` kills made with the same weapon takes `cut` off the next one, down to `floor`. */
  boredom: Object.freeze({ memory: 6, cut: 0.3, floor: 0.1 }),
  /** The same trick again within `forgetMs` is worth less each time. */
  repeat: Object.freeze([1, 0.6, 0.35, 0.2]), forgetMs: 45000,
  /** Nothing drains this long after a kill or a trick. A health point lost costs `hurt`; a death leaves `death` of the meter. */
  graceMs: 2200, hurt: 0.5, death: 0.35,
  /** Kills this close together make a chain (x14). */
  chainMs: 5000,
  /** The team is paid for a trick: never more than `share` of what the machines in it were worth, `perWave` per soldier and wave. */
  supply: Object.freeze({ share: 0.5, perWave: 60 }),
  /** ALL STOPS OUT: the top rank. Reloads run `reload` times as fast; afterwards the meter is spent down to `after`. */
  stops: Object.freeze({ ms: 12000, reload: 2, after: 300, restMs: 25000 }),
  /**
   * TUTTI: enough soldiers at rank `rank` or higher at the same moment (`soldiers`, or all humans when there are
   * fewer). Everybody on the line, bots included, plays along. A soldier alone starts it with the top rank.
   */
  tutti: Object.freeze({ soldiers: 3, rank: 4, ms: 10000, restMs: 90000, supply: 40 }),
  /** Limits of the tricks. */
  bowlMs: 1800, collapseMs: 5000, dominoMs: 2600, toolboxMs: 14000, toolbox: 4,
  shaveHp: 12, diveSpeed: 9.5, farM: 140, holeM: 0.9, holeShare: 0.12, deliveryM: 4, graveMs: 9000, woundMs: 9000,
});

/** Rank index of a meter value. */
export function rankAt(value) {
  let r = 0;
  while (r < TOP_RANK && value >= RANKS[r + 1].at) r++;
  return r;
}
/** How far the meter is into its rank, 0..1. */
export function barAt(value) {
  const r = rankAt(value), from = RANKS[r].at, to = RANKS[r + 1]?.at ?? OVERKILL.max;
  return Math.max(0, Math.min(1, (value - from) / (to - from)));
}
/** `BOWLING x6`: the name of a trick with its count, where it has one. */
export const trickLabel = (index, n = 0) => {
  const t = TRICKS[index];
  return t ? `${t.name}${n > 1 ? ` x${n}` : ''}` : '';
};
