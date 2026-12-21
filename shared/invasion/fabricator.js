// The defended fabricator, numbers that both sides need: the shield dome and what feeds it.
// Rules: server/modes/conquest/invasion/fabricator/defence.js. Drawn by public/js/invasion/fx/fabricator/.

export const DOME = Object.freeze({
  /** A sphere around (x, y + rise, z) of the fabricator's base. */
  radius: 11, rise: 1,
});

/** `state` of an ['op_shield', ...] row. */
export const SHIELD_STATE = Object.freeze({
  /** No pylon feeds it. */
  OFF: 0,
  UP: 1,
  /** Shot down for a while: `backAt` says until when. */
  BROKEN: 2,
});

/** Is (x, y, z) inside the dome of a fabricator at `at`, shrunk by `margin`? */
export function insideDome(at, x, y, z, margin = 0) {
  const r = DOME.radius - margin, dx = x - at.x, dy = y - at.y - DOME.rise, dz = z - at.z;
  return dx * dx + dy * dy + dz * dz < r * r;
}

/**
 * Where the ray origin + t * d (unit length) enters the dome from outside, or null: it starts inside, misses,
 * or gets there after `limit`.
 */
export function domeEntry(at, ox, oy, oz, dx, dy, dz, limit) {
  const x = ox - at.x, y = oy - at.y - DOME.rise, z = oz - at.z, r2 = DOME.radius * DOME.radius;
  const c = x * x + y * y + z * z - r2;
  if (c <= 0) return null;
  const b = x * dx + y * dy + z * dz;
  if (b >= 0) return null;
  const root = b * b - c;
  if (root < 0) return null;
  const t = -b - Math.sqrt(root);
  return t <= limit ? t : null;
}
