// EVENSONG: the organ airship. A ribbed bone hull in five gas cells between brass hoops, stained glass lit from
// inside along its flanks and belly, a chapel for a gondola, an upside down organ under the keel, a rack of bells, four
// caged engines on outriggers and two searchlights. Shape and places come from shared/invasion/extras/airship.js.
//
// The frame is three rigid pieces (bow, middle, stern) that part at the joint the crash breaks. The skins of the cells
// are parts of their own: a burnt one is gone and leaves the ribs. The bells, the light and all fire are drawn by
// extras/airship/.
import { kit as K, UNIT_STATE as S } from '../kit.js';
import { CELL_EDGES, HULL, JOINT_Z, PARTS, hullRadius } from '../../../../../shared/invasion/extras/airship.js';

const PI = Math.PI, HALF = PI / 2, Y = HULL.axis;
const PIVOT = [0, Y, 0], GORES = 24;
const GLASS = [0xc8142c, 0x1746d2, 0xffa51c, 0x178a4c, 0x7326b8, 0xff5a1e];

/** A point of the envelope: angle from starboard (0) over the top (PI/2), z, metres off the skin. */
function hull(a, z, off = 0) {
  const r = hullRadius(z) + off;
  return [Math.cos(a) * r, Y + Math.sin(a) * r, z];
}

/** Grid surface S(u, v) -> point, u and v 0..1, wound to face away from the axis of the hull. */
function sheet(T, point, nu, nv, mat, { tint = null, inward = false } = {}) {
  const pos = [], idx = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) pos.push(...point(i / nu, j / nv));
  const at = k => [pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]];
  const tri = (a, b, c) => {
    const A = at(a), B = at(b), C = at(c), u = B.map((v, k) => v - A[k]), w = C.map((v, k) => v - A[k]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const out = n[0] * A[0] + n[1] * (A[1] - Y) + n[2] * A[2] * 0.02 > 0;
    idx.push(...(out !== inward ? [a, b, c] : [a, c, b]));
  };
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
    tri(a, b, d); tri(a, d, c);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.userData.mat = mat;
  return tint === null ? g : tinted(K.merge([g]), tint);
}
/** Multiply the albedo of a geometry. */
function tinted(g, k) {
  const c = g.getAttribute('color');
  for (let i = 0; i < c.array.length; i++) c.array[i] *= k;
  return g;
}
/** Lit glass of one colour. */
function stained(T, g, hex, k = 1) {
  g.userData.mat = 'amber';
  const out = K.merge([g]), c = out.getAttribute('color'), tone = new T.Color(hex);
  for (let i = 0; i < c.count; i++) c.setXYZ(i, tone.r * k, tone.g * k, tone.b * k);
  return out;
}

/** Hull skin from z0 to z1: gores with a ridge at every longeron, drawn in a little between the hoops. */
function skin(T, z0, z1) {
  const out = [], rows = Math.max(3, Math.round((z1 - z0) / 1.5)), step = PI * 2 / GORES;
  for (let g = 0; g < GORES; g++) {
    const a0 = -HALF + g * step, low = Math.min(g, GORES - 1 - g), mat = low < 4 ? 'shade' : 'ceramic';
    out.push(sheet(T, (u, v) => {
      const sag = (1 - Math.abs(u * 2 - 1)) * 0.2, bay = Math.abs(Math.sin((z0 + (z1 - z0) * v - z0) / 4.6 * PI)) * 0.1;
      return hull(a0 + step * u, z0 + (z1 - z0) * v, -sag - bay);
    }, 2, rows, mat, { tint: 0.93 + ((g * 7) % 5) * 0.028 }));
  }
  return out;
}

/** A band around the hull at z. */
const hoop = (T, z, w, off, mat, seg = 48) => sheet(T, (u, v) => {
  const o = [off - 0.6, off, off, off - 0.6][Math.round(v * 3)], dz = [-w, -w * 0.8, w * 0.8, w][Math.round(v * 3)];
  return hull(u * PI * 2, z + dz, o + hullRadius(z) - hullRadius(z + dz));
}, seg, 3, mat);

/** A lancet window on the skin: brass behind, two columns of glass in front. `a` its middle, `h` metres along the skin. */
function lancet(T, a, z, w, h, seed, rows = 4) {
  const out = [], r = hullRadius(z), up = a > -HALF ? 1 : -1;
  const wide = v => (v < 0.6 ? 1 : Math.sqrt(Math.max(0, 1 - ((v - 0.6) / 0.4) ** 2)) * 0.98 + 0.02);
  const pane = (u0, u1, v0, v1, off, grow) => (u, v) => {
    const vv = v0 + (v1 - v0) * v, t = (vv - 0.5) * (h + grow) / r;
    return hull(a + up * t, z + (u0 + (u1 - u0) * u) * (w + grow) / 2 * wide(vv), off);
  };
  out.push(sheet(T, pane(-1, 1, 0, 1, 0.07, 0.42), 2, 7, 'brass'));
  for (let j = 0; j < rows; j++) for (const side of [0, 1]) {
    const v0 = j / rows + 0.012, v1 = (j + 1) / rows - 0.012;
    out.push(stained(T, sheet(T, pane(side ? 0.05 : -1, side ? 1 : -0.05, v0, v1, 0.13, 0), 1, j === rows - 1 ? 4 : 1, 'amber'), GLASS[(seed * 5 + j * 2 + side) % GLASS.length]));
  }
  return out;
}

/** A rose window on the skin at angle a: rings of petals in turning colours, brass spokes. */
function rose(T, a, z, R) {
  const out = [], r = hullRadius(z), N = 12;
  const at = (rho, phi, off) => hull(a + Math.sin(phi) * rho / r, z + Math.cos(phi) * rho, off);
  const ring = (r0, r1, p0, p1, off) => (u, v) => at(r0 + (r1 - r0) * v, p0 + (p1 - p0) * u, off);
  out.push(sheet(T, ring(0.001, R + 0.42, 0, PI * 2, 0.08), 28, 2, 'brass'));
  for (let i = 0; i < N; i++) {
    const p = i / N * PI * 2, d = PI * 2 / N;
    out.push(stained(T, sheet(T, ring(R * 0.66, R, p + 0.05, p + d - 0.05, 0.16), 2, 1, 'amber'), GLASS[i % 2 ? 0 : 1]),
      stained(T, sheet(T, ring(R * 0.3, R * 0.6, p + 0.07, p + d - 0.07, 0.16), 2, 1, 'amber'), GLASS[2 + i % 3]));
  }
  out.push(stained(T, sheet(T, ring(0.001, R * 0.24, 0, PI * 2, 0.18), 12, 1, 'amber'), GLASS[5]));
  return out;
}

/** The inside of a burnt cell: hoops, longerons and the wire between them. */
function ribs(T, z0, z1) {
  const out = [], n = Math.max(2, Math.round((z1 - z0) / 4.6));
  for (let i = 0; i <= n; i++) {
    const z = z0 + (z1 - z0) * i / n;
    out.push(hoop(T, z, 0.2, -0.42, 'dark', 28));
  }
  for (let k = 0; k < 12; k++) {
    const a = k / 12 * PI * 2;
    out.push(sheet(T, (u, v) => hull(a + (u - 0.5) * 0.045, z0 + (z1 - z0) * v, -0.4), 1, 4, 'dark'));
  }
  return out;
}

function buildCell(T, i) {
  const z0 = CELL_EDGES[i], z1 = CELL_EDGES[i + 1], out = [...skin(T, z0, z1)], n = i === 0 || i === 4 ? 2 : 3;
  for (let k = 0; k < n; k++) {
    const z = z0 + (z1 - z0) * (k + 0.5) / n, r = hullRadius(z), s = Math.min(1, r / 7.6);
    for (const side of [-1, 1]) {
      const at = deg => (side > 0 ? -deg : -180 + deg) * PI / 180;
      if (!(i === 2 && k === 1)) out.push(...lancet(T, at(17), z, 1.9 * s, 5 * s, i * 3 + k + (side > 0 ? 1 : 0)));
      out.push(...lancet(T, at(58), z, 1.7 * s, 2.6 * s, i + k * 2 + (side > 0 ? 3 : 0), 3));
    }
  }
  if (i === 2) out.push(...rose(T, -8 * PI / 180, -0.5, 3), ...rose(T, PI + 8 * PI / 180, -0.5, 3));
  return out;
}

/** What belongs to one of the three rigid pieces: ribs, hoops, keel and rigging. */
function buildFrame(T, geo, piece) {
  const cells = [[0, 1], [2], [3, 4]][piece], out = [];
  const z0 = CELL_EDGES[cells[0]], z1 = CELL_EDGES[cells.at(-1) + 1];
  for (const i of cells) {
    out.push(...ribs(T, CELL_EDGES[i], CELL_EDGES[i + 1]));
    const a = CELL_EDGES[i], b = CELL_EDGES[i + 1], n = Math.max(2, Math.round((b - a) / 4.6));
    for (let k = i === cells[0] ? 0 : 1; k <= n; k++) out.push(hoop(T, a + (b - a) * k / n, k % n ? 0.16 : 0.34, k % n ? 0.1 : 0.2, 'brass', 36));
  }
  // The keel: a gangway under the hull, lit through its portholes.
  const k0 = Math.max(z0, -26), k1 = Math.min(z1, 24.5), kz = (k0 + k1) / 2, kl = k1 - k0;
  out.push(geo.box(2.1, 1.25, kl, { mat: 'steel', bevel: 0.14, at: [0, 6.25, kz] }), geo.box(2.7, 0.2, kl, { mat: 'brass', bevel: 0, at: [0, 5.62, kz] }));
  for (let z = k0 + 1; z < k1 - 0.6; z += 2) for (const s of [-1, 1]) {
    out.push(geo.box(0.06, 0.34, 0.6, { mat: 'amber', bevel: 0, at: [s * 1.07, 6.3, z] }));
    if (Math.round((z - k0) / 2) % 2) out.push(geo.tube([s * 1.05, 6.6, z], [s * 2.6, Y - Math.sqrt(Math.max(1, hullRadius(z) ** 2 - 2.6 ** 2)) + 0.2, z], 0.09, { mat: 'brass', seg: 5 }));
  }
  return out;
}

function buildBow(T, geo) {
  const out = buildFrame(T, geo, 0);
  // Cap, a rose that looks where it is going, and three trumpets to announce it.
  out.push(sheet(T, (u, v) => hull(u * PI * 2, HULL.bow + 0.35 + (CELL_EDGES[0] + 0.15 - HULL.bow - 0.35) * v, 0.06), 32, 5, 'brass'));
  out.push(geo.cyl(1.25, 0.5, { axis: 'z', mat: 'brass', seg: 20, bevel: 0.1, at: [0, Y, -35] }));
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * PI * 2, g = geo.cyl(0.36, 0.12, { axis: 'z', mat: 'amber', seg: 10, at: [Math.cos(a) * 0.78, Y + Math.sin(a) * 0.78, -35.24] });
    out.push(stained(T, g, GLASS[i % 2 ? 0 : 2]));
  }
  out.push(geo.cone(0.3, 2.4, { axis: 'z', seg: 8, rot: [0, PI, 0], at: [0, Y, -36.2] }));
  for (const x of [-1.5, 0, 1.5]) {
    const y = x ? 9.2 : 8.2, z = x ? -30.6 : -29.6;
    out.push(geo.lathe([[0.1, -2.2], [0.13, 0], [0.2, 1], [0.42, 1.7], [0.9, 2.15], [0.96, 2.2], [0.5, 1.75], [0.12, 1]], { seg: 12, mat: 'brass', rot: [-HALF - 0.12, x * 0.12, 0], at: [x, y, z] }));
  }
  // Outriggers of the front engines, and the ropes that hold the gondola.
  for (const s of [-1, 1]) out.push(...outrigger(geo, s, PARTS.engines[0]));
  for (const s of [-1, 1]) for (const z of [-20.4, -11.6]) out.push(geo.tube([s * 1.8, 5, z], [s * 4.6, Y - Math.sqrt(hullRadius(z) ** 2 - 4.6 ** 2), z + 1.6], 0.05, { mat: 'dark', seg: 4 }));
  return out;
}

function outrigger(geo, s, e) {
  const x = Math.abs(e.x) - 0.9, r = hullRadius(e.z);
  const on = deg => [s * Math.cos(deg * PI / 180) * (r - 0.1), Y + Math.sin(deg * PI / 180) * (r - 0.1)];
  const a = on(-12), b = on(-50), out = [];
  for (const dz of [-1.3, 1.3]) out.push(geo.tube([...a, e.z + dz], [s * x, e.y + 0.5, e.z + dz * 0.6], 0.16, { mat: 'steel', seg: 6 }), geo.tube([...b, e.z + dz], [s * x, e.y - 0.3, e.z + dz * 0.6], 0.16, { mat: 'steel', seg: 6 }));
  out.push(geo.box(1.5, 0.16, 2.2, { mat: 'brass', bevel: 0, at: [s * (x - 0.8), e.y + 0.05, e.z] }));
  return out;
}

function buildStern(T, geo) {
  const out = buildFrame(T, geo, 2);
  out.push(sheet(T, (u, v) => hull(u * PI * 2, CELL_EDGES[5] - 0.1 + (HULL.stern - 0.2 - CELL_EDGES[5]) * v, 0.06), 32, 5, 'ceramic'),
    geo.cone(0.5, 2, { axis: 'z', seg: 10, at: [0, Y, 35.4] }));
  for (const s of [-1, 1]) out.push(...outrigger(geo, s, PARTS.engines[1]));
  // Four fins like the windows of a choir: bone frame, brass edge, glass between the bars.
  for (const [turn, span] of [[0, 9.6], [HALF, 9.2], [-HALF, 9.2], [PI, 7]]) {
    const fin = [], shape = new T.Shape();
    shape.moveTo(23.4, 2.2); shape.lineTo(28, span - 1.4); shape.quadraticCurveTo(29.6, span + 0.4, 32, span);
    shape.lineTo(34.6, span - 0.8); shape.lineTo(34, 0.8); shape.lineTo(23.4, 2.2);
    const plate = (sh, d, mat) => { const g = new T.ExtrudeGeometry(sh, { depth: d, bevelEnabled: false, curveSegments: 5, steps: 1 }); g.translate(0, 0, -d / 2); g.rotateY(-HALF); g.deleteAttribute('uv'); g.clearGroups(); g.userData.mat = mat; return g; };
    fin.push(K.merge([plate(shape, 0.34, 'ceramic')]));
    for (let i = 0; i < 3; i++) {
      const w = new T.Shape(), x0 = 27.9 + i * 2, h = span - 2.5 - (i ? 0 : 1);
      w.moveTo(x0, 3.4); w.lineTo(x0, h - 0.9); w.quadraticCurveTo(x0 + 0.2, h, x0 + 0.65, h + 0.2); w.quadraticCurveTo(x0 + 1.1, h, x0 + 1.3, h - 0.9); w.lineTo(x0 + 1.3, 3.4);
      fin.push(stained(T, plate(w, 0.42, 'amber'), GLASS[(i * 2 + (span > 9 ? 1 : 0)) % GLASS.length], 0.9));
    }
    fin.push(geo.tube([0, 2.2, 23.4], [0, span - 1.4, 28], 0.24, { mat: 'brass', seg: 6 }), geo.tube([0, span + 0.1, 31.6], [0, 0.8, 34.3], 0.16, { mat: 'brass', seg: 6 }),
      geo.cone(0.3, 1.5, { seg: 6, at: [0, span + 0.9, 31.6] }));
    const g = K.merge(fin);
    g.rotateZ(turn);
    g.translate(0, Y, 0);
    out.push(g);
  }
  return out;
}

function buildEngine(T, geo, e) {
  const at = [e.x, e.y, e.z], s = Math.sign(e.x), out = [
    geo.lathe([[0.2, -2.3], [0.62, -2.15], [0.98, -1.5], [1.06, -0.95], [0.96, -0.85]], { seg: 16, mat: 'ceramic', rot: [HALF, 0, 0], at }),
    geo.cyl(0.88, 1.8, { axis: 'z', mat: 'core', seg: 16, at }),
    geo.lathe([[0.96, 0.85], [1.06, 0.95], [1.02, 1.5], [0.72, 2.1], [0.5, 2.25], [0.42, 2.2]], { seg: 16, mat: 'ceramic', rot: [HALF, 0, 0], at }),
    geo.torus(1.02, 0.1, { axis: 'z', seg: 18, tubeSeg: 4, at: [e.x, e.y, e.z - 0.9] }), geo.torus(1.02, 0.1, { axis: 'z', seg: 18, tubeSeg: 4, at: [e.x, e.y, e.z + 0.9] }),
  ];
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * PI * 2;
    out.push(geo.box(0.1, 0.16, 1.9, { mat: 'brass', bevel: 0, rot: [0, 0, a], at: [e.x + Math.cos(a) * 0.98, e.y + Math.sin(a) * 0.98, e.z] }));
  }
  // Exhaust pipes: a small rank of an organ, too.
  for (let i = 0; i < 4; i++) out.push(geo.cyl(0.15, 1.2 + i * 0.28, { mat: 'brass', seg: 8, at: [e.x + s * 0.2, e.y + 1.35 + i * 0.12, e.z - 0.66 + i * 0.44] }), geo.cyl(0.1, 0.08, { mat: 'core', seg: 6, at: [e.x + s * 0.2, e.y + 1.97 + i * 0.26, e.z - 0.66 + i * 0.44] }));
  return out;
}

function buildProp(T, geo, e) {
  const z = e.z + 2.45, out = [geo.cone(0.4, 0.9, { axis: 'z', seg: 10, at: [e.x, e.y, z + 0.3] })];
  for (let i = 0; i < 4; i++) {
    const a = i / 4 * PI * 2, c = Math.cos(a), s = Math.sin(a);
    out.push(geo.box(0.42, 2.5, 0.1, { mat: 'steel', bevel: 0, rot: [0, 0.35, 0], at: [0, 1.45, 0] }));
    out.at(-1).rotateZ(a - HALF).translate(e.x, e.y, z);
    out.push(geo.box(0.44, 0.34, 0.11, { mat: 'brass', bevel: 0, rot: [0, 0, a - HALF], at: [e.x + c * 2.6, e.y + s * 2.6, z] }));
  }
  return out;
}

/** The chapel under the bow: arched windows, a gabled roof into the keel, four winches. */
function buildGondola(T, geo) {
  const { x, y, z } = PARTS.gondola, bx = (w, h, d, mat, at, rot) => geo.box(w, h, d, { mat, at, rot, bevel: Math.min(w, h, d) > 0.4 ? 0.12 : 0 }), out = [
    bx(3.7, 2.1, 9, 'ceramic', [x, y, z]), bx(4.1, 0.3, 9.6, 'brass', [x, y - 1.05, z]), bx(4.1, 0.24, 9.6, 'brass', [x, y + 1.05, z]),
    bx(2.7, 0.7, 8.2, 'shade', [x, y - 1.4, z]), bx(2.9, 1, 8.6, 'steel', [x, y + 1.55, z]),
    // A pointed bow with a pilot's window.
    geo.cone(1.85, 2.4, { axis: 'z', seg: 4, mat: 'ceramic', rot: [0, PI, PI / 4], at: [x, y, z - 5.6], scale: [1, 0.8, 1] }),
    geo.slit(2.2, 0.32, { at: [x, y + 0.38, z - 4.95], d: 0.5 }), geo.cone(0.34, 1.7, { seg: 6, rot: [PI, 0, 0], at: [x, y - 2.3, z - 1] }),
  ];
  for (const s of [-1, 1]) for (let i = 0; i < 5; i++) {
    const wz = z - 3.4 + i * 1.7;
    out.push(geo.arch(1.1, 1.6, 0.16, { mat: 'brass', frame: 0.14, bevel: 0, rot: [0, s * HALF, 0], at: [x + s * 1.88, y - 0.72, wz] }),
      stained(T, geo.arch(0.84, 1.36, 0.1, { mat: 'amber', bevel: 0, rot: [0, s * HALF, 0], at: [x + s * 1.87, y - 0.6, wz] }), GLASS[(i + (s > 0 ? 2 : 0)) % 3 === 0 ? 1 : 2]));
  }
  for (const [hx, , hz] of PARTS.hooks) out.push(geo.cyl(0.34, 0.8, { axis: 'z', mat: 'steel', seg: 10, at: [hx, y - 0.95, hz] }), geo.tube([hx, y - 0.95, hz], [Math.sign(hx) * 1.8, y - 0.6, hz], 0.12, { mat: 'brass', seg: 6 }));
  return out;
}

/** The organ hangs head down: five towers of pipes, the longest in the middle, and a glowing mouth on every one. */
function buildOrgan(T, geo) {
  const out = [geo.box(5.4, 0.9, 11, { mat: 'ceramic', bevel: 0.2, at: [0, 5.3, -0.5] }), geo.box(5.9, 0.26, 11.6, { mat: 'brass', bevel: 0, at: [0, 4.85, -0.5] })];
  const pipe = (px, pz, len, r) => {
    const y1 = 4.8, y0 = y1 - len;
    out.push(geo.cyl(r, len - r * 1.8, { mat: 'brass', seg: 10, at: [px, (y1 + y0 + r * 1.8) / 2, pz] }), geo.cone(r, r * 1.8, { seg: 10, mat: 'brass', rot: [PI, 0, 0], at: [px, y0 + r * 0.9, pz] }),
      geo.box(r * 1.15, r * 0.7, r * 2.06, { mat: 'core', bevel: 0, at: [px, y0 + r * 2.7, pz] }), geo.box(r * 2.06, r * 0.7, r * 1.15, { mat: 'core', bevel: 0, at: [px, y0 + r * 2.7, pz] }));
  };
  for (let k = 0; k < 9; k++) {
    const pz = -5.3 + k * 1.2, tall = [2.3, 2.9, 3.5, 4.2, 4.8, 4.2, 3.5, 2.9, 2.3][k];
    pipe(0, pz, tall, 0.46);
    for (const s of [-1, 1]) { pipe(s * 1.1, pz + 0.3, tall * 0.8, 0.34); pipe(s * 1.95, pz, tall * 0.6, 0.25); }
  }
  for (const s of [-1, 1]) for (const oz of [-6, 5]) out.push(geo.arch(4.6, 2.8, 0.3, { mat: 'ceramic', frame: 0.42, rot: [PI, 0, 0], at: [0, 5.1, oz + s * 0.01] }));
  return out;
}

function buildRack(T, geo) {
  const { z } = PARTS.rack, out = [geo.box(5, 0.5, 12, { mat: 'steel', bevel: 0.1, at: [0, 5.5, z] }), geo.box(0.44, 0.3, 11.4, { mat: 'core', bevel: 0, at: [0, 5.12, z] })];
  for (const [bx, bz] of PARTS.bells) out.push(geo.box(1.7, 0.2, 0.34, { mat: 'brass', bevel: 0, at: [bx, 5.16, bz] }));
  for (const s of [-1, 1]) for (const ez of [-5.9, 0, 5.9]) out.push(geo.tube([s * 2.3, 5.4, z + ez], [s * 1.8, 6.9, z + ez], 0.14, { mat: 'brass', seg: 6 }));
  for (const ez of [-6, 6]) out.push(geo.arch(5, 3.1, 0.28, { mat: 'ceramic', frame: 0.36, rot: [PI, 0, 0], at: [0, 5.6, z + ez] }));
  return out;
}
/** A shutter of the rack: hangs down closed, folds up when it opens. */
function buildShutter(T, geo, s) {
  const { z } = PARTS.rack, out = [geo.box(0.18, 2.6, 11.6, { mat: 'ceramic', bevel: 0.05, at: [s * 2.55, 4.05, z] })];
  for (let i = 0; i < 6; i++) out.push(geo.box(0.24, 2.4, 0.2, { mat: 'brass', bevel: 0, at: [s * 2.58, 4.05, z - 5.2 + i * 2.08] }));
  out.push(geo.box(0.26, 0.2, 11.7, { mat: 'brass', bevel: 0, at: [s * 2.55, 2.8, z] }));
  return out;
}

function buildLamp(T, geo, l) {
  return [geo.cyl(0.86, 1.5, { axis: 'z', mat: 'steel', seg: 16, r2: 0.62, bevel: 0.08, at: [l.x, l.y, l.z + 0.1] }), geo.torus(0.88, 0.12, { axis: 'z', seg: 16, tubeSeg: 4, at: [l.x, l.y, l.z - 0.66] }),
    stained(T, geo.cyl(0.78, 0.1, { axis: 'z', mat: 'amber', seg: 16, at: [l.x, l.y, l.z - 0.68] }), 0xfff0cc), geo.box(2, 0.16, 0.3, { mat: 'brass', bevel: 0, at: [l.x, l.y, l.z + 0.1] })];
}
function lampStay(geo, l) {
  return [-1, 1].map(s => geo.tube([s * 1.05, l.y, l.z + 0.1], [s * 0.7, Y - hullRadius(l.z) + 0.3, l.z + 0.1], 0.13, { mat: 'brass', seg: 6 }));
}

function buildBanners(T, geo) {
  const out = [];
  for (const s of [-1, 1]) {
    const x = s * 7.4, top = 11.6, shape = new T.Shape();
    shape.moveTo(-1.2, 0); shape.lineTo(1.2, 0); shape.lineTo(1.2, -8.2); shape.lineTo(0, -6.8); shape.lineTo(-1.2, -8.2); shape.lineTo(-1.2, 0);
    const cloth = new T.ExtrudeGeometry(shape, { depth: 0.1, bevelEnabled: false, steps: 1 });
    cloth.rotateY(HALF); cloth.translate(x, top, -0.5); cloth.deleteAttribute('uv'); cloth.clearGroups(); cloth.userData.mat = 'cloth';
    out.push(cloth, geo.cyl(0.12, 3, { axis: 'z', mat: 'brass', seg: 8, at: [x, top + 0.05, -0.5] }), geo.box(0.16, 0.22, 2.4, { mat: 'brass', bevel: 0, at: [x + 0.05, top - 5.9, -0.5] }),
      geo.cross(1.7, { mat: 'brass', bevel: 0, d: 0.2, rot: [0, HALF, 0], at: [x + 0.05, top - 2.6, -0.5] }), geo.tube([x, top, -0.5], [s * 6.9, top + 1.6, -0.5], 0.08, { mat: 'dark', seg: 4 }));
  }
  return out;
}

const NAMES = ['bow', 'middle', 'stern'];
const _v = [0, 0];

export default {
  id: 'evensong',
  build(kit) {
    const { THREE: T, geo } = kit, parts = [];
    const add = (name, parent, pivot, geometry, shadow = false) => { parts.push({ name, parent, pivot, geometry, shadow }); return parts.length - 1; };
    const [lampA, lampB] = PARTS.lamps;
    add('bow', -1, PIVOT, [buildBow(T, geo), lampStay(geo, lampA)]);
    add('middle', -1, PIVOT, buildFrame(T, geo, 1));
    add('stern', -1, PIVOT, [buildStern(T, geo), lampStay(geo, lampB)]);
    for (let i = 0; i < 5; i++) add(`cell${i + 1}`, i < 2 ? 0 : i === 2 ? 1 : 2, PIVOT, buildCell(T, i), true);
    for (const e of PARTS.engines) {
      const engine = add(e.id, e.z < 0 ? 0 : 2, [e.x, e.y, e.z], buildEngine(T, geo, e));
      add(e.id.replace('engine', 'prop'), engine, [e.x, e.y, e.z + 2.45], buildProp(T, geo, e));
    }
    add('gondola', 0, [0, 5.6, PARTS.gondola.z], buildGondola(T, geo));
    add('organ', 1, [0, 5.6, 0], buildOrgan(T, geo));
    const rack = add('rack', 2, [0, 5.6, PARTS.rack.z], buildRack(T, geo));
    add('shutterL', rack, [-2.55, 5.4, PARTS.rack.z], buildShutter(T, geo, -1));
    add('shutterR', rack, [2.55, 5.4, PARTS.rack.z], buildShutter(T, geo, 1));
    for (const l of PARTS.lamps) add(l.id, l.z < 0 ? 0 : 2, [l.x, l.y, l.z + 0.1], buildLamp(T, geo, l));
    add('banners', 1, [0, 11.6, -0.5], buildBanners(T, geo));
    return { parts };
  },
  /** A burnt skin is not thrown off, it is gone (pose). */
  breaks: { cell1: [], cell2: [], cell3: [], cell4: [], cell5: [] },
  motion: { lean: 0, hit: 0, sway: [], fall: null, blend: 0.2 },
  pose(p, u, t) {
    const d = u.data, dt = d.t === undefined ? 0 : Math.max(0, Math.min(0.1, t - d.t));
    // The wire turns in steps that seventy metres make visible: the hull follows them on a spring.
    if (d.t === undefined || Math.abs(t - d.t) > 1) { d.yaw = u.yaw; d.rate = 0; d.pitch = 0; d.fold = 0; d.open = 0; d.spin = 0; }
    d.t = t;
    if (dt > 0) {
      const gap = Math.atan2(Math.sin(u.yaw - d.yaw), Math.cos(u.yaw - d.yaw));
      d.rate += (gap * 5 - d.rate * 4.4) * dt;
      d.yaw += d.rate * dt;
      const k = Math.min(1, dt * 3.5), falling = u.state === S.SPECIAL;
      d.pitch += ((falling ? u.aimPitch : 0) - d.pitch) * k;
      d.fold += ((falling && Math.abs(u.aimYaw) > 0.05 ? u.aimYaw : 0) - d.fold) * k;
      d.open += ((u.state === S.ATTACK ? 1 : 0) - d.open) * Math.min(1, dt * 2.2);
      d.spin += dt * (d.still ? 1.2 : 13);
    }
    const falling = u.state === S.SPECIAL, turn = Math.atan2(Math.sin(d.yaw - u.yaw), Math.cos(d.yaw - u.yaw));
    const pitch = d.pitch + Math.sin(t * 0.31 + u.seed * 9) * 0.012, roll = falling ? 0 : Math.sin(t * 0.23) * 0.016 - d.rate * 0.35;
    const joint = d.fold > 0 ? 1 : 2, fold = Math.abs(d.fold);
    for (let i = 0; i < 3; i++) {
      // The back breaks upward: the piece behind or before the joint swings about its top edge.
      const bent = fold > 1e-3 && (joint === 1 ? i === 0 : i === 2) ? (joint === 1 ? fold : -fold) : 0;
      p.rot(NAMES[i], pitch + bent, turn, roll);
      if (!bent) { p.move(NAMES[i], 0, 0, 0); continue; }
      const dy = -7.4, dz = -JOINT_Z[joint], c = Math.cos(bent), s = Math.sin(bent);
      _v[0] = dy * c - dz * s - dy; _v[1] = dy * s + dz * c - dz;
      const cp = Math.cos(pitch), sp = Math.sin(pitch), y = _v[0] * cp - _v[1] * sp, z = _v[0] * sp + _v[1] * cp;
      p.move(NAMES[i], Math.sin(turn) * z, y, Math.cos(turn) * z);
    }
    for (let i = 0; i < 5; i++) if (u.lost(`cell${i + 1}`)) p.hide(3 + i);
    // Windows: a slow breath as long as it sings, and a dying flicker.
    const breath = falling ? 0.35 + 0.65 * Math.max(0, Math.sin(t * 23) * Math.sin(t * 7.1)) : 0.86 + 0.14 * Math.sin(t * 1.7);
    for (let i = 0; i < 5; i++) p.glow(3 + i, breath * (d.burning >> i & 1 ? 2.6 : 1));
    for (const e of PARTS.engines) {
      const prop = e.id.replace('engine', 'prop');
      p.rot(prop, 0, 0, d.spin * (e.x < 0 ? 1 : -1));
      if (d.still || falling) p.glow(e.id, 0.25);
    }
    // One pipe after the other is not worth a part each: the whole organ swells with the tune.
    p.glow('organ', falling ? 0.5 + breath : 0.7 + 0.6 * Math.max(0, Math.sin(t * 2.6)) * (0.6 + 0.4 * Math.sin(t * 0.7)));
    p.rot('organ', 0, 0, Math.sin(t * 0.8) * 0.006);
    p.rot('shutterL', 0, 0, -d.open * 1.9);
    p.rot('shutterR', 0, 0, d.open * 1.9);
    p.glow('rack', 0.25 + 1.1 * d.open);
    for (let i = 0; i < 2; i++) {
      const aim = d.lamp?.[i];
      p.rot(PARTS.lamps[i].id, aim ? aim.pitch : -0.7, aim ? aim.yaw - turn : 0, 0);
      p.glow(PARTS.lamps[i].id, d.dark ? 0 : 1.6);
    }
    p.rot('banners', Math.sin(t * 1.1) * 0.05 - Math.min(0.2, u.speed * 0.03), 0, 0);
  },
  custom() {},
};
