/**
 * HOUND stats and hit volumes. Local space: metres, origin at ground contact, +Y up, forward = -Z.
 * The two leg pairs are parts: lose either and it is lame (slower, no more pounces or wall leaps, it only bites).
 * They exist while it is on the ground; in a pounce the legs stream out in boxes of their own.
 */
import { UNIT_STATE as S } from '../wire.js';

// The body drops 0.25 m when the hound gathers itself (WINDUP), and the core with it: one weak box per pose.
const UPRIGHT = Object.freeze([S.IDLE, S.MOVE, S.ATTACK, S.SPECIAL, S.STAGGER, S.JUMP, S.CLIMB, S.DYING, S.SPECIAL2]);
// The skull drops into the crouch, lunges with the bite and points up a climb; in a jump the legs stream fore and aft.
const when = (...states) => Object.freeze({ states: Object.freeze(states) });
const LEVEL_HEAD = when(S.IDLE, S.MOVE, S.SPECIAL, S.STAGGER, S.JUMP, S.DYING, S.SPECIAL2);
const GROUNDED = when(S.IDLE, S.MOVE, S.WINDUP, S.ATTACK, S.SPECIAL, S.STAGGER, S.CLIMB, S.DYING, S.SPECIAL2);
const AIRBORNE = when(S.JUMP);
const zone =(id, min, max, extra = {}) => Object.freeze({ id, min: Object.freeze(min), max: Object.freeze(max), ...extra });

export default Object.freeze({
  id: 'hound',
  name: 'HOUND',
  armor: 'light',
  hp: 190,
  speed: 8.5,
  radius: 0.5,
  height: 1.2,
  nav: 'leaper',
  flyHeight: 0,
  cost: 5,
  unlockWave: 4,
  maxAlive: 14,
  supply: 40,
  boss: false,
  wallDps: 30,
  zones: Object.freeze([
    // The burning orb in its cage where the neck meets the back.
    zone('core', [-0.16, 0.99, -0.64], [0.16, 1.27, -0.27], { weak: 2.5, states: UPRIGHT }),
    zone('core_low', [-0.17, 0.62, -0.58], [0.17, 1.02, -0.14], { weak: 3, states: Object.freeze([S.WINDUP]) }),
    zone('head', [-0.15, 0.8, -1.19], [0.15, 1.13, -0.66], LEVEL_HEAD),
    zone('head_low', [-0.17, 0.36, -1.09], [0.17, 0.78, -0.58], when(S.WINDUP)),
    zone('head_bite', [-0.17, 0.53, -1.38], [0.17, 1.08, -0.74], when(S.ATTACK)),
    zone('head_climb', [-0.17, 1.17, -1.13], [0.17, 1.45, -0.58], when(S.CLIMB)),
    // Wide enough for the shoulder and haunch plates.
    zone('body', [-0.35, 0.48, -0.66], [0.35, 1.07, 0.7]),
    zone('tail', [-0.07, 0.84, 0.7], [0.07, 1.21, 1.36]),
    zone('legsF', [-0.38, 0, -0.58], [0.38, 0.48, 0.05], { ...GROUNDED, hp: 45, stagger: 600, slow: 0.7, dropOnBreak: true }),
    zone('legsR', [-0.38, 0, 0.05], [0.38, 0.48, 0.68], { ...GROUNDED, hp: 45, stagger: 600, slow: 0.7, dropOnBreak: true }),
    // Outside x +-0.18, so the stretched front legs do not shield the core from the front.
    zone('legs_air_fr', [0.18, 0.38, -1.36], [0.39, 0.92, -0.58], AIRBORNE),
    zone('legs_air_fl', [-0.39, 0.38, -1.36], [-0.18, 0.92, -0.58], AIRBORNE),
    zone('legs_air_rr', [0.18, 0.2, 0.35], [0.39, 0.9, 1.12], AIRBORNE),
    zone('legs_air_rl', [-0.39, 0.2, 0.35], [-0.18, 0.9, 1.12], AIRBORNE),
  ]),
});
