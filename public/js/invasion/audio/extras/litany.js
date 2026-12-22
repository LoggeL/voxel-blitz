// Sounds of the extra 'litany': recipes for the Kit (../mixer.js), played with ctx.sound('<name>', ...).
// The Choir's own voice is a reed organ that has been left out in the rain: detuned saws through a vowel-like filter.

/** One organ voice: two reeds and a pipe an octave up, on a vowel. */
function reed(k, f, { at = 0, hold = 0.6, decay = 0.8, peak = 0.12, attack = 0.09, vowel = 720, f1 = null }) {
  const mouth = k.filter('bandpass', vowel, 1.1), chest = k.filter('lowpass', vowel * 1.6, 0.7);
  for (const [ratio, detune, level, dest] of [[1, -7, 1, mouth], [1, 6, 1, mouth], [0.5, 2, 0.8, chest], [2, 3, 0.35, mouth]]) {
    k.tone({ at, type: 'sawtooth', f: f * ratio, f1: f1 && f1 * ratio, peak: peak * level, attack, hold, decay, detune: detune + k.rnd(-3, 3), dest });
  }
}

/** Cast bell with a slow beat in the hum, `size` 1 = hand bell, 8 = a house. */
function cast(k, f, peak, decay, at = 0) {
  for (const [ratio, level, long] of [[0.5, 0.75, 1.25], [0.503, 0.5, 1.2], [1, 0.7, 1], [1.19, 0.55, 0.8], [1.5, 0.3, 0.6], [2, 0.45, 0.55], [2.52, 0.24, 0.35], [3.1, 0.16, 0.22], [4.2, 0.1, 0.14]]) {
    k.tone({ at, f: f * ratio, peak: peak * level * 0.42, attack: 0.005, decay: decay * long, detune: k.rnd(-5, 5) });
  }
  k.noise({ at, type: 'bandpass', f: f * 7, q: 0.8, peak: peak * 0.3, decay: 0.07 });
}

/** The next wave has a litany: one bell, then two reeds ask a question and a third does not answer it. */
export const litanyCall = () => k => {
  if (k.sample?.([
    { name: 'calls-ring', rate: 196 / 131, gain: 0.63 },
    { name: 'airship-manual', rate: 147 / 130.81, delay: 0.55, length: 0.92, release: 0.5, gain: 0.68 },
    { name: 'airship-manual', rate: 174.6 / 130.81, delay: 1.05, length: 0.92, release: 0.5, gain: 0.68 },
    { name: 'airship-manual', rate: 138.6 / 130.81, delay: 1.55, length: 2.1, release: 1.2, gain: 0.8 },
  ])) return;
  cast(k, 196, 0.4, 2.6);
  reed(k, 147, { at: 0.55, hold: 0.42, decay: 0.5, vowel: 640 });
  reed(k, 174.6, { at: 1.05, hold: 0.42, decay: 0.5, vowel: 760 });
  reed(k, 138.6, { at: 1.55, hold: 0.9, decay: 1.2, vowel: 520, peak: 0.15 });
  k.noise({ at: 0.5, type: 'highpass', f: 3800, q: 0.5, peak: 0.02, attack: 0.4, hold: 1.6, decay: 0.8 });
};

/** The wave starts and they sing it: a full chord that swells, with a drum under it. */
export const litanyOn = () => k => {
  k.tone({ f: 74, f1: 36, peak: 0.55, attack: 0.004, decay: 0.7 });
  for (const [i, f] of [98, 116.5, 146.8, 174.6].entries()) reed(k, f, { at: 0.05 + i * 0.07, attack: 0.3, hold: 1.1, decay: 1.4, peak: 0.12, vowel: 560 + i * 130 });
  k.tone({ at: 0.6, f: 74, f1: 36, peak: 0.42, attack: 0.004, decay: 0.7 });
};

/** Sung out: the chord comes down a step, the bellows let go, and a small coin of a bell. */
export const litanyDone = () => k => {
  for (const f of [146.8, 174.6, 220]) reed(k, f, { hold: 0.25, decay: 0.6, peak: 0.08, f1: f * 0.75, vowel: 700 });
  k.noise({ at: 0.35, type: 'bandpass', f: 900, f1: 260, q: 0.7, peak: 0.16, attack: 0.05, decay: 0.8 });
  cast(k, 784, 0.22, 1.1, 0.75);
  cast(k, 1046, 0.2, 1.2, 0.93);
};

/** The great bell starts to move: chain and yoke complain for `seconds`. */
export const litanySwing = (seconds = 3) => k => {
  const n = Math.max(2, Math.round(seconds / 0.95));
  if (k.sample?.(Array.from({ length: n }, (_, i) => ({
    name: 'contraptions-creak', delay: i * seconds / n, seconds: seconds / n,
    rate: i % 2 ? 0.65 : 1, cutoff: i % 2 ? 1700 : 930,
  })))) return;
  for (let i = 0; i < n; i++) {
    const at = i * 0.95, up = i % 2 ? 1.16 : 1;
    const groan = k.tone({ at, type: 'sawtooth', f: 88 * up, f1: 61 * up, peak: 0.16, attack: 0.22, hold: 0.2, decay: 0.45, dest: k.filter('bandpass', 420 * up, 3.2) });
    k.lfo(groan.detune, { at, dur: 0.9, rate: k.rnd(13, 19), depth: 55 });
    k.noise({ at: at + 0.1, type: 'bandpass', f: 1500 * up, f1: 900, q: 6, peak: 0.12, attack: 0.12, decay: 0.4 });
    k.noise({ at: at + 0.4, type: 'lowpass', f: 180, q: 0.5, peak: 0.24, attack: 0.25, decay: 0.45 });
  }
};

/** It strikes. A house made of bronze, felt before it is heard. */
export const litanyToll = () => k => {
  if (k.sample?.([
    { name: 'calls-toll', gain: 0.94 },
    { name: 'calls-ring', rate: 130.8 / 131, gain: 0.41, delay: 0.02 },
  ])) return;
  k.tone({ f: 52, f1: 27, peak: 0.85, attack: 0.004, decay: 2.2 });
  k.noise({ type: 'lowpass', f: 900, f1: 120, q: 0.5, peak: 0.5, decay: 0.35 });
  cast(k, 87.3, 1.05, 7.5);
  cast(k, 130.8, 0.3, 4.5, 0.02);
};

/** A flare of the Choir: thump, whistle, and the hiss it hangs on. */
export const litanyFlare = () => k => {
  k.tone({ f: 170, f1: 58, peak: 0.4, decay: 0.22 });
  k.tone({ at: 0.1, f: 900, f1: 2100, peak: 0.07, attack: 0.05, hold: 0.3, decay: 0.35 });
  k.noise({ at: 0.75, type: 'highpass', f: 2600, q: 0.6, peak: 0.42, decay: 0.12 });
  k.noise({ at: 0.8, type: 'bandpass', f: 4200, q: 0.8, peak: 0.1, attack: 0.1, hold: 1.6, decay: 1.4 });
};

/** A machine lets go of its helium for `seconds`: a wet reed that rises as it empties. */
export const litanyDeflate = (seconds = 1, size = 0.4) => k => {
  if (k.sample?.('litany-deflate', { seconds, cutoff: 4700 / Math.max(0.6, size * 1.6), gain: 0.74 + 0.18 * size })) return;
  const f = k.rnd(150, 215) / Math.max(0.6, size * 1.6), lips = k.filter('bandpass', f * 5, 1.4);
  const reedy = k.tone({ type: 'sawtooth', f, f1: f * 2.3, glide: seconds, peak: 0.34, attack: 0.02, hold: Math.max(0.05, seconds - 0.12), decay: 0.09, dest: lips });
  k.lfo(reedy.detune, { dur: seconds, rate: k.rnd(26, 34), depth: 260, type: 'square' });
  k.lfo(reedy.detune, { dur: seconds, rate: k.rnd(3, 5), depth: 320 });
  k.noise({ type: 'bandpass', f: 1900, f1: 4600, glide: seconds, q: 1.1, peak: 0.14, attack: 0.02, hold: Math.max(0.05, seconds - 0.1), decay: 0.08 });
};

export const litanyPop = (size = 0.4) => k => {
  if (k.sample?.('litany-pop', { size: size / 0.4 })) return;
  const p = 1 / Math.max(0.5, size * 1.8);
  k.noise({ type: 'bandpass', f: 1700 * p, f1: 500, q: 0.8, peak: 0.7, attack: 0.001, decay: 0.07 });
  k.tone({ f: 620 * p, f1: 150, peak: 0.45, attack: 0.001, decay: 0.09 });
  k.noise({ at: 0.03, type: 'highpass', f: 5200, peak: 0.08, decay: 0.2 });
};

/** The war cry of a machine half a man high. */
export const litanySqueak = () => k => {
  const f = k.rnd(880, 1250), n = 1 + Math.floor(k.rnd(0, 2.99)), mouth = k.filter('bandpass', f * 1.7, 1.6);
  for (let i = 0; i < n; i++) k.tone({ at: i * 0.13, type: 'sawtooth', f: f * (1 + 0.14 * i), f1: f * (1.32 + 0.14 * i), glide: 0.06, peak: 0.16, attack: 0.012, hold: 0.03, decay: 0.08, dest: mouth });
};

/** One beat of the column: forty feet and a drum. `heavy` beats carry the drum. */
export const litanyStep = (heavy = true) => k => {
  if (k.sample?.('litany-step', { take: heavy ? 1 : 2 })) return;
  for (let i = 0; i < 4; i++) k.noise({ at: k.rnd(0, 0.035), type: 'bandpass', f: k.rnd(320, 900), q: 1.2, peak: 0.16, decay: k.rnd(0.05, 0.1) });
  k.noise({ type: 'highpass', f: 3200, peak: 0.05, decay: 0.05 });
  if (!heavy) return;
  k.tone({ f: 104, f1: 47, peak: 0.62, attack: 0.003, decay: 0.36 });
  k.noise({ type: 'lowpass', f: 420, q: 0.6, peak: 0.26, decay: 0.12 });
};

/** The banner is down: the drum misses a beat, the organ runs out of wind. */
export const litanyHalt = () => k => {
  for (const f of [110, 130.8, 164.8]) reed(k, f, { attack: 0.03, hold: 0.1, decay: 1.1, f1: f * 0.45, peak: 0.14, vowel: 620 });
  k.noise({ at: 0.08, type: 'bandpass', f: 640, q: 1.4, peak: 0.3, decay: 0.14 });
  k.noise({ at: 0.3, type: 'bandpass', f: 520, q: 1.4, peak: 0.2, decay: 0.12 });
};

/** They break ranks: a horn, and everybody at once. */
export const litanyBreak = () => k => {
  if (k.sample?.('litany-break')) return;
  reed(k, 110, { attack: 0.06, hold: 0.55, decay: 0.7, f1: 146.8, peak: 0.2, vowel: 880 });
  reed(k, 165, { at: 0.12, attack: 0.06, hold: 0.45, decay: 0.7, f1: 220, peak: 0.16, vowel: 980 });
  for (let i = 0; i < 9; i++) k.noise({ at: 0.25 + i * k.rnd(0.05, 0.09), type: 'bandpass', f: k.rnd(260, 800), q: 1.1, peak: 0.16, decay: 0.08 });
};

/** Feet go: a squeal on wet stone and the clatter of whoever it was. */
export const litanySlip = (size = 1) => k => {
  if (k.sample?.('calls-slap', { size, rate: 0.84, gain: 0.88 })) return;
  const p = Math.pow(Math.max(0.3, size), -0.35);
  k.tone({ type: 'triangle', f: 760 * p, f1: 1500 * p, glide: 0.16, peak: 0.13, attack: 0.02, hold: 0.06, decay: 0.12 });
  k.noise({ type: 'bandpass', f: 1100, f1: 420, q: 1, peak: 0.2, attack: 0.04, hold: 0.25, decay: 0.5 });
  for (const at of [0.24, 0.33, 0.47]) k.noise({ at: at + k.rnd(0, 0.03), type: 'bandpass', f: k.rnd(700, 1500) * p, q: 2.4, peak: 0.26, decay: 0.07 });
  k.tone({ at: 0.24, f: 150 * p, f1: 70, peak: 0.3, decay: 0.12 });
};

/** Wicks: a dry, close crackle from a machine that is about to be a saint. */
export const litanyFuse = () => k => {
  for (let i = 0; i < 6; i++) k.noise({ at: i * k.rnd(0.05, 0.11), type: 'highpass', f: k.rnd(2600, 5200), q: 0.8, peak: k.rnd(0.08, 0.2), decay: k.rnd(0.015, 0.04) });
  k.noise({ type: 'bandpass', f: 3400, q: 0.7, peak: 0.05, attack: 0.05, hold: 0.4, decay: 0.2 });
};

/** Somebody drifts past overhead: a slow slide on a wine glass. */
export const litanyFloat = () => k => {
  const f = k.rnd(320, 440);
  const glass = k.tone({ f, f1: f * k.rnd(1.35, 1.7), peak: 0.16, attack: 0.35, hold: 0.5, decay: 0.9 });
  k.lfo(glass.detune, { dur: 1.8, rate: 5.2, depth: 24 });
  k.tone({ f: f * 2.01, f1: f * 2.9, peak: 0.05, attack: 0.4, hold: 0.4, decay: 0.8 });
  k.noise({ type: 'bandpass', f: 500, f1: 900, q: 1.2, peak: 0.06, attack: 0.5, decay: 1 });
};

/** Something twice its size clears its throat. */
export const litanyGiant = () => k => {
  if (k.sample?.('airship-groan', { rate: 1.18, length: 2, cutoff: 1300, release: 0.41 })) return;
  const chest = k.filter('lowpass', 420, 1.2);
  const voice = k.tone({ type: 'sawtooth', f: 46, f1: 33, peak: 0.5, attack: 0.18, hold: 0.7, decay: 1.1, dest: chest });
  k.lfo(voice.detune, { dur: 2, rate: 7, depth: 60 });
  reed(k, 65.4, { attack: 0.2, hold: 0.7, decay: 1.1, f1: 55, peak: 0.16, vowel: 340 });
  k.noise({ type: 'lowpass', f: 260, q: 0.6, peak: 0.3, attack: 0.2, hold: 0.5, decay: 0.8 });
};
