// Pure placement logic of the Invasion build mode: where the ghost stands, how a row of segments
// is laid out, and what a structure row is worth. The verdict itself is the server's predicate
// (shared/invasion/build.js checkPlacement).
import {
  BUILD_CATALOG, HOLLOW, anchorForEnd, buildFootprint, buildShape, checkPlacement, evaluateWallMount, inHollow, isGun, isWallKind,
  isWallMountSupport, isWallMountable, snapTurretToWall, snapWallPlacement, wallRunSpan,
} from '../../../../shared/invasion/build.js';
import { INVASION_RULES } from '../../../../shared/invasion/rules.js';
import { TOWER_MODS, structureWorth } from '../../../../shared/invasion/tower-mods.js';

/** Server limit on the distance from the soldier to a placement anchor, with a metre to spare. */
export const BUILD_REACH = 31;
/** Server limit for repair and sell, measured to the structure's bounds. */
export const WORK_REACH = 20;
/** In an assault the soldier has to stay this close while a repair runs (UPKEEP.reach). */
export const MEND_REACH = 12;
export const MAX_ROW = 6;

/** Unit steps [dx, dz] of each facing 0..3, as in shared/invasion/build.js. */
export const ALONG = [[1, 0], [0, 1], [-1, 0], [0, -1]];
export const ACROSS = [[0, 1], [-1, 0], [0, -1], [1, 0]];

export const cellKey = (x, y, z) => `${x},${y},${z}`;

/** Facing 0..3 whose front points where a view with `yaw` looks. */
export function facingFromYaw(yaw) {
  const turns = Math.round(Math.atan2(-Math.cos(yaw), -Math.sin(yaw)) / (Math.PI / 2));
  return ((turns % 4) + 4) % 4;
}

/** The free cell resting on solid ground in column (x, z), nearest to `y`: up out of the ground first, then down. */
export function groundCell(solid, x, y, z, up = 3, down = 16) {
  let cy = y;
  for (let i = 0; i < up && solid(x, cy, z); i++) cy++;
  for (let i = 0; i < down && cy > 1 && !solid(x, cy - 1, z); i++) cy--;
  return cy;
}

/** Solid predicate for aim/ground checks: turrets see finished walls as buildable surfaces, other kinds ignore structures. */
export function solidForKind(kind, cells, solid) {
  if (!cells?.owned) return solid;
  if (isWallMountable(kind) && cells.wallHit) {
    return (x, y, z) => solid(x, y, z) && (!cells.owned.has(cellKey(x, y, z)) || cells.wallHit.has(cellKey(x, y, z)));
  }
  return (x, y, z) => solid(x, y, z) && !cells.owned.has(cellKey(x, y, z));
}

/** Wall-support predicate backed by client `cellMap(rows)` for `checkPlacement` / `snapTurretToWall`. */
export function wallSupportAt(cells, solid = null) {
  return (x, y, z) => {
    const row = cells?.wallTop?.get(cellKey(x, y, z));
    return row && (!solid || solid(x, y, z)) ? row[0] : null;
  };
}

/** Rear-buttress predicate backed by client `cellMap(rows)` so joining walls preview cleanly. */
export function buttressAt(cells) {
  return (x, y, z) => !!cells?.buttress?.has(cellKey(x, y, z));
}

/** Anchor cell under the crosshair or cursor ray. `hit` is a voxel raycast hit or null. `opts`: optional `{ kind, cells, rows }`. */
export function anchorFromAim(hit, origin, dir, solid, opts = null) {
  if (hit && opts?.kind && isWallMountable(opts.kind) && opts.cells?.wallHit) {
    const hx = Number.isInteger(hit.x) ? hit.x : Math.floor(origin.x + dir.x * hit.t);
    const hy = Number.isInteger(hit.y) ? hit.y : Math.round(origin.y + dir.y * hit.t) - (hit.ny > 0.5 ? 1 : 0);
    const hz = Number.isInteger(hit.z) ? hit.z : Math.floor(origin.z + dir.z * hit.t);
    const wallRow = opts.cells.wallHit.get(cellKey(hx, hy, hz))
      ?? (hit.ny > 0.5 ? opts.cells.wallTop?.get(cellKey(hx, hy - 1, hz)) : null);
    if (wallRow) {
      const wallTopY = wallRow[4] + BUILD_CATALOG[wallRow[1]].size[1];
      if (hit.ny > 0.5 || hy >= wallTopY - 1) {
        return { x: hx, y: wallTopY, z: hz, onWall: true, wallRow };
      }
    }
  }
  if (hit) {
    // Smoothed ground and shaped cells report sloped normals: anything mostly upward counts as a top face.
    if (hit.ground || hit.ny > 0.5) {
      const x = Math.floor(origin.x + dir.x * hit.t), z = Math.floor(origin.z + dir.z * hit.t);
      return { x, y: groundCell(solid, x, Math.round(origin.y + dir.y * hit.t), z), z };
    }
    const x = Math.floor(hit.x + Math.round(hit.nx)), z = Math.floor(hit.z + Math.round(hit.nz));
    return { x, y: groundCell(solid, x, Math.floor(hit.y), z), z };
  }
  const flat = Math.hypot(dir.x, dir.z) || 1;
  const x = Math.floor(origin.x + dir.x / flat * 10), z = Math.floor(origin.z + dir.z / flat * 10);
  return { x, y: groundCell(solid, x, Math.floor(origin.y), z), z };
}

/**
 * Snap `anchor` onto neighbouring walls (straight runs, 90-degree L-corners and T-junctions) or snap
 * a wall-mountable turret cleanly onto a wall top / corner bastion. Across a crater a wall keeps its neighbour's height.
 */
export function snapAnchor(kind, anchor, facing, rows, env, opts = null) {
  if (!anchor) return anchor;
  if (isWallMountable(kind)) {
    if (anchor.onWall || env?.wallSupport?.(anchor.x, anchor.y - 1, anchor.z)) {
      const snapped = snapTurretToWall(kind, anchor, facing, env);
      if (snapped) return { ...snapped, facing };
    }
    return anchor;
  }
  if (!rows?.length || !BUILD_CATALOG[kind]?.run) return anchor;
  const res = snapWallPlacement(kind, anchor, facing, rows, {
    range: opts?.range ?? 2.6,
    lockFacing: !!opts?.lockFacing,
    allowTee: opts?.allowTee ?? true,
    occupied: env?.occupied ?? null,
    buttress: env?.buttress ?? null,
  });
  if (!res.snapped) return anchor;
  let y = res.y;
  if (res.level !== undefined && env && inHollow(res.x, res.level, res.z, env)) y = res.level;
  return {
    x: res.x, y, z: res.z, facing: res.facing, snapped: res.snapped,
    ...(res.vertex ? { vertex: res.vertex } : {}),
  };
}

/** How far below and above the ground under it a piece can be set by hand. */
export const HEIGHT = Object.freeze({ low: -2, high: HOLLOW.fill });

/** The heights to try for a piece in order: the wanted one, then toward the ground at `ground`, then the steps next to it. */
function heightsFor(want, ground) {
  const out = [];
  if (Math.abs(want - ground) <= HEIGHT.high + 2) for (let y = want, step = Math.sign(ground - want); y !== ground; y += step) out.push(y);
  out.push(ground, ground - 1, ground + 1, ground + 2);
  return out;
}

/** Evaluate a list of `{ x, z, facing, onWall?, corner? }` placements sequentially as one planRow-shaped result. */
function planSegments({ kind, anchor, facing, slots, supply, env, player, height = null, corner = null, turnFacing = undefined }) {
  const def = BUILD_CATALOG[kind];
  const taken = new Set();
  const ctx = { ...env, occupied: (x, y, z) => taken.has(cellKey(x, y, z)) || env.occupied(x, y, z) };
  delete ctx.supply;
  const segs = [];
  let budget = supply, ok = 0, reason = null, sum = 0;
  if (env.count) ctx.count = k => env.count(k) + ok;
  if (env.towers) ctx.towers = { get left() { return env.towers.left - (isGun(kind) ? ok : 0); } };
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i], sf = slot.facing ?? facing, x = slot.x, z = slot.z;
    let seg = null;
    if (slot.onWall && isWallMountable(kind)) {
      const cell = { x, y: slot.y ?? anchor.y, z };
      const res = checkPlacement(kind, cell, sf, ctx);
      seg = { cell, ground: cell.y, facing: sf, ok: res.ok, reason: res.reason, cells: res.cells, wallMount: !!res.wallMount };
    } else {
      const refY = slot.y ?? anchor.y;
      const ground = slot.underAim
        ? groundCell((cx, cy, cz) => env.solid(cx, cy, cz) && !env.occupied(cx, cy, cz), x, refY, z, 2, HOLLOW.fill + 2)
        : groundCell(env.solid, x, refY, z, 2, height === null ? 6 : HOLLOW.fill + 2);
      const level = height ?? (ground < refY && inHollow(x, refY, z, env) ? refY : ground);
      for (const y of heightsFor(level, ground)) {
        const cell = { x, y, z };
        const res = checkPlacement(kind, cell, sf, ctx);
        if (res.ok || !seg) seg = { cell, ground, facing: sf, ok: res.ok, reason: res.reason, cells: res.cells, wallMount: !!res.wallMount };
        if (res.ok || (res.reason !== 'support' && res.reason !== 'blocked')) break;
      }
    }
    if (slot.corner) seg.corner = slot.corner;
    if (seg.ok && player && Math.hypot(player.x - x, player.z - z) > BUILD_REACH) { seg.ok = false; seg.reason = 'reach'; }
    const cost = env.price?.(kind, seg.cell.z) ?? def.cost;
    if (seg.ok && budget < cost) { seg.ok = false; seg.reason = 'supply'; }
    if (seg.ok) {
      budget -= cost;
      sum += cost;
      ok++;
      for (const [cx, cy, cz] of seg.cells) taken.add(cellKey(cx, cy, cz));
    } else reason ??= seg.reason;
    if (!seg.cells.length) seg.cells = buildFootprint(kind, seg.cell, sf);
    segs.push(seg);
  }
  return {
    kind, facing, segs, ok, cost: sum, reason: ok ? null : reason,
    ...(corner ? { corner } : {}),
    ...(turnFacing !== undefined ? { turnFacing } : {}),
  };
}

/**
 * The segments of one click: `count` structures side by side around `anchor`, each judged by the
 * shared predicate with the earlier ones counted as built and paid for.
 * `first` is the place of the first segment relative to the anchor (default: centred on it).
 * `height`: the level the soldier set by hand, or null: every piece on its own ground, and level with the anchor across a crater.
 * env: { block, solid, zones, occupied, wallSupport?, buttress?, bodies, entries, count, price(kind, z), towers: { left } }.
 */
export function planRow({ kind, anchor, facing, count, supply, env, player, height = null, first = -Math.floor((count - 1) / 2) }) {
  const def = BUILD_CATALOG[kind];
  const w = def.size[0], [ax, az] = ACROSS[facing];
  const slots = [];
  for (let i = 0; i < count; i++) {
    const k = first + i;
    slots.push({
      x: anchor.x + ax * w * k, y: anchor.y, z: anchor.z + az * w * k, facing,
      underAim: k === 0, onWall: k === 0 && !!anchor.onWall,
      corner: i === 0 ? anchor.vertex ?? null : null,
    });
  }
  return planSegments({ kind, anchor, facing, slots, supply, env, player, height, corner: anchor.vertex ?? null });
}

/**
 * Plan a 1-leg (straight) or 2-leg (L-shaped with exact flush corner vertex) wall chain from `startAnchor`
 * to `endCell`. `turnSide` (+1 | -1 | null) optionally forces turning past the +across or -across outer
 * end (used by planDrag so multi-segment drags never reverse over already-placed segments).
 */
export function planWallChain(startAnchor, endCell, { kind, facing, supply, env, player, height = null, maxSegs = 12, includeStart = true, turnSide = null }) {
  const def = BUILD_CATALOG[kind];
  if (!def || !ACROSS[facing]) return { kind, facing, segs: [], ok: 0, cost: 0, reason: 'kind' };
  const w = def.size[0], [ax, az] = ACROSS[facing], [lx, lz] = ALONG[facing];
  const sDist = (endCell.x - startAnchor.x) * ax + (endCell.z - startAnchor.z) * az;
  const tDist = (endCell.x - startAnchor.x) * lx + (endCell.z - startAnchor.z) * lz;
  const goRight = turnSide !== null ? turnSide > 0 : (Math.round(sDist / w) !== 0 ? Math.round(sDist / w) > 0 : sDist >= 0);
  const step1 = goRight ? 1 : -1;
  // When constrained to an outer drag end, only extend Leg 1 outward in `step1` (never backwards into existing segments).
  const rawK = Math.round(sDist / w);
  const outwardK = turnSide !== null ? (rawK * step1 > 0 ? Math.abs(rawK) : 0) : Math.abs(rawK);
  const leg1Steps = Math.min(maxSegs - (includeStart ? 1 : 0), outwardK);
  const slots = [];
  for (let n = includeStart ? 0 : 1; n <= leg1Steps; n++) {
    const k = n === 0 ? 0 : step1 * n;
    slots.push({ x: startAnchor.x + ax * w * k, y: startAnchor.y, z: startAnchor.z + az * w * k, facing, underAim: n === 0 && includeStart });
  }
  const endLeg1Cell = slots.length
    ? { x: slots.at(-1).x, y: startAnchor.y, z: slots.at(-1).z }
    : { x: startAnchor.x, y: startAnchor.y, z: startAnchor.z };
  let corner = null, turnFacing;
  const left = maxSegs - slots.length;
  if (left > 0 && isWallKind(kind) && Math.abs(tDist) >= w * 0.75) {
    const span = wallRunSpan(kind, endLeg1Cell, facing);
    const vx = goRight ? span.x1 + ax : span.x0 - ax;
    const vz = goRight ? span.z1 + az : span.z0 - az;
    const dir2 = tDist >= 0 ? 1 : -1;
    const facing2 = goRight ? (facing + 1) % 4 : (facing + 3) % 4;
    const [a2x, a2z] = ACROSS[facing2];
    const alongA2 = a2x * lx * dir2 + a2z * lz * dir2 > 0;
    const first2 = anchorForEnd(kind, facing2, vx, vz, !alongA2);
    const n2 = Math.max(1, Math.min(left, Math.round(Math.abs(tDist) / w)));
    const step2 = alongA2 ? 1 : -1;
    corner = [vx, vz];
    turnFacing = facing2;
    for (let j = 0; j < n2; j++) {
      slots.push({
        x: first2.x + a2x * w * step2 * j, y: startAnchor.y, z: first2.z + a2z * w * step2 * j,
        facing: facing2, corner: j === 0 ? corner : null,
      });
    }
  }
  if (!slots.length && !includeStart) return { kind, facing, segs: [], ok: 0, cost: 0, reason: null };
  return planSegments({ kind, anchor: startAnchor, facing, slots, supply, env, player, height, corner, turnFacing });
}

/**
 * A row being dragged out. The facing and the line it runs along are fixed by the first click; the view only says
 * how far. `ends` are the outermost segments standing so far, `k` counts segments along the line.
 */
export function startDrag(plan, anchor) {
  const [ax, az] = ACROSS[plan.facing], w = BUILD_CATALOG[plan.kind].size[0];
  const ends = plan.segs.filter(seg => seg.ok && (seg.facing ?? plan.facing) === plan.facing)
    .map(seg => ({ k: Math.round(((seg.cell.x - anchor.x) * ax + (seg.cell.z - anchor.z) * az) / w), cell: seg.cell }));
  return ends.length ? { kind: plan.kind, facing: plan.facing, origin: { ...anchor }, low: ends[0], high: ends.at(-1) } : null;
}

/**
 * The segments missing between the row and where the view points now, as a planRow result (no segments: nothing to add).
 * Pass `allowCorner: true` to seamlessly turn a 90-degree corner outward past the nearest free outer end of the dragged wall run.
 */
export function planDrag(drag, aim, { supply, env, player, height = null, allowCorner = false }) {
  const [ax, az] = ACROSS[drag.facing], [lx, lz] = ALONG[drag.facing], w = BUILD_CATALOG[drag.kind].size[0];
  const sAlong = (aim.x - drag.origin.x) * ax + (aim.z - drag.origin.z) * az;
  const k = Math.round(sAlong / w);
  const up = k > drag.high.k, count = Math.min(MAX_ROW, up ? k - drag.high.k : drag.low.k - k);
  const tDist = (aim.x - drag.origin.x) * lx + (aim.z - drag.origin.z) * lz;
  if (allowCorner && isWallKind(drag.kind) && Math.abs(tDist) >= w * 0.85) {
    const midS = ((drag.low.k + drag.high.k) / 2) * w;
    const useHigh = sAlong >= midS;
    const pivot = useHigh ? drag.high.cell : drag.low.cell;
    const turnSide = useHigh ? 1 : -1;
    return planWallChain(pivot, aim, { kind: drag.kind, facing: drag.facing, supply, env, player, height, maxSegs: MAX_ROW * 2, includeStart: false, turnSide });
  }
  if (count <= 0) return { kind: drag.kind, facing: drag.facing, segs: [], ok: 0, cost: 0, reason: null };
  const plan = planRow({ kind: drag.kind, facing: drag.facing, anchor: up ? drag.high.cell : drag.low.cell, first: up ? 1 : -count, count, supply, env, player, height });
  return plan;
}

/** Take the segments of `plan` that went up into the row (pivoting onto the new leg if a corner was turned). */
export function extendDrag(drag, plan) {
  if (plan.turnFacing !== undefined) {
    const turned = plan.segs.filter(seg => seg.ok && seg.facing === plan.turnFacing);
    if (turned.length) {
      drag.facing = plan.turnFacing;
      drag.origin = { ...turned[0].cell };
      const [ax, az] = ACROSS[drag.facing], w = BUILD_CATALOG[drag.kind].size[0];
      const ends = turned.map(seg => ({ k: Math.round(((seg.cell.x - drag.origin.x) * ax + (seg.cell.z - drag.origin.z) * az) / w), cell: seg.cell }))
        .sort((a, b) => a.k - b.k);
      drag.low = ends[0];
      drag.high = ends.at(-1);
      return;
    }
  }
  const next = startDrag(plan, drag.origin);
  if (!next) return;
  if (next.low.k < drag.low.k) drag.low = next.low;
  if (next.high.k > drag.high.k) drag.high = next.high;
}

/**
 * Snapshot rows as cell indexes: `owned` answers the placement predicate (the voxels themselves),
 * `hit` maps the whole bounding box to its row, `wallTop`/`wallHit` index finished load-bearing walls
 * for turret mounting, and `buttress` marks rear wall buttresses that yield to joining walls.
 */
export function cellMap(rows) {
  const owned = new Set(), hit = new Map(), wallTop = new Map(), wallHit = new Map(), buttress = new Set();
  for (const row of rows ?? []) {
    const kind = row[1], stage = row[9] ?? 0, building = !!(row[10] > 0);
    const shape = buildShape(kind, { x: row[3], y: row[4], z: row[5] }, row[6]);
    if (!shape.length) continue;
    const isSupportWall = isWallMountSupport(kind) && !building && stage < 3;
    const wallKind = isWallKind(kind) && stage < 3;
    const topLevel = BUILD_CATALOG[kind].size[1] - 1;
    const cells = [];
    for (const c of shape) {
      const key = cellKey(c.x, c.y, c.z);
      owned.add(key);
      cells.push([c.x, c.y, c.z]);
      if (wallKind && c.b < 0) buttress.add(key);
      if (isSupportWall && c.b === 0 && !c.door) {
        wallHit.set(key, row);
        if (c.level === topLevel) wallTop.set(key, row);
      }
    }
    const b = cellBounds(cells);
    for (let x = b.x0; x < b.x1; x++) for (let y = b.y0; y < b.y1; y++) for (let z = b.z0; z < b.z1; z++) {
      const key = cellKey(x, y, z);
      if (!hit.has(key)) hit.set(key, row);
    }
  }
  return { owned, hit, wallTop, wallHit, buttress };
}

/** The structure under the crosshair, or null. Flat kinds (wire, mines) are found through the ground below them. */
export function structureAlong(origin, dir, reach, cells, solid) {
  if (!cells.size) return null;
  let last = '';
  for (let t = 0; t <= reach; t += 0.12) {
    const x = Math.floor(origin.x + dir.x * t), y = Math.floor(origin.y + dir.y * t), z = Math.floor(origin.z + dir.z * t);
    const key = cellKey(x, y, z);
    if (key === last) continue;
    last = key;
    const row = cells.get(key);
    if (row) return row;
    if (solid(x, y, z)) return cells.get(cellKey(x, y + 1, z)) ?? null;
  }
  return null;
}

/** World-space box { x0, y0, z0, x1, y1, z1 } of a list of cells. */
export function cellBounds(cells) {
  const b = { x0: Infinity, y0: Infinity, z0: Infinity, x1: -Infinity, y1: -Infinity, z1: -Infinity };
  for (const [x, y, z] of cells) {
    b.x0 = Math.min(b.x0, x); b.y0 = Math.min(b.y0, y); b.z0 = Math.min(b.z0, z);
    b.x1 = Math.max(b.x1, x + 1); b.y1 = Math.max(b.y1, y + 1); b.z1 = Math.max(b.z1, z + 1);
  }
  return b;
}

/** Supply a full repair of `row` costs, as StructureSystem.repairCost computes it. `rate`: share of the catalog's price it cost. */
export function repairCostOf(row, rate = 1) {
  const def = BUILD_CATALOG[row[1]];
  return def ? Math.ceil(def.cost * rate * INVASION_RULES.repairCostScale * Math.max(0, 1 - row[7] / row[8])) : 0;
}

/** Supply selling `row` returns, as StructureSystem.refundFor computes it. */
export function refundOf(row, rate = 1) {
  // Standard issue (row[14]) sells for nothing; a field module (row[13]) counts with the gun.
  return row[14] ? 0 : Math.floor((structureWorth(row[1], row[13] || 0) + (BUILD_CATALOG[row[1]]?.cost ?? 0) * (rate - 1)) * INVASION_RULES.sellRefund * (row[7] / row[8]));
}

/**
 * Live wall-mounted turret rows that would lose support and be sold alongside `wallRow`
 * (mirrors server StructureSystem.dependentsLosingSupport + policy.js sell).
 */
export function dependentMountsOf(wallRow, rows, solid = null) {
  if (!wallRow || !isWallMountSupport(wallRow[1]) || !Array.isArray(rows)) return [];
  const wallId = wallRow[0], wallTopY = wallRow[4] + BUILD_CATALOG[wallRow[1]].size[1] - 1;
  const ownTops = new Set(), otherTops = new Map(), ownedAll = new Set();
  for (const r of rows) {
    if (r[9] >= 3) continue;
    const shape = buildShape(r[1], { x: r[3], y: r[4], z: r[5] }, r[6]);
    for (const c of shape) ownedAll.add(cellKey(c.x, c.y, c.z));
    if (!isWallMountSupport(r[1]) || r[10] > 0) continue;
    const topL = BUILD_CATALOG[r[1]].size[1] - 1;
    for (const c of shape) {
      if (c.b !== 0 || c.door || c.level !== topL) continue;
      const key = cellKey(c.x, c.y, c.z);
      if (r[0] === wallId) ownTops.add(key);
      else otherTops.set(key, r[0]);
    }
  }
  if (!ownTops.size) return [];
  const supportWithout = (x, y, z) => otherTops.get(cellKey(x, y, z)) ?? null;
  const terrainSolid = solid ? (x, y, z) => solid(x, y, z) && !ownedAll.has(cellKey(x, y, z)) : null;
  const out = [];
  for (const r of rows) {
    if (r[0] === wallId || r[9] >= 3 || !isWallMountable(r[1]) || r[4] !== wallTopY + 1) continue;
    const bottom = buildShape(r[1], { x: r[3], y: r[4], z: r[5] }, r[6]).filter(c => c.level === 0);
    if (!bottom.some(c => ownTops.has(cellKey(c.x, c.y - 1, c.z)))) continue;
    if (!evaluateWallMount(r[1], bottom, supportWithout, terrainSolid).ok) out.push(r);
  }
  return out;
}

/** The two field modules of the gun in `row` with what can be done about each, or null for anything else. */
export function modulesOf(row, supply, reach) {
  return TOWER_MODS[row[1]]?.map((m, i) => ({ slot: i + 1, name: m.name, text: m.text, cost: m.cost,
    state: row[13] === i + 1 ? 'fitted' : row[10] > 0 || !reach ? 'off' : supply < m.cost ? 'poor' : 'ready' })) ?? null;
}

/** Wire yaw (0..255) of the direction (dx, dz); yaw 0 looks along -Z. */
export function yaw256(dx, dz) {
  return ((Math.round(Math.atan2(-dx, -dz) / (Math.PI * 2) * 256) % 256) + 256) % 256;
}

const REASONS = {
  kind: 'CANNOT BUILD THAT', facing: 'BAD ROTATION', cell: 'BAD SPOT', zone: 'OUTSIDE THE BUILD ZONE',
  support: 'NO GROUND UNDER IT', level: 'THE GROUND IS EVEN HERE', digging: 'STILL DIGGING', blocked: 'SOMETHING IS IN THE WAY', structure: 'OVERLAPS A STRUCTURE',
  body: 'SOMEONE IS STANDING THERE', deploy: 'DEPLOY POINT, KEEP IT CLEAR', supply: 'NOT ENOUGH SUPPLY', reach: 'TOO FAR AWAY', full: 'ALREADY AT FULL HEALTH',
  dead: 'YOU ARE DOWN', phase: 'NOT NOW', cooldown: 'STILL ON COOLDOWN', call: 'CALL UNAVAILABLE', belt: 'NOT IN YOUR LOADOUT',
  gone: 'THAT STRUCTURE IS GONE', action: 'NOT AVAILABLE', limit: 'LIMIT REACHED', cap: 'LIMIT REACHED', aim: 'AIM AT THE GROUND', building: 'STILL UNDER CONSTRUCTION',
  entry: 'TOO CLOSE TO WHERE THEY COME IN', assault: 'ONLY BETWEEN WAVES', whole: 'NOTHING TO REBUILD', fitted: 'ALREADY FITTED', module: 'NO MODULE FOR THAT',
};

/** Player-facing text of a refusal reason (server `refused` fx or the local verdict). */
export function reasonText(reason) {
  return REASONS[reason] ?? (reason ? String(reason).replace(/[_-]+/g, ' ').toUpperCase() : 'NOT POSSIBLE');
}
