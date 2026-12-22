/**
 * The REFECTORY, a walking soup kitchen of the Iron Choir: numbers and names of both sides.
 * Unit def: shared/invasion/units/refectory.js; server: units/behaviors/refectory.js and extras/strider/;
 * client: public/js/invasion/extras/strider/ and units/models/refectory.js.
 *
 * All positions are in the unit's own space: metres, origin on the ground under its middle while it stands, +Y up,
 * forward = -Z. Kneeling the whole body sinks by `BODY.drop`, so the space sinks with it and the feet stand at y = drop.
 */
import { createDeckSpace } from '../../moving-deck.js';

export const REFECTORY_ID = 'refectory';

export const BODY = Object.freeze({
  /** The body tilts around this height. */
  pivotY: 8,
  /** How far it sinks when it goes down, and how far it leans toward the leg it lost (radians across and along). */
  drop: 4.6, roll: 0.1, pitch: 0.035,
  fallMs: 1500, riseMs: 2800,
});

/** Legs in the order of the parts mask: id, side, hip and resting foot (x is outward, z along the body). */
export const LEGS = Object.freeze([['legL1', -1, -6.4, -7.7], ['legL2', -1, 0.6, 0.8], ['legL3', -1, 7, 8.5],
  ['legR1', 1, -6.4, -7.7], ['legR2', 1, 0.6, 0.8], ['legR3', 1, 7, 8.5]]
  .map(([id, side, hipZ, footZ]) => Object.freeze({ id, side, hipZ, footZ })));
export const HIP = Object.freeze({ x: 4.2, y: 7.5, upper: 6.8, lower: 10.5, footX: 9, spread: 3.6, ankle: 0.9 });

export const DECK = Object.freeze({ y: 12, halfX: 5, halfZ: 9 });
/** Cable ladders on both sides: they hang down while it kneels, long enough for the holes it stamps into the ground. */
export const LADDER = Object.freeze({ z: -2.9, x: 5, bottom: BODY.drop - 2.6, halfZ: 1.35 });
/** The lid over the ovens. Open while the oven doors are, while it kneels, and for good once it is shot off. */
export const HATCH = Object.freeze({ x: 0, y: 12.75, z: -5.75, r: 1.35 });
/** The boiler's relief valve: stand beside it. */
export const VALVE = Object.freeze({ x: 0, y: 12, z: 1.25, r: 2.5, seconds: 4 });
export const BOILER = Object.freeze({ burstMs: 5000, radius: 15, damage: 260 });
export const CHIMNEYS = Object.freeze([[-2.75, 6.5], [2.75, 6.5], [0, 7.25]].map(p => Object.freeze(p)));
/** Where the kitchen guard stands. */
export const GUARD_POSTS = Object.freeze([[-3.1, -7.4], [3.4, 1.4], [-2.4, 4.4], [2.6, -7.5]].map(p => Object.freeze(p)));

const side = s => [
  s < 0 ? [-5, 12, -9, -4.5, 12.75, LADDER.z - 1] : [4.5, 12, -9, 5, 12.75, LADDER.z - 1],
  s < 0 ? [-5, 12, LADDER.z + 1, -4.5, 12.75, 9] : [4.5, 12, LADDER.z + 1, 5, 12.75, 9],
].map(([a, b, c, d, e, f]) => [a, b, Math.round(c * 4) / 4, d, e, Math.round(f * 4) / 4]);

export const STRIDER_DECK = createDeckSpace({
  pivotY: BODY.pivotY,
  boxes: [
    [-4, 7, -9, 4, 12, 9], [-5, 11.5, -9, 5, 12, 9],
    // the rungs of the cable ladders: what a climber leans on (it only counts for whoever is on one)
    ...[-5, 4.75].map(x => [x, 2, -4.25, x + 0.25, 11.5, -1.5]),
    ...side(-1), ...side(1), [-5, 12, 8.5, 5, 12.75, 9],
    // the gable over the oven doors, the hatch, the boiler with its wheel, the chimneys, two soup barrels
    [-3, 12, -9.25, 3, 14.5, -8.25], [-5, 12, -9, -3, 12.75, -8.5], [3, 12, -9, 5, 12.75, -8.5],
    [-1.25, 12, -7, 1.25, 12.75, -4.5],
    [-1, 12, 0.5, 1, 13.25, 2],
    ...CHIMNEYS.map(([x, z]) => [x - 0.75, 12, z - 0.75, x + 0.75, 18, z + 0.75]),
    [-4.25, 12, -1.25, -3, 13.25, 0], [3, 12, 3.25, 4.25, 13.25, 4.5],
  ],
  region: { min: [-5.9, 6.6, -9.9], max: [5.9, 21, 9.9] },
  ladders: [-1, 1].map(s => Object.freeze({ minX: s < 0 ? -6.2 : 4.7, maxX: s < 0 ? -4.7 : 6.2,
    minY: LADDER.bottom, maxY: DECK.y + 0.5, minZ: LADDER.z - LADDER.halfZ, maxZ: LADDER.z + LADDER.halfZ, along: 'z' })),
});

/** Wave it may walk in; which one is the match's own (strider/index.js). Never with the BASILICA (10) or the CATHEDRAL (12). */
export const STRIDER_WAVES = Object.freeze([8, 9, 11]);

/** One serving, ms after the doors begin to open. The weak window is `doorMs` .. `openMs`. */
export const SERVE = Object.freeze({
  firstMs: 6000, everyMs: 15000, doorMs: 900, trayMs: 1500, downMs: 2700, stepOffMs: 3300, openMs: 6400, closeMs: 1200, slamMs: 700, capShare: 0.26,
  /** Where the tray comes to rest: ahead of the front, just over the ground. */
  tray: Object.freeze({ z: -13.2, outZ: -11.6, y: 7.2 }),
  maxOwn: 14,
});

/** What it serves, in order; it stays with the last course while it stands in front of the line. */
export const COURSES = Object.freeze([
  Object.freeze({ name: 'SOUP', load: Object.freeze(['acolyte', 'acolyte', 'acolyte']) }),
  Object.freeze({ name: 'FISH', load: Object.freeze(['mite', 'mite', 'mite', 'mite', 'mite']) }),
  Object.freeze({ name: 'ROAST', load: Object.freeze(['hound', 'zealot', 'zealot', 'hound']) }),
  Object.freeze({ name: 'CHEESE', load: Object.freeze(['warden', 'acolyte', 'acolyte', 'scythe']) }),
  Object.freeze({ name: 'PUDDING', load: Object.freeze(['templar', 'zealot', 'zealot', 'zealot']) }),
]);

const ease = x => { const t = x < 0 ? 0 : x > 1 ? 1 : x; return t * t * (3 - 2 * t); };
/** The tray `ms` into a serving, in the unit's space: { y, z } (at rest on its rails inside the oven before and after). */
export function trayAt(ms, drop, out = {}) {
  const S = SERVE, T = S.tray, slide = ease((ms - S.doorMs * 0.7) / (S.trayMs - S.doorMs * 0.7)), sink = ease((ms - S.trayMs) / (S.downMs - S.trayMs));
  const back = ease((ms - S.stepOffMs - 500) / 1500);
  const y = T.y + (drop + 0.45 - T.y) * sink, z = -6 + (T.outZ + 6) * slide + (T.z - T.outZ) * sink;
  out.y = y + (T.y - y) * back; out.z = z + (-6 - z) * ease((back - 0.35) / 0.65);
  return out;
}
