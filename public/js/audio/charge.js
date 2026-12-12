import { quarryMaterial } from '../../../shared/quarry-rules.js';

const HOLD = .14, FADE = .045, ATTACK = .016;

function target(param, value, at) {
  param.cancelScheduledValues(at);
  param.setTargetAtTime(value, at, .027);
}

// Track the short amplitude ramp explicitly. A quick release and re-press
// must continue from the current level even on browsers without cancelAndHold.
function gainAt(voice, at) {
  if (at >= voice.end) return 0;
  if (at >= voice.fade) return voice.level * (voice.end - at) / (voice.end - voice.fade);
  return voice.from + (voice.level - voice.from) * Math.min(1, (at - voice.start) / ATTACK);
}

// The local charge is the sound of one object in the player's hands. Its
// pressure, flutter and resonances share a single, time-limited output.
export class ChargeLoop {
  constructor(engine, pool, samples) {
    this.engine = engine;
    this.pool = pool;
    this.samples = samples;
    this.voice = null;
  }

  _build(ctx, at, weapon) {
    const output = this.pool.acquire({ priority: 1 }, HOLD + FADE);
    const volume = ctx.createGain();
    volume.gain.value = 0;
    volume.connect(output);
    const air = ctx.createBufferSource();
    air.buffer = this.engine.noiseBuffer;
    air.loop = true;
    const vent = ctx.createBiquadFilter();
    vent.type = 'bandpass';
    vent.frequency.value = 280;
    vent.Q.value = .78;
    const inlet = ctx.createGain();
    inlet.gain.value = 1;
    air.connect(vent).connect(inlet).connect(volume);
    const sources = [air], nodes = [vent, inlet, volume];
    const oscillator = (freq, depth, dst) => {
      const wave = ctx.createOscillator(), gain = ctx.createGain();
      wave.frequency.value = freq;
      gain.gain.value = depth;
      wave.connect(gain).connect(dst);
      sources.push(wave);
      nodes.push(gain);
      return wave.frequency;
    };
    const tune = weapon === 'quarry'
      ? quarryBearing({ ctx, volume, vent, inlet, sources, oscillator }, this.samples.getBuffer('weapons.quarry.loop'))
      : chargeTexture({ volume, vent, inlet, oscillator }, weapon);
    const voice = { output, ctx, volume, sources, weapon, tune, start: at, fade: at,
      end: at, from: 0, level: 0, stopping: false };
    this.voice = voice;
    for (const source of sources) {
      if (source.loop) source.start(at, Math.random() * .8);
      else source.start(at);
    }
    this.pool.addCleanup(output, () => {
      for (const source of sources) {
        try { source.stop(); } catch {}
        source.disconnect();
      }
      for (const node of nodes) node.disconnect();
      if (this.voice === voice) this.voice = null;
    });
    return voice;
  }

  refresh(weapon, charge, block) {
    const ctx = this.engine.ctx;
    if (ctx?.state !== 'running') { this.stop(); return false; }
    const at = ctx.currentTime;
    if (this.voice && (this.voice.ctx !== ctx || at >= this.voice.end)) this.dispose();
    if (this.voice && this.voice.weapon !== weapon) {
      this.stop();
      // The old voice has a 22 ms release and remains owned by the pool.
      this.voice = null;
    }
    const voice = this.voice || this._build(ctx, at, weapon);
    if (!this.voice) return false; // The pool can reject a new loop under load.
    const from = gainAt(voice, at);
    const level = voice.tune(at, charge, block);
    Object.assign(voice, { start: at, from, level, fade: at + HOLD, end: at + HOLD + FADE, stopping: false });
    const param = voice.volume.gain;
    param.cancelScheduledValues(at);
    param.setValueAtTime(from, at);
    param.linearRampToValueAtTime(level, at + ATTACK);
    param.setValueAtTime(level, voice.fade);
    param.linearRampToValueAtTime(0, voice.end);
    // A missed frame, lost pointer or background tab cannot leave a voice on.
    for (const source of voice.sources) source.stop(voice.end);
    this.pool.refresh(voice.output, null, HOLD + FADE);
    return true;
  }

  stop() {
    const voice = this.voice;
    if (!voice || voice.stopping) return;
    const at = voice.ctx.currentTime;
    if (at >= voice.end) { this.dispose(); return; }
    const level = gainAt(voice, at);
    const end = Math.min(voice.end, at + .022);
    const param = voice.volume.gain;
    param.cancelScheduledValues(at);
    param.setValueAtTime(level, at);
    param.linearRampToValueAtTime(0, end);
    Object.assign(voice, { stopping: true, fade: at, level, end });
    for (const source of voice.sources) source.stop(end);
  }

  dispose() {
    if (this.voice) this.pool.release(this.voice.output);
    this.voice = null;
  }
}

// A steel bearing hum and turbine buffeting rise together. Load brakes
// both and closes the air inlet, without starting a second graph.
function quarryBearing({ ctx, volume, vent, inlet, sources, oscillator }, sample) {
  const rate = oscillator(7, .33, inlet.gain);
  let hub, bearing;
  if (sample) {
    const motor = ctx.createBufferSource();
    motor.buffer = sample;
    motor.loop = true;
    motor.playbackRate.value = .45;
    motor.connect(volume);
    sources.push(motor);
    hub = motor.playbackRate;
  } else {
    hub = oscillator(57, .15, volume);
    bearing = oscillator(117, .057, volume);
  }
  return (at, charge, block) => {
    const loaded = quarryMaterial(block) !== 'air';
    const hz = loaded ? 81 : 57 + 94 * charge;
    target(rate, hz * .14, at);
    if (bearing) {
      target(hub, hz, at);
      target(bearing, hz * 2 + 3.7, at);
    } else target(hub, hz / 126, at);
    target(vent.frequency, loaded ? 305 : 280 + charge * 1200, at);
    target(inlet.gain, loaded ? .4 : 1, at);
    return loaded ? .083 : .05 + .15 * charge;
  };
}

function chargeTexture({ volume, vent, inlet, oscillator }, weapon) {
  if (weapon === 'bubble') {
    // Stretch a lightly wobbling film over an increasingly leaky air jet.
    const film = oscillator(246, .22, volume);
    const wobble = oscillator(5, 23, film);
    const bubbles = oscillator(9, .42, inlet.gain);
    return (at, charge) => {
      target(vent.frequency, 520 + 1680 * charge, at);
      target(film, 246 + 164 * charge, at);
      target(wobble, 5 + 6 * charge, at);
      target(bubbles, 9 + 12 * charge, at);
      return .047 + .126 * charge;
    };
  }
  // An uneven electrical hiss carries the climb. Two quiet modes drift
  // against one another under it, so a held full charge has a gentle beat.
  const heavy = weapon === 'chargerifle';
  const low = oscillator(heavy ? 83 : 153, heavy ? .29 : .17, volume);
  const harmonic = oscillator(heavy ? 170 : 310, .083, volume);
  const pulses = oscillator(6, heavy ? .55 : .32, inlet.gain);
  vent.Q.value = heavy ? .98 : 1.65;
  return (at, charge) => {
    const f = heavy ? 83 + 54 * charge : 153 + 149 * charge;
    target(low, f, at);
    target(harmonic, 2 * f + 3 + charge * 6, at);
    target(pulses, heavy ? 6 + 14 * charge : 9 + 25 * charge, at);
    target(vent.frequency, heavy ? 390 + 1150 * charge : 750 + 2500 * charge, at);
    return .05 + (heavy ? .159 : .129) * charge;
  };
}
