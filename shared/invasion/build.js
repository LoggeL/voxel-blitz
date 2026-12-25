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

/**
 * Anchor for `kind` aimed at `cell` so that it continues a neighbouring segment without a gap.
 * `rows`: structure snapshot rows [id, kind, line, x, y, z, facing, ...]. Returns a new {x, y, z}
 * (the input cell when nothing is within `range`); `level` is the neighbour's height where it stands above `cell`.
 */
export function snapBuildCell(kind, cell, facing, rows, range = 2.6) {
  const def = BUILD_CATALOG[kind], dir = BUILD_FACINGS[facing];
  let best = { x: cell.x, y: cell.y, z: cell.z }, bestD = range + 1e-6;
  if (!def?.run || !dir || !Array.isArray(rows)) return best;
  const [ax, az] = dir.across, [lx, lz] = dir.along;
  const w = def.size[0], start = -Math.floor(w / 2);
  for (const row of rows) {
    const other = BUILD_CATALOG[row[1]];
    if (!other || other.run !== def.run || row[6] !== facing || row[4] - cell.y > HOLLOW.fill || cell.y - row[4] > 4) continue;
    const ow = other.size[0], ostart = -Math.floor(ow / 2);
    const s = row[3] * ax + row[5] * az, t = row[3] * lx + row[5] * lz;
    for (const sn of [s + ostart + ow - start, s + ostart - w - start]) {
      const x = sn * ax + t * lx, z = sn * az + t * lz;
      const d = Math.hypot(x - cell.x, z - cell.z);
      if (d < bestD) { bestD = d; best = { x, y: cell.y, z, ...(row[4] > cell.y ? { level: row[4] } : {}) }; }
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
  // A buttress that would stand in another structure is left out, the whole column of it.
  for (const c of shape) if (c.b < 0 && ctx.occupied?.(c.x, c.y, c.z)) dropped.add(`${c.x},${c.z}`);
  for (let c of shape) {
    if (dropped.has(`${c.x},${c.z}`)) continue;
    if (ctx.occupied?.(c.x, c.y, c.z)) return fail('structure');
    if (kind === 'mines') {
      // Every column of a mine field lies on its own ground, one block up or down a slope.
      if (ctx.solid(c.x, c.y, c.z)) c = { ...c, y: c.y + 1 };
      else if (!ctx.solid(c.x, c.y - 1, c.z) && ctx.solid(c.x, c.y - 2, c.z)) c = { ...c, y: c.y - 1 };
      if (ctx.occupied?.(c.x, c.y, c.z)) return fail('structure');
    }
    if (ctx.solid(c.x, c.y, c.z)) {
      if (c.level < embed) continue;
      // Wire drapes over a one-block step.
      if (kind !== 'wire' || ctx.solid(c.x, c.y + 1, c.z)) return fail('blocked');
      keep.push(c);
      continue;
    }
    if (ctx.block && ctx.block(c.x, c.y, c.z) !== AIR) return fail('blocked');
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
  for (const c of keep) {
    if (c.level !== 0) continue;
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
  return { ok: true, reason: null, cells, parts };
}
