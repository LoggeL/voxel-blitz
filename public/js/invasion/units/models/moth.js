// MOTH: Iron Choir flyer. Ceramic helmet head with one shield-shaped amber eye and two antenna spikes,
// ducted fan forewings with brass-veined ceramic skirts, leaf hindwings, thruster legs, segmented tail.
import { kit as K } from '../kit.js';

const { THREE } = K;
const TAU = Math.PI * 2;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

// Forewing fan: centre, ellipse radii (span, chord) and tilt (dihedral outward, face forward).
const RING_C = [0.34, 0.585, -0.01];
const RING_A = 0.198, RING_B = 0.163;
const RING_M = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-0.6, 0, 0.3, 'YXZ'));
RING_M.setPosition(RING_C[0], RING_C[1], RING_C[2]);
const SPIN_AXIS_R = new THREE.Vector3(0, 1, 0).applyEuler(new THREE.Euler(-0.6, 0, 0.3, 'YXZ'));
const SPIN_AXIS_L = new THREE.Vector3(-SPIN_AXIS_R.x, SPIN_AXIS_R.y, SPIN_AXIS_R.z);
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();

/** Thin closed shell over a parametric mid surface f(s, v) with thickness th(s, v). */
function shell(f, th, ns, nv, mat) {
  const pos = [], idx = [];
  const row = nv + 1, side = (ns + 1) * row;
  const e = 1e-3, a = new THREE.Vector3(), b = new THREE.Vector3(), n = new THREE.Vector3();
  for (const sign of [1, -1]) {
    for (let i = 0; i <= ns; i++) for (let j = 0; j <= nv; j++) {
      const s = i / ns, v = j / nv;
      const p = f(s, v), sc = clamp(s, e, 1 - e), vc = clamp(v, e, 1 - e);
      const p1 = f(sc + e, vc), p0 = f(sc - e, vc), q1 = f(sc, vc + e), q0 = f(sc, vc - e);
      a.set(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]);
      b.set(q1[0] - q0[0], q1[1] - q0[1], q1[2] - q0[2]);
      n.crossVectors(a, b).normalize();
      const k = sign * th(s, v) / 2;
      pos.push(p[0] + n.x * k, p[1] + n.y * k, p[2] + n.z * k);
    }
  }
  for (let i = 0; i < ns; i++) for (let j = 0; j < nv; j++) {
    const v00 = i * row + j, v10 = v00 + row, v01 = v00 + 1, v11 = v10 + 1;
    idx.push(v00, v10, v11, v00, v11, v01);
    idx.push(side + v00, side + v11, side + v10, side + v00, side + v01, side + v11);
  }
  const rim = [];
  for (let i = 0; i < ns; i++) rim.push([i * row, (i + 1) * row]);
  for (let j = 0; j < nv; j++) rim.push([ns * row + j, ns * row + j + 1]);
  for (let i = ns; i > 0; i--) rim.push([i * row + nv, (i - 1) * row + nv]);
  for (let j = nv; j > 0; j--) rim.push([j, j - 1]);
  // Rim vertices are duplicated so the faces keep smooth normals up to the edge.
  for (const [p0, p1] of rim) {
    const base = pos.length / 3;
    for (const q of [p0, p1, p0 + side, p1 + side]) pos.push(pos[q * 3], pos[q * 3 + 1], pos[q * 3 + 2]);
    idx.push(base, base + 2, base + 3, base, base + 3, base + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.userData.mat = mat;
  return g;
}

/** Point on the fan rim (ring-local angle, radial factor, height) in model space. */
function ringPoint(angle, k = 1, h = 0) {
  const p = new THREE.Vector3(Math.cos(angle) * RING_A * k, h, Math.sin(angle) * RING_B * k).applyMatrix4(RING_M);
  return [p.x, p.y, p.z];
}

const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Lower edge of the forewing skirt: from the root down to a point, then up to the outer rim. */
function skirtLow(s) {
  const root = [0.125, 0.425, -0.085], tip = [0.375, 0.285, -0.125], out = [0.53, 0.53, -0.06];
  if (s < 0.58) {
    const k = s / 0.58, p = lerp3(root, tip, k);
    p[1] += Math.sin(k * Math.PI) * 0.014;
    return p;
  }
  const k = (s - 0.58) / 0.42, p = lerp3(tip, out, k);
  p[0] += Math.sin(k * Math.PI) * 0.018;
  p[1] -= Math.sin(k * Math.PI) * 0.028;
  return p;
}
function skirtAt(s, v) {
  const p = lerp3(ringPoint(Math.PI + s * Math.PI, 1.01, -0.012), skirtLow(s), v);
  p[2] -= 0.028 * Math.sin(Math.PI * s) * Math.sin(Math.PI * v);
  return p;
}

const HIND_ROOT = [0.085, 0.355, 0.035], HIND_TIP = [0.34, 0.055, 0.085];
function hindAt(s, v) {
  const dx = HIND_TIP[0] - HIND_ROOT[0], dy = HIND_TIP[1] - HIND_ROOT[1], len = Math.hypot(dx, dy);
  const w = 0.098 * Math.pow(Math.sin(Math.PI * Math.pow(s, 0.8)), 0.8) + 0.006;
  const c = (v * 2 - 1) * w;
  const p = lerp3(HIND_ROOT, HIND_TIP, s);
  p[0] += -dy / len * c;
  p[1] += dx / len * c;
  p[2] -= 0.03 * Math.sin(Math.PI * s) * Math.sin(Math.PI * v) + c * 0.18;
  return p;
}

/** Brass vein laid on a surface function, drawn on both faces. */
function vein(geo, f, path, r, lift = 0.008) {
  const out = [];
  for (let i = 0; i + 1 < path.length; i++) {
    const a = f(path[i][0], path[i][1]), b = f(path[i + 1][0], path[i + 1][1]);
    for (const z of [-lift, lift]) {
      out.push(geo.tube([a[0], a[1], a[2] + z], [b[0], b[1], b[2] + z], r, { mat: 'brass', seg: 3 }));
    }
  }
  return out;
}

function ringLocal(list) {
  const g = K.merge(list);
  g.applyMatrix4(RING_M);
  return g;
}

function forewing(geo) {
  const sz = RING_B / RING_A, R = RING_A;
  const fan = [
    geo.lathe([[R - 0.014, -0.021], [R + 0.008, -0.024], [R + 0.019, -0.008], [R + 0.018, 0.012],
      [R + 0.006, 0.026], [R - 0.012, 0.022], [R - 0.018, 0.002], [R - 0.014, -0.021]], { seg: 28, scale: [1, 1, sz] }),
    geo.torus(R - 0.018, 0.0065, { seg: 24, tubeSeg: 3, at: [0, 0.008, 0], scale: [1, 1, sz] }),
    geo.cyl(0.043, 0.042, { mat: 'dark', seg: 10, at: [0, -0.014, 0] }),
    deepen(geo.sphere(0.036, { mat: 'amber', seg: [10, 4], theta: [0, Math.PI / 2], at: [0, 0.009, 0], scale: [1, 0.62, 1] }), 0.6),
    deepen(geo.sphere(0.034, { mat: 'amber', seg: [10, 3], theta: [Math.PI / 2, Math.PI / 2], at: [0, -0.033, 0], scale: [1, 0.55, 1] }), 0.6),
  ];
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * TAU + 0.2;
    fan.push(geo.tube([Math.cos(a) * 0.038, -0.02, Math.sin(a) * 0.038],
      [Math.cos(a) * (R - 0.01), -0.008, Math.sin(a) * (R - 0.01) * sz], 0.0062, { mat: 'brass', seg: 3 }));
  }
  const out = [ringLocal(fan)];
  out.push(shell(skirtAt, (s, v) => 0.008 + 0.012 * Math.sin(Math.PI * v), 12, 4, 'ceramic'));
  out.push(vein(geo, skirtAt, [[0.53, 0.04], [0.55, 0.5], [0.58, 0.96]], 0.0075, 0.012));
  out.push(vein(geo, skirtAt, [[0.2, 0.42], [0.55, 0.42], [0.86, 0.42]], 0.0065, 0.012));
  out.push(vein(geo, skirtAt, [[0.54, 0.46], [0.36, 0.84]], 0.0052, 0.011));
  out.push(vein(geo, skirtAt, [[0.55, 0.48], [0.76, 0.82]], 0.0052, 0.011));
  // Brass trailing edge.
  for (const [s0, s1] of [[0, 0.2], [0.2, 0.4], [0.4, 0.58], [0.58, 0.72], [0.72, 0.86], [0.86, 1]]) {
    out.push(geo.tube(skirtLow(s0), skirtLow(s1), 0.0075, { mat: 'brass', seg: 4 }));
  }
  // Root: ball joint, gunmetal strut into the duct, ceramic shoulder cap.
  const inner = ringPoint(Math.PI, 1.0, -0.006);
  out.push(geo.sphere(0.046, { at: [0.115, 0.462, -0.012], seg: [9, 6] }),
    geo.tube([0.115, 0.462, -0.012], inner, 0.03, { mat: 'steel', seg: 7 }),
    geo.tube([0.115, 0.452, -0.04], [0.13, 0.425, -0.084], 0.019, { mat: 'dark', seg: 5 }),
    geo.sphere(0.055, { mat: 'ceramic', seg: [10, 4], theta: [0, 1.25], at: [0.14, 0.478, -0.012], rot: [0, 0, -0.55], scale: [1.15, 0.85, 1.2] }));
  return K.merge(out);
}

function rotorBlades(geo) {
  const list = [];
  for (let i = 0; i < 5; i++) {
    const a = i / 5 * TAU;
    const blade = K.merge([
      geo.box(0.108, 0.006, 0.042, { mat: 'steel', bevel: 0, at: [0.088, 0, 0], tint: 0.8 }),
      geo.box(0.022, 0.009, 0.045, { mat: 'brass', bevel: 0, at: [0.139, 0, 0] }),
    ]);
    blade.rotateX(0.42);
    blade.rotateY(a);
    list.push(blade);
  }
  list.push(geo.torus(0.048, 0.006, { mat: 'steel', seg: 14, tubeSeg: 3 }));
  const g = K.merge(list);
  g.translate(0, 0.006, 0);
  g.applyMatrix4(RING_M);
  return g;
}

function hindwing(geo) {
  const out = [shell(hindAt, (s, v) => 0.008 + 0.011 * Math.sin(Math.PI * v) * (1 - s * 0.5), 8, 3, 'ceramic')];
  out.push(vein(geo, hindAt, [[0.04, 0.5], [0.5, 0.5], [0.95, 0.5]], 0.0065, 0.011));
  out.push(vein(geo, hindAt, [[0.6, 0.14], [0.6, 0.5], [0.6, 0.86]], 0.0055, 0.01));
  out.push(vein(geo, hindAt, [[0.3, 0.5], [0.52, 0.16]], 0.0048, 0.009));
  out.push(geo.sphere(0.032, { at: HIND_ROOT, seg: [8, 5] }),
    geo.tube(HIND_ROOT, hindAt(0.2, 0.5), 0.021, { mat: 'steel', seg: 5 }));
  return K.merge(out);
}

function leg(geo) {
  const x = 0.098, z = -0.035;
  return K.merge([
    geo.sphere(0.036, { at: [0.068, 0.315, -0.02], seg: [8, 5] }),
    geo.tube([0.068, 0.31, -0.02], [x, 0.19, z], 0.023, { mat: 'steel', seg: 6 }),
    geo.sphere(0.054, { mat: 'steel', at: [x, 0.132, z], scale: [0.82, 1.5, 1.05], seg: [10, 7] }),
    geo.cyl(0.031, 0.03, { mat: 'brass', axis: 'x', at: [x + 0.04, 0.155, z], seg: 8 }),
    geo.sphere(0.017, { mat: 'amber', at: [x + 0.056, 0.155, z], seg: [6, 4], scale: [0.6, 1, 1] }),
    geo.plate(0.075, 0.115, 0.013, { bend: 1.5, at: [x, 0.155, z - 0.062], rot: [-0.12, 0, 0] }),
    geo.torus(0.04, 0.009, { at: [x, 0.07, z], seg: 12, tubeSeg: 4 }),
    geo.cyl(0.034, 0.034, { mat: 'dark', at: [x, 0.052, z], seg: 10, r2: 0.04 }),
    geo.cyl(0.026, 0.008, { mat: 'amber', at: [x, 0.033, z], seg: 8 }),
    deepen(geo.cone(0.026, 0.085, { mat: 'flame', at: [x, -0.012, z], rot: [Math.PI, 0, 0], seg: 7 }), 0.55),
  ]);
}

function shieldShape(k) {
  const s = new THREE.Shape();
  s.moveTo(-0.07 * k, 0.05 * k);
  s.quadraticCurveTo(0, 0.068 * k, 0.07 * k, 0.05 * k);
  s.quadraticCurveTo(0.078 * k, -0.03 * k, 0, -0.098 * k);
  s.quadraticCurveTo(-0.078 * k, -0.03 * k, -0.07 * k, 0.05 * k);
  return s;
}

/** Shield-shaped plate bent around the face, centred on the eye. */
function shield(k, depth, z, mat) {
  let g = new THREE.ExtrudeGeometry(shieldShape(k), { depth, curveSegments: 4, bevelEnabled: true,
    bevelThickness: 0.005, bevelSize: 0.005, bevelSegments: 1, steps: 1 });
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    p.setZ(i, p.getZ(i) - depth / 2 + x * x * 5.2 + (y + 0.01) * (y + 0.01) * 2.2);
  }
  g.deleteAttribute('uv');
  g.clearGroups();
  g.computeVertexNormals();
  g.rotateX(0.16);
  g.translate(0, 0.428, z);
  g.userData.mat = mat;
  return g;
}

/** Bake an emissive geometry at a lower albedo, so its glow stays orange under tone mapping. */
function deepen(g, k) {
  const m = K.merge([g]), c = m.getAttribute('color');
  for (let i = 0; i < c.count; i++) c.setXYZ(i, c.getX(i) * k, c.getY(i) * k * 0.72, c.getZ(i) * k * 0.5);
  return m;
}

function headGeometry(geo) {
  const fwd = -Math.PI / 2;
  const list = [
    // Helmet shell, revolved along the flight axis.
    geo.lathe([[0, -0.118], [0.072, -0.112], [0.106, -0.07], [0.122, -0.005], [0.116, 0.062], [0.094, 0.112],
      [0.06, 0.144], [0.02, 0.157], [0, 0.158]], { seg: 20, scale: [0.95, 1, 1.12], rot: [fwd, 0, 0], at: [0, 0.438, -0.168] }),
    // Crown plate and brow hood.
    geo.sphere(0.131, { mat: 'ceramic', seg: [14, 4], theta: [0, 0.98], at: [0, 0.453, -0.178], rot: [-0.3, 0, 0], scale: [0.93, 1.08, 1.12] }),
    geo.plate(0.19, 0.05, 0.02, { bend: 1.9, at: [0, 0.508, -0.323], rot: [0.62, 0, 0] }),
    // Eye: dark bezel, amber shield, hot slit.
    shield(1.2, 0.028, -0.313, 'dark'),
    deepen(shield(0.9, 0.03, -0.33, 'amber'), 0.5),
    geo.slit(0.022, 0.088, { mat: 'amber', tint: 1.05, at: [0, 0.414, -0.352], rot: [0.16, 0, 0], d: 0.012 }),
    geo.slit(0.07, 0.014, { mat: 'amber', tint: 0.85, at: [0, 0.447, -0.345], rot: [0.16, 0, 0], d: 0.012 }),
    geo.torus(0.092, 0.015, { axis: 'z', at: [0, 0.43, -0.055], seg: 16, tubeSeg: 4, scale: [1, 1.1, 1] }),
  ];
  for (const x of [1, -1]) {
    list.push(geo.plate(0.135, 0.11, 0.016, { bend: 0.9, mat: 'shade', at: [x * 0.118, 0.405, -0.185], rot: [0, -x * 1.45, x * 0.12] }),
      geo.cyl(0.036, 0.022, { mat: 'brass', axis: 'x', at: [x * 0.124, 0.45, -0.145], seg: 10 }),
      geo.sphere(0.019, { mat: 'amber', at: [x * 0.136, 0.45, -0.145], seg: [6, 4], scale: [0.55, 1, 1] }),
      geo.tube([x * 0.045, 0.335, -0.255], [x * 0.022, 0.296, -0.292], 0.013, { mat: 'brass', r2: 0.005, seg: 5 }));
  }
  return list;
}

const ANT_BASE = [0.053, 0.53, -0.17], ANT_TIP = [0.118, 0.8, -0.122];
function antenna(geo) {
  const at = k => lerp3(ANT_BASE, ANT_TIP, k);
  return K.merge([
    geo.sphere(0.029, { at: at(0), seg: [8, 5] }),
    geo.tube(at(0.04), at(0.31), 0.025, { mat: 'brass', r2: 0.022, seg: 8 }),
    geo.tube(at(0.31), at(0.38), 0.028, { mat: 'dark', r2: 0.028, seg: 8 }),
    geo.tube(at(0.38), at(0.97), 0.022, { mat: 'ceramic', r2: 0.004, seg: 8 }),
    geo.sphere(0.011, { mat: 'amber', at: at(0.97), seg: [6, 4] }),
  ]);
}

function tail(geo) {
  const a = [0, 0.365, 0.105], b = [0, 0.228, 0.335];
  const at = k => lerp3(a, b, k);
  const list = [
    geo.tube(a, b, 0.052, { mat: 'dark', r2: 0.022, seg: 8 }),
    geo.cone(0.032, 0.095, { at: at(1.16), rot: [2.108, 0, 0], seg: 10 }),
    geo.torus(0.031, 0.008, { at: at(1.02), rot: [0.537, 0, 0], axis: 'z', seg: 14, tubeSeg: 4 }),
  ];
  for (let i = 0; i < 3; i++) {
    const k0 = i * 0.32 - 0.02, k1 = k0 + 0.27, r = 0.079 - i * 0.017;
    list.push(geo.tube(at(k0), at(k1), r, { mat: i === 1 ? 'shade' : 'ceramic', r2: r - 0.019, seg: 12 }),
      geo.tube(at(k1), at(k1 + 0.03), r - 0.026, { mat: 'amber', r2: r - 0.028, seg: 10 }));
  }
  return K.merge(list);
}

function bodyGeometry(geo) {
  const list = [
    geo.capsule(0.086, 0.12, { mat: 'steel', axis: 'z', at: [0, 0.392, 0.025], seg: 9 }),
    geo.sphere(0.118, { mat: 'ceramic', seg: [16, 4], theta: [0, 1.22], at: [0, 0.41, -0.012], rot: [-0.12, 0, 0], scale: [1.02, 0.98, 1.08] }),
    geo.sphere(0.108, { mat: 'ceramic', seg: [14, 4], theta: [0, 1.2], at: [0, 0.394, 0.082], rot: [0.28, 0, 0], scale: [0.98, 0.95, 1.02] }),
    geo.cross(0.088, { at: [0, 0.528, -0.018], rot: [-Math.PI / 2 - 0.1, 0, 0], d: 0.014 }),
    geo.cyl(0.041, 0.235, { mat: 'brass', axis: 'x', at: [0, 0.455, -0.012], seg: 10 }),
    geo.cyl(0.032, 0.19, { mat: 'brass', axis: 'x', at: [0, 0.355, 0.035], seg: 8 }),
    geo.cyl(0.028, 0.17, { mat: 'dark', axis: 'x', at: [0, 0.315, -0.02], seg: 8 }),
    geo.tube([0, 0.39, -0.04], [0, 0.42, -0.12], 0.058, { mat: 'dark', seg: 10 }),
    // Belly lamp, visible from below.
    geo.cyl(0.049, 0.026, { mat: 'brass', at: [0, 0.307, 0.045], seg: 10 }),
    geo.sphere(0.04, { mat: 'amber', seg: [10, 3], theta: [Math.PI / 2, Math.PI / 2], at: [0, 0.296, 0.045], scale: [1, 0.55, 1] }),
  ];
  for (const x of [1, -1]) {
    list.push(geo.plate(0.15, 0.085, 0.014, { bend: 0.95, mat: 'shade', at: [x * 0.096, 0.362, 0.04], rot: [0, -x * Math.PI / 2, x * 0.18] }),
      geo.slit(0.012, 0.014, { at: [x * 0.103, 0.392, 0.085], d: 0.055, rot: [0, x * 0.2, 0] }),
      geo.tube([x * 0.05, 0.345, -0.075], [x * 0.062, 0.325, 0.11], 0.012, { mat: 'dark', seg: 5 }));
  }
  return list;
}

const CHARGE = [0, 0.405, -0.4];
function chargeGeometry(geo) {
  const c = CHARGE, list = [
    deepen(geo.sphere(0.047, { mat: 'flame', at: c, seg: [10, 6] }), 0.5),
    geo.torus(0.082, 0.0065, { mat: 'amber', axis: 'z', at: c, seg: 18, tubeSeg: 3 }),
    geo.torus(0.104, 0.0045, { mat: 'amber', axis: 'z', at: [c[0], c[1], c[2] + 0.025], seg: 20, tubeSeg: 3 }),
  ];
  for (let i = 0; i < 7; i++) {
    const a = i / 7 * TAU, l = i % 2 ? 0.13 : 0.165;
    list.push(geo.tube([c[0] + Math.cos(a) * 0.035, c[1] + Math.sin(a) * 0.035, c[2]],
      [c[0] + Math.cos(a) * l, c[1] + Math.sin(a) * l, c[2] - 0.02], 0.012, { mat: 'flame', r2: 0.001, seg: 4 }));
  }
  return deepen(list, 0.62);
}

function arcGeometry(geo, seed) {
  let n = seed;
  const rand = () => { n = (n * 16807) % 2147483647; return n / 2147483647 - 0.5; };
  const list = [];
  const bolt = (a, b, steps, jag, r) => {
    let prev = a;
    for (let i = 1; i <= steps; i++) {
      const p = lerp3(a, b, i / steps);
      if (i < steps) { p[0] += rand() * jag; p[1] += rand() * jag; p[2] += rand() * jag; }
      list.push(geo.tube(prev, p, r, { mat: 'flame', seg: 3 }));
      prev = p;
    }
  };
  for (const x of [1, -1]) {
    const tip = [ANT_TIP[0] * x, ANT_TIP[1], ANT_TIP[2]];
    bolt(tip, CHARGE, 6, 0.11, 0.0085);
    bolt(CHARGE, [x * (0.28 + rand() * 0.1), 0.34 + rand() * 0.28, -0.5 + rand() * 0.1], 4, 0.1, 0.0065);
  }
  bolt([ANT_TIP[0], ANT_TIP[1], ANT_TIP[2]], [-ANT_TIP[0], ANT_TIP[1], ANT_TIP[2]], 4, 0.09, 0.006);
  return deepen(list, 0.6);
}

export default {
  id: 'moth',
  // It banks by itself; only braking and hits come from the motion layer.
  motion: { lean: 0.4, free: ['rotorR', 'rotorL', 'charge', 'arcA', 'arcB'], fall: null },
  build(kit) {
    const { geo, mirror } = kit;
    const wing = forewing(geo), rotor = rotorBlades(geo), hind = hindwing(geo), foot = leg(geo), ant = antenna(geo);
    const L = p => [-p[0], p[1], p[2]];
    const root = [0.115, 0.462, -0.012], hip = [0.068, 0.315, -0.02];
    return { parts: [
      { name: 'body', parent: -1, pivot: [0, 0.4, 0], shadow: true, geometry: bodyGeometry(geo) },
      { name: 'head', parent: 0, pivot: [0, 0.42, -0.085], shadow: true, geometry: headGeometry(geo) },
      { name: 'antR', parent: 1, pivot: ANT_BASE, shadow: false, geometry: ant },
      { name: 'antL', parent: 1, pivot: L(ANT_BASE), shadow: false, geometry: mirror(ant) },
      { name: 'wingR', parent: 0, pivot: root, shadow: true, geometry: wing },
      { name: 'rotorR', parent: 4, pivot: RING_C, shadow: false, geometry: rotor },
      { name: 'wingL', parent: 0, pivot: L(root), shadow: true, geometry: mirror(wing) },
      { name: 'rotorL', parent: 6, pivot: L(RING_C), shadow: false, geometry: mirror(rotor) },
      { name: 'hindR', parent: 0, pivot: HIND_ROOT, shadow: false, geometry: hind },
      { name: 'hindL', parent: 0, pivot: L(HIND_ROOT), shadow: false, geometry: mirror(hind) },
      { name: 'legR', parent: 0, pivot: hip, shadow: false, geometry: foot },
      { name: 'legL', parent: 0, pivot: L(hip), shadow: false, geometry: mirror(foot) },
      { name: 'tail', parent: 0, pivot: [0, 0.37, 0.09], shadow: false, geometry: tail(geo) },
      { name: 'charge', parent: 1, pivot: CHARGE, shadow: false, geometry: chargeGeometry(geo) },
      { name: 'arcA', parent: 1, pivot: CHARGE, shadow: false, geometry: arcGeometry(geo, 1337) },
      { name: 'arcB', parent: 1, pivot: CHARGE, shadow: false, geometry: arcGeometry(geo, 90210) },
    ] };
  },

  pose(p, u, t) {
    const A = K.anim, S = A.STATE, d = u.data, st = u.stateTime, state = u.state;
    const sd = u.seed * TAU;
    const pace = clamp(u.speed / (u.def?.speed || 9), 0, 1.3);
    if (d.t === undefined) {
      d.t = t; d.ph = sd; d.spin = sd; d.yaw = u.yaw; d.bank = 0; d.lag = pace; d.fold = -1; d.spread = -1; d.amp = -1; d.hz = -1;
    }
    let dt = t - d.t;
    dt = dt > 0 ? Math.min(dt, 0.1) : 0;
    d.t = t;
    if (dt > 1e-4) {
      const dy = u.yaw - d.yaw, turn = Math.atan2(Math.sin(dy), Math.cos(dy)) / dt;
      d.yaw = u.yaw;
      d.bank += (clamp(turn * 0.24, -0.8, 0.8) - d.bank) * (1 - Math.exp(-dt * 6));
      d.lag += (pace - d.lag) * (1 - Math.exp(-dt * 4));
    }
    const lag = d.lag, rec = A.recoil(u, 9), flinch = A.flinch(u, 10);
    const aimY = clamp(u.aimYaw, -0.9, 0.9), aimP = clamp(u.aimPitch, -0.9, 0.9);
    const hurt = A.clamp01((0.4 - u.hp) / 0.3);

    // Targets of the state: wing fold (dive), wing spread (zap), beat, body attitude.
    let fold = 0, spread = 0, amp = 0.3 + 0.2 * lag, hz = 5.2 + 3 * lag, rotor = 15 + 8 * lag;
    let pitch = -0.34 * lag + clamp(u.vy * 0.035, -0.3, 0.3), roll = d.bank + Math.sin(t * 1.9 + sd) * 0.05 * (1 - lag * 0.6);
    let yaw = 0, dx = Math.sin(t * 1.3 + sd) * 0.025, dy = Math.sin(t * 2.6 + sd * 1.7) * 0.035, dz = 0;
    let glow = 1, eye = 1 + 0.12 * Math.sin(t * 2.3 + sd), charge = 0, arcs = false, drained = 0;
    switch (state) {
      case S.WINDUP: {
        // The wings fold in half a second; the charge ball grows over the whole second and stutters just before the first arc.
        const w = A.clamp01(st / 0.55), coil = A.bump(A.clamp01(w / 0.4)), load = A.clamp01(st), late = A.smooth((load - 0.72) / 0.28);
        fold = A.smooth((w - 0.22) / 0.6);
        pitch += 0.5 * coil - 0.82 * fold;
        dy += 0.07 * coil; dz += 0.06 * coil;
        amp = A.lerp(0.55, 0.07, fold); hz = A.lerp(8, 17, fold); rotor = 34;
        eye = 1 + 1.9 * load + 0.7 * late * Math.sin(t * 38); glow = 1 + 0.6 * load;
        charge = 0.95 * A.smooth((load - 0.15) / 0.85) * (0.9 + (0.1 + 0.12 * late) * Math.sin(t * 43));
        roll += Math.sin(t * 51) * (0.035 * fold + 0.03 * late);
        break;
      }
      case S.SPECIAL:
        fold = 1; pitch = -1.02 + aimP * 0.35; amp = 0.06; hz = 19; rotor = 40;
        eye = 2.5; glow = 1.5; charge = 0.8 * (0.9 + 0.1 * Math.sin(t * 43));
        roll += Math.sin(t * 57) * 0.05; dy *= 0.2; dx *= 0.2;
        break;
      // Drained after the zap: hanging level, wings labouring, lamps browned out.
      case S.SPECIAL2: {
        drained = A.smooth(st / 0.25);
        amp = 0.24; hz = 3.4; rotor = 7;
        pitch = -0.1 + 0.07 * Math.sin(t * 2.9 + sd);
        roll += 0.16 * Math.sin(t * 2.2 + sd);
        dy -= 0.04 * drained;
        eye = 0.3 + 0.3 * Math.max(0, Math.sin(t * 17 + sd) * Math.sin(t * 5.1)); glow = 0.42;
        break;
      }
      case S.ATTACK: {
        spread = 1; amp = 0.1; hz = 14; rotor = 38;
        pitch = aimP * 0.6 - 0.06 + rec * 0.28;
        dz += rec * 0.08; dy *= 0.4;
        eye = 2.3 + rec * 1.6 + 0.3 * Math.sin(t * 39); glow = 1.55 + rec;
        charge = 1 + 0.16 * Math.sin(t * 47) + rec * 0.45;
        roll += Math.sin(t * 61) * 0.025;
        arcs = true;
        break;
      }
      case S.STAGGER: {
        const b = Math.exp(-st * 2.4);
        pitch += 0.65 * b * Math.sin(st * 12 + 0.6);
        roll += 0.95 * b * Math.sin(st * 9 + 1.2);
        yaw = 0.5 * b * Math.sin(st * 7);
        dy -= 0.16 * b; amp = 0.3 + 0.35 * b; hz = 10;
        eye = 0.55 + 0.45 * Math.abs(Math.sin(st * 26)) + (1 - b) * 0.45; glow = eye;
        break;
      }
      case S.JUMP:
      case S.CLIMB:
        pitch += 0.42; amp = 0.58; hz = 9.5; rotor = 28;
        break;
      default: break;
    }
    if (d.fold < 0) { d.fold = fold; d.spread = spread; d.amp = amp; d.hz = hz; }
    else {
      const k = 1 - Math.exp(-dt * 16);
      d.fold += (fold - d.fold) * k; d.spread += (spread - d.spread) * k;
      d.amp += (amp - d.amp) * k; d.hz += (hz - d.hz) * k;
    }
    fold = d.fold; spread = d.spread; amp = d.amp;
    d.ph = (d.ph + dt * d.hz * TAU) % (TAU * 1000);

    let beat = Math.sin(d.ph) + 0.22 * Math.sin(2 * d.ph), beatC = Math.cos(d.ph), hindBeat = Math.sin(d.ph - 0.95);
    let ampR = amp * (1 - 0.45 * hurt), ampL = amp;
    if (hurt > 0 && state !== S.DYING) {
      roll -= 0.16 * hurt * (1 + Math.sin(t * 5.3 + sd));
      eye *= 1 - 0.35 * hurt * (0.5 + 0.5 * Math.sin(t * 23 + sd) * Math.sin(t * 7));
    }
    // Hit zones only turn with the yaw: a steeper nose angle would carry head and tail out of them.
    pitch = clamp(pitch + flinch * 0.3, -0.7, 0.7);
    roll += flinch * 0.22 * -A.fallSide(u);
    dz += flinch * 0.06;
    dy -= beatC * amp * 0.03;

    let wingRz = 0.5 * fold + 0.07 * spread, wingRy = -1.2 * fold + 0.14 * spread, wingRx = -0.28 * fold - 0.4 * spread;
    let wRz = wingRz + ampR * beat, wLz = wingRz + ampL * beat;
    let hRz = 0.48 * fold + 0.46 * spread + ampR * 0.95 * hindBeat, hLz = 0.48 * fold + 0.46 * spread + ampL * 0.95 * hindBeat;
    let hindRy = -0.95 * fold + 0.18 * spread;
    let legR = -0.72 * lag - 1.15 * fold + 0.38 * spread + 0.11 * Math.sin(t * 2.7 + sd) + 0.05 * beatC;
    let legL = -0.72 * lag - 1.15 * fold + 0.38 * spread + 0.11 * Math.sin(t * 2.7 + sd + 1.4) + 0.05 * beatC;
    let legSplay = 0.06 + 0.12 * spread;
    let tailRx = -0.3 * lag - 0.38 * fold + 0.5 * spread + 0.09 * Math.sin(t * 1.9 + sd) - 0.07 * beatC * (1 - fold);
    let antRx = 0.3 * lag + 0.95 * fold + 0.06 * Math.sin(t * 3.1 + sd), antRz = -0.06 * Math.sin(t * 2.3 + sd);
    if (arcs) { antRx *= 0.15; antRz *= 0.15; }
    let headRx = aimP * 0.75 - pitch * 0.4 + 0.25 * fold, headRy = aimY * 0.85, headRz = -roll * 0.35;
    if (drained) {
      antRx += 0.75 * drained; antRz -= 0.3 * drained;
      headRx += (-0.38 - headRx) * drained; headRy *= 1 - 0.8 * drained;
      tailRx += 0.6 * drained; legSplay += 0.1 * drained;
    }
    if (state === S.IDLE) {
      headRy += 0.3 * Math.sin(t * 0.73 + sd) + 0.14 * Math.sin(t * 1.91 + sd * 2);
      headRx += 0.1 * Math.sin(t * 1.17 + sd);
      antRz -= 0.14 * Math.max(0, Math.sin(t * 0.9 + sd)) ** 8;
    }

    if (state === S.DYING) {
      const e = A.clamp01(st / 0.9), go = A.smooth(st / 0.32), jerk = Math.exp(-st * 1.6);
      yaw = 6.5 * st + 8 * st * st;
      pitch = -0.75 * go + 0.3 * Math.sin(st * 8);
      roll = 0.7 * go + 0.35 * Math.sin(st * 6.5);
      // The fall itself is the server's crash motion.
      dy = 0;
      dx = 0.22 * Math.sin(yaw * 0.5) * go;
      dz = 0.18 * (1 - Math.cos(yaw * 0.5)) * go;
      wingRy = -0.28 * go; wingRx = 0.25 * go;
      wRz = -0.95 * go + 0.18 * Math.sin(st * 31) * jerk;
      wLz = 0.75 * go + 0.55 * Math.sin(st * 24) * jerk;
      hRz = 0.6 * go; hLz = -0.35 * go + 0.4 * Math.sin(st * 19) * jerk;
      hindRy = -0.3 * go;
      legR = 0.9 * go; legL = -0.55 * go; legSplay = 0.5 * go;
      tailRx = 0.75 * go;
      antRx = -0.5 * go; antRz = -0.45 * go;
      headRx = -0.55 * go; headRy = 0.45 * go; headRz = 0.3 * go;
      rotor = 24 * Math.exp(-st * 2.2);
      glow = Math.max(0.04, (1 - e) * (0.55 + 0.45 * Math.sin(st * 37) * Math.sin(st * 11)));
      eye = 1; charge = 0; arcs = false;
    }

    p.glowAll(glow);
    p.rot('body', pitch, yaw, roll);
    p.move('body', dx, dy, dz);
    p.rot('head', clamp(headRx, -0.85, 0.85), headRy, headRz);
    p.glow('head', glow * eye);
    p.rot('antR', antRx, 0, antRz);
    p.rot('antL', antRx, 0, -antRz);

    const fig = amp * 0.24 * beatC;
    p.rot('wingR', wingRx + fig, wingRy, wRz);
    p.rot('wingL', wingRx + fig, -wingRy, -wLz);
    p.rot('hindR', fig * 0.6, hindRy, hRz);
    p.rot('hindL', fig * 0.6, -hindRy, -hLz);
    p.glow('wingR', glow * (1 + 0.7 * fold + 1.1 * spread));
    p.glow('wingL', glow * (1 + 0.7 * fold + 1.1 * spread));

    d.spin = (d.spin + dt * rotor) % TAU;
    _e.setFromQuaternion(_q.setFromAxisAngle(SPIN_AXIS_R, d.spin), 'YXZ');
    p.rot('rotorR', _e.x, _e.y, _e.z);
    _e.setFromQuaternion(_q.setFromAxisAngle(SPIN_AXIS_L, -d.spin), 'YXZ');
    p.rot('rotorL', _e.x, _e.y, _e.z);

    p.rot('legR', legR, 0, legSplay);
    p.rot('legL', legL, 0, -legSplay);
    const thrust = state === S.DYING ? glow * 0.7 : glow * (0.75 + 0.55 * lag + 0.35 * fold);
    p.glow('legR', thrust);
    p.glow('legL', thrust);
    p.rot('tail', tailRx, Math.sin(t * 2.2 + sd) * 0.1 - d.bank * 0.35, 0);

    if (charge > 0.03) {
      p.scale('charge', charge);
      p.rot('charge', 0, 0, t * 7);
      p.glow('charge', 1.2 + rec);
    } else p.hide('charge');
    if (arcs && st > 0.03) {
      const flip = Math.floor(t * 14 + sd) & 1;
      p.hide(flip ? 'arcA' : 'arcB');
      p.glow(flip ? 'arcB' : 'arcA', 1.4 + rec);
    } else { p.hide('arcA'); p.hide('arcB'); }
  },
  custom(name, args, ctx) {
    if (!ctx.unit || (name !== 'dive' && name !== 'short')) return;
    const at = ctx.partPoint('head', CHARGE);
    if (!at) return;
    if (name === 'dive') ctx.fx.sparks(at[0], at[1], at[2], 6, { color: 0x9fd8ff, speed: 2.5, size: 0.6, life: 0.3 });
    else {
      ctx.fx.sparks(at[0], at[1], at[2], 18, { color: 0x9fd8ff, speed: 5.5, size: 0.85, life: 0.5 });
      ctx.fx.emit('smoke', at, { count: 3, scale: 0.35 });
    }
  },
};
