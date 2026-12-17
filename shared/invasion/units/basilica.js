/** BASILICA stats and hit volumes (stub). Local space: metres, origin at ground contact, +Y up, forward = -Z. */
const zone = (id, min, max, extra = {}) => Object.freeze({ id, min: Object.freeze(min), max: Object.freeze(max), ...extra });

export default Object.freeze({
  id: 'basilica',
  name: 'BASILICA',
  armor: 'siege',
  hp: 30000,
  speed: 1.3,
  radius: 6.5,
  height: 14,
  nav: 'giant',
  flyHeight: 0,
  cost: 260,
  unlockWave: 99,
  maxAlive: 1,
  supply: 2200,
  boss: true,
  wallDps: 900,
  zones: Object.freeze([
    zone('hull', [-3.5, 0, -5.5], [3.5, 14, 5.5]),
  ]),
});
