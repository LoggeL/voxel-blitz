// DEACON: jump trooper of the Iron Choir. Bone-white plate over gunmetal, a brass nimbus behind the head that
// is also the jet (nozzles on the ring and two booster pods under it), an arc carbine held in both hands.
import { kit as K } from '../kit.js';
import { bendLeg, clamp, sagittalLeg, walkFoot } from '../rig.js';

const PI = Math.PI;
/** Height of the ankle. */
const FOOT_Y = 0.12;
const HALO = { y: 1.872, z: 0.255, r: 0.283 };
const HALO_NOZZLES = [196, 232, 308, 344].map(d => {
  const c = Math.cos(d * PI / 180), s = Math.sin(d * PI / 180), dir = [c * 0.75, s * 0.75 - 0.55, 0.5], l = Math.hypot(...dir);
  return { at: [c * (HALO.r + 0.012), HALO.y + s * (HALO.r + 0.012), HALO.z], dir: dir.map(v => v / l) };
});
const POD = { x: 0.215, y: 1.5, z: 0.345, lean: 0.1 };
const CARBINE = { x: 0.14, y: 1.385 };

function build(kit) {
  const { THREE, geo, merge, mirror } = kit;
  const cross = (size, o) => {
    const t = size * 0.2, d = o.d ?? size * 0.12, mat = o.mat ?? 'brass';
    const g = merge([geo.box(t, size, d, { mat, bevel: 0 }), geo.box(size * 0.64, t, d, { mat, bevel: 0, at: [0, size * 0.16, 0] })]);
    if (o.rot) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(o.rot[0], o.rot[1], o.rot[2], 'YXZ')));
    if (o.at) g.translate(o.at[0], o.at[1], o.at[2]);
    return g;
  };
  /** Turn a geometry authored along -Y onto a nozzle's direction and seat it there. */
  const along = (g, n) => {
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), new THREE.Vector3(...n.dir));
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...n.at), q, new THREE.Vector3(1, 1, 1)));
    return g;
  };
  const glowBar = (w, h, o) => geo.box(w, h, o.d, { mat: 'amber', at: o.at, bevel: 0 });

  /** Curved armour shell: a thick partial lathe. `outer` runs bottom to top; phi 0 = back, PI = front. */
  const shell = (outer, half, o = {}) => {
    const t = o.t ?? 0.018, centre = o.centre ?? PI;
    const pts = [...outer, ...outer.slice().reverse().map(([r, y]) => [r - t, y]), outer[0]];
    const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), o.seg ?? 12, centre - half, half * 2);
    g.deleteAttribute('uv');
    g.userData.mat = o.mat ?? 'ceramic';
    const out = merge([g]);
    if (o.scale) out.scale(o.scale[0], o.scale[1], o.scale[2]);
    if (o.at) out.translate(o.at[0], o.at[1], o.at[2]);
    return out;
  };

  // ---- hips ---------------------------------------------------------------------------------------
  const hips = [
    geo.sphere(0.155, { mat: 'steel', at: [0, 1.11, 0], scale: [1.12, 0.78, 0.82], seg: [10, 6] }),
    geo.torus(0.178, 0.026, { mat: 'brass', at: [0, 1.185, 0], scale: [1, 1, 0.78], seg: 18, tubeSeg: 4 }),
    geo.cyl(0.052, 0.035, { mat: 'brass', axis: 'z', at: [0, 1.185, -0.155], seg: 10 }),
    geo.sphere(0.032, { mat: 'amber', at: [0, 1.185, -0.172], scale: [1, 1, 0.5], seg: [8, 4] }),
    geo.sphere(0.074, { mat: 'brass', at: [0.145, 1.09, 0], seg: [8, 6] }),
    geo.sphere(0.074, { mat: 'brass', at: [-0.145, 1.09, 0], seg: [8, 6] }),
    // Faulds over hips and seat.
    shell([[0.245, 0.93], [0.25, 1.02], [0.228, 1.11], [0.2, 1.175]], 0.62, { centre: PI / 2, seg: 6, scale: [1, 1, 0.84] }),
    shell([[0.245, 0.93], [0.25, 1.02], [0.228, 1.11], [0.2, 1.175]], 0.62, { centre: -PI / 2, seg: 6, scale: [1, 1, 0.84] }),
    shell([[0.21, 0.99], [0.222, 1.07], [0.19, 1.165]], 0.75, { centre: 0, seg: 6, mat: 'shade', scale: [1, 1, 0.88] }),
  ];

  // ---- chest, collar and jet mount ----------------------------------------------------------------
  const chest = [
    geo.lathe([[0, 1.15], [0.125, 1.165], [0.143, 1.215], [0.122, 1.255], [0.148, 1.305], [0.128, 1.35], [0, 1.37]],
      { mat: 'steel', seg: 10, scale: [1.05, 1, 0.8] }),
    geo.sphere(0.235, { mat: 'steel', at: [0, 1.51, 0.01], scale: [1.1, 1.02, 0.76], seg: [12, 8] }),
    // Breastplate over a darker plackart, back plate, high collar.
    shell([[0.188, 1.398], [0.246, 1.462], [0.276, 1.55], [0.271, 1.635], [0.232, 1.706], [0.165, 1.754]], 1.3, { seg: 14, t: 0.026, scale: [1, 1, 0.82] }),
    shell([[0.158, 1.25], [0.186, 1.33], [0.212, 1.42]], 1.12, { seg: 10, mat: 'shade', scale: [1, 1, 0.84] }),
    geo.torus(0.2, 0.012, { mat: 'brass', arc: PI, at: [0, 1.408, 0], rot: [0, PI, 0], scale: [1, 1, 0.86], seg: 10, tubeSeg: 3 }),
    cross(0.215, { mat: 'brass', at: [0, 1.563, -0.236], rot: [-0.04, 0, 0], d: 0.03 }),
    shell([[0.25, 1.39], [0.278, 1.51], [0.266, 1.63], [0.21, 1.72]], 1.1, { centre: 0, seg: 9, scale: [1, 1, 0.8] }),
    geo.torus(0.125, 0.028, { mat: 'brass', at: [0, 1.755, 0], scale: [1.05, 1, 0.95], seg: 14, tubeSeg: 4 }),
    shell([[0.158, 1.725], [0.186, 1.8], [0.212, 1.865]], 1.35, { centre: 0, seg: 9, t: 0.016 }),
    // Spine housing with the reactor core.
    geo.box(0.21, 0.44, 0.14, { mat: 'steel', at: [0, 1.5, 0.265], bevel: 0.05 }),
    geo.sphere(0.102, { mat: 'core', at: [0, 1.535, 0.342], scale: [1, 1.12, 0.78], seg: [12, 8] }),
    geo.torus(0.112, 0.024, { mat: 'brass', axis: 'z', at: [0, 1.535, 0.348], scale: [1, 1.12, 1], seg: 16, tubeSeg: 4 }),
    geo.box(0.018, 0.25, 0.02, { mat: 'brass', at: [0, 1.535, 0.428], bevel: 0 }),
    geo.box(0.22, 0.018, 0.02, { mat: 'brass', at: [0, 1.535, 0.426], bevel: 0 }),
    geo.cyl(0.05, 0.11, { mat: 'brass', at: [0, 1.69, 0.26], seg: 8 }),
  ];
  for (const side of [1, -1]) {
    const x = POD.x * side, rot = [0, 0, -POD.lean * side], at = [x, POD.y, POD.z];
    const pod = merge([
      geo.lathe([[0, -0.19], [0.07, -0.19], [0.09, -0.15], [0.092, 0.1], [0.078, 0.18], [0.046, 0.228], [0, 0.242]], { seg: 12 }),
      geo.torus(0.094, 0.014, { mat: 'brass', at: [0, -0.115, 0], seg: 12, tubeSeg: 3 }),
      geo.torus(0.094, 0.014, { mat: 'brass', at: [0, 0.095, 0], seg: 12, tubeSeg: 3 }),
      geo.lathe([[0.046, -0.185], [0.06, -0.21], [0.088, -0.295], [0.074, -0.295], [0.036, -0.2]], { mat: 'dark', seg: 10 }),
      geo.cyl(0.062, 0.012, { mat: 'core', at: [0, -0.262, 0], seg: 10 }),
      glowBar(0.026, 0.15, { at: [0, -0.01, 0.093], d: 0.02 }),
      geo.cone(0.026, 0.09, { at: [0, 0.275, 0], seg: 8 }),
    ]);
    pod.applyMatrix4(new THREE.Matrix4().makeRotationZ(rot[2]).setPosition(at[0], at[1], at[2]));
    chest.push(pod, geo.tube([0.07 * side, 1.58, 0.27], [0.17 * side, 1.59, 0.33], 0.032, { mat: 'dark', seg: 6 }),
      geo.tube([0.07 * side, 1.4, 0.27], [0.18 * side, 1.4, 0.33], 0.028, { mat: 'dark', seg: 6 }));
  }

  // ---- head: hooded helm with a gothic face window --------------------------------------------------
  const head = [
    geo.cyl(0.066, 0.14, { mat: 'dark', at: [0, 1.79, 0], seg: 8 }),
    geo.lathe([[0.09, 1.805], [0.135, 1.835], [0.151, 1.905], [0.146, 1.975], [0.118, 2.03], [0.065, 2.065], [0, 2.078]],
      { seg: 14, scale: [0.93, 1, 1.1], at: [0, 0, -0.02] }),
    geo.arch(0.168, 0.238, 0.05, { mat: 'dark', point: 0.85, at: [0, 1.806, -0.172], bevel: 0.008 }),
    geo.arch(0.19, 0.262, 0.036, { mat: 'brass', frame: 0.02, point: 0.85, at: [0, 1.797, -0.19], bevel: 0.005 }),
    geo.slit(0.066, 0.165, { at: [0, 1.907, -0.201], d: 0.03 }),
    glowBar(0.128, 0.032, { at: [0, 1.938, -0.201], d: 0.028 }),
    geo.torus(0.17, 0.014, { mat: 'brass', axis: 'x', arc: PI * 0.72, at: [0, 1.918, -0.02], scale: [1, 1, 1.02], seg: 10, tubeSeg: 3 }),
    geo.cyl(0.04, 0.3, { mat: 'brass', axis: 'x', at: [0, 1.905, -0.01], seg: 10 }),
    shell([[0.12, 1.775], [0.152, 1.815], [0.163, 1.865]], 0.95, { seg: 8, mat: 'shade', t: 0.015, scale: [0.95, 1, 1.18], at: [0, 0, -0.02] }),
  ];

  // ---- halo thruster ----------------------------------------------------------------------------------
  const halo = [
    geo.torus(HALO.r, 0.03, { mat: 'brass', axis: 'z', at: [0, HALO.y, HALO.z], seg: 32, tubeSeg: 5 }),
    geo.torus(HALO.r - 0.033, 0.013, { mat: 'amber', axis: 'z', at: [0, HALO.y, HALO.z - 0.012], seg: 28, tubeSeg: 3 }),
    geo.torus(HALO.r - 0.033, 0.013, { mat: 'core', axis: 'z', at: [0, HALO.y, HALO.z + 0.014], seg: 28, tubeSeg: 3 }),
  ];
  for (let i = 0; i < 7; i++) {
    const a = (30 + i * 20) * PI / 180, long = i % 3 === 0 ? 0.092 : 0.062, rr = HALO.r + 0.015 + long / 2;
    halo.push(geo.cone(0.022, long, { mat: 'brass', rot: [0, 0, a - PI / 2], at: [Math.cos(a) * rr, HALO.y + Math.sin(a) * rr, HALO.z], seg: 6 }));
  }
  for (const a of [58, 90, 122]) {
    const r = a * PI / 180;
    halo.push(geo.sphere(0.034, { mat: 'core', at: [Math.cos(r) * HALO.r, HALO.y + Math.sin(r) * HALO.r, HALO.z + 0.028], scale: [1, 1, 0.8], seg: [6, 4] }));
  }
  for (const n of HALO_NOZZLES) {
    halo.push(along(merge([geo.lathe([[0.026, 0.035], [0.034, 0.005], [0.046, -0.08], [0.033, -0.08], [0.014, 0.0]].reverse(), { mat: 'steel', seg: 7 }),
      geo.cyl(0.032, 0.01, { mat: 'core', at: [0, -0.083, 0], seg: 7 })]), n));
  }
  for (const side of [1, -1]) {
    halo.push(geo.tube([0.03 * side, 1.69, 0.26], [0.17 * side, 1.69, HALO.z], 0.022, { mat: 'brass', seg: 5 }));
  }

  // ---- jet plumes ---------------------------------------------------------------------------------------
  const haloFire = [geo.torus(HALO.r, 0.05, { mat: 'flame', axis: 'z', at: [0, HALO.y, HALO.z + 0.045], seg: 20, tubeSeg: 3 })];
  for (const n of HALO_NOZZLES) {
    haloFire.push(along(geo.lathe([[0, -0.6], [0.036, -0.38], [0.062, -0.17], [0.04, -0.075], [0, -0.075]], { mat: 'flame', seg: 7 }), n));
  }
  const podFire = [];
  for (const side of [1, -1]) {
    const f = merge([
      geo.lathe([[0, -0.78], [0.05, -0.55], [0.11, -0.19], [0.072, 0], [0, 0]], { mat: 'flame', seg: 10 }),
      geo.lathe([[0, -0.36], [0.05, -0.14], [0.085, -0.04], [0.055, 0.015], [0, 0.015]], { mat: 'amber', seg: 10 }),
    ]);
    f.applyMatrix4(new THREE.Matrix4().makeRotationZ(-POD.lean * side)
      .setPosition(POD.x * side - Math.sin(POD.lean * side) * 0.29, POD.y - Math.cos(POD.lean) * 0.29, POD.z));
    podFire.push(f);
  }

  // ---- arms ---------------------------------------------------------------------------------------------
  const pauldron = (s) => {
    const g = merge([
      geo.sphere(0.158, { mat: 'ceramic', theta: [0, PI * 0.54], seg: [12, 5], scale: [1, 0.9, 1.1] }),
      geo.sphere(0.146, { mat: 'dark', theta: [0, PI * 0.5], seg: [8, 3], scale: [-1, 0.88, 1.08] }),
      geo.torus(0.156, 0.013, { mat: 'brass', at: [0, -0.014, 0], scale: [1, 1, 1.1], seg: 14, tubeSeg: 3 }),
      geo.sphere(0.152, { mat: 'shade', theta: [PI * 0.5, PI * 0.2], seg: [12, 2], at: [0, -0.02, 0], scale: [0.96, 0.92, 1.04] }),
      cross(0.11, { mat: 'brass', d: 0.02, rot: [0, -PI / 2, 0], at: [0.158, 0.045, 0] }),
      geo.box(0.02, 0.05, 0.2, { mat: 'brass', at: [0, 0.14, 0], bevel: 0 }),
    ]);
    g.applyMatrix4(new THREE.Matrix4().makeRotationZ(-0.55).setPosition(0.362, 1.652, 0));
    return s > 0 ? g : mirror(g);
  };

  const upperR = [
    geo.sphere(0.078, { mat: 'dark', at: [0.31, 1.62, 0], seg: [8, 5] }),
    pauldron(1),
    geo.limb([0.33, 1.58, 0], [0.36, 1.36, 0.03], 0.052, { mat: 'steel', seg: 7 }),
    geo.lathe([[0.066, -0.085], [0.078, -0.03], [0.075, 0.05], [0.058, 0.085]], { seg: 10, rot: [-0.13, 0, 0.13], at: [0.349, 1.45, 0.018] }),
    geo.cyl(0.06, 0.135, { mat: 'brass', axis: 'x', at: [0.36, 1.355, 0.03], seg: 10 }),
  ];
  const upperL = [
    geo.sphere(0.078, { mat: 'dark', at: [-0.31, 1.62, 0], seg: [8, 5] }),
    pauldron(-1),
    geo.limb([-0.32, 1.58, -0.02], [-0.25, 1.39, -0.21], 0.052, { mat: 'steel', seg: 7 }),
    geo.lathe([[0.066, -0.085], [0.078, -0.03], [0.075, 0.05], [0.058, 0.085]], { seg: 10, rot: [0.75, 0, -0.25], at: [-0.285, 1.485, -0.115] }),
    geo.cyl(0.06, 0.135, { mat: 'brass', axis: 'x', rot: [0, -0.5, 0], at: [-0.245, 1.38, -0.22], seg: 10 }),
  ];

  const cx = CARBINE.x, cy = CARBINE.y;
  const carbine = [
    geo.box(0.085, 0.12, 0.42, { mat: 'steel', at: [cx, cy - 0.01, -0.37], bevel: 0.025 }),
    geo.box(0.1, 0.075, 0.36, { mat: 'ceramic', at: [cx, cy + 0.058, -0.4], bevel: 0.03 }),
    geo.box(0.062, 0.135, 0.22, { mat: 'shade', at: [cx, cy - 0.04, -0.075], rot: [0.16, 0, 0], bevel: 0.026 }),
    geo.box(0.05, 0.15, 0.062, { mat: 'dark', at: [cx, cy - 0.115, -0.275], rot: [0.28, 0, 0], bevel: 0.018 }),
    geo.box(0.066, 0.15, 0.1, { mat: 'amber', at: [cx, cy - 0.135, -0.425], rot: [-0.12, 0, 0], bevel: 0.022 }),
    geo.box(0.074, 0.03, 0.11, { mat: 'brass', at: [cx, cy - 0.215, -0.415], rot: [-0.12, 0, 0], bevel: 0 }),
    geo.cyl(0.028, 0.38, { mat: 'dark', axis: 'z', at: [cx, cy + 0.012, -0.76], seg: 8 }),
    geo.cyl(0.04, 0.27, { mat: 'amber', axis: 'z', at: [cx, cy + 0.012, -0.735], seg: 8 }),
    geo.torus(0.05, 0.015, { mat: 'brass', axis: 'z', at: [cx, cy + 0.012, -0.625], seg: 10, tubeSeg: 4 }),
    geo.torus(0.05, 0.015, { mat: 'brass', axis: 'z', at: [cx, cy + 0.012, -0.735], seg: 10, tubeSeg: 4 }),
    geo.torus(0.05, 0.015, { mat: 'brass', axis: 'z', at: [cx, cy + 0.012, -0.845], seg: 10, tubeSeg: 4 }),
    geo.cyl(0.044, 0.085, { mat: 'brass', axis: 'z', at: [cx, cy + 0.012, -0.955], seg: 10 }),
    geo.box(0.016, 0.026, 0.14, { mat: 'brass', at: [cx, cy + 0.062, -1.03], rot: [-0.14, 0, 0], bevel: 0 }),
    geo.box(0.016, 0.026, 0.14, { mat: 'brass', at: [cx, cy - 0.038, -1.03], rot: [0.14, 0, 0], bevel: 0 }),
    cross(0.085, { mat: 'brass', d: 0.012, rot: [0, -PI / 2, -PI / 2], at: [cx + 0.047, cy - 0.01, -0.36] }),
    glowBar(0.022, 0.028, { at: [cx, cy + 0.112, -0.3], d: 0.1 }),
  ];
  const foreR = [
    geo.limb([0.355, 1.355, 0], [0.205, 1.305, -0.225], 0.062, { mat: 'ceramic', r2: 0.05, seg: 8 }),
    geo.torus(0.056, 0.013, { mat: 'brass', axis: 'z', rot: [0.15, 0.6, 0], at: [0.21, 1.305, -0.215], seg: 9, tubeSeg: 3 }),
    geo.box(0.082, 0.11, 0.105, { mat: 'dark', at: [0.152, 1.29, -0.278], rot: [0.25, 0.25, 0], bevel: 0.03 }),
    carbine,
  ];
  const foreL = [
    geo.limb([-0.232, 1.378, -0.24], [0.06, 1.33, -0.485], 0.06, { mat: 'ceramic', r2: 0.049, seg: 8 }),
    geo.torus(0.054, 0.013, { mat: 'brass', axis: 'z', rot: [0.1, -0.9, 0], at: [0.052, 1.33, -0.478], seg: 9, tubeSeg: 3 }),
    geo.box(0.11, 0.075, 0.105, { mat: 'dark', at: [0.125, 1.318, -0.535], rot: [0, -0.3, 0], bevel: 0.028 }),
  ];

  // ---- legs ---------------------------------------------------------------------------------------------
  const thighR = merge([
    geo.limb([0.14, 1.07, 0], [0.152, 0.63, -0.01], 0.066, { mat: 'steel', seg: 7 }),
    shell([[0.098, 0.665], [0.112, 0.78], [0.118, 0.91], [0.106, 1.02]], 1.75, { seg: 10, at: [0.146, 0, -0.005] }),
    shell([[0.086, 0.7], [0.098, 0.82], [0.094, 0.94]], 0.85, { centre: 0, seg: 6, mat: 'shade', at: [0.146, 0, -0.005] }),
    geo.torus(0.102, 0.011, { mat: 'brass', arc: PI, rot: [0, PI, 0], at: [0.146, 0.682, -0.005], seg: 8, tubeSeg: 3 }),
  ]);
  const shinR = merge([
    geo.cyl(0.066, 0.165, { mat: 'brass', axis: 'x', at: [0.152, 0.6, -0.01], seg: 10 }),
    geo.sphere(0.092, { mat: 'ceramic', theta: [0, PI * 0.5], rot: [-PI / 2, 0, 0], scale: [1, 0.7, 1.22], at: [0.152, 0.615, -0.062], seg: [10, 4] }),
    geo.limb([0.152, 0.57, 0], [0.152, 0.14, 0.02], 0.054, { mat: 'steel', seg: 7 }),
    geo.lathe([[0.06, 0.135], [0.08, 0.2], [0.1, 0.34], [0.1, 0.45], [0.078, 0.53], [0.058, 0.53]], { seg: 12, scale: [0.95, 1, 1.13], at: [0.152, 0, 0.008] }),
    geo.box(0.02, 0.28, 0.024, { mat: 'brass', at: [0.152, 0.35, -0.108], bevel: 0 }),
    glowBar(0.028, 0.15, { at: [0.152, 0.37, 0.119], d: 0.024 }),
    geo.torus(0.07, 0.016, { mat: 'brass', at: [0.152, 0.138, 0.012], seg: 10, tubeSeg: 3 }),
  ]);
  const footR = merge([
    geo.box(0.138, 0.095, 0.245, { mat: 'ceramic', at: [0.152, 0.062, -0.035], bevel: 0.04 }),
    geo.cone(0.064, 0.14, { mat: 'brass', axis: 'z', rot: [PI, 0, 0], scale: [1, 0.72, 1], at: [0.152, 0.05, -0.205], seg: 8 }),
    geo.box(0.125, 0.04, 0.27, { mat: 'dark', at: [0.152, 0.02, -0.04], bevel: 0 }),
  ]);

  // ---- tabard and coat tails ----------------------------------------------------------------------------
  const tabard = [
    geo.plate(0.225, 0.43, 0.022, { bend: 0.75, at: [0, 0.955, -0.205], rot: [0.04, 0, 0], tint: 0.95 }),
    geo.arch(0.222, 0.15, 0.02, { point: 1, rot: [0, 0, PI], at: [0, 0.745, -0.2], bevel: 0.006, tint: 0.95 }),
    cross(0.21, { mat: 'brass', d: 0.02, at: [0, 0.905, -0.224] }),
    geo.box(0.23, 0.028, 0.03, { mat: 'brass', at: [0, 1.155, -0.21], bevel: 0 }),
  ];
  const tails = [];
  for (const side of [1, -1]) {
    tails.push(
      geo.plate(0.175, 0.48, 0.018, { mat: 'cloth', bend: -0.85, at: [0.103 * side, 0.89, 0.228], rot: [-0.1, 0, 0.07 * side] }),
      geo.arch(0.172, 0.13, 0.018, { mat: 'cloth', point: 1, rot: [0, 0, PI], at: [0.12 * side, 0.657, 0.245], bevel: 0.005 }),
      geo.box(0.18, 0.026, 0.028, { mat: 'brass', at: [0.094 * side, 1.135, 0.208], rot: [0, 0, 0.07 * side], bevel: 0 }),
    );
  }

  const P = { hips: 0, chest: 1, head: 2, halo: 3, haloFire: 4, podFire: 5, upperR: 6, foreR: 7, upperL: 8, foreL: 9,
    thighR: 10, shinR: 11, thighL: 12, shinL: 13, tabard: 14, tails: 15, footR: 16, footL: 17 };
  return { parts: [
    { name: 'hips', parent: -1, pivot: [0, 1.1, 0], geometry: merge(hips), shadow: true },
    { name: 'chest', parent: P.hips, pivot: [0, 1.2, 0], geometry: merge(chest), shadow: true },
    { name: 'head', parent: P.chest, pivot: [0, 1.78, 0], geometry: merge(head), shadow: true },
    { name: 'halo', parent: P.chest, pivot: [0, 1.66, 0.26], geometry: merge(halo), shadow: true },
    { name: 'haloFire', parent: P.halo, pivot: [0, HALO.y, HALO.z], geometry: merge(haloFire), shadow: false },
    { name: 'podFire', parent: P.chest, pivot: [0, 1.215, POD.z], geometry: merge(podFire), shadow: false },
    { name: 'upperR', parent: P.chest, pivot: [0.31, 1.62, 0], geometry: merge(upperR), shadow: true },
    { name: 'foreR', parent: P.upperR, pivot: [0.36, 1.355, 0.03], geometry: merge(foreR), shadow: true },
    { name: 'upperL', parent: P.chest, pivot: [-0.31, 1.62, 0], geometry: merge(upperL), shadow: true },
    { name: 'foreL', parent: P.upperL, pivot: [-0.3, 1.355, 0.03], geometry: merge(foreL), shadow: false },
    { name: 'thighR', parent: P.hips, pivot: [0.14, 1.1, 0], geometry: thighR.clone(), shadow: true },
    { name: 'shinR', parent: P.thighR, pivot: [0.152, 0.6, -0.01], geometry: shinR.clone(), shadow: true },
    { name: 'thighL', parent: P.hips, pivot: [-0.14, 1.1, 0], geometry: mirror(thighR), shadow: true },
    { name: 'shinL', parent: P.thighL, pivot: [-0.152, 0.6, -0.01], geometry: mirror(shinR), shadow: true },
    { name: 'tabard', parent: P.hips, pivot: [0, 1.16, -0.19], geometry: merge(tabard), shadow: false },
    { name: 'tails', parent: P.hips, pivot: [0, 1.135, 0.2], geometry: merge(tails), shadow: false },
    { name: 'footR', parent: P.shinR, pivot: [0.152, FOOT_Y, 0], geometry: footR.clone(), shadow: false },
    { name: 'footL', parent: P.shinL, pivot: [-0.152, FOOT_Y, 0], geometry: mirror(footR), shadow: false },
  ] };
}

// ---- animation ----------------------------------------------------------------------------------------

// Channels that are eased between frames so state changes carry weight.
const LEAN = 0, THR = 1, SHR = 2, THL = 3, SHL = 4, ARMR = 5, ARML = 6, CHX = 7, TWIST = 8, HDX = 9, HDY = 10,
  TAB = 11, TAIL = 12, DROP = 13, SPREAD = 14, JET = 15, HJET = 16, GLOW = 17, ROLL = 18, CHZ = 19, N = 20;
const want = new Float32Array(N);
const sole = [0, 0];
const L1 = 0.5, L2 = 0.6, HIP_Y = 1.1, STRIDE = 2.1;
const LEG = sagittalLeg([0, L1 + L2, 0], [0, L2, 0], [0, FOOT_Y, 0]);

/** Hip offset that puts the lower foot (or a knee, when kneeling) on the ground. */
function grounded(v) {
  const ext = (a, b) => Math.max(L1 * Math.cos(a) + (L2 - FOOT_Y) * Math.cos(a + b) + FOOT_Y, L1 * Math.cos(a) + 0.085);
  return Math.max(ext(v[THR], v[SHR]), ext(v[THL], v[SHL])) - HIP_Y;
}

function pose(p, u, t) {
  const A = K.anim, S = A.STATE;
  const st = u.stateTime, seed = u.seed, ph = seed * 6.283;
  const sm = A.smooth, c01 = A.clamp01, mix = A.lerp;
  const aimYaw = Math.max(-1.3, Math.min(1.3, u.aimYaw));
  const aimPitch = Math.max(-1.0, Math.min(1.2, u.aimPitch));
  const breath = Math.sin(t * 1.6 + ph);
  // The state before this one tells a landing from standing around and a crash from a flinch.
  const d = u.data;
  if (d.state !== u.state) { d.from = d.state; d.state = u.state; }
  const airborne = d.from === S.JUMP || d.from === S.SPECIAL2;
  sole[0] = sole[1] = 0;
  /** Out of control in the air: tipped over backwards, limbs flailing. */
  const tumble = () => {
    const e = sm(st / 0.35), f1 = Math.sin(t * 9 + ph), f2 = Math.sin(t * 7.3 + ph * 2);
    v[LEAN] = 0.75 * e + f2 * 0.12;
    v[THR] = 0.7 + f1 * 0.35; v[SHR] = -0.85 + f2 * 0.3;
    v[THL] = 0.95 - f1 * 0.35; v[SHL] = -0.55 - f2 * 0.3;
    v[ARMR] = 1.05 + f2 * 0.3; v[ARML] = 1.3 - f2 * 0.35;
    v[CHX] = 0.2 * e;
    v[HDX] = -0.25;
    v[TAB] = 0.75 + f1 * 0.15;
    v[TAIL] = 0.2 + f2 * 0.2;
    v[SPREAD] = 0.18;
    v[ROLL] = f1 * 0.2;
  };
  const v = want;
  v.fill(0);
  v[TWIST] = aimYaw * 0.82;
  v[GLOW] = 1 + 0.16 * Math.sin(t * 2.4 + ph);
  let ground = true, shake = 0, air = 0;
  const speedK = c01(u.speed / 9);

  switch (u.state) {
    case S.MOVE: {
      const g = A.gait(u, STRIDE), k = g.k, sink = 0.03 + (0.06 - 0.03 * Math.cos(g.ph * 2)) * k;
      v[LEAN] = -0.15 * k;
      for (let side = 0; side < 2; side++) {
        const f = walkFoot(g.ph / (2 * PI) + side * 0.5, STRIDE, 0.46, 0.08 + 0.17 * k);
        const a = bendLeg(LEG, sink - HIP_Y + FOOT_Y + (f.y + 0.06 * f.heel) * g.go, f.z * g.go + 0.04 * k);
        sole[side] = f.pitch * g.go;
        v[side ? THL : THR] = a.upper; v[side ? SHL : SHR] = a.lower;
      }
      v[TWIST] += g.s * 0.11 * k;
      v[CHX] = -0.04 * k + Math.cos(g.ph * 2) * 0.025 * k;
      v[ROLL] = g.s * 0.045 * k;
      v[CHZ] = -g.s * 0.03 * k;
      v[ARMR] = v[ARML] = -0.36 + aimPitch * 0.3 + Math.cos(g.ph * 2) * 0.06 * k;
      v[HDX] = 0.1 * k;
      v[TAB] = Math.max(0.05, Math.max(v[THR], v[THL]) - v[LEAN] * 0.4);
      v[TAIL] = -0.42 * k - 0.1 * Math.abs(g.s) * k + breath * 0.03;
      v[SPREAD] = 0.03;
      break;
    }
    case S.WINDUP: {
      const e = sm(A.phase(u, 0.8));
      v[LEAN] = -0.22 * e;
      v[THR] = 0.28 * e - 0.05; v[SHR] = -0.1 - 0.75 * e;
      v[THL] = 0.55 * e + 0.05; v[SHL] = -0.1 - 0.9 * e;
      v[ARMR] = v[ARML] = mix(-0.45, aimPitch + 0.14, e);
      v[CHX] = -0.1 * e;
      v[HDX] = 0.2 * e + aimPitch * 0.4;
      v[TAB] = 0.5 * e;
      v[TAIL] = -0.2 * e;
      v[SPREAD] = 0.06 + 0.06 * e;
      v[JET] = 0.55 * e;
      v[HJET] = e > 0.45 ? 0.45 + 0.4 * e : 0;
      v[GLOW] = 1 + 1.7 * e;
      shake = 0.012 * e;
      break;
    }
    case S.ATTACK: {
      const up = sm(st / 0.14), r = A.recoil(u, 16);
      v[LEAN] = -0.14 * up;
      v[THR] = -0.2 * up; v[SHR] = -0.12 - 0.22 * up;
      v[THL] = 0.4 * up; v[SHL] = -0.1 - 0.55 * up;
      v[ARMR] = v[ARML] = mix(-0.3, aimPitch + 0.14, up);
      v[CHX] = -0.03 * up;
      v[HDX] = -0.04 + aimPitch * 0.55;
      v[TAB] = 0.42 * up;
      v[TAIL] = -0.1 + breath * 0.04;
      v[SPREAD] = 0.1;
      v[GLOW] = 1.25 + r * 1.2;
      break;
    }
    case S.JUMP: {
      ground = false; air = 1;
      const e = sm(st / 0.28), sway = Math.sin(t * 3.1 + ph), fall = c01(-u.vy / 9), rise = c01(u.vy / 7);
      v[LEAN] = -(0.28 + 0.42 * speedK) * e + 0.22 * fall;
      v[THR] = mix(0.35, -0.5 - 0.42 * speedK - 0.15 * rise, e) + sway * 0.06 + 0.75 * fall;
      v[SHR] = mix(-0.9, -0.95 - 0.2 * speedK, e) + 0.3 * fall;
      v[THL] = mix(0.55, -0.22 - 0.5 * speedK - 0.12 * rise, e) - sway * 0.06 + 0.7 * fall;
      v[SHL] = mix(-1.1, -0.55 - 0.28 * speedK, e) + 0.1 * fall;
      v[ARMR] = v[ARML] = aimPitch * 0.85 - v[LEAN] * 0.6 - 0.28;
      v[CHX] = 0.1 * e;
      v[HDX] = 0.24 * e + aimPitch * 0.3;
      v[TAB] = 0.05 - 0.2 * e + 0.5 * fall + Math.sin(t * 9 + ph) * 0.07;
      v[TAIL] = -0.85 - 0.4 * speedK - 0.55 * fall + Math.sin(t * 11 + ph) * 0.13;
      v[SPREAD] = 0.1;
      v[JET] = 1 + 0.25 * rise + 0.1 * speedK;
      v[HJET] = 1 + 0.2 * rise;
      v[GLOW] = 2.1;
      v[ROLL] = sway * 0.035;
      break;
    }
    case S.SPECIAL: {
      // Hovering fire: jets hold the body up, legs dangle, carbine on target.
      ground = false; air = 1;
      const sway = Math.sin(t * 2.6 + ph);
      v[LEAN] = -0.12;
      v[THR] = -0.12 + sway * 0.07; v[SHR] = -0.6;
      v[THL] = 0.22 - sway * 0.07; v[SHL] = -0.75;
      v[ARMR] = v[ARML] = aimPitch + 0.12;
      v[HDX] = aimPitch * 0.55;
      v[TAB] = 0.12 + Math.sin(t * 8 + ph) * 0.07;
      v[TAIL] = -0.55 + Math.sin(t * 10 + ph) * 0.12;
      v[SPREAD] = 0.11;
      v[JET] = 0.85; v[HJET] = 0.8; v[GLOW] = 1.8;
      v[ROLL] = sway * 0.04;
      break;
    }
    case S.SPECIAL2: {
      // Knocked out of its arc: it falls while the jets cough.
      ground = false; air = 0.3;
      tumble();
      const cough = Math.sin(t * 39 + ph) * Math.sin(t * 15 + ph);
      v[JET] = cough > 0.1 ? 0.7 : 0;
      v[HJET] = cough < -0.2 ? 0.7 : 0;
      v[GLOW] = 0.5 + Math.abs(cough) * 2;
      break;
    }
    case S.CLIMB: {
      ground = false; air = 0.5;
      const c = Math.sin(t * 5 + ph);
      v[LEAN] = -0.1;
      v[THR] = 0.55 + c * 0.45; v[SHR] = -1.0 - c * 0.3;
      v[THL] = 0.55 - c * 0.45; v[SHL] = -1.0 + c * 0.3;
      v[ARMR] = 0.95 + c * 0.18; v[ARML] = 0.95 + c * 0.18;
      v[HDX] = 0.45;
      v[TAB] = 0.35; v[TAIL] = -0.45 + c * 0.1;
      v[SPREAD] = 0.09;
      v[JET] = 0.75 + 0.15 * c; v[HJET] = 0.7; v[GLOW] = 1.6;
      v[ROLL] = c * 0.05;
      break;
    }
    case S.STAGGER: {
      // Slams onto one knee, jets cough, then pushes back up as the stun ends: a cancelled spool is
      // short (0.9 s), a shot-off halo longer (1.4 s), a crash landing longest (2.3 s).
      const up = airborne ? 1.65 : d.from === S.WINDUP ? 0.45 : 0.85;
      const hit = sm(st / 0.16), rec = sm((st - up) / (airborne ? 0.65 : 0.5)), k = hit * (1 - rec);
      shake = Math.exp(-st * 3.6) * Math.sin(st * 24) * 0.12;
      v[LEAN] = -0.42 * k;
      v[THR] = mix(-0.02, -0.05, k); v[SHR] = mix(-0.12, -1.6, k);
      v[THL] = mix(0.1, 1.42, k); v[SHL] = mix(-0.15, -1.55, k);
      v[ARMR] = mix(-0.45, -0.55, k);
      v[ARML] = mix(-0.45, -0.3, k);
      v[CHX] = -0.22 * k;
      v[HDX] = -0.38 * k;
      v[TAB] = 0.95 * k;
      v[TAIL] = -0.75 * Math.exp(-st * 1.6) - 0.25 * k;
      v[SPREAD] = 0.05 + 0.08 * k;
      v[ROLL] = -0.07 * k;
      const cough = Math.sin(t * 41 + ph) * Math.sin(t * 17 + ph * 2);
      v[JET] = st < 0.95 && cough > 0.22 ? 0.35 + 0.35 * (1 - st) : 0;
      v[HJET] = st < 0.6 && cough < -0.3 ? 0.5 : 0;
      v[GLOW] = mix(0.35 + 0.9 * Math.abs(Math.sin(t * 19 + ph)) * Math.exp(-st * 1.3), 1, rec);
      break;
    }
    case S.DYING: {
      if (airborne) {
        // Shot dead in the air: no jets, it drops like a sack until it hits.
        ground = false;
        tumble();
        v[GLOW] = 0.15 + 1.2 * Math.exp(-st * 2.5) * Math.abs(Math.sin(t * 26));
        break;
      }
      // Jolt, knees give, then face first into the dirt.
      const jolt = A.bump(st / 0.34), b = sm((st - 0.1) / 0.42);
      let f = c01((st - 0.48) / 0.6); f *= f;
      const land = st > 1.08 ? Math.exp(-(st - 1.08) * 7) * Math.sin((st - 1.08) * 17) : 0;
      v[LEAN] = mix(mix(0, -0.22, b), -1.43, f) + land * 0.07;
      v[THR] = mix(mix(0.05, 0.62, b), -1.45, f); v[SHR] = mix(mix(-0.1, -1.55, b), -0.16, f);
      v[THL] = mix(mix(-0.05, 0.4, b), -1.33, f); v[SHL] = mix(mix(-0.1, -1.2, b), -0.55, f);
      v[ARMR] = mix(mix(-0.4, -0.75, b), -0.12, f);
      v[ARML] = mix(mix(-0.4, -0.55, b), -0.3, f);
      v[CHX] = 0.34 * jolt - 0.12 * b * (1 - f) + 0.08 * f;
      v[HDX] = 0.45 * jolt - 0.45 * b * (1 - f) + 0.3 * f;
      v[HDY] = 0.75 * f;
      v[TWIST] = aimYaw * 0.82 * (1 - b) + 0.12 * f;
      v[TAB] = mix(0.7 * b, -0.02, f);
      v[TAIL] = mix(0.15 * b, 0.27, f);
      v[SPREAD] = 0.06 + 0.12 * f;
      v[ROLL] = 0.08 * f;
      const cough = Math.sin(t * 37 + ph) * Math.sin(t * 13 + ph);
      v[JET] = st < 0.5 && cough > 0.15 ? 0.55 * (1 - st * 1.6) : 0;
      v[HJET] = st < 0.3 && cough < -0.2 ? 0.55 : 0;
      v[GLOW] = st < 0.18 ? 2.6 : Math.max(0.07, 1.6 * Math.exp(-(st - 0.18) * 3) * (0.65 + 0.35 * Math.sin(t * 26)));
      v[DROP] = f;
      break;
    }
    default: {
      // IDLE: weight on one leg, carbine at low ready, pilot light breathing. Straight out of a jump it
      // first sinks into its knees for the length of the landing recovery.
      const sway = Math.sin(t * 0.43 + ph), land = d.from === S.JUMP ? 1 - sm((st - 0.2) / 0.55) : 0;
      v[LEAN] = mix(-0.03, -0.42, land);
      v[THR] = mix(0.07, 0.8, land); v[SHR] = mix(-0.18 - 0.03 * sway, -1.4, land);
      v[THL] = mix(-0.07, 0.6, land); v[SHL] = mix(-0.07 + 0.03 * sway, -1.25, land);
      v[ARMR] = v[ARML] = -0.5 + breath * 0.022 + aimPitch * 0.35;
      v[CHX] = breath * 0.016;
      v[TWIST] += sway * 0.05;
      v[HDX] = 0.03 + aimPitch * 0.4;
      v[HDY] = Math.sin(t * 0.31 + ph * 1.7) * 0.42 * Math.min(1, Math.abs(Math.sin(t * 0.17 + ph)) * 2);
      v[TAB] = mix(0.09, 0.8, land);
      v[TAIL] = -0.06 + Math.sin(t * 1.1 + ph) * 0.045 - 0.35 * land;
      v[SPREAD] = 0.06 + 0.07 * land;
      v[ROLL] = sway * 0.028;
    }
  }

  // Ease the channels towards their targets (snap on the first frame and after gaps).
  let cur = d.v;
  const dt = cur ? t - d.t : -1;
  if (!cur) { cur = d.v = new Float32Array(N); }
  if (!(dt >= 0 && dt < 0.4)) cur.set(v);
  else {
    // A walking leg follows its foot exactly.
    const walking = u.state === S.MOVE;
    const fast = u.state === S.DYING || u.state === S.STAGGER ? 26 : 13;
    const a = 1 - Math.exp(-dt * fast), aj = 1 - Math.exp(-dt * 34);
    for (let i = 0; i < N; i++) cur[i] += (v[i] - cur[i]) * (i === JET || i === HJET || i === GLOW ? aj : walking && i >= THR && i <= SHL ? 1 : a);
  }
  d.t = t;

  const lost = u.lost('thruster') || u.lost('halo');
  const flinch = A.flinch(u);
  const recoil = u.state === S.DYING ? 0 : A.recoil(u, 16);
  const lean = cur[LEAN];
  let bob = ground ? grounded(cur) : 0;
  let slide = 0;
  if (air) bob += Math.sin(t * 2.9 + ph) * 0.035 * air;
  if (u.state === S.DYING && !airborne) { bob = mix(bob, 0.25 - HIP_Y, cur[DROP]); slide = -0.22 * cur[DROP]; }

  p.move('hips', 0, bob, slide);
  p.rot('hips', lean, 0, cur[ROLL]);
  p.rot('chest', cur[CHX] + flinch * 0.11 + recoil * 0.055 + shake * 0.6, cur[TWIST], cur[CHZ] + shake);
  p.rot('head', cur[HDX] + flinch * 0.16 + shake, cur[HDY] + (aimYaw - cur[TWIST]) * 0.7 * (1 - cur[DROP]), u.state === S.ATTACK ? -0.08 : 0);

  const drop = cur[DROP];
  p.rot('upperR', cur[ARMR] + recoil * 0.07, 0, 0.45 * drop);
  p.rot('upperL', cur[ARML] + recoil * 0.07, 0, -0.55 * drop);
  p.rot('foreR', recoil * 0.1 - 1.3 * drop, 0, 0);
  p.rot('foreL', recoil * 0.1 - 1.15 * drop, 0, 0);
  if (recoil > 0.001) {
    p.move('foreR', 0, 0, recoil * 0.055);
    p.move('foreL', 0, 0, recoil * 0.055);
  }

  p.rot('thighR', cur[THR] - lean, 0, cur[SPREAD]);
  p.rot('thighL', cur[THL] - lean, 0, -cur[SPREAD]);
  p.rot('shinR', cur[SHR], 0, -cur[SPREAD] * 0.5);
  p.rot('shinL', cur[SHL], 0, cur[SPREAD] * 0.5);
  // Soles stay level on the ground and hang in the air.
  const level = ground ? 1 : 0.35;
  p.rot('footR', clamp(-cur[THR] - cur[SHR], -0.7, 0.7) * level + sole[0], 0, -cur[SPREAD] * 0.5);
  p.rot('footL', clamp(-cur[THL] - cur[SHL], -0.7, 0.7) * level + sole[1], 0, cur[SPREAD] * 0.5);
  p.rot('tabard', cur[TAB] + flinch * 0.1, 0, -cur[ROLL] * 0.8);
  p.rot('tails', cur[TAIL] - flinch * 0.12, 0, -cur[ROLL]);

  // Halo and jets. A shot-off halo hangs from its mount, dark and coughing.
  const glow = cur[GLOW];
  let jet = cur[JET], haloJet = cur[HJET];
  if (lost) {
    const swing = Math.sin(t * 3.7 + ph) * 0.07 * (u.state === S.DYING ? 0 : 1);
    p.rot('halo', 0.3, 0.1, 0.5 + swing);
    p.move('halo', 0.05, -0.1, 0.02);
    p.glow('halo', 0.05 + (Math.sin(t * 23 + ph) * Math.sin(t * 7.3) > 0.55 ? 0.9 : 0));
    p.glow('chest', 0.5 + 0.9 * Math.abs(Math.sin(t * 9 + ph)));
    p.hide('haloFire');
    haloJet = 0;
    if (jet > 0.05) jet *= Math.sin(t * 29 + ph) * Math.sin(t * 11) > 0.1 ? 0.55 : 0;
  } else {
    const fall = u.state === S.DYING ? cur[DROP] : 0;
    p.rot('halo', Math.sin(t * 1.3 + ph) * 0.025 + 0.55 * fall + shake, 0, Math.sin(t * 0.9 + ph) * 0.03 + 0.35 * fall + shake * 2);
    p.move('halo', 0, Math.sin(t * 2.1 + ph) * 0.013 * (1 - fall), 0.06 * fall);
    p.glow('halo', glow);
    p.glow('chest', glow);
  }
  if (u.state === S.DYING || u.state === S.STAGGER) {
    p.glow('head', Math.min(1.4, glow + 0.08));
    p.glow('hips', Math.min(1.2, glow + 0.08));
    p.glow('shinR', Math.min(1, glow + 0.08));
    p.glow('shinL', Math.min(1, glow + 0.08));
  }
  const charge = u.state === S.ATTACK && u.shotTime > st ? sm(st / 0.6) : 0;
  p.glow('foreR', (u.state === S.DYING ? glow : 1) + recoil * 2.6 + charge * 2.6);

  const flick = 0.93 + 0.07 * Math.sin(t * 27 + ph) * Math.sin(t * 13 + ph);
  if (haloJet < 0.06) p.hide('haloFire');
  else { p.scale('haloFire', (0.45 + haloJet * 0.55) * flick); p.glow('haloFire', 0.45 + haloJet * 0.3); }
  if (jet < 0.06) p.hide('podFire');
  else { p.scale('podFire', jet * flick); p.glow('podFire', 0.42 + jet * 0.28); }
}

function nozzle(ctx, side) {
  return ctx.partPoint('chest', [POD.x * side, 1.14, POD.z]);
}

export default {
  id: 'deacon',
  motion: { legs: [{ upper: 'thighR', lower: 'shinR', foot: 'footR' }, { upper: 'thighL', lower: 'shinL', foot: 'footL' }] },
  // A shot-off halo is not thrown away: it hangs from its mount (see pose) and stays plating.
  breaks: { halo: [] },
  build,
  pose,
  frame(u, dt, ctx) {
    if (u.dist > 120 || !ctx?.fx) return;
    const S = K.anim.STATE, d = u.data;
    const jetting = u.state === S.JUMP || u.state === S.SPECIAL || u.state === S.SPECIAL2 || u.state === S.CLIMB;
    const lost = u.lost('thruster') || u.lost('halo');
    d.puff = (d.puff ?? 0) - dt;
    if (d.puff > 0) return;
    if (jetting) {
      d.puff = lost ? 0.22 : 0.11;
      d.side = -(d.side ?? 1);
      const at = nozzle(ctx, d.side);
      if (at) ctx.fx.emit('smoke', at, { count: 1, scale: lost ? 0.55 : 0.4 });
    } else if (lost && u.state !== S.DYING) {
      d.puff = 0.35 + 0.5 * Math.abs(Math.sin(u.age * 7.1 + u.seed * 9));
      const at = ctx.partPoint('chest', [0, 1.66, 0.34]);
      if (at) {
        ctx.fx.sparks(at[0], at[1], at[2], 4, { speed: 3.2, size: 0.6, life: 0.28 });
        ctx.fx.emit('smoke', at, { count: 1, scale: 0.35 });
      }
    } else d.puff = 0.2;
  },
  custom(name, args, ctx) {
    if (!ctx?.fx || !ctx.partPoint) return;
    if (name === 'jump' || name === 'launch' || name === 'jet' || name === 'takeoff') {
      for (const side of [1, -1]) {
        const at = nozzle(ctx, side);
        if (!at) return;
        ctx.fx.emit('smoke', at, { count: 4, scale: 0.8 });
        ctx.fx.emit('ember', at, { count: 5, scale: 0.6 });
      }
    } else if (name === 'land' || name === 'crash' || name === 'slam') {
      const at = ctx.partPoint('hips', [0, 0.15, 0]);
      if (!at) return;
      ctx.fx.emit('dust', at, { count: 8, scale: 1.2 });
      ctx.fx.sparks(at[0], at[1], at[2], 8, { speed: 5, size: 0.8, life: 0.35 });
      ctx.fx.shakeAt?.(at[0], at[1], at[2], name === 'land' ? 1.5 : 3);
    } else if (name === 'thruster' || name === 'thrusterLost' || name === 'halo') {
      const at = ctx.partPoint('chest', [0, 1.8, 0.28]);
      if (!at) return;
      ctx.fx.sparks(at[0], at[1], at[2], 18, { speed: 7, size: 1, life: 0.5 });
      ctx.fx.shards(at[0], at[1], at[2], 7, 0.06);
      ctx.fx.emit('smoke', at, { count: 5, scale: 0.9 });
    }
  },
};
