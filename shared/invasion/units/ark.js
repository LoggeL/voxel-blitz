/**
 * ARK stats and hit volumes. Local space: metres, origin at ground contact, +Y up, forward = -Z.
 * The weak points are the two caged furnaces and their nozzles on the stern outriggers; losing both
 * brings it down. The ceramic intake cowls in front of them are plain plating. The bay doors only hang
 * below the belly while it unloads, and the drop claws reach further down then (tucked back in flight).
 */
import { UNIT_STATE as S } from '../wire.js';

const zone = (id, min, max, extra = {}) => Object.freeze({ id, min: Object.freeze(min), max: Object.freeze(max), ...extra });
const ENGINE = { weak: 2, hp: 900, stagger: 1200, slow: 0.65 };
const HANGING = { states: Object.freeze([S.IDLE, S.WINDUP, S.STAGGER]) };
const UNLOADING = { states: Object.freeze([S.SPECIAL, S.SPECIAL2]) };

export default Object.freeze({
  id: 'ark',
  name: 'ARK',
  armor: 'heavy',
  hp: 3000,
  speed: 14,
  radius: 3.8,
  height: 5.0,
  nav: 'air',
  flyHeight: 22,
  cost: 30,
  unlockWave: 6,
  maxAlive: 2,
  supply: 240,
  boss: false,
  wallDps: 0,
  zones: Object.freeze([
    zone('engineL', [-3.66, 1.5, 1.88], [-2.5, 2.7, 4.06], ENGINE),
    zone('engineR', [2.5, 1.5, 1.88], [3.66, 2.7, 4.06], ENGINE),
    zone('cowlL', [-3.64, 1.54, 0.95], [-2.5, 2.66, 1.88]),
    zone('cowlR', [2.5, 1.54, 0.95], [3.64, 2.66, 1.88]),
    zone('hull', [-2.42, 1.2, -4.1], [2.42, 3.3, 4.2]),
    zone('nose', [-1.8, 1.55, -5.0], [1.8, 3.35, -4.1]),
    zone('stern', [-1.9, 1.45, 4.2], [1.9, 3.35, 5.03]),
    zone('roof', [-1.85, 3.3, -3.7], [1.85, 3.9, 3.85]),
    zone('ridge', [-1.0, 3.9, -3.6], [1.0, 4.25, 3.75]),
    zone('crest', [-0.45, 4.25, -3.6], [0.45, 4.65, 3.75]),
    zone('lantern', [-0.75, 4.25, 1.85], [0.75, 5.08, 3.35]),
    zone('gun', [-0.5, 0.85, -5.3], [0.5, 1.6, -3.5]),
    zone('clawF', [-0.32, 0.05, -2.85], [0.32, 1.2, -2.15], HANGING),
    zone('clawL', [-1.56, 0.08, 2.38], [-0.88, 1.2, 3.06], HANGING),
    zone('clawR', [0.88, 0.08, 2.38], [1.56, 1.2, 3.06], HANGING),
    zone('clawFDrop', [-0.32, -0.5, -3.02], [0.32, 1.2, -2.25], UNLOADING),
    zone('clawLDrop', [-1.9, -0.5, 2.48], [-1.05, 1.2, 3.2], UNLOADING),
    zone('clawRDrop', [1.05, -0.5, 2.48], [1.9, 1.2, 3.2], UNLOADING),
    zone('doorL', [-1.48, 0.1, -1.58], [-1.2, 1.2, 1.98], UNLOADING),
    zone('doorR', [1.2, 0.1, -1.58], [1.48, 1.2, 1.98], UNLOADING),
  ]),
});
