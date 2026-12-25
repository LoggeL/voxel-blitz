/**
 * The Choir's anti-aircraft seeker as a thing one can see coming: a finned bone-white body with a burning tail, and the
 * smoke it draws behind it. The router moves it (class Projectiles); this makes the meshes and the trail.
 */
import * as THREE from '../../vendor/three.module.js';

/** Length of the body in metres; larger than life, it has to be read against the sky from 80 m. */
export const SEEKER_LENGTH = 1.9;
/** Metres of flight between two puffs. */
const PUFF_M = 1.7;

const paint = (geometry, hex) => {
  const color = new THREE.Color(hex), flat = geometry.index ? geometry.toNonIndexed() : geometry, n = flat.getAttribute('position').count, data = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) color.toArray(data, i * 3);
  flat.setAttribute('color', new THREE.BufferAttribute(data, 3));
  flat.deleteAttribute('uv');
  return flat;
};

function merge(list) {
  const out = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['color', 3]]) {
    const data = list.flatMap(g => [...g.getAttribute(name).array]);
    out.setAttribute(name, new THREE.Float32BufferAttribute(data, size));
  }
  for (const g of list) g.dispose();
  out.computeBoundingSphere();
  return out;
}

/** Nose toward -Z, the tail at +Z. */
function bodyGeometry() {
  const tube = (r1, r2, h, z, hex, seg = 9) => paint(new THREE.CylinderGeometry(r1, r2, h, seg).rotateX(Math.PI / 2).translate(0, 0, z), hex);
  const parts = [
    // CylinderGeometry's top lands on +Z after the turn.
    tube(0.13, 0.13, 1.15, 0.12, 0xe2dac8), tube(0.13, 0.015, 0.42, -0.66, 0x41464e), tube(0.142, 0.142, 0.07, -0.42, 0xa8803e),
    tube(0.142, 0.142, 0.07, 0.3, 0xa8803e), tube(0.1, 0.13, 0.16, 0.77, 0x1f2126),
  ];
  for (let i = 0; i < 4; i++) {
    const fin = new THREE.BoxGeometry(0.03, 0.34, 0.36).translate(0, 0.26, 0.52), wing = new THREE.BoxGeometry(0.025, 0.2, 0.2).translate(0, 0.2, -0.22);
    for (const g of [fin, wing]) parts.push(paint(g.rotateZ(i * Math.PI / 2 + Math.PI / 4), g === fin ? 0x643129 : 0x41464e));
  }
  return merge(parts);
}

/** The flame: two cones, the inner one nearly white. */
function flameGeometry() {
  const cone = (r, h, hex) => paint(new THREE.ConeGeometry(r, h, 8, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.84 + h / 2), hex);
  return merge([cone(0.17, 1.15, 0xff6a1e), cone(0.09, 0.62, 0xfff0c0)]);
}

export class SeekerModels {
  constructor(parent) {
    this.parent = parent;
    this.body = bodyGeometry();
    this.flame = flameGeometry();
    this.bodyMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.2, flatShading: true });
    this.flameMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    this.free = [];
    this.all = [];
  }

  take() {
    let mesh = this.free.pop();
    if (!mesh) {
      mesh = new THREE.Mesh(this.body, this.bodyMaterial);
      mesh.name = 'invasion-seeker';
      const flame = new THREE.Mesh(this.flame, this.flameMaterial);
      mesh.add(flame);
      for (const m of [mesh, flame]) m.userData.noShadow = true;
      this.parent.add(mesh);
      this.all.push(mesh);
    }
    mesh.visible = true;
    return mesh;
  }

  give(mesh) {
    mesh.visible = false;
    this.free.push(mesh);
  }

  /** One frame of a flying seeker: `item` is the router's record of it. */
  fly(item, dt, fx) {
    item.model.children[0].scale.set(1, 1, 0.75 + Math.random() * 0.5);
    item.gone = (item.gone ?? 0) + item.speed * dt;
    while (item.gone >= PUFF_M) {
      item.gone -= PUFF_M;
      const back = item.gone + SEEKER_LENGTH / 2;
      fx.emit('smoke', [item.x - item.dx * back, item.y - item.dy * back, item.z - item.dz * back], { count: 1, scale: 0.55, speed: 0.25 });
    }
  }

  dispose() {
    for (const mesh of this.all) mesh.parent?.remove(mesh);
    this.all.length = this.free.length = 0;
    for (const it of [this.body, this.flame, this.bodyMaterial, this.flameMaterial]) it.dispose();
  }
}
