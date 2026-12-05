// Aiming down sights puts the eye over the stock: in life it sits in the shoulder, under and behind the
// view. Drawn there, its end face stands as a slab below the sight, so the first-person rig folds the rear
// furniture into the receiver as the sight comes up. Presentation only: pose, sight line and aim are untouched.
import * as THREE from '../vendor/three.module.js';

/** A rigid piece centred this far behind the gun origin (gun-local +z, towards the eye) is stock. */
export const ADS_TUCK_Z = 0.1;
// Rear sights and optics reach within this of the sight line and stay.
const SIGHT_CLEARANCE = 0.025;
// Not stock: the pick, and the SUDSBLASTER bulb and RIPTIDE brace, whose rear halves would be cut open.
const KEEP_WHOLE = new Set(['knife', 'bubble', 'glaive']);
// Share of the aim blend over which the stock folds away.
const FROM = 0.15, TO = 0.85;

/** Vertex -> connected piece (shared triangles or welded positions). */
export function pieces(geometry) {
  const position = geometry.attributes.position, index = geometry.index;
  const parent = new Int32Array(position.count).map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  const weld = new Map();
  for (let i = 0; i < position.count; i++) {
    const key = `${Math.round(position.getX(i) * 2e4)},${Math.round(position.getY(i) * 2e4)},${Math.round(position.getZ(i) * 2e4)}`;
    const seen = weld.get(key);
    if (seen === undefined) weld.set(key, i); else parent[find(i)] = find(seen);
  }
  const corners = index ? index.count : position.count;
  const vertex = (i) => (index ? index.getX(i) : i);
  for (let i = 0; i + 2 < corners; i += 3) {
    const a = find(vertex(i));
    parent[find(vertex(i + 1))] = a;
    parent[find(vertex(i + 2))] = a;
  }
  return { find, corners, vertex };
}

/** Same vertex buffers, a subset of the triangles. */
export function subset(source, indices) {
  const geometry = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(source.attributes)) geometry.setAttribute(name, attribute);
  geometry.setIndex(indices);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

/** The mesh's rear pieces as their own mesh (the mesh itself when it is all rear), or null. */
function splitRear(mesh, offset, topLimit, folded) {
  mesh.updateMatrix();
  const { find, corners, vertex } = pieces(mesh.geometry);
  const position = mesh.geometry.attributes.position, point = new THREE.Vector3();
  const boxes = new Map();
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i).applyMatrix4(mesh.matrix).add(offset);
    const root = find(i);
    if (!boxes.has(root)) boxes.set(root, new THREE.Box3());
    boxes.get(root).expandByPoint(point);
  }
  const front = [], rear = [];
  for (let i = 0; i + 2 < corners; i += 3) {
    const box = boxes.get(find(vertex(i)));
    const behind = (box.min.z + box.max.z) / 2 > ADS_TUCK_Z && box.max.y < topLimit;
    (behind ? rear : front).push(vertex(i), vertex(i + 1), vertex(i + 2));
    if (behind) folded.add(box);
  }
  if (!rear.length) return null;
  if (!front.length) return mesh;
  const part = mesh.clone(false);
  part.name = `${mesh.name}_stock`;
  part.geometry = subset(mesh.geometry, rear);
  mesh.geometry = subset(mesh.geometry, front);
  mesh.parent.add(part);
  return part;
}

/**
 * Split one freshly built first-person bundle. Returns `apply(aim)` (aim 0..1) or null for a gun with
 * nothing to fold. Materials stay shared, so no shader program changes.
 */
export function createAdsStockTuck(bundle, id) {
  if (KEEP_WHOLE.has(id)) return null;
  const T = bundle.T;
  const sightY = -T.adsOffset.y;
  const items = [], folded = new Set();
  for (const group of [bundle.body, bundle.pump]) {
    if (!group) continue;
    const pivot = new THREE.Vector3(0, sightY - 0.09, ADS_TUCK_Z).sub(group.position);
    for (const mesh of [...group.children]) {
      // Hands, optics and effects are groups or carry their own rules.
      if (!mesh.isMesh || mesh.isInstancedMesh || Array.isArray(mesh.material) || mesh.children.length
        || !mesh.material.isMeshStandardMaterial) continue;
      const part = splitRear(mesh, group.position, sightY - SIGHT_CLEARANCE, folded);
      if (part) items.push({ part, pivot, position: part.position.clone(), scale: part.scale.clone() });
    }
  }
  if (!items.length) return null;
  const trimPivot = new THREE.Vector3(0, sightY - 0.09, ADS_TUCK_Z).sub(bundle.body.position);
  const origin = new THREE.Vector3(), unit = new THREE.Vector3(1, 1, 1);
  let last = 0, length = 1, girth = 1;
  // The length telescopes first and the cross-section closes last, so a half-folded stock
  // stays on the receiver instead of floating as a shrinking block.
  const pose = (object, pivot, position, scale) => {
    object.visible = length > 0.04;
    object.position.set(pivot.x + (position.x - pivot.x) * girth,
      pivot.y + (position.y - pivot.y) * girth, pivot.z + (position.z - pivot.z) * length);
    object.scale.set(scale.x * girth, scale.y * girth, scale.z * length);
  };
  const boxes = [...folded];
  return {
    items,
    /** True when a gun-local seat point ({x,y,z}) stands on a piece that folds away. */
    carries(seat) {
      return !!seat && boxes.some((box) => seat.x >= box.min.x - 0.01 && seat.x <= box.max.x + 0.01
        && seat.z >= box.min.z - 0.01 && seat.z <= box.max.z + 0.01
        && box.max.y >= seat.y - 0.05 && box.max.y <= seat.y + 0.02);
    },
    apply(aim) {
      const t = Math.max(0, Math.min(1, (aim - FROM) / (TO - FROM)));
      const fold = t * t * (3 - 2 * t);
      const changed = fold !== last;
      last = fold;
      length = 1 - fold;
      girth = 1 - fold * fold * fold;
      // Skin inlays seated on the stock (userData.stockTrim) go with it. Skins come and go
      // after the split, so they are looked up on every call.
      for (const child of bundle.body.children) {
        if (child.userData.stockTrim) pose(child, trimPivot, origin, unit);
      }
      if (!changed) return;
      for (const { part, pivot, position, scale } of items) pose(part, pivot, position, scale);
    },
  };
}
