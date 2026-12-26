// Bounded output graphs for positional, rapid-fire, and human voices.
//
// Priority (opts.priority, 0..3) decides who survives a full pool:
//   3  battlefield anchors: explosions at range, tank cannon, hull destruction
//   2  weapon reports and blasts
//   1  sustained loops (engines, rotors, gun loops, fire)
//   0  impacts, debris, ambience
// The least important voice is evicted first; equal priorities stay FIFO.
//
// Range (opts.range): 'near' (default) rolls off to 170 m; 'far' keeps heavy
// sources (explosions, tank fire, destruction booms) audible to 400 m. A
// `lowpass` (Hz) inserts a filter for the distant, muffled "far layer".
// Channel (opts.channel): a kind of sound with its own volume (sound-mix.js).
import { acousticPosition, buildEnvironmentVoice } from './environment.js';
import { byLoad, load } from '../engine/load-level.js';
import { channelBus } from './sound-mix.js';

export const MAX_POSITIONAL_VOICES = 24;
export const VOICE_PRIORITY = Object.freeze({ ambient: 0, loop: 1, weapon: 2, anchor: 3 });
export const VOICE_RANGES = Object.freeze({
  near: Object.freeze({ refDistance: 7, maxDistance: 170, rolloffFactor: 1.05 }),
  far: Object.freeze({ refDistance: 12, maxDistance: 400, rolloffFactor: 0.9 }),
});
const MAX_VOICES = 48;
/** Every spatial voice is a convolution on the audio thread: a struggling machine carries fewer. */
const positionalCap = () => byLoad(MAX_POSITIONAL_VOICES, MAX_POSITIONAL_VOICES, 20, 14);
const MAX_HUMAN_VOICES = 4;
const CLEANUP_GRACE = 0.5;
const FIRE_LIMIT = { lmg: 6, revolver: 4 };
const AXES = ['positionX', 'positionY', 'positionZ'];
const voicePriority = opts => Math.max(0, Math.min(3, Number(opts?.priority) || 0));

export class VoicePool {
  constructor(engine) {
    if (!engine || typeof engine._registerVoicePool !== 'function') {
      throw new TypeError('VoicePool requires an AudioEngine');
    }
    this._engine = engine;
    this._positional = [];
    this._voices = [];
    this._byOutput = new Map();
    this._cleanupTimers = new Set();
    this._humanActive = [];
    this._lmgActive = [];
    this._revolverActive = [];
    this._fireActive = {
      lmg: this._lmgActive,
      revolver: this._revolverActive,
    };
    this._fireLists = [this._lmgActive, this._revolverActive];
    engine._registerVoicePool(this);
  }

  acquire(opts, lifetimeSec) {
    const activeCtx = this._context();
    const lifetime = lifetimeSec || 1.4;
    const now = activeCtx.currentTime;
    this._pruneVoices(now);

    const output = activeCtx.createGain();
    // Refused here, before a panner and a room are built for a voice nobody will hear.
    if (this._refuses(opts, now)) {
      output.disconnect();
      return output;
    }
    let panner = null;
    let lowpass = null;
    let last = output;
    const cutoff = opts && Number.isFinite(opts.lowpass) && opts.lowpass > 0 ? opts.lowpass
      : opts && opts.muffled ? 480 : 0;
    if (cutoff) {
      lowpass = activeCtx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = cutoff;
      lowpass.Q.value = 0.6;
      last.connect(lowpass);
      last = lowpass;
    }
    if (opts && Array.isArray(opts.pos) && activeCtx.createPanner) {
      const range = VOICE_RANGES[opts.range] || VOICE_RANGES.near;
      panner = activeCtx.createPanner();
      // Debris keeps its side but not its height once the machine struggles; shots and engines keep both.
      panner.panningModel = load.level >= 2 && voicePriority(opts) === 0 ? 'equalpower' : 'HRTF';
      panner.distanceModel = 'inverse';
      panner.refDistance = range.refDistance;
      panner.maxDistance = range.maxDistance;
      panner.rolloffFactor = range.rolloffFactor;
      this._movePanner(panner, opts.pos, activeCtx);
    }

    const channel = opts?.channel ?? null;
    const bus = channel ? channelBus(this._engine, channel) : this._engine.bus;
    const graph = this._engine.environmentGraph?.(opts);
    const environment = graph
      ? buildEnvironmentVoice(activeCtx, last, panner, graph, bus) : null;
    if (!environment) {
      if (panner) last.connect(panner).connect(bus);
      else last.connect(bus);
    }

    const entry = {
      out: output,
      panner,
      lowpass,
      environment,
      environmentSelf: !Array.isArray(opts?.pos),
      source: Array.isArray(opts?.pos) ? opts.pos.slice(0, 3) : null,
      acousticKind: opts?.acousticKind || 'world',
      channel,
      acousticAt: -Infinity,
      acousticDeferred: false,
      priority: voicePriority(opts),
      until: now + lifetime + CLEANUP_GRACE,
      timer: null,
      cleanups: [],
      closed: false,
    };
    this._voices.push(entry);
    this._byOutput.set(output, entry);
    if (panner) this._positional.push(entry);
    // A blast arrives before the block-break events it causes. Keep those
    // quieter voices from stealing the blast before its first audio frame.
    // Include the new voice in selection so lower-priority arrivals cannot
    // evict an all-important pool. Equal priorities retain FIFO behavior.
    while (this._positional.length > positionalCap()) {
      this._cleanupVoice(this._leastImportantVoice(this._positional));
    }
    while (this._voices.length > MAX_VOICES) {
      this._cleanupVoice(this._leastImportantVoice(this._voices));
    }
    // A rejected voice must not spend any of the frame's voxel budget.
    if (!entry.closed) {
      if (environment) this._updateAcousticVoice(entry, true);
      entry.timer = this._scheduleCleanup(
        () => this._expireVoice(entry),
        (lifetime + CLEANUP_GRACE) * 1000,
      );
    }
    return output;
  }

  /** A full pool gives up its least important voice. True when that would be the newcomer. */
  _refuses(opts, now) {
    const list = Array.isArray(opts?.pos) && this._positional.length >= positionalCap() ? this._positional
      : this._voices.length >= MAX_VOICES ? this._voices : null;
    if (!list) return false;
    const priority = voicePriority(opts);
    for (const voice of list) if (voice.priority <= priority || voice.until <= now + CLEANUP_GRACE) return false;
    return true;
  }

  /** False for an output the full pool refused or has retired: nothing needs to be built into it. */
  live(output) { return this._byOutput.has(output); }

  acquireFire(key, opts, lifetime) {
    const routing = { priority: VOICE_PRIORITY.weapon, ...opts };
    const active = this._fireActive[key];
    const output = active ? this._acquireLimited(routing, lifetime, active, FIRE_LIMIT[key])
      : this.acquire(routing, lifetime);
    output.gain.value = 1.16;
    return output;
  }

  acquireHuman(opts, lifetime) {
    return this._acquireLimited(opts, lifetime, this._humanActive, MAX_HUMAN_VOICES);
  }

  _acquireLimited(opts, lifetime, active, limit) {
    const now = this._context().currentTime;
    for (let i = active.length - 1; i >= 0; i--) {
      const voice = active[i];
      if (voice.until <= now || !this._byOutput.has(voice.out)) active.splice(i, 1);
    }
    // Reuse a capped group's own slot before stealing an unrelated voice.
    // If only a local slot would be freed, wait for positional admission:
    // a rejected remote cue cannot retire audible local feedback.
    const oldest = active.length >= limit ? this._byOutput.get(active[0].out) : null;
    if (oldest && (oldest.panner || !Array.isArray(opts?.pos) || this._positional.length < positionalCap())) {
      this._cleanupVoice(oldest);
    }
    const output = this.acquire(opts, lifetime);
    if (this._byOutput.has(output)) {
      if (oldest && !oldest.closed) this._cleanupVoice(oldest);
      active.push({ out: output, until: now + lifetime });
    }
    return output;
  }

  addCleanup(output, cleanup) {
    const entry = this._byOutput.get(output);
    if (!entry || entry.closed) {
      try { cleanup(); } catch (_) {}
      return;
    }
    entry.cleanups.push(cleanup);
  }

  /** Extend one sustained voice without allocating another graph or timer per refresh. */
  refresh(output, opts, lifetimeSec) {
    const entry = this._byOutput.get(output);
    if (!entry || entry.closed) return false;
    const ctx = this._context();
    entry.until = ctx.currentTime + lifetimeSec + CLEANUP_GRACE;
    if (Array.isArray(opts?.pos)) entry.source = opts.pos.slice(0, 3);
    if (entry.environment && this._updateAcousticVoice(entry)) return true;
    // Follow moving sources at their refresh rate between costlier voxel
    // traces. An audible opening remains the origin until its next trace.
    if (entry.environment?.sample?.apparentPosition) return true;
    if (entry.panner && Array.isArray(opts?.pos)) {
      this._movePanner(entry.panner, entry.source, ctx, false);
    }
    return true;
  }

  updateAcoustics(force = false) {
    for (const entry of this._voices) {
      if (entry.environment) this._updateAcousticVoice(entry, false, force);
    }
  }

  /** Reapply one category channel's perceptual gain to active wet room sends without spending ray budget. */
  updateChannelLevel(id) {
    const ctx = this._engine.ctx;
    if (!ctx || ctx.state === 'closed') return;
    const level = this._engine.channelLevel?.(id) ?? 1;
    for (const entry of this._voices) {
      if (entry.closed || entry.channel !== id || !entry.environment?.sample) continue;
      entry.environment.update(entry.environment.sample, {
        self: entry.environmentSelf, kind: entry.acousticKind,
        underwater: this._engine.listenerUnderwater, level,
      });
    }
  }

  _updateAcousticVoice(entry, initial = false, force = false) {
    const ctx = this._engine.ctx;
    const refreshInterval = entry.acousticDeferred ? 1 / 60 : 0.08;
    if (!ctx || entry.closed || (!force && !initial && ctx.currentTime - entry.acousticAt < refreshInterval)) return;
    const source = entry.environmentSelf ? this._engine.listenerPos() : entry.source;
    if (!source) return;
    const sample = this._engine.sampleAcoustics(source);
    entry.acousticAt = ctx.currentTime;
    entry.acousticDeferred = !!sample.deferred;
    // The model already retains valid same-path estimates under load. A
    // deferred result is an unknown path, including after either endpoint
    // moves across unchanged cover, and must never inherit old clear audio.
    entry.environment.update(sample, { self: entry.environmentSelf, kind: entry.acousticKind,
      underwater: this._engine.listenerUnderwater,
      // The rooms are shared by every kind of sound, so its level has to ride on the voice's own sends.
      level: entry.channel ? this._engine.channelLevel?.(entry.channel) ?? 1 : 1,
      immediate: initial || sample.deferred });
    if (entry.panner) {
      this._movePanner(entry.panner,
        acousticPosition(sample, source, this._engine.listenerPos()), ctx, initial);
    }
    // A short diagnostics history retains transients after normal pool cleanup.
    // No audio samples, graph nodes or mutable world references escape here.
    if (initial || force) this._engine.recordAcoustics(entry);
    return true;
  }

  clearEnvironment() {
    for (const entry of [...this._voices]) if (entry.environment) this._cleanupVoice(entry);
  }

  acousticsDiagnostics() {
    return this._voices.filter(entry => entry.environment).map(entry => ({
      source: entry.source?.slice() || null, self: entry.environmentSelf,
      kind: entry.acousticKind, pending: entry.acousticDeferred, sample: entry.environment.sample
        ? { ...entry.environment.sample,
          apparentPosition: entry.environment.sample.apparentPosition?.slice() || null } : null,
    }));
  }

  release(output) {
    this._cleanupVoice(this._byOutput.get(output));
  }

  _expireVoice(entry) {
    if (entry.closed) return;
    const ctx = this._engine.ctx;
    // A suspended audio clock must not leave a cleanup timer rescheduling forever.
    const remaining = ctx?.state === 'running' ? entry.until - ctx.currentTime : 0;
    if (remaining > 0.001) {
      entry.timer = this._scheduleCleanup(() => this._expireVoice(entry), remaining * 1000);
    } else this._cleanupVoice(entry);
  }

  disposeAll() {
    while (this._voices.length) this._cleanupVoice(this._voices[0]);
    for (const handle of this._cleanupTimers) clearTimeout(handle);
    this._cleanupTimers.clear();
    this._positional.length = 0;
    this._voices.length = 0;
    this._humanActive.length = 0;
    this._lmgActive.length = 0;
    this._revolverActive.length = 0;
    this._byOutput.clear();
  }

  _context() {
    const activeCtx = this._engine.ctx;
    if (!activeCtx || activeCtx.state === 'closed' || !this._engine.bus) {
      throw new Error('AudioEngine context is not ready');
    }
    return activeCtx;
  }

  _leastImportantVoice(voices) {
    // Grace covers scheduler jitter. An already finished report in that
    // window should not silence a new footstep or a still running engine.
    const grace = this._engine.ctx.currentTime + CLEANUP_GRACE;
    let candidate = voices[0];
    for (let i = 0; i < voices.length; i++) {
      if (voices[i].until <= grace) return voices[i];
      if (voices[i].priority < candidate.priority) candidate = voices[i];
    }
    return candidate;
  }

  _scheduleCleanup(cleanup, delayMs) {
    const handle = setTimeout(() => {
      this._cleanupTimers.delete(handle);
      cleanup();
    }, delayMs);
    this._cleanupTimers.add(handle);
    return handle;
  }

  _cleanupVoice(entry) {
    if (!entry || entry.closed) return;
    entry.closed = true;
    if (entry.timer != null) {
      clearTimeout(entry.timer);
      this._cleanupTimers.delete(entry.timer);
    }
    for (let i = 0; i < entry.cleanups.length; i++) {
      try { entry.cleanups[i](); } catch (_) {}
    }
    try { entry.panner?.disconnect(); } catch (_) {}
    try { entry.lowpass?.disconnect(); } catch (_) {}
    try { entry.environment?.dispose(); } catch (_) {}
    try { entry.out.disconnect(); } catch (_) {}
    this._removeEntry(this._voices, entry);
    this._removeEntry(this._positional, entry);
    this._byOutput.delete(entry.out);

    for (let listIndex = 0; listIndex < this._fireLists.length; listIndex++) {
      const active = this._fireLists[listIndex];
      for (let i = active.length - 1; i >= 0; i--) {
        if (active[i].out === entry.out) active.splice(i, 1);
      }
    }
    for (let i = this._humanActive.length - 1; i >= 0; i--) {
      if (this._humanActive[i].out === entry.out) this._humanActive.splice(i, 1);
    }
  }

  _pruneVoices(now) {
    // cleanupVoice removes from this array, so advance only when an entry stays.
    for (let i = 0; i < this._voices.length;) {
      const entry = this._voices[i];
      if (entry.until <= now) this._cleanupVoice(entry);
      else i++;
    }
  }

  _movePanner(panner, pos, activeCtx, immediate = true) {
    if (panner.positionX) {
      const now = activeCtx.currentTime;
      const aim = panner.vbAim ??= [NaN, NaN, NaN];
      for (let i = 0; i < 3; i++) {
        // Most sources stand still: a target already on its way needs no new event.
        if (!immediate && aim[i] === pos[i]) continue;
        aim[i] = pos[i];
        const parameter = panner[AXES[i]];
        if (immediate) parameter.setValueAtTime(pos[i], now);
        else {
          parameter.cancelScheduledValues(now);
          parameter.setTargetAtTime(pos[i], now, 0.025);
        }
      }
    } else {
      panner.setPosition(pos[0], pos[1], pos[2]);
    }
  }

  _removeEntry(list, entry) {
    const index = list.indexOf(entry);
    if (index >= 0) list.splice(index, 1);
  }
}
