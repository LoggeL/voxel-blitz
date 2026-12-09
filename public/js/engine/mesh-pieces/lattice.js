// Lattice rule of the mesh pieces (public/js/engine/mesh-pieces/, plan _meta/bldg-study/plan.md D2/D3, package R3):
// thin steelwork drawn from the same parts list that shared/world/lattice-parts.js carves into the collision twin.
//
//   drawParts(b, parts, { report })   draw a parts list into the builder `b`; returns how many parts it drew
//   drawPartsSteps(b, parts, options)  the same as a generator (yields between parts, for the sliced async build)
//
// The picture is the exact union of the parts' bars and tubes (the snapped numbers of normalizeParts), CLIPPED TO THE
// CELLS THAT HOLD THE TWIN (twinCells): a cell is covered only while its shape lies inside the parts (or the parts fill
// it whole). So a protected cell the pass refused (Iron Bridge bottom chord), a cell changed by something else, or a
// part running through air shows no steel that bullets would not meet:
//   - every face is cut at the cell planes and kept only in accepted cells (one owner cell per triangle, plan D4);
//   - where a part leaves an accepted cell into AIR, the cut is closed by its cross-section (a cap), so the member's
//     end is solid, as the twin is; toward a solid cell nothing is drawn (the block's own face closes it);
//   - faces inside another part are removed (the union's surface only; coplanar overlaps go to the earlier part), so
//     a joint has no buried faces that would z-fight or count as picture far inside the collision.
// 'revolve' parts are the twin's here but drawn by revolve.js; they still count for which cells are accepted.
// Normals: flat on bars and caps, smooth around tubes. UVs: box-mapped inside the owner cell, like a cube face of the
// same material (so steel reads as the same METAL / RUST pixels as the cubes around it). No tile courses: the same
// picture on every tier.

import { isSolidBlock } from '../../../../shared/world/blocks.js';
import { twinCells } from '../../../../shared/world/lattice-parts.js';
import { Mesh } from './geometry.js';

/** Coplanar faces of two parts go to the earlier one: earlier parts' volumes are taken this much larger. */
const PRIORITY = 1e-4;
/** A polygon thinner than this (twice its area over its perimeter) is a sliver of a cut: not drawn. */
const SLIVER = 2e-4;
/** Smallest polygon area kept (m^2). */
const MIN_AREA = 1e-7;
/** How far a polygon lying on a cell plane is moved into its owner cell, so Builder.flush finds that owner. */
const NUDGE = 2e-5;
const DIRS = Object.freeze([[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]);

// ---------------------------------------------------------------- vectors and polygons

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const cellKey = (x, y, z) => x + 4096 * (z + 4096 * y);

const NO_POINTS = Object.freeze([]);

/** Keep the part of a convex polygon where d(p) <= 0 (Sutherland-Hodgman); the polygon itself when all of it is in. */
function clipBy(points, d) {
  let inside = 0;
  const ds = new Array(points.length);
  for (let i = 0; i < points.length; i++) {
    const v = d(points[i]);
    ds[i] = Math.abs(v) < 1e-7 ? 0 : v;                            // on the plane: no near-duplicate crossing point
    if (ds[i] <= 0) inside++;
  }
  if (inside === points.length) return points;
  if (!inside) return NO_POINTS;
  const out = [];
  for (let i = 0; i < points.length; i++) {
    const j = (i + 1) % points.length, dp = ds[i], dq = ds[j];
    if (dp <= 0) out.push(points[i]);
    if ((dp < 0 && dq > 0) || (dp > 0 && dq < 0)) out.push(lerp(points[i], points[j], dp / (dp - dq)));
  }
  return out;
}
/** Keep dot(n, p) <= k. */
const clip = (points, n, k) => clipBy(points, (p) => n[0] * p[0] + n[1] * p[1] + n[2] * p[2] - k);
/** The part of a polygon inside the cell (x, y, z). */
function clipCell(points, x, y, z) {
  let pts = points;
  const base = [x, y, z];
  for (let axis = 0; axis < 3 && pts.length >= 3; axis++) {
    const lo = base[axis], hi = lo + 1;
    pts = clipBy(pts, (p) => lo - p[axis]);
    if (pts.length >= 3) pts = clipBy(pts, (p) => p[axis] - hi);
  }
  return pts;
}

/** Twice the area vector (Newell). */
function areaVector(points) {
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i], q = points[(i + 1) % points.length];
    x += (p[1] - q[1]) * (p[2] + q[2]); y += (p[2] - q[2]) * (p[0] + q[0]); z += (p[0] - q[0]) * (p[1] + q[1]);
  }
  return [x, y, z];
}
const area = (points) => (points.length < 3 ? 0 : Math.hypot(...areaVector(points)) / 2);

function polyBox(points) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of points) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p[i]); hi[i] = Math.max(hi[i], p[i]); }
  return { lo, hi };
}
const overlaps = (a, b) => a.lo[0] <= b.hi[0] && b.lo[0] <= a.hi[0] && a.lo[1] <= b.hi[1] && b.lo[1] <= a.hi[1]
  && a.lo[2] <= b.hi[2] && b.lo[2] <= a.hi[2];

/** A polygon minus a convex solid (planes grown by `grow`): convex pieces outside it. */
function subtract(points, solid, grow) {
  // Wholly outside one bounding plane: nothing to take away (the common case, and no allocation).
  for (const { n, k } of solid.planes) {
    let outside = true;
    for (const p of points) if (n[0] * p[0] + n[1] * p[1] + n[2] * p[2] < k + grow + 1e-12) { outside = false; break; }
    if (outside) return [points];
  }
  const pieces = [];
  let rest = points;
  for (const { n, k } of solid.planes) {
    const outside = clip(rest, mul(n, -1), -(k + grow));
    if (area(outside) > MIN_AREA) pieces.push(outside);
    rest = clip(rest, n, k + grow);
    if (area(rest) <= MIN_AREA) return pieces;
  }
  return pieces;                                   // `rest` lies inside the solid: dropped
}

// ---------------------------------------------------------------- solids of the primitives

/** A bar or tube as a convex solid: bounding planes (outward), faces (convex polygons with an outward normal), box. */
function solidOf(prim, index) {
  const { a, b } = prim;
  const { d, s, u } = prim;
  // Cross-section corners [cs, cu] counter-clockwise in (s, u) (a tube's come with it) and the outward normal of each edge.
  const corners = prim.type === 'bar' ? [[-prim.hw, -prim.hh], [prim.hw, -prim.hh], [prim.hw, prim.hh], [-prim.hw, prim.hh]] : prim.corners;
  const at = (p, [cs, cu]) => add(p, add(mul(s, cs), mul(u, cu)));
  const planes = [], faces = [];
  const sideNormals = corners.map((c, i) => {
    const e = sub([...corners[(i + 1) % corners.length], 0], [...c, 0]);
    return norm(add(mul(s, e[1]), mul(u, -e[0])));
  });
  sideNormals.forEach((n, i) => planes.push({ n, k: dot(n, at(a, corners[i])) }));
  planes.push({ n: mul(d, -1), k: -dot(d, a) }, { n: d, k: dot(d, b) });
  // Side faces whole: the cell planes cut them below (a cut across the axis would only add triangles).
  corners.forEach((c, i) => {
    const c2 = corners[(i + 1) % corners.length];
    faces.push({ points: [at(a, c), at(a, c2), at(b, c2), at(b, c)], n: sideNormals[i], smooth: prim.type === 'tube' });
  });
  if (prim.caps !== false) {
    faces.push({ points: corners.map((c) => at(a, c)).reverse(), n: mul(d, -1), smooth: false });
    faces.push({ points: corners.map((c) => at(b, c)), n: d, smooth: false });
  }
  const box = polyBox([...corners.map((c) => at(a, c)), ...corners.map((c) => at(b, c))]);
  return { index, prim, a, d, planes, faces, box };
}

// ---------------------------------------------------------------- emission

/** Box-mapped uv inside the owner cell, by the polygon's dominant axis (like a cube face of the material). */
function uvOf(p, n, cx, cy, cz) {
  const ax = Math.abs(n[0]), ay = Math.abs(n[1]), az = Math.abs(n[2]);
  const c = (v) => Math.max(0, Math.min(1, v));
  if (ay >= ax && ay >= az) return [c(p[0] - cx), c(p[2] - cz)];
  if (ax >= az) return [c(p[2] - cz), c(p[1] - cy)];
  return [c(p[0] - cx), c(p[1] - cy)];
}

/** Move a polygon that lies on a plane of its owner cell a hair into that cell (Builder.flush owns by centroid). */
function nudged(points, cell) {
  const base = [cell.x, cell.y, cell.z];
  let out = points;
  for (let axis = 0; axis < 3; axis++) {
    for (const [plane, step] of [[base[axis], NUDGE], [base[axis] + 1, -NUDGE]]) {
      if (out.every((p) => Math.abs(p[axis] - plane) < 1e-9)) {
        out = out.map((p) => { const q = [...p]; q[axis] += step; return q; });
      }
    }
  }
  return out;
}

/** A polygon without repeated corners and without corners on a straight run (each would only add a sliver). */
function simplified(points) {
  let pts = points.filter((p, i) => {
    const q = points[(i + 1) % points.length];
    return Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) + Math.abs(p[2] - q[2]) > 1e-5;
  });
  for (let changed = true; changed && pts.length > 3;) {
    changed = false;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i + pts.length - 1) % pts.length], p = pts[i], c = pts[(i + 1) % pts.length];
      const e1 = sub(p, a), e2 = sub(c, p), x = cross(e1, e2);
      if (Math.hypot(x[0], x[1], x[2]) <= 1e-9 * (Math.hypot(...e1) * Math.hypot(...e2) + 1e-12) && dot(e1, e2) > 0) {
        pts = pts.filter((_, j) => j !== i);
        changed = true;
        break;
      }
    }
  }
  return pts;
}

function emitPolygon(mesh, points, n, cell, solid) {
  const kept = simplified(points);
  if (kept.length < 3) return 0;
  let perimeter = 0;
  for (let i = 0; i < kept.length; i++) perimeter += Math.hypot(...sub(kept[(i + 1) % kept.length], kept[i]));
  if (2 * area(kept) / perimeter < SLIVER) return 0;
  const pts = nudged(kept, cell);
  const normal = (p) => {
    if (!solid?.prim || solid.prim.type !== 'tube' || !n.smooth) return n.flat;
    const v = sub(p, solid.a), r = sub(v, mul(solid.d, dot(v, solid.d)));
    return norm(r);
  };
  const ids = pts.map((p) => {
    const [uu, vv] = uvOf(p, n.flat, cell.x, cell.y, cell.z);
    return mesh.vert(p, normal(p), uu, vv);
  });
  const facing = dot(areaVector(pts), n.flat) >= 0;
  for (let i = 1; i + 1 < ids.length; i++) {
    if (facing) mesh.tri(ids[0], ids[i], ids[i + 1]);
    else mesh.tri(ids[0], ids[i + 1], ids[i]);
  }
  return ids.length - 2;
}

// ---------------------------------------------------------------- drawing

/**
 * Draw a parts list (or nested lists that share cells) into the builder `b` (mesh-pieces/index.js Builder: world,
 * cover, flush, group). The deviation group is the part's `group`, else `b.group`. Returns how many parts it drew
 * (revolve parts are left to revolve.js); `options.report` (an object) receives { parts, primitives, cells, accepted,
 * states, covered, polygons, caps, tris, ms }
 * (ms: time per phase, without the time spent outside between yields).
 */
export function drawParts(b, parts, options = {}) {
  return drain(drawPartsSteps(b, parts, options));
}

/** Run a generator to its end; returns its return value. */
function drain(iterator) {
  let r = iterator.next();
  while (!r.done) r = iterator.next();
  return r.value;
}

/**
 * drawParts as a generator that yields every `every` parts' worth of work (default 16), so a site module's
 * generator `addPieces` can `yield* drawPartsSteps(b, parts)` and the async builder slices a big lattice
 * (index.js buildMeshPiecesAsync). Same result as drawParts.
 */
export function* drawPartsSteps(b, parts, { report = null, every = 16 } = {}) {
  const ms = { twin: 0, faces: 0, caps: 0, flush: 0 };
  let clock = performance.now();
  const lap = (phase) => { const now = performance.now(); ms[phase] += now - clock; clock = now; };
  const plan = twinCells(b.world, parts);
  const list = plan.parts;
  const solids = [];
  plan.prims.forEach((prim) => { if (prim.type === 'bar' || prim.type === 'tube') solids.push(solidOf(prim, solids.length)); });
  // Which solids may touch a cell.
  const near = new Map();
  for (const solid of solids) {
    const { lo, hi } = solid.box;
    for (let y = Math.floor(lo[1] - 1e-6); y <= Math.floor(hi[1] + 1e-6); y++) {
      for (let z = Math.floor(lo[2] - 1e-6); z <= Math.floor(hi[2] + 1e-6); z++) {
        for (let x = Math.floor(lo[0] - 1e-6); x <= Math.floor(hi[0] + 1e-6); x++) {
          const key = cellKey(x, y, z);
          const at = near.get(key);
          if (at) at.push(solid); else near.set(key, [solid]);
        }
      }
    }
  }
  const accepted = new Map();
  const states = {};
  for (const [key, cell] of plan.cells) {
    states[cell.state] = (states[cell.state] ?? 0) + 1;
    if (cell.accepted) accepted.set(key, cell);
  }

  const meshes = new Map();                                     // group|mat|tone -> { mesh, group, mat, tone }
  const cellGroup = new Map();                                  // key -> group of the first polygon in the cell
  let polygons = 0, caps = 0, tris = 0;
  const groupOf = (solid) => solid.prim.group || b.group;
  const meshOf = (solid) => {
    const group = groupOf(solid), key = `${group}|${solid.prim.mat}|${solid.prim.tone}`;
    let entry = meshes.get(key);
    if (!entry) meshes.set(key, entry = { mesh: new Mesh(), group, mat: solid.prim.mat, tone: solid.prim.tone });
    return entry.mesh;
  };
  /** The union's surface: pieces of `points` (from `solid`) outside every other solid near the cell. */
  const visible = (points, solid, cellKeyValue, { earlierOnly = false } = {}) => {
    let pieces = [points];
    const box = polyBox(points);
    for (const other of near.get(cellKeyValue) ?? []) {
      if (other === solid || (earlierOnly && other.index > solid.index) || !overlaps(box, other.box)) continue;
      const grow = other.index < solid.index ? PRIORITY : -PRIORITY;
      pieces = pieces.flatMap((p) => subtract(p, other, grow));
      if (!pieces.length) break;
    }
    return pieces;
  };
  const put = (solid, cell, key, points, n) => {
    const added = emitPolygon(meshOf(solid), points, n, cell, solid);
    if (!added) return 0;
    if (!cellGroup.has(key)) cellGroup.set(key, groupOf(solid));
    tris += added;
    polygons++;
    return added;
  };

  lap('twin');
  yield;
  clock = performance.now();
  // Faces of every solid, cut into cells, kept in accepted cells, minus the other solids.
  for (const solid of solids) {
    if (solid.index && solid.index % every === 0) { lap('faces'); yield; clock = performance.now(); }
    for (const face of solid.faces) {
      // A face on a cell plane is looked for on both sides of it (the owner test below picks one).
      const { lo, hi } = polyBox(face.points);
      for (let y = Math.floor(lo[1] - 1e-7); y <= Math.floor(hi[1] + 1e-7); y++) {
        for (let z = Math.floor(lo[2] - 1e-7); z <= Math.floor(hi[2] + 1e-7); z++) {
          for (let x = Math.floor(lo[0] - 1e-7); x <= Math.floor(hi[0] + 1e-7); x++) {
            const key = cellKey(x, y, z), cell = accepted.get(key);
            if (!cell) continue;
            const pts = clipCell(face.points, x, y, z);
            if (area(pts) <= MIN_AREA) continue;
            // A face on a cell plane belongs to the cell behind it (inside the part).
            const c = mul(pts.reduce((sum, p) => add(sum, p), [0, 0, 0]), 1 / pts.length);
            const inner = sub(c, mul(face.n, 1e-4));
            if (Math.floor(inner[0]) !== x || Math.floor(inner[1]) !== y || Math.floor(inner[2]) !== z) continue;
            for (const piece of visible(pts, solid, key)) put(solid, cell, key, piece, { flat: face.n, smooth: face.smooth });
          }
        }
      }
    }
  }

  // Caps: where a part leaves an accepted cell into air, its cross-section closes the cut.
  lap('faces');
  let visited = 0;
  for (const [key, cell] of accepted) {
    if (++visited % (every * 8) === 0) { lap('caps'); yield; clock = performance.now(); }
    const { x, y, z } = cell;
    for (const dir of DIRS) {
      const nx = x + dir[0], ny = y + dir[1], nz = z + dir[2];
      if (isSolidBlock(b.world.getBlock(nx, ny, nz))) continue;
      const axis = dir[0] ? 0 : dir[1] ? 1 : 2, plane = [x, y, z][axis] + (dir[axis] > 0 ? 1 : 0);
      const corner = (u, v) => {
        const p = [x, y, z];
        p[axis] = plane;
        const others = [0, 1, 2].filter((i) => i !== axis);
        p[others[0]] += u; p[others[1]] += v;
        return p;
      };
      const square = [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)];
      for (const solid of near.get(key) ?? []) {
        // Only a part that crosses the plane inside this face square is cut there.
        const { lo, hi } = solid.box;
        if (!(lo[axis] < plane - 1e-9 && hi[axis] > plane + 1e-9)) continue;
        if ([0, 1, 2].some((i) => i !== axis && (hi[i] <= [x, y, z][i] || lo[i] >= [x, y, z][i] + 1))) continue;
        // A part that only reaches the plane from one side (its end or side lies on it) is not cut there.
        if (solid.planes.some(({ n, k }) => Math.abs(dot(n, dir)) > 1 - 1e-9 && Math.abs(plane * n[axis] - k) < 1e-9)) continue;
        let pts = square;
        for (const { n, k } of solid.planes) { pts = clip(pts, n, k); if (pts.length < 3) break; }
        if (area(pts) <= MIN_AREA) continue;
        for (const piece of visible(pts, solid, key, { earlierOnly: true })) {
          if (put(solid, cell, key, piece, { flat: dir, smooth: false })) caps++;
        }
      }
    }
  }

  lap('caps');
  // Cover the cells that got a polygon, then hand the meshes over (one per group, material and tone).
  const keep = b.group;
  for (const [key, group] of cellGroup) {
    const cell = accepted.get(key);
    b.group = group;
    b.cover(cell.x, cell.y, cell.z, { all: true });
  }
  for (const { mesh, group, mat, tone } of meshes.values()) {
    b.group = group;
    b.flush(mesh, mat, tone);
  }
  b.group = keep;
  lap('flush');
  if (report) {
    Object.assign(report, {
      parts: list.length, primitives: plan.prims.length, cells: plan.cells.size, accepted: accepted.size, states,
      covered: cellGroup.size, polygons, caps, tris, ms,
    });
  }
  return list.filter((part) => part.kind !== 'revolve').length;
}
