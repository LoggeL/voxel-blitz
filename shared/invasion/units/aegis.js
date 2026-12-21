/**
 * AEGIS PYLON stats and hit volumes. Local space: metres, origin at ground contact, +Y up, forward = -Z.
 * A generator mast that feeds the shield dome of a fabricator (server/.../fabricator/defence.js). It has no
 * weapon. The open coil in the middle of the mast is the weak point: a rifle breaks it with half a magazine.
 */
const zone = (id, min, max, extra = {}) => Object.freeze({ id, min: Object.freeze(min), max: Object.freeze(max), ...extra });

export default Object.freeze({
  id: 'aegis',
  name: 'AEGIS PYLON',
  armor: 'medium',
  hp: 700,
  speed: 0,
  radius: 0.95,
  height: 4.6,
  nav: 'infantry',
  flyHeight: 0,
  cost: 6,
  unlockWave: 99,
  maxAlive: 9,
  supply: 40,
  boss: false,
  /** An emplacement: it never moves and does not count toward a wave. */
  static: true,
  wallDps: 0,
  zones: Object.freeze([
    zone('core', [-0.48, 1.7, -0.48], [0.48, 2.8, 0.48], { weak: 2 }),
    zone('crown', [-0.6, 2.8, -0.6], [0.6, 4.6, 0.6]),
    zone('base', [-0.95, 0, -0.95], [0.95, 1.7, 0.95]),
  ]),
});
