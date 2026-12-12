/**
 * QV-6 QUARRY. Only the server can take a voxel from the map. All peers can
 * reconstruct the shot from its block id (0 for a pressure ring) and Chaos level.
 * Damage here is before combatDamage and armour. A ring has no head bonus.
 */
import * as B from './world/blocks.js';
import { raycastVoxels } from './raycast.js';

const profiles = Object.freeze({
  air: Object.freeze({ material: 'air', speed: 64, gravity: 0, radius: 0.21, lifetimeMs: 550,
    damage: 44, knockback: 5.5, lift: 1.5, blockDamage: 18, hullDamage: 12, color: 0x58ead9 }),
  glass: Object.freeze({ material: 'glass', speed: 52, gravity: 18, radius: 0.145, lifetimeMs: 1700,
    damage: 94, knockback: 5, lift: 1.6, blockDamage: 65, hullDamage: 35, color: 0xb9edff }),
  wood: Object.freeze({ material: 'wood', speed: 43, gravity: 18, radius: 0.17, lifetimeMs: 1900,
    damage: 86, knockback: 7, lift: 2.2, blockDamage: 120, hullDamage: 50, color: 0xc18a58 }),
  earth: Object.freeze({ material: 'earth', speed: 38, gravity: 18, radius: 0.20, lifetimeMs: 1900,
    damage: 82, knockback: 8, lift: 2.4, blockDamage: 100, hullDamage: 40, color: 0xa57d50 }),
  stone: Object.freeze({ material: 'stone', speed: 35, gravity: 18, radius: 0.18, lifetimeMs: 2100,
    damage: 104, knockback: 9, lift: 2.8, blockDamage: 240, hullDamage: 95, color: 0x99938c }),
  metal: Object.freeze({ material: 'metal', speed: 30, gravity: 18, radius: 0.165, lifetimeMs: 2100,
    damage: 116, knockback: 11, lift: 3, blockDamage: 330, hullDamage: 135, color: 0x81929b }),
});

export const QUARRY_RULES = Object.freeze({
  chargeMs: 400, holdMaxMs: 5000, range: 18, maxRange: 27,
  shoveMultiplier: 1.5, speedMultiplier: 1.25, profiles,
});

/** This checks the material only. The world still owns protection and damage. */
export function canQuarryBlock(block) {
  return Number.isInteger(block) && B.BLOCK_HP[block] > 0 && B.isSolidBlock(block)
    && block !== B.BARRICADE && block !== B.MC_TNT;
}

// Match how each map dresses its solids. The precise id, including painted
// variants, remains on the projectile for the texture and break fragments.
const materials = new Map();
for (const [family, ids] of Object.entries({
  glass: [B.GLASS, B.MC_GLASS, B.ROOFLIGHT],
  metal: [B.METAL, B.RUST, B.BUS_YELLOW, B.TRUCK_RED, B.CORRUGATED_STEEL, B.POOL_PANEL,
    B.BB_CHUM, B.MC_IRON, B.MC_GOLD, B.MC_DIAMOND],
  wood: [B.WOOD, B.PLANK, B.DUST_WOOD, B.DUST_CRATE, B.YELLOW_SIDING, B.TEAL_SIDING,
    B.MC_LOG, B.MC_PLANKS, B.MC_BOOKSHELF, B.MC_CRAFTING, B.MC_CHEST, B.BB_HULL, B.BIRCH_LOG, B.TIMBER],
  earth: [B.GRASS, B.DIRT, B.SAND, B.LEAVES, B.BB_SAND, B.BB_PINE_LEAF, B.BB_PINEAPPLE, B.BB_KELP,
    B.MC_GRASS, B.MC_DIRT, B.MC_LEAVES, B.MC_GRAVEL, B.MC_SAND, B.MC_CLAY, B.MC_WOOL_WHITE,
    B.MC_WOOL_RED, B.MC_CLOUD, B.MC_CACTUS, B.MEADOW, B.DRY_GRASS, B.FIELD_WHEAT, B.MUD,
    B.SCORCHED_EARTH, B.GRAVEL, B.PINE_NEEDLES, B.PINE_LEAVES],
})) for (const id of ids) materials.set(id, family);

export function quarryMaterial(block) {
  return canQuarryBlock(block) ? materials.get(block) ?? 'stone' : 'air';
}

export function quarryRange(chaos = 0) {
  return chaos >= 1 ? QUARRY_RULES.maxRange : QUARRY_RULES.range;
}

// Precompute both cumulative flight variations. The render loop and bots
// query these often, including while a player is only considering a shot.
const upgraded = [2, 3].map(level => Object.fromEntries(Object.entries(profiles).map(([id, profile]) =>
  [id, Object.freeze({ ...profile,
    knockback: profile.knockback * QUARRY_RULES.shoveMultiplier,
    speed: level === 3 && id !== 'air' ? profile.speed * QUARRY_RULES.speedMultiplier : profile.speed,
  })])));

export function quarryProfile(block = 0, chaos = 0) {
  return (chaos >= 3 ? upgraded[1] : chaos >= 2 ? upgraded[0] : profiles)[quarryMaterial(block)];
}

/** Start the sweep at the eye so that even a wall touching the jaws is hit. */
export function quarryLaunch({ x, y, z, dir, block = 0, chaos = 0 }) {
  if (!dir) return null;
  const dx = dir.x ?? dir[0], dy = dir.y ?? dir[1], dz = dir.z ?? dir[2];
  const length = Math.hypot(dx, dy, dz);
  if (!(length > 0) || ![x, y, z, dx, dy, dz, length].every(Number.isFinite)) return null;
  const { speed, gravity, radius, lifetimeMs, material } = quarryProfile(block, chaos);
  const k = speed / length;
  if (!Number.isFinite(k)) return null;
  return { x, y, z, vx: dx * k, vy: dy * k, vz: dz * k, gravity, radius, lifetimeMs,
    block: material === 'air' ? 0 : block, chaos };
}

/** Exact constant-acceleration step in seconds. Callers sweep the travelled segment. */
export function stepQuarry(p, dt) {
  if (!(dt > 0) || !Number.isFinite(dt)) return p;
  p.x += p.vx * dt;
  p.y += (p.vy - 0.5 * p.gravity * dt) * dt;
  p.z += p.vz * dt;
  p.vy -= p.gravity * dt;
  return p;
}

const CONTACT_EPS = 1e-9;
const clampCell = (v, base, size) => Math.max(base, Math.min(v, base + size));

// Conservative advancement against a rounded box. The tangent plane at
// the nearest point gives a safe step, exact on a face and converging
// around an edge or corner. Even a tangent at full speed cannot skip a pane.
function cubeTime(start, dir, t, limit, radius, x, y, z, size) {
  for (let i = 0; i < 24 && t <= limit + CONTACT_EPS; i++) {
    const px = start[0] + dir[0] * t, py = start[1] + dir[1] * t, pz = start[2] + dir[2] * t;
    const dx = px - clampCell(px, x, size), dy = py - clampCell(py, y, size), dz = pz - clampCell(pz, z, size);
    const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (distance <= radius + CONTACT_EPS) return Math.min(t, limit);
    const closing = -(dx * dir[0] + dy * dir[1] + dz * dir[2]);
    if (closing <= 0) break;
    t += distance * (distance - radius) / closing;
  }
  return Infinity;
}

function sweepCells(solidAt, start, dir, from, to, radius) {
  const ax = start[0] + dir[0] * from, ay = start[1] + dir[1] * from, az = start[2] + dir[2] * from;
  const bx = start[0] + dir[0] * to, by = start[1] + dir[1] * to, bz = start[2] + dir[2] * to;
  const r = radius + CONTACT_EPS;
  const x0 = Math.floor(Math.min(ax, bx) - r), x1 = Math.floor(Math.max(ax, bx) + r);
  const y0 = Math.floor(Math.min(ay, by) - r), y1 = Math.floor(Math.max(ay, by) + r);
  const z0 = Math.floor(Math.min(az, bz) - r), z1 = Math.floor(Math.max(az, bz) + r);
  let first = null;
  for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    if (y >= 0 && !solidAt(x, y, z)) continue;
    const shape = y >= 0 && solidAt.shapeAt?.(x, y, z);
    const n = shape?.res ?? 1, size = 1 / n;
    const entry = cubeTime(start, dir, from, to, radius, x, y, z, 1);
    if (entry === Infinity || (first && entry >= first.t)) continue;
    for (let k = 0; k < n * n * n; k++) {
      if (shape && !shape.cells[k]) continue;
      const u = k % n, v = Math.floor(k / n) % n, w = Math.floor(k / (n * n));
      const cx = x + u * size, cy = y + v * size, cz = z + w * size;
      const t = shape ? cubeTime(start, dir, entry, first?.t ?? to, radius, cx, cy, cz, size) : entry;
      if (t === Infinity || (first && t >= first.t)) continue;
      const px = start[0] + dir[0] * t, py = start[1] + dir[1] * t, pz = start[2] + dir[2] * t;
      const point = [clampCell(px, cx, size), clampCell(py, cy, size), clampCell(pz, cz, size)];
      const dx = px - point[0], dy = py - point[1], dz = pz - point[2];
      const distance = Math.hypot(dx, dy, dz) || 1;
      const hit = { x, y, z, t, nx: dx / distance, ny: dy / distance, nz: dz / distance };
      if (shape) { hit.sub = [u, v, w]; hit.mat = shape.cells[k]; }
      first = { hit, t, point };
      if (!t) return first;
    }
  }
  return first;
}

const PROBES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

/**
 * Sweep the entire core against voxels and their fine shapes. `start` and
 * unit `dir` are XYZ arrays, `t` is the travel of the centre in metres and
 * `point` the actual surface contact for chips. No allocation in open air.
 */
export function sweepQuarryWall(solidAt, start, dir, length, radius) {
  if (!solidAt || !(length > 0) || !(radius >= 0)
    || !Number.isFinite(length + radius + start[0] + start[1] + start[2] + dir[0] + dir[1] + dir[2])) return null;
  // Keep the search volume small even for a long client frame.
  let cell = null;
  for (let d = 0; d < length && !cell; d += 2) {
    cell = sweepCells(solidAt, start, dir, d, Math.min(length, d + 2), radius);
  }
  if (!solidAt.groundField?.() || cell?.t === 0) return cell;
  // Smooth ground adds slopes above the solid cells. Probe the leading tip
  // and six extremities with the same triangle walk as the rest of the map.
  length = cell?.t ?? length;
  const dx = dir[0], dy = dir[1], dz = dir[2];
  let x = start[0], y = start[1], z = start[2];
  let hit = raycastVoxels(solidAt, x, y, z, dx, dy, dz, length + radius);
  let t = hit ? Math.max(0, hit.t - radius) : length;
  for (let i = 0; i < PROBES.length && t > 0; i++) {
    const probe = PROBES[i];
    const ox = start[0] + probe[0] * radius, oy = start[1] + probe[1] * radius, oz = start[2] + probe[2] * radius;
    const edge = raycastVoxels(solidAt, ox, oy, oz, dx, dy, dz, t);
    if (!edge || (hit && edge.t >= t)) continue;
    x = ox; y = oy; z = oz;
    hit = edge;
    t = edge.t;
  }
  if (!hit?.ground || (cell && t >= cell.t)) return cell;
  return { hit, t, point: [x + dx * hit.t, y + dy * hit.t, z + dz * hit.t] };
}
