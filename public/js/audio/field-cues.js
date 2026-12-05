// Procedural Conquest field voices with no recorded take (docs/audio/conquest-sfx.md):
// the patrol boat's outboards, the 35 mm flak, the bridge collapse, rain, the
// map events and the infantry supply actions. Pure graph builders on a context
// or a VoicePool output; sfx.js owns pooling, culling, budgets and loops, so
// everything ends in the master bus and follows the volume setting.
import { mulberry32 } from '../../../shared/noise.js';

const tune = (param, value, at) => {
  param.cancelScheduledValues(at);
  param.setTargetAtTime(value, at, 0.12);
};

/* ------------------------------------------------------------ patrol boat */

export const BOAT_ENGINE = Object.freeze({ level: 0.2, idleHz: 38, revHz: 76, topSpeed: 20 });

/**
 * Twin outboards: two detuned engines and a gearcase sub through a load-opened
 * low-pass, a wet exhaust burble chopped at the firing rate (strong at idle)
 * and prop wash that grows with speed. Sources start here; the caller sets the
 * level, refreshes the stop time and releases.
 */
export function createBoatVoice(ctx, output, noiseBuffer, at) {
  const gain = ctx.createGain();
  gain.gain.value = 0;
  gain.connect(output);
  const tone = ctx.createBiquadFilter();
  tone.type = 'lowpass';
  tone.frequency.value = 300;
  tone.Q.value = 0.9;
  tone.connect(gain);
  const sources = [], nodes = [tone, gain];
  const motor = (type, level, hz) => {
    const source = ctx.createOscillator();
    source.type = type;
    source.frequency.value = hz;
    const mix = ctx.createGain();
    mix.gain.value = level;
    source.connect(mix).connect(tone);
    source.start(at);
    sources.push(source);
    nodes.push(mix);
    return source;
  };
  const port = motor('sawtooth', 0.34, BOAT_ENGINE.idleHz);
  const starboard = motor('sawtooth', 0.28, BOAT_ENGINE.idleHz * 1.017);
  const sub = motor('square', 0.14, BOAT_ENGINE.idleHz / 2);
  const chop = ctx.createGain();
  chop.gain.value = 0.55;
  chop.connect(gain);
  const chopper = ctx.createOscillator();
  chopper.type = 'sawtooth';
  chopper.frequency.value = BOAT_ENGINE.idleHz / 4;
  const depth = ctx.createGain();
  depth.gain.value = 0.45;
  chopper.connect(depth).connect(chop.gain);
  chopper.start(at);
  sources.push(chopper);
  nodes.push(chop, depth);
  const noise = (type, frequency, q, level, offset, dest) => {
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const mix = ctx.createGain();
    mix.gain.value = level;
    source.connect(filter).connect(mix).connect(dest);
    source.start(at, offset);
    sources.push(source);
    nodes.push(filter, mix);
    return mix;
  };
  const exhaust = noise('lowpass', 240, 0.8, 0.8, 0, chop);
  const wash = noise('bandpass', 950, 0.6, 0.04, 0.413, gain);
  return { ctx, output, gain, tone, port, starboard, sub, chopper, depth, exhaust, wash, sources, nodes };
}

/** Revs and wash from the snapshot speed (m/s). Returns the voice level. */
export function tuneBoatVoice(voice, speed, at) {
  const load = Math.min(1, Math.abs(speed || 0) / BOAT_ENGINE.topSpeed);
  const hz = BOAT_ENGINE.idleHz + BOAT_ENGINE.revHz * load ** 0.8;
  tune(voice.port.frequency, hz, at);
  tune(voice.starboard.frequency, hz * 1.017, at);
  tune(voice.sub.frequency, hz / 2, at);
  tune(voice.tone.frequency, 280 + 1300 * load, at);
  tune(voice.chopper.frequency, hz / 4, at);
  tune(voice.depth.gain, 0.45 - 0.3 * load, at);
  tune(voice.exhaust.gain, 0.8 - 0.35 * load, at);
  tune(voice.wash.gain, 0.04 + 0.55 * load * load, at);
  return BOAT_ENGINE.level * (0.4 + 0.45 * load);
}

/* ------------------------------------------------------------------ loops */

/** Refreshed loops (metres, seconds): audible radius, hold after the last refresh, fade, refresh spacing, cap, level. */
export const FIELD_LOOPS = Object.freeze({
  // The air-raid siren on its spot, and its quiet map-wide share for sirens that warn everyone. Anchor
  // priority: gunfire must not take the voice, or the siren would start winding up again.
  siren: Object.freeze({ range: 400, priority: 3, hold: 1.6, fade: 0.8, every: 0.25, max: 4, level: 0.11 }),
  sirenFar: Object.freeze({ range: Infinity, priority: 3, hold: 1.6, fade: 0.8, every: 0.25, max: 4, level: 0.018 }),
  flood: Object.freeze({ range: 260, priority: 1, hold: 1.2, fade: 0.8, every: 0.12, max: 3, level: 0.3 }),
});

/** Motor siren: a horn-filtered saw and fifth winding up, then wailing. refreshLoop starts `voice.sources`. */
export function buildSiren(voice, at) {
  const ctx = voice.ctx;
  const horn = ctx.createBiquadFilter();
  horn.type = 'bandpass';
  horn.frequency.value = 800;
  horn.Q.value = 0.8;
  const spin = ctx.createGain();
  spin.gain.setValueAtTime(0.05, at);
  spin.gain.linearRampToValueAtTime(1, at + 1.2);
  horn.connect(spin).connect(voice.gain);
  const wail = ctx.createOscillator();
  wail.type = 'sine';
  wail.frequency.value = 0.16;
  voice.sources.push(wail);
  voice.nodes.push(horn, spin);
  for (const [type, partial, level] of [['sawtooth', 1, 0.6], ['square', 1.498, 0.2]]) {
    const source = ctx.createOscillator();
    source.type = type;
    source.frequency.value = 400 * partial;
    const depth = ctx.createGain();
    depth.gain.value = 130 * partial;
    wail.connect(depth).connect(source.frequency);
    const mix = ctx.createGain();
    mix.gain.value = level;
    source.connect(mix).connect(horn);
    voice.sources.push(source);
    voice.nodes.push(depth, mix);
  }
}

/** Rushing flood water: a heavy low roar, churn and a little spray, slowly swelling. */
export function buildFloodRoar(voice, at, noiseBuffer) {
  const ctx = voice.ctx;
  const swell = ctx.createGain();
  swell.gain.value = 0.8;
  swell.connect(voice.gain);
  const lfo = ctx.createOscillator();
  lfo.type = 'sine';
  lfo.frequency.value = 0.6;
  const depth = ctx.createGain();
  depth.gain.value = 0.2;
  lfo.connect(depth).connect(swell.gain);
  voice.sources.push(lfo);
  voice.nodes.push(swell, depth);
  for (const [type, frequency, level, offset] of [['lowpass', 260, 1, 0], ['bandpass', 900, 0.4, 0.31], ['highpass', 3200, 0.08, 0.57]]) {
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer;
    source.loop = true;
    source.loopOffset = offset;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = 0.6;
    const mix = ctx.createGain();
    mix.gain.value = level;
    source.connect(filter).connect(mix).connect(swell);
    voice.sources.push(source);
    voice.nodes.push(filter, mix);
  }
}

/* ------------------------------------------------------------------- rain */

export const RAIN_BED = Object.freeze({ seconds: 3.1, seed: 0x7a1d, rms: 0.08, dropsPerSecond: 220, lowHz: 700, highHz: 6000 });

/** A seamlessly looping rain take: band-limited hiss under many short droplet ticks (deterministic). */
export function renderRainSamples(sampleRate, { seconds = RAIN_BED.seconds, seed = RAIN_BED.seed } = {}) {
  const n = Math.max(1, Math.round(sampleRate * seconds));
  const random = mulberry32(seed);
  const white = new Float32Array(n);
  for (let i = 0; i < n; i++) white[i] = random() * 2 - 1;
  const out = new Float32Array(n);
  const pole = hz => 1 - Math.exp(-2 * Math.PI * hz / sampleRate);
  const high = pole(RAIN_BED.highHz), low = pole(RAIN_BED.lowHz);
  let top = 0, floor = 0;
  // Two passes over the same noise: the filters enter the written pass as they leave it, so the loop has no seam.
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < n; i++) {
      top += high * (white[i] - top);
      floor += low * (top - floor);
      if (pass) out[i] = (top - floor) * 0.2;
    }
  }
  const drops = Math.round(seconds * RAIN_BED.dropsPerSecond);
  for (let d = 0; d < drops; d++) {
    const start = Math.floor(random() * n);
    const length = Math.max(2, Math.round(sampleRate * (0.0015 + random() * 0.004)));
    const amp = 0.04 + random() ** 3 * 0.4;
    const step = 2 * Math.PI * (2000 + random() * 5000) / sampleRate;
    for (let k = 0; k < length; k++) out[(start + k) % n] += amp * Math.exp(-5 * k / length) * Math.sin(step * k);
  }
  let sum = 0;
  for (let i = 0; i < n; i++) sum += out[i] * out[i];
  const scale = RAIN_BED.rms / Math.max(1e-6, Math.sqrt(sum / n));
  for (let i = 0; i < n; i++) out[i] = Math.max(-0.9, Math.min(0.9, out[i] * scale));
  return out;
}

/**
 * The rain bed with the soundscape's stream interface ({ source, play, pause,
 * dispose }): one generated buffer played twice at different speeds and sides.
 * Nothing is generated before the first play.
 */
export function createRainStream(ctx) {
  if (typeof ctx?.createBuffer !== 'function') return null;
  const output = ctx.createGain();
  let buffer = null, playing = [];
  const stop = () => {
    for (const { source, nodes } of playing) {
      try { source.stop(); } catch { /* never started */ }
      source.disconnect();
      for (const node of nodes) node.disconnect();
    }
    playing = [];
  };
  return {
    source: output,
    play() {
      if (playing.length) return Promise.resolve();
      if (!buffer) {
        const samples = renderRainSamples(ctx.sampleRate);
        buffer = ctx.createBuffer(1, samples.length, ctx.sampleRate);
        buffer.getChannelData(0).set(samples);
      }
      for (const [rate, offset, side] of [[1, 0, -0.55], [0.91, 1.37, 0.55]]) {
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        source.playbackRate.value = rate;
        const gain = ctx.createGain();
        gain.gain.value = 0.75;
        const pan = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
        source.connect(gain);
        if (pan) { pan.pan.value = side; gain.connect(pan).connect(output); } else gain.connect(output);
        source.start(ctx.currentTime, offset);
        playing.push({ source, nodes: pan ? [gain, pan] : [gain] });
      }
      return Promise.resolve();
    },
    pause: stop,
    dispose() { stop(); buffer = null; },
  };
}

/* -------------------------------------------------------------- one-shots */

/** A steel member shearing: a saw bent downward through a narrow resonance. */
function steel(out, p, t0, { from, to, seconds, res, q, g }) {
  const osc = p.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(from, t0);
  osc.frequency.exponentialRampToValueAtTime(to, t0 + seconds);
  const band = p.biquad('bandpass', res, q);
  band.frequency.setValueAtTime(res * 1.15, t0);
  band.frequency.exponentialRampToValueAtTime(res * 0.7, t0 + seconds);
  const env = p.createGain();
  env.gain.setValueAtTime(0.0001, t0);
  env.gain.exponentialRampToValueAtTime(g, t0 + seconds * 0.35);
  env.gain.exponentialRampToValueAtTime(0.0001, t0 + seconds);
  osc.connect(band).connect(env).connect(out);
  osc.start(t0);
  osc.stop(t0 + seconds + 0.05);
}

/** A rivet or bolt letting go: a tick and its ringing plate. */
function rivet(out, p, t0, g) {
  const f = p.rnd(1900, 2600);
  p.hiss(out, { t0, filter: 'highpass', f: 3200, q: 0.8, dec: 0.018, g });
  p.tone(out, { t0, type: 'sine', f0: f, f1: f * 0.98, att: 0.001, dec: 0.28, g: g * 0.22 });
}

/** `count` short filtered ticks from `t0` over `span` seconds (splinters, debris, crackle). */
function scatter(out, p, t0, { count, span, filter = 'bandpass', low, high, q = 3, dec = 0.05, g }) {
  for (let i = 0; i < count; i++) {
    p.hiss(out, { t0: t0 + span * (i + p.rnd(0, 0.8)) / count, filter, f: p.rnd(low, high), q, att: 0.002, dec,
      g: g * (1 - 0.7 * i / count) });
  }
}

const bridgeSeconds = options => Math.max(0.5, Math.min(4, Number.isFinite(options?.seconds) ? options.seconds : 3));

function flakShot(out, p, options, t0) {
  const k = p.rnd(0.96, 1.04);
  p.hiss(out, { t0, filter: 'bandpass', f: 2400 * k, q: 0.8, dec: 0.035, g: 0.42 });
  p.tone(out, { t0, type: 'sine', f0: 170 * k, f1: 52, att: 0.001, dec: 0.11, g: 0.42 });
  p.tone(out, { t0: t0 + 0.012, type: 'square', f0: 760 * k, f1: 260, att: 0.001, dec: 0.03, g: 0.05 });
  p.hiss(out, { t0, filter: 'lowpass', f: 700, sweepTo: 180, sweepMs: 0.2, q: 0.6, att: 0.004, dec: 0.2, g: 0.2 });
}

function flakBurst(out, p, options, t0) {
  p.hiss(out, { t0, filter: 'bandpass', f: 1500 * p.rnd(0.85, 1.15), q: 0.7, dec: 0.06, g: 0.6 });
  p.tone(out, { t0, type: 'sine', f0: 150, f1: 44, att: 0.002, dec: 0.3, g: 0.5 });
  p.hiss(out, { t0, filter: 'lowpass', f: 900, sweepTo: 200, sweepMs: 0.45, q: 0.6, att: 0.01, dec: 0.5, g: 0.32 });
  p.hiss(out, { t0: t0 + 0.03, filter: 'highpass', f: 4200, q: 0.7, att: 0.04, dec: 0.32, g: 0.09 });
}

function bridgeDamaged(out, p, options, t0) {
  steel(out, p, t0, { from: 96, to: 62, seconds: 1.5, res: 520, q: 7, g: 0.32 });
  steel(out, p, t0 + 0.15, { from: 101, to: 71, seconds: 1.2, res: 890, q: 9, g: 0.14 });
  for (const at of [0.08, 0.31, 0.47, 0.9]) rivet(out, p, t0 + at, 0.26);
}

function bridgeFailing(out, p, options, t0) {
  const seconds = bridgeSeconds(options);
  steel(out, p, t0, { from: 340, to: 150, seconds, res: 1500, q: 11, g: 0.2 });
  steel(out, p, t0, { from: 74, to: 46, seconds, res: 300, q: 5, g: 0.32 });
  for (const k of [0.05, 0.22, 0.45, 0.58, 0.77, 0.9]) rivet(out, p, t0 + k * seconds, 0.2 + 0.12 * k);
}

function bridgeDown(out, p, { water = false } = {}, t0) {
  p.tone(out, { t0, type: 'sine', f0: 68, f1: 24, att: 0.01, dec: 2.4, g: 0.6 });
  p.hiss(out, { t0, filter: 'lowpass', f: 1100, sweepTo: 90, sweepMs: 2.2, q: 0.6, att: 0.004, dec: 2.6, g: 0.55 });
  // Girders striking: inharmonic clangs, one after another.
  for (const [i, f] of [183, 296, 471, 742].entries()) {
    const at = t0 + 0.05 + i * 0.29;
    p.tone(out, { t0: at, type: 'triangle', f0: f, f1: f * 0.97, att: 0.002, dec: 1.3, g: 0.11 });
    p.tone(out, { t0: at, type: 'sine', f0: f * 2.76, f1: f * 2.7, att: 0.002, dec: 0.5, g: 0.04 });
  }
  scatter(out, p, t0 + 0.35, { count: 10, span: 2.1, low: 600, high: 2500, dec: 0.06, g: 0.13 });
  if (!water) return;
  p.hiss(out, { t0: t0 + 0.55, filter: 'bandpass', f: 900, sweepTo: 280, sweepMs: 1.4, q: 0.6, att: 0.07, dec: 1.8, g: 0.42 });
  p.hiss(out, { t0: t0 + 0.6, filter: 'highpass', f: 2600, q: 0.6, att: 0.15, dec: 1.4, g: 0.13 });
}

function waterBurst(out, p, { size = 1 } = {}, t0) {
  const big = Math.max(0.4, Math.min(1.8, size));
  p.tone(out, { t0, type: 'sine', f0: 90, f1: 38, att: 0.01, dec: 0.5, g: 0.22 * big });
  p.hiss(out, { t0, filter: 'lowpass', f: 600, sweepTo: 160, sweepMs: 1.2, q: 0.6, att: 0.03, dec: 0.8 + 0.5 * big, g: 0.3 * big });
  p.hiss(out, { t0, filter: 'bandpass', f: 1300, sweepTo: 500, sweepMs: 1, q: 0.5, att: 0.05, dec: 0.7 + 0.4 * big, g: 0.22 * big });
  p.hiss(out, { t0: t0 + 0.1, filter: 'highpass', f: 3000, q: 0.6, att: 0.12, dec: 1.1, g: 0.08 * big });
}

/** A fuel tank going up: the rising whoomph under the blast take, then the roar and crackle. */
function fuelBurst(out, p, options, t0) {
  p.hiss(out, { t0, filter: 'lowpass', f: 140, sweepTo: 1400, sweepMs: 0.35, q: 0.7, att: 0.09, dec: 1.5, g: 0.55 });
  p.tone(out, { t0, type: 'sine', f0: 62, f1: 30, att: 0.05, dec: 1.1, g: 0.45 });
  p.hiss(out, { t0: t0 + 0.2, filter: 'bandpass', f: 420, q: 0.5, att: 0.3, dec: 1.8, g: 0.22 });
  scatter(out, p, t0 + 0.4, { count: 9, span: 1.7, filter: 'highpass', low: 2400, high: 4200, q: 0.8, dec: 0.025, g: 0.12 });
}

function radarPing(out, p, options, t0) {
  p.tone(out, { t0, type: 'sine', f0: 1480, f1: 1420, att: 0.006, dec: 0.55, g: 0.06 });
  p.tone(out, { t0, type: 'sine', f0: 2220, f1: 2190, att: 0.006, dec: 0.25, g: 0.018 });
}

function radarDown(out, p, { seconds = 3 } = {}, t0) {
  const length = Math.max(1, Math.min(4, seconds));
  p.hiss(out, { t0, filter: 'bandpass', f: 2000, q: 4, dec: 0.03, g: 0.18 });
  p.tone(out, { t0, type: 'sawtooth', f0: 620, f1: 55, att: 0.05, dec: length, g: 0.035 });
  p.tone(out, { t0, type: 'sine', f0: 310, f1: 30, att: 0.05, dec: length, g: 0.08 });
}

/** Stepping onto or off the open fibreglass deck: a hull knock and the slosh under it. */
function boatBoard(out, p, options, t0) {
  p.tone(out, { t0, type: 'sine', f0: 130, f1: 70, att: 0.002, dec: 0.12, g: 0.18 });
  p.hiss(out, { t0, filter: 'bandpass', f: 520, q: 2, dec: 0.09, g: 0.16 });
  p.hiss(out, { t0: t0 + 0.08, filter: 'bandpass', f: 900, sweepTo: 380, sweepMs: 0.35, q: 1.2, att: 0.06, dec: 0.35, g: 0.1 });
}

function bandageWrapper(out, p, options, t0) {
  p.hiss(out, { t0, filter: 'highpass', f: 2600, q: 0.7, att: 0.004, dec: 0.16, g: 0.14 });
  for (const at of [0.03, 0.075, 0.12]) p.hiss(out, { t0: t0 + at, filter: 'bandpass', f: p.rnd(3600, 4800), q: 3, dec: 0.015, g: 0.1 });
}

function bandageWrap(out, p, options, t0) {
  p.hiss(out, { t0, filter: 'bandpass', f: 900, sweepTo: 1900, sweepMs: 0.18, q: 1.4, att: 0.06, dec: 0.16, g: 0.13 });
}

function bandageClip(out, p, options, t0) {
  p.tone(out, { t0, type: 'square', f0: 1900, f1: 1500, att: 0.001, dec: 0.025, g: 0.04 });
  p.hiss(out, { t0, filter: 'bandpass', f: 3200, q: 5, dec: 0.02, g: 0.14 });
  p.tone(out, { t0: t0 + 0.09, type: 'sine', f0: 150, f1: 90, att: 0.002, dec: 0.07, g: 0.12 });
}

/** Taking a fallen soldier's pouch: the flap, then a magazine clacking into place. */
function pouch(out, p, options, t0) {
  p.hiss(out, { t0, filter: 'bandpass', f: 700, q: 1, att: 0.01, dec: 0.11, g: 0.16 });
  p.hiss(out, { t0: t0 + 0.11, filter: 'bandpass', f: 2600, q: 4, dec: 0.025, g: 0.2 });
  p.tone(out, { t0: t0 + 0.11, type: 'square', f0: 420, f1: 260, att: 0.001, dec: 0.04, g: 0.07 });
}

/** A resupply grant (crate, flag cache, Support aura): a can latch, a clack and rounds settling. */
function resupply(out, p, options, t0) {
  p.tone(out, { t0, type: 'triangle', f0: 980, f1: 700, att: 0.001, dec: 0.05, g: 0.08 });
  p.hiss(out, { t0, filter: 'bandpass', f: 1800, q: 3, dec: 0.04, g: 0.16 });
  p.hiss(out, { t0: t0 + 0.05, filter: 'bandpass', f: 1200, q: 1, att: 0.02, dec: 0.18, g: 0.07 });
  p.hiss(out, { t0: t0 + 0.14, filter: 'bandpass', f: 2900, q: 4, dec: 0.03, g: 0.17 });
}

/** A bandage handed back (medical crate, Medic aura): a soft pouch rustle and a plastic snap. */
function bandageRestock(out, p, options, t0) {
  p.hiss(out, { t0, filter: 'bandpass', f: 1600, sweepTo: 800, sweepMs: 0.14, q: 0.9, att: 0.02, dec: 0.14, g: 0.12 });
  p.tone(out, { t0: t0 + 0.13, type: 'sine', f0: 1250, f1: 1100, att: 0.002, dec: 0.05, g: 0.05 });
  p.hiss(out, { t0: t0 + 0.13, filter: 'bandpass', f: 3000, q: 5, dec: 0.015, g: 0.1 });
}

/** A supply crate that cannot go here: two dull blips. */
function refused(out, p, options, t0) {
  for (const at of [0, 0.11]) p.tone(out, { t0: t0 + at, type: 'sine', f0: 240, f1: 220, att: 0.004, dec: 0.07, g: 0.07 });
}

/** A crate set down: its thud (the medical box lighter) and two latches. */
function cratePlaced(out, p, { medical = false } = {}, t0) {
  p.tone(out, { t0, type: 'sine', f0: medical ? 170 : 120, f1: medical ? 90 : 55, att: 0.002, dec: 0.16, g: medical ? 0.24 : 0.34 });
  p.hiss(out, { t0, filter: 'lowpass', f: medical ? 1500 : 900, q: 0.7, dec: 0.18, g: 0.2 });
  for (const at of [0.2, 0.31]) p.hiss(out, { t0: t0 + at, filter: 'bandpass', f: 2400, q: 4, dec: 0.02, g: 0.14 });
}

function crateDestroyed(out, p, options, t0) {
  p.hiss(out, { t0, filter: 'bandpass', f: 1400, q: 0.8, dec: 0.07, g: 0.45 });
  p.tone(out, { t0, type: 'sine', f0: 140, f1: 50, att: 0.002, dec: 0.18, g: 0.3 });
  scatter(out, p, t0 + 0.04, { count: 7, span: 0.45, low: 900, high: 3000, dec: 0.035, g: 0.16 });
}

const cue = (render, life, priority, range, gain, budget = 0, window = 0.25) =>
  Object.freeze({ render, life, priority, range, gain, budget, window });

/**
 * The one-shots by kind: renderer, voice lifetime (s), pool priority, audible
 * radius (m; 400 also gets the speed-of-sound delay past 150 m), output level,
 * and at most `budget` voices per `window` seconds (0: unlimited).
 */
export const FIELD_CUES = Object.freeze({
  flak_shot: cue(flakShot, 0.35, 2, 400, 0.7, 3),
  flak_burst: cue(flakBurst, 0.7, 2, 400, 0.75, 3),
  bridge_damaged: cue(bridgeDamaged, 1.9, 3, 400, 0.6, 2, 0.5),
  bridge_failing: cue(bridgeFailing, options => bridgeSeconds(options) + 0.5, 3, 400, 0.6, 2, 0.5),
  bridge_down: cue(bridgeDown, 3.4, 3, 400, 0.7, 2, 0.5),
  water_burst: cue(waterBurst, 2.2, 2, 400, 0.6, 3, 0.4),
  fuel_burst: cue(fuelBurst, 2.5, 2, 400, 0.7, 3, 0.4),
  radar_ping: cue(radarPing, 0.7, 0, 220, 0.8, 2, 1),
  radar_down: cue(radarDown, options => Math.max(1, Math.min(4, options?.seconds ?? 3)) + 0.2, 1, 220, 0.8, 2, 1),
  boat_board: cue(boatBoard, 0.6, 0, 40, 0.8),
  bandage_wrapper: cue(bandageWrapper, 0.3, 2, 40, 0.8),
  bandage_wrap: cue(bandageWrap, 0.35, 2, 40, 0.8),
  bandage_clip: cue(bandageClip, 0.3, 2, 40, 0.8),
  pouch: cue(pouch, 0.3, 2, 40, 0.8),
  resupply: cue(resupply, 0.4, 2, 40, 0.8),
  bandage_restock: cue(bandageRestock, 0.3, 2, 40, 0.8),
  refused: cue(refused, 0.3, 2, 40, 0.8),
  crate_placed: cue(cratePlaced, 0.5, 1, 45, 0.8, 4),
  crate_destroyed: cue(crateDestroyed, 0.8, 1, 70, 0.8, 4),
});
