// CENSER: four-legged mortar carrier of the Iron Choir. A heavy elevated mortar on a yaw ring, and behind it
// a huge brass thurible swinging from a gooseneck crane; the burning coal inside the censer is the weak point.
import { kit as K } from '../kit.js';

const PI = Math.PI;
const BODY_PIVOT = [0, 1.1, 0];
const ELEV = 0.72;                       // rest elevation of the mortar, radians
const TRUNNION = [0, 1.88, 0.06];
const SIN_E = Math.sin(ELEV), COS_E = Math.cos(ELEV);
/** Point `s` metres up the barrel axis from the trunnion, offset `up` metres across it and `x` sideways. */
const onBarrel = (s, up = 0, x = 0) => [x, TRUNNION[1] + s * SIN_E + up * COS_E, TRUNNION[2] - s * COS_E + up * SIN_E];
const HOOK = [0, 2.3, 1.38];
const CZ = 1.38;                         // censer axis

// Legs, in walking order. hip/knee/foot at rest; knee and foot share the hip's vertical plane.
const LEGS = [
  { tag: 'RL', sx: -1, sz: 1, off: 0 },
  { tag: 'FL', sx: -1, sz: -1, off: 0.25 },
  { tag: 'RR', sx: 1, sz: 1, off: 0.5 },
  { tag: 'FR', sx: 1, sz: -1, off: 0.75 },
].map(spec => {
  const hip = [spec.sx * 0.58, 1.08, spec.sz * 0.54 - 0.06];
  const foot = [spec.sx * 1.01, 0, spec.sz * 0.99 - 0.06];
  const hx = foot[0] - hip[0], hz = foot[2] - hip[2], reach = Math.hypot(hx, hz);
  const dx = hx / reach, dz = hz / reach;
  const kr = 0.46, ky = 0.3;
  const knee = [hip[0] + dx * kr, hip[1] + ky, hip[2] + dz * kr];
  return {
    ...spec, hip, knee, foot, dx, dz,
    nx: -dz, nz: dx,
    a0: Math.atan2(dx, dz),
    l1: Math.hypot(kr, ky), l2: Math.hypot(reach - kr, foot[1] - hip[1] - ky),
    t1: Math.atan2(ky, kr), t2: Math.atan2(foot[1] - hip[1] - ky, reach - kr),
    thigh: `thigh${spec.tag}`, shin: `shin${spec.tag}`, zone: `leg${spec.tag}`,
  };
});

const mixP = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);

/** Flat brass cross (24 triangles; the kit cross is bevelled and costs 216). */
function cross(geo, size, at, rot, d) {
  const t = size * 0.2, parts = [geo.box(t, size, d, { mat: 'brass', bevel: 0 }), geo.box(size * 0.64, t, d, { mat: 'brass', bevel: 0 })];
  parts[1].translate(0, size * 0.16, 0);
  for (const g of parts) { g.rotateZ(rot[2] || 0); g.rotateX(rot[0] || 0); g.rotateY(rot[1] || 0); g.translate(at[0], at[1], at[2]); }
  return parts;
}

function buildLeg(geo, L) {
  const { hip, knee, foot, nx, nz, dx, dz } = L;
  const side = (p, k) => [p[0] + nx * k, p[1], p[2] + nz * k];
  const hub = (p, r, w) => [
    geo.tube(side(p, -w), side(p, w), r, { mat: 'brass', seg: 12 }),
    geo.tube(side(p, -w - 0.03), side(p, w + 0.03), r * 0.55, { mat: 'dark', seg: 8 }),
  ];
  const lift = (p, y) => [p[0], p[1] + y, p[2]];
  const thigh = [
    hub(hip, 0.165, 0.12),
    geo.tube(hip, knee, 0.095, { mat: 'steel', seg: 8 }),
    geo.limb(lift(mixP(hip, knee, 0.2), 0.085), lift(mixP(hip, knee, 0.68), 0.1), 0.135, { mat: 'ceramic', r2: 0.115, seg: 9 }),
    geo.tube(lift(mixP(hip, knee, 0.08), -0.14), lift(mixP(hip, knee, 0.8), -0.1), 0.038, { mat: 'dark', seg: 5 }),
    geo.tube(lift(mixP(hip, knee, 0.42), -0.125), lift(mixP(hip, knee, 0.86), -0.097), 0.055, { mat: 'brass', seg: 6 }),
  ];
  // Shin: a flared ceramic greave along knee -> foot, brass hoof below.
  const ux = knee[0] - foot[0], uy = knee[1] - foot[1], uz = knee[2] - foot[2];
  const len = Math.hypot(ux, uy, uz), up = [ux / len, uy / len, uz / len];
  const rot = [Math.acos(up[1]), Math.atan2(up[0], up[2]), 0];
  const along = s => [foot[0] + up[0] * s, foot[1] + up[1] * s, foot[2] + up[2] * s];
  const greave = [[0.001, 0.25], [0.125, 0.255], [0.155, 0.36], [0.2, 0.6], [0.235, 0.88], [0.24, 1.08], [0.21, 1.22], [0.13, 1.31], [0.001, 1.34]];
  const hoof = [[0.001, 0], [0.065, 0.005], [0.105, 0.09], [0.135, 0.22], [0.145, 0.29], [0.11, 0.33], [0.001, 0.33]];
  const out = (p, k) => [p[0] + dx * k, p[1], p[2] + dz * k];
  const face = Math.atan2(-dx, -dz), tilt = Math.asin(Math.hypot(ux, uz) / len);
  const shin = [
    hub(knee, 0.155, 0.15),
    geo.tube(knee, along(0.3), 0.07, { mat: 'steel', seg: 7 }),
    geo.lathe(greave, { mat: 'ceramic', seg: 10, scale: [1, 1, 0.84], rot, at: foot }),
    geo.lathe(hoof, { mat: 'brass', seg: 9, scale: [1, 1, 0.88], rot, at: foot }),
    geo.torus(0.158, 0.026, { mat: 'brass', seg: 11, tubeSeg: 3, scale: [1, 1, 0.86], rot, at: along(0.365) }),
    cross(geo, 0.42, out(along(0.88), 0.205), [tilt + 0.05, face, 0], 0.04),
  ];
  return { thigh, shin };
}

function buildBody(geo) {
  const g = [
    // Gunmetal chassis and belly hub.
    geo.box(1.0, 0.4, 1.42, { mat: 'steel', at: [0, 0.98, -0.07], bevel: 0.13 }),
    geo.cyl(0.4, 0.28, { mat: 'dark', at: [0, 0.73, -0.06], r2: 0.46, seg: 14 }),
    geo.torus(0.45, 0.035, { mat: 'brass', at: [0, 0.83, -0.06], seg: 16, tubeSeg: 3 }),
    // Ceramic hull and its chamfered roof plates.
    geo.box(1.28, 0.64, 1.5, { at: [0, 1.38, -0.08], bevel: 0.22, seg: 2 }),
    geo.box(0.5, 0.12, 1.28, { at: [0.46, 1.66, -0.08], rot: [0, 0, -0.62], bevel: 0.05 }),
    geo.box(0.5, 0.12, 1.28, { at: [-0.46, 1.66, -0.08], rot: [0, 0, 0.62], bevel: 0.05 }),
    geo.box(0.92, 0.1, 0.42, { at: [0, 1.66, -0.68], rot: [-0.5, 0, 0], bevel: 0 }),
    // Front: gothic window in a ceramic surround, grille below.
    geo.arch(0.66, 0.78, 0.2, { mat: 'ceramic', at: [0, 1.02, -0.87], bevel: 0.04 }),
    geo.arch(0.4, 0.56, 0.1, { mat: 'brass', frame: 0.05, at: [0, 1.1, -1.01], bevel: 0.012 }),
    geo.arch(0.3, 0.46, 0.08, { mat: 'dark', at: [0, 1.14, -1.0], bevel: 0 }),
    geo.arch(0.135, 0.38, 0.06, { mat: 'amber', at: [0, 1.18, -1.035], bevel: 0 }),
    geo.box(0.56, 0.27, 0.16, { mat: 'dark', at: [0, 0.89, -0.84], bevel: 0.05 }),
    geo.box(0.62, 0.055, 0.2, { mat: 'brass', at: [0, 1.025, -0.86], bevel: 0 }),
    // Rear bulkhead with vents.
    geo.box(1.02, 0.5, 0.14, { mat: 'shade', at: [0, 1.34, 0.68], bevel: 0.05 }),
    geo.box(0.6, 0.055, 0.06, { mat: 'dark', at: [0, 1.46, 0.76], bevel: 0 }),
    geo.box(0.6, 0.055, 0.06, { mat: 'dark', at: [0, 1.34, 0.76], bevel: 0 }),
    geo.box(0.6, 0.055, 0.06, { mat: 'dark', at: [0, 1.22, 0.76], bevel: 0 }),
    // Brass waistband, panel seams and feed hoses.
    geo.box(1.34, 0.055, 1.36, { mat: 'brass', at: [0, 1.085, -0.08], bevel: 0 }),
    geo.box(1.3, 0.5, 0.025, { mat: 'dark', at: [0, 1.38, -0.555], bevel: 0 }),
    geo.box(1.3, 0.5, 0.025, { mat: 'dark', at: [0, 1.38, 0.425], bevel: 0 }),
    geo.tube([0.3, 1.68, 0.5], [0.27, 1.9, 0.36], 0.045, { mat: 'dark', seg: 6 }),
    geo.tube([-0.3, 1.68, 0.5], [-0.27, 1.9, 0.36], 0.045, { mat: 'dark', seg: 6 }),
    geo.tube([0.12, 1.1, 0.7], [0.1, 0.8, 0.45], 0.05, { mat: 'dark', seg: 6 }),
    geo.tube([-0.12, 1.1, 0.7], [-0.1, 0.8, 0.45], 0.05, { mat: 'dark', seg: 6 }),
    // Crane socket on the rear deck.
    geo.cyl(0.19, 0.2, { mat: 'brass', at: [0, 1.73, 0.58], r2: 0.12, seg: 12 }),
  ];
  for (const x of [-0.14, 0, 0.14]) g.push(geo.box(0.085, 0.19, 0.06, { mat: 'amber', at: [x, 0.88, -0.925], bevel: 0 }));
  for (const s of [-1, 1]) {
    const face = -s * PI / 2;
    g.push(
      geo.plate(0.98, 0.5, 0.09, { at: [s * 0.69, 1.36, -0.07], rot: [0, face, 0], bend: 0.55 }),
      cross(geo, 0.34, [s * 0.75, 1.38, -0.07], [0, face, 0], 0.04),
      geo.box(0.04, 0.24, 0.05, { mat: 'amber', at: [s * 0.722, 1.38, -0.38], rot: [0, face + s * 0.15, 0], bevel: 0 }),
      geo.box(0.04, 0.24, 0.05, { mat: 'amber', at: [s * 0.722, 1.38, 0.24], rot: [0, face - s * 0.15, 0], bevel: 0 }),
      geo.cyl(0.085, 0.1, { mat: 'brass', at: [s * 0.45, 1.75, -0.6], seg: 8 }),
      geo.cone(0.075, 0.36, { mat: 'brass', at: [s * 0.45, 1.97, -0.6], seg: 8 }),
      geo.cyl(0.07, 0.09, { mat: 'brass', at: [s * 0.47, 1.73, 0.48], seg: 8 }),
      geo.cone(0.06, 0.26, { mat: 'brass', at: [s * 0.47, 1.9, 0.48], seg: 8 }),
      geo.box(0.17, 0.04, 0.04, { mat: 'amber', at: [s * 0.4, 1.56, 0.755], bevel: 0 }),
    );
    for (const z of [-0.6, 0.48]) {
      // Pauldron shells over the hips.
      g.push(geo.sphere(0.29, { mat: 'ceramic', seg: [12, 5], theta: [0, PI * 0.5], scale: [1, 0.9, 1.12],
        at: [s * 0.62, 1.21, z] }));
    }
  }
  return g;
}

function buildTurret(geo) {
  const g = [
    geo.cyl(0.42, 0.15, { mat: 'steel', at: [0, 1.775, 0.04], seg: 18, bevel: 0.035 }),
    geo.torus(0.44, 0.04, { mat: 'brass', at: [0, 1.72, 0.04], seg: 18, tubeSeg: 3 }),
    geo.box(0.5, 0.2, 0.3, { mat: 'dark', at: [0, 1.88, 0.33], bevel: 0.07 }),
  ];
  for (const s of [-1, 1]) {
    g.push(
      geo.box(0.14, 0.4, 0.5, { at: [s * 0.35, 1.94, 0.07], bevel: 0.065 }),
      geo.cyl(0.15, 0.07, { mat: 'brass', axis: 'x', at: [s * 0.45, TRUNNION[1], TRUNNION[2]], seg: 12 }),
      geo.cyl(0.07, 0.1, { mat: 'dark', axis: 'x', at: [s * 0.47, TRUNNION[1], TRUNNION[2]], seg: 8 }),
    );
  }
  return g;
}

function buildCradle(geo) {
  const rx = ELEV - PI / 2;
  const g = [
    geo.lathe([[0.001, -0.42], [0.16, -0.41], [0.25, -0.34], [0.285, -0.22], [0.285, 0.1], [0.255, 0.17], [0.001, 0.17]],
      { mat: 'ceramic', seg: 16, rot: [rx, 0, 0], at: TRUNNION }),
    geo.lathe([[0.001, 0.14], [0.265, 0.14], [0.265, 0.42], [0.24, 0.47], [0.001, 0.47]],
      { mat: 'steel', seg: 16, rot: [rx, 0, 0], at: TRUNNION }),
    geo.torus(0.285, 0.055, { mat: 'brass', seg: 18, tubeSeg: 4, rot: [rx, 0, 0], at: onBarrel(0.43) }),
    geo.torus(0.292, 0.03, { mat: 'brass', seg: 16, tubeSeg: 3, rot: [rx, 0, 0], at: onBarrel(-0.18) }),
    geo.cyl(0.09, 0.66, { mat: 'steel', axis: 'x', at: TRUNNION, seg: 10 }),
  ];
  for (const s of [-1, 1]) {
    g.push(
      geo.tube(onBarrel(-0.08, 0.31, s * 0.13), onBarrel(0.42, 0.31, s * 0.13), 0.062, { mat: 'steel', seg: 9 }),
      geo.tube(onBarrel(0.4, 0.31, s * 0.13), onBarrel(0.5, 0.31, s * 0.13), 0.075, { mat: 'brass', seg: 9 }),
    );
  }
  return g;
}

function buildTube(geo) {
  const rx = ELEV - PI / 2, o = { rot: [rx, 0, 0], at: TRUNNION };
  return [
    geo.lathe([[0.001, 0.2], [0.205, 0.2], [0.2, 0.7], [0.001, 0.7]], { mat: 'steel', seg: 16, ...o }),
    geo.lathe([[0.19, 0.66], [0.228, 0.67], [0.24, 0.72], [0.24, 1.06], [0.258, 1.09], [0.258, 1.15], [0.235, 1.175], [0.192, 1.165]],
      { mat: 'ceramic', seg: 18, ...o }),
    geo.lathe([[0.192, 1.165], [0.186, 1.05], [0.182, 0.84]], { mat: 'dark', seg: 16, ...o }),
    geo.cyl(0.184, 0.03, { mat: 'flame', seg: 14, rot: [rx, 0, 0], at: onBarrel(0.855) }),
    geo.torus(0.212, 0.032, { mat: 'brass', seg: 16, tubeSeg: 3, rot: [rx, 0, 0], at: onBarrel(0.58) }),
    geo.torus(0.246, 0.026, { mat: 'brass', seg: 16, tubeSeg: 3, rot: [rx, 0, 0], at: onBarrel(0.7) }),
    cross(geo, 0.24, onBarrel(0.9, 0.25), [ELEV - PI / 2, 0, 0], 0.035),
  ];
}

function buildCrane(geo) {
  const path = [[0, 1.76, 0.58], [0, 2.02, 0.6], [0, 2.26, 0.71], [0, 2.43, 0.9], [0, 2.51, 1.1], [0, 2.49, 1.27], [0, 2.4, 1.37], [0, 2.29, 1.38]];
  const radii = [0.082, 0.074, 0.066, 0.06, 0.054, 0.048, 0.042, 0.036];
  const g = [];
  for (let i = 0; i < path.length - 1; i++) g.push(geo.tube(path[i], path[i + 1], radii[i], { mat: 'brass', r2: radii[i + 1], seg: 7 }),
    i ? geo.sphere(radii[i] * 1.02, { mat: 'brass', at: path[i], seg: [7, 4] }) : []);
  g.push(
    geo.torus(0.175, 0.026, { mat: 'brass', axis: 'x', at: [0, 2.19, 0.93], seg: 14, tubeSeg: 3 }),
    geo.torus(0.085, 0.02, { mat: 'brass', axis: 'x', at: [0, 2.31, 1.17], seg: 10, tubeSeg: 3 }),
    cross(geo, 0.26, [0, 2.68, 1.08], [0, PI / 2, 0], 0.04),
    geo.sphere(0.07, { mat: 'brass', at: [0, 2.53, 1.08], seg: [8, 5] }),
  );
  return g;
}

function buildChain(geo) {
  const g = [];
  for (let i = 0; i < 5; i++) {
    g.push(geo.torus(0.058, 0.02, { mat: 'brass', axis: i % 2 ? 'x' : 'z', seg: 8, tubeSeg: 4,
      scale: i % 2 ? [1, 1.25, 0.78] : [0.78, 1.25, 1], at: [0, 2.265 - i * 0.082, CZ] }));
  }
  return g;
}

function buildBowl(geo) {
  const at = [0, 0, CZ];
  const g = [
    geo.lathe([[0.001, 0.84], [0.19, 0.84], [0.215, 0.88], [0.15, 0.93], [0.095, 0.98], [0.11, 1.05], [0.001, 1.05]], { mat: 'brass', at, seg: 14 }),
    geo.lathe([[0.001, 1.03], [0.14, 1.04], [0.28, 1.09], [0.365, 1.17], [0.39, 1.235], [0.34, 1.25], [0.001, 1.25]], { mat: 'brass', at, seg: 20 }),
    // the burning coal
    geo.sphere(0.335, { mat: 'core', at: [0, 1.36, CZ], scale: [1, 0.82, 1], seg: [14, 8] }),
    geo.lathe([[0.355, 1.425], [0.415, 1.435], [0.44, 1.475], [0.425, 1.515], [0.36, 1.53], [0.3, 1.52]], { mat: 'brass', at, seg: 20 }),
    geo.torus(0.39, 0.022, { mat: 'brass', at: [0, 1.25, CZ], seg: 20, tubeSeg: 3 }),
  ];
  for (let i = 0; i < 10; i++) {
    const a = i / 10 * PI * 2;
    g.push(geo.box(0.07, 0.215, 0.055, { mat: 'brass', bevel: 0,
      at: [Math.sin(a) * 0.375, 1.34, CZ + Math.cos(a) * 0.375], rot: [0, a, 0] }));
  }
  for (let i = 0; i < 3; i++) {
    const a = i / 3 * PI * 2 + 0.5;
    g.push(geo.tube([Math.sin(a) * 0.425, 1.5, CZ + Math.cos(a) * 0.425], [Math.sin(a) * 0.05, 2.0, CZ + Math.cos(a) * 0.05], 0.017, { mat: 'steel', seg: 5 }),
      geo.sphere(0.04, { mat: 'brass', at: [Math.sin(a) * 0.428, 1.5, CZ + Math.cos(a) * 0.428], seg: [6, 4] }));
  }
  return g;
}

function buildLid(geo) {
  const at = [0, 0, CZ];
  const g = [
    geo.lathe([[0.001, 1.505], [0.385, 1.51], [0.375, 1.58], [0.33, 1.67], [0.24, 1.755], [0.12, 1.805], [0.065, 1.84], [0.1, 1.885], [0.085, 1.93], [0.001, 1.965]], { mat: 'brass', at, seg: 20 }),
    geo.torus(0.075, 0.022, { mat: 'brass', axis: 'z', at: [0, 1.985, CZ], seg: 10, tubeSeg: 4 }),
    geo.torus(0.362, 0.018, { mat: 'brass', at: [0, 1.6, CZ], seg: 18, tubeSeg: 3 }),
  ];
  // pierced dome: glowing windows seated in the brass
  const rings = [{ n: 8, r: 0.347, y: 1.645, s: 0.062, tilt: 0.55, o: 0 }, { n: 5, r: 0.235, y: 1.765, s: 0.047, tilt: 0.95, o: 0.5 }];
  for (const ring of rings) {
    for (let i = 0; i < ring.n; i++) {
      const a = (i + ring.o) / ring.n * PI * 2;
      g.push(geo.sphere(ring.s, { mat: 'core', seg: [6, 4], scale: [0.78, 1.15, 0.42], rot: [-ring.tilt, a, 0],
        at: [Math.sin(a) * ring.r, ring.y, CZ + Math.cos(a) * ring.r] }));
    }
  }
  return g;
}

// ---- pose -------------------------------------------------------------------------------------------

const st = { bx: 0, by: 0, bz: 0, mx: 0, my: 0, mz: 0 };

/** p.rot with the YXZ angles of Ry(yaw) * R(axis (nx, 0, nz), angle). */
function rotAxis(p, part, nx, nz, angle, yaw) {
  const c = Math.cos(angle), s = Math.sin(angle), C = 1 - c, cy = Math.cos(yaw), sy = Math.sin(yaw);
  const m11 = c + nx * nx * C, m13 = nx * nz * C, m21 = nz * s, m23 = -nx * s, m31 = nz * nx * C, m33 = c + nz * nz * C;
  const r11 = cy * m11 + sy * m31, r13 = cy * m13 + sy * m33, r31 = -sy * m11 + cy * m31, r33 = -sy * m13 + cy * m33;
  const x = Math.asin(-clamp(m23, -1, 1));
  if (Math.abs(m23) < 0.99999) p.rot(part, x, Math.atan2(r13, r33), Math.atan2(m21, c));
  else p.rot(part, x, Math.atan2(-r31, r11), 0);
}

/** Two-bone IK: hip follows the posed body, the hoof goes to (tx, ty, tz). */
function solveLeg(p, L, tx, ty, tz) {
  const vx0 = L.hip[0] - BODY_PIVOT[0], vy0 = L.hip[1] - BODY_PIVOT[1], vz0 = L.hip[2] - BODY_PIVOT[2];
  let c = Math.cos(st.bz), s = Math.sin(st.bz);
  const vx1 = vx0 * c - vy0 * s, vy1 = vx0 * s + vy0 * c;
  c = Math.cos(st.bx); s = Math.sin(st.bx);
  const vy2 = vy1 * c - vz0 * s, vz2 = vy1 * s + vz0 * c;
  c = Math.cos(st.by); s = Math.sin(st.by);
  const hx = BODY_PIVOT[0] + st.mx + vx1 * c + vz2 * s;
  const hy = BODY_PIVOT[1] + st.my + vy2;
  const hz = BODY_PIVOT[2] + st.mz - vx1 * s + vz2 * c;
  p.move(L.thigh, hx - L.hip[0], hy - L.hip[1], hz - L.hip[2]);
  let dx = tx - hx, dz = tz - hz;
  const r = Math.max(0.05, Math.hypot(dx, dz)), y = ty - hy;
  const d = clamp(Math.hypot(r, y), Math.abs(L.l1 - L.l2) + 0.03, L.l1 + L.l2 - 0.015);
  const beta = Math.atan2(y, r);
  const t1 = beta + Math.acos(clamp((L.l1 * L.l1 + d * d - L.l2 * L.l2) / (2 * L.l1 * d), -1, 1));
  const ex = Math.cos(beta) * d, ey = Math.sin(beta) * d;
  const t2 = Math.atan2(ey - Math.sin(t1) * L.l1, ex - Math.cos(t1) * L.l1);
  let yaw = Math.atan2(dx, dz) - L.a0;
  if (yaw > PI) yaw -= PI * 2; else if (yaw < -PI) yaw += PI * 2;
  const d1 = t1 - L.t1;
  rotAxis(p, L.thigh, L.nx, L.nz, d1, yaw);
  rotAxis(p, L.shin, L.nx, L.nz, t2 - L.t2 - d1, 0);
}

const DUTY = 0.72, STRIDE = 1.45;
/** Seconds between the shells of a salvo and until the stamp lands: shellGapMs and stomp.windupMs of the behavior. */
const SHOT_GAP = 0.55, SLAM = 1.1;
const shellAt = (u, T) => (u.lost('core') ? 0 : Math.min(2, Math.floor(T / SHOT_GAP)));

export default {
  id: 'censer',
  build(kit) {
    const { geo } = kit;
    const parts = [
      { name: 'body', parent: -1, pivot: BODY_PIVOT.slice(), geometry: buildBody(geo), shadow: true },
      { name: 'turret', parent: 0, pivot: [0, 1.7, 0.04], geometry: buildTurret(geo) },
      { name: 'cradle', parent: 1, pivot: TRUNNION.slice(), geometry: buildCradle(geo), shadow: true },
      { name: 'tube', parent: 2, pivot: TRUNNION.slice(), geometry: buildTube(geo), shadow: true },
      { name: 'crane', parent: 0, pivot: [0, 1.74, 0.58], geometry: buildCrane(geo), shadow: false },
      { name: 'chain', parent: 4, pivot: HOOK.slice(), geometry: buildChain(geo), shadow: false },
      { name: 'censer', parent: 5, pivot: [0, 1.95, CZ], geometry: buildBowl(geo), shadow: true },
      { name: 'lid', parent: 6, pivot: [0, 1.51, CZ], geometry: buildLid(geo), shadow: false },
    ];
    for (const L of LEGS) {
      const leg = buildLeg(geo, L), at = parts.length;
      parts.push({ name: L.thigh, parent: -1, pivot: L.hip.slice(), geometry: leg.thigh, shadow: false },
        { name: L.shin, parent: at, pivot: L.knee.slice(), geometry: leg.shin, shadow: true });
    }
    return { parts };
  },

  pose(p, u, t) {
    const A = K.anim, S = A.STATE, g = A.gait(u, STRIDE), k = g.k;
    const ts = t + u.seed * 9, T = u.stateTime;
    const breath = Math.sin(ts * 1.5);
    let bx = 0, by = 0, bz = 0, mx = 0, my = breath * 0.022 * (1 - k), mz = 0;
    let swingX = Math.sin(ts * 1.75) * 0.11 * (1 - k * 0.6), swingZ = Math.sin(ts * 1.32 + 1.3) * 0.09 * (1 - k);
    let bowlX = Math.sin(ts * 1.75 - 0.9) * 0.07, bowlZ = Math.sin(ts * 1.32 + 0.3) * 0.06;
    let lid = 0.012 + 0.012 * Math.sin(ts * 2.3), lidTilt = 0, crane = breath * 0.012, craneZ = 0;
    let turretYaw = clamp(u.aimYaw, -0.6, 0.6) + Math.sin(ts * 0.55) * 0.07 * (u.state === S.IDLE ? 1 : 0);
    let lift = clamp(u.aimPitch * 0.3, -0.18, 0.25) + breath * 0.012;
    let slide = 0, bore = 0.22, eyes = 0.9 + 0.1 * Math.sin(ts * 2.1), coal = 1 + 0.12 * Math.sin(ts * 2.6);
    let spread = 0, tuck = 0, climb = 0, drop = 0, rear = 0;

    // walking: heavy four-beat crawl, the load rolls over the planted legs
    my += (Math.sin(g.ph * 2) * 0.035 - 0.03) * k;
    bz += g.s * 0.035 * k;
    bx += Math.cos(g.ph * 2) * 0.022 * k;
    mx += g.s * 0.045 * k;
    swingX += Math.sin(g.ph * 2 - 1.1) * 0.2 * k;
    swingZ += Math.sin(g.ph - 1.4) * 0.24 * k;
    bowlX += Math.sin(g.ph * 2 - 2.1) * 0.13 * k;
    bowlZ += Math.sin(g.ph - 2.3) * 0.15 * k;
    crane += Math.sin(g.ph * 2 - 0.5) * 0.035 * k;
    craneZ += Math.sin(g.ph - 0.8) * 0.04 * k;
    lift += Math.sin(g.ph * 2 - 0.7) * 0.03 * k;
    lid += Math.max(0, Math.sin(g.ph * 2 - 2.6)) * 0.035 * k;

    // The salvo: the braced pose of the windup with one slam per shell on top. It keeps ringing after the server
    // has moved on to IDLE or MOVE.
    if (u.state === S.ATTACK) u.data.censerShot = t - T;
    const run = u.state === S.ATTACK ? T
      : (u.state === S.IDLE || u.state === S.MOVE) && u.data.censerShot !== undefined ? t - u.data.censerShot : -1;
    if (run >= 0 && run < 4) {
      const since = run - shellAt(u, run) * SHOT_GAP;
      const brace = 1 - A.smooth((run - (u.lost('core') ? 0.3 : 1.35)) / 0.7);
      // tube slams back, hull squats, the censer whips down and swings out
      const snap = A.easeOut(since / 0.07), hit = Math.exp(-since * 5) * snap;
      let osc = -0.5 * Math.exp(-run * 1.5) * Math.cos(run * 6.2);
      if (osc > 0) osc *= 0.6;
      swingX = swingX * (1 - Math.exp(-run * 1.6)) + osc;
      swingZ *= 1 - Math.exp(-run * 2.6);
      bowlX += -0.12 * Math.exp(-run * 2) * Math.cos(run * 6.2);
      crane += -0.1 * brace + 0.09 * hit;
      lid += 0.16 * brace + 0.09 * hit;
      lidTilt = -0.26 * brace - 0.16 * hit;
      coal += 1.5 * brace + 0.9 * hit;
      slide = 0.3 * snap * Math.exp(-Math.max(0, since - 0.07) * 6.5);
      my -= 0.17 * brace + 0.12 * hit; mz += 0.1 * brace + 0.09 * hit;
      bx += 0.085 * brace + 0.07 * hit;
      lift += 0.24 * brace + 0.11 * hit;
      spread = 0.09 * brace;
      bore += 1.9 * brace + 3.5 * hit; eyes += 0.7 * brace + 0.6 * hit;
    }

    switch (u.state) {
      case S.WINDUP: {
        // a small dip forward first, then the crane lifts the censer up and back and holds it there, shaking
        const ant = A.bump(T / 0.28), c = A.smooth((T - 0.18) / 0.9);
        const hold = c * c * Math.min(1, Math.max(0, T - 0.9) * 2);
        swingX = swingX * (1 - c) + 0.2 * ant - 0.5 * c + Math.sin(T * 23) * 0.035 * hold;
        swingZ *= 1 - c;
        bowlX = bowlX * (1 - c) - 0.12 * c;
        bowlZ *= 1 - c;
        crane -= 0.1 * c;
        lid += 0.16 * c; lidTilt = -0.26 * c;
        coal = 1 + 1.5 * c + 0.3 * Math.sin(T * 17) * c;
        my -= 0.17 * c; mz += 0.1 * c; bx += 0.085 * c;
        lift += 0.24 * c; spread = 0.09 * c;
        bore = 0.22 + 1.9 * c; eyes = 1 + 0.7 * c;
        break;
      }
      case S.SPECIAL: {
        // stoking: lid thrown open, the coal pumping, the mortar let down
        const c = A.smooth(T / 0.5), pump = 0.5 + 0.5 * Math.sin(T * 7);
        swingX = Math.sin(T * 4.6) * 0.27 * c; swingZ = Math.cos(T * 4.6) * 0.34 * c;
        bowlX = Math.sin(T * 4.6 - 0.8) * 0.14 * c; bowlZ = Math.cos(T * 4.6 - 0.8) * 0.17 * c;
        lid += (0.2 + 0.07 * pump) * c; lidTilt = -0.5 * c;
        coal = 1 + (1.1 + 1.2 * pump) * c; eyes = 1 + 0.6 * c;
        my -= (0.08 + 0.05 * pump) * c; spread = 0.06 * c; lift -= 0.25 * c;
        break;
      }
      case S.SPECIAL2: {
        // stamp: rears up on the hind legs, hangs there shaking, drops both front hooves at SLAM
        const fall = A.clamp01((T - SLAM + 0.14) / 0.14), up = A.smooth(T / 0.75) * (1 - fall * fall);
        const after = T - SLAM, hit = after >= 0 ? Math.exp(-after * 4.5) : 0;
        rear = up * (1 + 0.04 * Math.sin(T * 19));
        bx += 0.4 * rear - 0.1 * hit; my += 0.2 * rear - 0.22 * hit; mz += 0.16 * rear;
        crane -= 0.3 * up;
        swingX += -0.22 * up + 0.3 * hit * Math.cos(after * 8);
        bowlX += 0.18 * hit * Math.cos(after * 8 - 0.9);
        lift -= 0.25 * up; lid += 0.12 * hit; lidTilt = -0.3 * hit;
        coal = 1 + 0.8 * up + 1.3 * hit; eyes = 1 + 0.9 * up; spread = 0.14 * hit;
        break;
      }
      case S.STAGGER: {
        const b = Math.exp(-T * 2.6), w = Math.sin(T * 11);
        bx += 0.2 * b * Math.cos(T * 7); bz += 0.13 * b * w; my -= 0.2 * b; mz += 0.14 * b;
        swingX += 0.5 * b * Math.sin(T * 6.5) - 0.3 * b; swingZ += 0.6 * b * Math.sin(T * 5.4);
        bowlX += 0.3 * b * Math.sin(T * 6.5 - 1); bowlZ += 0.35 * b * Math.sin(T * 5.4 - 1);
        lid += 0.1 * b; lift -= 0.3 * b; turretYaw += 0.2 * b * w; crane += 0.12 * b * w;
        eyes = 0.45 + 0.55 * (1 - b) + 0.4 * b * Math.sin(T * 40);
        spread = 0.1 * b;
        break;
      }
      case S.JUMP:
        tuck = 0.38; bx += clamp(u.vy * 0.03, -0.18, 0.18);
        swingX -= 0.35; lid += 0.06;
        break;
      case S.CLIMB:
        climb = 1; bx += 0.22; my += 0.05;
        swingX -= 0.25 + 0.12 * Math.sin(ts * 5);
        break;
      case S.DYING: {
        const jolt = A.bump(T / 0.3);
        const fall = A.clamp01((T - 0.22) / 0.62), e = fall * fall;
        const after = Math.max(0, T - 0.84), bounce = Math.abs(Math.sin(after * 9)) * Math.exp(-after * 5) * 0.09;
        drop = e;
        my += 0.12 * jolt - 0.56 * e + bounce;
        bx += 0.1 * jolt + 0.1 * e; bz += 0.19 * e; spread = 0.34 * e;
        lift += 0.2 * jolt - 1.0 * A.smooth((T - 0.45) / 0.75);
        turretYaw += 0.5 * e;
        crane += 0.55 * A.smooth((T - 0.3) / 0.7); craneZ += 0.28 * e;
        const loose = A.smooth((T - 0.35) / 0.65), ring = Math.exp(-Math.max(0, T - 1) * 2.2);
        swingX = swingX * (1 - e) - 0.95 * loose + Math.sin(T * 7) * 0.12 * loose * ring;
        swingZ = swingZ * (1 - e) - 0.5 * loose;
        bowlX = -0.75 * loose; bowlZ = -0.55 * loose;
        lid += 0.34 * loose; lidTilt = -1.25 * loose;
        const fade = 1 - 0.93 * A.smooth((T - 0.3) / 1.5);
        p.glowAll(fade * (T < 1.3 ? 0.75 + 0.25 * Math.sin(T * 37) : 1));
        coal = 1 + 1.2 * jolt; eyes = fade; bore = 0.22 * fade;
        break;
      }
      default: break;
    }

    const flinch = A.flinch(u);
    bx += flinch * 0.045;
    swingX -= flinch * 0.22; swingZ += flinch * 0.14 * Math.sin(ts * 3);
    const kick = A.recoil(u, 7);
    if (u.state !== S.ATTACK) { slide += kick * 0.24; lift += kick * 0.1; my -= kick * 0.1; }

    if (u.lost('barrel')) {
      lift -= 0.7; turretYaw += 0.35; bore = 0;
      p.hide('tube');
    }
    if (u.lost('core')) {
      p.hide('censer');
      swingX += Math.sin(ts * 3.1) * 0.25; swingZ += Math.sin(ts * 2.4) * 0.25;
    }

    // A shot-off leg drops its corner of the hull (right is +X, the front is -Z, +rx lifts the front).
    for (const L of LEGS) {
      if (!u.lost(L.zone)) continue;
      my -= 0.07; bx += L.sz * 0.04; bz -= L.sx * 0.05;
    }

    st.bx = bx; st.by = by; st.bz = bz; st.mx = mx; st.my = my; st.mz = mz;
    p.rot('body', bx, by, bz);
    p.move('body', mx, my, mz);
    p.glow('body', eyes);

    p.rot('turret', 0, turretYaw, 0);
    p.rot('cradle', lift, 0, 0);
    p.move('tube', 0, -slide * SIN_E, slide * COS_E);
    p.glow('tube', bore);

    p.rot('crane', crane, 0, craneZ);
    p.rot('chain', swingX, 0, swingZ);
    p.rot('censer', bowlX, 0, bowlZ);
    p.rot('lid', lidTilt, 0, 0);
    p.move('lid', 0, lid, drop * 0.16);
    p.glow('censer', coal);
    p.glow('lid', coal);

    for (let i = 0; i < 4; i++) {
      const L = LEGS[i];
      let tx = L.foot[0] + L.dx * spread, ty = 0, tz = L.foot[2] + L.dz * spread;
      let phase = g.ph / (PI * 2) + L.off;
      phase -= Math.floor(phase);
      const amp = STRIDE * DUTY * 0.5 * k;
      if (phase < DUTY) tz += (phase / DUTY * 2 - 1) * amp;
      else {
        const q = (phase - DUTY) / (1 - DUTY);
        tz += Math.cos(q * PI) * amp;
        ty += Math.sin(q * PI) ** 0.8 * 0.34 * k;
      }
      if (tuck) { tx -= L.dx * 0.18; tz -= L.dz * 0.18; ty += tuck; }
      if (rear && L.sz < 0) { tx -= L.dx * 0.16 * rear; tz += 0.2 * rear; ty += 0.95 * rear; }
      if (climb) {
        const c = Math.sin(ts * 5 + L.off * PI * 2);
        ty += 0.3 + c * 0.28; tz += -0.12 - Math.cos(ts * 5 + L.off * PI * 2) * 0.18;
      }
      if (drop > 0) tx += L.dx * 0.1 * drop * L.sx;
      solveLeg(p, L, tx, ty, tz);
    }
  },

  // A leg's thigh takes its shin along.
  breaks: { core: ['censer'], barrel: ['tube'], ...Object.fromEntries(LEGS.map(L => [L.zone, [L.thigh]])) },

  // A broken salvo or a burst censer: sparks and smoke from where the coal hangs.
  custom(name, args, ctx) {
    const fx = ctx?.fx, spill = name === 'part' && args[0] === 'core';
    if (!fx || (name !== 'interrupt' && !spill)) return;
    const at = ctx.partPoint('chain', [0, 1.36, CZ]);
    if (!at) return;
    fx.sparks(at[0], at[1], at[2], spill ? 40 : 22, { speed: 7 });
    fx.emit('smoke', at, { count: spill ? 10 : 5, scale: 0.8, speed: 1.4 });
  },

  // Incense smoke from the censer lid, a puff and sparks from the muzzle per shell, dust under the stamp.
  frame(u, dt, ctx) {
    const fx = ctx?.fx;
    if (!fx || u.dist > 150) return;
    const S = K.anim.STATE, d = u.data;
    if (u.state === S.ATTACK && !u.lost('barrel')) {
      const shell = shellAt(u, u.stateTime);
      const m = d.censerState !== S.ATTACK || shell !== d.censerShell ? ctx.partPoint('tube', onBarrel(1.25)) : null;
      if (m) {
        d.censerShell = shell;
        fx.emit('smoke', m, { count: 6, scale: 0.75, speed: 1.5 });
        fx.sparks(m[0], m[1], m[2], 10, { speed: 8 });
      }
    }
    if (u.state !== S.SPECIAL2) d.censerSlam = false;
    else if (!d.censerSlam && u.stateTime >= SLAM) {
      d.censerSlam = true;
      for (const L of LEGS) {
        if (L.sz > 0) continue;
        const at = ctx.partPoint(L.shin, L.foot);
        if (at) fx.emit('dust', at, { count: 7, scale: 0.9, speed: 2.2 });
      }
    }
    d.censerState = u.state;
    if (u.lost('core') || (u.state === S.DYING && u.stateTime > 2.5)) return;
    const hot = u.state === S.WINDUP || u.state === S.ATTACK || u.state === S.DYING;
    d.censerSmoke = (d.censerSmoke ?? u.seed) + dt * (hot ? 11 : 4.5) * (u.dist > 70 ? 0.5 : 1);
    if (d.censerSmoke < 1) return;
    d.censerSmoke %= 1;
    const at = ctx.partPoint('lid', [0, 1.98, CZ]);
    if (at) {
      fx.emit('smoke', at, { count: 1, scale: hot ? 0.55 : 0.4, speed: 0.35, life: 1.15, alpha: 0.7,
        color0: [0.62, 0.59, 0.55], color1: [0.78, 0.76, 0.73] });
    }
  },
};
