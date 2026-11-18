// WebAudio synthesis operations bound once to one live AudioEngine context.

export function createVoices(engine) {
  const ctx = engine?.ctx;
  const noiseBuffer = engine?.noiseBuffer;
  if (!ctx || ctx.state === 'closed' || !noiseBuffer) {
    throw new Error('createVoices requires a live AudioEngine context');
  }

  function nowT(offset = 0) {
    return ctx.currentTime + 0.001 + offset;
  }

  function rnd(a, b) {
    return a + Math.random() * (b - a);
  }

  function createGain() {
    return ctx.createGain();
  }

  function createOscillator() {
    return ctx.createOscillator();
  }

  function finite(value, fallback) {
    return Number.isFinite(value) ? value : fallback;
  }

  function maxFilterHz() {
    const sr = ctx?.sampleRate;
    return Number.isFinite(sr) && sr > 0 ? Math.max(2000, sr * 0.49) : 22000;
  }

  function disconnectOnEnd(source, ...nodes) {
    source.onended = () => {
      source.onended = null;
      source.disconnect?.();
      for (const node of nodes) node?.disconnect?.();
    };
  }

  function biquad(type, frequency, q) {
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = Math.min(maxFilterHz(), Math.max(20, finite(frequency, 1000)));
    if (q != null) filter.Q.value = Math.max(0.0001, finite(q, 1));
    return filter;
  }

  function shaper(drive) {
    const waveShaper = ctx.createWaveShaper();
    const length = 256;
    const curve = new Float32Array(length);
    const d = Math.max(0.01, finite(drive, 1));
    const norm = Math.tanh(d);
    for (let i = 0; i < length; i++) {
      const x = (i / (length - 1)) * 2 - 1;
      curve[i] = Math.tanh(x * d) / norm;
    }
    waveShaper.curve = curve;
    return waveShaper;
  }

  function envGain(t0, peak, attackSec, decaySec) {
    const gain = ctx.createGain();
    const param = gain.gain;
    const start = Math.max(0, finite(t0, nowT()));
    const attack = Math.max(0.001, finite(attackSec, 0.003));
    const decay = Math.max(0.002, finite(decaySec, 0.08));
    param.setValueAtTime(0.0001, start);
    param.linearRampToValueAtTime(Math.max(0.0002, finite(peak, 0.0002)), start + attack);
    param.exponentialRampToValueAtTime(
      0.0001,
      start + attack + decay,
    );
    return gain;
  }

  // o={t0,type,f0,f1,detune,g,att,dec}
  function tone(dest, o = {}) {
    if (!dest) return;
    const t0 = Math.max(0, finite(o.t0, nowT()));
    const attack = Math.max(0.001, finite(o.att, 0.003));
    const decay = Math.max(0.002, finite(o.dec, 0.1));
    const oscillator = ctx.createOscillator();
    oscillator.type = o.type || 'sine';
    oscillator.frequency.setValueAtTime(Math.max(1, finite(o.f0, 220)), t0);
    if (Number.isFinite(o.f1) && o.f1 > 0) {
      oscillator.frequency.exponentialRampToValueAtTime(
        Math.max(1, o.f1),
        t0 + decay,
      );
    }
    if (Number.isFinite(o.detune) && o.detune !== 0) oscillator.detune.value = o.detune;
    const gain = envGain(t0, o.g ?? 0.3, attack, decay);
    oscillator.connect(gain).connect(dest);
    disconnectOnEnd(oscillator, gain);
    oscillator.start(t0);
    oscillator.stop(t0 + attack + decay + 0.03);
  }

  // o={t0,filter,f,q,sweepTo,sweepMs,rate,g,att,dec,pan}
  function hiss(dest, o = {}) {
    if (!dest) return;
    const t0 = Math.max(0, finite(o.t0, nowT()));
    const attack = Math.max(0.001, finite(o.att, 0.001));
    const decay = Math.max(0.002, finite(o.dec, 0.08));
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer;
    source.loop = true;
    if (Number.isFinite(o.rate) && o.rate > 0) source.playbackRate.value = o.rate;
    const startFreq = Math.min(maxFilterHz(), Math.max(20, finite(o.f, 1200)));
    const filter = biquad(o.filter || 'bandpass', startFreq, o.q ?? 1);
    if (Number.isFinite(o.sweepTo) && o.sweepTo > 0) {
      const sweepDur = Math.max(0.002, finite(o.sweepMs, decay));
      filter.frequency.setValueAtTime(startFreq, t0);
      filter.frequency.exponentialRampToValueAtTime(
        Math.min(maxFilterHz(), Math.max(30, o.sweepTo)),
        t0 + sweepDur,
      );
    }
    const gain = envGain(t0, o.g ?? 0.3, attack, decay);
    let last = gain;
    if (Number.isFinite(o.pan) && o.pan !== 0 && ctx.createStereoPanner) {
      const stereo = ctx.createStereoPanner();
      stereo.pan.value = Math.max(-1, Math.min(1, o.pan));
      gain.connect(stereo);
      last = stereo;
    }
    source.connect(filter).connect(gain);
    last.connect(dest);
    disconnectOnEnd(source, filter, gain, last !== gain ? last : null);
    source.start(t0);
    source.stop(t0 + attack + decay + 0.05);
  }

  return {
    nowT,
    rnd,
    biquad,
    shaper,
    envGain,
    tone,
    hiss,
    createGain,
    createOscillator,
  };
}
