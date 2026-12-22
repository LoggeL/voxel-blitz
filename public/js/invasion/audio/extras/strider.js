// Sounds of the extra 'strider': recipes for the Kit (../mixer.js), played with ctx.sound('<name>', ...).
// The REFECTORY is a kitchen: everything on it is a pot, a door, a pipe or steam. docs/invasion-extras/strider.md lists them.

/** Struck cast iron: a few inharmonic partials over a dull thud. */
function clang(k, f, peak, decay, at = 0) {
  for (const [ratio, level] of [[1, 1], [1.61, 0.55], [2.43, 0.4], [3.87, 0.22]]) k.tone({ at, f: f * ratio, peak: peak * level * 0.4, attack: 0.002, decay: decay / Math.sqrt(ratio), detune: k.rnd(-9, 9) });
  k.noise({ at, type: 'bandpass', f: f * 5, q: 1.4, peak: peak * 0.3, decay: 0.05 });
}

/** A hoof like a cooking pot: ground, then the pot rings a little. */
export const strider_step = () => k => {
  if (k.sample?.('strider-step')) return;
  k.tone({ f: k.rnd(62, 74), f1: 24, peak: 0.85, attack: 0.004, decay: 0.55 });
  k.noise({ type: 'lowpass', f: 700, f1: 110, q: 0.6, peak: 0.55, decay: 0.42 });
  clang(k, k.rnd(150, 178), 0.3, 0.7, 0.02);
};

/** The dinner bell. Three polite strokes, much too large. */
export const strider_bell = () => k => {
  if (k.sample?.('strider-bell')) return;
  for (let i = 0; i < 3; i++) {
    const at = i * 0.34;
    for (const [ratio, level] of [[0.5, 0.5], [1, 0.9], [1.19, 0.5], [2, 0.5], [2.74, 0.22]]) k.tone({ at, f: 392 * ratio, peak: 0.34 * level, attack: 0.003, decay: 1.5 - ratio * 0.25, detune: k.rnd(-5, 5) });
    k.noise({ at, type: 'bandpass', f: 2600, q: 1.5, peak: 0.12, decay: 0.03 });
  }
};

/** Two oven doors swing: hinges groan, the fire breathes out. */
export const strider_doors = () => k => {
  if (k.sample?.('strider-doors')) return;
  k.tone({ type: 'sawtooth', f: 74, f1: 118, glide: 0.8, peak: 0.13, attack: 0.1, hold: 0.45, decay: 0.3 });
  k.tone({ at: 0.1, type: 'sawtooth', f: 311, f1: 233, glide: 0.7, peak: 0.05, attack: 0.05, hold: 0.4, decay: 0.25 });
  k.noise({ at: 0.35, type: 'lowpass', f: 300, f1: 1500, glide: 0.5, q: 0.7, peak: 0.45, attack: 0.25, hold: 0.2, decay: 1.4 });
  clang(k, 118, 0.6, 0.9, 0.86);
};

/** Shot shut: both leaves at once. */
export const strider_slam = () => k => {
  if (k.sample?.('strider-slam')) return;
  k.tone({ f: 96, f1: 30, peak: 0.7, attack: 0.002, decay: 0.5 });
  clang(k, 131, 0.9, 1.3); clang(k, 147, 0.6, 1.1, 0.07);
};

/** One side gives way: a beam snaps, eighteen metres of crockery follow. */
export const strider_kneel = () => k => {
  if (k.sample?.('strider-kneel')) return;
  k.noise({ type: 'highpass', f: 1400, peak: 0.5, attack: 0.001, decay: 0.09 });
  k.tone({ type: 'sawtooth', f: 128, f1: 41, glide: 1.2, peak: 0.3, attack: 0.05, hold: 0.9, decay: 0.5 });
  k.tone({ at: 1.35, f: 58, f1: 20, peak: 1, attack: 0.004, decay: 1.5 });
  k.noise({ at: 1.35, type: 'lowpass', f: 900, f1: 90, q: 0.6, peak: 0.8, attack: 0.004, decay: 1.4 });
  for (let i = 0; i < 9; i++) clang(k, k.rnd(420, 1150), k.rnd(0.12, 0.3), k.rnd(0.15, 0.5), 1.4 + i * k.rnd(0.05, 0.13));
};

/** Up again: pistons, and a boiler that resents it. */
export const strider_rise = () => k => {
  if (k.sample?.('strider-rise')) return;
  k.tone({ type: 'sawtooth', f: 44, f1: 96, glide: 2.6, peak: 0.24, attack: 0.3, hold: 1.8, decay: 0.7 });
  for (let i = 0; i < 4; i++) k.noise({ at: 0.2 + i * 0.62, type: 'bandpass', f: 1800, f1: 700, q: 0.8, peak: 0.28, attack: 0.03, decay: 0.42 });
};

/** The belly grate: a breath in for `seconds`, then the ashes. */
export const strider_pour = (seconds = 1.5) => k => {
  if (k.sample?.('strider-pour', { seconds, marker: 1.5 })) return;
  k.noise({ type: 'bandpass', f: 240, f1: 1300, glide: seconds, q: 1.6, peak: 0.4, attack: seconds * 0.9, decay: 0.15 });
  k.noise({ at: seconds, type: 'lowpass', f: 1500, f1: 160, q: 0.6, peak: 0.7, attack: 0.01, decay: 1.1 });
};

/** Something small goes down the hatch: a clink, a rattle, a pause. */
export const strider_clink = () => k => {
  if (k.sample?.('strider-clink')) return;
  clang(k, 1240, 0.5, 0.35); clang(k, 930, 0.36, 0.3, 0.16); clang(k, 760, 0.3, 0.4, 0.27); clang(k, 310, 0.4, 0.8, 0.42);
};

/** The relief valve gives a quarter turn. */
export const strider_valve = () => k => {
  if (k.sample?.('strider-valve')) return;
  k.tone({ type: 'sawtooth', f: k.rnd(520, 610), f1: k.rnd(690, 760), peak: 0.11, attack: 0.03, hold: 0.12, decay: 0.12 });
  k.noise({ at: 0.1, type: 'highpass', f: 3200, peak: 0.14, attack: 0.03, decay: 0.3 });
};

/** Pressure: three chimneys whistle, one after the other, until it is a chord; it climbs for `seconds`. */
export const strider_boil = (seconds = 5) => k => {
  if (k.sample?.('strider-boil', { seconds })) return;
  [[392, 0], [493.9, 0.7], [587.3, 1.4]].forEach(([f, at], i) => {
    const hold = seconds - at - 0.5;
    const osc = k.tone({ at, type: 'triangle', f, f1: f * 1.5, glide: seconds - at, peak: 0.2 + i * 0.02, attack: 0.35, hold, decay: 0.12 });
    k.lfo(osc.frequency, { dur: seconds - at, rate: 6 + i, depth: f * 0.014 });
    k.noise({ at, type: 'bandpass', f: f * 3, f1: f * 4.5, glide: seconds - at, q: 3, peak: 0.12, attack: 0.4, hold, decay: 0.12 });
  });
  k.tone({ type: 'sawtooth', f: 38, f1: 82, glide: seconds, peak: 0.26, attack: seconds * 0.7, hold: seconds * 0.25, decay: 0.2 });
  for (let t = 0.8; t < seconds; t += Math.max(0.09, 0.5 - t * 0.09)) k.noise({ at: t, type: 'bandpass', f: k.rnd(2400, 5200), q: 5, peak: 0.16, attack: 0.001, decay: 0.07 });
};

/** The kitchen comes down again, over the next few seconds. */
export const strider_crockery = () => k => {
  if (k.sample?.('strider-crockery')) return;
  for (let i = 0; i < 18; i++) clang(k, k.rnd(380, 1700), k.rnd(0.1, 0.34), k.rnd(0.12, 0.7), 0.9 + (i / 18) ** 0.8 * 2.8 + k.rnd(0, 0.12));
};
