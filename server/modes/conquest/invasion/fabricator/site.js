// Where a fabricator can stand: walkable ground behind an enemy entry of the front line, found by a flood from
// the post (a slice per tick) and a search outward from the preferred spot (a few spots per tick).
import { FLUID_BLOCKS, MC_LEAVES, LEAVES, PINE_LEAVES, STRUCTURE_GROUND, AIR, isSolidBlock } from '../../../../../shared/world/blocks.js';
import { findFloor } from '../units/nav.js';

export const FOLIAGE = new Set([LEAVES, PINE_LEAVES, MC_LEAVES]);
export const solid = id => id !== AIR && isSolidBlock(id);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function segmentDistance(x, z, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz;
  const t = len2 > 0 ? clamp(((x - ax) * dx + (z - az) * dz) / len2, 0, 1) : 0;
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}

function laneDistance(layout, x, z) {
  let best = Infinity;
  for (const line of layout.lines) {
    for (const lane of line.lanes ?? []) {
      const p = lane.points ?? [];
      for (let i = 1; i < p.length; i++) best = Math.min(best, segmentDistance(x, z, p[i - 1][0], p[i - 1][1], p[i][0], p[i][1]));
    }
  }
  return best;
}

/** `list()` returns every fabricator of the match (`{ cx, cz, alive }`); RULES is OUTPOST_RULES. */
export function createSites(policy, RULES, list) {
  const engine = policy.engine;
  const dims = () => engine.world.dimensions ?? { sx: 1024, sy: 96, sz: 320 };
  const block = (x, y, z) => engine.world.getBlock(x, y, z);
  const owned = (x, y, z) => !!policy.structures?.atCell?.(x, y, z);
  const solidAt = (x, y, z) => solid(block(x, y, z));

  /** Top solid voxel of column (x, z) from `from` down, foliage not counted, or -1. */
  function topOf(x, z, from) {
    for (let y = Math.min(from, dims().sy - 1); y >= 0; y--) {
      const id = block(x, y, z);
      if (FLUID_BLOCKS.has(id)) return -1;
      if (solid(id) && !FOLIAGE.has(id)) return y;
    }
    return -1;
  }

  /** Walkable ground around a line's post, grown a slice per tick: `reach` holds feet levels, -1 = not reached. */
  function startFlood(line) {
    const size = dims(), post = line.def.post;
    let x0 = post.x - 20, x1 = post.x + 40;
    for (const s of line.def.spawns ?? []) { x0 = Math.min(x0, s.x - 80); x1 = Math.max(x1, s.x + (s.w ?? 20) + RULES.behind + 70); }
    x0 = Math.max(0, Math.floor(x0)); x1 = Math.min(size.sx - 1, Math.ceil(x1));
    const w = x1 - x0 + 1, reach = new Int16Array(w * size.sz).fill(-1);
    const px = Math.floor(post.x), pz = Math.floor(post.z);
    let py = findFloor(solidAt, px, pz, Math.floor(post.y), 4, 6, 2);
    const queue = [];
    if (py >= 0) { reach[pz * w + (px - x0)] = py; queue.push(px, pz); }
    return { x0, x1, w, sz: size.sz, reach, queue, head: 0 };
  }

  function stepFlood(f) {
    let left = RULES.floodPerTick;
    while (f.head < f.queue.length && left-- > 0) {
      const x = f.queue[f.head++], z = f.queue[f.head++], y = f.reach[z * f.w + (x - f.x0)];
      for (let k = 0; k < 4; k++) {
        const nx = x + (k === 0) - (k === 1), nz = z + (k === 2) - (k === 3);
        if (nx < f.x0 || nx > f.x1 || nz < 0 || nz >= f.sz || f.reach[nz * f.w + (nx - f.x0)] >= 0) continue;
        const ny = findFloor(solidAt, nx, nz, y, 1, 3, 2);
        if (ny < 0) continue;
        f.reach[nz * f.w + (nx - f.x0)] = ny;
        f.queue.push(nx, nz);
      }
    }
    return f.head >= f.queue.length;
  }

  /** Feet level of reached ground beside a footprint at (cx, cz), or -1. */
  function approachLevel(f, cx, cz) {
    const r = RULES.half + 2;
    for (const [dx, dz] of [[-r, 0], [0, -r], [0, r], [r, 0], [-r, -r], [-r, r]]) {
      const x = cx + dx, z = cz + dz;
      if (x < f.x0 || x > f.x1 || z < 0 || z >= f.sz) continue;
      const y = f.reach[z * f.w + (x - f.x0)];
      if (y >= 0) return y;
    }
    return -1;
  }

  function allowed(line, cx, cz, loose) {
    const layout = policy.layout, size = dims(), h = RULES.half;
    if (cx < h + 4 || cz < h + 4 || cx > size.sx - h - 5 || cz > size.sz - h - 5) return false;
    // Inside the combat area, or the players could not get to it.
    const area = policy.mapMeta?.conquest?.combatArea;
    if (area && (cx - h < area.minX + 2 || cx + h + 1 > area.maxX - 2 || cz - h < area.minZ + 2 || cz + h + 1 > area.maxZ - 2)) return false;
    const post = line.def.post;
    // East of the post and far out on the Choir's side: never near the flag.
    if (cx < post.x + 20 || Math.hypot(cx + 0.5 - post.x, cz + 0.5 - post.z) < RULES.postClear) return false;
    const back = layout.bossEntry;
    if (back && cx > back.x - h - 8 && cx < back.x + back.w + h + 8 && cz > back.z - h - 8 && cz < back.z + back.d + h + 8) return false;
    if (laneDistance(layout, cx + 0.5, cz + 0.5) < (loose ? 7 : h + 6.5)) return false;
    for (const other of layout.lines) {
      // Never on a command post: the ring must stay free to retake it.
      if (Math.hypot(cx - other.post.x, cz - other.post.z) < RULES.postRing) return false;
      const b = other.buildZone;
      if (b && other.n === line.n && cx > b.x0 - h - 2 && cx < b.x1 + h + 2 && cz > b.z0 - h - 2 && cz < b.z1 + h + 2) return false;
      for (const s of other.spawns ?? []) {
        if (cx > s.x - h - 2 && cx < s.x + (s.w ?? 20) + h + 2 && cz > s.z - h - 2 && cz < s.z + (s.d ?? 20) + h + 2) return false;
      }
      for (const p of other.deploy ?? []) if (Math.hypot(cx - p.x, cz - p.z) < 18) return false;
      for (const p of other.vehiclePads ?? []) if (Math.hypot(cx - p.x, cz - p.z) < h + 8) return false;
    }
    for (const rec of list()) if (Math.hypot(cx - rec.cx, cz - rec.cz) < (rec.alive ? 18 : 11)) return false;
    for (const p of engine.entities.values()) if (p.state === 'alive' && Math.hypot(cx - p.x, cz - p.z) < h + 6) return false;
    for (const u of policy.units?.units.values() ?? []) if (Math.hypot(cx - u.x, cz - u.z) < h + 2 + u.def.radius) return false;
    for (const v of engine.vehicles?.vehicles?.values?.() ?? []) if (v.hp > 0 && Math.hypot(cx - v.x, cz - v.z) < h + 6) return false;
    return true;
  }

  /** Feet level a fabricator at (cx, cz) would stand at, or -1 when the ground does not take one. */
  function footingAt(cx, cz, ref, loose) {
    const h = RULES.half, tops = [];
    let built = 0;
    for (let z = cz - h; z <= cz + h; z++) {
      for (let x = cx - h; x <= cx + h; x++) {
        const top = topOf(x, z, ref + RULES.height + 8);
        if (top < 2 || owned(x, top, z)) return -1;
        if (!STRUCTURE_GROUND.has(block(x, top, z)) && ++built > (loose ? 12 : 3)) return -1;
        tops.push(top);
      }
    }
    tops.sort((a, b) => a - b);
    const lo = tops[tops.length >> 3], hi = tops[tops.length - 1 - (tops.length >> 3)];
    if (hi - lo > (loose ? 4 : 2)) return -1;
    const y0 = tops[tops.length >> 1] + 1;
    return Math.abs(y0 - ref) <= 3 && y0 + RULES.height < dims().sy ? y0 : -1;
  }

  /** Looks for a place a few hundred columns per step; returns it, or null. */
  function* findSite(line, rect, f) {
    let read = 0;
    const w = rect.w ?? 20, d = rect.d ?? 20, post = line.def.post;
    // Preferred: past the entry, seen from the post, so a push appears between the defenders and the forge.
    const ex = rect.x + w / 2 - post.x, ez = rect.z + d / 2 - post.z, far = Math.hypot(ex, ez) || 1, ux = ex / far, uz = ez / far;
    const px = Math.round(post.x + ux * (far + RULES.behind)), pz = Math.round(post.z + uz * (far + RULES.behind));
    // Around that spot first, no deeper than `behindMax` past the entry; then (a river, a town in the way) further out.
    for (const span of [48, 100]) {
      const spots = [];
      for (let dx = -span; dx <= span; dx += 3) {
        for (let dz = -span; dz <= span; dz += 3) spots.push([px + dx, pz + dz, Math.hypot(dx, dz * 1.25)]);
      }
      spots.sort((a, b) => a[2] - b[2]);
      yield;
      // Strict ground, then looser ground, then (ground that takes nothing behind the entry) beside it.
      for (const [loose, depth] of [[false, RULES.behindMin], [true, RULES.behindMin], [true, 0]]) {
        for (const [cx, cz] of spots) {
          const t = (cx + 0.5 - post.x) * ux + (cz + 0.5 - post.z) * uz;
          if (t < far + depth || (span === 48 && t > far + RULES.behindMax)) continue;
          const ref = approachLevel(f, cx, cz);
          if (ref < 0) continue;
          if (++read % RULES.spotsPerTick === 0) yield;
          if (!allowed(line, cx, cz, loose)) continue;
          const y0 = footingAt(cx, cz, ref, loose);
          if (y0 >= 0) return { cx, y0, cz };
        }
      }
    }
    return null;
  }

  return { topOf, startFlood, stepFlood, findSite };
}
