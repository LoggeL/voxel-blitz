/**
 * GRAVITY ENGINE stats and hit volumes. Local space: metres, origin at the underside of its drum, +Y up, forward = -Z.
 * It hangs over the middle fabricator while LOW GRAVITY is sung and is what makes everything light: break it and the
 * litany is over (server/.../extras/litany/engine.js). As long as the dome under it stands nothing gets through
 * (state SPECIAL); with the dome down (IDLE) the orange core between drum and crown is open.
 */
import { UNIT_STATE } from '../wire.js';

const zone = (id, min, max, extra = {}) => Object.freeze({ id, min: Object.freeze(min), max: Object.freeze(max), ...extra });

export default Object.freeze({
  id: 'gravitor',
  name: 'GRAVITY ENGINE',
  armor: 'medium',
  hp: 3000,
  speed: 0,
  radius: 2.2,
  height: 6.4,
  nav: 'infantry',
  flyHeight: 0,
  cost: 12,
  unlockWave: 99,
  maxAlive: 1,
  supply: 120,
  boss: false,
  /** It hangs where it was put and does not count toward a wave. */
  static: true,
  wallDps: 0,
  zones: Object.freeze([
    zone('core', [-1.1, 2, -1.1], [1.1, 4.2, 1.1], { weak: 2, states: Object.freeze([UNIT_STATE.IDLE]), closed: 0 }),
    zone('crown', [-1.7, 4.2, -1.7], [1.7, 6.4, 1.7]),
    zone('base', [-1.9, 0, -1.9], [1.9, 2, 1.9]),
  ]),
});
