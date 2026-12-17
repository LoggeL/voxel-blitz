// Choir fabricators behind the enemy entries of the front line: voxel forges that
// the players push through the entry to and blow up. They stand past the entry
// (seen from the post) and at least `postClear` m out, guarded by VIGIL field guns
// that stay when the forge falls. Explosives and support calls wear them down; they
// shed voxels and scorch as their hp drops and end as a crater with wreckage. A
// destroyed one pays supply and shuts its side for `closeWaves` more waves (the
// director sends no push, and a share of the wave's budget, there; a line never
// loses all sides), then is rebuilt on a fresh site, so the old wrecks stay and the
// ground gets rougher.
// InvasionPolicy calls reset() per match and tick(dt) in seconds while the match is live.
//
// Replication is `inv_fx` (drawn by public/js/invasion/fx/outposts.js):
//   ['outpost', id, line, sideName, hp01, x, y, z]   on change and every 2 s while it stands
//   ['outpost_down', id, x, y, z]                    once, when it blows up
//   ['closure', line, sideName, waves, through]      with it: `waves` > 0 when the side is shut, through that wave
// x, y, z is the centre of its footprint at feet level. `closed` of the invasion snapshot lists the shut sides.
import {
  AIR, BEDROCK, CORRUGATED_STEEL, FLUID_BLOCKS, MC_GLOWSTONE, MC_GOLD, MC_LEAVES, LEAVES, PINE_LEAVES,
  MOLTEN, PALE, RUST, SCORCHED_EARTH, SOOT_BRICK, STRUCTURE_GROUND, isSolidBlock,
} from '../../../../shared/world/blocks.js';
import { mulberry32 } from '../../../../shared/noise.js';
import { isUnitId } from '../../../../shared/invasion/wire.js';
import { pack } from '../../../sim/structure-field.js';
import { findFloor } from './units/nav.js';

export const OUTPOST_RULES = Object.freeze({
  hp: 4000,
  /** Team supply for blowing one up. */
  reward: 300,
  /** Footprint is (2 * half + 1) square, `height` voxels tall. */
  half: 4,
  height: 9,
  /** Share of the shell that is gone shortly before the fabricator blows. */
  erode: 0.45,
  /** hp fractions at which plates burn black and breaches start to glow. */
  scorchAt: Object.freeze([0.75, 0.5, 0.25]),
  /** Voxel writes per tick. */
  editsPerTick: 220,
  emitMs: 2000,
  changeMs: 200,
  /**
   * None stands nearer the front post than `postClear` (air; the way there is longer). The preferred spot is
   * `behind` m past the middle of its entry, seen from the post, never nearer to it than `behindMin` and
   * (where the ground allows) no deeper than `behindMax`.
   */
  postClear: 150, behind: 28, behindMin: 14, behindMax: 60,
  /** Nor nearer than this to any command post. */
  postRing: 40,
  /**
   * A destroyed fabricator shuts its side for this many waves after the running one, then is rebuilt. A wave
   * gives up at most `maxCut` of its budget to shut sides (the director takes the push's share of the side).
   */
  closeWaves: 2, maxCut: 0.25,
  /** VIGIL field guns put up with a fabricator: [from this wave on, guns]. They stay when it falls; `cap` is for all of them. */
  guards: Object.freeze({
    waves: Object.freeze([[3, 1], [5, 2], [8, 3]].map(row => Object.freeze(row))),
    cap: 9,
    /** Metres from its centre, and bearings off due west in the order they are tried. */
    ring: Object.freeze([10, 12.5]),
    bearings: Object.freeze([0.5, -0.5, 1.3, -1.3, 0, 2.1, -2.1, 1.0, -1.0, 1.7, -1.7]),
    spacing: 9, retryMs: 2000, tries: 12,
  }),
  /** After the front moves, its fabricators appear this much later. */
  frontDelayMs: 6000,
  /** A failed placement (no site, soldiers in the way) is tried again after this. */
  retryMs: 15000,
  /** Columns the reachability search visits per tick. */
  floodPerTick: 5000,
  crater: Object.freeze({ radius: 6.2, delayMs: 1700 }),
  /** Damage of a player explosion going off against the hull, by blast key. Unknown keys scale with their radius. */
  blasts: Object.freeze({
    frag: 340, rocket: 750, claymore: 300, c4: 1000, atmine: 900, tankHE: 900, tankAP: 650,
    guidedMissile: 900, towMissile: 900, jetBomb: 2200,
  }),
  perMetre: 90,
  perMetreMax: 900,
  /** Support calls, by the style of their `boom` effect. The lance comes from above: its reach is horizontal. */
  calls: Object.freeze({ airstrike: 450, lance: 4600, sentry: 500 }),
});
const RULES = OUTPOST_RULES;

/** Blasts that are no explosives. */
const SOFT_BLAST = /pulse|bubble|smoke|flash|sensor|molotov|bolt|arc|flame|bell/i;
const FOLIAGE = new Set([LEAVES, PINE_LEAVES, MC_LEAVES]);
const OWN = new Set([SOOT_BRICK, PALE, MC_GOLD, MOLTEN, MC_GLOWSTONE, RUST, CORRUGATED_STEEL]);
const SCRAP = [SOOT_BRICK, SOOT_BRICK, RUST, PALE, CORRUGATED_STEEL, MC_GOLD];

const solid = id => id !== AIR && isSolidBlock(id);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const round2 = n => Math.round(n * 100) / 100;

/**
 * The fabricator, as [dx, dy, dz, block] around its centre at feet level: a soot
 * plinth, a ceramic kiln with a glowing mouth toward the defenders (-X), a brass
 * cornice and three organ-pipe stacks at the back.
 */
export function fabricatorCells() {
  const cells = new Map();
  const set = (dx, dy, dz, id) => cells.set(`${dx},${dy},${dz}`, [dx, dy, dz, id]);
  for (let dx = -4; dx <= 4; dx++) for (let dz = -4; dz <= 4; dz++) {
    set(dx, 0, dz, (Math.abs(dx) === 4 && Math.abs(dz) === 4) ? MC_GOLD : SOOT_BRICK);
  }
  for (let dy = 1; dy <= 4; dy++) for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) {
    if (Math.abs(dx) !== 3 && Math.abs(dz) !== 3) continue;
    const corner = Math.abs(dx) === 3 && Math.abs(dz) === 3;
    const mouth = dx === -3 && Math.abs(dz) <= (dy === 3 ? 0 : 1) && dy <= 3;
    if (mouth) continue;
    let id = corner ? SOOT_BRICK : dy === 4 ? MC_GOLD : PALE;
    if (dy === 3 && Math.abs(dz) === 3 && Math.abs(dx) <= 1) id = MC_GLOWSTONE;
    set(dx, dy, dz, id);
  }
  for (let dy = 1; dy <= 3; dy++) for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) set(dx, dy, dz, MOLTEN);
  for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) set(dx, 5, dz, Math.abs(dx) === 3 || Math.abs(dz) === 3 ? SOOT_BRICK : PALE);
  for (let dx = -2; dx <= 1; dx++) for (let dz = -2; dz <= 2; dz++) set(dx, 6, dz, Math.abs(dz) === 2 && (dx === -2 || dx === 1) ? MC_GOLD : PALE);
  for (const [dz, top] of [[-2, 7], [0, 8], [2, 7]]) {
    for (let dy = 6; dy <= top; dy++) set(2, dy, dz, dy === top ? MOLTEN : dy === 6 ? MC_GOLD : PALE);
  }
  return [...cells.values()];
}

/** Damage of one explosion of blast key `key` with damage radius `radius`, before falloff. */
export function blastDamage(key, radius) {
  return RULES.blasts[key] ?? Math.min(RULES.perMetreMax, RULES.perMetre * radius);
}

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

export function createOutposts(policy) {
  const engine = policy.engine;
  /** Every fabricator of the match, standing or wrecked. */
  let all = [];
  /** `${line}:${side}` -> the newest fabricator of that side. */
  let newest = new Map();
  /** line -> Map(side -> the last wave the side is shut for). */
  let closures = new Map();
  let edits = [], jobs = [], plan = null, ensures = [], guardJobs = [];
  let serial = 0, rand = mulberry32(0x0fab), phaseKey = '', frontSeen = null;
  let counted = new WeakSet();
  const stats = { built: 0, destroyed: 0, edits: 0 };

  const world = () => engine.world;
  const dims = () => engine.world.dimensions ?? { sx: 1024, sy: 96, sz: 320 };
  const block = (x, y, z) => engine.world.getBlock(x, y, z);
  const owned = (x, y, z) => !!policy.structures?.atCell?.(x, y, z);
  const solidAt = (x, y, z) => solid(block(x, y, z));
  /** The wave a closure counts for: the running one, or the one being prepared. */
  const waveNow = () => policy.waves.wave + (policy.waves.phase === 'build' ? 1 : 0);
  const sideOpen = (line, side) => (closures.get(line)?.get(side) ?? 0) < waveNow();

  function write(x, y, z, id) {
    if (block(x, y, z) === id || owned(x, y, z)) return false;
    if (engine.world.setBlock(x, y, z, id) === false) return false;
    engine.pushBlockDelta(x, y, z, id);
    stats.edits++;
    return true;
  }

  function flushEdits() {
    let left = RULES.editsPerTick, i = 0;
    for (; i < edits.length && left > 0; i++) {
      const [x, y, z, id, only] = edits[i];
      // `only`: the cell is replaced only while it is still that block.
      if (only !== undefined && block(x, y, z) !== only) continue;
      if (write(x, y, z, id)) left--;
    }
    if (i) edits.splice(0, i);
  }

  // --- placement -------------------------------------------------------------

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
    for (const rec of all) if (Math.hypot(cx - rec.cx, cz - rec.cz) < (rec.alive ? 18 : 11)) return false;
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

  function findSite(line, rect, f) {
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
      // Strict ground, then looser ground, then (ground that takes nothing behind the entry) beside it.
      for (const [loose, depth] of [[false, RULES.behindMin], [true, RULES.behindMin], [true, 0]]) {
        for (const [cx, cz] of spots) {
          const t = (cx + 0.5 - post.x) * ux + (cz + 0.5 - post.z) * uz;
          if (t < far + depth || (span === 48 && t > far + RULES.behindMax)) continue;
          const ref = approachLevel(f, cx, cz);
          if (ref < 0 || !allowed(line, cx, cz, loose)) continue;
          const y0 = footingAt(cx, cz, ref, loose);
          if (y0 >= 0) return { cx, y0, cz };
        }
      }
    }
    return null;
  }

  function raise(line, side, site) {
    const { cx, y0, cz } = site, h = RULES.half;
    const cells = fabricatorCells().map(([dx, dy, dz, id]) => [cx + dx, y0 + dy, cz + dz, id]);
    const mine = new Set(cells.map(([x, y, z]) => `${x},${y},${z}`));
    // Level the plot: footings down to the ground, props and bumps out of the way.
    for (let z = cz - h; z <= cz + h; z++) {
      for (let x = cx - h; x <= cx + h; x++) {
        const top = topOf(x, z, y0 + RULES.height + 8);
        for (let y = Math.max(1, top + 1); y < y0; y++) edits.push([x, y, z, SOOT_BRICK]);
        for (let y = y0; y <= y0 + RULES.height; y++) {
          if (!mine.has(`${x},${y},${z}`) && block(x, y, z) !== AIR) edits.push([x, y, z, AIR]);
        }
      }
    }
    for (const [x, y, z, id] of cells) edits.push([x, y, z, id]);
    // Damage takes the shell from the top down, ragged.
    const order = cells.filter(c => c[1] > y0)
      .map(c => ({ c, k: c[1] + rand() * 4.5 }))
      .sort((a, b) => b.k - a.k).map(o => o.c);
    const rec = {
      id: `op${++serial}`, line: line.n, side, cx, y0, cz, x: cx + 0.5, y: y0, z: cz + 0.5,
      box: [cx - h, y0, cz - h, cx + h + 1, y0 + RULES.height, cz + h + 1],
      hp: RULES.hp, maxHp: RULES.hp, alive: true, order, eroded: 0, scorched: 0, dirty: true, emitAt: 0, sentAt: -Infinity,
    };
    all.push(rec);
    newest.set(`${line.n}:${side}`, rec);
    // A standing forge means an open side, whatever an earlier one of the line left behind.
    closures.get(line.n)?.delete(side);
    const guns = guardCount(waveNow());
    if (guns > 0) guardJobs.push({ rec, left: guns, at: engine.now, tries: RULES.guards.tries });
    stats.built++;
    return rec;
  }

  /** Put up what the front line is missing. `rebuild`: also replace the ones destroyed in earlier waves. */
  function stepPlacement(now) {
    if (!plan) {
      const due = ensures.findIndex(e => e.at <= now);
      if (due < 0) return;
      const [job] = ensures.splice(due, 1);
      const line = policy.lines.frontLine();
      if (!line || line.state === 'lost') return;
      const sides = (line.def.spawns ?? []).filter(rect => {
        const rec = newest.get(`${line.n}:${rect.side}`);
        return !rec || (!rec.alive && job.rebuild && rec.through < waveNow());
      });
      if (!sides.length) return;
      plan = { line, sides, rebuild: job.rebuild, flood: startFlood(line), ready: false, failed: false };
      return;
    }
    if (policy.lines.frontLine() !== plan.line) { plan = null; return; }
    if (!plan.ready) { plan.ready = stepFlood(plan.flood); return; }
    // One side per tick: a site search reads a few thousand columns.
    const rect = plan.sides.shift();
    if (rect) {
      const site = findSite(plan.line, rect, plan.flood);
      if (site) raise(plan.line, rect.side, site);
      else plan.failed = true;
      return;
    }
    if (plan.failed) ensures.push({ at: now + RULES.retryMs, rebuild: plan.rebuild });
    plan = null;
  }

  function ensure(at, rebuild) {
    const pending = ensures.find(e => e.rebuild === rebuild);
    if (pending) pending.at = Math.min(pending.at, at);
    else ensures.push({ at, rebuild });
  }

  // --- guards ----------------------------------------------------------------

  const guardCount = wave => {
    let n = 0;
    for (const [from, count] of RULES.guards.waves) if (wave >= from) n = count;
    return n;
  };
  /** The VIGIL field guns that belong to a fabricator. Static units: they never count toward a wave. */
  const guardGuns = () => [...policy.units.units.values()].filter(u => u.type === 'vigil' && u.data.guard);

  /** Make room for `n` more guard guns: those of wrecked forges and fallen lines go first, the oldest first. */
  function makeRoom(n) {
    const standing = new Set(all.filter(r => r.alive).map(r => r.id));
    const list = guardGuns().sort((a, b) => (standing.has(a.data.guard) - standing.has(b.data.guard)) || a.n - b.n);
    for (let over = list.length + n - RULES.guards.cap, i = 0; over > 0 && i < list.length; over--, i++) policy.units.kill(list[i], { silent: true });
  }

  /** One field gun on the western half of `rec`, looking at the front post, or false when no spot is free right now. */
  function placeGuard(rec) {
    const em = policy.emplacements, G = RULES.guards, mine = guardGuns();
    const post = policy.lines.get(rec.line)?.def.post;
    if (!em || !post) return false;
    for (const bearing of G.bearings) {
      for (const r of G.ring) {
        const x = Math.floor(rec.x - Math.cos(bearing) * r) + 0.5, z = Math.floor(rec.z + Math.sin(bearing) * r) + 0.5;
        if (mine.some(u => (u.x - x) ** 2 + (u.z - z) ** 2 < G.spacing ** 2)) continue;
        const y = em.floorAt(x, z, rec.y);
        if (y === null || Math.abs(y - rec.y) > 3 || !em.clear(x, y, z)) continue;
        makeRoom(1);
        // `force`: the field guns of lost posts have their own cap (emplacements.js), these theirs.
        return !!policy.units.spawn('vigil', x, y, z, { yaw: Math.atan2(x - post.x, z - post.z), elite: false, force: true, data: { guard: rec.id } });
      }
    }
    return false;
  }

  function stepGuards(now) {
    for (const job of guardJobs) {
      if (now < job.at) continue;
      if (placeGuard(job.rec)) { job.left--; job.at = now + 900; } else {
        job.at = now + RULES.guards.retryMs;
        if (--job.tries <= 0) job.left = 0;
      }
    }
    guardJobs = guardJobs.filter(job => job.left > 0 && job.rec.alive);
  }

  // --- damage ----------------------------------------------------------------

  function hurt(rec, amount) {
    if (!rec.alive || !(amount > 0)) return false;
    rec.hp = Math.max(0, rec.hp - amount);
    rec.dirty = true;
    const lost = 1 - rec.hp / rec.maxHp;
    const target = Math.min(rec.order.length, Math.floor(lost * RULES.erode * rec.order.length));
    for (; rec.eroded < target; rec.eroded++) {
      const [x, y, z] = rec.order[rec.eroded];
      edits.push([x, y, z, AIR]);
    }
    while (rec.scorched < RULES.scorchAt.length && rec.hp > 0 && rec.hp / rec.maxHp <= RULES.scorchAt[rec.scorched]) {
      rec.scorched++;
      for (let i = rec.eroded; i < rec.order.length; i++) {
        const [x, y, z, id] = rec.order[i];
        if (id !== PALE && id !== MC_GOLD) continue;
        const roll = rand();
        if (roll < 0.06 * rec.scorched) edits.push([x, y, z, MOLTEN, id]);
        else if (roll < 0.3 * rec.scorched) edits.push([x, y, z, SOOT_BRICK, id]);
      }
    }
    if (rec.hp <= 0) destroy(rec);
    return true;
  }

  function destroy(rec) {
    rec.alive = false;
    const spawns = policy.lines.get(rec.line)?.def.spawns ?? [];
    // A line never loses its last entry: that forge is only rebuilt in the next build phase.
    const closes = spawns.some(s => s.side !== rec.side && sideOpen(rec.line, s.side));
    // The side is shut for the rest of the running wave and `closeWaves` after it; rebuilt once that is over.
    rec.through = closes ? policy.waves.wave + RULES.closeWaves : waveNow();
    if (closes) {
      let closed = closures.get(rec.line);
      if (!closed) closures.set(rec.line, closed = new Map());
      closed.set(rec.side, rec.through);
    }
    stats.destroyed++;
    policy.fx.push(['outpost', rec.id, rec.line, rec.side, 0, rec.x, rec.y, rec.z]);
    policy.fx.push(['outpost_down', rec.id, rec.x, rec.y, rec.z]);
    policy.fx.push(['closure', rec.line, rec.side, closes ? RULES.closeWaves : 0, rec.through]);
    if (closes) policy.waves.onSideClosed?.(rec.line);
    policy.fx.push(['supply', policy.economy.income(RULES.reward), 'outpost']);
    // Edits still queued for the standing fabricator are void now.
    const [x0, y0, z0, x1, y1, z1] = rec.box;
    edits = edits.filter(([x, y, z]) => x < x0 || x >= x1 || z < z0 || z >= z1 || y < y0 || y > y1);
    // The upper works come down as rigid chunks; the rest goes with the crater.
    const upper = [];
    for (let y = y0 + 4; y <= y1; y++) for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) {
      if (OWN.has(block(x, y, z)) && !owned(x, y, z)) upper.push(pack(x, y, z));
    }
    const sim = engine.structure;
    if (upper.length && sim?.active && typeof sim.bringDown === 'function') {
      sim.bringDown(upper, { origin: [rec.cx, y0, rec.cz], chunkCap: 10 });
    }
    jobs.push({ at: engine.now + RULES.crater.delayMs, rec });
  }

  /** The end state: a walkable scorched bowl, scrap on the rim and a fallen organ pipe. */
  function wreck(rec) {
    // With the client's main blast, which comes after its build-up (crater.delayMs).
    policy.fx.push(['boom', rec.x, rec.y + 4, rec.z, 9, 'shell']);
    const { cx, cz, y0 } = rec, R = RULES.crater.radius, reach = Math.ceil(R + 3);
    const floors = new Map();
    for (let z = cz - reach; z <= cz + reach; z++) {
      for (let x = cx - reach; x <= cx + reach; x++) {
        const d = Math.hypot(x - cx, z - cz);
        if (d > R + 3) continue;
        const inBox = Math.abs(x - cx) <= RULES.half && Math.abs(z - cz) <= RULES.half;
        const inner = R - d;
        const depth = inner > 3.2 ? 2 : inner > 1 ? 1 : 0;
        let top;
        if (inBox || depth > 0) {
          const floor = Math.max(2, y0 - 1 - depth);
          for (let y = y0 + RULES.height + 2; y > floor; y--) {
            const id = block(x, y, z);
            if (id === AIR || id === BEDROCK || FLUID_BLOCKS.has(id) || owned(x, y, z)) continue;
            if (OWN.has(id) || FOLIAGE.has(id) || (y < y0 + 1 && STRUCTURE_GROUND.has(id))) edits.push([x, y, z, AIR]);
          }
          top = floor;
          while (top > 1 && !solidAt(x, top, z)) top--;
        } else {
          top = topOf(x, z, y0 + 3);
          if (top < 1 || !STRUCTURE_GROUND.has(block(x, top, z))) continue;
        }
        if (top < 1) continue;
        floors.set(x + z * 4096, top);
        if (inBox || d <= R + 0.5 || rand() < 0.7 - (d - R) * 0.25) {
          const id = block(x, top, z);
          if (id !== BEDROCK && !FLUID_BLOCKS.has(id) && !owned(x, top, z)) edits.push([x, top, z, d < 3 && rand() < 0.12 ? MOLTEN : SCORCHED_EARTH]);
        }
      }
    }
    const drop = (x, z, height, pick) => {
      const top = floors.get(x + z * 4096);
      if (top === undefined) return;
      for (let k = 1; k <= height; k++) edits.push([x, top + k, z, pick()]);
    };
    const scrap = () => SCRAP[Math.floor(rand() * SCRAP.length)];
    for (let i = 0; i < 16; i++) {
      const a = rand() * Math.PI * 2, d = 2 + rand() * (R + 0.5);
      const x = Math.round(cx + Math.cos(a) * d), z = Math.round(cz + Math.sin(a) * d);
      drop(x, z, rand() < 0.3 ? 2 : 1, scrap);
      if (rand() < 0.6) drop(x + (rand() < 0.5 ? 1 : -1), z, 1, scrap);
    }
    // One stack lies where it fell.
    const alongX = rand() < 0.5, side = rand() < 0.5 ? -1 : 1;
    for (let k = 0; k < 7; k++) {
      const x = alongX ? cx + side * (2 + k) : cx + side * 3, z = alongX ? cz + side * 3 : cz + side * (2 + k);
      drop(x, z, 1, () => (k === 6 ? MOLTEN : k % 3 === 0 ? MC_GOLD : PALE));
    }
  }

  function onBlast(origin, blast) {
    if (policy.phase !== 'live' || !blast || blast.bullet || !all.length) return;
    if (!Array.isArray(origin) || !origin.every(Number.isFinite)) return;
    const key = String(blast.key ?? ''), radius = blast.radius;
    // Support calls are counted from their own effect (their voxel blast is smaller than their reach).
    if (!(radius >= 1) || SOFT_BLAST.test(key) || Object.hasOwn(RULES.calls, key)) return;
    // The Choir does not hurt its own forges.
    if (blast.ownerId && isUnitId(String(blast.ownerId))) return;
    splash(origin[0], origin[1], origin[2], radius, blastDamage(key, radius), false);
  }

  function splash(x, y, z, radius, damage, fromAbove) {
    for (const rec of all) {
      if (!rec.alive) continue;
      const b = rec.box;
      const dx = Math.max(b[0] - x, 0, x - b[3]), dz = Math.max(b[2] - z, 0, z - b[5]);
      const dy = fromAbove ? 0 : Math.max(b[1] - y, 0, y - b[4]);
      const d = Math.hypot(dx, dy, dz);
      if (d >= radius) continue;
      hurt(rec, damage * Math.pow(1 - d / radius, 0.7));
    }
  }

  function scanCalls() {
    for (const row of policy.fx) {
      if (row[0] !== 'boom' || !Object.hasOwn(RULES.calls, row[5]) || counted.has(row)) continue;
      counted.add(row);
      splash(row[1], row[2], row[3], row[4], RULES.calls[row[5]], row[5] === 'lance');
    }
  }

  // The policy's own hooks stay in charge; the fabricators listen behind them.
  const baseBlast = policy.onBlast?.bind(policy);
  policy.onBlast = (origin, blast) => { baseBlast?.(origin, blast); onBlast(origin, blast); };

  return {
    stats,
    reset() {
      // The voxels themselves go with the engine's world restore.
      all = []; newest = new Map(); closures = new Map();
      edits = []; jobs = []; plan = null; ensures = []; guardJobs = [];
      serial = 0; rand = mulberry32(0x0fab); phaseKey = ''; frontSeen = null;
      counted = new WeakSet();
      for (const key of Object.keys(stats)) stats[key] = 0;
    },
    tick(_dt) {
      if (!engine?.world || !policy.layout) return;
      const now = engine.now, waves = policy.waves, front = policy.lines.front;
      if (waves.phase !== 'build' && waves.phase !== 'assault') return;
      const key = `${waves.phase}:${waves.wave}`;
      if (key !== phaseKey) {
        phaseKey = key;
        if (waves.phase === 'build') ensure(now, true);
      }
      if (front !== frontSeen) {
        ensure(now + (frontSeen === null ? 0 : RULES.frontDelayMs), false);
        frontSeen = front;
        // Fabricators of fallen lines go quiet: no keyframes (clients fade them out), no reward.
        // A retaken line gets new ones.
        for (const rec of all) {
          if (!rec.alive || rec.line >= front) continue;
          rec.alive = false;
          if (newest.get(`${rec.line}:${rec.side}`) === rec) newest.delete(`${rec.line}:${rec.side}`);
        }
      }
      stepPlacement(now);
      if (guardJobs.length) stepGuards(now);
      if (all.length) scanCalls();
      if (jobs.length) {
        const due = jobs.filter(job => job.at <= now);
        if (due.length) {
          jobs = jobs.filter(job => job.at > now);
          for (const job of due) wreck(job.rec);
        }
      }
      if (edits.length) flushEdits();
      for (const rec of all) {
        if (!rec.alive || now - rec.sentAt < (rec.dirty ? RULES.changeMs : RULES.emitMs)) continue;
        rec.dirty = false;
        rec.sentAt = now;
        policy.fx.push(['outpost', rec.id, rec.line, rec.side, round2(rec.hp / rec.maxHp), rec.x, rec.y, rec.z]);
      }
    },
    /** May the director spawn units on this side ('north'|'center'|'south') of this line? */
    sideOpen,
    /** The sides of `line` that are shut now, 'north' | 'center' | 'south'. */
    closedSides(line) {
      return [...(closures.get(line)?.keys() ?? [])].filter(side => !sideOpen(line, side));
    },
    /** `closed` of the invasion snapshot: the front line's shut sides and the last wave each is shut for. */
    closedSnapshot(line) {
      return [...(closures.get(line) ?? [])].filter(([side]) => !sideOpen(line, side)).map(([side, through]) => ({ side, through }));
    },
    /** The match's fabricators, standing and wrecked: `[{ id, line, side, x, y, z, hp, maxHp, alive }]`. */
    list() {
      return all.map(({ id, line, side, x, y, z, hp, maxHp, alive }) => ({ id, line, side, x, y, z, hp, maxHp, alive }));
    },
    /** Explosive-equivalent damage to fabricator `id` (tests, debug tools). */
    damage(id, amount) {
      const rec = all.find(r => r.id === id);
      return rec ? hurt(rec, amount) : false;
    },
  };
}
