/** VIGIL stats and hit volumes (stub). Local space: metres, origin at ground contact, +Y up, forward = -Z. */
const zone = (id, min, max, extra = {}) => Object.freeze({ id, min: Object.freeze(min), max: Object.freeze(max), ...extra });

export default Object.freeze({
  id: 'vigil',
  name: 'VIGIL',
  armor: 'medium',
  hp: 900,
  speed: 0,
  radius: 1.1,
  height: 2.6,
  nav: 'infantry',
  flyHeight: 0,
  cost: 8,
  unlockWave: 99,
  maxAlive: 12,
  supply: 70,
  boss: false,
  /** An emplacement: it never moves and does not count toward a wave. */
  static: true,
  wallDps: 0,
  zones: Object.freeze([
    zone('hull', [-0.8, 0, -0.8], [0.8, 2.6, 0.8]),
  ]),
});
