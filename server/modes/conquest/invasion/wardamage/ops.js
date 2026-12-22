// Voxel operations of the staged war damage (../wardamage.js). Every op is a generator that
// writes through one per-tick budget and yields when the budget is spent, so a big stage
// spreads over many ticks. All writes replicate (pushBlockDelta / pushShapeDelta); what loses
// its footing goes to the engine's collapse (structure.bringDown).
import {
  AIR, ASPHALT, BARRICADE, BEDROCK, BRICK, COBBLE_WALL, CONCRETE, FLUID_BLOCKS, GRAVEL, MOLTEN, RUST,
  SCORCHED_EARTH, SOOT_BRICK, STONE, STRUCTURE_CLASS, STRUCTURE_GROUND, TIMBER, isSolidBlock,
} from '../../../../../shared/world/blocks.js';
import { mulberry32 } from '../../../../../shared/noise.js';
import { longwatchTopY } from '../../../../../shared/world/longwatch/terrain.js';
import { rubbleMoundShape } from '../../../../../shared/world/voxel-shapes.js';
import { MAX_CHIPPED_CELLS } from '../../../../sim/damage-surfaces.js';
import { pack } from '../../../../sim/structure-field.js';

const FACES = Object.freeze([[0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]]);
const DIRS = Object.freeze({ north: [0, -1], south: [0, 1], west: [-1, 0], east: [1, 0] });
/** Materials a match leaves behind on its own; anything else on a cell the map left empty was built. */
const DEBRIS = new Set([GRAVEL, SCORCHED_EARTH, SOOT_BRICK, COBBLE_WALL, BRICK, STONE, TIMBER, RUST, ASPHALT]);
/** What a heap is made of, weighted by repetition. */
const HEAP = Object.freeze([GRAVEL, GRAVEL, GRAVEL, COBBLE_WALL, COBBLE_WALL, SOOT_BRICK, SOOT_BRICK, BRICK, STONE]);

const solid = id => id !== AIR && isSolidBlock(id);
const isFoliage = id => STRUCTURE_CLASS[id] === 'foliage';
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const unpack = key => [key & 1023, key >> 20, (key >> 10) & 1023];
const colKey = (x, z) => x + z * 4096;
function hash01(x, z, seed) {
  let h = (Math.imul(x, 0x9E3779B1) ^ Math.imul(z, 0x85EBCA6B) ^ seed) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0xC2B2AE35) >>> 0;
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}
/** Patchy 0..1 field: the same for neighbouring cells, so bites and burns come in clumps. */
const patch = (x, y, z, seed, size) => hash01(Math.floor(x / size) + Math.floor(y / size) * 7919, Math.floor(z / size), seed);

const SCORE_STEPS = 4096;
/**
 * Indices of `found` by falling `score`, equal within 1/4096 of its range. A big stage finds ten thousand cells:
 * a comparator sort of those took milliseconds of one tick.
 */
function highestFirst(found) {
  let lo = Infinity, hi = -Infinity;
  for (const { score } of found) { if (score < lo) lo = score; if (score > hi) hi = score; }
  const scale = hi > lo ? (SCORE_STEPS - 1) / (hi - lo) : 0, starts = new Int32Array(SCORE_STEPS + 1), order = new Int32Array(found.length);
  const step = i => Math.floor((hi - found[i].score) * scale);
  for (let i = 0; i < found.length; i++) starts[step(i) + 1]++;
  for (let k = 1; k <= SCORE_STEPS; k++) starts[k] += starts[k - 1];
  for (let i = 0; i < found.length; i++) order[starts[step(i)]++] = i;
  return order;
}

/** Burnt counterpart of `id`, of the same or a stronger material class, or null when fire changes nothing. */
function burnt(id, kind) {
  if (kind === 1) return id === SCORCHED_EARTH ? null : SCORCHED_EARTH;
  let to;
  switch (STRUCTURE_CLASS[id] ?? 'masonry') {
    case 'glass': case 'foliage': return AIR;
    case 'wood': case 'thin': to = TIMBER; break;
    case 'heavy': to = id === CONCRETE ? ASPHALT : id === ASPHALT ? id : RUST; break;
    default: to = SOOT_BRICK;
  }
  return to === id ? null : to;
}

export function createWarOps({ policy, engine, rules, stats }) {
  let left = 0, scanLeft = 0, collapseAt = 0;
  /** Column -> terrain top before the first crater touched it: depth is measured from there. */
  let original = new Map();

  const block = (x, y, z) => engine.world.getBlock(x, y, z);
  const template = (x, y, z) => (engine.world.templateBlock ? engine.world.templateBlock(x, y, z) : engine.world.getBlock(x, y, z));
  const owned = (x, y, z) => !!policy.structures?.atCell(x, y, z);
  const dims = () => engine.world.dimensions ?? policy.mapMeta?.dimensions ?? { sx: 1024, sy: 96, sz: 320 };
  const sim = () => (engine.structure?.active && typeof engine.structure.bringDown === 'function' ? engine.structure : null);

  /** 0 nothing, 1 natural ground, 2 structure, by the collapse system's own reading of the map. */
  function kindAt(x, y, z, id = block(x, y, z)) {
    if (!solid(id)) return 0;
    const field = engine.structure?.active ? engine.structure.field : null;
    if (field) return field.kindOf(id, x, y, z);
    return STRUCTURE_GROUND.has(id) ? 1 : 2;
  }

  /** Top voxel of the map's own terrain in column (x, z), -1 off Longwatch. */
  function terrainY(x, z) {
    const { sx, sz } = dims();
    return sx === 1024 && sz === 320 ? longwatchTopY(x, z) : -1;
  }

  /** `kindAt`, with roads, yard gravel and cliff rock of the heightfield read as ground: erode, scorch, topple and support. */
  function standKind(x, y, z, id = block(x, y, z)) {
    const kind = kindAt(x, y, z, id);
    return kind === 2 && y <= terrainY(x, z) ? 1 : kind;
  }

  /** Never touched: bedrock, fluids, player structures and anything else built during the match. */
  function protectedCell(x, y, z, id) {
    if (y < 1 || id === BEDROCK || id === MOLTEN || id === BARRICADE || FLUID_BLOCKS.has(id)) return true;
    if (owned(x, y, z)) return true;
    return template(x, y, z) === AIR && !DEBRIS.has(id) && !engine.structure?.rubbleCells?.has(pack(x, y, z));
  }

  const exposed = (x, y, z) => FACES.some(([dx, dy, dz]) => !solid(block(x + dx, y + dy, z + dz)));

  function write(x, y, z, id) {
    if (engine.world.setBlock(x, y, z, id) === false) return false;
    engine.pushBlockDelta(x, y, z, id);
    left--;
    stats.edits++;
    return true;
  }

  function writeShape(x, y, z, shape) {
    if (!engine.world.setShape(x, y, z, shape)) return false;
    engine.pushShapeDelta(x, y, z);
    left--;
    stats.edits++;
    return true;
  }

  function* room() { while (left <= 0) yield; }
  function* scanned(n) {
    scanLeft -= n;
    while (scanLeft <= 0) yield;
  }

  /** One collapse at a time: a gap between them, and none while the collapse system is backed up. */
  function* collapseGate() {
    for (;;) {
      const s = sim();
      if (engine.now >= collapseAt && !(s && (s.dooms?.length ?? 0) + (s.creakQueue?.length ?? 0) > rules.maxDooms)) break;
      yield;
    }
    collapseAt = engine.now + rules.collapseGapMs;
  }

  function clampBox(box) {
    const { sx, sy, sz } = dims();
    const lo = i => Math.floor(Math.min(box[i], box[i + 3])), hi = i => Math.floor(Math.max(box[i], box[i + 3]));
    return [clamp(lo(0), 0, sx - 1), clamp(lo(1), 1, sy - 1), clamp(lo(2), 0, sz - 1),
      clamp(hi(0), 0, sx - 1), clamp(hi(1), 1, sy - 1), clamp(hi(2), 0, sz - 1)];
  }

  /** Command posts, deploy points, vehicle pads and enemy entries stay flat and free. */
  function keepClear(x, z) {
    const c = rules.clear, px = x + 0.5, pz = z + 0.5;
    for (const line of policy.layout?.lines ?? []) {
      const post = line.post;
      if (post && (px - post.x) ** 2 + (pz - post.z) ** 2 < c.post ** 2) return true;
      for (const p of line.deploy ?? []) if ((px - p.x) ** 2 + (pz - p.z) ** 2 < c.deploy ** 2) return true;
      for (const p of line.vehiclePads ?? []) if ((px - p.x) ** 2 + (pz - p.z) ** 2 < c.pad ** 2) return true;
    }
    return false;
  }

  function occupied(x, y, z) {
    const px = x + 0.5, pz = z + 0.5;
    for (const p of engine.entities?.values() ?? []) {
      if (p.state === 'alive' && Math.abs(p.x - px) < 0.9 && Math.abs(p.z - pz) < 0.9 && y + 1 > p.y - 0.1 && y < p.y + 2) return true;
    }
    for (const u of policy.units?.units.values() ?? []) {
      const r = u.def.radius + 0.6;
      if (Math.abs(u.x - px) < r && Math.abs(u.z - pz) < r && y + 1 > u.y - 0.1 && y < u.y + u.def.height) return true;
    }
    for (const v of engine.vehicles?.vehicles?.values() ?? []) {
      if (Math.abs(v.x - px) < 4 && Math.abs(v.z - pz) < 4 && Math.abs(v.y - y) < 4) return true;
    }
    return false;
  }

  /**
   * Hands every structure that hung on the removed cells and no longer reaches
   * the ground to the collapse system. `removed` are packed cell keys.
   */
  function* dropUnsupported(removed) {
    if (!removed.length) return;
    const owner = new Map(), loose = [];
    let serial = 0;
    for (const gone of removed) {
      const [gx, gy, gz] = unpack(gone);
      for (const [sx, sy, sz] of FACES) {
        const x = gx + sx, y = gy + sy, z = gz + sz;
        if (x < 0 || z < 0 || x > 1023 || z > 1023 || y < 1) continue;
        const first = pack(x, y, z);
        if (owner.has(first) || standKind(x, y, z) !== 2) continue;
        const id = ++serial, cells = [first];
        owner.set(first, id);
        let held = false;
        for (let i = 0; i < cells.length && !held; i++) {
          if ((i & 127) === 0) yield* scanned(128 * 6);
          const [cx, cy, cz] = unpack(cells[i]);
          for (const [dx, dy, dz] of FACES) {
            const nx = cx + dx, ny = cy + dy, nz = cz + dz;
            if (ny < 1) { held = true; continue; }
            if (nx < 0 || nz < 0 || nx > 1023 || nz > 1023) continue;
            const kind = standKind(nx, ny, nz);
            if (kind === 1) { held = true; continue; }
            if (kind !== 2) continue;
            const key = pack(nx, ny, nz), seen = owner.get(key);
            if (seen === id) continue;
            // Joined to an earlier search: that one stopped early, so it found its footing.
            if (seen !== undefined) { held = true; continue; }
            owner.set(key, id);
            cells.push(key);
          }
          if (cells.length > rules.maxComponent) held = true;
        }
        if (!held) loose.push(cells);
      }
    }
    for (const cells of loose) {
      const keys = [];
      for (let i = 0; i < cells.length; i++) {
        if ((i & 127) === 0) yield* scanned(128);
        const [x, y, z] = unpack(cells[i]), b = block(x, y, z);
        if (solid(b) && !protectedCell(x, y, z, b)) keys.push(cells[i]);
      }
      if (!keys.length) continue;
      const s = sim();
      if (s) {
        yield* collapseGate();
        let minY = Infinity, ox = 0, oz = 0;
        for (const key of keys) {
          const [x, y, z] = unpack(key);
          if (y < minY) { minY = y; ox = x; oz = z; }
        }
        s.bringDown(keys, { origin: [ox, minY, oz], chunkCap: rules.chunkCap });
        stats.collapses++;
      } else {
        for (const key of keys) { yield* room(); write(...unpack(key), AIR); }
      }
    }
  }

  function* collect(box, keep) {
    const [x0, y0, z0, x1, y1, z1] = box, out = [];
    for (let y = y1; y >= y0; y--) {
      for (let z = z0; z <= z1; z++) {
        yield* scanned(x1 - x0 + 1);
        for (let x = x0; x <= x1; x++) {
          const id = block(x, y, z);
          if (!solid(id) || protectedCell(x, y, z, id)) continue;
          const cell = keep(x, y, z, id);
          if (cell) out.push(cell);
        }
      }
    }
    return out;
  }

  function* erode(rawBox, fraction, seed) {
    const share = clamp(Number(fraction) || 0, 0, 1);
    if (!share) return;
    const found = yield* collect(clampBox(rawBox), (x, y, z, id) => (standKind(x, y, z, id) === 2 && exposed(x, y, z)
      ? { x, y, z, score: y + patch(x, 0, z, seed, 3) * 4 + hash01(x + y * 131, z, seed ^ 0x51) * 1.5 } : null));
    const order = highestFirst(found);
    const removed = [];
    for (let i = 0, n = Math.round(found.length * share); i < n; i++) {
      const { x, y, z } = found[order[i]];
      yield* room();
      const id = block(x, y, z);
      if (!solid(id) || protectedCell(x, y, z, id)) continue;
      if (write(x, y, z, AIR)) removed.push(pack(x, y, z));
    }
    yield* dropUnsupported(removed);
  }

  function* scorch(rawBox, fraction, seed) {
    const share = clamp(Number(fraction) || 0, 0, 1);
    if (!share) return;
    const found = yield* collect(clampBox(rawBox), (x, y, z, id) => {
      if (engine.world.shapeAt?.(x, y, z) || !exposed(x, y, z) || burnt(id, standKind(x, y, z, id)) === null) return null;
      return { x, y, z, score: patch(x, y, z, seed, 4) + hash01(x + y * 131, z, seed ^ 0x77) * 0.6 };
    });
    const order = highestFirst(found);
    const removed = [];
    for (let i = 0, n = Math.round(found.length * share); i < n; i++) {
      const { x, y, z } = found[order[i]];
      yield* room();
      const id = block(x, y, z);
      if (!solid(id) || protectedCell(x, y, z, id)) continue;
      const to = burnt(id, standKind(x, y, z, id));
      if (to !== null && write(x, y, z, to) && to === AIR) removed.push(pack(x, y, z));
    }
    yield* dropUnsupported(removed);
  }

  /** `rock` also takes natural ground out of the box (rockslides, a breach through a cliff rampart). */
  function* cut(rawBox, rock = false) {
    const found = yield* collect(clampBox(rawBox), (x, y, z, id) => {
      const kind = kindAt(x, y, z, id);
      return kind === 2 || (rock && kind === 1) ? pack(x, y, z) : null;
    });
    const removed = [];
    for (const key of found) {
      yield* room();
      const [x, y, z] = unpack(key), id = block(x, y, z);
      if (!solid(id) || protectedCell(x, y, z, id)) continue;
      if (write(x, y, z, AIR)) removed.push(key);
    }
    yield* dropUnsupported(removed);
  }

  function* topple(rawBox, side) {
    const keys = yield* collect(clampBox(rawBox), (x, y, z, id) => (standKind(x, y, z, id) === 2 ? pack(x, y, z) : null));
    if (!keys.length) return;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, z0 = Infinity, z1 = -Infinity;
    for (const key of keys) {
      const [x, y, z] = unpack(key);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
    }
    const dir = DIRS[side] ?? DIRS.west;
    const cx = (x0 + x1 + 1) / 2, cz = (z0 + z1 + 1) / 2;
    const hinge = dir[0] ? [dir[0] > 0 ? x1 + 1 : x0, y0, cz] : [cx, y0, dir[1] > 0 ? z1 + 1 : z0];
    yield* collapseGate();
    const s = sim();
    if (s) {
      s.bringDown(keys, { origin: [Math.floor(cx), y0, Math.floor(cz)], chunkCap: rules.toppleChunkCap, fall: { hinge, dir, minRise: 3 } });
      stats.collapses++;
      // Later ops of the stage (rubble) belong under the fallen structure, not on the standing one.
      const until = engine.now + rules.toppleWaitMs;
      while (engine.now < until && (s.doomed?.has(keys[0]) || s.doomed?.has(keys[keys.length - 1]))) yield;
    } else {
      for (const key of keys) { yield* room(); write(...unpack(key), AIR); }
      stats.collapses++;
    }
  }

  /** Feet cell on the ground (or floor) of column (x, z) near `refY`, or null. */
  function floorAt(x, z, refY) {
    const open = y => { const id = block(x, y, z); return !solid(id) || isFoliage(id); };
    const top = dims().sy - 2;
    let y = clamp(Math.floor(refY) + 2, 1, top);
    if (!open(y)) {
      for (let k = 0; k < 10 && y < top; k++, y++) if (open(y + 1)) return y + 1;
      return null;
    }
    for (let k = 0; k < 16 && y > 1; k++, y--) if (!open(y - 1)) return y;
    return null;
  }

  function* rubble(cx, cz, radius, height, refY, seed) {
    const R = clamp(Number(radius) || 0, 1, 16), H = clamp(Math.round(Number(height) || 0), 1, 6);
    const rand = mulberry32(seed >>> 0), reach = Math.ceil(R);
    const ox = Math.floor(cx), oz = Math.floor(cz), { sx, sz } = dims();
    for (let z = Math.max(0, oz - reach); z <= Math.min(sz - 1, oz + reach); z++) {
      for (let x = Math.max(0, ox - reach); x <= Math.min(sx - 1, ox + reach); x++) {
        // A cone of slope one: neighbouring columns differ by a step, so the heap can be walked.
        const h = Math.min(H, Math.floor(R + 1 - Math.hypot(x - ox, z - oz)));
        if (h <= 0 || keepClear(x, z)) continue;
        yield* scanned(16);
        const floor = floorAt(x, z, refY);
        if (floor === null) continue;
        for (let k = 0; k < h; k++) {
          const y = floor + k, id = block(x, y, z);
          if ((solid(id) && !isFoliage(id)) || FLUID_BLOCKS.has(id) || owned(x, y, z) || occupied(x, y, z)) break;
          yield* room();
          const material = HEAP[Math.floor(rand() * HEAP.length)];
          const ragged = k === h - 1 && engine.world.fineDamage && (engine.world.shapeCount ?? 0) < MAX_CHIPPED_CELLS && rand() < 0.6;
          if (ragged) writeShape(x, y, z, rubbleMoundShape(material, pack(x, y, z), rand() < 0.5 ? 2 : 3));
          else write(x, y, z, material);
        }
      }
    }
  }

  /** Top terrain voxel of column (x, z) near `refY`, or null when the column is covered or not terrain. */
  function terrainTop(x, z, refY) {
    const ref = Math.floor(refY);
    for (let y = Math.min(dims().sy - 2, ref + 10); y >= Math.max(1, ref - 12); y--) {
      const id = block(x, y, z);
      if (!solid(id) || isFoliage(id)) continue;
      return kindAt(x, y, z, id) === 1 && !owned(x, y, z) ? y : null;
    }
    return null;
  }

  /** Top terrain voxel of column (x, z) from the sky down, or null under roofs and trees' trunks. */
  function surfaceY(x, z) {
    for (let y = dims().sy - 2; y >= 1; y--) {
      const id = block(x, y, z);
      if (!solid(id) || isFoliage(id)) continue;
      return kindAt(x, y, z, id) === 1 ? y : null;
    }
    return null;
  }

  /** A shallow shell crater with a scorched rim; `dig` false leaves only the burn mark. */
  function* crater(cx, cz, radius, refY, seed, dig = true) {
    const R = clamp(Number(radius) || 0, 1.2, 12), depth = R >= 6 ? 3 : R >= 3 ? 2 : 1;
    const rand = mulberry32(seed >>> 0);
    const ox = Math.floor(cx), oz = Math.floor(cz), reach = Math.ceil(R + 2.2), { sx, sz } = dims();
    const columns = [];
    let lo = Infinity, hi = -Infinity;
    for (let z = Math.max(1, oz - reach); z <= Math.min(sz - 2, oz + reach); z++) {
      for (let x = Math.max(1, ox - reach); x <= Math.min(sx - 2, ox + reach); x++) {
        const d = Math.hypot(x - ox, z - oz);
        if (d > R + 2.2) continue;
        yield* scanned(12);
        const top = terrainTop(x, z, refY);
        if (top === null) continue;
        columns.push({ x, z, d, top });
        if (d <= R) {
          const base = original.get(colKey(x, z)) ?? top;
          lo = Math.min(lo, base); hi = Math.max(hi, base);
        }
      }
    }
    if (!columns.length) return;
    // Only near-level ground is dug: a bowl on a slope leaves steps nobody can climb.
    const level = hi - lo <= 1;
    for (const c of columns) {
      const { x, z } = c;
      let top = c.top;
      const inner = R - c.d - 0.5;
      if (dig && level && inner >= 0 && !keepClear(x, z)) {
        const key = colKey(x, z);
        if (!original.has(key)) original.set(key, top);
        const floor = Math.max(2, original.get(key) - Math.min(depth, 1 + Math.floor(inner / 1.6)));
        while (top > floor) {
          yield* room();
          const id = block(x, top, z), below = block(x, top - 1, z), above = block(x, top + 1, z);
          if (kindAt(x, top, z, id) !== 1 || protectedCell(x, top, z, id)) break;
          if (kindAt(x, top - 1, z, below) !== 1 || below === BEDROCK || below === MOLTEN || owned(x, top - 1, z)) break;
          if (solid(above) && !isFoliage(above)) break;
          if (FACES.some(([dx, dy, dz]) => FLUID_BLOCKS.has(block(x + dx, top + dy, z + dz)))) break;
          if (!write(x, top, z, AIR)) break;
          top--;
        }
      }
      // Solid burn in the bowl, ragged towards the rim.
      const id = block(x, top, z);
      if (kindAt(x, top, z, id) === 1 && id !== SCORCHED_EARTH && !protectedCell(x, top, z, id)
        && (c.d <= R * (dig ? 1 : 0.55) + 0.4 || rand() < 0.75 - (c.d - R * (dig ? 1 : 0.55)) * 0.28)) {
        yield* room();
        write(x, top, z, SCORCHED_EARTH);
      }
      if (c.d <= R + 1.5) {
        for (let y = top + 1; y <= top + 7; y++) {
          const leaf = block(x, y, z);
          if (!isFoliage(leaf) || rand() > (dig ? 0.7 : 0.35) || protectedCell(x, y, z, leaf)) continue;
          yield* room();
          write(x, y, z, AIR);
        }
      }
    }
    if (dig) stats.craters++;
  }

  return {
    erode, scorch, cut, topple, rubble, crater, surfaceY,
    beginTick() { left = rules.editsPerTick; scanLeft = rules.scanPerTick; },
    reset() { original = new Map(); collapseAt = 0; },
  };
}
