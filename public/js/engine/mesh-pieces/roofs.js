// Roof rule of the mesh pieces (public/js/engine/mesh-pieces/): the tiled skin of shaped roofs, derived from the
// finished voxels (plan _meta/bldg-study/plan.md, package R1; lifted from the study lane bm-mesh by B1).
//
// `roofSkins(b, box, options)` is a generator (it yields between chunk columns, components and every 48 cells): a
// site module runs it with `yield* roofSkins(b, box, { courses })` so the async builder can slice, and the sync builder
// drains it. Returns how many roof cells it accepted.
//
// What the rule draws, per 0.25 m column of a shaped roof cell (the top tile sub-voxel of the column):
//   - the plane through the tread centres (corner lattice = the average of the neighbouring columns' local planes),
//     a cell in one plane falling along one axis as real tile courses ('full' tier) or one quad ('planes' tier);
//   - skirts down every open side to the foot of the tile run (or exactly to the lower surface's edge), so eaves,
//     verges and steps are closed;
//   - a rim up to the column top where a wall or chimney rises beside the roof: the wall's own face is hidden by the
//     tile sub-voxel there, and the plane lies up to 0.125 m below it (the old "dark rim" at stepped gables).
// The roof cell's tile faces in every direction but down are the piece's (its voxel underside stays), so nothing of the
// old stair shows through the plane and no skirt lies on a voxel face (no sparkle from coplanar faces).
//
// Watertight by construction: a corner height is computed once per lattice point and SHEET (the columns around the point
// that link, at most one per column position), so two linked columns share their corners exactly; where two columns do
// not share a sheet at both ends of their common edge, the higher one gets a skirt down to the lower one's edge.
// Several roof surfaces may lie over one column position (the lean-to strip under a verge); each is its own column.
//
// Materials (`ROOFING`): terracotta tile, corrugated steel, adobe tile (DUST_TILE) and the generic ROOF id, each with its
// course spacing, lip and the ridge materials that count as part of its skin. A component of roof cells that touches
// more plain 1 m stair roof cells than 1.5x its own size, or that has no slope at all, is left alone and LISTED in
// `store.stats.roofSkipped` ({ group, cells, plain, reason }), never skipped silently.

import { AIR, TERRACOTTA_ROOF, SOOT_BRICK, CORRUGATED_STEEL, RUST, DUST_TILE, ROOF } from '../../../../shared/world/blocks.js';
import { shapePitch, pitchFace } from '../shape-mesh.js';
import { Mesh, hash } from './geometry.js';

/** Sub-voxels per metre of a roof cell. */
const Q = 4;

/**
 * Roofing materials: `course` the tile course length along the slope (m), `lip` the step at a course (m), `rows` the
 * courses per texture tile, `ridge` the sub-voxel materials that belong to the skin of a cell with this id.
 */
export const ROOFING = Object.freeze({
  [TERRACOTTA_ROOF]: Object.freeze({ name: 'tile', course: 0.2, lip: 0.045, rows: 4, ridge: Object.freeze([SOOT_BRICK]) }),
  [CORRUGATED_STEEL]: Object.freeze({ name: 'corrugated', course: 0.95, lip: 0.02, rows: 1, ridge: Object.freeze([RUST]) }),
  [DUST_TILE]: Object.freeze({ name: 'adobe', course: 0.25, lip: 0.05, rows: 4, ridge: Object.freeze([]) }),
  [ROOF]: Object.freeze({ name: 'generic', course: 0.34, lip: 0.03, rows: 3, ridge: Object.freeze([]) }),
});
/** Every roofing id the rule knows. */
export const ROOF_IDS = Object.freeze(Object.keys(ROOFING).map(Number));
/** Quarter metres: a taller step between neighbouring columns is another surface (a skirt, not a slope). */
export const BREAK = 3;
/** A component with more plain 1 m stair roof cells around it than this times its own size is left alone (listed). */
export const PLAIN_SHARE = 1.5;

/** Face bits of chunks.js (0 +x, 1 -x, 2 +y, 3 -y, 4 +z, 5 -z): every face but the underside. */
const ALL_BUT_DOWN = 0b110111;
/** Sides of a column: [dx, dz, face bit, corner a, corner b] (corners as [qx, qz]). */
const SIDES = Object.freeze([
  [1, 0, 0, [1, 0], [1, 1]], [-1, 0, 1, [0, 0], [0, 1]], [0, 1, 4, [0, 1], [1, 1]], [0, -1, 5, [0, 0], [1, 0]],
]);
/** A cell is one plane when its lattice heights fit it this exactly (its edges are its neighbours' edges: no crack). */
const PLANAR = 1e-6;
const NUDGE = 1e-5;                                     // boundary quads sit this far inside their own column (ownership)
const TONES = 4;                                        // tone buckets of the tile courses

/**
 * Draw the region between a lower and an upper line along one horizontal edge (a -> b, heights lo/hi at each end),
 * clipped where the upper line dips below the lower one. `out` is the face normal.
 */
function band(mesh, a, bb, lo0, lo1, hi0, hi1, out) {
  const d0 = hi0 - lo0, d1 = hi1 - lo1, uv = Math.hypot(bb[0] - a[0], bb[1] - a[1]);
  if (d0 <= 1e-4 && d1 <= 1e-4) return;
  const P = (p, h) => [p[0], h, p[1]];
  if (d0 > 1e-4 && d1 > 1e-4) {
    mesh.quad(P(a, lo0), P(bb, lo1), P(bb, hi1), P(a, hi0), [[0, 0], [uv, 0], [uv, d1], [0, d0]], out);
    return;
  }
  const t = d0 / (d0 - d1);                             // where the lines cross
  const m = [a[0] + (bb[0] - a[0]) * t, a[1] + (bb[1] - a[1]) * t], hm = lo0 + (lo1 - lo0) * t;
  if (d0 > 1e-4) mesh.flat(P(a, lo0), P(m, hm), P(a, hi0), [[0, 0], [uv * t, 0], [0, d0]], out);
  else mesh.flat(P(m, hm), P(bb, lo1), P(bb, hi1), [[uv * t, 0], [uv, 0], [uv, d1]], out);
}

/**
 * Vertical bands of one cell, merged where they continue each other along a straight line (the four columns of a cell
 * side under one eave become one quad). Never across cells: a triangle belongs to the cell it lies in.
 */
class Bands {
  constructor() { this.list = []; }
  add(mesh, a, bb, lo0, lo1, hi0, hi1, out) {
    if (hi0 - lo0 > 1e-4 && hi1 - lo1 > 1e-4) this.list.push({ mesh, a, b: bb, lo0, lo1, hi0, hi1, out });
    else band(mesh, a, bb, lo0, lo1, hi0, hi1, out);
  }
  flush() {
    const groups = new Map(), meshes = new Map();
    for (const r of this.list) {
      if (!meshes.has(r.mesh)) meshes.set(r.mesh, meshes.size);
      const fixed = r.out[0] !== 0 ? r.a[0] : r.a[1];
      const key = `${meshes.get(r.mesh)}|${r.out.join(',')}|${fixed.toFixed(6)}`;
      const g = groups.get(key);
      if (g) g.push(r); else groups.set(key, [r]);
    }
    for (const g of groups.values()) {
      const along = g[0].out[0] !== 0 ? 1 : 0;           // the coordinate that varies along the line
      g.sort((p, q) => p.a[along] - q.a[along]);
      let cur = null;
      const slope = (r, k) => (r[k + '1'] - r[k + '0']) / (r.b[along] - r.a[along]);
      for (const r of g) {
        if (cur && Math.abs(cur.b[along] - r.a[along]) < 1e-7 && Math.abs(cur.lo1 - r.lo0) < 1e-7 && Math.abs(cur.hi1 - r.hi0) < 1e-7
          && Math.abs(slope(cur, 'lo') - slope(r, 'lo')) < 1e-6 && Math.abs(slope(cur, 'hi') - slope(r, 'hi')) < 1e-6) {
          cur = { ...cur, b: r.b, lo1: r.lo1, hi1: r.hi1 };
          continue;
        }
        if (cur) band(cur.mesh, cur.a, cur.b, cur.lo0, cur.lo1, cur.hi0, cur.hi1, cur.out);
        cur = r;
      }
      if (cur) band(cur.mesh, cur.a, cur.b, cur.lo0, cur.lo1, cur.hi0, cur.hi1, cur.out);
    }
    this.list.length = 0;
  }
}

export function* roofSkins(b, box, { courses = true, group = 'roof', materials = ROOF_IDS, breakStep = BREAK } = {}) {
  const { world } = b;
  const roofIds = new Set(materials);
  const stats = b.store.stats;
  const skipped = (stats.roofSkipped ??= []);
  const sub = (gx, gy, gz) => {
    const cx = Math.floor(gx / Q), cy = Math.floor(gy / Q), cz = Math.floor(gz / Q);
    const id = world.getBlock(cx, cy, cz);
    if (id === AIR) return 0;
    const shape = world.shapeAt(cx, cy, cz);
    if (!shape) return id;
    const r = shape.res, f = (v) => Math.floor((v - Math.floor(v / Q) * Q) * r / Q);
    return shape.cells[f(gx) + r * (f(gy) + r * f(gz))];
  };
  const colKey = (gx, gz) => gx * 65536 + gz;
  const colsAt = new Map();                             // column position -> [columns] (several surfaces may lie over one)
  const roofCells = new Map();

  // ---------------------------------------------------------- columns
  const visit = (x, y, z, shape) => {
    if (x < box.x0 || x > box.x1 || z < box.z0 || z > box.z1 || y < box.y0 || y > box.y1 || shape.res !== Q) return;
    if (b.store.pieceAt(x, y, z)) return;               // already a piece of another rule
    const id = world.getBlock(x, y, z), cells = shape.cells;
    let roofMat = roofIds.has(id) ? id : 0;
    if (!roofMat) for (const m of cells) if (roofIds.has(m)) { roofMat = m; break; }
    if (!roofMat) return;
    const ridge = roofIds.has(id) ? ROOFING[id]?.ridge ?? [] : [];
    const tile = (m) => roofIds.has(m) || ridge.includes(m);
    const cols = [];
    const inRun = new Uint8Array(Q * Q * Q);
    for (let iz = 0; iz < Q; iz++) {
      for (let ix = 0; ix < Q; ix++) {
        let iy = Q - 1;
        while (iy >= 0 && !cells[ix + Q * (iy + Q * iz)]) iy--;
        if (iy < 0 || !tile(cells[ix + Q * (iy + Q * iz)])) continue;
        const gx = x * Q + ix, gy = y * Q + iy, gz = z * Q + iz;
        if (sub(gx, gy + 1, gz)) continue;              // covered from above: not a roof top
        let lo = iy;
        while (lo > 0 && tile(cells[ix + Q * (lo - 1 + Q * iz)])) lo--;
        for (let k = lo; k <= iy; k++) inRun[ix + Q * (k + Q * iz)] = 1;
        const mat = cells[ix + Q * (iy + Q * iz)];
        cols.push({ gx, gz, top: gy + 1, bot: y * Q + lo, mat, roofMat: roofIds.has(mat) ? mat : roofMat, x, y, z, gradX: 0, gradZ: 0, rc: null });
      }
    }
    if (!cols.length) return;
    // The cell's tile faces are the piece's when every tile sub-voxel lies in a column's run; else only the treads and
    // downhill risers (the lane's mask), and no skirt is drawn over a face the voxel still shows.
    let loose = false;
    const mats = new Set();
    for (let i = 0; i < cells.length; i++) {
      if (!tile(cells[i])) continue;
      mats.add(cells[i]);
      if (!inRun[i]) loose = true;
    }
    // Directions whose cell boundary shows tile to the open air now: the piece must hide those boundary faces. In every
    // other direction it hides only the faces inside the cell, so when a neighbour cell is destroyed later the faces
    // toward the hole are the voxel's own again (no see-through hole beside a wound).
    let open = 0;
    const DIR = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    for (let f = 0; f < 6; f++) {
      if (f === 3) continue;
      const [dx, dy, dz] = DIR[f];
      for (let i = 0; i < Q * Q * Q && !((open >> f) & 1); i++) {
        const ix = i % Q, iy = Math.floor(i / Q) % Q, iz = Math.floor(i / (Q * Q));
        if (!tile(cells[i])) continue;
        const jx = ix + dx, jy = iy + dy, jz = iz + dz;
        if (jx >= 0 && jx < Q && jy >= 0 && jy < Q && jz >= 0 && jz < Q) continue;   // not on the boundary
        if (!sub(x * Q + jx, y * Q + jy, z * Q + jz)) open |= 1 << f;
      }
    }
    const rc = { x, y, z, shape, id, cols, mats, loose, open, key: b.store.key(x, y, z) };
    for (const c of cols) c.rc = rc;
    roofCells.set(rc.key, rc);
  };
  for (let cz = box.z0 >> 4; cz <= box.z1 >> 4; cz++) {
    for (let cx = box.x0 >> 4; cx <= box.x1 >> 4; cx++) world.shapesIn(cx, cz, visit);
    yield;
  }
  if (!roofCells.size) return 0;

  // ---------------------------------------------------------- components (26-neighbour), the plain-stair and flat rules
  const seen = new Set(), accepted = [];
  for (const [key, rc0] of roofCells) {
    if (seen.has(key)) continue;
    const comp = [], stack = [rc0], plainSet = new Set();
    seen.add(key);
    while (stack.length) {
      const cur = stack.pop();
      comp.push(cur);
      for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = cur.x + dx, ny = cur.y + dy, nz = cur.z + dz, k2 = b.store.key(nx, ny, nz), n = roofCells.get(k2);
        if (n && !seen.has(k2)) { seen.add(k2); stack.push(n); }
        if (!n && roofIds.has(world.getBlock(nx, ny, nz)) && !world.shapeAt(nx, ny, nz)) plainSet.add(k2);
      }
    }
    comp.sort((p, q) => p.key - q.key);
    const mx = Math.round(comp.reduce((a, c) => a + c.x, 0) / comp.length), mz = Math.round(comp.reduce((a, c) => a + c.z, 0) / comp.length);
    const name = `${group}@${mx},${mz}`;
    let lo = Infinity, hi = -Infinity;
    for (const rc of comp) for (const c of rc.cols) { lo = Math.min(lo, c.top); hi = Math.max(hi, c.top); }
    const reason = plainSet.size > comp.length * PLAIN_SHARE ? 'touches plain 1 m stair roof' : hi === lo ? 'flat' : null;
    if (reason) {
      skipped.push({ group: name, cells: comp.length, plain: plainSet.size, reason, at: [mx, comp[0].y, mz] });
      for (const rc of comp) roofCells.delete(rc.key);
      yield;
      continue;
    }
    accepted.push({ name, comp });
  }
  if (!accepted.length) return 0;
  for (const rc of roofCells.values()) {
    for (const c of rc.cols) {
      const k = colKey(c.gx, c.gz);
      const list = colsAt.get(k);
      if (list) list.push(c); else colsAt.set(k, [c]);
    }
  }
  yield;

  // ---------------------------------------------------------- slopes and the corner lattice
  /** The column at a position whose top is nearest to c's (ties: the first, visit order). */
  const near = (gx, gz, c) => {
    const list = colsAt.get(colKey(gx, gz));
    if (!list) return null;
    let best = null, bd = Infinity;
    for (const m of list) { const d = Math.abs(m.top - c.top); if (d < bd) { bd = d; best = m; } }
    return best;
  };
  const linkedNear = (gx, gz, c) => { const n = near(gx, gz, c); return n && Math.abs(n.top - c.top) <= breakStep ? n : null; };
  for (const rc of roofCells.values()) {
    for (const c of rc.cols) {
      const grad = (p, n) => {
        const a = p ? p.top - c.top : null, bb = n ? c.top - n.top : null;
        return a !== null && bb !== null ? (a + bb) / 2 : a ?? bb ?? 0;
      };
      c.gradX = grad(linkedNear(c.gx + 1, c.gz, c), linkedNear(c.gx - 1, c.gz, c));
      c.gradZ = grad(linkedNear(c.gx, c.gz + 1, c), linkedNear(c.gx, c.gz - 1, c));
    }
  }
  yield;
  /**
   * The sheets of a lattice point: the columns of the four positions around it, joined where their tops are within
   * `breakStep` (closest pairs first, never two columns of one position in a sheet). Every member of a sheet gets the
   * same corner height: the average of the members' local planes at the point.
   */
  const lattice = new Map();
  const sheetsAt = (lx, lz) => {
    const key = colKey(lx, lz);
    let table = lattice.get(key);
    if (table) return table;
    const members = [];
    for (let oz = lz - 1; oz <= lz; oz++) for (let ox = lx - 1; ox <= lx; ox++) for (const m of colsAt.get(colKey(ox, oz)) ?? []) members.push(m);
    // Fast path (most points of a roof): one column per position, all within a step: one sheet.
    if (members.length <= 4) {
      let mask = 0, lo = Infinity, hi = -Infinity, sum = 0, ok = true;
      for (const m of members) {
        const bit = 1 << ((m.gx - lx + 1) + 2 * (m.gz - lz + 1));
        if (mask & bit) { ok = false; break; }
        mask |= bit; lo = Math.min(lo, m.top); hi = Math.max(hi, m.top);
        sum += m.top + m.gradX * (lx - (m.gx + 0.5)) + m.gradZ * (lz - (m.gz + 0.5));
      }
      if (ok && hi - lo <= breakStep) {
        const one = { h: sum / members.length / Q, sheet: 0 };
        table = new Map();
        for (const m of members) table.set(m, one);
        lattice.set(key, table);
        return table;
      }
    }
    // spots: bit mask of the four positions a sheet holds (never two columns of one position in a sheet).
    const parent = members.map((_, i) => i), spots = members.map((m) => 1 << ((m.gx - lx + 1) + 2 * (m.gz - lz + 1)));
    const root = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
    const pairs = [];
    for (let i = 0; i < members.length; i++) for (let j = i + 1; j < members.length; j++) {
      const p = members[i], q = members[j];
      if (p.gx === q.gx && p.gz === q.gz) continue;
      const d = Math.abs(p.top - q.top);
      if (d <= breakStep) pairs.push([d, i, j]);
    }
    pairs.sort((p, q) => p[0] - q[0] || p[1] - q[1] || p[2] - q[2]);
    for (const [, i, j] of pairs) {
      const ri = root(i), rj = root(j);
      if (ri === rj || (spots[ri] & spots[rj])) continue;
      parent[rj] = ri;
      spots[ri] |= spots[rj];
    }
    const sum = new Map();
    members.forEach((m, i) => {
      const r = root(i), h = m.top + m.gradX * (lx - (m.gx + 0.5)) + m.gradZ * (lz - (m.gz + 0.5));
      const s = sum.get(r) ?? [0, 0];
      s[0] += h; s[1]++;
      sum.set(r, s);
    });
    table = new Map();
    members.forEach((m, i) => { const r = root(i), s = sum.get(r); table.set(m, { h: s[0] / s[1] / Q, sheet: r }); });
    lattice.set(key, table);
    return table;
  };
  const corner = (c, qx, qz) => sheetsAt(c.gx + qx, c.gz + qz).get(c);
  /** Whether n continues c's surface across their common side (the same sheet at both of its corners). */
  const joined = (c, n, [ax, az], [bx, bz]) => {
    const p = sheetsAt(c.gx + ax, c.gz + az), q = sheetsAt(c.gx + bx, c.gz + bz);
    return p.get(c).sheet === p.get(n)?.sheet && q.get(c).sheet === q.get(n)?.sheet;
  };

  // ---------------------------------------------------------- per cell: plane, courses, ownership
  const cellInfo = new Map();
  const courseCells = new Map();                        // (x, z) -> [course info] (cells of one column of cells)
  for (const { name, comp } of accepted) {
    for (const rc of comp) {
      const list = rc.cols;
      const heights = new Map();
      for (const c of list) heights.set(c, [corner(c, 0, 0).h, corner(c, 1, 0).h, corner(c, 0, 1).h, corner(c, 1, 1).h]);
      let planar = null;
      const mat0 = list[0].mat;
      if (list.length === Q * Q && list.every((c) => c.mat === mat0)) {
        const byPos = new Map(list.map((c) => [(c.gx - rc.x * Q) + 8 * (c.gz - rc.z * Q), c]));
        const H = (i, j) => heights.get(byPos.get(Math.min(i, Q - 1) + 8 * Math.min(j, Q - 1)))[(i > Q - 1 ? 1 : 0) + (j > Q - 1 ? 2 : 0)];
        const h00 = H(0, 0), h40 = H(Q, 0), h04 = H(0, Q);
        let ok = true;
        // The four columns around an inner point share its sheet, so H is one value per point.
        for (let j = 0; j <= Q && ok; j++) for (let i = 0; i <= Q && ok; i++) {
          if (Math.abs(H(i, j) - (h00 + (h40 - h00) * i / Q + (h04 - h00) * j / Q)) > PLANAR) ok = false;
        }
        for (const c of list) {
          const hc = heights.get(c);                    // corner(c, qx, qz).h at index qx + 2 * qz
          for (let q = 0; q < 4 && ok; q++) {
            const qx = q & 1, qz = q >> 1, i = c.gx - rc.x * Q + qx, j = c.gz - rc.z * Q + qz;
            if (Math.abs(hc[q] - H(i, j)) > 1e-9) ok = false;
          }
        }
        if (ok) planar = { h00, sx: h40 - h00, sz: h04 - h00, mat: mat0 };
      }
      const roofing = planar && ROOFING[planar.mat];
      let course = null;
      if (planar && roofing && courses) {
        const { sx, sz } = planar;
        if ((Math.abs(sx) > 0.25 && Math.abs(sz) < 0.06) || (Math.abs(sz) > 0.25 && Math.abs(sx) < 0.06)) {
          const alongX = Math.abs(sx) > Math.abs(sz), slope = alongX ? sx : sz;
          const C = Math.max(1, Math.round(Math.hypot(1, slope) / roofing.course));
          course = { alongX, slope, h00: planar.h00, C, lip: roofing.lip, rows: roofing.rows, mat: planar.mat, x: rc.x, y: rc.y, z: rc.z };
          const k = colKey(rc.x, rc.z);
          const at = courseCells.get(k);
          if (at) at.push(course); else courseCells.set(k, [course]);
        }
      }
      const kinds = (stats.roofKinds ??= { course: 0, plane: 0, partial: 0, mixed: 0, fold: 0, loose: 0 });
      kinds[course ? 'course' : planar ? 'plane' : list.length < Q * Q ? 'partial' : list.some((c) => c.mat !== mat0) ? 'mixed' : 'fold']++;
      if (rc.loose) kinds.loose++;
      const faces = rc.loose ? pitchFaces(rc.shape) : rc.open & ALL_BUT_DOWN, inner = rc.loose ? 0 : ALL_BUT_DOWN & ~faces;
      cellInfo.set(rc, { name, heights, planar, course, faces, inner });
    }
    yield;
  }
  /** The course cell beside `course` (dx, dz in cells) that continues its plane and courses, or null. */
  const continues = (course, dx, dz) => {
    const along = course.alongX ? dx : dz;
    const want = course.h00 + course.slope * along;
    for (const n of courseCells.get(colKey(course.x + dx, course.z + dz)) ?? []) {
      if (n.alongX === course.alongX && n.C === course.C && n.mat === course.mat && Math.abs(n.slope - course.slope) < 1e-6
        && Math.abs(n.h00 - want) < 1e-6) return n;
    }
    return null;
  };

  // ---------------------------------------------------------- cover
  for (const { name, comp } of accepted) {
    b.group = name;
    for (const rc of comp) {
      const info = cellInfo.get(rc);
      const mats = new Set(rc.mats);
      rc.cell = b.cover(rc.x, rc.y, rc.z, { all: false, faces: info.faces, inner: info.inner, mats });
    }
    yield;
  }
  b.group = group;

  /** The lower column n's own edge heights along c's side (in the order of c's corners a, b). */
  const seam = (c, n, [dx, dz, , ca, cb]) => {
    const back = SIDES.find((s) => s[0] === -dx && s[1] === -dz);
    const at = (q, own) => [own.gx + q[0], own.gz + q[1]];
    const pa = at(ca, c);
    const [na, nb] = [corner(n, ...back[3]).h, corner(n, ...back[4]).h];
    const first = at(back[3], n);
    return first[0] === pa[0] && first[1] === pa[1] ? [na, nb] : [nb, na];
  };

  // ---------------------------------------------------------- draw
  const tops = new Map(), skirts = new Map(), rims = new Map(), tiles = new Map();
  const meshOf = (map, key) => { let m = map.get(key); if (!m) map.set(key, m = new Mesh()); return m; };
  let drawn = 0;
  for (const { comp } of accepted) {
    for (const rc of comp) {
      if (++drawn % 48 === 0) yield;
      const info = cellInfo.get(rc), { planar, course, heights } = info;
      const x0 = rc.x, z0 = rc.z;
      if (course) drawCourses(meshOf, tiles, course, continues);
      else drawPatches(meshOf(tops, rc.cols[0].mat), rc, heights, (mat) => meshOf(tops, mat));
      // Sides of every column: skirt down, rim up, course cheeks and closing risers.
      const bands = new Bands();
      for (const c of rc.cols) {
        for (const side of SIDES) {
          const [dx, dz, f, ca, cb] = side;
          const n = near(c.gx + dx, c.gz + dz, c);
          const linked = n && Math.abs(n.top - c.top) <= breakStep && joined(c, n, ca, cb);
          const out = [dx, 0, dz];
          // The edge: from corner a to corner b, nudged into the column.
          const ex = (q) => (c.gx + q[0]) / Q - dx * NUDGE, ez = (q) => (c.gz + q[1]) / Q - dz * NUDGE;
          const A = [ex(ca), ez(ca)], B = [ex(cb), ez(cb)];
          let segs = null;                               // the edge profile, made only when a side draws something
          const segsOf = () => (segs ??= edgeProfile(course, c, side, corner(c, ...ca).h, corner(c, ...cb).h, A, B));
          const nx = c.gx + dx, nz = c.gz + dz;
          let skirted = false;                           // whether this side got a skirt from the tile edge down
          const inCell = Math.floor(nx / Q) === rc.x && Math.floor(nz / Q) === rc.z;
          if ((((inCell ? info.faces | info.inner : info.faces)) >> f) & 1) {
            // The column's side faces are the piece's: cover every stretch where the neighbour is air.
            const sk = meshOf(skirts, c.roofMat);
            let gy = c.top - 1;
            while (gy >= c.bot) {
              if (sub(nx, gy, nz)) { gy--; continue; }
              const hi = gy + 1;
              while (gy >= c.bot && !sub(nx, gy, nz)) gy--;
              const lo = gy + 1;
              if (hi === c.top) {
                // The open edge: a linked lower neighbour continues the skin over it; else a skirt down from the edge
                // (under a linked higher neighbour: the attic side of the step), to the lower surface's own edge when it
                // starts right there (a closed seam).
                if (linked && n.top <= c.top) continue;
                let fl = [lo / Q, lo / Q];
                if (!linked && n && n.top === lo) fl = seam(c, n, side);
                skirted = !linked;                       // under a linked higher neighbour it is the attic side only
                for (const s of segsOf()) {
                  const f0 = fl[0] + (fl[1] - fl[0]) * s.t0, f1 = fl[0] + (fl[1] - fl[0]) * s.t1;
                  bands.add(sk, s.a, s.b, Math.min(f0, s.h0), Math.min(f1, s.h1), s.h0, s.h1, out);
                }
              } else {
                // Air under solid (an attic under the tiles, the gap under a verge board): the voxel face itself.
                const top = hi / Q;
                for (const s of segsOf()) bands.add(sk, s.a, s.b, lo / Q, lo / Q, Math.min(top, s.h0), Math.min(top, s.h1), out);
              }
            }
          }
          // A course cell's tile edge against anything but its own continuation and its own skirt: cheek or closing riser.
          if (course && !skirted) closeAgainst(meshOf, tiles, course, side, segsOf, nx, nz, continues);
          if (linked) continue;
          // Rim up: a wall beside the column hides its face behind the tile sub-voxel up to the column top.
          const wall = sub(nx, c.top - 1, nz);
          if (wall && !(n && n.top >= c.top && n.bot < c.top)) {      // not when the wall is that neighbour column's own
            const rm = meshOf(rims, wall);
            const back = [-dx, 0, -dz], top = c.top / Q;
            for (const s of segsOf()) bands.add(rm, s.a, s.b, s.h0, s.h1, top, top, back);
            // A neighbour that ends level with the column top: where the tiles rise over it (the uphill half of the
            // column, the sawtooth), the gap between its top and the tile edge faces outward.
            if (!sub(nx, c.top, nz)) {
              const sk = meshOf(skirts, c.roofMat);
              for (const s of segsOf()) bands.add(sk, s.a, s.b, top, top, s.h0, s.h1, out);
            }
          }
        }
      }
      bands.flush();
    }
  }
  // Triangles per part, for the measurements (tops, tile courses, skirts and attic faces, wall rims).
  const parts = (stats.roofParts ??= { tops: 0, tiles: 0, skirts: 0, rims: 0 });
  const count = (map) => [...map.values()].reduce((a, m) => a + m.i.length / 3, 0);
  parts.tops += count(tops); parts.tiles += count(tiles); parts.skirts += count(skirts); parts.rims += count(rims);
  for (const [mat, m] of tops) { b.flush(m, mat, ROOFING[mat] ? 1 : 0.9); yield; }
  for (const [key, m] of tiles) { b.flush(m, Math.floor(key / TONES), 0.95 + 0.1 * ((key % TONES) + 0.5) / TONES); yield; }
  for (const [mat, m] of skirts) { b.flush(m, mat, 0.85); yield; }
  for (const [mat, m] of rims) { b.flush(m, mat, 0.95); yield; }
  b.group = group;
  return roofCells.size;
}

/**
 * The plane patches of a cell without courses: a column whose own tread centre lies off its corner plane (a crest, a
 * fold) is a fan through that centre; the other columns are merged into rectangles where they lie in one plane and
 * material (a whole plane cell is one quad, a verge cell a few). Corners are the lattice heights, so neighbours meet.
 */
function drawPatches(first, rc, heights, meshFor) {
  const e = 1 / Q, x0 = rc.x, z0 = rc.z;
  const grid = new Array(Q * Q).fill(null);
  for (const c of rc.cols) {
    const [h00, h10, h01, h11] = heights.get(c);
    const ix = c.gx - x0 * Q, iz = c.gz - z0 * Q;
    const x = c.gx / Q, z = c.gz / Q, u = x - x0, v = z - z0;
    const m = meshFor(c.mat);
    const centre = c.top / Q, avg = (h00 + h10 + h01 + h11) / 4;
    if (Math.abs(centre - avg) > 0.02) {
      // A crest or a fold: the column's own tread centre is a vertex, so the skin goes through it.
      const mid = [x + e / 2, centre, z + e / 2], uvm = [u + e / 2, v + e / 2];
      m.flat([x, h00, z], [x, h01, z + e], mid, [[u, v], [u, v + e], uvm], [0, 1, 0]);
      m.flat([x, h01, z + e], [x + e, h11, z + e], mid, [[u, v + e], [u + e, v + e], uvm], [0, 1, 0]);
      m.flat([x + e, h11, z + e], [x + e, h10, z], mid, [[u + e, v + e], [u + e, v], uvm], [0, 1, 0]);
      m.flat([x + e, h10, z], [x, h00, z], mid, [[u + e, v], [u, v], uvm], [0, 1, 0]);
      continue;
    }
    if (Math.abs(h00 + h11 - h10 - h01) > PLANAR) {
      m.quad([x, h00, z], [x, h01, z + e], [x + e, h11, z + e], [x + e, h10, z], [[u, v], [u, v + e], [u + e, v + e], [u + e, v]], [0, 1, 0]);
      continue;
    }
    const sx = h10 - h00, sz = h01 - h00, base = h00 - sx * ix - sz * iz;
    grid[ix + Q * iz] = { c, sx, sz, base, key: `${c.mat}|${sx.toFixed(6)}|${sz.toFixed(6)}|${base.toFixed(6)}` };
  }
  // Greedy rectangles of equal planes: runs along x, grown along z.
  const used = new Uint8Array(Q * Q);
  for (let iz = 0; iz < Q; iz++) {
    for (let ix = 0; ix < Q; ix++) {
      const g = grid[ix + Q * iz];
      if (!g || used[ix + Q * iz]) continue;
      let ix1 = ix;
      while (ix1 + 1 < Q && !used[ix1 + 1 + Q * iz] && grid[ix1 + 1 + Q * iz]?.key === g.key) ix1++;
      let iz1 = iz;
      const rowOk = (jz) => { for (let i = ix; i <= ix1; i++) if (used[i + Q * jz] || grid[i + Q * jz]?.key !== g.key) return false; return true; };
      while (iz1 + 1 < Q && rowOk(iz1 + 1)) iz1++;
      for (let jz = iz; jz <= iz1; jz++) for (let i = ix; i <= ix1; i++) used[i + Q * jz] = 1;
      // Heights from the lattice of the corner columns (exactly the values the neighbours use).
      const h = (i, j) => {
        const cc = grid[Math.min(i, ix1) + Q * Math.min(j, iz1)].c, [a00, a10, a01, a11] = heights.get(cc);
        return i > ix1 ? (j > iz1 ? a11 : a10) : (j > iz1 ? a01 : a00);
      };
      const xa = x0 + ix * e, xb = x0 + (ix1 + 1) * e, za = z0 + iz * e, zb = z0 + (iz1 + 1) * e;
      meshFor(g.c.mat).quad([xa, h(ix, iz), za], [xa, h(ix, iz1 + 1), zb], [xb, h(ix1 + 1, iz1 + 1), zb], [xb, h(ix1 + 1, iz), za],
        [[ix * e, iz * e], [ix * e, (iz1 + 1) * e], [(ix1 + 1) * e, (iz1 + 1) * e], [(ix1 + 1) * e, iz * e]], [0, 1, 0]);
    }
  }
}

/** The lane's face mask (a cell whose tile is not all in column runs): treads and downhill risers, else the top only. */
function pitchFaces(shape) {
  const pitch = shapePitch(shape);
  if (!pitch) return 1 << 2;
  let faces = 0;
  for (let f = 0; f < 6; f++) if (f !== 3 && pitchFace(pitch, f)) faces |= 1 << f;
  return faces;
}

// ---------------------------------------------------------------- tile courses

/**
 * A course cell in local coordinates: s along the slope axis (0..1, with the world axis), w across. The plane is
 * h(s) = h00 + slope * s. Tile k spans [k/C, (k+1)/C]; its uphill end lies lip/2 under the plane, its downhill end lip/2
 * over it, and a riser at the downhill end closes the step to the next tile, facing downhill.
 */
function courseGeometry(course) {
  if (course.geometry) return course.geometry;
  const { slope, h00, C, lip } = course;
  const down = slope > 0 ? -1 : 1;                      // the downhill direction along s
  const h = (s) => h00 + slope * s;
  const tilesList = [];
  for (let k = 0; k < C; k++) {
    const s0 = k / C, s1 = (k + 1) / C;
    const up = down < 0 ? s1 : s0, dn = down < 0 ? s0 : s1;
    tilesList.push({ k, s0, s1, up, dn, hUp: h(up) - lip / 2, hDn: h(dn) + lip / 2 });
  }
  course.geometry = { down, h, tiles: tilesList };
  return course.geometry;
}

function drawCourses(meshOf, tiles, course, continues) {
  const { alongX, x, z, lip, rows, mat } = course;
  const g = courseGeometry(course);
  const mk = (s, hh, w) => (alongX ? [x + s, hh, z + w] : [x + w, hh, z + s]);
  const downVec = alongX ? [g.down, 0, 0] : [0, 0, g.down];
  // At an end the next cell does not carry on, the tiles stop where the skirt below them stands (NUDGE inside the
  // cell): a riser on the cell plane in front of a skirt NUDGE behind it left a slit grazing rays slipped through.
  const next = (dir) => continues(course, alongX ? dir : 0, alongX ? 0 : dir);
  const lo = next(-1) ? 0 : NUDGE, hi = next(1) ? 1 : 1 - NUDGE;
  const at = (s) => (s === 0 ? lo : s === 1 ? hi : s);
  for (const t of g.tiles) {
    const tone = Math.min(TONES - 1, Math.floor(hash(x, course.y, z, t.k * 7 + (alongX ? 0 : 3)) * TONES));
    const m = meshOf(tiles, mat * TONES + tone);
    const row = t.k % rows, v0 = row / rows, v1 = (row + 1) / rows;
    // v climbs uphill.
    const vAt = (s) => (s === t.up ? v1 : v0);
    const hAt = (s) => (s === t.up ? t.hUp : t.hDn);
    const a0 = at(t.s0), a1 = at(t.s1), dn = at(t.dn);
    m.quad(mk(a0, hAt(t.s0), 0), mk(a1, hAt(t.s1), 0), mk(a1, hAt(t.s1), 1), mk(a0, hAt(t.s0), 1),
      [[0, vAt(t.s0)], [0, vAt(t.s1)], [1, vAt(t.s1)], [1, vAt(t.s0)]], [0, 1, 0]);
    // The riser at the downhill end: from the plane - lip/2 (where the next tile begins) up to this tile's edge.
    m.quad(mk(dn, g.h(t.dn) - lip / 2, 0), mk(dn, t.hDn, 0), mk(dn, t.hDn, 1), mk(dn, g.h(t.dn) - lip / 2, 1),
      [[0, 0], [0, 0.2], [1, 0.2], [1, 0]], downVec);
  }
}

/**
 * The top edge of a column side as segments { a, b, t0, t1, h0, h1 } (a, b horizontal points; t along the side 0..1):
 * the plane's corner line, or for a course cell the tiles' own edges (the sawtooth across the w sides, the riser foot
 * at the downhill end, the tile's lowered edge at the uphill end).
 */
function edgeProfile(course, c, side, ha, hb, A, B) {
  const whole = [{ a: A, b: B, t0: 0, t1: 1, h0: ha, h1: hb }];
  if (!course) return whole;
  const [dx, dz] = side;
  const g = courseGeometry(course);
  const sAxisSide = course.alongX ? dx !== 0 : dz !== 0;
  const lip2 = course.lip / 2;
  const local = (gq) => gq / Q;                         // quarter index inside the cell -> s or w
  if (sAxisSide) {
    // An end of the slope (only the cell's boundary columns reach it): uphill end lowered, downhill at the riser foot.
    return [{ a: A, b: B, t0: 0, t1: 1, h0: ha - lip2, h1: hb - lip2 }];
  }
  // A w side: the sawtooth between the column's s range.
  const sCol = course.alongX ? local(c.gx - course.x * Q) : local(c.gz - course.z * Q);
  const s0 = sCol, s1 = sCol + 1 / Q;
  // The side runs a -> b with increasing s (corner a has the smaller s on every side: SIDES lists them so).
  const cuts = [s0, s1];
  for (const t of g.tiles) for (const s of [t.s0, t.s1]) if (s > s0 + 1e-9 && s < s1 - 1e-9) cuts.push(s);
  cuts.sort((p, q) => p - q);
  const out = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const p = cuts[i], q = cuts[i + 1], mid = (p + q) / 2;
    const t = g.tiles.find((tt) => mid >= tt.s0 && mid <= tt.s1);
    const at = (s) => t.hUp + (t.hDn - t.hUp) * (s - t.up) / (t.dn - t.up);
    const tp = (p - s0) * Q, tq = (q - s0) * Q;
    const pt = (u) => [A[0] + (B[0] - A[0]) * u, A[1] + (B[1] - A[1]) * u];
    out.push({ a: pt(tp), b: pt(tq), t0: tp, t1: tq, h0: at(p), h1: at(q) });
  }
  return out;
}

/** A course cell's side against a neighbour that does not carry on its courses (and no skirt of its own): cheek or closing riser. */
function closeAgainst(meshOf, tiles, course, side, segsOf, nx, nz, continues) {
  const [dx, dz] = side;
  const cellDx = Math.floor(nx / Q) - course.x, cellDz = Math.floor(nz / Q) - course.z;
  if (cellDx === 0 && cellDz === 0) return;            // inside the cell: the tiles are continuous
  if (continues(course, cellDx, cellDz)) return;       // the next cell carries on the same courses
  const g = courseGeometry(course);
  const m = meshOf(tiles, course.mat * TONES + 1);
  const sAxisSide = course.alongX ? dx !== 0 : dz !== 0;
  const outward = [dx, 0, dz];
  if (sAxisSide) {
    // Uphill end: the neighbour lies on the plane, the tile edge lip/2 under it: a closing riser facing downhill.
    const along = course.alongX ? dx : dz;
    if (along !== -g.down) return;                      // the downhill end: the riser already spans the plane
    const lip2 = course.lip / 2;
    for (const s of segsOf()) band(m, s.a, s.b, s.h0, s.h1, s.h0 + lip2, s.h1 + lip2, course.alongX ? [g.down, 0, 0] : [0, 0, g.down]);
    return;
  }
  // A w side: the cheek between the sawtooth and the plane line (the neighbour's edge).
  for (const s of segsOf()) {
    const p0 = planeAt(course, s.a), p1 = planeAt(course, s.b);
    band(m, s.a, s.b, p0, p1, s.h0, s.h1, outward);
    band(m, s.a, s.b, s.h0, s.h1, p0, p1, outward);
  }
}

/** The course cell's plane at a horizontal point. */
function planeAt(course, p) {
  const s = course.alongX ? p[0] - course.x : p[1] - course.z;
  return course.h00 + course.slope * s;
}
