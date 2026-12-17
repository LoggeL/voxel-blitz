/**
 * MASON stats and hit volumes. Local space: metres, origin at ground contact, +Y up, forward = -Z.
 * A combat engineer: welding arm in front, the burning gas cell on its back is the weak point.
 * The welding arm (torch and clamp tool) is a part: without it the MASON neither builds nor repairs nor burns.
 */
const zone = (id, min, max, extra = {}) => Object.freeze({ id, min: Object.freeze(min), max: Object.freeze(max), ...extra });

export default Object.freeze({
  id: 'mason',
  name: 'MASON',
  armor: 'medium',
  hp: 520,
  speed: 3.2,
  radius: 0.9,
  height: 2.6,
  nav: 'infantry',
  flyHeight: 0,
  cost: 8,
  unlockWave: 4,
  /** It has no ascended form. */
  noElite: true,
  maxAlive: 6,
  supply: 90,
  boss: false,
  wallDps: 40,
  zones: Object.freeze([
    zone('cell', [-0.4, 1.2, 0.34], [0.4, 2.2, 0.9], { weak: 2.5 }),
    zone('armR', [0.4, 0.95, -0.8], [0.92, 1.98, 0.1], { hp: 110, stagger: 900, dropOnBreak: true }),
    zone('head', [-0.28, 2.04, -0.52], [0.28, 2.6, 0.08]),
    zone('body', [-0.64, 0.98, -0.52], [0.64, 2.06, 0.34]),
    zone('legs', [-0.58, 0, -0.48], [0.58, 0.98, 0.42]),
  ]),
});
