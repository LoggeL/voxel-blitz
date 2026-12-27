// Invasion match constants (docs/pve-invasion.md), shared by the server rules
// and the client presentation. Times in ms, distances in metres.
import { encoreGrowth } from './extras/encore.js';

export const INVASION_VARIANT = 'invasion';
export const INVASION_MAP_ID = 'longwatch';
/** Team of the humans and allied bots, and of the Iron Choir units. */
export const DEFENDER_TEAM = 'alpha';
export const CHOIR_TEAM = 'bravo';

export const INVASION_RULES = Object.freeze({
  waves: 12,
  lines: 5,
  firstBuildMs: 60000,
  buildMs: 40000,
  /** READY ends a build phase at the earliest this long after it began. */
  readyMinMs: 8000,
  respawnMs: 8000,
  /** Nobody is sent in while they still pick their gear; only after this long the last choice counts. */
  deployTimeoutMs: 90000,
  maxAlive: 120,
  startSupply: 1500,
  /** Added to the start supply per human beyond the first, once per seat and match. */
  startSupplyPerHuman: 400,
  maxSupply: 99999,
  waveBonus: Object.freeze({
    base: 250, perWave: 100,
    /** Extra for a wave in which no line fell. */
    held: 250,
  }),
  /**
   * Kill supply is paid in full up to `killFullWave`, then falls to `killFloor` by the
   * last wave. Over the same first waves the team size starts to count: bigger teams
   * kill more, and end up earning with the square root of their size.
   */
  income: Object.freeze({
    killFullWave: 3,
    killFloor: 0.4,
    /** Paid once per lost line, so the team can put something up behind the new front. */
    fallbackGrant: 1500,
  }),
  sellRefund: 0.5,
  repairCostScale: 0.5,
  /** Command post capture by units, fallback and reclaim. */
  capture: Object.freeze({
    fullMs: 25000,
    decayMs: 25000,
    /** Each unit past the first adds this share of the base rate, up to maxRate. */
    perExtraUnit: 0.15,
    maxRate: 2.5,
    reclaimMs: 12000,
    reclaimDecayMs: 6000,
    presenceDy: 10,
    /** After a loss the Choir holds on the fallen post this long (and no push arrives): time to run west. */
    fallbackMs: 15000,
    /** After a loss the new front cannot fall for this long; its bar stops at `lockCap`. */
    relockMs: 120000,
    lockCap: 0.5,
  }),
  /** Build phase length around line changes. */
  build: Object.freeze({
    /** Extra time after a wave that cost a line. */
    lossMs: 15000,
    /** A line that falls during a build phase leaves at least this much of it. */
    fallbackWindowMs: 30000,
    /** A running reclaim holds the phase open, by this much at most. */
    reclaimHoldMs: 20000,
    /** A finished reclaim leaves at least this much time to build on the retaken line. */
    reclaimWindowMs: 25000,
  }),
  /** Where soldiers may appear while units are about. */
  deploy: Object.freeze({
    /** A deploy point with a unit this close is not used. */
    hotRadius: 22,
    /** A front whose points are all hot still takes the ones with no unit closer than this, before soldiers go a line west. */
    pressedRadius: 8,
    /** A flag with a unit this close to one of its deploy points is closed on the deploy screen. */
    flagRadius: 16,
    /** A squadmate with a unit this close is no spawn. */
    squadRadius: 12,
    refreshMs: 500,
  }),
  director: Object.freeze({
    /**
     * Points of waves 1..12 for one player, times teamScale. Steep over the first four waves,
     * flat from the sixth on, where the heavies carry the pressure. Wave 10 is low on purpose:
     * the BASILICA comes on top of it.
     */
    points: Object.freeze([76, 132, 200, 280, 340, 390, 415, 440, 440, 360, 460, 510]),
    humanBase: 0.7,
    perHuman: 0.3,
    // An allied bot is worth a sixth of a human: they soak fire and add a little, but do not call for more of the Choir.
    perAlly: 0.05,
    maxAllies: 12,
    /** Units one wave may consist of, whatever the budget. */
    maxUnits: 380,
    /** Heavy buys (cost >= heavyCost) take at most this share of a push; the rest is its screen. */
    heavyCost: 14,
    heavyShare: 0.6,
    /** Units alive at once: min(maxAlive, base + perWave*wave + perScale*teamScale). */
    alive: Object.freeze({ base: 46, perWave: 3, perScale: 16 }),
    /** Warning before the first push of a wave. Lulls and overlap of the later ones: server/modes/conquest/invasion/pacing.js. */
    firstSpawnMs: 4000,
    // Long enough for a push to walk in from its entries, 130 to 190 m out.
    pushMaxMs: 95000,
    /** A push walks in as groups of `groupSize + groupPerScale*teamScale` units. */
    groupEveryMs: 2200,
    groupSize: 6,
    groupPerScale: 2,
    /** Ground units do not appear this close to a soldier, unless the entries stay blocked for spawnPatienceMs. */
    spawnClearance: 26,
    spawnPatienceMs: 20000,
    minibossWave: 6,
    miniboss: 'abbot',
    bossWave: 12,
    boss: 'cathedral',
    /** Miniboss and boss health (parts included) per human beyond the first, counted when they spawn. */
    bossHpPerHuman: 0.5,
  }),
  snapshot: Object.freeze({
    /** Unit rows ride every Nth tick (60 Hz); crowded waves slow down to stay under 80 KB/s. */
    everyTicks: 3,
    everyTicksCrowded: 4,
    crowded: 90,
    /** A dead unit stays in the rows with state DYING this long. */
    dyingMs: 900,
  }),
});

/**
 * Lobby difficulty (the host picks it). Factors on the wave budget, unit health
 * (parts included), the damage units deal to soldiers, hulls and structures, and
 * supply income (kills, wave bonuses, cores, the fallback grant; not the start
 * supply or refunds), and on the share of ascended units (`elite`). VETERAN is
 * the game as tuned above.
 */
export const INVASION_DIFFICULTIES = Object.freeze({
  recruit: Object.freeze({ name: 'RECRUIT', budget: 0.65, hp: 0.6, damage: 0.4, income: 1.4, elite: 0.6 }),
  veteran: Object.freeze({ name: 'VETERAN', budget: 1, hp: 1, damage: 1, income: 1, elite: 1 }),
  nightmare: Object.freeze({ name: 'NIGHTMARE', budget: 1.35, hp: 1.3, damage: 1.4, income: 0.85, elite: 1.4 }),
});

/**
 * Ascended units (server/modes/conquest/invasion/units/elite/). `waves` is
 * [from this wave on, share of the director's spawns that arrive ascended] on
 * VETERAN. Bosses, the miniboss and units that other units spawn never ascend.
 * `supply` and `xp` are the factors on what killing one is worth.
 */
export const INVASION_ELITES = Object.freeze({
  waves: Object.freeze([[7, 0.06], [8, 0.09], [9, 0.12], [10, 0.15], [11, 0.18], [12, 0.21]].map(row => Object.freeze(row))),
  supply: 2,
  xp: 2,
});

/** Chance that a unit of `def` entering in `wave` arrives ascended; `difficulty` is an INVASION_DIFFICULTIES entry. */
export function eliteChance(wave, def, difficulty = null, rules = INVASION_RULES) {
  if (!def || def.boss || def.noElite || def.id === rules.director.boss || def.id === rules.director.miniboss) return 0;
  let share = 0;
  for (const [from, value] of INVASION_ELITES.waves) if (wave >= from) share = value;
  return Math.min(1, share * (difficulty?.elite ?? 1));
}
export const INVASION_DIFFICULTY_IDS = Object.freeze(Object.keys(INVASION_DIFFICULTIES));
export const DEFAULT_INVASION_DIFFICULTY = 'veteran';
export const isInvasionDifficulty = id => typeof id === 'string' && Object.hasOwn(INVASION_DIFFICULTIES, id);
export const normalizeInvasionDifficulty = id => (isInvasionDifficulty(id) ? id : DEFAULT_INVASION_DIFFICULTY);

const push = (share, sides, mix, must = null) => Object.freeze({ share, sides: Object.freeze(sides.split('+')), mix: Object.freeze(mix), must: must && Object.freeze(must) });
const wave = (name, character, pushes) => Object.freeze({ name, character, pushes: Object.freeze(pushes) });

/**
 * The twelve waves. A push takes `share` of the wave's budget, enters from
 * `sides` and buys from `mix`: for light and medium types the number is a
 * weight, for heavy ones (cost >= director.heavyCost) it is how many a solo
 * push may bring, rounded after team size and difficulty scaled it (1.4 is one
 * solo and three for four players). `must` units come regardless of budget. Types that are not
 * unlocked yet are skipped; a type whose unlockWave is this wave is shown first
 * in the first push that lists it.
 */
export const WAVE_PLANS = Object.freeze([
  wave('FIRST CONTACT', 'probe', [
    push(0.28, 'center', { acolyte: 4, mite: 2 }),
    push(0.34, 'north', { acolyte: 3, mite: 3 }),
    push(0.38, 'south', { acolyte: 3, mite: 4 }),
  ]),
  wave('THE SWARM', 'swarm', [
    push(0.3, 'center', { mite: 8, zealot: 2, acolyte: 3 }),
    push(0.35, 'north', { mite: 6, scythe: 3, moth: 1, acolyte: 2 }),
    push(0.35, 'south+center', { mite: 8, scythe: 3, moth: 2, acolyte: 2 }),
  ]),
  wave('BELL TOLL', 'breach', [
    push(0.3, 'south', { acolyte: 4, zealot: 2, mite: 3, scythe: 1 }),
    push(0.35, 'center', { bellringer: 2, scythe: 3, acolyte: 2 }),
    push(0.35, 'north+south', { bellringer: 2, mite: 5, moth: 1, scythe: 2, tithe: 0.4 }),
  ]),
  wave('SHIELD PUSH', 'shield', [
    push(0.35, 'center', { warden: 3, acolyte: 3, zealot: 2, mason: 0.35 }),
    push(0.3, 'north+south', { hound: 3, scythe: 2, mite: 2, candle: 0.15 }),
    push(0.35, 'center', { warden: 3, acolyte: 3, bellringer: 1, moth: 1, mason: 0.35, mimic: 0.3, carillon: 0.6 }),
  ]),
  wave('AIR ASSAULT', 'air', [
    push(0.22, 'north', { moth: 3, candle: 0.2, scythe: 2, acolyte: 2 }, { moth: 1 }),
    push(0.28, 'center', { gargoyle: .7, deacon: 4, moth: 2 }, { moth: 1 }),
    push(0.25, 'south', { templar: 1, cantor: 2, warden: 1, acolyte: 3, zealot: 2, candle: 0.2, mason: 0.35, rosary: 1 }, { moth: 1 }),
    push(0.25, 'north+south', { deacon: 3, moth: 4, hound: 2, carillon: 1 }, { moth: 1 }),
  ]),
  wave('THE ABBOT', 'miniboss', [
    push(0.25, 'north', { sexton: 1, acolyte: 3, zealot: 2, scythe: 2, mimic: 0.3 }, { moth: 1 }),
    push(0.25, 'south', { stilt: 1, hound: 3, mite: 3, candle: 0.2, tithe: 0.4 }, { moth: 1 }),
    push(0.25, 'north+south', { ark: 1, deacon: 2, moth: 3, carillon: 0.8 }, { moth: 1 }),
    push(0.25, 'center', { templar: 1, warden: 2, cantor: 1, acolyte: 4, bellringer: 1, mason: 0.35 }, { abbot: 1, moth: 1 }),
  ]),
  wave('CENSER RAIN', 'siege', [
    push(0.2, 'center', { vesper: 0.65, templar: 1, warden: 2, acolyte: 4, zealot: 2, scythe: 2, mason: 0.35, tithe: 0.4 }, { moth: 1 }),
    push(0.3, 'north', { censer: 1, warden: 2, scythe: 2, mite: 2, candle: 0.2 }, { moth: 1 }),
    push(0.25, 'south', { pallbearer: .7, sexton: 1, bellringer: 3, hound: 2, rosary: 1 }, { moth: 1 }),
    push(0.25, 'north+south', { stilt: 1, cantor: 2, deacon: 2, mimic: 0.3, carillon: 0.8 }, { moth: 1 }),
  ]),
  wave('SERAPH STORM', 'air', [
    push(0.2, 'north+center+south', { vesper: 0.8, moth: 4, candle: 0.2, mite: 4, zealot: 2, scythe: 2 }, { moth: 1 }),
    push(0.3, 'north', { matins: .55, seraph: 1.5, deacon: 3, hound: 2, carillon: 1 }, { moth: 1 }),
    push(0.25, 'south', { ark: 1, deacon: 3, moth: 3, acolyte: 2, tithe: 0.4 }, { moth: 1 }),
    push(0.25, 'center', { seraph: 1, templar: 1.5, cantor: 3, acolyte: 3, warden: 1, carillon: 0.8 }, { moth: 1 }),
  ]),
  wave('THE RAM', 'breach', [
    push(0.2, 'south', { hound: 4, scythe: 3, zealot: 2, moth: 2, candle: 0.2, tithe: 0.4 }, { moth: 2 }),
    push(0.3, 'center', { pallbearer: .7, plowshare: 1, scythe: 4, mite: 6, hound: 2, rosary: 1 }, { moth: 1 }),
    push(0.25, 'north', { sexton: 1, censer: 1, bellringer: 3, warden: 2, mason: 0.35 }, { moth: 1 }),
    push(0.25, 'north+south', { templar: 1.4, seraph: 1, deacon: 2, acolyte: 4, mimic: 0.3, carillon: 0.8 }, { moth: 2 }),
  ]),
  wave('THE BASILICA', 'boss', [
    push(0.2, 'center', { templar: 1.4, warden: 2, acolyte: 5, zealot: 2, cantor: 1, mason: 0.35, tithe: 0.4 }, { moth: 1 }),
    push(0.26, 'north', { gargoyle: .75, stilt: 1, sexton: 1, hound: 3, candle: 0.2 }, { moth: 1 }),
    push(0.26, 'south', { censer: 1, seraph: 1.4, moth: 4, deacon: 2, carillon: 1 }, { moth: 2 }),
    push(0.28, 'center', { ark: 1, warden: 3, bellringer: 2 }, { basilica: 1, moth: 1 }),
  ]),
  wave('THE ORGAN', 'artillery', [
    push(0.14, 'north+south', { vesper: 0.8, mite: 6, zealot: 3, scythe: 4, hound: 3, mimic: 0.3 }, { moth: 1 }),
    push(0.25, 'north', { organist: 1, templar: 1.4, acolyte: 3, cantor: 1 }, { moth: 1 }),
    push(0.2, 'south', { censer: 1.4, sexton: 1.4, bellringer: 3, candle: 0.2, mason: 0.35 }, { moth: 1 }),
    push(0.25, 'center', { matins: .66, seraph: 1.4, ark: 1, deacon: 3, moth: 3, candle: 0.2, carillon: 1 }, { moth: 2 }),
    push(0.16, 'north+south', { stilt: 1, templar: 1, acolyte: 3, zealot: 2, hound: 2, tithe: 0.4 }, { moth: 1 }),
  ]),
  wave('CATHEDRAL', 'finale', [
    push(0.22, 'north+south', { acolyte: 3, zealot: 3, mite: 6, scythe: 3, warden: 3, hound: 2, candle: 0.2, rosary: 1 }, { moth: 1 }),
    push(0.24, 'north+south', { pallbearer: .8, stilt: 1.3, sexton: 1.3, deacon: 3, moth: 3, carillon: 1 }, { moth: 2 }),
    push(0.28, 'center', { ark: 1, templar: 1.8, cantor: 2, bellringer: 2, acolyte: 3, carillon: 1 }, { cathedral: 1, moth: 1 }),
    push(0.26, 'north+center+south', { seraph: 1.3, plowshare: 1.2, organist: 1, mite: 8, acolyte: 4, hound: 3, candle: 0.2 }, { moth: 2 }),
  ]),
]);

/** Support calls paid from team supply (docs/pve-invasion.md). */
export const SUPPORT_CALLS = Object.freeze({
  airstrike: Object.freeze({ name: 'AIRSTRIKE', cost: 300, cooldownMs: 60000, delayMs: 2500 }),
  lance: Object.freeze({ name: 'ORBITAL LANCE', cost: 450, cooldownMs: 120000, delayMs: 3500 }),
  resupply: Object.freeze({ name: 'RESUPPLY', cost: 250, cooldownMs: 45000, delayMs: 2000 }),
  sentry: Object.freeze({ name: 'SENTRY POD', cost: 500, cooldownMs: 90000, delayMs: 3000 }),
  napalm: Object.freeze({ name: 'NAPALM RUN', cost: 550, cooldownMs: 75000, delayMs: 2500 }),
  emp: Object.freeze({ name: 'EMP STRIKE', cost: 400, cooldownMs: 90000, delayMs: 2000 }),
  bell: Object.freeze({ name: 'BELL DROP', cost: 550, cooldownMs: 110000, delayMs: 4000 }),
  freight: Object.freeze({ name: 'FREIGHT 404', cost: 600, cooldownMs: 120000, delayMs: 4200 }),
  decoys: Object.freeze({ name: 'DECOY REGIMENT', cost: 350, cooldownMs: 80000, delayMs: 2200 }),
  hornets: Object.freeze({ name: 'HORNETS', cost: 425, cooldownMs: 85000, delayMs: 1800 }),
});

/** Size factor of a team: humans carry the wave, allied bots add a little. */
export function teamScale(humans, allies = 0, rules = INVASION_RULES) {
  const d = rules.director;
  return d.humanBase + d.perHuman * Math.max(1, humans) + d.perAlly * Math.min(d.maxAllies, Math.max(0, allies));
}

/** Points of wave `wave` for `humans` human players and `allies` allied bots; `factor` is the difficulty's `budget`. Past the last wave the encore's growth counts. */
export function waveBudget(wave, humans, allies = 0, rules = INVASION_RULES, factor = 1) {
  const points = rules.director.points;
  return Math.round(points[Math.max(1, Math.min(points.length, wave)) - 1] * encoreGrowth(wave) * teamScale(humans, allies, rules) * factor);
}

/** Threat pips 1..6 of a wave. */
export function threatLevel(wave) {
  return Math.max(1, Math.min(6, Math.ceil(Math.max(1, wave) / 2)));
}

/** Supply for clearing `wave`. A bigger team gets a somewhat bigger bonus; `held` = no line fell. */
export function waveBonus(wave, { scale = 1, held = false } = {}, rules = INVASION_RULES) {
  const b = rules.waveBonus;
  return Math.round((b.base + b.perWave * wave) * (0.7 + 0.3 * Math.sqrt(scale)) + (held ? b.held : 0));
}

/** Share of a unit's `supply` that a kill in `wave` pays to a team of size `scale` (teamScale). */
export function killFactor(wave, scale = 1, rules = INVASION_RULES) {
  const i = rules.income, late = Math.max(0, wave - i.killFullWave);
  const age = 1 - (1 - i.killFloor) * Math.min(1, late / (rules.waves - i.killFullWave));
  return age / Math.pow(Math.max(1, scale), 0.5 * Math.min(1, late / i.killFullWave));
}
