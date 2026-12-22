// Meshes of the four contraptions, in the painted primitives of the defences (fx/defence-kit.js).
// Local axes of every part: -Z the way it faces, +X its `across` side, origin at the foot unless noted.
import * as THREE from '../../../vendor/three.module.js';
import { geo, merge } from '../../units/kit.js';
import { P, box, capsule, cyl, paint, torus, tube } from '../../fx/defence-kit.js';
import { THRESHER, TREBUCHET, WRECKARM } from '../../../../../shared/invasion/extras/contraptions.js';

/** On top of the defences' palette: combine paint, a worn edge, cast iron, and the Choir's bone ceramic as scrap. */
const RED = [0x7c2c1b, 0.66, 0.2, 0], EDGE = [0xb4babf, 0.27, 0.86, 0], IRON = [0x2c2f33, 0.55, 0.6, 0];
const BONE = [0xcfc4aa, 0.62, 0.05, 0], SOOT = [0x1b1a19, 0.9, 0.1, 0], RUST = [0x6b4028, 0.85, 0.3, 0];

const _m = new THREE.Matrix4(), _n = new THREE.Matrix4();
/** Turn a finished piece about the X axis through the origin. */
const spun = (g, a) => g.applyMatrix4(_m.makeRotationX(a));

// --- spring plate -----------------------------------------------------------------------

export const PLATE_HINGE = [0, 0.13, -1.38];
/** Where the truck springs stand, metres behind the hinge. */
export const PLATE_SPRING = 1.75;

function springplate() {
  const base = [box(P.oliveDark, 2.86, 0.06, 2.86, { at: [0, 0.03, 0], bevel: 0.02 })];
  for (const s of [-1, 1]) {
    base.push(box(P.gun, 0.17, 0.15, 2.98, { at: [s * 1.41, 0.075, 0], bevel: 0.045 }),
      cyl(P.steel, 0.1, 0.34, { axis: 'x', at: [s * 1.1, PLATE_HINGE[1], PLATE_HINGE[2]], bevel: 0.03 }));
    for (const z of [-1.2, 1.2]) base.push(cyl(P.steel, 0.09, 0.07, { at: [s * 1.41, 0.17, z], seg: 6 }));
    base.push(cyl(P.gun, 0.33, 0.07, { at: [s * 0.62, 0.08, PLATE_HINGE[2] + PLATE_SPRING], seg: 18 }));
  }
  base.push(box(P.gun, 2.98, 0.15, 0.17, { at: [0, 0.075, 1.41], bevel: 0.045 }),
    // The latch and its crank at the back.
    box(P.yellow, 0.34, 0.2, 0.2, { at: [0, 0.16, 1.44], bevel: 0.05 }), tube(P.gun, [0.1, 0.2, 1.5], [0.62, 0.27, 1.56], 0.035));
  // Around the hinge, the plate runs back along +Z.
  const plate = [box(P.steel, 2.56, 0.075, 2.68, { at: [0, 0.02, 1.36], bevel: 0.03 })];
  for (const s of [-1, 1]) {
    plate.push(box(P.oliveDark, 0.12, 0.13, 2.5, { at: [s * 0.62, -0.06, 1.34], bevel: 0.03 }), box(P.yellow, 0.13, 0.016, 2.5, { at: [s * 1.17, 0.062, 1.36], bevel: 0.006 }));
    for (let i = 0; i < 5; i++) plate.push(cyl(P.gun, 0.045, 0.03, { at: [s * 1.02, 0.068, 0.24 + i * 0.56], seg: 6 }));
  }
  for (let i = 0; i < 3; i++) for (const s of [-1, 1]) {
    plate.push(box(P.yellow, 0.62, 0.02, 0.17, { at: [s * 0.23, 0.064, 0.78 + i * 0.58], rot: [0, s * -0.72, 0], bevel: 0.006 }));
  }
  plate.push(cyl(P.steel, 0.075, 2.3, { axis: 'x', at: [0, 0, 0], seg: 12 }));
  // One metre of truck spring; scaled to what is between the frame and the plate.
  const springs = [];
  for (const s of [-1, 1]) for (let i = 0; i < 9; i++) {
    springs.push(torus(EDGE, 0.23, 0.036, { at: [s * 0.62, 0.05 + i * 0.112, 0], rot: [0.1, 0, 0], tubeSeg: 5, seg: 16 }));
  }
  return { base: merge(base), plate: merge(plate), springs: merge(springs) };
}

// --- thresher ---------------------------------------------------------------------------

function thresher() {
  const y = THRESHER.axle, half = THRESHER.half;
  const base = [box(P.concreteDark, half * 2, 0.09, 1.9, { at: [0, 0.03, 0], bevel: 0.03 })];
  for (const s of [-1, 1]) {
    const x = s * (half + 0.5);
    base.push(box(RED, 1.1, 3.06, 2.12, { at: [x, 1.52, 0], bevel: 0.16, seg: 2 }), box(P.gun, 1.22, 0.24, 2.3, { at: [x, 0.12, 0], bevel: 0.07 }),
      box(P.steel, 1.2, 0.14, 2.2, { at: [x, 3.06, 0], bevel: 0.05 }),
      // Bearing and gearbox on the outside, the scraper plate on the inside.
      cyl(P.gun, 0.62, 0.22, { axis: 'x', at: [s * (half + 1.12), y, 0], bevel: 0.06, seg: 22 }), cyl(P.brass, 0.2, 0.3, { axis: 'x', at: [s * (half + 1.16), y, 0], bevel: 0.05 }),
      cyl(EDGE, 1.0, 0.05, { axis: 'x', at: [s * (half - 0.05), y, 0], seg: 28 }));
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3;
      base.push(cyl(P.steel, 0.05, 0.08, { axis: 'x', at: [s * (half + 1.24), y + Math.cos(a) * 0.45, Math.sin(a) * 0.45], seg: 6 }));
    }
    for (const z of [-1, 1]) for (let i = 0; i < 5; i++) base.push(box(i & 1 ? P.gun : P.yellow, 0.16, 0.36, 0.05, { at: [s * (half + 0.1), 0.62 + i * 0.4, z * 1.05], bevel: 0.015 }));
  }
  // The straw walker's hood over the gap, open toward home.
  for (let i = 0; i < 4; i++) {
    const a = -0.62 + i * 0.42;
    base.push(box(i ? RED : P.yellow, half * 2 + 0.3, 0.07, 0.56, { at: [0, y + 1.35 * Math.cos(a) + 0.62, 1.35 * Math.sin(a)], rot: [a, 0, 0], bevel: 0.025 }));
  }
  base.push(tube(P.gun, [-half, 3.0, -0.72], [half, 3.0, -0.72], 0.08), tube(P.gun, [-half, 3.0, 0.8], [half, 3.0, 0.8], 0.08));
  // Tractor engine, belt drive and stack on one post, the fuel tank on the other.
  base.push(box(P.gun, 0.8, 0.62, 1.3, { at: [half + 0.5, 3.44, 0.1], bevel: 0.1 }), box(P.olive, 0.86, 0.2, 1.36, { at: [half + 0.5, 3.8, 0.1], bevel: 0.08 }),
    cyl(P.gun, 0.3, 0.1, { axis: 'x', at: [half + 1.14, 3.42, 0.1], bevel: 0.03 }),
    tube(SOOT, [half + 1.16, 3.42, 0.4], [half + 1.16, y, 0.58], 0.03), tube(SOOT, [half + 1.16, 3.42, -0.2], [half + 1.16, y, -0.58], 0.03),
    tube(P.steel, [half + 0.4, 3.85, 0.5], [half + 0.4, 4.7, 0.5], 0.09), cyl(SOOT, 0.12, 0.16, { at: [half + 0.4, 4.75, 0.5], seg: 12 }),
    cyl(P.olive, 0.34, 1.2, { axis: 'z', at: [-half - 0.5, 3.46, 0], bevel: 0.09, seg: 18 }), cyl(P.brass, 0.08, 0.1, { at: [-half - 0.5, 3.82, 0.3] }));
  for (const z of [-0.36, 0.36]) base.push(torus(P.gun, 0.35, 0.03, { axis: 'z', at: [-half - 0.5, 3.46, z] }));

  // Origin on the axle. Knives in a helix, flails between them.
  const drum = [cyl(IRON, 0.4, half * 2 - 0.12, { axis: 'x', bevel: 0.05, seg: 18 })], R = THRESHER.drumRadius;
  for (const x of [-1.86, -0.62, 0.62, 1.86]) drum.push(cyl(RED, 0.58, 0.07, { axis: 'x', at: [x, 0, 0], bevel: 0.02, seg: 20 }));
  for (let row = 0; row < 5; row++) for (let i = 0; i < 9; i++) {
    const x = -1.68 + i * 0.42, a = row * Math.PI * 2 / 5 + i * 0.2;
    if ((row + i) % 3) {
      drum.push(spun(box(EDGE, 0.36, 0.36, 0.04, { at: [x, R - 0.2, 0.02], rot: [0.3, 0.16, 0], bevel: 0.012 }), a), spun(box(IRON, 0.16, 0.24, 0.13, { at: [x, 0.48, 0], bevel: 0.03 }), a));
    } else for (let k = 0; k < 3; k++) drum.push(spun(capsule(k === 2 ? EDGE : P.steel, k === 2 ? 0.075 : 0.045, 0.09, { at: [x + (k & 1) * 0.02, 0.5 + k * 0.17, 0.04 * k], rot: [0, 0, k & 1 ? 0.35 : -0.35], seg: 7 }), a));
  }
  return { base: merge(base), drum: merge(drum) };
}

// --- wrecking arm -----------------------------------------------------------------------

/** A lattice mast on a plinth, and everything that turns with its head. */
function wreckarm() {
  const H = WRECKARM.height, base = [
    box(P.concrete, 3.16, 2.08, 3.16, { at: [0, 1.03, 0], bevel: 0.17, seg: 2 }), box(P.concreteDark, 3.6, 0.28, 3.6, { at: [0, 0.12, 0], bevel: 0.1 }),
    box(P.steel, 1.9, 0.16, 1.9, { at: [0, 2.14, 0], bevel: 0.05 }),
    // The winch behind the mast.
    cyl(P.gun, 0.36, 1.0, { axis: 'x', at: [0, 2.6, 1.05], bevel: 0.06, seg: 18 }), cyl(P.steel, 0.46, 0.08, { axis: 'x', at: [-0.5, 2.6, 1.05], seg: 20 }),
    cyl(P.steel, 0.46, 0.08, { axis: 'x', at: [0.5, 2.6, 1.05], seg: 20 }), box(P.olive, 0.5, 0.6, 0.7, { at: [0.9, 2.52, 1.05], bevel: 0.08 })];
  for (const s of [-1, 1]) base.push(box(P.yellow, 3.0, 0.15, 0.07, { at: [0, 1.82, s * 1.6], bevel: 0.025 }), box(P.yellow, 0.07, 0.15, 3.0, { at: [s * 1.6, 1.82, 0], bevel: 0.025 }));
  const wide = y => 0.62 - 0.2 * (y - 2.2) / (H - 2.2), bays = 9, top = H - 0.35;
  const corner = (k, y) => { const w = wide(y); return [(k === 0 || k === 3 ? -1 : 1) * w, y, (k < 2 ? -1 : 1) * w]; };
  for (let k = 0; k < 4; k++) base.push(tube(P.yellow, corner(k, 2.2), corner(k, top), 0.085, { seg: 7 }));
  for (let i = 0; i < bays; i++) {
    const y0 = 2.2 + (top - 2.2) * i / bays, y1 = 2.2 + (top - 2.2) * (i + 1) / bays;
    for (let k = 0; k < 4; k++) {
      const n = (k + 1) % 4;
      base.push(tube(P.yellow, corner(k, y1), corner(n, y1), 0.042, { seg: 5 }), tube(P.yellow, corner((i + k) & 1 ? k : n, y0), corner((i + k) & 1 ? n : k, y1), 0.036, { seg: 5 }));
    }
  }
  // Outriggers half way up: the lines that hold the ball run over them.
  for (const s of [-1, 1]) base.push(tube(P.gun, [0, HOLD_LINE[1], 0], [s * HOLD_LINE[0], HOLD_LINE[1], 0], 0.08), cyl(P.steel, 0.2, 0.1, { axis: 'z', at: [s * HOLD_LINE[0], HOLD_LINE[1], 0], seg: 16 }));

  // Origin at the mast's head: jib, counter-jib, cab and stays.
  const R = WRECKARM.reach, jib = [cyl(P.gun, 0.62, 0.3, { at: [0, -0.18, 0], bevel: 0.06, seg: 20 }), tube(P.yellow, [0, 0, 0], [0, 2.3, 0.1], 0.1)];
  const low = z => [0.44 + 0.012 * z, 0.02], ridge = z => 0.86 + 0.045 * z;
  for (const s of [-1, 1]) jib.push(tube(P.yellow, [s * low(4.4)[0], 0.02, 4.4], [s * low(-R - 0.5)[0], 0.02, -R - 0.5], 0.07, { seg: 6 }));
  jib.push(tube(P.yellow, [0, ridge(0), 0], [0, ridge(-R), -R - 0.2], 0.065, { seg: 6 }));
  const n = 11;
  for (let i = 0; i < n; i++) {
    const z0 = -i * R / n, z1 = -(i + 1) * R / n, zm = (z0 + z1) / 2;
    jib.push(tube(P.yellow, [-low(z1)[0], 0.02, z1], [low(z1)[0], 0.02, z1], 0.035, { seg: 5 }));
    for (const s of [-1, 1]) jib.push(tube(P.yellow, [s * low(z0)[0], 0.02, z0], [0, ridge(zm), zm], 0.033, { seg: 5 }), tube(P.yellow, [0, ridge(zm), zm], [s * low(z1)[0], 0.02, z1], 0.033, { seg: 5 }));
  }
  for (let i = 1; i < 4; i++) jib.push(tube(P.yellow, [-0.46, 0.02, i * 1.1], [0.46, 0.02, i * 1.1], 0.04, { seg: 5 }));
  jib.push(box(P.concrete, 1.5, 1.5, 0.62, { at: [0, -0.52, 3.3], bevel: 0.1 }), box(P.concreteDark, 1.5, 1.5, 0.62, { at: [0, -0.52, 4.0], bevel: 0.1 }),
    box(P.olive, 1.0, 1.25, 1.3, { at: [1.02, -0.72, -0.5], bevel: 0.16, seg: 2 }), box([0x20323a, 0.15, 0.4, 0], 0.82, 0.62, 0.05, { at: [1.02, -0.56, -1.14], bevel: 0.02 }),
    box([0x20323a, 0.15, 0.4, 0], 0.05, 0.6, 0.9, { at: [1.52, -0.56, -0.5], bevel: 0.02 }),
    tube(P.gun, [0, 2.25, 0.1], [0, ridge(-7.4), -7.4], 0.03, { seg: 5 }), tube(P.gun, [0, 2.25, 0.1], [0, 0.1, 4.2], 0.03, { seg: 5 }),
    cyl(P.steel, 0.34, 0.16, { axis: 'z', at: [0, -0.02, -R], bevel: 0.04, seg: 20 }), box(P.gun, 0.7, 0.3, 0.5, { at: [0, 0.16, -R], bevel: 0.07 }),
    box(P.gun, 0.24, 0.24, 0.24, { at: [0, 2.36, 0.1], bevel: 0.06 }));
  return { base: merge(base), jib: merge(jib) };
}
/** [out, up] of the pulley a hold line runs over. */
export const HOLD_LINE = [1.5, 8.4];

/** Chain of `length` metres with the ball at its end, hanging from the origin. */
export function chainGeometry(length) {
  const R = WRECKARM.radius, run = length - R - 0.2, step = 0.42, n = Math.floor(run / step), parts = [];
  for (let i = 0; i < n; i++) {
    const link = torus(i % 5 ? IRON : P.steel, 0.13, 0.043, { axis: i & 1 ? 'x' : 'z', tubeSeg: 5, seg: 10 });
    parts.push(link.applyMatrix4(_m.makeTranslation(0, -0.1 - (i + 0.5) * run / n, 0).multiply(_n.makeScale(1, 1.9, 1))));
  }
  parts.push(cyl(P.steel, 0.26, 0.3, { at: [0, -length + R + 0.06, 0], r2: 0.17, seg: 16 }), paint(geo.sphere(R, { at: [0, -length, 0], seg: [28, 20] }), IRON),
    torus(P.steel, R * 1.004, 0.05, { at: [0, -length, 0], seg: 40 }));
  // Scars from earlier work, and the paint somebody gave it.
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4, e = -0.5 + (i * 0.37) % 1;
    parts.push(cyl(i % 3 ? P.steel : RUST, 0.16 + (i % 4) * 0.05, 0.05, { axis: 'z', at: [0, 0, R * 0.985], seg: 12 })
      .applyMatrix4(_m.makeRotationY(a).multiply(_n.makeRotationX(-e))).applyMatrix4(_n.makeTranslation(0, -length, 0)));
  }
  for (const y of [-0.42, 0.42]) parts.push(torus(P.yellow, Math.sqrt(R * R - y * y) * 1.002, 0.035, { at: [0, -length + y, 0], seg: 36 }));
  return merge(parts);
}

// --- junk trebuchet ---------------------------------------------------------------------

/** Where the loads lie: [x, y, z] of the two baskets on the flanks, bottom layer first. */
export const PILE = [[-2.05, 1.25, -0.6], [2.05, 1.25, -0.6], [-2.05, 1.25, 0.6], [2.05, 1.25, 0.6], [-2.1, 1.8, 0], [2.1, 1.8, 0], [-2.0, 2.2, -0.5], [2.0, 2.2, 0.4]];
/** The load in the bucket, in the arm's own axes. */
export const BUCKET = [0, 0.42, TREBUCHET.arm - 0.35];

function trebuchet() {
  const base = [box(P.oliveDark, 3.14, 2.06, 3.14, { at: [0, 1.02, 0], bevel: 0.15, seg: 2 }), box(P.concreteDark, 3.5, 0.26, 3.5, { at: [0, 0.11, 0], bevel: 0.1 }),
    cyl(P.steel, 1.5, 0.14, { at: [0, 2.1, 0], bevel: 0.04, seg: 32 })];
  for (const s of [-1, 1]) {
    base.push(box(P.yellow, 3.0, 0.14, 0.07, { at: [0, 1.84, s * 1.6], bevel: 0.025 }));
    for (const x of [-0.9, 0, 0.9]) base.push(box(P.gun, 0.6, 0.9, 0.07, { at: [x, 0.95, s * 1.59], bevel: 0.03 }));
    // Baskets of reinforcing steel for the junk.
    const x = s * 2.08;
    base.push(box(P.gun, 0.98, 0.08, 2.3, { at: [x, 0.92, 0], bevel: 0.03 }), tube(P.gun, [s * 1.55, 0.35, -0.9], [x, 0.9, -0.9], 0.06), tube(P.gun, [s * 1.55, 0.35, 0.9], [x, 0.9, 0.9], 0.06));
    for (const h of [1.25, 1.62]) base.push(tube(RUST, [s * 2.56, h, -1.15], [s * 2.56, h, 1.15], 0.035, { seg: 6 }), tube(RUST, [s * 1.6, h, -1.15], [s * 2.56, h, -1.15], 0.035, { seg: 6 }), tube(RUST, [s * 1.6, h, 1.15], [s * 2.56, h, 1.15], 0.035, { seg: 6 }));
    for (let i = 0; i < 5; i++) base.push(tube(RUST, [s * 2.56, 0.92, -1.15 + i * 0.575], [s * 2.56, 1.66, -1.15 + i * 0.575], 0.035, { seg: 6 }));
  }
  const H = TREBUCHET.axle, yaw = [cyl(P.gun, 1.42, 0.16, { at: [0, 2.24, 0], bevel: 0.05, seg: 30 }), cyl(P.steel, 0.15, 2.5, { axis: 'x', at: [0, H, 0], bevel: 0.03, seg: 16 }),
    // The winch that hauls the arm down, and the padded stop it hits.
    cyl(P.gun, 0.26, 1.9, { axis: 'x', at: [0, 2.72, 1.1], bevel: 0.04, seg: 16 }), tube(P.gun, [-1.05, 3.9, -0.62], [1.05, 3.9, -0.62], 0.08)];
  for (const s of [-1, 1]) {
    yaw.push(tube(P.olive, [s * 1.18, 2.3, -1.25], [s * 1.08, H + 0.1, -0.05], 0.125), tube(P.olive, [s * 1.18, 2.3, 1.25], [s * 1.08, H + 0.1, 0.05], 0.125),
      tube(P.oliveDark, [s * 1.14, 3.5, -0.72], [s * 1.14, 3.5, 0.72], 0.075), tube(P.oliveDark, [s * 1.16, 2.5, -1.1], [s * 1.12, 4.3, 0.36], 0.05),
      cyl(P.gun, 0.34, 0.24, { axis: 'x', at: [s * 1.14, H, 0], bevel: 0.06, seg: 20 }), cyl(P.brass, 0.14, 0.32, { axis: 'x', at: [s * 1.16, H, 0], bevel: 0.03 }));
  }
  for (const x of [-0.66, 0, 0.66]) yaw.push(capsule(P.bag, 0.17, 0.3, { axis: 'x', at: [x, 3.9, -0.62], seg: 9 }));

  // Origin on the axle, the long end along +Z. A lamp post, by the look of it, with an engine on the short end.
  const L = TREBUCHET.arm, arm = [
    box(P.olive, 0.42, 0.5, 3.6, { at: [0, 0, 0.1], bevel: 0.08 }), tube(P.steel, [0, 0.02, 1.4], [0, 0.02, L - 0.7], 0.17, { r2: 0.11, seg: 12 }),
    tube(P.gun, [0, 0.62, 0], [0, 0.12, L - 1.4], 0.026, { seg: 5 }), tube(P.gun, [0, 0.62, 0], [0, 0.3, -1.5], 0.026, { seg: 5 }), tube(P.gun, [0, 0.1, 0], [0, 0.66, 0], 0.06),
    cyl(P.gun, 0.33, 0.6, { axis: 'x', bevel: 0.05, seg: 18 }),
    // Truck engine, block, heads and pan, chained to a slab.
    box(IRON, 1.15, 0.95, 1.15, { at: [0, -0.05, -2.05], bevel: 0.1 }), box(P.concrete, 1.35, 0.5, 1.25, { at: [0, -0.72, -2.05], bevel: 0.1 }),
    box(RED, 0.36, 0.26, 1.1, { at: [-0.34, 0.5, -2.05], rot: [0, 0, 0.35], bevel: 0.05 }), box(RED, 0.36, 0.26, 1.1, { at: [0.34, 0.5, -2.05], rot: [0, 0, -0.35], bevel: 0.05 }),
    cyl(P.steel, 0.36, 0.12, { axis: 'z', at: [0, -0.02, -2.7], bevel: 0.03, seg: 18 }), box(P.yellow, 1.38, 0.12, 0.2, { at: [0, -0.72, -2.6], bevel: 0.03 })];
  for (const z of [0.7, 2.2, 3.4, 4.6]) arm.push(cyl(P.brass, 0.21, 0.12, { axis: 'z', at: [0, 0.02, z], bevel: 0.03, seg: 14 }));
  for (const z of [-2.4, -1.75]) arm.push(torus(P.steel, 0.8, 0.045, { axis: 'z', at: [0, -0.25, z], seg: 22 }));
  // An excavator's bucket at the far end.
  const bz = BUCKET[2];
  arm.push(box(P.yellow, 1.16, 0.09, 1.05, { at: [0, -0.06, bz], bevel: 0.03 }), box(P.yellow, 1.16, 0.62, 0.09, { at: [0, 0.2, bz + 0.5], rot: [0.2, 0, 0], bevel: 0.03 }),
    box(P.yellow, 1.16, 0.34, 0.09, { at: [0, 0.08, bz - 0.5], rot: [-0.3, 0, 0], bevel: 0.03 }));
  for (const s of [-1, 1]) arm.push(box(P.yellow, 0.08, 0.5, 1.02, { at: [s * 0.56, 0.16, bz], bevel: 0.025 }));
  for (let i = 0; i < 4; i++) arm.push(box(P.steel, 0.14, 0.24, 0.07, { at: [-0.42 + i * 0.28, 0.58, bz + 0.58], rot: [0.3, 0, 0], bevel: 0.02 }));
  return { base: merge(base), yaw: merge(yaw), arm: merge(arm) };
}

/** What it throws, about a metre across: 0 rubble, 1 a bundle of scrap, 2 what is left of something big. */
export function loadGeometries() {
  const rubble = [box(P.concrete, 0.78, 0.6, 0.66, { rot: [0.3, 0.4, 0.2], bevel: 0.09 }), box(P.concreteDark, 0.5, 0.44, 0.52, { at: [0.32, 0.22, -0.16], rot: [0.7, 0.2, 0.9], bevel: 0.07 }),
    box(P.concrete, 0.46, 0.36, 0.5, { at: [-0.34, -0.16, 0.2], rot: [0.2, 1.1, 0.5], bevel: 0.06 })];
  for (const [a, b] of [[[0.2, 0.2, 0.1], [0.72, 0.62, 0.3]], [[-0.2, 0.1, -0.1], [-0.7, 0.42, -0.36]], [[0, -0.1, 0.2], [0.16, -0.3, 0.74]]]) rubble.push(tube(RUST, a, b, 0.028, { seg: 5 }));
  const bundle = [box(IRON, 0.62, 0.52, 0.8, { rot: [0.1, 0.3, 0.1], bevel: 0.1 })];
  for (let i = 0; i < 6; i++) bundle.push(box(i % 3 ? BONE : P.brass, 0.52, 0.06, 0.46, { at: [Math.cos(i * 1.05) * 0.34, Math.sin(i * 1.05) * 0.3, (i % 3 - 1) * 0.24], rot: [i * 0.4, i * 0.7, i * 1.05 + 1.57], bevel: 0.02 }));
  bundle.push(tube(P.brass, [-0.5, 0.1, -0.5], [0.4, 0.3, 0.6], 0.06), tube(P.steel, [0.4, -0.2, -0.6], [-0.3, 0.2, 0.62], 0.05), torus(P.steel, 0.5, 0.03, { axis: 'z', at: [0, 0, 0.2], seg: 18 }), torus(P.steel, 0.5, 0.03, { axis: 'z', at: [0, 0, -0.2], seg: 18 }));
  const hulk = [box(BONE, 1.15, 0.95, 0.9, { bevel: 0.24, seg: 2 }), box(IRON, 0.9, 0.6, 1.1, { at: [0, -0.2, 0], bevel: 0.12 }), box(SOOT, 0.7, 0.5, 0.1, { at: [0.06, 0.12, -0.44], rot: [0, 0, 0.2], bevel: 0.03 }),
    tube(IRON, [0.5, -0.1, 0], [1.0, -0.62, 0.2], 0.15), tube(P.steel, [-0.5, 0.1, 0], [-0.98, 0.42, -0.24], 0.1)];
  for (let i = 0; i < 4; i++) hulk.push(tube(P.brass, [-0.36 + i * 0.24, 0.3, 0.3], [-0.44 + i * 0.28, 0.86 + (i % 2) * 0.24, 0.42], 0.075, { seg: 9 }));
  return [merge(rubble), merge(bundle), merge(hulk)];
}

export const BUILDERS = { springplate, thresher, wreckarm, trebuchet };
