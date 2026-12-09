// Gate G1 of the mesh pieces: the picture may not disagree with the collision (plan section 5, tools/mesh-pieces-deviation.mjs).
//   node tools/mesh-pieces-deviation-test.mjs [frontier|redrock|all] [--site id] [--group id] [--tier full|planes]
//        [--by class|instance] [--lane] [--root dir]
// Per piece group and per direction, uncapped, never pooled:
//   A (picture -> collision) mean <= 0.125 m and p95 <= 0.25 m;
//   B (replaced collision face -> picture) holes (no triangle within 0.125 m) <= 0.5 % and none beyond 0.25 m.
// Exit 0: every measured group is within the gate. Exit 1: a gate is violated (the table names group and row; retune the
// twin or drop the group, never loosen the gate). Exit 2: bad arguments, or the filter matched no piece.
// A whole-map run must also finish its measurement within 90 s.
// First the gate machinery is checked on a flat fixture (a plane over a slab: exact, close, far, holes), so a passing
// run means the numbers are real.
import { parseArgs } from 'node:util';
import { resolve } from 'node:path';
import {
  CLI_OPTIONS, CollisionLattice, GATES, Q, TriangleIndex, checkOptions, collectTriangles, formatTable, judge, loadTree, mapsFrom, measureDeviation,
  measureMaps, siteOf, stat, violations,
} from './mesh-pieces-deviation.mjs';

const failures = [];
const check = (ok, message) => { if (!ok) failures.push(message); };
const MAP_SECONDS = 90;

// ---------------------------------------------------------------- the machinery on a fixture

/** A slab of cells (x, z in 2..9, y 0) with a top face at y = 1; pieces draw it as triangles at `lift` above it. */
function fixture({ lift = 0, covered = () => true, tilt = 0 }) {
  const world = {
    dimensions: { sx: 16, sy: 8, sz: 16 },
    getBlock: (x, y, z) => (y === 0 && x >= 2 && x <= 9 && z >= 2 && z <= 9 ? 1 : 0),
    shapeAt: () => null,
  };
  const cells = new Map();
  for (let z = 2; z <= 9; z++) for (let x = 2; x <= 9; x++) {
    const rim = covered(x, z) ? [0, 1] : [0, 0.05];                     // an uncovered cell keeps a stamp-sized triangle
    const y = (px, pz) => 1 + lift + tilt * (px + pz - 4);
    const corners = [[x, z], [x + rim[1], z], [x + rim[1], z + rim[1]], [x, z + rim[1]]];
    const v = new Float32Array(4 * 10);
    corners.forEach(([px, pz], k) => v.set([px, y(px, pz), pz, 0, 1, 0, 0, 0, 1, 1], k * 10));
    cells.set(`${x},${z}`, { x, y: 0, z, v, i: Uint16Array.from([0, 3, 2, 0, 2, 1]), group: 'plane', skip: { faces: 4, inner: 0 } });
  }
  return { world, store: { cells } };
}
const gate = (options) => {
  const { world, store } = fixture(options);
  const result = measureDeviation({ world, store, sampling: 'dense' });
  return { result, group: result.groups.plane, bad: violations(result.groups.plane) };
};

const exact = gate({});
check(exact.group.A.mean < 1e-6 && exact.group.B.max < 1e-6 && !exact.bad.length, `fixture: exact plane must pass, got ${exact.bad.join('; ')}`);
check(exact.group.B.n === 64 * 16 && exact.result.tris === 128, `fixture: ${exact.group.B.n} B samples, ${exact.result.tris} triangles`);
const near = gate({ lift: 0.06 });
check(!near.bad.length && Math.abs(near.group.A.mean - 0.06) < 1e-3, `fixture: a plane 0.06 m off must pass, got ${near.bad.join('; ')}`);
const far = gate({ lift: 0.3 });
check(far.bad.some((m) => m.startsWith('A mean')) && far.bad.some((m) => m.startsWith('B holes')), `fixture: a plane 0.3 m off must fail A mean and B holes, got ${far.bad.join('; ')}`);
const thin = gate({ lift: 0.2 });                                                  // past the mean and hole rows, inside p95 and max
check(thin.bad.some((m) => m.startsWith('A mean')) && thin.bad.some((m) => m.startsWith('B holes'))
  && !thin.bad.some((m) => m.startsWith('A p95') || m.startsWith('B max')), `fixture: 0.2 m off breaks A mean and the hole share only, got ${thin.bad.join('; ')}`);
const holes = gate({ covered: (x) => x < 5 });                                      // the right 5/8 of the faces have no picture
check(holes.group.B.holeShare > 0.5 && holes.bad.some((m) => m.startsWith('B holes')) && holes.bad.some((m) => m.startsWith('B max')),
  `fixture: faces without a triangle must fail B holes and max, got ${holes.bad.join('; ')}`);
check(holes.group.A.mean < 1e-6, 'fixture: holes in the picture leave direction A at zero');
const tilted = gate({ tilt: 0.01 });                                                // up to 0.16 m over the 8 m slab
check(tilted.group.A.max > 0.1 && tilted.group.A.p95 < GATES.A.p95, `fixture: a tilted plane reads its slope (max ${tilted.group.A.max.toFixed(3)})`);
check(stat([0.1, 0.2, 0.3, 0.4, 0.5]).p95 === 0.5 && stat([]) === null, 'stat: p95 index is floor(0.95 n)');
check(judge({ groups: { a: exact.group, b: far.group } }).failed.join() === 'b', 'judge: names the failed group only');
const boxes = { all: { x0: 0, x1: 767, y0: 1, y1: 79, z0: 0, z1: 767 }, small: { x0: 10, x1: 20, y0: 1, y1: 79, z0: 10, z1: 20 } };
check(siteOf(boxes, 15, 5, 15) === 'small' && siteOf(boxes, 100, 5, 100) === 'all' && siteOf(boxes, 15, 90, 15) === null, 'siteOf: the smallest box wins');

// ---------------------------------------------------------------- the searches against brute force

// Random cells (plain and shaped), random triangles and points: the two nearest-neighbour searches of the tool
// (shell search with early exit, bucket rings with early exit) must equal an exhaustive scan.
{
  let seed = 0x9e3779b9;
  const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const dims = { sx: 10, sy: 6, sz: 10 }, cap = 2;
  const blocks = new Map(), shapes = new Map();
  for (let z = 0; z < dims.sz; z++) for (let y = 0; y < dims.sy; y++) for (let x = 0; x < dims.sx; x++) {
    if (rnd() > 0.3) continue;
    blocks.set(`${x},${y},${z}`, 1 + (rnd() * 5 | 0));
    if (rnd() < 0.5) shapes.set(`${x},${y},${z}`, { res: 4, cells: Uint8Array.from({ length: 64 }, () => (rnd() < 0.4 ? 1 : 0)) });
  }
  const world = { dimensions: dims, getBlock: (x, y, z) => blocks.get(`${x},${y},${z}`) ?? 0, shapeAt: (x, y, z) => shapes.get(`${x},${y},${z}`) ?? null };
  const lattice = new CollisionLattice(world, 0);
  const pad = Math.ceil(cap * Q) + 2;
  const brute = (px, py, pz) => {
    const state = lattice.solid(Math.floor(px * Q), Math.floor(py * Q), Math.floor(pz * Q));
    let best = cap;
    for (let gz = -pad; gz < dims.sz * Q + pad; gz++) for (let gy = -pad; gy < dims.sy * Q + pad; gy++) for (let gx = -pad; gx < dims.sx * Q + pad; gx++) {
      if (lattice.solid(gx, gy, gz) === state) continue;
      const d = Math.hypot(Math.max(gx / Q - px, 0, px - (gx + 1) / Q), Math.max(gy / Q - py, 0, py - (gy + 1) / Q), Math.max(gz / Q - pz, 0, pz - (gz + 1) / Q));
      if (d < best) best = d;
    }
    return best;
  };
  const cells = [{ v: new Float32Array(300 * 3 * 10), i: new Uint32Array(300 * 3) }];
  for (let k = 0; k < 300; k++) {
    const c = [rnd() * dims.sx, rnd() * dims.sy, rnd() * dims.sz], size = 0.1 + rnd() * 3;
    for (let j = 0; j < 3; j++) {
      cells[0].v.set([c[0] + (rnd() - 0.5) * size, c[1] + (rnd() - 0.5) * size, c[2] + (rnd() - 0.5) * size], (k * 3 + j) * 10);
      cells[0].i[k * 3 + j] = k * 3 + j;
    }
  }
  const { tris, count } = collectTriangles(cells, 10);
  const index = new TriangleIndex(tris, count);
  const segment = (p, a, b) => {
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], ap = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
    const t = Math.max(0, Math.min(1, (ab[0] * ap[0] + ab[1] * ap[1] + ab[2] * ap[2]) / (ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2 || 1)));
    return Math.hypot(p[0] - a[0] - ab[0] * t, p[1] - a[1] - ab[1] * t, p[2] - a[2] - ab[2] * t);
  };
  const bruteTriangle = (p) => {
    let best = cap;
    for (let t = 0; t < count; t++) {
      const [a, b, c] = [0, 1, 2].map((k) => [tris[t * 9 + k * 3], tris[t * 9 + k * 3 + 1], tris[t * 9 + k * 3 + 2]]);
      let d = Math.min(segment(p, a, b), segment(p, b, c), segment(p, c, a));
      const n = [(b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])];
      const nn = Math.hypot(...n);
      if (nn > 1e-12) {                                               // inside the triangle's prism: the plane distance
        const q = [p[0] - a[0], p[1] - a[1], p[2] - a[2]], h = (q[0] * n[0] + q[1] * n[1] + q[2] * n[2]) / nn;
        const f = [q[0] - h * n[0] / nn, q[1] - h * n[1] / nn, q[2] - h * n[2] / nn];
        const side = (u, w) => { const x = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; return x[0] * n[0] + x[1] * n[1] + x[2] * n[2]; };
        const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], bc = [c[0] - b[0], c[1] - b[1], c[2] - b[2]], ca = [a[0] - c[0], a[1] - c[1], a[2] - c[2]];
        const fb = [f[0] - ab[0], f[1] - ab[1], f[2] - ab[2]], fc = [f[0] - ab[0] - bc[0], f[1] - ab[1] - bc[1], f[2] - ab[2] - bc[2]];
        if (side(ab, f) >= 0 && side(bc, fb) >= 0 && side(ca, fc) >= 0) d = Math.min(d, Math.abs(h));
      }
      if (d < best) best = d;
    }
    return best;
  };
  let worstA = 0, worstB = 0;
  for (let k = 0; k < 120; k++) {
    const p = [rnd() * dims.sx, rnd() * dims.sy, rnd() * dims.sz];
    worstA = Math.max(worstA, Math.abs(lattice.surfaceDistance(p[0], p[1], p[2], cap) - brute(p[0], p[1], p[2])));
    worstB = Math.max(worstB, Math.abs(index.nearest(p[0], p[1], p[2], cap) - bruteTriangle(p)));
  }
  check(worstA < 1e-9, `surface search differs from the exhaustive scan by ${worstA}`);
  check(worstB < 1e-6, `triangle search differs from the exhaustive scan by ${worstB}`);
}

// ---------------------------------------------------------------- the maps

const { values: args, positionals } = parseArgs({ options: CLI_OPTIONS, allowPositionals: true });
let exit = 0;
if (failures.length) {
  console.log(`gate machinery: ${failures.length} problems\n  ${failures.join('\n  ')}`);
  process.exit(2);
}
console.log('gate machinery ok (flat fixture: exact, near, far, holes, tilt; both searches equal an exhaustive scan)');

try {
  const { cap, only, sampling, search } = checkOptions(args);
  const tree = await loadTree(resolve(args.root));
  let measured = 0;
  for await (const result of measureMaps(tree, mapsFrom(positionals), { site: args.site, group: args.group, tier: args.tier, only, cap, sampling, search })) {
    const map = result.map;
    if (!Object.keys(result.groups).length) {
      console.log(`${map}: no piece${args.site || args.group ? ' matches the filter' : 's (all off)'}`);
      continue;
    }
    measured++;
    console.log(formatTable(result, args.by));
    const verdict = judge(result, args.by);
    if (!verdict.pass) exit = 1;
    if (!args.site && !args.group && result.timing.measureMs > MAP_SECONDS * 1000) {
      console.log(`${map}: measuring took ${(result.timing.measureMs / 1000).toFixed(0)} s, over ${MAP_SECONDS} s`);
      exit = 1;
    }
  }
  if ((args.site || args.group) && !measured) { console.log('the filter matched no piece on any map'); exit = 2; }
} catch (error) {
  console.log(error.message ?? error);
  exit = 2;
}
console.log(exit === 0 ? 'mesh-pieces-deviation-test: ok' : exit === 1 ? 'mesh-pieces-deviation-test: GATE G1 VIOLATED' : 'mesh-pieces-deviation-test: not run');
process.exit(exit);
