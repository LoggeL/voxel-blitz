// The two scene-graph shortcuts must be invisible: the scene walk leaves the
// matrices three would, and a batched operator puts every vertex where the
// parts it replaces had it, alive, reaching, hidden in part and dead.
import assert from 'node:assert/strict';
import * as THREE from '../public/js/vendor/three.module.js';
import { installSceneWalk } from '../public/js/engine/scene-walk.js';
import { configureSceneFarFog } from '../public/js/engine/fog-chunk.js';
import { renderDistanceProfile } from '../public/js/engine/render-distance.js';
import { beginAvatarDeath, disposeAvatar, makeAvatar, resetAvatarPose, updateAvatarDeath, updateAvatarStancePose, updateAvatarWeaponPose } from '../public/js/avatar/avatar.js';
import { BodyBatch } from '../public/js/avatar/body-batch.js';
import { bindRivetDetail, loadRivetDetail } from '../public/js/engine/rivet-detail.js';

globalThis.document = { createElement: () => ({ getContext: () => new Proxy({}, { get: (object, key) => object[key] ?? (() => {}) }) }) };

{
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(), hands = new THREE.Group();
  const shown = new THREE.Group(), hidden = new THREE.Group(), mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshLambertMaterial());
  scene.add(camera, shown, hidden); camera.add(hands); hidden.add(new THREE.Group().add(mesh));
  let flushed = 0;
  const own = new THREE.Group();
  own.updateMatrixWorld = function (force) { flushed++; THREE.Group.prototype.updateMatrixWorld.call(this, force); };
  shown.add(own);
  const walk = installSceneWalk(scene);
  const release = configureSceneFarFog(scene, renderDistanceProfile('longwatch', 'high'), walk);
  camera.position.set(3, 4, 5); hands.position.x = 1; shown.position.y = 2; hidden.position.z = 7; hidden.visible = false;
  scene.updateMatrixWorld();
  assert.deepEqual(new THREE.Vector3().setFromMatrixPosition(hands.matrixWorld).toArray(), [4, 4, 5]);
  assert.ok(camera.matrixWorldInverse.equals(camera.matrixWorld.clone().invert()), 'the camera keeps its inverse');
  assert.equal(own.matrixWorld.elements[13], 2); assert.equal(flushed, 1, 'an object with its own update keeps it');
  assert.equal(mesh.matrixWorld.elements[14], 0, 'a hidden subtree is not walked');
  shown.still = true; shown.position.y = 5;
  scene.updateMatrixWorld();
  assert.equal(shown.matrixWorld.elements[13], 2, 'what its owner calls still is passed by');
  shown.still = false; shown.position.y = 2; flushed = 0;
  hidden.visible = true;
  const late = new THREE.MeshLambertMaterial();
  shown.add(new THREE.Mesh(new THREE.BoxGeometry(), late));
  scene.updateMatrixWorld();
  assert.equal(mesh.matrixWorld.elements[14], 7, 'and is right in the frame that shows it');
  const pool = new THREE.InstancedMesh(new THREE.BoxGeometry(), late, 4);
  pool.count = 0; shown.add(pool);
  scene.updateMatrixWorld();
  assert.ok(pool.layers.test(camera.layers), 'an empty pool is drawn once, for its program');
  scene.updateMatrixWorld();
  assert.ok(!pool.layers.test(camera.layers), 'then left out of the frame');
  pool.count = 1;
  scene.updateMatrixWorld();
  assert.ok(pool.layers.test(camera.layers), 'until it holds something');
  const cut = new THREE.MeshDepthMaterial(), boxes = [0, 1, 2, 3].map(() => new THREE.Mesh(pool.geometry, late));
  for (const box of boxes) { box.castShadow = true; shown.add(box); }
  boxes[0].customDepthMaterial = cut; boxes[1].add(boxes[3]);
  let seen = null;
  const renderer = { shadowMap: { render(lights, root) { seen = root; } } }, stop = walk.castFor(renderer);
  scene.updateMatrixWorld();
  renderer.shadowMap.render([], scene, camera);
  assert.deepEqual(seen.children.filter(object => object !== own), [boxes[1], boxes[2], boxes[0]], 'casters by depth material, outermost only');
  stop(); renderer.shadowMap.render([], scene, camera);
  assert.equal(seen, scene);
  if (walk.bindMaterial) assert.ok(late.defines?.VB_FAR_FADE_START, 'a late material is bound before the frame draws it');
  release();
}

const avatar = makeAvatar('batch', 'Batch', 'alpha');
// Page-owned parts with a far level, like the shipped model: every other one is too small to be seen from afar.
let fitting = 0;
avatar.group.traverse(object => { if (object.isMesh) Object.assign(object.geometry.userData, { pageOwned: true, rivetFarIndices: fitting++ % 2 ? -1 : 0 }); });
await loadRivetDetail({ scene: avatar.group, parser: { getDependency: async () => new THREE.BufferAttribute(new Uint16Array([0, 1, 2]), 1) } });
bindRivetDetail(avatar);
const vertices = () => {
  avatar.group.updateMatrixWorld(true);
  const out = [];
  for (const { mesh, geometry } of parts) for (let i = 0, p = geometry.attributes.position; i < p.count; i += 5) {
    out.push(new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld));
  }
  return out;
};
const batched = batch => {
  avatar.group.updateMatrixWorld(true);
  batch.palette.update();
  const { position, skinIndex } = batch.meshes[0].geometry.attributes, bone = new THREE.Matrix4(), out = [];
  let start = 0;
  for (const { geometry } of parts) {
    const { count } = geometry.attributes.position;
    for (let i = 0; i < count; i += 5) {
      const v = new THREE.Vector3().fromBufferAttribute(position, start + i);
      out.push(v.applyMatrix4(bone.fromArray(batch.palette.data, skinIndex.getX(start + i) * 16)).applyMatrix4(batch.meshes[0].matrixWorld));
    }
    start += count;
  }
  return out;
};
const same = (a, b, what) => {
  assert.equal(a.length, b.length);
  const off = Math.max(...a.map((v, i) => v.distanceTo(b[i])));
  assert.ok(off < 2e-3, `${what}: ${off} m off`);
};
const pose = (weapon, extra) => {
  avatar.group.position.set(812.4, 21, 166.2); avatar.group.rotation.y = 1.1;
  for (let i = 0; i < 30; i++) { updateAvatarWeaponPose(avatar, { weapon, dt: 1 / 30, ...extra }); updateAvatarStancePose(avatar, extra); }
};

const batch = avatar.bodyBatch = BodyBatch.for(avatar);
assert.ok(batch?.attached);
const parts = batch.entries, drawn = batch.meshes.length;
assert.ok(drawn < parts.length / 3, `${parts.length} parts draw as ${drawn} meshes`);
assert.ok(parts.every(({ mesh }) => mesh.parent === null), 'the parts are out of the graph');
assert.equal(batch.meshes.filter(mesh => mesh.userData.vbShadowPart).length, 1, 'one mesh casts for the body');
for (const [name, weapon, extra] of [['standing', 0, {}], ['leaning crouch', 3, { crouching: true, leanT: 1, pitch: 1.2 }], ['prone run', 1, { proneT: 1, stride: 0.4, swing: 0.3 }]]) {
  batch.release();
  pose(weapon, extra);
  const expected = vertices();
  batch.attach();
  same(batched(batch), expected, name);
}
// From afar the batch swaps its index, and a body batched again out there (a new skin, a death) is the same body.
const full = batch.meshes.reduce((sum, mesh) => sum + mesh.geometry.drawRange.count, 0), expected = batched(batch);
avatar.group.updateCharacterDetail({ eye: new THREE.Vector3(), focalScale: 1 });
const trimmed = batch.meshes.reduce((sum, mesh) => sum + mesh.geometry.drawRange.count, 0);
assert.ok(trimmed > 0 && trimmed < full / 4, `${full} indices up close, ${trimmed} from afar`);
batch.release();
assert.ok(batch.attach(), 'a distant body batches again');
same(batched(batch), expected, 'distant');
assert.equal(batch.meshes.reduce((sum, mesh) => sum + mesh.geometry.drawRange.count, 0), trimmed);

avatar.pack.visible = false;
batch.palette.update();
const packSlot = batch.palette.joints.findIndex(joint => joint.node === avatar.pack);
assert.ok(batch.palette.data.subarray(packSlot * 16, packSlot * 16 + 16).every(value => value === 0), 'a hidden joint collapses its parts');
avatar.pack.visible = true;

beginAvatarDeath(avatar, 0, null);
for (let i = 0; i < 20; i++) updateAvatarDeath(avatar, 1 / 60, 0, null);
assert.ok(batch.attached && avatar.limbStates[0].bounds.min.x < avatar.limbStates[0].bounds.max.x, 'the pieces took their bounds from the parts');
const dead = batched(batch);
batch.sphere.clone().applyMatrix4(batch.meshes[0].matrixWorld);
assert.ok(dead.every(v => v.distanceTo(batch.root.position) < batch.sphere.radius), 'the cull sphere holds every loose piece');
batch.release();
same(dead, vertices(), 'dead');
resetAvatarPose(avatar);
assert.equal(batch.root.position.lengthSq(), 0);
disposeAvatar(avatar);
console.log(`scene walk and body batch match three's own (${parts.length} parts, ${drawn} draws)`);
