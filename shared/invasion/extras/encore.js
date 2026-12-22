// Numbers and names of the extra `encore` (docs/invasion-extras/encore.md), read by the server and the client:
// the endless mode after wave 12, the doctrines a team votes for at the start, and the records.
// Imports nothing of ../rules.js, which takes the growth of the budget from here.
import { mulberry32 } from '../../noise.js';

/** The last wave of the plain match. The encore counts on from here. */
const SET = 12;

export const ENCORE = Object.freeze({
  /** GO HOME or ENCORE: how long the team is asked, and how long after the last vote it closes. */
  voteMs: 20000, settleMs: 1500,
  /** Doctrine cards: open this long into the first build phase (it waits for the first soldier on the ground). */
  doctrineMs: 30000, cards: 3,
  /** Every wave past the twelfth gets this share more points, up to `maxGrowth`. Health stays as it is. */
  growth: 0.07, maxGrowth: 2.2,
  /** Pushes come faster: 0 at wave 12, 1 (pacing.js ENCORE_PACE) this many waves later. */
  paceWaves: 10,
  /** Every so many waves the bosses come, and the rest of the wave shrinks to this share. */
  bossEvery: 5, bossBudget: 0.75,
  /** A wave gets one more push per this many encore waves, up to `maxPushes`. */
  pushEvery: 4, maxPushes: 6,
});

/** `match.conquest.invasion.x.encore`, or null. */
export const encoreOf = state => state?.x?.encore ?? null;
/** Is the match past its last wave? */
export const inEncore = state => encoreOf(state)?.on === true;
/** Is the team being asked GO HOME or ENCORE? */
export const askedForEncore = state => encoreOf(state)?.vote?.kind === 'encore';
/** 'WAVE 8 / 12', or 'WAVE 15 · ENCORE' past the last wave. */
export const waveTag = (state, n) => (inEncore(state) ? `WAVE ${n} \u00b7 ENCORE` : `WAVE ${Math.min(state?.waves || SET, n)} / ${state?.waves | 0}`);
/** A finished encore reads as what it was: { title, detail }, or null for every other result. */
export const heldOut = state => (inEncore(state) ? { title: `HELD OUT TO WAVE ${state.wave | 0}`, detail: 'THE LINE WAS WON AT TWELVE. THE REST WAS ENCORE' } : null);

/** Factor on the points of `wave`. 1 up to wave 12. */
export function encoreGrowth(wave) {
  if (!(wave > SET)) return 1;
  const boss = (wave % ENCORE.bossEvery) === 0 ? ENCORE.bossBudget : 1;
  return Math.min(ENCORE.maxGrowth, 1 + ENCORE.growth * (wave - SET)) * boss;
}
/** 0..1: how much faster than usual the pushes of `wave` follow each other. */
export const encorePace = wave => Math.max(0, Math.min(1, (wave - SET) / ENCORE.paceWaves));

const row = (mix, must = null) => Object.freeze({ mix: Object.freeze(mix), must: must && Object.freeze(must) });
const piece = (name, character, ...pushes) => Object.freeze({ name, character, pushes: Object.freeze(pushes) });

/**
 * The programme: familiar waves with one idea each. Mix numbers read as in WAVE_PLANS (rules.js): weights for
 * light units, how many a solo push may bring for heavy ones. Types with a low cap on the field stay rare.
 */
export const MOVEMENTS = Object.freeze([
  piece('ALL THE BELLS', 'breach',
    row({ bellringer: 3, acolyte: 4, scythe: 2 }, { bellringer: 2 }), row({ bellringer: 3, warden: 2, zealot: 3, mason: 1 }, { bellringer: 2 }),
    row({ bellringer: 3, mite: 6, hound: 2 }, { bellringer: 2 }), row({ bellringer: 3, sexton: 1.2, acolyte: 3, moth: 1 }, { bellringer: 2 })),
  piece('NOTHING BUT LEGS', 'swarm',
    row({ stilt: 1.2, scythe: 6, hound: 3 }), row({ stilt: 1.2, hound: 5, zealot: 3 }),
    row({ stilt: 1.2, scythe: 5, zealot: 4 }), row({ stilt: 1.4, scythe: 4, hound: 4 })),
  piece('TWO ABBOTS', 'miniboss',
    row({ zealot: 3, acolyte: 4, warden: 2 }), row({ templar: 1, cantor: 1, acolyte: 4 }, { abbot: 1 }),
    row({ hound: 3, scythe: 3, mite: 3 }), row({ templar: 1, warden: 2, acolyte: 3 }, { abbot: 1 })),
  piece('THE LOW CEILING', 'air',
    row({ moth: 5, candle: 1, deacon: 2, mite: 3 }), row({ seraph: 1.2, moth: 4, acolyte: 2 }),
    row({ ark: 1, deacon: 3, moth: 3, zealot: 2 }), row({ seraph: 1.2, deacon: 3, moth: 4, hound: 1 })),
  piece('A WALL WITH FEET', 'shield',
    row({ warden: 4, acolyte: 3, cantor: 1 }), row({ templar: 1.4, warden: 3, zealot: 2 }),
    row({ warden: 4, bellringer: 1, acolyte: 3 }), row({ templar: 1.4, warden: 3, cantor: 1, mason: 1 })),
  piece('SMOKE BREAK', 'siege',
    row({ censer: 1.2, candle: 1, zealot: 4, acolyte: 2 }, { candle: 4 }), row({ censer: 1.2, scythe: 4, zealot: 3 }, { candle: 4 }),
    row({ sexton: 1.2, acolyte: 4, zealot: 3 }, { candle: 4 }), row({ censer: 1.2, hound: 3, scythe: 3 }, { candle: 4 })),
  piece('THE RAMS, NO BRAKES', 'breach',
    row({ hound: 4, scythe: 3, zealot: 2 }), row({ scythe: 5, mite: 2, zealot: 2 }, { plowshare: 1 }),
    row({ acolyte: 4, warden: 1, hound: 2 }, { plowshare: 1 }), row({ mite: 3, zealot: 5 }, { plowshare: 1 })),
  piece('RUSH HOUR', 'swarm',
    row({ mite: 2, zealot: 4, scythe: 4 }), row({ mite: 1.4, hound: 5, zealot: 4 }),
    row({ scythe: 5, zealot: 4, mite: 1.4 }), row({ mite: 2, hound: 4, scythe: 4 }), row({ mite: 1.4, zealot: 7 })),
  piece('THE ORGAN, BOTH HANDS', 'artillery',
    row({ zealot: 4, hound: 3, mite: 2 }), row({ acolyte: 4, cantor: 1, warden: 1 }, { organist: 1 }),
    row({ scythe: 4, zealot: 3, moth: 2 }), row({ templar: 1, acolyte: 4 }, { organist: 1 })),
  piece('BUILDING INSPECTION', 'breach',
    row({ mason: 1, sexton: 1.2, acolyte: 3 }, { mason: 1 }), row({ bellringer: 2, mason: 1, warden: 2, mite: 3 }, { mason: 1 }),
    row({ sexton: 1.4, zealot: 3, acolyte: 3 }, { mason: 1 }), row({ mason: 1, bellringer: 2, scythe: 3 }, { mason: 1 })),
]);

/** Waves 15, 20, 25, 30, then from the front again. */
export const BOSS_MOVEMENTS = Object.freeze([
  piece('THE BASILICA BRINGS FAMILY', 'boss',
    row({ warden: 2, acolyte: 5, zealot: 2 }), row({ templar: 1, acolyte: 4 }, { abbot: 1 }),
    row({ hound: 3, scythe: 3 }, { basilica: 1 }), row({ warden: 3, bellringer: 1, zealot: 3 }, { abbot: 1 })),
  piece('THE CATHEDRAL, AGAIN, AND HER SISTER', 'finale',
    row({ mite: 6, zealot: 3, scythe: 3 }), row({ templar: 1, acolyte: 4, warden: 1 }, { cathedral: 1 }),
    row({ hound: 3, deacon: 2, moth: 2 }), row({ acolyte: 4, zealot: 3 }, { cathedral: 1 })),
  piece('THE WHOLE CHAPTER', 'finale',
    row({ warden: 2, acolyte: 4, zealot: 2 }, { abbot: 1 }), row({ mite: 6, scythe: 3 }, { basilica: 1 }),
    row({ hound: 3, moth: 3 }), row({ acolyte: 5, cantor: 1 }, { cathedral: 1 })),
  piece('FAMILY REUNION', 'boss',
    row({ acolyte: 5, warden: 2 }, { basilica: 1 }), row({ zealot: 4, scythe: 3 }, { abbot: 1 }),
    row({ mite: 8, hound: 2 }, { basilica: 1 }), row({ templar: 1, acolyte: 4 }, { abbot: 1 })),
]);

/** Sides of push `i` of `of`: single entries at first, then pairs, later all three at once. */
function sidesOf(i, depth, rand) {
  const wide = Math.min(0.85, 0.15 + depth * 0.06), roll = rand();
  if (roll < wide * 0.45) return ['north', 'center', 'south'];
  if (roll < wide) return rand() < 0.6 ? ['north', 'south'] : rand() < 0.5 ? ['north', 'center'] : ['south', 'center'];
  return [['north', 'south', 'center'][i % 3]];
}

const _orders = new Map();
/** The movements in the order of this match: all of them once before one comes back. */
function movementAt(k, seed) {
  const n = MOVEMENTS.length, round = Math.floor(k / n), key = `${seed}:${round}`;
  let order = _orders.get(key);
  if (!order) {
    const rand = mulberry32((seed ^ 0x3e7c0) + round * 104729);
    order = MOVEMENTS.map((_, i) => i);
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    // Never the same one twice in a row across two rounds.
    if (round > 0 && movementAt(round * n - 1, seed) === order[0]) order.push(order.shift());
    if (_orders.size > 64) _orders.clear();
    _orders.set(key, order);
  }
  return order[k % n];
}

/** The plan of encore wave `wave` in the shape of a WAVE_PLANS row. Same seed, same wave. */
export function encoreWave(wave, seed = 1) {
  const depth = Math.max(1, wave - SET), rand = mulberry32((seed ^ 0x51ec0) + wave * 7901);
  const boss = wave % ENCORE.bossEvery === 0, bosses = Math.floor(wave / ENCORE.bossEvery) - Math.floor(SET / ENCORE.bossEvery);
  const base = boss ? BOSS_MOVEMENTS[(bosses - 1) % BOSS_MOVEMENTS.length] : MOVEMENTS[movementAt(depth - 1 - bosses, seed)];
  const count = Math.min(ENCORE.maxPushes, base.pushes.length + Math.floor(depth / ENCORE.pushEvery));
  const pushes = [];
  for (let i = 0; i < count; i++) {
    // The refrain: later pushes repeat the first ones without what comes only once.
    const from = base.pushes[i % base.pushes.length], again = i >= base.pushes.length;
    pushes.push({ share: 1 / count, sides: sidesOf(i, depth, rand), mix: from.mix, must: again ? null : from.must });
  }
  return { name: base.name, character: base.character, pushes };
}

/**
 * Doctrines. `terms` is what the shared rules read (policy.terms on the server, doctrineTerms() on the client):
 *   price     { kind: factor } on what a structure costs
 *   lane      { half, factor }: half width in metres of the strip in front of the post that is cheaper
 *   towers    gun towers one line may have
 *   buildPace factor on the build time of `price` kinds during a wave
 *   callPrice, callPace   factors on price and cooldown of support calls
 *   breaks    factor on the build phases between waves
 *   killPay, wavePay, corePay   factors on income
 *   sight, unitSight   factors on the reach of towers and on how far machines see
 *   openGates gates stand open, noRetake lost posts stay lost
 * The rest of a doctrine (glass, the fifth line, the one lane) lives in the server module.
 */
const card = (name, up, down, terms = {}) => Object.freeze({ name, up, down, terms: Object.freeze(terms) });
export const DOCTRINES = Object.freeze({
  scrap: card('SCRAP ECONOMY', 'WRECK CORES PAY FOUR TIMES, KILLS A QUARTER MORE', 'A CLEARED WAVE PAYS NOTHING',
    { killPay: 1.25, corePay: 4, wavePay: 0 }),
  glass: card('GLASS CANNONS', 'TOWERS FIRE HALF AGAIN AS FAST', 'THEY BREAK LIKE GLASS AND CUT WHOEVER STANDS NEAR'),
  laststand: card('LAST STAND', 'EVERY TOWER ARRIVES WITH ITS FIRST MODULE FITTED', 'LINE FIVE IS STRUCK OFF THE MAP'),
  openhouse: card('OPEN HOUSE', 'ONE LANE, AND EVERYTHING IN IT COSTS HALF', 'THE GATES STAY OPEN. THEY HAVE BEEN TOLD',
    { lane: Object.freeze({ half: 16, factor: 0.5 }), openGates: true }),
  night: card('NIGHT SHIFT', 'THE MACHINES SEE HALF AS FAR', 'THE TOWERS LOSE A THIRD OF THEIR REACH', { sight: 0.68, unitSight: 0.5 }),
  airmail: card('AIR MAIL', 'SUPPORT CALLS COST HALF AND COME TWICE AS OFTEN', 'TOWERS COST HALF AGAIN AS MUCH',
    { callPrice: 0.5, callPace: 0.5, price: Object.freeze({ mgturret: 1.5, atturret: 1.5, tesla: 1.5, flame: 1.5, mortar: 1.5, railgun: 1.5 }) }),
  bricks: card('BRICKLAYERS', 'WALLS, GATES AND WIRE COST HALF AND STAND AT ONCE', 'SIX GUN TOWERS A LINE, NOT ONE MORE',
    { towers: 6, buildPace: 0.2, price: Object.freeze({ sandbags: 0.5, wall: 0.5, steelwall: 0.5, gate: 0.5, wire: 0.5, traps: 0.5 }) }),
  breaks: card('SHORT BREAKS', 'A CLEARED WAVE PAYS TWO THIRDS MORE', 'SIXTEEN SECONDS TO BUILD BETWEEN WAVES', { breaks: 0.4, wavePay: 1.65 }),
  scorched: card('SCORCHED EARTH', 'A LINE THAT FALLS BLOWS UP UNDER THEM AND PAYS TWICE', 'NOTHING IS EVER TAKEN BACK', { noRetake: true }),
});
export const DOCTRINE_IDS = Object.freeze(Object.keys(DOCTRINES));
/** The answer that keeps the game as it is. */
export const NO_DOCTRINE = 'none';
export const doctrineTerms = id => (Object.hasOwn(DOCTRINES, id ?? '') ? DOCTRINES[id].terms : null);

/** The `count` cards a match with `seed` is offered. */
export function drawDoctrines(seed, count = ENCORE.cards) {
  const rand = mulberry32((seed ^ 0x0d0c) >>> 0), left = DOCTRINE_IDS.slice(), out = [];
  while (out.length < count && left.length) out.push(left.splice(Math.floor(rand() * left.length), 1)[0]);
  return out;
}

export const GLASS = Object.freeze({
  /** Health of a gun tower, and the wait between its shots. */
  hp: 0.35, wait: 0.67,
  /** What it does when it goes: everybody near is cut, towers beside it too. */
  burst: Object.freeze({ radius: 6, damage: 40, units: 170, structureDamage: 130, delayMs: 140 }),
});
export const SCORCH = Object.freeze({ afterMs: 4000, charges: 12, everyMs: 280, spread: 15, radius: 8, damage: 650, pay: 1500 });

/** Factor on the price of `kind` under `terms` at depth `z`; `laneZ` is the middle of the one lane (the post's z). */
export function priceFactor(kind, terms, z = null, laneZ = null) {
  if (!terms) return 1;
  const lane = terms.lane && z !== null && laneZ !== null && Math.abs(z - laneZ) <= terms.lane.half ? terms.lane.factor : 1;
  return (terms.price?.[kind] ?? 1) * lane;
}

// --- records ---------------------------------------------------------------

const DIFFICULTY_ORDER = Object.freeze(['nightmare', 'veteran', 'recruit']);
/** Team sizes with a record of their own; the last one counts for every bigger team. */
export const RECORD_SIZES = 5;
export const TEAM_WORDS = Object.freeze(['', 'SOLO', 'TWO', 'THREE', 'FOUR', 'FIVE OR MORE']);
export const RECORD_KEYS = Object.freeze(DIFFICULTY_ORDER.flatMap(d => [1, 2, 3, 4, 5].map(n => `${d}-${n}`)));

/** The record a wave of this match counts for, or null. `team` is the most humans it ever had. */
export function recordKey(difficulty, team) {
  if (!DIFFICULTY_ORDER.includes(difficulty) || !(team >= 1)) return null;
  return `${difficulty}-${Math.min(RECORD_SIZES, Math.trunc(team))}`;
}
/** { difficulty, team, text: 'VETERAN · TWO' } of a record key. */
export function recordLabel(key) {
  const [difficulty, size] = String(key).split('-'), team = Number(size) || 1;
  return { difficulty, team, text: `${difficulty.toUpperCase()} · ${TEAM_WORDS[team] ?? team}` };
}
/** All records of `profile.invasion.best`, the furthest wave first: [{ key, wave, difficulty, team, text }]. */
export function recordRows(best) {
  if (!best || typeof best !== 'object') return [];
  return RECORD_KEYS.filter(key => best[key] > 0).map(key => ({ key, wave: best[key], ...recordLabel(key) })).sort((a, b) => b.wave - a.wave);
}
