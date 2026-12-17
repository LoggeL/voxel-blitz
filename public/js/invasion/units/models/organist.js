// ORGANIST: six-legged siege organ of the Iron Choir. A shingled ceramic carapace on six high-kneed legs, twin
// stacked cannons at the front and a fan of brass organ pipes on its back in two hinged leaves. The weak core, a
// burning orb in a brass cage, sits inside the fan and only shows once the leaves swing open.
import { kit as K } from '../kit.js';

const THREE = K.THREE;
const PI = Math.PI;
const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const { smooth, bump, clamp01 } = K.anim;
const frac = x => x - Math.floor(x);
const backOut = x => { const t = clamp01(x) - 1; return 1 + t * t * (2.6 * t + 1.6); };

const BODY_PIVOT = [0, 2.6, 0];
const CORE = [0, 4.74, 0.08];
const LEAF_PIVOT = [1.2, 3.9, 1.3];
const PIPE_BASE = 4.16;
const FLASH0 = [0, 6.0, 1.28];
// The cheek cannons (hinge at the trunnion). The right muzzle is where the server lobs from; the left is its mirror.
const CANNON_X = 1.24, CANNON_MUZZLE = [CANNON_X, 3.5, -4.95];

const STRIDE = 2.5, DUTY = 0.56, LIFT = 0.66;
// The volley timing comes from the def (shared with the behavior); these are the fallbacks.
const SHELL_GAP = 0.45, SHELLS = 6;
/** Index of the shell that left last at `T` seconds into ATTACK (-1 before the first) and the time since. */
const volleyOut = { idx: -1, since: 0 };
function volleyAt(u, T) {
  const v = u.def?.volley, lead = (v?.leadMs ?? 450) / 1000, gap = (v?.gapMs ?? 450) / 1000, shells = v?.shells ?? SHELLS;
  const idx = T < lead ? -1 : Math.floor((T - lead) / gap);
  volleyOut.idx = idx < shells ? idx : -1;
  volleyOut.since = idx < 0 ? 0 : T - lead - idx * gap;
  return volleyOut;
}

// Pipes of the right leaf (the left one is its mirror): x, z, top, radius, side the organ mouth faces.
const PIPES = [
  [0.16, 1.3, 6.4, 0.155, 'back'], [0.48, 1.29, 6.1, 0.15, 'back'], [0.8, 1.25, 5.78, 0.145, 'back'], [1.1, 1.14, 5.46, 0.138, 'back'],
  [0.17, -0.5, 5.3, 0.135, 'front'], [0.5, -0.47, 5.1, 0.13, 'front'], [0.82, -0.36, 4.9, 0.122, 'front'],
  [1.2, 0.72, 5.56, 0.135, 'side'], [1.23, 0.16, 5.28, 0.128, 'side'],
].map(([x, z, top, r, face]) => {
  const splay = -x * 0.085, h = top - PIPE_BASE;
  return { x, z, top, r, face, splay, h, mouth: [x - Math.sin(splay) * h, PIPE_BASE + Math.cos(splay) * h, z] };
});
// The back pipe that fires shell n: the one nearest to where the server launches it from.
const SALVO = [{ side: -1, i: 3 }, { side: 1, i: 0 }, { side: 1, i: 3 }, { side: -1, i: 1 }, { side: 1, i: 1 }, { side: -1, i: 2 }];

// Legs: hip and foot at rest; the knee sits high in the same vertical plane. tri = tripod group.
const LEGS = [
  { tag: 'FR', hip: [1.38, 2.42, -1.5], foot: [2.74, 0, -2.74], tri: 0 },
  { tag: 'FL', hip: [-1.38, 2.42, -1.5], foot: [-2.74, 0, -2.74], tri: 1 },
  { tag: 'MR', hip: [1.6, 2.36, 0.15], foot: [2.98, 0, 0.2], tri: 1 },
  { tag: 'ML', hip: [-1.6, 2.36, 0.15], foot: [-2.98, 0, 0.2], tri: 0 },
  { tag: 'RR', hip: [1.38, 2.42, 1.62], foot: [2.72, 0, 2.7], tri: 0 },
  { tag: 'RL', hip: [-1.38, 2.42, 1.62], foot: [-2.72, 0, 2.7], tri: 1 },
].map((spec, n) => {
  const { hip, foot } = spec;
  const reach = Math.hypot(foot[0] - hip[0], foot[2] - hip[2]);
  const dx = (foot[0] - hip[0]) / reach, dz = (foot[2] - hip[2]) / reach;
  const kr = 0.92, ky = 0.97;
  const knee = [hip[0] + dx * kr, hip[1] + ky, hip[2] + dz * kr];
  return {
    ...spec, n, knee, dx, dz, nx: -dz, nz: dx, az: Math.atan2(-dz, dx),
    l1: Math.hypot(kr, ky), l2: Math.hypot(reach - kr, foot[1] - knee[1]),
    t1: Math.atan2(ky, kr), t2: Math.atan2(foot[1] - knee[1], reach - kr),
    upper: `femur${spec.tag}`, lower: `tibia${spec.tag}`,
  };
});

// ---- geometry -----------------------------------------------------------------------------------------------

/** Flat brass cross, 24 triangles, long axis +Y, face +Z before `rot`. */
function cross(geo, size, at, rot, d = 0.05) {
  const t = size * 0.2;
  const parts = [geo.box(t, size, d, { mat: 'brass', bevel: 0 }), geo.box(size * 0.66, t, d, { mat: 'brass', bevel: 0 })];
  parts[1].translate(0, size * 0.16, 0);
  const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rot[0] || 0, rot[1] || 0, rot[2] || 0, 'YXZ')).setPosition(at[0], at[1], at[2]);
  for (const g of parts) g.applyMatrix4(m);
  return parts;
}

/** One shingle of the carapace: a band of an ellipsoid shell around the long axis, over the top and flanks. */
function shingle(geo, t0, t1, s, mat = 'ceramic') {
  return geo.sphere(1, { mat, seg: [14, 3], phi: [PI - 0.34, PI + 0.68], theta: [t0, t1 - t0],
    scale: [1.76 * s, 2.5 * s, 1.06 * s], rot: [PI / 2, 0, 0], at: [0, 2.7, 0] });
}

/** Turn a kit geometry inside out (the underside of an open shell). */
function insideOut(g) {
  const a = g.index.array, n = g.getAttribute('normal').array;
  for (let i = 0; i < a.length; i += 3) { const t = a[i + 1]; a[i + 1] = a[i + 2]; a[i + 2] = t; }
  for (let i = 0; i < n.length; i++) n[i] = -n[i];
  return g;
}

/** Brass trim along a shingle edge. */
function trim(geo, theta, s) {
  const k = Math.sin(theta);
  const g = geo.torus(1, 0.03, { mat: 'brass', axis: 'z', arc: PI + 0.68, seg: 12, tubeSeg: 3 });
  g.rotateZ(-0.34);
  g.scale(1.77 * s * k, 1.07 * s * k, 1.3);
  g.translate(0, 2.7, Math.cos(theta) * 2.5 * s);
  return g;
}

/** Twin stacked cannons on an armoured cheek. A part of their own, so they can be shot off. */
function cannonGeometry(geo, sx) {
  const x = sx * CANNON_X;
  return [
    geo.box(0.72, 1.0, 1.4, { at: [x, 3.28, -1.98], bevel: 0.26 }),
    geo.cyl(0.4, 0.82, { mat: 'brass', axis: 'x', at: [x, 3.28, -1.62], seg: 10 }),
    geo.cyl(0.175, 2.4, { mat: 'ceramic', axis: 'z', at: [x, 3.5, -3.55], seg: 9 }),
    geo.cyl(0.225, 0.17, { mat: 'brass', axis: 'z', at: [x, 3.5, -3.1], seg: 9 }),
    geo.cyl(0.225, 0.17, { mat: 'brass', axis: 'z', at: [x, 3.5, -3.9], seg: 9 }),
    geo.cyl(0.265, 0.42, { mat: 'brass', axis: 'z', at: [x, 3.5, -4.72], seg: 10, r2: 0.235 }),
    geo.cyl(0.155, 0.06, { mat: 'dark', axis: 'z', at: [x, 3.5, -4.95], seg: 8 }),
    geo.cyl(0.14, 1.8, { mat: 'steel', axis: 'z', at: [x, 3.04, -3.28], seg: 8 }),
    geo.cyl(0.2, 0.32, { mat: 'brass', axis: 'z', at: [x, 3.04, -4.2], seg: 8 }),
    geo.cyl(0.115, 0.06, { mat: 'dark', axis: 'z', at: [x, 3.04, -4.38], seg: 6 }),
    cross(geo, 0.56, [sx * 1.62, 3.32, -2.14], [0, sx * PI / 2, 0], 0.05),
    geo.box(0.06, 0.1, 0.7, { mat: 'amber', at: [sx * 1.61, 2.94, -2.05], bevel: 0 }),
  ];
}

function bodyGeometry(geo) {
  const out = [
    geo.sphere(1, { mat: 'steel', seg: [12, 8], scale: [1.56, 0.82, 2.28], at: [0, 2.48, 0] }),
    shingle(geo, 0.1 * PI, 0.345 * PI, 1.0), shingle(geo, 0.32 * PI, 0.545 * PI, 1.03, 'shade'),
    shingle(geo, 0.52 * PI, 0.735 * PI, 1.06), shingle(geo, 0.71 * PI, 0.895 * PI, 1.085, 'shade'),
    trim(geo, 0.345 * PI, 1.012), trim(geo, 0.545 * PI, 1.042), trim(geo, 0.735 * PI, 1.072),
    // Gothic face with a burning amber window.
    geo.arch(1.6, 1.82, 0.56, { at: [0, 1.95, -2.3], bevel: 0.09 }),
    geo.arch(1.28, 1.52, 0.14, { mat: 'brass', at: [0, 2.06, -2.6], frame: 0.11, bevel: 0.02 }),
    geo.arch(1.06, 1.3, 0.1, { mat: 'amber', tint: 0.72, at: [0, 2.16, -2.6], bevel: 0.015 }),
    geo.box(0.08, 1.24, 0.08, { mat: 'dark', at: [0, 2.78, -2.67], bevel: 0 }),
    geo.box(1.04, 0.08, 0.08, { mat: 'dark', at: [0, 2.68, -2.67], bevel: 0 }),
    cross(geo, 0.62, [0, 4.02, -2.3], [-0.2, 0, 0], 0.1),
    // Lower furnace grille.
    geo.box(1.34, 0.5, 0.56, { mat: 'dark', at: [0, 1.72, -2.02], bevel: 0.14 }),
    geo.box(1.46, 0.09, 0.6, { mat: 'brass', at: [0, 1.98, -2.02], bevel: 0 }),
  ];
  for (let i = -2; i <= 2; i++) out.push(geo.box(0.11, 0.3, 0.1, { mat: 'amber', tint: 0.75, at: [i * 0.24, 1.7, -2.31], bevel: 0 }));

  // Flank skirts with oxblood banners.
  for (const sx of [1, -1]) {
    for (const z of [-0.7, 0.92]) {
      out.push(
        geo.plate(0.82, 0.7, 0.1, { bend: 0.5, rot: [0, -sx * PI / 2, 0], at: [sx * 1.88, 2.48, z] }),
        geo.box(0.1, 0.09, 0.72, { mat: 'brass', at: [sx * 1.96, 2.16, z], bevel: 0 }),
        geo.box(0.05, 0.98, 0.56, { mat: 'cloth', at: [sx * 1.98, 1.66, z], rot: [0, 0, sx * 0.07], bevel: 0 }),
        geo.cone(0.3, 0.32, { mat: 'cloth', seg: 4, at: [sx * 2.02, 1.01, z], rot: [PI, PI / 4, 0], scale: [0.13, 1, 1.3] }),
        cross(geo, 0.6, [sx * 2.03, 1.72, z], [0, sx * PI / 2, 0], 0.04),
      );
    }
  }

  // Hip sockets under ceramic shoulder caps.
  for (const L of LEGS) {
    const inward = [L.hip[0] - L.dx * 0.5, L.hip[1], L.hip[2] - L.dz * 0.5];
    out.push(geo.tube(inward, L.hip, 0.3, { mat: 'dark', seg: 6 }),
      geo.lathe([[0.45, 0], [0.42, 0.16], [0.26, 0.3], [0.001, 0.34]], { seg: 7, at: [L.hip[0], L.hip[1] + 0.2, L.hip[2]] }));
  }

  // Organ bellows at the stern.
  for (let i = 0; i < 4; i++) {
    out.push(geo.cyl(i % 2 ? 0.58 : 0.76, 0.14, { mat: i % 2 ? 'brass' : 'dark', axis: 'z', at: [0, 2.72, 2.28 + i * 0.125], seg: 10 }));
  }
  out.push(geo.box(1.2, 1.15, 0.12, { at: [0, 2.72, 2.78], bevel: 0.05 }), cross(geo, 0.82, [0, 2.72, 2.87], [0, 0, 0], 0.06));

  // Core well: dark pedestal, burning orb, brass cage.
  out.push(
    geo.lathe([[1.02, 0], [1.04, 0.14], [0.82, 0.32], [0.55, 0.42], [0.001, 0.45]], { mat: 'dark', seg: 12, at: [0, 3.64, CORE[2]] }),
    geo.torus(0.6, 0.07, { mat: 'amber', at: [0, 4.06, CORE[2]], seg: 14, tubeSeg: 3 }),
    geo.sphere(0.6, { mat: 'core', tint: 0.58, at: CORE, seg: [14, 10] }),
    geo.torus(0.65, 0.04, { mat: 'brass', at: CORE, seg: 16, tubeSeg: 3 }),
    geo.cone(0.12, 0.42, { mat: 'brass', at: [0, CORE[1] + 0.8, CORE[2]], seg: 6 }),
  );
  for (let i = 0; i < 3; i++) {
    const g = geo.torus(0.65, 0.04, { mat: 'brass', axis: 'x', seg: 16, tubeSeg: 3 });
    g.rotateY(i * PI / 3 + 0.5);
    g.translate(CORE[0], CORE[1], CORE[2]);
    out.push(g);
  }
  // Pipe stumps: all that is left once the fan is shot off.
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * PI * 2 + 0.3, h = 0.3 + (i % 3) * 0.13;
    out.push(geo.cyl(0.14, h, { mat: 'brass', tint: 0.5, seg: 5, rot: [0.28 * Math.sin(a), 0, -0.28 * Math.cos(a)],
      at: [Math.cos(a) * 1.0, 3.86 + h / 2, CORE[2] + Math.sin(a) * 0.82] }));
  }
  return K.merge(out);
}

function pipeGeometry(geo, P) {
  const { r, h } = P;
  const mouth = P.face === 'back' ? [0, 0.46, r * 0.9] : P.face === 'front' ? [0, 0.46, -r * 0.9] : [r * 0.9, 0.46, 0];
  const g = K.merge([
    geo.cyl(r * 0.42, 0.28, { mat: 'dark', at: [0, -0.1, 0], r2: r, seg: 6, open: true }),
    geo.cyl(r, h - 0.02, { mat: 'brass', at: [0, (h - 0.02) / 2 + 0.03, 0], seg: 9, open: true }),
    geo.cyl(r * 1.24, 0.18, { mat: 'brass', tint: 1.18, at: [0, h - 0.11, 0], seg: 9 }),
    geo.cyl(r * 0.92, 0.06, { mat: 'amber', at: [0, h - 0.005, 0], seg: 8 }),
    geo.box(P.face === 'side' ? r * 0.5 : r * 1.25, 0.17, P.face === 'side' ? r * 1.25 : r * 0.5, { mat: 'dark', bevel: 0, at: mouth }),
  ]);
  g.rotateZ(P.splay);
  g.translate(P.x, PIPE_BASE, P.z);
  return g;
}

/** Right leaf of the fan: windchest, shields that hide the core, and nine pipes. */
function leafGeometry(geo) {
  const out = [
    geo.box(1.36, 0.34, 2.0, { at: [0.7, 3.99, 0.42], bevel: 0.12 }),
    geo.box(1.4, 0.07, 2.04, { mat: 'brass', at: [0.7, 4.15, 0.42], bevel: 0 }),
    // gothic front shield half
    geo.arch(1.08, 1.34, 0.14, { point: 0.75, at: [0.57, 4.12, -0.74], rot: [0, -0.24, 0], bevel: 0.035 }),
    cross(geo, 0.66, [0.59, 4.66, -0.83], [0, -0.24, 0], 0.06),
    // half of the dome that shuts over the core
    geo.sphere(0.9, { mat: 'ceramic', seg: [7, 4], phi: [PI / 2, PI], theta: [0, PI * 0.56], scale: [1.04, 0.97, 1.06], at: [0, 4.62, 0.12] }),
    insideOut(geo.sphere(0.88, { mat: 'dark', seg: [5, 3], phi: [PI / 2, PI], theta: [0, PI * 0.56], scale: [1.04, 0.97, 1.06], at: [0, 4.62, 0.12] })),
    geo.torus(0.915, 0.035, { mat: 'brass', axis: 'x', seg: 12, tubeSeg: 3, scale: [1, 0.97, 1.06], at: [0.035, 4.62, 0.12] }),
    // flank shield
    geo.plate(1.42, 0.84, 0.1, { bend: 0.5, at: [1.37, 4.54, 0.42], rot: [0, -PI / 2, 0] }),
    cross(geo, 0.6, [1.51, 4.55, 0.42], [0, PI / 2, 0], 0.05),
    geo.cyl(0.14, 0.9, { mat: 'dark', axis: 'z', at: [1.2, 3.9, 1.2], seg: 6 }),
    // rails binding the pipes
    geo.tube([0.04, 5.1, 1.47], [1.2, 4.9, 1.32], 0.055, { mat: 'brass', seg: 5 }),
    geo.tube([0.06, 4.78, 1.49], [1.2, 4.62, 1.34], 0.04, { mat: 'dark', seg: 5 }),
    geo.tube([1.39, 5.03, 0.95], [1.39, 4.96, -0.1], 0.045, { mat: 'brass', seg: 5 }),
  ];
  for (const P of PIPES) out.push(pipeGeometry(geo, P));
  return K.merge(out);
}

function flashGeometry(geo) {
  const [x, y, z] = FLASH0;
  return K.merge([
    geo.sphere(0.36, { mat: 'flame', seg: [8, 6], at: [x, y + 0.12, z] }),
    geo.cone(0.36, 1.2, { mat: 'flame', seg: 7, at: [x, y + 0.7, z] }),
    geo.cone(0.22, 0.8, { mat: 'flame', seg: 6, tint: 1.6, at: [x, y + 0.5, z] }),
  ]);
}

function legGeometry(geo, L) {
  const { hip, knee, foot, dx, dz, nx, nz } = L;
  const mix = (t, k = 0, y = 0) => [hip[0] + (knee[0] - hip[0]) * t + dx * k, hip[1] + (knee[1] - hip[1]) * t + y, hip[2] + (knee[2] - hip[2]) * t + dz * k];
  const side = (p, k) => [p[0] + nx * k, p[1], p[2] + nz * k];
  const upper = K.merge([
    geo.sphere(0.33, { mat: 'brass', seg: [8, 6], at: hip }),
    geo.tube(hip, knee, 0.15, { mat: 'steel', seg: 6 }),
    geo.limb(mix(0.24, -0.07, 0.13), mix(0.78, -0.12, 0.15), 0.28, { mat: 'ceramic', r2: 0.22, seg: 7 }),
    geo.tube(mix(0.08, 0.08, -0.34), mix(0.56, 0.12, -0.22), 0.095, { mat: 'dark', seg: 5 }),
    geo.tube(mix(0.5, 0.11, -0.24), mix(0.9, 0.07, -0.12), 0.058, { mat: 'brass', seg: 5 }),
  ]);

  // Shin: a flared ceramic greave along foot -> knee, brass spur below.
  const u = new THREE.Vector3(knee[0] - foot[0], knee[1] - foot[1], knee[2] - foot[2]);
  const len = u.length();
  u.normalize();
  const rot = [Math.acos(u.y), Math.atan2(u.x, u.z), 0];
  const along = s => [foot[0] + u.x * s, foot[1] + u.y * s, foot[2] + u.z * s];
  const k = len / 3.6;
  const greave = [[0.001, 0.5], [0.13, 0.5], [0.18, 0.78], [0.27, 1.45], [0.35, 2.2], [0.39, 2.72], [0.33, 3.08], [0.001, 3.24]]
    .map(([r, y]) => [r, y * k]);
  const spur = [[0.001, -0.02], [0.07, 0.04], [0.15, 0.3], [0.2, 0.5], [0.21, 0.58], [0.001, 0.66]].map(([r, y]) => [r, y * k]);
  // Outward face of the shin, for the cross.
  const side3 = new THREE.Vector3(nx, 0, nz);
  const out = new THREE.Vector3().crossVectors(side3, u).normalize();
  if (out.x * dx + out.z * dz < 0) out.negate();
  const s = 2.3 * k, c = along(s);
  const basis = new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(u, out), u, out)
    .setPosition(c[0] + out.x * 0.385, c[1] + out.y * 0.385, c[2] + out.z * 0.385);
  const mark = cross(geo, 0.66, [0, 0, 0], [0, 0, 0], 0.06);
  for (const g of mark) g.applyMatrix4(basis);
  const lower = K.merge([
    geo.tube(side(knee, -0.29), side(knee, 0.29), 0.27, { mat: 'brass', seg: 10 }),
    geo.tube(side(knee, -0.34), side(knee, 0.34), 0.17, { mat: 'shade', seg: 6 }),
    geo.lathe([[0.37, 0], [0.35, 0.17], [0.21, 0.31], [0.001, 0.37]], { seg: 7, at: [knee[0], knee[1] + 0.08, knee[2]] }),
    geo.tube(knee, along(0.6), 0.1, { mat: 'steel', seg: 5 }),
    geo.lathe(greave, { mat: 'ceramic', seg: 8, scale: [0.82, 1, 1], rot, at: foot }),
    geo.lathe(spur, { mat: 'brass', seg: 6, scale: [0.85, 1, 1], rot, at: foot }),
    geo.torus(0.22, 0.045, { mat: 'brass', seg: 8, tubeSeg: 3, scale: [0.84, 1, 1], rot, at: along(1.02 * k) }),
    mark,
  ]);
  return [upper, lower];
}

// ---- animation ----------------------------------------------------------------------------------------------

const _q = new THREE.Quaternion(), _qa = new THREE.Quaternion(), _qi = new THREE.Quaternion();
const _e = new THREE.Euler(), _n = new THREE.Vector3(), _v = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0), FWD = new THREE.Vector3(0, 0, 1);

/** Two-bone IK: put the foot of `L` on the body-space point (tx, ty, tz), knee up. */
function solveLeg(p, L, tx, ty, tz) {
  const vx = tx - L.hip[0], vy = ty - L.hip[1], vz = tz - L.hip[2];
  const r = Math.hypot(vx, vz);
  let yaw = 0;
  if (r > 1e-4) { yaw = Math.atan2(-vz, vx) - L.az; yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw)); }
  const raw = Math.hypot(r, vy) || 1e-3;
  const D = clamp(raw, Math.abs(L.l1 - L.l2) + 0.05, L.l1 + L.l2 - 0.02);
  const rr = r * D / raw, hh = vy * D / raw;
  const a = Math.atan2(hh, rr) + Math.acos(clamp((L.l1 * L.l1 + D * D - L.l2 * L.l2) / (2 * L.l1 * D), -1, 1));
  const b = Math.atan2(hh - L.l1 * Math.sin(a), rr - L.l1 * Math.cos(a));
  const th1 = a - L.t1, th2 = b - L.t2 - th1;
  _n.set(L.nx, 0, L.nz);
  _q.setFromAxisAngle(UP, yaw).multiply(_qa.setFromAxisAngle(_n, th1));
  _e.setFromQuaternion(_q, 'YXZ');
  p.rot(L.upper, _e.x, _e.y, _e.z);
  _e.setFromQuaternion(_qa.setFromAxisAngle(_n, th2), 'YXZ');
  p.rot(L.lower, _e.x, _e.y, _e.z);
}

function poseLeaf(p, name, side, open, raise, tilt, roll, kick) {
  p.rot(name, tilt - kick * 0.05, -side * 0.42 * open, -side * (0.27 * open + roll));
  p.move(name, side * 0.12 * open, raise - kick * 0.13, 0);
}

function pose(p, u, t) {
  const A = K.anim, S = A.STATE;
  const st = u.state, T = u.stateTime, ts = t + u.seed * 17.3;
  const broken = u.lost('pipes');
  const g = A.gait(u, STRIDE);
  let k = st === S.DYING ? 0 : g.k;
  if (st === S.WINDUP || st === S.ATTACK || st === S.SPECIAL || st === S.SPECIAL2) k *= 1 - smooth(T / 0.4);
  const still = 1 - k;

  let bx = 0, by = 0, bz = 0, mx = 0, my = 0, mz = 0;
  let spread = 0, open = 0, raise = 0, tilt = 0, roll = 0, rollR = 0, rollL = 0;
  let leafGlow = 0.3, bodyGlow = 1, fire = -1, env = 0, kickR = 0, kickL = 0;
  let tuck = 0, climb = 0, fall = 0, stamp = -1, unstamp = -1, kicking = -1;

  // Idle breathing and the heavy gait.
  my += Math.sin(ts * 0.9) * 0.055 * still;
  bx += Math.sin(ts * 0.9 + 1.1) * 0.012 * still;
  bz += Math.sin(ts * 0.53) * 0.014 * still;
  roll += Math.sin(ts * 1.3) * 0.012;
  raise += Math.sin(ts * 0.9 - 0.8) * 0.03 * still;
  if (k > 0) {
    my += (Math.abs(g.s) * 0.13 - 0.08) * k;
    bx += Math.cos(g.ph * 2) * 0.022 * k;
    by += g.s * 0.028 * k;
    bz += g.c * 0.032 * k;
    roll += Math.sin(g.ph - 0.9) * 0.04 * k;
    raise += Math.sin(g.ph * 2 - 1.3) * 0.055 * k;
    tilt += Math.sin(g.ph * 2 - 1.6) * 0.03 * k;
  }
  by += clamp(u.aimYaw, -0.55, 0.55) * 0.3 * (0.5 + 0.5 * still);
  bx += clamp(u.aimPitch, -0.3, 0.5) * 0.12;

  switch (st) {
    case S.WINDUP: {
      // 2.6 s: rear up, stab the feet in one tripod after the other, sink, raise the fan.
      const dig = smooth((T - 1.0) / 0.9);
      my += 0.2 * bump(T / 0.6) - 0.46 * dig;
      bx += 0.07 * dig - 0.05 * bump(T / 0.6);
      spread = 0.34 * smooth((T - 0.25) / 1.2);
      stamp = T;
      raise += 0.36 * backOut((T - 1.6) / 0.85);
      tilt += -0.14 * smooth((T - 1.65) / 0.8);
      open = 0.025 * smooth((T - 1.8) / 0.6);
      leafGlow = 0.3 + 1.4 * smooth(T / 2.5);
      bodyGlow = 1 + 0.4 * smooth(T / 2.5);
      const tremor = smooth((T - 1.7) / 0.8) * 0.012;
      mx += Math.sin(T * 41) * tremor; roll += Math.sin(T * 33) * tremor;
      break;
    }
    case S.SPECIAL: {
      // The fan unfolds off the core, then the charge builds until it shakes.
      const o = backOut((T - 0.1) / 0.85), oc = clamp01(o), charge = smooth(T / 3);
      open = o;
      // It heaves up off its planted crouch to present the orb.
      my += -0.46 + 0.38 * oc + Math.sin(T * 2.2) * 0.04;
      bx += 0.04;
      spread = 0.34;
      raise += 0.36 - 0.16 * oc;
      tilt += -0.14 + 0.19 * oc;
      const tremor = 0.004 + 0.016 * charge * charge;
      mx += Math.sin(T * 37) * tremor; roll += Math.sin(T * 1.7) * 0.02 * oc + Math.sin(T * 29) * tremor;
      leafGlow = 0.6 + 1.6 * charge * (0.75 + 0.25 * Math.sin(T * 6));
      bodyGlow = 0.95 + oc * (0.2 + 0.3 * charge + 0.18 * Math.sin(T * (4 + 2 * charge)));
      break;
    }
    case S.ATTACK: {
      if (broken) {
        // Silenced: it rams and kicks the wall with its front legs.
        kicking = T;
        my -= 0.12; bx += 0.07 * Math.sin(T * 5.2); mz -= 0.3 * Math.abs(Math.sin(T * 2.6)); spread = 0.16;
        break;
      }
      // The fan slams shut over the core, then fires pipe by pipe.
      const shut = smooth(T / 0.4);
      const shot = volleyAt(u, T);
      if (shot.idx >= 0) {
        env = Math.exp(-shot.since * 6.5);
        fire = shot.idx % SALVO.length;
        const side = SALVO[fire].side;
        if (side > 0) { kickR = env; rollR = 0.05 * env; } else { kickL = env; rollL = 0.05 * env; }
        bz += -side * 0.022 * env;
      }
      open = 1 - 0.975 * shut;
      raise += 0.2 + 0.16 * shut;
      tilt += 0.05 - 0.24 * shut;
      my += -0.46 + 0.38 * (1 - shut) - 0.11 * env;
      mz += 0.14 * env;
      bx += 0.07 + 0.04 * env;
      spread = 0.34;
      leafGlow = 0.8 + 2.4 * env;
      bodyGlow = 1.2 + 0.5 * env;
      break;
    }
    case S.SPECIAL2: {
      // 2.2 s: the pipes drop back into their seats, then the legs unplant and lift the hull.
      const down = smooth(T / 0.8), rise = smooth((T - 0.8) / 1.1);
      open = 0.025 * (1 - down);
      raise += 0.36 * (1 - down) - 0.06 * bump((T - 0.7) / 0.4);
      tilt += -0.19 * (1 - down);
      my += -0.46 * (1 - rise) - 0.07 * bump((T - 0.72) / 0.45);
      bx += 0.07 * (1 - rise);
      spread = 0.34 * (1 - smooth((T - 0.9) / 1.05));
      unstamp = T;
      leafGlow = 0.3 + 0.6 * (1 - down);
      bodyGlow = 1 + 0.25 * (1 - down);
      break;
    }
    case S.STAGGER: {
      // Misfire: the charge cooks off under the fan and the whole organ sags and rattles.
      const e = Math.exp(-T * 1.6), rec = smooth((T - 2.6) / 0.9), jolt = Math.exp(-T * 2.4);
      bx += 0.19 * jolt; mz += 0.3 * jolt;
      my += (-0.4 - 0.35 * bump(T / 0.7)) * (1 - 0.6 * rec);
      bz += Math.sin(T * 10.5) * 0.1 * e + 0.07 * smooth(T / 0.5) * (1 - rec);
      roll += Math.sin(T * 15) * 0.09 * e;
      tilt += Math.sin(T * 12 + 1) * 0.08 * e;
      open = 0.75 * Math.exp(-T * 0.9);
      spread = 0.3 * (1 - 0.5 * rec);
      bodyGlow = 0.6 + 0.6 * e * Math.abs(Math.sin(T * 19));
      leafGlow = 0.4 + 1.5 * e * Math.abs(Math.sin(T * 13));
      break;
    }
    case S.JUMP:
      tuck = 1; bx += clamp(u.vy * 0.015, -0.2, 0.2); raise -= 0.08;
      break;
    case S.CLIMB:
      climb = 1; bx += 0.32; my += 0.12;
      break;
    case S.DYING: {
      const shake = bump(T / 0.45);
      fall = smooth((T - 0.38) / 1.15);
      const fall2 = fall * fall;
      const settle = T > 1.5 ? Math.exp(-(T - 1.5) * 3.6) * Math.sin((T - 1.5) * 9.5) * 0.1 : 0;
      const lean = u.seed < 0.5 ? 1 : -1;
      my += 0.22 * shake - 1.42 * fall2 + settle;
      bx += 0.15 * shake - 0.17 * fall;
      bz += lean * 0.2 * smooth((T - 0.75) / 1.1) + Math.sin(T * 24) * 0.035 * shake;
      spread = 0.8 * fall;
      open = 0.55 * smooth((T - 0.15) / 0.6);
      const flop = smooth((T - 0.95) / 1.0);
      rollR = (lean > 0 ? 0.3 : 0.62) * flop; rollL = (lean > 0 ? 0.62 : 0.3) * flop;
      tilt += 0.22 * flop; raise -= 0.22 * flop;
      const life = 1 - smooth(T / 2.2);
      p.glowAll(Math.max(0.05, life * (0.65 + 0.35 * Math.sin(T * 23) * Math.sin(T * 7.3 + 1))));
      leafGlow = 1.2; bodyGlow = 1.4;
      break;
    }
    default: break;
  }

  // The ringed leg stomp: rear up on four legs, slam the front pair down.
  const d = u.data;
  // Each cannon kicks back when the behavior's 'cannon' event says it lobbed a shell (0 = left).
  for (let i = 0; i < 2; i++) {
    if (d.organCannonReq?.[i]) { d.organCannonReq[i] = false; (d.organCannonAt ??= [])[i] = u.age; }
    const since = u.age - (d.organCannonAt?.[i] ?? -9);
    p.move(i ? 'cannonR' : 'cannonL', 0, 0, since >= 0 && since < 0.7 ? 0.4 * Math.exp(-since * 6) : 0);
  }
  if (d.organStompReq) { d.organStompReq = false; d.organStompAt = u.age; }
  let rear = 0;
  if (d.organStompAt !== undefined && st !== S.DYING && st !== S.STAGGER) {
    const since = u.age - d.organStompAt;
    if (since >= 0 && since < 2) {
      rear = smooth(since / 0.8) * (1 - smooth((since - 0.98) / 0.14));
      const slam = since > 1.1 ? Math.exp(-(since - 1.1) * 5) : 0;
      bx += 0.2 * rear - 0.06 * slam;
      my += 0.25 * rear - 0.18 * slam;
      roll += Math.sin(since * 21) * 0.05 * slam;
    }
  }

  const flinch = A.flinch(u);
  bx += flinch * 0.035; my -= flinch * 0.07; roll += flinch * 0.025 * Math.sin(ts * 31);
  if (st !== S.ATTACK && st !== S.SPECIAL2 && st !== S.DYING) {
    const kick = A.recoil(u, 6);
    mz += kick * 0.22; bx += kick * 0.04; my -= kick * 0.06;
  }

  if (broken) {
    p.hide('pipesR'); p.hide('pipesL');
    bodyGlow *= 0.16 + 0.42 * Math.abs(Math.sin(ts * 6.7) * Math.sin(ts * 2.3));
  }

  p.rot('body', bx, by, bz);
  p.move('body', mx, my, mz);
  p.glow('body', bodyGlow);

  poseLeaf(p, 'pipesR', 1, open, raise, tilt, roll + rollR, kickR);
  poseLeaf(p, 'pipesL', -1, open, raise, tilt, rollL - roll, kickL);
  p.glow('pipesR', fire >= 0 && kickR === 0 ? 0.55 : leafGlow);
  p.glow('pipesL', fire >= 0 && kickL === 0 ? 0.55 : leafGlow);

  if (fire >= 0 && !broken && env > 0.07) {
    const shot = SALVO[fire], P = PIPES[shot.i], side = shot.side;
    const kick = side > 0 ? kickR : kickL, rl = side > 0 ? roll + rollR : rollL - roll;
    _q.setFromEuler(_e.set(tilt - kick * 0.05, -side * 0.42 * open, -side * (0.27 * open + rl), 'YXZ'));
    const px = side * LEAF_PIVOT[0], py = LEAF_PIVOT[1], pz = LEAF_PIVOT[2];
    _v.set(side * P.mouth[0] - px, P.mouth[1] - py, P.mouth[2] - pz).applyQuaternion(_q);
    p.move('flash', px + side * 0.12 * open + _v.x - FLASH0[0], py + raise - kick * 0.13 + _v.y - FLASH0[1], pz + _v.z - FLASH0[2]);
    _q.multiply(_qa.setFromAxisAngle(FWD, side * P.splay));
    _e.setFromQuaternion(_q, 'YXZ');
    p.rot('flash', _e.x, _e.y, _e.z);
    p.scale('flash', 0.6 + 0.95 * env);
    p.glow('flash', 0.7 + 1.6 * env);
  } else p.hide('flash');

  // Legs. Foot targets live in unit space, then go through the inverse body transform, so planted feet stay put.
  _qi.setFromEuler(_e.set(bx, by, bz, 'YXZ')).invert();
  const [ox, oy, oz] = BODY_PIVOT;
  // It backs out of a close entry facing the post: the feet then push the other way.
  if (d.organX !== undefined) {
    const ahead = -(u.x - d.organX) * Math.sin(u.yaw) - (u.z - d.organZ) * Math.cos(u.yaw);
    if (Math.abs(ahead) > 0.002) d.organDir = ahead < 0 ? -1 : 1;
  }
  d.organX = u.x; d.organZ = u.z;
  const swingLen = STRIDE * DUTY * 0.5 * k * (d.organDir ?? 1);
  for (let i = 0; i < 6; i++) {
    const L = LEGS[i];
    let tx = L.foot[0] + L.dx * spread, ty = 0, tz = L.foot[2] + L.dz * spread;
    if (k > 0) {
      const q = frac(g.ph / (PI * 2) + L.tri * 0.5);
      if (q < DUTY) tz += (q / DUTY * 2 - 1) * swingLen;
      else {
        const s = (q - DUTY) / (1 - DUTY), arc = Math.sin(s * PI);
        tz += (1 - 2 * smooth(s)) * swingLen;
        ty += arc * LIFT * k;
        tx += L.dx * arc * 0.18 * k; tz += L.dz * arc * 0.1 * k;
      }
    }
    if (st === S.IDLE && still > 0.9) {
      const c = frac(ts / 7.3 + i * 0.381);
      if (c < 0.11) { const b = bump(c / 0.11); ty += b * 0.34; tx += L.dx * b * 0.1; }
    }
    if (stamp >= 0) {
      // Planting: each foot lifts and stabs down in turn, alternating tripods.
      const c = (stamp - 0.25 - L.tri * 0.6 - (i >> 1) * 0.1) / 0.55;
      if (c > 0 && c < 1) ty += bump(c) ** 0.8 * 0.6;
    }
    if (unstamp >= 0) {
      const c = (unstamp - 0.85 - L.tri * 0.45 - (i >> 1) * 0.07) / 0.5;
      if (c > 0 && c < 1) ty += bump(c) * 0.45;
    }
    if (kicking >= 0 && i < 2) {
      const c = frac(kicking / 1.2 + i * 0.5), lift = bump(c / 0.65);
      ty += lift * 1.25; tz -= (c < 0.65 ? smooth(c / 0.55) : 1 - smooth((c - 0.65) / 0.35)) * 0.75;
    }
    if (rear > 0 && i < 2) { ty += rear * 1.45; tz -= rear * 0.25; tx += L.dx * rear * 0.2; }
    if (tuck) { tx -= L.dx * 0.4; tz -= L.dz * 0.3; ty += 0.85; }
    if (climb) {
      const c = ts * 4.6 + L.tri * PI;
      ty += 0.45 + Math.max(0, Math.sin(c)) * 0.6; tz += -0.25 - Math.cos(c) * 0.45;
    }
    if (fall > 0) {
      const twitch = (1 - smooth((T - 1.4) / 0.9)) * bump(T / 0.9);
      ty += Math.abs(Math.sin(T * 9 + i * 2.1)) * 0.3 * twitch;
      tz += (i < 2 ? -0.35 : i > 3 ? 0.35 : 0) * fall;
    }
    _v.set(tx - ox - mx, ty - oy - my, tz - oz - mz).applyQuaternion(_qi);
    solveLeg(p, L, _v.x + ox, _v.y + oy, _v.z + oz);
  }
}

// Smoke and sparks at every pipe that fires, and a smoking stump once the fan is gone.
function frame(u, dt, ctx) {
  const fx = ctx?.fx;
  if (!fx || u.dist > 170) return;
  const S = K.anim.STATE, d = u.data;
  const lost = u.lost('pipes');
  if (u.state === S.ATTACK && !lost) {
    const idx = volleyAt(u, u.stateTime).idx;
    if (idx !== d.organShot && idx >= 0) {
      d.organShot = idx;
      const m = ctx.partPoint('flash', [FLASH0[0], FLASH0[1] + 0.3, FLASH0[2]]);
      if (m) {
        fx.emit('smoke', m, { count: u.dist > 70 ? 2 : 4, scale: 0.9, speed: 1.8 });
        if (u.dist < 110) fx.sparks(m[0], m[1], m[2], 9, { speed: 8 });
      }
    }
  } else d.organShot = -1;
  if (lost && u.state !== S.DYING) {
    d.organSmoke = (d.organSmoke ?? u.seed) + dt * 4;
    if (d.organSmoke < 1) return;
    d.organSmoke %= 1;
    const m = ctx.partPoint('body', [0, CORE[1] + 0.5, CORE[2]]);
    if (m) fx.emit('smoke', m, { count: 1, scale: 0.9, speed: 0.6 });
  }
}

export default {
  id: 'organist',
  breaks: { pipes: ['pipesR', 'pipesL', 'flash'] },
  build(kit) {
    const { geo, mirror } = kit;
    const leaf = leafGeometry(geo);
    const parts = [
      { name: 'body', parent: -1, pivot: BODY_PIVOT.slice(), geometry: bodyGeometry(geo), shadow: true },
      { name: 'pipesR', parent: 0, pivot: LEAF_PIVOT.slice(), geometry: leaf, shadow: true },
      { name: 'pipesL', parent: 0, pivot: [-LEAF_PIVOT[0], LEAF_PIVOT[1], LEAF_PIVOT[2]], geometry: mirror(leaf), shadow: true },
      { name: 'flash', parent: 0, pivot: FLASH0.slice(), geometry: flashGeometry(geo), shadow: false },
      // Named like their zones, so a shot-off cannon breaks off by itself.
      { name: 'cannonL', parent: 0, pivot: [-CANNON_X, 3.28, -1.62], geometry: cannonGeometry(geo, -1), shadow: true },
      { name: 'cannonR', parent: 0, pivot: [CANNON_X, 3.28, -1.62], geometry: cannonGeometry(geo, 1), shadow: true },
    ];
    for (const L of LEGS) {
      const [upper, lower] = legGeometry(geo, L);
      parts.push({ name: L.upper, parent: 0, pivot: L.hip.slice(), geometry: upper, shadow: true });
      parts.push({ name: L.lower, parent: parts.length - 1, pivot: L.knee.slice(), geometry: lower, shadow: true });
    }
    return { parts };
  },
  pose,
  frame,
  custom(name, args, ctx) {
    if (name === 'stomp') { if (ctx?.unit?.data) ctx.unit.data.organStompReq = true; return; }
    const fx = ctx?.fx;
    if (name === 'cannon') {
      const side = args[0] | 0;
      if (ctx?.unit?.data) (ctx.unit.data.organCannonReq ??= [false, false])[side] = true;
      const at = fx && typeof ctx.partPoint === 'function' && ctx.partPoint(side ? 'cannonR' : 'cannonL', [side ? CANNON_MUZZLE[0] : -CANNON_MUZZLE[0], CANNON_MUZZLE[1], CANNON_MUZZLE[2]]);
      if (at) {
        fx.emit('smoke', at, { count: 4, scale: 0.8, speed: 1.6 });
        fx.sparks(at[0], at[1], at[2], 10, { speed: 8 });
      }
      return;
    }
    if (!fx || typeof ctx.partPoint !== 'function') return;
    if (name !== 'open' && name !== 'misfire' && name !== 'silenced') return;
    const m = ctx.partPoint('body', CORE);
    if (!m) return;
    const big = name !== 'open';
    fx.emit('smoke', m, { count: big ? 9 : 3, scale: big ? 1.3 : 0.8, speed: 1.4 });
    fx.sparks(m[0], m[1], m[2], big ? 28 : 8, { speed: big ? 10 : 5 });
  },
};
