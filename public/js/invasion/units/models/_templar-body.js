// Geometry of the TEMPLAR (models/templar.js poses it): a siege knight as broad as a door. Small great helm
// sunk between two pauldrons, furnace behind a portcullis in the chest, cathedral-door shield, rotary cannon with
// organ-pipe barrels in place of the right forearm, ammunition drum on the back.
import { CANNON } from '../../../../../shared/invasion/units/templar.js';

const PI = Math.PI;
// Landmarks, model space at rest (right side; the left one is mirrored).
export const HIP = [0.24, 1.3, 0], KNEE = [0.28, 0.74, -0.03], ANKLE = [0.3, 0.17, 0.03];
export const SHOULDER = [0.6, 2.2, 0.02], ELBOW = [0.77, 1.74, 0.08], HAND = [0.75, 1.3, -0.08];
export const PELVIS = [0, 1.32, 0], TORSO = [0, 1.5, 0], NECK = [0, 2.42, -0.1];
export const GUN = CANNON.elbow, MUZZLE = [GUN[0], GUN[1], GUN[2] - CANNON.reach];
/** Centre of the shield at rest and the grip on its inner side. */
export const SHIELD = [-0.3, 1.31, -0.89], GRIP = [-0.36, 1.72, -0.72];
export const FURNACE = [0, 1.9, -0.42], DRUM = [0, 1.88, 0.6];

export function build(kit) {
  const { geo, merge, mirror } = kit;
  const both = list => { const g = merge(list); return [g, mirror(g)]; };

  const pelvis = [
    geo.box(0.46, 0.24, 0.36, { mat: 'dark', at: [0, 1.32, 0], bevel: 0.08 }),
    geo.torus(0.31, 0.045, { at: [0, 1.45, 0], scale: [1.05, 1, 0.86], seg: 16, tubeSeg: 4 }),
    geo.plate(0.44, 0.2, 0.05, { at: [0, 1.34, 0.21], rot: [0.12, 0, 0], bend: -0.9 }),
    geo.cyl(0.075, 0.06, { mat: 'brass', axis: 'z', at: [0, 1.45, -0.29], seg: 10 }),
    geo.sphere(0.034, { mat: 'amber', at: [0, 1.45, -0.325], scale: [1, 1, 0.5], seg: [8, 5] }),
    both([
      geo.cyl(0.115, 0.1, { mat: 'brass', axis: 'x', at: [0.33, 1.3, 0], seg: 12 }),
      // hip lames
      geo.plate(0.34, 0.3, 0.045, { at: [0.385, 1.2, -0.02], rot: [0, -PI / 2, -0.2], bend: 0.9 }),
      geo.plate(0.3, 0.2, 0.04, { mat: 'shade', at: [0.2, 1.22, -0.235], rot: [0.16, -0.35, 0], bend: 0.7 }),
      geo.box(0.12, 0.18, 0.1, { mat: 'steel', at: [0.25, 1.34, 0.23], rot: [0, -0.5, 0], bevel: 0 }),
    ]),
  ];

  const [fx, fy, fz] = FURNACE;
  const torso = [
    geo.lathe([[0.001, 1.42], [0.25, 1.42], [0.275, 1.47], [0.235, 1.51], [0.28, 1.56], [0.24, 1.6], [0.3, 1.66], [0.001, 1.7]],
      { mat: 'dark', scale: [1.05, 1, 0.84], seg: 12 }),
    geo.lathe([[0.001, 1.62], [0.31, 1.64], [0.39, 1.76], [0.44, 1.95], [0.43, 2.14], [0.36, 2.3], [0.22, 2.4], [0.001, 2.41]],
      { mat: 'steel', scale: [1.05, 1, 0.76], seg: 14 }),
    both([
      // breast, belly and flank plates around the furnace
      geo.plate(0.36, 0.42, 0.06, { at: [0.3, 2.02, -0.3], rot: [0.1, -0.52, -0.06], bend: 0.6 }),
      geo.plate(0.3, 0.2, 0.05, { mat: 'shade', at: [0.27, 1.71, -0.27], rot: [-0.16, -0.6, 0.12], bend: 0.7 }),
      geo.plate(0.4, 0.5, 0.05, { mat: 'shade', at: [0.44, 1.95, 0.03], rot: [0, -PI / 2, 0.05], bend: 0.9 }),
      geo.plate(0.3, 0.4, 0.05, { at: [0.27, 2.08, 0.3], rot: [0, PI + 0.5, 0], bend: 0.6 }),
      // high collar that the helm sits in
      geo.plate(0.34, 0.24, 0.045, { at: [0.21, 2.44, -0.05], rot: [0, -1.1, -0.18], bend: 0.9 }),
      // gorget plates over the breast
      geo.plate(0.3, 0.17, 0.045, { at: [0.17, 2.3, -0.27], rot: [0.55, -0.42, 0], bend: 0.6 }),
      // exhaust pipes
      geo.cyl(0.05, 0.5, { mat: 'brass', at: [0.3, 2.42, 0.36], rot: [0.12, 0, -0.1], seg: 8, open: true }),
      geo.cyl(0.042, 0.38, { mat: 'brass', at: [0.41, 2.32, 0.31], rot: [0.12, 0, -0.16], seg: 8, open: true }),
      geo.torus(0.05, 0.013, { at: [0.325, 2.665, 0.39], rot: [0.12, 0, -0.1], seg: 8, tubeSeg: 3 }),
      geo.cyl(0.036, 0.02, { mat: 'amber', at: [0.322, 2.64, 0.387], rot: [0.12, 0, -0.1], seg: 8 }),
      geo.tube([0.24, 1.78, 0.34], [0.3, 2.2, 0.35], 0.045, { mat: 'dark', seg: 7 }),
    ]),
    // furnace: gothic mouth, coal bed, grille bars; the portcullis is a part of its own
    geo.arch(0.52, 0.6, 0.12, { mat: 'steel', at: [fx, fy - 0.29, fz + 0.07], bevel: 0, point: 0.75 }),
    geo.arch(0.52, 0.6, 0.1, { mat: 'brass', frame: 0.045, at: [fx, fy - 0.29, fz + 0.0], bevel: 0, point: 0.75 }),
    geo.arch(0.38, 0.46, 0.05, { mat: 'core', at: [fx, fy - 0.22, fz + 0.005], bevel: 0, point: 0.75 }),
    [-0.1, 0, 0.1].map(x => geo.cyl(0.013, 0.42 - Math.abs(x), { mat: 'dark', at: [fx + x, fy - 0.01 - Math.abs(x) * 0.3, fz - 0.03], seg: 5 })),
    geo.torus(0.24, 0.05, { at: [0, 2.4, -0.04], scale: [1, 1, 0.9], seg: 14, tubeSeg: 4 }),
    geo.cyl(0.13, 0.12, { mat: 'dark', at: [0, 2.42, -0.06], seg: 12 }),
  ];
  const shutter = [
    geo.arch(0.4, 0.48, 0.05, { at: [fx, fy - 0.23, fz - 0.07], bevel: 0, point: 0.75 }),
    [-0.12, 0, 0.12].map(x => geo.box(0.028, 0.44 - Math.abs(x) * 1.1, 0.03, { mat: 'brass', at: [fx + x, fy - 0.02 - Math.abs(x) * 0.5, fz - 0.105], bevel: 0 })),
    [-0.1, 0.05].map(y => geo.box(0.36, 0.028, 0.03, { mat: 'brass', at: [fx, fy + y, fz - 0.105], bevel: 0 })),
  ];

  const head = [
    // flat-topped great helm, a keel down the face
    geo.lathe([[0.001, 2.42], [0.125, 2.43], [0.155, 2.5], [0.16, 2.66], [0.142, 2.78], [0.07, 2.83], [0.001, 2.835]], { at: [0, 0, -0.14], scale: [0.95, 1, 1.12], seg: 16 }),
    geo.box(0.03, 0.4, 0.05, { mat: 'brass', at: [0, 2.6, -0.315], bevel: 0 }),
    geo.slit(0.115, 0.026, { mat: 'core', at: [0.074, 2.655, -0.298], rot: [0, -0.42, 0], d: 0.03 }),
    geo.slit(0.115, 0.026, { mat: 'core', at: [-0.074, 2.655, -0.298], rot: [0, 0.42, 0], d: 0.03 }),
    geo.torus(0.152, 0.016, { at: [0, 2.72, -0.14], scale: [0.96, 1, 1.12], seg: 14, tubeSeg: 3 }),
    geo.torus(0.158, 0.018, { at: [0, 2.475, -0.14], scale: [0.95, 1, 1.12], seg: 14, tubeSeg: 3 }),
    both([0, 1, 2].map(i => geo.box(0.014, 0.05, 0.02, { mat: 'dark', at: [0.05 + i * 0.03, 2.55, -0.313 + i * 0.012], rot: [0, -0.4, 0], bevel: 0 }))),
    // crown of short spires
    [-1, 0, 1].map(i => geo.cone(0.022, i ? 0.09 : 0.14, { at: [i * 0.075, i ? 2.835 : 2.86, -0.14 - (i ? 0 : 0.02)], seg: 6 })),
  ];

  const [dx, dy, dz] = DRUM;
  const drum = [
    geo.cyl(0.33, 0.6, { mat: 'brass', axis: 'x', at: DRUM, seg: 16, bevel: 0.03 }),
    [-0.27, -0.09, 0.09, 0.27].map(x => geo.torus(0.335, 0.026, { mat: 'steel', axis: 'x', at: [dx + x, dy, dz], seg: 16, tubeSeg: 3 })),
    // live rounds glowing through the slots, and both end caps
    [-0.18, 0, 0.18].map(x => [-0.7, -0.2, 0.3, 0.8].map(a => geo.box(0.085, 0.09, 0.03, { mat: 'core', bevel: 0,
      at: [dx + x, dy + Math.sin(a) * 0.332, dz + Math.cos(a) * 0.332], rot: [-a, 0, 0] }))),
    both([
      geo.cyl(0.2, 0.05, { mat: 'core', axis: 'x', at: [dx + 0.31, dy, dz], seg: 14 }),
      geo.torus(0.21, 0.03, { mat: 'steel', axis: 'x', at: [dx + 0.32, dy, dz], seg: 14, tubeSeg: 3 }),
      geo.box(0.02, 0.4, 0.05, { mat: 'steel', at: [dx + 0.345, dy, dz], bevel: 0 }),
    ]),
    geo.box(0.42, 0.3, 0.2, { mat: 'steel', at: [0, 1.86, 0.32], bevel: 0 }),
    // the belt, out of the drum and round under the right arm into the breech
    ...belt(geo),
  ];

  const upperPlates = [
    // three overlapping lames, the top one with a raised gothic rib
    geo.sphere(0.36, { mat: 'ceramic', at: [0.67, 2.26, 0.02], scale: [0.92, 0.72, 1.08], rot: [0, 0, -0.34], seg: [14, 5], theta: [0, 1.62] }),
    geo.torus(0.352, 0.028, { at: [0.665, 2.25, 0.02], scale: [0.92, 1, 1.08], rot: [0, 0, -0.34], seg: 16, tubeSeg: 3 }),
    geo.torus(0.365, 0.03, { axis: 'x', arc: PI, at: [0.68, 2.255, 0.02], scale: [1, 0.72, 1.08], rot: [0, 0, -0.34], seg: 12, tubeSeg: 3 }),
    geo.cyl(0.355, 0.15, { mat: 'shade', at: [0.735, 2.14, 0.02], scale: [0.84, 1, 1], rot: [0, 0, -0.24], r2: 0.35, seg: 14, open: true }),
    geo.cyl(0.3, 0.15, { mat: 'ceramic', at: [0.77, 2.02, 0.02], scale: [0.8, 1, 0.98], rot: [0, 0, -0.14], r2: 0.33, seg: 14, open: true }),
    geo.tube(SHOULDER, ELBOW, 0.1, { mat: 'dark', seg: 9 }),
  ];
  const badge = side => merge([
    geo.box(0.05, 0.27, 0.03, { mat: 'brass', bevel: 0 }), geo.box(0.18, 0.05, 0.03, { mat: 'brass', bevel: 0, at: [0, 0.05, 0] }),
  ]).applyMatrix4(new kit.THREE.Matrix4().makeRotationFromEuler(new kit.THREE.Euler(0, -side * PI / 2, 0, 'YXZ')))
    .applyMatrix4(new kit.THREE.Matrix4().makeRotationZ(side * 0.28)).translate(side * 1.02, 2.27, 0.02);
  const upperR = [merge(upperPlates), badge(1),
    geo.cyl(0.12, 0.2, { mat: 'brass', axis: 'x', at: [0.76, 1.72, -0.02], seg: 12 })];
  const upperL = [mirror(merge(upperPlates)), badge(-1),
    // votive chain and tags on the shield arm
    geo.torus(0.05, 0.012, { mat: 'steel', axis: 'x', at: [-0.96, 2.02, 0.02], seg: 10, tubeSeg: 3 }),
    geo.box(0.02, 0.16, 0.09, { mat: 'cloth', at: [-0.965, 1.9, 0.02], bevel: 0 }),
    geo.cyl(0.105, 0.2, { mat: 'brass', axis: 'x', at: [-ELBOW[0], ELBOW[1], ELBOW[2]], seg: 12 })];
  const foreL = [mirror(merge([
    geo.tube(ELBOW, HAND, 0.07, { mat: 'dark', seg: 8 }),
    geo.limb([0.767, 1.66, 0.05], [0.755, 1.44, -0.03], 0.12, { mat: 'ceramic', r2: 0.095, seg: 12 }),
    geo.torus(0.095, 0.02, { at: [0.753, 1.4, -0.045], seg: 10, tubeSeg: 3 }),
    geo.box(0.15, 0.16, 0.15, { mat: 'dark', at: HAND, bevel: 0 }),
  ]))];

  const [gx, gy, gz] = GUN;
  const gun = [
    geo.box(0.26, 0.3, 0.42, { mat: 'steel', at: [gx, gy, gz - 0.12], bevel: 0.05 }),
    geo.cyl(0.165, 0.16, { mat: 'steel', axis: 'z', at: [gx, gy, gz - 0.38], seg: 14 }),
    geo.torus(0.165, 0.024, { axis: 'z', at: [gx, gy, gz - 0.46], seg: 14, tubeSeg: 3 }),
    // ceramic sleeve with a gothic cut-out over the barrels
    geo.box(0.32, 0.11, 0.5, { at: [gx, gy + 0.17, gz - 0.18], bevel: 0.045 }),
    geo.box(0.09, 0.3, 0.44, { at: [gx + 0.15, gy, gz - 0.15], bevel: 0.035 }),
    geo.box(0.07, 0.05, 0.62, { mat: 'steel', at: [gx, gy + 0.19, gz - 0.68], bevel: 0 }),
    geo.cone(0.05, 0.16, { mat: 'steel', axis: 'z', at: [gx, gy + 0.19, gz - 1.05], rot: [0, PI, 0], seg: 6 }),
    geo.torus(0.155, 0.02, { mat: 'steel', axis: 'z', at: [gx, gy, gz - 0.96], seg: 14, tubeSeg: 3 }),
    geo.box(0.035, 0.1, 0.06, { mat: 'steel', at: [gx, gy + 0.15, gz - 0.96], bevel: 0 }),
    // breech intake on the inner side, vents that show the heat
    geo.box(0.12, 0.2, 0.22, { mat: 'brass', at: [gx - 0.15, gy - 0.02, gz - 0.02], bevel: 0 }),
    [0, 1, 2, 3].map(i => geo.box(0.012, 0.17, 0.035, { mat: 'amber', at: [gx + 0.198, gy, gz - 0.02 - i * 0.075], bevel: 0 })),
    [0, 1, 2].map(i => geo.box(0.2, 0.012, 0.04, { mat: 'amber', at: [gx, gy + 0.227, gz - 0.06 - i * 0.1], bevel: 0 })),
    geo.box(0.08, 0.1, 0.3, { mat: 'dark', at: [gx, gy - 0.18, gz - 0.12], bevel: 0 }),
  ];
  const barrels = [
    geo.cyl(0.045, 0.86, { mat: 'dark', axis: 'z', at: [gx, gy, gz - 0.84], seg: 8 }),
    [0, 1, 2, 3, 4, 5].map(i => {
      const a = i / 6 * PI * 2, x = gx + Math.cos(a) * 0.09, y = gy + Math.sin(a) * 0.09, long = i & 1 ? 0.78 : 0.84;
      return [geo.cyl(0.034, long, { mat: 'brass', axis: 'z', at: [x, y, gz - 0.46 - long / 2], seg: 8 }),
        geo.cyl(0.023, 0.012, { mat: 'amber', axis: 'z', at: [x, y, gz - 0.462 - long], seg: 7 })];
    }),
    geo.cyl(0.02, 0.6, { mat: 'amber', axis: 'z', at: [gx, gy + 0.045, gz - 0.8], seg: 5 }),
    geo.torus(0.105, 0.03, { mat: 'steel', axis: 'z', at: [gx, gy, gz - 0.76], seg: 12, tubeSeg: 3 }),
    geo.torus(0.11, 0.034, { mat: 'brass', axis: 'z', at: [gx, gy, gz - 1.2], seg: 14, tubeSeg: 4 }),
  ];

  const [sx, sy, sz] = SHIELD, base = sy - 0.97;
  const shield = [
    geo.arch(1.09, 1.92, 0.09, { mat: 'steel', at: [sx, base + 0.01, sz + 0.055], bevel: 0, point: 0.7 }),
    geo.arch(1, 1.8, 0.09, { at: [sx, base + 0.07, sz - 0.03], bevel: 0.025, point: 0.7 }),
    geo.arch(1.12, 1.94, 0.15, { mat: 'brass', frame: 0.05, at: [sx, base, sz + 0.01], bevel: 0, point: 0.7 }),
    // tracery: two lancets, a rose, a tall cross
    [-0.24, 0.24].map(x => geo.arch(0.36, 1.02, 0.04, { mat: 'shade', at: [sx + x, base + 0.16, sz - 0.075], bevel: 0, point: 0.8 })),
    [-0.24, 0.24].map(x => geo.arch(0.38, 1.06, 0.06, { mat: 'brass', frame: 0.03, at: [sx + x, base + 0.14, sz - 0.075], bevel: 0, point: 0.8 })),
    geo.torus(0.17, 0.028, { axis: 'z', at: [sx, base + 1.42, sz - 0.085], seg: 16, tubeSeg: 3 }),
    geo.cyl(0.15, 0.03, { mat: 'amber', axis: 'z', at: [sx, base + 1.42, sz - 0.07], seg: 16 }),
    [0, 1, 2].map(i => geo.box(0.32, 0.026, 0.03, { mat: 'steel', at: [sx, base + 1.42, sz - 0.09], rot: [0, 0, i * PI / 3 + PI / 6], bevel: 0 })),
    geo.box(0.085, 1.2, 0.06, { mat: 'brass', at: [sx, base + 0.66, sz - 0.1], bevel: 0 }),
    geo.box(0.62, 0.085, 0.06, { mat: 'brass', at: [sx, base + 0.94, sz - 0.1], bevel: 0 }),
    [-0.42, -0.14, 0.14, 0.42].map(x => geo.cone(0.05, 0.12, { mat: 'steel', at: [sx + x, base - 0.03, sz + 0.02], rot: [PI, 0, 0], seg: 6 })),
    // inner side: rails and the grip
    [-0.25, 0.25].map(x => geo.box(0.06, 1.3, 0.05, { mat: 'steel', at: [sx + x, base + 0.75, sz + 0.11], bevel: 0 })),
    geo.cyl(0.03, 0.5, { mat: 'dark', axis: 'x', at: [GRIP[0], GRIP[1], GRIP[2] + 0.02], seg: 8 }),
  ];

  const thigh = merge([
    geo.tube(HIP, KNEE, 0.105, { mat: 'dark', seg: 9 }),
    geo.limb([0.248, 1.16, -0.02], [0.272, 0.88, -0.035], 0.188, { mat: 'ceramic', r2: 0.145, seg: 14 }),
    geo.torus(0.148, 0.024, { at: [0.275, 0.85, -0.035], seg: 12, tubeSeg: 3 }),
    geo.plate(0.26, 0.34, 0.04, { mat: 'shade', at: [0.262, 1.03, -0.19], rot: [0.05, -0.08, 0], bend: 0.9 }),
  ]);
  const shin = merge([
    geo.cyl(0.115, 0.27, { mat: 'brass', axis: 'x', at: KNEE, seg: 12 }),
    geo.box(0.2, 0.26, 0.12, { at: [KNEE[0], 0.76, -0.14], bevel: 0.05, seg: 1 }),
    geo.cone(0.045, 0.12, { axis: 'z', at: [KNEE[0], 0.77, -0.24], rot: [0, PI, 0], seg: 6 }),
    geo.tube(KNEE, ANKLE, 0.09, { mat: 'dark', seg: 8 }),
    geo.lathe([[0.001, 0.2], [0.165, 0.21], [0.14, 0.27], [0.145, 0.38], [0.168, 0.52], [0.15, 0.63], [0.001, 0.66]], { mat: 'ceramic', at: [0.292, 0, 0.01], scale: [0.95, 1, 1.08], seg: 12 }),
    geo.torus(0.16, 0.024, { at: [0.292, 0.235, 0.01], scale: [0.95, 1, 1.08], seg: 12, tubeSeg: 3 }),
    // piston behind the calf
    geo.tube([0.29, 0.66, 0.13], [0.3, 0.28, 0.17], 0.03, { mat: 'brass', seg: 7 }),
  ]);
  const foot = merge([
    geo.sphere(0.1, { mat: 'dark', at: ANKLE, seg: [9, 6] }),
    geo.box(0.27, 0.17, 0.46, { at: [ANKLE[0], 0.115, -0.07], bevel: 0.055, seg: 1 }),
    geo.box(0.3, 0.05, 0.5, { mat: 'dark', at: [ANKLE[0], 0.025, -0.07], bevel: 0 }),
    geo.box(0.28, 0.1, 0.12, { mat: 'brass', at: [ANKLE[0], 0.085, -0.27], bevel: 0.035 }),
    geo.box(0.2, 0.11, 0.09, { mat: 'brass', at: [ANKLE[0], 0.08, 0.18], bevel: 0 }),
  ]);

  const tabard = [
    geo.box(0.36, 0.05, 0.05, { mat: 'brass', at: [0, 1.4, -0.3], bevel: 0 }),
    geo.arch(0.32, 0.78, 0.025, { mat: 'cloth', point: 0.3, bevel: 0, rot: [0, 0, PI], at: [0, 1.4, -0.3] }),
    geo.arch(0.32, 0.78, 0.036, { mat: 'brass', frame: 0.016, point: 0.3, bevel: 0, rot: [0, 0, PI], at: [0, 1.4, -0.3] }),
    geo.box(0.05, 0.3, 0.02, { at: [0, 1.06, -0.32], bevel: 0 }), geo.box(0.19, 0.05, 0.02, { at: [0, 1.11, -0.32], bevel: 0 }),
  ];

  const L = v => [-v[0], v[1], v[2]];
  const part = (name, parent, pivot, geometry, shadow) => ({ name, parent, pivot, geometry: merge(geometry), shadow });
  return { parts: [
    part('pelvis', -1, PELVIS, pelvis, false),
    part('torso', 0, TORSO, torso, true),
    part('head', 1, NECK, head, true),
    part('shutter', 1, FURNACE, shutter, false),
    part('drum', 1, DRUM, drum, true),
    part('upperR', 1, SHOULDER, upperR, true),
    part('gun', 1, GUN, gun, true),
    part('barrels', 6, [gx, gy, gz - 0.46], barrels, true),
    part('upperL', 1, L(SHOULDER), upperL, true),
    part('foreL', 8, L(ELBOW), foreL, false),
    part('shield', -1, SHIELD, shield, true),
    part('thighR', 0, HIP, thigh, true),
    part('shinR', 11, KNEE, shin, true),
    part('footR', 12, ANKLE, foot, false),
    part('thighL', 0, L(HIP), mirror(thigh), true),
    part('shinL', 14, L(KNEE), mirror(shin), true),
    part('footL', 15, L(ANKLE), mirror(foot), false),
    part('tabard', 0, [0, 1.4, -0.29], tabard, false),
  ] };
}

function belt(geo) {
  const out = [], from = [0.3, 1.78, 0.62], to = [GUN[0] - 0.12, GUN[1] + 0.02, GUN[2] + 0.12], n = 9;
  for (let i = 0; i <= n; i++) {
    const t = i / n, sag = Math.sin(t * PI);
    const at = [from[0] + (to[0] - from[0]) * t + sag * 0.12, from[1] + (to[1] - from[1]) * t - sag * 0.14, from[2] + (to[2] - from[2]) * t];
    out.push(geo.box(0.11, 0.045, 0.05, { mat: i & 1 ? 'brass' : 'steel', at, rot: [0, 0.5 - t * 0.7, 0], bevel: 0 }));
  }
  return out;
}
