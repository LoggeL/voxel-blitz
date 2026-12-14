// The fixed world still owns spawn floors, roads, scripted geometry and
// supports. These exclusions only select the form of a partial hit. The
// existing whole-block replacement, destruction and mode rules are unchanged.
import {
  AIR, BARRICADE, BEDROCK, FLUID_BLOCKS, GROUND, MOLTEN, SLIDE_BLUE, SLIDE_YELLOW, isSolidBlock,
} from '../../shared/world/blocks.js';
import { battlefieldDamageProtection } from '../../shared/world/shape-pass.js';
import { bastionDefenderSolid } from '../../shared/world/bastion-layouts.js';
import { trapWallCell } from '../../shared/world/traps.js';

const fixed = new WeakMap();
const faces = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
// Map-frame shape codes have a 16-bit table. Fresh dents and rubble share
// a smaller budget so the table fits even if every shape is unique.
// At the cap existing cuts can deepen and whole-cell damage still works.
export const MAX_CHIPPED_CELLS = 65536;

function arenaProtection(meta) {
  const battlefield = battlefieldDamageProtection(meta.id);
  if (battlefield) return battlefield;
  const { sx, sz } = meta.dimensions;
  const key = (x, y, z) => (y * sz + z) * sx + x;
  const pinned = new Set();
  const stand = ({ x, y, z }) => {
    for (let iz = Math.floor(z - .5); iz <= Math.floor(z + .5); iz++) {
      for (let ix = Math.floor(x - .5); ix <= Math.floor(x + .5); ix++) {
        pinned.add(key(ix, Math.floor(y) - 1, iz));
      }
    }
  };
  for (const pool of Object.values(meta.spawns ?? {})) {
    for (const spawns of Array.isArray(pool) ? [pool] : Object.values(pool)) spawns.forEach(stand);
  }
  for (const post of meta.dummyPosts ?? []) stand(post);
  for (const portal of meta.portals ?? []) stand(portal);
  for (const site of meta.sites ?? []) {
    for (let z = site.minZ; z <= site.maxZ; z++) {
      for (let x = site.minX; x <= site.maxX; x++) pinned.add(key(x, Math.floor(site.y) - 1, z));
    }
  }
  // The button is authored as an empty standing cell facing a two-cell wall.
  for (const trap of meta.traps ?? []) {
    const b = trap.button, wall = trapWallCell(trap);
    pinned.add(key(b.x, b.y - 1, b.z));
    pinned.add(key(wall.x, wall.y, wall.z));
    pinned.add(key(wall.x, wall.y + 1, wall.z));
  }
  const regions = (meta.traps ?? []).map(t => t.effect.region).filter(Boolean);
  return (x, y, z) => {
    if (pinned.has(key(x, y, z))) return true;
    // Both Bastion layouts build and route on the fixed GROUND plane.
    if (meta.bastion && (y === GROUND || bastionDefenderSolid(meta.bastion, x, y, z))) return true;
    for (const r of regions) {
      if (x >= r.minX && x <= r.maxX && y >= r.minY && y <= r.maxY && z >= r.minZ && z <= r.maxZ) return true;
    }
    for (const l of meta.ladders ?? []) {
      if (x >= Math.floor(l.minX) && x <= l.maxX && z >= Math.floor(l.minZ) && z <= l.maxZ
        && y >= Math.floor(l.minY) - 1 && y <= l.maxY) return true;
      const s = l.support;
      if (s && x === s.x && z === s.z && y >= s.y0 - 1 && y <= s.y1 + 1) return true;
    }
    return false;
  };
}

// Shallow blast craters on smooth ground (1..4 m below template top, open sky)
// are visually capped by GroundSurface.emitCraterCell at y + 1.02. Keeping that
// floor voxel whole keeps infantry feet and hitscan flush with the drawn bowl,
// while walls under intact rims, deeper craters (>4 m) and non-smooth rock chip.
function isSmoothCraterFloor(world, field, x, y, z) {
  const h0 = field.topAt(x, z);
  if (h0 < 0 || y >= h0 || y < h0 - 4) return false;
  if (world.getBlock(x, h0, z) !== AIR || isSolidBlock(world.getBlock(x, h0 + 1, z))) return false;
  for (let yy = h0 - 1; yy > y; yy--) {
    const id = world.getBlock(x, yy, z);
    if (id !== AIR && (isSolidBlock(id) || FLUID_BLOCKS.has(id))) return false;
  }
  return true;
}

/** Whether a surviving cell may receive a new partial cut this frame. */
export function canChipCell(engine, x, y, z, type) {
  const { world } = engine;
  const meta = world.meta;
  if (!meta?.voxelShapes?.preserveCellBalance) return true;
  if (y <= 0 || !isSolidBlock(type) || type === BEDROCK || type === BARRICADE || type === MOLTEN
    || type === SLIDE_BLUE || type === SLIDE_YELLOW) return false;
  if (world.shapeCount >= MAX_CHIPPED_CELLS && !world.shapeAt(x, y, z)) return false;
  let protectedAt = fixed.get(meta);
  if (!protectedAt) fixed.set(meta, protectedAt = arenaProtection(meta));
  const field = world.groundField?.();
  if (protectedAt(x, y, z) || (field && (field.topAt(x, z) === y || isSmoothCraterFloor(world, field, x, y, z)))) return false;
  for (const [dx, dy, dz] of faces) {
    if (FLUID_BLOCKS.has(world.getBlock(x + dx, y + dy, z + dz))) return false;
  }
  // Attached objects have whole-cell supports. Keep them attached until the
  // normal block-destruction path retires the support.
  const active = engine.projectiles?.active;
  if (active?.size) for (const { mount } of active.values()) {
    if (mount && x === mount[0] && y === mount[1] && z === mount[2]) return false;
  }
  return true;
}
