// Voxel DDA raycast (Amanatides & Woo). Pure function of a solidity callback,
// so client (impact FX) and server (damage occlusion) share one implementation.
// A callback carrying .shapeAt (shared/world/voxel-shapes.js) is also walked at
// sub-voxel level inside shaped cells: rays pass their holes and hit thin parts.
// A callback carrying .groundField (shared/world/ground-field.js) also hits the
// smooth ground above the block tops of every column the ray crosses.

import { raycastShape } from './world/voxel-shapes.js';

/**
 * Keep a boom camera over the smooth ground: stopped short along a grazing
 * slope it can end only centimetres above the surface, or under it. `raycast`
 * is the camera's (origin, direction, distance) cast; moves `position` up.
 */
export function clearCameraGround(position, raycast, clearance = 0.25) {
  const reach = CAMERA_PROBE + clearance;
  const hit = raycast({ x: position.x, y: position.y + CAMERA_PROBE, z: position.z }, DOWN, reach);
  if (hit?.ground && hit.t < reach) position.y += reach - hit.t;
}
const DOWN = Object.freeze({ x: 0, y: -1, z: 0 });
const CAMERA_PROBE = 0.8;

// Enough cell crossings to traverse the entire supported coordinate envelope.
// This is a runaway guard, never a shorter distance limit on hitscan weapons.
const MAX_STEPS = 2 * (4096 + 2048 + 2) + 512 + 2;

/**
 * Cast a ray through the voxel grid.
 * @param {(x:number,y:number,z:number)=>number|null} solidAt block getter (>0 = solid);
 *        y<0 treated as solid ground, out-of-x/z-bounds eventually terminates the walk.
 * @returns {{x,y,z,nx,ny,nz,t,sub?,mat?,exit?,ground?}|null} hit voxel coords,
 *        face normal, distance along ray. A hit inside a shaped cell also names
 *        the sub-voxel `sub` [ix,iy,iz], its material `mat` and `exit`, the
 *        distance at which the solid run it entered ends. A hit on the smooth
 *        ground names the column's top voxel as the cell, carries `ground`, the
 *        triangle's (fractional) normal and `exit`. A voxel face hit at the same
 *        distance wins, so flat ground answers as before.
 */
export function raycastVoxels(solidAt, ox, oy, oz, dx, dy, dz, maxDist) {
  if (!Number.isFinite(ox) || !Number.isFinite(oy) || !Number.isFinite(oz)) return null;
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || !Number.isFinite(dz)) return null;
  const len = Math.hypot(dx, dy, dz);
  if (!(len > 0)) return null;
  dx /= len; dy /= len; dz /= len;

  let x = Math.floor(ox), y = Math.floor(oy), z = Math.floor(oz);
  const shapeAt = solidAt.shapeAt;
  const solidVoxel = solidAt.rayPredicate?.();

  const stepX = dx > 0 ? 1 : -1;
  const stepY = dy > 0 ? 1 : -1;
  const stepZ = dz > 0 ? 1 : -1;

  const tDeltaX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
  const tDeltaY = dy !== 0 ? Math.abs(1 / dy) : Infinity;
  const tDeltaZ = dz !== 0 ? Math.abs(1 / dz) : Infinity;

  let tMaxX = dx !== 0 ? (stepX > 0 ? (x + 1 - ox) : (ox - x)) * tDeltaX : Infinity;
  let tMaxY = dy !== 0 ? (stepY > 0 ? (y + 1 - oy) : (oy - y)) * tDeltaY : Infinity;
  let tMaxZ = dz !== 0 ? (stepZ > 0 ? (z + 1 - oz) : (oz - z)) * tDeltaZ : Infinity;

  let nx = 0, ny = 0, nz = 0, t = 0;
  // The smooth ground is tested once per crossed column; its contact waits in
  // `ground` until the voxel walk through that column has passed its distance.
  const field = solidAt.groundField?.() ?? null;
  // Almost every crossed column lies below the ray: those are rejected here, by
  // their highest corner (GroundField.peaks, 1/256 m), as hitColumn would.
  const peaks = field?.peaks ?? null, columnsX = peaks === null ? 0 : field.sx, columnsZ = peaks === null ? 0 : field.sz;
  let ground = null, column = field !== null;
  for (let i = 0; i < MAX_STEPS; i++) {
    if (column) {
      column = false;
      const leave = Math.min(tMaxX, tMaxZ);
      // Height is linear along the ray. Only the lower end of this column's
      // interval can decide whether the whole segment clears its highest corner.
      const lowAt = dy < 0 ? Math.min(leave, maxDist, t + 1024) : t;
      if (peaks === null || (x >= 0 && z >= 0 && x < columnsX && z < columnsZ
          && !((oy + dy * lowAt) * 256 > peaks[z * columnsX + x]))) {
        ground = groundContact(field, solidAt, x, z, ox, oy, oz, dx, dy, dz, t, leave, maxDist, nx, nz);
      }
    }
    if (ground !== null && ground.t < t - 1e-6) return ground;
    if (t > maxDist) return ground;
    if (y < 0) return { x, y, z, nx, ny, nz, t }; // below-world counts as solid floor
    // Keep the standard world reader at its own call site. Mixing in filtered
    // predicates here prevents V8 from inlining it along long sight lines.
    if (solidVoxel ? solidVoxel(x, y, z) : solidAt(x, y, z)) {
      const shape = shapeAt ? shapeAt(x, y, z) : null;
      if (!shape) return ground !== null && ground.t < t - 1e-6 ? ground : { x, y, z, nx, ny, nz, t };
      const fine = raycastShape(shape, ox - x, oy - y, oz - z, dx, dy, dz, t, nx, ny, nz, maxDist);
      if (fine) {
        if (ground !== null && ground.t < fine.t - 1e-6) return ground;
        return { x, y, z, nx: fine.nx, ny: fine.ny, nz: fine.nz, t: fine.t, sub: fine.sub, mat: fine.mat, exit: fine.exit };
      }
    }

    if (tMaxX <= tMaxY && tMaxX <= tMaxZ) {
      if (ground !== null) return ground;
      x += stepX; t = tMaxX; tMaxX += tDeltaX; nx = -stepX; ny = 0; nz = 0;
      if ((x < -2048 && dx < 0) || x > 4096) return null;
      column = field !== null;
    } else if (tMaxY <= tMaxZ) {
      y += stepY; t = tMaxY; tMaxY += tDeltaY; nx = 0; ny = -stepY; nz = 0;
      if (y > 512 && dy > 0) return ground;
    } else {
      if (ground !== null) return ground;
      z += stepZ; t = tMaxZ; tMaxZ += tDeltaZ; nx = 0; ny = 0; nz = -stepZ;
      if ((z < -2048 && dz < 0) || z > 4096) return null;
      column = field !== null;
    }
  }
  return null;
}

// The smooth-ground contact within one column's stretch of the ray, or null. A
// predicate that does not count the column's top voxel (a pierced cell, a ray
// for shaped cells only) does not count its ground either.
function groundContact(field, solidAt, x, z, ox, oy, oz, dx, dy, dz, t0, leave, maxDist, nx, nz) {
  if (t0 > maxDist) return null;
  const end = Math.min(leave, maxDist, t0 + 1024); // a vertical ray never leaves its column
  const hit = field.hitColumn(x, z, ox, oy, oz, dx, dy, dz, t0, end, nx, nz);
  if (hit === null || !solidAt(x, hit.y, z)) return null;
  hit.exit = field.exitDistance(hit, ox, oy, oz, dx, dy, dz, leave);
  return hit;
}
