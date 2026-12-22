// World view of the Conquest ammo pouches of the fallen (docs/conquest.md
// "Infantry supply" -> "Ammo pouches"): a small olive canvas bag with straps
// and brass buckles that glint faintly (team-neutral: either team may
// take it), drawn where match.conquest.pch says. The list rides only ticks
// where it changed plus keyframes, so an absent field keeps what is shown.
// Three instanced meshes draw every pouch (AMMO_POUCH_RULES.maxActive).
import * as THREE from '../vendor/three.module.js';
import { AMMO_POUCH_RULES, decodeAmmoPouches } from '../../../shared/ammo-pouches.js';
import { pouchGeometries, pouchMaterials } from './gadget-models.js';

const GLINT_HZ = 0.55;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);
const _up = new THREE.Vector3(0, 1, 0);

export class PouchView {
  constructor(scene, capacity = AMMO_POUCH_RULES.maxActive) {
    this.group = new THREE.Group();
    this.group.name = 'ammo-pouches';
    this.group.visible = false;
    this.capacity = capacity;
    this.rows = [];
    this.time = 0;
    this.disposed = false;
    this.materials = pouchMaterials();
    this.meshes = pouchGeometries().map((geometry, i) => {
      const mesh = new THREE.InstancedMesh(geometry, this.materials[i], capacity);
      mesh.name = `ammo-pouch-${['body', 'trim', 'buckle'][i]}`;
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
      return mesh;
    });
    this.buckle = this.materials[2];
    scene?.add(this.group);
  }

  /** Raw `match.conquest.pch` rows or decoded `{id,x,y,z}` rows; null/undefined keeps the shown set. */
  sync(raw) {
    if (this.disposed) return;
    const rows = Array.isArray(raw) && raw.every(r => r && !Array.isArray(r)) ? raw : decodeAmmoPouches(raw);
    if (!rows) return;
    this.rows = rows.slice(0, this.capacity);
    this.rows.forEach((row, i) => {
      // A per-pouch yaw from its id: the bags do not all face one way.
      _q.setFromAxisAngle(_up, ((row.id * 2.399) % (Math.PI * 2)));
      _m.compose(_p.set(row.x, row.y, row.z), _q, _s);
      for (const mesh of this.meshes) mesh.setMatrixAt(i, _m);
    });
    this.group.visible = this.rows.length > 0;
    for (const mesh of this.meshes) { mesh.count = this.rows.length; mesh.instanceMatrix.needsUpdate = true; }
  }

  /** The faint buckle glint. */
  update(dt = 0) {
    if (this.disposed || !this.rows.length) return;
    this.time += Math.max(0, Number(dt) || 0);
    const wave = Math.sin(this.time * GLINT_HZ * Math.PI * 2);
    this.buckle.emissiveIntensity = 0.25 + Math.max(0, wave) ** 6 * 1.4;
  }

  get count() { return this.rows.length; }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const mesh of this.meshes) { mesh.geometry.dispose(); mesh.dispose?.(); }
    for (const material of this.materials) { material.map?.dispose(); material.roughnessMap?.dispose(); material.dispose(); }
    this.rows = [];
    this.group.removeFromParent();
    this.group.clear();
  }
}
