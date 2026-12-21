// SERAPH: reliquary gunship. A layered ceramic hull with a lit chapel nose, organ pipes and a halo,
// carried by four ring rotors on feathered wing arms; two rocket boxes under the shoulders.
// Every rotor (duct + blades) and each rocket box is one breakable zone; the only core material sits
// in the rotor hubs, the unit's weak points.
import { kit as K } from '../kit.js';
import { PODS, RUN_PITCH, podPitchFor } from '../../../../../shared/invasion/units/seraph.js';

const FANS = [
  { name: 'fanFL', blades: 'bladesFL', sx: -1, sz: -1, dir: 1 },
  { name: 'fanFR', blades: 'bladesFR', sx: 1, sz: -1, dir: -1 },
  { name: 'fanRL', blades: 'bladesRL', sx: -1, sz: 1, dir: -1 },
  { name: 'fanRR', blades: 'bladesRR', sx: 1, sz: 1, dir: 1 },
];
const FX_ = 2.0, FY = 1.95, FZ = 1.4;
const CY = 1.42, EX = 0.66, EY = 0.6; // fuselage axis height and ellipse radii
const PROFILE = [[0.0, -1.78], [0.42, -1.7], [0.72, -1.45], [0.95, -1.0], [1.0, -0.3], [0.92, 0.5], [0.7, 1.1], [0.45, 1.55], [0.25, 1.85], [0.0, 1.95]];

const radiusAt = z => {
  for (let i = 1; i < PROFILE.length; i++) {
    const [r1, z1] = PROFILE[i], [r0, z0] = PROFILE[i - 1];
    if (z <= z1) return r0 + (r1 - r0) * Math.max(0, (z - z0) / (z1 - z0));
  }
  return 0;
};

/** Low-poly lancet slab standing on y 0 (kit.geo.arch spends too many triangles for this count of them). */
function lancet(kit, w, h, d, o = {}) {
  const T = kit.THREE, b = o.bevel ?? 0, point = o.point ?? 0.85, seg = o.seg ?? 3;
  const shape = inset => {
    const s = new T.Shape(), hw = w / 2 - inset, top = h - inset;
    const spring = Math.max(inset, top - hw * (1 + 0.55 * point)), ctrl = spring + (top - spring) * 0.64;
    s.moveTo(-hw, inset); s.lineTo(-hw, spring);
    s.quadraticCurveTo(-hw, ctrl, 0, top); s.quadraticCurveTo(hw, ctrl, hw, spring);
    s.lineTo(hw, inset); s.closePath();
    return s;
  };
  const outline = shape(b);
  if (o.frame) outline.holes.push(new T.Path(shape(b + o.frame).getPoints(seg).reverse()));
  let g = new T.ExtrudeGeometry(outline, { depth: d - b * 2, curveSegments: seg, bevelEnabled: b > 0,
    bevelThickness: b, bevelSize: b, bevelSegments: 1, steps: 1 });
  g.translate(0, 0, -(d - b * 2) / 2);
  g.userData.mat = o.mat || 'ceramic';
  g = kit.merge([g]);
  if (o.rot) g.applyMatrix4(new T.Matrix4().makeRotationFromEuler(new T.Euler(o.rot[0], o.rot[1], o.rot[2], 'YXZ')));
  if (o.at) g.translate(o.at[0], o.at[1], o.at[2]);
  return g;
}

function xcross(kit, size, o = {}) {
  const { geo, THREE: T } = kit, t = size * 0.2, d = o.d ?? size * 0.12;
  const g = kit.merge([geo.box(t, size, d, { mat: 'brass', bevel: 0 }), geo.box(size * 0.64, t, d, { mat: 'brass', bevel: 0, at: [0, size * 0.16, 0] })]);
  if (o.rot) g.applyMatrix4(new T.Matrix4().makeRotationFromEuler(new T.Euler(o.rot[0], o.rot[1], o.rot[2], 'YXZ')));
  if (o.at) g.translate(o.at[0], o.at[1], o.at[2]);
  return g;
}

function fuselage(kit) {
  const { geo, THREE: T } = kit;
  const out = [];
  // Dark gunmetal core body.
  const core = geo.lathe(PROFILE.map(([r, z]) => [r * 0.93, z]), { mat: 'steel', seg: 16 });
  core.rotateX(Math.PI / 2);
  core.scale(EX, EY, 1);
  core.translate(0, CY, 0);
  out.push(core);
  // Three overlapping ceramic shells over the back and flanks, open at the belly.
  const shells = [[-1.66, -0.6, 1.0, 1.94, 'ceramic'], [-0.68, 0.6, 1.05, 2.12, 'ceramic'], [0.52, 1.72, 1.06, 2.28, 'ceramic']];
  for (const [z0, z1, grow, half, mat] of shells) {
    const points = [];
    const steps = 4;
    for (let i = 0; i <= steps; i++) {
      const z = z0 + (z1 - z0) * i / steps;
      const flare = 1 + 0.05 * (i / steps);
      points.push(new T.Vector2(Math.max(0.05, radiusAt(z) * grow * flare), z));
    }
    const g = new T.LatheGeometry(points, 12, Math.PI - half, half * 2);
    g.rotateX(Math.PI / 2);
    g.scale(EX, EY, 1);
    g.translate(0, CY, 0);
    g.userData.mat = mat;
    out.push(kit.merge([g]));
    // Brass hem along the trailing edge of the shell.
    const R = radiusAt(z1) * grow * 1.05;
    const hem = geo.torus(R, 0.03, { axis: 'z', arc: half * 2, seg: 12, tubeSeg: 3 });
    hem.rotateZ(Math.PI / 2 - half);
    hem.scale(EX, EY, 1);
    hem.translate(0, CY, z1);
    out.push(hem);
  }
  return out;
}

function chapel(kit) {
  const { geo } = kit;
  const out = [
    lancet(kit, 0.92, 1.08, 0.3, { at: [0, 0.98, -1.77], point: 0.85, bevel: 0.05, seg: 5 }),
    lancet(kit, 0.72, 0.92, 0.12, { mat: 'brass', at: [0, 1.04, -1.95], point: 0.9, frame: 0.07, seg: 5 }),
    lancet(kit, 0.55, 0.77, 0.06, { mat: 'amber', at: [0, 1.12, -1.95], point: 0.9, seg: 5 }),
    geo.box(0.04, 0.66, 0.05, { mat: 'brass', at: [0, 1.45, -2.0], bevel: 0 }),
    geo.box(0.42, 0.04, 0.05, { mat: 'brass', at: [0, 1.5, -2.0], bevel: 0 }),
    geo.box(1.0, 0.09, 0.42, { mat: 'shade', at: [0, 0.96, -1.78], bevel: 0 }),
  ];
  // Gable roof over the window, with a finial.
  for (const s of [-1, 1]) {
    out.push(geo.box(0.66, 0.07, 0.56, { at: [s * 0.28, 1.95, -1.68], rot: [0, 0, -s * 0.72], bevel: 0.028 }));
    out.push(geo.cone(0.06, 0.28, { at: [s * 0.54, 1.86, -1.82], seg: 6 }));
  }
  out.push(geo.cone(0.075, 0.36, { at: [0, 2.3, -1.78], seg: 6 }));
  return out;
}

function arms(kit) {
  const { geo } = kit;
  const out = [];
  for (const { sx, sz } of FANS) {
    const a = [sx * 0.5, 1.68, sz * 0.72], b = [sx * 1.36, 1.89, sz * 1.14];
    out.push(geo.limb(a, b, 0.14, { r2: 0.095, seg: 7 }));
    out.push(geo.sphere(0.22, { at: [sx * 0.6, 1.72, sz * 0.77], seg: [8, 5] }));
    out.push(geo.tube([sx * 0.55, 1.5, sz * 0.58], [sx * 1.2, 1.79, sz * 1.04], 0.04, { mat: 'brass', seg: 5 }));
    out.push(geo.sphere(0.135, { mat: 'brass', at: b, seg: [7, 4] }));
    // Ceramic cowl over the arm and three layered flight feathers fanning off it, tips raised:
    // together the four fans read as a halo of wings.
    const out_ = Math.atan2(b[0] - a[0], b[2] - a[2]);
    out.push(geo.box(0.33, 0.14, 0.78, { at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + 0.12, (a[2] + b[2]) / 2], rot: [-0.23, out_, 0], bevel: 0.06 }));
    const spread = [[0.3, 0.84, 0.34, 0.34], [0.72, 0.7, 0.3, 0.26], [1.12, 0.55, 0.26, 0.2]];
    for (let f = 0; f < 3; f++) {
      const [turn, len, wid, lift] = spread[f];
      const g = lancet(kit, wid, len, 0.05, { mat: f === 1 ? 'shade' : 'ceramic', point: 1, seg: 3, bevel: 0.014 });
      g.rotateX(Math.PI / 2 - lift);
      // Point the feather outward, fanned toward the gap between front and rear rotors.
      const flat = out_ + (sz < 0 ? -sx : sx) * turn;
      g.rotateY(flat);
      g.translate(sx * 0.6 + (b[0] - a[0]) * 0.12, 1.86 + f * 0.035, sz * 0.66 + (b[2] - a[2]) * 0.12);
      out.push(g);
    }
  }
  return out;
}

function dressing(kit) {
  const { geo } = kit;
  const out = [];
  // Organ pipes on the back.
  const pipes = [[-0.34, 0.2], [-0.17, 0.33], [0, 0.46], [0.17, 0.33], [0.34, 0.2]];
  for (const [x, h] of pipes) {
    const base = CY + EY * 1.02 * Math.sqrt(Math.max(0.2, 1 - (x / EX) ** 2)) - 0.06;
    out.push(geo.cyl(0.072, h, { mat: 'brass', at: [x, base + h / 2, -0.55], seg: 8 }));
    out.push(geo.cone(0.1, 0.13, { mat: 'steel', at: [x, base + h + 0.05, -0.55], seg: 8 }));
    out.push(geo.box(0.06, 0.035, 0.03, { mat: 'amber', at: [x, base + h * 0.55, -0.62], bevel: 0 }));
  }
  out.push(geo.box(0.98, 0.1, 0.3, { mat: 'steel', at: [0, 1.97, -0.55], bevel: 0 }));
  // Spine ridge to the tail.
  out.push(geo.tube([0, 2.03, -0.3], [0, 1.99, 0.6], 0.06, { mat: 'brass', seg: 5 }));
  // Tail fin and thruster.
  out.push(lancet(kit, 0.62, 0.86, 0.09, { at: [0, 1.56, 1.66], rot: [0, Math.PI / 2, 0.3], point: 1, bevel: 0.03, seg: 4 }));
  out.push(xcross(kit, 0.34, { at: [0.065, 2.0, 1.74], rot: [0, Math.PI / 2, 0], d: 0.035 }));
  out.push(xcross(kit, 0.34, { at: [-0.065, 2.0, 1.74], rot: [0, Math.PI / 2, 0], d: 0.035 }));
  out.push(geo.cyl(0.23, 0.34, { mat: 'brass', axis: 'z', at: [0, 1.36, 1.9], r2: 0.19, seg: 10 }));
  out.push(geo.cyl(0.165, 0.1, { mat: 'amber', axis: 'z', at: [0, 1.36, 2.07], seg: 9 }));
  out.push(geo.cone(0.14, 0.34, { mat: 'flame', axis: 'z', at: [0, 1.36, 2.03], seg: 8 }));
  // Belly: ribs and a lit cross, which is what players looking up actually see.
  for (const z of [-0.95, -0.15, 0.65]) {
    const R = radiusAt(z) * 0.97;
    const rib = geo.torus(R, 0.04, { mat: 'brass', axis: 'z', arc: 2.2, seg: 8, tubeSeg: 3 });
    rib.rotateZ(-Math.PI / 2 - 1.1);
    rib.scale(EX, EY, 1);
    rib.translate(0, CY, z);
    out.push(rib);
  }
  out.push(geo.box(0.1, 0.07, 1.34, { mat: 'amber', at: [0, CY - EY * 0.92, 0.12], bevel: 0 }));
  out.push(geo.box(0.6, 0.07, 0.1, { mat: 'amber', at: [0, CY - EY * 0.91, -0.32], bevel: 0 }));
  // Arched flank windows and cheek crosses.
  for (const s of [-1, 1]) {
    for (let i = 0; i < 2; i++) {
      const z = -0.16 + i * 0.5, x = s * EX * radiusAt(z) * 1.055;
      out.push(lancet(kit, 0.21, 0.4, 0.07, { mat: 'amber', at: [x, 1.28, z], rot: [0, s * Math.PI / 2, 0], point: 0.9 }));
      out.push(lancet(kit, 0.32, 0.52, 0.05, { mat: 'brass', at: [x - s * 0.01, 1.22, z], rot: [0, s * Math.PI / 2, 0], point: 0.9, frame: 0.05 }));
    }
    out.push(xcross(kit, 0.3, { at: [s * 0.6, 1.52, -1.08], rot: [0, s * (Math.PI / 2 - 0.28), 0], d: 0.04 }));
    // Rocket box trunnions.
    out.push(geo.cyl(0.09, 0.36, { mat: 'brass', axis: 'x', at: [s * 0.46, 0.82, -0.72], seg: 8 }));
    out.push(geo.tube([s * 0.3, 1.02, -0.72], [s * 0.5, 0.82, -0.72], 0.085, { seg: 6 }));
  }
  return out;
}

function duct(kit, sx, sz) {
  const { geo, THREE: T } = kit;
  const out = [];
  const lathe = (pts, mat, seg, start = 0, len = Math.PI * 2) => {
    const g = new T.LatheGeometry(pts.map(([r, y]) => new T.Vector2(r, y)), seg, start, len);
    g.userData.mat = mat;
    return kit.merge([g]);
  };
  // Dark core ring with a brass throat, then four ceramic plates with seams between them.
  out.push(lathe([[0.63, -0.13], [0.74, -0.14], [0.765, 0], [0.74, 0.14], [0.63, 0.13]], 'steel', 18));
  out.push(lathe([[0.64, 0.135], [0.605, 0.07], [0.605, -0.07], [0.64, -0.135]], 'brass', 18));
  for (let i = 0; i < 4; i++) {
    out.push(lathe([[0.7, -0.165], [0.79, -0.11], [0.802, 0.05], [0.755, 0.158], [0.63, 0.14]], 'ceramic', 4,
      i * Math.PI / 2 + 0.07 + Math.PI / 4, Math.PI / 2 - 0.14));
    const a = i * Math.PI / 2 + Math.PI / 4;
    out.push(geo.box(0.11, 0.3, 0.15, { mat: 'brass', at: [Math.sin(a) * 0.75, 0, Math.cos(a) * 0.75], rot: [0, a, 0], bevel: 0 }));
  }
  // Stators under the blades.
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2, s = Math.sin(a), c = Math.cos(a);
    out.push(geo.tube([s * 0.15, -0.1, c * 0.15], [s * 0.64, -0.06, c * 0.64], 0.045, { mat: 'dark', seg: 5 }));
  }
  // Hub: brass housing, big burning lens below (seen from the ground), smaller one on top.
  out.push(geo.cyl(0.215, 0.25, { mat: 'brass', at: [0, -0.05, 0], seg: 10 }));
  out.push(geo.sphere(0.19, { mat: 'core', at: [0, -0.175, 0], scale: [1, 0.72, 1], seg: [10, 4], theta: [Math.PI / 2, Math.PI / 2] }));
  out.push(geo.torus(0.2, 0.032, { mat: 'brass', at: [0, -0.175, 0], seg: 10, tubeSeg: 3 }));
  // Inboard clamp where the wing arm bites in.
  const inward = Math.atan2(-sx * 0.86, -sz * 0.42);
  out.push(geo.box(0.3, 0.27, 0.22, { mat: 'steel', at: [Math.sin(inward) * 0.72, -0.04, Math.cos(inward) * 0.72], rot: [0, inward, 0], bevel: 0 }));
  const merged = kit.merge(out);
  merged.translate(sx * FX_, FY, sz * FZ);
  return merged;
}

function blades(kit, sx, sz, dir) {
  const { geo, THREE: T } = kit;
  const out = [];
  for (let i = 0; i < 6; i++) {
    // Cambered, tapering blade.
    let g = new T.BoxGeometry(0.43, 0.022, 0.18, 3, 1, 1);
    const pos = g.getAttribute('position');
    for (let v = 0; v < pos.count; v++) {
      const x = pos.getX(v) / 0.215;
      pos.setXYZ(v, pos.getX(v), pos.getY(v) + 0.03 * (1 - x * x), pos.getZ(v) * (1 + 0.22 * x) + dir * 0.035 * x * x);
    }
    g.computeVertexNormals();
    g.userData.mat = i % 3 ? 'steel' : 'shade';
    g = kit.merge([g]);
    g.rotateX(dir * 0.42);
    g.translate(0.385, 0, 0);
    g.rotateY(i * Math.PI / 3);
    g.translate(0, 0.02, 0);
    out.push(g);
  }
  out.push(geo.cyl(0.2, 0.14, { mat: 'steel', at: [0, 0.085, 0], r2: 0.16, seg: 8 }));
  out.push(geo.sphere(0.135, { mat: 'core', at: [0, 0.15, 0], scale: [1, 0.72, 1], seg: [9, 3], theta: [0, Math.PI / 2] }));
  out.push(geo.box(0.05, 0.05, 0.36, { mat: 'brass', at: [0, 0.21, 0], bevel: 0 }));
  out.push(geo.box(0.36, 0.05, 0.05, { mat: 'brass', at: [0, 0.21, 0], bevel: 0 }));
  const merged = kit.merge(out);
  merged.translate(sx * FX_, FY, sz * FZ);
  return merged;
}

function pod(kit, s) {
  const { geo } = kit;
  const x = s * 0.76, y = 0.71;
  const out = [
    geo.box(0.47, 0.5, 1.02, { at: [x, y, -0.98], bevel: 0.11 }),
    geo.box(0.44, 0.45, 0.12, { mat: 'dark', at: [x, y, -1.49], bevel: 0 }),
    geo.box(0.5, 0.53, 0.1, { mat: 'brass', at: [x, y, -1.3], bevel: 0 }),
    geo.box(0.495, 0.525, 0.09, { mat: 'brass', at: [x, y, -0.66], bevel: 0 }),
    geo.box(0.38, 0.38, 0.2, { mat: 'steel', at: [x, y, -0.43], bevel: 0 }),
    xcross(kit, 0.3, { at: [x + s * 0.24, y, -0.98], rot: [0, s * Math.PI / 2, 0], d: 0.035 }),
    geo.cone(0.07, 0.24, { at: [x, y + 0.34, -1.3], seg: 6 }),
  ];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 2; col++) {
      const tx = x + (col - 0.5) * 0.205, ty = y + (row - 1) * 0.142;
      out.push(geo.cyl(0.064, 0.09, { mat: 'brass', axis: 'z', at: [tx, ty, -1.565], seg: 6, open: true }));
      out.push(geo.cyl(0.057, 0.06, { mat: 'amber', axis: 'z', at: [tx, ty, -1.555], seg: 6 }));
    }
  }
  return out;
}

function banner(kit, s) {
  const { geo } = kit;
  const x = s * 0.31, z = -1.62, top = 0.97;
  return [
    geo.tube([x - 0.21, top, z], [x + 0.21, top, z], 0.03, { mat: 'brass', seg: 6 }),
    lancet(kit, 0.36, 0.7, 0.028, { mat: 'cloth', at: [x, top, z], rot: [0, 0, Math.PI], point: 1 }),
    lancet(kit, 0.28, 0.61, 0.05, { mat: 'ceramic', at: [x, top - 0.025, z], rot: [0, 0, Math.PI], point: 1 }),
    xcross(kit, 0.32, { at: [x, top - 0.28, z], d: 0.075 }),
  ];
}

function eye(kit) {
  const { geo } = kit;
  return [
    geo.sphere(0.25, { mat: 'ceramic', at: [0, 0.8, -1.5], seg: [12, 7] }),
    geo.torus(0.255, 0.03, { mat: 'brass', at: [0, 0.8, -1.5], seg: 14, tubeSeg: 3 }),
    geo.cyl(0.14, 0.14, { mat: 'dark', axis: 'z', at: [0, 0.79, -1.72], seg: 10 }),
    geo.box(0.2, 0.055, 0.04, { mat: 'amber', at: [0, 0.79, -1.8], bevel: 0 }),
    geo.box(0.05, 0.19, 0.04, { mat: 'amber', at: [0, 0.79, -1.8], bevel: 0 }),
  ];
}

const HALO = [0, 1.96, 0.85];
function halo(kit) {
  const { geo } = kit;
  const [x, y, z] = HALO;
  const out = [
    geo.torus(0.5, 0.036, { mat: 'brass', axis: 'z', at: [x, y, z], seg: 28, tubeSeg: 4 }),
    geo.torus(0.445, 0.02, { mat: 'amber', axis: 'z', at: [x, y, z], seg: 22, tubeSeg: 3 }),
  ];
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4, long = i % 2 ? 0.14 : 0.23;
    out.push(geo.cone(0.04, long, { mat: 'brass', at: [x - Math.sin(a) * (0.47 - long / 2), y + Math.cos(a) * (0.47 - long / 2), z], rot: [0, 0, a + Math.PI], seg: 5 }));
  }
  return out;
}

function fire(kit) {
  const { geo } = kit;
  const out = [];
  const tongues = [[0, 0.55, 0.19, 0.6], [-0.3, 0.95, 0.15, 0.48], [0.32, 0.3, 0.14, 0.52], [0.12, 1.3, 0.13, 0.42], [-0.2, -0.05, 0.12, 0.4], [0.22, 0.85, 0.1, 0.34]];
  // Teardrop tongues that lick backwards, each with a smaller hot heart.
  for (const [x, z, r, h] of tongues) {
    const y = 1.96 - Math.abs(x) * 0.4 - Math.max(0, z - 0.6) * 0.12, lick = [0.5, 0, -x * 0.8];
    out.push(geo.lathe([[0, 0], [r * 0.8, h * 0.1], [r, h * 0.28], [r * 0.6, h * 0.56], [r * 0.22, h * 0.8], [0, h]], { mat: 'flame', at: [x, y, z], rot: lick, seg: 6 }));
    out.push(geo.lathe([[0, 0], [r * 0.7, h * 0.14], [r * 0.4, h * 0.42], [0, h * 0.66]], { mat: 'amber', at: [x, y, z - r * 0.55], rot: [0.62, 0, -x], seg: 5 }));
  }
  return out;
}

/** Where a lost zone smokes from: the wing-arm stumps and the rocket box trunnions. */
const WOUNDS = [...FANS.map(f => [f.name, f.sx * 1.38, 1.9, f.sz * 1.15]), ['podL', -0.64, 0.82, -0.72], ['podR', 0.64, 0.82, -0.72]];

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

export default {
  id: 'seraph',
  motion: { lean: 0.7, free: ['bladesFL', 'bladesFR', 'bladesRL', 'bladesRR', 'halo', 'fire'], fall: null },
  build(kit) {
    const parts = [{ name: 'hull', parent: -1, pivot: [0, CY, 0], geometry: [fuselage(kit), chapel(kit), arms(kit), dressing(kit)], shadow: true }];
    for (const f of FANS) {
      const pivot = [f.sx * FX_, FY, f.sz * FZ], at = parts.length;
      parts.push({ name: f.name, parent: 0, pivot, geometry: duct(kit, f.sx, f.sz), shadow: true });
      parts.push({ name: f.blades, parent: at, pivot: pivot.slice(), geometry: blades(kit, f.sx, f.sz, f.dir), shadow: false });
    }
    parts.push(
      { name: 'podL', parent: 0, pivot: PODS.podL.pivot.slice(), geometry: pod(kit, -1), shadow: true },
      { name: 'podR', parent: 0, pivot: PODS.podR.pivot.slice(), geometry: pod(kit, 1), shadow: true },
      { name: 'bannerL', parent: 0, pivot: [-0.31, 0.97, -1.62], geometry: banner(kit, -1), shadow: false },
      { name: 'bannerR', parent: 0, pivot: [0.31, 0.97, -1.62], geometry: banner(kit, 1), shadow: false },
      { name: 'eye', parent: 0, pivot: [0, 0.8, -1.5], geometry: eye(kit), shadow: false },
      { name: 'halo', parent: 0, pivot: HALO.slice(), geometry: halo(kit), shadow: false },
      { name: 'fire', parent: 0, pivot: [0, 1.86, 0.6], geometry: fire(kit), shadow: false },
    );
    return { parts };
  },

  pose(p, u, t) {
    const A = K.anim, S = A.STATE, d = u.data, seed = u.seed * 6.283;
    if (!d.spin) { d.spin = [seed, seed + 1, seed + 2, seed + 3]; d.halo = seed; d.t = t; d.yaw = u.yaw; d.bank = 0; d.side = 0; d.shot = Infinity; }
    let dt = t - d.t;
    d.t = t;
    if (!(dt > 0)) dt = 0; else if (dt > 0.1) dt = 0.1;
    if (dt > 0) {
      const rate = wrap(u.yaw - d.yaw) / dt;
      d.bank += (clamp(rate * 0.55, -0.42, 0.42) - d.bank) * Math.min(1, dt * 3.5);
      d.yaw = u.yaw;
    }
    if (u.shotTime + 0.02 < d.shot) d.side ^= 1;
    d.shot = u.shotTime;

    const st = u.state, T = u.stateTime, ph = t + seed;
    const k = A.clamp01(u.speed / ((u.def?.speed ?? 12) * 0.8));
    const aimP = clamp(u.aimPitch || 0, -1.1, 0.5), aimY = clamp(u.aimYaw || 0, -1.4, 1.4);
    const flinch = A.flinch(u), kick = A.recoil(u, 7);
    let lost = 0, lostX = 0, lostZ = 0;
    for (const f of FANS) if (u.lost(f.name)) { lost++; lostX += f.sx; lostZ += f.sz; }

    // Hit zones only turn with the unit's yaw: while it can be shot, the hull tilts a little and the
    // parts (pods, eye, halo, rotors) do the acting.
    let pitch = -0.1 * k + clamp((u.vy || 0) * 0.012, -0.07, 0.07);
    let yaw = clamp(aimY * 0.06, -0.07, 0.07);
    let roll = clamp(d.bank * 0.3, -0.1, 0.1) + Math.sin(ph * 1.1) * 0.025;
    let dx = Math.sin(ph * 0.83) * 0.06, dy = Math.sin(ph * 1.6) * 0.09 + Math.sin(ph * 2.7) * 0.03, dz = 0;
    let rpm = A.lerp(14, 19, k), vector = -0.2 * k, glow = 1, podGlow = 0, podPitch = -0.06, podSpread = 0;
    let haloSpin = 0.5, haloTilt = -0.5, haloGlow = 1 + Math.sin(ph * 2.2) * 0.15;
    let eyePitch = aimP, eyeYaw = aimY - yaw, die = 0, blaze = 0, coreBoost = 0;

    if (st === S.IDLE) {
      eyeYaw += Math.sin(ph * 0.7) * 0.55;
      eyePitch += -0.3 + Math.sin(ph * 1.13) * 0.2;
      podPitch = -0.14 + Math.sin(ph * 0.9) * 0.05;
    } else if (st === S.WINDUP && u.lost('podL') && u.lost('podR')) {
      // Dive windup: nose up, the whole frame shakes, fire catches and the cores beat faster and faster.
      const c = A.smooth(T / 1.8);
      const beat = 0.5 + 0.5 * Math.sin(T * (7 + 9 * c));
      pitch += 0.13 * c + Math.sin(T * 31) * 0.035 * c;
      roll += Math.sin(T * 27) * 0.04 * c;
      dz += 0.35 * c; dx += Math.sin(T * 37) * 0.06 * c;
      rpm += 14 * c; vector += 0.25 * c;
      glow += c * (0.5 + 1.3 * beat); coreBoost = c * (0.6 + 1.6 * beat);
      haloSpin = 0.5 + 12 * c; haloTilt -= 0.4 * c; haloGlow += 1.5 * c + 2.5 * c * beat;
      blaze = 0.25 + 0.55 * c;
    } else if (st === S.WINDUP) {
      // Run windup: rear back, then settle nose-down while the tubes drop onto the lane and charge up.
      const x = A.phase(u, 1.75);
      const rear = A.bump(x / 0.3), c = A.smooth((x - 0.15) / 0.6), hot = A.smooth((x - 0.72) / 0.25);
      const blink = 0.5 + 0.5 * Math.sin(T * 16);
      pitch = A.lerp(pitch, RUN_PITCH, c) + 0.12 * rear;
      dy += 0.2 * rear;
      dz += 0.3 * rear;
      roll *= 1 - 0.7 * c;
      rpm += 10 * c; vector -= 0.14 * c; glow += 0.6 * c;
      podPitch = A.lerp(podPitch, podPitchFor(aimP), c); podSpread = 0.1 * A.bump(x / 0.7);
      podGlow = 1.6 * c + 2.4 * hot * blink;
      haloSpin = 0.5 + 7 * c; haloTilt -= 0.3 * c; haloGlow += 2.4 * c + 1.5 * hot * blink;
    } else if (st === S.ATTACK) {
      const weave = Math.sin(T * 2.6 + seed);
      pitch = RUN_PITCH + kick * 0.04;
      roll = weave * 0.08;
      dx = weave * 0.1; dy *= 0.5;
      rpm = 25; vector -= 0.12; glow += 0.4 + kick * 1.6;
      podPitch = podPitchFor(aimP); podGlow = 0.9;
      haloSpin = 5; haloTilt -= 0.2; haloGlow += 1.6 + kick * 2;
    } else if (st === S.SPECIAL || st === S.SPECIAL2) {
      // The dive: nose into it, on fire, everything at the stop.
      const c = A.smooth(T / 0.35);
      pitch = -0.22 * c + Math.sin(T * 29) * 0.025;
      roll = Math.sin(T * 5 + seed) * 0.08;
      rpm = 32; vector = -0.18 * c; glow = 2 + 0.5 * Math.sin(T * 19); coreBoost = 1.4;
      podPitch = -0.3;
      haloSpin = 14; haloTilt = -0.5 - 0.6 * c; haloGlow = 3.5;
      eyePitch = -0.7; eyeYaw = 0;
      blaze = 1.25;
    } else if (st === S.STAGGER) {
      const b = Math.exp(-T * 2.1);
      roll += Math.sin(T * 9) * 0.14 * b; pitch += (0.1 + Math.sin(T * 7.3) * 0.07) * b;
      yaw += Math.sin(T * 5.5) * 0.1 * b; dy -= 0.25 * A.bump(T / 1.1);
      rpm = A.lerp(rpm, 8 + Math.sin(T * 23) * 4, b); glow = 1 - 0.55 * b * (0.5 + 0.5 * Math.sin(T * 31));
      podPitch = -0.3 * b;
      eyePitch -= 0.6 * b;
      haloSpin = 0.5 - 3 * b; haloTilt += 0.5 * b;
    } else if (st === S.DYING) {
      // A crash from flying height lasts about a second and a half.
      die = A.clamp01(T / 1.5);
      const e = A.smooth(die), s = Math.min(T, 4);
      const turn = 1.6 * s + 1.5 * s * s, orbit = 0.95 * e;
      yaw += turn;
      dx = Math.sin(turn * 0.55 + seed) * orbit; dz = Math.cos(turn * 0.55 + seed) * orbit;
      dy -= 0.65 * e;
      pitch = -0.78 * e + Math.sin(T * 6.1) * 0.13 * (1 - 0.6 * e);
      roll = roll * (1 - e) + 0.72 * e + Math.sin(T * 7.7) * 0.15;
      rpm = A.lerp(21, 3.5, e); vector = Math.sin(T * 5) * 0.2;
      glow = (1 - 0.72 * e) * (0.72 + 0.28 * Math.sin(T * 27 + seed));
      podPitch = -0.7 * e; podSpread = 0.22 * e;
      haloSpin = 8 * (1 - e); haloTilt = -0.5 - 0.75 * e; haloGlow = glow * (1 - 0.8 * e);
      eyePitch = -0.9 * e; eyeYaw = Math.sin(T * 8) * 0.5 * (1 - e);
    } else if (st === S.JUMP || st === S.CLIMB) {
      rpm = 24; pitch += 0.08; vector *= 0.4;
    }

    // Missing rotors: the frame sags toward the hole and the survivors have to work.
    if (lost) {
      const w = lost * (die > 0 ? 0.045 : 0.025);
      roll -= lostX * 0.07;
      pitch += lostZ * 0.05;
      roll += Math.sin(ph * 4.3) * w; pitch += Math.sin(ph * 3.7 + 1) * w;
      dy += Math.sin(ph * 3.1) * w * 1.4 - lost * 0.07;
      rpm *= 1 + lost * 0.12;
    }
    pitch += flinch * 0.04; roll += flinch * 0.04 * (u.seed > 0.5 ? 1 : -1);

    p.rot('hull', pitch, yaw, roll);
    p.move('hull', dx, dy, dz);
    if (die > 0) p.glowAll(glow);
    else p.glow('hull', glow);

    for (let i = 0; i < 4; i++) {
      const f = FANS[i];
      if (u.lost(f.name)) { p.hide(f.name); continue; }
      let rate = rpm;
      if (die > 0 && i === (u.seed * 4 | 0)) rate *= 1 - 0.95 * A.smooth(die * 2);
      d.spin[i] = (d.spin[i] + rate * f.dir * dt) % 6283.1853;
      const trim = Math.sin(ph * 2.3 + i * 1.7) * 0.035;
      p.rot(f.name, f.sz * 0.07 + vector * 0.8 + trim - pitch * 0.18, 0, f.sx * 0.13 - roll * 0.15 + trim * 0.6);
      p.rot(f.blades, 0, d.spin[i], 0);
      if (die === 0) {
        const pulse = 1 + 0.22 * Math.sin(ph * 3.3 + i * 1.57) + flinch * 0.6 + coreBoost;
        p.glow(f.name, pulse); p.glow(f.blades, pulse);
      }
    }

    for (let i = 0; i < 2; i++) {
      const name = i ? 'podR' : 'podL', s = i ? 1 : -1;
      if (u.lost(name)) p.hide(name);
      else {
        // The boxes fire in turn; a lone survivor takes every kick.
        const mine = kick * (d.side === i || u.lost(i ? 'podL' : 'podR') ? 1 : 0.25);
        p.rot(name, podPitch + mine * 0.14, 0, s * podSpread);
        p.move(name, 0, 0, mine * 0.17);
        if (die === 0) p.glow(name, glow + podGlow + mine * 2.2);
      }
      const bn = i ? 'bannerR' : 'bannerL';
      let swing = -0.75 * k - pitch * 0.75 + Math.sin(ph * 1.7 + i * 1.3) * 0.07 + Math.sin(ph * 7.5 + i * 2) * 0.14 * k - kick * 0.3;
      let sway = -roll * 0.75 + Math.sin(ph * 1.3 + i * 2.1) * 0.06;
      if (die > 0) { swing = -0.5 - 0.55 * die + Math.sin(T * 15 + i * 2) * 0.55; sway = s * 0.5 * die + Math.sin(T * 11 + i) * 0.35; }
      p.rot(bn, clamp(swing, -1.3, 0.7), 0, clamp(sway, -0.7, 0.7));
    }

    p.rot('eye', clamp(eyePitch - pitch, -1.2, 0.55), clamp(eyeYaw, -1.0, 1.0), 0);
    if (die === 0) p.glow('eye', glow + kick);

    d.halo = (d.halo + haloSpin * dt) % 6283.1853;
    p.rot('halo', haloTilt, 0, d.halo);
    p.move('halo', 0, die * -0.2, die * 0.3);
    p.glow('halo', haloGlow);

    if (die > 0) {
      const size = 0.55 + 0.75 * A.smooth(die * 1.6);
      p.scale('fire', size * (1 + 0.14 * Math.sin(t * 17 + seed)));
      p.rot('fire', 0.5 + 0.18 * Math.sin(t * 9), 0, 0.2 * Math.sin(t * 12));
      p.glow('fire', 1.2 + 0.4 * Math.sin(t * 23));
    } else if (blaze > 0 || lost >= 2) {
      p.scale('fire', (blaze || 0.5 + 0.12 * lost) * (1 + 0.18 * Math.sin(t * 15 + seed)));
      p.glow('fire', 1.2 + 0.5 * Math.sin(t * 21));
      p.rot('fire', 0.35 + 0.5 * k, 0, 0.15 * Math.sin(t * 10));
    } else p.hide('fire');
  },

  frame(u, dt, ctx) {
    if (u.dist > 170 || !ctx?.fx) return;
    const d = u.data;
    d.fx = (d.fx || 0) - dt;
    if (d.fx > 0) return;
    // On fire while it falls and while it dives.
    if (u.state === K.anim.STATE.DYING || u.state === K.anim.STATE.SPECIAL) {
      d.fx = 0.06;
      const at = ctx.partPoint('hull', [0, 2.0, 0.7]);
      if (!at) return;
      ctx.fx.emit('smoke', at, { count: 2, scale: 1.5 });
      ctx.fx.emit('fire', at, { count: 2, scale: 1.0 });
      if (Math.random() < 0.4) ctx.fx.emit('ember', at, { count: 4, scale: 0.9 });
      return;
    }
    let lost = 0;
    for (const w of WOUNDS) if (u.lost(w[0])) lost++;
    if (!lost) { d.fx = 0.3; return; }
    d.fx = 0.2 / lost;
    let pick = Math.random() * lost | 0;
    for (const [zone, x, y, z] of WOUNDS) {
      if (!u.lost(zone) || pick-- > 0) continue;
      const at = ctx.partPoint('hull', [x, y, z]);
      if (!at) return;
      ctx.fx.emit('smoke', at, { count: 1, scale: 0.9 });
      if (Math.random() < 0.3) ctx.fx.sparks(at[0], at[1], at[2], 5, { speed: 4, size: 0.7, life: 0.3 });
      return;
    }
  },

  // Events of the behavior: 'launch' <box id> per rocket, 'part' <zone id> when a zone breaks, 'crash'.
  custom(name, args, ctx) {
    if (!ctx?.fx || !ctx.partPoint) return;
    const unit = ctx.unit, zone = args?.[0];
    if (name === 'launch') {
      const side = zone === 'podR' ? 1 : 0, pod_ = side ? 'podR' : 'podL', x = side ? 0.76 : -0.76;
      if (unit) {
        ctx.ctx?.units?.shot?.(ctx.n);
        unit.data.side = side; unit.data.shot = -1;
      }
      const front = ctx.partPoint(pod_, [x, 0.71, -1.65]), back = ctx.partPoint(pod_, [x, 0.71, -0.3]);
      if (front) ctx.fx.sparks(front[0], front[1], front[2], 6, { speed: 6, size: 0.9, life: 0.25 });
      if (back) ctx.fx.emit('smoke', back, { count: 3, scale: 0.9 });
    } else if (name === 'part') {
      const w = WOUNDS.find(entry => entry[0] === zone);
      const at = w && ctx.partPoint('hull', [w[1], w[2], w[3]]);
      if (!at) return;
      ctx.fx.sparks(at[0], at[1], at[2], 14, { speed: 7, size: 1, life: 0.4 });
      ctx.fx.shards?.(at[0], at[1], at[2], 8, 0.1);
      ctx.fx.emit('smoke', at, { count: 4, scale: 1.2 });
    } else if (name === 'crash') {
      const at = ctx.partPoint('hull', [0, 1.6, 0]);
      if (!at) return;
      ctx.fx.emit('smoke', at, { count: 8, scale: 2 });
      ctx.fx.emit('fire', at, { count: 6, scale: 1.4 });
      ctx.fx.emit('ember', at, { count: 10, scale: 1.1 });
    }
  },
};
