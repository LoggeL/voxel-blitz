/**
 * MIMIC stats and hit volumes. Local space: metres, origin at ground contact, +Y up, forward = -Z.
 * Folded up it is a crate or a stretch of sandbags, two metres wide; on its legs the same piece with a mouth.
 *   lid          the upper jaw: without it, it can hardly bite, and the throat lies open for good
 *   legsL legsR  one pair gone: it drags itself; both gone: it stays where it is and snaps
 *   throat       weak whenever the mouth is open
 */
import { UNIT_STATE as S } from '../wire.js';

const zone = (id, min, max, extra = {}) => Object.freeze({ id, min: Object.freeze(min), max: Object.freeze(max), ...extra });
const GAPE = Object.freeze([S.WINDUP, S.ATTACK, S.STAGGER, S.JUMP]);

const DEF = {
  id: 'mimic',
  name: 'MIMIC',
  armor: 'medium',
  hp: 380,
  speed: 5.2,
  radius: 0.85,
  height: 2,
  nav: 'infantry',
  flyHeight: 0,
  cost: 9,
  unlockWave: 4,
  /** It has no ascended form. */
  noElite: true,
  maxAlive: 4,
  supply: 70,
  boss: false,
  wallDps: 45,
  zones: Object.freeze([
    zone('throat', [-0.8, 1.12, -0.7], [0.8, 1.52, 0.1], { weak: 2.4, states: GAPE }),
    zone('lid', [-1.05, 1.36, -0.6], [1.05, 1.98, 0.6], { hp: 130, stagger: 700, dropOnBreak: true }),
    zone('body', [-1.05, 0.66, -0.58], [1.05, 1.36, 0.6]),
    zone('legsL', [-1.4, 0, -0.66], [-0.6, 0.66, 0.66], { hp: 75, stagger: 600, slow: 0.6, dropOnBreak: true }),
    zone('legsR', [0.6, 0, -0.66], [1.4, 0.66, 0.66], { hp: 75, stagger: 600, slow: 0.6, dropOnBreak: true }),
  ]),
};
export default Object.freeze(DEF);

/** Folded up. It neither holds a wave open nor counts as a hostile. */
export const POSED = Object.freeze({ ...DEF, static: true, height: 1.1, zones: Object.freeze([
  zone('slit', [-0.8, 0.5, -0.64], [0.8, 0.78, -0.5], { weak: 2 }),
  zone('body', [-1.06, 0, -0.56], [1.06, 1.08, 0.56]),
]) });
/** On its belly, both pairs of legs gone. */
export const STUMP = Object.freeze({ ...DEF, static: true, height: 1.4, zones: Object.freeze([
  zone('throat', [-0.8, 0.5, -0.7], [0.8, 0.9, 0.1], { weak: 2.4, states: GAPE }),
  zone('lid', [-1.05, 0.72, -0.6], [1.05, 1.36, 0.6], { hp: 130, stagger: 700, dropOnBreak: true }),
  zone('body', [-1.06, 0, -0.58], [1.06, 0.72, 0.6]),
]) });
