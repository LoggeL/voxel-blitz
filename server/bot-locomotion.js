import { PHYSICS, MOVEMENT_RULES, boxCollides, slidePlayerAxis, solidBelow, findVault } from '../shared/player-movement.js';
import { canStepTo } from '../shared/terrain-steps.js';
import { usesShapes } from '../shared/world/voxel-shapes.js';

// How far ahead of the body the hop probe looks. Shaped worlds also look right
// in front of it: a thin part touching the body lies behind the far sample.
const HOP_AHEAD = 0.95;
const HOP_NEAR = 0.45;
// Shaped worlds: the highest rise above the feet a plain jump is asked to clear.
const HOP_RISE = 1.02;

/**
 * Feet height on top of what stands at (x, z), or null where there is nothing to
 * hop onto. Whole cells: the next voxel level. Shaped worlds: the real surface,
 * which may lie part-way down a cell, if it is higher than walking steps up.
 */
function ledgeTop(solidAt, feet, x, z) {
  if (!usesShapes(solidAt)) {
    const top = Math.floor(feet + 0.1) + 1;
    return solidBelow(solidAt, x, top, z) ? top : null;
  }
  const body = { x, y: feet + HOP_RISE, z };
  if (boxCollides(solidAt, x, body.y, z) || !slidePlayerAxis(body, 'y', -HOP_RISE, solidAt)) return null;
  return body.y - feet > MOVEMENT_RULES.stepHeight + 1e-3 ? body.y : null;
}

/** Check the movement direction, obstacle height and full standing body.
 * A knee-height hit alone also detects walls far beyond jump/vault reach. */
function hopWouldClear(solidAt, p, input, dx, dz, reach) {
  const forward = Number(!!input.keys.f) - Number(!!input.keys.b);
  const ahead = { x: p.x + dx * reach, y: p.y, z: p.z + dz * reach };
  if (!boxCollides(solidAt, ahead.x, ahead.y, ahead.z)) return false;
  // The ledge grab looks its own distance ahead: asked with the far sample only.
  if (reach === HOP_AHEAD && forward > 0 && findVault(solidAt, p, { x: dx, z: dz }, p.y, input.yaw)) return true;

  // Normal jumps clear one voxel. Check headroom through the apex and
  // supported space on top, including both shoulders along the approach.
  const top = ledgeTop(solidAt, p.y, ahead.x, ahead.z);
  const apex = p.y + PHYSICS.jump ** 2 / (2 * PHYSICS.gravity);
  if (top === null || top > apex) return false;
  for (let y = p.y; y <= apex; y += 0.1) {
    if (boxCollides(solidAt, p.x, y, p.z)) return false;
  }
  for (let step = 0; step <= 10; step++) {
    const t = step / 10, x = p.x + (ahead.x - p.x) * t, z = p.z + (ahead.z - p.z) * t;
    if (boxCollides(solidAt, x, apex, z) || boxCollides(solidAt, x, top, z)) return false;
  }
  return true;
}

// Curbs and stair treads are walked up (a jump would switch the step-up off).
// The walk probe is by far the costly part, so it only vetoes a wanted hop.
function wantsHop(solidAt, p, input, dx, dz, reach) {
  return hopWouldClear(solidAt, p, input, dx, dz, reach) && !canStepTo(solidAt, p, dx * reach, dz * reach);
}

// Voxel corners and slots are left along the grid axes.
const AROUND_AXES = Object.freeze([[1, 0], [0, 1], [-1, 0], [0, -1]]);

/**
 * A spot beside a wedged body that it can really walk to (ledge steps included).
 * Of the four grid directions, the ones across the direction its keys push come
 * first, then those leading back; `side` (1 or -1) breaks the tie between the
 * two sides. Null without shaped cells or a clear spot.
 */
export function walkAroundSpot(solidAt, p, keys, side) {
  const forward = Number(!!keys?.f) - Number(!!keys?.b);
  const strafe = Number(!!keys?.r) - Number(!!keys?.l);
  const sin = Math.sin(p.yaw || 0), cos = Math.cos(p.yaw || 0);
  const length = Math.hypot(forward, strafe) || 1;
  const px = (-sin * forward + cos * strafe) / length, pz = (-cos * forward - sin * strafe) / length;
  const rank = ([x, z]) => {
    const dot = x * px + z * pz;
    return (dot > 0.3 ? 1 + dot : Math.abs(dot)) + side * (x * pz - z * px) * 1e-3;
  };
  const axes = [...AROUND_AXES].sort((a, b) => rank(a) - rank(b));
  for (const radius of [3, 1.5]) {
    for (const [x, z] of axes) {
      if (canStepTo(solidAt, p, x * radius, z * radius)) {
        return { x: p.x + x * radius, y: p.y, z: p.z + z * radius };
      }
    }
  }
  return null;
}

export function canHopObstacle(solidAt, p, input) {
  const forward = Number(!!input.keys.f) - Number(!!input.keys.b);
  const side = Number(!!input.keys.r) - Number(!!input.keys.l);
  const length = Math.hypot(forward, side);
  if (!length) return false;
  const sin = Math.sin(input.yaw), cos = Math.cos(input.yaw);
  const dx = (-sin * forward + cos * side) / length;
  const dz = (-cos * forward - sin * side) / length;
  return wantsHop(solidAt, p, input, dx, dz, HOP_AHEAD)
    || (usesShapes(solidAt) && wantsHop(solidAt, p, input, dx, dz, HOP_NEAR));
}
