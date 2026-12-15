// Client presentation of structural collapses (docs/structural-physics.md):
// `creak` shakes the doomed blocks and trickles grit, `collapse` drops them
// as a rigid voxel chunk on the presented server clock, `collapseLand` bursts
// dust and debris with an impact sound and camera shake, `crumble` bursts the
// blocks that do not fall in place.
//
// Block deltas reach the world the moment their snapshot arrives, the events
// one presentation delay later. So that the blocks never vanish before their
// chunk is drawn (or show twice), everything that will move or break is held
// by proxy meshes from the moment its snapshot arrives: `receive(snapshot)`
// (before the snapshot's block deltas apply) hides those cells from the
// terrain mesher and covers them with sections built by the same mesher, and
// each section becomes visible in the frame its terrain chunk was rebuilt
// without them. The presented clock then hands cells from the proxies to the
// falling chunk (same frame), to a crumble burst, or back to the terrain
// (a creak whose blocks were saved), again swapping in the rebuild frame.
//
// Sections are world-aligned 8^3 blocks, so each lies in one 16 x 16 terrain
// column and the server's own chunk split (8^3 too) takes whole sections.
//
// Meshing is budgeted (`meshBudgetMs` per frame, receipt included): a creak
// section past the budget stays *pending*, its cells still drawn by the
// terrain (not hidden yet), and is meshed and hidden in a later frame; chunk
// meshes are built ahead of their fall the same way. Whatever the deltas of a
// snapshot remove from the store is meshed at once (cover proxies, pending
// sections a collapse claims), and a chunk still unmeshed at its start is
// built then, so every block stays drawn exactly once.
import * as THREE from '../vendor/three.module.js';
import { collapseMatrix, collapseOffset, landedCell, tipSpeed, STRUCTURE_EVENT_KINDS, STRUCTURE_RULES } from '../../../shared/structure.js';
import { blockSoundFor } from '../weapons/impacts.js';
import { collapseFootprint, collapsePatches, StructureSpray } from './structure-spray.js';
export { blockTintLinear } from './structure-spray.js';

const AIR = 0;

/** Per graphics tier: live chunk meshes, particle share, falling dust trails. */
export const STRUCTURE_FX_TIERS = Object.freeze({
  low: Object.freeze({ maxChunks: 6, particles: 0.35, trails: false }),
  medium: Object.freeze({ maxChunks: 12, particles: 0.65, trails: true }),
  high: Object.freeze({ maxChunks: 24, particles: 1, trails: true }),
  ultra: Object.freeze({ maxChunks: 32, particles: 1, trails: true }),
});

/** Presentation tuning (no gameplay meaning). */
export const STRUCTURE_FX = Object.freeze({
  /** A creak keeps its cells this long past `at + fall` for collapses released over later ticks. */
  releaseGraceMs: 200,
  /** A replay can receive the impact a tick after removing the mesh. */
  impactGraceMs: 300,
  /** A cover proxy whose cells never moved gives them back after this long. */
  coverTimeoutMs: 2500,
  /** Creak shake amplitude (m) ramping from the first to the second value over `fall`. */
  shake: Object.freeze([0.008, 0.03]),
  /** Grit particles per second from a creaking cluster: base + per sqrt(block). */
  gritRate: Object.freeze([16, 4.5]),
  /** Seconds between dust puffs left behind a falling chunk. */
  trailInterval: 0.07,
  /** Upper bounds per burst before the tier share. */
  landChips: 48, landDust: 72, crumbleChips: 64, crumbleDust: 24,
  /** Camera shake from a landing: range = base + perRoot * sqrt(n) metres, capped. */
  shakeRange: Object.freeze([10, 4, 70]),
  /** A chunk is dropped this long after its landing time whatever else happens. */
  staleMs: 3000,
  /** Proxy-section and chunk meshing per frame (ms, receipt included); the rest waits for later frames. */
  meshBudgetMs: 3,
});

const SECTION = 3; // log2 of the section edge (8 blocks)

/** The sound material of the most common listed block ('stone', 'wood', 'metal' or 'glass'). */
export function dominantMaterial(types) {
  const counts = { stone: 0, wood: 0, metal: 0, glass: 0 };
  for (let i = 0; i < types.length && i < 128; i++) counts[blockSoundFor(types[i])]++;
  let best = 'stone';
  for (const key of ['wood', 'metal', 'glass']) if (counts[key] > counts[best]) best = key;
  return best;
}

/** Deterministic 0..1 noise from an integer (shake phases, sampling). */
function hash01(n) {
  let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function disposeMeshes(meshes) {
  for (let i = 0; i < meshes.length; i++) {
    meshes[i].removeFromParent();
    meshes[i].geometry.dispose();
  }
  meshes.length = 0;
}

/**
 * @param {object} options
 * @param {THREE.Object3D} options.parent       scene node the proxies and chunks hang under
 * @param {object} options.mesher               terrain ChunkStore: meshCells (always) and, for
 *   masking, hideCells / showCells / cellsRebuiltSince / serial / hidden
 * @param {(x,y,z)=>number} options.getBlock     the block store the deltas write to
 * @param {{sx,sy,sz}} options.dimensions
 * @param {object|null} options.fx               ParticleField (dust, grit, debris)
 * @param {object|null} options.chips            ImpactFX (block-coloured chips)
 * @param {object|null} options.audio            sfx facade (structureCreak/Impact/Crumble)
 * @param {object|null} options.cameraShake      CameraShake bus
 * @param {() => object|null} options.getCamera  camera for shake distance
 * @param {string} options.tier                  graphics tier (STRUCTURE_FX_TIERS)
 * @param {boolean} options.masking              false for replays: no proxies, the terrain
 *   and the events advance together
 * @param {number} options.meshBudgetMs          meshing per frame (STRUCTURE_FX.meshBudgetMs)
 * @param {() => number} options.now             clock for that budget (performance.now)
 */
export class StructureFx {
  constructor({ parent, mesher, getBlock, dimensions, fx = null, chips = null, audio = null, cameraShake = null,
    getCamera = () => null, tier = 'medium', masking = true, meshBudgetMs = STRUCTURE_FX.meshBudgetMs,
    now = () => performance.now() } = {}) {
    this.root = new THREE.Group();
    this.root.name = 'structure-fx';
    parent?.add(this.root);
    this.mesher = mesher;
    this.getBlock = getBlock;
    this.SX = dimensions.sx; this.SY = dimensions.sy; this.SZ = dimensions.sz;
    this.fx = fx; this.audio = audio; this.cameraShake = cameraShake;
    this.getCamera = getCamera;
    this.masking = masking !== false && typeof mesher?.hideCells === 'function';
    this.setTier(tier);
    /** Proxies, creaks, chunks, landings and crumbles in arrival order. */
    this.holds = [];
    this.creaks = [];
    this.chunks = [];
    this.lands = [];
    this.crumbles = [];
    this.chunkById = new Map();
    this.recentLandings = new Map();
    /** Cells drawn by proxies: index -> section, index -> block type, index -> shape (shaped cells). */
    this.cellSection = new Map();
    this.cellType = new Map();
    this.cellShape = new Map();
    /** A replay's shapes from before the current frame's changes (see receive). */
    this._prior = null;
    /** Proxy cells a waiting chunk or crumble will take: their proxy may not let go before. */
    this.claimedCells = new Set();
    this.dirtySections = new Set();
    /** Meshing queued past the frame budget, in arrival order. */
    this.pendingSections = [];
    this.pendingChunks = [];
    this.meshBudgetMs = meshBudgetMs >= 0 ? meshBudgetMs : STRUCTURE_FX.meshBudgetMs;
    this.now = now;
    this._meshSpent = 0;
    this.receivedNow = -Infinity;
    this.clock = null;
    this.liveChunkMeshes = 0;
    this.stats = { holds: 0, sections: 0, sectionBuilds: 0, chunks: 0, chunkMeshes: 0, overCap: 0, landed: 0,
      crumbles: 0, creaks: 0, released: 0, disposedGeometries: 0, trailPuffs: 0, deferredSections: 0, deferredChunks: 0,
      forcedSections: 0, forcedChunks: 0, forcedRebuilds: 0 };
    this._matrix = new Float64Array(12);
    this._m4 = new THREE.Matrix4();
    this.spray = new StructureSpray(fx, chips, getBlock);
    // The proxy neighbourhood: drawn proxy cells, else the terrain as drawn (hidden cells are air).
    this._proxyBlock = (x, y, z) => {
      if (x < 0 || z < 0 || y < 0 || x >= this.SX || z >= this.SZ || y >= this.SY) return getBlock(x, y, z);
      const index = x + this.SX * (z + this.SZ * y);
      const type = this.cellType.get(index);
      if (type !== undefined) return type;
      if (this.mesher?.hidden?.has(index)) return AIR;
      return getBlock(x, y, z);
    };
    // The shapes of that neighbourhood (docs/voxel-shapes.md): the ones captured
    // for proxy cells, else the live ones.
    this._proxyShape = (x, y, z) => {
      if (x < 0 || z < 0 || y < 0 || x >= this.SX || z >= this.SZ || y >= this.SY) return null;
      const index = x + this.SX * (z + this.SZ * y);
      if (this.cellType.has(index)) return this.cellShape.get(index) ?? null;
      return getBlock.shapeAt?.(x, y, z) ?? null;
    };
    this._disposed = false;
  }

  setTier(tier) {
    this.tier = STRUCTURE_FX_TIERS[tier] ? tier : 'medium';
    this.limits = STRUCTURE_FX_TIERS[this.tier];
  }

  index(x, y, z) { return x + this.SX * (z + this.SZ * y); }

  /** The shape a cell had when this frame's events happened, captured before its removal. */
  _shapeOf(x, y, z) {
    // An explicit null is a full block, even if a later frame already placed rubble here.
    const prior = this._prior?.get(this.index(x, y, z));
    return prior !== undefined ? prior : this.getBlock.shapeAt?.(x, y, z) ?? null;
  }

  /** Decode an event's `o` + `b` into a flat [x, y, z, type, ...] list (cells inside the world only). */
  _cells(event) {
    const o = Array.isArray(event?.o) ? event.o : null, b = Array.isArray(event?.b) ? event.b : null;
    const out = [];
    if (!o || !b) return out;
    for (let i = 0; i + 3 < b.length; i += 4) {
      const x = o[0] + b[i], y = o[1] + b[i + 1], z = o[2] + b[i + 2], type = b[i + 3] | 0;
      if (!(x >= 0 && y >= 0 && z >= 0 && x < this.SX && y < this.SY && z < this.SZ) || type === AIR) continue;
      out.push(x, y, z, type);
    }
    return out;
  }

  // Boot can take longer than a fall. Replay only still-moving chunks,
  // never old impacts or terrain edits already applied by the map loader.
  resumeFalls(initial, pending, serverNow) {
    if (!Number.isFinite(serverNow)) return;
    const live = new Map();
    const take = event => {
      if (event.kind === 'collapse' && event.at + event.land > serverNow) live.set(event.id, event);
      else if (event.kind === 'collapseLand') live.delete(event.id);
    };
    initial?.forEach(take);
    for (const tick of pending) tick.events?.forEach(take);
    if (live.size) this.receive({ serverNow, events: [...live.values()] });
  }

  // ---------------------------------------------------------------- receipt

  /**
   * A snapshot just arrived; call before its block deltas are applied. Holds
   * every cell its structure events will move under proxies, and drops proxy
   * cells that other deltas replace.
   */
  receive(snapshot) {
    if (this._disposed || !snapshot) return;
    const events = Array.isArray(snapshot.events) ? snapshot.events : [];
    // Live snapshots arrive before their deltas apply. A replay applies its
    // terrain first and hands the shapes from before along (killcam-terrain.js).
    this._prior = null;
    if (Array.isArray(snapshot.terrain) && snapshot.terrain.length && events.some(e => STRUCTURE_EVENT_KINDS.includes(e?.kind))) {
      for (const change of snapshot.terrain) {
        if (change?.shapeBefore === undefined) continue;
        this._prior ??= new Map();
        if (!this._prior.has(change.i)) this._prior.set(change.i, change.shapeBefore);
      }
    }
    if (Number.isFinite(snapshot.serverNow)) this.receivedNow = Math.max(this.receivedNow, snapshot.serverNow);
    for (let i = 0; i < events.length; i++) {
      const event = events[i];
      if (!event || !STRUCTURE_EVENT_KINDS.includes(event.kind)) continue;
      if (event.kind === 'creak') this._receiveCreak(event);
      else if (event.kind === 'collapse') this._receiveCollapse(event);
      else if (event.kind === 'crumble') this._receiveCrumble(event);
      else if (event.kind === 'collapseLand') this._receiveLand(event, snapshot.blocks);
    }
    // Any other delta into a proxy cell (a rocket during the creak) wins at once.
    const blocks = Array.isArray(snapshot.blocks) ? snapshot.blocks : null;
    if (blocks && this.cellSection.size) {
      for (let i = 0; i < blocks.length; i++) {
        const index = blocks[i]?.i;
        if (!Number.isInteger(index)) continue;
        const section = this.cellSection.get(index);
        if (!section) continue;
        if (!this.claimedCells.has(index)) { this._dropCell(index, true); continue; }
        // The store loses a claimed cell now: its proxy must exist before the terrain rebuilds.
        if (section.pending) { this._meshSection(section); this.stats.forcedSections++; }
      }
    }
    this._rebuildDirty();
    this._flushPending(false);
  }

  _receiveCreak(event) {
    const cells = this._cells(event);
    if (!cells.length) return;
    this.stats.creaks++;
    const fall = Number.isFinite(event.fall) ? event.fall : STRUCTURE_RULES.creakMs;
    const creak = {
      id: String(event.id ?? ''), at: Number(event.at) || 0, fall, n: Number(event.n) || cells.length / 4,
      center: [0, 0, 0], bottoms: [], material: 'stone', hold: null, sounded: false, shed: 0,
      seed: this.index(cells[0], cells[1], cells[2]) ^ event.at,
      phase: hash01(cells[0] * 73856093 ^ cells[1] * 19349663 ^ cells[2] * 83492791),
    };
    const types = [];
    let cx = 0, cy = 0, cz = 0, bottoms = 0;
    const own = new Set();
    for (let i = 0; i < cells.length; i += 4) own.add(this.index(cells[i], cells[i + 1], cells[i + 2]));
    for (let i = 0; i < cells.length; i += 4) {
      const x = cells[i], y = cells[i + 1], z = cells[i + 2];
      cx += x + 0.5; cy += y + 0.5; cz += z + 0.5;
      if (types.length < 128) types.push(cells[i + 3]);
      // Reservoir-sample the entire underside. The first 32 wire entries
      // alone would concentrate dust at one end of a broad roof.
      if (y === 0 || !own.has(this.index(x, y - 1, z))) {
        const sample = bottoms < 32 ? bottoms : Math.floor(hash01(creak.seed ^ i) * (bottoms + 1));
        bottoms++;
        if (sample >= 32) continue;
        const b = creak.bottoms, j = 4 * sample;
        b[j] = x + 0.5; b[j + 1] = y; b[j + 2] = z + 0.5; b[j + 3] = cells[i + 3];
      }
    }
    const count = cells.length / 4;
    creak.center[0] = cx / count; creak.center[1] = cy / count; creak.center[2] = cz / count;
    creak.material = dominantMaterial(types);
    if (this.masking) creak.hold = this._hold(cells, 'creak', creak);
    this.creaks.push(creak);
  }

  _receiveCollapse(event) {
    const id = String(event.id ?? '');
    const cells = this._cells(event);
    if (!cells.length || this.chunkById.has(id) || !Array.isArray(event.p)) return;
    this.stats.chunks++;
    const index = [];
    let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    const local = new Map(), shapes = new Map(), types = [];
    for (let i = 0; i < cells.length; i += 4) {
      const x = cells[i], y = cells[i + 1], z = cells[i + 2], k = this.index(x, y, z);
      index.push(k); local.set(k, cells[i + 3]);
      // Taken now: by the time the chunk is meshed the store has lost the cell.
      const shape = this.cellType.has(k) ? this.cellShape.get(k) : this._shapeOf(x, y, z);
      if (shape) shapes.set(k, shape);
      if (types.length < 128) types.push(cells[i + 3]);
      if (x < minX) minX = x; if (y < minY) minY = y; if (z < minZ) minZ = z;
      if (x > maxX) maxX = x; if (y > maxY) maxY = y; if (z > maxZ) maxZ = z;
    }
    const land = Math.max(0, Number(event.land) || 0);
    const seconds = land / 1000, gravity = Number(event.g) || STRUCTURE_RULES.gravity;
    const chunk = {
      id, event, at: Number(event.at) || 0, land, cells, index,
      ...collapseFootprint(cells, index, local, this.SX, this.SZ), seed: index[0] ^ event.at,
      floor: event.hinge ? event.hinge[1] - event.hinge[3] : minY + (event.v?.[1] || 0) * seconds - gravity * seconds * seconds / 2,
      speed: event.hinge ? tipSpeed(event, land, (maxY - minY + 1) * 0.65) : Math.hypot(event.v?.[0] || 0, gravity * seconds - (event.v?.[1] || 0), event.v?.[2] || 0),
      n: Number(event.n) || index.length, min: [minX, minY, minZ], max: [maxX, maxY, maxZ],
      material: dominantMaterial(types),
      group: null, meshes: [], state: 'waiting', rubble: null, rubbleSerial: 0, trailBeat: 0,
    };
    if (this.liveChunkMeshes < this.limits.maxChunks) {
      // The mesh slot is taken now; the mesh is built within the budget (at the latest when it falls).
      chunk.local = local;
      chunk.shapes = shapes;
      chunk.meshPending = true;
      this.liveChunkMeshes++;
      this.pendingChunks.push(chunk);
    } else this.stats.overCap++;
    if (this.masking) this._claim(cells, index);
    this.chunks.push(chunk);
    this.chunkById.set(id, chunk);
  }

  /** Build a chunk's mesh (hidden until it falls); frees its slot when nothing is drawable. */
  _meshChunk(chunk) {
    if (!chunk.meshPending) return;
    chunk.meshPending = false;
    const local = chunk.local, shapes = chunk.shapes;
    chunk.local = chunk.shapes = null;
    const inside = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < this.SX && y < this.SY && z < this.SZ;
    // Broken loose: only the chunk's own blocks hide faces and shade corners.
    // Plain voxels, no organic detail: it tumbles in its own dust.
    const meshes = this.mesher.meshCells(chunk.cells, (x, y, z) => (
      inside(x, y, z) ? local.get(this.index(x, y, z)) ?? AIR : AIR
    ), {
      loose: true,
      shapeAt: shapes?.size ? (x, y, z) => (inside(x, y, z) ? shapes.get(this.index(x, y, z)) ?? null : null) : null,
    });
    if (!meshes.length) { this.liveChunkMeshes--; return; }
    const group = new THREE.Group();
    group.name = `structure-chunk-${chunk.id}`;
    group.matrixAutoUpdate = false;
    group.visible = false;
    for (const mesh of meshes) group.add(mesh);
    this.root.add(group);
    chunk.group = group;
    chunk.meshes = meshes;
    chunk.patches = collapsePatches(chunk, this.SX, this.SZ);
    this.stats.chunkMeshes++;
  }

  _receiveCrumble(event) {
    const cells = this._cells(event);
    if (!cells.length) return;
    const index = [], types = [];
    for (let i = 0; i < cells.length; i += 4) {
      index.push(this.index(cells[i], cells[i + 1], cells[i + 2]));
      if (types.length < 128) types.push(cells[i + 3]);
    }
    if (this.masking) this._claim(cells, index);
    this.crumbles.push({ at: Number(event.at) || 0, n: Number(event.n) || index.length, cells, index,
      material: dominantMaterial(types) });
  }

  /** Cells a chunk or crumble takes when its time comes: covered now, held until then. */
  _claim(cells, index) {
    this._cover(cells);
    for (let i = 0; i < index.length; i++) {
      const section = this.cellSection.get(index[i]);
      if (!section || this.claimedCells.has(index[i])) continue;
      this.claimedCells.add(index[i]);
      section.hold.claimed++;
    }
  }

  // A toppled facade comes to rest on its front, with a different
  // footprint. Rebuild only the cheap contact list, never a terrain mesh.
  _tippedFootprint(chunk, impact) {
    const m = collapseMatrix(chunk.event, chunk.land, this._matrix);
    const cells = [], index = [], local = new Map(), min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < chunk.cells.length; i += 4) {
      const pt = landedCell(m, chunk.cells[i], chunk.cells[i + 1], chunk.cells[i + 2]);
      const k = this.index(...pt);
      if (local.has(k)) continue;
      index.push(k);
      local.set(k, chunk.cells[i + 3]);
      cells.push(...pt, chunk.cells[i + 3]);
      for (let d = 0; d < 3; d++) {
        min[d] = Math.min(min[d], pt[d]); max[d] = Math.max(max[d], pt[d]);
      }
    }
    return { min, max, cells, ...collapseFootprint(cells, index, local, this.SX, this.SZ),
      seed: chunk.seed, material: chunk.material, event: { p: [impact.x, impact.y, impact.z] } };
  }

  _receiveLand(event, blocks) {
    if (![event.x, event.y, event.z].every(Number.isFinite)) return;
    const id = String(event.id ?? '');
    const chunk = this.chunkById.get(id) ?? this.recentLandings.get(id);
    this.recentLandings.delete(id);
    if (chunk) chunk.hasImpact = true;
    const hinged = !!chunk?.event.hinge;
    if (hinged && Number.isFinite(event.stop)) chunk.land = Math.max(0, Math.min(chunk.land, event.stop));
    const contact = hinged ? this._tippedFootprint(chunk, event) : chunk;
    if (hinged) { chunk.floor = contact.min[1]; chunk.speed = event.speed; }
    this.lands.push({ at: Number(event.at) || 0, x: event.x, y: event.y, z: event.z, n: Number(event.n) || 1,
      speed: Number(event.speed) || 0, chunk: contact || null });
    // Rubble arrives with this snapshot but must appear when the chunk lands on the presented clock.
    if (!this.masking || !chunk || chunk.state === 'landed' || chunk.state === 'done' || !Array.isArray(blocks) || !blocks.length) return;
    const { min, max } = contact;
    // A hinged footprint already uses world coordinates. Ordinary panels
    // use their original ballistic translation, independent of packet rounding.
    const [dx, dy, dz] = hinged ? [0, 0, 0] : collapseOffset(chunk.event, chunk.land);
    const x0 = min[0] + Math.floor(dx) - 1, x1 = max[0] + Math.ceil(dx) + 1;
    const z0 = min[2] + Math.floor(dz) - 1, z1 = max[2] + Math.ceil(dz) + 1;
    const y0 = min[1] + Math.floor(dy) - STRUCTURE_RULES.rubble.settle - 1, y1 = max[1] + Math.ceil(dy);
    const rubble = [];
    const SX = this.SX, SZ = this.SZ;
    for (let i = 0; i < blocks.length; i++) {
      const delta = blocks[i], index = delta?.i;
      if (!Number.isInteger(index) || !(delta.v > 0)) continue;
      const x = index % SX, z = Math.floor(index / SX) % SZ, y = Math.floor(index / (SX * SZ));
      if (x >= x0 && x <= x1 && y >= y0 && y <= y1 && z >= z0 && z <= z1) rubble.push(index);
    }
    if (!rubble.length) return;
    chunk.rubble = rubble;
    this.mesher.hideCells(rubble);
  }

  /** Cover cells no proxy draws yet with a cover proxy (a collapse or crumble without its creak). */
  _cover(cells) {
    let missing = null;
    for (let i = 0; i < cells.length; i += 4) {
      if (this.cellSection.has(this.index(cells[i], cells[i + 1], cells[i + 2]))) continue;
      (missing ??= []).push(cells[i], cells[i + 1], cells[i + 2], cells[i + 3]);
    }
    // The store loses these cells with this snapshot: no budget, the proxy must exist now.
    if (missing) this._hold(missing, 'cover', null, true);
  }

  /**
   * A proxy over the cells no other proxy holds. Its sections are meshed (and
   * their cells leave the terrain mesh) now when `sync` or within the budget,
   * else they stay pending and the terrain keeps drawing their cells.
   */
  _hold(cells, kind, creak, sync = false) {
    const hold = { kind, creak, group: new THREE.Group(), sections: [], cells: 0, claimed: 0, born: this.receivedNow,
      releasing: false };
    const byKey = new Map();
    hold.group.name = `structure-${kind}`;
    const added = [];
    for (let i = 0; i < cells.length; i += 4) {
      const x = cells[i], y = cells[i + 1], z = cells[i + 2], type = cells[i + 3];
      const index = this.index(x, y, z);
      if (this.cellSection.has(index)) continue;
      // Only blocks the terrain still draws (the store holds them now, before this snapshot's deltas).
      if (this.getBlock(x, y, z) === AIR) continue;
      const key = ((y >> SECTION) * 4096 + (z >> SECTION)) * 4096 + (x >> SECTION);
      let section = byKey.get(key);
      if (!section) {
        section = { key, hold, chunkKey: `${x >> 4},${z >> 4}`, cells: new Map(), meshes: [], serial: 0,
          shown: !this.masking, releasing: false, dead: false, pending: true };
        byKey.set(key, section);
        hold.sections.push(section);
        this.stats.sections++;
      }
      section.cells.set(index, type);
      this.cellSection.set(index, section);
      this.cellType.set(index, type);
      const shape = this._shapeOf(x, y, z);
      if (shape) this.cellShape.set(index, shape);
      added.push(index);
      hold.cells++;
    }
    if (!hold.cells) return null;
    this.root.add(hold.group);
    this.holds.push(hold);
    this.stats.holds++;
    for (const section of hold.sections) {
      if (sync) this._meshSection(section);
      else this.pendingSections.push(section);
    }
    return hold;
  }

  /** Mesh a pending section and take its cells from the terrain mesh (shown once that rebuilt). */
  _meshSection(section) {
    if (!section.pending) return;
    section.pending = false;
    if (section.dead || section.releasing) return;
    if (!section.cells.size) { this._removeSection(section); return; }
    this.mesher.hideCells([...section.cells.keys()]);
    section.serial = this.mesher.serial;
    section.shown = !this.masking;
    this._meshCells(section);
  }

  _meshCells(section) {
    disposeMeshes(section.meshes);
    const flat = [];
    for (const [index, type] of section.cells) {
      flat.push(index % this.SX, Math.floor(index / (this.SX * this.SZ)), Math.floor(index / this.SX) % this.SZ, type);
    }
    const shaped = this.cellShape.size > 0 || !!this.getBlock.hasShapes?.();
    const meshes = this.mesher.meshCells(flat, this._proxyBlock, { shapeAt: shaped ? this._proxyShape : null });
    this.stats.sectionBuilds++;
    for (const mesh of meshes) { mesh.visible = section.shown; section.hold.group.add(mesh); }
    section.meshes = meshes;
  }

  /**
   * Mesh queued chunks, then queued sections, until this frame's budget is
   * spent (`progress`: at least one item, so the queues always drain).
   */
  _flushPending(progress) {
    let first = progress;
    while (this.pendingChunks.length || this.pendingSections.length) {
      if (!first && this._meshSpent >= this.meshBudgetMs) break;
      first = false;
      const started = this.now();
      if (this.pendingChunks.length) {
        const chunk = this.pendingChunks.shift();
        if (chunk.state === 'waiting' && chunk.meshPending) { this._meshChunk(chunk); this.stats.deferredChunks++; }
      } else {
        const section = this.pendingSections.shift();
        if (section.pending && !section.dead) { this._meshSection(section); this.stats.deferredSections++; }
      }
      this._meshSpent += this.now() - started;
    }
  }

  /**
   * A cell leaves its proxy: the section and the proxy neighbours that hid
   * faces against it remesh. A pending section never hid its cells.
   */
  _dropCell(index, show) {
    const section = this.cellSection.get(index);
    if (!section) return;
    if (section.pending) show = false;
    this.cellSection.delete(index);
    this.cellType.delete(index);
    this.cellShape.delete(index);
    section.cells.delete(index);
    section.hold.cells--;
    if (this.claimedCells.delete(index)) section.hold.claimed--;
    this.dirtySections.add(section);
    const SX = this.SX, SZ = this.SZ;
    const x = index % SX, z = Math.floor(index / SX) % SZ, y = Math.floor(index / (SX * SZ));
    if (x > 0) this._touch(index - 1);
    if (x < SX - 1) this._touch(index + 1);
    if (z > 0) this._touch(index - SX);
    if (z < SZ - 1) this._touch(index + SX);
    if (y > 0) this._touch(index - SX * SZ);
    if (y < this.SY - 1) this._touch(index + SX * SZ);
    if (show) this.mesher.showCells?.([index]);
  }

  _dropCells(index) {
    let held = null;
    for (let i = 0; i < index.length; i++) {
      const section = this.cellSection.get(index[i]);
      if (!section) continue;
      const hidden = !section.pending;
      this._dropCell(index[i], false);
      if (hidden) (held ??= []).push(index[i]);
    }
    if (held) this.mesher.showCells?.(held);
  }

  _touch(index) {
    const section = this.cellSection.get(index);
    if (section) this.dirtySections.add(section);
  }

  _rebuildDirty() {
    if (!this.dirtySections.size) return;
    for (const section of this.dirtySections) {
      if (section.releasing || section.dead) continue;
      if (!section.cells.size) { this._removeSection(section); continue; }
      // A pending section is meshed with its cells as they are then.
      if (section.pending) continue;
      // A drawn section must lose a dropped cell in the same frame: no budget here.
      this._meshCells(section);
    }
    this.dirtySections.clear();
  }

  // ------------------------------------------------------------- presentation

  /**
   * Per frame, after the terrain's rebuild budget ran (WorldView.update):
   * `clock` is the presented server time (ms), the same timeline the events
   * are drained on.
   */
  update(_dt, clock) {
    if (this._disposed || !Number.isFinite(clock)) return;
    this.clock = clock;
    // A new frame's meshing budget (snapshots received since the last frame spent part of the old one).
    this._meshSpent = 0;
    this.spray.update(clock, this.limits.particles);
    for (const [id, info] of this.recentLandings) if (clock >= info.until) this.recentLandings.delete(id);
    // Chunks start and land first: their cells leave the proxies before the proxies rebuild.
    for (let i = 0; i < this.chunks.length; i++) this._updateChunk(this.chunks[i], clock);
    for (let i = 0; i < this.crumbles.length; i++) {
      const crumble = this.crumbles[i];
      if (clock < crumble.at) continue;
      this._burst(crumble);
      this.crumbles.splice(i--, 1);
    }
    for (let i = 0; i < this.lands.length; i++) {
      const land = this.lands[i];
      if (clock < land.at) continue;
      this._land(land);
      this.lands.splice(i--, 1);
    }
    for (let i = 0; i < this.creaks.length; i++) {
      if (this._updateCreak(this.creaks[i], clock)) this.creaks.splice(i--, 1);
    }
    this._rebuildDirty();
    this._flushPending(true);
    for (let i = 0; i < this.holds.length; i++) {
      if (this._updateHold(this.holds[i], clock)) { this.root.remove(this.holds[i].group); this.holds.splice(i--, 1); }
    }
    for (let i = 0; i < this.chunks.length; i++) {
      if (this.chunks[i].state === 'done') { this.chunkById.delete(this.chunks[i].id); this.chunks.splice(i--, 1); }
    }
  }

  _updateCreak(creak, clock) {
    const end = creak.at + creak.fall;
    const hold = creak.hold;
    if (clock >= creak.at && clock < end) {
      if (!creak.sounded) {
        creak.sounded = true;
        this.audio?.structureCreak?.(creak.center, { n: creak.n, material: creak.material, seconds: creak.fall / 1000 });
      }
      const k = (clock - creak.at) / Math.max(1, creak.fall);
      if (hold && !hold.releasing) {
        const amp = STRUCTURE_FX.shake[0] + (STRUCTURE_FX.shake[1] - STRUCTURE_FX.shake[0]) * k * k;
        const t = clock * 0.001, ph = creak.phase * 40;
        hold.group.position.set(amp * Math.sin(t * 53 + ph), amp * 0.35 * Math.sin(t * 71 + ph * 1.7),
          amp * Math.sin(t * 61 + ph * 2.3));
      }
    } else if (hold && clock >= end) hold.group.position.set(0, 0, 0);
    // Include the interval between the last shake frame and the break.
    // Skip stale beats after a stall or when joining partway through.
    if (creak.sounded && this.fx && creak.bottoms.length && clock <= end + 50) {
      const k = Math.min(1, Math.max(0, (clock - creak.at) / Math.max(1, creak.fall)));
      const rate = STRUCTURE_FX.gritRate[0] + STRUCTURE_FX.gritRate[1] * Math.sqrt(creak.n);
      const due = Math.floor(rate * this.limits.particles * (0.4 * k + k * k * 0.5) * creak.fall / 1000);
      if (due > creak.shed) {
        for (let j = Math.max(creak.shed, due - 6); j < due; j++) this.spray.warning(creak, j);
        creak.shed = due;
      }
    }
    // Saved blocks (support restored in time) go back to the terrain after the grace.
    const release = end + STRUCTURE_FX.releaseGraceMs;
    if (clock < release) return false;
    // Wait for the ticks that could still carry its collapses, and for the chunks already on their way.
    if (hold && this.masking && (this.receivedNow < release || hold.claimed > 0) && clock < release + STRUCTURE_FX.staleMs) return false;
    if (hold && !hold.releasing) this._release(hold);
    return true;
  }

  /** Give a proxy's remaining cells back to the terrain; each section goes once its chunk rebuilt. */
  _release(hold) {
    hold.releasing = true;
    hold.group.position.set(0, 0, 0);
    for (const section of hold.sections.slice()) {
      const index = [...section.cells.keys()], hidden = !section.pending;
      for (const k of index) {
        this.cellSection.delete(k); this.cellType.delete(k); this.cellShape.delete(k);
        if (this.claimedCells.delete(k)) hold.claimed--;
      }
      section.cells.clear();
      section.releasing = true;
      this.dirtySections.delete(section);
      this.stats.released += index.length;
      // Cells the store no longer holds (or a pending section never hid) need no
      // terrain rebuild: the proxy goes now.
      if (!this.masking || !hidden || !this.mesher.showCells(index)) {
        this._removeSection(section);
        continue;
      }
      section.serial = this.mesher.serial;
    }
    hold.cells = 0;
  }

  /** Show sections whose terrain rebuilt without them; drop released ones once it rebuilt with them. */
  _updateHold(hold, clock) {
    if (hold.kind === 'cover' && !hold.releasing && hold.cells > 0 && hold.claimed === 0 && Number.isFinite(hold.born)
      && clock > hold.born + STRUCTURE_FX.coverTimeoutMs && this.receivedNow > hold.born + STRUCTURE_FX.coverTimeoutMs) {
      this._release(hold);
    }
    const sections = hold.sections;
    for (let i = 0; i < sections.length; i++) {
      const section = sections[i];
      if (section.releasing) {
        if (!this.masking || this._rebuilt(section)) { this._removeSection(section); i--; }
        continue;
      }
      if (section.pending) continue;
      if (!section.shown && this._rebuilt(section)) {
        section.shown = true;
        for (let m = 0; m < section.meshes.length; m++) section.meshes[m].visible = true;
      }
      if (!section.cells.size) { this._removeSection(section); i--; }
    }
    return sections.length === 0;
  }

  /**
   * Cells about to leave their proxies: a proxy section that is not shown yet
   * (its terrain column has not rebuilt since the cells were hidden, e.g. a
   * starved rebuild budget) would leave the stale terrain drawing them next to
   * the chunk. Rebuild that column now (rare).
   */
  _settle(index) {
    if (!this.masking || typeof this.mesher.rebuildChunk !== 'function') return;
    let seen = null;
    for (let i = 0; i < index.length; i++) {
      const section = this.cellSection.get(index[i]);
      if (!section || section.shown || section.pending || (seen && seen.has(section))) continue;
      (seen ??= new Set()).add(section);
      if (!this._rebuilt(section)) {
        const [cx, cz] = section.chunkKey.split(',').map(Number);
        this.mesher.rebuildChunk(cx, cz);
        this.stats.forcedRebuilds++;
      }
      section.shown = true;
      for (let m = 0; m < section.meshes.length; m++) section.meshes[m].visible = true;
    }
  }

  _rebuilt(section) {
    const rec = this.mesher.chunks?.get?.(section.chunkKey);
    return !rec || rec.serial > section.serial;
  }

  _removeSection(section) {
    if (section.dead) return;
    section.dead = true;
    disposeMeshes(section.meshes);
    const list = section.hold.sections, at = list.indexOf(section);
    if (at >= 0) list.splice(at, 1);
    this.dirtySections.delete(section);
  }

  _updateChunk(chunk, clock) {
    if (chunk.state === 'done') return;
    const t = clock - chunk.at;
    if (chunk.state === 'waiting') {
      if (t < 0) return;
      if (chunk.meshPending) { this._meshChunk(chunk); this.stats.forcedChunks++; }
      this._settle(chunk.index);
      // Start: the cells leave the proxies (and the terrain mask: the store is air there) this frame.
      this._dropCells(chunk.index);
      chunk.state = 'falling';
      if (chunk.group) chunk.group.visible = true;
      else this._burst({ cells: chunk.cells, n: chunk.n, material: chunk.material, at: chunk.at, quiet: true });
    }
    if (chunk.state === 'falling') {
      if (chunk.group) {
        const m = collapseMatrix(chunk.event, t, this._matrix);
        this._m4.set(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8], m[9], m[10], m[11], 0, 0, 0, 1);
        chunk.group.matrix.copy(this._m4);
        chunk.group.matrixWorldNeedsUpdate = true;
        if (this.limits.trails && this.fx && t < chunk.land) {
          const interval = STRUCTURE_FX.trailInterval * 1000;
          const beat = Math.floor(t / interval);
          // Keep the wake on the exact moving edge even at low frame rates.
          for (let j = Math.max(chunk.trailBeat + 1, beat - 1); j <= beat; j++) {
            this.spray.trail(chunk, collapseMatrix(chunk.event, j * interval, this._matrix), j, this.limits.particles);
            this.stats.trailPuffs++;
            chunk.trailBeat = j;
          }
        }
      }
      if (t >= chunk.land) this._chunkLanded(chunk);
    } else if (chunk.state === 'landed') {
      if (!chunk.rubble || this.mesher.cellsRebuiltSince(chunk.rubble, chunk.rubbleSerial) || t > chunk.land + STRUCTURE_FX.staleMs) {
        this._finishChunk(chunk);
      }
    }
    if (chunk.state !== 'done' && t > chunk.land + STRUCTURE_FX.staleMs + STRUCTURE_RULES.maxFallMs) this._finishChunk(chunk);
  }

  /** Ground contact on final approach. ContactShadows does its own terrain
   * probe, distance cull and height fade. Limit probes too, even over holes. */
  addContactShadows(shadows) {
    if (!this.chunks.length) return;
    let remaining = Math.ceil(32 * this.limits.particles);
    for (const chunk of this.chunks) {
      if (!chunk.group || chunk.state !== 'falling' || chunk.at + chunk.land - this.clock > 500) continue;
      const m = chunk.group.matrix.elements, a = chunk.patches;
      const yaw = Math.atan2(m[8], m[10]);
      const count = Math.min(a.length / 6, Math.ceil(12 * this.limits.particles), remaining);
      for (let i = 0; i < count; i++) {
        const k = Math.floor((i + 0.5) * (a.length / 6) / count) * 6;
        const x = a[k], y = a[k + 1], z = a[k + 2];
        shadows.add(m[0] * x + m[4] * y + m[8] * z + m[12],
          m[1] * x + m[5] * y + m[9] * z + m[13],
          m[2] * x + m[6] * y + m[10] * z + m[14], a[k + 3], a[k + 4], a[k + 5], yaw);
      }
      remaining -= count;
      if (!remaining) break;
    }
  }

  _chunkLanded(chunk) {
    chunk.state = 'landed';
    this.stats.landed++;
    // Keep only the footprint if the impact packet hasn't arrived yet.
    // Release every mesh and terrain mask on the usual presented frame.
    const until = chunk.at + chunk.land + STRUCTURE_FX.impactGraceMs;
    if (!chunk.hasImpact && this.clock < until && this.recentLandings.size < 32) {
      const { id, cells, rim, bottom, seed, min, material, event } = chunk;
      this.recentLandings.set(id, { until, cells, rim, bottom, seed, min, material, land: chunk.land,
        event: event.hinge ? event : { p: event.p }, state: 'done' });
    }
    const m = collapseMatrix(chunk.event, chunk.land, this._matrix);
    // The chunk breaks up: block-coloured chips from a sample of its blocks where they landed.
    const count = chunk.index.length;
    const chips = Math.max(4, Math.round(Math.min(STRUCTURE_FX.landChips, 6 + count * 0.5) * this.limits.particles));
    this.spray.fracture(chunk.cells, chips, chunk.seed, m, chunk.floor, chunk.speed);
    if (chunk.rubble && this.masking) {
      this.mesher.showCells(chunk.rubble);
      chunk.rubbleSerial = this.mesher.serial;
      // The landed chunk stays one more terrain rebuild, until the rubble is drawn.
      return;
    }
    this._finishChunk(chunk);
  }

  _finishChunk(chunk) {
    if (chunk.state === 'done') return;
    if (chunk.state === 'waiting') this._dropCells(chunk.index);
    if (chunk.rubble && chunk.state !== 'landed' && this.masking) this.mesher.showCells(chunk.rubble);
    chunk.state = 'done';
    if (chunk.meshPending) { chunk.meshPending = false; chunk.local = chunk.shapes = null; this.liveChunkMeshes--; }
    if (chunk.group) {
      this.stats.disposedGeometries += chunk.meshes.length;
      disposeMeshes(chunk.meshes);
      chunk.group.removeFromParent();
      chunk.group = null;
      this.liveChunkMeshes--;
    }
  }

  /** Dust cloud, impact sound, camera shake and a few bits where a chunk hit the ground. */
  _land(land) {
    const chunk = land.chunk;
    const n = Math.max(1, land.n), speed = Math.max(0, land.speed);
    const root = Math.sqrt(n), hard = Math.min(1.4, speed / 9);
    // The pivot is the mean of the cell centres, not the box midpoint.
    const ground = chunk ? land.y + chunk.min[1] - chunk.event.p[1] : land.y - 0.5;
    const dust = Math.round(Math.min(STRUCTURE_FX.landDust, 10 + root * 5 * (0.5 + hard)) * this.limits.particles);
    const bits = Math.max(3, Math.round(Math.min(16, 3 + root) * this.limits.particles));
    this.spray.impact(land, ground, dust, bits);
    this.audio?.structureImpact?.([land.x, ground, land.z], { n, speed, material: chunk?.material ?? 'stone' });
    const camera = this.getCamera?.();
    if (this.cameraShake && camera?.position) {
      const [base, perRoot, cap] = STRUCTURE_FX.shakeRange;
      const range = Math.min(cap, base + perRoot * root);
      const d = Math.hypot(land.x - camera.position.x, ground - camera.position.y, land.z - camera.position.z);
      if (d < range) {
        const falloff = 1 - d / range;
        this.cameraShake.add(Math.min(0.7, 0.05 * root * (0.35 + hard)) * falloff * falloff);
      }
    }
  }

  /** Blocks that break where they stand: proxies let go, chips, dust and a crumble sound. */
  _burst(burst) {
    this.stats.crumbles++;
    const cells = burst.cells, count = cells.length / 4;
    if (burst.index) { this._settle(burst.index); this._dropCells(burst.index); }
    const chips = Math.max(3, Math.round(Math.min(STRUCTURE_FX.crumbleChips, 4 + count * 0.4) * this.limits.particles));
    let cx = 0, cy = 0, cz = 0;
    for (let i = 0; i < count; i++) { cx += cells[i * 4]; cy += cells[i * 4 + 1]; cz += cells[i * 4 + 2]; }
    cx = cx / count + 0.5; cy = cy / count + 0.5; cz = cz / count + 0.5;
    const seed = this.index(cells[0], cells[1], cells[2]) ^ burst.at;
    const puffs = Math.max(1, Math.round(Math.min(STRUCTURE_FX.crumbleDust, 2 + Math.sqrt(count) * 1.5) * this.limits.particles));
    this.spray.fracture(cells, chips, seed);
    this.spray.crumble(cells, puffs, seed);
    if (!burst.quiet) this.audio?.structureCrumble?.([cx, cy, cz], { n: burst.n ?? count, material: burst.material ?? 'stone' });
  }

  // ---------------------------------------------------------------- lifecycle

  /** Drop everything (killcam start, map change): the terrain draws its own blocks again. */
  clear() {
    this.spray.clear();
    for (const chunk of this.chunks) this._finishChunk(chunk);
    this.chunks.length = 0;
    this.chunkById.clear();
    this.recentLandings.clear();
    for (const hold of this.holds) {
      for (const section of hold.sections) {
        if (!section.releasing && !section.pending && this.masking) this.mesher.showCells([...section.cells.keys()]);
        section.cells.clear();
        section.dead = true;
        disposeMeshes(section.meshes);
      }
      hold.sections.length = 0;
      this.root.remove(hold.group);
    }
    this.holds.length = 0;
    this.cellSection.clear();
    this.cellType.clear();
    this.cellShape.clear();
    this.claimedCells.clear();
    this.dirtySections.clear();
    this.pendingSections.length = 0;
    this.pendingChunks.length = 0;
    this.creaks.length = 0;
    this.lands.length = 0;
    this.crumbles.length = 0;
    this.liveChunkMeshes = 0;
  }

  /** Meshing still queued past the frame budget (tests, diagnostics). */
  get pending() {
    let sections = 0, chunks = 0;
    for (const section of this.pendingSections) if (section.pending && !section.dead) sections++;
    for (const chunk of this.pendingChunks) if (chunk.meshPending) chunks++;
    return { sections, chunks };
  }

  /** Live proxy and chunk counts (tests, diagnostics). */
  get counts() {
    let sections = 0, meshes = 0;
    for (const hold of this.holds) for (const section of hold.sections) { sections++; meshes += section.meshes.length; }
    return { holds: this.holds.length, sections, sectionMeshes: meshes, chunks: this.chunks.length,
      chunkMeshes: this.liveChunkMeshes, heldCells: this.cellSection.size, creaks: this.creaks.length,
      lands: this.lands.length, crumbles: this.crumbles.length };
  }

  dispose() {
    if (this._disposed) return;
    this.clear();
    this._disposed = true;
    this.root.removeFromParent();
  }
}
