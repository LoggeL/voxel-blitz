// What a MASON does to the map: it lays blown bridge decks again, and it fills
// craters and clears debris on the ground lanes so the big machines get through.
// Jobs are lists of voxel edits read off the world as it is now; a mason works
// them off a few cells at a time. Player-built cells are never touched and
// nothing is filled into a soldier, a unit or a hull.
import { LONGWATCH_BRIDGES } from '../../../../shared/world/longwatch/plan.js';
import { AIR, BEDROCK, CONCRETE, GRAVEL, MC_COBBLE } from '../../../../shared/world/blocks.js';
import { FLUID_BLOCKS } from '../../../../shared/worlddata.js';

export const MASONRY = Object.freeze({
  /** Voxel edits of all masons together, per server tick. */
  editsPerTick: 24,
  /** Cells one mason lays or clears a second, and how far from it they may be. */
  bridgeRate: 55, laneRate: 26, reach: 7.5,
  /** A bridge is a mason's business from this far east of it, and this far to either side. */
  bridge: Object.freeze({ east: 75, west: 4, side: 45, strip: 4, headroom: 3 }),
  /** Lane survey: how far off a lane a mason looks for it, how far ahead, the corridor's half width. */
  lane: Object.freeze({ off: 8, ahead: 18, half: 2, dip: 10, heap: 8, depth: 8, height: 5, cells: 260, least: 3 }),
});

const M = MASONRY;
const clearable = id => id !== AIR && id !== BEDROCK && !FLUID_BLOCKS.has(id);

/** Point and direction `s` metres along the polyline `points`, or null past its end. */
function along(points, s) {
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], [bx, bz] = points[i], len = Math.hypot(bx - ax, bz - az);
    if (s <= len && len > 1e-6) return { x: ax + (bx - ax) * s / len, z: az + (bz - az) * s / len, dx: (bx - ax) / len, dz: (bz - az) / len };
    s -= len;
  }
  return null;
}

/** The closest spot of `points` to (x, z): `{ s, d }`, arc length and distance. */
function project(points, x, z) {
  let best = { s: 0, d: Infinity }, run = 0;
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], [bx, bz] = points[i], dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz;
    const t = len2 > 1e-9 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len2)) : 0;
    const d = Math.hypot(ax + dx * t - x, az + dz * t - z), len = Math.sqrt(len2);
    if (d < best.d) best = { s: run + t * len, d };
    run += len;
  }
  return best;
}

export function createMasonry(policy) {
  const engine = () => policy.engine;
  const block = (x, y, z) => engine().world.getBlock(x, y, z);
  const solid = (x, y, z) => engine().solidAt(x, y, z);
  const owned = (x, y, z) => !!policy.structures.atCell(x, y, z);
  let tickAt = -1, left = 0;
  const stats = { edits: 0 };

  function write(x, y, z, id) {
    const world = engine().world, put = () => world.setBlock(x, y, z, id), sim = engine().structure;
    // New cells over a gap have nothing under them yet: they are pinned like the map's own.
    if ((typeof sim?.authored === 'function' ? sim.authored(put) : put()) === false) return false;
    engine().pushBlockDelta(x, y, z, id);
    stats.edits++;
    return true;
  }

  /** The broken bridge `u` should see to: missing deck cells east to west, the middle strip first. Or null. */
  function bridgeJob(u) {
    if (policy.mapMeta?.id !== 'longwatch') return null;
    const B = M.bridge;
    let best = null, bestSide = Infinity;
    for (const b of LONGWATCH_BRIDGES) {
      if (u.x < b.x0 - B.west || u.x > b.x1 + B.east) continue;
      const side = Math.max(0, b.z0 - u.z, u.z - b.z1 - 1);
      if (side > B.side || side >= bestSide) continue;
      const zc = (b.z0 + b.z1 + 1) / 2, cells = [];
      for (let x = b.x1; x >= b.x0; x--) {
        for (let z = b.z0; z <= b.z1; z++) {
          const rank = Math.abs(z + 0.5 - zc) <= B.strip ? 0 : 1;
          if (!solid(x, b.deckY, z)) {
            if (owned(x, b.deckY, z)) continue;
            if (!solid(x, b.deckY - 1, z) && !owned(x, b.deckY - 1, z)) cells.push({ x, y: b.deckY - 1, z, id: CONCRETE, rank });
            cells.push({ x, y: b.deckY, z, id: MC_COBBLE, rank });
          }
          // Wreckage lying on the middle of the deck goes, the parapets stay.
          if (rank === 0) for (let y = b.deckY + B.headroom; y > b.deckY; y--) {
            if (clearable(block(x, y, z)) && solid(x, y, z) && !owned(x, y, z)) cells.push({ x, y, z, id: AIR, rank });
          }
        }
      }
      if (!cells.length) continue;
      cells.sort((a, c) => a.rank - c.rank);
      best = { kind: 'bridge', id: b.id, cells, i: 0, open: false, approach: { x: b.x1 + 3.5, z: zc } };
      bestSide = side;
    }
    return best;
  }

  /** Feet level of column (x, z): the highest standing spot between `ref - depth` and `ref + height`. */
  function floorOf(x, z, ref) {
    const L = M.lane, top = ref + L.height + 1;
    for (let y = top; y >= ref - L.depth - 4 && y > 0; y--) if (solid(x, y - 1, z)) return y;
    return null;
  }

  /** Craters and heaps across the lane ahead of `u` that a heavy machine cannot get over. Or null. */
  function laneJob(u) {
    const L = M.lane;
    let lane = null, at = null;
    for (const line of policy.layout?.lines ?? []) {
      for (const candidate of line.lanes ?? []) {
        if (!(candidate.points?.length > 1)) continue;
        const p = project(candidate.points, u.x, u.z);
        if (p.d <= L.off && (!at || p.d < at.d)) { lane = candidate.points; at = p; }
      }
    }
    if (!lane) return null;
    const samples = [];
    let ref = Math.floor(u.y + 0.01);
    for (let k = 0; k <= L.ahead; k++) {
      const p = along(lane, at.s + k);
      if (!p) break;
      const x = Math.floor(p.x), z = Math.floor(p.z), f = floorOf(x, z, ref);
      if (f === null) break;
      samples.push({ ...p, f, wet: FLUID_BLOCKS.has(block(x, f, z)) || FLUID_BLOCKS.has(block(x, f - 1, z)) });
      if (Math.abs(f - ref) <= 1) ref = f;
    }
    if (samples.length < 2) return null;
    // The grade a heavy could drive: the lane's own floor where it is sound, a ramp across what is not.
    const grade = samples.map(s => s.f);
    let level = samples[0].f;
    for (let k = 1; k < samples.length; k++) {
      const d = samples[k].f - level;
      if (Math.abs(d) <= 1) { level = samples[k].f; continue; }
      const span = d < 0 ? L.dip : L.heap;
      let j = k + 1;
      while (j < samples.length && j <= k + span && (d < 0 ? samples[j].f < level - 1 : samples[j].f > level + 1)) j++;
      const rim = j < samples.length && j <= k + span ? samples[j] : null;
      if (!rim || (d < 0 && samples.slice(k, j).some(s => s.wet))) { level = samples[k].f; continue; }
      for (let t = k; t < j; t++) grade[t] = Math.round(level + (rim.f - level) * (t - k + 1) / (j - k + 1));
      level = rim.f;
      k = j;
    }
    const cells = [], seen = new Set();
    for (let k = 0; k < samples.length && cells.length < L.cells; k++) {
      const s = samples[k], g = grade[k];
      for (let l = -L.half; l <= L.half; l++) {
        const x = Math.floor(s.x - s.dz * l), z = Math.floor(s.z + s.dx * l), key = x + z * 4096;
        if (seen.has(key)) continue;
        seen.add(key);
        const f = floorOf(x, z, g);
        if (f === null || FLUID_BLOCKS.has(block(x, f, z))) continue;
        if (f < g - 1) {
          for (let y = Math.max(f, g - L.depth); y < g; y++) if (!owned(x, y, z)) cells.push({ x, y, z, id: GRAVEL });
        } else {
          // Anything standing more than a step over the grade, and anything low enough to stop a cab.
          const keep = f > g + 1 ? g : f;
          for (let y = keep + 4; y >= keep; y--) if (solid(x, y, z) && clearable(block(x, y, z)) && !owned(x, y, z)) cells.push({ x, y, z, id: AIR });
        }
      }
    }
    if (cells.length < L.least) return null;
    return { kind: 'lane', cells, i: 0, approach: null };
  }

  return {
    stats,
    reset() { tickAt = -1; left = 0; stats.edits = 0; },

    findJob(u) { return bridgeJob(u) ?? laneJob(u); },

    /** The next cell of `job` that still needs doing, or null when the job is finished. */
    next(job) {
      for (; job.i < job.cells.length; job.i++) {
        const c = job.cells[job.i], there = solid(c.x, c.y, c.z);
        if (owned(c.x, c.y, c.z)) continue;
        if (c.id === AIR ? there : !there) return c;
      }
      return null;
    },

    /**
     * Do up to `max` cells of `job` within reach of `u`. Returns how many were done. A cell with a
     * body in it goes to the back of the job and is given up after a few rounds.
     */
    work(u, job, max) {
      const now = engine().now;
      if (now !== tickAt) { tickAt = now; left = M.editsPerTick; }
      let done = 0, tried = 0;
      while (done < max && left > 0 && tried++ < 64) {
        const c = this.next(job);
        if (!c || (c.x + 0.5 - u.x) ** 2 + (c.z + 0.5 - u.z) ** 2 > M.reach ** 2) break;
        job.i++;
        if (c.id !== AIR && policy.structures.bodyIn(c.x, c.y, c.z)) {
          if ((c.waited = (c.waited ?? 0) + 1) <= 6) job.cells.push(c);
          continue;
        }
        if (!write(c.x, c.y, c.z, c.id)) continue;
        done++; left--;
      }
      // The middle of a deck is down: the column can cross while the edges are still being laid.
      if (job.kind === 'bridge' && !job.open && !(this.next(job)?.rank === 0)) {
        job.open = true;
        policy.units.nav.markDirty();
      }
      return done;
    },

    /** A job is worked off: the flow fields read the new ground at once. */
    finished() { policy.units.nav.markDirty(); },

    /** Where `u` could put up a field gun, `{ x, y, z }` or null; and putting it up. */
    site: u => policy.emplacements.forwardSite(u),
    erect(x, y, z) {
      const e = policy.emplacements;
      return e.clear(x, y, z) ? e.place(x, y, z) : null;
    },
  };
}
