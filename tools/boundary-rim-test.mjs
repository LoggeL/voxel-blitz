// Drawn rim of the arena perimeter shells (shared/world/boundary-rim.js): what is
// hidden stays out of the meshes and out of reach of the Titanfall grapple, and
// nothing in a map hangs off a course nobody can see.
import assert from 'node:assert/strict';
import * as THREE from '../public/js/vendor/three.module.js';
import { createMapState, isSolidBlock, GROUND } from '../shared/worlddata.js';
import { BOUNDARY_RIMS, boundaryRim } from '../shared/world/boundary-rim.js';
import { terrainHeight } from '../shared/world/terrain-foundry.js';
import { ChunkStore } from '../public/js/engine/chunks.js';
import { BoundaryDressing } from '../public/js/engine/boundary-dressing.js';
import { grappleTarget } from '../server/sim/titanfall/pilot-tacticals.js';
import { installFakeDom } from './lib/conquest-ui-dom.mjs';

installFakeDom();
const { grappleInRange } = await import('../public/js/titanfall/pilot-wrist.js');

assert.equal(boundaryRim('nuketown'), null, 'low walls are drawn whole');
assert.equal(boundaryRim(undefined), null);

const worlds = new Map(Object.keys(BOUNDARY_RIMS).map((id) => [id, createMapState(id)]));
for (const [id, world] of worlds) {
  const rim = boundaryRim(id);
  const { sx, sy, sz } = world.dimensions;
  const wallrun = id === 'harbor' || id === 'canyon';
  for (let z = 0; z < sz; z++) {
    for (let x = 0; x < sx; x++) {
      const top = rim.rimAt(x, z);
      if (top !== null) {
        // No view over the wall from the floor; Titanfall wallruns stay on drawn wall.
        const floor = id === 'foundry' ? terrainHeight(x, z) : GROUND;
        assert.ok(top >= floor + (wallrun ? 9 : 5), `${id} rim ${top} at ${x},${z} is too low`);
        continue;
      }
      for (let y = 1; y < sy; y++) {
        if (!world.getBlock(x, y, z) || world.getBlock(x, y - 1, z)) continue;
        for (const [nx, nz] of [[x + 1, z], [x - 1, z], [x, z + 1], [x, z - 1]]) {
          assert.ok(!(rim.hides(nx, y, nz) && world.getBlock(nx, y, nz)),
            `${id}: block ${x},${y},${z} hangs on a hidden wall course`);
        }
      }
    }
  }
}

// The mesher draws the shell only up to its rim; the voxels keep the full wall.
const depot = worlds.get('depot'), rim = boundaryRim('depot');
const atlas = { texture: () => null, faceTile: (id, face) => id * 6 + face, tileRect: () => ({ u0: 0, u1: 1, v0: 1, v1: 0 }) };
const topVertex = (options) => {
  const store = new ChunkStore(new THREE.Scene(), atlas, (x, y, z) => depot.getBlock(x, y, z), () => 0, depot.dimensions, options);
  store.rebuildChunk(0, 0);
  let top = 0;
  for (const mesh of store.group.children) {
    const p = mesh.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getX(i) <= rim.depth) top = Math.max(top, p.getY(i));
  }
  store.dispose();
  return top;
};
assert.equal(topVertex({}), depot.dimensions.sy);
assert.equal(topVertex({ rim }), rim.rimAt(0, 8) + 1);
assert.ok(isSolidBlock(depot.getBlock(0, 35, 8)), 'containment is untouched');

// Server grapple and the wrist's IN RANGE mirror: drawn wall yes, hidden course no.
const harbor = worlds.get('harbor');
const solidAt = (x, y, z) => isSolidBlock(harbor.getBlock(x, y, z));
const policy = { engine: { solidAt, mapMeta: { id: 'harbor' } } };
const hidden = boundaryRim('harbor').hides;
let tried = 0;
for (let z = 8; z < harbor.dimensions.sz - 8 && tried < 3; z += 3) {
  // Facing the west wall from 17 m: once at the drawn face, once far above the rim.
  const shot = (pitch) => ({ x: 20, y: GROUND + 1, z: z + 0.5, eyeX: 20, eyeY: GROUND + 2.62, eyeZ: z + 0.5, yaw: Math.PI / 2, pitch });
  const low = grappleTarget(policy, shot(0.26)), high = shot(0.7);
  const raw = grappleTarget({ engine: { solidAt } }, high);
  // Only lines where both shots meet the shell itself, not a structure in the yard.
  if (!low || !raw || low.anchor[0] > 3.5 || raw.anchor[0] > 3.5) continue;
  tried++;
  assert.equal(grappleTarget(policy, high), null, `no anchor on the hidden wall at z=${z}`);
  const origin = { x: high.eyeX, y: high.eyeY, z: high.eyeZ };
  const dir = { x: -Math.cos(0.7), y: Math.sin(0.7), z: 0 };
  assert.equal(grappleInRange(solidAt, origin, dir, high), true);
  assert.equal(grappleInRange(solidAt, origin, dir, high, undefined, hidden), false);
}
assert.ok(tried > 0, 'found a clear line to the harbor wall');

// Dressing stands on the rim, thins out on LOW and falls with its support cell.
const blasted = new Set();
const getBlock = (x, y, z) => (blasted.has(`${x},${y},${z}`) ? 0 : depot.getBlock(x, y, z));
const scene = new THREE.Scene();
const dressing = new BoundaryDressing(scene, rim, getBlock, { tier: 'high' });
const names = (d) => d.meshes.map((mesh) => mesh.name);
assert.ok(names(dressing).includes('boundary-chainlink') && dressing.meshes.length <= 7);
const low = new BoundaryDressing(new THREE.Scene(), rim, getBlock, { tier: 'low' });
assert.ok(!names(low).includes('boundary-chainlink'));
const [key, parts] = [...dressing.supports][0];
const cell = { x: key % rim.sx, y: parts[0].y, z: Math.floor(key / rim.sx) };
const matrix = new THREE.Matrix4();
const scaleOf = () => { parts[0].mesh.getMatrixAt(parts[0].slot, matrix); return matrix.getMaxScaleOnAxis(); };
blasted.add(`${cell.x},${cell.y},${cell.z}`);
dressing.applyDeltas([cell]);
assert.equal(scaleOf(), 0);
blasted.clear();
dressing.applyDeltas([cell]);
assert.ok(scaleOf() > 0);
dressing.dispose();
low.dispose();
assert.equal(scene.children.length, 0);

console.log('boundary rim ok', [...worlds.keys()].join(' '));
