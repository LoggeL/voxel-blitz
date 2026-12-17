/** MITE stats and hit volumes. Local space: metres, origin at ground contact, +Y up, forward = -Z. */
import { UNIT_STATE as S } from '../wire.js';

const box = (id, min, max, states) => Object.freeze({ id, min: Object.freeze(min), max: Object.freeze(max),
  ...(states && { states: Object.freeze(states) }) });
// On its feet: every pose but CLIMB, which stands the whole frame up against the wall (head up or head down).
const LEVEL = [S.IDLE, S.MOVE, S.WINDUP, S.ATTACK, S.SPECIAL, S.STAGGER, S.JUMP, S.DYING, S.SPECIAL2];
const CLIMB = [S.CLIMB];

export default Object.freeze({
  id: 'mite',
  name: 'MITE',
  armor: 'light',
  hp: 40,
  speed: 6.5,
  radius: 0.4,
  height: 0.6,
  nav: 'climber',
  flyHeight: 0,
  cost: 1,
  unlockWave: 1,
  maxAlive: 60,
  supply: 8,
  boss: false,
  wallDps: 15,
  // No weak point: two rifle hits or three from an SMG kill it anywhere.
  zones: Object.freeze([
    // The part of the abdomen that stays put in every pose, then elytra and front shield around it.
    box('body', [-0.24, 0.12, -0.17], [0.24, 0.56, 0.2]),
    box('shell', [-0.28, 0.1, -0.35], [0.28, 0.61, 0.45], LEVEL),
    box('shell', [-0.28, -0.15, -0.36], [0.28, 0.7, 0.35], CLIMB),
    // Elytra flung open and the tail raised.
    box('shell', [-0.26, 0.3, 0], [0.26, 0.68, 0.57], [S.WINDUP, S.SPECIAL, S.STAGGER, S.JUMP, S.SPECIAL2]),
    // Lantern face. The mandibles under it are a low shelf, raised in a leap or a flare; a bite lunges forward.
    box('head', [-0.19, 0.1, -0.42], [0.19, 0.42, -0.35], LEVEL.filter(s => s !== S.ATTACK)),
    box('head', [-0.25, 0.03, -0.56], [0.25, 0.2, -0.35], [S.IDLE, S.MOVE, S.WINDUP, S.STAGGER, S.DYING]),
    box('head', [-0.28, 0.14, -0.57], [0.28, 0.42, -0.35], [S.SPECIAL, S.JUMP, S.SPECIAL2]),
    box('head', [-0.25, 0, -0.62], [0.25, 0.45, -0.35], [S.ATTACK]),
    // Three legs a side, knees to claws.
    box('legsR', [0.2, 0, -0.45], [0.46, 0.48, 0.51], LEVEL),
    box('legsL', [-0.46, 0, -0.45], [-0.2, 0.48, 0.51], LEVEL),
    box('legsR', [0.2, -0.2, -0.4], [0.45, 0.7, 0.4], CLIMB),
    box('legsL', [-0.45, -0.2, -0.4], [-0.2, 0.7, 0.4], CLIMB),
  ]),
});
