// ABBOT: Iron Choir siege tank and wave-6 miniboss. A tiered bone-white hull on two heavy tracks under a
// mitre-shaped turret; the cannon ends in a bell muzzle, a six-pipe rotary coax rides on the mantlet and
// the weak core burns in a gothic frame at the rear.
import { kit as K } from '../kit.js';

const TAU = Math.PI * 2;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

// Running gear, shared by build() and pose().
const AXLE_Y = 0.65, AXLE_F = -2.58, AXLE_R = 2.58, R_OUT = 0.6, R_IN = 0.52;
const STEP = Math.PI / 5, LINK = R_OUT * STEP;
const TRACK_X0 = 1.14, TRACK_X1 = 1.88, TRACK_X = (TRACK_X0 + TRACK_X1) / 2;
// Guns, in model space at rest (the server's muzzle points sit at about the same places).
const GUN_Y = 2.98, MUZZLE_Z = -5.1;
const COAX_X = 0.74, COAX_Y = 3.2, COAX_MUZZLE_Z = -2.6;

/** Closed skin through rings of [x, y, z]. A ring repeated twice in a row gives a hard crease. */
function loft(kit, rings, mat, o = {}) {
  const { THREE } = kit;
  const n = rings[0].length, m = rings.length, pos = [], idx = [];
  for (const ring of rings) for (const q of ring) pos.push(q[0], q[1], q[2]);
  const spans = o.loop ? m : m - 1;
  for (let i = 0; i < spans; i++) {
    const r0 = rings[i], r1 = rings[(i + 1) % m];
    if (r0.every((q, j) => Math.abs(q[0] - r1[j][0]) + Math.abs(q[1] - r1[j][1]) + Math.abs(q[2] - r1[j][2]) < 1e-7)) continue;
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
      pos.push(cx / n, cy / n, cz / n);
      for (let j = 0; j < n; j++) {
        const x = base + j, y = base + (j + 1) % n;
        if (last) idx.push(base + n, y, x); else idx.push(base + n, x, y);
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

const pw = (v, e) => Math.sign(v) * Math.abs(v) ** (2 / e);
/** Superellipse ring lying flat at height y. */
function ringY(y, hx, hz, cz, n, e = 2.8) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = i / n * TAU;
    out.push([hx * pw(Math.cos(a), e), y, cz + hz * pw(Math.sin(a), e)]);
  }
  return out;
}
/** Superellipse ring standing across the hull at z. */
function ringZ(z, hx, hy, cy, n, e = 3) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = i / n * TAU;
    out.push([hx * pw(Math.cos(a), e), cy + hy * pw(Math.sin(a), e), z]);
  }
  return out;
}

/** Cheap flat cross of two plain boxes, facing +Y (rot turns it). */
function flatCross(kit, size, at, rot) {
  const { geo } = kit, t = size * 0.22;
  const parts = [
    geo.box(t, 0.04, size, { mat: 'brass', bevel: 0 }),
    geo.box(size * 0.66, 0.04, t, { mat: 'brass', bevel: 0, at: [0, 0, -size * 0.17] }),
  ];
  const g = kit.merge(parts);
  if (rot) {
    const e = new kit.THREE.Euler(rot[0], rot[1], rot[2], 'YXZ');
    g.applyMatrix4(new kit.THREE.Matrix4().makeRotationFromEuler(e));
  }
  g.translate(at[0], at[1], at[2]);
  return g;
}

// ---- running gear --------------------------------------------------------------------------------

function buildChassis(kit) {
  const { geo } = kit;
  return [-1, 1].map(s => geo.box(0.36, 0.55, 5.0, { mat: 'steel', bevel: 0, at: [s * 1.3, 0.66, 0] }));
}

/** One side's belt, road wheels and the links of both straight runs. */
function buildTrack(kit, s) {
  const { geo } = kit, out = [], path = [];
  for (let i = 0; i <= 8; i++) path.push([AXLE_R, i / 8 * Math.PI]);
  for (let i = 0; i <= 8; i++) path.push([AXLE_F, Math.PI + i / 8 * Math.PI]);
  const rings = path.map(([cz, a]) => {
    const c = Math.cos(a), q = Math.sin(a);
    return [
      [s * TRACK_X0, AXLE_Y + c * R_IN, cz + q * R_IN], [s * TRACK_X1, AXLE_Y + c * R_IN, cz + q * R_IN],
      [s * TRACK_X1, AXLE_Y + c * R_OUT, cz + q * R_OUT], [s * TRACK_X0, AXLE_Y + c * R_OUT, cz + q * R_OUT],
    ];
  });
  out.push(loft(kit, rings, 'dark', { loop: true, tint: 0.8 }));
  for (const z of [-1.62, -0.54, 0.54, 1.62]) {
    out.push(geo.cyl(0.46, 0.3, { mat: 'steel', axis: 'x', seg: 12, at: [s * 1.64, 0.58, z] }),
      geo.cyl(0.25, 0.12, { mat: 'brass', axis: 'x', seg: 8, at: [s * 1.83, 0.58, z] }));
  }
  for (const y of [AXLE_Y + R_OUT + 0.028, AXLE_Y - R_OUT - 0.022]) {
    for (let i = 0; i < 14; i++) {
      out.push(geo.box(0.8, 0.07, 0.2, { mat: 'steel', bevel: 0, at: [s * TRACK_X, y, AXLE_F + LINK * (i + 0.5)] }));
    }
  }
  return out;
}

/** An idler or sprocket with the links wrapped round it; turns in 36 degree loops. */
function buildEnd(kit, s, rear) {
  const { geo } = kit, out = [], cz = rear ? AXLE_R : AXLE_F, dir = rear ? 1 : -1;
  for (let j = 0; j < 5; j++) {
    const a = (rear ? j + 1 : j) * STEP, r = R_OUT + 0.028;
    out.push(geo.box(0.8, 0.07, 0.2, { mat: 'steel', bevel: 0,
      rot: [dir * a, 0, 0], at: [s * TRACK_X, AXLE_Y + Math.cos(a) * r, cz + dir * Math.sin(a) * r] }));
  }
  out.push(geo.cyl(0.51, 0.34, { mat: 'steel', axis: 'x', seg: 12, at: [s * 1.64, AXLE_Y, cz] }),
    geo.cyl(0.32, 0.12, { mat: 'brass', axis: 'x', seg: 12, at: [s * 1.84, AXLE_Y, cz] }),
    geo.cyl(0.13, 0.1, { mat: 'amber', axis: 'x', seg: 6, tint: 0.55, at: [s * 1.92, AXLE_Y, cz] }));
  for (let j = 0; j < 10; j++) {
    const a = j * STEP;
    out.push(geo.box(0.07, 0.085, 0.085, { mat: 'dark', bevel: 0, rot: [a, 0, 0],
      at: [s * 1.91, AXLE_Y + Math.cos(a) * 0.24, cz + Math.sin(a) * 0.24] }));
  }
  return out;
}

// ---- hull ----------------------------------------------------------------------------------------

function buildHull(kit) {
  const { geo } = kit, out = [];
  // Gunmetal tub between the tracks.
  out.push(loft(kit, [
    ringZ(-2.95, 0.8, 0.3, 1.02, 14), ringZ(-2.7, 1.08, 0.5, 1.02, 14), ringZ(2.8, 1.12, 0.52, 1.04, 14), ringZ(3.1, 0.92, 0.4, 1.1, 14),
  ], 'steel'));
  // First tier: a broad rounded casemate.
  out.push(loft(kit, [
    ringY(1.6, 1.58, 2.68, 0.3, 20, 3.6), ringY(1.98, 1.54, 2.58, 0.38, 20, 3.6),
    ringY(2.24, 1.4, 2.32, 0.48, 20, 3.4), ringY(2.38, 1.18, 2.06, 0.5, 20, 3.2),
  ], 'ceramic'));
  // Gunmetal waist under the casemate and dark seams between its armour courses.
  out.push(loft(kit, [ringY(1.25, 1.2, 2.55, 0.25, 16, 4), ringY(1.6, 1.5, 2.6, 0.3, 16, 4)], 'steel'));
  for (const z of [-0.45, 0.95]) out.push(geo.box(3.14, 0.55, 0.055, { mat: 'dark', bevel: 0, at: [0, 1.95, z] }));
  out.push(geo.box(2.5, 0.055, 0.08, { mat: 'dark', bevel: 0, at: [0, 2.3, -1.45] }),
    geo.box(1.3, 0.1, 0.5, { mat: 'shade', bevel: 0, rot: [0.3, 0, 0], at: [0, 2.3, -1.72] }));
  // Brass seam round the casemate.
  out.push(loft(kit, [
    ringY(1.6, 1.57, 2.67, 0.3, 20, 3.6), ringY(1.615, 1.635, 2.735, 0.3, 20, 3.6),
    ringY(1.69, 1.63, 2.725, 0.31, 20, 3.6), ringY(1.705, 1.55, 2.64, 0.31, 20, 3.6),
  ], 'brass'));
  // Glacis: two bowed plates and a shaded chin.
  out.push(geo.plate(2.35, 1.2, 0.2, { bend: 0.75, rot: [0.8, 0, 0], at: [0, 1.88, -2.5] }),
    geo.plate(2.42, 0.1, 0.27, { mat: 'brass', bend: 0.76, rot: [0.8, 0, 0], at: [0, 1.49, -2.9] }),
    geo.plate(2.2, 0.75, 0.2, { mat: 'shade', bend: 0.6, rot: [-0.42, 0, 0], at: [0, 0.98, -2.88] }),
    flatCross(kit, 0.62, [0, 1.95, -2.63], [0.8 - Math.PI / 2, 0, 0]));
  for (const s of [-1, 1]) {
    out.push(geo.plate(0.62, 0.66, 0.1, { mat: 'shade', bend: 0.3, rot: [0.8, -s * 0.26, 0], at: [s * 0.74, 1.98, -2.54] }),
      geo.box(0.05, 0.05, 0.9, { mat: 'dark', bevel: 0, rot: [0.8 - Math.PI / 2, 0, 0], at: [s * 0.37, 1.97, -2.58] }));
  }
  // Amber furnace grille on the chin.
  out.push(geo.box(1.12, 0.46, 0.16, { mat: 'brass', bevel: 0.07, rot: [-0.25, 0, 0], at: [0, 0.99, -3.04] }),
    geo.box(0.96, 0.32, 0.16, { mat: 'amber', bevel: 0, tint: 0.85, rot: [-0.25, 0, 0], at: [0, 0.99, -3.065] }));
  for (let i = 0; i < 5; i++) {
    out.push(geo.box(0.055, 0.34, 0.07, { mat: 'dark', bevel: 0, rot: [-0.25, 0, 0], at: [-0.32 + i * 0.16, 0.99, -3.15] }));
  }
  for (const s of [-1, 1]) {
    // Layered fender armour over the tracks.
    for (const [z, len, h, mat] of [[-1.98, 1.78, 0.4, 'ceramic'], [-0.06, 1.95, 0.46, 'shade'], [1.98, 1.95, 0.42, 'ceramic']]) {
      out.push(geo.box(0.8, h, len, { mat, bevel: 0.17, at: [s * 1.5, 1.3 + h / 2, z] }),
        flatCross(kit, 0.5, [s * 1.54, 1.315 + h, z]));
    }
    out.push(geo.box(0.07, 0.09, 5.7, { mat: 'brass', bevel: 0, at: [s * 1.9, 1.39, 0.02] }));
    // Mudguard curling over the front idler.
    const guard = [];
    for (let i = 0; i <= 5; i++) {
      const a = 0.25 + i / 5 * 1.25, c = Math.cos(a), q = -Math.sin(a), r0 = 0.7, r1 = 0.79;
      guard.push([
        [s * 1.12, AXLE_Y + c * r0, AXLE_F + q * r0], [s * 1.92, AXLE_Y + c * r0, AXLE_F + q * r0],
        [s * 1.92, AXLE_Y + c * r1, AXLE_F + q * r1], [s * 1.12, AXLE_Y + c * r1, AXLE_F + q * r1],
      ]);
    }
    out.push(loft(kit, guard, 'ceramic'));
    // Banner rod on its bracket.
    out.push(geo.cyl(0.05, 0.92, { mat: 'brass', axis: 'z', seg: 6, at: [s * 1.98, 2.21, -0.55] }),
      geo.box(0.5, 0.07, 0.09, { mat: 'steel', bevel: 0, at: [s * 1.74, 2.21, -0.55] }));
    // Sensor slits along the casemate.
    out.push(geo.box(0.12, 0.11, 0.72, { mat: 'amber', bevel: 0, at: [s * 1.56, 1.9, 0.75] }),
      geo.box(0.12, 0.11, 0.5, { mat: 'amber', bevel: 0, at: [s * 1.54, 1.9, 1.75] }));
    // Exhaust bells on the rear deck.
    out.push(geo.lathe([[0.12, 0], [0.13, 0.2], [0.22, 0.38], [0.2, 0.41], [0.1, 0.27], [0, 0.27]], { mat: 'brass', seg: 8, at: [s * 0.92, 2.14, 2.42] }),
      geo.cyl(0.13, 0.05, { mat: 'amber', seg: 8, at: [s * 0.92, 2.46, 2.42] }));
    // Armour cheeks beside the core.
    out.push(geo.box(0.44, 1.2, 0.55, { bevel: 0.16, at: [s * 0.98, 1.45, 2.98] }),
      geo.box(0.46, 0.1, 0.57, { mat: 'brass', bevel: 0, at: [s * 0.98, 1.12, 2.98] }));
  }
  // Core socket: dark recess in a brass gothic frame.
  out.push(geo.box(1.22, 1.22, 0.2, { mat: 'dark', bevel: 0, at: [0, 1.48, 3.06] }),
    geo.arch(1.5, 1.5, 0.32, { mat: 'brass', frame: 0.15, point: 0.8, bevel: 0, at: [0, 0.78, 3.22] }),
    geo.box(1.5, 0.16, 0.34, { mat: 'brass', bevel: 0.05, at: [0, 0.82, 3.22] }));
  // Deck: turret race, hatch and brass spines.
  out.push(geo.torus(1.22, 0.075, { seg: 24, tubeSeg: 4, at: [0, 2.41, -0.05] }),
    geo.cyl(0.4, 0.12, { mat: 'steel', seg: 10, at: [0, 2.42, 1.88] }),
    flatCross(kit, 0.5, [0, 2.505, 1.88]));
  for (const x of [-0.58, 0.58]) out.push(geo.box(0.09, 0.09, 1.1, { mat: 'brass', bevel: 0, at: [x, 2.39, 1.8] }));
  return out;
}

/** A sponson: blister with twin pipe guns. Its own part, so it can be shot off. */
function buildSponson(kit, s) {
  const { geo } = kit, out = [geo.sphere(0.36, { mat: 'shade', seg: [10, 6], scale: [1, 0.85, 1.25], at: [s * 1.45, 2.03, -1.6] }),
    geo.box(0.34, 0.07, 0.1, { mat: 'amber', bevel: 0, at: [s * 1.45, 2.19, -1.97] })];
  for (const dx of [-0.12, 0.12]) {
    out.push(geo.cyl(0.062, 1.05, { mat: 'steel', axis: 'z', seg: 6, at: [s * 1.45 + dx, 1.98, -2.45] }),
      geo.cyl(0.1, 0.18, { mat: 'brass', axis: 'z', seg: 8, at: [s * 1.45 + dx, 1.98, -2.98] }));
  }
  return out;
}

/** The weak point: a burning core behind two bars, in the gothic socket at the stern. */
function buildCore(kit) {
  const { geo } = kit;
  return [
    geo.sphere(0.52, { mat: 'core', seg: [12, 8], scale: [1, 1.07, 0.42], at: [0, 1.48, 3.32] }),
    geo.torus(0.55, 0.055, { axis: 'z', seg: 16, tubeSeg: 4, scale: [1, 1.07, 1], at: [0, 1.48, 3.31] }),
    geo.box(0.055, 1.08, 0.06, { mat: 'dark', bevel: 0, at: [-0.19, 1.48, 3.52] }),
    geo.box(0.055, 1.08, 0.06, { mat: 'dark', bevel: 0, at: [0.19, 1.48, 3.52] }),
  ];
}

/** Half of the furnace door: a ribbed plate that slides behind the cheek while the core is open. */
function buildShutter(kit, s) {
  const { geo } = kit;
  const out = [geo.box(0.62, 1.16, 0.09, { mat: 'steel', bevel: 0.03, at: [s * 0.315, 1.48, 3.62] }),
    geo.box(0.07, 1.16, 0.12, { mat: 'brass', bevel: 0, at: [s * 0.045, 1.48, 3.63] })];
  for (const y of [1.12, 1.48, 1.84]) out.push(geo.box(0.46, 0.06, 0.12, { mat: 'dark', bevel: 0, at: [s * 0.33, y, 3.63] }));
  return out;
}

function buildBanners(kit) {
  const { geo } = kit, out = [];
  for (const s of [-1, 1]) {
    const outline = [[-0.37, 2.17], [0.37, 2.17], [0.37, 1.12], [0, 0.82], [-0.37, 1.12]];
    out.push(loft(kit, [
      outline.map(([z, y]) => [s * 1.962, y, -0.55 + z]), outline.map(([z, y]) => [s * 2.0, y, -0.55 + z]),
    ], 'cloth'));
    out.push(geo.box(0.04, 0.62, 0.12, { mat: 'brass', bevel: 0, at: [s * 2.018, 1.6, -0.55] }),
      geo.box(0.04, 0.12, 0.44, { mat: 'brass', bevel: 0, at: [s * 2.018, 1.73, -0.55] }),
      geo.box(0.05, 0.07, 0.76, { mat: 'brass', bevel: 0, at: [s * 1.99, 2.1, -0.55] }));
  }
  return out;
}

// ---- turret --------------------------------------------------------------------------------------

/** Half-width of the mitre's gothic profile at height t in 0..1. */
function mitreW(t) {
  const spring = 0.2;
  if (t <= spring) return 1 + 0.07 * Math.sin(t / spring * Math.PI / 2);
  const q = (t - spring) / (1 - spring);
  return 1.07 * (1 - q ** 1.5) ** 0.78;
}
const MITRE_Y = 2.98, MITRE_H = 1.26, MITRE_W = 0.88, MITRE_D = 0.3;
const FRONT = { z0: -0.68, lean: 0.34 }, BACK = { z0: 0.56, lean: -0.3 };

function mitreShell(kit, side) {
  const rings = [];
  for (const t of [0, 0.2, 0.36, 0.52, 0.66, 0.79, 0.9, 1]) {
    const w = Math.max(0.03, MITRE_W * mitreW(t)), d = MITRE_D * (1 - 0.62 * t);
    rings.push(ringY(MITRE_Y + MITRE_H * t, w, d, side.z0 + side.lean * t, 16, 2.7));
  }
  return loft(kit, rings, 'ceramic');
}

function buildTurret(kit) {
  const { geo } = kit, out = [];
  out.push(loft(kit, [
    ringY(2.4, 1.12, 1.18, -0.05, 20), ringY(2.52, 1.31, 1.39, -0.05, 20), ringY(2.88, 1.3, 1.37, -0.05, 20),
    ringY(3.03, 1.15, 1.23, -0.05, 20), ringY(3.11, 0.95, 1.02, -0.05, 20),
  ], 'ceramic'));
  out.push(loft(kit, [
    ringY(2.53, 1.3, 1.38, -0.05, 20), ringY(2.545, 1.37, 1.45, -0.05, 20),
    ringY(2.64, 1.37, 1.45, -0.05, 20), ringY(2.655, 1.29, 1.37, -0.05, 20),
  ], 'brass'));
  out.push(mitreShell(kit, FRONT), mitreShell(kit, BACK));
  // Burning cleft between the two peaks.
  out.push(loft(kit, [
    ringY(3.0, 0.7, 0.6, -0.06, 10), ringY(3.34, 0.55, 0.4, -0.06, 10), ringY(3.56, 0.28, 0.2, -0.06, 10),
  ], 'steel'));
  out.push(geo.sphere(0.27, { mat: 'amber', seg: [10, 6], scale: [1.7, 0.6, 0.9], tint: 0.8, at: [0, 3.55, -0.06] }));
  // Brass circlet and orphreys.
  out.push(loft(kit, [
    ringY(2.99, 0.94, 0.97, -0.06, 16, 3.2), ringY(3.005, 1.0, 1.03, -0.06, 16, 3.2),
    ringY(3.1, 0.99, 1.02, -0.06, 16, 3.2), ringY(3.115, 0.91, 0.94, -0.06, 16, 3.2),
  ], 'brass'));
  const front = t => FRONT.z0 + FRONT.lean * t - MITRE_D * (1 - 0.62 * t);
  const back = t => BACK.z0 + BACK.lean * t + MITRE_D * (1 - 0.62 * t);
  const leanF = Math.atan2(FRONT.lean + MITRE_D * 0.62, MITRE_H), leanB = Math.atan2(BACK.lean - MITRE_D * 0.62, MITRE_H);
  // Brass piping along the outline of both peaks, so the mitre reads from far away.
  for (const side of [FRONT, BACK]) {
    for (const s of [-1, 1]) {
      const ts = [0.08, 0.36, 0.62, 0.82, 1];
      for (let i = 0; i < ts.length - 1; i++) {
        const q = j => [s * MITRE_W * mitreW(ts[j]), MITRE_Y + MITRE_H * ts[j], side.z0 + side.lean * ts[j]];
        out.push(geo.tube(q(i), q(i + 1), 0.055, { mat: 'brass', seg: 4 }));
      }
    }
  }
  // Gothic window.
  const wt = 0.25, wy = MITRE_Y + MITRE_H * wt;
  out.push(geo.arch(0.6, 0.7, 0.12, { mat: 'brass', frame: 0.085, point: 0.85, bevel: 0, rot: [leanF, 0, 0], at: [0, wy, front(wt) - 0.03] }),
    geo.arch(0.49, 0.63, 0.08, { mat: 'amber', point: 0.85, bevel: 0, rot: [leanF, 0, 0], at: [0, wy + 0.04, front(wt) - 0.015] }),
    geo.box(0.05, 0.56, 0.06, { mat: 'brass', bevel: 0, rot: [leanF, 0, 0], at: [0, wy + 0.33, front(wt + 0.26) - 0.07] }));
  out.push(geo.tube([0, MITRE_Y + MITRE_H * 0.8, front(0.8) - 0.03], [0, MITRE_Y + MITRE_H * 0.99, front(0.99) - 0.02], 0.05, { mat: 'brass', seg: 6 }),
    geo.tube([0, MITRE_Y + MITRE_H * 0.99, back(0.99) + 0.02], [0, MITRE_Y + MITRE_H * 0.64, back(0.64) + 0.03], 0.05, { mat: 'brass', seg: 6 }));
  // Finial crosses on both peaks.
  for (const [z, size] of [[FRONT.z0 + FRONT.lean, 0.3], [BACK.z0 + BACK.lean, 0.24]]) {
    out.push(geo.box(0.055, size, 0.055, { mat: 'brass', bevel: 0, at: [0, MITRE_Y + MITRE_H + size * 0.42, z] }),
      geo.box(size * 0.66, 0.055, 0.055, { mat: 'brass', bevel: 0, at: [0, MITRE_Y + MITRE_H + size * 0.6, z] }));
  }
  // Cross on the back peak.
  out.push(flatCross(kit, 0.54, [0, MITRE_Y + MITRE_H * 0.36, back(0.36) + 0.02], [Math.PI / 2 + leanB, 0, Math.PI]));
  for (const s of [-1, 1]) {
    // Sensor slits and cheek plates on the drum.
    out.push(geo.box(0.1, 0.1, 0.55, { mat: 'amber', bevel: 0, at: [s * 1.29, 2.8, -0.42] }),
      geo.box(0.1, 0.1, 0.34, { mat: 'amber', bevel: 0, at: [s * 1.29, 2.8, 0.38] }),
      geo.plate(0.78, 0.55, 0.1, { mat: 'shade', bend: 0.55, rot: [0, -s * 0.85, 0], at: [s * 0.95, 2.82, -1.04] }));
  }
  return out;
}

/** The two ribbons every mitre carries down its back. */
function buildLappets(kit) {
  const { geo } = kit, out = [geo.cyl(0.045, 1.02, { mat: 'brass', axis: 'x', seg: 6, at: [0, 3.16, 1.36] })];
  for (const s of [-1, 1]) {
    const x = s * 0.33, rows = [[3.15, 0.12, 1.39], [2.82, 0.14, 1.44], [2.46, 0.17, 1.5]];
    out.push(loft(kit, rows.map(([y, hw, z]) => [[x - hw, y, z - 0.02], [x + hw, y, z - 0.02], [x + hw, y, z + 0.02], [x - hw, y, z + 0.02]]), 'cloth'));
    out.push(geo.box(0.35, 0.07, 0.06, { mat: 'brass', bevel: 0, at: [x, 2.44, 1.5] }),
      geo.box(0.06, 0.34, 0.04, { mat: 'brass', bevel: 0, rot: [-0.16, 0, 0], at: [x, 2.75, 1.475] }),
      geo.box(0.2, 0.06, 0.04, { mat: 'brass', bevel: 0, rot: [-0.16, 0, 0], at: [x, 2.82, 1.465] }));
  }
  return out;
}

// ---- guns ----------------------------------------------------------------------------------------

function buildMantlet(kit) {
  const { geo } = kit, y = GUN_Y;
  return [
    geo.cyl(0.4, 1.2, { mat: 'steel', axis: 'x', seg: 12, at: [0, y, -1.25] }),
    geo.plate(1.28, 0.82, 0.24, { bend: 0.85, at: [0, y, -1.62] }),
    geo.plate(1.34, 0.1, 0.29, { mat: 'brass', bend: 0.86, at: [0, y + 0.42, -1.6] }),
    geo.plate(1.34, 0.1, 0.29, { mat: 'brass', bend: 0.86, at: [0, y - 0.42, -1.6] }),
    geo.cyl(0.35, 0.38, { mat: 'brass', axis: 'z', seg: 12, at: [0, y, -1.85] }),
    // Coax housing and ammunition box.
    geo.box(0.34, 0.42, 0.72, { mat: 'shade', bevel: 0.1, at: [COAX_X, COAX_Y - 0.38, -1.38] }),
    geo.cyl(0.23, 0.5, { axis: 'z', seg: 10, bevel: 0.07, mat: 'ceramic', at: [COAX_X, COAX_Y, -1.5] }),
    geo.box(0.2, 0.14, 0.5, { mat: 'steel', bevel: 0, at: [COAX_X - 0.2, COAX_Y - 0.06, -1.4] }),
    // Sensor eye on the other cheek.
    geo.cyl(0.19, 0.5, { mat: 'brass', axis: 'z', seg: 10, at: [-0.82, 3.02, -1.5] }),
    geo.sphere(0.155, { mat: 'amber', seg: [10, 7], scale: [1, 1, 0.55], at: [-0.82, 3.02, -1.76] }),
    geo.box(0.28, 0.14, 0.45, { mat: 'steel', bevel: 0, at: [-0.66, 2.96, -1.35] }),
  ];
}

function buildBarrel(kit) {
  const { geo } = kit, y = GUN_Y, out = [
    geo.cyl(0.27, 0.78, { mat: 'steel', axis: 'z', seg: 12, at: [0, y, -2.2] }),
    geo.cyl(0.17, 2.15, { mat: 'steel', axis: 'z', seg: 10, at: [0, y, -3.55] }),
    geo.cyl(0.245, 0.52, { mat: 'ceramic', axis: 'z', seg: 12, at: [0, y, -3.02] }),
    geo.cyl(0.235, 0.5, { mat: 'ceramic', axis: 'z', seg: 12, at: [0, y, -3.73] }),
    // Bell muzzle.
    geo.lathe([[0.17, 0], [0.23, 0.04], [0.23, 0.14], [0.25, 0.28], [0.3, 0.44], [0.38, 0.57], [0.41, 0.65], [0.38, 0.69], [0.3, 0.6], [0.22, 0.38], [0.15, 0.28], [0, 0.28]],
      { mat: 'brass', seg: 14, rot: [-Math.PI / 2, 0, 0], at: [0, y, MUZZLE_Z + 0.69] }),
    geo.cyl(0.15, 0.03, { mat: 'amber', axis: 'z', seg: 10, tint: 0.7, at: [0, y, MUZZLE_Z + 0.39] }),
  ];
  for (const [z, r] of [[-2.66, 0.245], [-3.375, 0.225], [-4.1, 0.225]]) {
    out.push(geo.torus(r, 0.048, { mat: 'amber', axis: 'z', seg: 14, tubeSeg: 3, at: [0, y, z] }));
  }
  // Sight rib along the top.
  out.push(geo.box(0.07, 0.1, 1.5, { mat: 'brass', bevel: 0, at: [0, y + 0.26, -3.4] }));
  return out;
}

function buildCharge(kit) {
  const { geo } = kit, y = GUN_Y, z = MUZZLE_Z - 0.06;
  const out = [geo.sphere(0.34, { mat: 'amber', seg: [12, 8], at: [0, y, z] }),
    geo.torus(0.6, 0.035, { mat: 'amber', axis: 'z', seg: 20, tubeSeg: 3, at: [0, y, z] })];
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * TAU, len = i % 2 ? 0.55 : 0.8, r = 0.28 + len / 2;
    out.push(geo.cone(0.075, len, { mat: 'amber', seg: 4, rot: [0, 0, a], at: [-Math.sin(a) * r, y + Math.cos(a) * r, z] }));
  }
  return out;
}

function buildCoax(kit) {
  const { geo } = kit, out = [];
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * TAU;
    out.push(geo.cyl(0.043, 0.95, { mat: 'steel', axis: 'z', seg: 6, at: [COAX_X + Math.cos(a) * 0.12, COAX_Y + Math.sin(a) * 0.12, -2.13] }));
  }
  for (const [z, r] of [[-1.76, 0.19], [-2.14, 0.18], [-2.53, 0.185]]) {
    out.push(geo.cyl(r, 0.075, { mat: 'brass', axis: 'z', seg: 12, at: [COAX_X, COAX_Y, z] }));
  }
  out.push(geo.cyl(0.055, 0.9, { mat: 'dark', axis: 'z', seg: 6, at: [COAX_X, COAX_Y, -2.13] }));
  return out;
}

function buildFlash(kit, x, y, z, size, spikes) {
  const { geo } = kit, out = [
    geo.cone(0.34 * size, 1.35 * size, { mat: 'flame', seg: 8, rot: [-Math.PI / 2, 0, 0], at: [x, y, z - 0.675 * size] }),
    geo.sphere(0.36 * size, { mat: 'flame', seg: [10, 6], at: [x, y, z - 0.2 * size] }),
  ];
  for (let i = 0; i < spikes; i++) {
    const a = (i + 0.5) / spikes * TAU, len = (i % 2 ? 0.75 : 1.1) * size, r = 0.12 * size + len / 2;
    out.push(geo.cone(0.15 * size, len, { mat: 'flame', seg: 4, rot: [0, 0, a], at: [x - Math.sin(a) * r, y + Math.cos(a) * r, z - 0.15 * size] }));
  }
  return out;
}

// ---- animation -----------------------------------------------------------------------------------

/** Long recoil stroke of the main gun, 0..1 over seconds since the shot. */
function recoilStroke(x) {
  if (x < 0 || x > 1.7) return 0;
  if (x < 0.07) return K.anim.easeOut(x / 0.07);
  if (x < 0.3) return 1 - 0.07 * (x - 0.07) / 0.23;
  return 0.93 * (1 - K.anim.smooth((x - 0.3) / 1.4));
}

const fract = x => x - Math.floor(x);

export default {
  id: 'abbot',
  // The hull rides on its springs over the running gear.
  motion: { sway: ['hull'], torso: null, fall: null, free: ['idlerL', 'idlerR', 'sprocketL', 'sprocketR', 'flash', 'coaxFlash'] },
  // The tracks (their idler and sprocket are children and go with them) and the sponsons are the destructible zones.
  breaks: { trackL: ['trackL'], trackR: ['trackR'], sponsonL: ['sponsonL'], sponsonR: ['sponsonR'], hull: [], deck: [] },

  build(kit) {
    const y = GUN_Y;
    const end = (name, parent, s, rear) => ({ name, parent, pivot: [0, AXLE_Y, rear ? AXLE_R : AXLE_F], geometry: buildEnd(kit, s, rear), shadow: false });
    return { parts: [
      { name: 'chassis', parent: -1, pivot: [0, 0, 0], geometry: buildChassis(kit), shadow: false },
      { name: 'trackL', parent: 0, pivot: [-TRACK_X, AXLE_Y, 0], geometry: buildTrack(kit, -1), shadow: true },
      end('idlerL', 1, -1, false),
      end('sprocketL', 1, -1, true),
      { name: 'trackR', parent: 0, pivot: [TRACK_X, AXLE_Y, 0], geometry: buildTrack(kit, 1), shadow: true },
      end('idlerR', 4, 1, false),
      end('sprocketR', 4, 1, true),
      { name: 'hull', parent: 0, pivot: [0, 1.2, 0], geometry: buildHull(kit), shadow: true },
      { name: 'banners', parent: 7, pivot: [0, 2.2, -0.55], geometry: buildBanners(kit), shadow: false },
      { name: 'turret', parent: 7, pivot: [0, 2.42, -0.05], geometry: [buildTurret(kit), buildLappets(kit)], shadow: true },
      { name: 'gun', parent: 9, pivot: [0, y, -1.2], geometry: buildMantlet(kit), shadow: true },
      { name: 'barrel', parent: 10, pivot: [0, y, -1.85], geometry: buildBarrel(kit), shadow: true },
      { name: 'charge', parent: 11, pivot: [0, y, MUZZLE_Z - 0.06], geometry: buildCharge(kit), shadow: false },
      { name: 'coax', parent: 10, pivot: [COAX_X, COAX_Y, -2.1], geometry: buildCoax(kit), shadow: false },
      { name: 'flash', parent: 11, pivot: [0, y, MUZZLE_Z], geometry: buildFlash(kit, 0, y, MUZZLE_Z, 1, 7), shadow: false },
      { name: 'coaxFlash', parent: 10, pivot: [COAX_X, COAX_Y, COAX_MUZZLE_Z], geometry: buildFlash(kit, COAX_X, COAX_Y, COAX_MUZZLE_Z, 0.46, 5), shadow: false },
      { name: 'sponsonL', parent: 7, pivot: [-1.45, 2.0, -2.0], geometry: buildSponson(kit, -1), shadow: false },
      { name: 'sponsonR', parent: 7, pivot: [1.45, 2.0, -2.0], geometry: buildSponson(kit, 1), shadow: false },
      { name: 'core', parent: 7, pivot: [0, 1.48, 3.32], geometry: buildCore(kit), shadow: false },
      { name: 'shutterL', parent: 7, pivot: [-0.3, 1.48, 3.5], geometry: buildShutter(kit, -1), shadow: false },
      { name: 'shutterR', parent: 7, pivot: [0.3, 1.48, 3.5], geometry: buildShutter(kit, 1), shadow: false },
    ] };
  },

  pose(p, u, t) {
    const A = K.anim, S = A.STATE, d = u.data, st = u.state, T = u.stateTime;
    let dt = d.t === undefined ? 0 : t - d.t;
    if (!(dt > 0) || dt > 0.25) dt = dt > 0.25 ? 0.05 : 0;
    d.t = t;
    const seed = u.seed * TAU;
    const k = A.clamp01(u.speed / Math.max(0.5, u.def?.speed ?? 3));
    const dying = st === S.DYING;

    // Seconds since the cannon went off.
    if (st === S.ATTACK) d.fireAt = t - T;
    let ft = d.fireAt === undefined ? 99 : t - d.fireAt;
    if (!(ft >= 0)) ft = 99;
    const stroke = recoilStroke(ft);
    const rock = ft < 3 ? Math.exp(-ft * 2.3) * Math.sin(ft * 7.2 + 0.35) : 0;
    const heat = ft < 4 ? Math.exp(-ft * 1.1) : 0;

    // Cannon charge: builds through WINDUP, bleeds off when the attack is called off.
    let charge = d.charge || 0;
    if (st === S.WINDUP) charge = Math.max(charge * Math.min(1, T * 6), A.smooth(T / 1.75));
    else if (st === S.ATTACK || dying) charge = 0;
    else charge *= Math.exp(-dt * 5);
    d.charge = charge;

    // Idlers and sprockets turn with the distance driven; one link round is one loop.
    const walk = u.walk;
    const spin = -fract(walk / LINK) * STEP;
    p.rot('idlerL', spin, 0, 0);
    p.rot('idlerR', spin, 0, 0);
    p.rot('sprocketL', spin, 0, 0);
    p.rot('sprocketR', spin, 0, 0);

    const idle = 1 - k;
    let bob = Math.sin(t * 19 + seed) * 0.006 + Math.sin(t * 1.3 + seed) * 0.012 * idle
      + (Math.sin(walk * 2.6) * 0.03 + Math.sin(walk * 6.1 + 1.3) * 0.014) * k;
    let pitch = Math.sin(walk * 1.7 + seed) * 0.016 * k + rock * 0.075;
    let roll = Math.sin(walk * 2.1 + 0.7) * 0.014 * k;
    let hullZ = stroke * 0.14;
    let chassisZ = stroke * 0.2;

    let yaw = u.aimYaw, elev = clamp(u.aimPitch, -0.2, 0.6);
    let turretY = 0, turretX = -rock * 0.035, turretRX = rock * 0.025, turretRZ = 0;
    let glowAll = 1, coreK = 1 + 0.3 * Math.sin(t * 2.6 + seed), turretK = 1 + 0.12 * Math.sin(t * 2.1 + seed);
    let hullK = 0.9 + 0.2 * Math.sin(t * 7 + seed) * Math.sin(t * 3.1);
    let cloth = Math.sin(t * 2.1 + seed) * 0.05 * (0.5 + idle) + (Math.sin(walk * 2.6 + 0.8) * 0.07 - 0.2) * k + rock * 0.35;
    let gunX = 0, barrelZ = stroke * 0.8;

    switch (st) {
      case S.IDLE:
        yaw += Math.sin(t * 0.42 + seed) * 0.22 * idle * A.smooth(T / 1.2);
        elev += Math.sin(t * 0.7 + seed * 2) * 0.025;
        break;
      case S.WINDUP: {
        const c = A.smooth(T / 1.75), shiver = c * c;
        bob -= 0.085 * c;
        pitch += 0.028 * c;
        hullZ += 0.07 * c;
        barrelZ -= 0.12 * c;
        elev += Math.sin(t * 37) * 0.006 * shiver;
        gunX += Math.sin(t * 43 + 1) * 0.008 * shiver;
        turretK += 1.5 * c;
        coreK += 0.6 * c;
        break;
      }
      case S.ATTACK:
        turretK += 2 * heat;
        coreK += 0.5 * heat;
        break;
      case S.SPECIAL: {
        const s = A.smooth(T / 0.3);
        elev += Math.sin(t * 51) * 0.007 * s;
        gunX += Math.sin(t * 47 + 2) * 0.006 * s;
        pitch += (0.012 + Math.sin(t * 29) * 0.005) * s;
        turretK += 0.7 * s;
        break;
      }
      case S.SPECIAL2: {
        const s = A.smooth(T / 0.5), pulse = 0.5 + 0.5 * Math.sin(t * 8);
        bob -= 0.06 * s;
        pitch -= 0.04 * s;
        turretK += (1.8 + 1.4 * pulse) * s;
        coreK += (0.5 + 0.4 * pulse) * s;
        hullK += 0.6 * s;
        elev += (0.3 - elev) * s;
        cloth -= (0.45 + 0.15 * Math.sin(t * 5)) * s;
        break;
      }
      case S.STAGGER: {
        const b = Math.exp(-T * 1.6);
        pitch += 0.07 * b * Math.sin(T * 9 + 0.6);
        roll += 0.055 * b * Math.sin(T * 11);
        yaw += 0.35 * b * Math.sin(T * 6);
        elev -= 0.24 * b;
        glowAll = 1 - 0.55 * b * (0.5 + 0.5 * Math.sin(T * 31));
        cloth += 0.3 * b * Math.sin(T * 8);
        break;
      }
      case S.JUMP:
        pitch += clamp(u.vy * 0.025, -0.2, 0.2);
        bob += 0.05;
        break;
      case S.CLIMB:
        pitch += 0.24 + Math.sin(t * 5 + seed) * 0.02;
        bob += 0.12;
        break;
      case S.DYING: {
        // Ammunition cooks off: the turret jumps off its race, drops back askew, the hull gives way.
        const hopT = clamp((T - 0.18) / 0.75, 0, 1);
        const hop = Math.sin(hopT * Math.PI) * 0.75;
        const e = A.smooth((T - 0.55) / 0.85);
        const shake = (1 - A.clamp01(T / 1.5)) * Math.sin(T * 46 + seed);
        turretY = hop + 0.1 * e;
        turretX += 0.22 * e;
        turretRX = -0.13 * e - Math.sin(hopT * Math.PI) * 0.22;
        turretRZ = 0.25 * e + Math.sin(hopT * Math.PI) * 0.12;
        yaw += 0.55 * A.smooth((T - 0.2) / 1.0);
        elev += (-0.3 - elev) * A.smooth((T - 0.45) / 0.9);
        bob += shake * 0.035 - 0.19 * e;
        roll += shake * 0.018 - 0.085 * e;
        pitch += -0.05 * e + 0.04 * Math.sin(A.clamp01(T / 0.4) * Math.PI);
        barrelZ += 0.3 * e;
        cloth = 0.14 * e + shake * 0.12;
        const flicker = 0.35 + 0.65 * Math.abs(Math.sin(T * 21) * Math.sin(T * 6.7 + 1));
        glowAll = (1 + 1.6 * Math.exp(-T * 3)) * (T < 1.3 ? flicker : 0.3) * (1 - 0.8 * e);
        coreK = 2.6 - 1.6 * e;
        break;
      }
      default: break;
    }

    // A thrown track drops that side of the hull onto its bogies.
    const lostL = u.lost('trackL'), lostR = u.lost('trackR');
    if (lostL || lostR) {
      roll += (lostL ? 0.075 : 0) - (lostR ? 0.075 : 0);
      bob -= lostL && lostR ? 0.22 : 0.09;
    }
    if (d.enraged && !dying) {
      const rage = 0.5 + 0.5 * Math.sin(t * 5.5);
      coreK += 0.5 + 0.5 * rage;
      turretK += 0.6 + 0.6 * rage;
      bob += Math.sin(t * 31) * 0.007;
    }

    const flinch = A.flinch(u, 9);
    pitch += flinch * 0.012;
    coreK += flinch * 1.4;

    p.move('chassis', 0, 0, chassisZ);
    p.move('hull', 0, bob, hullZ);
    p.rot('hull', pitch, 0, roll);
    p.glow('hull', hullK + charge * 0.6);
    // The furnace door follows the zone's `states` (shared/invasion/units/abbot.js).
    const open = st === S.WINDUP || st === S.ATTACK || st === S.STAGGER || st === S.SPECIAL2 || dying ? 1 : 0;
    d.door = (d.door ?? open) + (open - (d.door ?? open)) * (1 - Math.exp(-dt * 11));
    p.glow('core', 0.15 + (coreK + charge * 0.6 - 0.15) * d.door);
    p.move('shutterL', -0.6 * d.door, 0, -0.14 * d.door);
    p.move('shutterR', 0.6 * d.door, 0, -0.14 * d.door);
    p.move('turret', turretX, turretY, stroke * 0.07);
    p.rot('turret', turretRX, yaw, turretRZ);
    p.glow('turret', turretK);
    p.rot('gun', elev, 0, 0);
    p.move('gun', gunX, 0, 0);
    p.glow('gun', 1 + charge * 1.2);
    p.move('barrel', 0, 0, barrelZ);
    p.glow('barrel', 0.6 + charge * 2.1 + heat * 2);
    p.rot('banners', cloth, 0, 0);
    p.glowAll(glowAll);

    if (charge > 0.02) {
      p.scale('charge', (0.18 + 0.95 * charge) * (1 + 0.1 * Math.sin(t * 41) * charge));
      p.rot('charge', 0, 0, t * 2.4);
      p.glow('charge', 0.8 + charge * 0.7);
    } else p.hide('charge');

    if (ft < 0.2 && !dying) {
      p.scale('flash', (0.75 + 1.05 * A.easeOut(ft / 0.06)) * (1 - 0.65 * A.smooth((ft - 0.1) / 0.1)));
      p.rot('flash', 0, 0, seed + Math.floor(t * 30) * 1.7);
      p.glow('flash', 1.6);
    } else p.hide('flash');

    // Rotary coax: spins up and down, flashes while SPECIAL.
    const firing = st === S.SPECIAL;
    d.spinV = (d.spinV || 0) + ((firing ? 30 : 0) - (d.spinV || 0)) * Math.min(1, dt * (firing ? 8 : 2.5));
    d.spin = ((d.spin || 0) + d.spinV * dt) % TAU;
    p.rot('coax', 0, 0, d.spin);
    p.glow('coax', firing ? 2 : 1);
    // Flash with every round; without shot events (previews) flicker once the barrels are up to speed.
    if (firing && (Number.isFinite(u.shotTime) ? u.shotTime < 0.065 : T > 0.5 && fract(t * 13 + u.seed) < 0.62)) {
      const flick = fract(Math.sin(Math.floor(t * 26) * 12.9898 + seed) * 43758.5453);
      p.scale('coaxFlash', 0.75 + 0.55 * flick);
      p.rot('coaxFlash', 0, 0, flick * TAU);
      p.glow('coaxFlash', 1.4);
    } else p.hide('coaxFlash');
  },

  // Behavior events: charge ms x y z | fire | coax | misfire | enrage | part zoneId
  custom(name, args, ctx) {
    const fx = ctx?.fx;
    if (!fx || typeof ctx.partPoint !== 'function') return;
    const burst = (part, local, smoke, sparks, size) => {
      const at = ctx.partPoint(part, local);
      if (!at) return null;
      if (smoke) fx.emit('smoke', at, { count: smoke, scale: size });
      if (sparks) fx.sparks(at[0], at[1], at[2], sparks, { speed: 7 + size * 2, size, life: 0.45 });
      return at;
    };
    switch (name) {
      case 'fire': {
        const at = burst('barrel', [0, GUN_Y, MUZZLE_Z], 9, 18, 1.35);
        if (at) fx.shakeAt?.(at[0], at[1], at[2], 5);
        const u = ctx.unit;
        if (u) fx.emit('dust', [u.x, u.y + 0.2, u.z], { count: 14, scale: 2.2 });
        break;
      }
      case 'charge':
        burst('barrel', [0, GUN_Y, MUZZLE_Z - 0.1], 0, 8, 0.9);
        break;
      case 'misfire':
        burst('turret', [0, 3.5, -0.1], 10, 26, 1.5);
        burst('barrel', [0, GUN_Y, MUZZLE_Z], 5, 10, 1);
        break;
      case 'enrage':
        if (ctx.unit?.data) ctx.unit.data.enraged = true;
        for (const x of [-0.92, 0.92]) burst('hull', [x, 2.6, 2.42], 5, 8, 1.1);
        break;
      case 'part':
        if (/^sponson/.test(args[0])) burst('hull', [args[0] === 'sponsonL' ? -1.45 : 1.45, 2.0, -2.2], 6, 16, 1.1);
        else burst('chassis', [args[0] === 'trackL' ? -1.6 : 1.6, 0.9, 0], 8, 22, 1.3);
        break;
      default: break;
    }
  },

  frame(u, dt, ctx) {
    const fx = ctx?.fx;
    if (!fx || u.dist > 110) return;
    const S = K.anim.STATE, d = u.data, dying = u.state === S.DYING;
    d.puff = (d.puff || 0) - dt;
    if (d.puff > 0) return;
    const moving = u.speed > 0.6;
    d.puff = dying ? 0.12 : moving ? 0.22 : 0.7;
    if (dying) {
      const at = ctx.partPoint('hull', [(Math.random() - 0.5) * 2.4, 2.4, (Math.random() - 0.5) * 4]);
      if (at) {
        fx.emit('fire', at, { count: 3, scale: 1.3 });
        fx.emit('smoke', at, { count: 2, scale: 1.5 });
        fx.sparks(at[0], at[1], at[2], 5, { speed: 7, size: 1.1, life: 0.5 });
      }
      return;
    }
    for (const x of [-0.92, 0.92]) {
      const at = ctx.partPoint('hull', [x, 2.6, 2.42]);
      if (at) fx.emit('smoke', at, { count: 1, scale: (moving ? 0.6 : 0.4) * (d.enraged ? 1.6 : 1) });
      if (moving) {
        const dust = ctx.partPoint('chassis', [x * 1.65, 0.25, 3.0]);
        if (dust) fx.emit('dust', dust, { count: 2, scale: 1.1 });
      }
    }
    if (u.state === S.WINDUP) {
      const at = ctx.partPoint('barrel', [0, GUN_Y, MUZZLE_Z - 0.1]);
      if (at) fx.sparks(at[0], at[1], at[2], 5, { speed: 3, size: 0.8, life: 0.3 });
    }
    const hurt = u.hp < 0.4, lostL = u.lost('trackL'), lostR = u.lost('trackR');
    if (hurt || lostL || lostR) {
      const x = lostL && !lostR ? -1.5 : lostR && !lostL ? 1.5 : (Math.random() - 0.5) * 2.2;
      const at = ctx.partPoint('hull', [x, lostL || lostR ? 1.4 : 2.45, (Math.random() - 0.5) * 3.6]);
      if (at) {
        fx.emit('smoke', at, { count: 1, scale: 1 });
        fx.sparks(at[0], at[1], at[2], 4, { speed: 5, size: 0.8, life: 0.35 });
      }
    }
  },
};
