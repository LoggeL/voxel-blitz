// CANTOR: Iron Choir rocket trooper. A heavy ceramic infantryman with five brass organ-pipe launchers
// hunched on his shoulders; the pipe housings carry the burning weak-point windows.
import { kit as K } from '../kit.js';

const PI = Math.PI;
// Pipe layout on the rack: x of the foot, length, outward splay. Index 2 lives in the rack part.
const PIPE_X = [-0.34, -0.172, 0, 0.172, 0.34];
const PIPE_L = [0.6, 0.635, 0.675, 0.635, 0.6];
const PIPE_SPLAY = [-0.06, -0.03, 0, 0.03, 0.06];
const PIPE_Y = 1.925, PIPE_Z = 0.245;
const PIPE_PART = ['pipe0', 'pipe1', 'rack', 'pipe3', 'pipe4'];

// Leg rest points (right side, sagittal plane): hip, knee, ankle.
const HIP = { x: 0.15, y: 1.08, z: 0 };
const KNEE = { x: 0.185, y: 0.6, z: -0.06 };
const ANKLE = { y: 0.12, z: 0.02 };
const L1 = Math.hypot(KNEE.y - HIP.y, KNEE.z - HIP.z), L2 = Math.hypot(ANKLE.y - KNEE.y, ANKLE.z - KNEE.z);
const TH_REST = Math.atan2(-(KNEE.z - HIP.z), -(KNEE.y - HIP.y));
const SH_REST = Math.atan2(-(ANKLE.z - KNEE.z), -(ANKLE.y - KNEE.y));

// Firing and lighting times (seconds into WINDUP / ATTACK).
const LIGHT_AT = [0.3, 0.55, 0.8, 1.05, 1.3];
const FIRE_AT = [0.06, 0.19, 0.32, 0.45, 0.58];

function pipeGeometry(kit, i) {
  const { geo } = kit, L = PIPE_L[i];
  const list = [
    // ceramic housing with the glowing organ window, front and back
    geo.cyl(0.082, 0.31, { mat: 'ceramic', at: [0, 0.155, 0], seg: 10, bevel: 0.018 }),
    geo.box(0.07, 0.232, 0.03, { mat: 'dark', at: [0, 0.158, -0.071], bevel: 0 }),
    geo.arch(0.05, 0.208, 0.03, { mat: 'core', at: [0, 0.054, -0.081], point: 0.8, bevel: 0 }),
    geo.box(0.07, 0.232, 0.03, { mat: 'dark', at: [0, 0.158, 0.071], bevel: 0 }),
    geo.arch(0.05, 0.208, 0.03, { mat: 'core', at: [0, 0.054, 0.081], point: 0.8, bevel: 0 }),
    geo.torus(0.081, 0.017, { at: [0, 0.318, 0], seg: 10, tubeSeg: 4 }),
    // brass barrel
    geo.cyl(0.066, L - 0.3, { mat: 'brass', at: [0, 0.3 + (L - 0.3) / 2, 0], seg: 12, open: true }),
    geo.box(0.064, 0.03, 0.02, { mat: 'dark', at: [0, 0.415, -0.063], bevel: 0 }),
    geo.torus(0.069, 0.017, { at: [0, L - 0.012, 0], seg: 10, tubeSeg: 4 }),
    geo.cyl(0.062, 0.03, { mat: 'dark', at: [0, L - 0.02, 0], seg: 10 }),
    geo.cyl(0.034, 0.03, { mat: 'core', at: [0, L - 0.012, 0], seg: 8 }),
  ];
  const g = kit.merge(list);
  g.rotateZ(-PIPE_SPLAY[i]);
  g.rotateX(-0.07);
  g.translate(PIPE_X[i], PIPE_Y, PIPE_Z);
  return g;
}

function legs(kit) {
  const { geo, merge } = kit;
  const thigh = merge([
    geo.sphere(0.088, { at: [0.152, 1.06, 0], seg: [10, 7] }),
    geo.limb([0.155, 1.05, 0], [KNEE.x, 0.63, -0.055], 0.072, { mat: 'dark', seg: 8 }),
    // layered cuisse
    geo.limb([0.168, 0.97, -0.028], [0.183, 0.76, -0.058], 0.114, { mat: 'ceramic', r2: 0.094, seg: 10 }),
    geo.plate(0.2, 0.2, 0.03, { mat: 'shade', bend: 1.6, at: [0.19, 0.73, -0.148], rot: [0.16, -0.08, 0] }),
    geo.torus(0.104, 0.014, { at: [0.18, 0.775, -0.053], rot: [0.12, 0, 0], seg: 10, tubeSeg: 3 }),
  ]);
  const shin = merge([
    geo.cyl(0.082, 0.21, { mat: 'brass', axis: 'x', at: [KNEE.x, 0.6, -0.055], seg: 12 }),
    geo.dome(0.098, { mat: 'ceramic', at: [KNEE.x, 0.61, -0.118], rot: [-PI / 2, 0, 0], scale: [0.95, 0.75, 1.25], seg: 9 }),
    geo.limb([KNEE.x, 0.58, -0.05], [KNEE.x, 0.15, 0.02], 0.06, { mat: 'dark', seg: 8 }),
    // flared bell greave
    geo.lathe([[0.001, 0], [0.13, 0.004], [0.14, 0.07], [0.122, 0.19], [0.103, 0.3], [0.092, 0.37], [0.001, 0.38]],
      { mat: 'ceramic', seg: 12, scale: [1, 1, 1.14], at: [KNEE.x + 0.004, 0.15, 0.005], rot: [-0.14, 0, 0] }),
    geo.torus(0.14, 0.015, { at: [KNEE.x + 0.004, 0.19, 0.0], scale: [1, 1, 1.14], rot: [-0.14, 0, 0], seg: 12, tubeSeg: 3 }),
    geo.box(0.028, 0.14, 0.03, { mat: 'amber', at: [KNEE.x + 0.004, 0.37, -0.13], rot: [-0.3, 0, 0], bevel: 0 }),
    geo.cyl(0.04, 0.3, { mat: 'steel', at: [KNEE.x, 0.38, 0.115], rot: [-0.16, 0, 0], seg: 8 }),
    // boot
    geo.box(0.2, 0.135, 0.33, { mat: 'ceramic', at: [KNEE.x + 0.01, 0.09, -0.045], bevel: 0.058 }),
    geo.box(0.19, 0.095, 0.11, { mat: 'brass', at: [KNEE.x + 0.01, 0.064, -0.198], bevel: 0.04 }),
    geo.box(0.215, 0.045, 0.385, { mat: 'dark', at: [KNEE.x + 0.01, 0.0225, -0.06], bevel: 0 }),
  ]);
  return { thigh, shin };
}

function shoulder(kit) {
  const { geo } = kit;
  return [
    geo.sphere(0.098, { at: [0.33, 1.69, 0], seg: [8, 5] }),
    // two stacked pauldron lames
    geo.dome(0.185, { mat: 'ceramic', at: [0.368, 1.675, 0], rot: [0, 0, -0.5], scale: [0.9, 0.9, 1.12], seg: 12 }),
    geo.torus(0.176, 0.017, { at: [0.368, 1.68, 0], rot: [0, 0, -0.5], scale: [0.9, 1, 1.12], seg: 12, tubeSeg: 4 }),
    geo.plate(0.25, 0.14, 0.03, { mat: 'shade', bend: 1.9, at: [0.458, 1.585, 0], rot: [0, -PI / 2, 0] }),
    geo.limb([0.345, 1.65, 0], [0.4, 1.4, -0.03], 0.068, { mat: 'dark', seg: 8 }),
    geo.sphere(0.078, { at: [0.405, 1.38, -0.035], seg: [8, 6] }),
  ];
}

function gun(kit) {
  const { geo } = kit;
  const g = kit.merge([
    geo.box(0.088, 0.13, 0.36, { mat: 'steel', at: [0, 0.055, -0.07], bevel: 0.028 }),
    geo.box(0.11, 0.115, 0.3, { mat: 'ceramic', at: [0, 0.078, -0.37], bevel: 0.042 }),
    geo.box(0.096, 0.035, 0.28, { mat: 'brass', at: [0, 0.14, -0.1], bevel: 0 }),
    ...[0, 1, 2, 3].map(j => geo.box(0.122, 0.032, 0.026, { mat: 'amber', at: [0, 0.078, -0.29 - j * 0.055], bevel: 0 })),
    geo.cyl(0.03, 0.16, { mat: 'dark', axis: 'z', at: [0, 0.075, -0.58], seg: 8 }),
    geo.cyl(0.048, 0.07, { mat: 'brass', axis: 'z', at: [0, 0.075, -0.625], seg: 10 }),
    geo.box(0.07, 0.2, 0.085, { mat: 'dark', at: [0, -0.075, -0.16], rot: [0.28, 0, 0], bevel: 0.02 }),
    geo.box(0.058, 0.14, 0.06, { mat: 'dark', at: [0, -0.04, 0.02], rot: [-0.3, 0, 0], bevel: 0 }),
    geo.box(0.072, 0.135, 0.2, { mat: 'ceramic', at: [0, 0.02, 0.2], bevel: 0.03 }),
  ]);
  g.applyMatrix4(new kit.THREE.Matrix4().makeRotationFromEuler(new kit.THREE.Euler(0.14, 1.27, 0, 'YXZ')));
  g.translate(0.19, 1.37, -0.335);
  return g;
}

function build(kit) {
  const { geo, mirror } = kit;
  const body = [
    // pelvis, belt, hip tassets
    geo.box(0.36, 0.2, 0.27, { mat: 'steel', at: [0, 1.085, 0], bevel: 0.07 }),
    geo.cyl(0.225, 0.075, { mat: 'brass', at: [0, 1.185, 0], scale: [1, 1, 0.74], seg: 12, bevel: 0.02 }),
    geo.plate(0.25, 0.34, 0.035, { bend: 1.1, at: [0.272, 1.01, 0], rot: [0, -PI / 2, 0.2] }),
    geo.plate(0.25, 0.34, 0.035, { bend: 1.1, at: [-0.272, 1.01, 0], rot: [0, PI / 2, -0.2] }),
    geo.plate(0.34, 0.4, 0.035, { mat: 'shade', bend: 1.0, at: [0, 0.97, 0.205], rot: [-0.14, PI, 0] }),
    geo.box(0.1, 0.13, 0.09, { mat: 'ceramic', at: [0.19, 1.19, -0.17], rot: [0, -0.7, 0], bevel: 0.03 }),
    geo.box(0.1, 0.13, 0.09, { mat: 'ceramic', at: [-0.19, 1.19, -0.17], rot: [0, 0.7, 0], bevel: 0.03 }),
    // ribbed waist
    geo.lathe([[0.001, 1.2], [0.17, 1.21], [0.19, 1.245], [0.165, 1.28], [0.19, 1.315], [0.165, 1.35], [0.19, 1.385], [0.001, 1.42]],
      { mat: 'dark', seg: 10, scale: [1, 1, 0.76] }),
    // barrel chest and layered cuirass
    geo.lathe([[0.001, 1.37], [0.215, 1.385], [0.285, 1.48], [0.318, 1.6], [0.3, 1.72], [0.225, 1.8], [0.11, 1.84], [0.001, 1.845]],
      { mat: 'ceramic', seg: 16, scale: [1, 1, 0.73] }),
    geo.plate(0.48, 0.26, 0.042, { bend: 1.55, at: [0, 1.625, -0.238], rot: [0.1, 0, 0] }),
    geo.plate(0.505, 0.03, 0.04, { mat: 'brass', bend: 1.62, at: [0, 1.485, -0.232], rot: [0.1, 0, 0] }),
    geo.plate(0.34, 0.11, 0.035, { mat: 'shade', bend: 1.35, at: [0, 1.42, -0.212], rot: [-0.2, 0, 0] }),
    geo.cross(0.15, { at: [0, 1.62, -0.275], d: 0.025, rot: [0.1, 0, 0] }),
    geo.torus(0.158, 0.042, { at: [0, 1.832, -0.01], scale: [1, 0.85, 0.92], seg: 12, tubeSeg: 4 }),
    geo.cyl(0.082, 0.14, { mat: 'dark', at: [0, 1.885, -0.02], seg: 8, open: true }),
    // back mount the rack bolts onto
    geo.box(0.42, 0.42, 0.14, { mat: 'steel', at: [0, 1.57, 0.255], bevel: 0.05 }),
    geo.tube([0.13, 1.44, 0.33], [0.13, 1.21, 0.2], 0.03, { mat: 'dark', seg: 6 }),
    geo.tube([-0.13, 1.44, 0.33], [-0.13, 1.21, 0.2], 0.03, { mat: 'dark', seg: 6 }),
  ];

  const head = [
    geo.lathe([[0.001, 1.875], [0.115, 1.88], [0.152, 1.93], [0.162, 2.01], [0.148, 2.08], [0.105, 2.135], [0.055, 2.157], [0.001, 2.163]],
      { mat: 'ceramic', seg: 14, scale: [1, 1, 1.1], at: [0, 0, -0.035] }),
    // recessed faceplate and T visor
    geo.plate(0.25, 0.19, 0.045, { mat: 'dark', bend: 2.0, at: [0, 1.985, -0.19] }),
    geo.plate(0.225, 0.044, 0.042, { mat: 'amber', bend: 1.95, at: [0, 2.022, -0.207] }),
    geo.box(0.036, 0.115, 0.03, { mat: 'amber', at: [0, 1.945, -0.213], bevel: 0 }),
    geo.plate(0.275, 0.045, 0.06, { mat: 'ceramic', bend: 2.0, at: [0, 2.083, -0.19], rot: [-0.15, 0, 0] }),
    geo.box(0.06, 0.075, 0.07, { mat: 'ceramic', at: [0.09, 1.915, -0.168], rot: [0, -0.55, 0], bevel: 0.024 }),
    geo.box(0.06, 0.075, 0.07, { mat: 'ceramic', at: [-0.09, 1.915, -0.168], rot: [0, 0.55, 0], bevel: 0.024 }),
    geo.cyl(0.055, 0.345, { mat: 'brass', axis: 'x', at: [0, 1.99, -0.02], seg: 12 }),
    geo.box(0.035, 0.06, 0.25, { mat: 'brass', at: [0, 2.15, -0.04], bevel: 0 }),
  ];

  const armR = [
    shoulder(kit),
    geo.limb([0.405, 1.375, -0.04], [0.245, 1.37, -0.285], 0.078, { mat: 'ceramic', r2: 0.068, seg: 8 }),
    geo.torus(0.082, 0.014, { axis: 'z', at: [0.35, 1.374, -0.125], rot: [0, -0.58, 0], seg: 10, tubeSeg: 4 }),
    geo.box(0.105, 0.115, 0.115, { mat: 'dark', at: [0.2, 1.355, -0.325], rot: [0, 1.27, 0], bevel: 0.035 }),
    gun(kit),
  ];
  const armL = [
    mirror(kit.merge(shoulder(kit))),
    geo.limb([-0.405, 1.375, -0.04], [-0.17, 1.4, -0.405], 0.078, { mat: 'ceramic', r2: 0.068, seg: 8 }),
    geo.torus(0.082, 0.014, { axis: 'z', at: [-0.325, 1.384, -0.165], rot: [0, 0.57, 0], seg: 10, tubeSeg: 4 }),
    geo.box(0.115, 0.125, 0.115, { mat: 'dark', at: [-0.13, 1.405, -0.445], rot: [0, 1.27, 0], bevel: 0.035 }),
  ];

  const { thigh, shin } = legs(kit);

  const tabard = [
    geo.plate(0.275, 0.59, 0.02, { mat: 'brass', bend: 0.35, at: [0, 0.855, -0.238] }),
    geo.plate(0.242, 0.556, 0.03, { mat: 'shade', bend: 0.35, at: [0, 0.855, -0.245] }),
    geo.cross(0.27, { at: [0, 0.815, -0.262], d: 0.022 }),
    geo.box(0.2, 0.05, 0.05, { mat: 'brass', at: [0, 1.155, -0.215], bevel: 0 }),
  ];

  const rack = [
    // ceramic-clad cradle over the shoulders
    geo.box(0.86, 0.075, 0.235, { mat: 'brass', at: [0, 1.905, 0.245], bevel: 0.03 }),
    geo.box(0.8, 0.07, 0.2, { mat: 'ceramic', at: [0, 1.845, 0.245], bevel: 0.03 }),
    geo.box(0.46, 0.34, 0.14, { mat: 'steel', at: [0, 1.7, 0.375], bevel: 0.05 }),
    geo.plate(0.48, 0.36, 0.032, { bend: 1.0, at: [0, 1.67, 0.47], rot: [0, PI, 0] }),
    geo.box(0.29, 0.045, 0.03, { mat: 'core', at: [0, 1.775, 0.49], bevel: 0 }),
    geo.box(0.25, 0.04, 0.03, { mat: 'core', at: [0, 1.705, 0.492], bevel: 0 }),
    geo.tube([0.34, 1.87, 0.25], [0.24, 1.6, 0.34], 0.032, { mat: 'brass', seg: 6 }),
    geo.tube([-0.34, 1.87, 0.25], [-0.24, 1.6, 0.34], 0.032, { mat: 'brass', seg: 6 }),
    pipeGeometry(kit, 2),
  ];

  // Plume out of the firing pipe plus its backblast; posed onto whichever pipe fires.
  const top = PIPE_Y + PIPE_L[2];
  const flame = [
    geo.lathe([[0.001, 0], [0.075, 0.035], [0.105, 0.13], [0.07, 0.28], [0.028, 0.39], [0.001, 0.45]],
      { mat: 'flame', seg: 10, at: [0, top - 0.02, PIPE_Z - 0.04] }),
    geo.lathe([[0.001, 0], [0.04, 0.04], [0.05, 0.12], [0.001, 0.3]], { mat: 'core', seg: 8, at: [0, top, PIPE_Z - 0.04] }),
    geo.lathe([[0.001, -0.4], [0.06, -0.26], [0.105, -0.12], [0.07, -0.02], [0.001, 0]],
      { mat: 'flame', seg: 10, at: [0, 1.83, 0.42], rot: [-0.75, 0, 0] }),
  ];

  // What is left when the rack is shot off.
  const stump = [
    geo.box(0.72, 0.07, 0.22, { mat: 'dark', at: [0, 1.875, 0.26], rot: [0, 0, 0.05], bevel: 0 }),
    geo.box(0.4, 0.3, 0.1, { mat: 'dark', at: [0, 1.68, 0.36], rot: [0.08, 0, -0.06], bevel: 0.03 }),
    ...PIPE_X.map((x, i) => geo.tube([x, 1.89, 0.26], [x + (i - 2) * 0.03, 1.97 + (i % 2) * 0.09, 0.25 + (i % 3) * 0.04], 0.058, { mat: 'brass', r2: 0.046, seg: 7 })),
    // burning, not orange core: nothing is left here to aim for
    geo.box(0.6, 0.035, 0.09, { mat: 'flame', at: [0, 1.915, 0.27], rot: [0, 0, 0.05], bevel: 0 }),
    geo.box(0.25, 0.07, 0.03, { mat: 'flame', at: [0, 1.7, 0.415], rot: [0.08, 0, -0.06], bevel: 0 }),
  ];

  const P = (name, parent, pivot, geometry, shadow) => ({ name, parent, pivot, geometry, shadow });
  return { parts: [
    P('body', -1, [0, 1.08, 0], body, true),
    P('head', 0, [0, 1.87, 0], head, false),
    P('armR', 0, [0.33, 1.69, 0], armR, true),
    P('armL', 0, [-0.33, 1.69, 0], armL, true),
    P('thighR', -1, [HIP.x, HIP.y, HIP.z], thigh.clone(), true),
    P('shinR', 4, [KNEE.x, KNEE.y, KNEE.z], shin.clone(), true),
    P('thighL', -1, [-HIP.x, HIP.y, HIP.z], mirror(thigh), true),
    P('shinL', 6, [-KNEE.x, KNEE.y, KNEE.z], mirror(shin), true),
    P('tabard', 0, [0, 1.15, -0.22], tabard, false),
    P('rack', 0, [0, 1.78, 0.3], rack, true),
    P('pipe0', 9, [PIPE_X[0], PIPE_Y, PIPE_Z], pipeGeometry(kit, 0), true),
    P('pipe1', 9, [PIPE_X[1], PIPE_Y, PIPE_Z], pipeGeometry(kit, 1), true),
    P('pipe3', 9, [PIPE_X[3], PIPE_Y, PIPE_Z], pipeGeometry(kit, 3), true),
    P('pipe4', 9, [PIPE_X[4], PIPE_Y, PIPE_Z], pipeGeometry(kit, 4), true),
    P('flame', 9, [0, top, PIPE_Z], flame, false),
    P('stump', 0, [0, 1.8, 0.3], stump, false),
  ] };
}

// ---- animation ----------------------------------------------------------------------------------------

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sm = x => { const t = x < 0 ? 0 : x > 1 ? 1 : x; return t * t * (3 - 2 * t); };
const foot = [{ y: 0, z: 0, splay: 0 }, { y: 0, z: 0, splay: 0 }];
const pipeGlow = [1, 1, 1, 1, 1], pipeLift = [0, 0, 0, 0, 0];

/** Two-bone IK in the sagittal plane: puts the ankle at (f.y, f.z) with the knee bending forward. */
function leg(p, thigh, shin, side, hipY, hipZ, f) {
  const dy = f.y - hipY, dz = f.z - hipZ;
  const d = clamp(Math.hypot(dy, dz), Math.abs(L1 - L2) + 0.03, L1 + L2 - 0.002);
  const aim = Math.atan2(-dz, -dy);
  const t1 = aim + Math.acos(clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1));
  const ky = hipY - Math.cos(t1) * L1, kz = hipZ - Math.sin(t1) * L1;
  const t2 = Math.atan2(-(hipZ + -Math.sin(aim) * d - kz), -(hipY + -Math.cos(aim) * d - ky));
  const a = t1 - TH_REST;
  p.rot(thigh, a, 0, f.splay * side);
  p.rot(shin, t2 - SH_REST - a, 0, -f.splay * side * 0.6);
}

function stepFoot(out, phase, k, stride) {
  const f = phase - Math.floor(phase), duty = 0.58, half = duty * stride / 2;
  let z, y = 0;
  if (f < duty) z = -half + 2 * half * (f / duty);
  else {
    const s = (f - duty) / (1 - duty);
    z = half - 2 * half * sm(s);
    y = Math.sin(s * PI) * 0.19;
  }
  out.y = ANKLE.y + y * k;
  out.z = ANKLE.z + z * k;
  out.splay = 0.055;
}

function pose(p, u, t) {
  const A = K.anim, S = A.STATE, st = u.stateTime, seed = u.seed * 6.283;
  const state = u.state, lost = u.lost('rack');
  const stride = 1.42;
  const g = A.gait(u, stride);
  const k = state === S.DYING || state === S.JUMP || state === S.CLIMB ? 0 : g.k;
  const phase = u.walk / stride + u.seed, w2 = phase * PI * 2;
  const flinch = A.flinch(u);
  const breath = Math.sin(t * 1.7 + seed);
  const aimY = clamp(u.aimYaw, -1.2, 1.2), aimP = clamp(u.aimPitch, -0.7, 0.9);

  let drop = 0.035 + 0.008 * breath * (1 - k), sway = 0, hipZ = 0;
  let lean = -0.075, twist = aimY * 0.6, roll = 0;
  let headX = aimP * 0.5, headY = aimY * 0.3, headZ = 0;
  let aRx = 0.015 * breath, aLx = aRx, aRz = 0, aLz = 0;
  let rackX = 0, rackUp = 0, tab = 0.03 + 0.02 * Math.sin(t * 1.3 + seed);
  let flamePipe = -1, flameK = 0, scatter = 0, glowAll = 1;
  for (let i = 0; i < 5; i++) { pipeGlow[i] = 0.95 + 0.3 * Math.sin(t * 2.2 - i * 0.9 + seed); pipeLift[i] = 0; }

  stepFoot(foot[0], phase, k, stride);
  stepFoot(foot[1], phase + 0.5, k, stride);

  if (k > 0.001) {
    drop += (0.062 + 0.032 * Math.cos(w2 * 2)) * k;
    sway = Math.sin(w2) * 0.035 * k;
    roll = -Math.sin(w2) * 0.05 * k;
    lean -= 0.11 * k;
    twist += Math.cos(w2) * 0.08 * k;
    aRx += Math.sin(w2 * 2 + 0.6) * 0.055 * k; aLx = aRx;
    rackX += Math.sin(w2 * 2 - 0.9) * 0.045 * k;
    rackUp += Math.sin(w2 * 2 - 1.3) * 0.018 * k;
    tab += (0.2 + 0.3 * Math.abs(Math.sin(w2))) * k;
    headX += 0.05 * k;
  } else if (state === S.IDLE) {
    // heavy weight shift and a slow scan of the field
    sway = Math.sin(t * 0.63 + seed) * 0.022;
    roll = -sway * 0.6;
    headY += Math.sin(t * 0.47 + seed * 1.7) * 0.5 * (1 - Math.min(1, Math.abs(aimY) * 3));
    headX += Math.sin(t * 0.83 + seed) * 0.05;
  }

  // Sidearm (SPECIAL, with or without the rack): he blades his body so the carbine across his chest points
  // at the target, and its amber vents charge up before the first bolt. WINDUP / ATTACK are rockets.
  const sideState = state === S.SPECIAL || (lost && (state === S.WINDUP || state === S.ATTACK));
  const d = u.data, step = clamp(t - (d.cantorClock ?? t), 0, 0.1);
  d.cantorClock = t;
  const sideWant = sideState || (state === S.IDLE && u.shotTime < 0.75) ? 1 : 0;
  d.cantorSide = (d.cantorSide ?? 0) + (sideWant - (d.cantorSide ?? 0)) * (1 - Math.exp(-step * 11));
  const side = d.cantorSide;
  if (side > 0.001) {
    const kick = A.recoil(u, 16);
    twist -= 0.95 * side;
    headY += 0.82 * side;
    aRx += (0.12 + aimP * 0.25) * side + kick * 0.1; aLx = aRx;
    lean += kick * 0.06;
    drop += 0.06 * side;
    foot[1].z -= 0.16 * side * (1 - k); foot[0].z += 0.14 * side * (1 - k);
    p.glow('armR', 1 + side * (1.3 * (state === S.SPECIAL ? sm(st / 0.42) : 1) + 2 * kick));
  }

  switch (sideState ? -1 : state) {
    case S.WINDUP: {
      // a short rise first (anticipation), then he drops into the brace and the rack cranks forward
      const lift = A.bump(st / 0.22) * 0.035;
      const b = sm((st - 0.1) / 0.42);
      drop += 0.15 * b - lift;
      hipZ += 0.15 * b;
      lean += -0.03 * b + A.bump(st / 0.25) * 0.08;
      foot[0].z += 0.25 * b; foot[1].z -= 0.25 * b;
      foot[0].y += A.bump((st - 0.08) / 0.3) * 0.08;
      foot[1].y += A.bump((st - 0.18) / 0.3) * 0.1;
      foot[0].splay = foot[1].splay = 0.055 + 0.075 * b;
      rackX -= 0.1 * b; rackUp += 0.1 * b;
      headX -= 0.14 * b;
      aRx -= 0.2 * b; aLx = aRx;
      tab += 0.2 * b;
      for (let i = 0; i < 5; i++) {
        const on = sm((st - LIGHT_AT[i]) / 0.11);
        pipeGlow[i] = (1 - b) * pipeGlow[i] + b * 0.16 + on * (2.5 + 1.6 * A.bump((st - LIGHT_AT[i]) / 0.3));
        pipeLift[i] = on * 0.055;
      }
      const charged = sm((st - 1.38) / 0.28);
      rackX += Math.sin(t * 43) * 0.012 * charged;
      for (let i = 0; i < 5; i++) pipeGlow[i] += charged * 0.5 * Math.sin(t * 22 + i);
      break;
    }
    case S.ATTACK: {
      const settle = sm((st - 1.1) / 0.9), b = 1 - settle * 0.7;
      drop += 0.15 * b;
      hipZ += 0.15 * b;
      lean -= 0.03 * b;
      foot[0].z += 0.25 * b; foot[1].z -= 0.25 * b;
      foot[0].splay = foot[1].splay = 0.055 + 0.075 * b;
      rackX -= 0.1 * b; rackUp += 0.1 * b;
      aRx -= 0.2 * b; aLx = aRx;
      tab += 0.2 * b;
      let kick = 0, side = 0;
      for (let i = 0; i < 5; i++) {
        const dt_ = st - FIRE_AT[i];
        if (dt_ < 0) { pipeGlow[i] = 2.7 + 0.4 * Math.sin(t * 25 + i); pipeLift[i] = 0.055; continue; }
        const e = Math.exp(-dt_ * 8.5);
        pipeGlow[i] = 0.25 + 0.65 * sm((dt_ - 0.6) / 1.2) + 4 * e;
        pipeLift[i] = 0.055 * Math.exp(-dt_ * 2.5) - 0.13 * e * sm(dt_ / 0.035 + 0.45);
        kick += e; side += e * (i - 2);
        if (dt_ < 0.2 && 1 - dt_ / 0.2 > flameK) { flameK = 1 - dt_ / 0.2; flamePipe = i; }
      }
      kick = Math.min(1.25, kick + A.recoil(u, 9) * 0.6);
      lean += 0.15 * kick;
      drop += 0.045 * kick;
      rackX += 0.14 * kick;
      rackUp -= 0.04 * kick;
      headX -= 0.12 * kick;
      aRx += 0.08 * kick; aLx = aRx;
      twist += side * 0.035;
      roll += side * 0.02;
      tab += 0.15 * kick;
      break;
    }
    case S.SPECIAL2: {
      // reload: he straightens out of the brace, the rack tips back and the pipes are pumped down and relit
      const brace = 0.72 * (1 - sm(st / 0.6));
      const b = sm(st / 0.5) * (1 - sm((st - 3.15) / 0.45));
      drop += 0.15 * brace + 0.07 * b;
      hipZ += 0.15 * brace;
      lean -= 0.03 * brace;
      foot[0].z += 0.25 * brace; foot[1].z -= 0.25 * brace;
      foot[0].splay = foot[1].splay = 0.055 + 0.075 * brace;
      rackX += -0.1 * brace + 0.2 * b; rackUp += 0.1 * brace;
      headX -= 0.22 * b;
      for (let i = 0; i < 5; i++) {
        const c = (st - 0.5 - i * 0.47) / 0.62;
        const pump = A.bump(c);
        pipeLift[i] = -0.13 * pump * pump;
        rackUp -= 0.022 * pump * pump;
        pipeGlow[i] = 0.22 + 0.78 * sm((c - 0.55) / 0.35) + 1.6 * A.bump((c - 0.55) / 0.6);
      }
      break;
    }
    case S.STAGGER: {
      const b = Math.exp(-st * 2.4);
      lean += 0.38 * b;
      twist += Math.sin(st * 11) * 0.22 * b;
      drop += 0.07 * b;
      foot[0].z += 0.28 * b; foot[0].y += A.bump(st / 0.3) * 0.12;
      headX += 0.42 * b; headZ += Math.sin(st * 13) * 0.2 * b;
      aRx += 0.45 * b; aLx += 0.6 * b; aLz -= 0.3 * b;
      rackX += Math.sin(st * 15) * 0.13 * b;
      tab += 0.45 * b;
      for (let i = 0; i < 5; i++) pipeGlow[i] *= 1 - 0.7 * b * (0.5 + 0.5 * Math.sin(t * 37 + i * 2));
      break;
    }
    case S.JUMP: {
      const b = sm(st / 0.18);
      drop = 0;
      foot[0].y = ANKLE.y + 0.3 * b; foot[0].z = ANKLE.z + 0.12 * b;
      foot[1].y = ANKLE.y + 0.42 * b; foot[1].z = ANKLE.z - 0.22 * b;
      lean -= 0.22 * b;
      aRx += 0.28 * b; aLx = aRx;
      rackX -= 0.14 * b * clamp(u.vy * 0.3, -1, 1);
      tab += 0.6 * b;
      break;
    }
    case S.CLIMB: {
      const c = Math.sin(t * 6 + seed);
      foot[0].y = ANKLE.y + 0.22 + 0.18 * c; foot[0].z = ANKLE.z - 0.24;
      foot[1].y = ANKLE.y + 0.22 - 0.18 * c; foot[1].z = ANKLE.z - 0.24;
      lean -= 0.14;
      aRx = 1.45 + c * 0.38; aLx = 1.45 - c * 0.38;
      roll += c * 0.07; headX += 0.3; tab += 0.35;
      rackX += Math.sin(t * 6 + seed - 0.8) * 0.06;
      break;
    }
    case S.DYING: {
      // knees give, then the weight of the rack drags him over backwards
      const e1 = sm(st / 0.4);
      const fall = clamp((st - 0.28) / 0.72, 0, 1), e2 = fall * fall;
      const land = A.bump((st - 1) / 0.28);
      drop += 0.22 * e1 + 0.5 * e2 - 0.06 * land;
      hipZ = 0.05 * e1 + 0.24 * e2;
      lean += 0.22 * e1 + 1.18 * e2 - 0.1 * land;
      roll += 0.16 * e2 * (u.seed < 0.5 ? -1 : 1);
      twist *= 1 - e1;
      for (let s = 0; s < 2; s++) {
        foot[s].z = ANKLE.z - (s ? 0.42 : 0.24) * e2 + 0.08 * e1;
        foot[s].y = ANKLE.y + 0.05 * e2;
        foot[s].splay = 0.2 * e2;
      }
      headX = 0.25 * e1 + 0.42 * e2; headY *= 1 - e1; headZ = 0.35 * e2;
      // arms fly up as the knees give, then flop to the ground either side of him
      aRx = 0.35 * e1 - 1.3 * e2 - 0.2 * land; aRz = 0.85 * e2;
      aLx = 0.6 * e1 - 1.6 * e2 - 0.3 * land; aLz = -1.1 * e2;
      rackX += 0.2 * e2 + 0.12 * land;
      scatter = sm((st - 0.75) / 0.5);
      tab += 0.4 * e1 - 0.32 * e2;
      const dead = sm((st - 0.5) / 1.1);
      glowAll = 1 - 0.88 * dead;
      for (let i = 0; i < 5; i++) pipeGlow[i] *= (1 - 0.6 * dead) * (0.72 + 0.28 * Math.sin(t * 31 + i * 2.1));
      break;
    }
    default: break;
  }

  lean += flinch * 0.09;
  headX += flinch * 0.16;
  rackX += flinch * Math.sin(u.hitTime * 34) * 0.05;

  const hipY = HIP.y - drop;
  p.rot('body', lean, twist, roll);
  p.move('body', sway, -drop, hipZ);
  p.move('thighR', sway, -drop, hipZ);
  p.move('thighL', sway, -drop, hipZ);
  leg(p, 'thighR', 'shinR', 1, hipY, hipZ, foot[0]);
  leg(p, 'thighL', 'shinL', -1, hipY, hipZ, foot[1]);
  p.rot('head', headX, headY, headZ);
  p.rot('armR', aRx, 0, aRz);
  p.rot('armL', aLx, 0, aLz);
  p.rot('tabard', tab, 0, -roll * 0.8);

  if (lost) {
    p.hide('rack');
  } else {
    p.hide('stump');
    p.rot('rack', rackX, 0, -roll * 0.5);
    p.move('rack', 0, rackUp, -rackUp * 0.35);
  }
  for (let i = 0; i < 5; i++) {
    const name = PIPE_PART[i];
    p.glow(name, Math.max(0.05, pipeGlow[i]));
    if (i === 2) continue;
    const l = pipeLift[i], sp = PIPE_SPLAY[i];
    p.move(name, Math.sin(sp) * l, l + 0.04 * scatter, -0.07 * l);
    if (scatter > 0) p.rot(name, (i % 2 ? 0.35 : -0.28) * scatter, 0, -(i - 2) * 0.26 * scatter);
  }
  if (flamePipe < 0 || lost) p.hide('flame');
  else {
    const i = flamePipe, L = PIPE_L[i], sp = PIPE_SPLAY[i], l = pipeLift[i];
    p.move('flame', PIPE_X[i] + Math.sin(sp) * (L + l), L - PIPE_L[2] + l, 0);
    p.rot('flame', 0, 0, -sp);
    p.scale('flame', 0.6 + 0.62 * Math.sin((1 - flameK) * PI * 0.8 + 0.5));
    p.glow('flame', 0.8 + 1.2 * flameK);
  }
  if (glowAll !== 1) p.glowAll(glowAll);
}

function frame(u, dt, ctx) {
  if (!ctx?.fx || u.dist > 140) return;
  const d = u.data, S = K.anim.STATE, st = u.stateTime;
  const firing = u.state === S.ATTACK;
  if (u.lost('rack')) {
    d.cantorSpark = (d.cantorSpark ?? 0.2) - dt;
    if (d.cantorSpark <= 0 && u.state !== S.DYING) {
      d.cantorSpark = 0.35 + Math.random() * 0.9;
      const at = ctx.partPoint('stump', [(Math.random() - 0.5) * 0.5, 1.95, 0.27]);
      if (at) {
        ctx.fx.sparks(at[0], at[1], at[2], 7, { speed: 3.2, size: 0.05, life: 0.45 });
        ctx.fx.emit('smoke', at, { count: 2, scale: 0.45 });
      }
    }
  } else if (firing) {
    const last = d.cantorFire === u.state && st >= (d.cantorT ?? 0) ? d.cantorT : -1;
    for (let i = 0; i < 5; i++) {
      if (FIRE_AT[i] <= last || FIRE_AT[i] > st || st - FIRE_AT[i] > 0.25) continue;
      const at = ctx.partPoint(PIPE_PART[i], [PIPE_X[i], PIPE_Y + PIPE_L[i], PIPE_Z - 0.04]);
      if (!at) continue;
      ctx.fx.emit('smoke', at, { count: 4, scale: 0.55 });
      if (u.dist < 70) ctx.fx.sparks(at[0], at[1], at[2], 5, { speed: 5, size: 0.06, life: 0.35 });
    }
  }
  d.cantorFire = u.state;
  d.cantorT = st;
}

function custom(name, args, ctx) {
  if (name !== 'part' || args[0] !== 'rack' || !ctx?.fx || !ctx.partPoint) return;
  const at = ctx.partPoint('body', [0, 2.15, 0.3]);
  if (!at) return;
  ctx.fx.sparks(at[0], at[1], at[2], 26, { speed: 7, size: 0.07, life: 0.7 });
  ctx.fx.shards(at[0], at[1], at[2], 10, 0.11);
  ctx.fx.emit('smoke', at, { count: 8, scale: 0.9 });
  ctx.fx.emit('fire', at, { count: 6, scale: 0.6 });
}

export default { id: 'cantor', build, pose, frame, custom };
