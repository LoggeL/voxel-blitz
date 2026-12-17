// Helpers for the Longwatch terrain and its sector files. Pure and deterministic.
import { valueNoise, fbm } from '../frontier-terrain.js';

export { valueNoise, fbm };

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/** 1 at (cx, cz), smooth fall to 0 at radius r. */
export const bump = (x, z, cx, cz, r) => 1 - smoothstep(0, r, Math.hypot(x - cx, z - cz));
export const inRect = (x, z, r) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;

/** Yaw of a body facing +X (east, toward the Forge). Forward = (-sin yaw, 0, -cos yaw). */
export const YAW_EAST = -Math.PI / 2;

/** 0..1 hash of an integer cell. */
export function hash2i(x, z, salt = 0) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263) ^ Math.imul((salt + 0x4c575443) | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Small seeded PRNG returning 0..1. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Nearest point of a polyline `[[x, z, h?], ...]` to (x, z): `d` the flat
 * distance, `s` the arc length there and `h` the interpolated third
 * coordinate (0 without one).
 */
export function nearPath(points, x, z) {
  let best = Infinity, bs = 0, bh = 0, s0 = 0;
  for (let i = 1; i < points.length; i++) {
    const [ax, az, ah = 0] = points[i - 1], [bx, bz, b3 = 0] = points[i];
    const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz;
    const t = len2 ? clamp(((x - ax) * dx + (z - az) * dz) / len2, 0, 1) : 0;
    const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
    const len = Math.sqrt(len2);
    if (d < best) { best = d; bs = s0 + len * t; bh = lerp(ah, b3, t); }
    s0 += len;
  }
  return { d: best, s: bs, h: bh };
}
