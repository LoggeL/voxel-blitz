// Short-lived convex pieces near the camera. Terrain, support and anything
// that can affect another player are owned by the server, never this world.
import * as T from '../vendor/three.module.js';
import R from '../vendor/rapier.mjs';
import { fracture, area } from '../demolition/fracture.js';
import { isSolidBlock } from '../../../shared/world/blocks.js';
import { mulberry32 } from '../../../shared/noise.js';

let ready;
export const initFragments = () => (ready ??= R.init());
const STEP = 1 / 60;
const LIMITS = { low: 18, medium: 36, high: 60, ultra: 84 };
const PER_FRAME = 16,
  MAX_VERTS = 144;
const xyz = (x, y, z) => new T.Vector3(x, y, z);
const identity = new T.Quaternion();
const axes = [
  new T.Quaternion().setFromAxisAngle(xyz(0, 1, 0), Math.PI / 2),
  new T.Quaternion().setFromAxisAngle(xyz(1, 0, 0), -Math.PI / 2),
  identity,
];
const at = (shape, x, y, z, res) => {
  const ratio = shape.res / res;
  return shape.cells[Math.floor(x * ratio) + shape.res * (Math.floor(y * ratio) + shape.res * Math.floor(z * ratio))];
};

// Greedy cuboids of a sparse grid. The same routine finds the pieces just
// cut out of a window and builds nearby colliders for its surviving frame.
function boxes(cells, r) {
  const out = [];
  for (let k = 0; k < cells.length; k++) {
    const t = cells[k];
    if (!t) continue;
    const x = k % r,
      y = Math.floor(k / r) % r,
      z = Math.floor(k / (r * r));
    let w = 1,
      h = 1,
      d = 1;
    while (x + w < r && cells[k + w] === t) w++;
    rows: while (y + h < r) {
      for (let a = 0; a < w; a++) if (cells[k + h * r + a] !== t) break rows;
      h++;
    }
    layers: while (z + d < r) {
      for (let b = 0; b < h; b++) for (let a = 0; a < w; a++) if (cells[k + (d * r + b) * r + a] !== t) break layers;
      d++;
    }
    for (let c = 0; c < d; c++)
      for (let b = 0; b < h; b++) {
        const row = k + (c * r + b) * r;
        cells.fill(0, row, row + w);
      }
    out.push({
      t,
      size: [w / r, h / r, d / r],
      center: [(x + w / 2) / r, (y + h / 2) / r, (z + d / 2) / r],
      volume: w * h * d,
    });
  }
  return out.sort((a, b) => b.volume - a.volume);
}
const cube = [{ center: [0.5, 0.5, 0.5], size: [1, 1, 1] }];

export function lostVolume({ from, before, shape }) {
  if (!before && !shape) return { ...cube[0], t: from };
  const r = Math.max(before?.res || 1, shape?.res || 1);
  const lost = new Uint8Array(r ** 3);
  for (let k = 0; k < lost.length; k++) {
    const x = k % r,
      y = Math.floor(k / r) % r,
      z = Math.floor(k / (r * r));
    if (shape && at(shape, x, y, z, r)) continue;
    lost[k] = before ? at(before, x, y, z, r) : from;
  }
  return boxes(lost, r)[0];
}

// Keep a small palette of actual Voronoi polygons. Reusing the cuts keeps
// the expensive clipping out of a chain collapse. Rescale to the lost box.
const patterns = new Map();
function pattern(kind, seed) {
  const key = kind + (seed & 3);
  if (!patterns.has(key)) {
    const cuts = fracture(1, 1, ((seed & 1) - 0.5) * 0.17, ((seed & 2) - 1) * 0.1, kind, seed & 3);
    patterns.set(
      key,
      cuts.filter((p) => p.poly.length <= 12 && area(p.poly) > 0.003).sort((a, b) => area(b.poly) - area(a.poly))
    );
  }
  return patterns.get(key);
}

// A prism's convex hull and triangles share vertices. Exposed seams get
// lighter faces than the two old surfaces, especially along a glass edge.
function prism(piece, w, h, depth, tint, glass, rand) {
  const points = [],
    colors = [],
    positions = [];
  const n = piece.poly.length;
  for (const z of [-depth / 2, depth / 2])
    for (const [x, y] of piece.poly) points.push((x - piece.u) * w * 0.974, (y - piece.v) * h * 0.974, z);
  const face = (a, b, c, shade) => {
    for (const i of [a, b, c]) {
      positions.push(points[i * 3], points[i * 3 + 1], points[i * 3 + 2]);
      colors.push(tint.r * shade, tint.g * shade, tint.b * shade);
    }
  };
  const col = 0.79 + 0.38 * rand();
  for (let i = 1; i < n - 1; i++) {
    face(0, i + 1, i, col * 0.87);
    face(n, n + i, n + i + 1, col);
  }
  for (let i = 0; i < n; i++) {
    const a = i,
      b = (i + 1) % n,
      light = glass ? 2.4 : 1.16 + rand() * 0.32;
    face(a, b, b + n, light);
    face(a, b + n, a + n, light);
  }
  return { points: new Float32Array(points), colors, positions };
}

export class RigidFragments {
  constructor(host, tier) {
    this.host = host;
    this.limit = LIMITS[tier] ?? LIMITS.medium;
    this.pieces = [];
    this.statics = new Map();
    this.spawned = 0;
    this.world = new R.World({ x: 0, y: -17, z: 0 });
    this.world.timestep = STEP;
    this.world.numSolverIterations = 3;
    this.world.maxCcdSubsteps = 3;
    this.credit = PER_FRAME;
    this.debt = 0;
    this.capacity = this.limit * MAX_VERTS;
    const geom = new T.BufferGeometry();
    for (const name of ['position', 'color'])
      geom.setAttribute(
        name,
        new T.BufferAttribute(new Float32Array(this.capacity * 3), 3).setUsage(T.DynamicDrawUsage)
      );
    geom.setDrawRange(0, 0);
    this.mesh = new T.Mesh(geom, new T.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    this.mesh.name = 'terrain-fractures';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.receiveShadow = true;
    host.scene.add(this.mesh);
  }

  get available() {
    return Math.min(this.limit - this.pieces.length, Math.floor(this.credit));
  }

  release(center, size, normal, kind, color, seed, max = 14) {
    const count = Math.min(max, this.available);
    if (!count) return;
    let axis = 2;
    for (const i of [0, 1]) {
      if (size[i] < size[axis] || (size[i] === size[axis] && Math.abs(normal[i]) > Math.abs(normal[axis]))) axis = i;
    }
    const w = size[axis === 0 ? 2 : 0],
      h = size[axis === 1 ? 2 : 1];
    const glass = kind === 'glass',
      thin = glass || kind === 'metal';
    const depth = Math.min(size[axis] * 0.82, glass ? 0.038 : thin ? 0.09 : kind === 'wood' ? 0.17 : 0.31);
    const rot = axes[axis],
      normalSign = Math.sign(normal[axis]) || 1;
    const tint = new T.Color(color);
    if (glass) tint.lerp(new T.Color(0x9fd9f1), 0.65);
    const rand = mulberry32(seed);
    const cuts = pattern(kind, seed);
    for (let i = 0; i < Math.min(cuts.length, count); i++) {
      const p = cuts[i];
      const data = prism(p, w, h, depth, tint, glass, rand);
      const desc = R.ColliderDesc.convexHull(data.points);
      if (!desc) continue;
      const pos = xyz(p.u * w, p.v * h, 0)
        .applyQuaternion(rot)
        .add(center);
      const sign = rand() < 0.72 ? normalSign : -normalSign;
      const vel = xyz(
        p.u * 2.7 + rand() - 0.5,
        p.v * 2.3 + rand() - 0.5,
        sign * (0.65 + 2.15 * rand())
      ).applyQuaternion(rot);
      vel.y += 0.55 + rand() * 0.85;
      const spin = () => 11 * (rand() - 0.5);
      const body = this.world.createRigidBody(
        R.RigidBodyDesc.dynamic()
          .setTranslation(pos.x, pos.y, pos.z)
          .setRotation(rot)
          .setLinvel(vel.x, vel.y, vel.z)
          .setAngvel(xyz(spin(), spin(), spin()))
          .setCcdEnabled(true)
          .setSoftCcdPrediction(0.08)
          .setAngularDamping(0.86)
          .setLinearDamping(0.13)
      );
      this.world.createCollider(
        desc
          .setRestitution(glass ? 0.26 : 0.13)
          .setFriction(glass ? 0.52 : 0.84)
          .setCollisionGroups(0x00020001),
        body
      );
      this.pieces.push({
        body,
        data,
        previousY: pos.y,
        age: 0,
        life: 2.45 + rand() * 1.7,
        radius: Math.sqrt(area(p.poly) * w * h),
        glass,
      });
      this.credit--;
      this.spawned++;
    }
  }

  // Cache only solid cells reached by moving bodies. Refresh at the same
  // position when an edit removes a floor or deposits a shaped rubble pile.
  syncTerrain() {
    const get = this.host.getBlockFn,
      seen = new Set();
    for (const piece of this.pieces) {
      const p = piece.body.translation();
      const cx = Math.floor(p.x),
        cy = Math.floor(p.y),
        cz = Math.floor(p.z);
      for (let y = cy - 1; y <= cy + 1; y++)
        for (let z = cz - 1; z <= cz + 1; z++)
          for (let x = cx - 1; x <= cx + 1; x++) {
            const k = x + 2048 * (z + 2048 * y);
            if (seen.has(k)) continue;
            seen.add(k);
            const t = get(x, y, z),
              old = this.statics.get(k),
              shape = get.shapeAt?.(x, y, z);
            if (old && old.t === t && old.shape === shape) continue;
            if (old) this.evict(k, old);
            if (!isSolidBlock(t) || this.statics.size >= 256) continue;
            const parts = shape ? boxes(shape.cells.slice(), shape.res).slice(0, 8) : cube;
            const colliders = parts.map(({ center: c, size: s }) =>
              this.world.createCollider(
                R.ColliderDesc.cuboid(s[0] / 2, s[1] / 2, s[2] / 2)
                  .setTranslation(x + c[0], y + c[1], z + c[2])
                  .setFriction(0.87)
                  .setCollisionGroups(0x00010002)
              )
            );
            this.statics.set(k, { t, shape, colliders });
          }
    }
    for (const [k, item] of this.statics) if (!seen.has(k)) this.evict(k, item);
  }

  evict(key, item) {
    for (const c of item.colliders) this.world.removeCollider(c, true);
    this.statics.delete(key);
  }

  // A thin convex shard can slip between neighbouring box colliders
  // exactly on a voxel seam. Catch centre crossings of a full top face
  // after each fixed step. Shaped cells keep their real holes and ledges.
  catchSeams(piece) {
    const { body, previousY, data } = piece;
    const p = body.translation();
    piece.previousY = p.y;
    const top = Math.floor(previousY);
    if (p.y >= top) return;
    const get = this.host.getBlockFn,
      x = Math.floor(p.x),
      z = Math.floor(p.z);
    if (!isSolidBlock(get(x, top - 1, z)) || get.shapeAt?.(x, top - 1, z)) return;
    const q = body.rotation(),
      vertex = xyz(0, 0, 0);
    let offset = 0;
    for (let i = 0; i < data.points.length; i += 3)
      offset = Math.max(offset, -vertex.fromArray(data.points, i).applyQuaternion(q).y);
    piece.previousY = p.y = top + offset;
    const v = body.linvel();
    v.y = Math.abs(v.y) * body.collider(0).restitution();
    body.setTranslation(p, true);
    body.setLinvel(v, true);
  }

  tick(dt) {
    this.credit = Math.min(PER_FRAME, this.credit + dt * 92);
    if (!this.pieces.length) return;
    this.debt = Math.min(4 * STEP, this.debt + dt);
    this.syncTerrain();
    while (this.debt >= STEP) {
      this.debt -= STEP;
      this.world.step();
      for (const piece of this.pieces) this.catchSeams(piece);
    }
    let used = 0,
      alive = 0;
    const geom = this.mesh.geometry,
      position = geom.attributes.position,
      color = geom.attributes.color;
    const vec = xyz(0, 0, 0);
    for (const piece of this.pieces) {
      const { body, data } = piece;
      const p = body.translation();
      if (piece.age < 0.105 && piece.age + dt >= 0.105) body.collider(0).setCollisionGroups(0x00020003);
      piece.age += dt;
      if (piece.age >= piece.life || p.y < -1 || this.host.camera?.position?.distanceToSquared(p) > 46 ** 2) {
        this.world.removeRigidBody(body);
        continue;
      }
      this.pieces[alive++] = piece;
      const r = body.rotation(),
        scale = Math.min(1, (piece.life - piece.age) * 3.1);
      color.array.set(data.colors, used);
      for (let i = 0; i < data.positions.length; i += 3) {
        vec.fromArray(data.positions, i).multiplyScalar(scale).applyQuaternion(r).add(p).toArray(position.array, used);
        used += 3;
      }
    }
    this.pieces.length = alive;
    if (!alive) this.syncTerrain();
    this.mesh.visible = !!used;
    geom.setDrawRange(0, used / 3);
    for (const attr of [position, color]) {
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, used);
      attr.needsUpdate = true;
    }
  }

  shadows(batch, limit) {
    for (const p of this.pieces) {
      if (!limit || p.age < 0.24 || p.radius < 0.09) continue;
      const { x, y, z } = p.body.translation();
      if (batch.add(x, y, z, p.radius * 1.3, p.glass ? 0.15 : 0.43, 1, 0)) limit--;
    }
    return limit;
  }

  dispose() {
    this.pieces.length = 0;
    this.statics.clear();
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.world.free();
  }
}
