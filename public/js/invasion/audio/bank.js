// Private to Invasion. No fetch until this mode has a running AudioContext.
// See docs/audio/invasion-sounds.md and /assets/audio/invasion/CREDITS.txt.
import { LocalSampleBank } from '../../audio/samples.js';

const ROOT = '/assets/audio/invasion';
const counts = {
  // Early waves and construction first. Load one of each before the alternate takes.
  'shot-bolt': 4, 'impact-cold': 4, 'step-walk': 4, 'step-mite': 3, 'loop-servo': 1,
  'loop-choir': 1, horn: 1, 'snap-by': 4, 'far-gun': 3, 'flak-burst': 4, death: 3,
  foundation: 2, weld: 3, 'crane-land': 2, 'servo-run': 1, 'gun-boot': 1, 'arc-zap': 2, 'clamp-on': 2,
  'shot-shell': 3, 'shot-rocket': 2, 'shot-arc': 3, 'shot-flame': 2, 'shot-mortar': 2,
  'shot-beam': 3, 'shot-bell': 2, 'shot-core': 2, 'lob-launch': 3, 'missile-launch': 3,
  'impact-hot': 3, boom: 3, 'boom-arc': 2, 'boom-bell': 2, 'boom-lance': 1, 'stomp-boom': 3,
  battery: 3, whistle: 3, charge: 2, 'rumble-up': 2, 'bell-ticks': 1,
  'step-gallop': 3, 'step-heavy': 3, 'step-boss': 3, 'death-heavy': 2, 'death-boss': 1,
  windup: 2, blade: 2, bite: 3, drill: 1, ram: 1, jet: 2, scrape: 3,
  groan: 2, pipes: 1, toll: 1, hatch: 2, 'part-break': 3,
  'wall-crack-stone': 2, 'wall-crack-steel': 2, 'wall-break-stone': 2, 'wall-break-steel': 2,
  'wall-mend-stone': 2, 'wall-mend-steel': 2, 'wall-collapse-stone': 2, 'wall-collapse-steel': 2,
  'crush-hedge': 2, 'crush-wood': 2, 'crush-stone': 2, 'building-collapse': 2,
  'war-cut': 2, 'war-collapse': 2, 'war-topple': 1, 'outpost-charge': 1, 'outpost-collapse': 1,
  siren: 1, klaxon: 1, 'klaxon-low': 1, 'horn-heavy': 1, 'all-clear': 1, 'line-lost': 1,
  'line-retaken': 1, 'boss-arrives': 1, 'ending-win': 1, 'ending-loss': 1, 'jet-approach': 1, chute: 1,
  'loop-buzz': 1, 'loop-rotor': 1, 'loop-turbine': 1, 'loop-treads': 1,
  'loop-fire': 1, 'loop-flight': 1, 'loop-pedal': 1,
};

export const INVASION_SAMPLE_GROUPS = Object.freeze(Object.fromEntries(
  Object.entries(counts).map(([name, count]) => [name,
    Array.from({ length: count }, (_, i) => `${name}-${i + 1}.ogg`)])));
export const INVASION_LOOP_GROUPS = Object.freeze(Object.keys(counts).filter(key => key.startsWith('loop-')));
export const INVASION_SAMPLE_MANIFEST = Object.freeze(Object.fromEntries(
  Object.entries(INVASION_SAMPLE_GROUPS).flatMap(([name, files]) => files.map((file, i) =>
    [`${name}.${i + 1}`, `${ROOT}/${file}`]))));
export const INVASION_AUDIO_URLS = Object.freeze(Object.values(INVASION_SAMPLE_MANIFEST));

/** Sustained sources belong to the same loop owners as their procedural equivalents. */
export function startLoop(ctx, buffer, dest, rate = 1, offset = 0) {
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  source.playbackRate.value = rate;
  source.connect(dest);
  source.start(ctx.currentTime, offset * buffer.duration);
  return source;
}

export class InvasionBank {
  constructor() {
    this.ctx = null;
    this.samples = new LocalSampleBank({ getContext: () => this.ctx });
    this.last = new Map();
    this.controller = null;
  }

  load(ctx, fetchImpl = globalThis.fetch) {
    if (this.ctx === ctx || typeof ctx?.decodeAudioData !== 'function' || typeof fetchImpl !== 'function') return;
    this.clear();
    this.ctx = ctx;
    this.controller = new AbortController();
    const { signal } = this.controller;
    const queue = Object.entries(INVASION_SAMPLE_MANIFEST).sort(([a], [b]) => a.split('.')[1] - b.split('.')[1]);
    // Keep requests and decodes bounded, especially on mobile. Each result is usable immediately.
    const worker = async () => {
      while (queue.length && !signal.aborted) {
        const [slot, url] = queue.shift();
        await this.samples.load({ [slot]: url }, path => fetchImpl(path, { signal }));
      }
    };
    return Promise.all(Array.from({ length: 4 }, worker));
  }

  clear() {
    this.controller?.abort();
    this.controller = null;
    this.ctx = null;
    this.samples.clear();
    this.last.clear();
  }

  loop(kind) { return this.samples.getBuffer(`loop-${kind}.1`); }

  take(name, random) {
    const ready = [];
    for (let i = 1; i <= counts[name]; i++) {
      const buffer = this.samples.getBuffer(`${name}.${i}`);
      if (buffer) ready.push(buffer);
    }
    if (!ready.length) return null;
    const last = ready.indexOf(this.last.get(name));
    if (ready.length > 1 && last >= 0) ready.splice(last, 1);
    const buffer = ready[Math.floor(random() * ready.length)];
    this.last.set(name, buffer);
    return buffer;
  }

  /** Render into the admitted Kit so delays, stealing, air, panning and release work unchanged. */
  play(k, name, { size, gain = 1, rate = 1, cutoff, seconds, delay = 0 } = {}) {
    const buffer = this.take(name, k.random);
    if (!buffer) return false;
    if (size > 0) {
      // Larger bodies already have their own recordings. Pitch relative to that class.
      const weight = Math.max(0.3, Math.min(12, size));
      rate *= Math.pow(weight, -0.22);
      gain *= Math.min(1.13, Math.pow(weight, 0.16));
    }
    if (counts[name] > 1) rate *= k.rnd(0.955, 1.045);
    const source = k.ctx.createBufferSource();
    source.buffer = buffer;
    let offset = 0;
    if (seconds > 0) {
      // Keep the landing, bolt stop or crescendo at the very end even on a short warning.
      rate = Math.min(1.36 * rate, buffer.duration / seconds);
      offset = Math.max(0, buffer.duration - seconds * rate);
    }
    source.playbackRate.value = rate;
    const start = k.t0 + delay, duration = (buffer.duration - offset) / rate;
    const dest = cutoff ? k.filter('lowpass', cutoff, 0.65) : k.out;
    const amp = k.gain(gain, dest);
    if (offset > 0.0001) {
      amp.gain.setValueAtTime(0, start);
      amp.gain.linearRampToValueAtTime(gain, start + Math.min(0.018, duration * 0.1));
    }
    source.connect(amp);
    k.nodes.push(source);
    k.run(source, start, start + duration, offset);
    return true;
  }
}
