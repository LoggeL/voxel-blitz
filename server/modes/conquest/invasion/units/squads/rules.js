// Warbands: which unit plays what part in one, and every number of their tactics.
/** Unit type -> role. Types that are not listed fight alone (heavies, flyers, emplacements). */
export const ROLES = Object.freeze({
  warden: 'screen', mason: 'screen',
  acolyte: 'base', cantor: 'base', deacon: 'base',
  scythe: 'flank', hound: 'flank', zealot: 'flank',
  mite: 'swarm', bellringer: 'siege',
});

/** Who leads: an ascended unit first, then the highest rank. Runners and swarms do not lead. */
export const RANK = Object.freeze({ deacon: 5, cantor: 4, warden: 3, mason: 2, acolyte: 1 });

/** Bits of the unit row's `flags` (shared/invasion/wire.js). */
export const SQUAD_FLAG = Object.freeze({ leader: 1, disorder: 2, retreat: 4 });

export const SQUAD = Object.freeze({
  /** Units that spawn within this long and this near each other are one band, up to `size`. */
  form: Object.freeze({ ms: 1600, radius: 24, size: 14 }),
  /** A band plans this often; at most `perStep` bands in one step. Smaller bands than `least` have no tactics. */
  planMs: 320, perStep: 2, least: 4,
  /** The leader needs a band of this many when it is chosen. */
  leaderFrom: 5,
  /**
   * The march: runners hold the pace of the line (`match` of its speed) until the fight is near, the line steps
   * out (`hurry`) while it is far. A unit ahead of or behind the middle of the band is `gain` slower or faster per metre.
   */
  march: Object.freeze({ far: 75, hurry: 1.25, match: 1.15, gain: 0.035, least: 0.55, most: 1.35 }),
  /** Side by side instead of in file: metres between two units, and after losses to one blast for `spreadMs`. */
  lanes: Object.freeze({ gap: 1.8, spread: 3.6, half: 11, push: 0.7, until: 14, spreadMs: 9000, blasts: 2, blastMs: 3000 }),
  /** WARDENs walk `lane` metres apart, the rifles in files `file` metres apart and at least `behind` metres after them. */
  screen: Object.freeze({ lane: 4.5, file: 1.2, behind: 2, pace: 0.6 }),
  /** The band picks a tactic once its line is this near the post, sees somebody, or is shot at. */
  contact: 82,
  flank: Object.freeze({
    runners: 2, base: 2, everyMs: 15000, times: 3, tries: 5,
    /** The line stops this far (m) from the post until the signal. */
    line: 30,
    /** Where the runners gather: around the post this far off the line of approach (rad), this far out (m). */
    angles: Object.freeze([1.9, 2.3, 1.5]), radii: Object.freeze([26, 21, 31]), avoid: 40, rise: 7,
    /** The signal comes when `ready` of them are there, or this long after the time their way takes. */
    ready: 0.6, slackMs: 4000, mostMs: 28000, pace: 1.22,
    /** Closer to a defender than this a runner fights at once. */
    engage: 9,
  }),
  /** After the signal: everybody at once, for this long, this much faster. */
  assault: Object.freeze({ ms: 8000, pace: 1.18 }),
  /** Suppressing fire at the last place somebody was seen or shot from, this long after. */
  contactMs: 6500,
  breach: Object.freeze({ ttlMs: 25000, post: 48, reach: 45, beyond: 5, ms: 11000, pace: 1.3, engage: 5 }),
  /** Marksmen: a band hit this often by somebody none of it sees sends its runners after him. */
  hunt: Object.freeze({ hits: 4, forgetMs: 5000, reach: 70, engage: 12, ms: 14000 }),
  /** Breaking off, once per band: this many lost within `ms`, still led, the line not on the post yet. */
  retreat: Object.freeze({ losses: 3, share: 0.34, ms: 9000, post: 20, back: 30, pace: 1.3, runMs: 9000, regroupMs: 4500, merge: 26,
    smoke: Object.freeze({ radius: 5, durationMs: 7000, flightMs: 700, ahead: 5 }) }),
  /** The leader dies: the band reels, then runs about without orders. A band this large finds a new one afterwards, once. */
  disorder: Object.freeze({ ms: 5000, reel: Object.freeze([650, 1250]), pace: 0.72, radius: 40 }),
  /** A light unit under aimed fire steps aside. */
  dodge: Object.freeze({ types: Object.freeze(['acolyte', 'zealot', 'scythe', 'cantor']), ms: 340, pace: 1.9, chance: 0.55, everyMs: Object.freeze([2400, 4200]), near: 9 }),
  /** This little headway (m) in this long: it walks from cell to cell exactly; the third time it gives up, with no orders for `banMs`. */
  stuck: Object.freeze({ metres: 1.2, ms: 1200, banMs: 9000 }),
  trail: Object.freeze({ step: 4, most: 22 }),
});
