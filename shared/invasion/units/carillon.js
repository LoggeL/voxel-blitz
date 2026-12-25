/**
 * CARILLON stats and hit volumes. Local space: metres, origin at ground contact, +Y up, forward = -Z.
 * A light tracked carriage with four organ pipes in a cradle that tips up to the sky. The glowing magazine at the
 * back of the turret is the weak point. Pipes shot off and it has no gun, a track shot off and it crawls, both
 * and it sits. The pipes have one box for the march (they lie forward) and one for firing (they stand up).
 */
import { UNIT_STATE as S } from '../wire.js';

const zone = (id, min, max, extra = {}) => Object.freeze({ id, min: Object.freeze(min), max: Object.freeze(max), ...extra });
const during = (...states) => Object.freeze(states);
const TRACK = Object.freeze({ hp: 200, slow: 0.5, stagger: 900, dropOnBreak: true });

export default Object.freeze({
  id: 'carillon',
  name: 'CARILLON',
  armor: 'heavy',
  hp: 720,
  speed: 3,
  turnRate: 1.8,
  radius: 1.5,
  height: 2.9,
  nav: 'heavy',
  flyHeight: 0,
  cost: 14,
  unlockWave: 4,
  /** It has no ascended form. */
  noElite: true,
  maxAlive: 5,
  supply: 120,
  boss: false,
  wallDps: 90,
  zones: Object.freeze([
    zone('core', [-0.62, 1.5, 0.72], [0.62, 2.4, 1.5], { weak: 2.6 }),
    zone('pipes', [-0.52, 1.72, -2.3], [0.52, 2.5, -0.72], { hp: 260, stagger: 1600, dropOnBreak: true, states: during(S.IDLE, S.MOVE, S.STAGGER, S.DYING, S.SPECIAL2) }),
    zone('pipes', [-0.52, 2.1, -1.7], [0.52, 4.1, 0.1], { dropOnBreak: true, states: during(S.WINDUP, S.ATTACK) }),
    zone('turret', [-0.86, 1.34, -0.8], [0.86, 2.75, 0.72]),
    zone('hull', [-0.86, 0.36, -1.75], [0.86, 1.34, 1.75]),
    zone('trackL', [-1.42, 0, -1.8], [-0.86, 1.02, 1.8], TRACK),
    zone('trackR', [0.86, 0, -1.8], [1.42, 1.02, 1.8], TRACK),
  ]),
});
