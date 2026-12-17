// Choir field guns (VIGIL): a few go up around a command post shortly after it
// fell, and a MASON with nothing to repair puts one down on the approach.
// They are ordinary static units; this module only decides where and how many.
import { FLUID_BLOCKS } from '../../../../shared/worlddata.js';
import { VIGIL } from './units/behaviors/vigil.js';

export const EMPLACEMENTS = Object.freeze({
  /** Field guns standing at once, all sources together; the guards of fabricators (outposts.js) have their own cap. */
  cap: 10,
  /** Around a fallen post. They stand inside its radius, so retaking it means cracking them. */
  perPost: 3,
  /** They go up as the column that took the post moves on (INVASION_RULES.capture.fallbackMs). */
  delayMs: 16500, stepMs: 900, retryMs: 2000, tries: 15,
  ring: Object.freeze([7.5, 9, 10.5]),
  /** Bearings off due west, in the order they are tried. */
  bearings: Object.freeze([0, -0.8, 0.8, -0.4, 0.4, -1.2, 1.2, -1.6, 1.6]),
  spacing: 4.5, soldierClear: 9, vehicleClear: 4.5,
  /** A mason's gun: this far from the front post and from every deploy point the defenders hold. */
  postClear: 56, deployClear: 58,
});

const E = EMPLACEMENTS;
const WEST = Math.PI / 2;

export function createEmplacements(policy) {
  let jobs = [];
  const engine = () => policy.engine;
  const units = () => policy.units;
  const solid = (x, y, z) => engine().solidAt(x, y, z);

  /** Feet level of a standable spot at (x, z) near height `ref`, or null. */
  function floorAt(x, z, ref, up = 5, down = 6) {
    const cx = Math.floor(x), cz = Math.floor(z), base = Math.floor(ref);
    for (let y = base + up; y >= base - down && y > 0; y--) {
      if (!solid(cx, y - 1, cz)) continue;
      if (solid(cx, y, cz) || solid(cx, y + 1, cz) || solid(cx, y + 2, cz)) continue;
      const world = engine().world;
      if (world?.getBlock && (FLUID_BLOCKS.has(world.getBlock(cx, y - 1, cz)) || FLUID_BLOCKS.has(world.getBlock(cx, y, cz)))) return null;
      return y;
    }
    return null;
  }

  /** Can a gun stand with its feet at (x, y, z)? Nothing of the defenders', and nobody, may be in the way. */
  function clear(x, y, z, except = null) {
    const structures = policy.structures;
    for (const [dx, dz] of [[0, 0], [0.9, 0], [-0.9, 0], [0, 0.9], [0, -0.9]]) {
      if (structures.blockingAt(x + dx, z + dz) || structures.atCell(Math.floor(x + dx), y, Math.floor(z + dz))) return false;
    }
    for (const p of engine().entities.values()) {
      if (p.state === 'alive' && (p.x - x) ** 2 + (p.z - z) ** 2 < E.soldierClear ** 2 && Math.abs(p.y - y) < 6) return false;
    }
    for (const v of engine().vehicles?.vehicles?.values?.() ?? []) {
      if (v.hp > 0 && (v.x - x) ** 2 + (v.z - z) ** 2 < E.vehicleClear ** 2) return false;
    }
    for (const u of units().units.values()) {
      if (u === except || u.def.nav === 'air') continue;
      const min = u.def.static ? E.spacing : u.def.radius + 1;
      if ((u.x - x) ** 2 + (u.z - z) ** 2 < min ** 2) return false;
    }
    return true;
  }

  /** Field guns that are not a fabricator's. */
  function fieldGuns() {
    let n = 0;
    for (const u of units().units.values()) if (u.type === 'vigil' && !u.data.guard) n++;
    return n;
  }

  function place(x, y, z) {
    if (fieldGuns() >= E.cap) return null;
    // `force`: the type's own cap would count the fabricators' guards too.
    return units().spawn('vigil', x, y, z, { yaw: WEST, elite: false, force: true });
  }

  function near(x, z, r) {
    let n = 0;
    for (const u of units().units.values()) if (u.type === 'vigil' && (u.x - x) ** 2 + (u.z - z) ** 2 < r * r) n++;
    return n;
  }

  /** One gun on the western half of `post`, or null when no spot is free right now. */
  function aroundPost(post) {
    for (const bearing of E.bearings) {
      for (const r of E.ring) {
        const x = Math.floor(post.x - Math.cos(bearing) * r) + 0.5, z = Math.floor(post.z + Math.sin(bearing) * r) + 0.5;
        const y = floorAt(x, z, post.y);
        if (y === null || !clear(x, y, z)) continue;
        return place(x, y, z);
      }
    }
    return null;
  }

  /**
   * A spot for a mason's field gun next to `u`: ahead of it, well short of the front post and of
   * the defenders' deploy points, with an open field of fire. `{ x, y, z }` or null.
   */
  function forwardSite(u) {
    if (fieldGuns() >= E.cap) return null;
    const lines = policy.lines, goal = lines.objective();
    if (Math.hypot(u.x - goal.x, u.z - goal.z) < E.postClear + 3) return null;
    const gd = Math.hypot(goal.x - u.x, goal.z - u.z), fx = (goal.x - u.x) / gd, fz = (goal.z - u.z) / gd;
    for (const [ahead, side] of [[4, 0], [4, 3], [4, -3], [6, 5], [6, -5], [2.5, 4], [2.5, -4]]) {
      const x = Math.floor(u.x + fx * ahead - fz * side) + 0.5, z = Math.floor(u.z + fz * ahead + fx * side) + 0.5;
      if (Math.hypot(x - goal.x, z - goal.z) < E.postClear) continue;
      if (lines.lines.some(line => line.state !== 'lost' && (line.def.deploy ?? []).some(p => (p.x - x) ** 2 + (p.z - z) ** 2 < E.deployClear ** 2))) continue;
      if (near(x, z, 14)) continue;
      const y = floorAt(x, z, u.y, 2, 4);
      if (y === null || !clear(x, y, z, u)) continue;
      // At least one of three lines toward the objective must run clear for a good stretch.
      const open = [-0.45, 0, 0.45].some(turn => {
        const c = Math.cos(turn), s = Math.sin(turn), dx = fx * c - fz * s, dz = fz * c + fx * s;
        for (let k = 2; k <= 16; k++) if (solid(Math.floor(x + dx * k), y + 2, Math.floor(z + dz * k))) return false;
        return true;
      });
      if (open) return { x, y, z };
    }
    return null;
  }

  return {
    reset() { jobs = []; },
    get count() { return fieldGuns(); },
    get range() { return VIGIL.range; },
    place, clear, floorAt, forwardSite,

    onLineLost(line) {
      jobs = jobs.filter(job => job.line !== line.n);
      const post = line.def.post, left = E.perPost - near(post.x, post.z, (post.radius ?? 12) + 2);
      if (left > 0) jobs.push({ line: line.n, post, left, at: policy.now + E.delayMs, tries: E.tries });
    },

    onLineReclaimed(line) { jobs = jobs.filter(job => job.line !== line.n); },

    tick() {
      if (!jobs.length) return;
      const now = policy.now;
      for (const job of jobs) {
        if (now < job.at) continue;
        if (policy.lines.get(job.line)?.state !== 'lost') { job.left = 0; continue; }
        if (aroundPost(job.post)) { job.left--; job.at = now + E.stepMs; }
        else { job.at = now + E.retryMs; if (--job.tries <= 0) job.left = 0; }
      }
      jobs = jobs.filter(job => job.left > 0);
    },
  };
}
