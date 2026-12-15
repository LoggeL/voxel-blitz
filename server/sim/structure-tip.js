// Natural topple of a connected upright section. A cardinal hinge keeps
// the third coordinate fixed, so the terrain sweep is a 2D square test in
// each occupied slice. No per-tick transforms need to cross the network.
import { STRUCTURE_DENSITY, STRUCTURE_RULES, collapseMatrix, landedCell, tipSpeed } from '../../shared/structure.js';
import { isSolidBlock } from '../../shared/world/blocks.js';
import { pack } from './structure-field.js';
import { canChipCell } from './damage-surfaces.js';
import { damageBlock } from './combat.js';

const UP = pack(0, 1, 0),
  SOUTH = pack(0, 0, 1);
const neighbours = [1, -1, UP, -UP, SOUTH, -SOUTH];
function connected(cells) {
  const keys = new Set(cells.map((c) => pack(c.x, c.y, c.z)));
  const queue = [keys.values().next().value];
  keys.delete(queue[0]);
  for (const k of queue) for (const d of neighbours) if (keys.delete(k + d)) queue.push(k + d);
  return keys.size === 0;
}

/** A free beam or a broad roof still fractures into vertical runs. Only
 * whole, slender walls, posts and towers with a nearby footing pivot. */
export function planTip(system, doom, cells) {
  if (system.engine.mode?.mode !== 'conquest') return null;
  const { rules } = system,
    rule = rules.tip ?? STRUCTURE_RULES.tip;
  if (
    doom.fall ||
    (doom.crush && !doom.crush.size) ||
    !doom.origin ||
    cells.length < rule.minRise ||
    cells.length > rule.maxCells ||
    doom.spawned ||
    doom.next < doom.keys.length ||
    doom.keys.length > rules.maxRemovalsPerTick
  )
    return null;
  let x0 = Infinity,
    z0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    z1 = -Infinity,
    y1 = -Infinity;
  let mass = 0,
    cx = 0,
    cz = 0;
  for (const c of cells) {
    x0 = Math.min(x0, c.x);
    x1 = Math.max(x1, c.x + 1);
    z0 = Math.min(z0, c.z);
    z1 = Math.max(z1, c.z + 1);
    y0 = Math.min(y0, c.y);
    y1 = Math.max(y1, c.y + 1);
    const weight = STRUCTURE_DENSITY[c.t];
    mass += weight;
    cx += (c.x + 0.5) * weight;
    cz += (c.z + 0.5) * weight;
  }
  const height = y1 - y0,
    width = x1 - x0,
    depth = z1 - z0;
  if (
    height < rule.minRise ||
    height > rule.maxRise ||
    height < rule.minAspect * Math.min(width, depth) ||
    mass < 1.4 ||
    !connected(cells)
  )
    return null;
  let active = cells.length;
  for (const chunk of system.chunks) if (chunk.tip) active += chunk.cells.length;
  if (active > rule.activeCells) return null;
  if (
    Math.ceil(cells.length / rules.maxChunkCells) >
    Math.min(doom.chunkCap ?? rules.maxChunksPerCluster, rules.maxActiveChunks - system.chunks.length)
  )
    return null;
  const dx = doom.topple?.[0] ?? cx / mass - doom.origin[0] - 0.5;
  const dz = doom.topple?.[1] ?? cz / mass - doom.origin[2] - 0.5;
  const seed = Math.imul(x0, 17) ^ Math.imul(z0, 31) ^ y0;
  const alongX =
    width !== depth ? width < depth : Math.abs(dx) !== Math.abs(dz) ? Math.abs(dx) > Math.abs(dz) : (seed & 1) === 0;
  let sign = Math.sign(alongX ? dx : dz) || ((seed & 2) === 0 ? 1 : -1);
  // A post against the outer shell falls into the arena.
  const length = alongX ? system.field.sx : system.field.sz;
  const a = alongX ? x0 : z0,
    b = alongX ? x1 : z1;
  if (sign > 0 ? b + height >= length : a - height <= 0) sign *= -1;
  if (sign > 0 ? b + height >= length : a - height <= 0) return null;
  let edge = -Infinity,
    gap = Infinity;
  for (const c of cells)
    if (c.y === y0) {
      const d = system.gapBelow(c.x, c.y, c.z);
      const toe = sign * (alongX ? c.x : c.z) + (sign > 0 ? 1 : 0);
      if (d < gap || (d === gap && toe > edge)) {
        gap = d;
        edge = toe;
      }
    }
  if (gap < 1 || gap > rule.maxGap) return null;
  // If the cut is a hole in a continuous floor, the toe catches the lip
  // instead of trying to rotate the entire wall down through the pavement.
  const forward = sign * edge - (sign < 0 ? 1 : 0);
  for (const c of cells)
    if (c.y === y0) {
      const x = alongX ? forward : c.x,
        z = alongX ? c.z : forward;
      if (system.solidAt(x, y0, z)) return null;
      gap = Math.min(gap, system.gapBelow(x, y0, z));
    }
  const hinge = [alongX ? sign * edge : x0, y0, alongX ? z0 : sign * edge, gap];
  const turn = Math.round(1000 * (0.25 + 1.32 * Math.sqrt(height / rules.gravity)));
  const rate = ((Math.PI * 500) / turn) * sign;
  // A plinth can stand several blocks above the street. Let the far
  // end continue past horizontal until the live terrain sweep stops it.
  // Limit the extra arc at ledges. The foot can land before the crown.
  const end = forward + sign * (height - 1);
  const below = system.gapBelow(alongX ? end : Math.floor(cx / mass), y0 - gap, alongX ? Math.floor(cz / mass) : end);
  const extra = below ? Math.ceil(turn * Math.min(0.085, (below + 0.25) / (height * Math.PI * 0.91))) : 0;
  if (extra) hinge.push(turn);
  return { hinge, ms: turn + extra, alongX, spin: alongX ? [0, 0, -rate] : [rate, 0, 0], strikes: new Set() };
}

// The tall stacks in Ironfjord exceed one network panel. All sections
// share the hinge, clock, strike budget and body-hit set. Each section
// shears off when it reaches an obstacle that stops it.
export function tipPanels(cells, limit) {
  if (cells.length <= limit) return [cells];
  const order = cells.slice().sort((a, b) => a.y - b.y || a.z - b.z || a.x - b.x);
  const groups = [];
  for (let i = 0; i < order.length;) {
    const remaining = order.length - i,
      parts = Math.ceil(remaining / limit);
    let end = i + Math.ceil(remaining / parts);
    while (end < order.length && end - i < limit && order[end].y === order[end - 1].y) end++;
    groups.push(order.slice(i, end));
    i = end;
  }
  return groups;
}

export function tipSection(plan, cells) {
  const { hinge, alongX } = plan;
  // Reuse each lever arm for terrain, body and hull contacts. The RMS
  // radius gives a representative speed for sound and the dust burst.
  let inertia = 0,
    mass = 0,
    radius = 0;
  for (const c of cells) {
    c.radius = Math.hypot((alongX ? c.x - hinge[0] : c.z - hinge[2]) + 0.5, c.y + 0.5 - hinge[1]);
    radius = Math.max(radius, c.radius);
    inertia += c.radius * c.radius * STRUCTURE_DENSITY[c.t];
    mass += STRUCTURE_DENSITY[c.t];
  }
  return { ...plan, radius, rms: Math.sqrt(inertia / mass), before: new Float64Array(12), after: new Float64Array(12) };
}

// SAT against the AABB of a solid cell. Candidate ranges already test
// the world axes. Check the two axes of the moving square, too.
function touchesTerrain(system, chunk, matrix, ms) {
  const { tip, motion } = chunk,
    { alongX, strikes } = tip;
  const { world, rules, engine } = system;
  const cos = matrix[alongX ? 0 : 10],
    sin = matrix[alongX ? 1 : 9];
  const half = (Math.abs(cos) + Math.abs(sin)) * 0.5 - 1e-6;
  for (const c of chunk.cells) {
    const u = (alongX ? c.x : c.z) + 0.5,
      v = c.y + 0.5,
      w = alongX ? c.z : c.x;
    const a = cos * u + sin * v + matrix[alongX ? 3 : 11],
      b = cos * v - sin * u + matrix[7];
    for (let j = Math.floor(b - half); j <= b + half; j++)
      for (let i = Math.floor(a - half); i <= a + half; i++) {
        const x = alongX ? i : w,
          z = alongX ? w : i;
        const type = world.getBlock(x, j, z);
        if (!isSolidBlock(type)) continue;
        const du = i + 0.5 - a,
          dv = j + 0.5 - b;
        if (Math.abs(cos * du - sin * dv) >= 0.5 + half || Math.abs(sin * du + cos * dv) >= 0.5 + half) continue;
        const key = pack(x, j, z);
        if (system.rubbleCells.has(key)) continue;
        if (
          strikes.has(key) ||
          strikes.size >= (rules.tip ?? STRUCTURE_RULES.tip).maxStrikes ||
          j <= 0 ||
          system.field.kindOf(type, x, j, z) !== 2 ||
          !engine.contexts?.combat ||
          !canChipCell(engine, x, j, z, type)
        )
          return true;
        strikes.add(key);
        const speed = tipSpeed(motion, ms, c.radius);
        const damage = rules.impact.perSpeed * speed * Math.min(4, Math.sqrt(chunk.mass));
        damageBlock(x, j, z, type, damage, engine.contexts.combat, chunk.cause);
        if (isSolidBlock(world.getBlock(x, j, z))) return true;
        system.stats.sweptBreaks++;
      }
  }
  return false;
}

/** Stop at the last clear pose. Sampling at most 0.32 m at the tip catches
 * narrow obstacles, including new ones placed after the original warning. */
export function advanceTip(system, chunk, end) {
  const { tip, motion, prevMs } = chunk;
  const peak = tipSpeed(motion, end, tip.radius + Math.SQRT1_2) + Math.sqrt(2 * motion.g * tip.hinge[3]);
  const samples = Math.max(1, Math.ceil(((end - prevMs) * peak) / 320));
  collapseMatrix(motion, prevMs, tip.before);
  for (let i = 1; i <= samples; i++) {
    const ms = prevMs + ((end - prevMs) * i) / samples;
    collapseMatrix(motion, ms, tip.after);
    if (touchesTerrain(system, chunk, tip.after, ms)) {
      chunk.landMs = Math.floor(prevMs + ((end - prevMs) * (i - 1)) / samples);
      chunk.landAt = chunk.at + chunk.landMs;
      collapseMatrix(motion, chunk.landMs, tip.after);
      break;
    }
  }
  const t = Math.min(end, chunk.landMs);
  // Store swept boxes once per step, reused by every player and hull test.
  const m = tip.before,
    n = tip.after;
  let x0 = Infinity,
    y0 = Infinity,
    z0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity,
    z1 = -Infinity;
  const extent =
    Math.max(Math.abs(m[4]) + Math.abs(m[5]) + Math.abs(m[6]), Math.abs(n[4]) + Math.abs(n[5]) + Math.abs(n[6])) / 2;
  const ex = tip.alongX ? extent : 0.5,
    ez = tip.alongX ? 0.5 : extent;
  for (const c of chunk.cells) {
    const x = c.x + 0.5,
      y = c.y + 0.5,
      z = c.z + 0.5;
    const a = m[0] * x + m[1] * y + m[3],
      b = m[4] * x + m[5] * y + m[6] * z + m[7],
      d = m[9] * y + m[10] * z + m[11];
    const u = n[0] * x + n[1] * y + n[3],
      v = n[4] * x + n[5] * y + n[6] * z + n[7],
      w = n[9] * y + n[10] * z + n[11];
    x0 = Math.min(x0, (c.x0 = Math.min(a, u) - ex));
    x1 = Math.max(x1, (c.x1 = Math.max(a, u) + ex));
    y0 = Math.min(y0, (c.y0 = Math.min(b, v) - extent));
    y1 = Math.max(y1, (c.y1 = Math.max(b, v) + extent));
    z0 = Math.min(z0, (c.z0 = Math.min(d, w) - ez));
    z1 = Math.max(z1, (c.z1 = Math.max(d, w) + ez));
  }
  tip.bounds = [x0, y0, z0, x1, y1, z1];
  tip.speed = tipSpeed(motion, t, tip.rms);
  return t;
}

/** The terrain deposition pass takes cell corners. At an interrupted
 * angle two centres may project into the same cell. Deposit it only once. */
export function tippedCells(chunk) {
  const cells = new Map();
  for (const c of chunk.cells) {
    const [x, y, z] = landedCell(chunk.tip.after, c.x, c.y, c.z);
    cells.set(pack(x, y, z), { x, y, z, t: c.t, radius: c.radius });
  }
  return [...cells.values()];
}
