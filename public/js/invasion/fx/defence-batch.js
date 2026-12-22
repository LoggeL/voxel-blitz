/**
 * All rigid parts of the towers, crates and mines in one multi-draw, all their lamps in a second one. The scene
 * graph keeps empty nodes where the meshes were: defences.js and assembly.js move and hide those, sync() copies
 * what changed. Without it a tower is five draws and four more in the shadow pass.
 *
 *   const batch = createDefenceBatch(group, createMaterial());
 *   const node = batch.part(geometry, parent, state)   state: a tower's own { defDamage, defFlash, defCut }, as uniforms
 *   const lamp = batch.lamp(parent, x, y, z, size)     lamp.material.color, lamp.scale, lamp.visible
 *   batch.release(node)                                 a part or a lamp
 *   batch.sync()                                        once per frame, after everything has moved
 */
import * as THREE from '../../vendor/three.module.js';
import { uploadInstances } from '../../weapons/instancing.js';

const LAMPS = 256;
/** Parts at the start, about 25 towers; every changed frame uploads one texture of this size, so it only grows on demand. */
const PARTS = 128;
/** Width of the state texture, one texel per part (read by createMaterial in defences.js). */
export const STATE_WIDTH = 16;

function createStates(capacity, from = null) {
  const data = new Float32Array(capacity * 4);
  if (from) data.set(from.image.data);
  const texture = new THREE.DataTexture(data, STATE_WIDTH, capacity / STATE_WIDTH, THREE.RGBAFormat, THREE.FloatType);
  texture.needsUpdate = true;
  return texture;
}

export function createDefenceBatch(group, { material, uniforms }) {
  let capacity = PARTS, states = createStates(capacity);
  uniforms.defStates.value = states;
  let mesh = null, vertices = 0, indices = 0, shown = 0;
  const shapes = new Map(), parts = new Set(), lamps = new Set();
  const lampMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 6), new THREE.MeshBasicMaterial(), LAMPS);
  lampMesh.name = 'invasion-defence-lamps';
  lampMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  lampMesh.setColorAt(0, new THREE.Color());
  lampMesh.count = 0;
  lampMesh.visible = lampMesh.frustumCulled = false;
  lampMesh.userData.noShadow = true;
  group.add(lampMesh);

  /** The geometry's place in the batch; new ones after the first draw send the whole batch again. */
  function shapeOf(geometry) {
    let id = shapes.get(geometry);
    if (id !== undefined) return id;
    const v = geometry.attributes.position.count, i = geometry.index.count;
    if (!mesh) {
      // Every shape there is fits (63 k vertices), with 16 bit indices.
      vertices = Math.max(65535, v); indices = Math.max(270336, i);
      mesh = new THREE.BatchedMesh(capacity, vertices, indices, material);
      mesh.name = 'invasion-defence-parts';
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = mesh.sortObjects = false;
      group.add(mesh);
    } else if (mesh.unusedVertexCount < v || mesh.unusedIndexCount < i) {
      mesh.setGeometrySize(vertices = Math.max(vertices * 2, vertices + v), indices = Math.max(indices * 2, indices + i));
    }
    shapes.set(geometry, id = mesh.addGeometry(geometry));
    return id;
  }

  function grow() {
    const old = states;
    mesh.setInstanceCount(capacity *= 2);
    uniforms.defStates.value = states = createStates(capacity, old);
    old.dispose();
  }

  /** Is the node shown, up to the group of the defences? */
  function visible(node) {
    for (let p = node; p; p = p.parent) {
      if (p === group) return true;
      if (!p.visible) return false;
    }
    return false;
  }

  /** Writes a part's transform and its tower's state where they differ. */
  function syncPart(node) {
    const { id, last, state } = node.part, on = visible(node);
    if (on !== node.part.on) mesh.setVisibleAt(id, node.part.on = on);
    if (!on) return;
    shown++;
    const e = node.matrixWorld.elements;
    for (let i = 0; i < 16; i++) {
      if (last[i] === e[i]) continue;
      last.set(e);
      mesh.setMatrixAt(id, node.matrixWorld);
      break;
    }
    const data = states.image.data, o = id * 4, damage = Math.fround(state.defDamage.value), flash = Math.fround(state.defFlash.value);
    const cut = Math.fround(state.defCut.value.x), cutting = state.defCut.value.y;
    if (data[o] === damage && data[o + 1] === flash && data[o + 2] === cut && data[o + 3] === cutting) return;
    data[o] = damage; data[o + 1] = flash; data[o + 2] = cut; data[o + 3] = cutting;
    states.needsUpdate = true;
  }

  return {
    shape: geometry => { shapeOf(geometry); },
    part(geometry, parent, state) {
      const node = new THREE.Object3D();
      parent.add(node);
      const shape = shapeOf(geometry);
      if (parts.size >= capacity) grow();
      node.part = { id: mesh.addInstance(shape), state, on: false, last: new Float64Array(16) };
      mesh.setVisibleAt(node.part.id, false);
      parts.add(node);
      return node;
    },
    lamp(parent, x, y, z, size) {
      const node = new THREE.Object3D();
      node.position.set(x, y, z);
      node.scale.setScalar(size);
      node.material = { color: new THREE.Color(0x49d8ff) };
      parent.add(node);
      lamps.add(node);
      return node;
    },
    release(node) {
      lamps.delete(node);
      if (parts.delete(node)) mesh.deleteInstance(node.part.id);
      node.removeFromParent();
    },
    sync() {
      shown = 0;
      for (const node of parts) syncPart(node);
      if (mesh) mesh.visible = shown > 0;
      let n = 0;
      for (const node of lamps) {
        if (n >= LAMPS || !visible(node)) continue;
        lampMesh.setMatrixAt(n, node.matrixWorld);
        lampMesh.setColorAt(n++, node.material.color);
      }
      lampMesh.count = n;
      lampMesh.visible = n > 0;
      uploadInstances(lampMesh);
    },
    /** For tests: parts and lamps drawn. */
    counts: () => ({ parts: shown, lamps: lampMesh.count, capacity }),
    dispose() {
      parts.clear(); lamps.clear(); shapes.clear();
      mesh?.removeFromParent(); mesh?.dispose();
      lampMesh.removeFromParent(); lampMesh.geometry.dispose(); lampMesh.material.dispose(); lampMesh.dispose();
      states.dispose();
    },
  };
}
