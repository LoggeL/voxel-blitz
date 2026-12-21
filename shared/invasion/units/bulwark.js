/**
 * BULWARK stats and hit volumes. Local space: metres, origin at ground contact, +Y up, forward = -Z.
 * A point-defence gun that shoots rockets, missiles, grenades and slow shells out of the air
 * (behaviors/bulwark.js); it never fires at soldiers. The amber lens above the barrels is the weak point,
 * and a burst into it makes the gun lose its track for a few seconds.
 */
const zone = (id, min, max, extra = {}) => Object.freeze({ id, min: Object.freeze(min), max: Object.freeze(max), ...extra });

export default Object.freeze({
  id: 'bulwark',
  name: 'BULWARK',
  armor: 'medium',
  hp: 560,
  speed: 0,
  radius: 1.0,
  height: 3.9,
  nav: 'infantry',
  flyHeight: 0,
  cost: 9,
  unlockWave: 99,
  maxAlive: 6,
  supply: 80,
  boss: false,
  /** An emplacement: it never moves and does not count toward a wave. */
  static: true,
  wallDps: 0,
  zones: Object.freeze([
    zone('core', [-0.42, 3.05, -0.42], [0.42, 3.9, 0.42], { weak: 2 }),
    zone('head', [-0.78, 2.2, -0.78], [0.78, 3.05, 0.78]),
    zone('column', [-0.42, 0.7, -0.42], [0.42, 2.2, 0.42]),
    zone('base', [-1.0, 0, -1.0], [1.0, 0.7, 1.0]),
  ]),
});
