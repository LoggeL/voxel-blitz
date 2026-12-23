import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import * as THREE from '../public/js/vendor/three.module.js';
import { ChunkStore, MAX_NEAR_EDIT_REBUILDS, MAX_REBUILDS_PER_FRAME } from '../public/js/engine/chunks.js';
import { AIR, DIRT, STONE, GRASS, LEAVES, GLASS, MC_WATER } from '../shared/worlddata.js';
import { FRONTIER_CELL_KIND as KIND } from '../shared/world/frontier-terrain.js';
import { GroundField, deriveGroundField } from '../shared/world/ground-field.js';
import { shapeFromBoxes } from '../shared/world/voxel-shapes.js';

const dimensions = { sx: 32, sy: 24, sz: 32 };
const index = (x, y, z) => x + dimensions.sx * (z + dimensions.sz * y);
const atlas = {
  texture: () => null,
  faceTile: (id, face) => id * 6 + face,
  tileRect: () => ({ u0: 0.1, u1: 0.2, v0: 0.8, v1: 0.7 }),
};
// Captured from the pre-optimization mesher, including colours and atlas UVs. The two with
// damage were taken again when equally shaded quarter-cells began to join into one quad.
const original = {
  'intact-floor': { hash: '18bfe1b021e2e0898a3e2233ddb11bd9dc0cd38f7ecac5ab690cf522f807c0b6', vertices: 3200, meshes: 1 },
  'chipped-floor': { hash: 'ab0d235582060272814e69300ddfbee8ae1470cd0099a2275c6437459b013382', vertices: 73320, meshes: 1 },
  'mixed-materials': { hash: '6991005a47d133a91b694b049d2113a55efd70eb46cd931e9e7f108c000f8e6c', vertices: 20156, meshes: 4 },
};
// In these three fixtures there are no spills. The only intentional change
// is bit 4 of terrainAux.z for the exposed inside of a cut.
const withFractures = {
  'intact-floor': original['intact-floor'].hash,
  'chipped-floor': '600f3e76e16fffc37632d68e37b6f41bf4ad31d52c4bbe30b863ca14c942c4d1',
  'mixed-materials': 'd53f39cc22d57c2035e5d73416f3fa69e54f9f3e5ab88c87204ffe2a6964bd98',
};

function makeFixture(kind) {
  const blocks = new Uint8Array(dimensions.sx * dimensions.sy * dimensions.sz);
  const damage = new Float32Array(blocks.length);
  for (let z = 0; z <= 16; z++) for (let x = 0; x <= 16; x++) {
    blocks[index(x, 3, z)] = kind === 'chipped-floor' ? STONE : GRASS;
    if (kind === 'chipped-floor') damage[index(x, 3, z)] = [0.25, 0.65, 0.9][(x + z) % 3];
    if (x % 4 === 0 && z % 4 === 0) {
      for (let y = 4; y < 8; y++) {
        blocks[index(x, y, z)] = kind === 'mixed-materials'
          ? [STONE, LEAVES, GLASS, MC_WATER][y - 4] : STONE;
        if (kind !== 'intact-floor') damage[index(x, y, z)] = 0.65;
      }
    }
  }
  const inRange = (x, y, z) => x >= 0 && y >= 0 && z >= 0
    && x < dimensions.sx && y < dimensions.sy && z < dimensions.sz;
  return new ChunkStore(new THREE.Scene(), atlas,
    (x, y, z) => inRange(x, y, z) ? blocks[index(x, y, z)] : AIR,
    (x, y, z) => inRange(x, y, z) ? damage[index(x, y, z)] : 0,
    dimensions);
}

function geometryFingerprint(store, stripFracture = false) {
  const hash = createHash('sha256');
  let vertices = 0;
  for (const mesh of store.group.children) {
    hash.update(mesh.name);
    const geometry = mesh.geometry;
    vertices += geometry.attributes.position.count;
    for (const name of Object.keys(geometry.attributes).sort()) {
      const attribute = geometry.attributes[name];
      hash.update(name);
      if (stripFracture && name === 'terrainAux') {
        const copy = Buffer.from(attribute.array);
        for (let i = 2; i < copy.length; i += 4) copy[i] &= ~16;
        hash.update(copy);
      } else {
        hash.update(Buffer.from(attribute.array.buffer, attribute.array.byteOffset, attribute.array.byteLength));
      }
    }
    hash.update(Buffer.from(geometry.index.array.buffer));
  }
  return { hash: hash.digest('hex'), vertices, meshes: store.stats.meshes };
}

// Timings are diagnostic: CI load must never turn a correct mesh into a failure.
const repetitions = Math.max(1, Math.min(1000, Math.floor(Number(process.env.VB_MESH_BENCH_REPEATS) || 24)));
for (const kind of ['intact-floor', 'chipped-floor', 'mixed-materials']) {
  const store = makeFixture(kind);
  try {
    for (let run = 0; run < 8; run++) store.rebuildChunk(0, 0);
    const fingerprint = geometryFingerprint(store);
    assert.deepEqual(geometryFingerprint(store, true), original[kind], `${kind}: preserve all original bytes except the cut flag`);
    assert.equal(fingerprint.hash, withFractures[kind], `${kind}: exact fracture mask`);
    const samples = [];
    for (let run = 0; run < repetitions; run++) {
      const start = performance.now();
      store.rebuildChunk(0, 0);
      samples.push(performance.now() - start);
    }
    assert.deepEqual(geometryFingerprint(store), fingerprint, `${kind}: rebuilds preserve every attribute`);
    samples.sort((a, b) => a - b);
    console.log(JSON.stringify({ kind, ...fingerprint, repetitions,
      medianMs: Number(samples[Math.floor(samples.length / 2)].toFixed(3)),
      p95Ms: Number(samples[Math.min(samples.length - 1, Math.floor(samples.length * 0.95))].toFixed(3)),
    }));
  } finally {
    store.dispose();
  }
}

// --- Near-edit priority, burst budget, editReach filtering & BreakEdges.setView wiring ---
{
  const bigDims = { sx: 1024, sy: 64, sz: 1024 };
  const floor = (_x, y, _z) => (y === 0 ? GRASS : AIR);
  const store = new ChunkStore(new THREE.Scene(), atlas, floor, undefined, bigDims, {
    mapId: 'frontier',
    organic: true,
    streamRange: { minRadius: 8, initialRadius: 10, maxRadius: 12 },
  });
  try {
    store.setViewPosition({ x: 32 * 16 + 8, z: 32 * 16 + 8 }, { ensureNear: false });
    assert.equal(store.breakEdges.viewX, 32, 'setViewPosition wires BreakEdges.setView cx');
    assert.equal(store.breakEdges.viewZ, 32, 'setViewPosition wires BreakEdges.setView cz');

    // Build chunks near view plus several distant chunks, leaving the rest in loadQueue.
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) store.rebuildChunk(32 + dx, 32 + dz);
    for (const [fx, fz] of [[38, 32], [39, 32], [40, 32], [41, 32]]) store.rebuildChunk(fx, fz);
    store.loadQueue = store.loadQueue.filter((row) => !store.chunks.has(store.chunkKey(row.x, row.z)));
    assert.ok(store.loadQueue.length > 20, 'streaming loads remain pending');

    // Mock deterministic clock to verify near (8 ms / 4 chunks) vs far (5 ms / 3 chunks) budgets.
    let clock = 0, cost = 1.8;
    for (const rec of store.chunks.values()) rec.buildMs = 0;   // measured on the real clock
    const rebuilt = [];
    const origRebuild = store.rebuildChunk.bind(store);
    store.rebuildChunk = (cx, cz, tracked) => {
      clock += cost;
      rebuilt.push(`${cx},${cz}`);
      return origRebuild(cx, cz, tracked);
    };
    const origNow = globalThis.performance.now.bind(globalThis.performance);
    globalThis.performance.now = () => clock;
    try {
      // 1. Direct near-border shot in (33,32) at lx=0 must rebuild (33,32) BEFORE halo-only (32,32),
      //    and both rebuild ahead of distant dirty chunks and pending streaming loads.
      store.applyBlockDelta(38 * 16 + 8, 0, 32 * 16 + 8);
      store.applyBlockDelta(39 * 16 + 8, 0, 32 * 16 + 8);
      store.applyBlockDelta(33 * 16 + 0, 0, 32 * 16 + 8); // direct (33,32), halo (32,32)
      cost = 5.5; // > 5 ms far budget, < 8 ms near budget
      const n1 = store.update();
      assert.equal(rebuilt[0], '33,32', 'directly shot chunk rebuilds ahead of closer halo-only neighbour');
      assert.equal(rebuilt[1], '32,32', 'near halo neighbour still finishes within the 8 ms near budget');
      assert.ok(!rebuilt.slice(0, 2).includes('38,32'), 'distant dirty chunks stay behind near edits');
      // 2 near edits (11 ms) + 1 guaranteed streaming load = 3; distant dirty chunks wait!
      assert.equal(n1, 3, 'two heavy near edits + one streaming load without starving loads');
      assert.ok(store.queued.has('38,32') && store.queued.has('39,32'), 'far dirty chunks stayed deferred past 5 ms');

      // The same chunks hit again at once gather their edits instead of remeshing every frame.
      store.applyBlockDelta(33 * 16 + 0, 0, 32 * 16 + 8);
      rebuilt.length = 0;
      store.dirtyQueue = store.dirtyQueue.filter((key) => !['38,32', '39,32'].includes(key));
      store.update();
      assert.ok(!rebuilt.includes('33,32'), 'a chunk remeshed a moment ago waits');
      clock += 100;
      store.update();
      assert.ok(rebuilt.includes('33,32'), 'and shows the rest within 100 ms');
      store.queued.delete('38,32'); store.queued.delete('39,32');
      store.applyBlockDelta(38 * 16 + 8, 0, 32 * 16 + 8);
      store.applyBlockDelta(39 * 16 + 8, 0, 32 * 16 + 8);

      // 2. Drain far dirty chunks: strictly capped by 5 ms budget & MAX_REBUILDS_PER_FRAME (3).
      rebuilt.length = 0;
      clock += 500;
      store.applyBlockDelta(40 * 16 + 8, 0, 32 * 16 + 8);
      store.applyBlockDelta(41 * 16 + 8, 0, 32 * 16 + 8);
      cost = 3.0; // 2 far chunks = 6 ms >= 5 ms -> stops at 2 far edits + 1 load = 3
      const nFar = store.update();
      assert.equal(nFar, MAX_REBUILDS_PER_FRAME, 'far edits obey the conservative 5 ms / 3-chunk cap');
      assert.deepEqual(rebuilt.slice(0, 2), ['38,32', '39,32'], 'far edits stop after 5 ms (6 ms spent)');
      // Drain remaining far edits before corner test.
      cost = 0.5;
      while (store.dirtyQueue.length) store.update();

      // 3. A 4-chunk near corner hit resolves in a SINGLE frame (up to MAX_NEAR_EDIT_REBUILDS = 4 within 8 ms).
      rebuilt.length = 0;
      clock += 500;
      store.applyBlockDelta(40 * 16 + 8, 0, 32 * 16 + 8); // distant distraction
      store.applyBlockDelta(32 * 16, 0, 32 * 16);         // corner -> (32,32), (31,32), (32,31), (31,31)
      cost = 1.8; // 4 * 1.8 = 7.2 ms < 8 ms
      const nCorner = store.update();
      assert.equal(nCorner, MAX_NEAR_EDIT_REBUILDS, '4-chunk near corner hit settles in one frame');
      assert.equal(rebuilt[0], '32,32', 'directly hit corner chunk goes first');
      assert.deepEqual(rebuilt.slice().sort(), ['31,31', '31,32', '32,31', '32,32']);
      assert.ok(store.queued.has('40,32'), 'distant edit did not displace the 4th near corner chunk');

      // 4. Interior shot 2 cells inside a chunk (lx=2, 3 cells from border) does not dirty neighbour chunk.
      store.dirtyQueue.length = 0;
      store.queued.clear();
      store.applyBlockDelta(33 * 16 + 2, 0, 32 * 16 + 8);
      assert.deepEqual(store.dirtyQueue, ['33,32'], 'lx=2 edit only marks its own chunk dirty');
    } finally {
      globalThis.performance.now = origNow;
      store.rebuildChunk = origRebuild;
    }
  } finally {
    store.dispose();
  }
}

// --- Smooth ground + adjacent/sub-surface shaped cells & partial damage ---
{
  const SX = 32, SY = 24, SZ = 32, N = SX * SZ;
  const blocks = new Uint8Array(N * SY);
  const heights = new Uint8Array(N), kind = new Uint8Array(N), water = new Uint8Array(N);
  for (let z = 0; z < SZ; z++) {
    for (let x = 0; x < SX; x++) {
      const i = z * SX + x;
      const cliff = x >= 20;
      const h = 6 + Math.floor((x + (z >> 1)) / 7) + (cliff ? 3 : 0);
      heights[i] = h;
      kind[i] = cliff && x === 20 ? KIND.CLIFF : 0;
      for (let y = 0; y <= h; y++) blocks[y * N + i] = y === h ? (cliff && x === 20 ? STONE : GRASS) : DIRT;
    }
  }
  const shapes = new Map();
  const damage = new Map();
  const inBounds = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < SX && y < SY && z < SZ;
  const getBlock = (x, y, z) => (inBounds(x, y, z) ? blocks[y * N + z * SX + x] : AIR);
  const shapeAt = (x, y, z) => (inBounds(x, y, z) && blocks[y * N + z * SX + x] !== AIR
    ? shapes.get(y * N + z * SX + x) ?? null : null);
  shapeAt.hasShapes = () => shapes.size > 0;
  getBlock.shapeAt = shapeAt;
  const template = deriveGroundField('frontier', blocks, { sx: SX, sy: SY, sz: SZ }, {
    terrain: { heights, ground: heights, kind, water },
    regions: [{ minX: 0, minZ: 0, maxX: SX - 1, maxZ: SZ - 1 }],
  });
  const field = new GroundField(template, getBlock);
  getBlock.groundField = () => field;

  // Blast crater at (9, h10, 10) and (9, h10-1, 10); chip sub-surface crater wall (10, h10-1, 10)
  // directly under a partially damaged smooth ground top (10, h10, 10).
  const h10 = field.topY(10, 10);
  assert.ok(h10 >= 4, 'smooth column exists');
  blocks[h10 * N + 10 * SX + 9] = AIR;
  blocks[(h10 - 1) * N + 10 * SX + 9] = AIR;
  shapes.set((h10 - 1) * N + 10 * SX + 10, shapeFromBoxes([[2, 0, 0, 4, 4, 4, DIRT]]));
  damage.set(`10,${h10},10`, 0.7);

  // Also chip a cliff block directly beside a raised smooth edge at x=20 and place a chipped boulder on smooth ground.
  const h19 = field.topY(19, 10);
  assert.ok(h19 >= 4, 'smooth column beside cliff');
  shapes.set((h19 + 1) * N + 10 * SX + 20, shapeFromBoxes([[1, 0, 0, 4, 4, 4, STONE]]));
  blocks[(h19 + 1) * N + 14 * SX + 14] = STONE;
  shapes.set((h19 + 1) * N + 14 * SX + 14, shapeFromBoxes([[1, 0, 1, 3, 2, 3, STONE]]));

  const store = new ChunkStore(new THREE.Scene(), atlas, getBlock,
    (x, y, z) => damage.get(`${x},${y},${z}`) || 0, { sx: SX, sy: SY, sz: SZ },
    { mapId: 'frontier', organic: true });
  try {
    for (let cz = 0; cz < 2; cz++) for (let cx = 0; cx < 2; cx++) store.rebuildChunk(cx, cz);
    let phantomUp = 0, undersideDrawn = 0, skirtBesideChippedCliff = 0;
    for (const rec of store.chunks.values()) {
      for (const m of rec.meshes) {
        const p = m.geometry.attributes.position, n = m.geometry.attributes.normal, idx = m.geometry.index.array;
        for (let i = 0; i < p.array.length; i++) assert.ok(Number.isFinite(p.array[i]), 'finite vertex position');
        if (m.name !== 'opaque') continue;
        for (let t = 0; t < idx.length; t += 3) {
          const i0 = idx[t], i1 = idx[t + 1], i2 = idx[t + 2];
          const cx = (p.getX(i0) + p.getX(i1) + p.getX(i2)) / 3;
          const cy = (p.getY(i0) + p.getY(i1) + p.getY(i2)) / 3;
          const cz = (p.getZ(i0) + p.getZ(i1) + p.getZ(i2)) / 3;
          const ny = (n.getY(i0) + n.getY(i1) + n.getY(i2)) / 3;
          const nx = (n.getX(i0) + n.getX(i1) + n.getX(i2)) / 3;
          if (cx > 10 && cx < 11 && cz > 10 && cz < 11 && Math.abs(cy - h10) < 0.01) {
            if (ny > 0.9) phantomUp++;
            if (ny < -0.9) undersideDrawn++;
          }
          // Raised smooth column (19, h19, 10) facing +X toward chipped cliff (20, h19+1, 10).
          if (Math.abs(cx - 20) < 0.01 && cz > 10 && cz < 11 && cy > h19 + 1 && nx > 0.9) {
            skirtBesideChippedCliff++;
          }
        }
      }
    }
    assert.equal(phantomUp, 0, 'shaped cell under partially damaged smooth top emits zero phantom +Y faces');
    assert.ok(undersideDrawn > 0, 'smooth top draws its underside above the carved opening below it');
    if (field.cornerY(20, 10) > h19 + 1 + 1 / 128 || field.cornerY(20, 11) > h19 + 1 + 1 / 128) {
      assert.ok(skirtBesideChippedCliff > 0, 'raised smooth edge emits closing skirt beside chipped cliff');
    }
  } finally {
    store.dispose();
  }
}

// --- Far chunks draw in merged squares; an edit or the viewer coming near brings their own meshes back at once ---
{
  const dims = { sx: 1024, sy: 32, sz: 1024 };
  const cells = new Map([['520,1,520', STONE]]);
  const block = (x, y, z) => (x < 0 || z < 0 || x >= dims.sx || z >= dims.sz ? AIR : y <= 0 ? STONE : cells.get(`${x},${y},${z}`) ?? (y === 1 && !(x % 7) && !(z % 5) ? LEAVES : AIR));
  const store = new ChunkStore(new THREE.Scene(), atlas, block, undefined, dims, {
    mapId: 'frontier', streamRange: { minRadius: 8, initialRadius: 8, maxRadius: 8 },
  });
  const origNow = globalThis.performance.now.bind(globalThis.performance);
  let clock = 0;
  globalThis.performance.now = () => clock;
  try {
    store.setViewPosition({ x: 520, z: 520 }, { ensureNear: false });
    while (store.loadQueue.length) { store.update(); clock += 16; }
    const own = () => [...store.chunks.values()].flatMap((rec) => rec.meshes);
    const drawn = () => [...own().filter((mesh) => mesh.visible), ...store.regions.group.children];
    const triangles = (meshes) => meshes.reduce((sum, mesh) => sum + mesh.geometry.index.count / 3, 0);
    const all = triangles(own());
    for (let i = 0; i < 40; i++) { clock += 100; store.update(); }
    const joined = store.regions.stats.joined;
    assert.ok(joined >= 12 && drawn().length < own().length / 3, `most far chunks join (${drawn().length} draws for ${own().length} meshes)`);
    assert.equal(triangles(drawn()), all, 'the squares draw every triangle once');
    // An edit 6 chunks out: its square is chunks again in the frame that shows it.
    cells.set('616,1,520', STONE);
    store.applyBlockDelta(616, 1, 520);
    store.update();
    assert.equal(store.regions.stats.joined, joined - 1);
    assert.ok(store.chunks.get('38,32').meshes.every((mesh) => mesh.visible));
    assert.equal(triangles(drawn()), triangles(own()), 'nothing is missing or drawn twice after the edit');
    for (let i = 0; i < 10; i++) { clock += 100; store.update(); }
    assert.equal(store.regions.stats.joined, joined, 'and joins again once it is quiet');
    store.setViewPosition({ x: 616, z: 520 }, { ensureNear: false });
    store.update();
    assert.ok(store.chunks.get('38,32').meshes.every((mesh) => mesh.visible), 'the viewer standing in a square sees its chunks');
    assert.equal(triangles(drawn()), triangles(own()), 'chunks that left took their square with them');
  } finally {
    globalThis.performance.now = origNow;
    store.dispose();
  }
}
