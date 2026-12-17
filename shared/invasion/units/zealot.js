/**
 * ZEALOT stats and hit volumes. Local space: metres, origin at ground contact, +Y up, forward = -Z.
 * Cheap runner with a belt-fed rifle: no weak point. The rifle (`gun`) and the ammunition pack on the back
 * (`pack`, brittle: weak) are parts. Shooting off the rifle leaves a frame that bites, a hit on the pack
 * trips it, and a burst pack leaves it dry.
 */
const box = (id, min, max, rest = {}) => Object.freeze({ id, min: Object.freeze(min), max: Object.freeze(max), ...rest });

export default Object.freeze({
  id: 'zealot',
  name: 'ZEALOT',
  armor: 'light',
  hp: 90,
  speed: 4.6,
  radius: 0.35,
  height: 1.9,
  nav: 'infantry',
  flyHeight: 0,
  cost: 2,
  unlockWave: 2,
  maxAlive: 28,
  supply: 16,
  boss: false,
  wallDps: 20,
  zones: Object.freeze([
    box('head', [-0.19, 1.56, -0.22], [0.2, 1.95, 0.2]),
    box('body', [-0.34, 0.95, -0.26], [0.34, 1.6, 0.2]),
    box('pack', [-0.22, 1.05, 0.2], [0.22, 1.62, 0.55], { hp: 30, weak: 1.8, dropOnBreak: true }),
    box('gun', [0.04, 1.12, -1.12], [0.24, 1.4, -0.36], { hp: 35, dropOnBreak: true }),
    box('legs', [-0.26, 0, -0.22], [0.26, 0.95, 0.24]),
  ]),
});
