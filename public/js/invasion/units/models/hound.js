// HOUND: the Iron Choir's leaper. A lean ceramic-skulled wolf on gunmetal legs, the weak core burning in a
// brass cage at the base of its neck. 16 parts: a two-piece spine, neck, skull and jaw, a two-piece tail,
// raising hackle blades and four two-bone legs that are solved against the ground every frame.
import { kit as K } from '../kit.js';

const PI = Math.PI, TAU = PI * 2;
const STRIDE = 2.5;

// ---- geometry helpers ------------------------------------------------------------------------------

/**
 * Loft along +Z through cross sections [z, cy, rx, ryTop, ryBottom?, cx?]. Angle 0 is the top, +90 deg is +X.
 * With o.a0/o.a1 and o.t it is an armour shell: open around the angle range and `t` thick.
 */
function loft(T, sections, o = {}) {
  const secs = [...sections].sort((a, b) => a[0] - b[0]);
  const M = o.seg ?? 12, N = secs.length, e = o.e ?? 1;
  const full = o.a0 === undefined && o.a1 === undefined;
  const a0 = o.a0 ?? -PI, a1 = o.a1 ?? PI, t = o.t ?? 0;
  const pos = [], idx = [];
  const pt = (s, a, inset) => {
    const sn = Math.sin(a), cs = Math.cos(a);
    const rx = Math.max(0.002, s[2] - inset), ry = Math.max(0.002, (cs >= 0 ? s[3] : (s[4] ?? s[3])) - inset);
    return [(s[5] || 0) + rx * Math.sign(sn) * Math.abs(sn) ** e, s[1] + ry * Math.sign(cs) * Math.abs(cs) ** e, s[0]];
  };
  const at = j => a0 + (a1 - a0) * j / M;
  const grid = (inset, flip) => {
    const base = pos.length / 3, cols = full ? M : M + 1;
    for (let i = 0; i < N; i++) for (let j = 0; j < cols; j++) pos.push(...pt(secs[i], at(j), inset));
    const v = (i, j) => base + i * cols + (j % cols);
    for (let i = 0; i < N - 1; i++) {
      for (let j = 0; j < M; j++) {
        const A = v(i, j), B = v(i + 1, j), C = v(i, j + 1), D = v(i + 1, j + 1);
        if (!flip) idx.push(A, B, C, B, D, C); else idx.push(A, C, B, B, C, D);
      }
    }
  };
  const quad = (p0, p1, p2, p3, flip) => {
    const b = pos.length / 3;
    pos.push(...p0, ...p1, ...p2, ...p3);
    if (!flip) idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); else idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
  };
  grid(0, false);
  if (t > 0) {
    grid(t, true);
    if (!full) {
      for (let i = 0; i < N - 1; i++) {
        quad(pt(secs[i], a0, 0), pt(secs[i + 1], a0, 0), pt(secs[i], a0, t), pt(secs[i + 1], a0, t), true);
        quad(pt(secs[i], a1, 0), pt(secs[i + 1], a1, 0), pt(secs[i], a1, t), pt(secs[i + 1], a1, t), false);
      }
    }
    for (let j = 0; j < M; j++) {
      quad(pt(secs[0], at(j), 0), pt(secs[0], at(j + 1), 0), pt(secs[0], at(j), t), pt(secs[0], at(j + 1), t), false);
      quad(pt(secs[N - 1], at(j), 0), pt(secs[N - 1], at(j + 1), 0), pt(secs[N - 1], at(j), t), pt(secs[N - 1], at(j + 1), t), true);
    }
  } else {
    for (const [i, flip] of [[0, false], [N - 1, true]]) {
      const s = secs[i], b = pos.length / 3;
      pos.push(s[5] || 0, s[1], s[0]);
      for (let j = 0; j <= M; j++) pos.push(...pt(s, at(j), 0));
      for (let j = 0; j < M; j++) { if (flip) idx.push(b, b + 2 + j, b + 1 + j); else idx.push(b, b + 1 + j, b + 2 + j); }
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.userData.mat = o.mat ?? 'ceramic';
  return g;
}

/** A loft authored along +Z from 0 and laid onto the bone a -> b (a hanging bone's front is angle PI). */
function boneLoft(T, a, b, sections, o) {
  const g = loft(T, sections, o);
  const dir = new T.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
  g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 0, 1), dir));
  g.translate(a[0], a[1], a[2]);
  return g;
}

/** Tapered tube through points with elliptical radii [side, up]: horns, claws, fins, tail bones. */
function sweep(T, points, radii, o = {}) {
  const seg = o.seg ?? 6, n = points.length;
  const P = points.map(p => new T.Vector3(...p));
  const up = new T.Vector3(...(o.up ?? [0, 1, 0]));
  const F = new T.Vector3(), S = new T.Vector3(), B = new T.Vector3();
  const pos = [], idx = [];
  for (let i = 0; i < n; i++) {
    F.subVectors(P[Math.min(n - 1, i + 1)], P[Math.max(0, i - 1)]).normalize();
    S.crossVectors(F, up);
    if (S.lengthSq() < 1e-6) S.set(1, 0, 0);
    S.normalize();
    B.crossVectors(S, F);
    for (let j = 0; j < seg; j++) {
      const a = j / seg * TAU, c = Math.cos(a) * radii[i][0], s = Math.sin(a) * radii[i][1];
      pos.push(P[i].x + S.x * c + B.x * s, P[i].y + S.y * c + B.y * s, P[i].z + S.z * c + B.z * s);
    }
  }
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < seg; j++) {
      const a = i * seg + j, b = i * seg + (j + 1) % seg, c = a + seg, d = b + seg;
      idx.push(a, c, b, b, c, d);
    }
  }
  for (const [i, flip] of [[0, false], [n - 1, true]]) {
    const b = pos.length / 3;
    pos.push(P[i].x, P[i].y, P[i].z);
    for (let j = 0; j < seg; j++) pos.push(pos[(i * seg + j) * 3], pos[(i * seg + j) * 3 + 1], pos[(i * seg + j) * 3 + 2]);
    for (let j = 0; j < seg; j++) {
      const p = b + 1 + j, q = b + 1 + (j + 1) % seg;
      if (flip) idx.push(b, q, p); else idx.push(b, p, q);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.userData.mat = o.mat ?? 'ceramic';
  return g;
}

// ---- rest skeleton ---------------------------------------------------------------------------------

const BODY = [0, 0.78, -0.12], HIPS = [0, 0.83, 0.1];
const NECK = [0, 0.9, -0.5], HEAD = [0, 0.97, -0.71], JAW = [0, 0.935, -0.74];
const TAIL1 = [0, 0.93, 0.64], TAIL2 = [0, 1.06, 0.9], HACKLE = [0, 1.03, -0.18];
const SHOULDER = [0.22, 0.8, -0.38], ELBOW = [0.28, 0.44, -0.27], FPAW = [0.29, 0.03, -0.45];
const HIP = [0.2, 0.82, 0.45], KNEE = [0.28, 0.5, 0.27], HOCK = [0.29, 0.25, 0.57], RPAW = [0.29, 0.03, 0.43];

function makeLeg(up, lo, rear, side, R, E, F, s, off) {
  const ang = (y, z) => Math.atan2(-z, -y);
  return { up, lo, rear, side, ry: R[1], rz: R[2], fy: F[1], fz: F[2], s, off,
    l1: Math.hypot(E[1] - R[1], E[2] - R[2]), l2: Math.hypot(F[1] - E[1], F[2] - E[2]),
    a1: ang(E[1] - R[1], E[2] - R[2]), a2: ang(F[1] - E[1], F[2] - E[2]) };
}
const LEGS = [
  makeLeg('legFR', 'shinFR', false, 1, SHOULDER, ELBOW, FPAW, -1, 0.45),
  makeLeg('legFL', 'shinFL', false, -1, SHOULDER, ELBOW, FPAW, -1, 0.56),
  makeLeg('legRR', 'shinRR', true, 1, HIP, KNEE, RPAW, 1, 0.1),
  makeLeg('legRL', 'shinRL', true, -1, HIP, KNEE, RPAW, 1, 0),
];

// ---- model parts -----------------------------------------------------------------------------------

function buildBody(T, geo) {
  const L = (s, o) => loft(T, s, o);
  const out = [
    // gunmetal ribcage and waist
    L([[-0.58, 0.88, 0.07, 0.09, 0.1], [-0.5, 0.82, 0.16, 0.17, 0.2], [-0.38, 0.77, 0.195, 0.21, 0.25], [-0.22, 0.77, 0.19, 0.2, 0.25],
      [-0.05, 0.8, 0.145, 0.16, 0.18], [0.11, 0.83, 0.1, 0.11, 0.12]], { mat: 'dark', seg: 14 }),
    geo.torus(0.115, 0.022, { axis: 'z', at: [0, 0.83, 0.07], seg: 12, tubeSeg: 4 }),
    // layered back plates behind the core
    L([[-0.35, 0.8, 0.235, 0.252], [-0.26, 0.805, 0.248, 0.258], [-0.13, 0.815, 0.225, 0.236], [-0.02, 0.83, 0.185, 0.196]],
      { a0: -1.42, a1: 1.42, t: 0.03, seg: 12, e: 0.88 }),
    L([[-0.06, 0.832, 0.172, 0.18], [0.03, 0.838, 0.165, 0.176], [0.12, 0.842, 0.142, 0.152]],
      { a0: -1.3, a1: 1.3, t: 0.024, seg: 10, e: 0.88 }),
    // breastplate
    L([[-0.6, 0.87, 0.105, 0.11, 0.155], [-0.5, 0.81, 0.195, 0.2, 0.245], [-0.4, 0.775, 0.225, 0.22, 0.285], [-0.3, 0.77, 0.218, 0.22, 0.282]],
      { a0: PI - 1.05, a1: PI + 1.05, t: 0.026, seg: 10, e: 0.9 }),
    // core: brass seat, burning orb, cage ribs
    geo.cyl(0.14, 0.11, { mat: 'brass', at: [0, 1.005, -0.45], rot: [-0.16, 0, 0], seg: 14, bevel: 0.02 }),
    geo.sphere(0.116, { mat: 'core', at: [0, 1.122, -0.45], scale: [1, 0.98, 1.2], seg: [14, 10] }),
    geo.torus(0.122, 0.009, { axis: 'x', arc: PI, at: [0, 1.118, -0.45], scale: [1, 1, 1.2], seg: 14, tubeSeg: 4 }),
    geo.torus(0.106, 0.008, { axis: 'x', arc: PI, at: [0.064, 1.11, -0.45], scale: [1, 1, 1.2], seg: 10, tubeSeg: 4 }),
    geo.torus(0.106, 0.008, { axis: 'x', arc: PI, at: [-0.064, 1.11, -0.45], scale: [1, 1, 1.2], seg: 10, tubeSeg: 4 }),
    // brass rite cross on the breastplate
    geo.box(0.03, 0.17, 0.02, { mat: 'brass', bevel: 0, at: [0, 0.69, -0.632], rot: [0.62, 0, 0] }),
    geo.box(0.12, 0.03, 0.02, { mat: 'brass', bevel: 0, at: [0, 0.722, -0.612], rot: [0.62, 0, 0] }),
  ];
  for (const sx of [1, -1]) {
    const a0 = sx > 0 ? 0.95 : -1.95, a1 = sx > 0 ? 1.95 : -0.95;
    // ceramic guards cupping the core
    out.push(L([[-0.585, 0.99, 0.145, 0.15], [-0.5, 1.005, 0.182, 0.185], [-0.4, 1.01, 0.19, 0.19], [-0.31, 1.0, 0.16, 0.16]],
      { a0, a1, t: 0.022, seg: 6, e: 0.9 }));
    // flank plate and vents
    out.push(L([[-0.24, 0.78, 0.218, 0.2, 0.262], [-0.12, 0.79, 0.2, 0.19, 0.235], [0.0, 0.81, 0.162, 0.16, 0.19]],
      { a0: sx > 0 ? 1.6 : -2.3, a1: sx > 0 ? 2.3 : -1.6, t: 0.02, seg: 5 }));
    for (let i = 0; i < 3; i++) {
      out.push(geo.box(0.02, 0.05, 0.022, { mat: 'amber', bevel: 0, at: [sx * (0.193 - i * 0.012), 0.79, -0.2 + i * 0.065], rot: [0.35, sx * 0.12, 0] }));
    }
  }
  // brass ribs under the belly
  for (const [z, cy, rx, ry, rb] of [[-0.2, 0.77, 0.203, 0.21, 0.262], [-0.09, 0.79, 0.175, 0.18, 0.215], [0.0, 0.808, 0.148, 0.16, 0.182]]) {
    out.push(L([[z, cy, rx, ry, rb], [z + 0.028, cy, rx - 0.004, ry, rb - 0.004]], { a0: PI - 0.95, a1: PI + 0.95, t: 0.016, seg: 8, mat: 'brass' }));
  }
  return out;
}

function buildHackle(T) {
  const out = [];
  for (let i = 0; i < 4; i++) {
    const z = -0.3 + i * 0.105, y = 1.045 - i * 0.022 - i * i * 0.004, s = 1 - i * 0.14;
    out.push(sweep(T, [[0, y - 0.03, z], [0, y + 0.05 * s, z + 0.06], [0, y + 0.095 * s, z + 0.135], [0, y + 0.115 * s, z + 0.2]],
      [[0.024, 0.055 * s], [0.02, 0.048 * s], [0.012, 0.028 * s], [0.002, 0.004]], { seg: 6, mat: i ? 'ceramic' : 'shade' }));
  }
  return out;
}

function buildHips(T, geo) {
  const L = (s, o) => loft(T, s, o);
  const out = [
    L([[0.04, 0.83, 0.1, 0.11, 0.115], [0.22, 0.84, 0.125, 0.135, 0.145], [0.38, 0.84, 0.17, 0.175, 0.195], [0.55, 0.855, 0.155, 0.155, 0.165], [0.68, 0.885, 0.07, 0.08, 0.09]],
      { mat: 'dark', seg: 12 }),
    L([[0.09, 0.845, 0.148, 0.162], [0.2, 0.85, 0.164, 0.177], [0.31, 0.857, 0.183, 0.194]], { a0: -1.22, a1: 1.22, t: 0.024, seg: 10, e: 0.88 }),
    L([[0.26, 0.855, 0.202, 0.218], [0.38, 0.86, 0.222, 0.228], [0.52, 0.872, 0.198, 0.202], [0.66, 0.895, 0.115, 0.122]],
      { a0: -1.4, a1: 1.4, t: 0.03, seg: 12, e: 0.88 }),
    geo.box(0.035, 0.035, 0.3, { mat: 'brass', at: [0, 1.088, 0.43], rot: [0.05, 0, 0], bevel: 0 }),
    geo.cyl(0.035, 0.12, { mat: 'brass', axis: 'x', at: [0, 1.028, 0.2], seg: 10, bevel: 0.01 }),
  ];
  for (const sx of [1, -1]) {
    out.push(geo.tube([sx * 0.085, 0.75, 0.05], [sx * 0.14, 0.7, 0.36], 0.02, { mat: 'brass', seg: 6 }));
    out.push(geo.box(0.02, 0.028, 0.17, { mat: 'amber', bevel: 0, at: [sx * 0.212, 0.955, 0.4], rot: [0, 0, -sx * 0.75] }));
  }
  return out;
}

function buildNeck(T, geo) {
  const L = (s, o) => loft(T, s, o);
  const out = [
    geo.limb([0, 0.885, -0.47], [0, 0.96, -0.72], 0.095, { mat: 'dark', r2: 0.075, seg: 10 }),
    L([[-0.635, 0.928, 0.132, 0.14, 0.11], [-0.56, 0.91, 0.146, 0.142, 0.12], [-0.51, 0.898, 0.148, 0.135, 0.12]], { a0: -1.35, a1: 1.35, t: 0.022, seg: 10, e: 0.9 }),
    L([[-0.735, 0.962, 0.114, 0.125, 0.1], [-0.67, 0.946, 0.128, 0.138, 0.1], [-0.605, 0.928, 0.126, 0.128, 0.1]], { a0: -1.35, a1: 1.35, t: 0.02, seg: 10, e: 0.9 }),
    geo.torus(0.094, 0.016, { axis: 'z', at: [0, 0.918, -0.6], rot: [0.28, 0, 0], seg: 16, tubeSeg: 4 }),
  ];
  for (const sx of [1, -1]) {
    out.push(geo.tube([sx * 0.105, 0.82, -0.46], [sx * 0.085, 0.905, -0.74], 0.019, { mat: 'brass', seg: 6 }));
    out.push(geo.tube([sx * 0.065, 0.78, -0.5], [sx * 0.05, 0.875, -0.74], 0.024, { mat: 'steel', seg: 6 }));
  }
  return out;
}

function buildHead(T, geo) {
  const L = (s, o) => loft(T, s, o);
  const out = [
    // ceramic skull, long muzzle
    L([[-0.655, 1.0, 0.075, 0.08, 0.06], [-0.71, 1.01, 0.128, 0.115, 0.072], [-0.8, 1.01, 0.136, 0.115, 0.068], [-0.88, 0.986, 0.11, 0.094, 0.052],
      [-0.96, 0.963, 0.084, 0.074, 0.042], [-1.06, 0.939, 0.065, 0.058, 0.034], [-1.14, 0.918, 0.042, 0.04, 0.024], [-1.185, 0.906, 0.008, 0.012, 0.008]],
      { seg: 16, e: 0.82 }),
    // palate
    L([[-0.7, 0.935, 0.105, 0.02, 0.022], [-0.88, 0.925, 0.092, 0.02, 0.02], [-1.12, 0.898, 0.034, 0.012, 0.012]], { mat: 'dark', seg: 6 }),
    // brass keel along the skull
    sweep(T, [[0, 1.015, -1.03], [0, 1.085, -0.88], [0, 1.128, -0.76], [0, 1.11, -0.66]], [[0.008, 0.01], [0.014, 0.022], [0.016, 0.026], [0.006, 0.01]], { seg: 5, mat: 'brass' }),
    geo.sphere(0.028, { mat: 'dark', at: [0, 0.918, -1.17], scale: [1.2, 0.7, 0.8], seg: [8, 6] }),
  ];
  for (const sx of [1, -1]) {
    // brow plate overhanging the sensor slit
    out.push(L([[-0.975, 0.968, 0.102, 0.093], [-0.87, 1.008, 0.14, 0.116], [-0.75, 1.022, 0.156, 0.133], [-0.685, 1.02, 0.142, 0.122]],
      { a0: sx > 0 ? 0.3 : -1.22, a1: sx > 0 ? 1.22 : -0.3, t: 0.02, seg: 6, e: 0.85 }));
    out.push(geo.slit(0.036, 0.034, { at: [sx * 0.117, 1.0, -0.865], rot: [-0.27, sx * 0.34, 0], d: 0.17 }));
    // cheek plate and jaw hinge
    out.push(L([[-0.93, 0.947, 0.103, 0.03, 0.062], [-0.83, 0.962, 0.143, 0.03, 0.082], [-0.72, 0.975, 0.152, 0.03, 0.09]],
      { a0: sx > 0 ? 1.7 : -2.45, a1: sx > 0 ? 2.45 : -1.7, t: 0.018, seg: 4 }));
    out.push(geo.cyl(0.05, 0.03, { mat: 'brass', axis: 'x', at: [sx * 0.15, 0.95, -0.745], seg: 12 }));
    out.push(geo.cyl(0.022, 0.04, { mat: 'amber', axis: 'x', at: [sx * 0.155, 0.95, -0.745], seg: 8, tint: 0.8 }));
    // swept horn-ears
    out.push(sweep(T, [[sx * 0.082, 1.065, -0.76], [sx * 0.115, 1.155, -0.68], [sx * 0.142, 1.235, -0.57], [sx * 0.158, 1.3, -0.44]],
      [[0.026, 0.056], [0.022, 0.046], [0.013, 0.028], [0.002, 0.004]], { seg: 6 }));
    out.push(sweep(T, [[sx * 0.125, 1.02, -0.71], [sx * 0.165, 1.055, -0.61], [sx * 0.19, 1.085, -0.51]],
      [[0.018, 0.038], [0.011, 0.025], [0.002, 0.004]], { seg: 5, mat: 'shade' }));
    // upper teeth, long canine first
    for (let i = 0; i < 5; i++) {
      const z = -1.125 + i * 0.062, x = sx * (0.035 + i * 0.015), len = i === 0 ? 0.082 : 0.046 - i * 0.003;
      out.push(geo.cone(i === 0 ? 0.015 : 0.011, len, { mat: i === 0 ? 'brass' : 'steel', rot: [PI, 0, 0], at: [x, 0.898 + i * 0.008 - len / 2, z], seg: 5 }));
    }
  }
  return out;
}

function buildJaw(T, geo) {
  const out = [
    loft(T, [[-0.735, 0.9, 0.108, 0.022, 0.06], [-0.84, 0.882, 0.098, 0.018, 0.053], [-0.96, 0.868, 0.07, 0.016, 0.042], [-1.08, 0.862, 0.048, 0.014, 0.033], [-1.14, 0.866, 0.014, 0.008, 0.014]],
      { seg: 12, e: 0.85, mat: 'shade' }),
    geo.box(0.085, 0.014, 0.25, { mat: 'amber', at: [0, 0.893, -0.88], bevel: 0, tint: 0.55 }),
  ];
  for (const sx of [1, -1]) {
    out.push(geo.tube([sx * 0.135, 0.95, -0.75], [sx * 0.098, 0.87, -0.85], 0.017, { mat: 'brass', seg: 6 }));
    for (let i = 0; i < 4; i++) {
      const z = -1.085 + i * 0.066, x = sx * (0.04 + i * 0.016), len = i === 0 ? 0.062 : 0.038;
      out.push(geo.cone(i === 0 ? 0.013 : 0.01, len, { mat: i === 0 ? 'brass' : 'steel', at: [x, 0.875 + i * 0.006 + len / 2, z], seg: 5 }));
    }
  }
  return out;
}

function vertebra(geo, at, r, pitch, mat = 'ceramic') {
  return geo.sphere(r, { mat, at, rot: [pitch, 0, 0], scale: [0.92, 0.82, 1.3], seg: [8, 6] });
}

function buildTail1(T, geo) {
  return [
    geo.sphere(0.062, { at: TAIL1, mat: 'brass', seg: [10, 8] }),
    sweep(T, [TAIL1, [0, 0.99, 0.78], TAIL2], [[0.038, 0.038], [0.033, 0.033], [0.03, 0.03]], { mat: 'dark' }),
    vertebra(geo, [0, 0.975, 0.73], 0.062, -0.42),
    vertebra(geo, [0, 1.028, 0.835], 0.055, -0.52),
  ];
}

function buildTail2(T, geo) {
  return [
    geo.sphere(0.045, { at: TAIL2, mat: 'brass', seg: [8, 6] }),
    sweep(T, [TAIL2, [0, 1.115, 1.0], [0, 1.14, 1.11]], [[0.03, 0.03], [0.026, 0.026], [0.022, 0.022]], { mat: 'dark' }),
    vertebra(geo, [0, 1.098, 0.975], 0.048, -0.5),
    vertebra(geo, [0, 1.135, 1.075], 0.041, -0.25, 'shade'),
    sweep(T, [[0, 1.14, 1.11], [0, 1.145, 1.19], [0, 1.115, 1.28], [0, 1.055, 1.36]], [[0.022, 0.038], [0.02, 0.062], [0.013, 0.042], [0.002, 0.004]]),
    geo.box(0.047, 0.022, 0.1, { mat: 'amber', bevel: 0, at: [0, 1.135, 1.21], rot: [0.25, 0, 0] }),
  ];
}

function buildFrontUpper(T, geo) {
  return [
    loft(T, [[-0.555, 0.8, 0.1, 0.165, 0.165, 0.195], [-0.465, 0.805, 0.145, 0.222, 0.222, 0.195], [-0.34, 0.795, 0.15, 0.228, 0.228, 0.195], [-0.215, 0.78, 0.105, 0.168, 0.168, 0.195]],
      { a0: 0.28, a1: 2.3, t: 0.026, seg: 10, e: 0.88 }),
    geo.cyl(0.088, 0.04, { mat: 'brass', axis: 'x', at: [0.35, 0.775, -0.385], seg: 12, bevel: 0.012 }),
    geo.torus(0.048, 0.012, { mat: 'amber', axis: 'x', at: [0.372, 0.775, -0.385], seg: 12, tubeSeg: 4 }),
    geo.sphere(0.07, { mat: 'steel', at: SHOULDER, seg: [8, 6] }),
    geo.limb(SHOULDER, ELBOW, 0.048, { mat: 'dark', seg: 6 }),
    boneLoft(T, SHOULDER, ELBOW, [[0.12, 0, 0.078, 0.085], [0.24, 0, 0.074, 0.088], [0.34, 0, 0.055, 0.066]], { a0: PI / 2 - 0.55, a1: PI + 1.25, t: 0.018, seg: 8 }),
    geo.tube([0.22, 0.7, -0.28], [0.275, 0.48, -0.21], 0.016, { mat: 'brass', seg: 6 }),
  ];
}

function claws(T, x, y, z) {
  const out = [];
  for (const dx of [-0.042, 0, 0.042]) {
    out.push(sweep(T, [[x + dx, y, z], [x + dx * 1.25, y - 0.008, z - 0.07], [x + dx * 1.4, 0.004, z - 0.115]],
      [[0.017, 0.022], [0.012, 0.016], [0.002, 0.003]], { seg: 5, mat: 'brass' }));
  }
  out.push(sweep(T, [[x, y, z + 0.13], [x, y - 0.015, z + 0.18], [x, 0.008, z + 0.205]], [[0.013, 0.018], [0.009, 0.012], [0.002, 0.003]], { seg: 4, mat: 'brass' }));
  return out;
}

function buildFrontLower(T, geo) {
  const wrist = [0.29, 0.135, -0.41];
  return [
    geo.cyl(0.06, 0.125, { mat: 'brass', axis: 'x', at: ELBOW, seg: 12 }),
    geo.cyl(0.026, 0.14, { mat: 'amber', axis: 'x', at: ELBOW, seg: 10 }),
    sweep(T, [[0.285, 0.455, -0.225], [0.29, 0.505, -0.145], [0.295, 0.575, -0.065]], [[0.02, 0.042], [0.013, 0.028], [0.002, 0.004]], { seg: 5 }),
    geo.limb(ELBOW, wrist, 0.04, { mat: 'dark', seg: 6 }),
    boneLoft(T, ELBOW, wrist, [[0.035, 0, 0.068, 0.078], [0.12, 0, 0.082, 0.096], [0.23, 0, 0.062, 0.072], [0.315, 0, 0.046, 0.052]], { a0: PI / 2 - 0.85, a1: PI + 1.35, t: 0.02, seg: 10 }),
    geo.sphere(0.042, { mat: 'brass', at: wrist, seg: [8, 6] }),
    loft(T, [[-0.535, 0.062, 0.062, 0.035, 0.05], [-0.47, 0.072, 0.07, 0.052, 0.062], [-0.39, 0.075, 0.062, 0.055, 0.065], [-0.345, 0.07, 0.035, 0.032, 0.045]], { mat: 'steel', seg: 10, e: 0.8 })
      .translate(0.29, 0, 0),
    claws(T, 0.29, 0.06, -0.515),
  ];
}

function buildRearUpper(T, geo) {
  return [
    loft(T, [[0.2, 0.705, 0.115, 0.165, 0.165, 0.18], [0.32, 0.745, 0.165, 0.245, 0.245, 0.18], [0.48, 0.775, 0.168, 0.258, 0.258, 0.18], [0.635, 0.805, 0.1, 0.15, 0.15, 0.18]],
      { a0: 0.25, a1: 2.38, t: 0.028, seg: 12, e: 0.88 }),
    geo.cyl(0.094, 0.04, { mat: 'brass', axis: 'x', at: [0.356, 0.79, 0.45], seg: 12, bevel: 0.012 }),
    geo.torus(0.052, 0.013, { mat: 'amber', axis: 'x', at: [0.379, 0.79, 0.45], seg: 12, tubeSeg: 4 }),
    geo.sphere(0.075, { mat: 'steel', at: HIP, seg: [8, 6] }),
    geo.limb(HIP, KNEE, 0.055, { mat: 'dark', seg: 6 }),
    boneLoft(T, HIP, KNEE, [[0.17, 0, 0.082, 0.092], [0.27, 0, 0.078, 0.094], [0.355, 0, 0.056, 0.07]], { a0: PI / 2 - 0.7, a1: PI + 1.25, t: 0.018, seg: 8 }),
  ];
}

function buildRearLower(T, geo) {
  const ankle = [0.29, 0.105, 0.47];
  return [
    geo.cyl(0.06, 0.125, { mat: 'brass', axis: 'x', at: KNEE, seg: 12 }),
    geo.cyl(0.026, 0.14, { mat: 'amber', axis: 'x', at: KNEE, seg: 10 }),
    geo.sphere(0.064, { at: [0.28, 0.505, 0.215], scale: [0.95, 1.25, 0.6], seg: [8, 6], mat: 'ceramic' }),
    geo.limb(KNEE, HOCK, 0.041, { mat: 'dark', seg: 6 }),
    boneLoft(T, KNEE, HOCK, [[0.055, 0, 0.066, 0.08], [0.16, 0, 0.07, 0.088], [0.28, 0, 0.05, 0.06]], { a0: PI / 2 - 1.3, a1: PI + 0.9, t: 0.018, seg: 8 }),
    geo.cyl(0.046, 0.105, { mat: 'brass', axis: 'x', at: HOCK, seg: 10 }),
    sweep(T, [[0.29, 0.265, 0.6], [0.295, 0.32, 0.68], [0.3, 0.39, 0.75]], [[0.018, 0.038], [0.012, 0.025], [0.002, 0.004]], { seg: 5 }),
    geo.limb(HOCK, ankle, 0.035, { mat: 'dark', seg: 6 }),
    boneLoft(T, HOCK, ankle, [[0.025, 0, 0.055, 0.064], [0.09, 0, 0.062, 0.074], [0.165, 0, 0.044, 0.05]], { a0: PI / 2 - 0.9, a1: PI + 1.35, t: 0.017, seg: 8 }),
    loft(T, [[0.345, 0.062, 0.062, 0.035, 0.05], [0.41, 0.072, 0.07, 0.052, 0.062], [0.485, 0.075, 0.062, 0.055, 0.065], [0.53, 0.07, 0.035, 0.032, 0.045]], { mat: 'steel', seg: 10, e: 0.8 })
      .translate(0.29, 0, 0),
    claws(T, 0.29, 0.06, 0.365),
  ];
}

// ---- animation -------------------------------------------------------------------------------------

const ik = new Float32Array(2);
const free = new Float32Array(8), foot = new Float32Array(8), wIk = new Float32Array(4);

/** Two-bone solve in the sagittal plane: (ty, tz) is the paw target in the parent's rest frame. */
function solve(L, ty, tz) {
  const dy = ty - L.ry, dz = tz - L.rz, d = Math.hypot(dy, dz) || 1e-4;
  const dc = Math.min(L.l1 + L.l2 - 0.004, Math.max(Math.abs(L.l1 - L.l2) + 0.03, d));
  const cos = (L.l1 * L.l1 + dc * dc - L.l2 * L.l2) / (2 * L.l1 * dc);
  const a1 = Math.atan2(-dz, -dy) + L.s * Math.acos(Math.max(-1, Math.min(1, cos)));
  const ey = L.ry - Math.cos(a1) * L.l1, ez = L.rz - Math.sin(a1) * L.l1;
  const a2 = Math.atan2(-(L.rz + dz / d * dc - ez), -(L.ry + dy / d * dc - ey));
  ik[0] = a1 - L.a1;
  ik[1] = a2 - L.a2 - ik[0];
  if (ik[1] > PI) ik[1] -= TAU; else if (ik[1] < -PI) ik[1] += TAU;
}

const frac = x => x - Math.floor(x);
const wave = (cyc, at) => Math.cos(TAU * (cyc - at));
function setFree(fu, fl, ru, rl, da = 0, db = 0) {
  free[0] = fu + da; free[1] = fl; free[2] = fu - da; free[3] = fl;
  free[4] = ru + db; free[5] = rl; free[6] = ru - db; free[7] = rl;
}
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

export default {
  id: 'hound',
  // A shot-off leg pair comes off with its shins.
  breaks: { legsF: ['legFR', 'legFL'], legsR: ['legRR', 'legRL'] },
  build(kit) {
    const { geo, merge, mirror, THREE: T } = kit;
    const frontUp = merge(buildFrontUpper(T, geo)), frontLo = merge(buildFrontLower(T, geo));
    const rearUp = merge(buildRearUpper(T, geo)), rearLo = merge(buildRearLower(T, geo));
    const m = p => [-p[0], p[1], p[2]];
    return { parts: [
      { name: 'body', parent: -1, pivot: BODY, shadow: true, geometry: buildBody(T, geo) },
      { name: 'hips', parent: 0, pivot: HIPS, shadow: true, geometry: buildHips(T, geo) },
      { name: 'neck', parent: 0, pivot: NECK, geometry: buildNeck(T, geo) },
      { name: 'head', parent: 2, pivot: HEAD, shadow: true, geometry: buildHead(T, geo) },
      { name: 'jaw', parent: 3, pivot: JAW, geometry: buildJaw(T, geo) },
      { name: 'tail1', parent: 1, pivot: TAIL1, geometry: buildTail1(T, geo) },
      { name: 'tail2', parent: 5, pivot: TAIL2, geometry: buildTail2(T, geo) },
      { name: 'hackle', parent: 0, pivot: HACKLE, geometry: buildHackle(T) },
      { name: 'legFR', parent: 0, pivot: SHOULDER, geometry: frontUp },
      { name: 'shinFR', parent: 8, pivot: ELBOW, geometry: frontLo },
      { name: 'legFL', parent: 0, pivot: m(SHOULDER), geometry: mirror(frontUp) },
      { name: 'shinFL', parent: 10, pivot: m(ELBOW), geometry: mirror(frontLo) },
      { name: 'legRR', parent: 1, pivot: HIP, geometry: rearUp },
      { name: 'shinRR', parent: 12, pivot: KNEE, geometry: rearLo },
      { name: 'legRL', parent: 1, pivot: m(HIP), geometry: mirror(rearUp) },
      { name: 'shinRL', parent: 14, pivot: m(KNEE), geometry: mirror(rearLo) },
    ] };
  },

  pose(p, u, t) {
    const A = K.anim, S = A.STATE, T = u.stateTime, seed = u.seed * TAU;
    const g = A.gait(u, STRIDE), k = A.smooth(g.k);
    const cyc = frac(u.walk / STRIDE + u.seed);
    let bx = 0, by = 0, bz = 0, bp = 0, byaw = 0, br = 0;   // body
    let hp = 0, hyaw = 0, hroll = 0;                         // hips (spine flex)
    let nx = 0, ny = 0, nz = 0, lunge = 0, droop = 0;        // neck; droop = dead legs sagging
    let hx = 0, hy = 0, hz = 0, jaw = -0.07;                 // head, jaw
    let t1 = 0, t1y = 0, t2 = 0, t2y = 0, hack = 0, glow = 1, splay = 0;
    wIk.fill(1);
    free.fill(0);
    for (let i = 0; i < 4; i++) { foot[i * 2] = LEGS[i].fy; foot[i * 2 + 1] = LEGS[i].fz; }

    switch (u.state) {
      case S.WINDUP: {
        // gathers low over its paws, hackles up, hindquarters wiggling like a cat before the spring
        // Quick drop: only the lowered core box is open in this state.
        const c = A.smooth(T / 0.25), shake = c * A.smooth((T - 0.25) / 0.4);
        by = -0.25 * c; bz = 0.13 * c; bp = -0.17 * c;
        bx = Math.sin(T * 47 + seed) * 0.006 * shake;
        hp = -0.04 * c; hyaw = Math.sin(T * 10.5) * 0.1 * c; hroll = Math.sin(T * 10.5 + 1) * 0.06 * c;
        nx = -0.06 * c; hx = 0.3 * c; jaw = -0.07 - (0.3 + Math.sin(T * 31) * 0.05) * c;
        // tail low and straight like a stalking cat's, only the tip lashing
        t1 = -0.04 * c; t2 = 0.06 * c; t1y = Math.sin(T * 13) * 0.12 * c; t2y = Math.sin(T * 13 - 1.2) * 0.5 * c;
        hack = c;
        glow = 1 + c * (1.5 + 0.6 * Math.sin(T * (12 + 14 * c)));
        foot[1] -= 0.09 * c; foot[3] -= 0.09 * c; foot[5] -= 0.1 * c; foot[7] -= 0.1 * c;
        splay = 0.12 * c;
        break;
      }
      case S.JUMP: {
        // out of the crouch into one long line, then paws swing under it as it falls
        const w = A.easeOut(T / 0.16), fall = clamp(-u.vy / 7, 0, 1), rise = clamp(u.vy / 7, 0, 1);
        const land = Math.max(fall, A.smooth((T - 0.55) / 0.35));
        wIk.fill(1 - w);
        setFree(1.02 - 0.3 * land, -0.12 + 0.2 * land, -1.18 + 1.0 * land, 0.24 - 0.55 * land, 0.07, 0.09);
        by = -0.12 * (1 - w) + 0.04 * w; bz = -0.06 * w;
        bp = -0.14 * (1 - w) + (0.12 + 0.2 * rise - 0.34 * fall - 0.12 * A.smooth((T - 0.45) / 0.5)) * w;
        // pitched about the core, so it stays in its hit box for the whole arc
        const cs = Math.cos(bp), sn = Math.sin(bp);
        by += 0.342 - (0.342 * cs + 0.33 * sn); bz += -0.33 - (0.342 * sn - 0.33 * cs);
        hp = -0.22 * w + 0.3 * land;
        nx = 0.02 * w; hx = -0.08 * w; jaw = -0.12 - (0.38 + 0.25 * land) * w;
        t1 = 0.2 * w; t2 = 0.12 * w; t2y = Math.sin(T * 9) * 0.1;
        hack = 0.7; glow = 1.9;
        break;
      }
      case S.ATTACK: {
        // paws up and jaws wide, slam down, snap shut, then worry the catch side to side
        const up = A.easeOut(T / 0.1) * (1 - A.smooth((T - 0.12) / 0.11));
        const slam = A.smooth((T - 0.1) / 0.1) * (1 - A.smooth((T - 0.42) / 0.32));
        const sh = T > 0.22 ? Math.exp(-(T - 0.22) * 4.5) * A.smooth((T - 0.22) / 0.06) : 0;
        const snap = A.smooth((T - 0.13) / 0.07);
        wIk[0] = wIk[1] = 1 - up;
        setFree(1.35, -0.35, 0, 0, 0.14);
        by = 0.02 * up - 0.05 * slam; bz = -0.1 * up - 0.11 * slam; bp = 0.33 * up - 0.09 * slam;
        lunge = -0.1 * slam;
        hp = -0.12 * up + 0.06 * slam;
        nx = 0.16 * up - 0.22 * slam; hx = 0.22 * up - 0.06 * slam;
        jaw = -0.8 * A.easeOut(T / 0.09) * (1 - snap) - 0.04 - 0.22 * A.smooth((T - 0.7) / 0.3);
        hy = Math.sin((T - 0.22) * 27) * 0.42 * sh; hz = Math.sin((T - 0.22) * 27 + 0.9) * 0.3 * sh;
        byaw = -hy * 0.18;
        t1 = -0.3 * slam; t1y = -hy * 0.7; t2y = -hy;
        hack = 0.85; glow = 1 + 1.8 * Math.exp(-T * 3.5);
        // held longer than one bite (a wall in the way): keep tearing at it, one lunge per wall hit (500 ms)
        const chew = A.smooth((T - 0.75) / 0.3), beat = 0.5 - 0.5 * Math.cos(T * 4 * PI);
        jaw -= chew * 0.5 * (1 - beat); hx += chew * (0.2 - 0.3 * beat); hz += chew * 0.16 * Math.sin(T * 2 * PI);
        lunge -= chew * 0.11 * beat; nx += chew * (0.14 - 0.26 * beat); t1y += chew * 0.3 * Math.sin(T * 2 * PI);
        foot[1] -= 0.3 * slam; foot[3] -= 0.22 * slam; foot[5] -= 0.06 * slam; foot[7] -= 0.06 * slam;
        break;
      }
      case S.SPECIAL: {
        // the call: rears its skull and howls, core flaring
        const c = A.smooth(T / 0.35);
        by = -0.08 * c; bz = 0.08 * c; bp = 0.2 * c; hp = 0.12 * c;
        nx = 0.55 * c; hx = 0.55 * c; jaw = -0.07 - (0.55 + Math.sin(T * 24) * 0.06) * c;
        t1 = 0.25 * c; t2 = 0.3 * c; hack = c; glow = 1 + c * (1.3 + 0.5 * Math.sin(T * 9));
        foot[5] -= 0.07 * c; foot[7] -= 0.07 * c;
        break;
      }
      case S.SPECIAL2: {
        // snarling stand-off: head low, weight rocking
        const c = A.smooth(T / 0.3), r = Math.sin(T * 3.4 + seed);
        by = (-0.075 + 0.02 * r) * c; bz = 0.035 * r * c; bp = -0.09 * c;
        nx = -0.14 * c; hx = 0.3 * c; hy = Math.sin(T * 2.1) * 0.18 * c;
        jaw = -0.07 - (0.22 + Math.sin(T * 33) * 0.04) * c;
        t1 = -0.3 * c; t1y = Math.sin(T * 5) * 0.3 * c; t2y = Math.sin(T * 5 - 1) * 0.45 * c;
        hack = c; glow = 1 + 0.9 * c; splay = 0.1 * c;
        foot[1] -= 0.1 * c; foot[3] -= 0.1 * c;
        break;
      }
      case S.STAGGER: {
        const d = Math.exp(-T * 3.2), w = Math.sin(T * 15);
        by = -0.11 * d; bz = 0.06 * d; bp = 0.19 * d; br = w * 0.14 * d;
        hp = 0.16 * d; hroll = -w * 0.1 * d;
        nx = 0.22 * d; hx = 0.38 * d; hy = Math.sin(T * 19 + 1) * 0.5 * d; hz = w * 0.3 * d; jaw = -0.07 - 0.5 * d;
        t1 = 0.45 * d; t2 = 0.4 * d; t1y = w * 0.5 * d;
        hack = d; glow = 1 + 0.7 * d * Math.sin(T * 34); splay = 0.22 * d;
        foot[1] += 0.08 * d; foot[3] -= 0.06 * d;
        // a long stun leaves it standing dazed, skull hanging
        const dz = A.smooth((T - 0.35) / 0.3) * (1 - A.smooth((T - 1.25) / 0.45));
        by -= 0.055 * dz; nx -= 0.16 * dz; hx -= 0.1 * dz; hy += Math.sin(T * 5.5) * 0.16 * dz; jaw -= 0.18 * dz; splay += 0.08 * dz;
        break;
      }
      case S.CLIMB: {
        const s = Math.sin(t * 10 + seed), c = Math.cos(t * 10 + seed);
        wIk.fill(0);
        setFree(1.75, -0.55, 0.3, -0.15, 0.55 * s, -0.45 * s);
        free[1] -= 0.45 * Math.max(0, c); free[3] -= 0.45 * Math.max(0, -c);
        by = 0; bz = -0.2; bp = 0.8; br = s * 0.07; hp = -0.12 + s * 0.08;
        nx = -0.3; hx = -0.2; jaw = -0.2; t1 = 0.9; t2 = 0.45; t1y = s * 0.3; t2y = s * 0.4;
        hack = 0.5; glow = 1.3;
        break;
      }
      case S.DYING: {
        // front legs fold first, then it keels over onto its flank, kicks twice and goes dark
        const dir = u.seed < 0.5 ? -1 : 1;
        const a = A.smooth(T / 0.3), x = A.clamp01((T - 0.18) / 0.5);
        const fallen = x < 0.78 ? (x / 0.78) ** 2 : 1 - Math.sin((x - 0.78) / 0.22 * PI) * 0.07;
        const kick = Math.sin(T * 17) * Math.exp(-T * 2.3) * fallen;
        wIk.fill(1 - A.smooth(T / 0.35));
        foot[1] += 0.12 * a; foot[3] += 0.2 * a;
        setFree(0.6 + kick * 0.45, -0.75 - kick * 0.3, 0.12 - kick * 0.5, -0.5 + kick * 0.3, 0.22, -0.2);
        by = -0.25 * a * (1 - fallen) - 0.5 * fallen; bx = -dir * 0.28 * fallen;
        bp = -0.3 * a * (1 - fallen) - 0.04 * fallen; br = dir * 1.44 * fallen;
        hp = 0.22 * fallen; hyaw = dir * 0.12 * fallen; hroll = -dir * 0.12 * fallen;
        nx = -0.3 * a * (1 - fallen) + 0.12 * fallen; ny = -dir * 0.1 * fallen; nz = -dir * 0.16 * fallen;
        hx = -0.15 * a + 0.25 * fallen + kick * 0.12; hy = -dir * 0.12 * fallen; jaw = -0.07 - 0.5 * fallen;
        t1 = 0.75 * fallen + kick * 0.3; t2 = 0.55 * fallen; t1y = -dir * 0.35 * fallen; t2y = -dir * 0.4 * fallen;
        hack = -0.4 * fallen; droop = dir * fallen;
        const out = 1 - A.smooth(T / 1.15);
        glow = 0.04 + 0.96 * out * (T < 1 && Math.sin(T * 41 + seed) > 0.35 ? 0.35 : 1.25);
        break;
      }
      case S.MOVE:
      case S.IDLE:
      default: {
        const still = 1 - k;
        const breath = Math.sin(t * 1.9 + seed), scan = Math.sin(t * 0.53 + seed) + 0.6 * Math.sin(t * 1.21 + seed * 2);
        // rotary gallop: hind pair drives, spine extends, fore pair catches, spine gathers
        const duty = 0.3, reach = 0.36 * k, lift = 0.25 * k;
        for (let i = 0; i < 4; i++) {
          const L = LEGS[i], f = frac(cyc - L.off);
          if (f < duty) foot[i * 2 + 1] = L.fz + reach * (2 * f / duty - 1);
          else {
            const s = (f - duty) / (1 - duty);
            foot[i * 2 + 1] = L.fz + reach * (1 - 2 * A.smooth(s));
            foot[i * 2] = L.fy + Math.sin(s * PI) * lift * (L.rear ? 0.85 : 1);
          }
        }
        by = k * (-0.055 + 0.055 * wave(cyc, 0.9)) + breath * 0.012 * still;
        bp = 0.12 * k * wave(cyc, 0.38) + breath * 0.008 * still;
        br = 0.035 * k * wave(cyc, 0.25) + Math.sin(t * 0.7 + seed) * 0.02 * still;
        hp = 0.22 * k * wave(cyc, 0.92);
        nx = k * (-0.1 - 0.09 * wave(cyc, 0.38)) + still * (-0.05 + breath * 0.02);
        hx = k * (0.04 + 0.08 * wave(cyc, 0.55)) + still * 0.05 * Math.sin(t * 0.9 + seed);
        ny = still * scan * 0.2; hy = still * scan * 0.24; hz = still * Math.sin(t * 0.83 + seed * 3) * 0.1;
        const growl = Math.max(0, Math.sin(t * 0.71 + seed * 5) - 0.82) * 5.5 * still;
        jaw = -0.07 - 0.16 * k * (0.5 + 0.5 * wave(cyc, 0.9)) - growl * (0.2 + 0.05 * Math.sin(t * 29));
        t1 = k * (0.2 + 0.28 * wave(cyc, 0.12)) + still * 0.05 * breath;
        t2 = k * (0.18 + 0.34 * wave(cyc, 0.28)) + still * 0.06 * Math.sin(t * 1.9 + seed - 0.8);
        t1y = still * Math.sin(t * 1.1 + seed) * 0.28 + k * 0.1 * wave(cyc, 0.5);
        t2y = still * Math.sin(t * 1.1 + seed - 1) * 0.42 + k * 0.16 * wave(cyc, 0.68);
        hack = 0.25 * k + growl * 0.7;
        glow = 1 + 0.25 * k + growl * 0.6;
        break;
      }
    }

    // the head follows the aim, shared between neck and skull
    if (u.state !== S.DYING && u.state !== S.CLIMB) {
      const yaw = clamp(u.aimYaw || 0, -1.1, 1.1), pitch = clamp(u.aimPitch || 0, -0.7, 0.7);
      ny += yaw * 0.42; hy += yaw * 0.42; nx += pitch * 0.3; hx += pitch * 0.38;
    }
    const flinch = A.flinch(u);
    bp += flinch * 0.07; hx += flinch * 0.2; hack += flinch * 0.5;
    const bite = A.recoil(u);
    jaw *= 1 - bite; bz -= bite * 0.06;
    if (u.hp < 0.35 && u.state !== S.DYING) glow *= Math.sin(t * 23 + seed) * Math.sin(t * 7.3) > 0.45 ? 0.45 : 1.1;

    p.rot('body', bp, byaw, br);
    p.move('body', bx, by, bz);
    p.rot('hips', hp, hyaw, hroll);
    p.rot('neck', nx, ny, nz);
    p.move('neck', 0, 0, lunge);
    p.rot('head', hx, hy, hz);
    p.rot('jaw', Math.min(0.02, jaw), 0, 0);
    p.rot('tail1', t1, t1y, 0);
    p.rot('tail2', t2, t2y, 0);
    p.rot('hackle', -0.3 * hack, 0, 0);
    p.move('hackle', 0, 0.035 * hack, 0.015 * hack);
    p.glowAll(glow);
    if (u.lost('head')) p.hide('head');
    if (u.lost('core')) p.glow('body', 0.08);

    // legs: keep the paws where the gait wants them, whatever the body is doing
    const cb = Math.cos(-bp), sb = Math.sin(-bp), ch = Math.cos(-hp), sh = Math.sin(-hp);
    for (let i = 0; i < 4; i++) {
      const L = LEGS[i], w = wIk[i];
      let a = free[i * 2], b = free[i * 2 + 1];
      if (w > 0.001) {
        const wy = foot[i * 2] - BODY[1] - by, wz = foot[i * 2 + 1] - BODY[2] - bz;
        let ly = wy * cb - wz * sb + BODY[1], lz = wy * sb + wz * cb + BODY[2];
        if (L.rear) {
          const ry = ly - HIPS[1], rz = lz - HIPS[2];
          ly = ry * ch - rz * sh + HIPS[1]; lz = ry * sh + rz * ch + HIPS[2];
        }
        solve(L, ly, lz);
        a += (ik[0] - a) * w; b += (ik[1] - b) * w;
      }
      p.rot(L.up, a, 0, L.side * splay - br * 0.6 * w + (droop ? (L.side * droop > 0 ? -0.5 : 0.08) * droop : 0));
      p.rot(L.lo, b, 0, 0);
    }
  },

  custom(name, args, ctx) {
    if (!ctx?.fx || !ctx.partPoint) return;
    if (name === 'bite') {
      const at = ctx.partPoint('head', [0, 0.9, -1.1]);
      if (at) ctx.fx.sparks?.(at[0], at[1], at[2], 10, { speed: 4, size: 0.05, life: 0.3 });
    } else if (name === 'land' || name === 'leap') {
      const at = ctx.partPoint('body', [0, 0.05, 0]);
      if (at) ctx.fx.emit?.('dust', at, {});
    }
  },

  frame(u, dt, ctx) {
    // a badly hurt hound spits sparks from its core cage
    if (u.hp >= 0.35 && u.state !== K.anim.STATE.DYING) return;
    if (u.dist > 60 || !ctx?.fx?.sparks || !ctx.partPoint || !u.data) return;
    const d = u.data;
    d.spark = (d.spark ?? 0.15) - dt;
    if (d.spark > 0 || (u.state === K.anim.STATE.DYING && u.stateTime > 1.2)) return;
    d.spark = 0.25 + Math.random() * 0.55;
    const at = ctx.partPoint('body', [0, 1.15, -0.45]);
    if (at) ctx.fx.sparks(at[0], at[1], at[2], 5, { speed: 3, size: 0.045, life: 0.35 });
  },
};
