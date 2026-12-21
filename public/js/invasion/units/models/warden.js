// WARDEN: shield bearer of the Iron Choir. A heavy ceramic knight behind a bent gothic door shield,
// a bell-mouthed scatter gun in the right hand and the burning core caged in a reactor on its back.
import { kit as K } from '../kit.js';
import { bendLeg, sagittalLeg, walkFoot } from '../rig.js';

const PI = Math.PI;
const A = K.anim, S = A.STATE;
const clampv = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
/** Small flat Latin cross / lamp strip: 12 triangles a bar, for details that never fill the screen. */
const cross = (geo, size, o) => {
  const t = size * 0.2, d = o.d, m = o.mat ?? 'brass', ry = o.rot ? o.rot[1] : 0;
  const [x, y, z] = o.at;
  return [geo.box(t, size, d, { mat: m, bevel: 0, rot: o.rot, at: [x, y, z] }),
    geo.box(size * 0.64, t, d * 1.05, { mat: m, bevel: 0, rot: o.rot, at: [x - Math.sin(o.rot ? o.rot[2] || 0 : 0) * size * 0.16 * Math.cos(ry), y + size * 0.16, z] })];
};
const lamp = (geo, w, h, o) => geo.box(w, h, o.d, { mat: 'amber', bevel: 0, at: o.at });

// ---- shield outline ------------------------------------------------------------------------------
const HW = 0.545, Y0 = 0.17, APEX = 2.135, RA = 1.02;
const SPRING = APEX - Math.sqrt(RA * RA - (RA - HW) ** 2);
const ZF = -0.612, SAG = 0.095;
const bendZ = x => ZF + SAG * (x / HW) ** 2;
const bendYaw = x => -Math.atan(2 * SAG * x / (HW * HW));
const tri = v => Math.abs((v - Math.floor(v)) * 2 - 1) * 2 - 1;
// the shield breaks along this jagged line
const jag = x => 1.215 + 0.065 * tri(x * 2.7 + 0.2) + x * 0.13;
const pointed = (cx, hw, spring, r) => x => {
  const a = Math.min(Math.abs(x - cx), hw) + r - hw;
  return spring + Math.sqrt(Math.max(0, r * r - a * a));
};
const archTop = (x, d) => {
  const a = Math.abs(x) + RA - HW, r = RA - d;
  return SPRING + Math.sqrt(Math.max(0, r * r - a * a));
};

/** A closed slab that follows the shield's bend, between lo(x) and hi(x), from z offset z0 to z1. */
function bent(THREE, mat, x0, x1, lo, hi, z0, z1, n = 20) {
  const face = [], fn = [], index = [], wall = [];
  const cols = [];
  for (let i = 0; i <= n; i++) {
    const x = x0 + (x1 - x0) * i / n, a = lo(x), b = Math.max(a, hi(x));
    cols.push([x, a, b, bendZ(x) + z0, bendZ(x) + z1]);
  }
  for (const [x, a, b, zf] of cols) {
    const d = 2 * SAG * x / (HW * HW), l = Math.hypot(d, 1);
    face.push(x, a, zf, x, b, zf);
    fn.push(d / l, 0, -1 / l, d / l, 0, -1 / l);
  }
  const off = (n + 1) * 2;
  for (const [x, a, b, , zb] of cols) {
    const d = 2 * SAG * x / (HW * HW), l = Math.hypot(d, 1);
    face.push(x, a, zb, x, b, zb);
    fn.push(-d / l, 0, 1 / l, -d / l, 0, 1 / l);
  }
  const quad = (p, q, r, s) => wall.push(...p, ...q, ...r, ...r, ...q, ...s);
  for (let i = 0; i < n; i++) {
    const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
    index.push(a, b, c, c, b, d, off + a, off + c, off + b, off + c, off + d, off + b);
    const [xa, la, ha, fa, ba] = cols[i], [xb, lb, hb, fb, bb] = cols[i + 1];
    quad([xa, ha, fa], [xa, ha, ba], [xb, hb, fb], [xb, hb, bb]);
    quad([xa, la, fa], [xb, lb, fb], [xa, la, ba], [xb, lb, bb]);
  }
  {
    const [x, a, b, f, k] = cols[0];
    quad([x, a, f], [x, a, k], [x, b, f], [x, b, k]);
    const [X, c, d, F, B] = cols[n];
    quad([X, c, F], [X, d, F], [X, c, B], [X, d, B]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(face, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(fn, 3));
  g.setIndex(index);
  g.userData.mat = mat;
  const w = new THREE.BufferGeometry();
  w.setAttribute('position', new THREE.Float32BufferAttribute(wall, 3));
  w.computeVertexNormals();
  w.userData.mat = mat;
  return [g, w];
}

/** A round trim bead running over the bent shield face through 2D points. */
function bead(THREE, mat, pts, r, zOff, seg) {
  const curve = new THREE.CatmullRomCurve3(pts.map(([x, y]) => new THREE.Vector3(x, y, bendZ(x) + zOff)), false, 'centripetal');
  const g = new THREE.TubeGeometry(curve, seg, r, 4, false);
  g.userData.mat = mat;
  return g;
}

function shieldParts(kit) {
  const { geo, THREE } = kit;
  const top = [], low = [];
  const d = 0.05, hwI = HW - d;
  // steel back and ceramic face, split along the break line
  top.push(bent(THREE, 'steel', -HW, HW, x => jag(x), x => archTop(x, 0), 0.03, 0.082, 16));
  top.push(bent(THREE, 'ceramic', -hwI, hwI, x => jag(x), x => archTop(x, d), -0.004, 0.04, 16));
  low.push(bent(THREE, 'steel', -HW, HW, () => Y0, x => jag(x), 0.03, 0.082, 16));
  low.push(bent(THREE, 'ceramic', -hwI, hwI, () => Y0 + d, x => jag(x), -0.004, 0.04, 16));

  // brass rim
  const e = HW - 0.024, left = [], right = [];
  left.push([-e, jag(-e)], [-e, (jag(-e) + SPRING) / 2]);
  for (let i = 0; i <= 7; i++) { const x = -e + (e - 0.004) * i / 7; left.push([x, archTop(x, 0.024)]); }
  right.push(...left.map(([x, y]) => [-x, y]).reverse());
  right[right.length - 1] = [e, jag(e)];
  top.push(bead(THREE, 'brass', left, 0.024, 0.012, 11), bead(THREE, 'brass', right, 0.024, 0.012, 11));
  top.push(cross(geo, 0.15, { at: [0, 2.15, bendZ(0) + 0.035], d: 0.035 }));
  low.push(bead(THREE, 'brass', [[e, jag(e)], [e, 0.7], [e, Y0 + 0.06], [e - 0.04, Y0 + 0.025], [0.2, Y0 + 0.024],
    [-0.2, Y0 + 0.024], [-e + 0.04, Y0 + 0.025], [-e, Y0 + 0.06], [-e, 0.7], [-e, jag(-e)]], 0.024, 0.012, 22));

  // gothic window: dark glass, two burning lancets, a rose above them
  const win = pointed(0, 0.32, 1.5, 0.6);
  top.push(bent(THREE, 'dark', -0.33, 0.33, () => 1.385, win, -0.016, 0.0, 10));
  for (const cx of [-0.152, 0.152]) {
    top.push(bent(THREE, 'amber', cx - 0.082, cx + 0.082, () => 1.425, pointed(cx, 0.082, 1.6, 0.17), -0.026, -0.012, 6));
    top.push(bent(THREE, 'shade', cx - 0.012, cx + 0.012, () => 1.425, () => 1.72, -0.034, -0.02, 1));
  }
  top.push(bent(THREE, 'ceramic', -0.04, 0.04, () => 1.385, () => 1.76, -0.04, -0.01, 2));
  top.push(bent(THREE, 'ceramic', -0.33, 0.33, () => 1.385, () => 1.425, -0.036, -0.01, 4));
  const wpts = [];
  for (let i = 0; i <= 12; i++) { const x = -0.33 + 0.66 * i / 12; wpts.push([x, win(x) + 0.008]); }
  top.push(bead(THREE, 'brass', [[-0.33, 1.385], ...wpts, [0.33, 1.385]], 0.022, -0.02, 15));
  top.push(geo.torus(0.084, 0.018, { axis: 'z', seg: 12, tubeSeg: 3, at: [0, 1.845, bendZ(0) - 0.026] }));
  top.push(geo.cyl(0.074, 0.02, { mat: 'amber', axis: 'z', seg: 12, at: [0, 1.845, bendZ(0) - 0.02] }));
  top.push(geo.box(0.155, 0.017, 0.02, { mat: 'brass', bevel: 0, at: [0, 1.845, bendZ(0) - 0.036] }));
  top.push(geo.box(0.017, 0.155, 0.02, { mat: 'brass', bevel: 0, at: [0, 1.845, bendZ(0) - 0.036] }));

  // lower door: raised bone panel with a trefoil head, brass cross, kick plate and ground spikes
  low.push(bent(THREE, 'shade', -0.4, 0.4, () => 0.33, x => 1.03 + 0.085 * Math.abs(Math.sin((x + 0.4) * PI / 0.2667)), -0.03, 0.0, 15));
  low.push(geo.cross(0.56, { at: [0, 0.69, bendZ(0) - 0.045], d: 0.04 }));
  low.push(geo.torus(0.105, 0.014, { axis: 'z', seg: 12, tubeSeg: 3, at: [0, 0.78, bendZ(0) - 0.04] }));
  low.push(bent(THREE, 'steel', -0.48, 0.48, () => 0.215, () => 0.305, -0.022, 0.0, 6));
  for (const x of [-0.34, 0.34]) {
    low.push(geo.cone(0.042, 0.17, { mat: 'steel', seg: 6, rot: [PI, 0, 0], at: [x, 0.105, bendZ(x) + 0.04] }));
    low.push(geo.box(0.03, 0.66, 0.025, { mat: 'brass', bevel: 0, rot: [0, bendYaw(x * 1.33), 0], at: [x * 1.36, 0.68, bendZ(x * 1.36) - 0.012] }));
  }
  // rivets
  const rivet = (list, x, y) => list.push(geo.sphere(0.02, { seg: [5, 2], theta: [0, PI / 2], rot: [-PI / 2, bendYaw(x), 0], at: [x, y, bendZ(x) - 0.004] }));
  for (const x of [-0.445, 0.445]) { rivet(top, x, 1.42); rivet(top, x, 1.6); rivet(low, x, 0.45); rivet(low, x, 0.92); }
  rivet(top, -0.3, 1.79); rivet(top, 0.3, 1.79);

  // back: braces and the grip the left fist holds
  top.push(bent(THREE, 'dark', -0.42, 0.42, () => 1.52, () => 1.59, 0.08, 0.108, 4));
  low.push(bent(THREE, 'dark', -0.46, 0.46, () => 0.56, () => 0.63, 0.08, 0.108, 4));
  low.push(bent(THREE, 'dark', -0.48, 0.48, () => 0.98, () => 1.04, 0.08, 0.108, 4));
  low.push(geo.cyl(0.026, 0.23, { mat: 'dark', seg: 8, at: [-0.415, 1.075, -0.355] }));
  for (const y of [0.975, 1.175]) low.push(geo.tube([-0.415, y, -0.35], [-0.415, y, bendZ(-0.415) + 0.07], 0.022, { seg: 6 }));
  return { top, low };
}

// ---- body ----------------------------------------------------------------------------------------

function armUpper(kit) {
  const { geo } = kit;
  return [
    geo.sphere(0.105, { mat: 'dark', at: [0.36, 1.58, 0], seg: [8, 5] }),
    geo.sphere(0.168, { mat: 'ceramic', theta: [0, PI * 0.56], seg: [14, 5], scale: [0.98, 0.95, 1.16], rot: [0, 0, -0.42], at: [0.395, 1.625, 0] }),
    geo.torus(0.163, 0.015, { seg: 12, tubeSeg: 3, scale: [0.98, 1, 1.16], rot: [0, 0, -0.42], at: [0.402, 1.596, 0] }),
    geo.sphere(0.158, { mat: 'shade', theta: [PI * 0.33, PI * 0.33], seg: [13, 3], scale: [1.02, 1.05, 1.14], rot: [0, 0, -0.5], at: [0.415, 1.545, 0] }),
    cross(geo, 0.13, { rot: [0, PI / 2, -0.15], at: [0.562, 1.625, 0], d: 0.022 }),
    geo.limb([0.38, 1.54, 0], [0.43, 1.3, 0], 0.062, { seg: 6 }),
    geo.lathe([[0.07, -0.11], [0.094, -0.07], [0.102, 0.01], [0.09, 0.08], [0.07, 0.1]], { seg: 10, rot: [0, 0, 0.19], at: [0.418, 1.405, 0] }),
  ];
}

function armFore(kit, droop) {
  const { geo } = kit;
  const dy = -Math.sin(droop), dz = -Math.cos(droop);
  const at = m => [0.43, 1.28 + dy * m, dz * m];
  return [
    geo.cyl(0.066, 0.19, { mat: 'brass', axis: 'x', seg: 12, bevel: 0.015, at: [0.43, 1.28, 0] }),
    geo.sphere(0.082, { mat: 'ceramic', seg: [8, 5], scale: [0.9, 1, 0.75], at: [0.433, 1.28, 0.055] }),
    geo.limb(at(0.03), at(0.3), 0.054, { seg: 6 }),
    geo.lathe([[0.068, 0], [0.098, 0.05], [0.104, 0.13], [0.09, 0.21], [0.066, 0.25]], { seg: 10, rot: [-PI / 2 - droop, 0, 0], at: at(0.035) }),
    geo.torus(0.074, 0.013, { axis: 'z', seg: 10, tubeSeg: 3, rot: [-droop, 0, 0], at: at(0.285) }),
    geo.box(0.105, 0.125, 0.125, { mat: 'dark', bevel: 0.035, rot: [-droop, 0, 0], at: at(0.345) }),
    geo.box(0.115, 0.05, 0.085, { mat: 'brass', bevel: 0, rot: [-droop, 0, 0], at: [at(0.355)[0], at(0.355)[1] + 0.062, at(0.355)[2]] }),
  ];
}

function scatterGun(kit) {
  const { geo } = kit;
  const x = 0.43, y = 1.35, out = [
    geo.box(0.088, 0.125, 0.22, { mat: 'dark', bevel: 0, at: [x, y - 0.035, -0.2] }),
    geo.box(0.12, 0.145, 0.34, { mat: 'steel', bevel: 0.035, at: [x, y, -0.45] }),
    geo.box(0.132, 0.062, 0.28, { bevel: 0.026, at: [x, y + 0.087, -0.47] }),
    geo.cyl(0.112, 0.125, { mat: 'brass', axis: 'x', seg: 12, bevel: 0.022, at: [x, y - 0.125, -0.51] }),
    geo.cyl(0.045, 0.15, { mat: 'dark', axis: 'x', seg: 10, at: [x, y - 0.125, -0.51] }),
    geo.torus(0.084, 0.02, { axis: 'z', seg: 10, tubeSeg: 3, at: [x, y + 0.008, -0.66] }),
    geo.torus(0.078, 0.016, { axis: 'z', seg: 10, tubeSeg: 3, at: [x, y + 0.008, -0.77] }),
    geo.lathe([[0.062, 0], [0.072, 0.04], [0.082, 0.1], [0.108, 0.16], [0.142, 0.21], [0.128, 0.215], [0.092, 0.15]], { mat: 'brass', seg: 14, rot: [-PI / 2, 0, 0], at: [x, y + 0.008, -0.8] }),
    geo.cyl(0.1, 0.02, { mat: 'amber', axis: 'z', seg: 14, at: [x, y + 0.008, -0.955] }),
    lamp(geo, 0.03, 0.022, { at: [x, y + 0.128, -0.5], d: 0.2 }),
    lamp(geo, 0.14, 0.026, { at: [x, y + 0.01, -0.45], d: 0.22 }),
  ];
  for (const [bx, by] of [[-0.038, 0.035], [0.038, 0.035], [0, -0.032]]) {
    out.push(geo.cyl(0.036, 0.27, { mat: 'dark', axis: 'z', seg: 8, at: [x + bx, y + by, -0.74] }));
  }
  return out;
}

function headGeo(kit) {
  const { geo } = kit;
  const z = -0.02;
  return [
    geo.lathe([[0.105, 1.74], [0.142, 1.75], [0.156, 1.79], [0.165, 1.86], [0.16, 1.935], [0.132, 2.005], [0.075, 2.05], [0.001, 2.062]], { seg: 16, scale: [0.94, 1, 1.1], at: [0, 0, z] }),
    geo.arch(0.112, 0.225, 0.05, { mat: 'amber', point: 0.9, bevel: 0.008, at: [0, 1.782, z - 0.192] }),
    geo.arch(0.185, 0.3, 0.05, { mat: 'brass', frame: 0.024, point: 0.8, bevel: 0.006, at: [0, 1.75, z - 0.19] }),
    geo.box(0.016, 0.21, 0.02, { mat: 'dark', bevel: 0, at: [0, 1.885, z - 0.22] }),
    geo.box(0.108, 0.016, 0.02, { mat: 'dark', bevel: 0, at: [0, 1.905, z - 0.22] }),
    geo.torus(0.175, 0.022, { axis: 'x', arc: PI * 0.92, seg: 11, tubeSeg: 4, scale: [1, 0.98, 1.1], at: [0, 1.905, z] }),
    geo.cone(0.03, 0.085, { seg: 6, at: [0, 2.105, z] }),
    geo.cyl(0.05, 0.322, { mat: 'brass', axis: 'x', seg: 10, bevel: 0.012, at: [0, 1.865, z + 0.02] }),
    geo.cyl(0.022, 0.332, { mat: 'amber', axis: 'x', seg: 8, at: [0, 1.865, z + 0.02] }),
  ];
}

function bodyGeo(kit) {
  const { geo } = kit;
  const out = [
    geo.lathe([[0.001, 0.87], [0.15, 0.885], [0.205, 0.96], [0.218, 1.04], [0.19, 1.08]], { mat: 'steel', seg: 12, scale: [1, 1, 0.8] }),
    geo.torus(0.217, 0.03, { seg: 16, tubeSeg: 4, scale: [1, 1, 0.8], at: [0, 1.05, 0] }),
    geo.cyl(0.062, 0.05, { mat: 'brass', axis: 'z', seg: 12, bevel: 0.012, at: [0, 1.05, -0.2] }),
    geo.cyl(0.038, 0.062, { mat: 'amber', axis: 'z', seg: 10, at: [0, 1.05, -0.2] }),
    geo.lathe([[0.15, 1.06], [0.172, 1.1], [0.156, 1.13], [0.178, 1.17], [0.162, 1.2], [0.186, 1.245], [0.175, 1.27]], { mat: 'dark', seg: 10, scale: [1, 1, 0.8] }),
    geo.lathe([[0.17, 1.22], [0.25, 1.29], [0.293, 1.42], [0.305, 1.55], [0.268, 1.66], [0.15, 1.73], [0.07, 1.755]], { mat: 'steel', seg: 14, scale: [1.06, 1, 0.72] }),
    // layered breastplate
    geo.plate(0.6, 0.31, 0.055, { bend: 1.6, rot: [-0.08, 0, 0], at: [0, 1.53, -0.222] }),
    geo.plate(0.5, 0.15, 0.05, { bend: 1.6, mat: 'shade', rot: [0.1, 0, 0], at: [0, 1.318, -0.208] }),
    cross(geo, 0.21, { at: [0, 1.535, -0.262], d: 0.026 }),
    lamp(geo, 0.026, 0.12, { at: [-0.175, 1.51, -0.22], d: 0.05 }),
    lamp(geo, 0.026, 0.12, { at: [0.175, 1.51, -0.22], d: 0.05 }),
    // gorget
    geo.lathe([[0.15, 1.665], [0.25, 1.675], [0.262, 1.722], [0.2, 1.778], [0.132, 1.77]], { seg: 14, scale: [1, 1, 0.84] }),
    geo.torus(0.2, 0.016, { seg: 14, tubeSeg: 3, scale: [1, 1, 0.84], at: [0, 1.773, 0] }),
    geo.cyl(0.082, 0.14, { mat: 'dark', seg: 10, at: [0, 1.79, -0.01] }),
    // back plates either side of the reactor
    geo.plate(0.22, 0.42, 0.045, { bend: 0.9, rot: [0, PI - 0.72, 0], at: [-0.255, 1.46, 0.15] }),
    geo.plate(0.22, 0.42, 0.045, { bend: 0.9, rot: [0, PI + 0.72, 0], at: [0.255, 1.46, 0.15] }),
    // reactor housing and the caged core
    geo.cyl(0.215, 0.19, { mat: 'ceramic', axis: 'z', seg: 16, bevel: 0.05, at: [0, 1.375, 0.255] }),
    geo.torus(0.176, 0.026, { axis: 'z', seg: 16, tubeSeg: 4, scale: [1, 1.1, 1], at: [0, 1.375, 0.352] }),
    geo.cyl(0.162, 0.03, { mat: 'dark', axis: 'z', seg: 14, scale: [1, 1.1, 1], at: [0, 1.375, 0.347] }),
    geo.sphere(0.145, { mat: 'core', seg: [14, 8], scale: [1, 1.14, 0.62], at: [0, 1.375, 0.377] }),
    geo.torus(0.154, 0.0125, { axis: 'x', arc: PI, seg: 9, tubeSeg: 3, scale: [1, 0.64, 1.12], rot: [PI / 2, 0, 0], at: [0, 1.375, 0.37] }),
    geo.torus(0.148, 0.012, { axis: 'y', arc: PI, seg: 9, tubeSeg: 3, scale: [1, 1, 0.66], at: [0, 1.375, 0.372] }),
  ];
  // organ pipes over the shoulders
  for (const s of [-1, 1]) {
    for (const [x, h, z] of [[0.205, 0.5, 0.265], [0.272, 0.37, 0.225]]) {
      out.push(geo.cyl(0.031, h, { mat: 'brass', seg: 8, at: [s * x, 1.45 + h / 2, z] }),
        geo.cone(0.041, 0.075, { seg: 8, at: [s * x, 1.45 + h + 0.03, z] }),
        geo.cyl(0.04, 0.024, { seg: 8, mat: 'amber', at: [s * x, 1.45 + h - 0.045, z] }));
    }
  }
  return out;
}

function tabardGeo(kit) {
  const { geo } = kit;
  return [
    geo.plate(0.25, 0.46, 0.028, { bend: 0.7, mat: 'shade', at: [0, 0.79, -0.215] }),
    geo.cone(0.125, 0.14, { mat: 'shade', seg: 4, scale: [1.42, 1, 0.16], rot: [PI, 0, 0], at: [0, 0.492, -0.208] }),
    geo.plate(0.26, 0.035, 0.038, { bend: 0.7, mat: 'brass', at: [0, 0.585, -0.217] }),
    cross(geo, 0.22, { at: [0, 0.81, -0.242], d: 0.024 }),
  ];
}

function capeGeo(kit) {
  const { THREE } = kit;
  const h = 0.8, top = 1.13;
  const g = new THREE.BoxGeometry(0.52, h, 0.016, 10, 4, 1);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const t = 0.5 - y / h, u = x / 0.26;
    if (t > 0.99) y += 0.075 * Math.abs(Math.sin(x * 11.5 + 0.6));
    x *= 1 + 0.38 * t;
    z += 0.205 - 0.11 * u * u + 0.13 * t + Math.sin(u * 7.5) * 0.028 * t;
    p.setXYZ(i, x, top - h / 2 + y, z);
  }
  g.computeVertexNormals();
  g.userData.mat = 'cloth';
  return g;
}

function legGeo(kit) {
  const { geo } = kit;
  return {
    thigh: [
      geo.sphere(0.09, { seg: [8, 5], at: [0.155, 0.965, 0] }),
      geo.limb([0.155, 0.95, 0], [0.172, 0.55, -0.01], 0.07, { seg: 6 }),
      geo.lathe([[0.08, -0.175], [0.108, -0.11], [0.125, 0.01], [0.122, 0.12], [0.098, 0.175], [0.075, 0.185]], { seg: 10, scale: [1, 1, 1.12], rot: [0.04, 0, 0.04], at: [0.172, 0.745, -0.03] }),
      geo.plate(0.19, 0.2, 0.03, { bend: 1.2, mat: 'shade', rot: [0, -PI / 2, 0.06], at: [0.292, 0.83, -0.01] }),
    ],
    shin: [
      geo.cyl(0.066, 0.19, { mat: 'brass', axis: 'x', seg: 12, bevel: 0.014, at: [0.175, 0.53, -0.01] }),
      geo.sphere(0.096, { mat: 'ceramic', seg: [10, 6], scale: [1, 1.25, 0.72], at: [0.175, 0.545, -0.105] }),
      geo.cone(0.035, 0.09, { seg: 6, axis: 'z', rot: [PI, 0, 0], at: [0.175, 0.555, -0.195] }),
      geo.limb([0.175, 0.5, -0.005], [0.178, 0.15, 0.01], 0.058, { seg: 6 }),
      geo.lathe([[0.11, 0.115], [0.135, 0.13], [0.12, 0.165], [0.1, 0.225], [0.114, 0.32], [0.108, 0.405], [0.08, 0.465]], { seg: 10, scale: [1, 1, 1.15], at: [0.177, 0, -0.025] }),
      lamp(geo, 0.028, 0.14, { at: [0.177, 0.33, -0.152], d: 0.04 }),
    ],
    foot: [
      geo.sphere(0.064, { seg: [8, 4], at: [0.179, 0.135, 0.01] }),
      geo.box(0.195, 0.125, 0.34, { bevel: 0.052, at: [0.18, 0.08, -0.07] }),
      geo.box(0.205, 0.045, 0.37, { mat: 'steel', bevel: 0, at: [0.18, 0.022, -0.07] }),
      geo.box(0.2, 0.03, 0.055, { mat: 'brass', bevel: 0, rot: [0.35, 0, 0], at: [0.18, 0.125, -0.175] }),
    ],
  };
}

// ---- pose helpers --------------------------------------------------------------------------------

const LEG = 0.86, STRIDE = 1.5;
const bend = drop => Math.acos(clampv(1 - drop / LEG, -1, 1));
const LEG_R = sagittalLeg([0.155, 0.965, 0], [0.175, 0.53, -0.01], [0.179, 0.135, 0.01]);

/** The stance angles of one leg plus a step { z, y } of the walk: the foot goes where the step puts it. */
function stepLeg(p, thigh, shin, foot, th, kn, dz, dy, flat, spread) {
  let up = th, low = kn, sum = th + kn;
  if (dz || dy) {
    const a = LEG_R.r1 + th, b = a + LEG_R.r2 - LEG_R.r1 + kn;
    const s = bendLeg(LEG_R, -LEG_R.l1 * Math.cos(a) - LEG_R.l2 * Math.cos(b) + dy, -LEG_R.l1 * Math.sin(a) - LEG_R.l2 * Math.sin(b) + dz);
    up = s.upper; low = s.lower; sum = s.sum;
  }
  p.rot(thigh, up, 0, spread);
  p.rot(shin, low, 0, 0);
  // The toe hangs while the foot is in the air.
  p.rot(foot, -sum * flat - 0.2 * (1 - flat) - dy * 2.2, 0, -spread);
}
/** Offset that rotates the shield by `ang` around x while its foot (y 0.12, z -0.52) stays put. */
function footFall(ang) {
  const vy = 0.12 - 1.15, vz = -0.52 + 0.52, c = Math.cos(ang), s = Math.sin(ang);
  return [vy - (vy * c - vz * s), vz - (vy * s + vz * c)];
}

export default {
  id: 'warden',
  motion: { legs: [{ upper: 'thighR', lower: 'shinR', foot: 'footR' }, { upper: 'thighL', lower: 'shinL', foot: 'footL' }], torso: null },
  build(kit) {
    const { merge, mirror } = kit;
    const shield = shieldParts(kit);
    const leg = legGeo(kit);
    const upper = merge(armUpper(kit));
    const thigh = merge(leg.thigh), shin = merge(leg.shin), foot = merge(leg.foot);
    const parts = [
      { name: 'body', parent: -1, pivot: [0, 1.0, 0], geometry: merge(bodyGeo(kit)), shadow: true },
      { name: 'head', parent: 0, pivot: [0, 1.76, 0], geometry: merge(headGeo(kit)), shadow: false },
      { name: 'armR', parent: 0, pivot: [0.36, 1.58, 0], geometry: upper.clone(), shadow: false },
      { name: 'foreR', parent: 2, pivot: [0.43, 1.28, 0], geometry: merge([armFore(kit, 0), scatterGun(kit)]), shadow: true },
      { name: 'armL', parent: 0, pivot: [-0.36, 1.58, 0], geometry: mirror(upper), shadow: false },
      { name: 'foreL', parent: 4, pivot: [-0.43, 1.28, 0], geometry: mirror(merge(armFore(kit, 0.46))), shadow: false },
      { name: 'shield', parent: -1, pivot: [0, 1.15, -0.52], geometry: merge(shield.top), shadow: true },
      { name: 'shieldLow', parent: 6, pivot: [0, 0.75, -0.52], geometry: merge(shield.low), shadow: true },
      { name: 'thighR', parent: -1, pivot: [0.155, 0.965, 0], geometry: thigh.clone(), shadow: true },
      { name: 'shinR', parent: 8, pivot: [0.175, 0.53, -0.01], geometry: shin.clone(), shadow: true },
      { name: 'footR', parent: 9, pivot: [0.179, 0.135, 0.01], geometry: foot.clone(), shadow: false },
      { name: 'thighL', parent: -1, pivot: [-0.155, 0.965, 0], geometry: mirror(thigh), shadow: true },
      { name: 'shinL', parent: 11, pivot: [-0.175, 0.53, -0.01], geometry: mirror(shin), shadow: true },
      { name: 'footL', parent: 12, pivot: [-0.179, 0.135, 0.01], geometry: mirror(foot), shadow: false },
      { name: 'tabard', parent: 0, pivot: [0, 1.02, -0.21], geometry: merge(tabardGeo(kit)), shadow: false },
      { name: 'cape', parent: 0, pivot: [0, 1.13, 0.2], geometry: merge([capeGeo(kit)]), shadow: false },
    ];
    return { parts };
  },

  pose(p, u, t) {
    const state = u.state, st = u.stateTime, d = u.data, seed = u.seed * 6.283;
    // The door leaves with its part bit: the view throws 'shield' (and 'shieldLow') off as debris.
    const broken = u.lost('shield');
    if (state === S.SPECIAL || (broken && state === S.ATTACK)) d.charged = true;
    if (state === S.SPECIAL) d.ranAt = t;
    const g = A.gait(u, STRIDE), go = g.go;
    const k = g.k, s = g.s, c = g.c, idle = 1 - k;
    const breath = Math.sin(t * 1.6 + seed);
    const aimYaw = clampv(u.aimYaw, -1.1, 1.1), aimPitch = clampv(u.aimPitch, -0.7, 0.8);
    const flinch = A.flinch(u);
    const step2 = Math.cos(g.ph * 2);

    // base: heavy walk hunched behind the shield, or standing with the shield planted
    let twist = aimYaw * 0.2;
    let lean = -0.05 - 0.13 * k + breath * 0.012 * idle;
    let roll = c * 0.05 * k;
    let hx = c * 0.04 * k, hy = step2 * 0.022 * k + breath * 0.006 * idle, hz = 0;
    let drop = 0.022 + 0.07 * k, spread = 0.035;
    let thR = 0, thL = 0, knR = 0, knL = 0;
    // Short heavy steps, each foot stamped down flat.
    let walk = go, f = walkFoot(g.ph / (2 * PI), STRIDE, 0.5, 0.08 + 0.09 * k);
    const stepRz = f.z, stepRy = f.y;
    f = walkFoot(g.ph / (2 * PI) + 0.5, STRIDE, 0.5, 0.08 + 0.09 * k);
    const stepLz = f.z, stepLy = f.y;
    let flat = 1, extraBend = 1;
    let aRx = -0.06 - s * 0.14 * k + breath * 0.015, aRy = 0, aRz = 0.25, fRx = -0.94, armRz = 0;
    let aLx, aLy = 0, aLz, fLx, aLdx = 0, aLdy = 0;
    if (broken) { aLx = 0.05 + s * 0.5 * k - breath * 0.015; aLz = -0.13; fLx = -0.82 + 0.25 * k; }
    else { aLx = 0.03 + breath * 0.008; aLz = 0; fLx = 0; }
    let headX = -0.02 + aimPitch * 0.45 + breath * 0.01, headY = (aimYaw - twist) * 0.6, headZ = 0;
    let shX = -0.055 * k, shY = twist * 0.75, shZ = -c * 0.035 * k;
    let sx = hx * 0.7, sy = (hy - drop) * 0.85 + 0.015, sz = 0;
    if (state === S.IDLE) {
      const settle = A.smooth(st / 0.6);
      sy -= 0.1 * settle; aLdy = -0.07 * settle; shX -= 0.03 * settle;
      headY += 0.5 * Math.sin(t * 0.43 + seed) * settle;
      headX += 0.05 * Math.sin(t * 0.71 + seed * 2) * settle;
      if (d.ranAt !== undefined && t - d.ranAt < 2.2) {
        // winded after the charge: doubled over and heaving
        const tired = settle * (1 - A.smooth((t - d.ranAt - 1.5) / 0.7)), heave = Math.sin(t * 5.2);
        lean -= (0.34 + 0.06 * heave) * tired;
        drop += (0.1 + 0.025 * heave) * tired;
        headX -= 0.25 * tired;
        aRx += 0.3 * tired; aLx += 0.3 * tired; aLz -= 0.12 * tired;
      }
    }
    let tabX = 0.04 + Math.max(0, -stepRz, -stepLz) * go * 0.9 - lean;
    let capeX = -0.05 - 0.1 * k - 0.04 * Math.sin(t * 2.1 + seed) - 0.07 * Math.abs(s) * k;
    let glowBody = 1, glowGun = 1, glowHead = 1, glowShield = 1, glowAll = 1;

    switch (state) {
      case S.WINDUP: {
        if (broken && !d.charged) {
          // the first windup without a door is the charge: it drops low and paws the ground
          const w = A.smooth(st / 0.55), paw = A.bump((st - 0.3) / 0.55);
          drop += 0.2 * w;
          lean -= 0.4 * w;
          hz += 0.05 * w;
          twist *= 1 - 0.6 * w;
          headX += 0.38 * w;
          aRx = A.lerp(aRx, -0.35, w); aRz = A.lerp(aRz, 0.42, w); fRx = A.lerp(fRx, -0.55, w);
          aLx = A.lerp(aLx, -0.5, w); aLz = -0.42 * w; fLx = A.lerp(fLx, -0.45, w);
          thL += 0.28 * w; thR -= 0.3 * w + 0.3 * paw; knR -= 0.55 * paw;
          spread += 0.06 * w;
          capeX -= 0.2 * w - 0.08 * w * Math.sin(t * 14 + seed);
          glowBody = 1 + w * (1 + 0.5 * Math.sin(t * 13));
          glowHead = 1 + 1.4 * w;
          break;
        }
        const antic = A.bump(st / 0.2), w = A.smooth((st - 0.1) / 0.4);
        aRx = A.lerp(aRx, 1.85 + aimPitch * 0.7, w) - 0.3 * antic;
        fRx = A.lerp(fRx, -1.8 + aimPitch * 0.3, w) + 0.2 * antic;
        twist = A.lerp(twist, aimYaw * 0.35 + 0.1, w);
        aRy = (aimYaw - twist) * 0.9 * w;
        aRz = A.lerp(aRz, 0.02, w);
        // Braced behind the door, then the aim point is locked: it digs in and holds its breath.
        const lock = A.smooth((st - 0.42) / 0.12);
        drop += 0.055 * w + 0.07 * antic + 0.045 * lock;
        lean -= 0.06 * w + 0.07 * lock;
        thL += 0.26 * w; thR -= 0.3 * w;
        headX -= 0.06 * w; headZ -= 0.12 * w; headY -= twist * 0.4 * w;
        if (!broken) {
          sx -= 0.2 * w; sy -= 0.25 * w + 0.04 * antic; shZ += 0.14 * w; shX -= 0.06 * w; shY += 0.06 * w;
          aLdx = -0.04 * w; aLdy = -0.17 * w; fLx = -0.16 * w;
        }
        glowGun = 1 + 2.2 * w * (0.8 + 0.2 * Math.sin(t * 26));
        glowHead = 1 + 0.8 * w;
        break;
      }
      case S.ATTACK: {
        const w = 1 - A.smooth((st - 0.5) / 0.42);
        const kick = Math.exp(-st * 4.6) * A.smooth(st / 0.035);
        aRx = A.lerp(aRx, 1.85 + aimPitch * 0.7, w) + 0.42 * kick;
        fRx = A.lerp(fRx, -1.8 + aimPitch * 0.3, w) + 0.29 * kick;
        twist = A.lerp(twist, aimYaw * 0.35 + 0.1, w) - 0.34 * kick;
        aRy = (aimYaw - twist) * 0.9 * w;
        aRz = A.lerp(aRz, 0.02, w);
        armRz = 0.13 * kick;
        drop += 0.1 * w + 0.05 * kick;
        lean += -0.13 * w + 0.36 * kick;
        hz += 0.13 * kick;
        thL += 0.26 * w - 0.1 * kick; thR -= 0.3 * w + 0.12 * kick;
        headX += -0.06 * w + 0.16 * kick; headZ -= 0.12 * w;
        if (!broken) {
          sx -= 0.2 * w; sy -= 0.25 * w; shZ += 0.14 * w + 0.07 * kick; shX += -0.06 * w + 0.13 * kick; sz += 0.08 * kick;
          aLdx = -0.04 * w; aLdy = -0.17 * w; fLx = -0.16 * w;
        }
        glowGun = 1 + 6 * Math.exp(-st * 8);
        capeX -= 0.3 * kick;
        break;
      }
      case S.STAGGER: {
        const b = Math.exp(-st * 2.1) * A.smooth(st / 0.07), shake = Math.sin(st * 14) * b;
        lean += 0.55 * b;
        twist += -0.38 * b + shake * 0.09;
        roll += -0.1 * b;
        headX += 0.4 * b; headY += shake * 0.3;
        aLx += 0.95 * b; aLz += -0.85 * b; fLx += 0.55 * b;
        aRx += -0.2 * b; aRz += 0.55 * b;
        drop += 0.13 * b; hz += 0.1 * b;
        thR -= 0.38 * b; thL += 0.18 * b;
        tabX += 0.5 * b;
        capeX += 0.25 * b;
        glowBody = 1 + b * (1.1 + 0.9 * Math.sin(st * 31));
        glowHead = 1 - 0.6 * b * (0.5 + 0.5 * Math.sin(st * 23));
        break;
      }
      case S.SPECIAL: {
        const i = A.smooth(st / 0.28);
        walk = 0;
        const ph = u.speed > 0.6 ? g.ph : t * 8.6 + seed;
        const ss = Math.sin(ph), cc = Math.cos(ph);
        lean = A.lerp(lean, -0.5 + 0.04 * Math.cos(ph * 2), i);
        twist = aimYaw * 0.4 + ss * 0.13 * i;
        roll = cc * 0.06 * i;
        drop = A.lerp(drop, 0.1, i);
        hy = (0.045 * Math.cos(ph * 2) + 0.02) * i; hx = cc * 0.03 * i;
        thR = (ss * 0.82 + 0.2) * i; thL = (-ss * 0.82 + 0.2) * i;
        knR = -(0.3 + Math.max(0, cc) * 1.25) * i; knL = -(0.3 + Math.max(0, -cc) * 1.25) * i;
        flat = 1 - 0.6 * i;
        aRx = A.lerp(aRx, 0.72 + aimPitch * 0.6 + 0.12 * ss, i);
        fRx = A.lerp(fRx, -0.25, i);
        aRz = 0.17; aRy = (aimYaw - twist) * 0.6 * i;
        aLx = (0.25 - ss * 0.95) * i; aLz = -0.2; fLx = A.lerp(fLx, -0.1, i);
        headX = 0.38 * i + aimPitch * 0.4; headY = (aimYaw - twist) * 0.6;
        capeX = A.lerp(capeX, -1.05 + 0.16 * Math.sin(t * 11 + seed), i);
        tabX = A.lerp(tabX, 0.75 + 0.22 * Math.abs(ss), i);
        glowBody = 1 + i * (0.6 + 0.25 * Math.sin(t * 9));
        glowHead = 1 + 0.9 * i;
        break;
      }
      case S.SPECIAL2: {
        // The server's blow lands at 0.48 s: the door is hauled back for it, then the whole frame goes in behind.
        const hit = A.smooth((st - 0.38) / 0.11) * (1 - A.smooth((st - 0.6) / 0.33)), pull = A.smooth(st / 0.3) * (1 - A.smooth((st - 0.38) / 0.08));
        lean += 0.2 * pull - 0.34 * hit;
        twist += 0.34 * pull - 0.4 * hit;
        drop += 0.13 * pull + 0.09 * hit;
        hz += 0.13 * pull - 0.24 * hit;
        thL += 0.6 * hit + 0.1 * pull; thR -= 0.45 * hit + 0.2 * pull;
        if (broken) { aLx += -0.6 * pull + 1.5 * hit; fLx += 0.7 * hit; }
        else { sz += 0.2 * pull - 0.46 * hit; sy += 0.09 * hit; shX += 0.16 * pull - 0.24 * hit; shY += 0.22 * pull - 0.12 * hit; aLx += -0.25 * pull + 0.75 * hit; fLx += -0.6 * hit; }
        capeX -= 0.35 * hit;
        glowShield = 1 + 1.6 * hit;
        break;
      }
      case S.JUMP: {
        const i = A.smooth(st / 0.22);
        lean = -0.24 * i; drop = 0; walk = 0;
        thR = 0.9 * i; thL = 0.55 * i; knR = -1.35 * i; knL = -1.05 * i;
        flat = 0.4;
        sy += 0.1 * i; shX = -0.14 * i; aLdy = 0.07 * i;
        aRx += 0.45 * i; aRz += 0.2 * i;
        if (broken) { aLx = 0.7 * i; aLz = -0.55 * i; }
        capeX = -0.75 * i; tabX = 0.8 * i;
        break;
      }
      case S.CLIMB: {
        const cy = Math.sin(t * 5.6 + seed);
        walk = 0; lean = -0.1; drop = 0.03; twist = cy * 0.12;
        aRx = 2.55 + cy * 0.4; aRz = 0.2; fRx = -0.45 - cy * 0.25;
        aLx = 2.55 - cy * 0.4; aLz = -0.2; fLx = 0.35 + cy * 0.25; aLdx = 0; aLdy = 0;
        thR = 0.72 + cy * 0.42; thL = 0.72 - cy * 0.42; knR = -1.25 - cy * 0.25; knL = -1.25 + cy * 0.25;
        flat = 0.5; headX = 0.38;
        sx = -0.6; sy = 0.12 + cy * 0.04; sz = 0.45; shX = 0.06; shY = 1.35; shZ = 0.12;
        tabX = 0.55; capeX = -0.3;
        break;
      }
      case S.DYING: {
        const buckle = A.smooth(st / 0.4);
        const f0 = A.clamp01((st - 0.33) / 0.62), fall = f0 * f0 * (1.6 - 0.6 * f0);
        const settle = A.bump((st - 0.95) / 0.3) * 0.07;
        extraBend = 0; walk = 0;
        drop = A.lerp(drop, 0.43, buckle) + 0.24 * fall;
        hz = -0.06 * buckle - 0.12 * fall; hy = settle * 0.5; hx = 0;
        lean = A.lerp(lean, -0.28, buckle) * (1 - fall) - 1.34 * fall + settle;
        twist = twist * (1 - buckle) + 0.28 * fall; roll = 0.14 * fall;
        thR = A.lerp(thR, 0.62, buckle) * (1 - fall) - 0.72 * fall; thL = A.lerp(thL, 0.5, buckle) * (1 - fall) - 0.55 * fall;
        knR = A.lerp(knR, -2.0, buckle) * (1 - fall) - 0.86 * fall; knL = A.lerp(knL, -1.85, buckle) * (1 - fall) - 1.0 * fall;
        flat = 1 - buckle;
        aRx = A.lerp(aRx, -0.15, buckle) * (1 - fall) + 1.78 * fall; aRz = A.lerp(aRz, 0.55, fall); fRx = A.lerp(fRx, -0.42, fall);
        aLx = aLx * (1 - fall) + 1.62 * fall; aLz = -0.85 * fall; fLx = fLx * (1 - fall) - 0.2 * fall; aLdx = 0; aLdy = 0;
        headX = -0.55 * buckle * (1 - fall) + 0.5 * fall; headY = 0.85 * fall; headZ = 0.25 * fall;
        const ft = A.clamp01((st - 0.08) / 0.7), ang = -1.49 * ft * ft + A.bump((st - 0.78) / 0.28) * 0.07;
        const off = footFall(ang);
        shX = ang; shY = -0.12 * ft; shZ = 0.1 * ft; sx = -0.12 * ft; sy = off[0] - 0.02 * ft; sz = off[1] - 0.12 * ft;
        tabX = 0.5 * buckle - lean * 0.2; capeX = 0.42 * fall;
        glowAll = (1 - 0.92 * A.clamp01(st / 1.25)) * (st < 1.0 ? 0.72 + 0.28 * Math.sin(st * 37 + seed) : 1);
        break;
      }
      default: break;
    }

    lean += flinch * 0.08;
    if (!broken) { shX += flinch * 0.06; glowShield += flinch * 0.8; }

    const by = hy - drop;
    p.rot('body', lean, twist, roll);
    p.move('body', hx, by, hz);
    p.rot('head', headX, clampv(headY, -1, 1), headZ);
    p.rot('armR', aRx, aRy, aRz);
    p.move('armR', 0, 0, armRz);
    p.rot('foreR', fRx, 0, 0);
    p.rot('armL', aLx, aLy, aLz);
    p.move('armL', aLdx, aLdy, 0);
    p.rot('foreL', fLx, 0, 0);

    const b = bend(drop) * extraBend;
    const tR = thR + b, tL = thL + b, kR = knR - 2 * b, kL = knL - 2 * b;
    p.move('thighR', hx, by, hz);
    p.move('thighL', hx, by, hz);
    stepLeg(p, 'thighR', 'shinR', 'footR', tR, kR, stepRz * walk, stepRy * walk, flat, spread);
    stepLeg(p, 'thighL', 'shinL', 'footL', tL, kL, stepLz * walk, stepLy * walk, flat, -spread);
    p.rot('tabard', tabX, 0, 0);
    p.rot('cape', capeX, 0, roll * 0.6);

    if (broken) p.hide('shield');
    else {
      p.rot('shield', shX, shY, shZ);
      p.move('shield', sx, sy, sz);
      p.glow('shield', glowShield * (0.92 + 0.08 * Math.sin(t * 2.3 + seed)));
    }

    if (glowAll !== 1) p.glowAll(glowAll);
    else {
      p.glow('body', glowBody * (u.hp < 0.35 ? 1.15 + 0.35 * Math.sin(t * 8 + seed) : 1));
      p.glow('foreR', glowGun);
      p.glow('head', glowHead);
    }
  },

  custom(name, args, ctx) {
    if (name !== 'shieldBreak' && name !== 'break') return;
    const at = ctx?.partPoint?.('body', [0, 1.2, -0.55]);
    if (!at) return;
    ctx.fx.sparks(at[0], at[1], at[2], 22, { speed: 8, size: 1.1, life: 0.5 });
    ctx.fx.shards(at[0], at[1], at[2], 16, 0.11);
  },

  frame(u, dt, ctx) {
    const d = u.data;
    if (u.hp < 0.35 && u.dist < 70 && u.state !== S.DYING) {
      d.smoke = (d.smoke || 0) - dt;
      if (d.smoke <= 0) {
        d.smoke = 0.3 + u.seed * 0.2;
        const at = ctx.partPoint('body', [0, 1.55, 0.42]);
        if (at) ctx.fx.emit('smoke', at, { count: 1, scale: 0.35 });
      }
    }
  },
};
