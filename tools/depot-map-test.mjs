// Depot 07: spawn safety of the rail yard, and its thin detail following the
// voxels it stands on (rails, ribs, wheels and the rest are presentation only).
import assert from 'node:assert/strict';
import { createMapState, AIR } from '../shared/worlddata.js';
import { isSolidBlock, GROUND } from '../shared/world/blocks.js';
import { buildDepotDetails } from '../public/js/engine/depot-details.js';

const world = createMapState('depot');
const solid = (x, y, z) => isSolidBlock(world.getBlock(Math.floor(x), Math.floor(y), Math.floor(z)));
const EYE = GROUND + 1 + 1.62;
const sees = (a, b) => {
  const dx = b.x - a.x, dz = b.z - a.z, length = Math.hypot(dx, dz);
  for (let d = 0.2; d < length; d += 0.2) if (solid(a.x + dx * d / length, EYE, a.z + dz * d / length)) return false;
  return true;
};
const { fun, tdm } = world.meta.spawns;
for (const spawn of [...fun, ...tdm.alpha, ...tdm.bravo]) {
  let nearest = Infinity;
  for (let dz = -5; dz <= 5; dz++) for (let dx = -5; dx <= 5; dx++) {
    if (solid(spawn.x + dx, GROUND + 1, spawn.z + dz)) nearest = Math.min(nearest, Math.hypot(dx, dz));
  }
  assert.ok(nearest <= 5, `cover within 5 m of spawn ${spawn.x},${spawn.z}`);
}
for (const [i, a] of fun.entries()) for (const b of fun.slice(i + 1)) {
  assert.ok(!sees(a, b), `free-for-all spawns ${a.x},${a.z} and ${b.x},${b.z} do not see each other`);
}
for (const a of tdm.alpha) for (const b of tdm.bravo) assert.ok(!sees(a, b), 'team spawns do not see each other');

const count = (details) => details.group.children.reduce((sum, mesh) => sum + mesh.count, 0);
const hidden = (details) => details.group.children.reduce((sum, mesh) => {
  let gone = 0;
  for (let i = 0; i < mesh.count; i++) {
    const e = mesh.instanceMatrix.array.subarray(i * 16, i * 16 + 11);
    if (e.every((value) => value === 0)) gone++;
  }
  return sum + gone;
}, 0);
const details = buildDepotDetails(world.getBlock, { tier: 'high' });
const low = buildDepotDetails(world.getBlock, { tier: 'low' });
assert.ok(details.group.children.length <= 12, 'the detail stays a handful of draws');
assert.ok(count(low) < count(details) / 2, 'LOW draws less than half of the parts');
assert.equal(hidden(details), 0, 'every part stands on a voxel of the pristine map');
assert.equal(hidden(low), 0, 'every LOW part stands on a voxel of the pristine map');
// A corner voxel of a yard container carries ribs, rails and a corner post.
const voxel = { x: 28, y: GROUND + 1, z: 66 };
const type = world.getBlock(voxel.x, voxel.y, voxel.z);
assert.notEqual(type, AIR);
world.setBlock(voxel.x, voxel.y, voxel.z, AIR);
details.applyDeltas([{ ...voxel, v: AIR }]);
assert.ok(hidden(details) > 0, 'parts vanish with their voxel');
world.setBlock(voxel.x, voxel.y, voxel.z, type);
details.applyDeltas([{ ...voxel, v: type }]);
assert.equal(hidden(details), 0, 'parts return with their voxel');
// A late joiner builds from a damaged world: a crate corner and a wall window are
// already gone, and their battens and sills must come back with a round restore.
const gone = [[21, GROUND + 3, 13], [8, GROUND + 3, 2]].map(([x, y, z]) => ({ x, y, z, v: world.getBlock(x, y, z) }));
for (const cell of gone) {
  assert.notEqual(cell.v, AIR);
  world.setBlock(cell.x, cell.y, cell.z, AIR);
}
const late = buildDepotDetails(world.getBlock, { tier: 'high' });
assert.equal(count(late), count(details), 'a late joiner builds every part');
assert.ok(hidden(late) > 0, 'with the parts on missing voxels hidden');
for (const cell of gone) world.setBlock(cell.x, cell.y, cell.z, cell.v);
late.applyDeltas(gone);
assert.equal(hidden(late), 0, 'and the restore brings them back');
late.dispose();
details.dispose();
low.dispose();
console.log('depot-map-test: spawn cover, spawn sightlines and voxel-bound detail passed');
