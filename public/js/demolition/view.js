import * as T from '../vendor/three.module.js';
import { mergeGeometries } from '../vendor/utils/BufferGeometryUtils.js';
import { ParticleField } from '../fx/particle-field.js';
import { fractureBurst } from '../fx/fracture-burst.js';
import { rectangle, area } from './fracture.js';
import { MAX_SHARDS } from './simulation.js';
import { materials, canvasMap } from './finishes.js';

// Map the same surface coordinates onto both sides of each broken piece.
// The last eighth of the texture holds aggregate, raw timber or cut glass.
// A narrow bevel catches light at the crack without an extra decal pass.
function prism({ size: [w, h, d], cell, kind }) {
  const pos = [],
    uv = [],
    shade = [];
  const { poly, u, v } = cell || { poly: rectangle(w, h), u: 0, v: 0 };
  const scale = cell ? (kind === 'glass' ? 0.982 : 0.997) : 1;
  function vertex(p, z, s, light, a, b) {
    const x = (p[0] - u) * s,
      y = (p[1] - v) * s;
    pos.push(x, y, z);
    uv.push(a ?? 0.5 + (Math.sign(z) * (u + x)) / w, b ?? 1 + (((v + y) / h - 0.5) * 8) / 9);
    shade.push(light, light, light);
  }
  // Opposite edges of a joint sample the same world-space noise. Keep
  // the contact hull convex and confine the roughness to the visible lip.
  const hash = (x, y) => {
    const n = Math.sin(Math.round(x * 155) * 13.17 + Math.round(y * 155) * 19.31) * 9173;
    return n - Math.floor(n);
  };
  const corners = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i],
      b = poly[(i + 1) % poly.length];
    const raw =
      cell &&
      !(Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[0]) > w / 2 - 1e-6) &&
      !(Math.abs(a[1] - b[1]) < 1e-6 && Math.abs(a[1]) > h / 2 - 1e-6);
    const length = Math.hypot(a[0] - b[0], a[1] - b[1]);
    const n = raw && kind === 'stone' ? Math.min(20, 1 + Math.floor(length * 19)) : 1;
    for (let j = 0; j < n; j++) {
      const x = a[0] + ((b[0] - a[0]) * j) / n,
        y = a[1] + ((b[1] - a[1]) * j) / n;
      const r = hash(x, y),
        amp = j ? Math.min(0.041, length * 0.08) : 0;
      const pt = [x + amp * (r - 0.5), y + amp * (hash(y, x) - 0.5)];
      corners.push({ pt, raw, bevel: raw && kind === 'stone' ? 0.003 + r * r * 0.048 : cell ? 0.009 : 0 });
    }
  }
  const center = [u, v],
    edgeZ = d * 0.5 * (cell ? 0.885 : 1);
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i],
      b = corners[(i + 1) % corners.length];
    for (const sign of [-1, 1]) {
      const z = (sign * d) / 2;
      const [from, to] = sign === 1 ? [a, b] : [b, a];
      vertex(center, z, 1, 1);
      vertex(from.pt, z, scale - from.bevel, 1);
      vertex(to.pt, z, scale - to.bevel, 1);
      if (!cell) continue;
      for (const [p, outer] of [
        [from, 1],
        [to, 1],
        [to, 0],
        [from, 1],
        [to, 0],
        [from, 0],
      ]) {
        vertex(
          p.pt,
          outer ? sign * edgeZ : z,
          outer ? scale : scale - p.bevel,
          kind === 'glass' ? 3.4 : 1.55,
          Math.abs(p.pt[0] + p.pt[1]) % 1,
          outer ? 0.02 : 0.091
        );
      }
    }
    const elev = kind === 'glass' ? 3.4 : 0.75 + hash(...a.pt) * 0.52;
    for (const [p, depth, tx, ty] of [
      [a, -edgeZ, 0, 0],
      [b, -edgeZ, 1, 0],
      [b, edgeZ, 1, 1],
      [a, -edgeZ, 0, 0],
      [b, edgeZ, 1, 1],
      [a, edgeZ, 0, 1],
    ]) {
      if (a.raw) vertex(p.pt, depth, scale, elev, tx * 0.089, 0.005 + 0.098 * ty);
      else if (Math.abs(a.pt[0] - b.pt[0]) < 1e-6)
        vertex(p.pt, depth, scale, 1, a.pt[0] > 0 ? 1 - ty : ty, 1 + ((p.pt[1] / h - 0.5) * 8) / 9);
      else vertex(p.pt, depth, scale, 1, 0.5 + p.pt[0] / w, 0.15 + 0.81 * ty);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('color', new T.Float32BufferAttribute(shade, 3));
  geometry.computeVertexNormals();
  return geometry;
}

export class YardView {
  constructor(scene, sound) {
    this.scene = scene;
    this.materials = materials();
    this.particles = new ParticleField({ scene, capacity: 2048 });
    this.group = new T.Group();
    this.sound = sound;
    scene.add(this.group);
    this.shake = 0;
    const blob = canvasMap(48, 48, g => {
      const radial = g.createRadialGradient(24, 24, 0, 24, 24, 24);
      radial.addColorStop(0, '#1c130eae');
      radial.addColorStop(0.47, '#150f0a74');
      radial.addColorStop(1, '#150f0a00');
      g.fillStyle = radial;
      g.fillRect(0, 0, 48, 48);
    });
    this.shadows = new T.InstancedMesh(
      new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new T.MeshBasicMaterial({ map: blob, transparent: true, depthWrite: false }),
      MAX_SHARDS
    );
    this.shadows.frustumCulled = false;
    this.shadows.count = 0;
    this.shadowMatrix = new T.Matrix4();
    scene.add(this.shadows);
  }
  contacts(pieces) {
    let count = 0;
    for (const p of pieces) {
      const { x, y, z } = p.mesh.position;
      if (y > 0.73 || y < 0 || p.kind === 'glass' || count === this.shadows.instanceMatrix.count) continue;
      const r = p.shadow * (1 - Math.max(0, y - 0.28) * 2.2);
      this.shadows.setMatrixAt(count++, this.shadowMatrix.makeScale(r, 1, r).setPosition(x, 0.007, z));
    }
    this.shadows.count = count;
    this.shadows.instanceMatrix.needsUpdate = true;
  }
  create(p) {
    const mesh = (p.mesh = new T.Group());
    if (p.cell) p.shadow = Math.min(1.85, Math.sqrt(area(p.cell.poly)) * 2.45);
    this.group.add(mesh);
    const add = (geometry, material) => {
      const m = new T.Mesh(geometry, material);
      m.castShadow = p.kind !== 'glass';
      m.receiveShadow = true;
      mesh.add(m);
    };
    if (!p.boxes) add(prism(p), this.materials.get(p.finish, p.kind));
    else {
      const batches = new Map();
      for (const [pos, size, name, rot] of p.boxes) {
        const g = new T.BoxGeometry(...size);
        if (rot) g.applyQuaternion(new T.Quaternion().setFromEuler(new T.Euler(...rot)));
        g.translate(...pos);
        if (!batches.has(name)) batches.set(name, []);
        batches.get(name).push(g);
      }
      for (const [key, boxes] of batches) add(mergeGeometries(boxes), this.materials.flat[key]);
    }
    this.sync(p);
  }
  sync(p) {
    p.mesh.position.copy(p.body.translation());
    p.mesh.quaternion.copy(p.body.rotation());
  }
  remove(p) {
    p.mesh.removeFromParent();
    for (const m of p.mesh.children) m.geometry.dispose();
    p.mesh = null;
  }
  clear() {
    this.group.traverse(m => m.geometry?.dispose());
    this.group.clear();
    this.particles.clear();
    this.shake = 0;
  }
  effect(event, kind, pos, normal, force) {
    const point = pos.toArray(),
      dir = normal.toArray();
    const crash = event === 'crash';
    this.sound.play(event, kind, force);
    if (event === 'creak') {
      this.particles.emit('grit', point, { count: 22, dir, jitter: 1.8, speed: 2.1, scale: 1.3 });
      return;
    }
    this.shake = Math.max(this.shake, force * (crash ? 0.038 : 0.026));
    const size = event === 'tap' ? force : crash ? 2.45 : kind === 'wood' ? 1.13 : 1.56;
    fractureBurst(this.particles, kind, point, dir, size, 96);
    if (crash || (kind === 'stone' && event === 'hit')) {
      this.particles.emit('smoke', point, {
        count: crash ? 22 : 8,
        jitter: crash ? 1.8 : 0.61,
        dir,
        spread: 1.78,
        speed: 1.86,
        alpha: 0.57,
        life: crash ? 0.74 : 0.39,
        scale: crash ? 1.58 : 0.98,
        color0: [0.22, 0.19, 0.15],
        color1: [0.6, 0.57, 0.53],
        ground: 0,
      });
    }
  }
}
