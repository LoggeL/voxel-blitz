/**
 * DROP POD stats and hit volumes while it is a target: from the sky until its doors are open
 * (server/modes/conquest/invasion/droppods.js). Local space: metres, origin at ground contact, +Y up,
 * forward = -Z. `nav: 'air'`: AA, STINGERs and flak take it like a flyer. Damage kills its load share by
 * share, and the braking engine at the bottom is the weak point.
 */
const zone = (id, min, max, extra = {}) => Object.freeze({ id, min: Object.freeze(min), max: Object.freeze(max), ...extra });

export default Object.freeze({
  id: 'pod',
  name: 'DROP POD',
  armor: 'medium',
  hp: 900,
  speed: 0,
  radius: 2.0,
  height: 5.4,
  nav: 'air',
  flyHeight: 0,
  cost: 10,
  unlockWave: 99,
  maxAlive: 8,
  supply: 40,
  boss: false,
  /** Not a unit of the wave: what is inside it is (`policy.droppods.pending`). */
  static: true,
  wallDps: 0,
  zones: Object.freeze([
    zone('core', [-1.2, 0, -1.2], [1.2, 1.0, 1.2], { weak: 2 }),
    zone('hull', [-1.9, 1.0, -1.9], [1.9, 5.4, 1.9]),
  ]),
});
