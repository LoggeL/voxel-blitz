// Revolve rule of the mesh pieces (public/js/engine/mesh-pieces/, plan _meta/bldg-study/plan.md package R2): ring
// stacks and bodies of revolution, drawn as real triangles instead of the stepped cells under them.
//
// Two sources, one drawing path (a profile revolved about a vertical axis, round or square):
//
//   ringStacks(b, box, options)   RULE, derived from the finished voxels: every connected stack of cells of the given
//                                 block ids in the box (spire, chimney, silo, tank, tower, cooling tower, post). Per
//                                 0.25 m layer the shaped cells (the collision twin) give the shell: centre, outer half
//                                 width or radius, the inner one of a hollow shell, the material. The layer values are
//                                 smoothed like the roof rule smooths its stairs (a plane through the tread centres):
//                                 a least-squares line through the layer values, broken where the line would leave the
//                                 stair by more than `tol`. So a smooth twin gives a smooth body and a stepped twin a
//                                 stepped one: the picture never runs away from what stops a bullet (plan D2).
//   drawParts(b, parts, options)  PARTS LIST, authored: the `revolve` parts of a site's list (the same list
//                                 shared/world/lattice-parts.js writes as the twin): the exact outline, a solid body or a
//                                 shell of `thickness`. Other kinds are ignored (lattice.js draws them).
//
// `spire(b, box, { courses })` and `well(b, at, { courses })` are the St. Aldric pieces on top of the rule: both read
// everything (axis, radii, heights, materials, posts) from the cells; `box` / `at` only say where to look.
//
// Variants: 'round' (lathe, smooth normals), 'square' (four flat flanks with their own x and z half widths) or
// 'auto' (per stack: the one that explains the layers' sub-voxels better; a tie goes to round).
// Tiers: `courses: true` ('full', HIGH / ULTRA) lays overlapping tile courses (0.25 m, 0.045 m lip) on the sloped
// flanks of tile materials (COURSE_MATERIALS); `courses: false` ('planes') draws the plain flank.
//
// Ownership (index.js): every quad is cut at whole metres in height and is at most about a metre wide, so the cell its
// centroid lies in (or the nearest covered cell) owns it. Covered cells: every cell of the stack (or under the part)
// with matter of the body's materials; a cell that also holds other materials keeps drawing those
// (skip `{ faces: 63, inner: 63, mats }`).
//
// Pure data, no three.js.

import { AIR, TERRACOTTA_ROOF, COBBLE_WALL, DUST_SANDSTONE, TIMBER } from '../../../../shared/world/blocks.js';
import { Mesh } from './geometry.js';

/** Sub-voxels per metre (the shape resolution the twins are authored in). */
const Q = 4;
/** Layer height (m) of the ring-stack rule. */
const LAYER = 1 / Q;
/** Tile materials that get courses on sloped flanks in the 'full' tier. */
export const COURSE_MATERIALS = new Set([TERRACOTTA_ROOF]);
/** Tile course: slant height, lip (how far a course juts out over the next), drop of the riser under the lip. */
const COURSE = 0.25, LIP = 0.045, DROP = 0.07;
/** Tones: flank, riser (under a lip), inside of a hollow shell. */
const TONE = Object.freeze({ flank: 1, riser: 0.8, inner: 0.55 });
/** Snapping of authored parts: the same steps as shared/world/lattice-parts.js normalizePart (kind 'revolve'). */
const SNAP = 0.125, THICKNESS_STEP = 0.25;

const snapTo = (v, step) => Math.round(v / step) * step + 0;
const lerpN = (a, b, t) => a + (b - a) * t;

// ---------------------------------------------------------------- profiles
//
// A profile is a list of segments in the (half width, height) plane of the body: { a: { y, v }, b: { y, v }, mat,
// tone }, `v` an array of one radius (round) or two half widths [x, z] (square). Revolving a segment draws a band;
// `out` +1 puts the normal on the side away from the axis for a segment that runs upward (the left-hand normal
// (dy, -dv)), -1 the other side. A horizontal segment going inward (dv < 0) faces up, going outward faces down.

const point = (y, v) => ({ y, v });

/** Split a segment so every piece stays inside one whole metre of height and is at most `maxLen` long. */
function pieces(seg, maxLen = 1) {
  const { a, b } = seg;
  const ts = [0, 1];
  const dy = b.y - a.y;
  if (Math.abs(dy) > 1e-9) {
    const lo = Math.min(a.y, b.y), hi = Math.max(a.y, b.y);
    for (let p = Math.floor(lo) + 1; p < hi - 1e-9; p++) ts.push((p - a.y) / dy);
  }
  const span = Math.max(Math.abs(dy), ...a.v.map((v, i) => Math.abs(b.v[i] - v)));
  const n = Math.ceil(span / maxLen - 1e-9);
  for (let k = 1; k < n; k++) ts.push(k / n);
  ts.sort((p, q) => p - q);
  const out = [];
  for (let i = 0; i + 1 < ts.length; i++) {
    if (ts[i + 1] - ts[i] < 1e-6) continue;
    const at = (t) => point(lerpN(a.y, b.y, t), a.v.map((v, k) => lerpN(v, b.v[k], t)));
    out.push({ ...seg, a: at(ts[i]), b: at(ts[i + 1]) });
  }
  return out;
}

/** Angular segments of a round body of radius r: a multiple of 4, chords of about half a metre. */
export function roundSegments(r) {
  return Math.max(12, 4 * Math.ceil((2 * Math.PI * r) / 2));
}

/** Revolve round segments about (cx, cz) into `mesh`; `segs` around. */
function revolveRound(mesh, cx, cz, segs, list, out) {
  for (const seg of list) {
    for (const p of pieces(seg)) {
      const r0 = p.a.v[0], r1 = p.b.v[0], y0 = p.a.y, y1 = p.b.y;
      const dr = r1 - r0, dy = y1 - y0, nl = Math.hypot(dr, dy);
      if (nl < 1e-6 || (r0 < 1e-6 && r1 < 1e-6)) continue;
      const nr = (dy / nl) * out, ny = (-dr / nl) * out;
      const horizontal = Math.abs(dy) < 1e-9;
      const vLo = horizontal ? Math.floor(Math.min(r0, r1)) : Math.floor(Math.min(y0, y1) + 1e-9);
      const v0 = (horizontal ? r0 : y0) - vLo, v1 = (horizontal ? r1 : y1) - vLo;
      for (let i = 0; i < segs; i++) {
        const a0 = (i / segs) * Math.PI * 2, a1 = ((i + 1) / segs) * Math.PI * 2;
        const u0 = (i % 2) / 2, u1 = u0 + 0.5;
        const P = (r, y, ang) => [cx + Math.cos(ang) * r, y, cz + Math.sin(ang) * r];
        const N = (ang) => [Math.cos(ang) * nr, ny, Math.sin(ang) * nr];
        const corners = [[P(r0, y0, a0), N(a0), u0, v0], [P(r0, y0, a1), N(a1), u1, v0], [P(r1, y1, a1), N(a1), u1, v1], [P(r1, y1, a0), N(a0), u0, v1]];
        const ids = corners.map(([pos, n, u, v]) => mesh.vert(pos, n, u, v));
        const mid = N((a0 + a1) / 2);
        // Wind toward the normal: take the triangle edge pair that is not degenerate (a cone tip or a disk centre).
        const e1 = r0 < 1e-6 ? sub3(corners[2][0], corners[0][0]) : sub3(corners[1][0], corners[0][0]);
        const e2 = sub3(corners[3][0], corners[0][0]);
        const tn = cross3(e1, e2);
        const ccw = tn[0] * mid[0] + tn[1] * mid[1] + tn[2] * mid[2] >= 0;
        const tris = [[0, 1, 2], [0, 2, 3]];
        for (const [x, y, z] of tris) {
          // Drop the zero-area half of a band that ends on the axis.
          const pa = corners[x][0], pb = corners[y][0], pc = corners[z][0];
          const area = cross3(sub3(pb, pa), sub3(pc, pa));
          if (Math.hypot(area[0], area[1], area[2]) < 1e-9) continue;
          if (ccw) mesh.tri(ids[x], ids[y], ids[z]); else mesh.tri(ids[x], ids[z], ids[y]);
        }
      }
    }
  }
}

const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/**
 * Revolve square segments about (cx, cz): four flanks, flank +-x at the x half width spanning the z half width and
 * the other way round, so the flanks meet on the corner edges. Every flank band is cut into pieces at most a metre
 * wide on its wider edge (uv of a piece stays in [0, 1]).
 */
function revolveSquare(mesh, cx, cz, list, out) {
  for (const seg of list) {
    for (const p of pieces(seg)) {
      const dy = p.b.y - p.a.y;
      for (const [axis, sgn] of [[0, 1], [0, -1], [1, 1], [1, -1]]) {
        const ha = p.a.v[axis], hb = p.b.v[axis], wa = p.a.v[1 - axis], wb = p.b.v[1 - axis];
        const dh = hb - ha, nl = Math.hypot(dh, dy);
        if (nl < 1e-6) continue;
        const nh = (dy / nl) * out, ny = (-dh / nl) * out;
        const hint = axis === 0 ? [sgn * nh, ny, 0] : [0, ny, sgn * nh];
        const at = (h, y, w) => (axis === 0 ? [cx + sgn * h, y, cz + w] : [cx + w, y, cz + sgn * h]);
        const len = Math.min(1, nl);
        const n = Math.max(1, Math.ceil(2 * Math.max(wa, wb) - 1e-9));
        for (let k = 0; k < n; k++) {
          const s0 = -1 + (2 * k) / n, s1 = -1 + (2 * (k + 1)) / n;
          mesh.quad(at(ha, p.a.y, s0 * wa), at(hb, p.b.y, s0 * wb), at(hb, p.b.y, s1 * wb), at(ha, p.a.y, s1 * wa),
            [[0, 0], [0, len], [(s1 - s0) * wb, len], [(s1 - s0) * wa, 0]], hint);
        }
      }
    }
  }
}

/** Draw profile segments: grouped by material and tone, revolved, handed to the builder. Returns the triangle count. */
function drawProfile(b, body, list, out) {
  const groups = new Map();
  for (const seg of list) {
    const key = `${seg.mat}:${seg.tone}`;
    let g = groups.get(key);
    if (!g) groups.set(key, g = { mat: seg.mat, tone: seg.tone, segs: [] });
    g.segs.push(seg);
  }
  let tris = 0;
  for (const g of groups.values()) {
    const mesh = new Mesh();
    if (body.variant === 'square') revolveSquare(mesh, body.cx, body.cz, g.segs, out);
    else revolveRound(mesh, body.cx, body.cz, body.segs, g.segs, out);
    tris += mesh.i.length / 3;
    b.flush(mesh, g.mat, g.tone);
  }
  return tris;
}

/**
 * Tile courses on a sloped flank segment (a -> b, upward): overlapping treads with a lip at each course foot and a
 * short riser from the flank up to the lip (as the lifted spire drew them). Flat or vertical segments pass unchanged.
 */
function withCourses(seg) {
  const { a, b } = seg;
  const dy = b.y - a.y;
  const dv = Math.max(...a.v.map((v, i) => Math.abs(b.v[i] - v)));
  if (dy < 0.3 || dv < 0.08 * dy || dv > 3 * dy) return [seg];
  const slant = Math.hypot(dy, dv), C = Math.max(1, Math.round(slant / COURSE));
  const at = (y) => a.v.map((v, i) => lerpN(v, b.v[i], (y - a.y) / dy));
  const lip = (y) => at(y).map((v) => v + LIP);
  const out = [];
  for (let k = 0; k < C; k++) {
    const ya = a.y + (dy * k) / C, yc = a.y + (dy * (k + 1)) / C;
    if (k === 0) out.push({ ...seg, a: point(ya, a.v), b: point(ya, lip(ya)), tone: TONE.riser });
    const top = k + 1 < C ? point(yc - DROP, at(yc - DROP)) : point(yc, b.v);
    out.push({ ...seg, a: point(ya, lip(ya)), b: top });
    if (k + 1 < C) out.push({ ...seg, a: top, b: point(yc, lip(yc)), tone: TONE.riser });
  }
  return out;
}

// ---------------------------------------------------------------- fitting

/** Least-squares line through points (ys[i], vs[i]), i in [i0, i1]; with the largest residual. */
function fitLine(ys, vs, i0, i1) {
  const n = i1 - i0 + 1;
  let sy = 0, sv = 0, syy = 0, syv = 0;
  for (let i = i0; i <= i1; i++) { sy += ys[i]; sv += vs[i]; syy += ys[i] * ys[i]; syv += ys[i] * vs[i]; }
  const den = n * syy - sy * sy;
  const m = n > 1 && Math.abs(den) > 1e-12 ? (n * syv - sy * sv) / den : 0;
  const c = (sv - m * sy) / n;
  let worst = 0;
  for (let i = i0; i <= i1; i++) worst = Math.max(worst, Math.abs(m * ys[i] + c - vs[i]));
  return { m, c, worst };
}

/**
 * One channel of layer values (value at the middle of each layer) as straight runs: the longest run from the bottom
 * whose least-squares line stays within `tol` of every layer, then the next. A run also ends at a jump: a layer that
 * differs from the one before by more than `jump` plus what the run's slope explains (a short line would otherwise
 * smear a real step, such as a kerb's capstone ring, over its layers). Returns [{ i0, i1, m, c }].
 */
export function fitRuns(ys, vs, tol, jump = Infinity) {
  const runs = [];
  let i0 = 0;
  while (i0 < ys.length) {
    let i1 = i0, line = fitLine(ys, vs, i0, i0);
    while (i1 + 1 < ys.length) {
      const next = fitLine(ys, vs, i0, i1 + 1);
      if (next.worst > tol) break;
      if (i1 > i0 && Math.abs(vs[i1 + 1] - vs[i1]) > jump + 1.5 * Math.abs(line.m) * (ys[i1 + 1] - ys[i1])) break;
      i1++; line = next;
    }
    runs.push({ i0, i1, m: line.m, c: line.c });
    i0 = i1 + 1;
  }
  return runs;
}

/**
 * Layers (bottom y of each, ascending, `LAYER` apart) and their values (one array per channel) as profile vertices:
 * the fitted lines, joined where two runs meet within `tol` (the mean of both), a horizontal step where they do not.
 * `jump`: see fitRuns. Returns [{ y, v }] from the bottom of the first layer to the top of the last; a step repeats its y.
 */
export function fitProfile(bottoms, channels, tol, jump = Infinity) {
  const mids = bottoms.map((y) => y + LAYER / 2);
  const fits = channels.map((vs) => fitRuns(mids, vs, tol, jump));
  const yTop = bottoms[bottoms.length - 1] + LAYER;
  const value = (run, y) => Math.max(0, run.m * y + run.c);
  // Break heights of every channel (the bottom of a run's first layer), with the two values on each side.
  const breaks = new Set();
  fits.forEach((runs) => runs.slice(1).forEach((run) => breaks.add(bottoms[run.i0])));
  const ys = [...breaks].sort((p, q) => p - q);
  const runAt = (runs, y, below) => runs.find((run) => (below ? bottoms[run.i0] < y && bottoms[run.i1] + LAYER >= y - 1e-9
    : bottoms[run.i0] <= y + 1e-9 && bottoms[run.i1] + LAYER > y));
  const out = [point(bottoms[0], fits.map((runs) => value(runs[0], bottoms[0])))];
  for (const y of ys) {
    const lo = [], hi = [];
    let step = false;
    fits.forEach((runs) => {
      const below = runAt(runs, y, true), above = runAt(runs, y, false);
      let l = value(below, y), h = value(above, y);
      if (below === above) { lo.push(l); hi.push(l); return; }
      if (Math.abs(l - h) <= tol) { l = h = (l + h) / 2; } else step = true;
      lo.push(l); hi.push(h);
    });
    out.push(point(y, lo));
    if (step) out.push(point(y, hi));
  }
  out.push(point(yTop, fits.map((runs) => value(runs[runs.length - 1], yTop))));
  return out;
}

// ---------------------------------------------------------------- the ring-stack rule

/**
 * The stack's matter as one sub-voxel grid per layer over its cell bounding box: the material of every sub-voxel of
 * the stack's own cells that is one of `mats`, 0 elsewhere. `at(gy, i, k)` reads sub-voxel column (i, k) of layer gy
 * (0 outside the box). Built once per stack, so the rule's passes never go back to the world.
 */
function stackGrids(world, list, mats, sb) {
  const nx = (sb.x1 - sb.x0 + 1) * Q, nz = (sb.z1 - sb.z0 + 1) * Q;
  const layers = new Map();
  for (const [x, y, z] of list) {
    const id = world.getBlock(x, y, z), shape = world.shapeAt(x, y, z) ?? null;
    const r = shape ? shape.res : 1, pick = (i) => Math.min(r - 1, Math.floor(((i + 0.5) * r) / Q));
    for (let iy = 0; iy < Q; iy++) {
      const gy = y * Q + iy;
      let g = layers.get(gy);
      if (!g) layers.set(gy, g = new Uint8Array(nx * nz));
      for (let iz = 0; iz < Q; iz++) {
        for (let ix = 0; ix < Q; ix++) {
          const m = shape ? shape.cells[pick(ix) + r * (pick(iy) + r * pick(iz))] : id;
          if (m && mats.has(m)) g[(x - sb.x0) * Q + ix + nx * ((z - sb.z0) * Q + iz)] = m;
        }
      }
    }
  }
  const at = (gy, i, k) => {
    const g = layers.get(gy);
    return g && i >= 0 && k >= 0 && i < nx && k < nz ? g[i + nx * k] : 0;
  };
  return { nx, nz, layers, at, x: (i) => sb.x0 + (i + 0.5) / Q, z: (k) => sb.z0 + (k + 0.5) / Q };
}

/** Whether a world point is solid at all (any material, any cell): exposure of caps. */
function solidAt(world, x, y, z) {
  const cx = Math.floor(x), cy = Math.floor(y), cz = Math.floor(z);
  if (world.getBlock(cx, cy, cz) === AIR) return false;
  const s = world.shapeAt(cx, cy, cz);
  if (!s) return true;
  const r = s.res;
  return s.cells[Math.min(r - 1, Math.floor((x - cx) * r)) + r * (Math.min(r - 1, Math.floor((y - cy) * r)) + r * Math.min(r - 1, Math.floor((z - cz) * r)))] !== 0;
}

const median = (list) => {
  if (!list.length) return NaN;
  const s = [...list].sort((p, q) => p - q), h = s.length >> 1;
  return s.length & 1 ? s[h] : (s[h - 1] + s[h]) / 2;
};

/**
 * The middle of the range of a list, trimmed by 2 % on each side: the radius of a circle rasterised by the centre
 * rule (its boundary face centres straddle it by up to 0.125 m on both sides), robust to a stray joint or bump.
 */
const midrange = (list) => {
  const s = [...list].sort((p, q) => p - q), cut = Math.floor(s.length * 0.02);
  return (s[cut] + s[s.length - 1 - cut]) / 2;
};

const commonest = (list) => {
  const count = new Map();
  for (const m of list) count.set(m, (count.get(m) ?? 0) + 1);
  return [...count.entries()].sort((p, q) => q[1] - p[1] || p[0] - q[0])[0]?.[0] ?? 0;
};

const SIDES = Object.freeze([[1, 0], [-1, 0], [0, 1], [0, -1]]);
/**
 * Default fit tolerance (m) per variant. A square side sits on the 0.25 m grid, so its layer values are a staircase
 * that a straight flank leaves by up to 0.125 m; a round layer value is a continuous estimate and the fit can stay
 * closer (a rasterised circle's faces already straddle the outline by up to 0.125 m, gate G1 allows 0.125).
 */
export const TOL = Object.freeze({ square: 0.15, round: 0.03 });
/** Default jump (m, see fitRuns) per variant: a square side moves in 0.25 m steps on a smooth flank, a round one does not. */
export const JUMP = Object.freeze({ square: 0.3, round: 0.1 });

/**
 * The shell of one layer about (cx, cz), from the side faces of its sub-voxels (matter next to no matter): faces
 * that look away from the axis give the outer shell, faces that look toward it the hollow. Round: the median radius
 * of the face centres (a rasterised circle's faces straddle the true circle). Square: per side, the median distance
 * of the faces that look that way within the middle half of the side. Null when a side or quadrant has no face (an
 * asymmetric layer such as a tip leaning into a cross: the voxel fallback draws it).
 */
function layerShell(grid, gy, cx, cz, half) {
  const outer = [], inner = [];
  const { nx, nz, at } = grid;
  for (let k = 0; k < nz; k++) {
    for (let i = 0; i < nx; i++) {
      const m = at(gy, i, k);
      if (!m) continue;
      for (const [sx, sz] of SIDES) {
        if (at(gy, i + sx, k + sz)) continue;
        const dx = grid.x(i) + (sx * LAYER) / 2 - cx, dz = grid.z(k) + (sz * LAYER) / 2 - cz, d = Math.hypot(dx, dz);
        const facing = d > 1e-6 ? (sx * dx + sz * dz) / d : 1;
        const face = { dx, dz, nx: sx, nz: sz, d, m };
        if (facing > 0.3) outer.push(face); else if (facing < -0.3) inner.push(face);
      }
    }
  }
  const quadrants = (faces) => new Set(faces.map((f) => (f.dx >= 0 ? 1 : 0) + (f.dz >= 0 ? 2 : 0))).size;
  if (quadrants(outer) < 4) return null;
  const sideValues = (faces, toward) => SIDES.map(([nx, nz]) => {
    const w = (nx ? half[1] : half[0]) * 0.5;
    const sel = faces.filter((f) => (toward ? f.nx === -nx && f.nz === -nz : f.nx === nx && f.nz === nz)
      && (nx ? f.dx * nx > 0 && Math.abs(f.dz) <= w + 1e-9 : f.dz * nz > 0 && Math.abs(f.dx) <= w + 1e-9));
    return sel.length ? median(sel.map((f) => (nx ? f.dx * nx : f.dz * nz))) : NaN;
  });
  const so = sideValues(outer, false);
  if (so.some(Number.isNaN)) return null;
  const si = sideValues(inner, true);
  const hollowRound = inner.length >= 8 && quadrants(inner) >= 3;
  const square = {
    outer: [(so[0] + so[1]) / 2, (so[2] + so[3]) / 2],
    inner: si.some(Number.isNaN) ? null : [(si[0] + si[1]) / 2, (si[2] + si[3]) / 2],
  };
  const round = { outer: [midrange(outer.map((f) => f.d))], inner: hollowRound ? [midrange(inner.map((f) => f.d))] : null };
  return { round, square, mat: commonest(outer.map((f) => f.m)), inMat: inner.length ? commonest(inner.map((f) => f.m)) : commonest(outer.map((f) => f.m)) };
}

/**
 * The voxel fallback of a layer the rule cannot fit: the exposed faces of its matter as 0.25 m quads (exactly the
 * collision), so a covered cell never loses what it shows. Adds to one mesh per material in `meshes`.
 */
function voxelLayer(world, grid, gy, meshes) {
  const y = (gy + 0.5) / Q;
  const dirs = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  for (let k = 0; k < grid.nz; k++) {
    for (let i = 0; i < grid.nx; i++) {
      const m = grid.at(gy, i, k);
      if (!m) continue;
      const x = grid.x(i), z = grid.z(k);
      let mesh = meshes.get(m);
      for (const [nx, ny, nz] of dirs) {
        if (solidAt(world, x + nx * LAYER, y + ny * LAYER, z + nz * LAYER)) continue;
        if (!mesh) meshes.set(m, mesh = new Mesh());
        const c = [x + (nx * LAYER) / 2, y + (ny * LAYER) / 2, z + (nz * LAYER) / 2];
        // Two axes across the face.
        const u = nx ? [0, 1, 0] : [1, 0, 0], v = nz ? [0, 1, 0] : [0, 0, 1];
        const h = LAYER / 2;
        const P = (su, sv) => [c[0] + (u[0] * su + v[0] * sv) * h, c[1] + (u[1] * su + v[1] * sv) * h, c[2] + (u[2] * su + v[2] * sv) * h];
        mesh.quad(P(-1, -1), P(1, -1), P(1, 1), P(-1, 1), [[0, 0], [LAYER, 0], [LAYER, LAYER], [0, LAYER]], [nx, ny, nz]);
      }
    }
  }
}

/** Sub-voxels of a layer that a model (round or square) gets wrong: how the 'auto' variant decides. */
function layerError(grid, gy, cx, cz, model, variant) {
  let wrong = 0;
  for (let k = 0; k < grid.nz; k++) {
    for (let i = 0; i < grid.nx; i++) {
      const dx = grid.x(i) - cx, dz = grid.z(k) - cz;
      let inside;
      if (variant === 'round') {
        const d = Math.hypot(dx, dz);
        inside = d <= model.outer[0] && (!model.inner || d >= model.inner[0]);
      } else {
        const ax = Math.abs(dx), az = Math.abs(dz);
        inside = ax <= model.outer[0] && az <= model.outer[1] && (!model.inner || ax >= model.inner[0] || az >= model.inner[1]);
      }
      if (inside !== !!grid.at(gy, i, k)) wrong++;
    }
  }
  return wrong;
}

/** Connected stacks (6-neighbour) of cells in a box whose block id is one of `ids`. */
function stacksIn(world, box, ids) {
  const seen = new Set(), stacks = [];
  const key = (x, y, z) => `${x},${y},${z}`;
  const want = (x, y, z) => x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1 && z >= box.z0 && z <= box.z1
    && ids.has(world.getBlock(x, y, z));
  for (let y = box.y0; y <= box.y1; y++) {
    for (let z = box.z0; z <= box.z1; z++) {
      for (let x = box.x0; x <= box.x1; x++) {
        if (seen.has(key(x, y, z)) || !want(x, y, z)) continue;
        const cells = new Map(), queue = [[x, y, z]];
        seen.add(key(x, y, z));
        while (queue.length) {
          const c = queue.pop();
          cells.set(key(...c), c);
          for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
            const n = [c[0] + dx, c[1] + dy, c[2] + dz], k = key(...n);
            if (seen.has(k) || !want(...n)) continue;
            seen.add(k); queue.push(n);
          }
        }
        stacks.push(cells);
      }
    }
  }
  return stacks;
}

/** The skip of a covered cell: all of it when every sub-voxel is of the body's materials, else only those. */
function skipOf(world, x, y, z, mats) {
  const shape = world.shapeAt(x, y, z);
  if (!shape) return mats.has(world.getBlock(x, y, z)) ? { all: true } : null;
  let own = false, other = false;
  for (const m of shape.cells) {
    if (!m) continue;
    if (mats.has(m)) own = true; else other = true;
  }
  if (!own) return null;
  return other ? { faces: 63, inner: 63, mats } : { all: true };
}

/** Bottom y of each layer of a run and the matching value channel of the chosen variant. */
function channelsOf(layers, variant, key) {
  const n = variant === 'square' ? 2 : 1;
  return Array.from({ length: n }, (_, i) => layers.map((l) => l[variant][key][i]));
}

/**
 * Draw one run of consecutive valid layers of a stack: outer flank (courses on tile slopes), the inner shell of hollow
 * runs, the caps where they show. Returns the triangle count.
 */
function drawRun(b, body, layers, { tol, jump, courses }) {
  const { world } = b;
  const { variant } = body;
  const bottoms = layers.map((l) => l.y);
  const outer = fitProfile(bottoms, channelsOf(layers, variant, 'outer'), tol, jump);
  body.outlines.push(outer);
  const layerAt = (y, up) => {
    const k = Math.max(0, Math.min(layers.length - 1, Math.floor((y - bottoms[0]) / LAYER + (up ? -1e-6 : 1e-6))));
    return layers[k];
  };
  const segs = [];
  for (let i = 0; i + 1 < outer.length; i++) {
    const a = outer[i], c = outer[i + 1];
    if (c.y - a.y < 1e-9 && a.v.every((v, k) => Math.abs(v - c.v[k]) < 1e-6)) continue;
    // A segment spans layers of one fit run; its material is the one of the layer at its middle (a tread: the layer under it).
    const up = c.y - a.y < 1e-9 && c.v[0] < a.v[0];
    const mat = layerAt((a.y + c.y) / 2, up).mat;
    const seg = { a, b: c, mat, tone: TONE.flank };
    if (courses && COURSE_MATERIALS.has(mat)) segs.push(...withCourses(seg));
    else segs.push(seg);
  }
  // Inner shells: runs of hollow layers, each with a floor or ceiling where the stack closes.
  const inSegs = [];
  const zero = variant === 'square' ? [0, 0] : [0];
  let k = 0;
  while (k < layers.length) {
    if (!layers[k][variant].inner) { k++; continue; }
    let j = k;
    while (j + 1 < layers.length && layers[j + 1][variant].inner) j++;
    const run = layers.slice(k, j + 1);
    const inner = fitProfile(run.map((l) => l.y), channelsOf(run, variant, 'inner'), tol, jump);
    const mat = run[0].inMat;
    for (let i = 0; i + 1 < inner.length; i++) {
      if (inner[i + 1].y - inner[i].y < 1e-9 && inner[i].v.every((v, q) => Math.abs(v - inner[i + 1].v[q]) < 1e-6)) continue;
      inSegs.push({ a: inner[i], b: inner[i + 1], mat, tone: TONE.inner });
    }
    const first = inner[0], last = inner[inner.length - 1];
    // Floor (faces up): the layer under the hollow is solid. Ceiling (faces down): the layer over it.
    if (k > 0) inSegs.push({ a: first, b: point(first.y, zero), mat, tone: TONE.inner, flip: true });
    if (j < layers.length - 1) inSegs.push({ a: point(last.y, zero), b: last, mat, tone: TONE.inner, flip: true });
    k = j + 1;
  }
  // Caps of the outer shell: bottom (faces down) and top (faces up), annuli round an open hollow, where they show.
  const capSegs = [];
  const base = outer[0], top = outer[outer.length - 1];
  const openBelow = layers[0][variant].inner ? fitProfile([layers[0].y], channelsOf([layers[0]], variant, 'inner'), tol)[0].v : zero;
  const openAbove = layers[layers.length - 1][variant].inner
    ? fitProfile([layers[layers.length - 1].y], channelsOf([layers[layers.length - 1]], variant, 'inner'), tol)[0].v : zero;
  const exposed = (y, v, from, dir) => {
    // Sample just beyond the cap, half way between the hollow and the flank, on the four sides.
    const mid = v.map((h, q) => (h + from[q]) / 2);
    const pts = variant === 'square' ? [[mid[0], 0], [-mid[0], 0], [0, mid[1]], [0, -mid[1]]]
      : [[mid[0], 0], [-mid[0], 0], [0, mid[0]], [0, -mid[0]]];
    return pts.some(([dx, dz]) => !solidAt(world, body.cx + dx, y + dir * 0.05, body.cz + dz));
  };
  if (base.v.some((v) => v > 0.02) && exposed(base.y, base.v, openBelow, -1)) {
    capSegs.push({ a: point(base.y, openBelow), b: base, mat: layers[0].mat, tone: TONE.flank });
  }
  if (top.v.some((v) => v > 0.02) && exposed(top.y, top.v, openAbove, 1)) {
    capSegs.push({ a: top, b: point(top.y, openAbove), mat: layers[layers.length - 1].mat, tone: TONE.flank });
  }
  let tris = drawProfile(b, body, [...segs, ...capSegs], 1);
  tris += drawProfile(b, body, inSegs.filter((s) => !s.flip), -1);
  // Floors (inward: face up) and ceilings (outward: face down) of the hollow, with the outer orientation.
  tris += drawProfile(b, body, inSegs.filter((s) => s.flip), 1);
  return tris;
}

/**
 * The ring-stack rule: every connected stack of cells with a block id in `ids` inside `box` becomes a body of
 * revolution fitted to its shaped cells. Options:
 *   ids        block ids of the stack's cells (Set or array)
 *   mats       sub-voxel materials of the body (default: ids); other materials in the cells keep their faces
 *   variant    'auto' | 'round' | 'square'
 *   tol        how far (m) a fitted line may leave a layer's value before the profile breaks (default TOL[variant])
 *   courses    tile courses on sloped flanks of COURSE_MATERIALS ('full' tier)
 *   minHeight  stacks lower than this (m) are left alone; `minLayers`: the same in layers
 *   group      statistics / deviation group of the cells (default 'revolve')
 *   pick       'all' (default) or 'top': only the stack that reaches highest
 *   seed       [x, y, z]: only the stack that holds this cell
 * Returns the list of bodies drawn: { cx, cz, variant, radius, y0, y1, cells, tris, fallbackLayers, outlines } (`outlines`: the
 * fitted outer profile of every run, [{ y, v }]).
 */
export function ringStacks(b, box, {
  ids, mats = null, variant = 'auto', tol = null, courses = true, minHeight = 0, group = 'revolve', pick = 'all', seed = null,
} = {}) {
  const { world } = b;
  const idSet = new Set(ids), matSet = new Set(mats ?? ids);
  let stacks = stacksIn(world, box, idSet);
  if (seed) stacks = stacks.filter((cells) => cells.has(`${seed[0]},${seed[1]},${seed[2]}`));
  if (pick === 'top' && stacks.length > 1) {
    const top = (cells) => Math.max(...[...cells.values()].map((c) => c[1]));
    stacks = [stacks.reduce((best, s) => (top(s) > top(best) ? s : best))];
  }
  const bodies = [];
  for (const cells of stacks) {
    const list = [...cells.values()];
    const sb = {
      x0: Math.min(...list.map((c) => c[0])), x1: Math.max(...list.map((c) => c[0])),
      y0: Math.min(...list.map((c) => c[1])), y1: Math.max(...list.map((c) => c[1])),
      z0: Math.min(...list.map((c) => c[2])), z1: Math.max(...list.map((c) => c[2])),
    };
    if (sb.y1 + 1 - sb.y0 < minHeight) continue;
    const grid = stackGrids(world, list, matSet, sb);
    // Centre: the median of the layers' matter bounding boxes (robust to a mast or a clock face on one side).
    const centres = [], halves = new Map();
    for (let gy = sb.y0 * Q; gy < (sb.y1 + 1) * Q; gy++) {
      let i0 = Infinity, i1 = -Infinity, k0 = Infinity, k1 = -Infinity;
      for (let k = 0; k < grid.nz; k++) {
        for (let i = 0; i < grid.nx; i++) {
          if (!grid.at(gy, i, k)) continue;
          if (i < i0) i0 = i;
          if (i > i1) i1 = i;
          if (k < k0) k0 = k;
          if (k > k1) k1 = k;
        }
      }
      if (i0 > i1) continue;
      centres.push([(grid.x(i0) + grid.x(i1)) / 2, (grid.z(k0) + grid.z(k1)) / 2]);
      halves.set(gy, [(i1 - i0 + 1) * LAYER / 2, (k1 - k0 + 1) * LAYER / 2]);
    }
    if (!centres.length) continue;
    const cx = snapTo(median(centres.map((c) => c[0])), SNAP), cz = snapTo(median(centres.map((c) => c[1])), SNAP);
    // Layers.
    const layers = [];
    for (let gy = sb.y0 * Q; gy < (sb.y1 + 1) * Q; gy++) {
      const half = halves.get(gy);
      const shell = half ? layerShell(grid, gy, cx, cz, half) : null;
      layers.push(shell ? { ...shell, y: gy / Q } : null);
    }
    let chosen = variant;
    if (chosen === 'auto') {
      let round = 0, square = 0;
      for (const l of layers) {
        if (!l) continue;
        const gy = Math.round(l.y * Q);
        round += layerError(grid, gy, cx, cz, l.round, 'round');
        square += layerError(grid, gy, cx, cz, l.square, 'square');
      }
      chosen = square < round * 0.98 ? 'square' : 'round';
    }
    const maxR = Math.max(...layers.filter(Boolean).map((l) => Math.max(...l[chosen].outer)));
    const body = { cx, cz, variant: chosen, radius: maxR, segs: roundSegments(maxR), y0: Infinity, y1: -Infinity, cells: 0, tris: 0, outlines: [] };
    b.group = group;
    // Cover the stack's cells, then draw each run of consecutive layers with matter.
    for (const [x, y, z] of list) {
      const skip = skipOf(world, x, y, z, matSet);
      if (skip && b.cover(x, y, z, skip)) body.cells++;
    }
    // Layers with matter the rule cannot fit keep their exact voxel faces.
    const fallback = new Map();
    layers.forEach((l, k) => { if (!l && halves.has(sb.y0 * Q + k)) voxelLayer(world, grid, sb.y0 * Q + k, fallback); });
    for (const [m, mesh] of fallback) { body.tris += mesh.i.length / 3; b.flush(mesh, m, TONE.flank); }
    body.fallbackLayers = layers.filter((l, k) => !l && halves.has(sb.y0 * Q + k)).length;
    let i = 0;
    while (i < layers.length) {
      if (!layers[i]) { i++; continue; }
      let j = i;
      while (j + 1 < layers.length && layers[j + 1]) j++;
      const run = layers.slice(i, j + 1);
      body.tris += drawRun(b, body, run, { tol: tol ?? TOL[chosen], jump: JUMP[chosen], courses });
      body.y0 = Math.min(body.y0, run[0].y); body.y1 = Math.max(body.y1, run[run.length - 1].y + LAYER);
      i = j + 1;
    }
    bodies.push(body);
  }
  return bodies;
}

// ---------------------------------------------------------------- authored parts (kind 'revolve')

/**
 * A `revolve` part in canonical form, with the snapping of shared/world/lattice-parts.js normalizePart (so the picture
 * is drawn from the numbers the twin was rasterised from): axis, y0 and profile points on eighths of a metre, radius
 * >= 0, thickness on quarters. Extra: `section` 'round' (default) or 'square' (Chebyshev radius, as the twin rasterises it).
 */
export function normalizeRevolve(part) {
  const fail = (what) => { throw new RangeError(`revolve part: ${what}`); };
  const finite = (v, what) => { if (!Number.isFinite(v)) fail(`${what} must be a finite number`); return v; };
  if (!Array.isArray(part.axis) || part.axis.length !== 2) fail('axis must be [x, z]');
  if (!Array.isArray(part.profile) || part.profile.length < 2) fail('profile needs two points or more');
  const profile = part.profile.map(([r, y]) => [Math.max(0, snapTo(finite(r, 'profile r'), SNAP)), snapTo(finite(y, 'profile y'), SNAP)]);
  for (let i = 1; i < profile.length; i++) if (profile[i][1] < profile[i - 1][1]) fail('profile y must ascend');
  if (profile[profile.length - 1][1] === profile[0][1]) fail('profile has no height');
  const ids = [part.id].flat();
  if (!ids.length || !ids.every((id) => Number.isInteger(id) && id > 0 && id < 256)) fail('id must be a block id (or a list of them)');
  const section = part.section ?? 'round';
  if (section !== 'round' && section !== 'square') fail("section must be 'round' or 'square'");
  return {
    kind: 'revolve', axis: part.axis.map((v) => snapTo(finite(v, 'axis'), SNAP)), y0: snapTo(finite(part.y0 ?? 0, 'y0'), SNAP), profile,
    thickness: Math.max(0, snapTo(finite(part.thickness ?? 0, 'thickness'), THICKNESS_STEP)),
    grain: part.grain ?? 1,
    ids, mat: part.mat ?? ids[0], tone: part.tone ?? 1, group: part.group ?? '', section,
  };
}

/** The outline radius at height y above y0 (-1 outside; the wider one on a step): lattice-parts.js outlineRadius. */
function outlineRadius(profile, y) {
  let r = -1;
  for (let i = 0; i + 1 < profile.length; i++) {
    const [r0, y0] = profile[i], [r1, y1] = profile[i + 1];
    if (y < y0 || y > y1) continue;
    r = Math.max(r, y1 === y0 ? Math.max(r0, r1) : r0 + ((r1 - r0) * (y - y0)) / (y1 - y0));
  }
  return r;
}

/** Distance in the (radius, height) plane from the outline polyline. */
function outlineDistance(profile, rho, y) {
  let best = Infinity;
  for (let i = 0; i + 1 < profile.length; i++) {
    const [r0, y0] = profile[i], [r1, y1] = profile[i + 1];
    const dr = r1 - r0, dy = y1 - y0, den = dr * dr + dy * dy;
    const t = den ? Math.max(0, Math.min(1, ((rho - r0) * dr + (y - y0) * dy) / den)) : 0;
    best = Math.min(best, Math.hypot(rho - (r0 + dr * t), y - (y0 + dy * t)));
  }
  return best;
}

/** Whether a world point lies in the body of a normalised revolve part (the twin's own test, mirrored). */
export function insideRevolve(part, x, y, z) {
  const EPS = 1e-9, ry = y - part.y0, p = part.profile;
  if (ry < p[0][1] - EPS || ry >= p[p.length - 1][1] - EPS) return false;
  const rad = outlineRadius(p, ry);
  const dx = x - part.axis[0], dz = z - part.axis[1];
  const rho = part.section === 'square' ? Math.max(Math.abs(dx), Math.abs(dz)) : Math.hypot(dx, dz);
  if (rad < 0 || rho > rad + EPS) return false;
  return !(part.thickness > 0) || outlineDistance(p, rho, ry) <= part.thickness + EPS;
}

/**
 * The inner side of a shell: the outline moved `t` inward along its normals (mitred joints), ends clipped to the
 * body's height, radii clamped at the axis. Points are [r, y].
 */
export function offsetInward(profile, t) {
  const lines = [];
  for (let i = 0; i + 1 < profile.length; i++) {
    const [r0, y0] = profile[i], [r1, y1] = profile[i + 1];
    const dr = r1 - r0, dy = y1 - y0, l = Math.hypot(dr, dy);
    if (l < 1e-9) continue;
    const n = [-dy / l, dr / l];                           // inward: the right-hand side of an upward outline
    lines.push({ p: [r0 + n[0] * t, y0 + n[1] * t], q: [r1 + n[0] * t, y1 + n[1] * t] });
  }
  if (!lines.length) return [];
  const pts = [lines[0].p];
  for (let i = 0; i + 1 < lines.length; i++) {
    const A = lines[i], B = lines[i + 1];
    const d1 = [A.q[0] - A.p[0], A.q[1] - A.p[1]], d2 = [B.q[0] - B.p[0], B.q[1] - B.p[1]];
    const den = d1[0] * d2[1] - d1[1] * d2[0];
    if (Math.abs(den) < 1e-9) { pts.push([(A.q[0] + B.p[0]) / 2, (A.q[1] + B.p[1]) / 2]); continue; }
    const s = ((B.p[0] - A.p[0]) * d2[1] - (B.p[1] - A.p[1]) * d2[0]) / den;
    pts.push([A.p[0] + d1[0] * s, A.p[1] + d1[1] * s]);
  }
  pts.push(lines[lines.length - 1].q);
  const yLo = profile[0][1], yHi = profile[profile.length - 1][1];
  // Clip to the body's height: an end that lies outside moves along its segment onto the cut plane.
  const clip = (a, b2, yCut) => {
    const t2 = (yCut - a[1]) / (b2[1] - a[1] || 1);
    return [a[0] + (b2[0] - a[0]) * t2, yCut];
  };
  while (pts.length > 1 && pts[0][1] < yLo - 1e-9 && pts[1][1] <= yLo + 1e-9) pts.shift();
  if (pts.length > 1 && pts[0][1] < yLo - 1e-9) pts[0] = clip(pts[0], pts[1], yLo);
  while (pts.length > 1 && pts[pts.length - 1][1] > yHi + 1e-9 && pts[pts.length - 2][1] >= yHi - 1e-9) pts.pop();
  if (pts.length > 1 && pts[pts.length - 1][1] > yHi + 1e-9) pts[pts.length - 1] = clip(pts[pts.length - 1], pts[pts.length - 2], yHi);
  // Where the inner side reaches the axis the hollow closes (a solid tip above): cut it there.
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const [r, y] = pts[i];
    if (r >= 0) { out.push([r, y]); continue; }
    if (i > 0 && pts[i - 1][0] > 0) {
      const [r0, y0] = pts[i - 1], t2 = r0 / (r0 - r);
      out.push([0, y0 + (y - y0) * t2]);
    }
    if (out.length) break;
  }
  return out;
}

/**
 * Draw the `revolve` parts of a parts list (other kinds are skipped: lattice.js draws them). Options: `courses`
 * (tile courses on sloped flanks of tile materials; 'full' tier), `group` (default: the part's group or 'revolve').
 * Covers the cells of the part's ids that its twin shaped, and plain cells the body fills whole. Returns how many
 * parts it drew.
 */
export function drawParts(b, parts, { courses = true, group = null } = {}) {
  let drawn = 0;
  for (const raw of [parts].flat(Infinity)) {
    if (!raw || raw.kind !== 'revolve') continue;
    const part = normalizeRevolve(raw);
    const { world } = b;
    const [ax, az] = part.axis, p = part.profile;
    const widest = Math.max(...p.map((q) => q[0]));
    const yLo = part.y0 + p[0][1], yHi = part.y0 + p[p.length - 1][1];
    b.group = part.group || group || 'revolve';
    const mats = new Set(part.ids);
    let cells = 0;
    for (let y = Math.floor(yLo); y <= Math.ceil(yHi) - 1; y++) {
      for (let z = Math.floor(az - widest); z <= Math.floor(az + widest); z++) {
        for (let x = Math.floor(ax - widest); x <= Math.floor(ax + widest); x++) {
          if (!mats.has(world.getBlock(x, y, z))) continue;
          // The twin shaped this cell (or the part fills it whole): a cell the twin left a plain cube (refused,
          // protected) keeps its cube, the picture does not pretend otherwise.
          let inside = 0;
          for (let s = 0; s < Q * Q * Q; s++) {
            if (insideRevolve(part, x + ((s % Q) + 0.5) / Q, y + ((((s / Q) | 0) % Q) + 0.5) / Q, z + (((s / (Q * Q)) | 0) + 0.5) / Q)) inside++;
          }
          if (!inside || (!world.shapeAt(x, y, z) && inside < Q * Q * Q)) continue;
          const skip = skipOf(world, x, y, z, mats);
          if (skip && b.cover(x, y, z, skip)) cells++;
        }
      }
    }
    if (!cells) continue;
    const variant = part.section;
    const V = (r) => (variant === 'square' ? [r, r] : [r]);
    const body = { cx: ax, cz: az, variant, segs: roundSegments(widest) };
    const segs = [];
    for (let i = 0; i + 1 < p.length; i++) {
      const a = point(part.y0 + p[i][1], V(p[i][0])), c = point(part.y0 + p[i + 1][1], V(p[i + 1][0]));
      const seg = { a, b: c, mat: part.mat, tone: part.tone * TONE.flank };
      if (courses && COURSE_MATERIALS.has(part.mat)) segs.push(...withCourses(seg));
      else segs.push(seg);
    }
    const inner = part.thickness > 0 ? offsetInward(p, part.thickness) : null;
    const first = p[0], last = p[p.length - 1];
    const innerFirst = inner?.length ? inner[0] : [0, first[1]], innerLast = inner?.length ? inner[inner.length - 1] : [0, last[1]];
    // Caps: the bottom (faces down) and top (faces up) cut of the body, annuli round a shell's hollow.
    // The cut faces: an annulus round a hollow that reaches the end, else a disk (a profile that closes on the axis
    // there has none).
    const lowIn = inner && Math.abs(innerFirst[1] - first[1]) < 1e-6 ? innerFirst[0] : 0;
    const highIn = inner && Math.abs(innerLast[1] - last[1]) < 1e-6 ? innerLast[0] : 0;
    // A cut face that rests on matter (a tank on its plinth, a tower on its roof) is not drawn.
    const exposed = (y, from, to, dir) => {
      const mid = (from + to) / 2;
      return [[mid, 0], [-mid, 0], [0, mid], [0, -mid]].some(([dx, dz]) => !solidAt(world, ax + dx, y + dir * 0.05, az + dz));
    };
    if (first[0] > lowIn + 1e-6 && exposed(yLo, lowIn, first[0], -1)) segs.push({ a: point(yLo, V(lowIn)), b: point(yLo, V(first[0])), mat: part.mat, tone: part.tone });
    if (last[0] > highIn + 1e-6 && exposed(yHi, highIn, last[0], 1)) segs.push({ a: point(yHi, V(last[0])), b: point(yHi, V(highIn)), mat: part.mat, tone: part.tone });
    drawProfile(b, body, segs, 1);
    if (inner && inner.length > 1) {
      const inSegs = [];
      for (let i = 0; i + 1 < inner.length; i++) {
        inSegs.push({ a: point(part.y0 + inner[i][1], V(inner[i][0])), b: point(part.y0 + inner[i + 1][1], V(inner[i + 1][0])), mat: part.mat, tone: part.tone * TONE.inner });
      }
      drawProfile(b, body, inSegs, -1);
    }
    drawn++;
  }
  return drawn;
}

// ---------------------------------------------------------------- St. Aldric

/**
 * The tapering tiled spire: the stack of tile rings in `box` that reaches highest (at least 6 m tall), fitted by the
 * ring-stack rule (square or round, as the cells say), with tile courses in the 'full' tier and the hollow inside the
 * belfry can see. Returns 1 when drawn.
 */
export function spire(b, box, { courses = true, tol = null } = {}) {
  const bodies = ringStacks(b, box, { ids: [TERRACOTTA_ROOF], courses, minHeight: 6, group: 'spire', pick: 'top', tol });
  return bodies.length ? 1 : 0;
}

/**
 * The covered well: the stone kerb (cobble with dressed capstones) and the posts above it, each a ring stack of its
 * own cells around `at` (x, z: where to look; y: the kerb layer, else the highest kerb cell found). The tiled roof
 * comes from the roof rule. Returns 1 when drawn.
 */
export function well(b, at, { courses = true, tol = null } = {}) {
  const { world } = b;
  const x = Math.floor(at.x), z = Math.floor(at.z);
  let y = at.y;
  if (y === undefined) {
    for (let yy = b.world.dimensions.sy - 1; yy >= 0 && y === undefined; yy--) if (world.getBlock(x, yy, z) === COBBLE_WALL) y = yy;
    if (y === undefined) return 0;
  }
  if (world.getBlock(x, y, z) !== COBBLE_WALL) return 0;
  const kerb = ringStacks(b, { x0: x - 2, x1: x + 2, z0: z - 2, z1: z + 2, y0: y, y1: y }, {
    ids: [COBBLE_WALL], mats: [COBBLE_WALL, DUST_SANDSTONE], variant: 'round', group: 'well', courses, tol, seed: [x, y, z],
  });
  if (!kerb.length) return 0;
  // The posts stand on the kerb: the timber stacks over its footprint, as high as they go (the roof cells are tiles).
  const k = kerb[0], reach = Math.ceil(k.radius);
  ringStacks(b, { x0: Math.floor(k.cx) - reach, x1: Math.floor(k.cx) + reach, z0: Math.floor(k.cz) - reach, z1: Math.floor(k.cz) + reach, y0: y + 1, y1: y + 8 }, {
    ids: [TIMBER], group: 'well', courses, tol,
  });
  return 1;
}
