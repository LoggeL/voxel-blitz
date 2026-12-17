/**
 * CANDLE stats and hit volumes. Local space: metres, origin at ground contact, +Y up, forward = -Z.
 * A small, fast suicide drone: a wax-white body with a brass warhead and two ducted fan pods. The pods
 * are parts: one shot off and it tumbles and misses, both and it falls out of the sky burning.
 */
const zone = (id, min, max, extra) => Object.freeze({ id, min: Object.freeze(min), max: Object.freeze(max), ...extra });

export default Object.freeze({
  id: 'candle',
  name: 'CANDLE',
  armor: 'light',
  hp: 45,
  speed: 12,
  radius: 0.35,
  height: 0.6,
  nav: 'air',
  flyHeight: 7,
  cost: 2,
  unlockWave: 4,
  maxAlive: 24,
  supply: 16,
  boss: false,
  wallDps: 0,
  /** The wave director buys it in bunches of this many (min, max). */
  swarm: Object.freeze([3, 6]),
  zones: Object.freeze([
    zone('body', [-0.14, 0.17, -0.42], [0.14, 0.45, 0.4]),
    zone('wingL', [-0.52, 0.14, -0.2], [-0.14, 0.5, 0.2], { hp: 20, dropOnBreak: true }),
    zone('wingR', [0.14, 0.14, -0.2], [0.52, 0.5, 0.2], { hp: 20, dropOnBreak: true }),
  ]),
});
