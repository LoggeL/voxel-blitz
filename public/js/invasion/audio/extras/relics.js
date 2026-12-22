// Sounds of the extra 'relics': recipes for the Kit (../mixer.js), played with ctx.sound('<name>', ...).
// Table with role, length and mood: docs/invasion-extras/relics.md.
const BELL = [[0.5, 0.5], [1, 0.8], [1.19, 0.6], [1.5, 0.35], [2, 0.5], [2.74, 0.22]];

function bell(k, f, peak, decay, at = 0) {
  for (const [ratio, level] of BELL) k.tone({ at, f: f * ratio, peak: peak * level * 0.4, attack: 0.003, decay: decay * (1.15 - 0.22 * Math.log2(ratio + 1)), detune: k.rnd(-6, 6) });
  k.noise({ at, type: 'bandpass', f: f * 6, q: 1.2, peak: peak * 0.2, decay: 0.045 });
}
/** A stopped organ pipe: chiff, then a hollow tone with its odd partials. */
function pipe(k, f, peak, hold, decay, at = 0) {
  k.noise({ at, type: 'bandpass', f: f * 5, q: 1.4, peak: peak * 0.5, decay: 0.05 });
  for (const [ratio, level] of [[1, 1], [2, 0.35], [3, 0.42], [5, 0.14]]) k.tone({ at, type: 'triangle', f: f * ratio, peak: peak * level, attack: 0.018, hold, decay, detune: k.rnd(-5, 5) });
}
const ROOT = 196;

// ---------------------------------------------------------------- finding and carrying
/** A relic comes out of a wreck: metal gives, then something hums. */
export const relicsTorn = () => k => {
  if (k.sample?.([
    { name: 'calls-crack', rate: 0.91, length: 0.52, release: 0.24, gain: 0.72 },
    { name: 'calls-ring', rate: ROOT * 2 / 131, delay: 0.3, gain: 0.54 },
  ])) return;
  k.noise({ type: 'bandpass', f: 900, f1: 260, q: 3.2, peak: 0.5, attack: 0.02, hold: 0.12, decay: 0.3 });
  k.tone({ type: 'sawtooth', f: 340, f1: 90, peak: 0.14, attack: 0.02, decay: 0.38 });
  bell(k, 392, 0.34, 1.6, 0.3);
};
export const relicsLand = () => k => {
  if (k.sample?.('contraptions-land', { rate: 1.06, cutoff: 2200 })) return;
  k.tone({ f: 120, f1: 45, peak: 0.6, decay: 0.24 });
  k.noise({ type: 'lowpass', f: 900, f1: 200, peak: 0.4, decay: 0.18 });
  bell(k, 262, 0.3, 1.1, 0.02);
};
/** Up with it, both hands: heavy metal, a strap, and the thing wakes. */
export const relicsTake = () => k => {
  if (k.sample?.([
    { name: 'bestiary-knock', gain: 0.64 }, { name: 'airship-manual', rate: ROOT / 130.81,
      delay: 0.14, gain: 0.42, length: 1, release: 0.7 },
    { name: 'calls-ring', rate: ROOT * 2 / 131, delay: 0.42, gain: 0.5 },
  ])) return;
  k.noise({ type: 'bandpass', f: 1700, q: 1.4, peak: 0.24, decay: 0.05 });
  k.tone({ f: 150, f1: 70, peak: 0.42, decay: 0.16 });
  k.noise({ at: 0.12, type: 'bandpass', f: 620, q: 2, peak: 0.26, decay: 0.09 });
  k.tone({ at: 0.14, type: 'triangle', f: ROOT / 2, f1: ROOT, glide: 0.4, peak: 0.24, attack: 0.12, hold: 0.2, decay: 0.7 });
  bell(k, ROOT * 2, 0.26, 1.3, 0.42);
};
export const relicsSpent = () => k => {
  if (k.sample?.([
    { name: 'contraptions-grind', rate: 0.87, gain: 0.53, cutoff: 2000 },
    { name: 'calls-slap', rate: 1.26, gain: 0.73, delay: 0.55 },
  ])) return;
  k.tone({ type: 'triangle', f: ROOT, f1: ROOT / 3, glide: 0.7, peak: 0.3, attack: 0.01, decay: 0.9 });
  k.noise({ at: 0.08, type: 'bandpass', f: 1200, f1: 300, q: 2.6, peak: 0.3, decay: 0.3 });
  for (let i = 0; i < 4; i++) k.noise({ at: 0.22 + i * 0.09 + k.rnd(0, 0.03), type: 'bandpass', f: k.rnd(900, 2400), q: 5, peak: 0.2, decay: 0.06 });
  k.tone({ at: 0.55, f: 95, f1: 40, peak: 0.4, decay: 0.25 });
};
export const relicsGone = () => k => { k.tone({ type: 'triangle', f: 392, f1: 98, glide: 0.8, peak: 0.16, attack: 0.02, decay: 0.8 }); k.noise({ at: 0.1, type: 'lowpass', f: 700, f1: 160, peak: 0.2, decay: 0.5 }); };
/** Something flew a very long way: three notes up, dry. */
export const relicsFar = (far = 0.5) => k => { [1, 1.5, 2 + far].forEach((ratio, i) => bell(k, ROOT * 2 * ratio, 0.3 + far * 0.1, 0.9 + far * 0.6, i * 0.085)); };

// ---------------------------------------------------------------- THE CLAPPER
export const relicsSwing = () => k => {
  if (k.sample?.('contraptions-swoosh', { rate: 1.69, gain: 0.69, length: 0.38, release: 0.093 })) return;
  k.noise({ type: 'bandpass', f: 260, f1: 1100, q: 1.3, glide: 0.13, peak: 0.55, attack: 0.09, decay: 0.2 });
  k.noise({ at: 0.03, type: 'lowpass', f: 300, peak: 0.4, attack: 0.08, decay: 0.16 });
  for (let i = 0; i < 3; i++) k.noise({ at: 0.02 + i * 0.05, type: 'bandpass', f: k.rnd(2600, 3800), q: 7, peak: 0.1, decay: 0.03 });
};
export const relicsHeave = () => k => {
  k.noise({ type: 'bandpass', f: 180, f1: 420, q: 1.4, glide: 0.28, peak: 0.4, attack: 0.2, decay: 0.12 });
  k.noise({ at: 0.3, type: 'bandpass', f: 500, f1: 1500, q: 1.1, glide: 0.1, peak: 0.6, attack: 0.08, decay: 0.08 });
  k.tone({ at: 0.02, type: 'triangle', f: 98, f1: 147, peak: 0.14, attack: 0.2, decay: 0.15 });
};
/** Into a crowd of small ones: bone breaks, bronze answers. */
export const relicsStrike = () => k => {
  if (k.sample?.('relics-strike')) return;
  const p = k.rnd(0.95, 1.06);
  k.tone({ f: 190 * p, f1: 48, peak: 0.85, attack: 0.002, decay: 0.2 });
  k.noise({ type: 'lowpass', f: 3400, f1: 500, peak: 0.7, decay: 0.11 });
  for (let i = 0; i < 5; i++) k.noise({ at: 0.015 + i * k.rnd(0.02, 0.035), type: 'bandpass', f: k.rnd(1500, 4200), q: 6, peak: 0.24, decay: 0.045 });
  bell(k, 311 * p, 0.42, 0.9, 0.005);
};
export const relicsStrikeBig = () => k => {
  if (k.sample?.('relics-strike-big')) return;
  const p = k.rnd(0.96, 1.04);
  k.tone({ f: 130 * p, f1: 36, peak: 0.95, attack: 0.002, decay: 0.34 });
  k.noise({ type: 'lowpass', f: 4200, f1: 420, peak: 0.75, decay: 0.16 });
  k.noise({ at: 0.03, type: 'bandpass', f: 2700, q: 9, peak: 0.3, decay: 0.3 });
  bell(k, 175 * p, 0.75, 2.1);
};
export const relicsToll = () => k => {
  if (k.sample?.([
    { name: 'airship-dong', gain: 0.9 },
    { name: 'calls-ring', rate: 220 / 131, delay: 0.024, gain: 0.32 },
  ])) return;
  k.tone({ f: 88, f1: 27, peak: 1, attack: 0.002, decay: 0.6 });
  k.noise({ type: 'lowpass', f: 2400, f1: 130, peak: 0.8, decay: 0.42 });
  bell(k, 110, 1, 4.2, 0.01);
  bell(k, 220, 0.3, 2.6, 0.02);
  k.noise({ at: 0.05, type: 'bandpass', f: 1500, f1: 260, q: 0.8, glide: 0.45, peak: 0.3, attack: 0.05, decay: 0.5 });
};
/** A thrown machine meets the ground. */
export const relicsClatter = (hard = 0.5, broken = 0) => k => {
  if (k.sample?.([
    { name: 'calls-slap', gain: 0.49 + hard * 0.42, rate: 1.35 - hard * 0.27 },
    ...(broken ? [{ name: 'calls-crack', delay: 0.041, gain: 0.51, rate: 1.5 }] : []),
  ])) return;
  k.tone({ f: 160 - hard * 40, f1: 48, peak: 0.35 + hard * 0.35, decay: 0.16 });
  for (let i = 0, n = 3 + Math.round(hard * 4) + (broken ? 4 : 0); i < n; i++) k.noise({ at: i * k.rnd(0.03, 0.07), type: 'bandpass', f: k.rnd(700, 3600), q: k.rnd(3, 8), peak: k.rnd(0.12, 0.34), decay: k.rnd(0.03, 0.09) });
  if (broken) k.noise({ type: 'lowpass', f: 2600, f1: 400, peak: 0.5, decay: 0.14 });
};

// ---------------------------------------------------------------- THE PIPE ORGAN
export const relicsNote = (ratio = 1, i = 0) => k => {
  if (k.sample?.([
    { name: 'relics-note', rate: ratio },
    ...(i >= 5 ? [1, 1.5].map(r => ({
      name: 'airship-manual', rate: ROOT * r / 130.81, delay: 0.04, gain: 0.47, length: 1.1, release: 0.6,
    })) : []),
  ])) return;
  pipe(k, ROOT * ratio, 0.15, 0.13, 0.3);
  if (i >= 5) { pipe(k, ROOT, 0.09, 0.5, 0.6, 0.04); pipe(k, ROOT * 1.5, 0.08, 0.5, 0.6, 0.04); }
};
export const relicsVolley = (notes = 6) => k => {
  if (k.sample?.([
    { name: 'contraptions-swoosh', rate: 1.31, gain: 0.61 + notes * 0.04 },
    ...[1, 1.25, 1.5, 1.6818, 2, 2.5].slice(0, notes).map((rate, i) => ({
      name: 'relics-note', rate, delay: i * 0.022, gain: 0.24, length: 0.41, release: 0.26,
    })),
  ])) return;
  k.tone({ f: 140, f1: 38, peak: 0.6 + notes * 0.05, attack: 0.002, decay: 0.3 });
  for (let i = 0; i < notes; i++) {
    k.noise({ at: i * 0.022, type: 'bandpass', f: 520, f1: 2700, q: 0.9, peak: 0.24, attack: 0.02, hold: 0.06, decay: 0.42 });
    k.tone({ at: i * 0.022, type: 'triangle', f: ROOT * [1, 1.25, 1.5, 1.6818, 2, 2.5][i], f1: ROOT * 3.2, glide: 0.5, peak: 0.07, attack: 0.02, decay: 0.45 });
  }
  k.noise({ type: 'lowpass', f: 1800, f1: 200, peak: 0.6, decay: 0.3 });
};
/** A rocket comes down, on its note. */
export const relicsPop = (ratio = 1) => k => {
  if (k.sample?.('relics-pop', { rate: ratio })) return;
  k.tone({ f: 170, f1: 40, peak: 0.75, attack: 0.002, decay: 0.28 });
  k.noise({ type: 'lowpass', f: 3000, f1: 260, peak: 0.6, decay: 0.24 });
  bell(k, ROOT * 2 * ratio, 0.4, 1.1, 0.008);
};
export const relicsChord = () => k => {
  if (k.sample?.('relics-chord')) return;
  k.tone({ f: 95, f1: 26, peak: 1, attack: 0.002, decay: 0.7 });
  k.noise({ type: 'lowpass', f: 2200, f1: 120, peak: 0.85, decay: 0.6 });
  for (const ratio of [0.5, 1, 1.25, 1.5, 2, 2.5]) { pipe(k, ROOT * ratio, 0.1, 0.55, 1.3, 0.02); bell(k, ROOT * ratio * 2, 0.16, 2.2, 0.03); }
};

// ---------------------------------------------------------------- THE HALO SAW
export const relicsThrow = (level = 0) => k => {
  const p = 1 + level * 0.07;
  if (k.sample?.([
    { name: 'contraptions-swoosh', rate: 1.2 * p, gain: 0.76 },
    { name: 'bestiary-snap', rate: 1.44 * p, gain: 0.54, delay: 0.04 },
  ])) return;
  k.noise({ type: 'bandpass', f: 600 * p, f1: 2200 * p, q: 1.6, glide: 0.16, peak: 0.5, attack: 0.03, decay: 0.3 });
  const ring = k.filter('bandpass', 1900 * p, 6);
  k.tone({ type: 'sawtooth', f: 430 * p, f1: 620 * p, glide: 0.25, peak: 0.3, attack: 0.03, hold: 0.1, decay: 0.5, dest: ring });
};
/** what: 0 wall, 1 armour, 2 through something. */
export const relicsPing = (what = 0, level = 0) => k => {
  if (k.sample?.('relics-ping', { rate: (what === 1 ? 740 : what === 0 ? 1180 : 940) * (1 + level * 0.06) / 940 })) return;
  const f = (what === 1 ? 740 : what === 0 ? 1180 : 940) * (1 + level * 0.06) * k.rnd(0.97, 1.03);
  k.tone({ f, peak: 0.4, attack: 0.001, decay: 0.5 }); k.tone({ f: f * 2.76, peak: 0.2, attack: 0.001, decay: 0.28 }); k.tone({ f: f * 5.4, peak: 0.1, attack: 0.001, decay: 0.12 });
  k.noise({ type: 'highpass', f: 3200, peak: 0.34, decay: what === 1 ? 0.13 : 0.05 });
  if (what === 2) { k.noise({ type: 'bandpass', f: 1500, f1: 500, q: 1.3, peak: 0.6, decay: 0.12 }); k.tone({ f: 210, f1: 60, peak: 0.5, decay: 0.12 }); }
};
/** Clean: a clap of leather, and it sings a step higher each time. */
export const relicsCatch = (level = 0) => k => {
  k.tone({ f: 230, f1: 80, peak: 0.7, attack: 0.001, decay: 0.1 });
  k.noise({ type: 'bandpass', f: 2100, q: 1.1, peak: 0.5, decay: 0.04 });
  k.tone({ at: 0.012, f: 660 * 1.122 ** level, peak: 0.24, attack: 0.002, decay: 0.7 }); k.tone({ at: 0.012, f: 990 * 1.122 ** level, peak: 0.13, attack: 0.002, decay: 0.5 });
};
export const relicsFumble = () => k => {
  if (k.sample?.([0, 0.1, 0.23].map((delay, i) => ({
    name: 'encore-clap', delay, rate: [1.32, 1.63, 1.07][i], gain: 0.8,
  })))) return;
  k.noise({ type: 'bandpass', f: 1300, q: 2.4, peak: 0.42, decay: 0.07 });
  k.noise({ at: 0.1, type: 'bandpass', f: 2300, q: 4, peak: 0.3, decay: 0.06 }); k.noise({ at: 0.23, type: 'bandpass', f: 900, q: 2.4, peak: 0.36, decay: 0.08 });
  k.tone({ f: 520, f1: 390, peak: 0.16, decay: 0.3 });
};
/** Edge in metal, about a third of a second; repeated while it lasts. */
export const relicsGrind = () => k => {
  if (k.sample?.('contraptions-grind', { rate: 1.34, length: 0.4, release: 0.07, gain: 0.71 })) return;
  const f = k.filter('bandpass', k.rnd(1700, 2300), 2.2);
  const saw = k.tone({ type: 'sawtooth', f: k.rnd(150, 175), peak: 0.7, attack: 0.02, hold: 0.24, decay: 0.12, dest: f });
  k.lfo(saw.frequency, { dur: 0.38, rate: 31, depth: 22 });
  k.noise({ type: 'highpass', f: 3000, peak: 0.26, attack: 0.02, hold: 0.22, decay: 0.12 });
};
export const relicsSpin = () => k => { k.noise({ type: 'bandpass', f: 950, q: 3, peak: 0.3, attack: 0.09, hold: 0.24, decay: 0.2 }); k.tone({ type: 'triangle', f: 310, peak: 0.12, attack: 0.08, hold: 0.24, decay: 0.2 }); };

// ---------------------------------------------------------------- THE COLLECTION
export const relicsLob = () => k => {
  if (k.sample?.('contraptions-swoosh', { rate: 1.41, length: 0.39, release: 0.08 })) return;
  k.noise({ type: 'bandpass', f: 320, f1: 900, q: 1.3, glide: 0.18, peak: 0.45, attack: 0.1, decay: 0.24 });
  for (let i = 0; i < 9; i++) k.noise({ at: 0.06 + i * 0.03, type: 'bandpass', f: 2300 + i * 130, q: 8, peak: 0.13, decay: 0.022 });
};
/** It opens and pulls: a hum that climbs for `seconds`, faster and faster, until it is let go. */
export const relicsWell = (seconds = 2.7) => k => {
  if (k.sample?.('relics-well', { seconds })) return;
  k.tone({ f: 60, f1: 34, peak: 0.6, decay: 0.4 });
  bell(k, 147, 0.4, 1.8);
  const low = k.tone({ type: 'triangle', f: 55, f1: 165, glide: seconds, peak: 0.42, attack: 0.3, hold: seconds - 0.4, decay: 0.12 });
  k.lfo(low.frequency, { dur: seconds, rate: 7, depth: 6 });
  k.tone({ type: 'sawtooth', f: 110, f1: 440, glide: seconds, peak: 0.07, attack: 0.6, hold: seconds - 0.7, decay: 0.1 });
  k.noise({ type: 'bandpass', f: 220, f1: 1500, glide: seconds, q: 1.8, peak: 0.36, attack: 0.5, hold: seconds - 0.6, decay: 0.1 });
};
export const relicsCrush = (share = 1) => k => {
  if (k.sample?.('relics-crush', { gain: 0.62 + 0.38 * share })) return;
  k.noise({ type: 'bandpass', f: 2600, f1: 500, q: 1.4, peak: 0.55, decay: 0.09 });
  k.tone({ at: 0.05, f: 120, f1: 25, peak: 0.7 + share * 0.3, attack: 0.002, decay: 0.55 });
  k.noise({ at: 0.05, type: 'lowpass', f: 2800, f1: 160, peak: 0.5 + share * 0.35, decay: 0.4 });
  bell(k, 165, 0.3 + share * 0.4, 2.2, 0.06);
  for (let i = 0; i < 6; i++) k.noise({ at: 0.18 + i * k.rnd(0.04, 0.08), type: 'bandpass', f: k.rnd(800, 3200), q: 5, peak: 0.16, decay: 0.06 });
};
