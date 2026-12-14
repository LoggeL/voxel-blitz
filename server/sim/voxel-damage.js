// Server side of shaped cells (shared/world/voxel-shapes.js): the solidity
// projectiles and hazards use, and fine damage on maps that opt in
// (meta.voxelShapes.damage, `ctx.fineDamage`), where bullets, the pickaxe and
// blasts remove sub-voxels of a cell before the cell itself goes. The callers
// keep the whole-cell rules (HP, mining count, destroyBlock); this module
// decides what to carve and publishes the new shape.
// docs/structural-physics.md, "Fine damage".

import { AIR, BLOCK_HP, GLASS, GRENADE_RESISTANCE } from '../../shared/world/blocks.js';
import {
  SHAPE_RES, createShape, fullShape, isGlassMaterial, isShapeMaterial, pointSolid, raycastShape, withShapes,
} from '../../shared/world/voxel-shapes.js';

// Projectiles and ground fire count any block as solid, fluids included (walking
// does not). A shaped cell is solid only where its sub-voxels are.
const POINT_PREDICATES = new WeakMap();

/** A point inside blocks, shaped parts or the smooth ground. */
export function solidPoint(ctx, x, y, z) {
  return voxelPoint(ctx, x, y, z) || !!POINT_PREDICATES.get(ctx).groundField?.()?.inGround(x, y, z);
}

/** solidPoint without the smooth ground (grenades bounce off its slope themselves). */
export function voxelPoint(ctx, x, y, z) {
  let predicate = POINT_PREDICATES.get(ctx);
  if (!predicate) {
    predicate = withShapes((cx, cy, cz) => ctx.getBlock(cx, cy, cz) !== AIR, ctx.solidAt ?? ctx.getBlock);
    POINT_PREDICATES.set(ctx, predicate);
  }
  return pointSolid(predicate, x, y, z);
}

/** Cell solidity for rays: the engine's, else any block (unit harnesses). */
export function raySolid(ctx) {
  return ctx.solidAt || withShapes((x, y, z) => ctx.getBlock(x, y, z) !== AIR, ctx.getBlock);
}

export const FINE_DAMAGE_RULES = Object.freeze({
  /** One sub-voxel along the incoming path per 1/16 of max HP. */
  quanta: 16,
  /** After this fraction of HP is spent, widen the opening around each hit. */
  craterStart: 0.4,
  /** Minimum fill of an authored shape to widen craters (thinner rails/slats keep exact cuts). */
  craterMinFill: 0.375,
  /** A thin authored part keeps at least this share of its material's block HP. */
  minHpFill: 0.25,
  /** Fill retained until the normal break, or the collapse threshold on custom maps. */
  collapseShare: 0.25,
  /** Blasts carve sub-voxels whose power reaches this share of their resistance. */
  fringeShare: 0.5,
  /** Cells one blast may carve (never destroy) beyond the ones it destroys. */
  fringeCells: 48,
});

const keyOf = (x, y, z) => `${x},${y},${z}`;
const NOTHING = Object.freeze({ removed: 0, collapsed: false });
// No need to re-encode a full 4³ cube for every candidate in a blast.
const cubes = [];

/**
 * The authored shape of a cell, while the live cell is still a carve of it.
 * Null for a full cell, and for a shape that has nothing to do with the
 * template (landed rubble).
 */
function authoredShape(x, y, z, ctx) {
  const live = ctx.shapeAt(x, y, z);
  if (!live) return null;
  const base = ctx.templateShape(x, y, z);
  if (!base || base.res !== live.res) return null;
  for (let i = 0; i < live.cells.length; i++) if (live.cells[i] && live.cells[i] !== base.cells[i]) return null;
  return base;
}

/**
 * The site author may have kept GLASS as the coarse id (most of the windows
 * on both battlefields). A mixed shape's primary material is the frame.
 */
export function bodyMaterial(x, y, z, type, ctx) {
  if (!ctx?.fineDamage || !isGlassMaterial(type)) return type;
  const live = ctx.shapeAt(x, y, z);
  if (!live) return type;
  // A decorative trim can become the majority as the frame is cut.
  // Keep the frame's original HP and mining cost across that change.
  const original = ctx.preserveCellBalance ? ctx.templateShape(x, y, z)?.material : null;
  return original && live.cells.includes(original) ? original : live.material;
}

/** Full HP never drifts with carve depth. Authored arenas use full-block balance. */
export function cellMaxHp(x, y, z, type, ctx) {
  const hp = BLOCK_HP[bodyMaterial(x, y, z, type, ctx)];
  if (!ctx.fineDamage || ctx.preserveCellBalance) return hp;
  const base = authoredShape(x, y, z, ctx);
  return base ? hp * Math.max(FINE_DAMAGE_RULES.minHpFill, base.fill) : hp;
}

/** Glass in a cell that is something else: it breaks on its own, the frame stays. */
export const isFramedGlass = (type, material, x, y, z, ctx) =>
  isGlassMaterial(material) && !isGlassMaterial(bodyMaterial(x, y, z, type, ctx))
    && ctx?.canChipCell?.(x, y, z, type) !== false;

const glassHp = (material) => BLOCK_HP[material] ?? BLOCK_HP[GLASS];

/** The HP a round still has to break where it struck `material` of this cell. */
export function contactHp(x, y, z, type, material, ctx) {
  const key = keyOf(x, y, z);
  if (ctx.fineDamage && isFramedGlass(type, material, x, y, z, ctx)) return glassHp(material) - (ctx.blockGlass?.get(key) ?? 0);
  return ctx.blockHp.get(key) ?? cellMaxHp(x, y, z, type, ctx);
}

/**
 * What a raycast contact struck, as damageBlock wants it: the sub-voxel, its
 * material and the direction of travel. `point` is the world contact point; it
 * picks the sub-voxel of a still full cell.
 */
export function impactAt(hit, point, d, type) {
  if (hit.sub) return { sub: hit.sub, mat: hit.mat, d };
  const normal = [hit.nx, hit.ny, hit.nz], cell = [hit.x, hit.y, hit.z];
  const sub = cell.map((c, axis) => {
    if (normal[axis]) return normal[axis] > 0 ? SHAPE_RES - 1 : 0;
    // Match raycastShape's choice of side when a ray lands on a fine face.
    const nudge = Math.sign(d?.[axis] || 0) * 1e-9;
    return Math.max(0, Math.min(SHAPE_RES - 1, Math.floor((point[axis] - c) * SHAPE_RES + nudge)));
  });
  return { sub, mat: type, d };
}

/** The live shape of a solid cell; a full block reads as a full shape. */
function liveShape(x, y, z, ctx) {
  const type = ctx.getBlock(x, y, z);
  if (ctx.canChipCell?.(x, y, z, type) === false) return null;
  const shape = ctx.shapeAt(x, y, z);
  if (shape) return shape;
  return type !== AIR && isShapeMaterial(type) ? (cubes[type] ??= fullShape(type)) : null;
}

/** Up to `count` solid sub-voxels: the struck one, then on along the line of travel. */
function alongRay(shape, sub, d, count) {
  const { res, cells } = shape;
  const at = sub.map((v) => Math.max(0, Math.min(res - 1, v)));
  const step = d.map((v) => (v > 0 ? 1 : -1));
  const delta = d.map((v) => (v ? 1 / Math.abs(v) : Infinity));
  const next = delta.map((v) => v / 2);
  const picked = new Set();
  while (picked.size < count && at.every((v) => v >= 0 && v < res)) {
    const i = at[0] + res * (at[1] + res * at[2]);
    if (cells[i]) picked.add(i);
    const axis = next[0] <= next[1] && next[0] <= next[2] ? 0 : next[1] <= next[2] ? 1 : 2;
    if (!Number.isFinite(next[axis])) break;
    at[axis] += step[axis];
    next[axis] += delta[axis];
  }
  return picked;
}

// Sub-voxel centres in order of distance from a point in grid coordinates.
// Prefer stable ties so a replay and the authoritative shape always agree.
function nearestFirst(res, x, y, z) {
  const d2 = new Float64Array(res ** 3);
  const order = new Uint16Array(d2.length);
  for (let i = 0; i < d2.length; i++) {
    const dx = (i % res) + .5 - x;
    const dy = (((i / res) | 0) % res) + .5 - y;
    const dz = ((i / (res * res)) | 0) + .5 - z;
    d2[i] = dx * dx + dy * dy + dz * dz;
    order[i] = i;
  }
  return order.sort((a, b) => d2[a] - d2[b] || a - b);
}

// The 4³ grid has 64 possible contact centres and six neighbours per cell.
const rimOrders = [];
const adjacent = Array.from({ length: SHAPE_RES ** 3 }, (_, i) => {
  const neighbours = [];
  for (const step of [1, SHAPE_RES, SHAPE_RES ** 2]) {
    const axis = Math.floor(i / step) % SHAPE_RES;
    if (axis > 0) neighbours.push(i - step);
    if (axis + 1 < SHAPE_RES) neighbours.push(i + step);
  }
  return neighbours;
});

// Grow one connected remnant away from the contact. Successive hits from
// different angles would otherwise leave single cubes suspended in a hole.
// If the first corner is already isolated, try the next component. Each
// cell can enter the remnant only once, even on a fragmented block.
function keepConnected(live, indices, order, keep) {
  const loose = 1, edge = 2, kept = 3, rejected = 4;
  const state = new Uint8Array(order.length);
  for (const i of order) if (live.cells[i]) state[i] = loose;
  for (const i of indices) state[i] = 0;
  let count = 0;
  while (count < keep) {
    const want = count ? edge : loose;
    let k = order.length - 1;
    while (k >= 0 && state[order[k]] !== want) k--;
    if (k < 0) {
      if (!count) return false;
      for (const i of order) if (state[i] === kept) state[i] = rejected;
      count = 0;
      continue;
    }
    const i = order[k];
    state[i] = kept;
    count++;
    for (const j of adjacent[i]) if (state[j] === loose) state[j] = edge;
  }
  for (const i of order) if (state[i] && state[i] !== kept) indices.add(i);
  return true;
}

// The rim breaks away around the current contact. Previous cuts, including
// mining and blast damage, count towards the target volume. Plain blocks and
// substantial authored shapes widen proportionally to their authored volume;
// thin authored parts (rails, slats) and intact framed glass keep exact cuts.
function widenCut(live, sub, spent, indices, total = live.cells.length) {
  const { res, cells } = live;
  const { quanta, collapseShare } = FINE_DAMAGE_RULES;
  const through = res / quanta;
  const minKeep = Math.ceil(total * collapseShare);
  const limit = total - minKeep;
  const start = (res * total) / cells.length;
  const target = Math.min(limit, Math.round(start + (limit - start) * (spent - through) / (1 - through)));
  const needed = target - (total - live.count);
  if (indices.size >= needed) return;
  const [x, y, z] = sub;
  const key = x + res * (y + res * z);
  const order = rimOrders[key] ??= nearestFirst(res, x + .5, y + .5, z + .5);
  if (keepConnected(live, indices, order, live.count - needed)) return;
  // The direct cut already split the block into smaller parts. Keep the
  // opening and volume budget even when no one component is large enough.
  const rim = [];
  for (const i of order) {
    if (!cells[i] || indices.has(i)) continue;
    rim.push(i);
    indices.add(i);
    if (indices.size >= needed) break;
  }
  return rim;
}

// Only the split fallback can leave a loose cube after widening. Spend a
// rim cut on that cube instead. The direct path and earlier holes are never
// available for this exchange, and a cube held by the next block stays put.
function trimLooseCubes(x, y, z, cells, indices, rim, ctx) {
  const held = i => adjacent[i].some(j => cells[j] && !indices.has(j));
  const r = SHAPE_RES;
  for (let i = 0; i < cells.length; i++) {
    if (!cells[i] || indices.has(i) || held(i)) continue;
    const ix = i % r, iy = Math.floor(i / r) % r, iz = Math.floor(i / (r * r));
    const px = x + (ix + .5) / r, py = y + (iy + .5) / r, pz = z + (iz + .5) / r;
    if (((ix === 0 || ix === r - 1) && voxelPoint(ctx, px + (ix ? 1 : -1) / r, py, pz))
      || ((iy === 0 || iy === r - 1) && voxelPoint(ctx, px, py + (iy ? 1 : -1) / r, pz))
      || ((iz === 0 || iz === r - 1) && voxelPoint(ctx, px, py, pz + (iz ? 1 : -1) / r))) continue;
    indices.add(i);
    const replacement = rim.findLast(j => indices.has(j) && held(j));
    indices.delete(replacement ?? i);
  }
}

/** Without a line of travel (a crush): the highest sub-voxels first, in index order. */
function fromTop(shape, count) {
  const { res, cells } = shape;
  const picked = new Set();
  for (let y = res - 1; y >= 0; y--) {
    for (let z = 0; z < res; z++) {
      for (let x = 0; x < res; x++) {
        const i = x + res * (y + res * z);
        if (!cells[i]) continue;
        picked.add(i);
        if (picked.size >= count) return picked;
      }
    }
  }
  return picked;
}

/**
 * Remove the sub-voxels `indices` from a cell and publish the result. Clip
 * the cut to the minimum fill on balanced maps. Custom maps can opt into
 * collapse instead, in which case the caller destroys the whole cell.
 */
function carve(x, y, z, live, indices, cause, ctx, mayCollapse = true) {
  if (!indices.size) return NOTHING;
  const authored = authoredShape(x, y, z, ctx)?.count ?? live.cells.length;
  const typeBefore = ctx.getBlock(x, y, z);
  const body = bodyMaterial(x, y, z, typeBefore, ctx);
  const spare = mayCollapse ? live.count - Math.ceil(authored * FINE_DAMAGE_RULES.collapseShare) : live.count;
  if (!ctx.preserveCellBalance && indices.size > spare) {
    return { removed: indices.size, collapsed: true };
  }
  // Chipping never spends another material's HP nor bypasses the mining
  // count. Keep the last bit of the supporting material until the normal
  // whole-cell break, even if a different decorative material dominates.
  const cells = live.cells.slice();
  let removed = 0, lastBody = -1;
  for (const index of indices) {
    if (removed >= spare) break;
    if (cells[index] === body) lastBody = index;
    cells[index] = AIR;
    removed++;
  }
  if (ctx.preserveCellBalance && lastBody >= 0 && !cells.includes(body)) {
    cells[lastBody] = body;
    removed--;
  }
  if (!removed) return NOTHING;
  const shape = createShape(live.res, cells);
  const key = keyOf(x, y, z);
  const maxBefore = cellMaxHp(x, y, z, typeBefore, ctx);
  const beforeShape = ctx.shapeAt(x, y, z);
  ctx.attributeBlocks?.(cause);
  // A window can retain GLASS as its coarse id until the pane breaks. The
  // surviving frame then becomes the coarse block, with its prior damage.
  const placed = ctx.preserveCellBalance
    ? ctx.setCell(x, y, z, shape.cells.includes(typeBefore) ? typeBefore : body, shape)
    : ctx.setShape(x, y, z, shape);
  ctx.attributeBlocks?.(null);
  if (placed === false) return NOTHING;
  // The majority material may have flipped: keep the damaged share, not the number.
  const type = ctx.getBlock(x, y, z);
  if (ctx.blockGlass?.has(key) && !shape?.cells.some(isGlassMaterial)) ctx.blockGlass.delete(key);
  const hp = ctx.blockHp.get(key);
  if (type !== typeBefore && type !== AIR && hp !== undefined) {
    ctx.blockHp.set(key, (hp / maxBefore) * cellMaxHp(x, y, z, type, ctx));
  }
  ctx.pushShapeDelta(x, y, z);
  ctx.onShapeChange?.(x, y, z, beforeShape, shape, cause);
  return { removed, collapsed: false };
}

/**
 * Damage that left the cell standing (`before` and `after` are its remaining HP
 * of `max`): each crossed quantum takes one sub-voxel, along `impact` when the
 * damage had a line of travel.
 */
export function carveByDamage(x, y, z, max, before, after, impact, cause, ctx) {
  const { quanta, craterStart, craterMinFill } = FINE_DAMAGE_RULES;
  const crossed = (hp) => Math.floor((quanta * (max - hp)) / max + 1e-9);
  const count = crossed(after) - crossed(before);
  const live = count > 0 ? liveShape(x, y, z, ctx) : null;
  if (!live) return NOTHING;
  const indices = impact?.sub && impact.d ? alongRay(live, impact.sub, impact.d, count) : fromTop(live, count);
  const spent = (max - after) / max;
  const authored = authoredShape(x, y, z, ctx);
  const canWiden = authored
    ? authored.fill >= craterMinFill && !live.cells.some(isGlassMaterial)
    : !ctx.templateShape(x, y, z);
  if (ctx.preserveCellBalance && spent >= craterStart && impact?.sub && impact.d
    && indices.size && live.res === SHAPE_RES && canWiden) {
    const rim = widenCut(live, impact.sub, spent, indices, authored?.count ?? live.cells.length);
    if (rim) trimLooseCubes(x, y, z, live.cells, indices, rim, ctx);
  }
  return carve(x, y, z, live, indices, cause, ctx);
}

/** Every glass sub-voxel of a framed cell goes; the frame never collapses with them. */
export function shatterGlass(x, y, z, cause, ctx) {
  const live = ctx.shapeAt(x, y, z);
  if (!live) return NOTHING;
  const indices = new Set();
  for (let i = 0; i < live.cells.length; i++) if (isGlassMaterial(live.cells[i])) indices.add(i);
  ctx.blockGlass?.delete(keyOf(x, y, z));
  return carve(x, y, z, live, indices, cause, ctx, false);
}

/**
 * Damage on the pane of a framed cell. It accumulates apart from the frame's HP
 * and shatters the glass at the glass block's HP. Returns the pane's progress.
 */
export function damageGlass(x, y, z, material, damage, cause, ctx) {
  const key = keyOf(x, y, z);
  const dealt = ctx.blockGlass.get(key) ?? 0;
  const total = dealt + damage, hp = glassHp(material);
  if (total >= hp) shatterGlass(x, y, z, cause, ctx);
  else ctx.blockGlass.set(key, total);
  return { previousProgress: dealt / hp, progress: Math.min(1, total / hp) };
}

// A round cavity widens around the actual point of contact. The amount
// removed per swing scales with the whole cell's authored mining count.
// Leave a reachable back to the cut until the final swing: even a player
// already at full reach must be able to keep mining without moving.
function miningCut(live, hit, point, ctx, { dir, reach, hits, required }) {
  const { x, y, z } = hit;
  const { res, cells } = live;
  const authored = authoredShape(x, y, z, ctx)?.count ?? cells.length;
  const share = Math.floor(authored * (1 - FINE_DAMAGE_RULES.collapseShare)) / required;
  const count = Math.ceil(share * hits) - Math.ceil(share * (hits - 1));
  const indices = new Set();
  if (!count) return indices;
  const ox = point[0] - x, oy = point[1] - y, oz = point[2] - z;
  const next = cells.slice();
  for (const i of nearestFirst(res, ox * res, oy * res, oz * res)) {
    if (!cells[i]) continue;
    indices.add(i);
    next[i] = AIR;
    if (indices.size >= count) break;
  }
  if (!raycastShape({ res, cells: next }, ox, oy, oz, dir.x, dir.y, dir.z, 0, 0, 0, 0, reach)) {
    const [ix, iy, iz] = impactAt(hit, point, [dir.x, dir.y, dir.z], live.material).sub;
    indices.delete(ix + res * (iy + res * iz));
  }
  return indices;
}

/** Custom shape fixtures may opt for fixed-size half-cell cuts and collapse. */
export function carvePickaxe(hit, point, cause, ctx, swing) {
  const { x, y, z } = hit;
  const live = liveShape(x, y, z, ctx);
  if (!live) return NOTHING;
  if (ctx.preserveCellBalance) {
    return carve(x, y, z, live, miningCut(live, hit, point, ctx, swing), cause, ctx);
  }
  const { res, cells } = live;
  const size = Math.max(1, res >> 1);
  const struck = impactAt(hit, point, null, live.material).sub;
  const normal = [hit.nx, hit.ny, hit.nz], cell = [x, y, z];
  const [sx, sy, sz] = cell.map((c, axis) => {
    const start = normal[axis]
      ? (normal[axis] > 0 ? struck[axis] - size + 1 : struck[axis])
      : Math.floor((point[axis] - c) * res - size / 2 + 0.5);
    return Math.max(0, Math.min(res - size, start));
  });
  const indices = new Set();
  for (let iz = sz; iz < sz + size; iz++) {
    for (let iy = sy; iy < sy + size; iy++) {
      for (let ix = sx; ix < sx + size; ix++) {
        const i = ix + res * (iy + res * iz);
        if (cells[i]) indices.add(i);
      }
    }
  }
  return carve(x, y, z, live, indices, cause, ctx);
}

/**
 * The fringe of a blast, after the whole cells it destroys are gone: nearby
 * cells lose the sub-voxels the blast's own power curve still reaches at half
 * their resistance, glass first and then the nearest. The fringe never takes a
 * cell away (the collapse share stays), so a blast destroys exactly the cells it
 * did without shapes. `cells` are `{ x, y, z, distance }` inside the radius and
 * `clear(cell)` is the caller's line-of-sight test. Returns the cells carved.
 */
export function carveBlastFringe(cells, origin, rules, cause, ctx, clear) {
  const { fringeCells, fringeShare, collapseShare } = FINE_DAMAGE_RULES;
  const radius = rules.terrainRadius;
  if (!(radius > 0 && rules.terrainPower > 0)) return 0;
  // Invert the terrain falloff once per material. The hot loop can compare
  // squared distances instead of computing a power for every sub-voxel.
  const limits = [];
  function reachSquared(material) {
    const threshold = GRENADE_RESISTANCE[material] * fringeShare;
    if (!(threshold <= rules.terrainPower)) return -1;
    const reach = radius * (1 - Math.pow(threshold / rules.terrainPower, 1 / .58));
    return reach * reach;
  }
  let carved = 0;
  cells.sort((a, b) => a.distance - b.distance);
  for (const cell of cells) {
    if (carved >= fringeCells) break;
    const { x, y, z } = cell;
    const live = liveShape(x, y, z, ctx);
    if (!live) continue;
    const { res } = live;
    const authored = authoredShape(x, y, z, ctx)?.count ?? live.cells.length;
    const spare = live.count - Math.ceil(authored * collapseShare);
    if (spare <= 0) continue;
    const reached = [];
    for (let i = 0; i < live.cells.length; i++) {
      const material = live.cells[i];
      if (!material) continue;
      const limit = limits[material] ??= reachSquared(material);
      if (limit < 0) continue;
      const dx = x + ((i % res) + .5) / res - origin[0];
      const dy = y + ((((i / res) | 0) % res) + .5) / res - origin[1];
      const dz = z + (((i / (res * res)) | 0) + .5) / res - origin[2];
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 <= limit) reached.push({ i, order: isGlassMaterial(material) ? d2 - radius * radius : d2 });
    }
    if (!reached.length || !clear(cell)) continue;
    reached.sort((a, b) => a.order - b.order || a.i - b.i);
    const indices = new Set(reached.slice(0, spare).map((voxel) => voxel.i));
    const type = ctx.getBlock(x, y, z);
    const result = carve(x, y, z, live, indices, cause, ctx, false);
    if (!result.removed) continue;
    carved++;
    ctx.pushEvent({ t: 'ev', kind: 'blockDamage', x, y, z, v: ctx.getBlock(x, y, z), from: type,
      previousProgress: Math.max(0, 1 - live.count / authored),
      progress: Math.min(1, 1 - (live.count - result.removed) / authored) });
  }
  return carved;
}
