// Less cubic plants (foliage.js), render only: leaf tufts never reach below
// their cell or sit on an underside, barely reach out near the ground and go
// with a cracked cell; chamfered trunks leave no hole; LOW stays cubic.
import assert from 'node:assert/strict';
import * as THREE from '../public/js/vendor/three.module.js';
import { ChunkStore } from '../public/js/engine/chunks.js';
import { faceTile, tileRect } from '../public/js/engine/atlas.js';
import {
  CHAMFER, TUFT, CrownNormals, FoliageTufts, leafTufts, trunkMask,
} from '../public/js/engine/foliage.js';
import { resolveGraphicsProfile } from '../public/js/engine/graphics-quality.js';
import { AIR, GRASS, LEAVES, PLANK, WOOD, DUST_WOOD } from '../shared/world/blocks.js';

const dims = { sx: 32, sy: 20, sz: 32 };
const cells = new Map(), cracked = new Map();
const key = (x, y, z) => `${x},${y},${z}`;
const set = (x, y, z, id) => cells.set(key(x, y, z), id);
const getBlock = (x, y, z) => (y === 0 ? GRASS : cells.get(key(x, y, z)) ?? AIR);
const getDamage = (x, y, z) => cracked.get(key(x, y, z)) ?? 0;

// A bush on the ground, a tree (trunk under a crown), a log wall, a post under
// a roof and a leaning palm.
for (let x = 4; x < 6; x++) for (let z = 4; z < 6; z++) set(x, 1, z, LEAVES);
for (let y = 1; y <= 4; y++) set(12, y, 12, WOOD);
for (let x = 11; x <= 13; x++) for (let z = 11; z <= 13; z++) for (let y = 5; y <= 6; y++) set(x, y, z, LEAVES);
for (let x = 20; x < 23; x++) set(x, 1, 20, WOOD);
set(24, 1, 24, DUST_WOOD); set(24, 2, 24, DUST_WOOD); set(24, 3, 24, PLANK);
set(8, 1, 24, DUST_WOOD); set(8, 2, 24, DUST_WOOD); set(9, 3, 24, DUST_WOOD); set(9, 4, 24, LEAVES);

const tuftsOf = (x, y, z) => {
  const out = { position: [], normal: [], colour: [], uv: [], face: [], index: [] };
  leafTufts(out, getBlock, new CrownNormals(getBlock), 'frontier', x, y, z, LEAVES);
  const points = [];
  for (let i = 0; i < out.position.length; i += 3) points.push(out.position.slice(i, i + 3));
  return { points, faces: new Set(out.face.filter((_, i) => i % 2 === 0)) };
};
for (const [k, id] of cells) {
  if (id !== LEAVES) continue;
  const [x, y, z] = k.split(',').map(Number);
  const reach = y + 1 <= 1 + TUFT.lowHeight ? TUFT.low : TUFT.high;
  const { points, faces } = tuftsOf(x, y, z);
  assert.ok(!faces.has(3), 'no tuft on an underside');
  for (const [px, py, pz] of points) {
    assert.ok(py >= y - 1e-6, `nothing below its own cell (${k}: ${py})`);
    assert.ok(py <= y + 1 + Math.max(reach.up, reach.out) + 1e-6, `upward reach (${k}: ${py})`);
    for (const [p, c] of [[px, x], [pz, z]]) {
      assert.ok(p >= c - Math.max(reach.side, reach.out) - 1e-6 && p <= c + 1 + Math.max(reach.side, reach.out) + 1e-6, `sideways reach (${k})`);
    }
  }
}
assert.ok(TUFT.low.up <= 0.08 && TUFT.low.side <= 0.1, 'a crouched head stays above a one-block bush');

// Trunks: free columns only.
const whole = () => true;
assert.equal(trunkMask(getBlock, whole, 'frontier', 12, 2, 12), 15, 'a tree trunk');
assert.equal(trunkMask(getBlock, whole, 'frontier', 21, 1, 20), 0, 'a log wall');
assert.equal(trunkMask(getBlock, whole, 'redrock', 24, 1, 24), 0, 'a post under a roof');
assert.equal(trunkMask(getBlock, whole, 'redrock', 8, 1, 24), 15, 'a leaning palm');
assert.equal(trunkMask(getBlock, (x, y) => y !== 3, 'frontier', 12, 2, 12), 0, 'beside a cracked cell it stays exact');
assert.equal(trunkMask(getBlock, whole, 'foundry', 12, 2, 12), 0, 'other maps');

// The chamfered mesh: corners are cut, and no ray slips through a notch into
// the crown above or the ground below (caps close them).
const atlas = { texture: () => null, faceTile, tileRect };
const store = new ChunkStore(new THREE.Scene(), atlas, getBlock, getDamage, dims, { mapId: 'frontier', foliage: true }).buildAll();
const meshes = [...store.chunks.values()].flatMap((rec) => rec.meshes);
for (const mesh of meshes) mesh.material = new THREE.MeshBasicMaterial();
const trunkCorner = meshes.some((mesh) => {
  const p = mesh.geometry.attributes.position.array;
  for (let i = 0; i < p.length; i += 3) {
    if (p[i + 1] > 1 && p[i + 1] < 5 && Math.abs(p[i] - 13) < 1e-4 && Math.abs(p[i + 2] - (13 - CHAMFER)) < 1e-4) return true;
  }
  return false;
});
assert.ok(trunkCorner, 'the trunk edge is chamfered');
const raycaster = new THREE.Raycaster();
// Into each corner notch of the trunk: up at the crown (y 5), down at the soil (y 1).
for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
  const x = 12.5 + dx * 0.47, z = 12.5 + dz * 0.47;
  for (const [eyeY, y] of [[3.2, 5.004], [2.6, 0.996]]) {
    const from = new THREE.Vector3(x + dx * 0.6, eyeY, z + dz * 0.6), to = new THREE.Vector3(x, y, z);
    raycaster.set(from, to.clone().sub(from).normalize());
    const hit = raycaster.intersectObjects(meshes)[0];
    assert.ok(hit && hit.distance <= from.distanceTo(to) + 1e-3, `notch closed at ${key(x, y, z)}`);
  }
}

// The tuft layer follows remeshes: a cracked cell loses its tufts.
store.viewChunk = { cx: 0, cz: 0 };
const layer = new FoliageTufts(new THREE.Group(), store, { mapId: 'frontier', radius: 3 });
layer.flush();
const faces = layer.stats.faces;
assert.ok(faces > 20, 'tufts built');
cracked.set(key(4, 1, 4), 0.6);
store.rebuildChunk(0, 0);
layer.flush();
assert.equal(faces - layer.stats.faces, 3, 'the cracked bush cell dropped its three tufts');
layer.dispose();

assert.equal(resolveGraphicsProfile('low', {}).foliageRadius, 0, 'LOW keeps cubes');
assert.equal(resolveGraphicsProfile('ultra', { touch: true }).foliageRadius, 0, 'touch keeps cubes');
assert.ok(resolveGraphicsProfile('high', {}).foliageRadius > 0);
console.log('foliage: ok');
