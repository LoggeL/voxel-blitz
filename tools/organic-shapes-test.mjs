// High/Ultra organic terrain (render only): the mesh stays closed across
// materials, damage and chunk borders, nothing drawn is farther than 0.125 from
// the voxel surface, edits remesh without leftovers, built blocks stay exact and
// receive no creeping material, and the plain tiers keep their voxel faces.
import assert from 'node:assert/strict';
import * as THREE from '../public/js/vendor/three.module.js';
import { ChunkStore } from '../public/js/engine/chunks.js';
import { faceTile, tileRect } from '../public/js/engine/atlas.js';
import { MAX_DEVIATION, OrganicShapes } from '../public/js/engine/organic-shapes.js';
import { resolveGraphicsProfile } from '../public/js/engine/graphics-quality.js';
import {
  AIR, GRASS, DIRT, STONE, SAND, GRAVEL, CONCRETE, DUST_ROCK, LEAVES, PINE_LEAVES, PLANK, GLASS,
} from '../shared/world/blocks.js';

const dims = { sx: 32, sy: 20, sz: 32 };
const at = (x, y, z) => x + dims.sx * (z + dims.sz * y);
const inside = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < dims.sx && y < dims.sy && z < dims.sz;
const atlas = { texture: () => null, faceTile, tileRect };

// A floating lumpy island across all four chunks: every natural shape,
// manufactured blocks in between, holes, ledges, foliage and diagonal contacts.
const blocks = new Uint8Array(dims.sx * dims.sy * dims.sz);
const damage = new Float32Array(blocks.length);
let seed = 12345;
const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const kinds = [GRASS, DIRT, SAND, GRAVEL, STONE, DUST_ROCK, GRASS, CONCRETE];
for (let x = 6; x < 26; x++) {
  for (let z = 6; z < 26; z++) {
    const height = 5 + Math.floor(random() * 3) + (x > 14 && x < 20 ? 2 : 0);
    for (let y = 3; y < height; y++) if (random() > 0.04) blocks[at(x, y, z)] = kinds[Math.floor(random() * kinds.length)];
    if (random() > 0.93) blocks[at(x, height + 2, z)] = kinds[Math.floor(random() * kinds.length)];
    if (random() > 0.95) blocks[at(x, height + 4, z)] = random() > 0.5 ? LEAVES : PINE_LEAVES;
  }
}
const getBlock = (x, y, z) => (inside(x, y, z) ? blocks[at(x, y, z)] : AIR);
const getDamage = (x, y, z) => (inside(x, y, z) ? damage[at(x, y, z)] : 0);
const build = (organic, view = getBlock, mapId = 'frontier') => new ChunkStore(new THREE.Scene(), atlas, view, getDamage,
  dims, { mapId, organic }).buildAll();

const meshesOf = (store, debris) => (debris
  ? [...store.chunks.values()].flatMap((rec) => (rec.debris || []).map((lod) => lod.levels[0].object))
  : [...store.chunks.values()].flatMap((rec) => rec.meshes));
const trianglesOf = (meshes) => {
  const list = [];
  for (const mesh of meshes) {
    const position = mesh.geometry.attributes.position.array;
    const index = mesh.geometry.index.array;
    for (let i = 0; i < index.length; i += 3) {
      list.push([0, 1, 2].map((c) => [0, 1, 2].map((a) => position[index[i + c] * 3 + a])));
    }
  }
  return list;
};
const triangles = (store, debris) => trianglesOf(meshesOf(store, debris));
const keys = (list) => list.map((tri) => tri.flat().map((v) => v.toFixed(4)).join(' '));
const sorted = (list) => keys(list).sort().join('\n');

/** Directed edges must cancel, after splitting each at the vertices lying on it. */
function openEdges(list) {
  const key = (p) => p.map((v) => Math.round(v * 4096)).join(',');
  const points = new Map();
  for (const tri of list) for (const p of tri) points.set(key(p), p);
  const grid = new Map();
  for (const [k, p] of points) {
    const cell = p.map((v) => Math.floor(v)).join(',');
    if (!grid.has(cell)) grid.set(cell, []);
    grid.get(cell).push(k);
  }
  const balance = new Map();
  const add = (a, b) => {
    const [id, sign] = a < b ? [`${a}|${b}`, 1] : [`${b}|${a}`, -1];
    balance.set(id, (balance.get(id) || 0) + sign);
  };
  for (const tri of list) {
    for (let e = 0; e < 3; e++) {
      const a = tri[e], b = tri[(e + 1) % 3];
      const d = b.map((v, i) => v - a[i]);
      const lengthSq = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
      const on = [];
      const lo = a.map((v, i) => Math.floor(Math.min(v, b[i]) - 0.2));
      const hi = a.map((v, i) => Math.floor(Math.max(v, b[i]) + 0.2));
      for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) {
        for (const k of grid.get(`${x},${y},${z}`) || []) {
          const p = points.get(k);
          const t = ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1] + (p[2] - a[2]) * d[2]) / lengthSq;
          if (t <= 1e-4 || t >= 1 - 1e-4) continue;
          const off = Math.hypot(...p.map((v, i) => v - a[i] - d[i] * t));
          if (off < 5e-4) on.push([t, k]);
        }
      }
      let previous = key(a);
      for (const [, k] of on.sort((m, n) => m[0] - n[0])) { add(previous, k); previous = k; }
      add(previous, key(b));
    }
  }
  return [...balance.values()].filter((v) => v !== 0).length;
}

/** Largest Euclidean distance of a vertex from the boundary between solid and open cells. */
function deviation(list) {
  let worst = 0;
  for (const tri of list) {
    for (const p of tri) {
      let solid = 9, open = 9;
      const lo = p.map((v) => Math.floor(v - 0.3)), hi = p.map((v) => Math.floor(v + 0.3));
      for (let x = lo[0]; x <= hi[0]; x++) {
        for (let y = lo[1]; y <= hi[1]; y++) {
          for (let z = lo[2]; z <= hi[2]; z++) {
            const d = Math.hypot(...[x, y, z].map((c, i) => Math.max(c - p[i], 0, p[i] - c - 1)));
            if (getBlock(x, y, z) === AIR || getDamage(x, y, z) > 0) open = Math.min(open, d);
            if (getBlock(x, y, z) !== AIR) solid = Math.min(solid, d);
          }
        }
      }
      worst = Math.max(worst, solid, open);
    }
  }
  return worst;
}

// The other direction: each vertex is a quarter-lattice surface point moved by
// at most the tolerance, so no voxel corner or edge is farther than that from
// the drawn surface either.
const offLattice = (list) => Math.max(...list.flat().map((p) => Math.hypot(...p.map((v) => v - Math.round(v * 4) / 4))));

const plain = build(false);
const organic = build(true);
const plainTriangles = triangles(plain), shaped = triangles(organic), details = triangles(organic, true);
assert.equal(openEdges(plainTriangles), 0, 'the check itself holds on plain voxels');
assert.equal(openEdges(shaped), 0, 'organic terrain is closed');
const worst = deviation(shaped);
const moved = offLattice(shaped);
assert.ok(worst <= MAX_DEVIATION, `shapes stay within the tolerance of the voxel surface (${worst.toFixed(4)})`);
assert.ok(moved > 0.1 && moved <= MAX_DEVIATION, `corners are rounded, never past the tolerance (${moved.toFixed(4)})`);
assert.ok(details.length > 100, 'debris is drawn');
assert.ok(deviation(details) <= MAX_DEVIATION + 1e-4, `debris stays within the tolerance (${deviation(details).toFixed(4)})`);
assert.ok(shaped.length > plainTriangles.length, 'natural ground is subdivided');
assert.ok(plainTriangles.every((tri) => tri.every((p) => p.every(Number.isInteger))),
  'without the option every vertex stays on the voxel lattice');

// Damaged cells keep their chipped quarter geometry and pin their neighbours.
for (let i = 0; i < 40; i++) {
  const x = 6 + Math.floor(random() * 20), z = 6 + Math.floor(random() * 20), y = 4 + Math.floor(random() * 3);
  if (blocks[at(x, y, z)]) damage[at(x, y, z)] = 0.65;
}
assert.equal(openEdges(triangles(build(true))), 0, 'damage next to organic ground leaves no crack');
damage.fill(0);

// Destroying and placing blocks near and on chunk borders (thin rock reads two
// cells across) remeshes to the fresh result.
for (const [i, [x, y, z]] of [[15, 6, 15], [16, 6, 16], [15, 5, 9], [10, 6, 16], [16, 4, 12], [14, 5, 20], [17, 6, 8], [17, 5, 14]].entries()) {
  blocks[at(x, y, z)] = i % 2 ? AIR : (blocks[at(x, y, z)] ? AIR : DUST_ROCK);
  organic.applyBlockDelta(x, y, z);
  organic.update(Infinity);
}
const fresh = build(true);
assert.equal(sorted(triangles(organic)), sorted(triangles(fresh)), 'no stale shapes after edits');
assert.equal(sorted(triangles(organic, true)), sorted(triangles(fresh, true)), 'no stale debris after edits');
assert.equal(openEdges(triangles(organic)), 0);

// A structure proxy over hidden cells draws the shapes of the terrain it covers.
const held = [];
for (let x = 12; x < 20; x++) for (let z = 12; z < 20; z++) for (let y = 5; y < 9; y++) {
  if (blocks[at(x, y, z)]) held.push(x, y, z, blocks[at(x, y, z)]);
}
const cut = build(true);
const whole = new Set(keys(triangles(cut)));
cut.hideCells(held.filter((_, i) => i % 4 === 0).map((_, i) => at(held[i * 4], held[i * 4 + 1], held[i * 4 + 2])));
cut.update(Infinity);
const proxy = cut.meshCells(held, getBlock);
const proxyTriangles = keys(trianglesOf(proxy));
assert.ok(proxyTriangles.filter((tri) => whole.has(tri)).length > proxyTriangles.length * 0.7, 'proxy matches the terrain');
assert.ok(trianglesOf(cut.meshCells(held, getBlock, { loose: true })).every((tri) => tri.every((p) => p.every(Number.isInteger))),
  'a falling piece is plain voxels');

// Built things stay exact: nothing creeps onto a built floor, thin or clad rock
// is a wall, and the Canyon aqueduct is masonry.
const creeping = (view) => meshesOf(build(true, view)).reduce((sum, mesh) => {
  const aux = mesh.geometry.attributes.terrainAux.array;
  for (let v = 3; v < aux.length; v += 4) if (aux[v]) sum++;
  return sum;
}, 0);
const floor = (a, b) => (x, y, z) => (y !== 4 || z !== 8 ? AIR : x === 11 ? a : x === 12 ? b : AIR);
assert.equal(creeping(floor(GRASS, CONCRETE)), 0, 'grass never creeps onto concrete');
assert.ok(creeping(floor(GRASS, DIRT)) > 0, 'grass creeps onto dirt');
const exact = (view) => triangles(build(true, view, 'canyon')).every((tri) => tri.every((p) => p.every(Number.isInteger)));
const inRange = (y) => y >= 3 && y < 7;
// One block thick, including the corner where it turns.
assert.ok(exact((x, y, z) => (inRange(y) && ((z === 10 && x >= 8 && x < 20) || (x === 8 && z >= 10 && z < 18)) ? DUST_ROCK : AIR)),
  'a rock wall one block thick keeps its faces and its corner');
assert.ok(exact((x, y, z) => (inRange(y) && x >= 8 && x < 10 && z >= 8 && z < 10 ? (x === 8 ? PLANK : DUST_ROCK) : AIR)),
  'rock set into woodwork keeps its faces');
const mass = (x, y, z) => (z >= 8 && z < 12 && x >= 8 && x < 12 && y >= 3 && y < 7 ? DUST_ROCK : AIR);
assert.ok(triangles(build(true, mass, 'canyon')).some((tri) => tri.some((p) => !p.every(Number.isInteger))),
  'a rock mass is shaped');
const canyon = new OrganicShapes({ mapId: 'canyon', dimensions: { sx: 192, sy: 64, sz: 192 }, getBlock: () => DUST_ROCK });
assert.ok(canyon.built(90, 20, 70, DUST_ROCK) && !canyon.built(40, 20, 40, DUST_ROCK), 'aqueduct footprint');

// Streamed maps: ring changes arrive nearest first, at most one per replay flush.
const field = new ChunkStore(new THREE.Scene(), atlas, (x, y) => (y === 0 ? GRASS : AIR), undefined,
  { sx: 512, sy: 2, sz: 512 }, { organic: true });
field.setViewPosition({ x: 256, z: 256 }, { ensureNear: false });
field.buildAll();
field.setViewPosition({ x: 272, z: 256 }, { ensureNear: false });
const pending = [...field.detailQueue].map((key) => field.chunks.get(key));
const distance = (c) => (c.cx - 17) ** 2 + (c.cz - 16) ** 2;
assert.ok(pending.length > 4 && pending.every((c, i) => !i || distance(pending[i - 1]) <= distance(c)), 'nearest first');
field.update(Infinity);
assert.equal(field.detailQueue.size, pending.length - 1, 'a flush does not drain the cosmetic ring');
for (let i = 0; i < 200 && field.detailQueue.size; i++) field.update();
assert.equal(field.detailQueue.size, 0);
// A flying viewer leaves the rings alone; they follow again near the ground.
const sky = new ChunkStore(new THREE.Scene(), atlas, (x, y) => (y === 0 ? GRASS : AIR), undefined,
  { sx: 512, sy: 64, sz: 512 }, { organic: true });
sky.setViewPosition({ x: 256, y: 3, z: 256 }, { ensureNear: false });
sky.setViewPosition({ x: 304, y: 50, z: 256 }, { ensureNear: false });
assert.equal(sky.focus.cx, 16, 'aloft');
sky.setViewPosition({ x: 320, y: 10, z: 256 }, { ensureNear: false });
assert.equal(sky.focus.cx, 20, 'near the ground again');

// A canopy face against glass is drawn, but grows no leaf cards into it.
const reach = (other) => Math.max(...triangles(build(true,
  (x, y, z) => (y === 4 && z === 8 ? (x === 11 ? LEAVES : x === 12 ? other : AIR) : AIR)), true).flat().map((p) => p[0]));
assert.ok(reach(GLASS) <= 12 && reach(AIR) > 12, 'leaf cards only grow into open air');

// Only High and Ultra on a pointer device draw it.
const env = { maxSamples: 4, halfFloat: true, maxAnisotropy: 16 };
for (const [tier, touch, on] of [['low', false, false], ['medium', false, false], ['high', false, true],
  ['ultra', false, true], ['high', true, false], ['ultra', true, false]]) {
  assert.equal(resolveGraphicsProfile(tier, { ...env, touch }).organicShapes, on, `${tier} touch=${touch}`);
}
console.log(`organic shapes OK: ${plainTriangles.length} plain, ${shaped.length} shaped, ${details.length} debris triangles, max displacement ${moved.toFixed(3)}`);
