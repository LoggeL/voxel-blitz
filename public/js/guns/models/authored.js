import { blenderContract, createBlenderParts, hasBlenderAsset } from '../../engine/blender-assets.js';
import { disposeObjectTrees } from '../../engine/dispose.js';

/**
 * Parts of a baked-atlas Blender gun (tools/blender/titan-weapons): the full mesh, or the
 * reduced `<id>-world` mesh (same atlas, parts and anchors) for third person. Returns null
 * without the asset (Node tests, offline), so the builder falls back to its primitives.
 */
export function authoredGun(id, body, lod, required) {
  const world = lod === 'world' && hasBlenderAsset(`${id}-world`);
  const parts = createBlenderParts(world ? `${id}-world` : id);
  if (!parts) return null;
  const contract = blenderContract(id);
  if (!contract || required.some(name => !parts[name]?.children.length)) {
    disposeObjectTrees(Object.values(parts));
    return null;
  }
  body.userData.blenderAsset = id;
  body.userData.blenderLod = world ? 'world' : 'full';
  return { parts, contract, world };
}

/** The Blender iron sights or scope keep the group name attachments hide. */
export function factoryOptic(part, body) {
  part.name = 'factory-optic';
  body.add(part);
  return part;
}
