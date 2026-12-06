// Lattice parts (shared/world/lattice-parts.js, public/js/engine/mesh-pieces/lattice.js; plan
// _meta/bldg-study/plan.md package R3): one parts list gives the collision twin (writeParts through the shape pass) and
// the picture (drawParts), and the two agree within gate G1.
//   node tools/lattice-parts-test.mjs          fixture: the Iron Bridge arch (IRON_ARCH) on its voxel skeleton, with
//                                              the bottom chord protected like the real pass; plus one small fixture
//                                              per part kind (tube, rope, wheel, rail, platform, revolve twin)
//   node tools/lattice-parts-test.mjs --json   the measured rows as JSON
// Checks: G1 per group and direction (tools/mesh-pieces-deviation.mjs), every covered cell holds exactly the twin,
// refused cells stay full and uncovered, triangles wound toward their normals with uvs inside one tile, same list ->
// same twin and same picture (also after a JSON round trip and with the parts in another order for the twin), two
// writeParts calls merge, distinct shapes reported.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { AIR, CONCRETE, METAL, RUST } from '../shared/world/blocks.js';
import { createShapePass } from '../shared/world/shape-pass.js';
import { IRON_ARCH, IRON_BRIDGE } from '../shared/conquest-bridge.js';
import {
  archTrussParts, normalizeParts, partsHash, rasterizeParts, shapeMask, twinCells, writeParts,
} from '../shared/world/lattice-parts.js';
import { drawParts } from '../public/js/engine/mesh-pieces/lattice.js';
import { Builder, MeshPieces } from '../public/js/engine/mesh-pieces/index.js';
import { judge, measureDeviation } from './mesh-pieces-deviation.mjs';

const JSON_OUT = process.argv.includes('--json');
const log = (...args) => { if (!JSON_OUT) console.log(...args); };

/** A plain voxel world with shapes: what the pass, the builder and the deviation tool read. */
function fixtureWorld(sx, sy, sz) {
  const blocks = new Uint8Array(sx * sy * sz), shapes = new Map();
  const inside = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < sx && y < sy && z < sz;
  const index = (x, y, z) => (y * sz + z) * sx + x;
  return {
    dimensions: { sx, sy, sz }, blocks, shapes,
    getBlock: (x, y, z) => (inside(x, y, z) ? blocks[index(x, y, z)] : AIR),
    shapeAt: (x, y, z) => (inside(x, y, z) ? shapes.get(index(x, y, z)) ?? null : null),
    setBlock(x, y, z, id) { if (!inside(x, y, z)) return; blocks[index(x, y, z)] = id; shapes.delete(index(x, y, z)); },
    setShape(x, y, z, shape) {
      const i = index(x, y, z);
      if (!shape || shape.count === shape.cells.length) shapes.delete(i); else shapes.set(i, shape);
      return true;
    },
    shapesIn(cx, cz, visit) {
      for (const [i, shape] of shapes) {
        const x = i % sx, z = Math.floor(i / sx) % sz, y = Math.floor(i / (sx * sz));
        if (x >> 4 === cx && z >> 4 === cz) visit(x, y, z, shape);
      }
    },
  };
}

const box = (world, x0, y0, z0, x1, y1, z1, id) => {
  for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) world.setBlock(x, y, z, id);
};
/** frontier-sites/kit.js line(): one cell per step of the longest axis. */
const line = (world, ax, ay, az, bx, by, bz, id) => {
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay), Math.abs(bz - az))));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    world.setBlock(Math.round(ax + (bx - ax) * t), Math.round(ay + (by - ay) * t), Math.round(az + (bz - az) * t), id);
  }
};

/** The voxel skeleton of shared/world/frontier-sites/bridge.js ironTruss() (deck and abutments simplified). */
function ironArchWorld() {
  const ARCH = IRON_ARCH, IRON = IRON_BRIDGE, y0 = IRON.deckY + 1;
  const world = fixtureWorld(ARCH.x1 + 4, y0 + ARCH.rise + 6, ARCH.zs[1] + 4);
  const archY = (x) => y0 + Math.round(ARCH.rise * Math.max(0, 1 - ((x + 0.5 - IRON.x) / ((ARCH.x1 - ARCH.x0) / 2 + 0.5)) ** 2));
  box(world, ARCH.x0 - 1, IRON.deckY, ARCH.zs[0], ARCH.x1 + 1, IRON.deckY, ARCH.zs[1], CONCRETE);      // deck slab
  for (const z of ARCH.zs) {
    for (const fx of [ARCH.x0, ARCH.x1]) box(world, fx - 1, IRON.deckY - 3, z - 1, fx + 1, y0, z + 1, CONCRETE);
    for (let x = ARCH.x0; x <= ARCH.x1; x++) {
      const a = archY(x), b = archY(Math.min(ARCH.x1, x + 1));
      box(world, x, Math.min(a, b), z, x, Math.max(a, b), z, METAL);
      world.setBlock(x, y0, z, METAL);
      if ((x - ARCH.x0) % 3 === 0) box(world, x, y0, z, x, a, z, METAL);
    }
    for (let x = ARCH.x0; x + 3 <= ARCH.x1; x += 3) {
      const up = ((x - ARCH.x0) / 3) % 2 === 0;
      line(world, x, up ? y0 : archY(x), z, x + 3, up ? archY(x + 3) : y0, z, RUST);
    }
  }
  for (let x = ARCH.x0; x <= ARCH.x1; x++) {
    const a = archY(x);
    if (a >= y0 + 7 && (x - ARCH.x0) % 3 === 0) box(world, x, a, ARCH.zs[0], x, a, ARCH.zs[1], METAL);
  }
  line(world, ARCH.x0 + 9, archY(ARCH.x0 + 9), ARCH.zs[0], ARCH.x1 - 9, archY(ARCH.x1 - 9), ARCH.zs[1], RUST);
  line(world, ARCH.x0 + 9, archY(ARCH.x0 + 9), ARCH.zs[1], ARCH.x1 - 9, archY(ARCH.x1 - 9), ARCH.zs[0], RUST);
  const crown = archY(Math.floor(IRON.x));
  box(world, Math.floor(IRON.x), crown, ARCH.zs[0], Math.floor(IRON.x), crown, ARCH.zs[1], METAL);
  return world;
}

/** The pass of a fixture world; `held(x, y, z)` emulates a protected box (refused like the real pass refuses it). */
function guardedPass(world, held = () => false) {
  const pass = createShapePass({ world, blocks: world.blocks, dimensions: world.dimensions, mapId: 'fixture' });
  const guarded = Object.create(pass);
  guarded.held = 0;
  guarded.put = (x, y, z, shape) => {
    if (held(x, y, z)) { guarded.held++; return false; }
    return pass.put(x, y, z, shape);
  };
  return guarded;
}

function twinDigest(world) {
  const h = createHash('sha256');
  for (const i of [...world.shapes.keys()].sort((a, b) => a - b)) h.update(`${i}:${world.shapes.get(i).code};`);
  return h.digest('hex').slice(0, 16);
}
function pieceDigest(store) {
  const h = createHash('sha256');
  for (const k of [...store.cells.keys()].sort((a, b) => a - b)) {
    const c = store.cells.get(k);
    h.update(`${k}:${c.group}:${c.count}:`);
    h.update(Buffer.from(c.v.buffer, c.v.byteOffset, c.v.byteLength));
    h.update(Buffer.from(c.i.buffer, c.i.byteOffset, c.i.byteLength));
  }
  return h.digest('hex').slice(0, 16);
}

/** Write the twin, draw the picture, check that they agree cell by cell. */
function build(world, parts, { held, group = 'lattice' } = {}) {
  const pass = guardedPass(world, held);
  const twin = writeParts(pass, parts);
  const store = new MeshPieces(world.dimensions);
  const b = new Builder(world, store);
  b.group = group;
  const report = {};
  const drawn = drawParts(b, parts, { report });
  b.finish();
  assert.equal(store.stats.orphans, 0, `${group}: every triangle found its cell`);
  const plan = twinCells(world, parts);
  for (const cell of store.cells.values()) {
    const at = plan.cells.get(cell.x + 4096 * (cell.z + 4096 * cell.y));
    assert.ok(at?.accepted, `${group}: covered cell ${cell.x},${cell.y},${cell.z} holds the twin`);
    assert.ok(store.intact(cell, world.shapeAt(cell.x, cell.y, cell.z), false), `${group}: a covered cell is intact as generated`);
    for (let j = 0; j < cell.count * 10; j++) assert.ok(Number.isFinite(cell.v[j]), `${group}: finite vertex data`);
    // Winding: every triangle faces where its normals point (three.js front faces are counter-clockwise), and its
    // texture coordinates stay inside one tile.
    for (let t = 0; t < cell.i.length; t += 3) {
      const at = (k, o) => cell.v[cell.i[t + k] * 10 + o];
      const e1 = [0, 1, 2].map((o) => at(1, o) - at(0, o)), e2 = [0, 1, 2].map((o) => at(2, o) - at(0, o));
      const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const s = [3, 4, 5].map((o) => at(0, o) + at(1, o) + at(2, o));
      assert.ok(n[0] * s[0] + n[1] * s[1] + n[2] * s[2] > 0, `${group}: triangle wound toward its normal in ${cell.x},${cell.y},${cell.z}`);
      for (let k = 0; k < 3; k++) for (const o of [6, 7]) assert.ok(at(k, o) >= 0 && at(k, o) <= 1, `${group}: uv inside the tile`);
    }
  }
  for (const cell of plan.cells.values()) {
    if (cell.state === 'shaped') {
      const actual = shapeMask(world.shapeAt(cell.x, cell.y, cell.z));
      assert.deepEqual([...actual], [...cell.mask], `${group}: the written twin is the raster of the list (${cell.x},${cell.y},${cell.z})`);
    }
  }
  return { world, pass, twin, store, report, drawn, plan };
}

const rows = {};
const gate = (name, store, world) => {
  const result = measureDeviation({ world, store });
  const verdict = judge(result);
  rows[name] = { groups: result.groups, verdict };
  for (const [g, row] of Object.entries(result.groups)) {
    log(`  ${name} / ${g}: cells ${row.cells}, tris ${row.tris}; A mean ${row.A?.mean.toFixed(3)} p95 ${row.A?.p95.toFixed(3)} max ${row.A?.max.toFixed(3)}; `
      + `B n ${row.B?.n} holes ${((row.B?.holeShare ?? 0) * 100).toFixed(2)} % max ${row.B?.max.toFixed(3)}`);
    if (verdict.groups[g].length) log(`    FAIL ${verdict.groups[g].join('; ')}`);
  }
  return verdict;
};

// ------------------------------------------------------------- the Iron Bridge arch
const y0 = IRON_BRIDGE.deckY + 1;
const bottomChord = (x, y, z) => y === y0 && x >= IRON_ARCH.x0 && x <= IRON_ARCH.x1 && IRON_ARCH.zs.includes(z);
const archParts = archTrussParts(IRON_ARCH, IRON_BRIDGE.deckY, { centreX: IRON_BRIDGE.x });
const arch = build(ironArchWorld(), archParts, { held: bottomChord, group: 'arch' });
log(`arch: ${arch.twin.parts} parts, ${arch.twin.primitives} bars; twin ${arch.twin.cells} cells, ${arch.twin.shaped} shaped, `
  + `${arch.twin.full} full, ${arch.pass.held} held (bottom chord); distinct ${arch.twin.distinct.own} own / ${arch.twin.distinct.added} added`);
log(`  picture: ${arch.report.covered} covered of ${arch.report.accepted} accepted cells, ${arch.store.stats.tris} tris `
  + `(${arch.report.caps} caps), states ${JSON.stringify(arch.report.states)}, ${arch.store.stats.bytes} bytes`);
assert.ok(arch.twin.shaped > 500, 'the arch twin shapes the chord, posts and web');
assert.ok(arch.pass.held > 0 && !arch.report.states.mismatch, 'the protected bottom chord is refused and nothing else disagrees');
for (const cell of arch.store.cells.values()) assert.ok(!bottomChord(cell.x, cell.y, cell.z), 'a refused bottom chord cell is not covered');
assert.equal(arch.drawn, archParts.length, 'every arch part is drawn');
const archVerdict = gate('arch', arch.store, arch.world);
assert.ok(archVerdict.pass, `arch twin vs picture within G1: ${JSON.stringify(archVerdict.groups)}`);

// Same list, same geometry: a second build, a JSON round trip of the canonical list, and (twin only) another order.
const again = build(ironArchWorld(), archParts, { held: bottomChord, group: 'arch' });
assert.equal(twinDigest(again.world), twinDigest(arch.world), 'the twin is deterministic');
assert.equal(pieceDigest(again.store), pieceDigest(arch.store), 'the picture is deterministic');
const canonical = JSON.parse(JSON.stringify(normalizeParts(archParts)));
assert.equal(partsHash(canonical), partsHash(archParts), 'normalising is idempotent (a JSON copy of the canonical list)');
const copied = build(ironArchWorld(), canonical, { held: bottomChord, group: 'arch' });
assert.equal(twinDigest(copied.world), twinDigest(arch.world), 'the canonical copy gives the same twin');
assert.equal(pieceDigest(copied.store), pieceDigest(arch.store), 'the canonical copy gives the same picture');
const shuffled = archParts.map((part, i) => [((i * 7919) % 101), part]).sort((p, q) => p[0] - q[0]).map(([, part]) => part);
{
  const world = ironArchWorld();
  writeParts(guardedPass(world, bottomChord), shuffled);
  assert.equal(twinDigest(world), twinDigest(arch.world), 'the twin does not depend on the order of the list');
}
// Two calls through one pass merge in shared cells (the later call adds, it never takes away).
{
  const world = ironArchWorld(), pass = guardedPass(world, bottomChord);
  const half = Math.floor(archParts.length / 2);
  writeParts(pass, archParts.slice(0, half));
  writeParts(pass, archParts.slice(half));
  assert.equal(twinDigest(world), twinDigest(arch.world), 'two writeParts calls give the twin of the whole list');
}

// ------------------------------------------------------------- one fixture per part kind
// Each list is voxelised generously first (every solid cell its raster touches: what a generator's skeleton gives),
// then carved and drawn like the arch. Members at odd angles, a sagging rope, a wheel with spokes on a hub, rails
// with posts, a plate and a revolve twin (no picture here: revolve.js draws it).
const KIND_PARTS = [
  { kind: 'member', a: [4.5, 2.5, 4.5], b: [13.5, 9.5, 7.5], w: 0.5, h: 0.5, id: METAL, group: 'member' },
  { kind: 'brace', a: [4.5, 9.5, 10.5], b: [12.5, 2.5, 14.5], w: 0.25, h: 0.5, up: [0, 0, 1], id: RUST, group: 'member' },
  { kind: 'tube', a: [3.5, 3, 18.5], b: [14.5, 6.25, 21], r: 0.25, id: METAL, group: 'tube' },
  { kind: 'rope', a: [18.5, 14.5, 4.5], b: [30.5, 4.5, 9.5], r: 0.125, sag: 1, id: METAL, group: 'rope' },
  { kind: 'wheel', c: [22.5, 8.5, 18.5], axis: 'x', R: 2.375, r: 0.125, spokes: 8, spokeW: 0.25, hubR: 0.375, hubL: 0.75, id: RUST, group: 'wheel' },
  { kind: 'rail', path: [[34, 3, 3], [42, 3, 3], [42, 3, 10]], rails: [0.5, 1], w: 0.25, postEvery: 1.5, id: RUST, group: 'rail' },
  { kind: 'platform', min: [34, 6, 14], max: [40, 6.25, 20], id: METAL, group: 'platform' },
  { kind: 'revolve', axis: [48.5, 8.5], y0: 2, profile: [[2.5, 0], [2.5, 5], [1.25, 7]], thickness: 0.5, id: METAL, group: 'revolve' },
];
const kindWorld = () => {
  const world = fixtureWorld(56, 20, 28);
  for (const part of KIND_PARTS) {
    const plan = rasterizeParts([part], () => part.id);
    for (const cell of plan.cells.values()) world.setBlock(cell.x, cell.y, cell.z, part.id);
  }
  return world;
};
const kinds = build(kindWorld(), KIND_PARTS, { group: 'kinds' });
log(`kinds: twin ${kinds.twin.cells} cells, ${kinds.twin.shaped} shaped, ${kinds.twin.full} full; distinct ${kinds.twin.distinct.own}; `
  + `picture ${kinds.store.stats.tris} tris (${kinds.report.caps} caps), states ${JSON.stringify(kinds.report.states)}`);
assert.equal(kinds.drawn, KIND_PARTS.length - 1, 'every kind but revolve is drawn here');
assert.ok(kinds.twin.perPart.every((p) => p.shaped > 0), 'every part, revolve too, writes a twin');
const kindVerdict = gate('kinds', kinds.store, kinds.world);
for (const g of ['member', 'tube', 'rope', 'wheel', 'rail', 'platform']) assert.ok(rows.kinds.groups[g], `group ${g} drawn`);
assert.ok(!rows.kinds.groups.revolve, 'revolve parts get no lattice picture');
assert.ok(kindVerdict.pass, `every kind within G1: ${JSON.stringify(kindVerdict.groups)}`);

// A changed cell is no longer the twin: the piece stops covering it (the chunk mesher's intact test), a restore brings it back.
{
  const cell = [...arch.store.cells.values()].find((c) => c.group === 'arch');
  const shape = arch.world.shapeAt(cell.x, cell.y, cell.z);
  assert.ok(!arch.store.intact(cell, null, false) || !shape, 'a full block where the twin was is not intact');
  assert.ok(!arch.store.intact(cell, shape, true), 'a wounded twin cell is not intact');
  assert.ok(arch.store.intact(cell, shape, false), 'the restored twin cell is intact again');
}

if (JSON_OUT) {
  console.log(JSON.stringify({
    arch: { twin: arch.twin, picture: { ...arch.report, tris: arch.store.stats.tris, bytes: arch.store.stats.bytes }, gate: rows.arch },
    kinds: { twin: kinds.twin, picture: { ...kinds.report, tris: kinds.store.stats.tris }, gate: rows.kinds },
  }, null, 1));
}
log('lattice-parts-test: ok');
