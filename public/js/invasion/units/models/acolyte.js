// ACOLYTE. Iron Choir line infantry: a hooded ceramic monk-frame with a triple-barrel burst rifle, a
// reliquary core behind a brass cross in the chest and organ pipes on its back.
// Rig: pelvis > torso > (head, gun, two IK arms), pelvis > two IK legs, front tabard, back cloth.
// The rifle is posed freely in torso space and both arms reach for its grips. SPECIAL is the kneeling
// volley, SPECIAL2 a strike with the stock. Once the `gun` zone is shot off, the frame runs with pumping
// fists and clubs with both arms (WINDUP overhead, ATTACK slam).
import { kit as K } from '../kit.js';

const { THREE } = K;
const A = K.anim, S = A.STATE;
const PI = Math.PI;

// ---- landmarks, model space at rest -----------------------------------------------------------------
const HIP_X = 0.115, HIP_Y = 0.98, KNEE_X = 0.127, KNEE_Y = 0.545, ANKLE_X = 0.133, ANKLE_Y = 0.105;
const L1 = HIP_Y - KNEE_Y, L2 = KNEE_Y - ANKLE_Y;
const SH = [0.25, 1.47, 0], EL = [0.285, 1.175, 0.015], HA = [0.3, 0.865, -0.022];
const GUN = [0.13, 1.38, 0], GRIP_R = [0.14, 1.245, -0.175], GRIP_L = [0.115, 1.285, -0.455];
const STRIDE = 1.5;
// Seconds into WINDUP / SPECIAL at which the server locks the aim point: the glow jumps, strafe now.
const LOCK_RAISE = 0.68, LOCK_KNEEL = 0.99, KNEEL_FIRE = 1.25;

function build(kit) {
  const { geo, merge, mirror } = kit;
  const cross = (size, depth, at, rot) => {
    const bar = merge([
      geo.box(size * 0.17, size, depth, { mat: 'brass', bevel: 0 }),
      geo.box(size * 0.62, size * 0.17, depth, { mat: 'brass', bevel: 0, at: [0, size * 0.17, 0] }),
    ]);
    bar.applyMatrix4(new kit.THREE.Matrix4().makeRotationFromEuler(new kit.THREE.Euler(rot[0], rot[1], rot[2], 'YXZ')));
    return bar.translate(at[0], at[1], at[2]);
  };

  const pelvis = [
    geo.sphere(0.15, { mat: 'dark', at: [0, 0.99, 0], scale: [1.02, 0.66, 0.82], seg: [10, 6] }),
    geo.torus(0.158, 0.026, { at: [0, 1.047, 0], scale: [1, 1, 0.8], seg: 16, tubeSeg: 4 }),
    geo.cyl(0.046, 0.032, { mat: 'brass', axis: 'z', at: [0, 1.047, -0.155], seg: 10 }),
    geo.sphere(0.024, { mat: 'amber', at: [0, 1.047, -0.172], scale: [1, 1, 0.55], seg: [8, 4] }),
    geo.plate(0.25, 0.13, 0.03, { at: [0, 0.975, 0.128], bend: -1.1 }),
    geo.box(0.11, 0.11, 0.06, { mat: 'steel', at: [0, 0.915, -0.075], bevel: 0.025 }),
    geo.cyl(0.062, 0.05, { mat: 'brass', axis: 'x', at: [0.158, 0.98, 0], seg: 10 }),
    geo.cyl(0.062, 0.05, { mat: 'brass', axis: 'x', at: [-0.158, 0.98, 0], seg: 10 }),
    // belt reliquary pouches
    geo.box(0.075, 0.1, 0.055, { mat: 'steel', at: [0.135, 1.015, 0.115], rot: [0, -0.75, 0], bevel: 0.02 }),
    geo.box(0.075, 0.1, 0.055, { mat: 'steel', at: [-0.135, 1.015, 0.115], rot: [0, 0.75, 0], bevel: 0.02 }),
  ];

  const torso = [
    // bellows waist
    geo.lathe([[0.001, 1.03], [0.118, 1.03], [0.128, 1.06], [0.108, 1.085], [0.132, 1.115], [0.112, 1.143], [0.142, 1.178], [0.001, 1.2]],
      { mat: 'dark', scale: [1, 1, 0.78], seg: 12 }),
    // gunmetal ribcage under the plates
    geo.lathe([[0.001, 1.165], [0.155, 1.172], [0.198, 1.23], [0.222, 1.32], [0.226, 1.41], [0.205, 1.49], [0.155, 1.545], [0.08, 1.58], [0.001, 1.585]],
      { mat: 'steel', scale: [1, 1, 0.8], seg: 16 }),
    // layered breastplate
    geo.plate(0.2, 0.2, 0.034, { at: [0.123, 1.443, -0.176], rot: [0.2, -0.5, -0.1], bend: 0.8 }),
    geo.plate(0.2, 0.2, 0.034, { at: [-0.123, 1.443, -0.176], rot: [0.2, 0.5, 0.1], bend: 0.8 }),
    geo.plate(0.155, 0.135, 0.03, { mat: 'shade', at: [0.158, 1.29, -0.157], rot: [-0.08, -0.72, 0.16], bend: 0.7 }),
    geo.plate(0.155, 0.135, 0.03, { mat: 'shade', at: [-0.158, 1.29, -0.157], rot: [-0.08, 0.72, -0.16], bend: 0.7 }),
    geo.plate(0.27, 0.058, 0.028, { at: [0, 1.2, -0.172], rot: [-0.25, 0, 0], bend: 1.3 }),
    // side and shoulder-blade plates
    geo.plate(0.2, 0.23, 0.028, { mat: 'shade', at: [0.222, 1.36, 0.02], rot: [0, -PI / 2, 0], bend: 1.0 }),
    geo.plate(0.2, 0.23, 0.028, { mat: 'shade', at: [-0.222, 1.36, 0.02], rot: [0, PI / 2, 0], bend: 1.0 }),
    geo.plate(0.34, 0.13, 0.03, { at: [0, 1.515, 0.15], rot: [-0.35, 0, 0], bend: -1.2 }),
    // reliquary core
    geo.cyl(0.108, 0.075, { mat: 'dark', axis: 'z', at: [0, 1.34, -0.212], seg: 14 }),
    geo.torus(0.096, 0.02, { axis: 'z', at: [0, 1.34, -0.254], seg: 18, tubeSeg: 4 }),
    geo.sphere(0.087, { mat: 'core', at: [0, 1.34, -0.258], scale: [1, 1.05, 0.62], seg: [14, 8] }),
    geo.box(0.016, 0.185, 0.014, { mat: 'brass', at: [0, 1.34, -0.313], bevel: 0 }),
    geo.box(0.145, 0.016, 0.014, { mat: 'brass', at: [0, 1.37, -0.311], bevel: 0 }),
    // gorget and neck
    geo.lathe([[0.158, 1.525], [0.17, 1.565], [0.146, 1.608], [0.102, 1.628], [0.07, 1.6]], { mat: 'brass', scale: [1, 1, 0.84], seg: 14 }),
    geo.cyl(0.058, 0.11, { mat: 'dark', at: [0, 1.64, 0], seg: 10 }),
    // power pack with three organ pipes
    geo.box(0.27, 0.33, 0.125, { at: [0, 1.355, 0.213], bevel: 0.05, seg: 1 }),
    geo.cyl(0.031, 0.3, { mat: 'brass', at: [0, 1.625, 0.238], seg: 9 }),
    geo.cyl(0.029, 0.23, { mat: 'brass', at: [0.077, 1.585, 0.234], seg: 9 }),
    geo.cyl(0.029, 0.23, { mat: 'brass', at: [-0.077, 1.585, 0.234], seg: 9 }),
    geo.cyl(0.022, 0.014, { mat: 'amber', at: [0, 1.779, 0.238], seg: 7 }),
    geo.cyl(0.021, 0.014, { mat: 'amber', at: [0.077, 1.704, 0.234], seg: 7 }),
    geo.cyl(0.021, 0.014, { mat: 'amber', at: [-0.077, 1.704, 0.234], seg: 7 }),
    geo.box(0.15, 0.022, 0.016, { mat: 'amber', bevel: 0, at: [0, 1.4, 0.277] }),
    geo.box(0.15, 0.022, 0.016, { mat: 'amber', bevel: 0, at: [0, 1.345, 0.277] }),
    geo.box(0.15, 0.022, 0.016, { mat: 'amber', bevel: 0, at: [0, 1.29, 0.277] }),
  ];

  const front = 1.5 * PI, gap = 0.82;
  const head = [
    geo.sphere(0.124, { mat: 'dark', at: [0, 1.747, -0.022], scale: [0.96, 1.16, 1.06], seg: [14, 9] }),
    // ceramic hood, open at the face
    geo.sphere(0.158, { mat: 'ceramic', at: [0, 1.762, 0.012], scale: [1, 1.03, 1.1], seg: [20, 10], phi: [front + gap, 2 * PI - 2 * gap], theta: [0, 2.22] }),
    // brow peak that shades the visor
    geo.sphere(0.164, { mat: 'ceramic', at: [0, 1.775, 0.002], scale: [1, 0.98, 1.16], seg: [10, 5], phi: [front - gap - 0.06, 2 * gap + 0.12], theta: [0, 1.08] }),
    // cheek lames closing the hood under the face
    geo.plate(0.1, 0.115, 0.024, { at: [0.098, 1.675, -0.112], rot: [-0.15, -0.8, 0.25], bend: 0.8 }),
    geo.plate(0.1, 0.115, 0.024, { at: [-0.098, 1.675, -0.112], rot: [-0.15, 0.8, -0.25], bend: 0.8 }),
    // gothic brass frame around the face opening
    geo.arch(0.208, 0.262, 0.074, { mat: 'brass', frame: 0.017, point: 0.78, bevel: 0, at: [0, 1.616, -0.117] }),
    // visor
    geo.slit(0.04, 0.19, { at: [0, 1.738, -0.156], d: 0.03 }),
    geo.cyl(0.052, 0.034, { mat: 'brass', axis: 'x', at: [0.156, 1.748, 0.012], seg: 10 }),
    geo.cyl(0.052, 0.034, { mat: 'brass', axis: 'x', at: [-0.156, 1.748, 0.012], seg: 10 }),
    geo.cyl(0.026, 0.044, { mat: 'amber', axis: 'x', at: [0.157, 1.748, 0.012], seg: 8 }),
    geo.cyl(0.026, 0.044, { mat: 'amber', axis: 'x', at: [-0.157, 1.748, 0.012], seg: 8 }),
    // crest
    geo.torus(0.165, 0.019, { axis: 'x', arc: 2.3, at: [0, 1.768, 0.012], rot: [0.72, 0, 0], scale: [1, 0.99, 1.08], seg: 12, tubeSeg: 4 }),
  ];

  const gx = GUN[0];
  const gun = [
    geo.box(0.06, 0.105, 0.21, { mat: 'dark', at: [gx, 1.35, -0.03], bevel: 0.022 }),
    geo.box(0.072, 0.155, 0.038, { mat: 'brass', at: [gx, 1.335, 0.085], bevel: 0.013 }),
    geo.box(0.104, 0.15, 0.37, { mat: 'steel', at: [gx, 1.37, -0.29], bevel: 0.028 }),
    geo.box(0.112, 0.036, 0.23, { mat: 'amber', bevel: 0, at: [gx, 1.4, -0.32] }),
    geo.box(0.042, 0.03, 0.22, { mat: 'dark', at: [gx, 1.45, -0.28], bevel: 0 }),
    geo.cyl(0.031, 0.17, { mat: 'steel', axis: 'z', at: [gx, 1.49, -0.27], seg: 8 }),
    geo.cyl(0.024, 0.012, { mat: 'amber', axis: 'z', at: [gx, 1.49, -0.36], seg: 8 }),
    geo.box(0.048, 0.15, 0.066, { mat: 'dark', at: [gx, 1.245, -0.16], rot: [-0.32, 0, 0], bevel: 0.017 }),
    geo.torus(0.036, 0.008, { mat: 'steel', axis: 'x', at: [gx, 1.284, -0.228], seg: 8, tubeSeg: 3 }),
    geo.box(0.06, 0.18, 0.088, { mat: 'steel', at: [gx, 1.226, -0.345], rot: [0.28, 0, 0], bevel: 0.017 }),
    geo.box(0.068, 0.028, 0.096, { mat: 'brass', at: [gx, 1.137, -0.371], rot: [0.28, 0, 0], bevel: 0 }),
    geo.box(0.124, 0.152, 0.33, { at: [gx, 1.365, -0.63], bevel: 0.042, seg: 1 }),
    [0, 1, 2, 3].map(i => geo.box(0.133, 0.068, 0.033, { mat: 'amber', bevel: 0, at: [gx, 1.366, -0.535 - i * 0.063] })),
    geo.cyl(0.02, 0.22, { mat: 'dark', axis: 'z', at: [gx, 1.394, -0.86], seg: 6 }),
    geo.cyl(0.02, 0.22, { mat: 'dark', axis: 'z', at: [gx - 0.028, 1.346, -0.86], seg: 6 }),
    geo.cyl(0.02, 0.22, { mat: 'dark', axis: 'z', at: [gx + 0.028, 1.346, -0.86], seg: 6 }),
    geo.cyl(0.061, 0.06, { mat: 'brass', axis: 'z', at: [gx, 1.362, -0.97], seg: 10, bevel: 0.013 }),
    geo.cyl(0.04, 0.066, { mat: 'amber', axis: 'z', at: [gx, 1.362, -0.972], seg: 8 }),
  ];

  const upper = merge([
    // pauldron: cap, rim and a second lame
    geo.sphere(0.122, { mat: 'ceramic', at: [0.262, 1.486, 0], scale: [0.95, 0.98, 1.2], rot: [0, 0, -0.38], seg: [14, 6], theta: [0, 1.78] }),
    geo.torus(0.117, 0.012, { at: [0.256, 1.462, 0], scale: [0.95, 1, 1.2], rot: [0, 0, -0.38], seg: 14, tubeSeg: 3 }),
    geo.sphere(0.106, { mat: 'shade', at: [0.28, 1.402, 0], scale: [0.88, 0.95, 1.16], rot: [0, 0, -0.24], seg: [12, 3], theta: [0.55, 1.9] }),
    cross(0.098, 0.013, [0.375, 1.515, 0], [0, -PI / 2, -0.38]),
    geo.tube(SH, EL, 0.044, { mat: 'dark', seg: 6 }),
    geo.limb([0.271, 1.345, 0.005], [0.28, 1.24, 0.012], 0.061, { mat: 'ceramic', r2: 0.055, seg: 9 }),
    geo.cyl(0.05, 0.118, { mat: 'brass', axis: 'x', at: EL, seg: 10 }),
  ]);
  const fore = merge([
    geo.tube(EL, HA, 0.036, { mat: 'dark', seg: 6 }),
    geo.sphere(0.062, { mat: 'ceramic', at: [0.287, 1.168, 0.052], scale: [1, 1.15, 0.7], seg: [8, 5] }),
    geo.limb([0.289, 1.095, 0.005], [0.296, 0.968, -0.012], 0.061, { mat: 'ceramic', r2: 0.05, seg: 9 }),
    geo.torus(0.046, 0.013, { at: [0.298, 0.93, -0.015], seg: 10, tubeSeg: 3 }),
    geo.box(0.076, 0.108, 0.094, { mat: 'dark', at: [0.301, 0.858, -0.022], bevel: 0.03 }),
    geo.box(0.032, 0.082, 0.078, { mat: 'shade', at: [0.335, 0.872, -0.022], bevel: 0 }),
  ]);

  const thigh = merge([
    geo.tube([HIP_X, HIP_Y, 0], [KNEE_X, KNEE_Y, 0], 0.054, { mat: 'dark', seg: 6 }),
    geo.limb([0.118, 0.875, -0.014], [0.125, 0.67, -0.014], 0.089, { mat: 'ceramic', r2: 0.072, seg: 11 }),
    geo.torus(0.074, 0.012, { at: [0.126, 0.64, -0.012], seg: 11, tubeSeg: 3 }),
    // tasset
    geo.plate(0.23, 0.33, 0.028, { at: [0.218, 0.825, -0.005], rot: [0, -PI / 2, -0.12], bend: 1.15 }),
    geo.plate(0.232, 0.024, 0.036, { mat: 'brass', at: [0.238, 0.658, -0.005], rot: [0, -PI / 2, -0.12], bend: 1.15 }),
  ]);
  const shin = merge([
    geo.cyl(0.056, 0.146, { mat: 'brass', axis: 'x', at: [KNEE_X, KNEE_Y, 0], seg: 10, bevel: 0.016 }),
    geo.sphere(0.074, { mat: 'ceramic', at: [KNEE_X, 0.553, -0.052], scale: [0.95, 1.2, 0.75], seg: [10, 6] }),
    geo.tube([KNEE_X, KNEE_Y, 0], [ANKLE_X, ANKLE_Y, 0], 0.046, { mat: 'dark', seg: 6 }),
    geo.lathe([[0.001, 0.125], [0.08, 0.13], [0.068, 0.165], [0.07, 0.23], [0.084, 0.34], [0.081, 0.43], [0.062, 0.49], [0.001, 0.497]],
      { mat: 'ceramic', scale: [0.96, 1, 1.16], at: [0.131, 0, -0.008], seg: 12 }),
    geo.torus(0.079, 0.012, { at: [0.131, 0.145, -0.008], scale: [0.96, 1, 1.16], seg: 12, tubeSeg: 3 }),
  ]);
  const foot = merge([
    geo.sphere(0.052, { mat: 'dark', at: [ANKLE_X, ANKLE_Y, 0], seg: [7, 4] }),
    geo.box(0.128, 0.098, 0.26, { mat: 'ceramic', at: [ANKLE_X, 0.066, -0.055], bevel: 0.04, seg: 1 }),
    geo.box(0.138, 0.032, 0.278, { mat: 'dark', at: [ANKLE_X, 0.016, -0.055], bevel: 0 }),
    geo.box(0.134, 0.058, 0.064, { mat: 'brass', at: [ANKLE_X, 0.048, -0.168], bevel: 0.023 }),
    geo.box(0.104, 0.064, 0.042, { mat: 'brass', at: [ANKLE_X, 0.06, 0.078], bevel: 0 }),
  ]);

  const tabard = [
    geo.box(0.225, 0.032, 0.042, { mat: 'brass', at: [0, 1.012, -0.183], bevel: 0 }),
    geo.arch(0.205, 0.52, 0.022, { mat: 'ceramic', tint: 0.93, point: 0.3, bevel: 0, rot: [0, 0, PI], at: [0, 1.012, -0.188] }),
    geo.arch(0.205, 0.52, 0.032, { mat: 'brass', frame: 0.011, point: 0.3, bevel: 0, rot: [0, 0, PI], at: [0, 1.012, -0.188] }),
    cross(0.215, 0.016, [0, 0.75, -0.205], [0, 0, 0]),
  ];
  const cloth = [
    geo.plate(0.36, 0.3, 0.018, { mat: 'cloth', at: [0, 0.872, 0.174], rot: [-0.08, 0, 0], bend: -1.45 }),
    geo.plate(0.4, 0.3, 0.018, { mat: 'cloth', tint: 0.86, at: [0, 0.58, 0.204], rot: [-0.12, 0, 0], bend: -1.3 }),
    geo.plate(0.402, 0.024, 0.026, { mat: 'brass', at: [0, 0.425, 0.223], rot: [-0.12, 0, 0], bend: -1.3 }),
  ];

  const part = (name, parent, pivot, geometry, shadow) => ({ name, parent, pivot, geometry: merge(geometry), shadow });
  return { parts: [
    part('pelvis', -1, [0, 1, 0], pelvis, false),
    part('torso', 0, [0, 1.07, 0], torso, true),
    part('head', 1, [0, 1.63, 0], head, true),
    part('gun', 1, GUN.slice(), gun, true),
    part('upperR', 1, SH.slice(), upper.clone(), true),
    part('foreR', 4, EL.slice(), fore.clone(), false),
    part('upperL', 1, [-SH[0], SH[1], SH[2]], mirror(upper), true),
    part('foreL', 6, [-EL[0], EL[1], EL[2]], mirror(fore), false),
    part('thighR', 0, [HIP_X, HIP_Y, 0], thigh.clone(), true),
    part('shinR', 8, [KNEE_X, KNEE_Y, 0], shin.clone(), true),
    part('footR', 9, [ANKLE_X, ANKLE_Y, 0], foot.clone(), false),
    part('thighL', 0, [-HIP_X, HIP_Y, 0], mirror(thigh), true),
    part('shinL', 11, [-KNEE_X, KNEE_Y, 0], mirror(shin), true),
    part('footL', 12, [-ANKLE_X, ANKLE_Y, 0], mirror(foot), false),
    part('tabard', 0, [0, 1.02, -0.17], tabard, false),
    part('cloth', 0, [0, 1.02, 0.15], cloth, false),
  ] };
}

// ---- inverse kinematics (module scratch, no per-frame allocation) -----------------------------------
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();
const _m = new THREE.Matrix4(), _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const _e = new THREE.Euler();
const _gr = new THREE.Vector3(), _gl = new THREE.Vector3();

function makeArm(side) {
  const s = new THREE.Vector3(side * SH[0], SH[1], SH[2]);
  const e = new THREE.Vector3(side * EL[0], EL[1], EL[2]);
  const h = new THREE.Vector3(side * HA[0], HA[1], HA[2]);
  const u0 = e.clone().sub(s), f0 = h.sub(e);
  const l1 = u0.length(), l2 = f0.length();
  u0.normalize(); f0.normalize();
  const n0 = new THREE.Vector3(0, 0, 1);
  n0.addScaledVector(u0, -n0.dot(u0)).normalize();
  const rest = new THREE.Matrix4().makeBasis(u0, n0, u0.clone().cross(n0)).transpose();
  return { s, f0, l1, l2, rest, upper: side > 0 ? 'upperR' : 'upperL', fore: side > 0 ? 'foreR' : 'foreL' };
}
const ARM_R = makeArm(1), ARM_L = makeArm(-1);

/** Two-bone reach: put the fist of `arm` on target (torso space), elbow toward the pole. */
function reach(p, arm, target, px, py, pz) {
  _a.copy(target).sub(arm.s);
  let d = _a.length();
  if (d < 1e-4) { _a.set(0, -1, 0); d = 1e-4; } else _a.multiplyScalar(1 / d);
  d = Math.min(Math.max(d, 0.14), arm.l1 + arm.l2 - 0.003);
  const ca = Math.max(-1, Math.min(1, (arm.l1 * arm.l1 + d * d - arm.l2 * arm.l2) / (2 * arm.l1 * d)));
  const sa = Math.sqrt(1 - ca * ca);
  _b.set(px, py, pz).addScaledVector(_a, -(px * _a.x + py * _a.y + pz * _a.z));
  if (_b.lengthSq() < 1e-8) _b.set(0, 0, 1).addScaledVector(_a, -_a.z);
  if (_b.lengthSq() < 1e-8) _b.set(1, 0, 0);
  _b.normalize();
  _x.copy(_a).multiplyScalar(ca).addScaledVector(_b, sa);
  _y.copy(_b).multiplyScalar(ca).addScaledVector(_a, -sa);
  _z.crossVectors(_x, _y);
  _m.makeBasis(_x, _y, _z).multiply(arm.rest);
  _q1.setFromRotationMatrix(_m);
  _e.setFromQuaternion(_q1, 'YXZ');
  p.rot(arm.upper, _e.x, _e.y, _e.z);
  _c.copy(_a).multiplyScalar(d).addScaledVector(_x, -arm.l1).normalize();
  _c.applyQuaternion(_q2.copy(_q1).invert());
  _q2.setFromUnitVectors(arm.f0, _c);
  _e.setFromQuaternion(_q2, 'YXZ');
  p.rot(arm.fore, _e.x, _e.y, _e.z);
}

const legOut = { t: 0, s: 0 };
/** Sagittal two-bone solve: ankle at (dy, dz) from the hip -> thigh and shin pitch, knee forward. */
function solveLeg(dy, dz) {
  const d = Math.min(Math.max(Math.hypot(dy, dz), 0.25), L1 + L2 - 0.001);
  const phi = Math.atan2(-dz, -dy);
  const a = Math.acos(Math.max(-1, Math.min(1, (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d))));
  const b = Math.acos(Math.max(-1, Math.min(1, (L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2))));
  legOut.t = phi + a;
  legOut.s = b - PI;
  return legOut;
}

const footOut = { z: 0, lift: 0 };
function footCycle(phase, amp, k) {
  const f = phase - Math.floor(phase);
  if (f < 0.5) { footOut.z = amp * (f * 4 - 1); footOut.lift = 0; }
  else {
    const s = (f - 0.5) * 2;
    footOut.z = amp * (1 - 2 * A.smooth(s));
    footOut.lift = Math.sin(s * PI) * (0.1 + 0.09 * k) * Math.min(1, k * 3);
  }
  return footOut;
}

const lerp = A.lerp;
const clampTo = (x, m) => (x < -m ? -m : x > m ? m : x);

function pose(p, u, t) {
  const st = u.state, T = u.stateTime, d = u.data;
  const seed = u.seed * 6.283;
  const g = A.gait(u, STRIDE);
  const k = g.k, ph = g.ph;
  const dying = st === S.DYING;
  const kneeling = st === S.SPECIAL;

  // Smoothed state weights, so entering and leaving a state blends instead of snapping.
  const unarmed = !!u.parts && (u.lost('gun') || u.lost('armR'));
  const aimT = unarmed ? 0 : st === S.WINDUP ? A.smooth((T - 0.12) / 0.38) : (st === S.ATTACK || kneeling ? 1 : 0);
  const kneelT = kneeling ? A.smooth(T / 0.42) : 0;
  const slingT = st === S.CLIMB ? 1 : 0;
  const jumpT = st === S.JUMP ? 1 : 0;
  if (d.t === undefined) { d.t = t; d.aim = aimT; d.kneel = kneelT; d.sling = slingT; d.jump = jumpT; d.club = unarmed ? 1 : 0; }
  const dt = Math.min(0.1, Math.max(0, t - d.t));
  d.t = t;
  const rate = 1 - Math.exp(-dt * 12);
  d.aim += (aimT - d.aim) * rate;
  d.kneel += (kneelT - d.kneel) * rate;
  d.sling += (slingT - d.sling) * rate;
  d.jump += (jumpT - d.jump) * rate;
  d.club += ((unarmed ? 1 : 0) - d.club) * rate;
  const kneel = d.kneel, sling = d.sling, jump = d.jump, club = d.club;
  // club swing: fists overhead during the windup, slammed down in the first moments of the attack
  const slam = st === S.ATTACK ? A.smooth(T / 0.13) : 0;
  const over = club * (st === S.WINDUP ? A.smooth(T / 0.38) : st === S.ATTACK ? 1 - slam : 0);
  const down = club * slam * (1 - A.smooth((T - 0.25) / 0.2));
  // stock strike: wound back over the right shoulder, then driven through at 0.6 s
  const butt = st === S.SPECIAL2 && !unarmed;
  const strike = butt ? A.smooth((T - 0.52) / 0.12) : 0;
  const bw = butt ? A.smooth(T / 0.4) * (1 - strike) : 0;
  const bh = butt ? strike * (1 - A.smooth((T - 0.74) / 0.26)) : 0;

  const breath = Math.sin(t * 1.8 + seed);
  const recoil = dying ? 0 : A.recoil(u, 15);
  const flinch = dying ? 0 : A.flinch(u);
  const stag = st === S.STAGGER ? Math.exp(-T * 2.8) * A.smooth(T / 0.06) : 0;
  const wind = st === S.WINDUP ? A.bump(T / 0.26) : 0;
  const charge = st === S.WINDUP ? A.smooth(T / 0.55) : kneeling ? A.smooth(T / 0.9) * (1 - A.smooth((T - KNEEL_FIRE - 0.55) / 0.3))
    : butt ? bw : 0;
  const lockAt = st === S.WINDUP ? LOCK_RAISE : LOCK_KNEEL;
  const lock = unarmed || (st !== S.WINDUP && !kneeling) ? 0
    : A.smooth((T - lockAt) / 0.07) * (kneeling ? 1 - A.smooth((T - KNEEL_FIRE) / 0.15) : 1);
  const aim = d.aim * (1 - stag * 0.8);

  // death: jolt, knees give way, then the frame topples onto its face
  const jolt = dying ? A.bump(T / 0.28) : 0;
  const e1 = dying ? A.smooth((T - 0.08) / 0.48) : 0;
  const fall = dying ? A.clamp01((T - 0.5) / 0.5) : 0;
  const e2 = fall * fall;
  const bounce = dying ? A.bump((T - 1) / 0.28) * 0.07 : 0;
  const side = u.seed < 0.5 ? -1 : 1;

  const ay = clampTo(u.aimYaw, 1.3), ap = Math.max(-0.9, Math.min(1.1, u.aimPitch));
  const idle = (1 - k) * (1 - aim) * (dying ? 0 : 1);

  // ---- pelvis
  const run = k * (1 - kneel) * (1 - e1);
  const sway = Math.sin(t * 0.55 + seed) * idle;
  let pelDx = sway * 0.018;
  let pelDy = breath * 0.005 * (1 - k) - run * (0.085 - 0.04 * g.s * g.s) - aim * 0.045 * (1 - kneel) - wind * 0.035 - stag * 0.05;
  let pelDz = stag * 0.16 + bw * 0.07 - bh * 0.12;
  pelDy -= bw * 0.04 + bh * 0.08;
  let pelRx = 0, pelRy = g.s * 0.1 * run, pelRz = g.c * 0.035 * run + sway * 0.015;
  pelDy = lerp(pelDy, -0.455, kneel);
  if (dying) {
    pelDy = lerp(lerp(pelDy, -0.455, e1), -0.66, e2) + bounce * 0.5;
    pelDz = lerp(0.08 * e1, -0.12, e2);
    pelRx = -1.42 * e2 + bounce;
    pelRz = side * 0.22 * e2;
    pelRy = side * 0.35 * e1;
  }
  p.move('pelvis', pelDx, pelDy, pelDz);
  p.rot('pelvis', pelRx, pelRy, pelRz);

  // ---- torso
  const blade = -0.32;
  let torRy = lerp(ay * 0.5 + sway * 0.08 - g.s * 0.14 * run, ay * 0.72 + blade - pelRy, aim);
  let torRx = lerp(-0.2 * run - 0.04 + breath * 0.012, -0.1 + ap * 0.28, aim)
    - wind * 0.14 + recoil * 0.07 + flinch * 0.11 + stag * 0.6 - kneel * 0.08 - jump * 0.2 - sling * 0.1
    + jolt * 0.32 - e1 * 0.3 + e2 * 0.12 + over * 0.32 - down * 0.55 + bw * 0.16 - bh * 0.22;
  torRy += -bw * 0.75 + bh * 0.6;
  let torRz = -g.c * 0.03 * run + Math.sin(T * 13) * 0.12 * stag + side * 0.12 * e1;
  if (st === S.STAGGER) torRy += Math.sin(T * 11) * 0.22 * stag;
  p.rot('torso', torRx, torRy, torRz);
  p.move('torso', 0, breath * 0.004 * (1 - k), recoil * 0.015);

  // ---- head
  const scan = Math.sin(t * 0.47 + seed) * (0.55 + 0.35 * Math.sin(t * 0.19 + seed * 2));
  let headRy = lerp(ay * 0.4 + scan * idle + g.s * 0.07 * run, (ay - torRy - pelRy) * 0.85, aim);
  let headRx = lerp(0.1 * run - 0.02, (ap - torRx) * 0.7 - 0.06, aim)
    + flinch * 0.16 + stag * 0.35 + recoil * 0.05 + sling * 0.45 + jolt * 0.5 - e1 * 0.55 + e2 * 0.5;
  const headRz = -0.14 * aim + flinch * 0.1 * side + Math.sin(T * 17) * 0.16 * stag + side * 0.35 * e2;
  p.rot('head', headRx, headRy + side * 0.5 * e2, headRz);

  // ---- rifle: blend of carry, aimed, slung and dropped
  let gRx = lerp(-0.3, -0.42 + g.c * g.c * 0.1, run) + breath * 0.02 * idle;
  let gRy = lerp(1.02, 0.82 + g.s * 0.08, run);
  let gRz = 0.18;
  let gDx = 0.075, gDy = -0.135 + g.s * g.s * 0.025 * run, gDz = -0.125;
  gRx = lerp(gRx, ap - torRx - pelRx, aim);
  gRy = lerp(gRy, ay - torRy - pelRy, aim);
  gRz = lerp(gRz, 0, aim);
  gDx = lerp(gDx, 0.03, aim); gDy = lerp(gDy, 0.112, aim); gDz = lerp(gDz, -0.085, aim);
  gRx -= wind * 0.28; gDy -= wind * 0.06;
  gRx -= stag * 0.55; gDy -= stag * 0.09;
  if (jump > 0.001) { gRx = lerp(gRx, 0.25, jump); gRy = lerp(gRy, 1.0, jump); gDy = lerp(gDy, 0, jump); }
  if (bw > 0.001) {
    gRx = lerp(gRx, -0.95, bw); gRy = lerp(gRy, 1.65, bw); gRz = lerp(gRz, 0.35, bw);
    gDx = lerp(gDx, 0.08, bw); gDy = lerp(gDy, 0.27, bw); gDz = lerp(gDz, -0.24, bw);
  }
  if (bh > 0.001) {
    gRx = lerp(gRx, 0.12, bh); gRy = lerp(gRy, 2.5, bh); gRz = lerp(gRz, 0.1, bh);
    gDx = lerp(gDx, -0.04, bh); gDy = lerp(gDy, 0.07, bh); gDz = lerp(gDz, -0.34, bh);
  }
  if (recoil > 0.001) {
    gRx += recoil * 0.1;
    const back = recoil * 0.055, cy = Math.cos(gRx);
    gDx += Math.sin(gRy) * cy * back; gDy -= Math.sin(gRx) * back; gDz += Math.cos(gRy) * cy * back;
  }
  if (sling > 0.001) {
    gRx = lerp(gRx, -1.25, sling); gRy = lerp(gRy, 0, sling); gRz = lerp(gRz, 0.55, sling);
    gDx = lerp(gDx, -0.02, sling); gDy = lerp(gDy, 0.3, sling); gDz = lerp(gDz, 0.4, sling);
  }
  if (dying) {
    gRx = lerp(lerp(gRx, -0.9, e1), 0.35, e2); gRy = lerp(gRy, 1.35, e1); gRz = lerp(lerp(gRz, 0.6, e1), 1.35, e2);
    gDx = lerp(lerp(gDx, 0.2, e1), 0.42, e2); gDy = lerp(lerp(gDy, -0.42, e1), 0.12, e2); gDz = lerp(lerp(gDz, -0.22, e1), -0.3, e2);
  }
  p.rot('gun', gRx, gRy, gRz);
  p.move('gun', gDx, gDy, gDz);

  // ---- arms: fists on the grips, or climbing / limp targets
  _e.set(gRx, gRy, gRz, 'YXZ');
  _gr.set(GRIP_R[0] - GUN[0], GRIP_R[1] - GUN[1], GRIP_R[2] - GUN[2]).applyEuler(_e);
  _gr.x += GUN[0] + gDx; _gr.y += GUN[1] + gDy; _gr.z += GUN[2] + gDz;
  _gl.set(GRIP_L[0] - GUN[0], GRIP_L[1] - GUN[1], GRIP_L[2] - GUN[2]).applyEuler(_e);
  _gl.x += GUN[0] + gDx; _gl.y += GUN[1] + gDy; _gl.z += GUN[2] + gDz;
  let poleRx = lerp(0.75, 0.85, aim), poleRy = -0.75, poleRz = lerp(0.55, 0.3, aim);
  let poleLx = -0.8, poleLy = lerp(-0.55, -0.9, aim), poleLz = 0.25;
  if (club > 0.001) {
    const sw = g.c * 0.27 * run, up = 0.98 + 0.12 * run;
    for (let i = 0; i < 2; i++) {
      const sx = i ? -1 : 1;
      let hx = sx * 0.32, hy = up, hz = -0.12 + sx * sw;
      hx = lerp(hx, sx * 0.15, over); hy = lerp(hy, 2.0, over); hz = lerp(hz, 0.06, over);
      hx = lerp(hx, sx * 0.13, down); hy = lerp(hy, 1.05, down); hz = lerp(hz, -0.53, down);
      (i ? _gl : _gr).lerp(_c.set(hx, hy, hz), club);
    }
    poleRx = lerp(poleRx, lerp(0.3, 1, over), club); poleLx = lerp(poleLx, lerp(-0.3, -1, over), club);
    poleRy = lerp(poleRy, lerp(-0.6, 0.1, over), club); poleLy = lerp(poleLy, lerp(-0.6, 0.1, over), club);
    poleRz = lerp(poleRz, lerp(1, -0.3, over), club); poleLz = lerp(poleLz, lerp(1, -0.3, over), club);
  }
  if (sling > 0.001) {
    const c = Math.sin(t * 5.5 + seed);
    _gr.lerp(_c.set(0.24, 1.82 + c * 0.22, -0.3), sling);
    _gl.lerp(_c.set(-0.24, 1.82 - c * 0.22, -0.3), sling);
    poleRx = lerp(poleRx, 1, sling); poleLx = lerp(poleLx, -1, sling);
  }
  if (dying) {
    const flail = jolt * 0.25;
    _gr.lerp(_c.set(0.42, 1.02 + flail, -0.2), e1).lerp(_b.set(0.45, 1.72, -0.12), e2);
    _gl.lerp(_c.set(-0.4, 0.98 + flail * 1.4, -0.12), e1).lerp(_b.set(-0.48, 1.58, -0.14), e2);
    poleRx = lerp(poleRx, 1, e1); poleLx = lerp(poleLx, -1, e1);
  }
  reach(p, ARM_R, _gr, poleRx, poleRy, poleRz);
  reach(p, ARM_L, _gl, poleLx, poleLy, poleLz);

  // ---- legs
  const amp = STRIDE * 0.25 * Math.min(1, k * 2.2);
  const cyc = ph / (2 * PI);
  const stance = aim * (1 - k);
  const hipY = HIP_Y + pelDy;
  let thighWR = 0, thighWL = 0;
  for (let i = 0; i < 2; i++) {
    const right = i === 0, sx = right ? 1 : -1;
    const f = footCycle(cyc + (right ? 0 : 0.5), amp, k);
    let fz = f.z + (right ? lerp(0.045, 0.17, stance) : lerp(-0.055, -0.19, stance));
    if (right) fz += stag * 0.3;
    const lift = f.lift;
    const ik = solveLeg(ANKLE_Y + lift - hipY, fz - pelDz);
    let th = ik.t, sh = ik.s;
    let ft = -(th + sh) - (lift > 0 ? lift * 1.6 : 0);
    if (jump > 0.001) {
      th = lerp(th, right ? 0.95 : 0.5, jump); sh = lerp(sh, right ? -1.45 : -1.1, jump); ft = lerp(ft, 0.1, jump);
    }
    if (sling > 0.001) {
      const c = Math.sin(t * 5.5 + seed) * -sx;
      th = lerp(th, 0.75 + c * 0.5, sling); sh = lerp(sh, -1.35 - c * 0.45, sling); ft = lerp(ft, 0.35, sling);
    }
    if (kneel > 0.001) {
      th = lerp(th, right ? -0.12 : 1.55, kneel); sh = lerp(sh, right ? -1.5 : -1.55, kneel); ft = lerp(ft, right ? -0.95 : 0, kneel);
    }
    if (dying) {
      th = lerp(lerp(th, right ? -0.05 : 0.38, e1), -0.95 - pelRx, e2);
      sh = lerp(lerp(sh, right ? -1.5 : -1.85, e1), right ? -0.65 : -0.82, e2);
      ft = lerp(lerp(ft, -0.7, e1), -0.9, e2);
    }
    const spread = sx * (0.035 + 0.055 * stance + 0.12 * e1 * (1 - e2)) - pelRz * (1 - e2);
    const thighName = right ? 'thighR' : 'thighL', shinName = right ? 'shinR' : 'shinL', footName = right ? 'footR' : 'footL';
    p.rot(thighName, th, 0, spread);
    p.rot(shinName, sh, 0, 0);
    p.rot(footName, ft, 0, -spread);
    if (right) thighWR = th + pelRx; else thighWL = th + pelRx;
  }

  // ---- cloth: the tabard rides on the forward leg, the back cloth trails
  let tabRx = Math.max(0, thighWR, thighWL) * 0.9 + 0.04 * run * (1 + Math.sin(ph * 2)) + jump * 0.3 + breath * 0.015;
  tabRx = lerp(tabRx, 0.42, kneel);
  let backRx = -(Math.max(0, -thighWR, -thighWL) * 0.75 + 0.28 * run + 0.07 * run * Math.sin(t * 9 + seed) + 0.025 * (1 + Math.sin(t * 1.3 + seed))
    + kneel * 0.46 + jump * 0.55 + sling * 0.1);
  if (dying) {
    tabRx = lerp(lerp(tabRx, 0.55, e1), 0.45, e2);
    backRx = lerp(lerp(backRx, -0.75, e1), 0.34, e2);
  }
  p.rot('tabard', tabRx, 0, g.s * 0.07 * run);
  p.rot('cloth', backRx, 0, -g.s * 0.06 * run);

  // ---- glow
  if (dying) {
    const flick = 0.55 + 0.45 * Math.sign(Math.sin(T * 31 + seed) + Math.sin(T * 17));
    p.glowAll(Math.max(0.06, (1 - A.smooth(T / 0.95)) * flick));
  } else {
    const hurt = u.hp < 0.35 ? 0.72 + 0.28 * Math.sin(t * 23 + seed) * Math.sin(t * 7.3) : 1;
    p.glow('torso', (1 + aim * 0.35 + charge * 0.9 + lock * 0.6 + recoil * 0.5) * hurt);
    p.glow('head', (1 + aim * 0.45 + charge * 0.7 + lock * 1.3 + flinch * 1.4) * hurt);
    p.glow('gun', 1 + aim * 0.5 + charge * 1.4 + lock * 2 + recoil * 2.4);
  }

  // ---- destroyed pieces (only if the def grows breakable zones with these ids)
  if (u.parts) {
    if (u.lost('head')) p.hide('head');
    if (u.lost('gun')) p.hide('gun');
    if (u.lost('armR')) { p.hide('upperR'); p.hide('gun'); }
    if (u.lost('armL')) p.hide('upperL');
  }
}

export default {
  id: 'acolyte',
  build,
  pose,
  custom(name, args, ctx) {
    if (!ctx.fx || !ctx.partPoint) return;
    // a core hit knocked it out of its volley: the reliquary spits. A shot-off rifle bursts in its hands.
    const at = name === 'interrupt' ? ctx.partPoint('torso', [0, 1.34, -0.34])
      : name === 'part' && args[0] === 'gun' ? ctx.partPoint('torso', [0.16, 1.4, -0.5]) : null;
    if (at) ctx.fx.sparks(at[0], at[1], at[2], 16, { color: 0xff7a1a, speed: 5, life: 0.5 });
  },
};
