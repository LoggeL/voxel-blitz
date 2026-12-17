/**
 * SERAPH stats and hit volumes. Local space: metres, origin at ground contact, +Y up, forward = -Z.
 * The four rotor ducts are the weak points (two gone = it goes down); the two rocket boxes under the
 * shoulders break off and take their half of the salvo with them; both kinds take their box with them
 * (dropOnBreak), the model hides them. Boxes follow the model (public/js/invasion/units/models/seraph.js)
 * and do not overlap, so each one can be shot on its own.
 */
const box = (id, min, max, rest = {}) => Object.freeze({ id, min: Object.freeze(min), max: Object.freeze(max), ...rest });
const rotor = (id, sx, sz) => box(id,
  [sx < 0 ? -2.8 : 1.2, 1.42, sz < 0 ? -2.2 : 0.6], [sx < 0 ? -1.2 : 2.8, 2.48, sz < 0 ? -0.6 : 2.2], { weak: 1.5, hp: 420, dropOnBreak: true });
// `bullets: 2` halves the heavy armor on the rocket boxes without making them weak points.
// They reach down to where the tubes point while it fires.
const pod = (id, s) => box(id, [s < 0 ? -1.04 : 0.48, 0.2, -1.65], [s < 0 ? -0.48 : 1.04, 1.0, -0.35], { bullets: 2, hp: 240, dropOnBreak: true });

// Firing pose, shared with the model so the server launches from the drawn tube face.
export const HULL_PIVOT = Object.freeze([0, 1.42, 0]);
export const RUN_PITCH = -0.14;
export const PODS = Object.freeze({
  podL: Object.freeze({ pivot: Object.freeze([-0.66, 0.8, -0.72]), muzzle: Object.freeze([-0.76, 0.71, -1.61]) }),
  podR: Object.freeze({ pivot: Object.freeze([0.66, 0.8, -0.72]), muzzle: Object.freeze([0.76, 0.71, -1.61]) }),
});
export const podPitchFor = aimPitch => Math.max(-0.36, Math.min(0.1, (aimPitch || 0) * 0.5));
const pitchAround = ([x, y, z], [, py, pz], a) => {
  const c = Math.cos(a), s = Math.sin(a);
  return [x, py + (y - py) * c - (z - pz) * s, pz + (y - py) * s + (z - pz) * c];
};
/** Model-space tube face of a rocket box while the unit fires at `aimPitch`. */
export const muzzleOf = (id, aimPitch) => pitchAround(pitchAround(PODS[id].muzzle, PODS[id].pivot, podPitchFor(aimPitch)), HULL_PIVOT, RUN_PITCH);

export default Object.freeze({
  id: 'seraph',
  name: 'SERAPH',
  armor: 'heavy',
  hp: 1600,
  speed: 12,
  radius: 2.5,
  height: 2.5,
  nav: 'air',
  flyHeight: 16,
  cost: 22,
  unlockWave: 8,
  maxAlive: 3,
  supply: 176,
  boss: false,
  wallDps: 0,
  zones: Object.freeze([
    rotor('fanFL', -1, -1),
    rotor('fanFR', 1, -1),
    rotor('fanRL', -1, 1),
    rotor('fanRR', 1, 1),
    pod('podL', -1),
    pod('podR', 1),
    box('wingL', [-1.2, 1.55, -1.25], [-0.74, 2.3, 1.25]),
    box('wingR', [0.74, 1.55, -1.25], [1.2, 2.3, 1.25]),
    box('hull', [-0.74, 1, -2.05], [0.74, 2.12, 1.25]),
    // Over the back only the organ pipes and the top of the halo are solid.
    box('crest', [-0.43, 2.12, -0.72], [0.43, 2.5, -0.38]),
    box('halo', [-0.4, 2.12, 0.58], [0.4, 2.42, 0.88]),
    box('tail', [-0.48, 1.08, 1.25], [0.48, 1.95, 2.2]),
    box('fin', [-0.12, 1.95, 1.4], [0.12, 2.4, 2.02]),
    // Under the hull: the eye and banners hang low at the nose, behind them it is just the keel.
    box('eye', [-0.48, 0.5, -1.84], [0.48, 1, -1.25]),
    box('belly', [-0.48, 0.78, -1.25], [0.48, 1, 0.75]),
  ]),
});
