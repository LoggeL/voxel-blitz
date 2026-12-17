// CATHEDRAL: the wave-12 boss, a 24 m walking cathedral. Buttress legs solved with two-bone IK (feet stay
// planted while the nave bobs, kneels and collapses), belfry with a swinging bell, rose window, organ pipes,
// four flank turrets, a heart behind chest doors and a drone hatch in the belly.
// ATTACK lands the foot STOMP_HIT seconds into the state (the leg nearest the `stomp` event, before that FL when
// aimYaw > 0, else FR); DYING plays for ~6 s. Each turret swings onto the point of its own `aim` event.
import { kit as K, UNIT_STATE as S } from '../kit.js';

const { THREE } = K;
const PI = Math.PI;
const CORNERS = [['FL', -1, -1], ['FR', 1, -1], ['RL', -1, 1], ['RR', 1, 1]];
const HULL_PIVOT = new THREE.Vector3(0, 14, 0);
const LEGS = CORNERS.map(([id, sx, sz]) => {
  const H = new THREE.Vector3(sx * 4.5, 11.6, sz * 4.5), Kn = new THREE.Vector3(sx * 5.78, 6.5, sz * 5.78);
  const A = new THREE.Vector3(sx * 5.5, 1.5, sz * 5.5);
  return { id, sx, sz, H, A, L1: H.distanceTo(Kn), L2: Kn.distanceTo(A),
    d1: Kn.clone().sub(H).normalize(), d2: A.clone().sub(Kn).normalize(),
    pole: new THREE.Vector3(sx * 0.707, 0.8, sz * 0.707).normalize(),
    thigh: `thigh${id}`, shin: `shin${id}`, foot: `foot${id}`, knee: `knee${id}`, turret: `turret${id}`, gun: `gun${id}` };
});

// Walk: a slow lateral-sequence crawl, one leg in the air at a time.
const STRIDE = 6, DUTY = 0.76, OFFS = [0.25, 0.75, 0, 0.5];
const STOMP_HIT = 0.16;
const AIM_IN = 0.6, AIM_HOLD = 1.6; // seconds a turret turns before its burst, and how long it stays on

const _e = new THREE.Euler();
const _qh = new THREE.Quaternion(), _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const _q3 = new THREE.Quaternion(), _q4 = new THREE.Quaternion();
const _hip = new THREE.Vector3(), _u = new THREE.Vector3(), _n = new THREE.Vector3();
const _kp = new THREE.Vector3(), _d = new THREE.Vector3();
const F = new Float32Array(20); // per leg: foot offset x, y, z, foot pitch, foot roll

/** Two-bone IK: put the ankle of leg L at (tx, ty, tz) with the hip at `hip`, knee bending out and up. */
function solveLeg(p, L, hip, tx, ty, tz, footRx, footRz) {
  _u.set(tx - hip.x, ty - hip.y, tz - hip.z);
  let d = _u.length();
  if (d < 1e-4) { _u.set(L.sx, 0, L.sz); d = 1e-4; }
  _u.normalize();
  d = Math.min(L.L1 + L.L2 - 0.02, Math.max(Math.abs(L.L1 - L.L2) + 0.6, d));
  const a = (L.L1 * L.L1 - L.L2 * L.L2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, L.L1 * L.L1 - a * a));
  _n.copy(L.pole).addScaledVector(_u, -L.pole.dot(_u));
  if (_n.lengthSq() < 1e-6) _n.set(0, 1, 0);
  _n.normalize();
  _kp.copy(hip).addScaledVector(_u, a).addScaledVector(_n, h);
  _d.subVectors(_kp, hip).normalize();
  _q1.setFromUnitVectors(L.d1, _d);
  _d.copy(hip).addScaledVector(_u, d).sub(_kp).normalize();
  _q2.setFromUnitVectors(L.d2, _d);
  _e.setFromQuaternion(_q1, 'YXZ');
  p.rot(L.thigh, _e.x, _e.y, _e.z);
  p.move(L.thigh, hip.x - L.H.x, hip.y - L.H.y, hip.z - L.H.z);
  _q3.copy(_q1).invert().multiply(_q2);
  _e.setFromQuaternion(_q3, 'YXZ');
  p.rot(L.shin, _e.x, _e.y, _e.z);
  _q3.copy(_q2).invert();
  _q4.setFromEuler(_e.set(footRx, 0, footRz, 'YXZ'));
  _q3.multiply(_q4);
  _e.setFromQuaternion(_q3, 'YXZ');
  p.rot(L.foot, _e.x, _e.y, _e.z);
}

function build(kit) {
  const { geo } = kit;
  const xform = (g, o) => {
    if (o.rot) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(o.rot[0], o.rot[1], o.rot[2], 'YXZ')));
    if (o.at) g.translate(o.at[0], o.at[1], o.at[2]);
    return g;
  };
  // Small detail stays unbevelled: the big forms carry the curvature, the triangle budget goes there.
  const box = (w, h, d, o = {}) => geo.box(w, h, d, { bevel: 0, ...o });
  const slit = (w, h, o = {}) => geo.box(w, h, o.d ?? w * 0.6, { mat: 'amber', bevel: 0, at: o.at, rot: o.rot });
  const cross = (size, o = {}) => {
    const t = size * 0.2, d = o.d ?? size * 0.12;
    return xform(kit.merge([geo.box(t, size, d, { mat: 'brass', bevel: 0 }), geo.box(size * 0.64, t, d, { mat: 'brass', bevel: 0, at: [0, size * 0.16, 0] })]), o);
  };
  const archPath = (path, w, h, point, inset) => {
    const hw = w / 2 - inset, top = h - inset, spring = Math.max(inset, top - hw * (1 + 0.55 * point));
    const rise = top - spring, k = 0.55 - 0.35 * point;
    path.moveTo(-hw, inset);
    path.lineTo(-hw, spring);
    path.bezierCurveTo(-hw, spring + rise * (k + 0.2), -hw * (0.55 + 0.1 * point), top - rise * 0.18 * point, 0, top);
    path.bezierCurveTo(hw * (0.55 + 0.1 * point), top - rise * 0.18 * point, hw, spring + rise * (k + 0.2), hw, spring);
    path.lineTo(hw, inset);
    path.lineTo(-hw, inset);
    return path;
  };
  const arch = (w, h, d, o = {}) => {
    const point = o.point ?? 0.6, shape = archPath(new THREE.Shape(), w, h, point, 0);
    if (o.frame) shape.holes.push(archPath(new THREE.Path(), w, h, point, o.frame));
    return xform(extrude(shape, d, o.mat ?? 'ceramic', 0, o.curve ?? 4), o);
  };
  const raw = (g, mat) => { g.deleteAttribute('uv'); g.clearGroups(); g.userData.mat = mat; return g; };
  const extrude = (shape, depth, mat, bevel = 0.06, curve = 8) => {
    const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel,
      bevelSegments: 1, curveSegments: curve, steps: 1 });
    g.translate(0, 0, -depth / 2);
    return raw(g, mat);
  };
  const curveTube = (a, b, c, r, mat, seg = 10, sides = 6) => raw(new THREE.TubeGeometry(
    new THREE.QuadraticBezierCurve3(new THREE.Vector3(...a), new THREE.Vector3(...b), new THREE.Vector3(...c)), seg, r, sides, false), mat);
  /** A pinnacle: ceramic octagonal shaft, gabled collar, brass needle. */
  const pinnacle = (x, y, z, r, h) => [
    geo.lathe([[r, 0], [r, h * 0.42], [r * 1.3, h * 0.49], [r * 0.82, h * 0.57], [0.03, h * 0.9]], { at: [x, y, z], seg: 6 }),
    geo.cone(r * 0.32, h * 0.32, { at: [x, y + h * 0.95, z], seg: 4 }),
  ];
  const lancet = (w, h, at, ry, frame = 0.16) => [
    arch(w, h, 0.3, { mat: 'brass', frame, point: 0.75, rot: [0, ry, 0], at }),
    arch(w - frame, h - frame * 0.6, 0.16, { mat: 'amber', point: 0.75, rot: [0, ry, 0], at: [at[0], at[1] + frame * 0.5, at[2]] }),
  ];

  // ---- nave hull ------------------------------------------------------------------------------------
  const hull = [
    geo.box(7.6, 5.6, 10.6, { mat: 'steel', at: [0, 14.3, 0], bevel: 0.9 }),
    // clerestory and pointed vault roof
    geo.box(6.3, 1.2, 10.2, { at: [0, 17.6, 0], bevel: 0.35 }),
    arch(5.9, 1.55, 10.0, { mat: 'shade', point: 0.45, at: [0, 18.05, 0], curve: 7 }),
    geo.cyl(0.14, 10.2, { mat: 'brass', axis: 'z', at: [0, 19.6, 0], seg: 8 }),
    // front facade: gabled wall, heart recess and portal
    arch(8.3, 7.7, 0.8, { point: 0.85, at: [0, 11.1, -5.55], curve: 7 }),
    arch(8.7, 8.1, 0.45, { mat: 'brass', frame: 0.32, point: 0.85, at: [0, 11.0, -5.5] }),
    arch(3.7, 4.5, 0.5, { mat: 'dark', point: 0.75, at: [0, 11.0, -5.98] }),
    arch(4.3, 4.95, 0.62, { mat: 'brass', frame: 0.3, point: 0.75, at: [0, 10.85, -6.2] }),
    arch(4.95, 5.45, 0.42, { mat: 'shade', frame: 0.32, point: 0.75, at: [0, 10.7, -6.05] }),
    geo.torus(1.68, 0.24, { axis: 'z', at: [0, 16.75, -5.98], seg: 26, tubeSeg: 4 }),
    geo.cyl(1.55, 0.2, { mat: 'dark', axis: 'z', at: [0, 16.75, -5.98], seg: 16 }),
    cross(1.25, { at: [0, 19.45, -5.75], d: 0.22 }),
    // belly: two keel halves around the drone hatch
    geo.capsule(1.55, 1.7, { mat: 'steel', axis: 'z', scale: [2.15, 0.65, 1], at: [0, 11.5, -3.45], seg: 14 }),
    geo.capsule(1.55, 1.7, { mat: 'steel', axis: 'z', scale: [2.15, 0.65, 1], at: [0, 11.5, 3.45], seg: 14 }),
    box(3.9, 0.9, 3.5, { mat: 'dark', at: [0, 11.2, 0], bevel: 0.2 }),
    geo.cyl(1.5, 0.2, { mat: 'flame', at: [0, 10.72, 0], seg: 16 }),
    geo.torus(1.55, 0.16, { at: [0, 10.7, 0], seg: 18, tubeSeg: 4 }),
    // apse
    geo.cyl(3.35, 5.7, { mat: 'ceramic', scale: [1, 1, 0.5], at: [0, 14.15, 4.55], seg: 20, bevel: 0.35 }),
    geo.cyl(3.45, 0.32, { mat: 'brass', scale: [1, 1, 0.5], at: [0, 16.75, 4.55], seg: 20 }),
    geo.cyl(3.45, 0.32, { mat: 'brass', scale: [1, 1, 0.5], at: [0, 11.6, 4.55], seg: 20 }),
    box(6.6, 0.3, 0.6, { mat: 'brass', at: [0, 15.0, 6.25], bevel: 0.1 }),
  ];
  for (const a of [-0.95, -0.48, 0, 0.48, 0.95]) {
    hull.push(lancet(0.8, 2.3, [Math.sin(a) * 3.38, 12.0, 4.55 + Math.cos(a) * 1.7], Math.atan2(Math.sin(a) / 3.35, Math.cos(a) / 1.68), 0.12));
  }
  for (const z of [-4.8, -2.55, 2.55, 4.8]) {
    hull.push(arch(6.2, 1.72, 0.3, { mat: 'brass', frame: 0.2, point: 0.45, at: [0, 17.98, z], curve: 6 }));
  }
  for (let z = -4.5; z <= 4.6; z += 0.75) {
    if (Math.abs(z) < 2.3) continue;
    hull.push(geo.cone(0.2, 0.75, { at: [0, 19.95, z], seg: 6 }));
  }
  for (const z of [-4.3, -2.1, 2.1, 4.3]) {
    hull.push(geo.torus(3.9, 0.2, { mat: 'brass', axis: 'z', arc: PI, scale: [1, 0.4, 1], rot: [0, 0, PI], at: [0, 12.0, z], seg: 12, tubeSeg: 4 }));
  }
  for (const side of [-1, 1]) {
    const ry = side * PI / 2, out = -side * PI / 2;
    for (const z of [-4.15, -1.42, 1.42, 4.15]) {
      hull.push(geo.box(0.95, 6.0, 0.95, { at: [side * 4.2, 14.2, z], bevel: 0.3 }),
        slit(0.16, 1.7, { at: [side * 4.7, 14.9, z], rot: [0, ry, 0], d: 0.14 }),
        box(1.15, 0.3, 1.15, { mat: 'brass', at: [side * 4.2, 16.2, z], bevel: 0.1 }),
        pinnacle(side * 4.25, 17.15, z, 0.4, 2.55),
        curveTube([side * 4.15, 16.9, z], [side * 4.0, 18.55, z], [side * 2.6, 18.75, z], 0.2, 'ceramic', 7, 5));
    }
    for (const z of [-2.8, 2.8]) hull.push(lancet(1.75, 4.25, [side * 3.98, 12.55, z], ry, 0.2),
      box(0.14, 3.7, 0.12, { mat: 'brass', at: [side * 4.08, 14.25, z], bevel: 0.04 }),
      box(0.14, 0.12, 1.4, { mat: 'brass', at: [side * 4.08, 14.5, z], bevel: 0.04 }));
    hull.push(arch(1.75, 4.3, 0.34, { mat: 'shade', point: 0.75, rot: [0, ry, 0], at: [side * 3.95, 12.5, 0] }));
    for (let i = -1; i <= 1; i++) {
      hull.push(geo.plate(2.7, 1.75, 0.3, { bend: 0.75, rot: [-0.32, out, 0], at: [side * 4.35, 11.85, i * 2.78] }),
        geo.plate(2.55, 0.95, 0.26, { bend: 0.75, mat: 'shade', rot: [-0.45, out, 0], at: [side * 4.55, 11.0, i * 2.78] }));
    }
    for (const z of [-3.9, -2.6, -1.3, 0, 1.3, 2.6, 3.9]) {
      hull.push(slit(0.3, 0.6, { at: [side * 3.18, 17.6, z], rot: [0, ry, 0], d: 0.14 }));
    }
    hull.push(box(0.5, 0.32, 10.3, { mat: 'brass', at: [side * 4.2, 17.2, 0], bevel: 0.1 }),
      geo.cyl(0.1, 2.3, { mat: 'brass', axis: 'z', at: [side * 4.6, 16.55, 0], seg: 6 }));
    // facade towers
    hull.push(geo.lathe([[0.01, 0], [0.78, 0], [0.78, 2.6], [0.92, 2.75], [0.92, 2.95], [0.72, 3.15], [0.72, 5.5], [0.95, 5.7], [0.95, 5.95], [0.66, 6.2], [0.05, 8.6]], { at: [side * 3.75, 11.6, -5.45], seg: 8 }),
      geo.torus(0.93, 0.1, { at: [side * 3.75, 14.45, -5.45], seg: 8, tubeSeg: 4 }),
      geo.torus(0.97, 0.1, { at: [side * 3.75, 17.45, -5.45], seg: 8, tubeSeg: 4 }),
      cross(0.8, { at: [side * 3.75, 20.55, -5.45], d: 0.14 }),
      slit(0.2, 1.3, { at: [side * 3.75, 15.9, -6.16], d: 0.18 }),
      slit(0.2, 1.3, { at: [side * 3.75, 13.0, -6.22], d: 0.18 }),
      slit(0.26, 1.25, { at: [side * 2.3, 16.3, -5.98], d: 0.18 }),
      cross(0.75, { at: [side * 2.3, 14.75, -6.0], d: 0.14 }));
  }
  for (const [, sx, sz] of CORNERS) {
    const tx = sx * 5.55, tz = sz * 5.55, hx = sx * 4.55, hz = sz * 4.55;
    hull.push(
      // layered hip pauldron over the socket
      [[2.55, 1.15, 0.62, 13.05, 1.12, 'ceramic'], [3.0, 1.35, 0.4, 12.2, 1.5, 'ceramic'], [3.3, 1.25, 0.16, 11.3, 1.72, 'shade'], [3.42, 0.26, 0.12, 10.66, 1.8, 'brass']]
        .map(([w, h, tilt, y, off, mat]) => geo.plate(w, h, 0.28, { bend: 2.3, mat, rot: [tilt, Math.atan2(-sx, -sz), 0], at: [hx + sx * off * 0.707, y, hz + sz * off * 0.707] })),
      slit(0.24, 0.85, { at: [hx + sx * 1.2, 12.25, hz + sz * 1.2], rot: [0.4, Math.atan2(-sx, -sz), 0], d: 0.16 }),
      geo.cone(0.28, 1.25, { at: [hx + sx * 0.45, 14.1, hz + sz * 0.45], seg: 6 }),
      // turret corbel: what stays behind when the turret is shot off
      geo.limb([sx * 3.7, 15.5, sz * 4.2], [sx * 5.35, 16.55, sz * 5.35], 0.5, { mat: 'ceramic', r2: 0.72, seg: 8 }),
      geo.limb([sx * 4.0, 14.2, sz * 4.3], [sx * 5.3, 16.3, sz * 5.3], 0.22, { mat: 'steel', seg: 5 }),
      geo.cyl(1.0, 0.55, { mat: 'brass', at: [tx, 17.0, tz], seg: 14 }),
      geo.cyl(0.55, 0.3, { mat: 'dark', at: [tx, 17.3, tz], seg: 8 }));
  }

  // ---- spire with open belfry -----------------------------------------------------------------------
  const spire = [
    geo.cyl(2.05, 0.85, { mat: 'ceramic', seg: 8, at: [0, 19.35, 0], bevel: 0.16 }),
    geo.cyl(2.14, 0.22, { mat: 'brass', seg: 8, at: [0, 19.72, 0] }),
    geo.cyl(2.0, 0.55, { mat: 'ceramic', seg: 8, at: [0, 21.35, 0], bevel: 0.14 }),
    geo.cyl(2.09, 0.18, { mat: 'brass', seg: 8, at: [0, 21.6, 0] }),
    geo.cyl(1.78, 2.55, { mat: 'ceramic', r2: 0.1, seg: 8, at: [0, 22.9, 0] }),
    geo.sphere(0.24, { at: [0, 24.2, 0], seg: [8, 5] }),
    cross(0.95, { at: [0, 24.85, 0], d: 0.16 }),
  ];
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * PI * 2, c = Math.cos(a), s = Math.sin(a);
    spire.push(geo.cyl(0.17, 1.4, { mat: 'ceramic', seg: 6, at: [s * 1.72, 20.45, c * 1.72] }),
      geo.tube([s * 1.8, 21.65, c * 1.8], [s * 0.12, 24.15, c * 0.12], 0.085, { mat: 'brass', seg: 4 }));
  }
  for (let i = 0; i < 4; i++) {
    const a = i / 4 * PI * 2, c = Math.cos(a), s = Math.sin(a);
    spire.push(arch(1.55, 1.55, 0.2, { mat: 'brass', frame: 0.14, point: 0.7, rot: [0, a, 0], at: [s * 1.74, 19.75, c * 1.74] }),
      arch(0.62, 1.25, 0.36, { mat: 'ceramic', frame: 0.12, point: 0.9, rot: [0, a, 0], at: [s * 1.38, 21.75, c * 1.38] }),
      arch(0.46, 1.08, 0.24, { mat: 'amber', point: 0.9, rot: [0, a, 0], at: [s * 1.4, 21.82, c * 1.4] }),
      pinnacle(Math.sin(a + PI / 4) * 2.15, 19.6, Math.cos(a + PI / 4) * 2.15, 0.27, 2.9));
  }

  const bell = [
    geo.lathe([[0.88, 19.72], [1.02, 19.72], [0.98, 19.82], [0.74, 20.02], [0.58, 20.28], [0.52, 20.7], [0.36, 20.96], [0.02, 21.0],
      [0.02, 20.84], [0.4, 20.74], [0.46, 20.28], [0.62, 20.02], [0.88, 19.72]], { mat: 'brass', seg: 15 }),
    geo.torus(0.68, 0.07, { at: [0, 20.12, 0], seg: 12, tubeSeg: 3, mat: 'dark' }),
    geo.cyl(0.14, 2.9, { mat: 'steel', axis: 'x', at: [0, 21.02, 0], seg: 8 }),
    geo.sphere(0.34, { mat: 'amber', at: [0, 19.86, 0], seg: [8, 6] }),
  ];

  // ---- rose window ----------------------------------------------------------------------------------
  const RY = 16.75, RZ = -6.12;
  const rose = [
    geo.cyl(1.5, 0.14, { mat: 'amber', axis: 'z', at: [0, RY, RZ], seg: 24 }),
    geo.torus(0.48, 0.11, { axis: 'z', at: [0, RY, RZ - 0.1], seg: 12, tubeSeg: 4 }),
    geo.torus(1.02, 0.07, { axis: 'z', at: [0, RY, RZ - 0.1], seg: 20, tubeSeg: 3 }),
    geo.torus(1.5, 0.11, { axis: 'z', at: [0, RY, RZ - 0.1], seg: 24, tubeSeg: 4 }),
    cross(0.62, { mat: 'brass', at: [0, RY, RZ - 0.14], d: 0.12 }),
  ];
  for (let i = 0; i < 12; i++) {
    const a = i / 12 * PI * 2, c = Math.cos(a), s = Math.sin(a);
    rose.push(geo.tube([c * 0.5, RY + s * 0.5, RZ - 0.1], [c * 1.48, RY + s * 1.48, RZ - 0.1], 0.065, { mat: 'brass', seg: 4 }),
      geo.torus(0.2, 0.05, { axis: 'z', at: [Math.cos(a + PI / 12) * 1.26, RY + Math.sin(a + PI / 12) * 1.26, RZ - 0.1], seg: 6, tubeSeg: 3 }));
  }

  // ---- heart, ring, chest doors ---------------------------------------------------------------------
  const heart = [geo.sphere(1.15, { mat: 'core', at: [0, 13.0, -6.32], scale: [1.16, 1.25, 0.48], seg: [20, 13] })];
  for (const a of [-1.0, -0.5, 0, 0.5, 1.0]) {
    heart.push(geo.torus(1.2, 0.065, { mat: 'brass', axis: 'z', arc: PI * 2, scale: [Math.max(0.06, Math.abs(Math.sin(a))) * 1.16, 1.24, 1], at: [0, 13, -6.32 - Math.cos(a) * 0.56], seg: 16, tubeSeg: 3 }));
  }
  for (const y of [-0.62, 0, 0.62]) {
    const w = Math.sqrt(1 - (y / 1.44) ** 2);
    heart.push(box(2.6 * w, 0.13, 0.16, { mat: 'brass', at: [0, 13 + y, -6.32 - 0.55 * w], bevel: 0.05 }));
  }
  const heartRing = [geo.torus(1.6, 0.12, { axis: 'z', at: [0, 13, -6.42], seg: 24, tubeSeg: 4 })];
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * PI * 2;
    heartRing.push(geo.sphere(0.19, { mat: i % 2 ? 'amber' : 'steel', at: [Math.cos(a) * 1.6, 13 + Math.sin(a) * 1.6, -6.48], seg: [6, 4] }));
  }
  const door = side => {
    const shape = new THREE.Shape();
    const X = x => -side * x; // authored for the left leaf (x < 0)
    shape.moveTo(X(-1.82), 11.05);
    shape.lineTo(X(-0.03), 11.05);
    shape.lineTo(X(-0.03), 15.55);
    shape.quadraticCurveTo(X(-1.55), 14.75, X(-1.82), 13.35);
    shape.lineTo(X(-1.82), 11.05);
    for (const [x0, top] of [[-1.42, 13.35], [-0.82, 14.15]]) {
      const hole = new THREE.Path();
      hole.moveTo(X(x0), 11.7);
      hole.lineTo(X(x0), top - 0.4);
      hole.lineTo(X(x0 + 0.15), top);
      hole.lineTo(X(x0 + 0.3), top - 0.4);
      hole.lineTo(X(x0 + 0.3), 11.7);
      hole.lineTo(X(x0), 11.7);
      shape.holes.push(hole);
    }
    const leaf = extrude(shape, 0.24, 'ceramic', 0.07, 8);
    leaf.translate(0, 0, -7.06);
    const out = [leaf,
      box(0.16, 4.2, 0.16, { mat: 'brass', at: [side * 0.14, 13.2, -7.3], bevel: 0.05 }),
      box(0.58, 0.15, 0.16, { mat: 'brass', at: [side * 0.34, 14.45, -7.3], bevel: 0.05 }),
      box(1.6, 0.18, 0.14, { mat: 'brass', at: [side * 0.95, 11.38, -7.28], bevel: 0.05 }),
      geo.cyl(0.17, 0.75, { mat: 'brass', at: [side * 1.84, 11.75, -7.0], seg: 7 }),
      geo.cyl(0.17, 0.75, { mat: 'brass', at: [side * 1.84, 13.05, -7.0], seg: 7 }),
      geo.limb([side * 1.84, 12.4, -6.95], [side * 1.84, 12.4, -6.35], 0.13, { mat: 'steel', seg: 5 }),
    ];
    return out;
  };

  // ---- organ pipes ----------------------------------------------------------------------------------
  const pipes = side => {
    const out = [];
    for (let i = 0; i < 6; i++) {
      const x = side * (0.38 + i * 0.57), z = 4.55 + 1.68 * Math.sqrt(1 - (x / 3.6) ** 2) + 0.3;
      const top = 20.1 - i * 0.78, bottom = 15.2 - i * 0.08;
      out.push(geo.cyl(0.25, top - bottom, { mat: 'brass', at: [x, (top + bottom) / 2, z], seg: 8 }),
        geo.cone(0.25, 0.75, { mat: 'steel', rot: [PI, 0, 0], at: [x, bottom - 0.37, z], seg: 6 }),
        geo.torus(0.27, 0.055, { mat: 'ceramic', at: [x, top - 0.35, z], seg: 8, tubeSeg: 3 }),
        slit(0.26, 0.55, { at: [x, bottom + 0.75, z + 0.24], d: 0.14 }));
    }
    return out;
  };

  // ---- belly hatch ----------------------------------------------------------------------------------
  const hatch = side => [
    geo.box(1.82, 0.26, 3.3, { at: [side * 0.93, 10.48, 0], bevel: 0.11 }),
    geo.cyl(0.14, 3.2, { mat: 'brass', axis: 'z', at: [side * 1.86, 10.58, 0], seg: 6 }),
    box(0.14, 0.16, 3.1, { mat: 'brass', at: [side * 0.12, 10.3, 0], bevel: 0.05 }),
    slit(0.9, 0.12, { at: [side * 0.95, 10.32, -0.8], d: 0.2, rot: [PI / 2, 0, 0] }),
    slit(0.9, 0.12, { at: [side * 0.95, 10.32, 0.8], d: 0.2, rot: [PI / 2, 0, 0] }),
  ];

  // ---- banners --------------------------------------------------------------------------------------
  const banner = side => {
    const shape = new THREE.Shape();
    shape.moveTo(-0.92, 0);
    shape.lineTo(0.92, 0);
    shape.lineTo(0.92, -5.1);
    shape.lineTo(0, -5.95);
    shape.lineTo(-0.92, -5.1);
    shape.lineTo(-0.92, 0);
    const cloth = extrude(shape, 0.07, 'cloth', 0.03, 2);
    cloth.rotateY(PI / 2);
    cloth.translate(side * 4.78, 16.5, 0);
    return [cloth,
      cross(1.75, { rot: [0, side * PI / 2, 0], at: [side * 4.87, 14.0, 0], d: 0.1 }),
      geo.cone(0.16, 0.5, { rot: [PI, 0, 0], at: [side * 4.78, 10.35, 0], seg: 6 })];
  };

  // ---- legs (authored with the outward diagonal as +Z, then turned into place) -----------------------
  const HL = [0, 11.6, -1.414], KL = [0, 6.5, 0.396], AL = [0, 1.5, 0];
  const lerp3 = (a, b, f, dz = 0) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f + dz];
  const TILT = Math.atan2(KL[2] - HL[2], HL[1] - KL[1]);
  const turn = (list, sx, sz) => {
    const flat = [list].flat(Infinity);
    for (const g of flat) { g.rotateY(Math.atan2(sx, sz)); g.translate(sx * 5.5, 0, sz * 5.5); }
    return flat;
  };
  const thighGeo = () => [
    geo.sphere(1.0, { at: HL, seg: [12, 8] }),
    geo.torus(1.02, 0.14, { mat: 'steel', axis: 'x', at: HL, seg: 14, tubeSeg: 4 }),
    geo.limb(HL, KL, 0.58, { mat: 'steel', seg: 8 }),
    geo.plate(2.75, 3.0, 0.32, { bend: 1.95, rot: [TILT, PI, 0], at: lerp3(HL, KL, 0.33, 1.08) }),
    [-1, 1].map(x => geo.plate(1.55, 3.3, 0.24, { bend: 1.1, mat: 'steel', rot: [0, -x * PI / 2, x * TILT], at: lerp3([x * 0.86, HL[1], HL[2]], [x * 0.86, KL[1], KL[2]], 0.45) })),
    geo.plate(2.8, 0.55, 0.38, { bend: 1.95, mat: 'brass', rot: [TILT, PI, 0], at: lerp3(HL, KL, 0.6, 1.1) }),
    geo.plate(2.35, 2.0, 0.28, { bend: 1.9, mat: 'shade', rot: [TILT, PI, 0], at: lerp3(HL, KL, 0.76, 0.92) }),
    slit(0.22, 1.5, { at: lerp3(HL, KL, 0.3, 1.27), rot: [-TILT, 0, 0], d: 0.16 }),
    cross(0.95, { at: lerp3(HL, KL, 0.79, 1.1), rot: [-TILT, 0, 0], d: 0.14 }),
    geo.tube([0, 10.7, -2.15], [0, 8.9, -1.5], 0.34, { mat: 'brass', seg: 8 }),
    geo.tube([0, 9.0, -1.55], [0, 6.9, -0.75], 0.2, { mat: 'dark', seg: 6 }),
    [-1, 1].map(x => [
      geo.limb([x * 0.95, 8.6, -0.4], [x * 1.0, 6.5, 0.396], 0.42, { mat: 'ceramic', r2: 0.72, seg: 7 }),
      geo.cyl(0.88, 0.34, { mat: 'brass', axis: 'x', at: [x * 1.06, 6.5, 0.396], seg: 14 }),
    ]),
  ];
  const kneeGeo = () => {
    const out = [
      geo.sphere(0.95, { mat: 'core', at: [0, 6.5, 0.7], scale: [0.98, 1.05, 0.95], seg: [14, 10] }),
      geo.cyl(0.66, 2.62, { mat: 'core', axis: 'x', at: [0, 6.5, 0.396], seg: 14 }),
      geo.torus(0.98, 0.1, { mat: 'brass', axis: 'z', at: [0, 6.5, 0.95], seg: 16, tubeSeg: 4 }),
    ];
    for (const x of [-0.42, 0, 0.42]) out.push(geo.torus(Math.sqrt(0.93 - x * x) + 0.04, 0.075, { mat: 'brass', axis: 'x', at: [x, 6.5, 0.7], seg: 14, tubeSeg: 3 }));
    return out;
  };
  const shinGeo = () => {
    const fin = new THREE.Shape();
    fin.moveTo(0.55, 1.35);
    fin.lineTo(2.25, 1.35);
    fin.lineTo(2.2, 2.35);
    fin.quadraticCurveTo(1.25, 3.0, 1.12, 5.15);
    fin.lineTo(0.55, 5.6);
    fin.lineTo(0.55, 1.35);
    const buttress = extrude(fin, 0.55, 'ceramic', 0.1, 8);
    buttress.rotateY(-PI / 2);
    const out = [
      geo.limb(KL, AL, 0.52, { mat: 'steel', seg: 8 }),
      geo.lathe([[0.02, 1.45], [1.34, 1.45], [1.42, 1.85], [1.2, 2.55], [1.12, 3.6], [1.18, 4.5], [1.02, 5.15], [0.6, 5.5], [0.02, 5.55]], { at: [0, 0, 0.16], seg: 12 }),
      geo.torus(1.2, 0.14, { at: [0, 2.55, 0.16], seg: 12, tubeSeg: 4 }),
      geo.torus(1.19, 0.14, { at: [0, 4.55, 0.16], seg: 12, tubeSeg: 4 }),
      buttress,
      geo.cone(0.26, 1.2, { at: [0, 6.0, 1.1], seg: 6, rot: [0.25, 0, 0] }),
    ];
    for (const x of [-1, 1]) {
      out.push(arch(0.95, 2.45, 0.3, { mat: 'brass', frame: 0.14, point: 0.8, rot: [0, x * PI / 2, 0], at: [x * 1.14, 2.3, 0.16] }),
        arch(0.78, 2.3, 0.2, { mat: 'amber', point: 0.8, rot: [0, x * PI / 2, 0], at: [x * 1.14, 2.38, 0.16] }),
        slit(0.1, 1.15, { at: [x * 0.4, 2.85, 1.42], rot: [0, x * PI / 2, 0], d: 0.14 }),
        geo.plate(1.5, 1.7, 0.22, { bend: 1.5, mat: 'shade', rot: [0.12, x > 0 ? -0.75 - PI / 2 : 0.75 + PI / 2, 0], at: [x * 1.04, 4.65, -0.6] }));
    }
    return out;
  };
  const footGeo = () => {
    const out = [
      geo.cyl(0.72, 2.3, { mat: 'brass', axis: 'x', at: AL, seg: 12 }),
      geo.lathe([[0.02, 0.2], [1.55, 0.2], [1.62, 0.48], [1.38, 0.95], [1.02, 1.42], [0.7, 1.7], [0.02, 1.78]], { seg: 14 }),
      geo.cyl(1.7, 0.3, { mat: 'steel', at: [0, 0.16, 0], seg: 14 }),
      geo.torus(1.42, 0.085, { mat: 'amber', at: [0, 0.9, 0], seg: 18, tubeSeg: 3 }),
      geo.limb([0, 0.85, -1.2], [0, 0.3, -2.0], 0.28, { mat: 'brass', r2: 0.12, seg: 5 }),
    ];
    for (const a of [-0.78, 0, 0.78]) {
      const s = Math.sin(a), c = Math.cos(a);
      out.push(geo.limb([s * 0.95, 1.25, c * 0.95], [s * 1.95, 0.7, c * 1.95], 0.46, { mat: 'ceramic', r2: 0.36, seg: 6 }),
        geo.limb([s * 1.95, 0.7, c * 1.95], [s * 2.55, 0.16, c * 2.55], 0.33, { mat: 'ceramic', r2: 0.13, seg: 6 }));
    }
    return out;
  };

  // ---- flank turrets --------------------------------------------------------------------------------
  const turretGeo = (tx, tz) => [
    geo.cyl(0.98, 0.34, { mat: 'steel', at: [tx, 17.42, tz], seg: 14 }),
    geo.lathe([[0.02, 17.55], [0.98, 17.55], [1.05, 17.95], [1.0, 18.55], [0.8, 19.1], [0.45, 19.5], [0.02, 19.62]], { at: [tx, 0, tz], seg: 14 }),
    geo.torus(1.04, 0.1, { at: [tx, 17.95, tz], seg: 14, tubeSeg: 3 }),
    slit(0.8, 0.15, { at: [tx, 19.08, tz - 0.8], d: 0.16, rot: [0.6, 0, 0] }),
    geo.cone(0.14, 0.7, { at: [tx, 19.9, tz], seg: 6 }),
    geo.plate(1.25, 1.1, 0.2, { bend: 1.3, mat: 'shade', rot: [0, -PI / 2, 0], at: [tx + 1.12, 18.25, tz] }),
    geo.plate(1.25, 1.1, 0.2, { bend: 1.3, mat: 'shade', rot: [0, PI / 2, 0], at: [tx - 1.12, 18.25, tz] }),
    cross(0.62, { rot: [-0.35, PI, 0], at: [tx, 18.95, tz + 0.95], d: 0.12 }),
  ];
  const gunGeo = (tx, tz) => {
    const out = [
      geo.cyl(0.55, 1.75, { mat: 'steel', axis: 'x', at: [tx, 18.25, tz - 0.78], seg: 12 }),
      geo.plate(1.85, 0.95, 0.22, { bend: 1.1, rot: [-0.25, 0, 0], at: [tx, 18.5, tz - 1.28] }),
    ];
    for (const x of [-0.43, 0.43]) out.push(
      geo.cyl(0.26, 0.85, { mat: 'brass', axis: 'z', at: [tx + x, 18.2, tz - 1.55], seg: 10 }),
      geo.cyl(0.165, 2.5, { mat: 'steel', axis: 'z', at: [tx + x, 18.2, tz - 2.95], seg: 8 }),
      geo.torus(0.21, 0.06, { mat: 'amber', axis: 'z', at: [tx + x, 18.2, tz - 2.55], seg: 10, tubeSeg: 3 }),
      geo.cyl(0.26, 0.5, { mat: 'brass', axis: 'z', at: [tx + x, 18.2, tz - 4.15], seg: 10 }),
      geo.cyl(0.13, 0.06, { mat: 'dark', axis: 'z', at: [tx + x, 18.2, tz - 4.42], seg: 8 }));
    return out;
  };

  const parts = [
    { name: 'hull', parent: -1, pivot: [0, 14, 0], geometry: hull, shadow: true },
    { name: 'spire', parent: 0, pivot: [0, 19.2, 0], geometry: spire, shadow: true },
    { name: 'bell', parent: 1, pivot: [0, 21.02, 0], geometry: bell, shadow: false },
    { name: 'rose', parent: 0, pivot: [0, RY, RZ], geometry: rose, shadow: false },
    { name: 'heart', parent: 0, pivot: [0, 13, -6.3], geometry: heart, shadow: false },
    { name: 'heartRing', parent: 0, pivot: [0, 13, -6.42], geometry: heartRing, shadow: false },
    { name: 'doorL', parent: 0, pivot: [-1.84, 13, -6.95], geometry: door(-1), shadow: true },
    { name: 'doorR', parent: 0, pivot: [1.84, 13, -6.95], geometry: door(1), shadow: true },
    { name: 'pipesL', parent: 0, pivot: [-1.8, 14.8, 6.1], geometry: pipes(-1), shadow: true },
    { name: 'pipesR', parent: 0, pivot: [1.8, 14.8, 6.1], geometry: pipes(1), shadow: true },
    { name: 'hatchL', parent: 0, pivot: [-1.86, 10.58, 0], geometry: hatch(-1), shadow: false },
    { name: 'hatchR', parent: 0, pivot: [1.86, 10.58, 0], geometry: hatch(1), shadow: false },
    { name: 'bannerL', parent: 0, pivot: [-4.7, 16.55, 0], geometry: banner(-1), shadow: true },
    { name: 'bannerR', parent: 0, pivot: [4.7, 16.55, 0], geometry: banner(1), shadow: true },
  ];
  for (const L of LEGS) {
    const { sx, sz } = L, thigh = parts.length, tx = sx * 5.55, tz = sz * 5.55;
    parts.push({ name: L.thigh, parent: -1, pivot: L.H.toArray(), geometry: turn(thighGeo(), sx, sz), shadow: true });
    parts.push({ name: L.shin, parent: thigh, pivot: [sx * 5.78, 6.5, sz * 5.78], geometry: turn(shinGeo(), sx, sz), shadow: true });
    parts.push({ name: L.foot, parent: thigh + 1, pivot: L.A.toArray(), geometry: turn(footGeo(), sx, sz), shadow: true });
    parts.push({ name: L.knee, parent: thigh + 1, pivot: [sx * 5.78, 6.5, sz * 5.78], geometry: turn(kneeGeo(), sx, sz), shadow: false });
    const turret = parts.length;
    parts.push({ name: L.turret, parent: 0, pivot: [tx, 17.3, tz], geometry: turretGeo(tx, tz), shadow: true });
    parts.push({ name: L.gun, parent: turret, pivot: [tx, 18.25, tz - 0.6], geometry: gunGeo(tx, tz), shadow: true });
  }
  return { parts };
}

function pose(p, u, t) {
  const A = K.anim, D = u.data, st = u.state, T = u.stateTime, sd = u.seed * 6.283;
  let dt = D.t === undefined ? -1 : t - D.t;
  const fresh = dt < 0 || dt > 1 || D.kneel === undefined;
  if (fresh) dt = 0;
  D.t = t;
  if (fresh || D.state !== st) {
    if (st === S.WINDUP || (st === S.ATTACK && D.leg === undefined)) {
      let leg = u.aimYaw > 0 ? 0 : 1;
      if (u.lost(LEGS[leg].knee)) leg = 1 - leg;
      D.leg = leg;
    }
    D.state = st;
  }
  if (D.legHint !== undefined && (st === S.WINDUP || st === S.ATTACK)) D.leg = D.legHint;
  const leg = D.leg ?? 1;

  let kneelT = 0, doorT = 0, hatchT = 0;
  if (st === S.SPECIAL) { kneelT = A.smooth(T / 1.3); doorT = A.smooth((T - 0.45) / 0.95); }
  else if (st === S.SPECIAL2) hatchT = A.smooth(T / 0.55);
  else if (st === S.DYING) { doorT = A.smooth((T - 0.35) / 0.45); hatchT = A.smooth((T - 0.9) / 0.6); }
  const engagedT = Math.abs(u.aimYaw) + Math.abs(u.aimPitch) > 0.03 ? 1 : 0;
  if (fresh) {
    D.kneel = kneelT; D.door = doorT; D.hatch = hatchT; D.engage = engagedT; D.rose = sd; D.ring = sd;
  } else {
    // Getting up is heavy work, slammed doors are not.
    const a = 1 - Math.exp(-dt * 6);
    D.kneel += (kneelT - D.kneel) * (1 - Math.exp(-dt * (kneelT < D.kneel ? 2.4 : 6)));
    D.door += (doorT - D.door) * (1 - Math.exp(-dt * (doorT < D.door ? 13 : 6)));
    D.hatch += (hatchT - D.hatch) * a;
    D.engage += (engagedT - D.engage) * (1 - Math.exp(-dt * 2.5));
  }

  let dx = 0, dy = 0, dz = 0, rx = 0, ry = 0, rz = 0;
  let bellX = Math.sin(t * 1.7 + sd) * 0.11, bellZ = Math.sin(t * 1.23 + sd) * 0.07, ban = 0, pipe = 0;
  let heartK = 1, roseK = 1 + 0.15 * Math.sin(t * 1.1 + sd), roseSpin = 0.12, all = 1, die = 0;
  F.fill(0);

  // idle breathing and weight shift
  const g = A.gait(u, STRIDE), k = st === S.DYING ? 0 : g.k;
  dy += Math.sin(t * 0.72 + sd) * 0.16 * (1 - k);
  dx += Math.sin(t * 0.27 + sd) * 0.18 * (1 - k);
  rz += Math.sin(t * 0.31 + sd) * 0.009;
  rx += Math.sin(t * 0.43 + sd) * 0.007;

  if (k > 0.001) {
    const cyc = u.walk / STRIDE + u.seed;
    for (let i = 0; i < 4; i++) {
      let ph = cyc + OFFS[i];
      ph -= Math.floor(ph);
      let z, y = 0, tilt = 0;
      if (ph < DUTY) z = -STRIDE * DUTY / 2 + STRIDE * ph;
      else {
        const s = (ph - DUTY) / (1 - DUTY);
        z = STRIDE * DUTY * (0.5 - A.smooth(s));
        y = Math.sin(s * PI) * 1.9;
        tilt = Math.sin(s * PI * 2) * 0.28;
      }
      F[i * 5 + 1] += y * k; F[i * 5 + 2] += z * k; F[i * 5 + 3] += tilt * k;
    }
    const w = cyc * PI * 2;
    dy += (-0.58 - 0.2 * (0.5 + 0.5 * Math.cos(w * 4))) * k;
    dx -= Math.sin(w) * 0.38 * k;
    rz += Math.sin(w) * 0.032 * k;
    rx += Math.sin(w * 2 + 0.6) * 0.022 * k;
    ry += Math.sin(w) * 0.028 * k;
    bellX += Math.sin(w * 2 - 1) * 0.2 * k;
    bellZ += Math.sin(w - 0.8) * 0.17 * k;
    ban += (0.06 + 0.07 * Math.abs(Math.sin(w * 2))) * k;
  }

  const fl = A.flinch(u, 7);
  if (fl > 0) {
    rx += fl * 0.012 * Math.sin(u.hitTime * 30);
    dz += fl * 0.07;
  }

  switch (st) {
    case S.WINDUP: {
      const L = LEGS[leg], e = A.smooth((T - 0.2) / 1.05), pre = A.bump(T / 0.5), j = leg * 5;
      F[j] += L.sx * 0.9 * e; F[j + 1] += 6.0 * e + Math.sin(T * 23) * 0.07 * e; F[j + 2] -= 2.6 * e; F[j + 3] += 0.5 * e;
      dy += -0.5 * pre + 0.35 * e; rx += 0.11 * e; rz += L.sx * 0.075 * e; dx -= L.sx * 0.95 * e; dz += 0.85 * e;
      bellX += 0.3 * e;
      heartK += 2.6 * e; roseK += 1.6 * e; roseSpin += 2.2 * e;
      break;
    }
    case S.ATTACK: {
      const L = LEGS[leg], j = leg * 5, up = 1 - A.clamp01(T / STOMP_HIT) ** 2, back = A.smooth((T - 0.85) / 1.1);
      F[j] += L.sx * 0.9 * (1 - back); F[j + 1] += 6.0 * up + 1.2 * A.bump((T - 0.85) / 1.1);
      F[j + 2] -= 2.6 * (1 - back); F[j + 3] += 0.5 * up;
      dy += 0.35 * up; rx += 0.11 * up; rz += L.sx * 0.075 * up; dx -= L.sx * 0.95 * up; dz += 0.85 * up;
      const tau = T - STOMP_HIT;
      if (tau > 0) {
        const d = Math.exp(-tau * 2.3);
        dy -= 1.55 * d * Math.sin(tau * 6.5);
        rx -= 0.12 * d * Math.sin(tau * 5.3);
        rz -= L.sx * 0.065 * d * Math.sin(tau * 5.9);
        bellX += 0.8 * Math.exp(-tau * 0.9) * Math.sin(tau * 4.2);
        ban += 0.5 * d * Math.abs(Math.sin(tau * 6));
        pipe = d * Math.abs(Math.sin(tau * 8));
        roseK += 2 * d; heartK += 2 * d; roseSpin += 2.2 * d;
      }
      break;
    }
    case S.STAGGER: {
      const b = Math.exp(-T * 1.25), e = A.smooth(T / 0.25);
      dy -= 1.7 * e * b; rx += 0.14 * e * b + 0.035 * b * Math.sin(T * 9); rz += 0.075 * b * Math.sin(T * 6.5); dz += 0.95 * e * b;
      bellX += 0.7 * b * Math.sin(T * 4.5); ban += 0.35 * b;
      heartK += b * (1.5 + 1.5 * Math.sin(T * 21));
      roseK *= 1 - 0.6 * b * (0.5 + 0.5 * Math.sin(T * 27));
      break;
    }
    case S.SPECIAL2: {
      const c = (T % 0.85) / 0.85, cough = A.bump(Math.min(1, c * 2.2)) * D.hatch;
      dy += 0.75 * D.hatch + 0.5 * cough; rx += 0.05 * D.hatch - 0.055 * cough;
      pipe = cough;
      bellX += 0.25 * Math.sin(T * 5) * D.hatch;
      ban += 0.18 * cough;
      roseK += 1.5 * cough; heartK += 1.2 * cough; roseSpin += 1.4;
      break;
    }
    case S.JUMP: {
      const e = A.smooth(T / 0.5);
      dy -= 1.2 * e; rx += 0.06 * e;
      break;
    }
    case S.CLIMB: {
      rx += 0.2 * A.smooth(T / 0.8);
      for (let i = 0; i < 4; i++) F[i * 5 + 1] += Math.max(0, Math.sin(t * 1.6 + i * PI / 2)) * 1.6;
      break;
    }
    case S.DYING: {
      die = T;
      const shake = (1 - A.smooth((T - 2.3) / 1.5)) * A.smooth(T / 0.2);
      dx += Math.sin(t * 29) * 0.16 * shake; dz += Math.sin(t * 23 + 1) * 0.13 * shake;
      rz += Math.sin(t * 17) * 0.026 * shake; ry += Math.sin(t * 13) * 0.032 * shake;
      const f1 = A.smooth((T - 0.9) / 0.95), c = A.clamp01((T - 2.1) / 1.7), fall = c * c;
      const tau = T - 3.8, bounce = tau > 0 ? Math.exp(-tau * 2.6) * Math.abs(Math.sin(tau * 7)) * 0.85 : 0;
      dy -= 2.1 * f1 * (1 - fall) + 10.15 * fall - bounce;
      rx -= 0.14 * f1 * (1 - 0.6 * fall) + 0.045 * fall;
      rz += 0.15 * f1 * (1 - 0.45 * fall);
      for (let i = 0; i < 4; i++) {
        const L = LEGS[i], spread = (i === 0 ? f1 * 1.9 * (1 - fall) : 0) + fall * (2.7 + 0.5 * i / 3);
        F[i * 5] += L.sx * spread; F[i * 5 + 2] += L.sz * spread; F[i * 5 + 4] -= L.sx * 0.45 * fall;
        F[i * 5 + 1] += shake * Math.max(0, Math.sin(t * (5 + i) + i * 2)) * 0.9;
      }
      bellX += 0.9 * Math.sin(t * 6) * shake; bellZ += 0.7 * Math.sin(t * 7.3) * shake;
      ban += 0.55 * shake * Math.abs(Math.sin(t * 8)) + 0.3 * fall;
      heartK = T < 3.8 ? 3 + 2.6 * A.smooth(T / 3.8) + Math.sin(t * 15) : 6 * Math.exp(-(T - 3.8) * 0.85) * (0.75 + 0.25 * Math.sin(t * 7));
      roseK = (1 + 1.2 * Math.sin(t * 21) * shake) * (1 - A.smooth((T - 3.2) / 1.2));
      roseSpin = 5 * shake;
      all = T < 3.9 ? 1 + 0.55 * shake * Math.sin(t * 19) : A.lerp(1, 0.1, A.smooth((T - 3.9) / 2.2));
      break;
    }
    default: break;
  }

  // kneel: blends in and out so the boss never pops between states
  const kn = D.kneel;
  if (kn > 0.001) {
    // Sinks back onto its hind legs with the chest raised, so the heart stays inside its hit zone.
    dy -= 2.25 * kn; rx += 0.21 * kn; dz += 0.3 * kn;
    for (let i = 0; i < 4; i++) {
      const L = LEGS[i], spread = (L.sz > 0 ? 1.45 : 0.55) * kn;
      F[i * 5] += L.sx * spread; F[i * 5 + 2] += L.sz * spread;
    }
  }

  // shot-out knees: the corner sags and that leg drags
  for (let i = 0; i < 4; i++) {
    const L = LEGS[i];
    if (!u.lost(L.knee)) continue;
    dy -= 0.72; rz -= L.sx * 0.052; rx += L.sz * 0.042;
    F[i * 5] += L.sx * 0.75; F[i * 5 + 2] += L.sz * 0.75; F[i * 5 + 1] *= 0.25; F[i * 5 + 4] -= L.sx * 0.22;
    p.hide(L.knee);
  }
  if (st !== S.DYING && dy < -4.6) dy = -4.6;

  p.rot('hull', rx, ry, rz);
  p.move('hull', dx, dy, dz);
  _qh.setFromEuler(_e.set(rx, ry, rz, 'YXZ'));
  for (let i = 0; i < 4; i++) {
    const L = LEGS[i], j = i * 5;
    _hip.copy(L.H).sub(HULL_PIVOT).applyQuaternion(_qh).add(HULL_PIVOT);
    _hip.x += dx; _hip.y += dy; _hip.z += dz;
    solveLeg(p, L, _hip, L.A.x + F[j], L.A.y + Math.max(0, F[j + 1]), L.A.z + F[j + 2], F[j + 3], F[j + 4]);
    p.glow(L.knee, (0.72 + 0.2 * Math.sin(t * 2.1 + i * 1.6)) * (die > 0 ? 1 - A.smooth((die - 1.5 - i * 0.5) / 0.8) : 1));

    // turrets: idle they watch their own quarter, engaged they track the target
    if (u.lost(L.turret)) { p.hide(L.turret); continue; }
    const home = (L.sz < 0 ? -L.sx * 0.35 : PI + L.sx * 0.45) + Math.sin(t * 0.37 + i * 1.9 + sd) * 0.28;
    let want = u.aimYaw, wantPitch = Math.max(-0.65, Math.min(0.6, u.aimPitch)), engage = D.engage;
    const order = D.aims?.[i];
    let firing = !D.aims, warn = 0;
    if (D.aims) {
      engage = 0;
      if (order) {
        order.t0 ??= t;
        const age = t - order.t0;
        if (age >= 0 && age < AIM_HOLD) {
          // Own target, from the event: turn the world point into hull space.
          // where the hull's bob and tilt have carried this turret
          const c = Math.cos(u.yaw), s = Math.sin(u.yaw), cr = Math.cos(rx), sr = Math.sin(rx);
          const px = L.sx * 5.55 + dx, pz = 4.2 * sr + L.sz * 5.55 * cr + dz;
          const wx = order.x - (u.x + px * c + pz * s), wz = order.z - (u.z - px * s + pz * c);
          want = Math.atan2(-wx, -wz) - u.yaw - ry;
          wantPitch = Math.atan2(order.y - (u.y + 14 + dy + 4.2 * cr - L.sz * 5.55 * sr), Math.hypot(wx, wz));
          engage = 1;
          firing = age > AIM_IN - 0.1;
          warn = firing ? 0 : age / AIM_IN;
        }
      }
    }
    let turn = want - home;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    let yaw = home + turn * engage;
    let pitch = A.lerp(0.06 + Math.sin(t * 0.53 + i * 2.3) * 0.08, wantPitch, engage);
    if (D.aims) {
      // Each turret swings at its own pace; the hull's tilt is taken back out of the elevation.
      const turns = D.turn ??= [], b = fresh || turns[i] === undefined ? 1 : 1 - Math.exp(-dt * 9);
      const cur = turns[i] ??= [yaw, pitch];
      cur[0] += Math.atan2(Math.sin(yaw - cur[0]), Math.cos(yaw - cur[0])) * b;
      cur[1] += (pitch - cur[1]) * b;
      yaw = cur[0]; pitch = Math.max(-1.1, Math.min(0.75, cur[1] - engage * rx * Math.cos(yaw)));
    } else pitch -= 0.3 * kn;
    p.glow(L.gun, 1 + 2.4 * warn);
    let recoil = firing && u.shotTime < 1.3 ? Math.exp(-Math.max(0, u.shotTime - i * 0.07) * 9) * (u.shotTime >= i * 0.07 ? 1 : 0) : 0;
    if (st === S.ATTACK) recoil *= 0.35;
    if (die > 0) {
      const droop = A.smooth((die - 1.2 - i * 0.35) / 1.1);
      pitch = A.lerp(pitch + Math.sin(t * 9 + i) * 0.25 * (1 - droop), -0.75, droop);
      yaw += Math.sin(t * 4 + i * 2) * 0.5 * (1 - droop);
      recoil = 0;
    }
    p.rot(L.turret, 0, yaw, die > 0 ? L.sx * -0.5 * A.smooth((die - 3.6) / 0.9) : 0);
    p.rot(L.gun, pitch + recoil * 0.07, 0, 0);
    p.move(L.gun, 0, 0, recoil * 0.6);
  }

  // heart and chest doors
  const beat = Math.max(0, Math.sin(t * 2.6 + sd)) ** 4;
  if (die === 0) heartK = 0.78 + (heartK - 1) * 0.22 + 0.3 * beat + 0.22 * D.door;
  p.glow('heart', heartK);
  p.scale('heart', 1 + 0.045 * beat + 0.07 * D.door * (0.6 + 0.4 * Math.sin(t * 5)));
  D.ring += dt * (0.5 + 3.2 * D.door + (die > 0 && die < 4 ? 5 : 0));
  p.rot('heartRing', 0, 0, D.ring);
  p.glow('heartRing', 0.9 + 0.5 * D.door);
  const over = st === S.SPECIAL && T > 1.2 && T < 2.4 ? Math.sin((T - 1.2) * 9) * Math.exp(-(T - 1.2) * 4) * 0.2 : 0;
  const door = 2.15 * D.door + over;
  p.rot('doorL', 0, door, die > 0 ? 0.5 * A.smooth((die - 2.4) / 1) : 0);
  p.rot('doorR', 0, -door, die > 0 ? -0.35 * A.smooth((die - 2.8) / 1) : 0);

  p.rot('hatchL', 0, 0, -1.55 * D.hatch);
  p.rot('hatchR', 0, 0, 1.55 * D.hatch);

  // organ pipes pump in opposition
  const hum = Math.sin(t * 1.9 + sd) * 0.06;
  p.move('pipesL', 0, hum + pipe * 0.55 * (0.6 + 0.4 * Math.sin(t * 11)), 0);
  p.move('pipesR', 0, -hum + pipe * 0.55 * (0.6 + 0.4 * Math.sin(t * 11 + PI)), 0);

  p.rot('bannerL', Math.sin(t * 1.1 + sd) * 0.05, 0, -(0.04 + 0.035 * (1 + Math.sin(t * 1.43 + sd)) + ban));
  p.rot('bannerR', Math.sin(t * 1.2 + sd + 2) * 0.05, 0, 0.04 + 0.035 * (1 + Math.sin(t * 1.31 + sd + 1.7)) + ban);

  D.rose += dt * roseSpin;
  p.glow('rose', roseK);
  p.glow('hull', 1 + 0.14 * Math.sin(t * 1.3 + sd) + 0.25 * (roseK - 1) * (die > 0 ? 0 : 1));
  p.glow('spire', 1 + 0.18 * Math.sin(t * 0.9 + sd + 1));
  if (die > 0) {
    const tip = A.clamp01((die - 2.55) / 1.6), f = tip * tip;
    p.rot('spire', -0.25 * f, 0.5 * f, -1.7 * f);
    p.move('spire', 3.6 * f, -2.6 * f, -0.8 * f);
    bellZ += 0.6 * f;
    p.move('bell', 0.9 * f, -0.6 * f, 0);
    const drop = A.clamp01((die - 3.15) / 0.95), q = drop * drop;
    p.rot('rose', -1.35 * q, 0, D.rose);
    p.move('rose', 0.6 * q, -4.6 * q, -2.4 * q);
    const splay = A.smooth((die - 2.7) / 1.4);
    p.rot('pipesL', 0.35 * splay, 0, 0.8 * splay);
    p.rot('pipesR', 0.55 * splay, 0, -0.65 * splay);
  } else p.rot('rose', 0, 0, D.rose);
  p.rot('bell', bellX, 0, bellZ);
  p.glowAll(all);
}

/** Continuous effects: footfall dust, the stomp, drone exhaust, burning stumps and the death blasts. */
function frame(u, dt, ctx) {
  const fx = ctx?.fx;
  if (!fx?.emit || !ctx.partPoint) return;
  const D = u.data, st = u.state, T = u.stateTime;
  if (D.waves?.length) runWaves(D, dt, fx);
  if (u.dist > 260) return;
  const at = (part, x, y, z) => ctx.partPoint(part, [x, y, z]);

  if (st === S.MOVE && u.speed > 0.4) {
    const cyc = u.walk / STRIDE + u.seed;
    D.air ??= [false, false, false, false];
    for (let i = 0; i < 4; i++) {
      let ph = cyc + OFFS[i];
      ph -= Math.floor(ph);
      const air = ph >= DUTY;
      if (D.air[i] && !air) {
        const L = LEGS[i], pt = at(L.foot, L.A.x, 0.3, L.A.z);
        if (pt) {
          fx.emit('dust', pt, { count: 9, scale: 2.4 });
          fx.shakeAt?.(pt[0], pt[1], pt[2], 26);
        }
      }
      D.air[i] = air;
    }
  }
  if (st === S.ATTACK) {
    if (!D.stomped && T >= STOMP_HIT && T < 0.8) {
      D.stomped = true;
      const L = LEGS[D.leg ?? 1], pt = at(L.foot, L.A.x, 0.3, L.A.z);
      if (pt) {
        fx.emit('dust', pt, { count: 30, scale: 4.5 });
        fx.sparks?.(pt[0], pt[1], pt[2], 22, { speed: 12, size: 1.8, life: 0.7 });
        fx.shards?.(pt[0], pt[1] + 0.5, pt[2], 18, 0.25);
        fx.shakeAt?.(pt[0], pt[1], pt[2], 70);
      }
    }
  } else D.stomped = false;

  D.fxT = (D.fxT || 0) - dt;
  if (D.fxT > 0) return;
  if (st === S.DYING) {
    D.fxT = T < 4 ? 0.28 : 0.6;
    if (T < 4.2) {
      const pt = at('hull', (Math.random() - 0.5) * 9, 11 + Math.random() * 9, (Math.random() - 0.5) * 12);
      if (pt) {
        fx.explosion?.(pt[0], pt[1], pt[2], 2.2 + Math.random() * 2.8, 'core');
        fx.sparks?.(pt[0], pt[1], pt[2], 14, { speed: 10, size: 1.5, life: 0.7 });
        fx.emit('smoke', pt, { count: 6, scale: 2.6 });
      }
    }
    if (!D.boomed && T >= 3.8) {
      D.boomed = true;
      const pt = at('hull', 0, 13, 0);
      if (pt) {
        fx.explosion?.(pt[0], pt[1], pt[2], 9, 'core');
        fx.emit('dust', [pt[0], u.y + 0.5, pt[2]], { count: 40, scale: 6 });
        fx.shards?.(pt[0], pt[1], pt[2], 40, 0.35);
        fx.shakeAt?.(pt[0], pt[1], pt[2], 120);
      }
    }
    if (T > 3.6) {
      const pt = at('hull', (Math.random() - 0.5) * 8, 17, (Math.random() - 0.5) * 10);
      if (pt) { fx.emit('smoke', pt, { count: 5, scale: 3.4 }); fx.emit('ember', pt, { count: 8, scale: 2 }); }
    }
    return;
  }
  D.boomed = false;
  D.fxT = 0.38;
  if (st === S.SPECIAL2) {
    D.fxT = 0.28;
    const pt = at('hull', 0, 10.2, 0);
    if (pt) {
      fx.emit('smoke', pt, { count: 4, scale: 1.8 });
      fx.sparks?.(pt[0], pt[1], pt[2], 9, { speed: 7, size: 1.2, life: 0.5 });
    }
  }
  if (!u.parts) return;
  for (let i = 0; i < 4; i++) {
    const L = LEGS[i];
    if (u.lost(L.knee) && Math.random() < 0.7) {
      const pt = at(L.shin, L.sx * 5.9, 6.5, L.sz * 5.9);
      if (pt) { fx.emit('smoke', pt, { count: 3, scale: 1.5 }); fx.sparks?.(pt[0], pt[1], pt[2], 5, { speed: 5, size: 1, life: 0.4 }); }
    }
    if (u.lost(L.turret) && Math.random() < 0.7) {
      const pt = at('hull', L.sx * 5.55, 17.6, L.sz * 5.55);
      if (pt) { fx.emit('smoke', pt, { count: 3, scale: 1.8 }); fx.emit('ember', pt, { count: 3, scale: 1 }); }
    }
  }
}

/** The stomp's shockwave: a front of dust that runs out from the foot at the speed the server hits with. */
function runWaves(D, dt, fx) {
  for (let w = D.waves.length - 1; w >= 0; w--) {
    const wave = D.waves[w];
    wave.age += dt;
    if (wave.age > wave.life) { D.waves.splice(w, 1); continue; }
    wave.next -= dt;
    if (wave.next > 0) continue;
    wave.next = 0.09;
    const r = Math.max(2, wave.radius * wave.age / wave.life), n = Math.min(26, Math.ceil(r * 1.1));
    const turn = Math.random() * PI * 2;
    for (let i = 0; i < n; i++) {
      const a = turn + i / n * PI * 2, pt = [wave.x + Math.cos(a) * r, wave.y + 0.4, wave.z + Math.sin(a) * r];
      fx.emit('dust', pt, { count: 2, scale: 2.6 });
      if (i % 5 === 0) fx.sparks?.(pt[0], pt[1], pt[2], 2, { speed: 6, size: 1.3, life: 0.35 });
    }
  }
}

function custom(name, args, ctx) {
  const unit = ctx?.unit;
  if (!unit) return;
  const D = unit.data, fx = ctx.fx;
  switch (name) {
    case 'aim':
      (D.aims ??= [null, null, null, null])[args[0]] = { x: args[1], y: args[2], z: args[3] };
      break;
    case 'stomp': {
      const dx = args[0] - unit.x, dz = args[2] - unit.z;
      D.legHint = dx * Math.cos(unit.yaw) - dz * Math.sin(unit.yaw) < 0 ? 0 : 1;
      break;
    }
    case 'shockwave':
      (D.waves ??= []).push({ x: args[0], y: args[1], z: args[2], radius: args[3], life: args[4] / 1000, age: 0, next: 0 });
      break;
    case 'slam': {
      const pt = ctx.partPoint?.('heart', [0, 13, -7.2]);
      if (pt && fx?.sparks) { fx.sparks(pt[0], pt[1], pt[2], 30, { speed: 11, size: 1.6, life: 0.6 }); fx.shakeAt?.(pt[0], pt[1], pt[2], 55); }
      break;
    }
    case 'kneel': case 'rise':
      fx?.emit?.('dust', [unit.x, unit.y + 0.5, unit.z], { count: 36, scale: 5 });
      fx?.shakeAt?.(unit.x, unit.y, unit.z, name === 'kneel' ? 90 : 50);
      break;
    default: break;
  }
}

export default {
  id: 'cathedral',
  build,
  pose,
  frame,
  custom,
};
