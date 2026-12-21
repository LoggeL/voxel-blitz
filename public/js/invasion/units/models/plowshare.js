// PLOWSHARE: Iron Choir siege ram. A low tracked casemate behind a concave plough blade with bone ribs
// and brass teeth; the rear radiator behind two louvred doors is the weak point (they swing open in STAGGER).
// Parts that break off by their zone id: trackL, trackR (with their cleats and wheels), blade, eye.
import { kit as K } from '../kit.js';

const TAU = Math.PI * 2;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

// Running gear, shared by build() and pose().
const LINK = 0.3;
const END_F = -1.72, END_R = 1.88, END_Y = 0.64, R_OUT = 0.62, R_IN = 0.5;
const AXLES = [
  { name: 'axle0', z: END_F, y: END_Y, r: 0.45, sprocket: true },
  { name: 'axle1', z: -0.5, y: 0.58, r: 0.44 },
  { name: 'axle2', z: 0.68, y: 0.58, r: 0.44 },
  { name: 'axle3', z: END_R, y: END_Y, r: 0.45, sprocket: true },
];
// Each side is its own part tree (belt, two cleat runs, four wheels) so a shot-off track takes all of it along.
const TRACK_PARTS = 3 + AXLES.length;
const SIDES = ['L', 'R'].map(side => ({ side, top: `treadTop${side}`, bot: `treadBot${side}`, axles: AXLES.map(ax => `${ax.name}${side}`) }));

/**
 * Closed skin through a list of rings (each the same number of [x, y, z] points). Repeat a point for a hard
 * edge. caps: 'fan' (convex rings), 'strip' (crescent rings: n/2 front points, then n/2 back points reversed).
 */
function loft(kit, rings, mat, o = {}) {
  const { THREE } = kit;
  const n = rings[0].length, m = rings.length, pos = [], idx = [];
  for (const ring of rings) for (const q of ring) pos.push(q[0], q[1], q[2]);
  const spans = o.loop ? m : m - 1;
  for (let i = 0; i < spans; i++) {
    const a = i * n, b = ((i + 1) % m) * n;
    for (let j = 0; j < n; j++) {
      const j2 = (j + 1) % n;
      idx.push(a + j, b + j, b + j2, a + j, b + j2, a + j2);
    }
  }
  if (!o.loop) {
    for (const [r, last] of [[0, false], [m - 1, true]]) {
      const ring = rings[r], base = pos.length / 3;
      let cx = 0, cy = 0, cz = 0;
      for (const q of ring) { cx += q[0]; cy += q[1]; cz += q[2]; pos.push(q[0], q[1], q[2]); }
      const tri = (x, y, z) => (last ? idx.push(base + x, base + z, base + y) : idx.push(base + x, base + y, base + z));
      if (o.caps === 'strip') {
        for (let j = 0, h = n / 2; j < h - 1; j++) { tri(j, j + 1, n - 1 - j); tri(j + 1, n - 2 - j, n - 1 - j); }
      } else {
        pos.push(cx / n, cy / n, cz / n);
        for (let j = 0; j < n; j++) tri(n, j, (j + 1) % n);
      }
    }
  }
  let volume = 0;
  for (let k = 0; k < idx.length; k += 3) {
    const a = idx[k] * 3, b = idx[k + 1] * 3, c = idx[k + 2] * 3;
    volume += pos[a] * (pos[b + 1] * pos[c + 2] - pos[b + 2] * pos[c + 1])
      - pos[a + 1] * (pos[b] * pos[c + 2] - pos[b + 2] * pos[c])
      + pos[a + 2] * (pos[b] * pos[c + 1] - pos[b + 1] * pos[c]);
  }
  if (volume < 0) for (let k = 0; k < idx.length; k += 3) { const t = idx[k + 1]; idx[k + 1] = idx[k + 2]; idx[k + 2] = t; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.userData.mat = mat;
  const out = kit.merge([g]);
  if (o.tint) { const c = out.getAttribute('color').array; for (let i = 0; i < c.length; i++) c[i] *= o.tint; }
  return out;
}
const hard = points => points.flatMap(q => [q, q]);

// ---- blade surface: u -1..1 across, v 0..1 up; concave in section, wings swept back ---------------
function bladeP(u, v) {
  const top = 2.36 - 0.27 * u * u, w = 1 - v;
  return [u * 2.13, 0.08 + v * (top - 0.08), w * w * -3.2 + 2 * v * w * -2.46 + v * v * -3.05 + 0.34 * u * u];
}
function bladeAt(u, v, off) {
  const p = bladeP(u, v), e = 1e-3;
  const a = bladeP(u + e, v), b = bladeP(u - e, v), c = bladeP(u, v + e), d = bladeP(u, v - e);
  const ux = a[0] - b[0], uy = a[1] - b[1], uz = a[2] - b[2];
  const vx = c[0] - d[0], vy = c[1] - d[1], vz = c[2] - d[2];
  const nx = vy * uz - vz * uy, ny = vz * ux - vx * uz, nz = vx * uy - vy * ux;
  const l = (Math.hypot(nx, ny, nz) || 1) / off;
  return off ? [p[0] + nx / l, p[1] + ny / l, p[2] + nz / l] : p;
}

function buildBlade(kit) {
  const { geo } = kit, out = [];
  // Gunmetal mouldboard.
  const shell = [];
  for (let i = 0; i <= 14; i++) {
    const u = i / 7 - 1, ring = [];
    for (let j = 0; j <= 9; j++) ring.push(bladeAt(u, j / 9, 0));
    for (let j = 9; j >= 0; j--) ring.push(bladeAt(u, j / 9, -0.14));
    shell.push(ring);
  }
  out.push(loft(kit, shell, 'steel', { caps: 'strip', tint: 0.8 }));
  // Bone ribs running down the face into the teeth.
  for (const u0 of [-0.84, -0.45, 0.45, 0.84]) {
    const rings = [];
    for (const v of [0.02, 0.14, 0.28, 0.44, 0.6, 0.76, 0.89, 0.98]) {
      const hw = 0.082 * (1 - 0.38 * v), h = 0.15 * (1 - 0.42 * v);
      rings.push(hard([bladeAt(u0 - hw, v, -0.02), bladeAt(u0 - hw * 0.5, v, h), bladeAt(u0 + hw * 0.5, v, h), bladeAt(u0 + hw, v, -0.02)]));
    }
    out.push(loft(kit, rings, 'ceramic'));
  }
  // Brass cutting edge and teeth.
  const edge = [];
  for (let i = 0; i <= 8; i++) {
    const u = (i / 4 - 1) * 0.97;
    edge.push(hard([bladeAt(u, 0, 0.055), bladeAt(u, 0.085, 0.065), bladeAt(u, 0.085, -0.04), bladeAt(u, 0, -0.11)]));
  }
  out.push(loft(kit, edge, 'brass', { tint: 0.95 }));
  for (let i = 0; i < 9; i++) {
    const b = bladeAt((i / 4 - 1) * 0.9, 0.02, 0.04), L = 0.25, dy = -0.3, dz = -0.954;
    out.push(geo.cone(0.105, L, { seg: 4, scale: [1.15, 1, 0.75], rot: [Math.atan2(dz, dy), 0, 0], at: [b[0], b[1] + dy * L * 0.42, b[2] + dz * L * 0.42] }));
  }
  // Rolled bone lip along the top.
  const lip = [];
  for (let i = 0; i <= 12; i++) {
    const c = bladeAt(i / 6 - 1, 1, -0.05), ring = [];
    for (let j = 0; j < 8; j++) { const a = j / 8 * TAU; ring.push([c[0], c[1] + Math.cos(a) * 0.125, c[2] + Math.sin(a) * 0.15]); }
    lip.push(ring);
  }
  out.push(loft(kit, lip, 'ceramic'));
  // Bone cheeks closing both wing ends.
  for (const s of [-1, 1]) {
    const rings = [];
    for (const v of [-0.01, 0.16, 0.34, 0.52, 0.7, 0.87, 1.03]) {
      const f = bladeAt(s, v, 0.13), b = bladeAt(s, v, -0.22);
      rings.push(hard([[s * 2.07, f[1], f[2]], [s * 2.215, f[1], f[2]], [s * 2.215, b[1], b[2]], [s * 2.07, b[1], b[2]]]));
    }
    out.push(loft(kit, rings, 'ceramic'));
    const lamp = bladeAt(s * 0.66, 0.83, 0.07);
    out.push(geo.cyl(0.15, 0.1, { mat: 'brass', axis: 'z', seg: 10, at: [lamp[0], lamp[1], lamp[2] + 0.02] }),
      geo.sphere(0.11, { mat: 'amber', seg: [8, 5], scale: [1, 1, 0.6], at: [lamp[0], lamp[1], lamp[2] - 0.04] }));
  }
  for (const [u, v] of [[-0.65, 0.3], [-0.26, 0.3], [0.26, 0.3], [0.65, 0.3], [-0.29, 0.88], [0.29, 0.88]]) {
    out.push(geo.cone(0.065, 0.09, { seg: 5, rot: [-Math.PI / 2, 0, 0], at: bladeAt(u, v, 0.035) }));
  }
  // Gothic shield with the cross.
  out.push(geo.arch(0.8, 1.12, 0.14, { bevel: 0, rot: [-0.09, 0, 0], at: [0, 0.98, -2.885] }),
    geo.box(0.12, 0.66, 0.06, { mat: 'brass', bevel: 0, rot: [-0.09, 0, 0], at: [0, 1.5, -3.0] }),
    geo.box(0.44, 0.12, 0.06, { mat: 'brass', bevel: 0, rot: [-0.09, 0, 0], at: [0, 1.64, -3.015] }));
  // Stiffeners on the back of the mouldboard.
  out.push(geo.box(3.7, 0.2, 0.2, { mat: 'dark', bevel: 0, at: [0, 0.92, -2.5] }),
    geo.box(3.4, 0.16, 0.18, { mat: 'dark', bevel: 0, at: [0, 1.6, -2.54] }));
  return out;
}

function buildArms(kit) {
  const { geo } = kit, out = [geo.cyl(0.1, 3.5, { mat: 'steel', axis: 'x', seg: 8, at: [0, 0.98, -2.34] })];
  for (const s of [-1, 1]) {
    out.push(geo.box(0.17, 0.28, 2.12, { mat: 'steel', bevel: 0.05, at: [s * 1.78, 0.84, -1.33] }),
      geo.box(0.23, 0.12, 1.42, { bevel: 0.04, at: [s * 1.78, 1.02, -1.4] }),
      geo.cyl(0.24, 0.25, { mat: 'brass', axis: 'x', seg: 12, at: [s * 1.77, 0.86, -0.3] }),
      geo.cyl(0.12, 0.32, { mat: 'dark', axis: 'x', seg: 8, at: [s * 1.77, 0.86, -0.3] }),
      geo.cyl(0.14, 0.27, { mat: 'brass', axis: 'x', seg: 10, at: [s * 1.78, 0.82, -2.33] }),
      geo.tube([s * 0.92, 1.9, -2.02], [s * 0.92, 1.6, -2.62], 0.068, { mat: 'brass', seg: 6 }));
  }
  return out;
}

function buildHull(kit) {
  const { geo } = kit, out = [];
  out.push(geo.box(2.08, 0.98, 4.45, { mat: 'steel', bevel: 0.16, at: [0, 0.88, 0.2] }));
  // Casemate: rounded shoulders, raked glacis, tucked stern.
  const section = (z, W, T, ys, yt) => {
    const yb = 1.28, pts = [[-W, yb], [-W, yb], [-W, ys]];
    for (let i = 1; i < 4; i++) { const s = i / 4, w = 1 - s; pts.push([-(w * w * W + 2 * s * w * W + s * s * T), w * w * ys + (1 - w * w) * yt]); }
    pts.push([-T, yt], [T, yt]);
    for (let i = 1; i < 4; i++) { const s = i / 4, w = 1 - s; pts.push([w * w * T + 2 * s * w * W + s * s * W, (1 - s * s) * yt + s * s * ys]); }
    pts.push([W, ys], [W, yb], [W, yb]);
    return pts.map(([x, y]) => [x, y, z]);
  };
  out.push(loft(kit, [section(-2.0, 1.12, 0.78, 1.6, 1.94), section(-1.32, 1.38, 0.92, 2.08, 2.6), section(-0.85, 1.46, 1.0, 2.22, 2.76),
    section(1.95, 1.46, 1.0, 2.22, 2.76), section(2.4, 1.38, 0.96, 2.18, 2.68), section(2.6, 1.2, 0.88, 2.1, 2.54)], 'ceramic'));
  // Fenders: three overlapping plates a side, hooked over both sprockets.
  const fenderY = z => (z < -1.75 ? 1.34 - 0.42 * ((-1.75 - z) / 0.55) ** 2 : z > 1.95 ? 1.34 - 0.38 * ((z - 1.95) / 0.55) ** 2 : 1.34);
  for (const s of [-1, 1]) {
    for (const [z0, z1, lift] of [[-2.3, -0.76, 0], [-0.82, 0.82, 0.055], [0.76, 2.5, 0]]) {
      const rings = [];
      const n = lift ? 1 : 5;
      for (let i = 0; i <= n; i++) {
        const z = z0 + (z1 - z0) * i / n, y = fenderY(z) + lift;
        rings.push(hard([[s * 1.0, y + 0.11, z], [s * 1.6, y + 0.11, z], [s * 1.75, y - 0.01, z], [s * 1.75, y - 0.15, z], [s * 1.67, y - 0.15, z], [s * 1.0, y, z]]));
      }
      out.push(loft(kit, rings, lift ? 'shade' : 'ceramic'));
    }
    // Lancet windows between gothic buttresses.
    for (const z of [-0.5, 0.36, 1.22]) {
      const rot = [0, s * Math.PI / 2, 0];
      out.push(geo.arch(0.52, 0.88, 0.1, { mat: 'brass', bevel: 0, rot, at: [s * 1.47, 1.46, z] }),
        geo.arch(0.37, 0.73, 0.1, { mat: 'amber', bevel: 0, rot, at: [s * 1.505, 1.53, z] }),
        geo.box(0.04, 0.05, 0.36, { mat: 'dark', bevel: 0, at: [s * 1.555, 1.83, z] }));
    }
    for (const z of [-0.93, -0.07, 0.79, 1.65]) {
      out.push(geo.box(0.16, 0.92, 0.17, { mat: 'shade', bevel: 0, at: [s * 1.5, 1.84, z] }),
        geo.cone(0.12, 0.3, { seg: 4, rot: [0, Math.PI / 4, 0], at: [s * 1.5, 2.45, z] }));
    }
    // Hydraulic barrels for the blade, stern lamps.
    out.push(geo.tube([s * 0.92, 2.14, -1.5], [s * 0.92, 1.82, -2.2], 0.125, { mat: 'steel', seg: 8 }),
      geo.cyl(0.16, 0.09, { mat: 'brass', axis: 'x', seg: 8, at: [s * 0.92, 2.13, -1.52] }),
      geo.slit(0.09, 0.32, { d: 0.08, at: [s * 1.15, 1.72, 2.61] }));
    // Slanted sensor slits in the glacis.
    out.push(geo.slit(0.42, 0.075, { d: 0.1, rot: [-0.77, 0, s * 0.14], at: [s * 0.5, 2.43, -1.56] }));
  }
  // Glacis plate and layered roof shingles.
  out.push(geo.box(1.72, 0.1, 0.94, { mat: 'shade', bevel: 0.04, rot: [-0.77, 0, 0], at: [0, 2.31, -1.66] }));
  for (const [z, len, mat] of [[0.08, 0.92, 'ceramic'], [0.86, 0.9, 'shade'], [1.82, 1.14, 'ceramic']]) {
    out.push(geo.box(1.92, 0.12, len, { mat, bevel: 0.05, rot: [-0.05, 0, 0], at: [0, 2.79, z] }));
  }
  for (const s of [-1, 1]) {
    out.push(geo.box(0.07, 0.07, 2.3, { mat: 'brass', bevel: 0, at: [s * 0.82, 2.87, 0.6] }),
      geo.box(0.06, 0.07, 2.75, { mat: 'brass', bevel: 0, at: [s * 1.455, 2.35, 0.55] }),
      geo.box(0.05, 0.05, 2.7, { mat: 'dark', bevel: 0, rot: [0, 0, s * 0.82], at: [s * 1.305, 2.57, 0.55] }));
  }
  // Organ exhaust on the rear roof.
  out.push(geo.box(1.4, 0.2, 0.44, { bevel: 0.07, at: [0, 2.88, 1.88] }));
  [0.28, 0.35, 0.43, 0.35, 0.28].forEach((h, i) => {
    const x = (i - 2) * 0.26;
    out.push(geo.cyl(0.105, h, { mat: 'brass', seg: 9, at: [x, 2.86 + h / 2, 1.88] }),
      geo.cyl(0.075, 0.03, { mat: 'dark', seg: 7, at: [x, 2.87 + h, 1.88] }));
  });
  // Radiator housing.
  out.push(geo.box(1.9, 1.3, 0.08, { mat: 'dark', bevel: 0, at: [0, 1.8, 2.59] }),
    geo.box(2.1, 0.13, 0.34, { mat: 'steel', bevel: 0.04, at: [0, 2.465, 2.7] }),
    geo.box(2.1, 0.13, 0.34, { mat: 'steel', bevel: 0.04, at: [0, 1.135, 2.7] }),
    geo.box(0.13, 1.44, 0.34, { mat: 'steel', bevel: 0, at: [-0.985, 1.8, 2.7] }),
    geo.box(0.13, 1.44, 0.34, { mat: 'steel', bevel: 0, at: [0.985, 1.8, 2.7] }),
    geo.box(1.5, 0.3, 0.26, { bevel: 0.1, at: [0, 0.86, 2.55] }));
  return out;
}

function buildEye(kit) {
  const { geo } = kit, z = -0.74, arc = 1.9;
  const out = [
    geo.cyl(0.53, 0.14, { mat: 'brass', seg: 16, at: [0, 2.8, z] }),
    geo.lathe([[0.47, 0], [0.49, 0.1], [0.45, 0.22], [0.34, 0.32], [0.17, 0.385], [0.001, 0.4]], { mat: 'core', seg: 16, at: [0, 2.84, z] }),
    geo.torus(0.485, 0.05, { mat: 'amber', arc, seg: 12, tubeSeg: 4, rot: [0, arc / 2 + Math.PI / 2, 0], at: [0, 2.965, z] }),
    geo.slit(0.08, 0.3, { d: 0.09, rot: [0.2, 0, 0], at: [0, 2.99, z - 0.465] }),
    geo.box(0.06, 0.28, 0.06, { mat: 'brass', bevel: 0, at: [0, 3.29, z + 0.06] }),
    geo.box(0.21, 0.06, 0.06, { mat: 'brass', bevel: 0, at: [0, 3.34, z + 0.06] }),
  ];
  for (const s of [-1, 1]) out.push(geo.cyl(0.15, 0.1, { mat: 'brass', axis: 'x', seg: 10, at: [s * 0.49, 2.97, z + 0.06] }));
  return out;
}

/** One side's track: the belt, the plates round the sprockets and the roller beam. */
function buildTrack(kit, s) {
  const { geo } = kit, out = [];
  const path = []; // [z, y, angle of the outward normal]
  path.push([END_F, END_Y, -Math.PI / 2]);
  for (let i = 0; i <= 8; i++) path.push([END_R, END_Y, -Math.PI / 2 + i / 8 * Math.PI]);
  for (let i = 0; i <= 8; i++) path.push([END_F, END_Y, Math.PI / 2 + i / 8 * Math.PI]);
  path.pop();
  const rings = path.map(([cz, cy, a]) => {
    const c = Math.cos(a), n = Math.sin(a);
    return hard([[s * 1.06, cy + n * R_OUT, cz + c * R_OUT], [s * 1.68, cy + n * R_OUT, cz + c * R_OUT],
      [s * 1.68, cy + n * R_IN, cz + c * R_IN], [s * 1.06, cy + n * R_IN, cz + c * R_IN]]);
  });
  out.push(loft(kit, rings, 'dark', { loop: true }));
  for (const [cz, dir] of [[END_F, -1], [END_R, 1]]) {
    for (let i = 1; i < 7; i++) {
      const a = -Math.PI / 2 + i / 7 * Math.PI, c = Math.cos(a) * dir, n = Math.sin(a), r = R_OUT + 0.025;
      out.push(geo.box(0.66, 0.075, 0.12, { mat: 'steel', bevel: 0, rot: [Math.atan2(c, n), 0, 0], at: [s * 1.37, END_Y + n * r, cz + c * r] }));
    }
  }
  out.push(geo.box(0.24, 0.6, 3.3, { mat: 'steel', bevel: 0.1, at: [s * 1.18, 0.68, 0.08] }),
    geo.box(0.12, 0.13, 2.9, { mat: 'brass', bevel: 0, at: [s * 1.36, 1.06, 0.08] }));
  return out;
}

function buildCleats(kit, y, s) {
  const { geo } = kit, out = [];
  for (let z = END_F + 0.12; z < END_R - 0.05; z += LINK) out.push(geo.box(0.66, 0.075, 0.13, { mat: 'steel', bevel: 0, at: [s * 1.37, y, z] }));
  return out;
}

function buildAxle(kit, ax, s) {
  const { geo } = kit, out = [], { z, y, r } = ax;
  out.push(geo.lathe([[0, -0.17], [r - 0.07, -0.17], [r, -0.1], [r, 0.1], [r - 0.07, 0.17], [0, 0.17]], { mat: 'dark', seg: 12, rot: [0, 0, Math.PI / 2], at: [s * 1.4, y, z] }),
    geo.cyl(r * 0.76, 0.05, { mat: ax.sprocket ? 'brass' : 'steel', axis: 'x', seg: 12, at: [s * 1.585, y, z] }),
    geo.cyl(r * 0.36, 0.12, { mat: ax.sprocket ? 'ceramic' : 'brass', axis: 'x', seg: 8, at: [s * 1.6, y, z] }));
  for (let i = 0; i < 4; i++) {
    const a = i / 4 * TAU;
    out.push(geo.box(0.07, 0.1, r * 0.4, { mat: ax.sprocket ? 'dark' : 'ceramic', bevel: 0, rot: [a, 0, 0],
      at: [s * 1.615, y - Math.sin(a) * r * 0.55, z + Math.cos(a) * r * 0.55] }));
  }
  return out;
}

/** One side's running gear as parts: the belt, its two cleat runs and four wheels hang off `trackX`, so they break off with it. */
function trackParts(kit, side, s, parent) {
  const base = parent;
  return [
    { name: `track${side}`, parent: -1, pivot: [s * 1.37, 0.6, 0], geometry: buildTrack(kit, s), shadow: true },
    { name: `treadTop${side}`, parent: base, pivot: [0, END_Y + R_OUT, 0], geometry: buildCleats(kit, END_Y + R_OUT + 0.025, s), shadow: false },
    { name: `treadBot${side}`, parent: base, pivot: [0, 0.03, 0], geometry: buildCleats(kit, 0.034, s), shadow: false },
    ...AXLES.map(ax => ({ name: `${ax.name}${side}`, parent: base, pivot: [0, ax.y, ax.z], geometry: buildAxle(kit, ax, s), shadow: false })),
  ];
}

function buildFlap(kit) {
  const { geo } = kit, z = 2.91, out = [];
  for (let i = 0; i < 6; i++) out.push(geo.box(0.84, 0.125, 0.055, { bevel: 0, rot: [0.38, 0, 0], at: [-0.47, 1.305 + i * 0.198, z] }));
  out.push(geo.box(0.085, 1.26, 0.08, { bevel: 0, at: [-0.885, 1.8, z] }),
    geo.box(0.075, 1.26, 0.08, { bevel: 0, at: [-0.05, 1.8, z] }),
    geo.box(0.9, 0.075, 0.08, { bevel: 0, at: [-0.46, 2.395, z] }),
    geo.box(0.9, 0.075, 0.08, { bevel: 0, at: [-0.46, 1.205, z] }),
    geo.box(0.05, 0.3, 0.05, { mat: 'brass', bevel: 0, at: [-0.14, 1.8, z + 0.055] }));
  for (const y of [1.42, 2.18]) out.push(geo.cyl(0.062, 0.24, { mat: 'brass', seg: 8, at: [-0.95, y, z - 0.01] }));
  return out;
}

function buildCore(kit) {
  const { geo } = kit, out = [
    geo.box(1.78, 1.16, 0.1, { mat: 'core', bevel: 0, at: [0, 1.8, 2.675] }),
    geo.sphere(0.44, { mat: 'core', seg: [16, 8], scale: [1, 1, 0.34], at: [0, 1.8, 2.72] }),
    geo.torus(0.46, 0.04, { axis: 'z', seg: 16, tubeSeg: 4, at: [0, 1.8, 2.79] }),
  ];
  for (let i = 0; i < 8; i++) out.push(geo.box(0.035, 1.18, 0.09, { mat: 'steel', bevel: 0, at: [(i - 3.5) * 0.21, 1.8, 2.775] }));
  return out;
}

function buildBanners(kit) {
  const { geo } = kit, out = [];
  for (const s of [-1, 1]) {
    const x = s * 1.3, z = 2.7;
    out.push(geo.cyl(0.035, 0.52, { mat: 'brass', axis: 'x', seg: 6, at: [x, 2.52, z] }),
      geo.box(0.4, 0.66, 0.03, { mat: 'cloth', bevel: 0, at: [x, 2.19, z] }),
      geo.cone(0.2, 0.26, { mat: 'cloth', seg: 4, scale: [1, 1, 0.075], rot: [Math.PI, 0, 0], at: [x, 1.73, z] }),
      geo.box(0.065, 0.42, 0.045, { mat: 'brass', bevel: 0, at: [x, 2.17, z] }),
      geo.box(0.26, 0.065, 0.045, { mat: 'brass', bevel: 0, at: [x, 2.27, z] }));
  }
  return out;
}

function buildFlames(kit) {
  return [-0.26, 0, 0.26].map(x => kit.geo.cone(0.092, 0.62, { mat: 'flame', seg: 6, at: [x, (x ? 3.21 : 3.29) + 0.11, 1.88] }));
}

export default {
  id: 'plowshare',
  // The casemate rides on its springs, the tracks stay flat.
  motion: { sway: ['hull'], lean: 1.6, fall: null, free: ['L', 'R'].flatMap(s => ['treadTop', 'treadBot', 'axle0', 'axle1', 'axle2', 'axle3'].map(name => name + s)) },
  build(kit) {
    const flap = kit.merge(buildFlap(kit));
    const hull = 2 * TRACK_PARTS;
    const parts = [
      ...trackParts(kit, 'L', -1, 0),
      ...trackParts(kit, 'R', 1, TRACK_PARTS),
      { name: 'hull', parent: -1, pivot: [0, 1.0, 0.3], geometry: buildHull(kit), shadow: true },
      { name: 'eye', parent: hull, pivot: [0, 2.8, -0.74], geometry: buildEye(kit), shadow: false },
      { name: 'arms', parent: hull, pivot: [0, 0.86, -0.3], geometry: buildArms(kit), shadow: false },
      { name: 'blade', parent: hull + 2, pivot: [0, 0.1, -3.1], geometry: buildBlade(kit), shadow: true },
      { name: 'flapL', parent: hull, pivot: [-0.95, 1.8, 2.9], geometry: flap, shadow: false },
      { name: 'flapR', parent: hull, pivot: [0.95, 1.8, 2.9], geometry: kit.mirror(flap), shadow: false },
      { name: 'core', parent: hull, pivot: [0, 1.8, 2.7], geometry: buildCore(kit), shadow: false },
      { name: 'flames', parent: hull, pivot: [0, 3.2, 1.88], geometry: buildFlames(kit), shadow: false },
      { name: 'banner', parent: hull, pivot: [0, 2.52, 2.7], geometry: buildBanners(kit), shadow: false },
    ];
    return { parts };
  },

  pose(p, u, t) {
    const A = K.anim, S = A.STATE, st = u.state, T = u.stateTime, d = u.data, ph = u.seed * TAU;
    const k = Math.min(1, u.speed / Math.max(0.5, u.def.speed)), w = u.walk;
    let roll = w;
    let px = 0, py = 0, pz = 0, rx = 0, rz = 0;
    let arm = 0.085, blade = 0, bladeY = 0, flap = 0, flapK = 1, flame = 0.4;
    let core = 1, eyeG = 1, hullG = 1, banner = Math.sin(t * 2.1 + ph) * 0.045;
    let eyeYaw = clamp(u.aimYaw, -1.25, 1.25), eyePitch = clamp(u.aimPitch, -0.2, 0.5), eyeX = 0, eyeY = 0, eyeZ = 0, eyeRoll = 0;

    // Engine idle: the whole casemate trembles on its springs.
    py += Math.sin(t * 23 + ph) * 0.005 + Math.sin(t * 1.6 + ph) * 0.012;
    rz += Math.sin(t * 17 + ph) * 0.003;

    switch (st) {
      case S.WINDUP: {
        // The charge rev, 2 s: rocks back onto the rear bogies, blade into the dirt, shaking harder until it lets go.
        const q = A.smooth(T / 0.75), a = 0.012 + 0.02 * q + 0.03 * A.smooth((T - 0.9) / 1.0);
        rx += 0.072 * q + Math.sin(t * 53) * a * 0.3; pz += 0.2 * q; py += -0.05 * q + Math.sin(t * 61 + 1) * a * 0.6;
        px += Math.sin(t * 47 + ph) * a * 0.75; rz += Math.sin(t * 39 + 2) * a * 0.55;
        arm = 0.085 * (1 - q) - 0.064 * q;
        roll += 1.4 * Math.min(T, 2.5) ** 2;
        flame = 0.5 + 0.8 * q + Math.sin(t * 33) * 0.1 * q;
        flap = 0.13 * q * (0.6 + 0.4 * Math.sin(t * 31));
        core = 1 + 0.8 * q; eyeG = 1 + 1.1 * q; hullG = 1 + 0.8 * q;
        eyePitch -= 0.12 * q; banner += Math.sin(t * 41) * 0.06 * q;
        break;
      }
      case S.ATTACK: {
        // Release: lunges out of the squat into a nose-low charge, pounding over the ground.
        const e = 1 - Math.exp(-T * 5), b = Math.sin(w * 1.9 + ph);
        rx += 0.072 * (1 - e) + (-0.04 + b * 0.022) * e; pz += 0.2 * (1 - e) - 0.14 * e;
        py += (Math.abs(Math.sin(w * 2.3)) * 0.07 - 0.02) * e - 0.05 * (1 - e);
        rz += Math.sin(w * 1.15 + ph * 2) * 0.022 * e; px += Math.sin(t * 43) * 0.012;
        arm = -0.064 * (1 - e) + (0.05 - b * 0.02) * e;
        roll += 2.2 * T;
        flame = 1.3 + 0.12 * Math.sin(t * 29);
        flap = 0.17 + 0.07 * Math.sin(t * 19 + ph);
        core = 1.7; eyeG = 2.1; hullG = 1.7;
        eyeYaw *= 0.5; eyePitch = -0.1;
        banner = (-0.95 + Math.sin(t * 14 + ph) * 0.2) * e;
        break;
      }
      case S.SPECIAL: {
        // Heave: the blade sinks into the dirt and the hull draws back (the tell), then rips up as the blow lands at 0.9 s.
        const dig = A.smooth(T / 0.6) * (1 - A.smooth((T - 0.78) / 0.14));
        const toss = A.smooth((T - 0.78) / 0.17) * (1 - A.smooth((T - 1.2) / 0.6));
        rx += 0.055 * dig + 0.11 * toss; pz += 0.26 * dig - 0.32 * toss; py += -0.06 * dig + 0.07 * toss;
        px += Math.sin(t * 49) * 0.022 * dig;
        arm = 0.085 - 0.15 * dig + 0.4 * toss;
        roll += -1.1 * dig + 1.6 * toss;
        flame = 0.5 + 0.6 * dig + 0.8 * toss; core = 1.2 + 0.6 * toss; eyeG = hullG = 1 + 1.2 * dig + 0.8 * toss;
        banner += -0.4 * toss;
        break;
      }
      case S.SPECIAL2: {
        // Heat dump: doors half open, the hull rocking against its brakes.
        const q = A.smooth(T / 0.5);
        flap = (1.05 + Math.sin(t * 9) * 0.07) * q;
        core = 1 + (1.2 + 0.35 * Math.sin(t * 7)) * q; flame = 0.9 + 0.3 * Math.sin(t * 11);
        rz += Math.sin(t * 6 + ph) * 0.026 * q; py -= 0.03 * q;
        arm = 0.06;
        break;
      }
      case S.STAGGER: {
        // Stunned: the doors bang open on the radiator, the blade slumps, engine sputters.
        const jolt = Math.exp(-T * 2.6);
        flap = 1.92 * (1 - Math.exp(-T * 6) * Math.cos(T * 10));
        rx += -0.07 * jolt * Math.cos(T * 11) - 0.018 * (1 - jolt);
        rz += 0.05 * jolt * Math.sin(T * 9);
        py -= 0.09 * (1 - jolt); pz += 0.1 * jolt * Math.sin(Math.min(T, 1) * 8);
        arm = 0.042 + 0.06 * jolt * Math.abs(Math.sin(T * 8));
        flame = Math.sin(t * 7 + ph) > 0.75 ? 0.55 : 0.05;
        core = 2.0 + 0.75 * Math.sin(t * 6 + ph);
        eyeG = Math.sin(t * 23) + Math.sin(t * 37 + 1) > 0.35 ? 0.9 : 0.12;
        hullG = 0.4 + (Math.sin(t * 13 + ph) > 0.2 ? 0.45 : 0);
        eyePitch = -0.2; eyeYaw = Math.sin(t * 1.9 + ph) * 0.4;
        banner = 0.1 * jolt * Math.sin(T * 9);
        break;
      }
      case S.JUMP:
        rx += 0.12; arm = 0.24; flame = 1.1; roll += t * 1.5;
        break;
      case S.CLIMB:
        rx += 0.27; py += 0.26; arm = 0.26; flame = 1.0; roll += t * 2;
        px += Math.sin(t * 37) * 0.012; banner += 0.2;
        break;
      case S.DYING: {
        // Convulse, blow the doors, drop onto one side; the mouldboard tears off its pins and slams face down.
        const side = A.fallSide(u), shake = Math.exp(-T * 3);
        const fall = A.clamp01((T - 0.25) / 0.7), e = fall * fall + A.bump((T - 0.95) / 0.45) * -0.07;
        px += Math.sin(T * 50) * 0.04 * shake;
        rz += Math.sin(T * 41) * 0.05 * shake + side * 0.13 * e;
        rx += -0.07 * e; py -= 0.32 * e;
        arm = 0.085 + 0.16 * e;
        const tip = A.clamp01((T - 0.5) / 0.75);
        blade = -1.52 * tip * tip + A.bump((T - 1.25) / 0.4) * 0.11;
        bladeY = 0.1 * e + 0.14 * tip;
        flap = 2.0 * A.easeOut((T - 0.12) / 0.4); flapK = 0.66;
        const pop = A.clamp01((T - 0.35) / 1.0);
        eyeX = side * 2.55 * pop; eyeY = 4 * pop - 6.25 * pop * pop; eyeZ = 0.3 * pop;
        eyeRoll = -side * 2.2 * pop; eyePitch = 0.5 * pop; eyeYaw *= 1 - pop;
        core = T < 0.6 ? 1 + 2.6 * A.bump(T / 0.6) : 0.25;
        flame = T < 0.35 ? 1.4 : 0;
        banner = 0.3 * e;
        eyeG = hullG = T < 0.8 ? (Math.sin(T * 39) > -0.2 ? 1.6 : 0.15) : 0.12;
        p.glowAll(1 - 0.75 * A.smooth((T - 0.5) / 1.0));
        break;
      }
      default: {
        // IDLE and MOVE blend on speed: suspension pitch and roll, the heavy blade lagging behind.
        const vent = Math.max(0, Math.sin(t * 0.9 + ph) - 0.8) * 5 * (1 - k);
        rx += (Math.sin(w * 2.1 + ph) * 0.02 + Math.sin(w * 3.7 + ph) * 0.008) * k;
        rz += Math.sin(w * 1.3 + ph * 2) * 0.017 * k;
        py += Math.abs(Math.sin(w * 2.6 + ph)) * 0.045 * k;
        arm += Math.sin(w * 2.1 + ph - 0.9) * 0.016 * k + Math.sin(t * 1.6 + ph - 0.7) * 0.006 * (1 - k);
        flame = 0.36 + 0.42 * k + 0.25 * vent;
        flap = 0.24 * vent; core = 1 + 0.6 * vent;
        eyeYaw += Math.sin(t * 0.6 + ph) * 0.5 * (1 - k);
        banner += (-0.38 + Math.sin(w * 2.1 + ph - 1.6) * 0.14) * k;
      }
    }

    // A shot-off track drops that side of the casemate onto its bogies (right is +X); with both gone it sits low.
    const lostL = u.lost('trackL'), lostR = u.lost('trackR');
    if (lostL || lostR) {
      rz += (lostL ? 0.07 : 0) - (lostR ? 0.07 : 0);
      py -= lostL && lostR ? 0.2 : 0.1;
      rx -= lostL && lostR ? 0.03 : 0;
    }

    if (st !== S.DYING) {
      const fl = A.flinch(u), rc = A.recoil(u, 7);
      rx += fl * 0.015 + rc * 0.05; px += fl * Math.sin(t * 60) * 0.015; pz += rc * 0.22;
    }

    // Hydraulics, doors and exhaust lag their targets so state changes do not pop.
    let dt = t - (d.t ?? -9);
    if (!(dt >= 0 && dt < 0.25) || d.arm === undefined) { d.arm = arm; d.flap = flap; d.flame = flame; }
    else {
      const s = 1 - Math.exp(-dt * 14);
      d.arm += (arm - d.arm) * s; d.flap += (flap - d.flap) * s; d.flame += (flame - d.flame) * s;
      arm = d.arm; flap = d.flap; flame = d.flame;
    }
    d.t = t;

    p.move('hull', px, py, pz);
    p.rot('hull', rx, 0, rz);
    p.rot('arms', arm, 0, 0);
    p.rot('blade', blade, 0, 0);
    p.move('blade', 0, bladeY, 0);
    p.rot('flapL', 0, -flap, 0);
    p.rot('flapR', 0, flap * flapK, 0);
    p.rot('eye', eyePitch, eyeYaw, eyeRoll);
    p.move('eye', eyeX, eyeY, eyeZ);
    p.rot('banner', banner, 0, 0);
    if (flame < 0.03) p.hide('flames');
    else {
      p.move('flames', 0, (Math.min(flame, 1.4) - 1) * 0.44, 0);
      p.glow('flames', 0.6 + flame * 0.6);
    }
    p.glow('core', core);
    p.glow('eye', eyeG);
    p.glow('hull', hullG);
    p.glow('blade', hullG);

    const off = ((roll % LINK) + LINK) % LINK - LINK / 2;
    for (const side of SIDES) {
      p.move(side.top, 0, 0, -off);
      p.move(side.bot, 0, 0, off);
      for (let i = 0; i < AXLES.length; i++) p.rot(side.axles[i], -(roll / AXLES[i].r) % TAU, 0, 0);
    }

    if (u.lost('blade')) p.hide('blade');
    if (u.lost('radiator')) { p.hide('flapL'); p.hide('flapR'); p.glow('core', 0.15); }
  },

  custom(name, args, ctx) {
    const fx = ctx?.fx;
    if (!fx) return;
    const at = (part, x, y, z) => ctx.partPoint(part, [x, y, z]);
    let q;
    switch (name) {
      case 'rev':
        if ((q = at('hull', 0, 3.4, 1.88))) fx.emit('smoke', q, { count: 6, scale: 0.9 });
        for (const s of [-1, 1]) if ((q = at(0, s * 1.4, 0.15, 2.45))) fx.emit('dust', q, { count: 6, scale: 1.3 });
        break;
      case 'breach':
      case 'slam':
        for (const s of [-1, 0, 1]) {
          if (!(q = at('blade', s * 1.6, 0.6, -3.1))) continue;
          fx.emit('dust', q, { count: 8, scale: 2 });
          fx.sparks(q[0], q[1], q[2], 12, { speed: 9 });
          if (!s) { fx.shards(q[0], q[1] + 0.8, q[2], 16, 0.16); fx.shakeAt(q[0], q[1], q[2], 6); }
        }
        break;
      case 'heave':
        for (const s of [-1, 1]) {
          if (!(q = at('blade', s * 1.2, 0.2, -3.2))) continue;
          fx.emit('dust', q, { count: 6, scale: 1.5 });
          fx.sparks(q[0], q[1], q[2], 8, { speed: 7 });
          if (s > 0) fx.shakeAt(q[0], q[1], q[2], 3);
        }
        break;
      case 'stall':
        if ((q = at('hull', 0, 1.8, 2.95))) {
          fx.sparks(q[0], q[1], q[2], 26, { speed: 10 });
          fx.emit('smoke', q, { count: 8, scale: 1.2 });
          fx.emit('ember', q, { count: 10 });
        }
        break;
    }
  },

  frame(u, dt, ctx) {
    const fx = ctx?.fx;
    if (!fx || u.dist > 110) return;
    const d = u.data, S = K.anim.STATE;
    const lostL = u.lost('trackL'), lostR = u.lost('trackR');
    if ((lostL || lostR) && u.state !== S.DYING && (d.fxStump = (d.fxStump ?? 0) - dt) <= 0) {
      // A shot-off track leaves a smoking stump along that side.
      d.fxStump = 0.3 + Math.random() * 0.5;
      const sx = lostL && (!lostR || Math.random() < 0.5) ? -1 : 1, q = ctx.partPoint('hull', [sx * 1.5, 1.1, (Math.random() - 0.3) * 4]);
      if (q) {
        fx.emit('smoke', q, { count: 1, scale: 0.8 });
        fx.sparks(q[0], q[1], q[2], 4, { speed: 5 });
      }
    }
    d.fx = (d.fx ?? 0) - dt;
    if (d.fx > 0) return;
    const at = (part, x, y, z) => ctx.partPoint(part, [x, y, z]);
    const side = Math.random() < 0.5 ? -1 : 1;
    let q;
    switch (u.state) {
      case S.WINDUP:
        d.fx = 0.12;
        if ((q = at('hull', 0, 3.4, 1.88))) fx.emit('smoke', q, { count: 1, scale: 0.55 });
        if ((q = at(0, side * 1.4, 0.12, 2.45))) fx.emit('dust', q, { count: 3, scale: 0.9 });
        break;
      case S.ATTACK:
        d.fx = 0.07;
        if ((q = at(0, side * 1.45, 0.12, 2.35))) fx.emit('dust', q, { count: 3, scale: 1.3 });
        if ((q = at('blade', side * (0.4 + Math.random() * 1.5), 0.1, -2.95))) fx.emit('spark', q, { count: 4 });
        break;
      case S.STAGGER:
        d.fx = 0.14;
        if ((q = at('hull', side * Math.random() * 0.7, 1.9, 2.98))) {
          fx.emit('ember', q, { count: 3 });
          fx.emit('smoke', q, { count: 1, scale: 0.45 });
        }
        break;
      case S.DYING:
        d.fx = 0.11;
        if (u.stateTime < 2.5 && (q = at('hull', side * Math.random(), 2.6, Math.random() * 3 - 0.8))) {
          fx.emit('fire', q, { count: 2, scale: 0.9 });
          fx.emit('smoke', q, { count: 1, scale: 0.8 });
          if (Math.random() < 0.4) fx.sparks(q[0], q[1], q[2], 6);
        }
        break;
      default:
        if (u.speed > 1) {
          d.fx = 0.22;
          if ((q = at(0, side * 1.4, 0.12, 2.45))) fx.emit('dust', q, { count: 2, scale: 0.9 });
        } else {
          d.fx = 0.5;
          if ((q = at('hull', 0, 3.3, 1.88))) fx.emit('exhaust', q, { count: 1, scale: 0.6 });
        }
    }
  },
};
