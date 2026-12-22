/**
 * How hard this machine is struggling, as one number every module may read each frame:
 *
 *   0  everything as designed
 *   1  trimmed: the same picture, far and small things update less often
 *   2  lean: fewer decorative particles, bodies and debris, shorter detail distances
 *   3  bare: only what the fight needs
 *
 * The level moves during a match, so it may only steer what costs no shader compile, no new render
 * target and no gameplay: update rates, distances, counts, densities. Never hide anything that hurts,
 * warns or can be shot. engine/load-governor.js sets it; modules only read.
 */
export const load = { level: 0 };

/** The value for the current level; the last one also serves every level above it: byLoad(60, 40, 24). */
export function byLoad(...values) {
  return values[Math.min(load.level, values.length - 1)];
}
