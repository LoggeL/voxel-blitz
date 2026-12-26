/**
 * REQUIEM, the battleship of the Iron Choir: every number and name both sides use.
 * Server: server/modes/conquest/invasion/extras/flagship/, client: public/js/invasion/extras/flagship/,
 * unit: shared/invasion/units/requiem.js, page: docs/invasion-extras/flagship.md.
 *
 * A lone vanguard descends from the fleet in Wave 9; in the Wave 12 finale a two-ship battle squadron joins the
 * CATHEDRAL across the flanks. Each ship lies broadside over the field: three main guns that shell defenses and
 * exposed soldiers, an eye under the keel whose thermal laser slices straight through terrain voxels and walls,
 * flak against aircraft, and drop pods. It falls when its health is gone or when all three guns are.
 *
 * Model space as for every unit: metres, forward -Z, right +X, y 0 at the lowest point (the gun houses).
 *
 * inv_fx (all numbers rounded to two decimals; trailing `n` is the ship's unit number)
 *   ['x_flagship_come', n]                                    it leaves the fleet
 *   ['x_flagship_gun', gun, x, y, z, ms, n]                   gun 0..2 fires at (x, y, z); a `lob` row flies the shell
 *   ['x_flagship_eye', x0, z0, x1, z1, chargeMs, sweepMs, n]  the eye opens and will carve along this line
 *   ['x_flagship_blind', ms, n]                               the open eye was hit hard enough: nothing fires for ms
 *   ['x_flagship_shut', n]                                    the eye closes
 *   ['x_flagship_lost', gun, guns left, n]                    a gun house is gone, and the ship still flies
 *   ['x_flagship_near', step, n]                              it comes closer and lower
 *   ['x_flagship_down', x, z, ms, player id | '', n]          it goes down: where the middle will hit
 *   ['x_flagship_crash', x, y, z, yaw256, n]
 * match.conquest.invasion.x.flagship (only while at least one is there):
 *   { n, p: PHASE, ships: [{ n, p: PHASE, tag? }, ...] }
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
  /** Early solo raid: Wave 9 (at push index 1) so players meet and learn the battleship before the finale. */
  vanguard: freeze({ wave: 9, push: 1, hpFactor: 0.78 }),
  /**
   * In the last wave (Wave 12): a two-ship battle squadron. Ship I descends on `push` (Push 2),
   * Ship II joins on `secondPush` (Push 4) or as soon as the CATHEDRAL drops below `bossBelow` HP or Ship I falls.
   */
  push: 1, secondPush: 3, bossBelow: 0.5, delayMs: 2200,
  finaleShips: 2, finaleHpFactor: 0.85, maxShips: 3,
  /** Formation slots relative to the front post: 0 solo center, 1 north flank, 2 south flank, 3 high rear center. */
  slots: list(
    { ahead: 0, up: 0, z: 0, sway: 36 },
    { ahead: -6, up: -2, z: -62, sway: 12 },
    { ahead: 14, up: 6, z: 62, sway: 12 },
    { ahead: 24, up: 12, z: 0, sway: 20 },
  ),
  /** In the encore: in wave `from` and every `every` waves after it; from `pairFrom` on, two ships descend. */
  encore: freeze({ from: 17, every: 6, afterMs: 36000, pairFrom: 23, pairGapMs: 28000 }),
  /** Health of body and guns per human beyond the first, on top of the difficulty. */
  hpPerHuman: 0.5,

  course: freeze({
    /** Metres east of the front post and over it; where it comes from; how long that takes. */
    ahead: 74, height: 29, from: freeze({ ahead: 195, up: 68 }), arriveS: 14,
    /** It drifts this far along the front to each side, once back and forth in `swayS`; m/s it follows the front with. */
    sway: 36, swayS: 88, speed: 7.5,
    /** The longer it takes, the closer it comes: every `nearS`, `near` metres and `lower` metres down, `steps` times. */
    nearS: 45, near: 10, lower: 2.5, steps: 4,
  }),
  gun: freeze({
    firstMs: 2400, everyMs: 7200, staggerMs: 950, shells: 2, gapMs: 240, flightMs: 2900,
    radius: 7.0, damage: 104, structureDamage: 1200, terrain: 2.8, spread: 4.5,
    /** This share of the shots goes at what was built, up to `rear` metres behind the post: this is long range. */
    built: 0.58, rear: 110, deployClear: 8,
    /** What a building is worth to it; everything else counts `other`. */
    worth: freeze({ mortar: 4, trebuchet: 4, railgun: 4, atturret: 2.5, mgturret: 2, tesla: 2, flame: 1.5, wreckarm: 2, other: 0.35 }),
    /** Its loss costs the ship this share of its health. */
    share: 0.08,
  }),
  eye: freeze({
    firstMs: 9000, everyMs: 23000, chargeMs: 4800, sweepMs: 4600,
    /** Half the length of the line it burns, metres between explosive bursts, metres in front of the post. */
    half: 34, step: 3.4, ahead: freeze([2, 16]),
    radius: 4.8, damage: 105, structureDamage: 1050, terrain: 2.4,
    /** Continuous voxel-cutting laser pass: step along the line, trench half-width, max ground depth, tall obstacle slice height. */
    cutStep: 1.0, cutRadius: 1.45, cutDepth: 2, cutHeight: 16, cutBudget: 56,
    cutStructureDamage: 480, cutBeamDamage: 38, postClear: 4.5,
    /** Damage into the open eye that blinds the ship, for how long, and the share of its health that costs. */
    break: 1000, blindMs: 8000, share: 0.07,
  }),
  flak: freeze({
    range: 145, scanMs: 360, lockMs: 1100, burstMs: 2500, gapMs: 85, restMs: 2400, damage: 20, spread: 0.015, velocity: 225,
    /** m off the aircraft at the start of a burst, what is left at its end, how long that takes, m/s of a jink that throws it wide again. */
    wide: 11, tight: 1.5, settleS: 1.8, jink: 26,
    fuse: freeze({ every: 7, damage: 34, radius: 6.4, scatter: 4.8 }),
  }),
  pods: freeze({
    firstMs: 11000, everyMs: 22000, base: 6, perHuman: 1, max: 10,
    /** None while more than this many units are on the field. */
    below: 12, belowPerHuman: 5, load: freeze(['acolyte', 'zealot', 'acolyte', 'scythe', 'warden']),
    ahead: freeze([18, 42]), across: 52,
  }),
  emp: freeze({ ms: 6000 }),
  crash: freeze({ ms: 9000, drift: 24, sunk: 3.5, blasts: 9, radius: 8, damage: 130, structureDamage: 900, units: 1400, spanMs: 1500, half: 40 }),
});
