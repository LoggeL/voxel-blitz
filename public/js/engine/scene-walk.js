// The world scene's one walk per frame. three recomputes the matrices of every
// node, hidden ones too, and the far fog used to walk the whole graph again to
// find new materials. Half the nodes of a big map are hidden (pooled units,
// closed views, meshes merged into another one), so this walk stops at them and
// binds materials on the way.

import * as THREE from '../vendor/three.module.js';

const plainUpdate = THREE.Object3D.prototype.updateMatrixWorld;
const cameraUpdate = THREE.Camera.prototype.updateMatrixWorld;
/** Every so many walks materials of hidden subtrees are bound too, so a view compiled while hidden has its final program. */
const HIDDEN_EVERY = 32;

/**
 * Replace `scene.updateMatrixWorld`. A hidden subtree keeps the matrices it had
 * and is brought up to date by the first walk that finds it visible again; code
 * that reads a hidden object's place uses getWorldPosition or updateWorldMatrix,
 * as it must anyway between two frames. `bindMaterial` (optional, set by the far
 * fog) sees each material before the frame looks up its programs.
 */
export function installSceneWalk(scene) {
  const walk = { bindMaterial: null, hiddenDue: HIDDEN_EVERY };

  const bind = (material) => {
    if (Array.isArray(material)) for (let i = 0; i < material.length; i++) walk.bindMaterial(material[i]);
    else walk.bindMaterial(material);
  };
  const bindTree = (object) => {
    if (object.material) bind(object.material);
    const children = object.children;
    for (let i = 0; i < children.length; i++) bindTree(children[i]);
  };

  const visit = (object, force) => {
    if (object.visible === false) {
      // Whoever shows it again gets this node and, through `force`, all below it.
      object.matrixWorldNeedsUpdate = true;
      if (walk.hiddenDue === 0 && walk.bindMaterial !== null) bindTree(object);
      return;
    }
    const update = object.updateMatrixWorld;
    if (update !== plainUpdate && update !== cameraUpdate) {
      object.updateMatrixWorld(force);
      if (walk.bindMaterial !== null) bindTree(object);
      return;
    }
    if (object.matrixAutoUpdate) object.updateMatrix();
    if (object.matrixWorldNeedsUpdate || force) {
      if (object.matrixWorldAutoUpdate === true) {
        if (object.parent === null) object.matrixWorld.copy(object.matrix);
        else object.matrixWorld.multiplyMatrices(object.parent.matrixWorld, object.matrix);
      }
      object.matrixWorldNeedsUpdate = false;
      force = true;
    }
    if (walk.bindMaterial !== null && object.material) bind(object.material);
    const children = object.children;
    for (let i = 0, l = children.length; i < l; i++) visit(children[i], force);
    if (update === cameraUpdate) object.matrixWorldInverse.copy(object.matrixWorld).invert();
  };

  scene.updateMatrixWorld = (force) => {
    walk.hiddenDue = walk.hiddenDue === 0 ? HIDDEN_EVERY : walk.hiddenDue - 1;
    visitScene(scene, force);
  };
  const visitScene = (root, force) => {
    if (root.matrixAutoUpdate) root.updateMatrix();
    if (root.matrixWorldNeedsUpdate || force) {
      root.matrixWorld.copy(root.matrix);
      root.matrixWorldNeedsUpdate = false;
      force = true;
    }
    const children = root.children;
    for (let i = 0; i < children.length; i++) visit(children[i], force);
  };
  return walk;
}
