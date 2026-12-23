/** Render pacing stays separate from input, prediction, and network updates. */
export const FPS_MODES = Object.freeze([
  { value: 'native', label: 'DISPLAY SYNC (NO CAP)', fps: 0 },
  ...[30, 60, 90, 120, 144, 165, 240, 360].map(fps => ({ value: String(fps), label: `${fps} FPS`, fps })),
]);
export const FPS_PREF_KEY = 'vb-fps-mode';
export function normalizeFpsMode(value) {
  return FPS_MODES.some(mode => mode.value === value) ? value : 'native';
}
let mode = 'native';
try { mode = normalizeFpsMode(localStorage.getItem(FPS_PREF_KEY)); } catch {}
export function fpsMode() { return mode; }
export function setFpsMode(value) {
  mode = normalizeFpsMode(value);
  try { localStorage.setItem(FPS_PREF_KEY, mode); } catch {}
}

export function explainFrameRate(stats) {
  if (stats.hidden) return { code: 'hidden', label: 'TAB HIDDEN', detail: 'Rendering pauses while this tab is hidden. The browser can also suspend frame callbacks.' };
  if (!stats.ready) return { code: 'measuring', label: 'MEASURING', detail: 'Collecting a fresh second of gameplay timing.' };
  const { targetFps, renderedFps, callbackFps, callbackMs, cpuRenderFrameMs, callbackP95Ms } = stats;
  if (targetFps && renderedFps >= targetFps * 0.96) {
    return { code: 'target', label: `AT ${targetFps} FPS TARGET`, detail: stats.skippedFrames > 0
      ? `The selected ${targetFps} FPS cap is pacing rendering. Choose a higher cap or Display sync to allow more frames.`
      : `Rendering is at the selected ${targetFps} FPS target. Browser pacing may also match this rate; a higher setting cannot guarantee more frames.` };
  }
  const frameMs = renderedFps > 0 ? 1000 / renderedFps : callbackMs, gpuMs = stats.gpuMs ?? null;
  // Skipped callbacks of a frame cap cost script time too, so the frame's whole share counts.
  const scriptMs = Math.max(cpuRenderFrameMs, stats.cpuMs * callbackFps / Math.max(renderedFps, 1e-3) || 0);
  const script = `Game updates and render submission take ${scriptMs.toFixed(1)} of ${frameMs.toFixed(1)} ms per frame`;
  const gpu = gpuMs == null ? '' : ` The graphics card needs ${gpuMs.toFixed(1)} ms.`;
  if (stats.software) {
    return { code: 'gpu', label: 'NO GRAPHICS CARD', detail: `${script}. The browser draws on the processor instead of the graphics card: switch on hardware acceleration in the browser settings and update the graphics driver.` };
  }
  if (scriptMs >= frameMs * 0.8 && !(gpuMs > scriptMs)) {
    return { code: 'work', label: 'PROCESSOR LIMIT', detail: `${script}.${gpu} ${CPU_HELP}` };
  }
  if (gpuMs >= frameMs * 0.75) {
    return { code: 'gpu', label: 'GRAPHICS CARD LIMIT', detail: `${script}.${gpu} ${GPU_HELP}` };
  }
  // Clearly slow frames have a cause worth naming, even where the browser hides the GPU time: its own work (sending
  // draw calls, layout, painting) grows with the script's, so half a slow frame in script means the processor, and
  // so does script that overruns the budget by itself.
  const budgetMs = 1000 / Math.min(60, targetFps || 60), slow = frameMs > budgetMs * 1.35;
  if (slow && (scriptMs >= frameMs * 0.45 || scriptMs > budgetMs)) {
    return { code: 'work', label: 'PROCESSOR LIMIT LIKELY', detail: `${script}; the browser's own work comes on top.${gpu} ${CPU_HELP}` };
  }
  const even = stats.callbackSamples >= 20 && callbackP95Ms <= callbackMs * 1.35;
  if (slow && gpuMs == null && !even) {
    return { code: 'gpu', label: 'GRAPHICS CARD LIMIT LIKELY', detail: `${script}, so the rest is most likely the graphics card. ${GPU_HELP}` };
  }
  if (even) {
    return { code: 'browser', label: 'BROWSER PACING', detail: `The browser currently provides about ${Math.round(callbackFps)} frame callbacks/s${targetFps ? ` for a ${targetFps} FPS target` : ''}. Rendering cannot exceed that cadence. Display sync, browser/OS power limits, or GPU load can cause this; monitor Hz is not detected.${gpu}` };
  }
  return { code: 'unknown', label: slow ? 'OTHER PROGRAMS OR BROWSER' : 'UNEVEN FRAMES', detail: `${script}.${gpu} Frame callbacks are uneven: other browser tabs, other programs or the operating system take turns with the game.` };
}

const CPU_HELP = 'PERFORMANCE MODE: MAX, a lower graphics quality and fewer other programs help.';
const GPU_HELP = 'A lower graphics quality or a smaller window helps; a laptop needs its charger and its fast graphics card.';

export class FrameRateController {
  constructor() { this.reset(); }

  /** `software`: the browser has no GPU to draw with (graphics-quality.js softwareRendering). */
  software = false;

  reset(value = fpsMode(), hidden = false) {
    this.mode = normalizeFpsMode(value);
    this.targetFps = FPS_MODES.find(option => option.value === this.mode).fps;
    this.hidden = hidden;
    this.nextRenderAt = null;
    this.lastAt = null;
    this.windowStart = null;
    this.intervals = [];
    this.renderedFrames = 0;
    this.skippedFrames = 0;
    this.cpuMs = 0;
    this.cpuRenderMs = 0;
    this.renderSubmitMs = 0;
    this.snapshot = { mode: this.mode, targetFps: this.targetFps, ready: false, hidden };
    this.snapshot.limit = explainFrameRate(this.snapshot);
  }

  /** Called on every browser callback, including callbacks without a render. */
  begin(atMs, hidden = false, value = fpsMode()) {
    if (normalizeFpsMode(value) !== this.mode || hidden !== this.hidden
      || (this.lastAt != null && (atMs - this.lastAt > 2000 || atMs < this.lastAt))) {
      this.reset(value, hidden);
    }
    this.sampleFrame = !hidden && this.lastAt != null && atMs > this.lastAt;
    if (this.sampleFrame) this.intervals.push(atMs - this.lastAt);
    this.lastAt = atMs;
    this.windowStart ??= atMs;
    this.render = false;
    if (hidden) return false;
    if (!this.targetFps) return (this.render = true);
    const interval = 1000 / this.targetFps;
    this.nextRenderAt ??= atMs;
    // Keep fractional time so e.g. 60 on 144 Hz averages 60, not 48.
    // Never render catch-up bursts after a stall.
    if (atMs + 0.5 < this.nextRenderAt) return false;
    this.nextRenderAt += Math.max(1, Math.floor((atMs + 0.5 - this.nextRenderAt) / interval) + 1) * interval;
    return (this.render = true);
  }

  /** `gpuMs`: the GPU's time per frame where the browser tells it (gpu-timer.js). */
  end(cpuMs, renderSubmitMs = 0, gpuMs = null) {
    if (!this.sampleFrame) return this.snapshot;
    this.cpuMs += Math.max(0, cpuMs);
    if (this.render) {
      this.renderedFrames++;
      this.cpuRenderMs += Math.max(0, cpuMs);
      this.renderSubmitMs += Math.max(0, renderSubmitMs);
    } else this.skippedFrames++;
    const elapsed = this.lastAt - this.windowStart;
    if (elapsed < 1000) return this.snapshot;
    const sorted = [...this.intervals].sort((a, b) => a - b);
    const count = sorted.length;
    this.snapshot = {
      mode: this.mode, targetFps: this.targetFps, hidden: false, ready: true,
      renderedFps: this.renderedFrames * 1000 / elapsed,
      callbackFps: count * 1000 / elapsed,
      callbackSamples: count,
      callbackMs: elapsed / count,
      callbackP95Ms: sorted[Math.ceil(count * 0.95) - 1],
      cpuMs: this.cpuMs / count,
      cpuRenderFrameMs: this.renderedFrames ? this.cpuRenderMs / this.renderedFrames : 0,
      renderSubmitMs: this.renderedFrames ? this.renderSubmitMs / this.renderedFrames : 0,
      skippedFrames: this.skippedFrames,
      gpuMs,
      software: this.software,
    };
    this.snapshot.limit = explainFrameRate(this.snapshot);
    this.windowStart = this.lastAt;
    this.intervals.length = 0;
    this.renderedFrames = this.skippedFrames = this.cpuMs = this.cpuRenderMs = this.renderSubmitMs = 0;
    return this.snapshot;
  }
}
