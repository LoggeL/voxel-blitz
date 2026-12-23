import { load } from '../engine/load-level.js';

const RING = 4096; // about a minute at 60 FPS, several at 10
const BLOCK_MS = 10_000;
const SETTLE_MS = 5000; // joining still streams and compiles
const PAUSE_MS = 2000; // a longer gap is a hidden tab or a new match, not a frame

const finite = (n) => typeof n === 'number' && Number.isFinite(n);
const mean = (sum, n) => (n ? sum / n : null);

/**
 * Remembers the last match for the SYSTEM CHECK: every drawn frame costs two array writes, once a second the
 * network numbers are read, and of every ten seconds only the slowest block stays.
 */
export class MatchRecorder {
  constructor() {
    this.gaps = new Float32Array(RING);
    this.begin();
  }

  /** A new match, or a recording that must start now (`settleMs` 0). */
  begin({ settleMs = SETTLE_MS } = {}) {
    this.settleMs = settleMs;
    this.count = 0;
    this.lastAt = null;
    this.settleUntil = null;
    this.total = this._block();
    this.block = this._block();
    this.worst = null;
    this.capFps = 0;
  }

  _block() { return { ms: 0, frames: 0, script: 0, seconds: 0, ping: 0, pings: 0, link: 0, links: 0, queue: 0, queues: 0, snapshots: 0, snapshotSeconds: 0, level: 0, cpuLimit: 0, gpuLimit: 0, nextAt: 0 }; }

  /** After each drawn frame. `scriptMs` is the script time of this frame, `stats` the net client's read model, `cost` the load governor's. */
  frame(atMs, scriptMs, stats, capFps = 0, cost = null) {
    const gap = this.lastAt === null ? 0 : atMs - this.lastAt;
    this.lastAt = atMs;
    if (gap <= 0 || gap > PAUSE_MS) { this.settleUntil = atMs + this.settleMs; this.block = this._block(); return; }
    if (atMs < this.settleUntil) return;
    this.capFps = capFps;
    this.gaps[this.count++ % RING] = gap;
    const block = this.block;
    block.ms += gap; block.frames++; block.script += scriptMs;
    if (atMs >= block.nextAt) { block.nextAt = atMs + 1000; this._second(block, stats, cost); }
    if (block.ms >= BLOCK_MS) this._close();
  }

  _second(block, stats, cost) {
    block.seconds++;
    if (cost?.limit === 'cpu') block.cpuLimit++;
    else if (cost?.limit === 'gpu') block.gpuLimit++;
    block.level = Math.max(block.level, load.level);
    if (!stats) return;
    if (stats.pingMs > 0) { block.ping += stats.pingMs; block.pings++; }
    if (finite(stats.linkMs)) { block.link += stats.linkMs; block.links++; }
    if (finite(stats.queueMs)) { block.queue += stats.queueMs; block.queues++; }
    if (finite(stats.snapshotHz)) { block.snapshots += stats.snapshotHz; block.snapshotSeconds++; }
  }

  _close() {
    const done = this.block;
    for (const key in done) this.total[key] = key === 'level' ? Math.max(this.total.level, done.level) : this.total[key] + done[key];
    if (!this.worst || done.frames / done.ms < this.worst.frames / this.worst.ms) this.worst = done;
    this.block = this._block();
  }

  _read(block) {
    return { fps: block.frames * 1000 / block.ms, scriptMs: mean(block.script, block.frames), pingMs: mean(block.ping, block.pings),
      linkMs: mean(block.link, block.links), queueMs: mean(block.queue, block.queues), snapshotHz: mean(block.snapshots, block.snapshotSeconds), loadLevel: block.level,
      limit: block.cpuLimit + block.gpuLimit < 3 ? null : block.cpuLimit >= block.gpuLimit ? 'processor' : 'graphics' };
  }

  /** Null until ten seconds of a match were recorded. The network numbers are those of the worst ten seconds. */
  summary() {
    if (this.block.ms >= BLOCK_MS / 2) this._close();
    if (!this.worst) return null;
    const total = this._read(this.total), worst = this._read(this.worst);
    const gaps = Array.from(this.gaps.subarray(0, Math.min(this.count, RING))).sort((a, b) => a - b);
    const at = (share) => gaps[Math.min(gaps.length - 1, Math.floor(gaps.length * share))];
    return { ...total, pingMs: worst.pingMs, linkMs: worst.linkMs, queueMs: worst.queueMs, p50: at(0.5), p95: at(0.95), p99: at(0.99),
      seconds: this.total.ms / 1000, capFps: this.capFps, worst };
  }
}

export const matchRecorder = new MatchRecorder();
