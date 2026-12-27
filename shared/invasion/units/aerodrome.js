import { box, part, sortieUnit } from './_sortie.js';

export default sortieUnit('aerodrome', {
  armor: 'heavy', hp: 2350, nav: 'heavy', height: 7.9, radius: 4, static: true, cost: 33, supply: 280,
}, [
  part('flak', [-1.7, 5.28, -1.7], [1.7, 7.89, 1.7], 415, 1.75),
  box('fuel', [-3.6, .48, -3.27], [3.6, 2.12, -2.19], { weak: 4.7 }),
  box('valve', [-1.48, 3.65, 1.81], [1.48, 5.6, 3.07], { weak: 3.4 }),
  box('hull', [-3.92, 0, -2.16], [3.92, 5.3, 2.17]),
  ...[-1, 1].map(s => box('tower', [s*4.85-.72, 0, -1.48], [s*4.85+.72, 7.64, 1.48])),
]);
