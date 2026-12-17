import { raycastVoxels } from './raycast.js';
import { rayPlayerHitboxes, unitBounds, vehicleBounds } from './player-hitboxes.js';
import { pointSolid } from './world/voxel-shapes.js';

// The inventory/network id remains `limpet` so existing loadouts keep their slot.
export const CLAYMORE_RULES = Object.freeze({
  placementRange: 2.2,
  armMs: 900,
  laserRange: 5,
  surfaceOffset: 0.09,
  laserRadius: 0.025,
  maxPerOwner: 4,
});

/**
 * First visible voxel face in arm's reach. Floors, ceilings, embedded eyes and
 * shaped cells (the housing needs a whole block face) fail.
 */
export function placeClaymore({ x, eyeY, z, dir }, solidAt) {
  const length = dir && Math.hypot(dir.x, dir.y, dir.z);
  if (![x, eyeY, z, length].every(Number.isFinite) || !(length > 0) || !solidAt) return null;
  const d = [dir.x / length, dir.y / length, dir.z / length];
  const hit = raycastVoxels(solidAt, x, eyeY, z, ...d, CLAYMORE_RULES.placementRange);
  // The flank of smooth ground is no block face either.
  if (!hit || hit.sub || hit.ground || hit.ny !== 0 || Math.abs(hit.nx) + Math.abs(hit.nz) !== 1 || hit.t < 0.15) return null;
  const n = [hit.nx, 0, hit.nz];
  const origin = [x, eyeY, z].map((v, i) => v + d[i] * hit.t + n[i] * CLAYMORE_RULES.surfaceOffset);
  // Keep the housing on the supporting face when aiming at a voxel edge.
  origin[1] = Math.max(hit.y + 0.16, Math.min(hit.y + 0.84, origin[1]));
  const tangent = hit.nx ? 2 : 0;
  const cell = hit.nx ? hit.z : hit.x;
  origin[tangent] = Math.max(cell + 0.24, Math.min(cell + 0.76, origin[tangent]));
  // Next to detail cells the clamped housing could end up inside matter.
  if (pointSolid(solidAt, ...origin)) return null;
  return { type: 'limpet', x: origin[0], y: origin[1], z: origin[2],
    vx: 0, vy: 0, vz: 0, charge: 0, n, mount: [hit.x, hit.y, hit.z] };
}

export function claymoreProfile(level = 0) {
  return { laserRange: CLAYMORE_RULES.laserRange + (level >= 1 ? 2 : 0),
    armMs: level >= 2 ? 450 : CLAYMORE_RULES.armMs };
}

/** The visible beam and the trigger use the same terrain-clipped segment. */
export function claymoreBeam(mine, solidAt) {
  const origin = [mine.x, mine.y, mine.z];
  const range = mine.laserRange ?? CLAYMORE_RULES.laserRange;
  const hit = raycastVoxels(solidAt, ...origin, ...mine.n, range);
  const length = hit ? Math.max(0, hit.t) : range;
  return { origin, end: origin.map((v, i) => v + mine.n[i] * length), length };
}

/** Sweep movement between authority ticks, so a sprint cannot skip a thin laser. */
export function crossesClaymore(beam, player, previous = null) {
  if (beam.length <= 0) return false;
  const direction = { x: beam.end[0] - beam.origin[0], y: beam.end[1] - beam.origin[1],
    z: beam.end[2] - beam.origin[2] };
  const travel = previous ? Math.hypot(player.x - previous.x, player.y - previous.y, player.z - previous.z) : 0;
  // Respawns/teleports do not trace a lethal path across the map.
  const steps = travel > 0 && travel <= 4 ? Math.ceil(travel / 0.1) : 1;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const pose = steps === 1 ? player : { ...player,
      x: previous.x + (player.x - previous.x) * t,
      y: previous.y + (player.y - previous.y) * t,
      z: previous.z + (player.z - previous.z) * t };
    // Invasion units' zones reach past their movement radius and above a soldier's height.
    const unit = pose.unitDef ? unitBounds(pose) : null;
    const side = pose.npcVehicle ? Math.max(2, vehicleBounds(pose)?.radius ?? 2) : unit ? Math.max(2, unit.radius) : 2;
    const below = unit ? Math.max(3, unit.maxY) : 3;
    if (pose.x < Math.min(beam.origin[0], beam.end[0]) - side || pose.x > Math.max(beam.origin[0], beam.end[0]) + side
      || pose.y < beam.origin[1] - below || pose.y > beam.origin[1] + 1
      || pose.z < Math.min(beam.origin[2], beam.end[2]) - side || pose.z > Math.max(beam.origin[2], beam.end[2]) + side) continue;
    if (rayPlayerHitboxes(beam.origin, direction, pose, 1, { radius: CLAYMORE_RULES.laserRadius })) return true;
  }
  return false;
}

/** Housing hitbox matches the rendered 0.44 × 0.28 × 0.14 wall-mounted box. */
export function rayClaymore(mine, origin, direction, limit, minT = 0, radius = 0) {
  const half = mine.n?.[0] ? [0.07, 0.14, 0.22] : [0.22, 0.14, 0.07];
  let near = minT, far = limit;
  for (const [i, axis] of ['x', 'y', 'z'].entries()) {
    const extent = half[i] + radius, delta = mine[axis] - origin[i], d = direction[axis];
    if (Math.abs(d) < 1e-10) {
      if (Math.abs(delta) > extent) return null;
      continue;
    }
    const a = (delta - extent) / d, b = (delta + extent) / d;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
    if (near > far) return null;
  }
  return near < limit ? near : null;
}
