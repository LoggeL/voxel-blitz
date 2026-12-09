// A receiver or tube end close to the eye stands as a slab under the sight. While aiming, the rear of the gun
// narrows and its deck sinks along a taper that grows towards the eye; barrel, grips, magazines, hands, sights
// and optics keep their shape. First-person only: vertices move on private position copies (shared asset
// geometry is never written) and materials are untouched, so no shader program changes.
import * as THREE from '../vendor/three.module.js';

/** Gun-local z from which the taper is full; the stock tuck folds what lies behind. */
const END = 0.08;
// Below the pivot the narrowing fades out over this depth.
const FADE = 0.04;
// Hands, our own sight parts, and anything that turns about its own axis (it would wobble if bent at rest).
const KEEP = /^hand_|^ads_|spin|rotor|rotary|pulley|follower|needle|orb|arcs/;
// Share of the depth behind `back` that survives. Never zero: faces drawn into one plane would flicker.
const DEPTH_LEFT = 0.15;

const smooth = (a, b, v) => {
  const u = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

/** Matrix taking `object`'s local space into `root`'s. */
export function toRoot(object, root) {
  const matrix = new THREE.Matrix4();
  for (let node = object; node && node !== root; node = node.parent) {
    node.updateMatrix();
    matrix.premultiply(node.matrix);
  }
  return matrix;
}

/**
 * `from`: gun-local z where the taper starts; `x`/`y`: width and height left at the rear (height is measured
 * above `pivot`); `back`: a body that reaches to the eye is also drawn in towards this depth; `parts`: the bundle
 * groups that bend. Only what lies under the sight line (`ceiling`) bends, so nothing is ever drawn across it.
 * Call on a freshly built bundle after the sight split.
 */
export function createAdsRearTaper(bundle,
  { from = -0.28, x = 1, y = 1, pivot = 0, back = Infinity, parts = ['body', 'bolt', 'extra'] }) {
  const ceiling = -bundle.T.adsOffset.y + 0.002;
  /** Width and height factors at gun-local depth `z` for an aim share `t`. */
  const factors = (z, t) => {
    const w = smooth(from, END, z) * t;
    return { x: 1 - (1 - x) * w, y: 1 - (1 - y) * w };
  };
  /** Bend a gun-local point in place. */
  const bend = (point, t) => {
    if (point.y > ceiling) return point;
    const f = factors(point.z, t), above = smooth(pivot - FADE, pivot, point.y);
    point.x *= 1 - (1 - f.x) * above;
    if (point.y > pivot) point.y = pivot + (point.y - pivot) * f.y;
    if (point.z > back) point.z -= (point.z - back) * (1 - DEPTH_LEFT) * t * above;
    return point;
  };
  const items = [], point = new THREE.Vector3(), flash = bundle.flash?.grp;
  const take = (mesh) => {
    const matrix = toRoot(mesh, bundle.root), source = mesh.geometry, position = source.attributes.position;
    const moved = [], rest = [];
    for (let i = 0; i < position.count; i++) {
      point.fromBufferAttribute(position, i).applyMatrix4(matrix);
      if (point.z <= from) continue;
      moved.push(i);
      rest.push(point.x, point.y, point.z);
    }
    if (!moved.length) return;
    // A private position copy; every other attribute and the index stay shared.
    const geometry = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(source.attributes)) {
      geometry.setAttribute(name, name === 'position' ? attribute.clone() : attribute);
    }
    geometry.setIndex(source.index);
    for (const group of source.groups) geometry.addGroup(group.start, group.count, group.materialIndex);
    geometry.setDrawRange(source.drawRange.start, source.drawRange.count);
    // Points only move inwards, so the authored bounds still enclose them.
    if (!source.boundingSphere) source.computeBoundingSphere();
    geometry.boundingSphere = source.boundingSphere.clone();
    mesh.geometry = geometry;
    items.push({ attribute: geometry.attributes.position, moved, rest: Float32Array.from(rest), inverse: matrix.invert() });
  };
  const visit = (object) => {
    if (object === flash || KEEP.test(object.name)) return;
    if (object.isMesh && !object.isInstancedMesh && !object.isSkinnedMesh
      && ![].concat(object.material).some((material) => material.isShaderMaterial)) take(object);
    for (const child of object.children) visit(child);
  };
  for (const part of parts) if (bundle[part]) visit(bundle[part]);

  let last = 0;
  return {
    bend,
    apply(t) {
      if (t === last) return;
      last = t;
      for (const { attribute, moved, rest, inverse } of items) {
        for (let k = 0; k < moved.length; k++) {
          bend(point.set(rest[k * 3], rest[k * 3 + 1], rest[k * 3 + 2]), t).applyMatrix4(inverse);
          attribute.setXYZ(moved[k], point.x, point.y, point.z);
        }
        attribute.needsUpdate = true;
      }
    },
  };
}
