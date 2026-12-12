// Presentation only. Render the firing pulses once at 24 kHz. A Bastion
// convoy shares the PCM, with independent playback offsets and pitch.
const motorBuffers = new WeakMap();
const RATE = 24000;
const MOTOR_RATES = Object.freeze({ buggy: 1.42, apc: 0.88, walker: 0.66, jeep: 1.02, tank: 0.8 });
const unit = value => Math.max(0, Math.min(1, value));

// The heavy engine may be heard before the samples decode. Excite the
// resonances with uneven bursts of pressure, not a pitched oscillator.
// Warm both the pulses and the filters across the loop seam.
export function heavyMotorTexture() {
  const data = new Float32Array(RATE * 2);
  let seed = 0x5092c8a9;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const period = data.length / 76;
  let pulse = 0, pressure = 0;
  for (let i = 0; i < 76; i++) {
    const start = Math.floor((i + 0.35 + random() * 0.19) * period);
    data[start] = (i % 4 === 0 ? 1.24 : 0.85) * (0.73 + 0.48 * random());
  }
  for (let i = -1500; i < data.length; i++) {
    pulse = pulse * 0.979 + data[i < 0 ? i + data.length : i];
    pressure += (pulse - pressure) * 0.24;
    if (i >= 0) data[i] = (2 * random() - 1) * (0.7 + pressure * 1.8) + pressure * 0.84;
  }
  const mix = new Float32Array(data.length);
  for (const [hz, q, weight] of [[129, 2.7, 1.85], [191, 2.2, 1.55], [928, 1.75, 1.36]]) {
    const f = 2 * Math.sin(Math.PI * hz / RATE);
    let low = 0, mid = 0;
    for (let i = -2400; i < data.length; i++) {
      const sample = data[i < 0 ? i + data.length : i];
      low += f * mid;
      mid += f * (sample - low - mid / q);
      if (i >= 0) mix[i] += mid * weight;
    }
  }
  for (let i = 0; i < mix.length; i++) mix[i] = Math.tanh(mix[i] * 0.69);
  return mix;
}

/** Uneven exhaust beats or four slightly asynchronous sets of prop blades.
 * The bursts wrap into the start of the buffer so the seam has a full tail. */
export function motorTexture(propeller) {
  const data = new Float32Array(RATE * 2);
  let seed = 0x4c4239;
  const random = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  };
  // Reuse a few pressure curves. Recomputing three sinusoids for every
  // passing blade can take most of the first frame with an FPV in range.
  const length = propeller ? 144 : 1540;
  const noise = new Float32Array(length);
  const shapes = Array.from({ length: 8 }, (_, i) => {
    const shape = new Float32Array(length);
    const hz = propeller ? 390 + i * 9 : 104 + i * 2;
    for (let k = 0; k < length; k++) {
      const t = k / RATE;
      const phase = 2 * Math.PI * hz * t;
      const env = Math.exp(-t * (propeller ? 720 : 92));
      const pressure = Math.sin(phase) + 0.36 * Math.sin(phase * 2.21);
      const edge = Math.sin(phase * (propeller ? 4.7 : 6.3)) * 0.35;
      shape[k] = env * (pressure + edge * env);
      if (!i) noise[k] = env * env * (propeller ? 1.65 : 2.45);
    }
    return shape;
  });
  for (const pulses of propeller ? [361, 373, 388, 399] : [72]) {
    const period = data.length / pulses;
    let drift = 0;
    for (let i = 0; i < pulses; i++) {
      drift = drift * 0.88 + (random() - 0.5) * 0.12;
      const start = Math.round((i + 0.5 + drift + (random() - 0.5) * (propeller ? 0.04 : 0.13)) * period);
      const force = (0.65 + 0.35 * random()) * (propeller || i % 4 === 0 ? 1 : 0.76);
      const shape = shapes[Math.floor(random() * shapes.length)];
      let turbulence = 0;
      for (let k = 0; k < length; k++) {
        turbulence += (random() * 2 - 1 - turbulence) * (propeller ? 0.45 : 0.14);
        data[(start + k) % data.length] += force * (shape[k] + turbulence * noise[k]);
      }
    }
  }
  let energy = 0, mean = 0;
  for (let i = 0; i < data.length; i++) { energy += data[i] * data[i]; mean += data[i]; }
  mean /= data.length;
  const gain = 0.28 / Math.sqrt(energy / data.length);
  for (let i = 0; i < data.length; i++) data[i] = Math.tanh((data[i] - mean) * gain);
  return data;
}

function motorBuffer(ctx, propeller, heavy) {
  let cache = motorBuffers.get(ctx);
  if (!cache) { cache = new Map(); motorBuffers.set(ctx, cache); }
  const key = heavy ? 'heavy' : propeller;
  if (!cache.has(key)) {
    const data = heavy ? heavyMotorTexture() : motorTexture(propeller);
    const buffer = ctx.createBuffer(1, data.length, RATE);
    buffer.getChannelData(0).set(data);
    cache.set(key, buffer);
  }
  return cache.get(key);
}

/** A modulator puts the crank or blade rate into the texture without a
 * continuous pitched note. Tracked hulls add a separate sprocket rhythm. */
export function createMotorVoice(ctx, output, kind, at, hz, trackSpeed, heavy = false) {
  const propeller = kind === 'fpv';
  const pulse = ctx.createGain();
  const gain = ctx.createGain();
  gain.gain.value = 0;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = 0.55;
  filter.frequency.value = propeller ? 4100 : kind === 'walker' ? 470 : 950;
  pulse.connect(filter).connect(gain).connect(output);
  const sources = [], nodes = [pulse, filter, gain];
  const modulate = (frequency, depth) => {
    const osc = ctx.createOscillator(), amount = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = frequency;
    amount.gain.value = depth;
    osc.connect(amount).connect(pulse.gain);
    osc.start(at);
    sources.push(osc);
    nodes.push(amount);
    return osc;
  };
  const osc = modulate(hz, propeller ? 0.52 : heavy ? 0.21 : 0.26);
  const sub = kind === 'tank' ? modulate(24 + trackSpeed * 2.8, heavy ? 0.22 : 0.48) : null;
  const motor = ctx.createBufferSource();
  motor.buffer = motorBuffer(ctx, propeller, heavy);
  motor.loop = true;
  motor.connect(pulse);
  motor.start(at, Math.random() * 1.95);
  sources.push(motor);
  return { ctx, output, kind, gain, filter, osc, sub, motor, nodes, sources, last: at, end: at, thudAt: at };
}

/** Speed from presented Bastion positions when no Conquest speed row exists. */
export function bastionSpeed(voice, pos, at) {
  const previous = voice.lastPosition;
  const dt = at - voice.last;
  voice.lastPosition = pos;
  if (!previous || !pos || !(dt > 0) || dt > 0.3) return 0;
  const distance = Math.hypot(pos[0] - previous[0], pos[1] - previous[1], pos[2] - previous[2]);
  return Math.min(18, distance / dt);
}

/** Hysteresis prevents quantized speeds near a shift boundary from hunting
 * between gears. The reverse range has only one gear. */
export function driveState(voice, speed, reverse, at) {
  const old = voice.gear;
  let gear = old ?? Math.min(3, Math.floor(speed / 6));
  while (gear < 3 && speed > (gear + 1) * 6 + 0.35) gear++;
  while (gear > 0 && speed < gear * 6 - 1) gear--;
  if (reverse) gear = 0;
  if (old != null && gear > old) voice.shiftAt = at;
  voice.gear = gear;
  const change = speed - (voice.previousSpeed ?? speed);
  // The client may present each 20 Hz snapshot for multiple frames.
  if (Math.abs(change) >= 0.01) {
    const dt = Math.max(0.035, Math.min(0.2, at - (voice.changedAt ?? voice.last ?? at)));
    voice.acceleration = Math.max(-1, Math.min(1, change / (dt * (voice.kind === 'tank' ? 4 : 8))));
    voice.changedAt = at;
  }
  voice.previousSpeed = speed;
  const load = (voice.acceleration || 0) * unit(1 - (at - (voice.changedAt ?? at)) / 0.25);
  const shift = unit(1 - (at - (voice.shiftAt ?? -Infinity)) / 0.18);
  const within = unit((speed - gear * 6 + 1) / 7.35);
  return { load, shift, rate: 0.71 + 0.53 * within + 0.036 * gear + 0.085 * load };
}

/** Track movement is independent of the engine: a coasting hull still rolls
 * and counter-rotating tracks can move while the hull stays in place. */
export function tankDriveMix(voice, speed, trackSpeed, options, at) {
  const { treads, reverse, wading, engineOn, occupied } = options ?? {};
  const running = engineOn !== false && occupied !== false;
  const previous = voice.previousSpeed;
  const drive = driveState(voice, speed, reverse, at);
  const left = treads?.left || 0, right = treads?.right || 0;
  const differential = (right - left) / 2;
  const turn = unit((Math.max(Math.abs(differential), trackSpeed - speed) - 0.03) / 1.3);
  const pivot = turn * unit(1 - speed / 3.5);
  const effort = unit(speed / 12);
  const treadSpeed = left || right ? (Math.abs(left) + Math.abs(right)) / 2 : trackSpeed;
  const rolling = Math.sqrt(unit(treadSpeed / 10));
  const hardness = treads?.road?.hardness ?? 0.76;
  const grit = treads?.road?.grit ?? 0;
  // Load up as the driver pulls away, turns or climbs. Engine speed relaxes
  // on lift-off while the sound of the shoes remains tied to road speed.
  const climb = unit((treads?.pitch || 0) * (reverse ? -1 : 1) * 2.6) * rolling;
  const pull = drive.load * unit(speed / 0.95);
  const power = running ? unit(effort + turn * 0.17 + pivot * 0.29 + pull * 0.31 + climb * 0.21) : 0;
  const shift = running && Math.abs(speed - previous) < 2 ? drive.shift : 0;
  const rpm = 0.74 + 0.39 * effort + 0.13 * pull + 0.09 * turn + 0.06 * climb - 0.09 * shift;
  const drag = unit(-pull * 1.3 - 0.24);
  const scrub = pivot + (turn - pivot) * 0.36;
  const road = wading ? 0.3 : 1;
  const outer = (Math.abs(right) - Math.abs(left)) / 2.6;
  const balance = voice.self ? 0.23 * Math.max(-1, Math.min(1, outer + Math.sign(differential) * pivot)) : 0;

  // A body hit on take-up or arrest. Use hysteresis, so a sequence of
  // near-zero corrections never sends repeated clunks to a parked cabin.
  const continuous = at - voice.last < 0.3 && voice.moving != null && Math.abs(speed - previous) < 4;
  const moving = Math.max(speed, treadSpeed) > (voice.moving ? 0.09 : 0.55);
  let jolt = 0;
  if (continuous && at >= (voice.nextJolt ?? 0)) {
    if (moving && !voice.moving && running) jolt = 0.48;
    if (!moving && voice.moving) jolt = 0.41 + 0.49 * unit(-drive.load);
    if (treads && voice.lastTreads && moving) {
      const old = voice.lastTreads;
      const dy = Math.abs((treads.y ?? 0) - (old.y ?? 0));
      const tilt = Math.abs((treads.roll ?? 0) - (old.roll ?? 0)) + Math.abs((treads.pitch ?? 0) - (old.pitch ?? 0));
      if (dy < 1.4) jolt = Math.max(jolt, unit((dy - 0.18) * 1.6 + tilt * 3.7) * (0.65 + hardness * 0.35));
    }
    if (jolt > 0.18) voice.nextJolt = at + 0.28;
    else jolt = 0;
  }
  voice.moving = moving;
  voice.lastTreads = treads;
  const idle = running ? 1 : occupied ? 0.52 : 0;
  return {
    power, rpm, rolling, turn, balance, jolt, hardness,
    idle: idle * Math.cos(power * Math.PI / 2),
    rev: Math.sin(power * Math.PI / 2) * (0.93 + 0.10 * pull - 0.16 * shift),
    tracks: rolling * road * (0.55 + 0.54 * hardness + 0.14 * drag) * (voice.self ? 0.58 : 0.81),
    trackRate: 0.43 + 0.91 * unit(treadSpeed / 12),
    scrape: (scrub + 0.31 * drag * rolling) * road * (0.53 + 0.46 * hardness),
    grit: grit * rolling * (wading ? 0 : voice.self ? 0.43 : 0.69),
    level: (voice.self ? 0.72 : 1) * (0.68 + 0.29 * Math.max(power, rolling) + 0.06 * Math.max(0, pull)),
  };
}

/** Brief suspension travel, then the shorter click of the running gear. The
 * panner, occlusion, mix and stop envelope belong to this same engine voice. */
export function tankSuspension(voice, primitives, { hardness, jolt, balance }) {
  if (!jolt) return;
  const out = voice.tone || voice.gain;
  const t = primitives.nowT();
  const k = primitives.rnd(0.89, 1.12);
  const g = jolt * (voice.sampled ? 1 : 1.26);
  // The shorter release of the brake has more chain chatter. Slice it
  // from the pivot recording and use either of two duller track contacts
  // for suspension travel. All three are in the same graph as the hull.
  const arrest = !voice.moving;
  const buffer = voice.layers?.[arrest ? 'pivot' : 'tracks']?.source.buffer;
  const sampled = buffer?.duration > (arrest ? 2.2 : 3.64);
  if (sampled) {
    const source = voice.ctx.createBufferSource(), gain = voice.ctx.createGain();
    source.buffer = buffer;
    source.playbackRate.value = (arrest ? 0.79 : 1.04) * k;
    const level = g * (arrest ? 2.35 : 1.12) * (0.62 + hardness * 0.53);
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(level, t + 0.012);
    gain.gain.setValueAtTime(level, t + 0.086);
    gain.gain.linearRampToValueAtTime(0, t + 0.223);
    source.connect(gain).connect(voice.shoes);
    source.onended = () => { source.disconnect(); gain.disconnect(); };
    source.start(t, arrest ? 1.91 : k < 1 ? 2.085 : 3.3);
    source.stop(t + 0.24);
  }
  primitives.tone(out, { t0: t, f0: 93 * k, f1: 44, g: (sampled ? 0.15 : 0.31) * g, att: 0.009, dec: 0.31 });
  primitives.hiss(out, { t0: t, filter: 'lowpass', f: 430 * k, q: 0.8, g: (sampled ? 1.1 : 2.3) * g, att: 0.007, dec: 0.36 });
  primitives.hiss(out, { t0: t + 0.067 * k, f: 1570 * k, q: 1.4, g: (0.45 + hardness * 0.87) * g,
    att: 0.004, dec: 0.22, pan: balance, rate: k });
}

export function tuneMotorVoice(voice, speed, trackSpeed, hz, doppler, at, tracks = null) {
  const propeller = voice.kind === 'fpv';
  const size = MOTOR_RATES[voice.kind] ?? 1;
  const motion = unit(Math.max(speed, trackSpeed) / (voice.kind === 'walker' ? 6 : 16));
  const rate = tracks ? 0.88 + 0.23 * tracks.power + 0.26 * (tracks.rpm - 0.74) + 0.06 * tracks.rolling
    : propeller ? hz / 190 : size * (1 + motion * 0.66);
  voice.osc.frequency.setTargetAtTime(hz * doppler, at, 0.1);
  voice.sub?.frequency.setTargetAtTime(24 + trackSpeed * 2.8, at, 0.12);
  voice.motor.playbackRate.setTargetAtTime(rate * doppler, at, propeller ? 0.065 : 0.14);
  const cutoff = tracks ? (1240 + tracks.rolling * (430 + 950 * tracks.hardness)) * (voice.self ? 0.74 : 1)
    : propeller ? 3700 + 2400 * motion : (700 + 1100 * motion) * size;
  voice.filter.frequency.setTargetAtTime(cutoff, at, 0.12);
}
