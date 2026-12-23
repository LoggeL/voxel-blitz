// The world scene's one walk per frame. three recomputes the matrices of every
// node, hidden ones too, and the far fog used to walk the whole graph again to
// find new materials. Half the nodes of a big map are hidden (pooled units,
// closed views, meshes merged into another one), so this walk stops at them and
// binds materials on the way. It also takes meshes with nothing to draw out of
// the render lists (three sets up program, uniforms and buffers for a pool of
// zero instances before it notices) and lists the shadow casters by program, so
// the shadow pass neither walks the scene again nor switches back and forth.

import * as THREE from '../vendor/three.module.js';

const plainUpdate = THREE.Object3D.prototype.updateMatrixWorld;
const cameraUpdate = THREE.Camera.prototype.updateMatrixWorld;
/** Every so many walks materials of hidden subtrees are bound too, so a view compiled while hidden has its final program. */
const HIDDEN_EVERY = 32;

/**
 * Replace `scene.updateMatrixWorld`. A hidden subtree keeps the matrices it had
 * and is brought up to date by the first walk that finds it visible again; code
 * that reads a hidden object's place uses getWorldPosition or updateWorldMatrix,
 * as it must anyway between two frames. `object.still = true` is an owner's word
 * that nothing on or below a shown object changed since the last walk (and that
 * it is too far away to cast); the walk then passes it by.
 *
 * `bindMaterial` (optional, set by the far fog) sees each material before the
 * frame looks up its programs. `castFor(renderer)` hands the shadow pass this
 * walk's casters until the function it returns is called.
 */
export function installSceneWalk(scene) {
  const walk = { bindMaterial: null, hiddenDue: HIDDEN_EVERY };
  // Empty meshes and the layers they had. The first empty frame still draws, so a pool's program is set up before its first use.
  const empty = new WeakMap();
  const skipEmpty = (object, geometry) => {
    if (object.count === 0 || geometry.instanceCount === 0 || geometry.drawRange.count === 0) {
      if (!empty.has(object)) empty.set(object, object.layers.mask);
      else object.layers.mask = 0;
    } else if (object.layers.mask === 0 && empty.has(object)) object.layers.mask = empty.get(object);
  };

  // Outermost visible casters: the shadow pass visits what hangs below them itself.
  // The rest is listed by depth material: every change of program, or of a shared
  // material between plain and instanced meshes, costs more than a draw.
  const casters = [], byDepth = new Map();
  const cast = (object) => {
    const own = object.customDepthMaterial ?? (object.isInstancedMesh ? (object.instanceColor ? 'tinted' : 'instanced') : undefined);
    if (own === undefined) { casters.push(object); return; }
    let list = byDepth.get(own);
    if (!list) byDepth.set(own, list = []);
    list.push(object);
  };
  const shadowRoot = { visible: true, layers: { test: () => false }, children: casters };

  const bind = (material) => {
    if (Array.isArray(material)) for (let i = 0; i < material.length; i++) walk.bindMaterial(material[i]);
    else walk.bindMaterial(material);
  };
  const bindTree = (object) => {
    if (object.material) bind(object.material);
    const children = object.children;
    for (let i = 0; i < children.length; i++) bindTree(children[i]);
  };

  const visit = (object, force, inCaster) => {
    if (object.visible === false) {
      // Whoever shows it again gets this node and, through `force`, all below it.
      object.matrixWorldNeedsUpdate = true;
      if (walk.hiddenDue === 0 && walk.bindMaterial !== null) bindTree(object);
      return;
    }
    if (object.still === true) return;
    const update = object.updateMatrixWorld;
    if (update !== plainUpdate && update !== cameraUpdate) {
      object.updateMatrixWorld(force);
      if (walk.bindMaterial !== null) bindTree(object);
      if (!inCaster) casters.push(object);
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
    if (object.material !== undefined) {
      if (walk.bindMaterial !== null) bind(object.material);
      if (object.geometry !== undefined) skipEmpty(object, object.geometry);
      if (object.castShadow && !inCaster) { cast(object); inCaster = true; }
    }
    const children = object.children;
    for (let i = 0, l = children.length; i < l; i++) visit(children[i], force, inCaster);
    if (update === cameraUpdate) object.matrixWorldInverse.copy(object.matrixWorld).invert();
  };

  scene.updateMatrixWorld = (force) => {
    walk.hiddenDue = walk.hiddenDue === 0 ? HIDDEN_EVERY : walk.hiddenDue - 1;
    casters.length = 0;
    for (const list of byDepth.values()) list.length = 0;
    visitScene(scene, force);
    for (const list of byDepth.values()) for (let i = 0; i < list.length; i++) casters.push(list[i]);
  };
  walk.castFor = (renderer) => {
    const map = renderer?.shadowMap, draw = map?.render;
    if (typeof draw !== 'function') return () => {};
    const render = (lights, root, camera) => draw.call(map, lights, root === scene ? shadowRoot : root, camera);
    map.render = render;
    return () => { if (map.render === render) map.render = draw; };
  };
  const visitScene = (root, force) => {
    if (root.matrixAutoUpdate) root.updateMatrix();
    if (root.matrixWorldNeedsUpdate || force) {
      root.matrixWorld.copy(root.matrix);
      root.matrixWorldNeedsUpdate = false;
      force = true;
    }
    const children = root.children;
    for (let i = 0; i < children.length; i++) visit(children[i], force, false);
  };
  return walk;
}
