/**
 * Planted feet. The pose says where a foot wants to be; this layer keeps it on the spot of ground it came down on
 * until the pose lifts it, takes a real step when the body turned or slid away from a standing foot, and re-bends
 * the leg for it. Because the legs are solved last, the body above may lean, sink and shift freely.
 *
 * A foot is PLANTED (fixed in the world), in the AIR (follows the pose; the last correction fades out) or STEPping (a
 * timed arc back under the body). State lives in a flat Float32Array per unit, STRIDE_F numbers per leg.
 */
import { clamp, eulerTo, mul, smooth, toEuler, wrapAngle } from './rig.js';

const AIR = 0, PLANTED = 1, STEP = 2;
// Per leg: mode, world x, world z, world yaw, correction x, correction z, step time, step from x, step from z, idle error time
export const LEG_F = 10;
const F = 12;

const frames = new Float64Array(64 * F);
const root = new Float64Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]);
const _p = new Float64Array(3), _d = new Float64Array(9), _r = new Float64Array(9), _b = new Float64Array(9), _w = new Float64Array(9);
const hip = new Float64Array(3), knee = new Float64Array(3), ankle = new Float64Array(3);
// Per leg of the unit being solved: posed ankle, upper bone, lower bone (model space, before the body leaned), and the
// model rotations of its three parts.
const posed = Array.from({ length: 8 }, () => ({ a: new Float64Array(3), k: new Float64Array(3), l: new Float64Array(3),
  ru: new Float64Array(9), rl: new Float64Array(9), rf: new Float64Array(9) }));

/** transpose(a) * b */
function mulT(out, a, ao, b, bo) {
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    out[i * 3 + j] = a[ao + i] * b[bo + j] + a[ao + 3 + i] * b[bo + 3 + j] + a[ao + 6 + i] * b[bo + 6 + j];
  }
}

/** Model frame of part `i` from the pose arrays and its parent's frame. */
function frame(type, poser, i) {
  const part = type.parts[i], o = i * F, q = i * 3, up = part.parent, P = up < 0 ? root : frames, po = up < 0 ? 0 : up * F;
  eulerTo(_r, 0, poser.r[q], poser.r[q + 1], poser.r[q + 2]);
  mul(_w, P, po, _r, 0);
  for (let j = 0; j < 9; j++) frames[o + j] = _w[j];
  const pv = part.pivot, x = pv[0] + poser.t[q], y = pv[1] + poser.t[q + 1], z = pv[2] + poser.t[q + 2];
  for (let j = 0; j < 3; j++) {
    const n = j * 3;
    frames[o + 9 + j] = P[po + n] * x + P[po + n + 1] * y + P[po + n + 2] * z + P[po + 9 + j]
      - (_w[n] * pv[0] + _w[n + 1] * pv[1] + _w[n + 2] * pv[2]);
  }
}

function point(out, i, x, y, z) {
  const o = i * F;
  for (let j = 0; j < 3; j++) out[j] = frames[o + j * 3] * x + frames[o + j * 3 + 1] * y + frames[o + j * 3 + 2] * z + frames[o + 9 + j];
}

/** Rotation (into _d) that takes the bone `a` with bend normal n0 to the bone `b` with bend normal n1. */
function turn(ax, ay, az, nx, ny, nz, bx, by, bz, mx, my, mz) {
  const la = 1 / Math.hypot(ax, ay, az), lb = 1 / Math.hypot(bx, by, bz);
  ax *= la; ay *= la; az *= la; bx *= lb; by *= lb; bz *= lb;
  const cx = ay * nz - az * ny, cy = az * nx - ax * nz, cz = ax * ny - ay * nx;
  const ex = by * mz - bz * my, ey = bz * mx - bx * mz, ez = bx * my - by * mx;
  _d[0] = bx * ax + mx * nx + ex * cx; _d[1] = bx * ay + mx * ny + ex * cy; _d[2] = bx * az + mx * nz + ex * cz;
  _d[3] = by * ax + my * nx + ey * cx; _d[4] = by * ay + my * ny + ey * cy; _d[5] = by * az + my * nz + ey * cz;
  _d[6] = bz * ax + mz * nx + ez * cx; _d[7] = bz * ay + mz * ny + ez * cy; _d[8] = bz * az + mz * nz + ez * cz;
}

/** Legs of a model as part indices with their ankle point; null when it has none. */
export function compileLegs(type, legs) {
  const out = [];
  for (const [n, leg] of (legs ?? []).entries()) {
    const upper = type.index.get(leg.upper), lower = type.index.get(leg.lower), foot = type.index.get(leg.foot) ?? -1;
    if (upper === undefined || lower === undefined) throw new Error(`motion of ${type.def.id}: unknown leg part ${leg.upper} / ${leg.lower}`);
    const h = type.parts[upper].pivot, k = type.parts[lower].pivot, a = Float64Array.from(leg.ankle ?? type.parts[foot].pivot);
    const l1 = Math.hypot(k[0] - h[0], k[1] - h[1], k[2] - h[2]), l2 = Math.hypot(a[0] - k[0], a[1] - k[1], a[2] - k[2]);
    out.push({ upper, lower, foot, root: type.parts[upper].parent, a, l1, l2, len: l1 + l2, group: leg.group ?? n % 2, bend: leg.bend ?? 1 });
  }
  return out.length ? out : null;
}

/** Remember where the pose puts the feet; before the body is leaned. */
export function readFeet(type, poser, legs) {
  let base = -2;
  for (let n = 0; n < legs.length; n++) {
    const L = legs[n], P = posed[n];
    if (L.root >= 0 && L.root !== base) {
      if (type.parts[L.root].parent >= 0) frame(type, poser, type.parts[L.root].parent);
      frame(type, poser, base = L.root);
    }
    frame(type, poser, L.upper);
    frame(type, poser, L.lower);
    const h = type.parts[L.upper].pivot, k = type.parts[L.lower].pivot;
    point(hip, L.upper, h[0], h[1], h[2]);
    point(knee, L.lower, k[0], k[1], k[2]);
    if (L.foot >= 0) { frame(type, poser, L.foot); point(P.a, L.foot, L.a[0], L.a[1], L.a[2]); }
    else point(P.a, L.lower, L.a[0], L.a[1], L.a[2]);
    for (let j = 0; j < 3; j++) { P.k[j] = knee[j] - hip[j]; P.l[j] = P.a[j] - knee[j]; }
    for (let j = 0; j < 9; j++) {
      P.ru[j] = frames[L.upper * F + j]; P.rl[j] = frames[L.lower * F + j];
      if (L.foot >= 0) P.rf[j] = frames[L.foot * F + j];
    }
  }
}

/** Swing the stride into the direction the unit really moves in: `c`, `s` of the angle from its facing. */
export function steerFeet(legs, c, s) {
  for (let n = 0; n < legs.length; n++) {
    const a = posed[n].a, rest = legs[n].a, x = a[0] - rest[0], z = a[2] - rest[2];
    a[0] = rest[0] + (c * x + s * z) * 0.8; a[2] = rest[2] + c * z - s * x;
  }
}

/** Advance the foot states by dt. `m` is the unit's motion record. Sets m.plants (bit per foot that came down). */
export function stepFeet(m, u, legs, dt) {
  const st = m.feet, scale = m.scale, cy = Math.cos(u.yaw), sy = Math.sin(u.yaw), fade = Math.exp(-dt * 11), moving = u.speed > 0.35;
  let plants = 0, busy = -1, sum = 0, count = 0, shift = 0;
  for (let n = 0; n < legs.length; n++) if (st[n * LEG_F] === STEP) busy = legs[n].group;
  for (let n = 0; n < legs.length; n++) {
    const L = legs[n], o = n * LEG_F, a = posed[n].a, len = L.len;
    const wx = u.x + (a[0] * cy + a[2] * sy) * scale, wz = u.z + (a[2] * cy - a[0] * sy) * scale;
    const down = a[1] - L.a[1] < 0.02 + 0.014 * len;
    let mode = st[o];
    if (m.fresh) { mode = down ? PLANTED : AIR; st[o + 1] = wx; st[o + 2] = wz; st[o + 3] = u.yaw; st[o + 4] = st[o + 5] = 0; }
    if (mode === AIR) {
      st[o + 4] *= fade; st[o + 5] *= fade;
      if (down) { mode = PLANTED; st[o + 1] = wx + st[o + 4]; st[o + 2] = wz + st[o + 5]; st[o + 3] = u.yaw; st[o + 9] = 0; plants |= 1 << n; }
    } else if (mode === PLANTED) {
      const ex = st[o + 1] - wx, ez = st[o + 2] - wz, off = Math.hypot(ex, ez) / (len * scale), twist = Math.abs(wrapAngle(st[o + 3] - u.yaw));
      if (!down) { mode = AIR; st[o + 4] = ex; st[o + 5] = ez; }
      else if (moving) {
        // The gait lifts it soon anyway; only a foot dragged far behind, in a tight turn, takes a step of its own.
        if (off > 0.4 && (busy < 0 || busy === L.group || off > 0.6)) {
          mode = STEP; busy = L.group;
          st[o + 6] = 0; st[o + 7] = st[o + 1]; st[o + 8] = st[o + 2];
        }
      } else {
        st[o + 9] = off > 0.05 || twist > 0.12 ? st[o + 9] + dt : 0;
        const far = off > 0.17 || twist > 0.42 || st[o + 9] > 0.5 + 0.3 * (n & 1);
        if (far && (busy < 0 || busy === L.group || off > 0.5)) {
          mode = STEP; busy = L.group;
          st[o + 6] = 0; st[o + 7] = st[o + 1]; st[o + 8] = st[o + 2];
        }
      }
    }
    if (mode === STEP) {
      const T = 0.24 * Math.sqrt(len * scale / 0.9);
      st[o + 6] += dt / T;
      const k = smooth(st[o + 6]);
      st[o + 1] = st[o + 7] + (wx - st[o + 7]) * k; st[o + 2] = st[o + 8] + (wz - st[o + 8]) * k;
      st[o + 3] += wrapAngle(u.yaw - st[o + 3]) * k;
      if (st[o + 6] >= 1) { mode = PLANTED; st[o + 9] = 0; st[o + 3] = u.yaw; plants |= 1 << n; }
    }
    st[o] = mode;
    const x = L.a[0];
    sum += x;
    if (mode === PLANTED) { shift += x; count++; }
  }
  m.plants = plants;
  // Where the weight rests: over the feet on the ground, relative to the middle of all feet.
  m.over = count ? shift / count - sum / legs.length : 0;
}

/** World position of the foot a plant just put down. */
export function footAt(m, n, out) { out[0] = m.feet[n * LEG_F + 1]; out[2] = m.feet[n * LEG_F + 2]; return out; }

/** Bend the legs so that the feet are where stepFeet() left them, whatever the body did since readFeet(). */
export function solveFeet(type, poser, m, u, legs, weight) {
  const st = m.feet, scale = m.scale, cy = Math.cos(u.yaw), sy = Math.sin(u.yaw);
  let base = -2;
  for (let n = 0; n < legs.length; n++) {
    const L = legs[n], P = posed[n], o = n * LEG_F, mode = st[o], q = L.upper * 3;
    if (L.root >= 0 && L.root !== base) {
      if (type.parts[L.root].parent >= 0) frame(type, poser, type.parts[L.root].parent);
      frame(type, poser, base = L.root);
    }
    // Target ankle in model space.
    let tx = P.a[0], ty = P.a[1], tz = P.a[2], spin = 0;
    if (weight > 0) {
      let dx, dz;
      if (mode === AIR) { dx = st[o + 4]; dz = st[o + 5]; }
      else {
        const wx = u.x + (tx * cy + tz * sy) * scale, wz = u.z + (tz * cy - tx * sy) * scale;
        dx = st[o + 1] - wx; dz = st[o + 2] - wz;
        spin = clamp(wrapAngle(st[o + 3] - u.yaw), -0.7, 0.7) * weight;
      }
      const lim = 0.75 * L.len * scale, d = Math.hypot(dx, dz), k = weight / scale * (d > lim ? lim / d : 1);
      tx += (dx * cy - dz * sy) * k; tz += (dz * cy + dx * sy) * k;
      if (mode === STEP) ty += Math.sin(Math.PI * Math.min(1, st[o + 6])) * 0.09 * L.len * weight;
      ty = Math.max(ty, L.a[1] - 0.004 * L.len);
    }
    const pv = type.parts[L.upper].pivot, hx = pv[0] + poser.t[q], hy = pv[1] + poser.t[q + 1], hz = pv[2] + poser.t[q + 2];
    const po = L.root < 0 ? 0 : L.root * F, R = L.root < 0 ? root : frames;
    for (let j = 0; j < 3; j++) hip[j] = R[po + j * 3] * hx + R[po + j * 3 + 1] * hy + R[po + j * 3 + 2] * hz + R[po + 9 + j];
    let ex = tx - hip[0], ey = ty - hip[1], ez = tz - hip[2];
    const raw = Math.hypot(ex, ey, ez) || 1e-6, d = clamp(raw, Math.abs(L.l1 - L.l2) + 0.05 * L.len, L.len * 0.998);
    ex /= raw; ey /= raw; ez /= raw;
    // Bend normal of the pose, leaning on the leg's natural one when the leg is nearly straight.
    const k = P.k, l = P.l, eps = 0.03 * L.l1 * L.l2;
    let nx = k[1] * l[2] - k[2] * l[1] - L.bend * eps * P.ru[0], ny = k[2] * l[0] - k[0] * l[2] - L.bend * eps * P.ru[3], nz = k[0] * l[1] - k[1] * l[0] - L.bend * eps * P.ru[6];
    const reachBack = Math.hypot(nx, ny, nz);
    if (!(reachBack > 1e-9)) continue;
    nx /= reachBack; ny /= reachBack; nz /= reachBack;
    // The same normal made perpendicular to the new reach.
    const along = nx * ex + ny * ey + nz * ez;
    let mx = nx - along * ex, my = ny - along * ey, mz = nz - along * ez;
    const ml = Math.hypot(mx, my, mz);
    if (ml < 1e-4) continue;
    mx /= ml; my /= ml; mz /= ml;
    const c = clamp((L.l1 * L.l1 + d * d - L.l2 * L.l2) / (2 * L.l1 * d), -1, 1) * L.l1, s = Math.sqrt(Math.max(0, L.l1 * L.l1 - c * c));
    const kx = ex * c + (ey * mz - ez * my) * s, ky = ey * c + (ez * mx - ex * mz) * s, kz = ez * c + (ex * my - ey * mx) * s;
    // Normals must be perpendicular to each old bone as well.
    bone(k, nx, ny, nz, kx, ky, kz, mx, my, mz);
    mul(_b, _d, 0, P.ru, 0);
    mulT(_r, R, po, _b, 0);
    toEuler(_r, poser.r, q);
    bone(l, nx, ny, nz, ex * d - kx, ey * d - ky, ez * d - kz, mx, my, mz);
    mul(_w, _d, 0, P.rl, 0);
    mulT(_r, _b, 0, _w, 0);
    toEuler(_r, poser.r, L.lower * 3);
    if (L.foot < 0) continue;
    // The sole keeps the angle the pose gave it, on the heading it was put down with.
    let f = P.rf;
    if (spin) {
      const cs = Math.cos(spin), sn = Math.sin(spin);
      for (let j = 0; j < 3; j++) { _b[j] = cs * f[j] + sn * f[6 + j]; _b[3 + j] = f[3 + j]; _b[6 + j] = cs * f[6 + j] - sn * f[j]; }
      f = _b;
    }
    mulT(_r, _w, 0, f, 0);
    toEuler(_r, poser.r, L.foot * 3);
  }
}

function bone(a, nx, ny, nz, bx, by, bz, mx, my, mz) {
  const l2 = a[0] * a[0] + a[1] * a[1] + a[2] * a[2], q = (nx * a[0] + ny * a[1] + nz * a[2]) / l2;
  nx -= q * a[0]; ny -= q * a[1]; nz -= q * a[2];
  const l = 1 / (Math.hypot(nx, ny, nz) || 1);
  turn(a[0], a[1], a[2], nx * l, ny * l, nz * l, bx, by, bz, mx, my, mz);
}
