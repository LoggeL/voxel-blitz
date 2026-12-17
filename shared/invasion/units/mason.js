/** MASON stats and hit volumes (stub). Local space: metres, origin at ground contact, +Y up, forward = -Z. */
const zone = (id, min, max, extra = {}) => Object.freeze({ id, min: Object.freeze(min), max: Object.freeze(max), ...extra });

export default Object.freeze({
  id: 'mason',
  name: 'MASON',
  armor: 'medium',
  hp: 520,
  speed: 3.2,
  radius: 0.9,
  height: 2.6,
  nav: 'infantry',
  flyHeight: 0,
  cost: 8,
  unlockWave: 99,
  maxAlive: 6,
  supply: 90,
  boss: false,
  wallDps: 40,
  zones: Object.freeze([
    zone('hull', [-0.7, 0, -0.7], [0.7, 2.6, 0.7]),
  ]),
});
