// Geometry kit of the mesh pieces (public/js/engine/mesh-pieces/): vector helpers, a local triangle soup (`Mesh`)
// and the primitives every rule and site module draws with: prisms (`beam`), cell-split beams and tubes, surfaces of
// revolution (`lathe`), a torus about x. Pure data, no three.js, so node tools can generate and measure it.
//
// Every triangle of a piece is owned by ONE covered cell (see index.js `Builder.flush`): the `*Cells` variants split
// a member wherever it crosses a cell plane, so no triangle straddles two cells and the owner is unambiguous.

// ---------------------------------------------------------------- vectors
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const length = (a) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a) => { const l = length(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Deterministic hash of a cell (and a salt) in [0, 1): tone variation of tile courses. */
export function hash(x, y, z, salt = 0) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(z | 0, 0x9e3779b1) ^ Math.imul(salt + 1, 0x2545f491);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Distance of a point from a segment. */
export function segDistance(p, a, bb) {
  const ab = sub(bb, a), t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / (dot(ab, ab) || 1)));
  return length(sub(p, add(a, mul(ab, t))));
}

/** Local triangle soup with shared vertices; flushed into cells by ownership (Builder.flush). */
export class Mesh {
  constructor() { this.p = []; this.n = []; this.t = []; this.i = []; }
  vert(p, n, u, v) {
    this.p.push(p[0], p[1], p[2]); this.n.push(n[0], n[1], n[2]); this.t.push(u, v);
    return this.p.length / 3 - 1;
  }
  tri(a, b, c) { this.i.push(a, b, c); }
  /** Flat quad p0..p3 with uv [[u, v] x 4]; `out` flips a quad wound the wrong way round. */
  quad(p0, p1, p2, p3, uv, out = null) {
    let n = cross(sub(p1, p0), sub(p3, p0));
    if (length(n) < 1e-9) n = cross(sub(p2, p1), sub(p0, p1));
    if (length(n) < 1e-9) return;
    n = norm(n);
    let P = [p0, p1, p2, p3], T = uv;
    if (out && dot(n, out) < 0) { P = [p0, p3, p2, p1]; T = [uv[0], uv[3], uv[2], uv[1]]; n = mul(n, -1); }
    const a = this.vert(P[0], n, T[0][0], T[0][1]), b = this.vert(P[1], n, T[1][0], T[1][1]);
    const c = this.vert(P[2], n, T[2][0], T[2][1]), d = this.vert(P[3], n, T[3][0], T[3][1]);
    this.tri(a, b, c); this.tri(a, c, d);
  }
  /** Flat triangle. */
  flat(p0, p1, p2, uv, out = null) {
    let n = cross(sub(p1, p0), sub(p2, p0));
    if (length(n) < 1e-9) return;
    n = norm(n);
    let P = [p0, p1, p2], T = uv;
    if (out && dot(n, out) < 0) { P = [p0, p2, p1]; T = [uv[0], uv[2], uv[1]]; n = mul(n, -1); }
    this.tri(this.vert(P[0], n, T[0][0], T[0][1]), this.vert(P[1], n, T[1][0], T[1][1]), this.vert(P[2], n, T[2][0], T[2][1]));
  }
}

/** A rectangular prism from a to b (cross-section w x h, `up` picks the h side); caps optional. */
export function beam(mesh, a, b, w, h, { up = [0, 1, 0], capA = true, capB = true } = {}) {
  const d = norm(sub(b, a));
  let s = cross(up, d);
  if (length(s) < 1e-3) s = cross([1, 0, 0], d);
  s = norm(s);
  const u = norm(cross(d, s));
  const hw = w / 2, hh = h / 2, len = Math.min(1, length(sub(b, a)));
  const corner = (p, sx, sy) => add(p, add(mul(s, sx * hw), mul(u, sy * hh)));
  const A = [corner(a, -1, -1), corner(a, 1, -1), corner(a, 1, 1), corner(a, -1, 1)];
  const B = [corner(b, -1, -1), corner(b, 1, -1), corner(b, 1, 1), corner(b, -1, 1)];
  const uvw = Math.min(1, w), uvh = Math.min(1, h);
  // Corners: 0 = (-s,-u), 1 = (+s,-u), 2 = (+s,+u), 3 = (-s,+u); each side faces away from the beam's axis.
  const sides = [[0, 1, mul(u, -1), uvw], [1, 2, s, uvh], [2, 3, u, uvw], [3, 0, mul(s, -1), uvh]];
  sides.forEach(([i0, i1, out, span]) => {
    mesh.quad(A[i0], A[i1], B[i1], B[i0], [[0, 0], [span, 0], [span, len], [0, len]], out);
  });
  if (capA) mesh.quad(A[0], A[1], A[2], A[3], [[0, 0], [uvw, 0], [uvw, uvh], [0, uvh]], mul(d, -1));
  if (capB) mesh.quad(B[0], B[1], B[2], B[3], [[0, 0], [uvw, 0], [uvw, uvh], [0, uvh]], d);
}

/** Parameters t in (0, 1) where the segment a -> b crosses a whole-metre cell plane, with 0 and 1, ascending. */
function cellCuts(a, b) {
  const ts = [0, 1];
  const delta = sub(b, a);
  for (let axis = 0; axis < 3; axis++) {
    if (Math.abs(delta[axis]) < 1e-9) continue;
    const lo = Math.min(a[axis], b[axis]), hi = Math.max(a[axis], b[axis]);
    for (let plane = Math.floor(lo) + 1; plane < hi; plane++) ts.push((plane - a[axis]) / delta[axis]);
  }
  ts.sort((x, y) => x - y);
  return ts;
}

/** A beam split wherever it crosses a cell plane, so every piece lies in one cell. */
export function beamCells(mesh, a, b, w, h, options = {}) {
  const ts = cellCuts(a, b);
  for (let i = 0; i + 1 < ts.length; i++) {
    if (ts[i + 1] - ts[i] < 1e-4) continue;
    beam(mesh, lerp(a, b, ts[i]), lerp(a, b, ts[i + 1]), w, h, {
      ...options, capA: i === 0 && options.capA !== false, capB: i + 2 === ts.length && options.capB !== false,
    });
  }
}

/** A round tube (smooth normals) from a to b, split at cell planes. */
export function tubeCells(mesh, a, b, radius, sides = 8) {
  const ts = cellCuts(a, b);
  const d = norm(sub(b, a));
  let s = cross([0, 1, 0], d);
  if (length(s) < 1e-3) s = cross([1, 0, 0], d);
  s = norm(s);
  const u = norm(cross(d, s));
  for (let k = 0; k + 1 < ts.length; k++) {
    if (ts[k + 1] - ts[k] < 1e-4) continue;
    const p = lerp(a, b, ts[k]), q = lerp(a, b, ts[k + 1]);
    const len = Math.min(1, length(sub(q, p)));
    const ring0 = [], ring1 = [];
    for (let i = 0; i <= sides; i++) {
      const ang = i / sides * Math.PI * 2, n = add(mul(s, Math.cos(ang)), mul(u, Math.sin(ang)));
      ring0.push(mesh.vert(add(p, mul(n, radius)), n, i / sides, 0));
      ring1.push(mesh.vert(add(q, mul(n, radius)), n, i / sides, len));
    }
    for (let i = 0; i < sides; i++) {
      mesh.tri(ring0[i], ring0[i + 1], ring1[i + 1]); mesh.tri(ring0[i], ring1[i + 1], ring1[i]);
    }
  }
}

/** An n-sided post (smooth) between two points. */
export function post(mesh, a, b, radius, sides = 8) { tubeCells(mesh, a, b, radius, sides); }

/**
 * Surface of revolution about the vertical axis through (cx, cz): `profile` is
 * a polyline of [radius, y] points, `out` is +1 when its left-hand normal
 * (dy, -dr) points away from the axis side, -1 otherwise. Smooth normals,
 * `tileSegs` segments per texture tile around.
 */
export function lathe(mesh, cx, cz, profile, segs, out, tileSegs = 3) {
  for (let k = 0; k + 1 < profile.length; k++) {
    const [r0, y0] = profile[k], [r1, y1] = profile[k + 1];
    const dr = r1 - r0, dy = y1 - y0, nl = Math.hypot(dr, dy) || 1;
    const nr = (dy / nl) * out, ny = (-dr / nl) * out;
    for (let i = 0; i < segs; i++) {
      const a0 = i / segs * Math.PI * 2, a1 = (i + 1) / segs * Math.PI * 2;
      const u0 = (i % tileSegs) / tileSegs, u1 = u0 + 1 / tileSegs;
      const P = (r, y, a) => [cx + Math.cos(a) * r, y, cz + Math.sin(a) * r];
      const N = (a) => [Math.cos(a) * nr, ny, Math.sin(a) * nr];
      const verts = [[P(r0, y0, a0), N(a0), u0, 0], [P(r0, y0, a1), N(a1), u1, 0], [P(r1, y1, a1), N(a1), u1, 1], [P(r1, y1, a0), N(a0), u0, 1]];
      const ids = verts.map(([p, n, u, v]) => mesh.vert(p, n, u, v));
      // Wind outward: compare against the normal at the middle of the quad.
      const mid = N((a0 + a1) / 2);
      const tn = cross(sub(verts[1][0], verts[0][0]), sub(verts[3][0], verts[0][0]));
      if (dot(tn, mid) >= 0) { mesh.tri(ids[0], ids[1], ids[2]); mesh.tri(ids[0], ids[2], ids[3]); }
      else { mesh.tri(ids[0], ids[2], ids[1]); mesh.tri(ids[0], ids[3], ids[2]); }
    }
  }
}

/** A torus about the x axis through `c`: major radius R, minor r (short straight tubes, smooth enough at this size). */
export function ringX(mesh, c, R, r, segs = 28, sides = 8) {
  for (let i = 0; i < segs; i++) {
    const a0 = i / segs * Math.PI * 2, a1 = (i + 1) / segs * Math.PI * 2;
    const p = (a) => [c[0], c[1] + Math.sin(a) * R, c[2] + Math.cos(a) * R];
    tubeCells(mesh, p(a0), p(a1), r, sides);
  }
}

/** Run a generator (a piece rule that yields between its steps) to the end; returns its return value. */
export function drain(iterator) {
  let r = iterator.next();
  while (!r.done) r = iterator.next();
  return r.value;
}
