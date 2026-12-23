// Distant terrain in few draws. Every chunk is up to three meshes, and most of
// them stand far off, where nothing changes for minutes: once a square of
// REGION x REGION chunks is out of reach and has been quiet for a moment, its
// meshes are drawn as one per material. The chunks keep their own meshes, so
// an edit or an approaching viewer goes back to them in the same frame.

import * as THREE from '../vendor/three.module.js';

/** Region edge in chunks. */
export const REGION = 4;
/** Chunks between the viewer and a region's nearest chunk: joined from here on, split again below. */
const JOIN_FROM = 3, SPLIT_BELOW = 2;
/** A region joins this long after its last chunk was built, changed or dropped. */
const QUIET_MS = 500;
/** A region with more geometry than this (heavy damage) stays in chunks: copying it would show as a hitch. */
const MAX_VERTICES = 120_000;
const NAMES = ['opaque', 'sheet', 'cutout'];

export class ChunkRegions {
  constructor(store) {
    this.store = store;
    this.regions = new Map();     // region index -> { rx, rz, changedAt, meshes: merged meshes or null, members }
    this.width = Math.ceil(store.width / REGION);
    this.group = new THREE.Group();
    this.group.name = 'chunk-regions';
    this.group.matrixAutoUpdate = false;
    store.scene.add(this.group);
    this.joins = 0;
  }

  /** Chunk (cx, cz) was built or is about to go: draw its region chunk by chunk until it is quiet again. */
  changed(cx, cz, now) {
    const rx = Math.floor(cx / REGION), rz = Math.floor(cz / REGION), key = rx + this.width * rz;
    let region = this.regions.get(key);
    if (!region) this.regions.set(key, region = { rx, rz, changedAt: 0, meshes: null, members: [] });
    region.changedAt = now;
    if (region.meshes) this.split(region);
  }

  /** Per frame, after the rebuilds: split what came near, join at most one region in a frame with nothing else to do. */
  update(now, busy) {
    const view = this.store.viewChunk;
    if (!view) return;
    for (const region of this.regions.values()) {
      const x = region.rx * REGION, z = region.rz * REGION;
      const away = Math.max(x - view.cx, view.cx - x - REGION + 1, z - view.cz, view.cz - z - REGION + 1);
      if (region.meshes) {
        if (away < SPLIT_BELOW) this.split(region);
      } else if (!busy && away >= JOIN_FROM && now - region.changedAt >= QUIET_MS) {
        busy = this.join(region);
      }
    }
  }

  /** False when there was nothing to join (it asks again after the next change). */
  join(region) {
    const { store } = this, members = [], x0 = region.rx * REGION, z0 = region.rz * REGION;
    region.changedAt = Infinity;
    let vertices = 0;
    for (let cz = z0; cz < z0 + REGION; cz++) for (let cx = x0; cx < x0 + REGION; cx++) {
      const rec = store.chunks.get(store.chunkKey(cx, cz));
      if (!rec) continue;
      for (const mesh of rec.meshes) {
        if (!NAMES.includes(mesh.name)) continue;
        members.push(mesh);
        vertices += mesh.geometry.attributes.position.count;
      }
    }
    if (!members.length) {
      if (!store.chunks.size) this.regions.clear();
      return false;
    }
    if (vertices > MAX_VERTICES) return false;
    region.meshes = [];
    for (const name of NAMES) {
      const parts = members.filter(mesh => mesh.name === name);
      if (parts.length) region.meshes.push(this.merge(name, parts));
    }
    for (const mesh of members) mesh.visible = false;
    region.members = members;
    this.group.add(...region.meshes);
    this.joins++;
    return true;
  }

  merge(name, parts) {
    let vertices = 0, indices = 0;
    for (const { geometry } of parts) { vertices += geometry.attributes.position.count; indices += geometry.index.count; }
    const merged = new THREE.BufferGeometry(), first = parts[0].geometry;
    for (const key of Object.keys(first.attributes)) {
      const { array: { constructor: Type }, itemSize, normalized } = first.attributes[key];
      const array = new Type(vertices * itemSize);
      let at = 0;
      for (const { geometry } of parts) { array.set(geometry.attributes[key].array, at); at += geometry.attributes[key].array.length; }
      merged.setAttribute(key, new THREE.BufferAttribute(array, itemSize, normalized));
    }
    const index = vertices > 65535 ? new Uint32Array(indices) : new Uint16Array(indices);
    merged.boundingSphere = first.boundingSphere.clone();
    let at = 0, base = 0;
    for (const { geometry } of parts) {
      const own = geometry.index.array;
      for (let i = 0; i < own.length; i++) index[at + i] = own[i] + base;
      at += own.length;
      base += geometry.attributes.position.count;
      merged.boundingSphere.union(geometry.boundingSphere);
    }
    merged.setIndex(new THREE.BufferAttribute(index, 1));
    const mesh = new THREE.Mesh(merged, parts[0].material);
    mesh.name = name;
    mesh.matrixAutoUpdate = false;
    mesh.receiveShadow = parts[0].receiveShadow;
    mesh.castShadow = parts.some(part => part.castShadow);
    mesh.customDepthMaterial = parts[0].customDepthMaterial;
    return mesh;
  }

  /** Back to the chunks' own meshes. */
  split(region) {
    for (const mesh of region.members) mesh.visible = true;
    for (const mesh of region.meshes) { this.group.remove(mesh); mesh.geometry.dispose(); }
    region.meshes = null;
    region.members = [];
    if (region.changedAt === Infinity) region.changedAt = 0;
  }

  get stats() {
    let joined = 0, chunksHidden = 0;
    for (const region of this.regions.values()) if (region.meshes) { joined++; chunksHidden += region.members.length; }
    return { regions: this.regions.size, joined, draws: this.group.children.length, replaces: chunksHidden, joins: this.joins };
  }

  dispose() {
    for (const region of this.regions.values()) for (const mesh of region.meshes || []) mesh.geometry.dispose();
    this.regions.clear();
    this.group.clear();
    this.group.removeFromParent();
  }
}
