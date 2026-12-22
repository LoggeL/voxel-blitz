// Authoritative structural integrity (docs/structural-physics.md).
//
// Every world mutation reaches `onChange` through the world's block listener.
// Additions raise support at once (bounded max-relaxation). Removals queue a
// pass that runs under a per-tick work budget:
//   0 invalidate  zero every block whose support was derived ("tight") from a
//                 removed block, transitively (a superset of the dependants);
//   1 seed        give each invalidated block the best support its remaining
//                 neighbours offer;
//   2 refill      max-relax from those seeds (bucket queue, highest first);
//   3 collect     invalidated blocks still at 0 are unsupported: connected
//                 clusters `creak`, then fall `creakMs` later as chunks.
// A falling chunk follows a closed-form path (one `collapse` event), crushes
// bodies and hulls it sweeps, damages the blocks it lands on and leaves one
// layer of rubble as ordinary block deltas.
import { AIR, isSolidBlock } from '../../shared/world/blocks.js';
import { growRubbleShape, rubbleMoundShape, rubbleShape } from '../../shared/world/voxel-shapes.js';
import { battlefieldDamageProtection } from '../../shared/world/shape-pass.js';
import { ladderContact, portalAt } from '../../shared/world/state.js';
import { trapWallCell } from '../../shared/world/traps.js';
import {
  collapseOffset, tipSpeed, STRUCTURE_RULES, STRUCTURE_KIND as KIND, STRUCTURE_SIDE_COST as COST, STRUCTURE_DENSITY as DENSITY,
  STRUCTURE_RUBBLE as RUBBLE, STRUCTURE_LOAD as LOAD, COLLAPSE_WEAPON, structureRulesFor,
} from '../../shared/structure.js';
import { vehicleDef } from '../../shared/vehicle-defs.js';
import {
  footprintsOverlap, hullBoxesOverlap, hullFootprint, rectangleFootprint, vehicleHullParts, voxelHullBox,
} from '../../shared/vehicle-collision.js';
import { KeySet } from './key-set.js';
import { SupportField, SupportQueue, PIN, SUPPORT_MAX as MAX, LINKED, pack } from './structure-field.js';
import { advanceTip, planTip, tipPanels, tipSection, tippedCells } from './structure-tip.js';
import { fracturePanels, releaseEnd, releaseOrder, rigidGroups } from './structure-fracture.js';
import { MAX_CHIPPED_CELLS, canChipCell } from './damage-surfaces.js';
import { evCollapse, evCollapseLand, evCreak, evCrumble, evHit } from '../protocol/events.js';
import { damageBlock } from './combat.js';

const BODY_HALF = 0.35;
/** Face neighbour offsets, flat [dx, dy, dz] triples (up first). */
const FACES = Object.freeze([0, 1, 0, 0, -1, 0, -1, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 1]);

/** Convex hull (counter-clockwise, Andrew's monotone chain) of [x, z] points. */
function convexHull(points) {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (sorted.length < 3) return sorted;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [], upper = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}
/** Distance of (x, z) inside a counter-clockwise convex polygon (negative outside). */
function insideHull(hull, x, z) {
  let inside = Infinity;
  for (let i = 0; i < hull.length; i++) {
    const [ax, az] = hull[i], [bx, bz] = hull[(i + 1) % hull.length], length = Math.hypot(bx - ax, bz - az);
    if (length > 0) inside = Math.min(inside, ((bx - ax) * (z - az) - (bz - az) * (x - ax)) / length);
  }
  return inside;
}

/** Deterministic PRNG (mulberry32). */
function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash = (...values) => values.reduce((h, v) => Math.imul(h ^ (v | 0), 0x9E3779B1) >>> 0, 0x811C9DC5);

/** True when the axis-aligned boxes [a0, a1] and [b0, b1] overlap on all axes. */
const overlaps = (ax0, ay0, az0, ax1, ay1, az1, bx0, by0, bz0, bx1, by1, bz1) =>
  ax0 < bx1 && ax1 > bx0 && ay0 < by1 && ay1 > by0 && az0 < bz1 && az1 > bz0;

/** Deterministic bottom-to-top 8^3 spatial bin order for overloaded releases. */
const binOf = (key) => ((key >> 23) << 14) | (((key >> 13) & 127) << 7) | ((key >> 3) & 127);
const orderLoadCells = (cells) => cells.slice().sort((a, b) => (binOf(a) - binOf(b)) || (a - b));

/** Always bin directed-topple (`doom.fall`) towers into 8^3 height bands so each tier arcs out by its own rise. */
function binGroups(cells, limit) {
  const bins = new Map(), groups = [];
  for (const c of cells) {
    const key = pack(c.x >> 3, c.y >> 3, c.z >> 3);
    let group = bins.get(key);
    if (!group || group.length === limit) {
      group = [];
      bins.set(key, group);
      groups.push(group);
    }
    group.push(c);
  }
  return groups.sort((a, b) => b.length - a.length);
}

/** Scratch of the ground and load checks (checkProps, checkLoads): one check runs at a time, whatever the room. */
const settledCells = new KeySet(12), weighedCells = new KeySet(12), planeColumns = new KeySet(12);

/** Load checks: cells looked at per tick before the remaining cuts wait, and the ticks new cuts gather in after a check. */
const LOAD_VISITS_PER_TICK = 2000, LOAD_SEARCH_VISITS = 16, LOAD_REST_TICKS = 4;

/** The cuts (rows of four, see onChange) of the layers above y, and those of layer y outside the `done` columns. */
function waitingCuts(cuts, y, done) {
  const out = [];
  for (let i = 0; i < cuts.length; i += 4) {
    const layer = cuts[i] >> 20;
    if (layer > y || (layer === y && !done.has(cuts[i] & 0xFFFFF))) out.push(cuts[i], cuts[i + 1], cuts[i + 2], cuts[i + 3]);
  }
  return out;
}

const SHAPE_METRICS = new WeakMap();

/** Cached per-interned-shape geometry metrics: top rubble support, vertical path, and local XZ bounds. */
function shapeMetrics(shape) {
  let m = SHAPE_METRICS.get(shape);
  if (m) return m;
  const { res, cells } = shape;
  let top = 0, vertical = true;
  let minX = res, maxX = -1, minZ = res, maxZ = -1;
  for (let iy = 0; iy < res; iy++) {
    let sliceHas = false;
    const isTop = iy === res - 1;
    for (let iz = 0; iz < res; iz++) {
      const row = res * (iy + res * iz);
      for (let ix = 0; ix < res; ix++) {
        if (!cells[row + ix]) continue;
        sliceHas = true;
        if (isTop) top++;
        if (ix < minX) minX = ix;
        if (ix > maxX) maxX = ix;
        if (iz < minZ) minZ = iz;
        if (iz > maxZ) maxZ = iz;
      }
    }
    if (!sliceHas) vertical = false;
  }
  m = {
    carries: top * 2 >= res * res,
    vertical,
    box: maxX >= 0 ? [minX / res, minZ / res, (maxX + 1) / res, (maxZ + 1) / res] : null,
  };
  SHAPE_METRICS.set(shape, m);
  return m;
}

/** A cell can carry rubble when at least half of its top is there (whole cells always). */
function carriesRubble(shape) {
  return !shape || shapeMetrics(shape).carries;
}

/** Surviving sub-voxel ratio (0..1) of `shape` relative to its template shape (or a full cell). */
function shapeIntegrity(shape, baseShape) {
  if (!shape || shape === baseShape) return 1;
  const baseCount = baseShape && baseShape.res === shape.res ? baseShape.count : shape.cells.length;
  return Math.min(1, shape.count / baseCount);
}

/** True when a carved cell has lost enough mass (<= limit) or vertical continuity to count as weakened. */
function isWeakenedShape(shape, baseShape, limit = 0.65) {
  if (!shape || shape === baseShape) return false;
  const ratio = shapeIntegrity(shape, baseShape);
  if (ratio >= 1) return false;
  return ratio <= limit || !shapeMetrics(shape).vertical;
}

/** Load capacity of one bearing cell, penalising damaged slivers and paper-thin curved rims. */
function bearingCapacity(type, shape, baseShape, isRubble = false) {
  if (isRubble) return 0;
  const full = LOAD[type];
  if (!shape) return full;
  const ratio = shapeIntegrity(shape, baseShape);
  if (ratio >= 1) return full * (shape.fill < 0.35 ? shape.fill : 1);
  if (!shapeMetrics(shape).vertical) return 0;
  const baseScale = baseShape && baseShape.fill < 0.35 ? baseShape.fill : 1;
  return full * baseScale * ratio * ratio;
}

const BATTLEFIELD_RUBBLE_PROTECT = new Map();
const ARENA_RUBBLE_PROTECT = new WeakMap();
const CARDINALS = Object.freeze([[1, 0], [-1, 0], [0, 1], [0, -1]]);

/** Cached protected-surface predicate (roads, pads, spawns, traps) for blast rubble. */
function rubbleProtectionFor(world) {
  const meta = world?.meta;
  if (!meta) return null;
  const id = world.mapId;
  if (id && BATTLEFIELD_RUBBLE_PROTECT.has(id)) return BATTLEFIELD_RUBBLE_PROTECT.get(id);
  const battlefield = id ? battlefieldDamageProtection(id) : null;
  if (battlefield) {
    BATTLEFIELD_RUBBLE_PROTECT.set(id, battlefield);
    return battlefield;
  }
  let arena = ARENA_RUBBLE_PROTECT.get(meta);
  if (arena !== undefined) return arena;
  const { sx, sz } = world.dimensions;
  const pinned = new Set();
  const key = (x, y, z) => (y * sz + z) * sx + x;
  const stand = ({ x, y, z }) => {
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
    if (ix >= 0 && iz >= 0 && ix < sx && iz < sz && iy >= 1) {
      pinned.add(key(ix, iy - 1, iz));
      pinned.add(key(ix, iy, iz));
    }
  };
  for (const pool of Object.values(meta.spawns ?? {})) {
    for (const spawns of Array.isArray(pool) ? [pool] : Object.values(pool)) spawns.forEach(stand);
  }
  for (const post of meta.dummyPosts ?? []) stand(post);
  for (const portal of meta.portals ?? []) stand(portal);
  for (const trap of meta.traps ?? []) {
    const b = trap.button, wall = trapWallCell(trap);
    stand(b);
    pinned.add(key(wall.x, wall.y, wall.z));
    pinned.add(key(wall.x, wall.y + 1, wall.z));
  }
  arena = pinned.size ? (x, y, z) => pinned.has(key(x, y, z)) : null;
  ARENA_RUBBLE_PROTECT.set(meta, arena);
  return arena;
}

/**
 * Build a map template's cached support field now (SupportField.forWorld), so
 * the first room on that map forks it (0.1 ms, 4 ms Frontier) instead of
 * building it inside its creation (Frontier: ~150 ms on a Mac, about 400-500 ms
 * on the production host, stalling every running room's ticks). Returns false
 * for worlds without a template.
 */
export function prepareStructureTemplate(world) {
  if (!world?.templateBlocks) return false;
  SupportField.forWorld(world);
  return true;
}

/**
 * Prepare the template fields of `worlds` in short time slices: each slice
 * advances one map's stepwise build (`SupportField.templateSteps`) for at
 * most `sliceMs`, then hands back to the event loop; `schedule` decides when
 * the next slice runs (the server: right after a room tick completed, in the
 * gap before the next one, or at once while no room runs). A room created on
 * a map whose build is under way finishes it synchronously. `worlds` holds
 * template-backed world states or factories returning one (pass them
 * smallest first). Resolves with [{ map, ms, slices, longest }] per prepared
 * world (`ms` the summed work, `longest` the longest slice).
 */
export function warmStructureTemplates(worlds, {
  schedule = (fn) => setImmediate(fn), sliceMs = 2, now = () => performance.now(),
} = {}) {
  const queue = [...worlds];
  const timings = [];
  let current = null;
  return new Promise((resolve) => {
    const step = () => {
      const started = now();
      try {
        while (!current) {
          if (!queue.length) { resolve(timings); return; }
          const next = queue.shift();
          const world = typeof next === 'function' ? next() : next;
          const steps = SupportField.templateSteps(world);
          if (steps) {
            current = { steps, world, row: { map: world.mapId, ms: 0, slices: 0, longest: 0 } };
            timings.push(current.row);
          }
        }
        let done = false;
        do done = current.steps.next().done; while (!done && now() - started < sliceMs);
        // A room may have finished the build itself meanwhile: the generator then reports done too.
        if (done || SupportField.templateReady(current.world)) current = null;
      } catch (error) {
        const row = current?.row ?? { map: null, ms: 0, slices: 0, longest: 0 };
        if (!current) timings.push(row);
        row.error = error?.message || String(error);
        current = null;
      } finally {
        const row = timings[timings.length - 1], ms = now() - started;
        if (row) { row.ms += ms; row.slices++; if (ms > row.longest) row.longest = ms; }
      }
      schedule(step);
    };
    schedule(step);
  });
}

export class StructureSystem {
  constructor(engine, { enabled = true, rules = null } = {}) {
    this.engine = engine;
    this.autoRules = rules === null;
    this.rules = rules ?? STRUCTURE_RULES;
    this.resolvedRules = this.rules;
    this.enabled = enabled !== false;
    this.listener = (x, y, z, before, after) => this.onChange(x, y, z, before, after);
    this.world = null;
    this.field = null;
    this.queue = new SupportQueue();
    this.raise = new SupportQueue();
    this.cause = null;
    this.bulk = false;
    this.placingRubble = false;
    this.doomSerial = 0;
    this.chunkSerial = 0;
    this.stats = {
      units: 0, peakUnits: 0, raiseUnits: 0, passes: 0, creaks: 0, collapses: 0, crumbles: 0,
      tips: 0, sweptBreaks: 0, rubble: 0, blastRubble: 0, crumbleRubble: 0, hits: 0, released: 0,
    };
    this.clearState();
    this.bind();
  }

  clearState() {
    // Flat [key, support, tag] triples: each removal carries its own
    // attribution tag { cause, origin, authored }, so removals by different
    // players (or scripted edits) in one pass never borrow each other's.
    this.pending = [];
    // Flat [key, tag] pairs: blocks placed with no support at all.
    this.orphans = [];
    this.pass = null;
    this.queue.clear();
    this.raise.clear();
    this.dooms = [];
    // Removed cells ([key, tag] pairs) whose neighbours the next prop check visits.
    this.cuts = [];
    // Removed or weakened cells ([key, type before, tag, beforeShape] 4-tuples) whose layer the next load check weighs.
    this.loadCuts = [];
    this.loadRest = 0;
    // Conservative upper bound on earlier template losses per layer. A
    // world already edited at bind/reset has no complete removal history.
    this.removedByLayer = this.world?.dimensions && this.world.matchesTemplate?.() ? new Uint32Array(this.world.dimensions.sy) : null;
    // Clusters found unsupported but not yet announced (per-tick creak cap).
    this.creakQueue = [];
    this.doomed = new Map(); // packed key -> id of the creak that owns the cell
    this.rubbleCells = new Set(); // packed keys of loose rubble piles placed by this system
    this.rubbleSettle = []; // packed keys of tracked rubble cells whose support underneath changed
    this.weakenedCells = new Set(); // packed keys of sub-voxel-weakened structural cells
    this.chunks = [];
  }

  /** Load-check tuning (rule sets without one use the defaults). */
  get loadRules() { return this.rules.load ?? STRUCTURE_RULES.load; }

  /** True while support is tracked for the engine's world. */
  get active() { return this.field !== null && this.world === this.engine.world; }

  /** Nothing queued, creaking or falling. */
  get idle() {
    return !this.pass && !this.pending.length && !this.orphans.length && !this.cuts.length && !this.loadCuts.length && !this.creakQueue.length
      && !this.dooms.length && !this.chunks.length && !this.rubbleSettle.length;
  }

  /** Attach to the engine's current world (state API worlds only; ad-hoc test worlds stay inert). */
  bind() {
    const world = this.engine.world;
    if (this.world && this.world.onBlockChange === this.listener) this.world.onBlockChange = null;
    this.world = world;
    this.field = null;
    if (this.autoRules && this.rules === this.resolvedRules) {
      this.rules = structureRulesFor(world?.dimensions);
      this.resolvedRules = this.rules;
    }
    this.clearState();
    if (!this.enabled || !world || typeof world.getBlock !== 'function' || !world.dimensions
      || !Object.hasOwn(world, 'onBlockChange')) return false;
    this.field = SupportField.forWorld(world);
    world.onBlockChange = this.listener;
    return true;
  }

  setEnabled(enabled) {
    this.enabled = enabled !== false;
    if (!this.enabled && this.world?.onBlockChange === this.listener) this.world.onBlockChange = null;
    this.world = null;
    if (this.enabled) this.bind(); else { this.field = null; this.clearState(); }
  }

  /**
   * Run scripted map edits (training gates): blocks they would leave
   * unsupported are pinned in place instead of collapsing, as authored.
   */
  authored(fn) {
    this.authoredDepth = (this.authoredDepth ?? 0) + 1;
    try { return fn(); } finally { this.authoredDepth--; }
  }

  /** Attribute the next block removals to a combatant id (null: the world). */
  attribute(cause) { this.cause = cause == null || cause === '' ? null : String(cause); }

  /** Suspend tracking while a caller rewrites many blocks (restoreWorld), then `reset()`. */
  beginBulk() { this.bulk = true; }

  /** Recompute after a bulk rewrite: the template state when the world matches it again. */
  reset() {
    this.bulk = false;
    if (this.engine.world !== this.world || !this.field) { this.bind(); return; }
    this.clearState();
    if (!(this.world.matchesTemplate?.() && this.field.resetToBase())) this.field = SupportField.forWorld(this.world);
  }

  /** Block listener: the world just replaced `before` with `after` at a cell. */
  onChange(x, y, z, before, after) {
    if (this.bulk || !this.field) return;
    const field = this.field, key = pack(x, y, z);
    const wasRubble = this.rubbleCells.has(key);
    if (!this.placingRubble && wasRubble) this.rubbleCells.delete(key);
    this.weakenedCells.delete(key);
    const kindBefore = field.kindOf(before, x, y, z), kindAfter = field.kindOf(after, x, y, z);
    if (kindBefore !== 0) {
      let old = MAX;
      if (kindBefore === 2) {
        // Include rubble, repairs and repeated cuts. Counting too many
        // holes only makes the cross-section search go a little farther.
        if (this.removedByLayer && kindAfter !== 2) this.removedByLayer[y]++;
        const stored = field.read(x, y, z);
        old = stored === PIN ? MAX : stored;
        field.write(x, y, z, 0);
        this.doomed.delete(key);
      }
      if (old > 0) this.pending.push(key, old, this.tag(x, y, z));
      if (field.props !== null) this.cuts.push(key, this.tag(x, y, z));
      // A collapse only removes unsupported blocks, which bear nothing that stays.
      if (!this.releasing && !this.placingRubble && !wasRubble) this.loadCuts.push(key, before & 255, this.tag(x, y, z), undefined);
    }
    if (kindAfter === 1) {
      this.raise.push(key, MAX);
      this.stats.raiseUnits += field.propagate(this.raise);
    } else if (kindAfter === 2) {
      const best = field.bestFrom(x, y, z, after);
      if (best > 0) {
        field.write(x, y, z, best);
        this.raise.push(key, best);
        this.stats.raiseUnits += field.propagate(this.raise);
      } else {
        this.orphans.push(key, this.tag(x, y, z));
      }
    } else if (!this.placingRubble && this.rubbleCells.size > 0 && y + 1 < field.sy) {
      const above = pack(x, y + 1, z);
      if (this.rubbleCells.has(above)) this.rubbleSettle.push(above);
    }
  }

  /** True when at least one structural block sits above (x, y, z) or its 4 cardinal neighbours. */
  hasStructuralAbove(x, y, z) {
    const field = this.field, ny = y + 1;
    if (ny >= field.sy) return false;
    if (field.kindAt(x, ny, z) === 2) return true;
    if (x > 0 && field.kindAt(x - 1, ny, z) === 2) return true;
    if (x + 1 < field.sx && field.kindAt(x + 1, ny, z) === 2) return true;
    if (z > 0 && field.kindAt(x, ny, z - 1) === 2) return true;
    if (z + 1 < field.sz && field.kindAt(x, ny, z + 1) === 2) return true;
    return false;
  }

  /** Sub-voxel damage listener: `afterShape` replaced `beforeShape` (null if plain) at (x, y, z). */
  onShapeChange(x, y, z, beforeShape, afterShape, cause = null) {
    if (this.bulk || this.releasing || this.placingRubble || !this.field || !afterShape) return;
    const field = this.field;
    if (!field.inside(x, y, z)) return;
    if (this.rubbleCells.size > 0 && y + 1 < field.sy) {
      const above = pack(x, y + 1, z);
      if (this.rubbleCells.has(above) && !carriesRubble(afterShape)) this.rubbleSettle.push(above);
    }
    if (field.kindAt(x, y, z) !== 2) return;
    const key = pack(x, y, z);
    if (this.rubbleCells.has(key) || this.doomed.has(key) || field.read(x, y, z) === 0) return;
    const beforeCount = beforeShape ? beforeShape.count : afterShape.cells.length;
    if (afterShape.count >= beforeCount) return;
    if (!this.hasStructuralAbove(x, y, z)) return;
    const baseShape = this.world.templateShape?.(x, y, z) ?? null;
    if (!isWeakenedShape(afterShape, baseShape, 0.65)) return;
    if (isWeakenedShape(afterShape, baseShape, 0.5)) {
      if (this.removedByLayer && !this.weakenedCells.has(key)) this.removedByLayer[y]++;
      this.weakenedCells.add(key);
    }
    const type = this.world.getBlock(x, y, z) & 255;
    const attribution = cause == null || cause === '' ? this.cause : String(cause);
    const tag = { cause: attribution, origin: [x, y, z], authored: this.authoredDepth > 0 };
    this.loadCuts.push(key, type, tag, beforeShape ?? null);
  }

  /** Attribution of a mutation made now at a cell: who caused it, where, and whether a script did. */
  tag(x, y, z) {
    return { cause: this.cause, origin: [x, y, z], authored: this.authoredDepth > 0 };
  }

  /** Support a structural block at a cell has now (0 unsupported or not structural, MAX anchored). */
  supportAt(x, y, z) {
    if (!this.field) return MAX;
    return this.field.kindAt(x, y, z) === 2 ? this.field.valueAt(x, y, z) : 0;
  }

  /** Would structural blocks of `type` placed at `cells` all be supported? (cells support each other) */
  canSupport(cells, type) {
    if (!this.field || KIND[type & 255] === 0) return true;
    const field = this.field, values = new Map(), cost = COST[type & 255];
    // Ground material is an anchor unless it lands on demoted (building-material) cells.
    if (!cells.some(c => field.kindOf(type, c.x, c.y, c.z) === 2)) return true;
    const valueAt = (x, y, z) => values.get(pack(x, y, z)) ?? field.valueAt(x, y, z);
    const sorted = [...cells].sort((a, b) => a.y - b.y);
    for (let round = 0; round < 3; round++) for (const c of sorted) {
      const side = Math.max(valueAt(c.x, c.y + 1, c.z), valueAt(c.x - 1, c.y, c.z), valueAt(c.x + 1, c.y, c.z),
        valueAt(c.x, c.y, c.z - 1), valueAt(c.x, c.y, c.z + 1)) - cost;
      values.set(pack(c.x, c.y, c.z), Math.max(0, valueAt(c.x, c.y - 1, c.z), side));
    }
    return sorted.every(c => values.get(pack(c.x, c.y, c.z)) > 0);
  }

  /** One simulation tick: budgeted support passes, due collapses, falling chunks. */
  step() {
    if (this.engine.world !== this.world) this.bind();
    else if (this.field && this.world.onBlockChange !== this.listener) { this.field = null; this.clearState(); }
    if (!this.field) return;
    const budget = this.rules.tickBudget;
    let used = 0;
    for (let guard = 0; used < budget && guard < 64; guard++) {
      if (!this.pass) {
        if (!this.pending.length && !this.orphans.length) break;
        this.startPass();
      }
      used += this.advance(budget - used);
    }
    // Prop pins are checked once the removals' support pass has settled.
    if (!this.pass && this.cuts.length && !this.pending.length && !this.orphans.length) this.checkProps();
    // Loads are weighed once that has settled too (released props fall first).
    if (this.loadRest > 0) this.loadRest--;
    else if (!this.pass && this.loadCuts.length && !this.cuts.length && !this.pending.length && !this.orphans.length) this.loadRest = this.checkLoads() ? 0 : LOAD_REST_TICKS;
    this.stats.units = used;
    if (used > this.stats.peakUnits) this.stats.peakUnits = used;
    if (this.creakQueue.length) this.announce();
    if (this.dooms.length) this.fallDue();
    if (this.chunks.length) this.stepChunks();
    if (this.rubbleSettle.length) this.settleFloatingRubble();
  }

  startPass() {
    // `invalid` and `tags` are parallel: each invalidated cell keeps the tag of
    // the removal it depended on.
    this.pass = { phase: 0, q: this.pending, head: 0, invalid: [], tags: [], orphans: this.orphans, seed: 0 };
    this.pending = [];
    this.orphans = [];
    this.stats.passes++;
  }

  advance(budget) {
    const pass = this.pass, field = this.field;
    if (pass.phase === 0) {
      // Removals made while dependants are still being found join this pass.
      if (this.pending.length) {
        for (let i = 0; i < this.pending.length; i++) pass.q.push(this.pending[i]);
        this.pending.length = 0;
      }
      const used = this.invalidate(pass, budget);
      if (pass.head >= pass.q.length) { pass.phase = 1; pass.q = null; }
      return used;
    }
    if (pass.phase === 1) {
      let used = 0;
      while (pass.seed < pass.invalid.length && used < budget) {
        const key = pass.invalid[pass.seed++], x = key & 1023, z = (key >> 10) & 1023, y = key >> 20;
        used++;
        const type = this.world.getBlock(x, y, z) & 255;
        if (field.kindOf(type, x, y, z) !== 2 || field.read(x, y, z) !== 0) continue;
        const best = field.bestFrom(x, y, z, type);
        if (best > 0) { field.write(x, y, z, best); this.queue.push(key, best); }
      }
      if (pass.seed >= pass.invalid.length) pass.phase = 2;
      return used;
    }
    if (pass.phase === 2) {
      const used = field.propagate(this.queue, budget);
      if (this.queue.size === 0) pass.phase = 3;
      return used;
    }
    return pass.phase === 3 ? this.gather(pass, budget) : this.cluster(pass, budget);
  }

  invalidate(pass, budget) {
    const q = pass.q;
    let used = 0;
    while (pass.head < q.length && used < budget) {
      const key = q[pass.head++], value = q[pass.head++], tag = q[pass.head++], x = key & 1023, z = (key >> 10) & 1023, y = key >> 20;
      used++;
      this.drop(pass, x, y + 1, z, value, true, tag);
      this.drop(pass, x, y - 1, z, value, false, tag);
      this.drop(pass, x - 1, y, z, value, false, tag);
      this.drop(pass, x + 1, y, z, value, false, tag);
      this.drop(pass, x, y, z - 1, value, false, tag);
      this.drop(pass, x, y, z + 1, value, false, tag);
    }
    return used;
  }

  /** Invalidate a neighbour whose support was derived from a cell of support `value`; it inherits `tag`. */
  drop(pass, x, y, z, value, up, tag) {
    const field = this.field;
    if (!field.inside(x, y, z)) return;
    const type = this.world.getBlock(x, y, z) & 255;
    if (field.kindOf(type, x, y, z) !== 2) return;
    const support = field.read(x, y, z);
    if (support === 0 || support === PIN) return;
    if (support !== value - (up ? 0 : COST[type])) return;
    field.write(x, y, z, 0);
    const key = pack(x, y, z);
    pass.invalid.push(key);
    pass.tags.push(tag);
    pass.q.push(key, support, tag);
  }

  /**
   * Phase 3: invalidated (and orphaned) blocks still at 0 are the unsupported
   * candidates, kept in invalidation order (key -> tag; the first tag wins).
   */
  gather(pass, budget) {
    const field = this.field, invalid = pass.invalid.length, total = invalid + pass.orphans.length / 2;
    pass.candidates ??= new Map();
    pass.next ??= 0;
    let used = 0;
    while (pass.next < total && used < budget) {
      const i = pass.next++, key = i < invalid ? pass.invalid[i] : pass.orphans[(i - invalid) * 2];
      used++;
      if (this.doomed.has(key) || pass.candidates.has(key)) continue;
      const x = key & 1023, z = (key >> 10) & 1023, y = key >> 20;
      if (field.kindAt(x, y, z) === 2 && field.read(x, y, z) === 0) {
        pass.candidates.set(key, i < invalid ? pass.tags[i] : pass.orphans[(i - invalid) * 2 + 1]);
      }
    }
    if (pass.next >= total) {
      pass.phase = 4;
      pass.list = [...pass.candidates.keys()];
      pass.next = 0;
      pass.seen = new Set();
      pass.group = null;
    }
    return used;
  }

  /**
   * Phase 4: split the candidates into 6-connected clusters; each one creaks.
   * A cluster is credited to the removal its first-invalidated cell depended
   * on (if that was a scripted edit, to the first other removal found among
   * its cells); it is pinned only when every one of its cells lost support
   * to scripted (authored) edits.
   */
  cluster(pass, budget) {
    const { candidates, list, seen } = pass;
    let used = 0;
    while (used < budget) {
      if (!pass.group) {
        while (pass.next < list.length && seen.has(list[pass.next])) pass.next++;
        if (pass.next >= list.length) { this.pass = null; return used; }
        const start = list[pass.next];
        seen.add(start);
        pass.group = [start];
        pass.expand = 0;
        // `list` is in invalidation order and earlier cells belong to earlier
        // clusters, so a cluster's first-invalidated cell is its start.
        const tag = candidates.get(start);
        pass.groupTag = tag.authored ? null : tag;
      }
      const group = pass.group;
      while (pass.expand < group.length && used < budget) {
        const key = group[pass.expand++], x = key & 1023, z = (key >> 10) & 1023, y = key >> 20;
        used++;
        const visit = (next) => {
          if (seen.has(next)) return;
          const tag = candidates.get(next);
          if (!tag) return;
          seen.add(next);
          group.push(next);
          if (!pass.groupTag && !tag.authored) pass.groupTag = tag;
        };
        const { sx, sy, sz } = this.field;
        if (y + 1 < sy) visit(pack(x, y + 1, z));
        if (y > 0) visit(pack(x, y - 1, z));
        if (x > 0) visit(pack(x - 1, y, z));
        if (x + 1 < sx) visit(pack(x + 1, y, z));
        if (z > 0) visit(pack(x, y, z - 1));
        if (z + 1 < sz) visit(pack(x, y, z + 1));
      }
      if (pass.expand >= group.length) {
        const tag = pass.groupTag;
        if (!tag) this.pin(group); else this.doom(group, tag.cause, tag.origin);
        pass.group = null;
        pass.groupTag = null;
      }
    }
    return used;
  }

  /**
   * Once support has settled after removals (`cuts`, [key, tag] pairs): a
   * structure next to a removed cell that no longer reaches the ground
   * through supported blocks (only its load-time prop pins hold it) loses
   * those pins, so it falls like any other cut-off structure. Searches start
   * at the removed cells' supported neighbours (face or edge); a structure
   * found grounded once is not searched again in this check. Structures
   * already doomed fall anyway, and their fall removes cells next to what
   * they held, which runs this check again.
   */
  checkProps() {
    const field = this.field, removed = this.cuts;
    this.cuts = [];
    if (field.props === null || !removed.length) return;
    const settled = settledCells.clear();
    for (let i = 0; i < removed.length; i += 2) {
      const key = removed[i], x = key & 1023, z = (key >> 10) & 1023, y = key >> 20;
      for (const [dx, dy, dz] of LINKED) {
        const nx = x + dx, ny = y + dy, nz = z + dz;
        if (!field.inside(nx, ny, nz)) continue;
        const next = pack(nx, ny, nz);
        if (field.kindAt(nx, ny, nz) !== 2 || field.read(nx, ny, nz) === 0 || settled.has(next) || this.doomed.has(next)) continue;
        const { grounded, seen } = field.searchGround(next, { live: true, skip: this.doomed });
        for (let k = 0; k < seen.size; k++) settled.add(seen.list[k]);
        if (grounded === false) this.releaseProps(seen, removed[i + 1]);
      }
    }
  }

  /**
   * Once support has settled after removals (`loadCuts`): weigh each
   * structure that now stands only on a layer cut in this pass (it reaches no
   * ground or anchor above that layer). It fails when its mass exceeds what
   * that layer's remaining blocks carry (STRUCTURE_LOAD), or when its centre
   * of mass is no longer `tipMargin` inside their footprint (convex hull);
   * a structure that already failed with the cut blocks still in place
   * (authored overhangs) is left to the support rules. A failed structure
   * creaks with the layer under it and then all of it falls, a tipping one
   * leaning and drifting toward its centre of mass. Layers are weighed lowest
   * first, so the largest structure goes at once. Past LOAD_VISITS_PER_TICK
   * cells the cuts not looked at yet wait for the next tick (true: some do).
   */
  checkLoads() {
    const field = this.field, rules = this.loadRules, removed = this.loadCuts;
    this.loadCuts = [];
    let visits = 0;
    const layers = new Map();
    for (let i = 0; i < removed.length; i += 4) {
      const y = removed[i] >> 20;
      let cuts = layers.get(y);
      if (!cuts) layers.set(y, cuts = new Map());
      const col = removed[i] & 0xFFFFF;
      if (!cuts.has(col)) cuts.set(col, { type: removed[i + 1], tag: removed[i + 2], beforeShape: removed[i + 3] });
    }
    let checks = 0;
    this.loadBudget = rules.maxVisits ?? rules.maxCells;
    for (const y of [...layers.keys()].sort((a, b) => a - b)) {
      const cuts = layers.get(y), settled = settledCells.clear(), planed = new Set();
      for (const [first, cut] of cuts) {
        if (planed.has(first)) continue;
        if (visits >= LOAD_VISITS_PER_TICK) {
          this.loadCuts = waitingCuts(removed, y, planed);
          return true;
        }
        // Weigh only where the cut took a real share of the layer's cross-section.
        const plane = this.crossSection(y, first, cuts, planed);
        visits += LOAD_SEARCH_VISITS + plane.cut + plane.solid;
        if (plane.cut < rules.minCutShare * (plane.cut + plane.solid)) continue;
        for (const column of plane.cuts) {
          const x = column & 1023, z = column >> 10;
          for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const sx = x + dx, sz = z + dz;
            if (!field.inside(sx, y + 1, sz)) continue;
            const start = pack(sx, y + 1, sz);
            if (field.kindAt(sx, y + 1, sz) !== 2 || field.read(sx, y + 1, sz) === 0 || settled.has(start) || this.doomed.has(start)) continue;
            if (checks >= rules.maxChecks || this.loadBudget <= 0) return false;
            const budgetBefore = this.loadBudget;
            const load = this.weigh(start, y, settled);
            visits += budgetBefore - this.loadBudget;
            // Tiny crater-edge splinters (< minCells) consume visit budget only, never starving a real building above them.
            if (budgetBefore - this.loadBudget >= rules.minCells) checks++;
            if (!load) continue;
            const cutList = this.cutBearing(load, cuts, y);
            const cutCols = new Map();
            for (const c of cutList) cutCols.set((c.z << 10) | c.x, c);
            const before = [];
            for (const c of load.bearing) {
              const col = (c.z << 10) | c.x;
              const prev = cutCols.get(col);
              if (prev) { before.push(prev); cutCols.delete(col); }
              else before.push(c);
            }
            for (const c of cutCols.values()) before.push(c);
            if (this.fails(load, before)) continue;
            const failure = this.fails(load, load.bearing);
            if (!failure) continue;
            const crush = new Set(load.bearing.map(c => pack(c.x, y, c.z)));
            // Release crushed bearing blocks first and pack upper cells bottom-to-top by 8^3 bin so
            // multi-tick falls never stall on their own unreleased base or fragment across ticks.
            this.doom([...crush, ...orderLoadCells(load.cells)], cut.tag.cause, cut.tag.origin, { crush, topple: failure.topple });
            this.stats.overloads = (this.stats.overloads ?? 0) + 1;
          }
        }
      }
    }
    return false;
  }

  /**
   * The cross-section of layer `y` around a cut cell: the cut cells
   * (`cuts`), cells of the map template's structure already lost or heavily
   * weakened before and live intact structural blocks of the layer (`solid`),
   * joined 8-connected in the layer, at most `planeCells`. Its cut columns join
   * `planed`. Counting the earlier losses lets a layer chipped away block by
   * block reach the weighing share too.
   */
  crossSection(y, first, cuts, planed) {
    const field = this.field, world = this.world, { planeCells: limit, minCutShare } = this.loadRules;
    const template = typeof world.templateBlock === 'function' && world.templateBlocks ? world : null;
    const maxCut = cuts.size + (template ? this.removedByLayer?.[y] ?? Infinity : 0);
    const checkWeak = this.rubbleCells.size > 0 || this.weakenedCells.size > 0;
    const isCellWeak = (x, z) => {
      if (!checkWeak) return false;
      const key = pack(x, y, z);
      return this.rubbleCells.has(key) || this.weakenedCells.has(key);
    };
    const seen = planeColumns.clear(), out = { cut: 0, solid: 0, cuts: [] }, { sx, sz } = field;
    seen.add(first);
    // The set's own list is the queue.
    for (let i = 0; i < seen.size; i++) {
      const column = seen.list[i], x = column & 1023, z = column >> 10;
      if (cuts.has(column)) { out.cut++; out.cuts.push(column); planed.add(column); }
      else if (field.kindAt(x, y, z) === 2 && !isCellWeak(x, z)) out.solid++;
      else out.cut++;
      // Once every new cut is accounted for, stop if even every possible
      // old hole in this layer together could not reach the weighing share.
      if (out.cuts.length === cuts.size && maxCut < minCutShare * (maxCut + out.solid)) break;
      if (seen.size >= limit) continue;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, nz = z + dz, next = (nz << 10) | nx;
        if (nx < 0 || nz < 0 || nx >= sx || nz >= sz || seen.has(next)) continue;
        const kind = field.kindAt(nx, y, nz);
        const live = kind === 2 && field.read(nx, y, nz) !== 0 && !this.doomed.has(pack(nx, y, nz));
        const lost = !live && kind === 0 && template && field.kindOf(template.templateBlock(nx, y, nz), nx, y, nz) === 2;
        if (!live && !lost && !cuts.has(next)) continue;
        seen.add(next);
      }
    }
    return out;
  }

  /**
   * The structure above layer `y` reached from `start` (6-connected live
   * structural blocks above y): its cells, mass, centre of mass and the
   * blocks of layer y it rests on (`bearing`), plus the columns under its
   * bottom cells (`columns`, cut ones included). Null when it reaches
   * natural ground, a non-prop pin or ground in layer y, or is too small or
   * too large to weigh.
   */
  weigh(start, y, settled) {
    const field = this.field, rules = this.loadRules, world = this.world;
    const { sx, sy, sz } = field;
    const cells = [start], seen = weighedCells.clear();
    seen.add(start);
    let mass = 0, mx = 0, mz = 0, anchored = false, touchedDooms = null;
    for (let i = 0; i < cells.length; i++) {
      const key = cells[i], x = key & 1023, z = (key >> 10) & 1023, cy = key >> 20, d = DENSITY[world.getBlock(x, cy, z) & 255];
      mass += d; mx += d * (x + 0.5); mz += d * (z + 0.5);
      for (let n = 0; n < 18; n += 3) {
        const nx = x + FACES[n], ny = cy + FACES[n + 1], nz = z + FACES[n + 2];
        if (ny <= y || nx < 0 || nz < 0 || nx >= sx || nz >= sz || ny >= sy) continue;
        const type = world.getBlock(nx, ny, nz) & 255;
        if (KIND[type] === 0) continue;
        const next = pack(nx, ny, nz);
        if (seen.has(next)) continue;
        const kind = field.kindOf(type, nx, ny, nz);
        if (kind === 1) { seen.add(next); anchored = true; break; }
        if (this.doomed.has(next)) { seen.add(next); (touchedDooms ??= new Set()).add(this.doomed.get(next)); continue; }
        const value = field.read(nx, ny, nz);
        if (value === 0) { seen.add(next); continue; }
        if (settled.has(next)) { anchored = true; break; }
        seen.add(next);
        if (value === PIN && !field.isProp(next)) { anchored = true; break; }
        cells.push(next);
      }
      if (anchored || cells.length > rules.maxCells || seen.size > this.loadBudget) break;
    }
    this.loadBudget -= seen.size;
    for (let i = 0; i < seen.size; i++) settled.add(seen.list[i]);
    // A structure too large to weigh (or to weigh in this pass's budget) is left to the support rules.
    if (anchored || cells.length > rules.maxCells || this.loadBudget < 0 || cells.length < rules.minCells) return null;
    const bearing = [], columns = [];
    for (const key of cells) {
      if ((key >> 20) !== y + 1) continue;
      const x = key & 1023, z = (key >> 10) & 1023, below = pack(x, y, z);
      columns.push({ x, z, column: below & 0xFFFFF });
      const kind = field.kindAt(x, y, z);
      if (kind === 1) return null;
      if (kind === 2) {
        if (this.doomed.has(below)) (touchedDooms ??= new Set()).add(this.doomed.get(below));
        else if (field.read(x, y, z) !== 0) {
          const shape = world.shapeAt ? world.shapeAt(x, y, z) : null;
          bearing.push({
            x, z,
            type: world.getBlock(x, y, z) & 255,
            shape,
            baseShape: shape ? (world.templateShape?.(x, y, z) ?? null) : null,
            rubble: this.rubbleCells.size > 0 && this.rubbleCells.has(below),
          });
        }
      }
    }
    return { cells, mass, cx: mx / mass, cz: mz / mass, bearing, columns, touchedDooms };
  }

  /**
   * The blocks of this layer's cut (`cuts`, column -> { type, beforeShape }) that bore
   * `load` before: cut cells under its bottom, cut cells under walls that
   * touched `load` before losing support in this pass, and cut cells joined
   * to those or to its bearing blocks in the layer (8-connected).
   */
  cutBearing(load, cuts, y) {
    const { sx, sz } = this.field, world = this.world;
    const out = [], reached = new Set(), queue = [];
    for (const c of load.bearing) queue.push(c.x, c.z);
    const addCut = (x, z, column) => {
      if (reached.has(column)) return;
      reached.add(column);
      queue.push(x, z);
      const cut = cuts.get(column);
      const baseShape = cut.beforeShape === null ? null : (world.templateShape?.(x, y, z) ?? null);
      const shape = cut.beforeShape === undefined ? baseShape : cut.beforeShape;
      out.push({ x, z, type: cut.type, shape, baseShape, rubble: false });
    };
    for (const c of load.columns) if (cuts.has(c.column)) addCut(c.x, c.z, c.column);
    if (load.touchedDooms?.size) {
      const scan = (list, includeLayer) => {
        for (const doom of list) {
          if (!load.touchedDooms.has(doom.id)) continue;
          for (const key of doom.keys) {
            const ky = key >> 20;
            if (ky === y + 1) {
              const col = key & 0xFFFFF;
              if (cuts.has(col)) addCut(key & 1023, (key >> 10) & 1023, col);
            } else if (includeLayer && ky === y && this.doomed.has(key)) {
              const col = key & 0xFFFFF;
              if (!reached.has(col)) {
                const x = key & 1023, z = (key >> 10) & 1023;
                reached.add(col);
                queue.push(x, z);
                const shape = world.shapeAt ? world.shapeAt(x, y, z) : null;
                out.push({
                  x, z,
                  type: world.getBlock(x, y, z) & 255,
                  shape,
                  baseShape: shape ? (world.templateShape?.(x, y, z) ?? null) : null,
                  rubble: this.rubbleCells.size > 0 && this.rubbleCells.has(key),
                });
              }
            }
          }
        }
      };
      scan(this.creakQueue, true);
      scan(this.dooms, false);
    }
    for (let i = 0; i < queue.length; i += 2) {
      const x = queue[i], z = queue[i + 1];
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, nz = z + dz, column = (nz << 10) | nx;
        if (nx < 0 || nz < 0 || nx >= sx || nz >= sz || reached.has(column) || !cuts.has(column)) continue;
        addCut(nx, nz, column);
      }
    }
    return out;
  }

  /** Does `load` fail on these bearing blocks? { topple } (a unit [x, z] lean, or null when crushed), or null. */
  fails(load, bearing) {
    if (!bearing.length) return null;
    let capacity = 0, bx = 0, bz = 0, active = 0;
    const points = [];
    for (const c of bearing) {
      const shape = c.shape ?? null;
      if (!shape && !c.rubble) {
        capacity += LOAD[c.type];
        active++;
        bx += c.x + 0.5;
        bz += c.z + 0.5;
        points.push([c.x, c.z], [c.x + 1, c.z], [c.x, c.z + 1], [c.x + 1, c.z + 1]);
        continue;
      }
      const baseShape = c.baseShape ?? null;
      const cap = bearingCapacity(c.type, shape, baseShape, c.rubble === true);
      if (!(cap > 0)) continue;
      capacity += cap;
      active++;
      let x0 = c.x, z0 = c.z, x1 = c.x + 1, z1 = c.z + 1;
      if (shape && shapeIntegrity(shape, baseShape) < 1) {
        const box = shapeMetrics(shape).box;
        if (box) { x0 = c.x + box[0]; z0 = c.z + box[1]; x1 = c.x + box[2]; z1 = c.z + box[3]; }
      }
      bx += (x0 + x1) * 0.5;
      bz += (z0 + z1) * 0.5;
      points.push([x0, z0], [x1, z0], [x0, z1], [x1, z1]);
    }
    if (!active) return { topple: null };
    bx /= active; bz /= active;
    const lean = Math.hypot(load.cx - bx, load.cz - bz), topple = lean > 1e-6 ? [(load.cx - bx) / lean, (load.cz - bz) / lean] : null;
    if (insideHull(convexHull(points), load.cx, load.cz) < this.loadRules.tipMargin) return { topple: topple ?? [1, 0] };
    return load.mass > capacity ? { topple: null } : null;
  }

  /** Unpin the prop pins among `cells` (a KeySet): they lose their support as if removed, and fall unless re-supported. */
  releaseProps(cells, tag) {
    const field = this.field;
    for (let i = 0; i < cells.size; i++) {
      const key = cells.list[i];
      if (!field.isProp(key)) continue;
      field.write(key & 1023, key >> 20, (key >> 10) & 1023, 0);
      field.pins--;
      this.pending.push(key, MAX, tag);
      this.orphans.push(key, tag);
      this.stats.released++;
    }
  }

  /** Encode cells as the event origin + flat [dx, dy, dz, type] list (capped). */
  encode(cells) {
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    for (const c of cells) { if (c.x < minX) minX = c.x; if (c.y < minY) minY = c.y; if (c.z < minZ) minZ = c.z; }
    const b = [], limit = Math.min(cells.length, this.rules.eventCells);
    for (let i = 0; i < limit; i++) { const c = cells[i]; b.push(c.x - minX, c.y - minY, c.z - minZ, c.t); }
    return { o: [minX, minY, minZ], b, n: cells.length };
  }

  cellsOf(keys) {
    return keys.map(key => {
      const x = key & 1023, z = (key >> 10) & 1023, y = key >> 20;
      return { x, y, z, t: this.world.getBlock(x, y, z) & 255 };
    });
  }

  /** Anchor a cluster where it stands (scripted edits keep the authored shape). */
  pin(keys) {
    for (const key of keys) {
      const x = key & 1023, z = (key >> 10) & 1023, y = key >> 20;
      this.field.write(x, y, z, PIN);
      this.field.pins++;
      this.raise.push(key, MAX);
    }
    this.stats.raiseUnits += this.field.propagate(this.raise);
  }

  /**
   * An unsupported cluster: its cells are doomed now; it creaks (and falls
   * creakMs later) once announced. An overloaded structure (checkLoads)
   * falls whatever its support then: `crush` are the bearing blocks that
   * give way under it (they crumble in place), `topple` its lean [x, z].
   */
  doom(keys, cause, origin, { crush = null, topple = null, chunkCap = null, fall = null } = {}) {
    const id = 'k' + (++this.doomSerial);
    for (const key of keys) this.doomed.set(key, id);
    this.creakQueue.push({ id, keys, cause, origin, crush, topple, chunkCap, fall });
    return id;
  }

  /**
   * A mode-scripted demolition (the Conquest Iron Bridge collapse): the
   * listed blocks creak and fall `creakMs` later whatever their support, as
   * chunks (at most `chunkCap`, default `maxChunksPerCluster`), credited to
   * `cause` like any cut. `fall` {hinge: [x, y, z], dir: [x, z], minRise}
   * topples a tower over its hinge edge instead (the Kestrel Halt grain
   * elevator, a Conquest map event): every chunk whose centre stands at
   * least `minRise` over the hinge lands where a rigid quarter turn puts it
   * (its rise out along `dir`) and turns a quarter on the way; lower chunks
   * fall as usual. Returns the creak id, or null when inactive.
   */
  bringDown(keys, { cause = null, origin = null, chunkCap = null, fall = null } = {}) {
    if (!this.field || !keys.length) return null;
    const live = keys.filter(key => !this.doomed.has(key));
    return live.length ? this.doom(live, cause == null || cause === '' ? null : String(cause), origin, { crush: new Set(), chunkCap, fall }) : null;
  }

  /**
   * Emit the queued clusters' creaks, at most `maxCreaksPerTick` events and
   * `maxCreakCellsPerTick` listed blocks per tick (always at least one), so a
   * mass support loss spreads over ticks instead of one huge snapshot. Each
   * cluster falls creakMs after its own creak.
   */
  announce() {
    const rules = this.rules, at = this.engine.now;
    let events = 0, cells = 0;
    while (this.creakQueue.length) {
      const next = this.creakQueue[0], listed = Math.min(next.keys.length, rules.eventCells);
      if (events > 0 && (events >= rules.maxCreaksPerTick || cells + listed > rules.maxCreakCellsPerTick)) break;
      this.creakQueue.shift();
      // Cells destroyed while queued are gone already.
      const keys = releaseOrder(next, this.doomed, rules.maxRemovalsPerTick);
      if (!keys.length) continue;
      events++;
      cells += listed;
      const { id, cause, origin, crush, topple, chunkCap, fall } = next;
      this.dooms.push({ id, keys, next: 0, at, fallAt: at + rules.creakMs, cause, origin, crush, topple, chunkCap, fall });
      const { o, b, n } = this.encode(this.cellsOf(keys));
      this.engine.tickEvents.push(evCreak(id, at, rules.creakMs, o, b, n));
      this.stats.creaks++;
    }
  }

  fallDue() {
    const now = this.engine.now, field = this.field;
    let budget = this.rules.maxRemovalsPerTick;
    const batches = [];
    while (this.dooms.length && budget > 0 && this.dooms[0].fallAt <= now) {
      const doom = this.dooms[0], end = releaseEnd(doom, budget, this.rules.maxRemovalsPerTick);
      if (end === doom.next) break;
      const slice = doom.keys.slice(doom.next, end);
      doom.next = end;
      if (doom.next >= doom.keys.length) this.dooms.shift();
      budget -= slice.length;
      const cells = [];
      for (const key of slice) {
        if (this.doomed.get(key) !== doom.id) continue;
        this.doomed.delete(key);
        const x = key & 1023, z = (key >> 10) & 1023, y = key >> 20, t = this.world.getBlock(x, y, z) & 255;
        // A block that regained support (a pillar placed in time) stays; an overloaded structure falls anyway.
        if (field.kindOf(t, x, y, z) === 2 && (doom.crush || field.read(x, y, z) === 0)) cells.push({ x, y, z, t });
      }
      if (cells.length) {
        this.clearRelease(doom, cells);
        batches.push({ doom, cells });
      }
    }
    for (const batch of batches) this.emitRelease(batch.doom, batch.cells);
  }

  /** Clear a released slice to air so co-falling clusters this tick never block each other's clearance. */
  clearRelease(doom, cells) {
    const engine = this.engine, cause = this.cause;
    // The removals carry the cluster's credit (to what they held: prop checks).
    this.cause = doom.cause ?? null;
    this.releasing = true;
    for (const c of cells) {
      engine.world.setBlock(c.x, c.y, c.z, AIR);
      engine.pushBlockDelta(c.x, c.y, c.z, AIR);
    }
    this.releasing = false;
    this.cause = cause;
  }

  /** Remove a doomed cluster from the world and send it down as chunks (or crumble it). */
  release(doom, cells) {
    this.clearRelease(doom, cells);
    this.emitRelease(doom, cells);
  }

  /** Fracture/group already-cleared cells and emit falling chunks or crumble events. */
  emitRelease(doom, cells) {
    const engine = this.engine;
    // Bearing blocks crushed under an overloaded structure crumble where they stood.
    const crumble = doom.crush ? cells.filter(c => doom.crush.has(pack(c.x, c.y, c.z))) : [];
    if (crumble.length) cells = cells.filter(c => !doom.crush.has(pack(c.x, c.y, c.z)));
    // The chunk cap holds per cluster, across the ticks a big cluster is released over.
    const limit = doom.chunkCap ?? this.rules.maxChunksPerCluster;
    if ((doom.spawned ?? 0) >= limit || this.chunks.length >= this.rules.maxActiveChunks) {
      crumble.push(...cells);
    } else {
      const tip = planTip(this, doom, cells);
      const groups = tip ? tipPanels(cells, this.rules.maxChunkCells) : doom.fall ? binGroups(cells, this.rules.maxChunkCells)
        : doom.crush ? rigidGroups(cells, this.rules.maxChunkCells)
        : fracturePanels(cells, this.rules, (x, y, z) => this.gapBelow(x, y, z));
      for (const group of groups) {
        const room = (doom.spawned ?? 0) < limit && this.chunks.length < this.rules.maxActiveChunks;
        if (room && group[0].gap !== 0 && this.spawnChunk(doom, group, tip)) doom.spawned = (doom.spawned ?? 0) + 1;
        else crumble.push(...group);
      }
    }
    if (crumble.length) {
      const { o, b, n } = this.encode(crumble);
      engine.tickEvents.push(evCrumble(doom.id, engine.now, o, b, n));
      this.stats.crumbles++;
      this.dropCrumbleRubble(crumble, hash(this.doomSerial, o[0], o[1], o[2], crumble.length));
    }
  }

  solidAt(x, y, z) { return isSolidBlock(this.world.getBlock(x, y, z)); }

  /** Air blocks straight below a cell before something solid (the cell itself is not counted). */
  gapBelow(x, y, z) {
    let gap = 0;
    while (y - 1 - gap >= 0 && !this.solidAt(x, y - 1 - gap, z)) gap++;
    return gap;
  }

  /**
   * Landing of a chunk whose cells were just removed: the integer drop `oy`
   * (< 0) and its time. Drifting chunks also check the neighbour columns they
   * slide over; a blocked drift falls straight instead.
   */
  landing(cells, vx, vz) {
    const own = new Set(cells.map(c => pack(c.x, c.y, c.z)));
    const bottoms = cells.filter(c => c.y === 0 || !own.has(pack(c.x, c.y - 1, c.z)));
    const g = this.rules.gravity;
    let drop = Infinity;
    for (const c of bottoms) drop = Math.min(drop, c.gap ?? this.gapBelow(c.x, c.y, c.z));
    if ((vx || vz) && drop > 0) {
      const time = Math.sqrt(2 * drop / g);
      // Long falls drift at most 0.95 blocks, so only the adjacent columns are swept.
      const reach = Math.max(Math.abs(vx), Math.abs(vz)) * time;
      if (reach > 0.95) { vx *= 0.95 / reach; vz *= 0.95 / reach; }
      const hx = vx * time, hz = vz * time;
      const sx = Math.abs(hx) > 1e-6 ? Math.sign(hx) : 0, sz = Math.abs(hz) > 1e-6 ? Math.sign(hz) : 0;
      const columns = [];
      if (sx) columns.push([sx, 0]);
      if (sz) columns.push([0, sz]);
      if (sx && sz) columns.push([sx, sz]);
      // Neighbouring lips obstruct the drift, not the vertical fall. A tiny
      // lateral motion must not arrest the panel in the air beside a ledge.
      let clear = true;
      for (let i = 0; clear && i < cells.length; i++) {
        const c = cells[i];
        for (const [dx, dz] of columns) {
          for (let y = c.y - drop; clear && y <= c.y; y++) if (this.solidAt(c.x + dx, y, c.z + dz)) clear = false;
        }
      }
      if (clear) return { drop, ms: time * 1000, vx, vz };
      vx = 0; vz = 0;
    }
    if (!(drop > 0) || !Number.isFinite(drop)) return null;
    return { drop, ms: Math.sqrt(2 * drop / g) * 1000, vx: 0, vz: 0 };
  }

  /**
   * Landing of a toppled tower's chunk (bringDown `fall`): out along `dir`
   * by its rise over the hinge less its own distance past it, as a rigid
   * quarter turn about the hinge edge would put its centre, on whatever the
   * target columns hold. Null for a chunk below `minRise` or without room there.
   */
  toppleLanding(fall, cells, pivot) {
    const rise = pivot[1] - fall.hinge[1];
    if (!(rise >= (fall.minRise ?? 0))) return null;
    const [ux, uz] = fall.dir;
    const past = (pivot[0] - fall.hinge[0]) * ux + (pivot[2] - fall.hinge[2]) * uz;
    const reach = Math.max(0, rise - past);
    const sx = Math.round(ux * reach), sz = Math.round(uz * reach);
    const own = new Set(cells.map(c => pack(c.x, c.y, c.z)));
    let drop = Infinity;
    for (const c of cells) if (c.y === 0 || !own.has(pack(c.x, c.y - 1, c.z))) drop = Math.min(drop, this.gapBelow(c.x + sx, c.y, c.z + sz));
    if (!(drop > 0) || !Number.isFinite(drop)) return null;
    const ms = Math.sqrt(2 * drop / this.rules.gravity) * 1000;
    return { drop, ms, vx: sx / (ms / 1000), vz: sz / (ms / 1000) };
  }

  spawnChunk(doom, cells, tip = null) {
    const engine = this.engine, rules = this.rules, serial = ++this.chunkSerial;
    let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    let mass = 0, px = 0, py = 0, pz = 0;
    for (const c of cells) {
      minX = Math.min(minX, c.x); minY = Math.min(minY, c.y); minZ = Math.min(minZ, c.z);
      maxX = Math.max(maxX, c.x); maxY = Math.max(maxY, c.y); maxZ = Math.max(maxZ, c.z);
      mass += DENSITY[c.t]; px += c.x + 0.5; py += c.y + 0.5; pz += c.z + 0.5;
    }
    const pivot = [px / cells.length, py / cells.length, pz / cells.length];
    const seed = hash(serial, minX, minY, minZ, cells.length);
    const random = prng(seed);
    let vx = 0, vz = 0, heading = random() * Math.PI * 2;
    if (doom.topple) {
      // A tipping structure leans and drifts toward its centre of mass.
      heading = Math.atan2(doom.topple[1], doom.topple[0]) + (random() - 0.5) * 0.3;
      vx = Math.cos(heading) * this.loadRules.toppleDrift;
      vz = Math.sin(heading) * this.loadRules.toppleDrift;
    } else if (cells.length <= rules.maxDriftCells) {
      // Drift away from the support that was lost.
      const origin = doom.origin;
      if (origin) {
        const dx = pivot[0] - origin[0] - 0.5, dz = pivot[2] - origin[2] - 0.5;
        if (Math.hypot(dx, dz) > 0.01) heading = Math.atan2(dz, dx) + (random() - 0.5) * 0.8;
      }
      const speed = rules.drift[0] + (rules.drift[1] - rules.drift[0]) * random();
      vx = Math.cos(heading) * speed;
      vz = Math.sin(heading) * speed;
    }
    const thrown = doom.fall ? this.toppleLanding(doom.fall, cells, pivot) : null;
    if (thrown) heading = Math.atan2(doom.fall.dir[1], doom.fall.dir[0]);
    const land = tip ? { ms: tip.ms, drop: tip.hinge[3], vx: 0, vz: 0 } : thrown ?? this.landing(cells, vx, vz);
    if (!land) return false;
    // Tumble about the horizontal axis across the drift.
    let rate = (rules.spin[0] + (rules.spin[1] - rules.spin[0]) * random()) * (random() < 0.5 ? -1 : 1);
    if (cells.length > rules.maxDriftCells) rate *= 0.35;
    // Negative about the cross axis: the top swings toward the heading.
    if (doom.topple) rate = -this.loadRules.toppleSpin * (0.8 + 0.4 * random());
    // A toppled tower's chunk lies on its side as it lands.
    if (thrown) rate = -(Math.PI / 2) / Math.max(0.05, land.ms / 1000) * (0.9 + 0.2 * random());
    const axis = heading + Math.PI / 2, spin = tip?.spin ?? [Math.cos(axis) * rate, 0, Math.sin(axis) * rate];
    const id = 'c' + serial, at = engine.now, velocity = [land.vx, 0, land.vz];
    // A natural collapse can shear beneath a single player. Partitioning
    // the same mass for collision must not award multiple hits on that body.
    const hit = doom.crush && !tip ? new Set() : (doom.hit ??= new Set());
    const chunk = {
      id, doom: doom.id, at, landAt: at + land.ms, landMs: land.ms, cells, o: [minX, minY, minZ],
      size: [maxX - minX + 1, maxY - minY + 1, maxZ - minZ + 1], pivot, v: velocity, drop: land.drop,
      mass, cause: doom.cause, seed, hit, prevMs: 0,
    };
    this.chunks.push(chunk);
    const { o, b, n } = this.encode(cells);
    const event = evCollapse(id, doom.id, at, o, b, n, pivot, velocity, spin, rules.gravity, land.ms);
    if (tip) {
      this.stats.tips++;
      chunk.tip = tipSection(tip, cells);
      event.hinge = tip.hinge;
    }
    chunk.motion = event;
    engine.tickEvents.push(event);
    this.stats.collapses++;
    return true;
  }

  /** Translation of a chunk `ms` after its start. */
  offset(chunk, ms) {
    if (chunk.tip) return collapseOffset(chunk.motion, Math.min(ms, chunk.landMs));
    const t = Math.min(ms, chunk.landMs) / 1000;
    return [chunk.v[0] * t, -0.5 * this.rules.gravity * t * t, chunk.v[2] * t];
  }

  stepChunks() {
    const now = this.engine.now;
    for (let i = 0; i < this.chunks.length; i++) {
      const chunk = this.chunks[i], end = Math.min(now - chunk.at, chunk.landMs);
      const ms = chunk.tip ? advanceTip(this, chunk, end) : end;
      const landed = now >= chunk.landAt;
      this.contacts(chunk, chunk.prevMs, ms, landed);
      chunk.prevMs = ms;
      if (landed || now - chunk.at > this.rules.maxFallMs) {
        this.land(chunk);
        this.chunks.splice(i--, 1);
      }
    }
  }

  /** Bodies and hulls the chunk swept between two times take crush damage once each. */
  contacts(chunk, fromMs, toMs, landed) {
    const engine = this.engine;
    if (engine.mode?.phase !== 'live') return;
    const d0 = this.offset(chunk, fromMs), d1 = this.offset(chunk, toMs), t = toMs / 1000;
    const lowX = Math.min(d0[0], d1[0]), highX = Math.max(d0[0], d1[0]);
    const lowZ = Math.min(d0[2], d1[2]), highZ = Math.max(d0[2], d1[2]);
    const lowY = d1[1], highY = d0[1];
    const [ox, oy, oz] = chunk.o, [sx, sy, sz] = chunk.size;
    const [ax0, ay0, az0, ax1, ay1, az1] = chunk.tip?.bounds ??
      [ox + lowX, oy + lowY, oz + lowZ, ox + sx + highX, oy + sy + highY, oz + sz + highZ];
    const speed = chunk.tip?.speed ?? Math.hypot(chunk.v[0], this.rules.gravity * t, chunk.v[2]);
    const sweptHits = (bx0, by0, bz0, bx1, by1, bz1, part = null) => {
      if (!overlaps(ax0, ay0, az0, ax1, ay1, az1, bx0, by0, bz0, bx1, by1, bz1)) return null;
      for (const c of chunk.cells) {
        const x0 = c.x0 ?? c.x + lowX, y0 = c.y0 ?? c.y + lowY, z0 = c.z0 ?? c.z + lowZ;
        const x1 = c.x1 ?? c.x + 1 + highX, y1 = c.y1 ?? c.y + 1 + highY, z1 = c.z1 ?? c.z + 1 + highZ;
        if (!overlaps(x0, y0, z0, x1, y1, z1, bx0, by0, bz0, bx1, by1, bz1)) continue;
        if (part) {
          // A rotated hull leaves empty corners inside its bounds. Test
          // the full swept cell against the actual oriented part.
          const box = voxelHullBox((x0 + x1 - 1) / 2, (y0 + y1 - 1) / 2, (z0 + z1 - 1) / 2);
          box.half[0] = (x1 - x0) / 2;
          box.half[1] = (y1 - y0) / 2;
          box.half[2] = (z1 - z0) / 2;
          if (!hullBoxesOverlap(part, box)) continue;
        }
        if (chunk.tip) return { x: (x0 + x1) / 2 - 0.5 - d1[0], z: (z0 + z1) / 2 - 0.5 - d1[2], radius: c.radius };
        return c;
      }
      return null;
    };
    const rules = this.rules.damage, root = Math.sqrt(Math.max(0.1, chunk.mass));
    const impact = cell => {
      const local = chunk.tip ? tipSpeed(chunk.motion, toMs, cell.radius) : speed;
      return Math.min(rules.max, rules.perMass * root * Math.max(0, local - rules.minSpeed));
    };
    const crush = landed ? Math.min(rules.max, rules.crush * root) : 0;
    const choir = engine.mode?.policy?.choir;
    for (const victim of choir ? [...engine.combatants.values(), ...choir.bodies()] : engine.combatants.values()) {
      if (victim.state !== 'alive' || victim.vehicleId || victim.objective || chunk.hit.has(victim)) continue;
      const unit = victim.unitDef;
      const height = unit ? unit.height : victim.proneT > 0.5 ? 0.7 : victim.crouch ? 1.3 : 1.85 * (victim.bodyScale || 1);
      const half = unit ? unit.radius : BODY_HALF * (victim.bodyScale || 1);
      const cell = sweptHits(victim.x - half, victim.y, victim.z - half, victim.x + half, victim.y + height, victim.z + half);
      if (!cell) continue;
      const damage = Math.max(impact(cell), crush);
      if (chunk.tip && damage <= 0) continue;
      chunk.hit.add(victim);
      if (damage > 0) this.hurt(chunk, victim, damage, [cell.x + 0.5 + d1[0], victim.y + height, cell.z + 0.5 + d1[2]]);
    }
    for (const vehicle of engine.vehicles?.vehicles?.values?.() ?? []) {
      if (!(vehicle.hp > 0) || chunk.hit.has(vehicle)) continue;
      const def = vehicleDef(vehicle), height = def?.height ?? 2;
      const reach = def ? Math.max(def.collider.halfWidth + def.collider.halfLength, height) + 6 : 2;
      if (!overlaps(ax0, ay0, az0, ax1, ay1, az1, vehicle.x - reach, vehicle.y - reach, vehicle.z - reach,
        vehicle.x + reach, vehicle.y + reach, vehicle.z + reach)) continue;
      let cell;
      if (def) {
        const pose = vehicle.type ? vehicle : { ...vehicle, type: def.type };
        for (const part of vehicleHullParts(pose, pose.x, pose.y, pose.z, pose.yaw ?? 0)) {
          const h = part.hull;
          cell = sweptHits(h.minX, part.minY, h.minZ, h.maxX, part.maxY, h.maxZ, part);
          if (cell) break;
        }
      } else {
        cell = sweptHits(vehicle.x - 1.5, vehicle.y, vehicle.z - 1.5, vehicle.x + 1.5, vehicle.y + height, vehicle.z + 1.5);
      }
      if (!cell) continue;
      const damage = Math.max(impact(cell), crush) * rules.vehicleScale;
      if (chunk.tip && damage <= 0) continue;
      chunk.hit.add(vehicle);
      if (!(damage > 0)) continue;
      // The hull model refuses a credited hit the cause may not deal (own team,
      // the mode's rules): such a chunk leaves the hull alone (no world retry).
      const { killer } = this.credit(chunk, null), point = [cell.x + 0.5 + d1[0], vehicle.y + height, cell.z + 0.5 + d1[2]];
      engine.vehicles.damage(vehicle.id, damage, killer, { cls: 'collision', point });
    }
  }

  /**
   * Who a chunk hits `victim` as: `{ killer }` the combatant whose damage
   * removed its support, null for the world (no cause, or the cause has left).
   * `{ refused: true }` when the cause may not damage that body (a team-mate
   * without friendly fire): the chunk then spares it, like any of their
   * shots would. Your own collapse still hurts you (a suicide).
   */
  credit(chunk, victim) {
    if (!chunk.cause) return { killer: null, refused: false };
    const killer = this.engine.combatants.get(chunk.cause) ?? null;
    if (!killer || killer === victim || !victim) return { killer, refused: false };
    return this.engine.mode?.canDamage?.(killer, victim) === false ? { killer: null, refused: true } : { killer, refused: false };
  }

  hurt(chunk, victim, damage, point) {
    const engine = this.engine;
    if (victim.spawnProtected || (Number.isFinite(victim.spawnProtectedUntil) && victim.spawnProtectedUntil > engine.now)) return;
    const { killer, refused } = this.credit(chunk, victim);
    if (refused) return;
    // A mode may weigh falling masonry by its own rules (Invasion, destruction/falling.js).
    const weighed = engine.mode?.policy?.fallingMasonry?.(chunk, victim, damage, killer);
    if (weighed !== undefined) {
      if (!(weighed > 0)) return;
      damage = weighed;
    }
    if (victim.unitBody) victim.markHit(null, point, 'he');
    const lethal = victim.takeDamage(damage, false, killer, COLLAPSE_WEAPON);
    // Falling rubble: the demolisher's position is not where it came from.
    engine.tickEvents.push(Object.assign(evHit(killer ? killer.id : '', victim.id, damage, false, point, victim.lastDamage), { from: null }));
    this.stats.hits++;
    if (lethal) engine.killPlayer(victim, killer, COLLAPSE_WEAPON, false, null);
  }

  /** A body, hull or structure objective near a cell: rubble never fills it. */
  occupied(x, y, z) {
    const pad = this.rules.rubble.clearance, engine = this.engine;
    for (const p of engine.combatants.values()) {
      if (p.state !== 'alive' || p.vehicleId) continue;
      const half = BODY_HALF * (p.bodyScale || 1) + pad, height = 1.9 * (p.bodyScale || 1) + pad;
      if (overlaps(x, y, z, x + 1, y + 1, z + 1, p.x - half, p.y - pad, p.z - half, p.x + half, p.y + height, p.z + half)) return true;
    }
    let paddedCell;
    for (const v of engine.vehicles?.vehicles?.values?.() ?? []) {
      const def = vehicleDef(v);
      // Cull distant vehicles before checking the same rotated footprint
      // used by clearHull. A diagonal corner can extend past both half-spans.
      const reach = (def ? def.collider.halfWidth + def.collider.halfLength : 1.5) + pad;
      if (!overlaps(x, y, z, x + 1, y + 1, z + 1, v.x - reach, v.y - pad, v.z - reach, v.x + reach, v.y + (def?.height ?? 2) + pad, v.z + reach)) continue;
      if (!def) return true;
      paddedCell ??= rectangleFootprint(x + 0.5, z + 0.5, 0.5 + pad, 0.5 + pad);
      if (footprintsOverlap(hullFootprint(def.type, v.x, v.z, v.yaw ?? 0), paddedCell)) return true;
    }
    for (const o of engine.objectives?.values?.() ?? []) {
      if (Math.floor(o.x) === x && Math.floor(o.z) === z && Math.abs(Math.floor(o.y) - y) <= 1) return true;
    }
    return false;
  }

  /** True when (x, y, z) lies on a protected road, pad, spawn, portal or ladder where blast rubble stays clear. */
  isRubbleProtected(x, y, z) {
    const world = this.world, meta = world?.meta;
    if (!meta) return false;
    const protect = rubbleProtectionFor(world);
    if (protect && (protect(x, y, z) || protect(x, y - 1, z))) return true;
    // Battlefields already fold ladders/portals into `battlefieldDamageProtection`.
    if (BATTLEFIELD_RUBBLE_PROTECT.has(world.mapId)) return false;
    if (meta.portals?.length && portalAt(meta, x + 0.5, y + 0.5, z + 0.5)) return true;
    if (meta.ladders?.length && ladderContact(meta, x + 0.5, y + 0.5, z + 0.5)) return true;
    return false;
  }

  /** Re-settle any tracked rubble columns whose floor underneath was removed or chipped away. */
  settleFloatingRubble() {
    if (!this.field || !this.rubbleSettle.length) return;
    const queued = this.rubbleSettle;
    this.rubbleSettle = [];
    const seen = new Set();
    // Process lowest y first so stacked columns settle cleanly from bottom to top.
    queued.sort((a, b) => (a >> 20) - (b >> 20));
    for (const key of queued) {
      const col = key & 0xFFFFF;
      if (seen.has(col) || !this.rubbleCells.has(key)) continue;
      seen.add(col);
      this.settleRubbleColumn(key & 1023, key >> 20, (key >> 10) & 1023);
    }
  }

  /** Drop a contiguous tracked rubble column starting at (x, startY, z) onto solid carrying ground below. */
  settleRubbleColumn(x, startY, z) {
    const world = this.world, engine = this.engine, field = this.field;
    // Walk down to the lowest floating tracked rubble cell in this contiguous stack.
    while (startY > 1 && this.rubbleCells.has(pack(x, startY - 1, z))) startY--;
    if (!this.rubbleCells.has(pack(x, startY, z))) return;
    const groundedBelow = (y) => y > 0 && this.solidAt(x, y - 1, z)
      && carriesRubble(world.shapeAt ? world.shapeAt(x, y - 1, z) : null)
      && field.valueAt(x, y - 1, z) > 0 && !this.doomed.has(pack(x, y - 1, z));
    if (groundedBelow(startY)) return;
    const stack = [];
    for (let cy = startY; cy < field.sy; cy++) {
      const k = pack(x, cy, z);
      if (!this.rubbleCells.has(k)) break;
      const t = world.getBlock(x, cy, z) & 255;
      const shape = world.shapeAt ? world.shapeAt(x, cy, z) : null;
      stack.push({ y: cy, t, shape });
      this.rubbleCells.delete(k);
    }
    if (!stack.length) return;
    const prev = this.placingRubble;
    this.placingRubble = true;
    for (const c of stack) {
      world.setBlock(x, c.y, z, AIR);
      engine.pushBlockDelta(x, c.y, z, AIR);
    }
    let floorY = startY;
    while (floorY > 1 && world.getBlock(x, floorY - 1, z) === AIR) floorY--;
    for (let i = 0; i < stack.length; i++) {
      const c = stack[i];
      if (!RUBBLE[c.t]) continue;
      // If we landed on a low/mid rubble pile that cannot yet carry a stack, merge into it first.
      if (world.fineDamage && floorY > 1 && this.rubbleCells.has(pack(x, floorY - 1, z))
        && !carriesRubble(world.shapeAt ? world.shapeAt(x, floorY - 1, z) : null)) {
        if (!this.occupied(x, floorY - 1, z) && this.growExistingRubble(x, floorY - 1, z, hash(x, floorY - 1, z, i))) {
          continue;
        }
        break;
      }
      if (floorY >= field.sy || world.getBlock(x, floorY, z) !== AIR || !groundedBelow(floorY) || this.occupied(x, floorY, z)) break;
      if (world.fineDamage && c.shape) {
        if (world.shapeCount >= MAX_CHIPPED_CELLS) break;
        if (world.setShape(x, floorY, z, c.shape, { id: c.shape.material })) {
          engine.pushShapeDelta(x, floorY, z);
          this.rubbleCells.add(pack(x, floorY, z));
          floorY++;
        } else break;
      } else if (world.setBlock(x, floorY, z, c.t)) {
        engine.pushBlockDelta(x, floorY, z, c.t);
        this.rubbleCells.add(pack(x, floorY, z));
        floorY++;
      } else break;
    }
    this.placingRubble = prev;
  }

  /** Number of contiguous tracked rubble cells directly below (x, y, z). */
  rubbleStackBelow(x, y, z) {
    let h = 0;
    while (y - 1 - h > 0 && this.rubbleCells.has(pack(x, y - 1 - h, z))) h++;
    return h;
  }

  /** True when at least `min` cardinal neighbours at (x, y, z) are solid (natural angle of repose for high stacks). */
  hasRubbleShoulder(x, y, z, min = 3) {
    let n = 0;
    if (this.solidAt(x - 1, y, z)) n++;
    if (this.solidAt(x + 1, y, z)) n++;
    if (this.solidAt(x, y, z - 1)) n++;
    if (this.solidAt(x, y, z + 1)) n++;
    return n >= min;
  }

  /** Commit a fresh rubble cell into empty AIR at (x, y, z). */
  commitNewRubble(x, y, z, material, seed, tier = 1) {
    const world = this.world, engine = this.engine;
    if (world.fineDamage && world.shapeCount >= MAX_CHIPPED_CELLS) return false;
    const prev = this.placingRubble;
    this.placingRubble = true;
    let placed = false;
    if (world.fineDamage) {
      const shape = tier > 1 ? rubbleMoundShape(material, seed, tier) : rubbleShape(material, seed);
      placed = world.setShape(x, y, z, shape);
      if (placed) engine.pushShapeDelta(x, y, z);
    } else {
      placed = world.setBlock(x, y, z, material);
      if (placed) engine.pushBlockDelta(x, y, z, material);
    }
    this.placingRubble = prev;
    if (placed) this.rubbleCells.add(pack(x, y, z));
    return placed;
  }

  /** Thicken an existing tracked rubble cell at (x, y, z) by one tier; false when already full height. */
  growExistingRubble(x, y, z, seed) {
    const world = this.world, engine = this.engine;
    if (!world.fineDamage) return false;
    const existing = world.shapeAt(x, y, z);
    if (!existing) return false;
    const next = growRubbleShape(existing, existing.material, seed);
    if (!next) return false;
    const prev = this.placingRubble;
    this.placingRubble = true;
    const updated = world.setShape(x, y, z, next, { id: existing.material });
    this.placingRubble = prev;
    if (updated) engine.pushShapeDelta(x, y, z);
    return updated;
  }

  /**
   * Deposit up to `layers` rubble increments at (x, y, z), settling down through air,
   * thickening existing rubble piles (tier 1 -> 2 -> 3), stacking onto full tier-3 mounds
   * up to `maxStack`, and optionally spilling 1 cell outward onto adjacent floor.
   */
  depositRubble(x, y, z, material, seed, layers, {
    settle = 6, maxStack = 3, allowGrow = true, allowStack = true, allowSpread = false,
    requireHeadroom = false, avoidPropping = false, protect = false,
  } = {}) {
    const world = this.world, field = this.field;
    if (!field || !field.inside(x, y, z) || y <= 0 || !RUBBLE[material]) return { placed: 0, grown: 0 };
    const startBlock = world.getBlock(x, y, z);
    if (startBlock === AIR) {
      for (let s = 0; s < settle && y > 1 && world.getBlock(x, y - 1, z) === AIR; s++) y--;
    } else if (!allowGrow || !this.rubbleCells.has(pack(x, y, z))) {
      return { placed: 0, grown: 0 };
    }
    if (this.rubbleCells.has(pack(x, y, z))) {
      while (y + 1 < field.sy && this.rubbleCells.has(pack(x, y + 1, z))) y++;
    } else if (allowGrow && world.fineDamage && y > 1 && this.rubbleCells.has(pack(x, y - 1, z))) {
      const below = world.shapeAt(x, y - 1, z);
      if (below && growRubbleShape(below, below.material, seed) !== null) y--;
    }
    const canPlaceAir = (cx, cy, cz) => {
      if (!field.inside(cx, cy, cz) || cy <= 0 || world.getBlock(cx, cy, cz) !== AIR) return false;
      if (!this.solidAt(cx, cy - 1, cz) || !carriesRubble(world.shapeAt?.(cx, cy - 1, cz))) return false;
      if (field.valueAt(cx, cy - 1, cz) === 0 || this.doomed.has(pack(cx, cy - 1, cz))) return false;
      const stack = this.rubbleStackBelow(cx, cy, cz);
      if (stack >= maxStack) return false;
      if (stack >= 2 && !this.hasRubbleShoulder(cx, cy - 1, cz, 3)) return false;
      if (requireHeadroom && cy + 1 < field.sy && world.getBlock(cx, cy + 1, cz) !== AIR) return false;
      if (avoidPropping) {
        for (const [dx, dz] of CARDINALS) {
          const nx = cx + dx, nz = cz + dz;
          if (!field.inside(nx, cy, nz)) continue;
          if (field.kindAt(nx, cy, nz) === 2 && !this.rubbleCells.has(pack(nx, cy, nz)) && !this.solidAt(nx, cy - 1, nz)) return false;
        }
      }
      if (protect && this.isRubbleProtected(cx, cy, cz)) return false;
      return !this.occupied(cx, cy, cz);
    };
    let placed = 0, grown = 0;
    for (let step = 0; step < layers; step++) {
      const k = pack(x, y, z), h = hash(seed, x, y, z, step);
      if (world.getBlock(x, y, z) === AIR) {
        if (!canPlaceAir(x, y, z)) break;
        if (!this.commitNewRubble(x, y, z, material, h, 1)) break;
        placed++;
      } else if (allowGrow && this.rubbleCells.has(k)) {
        if (this.occupied(x, y, z) || (protect && this.isRubbleProtected(x, y, z))) break;
        if (this.growExistingRubble(x, y, z, h)) {
          grown++;
          continue;
        }
        if (allowStack && y + 1 < field.sy && canPlaceAir(x, y + 1, z)) {
          y++;
          if (this.commitNewRubble(x, y, z, material, hash(seed, x, y, z, step + 7), 1)) {
            placed++;
            continue;
          }
          break;
        }
        if (allowSpread) {
          const offset = h & 3;
          let spilled = false;
          for (let d = 0; d < 4; d++) {
            const [dx, dz] = CARDINALS[(offset + d) & 3], nx = x + dx, nz = z + dz;
            if (!field.inside(nx, y, nz)) continue;
            let ny = y;
            if (world.getBlock(nx, ny, nz) === AIR) {
              for (let s = 0; s < settle && ny > 1 && world.getBlock(nx, ny - 1, nz) === AIR; s++) ny--;
            }
            if (world.getBlock(nx, ny, nz) === AIR && ny > 1 && this.rubbleCells.has(pack(nx, ny - 1, nz))
              && !this.occupied(nx, ny - 1, nz) && !(protect && this.isRubbleProtected(nx, ny - 1, nz))
              && this.growExistingRubble(nx, ny - 1, nz, hash(seed, nx, ny - 1, nz, step))) {
              grown++; spilled = true; break;
            }
            if (world.getBlock(nx, ny, nz) === AIR && canPlaceAir(nx, ny, nz)
              && this.commitNewRubble(nx, ny, nz, material, hash(seed, nx, ny, nz, step), 1)) {
              placed++; spilled = true; break;
            }
            if (this.rubbleCells.has(pack(nx, ny, nz)) && !this.occupied(nx, ny, nz)
              && !(protect && this.isRubbleProtected(nx, ny, nz))
              && this.growExistingRubble(nx, ny, nz, hash(seed, nx, ny, nz, step))) {
              grown++; spilled = true; break;
            }
          }
          if (!spilled) break;
        }
        break;
      } else {
        break;
      }
    }
    return { placed, grown };
  }

  /** Settle bounded rubble from crumbled/crushed structural blocks instead of deleting them into thin air. */
  dropCrumbleRubble(cells, seed) {
    if (!this.field || !this.enabled || !cells.length) return 0;
    const world = this.world, rules = this.rules.rubble;
    const max = rules.crumbleMax ?? 24;
    if (!(max > 0)) return 0;
    const eligible = [];
    for (const c of cells) if (RUBBLE[c.t & 255]) eligible.push(c);
    if (!eligible.length) return 0;
    const random = prng(seed ^ 0x27d4eb2d);
    const step = eligible.length > max ? eligible.length / max : 1;
    let total = 0;
    for (let i = 0; i < eligible.length && total < max; i += step) {
      if (world.fineDamage && world.shapeCount >= MAX_CHIPPED_CELLS) break;
      const idx = Math.min(eligible.length - 1, Math.floor(i + random() * Math.min(1, step)));
      const c = eligible[idx];
      const res = this.depositRubble(c.x, c.y, c.z, c.t, hash(seed, c.x, c.y, c.z), 1, {
        settle: rules.settle,
        maxStack: rules.maxStack ?? 3,
        allowGrow: true,
        allowStack: true,
        allowSpread: false,
        requireHeadroom: true,
        avoidPropping: true,
        protect: false,
      });
      total += res.placed + res.grown;
    }
    this.stats.crumbleRubble = (this.stats.crumbleRubble ?? 0) + total;
    return total;
  }

  /**
   * Scatter bounded settled rubble beneath/adjacent to structural building blocks
   * destroyed by an explosion (called by ProjectileSystem._destroyTerrain).
   */
  dropBlastRubble(destroyedCells, seed) {
    if (!this.field || !this.enabled || !Array.isArray(destroyedCells) || !destroyedCells.length) return 0;
    const world = this.world, rules = this.rules.rubble;
    const max = rules.blastMax ?? 14;
    if (!(max > 0)) return 0;
    if (world.fineDamage && world.shapeCount >= MAX_CHIPPED_CELLS) return 0;
    const eligible = [];
    for (const c of destroyedCells) {
      const t = c.t & 255;
      if (RUBBLE[t]) eligible.push({ x: c.x | 0, y: c.y | 0, z: c.z | 0, t });
    }
    if (!eligible.length) return 0;
    // Prefer lowest destroyed cells per column first so rubble lands along the whole breach footprint,
    // plus seeded 1-cell outward spill onto adjacent floor beside walls.
    const byCol = new Map();
    for (const c of eligible) {
      const col = (c.z << 10) | c.x;
      const prev = byCol.get(col);
      if (!prev || c.y < prev.y) byCol.set(col, c);
    }
    const baseList = [...byCol.values()];
    const random = prng((Number(seed) | 0) ^ 0x9e3779b9);
    for (let i = baseList.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      const tmp = baseList[i]; baseList[i] = baseList[j]; baseList[j] = tmp;
    }
    const candidates = [];
    for (const c of baseList) candidates.push(c);
    for (const c of baseList) {
      const [dx, dz] = CARDINALS[Math.floor(random() * 4)];
      candidates.push({ x: c.x + dx, y: c.y, z: c.z + dz, t: c.t });
    }
    let total = 0;
    for (const c of candidates) {
      if (total >= max) break;
      if (world.fineDamage && world.shapeCount >= MAX_CHIPPED_CELLS) break;
      const res = this.depositRubble(c.x, c.y, c.z, c.t, hash(seed, c.x, c.y, c.z), 1, {
        settle: (rules.settle ?? 6) + 2,
        maxStack: 2,
        allowGrow: true,
        allowStack: false,
        allowSpread: false,
        requireHeadroom: true,
        avoidPropping: true,
        protect: true,
      });
      total += res.placed + res.grown;
    }
    this.stats.blastRubble = (this.stats.blastRubble ?? 0) + total;
    return total;
  }

  /** Touchdown: damage what it landed on, build multi-layer rubble mounds, report the impact. */
  land(chunk) {
    const engine = this.engine, world = this.world, rules = this.rules;
    const d = this.offset(chunk, chunk.landMs);
    const sx = chunk.tip ? 0 : Math.round(d[0]), sz = chunk.tip ? 0 : Math.round(d[2]), sy = chunk.tip ? 0 : -chunk.drop;
    const cells = chunk.tip ? tippedCells(chunk) : chunk.cells;
    const speed = chunk.tip?.speed ?? Math.hypot(chunk.v[0], rules.gravity * chunk.landMs / 1000, chunk.v[2]);
    const own = new Set(cells.map(c => pack(c.x, c.y, c.z)));
    const bottoms = cells.filter(c => !own.has(pack(c.x, c.y - 1, c.z)));
    // Heavy chunks break what they hit (planks, roofs): chain collapses.
    const combat = engine.contexts?.combat;
    if (combat) {
      const scale = rules.impact.perSpeed * Math.min(4, Math.sqrt(chunk.mass));
      let hits = 0;
      for (const c of bottoms) {
        if (hits >= rules.impact.maxCells) break;
        const x = c.x + sx, y = c.y + sy - 1, z = c.z + sz, type = world.getBlock(x, y, z) & 255;
        if (this.field.kindOf(type, x, y, z) !== 2 || y <= 0) continue;
        if (chunk.tip && (chunk.tip.strikes.has(pack(x, y, z)) || !canChipCell(engine, x, y, z, type))) continue;
        // Loose rubble cushions impacts instead of self-destructing under stacked mounds.
        if (this.rubbleCells.size > 0 && this.rubbleCells.has(pack(x, y, z))) continue;
        hits++;
        const local = chunk.tip ? tipSpeed(chunk.motion, chunk.landMs, c.radius) : speed;
        damageBlock(x, y, z, type, scale * local, combat, chunk.cause);
      }
      if (this.rubbleSettle.length) this.settleFloatingRubble();
    }
    const random = prng(chunk.seed ^ 0x5bd1e995);
    const heavy = chunk.cells.length >= 32 || chunk.mass >= 20;
    const colHeight = heavy ? new Map() : null;
    if (colHeight) {
      for (const c of cells) {
        if (!RUBBLE[c.t]) continue;
        const col = (c.z << 10) | c.x;
        colHeight.set(col, (colHeight.get(col) ?? 0) + 1);
      }
    }
    const maxRubble = rules.rubble.max, maxOps = maxRubble * 2;
    const maxStack = rules.rubble.maxStack ?? 3, allowSpread = heavy && (rules.rubble.spread ?? 0) > 0;
    let rubble = 0, ops = 0;
    for (const c of bottoms) {
      if (rubble >= maxRubble || ops >= maxOps) break;
      if (world.fineDamage && world.shapeCount >= MAX_CHIPPED_CELLS && !heavy) break;
      if (!RUBBLE[c.t] || random() >= rules.rubble.fraction) continue;
      const x = c.x + sx, z = c.z + sz, y = c.y + sy;
      if (!heavy) {
        const res = this.depositRubble(x, y, z, c.t, hash(chunk.seed, x, y, z), 1, {
          settle: rules.rubble.settle,
          protect: !!chunk.tip,
          maxStack: 1,
          allowGrow: false,
          allowStack: false,
          allowSpread: false,
        });
        rubble += res.placed;
        ops += res.placed;
      } else {
        const h = colHeight.get((c.z << 10) | c.x) ?? 1;
        const layers = h >= 8 ? 4 : h >= 4 ? 3 : h >= 2 ? 2 : 1;
        const res = this.depositRubble(x, y, z, c.t, hash(chunk.seed, x, y, z), Math.min(layers, maxOps - ops), {
          settle: rules.rubble.settle,
          protect: !!chunk.tip,
          maxStack,
          allowGrow: true,
          allowStack: true,
          allowSpread,
        });
        rubble += res.placed;
        ops += res.placed + res.grown;
      }
    }
    this.stats.rubble += rubble;
    const event = evCollapseLand(chunk.id, engine.now,
      [chunk.pivot[0] + d[0], chunk.pivot[1] + d[1], chunk.pivot[2] + d[2]], chunk.cells.length, rubble, speed);
    if (chunk.tip && chunk.landMs < chunk.motion.land) event.stop = chunk.landMs;
    engine.tickEvents.push(event);
  }

  /** Per-room support memory (owned chunks only; template chunks are shared). */
  memory() { return this.field ? this.field.memory() : { chunks: 0, bytes: 0 }; }
}
