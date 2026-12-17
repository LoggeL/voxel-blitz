/** PLOWSHARE stats and hit volumes. Local space: metres, origin at ground contact, +Y up, forward = -Z. */
import { UNIT_STATE } from '../wire.js';

const box = (id, min, max, extra = {}) => Object.freeze({ id, min: Object.freeze(min), max: Object.freeze(max), ...extra });
// A shot-off track slows it, staggers it and hangs that side of the hull; with both gone it cannot move. Bullets
// (x3, then siege plating's 0.1) do 30 % of their damage to it, so it is not an explosives-only part.
const TRACK = { hp: 700, bullets: 3, slow: 0.6, stagger: 1100, dropOnBreak: true };

export default Object.freeze({
  id: 'plowshare',
  name: 'PLOWSHARE',
  armor: 'siege',
  hp: 3500,
  speed: 5.0,
  turnRate: 2.5,
  radius: 1.9,
  height: 3.2,
  nav: 'heavy',
  flyHeight: 0,
  cost: 28,
  unlockWave: 9,
  maxAlive: 3,
  supply: 224,
  boss: false,
  // Only what it grinds off a wall between charges; the ram itself does the real work.
  wallDps: 300,
  zones: Object.freeze([
    // The mouldboard (middle and two swept-back wings): bullets ring off it, and the behavior cuts explosives on it down too.
    // Shot off (explosives only), it is gone for good: no ram bonus, nothing left to turn bullets. `hp` sits on the first box.
    box('blade', [-1.35, 0, -3.52], [1.35, 2.72, -2.3], { bullets: 0.02, hp: 1500, stagger: 700, dropOnBreak: true }),
    box('blade', [-2.22, 0, -3.14], [-1.35, 2.62, -2.2], { bullets: 0.02, dropOnBreak: true }),
    box('blade', [1.35, 0, -3.14], [2.22, 2.62, -2.2], { bullets: 0.02, dropOnBreak: true }),
    // The heave rips it up to about 3.8 m.
    box('blade', [-2.15, 2.62, -3.7], [2.15, 3.75, -2.0], { bullets: 0.02, dropOnBreak: true, states: Object.freeze([UNIT_STATE.SPECIAL]) }),
    // Louvred rear radiator. Shut it is thin plating, open (stunned, then venting) it is the kill window.
    box('radiator', [-0.98, 1.1, 2.58], [0.98, 2.5, 3.0], { weak: 3, states: Object.freeze([UNIT_STATE.STAGGER, UNIT_STATE.SPECIAL2]), closed: 2.2 }),
    // Casemate (kept the largest box: bots aim by it), raked glacis, roof. The tracks and fenders on both sides are
    // their own parts and reach in under the casemate; whichever a ray meets first counts.
    box('hull', [-1.56, 0, -1.35], [1.56, 2.6, 2.58]),
    box('trackL', [-1.75, 0, -2.3], [-1.06, 1.5, 2.58], TRACK),
    box('trackR', [1.06, 0, -2.3], [1.75, 1.5, 2.58], TRACK),
    box('hull', [-1.06, 0, -2.3], [1.06, 1.5, -1.35]),
    box('hull', [-1.2, 1.5, -1.9], [1.2, 2.35, -1.35]),
    box('hull', [-1.1, 2.6, -1.1], [1.1, 2.9, 2.5]),
    // Sensor head on the roof, open to everything. Shot off, it rams blind.
    box('eye', [-0.55, 2.8, -1.3], [0.55, 3.25, -0.2], { weak: 1.5, hp: 300, stagger: 600, dropOnBreak: true }),
    box('pipes', [-0.72, 2.8, 1.65], [0.72, 3.25, 2.12]),
  ]),
});
