// ARK: Iron Choir dropship. A flying ceramic reliquary: a gabled casket hull with a lit lancet arcade,
// caged furnace engines on outriggers (the weak points) with vectoring nozzles, a belly bay that splits
// open over racked acolytes, three drop claws and a chin gun.
import { kit as K } from '../kit.js';

const PI = Math.PI, HALF = Math.PI / 2;
const YC = 2.42, E = 2 / 3.2;
const NOSE = -3.5, STERN = 3.6;
const BAY0 = -1.58, BAY1 = 1.98, TH0 = -2.03, TH1 = -1.11;
const EX = 3.07, EY = 2.1;

/** Half width, half height and centre height of the casket at z. */
function section(z) {
  if (z < NOSE) { const q = ((NOSE - z) / 1.5) ** 2; return [2.28 - 1.05 * q, 1.14 - 0.4 * q, YC + 0.12 * q]; }
  if (z > STERN) { const q = ((z - STERN) / 1.4) ** 2; return [2.28 - 0.72 * q, 1.14 - 0.25 * q, YC]; }
  return [2.28, 1.14, YC];
}
function hullAt(th, z, inset = 0) {
  const [a, b, yc] = section(z), c = Math.cos(th), s = Math.sin(th);
  return [(a - inset) * Math.sign(c) * Math.abs(c) ** E, yc + (b - inset) * Math.sign(s) * Math.abs(s) ** E, z];
}
function roofAt(side, s, z) {
  return [side * 2.3 * (1 - s), 3.1 + 1.33 * (s + 0.13 * Math.sin(PI * s)), z];
}

function toGeometry(T, pos, idx, mat) {
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.userData.mat = mat;
  return g;
}

/** Push triangle a b c wound so its face points away from `ref`. */
function face(pos, idx, a, b, c, ref, inward = false) {
  const A = a * 3, B = b * 3, C = c * 3;
  const ux = pos[B] - pos[A], uy = pos[B + 1] - pos[A + 1], uz = pos[B + 2] - pos[A + 2];
  const vx = pos[C] - pos[A], vy = pos[C + 1] - pos[A + 1], vz = pos[C + 2] - pos[A + 2];
  const d = (uy * vz - uz * vy) * ((pos[A] + pos[B] + pos[C]) / 3 - ref[0])
    + (uz * vx - ux * vz) * ((pos[A + 1] + pos[B + 1] + pos[C + 1]) / 3 - ref[1])
    + (ux * vy - uy * vx) * ((pos[A + 2] + pos[B + 2] + pos[C + 2]) / 3 - ref[2]);
  if ((d < 0) !== inward) idx.push(a, c, b); else idx.push(a, b, c);
}

/**
 * A thick armour plate cut out of the parametric surface S(u, v): smooth face, chamfered rim,
 * hard side walls. `axis(p)` returns a point on the inner side of the surface.
 */
function shell(T, S, axis, u0, u1, v0, v1, nu, nv, o = {}) {
  const t = o.t ?? 0.13, lift = o.lift ?? 0, ch = o.chamfer ?? 0.05, bw = o.bw ?? 0.09;
  const steps = n => {
    const out = [0, bw];
    for (let i = 1; i < n; i++) out.push(bw + (1 - 2 * bw) * i / n);
    out.push(1 - bw, 1);
    return out;
  };
  const us = steps(nu), vs = steps(nv), W = us.length, H = vs.length;
  const pos = [], idx = [];
  const put = (a, b, off) => {
    const u = u0 + (u1 - u0) * a, v = v0 + (v1 - v0) * b, e = 1e-3;
    const p = S(u, v), pu = S(u + e, v), pv = S(u, v + e);
    const ux = pu[0] - p[0], uy = pu[1] - p[1], uz = pu[2] - p[2], vx = pv[0] - p[0], vy = pv[1] - p[1], vz = pv[2] - p[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1, r = axis(p);
    const s = nx * (p[0] - r[0]) + ny * (p[1] - r[1]) + nz * (p[2] - r[2]) < 0 ? -1 / l : 1 / l;
    pos.push(p[0] + nx * s * off, p[1] + ny * s * off, p[2] + nz * s * off);
    return pos.length / 3 - 1;
  };
  put(0.5, 0.5, lift - Math.max(t * 0.7, ch * 1.2));
  const ref = pos.slice(0, 3);
  pos.length = 0;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    put(us[i], vs[j], lift - (i === 0 || j === 0 || i === W - 1 || j === H - 1 ? ch : 0));
  }
  for (let j = 0; j < H - 1; j++) for (let i = 0; i < W - 1; i++) {
    const a = j * W + i;
    face(pos, idx, a, a + 1, a + W + 1, ref);
    face(pos, idx, a, a + W + 1, a + W, ref);
  }
  const rim = [];
  for (let i = 0; i < W; i++) rim.push([us[i], 0]);
  for (let j = 1; j < H; j++) rim.push([1, vs[j]]);
  for (let i = W - 2; i >= 0; i--) rim.push([us[i], 1]);
  for (let j = H - 2; j >= 0; j--) rim.push([0, vs[j]]);
  for (let k = 0; k < rim.length - 1; k++) {
    const [a0, b0] = rim[k], [a1, b1] = rim[k + 1];
    const p = put(a0, b0, lift - ch), q = put(a1, b1, lift - ch), r = put(a1, b1, lift - t), s = put(a0, b0, lift - t);
    face(pos, idx, p, q, r, ref);
    face(pos, idx, p, r, s, ref);
  }
  const out = [toGeometry(T, pos, idx, o.mat || 'ceramic')];
  if (o.back) {
    const bp = [], bi = [], n = 3;
    const keep = pos.length;
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
      const k = put(i / n, j / n, lift - t);
      bp.push(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]);
    }
    pos.length = keep;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const a = j * (n + 1) + i;
      face(bp, bi, a, a + 1, a + n + 2, ref, false);
      face(bp, bi, a, a + n + 2, a + n + 1, ref, false);
    }
    // the back looks away from the plate body
    const far = [ref[0], ref[1], ref[2]], m = S((u0 + u1) / 2, (v0 + v1) / 2), ax = axis(m);
    far[0] = m[0] + (m[0] - ax[0]) * 3; far[1] = m[1] + (m[1] - ax[1]) * 3; far[2] = m[2] + (m[2] - ax[2]) * 3;
    bi.length = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const a = j * (n + 1) + i;
      face(bp, bi, a, a + 1, a + n + 2, far, true);
      face(bp, bi, a, a + n + 2, a + n + 1, far, true);
    }
    out.push(toGeometry(T, bp, bi, o.backMat || 'steel'));
  }
  return out;
}

/** The dark gunmetal body under the plates, open underneath where the bay is. */
function hullCore(T) {
  const zs = [-4.93, -4.6, -4.1, NOSE, BAY0, 0.2, BAY1, STERN, 4.2, 4.65, 4.93];
  const ths = [TH0, -1.8, -HALF, -1.34, TH1];
  for (let k = 1; k < 18; k++) ths.push(TH1 + (2 * PI - (TH1 - TH0)) * k / 18);
  const n = ths.length, pos = [], idx = [];
  for (const z of zs) for (const th of ths) pos.push(...hullAt(th, z, 0.09));
  for (let j = 0; j < zs.length - 1; j++) {
    const open = zs[j] >= BAY0 && zs[j + 1] <= BAY1, ref = [0, YC, (zs[j] + zs[j + 1]) / 2];
    for (let k = 0; k < n; k++) {
      if (open && k < 4) continue;
      const a = j * n + k, b = j * n + (k + 1) % n;
      face(pos, idx, a, b, b + n, ref);
      face(pos, idx, a, b + n, a + n, ref);
    }
  }
  const skin = toGeometry(T, pos, idx, 'steel');
  const caps = [], ci = [];
  for (const [end, z] of [[0, zs[0]], [1, zs[zs.length - 1]]]) {
    const base = caps.length / 3;
    caps.push(0, section(z)[2], z);
    for (const th of ths) caps.push(...hullAt(th, z, 0.09));
    for (let k = 0; k < n; k++) face(caps, ci, base, base + 1 + k, base + 1 + (k + 1) % n, [0, YC, end ? 0 : 0]);
  }
  return [skin, toGeometry(T, caps, ci, 'dark')];
}

/** Pointed lancet outline, standing on y 0 and centred in x. */
function lancet(T, w, h, inset) {
  const hw = w / 2 - inset, top = h - inset, sp = top - hw * 1.3, s = new T.Shape();
  s.moveTo(-hw, inset);
  s.lineTo(hw, inset);
  s.lineTo(hw, sp);
  s.quadraticCurveTo(hw, sp + (top - sp) * 0.62, 0, top);
  s.quadraticCurveTo(-hw, sp + (top - sp) * 0.62, -hw, sp);
  s.lineTo(-hw, inset);
  return s;
}
function extrude(T, shape, depth, mat, ry, at) {
  const g = new T.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 3, steps: 1 });
  g.deleteAttribute('uv');
  g.clearGroups();
  g.translate(0, 0, -depth / 2);
  if (ry) g.rotateY(ry);
  g.translate(at[0], at[1], at[2]);
  g.userData.mat = mat;
  return g;
}

function buildHull(kit) {
  const { THREE: T, geo } = kit;
  const bx = (w, h, d, mat, at, rot) => geo.box(w, h, d, { mat, at, rot, bevel: 0 });
  const out = [hullCore(T)];
  const bodyS = (u, v) => hullAt(u, v);
  const bodyAxis = p => [0, YC, p[2]];
  const plate = (u0, u1, v0, v1, o = {}, nu = 3, nv = 2) => out.push(shell(T, bodyS, bodyAxis, u0, u1, v0, v1, nu, nv, o));

  // Layered casket armour: upper wall plates, darker skirts, nose and stern shells.
  const bays = [[-3.56, -1.78], [-1.69, 0.12], [0.21, 1.93], [2.02, 3.74]];
  for (const [z0, z1] of bays) {
    plate(-0.66, 0.58, z0, z1);
    plate(PI - 0.58, PI + 0.66, z0, z1);
    plate(-1.09, -0.71, z0 + 0.03, z1 - 0.03, { mat: 'shade', lift: -0.015, t: 0.1 }, 1, 1);
    plate(PI + 0.71, PI + 1.09, z0 + 0.03, z1 - 0.03, { mat: 'shade', lift: -0.015, t: 0.1 }, 1, 1);
  }
  plate(0.42, PI - 0.42, -4.97, -3.64, { lift: 0.07, t: 0.2 }, 6, 2);
  plate(-0.5, 0.36, -4.82, -3.66, {}, 3, 2);
  plate(PI - 0.36, PI + 0.5, -4.82, -3.66, {}, 3, 2);
  plate(-PI + 0.58, -0.58, -4.72, -3.66, { mat: 'shade', lift: 0.03 }, 5, 2);
  plate(-0.62, 0.72, 3.83, 4.95, {}, 3, 2);
  plate(PI - 0.72, PI + 0.62, 3.83, 4.95, {}, 3, 2);
  plate(0.78, PI - 0.78, 3.82, 4.82, { lift: 0.04 }, 4, 2);
  plate(-PI + 0.68, -0.68, 3.84, 4.8, { mat: 'shade' }, 4, 2);
  plate(TH0, TH1, -3.56, -1.64, { mat: 'shade', lift: 0.01 }, 3, 2);
  plate(TH0, TH1, 2.05, 3.74, { mat: 'shade', lift: 0.01 }, 3, 2);

  // Gabled roof: two overlapping courses of shingles per slope over a gunmetal deck.
  for (const side of [-1, 1]) {
    const S = (u, v) => roofAt(side, u, v);
    const axis = p => [0, p[1] - 1.6, p[2]];
    out.push(shell(T, S, axis, 0, 1, -3.5, 3.66, 4, 1, { mat: 'steel', lift: -0.07, t: 0.06, chamfer: 0, bw: 0.02 }));
    const rows = [[-3.5, -1.76], [-1.7, 0.0], [0.06, 1.8], [1.86, 3.66]];
    for (const [z0, z1] of rows) {
      out.push(shell(T, S, axis, -0.04, 0.53, z0, z1, 2, 1, { lift: 0.07, t: 0.14, bw: 0.1 }));
      out.push(shell(T, S, axis, 0.46, 0.975, z0 + 0.07, z1 - 0.07, 2, 1, { lift: 0.17, t: 0.14, bw: 0.1 }));
      const zc = (z0 + z1) / 2, at = roofAt(side, 0.24, zc);
      out.push(bx(0.07, 0.5, 0.04, 'brass', [at[0] + side * 0.07, at[1] + 0.095, zc], [-0.87, side * HALF, 0]));
      out.push(bx(0.34, 0.07, 0.04, 'brass', [at[0] + side * 0.02, at[1] + 0.16, zc], [-0.87, side * HALF, 0]));
    }
  }

  // Gothic gable ends with a lit oculus in front.
  for (const z of [-3.55, 3.71]) {
    out.push(extrude(T, lancet(T, 4.7, 4.3, 0), 0.01, 'dark', 0, [0, -10, 0]));
    const s = new T.Shape();
    s.moveTo(-2.38, 0);
    s.lineTo(2.38, 0);
    s.quadraticCurveTo(1.0, 0.78, 0, 1.62);
    s.quadraticCurveTo(-1.0, 0.78, -2.38, 0);
    out.pop();
    out.push(extrude(T, s, 0.24, 'ceramic', 0, [0, 3.04, z]));
    const d = Math.sign(z);
    out.push(geo.cyl(0.36, 0.06, { axis: 'z', mat: 'amber', seg: 12, at: [0, 3.72, z + d * 0.14] }),
      geo.torus(0.4, 0.055, { axis: 'z', mat: 'brass', seg: 12, tubeSeg: 3, at: [0, 3.72, z + d * 0.15] }),
      bx(0.06, 0.74, 0.06, 'brass', [0, 3.72, z + d * 0.19]), bx(0.74, 0.06, 0.06, 'brass', [0, 3.72, z + d * 0.19]));
  }

  // Ridge cresting and finials.
  out.push(bx(0.16, 0.18, 6.9, 'brass', [0, 4.55, -0.05]));
  for (let i = 0; i < 5; i++) {
    const z = -3.3 + i * 1.08;
    out.push(geo.cone(0.11, 0.36, { seg: 6, at: [0, 4.8, z] }));
  }

  // Lantern tower over the stern.
  out.push(geo.cyl(0.62, 0.78, { seg: 8, mat: 'ceramic', at: [0, 4.2, 2.6] }),
    geo.torus(0.65, 0.06, { seg: 8, tubeSeg: 3, at: [0, 4.58, 2.6] }),
    geo.cone(0.78, 0.44, { seg: 8, mat: 'shade', at: [0, 4.8, 2.6] }),
    bx(0.055, 0.3, 0.055, 'brass', [0, 5.06, 2.6]), bx(0.2, 0.055, 0.055, 'brass', [0, 5.1, 2.6]));
  for (let i = 0; i < 8; i++) {
    const a = (i + 0.5) / 8 * 2 * PI;
    out.push(geo.box(0.16, 0.38, 0.08, { mat: 'amber', bevel: 0, rot: [0, a, 0], at: [Math.sin(a) * 0.58, 4.27, 2.6 + Math.cos(a) * 0.58] }));
  }
  for (const side of [-1, 1]) {
    out.push(geo.cyl(0.19, 0.95, { seg: 6, mat: 'ceramic', at: [side * 2.02, 3.55, -3.48] }),
      geo.cone(0.25, 0.55, { seg: 6, at: [side * 2.02, 4.3, -3.48] }),
      geo.cyl(0.19, 0.95, { seg: 6, mat: 'ceramic', at: [side * 2.02, 3.55, 3.64] }),
      geo.cone(0.25, 0.55, { seg: 6, at: [side * 2.02, 4.3, 3.64] }));
  }

  // Lancet arcade down both flanks, buttressed and gableted.
  for (const side of [-1, 1]) {
    const ry = side * HALF;
    for (const z of [-1.08, 0.04, 1.16]) {
      const frame = lancet(T, 0.84, 1.26, 0);
      frame.holes.push(new T.Path(lancet(T, 0.84, 1.26, 0.1).getPoints(3)));
      out.push(extrude(T, frame, 0.22, 'brass', ry, [side * 2.35, 1.95, z]),
        extrude(T, lancet(T, 0.68, 1.1, 0), 0.14, 'amber', ry, [side * 2.33, 2.03, z]),
        bx(0.05, 0.95, 0.05, 'brass', [side * 2.42, 2.5, z]), bx(0.05, 0.05, 0.6, 'brass', [side * 2.42, 2.55, z]));
      const gable = new T.Shape();
      gable.moveTo(-0.56, 0); gable.lineTo(0.56, 0); gable.lineTo(0, 0.6); gable.lineTo(-0.56, 0);
      out.push(extrude(T, gable, 0.3, 'ceramic', ry, [side * 2.33, 3.18, z]));
    }
    for (const z of [-1.64, -0.52, 0.6, 1.72]) {
      out.push(geo.cyl(0.15, 1.75, { seg: 6, mat: 'ceramic', r2: 0.12, at: [side * 2.34, 2.42, z] }),
        geo.cone(0.18, 0.42, { seg: 6, at: [side * 2.34, 3.5, z] }));
    }
    // Belly lift vents and outrigger pylon.
    out.push(bx(0.16, 0.08, 1.2, 'amber', [side * 1.55, 1.36, -2.6]), bx(0.16, 0.08, 1.0, 'amber', [side * 1.72, 1.45, 3.15]));
    out.push(geo.box(0.75, 0.5, 1.05, { mat: 'steel', bevel: 0, at: [side * 2.3, 2.1, 2.55] }),
      geo.cyl(0.3, 0.3, { axis: 'x', mat: 'brass', seg: 10, at: [side * 2.55, 2.1, 2.55] }),
      geo.tube([side * 2.05, 1.55, 2.0], [side * 2.62, 1.98, 2.3], 0.07, { mat: 'dark', seg: 5 }),
      geo.tube([side * 2.05, 2.95, 3.1], [side * 2.62, 2.25, 2.8], 0.07, { mat: 'dark', seg: 5 }));
    // Banner rod bracket.
    out.push(bx(0.34, 0.1, 0.1, 'brass', [side * 2.3, 3.14, -2.66]));
  }

  // Visor in the nose: cross-shaped amber sight in a brass ring.
  out.push(geo.torus(1.02, 0.08, { axis: 'z', mat: 'brass', seg: 16, tubeSeg: 3, scale: [1.08, 0.68, 1], at: [0, 2.55, -4.9] }),
    geo.slit(1.3, 0.13, { at: [0, 2.68, -4.99], d: 0.16, tint: 0.8 }),
    geo.slit(0.14, 0.94, { at: [0, 2.53, -4.99], d: 0.16, tint: 0.8 }),
    bx(1.6, 0.08, 0.2, 'steel', [0, 3.07, -4.96]), bx(0.62, 0.07, 0.16, 'steel', [-0.56, 2.3, -4.97]), bx(0.62, 0.07, 0.16, 'steel', [0.56, 2.3, -4.97]),
    bx(0.62, 0.07, 0.16, 'steel', [-0.5, 2.12, -4.97]), bx(0.62, 0.07, 0.16, 'steel', [0.5, 2.12, -4.97]));
  // Rose window at the stern.
  out.push(geo.cyl(0.62, 0.08, { axis: 'z', mat: 'amber', seg: 16, at: [0, 2.45, 4.95] }),
    geo.torus(0.68, 0.085, { axis: 'z', mat: 'brass', seg: 14, tubeSeg: 3, at: [0, 2.45, 4.97] }),
    geo.cyl(0.19, 0.16, { axis: 'z', mat: 'brass', seg: 8, at: [0, 2.45, 5.0] }));
  for (let i = 0; i < 4; i++) out.push(bx(0.07, 1.3, 0.07, 'brass', [0, 2.45, 5.01], [0, 0, i * PI / 4]));
  return out;
}

function buildEngine(kit) {
  const { THREE: T, geo } = kit, rot = [HALF, 0, 0], at = [EX, EY, 0];
  const out = [
    geo.lathe([[0.36, 1.05], [0.44, 1.0], [0.51, 1.18], [0.535, 1.55], [0.535, 1.9], [0.46, 1.98]], { seg: 14, rot, at }),
    geo.torus(0.41, 0.065, { axis: 'z', mat: 'brass', seg: 12, tubeSeg: 3, at: [EX, EY, 1.04] }),
    geo.cyl(0.38, 0.06, { axis: 'z', mat: 'dark', seg: 10, at: [EX, EY, 1.16] }),
    geo.torus(0.25, 0.045, { axis: 'z', mat: 'amber', seg: 10, tubeSeg: 3, at: [EX, EY, 1.1] }),
    geo.cone(0.15, 0.34, { seg: 8, mat: 'brass', rot: [-HALF, 0, 0], at: [EX, EY, 1.0] }),
    // the furnace: the weak point, caged in brass
    geo.cyl(0.445, 0.94, { axis: 'z', mat: 'core', seg: 16, at: [EX, EY, 2.41] }),
    geo.torus(0.495, 0.065, { axis: 'z', mat: 'brass', seg: 14, tubeSeg: 3, at: [EX, EY, 1.98] }),
    geo.torus(0.495, 0.065, { axis: 'z', mat: 'brass', seg: 14, tubeSeg: 3, at: [EX, EY, 2.84] }),
    geo.lathe([[0.46, 2.83], [0.535, 2.9], [0.525, 3.2], [0.45, 3.45], [0.36, 3.58]], { seg: 14, rot, at, mat: 'ceramic' }),
    geo.cyl(0.36, 0.06, { axis: 'z', mat: 'dark', seg: 12, at: [EX, EY, 3.53] }),
    geo.box(0.05, 0.11, 0.5, { mat: 'amber', bevel: 0, at: [EX + 0.53, EY, 1.55] }),
  ];
  for (let i = 0; i < 6; i++) {
    const a = (i + 0.5) / 6 * 2 * PI;
    out.push(geo.box(0.075, 0.13, 0.9, { mat: 'brass', bevel: 0, rot: [0, 0, a], at: [EX + Math.cos(a) * 0.485, EY + Math.sin(a) * 0.485, 2.41] }));
  }
  // swept tail fin with a brass edge
  const fin = new T.Shape();
  fin.moveTo(-2.75, 0); fin.lineTo(-3.55, 0.6); fin.lineTo(-3.95, 0.6); fin.lineTo(-3.5, -0.08); fin.lineTo(-2.75, 0);
  out.push(extrude(T, fin, 0.14, 'ceramic', HALF, [EX, 2.53, 0]));
  out.push(geo.box(0.17, 0.07, 0.46, { mat: 'brass', bevel: 0, at: [EX, 3.14, 3.75] }));
  return out;
}

function buildNozzle(kit) {
  const { geo } = kit, rot = [HALF, 0, 0], at = [EX, EY, 0];
  return [
    geo.lathe([[0.27, 3.5], [0.33, 3.58], [0.4, 3.78], [0.46, 4.0], [0.41, 4.03], [0.35, 3.84], [0.28, 3.7]], { seg: 14, mat: 'brass', rot, at }),
    geo.cyl(0.335, 0.08, { axis: 'z', mat: 'core', seg: 14, at: [EX, EY, 3.76] }),
    geo.cyl(0.13, 0.82, { axis: 'x', mat: 'steel', seg: 8, at: [EX, EY, 3.58] }),
  ];
}

function buildFlame(kit) {
  const { geo } = kit, rot = [HALF, 0, 0], at = [EX, EY, 0];
  return [
    geo.lathe([[0.0, 3.8], [0.34, 3.98], [0.37, 4.25], [0.22, 4.62], [0.28, 4.9], [0.13, 5.3], [0.16, 5.5], [0.0, 6.05]], { seg: 9, mat: 'flame', rot, at }),
    geo.lathe([[0.4, 4.0], [0.42, 4.1], [0.39, 4.2]], { seg: 10, mat: 'amber', rot, at }),
  ];
}

function buildDoor(kit) {
  const { THREE: T, geo } = kit;
  const S = (u, v) => hullAt(u, v), axis = p => [0, YC, p[2]];
  const out = [shell(T, S, axis, -HALF + 0.0007, TH1 + 0.02, BAY0, BAY1, 3, 3, { lift: 0.035, t: 0.11, back: true, chamfer: 0.04, bw: 0.07 })];
  out.push(geo.cyl(0.085, 3.4, { axis: 'z', mat: 'brass', seg: 8, at: [1.29, 1.4, 0.2] }),
    geo.box(0.05, 0.06, 3.3, { mat: 'amber', bevel: 0, at: [0.06, 1.23, 0.2] }),
    geo.box(0.09, 0.05, 0.85, { mat: 'brass', bevel: 0, at: [0.62, 1.215, 0.2] }),
    geo.box(0.56, 0.05, 0.09, { mat: 'brass', bevel: 0, at: [0.62, 1.215, 0.0] }));
  return out;
}

function buildBay(kit) {
  const { geo } = kit;
  const bx = (w, h, d, mat, at) => geo.box(w, h, d, { mat, at, bevel: 0 });
  const out = [
    bx(2.5, 0.1, 3.6, 'steel', [0, 2.46, 0.2]),
    bx(0.1, 1.1, 3.6, 'dark', [-1.28, 1.95, 0.2]), bx(0.1, 1.1, 3.6, 'dark', [1.28, 1.95, 0.2]),
    bx(2.5, 1.1, 0.1, 'dark', [0, 1.95, BAY0 - 0.02]), bx(2.5, 1.1, 0.1, 'dark', [0, 1.95, BAY1 + 0.02]),
    bx(0.16, 0.05, 3.3, 'amber', [0, 2.39, 0.2]), bx(0.12, 0.05, 3.3, 'amber', [-1.02, 2.39, 0.2]), bx(0.12, 0.05, 3.3, 'amber', [1.02, 2.39, 0.2]),
    bx(1.6, 0.6, 0.05, 'amber', [0, 1.9, BAY0 + 0.05]), bx(1.6, 0.6, 0.05, 'amber', [0, 1.9, BAY1 - 0.05]),
  ];
  for (const x of [-0.58, 0.58]) out.push(bx(0.08, 0.08, 3.4, 'brass', [x, 2.32, 0.2]));
  // racked acolytes, folded for the drop
  let i = 0;
  for (const z of [-0.95, 0.2, 1.35]) {
    for (const x of [-0.58, 0.58]) {
      const y = 1.83 + (i++ % 2) * 0.05;
      out.push(geo.cyl(0.23, 0.62, { seg: 6, r2: 0.15, mat: 'ceramic', at: [x, y, z] }),
        geo.sphere(0.16, { mat: 'ceramic', seg: [6, 4], at: [x, y - 0.44, z] }),
        bx(0.045, 0.16, 0.34, 'amber', [x, y - 0.47, z]));
    }
  }
  return out;
}

function buildClaw(kit, m) {
  const { geo } = kit, [x, y, z] = m;
  const P = (dx, dy, dz) => [x + dx, y + dy, z + dz];
  const out = [
    geo.tube(P(0, 0.78, 0), P(0, 0, 0), 0.085, { mat: 'dark', seg: 6 }),
    geo.sphere(0.19, { mat: 'brass', seg: [9, 5], at: P(0, 0, 0) }),
    geo.tube(P(0, 0, 0), P(0, -0.44, 0.17), 0.095, { mat: 'steel', seg: 7 }),
    geo.tube(P(0, -0.04, -0.16), P(0, -0.42, 0.06), 0.05, { mat: 'brass', seg: 5 }),
    geo.sphere(0.145, { mat: 'brass', seg: [9, 5], at: P(0, -0.46, 0.17) }),
    geo.tube(P(0, -0.46, 0.17), P(0, -0.84, 0), 0.08, { mat: 'steel', seg: 7 }),
    geo.lathe([[0.16, -0.22], [0.28, -0.13], [0.23, 0.0], [0.09, 0.09]], { seg: 9, mat: 'ceramic', at: P(0, -0.8, 0) }),
    geo.sphere(0.095, { mat: 'amber', seg: [7, 5], at: P(0, -1.06, 0) }),
  ];
  for (let i = 0; i < 3; i++) {
    const a = i / 3 * 2 * PI + (z < 0 ? PI / 6 : -PI / 6), c = Math.cos(a), s = Math.sin(a);
    const root = P(c * 0.14, -0.96, s * 0.14), knee = P(c * 0.37, -1.12, s * 0.37), tip = P(c * 0.14, -1.37, s * 0.14);
    out.push(geo.tube(root, knee, 0.065, { mat: 'brass', seg: 5, r2: 0.058 }),
      geo.tube(knee, tip, 0.06, { mat: 'brass', seg: 5, r2: 0.008 }));
  }
  return out;
}

function buildBanner(kit, side) {
  const { THREE: T, geo } = kit;
  const out = [], x0 = side * 2.5, top = 3.1, zc = -2.66, cols = 4, rows = 7;
  for (const face_ of [-1, 1]) {
    const pos = [], idx = [];
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= cols; i++) {
        const fz = i / cols * 2 - 1, fy = j / rows;
        const len = 1.6 + 0.38 * (1 - Math.abs(fz));
        const y = top - fy * len;
        const wave = Math.sin(fy * 5.2 + fz * 1.4) * 0.065 * (0.3 + fy);
        pos.push(x0 + side * (wave + fy * 0.04) + face_ * 0.012, y, zc + fz * 0.42);
      }
    }
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const a = j * (cols + 1) + i, b = a + 1, c = a + cols + 1, d = c + 1;
      face(pos, idx, a, b, d, [x0 - face_ * 40, 2, zc]);
      face(pos, idx, a, d, c, [x0 - face_ * 40, 2, zc]);
    }
    out.push(toGeometry(T, pos, idx, 'cloth'));
  }
  const cx = x0 + side * 0.1;
  out.push(geo.cyl(0.055, 1.02, { axis: 'z', mat: 'brass', seg: 6, at: [x0, top + 0.03, zc] }),
    geo.box(0.04, 0.78, 0.1, { mat: 'brass', bevel: 0, at: [cx, 2.28, zc] }),
    geo.box(0.04, 0.1, 0.5, { mat: 'brass', bevel: 0, at: [cx, 2.46, zc] }));
  return out;
}

function buildGun(kit) {
  const { geo } = kit, out = [
    geo.sphere(0.4, { mat: 'steel', seg: [10, 6], at: [0, 1.25, -3.92] }),
    geo.torus(0.405, 0.055, { mat: 'brass', seg: 12, tubeSeg: 3, at: [0, 1.36, -3.92] }),
    geo.sphere(0.43, { mat: 'ceramic', seg: [10, 4], theta: [HALF + 0.35, HALF - 0.35], at: [0, 1.25, -3.92] }),
    geo.box(0.46, 0.22, 0.4, { mat: 'dark', bevel: 0, at: [0, 1.15, -4.28] }),
    geo.sphere(0.1, { mat: 'amber', seg: [8, 5], at: [0, 1.33, -4.3] }),
  ];
  for (const x of [-0.15, 0.15]) {
    out.push(geo.cyl(0.07, 0.86, { axis: 'z', mat: 'dark', seg: 7, at: [x, 1.14, -4.78] }),
      geo.cyl(0.11, 0.2, { axis: 'z', mat: 'brass', seg: 8, at: [x, 1.14, -5.22] }));
  }
  return out;
}

const CLAWS = [['clawF', [0, 1.4, -2.5]], ['clawR', [1.22, 1.44, 2.72]], ['clawL', [-1.22, 1.44, 2.72]]];
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

export default {
  id: 'ark',
  motion: { free: ['flameR', 'flameL'], fall: null },
  // A dead engine stays on its pylon (its zone is still plating); only the nozzle is blown off.
  breaks: { engineR: ['nozzleR'], engineL: ['nozzleL'] },
  build(kit) {
    const { merge, mirror } = kit;
    const engine = merge(buildEngine(kit)), nozzle = merge(buildNozzle(kit)), flame = merge(buildFlame(kit));
    const door = merge(buildDoor(kit));
    const parts = [
      { name: 'hull', parent: -1, pivot: [0, 2.6, 0], geometry: buildHull(kit), shadow: true },
      { name: 'engineR', parent: 0, pivot: [2.55, 2.1, 2.55], geometry: engine.clone(), shadow: true },
      { name: 'nozzleR', parent: 1, pivot: [EX, EY, 3.58], geometry: nozzle.clone(), shadow: false },
      { name: 'flameR', parent: 2, pivot: [EX, EY, 3.9], geometry: flame.clone(), shadow: false },
      { name: 'engineL', parent: 0, pivot: [-2.55, 2.1, 2.55], geometry: mirror(engine), shadow: true },
      { name: 'nozzleL', parent: 4, pivot: [-EX, EY, 3.58], geometry: mirror(nozzle), shadow: false },
      { name: 'flameL', parent: 5, pivot: [-EX, EY, 3.9], geometry: mirror(flame), shadow: false },
      { name: 'doorR', parent: 0, pivot: [1.29, 1.4, 0.2], geometry: door.clone(), shadow: false },
      { name: 'doorL', parent: 0, pivot: [-1.29, 1.4, 0.2], geometry: mirror(door), shadow: false },
      { name: 'bay', parent: 0, pivot: [0, 1.9, 0.2], geometry: buildBay(kit), shadow: false },
      { name: 'gun', parent: 0, pivot: [0, 1.25, -3.92], geometry: buildGun(kit), shadow: false },
      { name: 'bannerR', parent: 0, pivot: [2.5, 3.12, -2.66], geometry: buildBanner(kit, 1), shadow: false },
      { name: 'bannerL', parent: 0, pivot: [-2.5, 3.12, -2.66], geometry: buildBanner(kit, -1), shadow: false },
    ];
    for (const [name, m] of CLAWS) parts.push({ name, parent: 0, pivot: m, geometry: buildClaw(kit, m), shadow: false });
    return { parts };
  },

  pose(p, u, t) {
    const A = K.anim, S = A.STATE;
    const seed = u.seed * 6.283, st = u.state, tt = u.stateTime;
    const lostR = u.lost('engineR'), lostL = u.lost('engineL');
    const spd = A.clamp01(u.speed / 13);
    const flinch = A.flinch(u, 7), rec = A.recoil(u, 11);
    const wobble = Math.sin(t * 0.63 + seed), slow = Math.sin(t * 1.05 + seed * 1.7);

    let bob = slow * 0.16, pitch = -0.11 * spd + Math.sin(t * 0.83 + seed) * 0.015;
    let roll = wobble * 0.028, yaw = 0, heave = 0;
    let noz = A.lerp(1.28, 0.2, spd), flame = A.lerp(0.6, 1.08, spd), heat = A.lerp(0.95, 1.55, spd);
    let door = 0, bay = 0.25, drop = 0, tuck = -1.05 * spd, spread = 0.04;
    let gunP = clamp(u.aimPitch, -1.25, 0.25), gunY = clamp(u.aimYaw, -1.7, 1.7);
    let stream = 0.12 + 0.5 * spd, flap = 0.35 + 0.65 * spd, glowAll = 1;

    switch (st) {
      case S.WINDUP: {
        // Anticipation: rear up on the thrusters, unlatch the bay, claws draw in.
        const k = A.smooth(A.phase(u, 0.9));
        pitch = A.lerp(pitch, 0.1, k);
        heave = 0.32 * k;
        noz = A.lerp(noz, 1.42, k);
        flame = A.lerp(flame, 1.12, k);
        heat += 0.55 * k;
        door = 0.1 * k + Math.sin(tt * 24) * 0.012 * k;
        bay = 0.25 + 0.8 * k;
        drop = 0.1 * k;
        break;
      }
      case S.ATTACK:
        pitch += -0.05 + rec * 0.025;
        roll += rec * 0.02 * Math.sin(t * 40);
        noz = A.lerp(noz, 0.95, 0.5);
        heat += 0.2;
        break;
      case S.SPECIAL:
      case S.SPECIAL2: {
        // Hover and unload: doors drop open with a bounce, claws ram down after them.
        const k = A.smooth(A.phase(u, 0.75));
        const x = Math.max(0, tt - 0.75), bounce = Math.sin(x * 9) * Math.exp(-x * 3.2) * 0.07;
        door = k + (k >= 1 ? -Math.abs(bounce) : 0);
        const reach = A.smooth((tt - 0.3) / 0.8);
        drop = -0.62 * reach + Math.sin(t * 2.1 + seed) * 0.05 * reach;
        spread = A.lerp(spread, 0.3, reach);
        tuck *= 1 - k;
        pitch = A.lerp(pitch, 0.02 + slow * 0.012, k);
        heave = -0.34 * A.bump(A.phase(u, 1.5));
        bob *= 1 - 0.45 * k;
        noz = A.lerp(noz, HALF - 0.05, k);
        flame = A.lerp(flame, 0.82, k);
        heat = A.lerp(heat, 1.45, k);
        bay = A.lerp(0.25, 1.75, k) + Math.sin(t * 5) * 0.12 * k;
        stream = A.lerp(stream, 0.08, k);
        flap = 0.9;
        break;
      }
      case S.STAGGER: {
        const b = Math.exp(-tt * 1.7);
        roll += Math.sin(tt * 7.5) * 0.16 * b;
        pitch += (0.1 + Math.sin(tt * 5.3 + 1) * 0.08) * b;
        yaw = Math.sin(tt * 4.1) * 0.09 * b;
        heave = -0.45 * A.bump(A.phase(u, 1.1));
        const sputter = 0.5 + 0.5 * Math.sin(tt * 37);
        flame *= 1 - 0.55 * b * sputter;
        heat *= 1 - 0.45 * b * sputter;
        flap = 1.3;
        break;
      }
      case S.JUMP:
      case S.CLIMB:
        noz = 1.38; flame = 1.15; heat = 1.75; pitch = 0.09;
        break;
      case S.DYING: {
        // Tumbling crash: the roll winds up, the nose drops, everything loose flails.
        const dir = lostR && !lostL ? -1 : lostL && !lostR ? 1 : A.fallSide(u);
        const s = Math.min(tt, 2.4), late = Math.max(0, tt - 2.4);
        const e = A.smooth(tt / 1.3);
        roll += dir * (0.55 * s + 0.42 * s * s + 2.55 * late);
        yaw = dir * (0.5 * s + 0.3 * s * s + 1.9 * late);
        pitch = A.lerp(pitch, -0.72, e) + Math.sin(tt * 3.3) * 0.22 * e;
        bob = 0;
        heave = Math.sin(tt * 4.6) * 0.18 * e;
        const gasp = Math.max(0, 1 - tt / 1.7) * (0.55 + 0.45 * Math.sin(tt * 29 + seed));
        flame = 0.35 + 0.75 * gasp;
        heat = 0.2 + 1.5 * gasp;
        noz = 0.6 + Math.sin(tt * 5.1) * 0.75;
        door = 0.55 + 0.4 * Math.sin(tt * 6.3);
        bay = 0.9 * (0.5 + 0.5 * Math.sin(tt * 17)) * (1 - 0.7 * e);
        drop = -0.3 * e;
        tuck = Math.sin(tt * 4.4 + seed) * 0.9 * e;
        spread = 0.5 * e;
        gunP = A.lerp(gunP, -1.2, e);
        stream = 0.9 + Math.sin(tt * 7) * 0.5;
        flap = 2.4;
        glowAll = (1 - 0.6 * e) * (0.75 + 0.25 * Math.sin(tt * 21 + seed));
        break;
      }
      default: break;
    }

    // Doors, claws and nozzles travel between states instead of snapping (a stagger or the exit closes them).
    const m = u.data, ease = m.at === undefined ? 1 : 1 - Math.exp(-7 * clamp(t - m.at, 0, 0.1));
    m.at = t;
    door = m.door = A.lerp(m.door ?? door, door, ease);
    drop = m.drop = A.lerp(m.drop ?? drop, drop, ease);
    spread = m.spread = A.lerp(m.spread ?? spread, spread, ease);
    noz = m.noz = A.lerp(m.noz ?? noz, noz, ease);

    // A dead engine hangs from its pylon and drags that side down.
    const list = st === S.DYING ? 0 : 1;
    // Modest, so the surviving furnace stays inside its hit zone.
    if (lostR) { roll -= 0.08 * list; pitch += 0.03 * list; }
    if (lostL) { roll += 0.08 * list; pitch += 0.03 * list; }
    if (lostR && lostL) { heave -= 0.35 * list; roll += Math.sin(t * 2.3 + seed) * 0.07 * list; }

    p.rot('hull', pitch + flinch * 0.03, yaw, roll + flinch * 0.025 * Math.sin(seed));
    p.move('hull', 0, bob + heave - flinch * 0.08, rec * 0.06);
    p.glowAll(glowAll);
    p.glow('hull', (st === S.DYING ? 0.55 : 0.72 + 0.1 * Math.sin(t * 1.3 + seed)) + (st === S.WINDUP || st === S.SPECIAL ? 0.18 : 0));

    const flick = Math.sin(t * 23 + seed) * 0.05;
    for (let i = 0; i < 2; i++) {
      const R = i === 0, side = R ? 1 : -1;
      const engine = R ? 'engineR' : 'engineL', nozzle = R ? 'nozzleR' : 'nozzleL', fire = R ? 'flameR' : 'flameL';
      if (R ? lostR : lostL) {
        const swing = Math.sin(t * 2.6 + seed + i * 2) * 0.07;
        p.rot(engine, 0.3 + swing * 0.6, side * 0.1, -side * (0.42 + swing));
        p.move(engine, 0, -0.16, 0);
        p.glow(engine, 0.04);
        p.hide(nozzle);
      } else {
        // The healthy engine works harder when its twin is gone.
        const strain = (R ? lostL : lostR) ? 1.18 : 1;
        p.rot(engine, Math.sin(t * 9 + seed + i) * 0.006, 0, 0);
        p.glow(engine, (0.42 + heat * 0.24) * strain * (1 + 0.12 * Math.sin(t * 4.1 + seed + i)));
        p.rot(nozzle, noz + Math.sin(t * 3.4 + seed + i * 1.9) * 0.05 - side * roll * (st === S.DYING ? 0 : 0.8), 0, 0);
        p.glow(nozzle, heat * 0.5 * strain);
        p.scale(fire, Math.max(0.05, (flame + flick * (R ? 1 : -1)) * strain));
        p.glow(fire, heat * 0.42 * strain);
      }
    }

    p.rot('doorR', 0, 0, door * 1.5);
    p.rot('doorL', 0, 0, -door * 1.5);
    p.glow('doorR', 0.6 + door * 0.5);
    p.glow('doorL', 0.6 + door * 0.5);
    p.glow('bay', bay * 0.7);

    p.rot('gun', gunP + rec * 0.08, gunY, 0);
    p.move('gun', 0, 0, rec * 0.14);
    p.glow('gun', st === S.ATTACK || st === S.WINDUP ? 1.2 + rec * 2.2 : 1 + rec * 2);

    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? 1 : -1, w = Math.sin(t * (5.2 + i * 0.7) + seed + i * 2.1);
      p.rot(i === 0 ? 'bannerR' : 'bannerL', -stream - w * 0.09 * flap, 0, side * (0.05 + (0.5 + 0.5 * w) * 0.13 * flap));
    }

    const names = ['clawF', 'clawR', 'clawL'], out = [0, 1, -1];
    for (let i = 0; i < 3; i++) {
      const sway = Math.sin(t * 1.6 + seed + i * 2.2) * 0.07;
      p.rot(names[i], tuck + sway + (i === 0 ? spread * 0.5 : -spread * 0.35), 0, out[i] * spread);
      p.move(names[i], 0, drop + (st === S.SPECIAL || st === S.SPECIAL2 ? Math.sin(t * 2.4 + i * 2) * 0.06 : 0), 0);
    }
  },

  frame(u, dt, ctx) {
    if (!ctx?.fx || !ctx.partPoint || u.dist > 260) return;
    const S = K.anim.STATE, d = u.data;
    const lostR = u.lost('engineR'), lostL = u.lost('engineL'), dying = u.state === S.DYING;
    if (!lostR && !lostL && !dying && u.hp > 0.3) return;
    d.smoke = (d.smoke ?? 0) - dt;
    if (d.smoke > 0) return;
    d.smoke = dying ? 0.07 : 0.17;
    const trail = (part, point, fire) => {
      const at = ctx.partPoint(part, point);
      if (!at) return;
      ctx.fx.emit('smoke', at, { count: 1, scale: dying ? 1.7 : 1.15 });
      if (fire) ctx.fx.emit('fire', at, { count: 1, scale: 0.85 });
      if (Math.random() < 0.22) ctx.fx.sparks(at[0], at[1], at[2], 5);
    };
    if (lostR) trail('engineR', [EX, EY, 2.6], true);
    if (lostL) trail('engineL', [-EX, EY, 2.6], true);
    if (dying || (!lostR && !lostL)) trail('hull', [0, 3.9, 1.4], dying);
  },

  custom(name, args, ctx) {
    const fx = ctx?.fx;
    if (!fx || !ctx.partPoint) return;
    let at = null;
    switch (name) {
      case 'drop': // a robot leaves the bay
        if (!(at = ctx.partPoint('bay', [0, 1.3, 0.2]))) return;
        fx.sparks(at[0], at[1], at[2], 8, { speed: 5, size: 0.8, life: 0.4 });
        fx.emit('dust', at, { count: 4, scale: 1.2 });
        break;
      case 'charge': // the barrels flare before a burst
        for (const x of [-0.15, 0.15]) {
          if (!(at = ctx.partPoint('gun', [x, 1.14, -5.38]))) return;
          fx.emit('muzzle', at, { count: 1, scale: 1.1 });
          fx.sparks(at[0], at[1], at[2], 5, { speed: 2.5, size: 0.7, life: 0.45 });
        }
        break;
      case 'warn': // the visor flares as it commits to the drop
        if (!(at = ctx.partPoint('hull', [0, 2.6, -5.2]))) return;
        fx.emit('muzzle', at, { count: 2, scale: 2.2 });
        fx.sparks(at[0], at[1], at[2], 6, { speed: 3, size: 0.9, life: 0.5 });
        break;
      case 'part': { // a furnace bursts
        const x = args?.[0] === 'engineR' ? EX : args?.[0] === 'engineL' ? -EX : null;
        if (x === null || !(at = ctx.partPoint('hull', [x, EY, 2.4]))) return;
        fx.sparks(at[0], at[1], at[2], 18, { speed: 10, size: 1.2, life: 0.6 });
        fx.shards?.(at[0], at[1], at[2], 10, 0.3);
        fx.emit('fire', at, { count: 6, scale: 1.6 });
        fx.emit('smoke', at, { count: 4, scale: 1.6 });
        break;
      }
      case 'crash':
        if (!(at = ctx.partPoint('hull', [0, 3.2, 0.6]))) return;
        fx.sparks(at[0], at[1], at[2], 14, { speed: 8, size: 1.1, life: 0.55 });
        fx.shards?.(at[0], at[1], at[2], 8, 0.32);
        fx.emit('fire', at, { count: 5, scale: 2 });
        fx.emit('smoke', at, { count: 6, scale: 2 });
        break;
      default: break;
    }
  },
};
