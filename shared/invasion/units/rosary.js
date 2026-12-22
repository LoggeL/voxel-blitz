/**
 * ROSARY stats and hit volumes: one bead of the chain. Local space: metres, origin at ground contact, +Y up,
 * forward = -Z. The director buys a head bead; it brings the rest of the chain along.
 *   link  the coupling at the back: shot through, the chain breaks behind this bead
 *   core  the seam around the middle: it opens while the chain squeezes a tower and while it lies dazed
 */
import { UNIT_STATE as S } from '../wire.js';

const zone = (id, min, max, extra = {}) => Object.freeze({ id, min: Object.freeze(min), max: Object.freeze(max), ...extra });

const DEF = {
  id: 'rosary',
  name: 'ROSARY',
  armor: 'medium',
  hp: 260,
  speed: 4.4,
  radius: 0.7,
  height: 1.4,
  nav: 'heavy',
  flyHeight: 0,
  cost: 32,
  unlockWave: 5,
  /** It has no ascended form. */
  noElite: true,
  /** Beads: one chain may come while another one is still rolling. */
  maxAlive: 10,
  supply: 160,
  boss: false,
  wallDps: 300,
  zones: Object.freeze([
    zone('core', [-0.72, 0.42, -0.72], [0.72, 0.94, 0.72], { weak: 2.4, states: Object.freeze([S.SPECIAL, S.STAGGER]) }),
    zone('link', [-0.2, 0.46, 0.68], [0.2, 0.9, 1.02], { hp: 70, dropOnBreak: true }),
    zone('ball', [-0.6, 0.02, -0.6], [0.6, 1.36, 0.6]),
  ]),
};

export default Object.freeze(DEF);
/** The bounty rides on the head the chain came with. A bead that takes over the lead, and the beads behind it: */
export const HEAD = Object.freeze({ ...DEF, cost: 3, supply: 14 });
/** A towed bead does not count for the wave: the one in front does. */
export const LINK = Object.freeze({ ...HEAD, static: true });
