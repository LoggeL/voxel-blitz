// Pure placement logic of the Invasion build mode: where the ghost stands, how a row of segments
// is laid out, and what a structure row is worth. The verdict itself is the server's predicate
// (shared/invasion/build.js checkPlacement).
import { BUILD_CATALOG, HOLLOW, buildFootprint, checkPlacement, inHollow, isGun, snapBuildCell } from '../../../../shared/invasion/build.js';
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

/** Anchor cell under the crosshair. `hit` is a voxel raycast hit or null. */
export function anchorFromAim(hit, origin, dir, solid) {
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

/** Pull `anchor` flush against a neighbouring segment of the same run (shared snapBuildCell); across a crater it keeps the neighbour's height. */
export function snapAnchor(kind, anchor, facing, rows, env) {
  if (!rows?.length) return anchor;
  const { level, ...cell } = snapBuildCell(kind, anchor, facing, rows, 1.9);
  if (level === undefined && cell.x === anchor.x && cell.z === anchor.z) return anchor;
  if (level !== undefined && env && inHollow(cell.x, level, cell.z, env)) cell.y = level;
  return { ...cell, snapped: true };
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

/**
 * The segments of one click: `count` structures side by side around `anchor`, each judged by the
 * shared predicate with the earlier ones counted as built and paid for.
 * `first` is the place of the first segment relative to the anchor (default: centred on it).
 * `height`: the level the soldier set by hand, or null: every piece on its own ground, and level with the anchor across a crater.
 * env: { block, solid, zones, occupied, bodies, entries, count, price(kind, z), towers: { left } }; the last two only
 * under a doctrine (shared/invasion/extras/encore.js).
 */
export function planRow({ kind, anchor, facing, count, supply, env, player, height = null, first = -Math.floor((count - 1) / 2) }) {
  const def = BUILD_CATALOG[kind];
  const w = def.size[0], [ax, az] = ACROSS[facing];
  const taken = new Set();
  const ctx = { ...env, occupied: (x, y, z) => taken.has(cellKey(x, y, z)) || env.occupied(x, y, z) };
  delete ctx.supply;
  // A capped kind counts the earlier segments of this click as built.
  if (env.count) ctx.count = k => env.count(k) + ok;
  if (env.towers) ctx.towers = { get left() { return env.towers.left - (isGun(kind) ? ok : 0); } };
  const segs = [];
  let budget = supply, ok = 0, reason = null, sum = 0;
  for (let i = 0; i < count; i++) {
    const k = first + i, x = anchor.x + ax * w * k, z = anchor.z + az * w * k;
    // Under the crosshair a standing structure is no ground: the verdict should say what is in the way.
    const ground = k === 0 ? groundCell((cx, cy, cz) => env.solid(cx, cy, cz) && !env.occupied(cx, cy, cz), x, anchor.y, z, 2, HOLLOW.fill + 2)
      : groundCell(env.solid, x, anchor.y, z, 2, height === null ? 6 : HOLLOW.fill + 2);
    const level = height ?? (ground < anchor.y && inHollow(x, anchor.y, z, env) ? anchor.y : ground);
    // A step in the terrain under the segment: try the neighbouring heights before refusing.
    let seg = null;
    for (const y of heightsFor(level, ground)) {
      const cell = { x, y, z };
      const res = checkPlacement(kind, cell, facing, ctx);
      if (res.ok || !seg) seg = { cell, ground, ok: res.ok, reason: res.reason, cells: res.cells };
      if (res.ok || (res.reason !== 'support' && res.reason !== 'blocked')) break;
    }
    if (seg.ok && player && Math.hypot(player.x - x, player.z - z) > BUILD_REACH) { seg.ok = false; seg.reason = 'reach'; }
    const cost = env.price?.(kind, seg.cell.z) ?? def.cost;
    if (seg.ok && budget < cost) { seg.ok = false; seg.reason = 'supply'; }
    if (seg.ok) {
      budget -= cost;
      sum += cost;
      ok++;
      for (const [cx, cy, cz] of seg.cells) taken.add(cellKey(cx, cy, cz));
    } else reason ??= seg.reason;
    if (!seg.cells.length) seg.cells = buildFootprint(kind, seg.cell, facing);
    segs.push(seg);
  }
  return { kind, facing, segs, ok, cost: sum, reason: ok ? null : reason };
}

/**
 * A row being dragged out. The facing and the line it runs along are fixed by the first click; the view only says
 * how far. `ends` are the outermost segments standing so far, `k` counts segments along the line.
 */
export function startDrag(plan, anchor) {
  const [ax, az] = ACROSS[plan.facing], w = BUILD_CATALOG[plan.kind].size[0];
  const ends = plan.segs.filter(seg => seg.ok).map(seg => ({ k: Math.round(((seg.cell.x - anchor.x) * ax + (seg.cell.z - anchor.z) * az) / w), cell: seg.cell }));
  return ends.length ? { kind: plan.kind, facing: plan.facing, origin: { ...anchor }, low: ends[0], high: ends.at(-1) } : null;
}

/** The segments missing between the row and where the view points now, as a planRow result (no segments: nothing to add). */
export function planDrag(drag, aim, { supply, env, player, height = null }) {
  const [ax, az] = ACROSS[drag.facing], w = BUILD_CATALOG[drag.kind].size[0];
  const k = Math.round(((aim.x - drag.origin.x) * ax + (aim.z - drag.origin.z) * az) / w);
  const up = k > drag.high.k, count = Math.min(MAX_ROW, up ? k - drag.high.k : drag.low.k - k);
  if (count <= 0) return { kind: drag.kind, facing: drag.facing, segs: [], ok: 0, cost: 0, reason: null };
  const plan = planRow({ kind: drag.kind, facing: drag.facing, anchor: up ? drag.high.cell : drag.low.cell, first: up ? 1 : -count, count, supply, env, player, height });
  return plan;
}

/** Take the segments of `plan` that went up into the row. */
export function extendDrag(drag, plan) {
  const next = startDrag(plan, drag.origin);
  if (!next) return;
  if (next.low.k < drag.low.k) drag.low = next.low;
  if (next.high.k > drag.high.k) drag.high = next.high;
}

/**
 * Snapshot rows as two cell indexes: `owned` answers the placement predicate (the voxels themselves),
 * `hit` maps the whole bounding box to its row, so firing slits and gaps still pick the structure.
 */
export function cellMap(rows) {
  const owned = new Set(), hit = new Map();
  for (const row of rows ?? []) {
    const cells = buildFootprint(row[1], { x: row[3], y: row[4], z: row[5] }, row[6]);
    if (!cells.length) continue;
    for (const [x, y, z] of cells) owned.add(cellKey(x, y, z));
    const b = cellBounds(cells);
    for (let x = b.x0; x < b.x1; x++) for (let y = b.y0; y < b.y1; y++) for (let z = b.z0; z < b.z1; z++) {
      const key = cellKey(x, y, z);
      if (!hit.has(key)) hit.set(key, row);
    }
  }
  return { owned, hit };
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
