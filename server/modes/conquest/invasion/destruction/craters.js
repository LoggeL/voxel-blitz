// Craters of heavy blasts: a bowl in the ground, scorched earth, walls chewed around it and loose rubble
// blown clear. One crater is a job; destruction.js spreads the jobs over ticks.
import { AIR, BEDROCK, COBBLE_WALL, CONCRETE, FLUID_BLOCKS, METAL, MOLTEN, SCORCHED_EARTH, STONE } from '../../../../../shared/world/blocks.js';
import { DIGGABLE, FOLIAGE, SOIL, TRUNK, clamp, colKey, isBuilding, isGround, round1, solid } from './materials.js';

export const CRATER_RULES = Object.freeze({
  minBlast: 3.5, maxRadius: 7, maxDepth: 3, perSecond: 4, burst: 10, perMatch: 1500,
  perTick: 1, queue: 48, mergeMs: 2500, postClear: 5,
  /** Masonry knocked out of walls per blast, by crater depth. */
  masonry: Object.freeze([0, 14, 32, 60]),
  /** A cannon or mortar shell of the Choir opens a wall a body fits through, whatever its crater. */
  shell: 34,
  /** Loose rubble any explosion from `minBlast` up throws clear: share of its radius, cells per blast. */
  rubble: Object.freeze({ minBlast: 2.4, reach: 0.7, cells: 48 }),
});
/** Choir ordnance made for walls. */
const WALL_BREAKER = /^choir_(shell|mortar)$/;

/** Crater of a blast with damage radius `radius`: { radius, depth }, or null for a light one. */
export function craterFor(radius) {
  const rules = CRATER_RULES;
  if (!(radius >= rules.minBlast)) return null;
  return {
    radius: clamp((radius - 2) * 0.55, 1.5, rules.maxRadius),
    depth: radius >= 10 ? 3 : radius >= 7.5 ? 2 : 1,
  };
}

export function createCraters(site) {
  const { policy, engine, block, templateBlock, owned, edit, fx } = site;
  const rules = CRATER_RULES;
  let jobs = [], recent = [], tokens = rules.burst;
  /** Column -> terrain top before the first crater touched it: depth is measured from there. */
  let original = new Map();

  function nearPost(x, z) {
    for (const line of policy.lines?.lines ?? []) {
      const post = line.def?.post;
      if (post && (x - post.x) ** 2 + (z - post.z) ** 2 < rules.postClear ** 2) return true;
    }
    return false;
  }

  /** `by`: who set it off, credited with whatever loses its footing. `merge: false` skips the rate limit. */
  function queue(x, y, z, radius, depth, { at = engine.now, merge = true, by = null, key = '' } = {}) {
    if (site.stats.craters + jobs.length >= rules.perMatch || jobs.length >= rules.queue) return false;
    if (merge) {
      recent = recent.filter(r => at - r.at < rules.mergeMs);
      if (recent.some(r => r.radius >= radius * 0.85 && (r.x - x) ** 2 + (r.z - z) ** 2 < (radius * 0.6) ** 2)) return false;
      if (tokens < 1) return false;
      tokens--;
      recent.push({ x, z, at, radius });
    }
    jobs.push({ x, y, z, radius, depth, at, by, key });
    return true;
  }

  /** Top terrain voxel of column (x, z) near `ref`, or null when the column is covered or not terrain. */
  function terrainTop(x, z, ref) {
    for (let y = ref + 4; y >= Math.max(1, ref - 5); y--) {
      const id = block(x, y, z);
      if (!solid(id) || FOLIAGE.has(id)) continue;
      return isGround(id) && !owned(x, y, z) ? y : null;
    }
    return null;
  }

  /** Shellfire chews walls: heavier blasts take harder materials and more of them. */
  function chew(job) {
    const breaker = WALL_BREAKER.test(job.key);
    const r = Math.min(5, job.radius + 0.9), cx = job.x, cy = job.y + 0.6, cz = job.z;
    let left = Math.max(rules.masonry[job.depth] ?? 0, breaker ? rules.shell : 0);
    for (let y = Math.max(1, Math.floor(cy - r)); y <= Math.floor(cy + r) && left > 0; y++) {
      for (let z = Math.floor(cz - r); z <= Math.floor(cz + r) && left > 0; z++) {
        for (let x = Math.floor(cx - r); x <= Math.floor(cx + r) && left > 0; x++) {
          const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy, z + 0.5 - cz);
          if (d > r) continue;
          const id = block(x, y, z);
          if (!isBuilding(id) || TRUNK.has(id) || owned(x, y, z) || !isBuilding(templateBlock(x, y, z))) continue;
          if ((id === METAL || id === CONCRETE) && job.depth < 3) continue;
          if (id === COBBLE_WALL && job.depth < 2 && !breaker) continue;
          if (site.rand() > 1 - (breaker ? 0.45 : 0.75) * d / r) continue;
          edit(x, y, z, AIR);
          left--;
        }
      }
    }
  }

  /** Throw loose rubble clear around (x, y, z). Returns the cells removed. */
  function sweep(x, y, z, radius) {
    const r = Math.min(5, radius * rules.rubble.reach);
    let left = rules.rubble.cells;
    for (let by = Math.max(1, Math.floor(y - r)); by <= Math.floor(y + r) && left > 0; by++) {
      for (let bz = Math.floor(z - r); bz <= Math.floor(z + r) && left > 0; bz++) {
        for (let bx = Math.floor(x - r); bx <= Math.floor(x + r) && left > 0; bx++) {
          if ((bx + 0.5 - x) ** 2 + (by + 0.5 - y) ** 2 + (bz + 0.5 - z) ** 2 > r * r || !site.debris.loose(bx, by, bz)) continue;
          if (edit(bx, by, bz, AIR)) left--;
        }
      }
    }
    return rules.rubble.cells - left;
  }

  function dig(job) {
    chew(job);
    const cx = Math.floor(job.x), cz = Math.floor(job.z);
    // The blast has to be at the ground: the first solid cell below it is terrain.
    let ground = null;
    for (let y = Math.floor(job.y) + 1, end = Math.max(1, Math.floor(job.y) - Math.ceil(job.radius) - 2); y >= end; y--) {
      const id = block(cx, y, cz);
      if (!solid(id) || FOLIAGE.has(id) || (TRUNK.has(id) && y > Math.floor(job.y) - 2)) continue;
      if (isGround(id)) ground = y;
      break;
    }
    if (ground === null) return false;
    const R = job.radius, reach = Math.ceil(R + 2.6), tops = [];
    let lo = Infinity, hi = -Infinity;
    for (let z = cz - reach; z <= cz + reach; z++) {
      for (let x = cx - reach; x <= cx + reach; x++) {
        const d = Math.hypot(x + 0.5 - job.x, z + 0.5 - job.z);
        if (d > R + 2.6) continue;
        const top = terrainTop(x, z, ground);
        if (top === null) continue;
        tops.push({ x, z, d, top });
        if (d <= R) {
          const base = original.get(colKey(x, z)) ?? top;
          lo = Math.min(lo, base); hi = Math.max(hi, base);
        }
      }
    }
    if (!tops.length) return false;
    // Only near-level ground is dug: a bowl on a slope leaves steps nobody can climb.
    const level = hi - lo <= 1;
    for (const c of tops) {
      let top = c.top;
      const inner = R - c.d - 0.5;
      // Ground under a standing wall is not dug away: units would walk beneath it.
      if (level && inner >= 0 && !nearPost(c.x + 0.5, c.z + 0.5) && !policy.structures?.blockingAt?.(c.x + 0.5, c.z + 0.5)) {
        const depth = Math.min(job.depth, 1 + Math.floor(inner / 1.6));
        const key = colKey(c.x, c.z);
        if (!original.has(key)) original.set(key, top);
        const floor = Math.max(2, original.get(key) - depth);
        while (top > floor) {
          const id = block(c.x, top, c.z);
          if (!DIGGABLE.has(id) && !(id === STONE && job.depth >= 2)) break;
          const below = block(c.x, top - 1, c.z);
          if (!isGround(below) || below === BEDROCK || below === MOLTEN || owned(c.x, top - 1, c.z)) break;
          if (FLUID_BLOCKS.has(block(c.x + 1, top, c.z)) || FLUID_BLOCKS.has(block(c.x - 1, top, c.z))
            || FLUID_BLOCKS.has(block(c.x, top, c.z + 1)) || FLUID_BLOCKS.has(block(c.x, top, c.z - 1))) break;
          edit(c.x, top, c.z, AIR);
          top--;
        }
      }
      // Scorch: solid in the bowl, ragged towards the rim.
      const id = block(c.x, top, c.z);
      if (SOIL.has(id) && (c.d <= R + 0.4 || site.rand() < 0.75 - (c.d - R) * 0.28)) edit(c.x, top, c.z, SCORCHED_EARTH);
      // The blast strips the leaves around it.
      if (c.d <= R + 1.6) {
        for (let y = top + 1; y <= top + 7; y++) if (FOLIAGE.has(block(c.x, y, c.z)) && site.rand() < 0.7) edit(c.x, y, c.z, AIR);
      }
    }
    site.stats.craters++;
    fx(['crater', round1(job.x), ground + 1, round1(job.z), round1(R)]);
    return true;
  }

  return {
    queue, sweep,
    reset() { jobs = []; recent = []; original = new Map(); tokens = rules.burst; },
    tick(now, dt) {
      tokens = Math.min(rules.burst, tokens + dt * rules.perSecond);
      if (!jobs.length) return;
      let done = 0, keep = 0;
      for (const job of jobs) {
        if (job.at <= now && done < rules.perTick && site.budget > 0) { site.as(job.by, () => dig(job)); done++; }
        else jobs[keep++] = job;
      }
      jobs.length = keep;
    },
  };
}
