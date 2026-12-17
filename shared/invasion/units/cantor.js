/**
 * CANTOR stats and hit volumes. Local space: metres, origin at ground contact, +Y up, forward = -Z.
 * `height` is the trooper himself (2.1 m); the organ pipes on his back reach 2.6 m and live in the `rack` zone.
 */
import { UNIT_STATE as S } from '../wire.js';

const zone = (id, min, max, extra = {}) => Object.freeze({ id, min: Object.freeze(min), max: Object.freeze(max), ...extra });
// In the firing brace he drops 0.18 m and pushes his hips back; SPECIAL turns him 54 degrees to aim the carbine.
// A box that repeats an id is that zone in another pose: damage goes to the first zone of the id.
const BRACED = Object.freeze([S.WINDUP, S.ATTACK]);
const UPRIGHT = Object.freeze(Object.values(S).filter(s => !BRACED.includes(s)));
const CARBINE = Object.freeze([S.SPECIAL]);

export default Object.freeze({
  id: 'cantor',
  name: 'CANTOR',
  armor: 'medium',
  hp: 210,
  speed: 3.0,
  radius: 0.45,
  height: 2.1,
  nav: 'infantry',
  flyHeight: 0,
  cost: 6,
  unlockWave: 5,
  maxAlive: 8,
  supply: 48,
  boss: false,
  wallDps: 20,
  zones: Object.freeze([
    // Pipes, cradle and the glowing slits of the backpack. About three rifle hits break it and leave
    // him roughly half his health, disarmed.
    zone('rack', [-0.48, 1.48, 0.1], [0.48, 2.62, 0.52], { weak: 1.8, hp: 110, stagger: 1500, dropOnBreak: true }),
    // The pipes that swing round over his left shoulder with the carbine.
    zone('rack', [-0.46, 1.87, -0.33], [-0.16, 2.48, 0.1], { states: CARBINE, dropOnBreak: true }),
    // The burning stump. Lies inside the rack box, so it is only reached once the rack is gone.
    zone('stump', [-0.42, 1.52, 0.11], [0.42, 2.02, 0.42]),
    zone('head', [-0.18, 1.86, -0.33], [0.18, 2.17, 0.1], { states: UPRIGHT }),
    zone('head', [-0.18, 1.66, -0.22], [0.18, 2.01, 0.2], { states: BRACED }),
    zone('body', [-0.54, 1.0, -0.29], [0.54, 1.87, 0.3], { states: UPRIGHT }),
    zone('body', [-0.54, 0.84, -0.21], [0.54, 1.66, 0.45], { states: BRACED }),
    zone('arms', [-0.48, 1.22, -0.68], [0.48, 1.58, -0.29], { states: UPRIGHT }),
    zone('arms', [-0.48, 1.02, -0.44], [0.48, 1.42, -0.21], { states: BRACED }),
    // Deep enough for the stride and most of the firing brace.
    zone('legs', [-0.35, 0, -0.4], [0.35, 1.0, 0.3]),
  ]),
});
