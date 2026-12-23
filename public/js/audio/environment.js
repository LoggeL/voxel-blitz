// Three shared, deterministic room responses. Voices own only cheap filters
// and sends; no shot allocates or regenerates an impulse response.
export const ENVIRONMENT_PROFILES = Object.freeze([
  Object.freeze({ name: 'outdoor', decay: 0.24, delay: 0.009, cutoff: 6100, diffuse: 0.40 }),
  Object.freeze({ name: 'room', decay: 0.86, delay: 0.012, cutoff: 5100, diffuse: 0.62 }),
  Object.freeze({ name: 'tunnel', decay: 1.9, delay: 0.031, cutoff: 3600, diffuse: 0.75 }),
]);

// Arrival (ms), amplitude and interaural offset (ms), relative to the first
// reflection. A tunnel returns a sequence of increasingly scattered echoes.
const REFLECTIONS = {
  outdoor: [[0, 0.16, 0.35], [17, 0.085, -0.5], [53, 0.055, 0.22]],
  room: [[0, 0.14, -0.48], [4.1, 0.11, 0.25], [9.5, 0.085, 0.55], [17, 0.064, -0.3], [26, 0.04, 0.2]],
  tunnel: [[0, 0.12, 0.45], [6.8, 0.105, -0.51], [29, 0.09, 0.3], [63, 0.07, -0.21], [107, 0.052, 0.1]],
};

// Open ground returns a little of an impulse from nearby surfaces and a
// quieter, longer scatter from the surroundings. Use the existing two short
// responses so a burst dies away naturally without adding a convolver per shot.
const FIELD_RETURN = [0.125, 0.145, 0];

function outdoorReturn(kind, sample) {
  if (sample.room !== 'outdoor' || !sample.wet) return 0;
  const strength = kind === 'fire' ? 1 : kind === 'explosion' ? 0.65 : kind === 'impact' ? 0.4 : 0;
  // Fade out by the same enclosure threshold that marks a roofed room.
  return strength * Math.max(0, 1 - sample.enclosure / 0.52);
}

function impulse(context, profile, seed) {
  const rate = context.sampleRate;
  const frames = Math.ceil(rate * profile.decay);
  const buffer = context.createBuffer(2, frames, rate);
  const mid = 1 - Math.exp(-2 * Math.PI * 1350 / rate);
  const bass = 1 - Math.exp(-2 * Math.PI * 115 / rate);
  const decay = Math.exp(-6.91 / frames);
  const trebleDecay = decay ** 2.4;
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel);
    let random = (seed + channel * 7919) >>> 0;
    let body = 0, low = 0, envelope = 1, highs = 1, energy = 0;
    for (let i = 0; i < frames; i++) {
      random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
      const noise = random / 2147483648 - 1;
      body += (noise - body) * mid;
      low += (body - low) * bass;
      // High frequencies die away first. Avoid a lingering sub-bass wash
      // when several low impacts or engines excite the same room.
      const fade = Math.min(1, i / (rate * profile.delay));
      data[i] = ((body - low) * envelope + (noise - body) * highs * 0.46) * fade;
      energy += (fade * envelope) ** 2;
      envelope *= decay;
      highs *= trebleDecay;
    }
    // Scale by envelope energy so a longer response or higher sample rate
    // does not change the diffuse field's gain at audible frequencies.
    const level = profile.diffuse / Math.sqrt(energy);
    for (let i = 0; i < frames; i++) data[i] *= level;
    for (const [ms, amplitude, offset] of REFLECTIONS[profile.name]) {
      const skew = channel ? offset : -offset;
      data[Math.round((ms + Math.max(0, skew)) * rate / 1000)] += amplitude * (1 - 0.25 * skew);
    }
  }
  return buffer;
}

export function buildEnvironmentGraph(context, bus) {
  const nodes = [];
  const inputs = ENVIRONMENT_PROFILES.map((profile, index) => {
    const input = context.createGain();
    // Only the reflected field diffuses across both ears. Feed it a mono
    // sum of the already occluded, distance-attenuated spatial signal.
    input.channelCount = 1;
    input.channelCountMode = 'explicit';
    const convolver = context.createConvolver();
    convolver.normalize = false;
    convolver.buffer = impulse(context, profile, 5101 + index * 31337);
    const damp = context.createBiquadFilter();
    damp.type = 'lowpass';
    damp.frequency.value = profile.cutoff;
    damp.Q.value = -3;
    input.connect(convolver).connect(damp).connect(bus);
    nodes.push(input, convolver, damp);
    return input;
  });
  return { inputs, nodes, dispose() {
    for (const node of nodes) node.disconnect();
  } };
}

/** Preserve direction through an opening without making a far sound seem near. */
export function acousticPosition(sample, source, listener) {
  const apparent = sample.apparentPosition;
  if (!apparent || !listener) return source;
  const direction = apparent.map((v, axis) => v - listener[axis]);
  const length = Math.hypot(...direction);
  if (length < 0.01) return source;
  const distance = Math.max(length, sample.pathLength || 0,
    Math.hypot(...source.map((v, axis) => v - listener[axis])));
  return listener.map((v, axis) => v + direction[axis] / length * distance);
}

/** `aim` remembers the value each parameter is heading for: a voice is sampled 12 times a second and mostly hears the same room. */
function setParam(aim, slot, param, value, now, immediate, timeConstant = 0.035) {
  if (!immediate && aim[slot] === value) return;
  aim[slot] = value;
  param.cancelScheduledValues(now);
  if (immediate) param.setValueAtTime(value, now);
  else param.setTargetAtTime(value, now, timeConstant);
}

/** In air, the local direct signal remains dry with only a room send. */
export function buildEnvironmentVoice(context, input, panner, graph, bus) {
  const filter = context.createBiquadFilter();
  filter.type = 'lowpass';
  const nyquist = context.sampleRate / 2;
  filter.frequency.value = nyquist;
  filter.Q.value = -3; // Web Audio lowpass Q is in dB. Avoid a resonant edge.
  const gain = context.createGain();
  input.connect(filter).connect(gain);
  const spatial = panner || gain;
  if (panner) gain.connect(panner);
  spatial.connect(bus);
  // This delay is only on the reflection branch. Existing sound travel time
  // belongs to the source scheduler and is never applied twice to direct sound.
  const preDelay = context.createDelay(0.1);
  spatial.connect(preDelay);
  const sends = graph.inputs.map(destination => {
    const send = context.createGain();
    send.gain.value = 0;
    preDelay.connect(send).connect(destination);
    return send;
  });
  const aim = [];
  return { filter, gain, preDelay, sends, sample: null,
    update(sample, { kind, self = false, immediate = false, underwater = false, level: share = 1 } = {}) {
      this.sample = sample;
      const now = context.currentTime;
      // HRTF already supplies direction and inverse distance gain. Only
      // soften distant transients here, using the full path via an opening.
      const distance = self ? 0 : Math.max(0, sample.pathLength - 7);
      const air = Math.max(1800, 20000 / (1 + distance * 0.024));
      const cutoff = self ? nyquist : Math.min(nyquist, sample.lowpassHz, air);
      setParam(aim, 0, filter.frequency, underwater ? Math.min(cutoff, 1150) : cutoff, now, immediate);
      setParam(aim, 1, gain.gain, (self ? 1 : sample.gain) * (underwater ? 0.76 : 1), now, immediate);
      // Room span is an average across the full enclosure. Early reflections
      // arrive from the nearest surfaces. Slew slowly to avoid pitch bends.
      setParam(aim, 2, preDelay.delayTime, sample.preDelaySeconds * 0.42, now, immediate, 0.45);
      // Interpolate fixed responses rather than changing a convolver buffer in
      // flight. This keeps moving across a doorway or destroying a roof smooth.
      const decay = sample.decaySeconds;
      const tunnel = sample.room === 'tunnel';
      const large = Math.max(tunnel ? 0.68 : 0, Math.min(1, (decay - 0.86) / (1.9 - 0.86)));
      const small = tunnel ? 0 : Math.max(0, Math.min(1, (0.86 - decay) / (0.86 - 0.24)));
      const weights = [small, 1 - small - large, large];
      const wet = sample.wet * (underwater ? 0.18 : 1);
      const field = underwater ? 0 : outdoorReturn(kind, sample);
      for (let i = 0; i < sends.length; i++) {
        const level = share * Math.hypot(wet * Math.sqrt(weights[i]), field * FIELD_RETURN[i]);
        setParam(aim, 3 + i, sends[i].gain, level, now, immediate);
      }
    },
    dispose() {
      filter.disconnect();
      gain.disconnect();
      preDelay.disconnect();
      for (const send of sends) send.disconnect();
    },
  };
}
