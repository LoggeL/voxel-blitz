/**
 * HUD size. The parts listed in public/styles/hud-scale.css carry CSS `zoom: var(--hud-scale)`; the crosshair,
 * scopes, world markers and touch controls are not on that list and keep their size and place.
 *
 * Inside a zoomed part a pixel is `scale` window pixels. A script that measures the page and writes the result to
 * such a part divides by the scale: hudPx(). Styles use --hud-w, --hud-h and --hud-dh for the window's size.
 */
export const HUD_SIZE_KEY = 'vb-hud-size';
export const HUD_SIZE = Object.freeze({ min: 80, max: 130, step: 5, standard: 100 });
/** The window the full HUD was laid out for. Enlarging stops where less than this would be left, in HUD pixels. */
export const HUD_ROOM = Object.freeze({ width: 1112, height: 620 });

const browser = typeof globalThis.addEventListener === 'function';

function browserStorage() {
  try { return globalThis.localStorage || null; } catch { return null; }
}

/** The nearest step within the range, or the standard size for anything that is no number. */
export function hudSizeStep(value) {
  const number = value == null || value === '' ? NaN : Number(value);
  if (!Number.isFinite(number)) return HUD_SIZE.standard;
  return Math.min(HUD_SIZE.max, Math.max(HUD_SIZE.min, Math.round(number / HUD_SIZE.step) * HUD_SIZE.step));
}

/** The largest size that window holds, in percent. */
export function hudSizeLimit(width, height) {
  if (!(width > 0) || !(height > 0)) return HUD_SIZE.standard;
  const room = Math.floor(100 * Math.min(width / HUD_ROOM.width, height / HUD_ROOM.height));
  return Math.min(HUD_SIZE.max, Math.max(HUD_SIZE.standard, room));
}

export class HudSize {
  constructor(storage = browserStorage()) {
    this.listeners = new Set();
    this.scale = 1;
    this.configure(storage);
  }

  configure(storage) {
    this.storage = storage;
    let saved = null;
    try { saved = storage?.getItem(HUD_SIZE_KEY); } catch { /* storage may be unavailable */ }
    this.value = hudSizeStep(saved);
    this.apply();
  }

  /** The largest size this window holds, in percent. */
  get limit() { return hudSizeLimit(globalThis.innerWidth, globalThis.innerHeight); }

  /** The touch layout is fitted around the on-screen buttons, which do not scale with it: it keeps its size. */
  get fixed() { return !!globalThis.document?.documentElement?.classList?.contains?.('vb-touch-mode'); }

  set(value) {
    const next = hudSizeStep(value);
    if (next !== this.value) {
      this.value = next;
      try { this.storage?.setItem(HUD_SIZE_KEY, String(next)); } catch { /* still applies on this page */ }
    }
    this.apply();
    return next;
  }

  /** Again after a resize and when the touch layout comes or goes. */
  apply() {
    const scale = this.fixed ? 1 : Math.min(this.value, this.limit) / 100;
    if (scale === this.scale) return;
    this.scale = scale;
    const root = globalThis.document?.documentElement, style = root?.style;
    root?.classList?.toggle?.('vb-hud-large', scale > 1);
    if (scale === 1) style?.removeProperty?.('--hud-scale');
    else style?.setProperty?.('--hud-scale', String(scale));
    for (const listener of [...this.listeners]) listener(scale);
  }

  /** Called with the scale after it changed. */
  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

export const hudSize = new HudSize();

/** A window distance in the pixels of a scaled HUD part. */
export const hudPx = value => value / hudSize.scale;

if (browser) globalThis.addEventListener('resize', () => hudSize.apply());
