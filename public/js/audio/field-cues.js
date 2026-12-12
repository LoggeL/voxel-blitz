// Field effects, inventory handling and objective sounds through the shared master:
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

export const BOAT_ENGINE = Object.freeze({ level: 0.32, idleHz: 38, revHz: 76, topSpeed: 20 });

// Roll the upper harmonics off at the source. A raw saw bleeds a bright
// electrical buzz into every rev, including the otherwise muffled idle.
function rotorWave(ctx, source, partials) {
  if (!ctx.createPeriodicWave || !source.setPeriodicWave) { source.type = 'triangle'; return; }
  source.setPeriodicWave(ctx.createPeriodicWave(new Float32Array(partials.length), new Float32Array(partials)));
}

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
  const motor = (partials, level, hz) => {
    const source = ctx.createOscillator();
    rotorWave(ctx, source, partials);
    source.frequency.value = hz;
    const mix = ctx.createGain();
    mix.gain.value = level;
    source.connect(mix).connect(tone);
    source.start(at);
    sources.push(source);
    nodes.push(mix);
    return source;
  };
  const firing = [0, 0.95, 0.74, 0.17, 0.49, 0.22, 0.08, 0.06, 0.09];
  const port = motor(firing, 0.5, BOAT_ENGINE.idleHz);
  const starboard = motor(firing, 0.38, BOAT_ENGINE.idleHz * 1.017);
  const sub = motor([0, 0.35, 0, 0.95, 0, 0.36, 0, 0.1], 0.21, BOAT_ENGINE.idleHz / 2);
  const chop = ctx.createGain();
  chop.gain.value = 0.55;
  chop.connect(gain);
  const chopper = ctx.createOscillator();
  rotorWave(ctx, chopper, [0, 0.8, 0.46, 0.28, 0.17]);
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
    source.playbackRate.value = 0.67 + 0.58 * offset;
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
  const exhaust = noise('lowpass', 290, 0.8, 0.96, 0, chop);
  const wash = noise('bandpass', 860, 0.6, 0.04, 0.413, gain);
  const growl = noise('bandpass', 415, 0.95, 0.36, 0.78, chop);
  // Idle has an uneven firing cadence. Under load it settles into a steadier run.
  const flutter = ctx.createGain();
  flutter.gain.value = 19;
  chopper.connect(flutter);
  flutter.connect(port.detune);
  flutter.connect(starboard.detune);
  nodes.push(flutter);
  return { ctx, output, gain, tone, port, starboard, sub, chopper, depth, exhaust, wash, growl, flutter, sources, nodes };
}

/** Revs and wash from the snapshot speed (m/s). Returns the voice level. */
export function tuneBoatVoice(voice, speed, at) {
  const load = Math.min(1, Math.abs(speed || 0) / BOAT_ENGINE.topSpeed);
  const hz = BOAT_ENGINE.idleHz + BOAT_ENGINE.revHz * load ** 0.8;
  tune(voice.port.frequency, hz, at);
  tune(voice.starboard.frequency, hz * (1.024 - 0.013 * load), at);
  tune(voice.sub.frequency, hz / 2, at);
  tune(voice.tone.frequency, 275 + 745 * load, at);
  tune(voice.chopper.frequency, hz / 4, at);
  tune(voice.depth.gain, 0.53 - 0.2 * load, at);
  tune(voice.flutter.gain, 19 - 12 * load, at);
  tune(voice.exhaust.gain, 1.14 - 0.35 * load, at);
  tune(voice.growl.gain, 0.36 + 0.56 * load, at);
  tune(voice.wash.gain, 0.04 + 0.37 * load * load, at);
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

/** The two rotors gather speed before settling into the wail. */
export function buildSiren(voice, at) {
  const ctx = voice.ctx;
  const horn = ctx.createBiquadFilter();
  horn.type = 'bandpass';
  horn.frequency.value = 680;
  horn.Q.value = 0.94;
  const spin = ctx.createGain();
  spin.gain.setValueAtTime(0.05, at);
  spin.gain.linearRampToValueAtTime(0.86, at + 1.25);
  horn.connect(spin).connect(voice.gain);
  const wail = ctx.createOscillator();
  wail.type = 'sine';
  wail.frequency.value = 0.146;
  const pulse = ctx.createGain();
  pulse.gain.value = 0.15;
  wail.connect(pulse).connect(spin.gain);
  voice.sources.push(wail);
  voice.nodes.push(horn, spin, pulse);
  for (const [partial, level] of [[1, 0.5], [1.328, 0.29]]) {
    const source = ctx.createOscillator();
    rotorWave(ctx, source, [0, 1, 0.38, 0.26, 0.08, 0.045]);
    source.frequency.setValueAtTime(145 * partial, at);
    source.frequency.linearRampToValueAtTime(310 * partial, at + 0.65);
    source.frequency.linearRampToValueAtTime(402 * partial, at + 1.72);
    const depth = ctx.createGain();
    depth.gain.value = 101 * partial;
    wail.connect(depth).connect(source.frequency);
    const mix = ctx.createGain();
    mix.gain.value = level;
    source.connect(mix).connect(horn);
    voice.sources.push(source);
    voice.nodes.push(depth, mix);
  }
}

/** Independent slow surges in the bore and spray keep the flood from pulsing in time. */
export function buildFloodRoar(voice, at, noiseBuffer) {
  const ctx = voice.ctx;
  for (const [type, frequency, level, rate, speed] of [
    ['lowpass', 215, 1.18, 0.57, 0.189], ['bandpass', 640, 0.37, 0.82, 0.341], ['bandpass', 2400, 0.12, 0.96, 0.585],
  ]) {
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer;
    source.loop = true;
    source.loopOffset = Math.random() * 0.9;
    source.playbackRate.value = rate;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = 0.6;
    const mix = ctx.createGain();
    mix.gain.value = level;
    source.connect(filter).connect(mix).connect(voice.gain);
    const surge = ctx.createOscillator(), swell = ctx.createGain(), drift = ctx.createGain();
    surge.frequency.value = speed * (0.94 + Math.random() * 0.12);
    swell.gain.value = level * 0.22;
    drift.gain.value = rate * 0.042;
    surge.connect(swell).connect(mix.gain);
    surge.connect(drift).connect(source.playbackRate);
    voice.sources.push(source, surge);
    voice.nodes.push(filter, mix, swell, drift);
  }
}

/* ------------------------------------------------------------------- rain */

export const RAIN_BED = Object.freeze({ seconds: 5.3, seed: 0x7a1d, rms: 0.08, dropsPerSecond: 185, lowHz: 320, highHz: 4000 });

/** A seamlessly looping rain take: band-limited hiss under many short droplet ticks (deterministic). */
export function renderRainSamples(sampleRate, { seconds = RAIN_BED.seconds, seed = RAIN_BED.seed } = {}) {
  const n = Math.max(1, Math.round(sampleRate * seconds));
  const random = mulberry32(seed);
  const white = new Float32Array(n);
  for (let i = 0; i < n; i++) white[i] = random() * 2 - 1;
  const out = new Float32Array(n);
  const pole = hz => 1 - Math.exp(-2 * Math.PI * hz / sampleRate);
  const high = pole(RAIN_BED.highHz), low = pole(RAIN_BED.lowHz);
  let top = 0, mid = 0, floor = 0;
  // Two passes over the same noise: the filters enter the written pass as they leave it, so the loop has no seam.
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < n; i++) {
      top += high * (white[i] - top);
      mid += high * (top - mid);
      floor += low * (mid - floor);
      if (pass) out[i] = (mid - floor) * 0.16;
    }
  }
  const drops = Math.round(seconds * RAIN_BED.dropsPerSecond);
  for (let d = 0; d < drops; d++) {
    const start = Math.floor(random() * n);
    // Drop impact excites a short, noisy splash. Large drops ring lower and
    // longer. Wrap the tail into the start of the buffer at the loop point.
    const size = random() ** 3;
    const length = Math.max(3, Math.round(sampleRate * (0.007 + size * 0.023)));
    const amp = 0.046 + size * 0.137;
    const frequency = Math.min(sampleRate * 0.4, (1300 + random() * 3600) / (1 + 1.5 * size));
    const pole = 0.65 + 0.19 * size;
    const resonance = 2 * pole * Math.cos(2 * Math.PI * frequency / sampleRate);
    const decay = Math.exp(-5 / length);
    let envelope = amp, last = 0, prev = 0;
    for (let k = 0; k < length; k++) {
      const value = (random() - 0.5) + resonance * last - pole * pole * prev;
      out[(start + k) % n] += envelope * (value - prev);
      envelope *= decay;
      prev = last;
      last = value;
    }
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
        const rate = Math.min(24000, ctx.sampleRate);
        const samples = renderRainSamples(rate);
        buffer = ctx.createBuffer(1, samples.length, rate);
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

// Thunder arrives in uneven fronts. The first is bright and abrupt nearby,
// the later ones soften and overlap. Render a single short mono voice per
// strike, so it can be scheduled, panned and retired like a decoded take.
export function createThunderRoll(ctx, distance, seed) {
  if (!ctx.createBuffer) return null;
  const rate = 8000;
  const buffer = ctx.createBuffer(1, rate * 4.5, rate);
  const data = buffer.getChannelData(0);
  const random = mulberry32(seed);
  const far = Math.min(1, Math.max(0, distance) / 1100);
  for (let front = 0; front < 10; front++) {
    const time = front ? (front - 0.7 + random() * 0.68) * 0.29 : 0;
    const start = Math.round(time * rate);
    const attack = rate * (0.008 + 0.19 * far + time * (0.025 + random() * 0.11));
    const tail = rate * (0.28 + 0.24 * random() + 0.08 * time);
    const decay = Math.exp(-1 / tail);
    const gain = (front ? 0.53 + 0.57 * random() : 1) * Math.exp(-0.88 * time);
    const cutoff = 76 + (200 + 260 * random()) / (1 + time * 2.5 + far * 4);
    const pole = 1 - Math.exp(-2 * Math.PI * cutoff / rate);
    let low = 0, body = 0, sub = 0, envelope = 1;
    const end = Math.min(data.length, start + Math.ceil(attack + 5.3 * tail));
    for (let i = start; i < end; i++) {
      low += pole * (2 * random() - 1 - low);
      body += pole * (low - body);
      sub += 0.03 * (body - sub);
      const age = i - start;
      if (age > attack) envelope *= decay;
      data[i] += (body - sub) * gain * envelope * Math.min(1, age / attack, (end - i - 1) / 2400);
    }
  }
  return buffer;
}

/* -------------------------------------------------------------- one-shots */

/** A girder under load binds intermittently before it tears. The recorded
 * structural creak already plays at the same time (BridgeFx). */
function steel(out, p, t0, seconds, hz, g) {
  for (const [offset, res] of [[0, 1], [0.24, 1.73], [0.53, 0.79]]) {
    const at = t0 + seconds * offset;
    const length = seconds * (1 - offset);
    const f = hz * res * p.rnd(0.91, 1.09);
    p.hiss(out, { t0: at, f, sweepTo: f * 0.71, sweepMs: length * 0.46, q: 7, rate: p.rnd(0.47, 0.75),
      att: length * 0.29, dec: length * 0.69, g });
    p.hiss(out, { t0: at, filter: 'lowpass', f: 230, att: length * 0.21, dec: length * 0.73, g: g * 0.58 });
  }
}

/** A dry snap, then two modes of the torn plate. */
function rivet(out, p, t0, g) {
  const f = p.rnd(710, 1600);
  p.hiss(out, { t0, f: f * 2.45, q: 0.85, dec: 0.062, g });
  p.hiss(out, { t0: t0 + p.rnd(0.005, 0.022), f, q: 1.7, dec: 0.18, g: g * 0.82 });
  p.tone(out, { t0, f0: f, att: 0.001, dec: 0.23, g: g * 0.069 });
  p.tone(out, { t0, f0: f * 2.49, att: 0.002, dec: 0.16, g: g * 0.033 });
}

/** Scattered splinters, grit or crackle, thinning towards the end. */
function scatter(out, p, t0, { count, span, filter = 'bandpass', low, high, q = 3, dec = 0.05, g }) {
  for (let i = 0; i < count; i++) {
    p.hiss(out, { t0: t0 + span * (i + p.rnd(0, 0.92)) / count, filter, f: p.rnd(low, high), q,
      rate: p.rnd(0.65, 1.12), att: 0.002, dec: dec * p.rnd(0.62, 1.3), g: g * (1 - 0.7 * i / count) });
  }
}

const eventLength = options => Math.max(0.5, Math.min(4, Number.isFinite(options?.seconds) ? options.seconds : 3));

function flakShot(out, p, options, t0) {
  const k = p.rnd(0.92, 1.08);
  p.hiss(out, { t0, f: 2370 * k, q: 0.62, dec: 0.073, g: 0.64 });
  p.hiss(out, { t0: t0 + 0.002, filter: 'lowpass', f: 1380 * k, sweepTo: 180, sweepMs: 0.085,
    q: 0.8, rate: p.rnd(0.64, 0.94), att: 0.003, dec: 0.32, g: 0.95 });
  p.tone(out, { t0, f0: 140 * k, f1: 56, att: 0.002, dec: 0.125, g: 0.18 });
  p.hiss(out, { t0: t0 + p.rnd(0.025, 0.037), f: 1160 * k, q: 1.4, dec: 0.091, g: 0.32 });
  p.hiss(out, { t0: t0 + 0.045, f: 380 * k, q: 0.7, att: 0.018, dec: 0.35, g: 0.32 });
}

function flakBurst(out, p, options, t0) {
  const k = p.rnd(0.84, 1.16);
  p.hiss(out, { t0, f: 1850 * k, q: 0.6, dec: 0.115, g: 0.67 });
  p.hiss(out, { t0, filter: 'lowpass', f: 930 * k, sweepTo: 160, sweepMs: 0.18,
    q: 0.55, rate: p.rnd(0.54, 0.87), att: 0.005, dec: 0.59, g: 1.15 });
  p.tone(out, { t0, f0: 111 * k, f1: 51, att: 0.003, dec: 0.2, g: 0.17 });
  p.hiss(out, { t0: t0 + 0.07, f: 410 * k, q: 0.7, att: 0.05, dec: 0.55, g: 0.37 });
  scatter(out, p, t0 + 0.015, { count: 3, span: 0.125, low: 1400, high: 3600, q: 1.3, dec: 0.08, g: 0.24 });
}

function bridgeDamaged(out, p, options, t0) {
  steel(out, p, t0, 1.35, 510, 0.72);
  for (const at of [0.035, 0.255, 0.36, 0.8]) rivet(out, p, t0 + at + p.rnd(0, 0.1), 0.34);
}

function bridgeFailing(out, p, options, t0) {
  const seconds = eventLength(options);
  steel(out, p, t0, seconds, 680, 0.87);
  for (const k of [0.04, 0.34, 0.56, 0.74, 0.82, 0.95]) rivet(out, p, t0 + (k + p.rnd(0, 0.04)) * seconds, 0.29 + 0.16 * k);
}

function bridgeDown(out, p, { water = false } = {}, t0) {
  p.hiss(out, { t0, filter: 'lowpass', f: 990, sweepTo: 120, sweepMs: 1.5, rate: 0.48, att: 0.015, dec: 2.6, g: 0.91 });
  // An uneven cascade of dull impacts and decoupled steel resonances.
  for (const [offset, hz] of [[0.04, 173], [0.21, 308], [0.39, 139], [0.88, 194]]) {
    const at = t0 + offset + p.rnd(0, 0.062);
    const f = hz * p.rnd(0.94, 1.06);
    p.hiss(out, { t0: at, filter: 'lowpass', f: 280, rate: p.rnd(0.43, 0.72), dec: 1.3, g: 1.1 });
    p.hiss(out, { t0: at, f: f * 5, q: 0.82, dec: 0.34, g: 0.48 });
    p.tone(out, { t0: at, f0: f, f1: f * 0.98, att: 0.002, dec: 1.06, g: 0.069 });
    p.tone(out, { t0: at, f0: f * 2.76, att: 0.002, dec: 0.63, g: 0.028 });
  }
  scatter(out, p, t0 + 0.35, { count: 9, span: 2.1, low: 630, high: 2750, q: 1.7, dec: 0.12, g: 0.24 });
  if (water) waterBurst(out, p, { size: 1.35 }, t0 + 0.55);
}

function waterBurst(out, p, { size = 1 } = {}, t0) {
  const big = Math.max(0.4, Math.min(1.8, size));
  p.hiss(out, { t0, filter: 'lowpass', f: 590, sweepTo: 175, sweepMs: 0.44, rate: 0.55, att: 0.027, dec: 0.8 + 0.45 * big, g: 0.53 * big });
  p.hiss(out, { t0, f: 1270, sweepTo: 460, sweepMs: 0.32, q: 0.58, att: 0.08, dec: 0.8 + 0.4 * big, g: 0.27 * big });
  p.hiss(out, { t0: t0 + 0.1, f: 2450, q: 0.66, att: 0.13, dec: 1.1, g: 0.119 * big });
  scatter(out, p, t0 + 0.23, { count: 8, span: 0.92, low: 460, high: 2350, q: 1.4, dec: 0.17, g: 0.17 * big });
}

/** A fuel tank going up: the rising whoomph under the blast take, then the roar and crackle. */
function fuelBurst(out, p, options, t0) {
  p.hiss(out, { t0, filter: 'lowpass', f: 140, sweepTo: 1400, sweepMs: 0.35, q: 0.7, att: 0.09, dec: 1.5, g: 0.55 });
  p.hiss(out, { t0, f: p.rnd(85, 130), sweepTo: 72, sweepMs: 0.5, q: 0.7, rate: 0.42, att: 0.075, dec: 1.7, g: 1.3 });
  p.hiss(out, { t0: t0 + 0.2, filter: 'bandpass', f: 420, q: 0.5, att: 0.3, dec: 1.8, g: 0.22 });
  scatter(out, p, t0 + 0.4, { count: 9, span: 1.7, filter: 'highpass', low: 2400, high: 4200, q: 0.8, dec: 0.025, g: 0.12 });
}

function radarPing(out, p, options, t0) {
  p.tone(out, { t0, type: 'sine', f0: 1480, f1: 1420, att: 0.006, dec: 0.55, g: 0.06 });
  p.tone(out, { t0, type: 'sine', f0: 2220, f1: 2190, att: 0.006, dec: 0.25, g: 0.018 });
}

function radarDown(out, p, options, t0) {
  const length = eventLength(options);
  p.hiss(out, { t0, filter: 'bandpass', f: 2000, q: 4, dec: 0.03, g: 0.18 });
  latch(out, p, t0 + 0.04, 630, 0.18);
  p.hiss(out, { t0, f: 795, q: 4, sweepTo: 185, sweepMs: length * 0.73, att: length * 0.16, dec: length * 0.8, g: 0.56 });
  p.hiss(out, { t0, f: 235, q: 0.8, sweepTo: 90, sweepMs: length * 0.74, att: 0.08, dec: length, g: 0.54 });
  p.tone(out, { t0, f0: 367, f1: 57, att: 0.05, dec: length, g: 0.025 });
}

/** Stepping onto or off the open fibreglass deck: a hull knock and the slosh under it. */
function boatBoard(out, p, options, t0) {
  p.tone(out, { t0, type: 'sine', f0: 130, f1: 70, att: 0.002, dec: 0.12, g: 0.18 });
  p.hiss(out, { t0, filter: 'bandpass', f: 520, q: 2, dec: 0.09, g: 0.16 });
  p.hiss(out, { t0: t0 + 0.08, filter: 'bandpass', f: 900, sweepTo: 380, sweepMs: 0.35, q: 1.2, att: 0.06, dec: 0.35, g: 0.1 });
}

// Fabric is a broad, dull drag with finer fibres catching towards the end.
// Each pass has its own pressure, pitch and length, including successive wraps.
function fabric(out, p, t0, g, length, bright = 1) {
  const d = length * p.rnd(0.85, 1.07);
  p.hiss(out, { t0, f: p.rnd(500, 930), sweepTo: 420, sweepMs: d, q: 0.65, rate: p.rnd(0.62, 0.95),
    att: d * 0.31, dec: d * 0.85, g });
  p.hiss(out, { t0: t0 + d * 0.12, f: p.rnd(1750, 2650) * bright, sweepTo: 3800 * bright, sweepMs: d * 0.45,
    q: 0.75, rate: p.rnd(0.85, 1.11), att: d * 0.42, dec: d * 0.54, g: g * 0.36 });
  scatter(out, p, t0 + d * 0.37, { count: 4, span: d * 0.45, low: 1250 * bright, high: 4700 * bright, q: 1.3, dec: 0.026, g: g * 0.25 });
}

/** A catch hits its stop, rebounds, then leaves a short inharmonic ring. */
function latch(out, p, t0, f, g) {
  const pitch = f * p.rnd(0.93, 1.07);
  p.hiss(out, { t0, f: pitch * 1.7, q: 1.15, dec: 0.065, g });
  p.hiss(out, { t0: t0 + p.rnd(0.014, 0.024), f: pitch * 3.7, q: 1.6, dec: 0.045, g: g * 0.72 });
  p.tone(out, { t0, f0: pitch, att: 0.001, dec: 0.058, g: g * 0.22 });
  p.tone(out, { t0: t0 + 0.003, f0: pitch * 2.67, att: 0.001, dec: 0.105, g: g * 0.09 });
}

function bandageWrapper(out, p, options, t0) {
  fabric(out, p, t0, 0.18, 0.22, 1.35);
  p.hiss(out, { t0: t0 + 0.022, f: 4200, sweepTo: 1500, sweepMs: 0.09, q: 0.85, att: 0.017, dec: 0.16, g: 0.11 });
  scatter(out, p, t0 + 0.016, { count: 6, span: 0.15, low: 2100, high: 6300, dec: 0.026, g: 0.16 });
}

function bandageWrap(out, p, options, t0) {
  fabric(out, p, t0, p.rnd(0.11, 0.16), 0.25, 0.67);
}

function bandageClip(out, p, options, t0) {
  latch(out, p, t0, 1400, 0.16);
  p.hiss(out, { t0: t0 + 0.065, filter: 'lowpass', f: 720, att: 0.012, dec: 0.16, g: 0.25 });
  p.hiss(out, { t0: t0 + 0.073, f: 1700, q: 0.7, att: 0.002, dec: 0.08, g: 0.08 });
}

function pouch(out, p, options, t0) {
  fabric(out, p, t0, 0.2, 0.15);
  latch(out, p, t0 + p.rnd(0.108, 0.131), 580, 0.2);
}

function resupply(out, p, options, t0) {
  latch(out, p, t0, 690, 0.19);
  p.hiss(out, { t0: t0 + 0.05, f: 1000, q: 0.7, att: 0.032, dec: 0.21, g: 0.14 });
  const clickAt = t0 + p.rnd(0.121, 0.151);
  latch(out, p, clickAt, 1040, 0.19);
  scatter(out, p, clickAt + 0.03, { count: 4, span: 0.105, low: 1900, high: 4400, q: 2, dec: 0.038, g: 0.14 });
}

function bandageRestock(out, p, options, t0) {
  fabric(out, p, t0, 0.15, 0.2);
  latch(out, p, t0 + 0.14, 1220, 0.12);
}

// A soft two-part cue uses a short upper partial on the attack. Keep the
// fundamentals clear on small speakers without a square wave's hard edge.
function signal(out, p, t0, f, g, dec = 0.3) {
  p.tone(out, { t0, f0: f, att: 0.009, dec, g });
  p.tone(out, { t0, f0: f * 2.012, att: 0.004, dec: dec * 0.53, g: g * 0.32 });
  p.hiss(out, { t0, f: f * 2, q: 0.95, dec: 0.035, g: g * 0.48 });
}

function refused(out, p, options, t0) {
  signal(out, p, t0, 325, 0.065, 0.14);
  signal(out, p, t0 + 0.102, 248, 0.056, 0.15);
}

function cratePlaced(out, p, { medical = false, type } = {}, t0) {
  const soft = type === 'sandbag';
  const f = (medical ? 195 : 115) * p.rnd(0.95, 1.06);
  p.hiss(out, { t0, filter: 'lowpass', f: soft ? 530 : 1150, q: 0.7, dec: 0.3, g: 0.48 });
  p.hiss(out, { t0: t0 + 0.01, f: 265, q: 0.72, dec: 0.23, g: 0.45 });
  p.tone(out, { t0, f0: f, f1: f * 0.8, att: 0.003, dec: 0.13, g: medical ? 0.07 : 0.13 });
  if (soft) return fabric(out, p, t0 + 0.025, 0.22, 0.22, 0.55);
  latch(out, p, t0 + p.rnd(0.029, 0.046), medical ? 1150 : 550, 0.2);
  latch(out, p, t0 + p.rnd(0.104, 0.135), medical ? 1620 : 1020, 0.13);
}

function crateDestroyed(out, p, options, t0) {
  p.hiss(out, { t0, f: p.rnd(1000, 1600), q: 0.8, dec: 0.13, g: 0.5 });
  p.hiss(out, { t0: t0 + 0.005, filter: 'lowpass', f: 320, att: 0.004, dec: 0.36, g: 0.68 });
  p.tone(out, { t0, f0: 140, f1: 82, att: 0.002, dec: 0.14, g: 0.09 });
  scatter(out, p, t0 + 0.04, { count: 7, span: 0.45, low: 520, high: 3400, q: 1.5, dec: 0.085, g: 0.26 });
}

/* ----------------------------------------------- pickups & round objectives */

function pickup(out, p, options, t0) {
  if (options.type === 'ammo') return resupply(out, p, options, t0);
  if (options.type === 'health') {
    bandageRestock(out, p, options, t0);
    signal(out, p, t0 + 0.055, 660, 0.032, 0.36);
  } else if (options.type === 'cash') {
    latch(out, p, t0, 1700, 0.11);
    for (const [at, f] of [[0, 1480], [0.056, 1980]]) {
      p.tone(out, { t0: t0 + at, f0: f, att: 0.002, dec: 0.37, g: 0.027 });
      p.tone(out, { t0: t0 + at, f0: f * 2.47, att: 0.001, dec: 0.17, g: 0.012 });
    }
  } else {
    // Armour seats with a strap pull and a lower, heavier clasp.
    fabric(out, p, t0, 0.17, 0.16, 0.7);
    latch(out, p, t0 + 0.103, 440, 0.25);
    p.hiss(out, { t0: t0 + 0.11, filter: 'lowpass', f: 490, dec: 0.25, g: 0.46 });
  }
}

function bombPickup(out, p, options, t0) {
  pouch(out, p, options, t0);
  signal(out, p, t0 + 0.145, 885, 0.047, 0.24);
}

function interaction(out, p, { action }, t0) {
  latch(out, p, t0, action === 'defuse' ? 1530 : 810, 0.16);
  fabric(out, p, t0 + 0.02, 0.145, 0.18, 0.67);
}

function bombTick(out, p, { urgent }, t0) {
  signal(out, p, t0, urgent ? 1390 : 1160, urgent ? 0.08 : 0.062, urgent ? 0.155 : 0.12);
}

/** Short alert phrases, ordered by attack time in seconds. */
function phrase(...pulses) {
  return (out, p, options, t0) => {
    for (const [start, hz, level, decay] of pulses) signal(out, p, t0 + start, hz, level, decay);
  };
}

function vehicle(out, p, { phase }, t0) {
  if (phase === 'destroyed') {
    crateDestroyed(out, p, {}, t0);
    p.hiss(out, { t0: t0 + 0.035, filter: 'lowpass', f: 490, sweepTo: 115, sweepMs: 0.36, dec: 1.2, g: 0.84 });
    return;
  }
  if (phase === 'deploy') {
    latch(out, p, t0, 570, 0.24);
    p.hiss(out, { t0: t0 + 0.02, f: 1530, sweepTo: 470, sweepMs: 0.3, q: 0.8, att: 0.035, dec: 0.58, g: 0.25 });
    latch(out, p, t0 + 0.29, 330, 0.31);
    return;
  }
  // Motor catching, with the continuous drive handled by the vehicle voice.
  p.hiss(out, { t0, f: 125, sweepTo: 250, sweepMs: 0.46, q: 0.85, att: 0.13, dec: 1.2, g: 0.95 });
  for (const delay of [0, 0.095, 0.163, 0.217]) {
    p.hiss(out, { t0: t0 + delay, filter: 'lowpass', f: p.rnd(240, 490), dec: 0.18, g: 0.45 });
  }
}

const cue = (render, life, priority, range, gain, budget = 0, window = 0.25) =>
  Object.freeze({ render, life, priority, range, gain, budget, window });

/**
 * The one-shots by kind: renderer, voice lifetime (s), pool priority, audible
 * radius (m; 400 also gets the speed-of-sound delay past 150 m), output level,
 * and at most `budget` voices per `window` seconds (0: unlimited).
 */
export const FIELD_CUES = Object.freeze({
  flak_shot: cue(flakShot, 0.48, 2, 400, 0.7, 3),
  flak_burst: cue(flakBurst, 0.7, 2, 400, 0.75, 3),
  bridge_damaged: cue(bridgeDamaged, 1.9, 3, 400, 0.6, 2, 0.5),
  bridge_failing: cue(bridgeFailing, options => eventLength(options) + 0.5, 3, 400, 0.6, 2, 0.5),
  bridge_down: cue(bridgeDown, 3.4, 3, 400, 0.7, 2, 0.5),
  water_burst: cue(waterBurst, 2.2, 2, 400, 0.6, 3, 0.4),
  fuel_burst: cue(fuelBurst, 2.5, 2, 400, 0.7, 3, 0.4),
  radar_ping: cue(radarPing, 0.7, 0, 220, 0.8, 2, 1),
  radar_down: cue(radarDown, options => eventLength(options) + 0.2, 1, 220, 0.8, 2, 1),
  boat_board: cue(boatBoard, 0.6, 0, 40, 0.8),
  medkit_open: cue(pouch, 0.42, 2, 40, 0.8, 1, 0.3),
  bandage_wrapper: cue(bandageWrapper, 0.3, 2, 40, 0.8),
  bandage_wrap: cue(bandageWrap, 0.35, 2, 40, 0.8),
  bandage_clip: cue(bandageClip, 0.3, 2, 40, 0.8),
  pouch: cue(pouch, 0.3, 2, 40, 0.8),
  resupply: cue(resupply, 0.4, 2, 40, 0.8),
  bandage_restock: cue(bandageRestock, 0.3, 2, 40, 0.8),
  refused: cue(refused, 0.3, 2, 40, 0.8),
  crate_placed: cue(cratePlaced, 0.5, 1, 45, 0.8, 4),
  crate_destroyed: cue(crateDestroyed, 0.8, 1, 70, 0.8, 4),
  powerup: cue(pickup, 0.5, 2, 40, 0.85),
  interaction_start: cue(interaction, 0.35, 1, 40, 0.8, 1, 0.3),
  bomb_pickup: cue(bombPickup, 0.5, 2, 40, 0.85, 1),
  bomb_drop: cue(cratePlaced, 0.5, 1, 32, 0.55, 1),
  bomb_plant: cue(phrase([0, 682, 0.078, 0.19], [0.127, 682, 0.078, 0.2], [0.26, 1024, 0.085, 0.35]), 0.7, 3, 100, 0.9),
  bomb_defuse: cue(phrase([0, 880, 0.075], [0.145, 660, 0.065], [0.24, 440, 0.079, 0.47]), 0.8, 3, 100, 0.9),
  bomb_tick: cue(bombTick, 0.24, 2, 48, 0.83, 1, 0.095),
  bastion_build: cue(cratePlaced, 0.5, 1, 50, 0.8, 4),
  bastion_structure: cue(crateDestroyed, 0.8, 2, 80, 0.9, 3),
  bastion_vehicle: cue(vehicle, 1.5, 2, 160, 1, 3),
  bastion_stage: cue(phrase([0, 392, 0.065], [0.135, 523, 0.063], [0.28, 784, 0.06, 0.6]), 1, 2, 100, 1),
  bastion_wave: cue(phrase([0, 196, 0.085, 0.7], [0.02, 293, 0.055], [0.16, 392, 0.071, 0.52]), 0.8, 2, 100, 1),
  bastion_regroup: cue(phrase([0, 659, 0.08], [0.2, 440, 0.078, 0.47]), 0.8, 2, 100, 1),
  bastion_extract: cue(phrase([0, 660, 0.07], [0.15, 990, 0.065], [0.49, 660, 0.07], [0.64, 990, 0.065, 0.54]), 1.3, 3, 100, 1),
  bastion_charge: cue(phrase([0, 540, 0.09], [0.16, 810, 0.09], [0.28, 1120, 0.085]), 0.65, 3, 100, 1, 3),
  bastion_breach: cue(phrase([0, 340, 0.105], [0.14, 340, 0.105], [0.27, 245, 0.1]), 0.7, 3, 120, 1, 1, 0.5),
  bastion_alarm: cue(phrase([0, 710, 0.09], [0.15, 490, 0.095], [0.35, 710, 0.09], [0.5, 490, 0.075]), 0.9, 3, 100, 1, 1, 0.6),
  bastion_tier: cue(phrase([0, 147, 0.11, 0.85], [0.028, 220, 0.06, 0.62], [0.05, 293, 0.045]), 1, 2, 100, 1),
  bastion_stragglers: cue(phrase([0, 586, 0.057], [0.11, 880, 0.055]), 0.5, 2, 100, 1),
  bastion_withdraw: cue(phrase([0, 586, 0.054], [0.12, 392, 0.052]), 0.5, 1, 100, 1),
  bastion_supply: cue(phrase([0, 440, 0.063], [0.17, 554, 0.055, 0.45]), 0.75, 2, 100, 1),
});

// Extra texture from short takes already in the active bank. Keep the
// procedural body even when a recording is available. All layers share a voice.
const TAKES = Object.freeze({
  pouch: ['weapons.handling.pull', 0.19, 0.025],
  medkit_open: ['weapons.handling.pull', 0.17, 0.03],
  resupply: ['weapons.handling.latch', 0.22, 0.09],
  bomb_pickup: ['weapons.handling.pull', 0.21, 0.025],
  interaction_start: ['weapons.handling.latch', 0.14, 0],
  crate_placed: ['weapons.handling.latch', 0.14, 0.04],
  water_burst: ['cq.wade.splash.1', 0.45, 0.01],
  boat_board: ['cq.bullet.water.1', 0.16, 0.075],
  bridge_down: ['cq.wade.splash.1', 0.52, 0.57],
});

export function fieldTake(kind, options) {
  if (kind === 'bridge_down' && !options?.water) return null;
  if (kind === 'powerup') return options?.type === 'armor' ? TAKES.pouch : options?.type === 'ammo' ? TAKES.resupply : null;
  return TAKES[kind] ?? null;
}
