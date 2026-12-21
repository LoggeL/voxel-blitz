// Shared voxel look of a structure kind: which block every owned cell shows at
// each damage stage, and the rubble a collapse leaves. StructureSystem.sync()
// writes the look into the world.
import { AIR, BARRICADE, BUS_YELLOW, COBBLE_WALL, CONCRETE, METAL, PALE, RUST, SOOT_BRICK } from '../../../../../../shared/world/blocks.js';
import { BUILD_FACINGS } from '../../../../../../shared/invasion/build.js';

/** Stable 0..1 value of a cell, so a repair restores exactly what a stage removed. */
export function noise(x, y, z) {
  let h = (x * 73856093) ^ (y * 19349663) ^ (z * 83492791);
  h = Math.imul(h ^ (h >>> 13), 0x5bd1e995);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** Is `cell` [x, y, z] of a plain box structure `s` standing at `stage`? */
export function standsAt(s, cell, stage, rubble = 0.45) {
  if (stage <= 0) return true;
  const [x, y, z] = cell, level = y - s.y, top = level === s.def.size[1] - 1, n = noise(x, y, z);
  if (level < 0) return true;
  if (stage === 1) return !(top && n < 0.3);
  if (stage === 2) return level === 0 || n >= (top ? 0.65 : 0.25);
  return level === 0 && n < rubble;
}

/** What a cell that still stands turns into once the structure is damaged. */
const CRACKED = { [CONCRETE]: COBBLE_WALL, [PALE]: COBBLE_WALL, [SOOT_BRICK]: COBBLE_WALL, [METAL]: RUST, [BUS_YELLOW]: RUST };
const RUBBLE = { [CONCRETE]: COBBLE_WALL, [METAL]: RUST, [BARRICADE]: BARRICADE };

/**
 * Staged look of the wall family. Stage 1: chipped coping and cracked stones.
 * Stage 2: a window of stones is gone right through the wall (sight and bullets
 * pass), half the coping is down and most of the rest is cracked. A hole stays one
 * cell high: over it, as over the firing slit, the next stone holds, or units would
 * step onto the bottom row and walk through a wall that still stands.
 */
export function wallLook(s, i, stage) {
  const id = stoneLook(s, i, stage), p = s.parts[i];
  if (id !== AIR || stage >= 3 || p.b !== 0 || p.level !== 2 || p.door || s.def.size[1] < 3) return id;
  const below = s.parts.findIndex(q => q.a === p.a && q.b === 0 && q.level === 1);
  return below >= 0 && stoneLook(s, below, stage) !== AIR ? AIR : (CRACKED[p.block] ?? p.block);
}

function stoneLook(s, i, stage) {
  const p = s.parts[i], id = p.block;
  if (p.level < 0 || (stage <= 0 && !(s.wear > 0))) return id;
  if (stage >= 3) return AIR;
  const [x, y, z] = s.cells[i], n = noise(x, y, z), [w, h] = s.def.size, top = h > 1 && p.level === h - 1;
  // The hole opens where the wall was hit first (StructureSystem._holeAt).
  const hole = s.data?.hole ?? 1 + Math.floor(noise(s.x, s.y + 7, s.z) * Math.max(1, w - 3));
  const wear = Math.max(s.wear ?? 0, stage === 1 ? 2 : stage === 2 ? 4 : 0), near = p.a === hole || p.a === hole + 1;
  if (stage <= 0) return n > (near ? 0.45 : 0.88) ? (CRACKED[id] ?? id) : id;
  if (h === 1) {
    if (p.a === (hole + 1) % w || (stage === 2 && p.a === hole)) return AIR;
    return id;
  }
  if (stage === 1) {
    if (top && p.b === 0 && !p.door && (p.a === (hole + 2) % w || n < 0.15 || (wear >= 3 && near))) return AIR;
    if (wear >= 3 && p.b < 0 && p.level > 0) return AIR;
    return n > (wear >= 3 ? 0.3 : 0.6) || near ? (CRACKED[id] ?? id) : id;
  }
  if (p.b === 0 && p.level >= 1 && (p.a === hole || p.a === hole + 1) && (p.level < h - 1 || n < 0.75)) return AIR;
  if (top && n < 0.45) return AIR;
  if (p.b < 0 && p.level > 0) return AIR;
  if (p.level > 0 && n < (wear >= 5 ? 0.3 : 0.1)) return AIR;
  return wear >= 5 || n > 0.25 ? (CRACKED[id] ?? id) : id;
}

const BLOCKED_MS = 1200;
/**
 * The first `budget` of `found` ([{ u }], best first) a turret should test for line of sight now. Units
 * reported `blocked(u)` sit out for a moment, so a crowd behind a wall cannot starve one in the open.
 */
export function losCandidates(data, found, now, budget) {
  const memo = data.losBlocked ??= new Map();
  if (memo.size > 96) for (const [id, until] of memo) if (until <= now) memo.delete(id);
  const rows = [];
  for (const row of found) {
    if ((memo.get(row.u.id) ?? -Infinity) > now) continue;
    if (rows.push(row) >= budget) break;
  }
  return { rows, blocked: u => memo.set(u.id, now + BLOCKED_MS) };
}

/** Replace a fallen structure with a heap one block high: walkable for soldiers and units. */
export function rubbleHeap(s, ctx, { keep = 0.7, spill = 0.45 } = {}) {
  const id = RUBBLE[s.def.block] ?? COBBLE_WALL, [lx, lz] = BUILD_FACINGS[s.facing].along;
  const world = ctx.engine.world, sys = ctx.system;
  for (let i = 0; i < s.cells.length; i++) {
    const [x, y, z] = s.cells[i], p = s.parts[i];
    if (p.level < 0) continue;
    const stays = p.level === 0 && world.getBlock(x, y, z) !== AIR && noise(x, y, z) < keep;
    ctx.setBlock(x, y, z, stays ? id : AIR);
    if (stays) ctx.rubble?.(x, y, z);
  }
  if (!spill) return;
  for (let i = 0; i < s.cells.length; i++) {
    const [x, y, z] = s.cells[i], p = s.parts[i];
    if (p.level !== 0 || p.b !== 0) continue;
    for (const side of [-1, 1]) {
      const sx = x + lx * side, sz = z + lz * side;
      if (noise(sx, y + 3, sz) >= spill || world.getBlock(sx, y, sz) !== AIR || sys.atCell(sx, y, sz)) continue;
      if (world.getBlock(sx, y - 1, sz) === AIR || sys.bodyIn(sx, y, sz)) continue;
      ctx.setBlock(sx, y, sz, id);
      ctx.rubble?.(sx, y, sz);
    }
  }
}

/** A kind module drawn in voxels. `overrides` adds or replaces hooks (tick, look, collapse, ...). */
export function voxelKind(id, overrides = {}) {
  return {
    id,
    /** Block id of owned cell `i` at `stage` (AIR: missing). */
    look(s, i, stage) {
      return s.parts[i].level < 0 || standsAt(s, s.cells[i], stage) ? s.parts[i].block : AIR;
    },
    build(s, ctx) {
      ctx.system.sync(s);
    },
    stage(s, stage, ctx) {
      if (stage >= 3 && this.collapse) this.collapse(s, ctx);
      else ctx.system.sync(s);
    },
    remove(s, ctx) {
      for (const [x, y, z] of s.cells) ctx.setBlock(x, y, z, AIR);
    },
    tick() {},
    ...overrides,
  };
}
