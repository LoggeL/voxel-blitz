import { box, part, sortieUnit } from './_sortie.js';

export default sortieUnit('matins', {
  armor: 'heavy', hp: 1880, nav: 'air', height: 4.65, radius: 6.1, flyHeight: 21, speed: 23,
  cost: 31, unlockWave: 8, supply: 205,
}, [
  part('rack', [-.92, .05, -1.32], [.92, 1.75, 1.32], 235, 2.2),
  box('eye', [-.67, 1.87, -5.15], [.67, 2.75, -4.43], { weak: 2 }),
  box('hull', [-1.4, 1.62, -4.64], [1.4, 3.4, 4.8]),
  box('fin', [-.45, 3.2, 1.8], [.45, 4.63, 4.5]),
  ...[-1, 1].flatMap(s => [
    box('wing', [5.15*s-3.82, 2.06, -1.62], [5.15*s+3.82, 2.73, 2.99]),
    box('fan', [3.45*s-.83, 1.39, -2.35], [3.45*s+.83, 3.1, 2.69]),
  ]),
]);
