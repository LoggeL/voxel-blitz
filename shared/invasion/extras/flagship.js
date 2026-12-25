/**
 * REQUIEM, the battleship of the Iron Choir: every number and name both sides use.
 * Server: server/modes/conquest/invasion/extras/flagship/, client: public/js/invasion/extras/flagship/,
 * unit: shared/invasion/units/requiem.js, page: docs/invasion-extras/flagship.md.
 *
 * Until the last wave it is one of the ships that cross the sky behind the front. Then it comes down to the CATHEDRAL
 * and lies broadside over the field: three main guns that shell what the soldiers have built and whoever stands
 * still, an eye under the keel that burns a line across the trench, flak against aircraft, and drop pods.
 * It falls when its health is gone or when all three guns are.
 *
 * Model space as for every unit: metres, forward -Z, right +X, y 0 at the lowest point (the gun houses).
 *
 * inv_fx (all numbers rounded to two decimals)
 *   ['x_flagship_come']                                  it leaves the fleet
 *   ['x_flagship_gun', gun, x, y, z, ms]                 gun 0..2 fires at (x, y, z); a `lob` row flies the shell
 *   ['x_flagship_eye', x0, z0, x1, z1, chargeMs, sweepMs]  the eye opens and will burn along this line
 *   ['x_flagship_blind', ms]                             the open eye was hit hard enough: nothing fires for ms
 *   ['x_flagship_shut']                                  the eye closes
 *   ['x_flagship_lost', gun, guns left]                  a gun house is gone, and the ship still flies
 *   ['x_flagship_near', step]                            it comes closer and lower
 *   ['x_flagship_down', x, z, ms, player id | '']        it goes down: where the middle will hit
 *   ['x_flagship_crash', x, y, z, yaw256]
 * match.conquest.invasion.x.flagship (only while it is there): { n, p: PHASE }
 */
const freeze = Object.freeze;
const list = (...rows) => freeze(rows.map(row => freeze(row)));

export const PHASE = freeze({ COME: 1, FIGHT: 2, SINK: 3 });

export const PARTS = freeze({
  /** The gun houses hang under the keel. */
  guns: list({ id: 'gunA', x: 0, y: 3.1, z: -30 }, { id: 'gunB', x: 0, y: 3.1, z: -15 }, { id: 'gunC', x: 0, y: 3.1, z: 26 }),
  /** From the pivot of a gun to its muzzles. */
  muzzle: freeze({ ahead: 8.4, side: 1.15 }),
  flaks: list({ id: 'flakP', x: -12, y: 12.6, z: 10 }, { id: 'flakS', x: 12, y: 12.6, z: -4 }),
  eye: freeze({ id: 'eye', x: 0, y: 3.4, z: 5 }),
});

export const FLAGSHIP = freeze({
  unit: 'requiem', name: 'REQUIEM',
  /** In the last wave: with this push (counted from 0), or as soon as the CATHEDRAL has only this share of its health left. */
  push: 3, bossBelow: 0.45, delayMs: 2500,
  /** In the encore: in wave `from` and every `every` waves after it, so long after the assault has begun. */
  encore: freeze({ from: 17, every: 6, afterMs: 40000 }),
  /** Health of body and guns per human beyond the first, on top of the difficulty. */
  hpPerHuman: 0.5,

  course: freeze({
    /** Metres east of the front post and over it; where it comes from; how long that takes. */
    ahead: 84, height: 33, from: freeze({ ahead: 205, up: 74 }), arriveS: 17,
    /** It drifts this far along the front to each side, once back and forth in `swayS`; m/s it follows the front with. */
    sway: 40, swayS: 96, speed: 7,
    /** The longer it takes, the closer it comes: every `nearS`, `near` metres and `lower` metres down, `steps` times. */
    nearS: 60, near: 10, lower: 2.5, steps: 4,
  }),
  gun: freeze({
    firstMs: 3500, everyMs: 9000, staggerMs: 1100, shells: 2, gapMs: 260, flightMs: 3400,
    radius: 6.5, damage: 92, structureDamage: 950, terrain: 2.2, spread: 5,
    /** This share of the shots goes at what was built, up to `rear` metres behind the post: this is long range. */
    built: 0.55, rear: 110, deployClear: 8,
    /** What a building is worth to it; everything else counts `other`. */
    worth: freeze({ mortar: 4, trebuchet: 4, railgun: 4, atturret: 2.5, mgturret: 2, tesla: 2, flame: 1.5, wreckarm: 2, other: 0.35 }),
    /** Its loss costs the ship this share of its health. */
    share: 0.08,
  }),
  eye: freeze({
    firstMs: 15000, everyMs: 36000, chargeMs: 6500, sweepMs: 4200,
    /** Half the length of the line it burns, metres between two bursts of it, metres in front of the post. */
    half: 32, step: 4.4, ahead: freeze([2, 16]),
    radius: 4.4, damage: 84, structureDamage: 620, terrain: 1.4,
    /** Damage into the open eye that blinds the ship, for how long, and the share of its health that costs. */
    break: 1000, blindMs: 8000, share: 0.07,
  }),
  flak: freeze({
    range: 135, scanMs: 400, lockMs: 1200, burstMs: 2400, gapMs: 90, restMs: 2800, damage: 18, spread: 0.016, velocity: 220,
    /** m off the aircraft at the start of a burst, what is left at its end, how long that takes, m/s of a jink that throws it wide again. */
    wide: 11, tight: 1.6, settleS: 2, jink: 26,
    fuse: freeze({ every: 8, damage: 30, radius: 6, scatter: 5 }),
  }),
  pods: freeze({
    firstMs: 12000, everyMs: 23000, base: 6, perHuman: 1, max: 10,
    /** None while more than this many units are on the field. */
    below: 12, belowPerHuman: 5, load: freeze(['acolyte', 'zealot', 'acolyte', 'scythe', 'warden']),
    ahead: freeze([18, 42]), across: 52,
  }),
  emp: freeze({ ms: 6000 }),
  crash: freeze({ ms: 9000, drift: 24, sunk: 3.5, blasts: 9, radius: 8, damage: 130, structureDamage: 900, units: 1400, spanMs: 1500, half: 40 }),
});
