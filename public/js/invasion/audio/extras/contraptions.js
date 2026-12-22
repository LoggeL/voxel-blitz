// Sounds of the extra 'contraptions': recipes for the Kit (../mixer.js), played with ctx.sound('<name>', ...).
const clang = (k, at, base, peak, decay) => {
  for (const [ratio, share] of [[1, 1], [1.71, 0.62], [2.63, 0.42], [4.17, 0.22]]) k.tone({ at, type: 'triangle', f: base * ratio * k.rnd(0.985, 1.015), peak: peak * share, attack: 0.002, decay: decay / Math.sqrt(ratio) });
};

/** A truck spring lets go: latch, a low slap, and a coil that sings itself out. */
export const contraptionsSpring = () => k => {
  if (k.sample?.('contraptions-spring')) return;
  k.noise({ type: 'bandpass', f: 2900, q: 3, peak: 0.4, decay: 0.03 });
  k.tone({ f: 128, f1: 44, peak: 0.75, attack: 0.002, decay: 0.3 });
  k.noise({ type: 'lowpass', f: 1800, f1: 240, q: 0.7, peak: 0.5, decay: 0.16 });
  for (let i = 0; i < 9; i++) k.tone({ at: 0.03 + i * 0.062, type: 'triangle', f: 330 - i * 13, f1: 250 - i * 11, peak: 0.3 * 0.78 ** i, attack: 0.004, decay: 0.07 });
  clang(k, 0.01, 520, 0.12, 0.7);
};
/** Something too heavy on the plate: it groans and stays down. */
export const contraptionsJam = () => k => {
  if (k.sample?.('contraptions-jam')) return;
  const out = k.filter('bandpass', 700, 2);
  k.tone({ dest: out, type: 'sawtooth', f: 150, f1: 62, peak: 0.6, attack: 0.03, hold: 0.25, decay: 0.4 });
  k.noise({ type: 'bandpass', f: 1900, f1: 700, q: 6, peak: 0.4, attack: 0.02, hold: 0.2, decay: 0.3 });
  clang(k, 0.02, 210, 0.2, 0.6);
};
/** One tooth of the ratchet. */
export const contraptionsRatchet = () => k => {
  k.noise({ type: 'bandpass', f: k.rnd(2200, 2700), q: 5, peak: 0.4, decay: 0.022 });
  k.tone({ type: 'triangle', f: k.rnd(300, 340), peak: 0.15, decay: 0.05 });
};

/** A stretch of the drum turning: diesel knock, chains, blades. Overlaps itself. */
export const contraptionsDrum = (pace = 1) => k => {
  if (k.sample?.('contraptions-drum', { rate: pace, length: 1.36, release: 0.16 })) return;
  const dur = 1.2, low = k.filter('lowpass', 420 * pace + 120, 0.9);
  k.tone({ dest: low, type: 'sawtooth', f: 46 * pace, peak: 0.34, attack: 0.18, hold: dur - 0.35, decay: 0.3 });
  for (let i = 0; i < 9 * pace; i++) {
    const at = i / (9 * pace) * dur;
    k.noise({ at, type: 'bandpass', f: k.rnd(420, 640), q: 2, peak: 0.24, attack: 0.006, decay: 0.07 });
    if (i % 2) k.noise({ at: at + 0.03, type: 'bandpass', f: k.rnd(3000, 5200), q: 4, peak: 0.07, decay: 0.04 });
  }
};
/** The drum has something in it. */
export const contraptionsGrind = (count = 1) => k => {
  if (k.sample?.('contraptions-grind', { length: 0.41 + 0.09 * Math.min(4, count), release: 0.065, gain: 0.72 + 0.07 * Math.min(count, 4) })) return;
  const dur = 0.32 + 0.09 * Math.min(4, count);
  for (let at = 0; at < dur; at += k.rnd(0.022, 0.05)) k.noise({ at, type: 'bandpass', f: k.rnd(700, 3400), q: k.rnd(2, 6), peak: k.rnd(0.18, 0.5), decay: k.rnd(0.03, 0.08) });
  const out = k.filter('bandpass', 1300, 1.4);
  k.tone({ dest: out, type: 'sawtooth', f: 190, f1: 88, peak: 0.42, attack: 0.01, hold: dur * 0.6, decay: 0.2 });
  k.tone({ f: 82, f1: 40, peak: 0.45, attack: 0.004, decay: 0.3 });
  clang(k, dur * 0.7, k.rnd(560, 760), 0.1, 0.35);
};
/** Too much: the drum stops dead, the engine stalls against it. */
export const contraptionsChoke = () => k => {
  if (k.sample?.('contraptions-choke')) return;
  k.tone({ f: 96, f1: 28, peak: 0.8, attack: 0.002, decay: 0.55 });
  k.noise({ type: 'lowpass', f: 2600, f1: 200, q: 0.7, peak: 0.6, decay: 0.3 });
  clang(k, 0, 172, 0.3, 1.1);
  const out = k.filter('lowpass', 900, 1.2);
  for (let i = 0; i < 7; i++) k.tone({ at: 0.2 + i * (0.1 + i * 0.02), dest: out, type: 'sawtooth', f: 74 - i * 5, f1: 40, peak: 0.34 * 0.86 ** i, attack: 0.01, decay: 0.1 });
  k.noise({ at: 0.3, type: 'highpass', f: 3600, q: 0.6, peak: 0.12, attack: 0.2, hold: 0.4, decay: 0.9 });
};
/** The engine catches again. */
export const contraptionsClear = () => k => {
  if (k.sample?.('contraptions-clear')) return;
  const out = k.filter('lowpass', 1100, 1);
  for (let i = 0; i < 12; i++) k.tone({ at: i * (0.13 - i * 0.006), dest: out, type: 'sawtooth', f: 48 + i * 3.6, f1: 40 + i * 2, peak: 0.2 + 0.02 * i, attack: 0.008, decay: 0.09 });
  k.noise({ at: 0.1, type: 'bandpass', f: 700, f1: 1500, glide: 1, q: 1.4, peak: 0.2, attack: 0.3, hold: 0.4, decay: 0.5 });
};

/** Winch and wire rope under load, for `seconds`. */
export const contraptionsWinch = (seconds = 1.5) => k => {
  if (k.sample?.('contraptions-winch', { seconds })) return;
  const dur = Math.max(0.4, Math.min(3, seconds)), out = k.filter('bandpass', 900, 1.1);
  k.tone({ dest: out, type: 'sawtooth', f: 96, f1: 118, glide: dur, peak: 0.36, attack: 0.08, hold: dur - 0.2, decay: 0.15 });
  for (let at = 0.05; at < dur; at += 0.115) k.noise({ at, type: 'bandpass', f: k.rnd(1500, 1900), q: 5, peak: 0.16, decay: 0.026 });
  k.tone({ at: dur * 0.4, type: 'triangle', f: k.rnd(640, 760), f1: k.rnd(480, 560), peak: 0.05, attack: 0.1, hold: 0.1, decay: 0.3 });
};
/** Several tons go by; force 0..1. */
export const contraptionsSwoosh = (force = 1) => k => {
  if (k.sample?.('contraptions-swoosh', { gain: 0.66 + force * 0.34, cutoff: 2100 + 5000 * force })) return;
  k.noise({ type: 'bandpass', f: 160, f1: 520 + 380 * force, glide: 0.3, q: 1.2, peak: 0.7, attack: 0.3, decay: 0.42 });
  k.noise({ type: 'lowpass', f: 210, q: 0.8, peak: 0.55, attack: 0.28, decay: 0.5 });
  for (let i = 0; i < 4; i++) k.noise({ at: 0.12 + i * 0.12, type: 'bandpass', f: k.rnd(2100, 3000), q: 6, peak: 0.06, decay: 0.05 });
};
/** The ball meets a machine: 0 small, 1 big. */
export const contraptionsBallHit = (big = 0) => k => {
  if (k.sample?.('contraptions-ball-hit', { rate: big ? 0.76 : 1.39, gain: big ? 1 : 0.78 })) return;
  k.tone({ f: big ? 74 : 118, f1: big ? 24 : 40, peak: 0.9, attack: 0.002, decay: big ? 0.8 : 0.36 });
  k.noise({ type: 'lowpass', f: 3200, f1: 220, q: 0.6, peak: 0.65, decay: big ? 0.38 : 0.2 });
  clang(k, 0, big ? 138 : 330, big ? 0.36 : 0.2, big ? 1.9 : 0.6);
  for (let i = 0; i < (big ? 7 : 3); i++) k.noise({ at: k.rnd(0.06, 0.5), type: 'bandpass', f: k.rnd(1400, 4200), q: 5, peak: k.rnd(0.08, 0.22), decay: 0.05 });
};
/** Timber and steel take up a load. */
export const contraptionsCreak = () => k => {
  if (k.sample?.('contraptions-creak')) return;
  const out = k.filter('bandpass', 820, 5);
  k.tone({ dest: out, type: 'sawtooth', f: 58, f1: 96, glide: 0.9, peak: 0.9, attack: 0.15, hold: 0.55, decay: 0.3 });
  for (let i = 0; i < 6; i++) k.noise({ at: i * k.rnd(0.1, 0.17), type: 'bandpass', f: k.rnd(500, 900), q: 8, peak: 0.24, decay: 0.05 });
};
/** The long arm comes over: release, air, the thump against its stop. */
export const contraptionsTreb = () => k => {
  if (k.sample?.('contraptions-treb')) return;
  k.noise({ type: 'bandpass', f: 2100, q: 3, peak: 0.42, decay: 0.04 });
  k.noise({ at: 0.03, type: 'bandpass', f: 170, f1: 760, glide: 0.36, q: 1, peak: 0.7, attack: 0.26, decay: 0.2 });
  k.tone({ at: 0.44, f: 88, f1: 30, peak: 0.85, attack: 0.002, decay: 0.55 });
  k.noise({ at: 0.44, type: 'lowpass', f: 1500, f1: 180, q: 0.7, peak: 0.5, decay: 0.3 });
  clang(k, 0.45, 240, 0.16, 0.9);
  for (let i = 0; i < 4; i++) k.noise({ at: 0.72 + i * 0.27, type: 'bandpass', f: 620, q: 7, peak: 0.16 * 0.7 ** i, attack: 0.03, decay: 0.12 });
};
/** Scrap dragged over the ground on a wire. */
export const contraptionsPick = () => k => {
  if (k.sample?.([
    { name: 'contraptions-grind', rate: 0.73, gain: 0.64 },
    { name: 'calls-crack', rate: 1.21, gain: 0.52, delay: 0.66, cutoff: 3100 },
  ])) return;
  for (let at = 0; at < 1.05; at += k.rnd(0.05, 0.12)) k.noise({ at, type: 'bandpass', f: k.rnd(900, 2600), q: 4, peak: k.rnd(0.1, 0.26), decay: k.rnd(0.03, 0.08) });
  clang(k, 1.3, 430, 0.2, 0.3);
};
/** It lands: 0 masonry, 1 a bundle of scrap, 2 something that once walked. */
export const contraptionsLand = (load = 0) => k => {
  if (k.sample?.([
    { name: 'contraptions-land', rate: load === 2 ? 0.76 : 1, gain: load ? 0.68 : 1 },
    ...(load ? [{ name: 'contraptions-ball-hit', rate: load === 2 ? 0.74 : 1.22, gain: 0.6, delay: 0.017 }] : []),
  ])) return;
  k.tone({ f: load === 2 ? 70 : 92, f1: 23, peak: 0.95, attack: 0.002, decay: load === 2 ? 0.95 : 0.6 });
  k.noise({ type: 'lowpass', f: 2200, f1: 130, q: 0.6, peak: 0.75, decay: 0.55 });
  for (let i = 0; i < 9; i++) k.noise({ at: k.rnd(0.05, 0.8), type: 'bandpass', f: load ? k.rnd(1500, 4400) : k.rnd(400, 1500), q: load ? 5 : 1.6, peak: k.rnd(0.08, 0.26), decay: k.rnd(0.03, 0.1) });
  if (load) clang(k, 0.01, load === 2 ? 128 : 260, 0.26, load === 2 ? 1.7 : 0.9);
};
/** A machine comes down on its back; size 1 is a man's. */
export const contraptionsThud = (size = 1) => k => {
  if (k.sample?.('calls-slap', { size, gain: 0.79, cutoff: 2800 })) return;
  const s = Math.max(0.6, Math.min(2, size));
  k.tone({ f: 126 / s, f1: 42 / s, peak: 0.6, attack: 0.002, decay: 0.2 * s });
  k.noise({ type: 'lowpass', f: 1300, f1: 200, q: 0.7, peak: 0.45, decay: 0.16 * s });
  clang(k, 0.005, 480 / s, 0.14, 0.4);
  for (let i = 0; i < 3; i++) k.noise({ at: 0.09 + i * k.rnd(0.06, 0.11), type: 'bandpass', f: k.rnd(1700, 3600), q: 5, peak: 0.14, decay: 0.04 });
};
/** Into the river, and the electrics with it. */
export const contraptionsSplash = (size = 1) => k => {
  if (k.sample?.('contraptions-splash', { size })) return;
  const s = Math.max(0.6, Math.min(2, size));
  k.noise({ type: 'lowpass', f: 900, f1: 2600, glide: 0.12, q: 0.6, peak: 0.7, attack: 0.012, decay: 0.55 * s });
  k.tone({ f: 170 / s, f1: 52, peak: 0.5, attack: 0.004, decay: 0.24 });
  for (let i = 0; i < 6; i++) k.tone({ at: 0.24 + i * k.rnd(0.05, 0.1), f: k.rnd(240, 420), f1: k.rnd(500, 820), peak: 0.1, attack: 0.008, decay: 0.05 });
  for (let i = 0; i < 5; i++) k.noise({ at: 0.12 + i * 0.05, type: 'highpass', f: 4600, q: 0.8, peak: k.rnd(0.06, 0.2), decay: 0.025 });
};
/** Fourteen metres of crane go over: bolts, a long groan. The impact is contraptionsLand. */
export const contraptionsTopple = () => k => {
  if (k.sample?.('contraptions-topple')) return;
  for (let i = 0; i < 6; i++) { k.noise({ at: i * k.rnd(0.09, 0.15), type: 'bandpass', f: k.rnd(1800, 3400), q: 4, peak: 0.4, decay: 0.05 }); }
  const out = k.filter('bandpass', 420, 2.4);
  k.tone({ at: 0.1, dest: out, type: 'sawtooth', f: 122, f1: 46, glide: 1.5, peak: 0.95, attack: 0.25, hold: 0.9, decay: 0.5 });
  k.noise({ at: 0.2, type: 'bandpass', f: 1500, f1: 480, glide: 1.4, q: 7, peak: 0.34, attack: 0.3, hold: 0.6, decay: 0.5 });
};
