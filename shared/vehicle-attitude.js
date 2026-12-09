/**
 * Ground attitude: pitch and roll fitted to the voxel support under a ground
 * hull (on smooth ground, to the surface its getter carries). The server feeds
 * the result into colliders and mount poses; clients may use it to tilt
 * presentation (it is a pure function of the world).
 * Positive pitch raises the nose; positive roll raises the right side, both in
 * the renderer's YXZ convention used by vehicleLocalPoint.
 */
import { isSolidBlock } from './world/blocks.js';
import { vehicleDef } from './vehicle-defs.js';

/** `smoothAngle` replaces `maxAngle` for a hull with smooth ground under its samples: slopes there reach 45 degrees. */
export const GROUND_ATTITUDE_RULES = Object.freeze({ sampleFraction: 0.8, maxAngle: 0.45, smoothAngle: 0.75, rise: 1.6, fall: 3, scanTop: 128 });

const FRACTIONS = [-1, 0, 1];

/**
 * Top surface height of the support column near `around`, or null. Over the top
 * voxel of a smooth column (shared/world/ground-field.js) that is the surface.
 */
function supportHeight(getBlock, field, x, z, around) {
  const bx = Math.floor(x), bz = Math.floor(z);
  const top = Number.isFinite(around) ? Math.floor(around + GROUND_ATTITUDE_RULES.rise) : GROUND_ATTITUDE_RULES.scanTop;
  const bottom = Number.isFinite(around) ? Math.floor(around - GROUND_ATTITUDE_RULES.fall) : 0;
  for (let y = top; y >= Math.max(0, bottom); y--) {
    if (isSolidBlock(getBlock(bx, y, bz))) return field && y === field.topY(bx, bz) ? field.surfaceY(x, z) : y + 1;
  }
  return null;
}

/**
 * Fit a plane h = a + b*u + c*w to 3x3 support samples across the footprint
 * (u forward, w right). `y` (optional) is the hull's current height; without
 * it the scan starts at the top of the world. Missing samples are ignored.
 */
export function groundAttitude(getBlock, type, x, z, yaw, y = undefined) {
  const def = vehicleDef(type);
  if (!def || typeof getBlock !== 'function' || ![x, z, yaw].every(Number.isFinite)) return { pitch: 0, roll: 0 };
  const { halfWidth, halfLength } = def.collider, f = GROUND_ATTITUDE_RULES.sampleFraction;
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
  const field = getBlock.groundField?.() ?? null;
  // Wheeled and tracked hulls rest on their tilt; aircraft only lean with what is under them.
  const tilts = def.handling === 'wheeled' || def.handling === 'tracked';
  let smooth = false;
  const samples = [];
  for (const i of FRACTIONS) for (const j of FRACTIONS) {
    const u = i * halfLength * f, w = j * halfWidth * f, sx = x + fx * u + rx * w, sz = z + fz * u + rz * w;
    let h = supportHeight(getBlock, field, sx, sz, y);
    if (h == null) continue;
    let onGround = !!field && field.topY(Math.floor(sx), Math.floor(sz)) >= 0;
    // Smooth ground rising just beyond an end lifts that end before the hull meets it.
    if (tilts && field && i && Number.isFinite(y)) {
      const reach = i * (halfLength + 0.5), ex = x + fx * reach + rx * w, ez = z + fz * reach + rz * w;
      const ahead = field.surfaceY(ex, ez);
      // Only the open surface counts: something standing on that column is an obstacle, not a ramp.
      if (ahead != null && ahead > h && ahead - y <= GROUND_ATTITUDE_RULES.rise
          && !isSolidBlock(getBlock(Math.floor(ex), field.topY(Math.floor(ex), Math.floor(ez)) + 1, Math.floor(ez)))) {
        h = ahead; onGround = true;
      }
    }
    smooth ||= onGround;
    samples.push({ u, w, h, onGround });
  }
  const n = samples.length;
  if (n < 3) return { pitch: 0, roll: 0 };
  // On smooth ground the tilt is physical (server/sim/vehicle-ground.js), so only the smooth
  // surface may tip a standing hull down: a hole between voxels is bridged as on voxel ground
  // (a ford's deep cells before the bank are no ramp). Already so well before driving onto it:
  // the attitude eases, and a hull at full speed would still arrive nose-down and meet the bank
  // as a wall.
  const level = tilts && !!field && Number.isFinite(y) && (smooth || [-1, 1].some(end => FRACTIONS.some(j => {
    const u = end * (halfLength + 6), w = j * halfWidth;
    return field.topY(Math.floor(x + fx * u + rx * w), Math.floor(z + fz * u + rz * w)) >= 0;
  })));
  let su = 0, sw = 0, sh = 0, suu = 0, sww = 0, suw = 0, suh = 0, swh = 0;
  for (const { u, w, h: raw, onGround } of samples) {
    const h = level && !onGround ? Math.max(raw, y) : raw;
    su += u; sw += w; sh += h; suu += u * u; sww += w * w; suw += u * w; suh += u * h; swh += w * h;
  }
  // Normal equations for [a b c]; solved by Cramer's rule on the 3x3 system.
  const m = [[n, su, sw], [su, suu, suw], [sw, suw, sww]], r = [sh, suh, swh];
  const det3 = q => q[0][0] * (q[1][1] * q[2][2] - q[1][2] * q[2][1]) - q[0][1] * (q[1][0] * q[2][2] - q[1][2] * q[2][0])
    + q[0][2] * (q[1][0] * q[2][1] - q[1][1] * q[2][0]);
  const det = det3(m);
  if (Math.abs(det) < 1e-9) return { pitch: 0, roll: 0 };
  const column = k => m.map((row, i) => row.map((value, j) => j === k ? r[i] : value));
  const b = det3(column(1)) / det, c = det3(column(2)) / det;
  const limit = smooth ? GROUND_ATTITUDE_RULES.smoothAngle : GROUND_ATTITUDE_RULES.maxAngle;
  return { pitch: Math.max(-limit, Math.min(limit, Math.atan(b))), roll: Math.max(-limit, Math.min(limit, Math.atan(c))) };
}
