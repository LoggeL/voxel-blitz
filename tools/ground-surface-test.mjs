// Drawn smooth ground (public/js/engine/ground-surface.js, docs/smooth-ground.md):
// the mesh is the collision surface with the same diagonal, covers every smooth
// column, closes with skirts where it rises beside open voxel columns, survives
// a removed block, and only pins what the surface touches.
import assert from 'node:assert/strict';
import * as THREE from '../public/js/vendor/three.module.js';
import { ChunkStore } from '../public/js/engine/chunks.js';
import { AIR, GRASS, DIRT, STONE, LEAVES } from '../shared/world/blocks.js';
import { FRONTIER_CELL_KIND as KIND } from '../shared/world/frontier-terrain.js';
import { GroundField, deriveGroundField } from '../shared/world/ground-field.js';

const SX = 32, SY = 24, SZ = 32, N = SX * SZ;
const blocks = new Uint8Array(N * SY);
const heights = new Uint8Array(N), kind = new Uint8Array(N), water = new Uint8Array(N);
for (let z = 0; z < SZ; z++) {
  for (let x = 0; x < SX; x++) {
    const i = z * SX + x;
    // A rolling slope with a 3 m rock cliff along x >= 20.
    const cliff = x >= 20;
    const h = 6 + Math.floor((x + (z >> 1)) / 7) + (cliff ? 3 : 0);
    heights[i] = h;
    kind[i] = cliff && x === 20 ? KIND.CLIFF : 0;
    for (let y = 0; y <= h; y++) blocks[y * N + i] = y === h ? (cliff && x === 20 ? STONE : GRASS) : DIRT;
  }
}
const bush = { x: 9, z: 11 };
blocks[(heights[bush.z * SX + bush.x] + 1) * N + bush.z * SX + bush.x] = LEAVES;
const template = deriveGroundField('frontier', blocks, { sx: SX, sy: SY, sz: SZ }, {
  terrain: { heights, ground: heights, kind, water }, regions: [{ minX: 0, minZ: 0, maxX: SX - 1, maxZ: SZ - 1 }],
});
const getBlock = (x, y, z) => (x >= 0 && y >= 0 && z >= 0 && x < SX && y < SY && z < SZ ? blocks[y * N + z * SX + x] : AIR);
const field = new GroundField(template, getBlock);
getBlock.groundField = () => field;

const atlas = { texture: () => null, faceTile: () => 1, tileRect: () => ({ u0: 0, u1: 1, v0: 0, v1: 1 }) };
const store = new ChunkStore(new THREE.Scene(), atlas, getBlock, undefined, { sx: SX, sy: SY, sz: SZ }, { mapId: 'frontier', organic: true });
const build = () => { for (let cz = 0; cz < 2; cz++) for (let cx = 0; cx < 2; cx++) store.rebuildChunk(cx, cz); };

function geometry() {
  const surface = [], voxel = new Set(), v = new THREE.Vector3();
  const key = (x, y, z) => `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`;
  store.group.updateMatrixWorld(true);
  store.group.traverse((mesh) => {
    if (!mesh.geometry?.index) return;
    const position = mesh.geometry.attributes.position, index = mesh.geometry.index.array;
    const point = (j) => v.fromBufferAttribute(position, j).applyMatrix4(mesh.matrixWorld).clone();
    if (mesh.name === 'ground') for (let t = 0; t < index.length; t += 3) surface.push([point(index[t]), point(index[t + 1]), point(index[t + 2])]);
    else for (let j = 0; j < position.count; j++) { const p = point(j); voxel.add(key(p.x, p.y, p.z)); }
  });
  return { surface, voxel, key };
}

function check(label) {
  const { surface, voxel, key } = geometry();
  const columns = new Map();
  for (const tri of surface) {
    for (const p of tri) {
      assert.ok(Number.isInteger(p.x) && Number.isInteger(p.z), `${label}: surface vertices sit on the lattice`);
      assert.equal(p.y, field.cornerY(p.x, p.z), `${label}: vertex height at ${p.x},${p.z}`);
    }
    const x = (tri[0].x + tri[1].x + tri[2].x) / 3, y = (tri[0].y + tri[1].y + tri[2].y) / 3, z = (tri[0].z + tri[1].z + tri[2].z) / 3;
    assert.ok(Math.abs(field.surfaceY(x, z) - y) < 1e-4, `${label}: triangle at ${x},${z} splits like the collision surface`);
    const up = new THREE.Vector3().subVectors(tri[1], tri[0]).cross(new THREE.Vector3().subVectors(tri[2], tri[0])).y;
    assert.ok(up > 0, `${label}: surface faces up`);
    const i = Math.floor(z) * SX + Math.floor(x);
    columns.set(i, (columns.get(i) || 0) + 1);
  }
  let skirts = 0;
  for (let z = 0; z < SZ; z++) {
    for (let x = 0; x < SX; x++) {
      const h = field.topY(x, z), count = columns.get(z * SX + x) || 0;
      if (h < 0) { assert.equal(count, 0, `${label}: no surface on voxel column ${x},${z}`); continue; }
      const corners = [[x, z], [x + 1, z], [x, z + 1], [x + 1, z + 1]];
      const hidden = corners.every(([a, b]) => field.cornerY(a, b) === h + 1) && getBlock(x, h + 1, z) !== AIR;
      assert.ok(count === 2 || (count === 0 && hidden), `${label}: column ${x},${z} has ${count} triangles`);
      for (const [dx, dz, a, b] of [[1, 0, 1, 3], [-1, 0, 0, 2], [0, 1, 2, 3], [0, -1, 0, 1]]) {
        const nx = x + dx, nz = z + dz;
        if (nx < 0 || nz < 0 || nx >= SX || nz >= SZ || field.topY(nx, nz) >= 0 || getBlock(nx, h + 1, nz) !== AIR) continue;
        for (const [cx, cz] of [corners[a], corners[b]]) {
          const y = field.cornerY(cx, cz);
          if (y <= h + 1 + 1 / 128) continue;
          assert.ok(voxel.has(key(cx, y, cz)), `${label}: skirt open at ${cx},${y},${cz}`);
          skirts++;
        }
      }
    }
  }
  return { triangles: surface.length, skirts };
}

build();
const first = check('pristine');
assert.ok(first.triangles > 1500, 'most of the slope is smooth');

const pin = store.ground.pins(getBlock, null);
const top = field.topY(bush.x, bush.z);
assert.ok(top >= 0, 'a bush leaves its column smooth');
assert.equal(pin(bush.x, top, bush.z), true, 'the top voxel keeps its faces');
assert.equal(pin(bush.x, top + 1, bush.z), false, 'what stands on it stays rounded');
assert.equal(pin(bush.x, top - 1, bush.z), false, 'walls below stay rounded');

// Near the viewer the pebbles of the covered faces lie on the surface.
let pebbles = 0;
store.group.updateMatrixWorld(true);
store.group.traverse((mesh) => {
  if (mesh.name !== 'debris' || mesh.material !== store.materials.opaque) return;
  const position = mesh.geometry.attributes.position, v = new THREE.Vector3();
  for (let j = 0; j < position.count; j++) {
    v.fromBufferAttribute(position, j).applyMatrix4(mesh.matrixWorld);
    const x = Math.floor(v.x), z = Math.floor(v.z);
    if (![[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].every(([dx, dz]) => field.topY(x + dx, z + dz) >= 0)) continue;
    const lift = v.y - field.surfaceY(v.x, v.z);
    assert.ok(lift > -0.05 && lift < 0.15, `pebble vertex ${lift.toFixed(3)} m off the surface at ${v.x},${v.z}`);
    pebbles++;
  }
});
assert.ok(pebbles > 20, `pebbles on the surface (${pebbles} vertices)`);

// A removed block opens a voxel pit; the surface around it stays closed.
let pit = null;
for (let z = 4; z < 28 && !pit; z++) {
  for (let x = 4; x < 18 && !pit; x++) {
    const h = field.topY(x, z);
    if (h < 0) continue;
    if ([[x + 1, z], [x - 1, z], [x, z + 1], [x, z - 1]].some(([a, b]) => field.topY(a, b) === h && field.surfaceY(a + 0.5, b + 0.5) > h + 1.25)) pit = { x, y: h, z };
  }
}
assert.ok(pit, 'a raised neighbour beside the pit');
blocks[pit.y * N + pit.z * SX + pit.x] = AIR;
assert.equal(field.topY(pit.x, pit.z), -1);
build();
const after = check('pit');
assert.ok(after.skirts > first.skirts, 'the pit is lined with skirts');

// A cavity dug under an intact surface (the edge of a blast): the column stays
// smooth, and every solid side of the hole is drawn, so nothing shows the sky.
let cave = null;
for (let z = 4; z < 28 && !cave; z++) {
  for (let x = 4; x < 18 && !cave; x++) {
    const h = field.topY(x, z);
    if (h >= 3 && [[x + 1, z], [x - 1, z], [x, z + 1], [x, z - 1]].every(([a, b]) => field.topY(a, b) === h)) cave = { x, y: h - 1, z };
  }
}
assert.ok(cave, 'level smooth columns around a cavity');
blocks[cave.y * N + cave.z * SX + cave.x] = AIR;
assert.ok(field.topY(cave.x, cave.z) >= 0, 'the column over the cavity stays smooth');
build();
store.group.updateMatrixWorld(true);
const centre = new THREE.Vector3(cave.x + 0.5, cave.y + 0.5, cave.z + 0.5);
for (const direction of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
  const ray = new THREE.Raycaster(centre, new THREE.Vector3(...direction), 0, 1);
  const hit = ray.intersectObjects(store.group.children, true).some((h) => h.object.name !== 'debris');
  assert.ok(hit, `cavity wall drawn towards ${direction}`);
}

// The chunk surfaces are drawn merged (GROUND_REGION chunks a side): each chunk keeps
// its own surface mesh as its record, not drawn; what a render rebuilds before it
// culls (the scene's matrix update) holds exactly the current chunks' triangles,
// after every rebuild above, and leaves with the store.
const scene = store.group.parent;
scene.updateMatrixWorld();
const own = [], merged = [];
store.group.traverse((mesh) => { if (mesh.name === 'ground') own.push(mesh); });
scene.getObjectByName('ground-regions')?.traverse((mesh) => { if (mesh.isMesh) merged.push(mesh); });
assert.ok(own.length === 4 && own.every((mesh) => !mesh.visible), 'chunk surfaces are records, not draws');
assert.equal(merged.length, 1, 'the four chunks of one region draw once');
assert.ok(merged[0].visible && merged[0].receiveShadow, 'the region draw is visible and lit like the chunks');
const count = (meshes) => meshes.reduce((n, mesh) => n + mesh.geometry.index.count, 0);
assert.equal(count(merged), count(own), 'the region draw holds exactly its chunks\' surface triangles');
store.dispose();
assert.equal(scene.getObjectByName('ground-regions'), undefined, 'the merged draws leave with the store');
console.log(`ground surface ok: ${first.triangles} triangles, ${pebbles} pebble vertices, ${after.skirts} skirt corners after the pit`);
