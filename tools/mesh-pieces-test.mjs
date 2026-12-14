// Mesh pieces (public/js/engine/mesh-pieces/, plan _meta/bldg-study/plan.md package B1): the builder, the chunk hook and
// the per-cell ownership rule. A piece draws instead of the cells it covers only while those cells are as generated,
// so destroying, wounding or changing a covered cell shows its voxel body, restoring it brings the piece back with
// no leftover, and a store with nothing in it (or none at all) meshes exactly like today.
//   node tools/mesh-pieces-test.mjs          invariants, destroy / restore / wound per piece class, wound modes
//   node tools/mesh-pieces-test.mjs --lane   also the content pin: Frontier 65,100 tris in 2,556 cells, Redrock 10,352 tris
//                                            in 341 cells (the wave 2 gate: R1 roofs and R2 ring stacks over B1's lift of the lane,
//                                            which gave 60,544 / 2,549; re-pin whenever a site or rule package changes content)
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as THREE from '../public/js/vendor/three.module.js';
import { ChunkStore } from '../public/js/engine/chunks.js';
import { damageStage } from '../public/js/engine/block-damage-geometry.js';
import { erodedShape } from '../public/js/engine/shape-mesh.js';
import { createMapState } from '../shared/worlddata.js';
import { AIR } from '../shared/world/blocks.js';
import { createShape } from '../shared/world/voxel-shapes.js';
import {
  buildMeshPieces, buildMeshPiecesAsync, MeshPieces, NEIGHBOURS, SITE_MODULES, STRIDE,
} from '../public/js/engine/mesh-pieces.js';

const atlas = { texture: () => null, faceTile: () => 1, tileRect: () => ({ u0: 0, u1: 1, v0: 0, v1: 1 }) };
const LANE = process.argv.includes('--lane');

/** All stored data of a store, order independent: cells, skips, vertices, indices. */
function digest(store) {
  const h = createHash('sha256');
  for (const k of [...store.cells.keys()].sort((a, b) => a - b)) {
    const c = store.cells.get(k);
    h.update(`${k}:${c.id}:${c.group}:${c.count}:${c.skip.all ? 'all' : `${c.skip.faces}/${c.skip.inner}/${[...(c.skip.mats ?? [])].join()}`}:`);
    h.update(Buffer.from(c.v.buffer, c.v.byteOffset, c.v.byteLength));
    h.update(Buffer.from(c.i.buffer, c.i.byteOffset, c.i.byteLength));
  }
  return h.digest('hex');
}

/** Fingerprint of one meshed chunk (positions, normals, uvs, layers, indices of every mesh). */
function chunkPrint(store, cx, cz) {
  store.rebuildChunk(cx, cz);
  const rec = store.chunks.get(`${cx},${cz}`);
  const h = createHash('sha256');
  let tris = 0;
  for (const mesh of rec?.meshes ?? []) {
    h.update(mesh.name ?? '');
    for (const name of Object.keys(mesh.geometry.attributes).sort()) {
      const a = mesh.geometry.attributes[name].array;
      h.update(Buffer.from(a.buffer, a.byteOffset, a.byteLength));
    }
    const idx = mesh.geometry.index.array;
    h.update(Buffer.from(idx.buffer, idx.byteOffset, idx.byteLength));
    tris += mesh.geometry.index.count / 3;
  }
  return { hash: h.digest('hex'), tris };
}

const worlds = { frontier: createMapState('frontier'), redrock: createMapState('redrock'), fjord: createMapState('fjord') };

// ------------------------------------------------------------- builders
for (const [map, world] of Object.entries(worlds)) {
  const full = buildMeshPieces(world, map);
  assert.ok(full instanceof MeshPieces && full.cells.size > 0, `${map}: the lifted pieces exist`);
  assert.equal(full.stats.orphans, 0, `${map}: every triangle found its cell`);
  assert.equal(digest(buildMeshPieces(world, map)), digest(full), `${map}: the build is deterministic`);

  // Ownership: a triangle's centroid lies within 0.75 m of the cell that owns it; every index is in range.
  for (const cell of full.cells.values()) {
    assert.ok(cell.count > 0 && cell.i.length % 3 === 0, `${map}: a covered cell holds triangles`);
    for (const j of cell.i) assert.ok(j < cell.count, `${map}: index in range`);
    for (let t = 0; t < cell.i.length; t += 3) {
      const at = (j, a) => cell.v[cell.i[t + j] * STRIDE + a];
      for (let a = 0; a < 3; a++) {
        const c = (at(0, a) + at(1, a) + at(2, a)) / 3, lo = [cell.x, cell.y, cell.z][a];
        assert.ok(c > lo - 0.75 - 1e-4 && c < lo + 1.75 + 1e-4, `${map}: ${cell.group} triangle belongs to its cell`);
      }
    }
    for (const v of cell.v) assert.ok(Number.isFinite(v), `${map}: finite vertex data`);
  }

  // Tiers: planes have no tile courses (fewer triangles), the covered cells stay the same.
  const planes = buildMeshPieces(world, map, { tier: 'planes' });
  if (map === 'frontier') assert.ok(planes.stats.tris < full.stats.tris * 0.8, 'frontier: planes carry far fewer triangles than courses');
  assert.equal(planes.cells.size, full.cells.size, `${map}: the same cells are covered on every tier`);

  // `only` selects piece keys or whole sites; an empty list builds nothing.
  assert.equal(buildMeshPieces(world, map, { only: [] }).cells.size, 0, `${map}: only [] is empty`);
  const siteIds = SITE_MODULES[map].map(([id]) => id);
  const viaSites = siteIds.map((id) => buildMeshPieces(world, map, { only: [id] }).stats.tris);
  assert.equal(viaSites.reduce((a, b) => a + b, 0), full.stats.tris, `${map}: the sites add up to the whole`);

  // Sliced build: same store, yields between pieces, cancels on isActive false.
  let yields = 0;
  const sliced = await buildMeshPiecesAsync(world, map, { sliceMs: 0, yieldControl: async () => { yields++; } });
  assert.equal(digest(sliced), digest(full), `${map}: the sliced build equals the sync build`);
  assert.ok(yields >= 2, `${map}: the sliced build yields between pieces (${yields})`);
  assert.equal(await buildMeshPiecesAsync(world, map, { sliceMs: 0, yieldControl: async () => {}, isActive: () => false }), null, `${map}: an inactive build resolves to null`);
}
assert.ok(SITE_MODULES.frontier.length === 7 && SITE_MODULES.redrock.length === 7 && SITE_MODULES.fjord.length === 9, 'twenty-three site modules across frontier, redrock and fjord');
assert.ok([...SITE_MODULES.frontier, ...SITE_MODULES.redrock, ...SITE_MODULES.fjord].every(([, m]) => typeof m.ENABLED === 'boolean' && typeof m.addPieces === 'function'), 'every site module has ENABLED and addPieces');

if (LANE) {
  const f = buildMeshPieces(worlds.frontier, 'frontier'), r = buildMeshPieces(worlds.redrock, 'redrock');
  assert.deepEqual([f.stats.tris, f.cells.size], [80905, 4026], 'the Frontier content as pinned at the pilot gate (village pilot, arch off)');
  assert.deepEqual([r.stats.tris, r.cells.size], [17624, 747], 'the Redrock content as pinned at the pilot gate (mine pilot)');
}

// ------------------------------------------------------------- chunk hook
const damage = new Map();
const dimsOf = (map) => worlds[map].dimensions;
const damageAt = (map) => (x, y, z) => damage.get(`${map}:${x},${y},${z}`) ?? 0;
const makeStore = (map, meshPieces) => new ChunkStore(new THREE.Scene(), atlas, worlds[map].getBlock, damageAt(map), dimsOf(map), { mapId: map, organic: true, meshPieces });
const without = (pieces, keys, wound = pieces.wound) => {
  const copy = Object.assign(Object.create(Object.getPrototypeOf(pieces)), pieces, { wound });
  copy.cells = new Map([...pieces.cells].filter(([k]) => !keys.has(k)));
  return copy;
};

// Off, empty and absent store mesh the same; the pieces change the chunks that hold them.
for (const [map, world] of Object.entries(worlds)) {
  const pieces = buildMeshPieces(world, map);
  const first = [...pieces.chunks][0], cx = first % 65536, cz = Math.floor(first / 65536);
  const off = chunkPrint(makeStore(map, null), cx, cz);
  assert.equal(chunkPrint(makeStore(map, buildMeshPieces(world, map, { only: [] })), cx, cz).hash, off.hash, `${map}: an empty store meshes like none`);
  assert.notEqual(chunkPrint(makeStore(map, pieces), cx, cz).hash, off.hash, `${map}: the pieces change their chunk`);
  const chunksX = dimsOf(map).sx >> 4, chunksZ = dimsOf(map).sz >> 4;
  let elsewhere = null;
  for (let dz = 0; dz < chunksZ && !elsewhere; dz++) {
    for (let dx = 0; dx < chunksX && !elsewhere; dx++) {
      const ex = (cx + 8 + dx) % chunksX, ez = (cz + dz) % chunksZ;
      if (!pieces.chunkHas(ex, ez)) elsewhere = [ex, ez];
    }
  }
  assert.ok(elsewhere && !pieces.chunkHas(...elsewhere), `${map}: a chunk away from the sites`);
  const plain = chunkPrint(makeStore(map, null), ...elsewhere);
  assert.ok(plain.tris > 0, `${map}: and it is not empty`);
  assert.equal(chunkPrint(makeStore(map, pieces), ...elsewhere).hash, plain.hash, `${map}: a chunk without pieces is untouched`);
}

// Destroy, wound and restore one covered cell of every piece class.
const CLASSES = [
  ['frontier', 'roof'], ['frontier', 'spire'], ['frontier', 'well'],
  ['frontier', 'hangar-ribs'], ['frontier', 'fuel-tanks'], ['frontier', 'hangar-roof'],
  ['redrock', 'headframe'], ['redrock', 'rope'], ['redrock', 'conveyor'],
  ['redrock', 'hangar-ribs'], ['redrock', 'fuel-tanks'], ['redrock', 'hangar-roof'],
  ['fjord', 'roof'], ['fjord', 'lighthouse'], ['fjord', 'dome'], ['fjord', 'crane'],
];
const stage = damageStage(0.9);
for (const [map, klass] of CLASSES) {
  const world = worlds[map];
  const pieces = buildMeshPieces(world, map);
  // A cell of the class whose wound changes its picture (a thin shape can erode to itself).
  const cell = [...pieces.cells.values()].find((c) => c.group.split('@')[0] === klass
    && (!c.shape || erodedShape(c.shape, c.x, c.y, c.z, stage) !== c.shape));
  assert.ok(cell, `${map}/${klass}: a covered cell exists`);
  const { x, y, z } = cell, cx = x >> 4, cz = z >> 4, keyP = pieces.key(x, y, z);
  const at = `${map}/${klass} (${x},${y},${z})`;
  const store = makeStore(map, pieces), minus = makeStore(map, without(pieces, new Set([keyP])));
  const before = { id: world.getBlock(x, y, z), shape: world.shapeAt(x, y, z) ?? null };
  const base = chunkPrint(store, cx, cz).hash;
  assert.equal(chunkPrint(minus, cx, cz).hash === base, false, `${at}: the cell's piece is part of the picture`);

  // Destroyed: the piece is gone over the cell and nothing else changed (the neighbouring pieces stay).
  world.setBlock(x, y, z, AIR);
  store.applyBlockDelta(x, y, z); minus.applyBlockDelta(x, y, z);
  const destroyed = chunkPrint(store, cx, cz).hash;
  assert.notEqual(destroyed, base, `${at}: destroying the cell changes the picture`);
  assert.equal(destroyed, chunkPrint(minus, cx, cz).hash, `${at}: a destroyed cell shows no piece, its neighbours keep theirs`);

  // Restored: the piece returns, bit for bit.
  world.setCell(x, y, z, before.id, before.shape);
  store.applyBlockDelta(x, y, z); minus.applyBlockDelta(x, y, z);
  assert.equal(world.shapeAt(x, y, z) ?? null, before.shape, `${at}: the cell is restored`);
  assert.equal(chunkPrint(store, cx, cz).hash, base, `${at}: a restored cell brings its piece back, no leftover`);

  // Wounded: the voxel body shows (a plain cell chips, a shaped cell erodes); healed: the piece is back.
  damage.set(`${map}:${x},${y},${z}`, 0.9);
  store.applyBlockDelta(x, y, z); minus.applyBlockDelta(x, y, z);
  const wounded = chunkPrint(store, cx, cz).hash;
  assert.notEqual(wounded, base, `${at}: a wound changes the picture`);
  assert.equal(wounded, chunkPrint(minus, cx, cz).hash, `${at}: a wounded cell shows no piece, 'cell' mode leaves its neighbours`);

  // 'halo' mode: the covered cells around a wound go back to voxels as well.
  const halo = makeStore(map, without(pieces, new Set(), 'halo'));
  const ring = new Set([keyP]);
  for (const [dx, dy, dz] of NEIGHBOURS) {
    const next = pieces.pieceAt(x + dx, y + dy, z + dz);
    if (next) ring.add(pieces.key(next.x, next.y, next.z));
  }
  const haloMinus = makeStore(map, without(pieces, ring, 'halo'));
  // The wound's own chunk and the chunks of the covered neighbours (a neighbour may sit across a chunk border).
  const chunksOfRing = [...new Set([...ring].map((k) => `${pieces.cells.get(k).x >> 4},${pieces.cells.get(k).z >> 4}`))].map((c) => c.split(',').map(Number));
  const printRing = (s) => chunksOfRing.map(([a, b]) => chunkPrint(s, a, b).hash).join();
  assert.equal(printRing(halo), printRing(haloMinus), `${at}: 'halo' drops the covered neighbours of a wound`);
  if (ring.size > 1) assert.notEqual(printRing(halo), printRing(store), `${at}: 'halo' differs from 'cell' next to other pieces`);

  damage.clear();
  store.applyBlockDelta(x, y, z);
  assert.equal(chunkPrint(store, cx, cz).hash, base, `${at}: a healed cell brings its piece back`);
}

// Thin shaped covered cells whose erodedShape returns the same shape still drop their piece when damaged.
for (const map of ['frontier', 'fjord']) {
  const world = worlds[map];
  const pieces = buildMeshPieces(world, map);
  const thin = [...pieces.cells.values()].find((c) => c.shape && erodedShape(c.shape, c.x, c.y, c.z, stage) === c.shape);
  assert.ok(thin, `${map}: a thin shaped covered cell exists`);
  const { x, y, z } = thin, cx = x >> 4, cz = z >> 4, keyP = pieces.key(x, y, z);
  const store = makeStore(map, pieces), minus = makeStore(map, without(pieces, new Set([keyP])));
  const base = chunkPrint(store, cx, cz).hash;
  assert.notEqual(chunkPrint(minus, cx, cz).hash, base, `${map}: thin cell piece is drawn initially`);
  damage.set(`${map}:${x},${y},${z}`, 0.9);
  store.applyBlockDelta(x, y, z); minus.applyBlockDelta(x, y, z);
  assert.equal(chunkPrint(store, cx, cz).hash, chunkPrint(minus, cx, cz).hash, `${map}: wounded thin shaped cell drops its piece`);
  damage.clear();
  store.applyBlockDelta(x, y, z);
  assert.equal(chunkPrint(store, cx, cz).hash, base, `${map}: healed thin shaped cell restores its piece`);
}

// Live fine-damage carving (removing sub-voxels from an authored shaped covered cell) transitions cleanly to the carved voxel body.
for (const [map, klass] of [['frontier', 'roof'], ['redrock', 'radome'], ['fjord', 'lighthouse']]) {
  const world = worlds[map];
  const pieces = buildMeshPieces(world, map);
  const cell = [...pieces.cells.values()].find((c) => c.group.split('@')[0] === klass && c.shape && c.shape.count >= 8);
  assert.ok(cell, `${map}/${klass}: covered shaped cell for fine-damage carve`);
  const { x, y, z } = cell, cx = x >> 4, cz = z >> 4, keyP = pieces.key(x, y, z);
  const store = makeStore(map, pieces), minus = makeStore(map, without(pieces, new Set([keyP])));
  const beforeId = world.getBlock(x, y, z), beforeShape = world.shapeAt(x, y, z);
  const base = chunkPrint(store, cx, cz).hash;
  const cells = beforeShape.cells.slice();
  const firstSolid = cells.findIndex(Boolean);
  assert.ok(firstSolid >= 0);
  cells[firstSolid] = AIR;
  const carved = createShape(beforeShape.res, cells);
  world.setCell(x, y, z, beforeId, carved);
  store.applyBlockDelta(x, y, z); minus.applyBlockDelta(x, y, z);
  const carvedPrint = chunkPrint(store, cx, cz);
  assert.notEqual(carvedPrint.hash, base, `${map}/${klass}: carved cell transitions out of its piece`);
  assert.equal(carvedPrint.hash, chunkPrint(minus, cx, cz).hash, `${map}/${klass}: carved cell matches voxel body while neighbours keep pieces`);
  world.setCell(x, y, z, beforeId, beforeShape);
  store.applyBlockDelta(x, y, z);
  assert.equal(chunkPrint(store, cx, cz).hash, base, `${map}/${klass}: restored authored shape brings piece back`);
}

console.log('mesh-pieces-test ok');
