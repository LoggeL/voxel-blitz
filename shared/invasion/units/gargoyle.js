import { box, part, sortieUnit } from './_sortie.js';

export default sortieUnit('gargoyle', {
  armor: 'medium', hp: 660, nav: 'air', height: 2.85, radius: 1.42, flyHeight: 12, speed: 17,
  cost: 14, unlockWave: 5, maxAlive: 2, supply: 90, wallDps: 50,
}, [
  part('clawL', [-1.13, 0, -1.14], [-.19, .74, .11], 134, 1.95),
  box('back', [-.5, 1.02, .38], [.5, 2.05, 1.04], { weak: 3.5 }),
  box('head', [-.52, 1.64, -1.16], [.52, 2.56, -.29]),
  box('hull', [-.69, .58, -.61], [.69, 2.09, .49]),
  box('foot', [.19, 0, -1.14], [1.13, .74, .11]),
  ...[-1, 1].map(s => box('wing', [s*1.72-1.11, 1.04, -.77], [s*1.72+1.11, 2.86, 1.09], { bullets: .12 })),
]);
