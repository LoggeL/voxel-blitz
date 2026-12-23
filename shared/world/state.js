import { AIR, BEDROCK, GROUND, METAL, isSolidBlock } from './blocks.js';
import { getMapDimensions, worldDimensions } from './dimensions.js';
import { MAP_SPAWN_ANCHORS } from './metadata.js';
import { encodeMapFrame, mapFingerprint, rebuildHeights, serializeBlocks } from './serialize.js';
import { airspaceFor, apronFor } from './airspace.js';
import { frontierTopY } from './frontier-terrain.js';
import { redrockTopY } from './redrock-terrain.js';
import { fjordTopY } from './fjord-terrain.js';
import { longwatchTopY } from './longwatch/terrain.js';
import { isBattlefieldMap } from './battlefields.js';
import { createShapeColumns, decodeShape, shapeHasMaterial, uniformMaterial } from './voxel-shapes.js';
import { GroundField, templateGroundField } from './ground-field.js';

/** Per-battlefield outer-rim terrain sampler and authored extents for the airspace apron. */
const APRON_TERRAINS = Object.freeze({
  frontier: Object.freeze({ dimensions: getMapDimensions('frontier'), topY: frontierTopY }),
  redrock: Object.freeze({ dimensions: getMapDimensions('redrock'), topY: redrockTopY }),
  fjord: Object.freeze({ dimensions: getMapDimensions('fjord'), topY: fjordTopY }),
  longwatch: Object.freeze({ dimensions: getMapDimensions('longwatch'), topY: longwatchTopY }),
});

/**
 * The airspace apron of a map (shared/world/airspace.js), or null: a
 * battlefield (Frontier, Redrock, Ironfjord, The Long Watch) at its authored size, whose rim
 * the pure terrain builder supplies.
 */
export function mapApron(mapId, dimensions) {
  const entry = APRON_TERRAINS[mapId];
  return airspaceFor(mapId) && isBattlefieldMap(mapId) && entry
    && dimensions?.sx === entry.dimensions.sx && dimensions?.sz === entry.dimensions.sz
    ? apronFor(mapId, dimensions, entry.topY) : null;
}

const PRISTINE_BYTES = new WeakMap();
const PRISTINE_FINGERPRINTS = new WeakMap();

/** The template's serialization (voxels and shapes), shared by every state built from it. */
function pristineBytes(pristine, dimensions, shapes = null) {
  const key = shapes ?? pristine;
  let bytes = PRISTINE_BYTES.get(key);
  if (!bytes) PRISTINE_BYTES.set(key, bytes = serializeBlocks(pristine, dimensions, shapes));
  return bytes;
}
const RING = [...MAP_SPAWN_ANCHORS.foundry.fun.slice(0, 8), [64, 48]];

/**
 * Which levels of a column are solid, one bit each: a floor search reads 32 levels at once instead of voxel by
 * voxel. Reads all of `blocks` once; the world's writers keep it current through `set`.
 */
class SolidColumns {
  constructor(blocks, { sx, sy, sz }, getBlock) {
    this.sx = sx; this.sy = sy; this.sz = sz;
    this.getBlock = getBlock;
    // The last word of a column stays 0: air above the map.
    this.stride = (sy + 31 >> 5) + 1;
    const { stride } = this, words = this.words = new Uint32Array(sx * sz * stride), solid = Uint8Array.from({ length: 256 }, (_, id) => (isSolidBlock(id) ? 1 : 0));
    for (let y = 0, i = 0; y < sy; y++) {
      const bit = 1 << (y & 31);
      for (let at = y >> 5; at < words.length; at += stride, i++) if (solid[blocks[i]]) words[at] |= bit;
    }
  }

  set(x, y, z, solid) {
    const at = (z * this.sx + x) * this.stride + (y >> 5), bit = 1 << (y & 31);
    if (solid) this.words[at] |= bit; else this.words[at] &= ~bit;
  }

  /** Levels y0 .. y0 + 31 of an integer column as bits, y0 in bit 0. */
  window(x, z, y0) {
    if (y0 < 0 || x < 0 || z < 0 || x >= this.sx || z >= this.sz) {
      let bits = 0;
      for (let i = 0; i < 32; i++) if (isSolidBlock(this.getBlock(x, y0 + i, z))) bits |= 1 << i;
      return bits;
    }
    if (y0 >= this.sy) return 0;
    const at = (z * this.sx + x) * this.stride + (y0 >> 5), shift = y0 & 31;
    return shift ? (this.words[at] >>> shift) | (this.words[at + 1] << (32 - shift)) : this.words[at] | 0;
  }

  /** The highest solid level at or below y in an integer column, -1 (bedrock) at the least. */
  topBelow(x, z, y) {
    if (y < 0) return -1;
    if (x < 0 || z < 0 || x >= this.sx || z >= this.sz) {
      while (y >= 0 && !isSolidBlock(this.getBlock(x, y, z))) y--;
      return y;
    }
    if (y >= this.sy) y = this.sy - 1;
    const at = (z * this.sx + x) * this.stride;
    let w = y >> 5, bits = this.words[at + w] << (31 - (y & 31));
    if (bits) return y - Math.clz32(bits);
    while (--w >= 0) if ((bits = this.words[at + w])) return w * 32 + 31 - Math.clz32(bits);
    return -1;
  }
}

export function createStateApi(
  blocks,
  heights,
  spawnPool = null,
  mapId = 'foundry',
  meta = null,
  dimensions = getMapDimensions(mapId),
  pristine = null,
  // Template shapes (Map<index, Shape>, shared and read-only), and the live Map
  // for a state decoded from bytes (owned by the state).
  pristineShapes = null,
  liveShapes = null,
) {
  const { sx: SX, sy: SY, sz: SZ } = dimensions;
  const idx = (x, y, z) => (y * SZ + z) * SX + x;
  // Outside the map rectangle: the airspace apron's ground up to its limit
  // (shared/world/airspace.js), else (and beyond it) the solid map wall.
  let airspaceMap = mapId, apron, limit = 0;
  const outsideBlock = (x, y, z) => {
    if (apron === undefined) {
      apron = mapApron(airspaceMap, dimensions);
      limit = apron ? apron.limit : 0;
    }
    if (!apron || x < -limit || z < -limit || x >= SX + limit || z >= SZ + limit) return METAL;
    return apron.blockAt(x, y, z);
  };
  let navigationRevision = 0;
  const navigationChanges = [];
  // Template-backed states (createMapState) know their pristine voxels: they
  // count the cells that differ from it and the block replacements made, so
  // derived data (wire bytes, navigation graphs) can be cached per template
  // or per mutation instead of being rebuilt from 47 M voxels.
  if (pristine && pristine.length !== blocks.length) pristine = null;
  if (!pristine || !pristineShapes?.size) pristineShapes = null;
  let mutations = 0, serialized = null;
  // Cells that differ from the template in block or shape (the V3 map frame's
  // patch) and the per-mutation frame cache: [template frame, reference frame].
  const divergentCells = pristine ? new Set() : null;
  let frames = null;
  // Shaped cells (voxel-shapes.js): sparse, voxel index -> Shape. A shaped
  // cell's coarse voxel is always a material of its shape (shapeHasMaterial).
  const shapes = liveShapes ?? new Map(pristineShapes);
  // The same cells per 16x16 column for shapesIn(): built on the first call
  // (only meshers ask, so server rooms do not pay for it), then kept current by
  // setBlock and setShape, the only writers of `shapes`.
  let columns = null;
  const shapesIn = (cx, cz, visit) => {
    if (!shapes.size) return;
    if (!columns) {
      columns = createShapeColumns(dimensions);
      for (const [index, shape] of shapes) columns.set(index, shape);
    }
    columns.visit(cx, cz, visit);
  };
  const inMap = (x, y, z) => x >= 0 && z >= 0 && x < SX && z < SZ && y >= 0 && y < SY;
  // Closures (no `this`): getters carry them as .shapeAt.
  const shapeAt = (x, y, z) => {
    if (!shapes.size) return null;
    x |= 0; y |= 0; z |= 0;
    return inMap(x, y, z) ? shapes.get(idx(x, y, z)) ?? null : null;
  };
  // Smooth ground (ground-field.js): this world's view of its template's field,
  // or null. Derived on first use, once per template; the view reads the live
  // voxels. Getters carry it as .groundField().
  let ground;
  // Built on first use (an Invasion room's unit navigation), then kept current by the two writers of `blocks`.
  let solids = null;
  const solidColumns = () => (solids ??= new SolidColumns(blocks, dimensions, world.getBlock));
  const groundView = (field) => (field ? new GroundField(field, world.getBlock, shapeAt) : null);
  const groundField = () => (ground !== undefined ? ground
    : (ground = groundView(pristine ? templateGroundField(mapId, pristine, dimensions, pristineShapes) : null)));
  const sameShape = (index) => (!shapes.size && !pristineShapes)
    || (shapes.get(index)?.code ?? null) === (pristineShapes?.get(index)?.code ?? null);
  const trackDivergence = (index) => {
    if (!pristine) return;
    if (blocks[index] === pristine[index] && sameShape(index)) divergentCells.delete(index);
    else divergentCells.add(index);
  };
  const navigationChanged = (x, y, z) => {
    const floor = meta?.navigationFloor;
    if (!Number.isFinite(floor) || y < floor || y > floor + 2) return;
    navigationChanges.push({ revision: ++navigationRevision, x, z });
    if (navigationChanges.length > 256) navigationChanges.shift();
  };
  const world = {
    dimensions,
    mapId,
    meta,
    /** The airspace apron beyond the map rectangle (null without one). */
    get apron() { outsideBlock(-1, 0, -1); return apron; },
    /** Name the map whose airspace answers out-of-map queries (a client state decoded as the singleton). */
    setAirspaceMap(id) { airspaceMap = id; apron = undefined; },
    /** The smooth ground (ground-field.js GroundField) of this world, or null. */
    groundField,
    /** Attach a field derived elsewhere (a client state decoded from a map frame), or null. */
    setGroundTemplate(field) { ground = groundView(field); },
    /** Optional (x, y, z, before, after) observer of every coarse replacement (the server's structure system). */
    onBlockChange: null,
    /** Optional (index, block, shape) observer of a cell about to change, with what it still holds (the scene of the match). */
    beforeCellChange: null,
    /** The pristine template voxels this state started from (shared, read-only), or null. */
    get templateBlocks() { return pristine; },
    /** Block and shape changes since creation (monotonic). */
    get mutationCount() { return mutations; },
    /** True when every voxel and shape equals the pristine template again (or never changed). */
    matchesTemplate() { return pristine !== null && divergentCells.size === 0; },
    /** The template's voxel at a cell; the live voxel for states without a template. */
    templateBlock(x, y, z) {
      if (!pristine) return world.getBlock(x, y, z);
      x |= 0; y |= 0; z |= 0;
      if (y < 0) return BEDROCK;
      if (x < 0 || z < 0 || x >= SX || z >= SZ) return outsideBlock(x, y, z);
      if (y >= SY) return AIR;
      return pristine[idx(x, y, z)];
    },
    get navigationRevision() { return navigationRevision; },
    navigationChangesSince(revision) {
      if (revision === navigationRevision) return [];
      if (!navigationChanges.length || revision < navigationChanges[0].revision - 1) return null;
      return navigationChanges.filter(change => change.revision > revision);
    },

    getBlock(x, y, z) {
      x |= 0;
      y |= 0;
      z |= 0;
      if (y < 0) return BEDROCK;
      if (x < 0 || z < 0 || x >= SX || z >= SZ) return outsideBlock(x, y, z);
      if (y >= SY) return AIR;
      return blocks[idx(x, y, z)];
    },

    /** Always yields a FULL cell: a shape is dropped even when the id stays the same. */
    setBlock(x, y, z, value) {
      x |= 0;
      y |= 0;
      z |= 0;
      if (x < 0 || z < 0 || x >= SX || z >= SZ || y < 0 || y >= SY) return false;
      const index = idx(x, y, z);
      if (world.beforeCellChange && (blocks[index] !== value || shapes.has(index))) {
        world.beforeCellChange(index, blocks[index], shapes.get(index) ?? null);
      }
      const reshaped = shapes.size > 0 && shapes.delete(index);
      if (reshaped) columns?.set(index, null);
      const before = blocks[index];
      if (before === value && !reshaped) return true;
      const wasAir = before === AIR;
      blocks[index] = value;
      solids?.set(x, y, z, isSolidBlock(blocks[index]));
      trackDivergence(index);
      mutations++;
      if (before !== value && world.onBlockChange) world.onBlockChange(x, y, z, before, value);
      if (reshaped || wasAir !== (value === AIR)) navigationChanged(x, y, z);
      return true;
    },

    /** The cell's Shape, or null for a full or empty cell and outside the map. */
    shapeAt,

    /** Calls visit(x, y, z, shape) for every shaped cell of the 16x16 column (cx, cz). */
    shapesIn,

    /**
     * Make the cell a shaped one whose coarse voxel is `id`, a material the
     * shape holds (default: its primary material; a framed window keeps GLASS).
     * False, changing nothing, outside the map or when the shape does not hold
     * `id`. A null shape is air, a full single-material shape a plain block.
     */
    setShape(x, y, z, shape, { id } = {}) {
      x |= 0; y |= 0; z |= 0;
      if (!inMap(x, y, z)) return false;
      if (!shape) return (id ?? AIR) === AIR && world.setBlock(x, y, z, AIR);
      const material = id ?? shape.material;
      if (!shapeHasMaterial(shape, material)) return false;
      if (uniformMaterial(shape)) return world.setBlock(x, y, z, material);
      const index = idx(x, y, z);
      const before = blocks[index];
      if (before === material && shapes.get(index)?.code === shape.code) return true;
      if (world.beforeCellChange) world.beforeCellChange(index, before, shapes.get(index) ?? null);
      shapes.set(index, shape);
      columns?.set(index, shape);
      blocks[index] = material;
      solids?.set(x, y, z, isSolidBlock(blocks[index]));
      trackDivergence(index);
      mutations++;
      if (before !== material && world.onBlockChange) world.onBlockChange(x, y, z, before, material);
      navigationChanged(x, y, z);
      return true;
    },

    /**
     * Set block and shape in one change (net apply, restore). `shape` is null, a
     * Shape or a code string; one that is malformed or does not hold `value` is
     * ignored and the cell becomes the full block.
     */
    setCell(x, y, z, value, shape = null) {
      if (typeof shape === 'string') {
        try { shape = decodeShape(shape); } catch { shape = null; }
      }
      return shapeHasMaterial(shape, value)
        ? world.setShape(x, y, z, shape, { id: value }) : world.setBlock(x, y, z, value);
    },

    /** The template's shape at a cell; the live shape for states without a template. */
    templateShape(x, y, z) {
      if (!pristine) return shapeAt(x, y, z);
      x |= 0; y |= 0; z |= 0;
      return inMap(x, y, z) ? pristineShapes?.get(idx(x, y, z)) ?? null : null;
    },

    /** Put the template's voxel and shape back; false without a template or outside the map. */
    restoreCell(x, y, z) {
      x |= 0; y |= 0; z |= 0;
      if (!pristine || !inMap(x, y, z)) return false;
      const index = idx(x, y, z);
      return world.setCell(x, y, z, pristine[index], pristineShapes?.get(index) ?? null);
    },

    /** True while any cell is shaped. */
    get hasShapes() { return shapes.size > 0; },
    get shapeCount() { return shapes.size; },
    /** Iterator of [voxel index, Shape]. */
    shapeEntries() { return shapes.entries(); },
    /** The live Map<voxel index, Shape>, read-only by contract (change cells through setShape). */
    get shapeMap() { return shapes; },
    /** True on maps whose damage removes sub-voxels (meta.voxelShapes.damage). */
    get fineDamage() { return meta?.voxelShapes?.damage === true; },

    heightAt(x, z) {
      x |= 0;
      z |= 0;
      if (x < 0 || z < 0 || x >= SX || z >= SZ) return -1;
      return heights[z * SX + x];
    },

    findSpawns(n) {
      n = Math.max(0, n | 0);
      if (!spawnPool || spawnPool.length === 0) return findSpawnsFor(world, n);
      return Array.from(
        { length: n },
        (_, i) => ({ ...spawnPool[i % spawnPool.length] }),
      );
    },

    serializeWorld() {
      // Template-backed states change only through setBlock/setShape, so the
      // encoded bytes are reused until the next change; an unchanged (or fully
      // restored) map shares one encoding per template. Callers must treat the
      // returned bytes as read-only.
      if (!pristine) return serializeBlocks(blocks, dimensions, shapes);
      if (divergentCells.size === 0) return pristineBytes(pristine, dimensions, pristineShapes);
      if (serialized?.mutations !== mutations) serialized = { mutations, bytes: serializeBlocks(blocks, dimensions, shapes) };
      return serialized.bytes;
    },

    /** Fingerprint of the template's serialization (null without a template). */
    get templateFingerprint() {
      if (!pristine) return null;
      let fingerprint = PRISTINE_FINGERPRINTS.get(pristine);
      if (!fingerprint) {
        PRISTINE_FINGERPRINTS.set(pristine, fingerprint = mapFingerprint(pristineBytes(pristine, dimensions, pristineShapes)));
      }
      return fingerprint;
    },

    /**
     * V3 map frame (serialize.js): the template (or, with `cached`, only its
     * fingerprint) plus every cell that differs from it. Costs O(changed
     * cells) instead of re-encoding the world; cached per mutation. Returns
     * null without a template (callers then send serializeWorld()).
     */
    mapFrame({ cached = false } = {}) {
      if (!pristine) return null;
      if (frames?.mutations !== mutations) frames = { mutations, bytes: [null, null] };
      const slot = cached ? 1 : 0;
      frames.bytes[slot] ??= encodeMapFrame({
        template: pristineBytes(pristine, dimensions, pristineShapes), fingerprint: world.templateFingerprint,
        cells: divergentCells, blocks, shapes, includeTemplate: !cached,
      });
      return frames.bytes[slot];
    },

    rebuildHeightMap() {
      rebuildHeights(blocks, heights, dimensions);
    },
  };
  // Keep the live read and its solidity test together for long voxel walks.
  // Attach it to this getter so replacing getBlock also drops this shortcut.
  const read = world.getBlock;
  read.solidVoxel = (x, y, z) => isSolidBlock(read(x, y, z));
  world.getBlock.shapeAt = shapeAt;
  world.getBlock.hasShapes = () => shapes.size > 0;
  world.getBlock.shapesIn = shapesIn;
  world.getBlock.groundField = groundField;
  world.getBlock.solidColumns = solidColumns;
  return world;
}

function findSpawnsFor(world, n) {
  const out = [];
  for (const [px, pz] of RING) {
    if (out.length >= n) break;
    const spawn = freeSpotNear(world, px, pz);
    if (spawn) out.push(spawn);
  }
  if (out.length === 0 && n > 0) throw new Error('world has no walkable spawn');
  const unique = out.slice();
  while (out.length < n) out.push({ ...unique[out.length % unique.length] });
  return out;
}

function freeSpotNear(world, px, pz) {
  const { getBlock, heightAt } = world;
  const { sx: SX, sz: SZ } = worldDimensions(world);
  for (let r = 0; r < 12; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const x = px + dx;
        const z = pz + dz;
        if (x < 3 || z < 3 || x >= SX - 3 || z >= SZ - 3) continue;
        const h = heightAt(x, z);
        if (h < GROUND - 1 || h > GROUND + 9) continue;
        if (getBlock(x, h + 1, z) !== AIR || getBlock(x, h + 2, z) !== AIR) continue;
        return { x: x + 0.5, y: h + 1.02, z: z + 0.5 };
      }
    }
  }
  return null;
}

/**
 * True while a ladder's `support` column ({x, z, y0, y1}: the rungs, a post
 * the ladder hangs on) still holds it at height `y`: a solid support cell
 * within two below to one above the climber's feet cell (clamped into the
 * column). A ladder without `support`, or a caller without `solidAt`, is
 * always held, so a tower that is blown away takes its climb with it.
 */
export function ladderSupported(ladder, y, solidAt) {
  const s = ladder?.support;
  if (!s || typeof solidAt !== 'function') return true;
  const c = Math.min(s.y1, Math.max(s.y0, Math.floor(y)));
  for (let cy = Math.max(s.y0, c - 2); cy <= Math.min(s.y1, c + 1); cy++) if (solidAt(s.x, cy, s.z)) return true;
  return false;
}

function ladderAt(mapMeta, x, y, z, margin = 0, solidAt = null) {
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
  const ladders = Array.isArray(mapMeta?.ladders) ? mapMeta.ladders : [];
  const pad = Number.isFinite(margin) ? Math.max(0, margin) : 0;
  for (const ladder of ladders) {
    if (
      x >= ladder.minX - pad
      && x <= ladder.maxX + pad
      && y >= ladder.minY - pad
      && y <= ladder.maxY + pad
      && z >= ladder.minZ - pad
      && z <= ladder.maxZ + pad
      && ladderSupported(ladder, y, solidAt)
    ) {
      return ladder;
    }
  }
  return null;
}

/**
 * True when a world-space point lies within one of the map's climb volumes.
 * `solidAt(x, y, z)` (integer cells) lets a ladder with a `support` column
 * end where that column was destroyed (ladderSupported).
 */
export function ladderContact(mapMeta, x, y, z, margin = 0, solidAt = null) {
  return ladderAt(mapMeta, x, y, z, margin, solidAt) !== null;
}

/** The authored teleport portal whose trigger volume holds a world-space point, if any. */
export function portalAt(mapMeta, x, y, z) {
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
  const portals = Array.isArray(mapMeta?.portals) ? mapMeta.portals : [];
  for (const portal of portals) {
    if (x >= portal.minX && x <= portal.maxX && y >= portal.minY && y <= portal.maxY
      && z >= portal.minZ && z <= portal.maxZ) return portal;
  }
  return null;
}
