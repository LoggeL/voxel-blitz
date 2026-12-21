/**
 * Rigging toolkit of the Iron Choir models: two-bone legs and arms, the walk cycle of one foot, critically damped
 * springs. Plain math on numbers, no allocation after the module-level setup of a limb.
 *
 * Angles follow p.rot(): +rx swings a hanging limb toward -Z (forward).
 */
import * as THREE from '../../vendor/three.module.js';

const PI = Math.PI, TAU = PI * 2;
export const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
export const mix = (a, b, t) => a + (b - a) * t;
export const frac = x => x - Math.floor(x);
export const smooth = x => { const t = x < 0 ? 0 : x > 1 ? 1 : x; return t * t * (3 - 2 * t); };
export const wrapAngle = a => { const x = (a + PI) % TAU; return x < 0 ? x + PI : x - PI; };
/** Angle of the direction (dy, dz) from straight down, positive toward -Z. */
export const hang = (dy, dz) => Math.atan2(-dz, -dy);
const acos = x => Math.acos(x < -1 ? -1 : x > 1 ? 1 : x);

// ---- 3x3 rotations, row-major ----------------------------------------------------------------------------

/** YXZ Euler to a row-major 3x3 at `o` of `out`. */
export function eulerTo(out, o, x, y, z) {
  const a = Math.cos(x), b = Math.sin(x), c = Math.cos(y), d = Math.sin(y), e = Math.cos(z), f = Math.sin(z);
  out[o] = c * e + d * f * b; out[o + 1] = d * e * b - c * f; out[o + 2] = a * d;
  out[o + 3] = a * f; out[o + 4] = a * e; out[o + 5] = -b;
  out[o + 6] = c * f * b - d * e; out[o + 7] = d * f + c * e * b; out[o + 8] = a * c;
}

/** Row-major 3x3 rotation back into the pose array as YXZ Euler angles. */
export function toEuler(m, r, i) {
  const s = m[5];
  r[i] = Math.asin(s < -1 ? 1 : s > 1 ? -1 : -s);
  if (s > -0.99999 && s < 0.99999) { r[i + 1] = Math.atan2(m[2], m[8]); r[i + 2] = Math.atan2(m[3], m[4]); }
  else { r[i + 1] = Math.atan2(-m[6], m[0]); r[i + 2] = 0; }
}

/** out = a * b, 3x3 matrices at offsets ao and bo. */
export function mul(out, a, ao, b, bo) {
  for (let i = 0; i < 9; i += 3) {
    const x = a[ao + i], y = a[ao + i + 1], z = a[ao + i + 2];
    for (let j = 0; j < 3; j++) out[i + j] = x * b[bo + j] + y * b[bo + 3 + j] + z * b[bo + 6 + j];
  }
}

/** Rotation by `angle` around the horizontal axis (nx, 0, nz). */
export function axisTo(o, nx, nz, angle) {
  const c = Math.cos(angle), s = Math.sin(angle), q = 1 - c;
  o[0] = c + q * nx * nx; o[1] = -s * nz; o[2] = q * nx * nz;
  o[3] = s * nz; o[4] = c; o[5] = -s * nx;
  o[6] = q * nx * nz; o[7] = s * nx; o[8] = c + q * nz * nz;
}

// ---- legs ---------------------------------------------------------------------------------------------------

/**
 * A leg that bends in its fore-aft plane. `hip`, `knee`, `ankle` are rest points [x, y, z]; `bend` +1 puts the knee
 * in front of the hip-ankle line (a human), -1 behind it (a bird leg, a hind paw).
 */
export function sagittalLeg(hip, knee, ankle, bend = 1) {
  const l1 = Math.hypot(knee[1] - hip[1], knee[2] - hip[2]), l2 = Math.hypot(ankle[1] - knee[1], ankle[2] - knee[2]);
  return { hip, ankle, l1, l2, bend, r1: hang(knee[1] - hip[1], knee[2] - hip[2]), r2: hang(ankle[1] - knee[1], ankle[2] - knee[2]),
    min: Math.abs(l1 - l2) + 0.06 * (l1 + l2), max: (l1 + l2) * 0.996 };
}

/** Result of bendLeg(): rx of the upper and the lower part, and their sum (subtract it from a foot's pitch). */
export const legOut = { upper: 0, lower: 0, sum: 0 };

/** Reach from the hip to (dy, dz), both relative to the hip as it is now. */
export function bendLeg(L, dy, dz) {
  const d = clamp(Math.hypot(dy, dz), L.min, L.max), aim = hang(dy, dz);
  const a1 = aim + L.bend * acos((L.l1 * L.l1 + d * d - L.l2 * L.l2) / (2 * L.l1 * d));
  const a2 = hang(L.l1 * Math.cos(a1) - d * Math.cos(aim), L.l1 * Math.sin(a1) - d * Math.sin(aim));
  legOut.upper = a1 - L.r1;
  legOut.lower = wrapAngle(a2 - L.r2 - legOut.upper);
  legOut.sum = legOut.upper + legOut.lower;
  return legOut;
}

/**
 * A leg that reaches sideways from its hip with the knee up (spiders, crawlers): it yaws around the hip and bends in
 * the vertical plane through hip and foot. Rest points as above.
 */
export function radialLeg(hip, knee, foot) {
  const hx = foot[0] - hip[0], hz = foot[2] - hip[2], reach = Math.hypot(hx, hz), dx = hx / reach, dz = hz / reach;
  const kr = (knee[0] - hip[0]) * dx + (knee[2] - hip[2]) * dz, ky = knee[1] - hip[1], fy = foot[1] - hip[1];
  const l1 = Math.hypot(kr, ky), l2 = Math.hypot(reach - kr, fy - ky);
  return { hip, knee, foot, dx, dz, nx: -dz, nz: dx, az: Math.atan2(-dz, dx), l1, l2,
    t1: Math.atan2(ky, kr), t2: Math.atan2(fy - ky, reach - kr), min: Math.abs(l1 - l2) + 0.03 * (l1 + l2), max: (l1 + l2) * 0.994 };
}

/** Result of spreadLeg(): yaw around the hip, then the bend of both bones around the leg's normal (nx, 0, nz). */
export const spreadOut = { yaw: 0, upper: 0, lower: 0 };

/** Reach from the hip to (vx, vy, vz) relative to the hip as it is now. */
export function spreadLeg(L, vx, vy, vz) {
  const r = Math.max(1e-4, Math.hypot(vx, vz)), raw = Math.hypot(r, vy), d = clamp(raw, L.min, L.max);
  const aim = Math.atan2(vy, r);
  const a = aim + acos((L.l1 * L.l1 + d * d - L.l2 * L.l2) / (2 * L.l1 * d));
  const b = Math.atan2(Math.sin(aim) * d - L.l1 * Math.sin(a), Math.cos(aim) * d - L.l1 * Math.cos(a));
  spreadOut.yaw = r > 1e-3 ? wrapAngle(Math.atan2(-vz, vx) - L.az) : 0;
  spreadOut.upper = wrapAngle(a - L.t1);
  spreadOut.lower = wrapAngle(b - L.t2 - spreadOut.upper);
  return spreadOut;
}

const _yaw = new Float64Array(9), _axis = new Float64Array(9), _turn = new Float64Array(9), _angles = new Float64Array(3);

/** Rotate a part by Ry(yaw) * R(axis (nx, 0, nz), angle). */
export function rotAxis(p, part, nx, nz, angle, yaw = 0) {
  axisTo(_axis, nx, nz, angle);
  if (yaw) { eulerTo(_yaw, 0, 0, yaw, 0); mul(_turn, _yaw, 0, _axis, 0); toEuler(_turn, _angles, 0); } else toEuler(_axis, _angles, 0);
  p.rot(part, _angles[0], _angles[1], _angles[2]);
}

/**
 * One foot of a walk at cycle position `phase`: planted for `duty` of the cycle while the body passes over it, then
 * swung forward. `stride` is the distance walked in a full cycle, so a planted foot does not slide at any speed.
 * Returns the shared { z offset (forward is -), y lift, swing 0..1 (0 while planted), load 0..1 (how far a planted
 * foot is through its stance, 1 in the air) }.
 */
export const footOut = { z: 0, y: 0, swing: 0, load: 0, heel: 0, pitch: 0 };
export function walkFoot(phase, stride, duty, lift) {
  const f = frac(phase), half = stride * duty * 0.5;
  if (f < duty) {
    footOut.load = f / duty; footOut.swing = 0; footOut.y = 0;
    footOut.heel = smooth((footOut.load - 0.76) / 0.24); footOut.pitch = -0.42 * footOut.heel;
    footOut.z = half * (2 * footOut.load - 1);
  } else {
    const s = (f - duty) / (1 - duty);
    footOut.load = 1; footOut.swing = s; footOut.heel = 1 - smooth(s); footOut.pitch = -0.42 * footOut.heel + 0.3 * Math.sin(s * PI) * s;
    // Quick off the ground, long through the air, a hard set-down.
    footOut.z = half * (1 - 2 * smooth(s));
    footOut.y = lift * Math.sin(PI * s ** 0.85);
  }
  return footOut;
}

/**
 * The same for a runner, `k` 0 walking .. 1 flat out: it pushes off its toes and tucks the heel up behind. `y` already
 * carries the ankle up as the foot (`toe` metres from ankle to toe) tips.
 */
export function runFoot(phase, stride, duty, lift, k, toe) {
  const f = walkFoot(phase, stride, duty, lift), s = f.swing, push = s ? 0 : clamp((f.load - 0.55) / 0.45, 0, 1);
  f.pitch = -(0.55 * push * push + 0.95 * Math.sin(s * PI) * (1 - s)) * k;
  f.y += toe * Math.sin(-f.pitch);
  return f;
}

// ---- arms ---------------------------------------------------------------------------------------------------

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();
const _m = new THREE.Matrix4(), _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _e = new THREE.Euler();

/** A free two-bone arm: rest shoulder, elbow, hand (right side; `side` -1 mirrors them) and its two parts. */
export function makeArm(shoulder, elbow, hand, side, upper, fore) {
  const s = new THREE.Vector3(side * shoulder[0], shoulder[1], shoulder[2]);
  const e = new THREE.Vector3(side * elbow[0], elbow[1], elbow[2]);
  const u0 = e.clone().sub(s), f0 = new THREE.Vector3(side * hand[0], hand[1], hand[2]).sub(e);
  const l1 = u0.length(), l2 = f0.length();
  u0.normalize(); f0.normalize();
  const n0 = new THREE.Vector3(0, 0, 1);
  n0.addScaledVector(u0, -n0.dot(u0)).normalize();
  const rest = new THREE.Matrix4().makeBasis(u0, n0, u0.clone().cross(n0)).transpose();
  return { s, f0, l1, l2, rest, upper, fore };
}

/** Put the hand of `arm` on `target` (Vector3, in the frame of the part the arm hangs from), elbow toward the pole. */
export function reach(p, arm, target, px, py, pz) {
  _a.copy(target).sub(arm.s);
  let d = _a.length();
  if (d < 1e-4) { _a.set(0, -1, 0); d = 1e-4; } else _a.multiplyScalar(1 / d);
  d = clamp(d, Math.abs(arm.l1 - arm.l2) + 0.22 * (arm.l1 + arm.l2), (arm.l1 + arm.l2) * 0.995);
  const ca = clamp((arm.l1 * arm.l1 + d * d - arm.l2 * arm.l2) / (2 * arm.l1 * d), -1, 1), sa = Math.sqrt(1 - ca * ca);
  _b.set(px, py, pz).addScaledVector(_a, -(px * _a.x + py * _a.y + pz * _a.z));
  if (_b.lengthSq() < 1e-8) _b.set(0, 0, 1).addScaledVector(_a, -_a.z);
  if (_b.lengthSq() < 1e-8) _b.set(1, 0, 0);
  _b.normalize();
  _x.copy(_a).multiplyScalar(ca).addScaledVector(_b, sa);
  _y.copy(_b).multiplyScalar(ca).addScaledVector(_a, -sa);
  _z.crossVectors(_x, _y);
  _m.makeBasis(_x, _y, _z).multiply(arm.rest);
  _q1.setFromRotationMatrix(_m);
  _e.setFromQuaternion(_q1, 'YXZ');
  p.rot(arm.upper, _e.x, _e.y, _e.z);
  _c.copy(_a).multiplyScalar(d).addScaledVector(_x, -arm.l1).normalize();
  _c.applyQuaternion(_q2.copy(_q1).invert());
  _q2.setFromUnitVectors(arm.f0, _c);
  _e.setFromQuaternion(_q2, 'YXZ');
  p.rot(arm.fore, _e.x, _e.y, _e.z);
}

// ---- springs ------------------------------------------------------------------------------------------------

/** Critically damped spring, exact for any step. `kick(peak, w)` sets it moving so that it swings out to about `peak`. */
export class Spring {
  constructor() { this.x = 0; this.v = 0; }
  step(target, w, dt, e = Math.exp(-w * dt)) {
    const j0 = this.x - target, j1 = (this.v + j0 * w) * dt;
    this.x = target + (j0 + j1) * e;
    this.v = (this.v - j1 * w) * e;
    return this.x;
  }
  kick(peak, w) { this.v += peak * w * Math.E; }
  reset() { this.x = this.v = 0; }
}
