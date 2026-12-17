/** BELLRINGER stats and hit volumes. Local space: metres, origin at ground contact, +Y up, forward = -Z. */
import { UNIT_STATE as S } from '../wire.js';

export default Object.freeze({
  id: 'bellringer',
  name: 'BELLRINGER',
  armor: 'medium',
  hp: 240,
  speed: 4.2,
  radius: 0.45,
  height: 2.3,
  nav: 'infantry',
  flyHeight: 0,
  cost: 7,
  unlockWave: 3,
  maxAlive: 6,
  supply: 48,
  boss: false,
  wallDps: 0,
  // The toll between planting and detonation. Shared: the server runs it, the model swings to it.
  fuse: Object.freeze({ ms: 2500, finalMs: 700, toll: Object.freeze({ firstMs: 520, shrink: 0.8, minMs: 140 }) }),
  // The bell rides on the back and tops out above the helmet. Breaking it sets the charge off (behavior).
  // `body` is the largest box on purpose: bots aim at the largest zone, so a plain kill leaves a dud.
  // The bell box must stay more than 0.25 m behind the chest plate, or a weak zone steals front body shots.
  zones: Object.freeze([
    Object.freeze({ id: 'bell', min: Object.freeze([-0.5, 1.3, -0.15]), max: Object.freeze([0.5, 2.36, 0.74]), weak: 2.5, hp: 150 }),
    Object.freeze({ id: 'head', min: Object.freeze([-0.2, 1.04, -0.58]), max: Object.freeze([0.2, 1.56, -0.15]) }),
    Object.freeze({ id: 'body', min: Object.freeze([-0.46, 0, -0.42]), max: Object.freeze([0.46, 1.45, 0.35]) }),
    Object.freeze({ id: 'armR', min: Object.freeze([0.4, 0.9, -0.6]), max: Object.freeze([0.66, 1.5, -0.02]) }),
    // The free arm hangs and pumps while it runs, and is thrown up beside the bell while it tolls, jumps or climbs.
    // The raised box reaches past x -0.75, or a side shot at it would fall within the bell's weak slack.
    Object.freeze({ id: 'armL', min: Object.freeze([-0.66, 0.6, -0.64]), max: Object.freeze([-0.4, 1.42, -0.02]),
      states: Object.freeze([S.IDLE, S.MOVE, S.STAGGER]) }),
    Object.freeze({ id: 'armLUp', min: Object.freeze([-0.76, 0.95, -0.7]), max: Object.freeze([-0.4, 1.9, 0.06]),
      states: Object.freeze([S.WINDUP, S.SPECIAL, S.SPECIAL2, S.JUMP, S.CLIMB]) }),
  ]),
});
