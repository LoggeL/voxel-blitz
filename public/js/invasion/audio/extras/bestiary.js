// Sounds of the extra 'bestiary': recipes for the Kit (../mixer.js), played with ctx.sound('<name>', ...).
// The TITHE is a small organ pipe and a tin full of coins, the ROSARY is iron on stone, the MIMIC is a hinge that eats.

const COIN = [2093, 2637, 3136, 3520];
/** One coin on another. */
const clink = (k, at, f, peak) => {
  k.tone({ at, type: 'triangle', f, peak, attack: 0.001, decay: 0.16 });
  k.tone({ at, f: f * 2.76, peak: peak * 0.5, attack: 0.001, decay: 0.09 });
};

/** The pipe: overblown, up and down again, with the air you hear in a cheap whistle. */
export const bestiarySqueal = (seed = 0.5) => k => {
  if (k.sample?.('bestiary-squeal', { rate: 0.9 + seed * 0.3 })) return;
  const f = 880 * (0.9 + seed * 0.3) * k.rnd(0.97, 1.04);
  const a = k.tone({ type: 'square', f: f * 0.8, f1: f * 1.9, glide: 0.09, peak: 0.13, attack: 0.012, hold: 0.09, decay: 0.09 });
  k.lfo(a.frequency, { dur: 0.3, rate: 27, depth: 45 });
  const b = k.tone({ at: 0.17, type: 'square', f: f * 2.05, f1: f * 1.05, glide: 0.22, peak: 0.13, attack: 0.01, hold: 0.1, decay: 0.16 });
  k.lfo(b.frequency, { at: 0.17, dur: 0.4, rate: 21, depth: 60 });
  k.noise({ type: 'bandpass', f: f * 2.4, q: 3, peak: 0.12, attack: 0.02, hold: 0.22, decay: 0.16 });
};
/** The pipe comes off: the last note slides away. */
export const bestiaryMute = () => k => {
  k.tone({ type: 'square', f: 1180, f1: 170, glide: 0.75, peak: 0.14, attack: 0.01, hold: 0.3, decay: 0.5 });
  k.noise({ type: 'bandpass', f: 1900, f1: 420, q: 1.4, peak: 0.2, attack: 0.02, hold: 0.25, decay: 0.55 });
  k.tone({ at: 0.62, type: 'triangle', f: 640, peak: 0.16, decay: 0.3 });
};
export const bestiaryRattle = () => k => {
  if (k.sample?.('bestiary-take', { rate: 0.73, gain: 0.64 })) return;
  for (let i = 0; i < 4; i++) clink(k, i * 0.07 + k.rnd(0, 0.03), COIN[Math.floor(k.rnd(0, 3.99))] * k.rnd(0.9, 1.1), k.rnd(0.03, 0.08));
  k.noise({ at: 0.02, type: 'bandpass', f: 760, q: 2.5, peak: 0.16, decay: 0.06 });
};
export const bestiaryCoin = (value = 10) => k => {
  clink(k, 0, COIN[value > 18 ? 0 : 1] * k.rnd(0.96, 1.05), 0.16);
  clink(k, 0.09, COIN[2] * k.rnd(0.96, 1.05), 0.08);
  clink(k, 0.15, COIN[3], 0.04);
};
export const bestiaryTake = () => k => {
  if (k.sample?.('bestiary-take')) return;
  clink(k, 0, 2349, 0.13); clink(k, 0.06, 3136, 0.15);
};
/** Two scoops into the belly, then the lid. */
export const bestiaryRob = () => k => {
  if (k.sample?.([
    { name: 'bestiary-take', rate: 0.89 }, { name: 'bestiary-take', delay: 0.22, rate: 1.09 },
    { name: 'bestiary-chomp', delay: 0.54, gain: 0.71 },
  ])) return;
  for (const at of [0, 0.22]) {
    k.noise({ at, type: 'bandpass', f: 2600, f1: 900, q: 0.9, peak: 0.24, attack: 0.02, decay: 0.2 });
    for (let i = 0; i < 6; i++) clink(k, at + 0.05 + i * 0.026, COIN[i % 4] * k.rnd(0.92, 1.08), 0.07);
  }
  k.noise({ at: 0.5, type: 'lowpass', f: 900, peak: 0.4, decay: 0.09 });
  k.tone({ at: 0.5, type: 'triangle', f: 190, f1: 120, peak: 0.34, decay: 0.2 });
  k.tone({ at: 0.66, type: 'square', f: 988, f1: 1480, glide: 0.12, peak: 0.1, attack: 0.01, hold: 0.06, decay: 0.12 });
};
/** Home: a smug cadence on the pipe. */
export const bestiaryAway = () => k => {
  [[0, 1175], [0.13, 1480], [0.26, 1760], [0.46, 2349]].forEach(([at, f], i) => {
    k.tone({ at, type: 'square', f, peak: 0.1, attack: 0.012, hold: i === 3 ? 0.3 : 0.05, decay: i === 3 ? 0.35 : 0.07 });
    k.noise({ at, type: 'bandpass', f: f * 1.5, q: 4, peak: 0.07, attack: 0.01, decay: 0.08 });
  });
};
export const bestiaryBurst = () => k => {
  if (k.sample?.('bestiary-burst')) return;
  k.noise({ type: 'lowpass', f: 3200, f1: 260, peak: 0.6, decay: 0.42 });
  k.tone({ f: 170, f1: 44, peak: 0.6, attack: 0.002, decay: 0.45 });
  k.tone({ at: 0.02, type: 'square', f: 1760, f1: 420, glide: 0.5, peak: 0.1, hold: 0.1, decay: 0.45 });
  for (let i = 0; i < 16; i++) clink(k, 0.1 + i * 0.045 + k.rnd(0, 0.04), COIN[i % 4] * k.rnd(0.85, 1.12), k.rnd(0.05, 0.13) * (1 - i / 24));
};

/** A bead goes through somebody. */
export const bestiaryBowl = () => k => {
  if (k.sample?.('bestiary-knock', { rate: 1.38, gain: 0.8 })) return;
  k.tone({ f: 128 * k.rnd(0.9, 1.1), f1: 46, peak: 0.6, attack: 0.002, decay: 0.28 });
  k.noise({ type: 'bandpass', f: 1500, f1: 480, q: 0.8, peak: 0.42, decay: 0.15 });
  for (const [at, f] of [[0.03, 612], [0.08, 795], [0.12, 540]]) k.tone({ at, type: 'triangle', f: f * k.rnd(0.94, 1.08), peak: 0.13, attack: 0.001, decay: 0.13 });
};
export const bestiaryKnock = () => k => {
  if (k.sample?.('bestiary-knock')) return;
  const f = k.rnd(0.9, 1.12);
  k.tone({ f: 96 * f, f1: 40, peak: 0.6, attack: 0.002, decay: 0.32 });
  for (const [ratio, level] of [[1, 0.2], [2.32, 0.13], [3.85, 0.07]]) k.tone({ type: 'triangle', f: 214 * f * ratio, peak: level, attack: 0.001, decay: 0.45 / ratio + 0.1 });
  k.noise({ type: 'lowpass', f: 1300, f1: 200, peak: 0.36, decay: 0.18 });
};
/** Cable under load around masonry. */
export const bestiaryCoil = () => k => {
  if (k.sample?.('contraptions-creak', { rate: 0.67, gain: 0.85 })) return;
  const out = k.filter('bandpass', 620, 2.2);
  const groan = k.tone({ dest: out, type: 'sawtooth', f: 78, f1: 132, glide: 1.3, peak: 0.6, attack: 0.2, hold: 0.7, decay: 0.6 });
  k.lfo(groan.frequency, { dur: 1.5, rate: 13, depth: 9 });
  k.noise({ type: 'bandpass', f: 1500, f1: 2500, q: 7, peak: 0.24, attack: 0.3, hold: 0.5, decay: 0.5 });
  for (let i = 0; i < 5; i++) k.noise({ at: 0.25 + i * 0.22 + k.rnd(0, 0.08), type: 'bandpass', f: k.rnd(900, 2200), q: 3, peak: 0.26, decay: 0.05 });
};
/** The cable parts: a whip, and the note it was tuned to. */
export const bestiarySnap = () => k => {
  if (k.sample?.('bestiary-snap')) return;
  k.noise({ type: 'highpass', f: 2200, peak: 0.6, attack: 0.001, decay: 0.07 });
  k.tone({ type: 'sawtooth', f: 1900, f1: 130, glide: 0.24, peak: 0.24, attack: 0.001, decay: 0.3 });
  k.tone({ type: 'triangle', f: 147, peak: 0.42, attack: 0.002, decay: 1.1 });
  k.tone({ type: 'triangle', f: 221, peak: 0.2, attack: 0.002, decay: 0.8, detune: 9 });
  k.noise({ at: 0.05, type: 'lowpass', f: 700, f1: 120, peak: 0.45, decay: 0.4 });
};

/** Asleep in the lid: in, and out. */
export const bestiaryBreath = () => k => {
  k.noise({ type: 'bandpass', f: 340, f1: 620, q: 1.8, peak: 0.24, attack: 0.55, decay: 0.35 });
  k.noise({ at: 1.05, type: 'bandpass', f: 560, f1: 240, q: 1.8, peak: 0.28, attack: 0.3, decay: 0.75 });
  k.tone({ at: 1.1, type: 'sawtooth', f: 71, f1: 58, peak: 0.05, attack: 0.25, decay: 0.6 });
};
export const bestiaryUnfold = () => k => {
  if (k.sample?.('bestiary-unfold')) return;
  // The latch, the hinge, the throat.
  k.noise({ type: 'bandpass', f: 2700, q: 2, peak: 0.4, decay: 0.03 });
  k.noise({ at: 0.05, type: 'bandpass', f: 2300, q: 2, peak: 0.34, decay: 0.03 });
  const hinge = k.tone({ at: 0.08, type: 'sawtooth', f: 290, f1: 720, glide: 0.3, peak: 0.12, attack: 0.03, hold: 0.16, decay: 0.12 });
  k.lfo(hinge.frequency, { at: 0.08, dur: 0.4, rate: 34, depth: 60 });
  const out = k.filter('lowpass', 950, 1.6);
  const growl = k.tone({ at: 0.16, dest: out, type: 'sawtooth', f: 86, f1: 62, peak: 0.5, attack: 0.06, hold: 0.3, decay: 0.4 });
  k.lfo(growl.frequency, { at: 0.16, dur: 0.85, rate: 26, depth: 17 });
};
export const bestiaryChomp = () => k => {
  if (k.sample?.('bestiary-chomp')) return;
  k.noise({ type: 'bandpass', f: 1250, q: 1.1, peak: 0.55, attack: 0.001, decay: 0.05 });
  k.tone({ f: 176, f1: 58, peak: 0.6, attack: 0.001, decay: 0.16 });
  for (let i = 0; i < 3; i++) k.noise({ at: 0.05 + i * 0.05, type: 'bandpass', f: k.rnd(1800, 3400), q: 3, peak: 0.22, decay: 0.03 });
};
/** Shot while it was being a crate. */
export const bestiaryYelp = () => k => {
  const out = k.filter('lowpass', 2600, 1.2);
  const cry = k.tone({ dest: out, type: 'sawtooth', f: 210, f1: 540, glide: 0.1, peak: 0.36, attack: 0.008, hold: 0.09, decay: 0.12 });
  k.lfo(cry.frequency, { dur: 0.3, rate: 31, depth: 40 });
  k.tone({ at: 0.2, dest: out, type: 'sawtooth', f: 470, f1: 120, glide: 0.4, peak: 0.28, attack: 0.02, hold: 0.1, decay: 0.32 });
  k.noise({ at: 0.24, type: 'bandpass', f: 1700, q: 2, peak: 0.36, decay: 0.05 });
  k.tone({ at: 0.24, f: 120, f1: 60, peak: 0.36, decay: 0.2 });
};
