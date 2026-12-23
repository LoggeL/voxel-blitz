// Structural support field: one byte of support per structural voxel, kept
// in 8^3 chunks that exist only where structural (non-ground) blocks are.
// Rooms fork the map template's field copy-on-write, so an untouched
// Frontier room shares the template's chunks and owns only what it changed.
//
// Values: 0 = unsupported, 1..MAX = support, PIN = load-time anchor (reads as
// MAX). Natural ground (STRUCTURE_KIND 1 outside the template's demoted
// cells, structure-ground.js) is an implicit anchor and never stored; a
// demoted ground cell is structural masonry. Every kind check goes through
// `kindOf` / `kindAt`. Support flows from an anchor straight up at no cost and loses
// STRUCTURE_SIDE_COST[type] per sideways or hanging (downward) step into a
// block; the field is the unique fixpoint s(b) = max(0, max over neighbours
// n of s(n) - cost(n -> b)). Every up edge costs 0 and every other edge > 0,
// so no zero-cost cycle exists and the fixpoint is unique.
import { STRUCTURE_KIND as KIND, STRUCTURE_SIDE_COST as COST, STRUCTURE_RULES } from '../../shared/structure.js';
import { worldDimensions } from '../../shared/world/dimensions.js';
import { KeySet } from './key-set.js';
import { ROWS_PER_YIELD, groundState, labelSteps, scanRows } from './structure-ground.js';

export const SUPPORT_MAX = STRUCTURE_RULES.supportMax;
export const PIN = 255;
const MAX = SUPPORT_MAX;

/** Packed cell key: x (10 bits), z (10 bits), y (7 bits); every map fits (768 x 88 x 768). */
export const pack = (x, y, z) => (y << 20) | (z << 10) | x;
export const keyX = key => key & 1023;
export const keyZ = key => (key >> 10) & 1023;
export const keyY = key => key >> 20;

/** Bucket queue over support values, highest first; zero-cost pushes land in the bucket being drained. */
export class SupportQueue {
  constructor() {
    this.lists = Array.from({ length: MAX + 1 }, () => []);
    this.top = 0;
    this.size = 0;
    this.value = 0;
  }
  push(key, value) {
    this.lists[value].push(key);
    if (value > this.top) this.top = value;
    this.size++;
  }
  /** Pop the key of the highest value (in `this.value`); -1 when empty. */
  pop() {
    while (this.top > 0 && this.lists[this.top].length === 0) this.top--;
    if (this.top === 0) return -1;
    this.size--;
    this.value = this.top;
    return this.lists[this.top].pop();
  }
  clear() {
    for (const list of this.lists) list.length = 0;
    this.top = 0;
    this.size = 0;
  }
}

const TEMPLATE_FIELDS = new WeakMap();
/** Template builds in progress (warm-up slices): template -> suspended build. */
const TEMPLATE_BUILDS = new WeakMap();
/** Work units (cell visits) between the yields of a stepwise build. */
const BUILD_STEP_UNITS = 4096;
/**
 * Face and edge neighbour offsets [dx, dy, dz] (18-connectivity), upper ones
 * first: a structure's blocks belong together when they share a face or an
 * edge (voxelised geometry often joins only along edges).
 */
export const LINKED = Object.freeze([1, 0, -1].flatMap(dy => [-1, 0, 1].flatMap(dz => [-1, 0, 1].map(dx => [dx, dy, dz])))
  .filter(([dx, dy, dz]) => { const n = Math.abs(dx) + Math.abs(dy) + Math.abs(dz); return n === 1 || n === 2; }));
/** Cells a ground search visits before it gives up (and assumes the ground is reached). */
export const GROUND_SEARCH_CAP = 65536;
const LINKS = Int32Array.from(LINKED.flat());
const searched = new KeySet(12), searchStack = [];

/** Packed keys of every structural cell above bedrock, in index (y, z, x) order. */
function structuralCells(field, raw) {
  const { sx, sy, sz } = field;
  let out = new Int32Array(4096), count = 0;
  for (let y = 1, i = sx * sz; y < sy; y++) for (let z = 0; z < sz; z++) for (let x = 0; x < sx; x++, i++) {
    if (KIND[(raw ? raw[i] : field.block(x, y, z)) & 255] !== 2) continue;
    if (count === out.length) { const next = new Int32Array(out.length * 2); next.set(out); out = next; }
    out[count++] = (y << 20) | (z << 10) | x;
  }
  return withDemoted(field, out.subarray(0, count));
}

/** Sorted structural keys plus the field's demoted ground cells, merged in key order (keys sort as y, z, x). */
function withDemoted(field, keys) {
  if (field.demoted === null) return keys;
  const extra = demotedKeys(field);
  if (!extra.length) return keys;
  const merged = new Int32Array(keys.length + extra.length), count = keys.length;
  let a = 0, b = 0, m = 0;
  while (a < count || b < extra.length) merged[m++] = b >= extra.length || (a < count && keys[a] < extra[b]) ? keys[a++] : extra[b++];
  return merged;
}

/** Packed keys of the field's demoted ground cells holding ground material now (above bedrock), sorted. */
function demotedKeys(field) {
  const { ncx, ncz, demoted } = field, keys = [];
  for (let c = 0; c < demoted.length; c++) {
    const bits = demoted[c];
    if (!bits) continue;
    const cx = c % ncx, cz = Math.floor(c / ncx) % ncz, cy = Math.floor(c / (ncx * ncz));
    for (let i = 0; i < 512; i++) {
      if (!((bits[i >> 3] >> (i & 7)) & 1)) continue;
      const x = (cx << 3) | (i & 7), y = (cy << 3) | (i >> 6), z = (cz << 3) | ((i >> 3) & 7);
      if (y > 0 && KIND[field.block(x, y, z) & 255] === 1) keys.push(pack(x, y, z));
    }
  }
  return Int32Array.from(keys).sort();
}

export class SupportField {
  /**
   * @param {{sx:number, sy:number, sz:number}} dimensions
   * @param {(x:number, y:number, z:number) => number} blockAt live voxel reader
   */
  constructor(dimensions, blockAt, slots = null, demoted = null) {
    const { sx, sy, sz } = dimensions;
    if (sx > 1024 || sz > 1024 || sy > 128) throw new RangeError('structure field: map too large for packed keys');
    this.sx = sx; this.sy = sy; this.sz = sz;
    this.ncx = (sx + 7) >> 3; this.ncy = (sy + 7) >> 3; this.ncz = (sz + 7) >> 3;
    const count = this.ncx * this.ncy * this.ncz;
    this.block = blockAt;
    this.slots = slots ? slots.slice() : new Array(count).fill(null);
    // A forked field shares the template's chunk arrays until it writes one.
    this.owned = new Uint8Array(count);
    if (!slots) this.owned.fill(1);
    this.base = null;
    // Ground cells that are building material, not natural ground: a shared,
    // read-only 8^3 chunk bitmap (structure-ground.js) or null.
    this.demoted = demoted;
    // Load-time pins on structures that stood on the ground at load ("props",
    // packed keys; shared, read-only, or null): they anchor only while that
    // structure still reaches the ground (StructureSystem.checkProps).
    this.props = null;
    this.pins = 0;
    this.structural = 0;
  }

  chunkIndex(x, y, z) { return ((y >> 3) * this.ncz + (z >> 3)) * this.ncx + (x >> 3); }

  read(x, y, z) {
    const chunk = this.slots[((y >> 3) * this.ncz + (z >> 3)) * this.ncx + (x >> 3)];
    return chunk ? chunk[((y & 7) << 6) | ((z & 7) << 3) | (x & 7)] : 0;
  }

  write(x, y, z, value) {
    const c = ((y >> 3) * this.ncz + (z >> 3)) * this.ncx + (x >> 3);
    let chunk = this.slots[c];
    if (!chunk) {
      if (value === 0) return;
      chunk = this.slots[c] = new Uint8Array(512);
      this.owned[c] = 1;
    } else if (!this.owned[c]) {
      chunk = this.slots[c] = chunk.slice();
      this.owned[c] = 1;
    }
    chunk[((y & 7) << 6) | ((z & 7) << 3) | (x & 7)] = value;
  }

  /** True when the template marked a cell's ground as building material (demoted). */
  isDemoted(x, y, z) {
    const bits = this.demoted[((y >> 3) * this.ncz + (z >> 3)) * this.ncx + (x >> 3)];
    if (!bits) return false;
    const bit = ((y & 7) << 6) | ((z & 7) << 3) | (x & 7);
    return ((bits[bit >> 3] >> (bit & 7)) & 1) === 1;
  }

  /**
   * Structure kind of a block of `type` at a cell: 0 passable, 1 natural
   * ground (anchor), 2 structural. Ground material at a demoted cell is
   * structural, whatever stands there now (the rule is per cell, fixed per
   * map template).
   */
  kindOf(type, x, y, z) {
    const kind = KIND[type & 255];
    return kind === 1 && this.demoted !== null && this.isDemoted(x, y, z) ? 2 : kind;
  }

  /** `kindOf` the block at a cell now. */
  kindAt(x, y, z) { return this.kindOf(this.block(x, y, z), x, y, z); }

  inside(x, y, z) { return x >= 0 && z >= 0 && y >= 0 && x < this.sx && z < this.sz && y < this.sy; }

  /** Support a voxel gives its neighbours: 0 passable/out of map, MAX ground or pin. */
  valueAt(x, y, z) {
    if (!this.inside(x, y, z)) return 0;
    const kind = this.kindAt(x, y, z);
    if (kind === 0) return 0;
    if (kind === 1) return MAX;
    const value = this.read(x, y, z);
    return value === PIN ? MAX : value;
  }

  /** Support a structural block of `type` at a cell would draw from its current neighbours. */
  bestFrom(x, y, z, type) {
    const cost = COST[type & 255];
    let best = this.valueAt(x, y - 1, z);
    if (best === MAX) return MAX;
    const side = Math.max(this.valueAt(x, y + 1, z), this.valueAt(x - 1, y, z), this.valueAt(x + 1, y, z),
      this.valueAt(x, y, z - 1), this.valueAt(x, y, z + 1)) - cost;
    return side > best ? side : best;
  }

  /** Raise one neighbour to `candidate` when that improves it; returns whether it did. */
  offer(x, y, z, value, up, queue) {
    if (!this.inside(x, y, z)) return;
    const type = this.block(x, y, z) & 255;
    if (this.kindOf(type, x, y, z) !== 2) return;
    const candidate = up ? value : value - COST[type];
    if (candidate <= 0) return;
    const current = this.read(x, y, z);
    if (current === PIN || current >= candidate) return;
    this.write(x, y, z, candidate);
    queue.push(pack(x, y, z), candidate);
  }

  /** Drain `queue` (max-relaxation) for at most `budget` pops; returns the pops used. */
  propagate(queue, budget = Infinity) {
    let used = 0;
    while (used < budget) {
      const key = queue.pop();
      if (key < 0) break;
      used++;
      const value = queue.value, x = key & 1023, z = (key >> 10) & 1023, y = key >> 20;
      if (this.valueAt(x, y, z) !== value) continue;
      this.offer(x, y + 1, z, value, true, queue);
      this.offer(x, y - 1, z, value, false, queue);
      this.offer(x - 1, y, z, value, false, queue);
      this.offer(x + 1, y, z, value, false, queue);
      this.offer(x, y, z - 1, value, false, queue);
      this.offer(x, y, z + 1, value, false, queue);
    }
    return used;
  }

  /** True when a cell holds a prop pin (a pin that lasts only while its structure reaches the ground). */
  isProp(key) { return this.props !== null && this.props.has(key) && this.read(key & 1023, key >> 20, (key >> 10) & 1023) === PIN; }

  /**
   * Search the solid blocks linked to cell `start` (sharing a face or an
   * edge) for the ground, downward first. `live`: walk only supported structural blocks that are
   * not in `skip` (doomed), and count hard (non-prop) pins as ground; else
   * walk every solid block (the load-time state). Returns `{ grounded, seen }`
   * with grounded true, false (a floating structure: `seen` is all of it) or
   * null (gave up after `cap` cells). `seen` is a KeySet that the next search reuses.
   */
  searchGround(start, { live = false, skip = null, cap = GROUND_SEARCH_CAP } = {}) {
    const seen = searched.clear(), stack = searchStack, { sx, sy, sz } = this;
    stack.length = 0;
    seen.add(start);
    stack.push(start);
    while (stack.length) {
      const key = stack.pop(), x = key & 1023, z = (key >> 10) & 1023, y = key >> 20;
      // Pushed last, popped first: below, then the sides, then above.
      for (let d = 0; d < LINKS.length; d += 3) {
        const nx = x + LINKS[d], ny = y + LINKS[d + 1], nz = z + LINKS[d + 2];
        if (nx < 0 || nz < 0 || ny < 0 || nx >= sx || nz >= sz || ny >= sy) continue;
        const kind = this.kindAt(nx, ny, nz);
        if (kind === 0) continue;
        const next = pack(nx, ny, nz);
        if (kind === 1) return { grounded: true, seen };
        if (live) {
          if (seen.has(next)) continue;
          const value = this.read(nx, ny, nz);
          if (value === 0 || skip?.has(next)) continue;
          if (value === PIN && !this.props?.has(next)) return { grounded: true, seen };
        }
        if (!seen.add(next)) continue;
        stack.push(next);
        if (seen.size >= cap) return { grounded: null, seen };
      }
    }
    return { grounded: false, seen };
  }

  /** Chunks this field owns (allocated or copied) and their bytes. */
  memory() {
    let chunks = 0;
    for (let c = 0; c < this.slots.length; c++) if (this.slots[c] && this.owned[c]) chunks++;
    return { chunks, bytes: chunks * 512 + this.slots.length * 9 };
  }

  /** Restore the template state (only for forks). */
  resetToBase() {
    if (!this.base) return false;
    this.slots = this.base.slots.slice();
    this.owned.fill(0);
    this.pins = this.base.pins;
    return true;
  }

  /** A copy-on-write fork that reads the live world. */
  fork(blockAt) {
    const field = new SupportField({ sx: this.sx, sy: this.sy, sz: this.sz }, blockAt, this.slots, this.demoted);
    field.base = this;
    field.props = this.props;
    field.pins = this.pins;
    field.structural = this.structural;
    return field;
  }

  /**
   * Compute the field from scratch. `raw` (the y/z/x voxel array) speeds up the
   * scan. With `pin`, every structural block left unsupported is anchored in
   * place (lowest first, preferring blocks touching supported ones, then the
   * smallest index), so a map never collapses at load. `pins` (packed keys)
   * replays a known pin set instead (verification). `demoted` reuses a known
   * demoted-ground bitmap (null: none); left undefined, the natural ground is
   * labelled from the voxels first (structure-ground.js).
   */
  static build(dimensions, blockAt, options = {}) {
    const steps = SupportField.buildSteps(dimensions, blockAt, options);
    let step = steps.next();
    while (!step.done) step = steps.next();
    return step.value;
  }

  /**
   * `build` as a generator that yields about every BUILD_STEP_UNITS cell
   * visits and returns the field, so a caller can spread a large build over
   * short time slices (`warmStructureTemplates`).
   */
  static *buildSteps(dimensions, blockAt, { raw = null, pin = true, pins = null, demoted } = {}) {
    const field = new SupportField(dimensions, blockAt);
    const { sx, sy, sz } = field;
    if (raw) field.block = (x, y, z) => raw[(y * sz + z) * sx + x];
    // One flat scan collects the structural cells (y = 0 is bedrock) and,
    // unless a demoted set is given, the ground mask the natural ground is
    // labelled from (structure-ground.js).
    let cells;
    if (demoted === undefined) {
      const ground = groundState(dimensions, { raw, blockAt: field.block }), list = { keys: new Int32Array(4096), count: 0 };
      for (let r = 0; r < ground.rows; r += ROWS_PER_YIELD) { scanRows(ground, r, Math.min(ground.rows, r + ROWS_PER_YIELD), list); yield; }
      field.demoted = (yield* labelSteps(ground)).demoted;
      cells = withDemoted(field, list.keys.subarray(0, list.count));
    } else {
      field.demoted = demoted;
      cells = structuralCells(field, raw);
    }
    const queue = new SupportQueue();
    if (pins) for (const key of pins) {
      const x = keyX(key), y = keyY(key), z = keyZ(key);
      if (field.kindAt(x, y, z) === 2) { field.write(x, y, z, PIN); queue.push(key, MAX); field.pins++; }
    }
    yield;
    for (let i = 0; i < cells.length; i++) {
      if ((i & (BUILD_STEP_UNITS - 1)) === BUILD_STEP_UNITS - 1) yield;
      const key = cells[i], x = key & 1023, z = (key >> 10) & 1023, y = key >> 20;
      if (field.read(x, y, z) === PIN) continue;
      // Only ground neighbours (and cells seeded earlier in this scan) carry support yet.
      const best = field.bestFrom(x, y, z, field.block(x, y, z));
      if (best > 0) { field.write(x, y, z, best); queue.push(key, best); }
    }
    while (field.propagate(queue, BUILD_STEP_UNITS) === BUILD_STEP_UNITS) yield;
    field.structural = cells.length;
    if (pin && !pins) {
      const loose = [];
      for (let i = 0; i < cells.length; i++) {
        if ((i & (BUILD_STEP_UNITS - 1)) === BUILD_STEP_UNITS - 1) yield;
        const key = cells[i], x = key & 1023, z = (key >> 10) & 1023, y = key >> 20;
        if (field.read(x, y, z) !== 0) continue;
        const touching = field.valueAt(x, y - 1, z) > 0 || field.valueAt(x, y + 1, z) > 0
          || field.valueAt(x - 1, y, z) > 0 || field.valueAt(x + 1, y, z) > 0
          || field.valueAt(x, y, z - 1) > 0 || field.valueAt(x, y, z + 1) > 0;
        loose.push({ key, y, order: touching ? 0 : 1, index: (y * sz + z) * sx + x });
      }
      yield;
      loose.sort((a, b) => a.y - b.y || a.order - b.order || a.index - b.index);
      yield;
      let units = 0;
      for (const cell of loose) {
        if (++units >= BUILD_STEP_UNITS) { units = 0; yield; }
        const x = keyX(cell.key), y = cell.y, z = keyZ(cell.key);
        if (field.read(x, y, z) !== 0) continue;
        field.write(x, y, z, PIN);
        field.pins++;
        queue.push(cell.key, MAX);
        // Each pin settles completely before the next one is considered.
        for (;;) {
          const used = field.propagate(queue, BUILD_STEP_UNITS - units);
          units += used;
          if (queue.size === 0) break;
          units = 0;
          yield;
        }
      }
      // Pins on structures connected to the ground at load are props: they
      // hold the authored shape only while the structure still stands on
      // the ground. One search per structure (its pins share the result).
      const props = new Set(), known = new Map();
      for (const key of field.pinKeys()) {
        if (!known.has(key)) {
          const { grounded, seen } = field.searchGround(key);
          for (let i = 0; i < seen.size; i++) {
            const cell = seen.list[i];
            if (field.read(cell & 1023, cell >> 20, (cell >> 10) & 1023) === PIN) known.set(cell, grounded !== false);
          }
          known.set(key, grounded !== false);
          yield;
        }
        if (known.get(key)) props.add(key);
      }
      field.props = props.size ? props : null;
    }
    field.block = blockAt;
    return field;
  }

  /** Every pinned cell (packed keys). */
  pinKeys() {
    const out = [];
    for (let c = 0; c < this.slots.length; c++) {
      const chunk = this.slots[c];
      if (!chunk) continue;
      const cx = c % this.ncx, cz = Math.floor(c / this.ncx) % this.ncz, cy = Math.floor(c / (this.ncx * this.ncz));
      for (let i = 0; i < 512; i++) if (chunk[i] === PIN) out.push(pack((cx << 3) | (i & 7), (cy << 3) | (i >> 6), (cz << 3) | ((i >> 3) & 7)));
    }
    return out;
  }

  /**
   * The field of a live world state: a fork of the cached template field
   * when the world still matches its template, else a fresh build.
   */
  static forWorld(world) {
    const dimensions = worldDimensions(world);
    const blockAt = (x, y, z) => world.getBlock(x, y, z);
    const template = world.templateBlocks;
    if (template && template.length === dimensions.sx * dimensions.sy * dimensions.sz && world.matchesTemplate?.()) {
      let base = TEMPLATE_FIELDS.get(template);
      if (!base) {
        // Finish a warm-up build that is under way (or build it now).
        const steps = SupportField.templateSteps(world);
        let step = steps.next();
        while (!step.done) step = steps.next();
        base = TEMPLATE_FIELDS.get(template);
      }
      return base.fork(blockAt);
    }
    return SupportField.build(dimensions, blockAt);
  }

  /**
   * The stepwise build of a template-backed world's cached template field
   * (one shared build per template, resumable from anywhere: a warm-up slice
   * or `forWorld` finishing it). Null when the world has no template or its
   * field is cached already.
   */
  static templateSteps(world) {
    const template = world?.templateBlocks;
    if (!template || TEMPLATE_FIELDS.has(template)) return null;
    let steps = TEMPLATE_BUILDS.get(template);
    if (!steps) {
      const dimensions = worldDimensions(world);
      if (template.length !== dimensions.sx * dimensions.sy * dimensions.sz) return null;
      steps = (function* () {
        const base = yield* SupportField.buildSteps(dimensions,
          (x, y, z) => template[(y * dimensions.sz + z) * dimensions.sx + x], { raw: template });
        TEMPLATE_FIELDS.set(template, base);
        TEMPLATE_BUILDS.delete(template);
        return base;
      })();
      TEMPLATE_BUILDS.set(template, steps);
    }
    return steps;
  }

  /** True once a template-backed world's template field is cached. */
  static templateReady(world) { return !!world?.templateBlocks && TEMPLATE_FIELDS.has(world.templateBlocks); }
}
