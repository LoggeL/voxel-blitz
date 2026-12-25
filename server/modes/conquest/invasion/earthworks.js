// The soldiers' shovel: `inv:level` fills the crater under the aim back up to the map's own ground and clears the
// wreck heaps and rubble lying on it, so that a wall can stand there again. It is free and works inside the build
// zone of the front line, in both phases. The map's buildings, whatever stands on purpose and every body stay
// untouched: the floor rises around a soldier or machine as a flight of one-block steps, so nobody is buried or
// walled in.
import { AIR, isSolidBlock } from '../../../../shared/world/blocks.js';
import { isEarth } from '../../../../shared/invasion/build.js';

export const EARTHWORKS = Object.freeze({
  /** Metres around the aim that one order covers. */
  radius: 4,
  /** How far below and above the aim it looks. */
  down: 12, up: 14,
  /** Blocks a second per order, between waves and during one; all orders together per tick. */
  rate: Object.freeze({ build: 170, assault: 60 }), editsPerTick: 30,
  /** Least time between two orders of a soldier, and how many of them may be open. */
  gapMs: 300, open: 4,
  /** What is still waiting for somebody to step aside after this long stays as it is. */
  lifeMs: 9000,
});
const E = EARTHWORKS;

export function createEarthworks(policy) {
  const engine = policy.engine;
  let jobs = [], last = new Map();
  const stats = { orders: 0, filled: 0, cleared: 0 };
  const block = (x, y, z) => engine.world.getBlock(x, y, z);
  const pristine = (x, y, z) => (engine.world.templateBlock ? engine.world.templateBlock(x, y, z) : block(x, y, z));
  const owned = (x, y, z) => !!policy.structures.atCell(x, y, z);

  /** Height of the map's own ground in column (x, z) around `y`, or null. */
  function groundOf(x, y, z) {
    for (let at = y + E.up; at >= Math.max(1, y - E.down); at--) if (isEarth(pristine(x, at, z))) return at;
    return null;
  }

  /** Voxel edits that bring the ground around (x, y, z) back: rubble from the top down, then the hole layer by layer. */
  function survey(x, y, z, zone) {
    const clear = [], fill = [], r = E.radius;
    for (let cz = z - r; cz <= z + r; cz++) for (let cx = x - r; cx <= x + r; cx++) {
      if ((cx - x) ** 2 + (cz - z) ** 2 > (r + 0.3) ** 2) continue;
      if (cx < zone.x0 || cx > zone.x1 || cz < zone.z0 || cz > zone.z1) continue;
      const top = groundOf(cx, y, cz);
      if (top === null) continue;
      for (let at = top + E.up; at > top; at--) if (policy.destruction.isRubble(cx, at, cz) && !owned(cx, at, cz)) clear.push([cx, at, cz, AIR]);
      for (let at = Math.max(1, top - E.down); at <= top; at++) {
        const id = pristine(cx, at, cz);
        // Cellars and trenches of the map stay open; what is solid down there is good enough as filling.
        if (block(cx, at, cz) === AIR ? isSolidBlock(id) : at === top && block(cx, at, cz) !== id && policy.destruction.isRubble(cx, at, cz) && !owned(cx, at, cz)) fill.push([cx, at, cz, id]);
      }
    }
    clear.sort((a, b) => b[1] - a[1]);
    fill.sort((a, b) => a[1] - b[1]);
    return [...clear, ...fill];
  }

  /** Everybody a rising floor could bury or wall in. */
  function bodies() {
    const out = [];
    for (const p of engine.entities.values()) if (p.state === 'alive' && !p.vehicleId) out.push([p.x, p.y, p.z, 0]);
    for (const b of policy.roles?.downedBodies?.() ?? []) out.push([b.x, b.y, b.z, 0]);
    for (const u of policy.units.units.values()) if (u.alive && u.def.nav !== 'air') out.push([u.x, u.y, u.z, Math.max(0, u.def.radius - 0.4)]);
    return out;
  }
  /** Would a block at (x, y, z) be more than one step up on the way out for any of them? */
  const encloses = ([x, y, z], all) => all.some(([bx, by, bz, r]) => y < by + E.down
    && y > by - 0.95 + Math.floor(Math.max(0, Math.max(Math.abs(bx - x - 0.5), Math.abs(bz - z - 0.5)) - r) + 0.5));

  function write([x, y, z, id]) {
    if (engine.world.setBlock(x, y, z, id) === false) return false;
    engine.pushBlockDelta(x, y, z, id);
    stats[id === AIR ? 'cleared' : 'filled']++;
    return true;
  }

  return {
    stats,
    get busy() { return jobs.length; },
    reset() {
      jobs = []; last = new Map();
      for (const key of Object.keys(stats)) stats[key] = 0;
    },

    /** Soldier `player` levels the ground around the cell (x, y, z). */
    order(player, { x, y, z }) {
      const zone = policy.lines.frontLine()?.def.buildZone, now = engine.now, by = String(player.id);
      if (!zone || x < zone.x0 || x > zone.x1 || z < zone.z0 || z > zone.z1) return { ok: false, reason: 'zone' };
      if (now - (last.get(by) ?? -Infinity) < E.gapMs || jobs.filter(job => job.by === by).length >= E.open) return { ok: false, reason: 'digging' };
      const cells = survey(x, y, z, zone);
      if (!cells.length) return { ok: false, reason: 'level' };
      last.set(by, now);
      jobs.push({ by, cells, due: 0, until: now + E.lifeMs });
      stats.orders++;
      policy.fx.push(['earth', x + 0.5, y, z + 0.5, E.radius, Math.min(999, cells.length)]);
      return { ok: true, reason: null };
    },

    tick(dt) {
      if (!jobs.length) return;
      const all = bodies(), rate = E.rate[policy.waves.phase === 'assault' ? 'assault' : 'build'];
      let left = E.editsPerTick;
      for (const job of jobs) {
        job.due = Math.min(E.editsPerTick, job.due + rate * dt);
        const waiting = [];
        let i = 0;
        for (; i < job.cells.length && job.due >= 1 && left > 0; i++) {
          const cell = job.cells[i], [x, y, z, id] = cell;
          // Somebody built, dug or drove here since the survey.
          if (owned(x, y, z) || (id === AIR ? !policy.destruction.isRubble(x, y, z) : block(x, y, z) !== AIR && !policy.destruction.isRubble(x, y, z))) continue;
          if (id !== AIR && (encloses(cell, all) || policy.structures.bodyIn(x, y, z))) { waiting.push(cell); continue; }
          if (write(cell)) { job.due--; left--; }
        }
        job.cells.splice(0, i, ...waiting);
        if (job.cells.length && engine.now < job.until) continue;
        job.done = true;
      }
      if (!jobs.some(job => job.done)) return;
      jobs = jobs.filter(job => !job.done);
      policy.units.nav.markDirty();
    },
  };
}
