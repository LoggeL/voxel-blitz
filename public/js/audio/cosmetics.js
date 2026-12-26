import { CAREER_CATALOG } from '../../../shared/career.js';
import { shortVoice } from './short-voice.js';
import { assetUrl } from '../boot/asset-url.js';
import { sliderToGain } from './volume-curve.js';

export const COSMETIC_AUDIO_CHANNELS = Object.freeze({
  kill: Object.freeze({ key: 'vb-cosmetic-kill-volume', volume: 0.7, seconds: 0.5 }),
  death: Object.freeze({ key: 'vb-cosmetic-death-volume', volume: 0.6, seconds: 1.1 }),
  victory: Object.freeze({ key: 'vb-cosmetic-victory-volume', volume: 0.7, seconds: 4.5 }),
});

export function cosmeticSoundUrl(id, cue) {
  if (!Object.hasOwn(COSMETIC_AUDIO_CHANNELS, cue) || !CAREER_CATALOG.some(item => item.id === id && item.kind === 'sound')) return null;
  return `/assets/audio/cosmetics/${id}/${cue}.ogg`;
}

// These takes have similar RMS levels but very different spectra. The High
// Noon strike is concentrated at 4 kHz, the Overdrive pulse around 50 Hz.
export function cosmeticTrim(id, cue) {
  if (id === 'high-noon' && cue === 'kill') return 0.61;
  return id === 'overdrive' ? 1.16 : 1;
}

// Keep the dry sub intact. A quiet parallel saturation path makes its upper
// harmonics audible on small speakers without triggering a second note.
let overdriveCurve;
function addOvertones(ctx, voice) {
  if (!ctx.createWaveShaper || !ctx.createBiquadFilter) return [];
  overdriveCurve ??= Float32Array.from({ length: 513 }, (_, i) => Math.tanh((i / 256 - 1) * 21));
  const drive = ctx.createWaveShaper();
  drive.curve = overdriveCurve;
  const high = ctx.createBiquadFilter();
  high.type = 'highpass';
  high.frequency.value = 185;
  high.Q.value = 0.5;
  const wet = ctx.createGain();
  wet.gain.value = 0.18;
  voice.source.connect(drive).connect(high).connect(wet).connect(voice.gain);
  return [drive, high, wet];
}

/** Short cosmetic cues share the game's master bus; never replay a delayed kill after loading. */
export class CosmeticAudio {
  constructor(engine, { fetcher = (...args) => fetch(...args), storage = () => globalThis.localStorage } = {}) {
    this.engine = engine;
    this.fetcher = fetcher;
    this.storage = storage;
    this.buffers = new Map();
    this.loading = new Map();
    this.voices = new Map();
    this.epoch = 0;
  }

  preload() {
    const ctx = this.engine.ctx;
    if (!ctx || ctx.state === 'closed') return Promise.resolve();
    const tasks = [];
    for (const item of CAREER_CATALOG.filter(item => item.kind === 'sound')) {
      for (const cue of Object.keys(COSMETIC_AUDIO_CHANNELS)) {
        const url = cosmeticSoundUrl(item.id, cue);
        if (this.buffers.has(url)) continue;
        if (!this.loading.has(url)) {
          const epoch = this.epoch;
          const task = this.fetcher(assetUrl(url)).then(response => {
            if (!response.ok) throw new Error('Cosmetic audio unavailable');
            return response.arrayBuffer();
          }).then(bytes => ctx.decodeAudioData(bytes)).then(buffer => {
            if (epoch === this.epoch && ctx === this.engine.ctx) this.buffers.set(url, buffer);
          }).catch(() => {}).finally(() => { if (this.loading.get(url) === task) this.loading.delete(url); });
          this.loading.set(url, task);
        }
        tasks.push(this.loading.get(url));
      }
    }
    return Promise.all(tasks);
  }

  volume(cue) {
    const config = COSMETIC_AUDIO_CHANNELS[cue];
    try {
      const raw = this.storage()?.getItem(config.key);
      if (raw !== null && raw !== undefined && raw !== '') {
        const value = Number(raw);
        if (Number.isFinite(value)) return Math.max(0, Math.min(1, value));
      }
    } catch {}
    return config.volume;
  }

  play(id, cue) {
    const url = cosmeticSoundUrl(id, cue);
    const config = COSMETIC_AUDIO_CHANNELS[cue];
    if (cue !== 'victory' && this.voices.has('victory')) return true;
    if (!url || !config) return false;
    const volume = this.volume(cue);
    if (volume <= 0) { this.stop(cue); return true; }
    const ctx = this.engine.ctx;
    const buffer = this.buffers.get(url);
    if (!buffer || !ctx || ctx.state !== 'running' || !this.engine.bus || globalThis.document?.hidden) return false;
    // One melodic event at a time, including fast multi-kills and a kill that ends the match.
    this.stop();
    // Let the hit tick, own injury or round stinger speak first. These starts
    // are owned by the voice, so death, respawn or leave can still cancel them.
    const delay = cue === 'kill' ? 0.048 : cue === 'death' ? 0.105 : 0.16;
    let layers;
    const voice = shortVoice(ctx, this.engine.bus, buffer, {
      at: ctx.currentTime + delay, duration: Math.min(buffer.duration, config.seconds),
      level: sliderToGain(volume) * 0.65 * cosmeticTrim(id, cue), attack: 0.004, release: 0.04,
      onEnd: () => {
        layers?.forEach(node => node.disconnect());
        if (this.voices.get(cue) === voice) this.voices.delete(cue);
      },
    });
    if (id === 'overdrive') layers = addOvertones(ctx, voice);
    this.voices.set(cue, voice);
    return true;
  }

  stop(cue, fade = 0.012) {
    for (const [key, voice] of this.voices) {
      if (cue && key !== cue) continue;
      voice.stop(globalThis.document?.hidden ? 0 : fade);
      this.voices.delete(key);
    }
  }

  clear() { this.epoch++; this.stop(undefined, 0); this.buffers.clear(); this.loading.clear(); }
}
