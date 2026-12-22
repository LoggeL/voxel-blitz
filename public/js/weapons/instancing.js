// Allocation-conscious helpers shared by the weapon-effects pools.
import * as THREE from '../vendor/three.module.js';

const HIDDEN_MATRIX = new THREE.Matrix4().makeScale(0, 0, 0);

/** Hide an instance without allocating a throwaway transform. */
export function hideInstance(mesh, index) {
  mesh.setMatrixAt(index, HIDDEN_MATRIX);
}

/**
 * Upload items start..end of a dynamic attribute instead of its whole capacity. Calls before the next
 * draw widen the pending range, so a hidden mesh loses nothing. (To WebGL a range of 0 means "all".)
 */
export function uploadRange(attribute, end, start = 0) {
  if (!attribute || end <= start) return;
  const { itemSize, updateRanges } = attribute;
  let from = start * itemSize, to = end * itemSize;
  for (const range of updateRanges) {
    from = Math.min(from, range.start);
    to = Math.max(to, range.start + range.count);
  }
  attribute.clearUpdateRanges();
  attribute.addUpdateRange(from, to - from);
  attribute.needsUpdate = true;
}

/** Upload the `count` items of a ring buffer written from `start` on: two ranges where it wrapped round. */
export function uploadRing(attribute, start, count) {
  if (!(count > 0)) return;
  const { itemSize, count: capacity } = attribute;
  // Ranges also pile up while the mesh is hidden: then everything goes once.
  if (count >= capacity || attribute.updateRanges.length > 16) {
    attribute.clearUpdateRanges();
    attribute.addUpdateRange(0, capacity * itemSize);
  } else {
    const tail = Math.min(count, capacity - start);
    attribute.addUpdateRange(start * itemSize, tail * itemSize);
    if (count > tail) attribute.addUpdateRange(0, (count - tail) * itemSize);
  }
  attribute.needsUpdate = true;
}

/** uploadRange for the transforms and colours of an InstancedMesh. */
export function uploadInstances(mesh, end = mesh.count, start = 0) {
  uploadRange(mesh.instanceMatrix, end, start);
  uploadRange(mesh.instanceColor, end, start);
}

/** For pooled groups that hide most of the time: their matrices are only worked out while they show. */
export function restWhileHidden(object) {
  const update = object.updateMatrixWorld;
  object.updateMatrixWorld = function (force) { if (this.visible) update.call(this, force); };
  return object;
}

/** Select the most-expired slot, matching the effects pools' overwrite policy. */
export function freeOldestIndex(slots) {
  let oldest = 0;
  let oldestAge = -1;
  for (let i = 0; i < slots.length; i++) {
    const age = slots[i].t / (slots[i].life || 1);
    if (age > oldestAge) {
      oldestAge = age;
      oldest = i;
    }
  }
  slots[oldest].active = false;
  return oldest;
}

export function makeImpactCrossGeometry() {
  const positions = new Float32Array([
    -1, -0.07, 0, 1, -0.07, 0, 1, 0.07, 0,
    -1, -0.07, 0, 1, 0.07, 0, -1, 0.07, 0,
    -0.07, -1, 0, 0.07, -1, 0, 0.07, 1, 0,
    -0.07, -1, 0, 0.07, 1, 0, -0.07, 1, 0,
  ]);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  return geometry;
}
