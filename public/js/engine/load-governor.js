/**
 * Sets load.level (load-level.js) from what a frame really costs. Quick up (about 2 s of missed budget per level,
 * two at once when frames take twice the budget), slow down (10 s on budget with room to spare, doubling whenever a
 * step down had to be taken back), so it settles instead of flapping.
 *
 * Division of labour with adaptive-resolution.js: fewer pixels help a slow GPU, fewer things help slow script. While
 * the GPU is the limit and resolution can still give way, the level stays at 1 at most.
 */
import { load } from './load-level.js';
import { steadyMean } from './adaptive-resolution.js';

export const PERFORMANCE_PREF_KEY = 'vb-performance-mode';
export const PERFORMANCE_MODES = Object.freeze([
  { value: 'auto', label: 'AUTO' },
  { value: 'off', label: 'OFF (FULL DETAIL)' },
  { value: 'max', label: 'MAX (ALWAYS LEAN)' },
]);
export const MAX_LOAD_LEVEL = 3;

const normalizeMode = value => (PERFORMANCE_MODES.some(mode => mode.value === value) ? value : 'auto');
let mode = 'auto';
try { mode = normalizeMode(localStorage.getItem(PERFORMANCE_PREF_KEY)); } catch {}
export function performanceMode() { return mode; }
export function setPerformanceMode(value) {
  mode = normalizeMode(value);
  try { localStorage.setItem(PERFORMANCE_PREF_KEY, mode); } catch {}
}

const WINDOW_SECONDS = 0.5; // one judgement per window
const WINDOW_FRAMES = 4; // of at least this many frames, however slow
const STALL_SECONDS = 2; // a longer gap is a pause, not a frame
const START_SECONDS = 4; // a fresh match is still streaming and compiling
const SLOW = 1.15; // a frame time this far over budget is slow
const VERY_SLOW = 2;
const HOLDS = 1.06; // and one below this keeps the budget
const UP_SECONDS = 2;
const SETTLE_SECONDS = 1; // the new level needs a moment to show
const DOWN_SECONDS = 10;
const DOWN_SECONDS_MAX = 160;
const REGRET_SECONDS = 20; // up again this soon after a step down: that step was wrong
const SCRIPT_ROOM = 0.62; // share of the budget script may use before the level comes down
const GPU_ROOM = 0.72;
const PACED = 0.35; // script and GPU both below this share: the browser paces the frames, not the work

/** What makes a slow frame slow. Times in ms; `gpuMs` null where the browser does not tell. */
export function frameLimit({ frameMs, scriptMs, gpuMs = null, budgetMs, paced = false }) {
  if (!(frameMs > budgetMs * SLOW)) return 'none';
  const script = scriptMs / frameMs;
  if (gpuMs != null) {
    const gpu = gpuMs / frameMs;
    if (script < PACED && gpu < PACED) return 'none';
    return gpu > script && gpu > 0.6 ? 'gpu' : 'cpu';
  }
  // The browser's own share (GL encoding, layout, paint) follows the script, so half the frame is already a lot.
  if (script >= 0.5 || scriptMs > budgetMs) return 'cpu';
  return paced && script < PACED ? 'none' : 'gpu';
}

export class LoadGovernor {
  constructor() {
    this.snapshot = { level: 0, mode, frameMs: 0, scriptMs: 0, gpuMs: null, limit: 'none' };
    this.reset();
  }

  /** A new match. `floor` is the tier's lowest level (graphics-quality.js loadFloor). */
  reset({ floor = 0 } = {}) {
    this.floor = Math.max(0, Math.min(MAX_LOAD_LEVEL, floor | 0));
    this.level = this.floor;
    this.settle = START_SECONDS;
    this.slow = this.calm = 0;
    this.downSeconds = DOWN_SECONDS;
    this.loweredAgo = Infinity;
    /** Seconds of this match: measured, missed the budget or drew far too few pixels, cut back in any way. */
    this.match = { seconds: 0, bad: 0, strained: 0 };
    this._clearWindow();
    Object.assign(this.snapshot, { frameMs: 0, scriptMs: 0, gpuMs: null, limit: 'none' });
    this._publish();
  }

  /**
   * Feed one rendered frame. `frameSeconds` is the time since the previous one, `scriptSeconds` what script took of
   * it, `gpuMs` the GPU's (gpu-timer.js), `resolution` the AdaptiveResolution in use or null when it is off.
   */
  update(frameSeconds, { scriptSeconds = 0, gpuMs = null, targetFps = 0, resolution = null } = {}) {
    if (this.snapshot.mode !== mode) this._publish();
    if (!(frameSeconds > 0) || frameSeconds > STALL_SECONDS) { this._clearWindow(); return load.level; }
    this.loweredAgo += frameSeconds;
    const settling = this.settle > 0;
    if (settling) this.settle -= frameSeconds;
    this.frames.push(frameSeconds);
    this.script.push(scriptSeconds);
    this.seconds += frameSeconds;
    if (this.seconds < WINDOW_SECONDS || this.frames.length < WINDOW_FRAMES) return load.level;

    const s = this.snapshot, seconds = this.seconds;
    const budgetMs = 1000 / Math.min(60, Math.max(15, targetFps || 60));
    s.frameMs = steadyMean(this.frames) * 1000;
    s.scriptMs = steadyMean(this.script) * 1000;
    s.gpuMs = gpuMs;
    s.limit = frameLimit({ frameMs: s.frameMs, scriptMs: s.scriptMs, gpuMs, budgetMs, paced: resolution?.blocked > 0 });
    this._clearWindow();
    if (settling) return load.level;

    const scale = resolution?.scale ?? 1;
    this.match.seconds += seconds;
    if (s.frameMs > budgetMs * 1.25 && s.limit !== 'none' || scale < 0.75) this.match.bad += seconds;
    if (s.limit !== 'none' || scale < 1 || this.level > this.floor) this.match.strained += seconds;
    if (mode !== 'auto') return load.level;

    if (s.limit !== 'none') {
      this.calm = 0;
      this.slow += seconds;
      const most = s.limit === 'gpu' && resolution?.canLower ? Math.max(1, this.floor) : MAX_LOAD_LEVEL;
      if (this.slow >= UP_SECONDS && this.level < most) {
        if (this.loweredAgo < REGRET_SECONDS) this.downSeconds = Math.min(DOWN_SECONDS_MAX, this.downSeconds * 2);
        this._set(Math.min(most, this.level + (s.frameMs > budgetMs * VERY_SLOW ? 2 : 1)));
      }
      return load.level;
    }
    this.slow = 0;
    const room = s.frameMs < budgetMs * HOLDS && s.scriptMs < budgetMs * SCRIPT_ROOM && !(gpuMs > budgetMs * GPU_ROOM);
    this.calm = room ? this.calm + seconds : 0;
    if (this.calm >= this.downSeconds && this.level > this.floor) {
      this.loweredAgo = 0;
      this._set(this.level - 1);
    }
    return load.level;
  }

  _set(level) {
    this.level = level;
    this.slow = this.calm = 0;
    this.settle = SETTLE_SECONDS;
    this._publish();
  }

  _publish() {
    load.level = mode === 'off' ? 0 : mode === 'max' ? MAX_LOAD_LEVEL : this.level;
    this.snapshot.level = load.level;
    this.snapshot.mode = mode;
  }

  _clearWindow() {
    this.frames = [];
    this.script = [];
    this.seconds = 0;
  }
}
