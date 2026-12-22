// Private to Invasion. No fetch until this mode has a running AudioContext.
// See docs/audio/invasion-sounds.md and /assets/audio/invasion/CREDITS.txt.
import { LocalSampleBank } from '../../audio/samples.js';

const ROOT = '/assets/audio/invasion';
const extras = {
  'bertha-shot': 1, 'bertha-pass': 1, 'bertha-impact': 1, 'bertha-buried': 1, 'bertha-bell': 1,
  'bertha-clods': 1, 'bertha-ready': 1, 'bertha-lay': 1, 'bertha-move': 1,
  'calls-train': 1, 'calls-bell-fall': 1, 'calls-toll': 1, 'calls-ring': 1, 'calls-crack': 1,
  'calls-bell-burst': 1, 'calls-horn': 1, 'calls-rails': 1, 'calls-slap': 2, 'calls-bonk': 1,
  'calls-derail': 1, 'calls-squeal': 2, 'calls-pump': 1, 'calls-hive': 1, 'calls-buzz': 2,
  'calls-hive-pops': 1,
  'airship-fall': 1, 'airship-pedal': 1, 'airship-manual': 1, 'airship-solo': 1, 'airship-dying': 1,
  'airship-dong': 1, 'airship-inside': 1, 'airship-ignite': 1, 'airship-groan': 1, 'airship-crash': 1,
  'strider-step': 3, 'strider-bell': 1, 'strider-doors': 1, 'strider-slam': 1, 'strider-kneel': 1,
  'strider-rise': 1, 'strider-pour': 1, 'strider-clink': 1, 'strider-valve': 1, 'strider-boil': 1,
  'strider-crockery': 1,
  'contraptions-spring': 1, 'contraptions-jam': 1, 'contraptions-creak': 1, 'contraptions-drum': 1,
  'contraptions-choke': 1, 'contraptions-clear': 1, 'contraptions-grind': 2, 'contraptions-winch': 1,
  'contraptions-swoosh': 1, 'contraptions-ball-hit': 2, 'contraptions-treb': 1, 'contraptions-land': 1,
  'contraptions-splash': 1, 'contraptions-topple': 1,
  'relics-strike': 2, 'relics-strike-big': 1, 'relics-note': 1, 'relics-chord': 1, 'relics-pop': 1,
  'relics-ping': 1, 'relics-well': 1, 'relics-crush': 1,
  'litany-step': 2, 'litany-deflate': 1, 'litany-pop': 2, 'litany-break': 1,
  'bestiary-squeal': 1, 'bestiary-take': 1, 'bestiary-burst': 1, 'bestiary-knock': 2, 'bestiary-unfold': 1,
  'bestiary-chomp': 2, 'bestiary-snap': 1,
  'overkill-rank': 5, 'overkill-pipe': 1, 'overkill-trick': 1, 'overkill-stops': 1, 'overkill-tutti': 1,
  'encore-cards': 1, 'encore-go': 1, 'encore-home': 1, 'encore-glass': 1, 'encore-clap': 3,
};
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
  ...extras,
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
  /** `whole` false leaves the extras to their synthetic recipes: decoded, their takes are another 35 MiB. */
  constructor({ whole = true } = {}) {
    this.whole = whole;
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
    const base = [], later = [];
    for (const entry of Object.entries(INVASION_SAMPLE_MANIFEST)) {
      (Object.hasOwn(extras, entry[0].split('.')[0]) ? later : base).push(entry);
    }
    // Keep requests and decodes bounded, especially on mobile. Each result is usable immediately.
    const worker = async queue => {
      while (queue.length && !signal.aborted) {
        const [slot, url] = queue.shift();
        await this.samples.load({ [slot]: url }, path => fetchImpl(path, { signal }));
      }
    };
    const loadBatch = queue => {
      queue.sort(([a], [b]) => a.split('.')[1] - b.split('.')[1]);
      return Promise.all(Array.from({ length: 4 }, () => worker(queue)));
    };
    return loadBatch(base).then(() => (this.whole ? loadBatch(later) : undefined));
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
  play(k, name, options) {
    // Resolve the entire chord before scheduling anything. A missing stop falls back as a unit.
    const parts = Array.isArray(name) ? name : [{ name, ...options }];
    const buffers = parts.map(p => p.take ? this.samples.getBuffer(`${p.name}.${p.take}`) : this.take(p.name, k.random));
    if (buffers.some(buffer => !buffer)) return false;
    parts.forEach((p, i) => this.start(k, buffers[i], p));
    return true;
  }

  start(k, buffer, { name, take, size, gain = 1, rate = 1, cutoff, seconds, delay = 0,
    marker, tail, length, release, dest = k.out }) {
    if (size > 0) {
      // Larger bodies already have their own recordings. Pitch relative to that class.
      const weight = Math.max(0.3, Math.min(12, size));
      rate *= Math.pow(weight, -0.22);
      gain *= Math.min(1.13, Math.pow(weight, 0.16));
    }
    if (!take && counts[name] > 1) rate *= k.rnd(0.955, 1.045);
    const source = k.ctx.createBufferSource();
    source.buffer = buffer;
    const start = k.t0 + delay;
    let offset = 0, duration = buffer.duration / rate, afterRate;
    if (seconds > 0) {
      // Cue the landing at 'seconds'. For a short warning enter partway through the approach.
      const landing = marker ?? buffer.duration;
      rate = Math.min(1.36 * rate, landing / seconds);
      offset = Math.max(0, landing - seconds * rate);
      duration = seconds;
      if (marker) {
        // Keep the impact decay at normal pitch. A flyover also has an explicit time to recede.
        const remaining = buffer.duration - marker;
        const after = tail ?? remaining;
        afterRate = Math.min(1.36, remaining / after);
        duration += after;
        release = Math.min(0.085, after * 0.3);
      }
    }
    source.playbackRate.value = rate;
    if (afterRate) source.playbackRate.setValueAtTime(afterRate, start + seconds);
    if (length) duration = Math.min(length, duration);
    const amp = k.gain(gain, cutoff ? k.filter('lowpass', cutoff, 0.65) : dest);
    if (offset > 0.0001) {
      amp.gain.setValueAtTime(0, start);
      amp.gain.linearRampToValueAtTime(gain, start + Math.min(0.018, duration * 0.1));
    }
    if (release) {
      amp.gain.setValueAtTime(gain, start + Math.max(0, duration - release));
      amp.gain.linearRampToValueAtTime(0, start + duration);
    }
    source.connect(amp);
    k.nodes.push(source);
    k.run(source, start, start + duration, offset);
  }
}
