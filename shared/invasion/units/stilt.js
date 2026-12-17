/** STILT stats and hit volumes. Local space: metres, origin at ground contact, +Y up, forward = -Z. */
import { UNIT_STATE as S } from '../wire.js';
const zone = (id, min, max, extra = {}) => Object.freeze({ id, min: Object.freeze(min), max: Object.freeze(max), ...extra });
const WEAK = Object.freeze({ weak: 3 });
const KNEE = Object.freeze({ weak: 2, hp: 450 });
// The gun and its barrel are one part, `gun` (`hp` on the first box): shot off, the walker cannot fire any more.
const GUN = Object.freeze({ hp: 500, stagger: 900, dropOnBreak: true });
const BARREL = Object.freeze({ dropOnBreak: true });
const except = state => Object.freeze({ states: Object.freeze(Object.values(S).filter(s => s !== state)) });
// Walking carries the body 0.3 m low; the kick takes the right foot off the ground.
const WALKING = Object.freeze({ states: Object.freeze([S.MOVE]) });
const NOT_WALKING = except(S.MOVE), NOT_KICKING = except(S.SPECIAL);

// Both standing stances, as traced from the posed model.
const REST = Object.freeze([
  zone('core', [-0.31, 3.28, -1.57], [0.31, 3.88, -1.16], WEAK),
  zone('kneeL', [-1.36, 1.8, -0.22], [-0.58, 2.58, 0.64], KNEE),
  zone('kneeR', [0.58, 1.8, -0.22], [1.36, 2.58, 0.64], KNEE),
  zone('hull', [-1.02, 4.3, -1.15], [1.02, 5.58, 1.26]),
  zone('gun', [1.02, 4.69, -1.65], [1.64, 5.49, 0.7], GUN),
  zone('gun', [1.05, 4.74, -3.63], [1.55, 5.28, -1.65], BARREL),
  zone('pelvis', [-0.75, 3.6, -0.72], [0.75, 4.35, 0.9]),
  zone('housing', [-0.34, 3.42, -1.16], [0.34, 3.98, -0.72]),
  zone('thighL', [-1.26, 2.58, -0.49], [-0.58, 4.27, 0.7]),
  zone('thighR', [0.58, 2.58, -0.49], [1.26, 4.27, 0.7]),
  zone('legL', [-1.19, 0.36, -0.43], [-0.58, 1.8, 0.58]),
  zone('legR', [0.58, 0.36, -0.43], [1.19, 1.8, 0.58], NOT_KICKING),
  zone('legL', [-1.18, 0, -0.87], [-0.58, 0.36, 0.64]),
  zone('legR', [0.58, 0, -0.87], [1.18, 0.36, 0.64], NOT_KICKING),
  zone('hull', [-0.72, 5.58, -0.95], [0.72, 5.9, 1.0], NOT_WALKING),
  zone('pelvis', [-0.72, 3.3, -0.72], [0.75, 3.6, 0.9], WALKING),
]);
// WINDUP and ATTACK: the body settles 0.44 m, right foot back, left foot forward.
const FIRING = Object.freeze([
  zone('core', [-0.31, 2.9, -1.6], [0.31, 3.52, -1.17], WEAK),
  zone('kneeL', [-1.36, 1.45, 0.05], [-0.58, 2.28, 0.87], KNEE),
  zone('kneeR', [0.58, 1.76, 0.5], [1.36, 2.55, 1.34], KNEE),
  zone('hull', [-1.02, 3.86, -1.12], [1.02, 5.14, 1.28]),
  zone('gun', [0.98, 4.25, -1.63], [1.64, 5.05, 0.72], GUN),
  zone('gun', [1.05, 4.3, -3.61], [1.55, 4.83, -1.63], BARREL),
  zone('pelvis', [-0.75, 3.18, -0.72], [0.75, 3.9, 0.9]),
  zone('housing', [-0.34, 2.98, -1.18], [0.34, 3.56, -0.72]),
  zone('thighL', [-1.26, 2.28, -0.49], [-0.58, 3.84, 0.8]),
  zone('thighR', [0.58, 2.55, -0.45], [1.26, 3.84, 1.25]),
  zone('legL', [-1.19, 0.36, -0.71], [-0.57, 1.45, 0.65]),
  zone('legR', [0.57, 0.36, 0.1], [1.19, 1.76, 1.25]),
  zone('legL', [-1.18, 0, -1.29], [-0.58, 0.36, 0.22]),
  zone('legR', [0.58, 0, -0.32], [1.18, 0.36, 1.19]),
  zone('hull', [-0.72, 5.14, -0.92], [0.72, 5.46, 1.02]),
]);

// One knee gone: the body hangs 0.3 m lower and over to that side, the surviving knee bends further.
const SHIFT = { core: 0.25, housing: 0.25, pelvis: 0.25, hull: 0.165, gun: 0.165 };
const limp = (zones, lost, knee) => Object.freeze(zones.map(z => {
  if (z.id === knee.id) return knee;
  if (!SHIFT[z.id]) return z;
  const dx = SHIFT[z.id] * (lost === 'L' ? 1 : -1), { id, min, max, ...rest } = z;
  return zone(id, [min[0] + dx, min[1] - 0.3, min[2]], [max[0] + dx, max[1] - 0.3, max[2]], rest);
}));

export default Object.freeze({
  id: 'stilt',
  name: 'STILT',
  armor: 'heavy',
  hp: 2200,
  speed: 3.4,
  turnRate: 2.6,
  radius: 1.2,
  height: 6.0,
  nav: 'heavy',
  flyHeight: 0,
  cost: 20,
  unlockWave: 6,
  maxAlive: 4,
  supply: 160,
  boss: false,
  wallDps: 300,
  // Traced from the model at rest: core under the belly, a furnace lens on each reverse knee.
  zones: REST,
  // The server swaps these in with the pose (behaviors/stilt.js). Same first twelve ids in the same order;
  // further boxes of a part follow under its id.
  stances: Object.freeze({
    firing: Object.freeze({ height: 5.6, zones: FIRING }),
    restL: Object.freeze({ height: 5.7, zones: limp(REST, 'L', zone('kneeR', [0.69, 1.7, 0.07], [1.45, 2.5, 0.9], KNEE)) }),
    restR: Object.freeze({ height: 5.7, zones: limp(REST, 'R', zone('kneeL', [-1.45, 1.7, 0.07], [-0.69, 2.5, 0.9], KNEE)) }),
    firingL: Object.freeze({ height: 5.3, zones: limp(FIRING, 'L', zone('kneeR', [0.66, 1.67, 0.66], [1.41, 2.47, 1.51], KNEE)) }),
    firingR: Object.freeze({ height: 5.3, zones: limp(FIRING, 'R', zone('kneeL', [-1.45, 1.28, 0.19], [-0.69, 2.13, 1.04], KNEE)) }),
    // Both knees gone: the pelvis lies low, right leg folded behind, left leg thrown out. Dead knees are plating.
    crippled: Object.freeze({
      height: 3.2,
      zones: Object.freeze([
        zone('core', [-0.22, 0.38, -1.4], [0.4, 1.02, -0.96], WEAK),
        zone('kneeL', [-2.05, 0, -2.2], [-1.1, 0.9, -1.28]),
        zone('kneeR', [0.95, 1.5, 1.2], [1.65, 2.5, 1.95]),
        zone('hull', [-1.15, 1.44, -1.03], [0.95, 2.85, 1.47]),
        zone('gun', [0.75, 1.79, -1.54], [1.61, 2.74, 0.83], GUN),
        zone('gun', [0.86, 2.04, -3.49], [1.37, 2.85, -1.54], BARREL),
        zone('pelvis', [-0.77, 0.3, -0.95], [0.78, 1.79, 1.19]),
        zone('housing', [-0.25, 0.42, -0.96], [0.42, 1.08, -0.6]),
        zone('thighL', [-1.4, 0.55, -0.75], [-0.62, 1.32, 0.42]),
        zone('thighR', [0.68, 0.97, -0.38], [1.62, 2.55, 1.2]),
        zone('legL', [-2.81, 0, -3.82], [-1.91, 0.6, -2.2]),
        zone('legR', [0.95, 0.76, 0.85], [1.65, 1.5, 1.9]),
        zone('legR', [0.97, 0, 0.34], [1.8, 0.76, 1.86]),
        zone('thighL', [-1.83, 0, -1.9], [-1.0, 0.85, -0.75]),
        zone('hull', [-0.95, 2.85, -0.85], [0.45, 3.25, 1.2]),
      ]),
    }),
  }),
});
