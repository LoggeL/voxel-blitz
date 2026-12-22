// Sound recipes of the extra `encore` (Kit style of ../synth.js). See docs/invasion-extras/encore.md.
import { clamp } from '../mixer.js';

/** A pipe organ chord: every note with its octave and fifth, wind in the attack. */
function organ(k, notes, { at = 0, hold = 0.6, decay = 0.7, attack = 0.06, peak = 0.12, cut = 1800 } = {}) {
  const out = k.filter('lowpass', cut, 0.9);
  for (const f of notes) {
    k.tone({ dest: out, at, type: 'sawtooth', f, peak: peak * 0.6, attack, hold, decay, detune: k.rnd(-5, 5) });
    k.tone({ dest: out, at, type: 'triangle', f: f * 2, peak: peak * 0.7, attack, hold, decay, detune: k.rnd(-4, 4) });
    k.tone({ at, f: f * 3, peak: peak * 0.16, attack, hold, decay });
  }
  k.noise({ at, type: 'bandpass', f: 1400, q: 0.8, peak: peak * 0.3, attack: 0.02, decay: 0.16 });
}

/** The doctrine cards are dealt: three slips on a tin table and the desk bell of an office. */
export const encoreCards = () => k => {
  if (k.sample?.('encore-cards')) return;
  for (let i = 0; i < 3; i++) {
    const at = i * 0.17;
    k.noise({ at, type: 'bandpass', f: k.rnd(2600, 3400), f1: 1500, q: 0.9, peak: 0.3, attack: 0.012, decay: 0.07 });
    k.tone({ at: at + 0.05, f: 210, f1: 120, peak: 0.22, attack: 0.002, decay: 0.07 });
  }
  for (const [f, peak] of [[2093, 0.13], [4210, 0.05], [5580, 0.025]]) k.tone({ at: 0.62, f, peak, attack: 0.002, decay: 1.5 });
};

/** Your vote: a rubber stamp. */
export const encoreStamp = () => k => {
  if (k.sample?.('calls-slap', { rate: 1.42, length: 0.21, release: 0.079, cutoff: 1300, gain: 0.72 })) return;
  k.noise({ type: 'bandpass', f: 900, q: 1.1, peak: 0.22, attack: 0.004, decay: 0.03 });
  k.tone({ at: 0.06, f: 150, f1: 62, peak: 0.55, attack: 0.002, decay: 0.14 });
  k.noise({ at: 0.06, type: 'lowpass', f: 1600, f1: 300, peak: 0.4, attack: 0.001, decay: 0.09 });
};

/** The last five seconds: a wooden metronome, the final stroke a little higher. */
export const encoreTick = left => k => {
  const f = left <= 1 ? 1320 : 980;
  k.tone({ type: 'triangle', f, f1: f * 0.7, peak: 0.3, attack: 0.001, decay: 0.045 });
  k.noise({ type: 'bandpass', f: f * 2.4, q: 3, peak: 0.16, attack: 0.001, decay: 0.02 });
};

/** The doctrine is in force: a form goes through the typewriter, carriage bell, file drawer shut. */
export const encoreDoctrine = () => k => {
  for (let i = 0; i < 7; i++) k.noise({ at: i * 0.055 + k.rnd(0, 0.014), type: 'bandpass', f: k.rnd(2300, 3600), q: 2.6, peak: k.rnd(0.14, 0.26), attack: 0.001, decay: 0.022 });
  k.tone({ at: 0.44, f: 2637, peak: 0.12, attack: 0.002, decay: 0.9 });
  k.noise({ at: 0.62, type: 'bandpass', f: 700, f1: 1500, glide: 0.22, q: 1, peak: 0.2, attack: 0.05, hold: 0.1, decay: 0.06 });
  k.tone({ at: 0.86, f: 128, f1: 52, peak: 0.55, attack: 0.002, decay: 0.2 });
  k.noise({ at: 0.86, type: 'lowpass', f: 1900, f1: 260, peak: 0.36, attack: 0.001, decay: 0.13 });
};

/** Wave 12 is held and the house asks for more: a proud cadence that stops one chord too early. */
export const encoreAsk = () => k => {
  // The dominant with its seventh is left hanging in the air.
  const chords = [
    [[174.6, 220, 261.6], { at: 0, hold: 0.42, decay: 0.3 }],
    [[196, 246.9, 293.7], { at: 0.62, hold: 0.42, decay: 0.3 }],
    [[261.6, 329.6, 392], { at: 1.24, hold: 1.1, decay: 0.7, peak: 0.14, cut: 2600 }],
    [[196, 293.7, 349.2], { at: 3.1, hold: 0.9, decay: 1.9, peak: 0.09, cut: 1300 }],
  ];
  if (k.sample?.(chords.flatMap(([notes, { at, hold, decay, peak = 0.12, cut = 1800 }]) =>
    notes.map(f => ({ name: 'airship-solo', rate: f / 329.63, delay: at, length: hold + decay,
      release: decay, gain: 4.7 * peak, cutoff: cut }))))) return;
  for (const [notes, options] of chords) organ(k, notes, options);
};

/** ENCORE: the bellows fill, the low pipes find the note, and it is not a friendly one. */
export const encoreGo = () => k => {
  if (k.sample?.('encore-go')) return;
  k.noise({ type: 'bandpass', f: 260, f1: 1100, glide: 1.1, q: 0.8, peak: 0.26, attack: 0.7, hold: 0.3, decay: 0.2 });
  organ(k, [65.4, 98], { at: 1.1, hold: 0.5, decay: 0.3, peak: 0.2, cut: 700 });
  organ(k, [65.4, 98, 155.6], { at: 1.75, hold: 0.35, decay: 0.2, peak: 0.18, cut: 1000 });
  organ(k, [65.4, 130.8, 155.6, 196, 311.1], { at: 2.3, hold: 1.5, decay: 1.6, peak: 0.15, cut: 1900 });
  k.tone({ at: 2.3, f: 49, f1: 32.7, peak: 0.5, attack: 0.02, hold: 0.6, decay: 1.6 });
};

/** GO HOME: two short honks of an old truck, its engine turns over and catches. */
export const encoreHome = () => k => {
  if (k.sample?.('encore-home')) return;
  const horn = k.filter('lowpass', 1500, 1.4);
  for (const at of [0, 0.3]) for (const f of [311, 392]) k.tone({ dest: horn, at, type: 'square', f, peak: 0.09, attack: 0.012, hold: at ? 0.3 : 0.1, decay: 0.06 });
  const engine = k.filter('lowpass', 420, 1);
  for (let i = 0; i < 4; i++) k.tone({ dest: engine, at: 0.95 + i * 0.2, type: 'sawtooth', f: 48, f1: 62, peak: 0.3, attack: 0.02, hold: 0.05, decay: 0.09 });
  const idle = k.tone({ dest: engine, at: 1.8, type: 'sawtooth', f: 74, f1: 44, glide: 0.8, peak: 0.36, attack: 0.05, hold: 1.4, decay: 1.2 });
  k.lfo(idle.frequency, { at: 1.8, dur: 2.6, rate: 13, depth: 4 });
};

/** Held out: the Iron Choir applauds. Several hundred steel hands, politely, and it thins out again. */
export const encoreApplause = () => k => {
  if (k.sample?.([
    ...Array.from({ length: 68 }, (_, i) => {
      const t = i ? (i + k.random()) / 68 : 0;
      return { name: 'encore-clap', delay: 3.6 * t, rate: k.rnd(0.72, 1.32),
        gain: 0.26 + 0.37 * Math.sin(Math.PI * Math.min(1, t * 1.15 + 0.06)) };
    }),
    ...[4.1, 4.5, 4.9].map(delay => ({ name: 'encore-clap', delay, gain: 0.82 })),
  ])) return;
  for (let i = 0; i < 60; i++) {
    const t = k.random(), at = 3.6 * t, swell = Math.sin(Math.PI * Math.min(1, t * 1.15 + 0.06));
    k.noise({ at, type: 'bandpass', f: k.rnd(1500, 4300), q: k.rnd(1.6, 5), peak: 0.05 + 0.15 * swell * k.rnd(0.5, 1), attack: 0.001, decay: k.rnd(0.02, 0.05) });
    if (i % 6 === 0) k.tone({ at, type: 'triangle', f: k.rnd(700, 1700), peak: 0.05 * swell, attack: 0.001, decay: k.rnd(0.05, 0.14) });
  }
  // One of them has not noticed that it is over.
  for (const at of [4.1, 4.5, 4.9]) k.noise({ at, type: 'bandpass', f: 2300, q: 3, peak: 0.15, attack: 0.001, decay: 0.045 });
};

/** GLASS CANNONS: a tower goes like a greenhouse. */
export const encoreGlass = () => k => {
  if (k.sample?.('encore-glass')) return;
  k.noise({ type: 'highpass', f: 3600, peak: 0.6, attack: 0.001, decay: 0.09 });
  k.noise({ type: 'bandpass', f: 5200, f1: 2600, q: 0.8, peak: 0.42, attack: 0.002, decay: 0.42 });
  k.tone({ f: 120, f1: 44, peak: 0.4, attack: 0.002, decay: 0.3 });
  for (let i = 0; i < 16; i++) {
    const at = 0.05 + Math.pow(k.random(), 1.5) * 1.3, f = k.rnd(2300, 6800);
    k.tone({ at, f, f1: f * 0.97, peak: k.rnd(0.03, 0.11), attack: 0.001, decay: k.rnd(0.05, 0.22) });
  }
};

/** SCORCHED EARTH: the charges under the post count down over `seconds`, faster and faster. */
export const encoreFuse = seconds => k => {
  const dur = clamp(seconds, 1, 8);
  for (let t = 0, i = 0; t < dur && i < 40; i++, t += Math.max(0.09, (dur - t) * 0.16)) {
    k.tone({ at: t, type: 'square', f: 1480, peak: 0.13, attack: 0.002, hold: 0.03, decay: 0.03 });
  }
  k.tone({ at: dur - 0.35, type: 'square', f: 1480, peak: 0.13, attack: 0.004, hold: 0.3, decay: 0.04 });
};
