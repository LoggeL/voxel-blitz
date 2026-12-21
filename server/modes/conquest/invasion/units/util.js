// Small maths shared by the unit api and the behaviors.
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const round2 = n => Math.round(n * 100) / 100;
export const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
export const smooth = t => t * t * (3 - 2 * t);
/** A point between `a` and `b` by a random share `k` of 0..1. */
export const between = ([a, b], k) => a + (b - a) * k;
/** Yaw that looks along (dx, dz); a unit's forward is (-sin yaw, 0, -cos yaw). */
export const yawToward = (dx, dz) => Math.atan2(-dx, -dz);
/** Horizontal distance between two things with x and z. */
export const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
