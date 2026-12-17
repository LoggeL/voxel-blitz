// MITE: swarm crawler. A 0.6 m bone beetle on six legs with sickle mandibles, a gothic lantern face and
// hinged elytra that lift off the furnace in its abdomen. It has no weak point, so all of its glow is
// amber; `core` orange is reserved for weak points. Legs are solved with 2-bone IK against planted
// feet, so the body can crouch, lunge, climb and roll over while the claws stay on the ground.
import { kit as K } from '../kit.js';

const PI = Math.PI;
const PIVOT = [0, 0.28, 0];                 // body pivot
const HINGE = [0, 0.44, -0.075];            // elytra hinge
const SOCKET = [0.112, 0.15, -0.328];      // right mandible socket

// Right-side legs: hip, rest yaw (0 = +X, + toward -Z), knee and foot as [reach, height] in the leg plane.
const LEG_SPECS = [
  { hip: [0.15, 0.245, -0.15], yaw: 0.82, knee: [0.19, 0.395], foot: [0.34, 0], k: 1 },
  { hip: [0.17, 0.235, 0.035], yaw: -0.06, knee: [0.165, 0.375], foot: [0.262, 0], k: 0.96 },
  { hip: [0.145, 0.245, 0.19], yaw: -0.98, knee: [0.205, 0.425], foot: [0.33, 0], k: 1.1 },
];

function makeLegs() {
  const legs = [];
  for (const side of [1, -1]) {
    LEG_SPECS.forEach((s, row) => {
      const psi = side > 0 ? s.yaw : PI - s.yaw;
      const dx = Math.cos(psi), dz = -Math.sin(psi);
      const H = [s.hip[0] * side, s.hip[1], s.hip[2]];
      const Kn = [H[0] + dx * s.knee[0], s.knee[1], H[2] + dz * s.knee[0]];
      const F = [H[0] + dx * s.foot[0], s.foot[1], H[2] + dz * s.foot[0]];
      legs.push({
        name: `${side > 0 ? 'R' : 'L'}${row}`, side, row, k: s.k, psi, nx: Math.sin(psi), nz: Math.cos(psi),
        H, K: Kn, F,
        L1: Math.hypot(s.knee[0], s.knee[1] - s.hip[1]),
        L2: Math.hypot(s.foot[0] - s.knee[0], s.foot[1] - s.knee[1]),
        a1: Math.atan2(s.knee[1] - s.hip[1], s.knee[0]),
        a2: Math.atan2(s.foot[1] - s.knee[1], s.foot[0] - s.knee[0]),
        femur: `femur${side > 0 ? 'R' : 'L'}${row}`, tibia: `tibia${side > 0 ? 'R' : 'L'}${row}`,
        // tripod A: front right, middle left, hind right
        off: (row + (side > 0 ? 0 : 1)) % 2 ? 0.5 : 0,
      });
    });
  }
  return legs;
}

const LEGS = makeLegs();

const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Amber lens: a flattened ellipsoid, far cheaper than geo.slit. */
const lens = (geo, w, h, d, o) => geo.sphere(1, { ...o, mat: 'amber', seg: [8, 4], scale: [w / 2, h / 2, d / 2] });

/** Copy of a kit geometry that faces inward (the dark inside of a shell). */
function inward(g) {
  const c = g.clone();
  const idx = c.index.array;
  for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
  const n = c.getAttribute('normal');
  for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
  return c;
}

// Elytron surface: a half ellipsoid, pinched toward the tail and humped behind the middle.
const SH = { rx: 0.246, ry: 0.292, rz: 0.335, cy: 0.292, cz: 0.098 };
function shellPoint(x, y, z, side, grow = 1) {
  const tail = Math.max(0, z), pinch = 1 - 0.34 * tail * tail;
  return [x * SH.rx * grow * pinch + side * 0.014,
    y * SH.ry * grow * (1 - 0.2 * tail * tail * tail) + SH.cy,
    z * SH.rz * grow + SH.cz];
}
function onShell(side, theta, phi, grow = 1) {
  return shellPoint(-Math.cos(phi) * Math.sin(theta), Math.cos(theta), Math.sin(phi) * Math.sin(theta), side, grow);
}
function shellPatch(geo, side, mat, theta, phi, seg, grow = 1) {
  const g = geo.sphere(1, { mat, seg, theta, phi });
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const q = shellPoint(p.getX(i), p.getY(i), p.getZ(i), side, grow);
    p.setXYZ(i, q[0], q[1], q[2]);
  }
  g.computeVertexNormals();
  return g;
}

function buildBody(geo) {
  const out = [];
  // gunmetal chassis and segmented belly
  out.push(geo.sphere(1, { mat: 'steel', seg: [14, 7], scale: [0.195, 0.115, 0.33], at: [0, 0.255, 0.035] }));
  for (let i = 0; i < 4; i++) {
    const z = -0.085 + i * 0.112, w = [0.21, 0.222, 0.2, 0.155][i];
    out.push(geo.sphere(1, { mat: i % 2 ? 'shade' : 'steel', seg: [12, 4], theta: [PI * 0.55, PI * 0.45],
      scale: [w, 0.135, 0.082], at: [0, 0.262, z], rot: [-0.12, 0, 0] }));
  }
  // furnace under the elytra, caged by gunmetal ribs
  out.push(geo.sphere(1, { mat: 'amber', tint: 0.8, seg: [14, 9], scale: [0.162, 0.165, 0.245], at: [0, 0.308, 0.105] }));
  for (let i = 0; i < 4; i++) {
    const z = -0.01 + i * 0.085, r = [0.172, 0.177, 0.166, 0.135][i];
    out.push(geo.torus(r, 0.013, { mat: 'steel', axis: 'z', arc: PI, seg: 12, tubeSeg: 4, at: [0, 0.3, z] }));
  }
  out.push(geo.tube([0, 0.478, -0.04], [0, 0.445, 0.28], 0.016, { mat: 'steel', seg: 6 }));
  // pronotum: the front shield, with a brass collar against the elytra
  out.push(geo.sphere(1, { mat: 'ceramic', seg: [22, 10], theta: [0, PI * 0.6], scale: [0.232, 0.212, 0.19], at: [0, 0.285, -0.15] }));
  out.push(inward(geo.sphere(1, { mat: 'dark', seg: [12, 4], theta: [0, PI * 0.6], scale: [0.227, 0.205, 0.185], at: [0, 0.285, -0.15] })));
  out.push(geo.torus(1, 0.14, { mat: 'dark', axis: 'z', arc: PI, seg: 20, tubeSeg: 5, scale: [0.224, 0.208, 0.2], at: [0, 0.284, -0.04] }));
  out.push(geo.torus(1, 0.055, { mat: 'brass', axis: 'z', arc: PI, seg: 20, tubeSeg: 4, scale: [0.219, 0.204, 0.19], at: [0, 0.287, -0.078] }));
  // gothic keystone plate with the cross, lying on the shield
  out.push(geo.arch(0.15, 0.19, 0.035, { mat: 'shade', point: 0.8, at: [0, 0.362, -0.327], rot: [0.82, 0, 0] }));
  out.push(geo.cross(0.135, { d: 0.022, at: [0, 0.428, -0.29], rot: [0.82, 0, 0] }));
  // lantern face
  out.push(geo.arch(0.235, 0.268, 0.14, { mat: 'ceramic', point: 0.75, at: [0, 0.108, -0.312], bevel: 0.022 }));
  out.push(geo.arch(0.168, 0.214, 0.03, { mat: 'brass', point: 0.75, frame: 0.021, at: [0, 0.138, -0.388], bevel: 0.006 }));
  out.push(geo.arch(0.136, 0.186, 0.03, { mat: 'amber', point: 0.75, at: [0, 0.152, -0.382], bevel: 0.006 }));
  out.push(geo.tube([0, 0.158, -0.402], [0, 0.328, -0.402], 0.0075, { mat: 'dark', seg: 5 }));
  out.push(geo.tube([-0.062, 0.228, -0.402], [0.062, 0.228, -0.402], 0.0075, { mat: 'dark', seg: 5 }));
  out.push(geo.box(0.19, 0.032, 0.075, { mat: 'brass', at: [0, 0.128, -0.366], bevel: 0.012 }));
  for (const s of [1, -1]) {
    // eyes: a long amber slit and a short one under it
    out.push(geo.sphere(1, { mat: 'dark', seg: [8, 5], scale: [0.064, 0.042, 0.02], at: [s * 0.164, 0.327, -0.28], rot: [0.2, -s * 0.74, s * 0.28] }));
    out.push(lens(geo, 0.094, 0.028, 0.04, { at: [s * 0.162, 0.345, -0.291], rot: [0.25, -s * 0.72, s * 0.28] }));
    out.push(lens(geo, 0.056, 0.02, 0.04, { at: [s * 0.183, 0.302, -0.273], rot: [0.1, -s * 0.82, s * 0.28] }));
    // cheek plate and mandible socket
    out.push(geo.sphere(1, { mat: 'shade', seg: [8, 5], scale: [0.05, 0.075, 0.085], at: [s * 0.135, 0.19, -0.3] }));
    out.push(geo.sphere(0.042, { mat: 'brass', seg: [8, 6], at: [s * SOCKET[0], SOCKET[1], SOCKET[2]] }));
    // antennae swept back over the shield
    out.push(geo.tube([s * 0.075, 0.43, -0.25], [s * 0.135, 0.53, -0.245], 0.01, { mat: 'brass', r2: 0.007, seg: 5 }));
    out.push(geo.tube([s * 0.135, 0.53, -0.245], [s * 0.2, 0.585, -0.15], 0.007, { mat: 'brass', r2: 0.005, seg: 5 }));
    out.push(geo.sphere(0.015, { mat: 'amber', seg: [6, 4], at: [s * 0.2, 0.585, -0.15] }));
    // hip collars
    for (const spec of LEG_SPECS) {
      out.push(geo.sphere(0.056, { mat: 'dark', seg: [6, 4], at: [s * (spec.hip[0] - 0.015), spec.hip[1], spec.hip[2]] }));
    }
  }
  return out;
}

function buildElytra(geo) {
  const out = [];
  for (const side of [1, -1]) {
    const phi0 = side > 0 ? PI / 2 : PI * 1.5;
    const outer = shellPatch(geo, side, 'ceramic', [0, PI * 0.585], [phi0, PI], [16, 11]);
    out.push(outer);
    out.push(inward(shellPatch(geo, side, 'dark', [0, PI * 0.585], [phi0, PI], [10, 6], 0.975)));
    // second, overlapping plate over the hind third
    const hind0 = side > 0 ? PI / 2 : PI * 2;
    out.push(shellPatch(geo, side, 'shade', [PI * 0.2, PI * 0.41], [hind0, PI * 0.5], [8, 6], 1.04));
    // flank skirt plate
    const flank0 = side > 0 ? PI * 0.68 : PI * 1.7;
    out.push(shellPatch(geo, side, 'ceramic', [PI * 0.43, PI * 0.19], [flank0, PI * 0.62], [10, 4], 1.045));
    // brass lower rim and two ribs
    const along = (theta, from, to, n, grow, r) => {
      let prev = null;
      for (let i = 0; i <= n; i++) {
        const u = i / n, ph = side > 0 ? from + (to - from) * u : 3 * PI - (from + (to - from) * u);
        const q = onShell(side, theta, ph, grow);
        if (prev) out.push(geo.tube(prev, q, r, { mat: 'brass', seg: 5 }));
        prev = q;
      }
    };
    along(PI * 0.59, PI * 0.53, PI * 1.38, 9, 1.035, 0.0115);
    // meridian ridge beside the seam
    let prev = null;
    for (let i = 0; i <= 7; i++) {
      const z = -0.55 + 1.5 * i / 7;
      const x = Math.sqrt(Math.max(0, 1 - z * z)) * 0.2, y = Math.sqrt(Math.max(0, 1 - z * z - x * x));
      const q = shellPoint(side * x, y, z, side, 1.006);
      if (prev) out.push(geo.tube(prev, q, 0.009, { mat: 'brass', seg: 5 }));
      prev = q;
    }
    // spiracles: amber slits along the flank
    for (let i = 0; i < 3; i++) {
      const ph = side > 0 ? PI * (0.83 + i * 0.16) : 3 * PI - PI * (0.83 + i * 0.16);
      const q = onShell(side, PI * 0.515, ph, 1.058);
      const yaw = Math.atan2(-q[0] / (SH.rx * SH.rx), -(q[2] - SH.cz) / (SH.rz * SH.rz));
      out.push(lens(geo, 0.066, 0.024, 0.022, { at: q, rot: [0, yaw, side * 0.18] }));
    }
    // rivets
    for (const [th, ph] of [[0.3, 1.12], [0.3, 1.3], [0.37, 0.72]]) {
      const phi = side > 0 ? PI * ph : 3 * PI - PI * ph;
      out.push(geo.sphere(0.013, { mat: 'brass', seg: [6, 4], at: onShell(side, PI * th, phi, 1.012) }));
    }
  }
  return out;
}

function buildMandible(geo, s) {
  const pts = [[0.112, 0.15, -0.332], [0.188, 0.136, -0.4], [0.198, 0.119, -0.474], [0.138, 0.104, -0.53], [0.04, 0.096, -0.545]]
    .map(p => [p[0] * s, p[1], p[2]]);
  const r = [0.037, 0.034, 0.026, 0.016, 0.003];
  const out = [
    geo.limb(pts[0], pts[1], r[0], { mat: 'ceramic', r2: r[1], seg: 6 }),
    geo.limb(pts[1], pts[2], r[1], { mat: 'ceramic', r2: r[2], seg: 6 }),
    geo.tube(pts[2], pts[3], r[2], { mat: 'steel', r2: r[3], seg: 6 }),
    geo.sphere(0.028, { mat: 'brass', seg: [6, 4], at: pts[2] }),
    geo.tube(pts[3], pts[4], r[3], { mat: 'brass', r2: r[4], seg: 7 }),
  ];
  // teeth on the inner edge
  out.push(geo.tube([s * 0.165, 0.131, -0.412], [s * 0.094, 0.122, -0.412], 0.017, { mat: 'steel', r2: 0.002, seg: 5 }));
  out.push(geo.tube([s * 0.175, 0.115, -0.47], [s * 0.107, 0.109, -0.462], 0.014, { mat: 'steel', r2: 0.002, seg: 5 }));
  return out;
}

function buildFemur(geo, L) {
  const k = L.k;
  const up = [0, 0.02, 0];
  const a = mix3(L.H, L.K, 0.18), b = mix3(L.H, L.K, 0.86);
  return [
    geo.sphere(0.043 * k, { mat: 'brass', seg: [8, 5], at: L.H }),
    geo.tube(L.H, L.K, 0.027 * k, { mat: 'steel', seg: 6 }),
    geo.limb([a[0], a[1] + up[1], a[2]], [b[0], b[1] + up[1], b[2]], 0.038 * k, { mat: 'shade', r2: 0.033 * k, seg: 7 }),
    geo.cyl(0.042 * k, 0.082 * k, { mat: 'brass', axis: 'z', rot: [0, L.psi, 0], at: L.K, bevel: 0.012, seg: 9 }),
    geo.cyl(0.017 * k, 0.092 * k, { mat: 'amber', axis: 'z', rot: [0, L.psi, 0], at: L.K, seg: 6 }),
  ];
}

function buildTibia(geo, L) {
  const k = L.k, Kn = L.K, F = L.F;
  const dx = Math.cos(L.psi), dz = -Math.sin(L.psi);
  const outw = (p, d) => [p[0] + dx * d, p[1], p[2] + dz * d];
  return [
    geo.dome(0.052 * k, { mat: 'ceramic', seg: 8, scale: [1, 0.95, 1], at: [Kn[0], Kn[1] + 0.026, Kn[2]] }),
    geo.tube(Kn, mix3(Kn, F, 0.85), 0.021 * k, { mat: 'steel', seg: 5 }),
    geo.limb(outw(mix3(Kn, F, 0.14), 0.014), outw(mix3(Kn, F, 0.68), 0.01), 0.05 * k, { mat: 'ceramic', r2: 0.027 * k, seg: 7 }),
    geo.tube(mix3(Kn, F, 0.695), mix3(Kn, F, 0.79), 0.032 * k, { mat: 'brass', r2: 0.029 * k, seg: 7 }),
    geo.tube(mix3(Kn, F, 0.78), F, 0.027 * k, { mat: 'dark', r2: 0.005, seg: 6 }),
  ];
}

// ---- pose -----------------------------------------------------------------------------------------

const RB = new Float64Array(9), RG = new Float64Array(9), RL = new Float64Array(9), RO = new Float64Array(9), RT = new Float64Array(9);
const TG = [0, 0, 0], HIP = [0, 0, 0], FT = [0, 0, 0], PT = [0, 0, 0], E = [0, 0, 0];

function eulerMat(o, rx, ry, rz) {
  const a = Math.cos(rx), b = Math.sin(rx), c = Math.cos(ry), d = Math.sin(ry), e = Math.cos(rz), f = Math.sin(rz);
  o[0] = c * e + d * f * b; o[1] = d * e * b - c * f; o[2] = a * d;
  o[3] = a * f; o[4] = a * e; o[5] = -b;
  o[6] = c * f * b - d * e; o[7] = d * f + c * e * b; o[8] = a * c;
}
function axisMat(o, nx, nz, ang) {
  const c = Math.cos(ang), s = Math.sin(ang), q = 1 - c;
  o[0] = c + q * nx * nx; o[1] = -s * nz; o[2] = q * nx * nz;
  o[3] = s * nz; o[4] = c; o[5] = -s * nx;
  o[6] = q * nx * nz; o[7] = s * nx; o[8] = c + q * nz * nz;
}
function mul(o, a, b) {
  for (let r = 0; r < 3; r++) {
    const x = a[r * 3], y = a[r * 3 + 1], z = a[r * 3 + 2];
    o[r * 3] = x * b[0] + y * b[3] + z * b[6];
    o[r * 3 + 1] = x * b[1] + y * b[4] + z * b[7];
    o[r * 3 + 2] = x * b[2] + y * b[5] + z * b[8];
  }
}
function toEuler(m) {
  const s = m[5] < -1 ? -1 : m[5] > 1 ? 1 : m[5];
  E[0] = Math.asin(-s);
  if (Math.abs(s) < 0.99999) { E[1] = Math.atan2(m[2], m[8]); E[2] = Math.atan2(m[3], m[4]); }
  else { E[1] = Math.atan2(-m[6], m[0]); E[2] = 0; }
  return E;
}
function apply(o, m, x, y, z) {
  o[0] = m[0] * x + m[1] * y + m[2] * z;
  o[1] = m[3] * x + m[4] * y + m[5] * z;
  o[2] = m[6] * x + m[7] * y + m[8] * z;
  return o;
}
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrapPi = a => (a > PI ? a - 2 * PI : a < -PI ? a + 2 * PI : a);

/** Solve one leg toward FT (ground-frame foot target) with the hip on the posed body, then write both parts. */
function solveLeg(p, L, b) {
  apply(HIP, RB, L.H[0] - PIVOT[0], L.H[1] - PIVOT[1], L.H[2] - PIVOT[2]);
  HIP[0] += PIVOT[0] + b.x; HIP[1] += PIVOT[1] + b.y; HIP[2] += PIVOT[2] + b.z;
  const vx = FT[0] - HIP[0], vy = FT[1] - HIP[1], vz = FT[2] - HIP[2];
  const h = Math.hypot(vx, vz);
  const psi = h > 1e-4 ? Math.atan2(-vz, vx) : L.psi;
  const D = clamp(Math.hypot(h, vy), Math.abs(L.L1 - L.L2) + 0.02, L.L1 + L.L2 - 0.004);
  const alpha = Math.atan2(vy, h);
  const fa = alpha + Math.acos(clamp((L.L1 * L.L1 + D * D - L.L2 * L.L2) / (2 * L.L1 * D), -1, 1));
  const ta = Math.atan2(D * Math.sin(alpha) - L.L1 * Math.sin(fa), D * Math.cos(alpha) - L.L1 * Math.cos(fa));
  const phi = wrapPi(fa - L.a1);
  const theta = wrapPi(ta - L.a2 - phi);
  axisMat(RL, L.nx, L.nz, phi);
  eulerMat(RO, 0, wrapPi(psi - L.psi), 0);
  mul(RT, RO, RL);
  mul(RO, RG, RT);
  let e = toEuler(RO);
  p.rot(L.femur, e[0], e[1], e[2]);
  apply(PT, RG, HIP[0], HIP[1], HIP[2]);
  p.move(L.femur, PT[0] + TG[0] - L.H[0], PT[1] + TG[1] - L.H[1], PT[2] + TG[2] - L.H[2]);
  axisMat(RL, L.nx, L.nz, theta);
  e = toEuler(RL);
  p.rot(L.tibia, e[0], e[1], e[2]);
}

const B = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };
const feet = LEGS.map(() => [0, 0, 0]);

export default {
  id: 'mite',
  build(kit) {
    const { geo } = kit;
    const parts = [
      { name: 'body', parent: -1, pivot: PIVOT.slice(), geometry: buildBody(geo) },
      { name: 'elytra', parent: 0, pivot: HINGE.slice(), geometry: buildElytra(geo) },
      { name: 'jawR', parent: 0, pivot: [SOCKET[0], SOCKET[1], SOCKET[2]], shadow: false, geometry: buildMandible(geo, 1) },
      { name: 'jawL', parent: 0, pivot: [-SOCKET[0], SOCKET[1], SOCKET[2]], shadow: false, geometry: buildMandible(geo, -1) },
    ];
    for (const L of LEGS) {
      parts.push({ name: L.femur, parent: -1, pivot: L.H.slice(), shadow: false, geometry: buildFemur(geo, L) });
      parts.push({ name: L.tibia, parent: parts.length - 1, pivot: L.K.slice(), shadow: false, geometry: buildTibia(geo, L) });
    }
    return { parts };
  },

  pose(p, u, t) {
    const A = K.anim, S = A.STATE, g = A.gait(u, 0.86);
    const st = u.state, T = u.stateTime, seed = u.seed;
    const ts = t + seed * 17;
    const breath = Math.sin(ts * 2.3);
    let k = g.k;
    B.x = 0; B.y = 0; B.z = 0; B.rx = 0; B.ry = 0; B.rz = 0;
    let shell = 0.035 + 0.03 * breath;          // elytra lift, radians
    let jaw = 0.06 + 0.04 * Math.sin(ts * 1.3); // mandible opening, radians
    let glow = 1 + 0.12 * breath;
    let climb = 0, die = 0, curl = 0;
    RG[0] = RG[4] = RG[8] = 1; RG[1] = RG[2] = RG[3] = RG[5] = RG[6] = RG[7] = 0;
    TG[0] = TG[1] = TG[2] = 0;

    // planted stance, blended into a running tripod gait with a short stance phase
    const stride = 0.86, duty = 0.4;
    const run = (st === S.MOVE || st === S.IDLE) ? k : 0;
    for (let i = 0; i < 6; i++) {
      const L = LEGS[i], f = feet[i];
      f[0] = L.F[0]; f[1] = L.F[1]; f[2] = L.F[2];
      if (run > 0.001) {
        let lp = (g.ph / (2 * PI) + L.off + L.row * 0.035) % 1;
        if (lp < 0) lp += 1;
        const half = stride * duty * 0.5;
        if (lp < duty) f[2] += (-half + 2 * half * (lp / duty)) * run;
        else {
          const q = (lp - duty) / (1 - duty);
          f[2] += (half - 2 * half * A.smooth(q)) * run;
          f[1] += Math.sin(q * PI) * 0.125 * run;
          f[0] += L.side * Math.sin(q * PI) * 0.03 * run;
        }
      }
    }

    if (run > 0.001) {
      B.y += (-0.028 + 0.022 * Math.abs(Math.sin(g.ph))) * run;
      B.rx += (-0.1 + 0.035 * Math.sin(g.ph * 2)) * run;
      B.rz += 0.055 * g.s * run;
      B.ry += 0.07 * g.c * run;
      shell += (0.07 + 0.05 * Math.sin(g.ph * 2 + 1)) * run;
      jaw += (0.16 + 0.1 * Math.sin(g.ph * 2)) * run;
    }

    switch (st) {
      case S.IDLE: {
        const w = 1 - k;
        B.y += 0.008 * breath * w;
        // head-and-shield scanning with sharp little saccades
        const look = Math.sin(ts * 0.7) + 0.6 * Math.sin(ts * 1.9);
        B.ry += 0.17 * Math.tanh(look * 2.2) * w;
        B.rx += 0.06 * Math.sin(ts * 0.53) * w;
        // mandible clicks
        const click = Math.max(0, Math.sin(ts * 1.1) - 0.72) / 0.28;
        jaw += click * (0.3 + 0.25 * Math.sin(ts * 26)) * w;
        // now and then a front claw lifts and paws the air
        const paw = Math.max(0, Math.sin(ts * 0.61 + 1) - 0.8) / 0.2 * w;
        if (paw > 0) {
          const i = seed < 0.5 ? 0 : 3, f = feet[i];
          f[1] += paw * (0.17 + 0.04 * Math.sin(ts * 9));
          f[2] -= paw * 0.06;
        }
        break;
      }
      case S.WINDUP: {
        const c = A.easeOut(T / 0.2), tremble = Math.sin(T * 62) * c * (0.35 + 0.95 * A.smooth((T - 0.12) / 0.45));
        B.y -= 0.105 * c - 0.006 * tremble;
        B.z += 0.085 * c;
        B.rx += 0.2 * c;
        B.rz += 0.025 * tremble;
        shell += 0.5 * c + 0.04 * tremble;
        jaw += 0.75 * c;
        glow = 1 + 1.3 * c + 0.3 * tremble;
        for (let i = 0; i < 6; i++) { const L = LEGS[i], f = feet[i]; f[0] += L.side * 0.035 * c; if (L.row === 2) f[2] -= 0.05 * c; }
        break;
      }
      case S.ATTACK: {
        // one hard lunge, then chewing: snap, worry side to side, snap again
        const lunge = T < 0.32 ? Math.sin(Math.min(1, T / 0.32) * PI) : 0;
        const chew = A.smooth((T - 0.1) / 0.2);
        const bite = Math.sin(T * 24 + seed * 6);
        const snap = 0.5 + 0.5 * bite;
        jaw = T < 0.07 ? 0.9 : (0.85 * snap * snap * (0.35 + 0.65 * chew) - 0.12 * (1 - snap));
        B.z -= 0.15 * lunge + 0.055 * chew - 0.025 * chew * snap;
        B.y += 0.055 * lunge - 0.03 * chew;
        B.rx += 0.3 * lunge - 0.14 * chew + 0.07 * chew * bite;
        B.ry += 0.16 * chew * Math.sin(T * 9.5);
        B.rz += 0.13 * chew * Math.sin(T * 9.5 + 0.8);
        shell += 0.26 + 0.12 * bite;
        glow = 1.6 + 0.6 * snap;
        for (let i = 0; i < 6; i += 3) {
          const L = LEGS[i], f = feet[i], alt = Math.sin(T * 12 + i);
          f[0] -= L.side * 0.12; f[2] -= 0.1 + 0.035 * alt; f[1] += 0.27 + 0.09 * alt * chew;
        }
        break;
      }
      case S.SPECIAL: case S.SPECIAL2: {
        const s = Math.sin(T * 30);
        shell += 0.45 + 0.1 * s;
        jaw += 0.55 + 0.2 * Math.sin(T * 17);
        B.rx += 0.18; B.y += 0.01 * s;
        glow = 2 + 0.7 * s;
        break;
      }
      case S.STAGGER: {
        // knocked flat: belly hits the dirt, legs splay, the shell rattles open, then it scrambles up
        const down = A.smooth(T / 0.09) * (1 - A.smooth((T - 0.3) / 0.22));
        const d = Math.exp(-T * 3.2), w = Math.sin(T * 19);
        B.z += 0.09 * d; B.y -= 0.125 * down; B.rx += 0.2 * d - 0.06 * down; B.rz += 0.22 * d * w; B.ry += 0.22 * d * Math.sin(T * 13);
        shell += 0.55 * down * (0.75 + 0.25 * w); jaw += 0.6 * down;
        glow = 1 + 0.8 * d * w;
        for (let i = 0; i < 6; i++) {
          const L = LEGS[i], f = feet[i];
          f[0] += L.side * 0.085 * down; f[2] += (L.row - 1) * 0.07 * down;
          f[1] += Math.max(0, Math.sin(T * 27 + i * 2.1)) * 0.11 * down;
        }
        break;
      }
      case S.JUMP: {
        const c = A.easeOut(T / 0.14), buzz = Math.sin(t * 95 + seed * 9);
        B.rx += clamp(0.32 + u.vy * 0.045, -0.5, 0.65) * c;
        shell += (0.58 + 0.1 * buzz) * c;
        jaw += 0.95 * c;
        glow = 1 + 1.2 * c + 0.25 * buzz;
        for (let i = 0; i < 6; i++) {
          const L = LEGS[i], f = feet[i];
          let x, y, z;
          if (L.row === 0) { x = L.side * 0.25; y = 0.36; z = -0.56; }
          else if (L.row === 1) { x = L.side * 0.43; y = 0.17; z = -0.02; }
          else { x = L.side * 0.24; y = 0.03; z = 0.6; }
          f[0] += (x - f[0]) * c; f[1] += (y - f[1]) * c; f[2] += (z - f[2]) * c;
        }
        break;
      }
      case S.CLIMB: {
        // head up the near face, level while crossing the top, head down the far side
        const flat = A.clamp01((u.speed - 0.8) / 1.2) * (1 - A.clamp01((Math.abs(u.vy) - 0.4)));
        const grip = A.smooth(T / 0.16) * (1 - flat);
        climb = u.vy < -0.6 ? -grip : grip;
        const ph = (u.y / 0.42 + seed) * 2 * PI + T * 7;
        for (let i = 0; i < 6; i++) {
          const L = LEGS[i], f = feet[i], c = Math.sin(ph + L.off * 2 * PI);
          f[2] += 0.11 * c * grip;
          f[1] += Math.max(0, Math.cos(ph + L.off * 2 * PI)) * -0.09 * grip;
        }
        B.y -= 0.055 * grip;
        B.ry += 0.1 * Math.sin(ph) * grip;
        B.rz += 0.04 * Math.cos(ph) * grip;
        jaw += 0.22 + 0.12 * Math.sin(ph * 2);
        shell += 0.1;
        break;
      }
      case S.DYING: {
        k = 0;
        die = T;
        break;
      }
      default: break;
    }

    // badly hurt: one hind or middle leg drags and the shell hangs ajar
    if (u.hp < 0.45 && st !== S.DYING) {
      const i = seed < 0.25 ? 1 : seed < 0.5 ? 2 : seed < 0.75 ? 4 : 5, L = LEGS[i], f = feet[i];
      f[0] -= L.side * 0.07; f[1] += 0.1; f[2] += 0.07;
      B.rz -= L.side * 0.07;
      shell += 0.14 + 0.05 * Math.sin(ts * 13) * Math.sin(ts * 3.7);
      glow *= 0.8 + 0.2 * Math.sin(ts * 21) * Math.sin(ts * 5.3);
    }

    const flinch = A.flinch(u);
    if (flinch > 0.001) { B.y -= 0.045 * flinch; B.z += 0.04 * flinch; B.rx += 0.12 * flinch; shell += 0.16 * flinch; jaw += 0.3 * flinch; }

    if (climb !== 0) {
      // ground frame stands up with the belly on the wall: in front on the way up, behind on the way down
      eulerMat(RG, 1.53 * climb, 0, 0);
      TG[1] = climb > 0 ? 0.12 * climb : -0.33 * climb; TG[2] = -0.4 * climb;
    } else if (st === S.DYING) {
      // buckle, hop, roll onto the back, legs curl in and twitch
      const side = seed < 0.5 ? 1 : -1;
      const buckle = A.smooth(die / 0.14);
      const roll = A.smooth((die - 0.08) / 0.4);
      const settle = die > 0.48 ? Math.exp(-(die - 0.48) * 6) * Math.sin((die - 0.48) * 17) * 0.22 : 0;
      const ang = side * (PI * 0.96 * roll + settle);
      eulerMat(RG, -0.1 * roll, side * 0.5 * roll, ang);
      const lift = 0.34 * A.bump((die - 0.08) / 0.44);
      const py = 0.28 - 0.1 * buckle * (1 - roll) + (0.35 - 0.28) * roll + lift;
      apply(PT, RG, PIVOT[0], PIVOT[1], PIVOT[2]);
      TG[0] = -PT[0] - side * 0.16 * roll; TG[1] = py - PT[1]; TG[2] = -PT[2];
      curl = A.smooth((die - 0.18) / 0.45);
      const fade = Math.exp(-Math.max(0, die - 0.3) * 2.4);
      for (let i = 0; i < 6; i++) {
        const L = LEGS[i], f = feet[i];
        const tw = Math.sin(die * (21 + i * 2.7) + i * 1.9) * fade;
        const x = L.H[0] + L.side * (0.035 + 0.02 * L.row + 0.06 * tw), y = 0.06 - 0.015 * L.row + 0.07 * tw, z = L.H[2] * 1.3 + 0.05 * tw;
        f[0] += (L.F[0] + L.side * 0.05 - f[0]) * buckle * (1 - curl);
        f[1] += 0.1 * buckle * (1 - curl);
        f[0] += (x - f[0]) * curl; f[1] += (y - f[1]) * curl; f[2] += (z - f[2]) * curl;
      }
      shell = 0.04 + 0.75 * buckle * (1 - 0.8 * roll);
      jaw = 0.75 * buckle - 0.3 * curl;
      const out = A.smooth((die - 0.1) / 0.8);
      glow = (1 + 1.6 * A.bump(die / 0.25)) * (1 - 0.93 * out) * (1 - 0.35 * out * (0.5 + 0.5 * Math.sin(die * 47)));
    }

    eulerMat(RB, B.rx, B.ry, B.rz);
    // body part: ground frame applied on top of the local body pose
    mul(RO, RG, RB);
    let e = toEuler(RO);
    p.rot('body', e[0], e[1], e[2]);
    apply(PT, RG, PIVOT[0] + B.x, PIVOT[1] + B.y, PIVOT[2] + B.z);
    p.move('body', PT[0] + TG[0] - PIVOT[0], PT[1] + TG[1] - PIVOT[1], PT[2] + TG[2] - PIVOT[2]);

    shell = clamp(shell, 0, 1.15);
    p.rot('elytra', -shell, 0, 0);
    jaw = clamp(jaw, -0.14, 1.05);
    p.rot('jawR', 0.22 * jaw, -jaw, 0);
    p.rot('jawL', 0.22 * jaw, jaw, 0);
    p.glow('body', glow);
    p.glow('elytra', Math.min(glow, 1.8));
    if (st === S.DYING) p.glowAll(clamp(glow, 0.05, 1.5));

    for (let i = 0; i < 6; i++) {
      const L = LEGS[i], f = feet[i];
      FT[0] = f[0]; FT[1] = f[1]; FT[2] = f[2];
      solveLeg(p, L, B);
    }
  },

  custom() {},
};
