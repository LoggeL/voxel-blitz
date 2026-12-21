// Geometry of BASILICA (basilica.js): hull, drawbridge, furnace, guns, howitzer, running gear, and the measures its pose needs.
import { kit as K } from '../kit.js';

const { THREE } = K;
const PI = Math.PI, TAU = PI * 2;
export const SIDES = [['L', -1], ['R', 1]];

// Running gear, shared by build() and pose().
export const AXLE_Y = 1.78, AXLE_Z = 8.15, R_IN = 1.5, R_OUT = 1.66, TRACK_X = 4.95, TRACK_W = 2.62;
export const WRAP = 7, STEP = PI / WRAP, LINK = R_OUT * STEP;
export const RUN = Math.round(AXLE_Z * 2 / LINK);
// Guns and howitzer: turning centre of the housing and of the barrels, model space at rest.
export const GUN_X = 4.55, GUN_Y = 11.35, GUN_Z = -8.1, GUN_SEAT = 10.1;
export const HOW_Y = 12.7, HOW_Z = 5.3, HOW_SEAT = 11.25, HOW_REST = 0.3;
export const SILL_Y = 1.75, SILL_Z = -9.98, DROP = 1.93;
/** Bell axle; anchors of the bridge chains (right side) and where they hold the bridge, metres above its sill. */
export const BELL = [0, 12.35, -4.7], CHAIN = [1.75, 7.35, -9.9], CHAIN_HOLD = 3.95;
/** Length of a chain with the bridge down. */
export const CHAIN_M = Math.hypot(SILL_Y + CHAIN_HOLD * Math.cos(DROP) - CHAIN[1], SILL_Z - CHAIN_HOLD * Math.sin(DROP) - CHAIN[2]);
const CHAIN_LINKS = 22;
export const STACKS = [[-2.55, 10.0], [-1.55, 10.3], [1.55, 10.3], [2.55, 10.0]];

export function build(kit) {
  const { geo } = kit;
  const box = (w, h, d, o = {}) => geo.box(w, h, d, { bevel: 0, ...o });
  const slab = (w, h, d, o = {}) => geo.box(w, h, d, { bevel: Math.min(w, h, d) * 0.16, ...o });
  const lamp = (w, h, o = {}) => geo.box(w, h, o.d ?? 0.14, { mat: 'amber', bevel: 0, ...o });
  const cross = (size, o = {}) => {
    const t = size * 0.2, d = o.d ?? size * 0.12;
    const g = kit.merge([box(t, size, d, { mat: o.mat ?? 'brass' }), box(size * 0.64, t, d, { mat: o.mat ?? 'brass', at: [0, size * 0.16, 0] })]);
    if (o.rot) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(o.rot[0], o.rot[1], o.rot[2], 'YXZ')));
    if (o.at) g.translate(o.at[0], o.at[1], o.at[2]);
    return g;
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
  const extrude = (shape, depth, o, curve = 5) => {
    const bevel = o.bevel ?? 0;
    const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: curve, steps: 1 });
    g.translate(0, 0, -depth / 2);
    g.deleteAttribute('uv');
    g.clearGroups();
    g.userData.mat = o.mat ?? 'ceramic';
    const out = kit.merge([g]);
    if (o.rot) out.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(o.rot[0], o.rot[1], o.rot[2], 'YXZ')));
    if (o.at) out.translate(o.at[0], o.at[1], o.at[2]);
    return out;
  };
  /** A pointed arch slab on y 0 (hollow with o.frame). */
  const arch = (w, h, d, o = {}) => {
    const point = o.point ?? 0.6, shape = archPath(new THREE.Shape(), w, h, point, 0);
    if (o.frame) shape.holes.push(archPath(new THREE.Path(), w, h, point, o.frame));
    return extrude(shape, d, o, o.curve ?? 4);
  };
  /** A lit lancet window in a brass frame, facing -Z before o.ry turns it. */
  const lancet = (w, h, at, ry, frame = 0.14) => [
    arch(w, h, 0.26, { mat: 'brass', frame, point: 0.8, rot: [0, ry, 0], at, curve: 3 }),
    arch(w - frame, h - frame * 0.6, 0.14, { mat: 'amber', point: 0.8, rot: [0, ry, 0], at: [at[0], at[1] + frame * 0.5, at[2]], curve: 3 }),
  ];
  const pinnacle = (x, y, z, r, h) => [
    geo.lathe([[r, 0], [r, h * 0.42], [r * 1.3, h * 0.49], [r * 0.82, h * 0.57], [0.03, h * 0.9]], { at: [x, y, z], seg: 6 }),
    geo.cone(r * 0.32, h * 0.32, { at: [x, y + h * 0.95, z], seg: 4 }),
  ];

  // ---- hull: chassis, nave, aisles, west front, towers, drum, apse --------------------------------
  const wall = new THREE.Shape();
  wall.moveTo(-2.45, SILL_Y);
  wall.lineTo(-2.45, 6.75);
  wall.lineTo(2.45, 6.75);
  wall.lineTo(2.45, SILL_Y);
  wall.lineTo(2.3, SILL_Y);
  const door = archPath(new THREE.Path(), 4.6, 4.9, 0.55, 0).getPoints(8).slice(1, -1).reverse();
  for (const q of door) wall.lineTo(q.x, q.y + SILL_Y);
  wall.lineTo(-2.45, SILL_Y);
  const spandrel = extrude(wall, 0.6, { mat: 'shade', at: [0, 0, -9.42] }, 7);
  const hull = [
    // gunmetal keel between the tracks
    geo.box(7.3, 3.4, 15.6, { mat: 'steel', at: [0, 2.6, 1.5], bevel: 0.5 }),
    box(7.5, 0.3, 15.4, { mat: 'brass', at: [0, 4.2, 1.5] }),
    // nave
    geo.box(7.1, 4.9, 15.2, { at: [0, 6.45, 1.55], bevel: 0.45 }),
    box(7.3, 0.3, 15.0, { mat: 'brass', at: [0, 8.85, 1.55] }),
    // vault roof up to the drum, with ribs
    arch(6.9, 1.9, 8.2, { mat: 'steel', point: 0.5, at: [0, 8.85, -2.0], curve: 7 }),
    geo.cyl(0.15, 8.2, { mat: 'brass', axis: 'z', at: [0, 10.72, -2.0], seg: 8 }),
    // west front: piers, lintel, gable
    slab(1.25, 7.9, 3.5, { at: [-2.98, 4.85, -8.0] }),
    slab(1.25, 7.9, 3.5, { at: [2.98, 4.85, -8.0] }),
    slab(4.8, 2.15, 3.5, { at: [0, 7.72, -8.0] }),
    box(4.7, 0.95, 0.3, { mat: 'steel', at: [0, 7.45, -9.78] }),
    lamp(3.6, 0.2, { at: [0, 7.45, -9.97] }),
    box(4.8, 0.85, 3.4, { mat: 'steel', at: [0, 1.32, -7.95] }),
    arch(7.0, 4.75, 0.85, { point: 1, at: [0, 8.2, -9.35], curve: 9 }),
    arch(7.35, 5.05, 0.45, { mat: 'brass', frame: 0.28, point: 1, at: [0, 8.1, -9.55], curve: 9 }),
    cross(1.9, { at: [0, 14.0, -9.35], d: 0.28 }),
    geo.cyl(0.14, 0.9, { mat: 'brass', at: [0, 12.95, -9.35], seg: 6 }),
    // the gate's frame, the wall around its point, and the furnace room behind it
    arch(5.45, 5.6, 0.55, { mat: 'brass', frame: 0.34, point: 0.55, at: [0, 1.5, -9.82], curve: 7 }),
    spandrel,
    box(4.8, 5.0, 0.3, { mat: 'dark', at: [0, 4.2, -6.35] }),
    box(0.2, 4.9, 3.2, { mat: 'dark', at: [-2.3, 4.2, -7.9] }),
    box(0.2, 4.9, 3.2, { mat: 'dark', at: [2.3, 4.2, -7.9] }),
    box(4.6, 0.12, 3.2, { mat: 'flame', tint: 0.6, at: [0, 1.79, -7.95] }),
    box(4.6, 0.2, 3.2, { mat: 'dark', at: [0, 6.6, -7.95] }),
    // rose window over the gate
    geo.cyl(0.98, 0.16, { mat: 'amber', axis: 'z', at: [0, 9.35, -9.84], seg: 20 }),
    geo.torus(1.02, 0.13, { axis: 'z', at: [0, 9.35, -9.9], seg: 20, tubeSeg: 4 }),
    geo.torus(0.38, 0.09, { axis: 'z', at: [0, 9.35, -9.94], seg: 10, tubeSeg: 3 }),
  ];
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * TAU;
    hull.push(geo.tube([Math.cos(a) * 0.38, 9.35 + Math.sin(a) * 0.38, -9.94], [Math.cos(a) * 1.0, 9.35 + Math.sin(a) * 1.0, -9.94], 0.055, { mat: 'brass', seg: 4 }));
  }
  for (let i = 0; i < 5; i++) {
    const z = -5.2 + i * 1.55;
    hull.push(arch(7.15, 2.05, 0.28, { mat: 'brass', frame: 0.22, point: 0.5, at: [0, 8.82, z], curve: 6 }));
  }
  // the portal steps back in three orders, a hooded sentinel in a niche on each pier
  for (let i = 0; i < 3; i++) hull.push(arch(5.75 + i * 0.42, 5.85 + i * 0.36, 0.3, { mat: i === 1 ? 'dark' : 'ceramic', frame: 0.24, point: 0.55, at: [0, 1.42, -9.95 + i * 0.1], curve: 7 }));
  for (const s of [-1, 1]) {
    const x = s * 2.98, z = -9.98;
    hull.push(slab(1.1, 0.34, 0.9, { mat: 'brass', at: [x, 4.35, z + 0.1] }),
      geo.cone(0.34, 0.7, { mat: 'brass', rot: [PI, 0, 0], at: [x, 3.85, z + 0.15], seg: 6 }),
      geo.lathe([[0.42, 0], [0.36, 0.5], [0.25, 1.3], [0.34, 1.62], [0.24, 1.86], [0.02, 1.95]], { mat: 'ceramic', scale: [1, 1, 0.8], at: [x, 4.5, z], seg: 9 }),
      geo.lathe([[0.25, 0], [0.27, 0.28], [0.18, 0.55], [0.02, 0.72]], { mat: 'ceramic', at: [x, 6.25, z], seg: 9 }),
      geo.sphere(0.17, { mat: 'dark', at: [x, 6.5, z - 0.16], scale: [0.9, 1.2, 0.7], seg: [8, 6] }),
      box(0.2, 0.05, 0.06, { mat: 'amber', at: [x, 6.53, z - 0.28] }),
      geo.tube([x, 4.55, z - 0.42], [x, 6.15, z - 0.36], 0.055, { mat: 'brass', seg: 5 }),
      cross(0.5, { at: [x, 6.2, z - 0.4], d: 0.08 }),
      [1, -1].map(q => geo.limb([x + q * 0.3, 5.95, z], [x + q * 0.06, 5.45, z - 0.36], 0.12, { mat: 'ceramic', r2: 0.09, seg: 6 })),
      [1, -1].map(q => geo.plate(0.34, 1.7, 0.07, { mat: 'shade', at: [x + q * 0.4, 5.75, z + 0.28], rot: [0, 0, -q * 0.16] })),
      arch(1.12, 2.9, 0.4, { mat: 'brass', frame: 0.13, point: 0.9, at: [x, 4.45, z + 0.3], curve: 5 }));
  }
  // blind tracery in the gable, crockets up its flanks
  for (const s of [-1, 1]) {
    hull.push(lancet(0.72, 1.75, [s * 1.95, 8.75, -9.82], 0, 0.12), lancet(0.5, 1.0, [s * 1.0, 10.6, -9.82], 0, 0.1));
    for (const [x, y] of [[3.35, 10.05], [2.75, 11.15], [1.9, 12.0], [0.98, 12.65]]) hull.push(geo.cone(0.17, 0.62, { mat: 'brass', at: [s * x, y, -9.45], rot: [0, 0, -s * 0.75], seg: 4 }));
  }
  // belfry on the ridge
  for (const s of [-1, 1]) hull.push(geo.tube([s * 0.95, 10.1, -4.7], [s * 0.82, 12.35, -4.7], 0.17, { mat: 'ceramic', seg: 6 }), geo.cone(0.16, 0.7, { mat: 'brass', at: [s * 0.95, 13.2, -4.7], seg: 5 }));
  hull.push(arch(2.35, 1.0, 1.0, { mat: 'steel', point: 0.9, at: [0, 12.3, -4.7], curve: 5 }), arch(2.5, 1.12, 0.3, { mat: 'brass', frame: 0.16, point: 0.9, at: [0, 12.26, -4.7], curve: 5 }),
    geo.cone(0.12, 0.8, { mat: 'brass', at: [0, 13.7, -4.7], seg: 5 }));
  // prow: a plough of two blades with teeth, low enough for the bridge to fall over it
  for (const s of [-1, 1]) {
    hull.push(geo.box(3.9, 1.05, 0.42, { mat: 'steel', bevel: 0.12, at: [s * 1.78, 0.66, -10.4], rot: [-0.22, -s * 0.24, 0] }),
      box(3.9, 0.13, 0.5, { mat: 'brass', at: [s * 1.78, 1.16, -10.32], rot: [-0.22, -s * 0.24, 0] }),
      geo.tube([s * 2.7, 0.8, -8.6], [s * 2.7, 0.7, -10.2], 0.24, { mat: 'steel', seg: 7 }));
  }
  hull.push(geo.box(7.0, 1.15, 1.2, { mat: 'steel', at: [0, 0.95, -9.55], bevel: 0.3 }));
  for (let i = -3; i <= 3; i++) hull.push(geo.cone(0.34, 1.25, { mat: 'brass', axis: 'z', scale: [1, 1, -1], rot: [-0.25, 0, 0], at: [i * 1.02, 0.62, -11.1 + Math.abs(i) * 0.26], seg: 4 }));

  // drum for the howitzer
  hull.push(
    geo.cyl(3.15, 2.45, { mat: 'ceramic', seg: 8, at: [0, 9.9, HOW_Z], bevel: 0.22 }),
    geo.cyl(3.28, 0.26, { mat: 'brass', seg: 8, at: [0, 11.02, HOW_Z] }),
    geo.cyl(3.28, 0.26, { mat: 'brass', seg: 8, at: [0, 8.95, HOW_Z] }),
    geo.cyl(1.9, 0.3, { mat: 'dark', seg: 14, at: [0, 11.2, HOW_Z] }),
  );
  for (let i = 0; i < 8; i++) {
    const a = (i + 0.5) / 8 * TAU, r = 2.92;
    hull.push(lancet(0.95, 1.55, [Math.sin(a) * r, 9.2, HOW_Z + Math.cos(a) * r], a + PI, 0.13));
  }

  // the halo over the stern
  const HALO_Y = 12.0, HALO_Z = 9.05, HALO_R = 3.25;
  hull.push(geo.torus(HALO_R, 0.2, { axis: 'z', at: [0, HALO_Y, HALO_Z], seg: 40, tubeSeg: 5 }),
    geo.torus(HALO_R - 0.42, 0.09, { mat: 'amber', axis: 'z', at: [0, HALO_Y, HALO_Z], seg: 40, tubeSeg: 3 }));
  for (let i = 0; i < 12; i++) {
    const a = i / 12 * TAU, long = i % 3 === 0, r1 = HALO_R + (long ? 1.05 : 0.6), c = Math.cos(a), q = Math.sin(a);
    if (HALO_Y + q * r1 < 9) continue;
    hull.push(geo.tube([c * HALO_R, HALO_Y + q * HALO_R, HALO_Z], [c * r1, HALO_Y + q * r1, HALO_Z], long ? 0.14 : 0.1, { mat: 'brass', r2: 0.03, seg: 5 }));
  }
  for (const x of [-2.3, 2.3]) hull.push(geo.tube([x, 8.6, 8.9], [x * 0.98, HALO_Y - 2.3, HALO_Z], 0.2, { mat: 'steel', seg: 6 }));
  for (const a of [-0.62, 0, 0.62]) {
    if (a === 0) continue;
    hull.push(lancet(0.9, 2.3, [Math.sin(a) * 3.55, 5.2, 9.1 + Math.cos(a) * 1.22], Math.atan2(Math.sin(a) / 3.5, Math.cos(a) / 1.19) + PI, 0.13));
  }

  // apse and organ-pipe exhausts
  hull.push(
    geo.cyl(3.5, 6.9, { mat: 'ceramic', scale: [1, 1, 0.34], at: [0, 5.3, 9.1], seg: 20, bevel: 0.3 }),
    geo.cyl(3.6, 0.3, { mat: 'brass', scale: [1, 1, 0.34], at: [0, 8.55, 9.1], seg: 20 }),
    geo.cyl(3.6, 0.3, { mat: 'brass', scale: [1, 1, 0.34], at: [0, 2.3, 9.1], seg: 20 }),
  );
  for (const [x, top] of STACKS) {
    const z = 9.9 - Math.abs(x) * 0.12;
    hull.push(geo.cyl(0.38, top - 5.2, { mat: 'brass', at: [x, (top + 5.2) / 2, z], seg: 10 }),
      geo.cone(0.38, 1.0, { mat: 'steel', rot: [PI, 0, 0], at: [x, 4.7, z], seg: 8 }),
      geo.torus(0.43, 0.1, { mat: 'ceramic', at: [x, top - 0.55, z], seg: 10, tubeSeg: 3 }),
      geo.cyl(0.3, 0.55, { mat: 'flame', r2: 0.12, at: [x, top + 0.18, z], seg: 8 }),
      lamp(0.36, 0.9, { at: [x, 6.3, z + 0.35] }));
  }
  [-0.75, -0.25, 0.25, 0.75].forEach((x, i) => {
    const top = 8.1 + (i % 3 ? 0.7 : 0);
    hull.push(geo.cyl(0.2, top - 5.4, { mat: 'brass', at: [x, (top + 5.4) / 2, 10.42], seg: 8 }), geo.cone(0.2, 0.6, { mat: 'steel', rot: [PI, 0, 0], at: [x, 5.1, 10.42], seg: 7 }),
      box(0.2, 0.16, 0.12, { mat: 'dark', at: [x, 5.85, 10.62] }));
  });
  hull.push(cross(1.7, { at: [0, 3.7, 10.35], d: 0.22 }));

  for (const [, s] of SIDES) {
    const out = s < 0 ? PI / 2 : -PI / 2;
    // aisle over the track, with its lean-to roof and lit lancets
    hull.push(
      geo.box(2.2, 2.75, 14.5, { at: [s * 4.62, 5.02, 1.3], bevel: 0.3 }),
      slab(2.55, 0.34, 14.7, { mat: 'steel', rot: [0, 0, -s * 0.42], at: [s * 4.62, 6.72, 1.3] }),
      box(2.34, 0.42, 14.3, { mat: 'steel', at: [s * 4.66, 3.86, 1.3] }),
      box(0.3, 0.26, 14.6, { mat: 'brass', at: [s * 5.75, 6.22, 1.3] }),
    );
    for (let i = 0; i < 5; i++) {
      const z = -4.7 + i * 2.55;
      if (i < 4) hull.push(lancet(1.15, 2.05, [s * 5.76, 3.95, z], out, 0.16));
      // clerestory
      hull.push(lancet(0.85, 1.5, [s * 3.6, 7.2, z + 0.4], out, 0.12));
      // buttress pier, flyer and pinnacle
      const bz = z + 1.28;
      if (bz > 7.6) continue;
      hull.push(slab(0.75, 3.7, 0.78, { at: [s * 5.85, 5.35, bz] }),
        geo.tube([s * 5.75, 6.9, bz], [s * 3.55, 8.75, bz], 0.24, { mat: 'ceramic', seg: 6 }),
        box(0.95, 0.26, 0.98, { mat: 'brass', at: [s * 5.85, 7.25, bz] }),
        pinnacle(s * 5.85, 7.3, bz, 0.38, 2.45));
    }
    // track fender
    hull.push(slab(2.95, 0.34, 19.3, { mat: 'steel', at: [s * TRACK_X, AXLE_Y + R_OUT + 0.32, 0] }),
      box(0.16, 0.2, 19.0, { mat: 'brass', at: [s * 6.42, AXLE_Y + R_OUT + 0.3, 0] }));
    // gun tower
    const tx = s * GUN_X, tz = GUN_Z;
    hull.push(
      geo.lathe([[0.02, 3.6], [1.3, 3.6], [1.3, 5.6], [1.42, 5.78], [1.42, 6.05], [1.18, 6.3], [1.18, 8.5], [1.3, 8.75], [1.55, 9.6], [1.55, GUN_SEAT], [0.02, GUN_SEAT]], { at: [tx, 0, tz], seg: 8 }),
      geo.torus(1.46, 0.12, { at: [tx, 5.9, tz], seg: 8, tubeSeg: 4 }),
      geo.torus(1.56, 0.13, { at: [tx, 9.7, tz], seg: 8, tubeSeg: 4 }),
      lamp(0.24, 1.5, { at: [tx, 7.45, tz - 1.12] }),
      lamp(0.24, 1.5, { rot: [0, PI / 2, 0], at: [tx + s * 1.12, 7.45, tz] }),
      lamp(0.22, 1.1, { at: [tx, 4.7, tz - 1.24] }),
      cross(1.0, { at: [tx, 9.0, tz - 1.42], d: 0.16 }),
    );
    // shafts up the tower, corbels under the gun ring
    for (let i = 0; i < 8; i++) {
      const a = (i + 0.5) / 8 * TAU, sn = Math.sin(a), cs = Math.cos(a);
      hull.push(geo.tube([tx + sn * 1.24, 6.2, tz + cs * 1.24], [tx + sn * 1.3, 8.7, tz + cs * 1.3], 0.09, { mat: 'shade', seg: 5 }),
        geo.cone(0.2, 0.75, { mat: 'brass', rot: [PI, 0, 0], at: [tx + sn * 1.48, 9.25, tz + cs * 1.48], seg: 5 }));
    }
    for (let i = 0; i < 4; i++) {
      const a = i / 4 * TAU + PI / 4;
      hull.push(pinnacle(tx + Math.sin(a) * 1.5, 8.7, tz + Math.cos(a) * 1.5, 0.22, 1.6));
    }
    // armour skirt over the road wheels
    for (let i = 0; i < 5; i++) {
      const z = -5.6 + i * 2.8;
      hull.push(slab(0.4, 2.15, 2.6, { mat: i % 2 ? 'shade' : 'ceramic', rot: [0, 0, s * 0.09], at: [s * 6.46, 2.42, z] }),
        box(0.16, 0.18, 2.62, { mat: 'brass', rot: [0, 0, s * 0.09], at: [s * 6.64, 3.3, z] }),
        box(0.14, 0.14, 2.62, { mat: 'steel', rot: [0, 0, s * 0.09], at: [s * 6.79, 1.5, z] }),
        arch(1.5, 1.45, 0.12, { mat: 'brass', frame: 0.11, point: 0.8, rot: [0, out, 0], at: [s * 6.71, 1.68, z], curve: 3 }),
        lamp(0.2, 0.62, { rot: [0, PI / 2, 0], at: [s * 6.7, 2.3, z] }),
        [-1.08, 1.08].map(q => geo.cyl(0.09, 0.12, { mat: 'brass', axis: 'x', at: [s * 6.7, 2.95, z + q], seg: 6 })));
    }
  }

  // ---- drawbridge: the gate, and once down the ramp --------------------------------------------------
  const ramp = [
    arch(4.72, 5.0, 0.42, { point: 0.55, bevel: 0.07, at: [0, SILL_Y, SILL_Z + 0.02], curve: 7 }),
    arch(4.4, 4.7, 0.16, { mat: 'brass', frame: 0.22, point: 0.55, at: [0, SILL_Y + 0.14, SILL_Z - 0.26], curve: 7 }),
    cross(2.3, { at: [0, SILL_Y + 2.45, SILL_Z - 0.3], d: 0.18 }),
    lamp(0.22, 1.7, { at: [-1.5, SILL_Y + 1.75, SILL_Z - 0.27] }),
    lamp(0.22, 1.7, { at: [1.5, SILL_Y + 1.75, SILL_Z - 0.27] }),
    geo.cyl(0.24, 4.9, { mat: 'brass', axis: 'x', at: [0, SILL_Y, SILL_Z], seg: 8 }),
  ];
  for (let i = 0; i < 7; i++) ramp.push(box(3.7, 0.16, 0.12, { mat: 'dark', at: [0, SILL_Y + 0.55 + i * 0.56, SILL_Z + 0.27] }));
  for (const x of [-1.95, 1.95]) ramp.push(box(0.2, 4.0, 0.14, { mat: 'steel', at: [x, SILL_Y + 2.1, SILL_Z + 0.28] }));

  // ---- furnace core and its gear ring ---------------------------------------------------------------
  const CY = 4.1, CZ = -7.6;
  const core = [geo.sphere(1.5, { mat: 'core', at: [0, CY, CZ], scale: [1.22, 1.2, 0.68], seg: [22, 14] })];
  for (const a of [-1.05, -0.52, 0, 0.52, 1.05]) {
    core.push(geo.torus(1.56, 0.085, { mat: 'brass', axis: 'z', scale: [Math.max(0.07, Math.abs(Math.sin(a))) * 1.22, 1.2, 1], at: [0, CY, CZ - Math.cos(a) * 1.04], seg: 18, tubeSeg: 3 }));
  }
  for (const y of [-0.9, 0, 0.9]) {
    const w = Math.sqrt(1 - (y / 1.8) ** 2);
    core.push(box(3.66 * w, 0.15, 0.18, { mat: 'brass', at: [0, CY + y, CZ - 1.04 * w] }));
  }
  const coreRing = [geo.torus(2.0, 0.15, { mat: 'steel', axis: 'z', at: [0, CY, -8.7], seg: 28, tubeSeg: 4 })];
  for (let i = 0; i < 16; i++) {
    const a = i / 16 * TAU;
    coreRing.push(box(0.3, 0.42, 0.26, { mat: i % 4 ? 'brass' : 'amber', rot: [0, 0, a], at: [-Math.sin(a) * 2.2, CY + Math.cos(a) * 2.2, -8.7] }));
  }

  // ---- tower guns -----------------------------------------------------------------------------------
  const gunHousing = s => {
    const x = s * GUN_X, z = GUN_Z, out = [
      geo.cyl(1.45, 0.34, { mat: 'steel', at: [x, GUN_SEAT + 0.17, z], seg: 16 }),
      geo.lathe([[0.02, 10.3], [1.38, 10.3], [1.48, 10.75], [1.42, 11.55], [1.12, 12.1], [0.6, 12.45], [0.02, 12.55]], { at: [x, 0, z], seg: 12 }),
      geo.torus(1.48, 0.11, { at: [x, 10.75, z], seg: 16, tubeSeg: 3 }),
      lamp(1.0, 0.16, { rot: [0.62, 0, 0], at: [x, 12.12, z - 1.08] }),
      geo.cone(0.16, 0.8, { at: [x, 12.8, z], seg: 6 }),
      cross(0.62, { rot: [-0.5, PI, 0], at: [x, 11.95, z + 1.2], d: 0.12 }),
      geo.torus(1.02, 0.08, { axis: 'z', at: [x, 12.3, z + 0.75], seg: 20, tubeSeg: 4 }),
      [0.35, 0.95, PI / 2, PI - 0.95, PI - 0.35].map(a => geo.tube([x + Math.cos(a), 12.3 + Math.sin(a), z + 0.75], [x + Math.cos(a) * 1.4, 12.3 + Math.sin(a) * 1.4, z + 0.75], 0.07, { mat: 'brass', r2: 0.015, seg: 4 })),
    ];
    // The breech furnace shows through ports on the flanks and the back: what makes the gun a weak part.
    for (const a of [PI / 2, -PI / 2, 0, 2.35, -2.35]) {
      const sn = Math.sin(a), cs = Math.cos(a);
      out.push(box(0.78, 0.78, 0.3, { mat: 'core', rot: [0, a, 0], at: [x + sn * 1.38, 11.2, z + cs * 1.38] }),
        box(0.1, 0.86, 0.36, { mat: 'brass', rot: [0, a, 0], at: [x + sn * 1.42, 11.2, z + cs * 1.42] }),
        box(0.9, 0.1, 0.36, { mat: 'brass', rot: [0, a, 0], at: [x + sn * 1.42, 11.2, z + cs * 1.42] }));
    }
    return out;
  };
  const gunBarrels = s => {
    const x = s * GUN_X, y = GUN_Y, z = GUN_Z, out = [
      geo.cyl(0.66, 2.3, { mat: 'steel', axis: 'x', at: [x, y, z - 1.05], seg: 12 }),
      geo.box(2.05, 1.05, 0.5, { mat: 'ceramic', bevel: 0.16, at: [x, y, z - 1.62] }),
    ];
    for (const b of [-0.56, 0.56]) out.push(
      geo.cyl(0.36, 1.2, { mat: 'brass', axis: 'z', at: [x + b, y, z - 1.95], seg: 10 }),
      geo.cyl(0.24, 2.5, { mat: 'steel', axis: 'z', at: [x + b, y, z - 3.45], seg: 10 }),
      geo.torus(0.3, 0.08, { mat: 'amber', axis: 'z', at: [x + b, y, z - 3.1], seg: 10, tubeSeg: 3 }),
      geo.cyl(0.33, 1.05, { mat: 'ceramic', axis: 'z', at: [x + b, y, z - 3.75], seg: 10, bevel: 0.05 }),
      geo.cyl(0.38, 0.72, { mat: 'brass', axis: 'z', at: [x + b, y, z - 4.45], seg: 10, bevel: 0.08 }),
      geo.cyl(0.19, 0.06, { mat: 'dark', axis: 'z', at: [x + b, y, z - 4.83], seg: 8 }));
    return out;
  };

  // ---- howitzer -------------------------------------------------------------------------------------
  const howitzer = [
    geo.cyl(2.3, 0.4, { mat: 'steel', at: [0, HOW_SEAT + 0.2, HOW_Z], seg: 16 }),
    geo.box(4.3, 2.0, 4.4, { at: [0, 12.5, HOW_Z + 0.35], bevel: 0.6 }),
    box(4.45, 0.22, 4.5, { mat: 'brass', at: [0, 11.78, HOW_Z + 0.35] }),
    slab(3.0, 0.42, 3.0, { mat: 'steel', at: [0, 13.6, HOW_Z + 0.55] }),
    cross(0.95, { at: [0, 13.72, HOW_Z + 1.75], d: 0.16 }),
  ];
  for (const s of [-1, 1]) {
    howitzer.push(box(0.3, 0.95, 2.5, { mat: 'core', at: [s * 2.12, 12.55, HOW_Z + 0.45] }),
      box(0.36, 1.05, 0.12, { mat: 'brass', at: [s * 2.18, 12.55, HOW_Z + 0.45] }),
      box(0.36, 0.12, 2.6, { mat: 'brass', at: [s * 2.18, 12.55, HOW_Z + 0.45] }),
      pinnacle(s * 1.95, 13.3, HOW_Z + 2.3, 0.2, 1.1));
  }
  howitzer.push(box(2.6, 0.95, 0.3, { mat: 'core', at: [0, 12.55, HOW_Z + 2.55] }),
    box(2.7, 0.12, 0.36, { mat: 'brass', at: [0, 12.55, HOW_Z + 2.6] }),
    box(0.12, 1.05, 0.36, { mat: 'brass', at: [0, 12.55, HOW_Z + 2.6] }));
  const howBarrels = [geo.cyl(0.75, 3.3, { mat: 'steel', axis: 'x', at: [0, HOW_Y, HOW_Z - 1.1], seg: 12 })];
  const tilt = (g, list) => {
    for (const part of [g].flat(Infinity)) {
      part.translate(0, -HOW_Y, -HOW_Z);
      part.rotateX(HOW_REST);
      part.translate(0, HOW_Y, HOW_Z);
      list.push(part);
    }
  };
  for (const b of [-1.12, 0, 1.12]) tilt([
    geo.cyl(0.46, 1.5, { mat: 'brass', axis: 'z', at: [b, HOW_Y, HOW_Z - 2.0], seg: 10 }),
    geo.cyl(0.33, 2.2, { mat: 'steel', axis: 'z', at: [b, HOW_Y, HOW_Z - 3.2], seg: 10 }),
    geo.torus(0.4, 0.09, { mat: 'amber', axis: 'z', at: [b, HOW_Y, HOW_Z - 3.0], seg: 10, tubeSeg: 3 }),
    geo.cyl(0.5, 0.6, { mat: 'brass', axis: 'z', at: [b, HOW_Y, HOW_Z - 4.2], seg: 10, bevel: 0.08 }),
    geo.cyl(0.28, 0.06, { mat: 'dark', axis: 'z', at: [b, HOW_Y, HOW_Z - 4.52], seg: 8 }),
  ], howBarrels);

  // ---- running gear ---------------------------------------------------------------------------------
  const belt = s => {
    const out = [], x = s * TRACK_X;
    out.push(box(TRACK_W - 0.5, R_IN * 2 - 0.1, AXLE_Z * 2, { mat: 'dark', tint: 0.75, at: [x, AXLE_Y, 0] }));
    for (const z of [-5.4, -2.7, 0, 2.7, 5.4]) {
      out.push(geo.cyl(1.12, 0.6, { mat: 'steel', axis: 'x', seg: 14, at: [s * 6.0, 1.38, z] }),
        geo.cyl(0.55, 0.2, { mat: 'brass', axis: 'x', seg: 10, at: [s * 6.36, 1.38, z] }));
    }
    return out;
  };
  const run = (s, top) => {
    const out = [], y = AXLE_Y + (top ? 1 : -1) * (R_OUT + 0.02);
    for (let i = 0; i < RUN; i++) {
      out.push(box(TRACK_W, 0.2, LINK * 0.78, { mat: 'steel', at: [s * TRACK_X, y, -AXLE_Z + LINK * (i + 0.5)] }),
        box(TRACK_W * 0.42, 0.1, LINK * 0.3, { mat: 'dark', at: [s * TRACK_X, y + (top ? 0.14 : -0.04), -AXLE_Z + LINK * (i + 0.5)] }));
    }
    return out;
  };
  const sprocket = (s, rear) => {
    const out = [], cz = rear ? AXLE_Z : -AXLE_Z;
    for (let j = 0; j < WRAP * 2; j++) {
      const a = (j + 0.5) * STEP, r = R_OUT + 0.02;
      out.push(box(TRACK_W, 0.2, LINK * 0.78, { mat: 'steel', rot: [a, 0, 0], at: [s * TRACK_X, AXLE_Y + Math.cos(a) * r, cz + Math.sin(a) * r] }));
    }
    out.push(geo.cyl(R_IN, TRACK_W + 0.1, { mat: 'steel', axis: 'x', seg: WRAP * 2, at: [s * TRACK_X, AXLE_Y, cz] }),
      geo.cyl(0.95, 0.3, { mat: 'brass', axis: 'x', seg: 14, at: [s * 6.38, AXLE_Y, cz] }),
      geo.cyl(0.42, 0.3, { mat: 'amber', axis: 'x', seg: 8, at: [s * 6.48, AXLE_Y, cz] }));
    for (let j = 0; j < 8; j++) {
      const a = j / 8 * TAU;
      out.push(box(0.2, 0.26, 0.26, { mat: 'dark', rot: [a, 0, 0], at: [s * 6.55, AXLE_Y + Math.cos(a) * 0.7, cz + Math.sin(a) * 0.7] }));
    }
    return out;
  };

  // ---- banners on the towers ------------------------------------------------------------------------
  const banner = s => {
    const shape = new THREE.Shape();
    shape.moveTo(-0.95, 0);
    shape.lineTo(0.95, 0);
    shape.lineTo(0.95, -4.3);
    shape.lineTo(0, -5.05);
    shape.lineTo(-0.95, -4.3);
    shape.lineTo(-0.95, 0);
    const x = s * (GUN_X + 1.62);
    return [extrude(shape, 0.08, { mat: 'cloth', rot: [0, PI / 2, 0], at: [x, 9.45, GUN_Z + 0.1] }, 2),
      cross(1.6, { rot: [0, PI / 2, 0], at: [x + s * 0.09, 7.35, GUN_Z + 0.1], d: 0.1 }),
      geo.cyl(0.1, 2.3, { mat: 'brass', axis: 'z', at: [x, 9.5, GUN_Z + 0.1], seg: 6 })];
  };

  // ---- bell, and the chains of the bridge (built at half the size they have when it is down, hanging)
  const bell = [
    geo.lathe([[0.02, 0], [0.2, -0.02], [0.3, -0.16], [0.36, -0.6], [0.5, -0.95], [0.6, -1.1], [0.5, -1.1], [0.32, -0.8], [0.02, -0.7]], { mat: 'brass', at: [0, BELL[1] - 0.12, BELL[2]], seg: 14 }),
    geo.cyl(0.09, 1.6, { mat: 'steel', axis: 'x', at: BELL, seg: 6 }),
    geo.tube([0, BELL[1] - 0.8, BELL[2]], [0, BELL[1] - 1.3, BELL[2]], 0.05, { mat: 'dark', seg: 5 }),
    geo.sphere(0.13, { mat: 'amber', at: [0, BELL[1] - 1.34, BELL[2]], seg: [8, 6] }),
  ];
  const chains = [];
  for (const s of [-1, 1]) for (let i = 0; i < CHAIN_LINKS; i++) {
    const wide = i % 2;
    chains.push(geo.box(wide ? 0.135 : 0.045, CHAIN_M / CHAIN_LINKS * 0.59, wide ? 0.045 : 0.135, { mat: i % 4 ? 'steel' : 'brass', bevel: 0, at: [s * CHAIN[0] / 2, CHAIN[1] - CHAIN_M / 2 * (i + 0.5) / CHAIN_LINKS, CHAIN[2]] }));
  }

  const parts = [
    { name: 'hull', parent: -1, pivot: [0, 4, 0], geometry: hull, shadow: true },
    { name: 'ramp', parent: 0, pivot: [0, SILL_Y, SILL_Z], geometry: ramp, shadow: true },
    { name: 'core', parent: 0, pivot: [0, CY, CZ], geometry: core, shadow: false },
    { name: 'coreRing', parent: 0, pivot: [0, CY, -8.7], geometry: coreRing, shadow: false },
    { name: 'gunL', parent: 0, pivot: [-GUN_X, GUN_SEAT, GUN_Z], geometry: gunHousing(-1), shadow: true },
    { name: 'gunLBarrels', parent: 4, pivot: [-GUN_X, GUN_Y, GUN_Z], geometry: gunBarrels(-1), shadow: true },
    { name: 'gunR', parent: 0, pivot: [GUN_X, GUN_SEAT, GUN_Z], geometry: gunHousing(1), shadow: true },
    { name: 'gunRBarrels', parent: 6, pivot: [GUN_X, GUN_Y, GUN_Z], geometry: gunBarrels(1), shadow: true },
    { name: 'howitzer', parent: 0, pivot: [0, HOW_SEAT, HOW_Z], geometry: howitzer, shadow: true },
    { name: 'howitzerBarrels', parent: 8, pivot: [0, HOW_Y, HOW_Z], geometry: howBarrels, shadow: true },
  ];
  for (const [tag, s] of SIDES) {
    parts.push({ name: `belt${tag}`, parent: -1, pivot: [s * TRACK_X, AXLE_Y, 0], geometry: belt(s), shadow: true },
      { name: `top${tag}`, parent: -1, pivot: [s * TRACK_X, AXLE_Y, 0], geometry: run(s, true), shadow: false },
      { name: `bottom${tag}`, parent: -1, pivot: [s * TRACK_X, AXLE_Y, 0], geometry: run(s, false), shadow: false },
      { name: `sprocket${tag}F`, parent: -1, pivot: [s * TRACK_X, AXLE_Y, -AXLE_Z], geometry: sprocket(s, false), shadow: true },
      { name: `sprocket${tag}R`, parent: -1, pivot: [s * TRACK_X, AXLE_Y, AXLE_Z], geometry: sprocket(s, true), shadow: true },
      { name: `banner${tag}`, parent: 0, pivot: [s * (GUN_X + 1.62), 9.5, GUN_Z + 0.1], geometry: banner(s), shadow: false });
  }
  parts.push({ name: 'bell', parent: 0, pivot: BELL.slice(), geometry: bell, shadow: false },
    { name: 'chains', parent: 0, pivot: [0, CHAIN[1], CHAIN[2]], geometry: chains, shadow: false });
  return { parts };
}
