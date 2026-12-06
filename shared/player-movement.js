import { EYE_HEIGHT, GRAVITY, PLAYER_HALF } from './combatmath.js';
import { stepProne } from './player-stance.js';
import { boxHitsShape, usesShapes } from './world/voxel-shapes.js';

/** Movement and collision geometry shared by prediction and authority. */
export const PHYSICS = Object.freeze({
  walk: 4.4, sprint: 6.2, crouch: 2.2, jump: 8.2,
  gravity: GRAVITY, eye: EYE_HEIGHT, crouchEye: EYE_HEIGHT * 0.58,
  accelGround: 10, accelAir: 3, halfW: PLAYER_HALF.x, height: PLAYER_HALF.h * 2,
});
export const MOVEMENT_RULES = Object.freeze({
  coyoteS: 0.08, terminalVy: -60, ladderUp: 3.4, ladderDown: 2.4,
  // A pulse concussion scales the capped move speed until its deadline.
  concussedSpeedMult: 0.6,
  // Highest ledge walked up without a jump, only where cells are shaped (terrain-steps.js).
  stepHeight: 0.5,
});
/** Shared swimming contract for fluid voxels (Minecraft B5 ocean, streams and lava). */
export const SWIM_RULES = Object.freeze({
  speed: 2.6, up: 3.1, down: -3.1, sink: -1.4, drag: 7, surfaceLift: 4.6,
  // Smooth battlefields: an underwater step up to `ledge` m over the feet is ridden up at `ledgeRise` m/s.
  ledge: 1.2, ledgeRise: 2.4,
});

/** True while the body centre of a player at feet position (px,py,pz) is inside a fluid voxel. */
export function fluidContact(fluidAt, px, py, pz) {
  if (typeof fluidAt !== 'function') return false;
  return !!fluidAt(Math.floor(px), Math.floor(py + 0.55), Math.floor(pz));
}

/**
 * Vertical swim velocity: held jump climbs, crouch dives, otherwise the body
 * settles into a slow sink. Near the surface a climb gets extra lift so a
 * player can pull out of the water onto a bank one block up.
 */
export function swimVerticalVelocity(vy, wantUp, wantDown, dt, fluidAt, px, py, pz) {
  const blend = 1 - Math.exp(-SWIM_RULES.drag * dt);
  let target = SWIM_RULES.sink;
  if (wantUp) {
    const headInFluid = !!fluidAt(Math.floor(px), Math.floor(py + 1.35), Math.floor(pz));
    target = headInFluid ? SWIM_RULES.up : SWIM_RULES.surfaceLift;
  } else if (wantDown) {
    target = SWIM_RULES.down;
  }
  return vy + (target - vy) * blend;
}

/**
 * Is a swimmer, stopped while moving along `axis` ('x' or 'z', direction of
 * `push`), at an underwater step it may ride up? Without this the move passes or
 * fails on a few centimetres of sinking depth, which prediction and the 60 Hz
 * authority do not share: one ran on over the edge, the other stayed below it
 * and pulled it back. The step must have water on it (a dry bank stays a jump or
 * a swim exit) and room for the body. Smooth battlefields only, as the walked
 * ledge steps (terrain-steps.js).
 */
export function swimStepAhead(solidAt, fluidAt, position, axis, push, height = PHYSICS.height) {
  const sign = Math.sign(push);
  if (!sign || typeof fluidAt !== 'function' || !solidAt.groundField?.()) return false;
  const half = PHYSICS.halfW, along = axis === 'x';
  const x = position.x + (along ? sign * 0.1 : 0), z = position.z + (along ? 0 : sign * 0.1);
  // The row just past the leading edge, and three spots across the body.
  const ahead = Math.floor(position[axis] + sign * (half + 0.1)), side = along ? position.z : position.x;
  for (let y = Math.floor(position.y) + 1; y <= position.y + SWIM_RULES.ledge; y++) {
    if (boxCollides(solidAt, x, y, z, height)) continue;
    return [-half + 1e-3, 0, half - 1e-3].some(offset => {
      const across = Math.floor(side + offset), cx = along ? ahead : across, cz = along ? across : ahead;
      return solidAt(cx, y - 1, cz) && !!fluidAt(cx, y, cz);
    });
  }
  return false;
}

const HALF_W = PHYSICS.halfW;
const P_HEIGHT = PHYSICS.height;
const EPS = 1e-3;
const SHRINK = 1e-4;
const MAX_STEP = 0.45;
// A blocking face may sit this far behind the leading edge it was resting against.
const FACE_SLACK = 2 * SHRINK;
// Smooth ground (shared/world/ground-field.js, a `solidAt` carrying .groundField):
// one horizontal sub-step lifts the body by what continuous ground can rise (at
// most 1 m per metre on each axis) plus a small lip; a higher flank is a wall.
const GROUND_SLOPE = 1.05;
const GROUND_LIP = 0.12;

/** True when the body overlaps voxels, shaped parts or the smooth ground. */
export function boxCollides(solidAt, px, py, pz, height = P_HEIGHT, halfW = HALF_W) {
  if (voxelCollides(solidAt, px, py, pz, height, halfW)) return true;
  const field = solidAt.groundField?.();
  return !!field && field.boxHits(px - halfW + SHRINK, py + SHRINK, pz - halfW + SHRINK,
    px + halfW - SHRINK, py + height - SHRINK, pz + halfW - SHRINK);
}

/** The highest smooth ground under a footprint, over columns whose block top is below `below`. */
function groundUnder(field, px, pz, halfW, below) {
  return field.footprintY(px - halfW + SHRINK, pz - halfW + SHRINK, px + halfW - SHRINK, pz + halfW - SHRINK, below);
}

/** True when the feet rest on the smooth ground (not on a higher voxel or shaped part). */
export function onSmoothGround(solidAt, position, halfW = HALF_W) {
  const field = solidAt.groundField?.();
  return !!field && Math.abs(groundUnder(field, position.x, position.z, halfW, position.y + SHRINK) - position.y) < 0.02;
}

/** boxCollides without the smooth ground. */
function voxelCollides(solidAt, px, py, pz, height, halfW) {
  const x0 = Math.floor(px - halfW + SHRINK), x1 = Math.floor(px + halfW - SHRINK);
  const y0 = Math.floor(py + SHRINK), y1 = Math.floor(py + height - SHRINK);
  const z0 = Math.floor(pz - halfW + SHRINK), z1 = Math.floor(pz + halfW - SHRINK);
  for (let y = y0; y <= y1; y++) {
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        // Whole cells answer at once; only a world with shapes looks inside them.
        if (solidAt(x, y, z)) return !usesShapes(solidAt) || fineBoxCollides(solidAt, px, py, pz, height, halfW);
      }
    }
  }
  return false;
}

/** boxCollides at sub-voxel level inside shaped cells. */
function fineBoxCollides(solidAt, px, py, pz, height, halfW) {
  const bx0 = px - halfW + SHRINK, by0 = py + SHRINK, bz0 = pz - halfW + SHRINK;
  const bx1 = px + halfW - SHRINK, by1 = py + height - SHRINK, bz1 = pz + halfW - SHRINK;
  for (let y = Math.floor(by0); y <= Math.floor(by1); y++) {
    for (let z = Math.floor(bz0); z <= Math.floor(bz1); z++) {
      for (let x = Math.floor(bx0); x <= Math.floor(bx1); x++) {
        if (!solidAt(x, y, z)) continue;
        const shape = solidAt.shapeAt ? solidAt.shapeAt(x, y, z) : null;
        if (!shape || boxHitsShape(shape, bx0 - x, by0 - y, bz0 - z, bx1 - x, by1 - y, bz1 - z)) return true;
      }
    }
  }
  return false;
}

/**
 * The nearest face along `axis` (0, 1, 2) among the solid boxes (whole cells,
 * or the sub-voxels of shaped ones) overlapping the query box: the lowest min
 * face ahead of `lead` moving up, the highest max face moving down.
 */
function nearestFace(solidAt, axis, sign, lead, bx0, by0, bz0, bx1, by1, bz1) {
  let face = null;
  const consider = (lo, hi) => {
    const f = sign > 0 ? lo : hi;
    if (sign > 0 ? f < lead - FACE_SLACK : f > lead + FACE_SLACK) return;
    if (face === null || (sign > 0 ? f < face : f > face)) face = f;
  };
  for (let y = Math.floor(by0); y <= Math.floor(by1); y++) {
    for (let z = Math.floor(bz0); z <= Math.floor(bz1); z++) {
      for (let x = Math.floor(bx0); x <= Math.floor(bx1); x++) {
        if (!solidAt(x, y, z)) continue;
        const cell = axis === 0 ? x : axis === 1 ? y : z;
        const shape = solidAt.shapeAt ? solidAt.shapeAt(x, y, z) : null;
        if (!shape) { consider(cell, cell + 1); continue; }
        const { res, cells } = shape;
        const from = (v, c) => Math.max(0, Math.floor((v - c) * res));
        const to = (v, c) => Math.min(res - 1, Math.ceil((v - c) * res) - 1);
        for (let iz = from(bz0, z); iz <= to(bz1, z); iz++) {
          for (let iy = from(by0, y); iy <= to(by1, y); iy++) {
            for (let ix = from(bx0, x); ix <= to(bx1, x); ix++) {
              if (!cells[ix + res * (iy + res * iz)]) continue;
              const i = axis === 0 ? ix : axis === 1 ? iy : iz;
              consider(cell + i / res, cell + (i + 1) / res);
            }
          }
        }
      }
    }
  }
  return face;
}

/** Stay low until the entire standing body fits, including at tunnel edges. */
export function stepPlayerProne(value = 0, target, dt, solidAt, position) {
  const blocked = value > 0 && !target && boxCollides(solidAt, position.x, position.y, position.z);
  return stepProne(value, target || blocked, dt);
}

/** Both ledge grabs and ladder movement need the player's hands. */
export function canClimb({ reloading = false, grenadeHandling = false, quickMelee = false,
  deploying = false, healing = false } = {}) {
  return !reloading && !grenadeHandling && !quickMelee && !deploying && !healing;
}

/** Grounded probe: any solid within a hair below the feet. */
export function solidBelow(solidAt, px, py, pz, halfW = HALF_W) {
  const yy = py - 0.06;
  if (Math.floor(yy) < 0) return true;
  // The four footprint corners, x-major (no per-call arrays: bot route sweeps call this thousands of times a tick).
  const x0 = Math.floor(px - halfW + SHRINK), x1 = Math.floor(px + halfW - SHRINK);
  const z0 = Math.floor(pz - halfW + SHRINK), z1 = Math.floor(pz + halfW - SHRINK);
  const cellY = Math.floor(yy);
  // Shaped cells test the whole footprint: a thin post can stand between the corners.
  if ((solidAt(x0, cellY, z0) || solidAt(x0, cellY, z1) || solidAt(x1, cellY, z0) || solidAt(x1, cellY, z1))
      && (!usesShapes(solidAt) || footprintSupported(solidAt, px, yy, pz, halfW))) return true;
  const field = solidAt.groundField?.();
  return !!field && groundUnder(field, px, pz, halfW, py + SHRINK) > yy;
}

function footprintSupported(solidAt, px, yy, pz, halfW) {
  const bx0 = px - halfW + SHRINK, bx1 = px + halfW - SHRINK;
  const bz0 = pz - halfW + SHRINK, bz1 = pz + halfW - SHRINK;
  const y = Math.floor(yy);
  for (let z = Math.floor(bz0); z <= Math.floor(bz1); z++) {
    for (let x = Math.floor(bx0); x <= Math.floor(bx1); x++) {
      if (!solidAt(x, y, z)) continue;
      const shape = solidAt.shapeAt ? solidAt.shapeAt(x, y, z) : null;
      if (!shape || boxHitsShape(shape, bx0 - x, yy - y, bz0 - z, bx1 - x, yy + SHRINK - y, bz1 - z)) return true;
    }
  }
  return false;
}

/**
 * Move along one axis in <=MAX_STEP sub-steps, sliding flush against the
 * first obstructing voxel face. On smooth ground a horizontal move walks up the
 * slope by itself and a downward move comes to rest on the surface (also pushing
 * up feet that ended up below it; without room for that they keep their height,
 * never sink, and may still move out). Returns true when a collision occurred.
 */
export function slidePlayerAxis(position, axis, amount, solidAt, height = P_HEIGHT, halfW = HALF_W) {
  if (!Number.isFinite(amount) || amount === 0) return false;
  const sign = amount < 0 ? -1 : 1;
  let remaining = Math.abs(amount);
  // A sub-step no longer than the body cannot jump over a thin part.
  const extent = axis === 'y' ? height : 2 * halfW;
  const slice = extent < MAX_STEP && usesShapes(solidAt) ? extent : MAX_STEP;
  const field = solidAt.groundField?.() ?? null;
  while (remaining > 1e-9) {
    const delta = Math.min(slice, remaining) * sign;
    remaining -= Math.abs(delta);
    if (field === null || (axis === 'y' && sign > 0)) {
      // The ground lies on top of its blocks: moving up never meets it.
      if (slideVoxels(position, axis, delta, solidAt, height, halfW)) return true;
    } else if (axis === 'y') {
      const before = position.y;
      const hit = slideVoxels(position, axis, delta, solidAt, height, halfW);
      const ground = groundUnder(field, position.x, position.z, halfW, before + height);
      if (ground > position.y + SHRINK) {
        position.y = ground;
        // No room under a ceiling: hold the height, rather than drop onto the block inside the ground.
        if (voxelCollides(solidAt, position.x, position.y, position.z, height, halfW)) position.y = before;
        return true;
      }
      if (hit) return true;
    } else if (slideOverGround(field, position, axis, delta, solidAt, height, halfW)) return true;
  }
  return false;
}

/** One horizontal sub-step over smooth ground; true when the body was stopped. */
function slideOverGround(field, position, axis, delta, solidAt, height, halfW) {
  const before = position[axis], feet = position.y;
  position[axis] = before + delta;
  // Lift first: a ramp into a higher column is no wall, although its block is.
  const ground = groundUnder(field, position.x, position.z, halfW, feet + height);
  let walkable = true;
  if (ground > feet + SHRINK) {
    const limit = Math.abs(delta) * GROUND_SLOPE + GROUND_LIP;
    walkable = ground - feet <= limit;
    if (!walkable) {
      // Feet already below the surface are measured from where they should be.
      const held = groundUnder(field, axis === 'x' ? before : position.x, axis === 'z' ? before : position.z,
        halfW, feet + height);
      walkable = held > feet && ground - held <= limit;
    }
    if (walkable) position.y = ground;
  }
  if (walkable && !voxelCollides(solidAt, position.x, position.y, position.z, height, halfW)) return false;
  position.y = feet;
  position[axis] = before;
  const was = groundUnder(field, position.x, position.z, halfW, feet + height);
  slideVoxels(position, axis, delta, solidAt, height, halfW);
  const now = groundUnder(field, position.x, position.z, halfW, feet + height);
  // Never into the ground; a body that already is inside may move where it is not deeper.
  if (now > feet + SHRINK && (!(was > feet + SHRINK) || now > was + SHRINK)) position[axis] = before;
  return true;
}

/** One sub-step against voxels and shaped parts; true when the body was stopped. */
function slideVoxels(position, axis, delta, solidAt, height, halfW) {
  const sign = delta < 0 ? -1 : 1;
  const before = position[axis];
  position[axis] += delta;
  if (!voxelCollides(solidAt, position.x, position.y, position.z, height, halfW)) return false;
  const moved = position[axis];
  const fine = usesShapes(solidAt);
  let clear = false;
  if (fine) {
    // Rest against the nearest blocking sub-voxel face rather than the cell's.
    const lead = before + (axis !== 'y' ? sign * halfW : sign > 0 ? height : 0);
    const face = nearestFace(solidAt, axis === 'x' ? 0 : axis === 'y' ? 1 : 2, sign, lead,
      position.x - halfW + SHRINK, position.y + SHRINK, position.z - halfW + SHRINK,
      position.x + halfW - SHRINK, position.y + height - SHRINK, position.z + halfW - SHRINK);
    if (face !== null) {
      position[axis] = axis !== 'y' ? face - sign * (halfW + EPS) : sign > 0 ? face - height - EPS : face;
      clear = !voxelCollides(solidAt, position.x, position.y, position.z, height, halfW);
    }
  }
  if (!clear) {
    position[axis] = before;
    // Whole-cell worlds snap to the cell's face. So does a body that already
    // was inside matter (rubble, a restored block): it is pushed out as ever.
    if (!fine || voxelCollides(solidAt, position.x, position.y, position.z, height, halfW)) {
      position[axis] = moved;
      snapToCell(position, axis, sign, height, halfW);
      if (voxelCollides(solidAt, position.x, position.y, position.z, height, halfW)) position[axis] = before;
    }
  }
  return true;
}

/** Put the body flush against the face of the cell its leading edge moved into. */
function snapToCell(position, axis, sign, height, halfW) {
  if (axis === 'y') {
    const cell = Math.floor(sign > 0 ? position.y + height : position.y);
    position.y = sign > 0 ? cell - height - EPS : cell + 1;
  } else {
    const wall = Math.floor(position[axis] + sign * halfW);
    position[axis] = sign > 0 ? wall - halfW - EPS : wall + 1 + halfW + EPS;
  }
}

export const VAULT_SECONDS = 0.48;
const VAULT_REACH = 2.05;

/** Airborne jump presses reach deliberately; forward jumps also keep their automatic grab. */
export function canStartVault(grounded, wantJump, forward, crouching, y, groundY) {
  return !crouching && (grounded ? wantJump && forward > 0
    : wantJump || (forward > 0 && Number.isFinite(groundY) && y > groundY + 0.1));
}

/**
 * Find a supported ledge within arm's reach. Automatic grabs use the takeoff
 * height as reachY; a fresh airborne jump press uses the current feet height.
 * Facing supplies a direction when the player releases the movement keys.
 * Ordinary one-block steps stay normal jumps. Deliberate airborne grabs pass
 * minRise=0 so a second jump press can still catch a low ledge while falling.
 */
export function findVault(solidAt, position, wish, reachY = position.y, yaw = null, minRise = 1) {
  if (!Number.isFinite(reachY)) return null;
  let dx = wish.x, dz = wish.z;
  const length = Math.hypot(dx, dz);
  if (length >= 0.5) { dx /= length; dz /= length; }
  else if (Number.isFinite(yaw)) { dx = -Math.sin(yaw); dz = -Math.cos(yaw); }
  else return null;
  const tx = position.x + dx * 0.95, tz = position.z + dz * 0.95;
  const reach = Math.min(reachY, position.y) + VAULT_REACH;
  const fine = usesShapes(solidAt);
  const field = solidAt.groundField?.() ?? null;
  const measured = fine || field !== null;
  const maxTop = fine ? Math.ceil(reach) : Math.floor(reach);
  for (let top = Math.floor(position.y + 0.1) + 1; top <= maxTop; top++) {
    if (!measured && top <= reachY + minRise + EPS) continue;
    if (!solidAt(Math.floor(tx), top - 1, Math.floor(tz))) continue;
    // Smooth ground raises the ledge, and the way onto it, above the block tops.
    const lifted = field === null ? top : Math.max(top, field.footprintY(
      Math.min(position.x, tx) - HALF_W, Math.min(position.z, tz) - HALF_W,
      Math.max(position.x, tx) + HALF_W, Math.max(position.z, tz) + HALF_W, top + P_HEIGHT));
    if (boxCollides(solidAt, tx, lifted, tz)) continue;
    let ledge = lifted;
    if (measured) {
      // The real surface may be part-way down a shaped cell (or a candidate empty).
      const body = { x: tx, y: lifted, z: tz };
      if (!slidePlayerAxis(body, 'y', -1.01, solidAt)) continue;
      // On smooth ground the pull stays above the whole way it crosses.
      ledge = field === null ? body.y : Math.max(body.y, lifted);
      // The arms reach for the block ledge; the smooth ground on top of it (at
      // most 1 m) comes with the pull, so a crater the blocks allow out of stays so.
      const highest = field !== null && top <= reach + EPS ? reach + 1 : reach;
      if (ledge <= reachY + minRise + EPS || ledge <= position.y + 0.1 || ledge > highest + EPS) continue;
      // A slope the walk climbs by itself is a jump, not a ledge.
      if (field !== null && walksUp(solidAt, position, tx, body.y, tz)) continue;
    }
    const vault = { from: { x: position.x, y: position.y, z: position.z }, to: { x: tx, y: ledge, z: tz }, elapsed: 0 };
    // Check the complete lift and pull path, including headroom above takeoff.
    let clear = true;
    for (let i = 0; i <= 20; i++) {
      const point = vaultPoint(vault, i / 20);
      if (boxCollides(solidAt, point.x, point.y, point.z)) { clear = false; break; }
    }
    if (clear) return vault;
  }
  return null;
}

/** True when walking straight from `from` to (x, z) reaches height `y` without a ledge. */
function walksUp(solidAt, from, x, y, z) {
  const body = { x: from.x, y: from.y, z: from.z };
  for (let i = 0; i < 4; i++) {
    slidePlayerAxis(body, 'x', (x - from.x) / 4, solidAt);
    slidePlayerAxis(body, 'z', (z - from.z) / 4, solidAt);
  }
  return Math.hypot(body.x - x, body.z - z) < 0.05 && body.y >= y - 0.05;
}

/**
 * Swimmers pull themselves onto a bank. Buoyancy alone never lifts the feet
 * above the water surface (surfaceLift peaks about 0.1 below the block top)
 * and the airborne vault anchors its reach to the last dry ground, so a body
 * at the surface must be allowed to grab any ledge within arm's reach of its
 * current height: a held jump plus a horizontal wish (or the facing when the
 * keys are released) starts an ordinary vault with no minimum rise.
 */
export function findSwimExit(solidAt, position, wish, wantUp, crouching, yaw = null) {
  if (!wantUp || crouching) return null;
  return findVault(solidAt, position, wish, position.y, yaw, 0);
}

function vaultPoint(vault, t) {
  const smooth = (v) => v * v * (3 - 2 * v);
  const lift = smooth(Math.min(1, t / 0.58));
  const pull = smooth(Math.max(0, (t - 0.58) / 0.42));
  return {
    x: vault.from.x + (vault.to.x - vault.from.x) * pull,
    y: vault.from.y + (vault.to.y - vault.from.y) * lift,
    z: vault.from.z + (vault.to.z - vault.from.z) * pull,
  };
}

/** Sweep each animation step so changing terrain cannot push a player through a ceiling. */
export function stepVault(position, vault, dt, solidAt) {
  const elapsed = Math.min(VAULT_SECONDS, vault.elapsed + dt);
  for (let time = vault.elapsed; time < elapsed;) {
    time = Math.min(elapsed, time + 1 / 120);
    const point = vaultPoint(vault, time / VAULT_SECONDS);
    if (boxCollides(solidAt, point.x, point.y, point.z)) return false;
    Object.assign(position, point);
  }
  vault.elapsed = elapsed;
  return elapsed < VAULT_SECONDS;
}
