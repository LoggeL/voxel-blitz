// Server side of shaped cells (shared/world/voxel-shapes.js): the solidity
// projectiles and hazards use, and fine damage on maps that opt in
// (meta.voxelShapes.damage, `ctx.fineDamage`), where bullets, the pickaxe and
// blasts remove sub-voxels of a cell before the cell itself goes. The callers
// keep the whole-cell rules (HP, mining count, destroyBlock); this module
// decides what to carve and publishes the new shape.
// docs/structural-physics.md, "Fine damage".

import { AIR, BLOCK_HP, GLASS, GRENADE_RESISTANCE } from '../../shared/world/blocks.js';
import {
  SHAPE_RES, carveShape, fullShape, isGlassMaterial, isShapeMaterial, pointSolid, withShapes,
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
  /** Gunfire: one sub-voxel goes for every crossed 1/16 of the cell's max HP. */
  quanta: 16,
  /** A thin authored part keeps at least this share of its material's block HP. */
  minHpFill: 0.25,
  /** With fewer sub-voxels left than this share of the authored count, the cell goes. */
  collapseShare: 0.25,
  /** Blasts carve sub-voxels whose power reaches this share of their resistance. */
  fringeShare: 0.5,
  /** Cells one blast may carve (never destroy) beyond the ones it destroys. */
  fringeCells: 48,
});

const keyOf = (x, y, z) => `${x},${y},${z}`;
const NOTHING = Object.freeze({ removed: 0, collapsed: false });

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
 * Full HP of the cell. Scaled by the AUTHORED fill, never the current one: the
 * stored damage would otherwise drift with every carve.
 */
export function cellMaxHp(x, y, z, type, ctx) {
  const hp = BLOCK_HP[type];
  if (!ctx.fineDamage) return hp;
  const base = authoredShape(x, y, z, ctx);
  return base ? hp * Math.max(FINE_DAMAGE_RULES.minHpFill, base.fill) : hp;
}

/** Glass in a cell that is something else: it breaks on its own, the frame stays. */
export const isFramedGlass = (type, material) => isGlassMaterial(material) && !isGlassMaterial(type);

const glassHp = (material) => BLOCK_HP[material] ?? BLOCK_HP[GLASS];

/** The HP a round still has to break where it struck `material` of this cell. */
export function contactHp(x, y, z, type, material, ctx) {
  const key = keyOf(x, y, z);
  if (ctx.fineDamage && isFramedGlass(type, material)) return glassHp(material) - (ctx.blockGlass?.get(key) ?? 0);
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
    return Math.max(0, Math.min(SHAPE_RES - 1, Math.floor((point[axis] - c) * SHAPE_RES)));
  });
  return { sub, mat: type, d };
}

/** The live shape of a solid cell; a full block reads as a full shape. */
function liveShape(x, y, z, ctx) {
  const shape = ctx.shapeAt(x, y, z);
  if (shape) return shape;
  const type = ctx.getBlock(x, y, z);
  return type !== AIR && isShapeMaterial(type) ? fullShape(type) : null;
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
 * Remove the sub-voxels `indices` from a cell and publish the result. When too
 * little would remain nothing is written and `collapsed` is true: the caller
 * destroys the whole cell with its normal rules.
 */
function carve(x, y, z, live, indices, cause, ctx, mayCollapse = true) {
  if (!indices.size) return NOTHING;
  const authored = authoredShape(x, y, z, ctx)?.count ?? live.cells.length;
  if (mayCollapse && live.count - indices.size < authored * FINE_DAMAGE_RULES.collapseShare) {
    return { removed: indices.size, collapsed: true };
  }
  const { res } = live;
  const { shape } = carveShape(live, (ix, iy, iz) => indices.has(ix + res * (iy + res * iz)));
  const key = keyOf(x, y, z);
  const typeBefore = ctx.getBlock(x, y, z);
  const maxBefore = cellMaxHp(x, y, z, typeBefore, ctx);
  ctx.attributeBlocks?.(cause);
  const placed = ctx.setShape(x, y, z, shape);
  ctx.attributeBlocks?.(null);
  if (placed === false) return NOTHING;
  // The majority material may have flipped: keep the damaged share, not the number.
  const type = ctx.getBlock(x, y, z);
  const hp = ctx.blockHp.get(key);
  if (type !== typeBefore && type !== AIR && hp !== undefined) {
    ctx.blockHp.set(key, (hp / maxBefore) * cellMaxHp(x, y, z, type, ctx));
  }
  ctx.pushShapeDelta(x, y, z);
  return { removed: indices.size, collapsed: false };
}

/**
 * Damage that left the cell standing (`before` and `after` are its remaining HP
 * of `max`): each crossed quantum takes one sub-voxel, along `impact` when the
 * damage had a line of travel.
 */
export function carveByDamage(x, y, z, max, before, after, impact, cause, ctx) {
  const { quanta } = FINE_DAMAGE_RULES;
  const crossed = (hp) => Math.floor((quanta * (max - hp)) / max + 1e-9);
  const count = crossed(after) - crossed(before);
  const live = count > 0 ? liveShape(x, y, z, ctx) : null;
  if (!live) return NOTHING;
  const indices = impact?.sub && impact.d ? alongRay(live, impact.sub, impact.d, count) : fromTop(live, count);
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

/**
 * One pickaxe swing removes the half-cell cube (2x2x2 of 4x4x4) at the contact:
 * inward from the struck face, around the contact point across it.
 */
export function carvePickaxe(hit, point, cause, ctx) {
  const { x, y, z } = hit;
  const live = liveShape(x, y, z, ctx);
  if (!live) return NOTHING;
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
      const resistance = material ? GRENADE_RESISTANCE[material] : Infinity;
      if (!Number.isFinite(resistance)) continue;
      const distance = Math.hypot(
        x + ((i % res) + 0.5) / res - origin[0],
        y + ((((i / res) | 0) % res) + 0.5) / res - origin[1],
        z + (((i / (res * res)) | 0) + 0.5) / res - origin[2],
      );
      const power = rules.terrainPower * Math.pow(Math.max(0, 1 - distance / radius), 0.58);
      if (power >= resistance * fringeShare) reached.push({ i, order: isGlassMaterial(material) ? distance - radius : distance });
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
