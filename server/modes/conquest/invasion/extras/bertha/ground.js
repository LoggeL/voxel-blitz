// What a shell of GRAND BERTHA leaves in the ground: the great bowl of the HIGH EXPLOSIVE and the pit of the SHOVEL.
// Read off the world once, sorted from the middle outward, and dug over several ticks.
import { AIR, BEDROCK, DIRT, FLUID_BLOCKS, MOLTEN, SCORCHED_EARTH } from '../../../../../../shared/world/blocks.js';
import { mulberry32 } from '../../../../../../shared/noise.js';
import { DIGGABLE, FOLIAGE, HARD_MASONRY, TRUNK, isGround, solid } from '../../destruction/materials.js';

export const DIG = Object.freeze({
  /** Voxel writes per tick. */
  perTick: 130,
  /** Ground nobody digs: metres around the posts, the deploy points and the vehicle pads. */
  clear: Object.freeze({ post: 9, deploy: 5, pad: 7 }),
  /** The blast knocks down what stands over the bowl: radius, and how close dams and bunkers have to be. */
  air: 9, hard: 4.5, trees: 5,
  /** A pit stays open to walk around: its end needs this much even ground, or it is moved inward, down to `least`. */
  apron: 6, least: 6,
});

export function createGround(policy) {
  const engine = policy.engine;
  let jobs = [], rand = mulberry32(0xbe47a);
  const stats = { edits: 0 };
  const block = (x, y, z) => engine.world.getBlock(x, y, z);
  const owned = (x, y, z) => !!policy.structures.atCell(x, y, z);

  function write(x, y, z, id) {
    if (block(x, y, z) === id || owned(x, y, z)) return false;
    if (engine.world.setBlock(x, y, z, id) === false) return false;
    engine.pushBlockDelta(x, y, z, id);
    stats.edits++;
    return true;
  }

  function kept(x, z) {
    const near = (p, r) => p && (p.x - x) ** 2 + (p.z - z) ** 2 < r * r;
    for (const { def } of policy.lines?.lines ?? []) {
      if (near(def?.post, DIG.clear.post)) return true;
      if (def?.deploy?.some(p => near(p, DIG.clear.deploy)) || def?.vehiclePads?.some(p => near(p, DIG.clear.pad))) return true;
    }
    return false;
  }

  /** Top ground voxel of a column near `ref`, whatever stands on it; null where there is none (water, bridges, bedrock). */
  function topOf(x, z, ref) {
    for (let y = ref + 11; y >= Math.max(2, ref - 11); y--) {
      const id = block(x, y, z);
      if (FLUID_BLOCKS.has(id)) return null;
      if (isGround(id)) return y;
    }
    return null;
  }

  /** The cells of one column from its top down to `floor`, as far as it can be dug, and its new surface. */
  function shaft(out, x, z, top, floor, d) {
    let y = top;
    for (; y > Math.max(2, floor); y--) {
      const id = block(x, y, z), below = block(x, y - 1, z);
      if (!isGround(id) || !isGround(below) || below === BEDROCK || below === MOLTEN || owned(x, y, z) || owned(x, y - 1, z)) break;
      if (FLUID_BLOCKS.has(block(x + 1, y, z)) || FLUID_BLOCKS.has(block(x - 1, y, z))
        || FLUID_BLOCKS.has(block(x, y, z + 1)) || FLUID_BLOCKS.has(block(x, y, z - 1))) break;
      out.push({ x, y, z, id: AIR, d });
    }
    if (DIGGABLE.has(block(x, y, z))) out.push({ x, y, z, id: SCORCHED_EARTH, d: d + 0.4 });
    return y;
  }

  /** What stands over the column up to `high`: walls, trees, loose rubble. */
  function sweep(out, x, z, top, high, d, hard) {
    for (let y = top + 1; y <= high; y++) {
      const id = block(x, y, z);
      if (!solid(id) || (HARD_MASONRY.has(id) && !hard)) continue;
      out.push({ x, y, z, id: AIR, d });
    }
  }

  const ready = (cells, by) => {
    cells.sort((a, b) => a.d - b.d);
    jobs.push({ cells, i: 0, by });
    return cells.length;
  };

  /** The bowl: a slope of at most one step per cell, so whoever falls in walks out again. */
  function bowl(x, y, z, { crater: R, depth }, by) {
    const cells = [], cx = Math.floor(x), cz = Math.floor(z), ref = Math.round(y), reach = Math.ceil(R + DIG.trees);
    for (let dz = -reach; dz <= reach; dz++) for (let dx = -reach; dx <= reach; dx++) {
      const d = Math.hypot(dx, dz), bx = cx + dx, bz = cz + dz;
      if (d > reach) continue;
      const top = topOf(bx, bz, ref);
      if (top === null) continue;
      const dug = d <= R && !kept(bx + 0.5, bz + 0.5) && !policy.structures.blockingAt(bx + 0.5, bz + 0.5);
      if (dug) {
        if (d < DIG.air) sweep(cells, bx, bz, top, top + Math.ceil(Math.sqrt(DIG.air ** 2 - d * d)), d, d < DIG.hard);
        shaft(cells, bx, bz, top, top - Math.round(depth * (1 - (d / R) ** 2) + 0.2), d);
      } else if (d <= R + 2.8 && DIGGABLE.has(block(bx, top, bz)) && rand() < 1 - (d - R) * 0.3) {
        cells.push({ x: bx, y: top, z: bz, id: SCORCHED_EARTH, d });
        // Thrown up earth, one step high and never beside the edge itself: it must not wall the bowl in.
        if (d >= R + 1.2 && d <= R + 2.4 && rand() < 0.62 && !solid(block(bx, top + 1, bz)) && !kept(bx + 0.5, bz + 0.5)
          && !policy.structures.bodyIn(bx, top + 1, bz)) cells.push({ x: bx, y: top + 1, z: bz, id: DIRT, d: d + 1 });
      }
      // Trees within reach are stripped, close ones are gone.
      for (let ty = top + 1; ty <= top + 13; ty++) {
        const id = block(bx, ty, bz);
        if ((FOLIAGE.has(id) && rand() < 0.85) || (TRUNK.has(id) && d <= R + 1)) cells.push({ x: bx, y: ty, z: bz, id: AIR, d: d + 2 });
      }
    }
    return ready(cells, by);
  }

  /** Metres from the middle to a pit's end on side `sign` of its axis, such that there is a way around it. */
  function reachOf(x, z, axis, sign, long, ref) {
    const at = s => topOf(Math.floor(x + axis.x * s * sign), Math.floor(z + axis.z * s * sign), ref);
    for (let end = long; end > DIG.least; end--) {
      let last = at(end), open = last !== null;
      for (let s = end + 1; open && s <= end + DIG.apron; s++) {
        const top = at(s), px = Math.floor(x + axis.x * s * sign), pz = Math.floor(z + axis.z * s * sign);
        open = top !== null && Math.abs(top - last) <= 1 && !solid(block(px, top + 1, pz)) && !solid(block(px, top + 2, pz));
        last = top;
      }
      if (open) return end;
    }
    return DIG.least;
  }

  /**
   * The pit: straight walls, `depth` deep, across the lane along `axis`. Both ends come up as a ramp, so nothing is
   * locked in, and both ends leave a way around. The spoil lies on the home side as a breastwork.
   */
  function pit(x, y, z, { long, wide, depth }, axis, by) {
    const cells = [], ref = Math.round(y);
    const lo = -reachOf(x, z, axis, -1, long, ref), hi = reachOf(x, z, axis, 1, long, ref);
    // Across, toward the home side (west).
    const nx = -axis.z, nz = axis.x, home = nx < 0 ? 1 : -1, span = Math.ceil(long + wide + 4);
    for (let dz = -span; dz <= span; dz++) for (let dx = -span; dx <= span; dx++) {
      const bx = Math.floor(x) + dx, bz = Math.floor(z) + dz, s = dx * axis.x + dz * axis.z, w = (dx * nx + dz * nz) * home;
      if (s < lo || s > hi || w < -wide || w > wide + 2.4 || kept(bx + 0.5, bz + 0.5) || policy.structures.blockingAt(bx + 0.5, bz + 0.5)) continue;
      const top = topOf(bx, bz, ref), end = Math.min(s - lo, hi - s), d = Math.abs(s) * 0.6;
      if (top === null) continue;
      if (w <= wide) {
        sweep(cells, bx, bz, top, top + 6, d, true);
        shaft(cells, bx, bz, top, top - Math.min(depth, Math.floor(end) + 1), d);
      } else if (w > wide + 0.8 && end > 3 && !policy.structures.bodyIn(bx, top + 1, bz)) {
        for (let k = 1; k <= 2; k++) if (!solid(block(bx, top + k, bz)) && (k === 1 || rand() < 0.75)) cells.push({ x: bx, y: top + k, z: bz, id: DIRT, d: d + 4 + k });
      }
    }
    return { cells: ready(cells, by), lo, hi };
  }

  return {
    stats, bowl, pit,
    get busy() { return jobs.length > 0; },
    reset() { jobs = []; rand = mulberry32(0xbe47a); stats.edits = 0; },
    tick() {
      if (!jobs.length) return;
      const job = jobs[0], sim = engine.structure, before = sim?.cause ?? null;
      let left = DIG.perTick;
      // Whatever loses its footing is the doing of whoever fired.
      if (job.by != null) sim?.attribute?.(job.by);
      try {
        for (; job.i < job.cells.length && left > 0; job.i++) {
          const c = job.cells[job.i];
          if (write(c.x, c.y, c.z, c.id)) left--;
        }
      } finally { if (job.by != null) sim?.attribute?.(before); }
      if (job.i < job.cells.length) return;
      jobs.shift();
      policy.units.nav.markDirty();
    },
  };
}
