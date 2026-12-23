// 2.5D surface navigation for large heightfield maps and for arenas with
// raised decks (mapMeta.navigation {mode:'surface', cell, maxStep}).
//
// The world is cut into square cells (4 voxels on Frontier). Each cell holds
// up to two standable layers found from real voxels: the ground (or a bridge
// deck over water, or an interior floor under a roof) and an upper surface at
// least three voxels higher (a deck over a dry bank, an upper storey). A layer
// needs two voxels of headroom and support from at least two of the cell's
// four inner columns. Open water with air above is a swim node: legal but
// expensive. Edges join the eight neighbours; each is validated by walking the
// straight line between cell centres at half-voxel steps, so walls, fences,
// trench lips and cliffs are found from the voxels themselves. Steps up of up
// to maxStep voxels are ordinary hops, one more is a vault (costlier), drops
// of up to three voxels are allowed downhill only: edges are directional.
//
// Routes are A* on typed arrays with an octile heuristic. A request whose
// target cannot be reached returns the path to the reachable node closest to
// it (flagged partial). Terrain changes are applied incrementally from the
// engine's changed-block log; nothing is rebuilt wholesale after attach.

import { worldDimensions } from '../shared/world/dimensions.js';
import { FLUID_BLOCKS, isSolidBlock } from '../shared/world/blocks.js';

const NAVS = new WeakMap();
// Graphs of pristine template worlds, per template voxels and graph options:
// a fresh room (or a fully restored map) copies them instead of rebuilding.
const PRISTINE_GRAPHS = new WeakMap();
const DIRS = Object.freeze([[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]);
const OPPOSITE = Object.freeze([1, 0, 3, 2, 5, 4, 7, 6]);
const SQRT2 = Math.SQRT2;
const MAX_DROP = 3;          // voxels a walker may step down along an edge
const SOLID_RUN_STOP = 6;    // consecutive solid voxels that end a column scan (terrain mass)
const WATER_COST = 10;       // swimming is legal but slow, exposed and the banks are steep
const VAULT_COST = 1.6;      // a two-voxel rise needs a vault
const CLIMB_COST = 0.15;     // per voxel of rise, so gentle routes win ties
const LOOKAHEAD = 14;        // metres of straight walk a follower may skip ahead
const ROUTE_TTL_MS = 6000;
// A* node expansions per tick after which further replans wait for the next
// tick (a follower keeps its previous route meanwhile). The first search of a
// tick always runs, so a burst of replans (match start, a squad order, a
// crater across many routes) spreads over a few ticks instead of one.
const SEARCH_BUDGET_NODES = 4500;
const REVERSE_PROBE_NODES = 2048;    // reverse flood from a goal in another component before the full A*
const PARTIAL_SEARCH_NODES = 4096;   // A* budget toward a goal known to be unreachable
const DETOUR_PROBE_NODES = 2048;     // flood proving a link a terrain change cut still has a way round
const CHANGE_LOG = 256;              // applyChanges entries kept for route invalidation
const SLIVER_NODES = 4;              // fine grids: smaller regions are no snap target (see nodeAt)
const PARTIAL_RETRY_MS = 2000;       // an unreachable goal is tried again this long after the last search when terrain changed elsewhere
const UNREACHED_TARGET_SLACK = 8;    // m an unreachable (partial) route's target may move before a replan

const NODE_NONE = -1;
const F_WALK = 1, F_WATER = 2;

/** Per block id: 1 where a body can be, neither solid nor a fluid. */
const OPEN = Uint8Array.from({ length: 256 }, (_, id) => (!isSolidBlock(id) && !FLUID_BLOCKS.has(id) ? 1 : 0));
const passable = block => OPEN[block] === 1;

/** Surface navigation for a world, built once and cached; null for other maps. */
export function surfaceNavigation(world) {
  if (world?.meta?.navigation?.mode !== 'surface') return null;
  let nav = NAVS.get(world);
  if (!nav) {
    nav = new SurfaceNav(world, world.meta.navigation);
    nav.rebuild();
    NAVS.set(world, nav);
  }
  return nav;
}

export class SurfaceNav {
  constructor(world, { cell = 4, maxStep = 1 } = {}) {
    this.world = world;
    const { sx, sy, sz } = worldDimensions(world);
    this.sx = sx; this.sy = sy; this.sz = sz;
    this.cell = Math.max(2, Math.min(8, Math.trunc(cell) || 4));
    this.maxStep = Math.max(1, Math.trunc(maxStep) || 1);
    this.maxClimb = this.maxStep + 1;
    this.gw = Math.ceil(sx / this.cell);
    this.gd = Math.ceil(sz / this.cell);
    const cells = this.gw * this.gd;
    this.nodes = cells * 2;
    this.height = new Int16Array(this.nodes).fill(NODE_NONE);  // feet y of a layer
    this.flags = new Uint8Array(this.nodes);
    this.edges = new Uint16Array(this.nodes);   // 8 directions x 2 bits: target layer 0 / 1
    this.floodTree = new Uint16Array(this.nodes);  // discovery edges, maintained for the first region
    this.component = new Int32Array(this.nodes).fill(-1);
    this.seeds = new Int32Array(this.nodes);    // first (lowest) node of each label, ascending
    this.sizes = new Int32Array(this.nodes);    // nodes in each label's region
    this.labels = 0;
    this.revision = 0;
    this.buildMs = 0;
    // A* scratch, reused by every query.
    this.g = new Float32Array(this.nodes);
    this.f = new Float32Array(this.nodes);
    this.parent = new Int32Array(this.nodes);
    this.stamp = new Uint32Array(this.nodes);
    this.closed = new Uint32Array(this.nodes);
    this.search = 0;
    this.lastExpanded = 0;
    this.budgetAt = NaN;        // tick time of the expansion budget below
    this.budgetUsed = 0;        // A* expansions spent by waypoint() this tick
    this.heap = new Int32Array(this.nodes);
    this.heapSize = 0;
    this.rstamp = new Uint32Array(this.nodes);
    this.rsearch = 0;
    this.rqueue = new Int32Array(REVERSE_PROBE_NODES + 16);
    this.changes = [];          // [{ revision, cells: Set }] from applyChanges, newest last
    this.queued = new Set();    // changed cells applyQueued() has yet to look at
    this.colScratch = [];
    // Node offset of each direction's neighbour cell (layer 0), for flood fills.
    this.dirOffsets = Int32Array.from(DIRS, ([dx, dz]) => (dz * this.gw + dx) * 2);
    // Edge bit d*2+l leads to layer l of the neighbour in direction d.
    this.edgeOffsets = Int32Array.from({ length: 16 }, (_, bit) => this.dirOffsets[bit >> 1] + (bit & 1));
    this.floodQueue = null;
    this.watch = null;          // TerrainWatch over the engine's changed-block log (set by the bot manager)
  }

  // ---------------------------------------------------------------- build --

  /** Full build from the world's voxels. */
  build() {
    const start = performance.now();
    const cells = this.gw * this.gd;
    for (let c = 0; c < cells; c++) this.computeCell(c, true);
    for (let c = 0; c < cells; c++) this.computeEdgesFrom(c, true);
    this.labelComponents();
    this.buildMs = performance.now() - start;
    return this;
  }

  /**
   * build(), except that a world matching its pristine template copies the
   * template's graph (the graph is a pure function of the voxels; built once
   * per process): a new room or a fully restored map skips ~110 ms of work.
   */
  rebuild() {
    this.queued.clear();
    const template = this.world.matchesTemplate?.() ? this.world.templateBlocks : null;
    if (!template) return this.build();
    const key = `${this.cell}:${this.maxStep}:${this.nodes}`;
    const cached = PRISTINE_GRAPHS.get(template)?.get(key);
    if (!cached) {
      this.build();
      if (!PRISTINE_GRAPHS.has(template)) PRISTINE_GRAPHS.set(template, new Map());
      PRISTINE_GRAPHS.get(template).set(key, { height: this.height.slice(), flags: this.flags.slice(),
        edges: this.edges.slice(), floodTree: this.floodTree.slice(), component: this.component.slice(), seeds: this.seeds.slice(0, this.labels),
        sizes: this.sizes.slice(0, this.labels) });
      return this;
    }
    const start = performance.now();
    this.height.set(cached.height); this.flags.set(cached.flags);
    this.edges.set(cached.edges); this.floodTree.set(cached.floodTree); this.component.set(cached.component);
    this.seeds.set(cached.seeds); this.sizes.set(cached.sizes); this.labels = cached.seeds.length;
    this.buildMs = performance.now() - start;
    return this;
  }

  /** Standable feet heights in one column, top down, plus the open water surface (feet y) or -1. */
  scanColumn(x, z, initial, out) {
    out.length = 0;
    const getBlock = this.world.getBlock;
    let top = initial ? this.world.heightAt?.(x, z) : -1;
    if (!Number.isFinite(top) || top < 0 || top >= this.sy) top = this.sy - 1;
    let y = Math.min(this.sy - 1, top + 3);
    let headroom = y >= this.sy - 1 ? 3 : 0, solidRun = 0, water = -1;
    for (; y >= 0; y--) {
      const block = getBlock(x, y, z);
      if (FLUID_BLOCKS.has(block)) {
        if (water < 0 && headroom >= 1) water = y;
        headroom = 0; solidRun = 0;
        continue;
      }
      if (isSolidBlock(block)) {
        if (headroom >= 2) out.push(y + 1);
        headroom = 0;
        if (++solidRun >= SOLID_RUN_STOP) break;
      } else { headroom++; solidRun = 0; }
    }
    return water;
  }

  computeCell(c, initial) {
    const cx = c % this.gw, cz = (c / this.gw) | 0, cell = this.cell;
    const x0 = cx * cell, z0 = cz * cell;
    const lo = cell >= 4 ? 1 : 0, hi = cell >= 4 ? 2 : cell - 1;
    const floors = [];        // [height, column]
    let waterCols = 0, waterY = 0, column = 0;
    const scratch = this.colScratch;
    for (let dz = lo; dz <= hi; dz++) for (let dx = lo; dx <= hi; dx++) {
      const x = x0 + dx, z = z0 + dz;
      if (x >= this.sx || z >= this.sz) { column++; continue; }
      const water = this.scanColumn(x, z, initial, scratch);
      for (const h of scratch) floors.push(h * 8 + column);
      if (water >= 0) { waterCols++; waterY = Math.max(waterY, water); }
      column++;
    }
    const a = c * 2, b = a + 1;
    this.height[a] = this.height[b] = NODE_NONE;
    this.flags[a] = this.flags[b] = 0;
    floors.sort((p, q) => p - q);
    // Cluster heights whose neighbours differ by at most one voxel; a cluster
    // needs two distinct supporting columns.
    const clusters = [];
    let i = 0;
    while (i < floors.length) {
      let j = i, mask = 0, sum = 0, n = 0;
      let last = floors[i] >> 3;
      while (j < floors.length && (floors[j] >> 3) - last <= 1) {
        last = floors[j] >> 3; mask |= 1 << (floors[j] & 7); sum += last; n++; j++;
      }
      let cols = 0; for (let m = mask; m; m &= m - 1) cols++;
      if (cols >= 2) clusters.push(Math.round(sum / n));
      i = j;
    }
    // Fine grids (arenas, cells under 4): a layer stands where its centre does.
    // Otherwise it can sit inside a wall or a hedge, where no route reaches and
    // a body beside it still snaps.
    if (cell < 4) {
      const [px, pz] = this.cellCenter(c);
      for (let k = clusters.length - 1; k >= 0; k--) {
        const feet = this.floorNear(px, pz, clusters[k], 1, 1);
        if (Number.isNaN(feet)) clusters.splice(k, 1);
        else clusters[k] = feet;
      }
    }
    // Two layers per cell, by importance: the lowest walkable floor (ground,
    // bridge deck, interior floor); then an open water surface at least three
    // voxels below it (the river under a deck) or, failing that, the highest
    // floor three or more above it (an upper storey). Open river cells with
    // no floor become swim nodes.
    const swim = waterCols >= 2 && !clusters.some(h => Math.abs(h - waterY) <= 2);
    if (clusters.length) {
      this.height[a] = clusters[0]; this.flags[a] = F_WALK;
      if (swim && clusters[0] - waterY >= 3) { this.height[b] = waterY; this.flags[b] = F_WATER; }
      else for (let k = clusters.length - 1; k >= 1; k--) {
        if (clusters[k] - clusters[0] >= 3) { this.height[b] = clusters[k]; this.flags[b] = F_WALK; break; }
      }
    } else if (swim) { this.height[a] = waterY; this.flags[a] = F_WATER; }
    if (cx === 0 || cz === 0 || cx === this.gw - 1 || cz === this.gd - 1) {
      // Map rim cells never carry routes (the outer wall and boundary).
      this.height[a] = this.height[b] = NODE_NONE; this.flags[a] = this.flags[b] = 0;
    }
  }

  /** Feet y of the standable (or swimmable) surface in a column nearest to `h`, within [h-down, h+up], or NaN. */
  floorNear(x, z, h, up = this.maxClimb, down = MAX_DROP) {
    x = Math.floor(x); z = Math.floor(z);
    if (x < 0 || z < 0 || x >= this.sx || z >= this.sz) return NaN;
    const getBlock = this.world.getBlock;
    let best = NaN, bestDelta = Infinity;
    const top = Math.min(this.sy - 2, h + up), bottom = Math.max(1, h - down);
    // A flat step is the unique nearest floor. Try it before scanning the
    // other levels, retaining the high-to-low tie break on uneven ground.
    if (Number.isInteger(h) && Number.isInteger(top) && h >= bottom && h <= top) {
      const current = getBlock(x, h, z);
      if (passable(getBlock(x, h + 1, z)) &&
          (FLUID_BLOCKS.has(current) || (isSolidBlock(getBlock(x, h - 1, z)) && passable(current)))) return h;
    }
    let above = getBlock(x, top + 1, z), at = getBlock(x, top, z);
    for (let feet = top; feet >= bottom; feet--) {
      const below = getBlock(x, feet - 1, z);
      const surface = (FLUID_BLOCKS.has(at) && passable(above))
        || (isSolidBlock(below) && passable(at) && passable(above));
      if (surface) {
        const delta = Math.abs(feet - h);
        if (delta < bestDelta) { best = feet; bestDelta = delta; }
        if (feet <= h) break;
      }
      above = at; at = below;
    }
    return best;
  }

  /**
   * Walk a straight line at half-voxel steps from (ax,az,ah) to (bx,bz).
   * Returns the arrival height and the extreme per-step rise and drop, or null
   * when the line is blocked (a wall, a missing floor, no body clearance).
   */
  walkLine(ax, az, ah, bx, bz) {
    const dx = bx - ax, dz = bz - az, length = Math.hypot(dx, dz);
    const steps = Math.max(1, Math.ceil(length / 0.5));
    const nx = length > 1e-6 ? -dz / length : 0, nz = length > 1e-6 ? dx / length : 0;
    const getBlock = this.world.getBlock;
    let h = ah, rise = 0, drop = 0, water = 0;
    let lastX = Math.floor(ax), lastZ = Math.floor(az);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps, px = ax + dx * t, pz = az + dz * t;
      const vx = Math.floor(px), vz = Math.floor(pz);
      if (vx === lastX && vz === lastZ && i < steps) continue;
      const fromX = lastX, fromZ = lastZ;
      lastX = vx; lastZ = vz;
      const next = this.floorNear(px, pz, h, this.maxClimb, MAX_DROP);
      if (Number.isNaN(next)) return null;
      const delta = next - h;
      // Coarse grids take single steps as they come, but a vault or a two-block drop under a
      // lintel pins the body. A node's height is the mean of its columns, so the line may leave
      // from a lower floor than `ah`: its first column is judged by the floor really there.
      if (this.cell >= 4) {
        let from = h;
        if (fromX === Math.floor(ax) && fromZ === Math.floor(az)) {
          const real = this.floorNear(ax, az, ah, 0, 1);
          if (!Number.isNaN(real)) from = real;
        }
        if (next - from > 1) {
          for (let y = from + 2; y <= next + 1; y++) if (!passable(getBlock(fromX, y, fromZ))) return null;
        } else if (from - next > 1) {
          for (let y = next + 2; y <= from + 1; y++) if (!passable(getBlock(vx, y, vz))) return null;
        }
      }
      // Fine grids: a hop needs jump headroom over both columns, a drop the old
      // head height over the landing, or a canopy or awning pins the body.
      if (this.cell < 4 && delta) {
        const top = delta > 0 ? h + 3 : h + 1;
        for (let y = h + 2; delta > 0 && y <= top; y++) if (!passable(getBlock(fromX, y, fromZ))) return null;
        for (let y = next + 2; y <= top; y++) if (!passable(getBlock(vx, y, vz))) return null;
      }
      if (delta > rise) rise = delta;
      if (-delta > drop) drop = -delta;
      h = next;
      if (FLUID_BLOCKS.has(getBlock(vx, h, vz))) water++;
      // Shoulder clearance at chest height on both sides of the line.
      for (const side of [-0.32, 0.32]) {
        const sx = Math.floor(px + nx * side), sz = Math.floor(pz + nz * side);
        if (sx === vx && sz === vz) continue;
        if (!passable(getBlock(sx, h + 1, sz)) && !FLUID_BLOCKS.has(getBlock(sx, h + 1, sz))) return null;
        // Fine grids: a vault needs the whole body clear where it lands, so a
        // shelf item beside the landing (a stall counter) blocks it.
        if (this.cell < 4 && delta > 1 && !passable(getBlock(sx, h, sz))) return null;
      }
    }
    return { h, rise, drop, water };
  }

  cellCenter(c) {
    const half = this.cell / 2;
    return [(c % this.gw) * this.cell + half, ((c / this.gw) | 0) * this.cell + half];
  }

  /**
   * (Re)compute the edges of one cell's layers, both directions of every link. Each pair of cells is walked once,
   * from its lower index: in the full build, and where the other cell is one of `others`, by that cell's own turn.
   */
  computeEdgesFrom(c, initial, others = null) {
    const cx = c % this.gw, cz = (c / this.gw) | 0;
    for (let d = 0; d < 8; d++) {
      const nx = cx + DIRS[d][0], nz = cz + DIRS[d][1];
      if (nx < 0 || nz < 0 || nx >= this.gw || nz >= this.gd) {
        for (let l = 0; l < 2; l++) this.edges[c * 2 + l] &= ~(3 << (d * 2));
        continue;
      }
      const n = nz * this.gw + nx;
      if (n > c) this.linkCells(c, cx, cz, n, nx, nz, d);
      else if (!initial && !others?.has(n)) this.linkCells(n, nx, nz, c, cx, cz, OPPOSITE[d]);
    }
  }

  /** The links between cell c and its neighbour n in direction d. */
  linkCells(c, cx, cz, n, nx, nz, d) {
    const edges = this.edges, flags = this.flags, out = d * 2, back = OPPOSITE[d] * 2, half = this.cell / 2;
    for (let l = 0; l < 2; l++) { edges[c * 2 + l] &= ~(3 << out); edges[n * 2 + l] &= ~(3 << back); }
    if (d >= 4 && !this.diagonalOpen(cx, cz, nx, nz)) return;
    const ax = cx * this.cell + half, az = cz * this.cell + half, bx = nx * this.cell + half, bz = nz * this.cell + half;
    for (let la = 0; la < 2; la++) {
      const a = c * 2 + la;
      if (!flags[a]) continue;
      for (let lb = 0; lb < 2; lb++) {
        const b = n * 2 + lb;
        if (!flags[b]) continue;
        const ha = this.height[a], hb = this.height[b];
        if (Math.abs(hb - ha) > MAX_DROP) continue;
        const walk = this.walkLine(ax, az, ha, bx, bz);
        if (!walk || Math.abs(walk.h - hb) > 1) continue;
        // Forward: rises within the climb limit, drops within MAX_DROP.
        if (walk.rise <= this.maxClimb && walk.drop <= MAX_DROP) edges[a] |= (1 << lb) << out;
        // Reverse traverses the same voxels with rise and drop swapped.
        if (walk.drop <= this.maxClimb && walk.rise <= MAX_DROP) edges[b] |= (1 << la) << back;
      }
    }
  }

  /** Diagonal moves must not cut a corner both of whose orthogonal cells are empty. */
  diagonalOpen(ax, az, bx, bz) {
    const c1 = az * this.gw + bx, c2 = bz * this.gw + ax;
    return (this.flags[c1 * 2] || this.flags[c1 * 2 + 1]) && (this.flags[c2 * 2] || this.flags[c2 * 2 + 1]);
  }

  /**
   * Labels below `first` are kept (applyChanges proved they stand): the scan
   * resumes after their last seed, exactly where a full pass would be then.
   */
  labelComponents(first = 0) {
    // Strongly connected components are overkill here: label by forward
    // reachability from the largest region, others get their own labels.
    // Edges only join in-bounds neighbours, so a neighbour is node base + offset.
    const component = this.component, flags = this.flags, edges = this.edges, tree = this.floodTree, off = this.edgeOffsets;
    const nodes = this.nodes, queue = (this.floodQueue ??= new Int32Array(nodes)), seeds = this.seeds;
    first = Math.max(0, Math.min(first, this.labels));
    let end = nodes;
    if (!first) component.fill(-1);
    else {
      // Reuse the discarded seed suffix to list candidates in scan order.
      // Each accepted seed overwrites only an already consumed entry.
      end = first;
      for (let i = seeds[first - 1] + 1; i < nodes; i++) {
        if (component[i] >= first) component[i] = -1;
        if (component[i] < 0 && flags[i]) seeds[end++] = i;
      }
    }
    let label = first;
    for (let i = first; i < end; i++) {
      const s = first ? seeds[i] : i;
      if (!flags[s] || component[s] >= 0) continue;
      let read = 0, write = 0;
      queue[write++] = s; component[s] = label; seeds[label] = s;
      while (read < write) {
        const node = queue[read++];
        const base = node & ~1;
        let children = 0;
        // Visit just the present edges, lowest bit first as in the layer scan.
        for (let mask = edges[node]; mask; mask &= mask - 1) {
          const next = base + off[31 - Math.clz32(mask & -mask)];
          if (component[next] < 0) { children |= mask & -mask; component[next] = label; queue[write++] = next; }
        }
        tree[node] = children;
      }
      this.sizes[label] = write;
      label++;
    }
    this.labels = label;
  }

  // --------------------------------------------------------------- queries --

  /**
   * A feet height on smooth ground (shared/world/ground-field.js) read as the
   * block face under it: the graph is built on whole cells, so a body or goal up
   * on the surface is the same spot as one on that face. Other heights pass.
   */
  faceY(x, z, y) {
    const field = this.world.groundField?.();
    // Nav points (a whole height + 0.02) are block faces already.
    if (!field || !Number.isFinite(y) || Math.abs(y - Math.round(y) - 0.02) < 1e-6) return y;
    const cx = Math.floor(x), cz = Math.floor(z), h = field.topY(cx, cz);
    // Up to a little over h + 2: a footprint reaches onto the higher side of a slope.
    if (h < 0 || y < h + 1 || y > h + 2.35 || isSolidBlock(this.world.getBlock(cx, h + 1, cz))) return y;
    return h + 1;
  }

  nodePoint(node) {
    const c = node >> 1, [x, z] = this.cellCenter(c);
    return { x, y: this.height[node] + 0.02, z };
  }

  /** The node for a world position: its cell's layer nearest in height, else a nearby cell. */
  nodeAt(point, radiusCells = 3) {
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.z)) return NODE_NONE;
    const y = Number.isFinite(point.y) ? this.faceY(point.x, point.z, point.y) : NaN;
    const cx = Math.floor(point.x / this.cell), cz = Math.floor(point.z / this.cell);
    let best = NODE_NONE, bestScore = Infinity;
    for (let r = 0; r <= radiusCells; r++) {
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const x = cx + dx, z = cz + dz;
        if (x < 0 || z < 0 || x >= this.gw || z >= this.gd) continue;
        const c = z * this.gw + x;
        const px = x * this.cell + this.cell / 2 - point.x;
        const pz = z * this.cell + this.cell / 2 - point.z;
        if (Math.abs(px) >= bestScore || Math.abs(pz) >= bestScore) continue;
        for (let l = 0; l < 2; l++) {
          const node = c * 2 + l;
          if (!this.flags[node]) continue;
          // Fine grids: a sliver (a one-voxel lane behind a stall counter) is no
          // snap target, so a body in it routes out over the open floor beside it.
          if (this.cell < 4 && this.sizes[this.component[node]] < SLIVER_NODES) continue;
          const dh = Number.isFinite(y) ? Math.abs(this.height[node] - y) : 0;
          if (Number.isFinite(y) && dh > 4 + r) continue;
          const score = Math.hypot(px, pz) + dh * 1.5 + (this.flags[node] & F_WATER ? 6 : 0);
          if (score < bestScore) { bestScore = score; best = node; }
        }
      }
      // Other cell centres are at least half a cell away. Both penalties
      // are nonnegative, so a closer match cannot lose to the next ring.
      if (best !== NODE_NONE && (r >= 1 || bestScore < this.cell / 2)) break;
    }
    return best;
  }

  /** Feet position on the navigable surface near a world point, or null. */
  snap(point, radiusCells = 4) {
    const node = this.nodeAt(point, radiusCells);
    return node === NODE_NONE ? null : this.nodePoint(node);
  }

  heapPush(node) {
    // Lazy deletion lets a node sit in the open list more than once: grow
    // instead of letting a typed-array write past the end vanish silently.
    if (this.heapSize >= this.heap.length) {
      const grown = new Int32Array(this.heap.length * 2);
      grown.set(this.heap);
      this.heap = grown;
    }
    const heap = this.heap, f = this.f;
    let i = this.heapSize++;
    heap[i] = node;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (f[heap[parent]] <= f[node]) break;
      heap[i] = heap[parent]; i = parent;
    }
    heap[i] = node;
  }
  heapPop() {
    const heap = this.heap, f = this.f;
    const top = heap[0], last = heap[--this.heapSize];
    let i = 0;
    const size = this.heapSize;
    while (true) {
      let child = i * 2 + 1;
      if (child >= size) break;
      if (child + 1 < size && f[heap[child + 1]] < f[heap[child]]) child++;
      if (f[heap[child]] >= f[last]) break;
      heap[i] = heap[child]; i = child;
    }
    heap[i] = last;
    return top;
  }

  edgeCost(from, to, diagonal) {
    let cost = this.cell * (diagonal ? SQRT2 : 1);
    if (this.flags[to] & F_WATER) cost *= WATER_COST;
    const rise = this.height[to] - this.height[from];
    if (rise > 0) cost += rise * CLIMB_COST * this.cell + (rise > this.maxStep ? VAULT_COST * this.cell : 0);
    return cost;
  }

  /**
   * A* between two nodes. Returns node ids from start to the goal, or to the
   * explored node nearest the goal (partial) when the goal is unreachable.
   */
  searchNodes(start, goal, maxExpanded = this.nodes) {
    const stampValue = ++this.search;
    if (stampValue >= 0xffffffff) { this.stamp.fill(0); this.closed.fill(0); this.search = 1; }
    const s = this.search;
    const gw = this.gw, cell = this.cell, gcx = (goal >> 1) % gw, gcz = ((goal >> 1) / gw) | 0;
    const heuristic = node => {
      const c = node >> 1;
      const dx = Math.abs(c % gw - gcx), dz = Math.abs(((c / gw) | 0) - gcz);
      return (Math.max(dx, dz) + (SQRT2 - 1) * Math.min(dx, dz)) * cell * 0.999;
    };
    this.heapSize = 0;
    this.g[start] = 0; this.f[start] = heuristic(start); this.parent[start] = -1; this.stamp[start] = s;
    this.heapPush(start);
    let best = start, bestH = this.f[start], expanded = 0;
    while (this.heapSize) {
      const node = this.heapPop();
      if (this.closed[node] === s) continue;
      this.closed[node] = s;
      if (node === goal) { best = goal; break; }
      const h = this.f[node] - this.g[node];
      if (h < bestH) { bestH = h; best = node; }
      if (++expanded > maxExpanded) break;
      const mask = this.edges[node];
      if (!mask) continue;
      const c = node >> 1, cx = c % this.gw, cz = (c / this.gw) | 0;
      for (let d = 0; d < 8; d++) {
        const bits = (mask >> (d * 2)) & 3;
        if (!bits) continue;
        const n = (cz + DIRS[d][1]) * this.gw + cx + DIRS[d][0];
        for (let l = 0; l < 2; l++) {
          if (!(bits & (1 << l))) continue;
          const next = n * 2 + l;
          if (this.closed[next] === s) continue;
          const g = this.g[node] + this.edgeCost(node, next, d >= 4);
          if (this.stamp[next] === s && g >= this.g[next]) continue;
          this.stamp[next] = s; this.g[next] = g; this.parent[next] = node;
          this.f[next] = g + heuristic(next);
          this.heapPush(next);
        }
      }
    }
    this.lastExpanded = expanded;
    const path = [];
    for (let node = best; node !== -1; node = this.parent[node]) {
      path.push(node);
      if (node === start) break;
    }
    path.reverse();
    return { nodes: path, reached: best === goal, cost: this.g[best] };
  }

  /**
   * Cheap proof that `goal` cannot be reached from `start`: flood the edges
   * backwards from the goal. A pocket (a roof, a sealed ledge) has a small
   * reverse set; when it is exhausted without meeting `start`, no route
   * exists. Returns false when the flood is cut off by its budget (unknown).
   */
  provablyUnreachable(start, goal, budget = REVERSE_PROBE_NODES) {
    if (++this.rsearch >= 0xffffffff) { this.rstamp.fill(0); this.rsearch = 1; }
    const s = this.rsearch, queue = this.rqueue;
    let read = 0, write = 0;
    queue[write++] = goal; this.rstamp[goal] = s;
    while (read < write) {
      const node = queue[read++];
      if (node === start) return false;
      const c = node >> 1, layer = node & 1, cx = c % this.gw, cz = (c / this.gw) | 0;
      for (let d = 0; d < 8; d++) {
        const x = cx + DIRS[d][0], z = cz + DIRS[d][1];
        if (x < 0 || z < 0 || x >= this.gw || z >= this.gd) continue;
        const n = z * this.gw + x, back = OPPOSITE[d] * 2;
        for (let l = 0; l < 2; l++) {
          const prev = n * 2 + l;
          if (this.rstamp[prev] === s || !(((this.edges[prev] >> back) & 3) & (1 << layer))) continue;
          if (write >= budget) return false;
          this.rstamp[prev] = s; queue[write++] = prev;
        }
      }
    }
    return true;
  }

  /**
   * The node a route starts from: nodeAt's pick when the body can walk (or
   * swim) to it in a straight line, else the best-scored nearby node it can.
   * A swimmer beside a quay or under a deck would otherwise start from the
   * bank or crater floor behind the wall and press into that wall forever.
   */
  startNode(from) {
    const picked = this.nodeAt(from);
    if (picked === NODE_NONE || !Number.isFinite(from.y) || this.segmentWalkable(from, this.nodePoint(picked))) return picked;
    const getBlock = this.world.getBlock;
    const wet = FLUID_BLOCKS.has(getBlock(Math.floor(from.x), Math.floor(from.y + 0.55), Math.floor(from.z)));
    const cx = Math.floor(from.x / this.cell), cz = Math.floor(from.z / this.cell);
    const candidates = [];
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
      const x = cx + dx, z = cz + dz;
      if (x < 0 || z < 0 || x >= this.gw || z >= this.gd) continue;
      for (let l = 0; l < 2; l++) {
        const node = (z * this.gw + x) * 2 + l;
        if (!this.flags[node] || node === picked) continue;
        const dh = Math.abs(this.height[node] - this.faceY(from.x, from.z, from.y));
        if (dh > 4) continue;
        const [px, pz] = this.cellCenter(node >> 1);
        const water = !!(this.flags[node] & F_WATER);
        candidates.push({ node, score: Math.hypot(px - from.x, pz - from.z) + dh * 1.5 + (water !== wet ? 6 : 0) });
      }
    }
    candidates.sort((a, b) => a.score - b.score);
    for (let i = 0; i < Math.min(8, candidates.length); i++) {
      if (this.segmentWalkable(from, this.nodePoint(candidates[i].node))) return candidates[i].node;
    }
    return picked;
  }

  /** World-space route from `from` to `to` (feet points), possibly partial. */
  route(from, to) {
    const start = this.startNode(from), goal = this.nodeAt(to);
    if (start === NODE_NONE || goal === NODE_NONE) return { points: [], reached: false, length: Infinity };
    // A goal outside the start's component is usually a pocket: prove it
    // cheaply and walk a budgeted partial route toward it instead of
    // exhausting the whole component (~6 ms on Frontier).
    const pocket = this.component[start] !== this.component[goal] && this.provablyUnreachable(start, goal);
    const result = this.searchNodes(start, goal, pocket ? PARTIAL_SEARCH_NODES : this.nodes);
    const points = result.nodes.map(node => this.nodePoint(node));
    if (result.reached) {
      const last = points.at(-1);
      // Finish on the exact requested point when it is a short straight walk away.
      if (!last || Math.hypot(last.x - to.x, last.z - to.z) < this.cell * 1.5) points.push({ x: to.x, y: Number.isFinite(to.y) ? to.y : last?.y ?? 0, z: to.z });
    }
    let length = 0, prev = from;
    for (const point of points) { length += Math.hypot(point.x - prev.x, point.z - prev.z); prev = point; }
    return { points, reached: result.reached, length };
  }

  /** Grid cells a polyline crosses (sampled every half cell), for change checks. */
  routeCells(from, points) {
    const cells = new Set(), step = this.cell * 0.5;
    let prev = from;
    const add = (x, z) => {
      const cx = Math.floor(x / this.cell), cz = Math.floor(z / this.cell);
      if (cx >= 0 && cz >= 0 && cx < this.gw && cz < this.gd) cells.add(cz * this.gw + cx);
    };
    add(from.x, from.z);
    for (const point of points) {
      const n = Math.max(1, Math.ceil(Math.hypot(point.x - prev.x, point.z - prev.z) / step));
      for (let i = 1; i <= n; i++) add(prev.x + (point.x - prev.x) * i / n, prev.z + (point.z - prev.z) * i / n);
      prev = point;
    }
    return cells;
  }

  /**
   * Whether every graph change since a route was planned left its cells
   * alone. Changes are logged with their 3 x 3 ring, so a crater beside the
   * line counts. A gap in the log (a full rebuild) means unknown: replan.
   */
  routeIntact(route) {
    if (!route.cells) return false;
    let revision = this.revision;
    for (let i = this.changes.length - 1; revision > route.revision; i--, revision--) {
      const change = this.changes[i];
      if (change?.revision !== revision) return false;
      for (const cell of change.cells) if (route.cells.has(cell)) return false;
    }
    return revision === route.revision;
  }

  /** Whether a body can walk a straight line between two feet positions. */
  segmentWalkable(from, to) {
    const h = Math.round(this.faceY(from.x, from.z, from.y) - 0.02);
    const start = this.floorNear(from.x, from.z, h, 1, 2);
    if (Number.isNaN(start)) return false;
    const walk = this.walkLine(from.x, from.z, start, to.x, to.z);
    if (!walk || walk.rise > this.maxClimb || walk.drop > MAX_DROP) return false;
    // A dry walker never shortcuts through water: swims are only taken where
    // the graph routes them (expensive water nodes), not by a straight line.
    if (walk.water > 0 && !FLUID_BLOCKS.has(this.world.getBlock(Math.floor(from.x), start, Math.floor(from.z)))) return false;
    return !Number.isFinite(to.y) || Math.abs(walk.h - Math.round(this.faceY(to.x, to.z, to.y) - 0.02)) <= 1;
  }

  /** Next steering point for a follower, refreshing the cached route as needed. */
  waypoint(from, to, brain, now) {
    if (!to) return to;
    let route = brain.surfaceRoute;
    // Terrain changes elsewhere on the map keep a route; only one whose cells
    // changed replans (shelling would otherwise replan every bot at once).
    // The change may have opened the way to a goal no route reached, but that
    // search exhausts its whole budget: try again now and then, not per crater.
    if (route && route.revision !== this.revision && this.routeIntact(route)) {
      route.revision = this.revision;
      if (!route.reached) route.until = Math.min(route.until, route.retryAt);
    }
    // A partial route toward an unreachable target only replans when the
    // target moved well away (a strafing enemy on a roof).
    const slack = route?.reached === false ? UNREACHED_TARGET_SLACK : 3;
    const stale = !route || now >= route.until || route.revision !== this.revision
      || Math.hypot(to.x - route.target.x, to.z - route.target.z) > slack
      || Math.hypot(from.x - route.last.x, from.z - route.last.z) > 10;
    if (stale) {
      // Short open lines need no search at all.
      if (Math.hypot(to.x - from.x, to.z - from.z) <= LOOKAHEAD && this.segmentWalkable(from, to)) {
        brain.surfaceRoute = { target: { x: to.x, y: to.y, z: to.z }, points: [{ x: to.x, y: to.y, z: to.z }],
          until: now + 1500, last: { x: from.x, z: from.z }, revision: this.revision, reached: true,
          cells: this.routeCells(from, [to]) };
        return brain.surfaceRoute.points[0];
      }
      if (this.budgetAt !== now) { this.budgetAt = now; this.budgetUsed = 0; }
      if (this.budgetUsed >= SEARCH_BUDGET_NODES) {
        // Over this tick's search budget: keep walking the old route, or hold
        // still for a tick when there is none here yet (none, or the body
        // respawned or teleported away from it).
        if (!route || Math.hypot(from.x - route.last.x, from.z - route.last.z) > 10) return { x: from.x, y: from.y, z: from.z };
        route.last = { x: from.x, z: from.z };
        return this.followRoute(from, route);
      }
      this.lastExpanded = 0;
      const planned = this.route(from, to);
      this.budgetUsed += Math.max(1, this.lastExpanded);
      route = brain.surfaceRoute = { target: { x: to.x, y: to.y, z: to.z }, points: planned.points,
        until: now + ROUTE_TTL_MS + ((brain.index ?? 0) % 8) * 125, retryAt: now + PARTIAL_RETRY_MS + ((brain.index ?? 0) % 8) * 125,
        last: { x: from.x, z: from.z }, revision: this.revision, reached: planned.reached, cells: this.routeCells(from, planned.points) };
    }
    route.last = { x: from.x, z: from.z };
    return this.followRoute(from, route);
  }

  /** Steering point along a cached route: drop passed nodes, look ahead along clear straight walks. */
  followRoute(from, route) {
    const points = route.points;
    if (!points.length) return { x: from.x, y: from.y, z: from.z };
    // Drop nodes already passed, then look ahead along clear straight walks.
    // Fine grids walk on to a near node first when the next one lies round a
    // corner from here.
    while (points.length > 1) {
      const near = Math.hypot(points[0].x - from.x, points[0].z - from.z);
      if (near >= this.cell * 0.6 || (this.cell < 4 && near >= 0.45 && !this.segmentWalkable(from, points[1]))) break;
      points.shift();
    }
    // Farthest first: in open country the first check succeeds.
    let last = 0;
    while (last + 1 < points.length && last < 7
      && Math.hypot(points[last + 1].x - from.x, points[last + 1].z - from.z) <= LOOKAHEAD) last++;
    for (let i = last; i > 0; i--) {
      if (this.segmentWalkable(from, points[i])) { points.splice(0, i); break; }
    }
    return points[0];
  }

  /** A random reachable navigable point in the follower's region. */
  randomSpot(from, rng, maxTries = 24) {
    const start = this.nodeAt(from);
    const label = start === NODE_NONE ? -1 : this.component[start];
    for (let i = 0; i < maxTries; i++) {
      const node = Math.floor(rng() * this.nodes);
      if (!(this.flags[node] & F_WALK)) continue;
      if (label >= 0 && this.component[node] !== label) continue;
      return this.nodePoint(node);
    }
    return null;
  }

  /**
   * Union with an optional previous flood on this graph revision. Every
   * successor of a visited node was already visited, even on one-way links.
   */
  reachableFrom(point, seen = null) {
    const start = this.nodeAt(point);
    seen ??= new Uint8Array(this.nodes);
    if (start === NODE_NONE || seen[start]) return seen;
    const edges = this.edges, off = this.edgeOffsets;
    const queue = (this.floodQueue ??= new Int32Array(this.nodes));
    let read = 0, write = 0;
    queue[write++] = start; seen[start] = 1;
    while (read < write) {
      const node = queue[read++];
      const base = node & ~1;
      for (let mask = edges[node]; mask; mask &= mask - 1) {
        const next = base + off[31 - Math.clz32(mask & -mask)];
        if (!seen[next]) { seen[next] = 1; queue[write++] = next; }
      }
    }
    return seen;
  }

  // -------------------------------------------------------------- refresh --

  /**
   * Apply block changes (voxel indices from the engine's changed-block log).
   * Recomputes the touched cells, then all edges around them, then relabels
   * the components from the lowest label the change can move (none for most
   * craters): the labels come out exactly as a full relabel would give them.
   */
  applyChanges(columns) {
    this.queueChanges(columns);
    return this.applyQueued();
  }

  /** Note changed columns for applyQueued(); returns how many cells wait. */
  queueChanges(columns) {
    for (const key of columns) {
      const x = key % this.sx, z = (key / this.sx) | 0;
      this.queued.add(Math.floor(z / this.cell) * this.gw + Math.floor(x / this.cell));
    }
    return this.queued.size;
  }

  /** Bring up to `limit` queued cells up to date, the oldest first. */
  applyQueued(limit = Infinity) {
    if (!this.queued.size) return false;
    let cells = this.queued;
    if (cells.size <= limit) this.queued = new Set();
    else {
      cells = new Set();
      for (const c of this.queued) {
        if (cells.size >= limit) break;
        cells.add(c); this.queued.delete(c);
      }
    }
    const ring = this.around(cells);
    // computeEdgesFrom(c) rewrites c's links and its neighbours' links back
    // to it, so links can change one cell beyond the ring.
    const touched = this.around(ring), flags = this.flags, edges = this.edges, component = this.component;
    const before = [], gained = [];
    for (const c of touched) before.push(edges[c * 2], edges[c * 2 + 1]);
    let first = Infinity;
    for (const c of cells) {
      const a = flags[c * 2], b = flags[c * 2 + 1];
      this.computeCell(c, false);
      for (let l = 0; l < 2; l++) {
        const node = c * 2 + l;
        if (!(l ? b : a) === !flags[node]) continue;
        if (flags[node]) gained.push(node);
        else first = Math.min(first, component[node]);
      }
    }
    for (const c of ring) this.computeEdgesFrom(c, false, ring);
    for (const node of gained) first = Math.min(first, this.labelAbove(node));
    first = this.firstMovedLabel(touched, before, first);
    // A detour can preserve a region while breaking its original tree link.
    // Repair those links even on edits that keep all the current labels.
    if (this.labels) {
      if (!this.repairFirstRegion(touched, gained, first)) first = 0;
      else if (first === 0) first = 1;
    }
    if (first !== Infinity) this.labelComponents(first);
    this.revision++;
    this.changes.push({ revision: this.revision, cells: ring });
    if (this.changes.length > CHANGE_LOG) this.changes.shift();
    return true;
  }

  /**
   * Region zero usually spans most of the map. Every unbroken branch of
   * its original flood tree is still reachable from the seed. Disconnect
   * broken branches, then flood back in from their neighbours and all
   * changed link sources. The remaining labels are rebuilt in seed order.
   */
  repairFirstRegion(touched, gained, first) {
    const seed = this.seeds[0];
    if (!this.flags[seed] || gained.some(node => node < seed)) return false;
    const { component, floodTree: tree, edges, edgeOffsets: off } = this;
    const queue = (this.floodQueue ??= new Int32Array(this.nodes));
    let detached = 0;
    // Cut all lost links before walking any subtree, so nested cuts never
    // enqueue a child twice. Each non-root node has one incoming tree link.
    for (const c of touched) for (let l = 0; l < 2; l++) {
      const node = c * 2 + l;
      if (component[node] !== 0) continue;
      for (let mask = tree[node] & ~edges[node]; mask; mask &= mask - 1) {
        queue[detached++] = c * 2 + off[31 - Math.clz32(mask & -mask)];
      }
      tree[node] &= edges[node];
    }
    if (!detached && first !== 0) return true;
    if (detached) {
      for (let i = 0; i < detached; i++) {
        // A large cut is cheaper to flood from scratch than to collect
        // every detached cell and its eight neighbours.
        if (detached * 9 >= this.sizes[0]) return false;
        const node = queue[i];
        for (let mask = tree[node]; mask; mask &= mask - 1) {
          queue[detached++] = (node & ~1) + off[31 - Math.clz32(mask & -mask)];
        }
      }
      const cells = new Set();
      for (let i = 0; i < detached; i++) {
        const node = queue[i];
        component[node] = -1;
        cells.add(node >> 1);
        tree[node] = 0;
      }
      for (const c of this.around(cells)) touched.add(c);
    }
    let count = 0;
    for (const c of touched) for (let l = 0; l < 2; l++) {
      const node = c * 2 + l;
      if (component[node] === 0) queue[count++] = node;
    }
    let write = count;
    for (let i = 0; i < write; i++) {
      const node = queue[i];
      for (let mask = edges[node]; mask; mask &= mask - 1) {
        const next = (node & ~1) + off[31 - Math.clz32(mask & -mask)];
        if (component[next] === 0) continue;
        component[next] = 0;
        tree[node] |= mask & -mask;
        tree[next] = 0;
        queue[write++] = next;
      }
    }
    this.sizes[0] += write - count - detached;
    return true;
  }

  /** The cells and their eight neighbours, in insertion order. */
  around(cells) {
    const out = new Set();
    for (const c of cells) {
      const cx = c % this.gw, cz = (c / this.gw) | 0;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const x = cx + dx, z = cz + dz;
        if (x >= 0 && z >= 0 && x < this.gw && z < this.gd) out.add(z * this.gw + x);
      }
    }
    return out;
  }

  /** The first label whose seed comes after `node` (a new layer may seed a label there). */
  labelAbove(node) {
    let lo = 0, hi = this.labels;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (this.seeds[mid] < node) lo = mid + 1; else hi = mid; }
    return lo;
  }

  /**
   * The lowest label below `bound` whose region the link changes of
   * `touched` (from `before`) can move, else `bound`. Labels are forward
   * floods in seed order, so a region stands when its own nodes gained no
   * link into a later region (or a new layer) and every link it lost inside
   * itself has a detour within the region; by induction from label 0 every
   * region and seed below the returned label then stands.
   */
  firstMovedLabel(touched, before, bound) {
    const edges = this.edges, component = this.component, off = this.dirOffsets;
    let i = 0;
    for (const c of touched) for (let l = 0; l < 2; l++) {
      const node = c * 2 + l, was = before[i++], now = edges[node], label = component[node];
      // A new layer (label -1) is placed by labelAbove and the regions linking into it.
      if (was === now || label < 0 || label >= bound) continue;
      const base = c * 2;
      for (let d = 0, diff = was ^ now; diff; d++, diff >>= 2) {
        const bits = diff & 3;
        if (!bits) continue;
        for (let lb = 0; lb < 2; lb++) {
          if (!(bits & (1 << lb))) continue;
          const next = base + off[d] + lb;
          const moved = (now >> (d * 2)) & (1 << lb)
            ? component[next] > label || component[next] < 0
            : component[next] === label && !this.detour(node, next, label);
          if (moved) { bound = label; break; }
        }
        if (bound === label) break;
      }
    }
    return bound;
  }

  /** Whether `goal` is reachable forward from `start` through nodes labelled `label` (budgeted). */
  detour(start, goal, label, budget = DETOUR_PROBE_NODES) {
    if (++this.rsearch >= 0xffffffff) { this.rstamp.fill(0); this.rsearch = 1; }
    const s = this.rsearch, queue = this.rqueue, stamp = this.rstamp;
    const edges = this.edges, component = this.component, off = this.dirOffsets;
    let read = 0, write = 0;
    queue[write++] = start; stamp[start] = s;
    while (read < write) {
      const node = queue[read++];
      let mask = edges[node];
      const base = node & ~1;
      for (let d = 0; mask; d++, mask >>= 2) {
        const bits = mask & 3;
        if (!bits) continue;
        for (let lb = 0; lb < 2; lb++) {
          if (!(bits & (1 << lb))) continue;
          const next = base + off[d] + lb;
          if (next === goal) return true;
          if (stamp[next] === s || component[next] !== label) continue;
          if (write >= budget) return false;
          stamp[next] = s; queue[write++] = next;
        }
      }
    }
    return false;
  }
}

/**
 * Collect changed voxel columns since the last poll from the engine's
 * insertion-ordered changed-block set. Returns column keys (x + z * sx), or
 * null when the log cannot say which voxels changed and consumers must
 * rebuild: the log restarted (world restore), or a voxel already in the set
 * changed again (a Set does not re-append it). The engine bumps blockRevision
 * once per logged change, so every change the set did not grow by is one the
 * cursor cannot locate.
 */
export class TerrainWatch {
  constructor(game) { this.game = game; this.cursor = game.changedBlocks?.size ?? 0; this.revision = game.blockRevision ?? 0; }
  poll() {
    const game = this.game, set = game.changedBlocks;
    const revision = game.blockRevision ?? 0;
    if (!set || revision === this.revision) return EMPTY;
    const changes = revision - this.revision, grown = set.size - this.cursor;
    const since = this.revision;
    this.revision = revision;
    const { sx, sz } = worldDimensions(game.world);
    if (grown < changes) {
      this.cursor = set.size;
      return journalColumns(game.blockJournal, since, changes, sx * sz);
    }
    const out = new Set();
    // Seek straight to the first new edit. Plain Sets in standalone worlds
    // have only an iterator, so skip the previously seen prefix there.
    const tail = set.valuesFrom?.(this.cursor);
    let skip = tail ? 0 : this.cursor;
    for (const index of tail ?? set) {
      if (skip-- > 0) continue;
      out.add(index % (sx * sz));
    }
    this.cursor = set.size;
    return out;
  }
}
const EMPTY = new Set();

/** Columns of the journaled deltas after `since`, or null unless every one of `changes` is logged. */
function journalColumns(journal, since, changes, layer) {
  if (!Array.isArray(journal) || !journal.length || journal[0] > since + 1) return null;
  const out = new Set();
  let found = 0;
  for (let i = journal.length - 2; i >= 0 && journal[i] > since; i -= 2) { out.add(journal[i + 1] % layer); found++; }
  return found === changes ? out : null;
}
