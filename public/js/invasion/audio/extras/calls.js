/**
 * Voices of the four extra support calls: BELL DROP, FREIGHT 404, DECOY REGIMENT, HORNETS. Recipes as in ../synth.js;
 * extras/calls/index.js plays them. The list with role, length and mood is in docs/invasion-extras/calls.md.
 */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/** Partials of a very large, slightly cracked bell. */
const GREAT = [[0.5, 0.75], [1, 0.8], [1.19, 0.62], [1.51, 0.34], [2.01, 0.42], [2.52, 0.2], [3.02, 0.16], [4.1, 0.09]];

function great(k, f, peak, decay, at = 0, crack = 0) {
  for (const [ratio, level] of GREAT) {
    const d = decay * (1.2 - 0.26 * Math.log2(ratio + 1));
    k.tone({ at, f: f * ratio, peak: peak * level * 0.42, attack: 0.006, decay: d, detune: k.rnd(-4, 4) });
    // Its twin a hair beside it: the slow beating of a big bell.
    if (ratio < 2) k.tone({ at, f: f * ratio * 1.0065, peak: peak * level * 0.24, attack: 0.01, decay: d * 0.9 });
  }
  k.noise({ at, type: 'bandpass', f: f * 9, q: 1.1, peak: peak * 0.3, decay: 0.06 });
  if (crack) {
    const buzz = k.filter('bandpass', f * 7, 2.4);
    const o = k.tone({ at, dest: buzz, type: 'sawtooth', f: f * 1.03, peak: peak * 0.5 * crack, attack: 0.004, decay: decay * 0.4 });
    k.lfo(o.frequency, { at, dur: decay * 0.4, rate: 31, depth: f * 0.05 });
  }
}

// ---------------------------------------------------------------- BELL DROP
/** Forty tons on the way down: the whistle falls, and the bell already hums in the wind. */
export const callsBellFall = seconds => k => {
  if (k.sample?.('calls-bell-fall', { seconds })) return;
  const dur = clamp(seconds, 0.6, 6), attack = dur * 0.9, decay = dur * 0.1;
  const o = k.tone({ f: 1150, f1: 235, glide: dur, peak: 0.3, attack, decay });
  k.lfo(o.frequency, { dur, rate: 5, depth: 16 });
  k.tone({ type: 'triangle', f: 578, f1: 118, glide: dur, peak: 0.2, attack, decay });
  k.noise({ type: 'bandpass', f: 1500, f1: 260, glide: dur, q: 3.5, peak: 0.34, attack, decay });
  const hum = k.tone({ f: 58, peak: 0.26, attack: dur * 0.95, decay: dur * 0.05 });
  k.lfo(hum.frequency, { dur, rate: 2.2, depth: 2.5 });
};
/** The impact and the one enormous toll. */
export const callsToll = () => k => {
  if (k.sample?.('calls-toll')) return;
  k.tone({ f: 74, f1: 21, peak: 0.85, attack: 0.003, decay: 1.3 });
  k.noise({ type: 'lowpass', f: 1700, f1: 90, q: 0.6, peak: 0.75, attack: 0.002, decay: 1.1 });
  k.noise({ type: 'highpass', f: 2400, peak: 0.4, attack: 0.001, decay: 0.05 });
  great(k, 87, 1, 7.5, 0.04);
  k.noise({ at: 0.5, type: 'bandpass', f: 900, f1: 420, q: 0.9, peak: 0.1, attack: 0.2, decay: 1.8 });
};
/** The cracked bell answers a knock. `rings` 1..7: the more cracks, the harsher. */
export const callsRing = (rings = 1) => k => {
  if (k.sample?.([
    { name: 'calls-ring', gain: 0.94 },
    { name: 'calls-crack', gain: 0.84 * clamp(rings / 7, 0.1, 1), delay: 0.013 },
  ])) return;
  great(k, 131 * k.rnd(0.985, 1.015), 0.8, 3.6, 0, clamp(rings / 7, 0.1, 1));
};
/** It gives up: a last wrong note, and everything falls apart. */
export const callsBellBurst = () => k => {
  if (k.sample?.('calls-bell-burst')) return;
  great(k, 98, 0.8, 1.2, 0, 1);
  k.noise({ type: 'lowpass', f: 2600, f1: 160, q: 0.7, peak: 0.6, decay: 0.8 });
  for (let i = 0; i < 9; i++) {
    const at = 0.08 + i * k.rnd(0.06, 0.15), f = k.rnd(420, 1900);
    k.tone({ at, type: 'triangle', f, peak: k.rnd(0.08, 0.2), attack: 0.002, decay: k.rnd(0.15, 0.6) });
    k.noise({ at, type: 'bandpass', f: f * 2, q: 2, peak: k.rnd(0.08, 0.2), decay: 0.07 });
  }
};

// ---------------------------------------------------------------- FREIGHT 404
/** Rails unroll: a run of clanks, faster and faster. */
export const callsRails = () => k => {
  if (k.sample?.('calls-rails')) return;
  let at = 0;
  for (let i = 0; i < 17; i++) {
    const f = k.rnd(620, 980) * (1 + i * 0.02);
    k.tone({ at, type: 'square', f, f1: f * 0.7, peak: 0.13, attack: 0.001, decay: 0.05 });
    k.tone({ at, type: 'triangle', f: f * 2.71, peak: 0.12, attack: 0.001, decay: 0.16 });
    k.noise({ at, type: 'bandpass', f: 2300, q: 1.4, peak: 0.24, decay: 0.035 });
    k.tone({ at: at + 0.012, f: 130, f1: 60, peak: 0.24, decay: 0.09 });
    at += 0.15 * Math.pow(0.955, i);
  }
};
/** The horn: a five-note chord of steam that has made up its mind. Two long, the second longer. */
export const callsHorn = () => k => {
  if (k.sample?.('calls-horn')) return;
  const out = k.filter('lowpass', 1900, 0.9);
  for (const [at, hold] of [[0, 0.38], [0.78, 0.95]]) {
    for (const f of [185, 220, 277.2, 329.6, 415.3]) {
      k.tone({ at, dest: out, type: 'sawtooth', f: f * 0.965, f1: f, glide: 0.12, peak: 0.13, attack: 0.05, hold, decay: 0.3, detune: k.rnd(-9, 9) });
      k.tone({ at, dest: out, type: 'square', f: f * 0.5, peak: 0.035, attack: 0.06, hold, decay: 0.3 });
    }
    k.noise({ at, type: 'bandpass', f: 2600, q: 0.8, peak: 0.1, attack: 0.03, hold, decay: 0.35 });
  }
};
/** The train itself, `seconds` long: weight, pistons, wheels over the joints. */
export const callsTrain = seconds => k => {
  if (k.sample?.('calls-train', { seconds })) return;
  const dur = clamp(seconds, 1.5, 9), attack = Math.min(0.5, dur * 0.2), decay = dur * 0.35, hold = dur - attack - decay;
  k.tone({ f: 41, f1: 36, glide: dur, peak: 0.55, attack, hold, decay });
  const low = k.noise({ type: 'lowpass', f: 240, q: 0.8, peak: 0.6, attack, hold, decay });
  k.lfo(low.filter.frequency, { dur, rate: 9.5, depth: 110 });
  k.noise({ type: 'bandpass', f: 3300, q: 3.5, peak: 0.07, attack, hold, decay });
  for (let at = 0.05, i = 0; at < dur - 0.25; at += 0.145, i++) {
    const beat = i % 4 < 2 ? 1 : 0.55, fade = at > dur - decay ? 0.6 : 1;
    k.noise({ at, type: 'bandpass', f: i % 2 ? 820 : 640, q: 1.1, peak: 0.34 * beat * fade, attack: 0.004, decay: 0.08 });
    if (i % 4 < 2) k.tone({ at, type: 'triangle', f: 205, f1: 88, peak: 0.24 * fade, attack: 0.002, decay: 0.07 });
  }
};
/** Something heavy was hit by something heavier. */
export const callsSlap = heavy => k => {
  if (k.sample?.('calls-slap', { rate: heavy ? 0.78 : 1.16 })) return;
  k.tone({ f: heavy ? 96 : 170, f1: 38, peak: 0.6, attack: 0.002, decay: heavy ? 0.6 : 0.3 });
  k.noise({ type: 'bandpass', f: heavy ? 900 : 1700, f1: 320, q: 0.9, peak: 0.6, attack: 0.001, decay: heavy ? 0.4 : 0.2 });
  for (const f of heavy ? [311, 467, 742] : [622, 934]) k.tone({ type: 'triangle', f: f * k.rnd(0.94, 1.06), peak: 0.12, attack: 0.001, decay: k.rnd(0.2, 0.7) });
};
/** Brakes it does not have, then all six pieces. */
export const callsDerail = () => k => {
  if (k.sample?.('calls-derail')) return;
  const s = k.tone({ type: 'sawtooth', dest: k.filter('bandpass', 2500, 5), f: 2350, f1: 1500, glide: 1.4, peak: 0.34, attack: 0.03, hold: 0.7, decay: 0.8 });
  k.lfo(s.frequency, { dur: 1.5, rate: 23, depth: 140 });
  for (let i = 0; i < 6; i++) {
    const at = i * 0.26;
    k.tone({ at, f: 105 - i * 5, f1: 27, peak: 0.65, attack: 0.003, decay: 0.75 });
    k.noise({ at, type: 'lowpass', f: 2300, f1: 170, q: 0.7, peak: 0.55, decay: 0.55 });
    k.tone({ at: at + 0.03, type: 'triangle', f: k.rnd(300, 700), peak: 0.15, attack: 0.002, decay: 0.5 });
  }
};
/** A soldier and a train. A thump, a helmet, dignity leaving. */
export const callsBonk = () => k => {
  if (k.sample?.('calls-bonk')) return;
  k.tone({ f: 210, f1: 62, peak: 0.7, attack: 0.002, decay: 0.2 });
  k.tone({ at: 0.01, type: 'triangle', f: 988, peak: 0.34, attack: 0.001, decay: 0.55 });
  k.tone({ at: 0.01, type: 'sine', f: 2637, peak: 0.14, attack: 0.001, decay: 0.35 });
  const slide = k.tone({ at: 0.1, f: 420, f1: 1250, glide: 0.75, peak: 0.13, attack: 0.08, hold: 0.35, decay: 0.32 });
  k.lfo(slide.frequency, { at: 0.1, dur: 0.75, rate: 8, depth: 26 });
};

// ---------------------------------------------------------------- DECOY REGIMENT
/** Eleven inflatables stand to attention at once. */
export const callsPump = () => k => {
  if (k.sample?.('calls-pump')) return;
  for (let i = 0; i < 9; i++) {
    const at = 0.03 + i * k.rnd(0.045, 0.085), f = k.rnd(150, 240);
    k.noise({ at, type: 'bandpass', f: 1300, f1: 3400, q: 1.2, peak: 0.2, attack: 0.05, decay: 0.12 });
    k.tone({ at: at + 0.09, f: f * 0.7, f1: f * 2.1, glide: 0.08, peak: 0.34, attack: 0.004, decay: 0.12 });
  }
  k.noise({ at: 0.7, type: 'bandpass', f: 2800, q: 2, peak: 0.08, attack: 0.05, decay: 0.4 });
};
/** A bullet meets rubber. */
export const callsPoke = () => k => {
  const f = k.rnd(520, 860), o = k.tone({ type: 'triangle', f, f1: f * 1.7, glide: 0.09, peak: 0.26, attack: 0.004, decay: 0.13 });
  k.lfo(o.frequency, { dur: 0.13, rate: 46, depth: f * 0.1 });
  k.tone({ f: 190, f1: 120, peak: 0.24, decay: 0.07 });
};
/** Punctured: off it goes, squealing, all the way down. `big` for the tank, an octave of shame lower. */
export const callsSqueal = (big = false) => k => {
  if (k.sample?.('calls-squeal', { take: big ? 2 : 1 })) return;
  const p = (big ? 0.5 : 1) * k.rnd(0.88, 1.14), dur = 2.3;
  k.noise({ type: 'highpass', f: 1500, peak: 0.45, attack: 0.001, decay: 0.03 });
  const reed = k.filter('bandpass', 1500 * p, 1.4);
  const o = k.tone({ dest: reed, type: 'sawtooth', f: 760 * p, f1: 170 * p, glide: dur, peak: 0.42, attack: 0.02, hold: dur * 0.5, decay: dur * 0.45 });
  k.lfo(o.frequency, { dur, rate: k.rnd(5, 8), depth: 130 * p });
  k.lfo(o.frequency, { dur, rate: 37, depth: 60 * p });
  k.noise({ type: 'bandpass', f: 3000, f1: 900, glide: dur, q: 1, peak: 0.14, attack: 0.02, hold: dur * 0.5, decay: dur * 0.45 });
  // The last of it.
  for (let i = 0; i < 4; i++) k.tone({ at: dur + i * 0.09, dest: reed, type: 'sawtooth', f: 150 * p, f1: 95 * p, peak: 0.3 - i * 0.06, attack: 0.004, decay: 0.06 });
};
/** The tank swells: rubber under far too much pressure. */
export const callsFuse = seconds => k => {
  const dur = clamp(seconds, 0.4, 3);
  const o = k.tone({ type: 'sawtooth', dest: k.filter('bandpass', 900, 3), f: 120, f1: 640, glide: dur, peak: 0.4, attack: dur * 0.85, decay: dur * 0.15 });
  k.lfo(o.frequency, { dur, rate: 19, depth: 40 });
  k.noise({ type: 'bandpass', f: 700, f1: 3800, glide: dur, q: 1.4, peak: 0.2, attack: dur * 0.85, decay: dur * 0.15 });
  for (let at = 0, gap = 0.2; at < dur - 0.05; at += gap, gap = Math.max(0.04, gap * 0.84)) k.tone({ at, type: 'square', f: 1480, peak: 0.09, attack: 0.002, decay: 0.035 });
};
/** Off duty: one long sigh. */
export const callsSag = () => k => {
  k.noise({ type: 'bandpass', f: 2400, f1: 480, glide: 3, q: 1.1, peak: 0.24, attack: 0.15, hold: 1.4, decay: 1.5 });
  const o = k.tone({ type: 'triangle', f: 330, f1: 92, glide: 3, peak: 0.13, attack: 0.2, hold: 1.3, decay: 1.4 });
  k.lfo(o.frequency, { dur: 3, rate: 6, depth: 14 });
};

// ---------------------------------------------------------------- HORNETS
/** Lids off. */
export const callsHive = () => k => {
  if (k.sample?.('calls-hive')) return;
  for (const at of [0, 0.07]) { k.tone({ at, type: 'square', f: 310, f1: 120, peak: 0.18, decay: 0.1 }); k.noise({ at, type: 'bandpass', f: 1900, q: 1.8, peak: 0.36, decay: 0.07 }); }
  k.noise({ at: 0.1, type: 'highpass', f: 1700, peak: 0.2, attack: 0.04, decay: 0.6 });
  const o = k.tone({ at: 0.12, type: 'sawtooth', dest: k.filter('bandpass', 1100, 1.6), f: 90, f1: 310, glide: 0.7, peak: 0.42, attack: 0.3, decay: 0.7 });
  k.lfo(o.frequency, { at: 0.12, dur: 1, rate: 27, depth: 22 });
};
/** One second of a pack of small, angry motors; overlapped by the next. */
export const callsBuzz = () => k => {
  if (k.sample?.('calls-buzz')) return;
  const out = k.filter('bandpass', 950, 0.8);
  for (let i = 0; i < 3; i++) {
    const f = k.rnd(205, 290), o = k.tone({ dest: out, type: 'sawtooth', f, f1: f * k.rnd(0.86, 1.2), glide: 1.1, peak: 0.24, attack: 0.25, hold: 0.45, decay: 0.45 });
    k.lfo(o.frequency, { dur: 1.15, rate: k.rnd(3, 7), depth: 24 });
  }
};
export const callsSting = () => k => {
  k.tone({ type: 'square', f: k.rnd(2100, 2900), f1: 700, peak: 0.14, attack: 0.001, decay: 0.05 });
  k.noise({ type: 'bandpass', f: 4200, q: 2, peak: 0.2, attack: 0.001, decay: 0.03 });
};
/** What is left of them goes off, one after the other. */
export const callsHivePops = () => k => {
  if (k.sample?.('calls-hive-pops')) return;
  for (let i = 0; i < 8; i++) {
    const at = i * k.rnd(0.03, 0.09);
    k.noise({ at, type: 'bandpass', f: k.rnd(900, 2200), f1: 400, q: 0.9, peak: 0.36, attack: 0.001, decay: 0.1 });
    k.tone({ at, f: 240, f1: 70, peak: 0.26, attack: 0.002, decay: 0.09 });
  }
};
