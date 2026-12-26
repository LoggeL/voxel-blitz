import { rampLevel } from './short-voice.js';
import { assetUrl } from '../boot/asset-url.js';
import { DEFAULT_MUSIC_VOLUME, clampUnitVolume, sliderToGain } from './volume-curve.js';

export const DEFAULT_MENU_TRACK = '/assets/audio/music/menu-foundry-assault.ogg';
// Calibrated directly into musicBus -> headroom -> safety (without the SFX
// compressor's +6.3 dB makeup boost). Full 100% sits near -29 LUFS; default
// 60% sits comfortably near -38 LUFS.
export const MENU_GAIN = 0.24;
const FADE_IN_SECONDS = 0.65;
const FADE_OUT_SECONDS = 0.55;
const VOLUME_RAMP_SECONDS = 0.04;

/** Owns one decoded, restartable menu loop outside the bounded SFX voice pool. */
export class MenuMusicLoop {
  constructor({ getContext, getDestination, url = DEFAULT_MENU_TRACK, volume = DEFAULT_MUSIC_VOLUME / 100 } = {}) {
    if (typeof getContext !== 'function' || typeof getDestination !== 'function') {
      throw new TypeError('MenuMusicLoop requires audio context and destination getters');
    }
    this._getContext = getContext;
    this._getDestination = getDestination;
    this._url = url;
    this._buffer = null;
    this._loadPromise = null;
    this._voice = null;
    this._retiringVoices = new Set();
    this._wanted = false;
    this._generation = 0;
    this._volume = clampUnitVolume(volume, 0);
  }

  _targetGain() {
    return MENU_GAIN * sliderToGain(this._volume);
  }

  async start(fetchImpl = globalThis.fetch) {
    this._wanted = true;
    if (this._voice) return true;
    const generation = ++this._generation;
    const buffer = await this._load(fetchImpl);
    if (!buffer || !this._wanted || generation !== this._generation) return false;

    const ctx = this._getContext();
    const destination = this._getDestination();
    if (!ctx || ctx.state === 'closed' || !destination) return false;

    // A rapid return during fade-out should carry on at the same beat and
    // level. The old source has a scheduled stop, so transfer its playhead.
    const now = ctx.currentTime;
    let offset = 0;
    let level = 0;
    for (const retiring of this._retiringVoices) {
      if (retiring.until > now && buffer.duration > 0) {
        offset = (now - retiring.origin) % buffer.duration;
        if (this._volume > 0) level = retiring.gain.gain.value;
      }
      try { retiring.source.stop(now); } catch (_) {}
      this._cleanupVoice(retiring);
    }

    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    source.buffer = buffer;
    source.loop = true;
    gain.gain.setValueAtTime(level, now);
    gain.gain.linearRampToValueAtTime(this._targetGain(), now + FADE_IN_SECONDS);
    source.connect(gain).connect(destination);
    const voice = { source, gain, origin: now - offset };
    this._voice = voice;
    source.onended = () => this._cleanupVoice(voice);
    source.start(now, offset);
    return true;
  }

  setVolume(value) {
    const next = Number(value);
    if (!Number.isFinite(next)) return this._volume;
    const volume = Math.max(0, Math.min(1, next));
    if (this._volume === volume) return this._volume;
    this._volume = volume;
    const ctx = this._getContext();
    if (!ctx || ctx.state === 'closed') return this._volume;
    if (this._voice) {
      rampLevel(this._voice.gain.gain, ctx.currentTime, this._targetGain(), VOLUME_RAMP_SECONDS);
    }
    if (this._volume === 0) {
      for (const retiring of this._retiringVoices) {
        const now = ctx.currentTime;
        if (retiring.until <= now + VOLUME_RAMP_SECONDS) continue;
        retiring.until = now + VOLUME_RAMP_SECONDS;
        rampLevel(retiring.gain.gain, now, 0, VOLUME_RAMP_SECONDS);
        retiring.source.stop(retiring.until);
      }
    }
    return this._volume;
  }

  stop(fadeSeconds = FADE_OUT_SECONDS) {
    this._wanted = false;
    this._generation++;
    const voice = this._voice;
    if (!voice) return false;
    this._voice = null;
    this._retiringVoices.add(voice);

    const ctx = this._getContext();
    const seconds = Number(fadeSeconds);
    const fade = Number.isFinite(seconds) ? Math.max(0, seconds) : FADE_OUT_SECONDS;
    const now = ctx?.currentTime || 0;
    // A suspended clock cannot run a fade. Retire the loop now so it won't
    // briefly play over the match on the next unlock gesture.
    if (!fade || ctx?.state !== 'running') {
      try { voice.source.stop(now); } catch (_) {}
      this._cleanupVoice(voice);
      return true;
    }
    try {
      voice.until = now + fade;
      rampLevel(voice.gain.gain, now, 0, fade);
      voice.source.stop(voice.until);
    } catch (_) {
      this._cleanupVoice(voice);
    }
    return true;
  }

  dispose() {
    this._wanted = false;
    this._generation++;
    const voice = this._voice;
    this._voice = null;
    const voices = voice
      ? [voice, ...this._retiringVoices]
      : [...this._retiringVoices];
    this._retiringVoices.clear();
    for (const ownedVoice of voices) {
      try { ownedVoice.source.stop(); } catch (_) {}
      this._cleanupVoice(ownedVoice);
    }
    this._buffer = null;
    this._loadPromise = null;
  }

  async _load(fetchImpl) {
    if (this._buffer) return this._buffer;
    if (this._loadPromise) return this._loadPromise;
    const ctx = this._getContext();
    if (!ctx || typeof ctx.decodeAudioData !== 'function' || typeof fetchImpl !== 'function') {
      return null;
    }

    const loading = (async () => {
      try {
        const response = await fetchImpl(assetUrl(this._url));
        if (!response?.ok) return null;
        const buffer = await ctx.decodeAudioData(await response.arrayBuffer());
        if (this._loadPromise !== loading) return null;
        this._buffer = buffer;
        return buffer;
      } catch (_) {
        return null;
      }
    })();
    this._loadPromise = loading;
    try { return await loading; }
    finally { if (this._loadPromise === loading) this._loadPromise = null; }
  }

  _cleanupVoice(voice) {
    if (!voice) return;
    if (this._voice === voice) this._voice = null;
    this._retiringVoices.delete(voice);
    voice.source.onended = null;
    try { voice.source.disconnect(); } catch (_) {}
    try { voice.gain.disconnect(); } catch (_) {}
  }
}
