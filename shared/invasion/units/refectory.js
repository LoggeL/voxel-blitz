/**
 * REFECTORY stats and hit volumes. Local space: metres, origin at ground contact, +Y up, forward = -Z.
 *
 * A dining hall on six legs, 18 m to the chimney tops, whose roof soldiers can stand on (shared/invasion/extras/strider.js
 * holds the measures). Its health is the ovens behind the front doors: the weak core, open while it serves (SPECIAL) and
 * while it is down on its knees (SPECIAL2). Legs, broadside guns and the lid on the roof have their own health.
 * The other way to end it is through the roof: the hatch or the valve of its boiler.
 */
import { UNIT_STATE } from '../wire.js';
import { CHIMNEYS, LEGS } from '../extras/strider.js';

const box = (id, min, max, extra = {}) => Object.freeze({ id, min: Object.freeze(min), max: Object.freeze(max), ...extra });
const { IDLE, MOVE, WINDUP, ATTACK, SPECIAL, STAGGER, JUMP, CLIMB, DYING, SPECIAL2 } = UNIT_STATE;
const SHUT = Object.freeze([IDLE, MOVE, WINDUP, ATTACK, STAGGER, JUMP, CLIMB, DYING]);
const part = hp => ({ weak: 1.5, hp, dropOnBreak: true });

export default Object.freeze({
  id: 'refectory',
  name: 'REFECTORY',
  armor: 'siege',
  hp: 15000,
  speed: 1.3,
  turnRate: 0.22,
  radius: 5.5,
  height: 16,
  nav: 'giant',
  flyHeight: 0,
  cost: 130,
  unlockWave: 8,
  maxAlive: 1,
  supply: 1700,
  boss: true,
  wallDps: 900,
  zones: Object.freeze([
    // The shins first: they are what allied bots aim at, then the guns, then the ovens.
    ...LEGS.map(({ id, side, footZ }) => box(id, [side < 0 ? -11.1 : 8.1, 0, footZ * 0.94 - 0.85], [side < 0 ? -8.1 : 11.1, 11.9, footZ * 0.94 + 0.85], part(2400))),
    box('gunL', [-6.6, 8.3, 2.3], [-4, 10.7, 5.3], part(1500)),
    box('gunR', [4, 8.3, 2.3], [6.6, 10.7, 5.3], part(1500)),
    // `closed` 1: what a hit does while the doors are still moving is the behavior's decision.
    box('oven', [-2.5, 7.4, -9.2], [2.5, 11, -8.2], { weak: 3, states: Object.freeze([SPECIAL, SPECIAL2]), closed: 1 }),
    box('doors', [-2.6, 7.3, -9.7], [2.6, 11.1, -9.2], { states: SHUT }),
    box('hatch', [-1.3, 12, -7.05], [1.3, 13, -4.45], { hp: 700, dropOnBreak: true }),
    // The hall, its front around the doors, the roof's edge.
    box('hull', [-4, 7, -8.2], [4, 11.5, 9]),
    box('hull', [-4, 7, -9.3], [-2.5, 11.5, -8.2]),
    box('hull', [2.5, 7, -9.3], [4, 11.5, -8.2]),
    box('hull', [-5, 11.4, -9], [5, 11.95, 9]),
    box('gable', [-3, 11.95, -9.3], [3, 14.6, -8.3]),
    box('boiler', [-1.05, 11.95, 0.5], [1.05, 13.5, 2.05]),
    ...CHIMNEYS.map(([x, z]) => box('chimney', [x - 0.75, 11.95, z - 0.75], [x + 0.75, 18, z + 0.75])),
    // The thighs between hall and knees.
    ...LEGS.map(({ side, hipZ }) => box('thigh', [side < 0 ? -8.1 : 4, 8.2, hipZ - 0.7], [side < 0 ? -4 : 8.1, 11.2, hipZ + 0.7])),
  ]),
});
