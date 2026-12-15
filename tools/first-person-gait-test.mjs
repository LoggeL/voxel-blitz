import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from '../public/js/vendor/three.module.js';
import { makeFirstPersonBody, updateFirstPersonBody, resetFirstPersonBody, disposeFirstPersonBody }
  from '../public/js/player/first-person-body.js';

// Node builds the procedural fallback. Carry the delivered vertices through
// the same joint matrices as the renderer to test the actual boot tread too.
const assets = new URL('../public/assets/blender/', import.meta.url);
const gltf = JSON.parse(await readFile(new URL('rivet.gltf', assets), 'utf8'));
const bin = await readFile(new URL('rivet.bin', assets));
const parts = {};
for (const name of ['lBoot', 'rBoot', 'lKnee', 'rKnee', 'torso']) {
  const mesh = gltf.meshes.find(m => m.name === name);
  const vertices = [];
  for (const primitive of mesh.primitives) {
    const position = gltf.accessors[primitive.attributes.POSITION];
    const view = gltf.bufferViews[position.bufferView];
    const offset = bin.byteOffset + view.byteOffset + (position.byteOffset || 0);
    const data = new Float32Array(bin.buffer, offset, position.count * 3);
    for (let i = 0; i < data.length; i += 3) {
      const v = new THREE.Vector3().fromArray(data, i);
      if (name === 'torso') v.multiply(new THREE.Vector3(1, 0.56 / 0.5, 0.62));
      vertices.push(v);
    }
  }
  parts[name] = vertices;
}

const point = new THREE.Vector3();
function minimum(node, name, axis) {
  let low = Infinity;
  for (const v of parts[name]) low = Math.min(low, point.copy(v).applyMatrix4(node.matrixWorld)[axis]);
  return low;
}
const body = makeFirstPersonBody();
const origin = new THREE.Vector3();
const feet = [[body.left, 'l'], [body.right, 'r']];
const step = (phase, forward, lateral = 0, crouch = false, prone = 0, extra = {}) => {
  const contact = Object.freeze({ phase, landing: 0 });
  updateFirstPersonBody(body, 1 / 60, origin, 0, Math.hypot(forward, lateral), crouch, true, 0, 1, false,
    prone, { groundContact: contact, forwardSpeed: forward, lateralSpeed: lateral, ...extra });
  body.group.updateMatrixWorld(true);
};
const sole = (boot, side) => body.group.userData.blenderAsset
  ? minimum(boot, side + 'Boot', 'y') : new THREE.Box3().setFromObject(boot, true).min.y;

try {
  for (const rivet of [false, true]) {
    if (rivet) body.group.userData.blenderAsset = 'rivet';
    for (const [forward, lateral] of [[6.2, 0], [-4.4, 0], [0, 4.4], [3, -3]]) {
      resetFirstPersonBody(body);
      for (let i = 0; i < 80; i++) step(0, forward, lateral);
      for (let i = 0; i < 192; i++) {
        const phase = i * Math.PI / 32;
        step(phase, forward, lateral, i >= 64 && i < 144);
        for (const [{ leg, knee, boot, side }, name] of feet) {
          const height = sole(boot, name);
          assert.ok(height > -0.00001 && height < 0.16, 'sole stays above the floor throughout the stride');
          if (side * Math.cos(phase) >= -1e-8) assert.ok(height < 0.00001, 'support tread stays planted');
          assert.ok(knee.rotation.x <= 0, 'knee never bends backwards');
          if (rivet) assert.ok(minimum(knee, name + 'Knee', 'y') > 0, 'knee pad clears the ground');
          assert.ok(leg.position.y === body.left.leg.position.y, 'both thighs share the same pelvis height');
        }
        if (rivet) assert.ok(minimum(body.torso, 'torso', 'z') > 0, 'chest stays behind the camera');
      }
    }
  }

  resetFirstPersonBody(body);
  for (let i = 0; i < 90; i++) step(Math.PI / 2, 5.8);
  const pitch = boot => new THREE.Euler().setFromRotationMatrix(boot.matrixWorld).x;
  assert.ok(pitch(body.left.boot) > 0.12 && pitch(body.right.boot) < -0.22, 'heel strike meets opposite toe-off');
  assert.ok(body.hips.rotation.y * body.torso.rotation.y < 0, 'pelvis and shoulders counter-rotate');
  step(0, 5.8);
  const sway = body.hips.position.x;
  assert.ok(sway > 0.02 && sole(body.left.boot, 'l') > 0.11, 'weight transfers to the supporting side');
  step(0, 5.8, 0, false, 0, { reducedMotion: true });
  assert.ok(body.hips.position.x < 0.2 * sway && sole(body.right.boot, 'r') < 0.00001,
    'reduced motion damps sway without losing foot contact');

  for (const crouch of [false, true]) {
    for (let i = 0; i < 90; i++) step(0, 1.15, 0, crouch);
    for (let i = 0; i <= 96; i++) {
      step(i / 9, 1.15, 0, crouch, 1 - Math.abs(1 - i / 48));
      for (const [{ knee, boot }, name] of feet) {
        assert.ok(sole(boot, name) >= -0.00001 && minimum(knee, name + 'Knee', 'y') > 0,
          'shins and toes clear the ground while going prone and rising');
      }
      assert.ok(minimum(body.torso, 'torso', 'z') > 0, 'prone chest clears the camera');
    }
  }
} finally {
  disposeFirstPersonBody(body);
}
console.log('First-person gait passed: RIVET and fallback contact, foot roll, crouch, prone, counter-rotation and reduced motion.');
