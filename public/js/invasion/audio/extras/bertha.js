// Sounds of the extra 'bertha': recipes for the Kit (../mixer.js), played with ctx.sound('<name>', ...).
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** She is loaded: a steam horn from the ridge, two notes, the breech falls shut under it. */
export const berthaReady = () => k => {
  if (k.sample?.('bertha-ready')) return;
  k.noise({ type: 'bandpass', f: 1300, f1: 420, q: 1.4, peak: 0.34, decay: 0.12 });
  k.tone({ type: 'triangle', f: 148, f1: 61, peak: 0.5, decay: 0.4 });
  const out = k.filter('lowpass', 1150, 0.9);
  for (const [at, f, hold] of [[0.3, 116.5, 0.62], [1.16, 87.3, 1.25]]) {
    for (const detune of [-9, 7]) k.tone({ dest: out, at, type: 'sawtooth', f: f * 0.96, f1: f, glide: 0.12, peak: 0.2, attack: 0.09, hold, decay: 0.55, detune });
    k.tone({ dest: out, at, type: 'square', f: f * 1.498, peak: 0.07, attack: 0.12, hold, decay: 0.5 });
    k.noise({ at, type: 'bandpass', f: 2100, q: 0.7, peak: 0.07, attack: 0.05, hold, decay: 0.4 });
  }
};

/** Looking through the fire control: a relay, a glass plate, the instrument light. */
export const berthaOptics = open => k => {
  k.noise({ type: 'bandpass', f: open ? 2600 : 1500, q: 3, peak: 0.3, decay: 0.03 });
  k.tone({ at: 0.02, type: 'triangle', f: open ? 210 : 320, f1: open ? 330 : 160, peak: 0.2, decay: 0.14 });
  k.noise({ at: 0.07, type: 'bandpass', f: 900, q: 5, peak: 0.16, decay: 0.09 });
  if (open) k.tone({ at: 0.08, type: 'sine', f: 640, peak: 0.03, attack: 0.1, hold: 0.2, decay: 0.4 });
};

/** The gun is laid: motors under load, teeth of the big ring, for `seconds`. */
export const berthaLay = seconds => k => {
  if (k.sample?.('bertha-lay', { seconds, marker: 3 })) return;
  const dur = clamp(seconds, 0.6, 5), out = k.filter('lowpass', 620, 1.6);
  const motor = k.tone({ dest: out, type: 'sawtooth', f: 41, f1: 58, glide: dur * 0.5, peak: 0.22, attack: 0.25, hold: dur - 0.4, decay: 0.45 });
  k.lfo(motor.frequency, { dur: dur + 0.4, rate: 6.3, depth: 3 });
  k.tone({ dest: out, type: 'square', f: 123, f1: 171, glide: dur * 0.5, peak: 0.06, attack: 0.3, hold: dur - 0.4, decay: 0.3 });
  for (let at = 0.15; at < dur; at += 0.17) k.noise({ at, type: 'bandpass', f: k.rnd(1100, 1500), q: 6, peak: 0.13, decay: 0.035 });
  k.noise({ at: dur, type: 'bandpass', f: 700, f1: 260, q: 1.2, peak: 0.36, decay: 0.16 });
  k.tone({ at: dur, type: 'triangle', f: 96, f1: 48, peak: 0.42, decay: 0.3 });
};

/** The count: a firing bell over the net, `left` seconds to go. */
export const berthaCount = left => k => {
  const last = left <= 1;
  for (const [ratio, peak, decay] of [[1, 0.2, 0.34], [2.76, 0.09, 0.18], [5.4, 0.045, 0.08]]) k.tone({ f: (last ? 990 : 742) * ratio, peak, attack: 0.002, decay: last ? decay * 1.7 : decay });
  k.noise({ type: 'bandpass', f: 3300, q: 2, peak: 0.1, decay: 0.02 });
};

/** Her thunder, heard from the trench: the crack arrives thin, the body rolls along the valley after it. */
export const berthaShot = () => k => {
  if (k.sample?.('bertha-shot')) return;
  k.noise({ type: 'bandpass', f: 1700, f1: 300, glide: 0.4, q: 0.7, peak: 0.5, attack: 0.004, decay: 0.34 });
  k.tone({ f: 74, f1: 19, glide: 2.2, peak: 0.95, attack: 0.012, hold: 0.5, decay: 3.2 });
  k.tone({ type: 'triangle', f: 47, f1: 24, glide: 2.6, peak: 0.5, attack: 0.03, hold: 0.8, decay: 2.8 });
  const roll = k.noise({ type: 'lowpass', f: 760, f1: 70, glide: 3.6, q: 0.7, peak: 0.85, attack: 0.02, hold: 0.55, decay: 4.2 });
  k.lfo(roll.filter.frequency, { dur: 4.6, rate: 3.1, depth: 95 });
  // The hills hand it back.
  for (const [at, f, peak] of [[0.62, 520, 0.4], [1.3, 380, 0.3], [2.25, 270, 0.22], [3.3, 200, 0.14]]) {
    k.noise({ at, type: 'lowpass', f, f1: 60, q: 0.8, peak, attack: 0.09, decay: 1.5 });
    k.tone({ at, f: 58, f1: 26, peak: peak * 0.6, attack: 0.06, decay: 1.1 });
  }
};

/** The shell going over: a goods train in the sky that comes, passes at `at` seconds and drops away. */
export const berthaPass = (at, seconds) => k => {
  const over = clamp(at, 0.3, 5), dur = clamp(seconds, over + 0.4, 7), away = dur - over;
  // A listener at the target can be closest just as the impact cuts off the pass.
  const crossing = Math.min(over, seconds - Math.min(0.04, seconds * 0.1));
  if (k.sample?.('bertha-pass', { marker: 2.15, seconds: crossing, tail: seconds - crossing })) return;
  const roar = k.noise({ type: 'bandpass', f: 210, f1: 620, glide: over, q: 0.8, peak: 0.7, attack: over, decay: away });
  k.lfo(roar.filter.frequency, { dur, rate: 11, depth: 55 });
  k.noise({ at: Math.max(0, over - 0.5), type: 'bandpass', f: 2300, f1: 700, glide: 1.1, q: 1.3, peak: 0.24, attack: 0.5, decay: Math.min(1.4, away) });
  const wail = k.tone({ type: 'sawtooth', f: 236, f1: 118, glide: dur, peak: 0.1, attack: over, decay: away, dest: k.filter('lowpass', 900, 2) });
  k.lfo(wail.frequency, { dur, rate: 7.4, depth: 9 });
  k.tone({ f: 62, f1: 38, glide: dur, peak: 0.4, attack: over, decay: away });
};

const stones = (k, from, to, count, loud) => {
  for (let i = 0; i < count; i++) {
    const at = from + Math.pow(k.random(), 1.3) * (to - from);
    k.tone({ at, type: 'triangle', f: k.rnd(95, 300), f1: k.rnd(40, 90), peak: k.rnd(0.08, 0.24) * loud, decay: k.rnd(0.07, 0.22) });
    if (i % 2) k.noise({ at, type: 'bandpass', f: k.rnd(500, 1700), q: 1.6, peak: k.rnd(0.05, 0.14) * loud, decay: k.rnd(0.04, 0.12) });
  }
};

/** HIGH EXPLOSIVE: a white crack, the ground dropping an octave, a fire that breathes, the echo of a whole valley. */
export const berthaImpact = () => k => {
  if (k.sample?.('bertha-impact')) return;
  k.noise({ type: 'highpass', f: 1900, peak: 0.6, attack: 0.001, decay: 0.24 });
  k.noise({ type: 'bandpass', f: 2600, f1: 240, glide: 0.5, q: 0.6, peak: 0.7, attack: 0.002, decay: 0.55 });
  k.tone({ f: 118, f1: 15, glide: 1.7, peak: 1.1, attack: 0.004, hold: 0.35, decay: 3.6 });
  k.tone({ at: 0.05, type: 'triangle', f: 58, f1: 21, glide: 2.4, peak: 0.6, attack: 0.02, hold: 0.7, decay: 3.4 });
  const body = k.noise({ type: 'lowpass', f: 2100, f1: 62, glide: 3.4, q: 0.6, peak: 1, attack: 0.006, hold: 0.7, decay: 5 });
  k.lfo(body.filter.frequency, { dur: 5, rate: 4.6, depth: 120 });
  // The air rushes back in.
  k.noise({ at: 0.55, type: 'bandpass', f: 190, f1: 820, glide: 0.9, q: 0.8, peak: 0.38, attack: 0.75, decay: 0.5 });
  for (const [at, peak] of [[1.05, 0.4], [1.9, 0.27], [3, 0.17]]) {
    k.noise({ at, type: 'lowpass', f: 480, f1: 60, q: 0.7, peak, attack: 0.08, decay: 1.7 });
    k.tone({ at, f: 66, f1: 23, peak: peak * 0.7, attack: 0.05, decay: 1.2 });
  }
  stones(k, 1, 4.4, 20, 1);
};

/** SHOVEL: she goes in without a word, then the ground lifts from below and slides back. */
export const berthaBuried = () => k => {
  if (k.sample?.('bertha-buried')) return;
  k.noise({ type: 'bandpass', f: 900, f1: 160, q: 1.1, peak: 0.6, attack: 0.002, decay: 0.16 });
  k.tone({ f: 150, f1: 52, peak: 0.55, decay: 0.24 });
  k.tone({ at: 0.24, f: 62, f1: 14, glide: 1.9, peak: 1.15, attack: 0.04, hold: 0.5, decay: 3 });
  k.noise({ at: 0.24, type: 'lowpass', f: 420, f1: 55, glide: 2.6, q: 0.8, peak: 0.95, attack: 0.05, hold: 0.8, decay: 3.2 });
  const slide = k.noise({ at: 1.1, type: 'bandpass', f: 1100, f1: 340, glide: 2.6, q: 0.7, peak: 0.34, attack: 0.5, hold: 0.7, decay: 1.8 });
  k.lfo(slide.filter.frequency, { at: 1.1, dur: 3, rate: 9, depth: 160 });
  stones(k, 1.1, 4.6, 24, 0.9);
};

/** CHOIRMASTER'S OWN: a bell the size of a house, struck once, slightly out of tune with itself. */
export const berthaBell = () => k => {
  if (k.sample?.('bertha-bell')) return;
  k.noise({ type: 'bandpass', f: 2900, f1: 700, q: 0.9, peak: 0.5, attack: 0.002, decay: 0.2 });
  k.tone({ f: 96, f1: 24, peak: 0.8, attack: 0.004, decay: 1.4 });
  const f = 65.4;
  for (const [ratio, peak, decay] of [[1, 0.42, 6.5], [2, 0.4, 5.6], [2.4, 0.34, 4.6], [3, 0.2, 3.6], [4, 0.2, 3], [5.33, 0.12, 2.1], [6.7, 0.08, 1.4], [8.1, 0.05, 0.9]]) {
    k.tone({ f: f * ratio, peak, attack: 0.004, decay });
    k.tone({ f: f * ratio * 1.007, peak: peak * 0.55, attack: 0.004, decay: decay * 0.85 });
  }
  // The answer of the machines, a fifth too low.
  const out = k.filter('bandpass', 640, 1.4);
  const choir = k.tone({ dest: out, at: 0.7, type: 'sawtooth', f: f * 1.5, f1: f * 1.42, glide: 3.4, peak: 0.3, attack: 0.9, hold: 1.2, decay: 2.4 });
  k.lfo(choir.frequency, { at: 0.7, dur: 4.5, rate: 5.1, depth: 4 });
};

/** Ears ringing, 0..1. */
export const berthaRing = strength => k => {
  const s = clamp(strength, 0.1, 1), long = 1.6 + 4 * s;
  k.tone({ f: 5150, f1: 4980, glide: long, peak: 0.045 * s, attack: 0.05, hold: 0.5 * s, decay: long });
  k.tone({ f: 3870, peak: 0.026 * s, attack: 0.12, hold: 0.3, decay: long * 0.8 });
  k.noise({ type: 'lowpass', f: 240, q: 1.2, peak: 0.2 * s, attack: 0.04, hold: 0.4, decay: long * 0.5 });
};

/** Clods and stones coming down again around the listener. */
export const berthaClods = seconds => k => {
  if (k.sample?.('bertha-clods', { seconds })) return;
  const dur = clamp(seconds, 0.6, 5);
  stones(k, 0, dur, 16, 1.2);
  k.noise({ type: 'highpass', f: 2600, peak: 0.07, attack: 0.3, hold: dur * 0.4, decay: dur * 0.6 });
};

/** She moves: rail joints under sixty wheels, the engine leaning in. */
export const berthaMove = () => k => {
  if (k.sample?.('bertha-move')) return;
  for (let at = 0; at < 2.7; at += 0.62) for (const lag of [0, 0.09, 0.23, 0.32]) {
    k.tone({ at: at + lag, type: 'triangle', f: k.rnd(150, 175), f1: 70, peak: 0.24, decay: 0.09 });
    k.noise({ at: at + lag, type: 'bandpass', f: 1250, q: 2.4, peak: 0.12, decay: 0.04 });
  }
  for (let at = 0.05; at < 2.8; at += 0.34) k.noise({ at, type: 'bandpass', f: 460, f1: 300, q: 0.9, peak: 0.24, attack: 0.03, decay: 0.2 });
  k.noise({ type: 'lowpass', f: 190, q: 0.8, peak: 0.3, attack: 0.5, hold: 1.8, decay: 0.7 });
};
