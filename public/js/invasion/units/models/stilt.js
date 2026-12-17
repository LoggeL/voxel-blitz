// STILT: six-metre reverse-jointed gun walker of the Iron Choir. A ceramic chapel-cockpit head with the
// autocannon on its right cheek rides a gunmetal pelvis on two bird legs; the core hangs under the belly,
// and each knee carries an armoured furnace lens that is blown off with the knee.
import { kit as K } from '../kit.js';

const PV = [0, 4.0, 0];
const HIP = [0.86, 3.92, -0.14], KNEE = [0.88, 2.12, 0.33], ANK = [0.88, 0.58, -0.2];
const L1 = Math.hypot(KNEE[1] - HIP[1], KNEE[2] - HIP[2]);
const L2 = Math.hypot(ANK[1] - KNEE[1], ANK[2] - KNEE[2]);
// Rest angles of thigh and shin, measured from straight down toward -Z (the same sense as p.rot's rx).
const F1 = Math.atan2(-(KNEE[2] - HIP[2]), -(KNEE[1] - HIP[1]));
const F2 = Math.atan2(-(ANK[2] - KNEE[2]), -(ANK[1] - KNEE[1]));
const GX = 1.3, GY = 5.02;
// How far the head turns on the body. Hit zones only turn with the body, and the server's muzzle
// position (behaviors/stilt.js, gunPoint) mirrors the firing and fallen poses below: change both.
const HEAD_YAW = 0.6;

const I = {
  pelvis: 0, core: 1, head: 2, gun: 3, barrel: 4, flash: 5, mast: 6, banner: 7,
  thighR: 8, shinR: 9, footR: 10, kneeR: 11, thighL: 12, shinL: 13, footL: 14, kneeL: 15,
};

const THIGH_SHELL = [[0, -0.8], [0.15, -0.77], [0.26, -0.6], [0.31, -0.2], [0.36, 0.25], [0.33, 0.56], [0.19, 0.78], [0, 0.84]];
const SHIN_SHELL = [[0, -0.72], [0.12, -0.7], [0.17, -0.5], [0.19, -0.1], [0.25, 0.28], [0.26, 0.48], [0.16, 0.64], [0, 0.69]];
const PI = Math.PI, H = PI / 2;

/** Cheap flat-sided emblem and sensor slit: the kit's rounded ones cost 100+ triangles each. */
function cross(kit, size, o) {
  const { geo, merge, THREE } = kit, t = size * 0.2, d = o.d ?? size * 0.12, mat = o.mat ?? 'brass';
  const g = merge([geo.box(t, size, d, { mat, bevel: 0 }), geo.box(size * 0.64, t, d, { mat, bevel: 0, at: [0, size * 0.16, 0] })]);
  const r = o.rot || [0, 0, 0];
  g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(r[0], r[1], r[2], 'YXZ')));
  return g.translate(o.at[0], o.at[1], o.at[2]);
}
function slit(kit, w, h, o) { return kit.geo.box(w, h, o.d, { ...o, mat: 'amber', bevel: 0 }); }

function legGeometry(kit) {
  const { geo } = kit;
  const thigh = [
    geo.cyl(0.35, 0.32, { mat: 'brass', axis: 'x', at: [0.93, 3.92, -0.14], bevel: 0.07, seg: 12 }),
    geo.cyl(0.25, 0.14, { mat: 'ceramic', axis: 'x', at: [1.13, 3.92, -0.14], bevel: 0.05, seg: 10 }),
    geo.cyl(0.09, 0.06, { mat: 'amber', axis: 'x', at: [1.215, 3.92, -0.14], seg: 8 }),
    geo.tube(HIP, KNEE, 0.13, { mat: 'steel', seg: 7 }),
    geo.lathe(THIGH_SHELL, { seg: 12, scale: [0.8, 1, 1.06], rot: [F1, 0, 0], at: [0.89, 3.06, 0.07] }),
    geo.lathe([[0.32, -0.06], [0.385, -0.02], [0.385, 0.06], [0.33, 0.1]], { mat: 'brass', seg: 12, scale: [0.8, 1, 1.06], rot: [F1, 0, 0], at: [0.89, 3.2, 0.035] }),
    geo.plate(0.5, 0.84, 0.07, { bend: 1.1, mat: 'shade', rot: [0, -H, -F1], at: [1.195, 3.0, 0.09] }),
    cross(kit, 0.34, { rot: [0, -H, -F1], at: [1.245, 3.04, 0.08], d: 0.035 }),
    geo.tube([0.88, 3.55, 0.26], [0.88, 2.75, 0.46], 0.075, { mat: 'dark', seg: 7 }),
    geo.tube([0.88, 2.8, 0.45], [0.88, 2.28, 0.5], 0.04, { mat: 'brass', seg: 6 }),
    geo.cyl(0.26, 0.54, { mat: 'brass', axis: 'x', at: KNEE, bevel: 0.06, seg: 12 }),
    geo.cone(0.14, 0.46, { mat: 'ceramic', seg: 7, rot: [2.05, 0, 0], at: [0.88, 2.38, 0.63] }),
  ];
  const shin = [
    geo.cyl(0.19, 0.62, { mat: 'dark', axis: 'x', at: KNEE, seg: 8 }),
    geo.limb(KNEE, ANK, 0.115, { mat: 'steel', seg: 6, r2: 0.095 }),
    geo.lathe(SHIN_SHELL, { seg: 12, scale: [0.74, 1, 1.02], rot: [F2, 0, 0], at: [0.88, 1.3, 0.055] }),
    geo.lathe([[0.19, -0.05], [0.245, -0.01], [0.245, 0.06], [0.2, 0.1]], { mat: 'brass', seg: 12, scale: [0.74, 1, 1.02], rot: [F2, 0, 0], at: [0.88, 0.82, -0.115] }),
    geo.plate(0.42, 1.0, 0.06, { bend: 1.35, mat: 'ceramic', rot: [F2, 0, 0], at: [0.88, 1.38, -0.235] }),
    slit(kit, 0.065, 0.46, { rot: [F2, 0, 0], at: [0.88, 1.43, -0.255], d: 0.09 }),
    geo.tube([0.88, 1.93, 0.52], [0.88, 1.35, 0.32], 0.075, { mat: 'dark', seg: 7 }),
    geo.tube([0.88, 1.4, 0.34], [0.88, 0.7, 0.05], 0.04, { mat: 'brass', seg: 6 }),
  ];
  // Destructible furnace lens: one eye forward, one on the outer side, each under a ceramic brow.
  const knee = [
    geo.torus(0.23, 0.055, { axis: 'x', at: [1.19, 2.12, 0.33], seg: 12, tubeSeg: 3 }),
    geo.sphere(0.215, { mat: 'core', at: [1.17, 2.12, 0.33], scale: [0.55, 1, 1], seg: [10, 6] }),
    geo.torus(0.215, 0.055, { axis: 'z', at: [0.88, 2.12, -0.02], seg: 12, tubeSeg: 3 }),
    geo.sphere(0.2, { mat: 'core', at: [0.88, 2.12, 0.0], scale: [1, 1, 0.62], seg: [10, 6] }),
    geo.cyl(0.24, 0.26, { mat: 'steel', axis: 'z', at: [0.88, 2.12, 0.13], seg: 12, open: true }),
    geo.sphere(0.36, { mat: 'ceramic', theta: [0, 0.72], seg: [10, 3], scale: [0.95, 0.85, 1], rot: [-0.82, 0, 0], at: [0.88, 2.25, 0.12] }),
    geo.sphere(0.36, { mat: 'ceramic', theta: [0, 0.72], seg: [10, 3], scale: [0.95, 0.85, 1], rot: [-0.78, -H, 0], at: [1.02, 2.25, 0.33] }),
  ];
  const foot = [
    geo.cyl(0.185, 0.42, { mat: 'brass', axis: 'x', at: ANK, bevel: 0.05, seg: 10 }),
    geo.tube(ANK, [0.88, 0.22, -0.12], 0.125, { mat: 'steel', seg: 7 }),
    geo.box(0.52, 0.26, 0.58, { at: [0.88, 0.18, -0.1], bevel: 0.11 }),
    geo.box(0.47, 0.07, 0.62, { mat: 'dark', at: [0.88, 0.035, -0.1], bevel: 0 }),
    geo.limb([0.75, 0.15, -0.3], [0.66, 0.11, -0.62], 0.105, { mat: 'ceramic', r2: 0.075, seg: 6 }),
    geo.limb([1.01, 0.15, -0.3], [1.1, 0.11, -0.62], 0.105, { mat: 'ceramic', r2: 0.075, seg: 6 }),
    geo.cone(0.075, 0.28, { axis: 'z', seg: 6, rot: [0.5, PI + 0.25, 0], at: [0.62, 0.085, -0.75] }),
    geo.cone(0.075, 0.28, { axis: 'z', seg: 6, rot: [0.5, PI - 0.25, 0], at: [1.14, 0.085, -0.75] }),
    geo.limb([0.88, 0.17, 0.14], [0.88, 0.1, 0.43], 0.1, { mat: 'ceramic', r2: 0.065, seg: 6 }),
    geo.cone(0.065, 0.24, { axis: 'z', seg: 6, rot: [0.5, 0, 0], at: [0.88, 0.075, 0.53] }),
  ];
  return { thigh, shin, foot, knee };
}

function build(kit) {
  const { geo, merge, mirror, THREE } = kit;

  const pelvis = [
    geo.box(1.26, 0.58, 1.12, { mat: 'steel', at: [0, 3.99, -0.02], bevel: 0.2 }),
    geo.cyl(0.17, 1.5, { mat: 'brass', axis: 'x', at: [0, 3.92, -0.14], seg: 10 }),
    geo.cyl(0.6, 0.26, { mat: 'dark', at: [0, 4.3, 0], seg: 16 }),
    geo.sphere(0.74, { mat: 'ceramic', theta: [PI * 0.55, PI * 0.45], seg: [16, 5], scale: [0.9, 0.62, 1.02], at: [0, 4.0, 0.02] }),
    geo.box(0.24, 0.6, 0.92, { at: [0.6, 4.1, 0.05], bevel: 0.1 }),
    geo.box(0.24, 0.6, 0.92, { at: [-0.6, 4.1, 0.05], bevel: 0.1 }),
    // core housing and cage
    geo.tube([0, 3.82, -0.45], [0, 3.66, -1.14], 0.23, { mat: 'steel', r2: 0.31, seg: 12 }),
    geo.torus(0.345, 0.065, { axis: 'z', at: [0, 3.58, -1.26], seg: 16, tubeSeg: 4 }),
    geo.torus(0.3, 0.035, { axis: 'x', arc: PI, rot: [-H, 0, 0], at: [0, 3.58, -1.31], seg: 8, tubeSeg: 3 }),
    geo.torus(0.305, 0.035, { axis: 'y', arc: PI, rot: [0, PI, 0], at: [0, 3.58, -1.31], seg: 8, tubeSeg: 3 }),
    geo.sphere(0.45, { mat: 'ceramic', theta: [0, 0.98], seg: [14, 4], scale: [0.98, 0.78, 1.1], rot: [-0.25, 0, 0], at: [0, 3.67, -1.14] }),
    geo.limb([-0.42, 3.78, -0.45], [-0.34, 3.5, -1.06], 0.055, { mat: 'dark', seg: 6 }),
    geo.limb([0.42, 3.78, -0.45], [0.34, 3.5, -1.06], 0.055, { mat: 'dark', seg: 6 }),
    geo.plate(1.04, 0.36, 0.09, { bend: 1.5, mat: 'shade', rot: [-0.35, 0, 0], at: [0, 4.02, -0.68] }),
    geo.plate(0.78, 0.26, 0.09, { bend: 1.7, rot: [-0.55, 0, 0], at: [0, 3.93, -0.88] }),
    // rear mount for the banner
    geo.box(0.9, 0.36, 0.38, { mat: 'shade', at: [0, 4.05, 0.64], bevel: 0.13 }),
    geo.tube([0, 3.98, 0.6], [0, 3.8, 0.99], 0.1, { mat: 'steel', seg: 8 }),
  ];

  const core = [
    geo.sphere(0.27, { mat: 'core', at: [0, 3.58, -1.36], scale: [1, 0.98, 0.72], seg: [12, 8] }),
    geo.torus(0.275, 0.022, { mat: 'amber', axis: 'z', at: [0, 3.58, -1.35], seg: 14, tubeSeg: 3 }),
  ];

  const head = [
    geo.box(1.44, 1.16, 1.94, { mat: 'steel', at: [0, 4.93, 0.02], bevel: 0.22 }),
    geo.box(1.72, 0.9, 1.6, { at: [0, 5.13, 0.02], bevel: 0.36, seg: 2 }),
    geo.sphere(1, { mat: 'ceramic', theta: [0, H], seg: [18, 5], scale: [0.78, 0.43, 1.06], at: [0, 5.44, 0.0] }),
    geo.plate(1.6, 0.2, 0.11, { bend: 1.2, at: [0, 5.53, -0.98] }),
    // gothic cockpit window
    geo.arch(0.92, 1.12, 0.2, { point: 0.75, bevel: 0.04, at: [0, 4.34, -0.98] }),
    geo.arch(0.62, 0.9, 0.3, { mat: 'brass', frame: 0.085, point: 0.8, at: [0, 4.43, -1.0] }),
    geo.arch(0.48, 0.78, 0.2, { mat: 'dark', point: 0.8, bevel: 0.03, at: [0, 4.48, -1.0] }),
    slit(kit, 0.11, 0.6, { at: [-0.12, 4.83, -1.105], d: 0.04 }),
    slit(kit, 0.11, 0.6, { at: [0.12, 4.83, -1.105], d: 0.04 }),
    cross(kit, 0.22, { at: [0, 5.34, -1.1], d: 0.06 }),
    geo.box(0.37, 0.8, 0.24, { at: [0.64, 4.83, -0.94], bevel: 0.1, rot: [0, -0.3, 0] }),
    geo.box(0.37, 0.8, 0.24, { at: [-0.64, 4.83, -0.94], bevel: 0.1, rot: [0, 0.3, 0] }),
    slit(kit, 0.07, 0.38, { at: [0.67, 4.87, -1.07], d: 0.07, rot: [0, -0.3, 0] }),
    slit(kit, 0.07, 0.38, { at: [-0.67, 4.87, -1.07], d: 0.07, rot: [0, 0.3, 0] }),
    // jaw
    geo.plate(1.3, 0.26, 0.1, { bend: 1.0, mat: 'shade', at: [0, 4.35, -1.02] }),
    // layered cheeks
    geo.plate(1.36, 0.7, 0.1, { bend: 0.55, rot: [0, -H, 0], at: [0.9, 4.76, 0.04] }),
    geo.plate(1.36, 0.7, 0.1, { bend: 0.55, rot: [0, H, 0], at: [-0.9, 4.76, 0.04] }),
    geo.plate(1.12, 0.38, 0.1, { bend: 0.7, mat: 'shade', rot: [0, -H, 0], at: [0.95, 5.29, 0.04] }),
    geo.plate(1.12, 0.38, 0.1, { bend: 0.7, mat: 'shade', rot: [0, H, 0], at: [-0.95, 5.29, 0.04] }),
    cross(kit, 0.46, { rot: [0, H, 0], at: [-0.985, 4.82, -0.26], d: 0.05 }),
    slit(kit, 0.06, 0.07, { at: [-0.99, 5.31, -0.14], d: 0.09 }),
    slit(kit, 0.06, 0.07, { at: [-1.01, 5.31, 0.04], d: 0.09 }),
    slit(kit, 0.06, 0.07, { at: [-0.99, 5.31, 0.22], d: 0.09 }),
    cross(kit, 0.4, { rot: [0.72, PI, 0], at: [0, 5.76, -0.64], d: 0.07 }),
    // engine back
    geo.box(1.28, 0.84, 0.34, { mat: 'shade', at: [0, 4.94, 1.04], bevel: 0.14 }),
    slit(kit, 0.68, 0.065, { at: [0, 4.74, 1.22], d: 0.07 }),
    slit(kit, 0.68, 0.065, { at: [0, 4.92, 1.23], d: 0.07 }),
    slit(kit, 0.68, 0.065, { at: [0, 5.1, 1.22], d: 0.07 }),
    // ammunition drum and feed
    geo.cyl(0.38, 0.42, { mat: 'brass', axis: 'x', at: [-1.06, 4.66, 0.56], bevel: 0.07, seg: 12 }),
    geo.cyl(0.24, 0.5, { mat: 'ceramic', axis: 'x', at: [-1.09, 4.66, 0.56], bevel: 0.05, seg: 12 }),
    geo.limb([-1.02, 5.0, 0.66], [-0.3, 5.68, 0.42], 0.075, { mat: 'dark', seg: 6 }),
    geo.limb([-0.3, 5.68, 0.42], [0.55, 5.66, 0.3], 0.075, { mat: 'dark', seg: 6 }),
    geo.limb([0.55, 5.66, 0.3], [1.22, 5.28, 0.22], 0.075, { mat: 'dark', seg: 6 }),
    geo.torus(0.6, 0.07, { at: [0, 4.36, 0], seg: 14, tubeSeg: 3 }),
  ];

  const gun = [
    geo.cyl(0.33, 0.34, { mat: 'brass', axis: 'x', at: [0.98, GY, -0.1], bevel: 0.06, seg: 12 }),
    geo.box(0.52, 0.62, 1.46, { at: [GX + 0.04, GY, -0.38], bevel: 0.19, seg: 2 }),
    geo.capsule(0.15, 0.86, { axis: 'z', at: [GX + 0.04, GY + 0.33, -0.38], seg: 10, mat: 'shade' }),
    slit(kit, 0.11, 0.075, { at: [GX + 0.04, GY + 0.42, -1.0], d: 0.2 }),
    cross(kit, 0.36, { rot: [0, -H, 0], at: [GX + 0.315, GY, -0.34], d: 0.045 }),
    geo.cyl(0.22, 0.62, { mat: 'steel', axis: 'z', at: [GX, GY, -1.34], bevel: 0.05, seg: 10 }),
    geo.torus(0.225, 0.035, { axis: 'z', at: [GX, GY, -1.6], seg: 12, tubeSeg: 3 }),
    geo.box(0.42, 0.48, 0.4, { mat: 'dark', at: [GX + 0.04, GY - 0.02, 0.5], bevel: 0.11 }),
  ];

  const barrel = [
    geo.cyl(0.115, 2.15, { mat: 'dark', axis: 'z', at: [GX, GY, -2.3], seg: 10 }),
    geo.cyl(0.17, 0.11, { mat: 'brass', axis: 'z', at: [GX, GY, -2.0], seg: 12 }),
    geo.cyl(0.17, 0.11, { mat: 'brass', axis: 'z', at: [GX, GY, -2.35], seg: 12 }),
    geo.cyl(0.17, 0.11, { mat: 'brass', axis: 'z', at: [GX, GY, -2.7], seg: 12 }),
    geo.cyl(0.225, 0.42, { mat: 'brass', axis: 'z', at: [GX, GY, -3.38], bevel: 0.06, seg: 14 }),
    geo.cyl(0.255, 0.075, { mat: 'steel', axis: 'z', at: [GX, GY, -3.38], seg: 14 }),
    geo.cyl(0.105, 0.46, { mat: 'dark', axis: 'z', at: [GX, GY, -3.4], seg: 10 }),
    geo.tube([GX, GY - 0.22, -1.3], [GX, GY - 0.22, -2.8], 0.055, { mat: 'brass', seg: 6 }),
    geo.box(0.12, 0.3, 0.14, { mat: 'steel', at: [GX, GY - 0.12, -2.76], bevel: 0 }),
  ];

  const flash = [
    geo.sphere(0.27, { mat: 'flame', at: [GX, GY, -3.72], seg: [10, 6] }),
    geo.cone(0.3, 1.0, { mat: 'flame', axis: 'z', seg: 7, rot: [0, PI, 0], at: [GX, GY, -4.1] }),
    geo.cone(0.15, 0.8, { mat: 'flame', axis: 'x', seg: 5, at: [GX + 0.46, GY, -3.7] }),
    geo.cone(0.15, 0.8, { mat: 'flame', axis: 'x', seg: 5, rot: [0, PI, 0], at: [GX - 0.46, GY, -3.7] }),
    geo.cone(0.15, 0.8, { mat: 'flame', seg: 5, at: [GX, GY + 0.46, -3.7] }),
    geo.cone(0.15, 0.8, { mat: 'flame', seg: 5, rot: [PI, 0, 0], at: [GX, GY - 0.46, -3.7] }),
  ];

  const mast = [geo.box(0.9, 0.22, 0.4, { mat: 'steel', at: [-0.3, 5.5, 0.74], bevel: 0.08 })];
  const pipes = [[-0.62, 5.93], [-0.42, 6.1], [-0.22, 6.0], [-0.02, 5.84]];
  for (const [x, top] of pipes) {
    mast.push(geo.tube([x, 5.5, 0.74], [x, top, 0.74], 0.078, { mat: 'brass', seg: 6 }),
      geo.cyl(0.098, 0.075, { mat: 'dark', at: [x, top, 0.74], seg: 6 }),
      slit(kit, 0.04, 0.16, { at: [x, top - 0.2, 0.665], d: 0.04 }));
  }

  const clothShape = new THREE.Shape();
  clothShape.moveTo(-0.4, 0);
  clothShape.lineTo(0.4, 0);
  clothShape.lineTo(0.4, -1.3);
  clothShape.lineTo(0, -1.62);
  clothShape.lineTo(-0.4, -1.3);
  clothShape.lineTo(-0.4, 0);
  const cloth = new THREE.ExtrudeGeometry(clothShape, { depth: 0.04, bevelEnabled: false });
  cloth.translate(0, 3.76, 0.99);
  cloth.userData.mat = 'cloth';
  const banner = [
    cloth,
    geo.cyl(0.05, 1.0, { mat: 'brass', axis: 'x', at: [0, 3.79, 1.01], seg: 8 }),
    cross(kit, 0.64, { at: [0, 3.05, 1.05], d: 0.035 }),
    cross(kit, 0.64, { at: [0, 3.05, 0.975], d: 0.035 }),
    geo.box(0.8, 0.07, 0.065, { mat: 'brass', at: [0, 2.48, 1.01], bevel: 0 }),
  ];

  const R = legGeometry(kit);
  const thighR = merge(R.thigh), shinR = merge(R.shin), footR = merge(R.foot), kneeR = merge(R.knee);
  const L = v => [-v[0], v[1], v[2]];

  return { parts: [
    { name: 'pelvis', parent: -1, pivot: PV, geometry: pelvis },
    { name: 'core', parent: 0, pivot: [0, 3.58, -1.36], geometry: core, shadow: false },
    { name: 'head', parent: 0, pivot: [0, 4.38, 0], geometry: head },
    { name: 'gun', parent: 2, pivot: [0.98, GY, -0.1], geometry: gun },
    { name: 'barrel', parent: 3, pivot: [GX, GY, -1.4], geometry: barrel },
    { name: 'flash', parent: 4, pivot: [GX, GY, -3.6], geometry: flash, shadow: false },
    { name: 'mast', parent: 2, pivot: [-0.3, 5.5, 0.74], geometry: mast, shadow: false },
    { name: 'banner', parent: 0, pivot: [0, 3.79, 1.01], geometry: banner },
    { name: 'thighR', parent: 0, pivot: HIP, geometry: thighR },
    { name: 'shinR', parent: 8, pivot: KNEE, geometry: shinR },
    { name: 'footR', parent: 9, pivot: ANK, geometry: footR },
    { name: 'kneeR', parent: 9, pivot: KNEE, geometry: kneeR, shadow: false },
    { name: 'thighL', parent: 0, pivot: L(HIP), geometry: mirror(thighR) },
    { name: 'shinL', parent: 12, pivot: L(KNEE), geometry: mirror(shinR) },
    { name: 'footL', parent: 13, pivot: L(ANK), geometry: mirror(footR) },
    { name: 'kneeL', parent: 13, pivot: L(KNEE), geometry: mirror(kneeR), shadow: false },
  ] };
}

// ---- animation ------------------------------------------------------------------------------------

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const mix = (a, b, t) => a + (b - a) * t;
const frac = x => x - Math.floor(x);
const sm = x => { const t = x < 0 ? 0 : x > 1 ? 1 : x; return t * t * (3 - 2 * t); };
const bump = x => Math.sin((x < 0 ? 0 : x > 1 ? 1 : x) * PI);
const w0 = (coil, back) => coil * (1 - back);

const STRIDE = 4.0, DUTY = 0.58, STEP = STRIDE * DUTY;
const body = { px: 0, py: 0, pz: 0, pp: 0, pr: 0 };
const fR = { y: 0, z: 0, p: 0, roll: 0 }, fL = { y: 0, z: 0, p: 0, roll: 0 };
const ik = { a1: 0, a2: 0 };
// Collapsed leg poses (world angles of thigh and shin, foot pitch).
const FOLD = { a1: -1.69, a2: 0.05, p: 0, roll: 0.3 };
const SPRAWL = { a1: 1.54, a2: 1.2, p: 1.3, roll: 0.42 };

/** One foot of the walk cycle at cycle position c: planted while c < DUTY, then swung forward. */
function stepFoot(c, k, lift, f) {
  if (c < DUTY) {
    const q = c / DUTY, off = sm((q - 0.76) / 0.24);
    f.z += (q - 0.5) * STEP * k;
    f.y += 0.2 * off * k;
    f.p += -0.42 * off * k;
  } else {
    const q = (c - DUTY) / (1 - DUTY), e = sm(q);
    f.z += (0.5 - e) * STEP * k;
    f.y += (lift * Math.sin(q * PI) + 0.2 * (1 - e)) * k;
    f.p += (-0.42 * (1 - e) + 0.3 * Math.sin(q * PI) * q) * k;
  }
}

/** Two-bone IK in the leg's sagittal plane, knee bending backward. */
function solve(side, b, f) {
  const ox = side * HIP[0], oy = HIP[1] - PV[1], oz = HIP[2] - PV[2];
  const y1 = ox * Math.sin(b.pr) + oy * Math.cos(b.pr);
  const sp = Math.sin(b.pp), cp = Math.cos(b.pp);
  const hy = PV[1] + b.py + y1 * cp - oz * sp, hz = b.pz + y1 * sp + oz * cp;
  const dy = ANK[1] + f.y - hy, dz = ANK[2] + f.z - hz;
  const pt = Math.atan2(-dz, -dy);
  const d = clamp(Math.hypot(dy, dz), 0.75, L1 + L2 - 0.015);
  const p1 = pt - Math.acos(clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1));
  const ky = hy - L1 * Math.cos(p1), kz = hz - L1 * Math.sin(p1);
  const p2 = Math.atan2(-(hz - d * Math.sin(pt) - kz), -(hy - d * Math.cos(pt) - ky));
  ik.a1 = p1 - F1;
  ik.a2 = p2 - F2;
}

function leg(p, thigh, side, b, f, w, fallen) {
  solve(side, b, f);
  let a1 = ik.a1, a2 = ik.a2, fp = f.p, roll = -b.pr - b.px * 0.3 + f.roll;
  if (w > 0) {
    a1 = mix(a1, fallen.a1, w);
    a2 = mix(a2, fallen.a2, w);
    fp = mix(fp, fallen.p, w);
    roll = mix(roll, side * fallen.roll, w);
  }
  p.rot(thigh, a1 - b.pp, 0, roll);
  p.rot(thigh + 1, a2 - a1, 0, 0);
  p.rot(thigh + 2, fp - a2, 0, 0);
}

function pose(p, u, t) {
  const A = K.anim, S = A.STATE, st = u.state, tt = u.stateTime;
  const seed = u.seed * 6.2831;
  const b = body;
  b.px = b.py = b.pz = b.pp = b.pr = 0;
  fR.y = fR.z = fR.p = fR.roll = 0;
  fL.y = fL.z = fL.p = fL.roll = 0;
  const aimP = clamp(u.aimPitch, -0.75, 0.85);
  let headYaw = clamp(u.aimYaw, -HEAD_YAW, HEAD_YAW), headP = aimP * 0.3, gunP = aimP * 0.7, headR = 0;
  let barrel = 0, glow = 1, coreGlow = 1, headGlow = 1, gunGlow = 1, kickGlow = 1;
  let fall = 0, fallR = FOLD, fallL = SPRAWL;
  let mastX = 0.03 * Math.sin(t * 2.1 + seed), mastZ = 0.025 * Math.sin(t * 1.6 + seed * 2);
  let banX = 0.07 * Math.sin(t * 1.7 + seed), banZ = 0.04 * Math.sin(t * 1.2 + seed);

  const lostR = u.lost('kneeR'), lostL = u.lost('kneeL');
  // Without knees it lies down in every state; SPECIAL2 is the drop.
  const down = (lostR && lostL) || st === S.SPECIAL2;
  const still = st === S.DYING || down;
  const k = still ? 0 : A.clamp01(u.speed / (u.def.speed * 0.8));
  const c = frac(u.walk / STRIDE + u.seed), cL = frac(c + 0.5);

  // Breathing and the slow shift of weight from leg to leg.
  b.py += 0.028 * Math.sin(t * 1.3 + seed);
  if (!still) b.px += 0.06 * Math.sin(t * 0.53 + seed) * (1 - k);

  if (k > 0.001) {
    stepFoot(c, k, lostR ? 0.22 : 0.78, fR);
    stepFoot(cL, k, lostL ? 0.22 : 0.78, fL);
    const mid = 2 * PI * (c - DUTY / 2);
    b.py += k * (-0.28 + 0.09 * Math.cos(2 * mid));
    b.py -= k * 0.07 * bump(frac(c * 2) / 0.28);          // footfall
    b.px += k * 0.13 * Math.cos(mid);
    b.pr += k * 0.05 * Math.cos(mid);
    b.pp += k * (-0.07 + 0.025 * Math.sin(2 * mid));
    headP += k * 0.035 * Math.sin(2 * mid - 0.9);
    mastX += k * 0.12 * Math.sin(2 * mid - 1.4);
    mastZ += k * 0.08 * Math.sin(mid - 1);
    banX += k * (-0.28 + 0.2 * Math.sin(2 * mid + 0.8));
    banZ += k * 0.13 * Math.sin(mid - 0.8);
  }

  // Shot-out knees: hang toward the broken side and collapse onto it every time it takes weight.
  if (!still && (lostR || lostL)) {
    const side = lostR ? 1 : -1, f = lostR ? fR : fL, cc = lostR ? c : cL;
    const load = k > 0 && cc < DUTY ? bump(cc / DUTY) * k : 0;
    b.py -= 0.3 + 0.32 * load;
    b.pr -= side * (0.1 + 0.13 * load);
    b.px -= side * 0.2;
    f.roll += side * 0.12; f.z += 0.28; f.p -= 0.3;
    headR += side * 0.04;
  }

  // Out of the firing stance it rises over half a second instead of snapping up.
  const mem = u.data, dt = clamp(t - (mem.poseT ?? t), 0, 0.1);
  mem.poseT = t;
  if (!still && (st === S.WINDUP || st === S.ATTACK)) mem.settle = st === S.ATTACK ? 1 : sm(tt / 0.4);
  else if (mem.settle > 0) {
    mem.settle = !down && (st === S.IDLE || st === S.MOVE) ? Math.max(0, mem.settle - dt * 1.8) : 0;
    const w = sm(mem.settle);
    b.py -= 0.44 * w; b.pp += 0.06 * w; fR.z += 0.55 * w; fL.z -= 0.42 * w;
  }

  if (down && st !== S.DYING) {
    // Down on the ground: one leg folded under, the other thrown out, head still hunting.
    const dropping = st === S.SPECIAL2, q = dropping ? A.clamp01(tt / 0.85) : 1;
    fall = q * q;
    const s2 = tt - 0.85, ring = dropping && s2 > 0 ? Math.exp(-s2 * 4.5) * Math.abs(Math.sin(s2 * 9)) : 0;
    b.py = mix(b.py, -2.76, fall) + 0.24 * ring + 0.035 * Math.sin(t * 2.4 + seed) * fall;
    b.pp = mix(0, -0.1, fall); b.pr = mix(0, 0.2, fall); b.pz += 0.15 * fall;
    headP += 0.14 * fall; headR -= 0.12 * fall;
    coreGlow = 1.3 + 0.4 * Math.sin(t * 7 + seed);
    mastZ += 0.25 * ring; mastX += 0.2 * ring;
    banX = mix(banX, -1.05, fall);
    if (st === S.WINDUP) {
      // The fallen gun charges: the head rears up, the barrel draws back, everything heats and shakes.
      const ch = sm(tt / 1.2);
      headP += 0.3 * bump(tt / 0.9);
      headR += 0.03 * ch * Math.sin(tt * 31);
      b.py += 0.02 * ch * Math.sin(tt * 37);
      barrel = -0.22 * ch;
      coreGlow = 1.3 + 1.3 * ch; headGlow = 1 + 1.6 * ch; gunGlow = 1 + 3 * ch;
      mastX += 0.14 * ch * Math.sin(tt * 23);
    } else if (st === S.ATTACK) {
      coreGlow = 1.9; headGlow = 1.6; gunGlow = 2.2;
    } else if (st === S.STAGGER) {
      const e = Math.exp(-tt * 2.4);
      headP += 0.26 * e * Math.cos(tt * 6); headR += 0.16 * e * Math.sin(tt * 9);
      mastX += 0.28 * e * Math.sin(tt * 10);
      if (tt < 0.6) glow = 0.55 + 0.45 * Math.abs(Math.sin(tt * 26));
    }
  } else switch (st) {
    case S.IDLE: {
      const scan = 1 - clamp(Math.abs(u.aimYaw) * 4, 0, 1);
      headYaw += scan * 0.34 * Math.sin(t * 0.41 + seed * 1.7);
      headP += scan * 0.05 * Math.sin(t * 0.67 + seed);
      break;
    }
    case S.WINDUP: {
      // Settles into a wide firing stance: right foot back, left foot forward, a heavy overshoot.
      const e = 1 - Math.exp(-tt * 4.5) * Math.cos(tt * 6.5), ch = sm(tt / 0.85);
      b.py -= 0.44 * e; b.pp += 0.06 * e;
      fR.z += 0.55 * sm(tt / 0.4); fR.y += 0.42 * bump(tt / 0.4);
      fL.z -= 0.42 * sm((tt - 0.25) / 0.4); fL.y += 0.36 * bump((tt - 0.25) / 0.4);
      headP -= 0.06 * bump(tt / 0.6);
      coreGlow = 1 + 0.9 * ch; headGlow = 1 + 0.8 * ch; gunGlow = 1 + 2.6 * ch;
      barrel = -0.16 * ch;
      mastX += 0.14 * Math.exp(-tt * 2.5) * Math.sin(tt * 9);
      banX += 0.3 * Math.exp(-tt * 1.8) * Math.sin(tt * 6);
      break;
    }
    case S.ATTACK: {
      b.py -= 0.44; b.pp += 0.06; fR.z += 0.55; fL.z -= 0.42;
      coreGlow = 1.55; headGlow = 1.6; gunGlow = 2.2;
      break;
    }
    case S.SPECIAL: {
      // Wall kick: weight onto the left leg, coil the right one up and back, snap it through, plant.
      const T = tt % 1.75, coil = sm(T / 0.6), hit = sm((T - 0.62) / 0.15), back = sm((T - 1.1) / 0.6);
      kickGlow = 1 + 2.4 * w0(coil, back);
      const w = coil * (1 - back), live = 1 - back;
      b.px -= 0.36 * w; b.py -= 0.16 * w; b.pr += 0.07 * w;
      b.pp += (-0.1 * coil + 0.34 * hit) * live;
      fR.z += mix(0.8 * coil, -2.3, hit) * live;
      fR.y += mix(1.25 * coil, 1.6, hit) * live + 0.4 * bump((T - 1.1) / 0.6);
      fR.p += mix(-0.65 * coil, 1.0, hit) * live;
      if (T > 0.77) {
        const q = T - 0.77, ring = Math.exp(-q * 7) * Math.sin(q * 28);
        b.pz += 0.13 * ring; headP += 0.07 * ring; mastX += 0.25 * ring;
      }
      coreGlow = 1 + 0.7 * hit * live;
      banX += 0.6 * hit * live - 0.3 * coil * (1 - hit);
      break;
    }
    case S.STAGGER: {
      const e = Math.exp(-tt * 2.4);
      b.pp += 0.22 * e * Math.cos(tt * 6); b.pr += 0.11 * e * Math.sin(tt * 8 + seed);
      b.pz += 0.38 * e * sm(tt / 0.15); b.py -= 0.25 * e;
      fR.z += 0.6 * bump(tt / 1.3); fR.y += 0.38 * bump(tt / 0.38);
      headP += 0.26 * e; headR += 0.14 * e * Math.sin(tt * 11);
      mastX += 0.28 * e * Math.sin(tt * 10); banX += 0.4 * e * Math.sin(tt * 7);
      if (tt < 0.6) glow = 0.55 + 0.45 * Math.abs(Math.sin(tt * 26));
      break;
    }
    case S.JUMP: {
      const e = sm(tt / 0.25);
      fR.y += 0.9 * e; fL.y += 0.68 * e; fR.z += 0.2 * e; fL.z += 0.5 * e;
      fR.p -= 0.45 * e; fL.p -= 0.6 * e; b.pp -= 0.1 * e; banX -= 0.7 * e;
      break;
    }
    case S.CLIMB: {
      const w = t * 4.2 + seed, sn = Math.sin(w);
      fR.y += 0.15 + 1.2 * Math.max(0, sn); fL.y += 0.15 + 1.2 * Math.max(0, -sn);
      fR.z -= 0.75 + 0.2 * Math.cos(w); fL.z -= 0.75 - 0.2 * Math.cos(w);
      fR.p += 0.2; fL.p += 0.2;
      b.pp += 0.2; b.py -= 0.16 + 0.08 * Math.cos(2 * w); b.pr += 0.07 * sn;
      break;
    }
    case S.DYING: {
      const jolt = bump(tt / 0.38), q = A.clamp01((tt - 0.3) / 0.88), e = q * q;
      const s3 = tt - 1.18, ring = s3 > 0 ? Math.exp(-s3 * 4.2) * Math.abs(Math.sin(s3 * 8.5)) : 0;
      if (lostR && lostL) {
        // Already down: it only rolls over and slumps.
        fall = 1;
        b.py = -2.76 + 0.26 * jolt - 0.1 * e;
        b.pp = -0.1 - 0.16 * e; b.pr = 0.2 + 0.1 * e; b.pz = 0.15;
        headP = mix(headP + 0.14 + 0.3 * jolt, -0.12, e);
        headR = mix(-0.12, -0.3, e);
      } else {
        fall = e; fallR = SPRAWL; fallL = FOLD;
        b.py = mix(0.14 * jolt, -2.62, e) + 0.24 * ring;
        b.pp = 0.22 * jolt - 0.4 * e + 0.06 * ring;
        b.pr = -0.28 * e;
        headP = mix(headP + 0.32 * jolt, -0.16, e);
        headR = -0.14 * e;
      }
      headYaw = mix(headYaw, -0.5, e);
      gunP = mix(gunP + 0.25 * jolt, -0.2, e);
      const flicker = tt < 1.25 ? 0.6 + 0.4 * Math.sin(tt * 38 + 3 * Math.sin(tt * 11)) : 1;
      glow = mix(1, 0.07, sm((tt - 0.25) / 1.15)) * flicker;
      coreGlow = 1 + 2.2 * bump(tt / 0.55);
      mastX += 0.35 * ring + 0.22 * jolt; mastZ -= 0.3 * e;
      banX = mix(banX, -1.0, e); banZ = mix(banZ, 0.3, e);
      break;
    }
    default: break;
  }

  if (st !== S.DYING) {
    const r = A.recoil(u, 15);
    if (r > 0.001) {
      barrel += 0.46 * r; gunP += 0.065 * r; headP += 0.04 * r;
      headYaw += 0.025 * r * Math.sin(seed + u.shotTime * 40);
      b.pz += 0.11 * r; b.pp += 0.035 * r;
      mastX += 0.16 * r * Math.cos(u.shotTime * 32); banX -= 0.18 * r;
    }
    const fl = A.flinch(u);
    if (fl > 0.001) { headP += 0.07 * fl; headR += 0.05 * fl * Math.sin(u.hitTime * 30); b.py -= 0.05 * fl; }
  }

  p.rot(I.pelvis, b.pp, 0, b.pr);
  p.move(I.pelvis, b.px, b.py, b.pz);
  p.rot(I.head, headP - b.pp, headYaw, headR - b.pr * 0.8);
  p.rot(I.gun, gunP, 0, 0);
  p.move(I.barrel, 0, 0, barrel);
  p.rot(I.mast, mastX, 0, mastZ);
  p.rot(I.banner, banX - b.pp, 0, banZ - b.pr);

  if (st !== S.DYING && u.shotTime >= 0 && u.shotTime < 0.075) {
    p.scale(I.flash, 0.7 + 0.65 * (1 - u.shotTime / 0.075));
    p.rot(I.flash, 0, 0, seed * 3);
  } else p.hide(I.flash);

  leg(p, I.thighR, 1, b, fR, fall, fallR);
  leg(p, I.thighL, -1, b, fL, fall, fallL);
  if (lostR) { p.hide(I.kneeR); p.glow(I.thighR, 0.15); p.glow(I.shinR, 0.25 + 0.25 * Math.max(0, Math.sin(t * 13 + seed))); }
  if (lostL) { p.hide(I.kneeL); p.glow(I.thighL, 0.15); p.glow(I.shinL, 0.25 + 0.25 * Math.max(0, Math.sin(t * 11 + seed))); }

  if (glow !== 1) p.glowAll(glow);
  p.glow(I.core, coreGlow);
  p.scale(I.core, 1 + 0.035 * Math.sin(t * 3.1 + seed) + 0.05 * (coreGlow - 1));
  if (headGlow !== 1) p.glow(I.head, headGlow);
  if (gunGlow !== 1) p.glow(I.gun, gunGlow);
  if (kickGlow !== 1) { p.glow(I.shinR, kickGlow); p.glow(I.kneeR, kickGlow * 0.7); }
}

/** Sparks from shot-out knee joints. */
function frame(u, dt, ctx) {
  if (!ctx?.fx?.sparks || !ctx.partPoint || u.dist > 140 || u.state === K.anim.STATE.DYING) return;
  const d = u.data;
  if (u.lost('kneeR') && (d.sparkR = (d.sparkR ?? 0) - dt) <= 0) {
    d.sparkR = 0.3 + Math.random() * 1.1;
    const at = ctx.partPoint(I.shinR, KNEE);
    if (at) ctx.fx.sparks(at[0], at[1], at[2], 7, { speed: 4 });
  }
  if (u.lost('kneeL') && (d.sparkL = (d.sparkL ?? 0) - dt) <= 0) {
    d.sparkL = 0.3 + Math.random() * 1.1;
    const at = ctx.partPoint(I.shinL, [-KNEE[0], KNEE[1], KNEE[2]]);
    if (at) ctx.fx.sparks(at[0], at[1], at[2], 7, { speed: 4 });
  }
  // The gun's mount on the head, where it was torn off.
  if (u.lost('gun') && (d.sparkG = (d.sparkG ?? 0) - dt) <= 0) {
    d.sparkG = 0.4 + Math.random() * 1.2;
    const at = ctx.partPoint(I.head, [0.98, 5.0, -0.2]);
    if (at) ctx.fx.sparks(at[0], at[1], at[2], 6, { speed: 4 });
  }
}

/** Optional one-shot effects a behavior may ask for: 'kick' at the striking foot, 'fall' under the belly. */
function custom(name, args, ctx) {
  if (!ctx?.fx || !ctx.partPoint) return;
  const at = name === 'kick' ? ctx.partPoint(I.footR, [0.88, 0.2, -0.55]) : name === 'fall' ? ctx.partPoint(I.pelvis, [0, 3.4, 0]) : null;
  if (!at) return;
  ctx.fx.sparks?.(at[0], at[1], at[2], name === 'kick' ? 18 : 26, { speed: 7 });
  ctx.fx.shards?.(at[0], at[1], at[2], 10, 0.25);
  ctx.fx.shakeAt?.(at[0], at[1], at[2], name === 'kick' ? 16 : 26);
}

export default { id: 'stilt', build, pose, frame, custom };
