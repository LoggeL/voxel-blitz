// Invasion build catalog, voxel shapes and placement predicate. The server
// decides with it and the client draws its ghost with it, so both see the same answer.
import { priceFactor } from './extras/encore.js';
import {
  AIR, ASPHALT, BAILEY_EARTH, BAILEY_GRAVEL, BAILEY_STRAW, BAILEY_TURF, BARRICADE, BUS_YELLOW, CONCRETE, MC_COBBLE, METAL, PALE, RUST, SOOT_BRICK, STRUCTURE_GROUND,
} from '../world/blocks.js';

const entry = (name, cost, hp, size, block, blocksNav, buildMs, extra = {}) =>
  Object.freeze({ name, cost, hp, size: Object.freeze(size), block, blocksNav, buildMs, ...extra });

/**
 * kind -> { name, cost, hp, size: [width, height, depth], block, blocksNav, buildMs, breach?, run?, cap? }.
 * `width` runs across the facing, `depth` along it. `block` is the main voxel (null: no voxels).
 * `buildMs` is the construction time during a wave, `breach` announces a collapse as a breach,
 * kinds with the same `run` snap onto each other into one line, `cap` limits how many one line may have.
 */
export const BUILD_CATALOG = Object.freeze({
  sandbags: entry('SANDBAGS', 60, 600, [4, 1, 1], BARRICADE, true, 2500, { run: 'wall' }),
  wall: entry('WALL', 150, 2400, [4, 3, 1], CONCRETE, true, 5000, { breach: true, run: 'wall' }),
  steelwall: entry('STEEL WALL', 300, 5500, [4, 4, 1], METAL, true, 7000, { breach: true, run: 'wall' }),
  gate: entry('GATE', 300, 3000, [7, 4, 1], METAL, true, 7000, { breach: true, run: 'wall' }),
  wire: entry('RAZOR WIRE', 80, 300, [4, 1, 2], null, false, 2000, { run: 'wire' }),
  // Traps do not block the flow field: infantry walks between them, heavy units and rams are stopped by the kind.
  traps: entry('TANK TRAPS', 120, 1800, [5, 2, 2], METAL, false, 4000, { run: 'traps' }),
  mines: entry('MINES', 200, 1, [3, 1, 3], null, false, 2000),
  mgturret: entry('MG TURRET', 550, 700, [2, 2, 2], BARRICADE, true, 5000),
  atturret: entry('AT TURRET', 950, 900, [3, 2, 3], CONCRETE, true, 6000),
  ammo: entry('AMMO CRATE', 200, 300, [2, 1, 1], BARRICADE, true, 3000),
  tesla: entry('TESLA COIL', 550, 750, [2, 2, 2], METAL, true, 6000),
  flame: entry('FLAME TURRET', 400, 1200, [2, 3, 2], CONCRETE, true, 5500),
  mortar: entry('MORTAR PIT', 900, 800, [3, 2, 3], BARRICADE, true, 7000),
  railgun: entry('RAILGUN', 1800, 1000, [3, 2, 3], METAL, true, 9000, { cap: 2 }),
  // Contraptions (extras/contraptions.js). The thresher's voxels are its two posts: the gap between them is the way in.
  springplate: entry('SPRING PLATE', 250, 450, [3, 1, 3], null, false, 3500, { cap: 4 }),
  thresher: entry('THRESHER', 700, 1500, [6, 3, 2], METAL, true, 7000, { run: 'wall', cap: 2 }),
  wreckarm: entry('WRECKING ARM', 1200, 1100, [3, 2, 3], CONCRETE, true, 9000, { cap: 1 }),
  trebuchet: entry('JUNK TREBUCHET', 850, 850, [3, 2, 3], METAL, true, 8000, { cap: 1 }),
});

/** Price of `kind` at depth `z` under the terms of the team's doctrine (null: the catalog's price). `laneZ`: the front post's z. */
export const buildPrice = (kind, terms = null, z = null, laneZ = null) => Math.ceil((BUILD_CATALOG[kind]?.cost ?? 0) * priceFactor(kind, terms, z, laneZ));

/** Wire order of kinds: structure snapshot rows carry this index. Append only. */
export const BUILD_KINDS = Object.freeze(Object.keys(BUILD_CATALOG));
export const buildKindCode = kind => BUILD_KINDS.indexOf(kind);

/** [across, along] unit steps in cells of each facing 0..3 (0: front toward +X, the enemy). */
export const BUILD_FACINGS = Object.freeze([
  Object.freeze({ across: Object.freeze([0, 1]), along: Object.freeze([1, 0]) }),
  Object.freeze({ across: Object.freeze([-1, 0]), along: Object.freeze([0, 1]) }),
  Object.freeze({ across: Object.freeze([0, -1]), along: Object.freeze([-1, 0]) }),
  Object.freeze({ across: Object.freeze([1, 0]), along: Object.freeze([0, -1]) }),
]);

/** Where the firing slit of a kind sits: [across index, level]. */
export const BUILD_SLITS = Object.freeze({ wall: Object.freeze([2, 1]), steelwall: Object.freeze([1, 1]) });

const WALL_KINDS = new Set(['sandbags', 'wall', 'steelwall', 'gate']);
const WALL_MOUNT_SUPPORTS = new Set(['wall', 'steelwall']);
const WALL_MOUNTABLE = new Set(['mgturret', 'atturret', 'tesla', 'flame', 'mortar', 'railgun']);

/** Does `kind` connect, merge seams and form corner pillars with neighbouring walls? */
export const isWallKind = kind => WALL_KINDS.has(kind);
/** Can defensive turrets be mounted directly on top of `kind`? */
export const isWallMountSupport = kind => WALL_MOUNT_SUPPORTS.has(kind);
/** Can `kind` be mounted on top of a player-built wall or wall corner? */
export const isWallMountable = kind => WALL_MOUNTABLE.has(kind);

// Local voxel shapes: [a, level, b, block, door?] with a = 0..width-1 across and b along the
// facing (0 = the anchor row, -1 = behind it, toward home). Kinds not listed fill their box.
const SHAPES = {
  wall() {
    const out = [];
    for (let a = 0; a < 4; a++) {
      out.push([a, 0, 0, SOOT_BRICK]);
      if (a !== 2) out.push([a, 1, 0, CONCRETE]);
      out.push([a, 2, 0, PALE]);
    }
    out.push([0, 0, -1, CONCRETE], [0, 1, -1, CONCRETE]);
    return out;
  },
  steelwall() {
    const out = [];
    for (let a = 0; a < 4; a++) for (let y = 0; y < 4; y++) {
      if (a === 1 && y === 1) continue;
      out.push([a, y, 0, y === 3 ? BUS_YELLOW : METAL]);
    }
    out.push([0, 0, -1, RUST], [0, 1, -1, RUST], [0, 2, -1, RUST], [3, 0, -1, RUST], [3, 1, -1, RUST]);
    return out;
  },
  gate() {
    const out = [];
    for (const a of [0, 6]) {
      for (let y = 0; y < 4; y++) out.push([a, y, 0, y === 3 ? BUS_YELLOW : CONCRETE]);
      out.push([a, 0, -1, CONCRETE], [a, 1, -1, CONCRETE]);
    }
    for (let a = 1; a < 6; a++) for (let y = 0; y < 3; y++) out.push([a, y, 0, METAL, true]);
    return out;
  },
  mortar() {
    // A floor and a ring of bags around the tube.
    const out = [];
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) {
      out.push([a, 0, b, BARRICADE]);
      if (a !== 1 || b !== 1) out.push([a, 1, b, BARRICADE]);
    }
    return out;
  },
  thresher() {
    const out = [];
    for (const a of [0, 5]) for (let y = 0; y < 3; y++) for (let b = 0; b < 2; b++) out.push([a, y, b, y === 2 ? BUS_YELLOW : METAL]);
    return out;
  },
  traps() {
    const out = [];
    for (const [a, b] of [[0, 0], [2, 1], [4, 0]]) out.push([a, 0, b, METAL], [a, 1, b, METAL]);
    return out;
  },
};

/**
 * The voxels of a structure anchored at `cell` {x, y, z}: centred across, bottom row at y.
 * -> [{ x, y, z, block, a, level, b, door }], bottom row first.
 */
export function buildShape(kind, cell, facing) {
  const def = Object.hasOwn(BUILD_CATALOG, kind) ? BUILD_CATALOG[kind] : null, dir = BUILD_FACINGS[facing];
  if (!def || !dir) return [];
  const [w, h, d] = def.size, start = -Math.floor(w / 2);
  let local = SHAPES[kind]?.();
  if (!local) {
    local = [];
    for (let y = 0; y < h; y++) for (let a = 0; a < w; a++) for (let b = 0; b < d; b++) local.push([a, y, b, def.block]);
  }
  return local.map(([a, level, b, block, door]) => ({
    x: cell.x + dir.across[0] * (start + a) + dir.along[0] * b, y: cell.y + level,
    z: cell.z + dir.across[1] * (start + a) + dir.along[1] * b, block, a, level, b, door: !!door,
  })).sort((p, q) => p.level - q.level || p.a - q.a);
}

/** The way through a kind that stands around an opening: columns [x, z] of it at `cell`, or null. */
export function gapColumns(kind, cell, facing) {
  if (kind !== 'thresher') return null;
  const [w, , d] = BUILD_CATALOG[kind].size, { across, along } = BUILD_FACINGS[facing], start = -Math.floor(w / 2), out = [];
  for (let a = 1; a < w - 1; a++) for (let b = 0; b < d; b++) out.push([cell.x + across[0] * (start + a) + along[0] * b, cell.z + across[1] * (start + a) + along[1] * b]);
  return out;
}

/** Voxel cells [x, y, z] of a structure anchored at `cell`, before it is fitted to the ground. */
export function buildFootprint(kind, cell, facing) {
  return buildShape(kind, cell, facing).map(c => [c.x, c.y, c.z]);
}

/** Main-row (b = 0) span of a wall/run structure at `cell` with `facing`, or null. */
export function wallRunSpan(kind, cell, facing) {
  const def = Object.hasOwn(BUILD_CATALOG, kind) ? BUILD_CATALOG[kind] : null, dir = BUILD_FACINGS[facing];
  if (!def || !dir) return null;
  const [w, h] = def.size, start = -Math.floor(w / 2);
  const [ax, az] = dir.across, [lx, lz] = dir.along;
  return {
    x0: cell.x + ax * start, z0: cell.z + az * start,
    x1: cell.x + ax * (start + w - 1), z1: cell.z + az * (start + w - 1),
    ax, az, lx, lz, w, h, y: cell.y, start,
  };
}

/** Anchor {x, z} so that `kind` with `facing` places its a = 0 cell (or a = w - 1 when `atEnd`) at (x, z). */
export function anchorForEnd(kind, facing, x, z, atEnd = false) {
  const def = BUILD_CATALOG[kind], dir = BUILD_FACINGS[facing];
  if (!def || !dir) return { x, z };
  const w = def.size[0], start = -Math.floor(w / 2), offset = atEnd ? start + w - 1 : start;
  return { x: x - dir.across[0] * offset, z: z - dir.across[1] * offset };
}

/**
 * Smart wall/run snapping against existing structure rows: straight continuations (both same and reversed
 * facing, aligning slits/buttresses when `!lockFacing`), 90-degree L-corners at wall vertices ("Eckpunkte"),
 * and T-junctions flush against wall sides. Returns `{ x, y, z, facing, snapped, level?, vertex? }`.
 */
export function snapWallPlacement(kind, cell, facing, rows, { range = 3.0, lockFacing = false, allowTee = true, occupied = null, buttress = null } = {}) {
  const def = BUILD_CATALOG[kind], dir = BUILD_FACINGS[facing];
  const base = { x: cell.x, y: cell.y, z: cell.z, facing, snapped: false };
  if (!def?.run || !dir || !Array.isArray(rows) || !rows.length) return base;
  const wallLike = isWallKind(kind), w = def.size[0], start = -Math.floor(w / 2);
  let best = base, bestScore = Infinity;

  // Main-body (b = 0) occupied columns of existing live rows so snapping skips already-built slots
  // and cleanly exposes open endpoints, corners and T-junctions.
  const mainCols = new Set();
  for (const row of rows) {
    if ((row[9] !== undefined && row[9] >= 3) || Math.abs(row[4] - cell.y) > HOLLOW.fill) continue;
    const other = BUILD_CATALOG[row[1]];
    if (!other?.run) continue;
    const sp = wallRunSpan(row[1], { x: row[3], y: row[4], z: row[5] }, row[6]);
    if (!sp) continue;
    for (let a = 0; a < sp.w; a++) mainCols.add(`${sp.x0 + sp.ax * a},${sp.z0 + sp.az * a}`);
  }

  const blocked = (ax, az, cy, candFacing) => {
    const sp = wallRunSpan(kind, { x: ax, y: cy, z: az }, candFacing);
    if (!sp) return true;
    for (let a = 0; a < sp.w; a++) {
      const cx = sp.x0 + sp.ax * a, cz = sp.z0 + sp.az * a;
      if (mainCols.has(`${cx},${cz}`)) return true;
      if (occupied && occupied(cx, cy, cz) && !buttress?.(cx, cy, cz)) return true;
    }
    return false;
  };

  const consider = (ax, az, ry, candFacing, mode, vertex, maxDist, bonus = 0) => {
    // Use the candidate's true geometric midpoint for symmetric snapping on even-width walls.
    const cdir = BUILD_FACINGS[candFacing];
    const midOff = start + (w - 1) / 2;
    const midX = ax + cdir.across[0] * midOff, midZ = az + cdir.across[1] * midOff;
    const dMid = Math.hypot(midX - cell.x, midZ - cell.z);
    const dAnchor = Math.hypot(ax - cell.x, az - cell.z);
    if (Math.min(dMid, dAnchor) > maxDist + 1e-6) return;
    if (blocked(ax, az, ry > cell.y ? ry : cell.y, candFacing)) return;
    const score = dMid - bonus;
    if (score < bestScore) {
      bestScore = score;
      best = {
        x: ax, y: cell.y, z: az, facing: candFacing, snapped: mode,
        ...(vertex ? { vertex } : {}),
        ...(ry > cell.y ? { level: ry } : {}),
      };
    }
  };

  for (const row of rows) {
    const other = BUILD_CATALOG[row[1]];
    if (!other || other.run !== def.run || (row[9] !== undefined && row[9] >= 3)) continue;
    const rx = row[3], ry = row[4], rz = row[5], rf = row[6];
    if (ry - cell.y > HOLLOW.fill || cell.y - ry > 4) continue;
    const span = wallRunSpan(row[1], { x: rx, y: ry, z: rz }, rf);
    if (!span) continue;
    const { x0, z0, x1, z1, ax: oax, az: oaz, lx: olx, lz: olz, w: ow } = span;
    const vRight = [x1 + oax, z1 + oaz];
    const vLeft = [x0 - oax, z0 - oaz];

    // 1. Straight continuations past either end of `row`.
    const straightFacings = lockFacing
      ? ((facing % 2) === (rf % 2) ? [facing] : [])
      : [rf];
    for (const sf of straightFacings) {
      const sameDir = sf === rf;
      const rAnchor = anchorForEnd(kind, sf, vRight[0], vRight[1], !sameDir);
      consider(rAnchor.x, rAnchor.z, ry, sf, 'straight', null, range, 0.25);
      const lAnchor = anchorForEnd(kind, sf, vLeft[0], vLeft[1], sameDir);
      consider(lAnchor.x, lAnchor.z, ry, sf, 'straight', null, range, 0.25);
    }

    // 2. 90-degree L-corners at the vertices immediately past either end of `row`.
    if (wallLike && isWallKind(row[1])) {
      const perp = (facing % 2) !== (rf % 2);
      const outRight = (rf + 1) % 4, outLeft = (rf + 3) % 4;
      const rightFacings = lockFacing ? (perp ? [facing] : []) : [perp ? facing : outRight];
      const leftFacings = lockFacing ? (perp ? [facing] : []) : [perp ? facing : outLeft];
      for (const cf of rightFacings) {
        const a0 = anchorForEnd(kind, cf, vRight[0], vRight[1], false);
        const a1 = anchorForEnd(kind, cf, vRight[0], vRight[1], true);
        consider(a0.x, a0.z, ry, cf, 'corner', vRight, range, 0.12);
        consider(a1.x, a1.z, ry, cf, 'corner', vRight, range, 0.12);
      }
      for (const cf of leftFacings) {
        const a0 = anchorForEnd(kind, cf, vLeft[0], vLeft[1], false);
        const a1 = anchorForEnd(kind, cf, vLeft[0], vLeft[1], true);
        consider(a0.x, a0.z, ry, cf, 'corner', vLeft, range, 0.12);
        consider(a1.x, a1.z, ry, cf, 'corner', vLeft, range, 0.12);
      }

      // 3. T-junctions flush against either side of `row`'s solid columns.
      if (allowTee) {
        const teeFacings = lockFacing ? (perp ? [facing] : []) : [perp ? facing : outRight];
        const teeRange = range * 0.72;
        for (let a = 0; a < ow; a++) {
          if (row[1] === 'gate' && a > 0 && a < ow - 1) continue;
          const px = x0 + oax * a, pz = z0 + oaz * a;
          for (const side of [1, -1]) {
            const sx = px + olx * side, sz = pz + olz * side;
            for (const tf of teeFacings) {
              const [tax, taz] = BUILD_FACINGS[tf].across;
              const extendsOut = tax * olx * side + taz * olz * side > 0;
              const anchor = anchorForEnd(kind, tf, sx, sz, !extendsOut);
              consider(anchor.x, anchor.z, ry, tf, 'tee', [px, pz], teeRange, -0.15);
            }
          }
        }
      }
    }
  }
  return best;
}

/**
 * Anchor for `kind` aimed at `cell` so that it continues a neighbouring segment without a gap
 * (collinear continuation or 90-degree corner matching `facing`).
 * `rows`: structure snapshot rows [id, kind, line, x, y, z, facing, ...]. Returns a new {x, y, z}
 * (the input cell when nothing is within `range`); `level` is the neighbour's height where it stands above `cell`.
 */
export function snapBuildCell(kind, cell, facing, rows, range = 2.6) {
  const res = snapWallPlacement(kind, cell, facing, rows, { range, lockFacing: true, allowTee: false });
  return { x: res.x, y: res.y, z: res.z, ...(res.level !== undefined ? { level: res.level } : {}) };
}

/**
 * Shared wall topology across live wall structures (snapshot rows or server structure objects):
 * identifies merged straight seams, free endpoints and corner/T/cross pillars ("Eckpunkte").
 */
export function computeWallJoints(items) {
  const columns = new Map();
  const key = (x, z) => `${x},${z}`;
  for (const item of items ?? []) {
    const isRow = Array.isArray(item);
    const id = isRow ? item[0] : item?.id;
    const kind = isRow ? item[1] : item?.kind;
    const stage = isRow ? (item[9] ?? 0) : (item?.stage ?? 0);
    if (!isWallKind(kind) || stage >= 3) continue;
    const x = isRow ? item[3] : item.x, y = isRow ? item[4] : item.y, z = isRow ? item[5] : item.z, facing = isRow ? item[6] : item.facing;
    const span = wallRunSpan(kind, { x, y, z }, facing);
    if (!span) continue;
    const topY = y + span.h;
    for (let a = 0; a < span.w; a++) {
      if (kind === 'gate' && a > 0 && a < span.w - 1) continue;
      const cx = span.x0 + span.ax * a, cz = span.z0 + span.az * a;
      const k = key(cx, cz);
      const entry = { id, kind, x: cx, z: cz, y, topY, h: span.h, facing, a, w: span.w };
      const prev = columns.get(k);
      if (!prev) columns.set(k, { ...entry, items: [entry] });
      else {
        prev.items.push(entry);
        if (topY > prev.topY) Object.assign(prev, entry);
      }
    }
  }
  const corners = [];
  for (const col of columns.values()) {
    let mask = 0;
    const link = (nx, nz, bit) => {
      const nb = columns.get(key(nx, nz));
      if (!nb) return;
      if (Math.max(col.y, nb.y) < Math.min(col.topY, nb.topY)) mask |= bit;
    };
    link(col.x + 1, col.z, 1);
    link(col.x - 1, col.z, 2);
    link(col.x, col.z + 1, 4);
    link(col.x, col.z - 1, 8);
    const hasX = (mask & 3) !== 0, hasZ = (mask & 12) !== 0;
    const degree = ((mask & 1) ? 1 : 0) + ((mask & 2) ? 1 : 0) + ((mask & 4) ? 1 : 0) + ((mask & 8) ? 1 : 0);
    col.mask = mask;
    col.degree = degree;
    col.corner = hasX && hasZ;
    col.junction = col.corner ? (degree === 2 ? 'corner' : degree === 3 ? 'tee' : 'cross') : (degree <= 1 ? 'end' : 'straight');
    if (col.corner) corners.push(col);
  }
  return { columns, corners };
}

/**
 * Evaluate whether `kind` (a wall-mountable turret) has stable structural support from walls underneath
 * its `bottomCells` ([{x, y, z}]). Used by both checkPlacement and runtime server support audits.
 */
export function evaluateWallMount(kind, bottomCells, wallSupport, solid = null) {
  if (!isWallMountable(kind) || !wallSupport || !bottomCells?.length) return { ok: false, wallCount: 0, supports: [] };
  const def = BUILD_CATALOG[kind];
  const minWall = Math.min(def.size[0], def.size[2]);
  const wallCells = [], supported = [], supports = new Set();
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  let bx0 = Infinity, bx1 = -Infinity, bz0 = Infinity, bz1 = -Infinity;
  for (const c of bottomCells) {
    bx0 = Math.min(bx0, c.x); bx1 = Math.max(bx1, c.x + 1);
    bz0 = Math.min(bz0, c.z); bz1 = Math.max(bz1, c.z + 1);
    const sup = wallSupport(c.x, c.y - 1, c.z);
    if (sup) {
      wallCells.push(c);
      supported.push(c);
      if (typeof sup === 'string') supports.add(sup);
      else if (sup && typeof sup === 'object' && sup.id) supports.add(sup.id);
      x0 = Math.min(x0, c.x); x1 = Math.max(x1, c.x + 1);
      z0 = Math.min(z0, c.z); z1 = Math.max(z1, c.z + 1);
    } else if (solid?.(c.x, c.y - 1, c.z)) {
      supported.push(c);
    }
  }
  if (wallCells.length < minWall) return { ok: false, wallCount: wallCells.length, supports: [...supports] };
  const cx = (bx0 + bx1) / 2, cz = (bz0 + bz1) / 2;
  const dx = Math.max(x0 - cx, 0, cx - x1), dz = Math.max(z0 - cz, 0, cz - z1);
  if (Math.hypot(dx, dz) > 0.6) return { ok: false, wallCount: wallCells.length, supports: [...supports] };
  if (wallCells.length * 2 < bottomCells.length) {
    for (const c of bottomCells) {
      if (!supported.some(s => Math.abs(s.x - c.x) <= 1 && Math.abs(s.z - c.z) <= 1)) {
        return { ok: false, wallCount: wallCells.length, supports: [...supports] };
      }
    }
  }
  return { ok: true, wallCount: wallCells.length, supports: [...supports] };
}

/**
 * Snap a wall-mountable turret aimed at/near a wall top (`cell.y`) onto the best balanced wall or
 * corner-bastion position within 1 cell. Returns `{ x, y, z, onWall: true, snapped, wallCount }` or null.
 */
export function snapTurretToWall(kind, cell, facing, env) {
  if (!isWallMountable(kind) || !env?.wallSupport || !cell) return null;
  const def = BUILD_CATALOG[kind];
  if (!def || !BUILD_FACINGS[facing]) return null;
  const y = cell.y;
  let best = null, bestScore = Infinity;
  const terrainSolid = (x, cy, z) => !!env.solid?.(x, cy, z) && !env.occupied?.(x, cy, z);
  for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
    const cand = { x: cell.x + dx, y, z: cell.z + dz };
    const shape = buildShape(kind, cand, facing);
    if (!shape.length) continue;
    let clear = true;
    for (const c of shape) {
      if (env.occupied?.(c.x, c.y, c.z) || env.solid?.(c.x, c.y, c.z)) { clear = false; break; }
    }
    if (!clear) continue;
    const bottom = shape.filter(c => c.level === 0);
    if (bottom.some(c => env.occupied?.(c.x, c.y - 1, c.z) && !env.wallSupport(c.x, c.y - 1, c.z))) continue;
    const mount = evaluateWallMount(kind, bottom, env.wallSupport, terrainSolid);
    if (!mount.ok) continue;
    // Prefer wall corners (more wall cells), close to aim, and for 2x2 turrets front-cantilevered (b = 0 on wall) for downward LOS.
    const frontRowOnWall = def.size[2] === 2 && bottom.filter(c => c.b === 0 && env.wallSupport(c.x, c.y - 1, c.z)).length === def.size[0];
    const score = Math.hypot(dx, dz) - mount.wallCount * 0.45 - (frontRowOnWall ? 0.15 : 0);
    if (score < bestScore) {
      bestScore = score;
      const isCorner = (def.size[0] === 2 && mount.wallCount >= 3) || (def.size[0] >= 3 && mount.wallCount >= 4);
      best = { x: cand.x, y, z: cand.z, onWall: true, snapped: isCorner ? 'corner' : 'wall', wallCount: mount.wallCount };
    }
  }
  return best;
}

/** Deepest foundation under a column on falling ground, and how far rising ground may bury a column. */
const MAX_FILL = 3;
const MAX_EMBED = 2;

/**
 * Inside a crater a structure may stand as high as the rim: with natural ground at the height of its footing in at least
 * `sides` of the eight directions within `reach` metres, the foundation goes down `fill` blocks instead of MAX_FILL.
 */
export const HOLLOW = Object.freeze({ reach: 10, sides: 6, fill: 8 });
const EARTH = new Set([...STRUCTURE_GROUND, ASPHALT, MC_COBBLE, BAILEY_TURF, BAILEY_STRAW, BAILEY_EARTH, BAILEY_GRAVEL]);
/** Natural ground or paving: what a crater is dug into. */
export const isEarth = id => EARTH.has(id);
const COMPASS = Object.freeze([[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]]);

/** Is a footing at (x, y, z) no higher than the ground around it? ctx: { block } as for checkPlacement. */
export function inHollow(x, y, z, ctx) {
  if (!ctx.block) return false;
  let sides = 0;
  for (let i = 0; i < 8; i++) {
    const [dx, dz] = COMPASS[i], step = dx && dz ? Math.SQRT1_2 : 1;
    for (let r = 1; r <= HOLLOW.reach; r++) {
      if (!EARTH.has(ctx.block(x + Math.round(dx * r * step), y - 1, z + Math.round(dz * r * step)))) continue;
      sides++;
      break;
    }
    if (sides + 7 - i < HOLLOW.sides) return false;
  }
  return sides >= HOLLOW.sides;
}

/** Metres around the places the Choir enters at that stay free: nothing at all stands there, nor may a gun cover them point blank. */
export const ENTRY_CLEAR = Object.freeze({ any: 26, gun: 44 });
const GUNS = new Set(['mgturret', 'atturret', 'tesla', 'flame', 'mortar', 'railgun', 'trebuchet']);
/** Is `kind` a gun tower? */
export const isGun = kind => GUNS.has(kind);
/** Is (x, z) too close to one of the entry rectangles `entries` [{x, z, w, d}] for `kind`? */
export function nearEntry(kind, x, z, entries) {
  const r = GUNS.has(kind) ? ENTRY_CLEAR.gun : ENTRY_CLEAR.any;
  return !!entries?.some(e => Math.hypot(Math.max(e.x - x, 0, x - e.x - e.w), Math.max(e.z - z, 0, z - e.z - e.d)) < r);
}

const inZone = (zone, x, z) => !!zone && x >= zone.x0 && x <= zone.x1 && z >= zone.z0 && z <= zone.z1;

/**
 * May `kind` stand at `cell` with `facing`? The shape is fitted to the ground: columns over a dip
 * get foundation down to it (deeper in a crater, see HOLLOW), rows inside rising ground are left out. ctx:
 *   block(x, y, z) -> block id, solid(x, y, z) -> boolean,
 *   zones: [{x0, z0, x1, z1}] build zones of the held lines,
 *   occupied(x, y, z) -> truthy when a structure owns the cell,
 *   supply: team supply (omit to skip the cost check), price: what it costs here (omit for the catalog's price),
 *   towers: { left } gun towers that may still go up on this line (omit without such a limit),
 *   count(kind) -> structures of `kind` on the front line, for kinds with a cap (omit to skip),
 *   bodies: [{x, y, z}] soldiers that must not be walled in (optional),
 *   entries: [{x, z, w, d}] places the Choir enters at (optional),
 *   reserved: [{x, y, z}] deploy points that must stay free to respawn on (optional).
 * Returns { ok, reason, cells, parts }: cells [[x, y, z]] the structure will own, parts the matching
 * [{ block, a, level, b, door }] (level < 0 is foundation; `floor` marks the part of it that is walked over).
 * Reasons: kind, facing, cell, zone, entry, support, blocked, structure, body, deploy, cap, supply.
 */
export function checkPlacement(kind, cell, facing, ctx) {
  const def = Object.hasOwn(BUILD_CATALOG, kind) ? BUILD_CATALOG[kind] : null;
  if (!def) return { ok: false, reason: 'kind', cells: [], parts: [] };
  if (!Number.isInteger(facing) || facing < 0 || facing > 3) return { ok: false, reason: 'facing', cells: [], parts: [] };
  if (!cell || ![cell.x, cell.y, cell.z].every(Number.isInteger) || cell.y < 1) return { ok: false, reason: 'cell', cells: [], parts: [] };
  const shape = buildShape(kind, cell, facing);
  let cells = shape.map(c => [c.x, c.y, c.z]), parts = shape;
  const fail = reason => ({ ok: false, reason, cells, parts });
  const zones = ctx.zones ?? [];
  for (const [x, , z] of cells) if (!zones.some(zone => inZone(zone, x, z))) return fail('zone');
  if (nearEntry(kind, cell.x + 0.5, cell.z + 0.5, ctx.entries)) return fail('entry');
  // Hedgehogs stand apart: on a slope one of them may vanish into the bank entirely.
  const embed = def.block === null ? 0 : kind === 'traps' ? MAX_EMBED : Math.min(MAX_EMBED, def.size[1] - 1);
  const keep = [], dropped = new Set();
  const wallRuns = def.run === 'wall';
  // A buttress that would stand in another structure is left out, the whole column of it.
  for (const c of shape) if (c.b < 0 && ctx.occupied?.(c.x, c.y, c.z)) dropped.add(`${c.x},${c.z}`);
  for (let c of shape) {
    if (dropped.has(`${c.x},${c.z}`)) continue;
    // A joining wall's main body cleanly claims cells currently held only by a neighbour's rear buttress.
    const yieldButtress = wallRuns && c.b === 0 && ctx.buttress?.(c.x, c.y, c.z);
    if (ctx.occupied?.(c.x, c.y, c.z) && !yieldButtress) return fail('structure');
    if (kind === 'mines') {
      // Every column of a mine field lies on its own ground, one block up or down a slope.
      if (ctx.solid(c.x, c.y, c.z)) c = { ...c, y: c.y + 1 };
      else if (!ctx.solid(c.x, c.y - 1, c.z) && ctx.solid(c.x, c.y - 2, c.z)) c = { ...c, y: c.y - 1 };
      if (ctx.occupied?.(c.x, c.y, c.z)) return fail('structure');
    }
    if (ctx.solid(c.x, c.y, c.z) && !yieldButtress) {
      if (c.level < embed) continue;
      // Wire drapes over a one-block step.
      if (kind !== 'wire' || ctx.solid(c.x, c.y + 1, c.z)) return fail('blocked');
      keep.push(c);
      continue;
    }
    if (ctx.block && ctx.block(c.x, c.y, c.z) !== AIR && !yieldButtress) return fail('blocked');
    keep.push(c);
  }
  if (keep.length * 2 < shape.length) return fail('blocked');
  let hollow = null;
  /** Blocks of foundation column (x, z) needs under `y`, 0 when the ground is too far down. */
  const drop = (x, y, z) => {
    for (let k = 1; k <= MAX_FILL; k++) if (ctx.solid(x, y - 1 - k, z)) return k;
    if (!(hollow ??= inHollow(cell.x, cell.y, cell.z, ctx))) return 0;
    for (let k = MAX_FILL + 1; k <= HOLLOW.fill; k++) if (ctx.solid(x, y - 1 - k, z)) return k;
    return 0;
  };
  const fill = [];
  /** Lay `depth` blocks of foundation under a column; the reason why not, or null. */
  const found = (c, depth, extra) => {
    if (ctx.occupied?.(c.x, c.y - 1 - depth, c.z)) return 'support';
    for (let k = depth; k >= 1; k--) {
      const y = c.y - k;
      if (ctx.occupied?.(c.x, y, c.z)) return 'structure';
      if (ctx.block && ctx.block(c.x, y, c.z) !== AIR) return 'blocked';
      fill.push({ x: c.x, y, z: c.z, block: SOOT_BRICK, a: c.a, level: -k, b: c.b, door: false, ...extra });
    }
    return null;
  };
  for (const [x, z] of gapColumns(kind, cell, facing) ?? []) {
    for (let y = cell.y; y < cell.y + def.size[1]; y++) {
      if (ctx.occupied?.(x, y, z)) return fail('structure');
      if (ctx.solid(x, y, z)) return fail('blocked');
    }
    // The way through a frame gets a floor where the ground is gone; one step down is left as it is.
    if (ctx.solid(x, cell.y - 1, z) || ctx.solid(x, cell.y - 2, z)) continue;
    const depth = drop(x, cell.y, z), why = depth ? found({ x, y: cell.y, z, a: -1, b: 0 }, depth, { floor: true }) : 'support';
    if (why) return fail(why);
  }
  const bottom = keep.filter(c => c.level === 0);
  let wallMount = false, supports = null;
  if (isWallMountable(kind) && ctx.wallSupport && bottom.some(c => ctx.wallSupport(c.x, c.y - 1, c.z))) {
    // Wall-mounted defensive turret: rests on wall parapet / corner bastion without dropping terrain pillars.
    if (keep.length < shape.length) return fail('blocked');
    if (bottom.some(c => ctx.occupied?.(c.x, c.y - 1, c.z) && !ctx.wallSupport(c.x, c.y - 1, c.z))) return fail('support');
    const mount = evaluateWallMount(kind, bottom, ctx.wallSupport, (x, y, z) => ctx.solid(x, y, z) && !ctx.occupied?.(x, y, z));
    if (!mount.ok) return fail('support');
    wallMount = true;
    supports = mount.supports;
  } else {
    for (const c of bottom) {
      // Another structure is no ground: it can be sold from under this one.
      if (ctx.occupied?.(c.x, c.y - 1, c.z)) return fail('support');
      if (ctx.solid(c.x, c.y - 1, c.z)) continue;
      if (kind === 'wire' && (ctx.solid(c.x, c.y, c.z) || ctx.solid(c.x, c.y - 2, c.z))) continue;
      // The frame of a spring plate stands on legs: it bridges a dip of one block.
      if (kind === 'springplate' && ctx.solid(c.x, c.y - 2, c.z)) continue;
      const depth = def.block === null ? 0 : drop(c.x, c.y, c.z);
      if (!depth) {
        // A buttress over a drop is left out; the wall itself needs ground.
        if (c.b < 0) { dropped.add(`${c.x},${c.z}`); continue; }
        return fail('support');
      }
      const why = found(c, depth);
      if (why) return fail(why);
    }
  }
  const owned = keep.filter(c => !dropped.has(`${c.x},${c.z}`));
  parts = [...fill.sort((p, q) => p.level - q.level), ...owned];
  cells = parts.map(c => [c.x, c.y, c.z]);
  if (def.blocksNav || def.block !== null) {
    const covers = body => cells.some(([x, y, z]) => body.x > x - 0.35 && body.x < x + 1.35 && body.z > z - 0.35 && body.z < z + 1.35 && body.y < y + 1 && body.y + 1.8 > y);
    if (ctx.bodies?.some?.(covers)) return fail('body');
    if (ctx.reserved?.some?.(covers)) return fail('deploy');
  }
  if (def.cap && ctx.count && ctx.count(kind) >= def.cap) return fail('cap');
  if (ctx.towers && GUNS.has(kind) && !(ctx.towers.left > 0)) return fail('cap');
  if (ctx.supply !== undefined && ctx.supply < (ctx.price ?? def.cost)) return fail('supply');
  return { ok: true, reason: null, cells, parts, ...(wallMount ? { wallMount: true, supports } : {}) };
}
