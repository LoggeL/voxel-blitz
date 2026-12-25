// Sounds of the extra 'flagship': recipes for the Kit (../mixer.js), played with ctx.sound('<name>', ...).
// A ship of ninety metres speaks low: brass pipes, iron, and guns that arrive in the chest before the ear.

const semi = n => 2 ** (n / 12);

/** It leaves the fleet: three calls of a horn made of organ pipes, each a step lower. */
export const flagshipHorn = () => k => {
  const box = k.filter('lowpass', 900, 0.8), root = 73.4;
  [[0, 0, 1.5], [1.75, -2, 1.5], [3.5, -5, 3]].forEach(([at, step, hold]) => {
    for (const [ratio, level, type] of [[0.5, 0.5, 'sine'], [1, 0.42, 'sawtooth'], [1.498, 0.24, 'sawtooth'], [2, 0.2, 'triangle'], [3, 0.08, 'triangle']]) {
      k.tone({ at, type, f: root * semi(step) * ratio, peak: level * 0.42, attack: 0.16, hold, decay: 0.8, detune: k.rnd(-6, 6), dest: box });
    }
    k.noise({ at, type: 'bandpass', f: 320, q: 0.8, peak: 0.1, attack: 0.1, hold, decay: 0.7, dest: box });
  });
};

/** One shot of a main gun. */
export const flagshipGun = (gun = 0) => k => {
  const f = [62, 56, 52][gun] ?? 56;
  k.tone({ f, f1: 22, peak: 0.95, attack: 0.002, decay: 1.1 });
  k.tone({ type: 'triangle', f: f * 2.6, f1: 48, peak: 0.45, attack: 0.001, decay: 0.28 });
  k.noise({ type: 'lowpass', f: 2600, f1: 140, q: 0.6, peak: 0.85, attack: 0.001, decay: 0.75 });
  k.noise({ at: 0.09, type: 'bandpass', f: 420, f1: 120, q: 0.7, peak: 0.3, attack: 0.03, decay: 1.5 });
  // The breech runs back.
  k.tone({ at: 0.55, type: 'square', f: 118, f1: 82, peak: 0.05, attack: 0.02, hold: 0.25, decay: 0.12 });
};

/** The eye gathers light: a chord that climbs until it can go no further. */
export const flagshipCharge = (seconds = 6.5) => k => {
  const s = Math.max(1, seconds), box = k.filter('lowpass', 500, 1.2);
  box.frequency.setValueAtTime(420, k.t0);
  box.frequency.exponentialRampToValueAtTime(5200, k.t0 + s);
  [0, 7, 12, 15].forEach((n, i) => {
    const osc = k.tone({ type: i < 2 ? 'sawtooth' : 'triangle', f: 55 * semi(n), f1: 55 * semi(n + 24), glide: s, peak: 0.15 - i * 0.02, attack: s * 0.6, hold: s * 0.36, decay: 0.08, dest: box });
    k.lfo(osc.detune, { dur: s, rate: 5 + i * 1.7, depth: 14 });
  });
  for (let i = 0; i < 9; i++) k.tone({ at: s * (1 - 0.86 ** i) * 1.25, type: 'square', f: 880, peak: 0.05, attack: 0.004, decay: 0.07 });
};

/** The line burns. */
export const flagshipBeam = (seconds = 4.2) => k => {
  const s = Math.max(0.5, seconds);
  k.noise({ type: 'bandpass', f: 1500, f1: 900, q: 0.9, peak: 0.5, attack: 0.03, hold: s - 0.2, decay: 0.5 });
  k.noise({ type: 'lowpass', f: 260, q: 0.7, peak: 0.6, attack: 0.03, hold: s - 0.1, decay: 0.7 });
  for (const [f, peak] of [[110, 0.24], [164.8, 0.16], [221.4, 0.12]]) { const osc = k.tone({ type: 'sawtooth', f, peak, attack: 0.02, hold: s - 0.1, decay: 0.3 }); k.lfo(osc.detune, { dur: s, rate: 27, depth: 45 }); }
};

/** The eye bursts and the current goes. */
export const flagshipBlind = () => k => {
  k.noise({ type: 'highpass', f: 2600, q: 0.7, peak: 0.5, attack: 0.001, decay: 0.5 });
  k.tone({ f: 88, f1: 28, peak: 0.8, attack: 0.002, decay: 0.9 });
  for (const [i, f] of [440, 370, 311, 233].entries()) k.tone({ at: 0.1 + i * 0.05, type: 'sawtooth', f, f1: f * 0.25, glide: 1.8, peak: 0.1, attack: 0.02, hold: 0.6, decay: 1.2 });
};

/** It goes down: iron that bends, and the horn once more while the wind leaves it. */
export const flagshipDying = (seconds = 9) => k => {
  const s = Math.max(3, seconds), box = k.filter('lowpass', 1500, 0.8);
  for (const [i, n] of [-12, 0, 6, 7, 13].entries()) { const f = 73.4 * semi(n), osc = k.tone({ type: i % 2 ? 'sawtooth' : 'triangle', f, f1: f * 0.42, glide: s, peak: 0.16, attack: 0.3, hold: s * 0.7, decay: s * 0.25, dest: box }); k.lfo(osc.detune, { dur: s, rate: 1.3 + i * 0.5, depth: 40 }); }
  for (let i = 0; i < 7; i++) { const f = 210 - i * 14; k.tone({ at: s * (0.08 + i * 0.12), type: 'sawtooth', f, f1: f * 0.6, glide: 0.9, peak: 0.12, attack: 0.15, hold: 0.4, decay: 0.5, dest: box }); }
  k.noise({ type: 'lowpass', f: 160, f1: 700, q: 0.7, peak: 0.4, attack: s * 0.75, decay: s * 0.25 });
};

/** Ninety metres of it hit the ground. */
export const flagshipCrash = () => k => {
  k.tone({ f: 52, f1: 17, peak: 1, attack: 0.002, decay: 2.4 });
  k.noise({ type: 'lowpass', f: 1900, f1: 90, q: 0.6, peak: 0.95, attack: 0.002, decay: 2.6 });
  for (let i = 0; i < 9; i++) k.noise({ at: 0.12 + i * 0.19, type: 'bandpass', f: k.rnd(180, 900), f1: 110, q: 1.1, peak: 0.34, attack: 0.004, decay: 0.6 });
  for (let i = 0; i < 6; i++) { const f = k.rnd(130, 380); k.tone({ at: 0.4 + i * 0.32, type: 'square', f, f1: f * 0.55, glide: 0.7, peak: 0.07, attack: 0.02, hold: 0.2, decay: 0.5 }); }
};
