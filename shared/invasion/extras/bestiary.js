import { UNIT_FLAG } from '../wire.js';

/**
 * TITHE, ROSARY and MIMIC: what server and client have to agree on.
 *
 * The three carry one or two marks in the `flags` of their unit row (shared/invasion/wire.js), above the bits of the
 * warbands and the litany. What a mark means depends on the unit:
 *   tithe    A: it has loot in its belly
 *   rosary   A: this bead leads its chain    B: the chain is torn and rolls out of control
 *   mimic    A: it poses as a piece of ours  B: as sandbags (else as an ammo crate)
 *
 * State for late joiners, `match.conquest.invasion.x.bestiary` (null while none of it is there):
 *   t [[n, loot]]               the thieves with something in their belly
 *   r [[n, n, ...], ...]        the beads of each chain, front to back
 *   c [[id, x, y, z, value]]    lying coins
 */
export const MARK_A = UNIT_FLAG.markA, MARK_B = UNIT_FLAG.markB;

/** Is this unit pretending to be a crate or a stretch of sandbags? The HUD must not give it away. */
export const isPosed = (type, flags) => type === 'mimic' && (flags & MARK_A) !== 0;
/** No engine noise of its own: a posed MIMIC, and a bead that is towed (its chain is heard once, at the front). */
export const isQuiet = (type, flags) => isPosed(type, flags) || (type === 'rosary' && (flags & MARK_A) === 0);

/** Metres of cable from one bead's centre to the next, and the radius of a bead. */
export const ROSARY_SPACING = 1.62, BEAD_RADIUS = 0.68;

export const COIN_RULES = Object.freeze({
  lifeMs: 25000,
  /** In reach of a soldier on foot: horizontally, and feet above or below. */
  reach: 1.9, height: 2.4,
  armMs: 350,
  checkMs: 100,
  max: 40,
  /** Supply in one coin, at most; a hit's loose change below `least` waits for the next hit. */
  value: 25, least: 6,
  /** Killed in time it gives everything back, and this much of it on top. */
  interest: 0.25, interestMax: 60,
});
