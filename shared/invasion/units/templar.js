/**
 * TEMPLAR stats and hit volumes. Local space: metres, origin at ground contact, +Y up, forward = -Z.
 * Rifles multiply a hit on a `head` zone themselves (headMult), so its `weak` is low.
 * The body yaw is the way the shield faces; the cannon on the right arm aims up to `ARC` off it.
 * The shield covers the left half: three boxes under one id, one per stance, the first carries the part. Most of
 * a hit on it stays in the shield (server behaviour). Weak: the small head above it, the ammunition drum on the
 * back, and the furnace in the chest while its shutters are open (venting, or staggered).
 * Kneeling, disarmed and shoving stances are built from these zones with `templarStance`.
 */
import { UNIT_STATE as S } from '../wire.js';

const zone = (id, min, max, extra = {}) => Object.freeze({ id, min: Object.freeze(min), max: Object.freeze(max), ...extra });
const states = (...list) => Object.freeze(list);
const plate = { bullets: 0.35, dropOnBreak: true };
const OPEN = states(S.SPECIAL2, S.STAGGER), SHUT = Object.freeze(Object.values(S).filter(state => !OPEN.includes(state)));

const DEF = Object.freeze({
  id: 'templar',
  name: 'TEMPLAR',
  armor: 'medium',
  hp: 1300,
  speed: 2.3,
  radius: 0.75,
  height: 2.9,
  nav: 'heavy',
  flyHeight: 0,
  cost: 14,
  unlockWave: 5,
  maxAlive: 5,
  supply: 110,
  boss: false,
  wallDps: 120,
  zones: Object.freeze([
    zone('shield', [-0.86, 0.34, -1], [0.26, 2.28, -0.78], { ...plate, hp: 600, stagger: 1500, states: states(S.IDLE, S.MOVE, S.JUMP, S.CLIMB, S.SPECIAL) }),
    zone('shield', [-1.06, 0.3, -1], [0.06, 2.24, -0.78], { ...plate, states: states(S.WINDUP, S.ATTACK) }),
    zone('shield', [-1.28, 0.02, -0.72], [-0.74, 1.95, 0.3], { ...plate, states: OPEN }),
    zone('gun', [0.5, 1.32, -1.4], [0.98, 1.84, 0.12], { hp: 300, dropOnBreak: true, stagger: 1300, states: SHUT }),
    zone('gun', [0.48, 0.55, -0.95], [0.98, 1.78, 0.12], { dropOnBreak: true, states: OPEN }),
    zone('drum', [-0.36, 1.42, 0.36], [0.36, 2.18, 0.96], { hp: 300, weak: 2, dropOnBreak: true, stagger: 1700 }),
    zone('legL', [-0.52, 0, -0.42], [-0.1, 1.2, 0.3], { hp: 300 }),
    zone('legR', [0.1, 0, -0.42], [0.52, 1.2, 0.3], { hp: 300 }),
    zone('head', [-0.17, 2.3, -0.42], [0.17, 2.82, 0.04], { weak: 1.4 }),
    zone('core', [-0.22, 1.56, -0.58], [0.22, 2.04, -0.34], { weak: 2, states: OPEN, closed: 0.5 }),
    zone('body', [-0.42, 1.2, -0.38], [0.42, 2.34, 0.36]),
    zone('armL', [-1.02, 1.6, -0.38], [-0.42, 2.44, 0.4]),
    zone('armR', [0.42, 1.84, -0.38], [1.02, 2.44, 0.4]),
  ]),
});
export default DEF;

/** Radians the cannon swings off the body yaw to either side. */
export const ARC = 1;
/** How far the body comes down on one knee. */
export const KNEEL_DROP = 0.55;
/** The cannon in model space: it turns around the elbow with the aim; `reach` is elbow to muzzle, `crouch` how low it stands to fire. */
export const CANNON = Object.freeze({ elbow: Object.freeze([0.74, 1.68, -0.08]), reach: 1.3, crouch: 0.14 });

const FRONT = [[-0.62, 0.3, -1.06], [0.5, 2.24, -0.84]], SHOVED = [[-0.74, 0.3, -1.42], [0.38, 2.24, -1.16]];
const cache = new Map();
/** The def with the hit volumes of a stance. Part ids and their order stay as they are above. */
export function templarStance(kneeling, disarmed, shoving = false) {
  if (!kneeling && !disarmed && !shoving) return DEF;
  const key = (kneeling ? 1 : 0) | (disarmed ? 2 : 0) | (shoving ? 4 : 0);
  let def = cache.get(key);
  if (def) return def;
  const zones = [];
  for (const z of DEF.zones) {
    if (z.id === 'legL' || z.id === 'legR') {
      zones.push(kneeling ? zone(z.id, [z.min[0], 0, -0.75], [z.max[0], 0.8, 0.75], { hp: z.hp }) : z);
      continue;
    }
    const { id, min: a, max: b, ...rest } = z;
    let min = [...a], max = [...b];
    // Without the cannon he carries the shield square in front of him, also while he charges.
    if (id === 'shield' && z.states !== OPEN && (shoving || disarmed)) [min, max] = (shoving ? SHOVED : FRONT).map(v => [...v]);
    if (kneeling) { min[1] = Math.max(0, min[1] - KNEEL_DROP); max[1] -= id === 'shield' ? 0.3 : KNEEL_DROP; }
    zones.push(zone(id, min, max, rest));
  }
  cache.set(key, def = Object.freeze({ ...DEF, zones: Object.freeze(zones) }));
  return def;
}
