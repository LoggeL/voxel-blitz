// Sounds of the extra 'airship': recipes for the Kit (../mixer.js), played with ctx.sound('<name>', ...).
// The organ of the EVENSONG is built from drawbars. `sag` 0..1 is the gas (and so the wind) it has lost: it goes flat.

const semi = n => 2 ** (n / 12);
/** One organ note: foot tones of 16, 8, 4 and 2 2/3 feet with a slow start, as pipes have. */
function pipe(k, f, { at = 0, hold = 0.5, peak = 0.1, bright = 0.5, sag = 0, release = 0.3, dest }) {
  const flat = 1 - 0.09 * sag, drift = sag * 38;
  for (const [ratio, level, type] of [[0.5, 0.8, 'sine'], [1, 1, 'triangle'], [2, 0.55 * bright, 'triangle'], [3, 0.3 * bright, 'sine'], [4, 0.2 * bright, 'sine']]) {
    if (level < 0.16) continue;
    k.tone({ at: at + (ratio < 1 ? 0.03 : 0), type, f: f * ratio * flat, f1: sag > 0.3 ? f * ratio * flat * (1 - 0.03 * sag) : undefined, peak: peak * level, attack: 0.045, hold, decay: release, detune: k.rnd(-4, 4) + k.rnd(-drift, drift), dest });
  }
  // The chiff: wind before the note.
  if (bright > 0.6) k.noise({ at, type: 'bandpass', f: f * 5, q: 2, peak: peak * (0.12 + 0.3 * sag), attack: 0.01, decay: 0.09, dest });
}

/** Partials of a cast bell. */
const BELL = [[0.5, 0.55], [1, 0.8], [1.19, 0.62], [1.5, 0.35], [2, 0.5], [2.52, 0.2], [2.74, 0.24], [4.07, 0.12]];
function bell(k, f, peak, decay, at = 0, dest) {
  for (const [ratio, level] of BELL) k.tone({ at, f: f * ratio, peak: peak * level * 0.4, attack: 0.003, decay: decay * (1.2 - 0.24 * Math.log2(ratio + 1)), detune: k.rnd(-7, 7), dest });
  k.noise({ at, type: 'bandpass', f: f * 7, q: 1, peak: peak * 0.2, decay: 0.05, dest });
}

// Schedule keys from one score on either the recorded stops or the procedural drawbars.
// The gas changes the pitch of each key. The 1.9 s bar and the release times stay fixed.
const organ = score => k => {
  const keys = [];
  score(k, (f, options) => keys.push({ f, options }));
  const parts = keys.map(({ f, options: { at, hold, release, peak, bright, sag = 0, dest } }) => {
    const [name, root] = f < 82 ? ['airship-pedal', 49] : f < 222 ? ['airship-manual', 130.81] : ['airship-solo', 329.63];
    return { name, rate: f * (1 - 0.09 * sag) / root, gain: peak * (bright < 0.5 ? 3.4 : bright === 1 ? 7.3 : 4.85), dest,
      delay: at, length: hold + release, release };
  });
  if (k.sample?.(parts)) return;
  for (const { f, options } of keys) pipe(k, f, options);
};

/** Four chords in D minor and a slow tune on top: 7.6 s, joins on to the next one. */
const VERSES = [
  { bass: [-24, -16, -19, -17], chords: [[0, 3, 7], [-4, 0, 3], [-7, -4, 0], [-5, -1, 2]], tune: [12, 14, 15, 12, 10, 8, 7, 5, 7] },
  { bass: [-24, -26, -28, -17], chords: [[0, 3, 7], [-2, 3, 5], [-4, 0, 5], [-5, -1, 2]], tune: [7, 12, 15, 14, 12, 15, 17, 14, 11] },
  { bass: [-12, -14, -16, -17], chords: [[3, 7, 12], [2, 7, 10], [0, 3, 8], [-1, 2, 7]], tune: [19, 17, 15, 14, 15, 12, 14, 11, 7] },
];
export const airshipVerse = (n = 0, sag = 0) => organ((k, play) => {
  const v = VERSES[Math.abs(n) % VERSES.length], root = 146.8, bar = 1.9;
  const box = k.filter('lowpass', 2600 - 1500 * sag, 0.5);
  v.chords.forEach((chord, i) => {
    const at = i * bar;
    play(root * semi(v.bass[i]), { at, hold: bar - 0.25, peak: 0.17, bright: 0.35, sag, release: 0.35, dest: box });
    for (const note of chord) play(root * semi(note), { at: at + 0.02, hold: bar - 0.4, peak: 0.055, bright: 0.5, sag, release: 0.3, dest: box });
  });
  const steps = [0, 0.95, 1.42, 1.9, 2.85, 3.8, 4.75, 5.22, 5.7], ends = [...steps.slice(1), 7.5];
  v.tune.forEach((note, i) => play(root * semi(note), { at: steps[i], hold: Math.max(0.1, ends[i] - steps[i] - 0.2), peak: 0.075, bright: 1, sag, release: 0.2, dest: box }));
});

/** It leaves: the same tune in a cheerful major, on short pipes, with a wrong last note and then the right one. */
export const airshipPostlude = () => organ((k, play) => {
  const root = 293.7, beat = 0.21;
  [0, 4, 7, 12, 7, 4, 0, null, 2, 5, 9, 14, 9, 5, 2, null, 4, 7, 11, 16, 12, 11, 9, 7, 6].forEach((n, i) => { if (n !== null) play(root * semi(n), { at: i * beat, hold: beat * 0.35, peak: 0.12, bright: 1.3, release: 0.07 }); });
  for (let i = 0; i < 12; i++) play(root * semi(i % 2 ? -5 : -12 + [0, 2, 4][Math.floor(i / 4)]) / 2, { at: i * beat * 2, hold: 0.1, peak: 0.14, bright: 0.6, release: 0.08 });
  for (const n of [-12, 0, 4, 7, 12]) play(root * semi(n), { at: 25 * beat + 0.45, hold: 0.7, peak: 0.09, bright: 1, release: 0.5 });
});

/** Every key at once while the wind goes out of it: slides down over the whole fall and comes apart in wheezes. */
export const airshipDying = (seconds = 10) => k => {
  if (k.sample?.('airship-dying', { seconds })) return;
  const box = k.filter('lowpass', 2200, 0.7), root = 146.8;
  box.frequency.setValueAtTime(2200, k.t0);
  box.frequency.exponentialRampToValueAtTime(260, k.t0 + seconds);
  [-24, -12, 0, 3, 6, 7, 12, 15, 18].forEach((n, i) => {
    const f = root * semi(n), stop = seconds * (0.55 + 0.05 * ((i * 4) % 9)), osc = k.tone({ type: i % 3 ? 'triangle' : 'sawtooth', f, f1: f * (0.42 - 0.02 * (i % 4)), glide: stop, peak: i < 2 ? 0.16 : 0.07, attack: 0.08, hold: stop * 0.75, decay: stop * 0.25, dest: box });
    k.lfo(osc.detune, { dur: stop, rate: 1.1 + i * 0.37, depth: 28 + 9 * i });
  });
  for (let i = 0; i < 6; i++) k.noise({ at: seconds * (0.3 + i * 0.1), type: 'bandpass', f: 900 - i * 90, f1: 260, q: 1.4, peak: 0.13, attack: 0.12, decay: 0.55 });
  k.noise({ type: 'lowpass', f: 180, f1: 620, q: 0.7, peak: 0.3, attack: seconds * 0.7, decay: seconds * 0.3 });
};

/** A bell on its way down: the air in its mouth, falling in pitch until it is there. */
export const airshipFall = (seconds = 2.5) => k => {
  if (k.sample?.('airship-fall', { seconds })) return;
  const s = Math.max(0.4, seconds), a = k.tone({ type: 'sine', f: 1480, f1: 430, glide: s, peak: 0.2, attack: s * 0.55, hold: s * 0.35, decay: 0.08 });
  k.lfo(a.frequency, { dur: s, rate: 7.5, depth: 26 });
  k.tone({ type: 'triangle', f: 740, f1: 212, glide: s, peak: 0.12, attack: s * 0.7, hold: s * 0.22, decay: 0.08 });
  k.noise({ type: 'bandpass', f: 2100, f1: 520, q: 1.2, peak: 0.16, attack: s * 0.8, hold: s * 0.14, decay: 0.06 });
};

const TONES = [110, 98, 123.5, 92.5, 104, 87.3, 116.5, 82.4];
/** It lands: earth, iron, and a note nobody asked for. */
export const airshipDong = (slot = 0) => k => {
  if (k.sample?.('airship-dong', { rate: TONES[Math.abs(slot) % TONES.length] / 110 })) return;
  k.tone({ f: 74, f1: 28, peak: 0.8, attack: 0.002, decay: 0.7 });
  k.noise({ type: 'lowpass', f: 900, f1: 120, q: 0.6, peak: 0.6, decay: 0.5 });
  bell(k, TONES[Math.abs(slot) % TONES.length], 0.95, 4.6, 0.02);
  bell(k, TONES[Math.abs(slot) % TONES.length] * 2.03, 0.3, 1.8, 0.03);
};

/** The same from inside. */
export const airshipInside = () => k => {
  if (k.sample?.('airship-inside')) return;
  const wall = k.filter('lowpass', 760, 4), a = k.gain(1, wall);
  bell(k, 98, 1, 6, 0, a);
  bell(k, 99.3, 0.8, 6, 0.02, a);
  k.tone({ f: 58, f1: 40, peak: 0.6, decay: 1 });
  k.lfo(a.gain, { dur: 6, rate: 5.2, depth: 0.35 });
  // The ears afterwards.
  k.tone({ at: 0.5, f: 5200, peak: 0.035, attack: 0.6, hold: 2.4, decay: 3 });
};

/** All that hung in the rack at once. */
export const airshipPeal = (bells = 8) => k => {
  if (k.sample?.(Array.from({ length: Math.max(2, Math.min(8, bells)) }, (_, i) => ({
    name: 'airship-dong', rate: TONES[i] * (i % 2 ? 2 : 1) / 110,
    delay: i * 0.1, gain: i ? 0.31 : 0.66, length: 2.64, release: 0.58,
  })))) return;
  k.tone({ f: 96, f1: 26, peak: 0.8, attack: 0.002, decay: 1 });
  k.noise({ type: 'lowpass', f: 2400, f1: 160, q: 0.6, peak: 0.6, decay: 0.9 });
  for (let i = 0; i < Math.max(2, Math.min(8, bells)); i++) bell(k, TONES[i] * (i % 2 ? 2 : 1), 0.5, 2.6, i * k.rnd(0.07, 0.15));
};

/** Shutters of the rack: chain, ratchet, and a clack when they are up. */
export const airshipShutters = (open = true) => k => {
  if (k.sample?.('contraptions-winch', { rate: open ? 0.92 : 1.08, cutoff: open ? 5100 : 2700 })) return;
  for (let i = 0; i < 11; i++) k.noise({ at: i * 0.13, type: 'bandpass', f: (open ? 900 + i * 45 : 1400 - i * 45), q: 5, peak: 0.24, decay: 0.045 });
  k.noise({ type: 'bandpass', f: 320, q: 1.5, peak: 0.16, attack: 0.1, hold: 1.1, decay: 0.2 });
  k.tone({ at: 1.5, f: 150, f1: 70, peak: 0.45, decay: 0.2 });
  k.noise({ at: 1.5, type: 'bandpass', f: 1300, q: 2, peak: 0.3, decay: 0.07 });
};

/** The light has somebody: two bright strokes and a low one behind them. */
export const airshipMark = () => k => {
  bell(k, 1174, 0.45, 0.7, 0);
  bell(k, 1568, 0.45, 1, 0.17);
  k.tone({ at: 0.17, type: 'sawtooth', f: 73.4, peak: 0.1, attack: 0.03, hold: 0.35, decay: 0.4 });
};

export const airshipWinch = () => k => {
  if (k.sample?.('contraptions-winch', { seconds: 3, gain: 0.84 })) return;
  const motor = k.noise({ type: 'bandpass', f: 540, f1: 390, glide: 3, q: 3, peak: 0.28, attack: 0.15, hold: 2.5, decay: 0.4 });
  k.lfo(motor.filter.frequency, { dur: 3, rate: 17, depth: 130, type: 'square' });
  k.tone({ type: 'sawtooth', f: 118, f1: 94, glide: 3, peak: 0.07, attack: 0.1, hold: 2.5, decay: 0.4 });
};

export const airshipSnap = () => k => {
  if (k.sample?.([1, 1.19, 1.36, 1.47].map((rate, i) => ({
    name: 'bestiary-snap', rate, gain: 0.59, delay: i * 0.079,
  })))) return;
  for (let i = 0; i < 4; i++) {
    const at = i * k.rnd(0.05, 0.11);
    k.tone({ at, type: 'triangle', f: 620 + i * 90, f1: 130, glide: 0.5, peak: 0.24, attack: 0.002, decay: 0.6 });
    k.noise({ at, type: 'highpass', f: 2600, peak: 0.24, decay: 0.05 });
  }
};

/** Holes in a cell. */
export const airshipLeak = () => k => {
  k.noise({ type: 'highpass', f: 3000, q: 0.8, peak: 0.26, attack: 0.03, hold: 1.1, decay: 1.6 });
  k.tone({ type: 'sine', f: 1900, f1: 1500, peak: 0.05, attack: 0.1, hold: 0.9, decay: 1.2 });
};

/** A cell catches: a breath in, and then all of it. */
export const airshipIgnite = () => k => {
  if (k.sample?.('airship-ignite')) return;
  k.noise({ type: 'bandpass', f: 300, f1: 1700, glide: 0.35, q: 0.8, peak: 0.3, attack: 0.3, decay: 0.1 });
  k.noise({ at: 0.32, type: 'lowpass', f: 2600, f1: 190, q: 0.6, peak: 0.85, attack: 0.02, decay: 1.9 });
  k.tone({ at: 0.32, f: 82, f1: 24, peak: 0.8, attack: 0.01, decay: 1.5 });
};

/** Seventy metres of frame that were not meant to bend. */
export const airshipGroan = () => k => {
  if (k.sample?.('airship-groan')) return;
  for (const [at, f, f1, s] of [[0, 210, 88, 1.7], [0.35, 330, 128, 1.2], [0.9, 156, 61, 1.9]]) {
    const o = k.tone({ at, type: 'sawtooth', f, f1, glide: s, peak: 0.13, attack: 0.12, hold: s * 0.4, decay: s * 0.6, dest: k.filter('bandpass', f * 2.4, 3) });
    k.lfo(o.frequency, { at, dur: s, rate: 11, depth: f * 0.05 });
  }
  for (let i = 0; i < 5; i++) k.noise({ at: 0.2 + i * k.rnd(0.18, 0.34), type: 'bandpass', f: k.rnd(700, 2200), q: 4, peak: 0.24, decay: 0.08 });
};

/** The keel touches down and the rest follows it. */
export const airshipCrash = (seconds = 1.9) => k => {
  if (k.sample?.('airship-crash', { seconds, marker: 1.9 })) return;
  const s = Math.max(0.8, seconds);
  for (let i = 0; i < 6; i++) {
    const at = i / 5 * s;
    k.tone({ at, f: 88 - i * 6, f1: 22, peak: 0.75, attack: 0.003, decay: 1 });
    k.noise({ at, type: 'lowpass', f: 1700 - i * 170, f1: 110, q: 0.6, peak: 0.6, decay: 1.1 });
    k.noise({ at: at + 0.06, type: 'bandpass', f: k.rnd(900, 2400), q: 3, peak: 0.3, decay: 0.22 });
  }
  // The last pipes, one after the other, and one that will not stop.
  [220, 174.6, 146.8, 110].forEach((f, i) => pipe(k, f, { at: s + 0.3 + i * 0.32, hold: 0.12, peak: 0.12, sag: 0.9, release: 0.35 }));
  const last = k.tone({ at: s + 1.8, type: 'triangle', f: 415, f1: 349, glide: 2.2, peak: 0.09, attack: 0.08, hold: 1.4, decay: 0.8 });
  k.lfo(last.detune, { at: s + 1.8, dur: 2.2, rate: 6, depth: 45 });
};
