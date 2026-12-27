import { box, part, sortieUnit } from './_sortie.js';

export default sortieUnit('pallbearer', {
  armor: 'heavy', hp: 2070, nav: 'heavy', height: 5.2, radius: 2.4, speed: 4.9, turnRate: 1.8,
  cost: 28, unlockWave: 7, supply: 176, wallDps: 220,
}, [
  part('clawL', [-1.71, 2.96, -1.75], [-.65, 4.81, .7], 275),
  part('clawR', [.65, 2.96, -1.75], [1.71, 4.81, .7], 275),
  box('core', [-.64, 1.93, -2.23], [.64, 3.06, -1.73], { weak: 3.25 }),
  box('hull', [-1.38, 1.62, -1.74], [1.38, 3.32, 1.97]),
  box('shrine', [-1.2, 3.26, .6], [1.2, 5.22, 1.84]),
  ...[-1, 1].flatMap(s => [-1, 1].map(t =>
    box('leg', [1.8*s-.61, 0, 1.53*t-.81], [1.8*s+.61, 2.47, 1.53*t+.81]))),
]);
