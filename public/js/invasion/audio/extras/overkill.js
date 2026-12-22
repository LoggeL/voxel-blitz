/**
 * Voices of the style meter: a fairground organ that takes the war seriously. Every rank stamps a step higher on the
 * same scale and with more pipes, so the rank can be heard without looking. All short.
 */
const STEP = [0, 3, 5, 7, 10, 12];
const semis = (f, n) => f * 2 ** (n / 12);
/** One organ pipe: chiff of air, stopped fundamental, a reed on top. */
function pipe(k, f, peak, { at = 0, hold = 0.06, decay = 0.16, dest } = {}) {
  k.noise({ at, type: 'bandpass', f: f * 4, q: 1.4, peak: peak * 0.5, attack: 0.002, decay: 0.03, dest });
  k.tone({ at, type: 'square', f, peak: peak * 0.55, attack: 0.008, hold, decay, dest });
  k.tone({ at, type: 'triangle', f: f * 2, peak: peak * 0.5, attack: 0.006, hold, decay: decay * 0.8, detune: 5, dest });
}
/** The rubber stamp: a dull thud and the slap of paper. */
function stamp(k, peak, at = 0) {
  k.tone({ at, f: 150, f1: 48, peak, attack: 0.002, decay: 0.13 });
  k.noise({ at, type: 'bandpass', f: 1500, f1: 600, q: 0.8, peak: peak * 0.8, attack: 0.001, decay: 0.05 });
}

/** A trick is named: stamp and two pipes a fourth apart, higher for worthier tricks (0..5). */
export const overkillTrick = (worth = 1) => k => {
  if (k.sample?.('overkill-trick', { rate: semis(1, STEP[worth] ?? 0) })) return;
  const f = semis(523.25, STEP[worth] ?? 0);
  stamp(k, 0.42);
  pipe(k, f, 0.16, { at: 0.03, hold: 0.03, decay: 0.09 });
  pipe(k, semis(f, 5), 0.18, { at: 0.1, hold: 0.05, decay: 0.18 });
};
/** Rank up, 1..5: the stamp again and a chord that grows by a pipe per rank. */
export const overkillRank = (rank = 1) => k => {
  if (k.sample?.('overkill-rank', { take: rank })) return;
  const f = semis(196, STEP[rank] ?? 0);
  stamp(k, 0.6);
  [0, 7, 12, 16, 19].slice(0, Math.max(1, rank)).forEach((n, i) => pipe(k, semis(f, n), 0.2 - i * 0.022, { at: 0.02 + i * 0.022, hold: 0.09 + rank * 0.02, decay: 0.2 + rank * 0.03 }));
  k.noise({ at: 0.02, type: 'highpass', f: 5200, peak: 0.05 + rank * 0.012, attack: 0.002, decay: 0.1 + rank * 0.03 });
};
/** Rank lost: one pipe runs out of wind. */
export const overkillDrop = () => k => {
  k.tone({ type: 'triangle', f: 233, f1: 150, peak: 0.13, attack: 0.01, hold: 0.03, decay: 0.2 });
  k.noise({ type: 'bandpass', f: 900, f1: 350, q: 1, peak: 0.05, attack: 0.02, decay: 0.18 });
};
/** ALL STOPS OUT: the knobs are pulled one after the other, then the full organ comes in. */
export const overkillStops = () => k => {
  if (k.sample?.('overkill-stops')) return;
  for (let i = 0; i < 4; i++) k.noise({ at: i * 0.055, type: 'bandpass', f: 1300 + i * 260, q: 3, peak: 0.26, attack: 0.001, decay: 0.025 });
  const out = k.filter('lowpass', 3600, 0.7);
  [130.81, 196, 261.63, 311.13].forEach((f, i) => pipe(k, f, 0.2 - i * 0.02, { at: 0.24 + i * 0.012, hold: 0.42, decay: 0.5, dest: out }));
  k.tone({ at: 0.24, f: 65.4, peak: 0.34, attack: 0.012, hold: 0.4, decay: 0.45 });
};
/** The wind goes out of it: the same chord sinks. */
export const overkillStopsEnd = () => k => {
  for (const f of [130.81, 196, 311.13]) k.tone({ type: 'triangle', f, f1: f * 0.62, peak: 0.1, attack: 0.01, hold: 0.05, decay: 0.5 });
  k.noise({ type: 'lowpass', f: 1500, f1: 260, q: 0.6, peak: 0.1, attack: 0.03, decay: 0.5 });
};
/** The muzzle of a soldier with all stops out: one low pipe per shot, `step` walks a short bass line. */
export const overkillPipe = (step = 0) => k => {
  const f = semis(130.81, [0, 0, 3, 0, 5, 3][step % 6]);
  if (k.sample?.('overkill-pipe', { rate: f / 130.81 })) return;
  k.noise({ type: 'bandpass', f: f * 6, q: 1.1, peak: 0.1, attack: 0.002, decay: 0.03 });
  k.tone({ type: 'sawtooth', f, peak: 0.1, attack: 0.004, hold: 0.03, decay: 0.09 });
  k.tone({ type: 'square', f: f * 2, peak: 0.07, attack: 0.004, hold: 0.02, decay: 0.07 });
};
/** TUTTI: the whole line. Bass drum, full major chord, a bell on top. */
export const overkillTutti = () => k => {
  if (k.sample?.('overkill-tutti')) return;
  stamp(k, 0.75);
  stamp(k, 0.5, 0.2);
  const out = k.filter('lowpass', 4200, 0.7);
  [130.81, 196, 261.63, 329.63].forEach((f, i) => pipe(k, f, 0.19 - i * 0.018, { at: 0.2 + i * 0.02, hold: 0.6, decay: 0.7, dest: out }));
  for (const [ratio, level] of [[1, 0.09], [1.19, 0.05], [2, 0.05]]) k.tone({ at: 0.22, f: 784 * ratio, peak: level, attack: 0.003, decay: 1.1 });
};
/** The trick of the wave is posted: a small drum roll and one clean pipe. */
export const overkillWave = () => k => {
  if (k.sample?.([
    ...Array.from({ length: 5 }, (_, i) => ({ name: 'encore-clap', delay: i * 0.05, gain: 0.34 + i * 0.12 })),
    { name: 'relics-note', rate: 2, delay: 0.29, gain: 0.87 },
    { name: 'relics-note', rate: 587.33 / 196, delay: 0.31, gain: 0.68 },
  ])) return;
  for (let i = 0; i < 5; i++) k.noise({ at: i * 0.05, type: 'bandpass', f: 340, q: 1.2, peak: 0.12 + i * 0.03, attack: 0.001, decay: 0.05 });
  pipe(k, 392, 0.17, { at: 0.29, hold: 0.12, decay: 0.3 });
  pipe(k, 587.33, 0.13, { at: 0.31, hold: 0.12, decay: 0.3 });
};
