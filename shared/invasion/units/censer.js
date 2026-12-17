/**
 * CENSER stats and hit volumes. Local space: metres, origin at ground contact, +Y up, forward = -Z.
 * The mortar points forward and up, the burning censer hangs from the crane behind the hull:
 * it is the weak core, and its zone reaches back far enough to hold the coal while it is hauled back
 * for a salvo. Losing the barrel disarms the unit, losing the core leaves it one shell per salvo;
 * both parts disappear from the model, so their boxes go with them. The barrel has a second box for the
 * poses that stand it up and back (salvo, climb, rearing); hits on it resolve to the first `barrel` zone's hp.
 * Each leg is a part too: one gone slows it, two on one side or three in all and it stands where it is (it keeps
 * firing). Core and barrel together stay under its health, so it can live on disarmed.
 */
import { UNIT_STATE as S } from '../wire.js';

const zone = (id, min, max, rest = {}) => Object.freeze({ id, min: Object.freeze(min), max: Object.freeze(max), ...rest });
const during = (...states) => Object.freeze(states);
const LEG = Object.freeze({ hp: 160, slow: 0.75, stagger: 700, dropOnBreak: true });

export default Object.freeze({
  id: 'censer',
  name: 'CENSER',
  armor: 'heavy',
  hp: 620,
  speed: 2.4,
  turnRate: 3.0,
  radius: 1.1,
  height: 2.6,
  nav: 'heavy',
  flyHeight: 0,
  cost: 14,
  unlockWave: 7,
  maxAlive: 4,
  supply: 112,
  boss: false,
  wallDps: 60,
  zones: Object.freeze([
    zone('core', [-0.62, 0.86, 0.86], [0.62, 2.02, 2.22], { weak: 3, hp: 250, stagger: 2600, dropOnBreak: true }),
    zone('barrel', [-0.28, 1.98, -1.02], [0.28, 2.98, -0.12], { hp: 180, stagger: 1400, dropOnBreak: true,
      states: during(S.IDLE, S.MOVE, S.WINDUP, S.SPECIAL, S.STAGGER, S.JUMP, S.DYING, S.SPECIAL2) }),
    zone('barrel', [-0.28, 2.1, -0.64], [0.28, 2.98, 0.18], { dropOnBreak: true,
      states: during(S.WINDUP, S.ATTACK, S.CLIMB, S.SPECIAL2) }),
    zone('body', [-0.88, 0.68, -1.04], [0.88, 1.78, 0.78]),
    zone('turret', [-0.5, 1.78, -0.3], [0.5, 2.24, 0.5]),
    zone('crane', [-0.12, 2.02, 0.5], [0.12, 2.62, 1.42]),
    zone('legFL', [-1.26, 0, -1.3], [-0.62, 1.42, -0.42], LEG),
    zone('legFR', [0.62, 0, -1.3], [1.26, 1.42, -0.42], LEG),
    zone('legRL', [-1.26, 0, 0.32], [-0.62, 1.42, 1.18], LEG),
    zone('legRR', [0.62, 0, 0.32], [1.26, 1.42, 1.18], LEG),
  ]),
});
