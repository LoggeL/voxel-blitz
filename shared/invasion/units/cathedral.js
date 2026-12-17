/** CATHEDRAL stats and hit volumes. Local space: metres, origin at ground contact, +Y up, forward = -Z. */
import { UNIT_STATE } from '../wire.js';

const KNEES = Object.freeze(['kneeFL', 'kneeFR', 'kneeRL', 'kneeRR']);
const box = (id, min, max, extra = {}) => Object.freeze({ id, min: Object.freeze(min), max: Object.freeze(max), ...extra });
const { IDLE, MOVE, WINDUP, ATTACK, SPECIAL, STAGGER, JUMP, CLIMB, DYING, SPECIAL2 } = UNIT_STATE;
const UPRIGHT = Object.freeze([IDLE, MOVE, WINDUP, SPECIAL2]);
const LURCH = Object.freeze([ATTACK, STAGGER, JUMP, CLIMB, DYING]);
const KNEELING = Object.freeze([SPECIAL]);

/**
 * One corner of the walker. The knee core takes double damage and every loss staggers and slows the boss.
 * The knee box reaches outward and down because the joint swings out as lost knees let the nave sag; a shot-out
 * knee drops it and the leg box remains. The turret has one box per pose, all under its id: upright (down to the
 * sag of four lost knees), lurching (stomp, stagger, collapse) and kneeling, where the nave tips back and the
 * front pair comes down to 13.5 m and leans aft and the rear pair drops to 11.2 m. All of them go with the
 * turret. The first one carries its health; turret plating lets small arms do three times their usual share.
 */
const corner = (tag, sx, sz) => {
  const span = (near, far) => (sx < 0 ? [-far, -near] : [near, far]);
  const deep = (near, far) => (sz < 0 ? [-far, -near] : [near, far]);
  const at = (near, far, y0, y1, z0near = near, z1far = far) => {
    const [x0, x1] = span(near, far), [z0, z1] = deep(z0near, z1far);
    return [[x0, y0, z0], [x1, y1, z1]];
  };
  const front = sz < 0;
  const turret = (states, y0, y1, z0, z1, extra = {}) =>
    box(`turret${tag}`, ...at(4.3, 6.8, y0, y1, z0, z1), { ...extra, states, dropOnBreak: true });
  return [
    box(`knee${tag}`, ...at(4.4, 8.2, 4.6, 8), { weak: 2, hp: 2400, stagger: 1600, slow: 0.9, dropOnBreak: true }),
    turret(UPRIGHT, 13.2, 20.3, 4.2, 6.8, { hp: 1400, bullets: 3 }),
    turret(LURCH, ...(front ? [13.4, 20.3, 3.1, 6.8] : [11.1, 20.3, 4.3, 7.8])),
    turret(KNEELING, ...(front ? [13.1, 17.5, 2.6, 6] : [10.8, 15.4, 4.6, 8.2])),
    box(`leg${tag}`, ...at(4.2, 6.9, 0, 11.5)),
  ];
};

export default Object.freeze({
  id: 'cathedral',
  name: 'CATHEDRAL',
  armor: 'siege',
  // Only the open heart drains this; knees and turrets have their own health (and soak blasts that miss them).
  hp: 14000,
  speed: 1.0,
  turnRate: 0.35,
  radius: 6.0,
  height: 24,
  nav: 'giant',
  flyHeight: 0,
  cost: 400,
  unlockWave: 12,
  maxAlive: 1,
  supply: 3200,
  boss: true,
  wallDps: 900,
  zones: Object.freeze([
    box('hull', [-5, 11, -6], [5, 19.8, 6]),
    // Kneeling brings the nave down below that box, behind the heart.
    box('hull', [-4.2, 7, -4.6], [4.2, 11, 5.8], { states: KNEELING }),
    box('spire', [-2.2, 19, -2.2], [2.2, 25.2, 2.2]),
    ...corner('FL', -1, -1),
    ...corner('FR', 1, -1),
    ...corner('RL', -1, 1),
    ...corner('RR', 1, 1),
    // The orange heart where the model holds it while kneeling (nave down 4.6 m and tipped back). Zones do not
    // animate: standing, the heart is behind its doors higher up, and this box is closed. It comes after the
    // knees: allied bots aim at the first weak zones that are not destroyed, and must break the knees first.
    // `closed` 1: what a shut heart does with a hit is the behavior's decision (nothing, or blast into a part).
    box('heart', [-1.5, 8.1, -7.3], [1.5, 11.6, -5.4], { weak: 3, states: KNEELING, requires: KNEES, closed: 1 }),
  ]),
});
