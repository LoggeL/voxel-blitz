/**
 * ORGANIST stats and hit volumes. Local space: metres, origin at ground contact, +Y up, forward = -Z.
 * Six legs (three a side, knees up to 3.85 m) under a hull with twin cannons jutting to -5 m, a fan of organ
 * pipes on its back up to 6.5 m. The orange core orb sits inside the fan. It is weak only in SPECIAL, when
 * the unit heaves up and the fan swings open (`pipes` is the orb's box in that pose); in every other state
 * it is plain plating. Destroying it silences the unit (the fan breaks off). The closed fan's boxes carry the
 * id `pipes` so they drop with it (outside SPECIAL that id is closed plating); the open leaves are `rack`,
 * either side of the orb. The two cheek cannons are parts as well: they cover what is inside the pipes' minimum
 * range, and shot off, that side goes quiet.
 * States: WINDUP legs plant (2.6 s), SPECIAL pipes open and charge (3 to 4.2 s), ATTACK the fan shuts and
 * shells leave the back pipes one by one, SPECIAL2 pipes settle and legs unplant (2.2 s), STAGGER misfire.
 */
import { UNIT_STATE } from '../wire.js';

const zone = (id, min, max, rest = {}) => Object.freeze({ id, min: Object.freeze(min), max: Object.freeze(max), ...rest });
const leg = (id, side, z0, z1) => zone(id, [side < 0 ? -3.4 : 1.95, 0, z0], [side < 0 ? -1.95 : 3.4, 3.8, z1]);
// The fan's plating: over the core while it is shut, gone once it is shot off.
const fan = (min, max) => zone('pipes', min, max, { states: Object.freeze(Object.values(UNIT_STATE).filter(s => s !== UNIT_STATE.SPECIAL)), dropOnBreak: true });
const leaf = side => zone('rack', [side < 0 ? -2.25 : 0.8, 3.95, -0.85], [side < 0 ? -0.8 : 2.25, 6.6, 1.7], { states: Object.freeze([UNIT_STATE.SPECIAL]) });
const cannon = (id, side) => zone(id, [side < 0 ? -1.6 : 0.92, 2.35, -5], [side < 0 ? -0.92 : 1.6, 3.8, -2.7],
  { hp: 600, bullets: 3, stagger: 700, dropOnBreak: true });

export default Object.freeze({
  id: 'organist',
  name: 'ORGANIST',
  armor: 'siege',
  hp: 4500,
  speed: 1.8,
  turnRate: 1.2,
  radius: 2.5,
  height: 6.5,
  nav: 'heavy',
  flyHeight: 0,
  cost: 45,
  unlockWave: 11,
  maxAlive: 2,
  supply: 360,
  boss: false,
  wallDps: 220,
  // Shared by behavior and model: shell i leaves at leadMs + i * gapMs into ATTACK, out of muzzles[i].
  volley: Object.freeze({ leadMs: 450, gapMs: 450, shells: 6,
    // The pipe mouths as the model draws them at the moment each shell leaves (unit space).
    muzzles: Object.freeze([[-1.38, 4.79, 1.43], [0.43, 5.82, 1.53], [1.38, 4.79, 1.43], [-0.77, 5.49, 1.54], [0.77, 5.49, 1.54], [-1.1, 5.14, 1.52]].map(Object.freeze)) }),
  zones: Object.freeze([
    zone('pipes', [-0.75, 3.95, -0.8], [0.75, 5.35, 0.95], { weak: 3, states: Object.freeze([UNIT_STATE.SPECIAL]), hp: 2600, stagger: 2800 }),
    fan([-1.55, 3.95, -0.9], [1.55, 5.55, 1.65]),
    fan([-1.1, 5.55, 0.7], [1.1, 6.45, 1.55]),
    leaf(-1),
    leaf(1),
    zone('body', [-1.95, 1.25, -2.7], [1.95, 3.95, 2.9]),
    cannon('cannonL', -1),
    cannon('cannonR', 1),
    leg('legFL', -1, -3.2, -1.75),
    leg('legFR', 1, -3.2, -1.75),
    leg('legML', -1, -0.55, 0.65),
    leg('legMR', 1, -0.55, 0.65),
    leg('legRL', -1, 1.75, 3.2),
    leg('legRR', 1, 1.75, 3.2),
  ]),
});
