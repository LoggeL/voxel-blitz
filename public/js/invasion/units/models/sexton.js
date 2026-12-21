// SEXTON: hunched 2.8 m breaker. Ceramic-domed shoulders, gothic hood sunk between them, two fluted
// drill arms, burning core caged on its back. Legs are solved with two-bone IK so the feet plant.
import { kit as K } from '../kit.js';
import { bendLeg, clamp, frac, mix, sagittalLeg, walkFoot } from '../rig.js';

const THREE = K.THREE;

// Right-side rest joints (the left side is the X mirror).
const SHOULDER = [0.8, 2.16, -0.06];
const ELBOW = [1.12, 1.57, -0.1];
const HIP = [0.42, 1.17, 0.04], KNEE = [0.5, 0.66, -0.17], ANKLE = [0.55, 0.24, 0.04];

const AXIS_R = new THREE.Vector3(0.15, -0.74, -0.66).normalize();
const AXIS_L = new THREE.Vector3(-AXIS_R.x, AXIS_R.y, AXIS_R.z);
const DRILL_BASE = 0.7;   // elbow -> drill pivot along the axis
const DRILL_TIP = 1.8;
const along = (axis, d, side) => [ELBOW[0] * side + axis.x * d, ELBOW[1] + axis.y * d, ELBOW[2] + axis.z * d];
const TIP = { R: along(AXIS_R, DRILL_TIP, 1), L: along(AXIS_L, DRILL_TIP, -1) };
const STUMP = { R: along(AXIS_R, DRILL_BASE + 0.12, 1), L: along(AXIS_L, DRILL_BASE + 0.12, -1) };
const SOCKET = { R: [0.9, 2.14, -0.06], L: [-0.9, 2.14, -0.06] };

/** Thick dome cap (closed shell), rim at y 0, apex at y h. */
function cap(geo, r, h, t, o) {
  const pts = [], n = o.rings ?? 5;
  for (let i = 0; i <= 2; i++) { const a = i / 2 * Math.PI / 2; pts.push([Math.sin(a) * (r - t), Math.cos(a) * (h - t)]); }
  for (let i = n; i >= 0; i--) { const a = i / n * Math.PI / 2; pts.push([Math.sin(a) * r, Math.cos(a) * h]); }
  return geo.lathe(pts, { seg: 16, ...o });
}

/** Unbevelled block for trim too small to show a bevel (12 triangles). */
const bar = (geo, w, h, d, o) => geo.box(w, h, d, { bevel: 0, ...o });
const amberBar = (geo, w, h, d, o) => bar(geo, w, h, d, { mat: 'amber', ...o });
function cross(geo, merge, size, o) {
  const t = size * 0.2, d = o.d ?? size * 0.12;
  const g = merge([bar(geo, t, size, d, { mat: 'brass' }), bar(geo, size * 0.64, t, d, { mat: 'brass', at: [0, size * 0.16, 0] })]);
  if (o.rot) g.applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(o.rot[0], o.rot[1], o.rot[2], 'YXZ')));
  if (o.at) g.translate(o.at[0], o.at[1], o.at[2]);
  return g;
}

/** Drill head pointing down -Y in the elbow frame: stacked machined tiers with three helical cutting edges. */
function drillCone(geo, merge) {
  const top = -0.79, len = DRILL_TIP - 0.1 + top, R = 0.39, tiers = 5;
  const radius = k => R * Math.pow(1 - k, 0.86) + 0.04;
  // Profile bottom (tip) to top; doubled points give hard edges between the tiers.
  const pts = [[0, top - len]];
  for (let i = tiers - 1; i >= 0; i--) {
    const k0 = (i + 1) / tiers, k1 = i / tiers, mid = k0 + (k1 - k0) * 0.78;
    const a = [radius(k0) * 0.9, top - k0 * len], b = [radius(mid) * 1.06, top - mid * len], c = [radius(k1) * 0.88, top - k1 * len];
    pts.push(a, a, b, b, c, c);
  }
  pts.push([0, top]);
  const body = geo.lathe(pts, { mat: 'steel', seg: 15, tint: 1 });
  const pos = body.getAttribute('position'), col = body.getAttribute('color');
  for (let i = 0; i < pos.count; i++) {
    const ring = i % pts.length, step = (ring - 1) % 6;
    const c = ring === 0 || step < 0 ? 2.6 : step < 3 ? 2.3 : 0.62;
    col.setXYZ(i, col.getX(i) * c, col.getY(i) * c, col.getZ(i) * c);
  }
  // The doubled rings make zero-area bands; drop them.
  const index = body.index.array, keep = [];
  for (let i = 0; i < index.length; i += 3) {
    const ra = index[i] % pts.length, rb = index[i + 1] % pts.length, rc = index[i + 2] % pts.length;
    const lo = Math.min(ra, rb, rc), hi = Math.max(ra, rb, rc);
    if (pts[lo] !== pts[hi]) keep.push(index[i], index[i + 1], index[i + 2]);
  }
  body.setIndex(keep);
  const out = [body];
  const n = 16;
  for (let f = 0; f < 3; f++) {
    const g = new THREE.BufferGeometry(), v = [], idx = [];
    for (let j = 0; j <= n; j++) {
      const k = j / n * 0.93, phi = f * Math.PI * 2 / 3 + k * 3.4;
      const w = 0.085 * (1 - k * 0.7), r = radius(k) * 0.9, h = 0.105 * (1 - k * 0.65);
      const y = top - k * len, c = Math.cos(phi), s = Math.sin(phi);
      v.push(s * r, y + w, c * r, s * (r + h), y, c * (r + h), s * (r + h), y, c * (r + h), s * r, y - w, c * r);
      if (j < n) {
        const o = j * 4;
        idx.push(o, o + 1, o + 4, o + 1, o + 5, o + 4, o + 2, o + 3, o + 6, o + 3, o + 7, o + 6);
      }
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    g.userData.mat = 'steel';
    const edge = merge([g]);
    const ec = edge.getAttribute('color'), es = edge.getAttribute('surf');
    for (let i = 0; i < ec.count; i++) {
      ec.setXYZ(i, 0.42, 0.43, 0.45);
      es.setXYZW(i, 0.26, 0.75, 0, 0);
    }
    out.push(edge);
  }
  return merge(out);
}

/** Forearm housing in the elbow frame (axis -Y); includes the torn mount hidden under the drill. */
function forearm(geo, merge) {
  const list = [
    geo.cyl(0.2, 0.44, { mat: 'brass', axis: 'x', seg: 10 }),
    geo.lathe([[0, -0.68], [0.33, -0.68], [0.365, -0.6], [0.35, -0.38], [0.3, -0.18], [0.2, -0.07], [0, -0.07]], { seg: 14 }),
    geo.torus(0.36, 0.038, { at: [0, -0.62, 0], seg: 14, tubeSeg: 3 }),
    geo.torus(0.315, 0.026, { at: [0, -0.22, 0], seg: 12, tubeSeg: 3 }),
    bar(geo, 0.28, 0.34, 0.2, { mat: 'steel', at: [0, -0.34, 0.38] }),
    geo.tube([0.13, -0.12, 0.42], [0.13, -0.62, 0.42], 0.04, { mat: 'brass', seg: 6 }),
    geo.tube([-0.13, -0.12, 0.42], [-0.13, -0.62, 0.42], 0.04, { mat: 'brass', seg: 6 }),
    // torn mount: visible only once the drill is gone
    geo.cyl(0.21, 0.16, { mat: 'dark', at: [0, -0.75, 0], seg: 8 }),
    geo.torus(0.17, 0.035, { mat: 'amber', at: [0, -0.82, 0], seg: 10, tubeSeg: 3 }),
    geo.cone(0.075, 0.26, { mat: 'steel', at: [0.1, -0.91, 0.04], rot: [Math.PI, 0, 0.35], seg: 5 }),
    geo.cone(0.06, 0.2, { mat: 'steel', at: [-0.11, -0.88, -0.07], rot: [Math.PI - 0.3, 0, -0.4], seg: 5 }),
    geo.cone(0.05, 0.17, { mat: 'dark', at: [0.0, -0.87, 0.13], rot: [Math.PI + 0.45, 0, 0], seg: 5 }),
  ];
  for (const [ry, w] of [[0, 0.4], [2.02, 0.34], [-2.02, 0.34]]) {
    list.push(geo.plate(w, 0.46, 0.075, { bend: 1.25, at: [-Math.sin(ry) * 0.39, -0.39, -Math.cos(ry) * 0.39], rot: [0, ry, 0] }));
  }
  for (let i = 0; i < 3; i++) {
    list.push(amberBar(geo, 0.19, 0.036, 0.04, { at: [0, -0.28 - i * 0.11, -0.435] }));
  }
  return merge(list);
}

function drill(geo, merge) {
  return merge([
    geo.cyl(0.42, 0.15, { mat: 'brass', at: [0, -0.74, 0], bevel: 0.04, seg: 14 }),
    bar(geo, 0.12, 0.13, 0.09, { mat: 'ceramic', at: [0, -0.74, 0.43] }),
    bar(geo, 0.12, 0.13, 0.09, { mat: 'ceramic', at: [0.37, -0.74, -0.215], rot: [0, 2.094, 0] }),
    bar(geo, 0.12, 0.13, 0.09, { mat: 'ceramic', at: [-0.37, -0.74, -0.215], rot: [0, -2.094, 0] }),
    drillCone(geo, merge),
    geo.cone(0.075, 0.22, { mat: 'brass', at: [0, -(DRILL_TIP - 0.05), 0], rot: [Math.PI, 0, 0], seg: 8 }),
  ]);
}

function onArm(g) {
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), AXIS_R));
  g.translate(ELBOW[0], ELBOW[1], ELBOW[2]);
  return g;
}

function upperArm(geo, merge) {
  return merge([
    cap(geo, 0.56, 0.5, 0.08, { scale: [1, 1, 1.14], rot: [0, 0, -0.5], at: [0.93, 2.19, -0.06] }),
    cap(geo, 0.49, 0.36, 0.065, { mat: 'shade', scale: [1, 1, 1.1], rot: [0, 0, -0.98], at: [1.07, 2.0, -0.06], rings: 4, seg: 14 }),
    geo.torus(0.545, 0.036, { scale: [1, 1, 1.14], rot: [0, 0, -0.5], at: [0.93, 2.19, -0.06], seg: 18, tubeSeg: 3 }),
    cross(geo, merge, 0.28, { rot: [-0.42, -0.2, -0.42], at: [1.03, 2.44, -0.6], d: 0.07 }),
    amberBar(geo, 0.2, 0.04, 0.05, { rot: [-0.25, -0.15, -0.45], at: [1.04, 2.3, -0.69] }),
    geo.sphere(0.25, { mat: 'dark', at: [0.84, 2.13, -0.06], seg: [10, 6] }),
    geo.limb([0.9, 2.06, -0.06], [1.11, 1.6, -0.1], 0.175, { seg: 8 }),
    geo.plate(0.42, 0.42, 0.075, { bend: 1.7, rot: [0, -Math.PI / 2, 0.42], at: [1.25, 1.84, -0.09] }),
    geo.tube([0.82, 1.98, 0.2], [1.06, 1.58, 0.12], 0.048, { mat: 'brass', seg: 6 }),
    geo.tube([0.82, 1.98, -0.3], [1.05, 1.62, -0.29], 0.04, { mat: 'brass', seg: 6 }),
  ]);
}

function legParts(geo, merge) {
  const thigh = merge([
    geo.cyl(0.23, 0.2, { mat: 'brass', axis: 'x', at: [0.52, 1.17, 0.04], seg: 10 }),
    geo.limb(HIP, KNEE, 0.15, { seg: 6 }),
    geo.limb([0.46, 1.03, -0.04], [0.49, 0.8, -0.14], 0.235, { mat: 'ceramic', r2: 0.2, seg: 10 }),
    geo.plate(0.38, 0.4, 0.07, { bend: 1.5, rot: [0.38, -0.1, 0], at: [0.48, 0.92, -0.33] }),
  ]);
  const shin = merge([
    geo.cyl(0.17, 0.4, { mat: 'dark', axis: 'x', at: KNEE, seg: 10 }),
    geo.cyl(0.11, 0.46, { mat: 'brass', axis: 'x', at: KNEE, seg: 8 }),
    cap(geo, 0.22, 0.16, 0.05, { scale: [1, 1, 1.25], rot: [-1.45, 0, 0], at: [0.5, 0.7, -0.34], rings: 3, seg: 10 }),
    geo.limb(KNEE, ANKLE, 0.125, { seg: 6 }),
    geo.lathe([[0, 0], [0.25, 0], [0.285, 0.07], [0.25, 0.22], [0.2, 0.38], [0.15, 0.43], [0, 0.43]], { scale: [1, 1, 1.18], rot: [-0.44, 0, 0.08], at: [0.548, 0.25, 0.01], seg: 12 }),
    geo.torus(0.275, 0.03, { scale: [1, 1, 1.18], rot: [-0.44, 0, 0.08], at: [0.546, 0.31, -0.02], seg: 12, tubeSeg: 3 }),
    amberBar(geo, 0.045, 0.17, 0.04, { rot: [-0.62, 0, 0], at: [0.54, 0.49, -0.375] }),
    geo.tube([0.52, 0.62, 0.05], [0.56, 0.3, 0.3], 0.045, { mat: 'brass', seg: 6 }),
  ]);
  const foot = merge([
    geo.sphere(0.155, { mat: 'dark', at: ANKLE, seg: [8, 6] }),
    geo.box(0.46, 0.14, 0.76, { mat: 'steel', at: [0.56, 0.07, -0.09], bevel: 0.055 }),
    cap(geo, 0.28, 0.24, 0.06, { scale: [0.96, 1, 1.35], rot: [-0.22, 0, 0], at: [0.56, 0.1, -0.2], rings: 3, seg: 12 }),
    geo.box(0.26, 0.21, 0.24, { at: [0.56, 0.17, 0.25], bevel: 0.08 }),
    geo.cone(0.06, 0.2, { axis: 'z', rot: [Math.PI, 0, 0], at: [0.43, 0.075, -0.54], seg: 5 }),
    geo.cone(0.065, 0.22, { axis: 'z', rot: [Math.PI, 0, 0], at: [0.57, 0.075, -0.58], seg: 5 }),
    geo.cone(0.06, 0.2, { axis: 'z', rot: [Math.PI, 0, 0], at: [0.71, 0.075, -0.54], seg: 5 }),
  ]);
  return { thigh, shin, foot };
}

// ---- animation ------------------------------------------------------------------------------------

const _q = new THREE.Quaternion(), _e = new THREE.Euler();
function spinPart(p, name, axis, angle) {
  _q.setFromAxisAngle(axis, angle);
  _e.setFromQuaternion(_q, 'YXZ');
  p.rot(name, _e.x, _e.y, _e.z);
}

const LEG = sagittalLeg(HIP, KNEE, ANKLE);
function leg(p, side, drop, z, lift, pitch) {
  // Heel up on a dropped toe, ankle up on a raised one: neither end of the foot sinks into the ground.
  lift = Math.max(lift, pitch < 0 ? 0.62 * Math.sin(-pitch) : 0.3 * Math.sin(pitch));
  const a = bendLeg(LEG, ANKLE[1] + lift - drop - HIP[1], ANKLE[2] + z - HIP[2]);
  p.rot(side === 'R' ? 'thighR' : 'thighL', a.upper, 0, 0);
  p.rot(side === 'R' ? 'shinR' : 'shinL', a.lower, 0, 0);
  p.rot(side === 'R' ? 'footR' : 'footL', pitch - a.sum, 0, 0);
}

const STRIDE = 2.05, DUTY = 0.56;

// Scratch pose, refilled per unit.
const P = {};
function reset() {
  P.drop = 0; P.sway = 0; P.fwd = 0; P.hipYaw = 0; P.hipRoll = 0;
  P.tx = 0; P.ty = 0; P.tz = 0; P.tdx = 0; P.tdy = 0;
  P.hx = 0; P.hy = 0; P.hz = 0;
  P.aRx = 0; P.aRy = 0; P.aRz = 0; P.aLx = 0; P.aLy = 0; P.aLz = 0;
  P.fR = 0; P.fL = 0; P.pumpR = 0; P.pumpL = 0;
  P.zR = 0; P.zL = 0; P.liftR = 0; P.liftL = 0; P.pitchR = 0; P.pitchL = 0;
  P.spin = 1.2; P.glow = 1; P.core = 1; P.head = 1;
}

/** One sideways swat: -1 cocked .. +1 swept through, with anticipation, whip and settle. */
function swat(time) {
  const A = K.anim, x = time % 1.7;
  if (x < 0.42) return -A.smooth(x / 0.42);
  if (x < 0.62) { const s = (x - 0.42) / 0.2; return -1 + 2.12 * s * s * (3 - 2 * s); }
  if (x < 1.0) return 1.12 - 0.12 * A.smooth((x - 0.62) / 0.3);
  return 1 - A.smooth((x - 1.0) / 0.7);
}

export default {
  id: 'sexton',
  motion: { legs: [{ upper: 'thighR', lower: 'shinR', foot: 'footR' }, { upper: 'thighL', lower: 'shinL', foot: 'footL' }], free: ['drillR', 'drillL'] },

  build(kit) {
    const { geo, merge, mirror } = kit;
    const PI = Math.PI;

    const pelvis = [
      geo.box(0.8, 0.34, 0.6, { mat: 'steel', at: [0, 1.19, 0.03], bevel: 0.13 }),
      geo.cyl(0.4, 0.34, { mat: 'dark', at: [0, 1.43, 0.03], seg: 12 }),
      geo.torus(0.405, 0.04, { mat: 'steel', at: [0, 1.47, 0.03], seg: 14, tubeSeg: 3 }),
      geo.torus(0.46, 0.045, { at: [0, 1.33, 0.02], scale: [1.04, 1, 0.84], seg: 16, tubeSeg: 3 }),
      geo.plate(0.5, 0.48, 0.075, { bend: 1.0, rot: [-0.14, 0, 0], at: [0, 1.09, -0.37] }),
      cross(geo, merge, 0.25, { rot: [-0.14, 0, 0], at: [0, 1.09, -0.425], d: 0.04 }),
      geo.plate(0.54, 0.34, 0.07, { bend: 0.9, rot: [0.15, PI, 0], at: [0, 1.15, 0.38] }),
      geo.plate(0.42, 0.36, 0.07, { bend: 1.1, mat: 'shade', rot: [-0.1, -1.15, 0], at: [0.43, 1.33, -0.24] }),
      geo.plate(0.42, 0.36, 0.07, { bend: 1.1, mat: 'shade', rot: [-0.1, 1.15, 0], at: [-0.43, 1.33, -0.24] }),
      bar(geo, 0.22, 0.4, 0.035, { mat: 'cloth', at: [0, 0.73, -0.395] }),
    ];

    const torso = [
      geo.sphere(0.63, { mat: 'steel', scale: [1.2, 0.88, 0.86], at: [0, 1.99, 0.0], seg: [12, 8] }),
      // breastplates, layered
      geo.plate(1.22, 0.62, 0.1, { bend: 1.75, rot: [0.1, 0, 0], at: [0, 1.93, -0.565] }),
      geo.plate(1.02, 0.25, 0.09, { bend: 1.55, mat: 'shade', rot: [-0.3, 0, 0], at: [0, 1.56, -0.53] }),
      geo.plate(1.08, 0.3, 0.1, { bend: 1.6, rot: [0.62, 0, 0], at: [0, 2.33, -0.45] }),
      geo.arch(0.36, 0.5, 0.09, { mat: 'brass', frame: 0.05, bevel: 0, point: 0.75, rot: [0.1, 0, 0], at: [0, 1.66, -0.655] }),
      geo.arch(0.28, 0.42, 0.07, { mat: 'dark', bevel: 0, point: 0.75, rot: [0.1, 0, 0], at: [0, 1.7, -0.645] }),
      amberBar(geo, 0.042, 0.29, 0.04, { rot: [0.1, 0, 0], at: [0, 1.91, -0.672] }),
      amberBar(geo, 0.04, 0.22, 0.04, { rot: [0.1, 0, 0], at: [-0.085, 1.86, -0.667] }),
      amberBar(geo, 0.04, 0.22, 0.04, { rot: [0.1, 0, 0], at: [0.085, 1.86, -0.667] }),
      amberBar(geo, 0.16, 0.04, 0.05, { rot: [0.1, -0.55, 0], at: [0.37, 1.78, -0.555] }),
      amberBar(geo, 0.16, 0.04, 0.05, { rot: [0.1, 0.55, 0], at: [-0.37, 1.78, -0.555] }),
      // the hunch
      cap(geo, 0.78, 0.6, 0.1, { scale: [1.02, 1, 0.86], rot: [0.5, 0, 0], at: [0, 2.19, 0.1], rings: 5, seg: 18 }),
      cap(geo, 0.73, 0.4, 0.08, { mat: 'shade', scale: [1.02, 1, 0.82], rot: [1.12, 0, 0], at: [0, 2.14, 0.33], rings: 4, seg: 14 }),
      geo.torus(0.77, 0.035, { scale: [1.02, 1, 0.86], rot: [0.5, 0, 0], at: [0, 2.19, 0.1], seg: 18, tubeSeg: 3 }),
      bar(geo, 0.11, 0.1, 0.52, { mat: 'brass', rot: [0.55, 0, 0], at: [0, 2.69, 0.4] }),
      // back: flank plates, core collar, stacks
      geo.plate(0.4, 0.68, 0.085, { bend: 1.1, rot: [0, PI - 0.62, 0], at: [0.54, 1.87, 0.43] }),
      geo.plate(0.4, 0.68, 0.085, { bend: 1.1, rot: [0, PI + 0.62, 0], at: [-0.54, 1.87, 0.43] }),
      geo.plate(0.74, 0.24, 0.085, { bend: 1.25, rot: [-0.25, PI, 0], at: [0, 1.47, 0.5] }),
      geo.cyl(0.35, 0.3, { mat: 'steel', axis: 'z', at: [0, 1.9, 0.48], seg: 14 }),
      geo.torus(0.33, 0.06, { axis: 'z', at: [0, 1.9, 0.64], seg: 16, tubeSeg: 4 }),
      geo.tube([0.4, 2.3, 0.48], [0.48, 2.82, 0.76], 0.075, { mat: 'brass', r2: 0.09, seg: 7 }),
      geo.tube([-0.4, 2.3, 0.48], [-0.48, 2.82, 0.76], 0.075, { mat: 'brass', r2: 0.09, seg: 7 }),
      geo.cyl(0.07, 0.03, { mat: 'amber', rot: [0.5, 0, -0.14], at: [0.482, 2.835, 0.768], seg: 6 }),
      geo.cyl(0.07, 0.03, { mat: 'amber', rot: [0.5, 0, 0.14], at: [-0.482, 2.835, 0.768], seg: 6 }),
      cross(geo, merge, 0.3, { rot: [-0.42, 0, 0], at: [0, 2.7, -0.2], d: 0.05 }),
    ];
    // shoulder sockets: buried under the arms until one is shot off
    for (const s of [1, -1]) {
      torso.push(
        geo.cyl(0.19, 0.26, { mat: 'dark', axis: 'x', at: [0.76 * s, 2.13, -0.06], seg: 8 }),
        geo.torus(0.135, 0.032, { mat: 'amber', axis: 'x', at: [0.9 * s, 2.13, -0.06], seg: 10, tubeSeg: 3 }),
      );
    }

    const head = [
      geo.cyl(0.18, 0.3, { mat: 'dark', rot: [-0.75, 0, 0], at: [0, 2.32, -0.4], seg: 8 }),
      geo.arch(0.52, 0.66, 0.44, { point: 0.78, bevel: 0.055, at: [0, 2.17, -0.53] }),
      geo.arch(0.45, 0.57, 0.07, { mat: 'brass', frame: 0.055, bevel: 0, point: 0.78, at: [0, 2.2, -0.76] }),
      geo.arch(0.35, 0.47, 0.06, { mat: 'amber', bevel: 0, point: 0.78, at: [0, 2.245, -0.755] }),
      bar(geo, 0.04, 0.47, 0.045, { mat: 'dark', at: [0, 2.47, -0.79] }),
      bar(geo, 0.34, 0.04, 0.045, { mat: 'dark', at: [0, 2.48, -0.79] }),
      geo.cone(0.065, 0.2, { at: [0, 2.9, -0.52], seg: 6 }),
      geo.plate(0.6, 0.14, 0.09, { bend: 1.7, mat: 'shade', rot: [-0.35, 0, 0], at: [0, 2.15, -0.73] }),
    ];

    const core = [
      geo.sphere(0.275, { mat: 'core', scale: [1, 1.08, 0.62], at: [0, 1.9, 0.655], seg: [14, 8] }),
      geo.tube([-0.31, 1.9, 0.83], [0.31, 1.9, 0.83], 0.022, { mat: 'brass', seg: 5 }),
      geo.tube([0, 1.59, 0.83], [0, 2.21, 0.83], 0.022, { mat: 'brass', seg: 5 }),
    ];

    const up = upperArm(geo, merge);
    const fore = onArm(forearm(geo, merge));
    const bit = onArm(drill(geo, merge));
    const { thigh, shin, foot } = legParts(geo, merge);
    const L = v => [-v[0], v[1], v[2]];
    return { parts: [
      { name: 'pelvis', parent: -1, pivot: [0, 1.2, 0.03], geometry: pelvis },
      { name: 'torso', parent: 0, pivot: [0, 1.42, 0.05], geometry: torso, shadow: true },
      { name: 'head', parent: 1, pivot: [0, 2.3, -0.38], geometry: head, shadow: false },
      { name: 'core', parent: 1, pivot: [0, 1.9, 0.65], geometry: core, shadow: false },
      { name: 'armR', parent: 1, pivot: SHOULDER, geometry: up.clone(), shadow: true },
      { name: 'foreR', parent: 4, pivot: ELBOW, geometry: fore.clone(), shadow: true },
      { name: 'drillR', parent: 5, pivot: along(AXIS_R, DRILL_BASE, 1), geometry: bit.clone(), shadow: true },
      { name: 'armL', parent: 1, pivot: L(SHOULDER), geometry: mirror(up), shadow: true },
      { name: 'foreL', parent: 7, pivot: L(ELBOW), geometry: mirror(fore), shadow: true },
      { name: 'drillL', parent: 8, pivot: along(AXIS_L, DRILL_BASE, -1), geometry: mirror(bit), shadow: true },
      { name: 'thighR', parent: 0, pivot: HIP, geometry: thigh.clone(), shadow: true },
      { name: 'shinR', parent: 10, pivot: KNEE, geometry: shin.clone(), shadow: true },
      { name: 'footR', parent: 11, pivot: ANKLE, geometry: foot.clone(), shadow: false },
      { name: 'thighL', parent: 0, pivot: L(HIP), geometry: mirror(thigh), shadow: true },
      { name: 'shinL', parent: 13, pivot: L(KNEE), geometry: mirror(shin), shadow: true },
      { name: 'footL', parent: 14, pivot: L(ANKLE), geometry: mirror(foot), shadow: false },
    ] };
  },

  pose(p, u, t) {
    const A = K.anim, S = A.STATE, d = u.data, st = u.stateTime;
    const g = A.gait(u, STRIDE), k = g.k, go = g.go;
    const tt = t + u.seed * 17;
    const goneR = u.lost('armR'), goneL = u.lost('armL');
    const bitR = goneR || u.lost('drillR'), bitL = goneL || u.lost('drillL');
    // Which side was hit last decides how a stagger reads.
    if (bitR !== d.bitR || bitL !== d.bitL) {
      if (bitR && !d.bitR) d.side = 1;
      else if (bitL && !d.bitL) d.side = -1;
      d.bitR = bitR; d.bitL = bitL;
    }
    const side = u.state === S.DYING ? A.fallSide(u) : d.side || (u.seed > 0.5 ? 1 : -1);
    reset();

    // Base: heavy breathing, weight shift, the head hunting for something to break.
    const breath = Math.sin(tt * 1.5);
    const still = 1 - k;
    P.tx = -0.02 + breath * 0.022;
    P.tdy = breath * 0.012;
    P.drop = 0.03 + still * (0.012 + breath * 0.012);
    P.sway = Math.sin(tt * 0.55) * 0.035 * still;
    P.hipRoll = Math.sin(tt * 0.55) * 0.018 * still;
    P.hx = Math.sin(tt * 0.9) * 0.05 * still;
    P.hy = (Math.sin(tt * 0.43) * 0.3 + Math.sin(tt * 1.13) * 0.12) * still;
    P.aRx = breath * 0.035; P.aLx = -breath * 0.028;
    P.aRz = 0.02 + breath * 0.015; P.aLz = -P.aRz;
    const rev = Math.pow(Math.max(0, Math.sin(tt * 0.7)), 12);
    P.spin = 1.2 + rev * 16 * still;
    P.fR = rev * 0.14;

    // Stomping walk.
    if (k > 0.001 && u.state !== S.DYING) {
      const c = frac(u.walk / STRIDE + u.seed);
      for (let n = 0; n < 2; n++) {
        // Hauled up high, then stamped down.
        const f = walkFoot(c + n * 0.5, STRIDE, DUTY, 0.2 + 0.16 * k), s = f.swing;
        const pitch = !s ? -0.28 * Math.pow(f.load, 4) : mix(-0.28, 0, s) + Math.sin(s * Math.PI) * -0.25 + Math.sin(s * s * Math.PI) * 0.4;
        if (n === 0) { P.zR = f.z * go; P.liftR = f.y * go; P.pitchR = pitch * go; }
        else { P.zL = f.z * go; P.liftL = f.y * go; P.pitchL = pitch * go; }
      }
      const half = frac(c * 2), impact = Math.exp(-half * 7) * (1 - Math.exp(-half * 40));
      const w = Math.sin((c - 0.03) * Math.PI * 2);
      P.drop += k * (0.11 + impact * 0.13 - Math.sin(half * Math.PI) * 0.045);
      P.sway += k * w * 0.085;
      P.hipRoll += k * w * -0.04;
      P.hipYaw = k * Math.cos(c * Math.PI * 2) * 0.1;
      P.tx += k * (-0.13 - impact * 0.12);
      P.ty = k * Math.cos(c * Math.PI * 2) * -0.19;
      P.tz = k * w * 0.075;
      P.hx += k * (0.08 + impact * 0.1);
      const swing = Math.cos(c * Math.PI * 2 - 0.35);
      P.aRx += k * (-swing * 0.36 + impact * -0.1);
      P.aLx += k * (swing * 0.36 + impact * -0.1);
      // Curl the elbows on the backswing so the bits clear the ground.
      P.fR += k * (0.34 + 0.6 * Math.max(0, swing) + 0.1 * Math.max(0, -swing));
      P.fL += k * (0.34 + 0.6 * Math.max(0, -swing) + 0.1 * Math.max(0, swing));
      P.spin += k * 1.5;
    }

    const aim = clamp(u.aimYaw, -0.9, 0.9), pitchAim = clamp(u.aimPitch, -0.7, 0.8);
    switch (u.state) {
      case S.WINDUP: {
        // It sinks first, then hauls both drills back and up and arches over them.
        const c = A.smooth((st - 0.08) / 0.5), sink = A.bump(st / 0.3), tremble = Math.sin(st * 47) * 0.02 * c;
        P.drop += 0.15 * c + 0.12 * sink;
        P.tx = mix(P.tx, 0.24, c) - 0.16 * sink + tremble * 0.5;
        P.fwd += 0.13 * c;
        P.ty = mix(P.ty, aim * 0.5, c);
        P.aRx = mix(P.aRx, -0.62, c) + tremble; P.aLx = mix(P.aLx, -0.62, c) - tremble;
        P.aRz += 0.22 * c; P.aLz -= 0.22 * c;
        P.fR = mix(P.fR, 1.3, c); P.fL = mix(P.fL, 1.3, c);
        P.zR = mix(P.zR, 0.28, c); P.zL = mix(P.zL, -0.24, c);
        P.hx = mix(P.hx, -0.12, c); P.hy = mix(P.hy, aim * 0.4, c);
        P.spin = 1.2 + 30 * c * c;
        P.glow = 1 + 0.9 * c; P.core = 1 + 0.5 * c; P.head = 1 + 1.2 * c;
        break;
      }
      case S.ATTACK: {
        const c = A.smooth(st / 0.22);
        const beat = tt * 8.5, pr = Math.sin(beat), pl = -pr;
        const sh = Math.sin(t * 53), sh2 = Math.sin(t * 61 + 1.3);
        P.drop += 0.15;
        // The first thrust goes in with the whole body behind it.
        const ram = Math.exp(-st * 4) * A.smooth(st / 0.12);
        P.tx = mix(0.24, -0.27, c) - 0.16 * ram + sh * 0.014;
        P.ty = aim * 0.55 + pr * 0.1;
        P.tz = sh2 * 0.02;
        P.tdx = sh2 * 0.014; P.tdy += sh * 0.014;
        P.hx = 0.16 + sh2 * 0.03; P.hy = aim * 0.4; P.hz = sh * 0.025;
        P.aRx = mix(-0.62, 0.72 + pitchAim * 0.6 + pr * 0.1, c);
        P.aLx = mix(-0.62, 0.72 + pitchAim * 0.6 + pl * 0.1, c);
        P.aRy = 0.16 * c + sh * 0.012; P.aLy = -0.16 * c + sh2 * 0.012;
        P.aRz = mix(0.22, 0.04, c); P.aLz = -P.aRz;
        P.fR = mix(1.3, 0.12 + pr * 0.12, c); P.fL = mix(1.3, 0.12 + pl * 0.12, c);
        P.pumpR = Math.max(0, pr) * -0.24 * c; P.pumpL = Math.max(0, pl) * -0.24 * c;
        P.zR = 0.36; P.zL = -0.32; P.liftR = P.liftL = 0; P.pitchR = P.pitchL = 0;
        P.fwd = 0.13 * (1 - c) - 0.09 * c - 0.14 * ram + pr * 0.02;
        P.spin = 34;
        P.glow = 1.7 + sh * 0.3; P.head = 1.8;
        break;
      }
      case S.SPECIAL:
      case S.SPECIAL2: {
        let s = u.state === S.SPECIAL ? 1 : -1;
        if (s === 1 && goneR && !goneL) s = -1; else if (s === -1 && goneL && !goneR) s = 1;
        const cyc = st % 1.7, v = swat(st), out = A.smooth(cyc / 0.3) * (1 - A.smooth((cyc - 1.15) / 0.5));
        const sweep = mix(-0.55, 1.95, (v + 1) / 2) * out;
        // Cocked far back, the blow drags the whole upper body and half a step after it.
        const whip = A.bump((cyc - 0.4) / 0.5);
        P.drop += 0.19 * out + 0.07 * whip;
        P.tx = mix(P.tx, -0.2, out) - 0.12 * whip;
        P.ty = v * 0.95 * s;
        P.fwd = -0.16 * whip; P.sway -= 0.1 * v * s * out;
        P.tz = -v * 0.12 * s;
        P.hy = -v * 0.3 * s; P.hx = 0.08;
        if (s > 0) {
          // Low enough that the bit crosses at a soldier's chest.
          P.aRz = 1.14 * out; P.aRy = sweep; P.aRx = -0.12 * out; P.fR = 0.26 * out;
          P.aLx = 0.35 * out + v * -0.35; P.aLz = -0.3 * out;
        } else {
          P.aLz = -1.14 * out; P.aLy = -sweep; P.aLx = -0.12 * out; P.fL = 0.26 * out;
          P.aRx = 0.35 * out + v * -0.35; P.aRz = 0.3 * out;
        }
        // Out of the windup the drills are still up; they come down as the arm swings out.
        const held = st < 0.35 ? 1 - A.smooth(st / 0.35) : 0;
        P.tx += 0.24 * held; P.aRx -= 0.62 * held; P.aLx -= 0.62 * held; P.fR += 1.1 * held; P.fL += 1.1 * held;
        P.zR = 0.3 * out * s; P.zL = -0.3 * out * s; P.liftR = P.liftL = 0; P.pitchR = P.pitchL = 0;
        P.spin = 15;
        P.glow = 1.5; P.head = 1.6;
        break;
      }
      case S.STAGGER: {
        const e = Math.exp(-st * 1.9), wob = Math.cos(st * 8.5) * e, hit = e * (1 - Math.exp(-st * 25));
        P.drop += 0.2 * hit;
        P.sway += -side * 0.14 * hit;
        P.tx += 0.34 * hit;
        P.ty += -side * 0.55 * wob * (1 - Math.exp(-st * 25));
        P.tz += side * 0.3 * hit;
        P.hx += 0.42 * hit; P.hz = side * 0.35 * wob;
        if (side > 0) { P.zR = mix(P.zR, 0.42, hit); P.aLx += 0.9 * hit; P.aLz -= 0.75 * hit; P.aRx -= 0.7 * hit; P.fR += 1.0 * hit; P.aRz += 0.5 * wob; }
        else { P.zL = mix(P.zL, 0.42, hit); P.aRx += 0.9 * hit; P.aRz += 0.75 * hit; P.aLx -= 0.7 * hit; P.fL += 1.0 * hit; P.aLz -= 0.5 * wob; }
        P.spin = 1.2 + 20 * e;
        P.glow = 1 + 1.1 * e * Math.abs(Math.sin(st * 19)); P.core = 1 + 0.9 * e; P.head = 0.35 + 0.65 * (1 - e * Math.abs(Math.sin(st * 23)));
        break;
      }
      case S.JUMP: {
        const c = A.smooth(st / 0.25);
        P.liftR = 0.5 * c; P.liftL = 0.38 * c; P.zR = -0.24 * c; P.zL = 0.12 * c; P.pitchR = P.pitchL = -0.35 * c;
        P.tx = -0.22 * c; P.hx = 0.2 * c;
        P.aRx = P.aLx = -0.45 * c; P.aRz = 0.5 * c; P.aLz = -0.5 * c; P.fR = P.fL = 0.5 * c;
        break;
      }
      case S.CLIMB: {
        const c = Math.sin(tt * 4.6);
        P.tx = -0.08; P.ty = c * 0.18; P.hx = 0.35;
        P.aRx = 2.05 + c * 0.45; P.aLx = 2.05 - c * 0.45; P.fR = -0.2 - c * 0.2; P.fL = -0.2 + c * 0.2;
        P.aRz = 0.12; P.aLz = -0.12;
        P.liftR = 0.28 + c * 0.24; P.liftL = 0.28 - c * 0.24; P.zR = P.zL = -0.28;
        P.spin = 22; P.glow = 1.4;
        break;
      }
      case S.DYING: {
        // Rear back with the core blowing out, then the knees go and the whole weight comes down.
        const a = A.bump(st / 0.75), b = clamp((st - 0.42) / 0.8, 0, 1), fall = b * b * (2.2 - 1.2 * b);
        const land = st > 1.22 ? Math.exp(-(st - 1.22) * 5) * Math.sin((st - 1.22) * 13) : 0;
        P.drop = 0.03 - 0.02 * a + 0.6 * fall;
        P.fwd = 0.12 * a - 0.1 * fall;
        P.sway = side * 0.08 * fall; P.hipRoll = side * -0.08 * fall;
        P.tx = 0.38 * a - 1.0 * fall + land * 0.09;
        P.ty = side * (0.25 * a + 0.22 * fall);
        P.tz = side * 0.16 * fall;
        P.tdx = 0; P.tdy = 0;
        P.hx = 0.55 * a - 0.55 * fall + land * 0.2; P.hy = side * 0.4 * fall; P.hz = side * 0.3 * fall;
        P.aRx = 0.55 * a + 1.36 * fall; P.aLx = 0.35 * a + 1.25 * fall;
        P.aRz = 0.55 * a + 0.5 * fall + land * 0.12; P.aLz = -0.7 * a - 0.42 * fall - land * 0.12;
        P.aRy = P.aLy = 0;
        P.fR = 0.5 * a + 0.08 * fall; P.fL = 0.3 * a + 0.2 * fall;
        P.zR = 0.32 * fall; P.zL = 0.04 * fall; P.liftR = P.liftL = 0; P.pitchR = -0.35 * fall; P.pitchL = 0;
        P.spin = 14 * Math.exp(-st * 2.4);
        const out = 1 - A.smooth((st - 0.55) / 1.2), flick = st > 0.55 ? 0.65 + 0.35 * Math.sin(st * 31) * Math.sin(st * 13) : 1;
        P.glow = (0.06 + 0.94 * out) * flick; P.head = P.glow; P.core = P.glow + 2.4 * a;
        break;
      }
      default: {
        P.ty += aim * 0.45; P.hy += aim * 0.4; P.hx += pitchAim * 0.35;
      }
    }

    if (u.state !== S.DYING) {
      const f = A.flinch(u);
      P.tx += f * 0.085; P.hx += f * 0.14; P.drop += f * 0.03; P.core += f * 0.9;
      // A missing drill unbalances it: the body hangs toward the arm that is left.
      if (bitR !== bitL) { const s = bitR ? 1 : -1; P.tz += s * 0.075; P.hz += -s * 0.05; }
      if (u.hp < 0.35) P.head *= 0.75 + 0.25 * Math.sin(tt * 17) * Math.sin(tt * 5.3);
    }

    const dt = clamp(t - (d.t ?? t), 0, 0.05);
    d.t = t;
    d.spin = ((d.spin || 0) + P.spin * dt) % (Math.PI * 2);

    const drop = Math.min(0.66, P.drop);
    p.move('pelvis', P.sway, -drop, P.fwd);
    p.rot('pelvis', 0, P.hipYaw, P.hipRoll);
    leg(p, 'R', -drop, P.zR - P.fwd, P.liftR, P.pitchR);
    leg(p, 'L', -drop, P.zL - P.fwd, P.liftL, P.pitchL);
    p.rot('torso', P.tx, P.ty, P.tz - P.hipRoll * 0.6);
    p.move('torso', P.tdx, P.tdy, 0);
    p.rot('head', P.hx, P.hy, P.hz);
    p.rot('armR', P.aRx, P.aRy, P.aRz);
    p.rot('armL', P.aLx, P.aLy, P.aLz);
    p.move('armR', 0, 0, P.pumpR);
    p.move('armL', 0, 0, P.pumpL);
    p.rot('foreR', P.fR, 0, 0);
    p.rot('foreL', P.fL, 0, 0);
    spinPart(p, 'drillR', AXIS_R, d.spin + u.seed * 6);
    spinPart(p, 'drillL', AXIS_L, -d.spin - u.seed * 4);
    if (goneR) p.hide('armR'); else if (bitR) p.hide('drillR');
    if (goneL) p.hide('armL'); else if (bitL) p.hide('drillL');

    p.glowAll(P.glow);
    p.glow('head', P.head);
    p.glow('core', P.core);
    if (bitR || bitL) {
      const spark = 0.7 + 0.9 * Math.abs(Math.sin(tt * 13) * Math.sin(tt * 4.7));
      if (bitR && !goneR) p.glow('foreR', P.glow * spark);
      if (bitL && !goneL) p.glow('foreL', P.glow * spark);
    }
  },

  // Sparks where the bits grind and where an arm or drill was torn off.
  frame(u, dt, ctx) {
    const fx = ctx?.fx;
    if (!fx || u.dist > 70 || u.state === K.anim.STATE.DYING) return;
    const d = u.data;
    d.fxWait = (d.fxWait || 0) - dt;
    if (d.fxWait > 0) return;
    const goneR = u.lost('armR'), goneL = u.lost('armL');
    const bitR = goneR || u.lost('drillR'), bitL = goneL || u.lost('drillL');
    d.fxSide = !d.fxSide;
    const s = d.fxSide ? 'R' : 'L';
    const bit = s === 'R' ? bitR : bitL, gone = s === 'R' ? goneR : goneL;
    if (!bit && u.state === K.anim.STATE.ATTACK) {
      d.fxWait = 0.09;
      const q = ctx.partPoint(`drill${s}`, TIP[s]);
      if (q) fx.sparks?.(q[0], q[1], q[2], 4, { speed: 6, size: 0.05, life: 0.35 });
    } else if (bit) {
      d.fxWait = 0.28 + Math.random() * 0.5;
      const q = gone ? ctx.partPoint('torso', SOCKET[s]) : ctx.partPoint(`fore${s}`, STUMP[s]);
      if (!q) return;
      fx.sparks?.(q[0], q[1], q[2], 5, { speed: 3.5, size: 0.04, life: 0.4 });
      if (Math.random() < 0.35) fx.emit?.('smoke', q, { count: 2, scale: 0.45 });
    } else d.fxWait = 0.1;
  },

  custom() {},
};
