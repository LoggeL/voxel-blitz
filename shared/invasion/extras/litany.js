// The litanies: rules that change a whole Invasion wave. Table and numbers for the server
// (server/modes/conquest/invasion/extras/litany/) and the client (public/js/invasion/extras/litany/).
//
//   name    on the chip, `rule` under it while the team prepares: what changes, then what to do about it
//   avoid   characters of a wave (rules.js WAVE_PLANS) that never get it
//   engine  it hangs on a machine over a fabricator (units/gravitor.js); that one broken, the litany is over
//   body    how soldiers move under it: { gravity, grip } as factors on shared/player-movement.js, the same on both sides
//
// match.conquest.invasion.x.litany: { id, wave, on, ... } with on = 0 announced for the next wave, 1 in force.
//   gravity: e = id of the fabricator the engine hangs over, o = 1 while its core is open; both absent without one.
//   hour: t = server time (ms) of the next toll. procession: b = number of the unit with the banner (0 none).

/** Bits of a unit row's flags (wire.js) that belong to the litanies. */
export const LITANY_FLAG = Object.freeze({
  /** What this unit does right now under the litany in force: tumbles (gravity), kneels (hour), marches in step (procession), slides (oil). */
  act: 16,
});

export const LITANY_RULES = Object.freeze({
  /** From this wave on; of three waves one is silent. */
  from: 3, block: 3,
  /** Supply for a wave cleared under a litany. */
  bonus: Object.freeze({ base: 150, perWave: 15 }),
});

const litany = def => Object.freeze({ avoid: Object.freeze([]), body: null, engine: false, ...def });

export const LITANIES = Object.freeze([
  litany({
    id: 'gravity', name: 'LOW GRAVITY', rule: 'EVERYTHING FALLS SLOWLY · SHOOT THEM IN THE AIR', engine: true,
    body: Object.freeze({ gravity: 0.3, grip: 1 }),
    /** Light walkers bound along: this far, this long, this high, every so often (ms). */
    bound: Object.freeze({ reach: Object.freeze([8, 13]), ms: Object.freeze([1700, 2300]), rise: 3.2, maxHeight: 7, everyMs: Object.freeze([2200, 5200]), from: 14 }),
    /** A blast lifts what it does not kill (upward m/s by armour), and there it hangs. */
    loft: Object.freeze({ least: 8, up: Object.freeze({ light: 10.5, medium: 9 }), away: 4, most: 7000 }),
    /** Damage to a unit in the air. */
    skeet: 1.5,
    /** The engine is broken: share of its health one in the air loses, and how long the others reel. */
    fall: Object.freeze({ share: 0.6, reelMs: 1600 }),
  }),
  litany({
    id: 'helium', name: 'HELIUM CHOIR', rule: 'HALF THE SIZE, TWICE AS MANY · THEY POP',
    avoid: Object.freeze(['miniboss', 'boss', 'finale']),
    /** Scale, health, damage by armour; everybody runs. */
    size: Object.freeze({ light: 0.55, medium: 0.6, heavy: 0.7, siege: 0.8 }),
    hp: 0.45, damage: 0.65, pace: 1.35, more: 1.7,
  }),
  litany({
    id: 'giants', name: 'GIANTS’ MASS', rule: 'A THIRD OF THEM, TWICE THE HEIGHT · AIM FOR THE CORE',
    avoid: Object.freeze(['miniboss', 'boss', 'finale', 'air']),
    size: Object.freeze({ light: 2.3, medium: 2, heavy: 1.45, siege: 1.2 }),
    hp: Object.freeze({ light: 3, medium: 2.6, heavy: 1.9, siege: 1.5 }), damage: 1.5, pace: 0.82, less: 3,
  }),
  litany({
    id: 'martyrdom', name: 'MARTYRDOM', rule: 'EVERY MACHINE BLOWS WHEN IT DIES · STAND BACK, START A CHAIN',
    avoid: Object.freeze(['air']),
    /** By armour: metres, damage to soldiers, to the neighbours, to structures. */
    blast: Object.freeze({
      light: Object.freeze([3.6, 34, 150, 40]), medium: Object.freeze([4.8, 48, 190, 110]),
      heavy: Object.freeze([6.5, 70, 260, 260]), siege: Object.freeze([9, 95, 340, 420]) }),
    /** From the death to the bang, and how many go off in one tick at most. */
    delayMs: Object.freeze([170, 330]), perTick: 5,
  }),
  litany({
    id: 'vigil', name: 'VIGIL', rule: 'LIGHTS OUT · THEY SHOOT AT MUZZLE FLASHES AND FLARE LIGHT',
    avoid: Object.freeze(['air']),
    /** A unit notices a soldier this near, one who fired within flashMs, and whoever stands in the light of a flare. */
    near: 13, flashMs: 2200,
    flare: Object.freeze({ everyMs: Object.freeze([13000, 19000]), ms: 11000, radius: 24, height: 42 }),
  }),
  litany({
    id: 'hour', name: 'THE HOUR', rule: 'THE BELL TOLLS, THEY KNEEL · SHOOT THEN, THEY RISE FASTER',
    everyMs: 30000, firstMs: 22000,
    /** The bell starts to swing this long before it strikes. */
    swingMs: 3000,
    kneelMs: 3200, open: 1.6, fury: Object.freeze({ pace: 1.5, ms: 7000 }),
    /** They sink to their knees by this share of their height. */
    sink: 0.27,
  }),
  litany({
    id: 'procession', name: 'PROCESSION', rule: 'ONE COLUMN, ONE LANE · DROP THE BANNER, IT HALTS',
    avoid: Object.freeze(['air', 'miniboss', 'boss', 'artillery', 'finale']),
    /** Ranks: how many abreast, metres between two and between two ranks. */
    files: 5, lateral: 1.35, rank: 1.65,
    pace: 3.1, catchUp: 1.9,
    /** It sets off with this many, or this long after the first; it breaks ranks this near the post. */
    gather: 22, gatherMs: 9000, breakAt: 34,
    haltMs: 3500, tempo: 1.62,
  }),
  litany({
    id: 'oil', name: 'HOLY OIL', rule: 'NO GRIP, FOR NOBODY · AND OIL BURNS',
    body: Object.freeze({ gravity: 1, grip: 0.11 }),
    avoid: Object.freeze(['air']),
    /** A walker loses its footing every so often (ms), slides (m/s), lies there, and takes others with it. */
    slipMs: Object.freeze([3800, 11000]), slide: Object.freeze([6.5, 1.1]), lieMs: Object.freeze([700, 1500]), bowl: 1.25, down: 1.35,
    /** An explosion on the ground leaves a fire: metres, ms, damage per second, and the least time between two. */
    fire: Object.freeze({ radius: 3.4, durationMs: 5000, damagePerSecond: 26, everyMs: 900 }),
  }),
]);

export const litanyDef = id => LITANIES.find(def => def.id === id) ?? null;
/** Litanies that suit a wave of that character. */
export const litaniesFor = character => LITANIES.filter(def => !def.avoid.includes(character));
