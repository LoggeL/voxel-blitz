/**
 * BASILICA stats and hit volumes. Local space: metres, origin at ground contact, +Y up, forward = -Z.
 *
 * A tracked fortress: two long track pods, a nave between them, a west front with the factory gate and two towers
 * that carry the direct-fire guns, and a drum at the stern with the howitzer on it. Its health is the factory.
 * The three guns are weak parts with their own health (boss bar pips); a shot-off gun takes its box with it.
 * The gate leaves exist except while the gate stands open (SPECIAL): then the furnace behind them is the weak core.
 */
import { UNIT_STATE } from '../wire.js';

const box = (id, min, max, extra = {}) => Object.freeze({ id, min: Object.freeze(min), max: Object.freeze(max), ...extra });
const { IDLE, MOVE, WINDUP, ATTACK, SPECIAL, STAGGER, JUMP, CLIMB, DYING, SPECIAL2 } = UNIT_STATE;
const SHUT = Object.freeze([IDLE, MOVE, WINDUP, ATTACK, STAGGER, JUMP, CLIMB, DYING, SPECIAL2]);
const gun = (hp = 2200) => ({ weak: 1.5, hp, dropOnBreak: true });

export default Object.freeze({
  id: 'basilica',
  name: 'BASILICA',
  armor: 'siege',
  // Drained by the open factory core, and at a share by explosives on the plating; the guns have their own health.
  hp: 20000,
  speed: 1.2,
  turnRate: 0.3,
  radius: 6.5,
  height: 14.2,
  nav: 'giant',
  flyHeight: 0,
  cost: 260,
  unlockWave: 10,
  maxAlive: 1,
  supply: 2200,
  boss: true,
  wallDps: 900,
  zones: Object.freeze([
    // The weak parts first: allied bots aim at the first weak zones that are not destroyed, guns before the core.
    box('gunL', [-6.05, 10.1, -10.2], [-3.05, 12.55, -6], gun()),
    box('gunR', [3.05, 10.1, -10.2], [6.05, 12.55, -6], gun()),
    box('howitzer', [-2.55, 11.25, 2.5], [2.55, 14.2, 8.1], gun(2800)),
    // `closed` 1: what a hit on the furnace does while the gate is shut or still moving is the behavior's decision.
    box('core', [-2.05, 2.15, -8.7], [2.05, 6.05, -6.5], { weak: 3, states: Object.freeze([SPECIAL]), closed: 1 }),
    box('gate', [-2.4, 1.75, -10.05], [2.4, 6.65, -9.0], { states: SHUT }),
    // The west front around the gate, its gable and the two towers under the guns.
    box('hull', [-3.55, 0.9, -9.75], [-2.4, 8.7, -6.2]),
    box('hull', [2.4, 0.9, -9.75], [3.55, 8.7, -6.2]),
    box('hull', [-2.4, 6.65, -9.75], [2.4, 10.7, -6.2]),
    box('hull', [-2.4, 0.9, -9.6], [2.4, 1.75, -6.2]),
    box('tower', [-5.8, 3.4, -9.9], [-3.55, 10.1, -6]),
    box('tower', [3.55, 3.4, -9.9], [5.8, 10.1, -6]),
    // Nave, the aisles over the tracks, the drum at the stern.
    box('hull', [-3.55, 0.9, -6.2], [3.55, 9.6, 9.4]),
    box('aisle', [-5.7, 3.4, -6], [-3.55, 6.9, 8.6]),
    box('aisle', [3.55, 3.4, -6], [5.7, 6.9, 8.6]),
    box('drum', [-3.05, 9.6, 2.1], [3.05, 11.25, 8.5]),
    // The track pods.
    box('trackL', [-6.35, 0, -9.9], [-3.55, 3.4, 9.9]),
    box('trackR', [3.55, 0, -9.9], [6.35, 3.4, 9.9]),
  ]),
});
