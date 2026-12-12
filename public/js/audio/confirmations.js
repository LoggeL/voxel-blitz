// Lift fabric detail out of the vest impact and tame the top of the head
// crack. The separate kill takes have their own midrange knock.
export const CONFIRMATION_PROFILES = Object.freeze({
  'ui.hitmark.body': Object.freeze({ gain: 0.97, rate: 1.09, filter: 'lowshelf', hz: 310, db: -7.5, resonance: 1330 }),
  'ui.hitmark.head': Object.freeze({ gain: 0.78, rate: 1.025, filter: 'highshelf', hz: 3400, db: -5.5, resonance: 1346 }),
  'ui.kill.body': Object.freeze({ gain: 1.14, rate: 0.96, filter: 'peaking', hz: 1060, db: 2, resonance: 1387 }),
  'ui.kill.head': Object.freeze({ gain: 1.14, rate: 0.96, filter: 'peaking', hz: 1530, db: 2, resonance: 1484 }),
});

// Gentle peak control leaves room for the second attack without losing
// the quieter texture under a burst. Share the curve across all four takes.
const SOFT_ATTACK = Float32Array.from({ length: 1025 }, (_, i) => 0.225 * Math.tanh(5.9 * (i / 512 - 1)));

// The clock belongs to this pool, so leaving a session also resets the cadence.
const cadences = new WeakMap();

function confirmationTiming(pool, now, headshot, kill) {
  let state = cadences.get(pool);
  if (!state) {
    state = { hit: -Infinity, kill: -Infinity, hitLevel: 1, killLevel: 1 };
    cadences.set(pool, state);
  }
  const elapsed = now - (kill ? state.kill : state.hit);
  // One blast can confirm several targets in exactly the same audio frame.
  // Keep each confirmation, but don't add identical full-level waves in phase.
  const stacked = elapsed < 0.014;
  const gain = stacked ? (kill ? state.killLevel : state.hitLevel) * 0.28
    : elapsed < 0.085 ? 0.73 : elapsed < 0.14 ? 0.87 : 1;
  if (kill) {
    state.kill = now;
    state.killLevel = gain;
    // The head crack peaks 35 ms into its take, later than the vest slap.
    const spacing = headshot ? 0.064 : 0.046;
    return { gain, delay: Math.max(0, state.hit + spacing - now) };
  }
  state.hit = now;
  state.hitLevel = gain;
  return { gain, delay: 0 };
}

export function playConfirmation(pool, samples, p, headshot, kill) {
  const now = p.nowT();
  const { gain, delay } = confirmationTiming(pool, now, headshot, kill);
  const slot = `ui.${kill ? 'kill' : 'hitmark'}.${headshot ? 'head' : 'body'}`;
  const profile = CONFIRMATION_PROFILES[slot];
  const out = pool.acquire({ priority: kill ? 2 : 1 }, kill ? 0.24 : 0.13);
  const rate = profile.rate * p.rnd(0.974, 1.026);
  if (samples.getBuffer(slot)) {
    const shape = p.biquad(profile.filter, profile.hz, 0.78);
    shape.gain.value = profile.db;
    const nodes = [shape];
    let tail = shape;
    if (!kill && !headshot) {
      const presence = p.biquad('peaking', 1550, 0.9);
      presence.gain.value = 4;
      tail = tail.connect(presence);
      nodes.push(presence);
    }
    // Let a measured partial of the take ring for a few milliseconds. Its
    // frequency follows playback rate, so it remains part of the same impact.
    const ring = p.biquad('peaking', profile.resonance * rate, kill ? 24 : 16);
    ring.gain.value = kill ? 9.8 : 8;
    tail = tail.connect(ring);
    nodes.push(ring);
    if (out.context?.createWaveShaper) {
      const soft = out.context.createWaveShaper();
      soft.curve = SOFT_ATTACK;
      tail = tail.connect(soft);
      nodes.push(soft);
    }
    tail.connect(out);
    out.gain.setValueAtTime(1, now + delay + (kill ? 0.085 : 0.065));
    out.gain.linearRampToValueAtTime(0, now + delay + (kill ? 0.135 : 0.096));
    pool.addCleanup(out, () => nodes.forEach(node => node.disconnect()));
    if (samples.play(slot, shape, {
      cleanupOwner: out, gain: gain * profile.gain, rate, delay, onEnd: () => pool.release(out),
    })) return;
  }

  // With the bank unavailable, a broadband snap closes down to a short
  // friction tail. Keep the underlying resonance fixed during the decay.
  const t0 = now + delay;
  p.hiss(out, { t0, filter: 'bandpass', f: (headshot ? 3500 : 1900) * rate,
    q: 0.66, rate, att: 0.001, sweepTo: headshot ? 1230 : 560, sweepMs: 0.022,
    dec: kill ? 0.056 : 0.046, g: gain * (kill ? 0.44 : 0.39) });
  p.tone(out, { t0, type: 'triangle', f0: (headshot ? 535 : 260) * rate,
    att: 0.001, dec: kill ? 0.076 : 0.048, g: gain * (kill ? 0.17 : 0.103) });
}
