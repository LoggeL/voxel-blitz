import { announcerCueInfo } from '../../../shared/announcer.js';
import { shortVoice } from './short-voice.js';
import { channelBus } from './sound-mix.js';

export const ANNOUNCER_GAIN = 0.46;
export const ANNOUNCER_COALESCE_MS = 80;

// Measured integrated loudness of the shipped arena clips. Match them to
// Triple Kill before mixing with the objective and pilot packs (~-13 LUFS).
const ARENA_LUFS = Object.freeze({
  doublekill: -12.2, triplekill: -11.3, multikill: -9.2, ultrakill: -9.9,
  monsterkill: -12.7, rampage: -11.4, godlike: -11,
});

export function announcerGain(cue) {
  if (!announcerCueInfo(cue)) return 0;
  const trimDb = ARENA_LUFS.triplekill - (ARENA_LUFS[cue] ?? -13);
  return ANNOUNCER_GAIN * 10 ** (trimDb / 20);
}

/** One local voice. A burst keeps its strongest call and never builds a speech queue. */
export class AnnouncerVoice {
  constructor(engine, getBuffer, {
    schedule = (callback, delay) => setTimeout(callback, delay),
    cancel = timer => clearTimeout(timer),
    hidden = () => globalThis.document?.hidden === true,
  } = {}) {
    Object.assign(this, { engine, getBuffer, schedule, cancel, hidden });
    this.pending = null;
    this.timer = null;
    this.voice = null;
    /** Buffers handed over by other loaders (Conquest objective calls), keyed by cue id. */
    this.extraBuffers = new Map();
  }

  /** Register a decoded buffer for a whitelisted cue (objective calls load lazily in Conquest). */
  registerBuffer(cue, buffer) {
    if (!announcerCueInfo(cue) || !buffer) return false;
    this.extraBuffers.set(cue, buffer);
    return true;
  }

  _buffer(cue) {
    return this.getBuffer(cue) || this.extraBuffers.get(cue) || null;
  }

  play(cue) {
    const info = announcerCueInfo(cue);
    if (!info) return false;
    if (this.engine.ctx?.state !== 'running' || !this.engine.bus || this.hidden()) {
      this.stop();
      return false;
    }
    if (!this._buffer(cue)) return false;
    // Objective calls rank below every multikill call (priorities < 2).
    const priority = info.priority;
    if (this.pending && announcerCueInfo(this.pending).priority >= priority) return true;
    if (this.voice && this.engine.now < this.voice.until && this.voice.priority >= priority) return true;
    this.pending = cue;
    if (this.timer === null) {
      this.timer = this.schedule(() => {
        this.timer = null;
        const selected = this.pending;
        this.pending = null;
        this._start(selected);
      }, ANNOUNCER_COALESCE_MS);
    }
    return true;
  }

  _start(cue) {
    const ctx = this.engine.ctx;
    const buffer = this._buffer(cue);
    if (!buffer || ctx?.state !== 'running' || !this.engine.bus || this.hidden()) return;
    const at = this._stopVoice() ?? ctx.currentTime;
    const voice = shortVoice(ctx, channelBus(this.engine, 'voice'), buffer, {
      at, level: announcerGain(cue), attack: 0.008, release: 0.02,
      onEnd: () => { if (this.voice === voice) this.voice = null; },
    });
    voice.priority = announcerCueInfo(cue).priority;
    this.voice = voice;
  }

  _stopVoice() {
    if (!this.voice) return;
    const voice = this.voice;
    this.voice = null;
    return voice.stop(this.hidden() ? 0 : 0.012);
  }

  stop() {
    if (this.timer !== null) this.cancel(this.timer);
    this.timer = null;
    this.pending = null;
    this._stopVoice();
  }
}
