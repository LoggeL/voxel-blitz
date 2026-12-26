/**
 * Voice-capped submix for Invasion sound on the game's shared AudioEngine
 * (`sfx.objectiveAudio().engine`). Everything ends in `engine.bus`, so the master volume applies,
 * and nothing is created or scheduled until the engine's context is running: unlocking stays with
 * the engine, and cues from a locked or hidden tab are dropped instead of replayed late.
 *
 * One-shots are admitted per category (CAPS) and in total (MAX_VOICES); a full category gives up
 * its least audible voice or rejects the newcomer. Distance attenuation is computed here (the
 * panner only does direction), so a boss can carry 400 m while a mite dies out in 30.
 */
import { byLoad } from '../../engine/load-level.js';

export const CAPS = Object.freeze({
  weapon: 10, impact: 4, boom: 4, step: 8, boss: 4, death: 6, unit: 6, structure: 5, whistle: 4, alert: 5,
});
export const MAX_VOICES = 32;
/** Submix headroom (-2.2 dB) so dense Invasion waves don't pin the master limiter over player shots. */
export const INVASION_SUBMIX_GAIN = 0.78;
export const MIN_AUDIBLE = 0.004;
export const SPEED_OF_SOUND = 343;
const MAX_TRAVEL_S = 1.2;

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const finitePos = p => Array.isArray(p) && p.length >= 3
  && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2]);

/** 1 inside `ref`, (ref/d)^rolloff beyond it, faded to 0 over the last quarter before `max`. */
export function distanceGain(d, ref, max, rolloff = 1) {
  if (d >= max) return 0;
  if (!(d > ref)) return 1;
  const base = Math.pow(ref / d, rolloff);
  const edge = max * 0.75;
  if (d <= edge) return base;
  const t = (d - edge) / (max - edge);
  return base * (1 - t * t * (3 - 2 * t));
}

/** Low-pass cutoff for air absorption at `d` metres. */
export const airCutoff = (d, k = 130) => clamp(19000 * Math.exp(-d / k), 380, 19000);

export function placePanner(panner, pos, ctx, smooth = false) {
  if (!panner.positionX) { panner.setPosition?.(pos[0], pos[1], pos[2]); return; }
  const at = ctx.currentTime;
  const axes = [panner.positionX, panner.positionY, panner.positionZ];
  for (let i = 0; i < 3; i++) {
    if (smooth) axes[i].setTargetAtTime(pos[i], at, 0.04);
    else axes[i].setValueAtTime(pos[i], at);
  }
}

export function createPanner(ctx, pos, hrtf = false) {
  if (typeof ctx.createPanner !== 'function') return null;
  const panner = ctx.createPanner();
  panner.panningModel = hrtf ? 'HRTF' : 'equalpower';
  panner.distanceModel = 'linear';
  panner.rolloffFactor = 0;
  if (pos) placePanner(panner, pos, ctx);
  return panner;
}

/**
 * Builder handed to a synth recipe. Times (`at`, `attack`, `hold`, `decay`) are seconds relative
 * to the voice's start. Every source is started and stopped up front; `end` is the last stop.
 */
export class Kit {
  constructor(ctx, noiseBuffer, out, t0, random, bank = null) {
    this.bank = bank;
    this.ctx = ctx; this.noiseBuffer = noiseBuffer; this.out = out; this.t0 = t0; this.random = random;
    this.nodes = []; this.sources = []; this.end = t0;
    this.top = (ctx.sampleRate || 48000) * 0.45;
  }

  rnd(a, b) { return a + (b - a) * this.random(); }
  hz(f) { return clamp(f, 10, this.top); }

  /** One decision per voice. A fallback can call other recipes and stays fully procedural. */
  sample(name, options) {
    const bank = this.bank;
    this.bank = null;
    return bank?.play(this, name, options) ?? false;
  }

  gain(value = 1, dest = this.out) {
    const node = this.ctx.createGain();
    node.gain.value = value;
    node.connect(dest);
    this.nodes.push(node);
    return node;
  }

  filter(type, f, q = 0.8, dest = this.out) {
    const node = this.ctx.createBiquadFilter();
    node.type = type;
    node.frequency.value = this.hz(f);
    node.Q.value = q;
    node.connect(dest);
    this.nodes.push(node);
    return node;
  }

  /** Attack / hold / exponential decay envelope into `dest`. */
  env(dest, at, peak, attack, decay, hold = 0) {
    const node = this.ctx.createGain();
    const t = this.t0 + at, p = node.gain, top = Math.max(0.0002, peak);
    node.gain.value = 0.0001;
    p.setValueAtTime(0.0001, t);
    p.linearRampToValueAtTime(top, t + attack);
    if (hold > 0) p.setValueAtTime(top, t + attack + hold);
    p.exponentialRampToValueAtTime(0.0001, t + attack + hold + decay);
    node.connect(dest);
    this.nodes.push(node);
    return node;
  }

  /** { at, type, f, f1, glide, peak, attack, hold, decay, detune, dest } */
  tone(o) {
    const at = o.at ?? 0, attack = o.attack ?? 0.004, hold = o.hold ?? 0, decay = o.decay ?? 0.2;
    const env = this.env(o.dest ?? this.out, at, o.peak ?? 0.3, attack, decay, hold);
    const osc = this.ctx.createOscillator();
    osc.type = o.type ?? 'sine';
    const t = this.t0 + at;
    osc.frequency.setValueAtTime(this.hz(o.f ?? 220), t);
    if (o.f1) osc.frequency.exponentialRampToValueAtTime(this.hz(o.f1), t + (o.glide ?? attack + hold + decay));
    if (o.detune) osc.detune.value = o.detune;
    osc.connect(env);
    this.nodes.push(osc);
    this.run(osc, t, t + attack + hold + decay + 0.03);
    return osc;
  }

  /** Filtered noise: { at, type, f, f1, glide, q, peak, attack, hold, decay, rate, dest } */
  noise(o) {
    const at = o.at ?? 0, attack = o.attack ?? 0.002, hold = o.hold ?? 0, decay = o.decay ?? 0.15;
    const env = this.env(o.dest ?? this.out, at, o.peak ?? 0.3, attack, decay, hold);
    const filter = this.filter(o.type ?? 'bandpass', o.f ?? 1000, o.q ?? 1, env);
    const t = this.t0 + at;
    if (o.f1) {
      filter.frequency.setValueAtTime(this.hz(o.f ?? 1000), t);
      filter.frequency.exponentialRampToValueAtTime(this.hz(o.f1), t + (o.glide ?? attack + hold + decay));
    }
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    if (o.rate) src.playbackRate.value = o.rate;
    src.connect(filter);
    this.nodes.push(src);
    this.run(src, t, t + attack + hold + decay + 0.03, this.random() * 0.8);
    return { src, filter, env };
  }

  /** Oscillator added onto an AudioParam: vibrato, tremolo, siren sweeps. */
  lfo(param, { at = 0, dur, rate, depth, type = 'sine' }) {
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = rate;
    const amount = this.ctx.createGain();
    amount.gain.value = depth;
    osc.connect(amount);
    amount.connect(param);
    this.nodes.push(osc, amount);
    this.run(osc, this.t0 + at, this.t0 + at + dur);
    return osc;
  }

  run(source, start, stop, offset = null) {
    if (offset === null) source.start(start);
    else source.start(start, offset);
    source.stop(stop);
    this.sources.push(source);
    if (stop > this.end) this.end = stop;
  }
}

export class Mixer {
  constructor({ getEngine, camera = () => null, random = Math.random, bank = null } = {}) {
    this.bank = bank;
    this.getEngine = getEngine;
    this.camera = camera;
    this.random = random;
    this.engine = null; this.ctx = null; this.bus = null; this.noise = null; this.master = null;
    /** Bumped whenever the context or its bus changed: loop owners rebuild their nodes. */
    this.generation = 0;
    this.voices = [];
    this.fading = [];
    this.disposed = false;
    this.stats = { played: 0, dropped: 0, stolen: 0, culled: 0 };
  }

  /** The running AudioContext, or null while audio is locked, hidden or gone. */
  ready() {
    if (this.disposed) return null;
    let engine = null;
    try { engine = this.getEngine() ?? null; } catch { return null; }
    const ctx = engine?.ctx ?? null;
    if (!ctx || !engine.bus || !engine.noiseBuffer || ctx.state !== 'running') return null;
    if (ctx !== this.ctx || engine.bus !== this.master) this._bind(engine, ctx);
    return ctx;
  }

  _bind(engine, ctx) {
    this._clear();
    this.engine = engine; this.ctx = ctx; this.master = engine.bus; this.noise = engine.noiseBuffer;
    this.bus = ctx.createGain();
    this.bus.gain.value = INVASION_SUBMIX_GAIN;
    this.bus.connect(engine.bus);
    this.bank?.load(ctx);
    this.generation++;
  }

  /** Where a kind of sound with its own volume goes (audio/sound-mix.js); a plain engine has only the submix. */
  outlet(kind) { return this.engine?.channel?.(kind) ?? this.bus; }

  /** Listener position: the engine's (set by the game every frame), else the camera. */
  listener() {
    let p = null;
    try { p = this.getEngine()?.listenerPos?.() ?? null; } catch { p = null; }
    if (finitePos(p)) return p;
    const c = this.camera()?.position;
    return c && Number.isFinite(c.x) && Number.isFinite(c.y) && Number.isFinite(c.z) ? [c.x, c.y, c.z] : null;
  }

  distanceTo(pos) {
    const ear = this.listener();
    return ear && finitePos(pos) ? Math.hypot(pos[0] - ear[0], pos[1] - ear[1], pos[2] - ear[2]) : 0;
  }

  /** Stereo position (-1..1) of a world point relative to the camera, for non-positional cues. */
  panOf(pos) {
    const cam = this.camera(), e = cam?.matrixWorld?.elements, ear = this.listener();
    if (!e || !ear || !finitePos(pos)) return 0;
    const dx = pos[0] - ear[0], dz = pos[2] - ear[2], d = Math.hypot(dx, dz);
    if (d < 1) return 0;
    return clamp((dx * e[0] + dz * e[2]) / d, -1, 1) * 0.8;
  }

  /**
   * One-shot voice. `recipe(kit)` builds the sound.
   * opts: cat, pos (omit: in the head), gain, ref, max, rolloff, priority, delay,
   *       travel (add distance / speed of sound), pan (in-head cues only), hrtf
   */
  play(recipe, opts) {
    const ctx = this.ready();
    if (!ctx) return null;
    const now = ctx.currentTime;
    this.prune(now);
    const pos = finitePos(opts.pos) ? opts.pos : null;
    let d = 0, gain = opts.gain ?? 1;
    if (pos) {
      d = this.distanceTo(pos);
      gain *= distanceGain(d, opts.ref ?? 8, opts.max ?? 80, opts.rolloff ?? 1);
    }
    if (!(gain > MIN_AUDIBLE * byLoad(1, 1.5, 2, 3))) { this.stats.culled++; return null; }
    const score = gain * (opts.priority ?? 1);
    if (!this._admit(opts.cat, score, now)) { this.stats.dropped++; return null; }
    const out = ctx.createGain();
    out.gain.value = gain;
    const nodes = [out];
    let tail = out;
    if (pos) {
      if (d > 25) {
        const air = ctx.createBiquadFilter();
        air.type = 'lowpass'; air.frequency.value = airCutoff(d); air.Q.value = 0.5;
        tail.connect(air); tail = air; nodes.push(air);
      }
      const panner = createPanner(ctx, pos, !!opts.hrtf);
      if (panner) { tail.connect(panner); tail = panner; nodes.push(panner); }
    } else if (opts.pan && typeof ctx.createStereoPanner === 'function') {
      const pan = ctx.createStereoPanner();
      pan.pan.value = clamp(opts.pan, -1, 1);
      tail.connect(pan); tail = pan; nodes.push(pan);
    }
    tail.connect(opts.cat === 'alert' ? this.outlet('voice') : this.bus);
    const delay = (opts.delay ?? 0) + (opts.travel && pos ? Math.min(MAX_TRAVEL_S, d / SPEED_OF_SOUND) : 0);
    const kit = new Kit(ctx, this.noise, out, now + 0.005 + delay, this.random, this.bank);
    try {
      recipe(kit);
    } catch (error) {
      this._release({ sources: kit.sources, nodes: nodes.concat(kit.nodes) });
      throw error;
    }
    const voice = { cat: opts.cat, score, gain, out, nodes: nodes.concat(kit.nodes), sources: kit.sources,
      start: kit.t0, end: Math.max(kit.end, kit.t0 + 0.05), distance: d };
    this.voices.push(voice);
    this.stats.played++;
    return voice;
  }

  _admit(cat, score, now) {
    const cap = CAPS[cat] ?? 4;
    let count = 0, weakest = null, weakestScore = Infinity, any = null, anyScore = Infinity;
    for (const v of this.voices) {
      // A voice near its end is cheap to give up.
      const left = v.start > now ? 1 : clamp((v.end - now) / (v.end - v.start), 0.15, 1);
      const s = v.score * left;
      if (s < anyScore) { anyScore = s; any = v; }
      if (v.cat !== cat) continue;
      count++;
      if (s < weakestScore) { weakestScore = s; weakest = v; }
    }
    let victim = null;
    if (count >= cap) {
      if (weakestScore >= score) return false;
      victim = weakest;
    } else if (this.voices.length >= MAX_VOICES) {
      if (anyScore >= score) return false;
      victim = any;
    }
    if (victim) this._steal(victim, now);
    return true;
  }

  _steal(voice, now) {
    this.voices.splice(this.voices.indexOf(voice), 1);
    const p = voice.out.gain;
    p.cancelScheduledValues(now);
    p.setValueAtTime(voice.gain, now);
    p.linearRampToValueAtTime(0, now + 0.04);
    for (const source of voice.sources) { try { source.stop(now + 0.05); } catch { /* already over */ } }
    voice.end = now + 0.06;
    this.fading.push(voice);
    this.stats.stolen++;
  }

  prune(now = this.ctx?.currentTime ?? 0) {
    for (const list of [this.voices, this.fading]) {
      for (let i = list.length - 1; i >= 0; i--) {
        if (now <= list[i].end + 0.1) continue;
        this._release(list[i]);
        list.splice(i, 1);
      }
    }
  }

  count(cat) {
    let n = 0;
    for (const v of this.voices) if (v.cat === cat) n++;
    return n;
  }

  _release(voice) {
    for (const source of voice.sources) { try { source.stop(); } catch { /* not started or closed */ } }
    for (const node of voice.nodes) { try { node.disconnect(); } catch { /* gone */ } }
  }

  _clear() {
    for (const voice of this.voices) this._release(voice);
    for (const voice of this.fading) this._release(voice);
    this.voices.length = 0;
    this.fading.length = 0;
    try { this.bus?.disconnect(); } catch { /* gone */ }
    this.bus = null;
  }

  dispose() {
    this._clear();
    this.bank?.clear();
    this.disposed = true;
    this.engine = this.ctx = this.master = this.noise = null;
  }
}
