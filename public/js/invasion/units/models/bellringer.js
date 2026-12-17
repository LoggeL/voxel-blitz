// BELLRINGER: the Iron Choir's wall breaker. A hunched runner hauling a ceramic bell charge on its back,
// chained to its right fist. The bell (arch windows, cross, glowing clapper) is the weak point.
// MOVE loaded run, WINDUP planted toll that speeds up over the fuse of the def and ends in a hot
// shudder, ATTACK the bell bursts, DYING the runner buckles and the bell rolls off over its head.
import { kit as K, UNIT_STATE as S } from '../kit.js';
import DEF from '../../../../../shared/invasion/units/bellringer.js';

const TILT = 0.3;                       // bell axis leans back
const MOUTH = [0, 1.425, 0.235];          // centre of the bell's mouth, model space
const BELL_PIVOT = [0, 1.4, 0.17];      // where the bell rests on the yoke
const HAND = [0.52, 1.42, -0.33];       // right fist holding the chain
const CT = Math.cos(TILT), ST = Math.sin(TILT);
/** A bell-local point (origin mouth centre, +Y along the bell axis) in model space. */
const bellPoint = (x, y, z) => [MOUTH[0] + x, MOUTH[1] + y * CT - z * ST, MOUTH[2] + y * ST + z * CT];

const HIP_X = 0.19, HIP_Y = 0.9, HIP_Z = 0.03, ANKLE_Y = 0.13;
const L1 = Math.hypot(0.38, 0.1), L2 = Math.hypot(0.39, 0.1);
const PHI1 = Math.atan2(0.1, 0.38), PHI2 = Math.atan2(-0.1, 0.39);

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

/** Two-bone leg in the sagittal plane: put the ankle at (ty, tz) with the hips moved by (dy, dz). */
function leg(p, side, dy, dz, ty, tz, spread, pitch) {
  let y = ty - (HIP_Y + dy), z = tz - (HIP_Z + dz);
  let d = Math.hypot(y, z);
  const dc = clamp(d, 0.2, L1 + L2 - 0.004);
  if (d < 1e-6) { y = -dc; z = 0; d = dc; }
  const aim = Math.atan2(-z, -y);
  const a = Math.acos(clamp((L1 * L1 + dc * dc - L2 * L2) / (2 * L1 * dc), -1, 1));
  const p1 = aim + a;
  const ky = -Math.cos(p1) * L1, kz = -Math.sin(p1) * L1;
  const sy = -Math.cos(aim) * dc - ky, sz = -Math.sin(aim) * dc - kz;
  const p2 = Math.atan2(-sz, -sy);
  const thigh = p1 - PHI1;
  p.rot(side > 0 ? 'thighR' : 'thighL', thigh, 0, side * spread);
  p.rot(side > 0 ? 'shinR' : 'shinL', p2 - PHI2 - thigh, 0, -side * spread * 0.6);
  p.rot(side > 0 ? 'footR' : 'footL', PHI2 - p2 + pitch, 0, -side * spread * 0.4);
}

const FUSE = DEF.fuse.ms / 1000, FINAL = DEF.fuse.finalMs / 1000;

/** Phase of the toll in radians: a multiple of PI at every toll of the server's schedule, so the bell is at the end of a swing. */
function tollPhase(t) {
  const { firstMs, shrink, minMs } = DEF.fuse.toll;
  let k = 0, at = 0, gap = firstMs / 1000;
  while (at + gap <= t && k < 64) {
    at += gap; k++;
    gap = Math.max(minMs / 1000, gap * shrink);
  }
  return Math.PI * (k + (t - at) / gap) + Math.PI / 2;
}

function build(kit) {
  const { THREE, geo, merge, mirror } = kit;
  const inBell = list => {
    const g = merge(list);
    g.rotateX(TILT);
    g.translate(MOUTH[0], MOUTH[1], MOUTH[2]);
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  };

  // ---- hips ----
  const hips = [
    geo.box(0.36, 0.17, 0.27, { mat: 'steel', at: [0, 0.91, 0.03], bevel: 0.065 }),
    geo.torus(0.205, 0.026, { at: [0, 0.99, 0.03], scale: [1.05, 1, 0.78], seg: 20, tubeSeg: 4 }),
    geo.plate(0.21, 0.27, 0.04, { at: [0, 0.82, -0.135], rot: [0.14, 0, 0], bend: 0.95 }),
    geo.plate(0.19, 0.22, 0.04, { mat: 'shade', at: [0, 0.84, 0.19], rot: [-0.15, Math.PI, 0], bend: 0.9 }),
    geo.box(0.05, 0.19, 0.03, { mat: 'brass', at: [0, 0.82, -0.163], rot: [0.14, 0, 0], bevel: 0 }),
  ];
  for (const s of [-1, 1]) hips.push(geo.cyl(0.075, 0.1, { mat: 'brass', axis: 'x', at: [s * 0.19, HIP_Y, HIP_Z], seg: 12 }));

  // ---- torso: hunched shell, bellows, yoke that carries the bell ----
  const torso = [
    geo.cyl(0.12, 0.2, { mat: 'dark', at: [0, 1.04, 0.01], rot: [-0.25, 0, 0], seg: 10 }),
    geo.torus(0.145, 0.028, { mat: 'dark', at: [0, 1.02, 0.015], rot: [-0.25, 0, 0], scale: [1.12, 1, 0.9], seg: 16, tubeSeg: 4 }),
    geo.torus(0.155, 0.028, { mat: 'steel', at: [0, 1.085, -0.005], rot: [-0.3, 0, 0], scale: [1.15, 1, 0.9], seg: 16, tubeSeg: 4 }),
    geo.sphere(0.3, { mat: 'ceramic', at: [0, 1.225, -0.035], rot: [-0.5, 0, 0], scale: [1.08, 0.7, 0.8], seg: [16, 10] }),
    geo.plate(0.34, 0.13, 0.04, { mat: 'steel', at: [0, 1.11, -0.215], rot: [0.2, 0, 0], bend: 1.45 }),
    geo.cross(0.19, { at: [0, 1.225, -0.285], rot: [-0.45, 0, 0], d: 0.03 }),
    geo.torus(0.125, 0.026, { at: [0, 1.335, -0.165], rot: [-0.75, 0, 0], seg: 18, tubeSeg: 4 }),
    // yoke and saddle
    geo.box(0.52, 0.12, 0.2, { mat: 'steel', at: [0, 1.33, 0.16], rot: [-0.35, 0, 0], bevel: 0.04 }),
    geo.plate(0.56, 0.2, 0.045, { mat: 'ceramic', at: [0, 1.23, 0.25], rot: [-0.55, Math.PI, 0], bend: 1.3 }),
    geo.cyl(0.05, 0.62, { mat: 'brass', axis: 'x', at: [0, 1.365, 0.19], seg: 8 }),
  ];
  for (const s of [-1, 1]) {
    torso.push(
      geo.tube([s * 0.19, 1.12, 0.13], [s * 0.24, 1.4, 0.33], 0.04, { mat: 'steel', seg: 7 }),
      geo.tube([s * 0.2, 1.2, 0.185], [s * 0.245, 1.4, 0.33], 0.054, { mat: 'brass', seg: 7 }),
      geo.tube([s * 0.13, 1.03, 0.1], [s * 0.21, 1.27, 0.15], 0.028, { mat: 'dark', seg: 6 }),
      geo.sphere(0.105, { mat: 'dark', at: [s * 0.315, 1.31, -0.06], seg: [10, 7] }),
    );
  }

  // ---- head: helmet jutting out under the rim, one tall amber slit ----
  const head = [
    geo.tube([0, 1.28, -0.1], [0, 1.39, -0.2], 0.07, { mat: 'dark', seg: 8 }),
    geo.sphere(0.158, { mat: 'ceramic', at: [0, 1.43, -0.235], rot: [-0.12, 0, 0], scale: [0.94, 1.12, 1.08], seg: [16, 11] }),
    geo.box(0.135, 0.235, 0.07, { mat: 'dark', at: [0, 1.405, -0.385], rot: [-0.06, 0, 0], bevel: 0.032 }),
    geo.slit(0.072, 0.185, { at: [0, 1.405, -0.415], rot: [-0.06, 0, 0], d: 0.04 }),
    geo.arch(0.185, 0.285, 0.045, { mat: 'brass', frame: 0.024, point: 0.5, bevel: 0, at: [0, 1.272, -0.395], rot: [-0.06, 0, 0] }),
    geo.torus(0.168, 0.015, { axis: 'x', at: [0, 1.435, -0.235], rot: [-0.35, 0, 0], scale: [1, 1.08, 1.08], arc: Math.PI, seg: 14, tubeSeg: 4 }),
  ];
  for (const s of [-1, 1]) {
    head.push(
      geo.cyl(0.052, 0.045, { mat: 'brass', axis: 'x', at: [s * 0.15, 1.42, -0.22], seg: 10 }),
      geo.plate(0.15, 0.17, 0.028, { mat: 'shade', at: [s * 0.122, 1.35, -0.31], rot: [0, -s * 0.95, 0], bend: 0.9 }),
    );
  }

  // ---- upper arm (right; left is mirrored) ----
  const armR = merge([
    geo.sphere(0.185, { mat: 'ceramic', at: [0.395, 1.365, -0.065], rot: [0, 0, -0.5], scale: [0.95, 0.82, 1.12], seg: [14, 9] }),
    geo.torus(0.172, 0.022, { at: [0.415, 1.318, -0.065], rot: [0, 0, -0.5], scale: [0.95, 1, 1.1], seg: 16, tubeSeg: 4 }),
    geo.limb([0.37, 1.3, -0.065], [0.485, 1.125, -0.1], 0.064, { seg: 7 }),
    geo.sphere(0.078, { mat: 'brass', at: [0.49, 1.11, -0.105], seg: [10, 7] }),
  ]);

  // ---- right forearm, raised, gripping the chain handle ----
  const foreR = [
    geo.limb([0.492, 1.13, -0.125], [0.517, 1.34, -0.28], 0.072, { mat: 'ceramic', r2: 0.098, seg: 10 }),
    geo.torus(0.098, 0.02, { at: [0.516, 1.33, -0.273], rot: [-0.65, 0, -0.1], seg: 14, tubeSeg: 4 }),
    geo.box(0.145, 0.145, 0.16, { mat: 'dark', at: [HAND[0], HAND[1], HAND[2]], rot: [-0.6, 0, 0], bevel: 0.045 }),
    geo.cyl(0.028, 0.24, { mat: 'brass', axis: 'x', at: [HAND[0], HAND[1] + 0.005, HAND[2] - 0.01], seg: 8 }),
  ];
  // ---- left forearm, heavy free fist ----
  const foreL = [
    geo.limb([-0.492, 1.1, -0.115], [-0.49, 0.9, -0.29], 0.074, { mat: 'ceramic', r2: 0.104, seg: 10 }),
    geo.torus(0.104, 0.021, { at: [-0.49, 0.895, -0.295], rot: [0.85, 0, 0], seg: 14, tubeSeg: 4 }),
    geo.box(0.175, 0.185, 0.19, { mat: 'dark', at: [-0.49, 0.805, -0.355], rot: [0.75, 0, 0], bevel: 0.058 }),
    geo.cyl(0.032, 0.17, { mat: 'brass', axis: 'x', at: [-0.49, 0.775, -0.445], seg: 8 }),
  ];

  // ---- legs (right; left is mirrored) ----
  const thighR = merge([
    geo.limb([HIP_X, HIP_Y, HIP_Z], [0.22, 0.52, -0.07], 0.068, { seg: 7 }),
    geo.limb([0.21, 0.83, -0.01], [0.223, 0.62, -0.06], 0.115, { mat: 'ceramic', r2: 0.094, seg: 11 }),
  ]);
  const shinR = merge([
    geo.cyl(0.082, 0.21, { mat: 'brass', axis: 'x', at: [0.22, 0.52, -0.07], seg: 10 }),
    geo.sphere(0.092, { mat: 'ceramic', at: [0.222, 0.535, -0.155], scale: [0.95, 1.25, 0.6], seg: [10, 7] }),
    geo.limb([0.22, 0.52, -0.07], [0.242, ANKLE_Y, 0.03], 0.054, { seg: 7 }),
    geo.lathe([[0.001, 0.125], [0.128, 0.12], [0.142, 0.165], [0.122, 0.27], [0.1, 0.4], [0.062, 0.445], [0.001, 0.45]],
      { mat: 'ceramic', scale: [1, 1, 1.18], rot: [-0.24, 0, 0], at: [0.24, 0, 0.055], seg: 12 }),
    geo.torus(0.135, 0.018, { at: [0.242, 0.15, 0.017], rot: [-0.24, 0, 0], scale: [1, 1, 1.18], seg: 14, tubeSeg: 4 }),
  ]);
  const footR = merge([
    geo.capsule(0.096, 0.155, { mat: 'brass', axis: 'z', scale: [1, 0.36, 1], at: [0.247, 0.035, -0.035], seg: 7 }),
    geo.box(0.175, 0.115, 0.23, { mat: 'ceramic', at: [0.247, 0.105, -0.09], bevel: 0.05 }),
  ]);

  // ---- the bell, authored along its own axis then tilted onto the yoke ----
  const bell = [
    geo.lathe([[0.445, -0.012], [0.474, 0], [0.486, 0.048], [0.48, 0.098], [0.45, 0.128], [0.405, 0.148], [0.378, 0.18], [0.368, 0.26],
      [0.36, 0.5], [0.346, 0.585], [0.31, 0.66], [0.245, 0.715], [0.15, 0.747], [0.001, 0.757]], { mat: 'ceramic', seg: 22, tint: 1.02 }),
    // the inside of the mouth burns
    geo.lathe([[0.001, 0.64], [0.21, 0.6], [0.3, 0.48], [0.325, 0.22], [0.36, 0.09], [0.445, -0.012]], { mat: 'core', seg: 18, tint: 0.55 }),
    geo.torus(0.467, 0.024, { at: [0, 0.006, 0], seg: 24, tubeSeg: 4 }),
    geo.torus(0.379, 0.03, { at: [0, 0.185, 0], seg: 24, tubeSeg: 4 }),
    geo.torus(0.351, 0.022, { at: [0, 0.578, 0], seg: 22, tubeSeg: 3 }),
    geo.torus(0.3, 0.012, { mat: 'dark', at: [0, 0.675, 0], seg: 20, tubeSeg: 3 }),
    geo.lathe([[0.155, 0.742], [0.168, 0.775], [0.122, 0.792], [0.112, 0.818], [0.16, 0.838], [0.163, 0.866], [0.108, 0.888], [0.001, 0.896]], { mat: 'brass', seg: 12 }),
    geo.torus(0.06, 0.02, { axis: 'x', at: [0.155, 0.83, -0.1], rot: [0, -0.9, 0], seg: 10, tubeSeg: 4 }),
    // burning cross on the front of the bell
    geo.plate(0.3, 0.37, 0.026, { mat: 'brass', at: [0, 0.385, -0.366], bend: 0.83 }),
    geo.plate(0.245, 0.315, 0.026, { mat: 'dark', at: [0, 0.385, -0.375], bend: 0.68 }),
    geo.box(0.066, 0.29, 0.05, { mat: 'core', at: [0, 0.385, -0.386], bevel: 0 }),
    geo.box(0.215, 0.064, 0.05, { mat: 'core', at: [0, 0.435, -0.381], bevel: 0 }),
  ];
  for (const a of [-1.75, -0.62, 0.62, 1.75]) {
    const sx = Math.sin(a), cz = Math.cos(a);
    bell.push(
      geo.arch(0.172, 0.335, 0.04, { mat: 'brass', frame: 0.03, point: 0.8, bevel: 0, at: [sx * 0.366, 0.22, cz * 0.366], rot: [0, a, 0] }),
      geo.arch(0.124, 0.285, 0.032, { mat: 'core', point: 0.8, bevel: 0, at: [sx * 0.362, 0.245, cz * 0.362], rot: [0, a, 0] }),
    );
  }

  // ---- clapper: the charge itself, hanging out of the mouth ----
  const clapper = [
    geo.tube([0, 0.58, 0], [0, 0.18, 0], 0.032, { mat: 'dark', seg: 6 }),
    geo.sphere(0.16, { mat: 'core', at: [0, 0.085, 0], scale: [1, 1.12, 1], seg: [11, 8] }),
    geo.torus(0.164, 0.019, { at: [0, 0.085, 0], seg: 16, tubeSeg: 4 }),
    geo.torus(0.167, 0.017, { axis: 'x', at: [0, 0.085, 0], scale: [1, 1.11, 1], seg: 16, tubeSeg: 4 }),
    geo.cone(0.048, 0.09, { at: [0, -0.13, 0], rot: [Math.PI, 0, 0], seg: 8 }),
  ];

  // ---- chain: from the crown ring over the bell's shoulder down to the fist ----
  const ringAt = bellPoint(0.175, 0.83, -0.12);
  const path = new THREE.CatmullRomCurve3([
    new THREE.Vector3(...ringAt),
    new THREE.Vector3(...bellPoint(0.33, 0.69, -0.25)),
    new THREE.Vector3(...bellPoint(0.43, 0.42, -0.31)),
    new THREE.Vector3(...bellPoint(0.535, 0.12, -0.4)),
    new THREE.Vector3(0.53, 1.51, -0.335),
    new THREE.Vector3(HAND[0], HAND[1] + 0.04, HAND[2]),
  ]);
  const links = 13, up = new THREE.Vector3(0, 0, 1), q = new THREE.Quaternion(), roll = new THREE.Quaternion();
  for (let i = 0; i < links; i++) {
    const t = (i + 0.5) / links, at = path.getPointAt(t), dir = path.getTangentAt(t).normalize();
    const link = geo.torus(0.043, 0.0155, { mat: 'brass', scale: [1, 1, 1.5], seg: 8, tubeSeg: 3 });
    roll.setFromAxisAngle(up, i % 2 ? Math.PI / 2 : 0);
    link.applyQuaternion(roll);
    q.setFromUnitVectors(up, dir);
    link.applyQuaternion(q);
    link.translate(at.x, at.y, at.z);
    // rigid on the bell: into bell space, inBell() puts it back
    link.translate(-MOUTH[0], -MOUTH[1], -MOUTH[2]);
    link.rotateX(-TILT);
    bell.push(link);
  }

  // ---- detonation: shell fragments and the fireball, hidden until ATTACK ----
  const centre = bellPoint(0, 0.38, 0);
  const shardList = [];
  const dirs = [[0, 0.2, -1], [0.9, 0.5, -0.1], [-0.9, 0.3, -0.2], [0.15, -0.15, 1], [-0.1, 1, 0.3]];
  dirs.forEach((d, i) => {
    const n = new THREE.Vector3(...d).normalize();
    const size = 0.2 + (i % 3) * 0.05;
    const piece = merge([
      geo.plate(size, size * 1.25, 0.04, { mat: i % 3 === 2 ? 'brass' : 'ceramic', bend: 0.8 }),
      geo.plate(size * 0.8, size, 0.03, { mat: 'core', at: [0, 0, 0.035], bend: 0.8 }),
    ]);
    piece.applyQuaternion(q.setFromUnitVectors(new THREE.Vector3(0, 0, -1), n));
    piece.translate(centre[0] + n.x * 0.72, centre[1] + n.y * 0.72, centre[2] + n.z * 0.72);
    shardList.push(piece);
  });
  const blast = [shardList, geo.sphere(0.4, { mat: 'core', at: centre, seg: [14, 9] })];
  for (let i = 0; i < 12; i++) {
    const y = 1 - (i + 0.5) / 6, r = Math.sqrt(Math.max(0, 1 - y * y)), a = i * 2.39996;
    const d = [Math.cos(a) * r, y, Math.sin(a) * r], len = 0.5 + (i % 4) * 0.09;
    blast.push(geo.tube([centre[0] + d[0] * 0.28, centre[1] + d[1] * 0.28, centre[2] + d[2] * 0.28],
      [centre[0] + d[0] * (0.4 + len), centre[1] + d[1] * (0.4 + len), centre[2] + d[2] * (0.4 + len)], 0.15, { mat: 'flame', r2: 0.006, seg: 5 }));
  }

  const R = [0.33, 1.31, -0.06], E = [0.49, 1.11, -0.105], KN = [0.22, 0.52, -0.07];
  const mx = v => [-v[0], v[1], v[2]];
  return {
    parts: [
      { name: 'hips', parent: -1, pivot: [0, 0.92, HIP_Z], geometry: hips },
      { name: 'torso', parent: 0, pivot: [0, 0.98, HIP_Z], geometry: torso, shadow: true },
      { name: 'head', parent: 1, pivot: [0, 1.32, -0.13], geometry: head },
      { name: 'armR', parent: 1, pivot: R, geometry: armR.clone() },
      { name: 'foreR', parent: 3, pivot: E, geometry: foreR },
      { name: 'armL', parent: 1, pivot: mx(R), geometry: mirror(armR) },
      { name: 'foreL', parent: 5, pivot: mx(E), geometry: foreL },
      { name: 'thighR', parent: 0, pivot: [HIP_X, HIP_Y, HIP_Z], geometry: thighR.clone() },
      { name: 'shinR', parent: 7, pivot: KN, geometry: shinR.clone() },
      { name: 'footR', parent: 8, pivot: [0.242, ANKLE_Y, 0.03], geometry: footR.clone(), shadow: false },
      { name: 'thighL', parent: 0, pivot: [-HIP_X, HIP_Y, HIP_Z], geometry: mirror(thighR) },
      { name: 'shinL', parent: 10, pivot: mx(KN), geometry: mirror(shinR) },
      { name: 'footL', parent: 11, pivot: [-0.242, ANKLE_Y, 0.03], geometry: mirror(footR), shadow: false },
      { name: 'bell', parent: 1, pivot: BELL_PIVOT, geometry: inBell(bell), shadow: true },
      { name: 'clapper', parent: 13, pivot: bellPoint(0, 0.58, 0), geometry: inBell(clapper), shadow: false },
      { name: 'blast', parent: 1, pivot: centre, geometry: blast, shadow: false },
    ],
  };
}

function pose(p, u, t) {
  const A = K.anim;
  const g = A.gait(u, 1.55);
  const k = g.k, st = u.stateTime, seed = u.seed;
  const state = u.state;
  const breath = Math.sin(t * 1.6 + seed * 6.28);
  const flinch = A.flinch(u);
  const yaw = clamp(u.aimYaw || 0, -1.1, 1.1);

  // Base: standing idle blended into the loaded run.
  const s2 = Math.sin(g.ph * 2), bounce = Math.abs(g.s);
  let hx = g.s * 0.025 * k, hy = (breath * 0.009 - 0.055) * (1 - k) + (-0.095 + bounce * 0.07) * k, hz = 0.02 * (1 - k) - 0.03 * k;
  let lean = (-0.17 - 0.025 * breath) * (1 - k) - 0.36 * k, twist = yaw * 0.4 - g.s * 0.11 * k, roll = g.s * 0.055 * k;
  let headX = 0.14 * (1 - k) + 0.28 * k + (u.aimPitch || 0) * 0.45 + s2 * 0.04 * k;
  let headY = yaw * 0.45 + Math.sin(t * 0.37 + seed * 9) * 0.38 * (1 - k);
  let bellX = (0.07 + Math.sin(t * 1.1 + seed * 4) * 0.028) * (1 - k) + (Math.sin(g.ph * 2 - 0.9) * 0.12 + 0.07) * k;
  let bellZ = Math.sin(t * 0.83 + seed * 7) * 0.024 * (1 - k) + Math.sin(g.ph - 0.75) * 0.105 * k;
  let clapX = Math.sin(t * 1.7 + seed * 3) * 0.07 * (1 - k) + Math.sin(g.ph * 2 - 1.9) * 0.34 * k;
  let clapZ = Math.sin(t * 1.3 + seed) * 0.05 * (1 - k) + Math.sin(g.ph - 1.7) * 0.26 * k;
  let armLX = breath * 0.035 * (1 - k) + (g.s * 0.95 + 0.12) * k, armLZ = -0.04;
  let foreLX = 0.55 * k + Math.max(0, g.s) * 0.35 * k;
  let armRX = -g.s * 0.07 * k, armRZ = 0, foreRX = 0;
  let follow = 1;                 // how much the right fist follows the bell on its chain
  let lift = 0;                   // how far the yoke has heaved the bell up
  let glow = 1, clapGlow = 1, headGlow = 1, spread = 0.075 - 0.05 * k;
  // Ankle targets (model space, y / z) from the walked distance: stance slides back, swing lifts over.
  const cyc = g.ph / (Math.PI * 2);
  let fRy = ANKLE_Y, fRz = 0.11, fLy = ANKLE_Y, fLz = -0.07, fRp = 0, fLp = 0;
  if (k > 0.001) {
    for (let side = 0; side < 2; side++) {
      let c = (cyc + side * 0.5) % 1;
      if (c < 0) c += 1;
      let y = ANKLE_Y, z, pitch = 0;
      if (c < 0.48) z = -0.36 + 0.72 * (c / 0.48);
      else {
        const q = (c - 0.48) / 0.52;
        z = 0.36 - 0.72 * A.smooth(q);
        y += Math.sin(q * Math.PI) * 0.25 * k;
        pitch = (-0.55 * Math.sin(q * Math.PI) + 0.3 * q * Math.sin(q * Math.PI)) * k;
      }
      if (side) { fLy = y; fLp = pitch; fLz = (-0.07) * (1 - k) + (0.03 + z) * k; } else { fRy = y; fRp = pitch; fRz = 0.11 * (1 - k) + (0.03 + z) * k; }
    }
  }
  let detonated = false;

  switch (state) {
    case S.WINDUP:
    case S.SPECIAL:
    case S.SPECIAL2: {
      // `c` runs over the whole fuse, `hot` comes in for the last stretch (the second ground ring).
      const set = A.smooth(st / 0.26);
      const c = A.clamp01(st / FUSE), hot = A.smooth((st - (FUSE - FINAL)) / 0.16);
      const ph = tollPhase(st), ring = Math.sin(ph), amp = (0.09 + 0.14 * c * c) * set;
      const shake = 0.25 * c + hot;
      hy -= 0.075 * set; hz += 0.02 * set; hx += Math.sin(st * 47) * 0.014 * shake;
      spread = 0.02 + 0.13 * set;
      fRz = 0.03 + 0.14 * set; fLz = 0.03 - 0.2 * set; fRy = fLy = ANKLE_Y;
      lean = -0.17 - 0.07 * set + ring * 0.04 * c; roll = -ring * 0.04 * c; twist = yaw * 0.4;
      // at the end it throws its head back and sings
      headX = 0.14 + 0.16 * set * (1 - hot) + 0.5 * hot + (u.aimPitch || 0) * 0.3 + Math.sin(st * 39) * 0.035 * shake;
      p.scale('bell', 1 + 0.03 * c * ring * ring + hot * (0.035 + 0.025 * Math.sin(st * 31)));
      p.scale('clapper', 1 + 0.08 * c + hot * (0.08 + 0.05 * Math.sin(st * 31)));
      // the yoke heaves the charge up as the runner sinks into its stance
      lift = (0.075 + 0.035 * hot) * set;
      p.move('bell', 0, lift, -lean * 0.3);
      headY = yaw * 0.45;
      bellZ = ring * amp; bellX = -0.04 * set + Math.cos(ph * 0.5) * amp * 0.3;
      clapZ = -ring * (0.28 + 0.3 * c) * set * (1 - 0.7 * hot); clapX = Math.cos(ph) * 0.16 * set * (1 - 0.7 * hot);
      armLX = 1.45 * set + 0.5 * hot; armLZ = -0.04 - 0.3 * set - 0.35 * hot; foreLX = 1.25 * set - 0.45 * hot + ring * 0.08;
      glow = 1 + 1.5 * c + (0.4 + 1.6 * c) * ring * ring + hot * (1.2 + 1.3 * Math.sin(st * 27));
      clapGlow = 1 + 2.2 * c + 0.9 * c * ring * ring + hot;
      headGlow = 1 + 1.6 * c + hot;
      break;
    }
    case S.ATTACK: {
      detonated = st > 0.015;
      const e = A.easeOut(st / 0.22), e2 = A.easeOut(st / 0.5);
      hy = -0.15 - 0.3 * e2; hz = -0.12 * e2;
      spread = 0.15 + 0.12 * e;
      fRz = 0.22; fLz = -0.25; fRy = fLy = ANKLE_Y;
      lean = -0.3 - 0.75 * e; roll = 0.12 * e;
      headX = 0.3 - 0.75 * e; headY = 0.3 * e;
      armLX = 1.45 + 0.3 * e; armLZ = -0.34 - 1.0 * e; foreLX = 1.25 - 0.9 * e;
      armRX = 0.5 * e; armRZ = 0.95 * e; foreRX = -0.3 * e;
      follow = 0;
      glow = headGlow = 1 + 3 * Math.exp(-st * 2.2);
      p.glow('blast', 0.75 + 1.25 * Math.exp(-st * 5));
      break;
    }
    case S.STAGGER: {
      const b = Math.exp(-st * 2.8);
      lean += 0.42 * b; twist += Math.sin(st * 11) * 0.22 * b; roll += Math.sin(st * 8) * 0.13 * b;
      hz += 0.1 * b; hy -= 0.07 * b; fRz += 0.22 * b;
      headX -= 0.35 * b;
      bellX += Math.sin(st * 12) * 0.3 * b; bellZ += Math.sin(st * 9 + 1) * 0.25 * b;
      clapX += Math.sin(st * 15) * 0.7 * b; clapZ += Math.sin(st * 13) * 0.6 * b;
      armLX += 1.2 * b; armLZ -= 0.6 * b; foreLX += 0.5 * b;
      glow += 1.4 * b;
      break;
    }
    case S.JUMP: {
      const e = A.smooth(st / 0.2), lift = clamp(u.vy || 0, -8, 8);
      lean = -0.34; hy = 0.02;
      fRy = ANKLE_Y + 0.3 * e; fRz = 0.03 - 0.2 * e; fLy = ANKLE_Y + 0.2 * e; fLz = 0.03 + 0.2 * e;
      bellX = -0.04 - lift * 0.022; clapX = lift * 0.06;
      headX = 0.3; armLX = 1.35 * e; armLZ = -0.35 * e; foreLX = 0.7 * e;
      break;
    }
    case S.CLIMB: {
      const c = Math.sin(t * 5.5 + seed * 6);
      lean = -0.14; hy = -0.06 + Math.abs(c) * 0.04; roll = c * 0.09;
      fRy = ANKLE_Y + 0.22 + c * 0.17; fLy = ANKLE_Y + 0.22 - c * 0.17; fRz = fLz = -0.18;
      armLX = 2.35 + c * 0.45; armLZ = -0.12; foreLX = 0.45 - c * 0.35;
      armRX = 0.55 - c * 0.3;
      headX = 0.55; bellX = 0.1 + c * 0.05; bellZ = c * 0.12; clapZ = -c * 0.35;
      break;
    }
    case S.DYING: {
      const buckle = A.smooth(st / 0.4);
      const fall = A.clamp01((st - 0.22) / 0.62), f = fall * fall;
      const slide = A.clamp01((st - 0.4) / 0.72), sl = slide * slide * (3 - 2 * slide);
      const thud = st > 0.84 ? Math.exp(-(st - 0.84) * 7) * Math.sin((st - 0.84) * 19) : 0;
      hx = 0.05 * f; hy = -0.3 * buckle - 0.2 * f + thud * 0.04; hz = 0.06 * buckle - 0.06 * f;
      spread = 0.02 + 0.16 * buckle;
      fRy = fLy = ANKLE_Y; fRz = 0.03 + 0.3 * buckle; fLz = 0.03 + 0.17 * buckle;
      lean = -0.2 * buckle - 1.05 * f + thud * 0.07; twist = 0.2 * f; roll = 0.14 * f;
      headX = -0.2 * buckle + 0.55 * f; headY = 0.5 * f;
      armLX = 0.3 * buckle + 1.75 * f; armLZ = -0.04 - 0.55 * f; foreLX = 0.4 * f;
      armRX = 0.25 * buckle + 1.25 * f; armRZ = 0.5 * f; foreRX = -0.35 * f;
      follow = 1 - A.smooth(sl * 3);
      // the bell tips off over the helmet, drops in front and rolls onto its side
      bellX = -0.3 * f - 0.5 * sl;
      bellZ = 0.55 * sl;
      p.move('bell', 0.26 * sl, 0.3 * A.bump(slide) + 0.3 * sl, -0.66 * sl);
      clapX = Math.sin(st * 8) * 0.5 * Math.exp(-st * 1.5) + 0.47 * sl; clapZ = -0.12 * sl;
      glow = (1 - 0.88 * A.smooth(st / 1.3)) * (1 + 0.45 * Math.sin(st * 27) * Math.exp(-st * 2.5));
      clapGlow = glow;
      headGlow = Math.max(0.04, 1 - A.smooth(st / 0.7)) * (st < 0.5 && Math.sin(st * 41) < 0 ? 0.35 : 1);
      p.glowAll(1);
      break;
    }
    default:
      glow = 1 + 0.12 * Math.sin(t * 2.3 + seed * 5);
      break;
  }

  if (flinch > 0 && state !== S.DYING) {
    lean += flinch * 0.09; headX -= flinch * 0.12; bellX += flinch * 0.07;
    glow += flinch * 1.3; clapGlow += flinch * 1.5;
  }
  if (state !== S.DYING && u.hp < 0.45) glow *= 1 + (0.45 - u.hp) * 1.4 * Math.sin(t * 13 + seed * 20);

  if (state !== S.DYING && state !== S.ATTACK) {
    // the yoke levels the load: a deep hunch must not carry the weak point out of its hit zone
    bellX -= lean * 0.42;
    if (state !== S.WINDUP && state !== S.SPECIAL && state !== S.SPECIAL2) p.move('bell', 0, 0, -lean * 0.3);
  }
  p.move('hips', hx, hy, hz);
  leg(p, 1, hy, hz, fRy, fRz, spread, fRp);
  leg(p, -1, hy, hz, fLy, fLz, spread, fLp);
  p.rot('torso', lean, twist, roll);
  p.rot('head', headX, headY, -roll * 0.6);
  p.rot('bell', bellX, 0, bellZ);
  p.rot('clapper', clapX, 0, clapZ);
  p.rot('armL', armLX, 0, armLZ);
  p.rot('foreL', foreLX, 0, 0);
  p.rot('armR', armRX, 0, armRZ);
  p.rot('foreR', foreRX, 0, 0);
  if (follow > 0.001) {
    // Keep the fist on the chain: move it by what the bell's swing does to the handle.
    let x = HAND[0] - BELL_PIVOT[0], y = HAND[1] - BELL_PIVOT[1], z = HAND[2] - BELL_PIVOT[2];
    const cz = Math.cos(bellZ), sz = Math.sin(bellZ), cx = Math.cos(bellX), sx = Math.sin(bellX);
    const x1 = x * cz - y * sz, y1 = x * sz + y * cz;
    const y2 = y1 * cx - z * sx, z2 = y1 * sx + z * cx;
    const dx = (x1 - x) * follow * 0.5, dy = (y2 - y + lift) * follow * 0.5, dz = (z2 - z) * follow * 0.5;
    p.move('armR', dx * 0.7, dy * 0.7, dz * 0.7);
    p.move('foreR', dx * 1.3, dy * 1.3, dz * 1.3);
  }
  p.glow('bell', glow);
  p.glow('clapper', clapGlow * glow);
  p.glow('head', headGlow);

  if (detonated) {
    p.hide('bell');
    if (st < 0.62) {
      // fireball and shell fragments blow out together, then collapse
      p.scale('blast', (0.35 + 1.15 * A.easeOut(st / 0.17) + 0.55 * st) * (1 - A.smooth((st - 0.36) / 0.26) * 0.92));
      p.rot('blast', st * 1.4, st * 2.2 + seed * 6, st * 0.6);
    } else p.hide('blast');
  } else p.hide('blast');
  if (u.lost('bell')) p.hide('bell');
}

/** Sparks shaking out of the mouth while the bell tolls, embers from a cracked bell. */
function frame(u, dt, ctx) {
  if (u.dist > 70 || !ctx?.fx?.sparks || !ctx.partPoint || u.state === S.ATTACK || u.state === S.DYING) return;
  let rate = 0;
  if (u.state === S.WINDUP) rate = 8 + 30 * Math.min(1, u.stateTime / FUSE) + (u.stateTime > FUSE - FINAL ? 40 : 0);
  else if (u.hp < 0.4) rate = 5 * (1 - u.hp / 0.4);
  if (rate <= 0) return;
  const d = u.data;
  d.sparks = (d.sparks || 0) + rate * dt;
  if (d.sparks < 3) return;
  const count = Math.min(12, Math.floor(d.sparks));
  d.sparks -= count;
  const at = ctx.partPoint('clapper', bellPoint(0, -0.12, 0));
  if (at) ctx.fx.sparks(at[0], at[1], at[2], count, { color: 0xff8a2a, speed: 3.2, size: 0.05, life: 0.45 });
}

/** Every toll of the fuse throws sparks out of the bell, more with each one. */
function custom(name, args, ctx) {
  if (name !== 'toll' || !ctx?.fx?.sparks || !ctx.partPoint || (ctx.unit?.visible === false)) return;
  const at = ctx.partPoint('clapper', bellPoint(0, 0.05, 0));
  if (!at) return;
  const k = Math.min(10, Number(args[0]) || 0);
  ctx.fx.sparks(at[0], at[1], at[2], 7 + k * 2, { color: k > 6 ? 0xffd27a : 0xff8a2a, speed: 4 + k * 0.35, size: 0.07, life: 0.5 });
}

export default {
  id: 'bellringer',
  build,
  pose,
  frame,
  custom,
};
