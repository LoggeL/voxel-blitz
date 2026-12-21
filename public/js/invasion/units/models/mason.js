// MASON: the Iron Choir's combat engineer. A hulking smith in a cloth apron, a furnace door in its chest, a chimney on
// its shoulder, a welding torch as long as a leg for a right forearm and a crab clamp with a block of armour in the
// left. The burning gas cell hangs in a cage on its back and is the weak point.
// Rig: pelvis > torso > (head > visor, cell, two IK arms), pelvis > two IK legs. `armR` takes the torch and its flame along.
// The welding visor is the telegraph: it drops over the face before the torch swings and while it works.
import { kit as K } from '../kit.js';
import { bendLeg, clamp, makeArm, mix, reach, sagittalLeg, walkFoot } from '../rig.js';

const { THREE, deepen } = K;
const A = K.anim, S = A.STATE, PI = Math.PI;

// ---- landmarks, model space at rest -----------------------------------------------------------------
const HIP = [0.27, 0.98, 0.02], KNEE = [0.32, 0.56, -0.09], ANKLE = [0.34, 0.16, 0.03];
const SH = [0.6, 1.83, -0.04], EL = [0.71, 1.39, -0.1], HA = [0.74, 1.07, -0.76];
const TIP = [0.745, 1.02, -0.92];
const STRIDE = 1.85;

/** Move a geometry built upward from the origin so that it runs from a toward b. */
function aim(geometry, a, b) {
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize());
  return geometry.applyQuaternion(q).translate(a[0], a[1], a[2]);
}

function build(kit) {
  const { geo, merge, mirror } = kit;

  const pelvis = [
    geo.sphere(0.25, { mat: 'dark', at: [0, 1.0, 0.02], scale: [1.15, 0.62, 0.85], seg: [12, 7] }),
    geo.lathe([[0.28, 1.04], [0.325, 1.055], [0.325, 1.12], [0.28, 1.135]], { mat: 'brass', scale: [1, 1, 0.8], seg: 18 }),
    geo.cyl(0.07, 0.05, { mat: 'brass', axis: 'z', at: [0, 1.085, -0.27], seg: 12 }),
    deepen(geo.cyl(0.04, 0.05, { mat: 'amber', axis: 'z', at: [0, 1.085, -0.282], seg: 10 }), 0.7),
    // spare blocks on the belt
    [1, -1].map(s => [
      geo.box(0.13, 0.17, 0.2, { mat: 'shade', at: [s * 0.36, 1.04, 0.13], rot: [0, s * 0.35, 0], bevel: 0 }),
      geo.box(0.138, 0.03, 0.208, { mat: 'brass', at: [s * 0.36, 1.06, 0.13], rot: [0, s * 0.35, 0], bevel: 0 }),
      geo.cyl(0.13, 0.06, { mat: 'brass', axis: 'x', at: [s * 0.2, 0.98, 0.02], seg: 12 }),
    ]),
    geo.plate(0.42, 0.26, 0.04, { mat: 'ceramic', at: [0, 0.94, 0.25], rot: [-0.1, 0, 0], bend: -1.1 }),
  ];

  const torso = [
    geo.lathe([[0.001, 1.08], [0.235, 1.08], [0.27, 1.12], [0.225, 1.16], [0.275, 1.21], [0.235, 1.25], [0.3, 1.31], [0.001, 1.34]], { mat: 'dark', scale: [1, 1, 0.82], seg: 14 }),
    geo.lathe([[0.3, 1.28], [0.415, 1.4], [0.46, 1.58], [0.465, 1.76], [0.42, 1.92], [0.3, 2.02], [0.1, 2.07]], { mat: 'steel', scale: [1, 1, 0.8], at: [0, 0, -0.05], seg: 16 }),
    // breastplates left and right of the furnace
    [1, -1].map(s => [
      geo.plate(0.36, 0.42, 0.05, { at: [s * 0.27, 1.74, -0.365], rot: [0.16, -s * 0.62, -s * 0.05], bend: 0.75 }),
      geo.plate(0.3, 0.2, 0.045, { mat: 'shade', at: [s * 0.29, 1.44, -0.325], rot: [-0.18, -s * 0.72, s * 0.08], bend: 0.7 }),
      geo.plate(0.38, 0.4, 0.045, { mat: 'shade', at: [s * 0.455, 1.62, 0.02], rot: [0, -s * PI / 2, 0], bend: 1.0 }),
      // yoke over the shoulders
      geo.box(0.34, 0.1, 0.42, { at: [s * 0.32, 2.0, -0.03], rot: [0, 0, -s * 0.34], bevel: 0.045 }),
      geo.box(0.05, 0.62, 0.06, { mat: 'steel', at: [s * 0.2, 1.7, 0.34], bevel: 0 }),
      geo.tube([s * 0.18, 1.36, 0.28], [s * 0.27, 1.16, 0.12], 0.028, { mat: 'dark', seg: 6 }),
    ]),
    // the furnace door
    geo.arch(0.27, 0.42, 0.09, { mat: 'brass', frame: 0.036, point: 0.75, bevel: 0.012, at: [0, 1.47, -0.42] }),
    geo.arch(0.21, 0.36, 0.05, { mat: 'dark', point: 0.75, bevel: 0, at: [0, 1.5, -0.4] }),
    [0, 1, 2, 3].map(i => deepen(geo.box(0.155 - (i > 2 ? 0.055 : 0), 0.034, 0.03, { mat: 'amber', bevel: 0, at: [0, 1.55 + i * 0.066, -0.43] }), 0.66)),
    geo.cross(0.17, { at: [0, 1.985, -0.37], rot: [-0.45, 0, 0], d: 0.028, bevel: 0 }),
    geo.lathe([[0.24, 1.98], [0.255, 2.03], [0.2, 2.09], [0.13, 2.1]], { mat: 'brass', at: [0, 0, -0.1], scale: [1, 1, 0.85], seg: 16 }),
    geo.cyl(0.11, 0.16, { mat: 'dark', at: [0, 2.1, -0.14], rot: [-0.3, 0, 0], seg: 10 }),
    // cradle of the cell
    geo.box(0.5, 0.07, 0.09, { mat: 'steel', at: [0, 1.99, 0.35], bevel: 0 }),
    geo.box(0.5, 0.07, 0.09, { mat: 'steel', at: [0, 1.4, 0.35], bevel: 0 }),
    // chimney on the left shoulder
    geo.cyl(0.07, 0.5, { mat: 'brass', at: [-0.4, 2.2, 0.2], rot: [-0.1, 0, 0.08], seg: 10 }),
    geo.torus(0.074, 0.014, { at: [-0.402, 2.22, 0.198], rot: [-0.1, 0, 0.08], seg: 12, tubeSeg: 3 }),
    geo.cyl(0.092, 0.05, { mat: 'dark', at: [-0.42, 2.45, 0.222], rot: [-0.1, 0, 0.08], seg: 10 }),
    deepen(geo.cyl(0.055, 0.052, { mat: 'amber', at: [-0.42, 2.452, 0.222], rot: [-0.1, 0, 0.08], seg: 8 }), 0.5),
  ];

  // ---- head: goggles and a filter snout under a deep hood
  const front = 1.5 * PI;
  const head = [
    geo.sphere(0.165, { mat: 'dark', at: [0, 2.28, -0.2], scale: [0.95, 1.05, 1.02], seg: [12, 8] }),
    geo.sphere(0.215, { mat: 'cloth', at: [0, 2.295, -0.165], scale: [0.98, 1.02, 1.12], seg: [16, 9], phi: [front + 0.85, 2 * PI - 1.7], theta: [0, 2.3] }),
    geo.sphere(0.222, { mat: 'ceramic', at: [0, 2.305, -0.175], scale: [0.98, 1.04, 1.16], seg: [12, 5], phi: [front - 1.25, 2.5], theta: [0, 1.0] }),
    geo.torus(0.2, 0.017, { axis: 'x', arc: 2.5, at: [0, 2.3, -0.17], rot: [0.62, 0, 0], scale: [1, 1.13, 1.18], seg: 13, tubeSeg: 4 }),
    [1, -1].map(s => [
      geo.cyl(0.056, 0.06, { mat: 'brass', axis: 'z', at: [s * 0.072, 2.3, -0.365], rot: [0, -s * 0.2, 0], seg: 11 }),
      deepen(geo.cyl(0.039, 0.064, { mat: 'amber', axis: 'z', at: [s * 0.072, 2.3, -0.369], rot: [0, -s * 0.2, 0], seg: 10 }), 0.72),
      geo.cyl(0.05, 0.05, { mat: 'steel', axis: 'z', at: [s * 0.06, 2.185, -0.37], rot: [0.3, -s * 0.5, 0], seg: 9 }),
      geo.cyl(0.075, 0.05, { mat: 'brass', axis: 'x', at: [s * 0.225, 2.32, -0.17], seg: 12 }),
    ]),
    geo.box(0.1, 0.1, 0.1, { mat: 'steel', at: [0, 2.19, -0.33], bevel: 0 }),
  ];
  // Authored closed: a curved mask with one slit; the pose lifts it onto the brow.
  const visor = [
    geo.plate(0.37, 0.33, 0.032, { mat: 'steel', at: [0, 2.245, -0.465], rot: [0.06, 0, 0], bend: 1.35 }),
    geo.plate(0.385, 0.035, 0.045, { mat: 'brass', at: [0, 2.415, -0.458], rot: [0.06, 0, 0], bend: 1.35 }),
    geo.plate(0.385, 0.03, 0.045, { mat: 'brass', at: [0, 2.08, -0.476], rot: [0.06, 0, 0], bend: 1.35 }),
    geo.plate(0.2, 0.042, 0.02, { mat: 'amber', at: [0, 2.305, -0.485], rot: [0.06, 0, 0], bend: 0.7 }),
    geo.box(0.026, 0.17, 0.03, { mat: 'brass', at: [0, 2.18, -0.492], rot: [0.06, 0, 0], bevel: 0 }),
    [1, -1].map(s => geo.limb([s * 0.245, 2.32, -0.17], [s * 0.2, 2.3, -0.36], 0.021, { mat: 'brass', seg: 4 })),
  ];

  // ---- the cell: a lantern of burning gas in a cage
  const cell = [
    deepen(geo.capsule(0.19, 0.42, { mat: 'core', at: [0, 1.7, 0.6], seg: 14 }), 0.62),
    [1.44, 1.7, 1.96].map(y => geo.torus(0.232, 0.021, { at: [0, y, 0.6], seg: 15, tubeSeg: 3 })),
    [0, 1, 2, 3, 4, 5].map(i => {
      const a = i / 6 * PI * 2 + PI / 6, x = Math.sin(a) * 0.232, z = 0.6 + Math.cos(a) * 0.232;
      return geo.tube([x, 1.38, z], [x, 2.02, z], 0.018, { mat: 'brass', seg: 5 });
    }),
    geo.lathe([[0.25, 1.99], [0.262, 2.03], [0.19, 2.08], [0.1, 2.12], [0.075, 2.19], [0.001, 2.22]], { mat: 'brass', at: [0, 0, 0.6], seg: 14 }),
    geo.lathe([[0.001, 1.19], [0.09, 1.2], [0.12, 1.27], [0.25, 1.36], [0.25, 1.41]], { mat: 'brass', at: [0, 0, 0.6], seg: 14 }),
    geo.torus(0.05, 0.014, { axis: 'z', at: [0, 2.25, 0.6], seg: 9, tubeSeg: 3 }),
    [1, -1].map(s => geo.box(0.05, 0.05, 0.16, { mat: 'steel', at: [s * 0.19, 1.99, 0.44], bevel: 0 })),
    geo.limb([0.1, 2.1, 0.6], [0.3, 2.13, 0.3], 0.03, { mat: 'dark', seg: 6 }),
    geo.limb([0.3, 2.13, 0.3], [0.47, 1.99, 0.12], 0.03, { mat: 'dark', seg: 6 }),
  ];

  // ---- arms
  const upper = merge([
    geo.sphere(0.13, { mat: 'brass', at: SH, seg: [12, 7] }),
    geo.tube([0.63, 1.74, -0.05], EL, 0.085, { mat: 'dark', seg: 7 }),
    geo.limb([0.652, 1.64, -0.065], [0.692, 1.5, -0.085], 0.118, { mat: 'ceramic', r2: 0.1, seg: 11 }),
    // pauldron in three lames
    geo.sphere(0.245, { mat: 'ceramic', at: [0.615, 1.86, -0.04], scale: [0.94, 0.9, 1.12], rot: [0, 0, -0.42], seg: [16, 7], theta: [0, 1.62] }),
    geo.torus(0.24, 0.02, { at: [0.61, 1.845, -0.04], scale: [0.94, 1, 1.12], rot: [0, 0, -0.42], seg: 18, tubeSeg: 4 }),
    geo.sphere(0.225, { mat: 'shade', at: [0.645, 1.76, -0.045], scale: [0.86, 0.9, 1.06], rot: [0, 0, -0.26], seg: [14, 3], theta: [0.75, 0.85] }),
    geo.cross(0.17, { at: [0.8, 1.985, -0.04], rot: [0, -PI / 2, -0.42], d: 0.022, bevel: 0 }),
    geo.cyl(0.03, 0.34, { mat: 'steel', at: [0.62, 1.58, 0.07], rot: [-0.1, 0, 0.22], seg: 7 }),
    geo.cyl(0.095, 0.24, { mat: 'brass', axis: 'x', at: EL, seg: 13 }),
  ]);
  // Both forearms are built upward from the elbow, then laid along the arm.
  const bracer = () => [
    geo.cyl(0.06, 0.5, { mat: 'dark', at: [0, 0.25, 0], seg: 8 }),
    geo.lathe([[0.001, 0.06], [0.085, 0.07], [0.125, 0.14], [0.142, 0.27], [0.13, 0.4], [0.105, 0.47], [0.001, 0.475]], { mat: 'ceramic', seg: 14 }),
    geo.torus(0.112, 0.016, { at: [0, 0.465, 0], seg: 14, tubeSeg: 4 }),
    geo.torus(0.1, 0.014, { at: [0, 0.085, 0], seg: 12, tubeSeg: 3 }),
  ];
  const torch = aim(merge([
    bracer(),
    // gas bottle on top, two feed pipes, a nozzle with cooling fins
    geo.capsule(0.05, 0.22, { mat: 'brass', at: [0, 0.27, -0.155], seg: 9 }),
    deepen(geo.box(0.022, 0.16, 0.02, { mat: 'amber', at: [0, 0.27, -0.206], bevel: 0 }), 0.7),
    [0.045, -0.045].map(x => geo.cyl(0.019, 0.24, { mat: 'brass', at: [x, 0.56, -0.03], seg: 6 })),
    geo.cyl(0.055, 0.22, { mat: 'steel', at: [0, 0.57, 0], seg: 10 }),
    [0.52, 0.56, 0.6].map(y => geo.cyl(0.085, 0.014, { mat: 'steel', at: [0, y, 0], seg: 12 })),
    geo.lathe([[0.05, 0.64], [0.082, 0.66], [0.09, 0.7], [0.05, 0.84], [0.038, 0.84], [0.06, 0.7]], { mat: 'brass', seg: 12 }),
  ]), EL, HA);
  const flame = aim(merge([
    deepen(geo.cone(0.045, 0.2, { mat: 'flame', at: [0, 0.94, 0], seg: 8 }), 0.55),
    geo.sphere(0.034, { mat: 'amber', at: [0, 0.86, 0], scale: [1, 1.5, 1], seg: [8, 5] }),
  ]), EL, HA);
  const claw = a => {
    const c = Math.cos(a), s = Math.sin(a), at = (r, y) => [c * r, y, s * r];
    return [
      geo.limb(at(0.07, 0.5), at(0.2, 0.6), 0.034, { mat: 'steel', seg: 5 }),
      geo.tube(at(0.2, 0.6), at(0.205, 0.8), 0.036, { mat: 'ceramic', r2: 0.026, seg: 6 }),
      geo.tube(at(0.205, 0.79), at(0.14, 0.9), 0.026, { mat: 'brass', r2: 0.004, seg: 6 }),
      geo.sphere(0.045, { mat: 'brass', at: at(0.2, 0.6), seg: [7, 4] }),
    ];
  };
  const grip = mirror(aim(merge([
    bracer(),
    geo.cyl(0.1, 0.08, { mat: 'steel', at: [0, 0.5, 0], seg: 12, bevel: 0.02 }),
    claw(0.3), claw(0.3 + PI * 2 / 3), claw(0.3 + PI * 4 / 3),
    // the block of armour it carries to the work
    geo.box(0.24, 0.2, 0.24, { mat: 'shade', at: [0, 0.71, 0], rot: [0, 0.3, 0], bevel: 0.04 }),
    geo.box(0.246, 0.035, 0.246, { mat: 'brass', at: [0, 0.71, 0], rot: [0, 0.3, 0], bevel: 0 }),
  ]), EL, HA));

  // ---- legs: short, thick, on three-toed boots
  const thigh = merge([
    geo.sphere(0.12, { mat: 'brass', at: HIP, seg: [11, 6] }),
    geo.tube(HIP, KNEE, 0.085, { mat: 'dark', seg: 7 }),
    geo.limb([0.285, 0.88, -0.01], [0.312, 0.68, -0.065], 0.148, { mat: 'ceramic', r2: 0.122, seg: 12 }),
    geo.torus(0.126, 0.017, { at: [0.315, 0.655, -0.07], rot: [0.25, 0, 0], seg: 13, tubeSeg: 4 }),
    // its half of the apron
    geo.plate(0.3, 0.42, 0.022, { mat: 'cloth', at: [0.165, 0.83, -0.215], rot: [0.12, -0.16, 0], bend: 0.7 }),
    geo.plate(0.31, 0.04, 0.032, { mat: 'brass', at: [0.165, 0.625, -0.24], rot: [0.12, -0.16, 0], bend: 0.7 }),
  ]);
  const shin = merge([
    geo.cyl(0.092, 0.24, { mat: 'brass', axis: 'x', at: KNEE, seg: 13 }),
    geo.sphere(0.115, { mat: 'ceramic', at: [KNEE[0], 0.58, -0.155], scale: [1, 1.2, 0.7], seg: [11, 7] }),
    geo.tube(KNEE, ANKLE, 0.07, { mat: 'dark', seg: 7 }),
    geo.lathe([[0.001, 0.0], [0.155, 0.005], [0.165, 0.05], [0.145, 0.14], [0.125, 0.26], [0.105, 0.31], [0.001, 0.315]], { mat: 'ceramic', at: [0.337, 0.19, -0.005], rot: [-0.24, 0, 0], scale: [0.95, 1, 1.12], seg: 14 }),
    geo.torus(0.165, 0.018, { at: [0.338, 0.215, -0.008], rot: [-0.24, 0, 0], scale: [0.95, 1, 1.12], seg: 15, tubeSeg: 4 }),
    deepen(geo.box(0.034, 0.13, 0.04, { mat: 'amber', at: [0.335, 0.35, -0.175], rot: [-0.33, 0, 0], bevel: 0 }), 0.75),
    geo.cyl(0.034, 0.3, { mat: 'steel', at: [0.33, 0.38, 0.105], rot: [-0.28, 0, 0], seg: 7 }),
  ]);
  const toe = x => [
    geo.box(0.098, 0.1, 0.2, { mat: 'ceramic', at: [0.345 + x, 0.06, -0.2], rot: [0.12, -x * 1.6, 0], bevel: 0.03 }),
    geo.box(0.09, 0.055, 0.07, { mat: 'brass', at: [0.345 + x * 1.4, 0.034, -0.3], rot: [0, -x * 1.6, 0], bevel: 0 }),
  ];
  const foot = merge([
    geo.cyl(0.075, 0.2, { mat: 'brass', axis: 'x', at: ANKLE, seg: 11 }),
    geo.box(0.26, 0.12, 0.27, { mat: 'steel', at: [0.345, 0.075, 0.0], bevel: 0 }),
    toe(-0.105), toe(0), toe(0.105),
    geo.box(0.16, 0.09, 0.12, { mat: 'brass', at: [0.345, 0.05, 0.16], bevel: 0 }),
  ]);

  const part = (name, parent, pivot, geometry, shadow) => ({ name, parent, pivot, geometry: merge(geometry), shadow });
  const left = v => [-v[0], v[1], v[2]];
  return { parts: [
    part('pelvis', -1, [0, 1.0, 0], pelvis, false),
    part('torso', 0, [0, 1.14, 0], torso, true),
    part('head', 1, [0, 2.12, -0.12], head, true),
    part('visor', 2, [0, 2.32, -0.17], visor, false),
    part('cell', 1, [0, 1.7, 0.36], cell, true),
    part('armR', 1, SH.slice(), upper.clone(), true),
    part('torch', 5, EL.slice(), torch, true),
    part('flame', 6, TIP.slice(), flame, false),
    part('armL', 1, left(SH), mirror(upper), true),
    part('clamp', 8, left(EL), grip, true),
    part('thighR', 0, HIP.slice(), thigh.clone(), false),
    part('shinR', 10, KNEE.slice(), shin.clone(), true),
    part('footR', 11, ANKLE.slice(), foot.clone(), false),
    part('thighL', 0, left(HIP), mirror(thigh), false),
    part('shinL', 13, left(KNEE), mirror(shin), true),
    part('footL', 14, left(ANKLE), mirror(foot), false),
  ] };
}

const ARM_R = makeArm(SH, EL, HA, 1, 'armR', 'torch'), ARM_L = makeArm(SH, EL, HA, -1, 'armL', 'clamp');
const LEG = sagittalLeg(HIP, KNEE, ANKLE);
const LEGS = [['thighR', 'shinR', 'footR'], ['thighL', 'shinL', 'footL']];
const _r = new THREE.Vector3(), _l = new THREE.Vector3(), _v = new THREE.Vector3();

function pose(p, u, t) {
  const st = u.state, T = u.stateTime, d = u.data, seed = u.seed * 6.283, ts = t + u.seed * 9;
  if (d.st !== st) { d.from = d.st; d.st = st; }
  const dying = st === S.DYING, armed = !u.lost('armR');
  const g = A.gait(u, STRIDE), k = dying ? 0 : g.k, go = dying ? 0 : g.go, still = 1 - k;
  const flinch = dying ? 0 : A.flinch(u), breath = Math.sin(ts * 1.5), side = A.fallSide(u);

  // The swing: a wall is struck without a windup, so it raises the arm first.
  let raise = 0, hit = 0;
  if (st === S.WINDUP) raise = A.smooth(T / 0.42);
  else if (st === S.ATTACK) {
    const at = d.from === S.WINDUP ? 0 : 0.17;
    raise = at ? A.smooth(T / at) : 1;
    const c = A.smooth((T - at) / 0.1);
    raise *= 1 - c; hit = c * (1 - A.smooth((T - at - 0.15) / 0.22));
  }
  const way = armed ? 1 : -1;
  const held = st === S.WINDUP ? A.smooth((T - 0.42) / 0.1) : 0;
  const weld = st === S.SPECIAL ? A.smooth(T / 0.45) : 0;
  const stag = st === S.STAGGER ? A.smooth(T / 0.08) * Math.exp(-T * 2.4) : 0;
  const jump = st === S.JUMP ? A.smooth(T / 0.14) : 0, climb = st === S.CLIMB ? 1 : 0;
  // Death: the cell gutters, it drops on its knees, sways, then goes over onto its face.
  const buckle = dying ? A.smooth((T - 0.1) / 0.45) : 0, f0 = dying ? A.clamp01((T - 0.62) / 0.55) : 0, fall = f0 * f0;
  const bounce = dying ? A.bump((T - 1.17) / 0.26) * 0.05 : 0;

  // ---- pelvis: a heavy waddle, down on one knee to weld
  const bob = g.s * g.s;
  let px = g.c * 0.05 * k, py = -0.05 - k * (0.085 - 0.06 * bob) + breath * 0.008 * still, pz = 0;
  py += -raise * 0.06 - hit * 0.13 - stag * 0.12; pz += raise * 0.1 - hit * 0.22 + stag * 0.16;
  let prx = -0.05 * k, pry = g.s * 0.13 * k + way * (hit - raise) * 0.3, prz = g.c * 0.055 * k;
  py = mix(py, -0.4, weld); pz = mix(pz, 0.06, weld);
  if (dying) {
    py = mix(mix(py, -0.4, buckle), -0.66, fall) + bounce; pz = -0.1 * buckle - 0.3 * fall;
    prx = -1.38 * fall + bounce; prz = side * (0.05 * Math.sin(T * 9) * buckle * (1 - fall) + 0.16 * fall); pry = side * 0.2 * fall;
  }
  p.move('pelvis', px, py, pz);
  p.rot('pelvis', prx, pry, prz);

  // ---- torso: stooped under the cell
  const work = Math.sin(ts * 2.6), aimY = clamp(u.aimYaw, -0.9, 0.9);
  let trx = -0.17 - 0.09 * k + breath * 0.012 * still + 0.03 * Math.cos(g.ph * 2) * k + flinch * 0.08;
  let tryy = -g.s * 0.24 * k + aimY * 0.4 * still, trz = -g.c * 0.05 * k;
  trx += raise * 0.3 - hit * 0.34 + stag * 0.5; tryy += way * (-raise * 0.72 + hit * 0.95); trz += way * (-raise * 0.1 + hit * 0.12) + stag * Math.sin(T * 10) * 0.2;
  trx = mix(trx, -0.42 + work * 0.03, weld); tryy = mix(tryy, -0.12 + work * 0.13, weld);
  if (dying) { trx = mix(mix(trx, -0.5, buckle), 0.02, fall); tryy = mix(tryy, side * 0.18, buckle); trz = side * 0.15 * buckle; }
  p.rot('torso', trx, tryy, trz);
  p.rot('cell', 0.1 * Math.sin(g.ph * 2 + 0.6) * k + 0.03 * breath * still + stag * 0.2 * Math.sin(T * 17), 0, 0.07 * g.s * k);

  // ---- head and visor
  const look = Math.sin(ts * 0.55) * 0.5 * still * (1 - weld) * (1 - raise);
  let hrx = -(trx + prx) * 0.75 + flinch * 0.15 + stag * 0.3, hry = look - (tryy + pry) * 0.75 * (k + raise + hit > 0 ? 1 : 0.4), hrz = 0.12 * weld * Math.sin(ts * 1.7);
  hrx = mix(hrx, -0.1, weld);
  if (dying) { hrx = mix(mix(hrx, -0.55, buckle), 0.4, fall); hry = side * 0.5 * fall; hrz = side * 0.25 * buckle; }
  p.rot('head', hrx, hry, hrz);
  // It drops with a bang, a little past its stop.
  const shut = st === S.WINDUP ? A.easeOut((T - 0.06) / 0.14) : st === S.ATTACK ? (d.from === S.WINDUP ? 1 : A.easeOut(T / 0.12)) : st === S.SPECIAL ? A.easeOut((T - 0.12) / 0.16) : dying ? A.smooth((T - 0.5) / 0.12) : 0;
  p.rot('visor', 1.28 * (1 - shut) + 0.05 * Math.sin(g.ph * 2) * k * (1 - shut), 0, 0);

  // ---- arms, in torso space: right the torch, left the clamp. Unarmed the clamp does the hitting.
  const swing = g.c * k, slam = armed ? 0 : 1;
  _r.set(0.74 + 0.05 * k, 1.12 + 0.05 * swing, -0.68 - swing * 0.26);
  _l.set(-0.72 - 0.05 * k, 1.1 - 0.05 * swing, -0.66 + swing * 0.26);
  let bx = 0.5 + 0.5 * raise, by = -0.6, bz = 0.9, lx = -bx, ly = -0.6, lz = 0.9;
  if (armed) {
    // Cocked far back at head height, then a flat sweep through the front from right to left.
    _r.lerp(_v.set(1.02, 1.98 + 0.02 * Math.sin(T * 40) * held, 0.12), raise).lerp(_v.set(0.12, 1.42, -1.06), hit);
    _l.lerp(_v.set(-0.62, 1.42, -0.62), raise).lerp(_v.set(-0.95, 1.2, -0.05), hit);
    by = mix(by, 0.3, raise);
    if (weld) {
      const a = ts * 4.7, reachIn = 0.05 * Math.sin(ts * 1.9);
      _r.lerp(_v.set(0.3 + 0.17 * Math.sin(a * 0.55), 1.02 + 0.07 * Math.sin(a), -0.84 - reachIn), weld);
      _l.lerp(_v.set(-0.44, 0.98 + 0.03 * Math.sin(a * 0.4), -0.78), weld);
    }
  } else {
    _l.lerp(_v.set(-0.72, 2.3, -0.2), raise * slam).lerp(_v.set(-0.2, 1.05, -0.98), hit * slam);
    ly = mix(ly, 0.4, raise);
  }
  if (stag) { _r.lerp(_v.set(1.08, 1.5 + 0.1 * Math.sin(T * 15), -0.3), stag); _l.lerp(_v.set(-1.08, 1.55 - 0.1 * Math.sin(T * 15), -0.3), stag); }
  if (jump || climb) {
    const c = Math.sin(t * 5 + seed) * 0.18 * climb, on = Math.max(jump, climb);
    _r.lerp(_v.set(0.55, 2.2 + c, -0.62), on); _l.lerp(_v.set(-0.55, 2.2 - c, -0.62), on);
  }
  if (dying) {
    _r.lerp(_v.set(0.72, 0.95, -0.5), buckle).lerp(_v.set(0.7, 1.95, -0.6), fall);
    _l.lerp(_v.set(-0.78, 0.98, -0.42), buckle).lerp(_v.set(-0.86, 1.5, -0.55), fall);
  }
  reach(p, ARM_R, _r, bx, by, bz);
  reach(p, ARM_L, _l, lx, ly, lz);

  // ---- legs
  const cyc = g.ph / (2 * PI), wide = Math.max(raise, hit), cp = Math.cos(prx), sp = Math.sin(prx);
  for (let i = 0; i < 2; i++) {
    const s = i ? -1 : 1, [upper, lower, sole] = LEGS[i];
    const f = walkFoot(cyc + i * 0.5, STRIDE, 0.56, 0.08 + 0.1 * k);
    let fy = ANKLE[1] + (f.y + 0.09 * f.heel) * go, fz = ANKLE[2] + f.z * go + s * (0.05 * still + 0.1 * wide), pitch = f.pitch * go;
    if (hit && i) fz -= 0.26 * hit;
    if (stag) fz += i ? -0.05 * stag : 0.32 * stag;
    if (weld) { fz = mix(fz, i ? -0.42 : 0.44, weld); if (!i) { fy = mix(fy, 0.2, weld); pitch = mix(pitch, -0.95, weld); } }
    const dy = fy - 1.0 - py, dz = fz - pz, a = bendLeg(LEG, dy * cp + dz * sp - (HIP[1] - 1), dz * cp - dy * sp - HIP[2]);
    let th = a.upper, sh = a.lower, ft = pitch - a.sum - prx, splay = s * (0.05 + 0.05 * wide + 0.08 * weld) - prz * (1 - fall);
    if (jump || climb) {
      const c = Math.sin(t * 5 + seed) * s * 0.4 * climb, on = Math.max(jump, climb);
      th = mix(th, (i ? 0.75 : 0.4) + c, on); sh = mix(sh, (i ? -1.1 : -0.75) - c, on); ft = mix(ft, 0.25, on);
    }
    if (dying) {
      th = mix(mix(th, i ? 0.42 : 0.16, buckle), i ? 0.1 : -0.08, fall); sh = mix(mix(sh, i ? -1.5 : -1.35, buckle), i ? -0.35 : -0.15, fall); ft = mix(mix(ft, -0.4, buckle), -0.7, fall);
      splay = mix(splay, s * 0.16, buckle);
    }
    p.rot(upper, th, 0, splay);
    p.rot(lower, sh, 0, 0);
    p.rot(sole, ft, 0, -splay);
  }

  // ---- fire
  let fire = 0.34 + 0.05 * Math.sin(ts * 23), eyes = 0.95 + 0.1 * Math.sin(ts * 2.2), cell = 1 + 0.15 * Math.sin(ts * 2.6) + flinch * 0.6;
  fire += raise * 1.1 + held * 0.5 + hit * 1.5 + weld * (0.75 + 0.3 * Math.sin(ts * 31)) - stag * 0.25;
  cell += raise * 0.5 + weld * (0.3 + 0.35 * Math.sin(ts * 7)) + stag * Math.sin(T * 40);
  if (dying) {
    const fade = 1 - 0.94 * A.smooth((T - 0.35) / 1.1), gutter = 0.6 + 0.4 * Math.sign(Math.sin(T * 29) + Math.sin(T * 47));
    p.glowAll(fade * (T < 1.1 ? gutter : 1));
    p.glow('cell', 1 + 2.2 * A.bump(T / 0.6));
    p.hide('flame');
    return;
  }
  p.glow('head', eyes);
  p.glow('visor', 1.1 + raise * 1.4 + weld * 0.5);
  p.glow('torso', 0.85 + 0.12 * Math.sin(ts * 3.1) + raise * 0.9 + weld * 0.5);
  p.glow('cell', cell);
  p.glow('torch', 0.8 + raise * 1.2 + weld * 0.6);
  p.scale('flame', Math.max(0.05, fire));
  p.glow('flame', 0.8 + fire * 0.7);
}

export default {
  id: 'mason',
  deathTime: 1.7,
  motion: { legs: LEGS.map(([upper, lower, foot]) => ({ upper, lower, foot })), free: ['flame', 'visor'] },
  build,
  pose,

  // Sparks where the voxels are changing.
  custom(name, args, ctx) {
    const fx = ctx?.fx;
    if (!fx || name !== 'weld') return;
    const [x, y, z] = args;
    if (![x, y, z].every(Number.isFinite)) return;
    fx.sparks(x, y, z, 16, { speed: 5.5 });
    fx.emit('smoke', [x, y, z], { count: 2, scale: 0.55, speed: 0.9 });
    fx.emit('dust', [x, y, z], { count: 3, scale: 0.6, speed: 1.2 });
  },

  // A steady spray off the torch while it welds.
  frame(u, dt, ctx) {
    const fx = ctx?.fx;
    if (!fx || u.dist > 110 || u.state !== S.SPECIAL || u.lost('armR')) return;
    const d = u.data;
    d.masonSpark = (d.masonSpark ?? 0) + dt * (u.dist > 55 ? 6 : 14);
    if (d.masonSpark < 1) return;
    d.masonSpark %= 1;
    const at = ctx.partPoint('torch', TIP);
    if (at) fx.sparks(at[0], at[1], at[2], 5, { speed: 4 });
  },
};
