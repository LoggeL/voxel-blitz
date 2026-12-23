/**
 * Dynamic resolution: draw fewer pixels while frames miss their budget.
 * Most browsers expose no GPU time, so every step down is a probe. It stays only if
 * frames really get shorter; otherwise it is undone and retried ever more
 * rarely, because the pixels were not what made the frame slow (a browser
 * pacing at 30 Hz to save power, for example).
 */
export const RESOLUTION_PREF_KEY = 'vb-dynamic-resolution';
/** Share of the tier's pixel ratio per axis; the pixel count falls with its square. */
export const RESOLUTION_STEPS = Object.freeze([1, 0.85, 0.72, 0.6]);

let enabled = true;
try { enabled = localStorage.getItem(RESOLUTION_PREF_KEY) !== '0'; } catch {}
export function dynamicResolution() { return enabled; }
export function setDynamicResolution(value) {
  enabled = value === true;
  try { localStorage.setItem(RESOLUTION_PREF_KEY, enabled ? '1' : '0'); } catch {}
}

const SLOW = 1.2; // a frame time this far over budget is slow
const HOLDS = 1.06; // and one below this keeps the budget
const GAIN = 0.92; // a probe has to cut the frame time at least this far
const WINDOW_SECONDS = 1; // one judgement per window
const WINDOW_FRAMES = 4; // of at least this many frames, however slow
const STALL_SECONDS = 2; // a longer gap is a pause, not a frame
const SETTLE_SECONDS = 0.5; // the resize stalls by itself; do not judge it
const RAISE_COST = 1.4; // the most one step up adds to the GPU time (0.6 to 0.72, squared)
const START_SECONDS = 4; // a fresh match is still streaming and compiling
const UP_SECONDS = 8;
const UP_SECONDS_MAX = 120;
const BLOCK_SECONDS = 30;
const BLOCK_SECONDS_MAX = 480;

/** Mean without the longest tenth (at least one value), so single hitches do not count. */
export function steadyMean(values) {
  const sorted = [...values].sort((a, b) => a - b);
  sorted.length -= Math.max(1, Math.floor(sorted.length / 10));
  return sorted.reduce((sum, value) => sum + value, 0) / sorted.length;
}

export class AdaptiveResolution {
  constructor() { this.reset(); }

  reset() {
    this.level = 0;
    this.probe = null;
    this.blocked = 0;
    this.blockSeconds = BLOCK_SECONDS;
    this.upSeconds = UP_SECONDS;
    this.raisedAgo = Infinity;
    this.held = 0;
    this.settle = START_SECONDS;
    this._clearWindow();
  }

  get scale() { return RESOLUTION_STEPS[this.level]; }

  /** Fewer pixels are still worth a try (load-governor.js waits for that first when the GPU is the limit). */
  get canLower() { return !this.blocked && this.level < RESOLUTION_STEPS.length - 1; }

  /**
   * Feed one rendered frame and get the scale for the next one.
   * `frameSeconds` is the time since the previous rendered frame, `cpuSeconds`
   * the script time that frame took, `gpuSeconds` the GPU's where the browser tells (gpu-timer.js).
   */
  update(frameSeconds, { cpuSeconds = 0, gpuSeconds = null, targetFps = 0 } = {}) {
    if (!(frameSeconds > 0) || frameSeconds > STALL_SECONDS) {
      this._clearWindow();
      return this.scale;
    }
    this.blocked = Math.max(0, this.blocked - frameSeconds);
    this.raisedAgo += frameSeconds;
    if (this.settle > 0) {
      this.settle -= frameSeconds;
      return this.scale;
    }
    this.frames.push(frameSeconds);
    this.cpu.push(cpuSeconds);
    this.seconds += frameSeconds;
    if (this.seconds < WINDOW_SECONDS || this.frames.length < WINDOW_FRAMES) return this.scale;
    const frame = steadyMean(this.frames);
    const cpu = steadyMean(this.cpu);
    const seconds = this.seconds;
    this._clearWindow();
    const budget = 1 / Math.min(60, Math.max(15, targetFps || 60));
    if (this.probe) this._judge(frame, budget);
    // Where script work fills the frame, or the GPU is known to wait for it, fewer pixels cannot help.
    else if (frame > budget * SLOW && (gpuSeconds == null ? cpu < frame * 0.8 : gpuSeconds > frame * 0.6)) this._lower(frame);
    // A known GPU time also tells whether the next step up would fit, instead of finding out by a slow second.
    else if (frame < budget * HOLDS && !(gpuSeconds * RAISE_COST > budget * 0.9)) this._raise(seconds);
    else this.held = 0;
    return this.scale;
  }

  _lower(frame) {
    this.held = 0;
    if (this.blocked || this.level === RESOLUTION_STEPS.length - 1) return;
    // Falling again right after a step up: wait longer before the next try.
    if (this.raisedAgo < 15) this.upSeconds = Math.min(UP_SECONDS_MAX, this.upSeconds * 2);
    this.probe = { from: this.level, before: frame };
    this._set(this.level + 1);
  }

  _raise(seconds) {
    this.held += seconds;
    if (this.held < this.upSeconds || this.level === 0) return;
    this.raisedAgo = 0;
    this._set(this.level - 1);
  }

  _judge(frame, budget) {
    const { from, before } = this.probe;
    if (frame <= before * GAIN || frame <= budget * HOLDS) {
      this.probe = null;
      this.blockSeconds = BLOCK_SECONDS;
    } else if (this.level - from < 2 && this.level < RESOLUTION_STEPS.length - 1) {
      // Display sync rounds frame times up to whole refreshes, so one step may show nothing.
      this._set(this.level + 1);
    } else {
      this.probe = null;
      this.blocked = this.blockSeconds;
      this.blockSeconds = Math.min(BLOCK_SECONDS_MAX, this.blockSeconds * 2);
      this._set(from);
    }
  }

  _set(level) {
    this.level = level;
    this.held = 0;
    this.settle = SETTLE_SECONDS;
    this._clearWindow();
  }

  _clearWindow() {
    this.frames = [];
    this.cpu = [];
    this.seconds = 0;
  }
}
