import { NETWORK_PRESENTATION, SNAPSHOT_RATES } from '../../../shared/networking.js';

const DEFAULT_TICK_RATE = 60;
const ARRIVAL_HISTORY = 48;
const PING_HISTORY = 60;
const MAX_CLOCK_ADJUST_PER_TICK_MS = 2;
/** The 60 Hz step the per-packet smoothing below was tuned for. */
const STEP_MS = 1000 / DEFAULT_TICK_RATE;
/** A room that runs slower than real time: this far behind the page clock for this many packets in a row. */
const SLOW_ROOM_LAG_MS = 90;
const SLOW_ROOM_PACKETS = 12;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function percentile95(values, scratch) {
  if (!values.length) return 0;
  scratch.length = values.length;
  for (let index = 0; index < values.length; index++) scratch[index] = values[index];
  scratch.sort((a, b) => a - b);
  return scratch[Math.min(scratch.length - 1, Math.floor(scratch.length * 0.95))];
}

/**
 * The snapshot rate that suits this computer, from the time between its frames. A page
 * that draws 20 frames a second gains nothing from 60 snapshots, only the work.
 * A slower rate comes after two slow seconds, a faster one after four good ones.
 */
export class SnapshotRate {
  constructor() { this.reset(); }

  reset() {
    this.hz = SNAPSHOT_RATES[0];
    this.frameMs = 0;
    this._frameAt = null;
    this._since = null;
  }

  /** One drawn frame; true when the rate to ask for has changed. */
  frame(atMs) {
    const gap = this._frameAt === null ? Infinity : atMs - this._frameAt;
    if (!(gap > 0)) return false;
    this._frameAt = atMs;
    // A gap that long is a hidden tab or a load, not a slow computer.
    if (gap > 1000) { this._since = null; return false; }
    this.frameMs = this.frameMs === 0 ? gap : this.frameMs + (gap - this.frameMs) * Math.min(1, gap / 500);
    const [fast, half, third] = SNAPSHOT_RATES, ms = this.frameMs;
    const next = this.hz === fast ? (ms > 25 ? half : fast)
      : this.hz === half ? (ms > 55 ? third : ms < 20 ? fast : half)
        : (ms < 40 ? half : third);
    if (next === this.hz) { this._since = null; return false; }
    this._since ??= atMs;
    if (atMs - this._since < (next < this.hz ? 2000 : 4000)) return false;
    this._since = null;
    this.hz = next;
    return true;
  }
}

/**
 * Owns transport timing only: measured RTT, arrival jitter and the adaptive
 * snapshot-buffer target. It has no WebSocket or rendering dependencies, so
 * deterministic contracts can feed it synthetic packet schedules.
 */
export class NetworkTiming {
  constructor({ tickRate = DEFAULT_TICK_RATE } = {}) {
    this._readModel = {};
    Object.defineProperties(this._readModel, {
      pingMs: { enumerable: true, get: () => Math.round(this.rttMs) },
      jitterMs: { enumerable: true, get: () => Math.round(this.jitterMs) },
      bufferMs: { enumerable: true, get: () => Math.round(this.interpolationDelayMs) },
      pingHistory: { enumerable: true, get: () => this.pingHistory },
      // The two halves of pingMs: the line (answered by the browser's network stack, null until
      // the server has measured it), and how long messages wait for this page's main thread.
      linkMs: { enumerable: true, get: () => this.linkMs === null ? null : Math.round(this.linkMs) },
      queueMs: { enumerable: true, get: () => this.queueMs === null ? null : Math.round(this.queueMs) },
      // Snapshots read per second, and the rate asked for (SnapshotRate).
      requestedHz: { enumerable: true, get: () => this.requestedHz },
      snapshotHz: { enumerable: true, get: () => this.intervalMs > 0 ? Math.round(1000 / this.intervalMs) : null },
    });
    this.reset(tickRate);
  }

  reset(tickRate = DEFAULT_TICK_RATE) {
    this.tickRate = Number.isFinite(tickRate) && tickRate > 0
      ? tickRate
      : DEFAULT_TICK_RATE;
    this.rttMs = 0;
    this.linkMs = null;
    this.queueMs = null;
    this.intervalMs = 0;
    this.requestedHz = SNAPSHOT_RATES[0];
    this.jitterMs = 0;
    this.interpolationDelayMs = NETWORK_PRESENTATION.defaultBufferMs;
    this.pingHistory = Object.freeze([]);
    this._lastArrival = null;
    this._stepMs = null;
    this._arrivalJitter = [];
    this._jitterScratch = [];
    this._pendingPings = new Map();
    this._serverClockOffsetMs = null;
    this._lastServerTimeMs = null;
    this._lastMappedTimeMs = null;
    this._lagging = 0;
  }

  get readModel() {
    return this._readModel;
  }

  /** `stepMs`: room time since the snapshot before (the client may take every second or third tick, or a merged one). */
  recordArrival(atMs, stepMs = 0) {
    if (!Number.isFinite(atMs)) return this.interpolationDelayMs;
    const previous = this._lastArrival;
    this._lastArrival = atMs;
    if (previous === null) return this.interpolationDelayMs;

    const expected = stepMs > 0 && stepMs < 500 ? stepMs : 1000 / this.tickRate;
    const spacing = atMs - previous;
    if (!Number.isFinite(spacing) || spacing < 0 || spacing > 2000) return this.interpolationDelayMs;
    this.intervalMs = this.intervalMs === 0 ? spacing : this.intervalMs + (spacing - this.intervalMs) * 0.04;
    this._stepMs = this._stepMs === null ? expected : this._stepMs + (expected - this._stepMs) * 0.25;
    this._arrivalJitter.push(Math.abs(spacing - expected));
    if (this._arrivalJitter.length > ARRIVAL_HISTORY) this._arrivalJitter.shift();

    const robustJitter = percentile95(this._arrivalJitter, this._jitterScratch);
    this.jitterMs = this.jitterMs === 0
      ? robustJitter
      : this.jitterMs * 0.82 + robustJitter * 0.18;
    const target = clamp(
      this._stepMs * 1.35 + robustJitter * 2.4,
      NETWORK_PRESENTATION.minBufferMs,
      NETWORK_PRESENTATION.maxBufferMs,
    );
    const response = target > this.interpolationDelayMs ? 0.34 : 0.12;
    this.interpolationDelayMs += (target - this.interpolationDelayMs) * response;
    return this.interpolationDelayMs;
  }

  /**
   * Map the room's fixed-step clock onto the page clock. Packet arrival jitter
   * may move the offset by at most 2 ms per tick, so compressed deliveries do
   * not turn two authoritative 50 ms steps into a visible speed spike.
   * A startup backlog can make that slow correction run seconds ahead of the
   * page clock. Rebase excessive lead so events become visible before their
   * owning snapshots leave the ring, while ordinary jitter keeps its smoothing.
   * An overloaded room falls behind by more than 2 ms per packet, for good: the
   * page clock would run seconds ahead of the newest snapshot. A lag that lasts
   * lifts the limit; a single late packet does not.
   * Rates are per 60 Hz step: a packet that covers three steps corrects three times.
   */
  mapServerTime(serverAtMs, arrivalAtMs) {
    if (!Number.isFinite(serverAtMs) || !Number.isFinite(arrivalAtMs)) return arrivalAtMs;
    const sampledOffset = arrivalAtMs - serverAtMs;
    if (this._serverClockOffsetMs === null ||
        (this._lastServerTimeMs !== null && serverAtMs < this._lastServerTimeMs)) {
      this._serverClockOffsetMs = sampledOffset;
      this._lastMappedTimeMs = null;
      this._lagging = 0;
    } else {
      const error = sampledOffset - this._serverClockOffsetMs;
      const steps = clamp((serverAtMs - this._lastServerTimeMs) / STEP_MS, 1, 6);
      this._lagging = error > SLOW_ROOM_LAG_MS ? this._lagging + 1 : 0;
      const correction = clamp(
        error * 0.08 * steps,
        -MAX_CLOCK_ADJUST_PER_TICK_MS * steps,
        this._lagging >= SLOW_ROOM_PACKETS ? Infinity : MAX_CLOCK_ADJUST_PER_TICK_MS * steps,
      );
      this._serverClockOffsetMs += correction;
    }
    let mapped = serverAtMs + this._serverClockOffsetMs;
    const latestAllowed = arrivalAtMs + NETWORK_PRESENTATION.maxBufferMs;
    if (mapped > latestAllowed) {
      this._serverClockOffsetMs = latestAllowed - serverAtMs;
      mapped = latestAllowed;
    }
    if (this._lastMappedTimeMs !== null && serverAtMs >= this._lastServerTimeMs) {
      mapped = Math.max(this._lastMappedTimeMs, mapped);
    }
    this._lastServerTimeMs = serverAtMs;
    this._lastMappedTimeMs = mapped;
    return mapped;
  }

  beginPing(nonce, atMs) {
    if (!Number.isSafeInteger(nonce) || !Number.isFinite(atMs)) return false;
    for (const [key, sentAt] of this._pendingPings) {
      if (atMs - sentAt > 10_000) this._pendingPings.delete(key);
    }
    this._pendingPings.set(nonce, atMs);
    return true;
  }

  /** `linkMs`: the server's own measurement of the line, when the pong carries one. */
  resolvePong(nonce, atMs, linkMs = null) {
    const sentAt = this._pendingPings.get(nonce);
    if (!Number.isFinite(sentAt) || !Number.isFinite(atMs)) return null;
    this._pendingPings.delete(nonce);
    const sample = clamp(atMs - sentAt, 0, 5000);
    if (!Number.isFinite(sample)) return null;
    this.rttMs = this.rttMs === 0 ? sample : this.rttMs * 0.74 + sample * 0.26;
    const link = Number.isFinite(linkMs) && linkMs >= 0 ? Math.min(linkMs, sample) : null;
    if (link !== null) {
      this.linkMs = this.linkMs === null ? link : this.linkMs * 0.5 + link * 0.5;
      this.queueMs = this.queueMs === null ? sample - link : this.queueMs * 0.5 + (sample - link) * 0.5;
    }
    // The history the HUD draws is the line's.
    const history = this.pingHistory.slice(-(PING_HISTORY - 1));
    history.push(Math.round(link ?? sample));
    this.pingHistory = Object.freeze(history);
    return sample;
  }
}
