import { PHYSICS, MOVEMENT_RULES, boxCollides, slidePlayerAxis, solidBelow } from './player-movement.js';
import { usesShapes } from './world/voxel-shapes.js';

const surfaceCache = new WeakMap();
const STEP_SLICE = 0.45;
const SKIN = 1e-4;
// Ledges on shaped or smooth terrain: the smallest lift that gets further wins.
const FINE_LIFTS = Object.freeze([0.25, MOVEMENT_RULES.stepHeight]);
// canStepTo walks in slices short enough to take one stair tread at a time.
const PROBE_SLICE = 0.2;

function navSurfaces(mapMeta) {
  if (mapMeta?.id !== 'dust2' || !Array.isArray(mapMeta.spawnBounds?.surfaces)) return null;
  const source = mapMeta.spawnBounds.surfaces;
  if (surfaceCache.has(source)) return surfaceCache.get(source);
  const surfaces = new Set();
  for (let i = 0; i < source.length; i += 3) {
    surfaces.add(`${source[i]},${source[i + 1]},${source[i + 2]}`);
  }
  surfaceCache.set(source, surfaces);
  return surfaces;
}

function supportCells(position, feetY, solidAt, surfaces) {
  const result = [];
  const x0 = Math.floor(position.x - PHYSICS.halfW + SKIN);
  const x1 = Math.floor(position.x + PHYSICS.halfW - SKIN);
  const z0 = Math.floor(position.z - PHYSICS.halfW + SKIN);
  const z1 = Math.floor(position.z + PHYSICS.halfW - SKIN);
  for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
    if (surfaces.has(`${x},${z},${feetY - 1}`) && solidAt(x, feetY - 1, z)) result.push([x, z]);
  }
  return result;
}

function stepOntoNav(position, axis, destination, solidAt, surfaces, height) {
  const feetY = Math.round(position.y);
  if (Math.abs(position.y - feetY) > 0.06) return false;
  const sourceCells = supportCells(position, feetY, solidAt, surfaces);
  if (!sourceCells.length || !solidBelow(solidAt, position.x, position.y, position.z)) return false;
  const target = { x: position.x, y: feetY + 1, z: position.z, [axis]: destination };
  const targetCells = supportCells(target, target.y, solidAt, surfaces);
  if (!targetCells.some(([tx, tz]) => sourceCells.some(([sx, sz]) =>
    Math.abs(tx - sx) + Math.abs(tz - sz) === 1))) return false;
  if (boxCollides(solidAt, target.x, target.y, target.z, height)
    || !solidBelow(solidAt, target.x, target.y, target.z)) return false;

  // Lift at the point where ordinary collision stopped us, then sweep the
  // remaining horizontal distance. A low ceiling can reject either segment.
  const swept = { x: position.x, y: position.y, z: position.z };
  if (slidePlayerAxis(swept, 'y', target.y - swept.y, solidAt, height)
    || slidePlayerAxis(swept, axis, destination - swept[axis], solidAt, height)) return false;
  Object.assign(position, target);
  return true;
}

/**
 * Where a ledge step is judged from. On smooth ground the support changes with
 * every centimetre and the stopped move ends anywhere short of the ledge: judged
 * from there, a ledge a hair over stepHeight was walked with one sub-step length
 * and refused with another, so prediction and authority parted. It is judged
 * from where the body rests against the cell face it ran into instead.
 */
function ledgeFoot(position, axis, destination, solidAt, height) {
  if (!solidAt.groundField?.()) return position;
  const sign = Math.sign(destination - position[axis]), half = PHYSICS.halfW;
  const face = Math.floor(destination + sign * half) + (sign > 0 ? 0 : 1);
  const foot = { x: position.x, y: position.y, z: position.z };
  foot[axis] = face - sign * (half + 1e-3);
  if (sign * (foot[axis] - position[axis]) < -1e-6) return position;
  slidePlayerAxis(foot, 'y', MOVEMENT_RULES.stepHeight, solidAt, height);
  return slidePlayerAxis(foot, 'y', -2 * MOVEMENT_RULES.stepHeight - 0.01, solidAt, height) ? foot : position;
}

/** Lift, move on towards `destination` and settle on the ledge; false leaves the body unmoved. */
function stepOntoLedge(position, axis, destination, solidAt, height) {
  const sign = Math.sign(destination - position[axis]);
  if (!sign) return false;
  const foot = ledgeFoot(position, axis, destination, solidAt, height), from = foot[axis];
  for (const lift of FINE_LIFTS) {
    const body = { x: foot.x, y: foot.y, z: foot.z };
    // A ceiling that stops this lift stops every higher one.
    if (slidePlayerAxis(body, 'y', lift, solidAt, height)) return false;
    slidePlayerAxis(body, axis, destination - body[axis], solidAt, height);
    if (!(sign * (body[axis] - from) > 1e-4)) continue;
    slidePlayerAxis(body, 'y', -lift, solidAt, height);
    if (!(body.y > foot.y + 1e-4) || !solidBelow(solidAt, body.x, body.y, body.z)) continue;
    position.x = body.x;
    position.y = body.y;
    position.z = body.z;
    return true;
  }
  return false;
}

/**
 * Ordinary axis collision plus walking steps: one-voxel steps on original Dust II
 * NAV terrain, and ledges up to MOVEMENT_RULES.stepHeight wherever the solidity
 * function reports shaped cells or carries smooth ground (a ramp can end part of a
 * metre under or over the block beside it). The caller enables steps only while grounded and
 * neither jumping, climbing a ladder nor vaulting. Crates added above a NAV floor
 * cannot become steps, and every decision uses the current damaged geometry.
 * Returns true when the body was stopped.
 */
export function slideTerrainAxis(position, axis, amount, solidAt, mapMeta, canStep = false, height = PHYSICS.height) {
  const walking = canStep && axis !== 'y';
  const surfaces = walking ? navSurfaces(mapMeta) : null;
  const ledges = walking && !surfaces && (usesShapes(solidAt) || !!solidAt.groundField?.());
  if ((!surfaces && !ledges) || !Number.isFinite(amount) || amount === 0) {
    return slidePlayerAxis(position, axis, amount, solidAt, height);
  }
  const sign = Math.sign(amount);
  let remaining = Math.abs(amount);
  while (remaining > 1e-9) {
    const delta = Math.min(STEP_SLICE, remaining) * sign;
    remaining -= Math.abs(delta);
    const destination = position[axis] + delta;
    if (slidePlayerAxis(position, axis, delta, solidAt, height)
      && !(surfaces ? stepOntoNav(position, axis, destination, solidAt, surfaces, height)
        : stepOntoLedge(position, axis, destination, solidAt, height))) return true;
  }
  return false;
}

/**
 * Walk down a ledge or a slope instead of falling off it: drop at most
 * stepHeight onto support. Only on shaped or smooth terrain; the caller allows
 * it only for a body that was grounded and is not jumping, climbing, vaulting,
 * swimming or under a chute.
 */
export function settleStepDown(position, solidAt, height = PHYSICS.height) {
  // Smooth ground settles every step: waiting for the support probe to lose the
  // slope would leave the body hovering and then hopping.
  const smooth = !!solidAt.groundField?.();
  if (!smooth && (!usesShapes(solidAt) || solidBelow(solidAt, position.x, position.y, position.z))) return false;
  const body = { x: position.x, y: position.y, z: position.z };
  // A little past the limit, so a surface exactly stepHeight down is still touched.
  if (!slidePlayerAxis(body, 'y', -(MOVEMENT_RULES.stepHeight + 0.01), solidAt, height)) return false;
  if (smooth && !(body.y < position.y - 1e-6)) return false;
  position.y = body.y;
  return true;
}

/**
 * Would walking (dx, dz) from `position` get there with ordinary ledge steps (or up
 * smooth ground)? Does not move the body; false without shaped cells or smooth ground
 * (bots then keep jumping).
 */
export function canStepTo(solidAt, position, dx, dz, height = PHYSICS.height) {
  if ((!usesShapes(solidAt) && !solidAt.groundField?.()) || !Number.isFinite(dx) || !Number.isFinite(dz) || !(dx || dz)) return false;
  const body = { x: position.x, y: position.y, z: position.z };
  const goalX = position.x + dx, goalZ = position.z + dz;
  const budget = Math.ceil(Math.hypot(dx, dz) / PROBE_SLICE) * 4;
  for (let i = 0; i < budget; i++) {
    const restX = goalX - body.x, restZ = goalZ - body.z, rest = Math.hypot(restX, restZ);
    if (rest < 0.02) return true;
    const part = Math.min(1, PROBE_SLICE / rest);
    const beforeX = body.x, beforeZ = body.z;
    slideTerrainAxis(body, 'x', restX * part, solidAt, null, true, height);
    slideTerrainAxis(body, 'z', restZ * part, solidAt, null, true, height);
    if (Math.hypot(body.x - beforeX, body.z - beforeZ) < 1e-3) return false;
    settleStepDown(body, solidAt, height);
  }
  return false;
}
