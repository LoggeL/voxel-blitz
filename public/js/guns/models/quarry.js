import * as THREE from '../../vendor/three.module.js';
import { blenderContract, createBlenderParts, hasBlenderAsset } from '../../engine/blender-assets.js';
import { disposeObjectTrees } from '../../engine/dispose.js';
import { buildFallback } from './quarry-fallback.js';

// QV-6 QUARRY. Authoring markers in tools/blender/quarry/geometry.py and the
// rig use the same metre-scale coordinates. Every moving part has its origin
// on its own bearing. The held block is attached by the presentation layer.
const FALLBACK_MARKERS = {
  leftFork: [-.060, .071, -.458], rightFork: [.060, .071, -.458],
  rotor: [0, .063, -.243], latch: [-.057, -.004, -.175],
  core: [0, .146, -.570], trigger: [0, -.024, -.134], needle: [-.042, .103, .057],
};
const JOINTS = ['leftFork', 'rightFork', 'rotor', 'latch'];

export function build({ kit, groups, lod }) {
  const { body, mag, trigger, extra } = groups;
  const world = lod === 'world' && hasBlenderAsset('quarry-world');
  const asset = world ? 'quarry-world' : 'quarry';
  const contract = blenderContract(asset);
  const pivot = name => contract?.markers?.[name] ?? FALLBACK_MARKERS[name];
  const mechanism = { mag, cells: [], emitters: [] };
  for (const name of [...JOINTS, 'core']) {
    const part = new THREE.Group();
    part.name = 'quarry-' + name;
    part.position.fromArray(pivot(name));
    body.add(part);
    mechanism[name] = part;
  }
  trigger.position.fromArray(pivot('trigger'));
  body.userData.sightHeight = contract?.sightHeight ?? .158;
  extra.userData.quarry = mechanism;

  const mount = { body, mag, trigger };
  for (const key of JOINTS) mount[key] = mechanism[key];
  for (let i = 0; i < 6; i++) {
    const cell = new THREE.Group();
    cell.position.set(0, -.067, -.184 - .018 * i);
    cell.name = 'quarry-cell-' + i;
    mechanism.cells.push(cell);
    mag.add(cell);
    mount['cell' + i] = cell;
  }
  // The vacuum dial faces back and up towards the player. Keep its local Z
  // as the pivot axis, independent of the movements of the housing.
  const dial = new THREE.Group();
  dial.name = 'quarry-dial';
  dial.position.fromArray(pivot('needle'));
  dial.rotation.set(-.38, -.405, 0, 'YXZ');
  dial.updateMatrix();
  const needle = new THREE.Group();
  needle.name = 'quarry-needle';
  dial.add(needle);
  body.add(dial);
  mechanism.needle = mount.needle = needle;

  const names = Object.keys(mount);
  const parts = createBlenderParts(asset, { names });
  if (!parts || names.some(name => !parts[name]?.children.length)) {
    if (parts) disposeObjectTrees(Object.values(parts));
    buildFallback({ kit, groups, mechanism, dial, lod });
    return true;
  }
  const emitters = new Set();
  for (const [name, joint] of Object.entries(mount)) {
    for (const mesh of parts[name].children.slice()) {
      if (joint === needle) mesh.applyMatrix4(dial.matrix.clone().invert());
      else mesh.position.sub(joint.position);
      joint.add(mesh);
      if (mesh.material.userData.partMaterial === 'field') emitters.add(mesh.material);
    }
  }
  mechanism.emitters.push(...emitters);
  body.userData.blenderAsset = 'quarry';
  body.userData.blenderLod = world ? 'world' : 'full';
  return true;
}
