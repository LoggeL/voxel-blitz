/**
 * DEACON stats and hit volumes. Local space: metres, origin at ground contact, +Y up, forward = -Z.
 *
 * The halo is the brass nimbus behind the head, the reactor core on the spine and the two booster pods
 * under the ring. From the front the ring shows around and above the head, from behind it is all target;
 * shot off, it hangs from its mount and stays plating. The arms zone is the forearms and the carbine's
 * receiver in front of the chest.
 *
 * Spooling and jumping carry the head forward, the stagger kneels the unit down (head at chest height,
 * out in front) and the tumble tips it over backwards, so head, chest and arms only exist in their states.
 */
import { UNIT_STATE as S } from '../wire.js';

const box = (id, min, max, rest = {}) => Object.freeze({ id, min: Object.freeze(min), max: Object.freeze(max), ...rest });
const only = (...states) => ({ states: Object.freeze(states) });
const UPRIGHT = only(S.IDLE, S.MOVE, S.ATTACK, S.SPECIAL, S.CLIMB, S.DYING);
const ON_ITS_AXIS = only(S.IDLE, S.MOVE, S.WINDUP, S.ATTACK, S.SPECIAL, S.JUMP, S.CLIMB, S.DYING);
const KNEELING = only(S.STAGGER);
const TUMBLING = only(S.SPECIAL2);

export default Object.freeze({
  id: 'deacon',
  name: 'DEACON',
  armor: 'medium',
  hp: 250,
  speed: 4.0,
  radius: 0.4,
  height: 2.2,
  nav: 'jetpack',
  flyHeight: 0,
  cost: 7,
  unlockWave: 5,
  maxAlive: 8,
  supply: 56,
  boss: false,
  wallDps: 25,
  zones: Object.freeze([
    box('halo', [-0.37, 1.2, 0.1], [0.37, 2.27, 0.46], { weak: 2.5, hp: 110 }),
    box('head', [-0.16, 1.76, -0.22], [0.16, 2.09, 0.17], UPRIGHT),
    box('head', [-0.16, 1.56, -0.43], [0.16, 1.94, -0.07], only(S.WINDUP)),
    box('head', [-0.16, 1.63, -0.57], [0.16, 2.02, -0.2], only(S.JUMP)),
    box('head', [-0.12, 1.06, -0.73], [0.2, 1.47, -0.3], KNEELING),
    box('head', [-0.16, 1.42, 0.4], [0.16, 1.86, 0.8], TUMBLING),
    box('chest', [-0.5, 1.4, -0.32], [0.5, 1.76, 0.17], ON_ITS_AXIS),
    box('chest', [-0.46, 0.8, -0.52], [0.46, 1.36, 0.12], KNEELING),
    box('chest', [-0.45, 1.02, 0], [0.45, 1.6, 0.62], TUMBLING),
    box('body', [-0.38, 0, -0.3], [0.38, 1.4, 0.28]),
    box('arms', [-0.28, 1.14, -0.62], [0.24, 1.46, -0.3], ON_ITS_AXIS),
  ]),
});
