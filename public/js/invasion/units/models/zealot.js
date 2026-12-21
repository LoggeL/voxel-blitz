// ZEALOT. Cheap Iron Choir spray infantry: a starved frame with bare ribs, one shoulder of armour, a screaming bone
// mask under an oxblood cowl and a ring of nails. It runs hunched and flat out behind a belt-fed rifle that is far
// too big for it; the ammunition drum on its back feeds it.
// Rig: pelvis > torso > (head > jaw, gun, pack, two IK arms), pelvis > two IK legs. The rags hang from the thighs.
// The jaw is the telegraph of the bite: it rears back with its mouth wide open (WINDUP 0.28 s), then snaps shut at
// the first moment of ATTACK. Without the rifle it runs with its claws out.
import { kit as K } from '../kit.js';
import { bendLeg, clamp, makeArm, mix, reach, runFoot, sagittalLeg } from '../rig.js';

const { THREE, deepen } = K;
const A = K.anim, S = A.STATE, PI = Math.PI;

// ---- landmarks, model space at rest -----------------------------------------------------------------
const HIP = [0.105, 0.95, 0], KNEE = [0.118, 0.53, -0.015], ANKLE = [0.122, 0.1, 0.02];
const SH = [0.225, 1.45, 0], EL = [0.27, 1.16, 0.02], HA = [0.285, 0.85, -0.02];
const GUN = [0.14, 1.28, -0.12], GRIP_R = [0.14, 1.16, -0.2], GRIP_L = [0.1, 1.215, -0.62], MUZZLE = [0.14, 1.28, -1.12];
const STRIDE = 2.0;

function build(kit) {
  const { geo, merge, mirror } = kit;

  const pelvis = [
    geo.sphere(0.125, { mat: 'dark', at: [0, 0.965, 0], scale: [1.08, 0.7, 0.82], seg: [10, 6] }),
    geo.lathe([[0.138, 1.0], [0.158, 1.012], [0.158, 1.04], [0.136, 1.055]], { mat: 'brass', scale: [1, 1, 0.8], seg: 14 }),
    geo.cyl(0.055, 0.045, { mat: 'brass', axis: 'x', at: [0.14, 0.95, 0], seg: 9 }),
    geo.cyl(0.055, 0.045, { mat: 'brass', axis: 'x', at: [-0.14, 0.95, 0], seg: 9 }),
    // spare rounds on the belt
    [-2, -1, 0, 1, 2].map(i => geo.cyl(0.015, 0.075, { mat: 'brass', at: [i * 0.042, 1.02, -0.132 + i * i * 0.004], seg: 6 })),
    geo.plate(0.2, 0.13, 0.024, { mat: 'shade', at: [0, 0.94, 0.105], bend: -1.2 }),
  ];

  // ---- bare ribs over a dark chest, one side of plate
  const rib = (y, r, tilt) => geo.torus(r, 0.0155, { mat: 'ceramic', arc: PI * 1.52, rot: [tilt, -PI * 0.26, 0], at: [0, y, -0.004], scale: [1, 1, 0.8], seg: 11, tubeSeg: 3 });
  const torso = [
    geo.lathe([[0.001, 1.02], [0.082, 1.02], [0.1, 1.05], [0.078, 1.08], [0.098, 1.11], [0.08, 1.14], [0.12, 1.19], [0.158, 1.29], [0.168, 1.4], [0.13, 1.5], [0.07, 1.545], [0.001, 1.55]],
      { mat: 'dark', scale: [1, 1, 0.78], seg: 13 }),
    rib(1.2, 0.14, 0.2), rib(1.262, 0.163, 0.16), rib(1.324, 0.178, 0.12), rib(1.386, 0.183, 0.08),
    // sternum with its nail
    geo.box(0.045, 0.27, 0.03, { mat: 'ceramic', at: [0, 1.315, -0.152], rot: [0.08, 0, 0], bevel: 0.012 }),
    geo.cone(0.017, 0.1, { mat: 'brass', at: [0, 1.24, -0.176], rot: [PI + 0.08, 0, 0], seg: 6 }),
    geo.box(0.085, 0.016, 0.02, { mat: 'brass', at: [0, 1.298, -0.17], bevel: 0 }),
    // spine
    [0, 1, 2, 3, 4].map(i => geo.box(0.05, 0.034, 0.06, { mat: 'steel', at: [0, 1.1 + i * 0.05, 0.105 + i * 0.008], bevel: 0 })),
    // half a breastplate on the left, collarbones
    geo.plate(0.2, 0.17, 0.028, { mat: 'ceramic', at: [-0.108, 1.44, -0.13], rot: [0.28, 0.5, 0.06], bend: 0.9 }),
    geo.limb([0.03, 1.5, -0.11], [0.2, 1.475, -0.02], 0.021, { mat: 'ceramic', seg: 6 }),
    // sash of rounds over the right shoulder
    geo.plate(0.085, 0.42, 0.018, { mat: 'cloth', at: [0.045, 1.36, -0.172], rot: [0.12, -0.2, -0.62], bend: 0.35 }),
    [0, 1, 2, 3].map(i => geo.cyl(0.0135, 0.082, { mat: 'brass', axis: 'x', at: [0.133 - i * 0.046, 1.48 - i * 0.06, -0.176 - Math.sin(i * 0.8) * 0.015], rot: [0, 0, -0.62], seg: 6 })),
    // cowl: wrapped round the neck, a ragged cape down the back
    geo.lathe([[0.2, 1.44], [0.205, 1.485], [0.165, 1.545], [0.115, 1.6], [0.09, 1.615]], { mat: 'cloth', scale: [1.08, 1, 0.9], seg: 14 }),
    geo.torus(0.128, 0.03, { mat: 'cloth', tint: 0.84, at: [0, 1.575, -0.012], rot: [0.16, 0, 0], scale: [1, 1, 0.95], seg: 14, tubeSeg: 5 }),
    geo.cyl(0.046, 0.1, { mat: 'dark', at: [0, 1.62, 0], seg: 8 }),
    // harness of the drum
    geo.box(0.05, 0.05, 0.12, { mat: 'steel', at: [0.09, 1.44, 0.15], bevel: 0 }),
    geo.box(0.05, 0.05, 0.12, { mat: 'steel', at: [-0.09, 1.44, 0.15], bevel: 0 }),
  ];

  // ---- the mask: long face, hollow eyes, an open throat
  const front = 1.5 * PI, open = 0.66;
  const head = [
    geo.sphere(0.112, { mat: 'dark', at: [0, 1.752, 0], scale: [0.95, 1.12, 1.05], seg: [12, 8] }),
    // brow and cheekbones
    geo.sphere(0.121, { mat: 'ceramic', at: [0, 1.775, -0.018], scale: [0.92, 1.05, 1.03], seg: [12, 5], phi: [front - 1.05, 2.1], theta: [0.62, 0.74] }),
    geo.limb([0.09, 1.742, -0.075], [0.028, 1.705, -0.127], 0.021, { mat: 'ceramic', r2: 0.016, seg: 6 }),
    geo.limb([-0.09, 1.742, -0.075], [-0.028, 1.705, -0.127], 0.021, { mat: 'ceramic', r2: 0.016, seg: 6 }),
    geo.box(0.022, 0.075, 0.03, { mat: 'ceramic', at: [0, 1.745, -0.128], rot: [-0.1, 0, 0], bevel: 0.008 }),
    deepen(geo.slit(0.058, 0.026, { at: [0.045, 1.757, -0.109], rot: [0, -0.35, 0.42], d: 0.03 }), 0.62),
    deepen(geo.slit(0.058, 0.026, { at: [-0.045, 1.757, -0.109], rot: [0, 0.35, -0.42], d: 0.03 }), 0.62),
    // upper teeth and the throat behind them
    geo.plate(0.09, 0.024, 0.02, { mat: 'ceramic', at: [0, 1.69, -0.124], bend: 1.4 }),
    [-2, -1, 0, 1, 2].map(i => geo.cone(0.0095, 0.03, { mat: 'brass', at: [i * 0.019, 1.668, -0.122 + i * i * 0.004], rot: [PI, 0, 0], seg: 4 })),
    deepen(geo.sphere(0.036, { mat: 'core', at: [0, 1.665, -0.066], scale: [1, 0.8, 0.8], seg: [8, 5] }), 0.6),
    // hood, open at the face, drawn to a point behind
    geo.sphere(0.158, { mat: 'cloth', at: [0, 1.768, 0.014], scale: [0.95, 1.08, 1.12], seg: [16, 9], phi: [front + open, 2 * PI - 2 * open], theta: [0, 2.35] }),
    geo.sphere(0.164, { mat: 'cloth', tint: 0.88, at: [0, 1.782, 0.004], scale: [0.95, 1.07, 1.2], seg: [8, 4], phi: [front - open - 0.08, 2 * open + 0.16], theta: [0, 1.02] }),
    geo.cone(0.112, 0.27, { mat: 'cloth', at: [0, 1.845, 0.16], rot: [2.02, 0, 0], scale: [1, 1, 1], seg: 10 }),
    geo.limb([0, 1.79, 0.275], [0, 1.68, 0.3], 0.022, { mat: 'cloth', tint: 0.84, r2: 0.008, seg: 6 }),
    // ring of nails
    geo.torus(0.166, 0.011, { at: [0, 1.852, -0.004], rot: [0.2, 0, 0], scale: [0.96, 1, 1.12], seg: 16, tubeSeg: 4 }),
    [0, 1, 2, 3, 4, 5, 6].map(i => {
      const a = i / 7 * 2 * PI;
      return geo.cone(0.013, 0.085, { mat: 'brass', at: [Math.sin(a) * 0.168, 1.882 + Math.cos(a) * 0.033, -Math.cos(a) * 0.19], rot: [-Math.cos(a) * 0.42 + 0.2, 0, -Math.sin(a) * 0.42], seg: 5 });
    }),
  ];
  const jaw = [
    geo.plate(0.1, 0.05, 0.022, { mat: 'ceramic', at: [0, 1.632, -0.116], rot: [0.12, 0, 0], bend: 1.7 }),
    geo.box(0.05, 0.034, 0.03, { mat: 'ceramic', at: [0, 1.612, -0.118], bevel: 0.012 }),
    geo.limb([0.052, 1.645, -0.085], [0.074, 1.69, 0.01], 0.014, { mat: 'brass', seg: 5 }),
    geo.limb([-0.052, 1.645, -0.085], [-0.074, 1.69, 0.01], 0.014, { mat: 'brass', seg: 5 }),
    [-1.5, -0.5, 0.5, 1.5].map(i => geo.cone(0.0095, 0.032, { mat: 'brass', at: [i * 0.021, 1.668, -0.112 + i * i * 0.004], seg: 4 })),
  ];

  // ---- rifle: a receiver, a jacketed barrel and a bell of a muzzle
  const gx = GUN[0], gy = GUN[1];
  const ring = (z, r) => geo.torus(r, 0.0095, { axis: 'z', at: [gx, gy, z], seg: 11, tubeSeg: 3 });
  const gun = [
    geo.box(0.1, 0.13, 0.34, { mat: 'steel', at: [gx, gy, -0.2], bevel: 0.026 }),
    geo.box(0.108, 0.052, 0.2, { mat: 'ceramic', at: [gx, gy + 0.054, -0.2], bevel: 0.016 }),
    geo.box(0.07, 0.09, 0.07, { mat: 'brass', at: [gx, gy - 0.004, -0.015], bevel: 0.018 }),
    geo.box(0.046, 0.14, 0.06, { mat: 'dark', at: [gx, gy - 0.115, -0.2], rot: [-0.3, 0, 0], bevel: 0.016 }),
    deepen(geo.box(0.114, 0.022, 0.15, { mat: 'amber', at: [gx, gy + 0.012, -0.24], bevel: 0 }), 0.7),
    // drum under the receiver with its feed
    geo.cyl(0.088, 0.095, { mat: 'dark', axis: 'x', at: [gx, gy - 0.115, -0.39], seg: 14, bevel: 0.016 }),
    geo.cyl(0.05, 0.106, { mat: 'brass', axis: 'x', at: [gx, gy - 0.115, -0.39], seg: 8 }),
    geo.cyl(0.036, 0.52, { mat: 'dark', axis: 'z', at: [gx, gy, -0.64], seg: 9 }),
    geo.cyl(0.05, 0.34, { mat: 'steel', axis: 'z', at: [gx, gy, -0.6], seg: 9, open: true }),
    ring(-0.45, 0.054), ring(-0.58, 0.054), ring(-0.71, 0.054),
    geo.cyl(0.018, 0.4, { mat: 'brass', axis: 'z', at: [gx, gy + 0.066, -0.56], seg: 6 }),
    // foregrip for the left hand
    geo.box(0.05, 0.1, 0.05, { mat: 'dark', at: [gx - 0.036, gy - 0.07, -0.62], rot: [0.15, 0, 0.35], bevel: 0.014 }),
    geo.lathe([[0.034, 0], [0.046, 0.03], [0.046, 0.075], [0.08, 0.16], [0.07, 0.16], [0.03, 0.09]], { mat: 'brass', rot: [-PI / 2, 0, 0], at: [gx, gy, -0.92], seg: 12 }),
    deepen(geo.cyl(0.034, 0.012, { mat: 'amber', axis: 'z', at: [gx, gy, -1.0], seg: 8 }), 0.7),
    // loose end of the belt
    geo.limb([gx + 0.06, gy - 0.02, -0.22], [gx + 0.1, gy - 0.13, -0.16], 0.024, { mat: 'brass', seg: 5 }),
    geo.limb([gx + 0.1, gy - 0.13, -0.16], [gx + 0.09, gy - 0.2, -0.05], 0.022, { mat: 'brass', seg: 5 }),
  ];

  const pack = [
    geo.cyl(0.165, 0.3, { mat: 'steel', axis: 'x', at: [0, 1.33, 0.35], seg: 16, bevel: 0.03 }),
    geo.torus(0.168, 0.016, { axis: 'x', at: [0.12, 1.33, 0.35], seg: 16, tubeSeg: 4 }),
    geo.torus(0.168, 0.016, { axis: 'x', at: [-0.12, 1.33, 0.35], seg: 16, tubeSeg: 4 }),
    // the load shows red through three slots
    [-0.066, 0, 0.066].map(x => deepen(geo.slit(0.03, 0.2, { mat: 'core', at: [x, 1.35, 0.51], rot: [0.15, 0, 0], d: 0.05 }), 0.62)),
    geo.plate(0.3, 0.12, 0.026, { mat: 'ceramic', at: [0, 1.505, 0.33], rot: [-0.9, 0, 0], bend: -0.5 }),
    geo.cross(0.15, { at: [0, 1.2, 0.485], rot: [-0.7, 0, 0], d: 0.018 }),
    geo.box(0.1, 0.13, 0.1, { mat: 'brass', at: [0.1, 1.2, 0.24], bevel: 0.02 }),
    geo.cyl(0.022, 0.18, { mat: 'brass', at: [-0.09, 1.55, 0.31], seg: 7 }),
    geo.cyl(0.016, 0.012, { mat: 'amber', at: [-0.09, 1.645, 0.31], seg: 6 }),
    // belt round the right hip
    [[0.14, 1.2, 0.22], [0.27, 1.12, 0.1], [0.3, 1.09, -0.04]].map((a, i, l) => l[i + 1] && geo.limb(a, l[i + 1], 0.026, { mat: 'brass', seg: 5 })),
  ];

  // ---- arms: rods with a forearm guard; the pauldron sits on the left only
  const upperBase = [
    geo.sphere(0.062, { mat: 'brass', at: SH, seg: [10, 6] }),
    geo.limb([0.235, 1.4, 0], EL, 0.032, { mat: 'dark', seg: 6 }),
    geo.limb([0.244, 1.34, 0.004], [0.262, 1.22, 0.014], 0.05, { mat: 'ceramic', r2: 0.041, seg: 8 }),
    geo.cyl(0.042, 0.1, { mat: 'brass', axis: 'x', at: EL, seg: 9 }),
  ];
  const rag = [
    geo.torus(0.058, 0.021, { mat: 'cloth', at: [0.236, 1.385, 0], rot: [0, 0, 0.15], seg: 9, tubeSeg: 4 }),
    geo.plate(0.09, 0.17, 0.014, { mat: 'cloth', at: [0.29, 1.3, 0.045], rot: [0.12, -1.9, 0.1], bend: 0.9 }),
  ];
  const pauldron = [
    geo.sphere(0.128, { mat: 'ceramic', at: [0.238, 1.462, 0], scale: [0.98, 0.98, 1.18], rot: [0, 0, -0.4], seg: [14, 6], theta: [0, 1.7] }),
    geo.torus(0.124, 0.012, { at: [0.232, 1.446, 0], scale: [0.98, 1, 1.18], rot: [0, 0, -0.4], seg: 14, tubeSeg: 3 }),
    geo.sphere(0.108, { mat: 'shade', at: [0.258, 1.38, 0], scale: [0.88, 0.95, 1.1], rot: [0, 0, -0.24], seg: [12, 3], theta: [0.6, 1.0] }),
    [-0.07, 0, 0.07].map(z => geo.cone(0.016, 0.085, { mat: 'brass', at: [0.31, 1.575 - Math.abs(z) * 0.3, z], rot: [0, 0, -0.55], seg: 5 })),
  ];
  const finger = (z, bendIn) => [
    geo.limb([0.285, 0.85, -0.02 + z], [0.29, 0.785, -0.045 + z * 1.5], 0.0115, { mat: 'steel', seg: 5 }),
    geo.cone(0.013, 0.08, { mat: 'brass', at: [0.281 - bendIn, 0.752, -0.056 + z * 1.6], rot: [PI, 0, -0.2], seg: 5 }),
  ];
  const fore = merge([
    geo.limb(EL, HA, 0.027, { mat: 'dark', seg: 6 }),
    geo.lathe([[0.001, 0.93], [0.042, 0.935], [0.05, 0.98], [0.057, 1.06], [0.044, 1.115], [0.001, 1.12]], { mat: 'ceramic', at: [0.278, 0, 0.004], scale: [0.9, 1, 1.1], seg: 9 }),
    geo.torus(0.045, 0.01, { at: [0.279, 0.945, 0], seg: 9, tubeSeg: 3 }),
    geo.box(0.045, 0.07, 0.075, { mat: 'dark', at: [0.285, 0.868, -0.02], bevel: 0.018 }),
    finger(-0.03, 0), finger(0, 0), finger(0.03, 0),
    geo.limb([0.265, 0.87, -0.045], [0.232, 0.81, -0.06], 0.012, { mat: 'steel', seg: 5 }),
  ]);

  const thigh = merge([
    geo.limb(HIP, KNEE, 0.036, { mat: 'dark', seg: 6 }),
    geo.limb([0.112, 0.85, -0.022], [0.117, 0.65, -0.03], 0.066, { mat: 'ceramic', r2: 0.052, seg: 9 }),
    geo.torus(0.054, 0.011, { at: [0.117, 0.62, -0.024], seg: 9, tubeSeg: 3 }),
    geo.cyl(0.013, 0.24, { mat: 'brass', at: [0.115, 0.74, 0.052], seg: 5 }),
    // rags from the belt: one in front, one behind, torn at different lengths
    geo.plate(0.15, 0.36, 0.014, { mat: 'cloth', at: [0.075, 0.81, -0.108], rot: [0.05, -0.25, 0.04], bend: 0.7 }),
    geo.arch(0.146, 0.11, 0.014, { mat: 'cloth', point: 1, bevel: 0, rot: [0, -0.25, PI + 0.04], at: [0.075, 0.635, -0.118] }),
    geo.plate(0.19, 0.42, 0.014, { mat: 'cloth', tint: 0.85, at: [0.095, 0.785, 0.118], rot: [-0.07, 0.2, 0.05], bend: -0.9 }),
    geo.arch(0.17, 0.12, 0.014, { mat: 'cloth', tint: 0.85, point: 1, bevel: 0, rot: [0, 0.2, PI + 0.05], at: [0.1, 0.58, 0.132] }),
  ]);
  const shin = merge([
    geo.cyl(0.046, 0.115, { mat: 'brass', axis: 'x', at: KNEE, seg: 10, bevel: 0.012 }),
    geo.sphere(0.056, { mat: 'ceramic', at: [0.118, 0.54, -0.055], scale: [0.95, 1.35, 0.7], seg: [9, 6] }),
    geo.cone(0.018, 0.07, { mat: 'brass', at: [0.118, 0.575, -0.105], rot: [-0.95, 0, 0], seg: 5 }),
    geo.limb(KNEE, ANKLE, 0.031, { mat: 'dark', seg: 6 }),
    geo.plate(0.115, 0.3, 0.024, { mat: 'ceramic', at: [0.12, 0.33, -0.05], rot: [-0.07, 0, 0], bend: 1.9 }),
    geo.cyl(0.02, 0.26, { mat: 'steel', at: [0.12, 0.32, 0.052], rot: [-0.08, 0, 0], seg: 6 }),
    geo.torus(0.05, 0.011, { at: [0.121, 0.175, 0.004], seg: 9, tubeSeg: 3 }),
  ]);
  // Splayed iron toes instead of a boot.
  const toe = (x, a, l) => geo.limb([0.122 + x * 0.4, 0.05, -0.03], [0.122 + x + Math.sin(a) * l, 0.026, -0.03 - Math.cos(a) * l], 0.026, { mat: 'steel', r2: 0.018, seg: 6 });
  const foot = merge([
    geo.sphere(0.046, { mat: 'brass', at: ANKLE, seg: [8, 5] }),
    geo.box(0.096, 0.06, 0.15, { mat: 'ceramic', at: [0.122, 0.062, -0.01], bevel: 0.024 }),
    toe(-0.028, -0.2, 0.11), toe(0, 0, 0.13), toe(0.028, 0.2, 0.11),
    [[-0.05, -0.155], [0, -0.178], [0.05, -0.155]].map(([x, z]) => geo.cone(0.015, 0.05, { mat: 'brass', axis: 'z', rot: [PI - 0.15, 0, 0], at: [0.122 + x, 0.022, z], seg: 5 })),
    geo.cone(0.024, 0.075, { mat: 'brass', axis: 'z', rot: [0.15, 0, 0], at: [0.122, 0.03, 0.09], seg: 5 }),
  ]);

  const part = (name, parent, pivot, geometry, shadow) => ({ name, parent, pivot, geometry: merge(geometry), shadow });
  const left = v => [-v[0], v[1], v[2]];
  return { parts: [
    part('pelvis', -1, [0, 0.97, 0], pelvis, false),
    part('torso', 0, [0, 1.04, 0], torso, true),
    part('head', 1, [0, 1.62, 0], head, true),
    part('jaw', 2, [0, 1.69, 0.005], jaw, false),
    part('gun', 1, GUN.slice(), gun, true),
    part('pack', 1, [0, 1.34, 0.2], pack, true),
    part('upperR', 1, SH.slice(), [upperBase, rag], true),
    part('foreR', 6, EL.slice(), fore.clone(), false),
    part('upperL', 1, left(SH), mirror(merge([upperBase, pauldron])), true),
    part('foreL', 8, left(EL), mirror(fore), false),
    part('thighR', 0, HIP.slice(), thigh.clone(), true),
    part('shinR', 10, KNEE.slice(), shin.clone(), true),
    part('footR', 11, ANKLE.slice(), foot.clone(), false),
    part('thighL', 0, left(HIP), mirror(thigh), true),
    part('shinL', 13, left(KNEE), mirror(shin), true),
    part('footL', 14, left(ANKLE), mirror(foot), false),
  ] };
}

const ARM_R = makeArm(SH, EL, HA, 1, 'upperR', 'foreR'), ARM_L = makeArm(SH, EL, HA, -1, 'upperL', 'foreL');
const LEG = sagittalLeg(HIP, KNEE, ANKLE);
const LEGS = [['thighR', 'shinR', 'footR'], ['thighL', 'shinL', 'footL']];
const _e = new THREE.Euler(), _gr = new THREE.Vector3(), _gl = new THREE.Vector3(), _v = new THREE.Vector3();

/** A twitch that holds still between jerks: -1..1. */
const twitch = (t, seed) => { const n = Math.floor(t), f = A.smooth((t - n) * 6), h = i => Math.sin(i * 127.1 + seed * 311.7); return mix(h(n - 1), h(n), f); };

function pose(p, u, t) {
  const st = u.state, T = u.stateTime, seed = u.seed * 6.283, armed = !u.lost('gun');
  const g = A.gait(u, STRIDE), dying = st === S.DYING, k = dying ? 0 : g.k, go = dying ? 0 : g.go;
  const run = k * (st === S.MOVE || st === S.IDLE ? 1 : 0.4), still = 1 - k;
  const ay = clamp(u.aimYaw, -1.2, 1.2), ap = clamp(u.aimPitch, -0.8, 1);
  const firing = armed && !dying ? 1 - A.smooth((u.shotTime - 0.2) / 0.35) : 0, recoil = armed && !dying ? A.recoil(u, 26) : 0;
  const flinch = dying ? 0 : A.flinch(u), rattle = firing * Math.sin(t * 57 + seed);

  // The bite: rear up with the claws out and the jaw wide, then all of it thrown forward at once.
  const rear = st === S.WINDUP ? A.easeOut(T / 0.2) : st === S.ATTACK ? 1 - A.smooth(T / 0.06) : 0;
  const snap = st === S.ATTACK ? A.smooth(T / 0.07) * (1 - A.smooth((T - 0.13) / 0.2)) : 0;
  // Tripped: it is thrown forward, catches itself on one leg and wrenches upright.
  const trip = st === S.STAGGER ? A.smooth(T / 0.09) * (1 - A.smooth((T - 0.26) / 0.34)) : 0;
  const jump = st === S.JUMP ? A.smooth(T / 0.12) : 0, climb = st === S.CLIMB ? 1 : 0;

  // Death: the legs stop, the rest of it does not. Face down over the rifle, or round and onto its side.
  const spin = u.seed * 7.7 % 1 > 0.55 ? 1 : 0, side = A.fallSide(u);
  const buckle = dying ? A.smooth(T / 0.24) : 0, f0 = dying ? A.clamp01((T - 0.13) / 0.42) : 0, fall = f0 * f0;
  const bounce = dying ? A.bump((T - 0.55) / 0.24) * 0.1 : 0;

  // ---- pelvis: low and ahead of its feet
  const bob = g.s * g.s;
  let px = Math.sin(t * 0.9 + seed) * 0.02 * still, py = -0.045 - run * (0.075 - 0.055 * bob), pz = -0.02 * run;
  py += -rear * 0.09 - snap * 0.13 - trip * 0.12 - firing * still * 0.05; pz += rear * 0.13 - snap * 0.3 - trip * 0.12;
  let prx = -0.1 * run, pry = g.s * 0.16 * run, prz = g.c * 0.05 * run;
  if (dying) {
    py = mix(mix(py, -0.26, buckle), -0.79, fall) + bounce; pz = -0.18 * buckle - 0.2 * fall;
    prx = -1.45 * fall * (1 - 0.18 * spin) + bounce * 0.8; prz = side * fall * (0.12 + 1.05 * spin); pry = side * (0.3 * buckle + 0.75 * spin * fall);
  }
  p.move('pelvis', px, py, pz);
  p.rot('pelvis', prx, pry, prz);

  // ---- torso: always hunched
  const breath = Math.sin(t * 3.1 + seed);
  let trx = -0.2 - 0.16 * run + breath * 0.018 * still - firing * 0.05 + recoil * 0.05 + flinch * 0.1;
  let tryy = ay * 0.62 - pry * 1.5 + twitch(t * 0.7 + seed, u.seed) * 0.09 * still + rattle * 0.022, trz = -g.c * 0.07 * run + rattle * 0.014;
  trx += rear * 0.62 - snap * 0.55 - trip * 0.75 - jump * 0.1; tryy += side * (rear * 0.35 - snap * 0.3) + trip * side * 0.5; trz += trip * side * 0.3;
  if (dying) { trx = mix(mix(trx, -0.45, buckle), 0.16, fall) + bounce; tryy = mix(tryy, side * 0.3, fall); trz = side * 0.2 * fall; }
  p.rot('torso', trx, tryy, trz);
  p.move('torso', 0, 0, recoil * 0.02);

  // ---- head: jerks from one thing to the next; it keeps its eyes on the prey while the body heaves
  const jerk = twitch(t * 1.7 + seed, u.seed + 0.3), hx = -(trx + prx) * 0.8 + ap * 0.5;
  let hrx = hx + jerk * 0.08 * still + flinch * 0.2, hry = (ay - tryy - pry) * 0.8 + jerk * 0.45 * still * (1 - firing), hrz = twitch(t * 1.1, u.seed + 0.7) * 0.22 * (0.4 + 0.6 * still);
  hrx += rear * 0.2 - snap * 0.25 + trip * 0.35; hrz += rear * side * 0.3; hry += snap * side * 0.25;
  let gape = 0.1 + 0.1 * Math.max(0, breath) + firing * (0.38 + 0.16 * Math.sin(t * 31 + seed)) + rear * 0.95 + run * 0.12 + trip * 0.4 + flinch * 0.3;
  gape *= 1 - snap;
  if (dying) { hrx = mix(mix(hrx, -0.4, buckle), 0.5, fall); hry = side * 0.9 * fall; hrz = side * 0.3 * fall; gape = 0.5 + 0.3 * fall; }
  p.rot('head', hrx, hry, hrz);
  p.move('head', 0, 0, -0.05 * snap - 0.02 * run);
  p.rot('jaw', -gape * 0.75, 0, 0);

  // ---- rifle at the hip; it climbs and drags the frame around while it fires
  let grx = mix(-0.32 + 0.1 * bob * run, ap - trx - prx + 0.05 * recoil + 0.03 * rattle, firing);
  let gry = mix(0.42 + g.s * 0.12 * run, ay - tryy - pry + 0.02 * Math.sin(t * 23 + seed), firing), grz = mix(0.12, -0.05, firing);
  let gx = -0.02 * (1 - firing), gy = mix(-0.03 + 0.03 * bob * run, 0.01, firing), gz = mix(0.05, 0.02, firing) + recoil * 0.07;
  if (armed) {
    // Swept aside for the bite.
    grx = mix(grx, -0.75, rear); gry = mix(gry, -0.55, rear); gx += rear * 0.1 + snap * 0.08; gz += rear * 0.14; grx -= snap * 0.5; gry -= snap * 0.5;
    grx -= trip * 0.6; gry += trip * 0.5;
    if (jump) { grx = mix(grx, 0.35, jump); gry = mix(gry, 0.7, jump); }
    if (climb) { grx = -1.2; gry = 0.2; grz = 0.5; gx = 0.05; gy = 0.02; gz = 0.36; }
    if (dying) { grx = mix(mix(grx, -0.5, buckle), 0.25, fall); gry = mix(gry, 0.9, fall); grz = mix(grz, 1.2, fall); gx = mix(gx, 0.06, fall); gy = mix(gy, 0.02, fall); gz = mix(gz, -0.12, fall); }
  }
  p.rot('gun', grx, gry, grz);
  p.move('gun', gx, gy, gz);

  // ---- arms, in torso space
  let bx = 0.6, lx = -0.9, by = -0.5, ly = -0.6, bz = 0.9, lz = 0.3;
  const pump = g.c * run;
  if (armed) {
    _e.set(grx, gry, grz, 'YXZ');
    _gr.set(GRIP_R[0] - GUN[0], GRIP_R[1] - GUN[1], GRIP_R[2] - GUN[2]).applyEuler(_e);
    _gl.set(GRIP_L[0] - GUN[0], GRIP_L[1] - GUN[1], GRIP_L[2] - GUN[2]).applyEuler(_e);
    _gr.x += GUN[0] + gx; _gr.y += GUN[1] + gy; _gr.z += GUN[2] + gz;
    _gl.x += GUN[0] + gx; _gl.y += GUN[1] + gy; _gl.z += GUN[2] + gz;
    // The left hand lets go to grab.
    if (rear || snap) _gl.lerp(_v.set(mix(-0.5, -0.1, snap), mix(1.62, 1.36, snap), mix(0.02, -0.58, snap)), Math.max(rear, snap));
  } else {
    // Claws: reaching ahead of the run, one after the other.
    _gr.set(0.3 - 0.06 * run, 1.02 + 0.24 * run + pump * 0.14, -0.2 - 0.16 * run - pump * 0.3);
    _gl.set(-0.3 + 0.06 * run, 1.02 + 0.24 * run - pump * 0.14, -0.2 - 0.16 * run + pump * 0.3);
    for (let i = 0; i < 2; i++) {
      const hand = i ? _gl : _gr, s = i ? -1 : 1;
      hand.lerp(_v.set(s * 0.5, 1.72, 0.1), rear).lerp(_v.set(s * 0.09, 1.3, -0.6), snap);
    }
    bx = 1; lx = -1; bz = 0.7; lz = 0.7;
  }
  if (trip) { _gl.lerp(_v.set(-0.5, 1.45 + 0.25 * Math.sin(T * 16), -0.32), trip); if (!armed) _gr.lerp(_v.set(0.5, 1.45 - 0.25 * Math.sin(T * 16), -0.32), trip); }
  if (jump) _gl.lerp(_v.set(-0.52, 1.55, -0.12), jump * 0.8);
  if (climb) {
    const c = Math.sin(t * 7 + seed);
    _gr.set(0.2, 1.75 + c * 0.24, -0.3); _gl.set(-0.2, 1.75 - c * 0.24, -0.3); bx = 1; lx = -1;
  }
  if (dying) {
    const flail = A.bump(T / 0.4) * 0.3;
    _gr.lerp(_v.set(0.46, 1.4 + flail, -0.2), buckle).lerp(_v.set(0.36, 1.82, -0.14), fall);
    _gl.lerp(_v.set(-0.5, 1.35 + flail * 1.3, -0.16), buckle).lerp(_v.set(-0.42, 1.2, -0.3 + 0.2 * spin), fall);
    bx = 1; lx = -1;
  }
  reach(p, ARM_R, _gr, bx, by, bz);
  reach(p, ARM_L, _gl, lx, ly, lz);

  // ---- legs
  const cyc = g.ph / (2 * PI), wide = Math.max(firing * still, rear, snap * 0.6), hipY = HIP[1] - 0.97, cp = Math.cos(prx), sp = Math.sin(prx);
  for (let i = 0; i < 2; i++) {
    const s = i ? -1 : 1, [upper, lower, sole] = LEGS[i];
    const f = runFoot(cyc + i * 0.5, STRIDE, mix(0.52, 0.36, k), 0.07 + 0.16 * k, k, 0.13);
    let fy = ANKLE[1] + f.y * go, fz = ANKLE[2] + f.z * go + 0.05 * run + s * (0.05 * still + 0.13 * wide), pitch = f.pitch * go;
    // Out of the crouch the front foot stamps into the bite; tripped, the left one is thrown out to catch the fall.
    if (i && snap) fz -= snap * 0.32; else if (!i && snap) { fy += 0.05 * snap; pitch -= 0.5 * snap; }
    if (trip) { fz += i ? -0.42 * trip : 0.3 * trip; if (!i) { fy += 0.12 * trip; pitch -= 0.8 * trip; } }
    // The foot in the frame of the leaning pelvis.
    const dy = fy - 0.97 - py, dz = fz - pz, a = bendLeg(LEG, dy * cp + dz * sp - hipY, dz * cp - dy * sp);
    let th = a.upper, sh = a.lower, ft = pitch - a.sum - prx, splay = s * (0.03 + 0.07 * wide) - prz * (1 - fall);
    if (jump) { th = mix(th, i ? 0.35 : 1.05, jump); sh = mix(sh, i ? -0.9 : -1.5, jump); ft = mix(ft, -0.3, jump); }
    if (climb) { const c = Math.sin(t * 7 + seed) * s; th = 0.8 - c * 0.5; sh = -1.4 + c * 0.45; ft = 0.3; }
    if (dying) {
      const late = A.smooth((T - 0.2 - i * 0.05) / 0.4), kick = A.bump((T - 0.5) / 0.3) * 0.5;
      th = mix(mix(th, i ? 0.5 : 0.1, buckle), (i ? -0.12 : 0.22) + 0.5 * spin * (i ? 1 : 0.4), late); sh = mix(mix(sh, -1.1, buckle), (i ? -0.2 : -0.5) - 0.7 * spin - kick, late); ft = mix(ft, -0.75, late);
      splay = mix(splay, s * 0.2, late);
    }
    p.rot(upper, th, 0, splay);
    p.rot(lower, sh, 0, 0);
    p.rot(sole, ft, 0, -splay);
  }

  // ---- glow: eyes and throat flare with the mouth, the drum heats with the burst
  if (dying) {
    p.glowAll(Math.max(0.06, (1 - A.smooth(T / 0.8)) * (0.55 + 0.45 * Math.sign(Math.sin(T * 37 + seed)))));
  } else {
    p.glow('head', 0.9 + gape * 0.9 + rear * 1.6 + 0.12 * Math.sin(t * 11 + seed));
    p.glow('gun', 0.7 + firing * 0.9 + recoil * 2.5);
    p.glow('pack', 0.85 + firing * 0.5 + 0.12 * Math.sin(t * 6 + seed) + trip * 1.5);
  }
}

export default {
  id: 'zealot',
  motion: { legs: LEGS.map(([upper, lower, foot]) => ({ upper, lower, foot })), lean: 1.2 },
  build,
  pose,

  custom(name, args, ctx) {
    if (!ctx?.fx || !ctx.partPoint) return;
    if (name === 'trip') {
      const at = ctx.partPoint('pack', [0, 1.4, 0.5]);
      if (at) {
        ctx.fx.sparks(at[0], at[1], at[2], 14, { speed: 5, size: 0.7, life: 0.4 });
        ctx.fx.emit('smoke', at, { count: 2, scale: 0.4 });
      }
    } else if (name === 'part') {
      const at = args?.[0] === 'gun' ? ctx.partPoint('gun', [0.12, 1.25, -0.5]) : ctx.partPoint('pack', [0, 1.4, 0.4]);
      if (at) {
        ctx.fx.sparks(at[0], at[1], at[2], 16, { speed: 6, size: 0.8, life: 0.45 });
        ctx.fx.emit('smoke', at, { count: 2, scale: 0.5 });
      }
    }
  },

  // Muzzle flash on every round: the whole point of the unit is that it is loud.
  frame(u, dt, ctx) {
    if (u.dist > 90 || !ctx?.fx || !ctx.partPoint || u.shotTime > 0.05 || u.lost('gun')) return;
    const at = ctx.partPoint('gun', MUZZLE);
    if (at) ctx.fx.sparks(at[0], at[1], at[2], 3, { color: 0xffd27a, speed: 3, size: 0.7, life: 0.12 });
  },
};
