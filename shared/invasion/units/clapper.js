import { box, sortieUnit } from './_sortie.js';

export default sortieUnit('clapper', {
  armor: 'light', hp: 290, nav: 'infantry', height: 1.8, radius: .87, static: true, cost: 2, supply: 20, maxAlive: 5,
}, [
  box('fuse', [-.39, 1.08, -.39], [.39, 1.85, .39], { weak: 5 }),
  box('bell', [-.94, 0, -.94], [.94, 1.18, .94]),
]);
