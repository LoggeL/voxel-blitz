/** SCYTHE stats and hit volumes. Local space: metres, origin at ground contact, +Y up, forward = -Z. */
import { UNIT_STATE as S } from '../wire.js';

const box = (id, min, max, extra = {}) => Object.freeze({ id, min: Object.freeze(min), max: Object.freeze(max), ...extra });
// The blades are up beside the head only here; in every other state they hang, trail or cut low.
const RAISED = Object.freeze([S.WINDUP, S.JUMP]);
// Sprint, prowl, leap slam and dug-in bend the chest and helmet out ahead of the upright body volume.
const LEANING = Object.freeze([S.MOVE, S.ATTACK, S.STAGGER]);
export default Object.freeze({
  id: 'scythe',
  name: 'SCYTHE',
  armor: 'light',
  hp: 160,
  speed: 6.0,
  radius: 0.38,
  height: 2.0,
  nav: 'infantry',
  flyHeight: 0,
  cost: 3,
  unlockWave: 2,
  maxAlive: 24,
  supply: 24,
  boss: false,
  wallDps: 50,
  zones: Object.freeze([
    // One volume for every pose: the drawn core moves between 1.0 m (sprint, leap slam) and 1.5 m (upright).
    // Two state-gated volumes would shadow each other, since the nearest weak box takes the ray.
    box('core', [-0.16, 0.99, -0.56], [0.16, 1.5, -0.14], { weak: 2.5 }),
    // The raised blade beside the head. A blade only takes damage while it is raised (see the behavior);
    // shooting one off staggers the unit out of its attack.
    box('bladeR', [0.38, 1.6, -0.6], [0.86, 2.45, 0.28], { hp: 50, stagger: 1300, states: RAISED, dropOnBreak: true }),
    box('bladeL', [-0.86, 1.6, -0.6], [-0.38, 2.45, 0.28], { hp: 50, stagger: 1300, states: RAISED, dropOnBreak: true }),
    box('head', [-0.16, 1.5, -0.54], [0.16, 1.95, -0.3], { states: LEANING }),
    box('chest', [-0.27, 0.97, -0.56], [0.27, 1.52, -0.32], { states: LEANING }),
    box('body', [-0.38, 0, -0.32], [0.38, 2.0, 0.3]),
  ]),
});
