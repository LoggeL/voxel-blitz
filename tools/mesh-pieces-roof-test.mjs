// Roof rule of the mesh pieces (package R1, public/js/engine/mesh-pieces/roofs.js): picture vs collision, closed seams,
// listed skips, materials and tiers.
//   node tools/mesh-pieces-roof-test.mjs
// Checks (plan _meta/bldg-study/plan.md, sections 5 and 12 R1):
//   - St. Aldric (the village site module, both tiers): every roof instance A mean <= 0.05 m, A p95 <= 0.25 m, B holes
//     (no triangle within 0.125 m of a replaced face) <= 0.5 %, none beyond 0.25 m (gate G1, uncapped, per instance);
//   - no open seam: no boundary edge of the roof skin runs 2-40 mm from another piece triangle (a crack, a missing riser,
//     a hairline at eaves and ridges); edges that meet exactly or with the 0.5 mm inward nudge count as closed;
//   - every roof cell of the site is covered or lies in a component listed in `stats.roofSkipped` (with its reason);
//   - corrugated steel (the Copperhead mill, redrock) through the same rule: sheet courses, G1, closed seams;
//   - 'planes' tier: no tile courses, far fewer triangles, the same covered cells.
import assert from 'node:assert/strict';
import { createMapState } from '../shared/worlddata.js';
import { AIR, TERRACOTTA_ROOF, CORRUGATED_STEEL } from '../shared/world/blocks.js';
import { BOX as VILLAGE_BOX } from '../shared/world/frontier-sites/shapes/village.js';
import { BOX as MINE_BOX } from '../shared/world/redrock-sites/shapes/mine.js';
import { buildMeshPieces, MeshPieces, Builder, STRIDE } from '../public/js/engine/mesh-pieces/index.js';
import { drain } from '../public/js/engine/mesh-pieces/geometry.js';
import { roofSkins, ROOFING, ROOF_IDS } from '../public/js/engine/mesh-pieces/roofs.js';
import { measureDeviation, violations } from './mesh-pieces-deviation.mjs';

const t0 = performance.now();
const isRoof = (c) => c.group.split('@')[0] === 'roof';

/** Closest squared distance from point p to triangle abc (Ericson). */
function triDistSq(p, a, b, c) {
  const sub = (u, v) => [u[0] - v[0], u[1] - v[1], u[2] - v[2]], dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a);
  const d1 = dot(ab, ap), d2 = dot(ac, ap);
  let q;
  if (d1 <= 0 && d2 <= 0) q = a;
  else {
    const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
    const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp);
    const vc = d1 * d4 - d3 * d2, vb = d5 * d2 - d1 * d6, va = d3 * d6 - d5 * d4;
    const at = (s, t) => [a[0] + ab[0] * s + ac[0] * t, a[1] + ab[1] * s + ac[1] * t, a[2] + ab[2] * s + ac[2] * t];
    if (d3 >= 0 && d4 <= d3) q = b;
    else if (d6 >= 0 && d5 <= d6) q = c;
    else if (vc <= 0 && d1 >= 0 && d3 <= 0) q = at(d1 / (d1 - d3), 0);
    else if (vb <= 0 && d2 >= 0 && d6 <= 0) q = at(0, d2 / (d2 - d6));
    else if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const s = (d4 - d3) / ((d4 - d3) + (d5 - d6)); q = [b[0] + (c[0] - b[0]) * s, b[1] + (c[1] - b[1]) * s, b[2] + (c[2] - b[2]) * s]; }
    else { const den = 1 / (va + vb + vc); q = at(vb * den, vc * den); }
  }
  const d = sub(p, q);
  return dot(d, d);
}

/**
 * Open seams in the roof skin of a set of piece cells: boundary edges of upward faces (tiles and planes; used by one
 * triangle after welding at 1e-5 m, at least 8 cm long) whose midpoint lies 2-40 mm from the nearest other triangle. A seam that closes (shared edges, T-junctions, the 0.5 mm
 * inward nudge of skirts) reads under 2 mm; a real open edge (an eave, a skirt foot) has nothing within 40 mm.
 * An edge on a 0.25 m lattice plane beside a solid voxel that carries no piece (a wall, a tower) is closed by that voxel's
 * own face. Returns { open, gaps, examples }.
 */
function openSeams(cells, world, store) {
  const voxelAt = (x, y, z) => {
    const cx = Math.floor(x), cy = Math.floor(y), cz = Math.floor(z);
    if (world.getBlock(cx, cy, cz) === AIR || store.pieceAt(cx, cy, cz)) return false;
    const shape = world.shapeAt(cx, cy, cz);
    if (!shape) return true;
    const f = (v) => Math.min(shape.res - 1, Math.floor((v - Math.floor(v)) * shape.res));
    return shape.cells[f(x) + shape.res * (f(y) + shape.res * f(z))] !== 0;
  };
  const onPlane = (v) => Math.abs(v * 4 - Math.round(v * 4)) < 2e-3;
  const verts = new Map(), pos = [], tris = [];
  const id = (x, y, z) => {
    const k = `${Math.round(x * 1e5)},${Math.round(y * 1e5)},${Math.round(z * 1e5)}`;
    let i = verts.get(k);
    if (i === undefined) { i = pos.length; verts.set(k, i); pos.push([x, y, z]); }
    return i;
  };
  for (const c of cells) {
    for (let t = 0; t < c.i.length; t += 3) {
      const tri = [0, 1, 2].map((j) => { const o = c.i[t + j] * STRIDE; return id(c.v[o], c.v[o + 1], c.v[o + 2]); });
      if (tri[0] !== tri[1] && tri[1] !== tri[2] && tri[0] !== tri[2]) { tri.up = c.v[c.i[t] * STRIDE + 4] > 0.3; tris.push(tri); }
    }
  }
  const edges = new Map();
  tris.forEach((tri, n) => {
    for (let j = 0; j < 3; j++) {
      const a = tri[j], b = tri[(j + 1) % 3], k = a < b ? `${a},${b}` : `${b},${a}`;
      const e = edges.get(k);
      if (e) e.count++; else edges.set(k, { a, b, count: 1, up: tri.up });
    }
  });
  const B = 0.25, buckets = new Map(), bk = (x, y, z) => `${x},${y},${z}`;
  tris.forEach((tri, n) => {
    const lo = [0, 1, 2].map((a) => Math.floor(Math.min(...tri.map((i) => pos[i][a])) / B));
    const hi = [0, 1, 2].map((a) => Math.floor(Math.max(...tri.map((i) => pos[i][a])) / B));
    for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) {
      const list = buckets.get(bk(x, y, z));
      if (list) list.push(n); else buckets.set(bk(x, y, z), [n]);
    }
  });
  let open = 0, gaps = 0;
  const examples = [];
  for (const e of edges.values()) {
    if (e.count !== 1 || !e.up) continue;
    open++;
    const pa = pos[e.a], pb = pos[e.b], len = Math.hypot(pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]);
    if (len < 0.08) continue;                                // a perpendicular face at its end lies within len/2
    // A level edge on the 0.25 m lattice is a skirt foot: the voxel underside of the tile run continues it.
    const onLattice = (v) => Math.abs(v * 4 - Math.round(v * 4)) < 1e-4;
    if (Math.abs(pa[1] - pb[1]) < 1e-6 && onLattice(pa[1])) continue;
    for (const t of len > 0.2 ? [0.25, 0.5, 0.75] : [0.5]) {
      const p = [pa[0] + (pb[0] - pa[0]) * t, pa[1] + (pb[1] - pa[1]) * t, pa[2] + (pb[2] - pa[2]) * t];
      let best = Infinity;
      const c0 = p.map((v) => Math.floor(v / B));
      for (let x = c0[0] - 1; x <= c0[0] + 1; x++) for (let y = c0[1] - 1; y <= c0[1] + 1; y++) for (let z = c0[2] - 1; z <= c0[2] + 1; z++) {
        for (const n of buckets.get(bk(x, y, z)) ?? []) {
          const tri = tris[n];
          if (tri.includes(e.a) && tri.includes(e.b)) continue;     // the edge's own triangle
          best = Math.min(best, triDistSq(p, pos[tri[0]], pos[tri[1]], pos[tri[2]]));
        }
      }
      const d = Math.sqrt(best);
      const byVoxel = [0, 2].some((a) => onPlane(pa[a]) && onPlane(pb[a]) && Math.abs(pa[a] - pb[a]) < 2e-3
        && [-0.01, 0.01].some((o) => { const q = [...p]; q[a] = Math.round(p[a] * 4) / 4 + o; q[1] += 0.005; return voxelAt(...q); }));
      if (d > 0.002 && d < 0.04 && !byVoxel) {
        gaps++;
        if (examples.length < (globalThis.EXN ?? 5)) examples.push({ at: p.map((v) => +v.toFixed(3)), d: +d.toFixed(4), a: pa.map((v) => +v.toFixed(4)), b: pb.map((v) => +v.toFixed(4)) });
        break;
      }
    }
  }
  return { open, gaps, examples };
}

/** Gate rows of every roof instance of a store (`strictA`: the R1 acceptance of St. Aldric, A mean <= 0.05 m). */
function gateRoofs(label, world, store, strictA) {
  const result = measureDeviation({ world, store, keep: isRoof });
  const names = Object.keys(result.instances);
  assert.ok(names.length > 0, `${label}: roof instances measured`);
  for (const name of names) {
    const g = result.instances[name];
    const bad = violations(g);
    assert.deepEqual(bad, [], `${label} ${name}: gate G1 (${bad.join('; ')})`);
    if (strictA) assert.ok(g.A.mean <= 0.05, `${label} ${name}: A mean ${g.A.mean.toFixed(3)} <= 0.05`);
  }
  return result;
}

// ---------------------------------------------------------------- St. Aldric
const frontier = createMapState('frontier');
const full = buildMeshPieces(frontier, 'frontier', { only: ['frontier-village'] });
const planes = buildMeshPieces(frontier, 'frontier', { only: ['frontier-village'], tier: 'planes' });
const roofCells = (store) => [...store.cells.values()].filter(isRoof);
const fullRoofs = roofCells(full), planeRoofs = roofCells(planes);
assert.ok(fullRoofs.length > 1000, `St. Aldric: the roofs are covered (${fullRoofs.length} cells)`);

const fullRows = gateRoofs('St. Aldric full', frontier, full, true);
gateRoofs('St. Aldric planes', frontier, planes, false);

for (const [label, cells] of [['full', fullRoofs], ['planes', planeRoofs]]) {
  const seams = openSeams(cells, frontier, label === 'full' ? full : planes);
  assert.equal(seams.gaps, 0, `St. Aldric ${label}: no open seam (${seams.gaps} of ${seams.open} boundary edges, e.g. ${JSON.stringify(seams.examples)})`);
}

// Tiers: planes carry no tile courses, fewer triangles, the same cells.
assert.ok(full.stats.roofParts.tiles > 0 && planes.stats.roofParts.tiles === 0, 'tile courses only on the full tier');
assert.ok(planes.stats.tris < full.stats.tris * 0.6, `planes are much lighter (${planes.stats.tris} vs ${full.stats.tris} tris)`);
assert.deepEqual(planeRoofs.map((c) => `${c.x},${c.y},${c.z}`).sort(), fullRoofs.map((c) => `${c.x},${c.y},${c.z}`).sort(), 'both tiers cover the same roof cells');

// Wounds: a covered cell hides its boundary faces only where they were open to the air when the pieces were made, so
// destroying the next cell of the same course (same shape, side by side) shows that cell's voxel side, not a hole.
{
  let pairs = 0;
  for (const c of fullRoofs) {
    for (const [f, dx, dz] of [[0, 1, 0], [1, -1, 0], [4, 0, 1], [5, 0, -1]]) {
      const n = full.pieceAt(c.x + dx, c.y, c.z + dz);
      if (!n || !isRoof(n) || !c.shape || !n.shape || c.shape.cells.join() !== n.shape.cells.join()) continue;
      const cells = c.shape.cells, at = (i, j, k) => cells[(dx ? i : j) + 4 * (k + 4 * (dx ? j : i))];
      let uniform = true;                                     // the profile is the same on both faces of the boundary
      for (let j = 0; j < 4 && uniform; j++) for (let k = 0; k < 4; k++) if (at(0, j, k) !== at(3, j, k)) { uniform = false; break; }
      if (!uniform) continue;
      pairs++;
      assert.equal((c.skip.faces >> f) & 1, 0, `St. Aldric: ${c.x},${c.y},${c.z} keeps its voxel side toward the next course cell`);
    }
  }
  assert.ok(pairs > 500, `course neighbours checked (${pairs})`);
}

// Nothing skipped silently: every shaped roof cell with an open tile top is covered by a roof or lies in a listed component.
{
  const Q = 4;
  let candidates = 0;
  const solid = (gx, gy, gz) => {
    const x = gx >> 2, y = gy >> 2, z = gz >> 2, id = frontier.getBlock(x, y, z);
    if (id === AIR) return false;
    const s = frontier.shapeAt(x, y, z);
    return !s || s.cells[(gx & 3) + Q * ((gy & 3) + Q * (gz & 3))] !== 0;
  };
  for (let cz = VILLAGE_BOX.z0 >> 4; cz <= VILLAGE_BOX.z1 >> 4; cz++) for (let cx = VILLAGE_BOX.x0 >> 4; cx <= VILLAGE_BOX.x1 >> 4; cx++) {
    frontier.shapesIn(cx, cz, (x, y, z, shape) => {
      if (x < VILLAGE_BOX.x0 || x > VILLAGE_BOX.x1 || z < VILLAGE_BOX.z0 || z > VILLAGE_BOX.z1 || shape.res !== Q) return;
      const piece = full.pieceAt(x, y, z);
      if (piece && !isRoof(piece)) return;                   // the spire, the well: another rule's cells
      const id = frontier.getBlock(x, y, z), ridge = ROOFING[id]?.ridge ?? [];
      const tile = (m) => ROOF_IDS.includes(m) || ridge.includes(m);
      if (!shape.cells.some((m) => ROOF_IDS.includes(m))) return;
      for (let iz = 0; iz < Q; iz++) for (let ix = 0; ix < Q; ix++) {
        let iy = Q - 1;
        while (iy >= 0 && !shape.cells[ix + Q * (iy + Q * iz)]) iy--;
        if (iy >= 0 && tile(shape.cells[ix + Q * (iy + Q * iz)]) && !solid(x * Q + ix, y * Q + iy + 1, z * Q + iz)) { candidates++; return; }
      }
    });
  }
  const skipped = full.stats.roofSkipped ?? [];
  for (const s of skipped) assert.ok(s.reason && s.group && s.cells > 0, `a listed skip names its component and reason (${JSON.stringify(s)})`);
  const listed = skipped.reduce((a, s) => a + s.cells, 0);
  assert.equal(fullRoofs.length + listed, candidates, `every roof cell is covered (${fullRoofs.length}) or listed (${listed} in ${skipped.length} components)`);
}

// ---------------------------------------------------------------- corrugated steel: the Copperhead mill
const redrock = createMapState('redrock');
const mill = {};
for (const tier of ['full', 'planes']) {
  const store = new MeshPieces(redrock.dimensions);
  const b = new Builder(redrock, store);
  b.group = 'roof';
  drain(roofSkins(b, MINE_BOX, { courses: tier === 'full' }));
  b.finish();
  mill[tier] = store;
  const cells = [...store.cells.values()];
  assert.ok(cells.some((c) => c.id === CORRUGATED_STEEL), `mill ${tier}: corrugated roof cells covered`);
  gateRoofs(`mill ${tier}`, redrock, store, false);
  const seams = openSeams(cells, redrock, store);
  assert.equal(seams.gaps, 0, `mill ${tier}: no open seam (${seams.gaps}, e.g. ${JSON.stringify(seams.examples)})`);
}
assert.ok(mill.full.stats.roofKinds.course > 0 && mill.full.stats.roofParts.tiles > 0, 'mill: corrugated sheets laid as courses');
assert.ok(ROOFING[TERRACOTTA_ROOF].course < ROOFING[CORRUGATED_STEEL].course, 'per-material course spacing (tile courses are shorter than sheets)');

const row = (g) => `A ${g.A.mean.toFixed(3)}/${g.A.p95.toFixed(3)} B holes ${(g.B.holeShare * 100).toFixed(2)} % max ${g.B.max.toFixed(3)}`;
console.log(`St. Aldric roofs: ${fullRoofs.length} cells, ${fullRows.groups.roof.tris} tris full / ${planes.stats.tris} planes, ${row(fullRows.groups.roof)}; `
  + `skipped ${full.stats.roofSkipped?.length ?? 0} components; mill ${mill.full.stats.tris} tris`);
console.log(`mesh-pieces-roof-test: ok (${((performance.now() - t0) / 1000).toFixed(1)} s)`);
