/**
 * SEXTON stats and hit volumes. Local space: metres, origin at ground contact, +Y up, forward = -Z.
 *
 * The drill arms are the two destructible zones: softer than the plating (`bullets` on top of the heavy
 * armor factor), losing one staggers it and halves its drilling. An arm is several boxes with one id (the
 * first carries the part): shoulder and drill at rest, other boxes while a swat throws both arms around.
 * The core sits in a cage on the back and is always open. `body` stays the largest box: allied bots aim at
 * the largest one.
 */
import { UNIT_STATE as S } from '../wire.js';

const zone = (id, min, max, extra = {}) => Object.freeze({ id, min: Object.freeze(min), max: Object.freeze(max), ...extra });
const ARM = { hp: 240, bullets: 1.6, stagger: 1800 };
const WEAK = { weak: 3 };
/** A box on the right arm and its mirror on the left. */
const arms = (min, max, extra = {}) => [zone('armR', min, max, extra),
  zone('armL', [-max[0], min[1], min[2]], [-min[0], max[1], max[2]], extra)];
const NOT_SWATTING = Object.freeze([S.IDLE, S.MOVE, S.WINDUP, S.ATTACK, S.STAGGER, S.JUMP, S.CLIMB, S.DYING]);
/** A box on `id` during the right-arm swat and its mirror on the other arm during the left-arm one. */
const swat = (id, min, max) => [zone(id, min, max, { states: Object.freeze([S.SPECIAL]) }),
  zone(id === 'armR' ? 'armL' : 'armR', [-max[0], min[1], min[2]], [-min[0], max[1], max[2]], { states: Object.freeze([S.SPECIAL2]) })];

const def = Object.freeze({
  id: 'sexton',
  name: 'SEXTON',
  armor: 'heavy',
  hp: 1400,
  speed: 2.6,
  turnRate: 3.0,
  radius: 0.9,
  height: 2.8,
  nav: 'heavy',
  flyHeight: 0,
  cost: 14,
  unlockWave: 6,
  maxAlive: 6,
  supply: 112,
  boss: false,
  wallDps: 320,
  zones: Object.freeze([
    zone('core', [-0.32, 1.56, 0.5], [0.32, 2.22, 0.88], WEAK),
    ...arms([0.7, 1.38, -0.8], [1.62, 2.68, 0.58], { ...ARM, states: NOT_SWATTING }),
    ...arms([0.72, 0.1, -1.38], [1.74, 1.38, -0.15], { states: NOT_SWATTING }),
    // The drills swing up in front while it walks or reels.
    ...arms([0.76, 0.65, -1.98], [1.78, 1.75, -0.8], { states: Object.freeze([S.MOVE, S.STAGGER]) }),
    // Swinging arm: cocked out behind the shoulder, then held across the chest.
    ...swat('armR', [0.7, 1.6, -0.15], [1.45, 2.65, 0.75]),
    ...swat('armR', [1.2, 1.52, 0.5], [2.65, 2.48, 1.58]),
    ...swat('armR', [0.05, 1.55, -1.42], [0.92, 2.43, -0.7]),
    ...swat('armR', [-1.08, 1.25, -1.25], [-0.1, 2.1, -0.7]),
    ...swat('armR', [-1.75, 1.2, -1.08], [-0.55, 2.15, 0.26]),
    // The other arm is thrown back.
    ...swat('armL', [-1.42, 1.42, -0.15], [-0.7, 2.57, 1.12]),
    ...swat('armL', [-2.35, 0.22, 0.25], [-0.9, 1.45, 1.31]),
    zone('body', [-0.8, 1.32, -0.7], [0.8, 2.82, 0.7]),
    zone('head', [-0.32, 2.0, -0.92], [0.32, 2.94, -0.7]),
    zone('legs', [-0.82, 0, -0.68], [0.82, 1.32, 0.45]),
  ]),
});
export default def;

/** Boxes of the two poses that carry the drawn parts far from rest. Only id, bounds and `weak` are read from them. */
const POSES = {
  // WINDUP: crouched, leaning back, elbows bent; the core drops.
  windup: [
    zone('core', [-0.33, 1.3, 0.6], [0.33, 1.97, 0.99], WEAK),
    ...arms([0.76, 1.0, -1.72], [1.72, 2.58, 0.62]),
    zone('body', [-0.8, 1.2, -0.66], [0.8, 2.72, 0.72]),
    zone('head', [-0.32, 1.98, -0.78], [0.32, 2.9, -0.66]),
    zone('legs', [-0.82, 0, -0.85], [0.82, 1.2, 0.6]),
  ],
  // ATTACK: bent into the wall, both drills out in front.
  drill: [
    zone('core', [-0.35, 1.54, 0.4], [0.35, 2.22, 0.78], WEAK),
    ...arms([0.78, 1.45, -0.98], [1.68, 2.58, 0.42]),
    ...arms([0.38, 0.48, -2.9], [1.66, 2.0, -0.98]),
    zone('body', [-0.82, 1.2, -0.92], [0.82, 2.82, 0.55]),
    zone('head', [-0.38, 1.7, -1.17], [0.38, 2.68, -0.92]),
    zone('legs', [-0.82, 0, -0.9], [0.82, 1.2, 0.65]),
  ],
};

const shapes = new Map();
/** The def that rays are tested against: hit boxes of `pose`, without the arms named in `gone`. Zone ids never change. */
export function hitShape(pose, gone = []) {
  const zones = POSES[pose] ?? def.zones;
  if (zones === def.zones && !gone.length) return def;
  const key = `${POSES[pose] ? pose : 'rest'}:${gone.join()}`;
  let shape = shapes.get(key);
  if (!shape) {
    shape = Object.freeze({ ...def, zones: Object.freeze(zones.filter(z => !gone.includes(z.id))) });
    shapes.set(key, shape);
  }
  return shape;
}
