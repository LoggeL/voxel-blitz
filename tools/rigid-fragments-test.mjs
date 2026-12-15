import assert from 'node:assert/strict';
import * as T from '../public/js/vendor/three.module.js';
import { ImpactFX } from '../public/js/weapons/impacts.js';
import { AIR, BRICK, GLASS, METAL, PLANK, STONE } from '../shared/world/blocks.js';
import { shapeFromBoxes } from '../shared/world/voxel-shapes.js';
import { lostVolume } from '../public/js/fx/rigid-fragments.js';

const frame = [
  [0, 0, 1, 1, 4, 2, METAL],
  [3, 0, 1, 4, 4, 2, METAL],
];
const before = shapeFromBoxes([...frame, [1, 0, 1, 3, 4, 2, GLASS]]);
const after = shapeFromBoxes(frame);
const cut = lostVolume({ from: METAL, before, shape: after });
assert.deepEqual(cut.size, [0.5, 1, 0.25]);
assert.deepEqual(cut.center, [0.5, 0.5, 0.375]);
assert.equal(cut.t, GLASS);
for (const tier of ['low', 'high']) {
  const scene = new T.Scene();
  let floor = true;
  const get = (x, y, z) => (floor && y === 0 ? STONE : x === 1 && y === 3 && z === 1 ? METAL : AIR);
  get.shapeAt = (x, y, z) => (get(x, y, z) === METAL ? after : null);
  const fx = new ImpactFX(scene, new T.PerspectiveCamera(), get);
  fx.setBreakField(null, tier);
  await fx.breaks.enableFragments(tier);
  const debris = fx.breaks.rigid;
  assert(debris);
  fx.breaks.cellChanged(1, 3, 1, METAL, before, METAL, after);
  fx.chipBlock({ x: 1, y: 3, z: 1, from: GLASS, v: METAL, progress: 1 });
  assert(debris.pieces.length >= 5 && debris.pieces.every((p) => p.glass));
  const n = debris.pieces.length;
  fx.chipBlock({ x: 1, y: 3, z: 1, from: GLASS, v: METAL, progress: 1 });
  assert.equal(debris.pieces.length, n, 'each cell change used once');
  for (let i = 0; i < 100; i++) fx.update(1 / 60);
  assert(
    debris.pieces.every((p) => p.body.translation().y > 0.95),
    'floor catches shards'
  );
  assert(
    debris.pieces.some((p) => p.body.translation().y < 1.15),
    'pieces settle'
  );
  assert(debris.mesh.geometry.drawRange.count > 0 && debris.mesh.visible);
  assert(debris.mesh.geometry.attributes.position.array.every(Number.isFinite));
  floor = false;
  for (let i = 0; i < 42; i++) fx.update(1 / 60);
  assert(debris.pieces.length < n, 'removing floor wakes and releases shards');
  floor = true;
  for (const t of [BRICK, PLANK, METAL]) {
    fx.explodeBlock(3, 3, 3, t);
    for (let i = 0; i < 10; i++) fx.update(1 / 60);
  }
  assert(debris.pieces.length > 10 && debris.pieces.some((p) => !p.glass));
  const local = debris.spawned;
  fx.explodeBlock(100, 3, 3, BRICK);
  assert.equal(debris.spawned, local);
  for (let i = 0; i < 300; i++) fx.explodeBlock(i % 20, 3, 3, BRICK);
  assert(debris.pieces.length <= debris.limit);
  for (let i = 0; i < 265; i++) fx.update(1 / 60);
  assert.equal(debris.pieces.length, 0);
  assert.equal(debris.statics.size, 0);
  assert.equal(debris.mesh.visible, false);
  fx.dispose();
  assert.equal(scene.children.length, 0);
}
console.log('Rigid debris: glass/frame loss, live support removal, stone, timber, metal, limits and disposal OK');

// Subdivide long frames. Thin edges falling directly onto the seam between
// two solid cells should stay on the floor, even at 15 rendered fps.
{
  const get = (x, y, z) => (y === 0 ? STONE : AIR);
  const fx = new ImpactFX(new T.Scene(), new T.PerspectiveCamera(), get);
  await fx.breaks.enableFragments('medium');
  const debris = fx.breaks.rigid;
  for (const step of [1 / 60, 1 / 25, 1 / 15]) {
    for (let seed = 0; seed < 32; seed++) {
      debris.release(
        { x: 1.5, y: 3.5 + (seed % 4) * 4, z: 1.5 },
        [0.5, 1, 0.25],
        [0, 0, 1],
        'glass',
        0x9fd9f1,
        seed,
        9
      );
      const n = debris.pieces.length;
      assert(n > 0);
      for (let j = 0; j < 2.1 / step; j++) debris.tick(step);
      assert.equal(debris.pieces.length, n);
      assert(
        debris.pieces.every((p) => p.body.translation().y > 0.95),
        `seam contact at step ${step}, seed ${seed}`
      );
      for (let j = 0; j < 2.2 / step; j++) debris.tick(step);
    }
  }
  fx.dispose();
  console.log('Thin shard seam contacts at 60, 25 and 15 fps passed');
}
