// What stands on the drawn rim of an arena shell (shared/world/boundary-rim.js):
// precast coping along the inner face, a galvanised security fence with barbed
// strands and floodlight masts on compound maps, a guard rail on the dam and
// pale capstones on the Citadel's crenels. Instanced (a handful of draws),
// voxel-lit, presentation only: each part stands on one shell cell and vanishes
// while that cell is gone.
import * as THREE from '../vendor/three.module.js';
import { patchVoxelLitMaterial } from './voxel-light.js';

export const BOUNDARY_STYLES = Object.freeze({
  depot: { cap: 0xb7b1a4, fence: true },
  foundry: { cap: 0xa8a397, fence: true },
  harbor: { cap: 0xa7aba8, fence: true },
  reactor: { cap: 0xb4b7b2, fence: true },
  killhouse: { cap: 0xb0b2ad, fence: true },
  caldera: { cap: 0x948b84, fence: true },
  causeway: { cap: 0x99a09d, rail: true },
  citadel: { cap: 0xd3c9ad },
});

const GALVANISED = 0x8f979b;
const DARK_STEEL = 0x3e454a;
const FENCE_SPAN = 3;
const FENCE_HEIGHT = 1.5;
const RAIL_SPAN = 2;
const LAMP_EVERY = 24;
const CAP_HEIGHT = 0.18;
/** Coping overhang past the wall face (m). */
const CAP_LIP = 0.14;

/** One merged geometry of boxes: [w, h, d, x, y, z, rotX]. */
function boxes(parts) {
  const position = [], normal = [], index = [];
  const matrix = new THREE.Matrix4();
  for (const [w, h, d, x, y, z, rx = 0] of parts) {
    const box = new THREE.BoxGeometry(w, h, d);
    box.applyMatrix4(matrix.makeRotationX(rx).setPosition(x, y, z));
    const base = position.length / 3;
    position.push(...box.attributes.position.array);
    normal.push(...box.attributes.normal.array);
    for (const i of box.index.array) index.push(base + i);
    box.dispose();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setIndex(index);
  return geometry;
}

/** Diamond wire mesh with a transparent field; mip levels average it into a faint veil. */
function chainTexture() {
  const size = 32, data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const a = (x + y) % 16, b = (x - y + size) % 16;
      const wire = a < 2 || b < 2;
      const i = (y * size + x) * 4;
      const shade = wire && a < 1 ? 205 : 165;
      data[i] = shade; data[i + 1] = shade + 5; data[i + 2] = shade + 8;
      data[i + 3] = wire ? 235 : 0;
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.repeat.set(FENCE_SPAN / 0.36, FENCE_HEIGHT / 0.36);
  texture.needsUpdate = true;
  return texture;
}

/** The four inner faces: cell(a) is the inner shell column at along position a. */
function sides({ sx, sz, depth }) {
  const west = depth - 1, east = sx - depth, north = depth - 1, south = sz - depth;
  return [
    // Corner columns belong to the west and east runs only.
    { from: depth, to: sx - depth, cell: (a) => [a, north], at: (a, back) => [a, depth - back], yaw: 0 },
    { from: depth, to: sx - depth, cell: (a) => [a, south], at: (a, back) => [a, sz - depth + back], yaw: Math.PI },
    { from: depth - 1, to: sz - depth + 1, cell: (a) => [west, a], at: (a, back) => [depth - back, a], yaw: Math.PI / 2 },
    { from: depth - 1, to: sz - depth + 1, cell: (a) => [east, a], at: (a, back) => [sx - depth + back, a], yaw: -Math.PI / 2 },
  ];
}

/** Presentation of one map's rim; the group stays out of the scene for undressed rock rims. */
export class BoundaryDressing {
  constructor(scene, rim, getBlock, { lightUniforms = null, tier = 'medium' } = {}) {
    this.rim = rim;
    this.getBlock = getBlock;
    this.style = BOUNDARY_STYLES[rim.id] ?? null;
    this.group = new THREE.Group();
    this.group.name = 'boundary-dressing';
    /** column index -> [{ mesh, slot, matrix, y, shown }] */
    this.supports = new Map();
    this.meshes = [];
    this.owned = [];
    if (!this.style) return;
    scene.add(this.group);
    const low = tier === 'low';
    const lit = (material, name) => {
      material.name = name;
      this.owned.push(material);
      return lightUniforms ? patchVoxelLitMaterial(material, lightUniforms, 'voxel-lit') : material;
    };
    const parts = { cap: [], post: [], arm: [], run: [], link: [], mast: [], lens: [] };
    this.layout(parts);
    const add = (name, geometry, material, rows) => {
      this.owned.push(geometry);
      if (!rows.length) return null;
      const mesh = new THREE.InstancedMesh(geometry, material, rows.length);
      mesh.name = `boundary-${name}`;
      mesh.receiveShadow = true;
      rows.forEach((row, slot) => {
        mesh.setMatrixAt(slot, row.matrix);
        if (row.color) mesh.setColorAt(slot, row.color);
        const key = row.x + row.z * rim.sx;
        let list = this.supports.get(key);
        if (!list) this.supports.set(key, list = []);
        list.push({ mesh, slot, matrix: row.matrix, y: row.y, shown: true });
      });
      mesh.computeBoundingSphere();
      this.meshes.push(mesh);
      this.group.add(mesh);
      return mesh;
    };

    add('coping', boxes([[1, CAP_HEIGHT, 1, 0, CAP_HEIGHT / 2, 0]]),
      lit(new THREE.MeshLambertMaterial({ color: 0xffffff }), 'boundary-coping'), parts.cap);
    const steel = lit(new THREE.MeshLambertMaterial({ color: GALVANISED }), 'boundary-steel');
    add('posts', boxes([[0.1, 1, 0.1, 0, 0.5, 0]]), steel, parts.post);
    if (this.style.fence) {
      // Cranked extension arm leaning over the yard, its strands and the top tube.
      add('arms', boxes([[0.07, 0.52, 0.07, 0, 0.17, 0.17, Math.PI / 4]]), steel, parts.arm);
      const strands = [[1, 0.05, 0.05, 0, 0, 0]];
      for (const out of [0.1, 0.22, 0.34]) strands.push([1, 0.022, 0.022, 0, out, out]);
      add('strands', boxes(strands), steel, parts.run);
      if (!low) {
        const texture = chainTexture();
        this.owned.push(texture);
        const panel = new THREE.PlaneGeometry(1, FENCE_HEIGHT);
        panel.translate(0, -FENCE_HEIGHT / 2, 0);
        add('chainlink', panel, lit(new THREE.MeshLambertMaterial({
          map: texture, transparent: true, depthWrite: false, side: THREE.DoubleSide,
        }), 'boundary-chainlink'), parts.link);
      }
      const dark = lit(new THREE.MeshLambertMaterial({ color: DARK_STEEL }), 'boundary-lamp');
      add('masts', boxes([
        [0.14, 3.2, 0.14, 0, 1.6, 0],
        [0.08, 0.08, 0.5, 0, 3.12, 0.22],
        [0.62, 0.2, 0.32, 0, 3.1, 0.55, 0.5],
      ]), dark, parts.mast);
      const lens = new THREE.MeshBasicMaterial({ color: 0xcfd3c8 });
      this.owned.push(lens);
      add('lenses', boxes([[0.5, 0.02, 0.22, 0, 2.99, 0.6, 0.5]]), lens, parts.lens);
    } else if (this.style.rail) {
      add('rails', boxes([[1, 0.06, 0.06, 0, -0.52, 0], [1, 0.08, 0.08, 0, 0, 0]]), steel, parts.run);
    }
  }

  /** Instance rows for every part, each with the shell cell it stands on. */
  layout(parts) {
    const { rim, style } = this;
    const quat = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    const position = new THREE.Vector3(), scale = new THREE.Vector3();
    const tint = new THREE.Color(style.cap);
    const row = (list, [x, z], yaw, y, size, cell, color) => {
      quat.setFromAxisAngle(up, yaw);
      const matrix = new THREE.Matrix4().compose(position.set(x, y, z), quat, scale.set(...size));
      const top = rim.rimAt(cell[0], cell[1]);
      if (top === null || !this.getBlock(cell[0], top, cell[1])) return;
      list.push({ matrix, x: cell[0], z: cell[1], y: top, color });
    };
    /** Standing surface on a column: top of its coping. */
    const deck = (cell) => (rim.rimAt(cell[0], cell[1]) ?? 0) + 1 + CAP_HEIGHT;

    for (const [index, side] of sides(rim).entries()) {
      for (let a = side.from; a < side.to; a++) {
        const cell = side.cell(a);
        const [x, z] = side.at(a + 0.5, (1 - CAP_LIP) / 2);
        // Deterministic stone-to-stone variation and weathering.
        const n = Math.sin((a + 1) * 12.9898 + index * 78.233) * 43758.5453;
        const shade = 0.9 + (n - Math.floor(n)) * 0.16;
        row(parts.cap, [x, z], side.yaw, deck(cell) - CAP_HEIGHT, [0.975, 1, 1 + CAP_LIP], cell,
          tint.clone().multiplyScalar(shade));
      }
      if (!style.fence && !style.rail) continue;
      const span = style.fence ? FENCE_SPAN : RAIL_SPAN;
      const height = style.fence ? FENCE_HEIGHT : 1.05;
      // Posts run from corner to corner along the coping, set back from its lip.
      const start = rim.depth - 0.14, length = (index < 2 ? rim.sx : rim.sz) - 2 * start;
      const count = Math.max(1, Math.round(length / span));
      const step = length / count;
      const cellAt = (at) => side.cell(Math.max(side.from, Math.min(side.to - 1, Math.floor(at))));
      const bases = [];
      for (let i = 0; i < count; i++) {
        let base = Infinity;
        for (let a = Math.floor(start + i * step); a <= Math.floor(start + (i + 1) * step - 0.001); a++) {
          base = Math.min(base, deck(cellAt(a)));
        }
        bases.push(base);
      }
      for (let i = 0; i <= count; i++) {
        const at = start + i * step;
        const cell = cellAt(i === count ? at - 0.5 : at);
        const left = bases[Math.max(0, i - 1)], right = bases[Math.min(count - 1, i)];
        const foot = Math.min(left, right, deck(cell));
        // The north and south runs own the corner posts.
        if (index >= 2 && (i === 0 || i === count)) continue;
        row(parts.post, side.at(at, 0.14), side.yaw, foot, [1, Math.max(left, right) + height - foot, 1], cell);
        if (style.fence) row(parts.arm, side.at(at, 0.14), side.yaw, Math.max(left, right) + height, [1, 1, 1], cell);
      }
      for (let i = 0; i < count; i++) {
        const mid = start + (i + 0.5) * step;
        const cell = cellAt(mid);
        row(parts.run, side.at(mid, 0.14), side.yaw, bases[i] + height, [step, 1, 1], cell);
        if (style.fence) row(parts.link, side.at(mid, 0.14), side.yaw, bases[i] + height, [step, 1, 1], cell);
      }
      if (!style.fence) continue;
      for (let a = LAMP_EVERY / 2; a < (index < 2 ? rim.sx : rim.sz) - 4; a += LAMP_EVERY) {
        const cell = side.cell(a);
        const at = side.at(a + 0.5, 0.5);
        row(parts.mast, at, side.yaw, deck(cell), [1, 1, 1], cell);
        row(parts.lens, at, side.yaw, deck(cell), [1, 1, 1], cell);
      }
    }
  }

  /** Block deltas on a supporting column hide or restore what stands on it. */
  applyDeltas(deltas) {
    if (!this.supports.size) return;
    const gone = this._zero ??= new THREE.Matrix4().makeScale(0, 0, 0);
    for (const d of deltas) {
      const list = this.supports.get(d.x + d.z * this.rim.sx);
      if (!list) continue;
      for (const part of list) {
        if (d.y !== part.y) continue;
        const shown = !!this.getBlock(d.x, part.y, d.z);
        if (shown === part.shown) continue;
        part.shown = shown;
        part.mesh.setMatrixAt(part.slot, shown ? part.matrix : gone);
        part.mesh.instanceMatrix.needsUpdate = true;
      }
    }
  }

  dispose() {
    this.group.removeFromParent();
    for (const mesh of this.meshes) mesh.dispose();
    for (const resource of this.owned) resource.dispose();
    this.meshes.length = 0;
    this.owned.length = 0;
    this.supports.clear();
  }
}
