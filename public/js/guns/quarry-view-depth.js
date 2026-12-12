// The jaws extend nearly a metre past the eye. Keep the rig in the near
// half of the depth buffer without moving its sockets, changing lighting
// or losing self-occlusion between the gloves, optic and captured material.
// With a 5 cm near plane, the world owns its normal depth beyond 10 cm.
export function bindQuarryViewDepth(eye, ...roots) {
  const saved = new WeakMap();
  function before(renderer, scene, camera, geometry, material, group) {
    saved.get(this).before.call(this, renderer, scene, camera, geometry, material, group);
    if (camera === eye) renderer.getContext().depthRange(0, 0.5);
  }
  function after(renderer, scene, camera, geometry, material, group) {
    // Three interleaves opaque and transparent draws with the rest of the
    // scene. Restore the WebGL default before every subsequent object.
    if (camera === eye) renderer.getContext().depthRange(0, 1);
    saved.get(this).after.call(this, renderer, scene, camera, geometry, material, group);
  }

  // The actual block, mounted optics and baked sleeves can arrive after
  // equip. Listen only for graph changes, never walk the rig during a frame.
  const added = event => event.child.traverse(attach);
  const removed = event => event.child.traverse(detach);
  function attach(node) {
    node.addEventListener('childadded', added);
    node.addEventListener('childremoved', removed);
    if (!node.isMesh) return;
    saved.set(node, { before: node.onBeforeRender, after: node.onAfterRender });
    node.onBeforeRender = before;
    node.onAfterRender = after;
  }
  function detach(node) {
    node.removeEventListener('childadded', added);
    node.removeEventListener('childremoved', removed);
    if (!node.isMesh) return;
    const previous = saved.get(node);
    if (node.onBeforeRender === before) node.onBeforeRender = previous.before;
    if (node.onAfterRender === after) node.onAfterRender = previous.after;
    saved.delete(node);
  }
  for (const root of roots) root?.traverse(attach);
  return () => { for (const root of roots) root?.traverse(detach); };
}
