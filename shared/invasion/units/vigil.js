/**
 * VIGIL stats and hit volumes. Local space: metres, origin at ground contact, +Y up, forward = -Z.
 * A field gun on three outriggers. The body never turns, only the head does (aimYaw), so the boxes
 * are square around the axis. The orange lantern on top of the head is the weak point.
 * The gun head is a part: shot to pieces, the gun is dead (no more locks or bolts) and the VIGIL stands on as cover.
 */
const zone = (id, min, max, extra = {}) => Object.freeze({ id, min: Object.freeze(min), max: Object.freeze(max), ...extra });

export default Object.freeze({
  id: 'vigil',
  name: 'VIGIL',
  armor: 'medium',
  hp: 700,
  speed: 0,
  radius: 1.0,
  height: 2.75,
  nav: 'infantry',
  flyHeight: 0,
  cost: 8,
  unlockWave: 99,
  maxAlive: 12,
  supply: 70,
  boss: false,
  /** An emplacement: it never moves and does not count toward a wave. */
  static: true,
  wallDps: 0,
  zones: Object.freeze([
    zone('core', [-0.3, 2.2, -0.3], [0.3, 2.75, 0.3], { weak: 2 }),
    zone('head', [-0.64, 1.46, -0.64], [0.64, 2.2, 0.64], { hp: 240 }),
    zone('column', [-0.36, 0.72, -0.36], [0.36, 1.46, 0.36]),
    zone('base', [-1.0, 0, -1.0], [1.0, 0.72, 1.0]),
  ]),
});
