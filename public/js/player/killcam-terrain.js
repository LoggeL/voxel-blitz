import { AIR, BEDROCK, METAL } from '../../../shared/world/blocks.js';
import { deserializeBlocks } from '../../../shared/world/serialize.js';
import { createShapeColumns, decodeShape, shapeHasMaterial } from '../../../shared/world/voxel-shapes.js';

/** The shape a wire delta names: `s` that is malformed or foreign to `v` counts as none. */
function deltaShape(row) {
  if (typeof row.s !== 'string' || row.v === AIR) return null;
  try {
    const shape = decodeShape(row.s);
    return shapeHasMaterial(shape, row.v) ? shape : null;
  } catch {
    return null;
  }
}

const codeOf = (shape) => shape?.code ?? null;

/** `getBlock` as a per-instance function carrying the instance's shapes (voxel-shapes.js). */
function shapedGetter(terrain) {
  const getBlock = terrain.getBlock.bind(terrain);
  getBlock.shapeAt = (x, y, z) => terrain.shapeAt(x, y, z);
  getBlock.hasShapes = () => terrain.hasShapes;
  getBlock.shapesIn = (cx, cz, visit) => terrain.shapesIn(cx, cz, visit);
  return getBlock;
}

/** One terrain copy plus sparse, reversible changes per recorded snapshot. */
export class KillcamTerrain {
  /**
   * `source` is a serialized map (V1/V2/V4 bytes) or `{ blocks, dimensions,
   * shapes }`, the client's decoded arena, which is copied as is (no re-encoding).
   */
  constructor(source, damage = [], time = -Infinity) {
    const decoded = source instanceof Uint8Array ? deserializeBlocks(source)
      : { dimensions: { ...source.dimensions }, blocks: source.blocks.slice(), shapes: new Map(source.shapes) };
    this.dimensions = decoded.dimensions;
    this.blocks = decoded.blocks;
    this.shapes = decoded.shapes;
    /** `shapes` per column (createShapeColumns), built on the first shapesIn. */
    this.columns = null;
    this.getBlock = shapedGetter(this);
    this.damage = new Map();
    this.time = time;
    // Replay views (clip) that read this copy and pin each cell before it changes.
    this.views = new Set();
    for (const row of damage) {
      const i = this.index(row.x, row.y, row.z);
      if (i !== null && this.blocks[i] !== AIR && Number.isFinite(row.progress) && row.progress > 0) {
        this.damage.set(i, Math.min(1, row.progress));
      }
    }
  }

  index(x, y, z) {
    const { sx, sy, sz } = this.dimensions;
    return [x, y, z].every(Number.isInteger) && x >= 0 && x < sx && y >= 0 && y < sy && z >= 0 && z < sz
      ? (y * sz + z) * sx + x : null;
  }

  coords(i) {
    const { sx, sz } = this.dimensions;
    return { x: i % sx, y: Math.floor(i / (sx * sz)), z: Math.floor(i / sx) % sz };
  }

  getBlock(x, y, z) {
    x |= 0; y |= 0; z |= 0;
    const { sx, sy, sz } = this.dimensions;
    if (y < 0) return BEDROCK;
    if (y >= sy) return AIR;
    if (x < 0 || x >= sx || z < 0 || z >= sz) return METAL;
    return this.blocks[(y * sz + z) * sx + x];
  }

  get hasShapes() { return this.shapes.size > 0; }

  shapeAt(x, y, z) {
    if (!this.shapes.size) return null;
    const i = this.index(x | 0, y | 0, z | 0);
    return i === null ? null : this.shapes.get(i) ?? null;
  }

  /** Calls visit(x, y, z, shape) for every shaped cell of the 16x16 column (cx, cz). */
  shapesIn(cx, cz, visit) {
    if (!this.shapes.size) return;
    if (!this.columns) {
      this.columns = createShapeColumns(this.dimensions);
      for (const [i, shape] of this.shapes) this.columns.set(i, shape);
    }
    this.columns.visit(cx, cz, visit);
  }

  /** The only writer of `shapes` after construction. */
  setShapeAt(i, shape) {
    if (shape) this.shapes.set(i, shape);
    else this.shapes.delete(i);
    this.columns?.set(i, shape);
  }

  getBlockDamage(x, y, z) {
    const { sx, sy, sz } = this.dimensions;
    if (x < 0 || x >= sx || y < 0 || y >= sy || z < 0 || z >= sz) return 0;
    return this.damage.get((y * sz + z) * sx + x) || 0;
  }

  record(snapshot) {
    const changes = new Map();
    const remember = i => {
      if (changes.has(i)) return;
      const shape = this.shapes.get(i) ?? null;
      changes.set(i, { i, ...this.coords(i), before: this.blocks[i], damageBefore: this.damage.get(i) || 0, shapeBefore: shape });
      for (const view of this.views) view.pin(i, this.blocks[i], this.damage.get(i) || 0, shape);
    };
    for (const row of snapshot.blocks || []) {
      const i = row?.i;
      if (!Number.isInteger(i) || i < 0 || i >= this.blocks.length || !Number.isInteger(row.v)) continue;
      remember(i);
      this.blocks[i] = row.v;
      this.setShapeAt(i, deltaShape(row));
      this.damage.delete(i);
    }
    for (const row of snapshot.blockDamage || []) {
      if (!row || !Number.isFinite(row.progress)) continue;
      const i = this.index(row.x, row.y, row.z);
      if (i === null) continue;
      remember(i);
      if (row.progress <= 0 || row.v === AIR || this.blocks[i] === AIR) this.damage.delete(i);
      else this.damage.set(i, Math.min(1, row.progress));
    }
    this.time = snapshot.serverNow;
    return [...changes.values()].map(change => ({ ...change,
      v: this.blocks[change.i], damage: this.damage.get(change.i) || 0, shape: this.shapes.get(change.i) ?? null,
    })).filter(change => change.before !== change.v || change.damageBefore !== change.damage
      || codeOf(change.shapeBefore) !== codeOf(change.shape));
  }

  apply(changes, backwards = false) {
    for (const change of changes) {
      this.blocks[change.i] = backwards ? change.before : change.v;
      this.setShapeAt(change.i, backwards ? change.shapeBefore : change.shape);
      const damage = backwards ? change.damageBefore : change.damage;
      if (damage > 0) this.damage.set(change.i, damage);
      else this.damage.delete(change.i);
    }
  }

  /**
   * Freeze at death, then rewind to the first frame's post-snapshot state. The clip is a
   * copy-on-write view over this copy (a Frontier map is 47 MB of voxels): only the
   * rewound cells and the cells live play changes later are held. One clip at a time.
   */
  clip(frames) {
    this.release();
    const terrain = new KillcamTerrainView(this, frames[0].time);
    for (let i = frames.length - 1; i > 0; i--) {
      const changes = frames[i].terrain;
      terrain.apply(changes, true);
      // One merged tick or round reset can exceed the JS argument limit.
      for (const change of changes) terrain.changed.push(change);
    }
    return terrain;
  }

  /** Stop pinning cells for a finished clip (all clips without an argument). */
  release(view = null) {
    if (view) this.views.delete(view);
    else this.views.clear();
  }
}

/** A clip's terrain: the base copy plus the cells whose replay state may differ from it. */
export class KillcamTerrainView {
  constructor(base, time) {
    this.base = base;
    this.dimensions = base.dimensions;
    this.time = time;
    this.changed = [];
    /** flat index -> [block, damage, shape] of this view, where it may differ from the base. */
    this.cells = new Map();
    /** The shaped ones of `cells`, per column. */
    this.columns = createShapeColumns(base.dimensions);
    this.shaped = false;
    this.getBlock = shapedGetter(this);
    base.views.add(this);
  }

  index(x, y, z) { return this.base.index(x, y, z); }
  coords(i) { return this.base.coords(i); }

  /** May report true when no shaped cell is left, never false while one is. */
  get hasShapes() { return this.shaped || this.base.hasShapes; }

  setCell(i, block, damage, shape) {
    if (shape) this.shaped = true;
    this.cells.set(i, [block, damage, shape]);
    this.columns.set(i, shape);
  }

  /** The view's shaped cells of a column: the base's untouched ones, then its own. */
  shapesIn(cx, cz, visit) {
    const { sx, sz } = this.dimensions;
    this.base.shapesIn(cx, cz, (x, y, z, shape) => {
      if (!this.cells.has((y * sz + z) * sx + x)) visit(x, y, z, shape);
    });
    this.columns.visit(cx, cz, visit);
  }

  /** The base is about to change cell `i`: keep this view's value. */
  pin(i, block, damage, shape = null) {
    if (!this.cells.has(i)) this.setCell(i, block, damage, shape);
  }

  shapeAt(x, y, z) {
    const i = this.index(x | 0, y | 0, z | 0);
    if (i === null) return null;
    const cell = this.cells.get(i);
    return cell ? cell[2] : this.base.shapes.get(i) ?? null;
  }

  getBlock(x, y, z) {
    x |= 0; y |= 0; z |= 0;
    const { sx, sy, sz } = this.dimensions;
    if (y < 0) return BEDROCK;
    if (y >= sy) return AIR;
    if (x < 0 || x >= sx || z < 0 || z >= sz) return METAL;
    const i = (y * sz + z) * sx + x, cell = this.cells.get(i);
    return cell ? cell[0] : this.base.blocks[i];
  }

  getBlockDamage(x, y, z) {
    const { sx, sy, sz } = this.dimensions;
    if (x < 0 || x >= sx || y < 0 || y >= sy || z < 0 || z >= sz) return 0;
    const i = (y * sz + z) * sx + x, cell = this.cells.get(i);
    return cell ? cell[1] : this.base.damage.get(i) || 0;
  }

  apply(changes, backwards = false) {
    for (const change of changes) {
      const damage = backwards ? change.damageBefore : change.damage;
      this.setCell(change.i, backwards ? change.before : change.v, damage > 0 ? damage : 0,
        (backwards ? change.shapeBefore : change.shape) ?? null);
    }
  }

  release() { this.base.release(this); }
}
