// REQUIEM: the battleship. An armoured hull like an upturned nave, bone plates over a steel keel, lancet windows lit
// along the belt, a cathedral for a bridge with a rose window to each side and organ pipes for funnels, three twin gun
// houses hanging under the keel and an eye between them. Places: shared/invasion/extras/flagship.js.
//
// The guns turn where the server fires them (extras/flagship/ writes u.data.guns); a destroyed one breaks off.
import { kit as K, UNIT_STATE as S } from '../kit.js';
import { PARTS } from '../../../../../shared/invasion/extras/flagship.js';

const PI = Math.PI, HALF = PI / 2, PIVOT = [0, 13, 0];
const GLASS = [0xff8a1c, 0xc8142c, 0xffb43a, 0xff5a1e];

/** Frames of the hull, bow to stern: [z, half width at the belt, keel, belt, deck, half width of the deck]. */
const FRAMES = [
  [-48, 0.7, 11, 13.2, 15.2, 0.4], [-42, 3.7, 8.4, 12.4, 17, 2.2], [-34, 6.7, 6.3, 11.8, 18.6, 4], [-22, 9, 5.4, 11.4, 19.6, 5.2],
  [-4, 10.4, 5, 11, 20.2, 6], [16, 10.6, 5, 11, 20.2, 6.2], [32, 9.2, 5.8, 11.4, 19.8, 5.4], [42, 7.4, 7.4, 12, 18.8, 4.4], [46, 6, 8.6, 12.4, 18, 3.6],
];
function frame(z) {
  let i = 1;
  while (i < FRAMES.length - 1 && FRAMES[i][0] < z) i++;
  const a = FRAMES[i - 1], b = FRAMES[i], k = Math.max(0, Math.min(1, (z - a[0]) / (b[0] - a[0])));
  return a.map((v, n) => v + (b[n] - v) * k);
}
/** The outline of the starboard half at z, keel to deck, `off` metres off the plates. */
function outline(z, off = 0) {
  const [, w, keel, belt, deck, top] = frame(z);
  return [[0, keel - off], [w * 0.42 + off * 0.3, keel - off], [w + off, belt], [w * 0.97 + off, belt + 3.1], [top + off, deck + off * 0.5], [0, deck + off * 0.5]];
}

/** Flat plates between two outlines: strip `s` of the outline, z0..z1, both sides. */
function plates(T, zs, strips, mat, off = 0) {
  const pos = [];
  const quad = (a, b, c, d) => pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  for (let i = 1; i < zs.length; i++) {
    const A = outline(zs[i - 1], off), B = outline(zs[i], off);
    for (const s of strips) for (const side of [1, -1]) {
      const p = (row, n, z) => [row[n][0] * side, row[n][1], z];
      const q = [p(A, s, zs[i - 1]), p(A, s + 1, zs[i - 1]), p(B, s + 1, zs[i]), p(B, s, zs[i])];
      if (side > 0) quad(q[0], q[1], q[2], q[3]); else quad(q[3], q[2], q[1], q[0]);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  g.userData.mat = mat;
  return g;
}
/** The flat end of the hull at z, facing `dir` along the axis. */
function bulkhead(T, z, dir, mat) {
  const o = outline(z), pos = [], c = [0, (o[0][1] + o[5][1]) / 2, z];
  for (let i = 0; i < 5; i++) for (const side of [1, -1]) {
    const a = [o[i][0] * side, o[i][1], z], b = [o[i + 1][0] * side, o[i + 1][1], z];
    pos.push(...c, ...(side * dir > 0 ? [...a, ...b] : [...b, ...a]));
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  g.userData.mat = mat;
  return g;
}
/** Lit glass of one colour. */
function stained(T, g, hex, k = 1) {
  g.userData.mat = 'amber';
  const out = K.merge([g]), c = out.getAttribute('color'), tone = new T.Color(hex);
  for (let i = 0; i < c.count; i++) c.setXYZ(i, tone.r * k, tone.g * k, tone.b * k);
  return out;
}
const range = (a, b, step) => Array.from({ length: Math.floor((b - a) / step + 1e-6) + 1 }, (_, i) => a + i * step);

function buildHull(T, geo) {
  const zs = FRAMES.map(f => f[0]), out = [
    plates(T, zs, [0], 'steel'), plates(T, zs, [1], 'shade'), plates(T, zs, [2, 3], 'ceramic'), plates(T, zs, [4], 'steel'),
    bulkhead(T, -48, -1, 'steel'), bulkhead(T, 46, 1, 'steel'),
  ];
  // Hoops, and armour plates over the belt that do not quite meet.
  for (const z of range(-40, 42, 6.8)) out.push(plates(T, [z - 0.28, z + 0.28], [0, 1, 2, 3, 4], 'brass', 0.16));
  for (const z of range(-36.6, 35, 6.8)) out.push(plates(T, [z - 2.7, z + 2.7], [2], 'ceramic', 0.34), plates(T, [z - 2.4, z + 2.4], [1], 'steel', 0.2));
  // Lancet windows between the hoops, in pairs, over the armour belt.
  for (const [n, z] of range(-36.6, 38, 6.8).entries()) for (const side of [-1, 1]) for (const dz of [-1.35, 1.35]) {
    const [, w, , belt, deck, top] = frame(z + dz), lean = Math.atan2(w * 0.97 - top, deck - belt - 3.1), y = belt + 3.5, x = w * 0.97 - Math.tan(lean) * 0.4;
    const rot = [-lean, side * HALF, 0], h = Math.min(4.2, (deck - y) * 0.8);
    out.push(geo.arch(1.7, h + 0.5, 0.24, { mat: 'brass', frame: 0.24, bevel: 0, rot, at: [side * (x + 0.08), y - 0.2, z + dz] }),
      stained(T, geo.arch(1.24, h, 0.14, { mat: 'amber', bevel: 0, rot, at: [side * (x + 0.05), y, z + dz] }), GLASS[(n + (dz > 0 ? 1 : 0)) % GLASS.length], 0.9));
  }
  // The ram: a brass beak with a cross on it, and the anchor of a bell under it.
  out.push(geo.cone(1.5, 8.5, { axis: 'z', seg: 6, mat: 'brass', rot: [0, PI, 0], at: [0, 13.2, -51.4] }), geo.cross(4.2, { mat: 'brass', d: 0.4, bevel: 0, at: [0, 18.6, -45.2] }));
  for (const side of [-1, 1]) out.push(geo.limb([side * 3.4, 12.6, -42], [side * 0.7, 13, -50], 0.4, { mat: 'brass', seg: 6 }));
  // Flying buttresses from the belt to the deck, and a gallery of small lamps under them.
  for (const z of range(-26.4, 34, 13.6)) for (const side of [-1, 1]) {
    const [, w, , belt, deck, top] = frame(z);
    out.push(geo.limb([side * (w + 1.3), belt + 0.4, z], [side * (w + 0.7), belt + 6, z], 0.42, { mat: 'ceramic', seg: 6 }), geo.limb([side * (w + 0.7), belt + 6, z], [side * (top + 0.3), deck + 1.7, z], 0.36, { mat: 'ceramic', seg: 6 }),
      geo.cone(0.5, 2.2, { seg: 6, mat: 'brass', at: [side * (w + 0.8), belt + 7.4, z] }), geo.box(1.6, 0.7, 1.3, { mat: 'steel', bevel: 0, at: [side * (w + 0.8), belt, z] }));
  }
  for (const z of range(-31, 37, 3.4)) for (const side of [-1, 1]) { const [, w, , belt] = frame(z); out.push(geo.box(0.12, 0.28, 0.9, { mat: 'amber', bevel: 0, at: [side * (w * 0.82 + 0.42), belt - 1.6, z] })); }
  // Roller paths the gun houses hang from, and the socket of the eye.
  for (const g of PARTS.guns) out.push(geo.cyl(3.1, 1.4, { mat: 'steel', seg: 20, at: [g.x, 5.5, g.z] }), geo.torus(3.1, 0.2, { seg: 20, tubeSeg: 4, at: [g.x, 4.9, g.z] }));
  out.push(geo.cyl(3.5, 1.5, { mat: 'steel', seg: 20, at: [0, 5.4, PARTS.eye.z] }), geo.torus(3.5, 0.3, { seg: 24, tubeSeg: 5, at: [0, 4.8, PARTS.eye.z] }));
  // Sponsons of the flak.
  for (const f of PARTS.flaks) { const s = Math.sign(f.x); out.push(geo.box(3, 0.9, 3.6, { mat: 'steel', bevel: 0.1, at: [f.x - s * 0.6, f.y - 1.5, f.z] }), geo.cone(1.5, 2.4, { seg: 6, mat: 'shade', rot: [PI, 0, 0], at: [f.x - s * 0.9, f.y - 3, f.z] })); }
  return out;
}

/** The cathedral on its back: nave, west front with two towers, crossing spire, and the funnels. */
function buildTower(T, geo) {
  const out = [geo.box(8.6, 6, 34, { mat: 'ceramic', bevel: 0.2, at: [0, 22.6, 7] }), geo.box(9.4, 0.5, 34.8, { mat: 'brass', bevel: 0, at: [0, 20.3, 7] }), geo.box(9.2, 0.4, 34.6, { mat: 'brass', bevel: 0, at: [0, 25.6, 7] })];
  const roof = new T.Shape();
  roof.moveTo(-4.7, 0); roof.lineTo(0, 5.2); roof.lineTo(4.7, 0); roof.lineTo(-4.7, 0);
  const g = new T.ExtrudeGeometry(roof, { depth: 34, bevelEnabled: false, steps: 1 });
  g.translate(0, 25.7, -10); g.deleteAttribute('uv'); g.clearGroups(); g.userData.mat = 'steel';
  out.push(g, geo.box(0.4, 0.5, 34.6, { mat: 'brass', bevel: 0, at: [0, 30.9, 7] }));
  for (const side of [-1, 1]) {
    for (const z of range(-7, 22, 4.1)) if (Math.abs(z - 5.3) > 3) out.push(geo.arch(1.7, 4.2, 0.3, { mat: 'brass', frame: 0.24, bevel: 0, rot: [0, side * HALF, 0], at: [side * 4.36, 21, z] }),
      stained(T, geo.arch(1.24, 3.7, 0.2, { mat: 'amber', bevel: 0, rot: [0, side * HALF, 0], at: [side * 4.34, 21.2, z] }), GLASS[Math.abs(Math.round(z)) % GLASS.length]));
    // The transept with its rose window looks at the field.
    out.push(geo.box(2.2, 9.4, 6.6, { mat: 'ceramic', bevel: 0.2, at: [side * 4.9, 24.4, 5.3] }), geo.cone(4.9, 4, { seg: 4, mat: 'steel', rot: [0, PI / 4, 0], scale: [0.32, 1, 1], at: [side * 4.9, 31.1, 5.3] }),
      geo.torus(2.5, 0.3, { axis: 'x', seg: 22, tubeSeg: 5, at: [side * 6.05, 25, 5.3] }), stained(T, geo.cyl(2.35, 0.16, { axis: 'x', mat: 'amber', seg: 22, at: [side * 6.03, 25, 5.3] }), GLASS[0], 0.8));
    for (let i = 0; i < 8; i++) { const a = i / 8 * PI * 2; out.push(geo.tube([side * 6.16, 25, 5.3], [side * 6.16, 25 + Math.sin(a) * 2.4, 5.3 + Math.cos(a) * 2.4], 0.1, { mat: 'brass', seg: 4 })); }
    // West front: two towers with needles.
    out.push(geo.box(2.7, 13, 2.7, { mat: 'ceramic', bevel: 0.18, at: [side * 2.7, 26, -9.4] }), geo.cone(1.9, 7.6, { seg: 4, mat: 'steel', rot: [0, PI / 4, 0], at: [side * 2.7, 36.2, -9.4] }), geo.box(3.1, 0.4, 3.1, { mat: 'brass', bevel: 0, at: [side * 2.7, 32.4, -9.4] }),
      geo.arch(1.1, 3.4, 2.9, { mat: 'amber', bevel: 0, at: [side * 2.7, 27.8, -9.4] }), geo.cross(1.7, { mat: 'brass', d: 0.2, bevel: 0, at: [side * 2.7, 40.8, -9.4] }));
  }
  // The bridge behind a slit between the towers, and a great cross.
  out.push(geo.slit(3.6, 0.7, { at: [0, 24.4, -10.9], d: 0.5 }), geo.box(4.4, 5, 2, { mat: 'steel', bevel: 0.1, at: [0, 23, -9.8] }), geo.cross(3.4, { mat: 'brass', d: 0.3, bevel: 0, at: [0, 29.6, -10.4] }));
  // The crossing spire.
  out.push(geo.box(4.4, 5, 4.4, { mat: 'ceramic', bevel: 0.2, at: [0, 32, 5.3] }), geo.cone(3.1, 13, { seg: 8, mat: 'steel', at: [0, 40.8, 5.3] }), geo.box(4.9, 0.5, 4.9, { mat: 'brass', bevel: 0, at: [0, 34.4, 5.3] }), geo.sphere(0.6, { seg: [8, 6], mat: 'core', at: [0, 47.6, 5.3] }));
  for (const x of [-1, 1]) for (const z of [-1, 1]) out.push(geo.cone(0.6, 3.6, { seg: 4, mat: 'brass', at: [x * 2.2, 35.8, 5.3 + z * 2.2] }));
  // Funnels: a rank of organ pipes over the stern.
  for (const side of [-1, 1]) for (let i = 0; i < 6; i++) {
    const h = 6 + [1, 3, 5.4, 6.6, 4.6, 2.4][i], z = 26 + i * 2.05;
    out.push(geo.cyl(0.92, h, { mat: 'brass', seg: 10, at: [side * 1.9, 19 + h / 2, z] }), geo.torus(0.92, 0.12, { seg: 10, tubeSeg: 4, at: [side * 1.9, 18.9 + h, z] }), geo.cyl(0.7, 0.1, { mat: 'core', seg: 8, at: [side * 1.9, 19.04 + h, z] }), geo.box(0.9, 0.6, 1.9, { mat: 'dark', bevel: 0, at: [side * 1.95, 21, z] }));
  }
  return out;
}

function buildEngines(T, geo) {
  const out = [];
  for (const [x, y, r] of [[-3.4, 15.4, 2], [3.4, 15.4, 2], [-3.6, 10.8, 2.2], [3.6, 10.8, 2.2]]) {
    out.push(geo.lathe([[r * 0.7, -3], [r, -1.6], [r * 1.12, 0.6], [r * 0.94, 2.4], [r * 0.8, 2.4]], { seg: 16, mat: 'shade', rot: [HALF, 0, 0], at: [x, y, 47] }), geo.torus(r * 1.05, 0.16, { axis: 'z', seg: 16, tubeSeg: 4, at: [x, y, 47.6] }),
      geo.cyl(r * 0.8, 0.3, { axis: 'z', mat: 'core', seg: 14, at: [x, y, 48.8] }), geo.cone(r * 0.72, 7, { axis: 'z', mat: 'flame', seg: 12, at: [x, y, 52.4] }));
  }
  return out;
}

function buildGun(T, geo, g) {
  return [geo.cyl(3.1, 0.8, { mat: 'brass', seg: 20, at: [g.x, g.y + 1.5, g.z] }), geo.box(5.4, 2.7, 6.4, { mat: 'ceramic', bevel: 0.5, seg: 2, at: [g.x, g.y, g.z + 0.5] }), geo.box(5.8, 0.6, 5, { mat: 'steel', bevel: 0.1, at: [g.x, g.y - 1.2, g.z + 0.6] }),
    geo.box(4.4, 1.9, 1.4, { mat: 'shade', bevel: 0.25, rot: [0.25, 0, 0], at: [g.x, g.y, g.z - 2.9] }), ...[-1, 1].map(s => geo.box(0.3, 1.5, 3.6, { mat: 'core', bevel: 0, at: [g.x + s * 2.72, g.y, g.z + 1.2] })),
    ...[-1, 1].flatMap(s => [0, 1, 2].map(i => geo.box(0.5, 1.8, 0.3, { mat: 'brass', bevel: 0, at: [g.x + s * 2.75, g.y, g.z + 0.1 + i * 1.1] }))), geo.cyl(0.8, 0.5, { mat: 'amber', seg: 10, at: [g.x, g.y - 1.6, g.z + 1.4] })];
}
function buildBarrels(T, geo, g) {
  const out = [];
  for (const s of [-1, 1]) {
    const x = g.x + s * PARTS.muzzle.side;
    out.push(geo.cyl(0.62, 3.2, { axis: 'z', mat: 'steel', seg: 12, at: [x, g.y - 0.2, g.z - 3.6] }), geo.cyl(0.44, 4.6, { axis: 'z', mat: 'dark', seg: 12, at: [x, g.y - 0.2, g.z - 6.4] }), geo.torus(0.6, 0.12, { axis: 'z', seg: 12, tubeSeg: 4, at: [x, g.y - 0.2, g.z - 5.2] }),
      geo.lathe([[0.3, 0], [0.62, 0.1], [0.86, 0.9], [0.72, 0.92], [0.4, 0.3]], { seg: 12, mat: 'brass', rot: [-HALF, 0, 0], at: [x, g.y - 0.2, g.z - 8.2] }));
  }
  return out;
}

function buildEye(T, geo) {
  const { z } = PARTS.eye;
  return [K.deepen(K.merge([geo.sphere(2.3, { seg: [20, 14], mat: 'core', at: [0, 3.9, z] })]), 0.7), geo.torus(1.15, 0.16, { seg: 18, tubeSeg: 5, mat: 'dark', at: [0, 1.95, z] }), geo.sphere(0.8, { seg: [10, 8], mat: 'dark', at: [0, 2.05, z] }),
    // A pupil to each side as well: that is where the soldiers are.
    ...[-1, 1].flatMap(s => [geo.torus(1.15, 0.16, { axis: 'x', seg: 18, tubeSeg: 5, mat: 'dark', at: [s * 1.98, 3.6, z] }), geo.sphere(0.8, { seg: [10, 8], mat: 'dark', at: [s * 1.86, 3.6, z] })])];
}
/** One half of the lid, closed over the eye: it opens fore and aft, so that both sides see what is under it. */
function buildLid(T, geo, s) {
  const { z } = PARTS.eye, out = [];
  out.push(geo.sphere(2.75, { seg: [14, 10], mat: 'ceramic', phi: [s > 0 ? 0 : PI, PI], theta: [HALF * 0.98, HALF * 1.02], at: [0, 3.9, z] }));
  for (const a of [-0.9, 0, 0.9]) out.push(geo.tube([2.7 * Math.sin(a), 3.6, z + s * 2.7 * Math.cos(a)], [0.4 * Math.sin(a), 1.18, z + s * 0.3], 0.16, { mat: 'brass', seg: 5 }));
  return out;
}

function buildFlak(T, geo, f) {
  const s = Math.sign(f.x), out = [geo.sphere(1.35, { seg: [12, 8], mat: 'ceramic', at: [f.x, f.y, f.z] }), geo.torus(1.35, 0.16, { seg: 14, tubeSeg: 4, at: [f.x, f.y - 0.2, f.z] })];
  for (const [dy, dz] of [[0.3, 0.32], [0.3, -0.32], [-0.2, 0.32], [-0.2, -0.32]]) out.push(geo.tube([f.x + s * 0.6, f.y + dy, f.z + dz], [f.x + s * 3.4, f.y + dy + 1.5, f.z + dz], 0.13, { mat: 'dark', seg: 6 }), geo.sphere(0.2, { seg: [6, 4], mat: 'core', at: [f.x + s * 3.4, f.y + dy + 1.5, f.z + dz] }));
  return out;
}

function buildBanners(T, geo) {
  const out = [];
  for (const side of [-1, 1]) for (const z of [-19.8, 28]) {
    const [, w, , belt] = frame(z), x = side * (w + 0.75), shape = new T.Shape();
    shape.moveTo(-1.9, 0); shape.lineTo(1.9, 0); shape.lineTo(1.9, -8.6); shape.lineTo(0, -7); shape.lineTo(-1.9, -8.6); shape.lineTo(-1.9, 0);
    const cloth = new T.ExtrudeGeometry(shape, { depth: 0.12, bevelEnabled: false, steps: 1 });
    cloth.rotateY(HALF); cloth.translate(x, belt + 3.8, z); cloth.deleteAttribute('uv'); cloth.clearGroups(); cloth.userData.mat = 'cloth';
    out.push(cloth, geo.cyl(0.16, 4.4, { axis: 'z', mat: 'brass', seg: 8, at: [x, belt + 3.85, z] }), geo.cross(2.6, { mat: 'brass', bevel: 0, d: 0.3, rot: [0, HALF, 0], at: [x + side * 0.06, belt + 0.8, z] }));
  }
  return out;
}

const smooth = x => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const GUN_REST = [{ yaw: 0.5, pitch: -0.1 }, { yaw: 0.2, pitch: -0.1 }, { yaw: 2.9, pitch: -0.1 }];

export default {
  id: 'requiem',
  build(kit) {
    const { THREE: T, geo } = kit, parts = [], { eye } = PARTS;
    const add = (name, parent, pivot, geometry, shadow = false) => { parts.push({ name, parent, pivot, geometry, shadow }); return parts.length - 1; };
    const hull = add('hull', -1, PIVOT, buildHull(T, geo), true);
    add('tower', hull, [0, 19.6, 6], buildTower(T, geo), true);
    add('engines', hull, [0, 13, 46], buildEngines(T, geo));
    add('eye', hull, [0, 3.9, eye.z], buildEye(T, geo));
    add('lidL', hull, [0, 5, eye.z - 2.9], buildLid(T, geo, -1));
    add('lidR', hull, [0, 5, eye.z + 2.9], buildLid(T, geo, 1));
    for (const g of PARTS.guns) {
      const gun = add(g.id, hull, [g.x, g.y, g.z], buildGun(T, geo, g), true);
      add(g.id.replace('gun', 'barrel'), gun, [g.x, g.y - 0.2, g.z - 2], buildBarrels(T, geo, g));
    }
    for (const f of PARTS.flaks) add(f.id, hull, [f.x, f.y, f.z], buildFlak(T, geo, f));
    add('banners', hull, [0, 15, 0], buildBanners(T, geo));
    return { parts };
  },
  motion: { lean: 0, hit: 0, sway: [], fall: null, blend: 0.2 },
  pose(p, u, t) {
    const d = u.data, dt = d.t === undefined ? 0 : Math.max(0, Math.min(0.1, t - d.t)), first = d.t === undefined || Math.abs(t - d.t) > 1;
    // The wire turns in steps that a hundred metres make visible: the hull follows them on a spring.
    if (first) { d.yaw = u.yaw; d.rate = 0; d.open = 0; d.pitch = 0; d.aim = GUN_REST.map(g => ({ ...g })); d.kick = [0, 0, 0]; }
    d.t = t;
    const falling = u.state === S.SPECIAL2 || u.state === S.DYING, blind = u.state === S.STAGGER;
    if (dt > 0) {
      d.rate += (wrap(u.yaw - d.yaw) * 5 - d.rate * 4.4) * dt;
      d.yaw += d.rate * dt;
      d.open += ((u.state === S.SPECIAL ? 1 : blind ? 0.55 : 0) - d.open) * Math.min(1, dt * 2.6);
      d.pitch += ((falling ? u.aimPitch : 0) - d.pitch) * Math.min(1, dt * 3);
    }
    const turn = wrap(d.yaw - u.yaw), list = falling ? 0.34 * smooth(u.stateTime / 6) : blind ? Math.sin(t * 2.2) * 0.03 : Math.sin(t * 0.27) * 0.012;
    p.rot('hull', d.pitch + Math.sin(t * 0.33) * 0.006, turn, list - d.rate * 0.4);
    for (let i = 0; i < 3; i++) {
      // Laid on a world point (extras/flagship): turned over the shorter way, slowly enough to be seen coming.
      const want = !falling && !blind && d.guns?.[i], aim = d.aim[i], g = PARTS.guns[i], k = Math.min(1, dt * 3.2);
      if (want) { aim.yaw += wrap(want.yaw - d.yaw - aim.yaw) * k; aim.pitch += (want.pitch - aim.pitch) * k; }
      d.kick[i] = Math.max(0, d.kick[i] - dt * 1.4);
      if (want?.fired) { want.fired = false; d.kick[i] = 1; }
      p.rot(g.id, 0, aim.yaw, blind ? Math.sin(t * 9 + i) * 0.02 : 0);
      const barrel = g.id.replace('gun', 'barrel');
      p.rot(barrel, aim.pitch, 0, 0);
      p.move(barrel, 0, 0, d.kick[i] ** 2 * 1.5);
      p.glow(g.id, blind || falling ? 0.2 : 0.7 + 1.6 * d.kick[i]);
    }
    p.rot('lidL', d.open * 1.9, 0, 0);
    p.rot('lidR', -d.open * 1.9, 0, 0);
    p.move('eye', 0, -1.1 * d.open, 0);
    p.scale('eye', 1 + 0.18 * d.open);
    const charge = u.state === S.SPECIAL ? 1 + 2.4 * smooth(u.stateTime / 6) + 0.4 * Math.sin(t * 24) : 0.5;
    p.glow('eye', blind || falling ? 0.15 + 0.3 * Math.max(0, Math.sin(t * 31)) : charge);
    const flicker = falling ? 0.3 + 0.7 * Math.max(0, Math.sin(t * 23) * Math.sin(t * 7.1)) : blind ? 0.25 + 0.4 * Math.max(0, Math.sin(t * 13)) : 0.9 + 0.1 * Math.sin(t * 1.3);
    p.glow('hull', flicker); p.glow('tower', flicker);
    p.glow('engines', falling ? 0.3 * flicker : 0.8 + 0.2 * Math.sin(t * 3));
    for (const f of PARTS.flaks) p.rot(f.id, 0, Math.sin(t * 0.4 + f.z) * 0.3, 0);
    p.rot('banners', Math.sin(t * 0.9) * 0.012, 0, 0);
  },
  custom() {},
};
