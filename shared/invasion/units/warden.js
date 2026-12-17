/**
 * WARDEN stats and hit volumes. Local space: metres, origin at ground contact, +Y up, forward = -Z.
 * The door in front soaks bullets (`bullets`, and the behavior keeps them off the body) until its
 * `hp` is gone; explosives go through at full strength. The weak core sits in the reactor on the back.
 * The door is three boxes under one id, stepped to its pointed arch; the first one carries the part.
 * The second armR box is the scatter gun hanging beside the door. While it climbs, the door is slung
 * edge-on down its left side and both arms are over its head (the zones after the legs); the slung door
 * has no `bullets` of its own, damage goes by id to the first box. The other poses that move the door
 * or bend the body are swapped in by the behavior, which builds them from these zones.
 */
import { UNIT_STATE as S } from '../wire.js';

const zone = (id, min, max, extra = {}) => Object.freeze({ id, min: Object.freeze(min), max: Object.freeze(max), ...extra });
const CLIMBING = Object.freeze([S.CLIMB]);
const UPRIGHT = Object.freeze(Object.values(S).filter(state => state !== S.CLIMB));
const door = { bullets: 0.5, states: UPRIGHT, dropOnBreak: true };

export default Object.freeze({
  id: 'warden',
  name: 'WARDEN',
  armor: 'medium',
  hp: 280,
  speed: 2.8,
  radius: 0.45,
  height: 2.1,
  nav: 'infantry',
  flyHeight: 0,
  cost: 6,
  unlockWave: 4,
  maxAlive: 10,
  supply: 48,
  boss: false,
  wallDps: 50,
  zones: Object.freeze([
    zone('shield', [-0.55, 0.05, -0.68], [0.55, 1.66, -0.43], { ...door, hp: 240, stagger: 1700 }),
    zone('shield', [-0.36, 1.66, -0.68], [0.36, 1.92, -0.43], door),
    zone('shield', [-0.19, 1.92, -0.68], [0.19, 2.14, -0.43], door),
    zone('core', [-0.2, 1.17, 0.29], [0.2, 1.58, 0.5], { weak: 3 }),
    zone('head', [-0.17, 1.76, -0.24], [0.17, 2.15, 0.18]),
    zone('body', [-0.34, 0.92, -0.27], [0.34, 1.78, 0.31]),
    zone('armL', [-0.57, 1.05, -0.22], [-0.34, 1.78, 0.19]),
    zone('armR', [0.34, 1.05, -0.22], [0.57, 1.78, 0.19]),
    zone('armR', [0.39, 0.4, -0.72], [0.78, 1.05, -0.08], { states: UPRIGHT }),
    zone('legs', [-0.31, 0, -0.26], [0.31, 0.92, 0.2]),
    zone('shield', [-0.82, 0.2, -0.58], [-0.36, 2.15, 0.48], { states: CLIMBING, dropOnBreak: true }),
    zone('armL', [-0.6, 1.6, -0.35], [-0.32, 2.25, 0.28], { states: CLIMBING }),
    zone('armR', [0.32, 1.6, -0.35], [0.66, 2.55, 0.42], { states: CLIMBING }),
  ]),
});
