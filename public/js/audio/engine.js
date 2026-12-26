// AudioContext ownership, master graph, lifecycle recovery, and deferred cues.
import { WorldAcoustics } from '../../../shared/world-acoustics.js';
import { MC_WATER } from '../../../shared/world/blocks.js';
import { buildEnvironmentGraph } from './environment.js';
import {
  DEFAULT_MASTER_VOLUME,
  clampUnitVolume,
  masterOutputGain,
  sliderToGain,
} from './volume-curve.js';

const GESTURE_EVENTS = ['pointerdown', 'touchend', 'keydown'];
const MAX_QUEUED_CUES = 16;
const MAX_CUE_AGE_MS = 180;

function validVector(v) {
  return Array.isArray(v) && Number.isFinite(v[0]) && Number.isFinite(v[1]) && Number.isFinite(v[2]);
}

// Camera and Web Audio use the same local axes (-Z forward, +Y up). Rotate
// both so a banked view, a spectator camera and a vertical look retain roll.
function listenerAxes(quaternion, forward) {
  if (quaternion) {
    const { x, y, z, w } = quaternion;
    const norm = x * x + y * y + z * z + w * w;
    if (Number.isFinite(norm) && norm > 1e-8) {
      const s = 2 / norm;
      return {
        fwd: [-s * (x * z + y * w), s * (x * w - y * z), s * (x * x + y * y) - 1],
        up: [s * (x * y - z * w), 1 - s * (x * x + z * z), s * (y * z + x * w)],
      };
    }
  }
  if (!validVector(forward)) return null;
  const [x, y, z] = forward;
  const length = Math.hypot(x, y, z);
  if (length < 1e-6) return null;
  const horizontal = Math.hypot(x, z);
  return {
    fwd: [x / length, y / length, z / length],
    up: horizontal < 1e-6 ? [0, 0, Math.sign(y)]
      : [-x * y / (horizontal * length), horizontal / length, -z * y / (horizontal * length)],
  };
}

// A DynamicsCompressor can overshoot on coincident attacks. Leave the mix
// linear up to 0.82, then ease those peaks towards 0.95. Halving the input
// first gives the shaper 6 dB of room before its own input clamp at +/-1.
function safetyCurve() {
  const curve = new Float32Array(4097);
  for (let i = 0; i < curve.length; i++) {
    const x = 4 * i / (curve.length - 1) - 2;
    curve[i] = Math.abs(x) <= 0.82 ? x
      : Math.sign(x) * (0.82 + 0.13 * Math.tanh((Math.abs(x) - 0.82) / 0.13));
  }
  return curve;
}

/**
 * Build the exact shared master bus/limiter graph for live or offline contexts.
 *
 * SFX voices sum into `bus` at unity so the dynamics limiter always sees a
 * consistent mix regardless of the user's volume slider; `masterGain` sits
 * *after* the limiter so turning SOUND EFFECTS down attenuates loud gunshots,
 * explosions, and quiet footsteps equally along the perceptual taper. Menu
 * music enters through `musicBus` after the SFX limiter/master so SFX mute
 * leaves music intact and music avoids the SFX compressor's makeup boost.
 */
export function buildMasterGraph(context, masterVolume = DEFAULT_MASTER_VOLUME) {
  if (!context || typeof context.createGain !== 'function' ||
      typeof context.createDynamicsCompressor !== 'function') {
    throw new TypeError('buildMasterGraph requires a WebAudio-compatible context');
  }
  const bus = context.createGain();
  bus.gain.value = 1;
  const limiter = context.createDynamicsCompressor();
  limiter.threshold.value = -12;
  limiter.knee.value = 3;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.001;
  limiter.release.value = 0.11;
  // The compressor starts with an empty detector. A short initial release
  // reduces the level drop on a quiet cue played immediately after unlock.
  if (limiter.release.setValueAtTime && limiter.release.linearRampToValueAtTime) {
    const now = context.currentTime;
    limiter.release.setValueAtTime(0.005, now);
    limiter.release.linearRampToValueAtTime(0.11, now + 0.06);
  }
  const masterGain = context.createGain();
  masterGain.gain.value = masterOutputGain(masterVolume);
  const musicBus = context.createGain();
  musicBus.gain.value = 1;
  bus.connect(limiter).connect(masterGain);
  if (!context.createWaveShaper) {
    masterGain.connect(context.destination);
    musicBus.connect(context.destination);
    return { bus, limiter, masterGain, musicBus };
  }
  const headroom = context.createGain();
  headroom.gain.value = 0.5;
  const safety = context.createWaveShaper();
  safety.curve = safetyCurve();
  masterGain.connect(headroom);
  musicBus.connect(headroom);
  headroom.connect(safety).connect(context.destination);
  return { bus, limiter, masterGain, musicBus, headroom, safety };
}

/** Build the exact shared multi-tap echo graph against an injected master bus. */
export function buildEchoGraph(context, bus) {
  if (!context || !bus) throw new TypeError('buildEchoGraph requires context and bus');
  const input = context.createGain();
  const damp = context.createBiquadFilter();
  damp.type = 'lowpass';
  damp.frequency.value = 4200;
  damp.Q.value = 0.5;
  const output = context.createGain();
  const nodes = [input, damp, output];
  output.gain.value = 0.55;
  damp.connect(output);
  output.connect(bus);

  const times = [0.11, 0.23, 0.31];
  const feedback = [0.52, 0.61, 0.45];
  for (let i = 0; i < times.length; i++) {
    const delay = context.createDelay(1);
    delay.delayTime.value = times[i];
    input.connect(delay);
    const feedbackGain = context.createGain();
    feedbackGain.gain.value = feedback[i];
    delay.connect(feedbackGain).connect(delay);
    const tap = context.createGain();
    tap.gain.value = 0.25;
    delay.connect(tap).connect(damp);
    nodes.push(delay, feedbackGain, tap);
  }
  return { in: input, nodes };
}

function supportsDocumentListeners() {
  return typeof document !== 'undefined' &&
    typeof document.addEventListener === 'function' &&
    typeof document.removeEventListener === 'function';
}

export class AudioEngine {
  constructor() {
    this._ctx = null;
    this._bus = null;
    this._masterLimiter = null;
    this._masterGain = null;
    this._musicBus = null;
    this._masterHeadroom = null;
    this._masterSafety = null;
    this._noiseBuffer = null;
    this._echo = null;
    this._masterVolume = DEFAULT_MASTER_VOLUME;
    this._channels = new Map();       // kind -> gain node in front of the bus, made on first use
    this._channelVolumes = new Map(); // kind -> normalized slider 0..1 (audio/sound-mix.js)
    this._channelLevels = new Map();  // kind -> perceptual amplitude gain 0..1
    this._resumePromise = null;
    this._gestureListenersArmed = false;
    this._visibilityListenerArmed = false;
    this._pageShowListenerArmed = false;
    this._flushingCues = false;
    this._lastListener = null;
    this.listenerUnderwater = false;
    this._queuedCues = [];
    this._voicePools = new Set();
    this._acousticWorld = null;
    this._acoustics = new WorldAcoustics();
    this._environment = null;
    this._acousticRecent = [];

    // Listener identity is stable for the lifetime of the engine so every
    // registration can be removed with the exact same callback.
    this._onUnlockGesture = this._handleUnlockGesture.bind(this);
    this._onVisibilityChange = this._handleVisibilityChange.bind(this);
    this._onPageShow = this._handlePageShow.bind(this);
    this._onAudioStateChange = this._handleAudioStateChange.bind(this);
  }

  get ctx() { return this._ctx; }
  get bus() { return this._bus; }
  get masterVolume() { return this._masterVolume; }
  get masterGain() { return this._masterGain; }
  get musicDestination() { return this._musicBus; }
  get masterOutput() { return this._masterSafety || this._masterGain || this._masterLimiter; }
  get noiseBuffer() { return this._noiseBuffer; }
  // Positional reflection sends must never bypass the obstruction filter.
  // Legacy preview/audit pages without a world retain their existing graph.
  get echoIn() { return this._acousticWorld ? null : this._echo?.in || null; }
  get now() { return this._ctx?.currentTime || 0; }

  ensure() {
    if (this._ctx && this._ctx.state !== 'closed') return true;
    const AudioContextCtor = typeof window !== 'undefined' &&
      (window.AudioContext || window.webkitAudioContext);
    if (!AudioContextCtor) return false;

    let next = null;
    try {
      for (const pool of this._voicePools) pool.disposeAll();
      this._environment?.dispose();
      this._environment = null;
      this._dropChannels();
      next = new AudioContextCtor();
      this._ctx = next;
      const master = buildMasterGraph(next, this._masterVolume);
      this._bus = master.bus;
      this._masterLimiter = master.limiter;
      this._masterGain = master.masterGain;
      this._musicBus = master.musicBus;
      this._masterHeadroom = master.headroom;
      this._masterSafety = master.safety;
      this._noiseBuffer = this._makeNoiseBuffer(next);
      this._echo = buildEchoGraph(next, this._bus);
      next.addEventListener?.('statechange', this._onAudioStateChange);
      this._armLifecycleListeners();
      this._handleAudioStateChange();
      return true;
    } catch (_) {
      this._disarmGestureUnlock();
      this._disarmLifecycleListeners();
      try { next?.removeEventListener?.('statechange', this._onAudioStateChange); } catch (_) {}
      try { next?.close(); } catch (_) {}
      this._ctx = null;
      this._bus = null;
      this._masterLimiter = null;
      this._masterGain = null;
      this._musicBus = null;
      this._masterHeadroom = null;
      this._masterSafety = null;
      this._noiseBuffer = null;
      this._echo = null;
      return false;
    }
  }

  resume(force = false) {
    const activeCtx = this._ctx;
    if (!activeCtx || activeCtx.state === 'closed') return Promise.resolve(false);
    if (activeCtx.state === 'running') {
      this._disarmGestureUnlock();
      this._flushQueuedCues();
      return Promise.resolve(true);
    }
    this._armGestureUnlock();
    if (this._resumePromise && !force) return this._resumePromise;

    let resumeResult;
    try {
      // This invocation must remain synchronous with the caller. In particular,
      // never put it behind Promise.resolve().then(...): browsers consume the
      // activation token before that continuation runs.
      resumeResult = activeCtx.resume();
    } catch (_) {
      this._armGestureUnlock();
      return Promise.resolve(false);
    }

    const finish = () => {
      const running = activeCtx === this._ctx && activeCtx.state === 'running';
      if (running) {
        this._disarmGestureUnlock();
        this._flushQueuedCues();
      } else {
        this._armGestureUnlock();
      }
      return running;
    };
    const attempt = Promise.resolve(resumeResult).then(finish, finish);
    this._resumePromise = attempt;
    void attempt.finally(() => {
      if (this._resumePromise === attempt) this._resumePromise = null;
    });
    return attempt;
  }

  setMasterVolume(value) {
    const next = Number(value);
    if (Number.isFinite(next)) {
      this._masterVolume = clampUnitVolume(next, this._masterVolume);
    }
    const activeCtx = this._ctx;
    const target = this._masterGain || this._bus;
    if (target && activeCtx && activeCtx.state !== 'closed') {
      const now = activeCtx.currentTime;
      const gain = this._audibleMasterGain();
      const param = target.gain;
      if (now > 0 && typeof param.setTargetAtTime === 'function') {
        if (typeof param.cancelAndHoldAtTime === 'function') param.cancelAndHoldAtTime(now);
        else param.cancelScheduledValues(now);
        if (gain === 0) {
          // Smooth 4 ms fade-out eliminates clicks on drag-to-zero, then settles to exact digital 0.
          param.setTargetAtTime(0, now, 0.004);
          param.setValueAtTime(0, now + 0.045);
        } else {
          param.setTargetAtTime(gain, now, 0.01);
        }
      } else {
        param.cancelScheduledValues(now);
        param.setValueAtTime(gain, now);
      }
    }
  }

  setListener({ fwd, pos, quaternion } = {}) {
    const axes = listenerAxes(quaternion, fwd) || this._lastListener;
    this._lastListener = {
      fwd: axes?.fwd || null,
      up: axes?.up || null,
      pos: validVector(pos) ? pos.slice(0, 3) : this._lastListener?.pos || null,
    };
    this._applyLastListener();
    const changed = this._updateListenerMedium();
    for (const pool of this._voicePools) pool.updateAcoustics(changed);
  }

  /** The input of one kind of sound (audio/sound-mix.js): its own level in front of the bus. */
  channel(id) {
    if (!this._bus) return null;
    let node = this._channels.get(id);
    if (!node) {
      node = this._ctx.createGain();
      node.gain.value = this.channelLevel(id);
      node.connect(this._bus);
      this._channels.set(id, node);
    }
    return node;
  }

  channelLevel(id) { return this._channelLevels.get(id) ?? 1; }

  setChannelLevel(id, value) {
    const next = Number(value);
    if (!Number.isFinite(next)) return;
    const slider = clampUnitVolume(next, 1);
    const gain = sliderToGain(slider);
    this._channelVolumes.set(id, slider);
    this._channelLevels.set(id, gain);
    const node = this._channels.get(id);
    if (node && this._ctx && this._ctx.state !== 'closed') {
      // A drag must not click in a running engine loop.
      const now = this._ctx.currentTime;
      if (typeof node.gain.cancelAndHoldAtTime === 'function') node.gain.cancelAndHoldAtTime(now);
      else node.gain.cancelScheduledValues(now);
      node.gain.setTargetAtTime(gain, now, 0.02);
    }
    for (const pool of this._voicePools) pool.updateChannelLevel?.(id);
  }

  _dropChannels() {
    for (const node of this._channels.values()) { try { node.disconnect(); } catch { /* closed */ } }
    this._channels.clear();
  }

  _updateListenerMedium() {
    const pos = this.listenerPos();
    const submerged = !!pos && this._acousticWorld?.getBlock(
      Math.floor(pos[0]), Math.floor(pos[1]), Math.floor(pos[2])) === MC_WATER;
    const changed = this.listenerUnderwater !== submerged;
    this.listenerUnderwater = submerged;
    return changed;
  }

  setWorld(world) {
    if (world === this._acousticWorld) { this.invalidateAcoustics(); return; }
    this._queuedCues.length = 0;
    for (const pool of this._voicePools) pool.clearEnvironment();
    this._environment?.dispose();
    this._environment = null;
    this._acousticWorld = world && typeof world.getBlock === 'function' ? world : null;
    this._updateListenerMedium();
    this._acoustics.setWorld(this._acousticWorld);
    this._acousticRecent.length = 0;
  }

  invalidateAcoustics() {
    this._acoustics.invalidate();
    this._updateListenerMedium();
    for (const pool of this._voicePools) pool.updateAcoustics(true);
  }

  /** Only world voices opt in; music, menus, hitmarks and alarms stay dry. */
  environmentGraph(opts) {
    if (!this._acousticWorld || !(Array.isArray(opts?.pos) || opts?.environment)
      || !this._ctx || !this._bus) return null;
    if (!this._environment) this._environment = buildEnvironmentGraph(this._ctx, this._bus);
    return this._environment;
  }

  sampleAcoustics(source) {
    return this._acoustics.sample(source, this.listenerPos() || source, this.now);
  }

  recordAcoustics(entry) {
    this._acousticRecent.push({ at: this.now, source: entry.source?.slice(),
      self: entry.environmentSelf, kind: entry.acousticKind, ...entry.environment.sample });
    if (this._acousticRecent.length > 24) this._acousticRecent.shift();
  }

  acousticsDiagnostics({ source } = {}) {
    const copySample = sample => sample ? { ...sample,
      apparentPosition: sample.apparentPosition?.slice() || null } : null;
    const model = this._acoustics.diagnostics();
    return { enabled: !!this._acousticWorld, profiles: this._environment ? 3 : 0,
      model: { ...model, lastSample: copySample(model.lastSample) },
      sample: Array.isArray(source) ? copySample(this.sampleAcoustics(source)) : null,
      listener: this.listenerPos()?.slice() || null,
      forward: this._lastListener?.fwd?.slice() || null,
      up: this._lastListener?.up?.slice() || null,
      underwater: this.listenerUnderwater,
      active: [...this._voicePools].flatMap(pool => pool.acousticsDiagnostics()),
      recent: this._acousticRecent.map(row => ({ ...row, source: row.source?.slice(),
        apparentPosition: row.apparentPosition?.slice() || null })),
    };
  }
  /** Last known listener position for proximity cues (flashbang ring). */
  listenerPos() {
    const pos = this._lastListener?.pos;
    return Array.isArray(pos) ? pos : null;
  }

  // Runs immediately when audio is live; otherwise retains a bounded replay.
  // Context creation and resume both occur before this method returns.
  queueOrRun(kind, replay) {
    if (!this.ensure()) return false;
    if (this._ctx.state === 'running') {
      replay();
      return true;
    }
    const queued = this._queueCue(kind, replay);
    void this.resume();
    return queued;
  }

  async dispose() {
    this._disarmGestureUnlock();
    this._disarmLifecycleListeners();
    const activeCtx = this._ctx;
    try {
      activeCtx?.removeEventListener?.('statechange', this._onAudioStateChange);
    } catch (_) {}

    this._queuedCues.length = 0;
    this._flushingCues = false;
    for (const pool of this._voicePools) pool.disposeAll();
    this._voicePools.clear();
    this._environment?.dispose();
    this._environment = null;
    this._acousticWorld = null;
    this._acoustics.setWorld(null);
    this._acousticRecent.length = 0;

    const echoNodes = this._echo?.nodes;
    if (echoNodes) {
      for (let i = 0; i < echoNodes.length; i++) {
        try { echoNodes[i].disconnect(); } catch (_) {}
      }
    }
    try { this._masterLimiter?.disconnect(); } catch (_) {}
    try { this._masterGain?.disconnect(); } catch (_) {}
    try { this._musicBus?.disconnect(); } catch (_) {}
    try { this._masterHeadroom?.disconnect(); } catch (_) {}
    try { this._masterSafety?.disconnect(); } catch (_) {}
    try { this._bus?.disconnect(); } catch (_) {}
    this._dropChannels();

    this._ctx = null;
    this._bus = null;
    this._masterLimiter = null;
    this._masterGain = null;
    this._musicBus = null;
    this._masterHeadroom = null;
    this._masterSafety = null;
    this._noiseBuffer = null;
    this._echo = null;
    this._resumePromise = null;
    this._lastListener = null;
    this.listenerUnderwater = false;

    if (activeCtx && activeCtx.state !== 'closed') {
      try { await activeCtx.close(); } catch (_) {}
    }
  }

  // Internal ownership seam used by VoicePool. Keeping pool teardown here makes
  // the public dispose operation preserve listener -> voices -> graph -> context.
  _registerVoicePool(pool) {
    this._voicePools.add(pool);
  }

  _audibleMasterGain() {
    return masterOutputGain(this._masterVolume);
  }

  _armGestureUnlock() {
    const activeCtx = this._ctx;
    if (this._gestureListenersArmed || !activeCtx ||
        activeCtx.state === 'running' || activeCtx.state === 'closed' ||
        !supportsDocumentListeners()) return;
    this._gestureListenersArmed = true;
    for (let i = 0; i < GESTURE_EVENTS.length; i++) {
      document.addEventListener(GESTURE_EVENTS[i], this._onUnlockGesture, {
        capture: true,
        passive: true,
      });
    }
  }

  _disarmGestureUnlock() {
    if (!this._gestureListenersArmed) return;
    this._gestureListenersArmed = false;
    if (!supportsDocumentListeners()) return;
    for (let i = 0; i < GESTURE_EVENTS.length; i++) {
      document.removeEventListener(GESTURE_EVENTS[i], this._onUnlockGesture, true);
    }
  }

  _armLifecycleListeners() {
    if (!this._visibilityListenerArmed && supportsDocumentListeners()) {
      document.addEventListener('visibilitychange', this._onVisibilityChange, true);
      this._visibilityListenerArmed = true;
    }
    if (!this._pageShowListenerArmed && typeof window !== 'undefined' &&
        typeof window.addEventListener === 'function' &&
        typeof window.removeEventListener === 'function') {
      window.addEventListener('pageshow', this._onPageShow, true);
      this._pageShowListenerArmed = true;
    }
  }

  _disarmLifecycleListeners() {
    if (this._visibilityListenerArmed) {
      this._visibilityListenerArmed = false;
      if (supportsDocumentListeners()) {
        document.removeEventListener('visibilitychange', this._onVisibilityChange, true);
      }
    }
    if (this._pageShowListenerArmed) {
      this._pageShowListenerArmed = false;
      if (typeof window !== 'undefined' &&
          typeof window.removeEventListener === 'function') {
        window.removeEventListener('pageshow', this._onPageShow, true);
      }
    }
  }

  _queueCue(kind, replay) {
    const activeCtx = this._ctx;
    if (!activeCtx || activeCtx.state === 'closed') return false;
    // Audio time is frozen while suspended. Expire old world events on a
    // wall clock so tab recovery cannot replay an entire fight at once.
    const queuedAt = performance.now();
    for (let i = this._queuedCues.length - 1; i >= 0; i--) {
      const cue = this._queuedCues[i];
      if (queuedAt - cue.queuedAt > MAX_CUE_AGE_MS || (kind === 'footstep' && cue.kind === kind)) {
        this._queuedCues.splice(i, 1);
      }
    }
    if (this._queuedCues.length >= MAX_QUEUED_CUES) return false;
    this._queuedCues.push({ kind, replay, queuedAt });
    return true;
  }

  _applyLastListener() {
    const activeCtx = this._ctx;
    if (!this._lastListener || !activeCtx ||
        activeCtx.state === 'closed' || !activeCtx.listener) return;
    const { fwd, up, pos } = this._lastListener;
    const listener = activeCtx.listener;
    if (listener.forwardX) {
      if (fwd) {
        listener.forwardX.value = fwd[0];
        listener.forwardY.value = fwd[1];
        listener.forwardZ.value = fwd[2];
        listener.upX.value = up[0];
        listener.upY.value = up[1];
        listener.upZ.value = up[2];
      }
      if (pos) {
        listener.positionX.value = pos[0];
        listener.positionY.value = pos[1];
        listener.positionZ.value = pos[2];
      }
    } else {
      if (fwd) listener.setOrientation?.(fwd[0], fwd[1], fwd[2], up[0], up[1], up[2]);
      if (pos) listener.setPosition?.(pos[0], pos[1], pos[2]);
    }
  }

  _flushQueuedCues() {
    const activeCtx = this._ctx;
    if (this._flushingCues || !activeCtx || activeCtx.state !== 'running') return;
    this._flushingCues = true;
    try {
      this._applyLastListener();
      while (this._queuedCues.length && this._ctx === activeCtx &&
             activeCtx.state === 'running') {
        const cue = this._queuedCues.shift();
        if (performance.now() - cue.queuedAt > MAX_CUE_AGE_MS) continue;
        try { cue.replay(); } catch (_) {}
      }
    } finally {
      this._flushingCues = false;
    }
  }

  _handleUnlockGesture() {
    this._disarmGestureUnlock();
    if (this.ensure()) void this.resume(true);
  }

  _handleVisibilityChange() {
    if (typeof document !== 'undefined' &&
        document.visibilityState === 'hidden') return;
    if (this._ctx && this._ctx.state !== 'closed') void this.resume(true);
  }

  _handlePageShow() {
    if (this._ctx && this._ctx.state !== 'closed') void this.resume(true);
  }

  _handleAudioStateChange() {
    const activeCtx = this._ctx;
    if (!activeCtx || activeCtx.state === 'closed') {
      this._disarmGestureUnlock();
    } else if (activeCtx.state === 'running') {
      this._disarmGestureUnlock();
      this._flushQueuedCues();
    } else {
      this._armGestureUnlock();
      if (typeof document === 'undefined' || document.visibilityState !== 'hidden') {
        void this.resume();
      }
    }
  }

  _makeNoiseBuffer(activeCtx) {
    const len = activeCtx.sampleRate | 0;
    const buffer = activeCtx.createBuffer(1, len, activeCtx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

}
