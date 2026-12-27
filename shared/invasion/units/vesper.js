/** VESPER fixed-wing strike aircraft. Model space is metres, nose -Z, feet at y=0. */
const box = (id, min, max, extra) => Object.freeze({ id, min: Object.freeze(min), max: Object.freeze(max), ...extra });
const engine = Object.freeze({ hp: 300, weak: 1.65, dropOnBreak: true });

export const VESPER_MUZZLES = Object.freeze([
  Object.freeze([-0.54, 0.6, -4.11]), Object.freeze([0.54, 0.6, -4.11]),
]);

export default Object.freeze({
  id: 'vesper', name: 'VESPER', armor: 'heavy', hp: 1250,
  speed: 32, radius: 5.2, height: 3.25, nav: 'air', flyHeight: 23,
  cost: 24, unlockWave: 7, maxAlive: 2, supply: 185, wallDps: 0,
  boss: false, noElite: true,
  zones: Object.freeze([
    box('engineL', [-2.56, 0.3, -2.13], [-0.95, 1.98, 4.2], engine),
    box('engineR', [0.95, 0.3, -2.13], [2.56, 1.98, 4.2], engine),
    box('nose', [-0.44, 0.74, -6.68], [0.44, 1.43, -4.11]),
    box('canopy', [-0.71, 0.47, -4.11], [0.71, 2.26, -1.28]),
    box('hull', [-1, 0.29, -1.28], [1, 2.25, 3.53]),
    box('tail', [-0.78, 0.65, 3.53], [0.78, 1.85, 5.15]),
    box('wingL', [-4.6, 0.81, -0.5], [-2.54, 1.53, 3.24]),
    box('wingR', [2.54, 0.81, -0.5], [4.6, 1.53, 3.24]),
    box('tipL', [-7.17, 0.89, 1.62], [-4.6, 1.43, 3.64]),
    box('tipR', [4.6, 0.89, 1.62], [7.17, 1.43, 3.64]),
    box('finL', [-1.97, 1.63, 3.1], [-1.02, 3.12, 4.99]),
    box('finR', [1.02, 1.63, 3.1], [1.97, 3.12, 4.99]),
    box('halo', [-0.78, 2.18, 1.39], [0.78, 3.01, 1.72]),
  ]),
});
