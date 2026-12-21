// Ways the flow field does not lead: around the post to its flank, through a fresh breach, toward a
// marksman. A* over the cells of a finished flow field (nav.js), one search at a time and a bounded
// number of cells per step, so a search never shows up in the tick.
import { findFloor } from '../nav.js';

const BLOCKED = 1e8;
const DX = [1, -1, 0, 0, 1, 1, -1, -1], DZ = [0, 0, 1, -1, 1, -1, 1, -1], STEP = [10, 10, 10, 10, 14, 14, 14, 14];
/** Blocks a body on foot steps up and drops per metre, its head room, and what it may climb between two cells (2 m). */
const STEP_UP = 1, DROP = 4, CLEAR = 2, UP = 2;

export const PATH = Object.freeze({
  /** Cells looked at per step, and at most per search. */
  budget: 120, most: 3200,
  /** A cell right at `avoid` costs this many times more, falling to nothing at its radius. */
  dread: 5,
  queue: 6,
});

export class PathFinder {
  constructor(structures) {
    this.structures = structures;
    this.queue = [];
    this.job = null;
    this.size = 0;
    this.serial = 0;
    this.ids = [];
    this.keys = [];
  }

  reset() {
    this.queue.length = 0;
    this.job = null;
  }

  /**
   * Search a way over `field` from `from` to `to` ({x, z}). avoid: { x, z, r } | null.
   * Returns the job: `done` once it is over, `path` then an array of [x, z], or null when there is no way.
   */
  request(field, from, to, avoid = null) {
    const job = { field, start: field.index(from.x, from.z), goal: field.index(to.x, to.z), avoid, done: false, path: null, cells: 0 };
    if (job.start < 0 || job.goal < 0 || this.queue.length >= PATH.queue || !this._open(field, job.goal)) job.done = true;
    else this.queue.push(job);
    return job;
  }

  step(budget = PATH.budget) {
    if (!this.job) {
      while (this.queue.length && this.queue[0].done) this.queue.shift();
      if (!this.queue.length) return;
      this._begin(this.queue.shift());
    }
    if (this.job.done) { this.job = null; return; }
    this._expand(budget);
  }

  _begin(job) {
    const n = job.field.cost.length;
    if (this.size !== n) {
      this.size = n;
      this.g = new Float32Array(n);
      this.from = new Int32Array(n);
      this.seen = new Int32Array(n);
      this.shut = new Int32Array(n);
      this.serial = 0;
    }
    this.serial++;
    this.job = job;
    this.ids.length = this.keys.length = 0;
    this.g[job.start] = 0;
    this.from[job.start] = -1;
    this.seen[job.start] = this.serial;
    this._push(job.start, 0);
  }

  _open(field, id) {
    if (!(field.cost[id] < BLOCKED)) return false;
    const w = field.w, x = field.x0 + (id % w) * 2 + 1, z = field.z0 + Math.floor(id / w) * 2 + 1;
    const all = this.structures();
    return !all || !all.blockingAt(x, z);
  }

  _expand(budget) {
    const { job, serial, g, from, seen, shut } = this, { field, goal, avoid } = job, w = field.w, d = field.d;
    const gi = goal % w, gj = (goal - gi) / w, all = this.structures();
    for (let n = 0; n < budget; n++) {
      if (!this.ids.length || ++job.cells > PATH.most) { this._finish(null); return; }
      const id = this._pop();
      if (shut[id] === serial) continue;
      shut[id] = serial;
      if (id === goal) { this._finish(id); return; }
      const i = id % w, j = (id - i) / w, h = field.height[id];
      for (let k = 0; k < 8; k++) {
        const ni = i + DX[k], nj = j + DZ[k];
        if (ni < 0 || nj < 0 || ni >= w || nj >= d) continue;
        const nid = nj * w + ni;
        if (shut[nid] === serial || !(field.cost[nid] < BLOCKED)) continue;
        const rise = field.height[nid] - h;
        if (rise > UP || rise < -DROP) continue;
        // A diagonal step needs both corners: no squeezing past the edge of a wall.
        if (k > 3 && (!(field.cost[j * w + ni] < BLOCKED) || !(field.cost[nj * w + i] < BLOCKED))) continue;
        const x = field.x0 + ni * 2 + 1, z = field.z0 + nj * 2 + 1;
        if (all && (all.blockingAt(x, z) || all.blockingAt(x - DX[k], z - DZ[k]))) continue;
        // The field was grown toward the post: this way round the metre in between has to be walked too.
        const mid = findFloor(field.solid, x - DX[k], z - DZ[k], h, STEP_UP, DROP, CLEAR);
        if (mid < 0 || field.height[nid] - mid > STEP_UP) continue;
        let cost = STEP[k];
        if (avoid) {
          const off = Math.hypot(x - avoid.x, z - avoid.z);
          if (off < avoid.r) cost *= 1 + PATH.dread * (1 - off / avoid.r);
        }
        const to = g[id] + cost;
        if (seen[nid] === serial && g[nid] <= to) continue;
        g[nid] = to;
        from[nid] = id;
        seen[nid] = serial;
        const ax = Math.abs(gi - ni), az = Math.abs(gj - nj);
        this._push(nid, to + 10 * Math.max(ax, az) + 4 * Math.min(ax, az));
      }
    }
  }

  _finish(id) {
    const job = this.job, field = job.field;
    this.job = null;
    job.done = true;
    if (id === null) return;
    const path = [];
    for (let k = id; k >= 0; k = this.from[k]) path.push([field.x0 + (k % field.w) * 2 + 1.5, field.z0 + Math.floor(k / field.w) * 2 + 1.5]);
    job.path = path.reverse();
  }

  _push(id, key) {
    const { ids, keys } = this;
    let i = ids.length;
    ids.push(id); keys.push(key);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] <= key) break;
      ids[i] = ids[p]; keys[i] = keys[p]; i = p;
    }
    ids[i] = id; keys[i] = key;
  }

  _pop() {
    const { ids, keys } = this, top = ids[0], id = ids.pop(), key = keys.pop(), n = ids.length;
    if (n) {
      let i = 0;
      for (;;) {
        let c = i * 2 + 1;
        if (c >= n) break;
        if (c + 1 < n && keys[c + 1] < keys[c]) c++;
        if (keys[c] >= key) break;
        ids[i] = ids[c]; keys[i] = keys[c]; i = c;
      }
      ids[i] = id; keys[i] = key;
    }
    return top;
  }
}
