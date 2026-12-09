// Revolve rule of the mesh pieces (public/js/engine/mesh-pieces/revolve.js, plan _meta/bldg-study/plan.md package R2).
//   node tools/mesh-pieces-revolve-test.mjs           fixtures + St. Aldric
//   node tools/mesh-pieces-revolve-test.mjs --print   also the table of every row
//
// Fixtures: a square hollow spire, a round silo shell with a dome, a thin-walled tank with a conical roof and a
// cooling tower shell (open top and bottom). Each is authored once as a `revolve` part, its collision twin rasterised
// the way shared/world/lattice-parts.js does it (checked against that module for the round ones), and then drawn two
// ways: by the ring-stack rule from the twin's cells alone, and by `drawParts` from the part. Both must pass gate G1
// (tools/mesh-pieces-deviation.mjs, per group and direction), the rule must find the right variant, and its fitted
// outline must follow the authored one (a smooth twin gives a smooth body, not a staircase).
// St. Aldric: spire and well come from the cells (no coordinates beyond where to look), pass G1 in both tiers, and the
// same pieces come out of a wider search box and of a well found without its layer.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createMapState } from '../shared/worlddata.js';
import { AIR, STONE, TERRACOTTA_ROOF, METAL, RUST, CONCRETE } from '../shared/world/blocks.js';
import { createShape } from '../shared/world/voxel-shapes.js';
import { Builder, MeshPieces, buildMeshPieces } from '../public/js/engine/mesh-pieces/index.js';
import { drawParts, fitProfile, insideRevolve, normalizeRevolve, offsetInward, ringStacks, spire, well } from '../public/js/engine/mesh-pieces/revolve.js';
import { measureDeviation, violations } from './mesh-pieces-deviation.mjs';

const PRINT = process.argv.includes('--print');
const Q = 4;
const rows = [];
const failures = [];

// ---------------------------------------------------------------- helpers

/** The twin of revolve parts as lattice-parts.js rasterises it: a sub-voxel is solid when its centre is inside (grain 2: the centre of its 0.5 m block). */
function rasterise(part, idAt) {
  const p = normalizeRevolve(part);
  const widest = Math.max(...p.profile.map((q) => q[0]));
  const lo = p.y0 + p.profile[0][1], hi = p.y0 + p.profile[p.profile.length - 1][1];
  const g = p.grain;
  const cells = new Map();
  for (let y = Math.floor(lo); y <= Math.floor(hi - 1e-9); y++) {
    for (let z = Math.floor(p.axis[1] - widest); z <= Math.floor(p.axis[1] + widest - 1e-9); z++) {
      for (let x = Math.floor(p.axis[0] - widest); x <= Math.floor(p.axis[0] + widest - 1e-9); x++) {
        const id = idAt(x, y, z);
        if (!id || !p.ids.includes(id)) continue;
        const mask = new Uint8Array(64);
        let n = 0;
        for (let iz = 0; iz < Q; iz++) for (let iy = 0; iy < Q; iy++) for (let ix = 0; ix < Q; ix++) {
          const at = (c, i) => c + (Math.floor(i / g) + 0.5) * g / Q;
          if (insideRevolve(p, at(x, ix), at(y, iy), at(z, iz))) { mask[ix + Q * (iy + Q * iz)] = 1; n++; }
        }
        if (n) cells.set(`${x},${y},${z}`, { x, y, z, id, mask, count: n });
      }
    }
  }
  return cells;
}

/** A small world: a stone ground slab at y 9 and the twins of the given parts on it (full cells stay plain; `refused` cells stay whole cubes). */
function fixtureWorld(parts, refused = new Set()) {
  const sx = 64, sy = 40, sz = 64;
  const blocks = new Map(), shapes = new Map();
  const key = (x, y, z) => `${x},${y},${z}`;
  for (const part of parts) {
    for (const cell of rasterise(part, () => [part.id].flat()[0]).values()) {
      if (cell.count === 64 || refused.has(key(cell.x, cell.y, cell.z))) { blocks.set(key(cell.x, cell.y, cell.z), cell.id); continue; }
      const grid = new Uint8Array(64);
      for (let i = 0; i < 64; i++) if (cell.mask[i]) grid[i] = cell.id;
      blocks.set(key(cell.x, cell.y, cell.z), cell.id);
      shapes.set(key(cell.x, cell.y, cell.z), createShape(Q, grid));
    }
  }
  const getBlock = (x, y, z) => {
    if (x < 0 || y < 0 || z < 0 || x >= sx || y >= sy || z >= sz) return AIR;
    if (y === 9) return STONE;
    return blocks.get(key(x, y, z)) ?? AIR;
  };
  const shapeAt = (x, y, z) => shapes.get(key(x, y, z)) ?? null;
  const shapesIn = (cx, cz, visit) => {
    for (const [k, shape] of shapes) {
      const [x, y, z] = k.split(',').map(Number);
      if (x >> 4 === cx && z >> 4 === cz) visit(x, y, z, shape);
    }
  };
  return { getBlock, shapeAt, shapesIn, dimensions: { sx, sy, sz } };
}

/** Gate G1 of one group: records the row (and, when gated, a violation as a failure). */
async function gate(name, world, store, group, gated = true) {
  const res = measureDeviation({ world, store, keep: (c) => c.group.split('@')[0] === group });
  const g = res.groups[group];
  assert.ok(g, `${name}: the group '${group}' has pieces`);
  const bad = violations(g);
  rows.push({ name, cells: g.cells, tris: g.tris, A: g.A, B: g.B, bad });
  if (gated && bad.length) failures.push(`${name}: ${bad.join('; ')}`);
  if (bad.length && process.env.REVOLVE_HOLES) {
    const { holes } = await import(process.env.REVOLVE_HOLES);
    for (const h of holes(world, store, group)) console.log(name, h.p.map((v) => v.toFixed(3)).join(','), 'f', h.f, h.dist);
  }
  return bad;
}

const digest = (store) => {
  const h = createHash('sha256');
  for (const k of [...store.cells.keys()].sort((a, b) => a - b)) {
    const c = store.cells.get(k);
    h.update(`${k}:${c.group}:${c.count}:`);
    h.update(Buffer.from(c.v.buffer, c.v.byteOffset, c.v.byteLength));
  }
  return h.digest('hex');
};

/** The value of profile vertices [{ y, v }] at height y (the outer side of a step). */
function profileAt(outline, y, k) {
  let best = -Infinity;
  for (let i = 0; i + 1 < outline.length; i++) {
    const a = outline[i], b = outline[i + 1];
    if (y < a.y - 1e-9 || y > b.y + 1e-9) continue;
    best = Math.max(best, b.y - a.y < 1e-9 ? Math.max(a.v[k], b.v[k]) : a.v[k] + (b.v[k] - a.v[k]) * (y - a.y) / (b.y - a.y));
  }
  return best;
}

// ---------------------------------------------------------------- unit checks

{
  // A straight stair of layer values fits one line; a 0.5 m jump stays a step.
  const ys = Array.from({ length: 16 }, (_, i) => 10 + i / 4);
  const cone = fitProfile(ys, [ys.map((y) => Math.round((4 - (y - 10) * 0.5) * 4) / 4)], 0.15);
  assert.equal(cone.length, 2, 'a quantised straight flank fits one segment');
  const step = fitProfile(ys, [ys.map((y) => (y < 12 ? 3 : 2.5))], 0.15);
  assert.ok(step.some((p, i) => i && p.y === step[i - 1].y), 'a 0.5 m jump stays a horizontal step');
  // The inner side of a shell: a vertical wall moves in by the thickness, a floor up by it.
  const inner = offsetInward([[0, 0], [3, 0], [3, 4]], 0.5);
  assert.deepEqual(inner.map(([r, y]) => [+r.toFixed(6), +y.toFixed(6)]), [[0, 0.5], [2.5, 0.5], [2.5, 4]], 'shell offset (floor and wall)');
}

// ---------------------------------------------------------------- fixtures

const FIXTURES = [
  { name: 'spire', variant: 'square', courses: true,
    part: { kind: 'revolve', section: 'square', axis: [20, 20], y0: 10, profile: [[4, 0], [0.5, 14]], thickness: 1, id: TERRACOTTA_ROOF } },
  { name: 'silo', variant: 'round',
    part: { kind: 'revolve', axis: [44, 20], y0: 10, profile: [[2.5, 0], [2.5, 9], [2, 10], [1.25, 10.75], [0, 11.25]], thickness: 0.5, id: METAL } },
  { name: 'tank', variant: 'round',
    part: { kind: 'revolve', axis: [20.5, 44.5], y0: 10, profile: [[3, 0], [3, 4], [2.5, 4.5], [0, 5]], thickness: 0.25, id: RUST } },
  { name: 'cooling', variant: 'round', grain: 1,
    part: { kind: 'revolve', axis: [44, 44], y0: 10, grain: 1, thickness: 0.5, id: CONCRETE,
      profile: Array.from({ length: 16 }, (_, i) => [4 * Math.sqrt(1 + ((i - 11) / 6) ** 2), i]) } },
];

let lattice = null;
const latticePath = new URL('../shared/world/lattice-parts.js', import.meta.url);
if (existsSync(latticePath)) lattice = await import(latticePath.href);

for (const fx of FIXTURES) {
  const part = normalizeRevolve(fx.part);
  const id = part.ids[0];
  // The twin matches lattice-parts.js, round and square sections alike.
  if (lattice) {
    const own = rasterise(fx.part, () => id);
    const theirs = lattice.rasterizeParts([fx.part], () => id).cells;
    assert.equal(theirs.size, own.size, `${fx.name}: the twin has the cells lattice-parts.js gives`);
    for (const cell of theirs.values()) {
      assert.deepEqual([...cell.mask], [...own.get(`${cell.x},${cell.y},${cell.z}`).mask], `${fx.name}: twin cell ${cell.x},${cell.y},${cell.z} as lattice-parts.js`);
    }
    const norm = lattice.normalizePart(fx.part);
    assert.deepEqual([norm.axis, norm.y0, norm.profile.map((p) => [...p]), norm.thickness, norm.grain, norm.section ?? 'round'],
      [part.axis, part.y0, part.profile, part.thickness, part.grain, part.section], `${fx.name}: snapped as lattice-parts.js`);
  }
  const world = fixtureWorld([fx.part]);
  const widest = Math.max(...part.profile.map((p) => p[0]));
  const box = {
    x0: Math.floor(part.axis[0] - widest) - 1, x1: Math.floor(part.axis[0] + widest) + 1, y0: 10, y1: 39,
    z0: Math.floor(part.axis[1] - widest) - 1, z1: Math.floor(part.axis[1] + widest) + 1,
  };
  for (const courses of fx.courses ? [true, false] : [false]) {
    const tag = `${fx.name}${fx.courses ? (courses ? ' full' : ' planes') : ''}`;
    // The rule, from the twin's cells alone.
    const store = new MeshPieces(world.dimensions);
    const b = new Builder(world, store);
    const bodies = ringStacks(b, box, { ids: [id], group: fx.name, courses });
    b.finish();
    assert.equal(bodies.length, 1, `${tag}: one stack`);
    const body = bodies[0];
    assert.equal(body.variant, fx.variant, `${tag}: the rule sees a ${fx.variant} body`);
    assert.deepEqual([body.cx, body.cz], part.axis, `${tag}: the axis from the cells`);
    assert.equal(store.stats.orphans, 0, `${tag}: every triangle has its cell`);
    assert.equal(body.fallbackLayers, 0, `${tag}: every layer fitted`);
    // Smooth: the fitted outline stays near the authored one (the twin's stair is not copied).
    const outline = body.outlines[0];
    let worst = 0;
    for (let y = part.y0 + 0.125; y < part.y0 + part.profile[part.profile.length - 1][1] - 0.25; y += 0.25) {
      const truth = (() => { let r = -1; const p = part.profile, ry = y - part.y0;
        for (let i = 0; i + 1 < p.length; i++) if (ry >= p[i][1] && ry <= p[i + 1][1]) r = Math.max(r, p[i + 1][1] === p[i][1] ? Math.max(p[i][0], p[i + 1][0]) : p[i][0] + (p[i + 1][0] - p[i][0]) * (ry - p[i][1]) / (p[i + 1][1] - p[i][1]));
        return r; })();
      for (let k = 0; k < outline[0].v.length; k++) worst = Math.max(worst, Math.abs(profileAt(outline, y, k) - truth));
    }
    assert.ok(worst <= 0.2, `${tag}: the fitted outline follows the authored one (worst ${worst.toFixed(3)} m)`);
    rows.push({ name: `${tag} outline`, info: `${outline.length} vertices, worst ${worst.toFixed(3)} m from the authored outline` });
    await gate(`${tag} rule`, world, store, fx.name);
    // Deterministic.
    const again = new MeshPieces(world.dimensions), b2 = new Builder(world, again);
    ringStacks(b2, box, { ids: [id], group: fx.name, courses });
    b2.finish();
    assert.equal(digest(again), digest(store), `${tag}: the rule is deterministic`);

    // The part, drawn from the list.
    const pstore = new MeshPieces(world.dimensions);
    const pb = new Builder(world, pstore);
    assert.equal(drawParts(pb, [fx.part, { kind: 'member', a: [0, 0, 0], b: [1, 0, 0] }], { group: fx.name, courses }), 1, `${tag}: one revolve part drawn, other kinds left alone`);
    pb.finish();
    assert.equal(pstore.stats.orphans, 0, `${tag}: every part triangle has its cell`);
    await gate(`${tag} part`, world, pstore, fx.name);
  }
}

{
  // A cell the twin could not carve (a refused put) stays a cube: the part does not cover it.
  const fx = FIXTURES.find((f) => f.name === 'tank');
  const world = fixtureWorld([fx.part], new Set(['23,11,44']));
  const store = new MeshPieces(world.dimensions), b = new Builder(world, store);
  drawParts(b, [fx.part], { group: 'tank', courses: false });
  b.finish();
  assert.ok(world.getBlock(23, 11, 44) && !world.shapeAt(23, 11, 44), 'refused fixture cell is a cube');
  assert.ok(!store.pieceAt(23, 11, 44) && store.pieceAt(23, 12, 44), 'a refused cell keeps its cube, its shaped neighbour is covered');
}

// The coarse twin lattice-parts.js gives wide bodies on request (grain 2, 0.5 m blocks; the default is 1): measured, not gated here.
{
  const fx = FIXTURES.find((f) => f.name === 'cooling');
  const coarse = { ...fx.part, grain: 2 };
  const world = fixtureWorld([coarse]);
  const box = { x0: 34, x1: 54, y0: 10, y1: 39, z0: 34, z1: 54 };
  for (const how of ['rule', 'part']) {
    const store = new MeshPieces(world.dimensions), b = new Builder(world, store);
    if (how === 'rule') ringStacks(b, box, { ids: [CONCRETE], group: 'cooling', courses: false });
    else drawParts(b, [coarse], { group: 'cooling', courses: false });
    b.finish();
    const bad = await gate(`cooling grain 2 ${how} (info)`, world, store, 'cooling', false);
    rows[rows.length - 1].info = bad.length ? `outside G1: ${bad.join('; ')}` : 'within G1';
  }
}

// ---------------------------------------------------------------- St. Aldric

const frontier = createMapState('frontier');
for (const tier of ['full', 'planes']) {
  const store = buildMeshPieces(frontier, 'frontier', { tier, only: ['spire', 'well'] });
  assert.equal(store.stats.orphans, 0, `St. Aldric ${tier}: every triangle has its cell`);
  for (const group of ['spire', 'well']) await gate(`St. Aldric ${group} ${tier}`, frontier, store, group);
}
{
  // From data: a wider search box finds the same spire; the well is found without its layer; nothing else is drawn.
  const SPIRE_BOX = { x0: 254, x1: 270, z0: 538, z1: 555, y0: 52, y1: 90 };
  const build = (fn) => { const s = new MeshPieces(frontier.dimensions), b = new Builder(frontier, s); fn(b); b.finish(); return s; };
  const a = build((b) => spire(b, SPIRE_BOX));
  const wide = build((b) => spire(b, { x0: 248, x1: 276, z0: 532, z1: 561, y0: 40, y1: 95 }));
  assert.equal(digest(wide), digest(a), 'St. Aldric spire: the same piece from a wider box (no coordinates in the rule)');
  const bodies = ringStacks(new Builder(frontier, new MeshPieces(frontier.dimensions)), SPIRE_BOX, { ids: [TERRACOTTA_ROOF], pick: 'top', minHeight: 6 });
  assert.equal(bodies[0].variant, 'square', 'St. Aldric spire: a square body');
  rows.push({ name: 'St. Aldric spire outline', info: `axis ${bodies[0].cx}, ${bodies[0].cz}, ${bodies[0].outlines.map((o) => o.length).join('+')} vertices, ${bodies[0].fallbackLayers} voxel-fallback layers` });
  const w1 = build((b) => well(b, { x: 278.5, z: 523.5, y: 34 }));
  const w2 = build((b) => well(b, { x: 278.5, z: 523.5 }));
  assert.equal(digest(w2), digest(w1), 'St. Aldric well: found without its layer');
  assert.ok([...w1.cells.values()].every((c) => c.group === 'well') && w1.cells.size >= 9, 'St. Aldric well: kerb and posts');
}

if (PRINT) {
  const f = (v) => (v === undefined ? '  -  ' : v.toFixed(3));
  for (const r of rows) {
    if (r.A || r.B) {
      console.log(`${r.name.padEnd(34)} cells ${String(r.cells).padStart(4)} tris ${String(r.tris).padStart(6)} | A mean ${f(r.A?.mean)} p95 ${f(r.A?.p95)} max ${f(r.A?.max)} | B holes ${((r.B?.holeShare ?? 0) * 100).toFixed(2)} % max ${f(r.B?.max)}${r.info ? ` | ${r.info}` : r.bad.length ? ` | ${r.bad.join('; ')}` : ''}`);
    } else console.log(`${r.name.padEnd(34)} ${r.info}`);
  }
}
assert.deepEqual(failures, [], 'every gated row passes G1');
console.log('mesh-pieces-revolve-test ok');
