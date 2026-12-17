/**
 * MOTH stats and hit volumes. Local space: metres, origin at ground contact, +Y up, forward = -Z.
 * No weak point. The two ducted fan wings are parts: shoot one off and the drone limps (slow, low, no more
 * dives), shoot both and it spins out of the sky.
 * Zones only turn with the yaw, so they leave room for the nose-down pose of the zap. In the dive the
 * tail, legs and hindwings fold up behind the body and have their own boxes; the drone spinning down
 * takes no damage and only its body still stops shots.
 */
import { UNIT_STATE as S } from '../wire.js';

const zone = (id, min, max, extra) => Object.freeze({ id, min: Object.freeze(min), max: Object.freeze(max), ...extra });
const DIVING = Object.freeze([S.WINDUP, S.SPECIAL]);
const LEVEL = Object.freeze(Object.values(S).filter(s => s !== S.DYING && !DIVING.includes(s)));
const FLYING = Object.freeze(Object.values(S).filter(s => s !== S.DYING));

export default Object.freeze({
  id: 'moth',
  name: 'MOTH',
  armor: 'light',
  hp: 60,
  speed: 9.0,
  radius: 0.5,
  height: 0.8,
  nav: 'air',
  flyHeight: 9,
  cost: 3,
  unlockWave: 2,
  maxAlive: 16,
  supply: 24,
  boss: false,
  wallDps: 0,
  zones: Object.freeze([
    zone('head', [-0.15, 0.18, -0.39], [0.15, 0.6, -0.04], { states: FLYING }),
    zone('body', [-0.13, 0.25, -0.14], [0.13, 0.55, 0.19]),
    zone('tail', [-0.09, 0.15, 0.15], [0.09, 0.52, 0.45], { states: LEVEL }),
    zone('legs', [-0.35, -0.05, -0.11], [0.35, 0.28, 0.1], { states: LEVEL }),
    // In flight the legs trail behind.
    zone('legsTrail', [-0.21, 0, 0.1], [0.21, 0.29, 0.28], { states: Object.freeze([S.MOVE]) }),
    zone('tailUp', [-0.1, 0.52, 0.02], [0.1, 0.79, 0.31], { states: DIVING }),
    zone('legsUp', [-0.27, 0.32, 0.1], [0.27, 0.6, 0.42], { states: DIVING }),
    zone('wingL', [-0.55, 0.28, -0.19], [-0.13, 0.78, 0.15], { hp: 20, stagger: 700, states: FLYING, dropOnBreak: true }),
    zone('wingR', [0.13, 0.28, -0.19], [0.55, 0.78, 0.15], { hp: 20, stagger: 700, states: FLYING, dropOnBreak: true }),
  ]),
});
