// Picture vs collision deviation of the mesh pieces (plan docs: _meta/bldg-study/plan.md, gate G1).
//   node tools/mesh-pieces-deviation.mjs <frontier|redrock|all> [--site id] [--group id] [--tier full|planes]
//        [--by class|instance] [--lane] [--cap 2] [--only a,b] [--root dir] [--json] [--out file.json]
//
// Collision = the 0.25 m sub-voxel lattice of the world (plain cells are whole, shaped cells use their shape).
//   A (mesh -> collision): sample points on every piece triangle; distance to the collision surface (the nearest
//     sub-voxel of the opposite state).
//   B (collision -> mesh): centres of the exposed sub-voxel faces the piece REPLACES (skip masks and materials of the
//     piece, as chunks.js emitShapedCell hides them: inner faces by `faces | inner`, faces on the cell boundary by
//     `faces` only); distance to the nearest piece triangle.
// Both are reported per GROUP and per direction, never pooled, and uncapped up to the search cap (default 2 m;
// the share that reaches the cap is reported). The lane's capped view (0.5 m) is kept next to it (`lane05`), so the
// study's numbers can be reproduced. Sampling is deterministic: the lane's two points per triangle plus a 0.25 m
// grid on triangles with an edge over 0.5 m ("dense", the default); the nearest-triangle search is exact (a triangle
// is found from every bucket it touches). `--lane` switches to the study's own sampling and search, which reproduces
// its numbers within 0.001 (the study's search missed large triangles: the spire's B direction reads up to 0.03 too high;
// it also counted boundary faces hidden by an `inner` bit alone, which the mesher still draws).
//
// Gate G1 (thresholds in GATES, checked by tools/mesh-pieces-deviation-test.mjs):
//   A: mean <= 0.125 m and p95 <= 0.25 m.
//   B: holes (no triangle within 0.125 m) <= 0.5 % of the replaced faces, and none beyond 0.25 m.
// A group is the piece class ("roof", "arch": the part of `cell.group` before '@'); `--by instance` gates every
// instance ("roof@230,552") on its own. `--site village` builds only that site's piece module
// (mesh-pieces/sites/<map>-village.js); in a tree without site modules (the study lane) it keeps the pieces whose cell
// lies in the site's shape BOX (the smallest box wins, so the map-wide "places" box only gets what no other site claims).
//
// The tool measures any worktree: `--root` points at its tree (default: the one the tool is in). A tree without
// public/js/engine/mesh-pieces/index.js is the study lane (old API, `only` list).
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

/** Sub-voxels per metre. */
export const Q = 4;
/** Gate G1 (plan section 5). Never loosen a gate to fit a piece: retune the twin or drop the group. */
export const GATES = Object.freeze({
  A: Object.freeze({ mean: 0.125, p95: 0.25 }),
  B: Object.freeze({ hole: 0.125, holeShare: 0.005, beyond: 0.25 }),
});
/** Search cap of the distances (m); a sample that reaches it counts as "capped". */
export const SEARCH_CAP = 2;
/** The study's cap, kept as a second view so the lane's numbers can be compared. */
export const LANE_CAP = 0.5;

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = resolve(HERE, '..');
const MAPS = Object.freeze(['frontier', 'redrock']);

// ---------------------------------------------------------------- collision lattice

const EMPTY = new Uint16Array(64);

/** Collision as the 0.25 m lattice: one Uint16Array(64) of materials per 1 m cell, built on demand. */
export class CollisionLattice {
  constructor(world, air = 0) {
    this.world = world; this.air = air;
    this.dim = world.dimensions;
    this.cache = new Map();
    this.lastKey = -1; this.lastData = EMPTY;
  }
  cell(cx, cy, cz) {
    const { sx, sy, sz } = this.dim;
    if (cx < 0 || cy < 0 || cz < 0 || cx >= sx || cy >= sy || cz >= sz) return EMPTY;
    const key = cx + sx * (cz + sz * cy);
    if (key === this.lastKey) return this.lastData;
    let data = this.cache.get(key);
    if (!data) {
      const id = this.world.getBlock(cx, cy, cz);
      if (id === this.air) data = EMPTY;
      else {
        const shape = this.world.shapeAt?.(cx, cy, cz);
        if (!shape) data = new Uint16Array(64).fill(id);
        else {
          data = new Uint16Array(64);
          const r = shape.res, c = shape.cells;
          for (let z = 0; z < Q; z++) for (let y = 0; y < Q; y++) for (let x = 0; x < Q; x++) {
            let m = 0;
            if (r <= Q) m = c[((x * r / Q) | 0) + r * (((y * r / Q) | 0) + r * ((z * r / Q) | 0))];
            else {                                    // finer shapes: the lattice sub-voxel is solid when any part is
              const k = r / Q;
              for (let dz = 0; dz < k && !m; dz++) for (let dy = 0; dy < k && !m; dy++) for (let dx = 0; dx < k; dx++) {
                const v = c[x * k + dx + r * (y * k + dy + r * (z * k + dz))];
                if (v) { m = v; break; }
              }
            }
            data[x + Q * (y + Q * z)] = m;
          }
        }
      }
      this.cache.set(key, data);
    }
    this.lastKey = key; this.lastData = data;
    return data;
  }
  /** Material of a sub-voxel (0 = empty). */
  material(gx, gy, gz) {
    return this.cell(gx >> 2, gy >> 2, gz >> 2)[(gx & 3) + Q * ((gy & 3) + Q * (gz & 3))];
  }
  solid(gx, gy, gz) { return this.material(gx, gy, gz) !== 0; }
  /** Distance from a point to the nearest sub-voxel of the opposite state (the collision surface), up to `cap`. */
  surfaceDistance(px, py, pz, cap) {
    const fx = px * Q, fy = py * Q, fz = pz * Q;
    const gx = Math.floor(fx), gy = Math.floor(fy), gz = Math.floor(fz);
    const state = this.solid(gx, gy, gz);
    // Distance from the point to the faces of its own sub-voxel: nothing beyond shell k is nearer than k/Q + margin.
    const margin = Math.min(fx - gx, gx + 1 - fx, fy - gy, gy + 1 - fy, fz - gz, gz + 1 - fz) / Q;
    let best = cap;
    const kmax = Math.ceil(cap * Q) + 1;
    for (let k = 1; k <= kmax; k++) {
      for (let dz = -k; dz <= k; dz++) {
        const zEdge = dz === -k || dz === k;
        for (let dy = -k; dy <= k; dy++) {
          const edge = zEdge || dy === -k || dy === k;
          for (let dx = -k; dx <= k; dx += edge ? 1 : 2 * k) {
            const x = gx + dx, y = gy + dy, z = gz + dz;
            if (this.solid(x, y, z) === state) continue;
            const ex = Math.max(x / Q - px, 0, px - (x + 1) / Q);
            const ey = Math.max(y / Q - py, 0, py - (y + 1) / Q);
            const ez = Math.max(z / Q - pz, 0, pz - (z + 1) / Q);
            const d = Math.hypot(ex, ey, ez);
            if (d < best) best = d;
          }
        }
      }
      if (best <= k / Q + margin) break;
    }
    return best;
  }
}

// ---------------------------------------------------------------- triangle index

/** Squared distance from a point to a triangle (Ericson, closest point on a triangle); `t` = 9 floats at offset o. */
function triangleDistSq(px, py, pz, t, o) {
  const ax = t[o], ay = t[o + 1], az = t[o + 2];
  const abx = t[o + 3] - ax, aby = t[o + 4] - ay, abz = t[o + 5] - az;
  const acx = t[o + 6] - ax, acy = t[o + 7] - ay, acz = t[o + 8] - az;
  const apx = px - ax, apy = py - ay, apz = pz - az;
  const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
  let qx, qy, qz;
  if (d1 <= 0 && d2 <= 0) { qx = ax; qy = ay; qz = az; }
  else {
    const bpx = px - t[o + 3], bpy = py - t[o + 4], bpz = pz - t[o + 5];
    const d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
    if (d3 >= 0 && d4 <= d3) { qx = t[o + 3]; qy = t[o + 4]; qz = t[o + 5]; }
    else {
      const vc = d1 * d4 - d3 * d2;
      if (vc <= 0 && d1 >= 0 && d3 <= 0) { const s = d1 / (d1 - d3); qx = ax + abx * s; qy = ay + aby * s; qz = az + abz * s; }
      else {
        const cpx = px - t[o + 6], cpy = py - t[o + 7], cpz = pz - t[o + 8];
        const d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
        if (d6 >= 0 && d5 <= d6) { qx = t[o + 6]; qy = t[o + 7]; qz = t[o + 8]; }
        else {
          const vb = d5 * d2 - d1 * d6;
          if (vb <= 0 && d2 >= 0 && d6 <= 0) { const s = d2 / (d2 - d6); qx = ax + acx * s; qy = ay + acy * s; qz = az + acz * s; }
          else {
            const va = d3 * d6 - d5 * d4;
            if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
              const s = (d4 - d3) / ((d4 - d3) + (d5 - d6));
              qx = t[o + 3] + (t[o + 6] - t[o + 3]) * s; qy = t[o + 4] + (t[o + 7] - t[o + 4]) * s; qz = t[o + 5] + (t[o + 8] - t[o + 5]) * s;
            } else {
              const den = 1 / (va + vb + vc), v = vb * den, w = vc * den;
              qx = ax + abx * v + acx * w; qy = ay + aby * v + acy * w; qz = az + abz * v + acz * w;
            }
          }
        }
      }
    }
  }
  const dx = px - qx, dy = py - qy, dz = pz - qz;
  return dx * dx + dy * dy + dz * dz;
}

const bucketKey = (bx, by, bz) => ((bx + 64) * 4096 + (bz + 64)) * 4096 + (by + 64);

/**
 * Triangles in 1 m buckets. A triangle sits in every bucket its box touches, so a large one is never missed.
 * `laneSearch` reproduces the study's index instead (a triangle only in the bucket of its centroid, a query looks at
 * the 27 buckets around the point): it overestimates the distance to large triangles, kept to reproduce its numbers.
 */
export class TriangleIndex {
  constructor(tris, count, laneSearch = false) {
    this.tris = tris; this.count = count; this.laneSearch = laneSearch;
    this.buckets = new Map();
    for (let t = 0; t < count; t++) {
      const o = t * 9;
      if (laneSearch) {
        const k = bucketKey(Math.floor((tris[o] + tris[o + 3] + tris[o + 6]) / 3), Math.floor((tris[o + 1] + tris[o + 4] + tris[o + 7]) / 3), Math.floor((tris[o + 2] + tris[o + 5] + tris[o + 8]) / 3));
        const list = this.buckets.get(k);
        if (list) list.push(t); else this.buckets.set(k, [t]);
        continue;
      }
      const x0 = Math.floor(Math.min(tris[o], tris[o + 3], tris[o + 6])), x1 = Math.floor(Math.max(tris[o], tris[o + 3], tris[o + 6]));
      const y0 = Math.floor(Math.min(tris[o + 1], tris[o + 4], tris[o + 7])), y1 = Math.floor(Math.max(tris[o + 1], tris[o + 4], tris[o + 7]));
      const z0 = Math.floor(Math.min(tris[o + 2], tris[o + 5], tris[o + 8])), z1 = Math.floor(Math.max(tris[o + 2], tris[o + 5], tris[o + 8]));
      for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const k = bucketKey(x, y, z);
        const list = this.buckets.get(k);
        if (list) list.push(t); else this.buckets.set(k, [t]);
      }
    }
  }
  /** Distance to the nearest triangle, up to `cap` (m). */
  nearest(px, py, pz, cap) {
    const bx = Math.floor(px), by = Math.floor(py), bz = Math.floor(pz);
    const margin = Math.min(px - bx, bx + 1 - px, py - by, by + 1 - py, pz - bz, bz + 1 - pz);
    let best = cap * cap;
    const rmax = this.laneSearch ? 1 : Math.ceil(cap);
    const { tris, buckets } = this;
    for (let r = 0; r <= rmax; r++) {
      for (let dz = -r; dz <= r; dz++) {
        const zEdge = dz === -r || dz === r;
        for (let dy = -r; dy <= r; dy++) {
          const edge = zEdge || dy === -r || dy === r;
          for (let dx = -r; dx <= r; dx += edge || r === 0 ? 1 : 2 * r) {
            const list = buckets.get(bucketKey(bx + dx, by + dy, bz + dz));
            if (!list) continue;
            for (let j = 0; j < list.length; j++) {
              const d = triangleDistSq(px, py, pz, tris, list[j] * 9);
              if (d < best) best = d;
            }
          }
        }
      }
      const reach = r + margin;                   // nothing outside ring r is nearer than this
      if (!this.laneSearch && best <= reach * reach) break;
    }
    return Math.sqrt(best);
  }
}

// ---------------------------------------------------------------- statistics

/** n, mean, p95 (the lane's index: floor(0.95 n)), max and the share at or beyond `cap`. */
export function stat(values, cap = SEARCH_CAP) {
  const n = values.length;
  if (!n) return null;
  const s = Float64Array.from(values).sort();
  let sum = 0, capped = 0;
  for (const v of s) { sum += v; if (v >= cap - 1e-9) capped++; }
  return { n, mean: sum / n, p95: s[Math.min(n - 1, Math.floor(n * 0.95))], max: s[n - 1], capped: capped / n };
}
const cappedView = (values, cap) => stat(values.map((v) => Math.min(v, cap)), cap);

const HOLE_CURVE = [0.125, 0.15, 0.175, 0.2, 0.25];

/** The B-direction row: the stats plus the hole share (no triangle within `GATES.B.hole`) and the count beyond `GATES.B.beyond`. */
function bStat(values, cap) {
  const s = stat(values, cap);
  if (!s) return null;
  let holes = 0, beyond = 0;
  const curve = HOLE_CURVE.map(() => 0);
  for (const v of values) {
    if (v > GATES.B.hole + 1e-9) holes++;
    if (v > GATES.B.beyond + 1e-9) beyond++;
    HOLE_CURVE.forEach((h, k) => { if (v > h + 1e-9) curve[k]++; });
  }
  // holeCurve: the share of faces farther than each distance, for the record (the gate is GATES.B.hole).
  return { ...s, holes, holeShare: holes / s.n, beyond, beyondShare: beyond / s.n, holeCurve: Object.fromEntries(HOLE_CURVE.map((h, k) => [h, curve[k] / s.n])) };
}

/** Gate G1 for one group: the list of violated rows (empty = pass). */
export function violations(group) {
  const out = [];
  const { A, B } = group;
  if (!A && !B) return ['no samples'];
  if (A) {
    if (A.mean > GATES.A.mean) out.push(`A mean ${A.mean.toFixed(3)} > ${GATES.A.mean}`);
    if (A.p95 > GATES.A.p95) out.push(`A p95 ${A.p95.toFixed(3)} > ${GATES.A.p95}`);
  }
  if (B) {
    if (B.holeShare > GATES.B.holeShare) out.push(`B holes ${(B.holeShare * 100).toFixed(2)} % > ${GATES.B.holeShare * 100} % (no triangle within ${GATES.B.hole} m)`);
    if (B.max > GATES.B.beyond) out.push(`B max ${B.max.toFixed(3)} > ${GATES.B.beyond} (${B.beyond} faces beyond)`);
  }
  return out;
}

/** Judge a measurement: `{ pass, failed: [group names], groups: { name: [violations] } }`. */
export function judge(result, by = 'class') {
  const table = by === 'instance' ? result.instances : result.groups;
  const groups = {}, failed = [];
  for (const [name, g] of Object.entries(table)) {
    groups[name] = violations(g);
    if (groups[name].length) failed.push(name);
  }
  return { pass: failed.length === 0, failed, groups };
}

// ---------------------------------------------------------------- measuring

/** The triangles of cells as 9 floats each (and the index of the cell that owns each one). */
export function collectTriangles(cells, stride = 10) {
  let count = 0;
  for (const c of cells) count += c.i.length / 3;
  const tris = new Float64Array(count * 9), owner = new Int32Array(count);
  let t = 0;
  cells.forEach((c, ci) => {
    for (let j = 0; j < c.i.length; j += 3, t++) {
      for (let k = 0; k < 3; k++) {
        const o = c.i[j + k] * stride;
        tris[t * 9 + k * 3] = c.v[o]; tris[t * 9 + k * 3 + 1] = c.v[o + 1]; tris[t * 9 + k * 3 + 2] = c.v[o + 2];
      }
      owner[t] = ci;
    }
  });
  return { tris, count, owner };
}

const classOf = (group) => (group || '(none)').split('@')[0];

/** Sample points of one triangle: the lane's two (centroid and the midpoint to vertex a), plus a grid on big ones when dense. */
function triangleSamples(t, o, dense, out) {
  const ax = t[o], ay = t[o + 1], az = t[o + 2], bx = t[o + 3], by = t[o + 4], bz = t[o + 5], cx = t[o + 6], cy = t[o + 7], cz = t[o + 8];
  const mx = (ax + bx + cx) / 3, my = (ay + by + cy) / 3, mz = (az + bz + cz) / 3;
  out.push(mx, my, mz, (ax + mx) / 2, (ay + my) / 2, (az + mz) / 2);
  if (!dense) return;
  const edge = Math.max(Math.hypot(bx - ax, by - ay, bz - az), Math.hypot(cx - bx, cy - by, cz - bz), Math.hypot(ax - cx, ay - cy, az - cz));
  if (edge <= 0.5) return;
  const n = Math.min(16, Math.ceil(edge / 0.25));
  const at = (u, v) => {
    const w = 1 - u - v;
    out.push(ax * w + bx * u + cx * v, ay * w + by * u + cy * v, az * w + bz * u + cz * v);
  };
  for (let i = 0; i < n; i++) for (let j = 0; j < n - i; j++) {
    at((i + 1 / 3) / n, (j + 1 / 3) / n);                                  // upright sub-triangles
    if (i + j <= n - 2) at((i + 2 / 3) / n, (j + 2 / 3) / n);               // inverted ones
  }
}

// Direction order of chunks.js: 0 +x, 1 -x, 2 +y, 3 -y, 4 +z, 5 -z.
const DIRS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

/**
 * Measure a piece store against the collision of `world`.
 * `store.cells` yields { x, y, z, v, i, group, skip } (v: vertices, `stride` floats each, position first; i: indices).
 * `keep(cell)` selects the cells to measure. Returns { tris, cells, groups, instances }.
 */
export function measureDeviation({ world, store, stride = 10, cap = SEARCH_CAP, sampling = 'dense', search = 'exact', air = 0, keep = null }) {
  const laneFaces = search === 'lane';                                    // the study counted boundary faces under an inner bit too
  if (!store?.cells || typeof store.cells.values !== 'function') throw new Error('the piece store has no .cells map');
  const lattice = new CollisionLattice(world, air);
  const cells = [...store.cells.values()].filter((c) => c.v && c.i && (!keep || keep(c)));

  const { tris, count: triCount, owner } = collectTriangles(cells, stride);
  const index = new TriangleIndex(tris, triCount, search === 'lane');

  const acc = new Map();                                    // instance name -> { A: [], B: [], cells: Set, tris }
  const slot = (name) => {
    let s = acc.get(name);
    if (!s) acc.set(name, s = { A: [], B: [], cells: new Set(), tris: 0 });
    return s;
  };
  const dense = sampling === 'dense';
  const points = [];
  for (let k = 0; k < triCount; k++) {
    const c = cells[owner[k]], s = slot(c.group || '(none)');
    s.tris++; s.cells.add(c);
    points.length = 0;
    triangleSamples(tris, k * 9, dense, points);
    for (let p = 0; p < points.length; p += 3) s.A.push(lattice.surfaceDistance(points[p], points[p + 1], points[p + 2], cap));
  }
  // B: the exposed sub-voxel faces the piece replaces (skip masks and materials of the piece).
  for (const c of cells) {
    const s = slot(c.group || '(none)');
    s.cells.add(c);
    const skip = c.skip ?? { all: true };
    const hidden = skip.all ? 63 : (skip.faces | skip.inner);          // faces hidden between the sub-voxels of the cell
    const hiddenOpen = skip.all ? 63 : (laneFaces ? hidden : skip.faces);   // faces on the cell boundary (chunks.js hideOpen)
    for (let iz = 0; iz < Q; iz++) for (let iy = 0; iy < Q; iy++) for (let ix = 0; ix < Q; ix++) {
      const gx = c.x * Q + ix, gy = c.y * Q + iy, gz = c.z * Q + iz;
      const m = lattice.material(gx, gy, gz);
      if (!m) continue;
      if (!skip.all && skip.mats && !skip.mats.has(m)) continue;
      for (let f = 0; f < 6; f++) {
        const d = DIRS[f];
        const boundary = ix + d[0] < 0 || ix + d[0] >= Q || iy + d[1] < 0 || iy + d[1] >= Q || iz + d[2] < 0 || iz + d[2] >= Q;
        if (!(((boundary ? hiddenOpen : hidden) >> f) & 1)) continue;
        if (lattice.solid(gx + d[0], gy + d[1], gz + d[2])) continue;
        if (skip.all && (gx + 2 * gy + 3 * gz) % 2) continue;       // plain cubes: every second sub-face is enough
        s.B.push(index.nearest((gx + 0.5 + d[0] * 0.5) / Q, (gy + 0.5 + d[1] * 0.5) / Q, (gz + 0.5 + d[2] * 0.5) / Q, cap));
      }
    }
  }

  const row = (A, B, cellSet, triTotal) => ({
    cells: cellSet.size, tris: triTotal,
    A: stat(A, cap), B: bStat(B, cap),
    lane05: { A: cappedView(A, LANE_CAP), B: cappedView(B, LANE_CAP), pooled: cappedView([...A, ...B], LANE_CAP) },
  });
  const instances = {}, byClass = new Map();
  for (const [name, s] of [...acc.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    instances[name] = row(s.A, s.B, s.cells, s.tris);
    const cls = classOf(name);
    let g = byClass.get(cls);
    if (!g) byClass.set(cls, g = { A: [], B: [], cells: new Set(), tris: 0, instances: 0 });
    for (const v of s.A) g.A.push(v);
    for (const v of s.B) g.B.push(v);
    for (const cell of s.cells) g.cells.add(cell);
    g.tris += s.tris; g.instances++;
  }
  const groups = {};
  for (const [cls, g] of byClass) {
    groups[cls] = { ...row(g.A, g.B, g.cells, g.tris), instances: g.instances };
    if (g.instances > 1) {                                  // the worst instances of a class, so a bad house does not hide
      groups[cls].worst = Object.entries(instances).filter(([n]) => classOf(n) === cls)
        .map(([name, r]) => ({ name, A: r.A && { n: r.A.n, mean: r.A.mean, p95: r.A.p95 }, B: r.B && { n: r.B.n, holeShare: r.B.holeShare, max: r.B.max }, failed: violations(r) }))
        .sort((a, b) => b.failed.length - a.failed.length || (b.B?.holeShare ?? 0) - (a.B?.holeShare ?? 0) || (b.A?.mean ?? 0) - (a.A?.mean ?? 0))
        .slice(0, 5);
    }
  }
  return { tris: triCount, cells: cells.length, groups, instances };
}

// ---------------------------------------------------------------- worlds, trees, sites

/** The pieces module and world builder of a tree (`root`), the study lane or the product layout. */
export async function loadTree(root = DEFAULT_ROOT) {
  const url = (p) => pathToFileURL(resolve(root, p)).href;
  const productEntry = resolve(root, 'public/js/engine/mesh-pieces/index.js');
  const legacy = !existsSync(productEntry);
  const [{ createMapState }, blocks, pieces] = await Promise.all([
    import(url('shared/worlddata.js')),
    import(url('shared/world/blocks.js')),
    import(url(legacy ? 'public/js/engine/mesh-pieces.js' : 'public/js/engine/mesh-pieces/index.js')),
  ]);
  return {
    root, legacy, air: blocks.AIR ?? 0, stride: typeof pieces.STRIDE === 'number' ? pieces.STRIDE : 10,
    createMapState,
    /** Site ids with a piece module (`<map>-<site>` of mesh-pieces/sites), or null in a tree without them. */
    siteModules: (map) => (pieces.SITE_MODULES?.[map] ? pieces.SITE_MODULES[map].map(([id]) => id) : null),
    build(world, map, { tier = 'full', only = null } = {}) {
      if (legacy) return pieces.buildMeshPieces(world, map, only);
      return pieces.buildMeshPieces(world, map, { tier, ...(only ? { only } : {}) });
    },
  };
}

/** Shape BOX of every site of a map (shared/world/<map>-sites/shapes/*.js), by site id. */
export async function siteBoxes(root, map) {
  const dir = resolve(root, `shared/world/${map}-sites/shapes`);
  const out = {};
  if (!existsSync(dir)) return out;
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.js')).sort()) {
    const mod = await import(pathToFileURL(resolve(dir, file)).href);
    if (mod.BOX) out[file.slice(0, -3)] = mod.BOX;
  }
  return out;
}

/** The site a cell belongs to: the smallest shape BOX that contains it (the map-wide "places" box claims the rest). */
export function siteOf(boxes, x, y, z) {
  let best = null, area = Infinity;
  for (const [id, b] of Object.entries(boxes)) {
    if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1 || y < b.y0 || y > b.y1) continue;
    const a = (b.x1 - b.x0 + 1) * (b.z1 - b.z0 + 1);
    if (a < area) { area = a; best = id; }
  }
  return best;
}

function noSite(map, site, known) {
  const error = new Error(`${map} has no site '${site}' (sites: ${known.join(', ') || 'none'})`);
  error.code = 'NO_SITE';
  return error;
}

/**
 * Build the pieces of one map and measure them. `site` (e.g. "village") builds only that site's piece module
 * (mesh-pieces/sites/<map>-<site>.js); a tree without site modules (the study lane) keeps the cells inside the site's
 * shape BOX instead. `group` keeps one class ("roof") or one instance ("roof@230,552").
 */
export async function measureMap(tree, map, { site = null, group = null, tier = 'full', only = null, cap = SEARCH_CAP, sampling = 'dense', search = 'exact' } = {}) {
  const t0 = performance.now();
  const world = tree.createMapState(map);
  const t1 = performance.now();
  let boxes = null, build = only;
  if (site) {
    const modules = tree.siteModules(map);
    if (only) throw new Error('use --site or --only, not both');
    if (modules) {
      if (!modules.includes(`${map}-${site}`)) throw noSite(map, site, modules.map((m) => m.slice(map.length + 1)));
      build = [`${map}-${site}`];
    } else {
      boxes = await siteBoxes(tree.root, map);
      if (!boxes[site]) throw noSite(map, site, Object.keys(boxes));
    }
  }
  const store = tree.build(world, map, { tier, only: build });
  const t2 = performance.now();
  const keep = (c) => (!boxes || siteOf(boxes, c.x, c.y, c.z) === site)
    && (!group || c.group === group || classOf(c.group) === group);
  const result = measureDeviation({ world, store, stride: tree.stride, cap, sampling, search, air: tree.air, keep });
  const t3 = performance.now();
  return {
    map, tier, sampling, search, cap, site, group,
    pieces: { cells: store.cells?.size ?? 0, tris: store.stats?.tris ?? null, buildMs: +(t2 - t1).toFixed(1) },
    ...result,
    timing: { worldMs: +(t1 - t0).toFixed(0), measureMs: +(t3 - t2).toFixed(0) },
  };
}

/**
 * measureMap over several maps. With `site` a map that does not have it is skipped (`--site places` on `all`);
 * a site that no map has is an error.
 */
export async function* measureMaps(tree, maps, options) {
  let measured = 0, missing = null;
  for (const map of maps) {
    try {
      const result = await measureMap(tree, map, options);
      measured++;
      yield result;
    } catch (error) {
      if (error.code !== 'NO_SITE') throw error;
      missing ??= error;
    }
  }
  if (!measured && missing) throw missing;
}

// ---------------------------------------------------------------- output

const f3 = (v) => (v === undefined || v === null ? '   -  ' : v.toFixed(3).padStart(6));
const pct = (v) => (v === undefined || v === null ? '   -  ' : `${(v * 100).toFixed(2)}%`.padStart(6));

/** Plain-text table of a measurement (one line per group, both directions side by side) and its verdicts. */
export function formatTable(result, by = 'class') {
  const table = by === 'instance' ? result.instances : result.groups;
  const verdict = judge(result, by);
  const lines = [];
  lines.push(`${result.map}: ${result.tris} piece triangles in ${result.cells} measured cells (tier ${result.tier}, sampling ${result.sampling}${result.search === 'lane' ? ', LANE SEARCH' : ''}, cap ${result.cap} m, gate per ${by}; `
    + `build ${result.pieces.buildMs} ms, measure ${(result.timing.measureMs / 1000).toFixed(1)} s)`);
  lines.push(`${'group'.padEnd(18)} ${'cells'.padStart(5)} ${'tris'.padStart(6)} | ${'A n'.padStart(6)} ${'mean'.padStart(6)} ${'p95'.padStart(6)} ${'max'.padStart(6)} | `
    + `${'B n'.padStart(6)} ${'mean'.padStart(6)} ${'p95'.padStart(6)} ${'max'.padStart(6)} ${'holes'.padStart(6)} ${'>.25'.padStart(5)} | gate`);
  for (const [name, g] of Object.entries(table)) {
    const A = g.A, B = g.B, bad = verdict.groups[name];
    lines.push(`${name.padEnd(18)} ${String(g.cells).padStart(5)} ${String(g.tris).padStart(6)} | ${String(A?.n ?? 0).padStart(6)} ${f3(A?.mean)} ${f3(A?.p95)} ${f3(A?.max)} | `
      + `${String(B?.n ?? 0).padStart(6)} ${f3(B?.mean)} ${f3(B?.p95)} ${f3(B?.max)} ${pct(B?.holeShare)} ${String(B?.beyond ?? 0).padStart(5)} | ${bad.length ? 'FAIL' : 'ok'}`);
    for (const why of bad) lines.push(`${' '.repeat(20)}- ${why}`);
    if (bad.length && by === 'class' && g.worst) {
      for (const w of g.worst.filter((x) => x.failed.length).slice(0, 3)) lines.push(`${' '.repeat(20)}  worst: ${w.name} ${w.failed.join('; ')}`);
    }
  }
  lines.push(verdict.pass ? `${result.map}: gate G1 passes (${Object.keys(table).length} ${by === 'class' ? 'groups' : 'instances'})`
    : `${result.map}: gate G1 FAILS for ${verdict.failed.join(', ')}`);
  return lines.join('\n');
}

// ---------------------------------------------------------------- command line

export const CLI_OPTIONS = {
  site: { type: 'string' }, group: { type: 'string' }, tier: { type: 'string', default: 'full' }, by: { type: 'string', default: 'class' },
  lane: { type: 'boolean', default: false }, cap: { type: 'string', default: String(SEARCH_CAP) }, only: { type: 'string' },
  root: { type: 'string', default: DEFAULT_ROOT }, json: { type: 'boolean', default: false }, out: { type: 'string' },
};

/** Maps named on the command line ('all' or a comma list; none = every map). */
export function mapsFrom(positionals) {
  const names = positionals.flatMap((p) => p.split(',')).filter(Boolean);
  if (!names.length || names.includes('all')) return [...MAPS];
  for (const n of names) if (!MAPS.includes(n)) throw new Error(`unknown map '${n}' (frontier, redrock, all)`);
  return names;
}

export function checkOptions(args) {
  if (!['full', 'planes'].includes(args.tier)) throw new Error(`--tier is full or planes, not '${args.tier}'`);
  if (!['class', 'instance'].includes(args.by)) throw new Error(`--by is class or instance, not '${args.by}'`);
  const cap = Number(args.cap);
  if (!(cap >= LANE_CAP && cap <= 4)) throw new Error('--cap is 0.5 to 4 (m)');
  return { cap, only: args.only ? args.only.split(',') : null, sampling: args.lane ? 'lane' : 'dense', search: args.lane ? 'lane' : 'exact' };
}

/** JSON replacer: five decimals are plenty for metres and shares. */
const roundNumbers = (key, value) => (typeof value === 'number' && !Number.isInteger(value) ? +value.toFixed(5) : value);

async function main() {
  const { values: args, positionals } = parseArgs({ options: CLI_OPTIONS, allowPositionals: true });
  const { cap, only, sampling, search } = checkOptions(args);
  const maps = mapsFrom(positionals);
  const tree = await loadTree(resolve(args.root));
  const results = {};
  for await (const result of measureMaps(tree, maps, { site: args.site, group: args.group, tier: args.tier, only, cap, sampling, search })) {
    results[result.map] = result;
    if (!args.json) console.log(formatTable(result, args.by));
  }
  const measured = Object.keys(results);
  const doc = { gates: GATES, root: tree.root, legacy: tree.legacy, ...(measured.length === 1 ? results[measured[0]] : { maps: results }) };
  if (args.json) console.log(JSON.stringify(doc, roundNumbers, 1));
  if (args.out) {
    mkdirSync(dirname(resolve(args.out)), { recursive: true });
    writeFileSync(resolve(args.out), JSON.stringify(doc, roundNumbers, 1));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => { console.error(error.message ?? error); process.exit(2); });
}
