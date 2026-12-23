import { NETWORK_PRESENTATION, SNAPSHOT_RATES } from '../../../shared/networking.js';

const DEFAULT_TICK_RATE = 60;
const ARRIVAL_HISTORY = 48;
/** So long after the first frame of a match the buffer is not measured: page and room are both still starting. */
const START_MS = 3000;
/** Hitches less than a second apart are one series: a match that starts, a shader that compiles. After this long it is a slow page. */
const HITCH_SERIES_MS = 5000;
/** The buffer covers all but the worst 3 % of the last arrivals: 4 s of them when none is missing. */
const NEED_HISTORY = 240, NEED_SHARE = 0.97, NEED_MARGIN_MS = 1.5;
/** The most it moves per 60 Hz step. Far too large a buffer may shrink faster, by this share of the excess. */
const MAX_BUFFER_RISE_MS = 3, MAX_BUFFER_FALL_MS = 0.4, BUFFER_FALL_SHARE = 0.012;
/** Without a frame for this long (or two usual frames) the page itself stood still; what had queued up comes within as long. */
const HITCH_MS = 50;
const PING_HISTORY = 60;
const MAX_CLOCK_ADJUST_PER_TICK_MS = 2;
/** A room that runs slower than real time: this far behind the page clock for this many packets in a row. */
const SLOW_ROOM_LAG_MS = 90;
const SLOW_ROOM_PACKETS = 12;
/** ... and the clock follows until it is this close again. */
const SLOW_ROOM_CLOSE_MS = 10;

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
    // One long hitch is not a slow computer either: it counts as a slow frame, no more.
    const ms = Math.min(gap, 100);
    this.frameMs = this.frameMs === 0 ? ms : this.frameMs + (ms - this.frameMs) * Math.min(1, gap / 500);
    const [fast, half, third] = SNAPSHOT_RATES, usual = this.frameMs;
    const next = this.hz === fast ? (usual > 25 ? half : fast)
      : this.hz === half ? (usual > 55 ? third : usual < 20 ? fast : half)
        : (usual < 40 ? half : third);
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
      // Sockets the game runs on right now (second-line.js).
      lines: { enumerable: true, get: () => this.lines },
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
    this.lines = 1;
    this.jitterMs = 0;
    this.interpolationDelayMs = NETWORK_PRESENTATION.defaultBufferMs;
    this.pingHistory = Object.freeze([]);
    this._lastArrival = null;
    this._arrivalJitter = [];
    this._jitterScratch = [];
    this._needs = [];
    this._frameAt = null;
    this._frameLimit = HITCH_MS;
    this._measureFrom = -Infinity;
    this._hitchAt = this._hitchUntil = this._hitchesSince = -Infinity;
    this._needScratch = new Float64Array(NEED_HISTORY);
    this._pendingPings = new Map();
    this._serverClockOffsetMs = null;
    this._lastServerTimeMs = null;
    this._lastMappedTimeMs = null;
    this._lagging = 0;
    this._delayBefore = this.interpolationDelayMs;
  }

  get readModel() {
    return this._readModel;
  }

  /** A drawn frame, and the usual time between two. */
  frame(atMs, usualMs = 0) {
    if (this._frameAt === null) {
      // The view begins. What came in while the page was loading says nothing about the line.
      this._needs.length = 0;
      this.interpolationDelayMs = NETWORK_PRESENTATION.defaultBufferMs;
      this._measureFrom = atMs + START_MS;
    }
    if (this._frameAt !== null && atMs - this._frameAt > this._frameLimit) {
      if (atMs - this._hitchAt > 1000) this._hitchesSince = atMs;
      if (atMs - this._hitchesSince < HITCH_SERIES_MS) this._hitchUntil = atMs + HITCH_MS;
      this._hitchAt = atMs;
    }
    this._frameAt = atMs;
    this._frameLimit = Math.max(HITCH_MS, usualMs * 2);
  }

  /** The page stands still or just did: how late a snapshot is read says nothing about the line. */
  _hitched(atMs) {
    if (this._frameAt === null || atMs - this._frameAt > 2000) return false;
    if (atMs < this._hitchUntil) return true;
    return atMs - this._frameAt > this._frameLimit
      && (atMs - this._hitchAt > 1000 || atMs - this._hitchesSince < HITCH_SERIES_MS);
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
    this._arrivalJitter.push(Math.abs(spacing - expected));
    if (this._arrivalJitter.length > ARRIVAL_HISTORY) this._arrivalJitter.shift();

    const robustJitter = percentile95(this._arrivalJitter, this._jitterScratch);
    this.jitterMs = this.jitterMs === 0
      ? robustJitter
      : this.jitterMs * 0.82 + robustJitter * 0.18;
    // Nothing is drawn (another tab, a menu): nothing is missed.
    if (this._frameAt !== null && atMs - this._frameAt > 1000) return this.interpolationDelayMs;
    if (atMs < this._measureFrom || this._hitched(atMs) || this._lagging >= SLOW_ROOM_PACKETS) return this.interpolationDelayMs;
    // Just before this snapshot came, the view could go no further than the one before it. A
    // delay of `need` would have been enough for that moment: the step, the jitter and any lost
    // packet are all in it, each only as far as it showed: a slow page draws nothing between two
    // frames, so what it reads late counts up to one step after the last one.
    const missed = this._frameAt === null ? atMs : Math.min(atMs, this._frameAt + expected);
    this._needs.push(missed - (this._lastMappedTimeMs ?? previous));
    // As fast at 20 snapshots a second as at 60. (Not by the clock: a line that loses many would
    // be judged by few.)
    const steps = SNAPSHOT_RATES[0] / this.requestedHz;
    while (this._needs.length > NEED_HISTORY / steps) this._needs.shift();
    const sorted = this._needScratch.subarray(0, this._needs.length);
    sorted.set(this._needs);
    sorted.sort();
    // As many may be worse as in a full history, but no more than a quarter: while there is little
    // to go by, a single bad moment decides nothing, and a line that is bad throughout does.
    const spared = Math.min(NEED_HISTORY / steps * (1 - NEED_SHARE), sorted.length / 4);
    const target = clamp(
      sorted[sorted.length - 1 - Math.floor(spared)] + NEED_MARGIN_MS,
      NETWORK_PRESENTATION.minBufferMs,
      NETWORK_PRESENTATION.maxBufferMs,
    );
    const change = target - this.interpolationDelayMs;
    // Growing slows the world down for a moment, shrinking speeds it up: neither may be seen.
    this.interpolationDelayMs += change > 0
      ? Math.min(change * Math.min(1, 0.34 * steps), MAX_BUFFER_RISE_MS * steps)
      : -Math.min(-change, Math.max(MAX_BUFFER_FALL_MS, -change * BUFFER_FALL_SHARE) * steps);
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
   */
  mapServerTime(serverAtMs, arrivalAtMs) {
    if (!Number.isFinite(serverAtMs) || !Number.isFinite(arrivalAtMs)) return arrivalAtMs;
    const sampledOffset = arrivalAtMs - serverAtMs;
    if (this._serverClockOffsetMs === null ||
        (this._lastServerTimeMs !== null && serverAtMs < this._lastServerTimeMs)) {
      this._serverClockOffsetMs = sampledOffset;
      this._lastMappedTimeMs = null;
      this._lagging = 0;
    } else if (sampledOffset < this._serverClockOffsetMs || !this._hitched(arrivalAtMs)) {
      const error = sampledOffset - this._serverClockOffsetMs;
      const behind = this._lagging >= SLOW_ROOM_PACKETS ? SLOW_ROOM_CLOSE_MS : SLOW_ROOM_LAG_MS;
      this._lagging = error > behind ? this._lagging + 1 : 0;
      if (this._lagging === 1) this._delayBefore = this.interpolationDelayMs;
      // It was the room all along and not the line: these say nothing about the buffer.
      if (this._lagging === SLOW_ROOM_PACKETS) {
        this._needs.splice(-SLOW_ROOM_PACKETS);
        this.interpolationDelayMs = Math.min(this.interpolationDelayMs, this._delayBefore);
      }
      const correction = clamp(
        error * 0.08,
        -MAX_CLOCK_ADJUST_PER_TICK_MS,
        this._lagging >= SLOW_ROOM_PACKETS ? Infinity : MAX_CLOCK_ADJUST_PER_TICK_MS,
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
