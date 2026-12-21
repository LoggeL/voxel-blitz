// SCYTHE: Iron Choir blade runner. Lean ceramic sprinter with a gothic chest core, a brass halo and two
// long hooked blades instead of hands. Fully procedural; rig and animation live in this file.
import { kit as K } from '../kit.js';
import { bendLeg, clamp, mix, sagittalLeg, smooth as sm, walkFoot } from '../rig.js';

const PI = Math.PI;
const out3 = x => 1 - (1 - (x < 0 ? 0 : x > 1 ? 1 : x)) ** 3;

// ---- joints at rest (right side; the left is mirrored) --------------------------------------------
const HIPS = [0, 0.98, 0.01];
const WAIST = [0, 1.06, 0.02];
const NECK = [0, 1.63, 0.005];
const HALO = [0, 1.79, 0.175];
const SHOULDER = [0.255, 1.515, 0.015];
const ELBOW = [0.33, 1.235, 0.04];
const WRIST = [0.385, 0.965, -0.035];
const HIP = [0.112, 0.96, 0.01];
const KNEE = [0.135, 0.54, -0.022];
const ANKLE = [0.15, 0.128, 0.033];
const TIP = [0.595, 0.065, -0.47];
const BLADE = [[0.398, 0.925, -0.06], [0.475, 0.66, 0.005], [0.57, 0.34, -0.06], TIP];
// The blade parts are authored raised, where their hit zones are; pose() seats them on the wrists.
const RAISED = [0.5, 1.79, 0];

// ---- curved plate geometry ------------------------------------------------------------------------

/**
 * A plate of thickness `t` over the parametric surface fn(u, v) -> [x, y, z] (u, v in 0..1), facing away
 * from `centre`. `back` also builds the inner surface (only needed where the underside can be seen).
 */
function patch(THREE, fn, nu, nv, t, mat, centre, back = false) {
  const pos = [], nor = [], idx = [];
  const P = [], N = [];
  const e = 2e-3;
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) {
      const u = i / nu, v = j / nv, p = fn(u, v);
      const uc = clamp(u, 0.02, 0.98), vc = clamp(v, 0.02, 0.98);
      const a = fn(uc + e, vc), b = fn(uc - e, vc), c = fn(uc, vc + e), d = fn(uc, vc - e);
      const ux = a[0] - b[0], uy = a[1] - b[1], uz = a[2] - b[2], vx = c[0] - d[0], vy = c[1] - d[1], vz = c[2] - d[2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      let l = Math.hypot(nx, ny, nz);
      if (l < 1e-12) { nx = p[0] - centre[0]; ny = p[1] - centre[1]; nz = p[2] - centre[2]; l = Math.hypot(nx, ny, nz) || 1; }
      P.push(p); N.push([nx / l, ny / l, nz / l]);
    }
  }
  const mid = (nv >> 1) * (nu + 1) + (nu >> 1);
  const q = P[mid], m = N[mid];
  const flip = (q[0] - centre[0]) * m[0] + (q[1] - centre[1]) * m[1] + (q[2] - centre[2]) * m[2] < 0;
  if (flip) for (const n of N) { n[0] = -n[0]; n[1] = -n[1]; n[2] = -n[2]; }
  for (let k = 0; k < P.length; k++) { pos.push(...P[k]); nor.push(...N[k]); }
  const at = (i, j) => j * (nu + 1) + i;
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const a = at(i, j), b = at(i + 1, j), c = at(i + 1, j + 1), d = at(i, j + 1);
      if (flip) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d);
    }
  }
  const Q = P.map((p, k) => [p[0] - N[k][0] * t, p[1] - N[k][1] * t, p[2] - N[k][2] * t]);
  if (back) {
    const o = pos.length / 3;
    for (let k = 0; k < Q.length; k++) { pos.push(...Q[k]); nor.push(-N[k][0], -N[k][1], -N[k][2]); }
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) {
        const a = o + at(i, j), b = o + at(i + 1, j), c = o + at(i + 1, j + 1), d = o + at(i, j + 1);
        if (flip) idx.push(a, b, c, a, c, d); else idx.push(a, c, b, a, d, c);
      }
    }
  }
  // Rim: the visible thickness around the border.
  const border = [];
  for (let i = 0; i < nu; i++) border.push(at(i, 0));
  for (let j = 0; j < nv; j++) border.push(at(nu, j));
  for (let i = nu; i > 0; i--) border.push(at(i, nv));
  for (let j = nv; j > 0; j--) border.push(at(0, j));
  for (let s = 0; s < border.length; s++) {
    const k0 = border[s], k1 = border[(s + 1) % border.length];
    const a = P[k0], b = P[k1], c = Q[k1], d = Q[k0];
    const ex = b[0] - a[0], ey = b[1] - a[1], ez = b[2] - a[2];
    if (ex * ex + ey * ey + ez * ez < 1e-10) continue;
    let fx = d[0] - a[0], fy = d[1] - a[1], fz = d[2] - a[2];
    let nx = ey * fz - ez * fy, ny = ez * fx - ex * fz, nz = ex * fy - ey * fx;
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-14) continue;
    nx /= l; ny /= l; nz /= l;
    const ox = a[0] - q[0], oy = a[1] - q[1], oz = a[2] - q[2];
    const rev = nx * ox + ny * oy + nz * oz < 0;
    if (rev) { nx = -nx; ny = -ny; nz = -nz; }
    const o = pos.length / 3;
    pos.push(...a, ...b, ...c, ...d);
    for (let r = 0; r < 4; r++) nor.push(nx, ny, nz);
    if (rev) idx.push(o, o + 2, o + 1, o, o + 3, o + 2); else idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  g.userData.mat = mat;
  return g;
}

/** Ellipsoid shell: azimuth phi (0 = front, + toward +X), polar theta (0 = top); theta limits may depend on phi. */
function egg(c, r, p0, p1, t0, t1, warp = null) {
  return (u, v) => {
    const phi = mix(p0, p1, u);
    const a = typeof t0 === 'function' ? t0(phi) : t0, b = typeof t1 === 'function' ? t1(phi) : t1;
    const th = mix(a, b, v), st = Math.sin(th);
    const p = [c[0] + r[0] * st * Math.sin(phi), c[1] + r[1] * Math.cos(th), c[2] - r[2] * st * Math.cos(phi)];
    return warp ? warp(p, phi, th) : p;
  };
}

/** Sleeve around the segment A -> B: azimuth 0 = front (-Z); s along the segment, limits may depend on phi. */
function sleeve(A, B, p0, p1, s0, s1, radius) {
  const ax = B[0] - A[0], ay = B[1] - A[1], az = B[2] - A[2], L = Math.hypot(ax, ay, az);
  const d = [ax / L, ay / L, az / L];
  let e1 = [0, 0, -1];
  const k = -d[2];
  e1 = [-d[0] * k, -d[1] * k, -1 - d[2] * k];
  const l1 = Math.hypot(...e1); e1 = e1.map(x => x / l1);
  let e2 = [e1[1] * d[2] - e1[2] * d[1], e1[2] * d[0] - e1[0] * d[2], e1[0] * d[1] - e1[1] * d[0]];
  if (e2[0] < 0) e2 = e2.map(x => -x);
  return (u, v) => {
    const phi = mix(p0, p1, u);
    const a = typeof s0 === 'function' ? s0(phi) : s0, b = typeof s1 === 'function' ? s1(phi) : s1;
    const s = mix(a, b, v), r = radius(s, phi), cs = Math.cos(phi) * r, sn = Math.sin(phi) * r;
    return [A[0] + ax * s + e1[0] * cs + e2[0] * sn, A[1] + ay * s + e1[1] * cs + e2[1] * sn, A[2] + az * s + e1[2] * cs + e2[2] * sn];
  };
}
const centreOf = (A, B) => [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2];

function bezier(P, s) {
  const a = (1 - s) ** 3, b = 3 * (1 - s) ** 2 * s, c = 3 * (1 - s) * s * s, d = s ** 3;
  return [0, 1, 2].map(i => a * P[0][i] + b * P[1][i] + c * P[2][i] + d * P[3][i]);
}

/**
 * One faceted strip of the blade: between `lo(s)` and `hi(s)` across the blade (in half-widths, -1 = spine,
 * +1 = cutting edge on the concave, forward side), with half thickness `th(s)` at `peak` of the strip.
 */
function bladeStrip(THREE, mat, lo, hi, th, peak, s0 = 0, s1 = 1, n = 14) {
  const rings = [];
  for (let k = 0; k <= n; k++) {
    const s = mix(s0, s1, k / n), p = bezier(BLADE, s);
    const p1 = bezier(BLADE, Math.min(1, s + 0.01)), p0 = bezier(BLADE, Math.max(0, s - 0.01));
    let tx = p1[0] - p0[0], ty = p1[1] - p0[1], tz = p1[2] - p0[2];
    const tl = Math.hypot(tx, ty, tz); tx /= tl; ty /= tl; tz /= tl;
    // lateral axis: X made orthogonal to the tangent
    let lx = 1 - tx * tx, ly = -tx * ty, lz = -tx * tz;
    const ll = Math.hypot(lx, ly, lz); lx /= ll; ly /= ll; lz /= ll;
    const wx = ly * tz - lz * ty, wy = lz * tx - lx * tz, wz = lx * ty - ly * tx;
    const half = 0.118 * Math.pow(Math.max(0, 1 - s), 0.55) * (0.68 + 1.2 * s);
    const a = lo(s) * half, b = hi(s) * half, m = mix(a, b, peak), h = th(s);
    rings.push([
      [p[0] + wx * b, p[1] + wy * b, p[2] + wz * b],
      [p[0] + wx * m + lx * h, p[1] + wy * m + ly * h, p[2] + wz * m + lz * h],
      [p[0] + wx * a, p[1] + wy * a, p[2] + wz * a],
      [p[0] + wx * m - lx * h, p[1] + wy * m - ly * h, p[2] + wz * m - lz * h],
    ]);
  }
  const pos = [];
  const tri = (a, b, c) => pos.push(...a, ...b, ...c);
  for (let k = 0; k < n; k++) {
    for (let e = 0; e < 4; e++) {
      const a = rings[k][e], b = rings[k][(e + 1) % 4], c = rings[k + 1][(e + 1) % 4], d = rings[k + 1][e];
      tri(a, c, b); tri(a, d, c);
    }
  }
  const f = rings[0];
  tri(f[0], f[1], f[2]); tri(f[0], f[2], f[3]);
  // Make the winding face outward, whatever handedness the frame came out with.
  let vol = 0;
  for (let i = 0; i < pos.length; i += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = pos.slice(i, i + 9);
    vol += ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
  }
  if (vol < 0) for (let i = 0; i < pos.length; i += 9) for (let j = 0; j < 3; j++) { const x = pos[i + 3 + j]; pos[i + 3 + j] = pos[i + 6 + j]; pos[i + 6 + j] = x; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  g.userData.mat = mat;
  return g;
}

function build(kit) {
  const { THREE, geo, merge, mirror } = kit;
  const plate = (fn, nu, nv, t, mat, c, back) => patch(THREE, fn, nu, nv, t, mat, c, back);

  // -- pelvis ------------------------------------------------------------------------------------------
  const hc = [0, 0.98, 0.01];
  const hips = merge([
    geo.sphere(0.135, { mat: 'dark', at: [0, 0.985, 0.012], scale: [1.08, 0.68, 0.78], seg: [10, 6] }),
    geo.torus(0.142, 0.017, { at: [0, 1.04, 0.015], scale: [1.06, 1, 0.82], seg: 16, tubeSeg: 3 }),
    geo.sphere(0.036, { mat: 'brass', at: [0, 1.04, -0.115], scale: [1, 1.2, 0.6], seg: [6, 4] }),
    // pointed front tasset
    plate(egg([0, 1.04, 0.01], [0.17, 0.33, 0.17], -0.5, 0.5, 1.58, ph => 2.45 - Math.abs(ph) * 0.95), 6, 5, 0.022, 'ceramic', hc, true),
    geo.cross(0.14, { at: [0, 0.88, -0.168], rot: [0.32, 0, 0], d: 0.02 }),
    // hip tassets, two layers
    ...[1, -1].flatMap(side => [
      plate(egg([side * 0.02, 1.06, 0.015], [0.205, 0.27, 0.19], side * 0.72, side * 2.15, 1.45, ph => 2.12 - Math.abs(Math.abs(ph) - 1.45) * 0.42), 6, 4, 0.022, 'ceramic', hc, true),
      plate(egg([side * 0.02, 1.07, 0.015], [0.182, 0.19, 0.172], side * 0.66, side * 2.3, 1.2, 1.72), 6, 2, 0.02, 'shade', hc, false),
    ]),
    plate(egg([0, 1.06, 0.015], [0.165, 0.24, 0.165], 2.55, 3.73, 1.5, ph => 2.2 - Math.abs(ph - PI) * 0.5), 5, 3, 0.02, 'shade', hc, false),
  ]);

  // -- torso -------------------------------------------------------------------------------------------
  const tc = [0, 1.4, 0.01];
  const torso = merge([
    // segmented gunmetal abdomen
    geo.lathe([[0.001, 1.01], [0.105, 1.03], [0.118, 1.075], [0.098, 1.105], [0.122, 1.14], [0.1, 1.175], [0.135, 1.22], [0.175, 1.31], [0.205, 1.42], [0.2, 1.51], [0.14, 1.575], [0.06, 1.61], [0.001, 1.615]],
      { mat: 'steel', scale: [1, 1, 0.74], at: [0, 0, 0.015], seg: 12 }),
    geo.torus(0.112, 0.012, { at: [0, 1.105, 0.015], scale: [1, 1, 0.76], seg: 12, tubeSeg: 3 }),
    geo.torus(0.114, 0.012, { at: [0, 1.175, 0.015], scale: [1, 1, 0.76], seg: 12, tubeSeg: 3 }),
    ...[1, -1].flatMap(side => [
      // pectoral shells, leaving the core window open
      plate(egg([0, 1.425, 0.012], [0.262, 0.235, 0.268], side * 0.5, side * 1.78, ph => 0.55 + 0.22 * Math.abs(Math.abs(ph) - 0.5), ph => 2.02 - 0.5 * (Math.abs(ph) - 0.5)), 7, 5, 0.028, 'ceramic', tc, false),
      // flank plates under them
      plate(egg([0, 1.34, 0.015], [0.214, 0.25, 0.2], side * 0.95, side * 2.25, 1.6, ph => 2.3 - Math.abs(Math.abs(ph) - 1.55) * 0.35), 4, 2, 0.02, 'shade', tc, false),
      // collar bone plates
      plate(egg([0, 1.47, 0.012], [0.235, 0.155, 0.215], side * 0.12, side * 1.45, 0.42, 0.98), 4, 2, 0.024, 'ceramic', tc, false),
      geo.tube([side * 0.095, 1.19, -0.075], [side * 0.15, 1.31, -0.13], 0.016, { mat: 'dark', seg: 6 }),
      geo.tube([side * 0.085, 1.05, 0.105], [side * 0.12, 1.3, 0.15], 0.018, { mat: 'brass', seg: 6 }),
    ]),
    // back shell
    plate(egg([0, 1.42, 0.02], [0.245, 0.225, 0.208], 1.85, 2 * PI - 1.85, 0.5, ph => 2.15 - Math.abs(ph - PI) * 0.3), 8, 4, 0.026, 'ceramic', tc, false),
    ...[0, 1, 2, 3].map(k => geo.sphere(0.03 - k * 0.002, { mat: 'brass', at: [0, 1.52 - k * 0.095, 0.232 - k * k * 0.009], scale: [1.25, 0.9, 0.8], seg: [6, 4] })),
    ...[1, -1].map(side => geo.box(0.032, 0.13, 0.03, { mat: 'amber', at: [side * 0.095, 1.425, 0.218], rot: [0.05, side * 0.42, 0], bevel: 0 })),
    // the core: burning lancet window in a brass gothic frame
    geo.arch(0.245, 0.365, 0.05, { mat: 'brass', frame: 0.022, at: [0, 1.22, -0.279], point: 1, bevel: 0.007 }),
    geo.sphere(0.112, { mat: 'core', at: [0, 1.39, -0.262], scale: [0.9, 1.32, 0.6], seg: [13, 9] }),
    geo.box(0.011, 0.27, 0.014, { mat: 'brass', at: [0, 1.385, -0.343], bevel: 0 }),
    geo.box(0.17, 0.01, 0.014, { mat: 'brass', at: [0, 1.435, -0.335], bevel: 0 }),
    geo.sphere(0.155, { mat: 'dark', at: [0, 1.39, -0.19], scale: [0.95, 1.2, 0.72], seg: [9, 6] }),
    // gorget
    geo.torus(0.092, 0.026, { at: [0, 1.605, 0.008], scale: [1.15, 1, 1], seg: 10, tubeSeg: 3 }),
    geo.cyl(0.052, 0.12, { mat: 'dark', at: [0, 1.65, 0.008], seg: 10 }),
    // halo mount
    geo.tube([0, 1.52, 0.2], [0, 1.6, 0.19], 0.02, { mat: 'brass', seg: 6 }),
  ]);

  // -- halo --------------------------------------------------------------------------------------------
  const spikes = [];
  for (let k = 0; k < 8; k++) {
    const a = k / 8 * PI * 2, long = k % 2 ? 0.036 : 0.058, r0 = 0.228, r1 = r0 + long;
    spikes.push(geo.tube([Math.sin(a) * r0, HALO[1] + Math.cos(a) * r0, HALO[2]], [Math.sin(a) * r1, HALO[1] + Math.cos(a) * r1, HALO[2]], 0.017, { mat: 'brass', r2: 0.002, seg: 5 }));
  }
  const halo = [
    geo.torus(0.226, 0.017, { axis: 'z', at: HALO, seg: 28, tubeSeg: 4 }),
    geo.torus(0.198, 0.0085, { axis: 'z', mat: 'amber', at: HALO, seg: 24, tubeSeg: 3 }),
    ...[0, 1, 2, 3].map(k => { const a = k * PI / 2 + PI / 4; return geo.tube([Math.sin(a) * 0.19, HALO[1] + Math.cos(a) * 0.19, HALO[2]], [Math.sin(a) * 0.226, HALO[1] + Math.cos(a) * 0.226, HALO[2]], 0.008, { mat: 'brass', seg: 5 }); }),
    ...spikes,
  ];

  // -- head --------------------------------------------------------------------------------------------
  const kc = [0, 1.775, 0];
  const crest = (p, phi, th) => {
    if (th < 0.8) { const k = (1 - th / 0.8) ** 2; p[1] += 0.062 * k; p[2] += 0.02 * k; }
    return p;
  };
  const head = merge([
    halo,
    geo.sphere(0.112, { mat: 'dark', at: [0, 1.77, 0.0], scale: [0.95, 1.22, 1.08], seg: [10, 6] }),
    ...[1, -1].map(side => plate(egg([0, 1.78, 0], [0.13, 0.162, 0.15], side * 0.2, side * PI, 0.04, ph => { const a = Math.abs(ph); return a < 1.3 ? 2.72 - a * 0.52 : 2.05 - (a - 1.3) * 0.13; }, crest), 8, 6, 0.02, 'ceramic', kc, false)),
    geo.box(0.036, 0.19, 0.05, { mat: 'amber', at: [0, 1.755, -0.128], bevel: 0 }),
    geo.box(0.105, 0.03, 0.05, { mat: 'amber', at: [0, 1.8, -0.116], bevel: 0 }),
    // brow ridge and central comb
    geo.tube([0, 1.855, -0.138], [0, 1.972, -0.01], 0.014, { mat: 'brass', r2: 0.01, seg: 6 }),
    ...[1, -1].flatMap(side => [
      geo.sphere(0.04, { mat: 'brass', at: [side * 0.128, 1.775, 0.015], scale: [0.5, 1, 1], seg: [7, 4] }),
      geo.tube([side * 0.118, 1.82, 0.01], [side * 0.178, 1.985, 0.125], 0.025, { mat: 'ceramic', r2: 0.003, seg: 6 }),
    ]),
  ]);

  // -- right arm: layered pauldron, upper arm ----------------------------------------------------------
  const sc = [0.265, 1.515, 0.015];
  const armR = merge([
    geo.sphere(0.078, { mat: 'dark', at: SHOULDER, seg: [8, 5] }),
    plate(egg([0.272, 1.522, 0.015], [0.142, 0.125, 0.152], -0.15, PI + 0.15, 0.08, ph => 1.62 + 0.22 * Math.sin(ph), (p, phi, th) => {
      const k = Math.max(0, Math.sin(phi)) * Math.max(0, 1 - Math.abs(th - 0.75) / 0.75);
      p[0] += 0.05 * k; p[1] += 0.075 * k * k;
      return p;
    }), 8, 4, 0.026, 'ceramic', sc, true),
    plate(egg([0.288, 1.45, 0.018], [0.125, 0.15, 0.132], 0.1, PI - 0.1, 1.15, ph => 1.9 + 0.38 * Math.sin(ph)), 5, 1, 0.022, 'shade', [0.27, 1.45, 0.018], true),
    geo.tube([0.33, 1.6, 0.015], [0.405, 1.72, 0.05], 0.026, { mat: 'brass', r2: 0.003, seg: 6 }),
    geo.limb(SHOULDER, ELBOW, 0.046, { mat: 'steel', seg: 8 }),
    plate(sleeve(SHOULDER, ELBOW, 0.2, PI - 0.1, 0.3, ph => 0.8 + 0.1 * Math.sin(ph), () => 0.066), 5, 2, 0.018, 'ceramic', centreOf(SHOULDER, ELBOW), false),
    geo.tube([0.232, 1.44, 0.07], [0.305, 1.28, 0.09], 0.014, { mat: 'brass', seg: 5 }),
  ]);

  // -- right forearm: gauntlet and hooked blade --------------------------------------------------------
  const fc = centreOf(ELBOW, WRIST);
  const foreR = merge([
    geo.sphere(0.057, { mat: 'dark', at: ELBOW, seg: [8, 5] }),
    geo.torus(0.047, 0.017, { axis: 'x', at: [ELBOW[0] + 0.042, ELBOW[1], ELBOW[2]], seg: 10, tubeSeg: 3 }),
    geo.limb(ELBOW, WRIST, 0.04, { mat: 'steel', seg: 8 }),
    plate(sleeve(ELBOW, WRIST, -PI, PI, ph => 0.16 - 0.5 * Math.max(0, -Math.cos(ph)) ** 3, ph => 0.93 + 0.1 * Math.max(0, Math.cos(ph)),
      (s, ph) => 0.058 + 0.026 * Math.sin(clamp(s, 0, 1) * PI) + 0.008 * clamp(s, 0, 1)), 10, 4, 0.018, 'ceramic', fc, false),
    geo.torus(0.062, 0.016, { at: [0.389, 0.945, -0.042], rot: [0.26, 0, 0.19], seg: 10, tubeSeg: 3, mat: 'brass' }),
    geo.sphere(0.058, { mat: 'brass', at: [0.395, 0.925, -0.052], scale: [0.72, 1.25, 1.15], seg: [7, 4] }),
    // back spur of the guard
    geo.tube([0.395, 0.95, 0.0], [0.43, 1.02, 0.115], 0.022, { mat: 'brass', r2: 0.002, seg: 5 }),
  ]);

  // -- right blade: dark spine, brass body, burning edge -----------------------------------------------
  const bladeR = merge([
    bladeStrip(THREE, 'steel', () => -1, () => -0.42, s => 0.02 * (1 - s * 0.85), 0.55, 0, 0.93, 12),
    bladeStrip(THREE, 'brass', () => -0.5, () => 0.25, s => 0.016 * (1 - s * 0.85), 0.35, 0, 0.97, 12),
    bladeStrip(THREE, 'amber', () => 0.16, () => 1.04, s => 0.0135 * (1 - s * 0.8), 0.32, 0.04, 1, 14),
  ]);
  bladeR.translate(-WRIST[0], -WRIST[1], -WRIST[2]);
  bladeR.rotateX(PI);
  bladeR.translate(...RAISED);

  // -- right leg ---------------------------------------------------------------------------------------
  const thc = centreOf(HIP, KNEE), shc = centreOf(KNEE, ANKLE);
  const thighR = merge([
    geo.sphere(0.078, { mat: 'dark', at: HIP, seg: [8, 5] }),
    geo.limb(HIP, KNEE, 0.054, { mat: 'steel', seg: 8 }),
    plate(sleeve(HIP, KNEE, -1.75, 1.95, ph => 0.12 - 0.07 * Math.sin(Math.max(0, ph)), ph => 0.76 + 0.17 * Math.max(0, Math.cos(ph)) ** 2,
      s => 0.098 - 0.028 * clamp(s, 0, 1) + 0.014 * Math.sin(clamp(s, 0, 1) * PI)), 8, 4, 0.022, 'ceramic', thc, false),
    plate(sleeve(HIP, KNEE, 2.2, 4.1, 0.2, ph => 0.7 - 0.12 * Math.abs(ph - PI), s => 0.079 - 0.02 * s), 4, 2, 0.016, 'shade', thc, false),
  ]);
  const shinR = merge([
    geo.sphere(0.06, { mat: 'dark', at: KNEE, seg: [8, 5] }),
    geo.torus(0.05, 0.018, { axis: 'x', at: [KNEE[0] + 0.048, KNEE[1], KNEE[2]], seg: 10, tubeSeg: 3 }),
    plate(egg([0.135, 0.545, -0.028], [0.075, 0.125, 0.098], -1.15, 1.15, ph => 0.35 + 0.5 * Math.abs(ph), 2.2), 5, 3, 0.02, 'ceramic', KNEE, false),
    geo.limb(KNEE, ANKLE, 0.044, { mat: 'steel', seg: 8 }),
    plate(sleeve(KNEE, ANKLE, -1.95, 1.95, ph => 0.22 - 0.06 * Math.cos(ph), ph => 0.93 + 0.08 * Math.max(0, Math.cos(ph)),
      s => 0.07 + 0.02 * Math.sin(clamp(s, 0, 1) * PI * 0.8) - 0.012 * clamp(s, 0, 1)), 8, 4, 0.02, 'ceramic', shc, false),
    plate(sleeve(KNEE, ANKLE, 2.25, 4.05, 0.14, ph => 0.55 - 0.15 * Math.abs(ph - PI), s => 0.072 - 0.02 * s), 3, 2, 0.015, 'shade', shc, false),
    geo.tube([0.138, 0.47, 0.07], [0.15, 0.17, 0.07], 0.016, { mat: 'brass', seg: 6 }),
  ]);
  const fco = [0.15, 0.04, -0.06];
  const footR = merge([
    geo.sphere(0.052, { mat: 'dark', at: ANKLE, seg: [8, 5] }),
    plate(egg([0.15, 0.028, -0.045], [0.07, 0.11, 0.19], -PI, PI, 0.06, 1.57, (p, phi) => {
      const front = Math.max(0, Math.cos(phi)) ** 6;
      p[2] -= 0.075 * front; p[1] *= 1 - 0.22 * front;
      return p;
    }), 12, 3, 0.016, 'ceramic', fco, false),
    geo.box(0.108, 0.038, 0.3, { mat: 'dark', at: [0.15, 0.021, -0.065], bevel: 0 }),
    geo.tube([0.15, 0.07, 0.1], [0.15, 0.135, 0.205], 0.022, { mat: 'brass', r2: 0.003, seg: 5 }),
  ]);

  // -- oxblood sash --------------------------------------------------------------------------------------
  const sash = merge([
    plate((u, v) => [(u - 0.5) * mix(0.17, 0.27, v), 1.02 - v * (0.7 - Math.abs(u - 0.5) * 0.34), 0.158 + v * 0.085 + 0.028 * Math.cos((u - 0.5) * PI) + 0.014 * Math.sin(u * 9)], 6, 5, 0.011, 'cloth', [0, 0.7, -1], true),
    geo.sphere(0.036, { mat: 'brass', at: [0, 1.02, 0.195], scale: [1.3, 0.9, 0.6], seg: [6, 4] }),
    geo.box(0.028, 0.14, 0.012, { mat: 'brass', at: [0, 0.53, 0.262], bevel: 0 }),
    geo.box(0.09, 0.028, 0.012, { mat: 'brass', at: [0, 0.555, 0.262], bevel: 0 }),
  ]);

  const M = p => [-p[0], p[1], p[2]];
  return {
    parts: [
      { name: 'hips', parent: -1, pivot: HIPS, geometry: hips },
      { name: 'torso', parent: 0, pivot: WAIST, geometry: torso, shadow: true },
      { name: 'head', parent: 1, pivot: NECK, geometry: head },
      { name: 'armR', parent: 1, pivot: SHOULDER, geometry: armR },
      { name: 'foreR', parent: 3, pivot: ELBOW, geometry: foreR, shadow: true },
      { name: 'bladeR', parent: 4, pivot: RAISED, geometry: bladeR, shadow: true },
      { name: 'armL', parent: 1, pivot: M(SHOULDER), geometry: mirror(armR) },
      { name: 'foreL', parent: 6, pivot: M(ELBOW), geometry: mirror(foreR), shadow: true },
      { name: 'bladeL', parent: 7, pivot: M(RAISED), geometry: mirror(bladeR), shadow: true },
      { name: 'thighR', parent: 0, pivot: HIP, geometry: thighR },
      { name: 'shinR', parent: 9, pivot: KNEE, geometry: shinR, shadow: true },
      { name: 'footR', parent: 10, pivot: ANKLE, geometry: footR, shadow: false },
      { name: 'thighL', parent: 0, pivot: M(HIP), geometry: mirror(thighR) },
      { name: 'shinL', parent: 12, pivot: M(KNEE), geometry: mirror(shinR), shadow: true },
      { name: 'footL', parent: 13, pivot: M(ANKLE), geometry: mirror(footR), shadow: false },
      { name: 'sash', parent: 0, pivot: [0, 1.02, 0.16], geometry: sash, shadow: false },
    ],
  };
}

// ---- animation ------------------------------------------------------------------------------------
// Every state writes one flat channel vector; motion.js cross-fades the pose when the state changes.
const HY = 0, HZ = 1, HRX = 2, HRY = 3, HRZ = 4, TX = 5, TY = 6, TZ = 7, NX = 8, NY = 9, NZ = 10;
const AR = 11, FR = 14, AL = 17, FL = 20; // three channels each: rx, ry, rz
const LR = 23, LL = 27; // four each: thigh rx, thigh rz, knee rx, foot rx
const SA = 31, GROUND = 32, GT = 33, GB = 34, N_CH = 35;
const LEG = sagittalLeg(HIP, KNEE, ANKLE), STRIDE = 2.7;

function set3(c, at, x, y, z) { c[at] = x; c[at + 1] = y; c[at + 2] = z; }
function leg(c, at, thigh, spread, knee, foot) { c[at] = thigh; c[at + 1] = spread; c[at + 2] = knee; c[at + 3] = foot; }

/** Height of the lowest sole point of one leg above the ground, with the hips at rest height. */
function soleLow(hr, a, b, f) {
  const A1 = hr + a, A2 = A1 + b, A3 = A2 + f;
  const ankle = 0.98 - 0.02 * Math.cos(hr) - 0.42 * Math.cos(A1) + 0.032 * Math.sin(A1) - 0.412 * Math.cos(A2) - 0.055 * Math.sin(A2);
  const c = Math.cos(A3), s = Math.sin(A3);
  return ankle + Math.min(-0.126 * c + 0.3 * s, -0.126 * c - 0.11 * s);
}

function idlePose(c, u, t) {
  const b = Math.sin(t * 1.7 + u.seed * 6.28), w = Math.sin(t * 0.53 + u.seed * 11);
  const yaw = clamp(u.aimYaw, -1.3, 1.3);
  c[HRY] = w * 0.05; c[HRZ] = w * 0.025;
  c[TX] = -0.13 + b * 0.018; c[TY] = yaw * 0.45 - w * 0.04; c[TZ] = -w * 0.03;
  c[NX] = 0.04 + u.aimPitch * 0.5 - b * 0.012;
  c[NY] = yaw * 0.45 + Math.sin(t * 0.41 + u.seed * 7) * 0.3 * Math.sin(t * 0.23 + u.seed * 3);
  // now and then a blade flicks, as if testing the edge
  const flick = Math.max(0, Math.sin(t * 0.9 + u.seed * 20)) ** 14;
  set3(c, AR, 0.1 + b * 0.025, -0.08, 0.2 + b * 0.015);
  set3(c, FR, 0.3 + flick * 0.55, -flick * 0.5, 0.02);
  set3(c, AL, -0.02 - b * 0.025, 0.08, -0.22 - b * 0.015);
  set3(c, FL, 0.24, 0, -0.02);
  leg(c, LR, 0.3, 0.07, -0.42, 0.12);
  leg(c, LL, -0.04, -0.08, -0.34, 0.38);
  c[SA] = -0.07 + b * 0.025;
}

/** One running leg: long low stance, heel kicked up behind, knee driven through. Hips at c[HY], c[HZ], pitched by c[HRX]. */
function runLeg(c, at, phase, k, go, side) {
  const f = walkFoot(phase, STRIDE, mix(0.5, 0.34, k), 0.1 + 0.24 * k), s = f.swing;
  // The body runs ahead of its feet: the stride sits a little behind the hips.
  const y = f.y * go, z = f.z * go + 0.07 * k, air = Math.sin(s * PI);
  const push = s ? 0 : clamp((f.load - 0.55) / 0.45, 0, 1), pitch = -(0.55 * push * push + 0.95 * air * (1 - s)) * k * go;
  const cs = Math.cos(c[HRX]), sn = Math.sin(c[HRX]);
  let ty = ANKLE[1] + y + (pitch < 0 ? 0.17 * Math.sin(-pitch) : 0) - HIPS[1] - c[HY], tz = ANKLE[2] + z - HIPS[2] - c[HZ];
  const ry = ty * cs + tz * sn, rz = tz * cs - ty * sn;
  const a = bendLeg(LEG, ry - (HIP[1] - HIPS[1]), rz - (HIP[2] - HIPS[2]));
  leg(c, at, a.upper, side * 0.04, a.lower, pitch - a.sum - c[HRX]);
}

function sprintPose(c, u, t, k, go) {
  const cyc = u.walk / STRIDE + u.seed, ph = cyc * PI * 2, s = Math.sin(ph), co = Math.cos(ph);
  // Below a run (circling a target) the blades stay forward in a low guard; at full speed they reverse.
  const yaw = clamp(u.aimYaw, -1.2, 1.2), flip = sm((k - 0.6) / 0.3), guard = sm(k / 0.3) * (1 - flip);
  c[GROUND] = 0;
  // The lean stays near 33 degrees, so the chest core stays inside its weak zone.
  c[HY] = -0.035 - 0.055 * k + 0.06 * Math.cos(ph * 2 + 0.4) * k; c[HZ] = -0.05 * k; c[HRX] = -0.07 * k; c[HRY] = s * 0.12 * k; c[HRZ] = co * 0.035 * k;
  c[TX] = -0.13 - 0.38 * k; c[TY] = -s * 0.2 * k + yaw * 0.2; c[TZ] = -co * 0.05 * k;
  c[NX] = 0.06 + 0.42 * k + u.aimPitch * 0.3; c[NY] = s * 0.12 * k + yaw * 0.3; c[NZ] = co * 0.03 * k;
  // blades trail low behind, pumping against the legs
  set3(c, AR, mix(0.1, -0.5 + s * 0.3, k) + 0.75 * guard, -0.08 * k, mix(0.2, 0.4 + co * 0.06, k));
  set3(c, FR, mix(0.3, -0.38 - co * 0.12, flip) + 0.5 * guard, PI * flip, 0);
  set3(c, AL, mix(0, -0.5 - s * 0.3, k) + 0.75 * guard, 0.08 * k, mix(-0.22, -0.4 + co * 0.06, k));
  set3(c, FL, mix(0.24, -0.38 + co * 0.12, flip) + 0.5 * guard, -PI * flip, 0);
  runLeg(c, LR, cyc, k, go, 1);
  runLeg(c, LL, cyc + 0.5, k, go, -1);
  c[SA] = -0.08 - 0.9 * k + Math.sin(t * 11 + u.seed * 6) * 0.22 * k;
}

function windupPose(c, u, t) {
  // Dip, then haul both blades up and back over the shoulders and hold them there, trembling.
  // From the lock on it winds up tighter still: the last thing to see before the cut.
  const st = u.stateTime, dip = out3(st / 0.11), up = out3((st - 0.06) / 0.27), coil = sm((st - 0.34) / 0.18);
  const shake = Math.sin(t * 47 + u.seed * 9) * 0.014 * up;
  c[HRY] = -0.08 * up;
  c[HZ] = 0.09 * coil;
  c[TX] = mix(-0.13, -0.42, dip) + 0.4 * up + 0.16 * coil + shake; c[TY] = clamp(u.aimYaw, -1, 1) * 0.4 + 0.22 * coil; c[TZ] = 0;
  c[NX] = mix(0.04, 0.28, dip) - 0.32 * up + u.aimPitch * 0.4; c[NY] = clamp(u.aimYaw, -1, 1) * 0.3;
  set3(c, AR, mix(mix(0.1, -0.5, dip), 1.26, up) - 0.2 * coil, -1.13 * up, mix(0.3, 1.44, up) + 0.16 * coil + shake);
  set3(c, FR, mix(0.3, 1.54, up), 0.47 * up, -0.07 * up);
  set3(c, AL, mix(mix(0, -0.5, dip), 1.26, up) - 0.2 * coil, 1.13 * up, -mix(0.3, 1.44, up) - 0.16 * coil - shake);
  set3(c, FL, mix(0.24, 1.54, up), -0.47 * up, 0.07 * up);
  leg(c, LR, 0.6 * dip + 0.12 * coil, 0.1 * dip, -0.78 * dip - 0.3 * coil, 0.18 * (dip + coil));
  leg(c, LL, -0.26 * dip, -0.13 * dip, -0.55 * dip, 0.81 * dip);
  c[SA] = -0.32 * up;
  c[GT] = 1 + 0.9 * up; c[GB] = 1 + 1.5 * up + Math.sin(t * 30) * 0.2 * up;
}

function attackPose(c, u, t) {
  // One crossing slash every 0.7 s: cut, follow through, haul the blades back up.
  const cyc = u.stateTime % 0.7;
  // The server cuts 140 ms in: the blades cross in front of it then, and the body is thrown after them.
  const cutR = sm((cyc - 0.03) / 0.17), cutL = sm((cyc - 0.055) / 0.18), back = sm((cyc - 0.45) / 0.25);
  const r = cutR * (1 - back), l = cutL * (1 - back), m = (r + l) / 2;
  const throwIn = sm((cyc - 0.02) / 0.15) * (1 - sm((cyc - 0.3) / 0.35)), coil = (1 - sm(cyc / 0.12)) * (u.stateTime < 0.7 ? 1 : 0);
  c[HZ] = 0.09 * coil - 0.05 * m - 0.2 * throwIn; c[HRY] = 0.1 * m - 0.22 * throwIn;
  c[TX] = mix(-0.02, -0.22, m) + 0.16 * coil - 0.3 * throwIn; c[TY] = clamp(u.aimYaw, -1, 1) * 0.4 + 0.22 * coil + 0.2 * (l - r) - 0.3 * throwIn; c[TZ] = 0.1 * throwIn;
  c[NX] = mix(-0.04, 0.2, m) + u.aimPitch * 0.3; c[NY] = clamp(u.aimYaw, -1, 1) * 0.25;
  const arcR = Math.sin(r * PI), arcL = Math.sin(l * PI);
  set3(c, AR, mix(1.26, 0.82, r) + arcR * 0.35, mix(-1.13, 0.98, r), mix(1.44, -0.02, r));
  set3(c, FR, mix(1.54, 0.3, r), mix(0.47, 0.45, r), mix(-0.07, 0, r));
  set3(c, AL, mix(1.26, 1.18, l) + arcL * 0.35, mix(1.13, -0.92, l), -mix(1.44, -0.02, l));
  set3(c, FL, mix(1.54, 0.42, l), mix(-0.47, -0.45, l), mix(0.07, 0, l));
  leg(c, LR, mix(0.48, 0.58, m) + 0.22 * throwIn, 0.1, mix(-0.66, -0.6, m) - 0.18 * throwIn, mix(0.18, 0.02, m) - 0.04 * throwIn);
  leg(c, LL, mix(-0.24, -0.4, m) - 0.2 * throwIn, -0.12, mix(-0.48, -0.22, m), mix(0.72, 0.62, m) + 0.2 * throwIn);
  c[SA] = -0.3 - 0.65 * m;
  c[GT] = 1.5; c[GB] = 1.4 + 1.6 * Math.sin(clamp(cyc / 0.3, 0, 1) * PI);
}

/** Both blades in the ground ahead of a deep lunge; `m` blends it in, `lift` raises them overhead again. */
function plantPose(c, m, lift, lean) {
  c[HZ] = -0.06 * m; c[HRX] = -0.05 * m;
  c[TX] = mix(-0.13, lean, m); c[NX] = mix(0.04, 0.3, m);
  set3(c, AR, mix(mix(0.1, 0.42, m), 2.5, lift), -0.12 * m, mix(0.2, 0.1, m));
  set3(c, FR, mix(mix(0.3, 0.2, m), 1.3, lift), 0, 0);
  set3(c, AL, mix(mix(0, 0.42, m), 2.5, lift), 0.12 * m, -mix(0.22, 0.1, m));
  set3(c, FL, mix(mix(0.24, 0.2, m), 1.3, lift), 0, 0);
  leg(c, LR, mix(0.3, 0.68, m), 0.12, mix(-0.42, -0.95, m), mix(0.12, 0.3, m));
  leg(c, LL, mix(-0.04, -0.12, m), -0.13, mix(-0.34, -0.64, m), mix(0.38, 0.75, m));
}

function slamPose(c, u, t) {
  // ATTACK straight out of a leap: an overhead chop into the ground, held, then torn free.
  const st = u.stateTime, hit = out3(st / 0.13), back = sm((st - 0.46) / 0.24), m = 1 - back;
  plantPose(c, m, (1 - hit) * m, -0.3);
  c[SA] = -0.35 - 0.7 * m;
  c[GT] = 1.5; c[GB] = 1.4 + 1.8 * Math.sin(clamp(st / 0.3, 0, 1) * PI);
}

function dugPose(c, u, t) {
  // STAGGER after a leap that hit nothing: blades stuck fast, core flaring open while it wrenches at them.
  const st = u.stateTime, tug = Math.max(0, Math.sin(st * 9)) ** 2, shake = Math.sin(t * 31 + u.seed * 7) * 0.02;
  plantPose(c, 1, 0, -0.27 + 0.1 * tug + shake);
  c[NX] = 0.12 + 0.3 * tug; c[NY] = Math.sin(st * 4.5) * 0.3;
  c[AR] -= 0.16 * tug; c[AL] -= 0.16 * tug;
  c[FR] += 0.12 * tug; c[FL] += 0.12 * tug;
  c[SA] = -0.6 + 0.2 * tug;
  c[GT] = 2 + 0.7 * Math.sin(t * 9); c[GB] = 0.7;
}

function jumpPose(c, u, t) {
  const tuck = out3(u.stateTime / 0.18), fall = sm((-u.vy - 1) / 5);
  c[GROUND] = 0; c[HY] = 0.1 * tuck; c[HRX] = -0.08 * tuck;
  c[TX] = mix(-0.14, -0.28, fall); c[TY] = clamp(u.aimYaw, -1, 1) * 0.3; c[TZ] = 0;
  c[NX] = mix(0.2, 0.3, fall); c[NY] = 0;
  const wob = Math.sin(t * 5 + u.seed * 6) * 0.06;
  set3(c, AR, mix(1.26 + wob, 2.1, fall), mix(-1.13, -0.1, fall), mix(1.44, 0.42, fall));
  set3(c, FR, mix(1.54, 0.45, fall), mix(0.47, -0.3, fall), mix(-0.07, 0, fall));
  set3(c, AL, mix(1.26 - wob, 2.1, fall), mix(1.13, 0.1, fall), -mix(1.44, 0.42, fall));
  set3(c, FL, mix(1.54, 0.45, fall), mix(-0.47, 0.3, fall), mix(0.07, 0, fall));
  leg(c, LR, mix(1.35, 0.85, fall) * tuck, 0.08, mix(-1.95, -0.9, fall) * tuck, 0.1);
  leg(c, LL, mix(-0.3, 0.45, fall) * tuck, -0.08, mix(-1.25, -1.15, fall) * tuck, -0.5);
  c[SA] = mix(-1.2, -1.8, fall) + Math.sin(t * 13) * 0.18;
  c[GT] = 1.35; c[GB] = 1.3 + fall;
}

function guardPose(c, u, t) {
  // SPECIAL: coiled low, blades crossed over the burning core.
  const k = out3(u.stateTime / 0.22), b = Math.sin(t * 6 + u.seed * 5) * 0.015;
  c[TX] = -0.13 - 0.12 * k + b; c[TY] = clamp(u.aimYaw, -1, 1) * 0.35; c[TZ] = 0;
  c[NX] = 0.16 * k + u.aimPitch * 0.3; c[NY] = 0;
  set3(c, AR, 0.85 * k, 0.78 * k, mix(0.2, 0.12, k));
  set3(c, FR, mix(0.3, 1.75, k), 0.5 * k, -0.55 * k);
  set3(c, AL, 1.05 * k, -0.78 * k, -mix(0.22, 0.12, k));
  set3(c, FL, mix(0.24, 1.75, k), -0.5 * k, 0.55 * k);
  leg(c, LR, 0.48 * k, 0.14 * k, -0.64 * k, 0.16 * k);
  leg(c, LL, -0.12 * k, -0.17 * k, -0.5 * k, 0.62 * k);
  c[SA] = -0.4 * k;
  c[GB] = 1 + 0.9 * k;
}

function cryPose(c, u, t) {
  // SPECIAL2: blades flung wide, chest thrown open, core flaring.
  const k = out3(u.stateTime / 0.3), sh = Math.sin(t * 38 + u.seed * 7) * 0.02 * k;
  c[TX] = -0.13 + 0.25 * k + sh; c[TY] = 0; c[TZ] = 0;
  c[NX] = 0.42 * k - sh; c[NY] = 0;
  set3(c, AR, -0.2 * k, 0, mix(0.2, 1.3, k) + sh);
  set3(c, FR, 0.55 * k, -0.6 * k, 0.45 * k);
  set3(c, AL, -0.2 * k, 0, -mix(0.22, 1.3, k) - sh);
  set3(c, FL, 0.55 * k, 0.6 * k, -0.45 * k);
  leg(c, LR, 0.42 * k, 0.2 * k, -0.75 * k, 0.33 * k);
  leg(c, LL, 0.05 * k, -0.22 * k, -0.6 * k, 0.55 * k);
  c[SA] = -0.5 * k + sh * 4;
  c[GT] = 1 + 1.5 * k; c[GB] = 1 + 1.3 * k;
}

function staggerPose(c, u, t) {
  idlePose(c, u, t);
  const st = u.stateTime, k = out3(st / 0.08) * Math.exp(-Math.max(0, st - 0.08) * 2.4), sh = Math.sin(st * 15) * k;
  c[HZ] = 0.04 * k; c[TX] += 0.36 * k; c[TY] += sh * 0.28; c[TZ] += sh * 0.1;
  c[NX] += 0.5 * k; c[NZ] += sh * 0.3;
  c[AR] += 0.75 * k; c[AR + 2] += 0.9 * k; c[FR] += 0.5 * k;
  c[AL] += 1.15 * k; c[AL + 2] -= 0.7 * k; c[FL] += 0.7 * k;
  c[LR] += 0.55 * k; c[LR + 2] -= 0.7 * k;
  c[LL] -= 0.35 * k; c[LL + 2] -= 0.5 * k; c[LL + 3] += 0.6 * k;
  c[SA] += 0.1 * k;
  c[GT] = 1 + Math.abs(sh) * 1.4;
}

function climbPose(c, u, t) {
  const s = Math.sin(t * 7 + u.seed * 6), co = Math.cos(t * 7 + u.seed * 6);
  c[GROUND] = 0; c[HRY] = s * 0.1;
  c[TX] = -0.14; c[TY] = s * 0.18; c[TZ] = co * 0.06;
  c[NX] = 0.5; c[NY] = -s * 0.15;
  set3(c, AR, 2.55 + s * 0.45, 0, 0.3);
  set3(c, FR, 0.95 - s * 0.4, -0.2, 0);
  set3(c, AL, 2.55 - s * 0.45, 0, -0.3);
  set3(c, FL, 0.95 + s * 0.4, 0.2, 0);
  leg(c, LR, 0.75 - s * 0.55, 0.12, -1.35 + s * 0.5, 0.2);
  leg(c, LL, 0.75 + s * 0.55, -0.12, -1.35 - s * 0.5, 0.2);
  c[SA] = -0.2 + co * 0.15;
}

function dyingPose(c, u, t) {
  const st = u.stateTime;
  const jolt = Math.sin(clamp(st / 0.22, 0, 1) * PI);
  const knees = sm((st - 0.1) / 0.42), fall = clamp((st - 0.48) / 0.55, 0, 1) ** 2;
  const bounce = st > 1.03 ? Math.sin((st - 1.03) * 16) * Math.exp(-(st - 1.03) * 7) * 0.08 : 0;
  const side = K.anim.fallSide(u);
  c[GROUND] = 0;
  c[HY] = -0.37 * knees - 0.05 * fall; c[HZ] = 0.04 * knees - 0.16 * fall;
  c[HRX] = -0.55 * fall + bounce * 0.4; c[HRY] = side * 0.3 * fall; c[HRZ] = side * 0.16 * fall;
  c[TX] = 0.38 * jolt - 0.32 * knees - 0.78 * fall + bounce; c[TY] = side * 0.35 * fall; c[TZ] = side * 0.2 * fall;
  c[NX] = 0.5 * jolt - 0.6 * knees + 0.45 * fall; c[NY] = side * 0.6 * fall; c[NZ] = side * 0.3 * fall;
  const flail = sm(st / 0.18) * (1 - knees);
  // arms and blades end up flat on the ground, splayed ahead of the body
  set3(c, AR, 0.1 + 0.9 * flail + 0.25 * knees + 1.45 * fall, 0, 0.2 + 0.85 * flail + 0.55 * knees - 0.12 * fall);
  set3(c, FR, 0.3 + 0.12 * fall, 0, 0.25 * knees * (1 - fall));
  set3(c, AL, 1.2 * flail + 0.45 * knees + 1.25 * fall, 0, -0.22 - 0.65 * flail - 0.4 * knees - 0.12 * fall);
  set3(c, FL, 0.24 + 0.22 * fall, 0, -0.25 * knees * (1 - fall));
  leg(c, LR, mix(0.3, 0.3, knees) + 0.55 * fall, 0.1 + 0.12 * fall, mix(-0.42, -1.88, knees), mix(0.12, -0.7, knees));
  leg(c, LL, mix(-0.04, 0.12, knees) + 0.4 * fall, -0.1 - 0.16 * fall, mix(-0.34, -1.72, knees), mix(0.38, -0.65, knees));
  c[SA] = -0.75 * knees + 0.3 * fall;
  const gutter = Math.max(0, 1 - st * 0.85);
  c[GT] = (1 + 2 * jolt) * gutter * (0.72 + 0.28 * Math.sin(t * 37 + u.seed * 9)) + 0.04;
  c[GB] = gutter * gutter + 0.04;
}

const work = new Float32Array(N_CH);

function solve(u, t) {
  const c = work, S = K.anim.STATE;
  c.fill(0);
  c[GROUND] = 1; c[GT] = 1; c[GB] = 1;
  const d = u.data;
  if (d.state !== undefined && d.state !== u.state) {
    // An attack out of a jump is the leap's slam; a stagger out of either is being dug in.
    const prev = d.state;
    d.dug = u.state === S.STAGGER && (prev === S.JUMP || (prev === S.ATTACK && d.slam));
    d.slam = u.state === S.ATTACK && prev === S.JUMP;
  }
  d.state = u.state;
  switch (u.state) {
    case S.MOVE: sprintPose(c, u, t, clamp(u.speed / 4.8, 0, 1), K.anim.gait(u, STRIDE).go); break;
    case S.WINDUP: windupPose(c, u, t); break;
    case S.ATTACK: (d.slam ? slamPose : attackPose)(c, u, t); break;
    case S.SPECIAL: guardPose(c, u, t); break;
    case S.SPECIAL2: cryPose(c, u, t); break;
    case S.STAGGER: (d.dug ? dugPose : staggerPose)(c, u, t); break;
    case S.JUMP: jumpPose(c, u, t); break;
    case S.CLIMB: climbPose(c, u, t); break;
    case S.DYING: dyingPose(c, u, t); break;
    default: idlePose(c, u, t); break;
  }
  return c;
}

const BLADE_PARTS = ['bladeR', 'bladeL'];
// Blade tips where they are authored (raised), for partPoint().
const TIP_R = [TIP[0] - WRIST[0] + RAISED[0], RAISED[1] + WRIST[1] - TIP[1], RAISED[2] + WRIST[2] - TIP[2]];
const TIP_L = [-TIP_R[0], TIP_R[1], TIP_R[2]];

export default {
  id: 'scythe',
  motion: { legs: [{ upper: 'thighR', lower: 'shinR', foot: 'footR' }, { upper: 'thighL', lower: 'shinL', foot: 'footL' }], lean: 0.8 },
  build,
  pose(p, u, t) {
    const c = solve(u, t), A = K.anim;
    const hit = A.flinch(u);
    let hy = c[HY];
    if (c[GROUND] > 0) {
      const low = Math.min(soleLow(c[HRX], c[LR], c[LR + 2], c[LR + 3]), soleLow(c[HRX], c[LL], c[LL + 2], c[LL + 3]));
      hy -= low * c[GROUND];
    }
    p.move('hips', 0, hy, c[HZ]);
    p.rot('hips', c[HRX], c[HRY], c[HRZ]);
    p.rot('torso', c[TX] + hit * 0.12, c[TY], c[TZ]);
    p.rot('head', c[NX] + hit * 0.22, c[NY], c[NZ]);
    p.rot('armR', c[AR], c[AR + 1], c[AR + 2]);
    p.rot('foreR', c[FR], c[FR + 1], c[FR + 2]);
    p.rot('armL', c[AL], c[AL + 1], c[AL + 2]);
    p.rot('foreL', c[FL], c[FL + 1], c[FL + 2]);
    p.rot('thighR', c[LR], 0, c[LR + 1]);
    p.rot('shinR', c[LR + 2], 0, 0);
    p.rot('footR', c[LR + 3], 0, -c[LR + 1]);
    p.rot('thighL', c[LL], 0, c[LL + 1]);
    p.rot('shinL', c[LL + 2], 0, 0);
    p.rot('footL', c[LL + 3], 0, -c[LL + 1]);
    p.rot('sash', c[SA], 0, 0);
    p.move('bladeR', WRIST[0] - RAISED[0], WRIST[1] - RAISED[1], WRIST[2] - RAISED[2]);
    p.move('bladeL', RAISED[0] - WRIST[0], WRIST[1] - RAISED[1], WRIST[2] - RAISED[2]);
    p.rot('bladeR', PI, 0, 0);
    p.rot('bladeL', PI, 0, 0);

    const S = A.STATE, dying = u.state === S.DYING;
    let gt = c[GT], gb = c[GB];
    if (u.hp < 0.35 && !dying) {
      const fl = 0.75 + 0.25 * Math.sin(t * 23 + u.seed * 10) * Math.sin(t * 7.3);
      gt *= fl; gb *= fl;
    }
    p.glow('torso', gt);
    p.glow('head', dying ? gt : 1 + (gt - 1) * 0.6);
    p.glow('bladeR', gb);
    p.glow('bladeL', gb);

    if (u.lost('bladeR')) p.hide('bladeR');
    if (u.lost('bladeL')) p.hide('bladeL');
  },
  frame(u, dt, ctx) {
    if (u.dist > 45 || !ctx?.fx || u.state !== K.anim.STATE.ATTACK) return;
    if (u.data.slam) {
      // The chop bites into the ground.
      if (u.stateTime < 0.11 || u.stateTime - dt >= 0.11) return;
      for (let i = 0; i < 2; i++) {
        if (u.lost(BLADE_PARTS[i])) continue;
        const w = ctx.partPoint(BLADE_PARTS[i], i ? TIP_L : TIP_R);
        if (w) ctx.fx.sparks(w[0], Math.max(w[1], u.y + 0.1), w[2], 14, { speed: 7, size: 0.9, life: 0.4 });
      }
      return;
    }
    const cyc = u.stateTime % 0.7;
    if (cyc < 0.13 || cyc - dt >= 0.13) return;
    for (let i = 0; i < 2; i++) {
      if (u.lost(BLADE_PARTS[i])) continue;
      const w = ctx.partPoint(BLADE_PARTS[i], i ? TIP_L : TIP_R);
      if (w) ctx.fx.sparks(w[0], w[1], w[2], 5, { speed: 5, size: 0.6, life: 0.25 });
    }
  },
  custom(name, args, ctx) {
    if (name !== 'part' || !ctx?.fx || !ctx.partPoint) return;
    // A blade shot off: sparks pour out of the brass stump.
    const i = BLADE_PARTS.indexOf(args[0]);
    const w = i < 0 ? ctx.partPoint('torso', [0, 1.39, -0.34]) : ctx.partPoint(i ? 'foreL' : 'foreR', [(i ? -1 : 1) * WRIST[0], WRIST[1], WRIST[2]]);
    if (!w) return;
    ctx.fx.sparks(w[0], w[1], w[2], 16, { speed: 7, size: 0.9, life: 0.45 });
    if (i >= 0) ctx.fx.shards?.(w[0], w[1], w[2], 6, 0.08);
  },
};
