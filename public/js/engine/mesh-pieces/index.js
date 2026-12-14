// Procedural mesh pieces: public entry (plan: _meta/bldg-study/plan.md, package B1).
//
// What 1 m cells and 0.25 m shaped cells cannot draw: pitched roofs with tile courses and eaves, a spire, a round
// well, lattice steel, a rope, a conveyor gallery, an arch. A piece is real triangles generated once per world
// from the finished voxels (roofs, ring stacks) or from a parts list (lattices, authored bodies).
//
// Ownership (plan D4): every triangle belongs to ONE covered cell. The chunk mesher (chunks.js) draws the piece
// instead of the cell's own faces while the cell is as it was generated (same block id, same shape, no damage);
// a destroyed, changed or wounded cell shows its voxel body again, so a piece can never outlive the cells under
// it. Render only: collision, server, payload and tick are untouched.
//
// Layout:
//   index.js      this file: the store (MeshPieces), the Builder, buildMeshPieces / buildMeshPiecesAsync
//   geometry.js   Mesh, beam, beamCells, tubeCells, lathe, ringX, vector helpers
//   roofs.js      R1  roof rule (shaped stair roofs -> tiled planes)
//   revolve.js    R2  ring stacks and bodies of revolution (spire, well)
//   lattice.js    R3  thin members from a parts list (stub)
//   sites/<map>-<site>.js  one module per site: `export const ENABLED`, `export function addPieces(b, tier)`
//
// Site modules: `addPieces(b, tier)` may be a plain function or a generator function (`yield` between pieces gives the
// async builder a slice point; the sync builder drains it). `b` is the Builder: `b.cover(x, y, z, skip)`,
// `b.coverShaped(box, ids, keep)`, `b.flush(mesh, material, tone)`, `b.group` (statistics and deviation name of
// what is being drawn), `b.world`, `b.want(key)` (the `only` filter of the build call).
// `tier` is 'planes' (LOW / MEDIUM: planes without tile courses, hero pieces) or 'full' (HIGH / ULTRA).
//
// `skip` of a covered cell (what the piece draws instead of the cell's own faces, see chunks.js emitShapedCell):
//   { all: true }                      the whole cell body (plain cubes and cells entirely replaced)
//   { faces, inner, mats }             shaped cell: face bit masks (0 +x, 1 -x, 2 +y, 3 -y, 4 +z, 5 -z) of open
//                                      and inner faces, restricted to the listed materials
//
// World contract of the builders: `getBlock, shapeAt, shapesIn(cx, cz, visit), dimensions`.
//
// Pure data: no three.js, so node tools can generate and measure it.

import { AIR } from '../../../../shared/world/blocks.js';
import { Mesh, beamCells, tubeCells, hash, drain } from './geometry.js';
import * as frontierVillage from './sites/frontier-village.js';
import * as frontierFarm from './sites/frontier-farm.js';
import * as frontierBridge from './sites/frontier-bridge.js';
import * as frontierBunkers from './sites/frontier-bunkers.js';
import * as frontierWorks from './sites/frontier-works.js';
import * as frontierPlaces from './sites/frontier-places.js';
import * as frontierHq from './sites/frontier-hq.js';
import * as redrockOasis from './sites/redrock-oasis.js';
import * as redrockMine from './sites/redrock-mine.js';
import * as redrockDam from './sites/redrock-dam.js';
import * as redrockRadar from './sites/redrock-radar.js';
import * as redrockRailhead from './sites/redrock-railhead.js';
import * as redrockPlaces from './sites/redrock-places.js';
import * as redrockHq from './sites/redrock-hq.js';
import * as fjordShipyard from './sites/fjord-shipyard.js';
import * as fjordVillage from './sites/fjord-village.js';
import * as fjordViaduct from './sites/fjord-viaduct.js';
import * as fjordCitadel from './sites/fjord-citadel.js';
import * as fjordHydro from './sites/fjord-hydro.js';
import * as fjordObservatory from './sites/fjord-observatory.js';
import * as fjordFoundry from './sites/fjord-foundry.js';
import * as fjordLocations from './sites/fjord-locations.js';
import * as fjordAirfields from './sites/fjord-airfields.js';

/** Floats per vertex of a stored piece: position 3, normal 3, uv 2, material, tone. */
export const STRIDE = 10;

/** The site modules of each map, in build order (a module's `ENABLED = false` switches only its own part off). */
export const SITE_MODULES = Object.freeze({
  frontier: Object.freeze([
    ['frontier-village', frontierVillage], ['frontier-farm', frontierFarm], ['frontier-bridge', frontierBridge],
    ['frontier-bunkers', frontierBunkers], ['frontier-works', frontierWorks], ['frontier-places', frontierPlaces],
    ['frontier-hq', frontierHq],
  ]),
  redrock: Object.freeze([
    ['redrock-oasis', redrockOasis], ['redrock-mine', redrockMine], ['redrock-dam', redrockDam],
    ['redrock-radar', redrockRadar], ['redrock-railhead', redrockRailhead], ['redrock-places', redrockPlaces],
    ['redrock-hq', redrockHq],
  ]),
  fjord: Object.freeze([
    ['fjord-shipyard', fjordShipyard], ['fjord-village', fjordVillage], ['fjord-viaduct', fjordViaduct],
    ['fjord-citadel', fjordCitadel], ['fjord-hydro', fjordHydro], ['fjord-observatory', fjordObservatory],
    ['fjord-foundry', fjordFoundry], ['fjord-locations', fjordLocations], ['fjord-airfields', fjordAirfields],
  ]),
});

/** Wound options (chunks.js): a wounded cell drops only its own piece ('cell'), or also the covered cells around it ('halo'). */
export const WOUND_MODES = Object.freeze(['cell', 'halo']);

/** The six face neighbours of a cell, in the face order of chunks.js (0 +x, 1 -x, 2 +y, 3 -y, 4 +z, 5 -z). */
export const NEIGHBOURS = Object.freeze([[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]);

// ---------------------------------------------------------------- store

/** The mesh pieces of one map: covered cells, their triangles, and what the mesher asks. */
export class MeshPieces {
  /**
   * @param dimensions world { sx, sy, sz }
   * @param {{ wound?: 'cell' | 'halo' }} options wound: what a wounded covered cell does to its neighbours
   *        (chunks.js asks `intactAround` only in 'halo' mode; 'cell' is the default)
   */
  constructor(dimensions, { wound = 'cell' } = {}) {
    this.sx = dimensions.sx; this.sz = dimensions.sz;
    this.wound = WOUND_MODES.includes(wound) ? wound : 'cell';
    this.cells = new Map();
    this.chunks = new Set();
    this.tileScratch = new Map();
    this.stats = { cells: 0, emptyCells: 0, verts: 0, tris: 0, bytes: 0, ms: 0, orphans: 0, groups: {} };
  }
  key(x, y, z) { return x + this.sx * (z + this.sz * y); }
  chunkHas(cx, cz) { return this.chunks.has(cx + 65536 * cz); }
  pieceAt(x, y, z) {
    // Outside the world there is nothing (and key() would alias the neighbouring row).
    if (x < 0 || z < 0 || y < 0 || x >= this.sx || z >= this.sz) return undefined;
    return this.cells.get(this.key(x, y, z));
  }
  /** Register a covered cell. skip: { all } | { faces, inner, mats } (see chunks.js emitShapedCell). */
  cover(x, y, z, id, shape, skip) {
    const k = this.key(x, y, z);
    let cell = this.cells.get(k);
    if (!cell) {
      cell = { x, y, z, id, shape, skip, vb: [], ib: [], v: null, i: null, count: 0, group: '' };
      this.cells.set(k, cell);
      this.chunks.add((x >> 4) + 65536 * (z >> 4));
    }
    return cell;
  }
  /** Whether the cell is as it was when the piece was generated. */
  intact(piece, shape, damaged) {
    if (damaged) return false;
    if (piece.shape === null) return shape === null;
    return !!shape && (shape === piece.shape || (shape.code !== undefined && shape.code === piece.shape.code));
  }
  /**
   * 'halo' wound mode: whether every covered face neighbour of the piece's cell is intact too.
   * `stateAt(x, y, z)` returns { id, shape, damaged } of the cell as drawn now (chunks.js knows them a cell
   * beyond the chunk). A neighbour that carries no piece never counts.
   */
  intactAround(piece, stateAt) {
    for (const [dx, dy, dz] of NEIGHBOURS) {
      const x = piece.x + dx, y = piece.y + dy, z = piece.z + dz;
      const next = this.pieceAt(x, y, z);
      if (!next) continue;
      const now = stateAt(x, y, z);
      if (now.id !== next.id || !this.intact(next, now.shape, now.damaged)) return false;
    }
    return true;
  }
  /** Draw a piece into a terrain bucket (the vertex format of chunks.js). */
  emit(bucket, piece, resolveTile, macroTone, amplitude) {
    const n = piece.count;
    if (!n) return;
    const v = piece.v, cache = this.tileScratch;
    cache.clear();
    const base = bucket.verts;
    for (let i = 0; i < n; i++) {
      const o = i * STRIDE;
      const px = v[o], py = v[o + 1], pz = v[o + 2], nx = v[o + 3], ny = v[o + 4], nz = v[o + 5];
      const mat = v[o + 8];
      const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
      const f = ay >= ax && ay >= az ? (ny > 0 ? 2 : 3) : ax >= az ? (nx > 0 ? 0 : 1) : (nz > 0 ? 4 : 5);
      const ck = mat * 8 + f;
      let tile = cache.get(ck);
      if (tile === undefined) { tile = resolveTile(mat, f, piece.x, piece.y, piece.z); cache.set(ck, tile); }
      const up = Math.max(0, ny), down = Math.max(0, -ny);
      const side = 0.76 + 0.08 * (az / (ax + az + 1e-6));
      const shade = side * (1 - up - down) + up + down * 0.58;
      const k = v[o + 9] * shade * (1 + macroTone(px, py, pz) * amplitude);
      bucket.pos.push(px, py, pz);
      bucket.nrm.push(nx, ny, nz);
      bucket.col.push(k, k, k);
      bucket.uv.push(v[o + 6], v[o + 7]);
      bucket.layer.push(tile);
      bucket.aux.push(0, 0, 0, 0);
    }
    const idx = piece.i;
    for (let j = 0; j < idx.length; j++) bucket.index.push(base + idx[j]);
    bucket.verts += n;
  }
}

// ---------------------------------------------------------------- builder

/** What a site module draws with (see the header): cover, coverShaped, flush, group, world, want. */
export class Builder {
  constructor(world, store, { only = null } = {}) {
    this.world = world; this.store = store; this.group = ''; this.perGroup = store.stats.groups;
    this.only = only;
  }
  /** Whether the piece `key` is wanted (`only` null: all). */
  want(key) { return !this.only || this.only.includes(key); }
  solid(x, y, z) { return this.world.getBlock(x, y, z) !== AIR; }
  /** Cover a solid cell (it keeps its id and shape for the intact test). Returns the piece or null. */
  cover(x, y, z, skip) {
    const id = this.world.getBlock(x, y, z);
    if (id === AIR) return null;
    const cell = this.store.cover(x, y, z, id, this.world.shapeAt(x, y, z) ?? null, skip);
    cell.group ||= this.group;
    return cell;
  }
  /** Cover every shaped cell of the given block ids in a box (optionally filtered); returns how many. */
  coverShaped(box, ids, keep = null) {
    let n = 0;
    const visit = (x, y, z) => {
      if (x < box.x0 || x > box.x1 || z < box.z0 || z > box.z1 || y < box.y0 || y > box.y1) return;
      if (!ids.has(this.world.getBlock(x, y, z)) || (keep && !keep(x, y, z))) return;
      if (this.cover(x, y, z, { all: true })) n++;
    };
    for (let cz = box.z0 >> 4; cz <= box.z1 >> 4; cz++) for (let cx = box.x0 >> 4; cx <= box.x1 >> 4; cx++) this.world.shapesIn(cx, cz, visit);
    return n;
  }
  /** The covered cell a point belongs to: its own, else the nearest one within 0.75 m. */
  owner(p) {
    const x = Math.floor(p[0]), y = Math.floor(p[1]), z = Math.floor(p[2]);
    const own = this.store.pieceAt(x, y, z);
    if (own) return own;
    let best = null, bd = 0.75;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const c = this.store.pieceAt(x + dx, y + dy, z + dz);
          if (!c) continue;
          const ex = Math.max(c.x - p[0], 0, p[0] - c.x - 1), ey = Math.max(c.y - p[1], 0, p[1] - c.y - 1);
          const ez = Math.max(c.z - p[2], 0, p[2] - c.z - 1);
          const d = Math.hypot(ex, ey, ez);
          if (d < bd) { bd = d; best = c; }
        }
      }
    }
    return best;
  }
  /** Hand a mesh to its owner cells, triangle by triangle (centroid decides). */
  flush(mesh, mat, tone = 1) {
    const local = new Map();
    for (let t = 0; t < mesh.i.length; t += 3) {
      const a = mesh.i[t], b = mesh.i[t + 1], c = mesh.i[t + 2];
      const at = (i) => [mesh.p[i * 3], mesh.p[i * 3 + 1], mesh.p[i * 3 + 2]];
      const pa = at(a), pb = at(b), pc = at(c);
      const cell = this.owner([(pa[0] + pb[0] + pc[0]) / 3, (pa[1] + pb[1] + pc[1]) / 3, (pa[2] + pb[2] + pc[2]) / 3]);
      if (!cell) { this.store.stats.orphans++; continue; }
      let map = local.get(cell);
      if (!map) local.set(cell, map = new Map());
      for (const i of [a, b, c]) {
        let j = map.get(i);
        if (j === undefined) {
          j = cell.vb.length / STRIDE;
          cell.vb.push(mesh.p[i * 3], mesh.p[i * 3 + 1], mesh.p[i * 3 + 2], mesh.n[i * 3], mesh.n[i * 3 + 1], mesh.n[i * 3 + 2],
            mesh.t[i * 2], mesh.t[i * 2 + 1], mat, tone);
          map.set(i, j);
        }
        cell.ib.push(j);
      }
      this.perGroup[cell.group || this.group] ??= { tris: 0, cells: new Set() };
      this.perGroup[cell.group || this.group].tris++;
      this.perGroup[cell.group || this.group].cells.add(cell);
    }
  }
  finish() {
    const s = this.store.stats;
    // A covered cell that got no triangle has nothing to replace its body: it stays a plain voxel.
    for (const [k, cell] of this.store.cells) if (!cell.vb.length) { this.store.cells.delete(k); s.emptyCells++; }
    if (s.emptyCells) {
      this.store.chunks.clear();
      for (const cell of this.store.cells.values()) this.store.chunks.add((cell.x >> 4) + 65536 * (cell.z >> 4));
    }
    for (const cell of this.store.cells.values()) {
      cell.v = new Float32Array(cell.vb); cell.count = cell.vb.length / STRIDE;
      cell.i = cell.count < 65536 ? new Uint16Array(cell.ib) : new Uint32Array(cell.ib);
      s.verts += cell.count; s.tris += cell.ib.length / 3;
      s.bytes += cell.v.byteLength + cell.i.byteLength;
      cell.vb = cell.ib = null;
    }
    s.cells = this.store.cells.size;
    for (const g of Object.values(s.groups)) { g.cellCount = g.cells.size; delete g.cells; }
  }
}

// ---------------------------------------------------------------- entry

/** The enabled site modules of a map that an `only` list does not exclude (a site id in `only` selects all of that site). */
function* siteRuns(b, mapId, tier, only) {
  for (const [id, mod] of SITE_MODULES[mapId] ?? []) {
    if (mod.ENABLED === false) continue;
    b.only = only && only.includes(id) ? null : only;
    b.site = id;
    const run = mod.addPieces(b, tier);
    if (run && typeof run.next === 'function') yield* run;
    yield id;
  }
  b.only = only;
}

/**
 * The world the builders read: the same four members, but `shapesIn` visits a column's cells in (y, z, x) order. The
 * callback order of a live world (server edits, generation) and of a decoded map template differ, and the rules
 * break ties by visit order, so without this the same map built from two sources gave different pieces.
 */
function orderedWorld(world) {
  const { getBlock, shapeAt, dimensions } = world;
  const shapesIn = (cx, cz, visit) => {
    const found = [];
    world.shapesIn(cx, cz, (x, y, z, shape) => { found.push([x, y, z, shape]); });
    found.sort((a, b) => a[1] - b[1] || a[2] - b[2] || a[0] - b[0]);
    for (const [x, y, z, shape] of found) visit(x, y, z, shape);
  };
  return { getBlock, shapeAt, shapesIn, dimensions };
}

function finishStore(b, store, t0) {
  b.finish();
  store.stats.ms = performance.now() - t0;
  return store;
}

/**
 * Build the mesh pieces of a map (synchronous: node tools and tests).
 * @param world { getBlock, shapeAt, shapesIn, dimensions }
 * @param {{ tier?: 'planes' | 'full', only?: string[] | null, wound?: 'cell' | 'halo' }} options
 *        `only`: piece keys (roof, spire, well, headframe, rope, conveyor, arch, ...) or site ids to build
 */
export function buildMeshPieces(world, mapId, { tier = 'full', only = null, wound = 'cell' } = {}) {
  const t0 = performance.now();
  const store = new MeshPieces(world.dimensions, { wound });
  const b = new Builder(orderedWorld(world), store, { only });
  drain(siteRuns(b, mapId, tier, only));
  return finishStore(b, store, t0);
}

/**
 * The same result built in slices of about `sliceMs`: `yieldControl()` is awaited between pieces, `isActive()`
 * returning false cancels (the promise resolves to null). One build per world; the store is not regenerated on
 * rematch or restore (the intact test brings pieces back).
 */
export async function buildMeshPiecesAsync(world, mapId, {
  tier = 'full', only = null, wound = 'cell', yieldControl = null, isActive = null, sliceMs = 16,
} = {}) {
  const t0 = performance.now();
  const store = new MeshPieces(world.dimensions, { wound });
  const b = new Builder(orderedWorld(world), store, { only });
  let slice = performance.now();
  for (const _ of siteRuns(b, mapId, tier, only)) {
    if (yieldControl && performance.now() - slice > sliceMs) {
      await yieldControl();
      if (isActive && isActive() === false) return null;
      slice = performance.now();
    }
  }
  return finishStore(b, store, t0);
}

export { Mesh, beamCells, tubeCells, hash };
