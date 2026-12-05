import * as THREE from '../vendor/three.module.js';

/**
 * Low-poly models for the WATERWORLD dressing pieces
 * (shared/world/waterworld-dressing.js). Each model fills its collision cells
 * to within a few centimetres, so what looks solid stops shots and what stops
 * shots looks solid. Only thin details above head height (palm fronds, kiosk
 * awnings, lifeguard umbrellas) reach beyond the cells.
 */
const FACES = Object.freeze({
  front: (x0, y0, z0, x1, y1, z1) => [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]],
  back: (x0, y0, z0, x1, y1) => [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]],
  right: (x0, y0, z0, x1, y1, z1) => [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]],
  left: (x0, y0, z0, x1, y1, z1) => [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]],
  top: (x0, y0, z0, x1, y1, z1) => [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]],
  bottom: (x0, y0, z0, x1, y1, z1) => [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]],
});

/** Collects non-indexed triangles per material bucket under one placement. */
export class MeshBuilder {
  constructor() {
    this.buckets = new Map();
    this.matrix = new THREE.Matrix4();
    this.colors = new Map();
    this.a = new THREE.Vector3();
    this.b = new THREE.Vector3();
    this.c = new THREE.Vector3();
    this.n = new THREE.Vector3();
    this.edge = new THREE.Vector3();
  }

  bucket(name) {
    let bucket = this.buckets.get(name);
    if (!bucket) this.buckets.set(name, bucket = { position: [], normal: [], color: [], uv: [] });
    return bucket;
  }

  place(x, y, z, yaw = 0) {
    this.matrix.makeRotationY(yaw).setPosition(x, y, z);
    return this;
  }

  rgb(hex) {
    let color = this.colors.get(hex);
    if (!color) this.colors.set(hex, color = new THREE.Color(hex));
    return color;
  }

  /** One triangle, counter-clockwise seen from its front. */
  tri(name, p0, p1, p2, hex, uv0 = null, uv1 = null, uv2 = null) {
    const bucket = this.bucket(name);
    const a = this.a.fromArray(p0).applyMatrix4(this.matrix);
    const b = this.b.fromArray(p1).applyMatrix4(this.matrix);
    const c = this.c.fromArray(p2).applyMatrix4(this.matrix);
    const n = this.n.subVectors(c, b).cross(this.edge.subVectors(a, b)).normalize();
    const color = this.rgb(hex);
    for (const [v, uv] of [[a, uv0], [b, uv1], [c, uv2]]) {
      bucket.position.push(v.x, v.y, v.z);
      bucket.normal.push(n.x, n.y, n.z);
      bucket.color.push(color.r, color.g, color.b);
      bucket.uv.push(uv ? uv[0] : 0, uv ? uv[1] : 0);
    }
  }

  /** Corners counter-clockwise from the bottom left; `rect` = [u0, v0, u1, v1]. */
  quad(name, [p0, p1, p2, p3], hex, rect = null) {
    const uv = rect ? [[rect[0], rect[1]], [rect[2], rect[1]], [rect[2], rect[3]], [rect[0], rect[3]]] : [null, null, null, null];
    this.tri(name, p0, p1, p2, hex, uv[0], uv[1], uv[2]);
    this.tri(name, p0, p2, p3, hex, uv[0], uv[2], uv[3]);
  }

  box(name, x0, y0, z0, x1, y1, z1, hex, { bottom = false } = {}) {
    for (const [side, corners] of Object.entries(FACES)) {
      if (side === 'bottom' && !bottom) continue;
      this.quad(name, corners(x0, y0, z0, x1, y1, z1), hex);
    }
  }

  /** Flat rectangle facing local +z (or -z), for paintwork on a face. */
  decal(name, x0, y0, x1, y1, z, hex, facing = 1) {
    this.quad(name, (facing > 0 ? FACES.front : FACES.back)(x0, y0, z, x1, y1, z), hex);
  }

  /** Box given by centre (x, z), its size and its y range. */
  slab(name, x, z, w, d, y0, y1, hex, options) {
    this.box(name, x - w / 2, y0, z - d / 2, x + w / 2, y1, z + d / 2, hex, options);
  }

  /** Vertical prism over `points` [[x, z]] ordered by increasing angle atan2(z, x). */
  prism(name, points, y0, y1, hex, { top = true, topHex = hex } = {}) {
    let cx = 0, cz = 0;
    for (const [x, z] of points) { cx += x / points.length; cz += z / points.length; }
    for (let i = 0; i < points.length; i++) {
      const [ax, az] = points[i], [bx, bz] = points[(i + 1) % points.length];
      this.quad(name, [[ax, y0, az], [ax, y1, az], [bx, y1, bz], [bx, y0, bz]], hex);
      if (top) this.tri(name, [cx, y1, cz], [bx, y1, bz], [ax, y1, az], topHex);
    }
  }

  /** Flat torus around the local z axis (lifebuoys, pool rings with `flat`). */
  torus(name, x, y, z, radius, tube, hexes, { flat = false, segments = 16, sides = 6 } = {}) {
    const point = (i, j) => {
      const u = i / segments * Math.PI * 2, v = j / sides * Math.PI * 2;
      const r = radius + tube * Math.cos(v);
      const rx = r * Math.cos(u), ry = r * Math.sin(u), rz = tube * Math.sin(v);
      return flat ? [x + rx, y + rz, z - ry] : [x + rx, y + ry, z + rz];
    };
    for (let i = 0; i < segments; i++) {
      const hex = hexes[Math.floor(i / segments * hexes.length * 2) % hexes.length];
      for (let j = 0; j < sides; j++) {
        this.quad(name, [point(i, j), point(i + 1, j), point(i + 1, j + 1), point(i, j + 1)], hex);
      }
    }
  }

  /** Vertex counts per bucket, to cut ranges around one piece. */
  marks() {
    const marks = new Map();
    for (const [name, bucket] of this.buckets) marks.set(name, bucket.position.length / 3);
    return marks;
  }

  geometry(name) {
    const bucket = this.buckets.get(name);
    if (!bucket) return null;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(bucket.position, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(bucket.normal, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(bucket.color, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(bucket.uv, 2));
    geometry.computeBoundingSphere();
    return geometry;
  }
}

/** Rounded square of half size `half`: higher `power` keeps it closer to the square cell. */
export function squircle(half, power = 6, count = 20, cx = 0, cz = 0) {
  return Array.from({ length: count }, (_, i) => {
    const angle = i / count * Math.PI * 2;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const r = half * (Math.abs(cos) ** power + Math.abs(sin) ** power) ** (-1 / power);
    return [cx + cos * r, cz + sin * r];
  });
}

const noise = (a, b) => {
  const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return v - Math.floor(v);
};
const pick = (list, id) => list[Math.floor(noise(id, 3) * list.length) % list.length];

/** Ringed palm trunk filling one cell column from y0 to y1. */
function trunk(m, x, z, y0, y1) {
  const step = 0.5;
  const ring = squircle(0.47, 5, 12, x, z), bole = squircle(0.44, 5, 12, x, z);
  for (let y = y0, i = 0; y < y1 - 1e-6; y += step, i++) {
    const to = Math.min(y1, y + step);
    m.prism('matte', ring, y, y + (to - y) * 0.26, '#7d5a38');
    m.prism('matte', bole, y + (to - y) * 0.26, to, i % 2 ? '#a77d50' : '#96704a', { top: to >= y1 - 1e-6 });
  }
}

/** Arching fronds and coconuts above the trunk top; nothing lower than 0.8 m below it. */
function crown(m, x, y, z, seed) {
  const fronds = 8;
  for (let f = 0; f < fronds; f++) {
    const angle = (f + noise(seed, f) * 0.5) / fronds * Math.PI * 2;
    const length = 1.9 + noise(seed + 1, f) * 0.6;
    const lift = f % 2 ? 0.5 : 0.85;
    const dx = Math.cos(angle), dz = Math.sin(angle);
    const rib = (t) => [x + dx * length * t, y + 0.12 + lift * 2.2 * t * (1 - t) - 0.72 * t * t, z + dz * length * t];
    const edge = (t, side) => {
      const [px, py, pz] = rib(t);
      // Serrated leaflets: alternate samples pull the blade edge in.
      const w = 0.42 * Math.sin(Math.PI * Math.min(0.98, 0.08 + t * 0.9)) * (Math.round(t * 8) % 2 ? 0.7 : 1);
      return [px - dz * w * side, py - w * 0.38, pz + dx * w * side];
    };
    const hex = f % 2 ? '#3f9c46' : '#55b24c';
    for (let s = 0; s < 8; s++) {
      const t0 = s / 8, t1 = (s + 1) / 8;
      m.quad('leaf', [rib(t0), rib(t1), edge(t1, 1), edge(t0, 1)], hex);
      m.quad('leaf', [rib(t0), edge(t0, -1), edge(t1, -1), rib(t1)], f % 2 ? '#368a3e' : '#4aa344');
    }
  }
  for (let i = 0; i < 4; i++) {
    const angle = i / 4 * Math.PI * 2 + noise(seed, 9);
    m.prism('matte', squircle(0.14, 2, 8, x + Math.cos(angle) * 0.26, z + Math.sin(angle) * 0.26), y - 0.1, y + 0.16, '#6a4a2c');
  }
}

const MODELS = {
  islandPalm(m, piece, w, d) {
    trunk(m, 0, 0, 0, piece.h);
    crown(m, 0, piece.h, 0, piece.id);
  },

  /** World aligned: a 2 x 2 planter with the trunk over its +x/+z cell. */
  palm(m, piece) {
    m.slab('matte', 0, 0, 1.94, 1.94, 0, 0.84, '#bf6a45');
    m.slab('gloss', 0, 0, 2, 2, 0.84, 0.99, '#e0905f');
    m.slab('matte', 0, 0, 1.96, 1.96, 0.1, 0.18, '#8f4a32');
    m.slab('matte', 0, 0, 1.76, 1.76, 0.99, 1.005, '#4e3a2a');
    // Low ground cover, well below crouch height above the rim.
    for (let i = 0; i < 9; i++) {
      const x = -0.65 + (i % 3) * 0.62 + (noise(piece.id, i) - 0.5) * 0.2;
      const z = -0.65 + Math.floor(i / 3) * 0.62 + (noise(piece.id, i + 20) - 0.5) * 0.2;
      if (x > 0 && z > 0) continue;
      for (let leaf = 0; leaf < 5; leaf++) {
        const angle = leaf / 5 * Math.PI * 2 + i;
        m.tri('leaf', [x, 1, z], [x + Math.cos(angle) * 0.24, 1.1, z + Math.sin(angle) * 0.24],
          [x + Math.cos(angle + 0.5) * 0.12, 1.17, z + Math.sin(angle + 0.5) * 0.12], leaf % 2 ? '#3f9c46' : '#62b84e');
      }
    }
    trunk(m, 0.5, 0.5, 1, 5);
    crown(m, 0.5, 5, 0.5, piece.id);
  },

  mats(m, piece, w, d) {
    const layers = ['#1f8fce', '#f2b824', '#e0503f', '#35a878'];
    const count = Math.round(piece.h / 0.25);
    for (let i = 0; i < count; i++) {
      const dx = (noise(piece.id, i) - 0.5) * 0.04, dz = (noise(piece.id, i + 40) - 0.5) * 0.04;
      m.slab('matte', dx, dz, w - 0.05, d - 0.05, i * 0.25 + 0.012, (i + 1) * 0.25 - 0.004, layers[(i + piece.id) % layers.length]);
    }
    m.slab('matte', 0, 0, w - 0.16, d - 0.16, 0, piece.h - 0.02, '#25323d');
    for (const x of [-w / 2 + 0.55, w / 2 - 0.55]) {
      m.slab('matte', x, 0, 0.09, d - 0.02, 0.01, piece.h, '#2b3844');
    }
  },

  kiosk(m, piece, w, d, atlas) {
    const hw = w / 2, hd = d / 2;
    m.slab('matte', 0, 0, w - 0.06, d - 0.06, 0, 1.04, '#8f5f38');
    for (let i = 0; i < Math.floor((w - 0.1) / 0.3); i++) {
      const x = -hw + 0.2 + i * 0.3;
      const hex = i % 2 ? '#f6f0e2' : '#e4584a';
      m.slab('gloss', x, 0, 0.27, d - 0.03, 0.08, 1.0, hex);
    }
    m.slab('gloss', 0, 0, w, d, 1.04, 1.13, '#f3e9d2');
    m.slab('matte', 0, 0, w - 0.1, d - 0.1, 1.13, 1.93, '#f7f1e4');
    m.slab('gloss', 0, 0, w - 0.02, d - 0.02, 1.93, 2, '#1f7fa8');
    if (atlas) {
      for (const [z, flip] of [[hd - 0.045, 1], [-hd + 0.045, -1]]) {
        const x = (hw - 0.22) * flip;
        m.quad('print', [[-x, 1.18, z], [x, 1.18, z], [x, 1.88, z], [-x, 1.88, z]], '#ffffff', atlas.rect('menu'));
      }
    }
    // Striped awning above head height over the serving side.
    const strips = 10;
    for (let i = 0; i < strips; i++) {
      const x0 = -hw + i * w / strips, x1 = x0 + w / strips;
      const hex = i % 2 ? '#fbf6ea' : '#ea5a46';
      m.quad('leaf', [[x0, 2.12, hd + 0.5], [x1, 2.12, hd + 0.5], [x1, 2.42, hd - 0.1], [x0, 2.42, hd - 0.1]], hex);
      m.tri('leaf', [x0, 2.12, hd + 0.5], [(x0 + x1) / 2, 2.0, hd + 0.52], [x1, 2.12, hd + 0.5], hex);
    }
    for (const x of [-hw + 0.08, hw - 0.08]) m.slab('gloss', x, hd - 0.12, 0.06, 0.06, 2, 2.42, '#dfe7ea');
  },

  tower(m, piece, w, d, atlas) {
    const hw = w / 2, hd = d / 2;
    m.slab('matte', 0, 0, w - 0.05, d - 0.05, 0, 1.9, '#f4f6f5');
    m.slab('gloss', 0, 0, w - 0.02, d - 0.02, 0.12, 0.32, '#1c86c4');
    m.slab('gloss', 0, 0, w - 0.02, d - 0.02, 1.68, 1.76, '#1c86c4');
    m.slab('gloss', 0, 0, w, d, 1.9, 2, '#e5483c');
    if (atlas) {
      m.quad('print', [[-0.45, 0.62, hd - 0.02], [0.45, 0.62, hd - 0.02], [0.45, 1.52, hd - 0.02], [-0.45, 1.52, hd - 0.02]], '#ffffff', atlas.rect('guard'));
      m.quad('print', [[0.45, 0.62, -hd + 0.02], [-0.45, 0.62, -hd + 0.02], [-0.45, 1.52, -hd + 0.02], [0.45, 1.52, -hd + 0.02]], '#ffffff', atlas.rect('guard'));
    }
    for (let y = 0.4; y < 1.65; y += 0.28) m.slab('gloss', hw - 0.02, 0, 0.05, 0.6, y, y + 0.06, '#9fb0b8');
    // A lifebuoy flat on the other side wall (torus built facing +x).
    const matrix = m.matrix.clone();
    m.matrix.multiply(new THREE.Matrix4().makeRotationY(-Math.PI / 2).setPosition(-hw + 0.01, 0, 0));
    m.torus('gloss', 0, 1.05, 0, 0.36, 0.065, ['#e5483c', '#fbfbf8']);
    m.matrix.copy(matrix);
    // Chair and parasol on the platform.
    for (const x of [-0.28, 0.28]) for (const z of [-0.25, 0.25]) m.slab('matte', x, z, 0.07, 0.07, 2, 2.38, '#e9ecec');
    m.slab('gloss', 0, 0, 0.66, 0.6, 2.38, 2.45, '#e5483c');
    m.slab('gloss', 0, -0.28, 0.66, 0.07, 2.45, 2.98, '#e5483c');
    m.slab('matte', 0, -0.42, 0.06, 0.06, 2, 3.5, '#dfe5e6');
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * Math.PI * 2, b = (i + 1) / 8 * Math.PI * 2;
      m.tri('leaf', [0, 3.72, -0.42], [Math.cos(b) * 1.05, 3.36, -0.42 + Math.sin(b) * 1.05],
        [Math.cos(a) * 1.05, 3.36, -0.42 + Math.sin(a) * 1.05], i % 2 ? '#fbfbf8' : '#f2b824');
    }
  },

  locker(m, piece, w, d) {
    const hex = pick(['#2790a8', '#2790a8', '#2790a8', '#e6a52c', '#df5a48'], Math.floor((piece.x + piece.z) / 5));
    m.slab('matte', 0, 0, w - 0.1, d - 0.1, 0, 0.1, '#37444d');
    m.slab('gloss', 0, 0, w - 0.05, d - 0.05, 0.1, piece.h - 0.04, hex);
    m.slab('matte', 0, 0, w - 0.01, d - 0.01, piece.h - 0.04, piece.h, '#cfd9dd');
    for (const side of [1, -1]) {
      const z = side * (d / 2 - 0.018);
      for (const x of [-0.22, 0.22]) {
        m.slab('gloss', x, z, 0.39, 0.02, 0.17, 1.9, hex);
        const front = z + side * 0.012;
        for (let y = 1.62; y < 1.8; y += 0.07) m.decal('matte', x - 0.11, y, x + 0.11, y + 0.028, front, '#1d3844', side);
        m.decal('gloss', x + 0.1, 0.98, x + 0.14, 1.12, front, '#e8eef0', side);
        m.decal('matte', x - 0.07, 1.45, x + 0.07, 1.53, front, '#f4f6f5', side);
      }
      m.decal('matte', -0.0125, 0.15, 0.0125, 1.92, z + side * 0.012, '#1d3844', side);
    }
  },

  vending(m, piece, w, d, atlas) {
    const hd = d / 2;
    m.slab('gloss', 0, 0, w - 0.04, d - 0.04, 0.06, piece.h - 0.05, '#c32f3b');
    m.slab('matte', 0, 0, w - 0.08, d - 0.08, 0, 0.06, '#2b3238');
    m.slab('gloss', 0, 0, w - 0.01, d - 0.01, piece.h - 0.05, piece.h, '#f3f5f4');
    if (atlas) {
      const z = hd - 0.012, x = w / 2 - 0.06;
      m.quad('print', [[-x, 0.12, z], [x, 0.12, z], [x, 1.9, z], [-x, 1.9, z]], '#ffffff', atlas.rect('vending'));
    }
    for (const side of [-1, 1]) m.slab('gloss', side * (w / 2 - 0.015), 0, 0.012, d - 0.1, 0.9, 1.05, '#f3f5f4');
  },

  barrel(m, piece) {
    const hex = pick(['#1f6cc0', '#1f6cc0', '#e57b1e', '#dfe5e8'], piece.id);
    m.prism('gloss', squircle(0.465, 5, 16), 0, 0.95, hex, { topHex: '#8e9aa2' });
    const hoop = squircle(0.485, 5, 16);
    for (const y of [0.04, 0.3, 0.64, 0.9]) m.prism('matte', hoop, y, y + 0.05, '#52606a');
    m.prism('matte', squircle(0.4, 4, 16), 0.95, 0.975, '#77858e');
    m.prism('matte', squircle(0.09, 2, 8, 0.2, 0.18), 0.975, 1, '#333d44');
  },

  bin(m, piece, w, d) {
    m.slab('matte', 0, 0, w - 0.08, d - 0.08, 0, 0.8, '#2f8a62');
    m.slab('gloss', 0, 0, w - 0.06, d - 0.06, 0.38, 0.52, '#eef3ee');
    m.slab('gloss', 0, 0, w - 0.02, d - 0.02, 0.8, 0.96, '#215f46');
    m.slab('matte', 0, 0, 0.5, 0.18, 0.96, 0.975, '#10241c');
    for (const side of [1, -1]) m.slab('matte', 0, side * (d / 2 - 0.035), 0.4, 0.012, 0.62, 0.72, '#10241c');
  },

  crate(m, piece, w, d) {
    const h = piece.h, hw = w / 2 - 0.035, hd = d / 2 - 0.035, beam = 0.1;
    m.box('matte', -hw, 0, -hd, hw, h - 0.035, hd, '#b98a52');
    for (const x of [-hw, hw - beam]) for (const z of [-hd, hd - beam]) m.box('matte', x - 0.012, 0, z - 0.012, x + beam + 0.012, h - 0.02, z + beam + 0.012, '#86592f');
    for (const y of [0.02, h - 0.14]) {
      m.box('matte', -hw - 0.015, y, -hd - 0.015, hw + 0.015, y + 0.11, hd + 0.015, '#86592f');
    }
    for (const side of [1, -1]) {
      const z = side * (hd + 0.008);
      const points = [[-hw + 0.1, 0.13], [-hw + 0.24, 0.13], [hw - 0.1, h - 0.14], [hw - 0.24, h - 0.14]];
      const corners = points.map(([x, y]) => [x, y, z]);
      m.quad('matte', side > 0 ? corners : [corners[1], corners[0], corners[3], corners[2]], '#9a6a3a');
    }
    for (let x = -hw + 0.04; x < hw - 0.1; x += 0.24) m.box('matte', x, h - 0.035, -hd + 0.03, x + 0.2, h - 0.01, hd - 0.03, '#c99b62');
  },

  /** Cafe table with a floor length cloth. */
  table(m, piece, w, d) {
    m.slab('matte', 0, 0, w - 0.07, d - 0.07, 0, 0.93, '#eef1ee');
    for (let x = -w / 2 + 0.2; x < w / 2 - 0.1; x += 0.34) m.slab('matte', x, 0, 0.13, d - 0.04, 0.02, 0.9, '#dbe6e6');
    for (let z = -d / 2 + 0.2; z < d / 2 - 0.1; z += 0.34) m.slab('matte', 0, z, w - 0.04, 0.13, 0.02, 0.9, '#dbe6e6');
    m.slab('matte', 0, 0, w - 0.03, d - 0.03, 0.12, 0.24, '#23a2b4');
    m.slab('gloss', 0, 0, w - 0.01, d - 0.01, 0.92, 0.985, '#f8faf8');
    const cups = Math.max(2, Math.round(w * d / 2));
    for (let i = 0; i < cups; i++) {
      const x = (noise(piece.id, i) - 0.5) * (w - 0.6), z = (noise(piece.id, i + 7) - 0.5) * (d - 0.6);
      m.prism('gloss', squircle(0.07, 2, 10, x, z), 0.985, 1.09, i % 2 ? '#e5483c' : '#f2b824');
      m.prism('gloss', squircle(0.14, 2, 12, x + 0.2, z + 0.05), 0.985, 1.0, '#cfe3ea');
    }
  },

  /** Storage bench with a cushioned lid. */
  bench(m, piece, w, d) {
    m.slab('matte', 0, 0, w - 0.08, d - 0.08, 0, 0.82, '#8a5c36');
    for (let y = 0.1; y < 0.75; y += 0.22) m.slab('matte', 0, 0, w - 0.05, d - 0.05, y, y + 0.15, '#a8754a');
    for (const z of [-d / 2 + 0.08, d / 2 - 0.08]) m.slab('gloss', 0, z, w - 0.03, 0.09, 0, 0.84, '#dfe6e8');
    m.slab('matte', 0, 0, w - 0.03, d - 0.03, 0.82, 0.975, '#1f93ad');
    m.slab('matte', 0, 0, 0.06, d - 0.02, 0.975, 0.985, '#8fd5de');
  },

  /** Pool chemical / filter tank. */
  tank(m, piece, w, d) {
    const half = Math.min(w, d) / 2, h = piece.h;
    m.prism('matte', squircle(half - 0.08, 8, 32), 0, 0.14, '#3c4a54');
    m.prism('gloss', squircle(half - 0.025, 8, 32), 0.14, h - 0.07, '#a9c6d2');
    for (const y of [0.55, 1.45, 2.35]) m.prism('gloss', squircle(half - 0.005, 8, 32), y, y + 0.09, '#5d8195');
    m.prism('gloss', squircle(half - 0.12, 6, 24), h - 0.07, h, '#8fadbb');
    m.slab('gloss', 0, 0, 0.7, 0.7, h - 0.01, h + 0.03, '#e6b52e');
    for (const x of [-0.32, 0.32]) m.slab('matte', x, half - 0.012, 0.07, 0.03, 0.14, h - 0.1, '#e8eef0');
    for (let y = 0.4; y < h - 0.2; y += 0.34) m.slab('matte', 0, half - 0.012, 0.64, 0.025, y, y + 0.05, '#e8eef0');
  },

  generator(m, piece, w, d) {
    const h = piece.h, hd = d / 2;
    m.slab('matte', 0, 0, w - 0.04, d - 0.04, 0, 0.18, '#2f373d');
    m.slab('gloss', 0, 0, w - 0.06, d - 0.06, 0.18, h - 0.06, '#e3a82a');
    m.slab('matte', 0, 0, w - 0.02, d - 0.02, h - 0.06, h, '#4a565e');
    for (const side of [1, -1]) {
      for (let y = 0.4; y < 1.15; y += 0.14) m.slab('matte', -w * 0.18, side * (hd - 0.025), w * 0.45, 0.015, y, y + 0.06, '#343b40');
      m.slab('matte', w * 0.28, side * (hd - 0.025), w * 0.22, 0.015, 1.25, 1.6, '#343b40');
      m.slab('gloss', w * 0.28, side * (hd - 0.016), 0.08, 0.012, 1.46, 1.54, '#55e06a');
    }
  },
};

/** Authored palm planters keep the world orientation of their collision boxes. */
const WORLD_ALIGNED = new Set(['palm', 'islandPalm', 'mats', 'barrel', 'tank']);

/** Add one dressing piece. `face` = [fx, fz], the side its front should show. */
export function addPiece(builder, piece, face, atlas) {
  const model = MODELS[piece.kind] || MODELS.crate;
  const cx = piece.x + piece.w / 2, cz = piece.z + piece.d / 2;
  if (WORLD_ALIGNED.has(piece.kind)) {
    builder.place(cx, piece.y, cz);
    model(builder, piece, piece.w, piece.d, atlas);
    return;
  }
  const sideways = face[0] !== 0;
  builder.place(cx, piece.y, cz, Math.atan2(face[0], face[1]));
  model(builder, piece, sideways ? piece.d : piece.w, sideways ? piece.w : piece.d, atlas);
}
