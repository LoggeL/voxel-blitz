// Hard-surface geometry for the Bastion enemies: chamfered plates, tapered
// armour, tubes, bolts and tread wheels, merged into one BufferGeometry per
// moving part. Paint wear (edge chips down to bare steel, mottling, grime,
// dust near the ground, streaks) is baked into the vertex colours of a fine
// grid with a narrow rim along every edge, so the enemies need no textures and no new assets. The attributes
// match the vehicle voxel material (vehicles/voxel-model/material.js), which
// adds per-instance scorch, embers and lamp gain on top.
import * as THREE from '../vendor/three.module.js';

/** `glow` > 0 is a lamp (lamp gain, off when charred); < 0 glows constantly. */
export const PAINTS = Object.freeze({
  steel: Object.freeze({ color: 0x9aa0a3, rough: 0.42, metal: 0.65 }),
  gunmetal: Object.freeze({ color: 0x42474d, rough: 0.48, metal: 0.55 }),
  frame: Object.freeze({ color: 0x2e3135, rough: 0.7, metal: 0.35 }),
  dark: Object.freeze({ color: 0x222427, rough: 0.86, metal: 0.12 }),
  rubber: Object.freeze({ color: 0x1b1c1d, rough: 0.95, metal: 0, wear: 0.4 }),
  rust: Object.freeze({ color: 0x6b432f, rough: 0.9, metal: 0.25 }),
  brass: Object.freeze({ color: 0xc09a42, rough: 0.36, metal: 0.8 }),
  hazard: Object.freeze({ color: 0xd9a92b, rough: 0.7, metal: 0.05 }),
  canvas: Object.freeze({ color: 0x6d6246, rough: 0.95, metal: 0 }),
  leather: Object.freeze({ color: 0x4a3828, rough: 0.9, metal: 0 }),
  lamp: Object.freeze({ color: 0xffe3a8, rough: 0.3, metal: 0, glow: 2.4 }),
  amber: Object.freeze({ color: 0xffa51e, rough: 0.3, metal: 0, glow: 2.0 }),
  tail: Object.freeze({ color: 0xff2e1c, rough: 0.35, metal: 0, glow: -0.9 }),
  weakRed: Object.freeze({ color: 0xff2a12, rough: 0.35, metal: 0, glow: -1.5 }),
  weakOrange: Object.freeze({ color: 0xff8414, rough: 0.35, metal: 0, glow: -1.7 }),
  // Lamp-gated so the presenter can pulse it through the material's lamp gain.
  coreOrange: Object.freeze({ color: 0xff8414, rough: 0.35, metal: 0, glow: 1.7 }),
  visorOrange: Object.freeze({ color: 0xffa626, rough: 0.2, metal: 0.1, glow: -1.3 }),
  visorViolet: Object.freeze({ color: 0xc58bff, rough: 0.2, metal: 0.1, glow: -1.2 }),
  visorRed: Object.freeze({ color: 0xff2a1e, rough: 0.2, metal: 0.1, glow: -1.6 }),
});

/** A role or vehicle paint in the look colour (sRGB hex). */
export const paint = (color, extra = {}) => Object.freeze({ color, rough: 0.66, metal: 0.18, chips: true, ...extra });

const linear = new Map();
function linearColor(hex) {
  let value = linear.get(hex);
  if (!value) { const c = new THREE.Color().setHex(hex); value = [c.r, c.g, c.b]; linear.set(hex, value); }
  return value;
}

function hash3(x, y, z) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1440662683);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function noise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const fx = x - xi, fy = y - yi, fz = z - zi;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy), sz = fz * fz * (3 - 2 * fz);
  let total = 0;
  for (let i = 0; i < 8; i++) {
    const dx = i & 1, dy = (i >> 1) & 1, dz = (i >> 2) & 1;
    total += hash3(xi + dx, yi + dy, zi + dz) * (dx ? sx : 1 - sx) * (dy ? sy : 1 - sy) * (dz ? sz : 1 - sz);
  }
  return total;
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Narrow the +Y face of a box to (sx, sz) of its size, optionally sliding it along z. */
export const taperTop = (sx, sz = sx, shiftZ = 0) => (x, y, z, hx, hy) => {
  const t = (y + hy) / (2 * hy);
  return [x * (1 - (1 - sx) * t), y, z * (1 - (1 - sz) * t) + shiftZ * t];
};
/** Narrow the -Y face (hull bellies, aprons). */
export const taperBottom = (sx, sz = sx) => (x, y, z, hx, hy) => {
  const t = 1 - (y + hy) / (2 * hy);
  return [x * (1 - (1 - sx) * t), y, z * (1 - (1 - sz) * t)];
};

const DEG = Math.PI / 180;

/** Ring values [y, side, front, back, cx, cz] interpolated at height y. */
function ringAt(rings, y) {
  let i = 0;
  while (i < rings.length - 2 && y > rings[i + 1][0]) i++;
  const a = rings[i], b = rings[i + 1];
  const t = Math.max(0, Math.min(1, (y - a[0]) / (b[0] - a[0])));
  return [0, 1, 2, 3, 4, 5].map(k => (a[k] || 0) + ((b[k] || 0) - (a[k] || 0)) * t);
}

/** The part of `rings` between heights `low` and `high`, `d` metres further out. */
export function plateRings(rings, low, high, d = 0) {
  return [low, ...rings.map(r => r[0]).filter(y => y > low + 0.004 && y < high - 0.004), high].map(y => {
    const [, side, front, back, cx, cz] = ringAt(rings, y);
    return [y, side + d, front + d, back + d, cx, cz];
  });
}

/**
 * A point `d` metres outside the elliptic shell described by `rings`, at
 * `angle` degrees round the part's vertical axis (0 = front, -Z; 90 = +X).
 */
export function wrapPoint(rings, angle, y, d = 0) {
  const [, side, front, back, cx, cz] = ringAt(rings, y);
  const sin = Math.sin(angle * DEG), cos = Math.cos(angle * DEG);
  return [cx + (side + d) * sin, y, cz - ((cos >= 0 ? front : back) + d) * cos];
}

/** Width of the rim along face edges where paint chips. */
const WEAR_RIM = 0.026;

/**
 * Collects primitives for one rigid part. `cell` is the sub-block size the
 * paint mottling is baked at, `bevel` the default chamfer, `ground` the height
 * (in part coordinates) below which road dust settles.
 */
export class HardSurface {
  constructor({ cell = 0.14, bevel = 0.03, ground = -Infinity, seed = 1 } = {}) {
    this.cell = cell; this.bevel = bevel; this.ground = ground; this.seed = seed;
    this.positions = []; this.normals = []; this.colors = []; this.pal = [];
    this._matrix = new THREE.Matrix4(); this._euler = new THREE.Euler(); this._quat = new THREE.Quaternion();
    this._v = new THREE.Vector3();
  }

  get triangles() { return this.positions.length / 9; }

  _transform(position, rotation, matrix) {
    this._euler.set(rotation?.[0] || 0, rotation?.[1] || 0, rotation?.[2] || 0);
    this._quat.setFromEuler(this._euler);
    const local = new THREE.Matrix4().compose(new THREE.Vector3(...position), this._quat, new THREE.Vector3(1, 1, 1));
    const full = matrix ? new THREE.Matrix4().multiplyMatrices(matrix, local) : local;
    return p => { this._v.set(p[0], p[1], p[2]).applyMatrix4(full); return [this._v.x, this._v.y, this._v.z]; };
  }

  /** Colour, roughness, metalness and glow of one vertex. */
  _shade(spec, p, normal, chip) {
    const s = this.seed * 13.7;
    const wear = spec.wear ?? 1;
    if (spec.glow) {
      const v = 0.92 + noise(p[0] * 21 + s, p[1] * 21, p[2] * 21) * 0.16;
      const c = linearColor(spec.color);
      return [c[0] * v, c[1] * v, c[2] * v, spec.rough, spec.metal, spec.glow];
    }
    if (chip) {
      // Steel showing through chipped paint, warmed by a little rust.
      const rust = noise(p[0] * 7 + s, p[1] * 7 + 3, p[2] * 7) > 0.6;
      const base = lerp3(linearColor(spec.color), linearColor(rust ? 0x7a5340 : 0xa3a7a6), 0.62);
      return [base[0], base[1], base[2], rust ? 0.85 : 0.45, rust ? 0.2 : 0.5, 0];
    }
    const c = linearColor(spec.color);
    let v = 1 + ((noise(p[0] * 6.5 + s, p[1] * 6.5, p[2] * 6.5) - 0.5) * 0.30
      + (noise(p[0] * 1.9, p[1] * 1.9 + s, p[2] * 1.9) - 0.5) * 0.26) * wear;
    // Rain and oil streaks run down the flanks.
    if (Math.abs(normal[1]) < 0.5) {
      const streak = noise(p[0] * 17 + s, p[1] * 2.1, p[2] * 17);
      if (streak > 0.68) v *= 1 - (streak - 0.68) * 1.1 * wear;
    }
    if (normal[1] < -0.5) v *= 0.68;
    else if (normal[1] > 0.7) v *= 1.07;
    let out = [c[0] * v, c[1] * v, c[2] * v];
    let rough = spec.rough, metal = spec.metal;
    // Caked dirt in patches and rust blooms, for gear that has seen a siege.
    if (spec.grime) {
      const dirt = Math.max(0, noise(p[0] * 11 + s, p[1] * 8, p[2] * 11 - s) * 0.7 + noise(p[0] * 27, p[1] * 27 + s, p[2] * 27) * 0.3 - 0.4) * 3.6;
      const bloom = noise(p[0] * 4.6 - s, p[1] * 4.6, p[2] * 4.6 + s) > 0.66;
      const blend = Math.min(1, dirt) * spec.grime;
      out = lerp3(out, linearColor(bloom ? 0x5b3322 : 0x3a342b), blend);
      rough += (0.94 - rough) * blend; metal *= 1 - blend * 0.7;
    }
    if (Number.isFinite(this.ground)) {
      const dust = Math.max(0, Math.min(1, (this.ground - p[1]) / 0.55)) * (0.35 + 0.65 * noise(p[0] * 4.3, p[1] * 4.3, p[2] * 4.3 + s));
      if (dust > 0) { out = lerp3(out, linearColor(0x7c6a50), dust * 0.6 * wear); rough += (0.95 - rough) * dust; metal *= 1 - dust; }
    }
    return [out[0], out[1], out[2], rough, metal, 0];
  }

  _vertex(p, normal, shade, tint = 1) {
    this.positions.push(p[0], p[1], p[2]);
    this.normals.push(normal[0], normal[1], normal[2]);
    this.colors.push(shade[0] * tint, shade[1] * tint, shade[2] * tint);
    this.pal.push(shade[3], shade[4], shade[5]);
  }

  /** One flat triangle, wound so its normal points away from `inside`. */
  _triangle(a, b, c, inside, spec, chip, tints = null) {
    let n = cross(sub(b, a), sub(c, a));
    const length = Math.hypot(...n);
    if (length < 1e-12) return;
    n = [n[0] / length, n[1] / length, n[2] / length];
    const mid = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
    let order = [0, 1, 2];
    if (dot(n, sub(mid, inside)) < 0) { order = [0, 2, 1]; n = [-n[0], -n[1], -n[2]]; }
    const points = [a, b, c];
    for (const i of order) this._vertex(points[i], n, this._shade(spec, points[i], n, chip), tints ? tints[i] : 1);
  }

  /** One smoothly shaded triangle, wound to agree with its vertex normals. */
  _smooth(points, normals, spec, tints) {
    const face = cross(sub(points[1], points[0]), sub(points[2], points[0]));
    if (Math.hypot(...face) < 1e-12) return;
    const sum = [0, 1, 2].map(k => normals[0][k] + normals[1][k] + normals[2][k]);
    for (const i of dot(face, sum) < 0 ? [0, 2, 1] : [0, 1, 2]) {
      this._vertex(points[i], normals[i], this._shade(spec, points[i], normals[i], false), tints[i]);
    }
  }

  _quad(a, b, c, d, inside, spec, chip) {
    this._triangle(a, b, c, inside, spec, chip);
    this._triangle(a, c, d, inside, spec, chip);
  }

  _chipAt(spec, p, threshold) {
    if (!spec.chips) return false;
    const s = this.seed * 5.1;
    return noise(p[0] * 13 + s, p[1] * 13 - s, p[2] * 13) * 0.65 + noise(p[0] * 3.1, p[1] * 3.1 + s, p[2] * 3.1) * 0.35 > threshold;
  }

  /**
   * A chamfered box of `size` at `position`, optionally rotated (Euler XYZ),
   * deformed in its own frame (`deform(x,y,z,hx,hy,hz)`) and placed under
   * `matrix`.
   */
  box(size, position, spec, { rotation = null, bevel = this.bevel, deform = null, matrix = null, cell = this.cell } = {}) {
    if (typeof spec === 'string') spec = PAINTS[spec];
    const h = size.map(v => v / 2);
    const b = Math.max(0, Math.min(bevel, h[0] * 0.8, h[1] * 0.8, h[2] * 0.8));
    const place = this._transform(position, rotation, matrix);
    const at = (x, y, z) => place(deform ? deform(x, y, z, h[0], h[1], h[2]) : [x, y, z]);
    const inside = at(0, 0, 0);
    const point = (axis, sign, u, v) => {
      const p = [0, 0, 0];
      p[axis] = sign * h[axis]; p[(axis + 1) % 3] = u; p[(axis + 2) % 3] = v;
      return p;
    };
    // Grid lines across [-half, half]: a narrow wear rim at both ends of the
    // larger spans and mottling cells between. Faces and chamfers share them
    // (no T-junctions).
    const rimmed = half => half * 2 > WEAR_RIM * 7;
    const cuts = half => {
      const rim = rimmed(half) ? WEAR_RIM : 0;
      const inner = half - rim;
      const n = Math.max(1, Math.min(22, Math.ceil(inner * 2 / (cell * 1.35))));
      const lines = rim ? [-half] : [];
      for (let i = 0; i <= n; i++) lines.push(-inner + 2 * inner * i / n);
      if (rim) lines.push(half);
      return lines;
    };
    // Faces: chips only on the rim, so wear never paints whole blocks.
    for (let axis = 0; axis < 3; axis++) for (const sign of [-1, 1]) {
      const ua = (axis + 1) % 3, va = (axis + 2) % 3;
      const hu = h[ua] - b, hv = h[va] - b;
      if (hu <= 0 || hv <= 0) continue;
      const us = cuts(hu), vs = cuts(hv);
      const nu = us.length - 1, nv = vs.length - 1;
      for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
        const u0 = us[i], u1 = us[i + 1], v0 = vs[j], v1 = vs[j + 1];
        const quad = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]].map(([u, v]) => at(...point(axis, sign, u, v)));
        const border = (rimmed(hu) && (i === 0 || i === nu - 1)) || (rimmed(hv) && (j === 0 || j === nv - 1));
        const chip = border && this._chipAt(spec, quad[0], 0.66);
        this._quad(...quad, inside, spec, chip);
      }
    }
    if (b <= 0) return this;
    // Chamfer strips between faces: where the paint wears to metal first.
    for (let axis = 0; axis < 3; axis++) {
      const ua = (axis + 1) % 3, va = (axis + 2) % 3;
      const along = h[axis] - b;
      if (along <= 0) continue;
      const lines = cuts(along);
      for (const su of [-1, 1]) for (const sv of [-1, 1]) {
        for (let i = 0; i < lines.length - 1; i++) {
          const t0 = lines[i], t1 = lines[i + 1];
          const corner = (t, onU) => {
            const p = [0, 0, 0];
            p[axis] = t; p[ua] = su * (onU ? h[ua] : h[ua] - b); p[va] = sv * (onU ? h[va] - b : h[va]);
            return at(...p);
          };
          const quad = [corner(t0, true), corner(t1, true), corner(t1, false), corner(t0, false)];
          this._quad(...quad, inside, spec, this._chipAt(spec, quad[0], 0.56));
        }
      }
    }
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
      const a = at(sx * h[0], sy * (h[1] - b), sz * (h[2] - b));
      const c = at(sx * (h[0] - b), sy * h[1], sz * (h[2] - b));
      const d = at(sx * (h[0] - b), sy * (h[1] - b), sz * h[2]);
      this._triangle(a, c, d, inside, spec, this._chipAt(spec, a, 0.5));
    }
    return this;
  }

  /**
   * A curved plate that follows a body part: `rings` are [y, side, front,
   * back, cx, cz] inner radii from bottom to top, swept from `from` to `to`
   * degrees (see wrapPoint). Smooth outer face, chamfered and chipped rim,
   * grime toward the lower edge; `lines` are heights of pressed seams and
   * `cap` closes the top (helmet crowns).
   */
  wrap(rings, spec, { from = -180, to = 180, thickness = 0.016, bevel = this.bevel, step = 22.5, cap = false, lines = [] } = {}) {
    if (typeof spec === 'string') spec = PAINTS[spec];
    const full = to - from >= 359.9;
    const y0 = rings[0][0], y1 = rings[rings.length - 1][0];
    const b = Math.min(bevel, thickness * 0.7, (y1 - y0) * 0.25);
    const middle = ringAt(rings, (y0 + y1) / 2);
    const edge = b / ((middle[1] + middle[2] + middle[3]) / 3 + thickness) / DEG;
    const inset = full ? 0 : edge;
    const n = Math.max(1, Math.ceil((to - from - 2 * inset) / step));
    const columns = Array.from({ length: n + 1 }, (_, i) => from + inset + (to - from - 2 * inset) * i / n);
    if (!full) { columns.unshift(from); columns.push(to); }
    const marks = [y0, y0 + b, y1 - b, y1, ...rings.map(r => r[0]), ...lines.flatMap(y => [y - 0.007, y, y + 0.007])]
      .filter(y => y >= y0 && y <= y1).sort((p, q) => p - q);
    const rows = [y0];
    for (const mark of marks) {
      const low = rows[rows.length - 1];
      if (mark - low < 0.0015) continue;
      const parts = Math.max(1, Math.ceil((mark - low) / (this.cell * 1.35)));
      for (let k = 1; k <= parts; k++) rows.push(low + (mark - low) * k / parts);
    }
    const lastColumn = columns.length - 1, lastRow = rows.length - 1;
    const groove = y => lines.some(line => Math.abs(y - line) < 0.0016);
    const rimColumn = i => !full && (i === 0 || i === lastColumn);
    const rimRow = j => j === 0 || (!cap && j === lastRow);
    const depth = (i, j) => (rimColumn(i) || rimRow(j)) ? thickness - b : groove(rows[j]) ? thickness - 0.005 : thickness;
    const tint = j => groove(rows[j]) ? 0.5 : 0.74 + 0.26 * Math.min(1, (rows[j] - y0) / (y1 - y0) * 1.8);
    const outer = (i, j) => wrapPoint(rings, columns[i], rows[j], depth(i, j));
    const inner = (i, j) => wrapPoint(rings, columns[i], rows[j], 0);
    const normal = (i, j) => {
      const angle = columns[i], y = rows[j];
      const du = sub(wrapPoint(rings, angle + 1, y, thickness), wrapPoint(rings, angle - 1, y, thickness));
      const dv = sub(wrapPoint(rings, angle, Math.min(y1, y + 0.002), thickness), wrapPoint(rings, angle, Math.max(y0, y - 0.002), thickness));
      const raw = cross(du, dv), length = Math.hypot(...raw) || 1;
      const sign = raw[0] * Math.sin(angle * DEG) - raw[2] * Math.cos(angle * DEG) < 0 ? -1 : 1;
      return raw.map(v => v * sign / length);
    };
    for (let i = 0; i < lastColumn; i++) for (let j = 0; j < lastRow; j++) {
      const corners = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]];
      const points = corners.map(([c, r]) => outer(c, r));
      const tints = corners.map(([, r]) => tint(r));
      const angle = (columns[i] + columns[i + 1]) / 2, y = (rows[j] + rows[j + 1]) / 2;
      const core = wrapPoint(rings, angle, y, thickness * 0.3);
      const rim = rimColumn(i) || rimColumn(i + 1) || rimRow(j) || rimRow(j + 1) || groove(rows[j]) || groove(rows[j + 1]);
      for (const [p, q, r] of [[0, 1, 2], [0, 2, 3]]) {
        const three = [points[p], points[q], points[r]], shades = [tints[p], tints[q], tints[r]];
        if (rim) this._triangle(...three, core, spec, this._chipAt(spec, three[0], 0.52), shades);
        else this._smooth(three, [p, q, r].map(k => normal(...corners[k])), spec, shades);
      }
      this._quad(...corners.map(([c, r]) => inner(c, r)), wrapPoint(rings, angle, y, thickness * 0.5), spec, false);
    }
    // Close the lower (and, without a cap, the upper) edge and both ends.
    for (const j of cap ? [0] : [0, lastRow]) for (let i = 0; i < lastColumn; i++) {
      const inside = wrapPoint(rings, (columns[i] + columns[i + 1]) / 2, rows[j] + (j ? -0.004 : 0.004), thickness * 0.4);
      this._quad(inner(i, j), inner(i + 1, j), outer(i + 1, j), outer(i, j), inside, spec, false);
    }
    if (!full) for (const i of [0, lastColumn]) for (let j = 0; j < lastRow; j++) {
      const inside = wrapPoint(rings, columns[i] + (i ? -1 : 1), (rows[j] + rows[j + 1]) / 2, thickness * 0.4);
      this._quad(inner(i, j), inner(i, j + 1), outer(i, j + 1), outer(i, j), inside, spec, false);
    }
    if (cap) {
      const top = ringAt(rings, y1);
      const apex = [top[4], y1 + thickness, top[5]];
      for (let i = 0; i < lastColumn; i++) {
        this._triangle(outer(i, lastRow), outer(i + 1, lastRow), apex, [top[4], y1 - 0.01, top[5]], spec, false);
      }
    }
    return this;
  }

  /** Rivet heads standing on a wrap at `[angle, y]` positions. */
  rivets(rings, spots, thickness, spec = 'steel', radius = 0.011) {
    for (const [angle, y] of spots) {
      this.tube(wrapPoint(rings, angle, y, thickness - 0.004), wrapPoint(rings, angle, y, thickness + 0.007), radius, spec, { segments: 6 });
    }
    return this;
  }

  /** Prism along `axis` ('x'|'y'|'z'), `r2` for the +end radius (cones, spikes). */
  cyl(radius, length, position, spec, { axis = 'y', segments = 10, r2 = radius, rotation = null, matrix = null, caps = true, phase = 0 } = {}) {
    if (typeof spec === 'string') spec = PAINTS[spec];
    const place = this._transform(position, rotation, matrix);
    const half = length / 2;
    const local = (r, angle, t) => {
      const c = Math.cos(angle) * r, s = Math.sin(angle) * r;
      return axis === 'x' ? [t, c, s] : axis === 'y' ? [s, t, c] : [c, s, t];
    };
    const at = (r, angle, t) => place(local(r, angle, t));
    const inside = place([0, 0, 0]);
    const rings = Math.max(1, Math.min(12, Math.ceil(length / this.cell)));
    for (let i = 0; i < segments; i++) {
      const a0 = (i + phase) / segments * Math.PI * 2, a1 = (i + 1 + phase) / segments * Math.PI * 2;
      for (let k = 0; k < rings; k++) {
        const t0 = -half + length * k / rings, t1 = -half + length * (k + 1) / rings;
        const r0 = radius + (r2 - radius) * k / rings, r1 = radius + (r2 - radius) * (k + 1) / rings;
        const quad = [at(r0, a0, t0), at(r0, a1, t0), at(r1, a1, t1), at(r1, a0, t1)];
        this._quad(...quad, inside, spec, (k === 0 || k === rings - 1) && this._chipAt(spec, quad[0], 0.64));
      }
      if (!caps) continue;
      for (const [t, r] of [[-half, radius], [half, r2]]) {
        if (r > 1e-4) this._triangle(at(0, 0, t), at(r, a0, t), at(r, a1, t), inside, spec, false);
      }
    }
    return this;
  }

  /** A tube from `from` to `to` (struts, roll cages, pistons, hoses). */
  tube(from, to, radius, spec, { segments = 8, r2 = radius, matrix = null, caps = true } = {}) {
    const delta = new THREE.Vector3(...to).sub(new THREE.Vector3(...from));
    const length = delta.length();
    if (length < 1e-4) return this;
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
    const middle = new THREE.Vector3(...from).add(new THREE.Vector3(...to)).multiplyScalar(0.5);
    const frame = new THREE.Matrix4().compose(middle, q, new THREE.Vector3(1, 1, 1));
    if (matrix) frame.premultiply(matrix);
    return this.cyl(radius, length, [0, 0, 0], spec, { axis: 'y', segments, r2, matrix: frame, caps });
  }

  /** Small hex bolt heads; `normal` is the face they sit on ('x'|'y'|'z'). */
  bolts(points, normal = 'y', spec = 'steel', radius = 0.022) {
    for (const p of points) this.cyl(radius, radius * 1.1, p, spec, { axis: normal, segments: 6 });
    return this;
  }

  /** The merged geometry. `pageOwned` keeps cached shared geometry from per-instance disposal. */
  build({ name = 'bastion-part' } = {}) {
    const geometry = new THREE.BufferGeometry();
    const count = this.positions.length / 3;
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    geometry.setAttribute('aPal', new THREE.Float32BufferAttribute(this.pal, 3));
    // The vehicle material's edge lip is unused: the chamfers carry the wear.
    geometry.setAttribute('aLip', new THREE.BufferAttribute(new Float32Array(count * 4), 4));
    geometry.setAttribute('aEdge', new THREE.BufferAttribute(new Float32Array(count), 1));
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    geometry.name = name;
    geometry.userData.pageOwned = true;
    return geometry;
  }
}
