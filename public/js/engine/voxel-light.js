// Voxel light volume: one RGBA8 light cell per voxel (arena maps) or per
// 2 x 2 x 2 / 4 x 4 x 4 voxels (large worlds), sampled per fragment.
//   R  sky light 0..15   Minecraft-style flood: full down open columns, -1 per
//                        metre sideways, so roofs, galleries and tunnels darken
//   G  sun visibility    a ray to the sun, swept once along sheared columns;
//                        every roof, wall and tree casts a cell-exact shadow
//   B  block light 0..15 glowstone, lava, portals and map lamps
//   A  block light hue   palette coordinate of the brightest emitter
// Everything is baked at load (large worlds in a module worker, see
// voxel-light-worker.js, which then keeps the levels) and patched locally after
// block deltas, then uploaded as a Data3DTexture; patches upload only the
// changed boxes. The cell size lives
// in the voxelLightSize uniform (texture cells x cell = world extent), so the
// GPU cost is one 3D texture fetch per fragment on the materials that opt in;
// no light count, shadow map, define or program key ever changes in a match.

import * as THREE from '../vendor/three.module.js';
import { byLoad } from './load-level.js';
import {
  LIGHT_MAX, LIGHT_HUE, LIGHT_EMITTERS as EMITTERS, lightClass,
  classifyLightCell, classifyLightRows,
  createLightState, bakeLightState, lightReach, mergeLightClusters, packLightBox, patchLight, sunColumnOf,
} from './voxel-light-worker.js';

export { LIGHT_MAX };
export { LIGHT_HUE, lightClass };

/** Brightness of a sky level with the per-map floor, matching the shader. */
export function skyBrightness(level, minSky = 0.5, base = 0.93) {
  return Math.max(minSky, Math.pow(base, LIGHT_MAX - Math.max(0, Math.min(LIGHT_MAX, level))));
}

/** Light cell size for a large world: 2 voxels, 4 on Low, grown until the GPU takes the volume. */
export function largeWorldLightCell(dimensions, { tier = 'medium', max3DTextureSize = 2048 } = {}) {
  let cell = tier === 'low' ? 4 : 2;
  const limit = Math.max(64, max3DTextureSize | 0 || 256);
  while (Math.ceil(Math.max(dimensions.sx, dimensions.sy, dimensions.sz) / cell) > limit) cell *= 2;
  return cell;
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

// A module worker only starts once the main thread can serve its script
// load: posted from inside a long synchronous build it idled ~0.35 s. A
// worker started ahead of the WorldView is already running when the bake posts.
let spareWorker = null;
const newLightWorker = () => {
  const workerUrl = globalThis.__VB_WORKERS__?.voxelLight
    || (import.meta.url.includes('/dist/') ? '/js/engine/voxel-light-worker.js'
      : new URL('./voxel-light-worker.js', import.meta.url));
  return new Worker(workerUrl, { type: 'module', name: 'voxel-light' });
};

/** Start the bake worker ahead of a large-world load (the next bake takes it). */
// A load error (script or import failed to fetch) can fire before a bake
// takes the worker and attaches its own handlers: the prewarm handler marks
// the spare as dead, so the bake starts a fresh worker instead of posting to
// one that never answers.
export function prewarmLightWorker() {
  if (spareWorker || typeof Worker !== 'function') return false;
  try {
    const worker = newLightWorker();
    worker.onerror = (event) => {
      event.preventDefault?.();
      worker.terminate();
      if (spareWorker === worker) spareWorker = null;
    };
    spareWorker = worker;
  } catch { spareWorker = null; }
  return !!spareWorker;
}

/** Take the prewarmed worker (if it is still alive) or start a new one. */
function takeLightWorker() {
  const worker = spareWorker || newLightWorker();
  spareWorker = null;
  return worker;
}
/** True once `texture` is on the GPU as it stands here, so changed texels can follow on their own. */
export function textureLive(renderer, texture) {
  if (!renderer?.properties?.has?.(texture) || typeof renderer.state?.bindTexture !== 'function') return false;
  const { __version, __webglTexture } = renderer.properties.get(texture);
  return !!__webglTexture && __version === texture.version;
}

/**
 * Bind a live texture for texSubImage calls with tightly packed bytes. Straight
 * to GL: three's own partial uploads (copyTextureToTexture, update ranges) first
 * ask the GPU process for its unpack state and wait for the answer, up to 60 ms.
 */
export function bindForUpload(renderer, texture, target) {
  const gl = renderer.getContext();
  renderer.state.bindTexture(gl[target], renderer.properties.get(texture).__webglTexture);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  return gl;
}

export class VoxelLightVolume {
  /**
   * @param getBlock live voxel getter (x,y,z)->id
   * @param {{sx:number,sy:number,sz:number}} dims map extents
   * @param {{sunDir?:THREE.Vector3, emitters?:()=>Array<{x,y,z,level,hue}>, cell?:number,
   *   renderer?:THREE.WebGLRenderer, worker?:boolean, voxels?:()=>({blocks:Uint8Array,dimensions:object}|null),
   *   shapeAt?:Function}} options
   *   cell is the light cell edge in voxels (1 on arena maps); renderer enables sub-box
   *   texture uploads for patches; voxels returns the raw y/z/x array behind getBlock
   *   (or null), which lets the async bake classify in its worker as well.
   *   shapeAt returns the Shape of a shaped cell (one-voxel grids only; large
   *   worlds classify at their coarse cell size and ignore shapes).
   */
  constructor(getBlock, dims, {
    sunDir = new THREE.Vector3(60, 90, 20).normalize(), emitters = () => [], cell = 1, renderer = null, worker = true,
    voxels = null, shapeAt = null,
  } = {}) {
    if (!Number.isInteger(cell) || cell < 1) throw new RangeError('VoxelLightVolume cell must be a positive integer');
    this.getBlock = getBlock;
    this.shapeAt = shapeAt;
    this.dims = { sx: dims.sx, sy: dims.sy, sz: dims.sz };
    this.cell = cell;
    this.W = Math.ceil(dims.sx / cell); this.H = Math.ceil(dims.sy / cell); this.D = Math.ceil(dims.sz / cell);
    this.N = this.W * this.H * this.D;
    this.extraEmitters = emitters;
    this.renderer = renderer;
    this.useWorker = worker;
    this.voxelSource = typeof voxels === 'function' ? voxels : null;
    const dir = sunDir.clone().normalize();
    // Guard against a sun at the horizon: the sweep walks one layer per step.
    // The shear is a ratio, so it is the same in voxels and in light cells.
    this.shearX = dir.x / Math.max(dir.y, 0.35);
    this.shearZ = dir.z / Math.max(dir.y, 0.35);
    this.state = null;
    this.data = new Uint8Array(this.N * 4);
    this.texture = new THREE.Data3DTexture(this.data, this.W, this.H, this.D);
    this.texture.format = THREE.RGBAFormat;
    this.texture.type = THREE.UnsignedByteType;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.wrapS = this.texture.wrapT = this.texture.wrapR = THREE.ClampToEdgeWrapping;
    this.texture.unpackAlignment = 1;
    this.texture.name = 'voxel-light';
    // Changed cells by neighbourhood: [{x0,x1,y1,z0,z1,columns:Set of sheared sun columns}] or null.
    this.pending = null;
    this.lastUpload = -Infinity;
    this.uploads = 0;
    this.partialUploads = 0;
    this.built = false;
    this.disposed = false;
    this._worker = null;
    this._workerReject = null;
    // The bake worker of a large world stays: it owns the light state and relights around edits.
    this._live = null;
    this._edits = null;          // cells, classes and emitters changed since the last patch
    this._patches = new Map();   // patch id -> resolve
    this._touched = new Map();   // scratch of applyDeltas: cell -> an emitter was placed
    this._patchId = 0;
    this.buildMs = 0; this.classifyMs = 0; this.bakeMs = 0; this.bakeMode = null;
  }

  /** World extent covered by the light cells (the voxelLightSize uniform). */
  get extent() { return [this.W * this.cell, this.H * this.cell, this.D * this.cell]; }

  index(x, y, z) { return x + this.W * (y + this.H * z); }

  // ------------------------------------------------------------ classify
  /**
   * Class byte of one light cell from its voxels (classifyLightCell in
   * voxel-light-worker.js). Records voxel emitters.
   */
  classifyCell(cx, cy, cz, emitters) {
    return classifyLightCell(this, cx, cy, cz, emitters);
  }

  /** Classify light-cell slabs [cz0, cz1); returns the number of cells written. */
  classifyRows(cz0, cz1) {
    const s = this.state;
    return classifyLightRows(this, s.cls, s.emitters, cz0, cz1);
  }

  ensureState() {
    if (this.state) return this.state;
    this.state = createLightState({
      W: this.W, H: this.H, D: this.D, cell: this.cell, shearX: this.shearX, shearZ: this.shearZ, data: this.data,
    });
    return this.state;
  }

  /** Map lamps (voxel coordinates) as light-cell emitters. */
  extraCells() {
    const out = [];
    for (const light of this.extraEmitters?.() || []) {
      out.push({ x: Math.floor(light.x / this.cell), y: Math.floor(light.y / this.cell),
        z: Math.floor(light.z / this.cell), level: light.level, hue: light.hue });
    }
    return out;
  }

  /** Full synchronous bake. Returns elapsed milliseconds. */
  build() {
    const started = now();
    const s = this.ensureState();
    this.classifyRows(0, this.D);
    const classified = now();
    s.extra = this.extraCells();
    bakeLightState(s);
    this.finishBuild(started, classified, 'main');
    return this.buildMs;
  }

  /**
   * Bake without blocking the page: classify in slabs between `yieldControl`
   * calls, then flood and sweep in a module worker. Falls back to the main
   * thread where workers are unavailable (Node, old browsers) or fail.
   */
  async buildAsync({ yieldControl = null, isActive = () => true, sliceMs = 24, classifyInWorker = true } = {}) {
    const started = now();
    const s = this.ensureState();
    // Classify in the worker from a copy of the raw voxels when the store
    // exposes them: the main thread only pays the copy. Changes after the
    // copy replay as late cells (applyDeltas) like during any async bake.
    const voxels = classifyInWorker && this.useWorker && typeof Worker === 'function' ? this.rawVoxels() : null;
    if (voxels) {
      try {
        s.extra = this.extraCells();
        await this.bakeInWorker(s, voxels.slice());
        if (this.disposed) return this.buildMs;
        this.finishBuild(started, started, 'worker-classify');
        return this.buildMs;
      } catch (error) {
        if (this.disposed) return this.buildMs;
        console.warn('[vb] light classify worker failed; classifying on the main thread', error);
        this.state = null;
        this.data = new Uint8Array(this.N * 4);
        this.texture.image.data = this.data;
        return this.buildAsync({ yieldControl, isActive, sliceMs, classifyInWorker: false });
      }
    }
    if (!await this.classifySliced({ yieldControl, isActive, sliceMs })) return this.buildMs;
    const classified = now();
    s.extra = this.extraCells();
    let mode = 'main';
    if (this.useWorker && typeof Worker === 'function') {
      try {
        await this.bakeInWorker(s);
        mode = 'worker';
      } catch (error) {
        if (this.disposed) return this.buildMs;
        console.warn('[vb] light bake worker failed; baking on the main thread', error);
        // The transferred arrays are gone with the worker: start the grid over.
        this.state = null;
        this.data = new Uint8Array(this.N * 4);
        this.texture.image.data = this.data;
        const retry = this.ensureState();
        if (!await this.classifySliced({ yieldControl, isActive, sliceMs })) return this.buildMs;
        retry.extra = this.extraCells();
        bakeLightState(retry);
      }
    } else {
      bakeLightState(s);
    }
    if (this.disposed) return this.buildMs;
    this.finishBuild(started, classified, mode);
    return this.buildMs;
  }

  /** Classify every slab, yielding between slices; false when the bake was abandoned. */
  async classifySliced({ yieldControl = null, isActive = () => true, sliceMs = 24 } = {}) {
    let slice = now();
    for (let cz = 0; cz < this.D; cz++) {
      this.classifyRows(cz, cz + 1);
      if (yieldControl && now() - slice > sliceMs) {
        await yieldControl();
        if (!isActive() || this.disposed) return false;
        slice = now();
      }
    }
    return true;
  }

  /** The raw voxel array behind getBlock when the store exposes one of this volume's extent. */
  rawVoxels() {
    let source = null;
    try { source = this.voxelSource?.() || null; } catch { source = null; }
    const { sx, sy, sz } = this.dims;
    const d = source?.dimensions;
    return source?.blocks instanceof Uint8Array && source.blocks.length === sx * sy * sz
      && d?.sx === sx && d?.sy === sy && d?.sz === sz ? source.blocks : null;
  }

  /** Bake `s` in a module worker; with `blocks` (a disposable copy) the worker classifies too. */
  bakeInWorker(s, blocks = null) {
    if (this.disposed) return Promise.reject(new Error('light volume disposed'));
    let postedAt = performance.timeOrigin + performance.now();
    return new Promise((resolve, reject) => {
      let worker;
      try {
        worker = takeLightWorker();
      } catch (error) { reject(error); return; }
      let settled = false;
      const finish = (error, message) => {
        if (settled) return;
        settled = true;
        if (this._worker === worker) {
          this._worker = null;
          this._workerReject = null;
        }
        if (error || this.disposed) {
          worker.terminate();
          reject(error || new Error('light volume disposed'));
          return;
        }
        // Classes and texture bytes come back as copies; the levels stay in the worker.
        s.cls = message.cls; s.data = message.data;
        s.sky = s.sun = s.block = s.hue = s.queue = null;
        this._live = worker;
        this._edits = { cells: [], classes: [], emitters: [] };
        worker.onmessage = ({ data }) => (data?.type === 'patched' ? this.applyPatch(data)
          : this.relightOnMain(new Error(data?.message || 'light patch failed')));
        worker.onerror = (event) => { event.preventDefault?.(); this.relightOnMain(new Error(event.message || 'light worker error')); };
        if (Array.isArray(message.emitters)) s.emitters = new Map(message.emitters);
        this.data = message.data;
        this.texture.image.data = message.data;
        this.workerMs = message.ms;
        this.workerClassifyMs = message.classifyMs ?? 0;
        // Start-up (post to first worker work) and reply (worker done to here) latency.
        if (Number.isFinite(message.startedAt)) {
          const at = performance.timeOrigin + performance.now();
          this.workerStartMs = message.startedAt - postedAt;
          this.workerReplyMs = at - message.finishedAt;
        }
        resolve();
      };
      this._worker = worker;
      this._workerReject = (error) => finish(error);
      worker.onmessage = (event) => {
        if (event.data?.type === 'baked') finish(null, event.data);
        else finish(new Error(event.data?.message || 'light bake failed'));
      };
      worker.onerror = (event) => { event.preventDefault?.(); finish(new Error(event.message || 'light worker error')); };
      const state = { W: s.W, H: s.H, D: s.D, cell: s.cell, shearX: s.shearX, shearZ: s.shearZ,
        cls: s.cls, data: s.data, emitters: [...s.emitters], extra: s.extra };
      // Transfer the class grid and texture bytes: nothing is copied twice.
      const voxels = blocks ? { blocks, sx: this.dims.sx, sy: this.dims.sy, sz: this.dims.sz } : null;
      postedAt = performance.timeOrigin + performance.now();
      try {
        worker.postMessage({ type: 'bake', id: 1, keep: true, state, ...(voxels ? { voxels } : {}) },
          blocks ? [s.cls.buffer, s.data.buffer, blocks.buffer] : [s.cls.buffer, s.data.buffer]);
        s.cls = null; s.data = null;
      } catch (error) {
        finish(error);
      }
    });
  }

  finishBuild(started, classified, mode) {
    this.texture.needsUpdate = true;
    this.built = true;
    const done = now();
    this.classifyMs = classified - started;
    this.bakeMs = done - classified;
    this.buildMs = done - started;
    this.bakeMode = mode;
    this.lateReplayed = this.replayLateCells();
  }

  // --------------------------------------------------------------- deltas
  /**
   * Record changed voxels; the rebuild runs in update() on a short cadence.
   * Deltas that land while a bake is still running (a live match keeps
   * destroying blocks during the async large-world bake) are kept and
   * replayed once the bake finishes: a cell classified before its change would
   * otherwise keep stale light for the rest of the match.
   */
  applyDeltas(deltas) {
    if (this.disposed) return;
    const { cell } = this;
    const { sx, sy, sz } = this.dims;
    const late = !this.built || !this.state;
    // A crater touches the same coarse cell many times: classify each one once.
    const touched = this._touched;
    for (const d of deltas) {
      const { x, y, z } = d;
      if (x < 0 || z < 0 || y < 0 || x >= sx || z >= sz || y >= sy) continue;
      const i = this.index(Math.floor(x / cell), Math.floor(y / cell), Math.floor(z / cell));
      if (late) (this.lateCells ||= new Set()).add(i);
      else touched.set(i, EMITTERS.has(d.v) || touched.get(i) === true);
    }
    const { W, H } = this;
    for (const [i, emitter] of touched) this.reclassifyCell(i % W, ((i / W) | 0) % H, (i / (W * H)) | 0, emitter);
    touched.clear();
  }

  /** Re-derive one light cell from the live voxels; queue its region and sun column when it changed. */
  reclassifyCell(cx, cy, cz, emitterTouched = false) {
    const s = this.state;
    const i = this.index(cx, cy, cz);
    const hadEmitter = s.emitters.has(i);
    const previous = s.emitters.get(i);
    const next = this.classifyCell(cx, cy, cz, s.emitters);
    const emitterChanged = hadEmitter !== s.emitters.has(i) || previous !== s.emitters.get(i) || emitterTouched;
    if (next === s.cls[i] && !emitterChanged) return false;
    s.cls[i] = next;
    if (this._live) {
      this._edits.cells.push(i);
      this._edits.classes.push(next);
      if (emitterChanged) this._edits.emitters.push([i, s.emitters.get(i) ?? -1]);
    }
    const [u, w] = sunColumnOf(this, cx, cy, cz);
    this.markPending(cx, cy, cz).columns.add((u + 32768) * 65536 + w + 32768);
    return true;
  }

  /** Replay cells changed during the bake against the finished state (next update() patches them). */
  replayLateCells() {
    const late = this.lateCells;
    this.lateCells = null;
    if (!late?.size || !this.state) return 0;
    const { W, H } = this;
    let changed = 0;
    for (const i of late) {
      const cx = i % W, cy = ((i / W) | 0) % H, cz = (i / (W * H)) | 0;
      if (this.reclassifyCell(cx, cy, cz)) changed++;
    }
    return changed;
  }

  /** The cluster of pending changes a cell belongs to, grown around it. */
  markPending(cx, cy, cz) {
    const near = lightReach(this.cell);
    const pending = this.pending ||= [];
    let c = null;
    for (const p of pending) {
      if (cx >= p.x0 - near && cx <= p.x1 + near && cz >= p.z0 - near && cz <= p.z1 + near) { c = p; break; }
    }
    if (!c) pending.push(c = { x0: cx, x1: cx, y1: cy, z0: cz, z1: cz, columns: new Set() });
    c.x0 = Math.min(c.x0, cx); c.x1 = Math.max(c.x1, cx);
    c.z0 = Math.min(c.z0, cz); c.z1 = Math.max(c.z1, cz);
    c.y1 = Math.max(c.y1, cy);
    return c;
  }

  /** Emitters outside the voxel data (map lamps) changed: rebuild their neighbourhood. */
  touchEmitters(cells) {
    const { cell } = this;
    for (const { x, y, z } of cells) this.markPending(Math.floor(x / cell), Math.floor(y / cell), Math.floor(z / cell));
  }

  /**
   * Drain pending changes at most every `intervalMs`; returns true when a
   * relight started. Big blasts fold into one rebuild.
   */
  update(nowMs, intervalMs = byLoad(120, 160, 240, 320)) {
    if (!this.pending || this._patches.size) return false;
    if (nowMs - this.lastUpload < intervalMs) return false;
    this.flush();
    this.lastUpload = nowMs;
    return true;
  }

  /** Relight the pending changes now; in the worker, where it holds the state (then a promise). */
  flush() {
    const s = this.state;
    if (!s || !this.pending) { this.pending = null; return null; }
    const clusters = mergeLightClusters(this.pending.map(c => ({ ...c, columns: [...c.columns] })), this.cell);
    for (const c of clusters) c.columns = Int32Array.from(c.columns.flatMap(key => [Math.floor(key / 65536) - 32768, key % 65536 - 32768]));
    this.pending = null;
    s.extra = this.extraCells();
    if (this._live) {
      const { cells, classes, emitters } = this._edits;
      this._edits = { cells: [], classes: [], emitters: [] };
      const id = ++this._patchId;
      const done = new Promise(resolve => this._patches.set(id, resolve));
      this._live.postMessage({ type: 'patch', id, cells: Int32Array.from(cells), classes: Uint8Array.from(classes), emitters, extra: s.extra, clusters });
      return done;
    }
    const boxes = patchLight(s, clusters);
    const live = this.textureLive();
    for (const box of boxes) if (live) this.upload(box, packLightBox(s, box));
    if (boxes.length) {
      if (!live) this.texture.needsUpdate = true;
      this.uploads++;
    }
    return null;
  }

  /** The worker's answer: the changed texels, for the CPU samples and the GPU. */
  applyPatch({ id, boxes }) {
    if (this.disposed) return;
    const { W, H, data } = this, live = this.textureLive();
    for (const { box, bytes } of boxes) {
      const w = (box.x1 - box.x0 + 1) * 4;
      let from = 0;
      for (let z = box.z0; z <= box.z1; z++) for (let y = box.y0; y <= box.y1; y++, from += w) {
        data.set(bytes.subarray(from, from + w), (box.x0 + W * (y + H * z)) * 4);
      }
      if (live) this.upload(box, bytes);
    }
    if (boxes.length) {
      if (!live) this.texture.needsUpdate = true;
      this.uploads++;
    }
    this._patches.get(id)?.();
    this._patches.delete(id);
  }

  /** The worker died: rebuild the levels here from the classes and go on without it. */
  relightOnMain(error) {
    if (this.disposed || !this._live) return;
    console.warn('[vb] light worker lost; relighting on the main thread', error);
    this._live.terminate();
    this._live = null;
    this._edits = null;
    const { cls, emitters, extra } = this.state;
    this.state = null;
    const s = this.ensureState();
    s.cls = cls; s.emitters = emitters; s.extra = extra;
    bakeLightState(s);
    this.texture.needsUpdate = true;
    for (const done of this._patches.values()) done();
    this._patches.clear();
  }

  /** True once the texture is on the GPU as it stands here: from then on only changed boxes go up. */
  textureLive() { return textureLive(this.renderer, this.texture); }

  /** Upload one changed box. */
  upload({ x0, x1, y0, y1, z0, z1 }, bytes) {
    const gl = bindForUpload(this.renderer, this.texture, 'TEXTURE_3D');
    gl.texSubImage3D(gl.TEXTURE_3D, 0, x0, y0, z0, x1 - x0 + 1, y1 - y0 + 1, z1 - z0 + 1, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
    this.partialUploads++;
  }

  /** Trilinear CPU sample for props, avatars and the viewmodel: {sky,sun,block,hue} 0..1. */
  sample(x, y, z, out = { sky: 1, sun: 1, block: 0, hue: 0 }) {
    if (this.disposed || !this.built || !this.data) { out.sky = 1; out.sun = 1; out.block = 0; out.hue = 0; return out; }
    const { W, H, D, data, cell } = this;
    const fx = Math.max(0, Math.min(W - 1.001, x / cell - 0.5));
    const fy = Math.max(0, Math.min(H - 1.001, y / cell - 0.5));
    const fz = Math.max(0, Math.min(D - 1.001, z / cell - 0.5));
    // Above the volume there is only open sky.
    if (y >= H * cell) { out.sky = 1; out.sun = 1; out.block = 0; out.hue = 0; return out; }
    const x0 = fx | 0, y0 = fy | 0, z0 = fz | 0;
    const tx = fx - x0, ty = fy - y0, tz = fz - z0;
    let sky = 0, sun = 0, block = 0, hue = 0, hueWeight = 0;
    for (let c = 0; c < 8; c++) {
      const dx = c & 1, dy = (c >> 1) & 1, dz = c >> 2;
      const wgt = (dx ? tx : 1 - tx) * (dy ? ty : 1 - ty) * (dz ? tz : 1 - tz);
      const o = ((x0 + dx) + W * ((y0 + dy) + H * (z0 + dz))) * 4;
      sky += data[o] * wgt; sun += data[o + 1] * wgt; block += data[o + 2] * wgt;
      hue += data[o + 3] * data[o + 2] * wgt; hueWeight += data[o + 2] * wgt;
    }
    out.sky = sky / 255; out.sun = sun / 255; out.block = block / 255;
    out.hue = hueWeight > 0 ? hue / hueWeight / 255 : 0;
    return out;
  }

  get stats() {
    return { cell: this.cell, cells: [this.W, this.H, this.D], bytes: this.N * 4, built: this.built,
      buildMs: this.buildMs, classifyMs: this.classifyMs, bakeMs: this.bakeMs, mode: this.bakeMode,
      uploads: this.uploads, partialUploads: this.partialUploads, lateReplayed: this.lateReplayed || 0 };
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this._workerReject?.(new Error('light volume disposed'));
    this._worker = null;
    this._workerReject = null;
    this._live?.terminate();
    this._live = null;
    for (const done of this._patches.values()) done();
    this._patches.clear();
    this.texture.dispose();
    this.state = null;
    this.data = null;
    this.pending = null;
    this.lateCells = null;
    this.voxelSource = null;
  }
}

export class OutdoorLightVolume {
  constructor() {
    this.W = this.H = this.D = 1;
    this.data = new Uint8Array([255, 255, 0, 0]);
    this.texture = new THREE.Data3DTexture(this.data, 1, 1, 1);
    this.texture.needsUpdate = true;
    this.built = false;
  }
  build() { this.built = true; return 0; }
  applyDeltas() {}
  touchEmitters() {}
  update() {}
  flush() {}
  sample(x, y, z, out = {}) { out.sky = out.sun = 1; out.block = out.hue = 0; return out; }
  dispose() { this.texture.dispose(); }
}

// ------------------------------------------------------------------ shaders

/** Shared uniforms; a 1-cell full-sky texture stands in until a volume binds. */
export function createVoxelLightUniforms() {
  const fallback = new THREE.Data3DTexture(new Uint8Array([255, 255, 0, 0]), 1, 1, 1);
  fallback.needsUpdate = true;
  return {
    voxelLightMap: { value: fallback },
    voxelLightSize: { value: new THREE.Vector3(1, 1, 1) },
    // x: sky floor, y: sky falloff base, z: block light strength, w: sun shadow strength
    voxelLightParams: { value: new THREE.Vector4(0.5, 0.93, 1.6, 1) },
    // Extra exposure an enclosed viewpoint gives indirect light (0: none).
    voxelLightView: { value: 0 },
    // 1 when the terrain casts into the sun's shadow map (High/Ultra).
    voxelSunMap: { value: 0 },
    _fallback: fallback,
  };
}

/**
 * Static eye adaptation for tiers without it (LDR: no float luminance). From
 * inside a fully enclosed spot, indirect light gains up to this share on top;
 * the gain follows the sky level at the camera, so the whole view brightens
 * together and occlusion contrast inside the frame is kept.
 */
export const LDR_VIEW_EXPOSURE = 0.9;

/**
 * shadow < 1 lets a little sun through baked shadows: shade reads as depth,
 * never as a black hole a player can hide in. `adaptation: false` (tiers
 * without eye adaptation) turns on LDR_VIEW_EXPOSURE; uniform values only.
 */
export function bindVoxelLightVolume(uniforms, volume, {
  minSky = 0.5, falloff = 0.93, blockStrength = 1.6, shadow = 0.75, adaptation = true,
} = {}) {
  uniforms.voxelLightMap.value = volume.texture;
  // Texture cells x cell size: the world extent the volume covers. A coarse
  // large-world volume differs from an arena volume only in this uniform.
  const [ex, ey, ez] = volume.extent || [volume.W, volume.H, volume.D];
  uniforms.voxelLightSize.value.set(ex, ey, ez);
  uniforms.voxelLightParams.value.set(minSky, falloff, blockStrength, shadow);
  if (uniforms.voxelLightView) uniforms.voxelLightView.value = 0;
  uniforms._viewExposureMax = adaptation ? 0 : LDR_VIEW_EXPOSURE;
}

const _viewSample = { sky: 1, sun: 1, block: 0, hue: 0 };
/**
 * Ease the LDR view exposure towards the sky openness at the camera: about a
 * third of a second to adapt, dt 0 snaps (captures, first frame).
 */
export function updateViewExposure(uniforms, volume, position, dt) {
  const max = uniforms._viewExposureMax || 0;
  if (!uniforms.voxelLightView || !max || !volume?.built || !position) return;
  const open = volume.sample(position.x, position.y, position.z, _viewSample).sky;
  const t = Math.max(0, Math.min(1, (open - 0.3) / 0.65));
  const target = max * (1 - t * t * (3 - 2 * t));
  const k = dt > 0 ? 1 - Math.exp(-dt * 3) : 1;
  uniforms.voxelLightView.value += (target - uniforms.voxelLightView.value) * k;
}

export const VOXEL_LIGHT_PARS = /* glsl */ `
uniform highp sampler3D voxelLightMap;
uniform vec3 voxelLightSize;
uniform vec4 voxelLightParams;
uniform float voxelLightView;
uniform float voxelSunMap;
// 0..1 share of this fragment's sun shadow the shadow map decides: 1 inside
// the box that follows the viewer, fading to the baked sun at its rim and
// beyond. Takes the sun's shadow coordinate.
float voxelSunCover( vec4 coord ) {
  if ( voxelSunMap <= 0.0 ) return 0.0;
  vec3 c = coord.xyz / coord.w;
  vec2 rim = min( c.xy, 1.0 - c.xy );
  return voxelSunMap * smoothstep( 0.0, 0.07, min( rim.x, rim.y ) ) * step( c.z, 1.0 );
}
// Extra exposure of the current viewpoint, 0 in the open. The CPU samples the
// sky level at the camera and eases it (updateViewExposure), so walking
// through a doorway brightens over a moment instead of popping.
float voxelViewExposure() {
  return 1.0 + max(voxelLightView, 0.0);
}
vec3 voxelBlockColor(float hue) {
  vec3 c = mix(vec3(0.55, 0.9, 1.0), vec3(1.0, 0.82, 0.58), smoothstep(0.0, 0.33, hue));
  c = mix(c, vec3(1.0, 0.5, 0.16), smoothstep(0.4, 0.66, hue));
  return mix(c, vec3(0.7, 0.34, 1.0), smoothstep(0.7, 1.0, hue));
}
// x: sky multiplier on indirect light, y: sun visibility, rgb block light in zw->
struct VoxelLight { float sky; float open; float sun; vec3 block; };
VoxelLight voxelLightAt(vec3 worldPos, vec3 worldNormal) {
  vec3 p = (worldPos + worldNormal * 0.5) / voxelLightSize;
  vec4 L = texture(voxelLightMap, p);
  // Beyond the map's sides or above its top there is only open sky.
  float outside = step(1.0, p.y) + step(p.x, 0.0) + step(1.0, p.x) + step(p.z, 0.0) + step(1.0, p.z);
  L.rg = mix(L.rg, vec2(1.0), min(outside, 1.0));
  VoxelLight light;
  light.open = L.r;
  light.sky = max(voxelLightParams.x, pow(voxelLightParams.y, 15.0 * (1.0 - L.r)));
  // The trilinear cell edge is steepened: shade starts at a readable line
  // instead of smearing over a whole voxel.
  light.sun = mix(1.0, smoothstep(0.12, 0.88, L.g), voxelLightParams.w);
  // Squared falloff keeps lamps tight: a pool of light, not a flat wash.
  light.block = voxelBlockColor(L.a) * L.b * L.b * voxelLightParams.z;
  return light;
}
`;

/** Inserted just before lights_fragment_begin; expects vVoxelWorld/vVoxelNormal. */
export const VOXEL_LIGHT_SAMPLE = /* glsl */ `
VoxelLight voxelLight = voxelLightAt(vVoxelWorld, normalize(vVoxelNormal));
`;

/**
 * lights_fragment_begin with the sun (the only directional light) shadowed.
 * Baked sun and shadow map combine as min(), not a product: an avatar's shadow
 * inside a building's shade must not darken it twice (color * sun *
 * min(1, map / sun) == color * min(sun, map)). Where the terrain itself casts
 * into the map (voxelSunMap), the map alone decides inside its box: its edges
 * are exact, and the cell-sized baked shadow would only add a second fringe.
 */
export function voxelLightsFragmentBegin() {
  const chunk = THREE.ShaderChunk.lights_fragment_begin;
  const hook = 'getDirectionalLightInfo( directionalLight, directLight );';
  const dirShadow = 'getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] )';
  const gate = `( directLight.visible && receiveShadow ) ? ${dirShadow}`;
  if (!chunk.includes(hook) || !chunk.includes(gate)) throw new Error('voxel-light: lights_fragment_begin hook missing');
  const patched = chunk.replace(hook, `${hook}
		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )
		voxelCover = receiveShadow ? voxelSunCover( vDirectionalShadowCoord[ i ] ) : 0.0;
		#endif
		voxelBaked = mix( voxelLight.sun, 1.0, voxelCover );
		directLight.color *= voxelBaked;`)
    // A face turned away from the sun gets no direct light, so it skips the
    // 16-tap map lookup.
    .replace(gate, `( directLight.visible && receiveShadow && dot( geometryNormal, directLight.direction ) > 0.0 ) ? min( 1.0, ${dirShadow} / max( voxelBaked, 0.05 ) )`);
  // Declared outside the unrolled loop, so preview scenes with a second
  // directional light do not declare them twice.
  return `float voxelCover = 0.0;\nfloat voxelBaked = 1.0;\n${patched}`;
}

/**
 * Replaces aomap_fragment: sky (and, without eye adaptation, the viewpoint's
 * exposure) scales indirect light, block light adds to it.
 */
export const VOXEL_LIGHT_MODULATE = /* glsl */ `
#include <aomap_fragment>
#if NUM_HEMI_LIGHTS > 0
  // Enclosed space has no sky above and no ground below: the hemisphere gives
  // way to a neutral bounce as the sky closes. The bounce keeps a Minecraft-
  // style cue by world normal, relative to the hemisphere's mean: floors catch
  // the light that enters through the openings (4.2), walls much less (0.83),
  // ceilings least (0.62), with the mesher's FACE_SHADE on top. A fifth of the
  // hemisphere always stays; minSky (voxelLight.sky) sets the room floor.
  vec3 voxelHemiAvg = ( hemisphereLights[ 0 ].skyColor + hemisphereLights[ 0 ].groundColor ) * 0.5;
  float voxelUp = normalize( vVoxelNormal ).y;
  float voxelFace = mix( 0.83, voxelUp > 0.0 ? 4.2 : 0.62, abs( voxelUp ) );
  vec3 voxelBounce = BRDF_Lambert( diffuseColor.rgb )
    * ( dot( voxelHemiAvg, vec3( 0.2126, 0.7152, 0.0722 ) ) * voxelFace );
  reflectedLight.indirectDiffuse = mix( voxelBounce, reflectedLight.indirectDiffuse, max( 0.2, smoothstep( 0.35, 1.0, voxelLight.open ) ) );
#endif
float voxelExposure = voxelViewExposure();
reflectedLight.indirectDiffuse *= voxelLight.sky * voxelExposure;
reflectedLight.indirectSpecular *= voxelLight.sky * voxelExposure;
reflectedLight.indirectDiffuse += BRDF_Lambert( diffuseColor.rgb ) * voxelLight.block;
`;

/**
 * Opt a stock Lambert/Standard material into the light volume. World position
 * and normal come from the model (and instance) matrices, so props, bastion
 * structures and details share the terrain's shadows and sky occlusion.
 */
export function patchVoxelLitMaterial(material, uniforms, key = 'voxel-lit') {
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    previous?.call(material, shader, renderer);
    Object.assign(shader.uniforms, {
      voxelLightMap: uniforms.voxelLightMap,
      voxelLightSize: uniforms.voxelLightSize,
      voxelLightParams: uniforms.voxelLightParams,
      voxelLightView: uniforms.voxelLightView,
      voxelSunMap: uniforms.voxelSunMap,
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vVoxelWorld;\nvarying vec3 vVoxelNormal;')
      .replace('#include <project_vertex>', `#include <project_vertex>
  vec4 voxelWorld = vec4( transformed, 1.0 );
  vec3 voxelNormal = objectNormal;
  #ifdef USE_INSTANCING
    voxelWorld = instanceMatrix * voxelWorld;
    voxelNormal = mat3( instanceMatrix ) * voxelNormal;
  #endif
  voxelWorld = modelMatrix * voxelWorld;
  vVoxelWorld = voxelWorld.xyz;
  vVoxelNormal = normalize( mat3( modelMatrix ) * voxelNormal );`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vVoxelWorld;\nvarying vec3 vVoxelNormal;\n${VOXEL_LIGHT_PARS}`)
      .replace('#include <lights_fragment_begin>', `${VOXEL_LIGHT_SAMPLE}\n${voxelLightsFragmentBegin()}`)
      .replace('#include <aomap_fragment>', VOXEL_LIGHT_MODULATE);
  };
  const previousKey = material.customProgramCacheKey?.bind(material);
  material.customProgramCacheKey = () => `${previousKey ? previousKey() : ''}|${key}`;
  material.needsUpdate = true;
  return material;
}
