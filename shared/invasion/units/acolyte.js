/**
 * ACOLYTE stats and hit volumes. Local space: metres, origin at ground contact, +Y up, forward = -Z.
 *
 * The chest core is the weak point. A running frame leans it forward and down, a kneeling one carries
 * it about 0.45 m lower, so the core boxes are open only in their own states. Head and body have their
 * own boxes on the knee (SPECIAL), plus the forward knee, the trailing shin and the levelled barrels.
 * The `gun` box exists only while the rifle is raised standing (WINDUP, ATTACK; carried, it hangs across
 * the body); shooting it off disarms the unit, drops the `gun` model part and removes the box.
 */
import { UNIT_STATE as S } from '../wire.js';

const box = (id, min, max, rest = {}) => Object.freeze({ id, min: Object.freeze(min), max: Object.freeze(max), ...rest });
const UPRIGHT = Object.freeze([S.IDLE, S.MOVE, S.WINDUP, S.ATTACK, S.STAGGER, S.JUMP, S.CLIMB, S.SPECIAL2]);
const STANDING = Object.freeze([...UPRIGHT, S.DYING]);
const RUNNING = Object.freeze([S.MOVE]);
const KNEELING = Object.freeze([S.SPECIAL]);
const RAISED = Object.freeze([S.WINDUP, S.ATTACK]);

export default Object.freeze({
  id: 'acolyte',
  name: 'ACOLYTE',
  armor: 'light',
  hp: 110,
  speed: 3.6,
  radius: 0.35,
  height: 1.9,
  nav: 'infantry',
  flyHeight: 0,
  cost: 2,
  unlockWave: 1,
  maxAlive: 48,
  supply: 16,
  boss: false,
  wallDps: 25,
  zones: Object.freeze([
    box('core', [-0.11, 1.17, -0.37], [0.18, 1.47, -0.2], { weak: 2.5, states: UPRIGHT }),
    box('coreRun', [-0.11, 1.07, -0.39], [0.11, 1.17, -0.22], { weak: 2.5, states: RUNNING }),
    box('coreKneel', [-0.06, 0.73, -0.38], [0.2, 0.97, -0.16], { weak: 2.5, states: KNEELING }),
    box('gun', [0.1, 1.33, -1.09], [0.28, 1.53, -0.42], { hp: 40, stagger: 900, states: RAISED, dropOnBreak: true }),
    box('head', [-0.18, 1.55, -0.28], [0.21, 1.95, 0.21], { states: STANDING }),
    box('body', [-0.37, 0.95, -0.28], [0.37, 1.58, 0.28], { states: STANDING }),
    box('legs', [-0.26, 0, -0.22], [0.26, 0.95, 0.24]),
    box('gunKneel', [0.13, 0.94, -1.1], [0.28, 1.14, -0.4], { states: KNEELING }),
    box('headKneel', [-0.17, 1.12, -0.34], [0.24, 1.5, 0.1], { states: KNEELING }),
    box('bodyKneel', [-0.37, 0.5, -0.28], [0.37, 1.14, 0.28], { states: KNEELING }),
    box('kneeFront', [-0.27, 0, -0.62], [-0.02, 0.64, -0.15], { states: KNEELING }),
    box('shinRear', [0.03, 0, 0.05], [0.28, 0.24, 0.6], { states: KNEELING }),
  ]),
});
