/**
 * Invasion recipes for Mixer.play(). Each tries the bank, then builds oscillators and noise
 * through the Kit (./mixer.js) if the sample is unavailable. `size` is 1 for a man-sized
 * unit and 10 for the Cathedral. `seconds` is the duration the sound needs to fill.
 */
import { clamp } from './mixer.js';

const pitchOf = size => Math.pow(clamp(size, 0.3, 12), -0.35);
const STEP_SIZE = { boss: 10, heavy: 2, mite: 0.35, gallop: 0.8, walk: 1 };
/** Partials of a cast bell: hum, prime, tierce, quint, nominal. */
const BELL = [[0.5, 0.5], [1, 0.8], [1.19, 0.6], [1.5, 0.35], [2, 0.5], [2.74, 0.22]];

function bell(k, f, peak, decay, at = 0) {
  for (const [ratio, level] of BELL) {
    k.tone({ at, f: f * ratio, peak: peak * level * 0.4, attack: 0.004, decay: decay * (1.15 - 0.22 * Math.log2(ratio + 1)), detune: k.rnd(-6, 6) });
  }
  k.noise({ at, type: 'bandpass', f: f * 6, q: 1.2, peak: peak * 0.18, decay: 0.05 });
}

// ---------------------------------------------------------------- unit weapons, by fx style
export const SHOTS = {
  /** One stroke of the flak pipes: the bolt an octave down, with a hollow body to it. */
  flak: size => k => {
    k.tone({ type: 'triangle', f: 300 * k.rnd(0.94, 1.06), f1: 88, peak: 0.3, decay: 0.11 });
    k.noise({ type: 'lowpass', f: 1500, f1: 300, q: 0.7, peak: 0.36, decay: 0.09 });
    if (k.sample?.('shot-bolt', { size: size * 1.8 })) return;
    k.noise({ type: 'bandpass', f: 2300, q: 1.4, peak: 0.24, decay: 0.04 });
  },
  bolt: size => k => {
    if (k.sample?.('shot-bolt', { size })) return;
    const p = pitchOf(size) * k.rnd(0.93, 1.07);
    k.tone({ type: 'square', f: 1500 * p, f1: 260 * p, peak: 0.16, decay: 0.1 });
    k.tone({ type: 'triangle', f: 620 * p, f1: 130 * p, peak: 0.2, decay: 0.13 });
    k.noise({ type: 'bandpass', f: 2900 * p, q: 1.6, peak: 0.28, decay: 0.045 });
  },
  shell: size => k => {
    if (k.sample?.('shot-shell', { size })) return;
    const p = pitchOf(size) * k.rnd(0.94, 1.05);
    k.noise({ type: 'lowpass', f: 2400, f1: 220, q: 0.6, peak: 0.52, decay: 0.55 });
    k.tone({ f: 135 * p, f1: 34, peak: 0.58, attack: 0.003, decay: 0.7 });
    k.noise({ type: 'highpass', f: 2600, peak: 0.35, decay: 0.06 });
    k.tone({ at: 0.03, type: 'triangle', f: 510 * p, f1: 340 * p, peak: 0.08, decay: 0.5 });
  },
  rocket: size => k => {
    if (k.sample?.('shot-rocket', { size })) return;
    const p = pitchOf(size) * k.rnd(0.94, 1.06);
    k.noise({ type: 'bandpass', f: 420 * p, f1: 2500 * p, q: 0.9, peak: 0.42, attack: 0.04, hold: 0.18, decay: 0.75 });
    k.tone({ f: 160 * p, f1: 55, peak: 0.38, decay: 0.28 });
    // Organ pipe: the rack speaks as it fires.
    k.tone({ type: 'triangle', f: 294 * p, f1: 392 * p, glide: 0.35, peak: 0.11, attack: 0.05, hold: 0.15, decay: 0.45 });
  },
  arc: size => k => {
    if (k.sample?.('shot-arc', { size })) return;
    const p = pitchOf(size);
    for (let i = 0; i < 4; i++) {
      const at = i * k.rnd(0.025, 0.055);
      k.noise({ at, type: 'highpass', f: k.rnd(2400, 5200), q: 0.7, peak: k.rnd(0.14, 0.3), decay: k.rnd(0.025, 0.07) });
      k.tone({ at, type: 'sawtooth', f: k.rnd(1400, 2600) * p, f1: k.rnd(180, 520) * p, peak: 0.1, decay: 0.07 });
    }
    k.tone({ type: 'square', f: 118 * p, peak: 0.07, attack: 0.01, decay: 0.3 });
  },
  flame: size => k => {
    if (k.sample?.('shot-flame', { size })) return;
    const p = pitchOf(size);
    const body = k.noise({ type: 'lowpass', f: 1100 * p, q: 0.7, peak: 0.4, attack: 0.07, hold: 0.25, decay: 0.55 });
    k.lfo(body.filter.frequency, { dur: 0.85, rate: k.rnd(9, 15), depth: 380 * p });
    k.noise({ type: 'bandpass', f: 3100, q: 0.8, peak: 0.1, attack: 0.03, hold: 0.2, decay: 0.4 });
  },
  mortar: size => k => {
    if (k.sample?.('shot-mortar', { size })) return;
    const p = pitchOf(size) * k.rnd(0.93, 1.06);
    k.tone({ f: 250 * p, f1: 62 * p, peak: 0.6, attack: 0.003, decay: 0.34 });
    k.noise({ type: 'bandpass', f: 520 * p, f1: 210 * p, q: 2.4, peak: 0.5, decay: 0.24 });
    k.tone({ at: 0.02, type: 'triangle', f: 742 * p, peak: 0.07, decay: 0.7 });
  },
  beam: size => k => {
    if (k.sample?.('shot-beam', { size })) return;
    const p = pitchOf(size);
    const out = k.filter('lowpass', 3400, 1.4);
    k.tone({ dest: out, type: 'sawtooth', f: 184 * p, f1: 150 * p, peak: 0.19, attack: 0.012, hold: 0.07, decay: 0.2 });
    k.tone({ dest: out, type: 'sawtooth', f: 188.5 * p, f1: 156 * p, peak: 0.19, attack: 0.012, hold: 0.07, decay: 0.2, detune: 14 });
    k.tone({ f: 1750 * p, f1: 2900 * p, peak: 0.07, attack: 0.02, decay: 0.22 });
    k.noise({ type: 'bandpass', f: 4200, q: 2, peak: 0.12, decay: 0.09 });
  },
  bell: size => k => {
    if (k.sample?.('shot-bell', { size })) return;
    bell(k, 440 * pitchOf(size), 0.45, 1.2);
  },
  core: size => k => {
    if (k.sample?.('shot-core', { size })) return;
    k.noise({ type: 'bandpass', f: 1700, f1: 420, q: 1, peak: 0.35, decay: 0.3 });
    k.tone({ f: 190 * pitchOf(size), f1: 58, peak: 0.38, decay: 0.35 });
  },
};

export const shotFor = style => (Object.hasOwn(SHOTS, style) ? SHOTS[style] : SHOTS.bolt);

/** Where a bolt, arc or beam ends: ceramic tick and a short sizzle. */
export const impactTick = style => k => {
  const hot = style === 'beam' || style === 'arc';
  if (k.sample?.(hot ? 'impact-hot' : 'impact-cold')) return;
  k.noise({ type: 'bandpass', f: k.rnd(2200, 3800), q: 2.2, peak: 0.22, decay: 0.06 });
  k.noise({ at: 0.015, type: 'highpass', f: hot ? 5200 : 3600, peak: hot ? 0.13 : 0.07, decay: hot ? 0.28 : 0.12 });
};

// ---------------------------------------------------------------- blasts
// The game already plays a blast for every unit explosion; these are the layers on top.
export const boomLayer = (radius, style) => k => {
  const weight = clamp(radius / 7, 0.45, 2);
  const group = ['arc', 'bell', 'lance'].includes(style) ? `boom-${style}` : 'boom';
  if (k.sample?.(group, { rate: weight ** -0.3, gain: weight ** 0.4 })) return;
  if (style === 'arc') { SHOTS.arc(1.5)(k); return; }
  if (style === 'bell') { bell(k, 262, 0.55, 2.2); return; }
  const long = style === 'lance' ? 3.2 : 1.1 + 0.6 * weight;
  k.tone({ f: 82 / Math.sqrt(weight), f1: 23, peak: 0.5 * Math.min(1.3, weight), attack: 0.006, decay: long });
  k.noise({ type: 'lowpass', f: 340, f1: 70, q: 0.6, peak: 0.34 * Math.min(1.3, weight), attack: 0.02, decay: long });
  if (style === 'lance') {
    k.tone({ type: 'sawtooth', f: 1900, f1: 55, peak: 0.2, decay: 1.5 });
    k.noise({ type: 'highpass', f: 2200, peak: 0.4, decay: 0.5 });
  }
};

// ---------------------------------------------------------------- stray fire
/** A supersonic round beside the ear: `near` 0..1. A hard click, then the air closing behind it. */
export const snapBy = near => k => {
  const n = clamp(near, 0, 1);
  if (k.sample?.('snap-by', { gain: 0.55 + 0.45 * n, cutoff: 4800 + 14000 * n })) return;
  k.noise({ type: 'highpass', f: k.rnd(2600, 3800), peak: 0.5 + 0.4 * n, attack: 0.001, decay: 0.018 });
  k.tone({ type: 'square', f: k.rnd(1500, 2100), f1: 240, glide: 0.03, peak: 0.16 + 0.2 * n, attack: 0.001, decay: 0.035 });
  k.noise({ at: 0.012, type: 'bandpass', f: k.rnd(3400, 4600), f1: 850, glide: 0.16, q: 2.2, peak: 0.1 + 0.2 * n, attack: 0.004, decay: 0.17 });
};
/** The gun that fired it, far behind the smoke. */
export const farGun = () => k => {
  // Let the crack lead even at the 300 m/s tracer speed in fx/incoming.js.
  if (k.sample?.('far-gun', { delay: 0.17 })) return;
  k.tone({ f: k.rnd(118, 142), f1: 48, peak: 0.42, attack: 0.002, decay: 0.13 });
  k.noise({ type: 'lowpass', f: 900, f1: 260, q: 0.7, peak: 0.34, attack: 0.002, decay: 0.16 });
};
/** Flak right overhead: a dry bark, the pressure, splinters. */
export const flakBurst = () => k => {
  if (k.sample?.('flak-burst')) return;
  k.noise({ type: 'highpass', f: 1700, peak: 0.55, attack: 0.001, decay: 0.05 });
  k.tone({ f: k.rnd(120, 150), f1: 36, peak: 0.6, attack: 0.002, decay: 0.42 });
  k.noise({ type: 'lowpass', f: 1500, f1: 150, q: 0.7, peak: 0.5, attack: 0.003, decay: 0.7 });
  for (let i = 0; i < 4; i++) k.noise({ at: k.rnd(0.06, 0.42), type: 'bandpass', f: k.rnd(3000, 5600), f1: 1500, q: 6, peak: k.rnd(0.04, 0.1), attack: 0.005, decay: k.rnd(0.08, 0.2) });
};
/** One heavy gun of a battery behind the horizon. */
export const battery = () => k => {
  if (k.sample?.('battery')) return;
  k.tone({ f: k.rnd(58, 70), f1: 25, peak: 0.75, attack: 0.012, decay: 1.5 });
  k.noise({ type: 'lowpass', f: 300, f1: 60, q: 0.6, peak: 0.5, attack: 0.02, decay: 1.9 });
};

// ---------------------------------------------------------------- telegraphs
/** An incoming shell: a whistle that falls in pitch and grows until it lands after `seconds`. */
export const whistle = (seconds, radius) => k => {
  const dur = clamp(seconds, 0.35, 8);
  const weight = clamp(radius / 5, 0.6, 2.2);
  if (k.sample?.('whistle', { seconds: dur, cutoff: 8400 / weight, gain: weight ** 0.25 })) return;
  const top = k.rnd(1750, 2150) / Math.sqrt(weight);
  const attack = dur * 0.82, decay = dur * 0.18;
  const osc = k.tone({ f: top, f1: top * 0.34, glide: dur, peak: 0.34, attack, decay });
  k.lfo(osc.frequency, { dur, rate: 6.5, depth: top * 0.012 });
  k.noise({ type: 'bandpass', f: top * 1.4, f1: top * 0.45, glide: dur, q: 7, peak: 0.22, attack, decay });
};

/** Energy gathering on a mark: rises to the strike after `seconds`. */
export const charge = seconds => k => {
  const dur = clamp(seconds, 0.3, 8);
  if (k.sample?.('charge', { seconds: dur })) return;
  const out = k.filter('lowpass', 2600, 2);
  k.tone({ dest: out, type: 'sawtooth', f: 70, f1: 620, glide: dur, peak: 0.19, attack: dur * 0.9, decay: dur * 0.1 });
  k.tone({ dest: out, type: 'sawtooth', f: 72, f1: 634, glide: dur, peak: 0.19, attack: dur * 0.9, decay: dur * 0.1, detune: 11 });
  k.noise({ type: 'bandpass', f: 400, f1: 5200, glide: dur, q: 3, peak: 0.16, attack: dur * 0.9, decay: dur * 0.1 });
};

/** A stomp or slam about to land. */
export const rumbleUp = seconds => k => {
  const dur = clamp(seconds, 0.3, 6);
  if (k.sample?.('rumble-up', { seconds: dur })) return;
  k.noise({ type: 'lowpass', f: 90, f1: 420, glide: dur, q: 1, peak: 0.6, attack: dur * 0.88, decay: dur * 0.12 });
  k.tone({ f: 31, f1: 64, glide: dur, peak: 0.5, attack: dur * 0.88, decay: dur * 0.12 });
};

/** A bell charge: strikes that come faster and faster until it goes. */
export const bellTicks = seconds => k => {
  const dur = clamp(seconds, 0.4, 6);
  if (k.sample?.('bell-ticks', { seconds: dur })) return;
  let at = 0, gap = Math.min(0.42, dur / 3);
  for (let i = 0; i < 12 && at < dur; i++, at += gap, gap = Math.max(0.09, gap * 0.78)) bell(k, 620, 0.3, 0.32, at);
};

// ---------------------------------------------------------------- bodies
export const footstep = (size, gait) => k => {
  const kind = gait === 'boss' ? 'boss' : size < 0.6 ? 'mite' : gait === 'gallop' ? 'gallop' : size >= 1.8 ? 'heavy' : 'walk';
  if (k.sample?.(`step-${kind}`, { size: size / STEP_SIZE[kind] })) return;
  const p = pitchOf(size) * k.rnd(0.9, 1.1);
  if (gait === 'boss') {
    k.tone({ f: 58 * p * 2, f1: 21, peak: 0.95, attack: 0.008, decay: 1.25 });
    k.noise({ type: 'lowpass', f: 420, f1: 70, q: 0.7, peak: 0.75, attack: 0.012, decay: 1.05 });
    k.noise({ at: 0.09, type: 'bandpass', f: 1250, f1: 380, q: 0.8, peak: 0.19, decay: 0.75 });
    bell(k, k.rnd(196, 226), 0.16, 2.1, 0.05);
    return;
  }
  if (size < 0.6) {
    k.noise({ type: 'bandpass', f: k.rnd(3200, 5200), q: 3.5, peak: 0.3, decay: 0.028 });
    k.noise({ at: k.rnd(0.035, 0.06), type: 'bandpass', f: k.rnd(2800, 4600), q: 3.5, peak: 0.22, decay: 0.026 });
    return;
  }
  const heavy = size >= 1.8;
  const hits = gait === 'gallop' ? 2 : 1;
  for (let i = 0; i < hits; i++) {
    const at = i * 0.085;
    k.tone({ at, type: heavy ? 'sine' : 'triangle', f: 190 * p, f1: 58 * p, peak: heavy ? 0.6 : 0.28, decay: heavy ? 0.34 : 0.11 });
    k.noise({ at, type: 'bandpass', f: 960 * p, q: 1.3, peak: heavy ? 0.3 : 0.24, decay: heavy ? 0.14 : 0.065 });
  }
  if (heavy) {
    k.noise({ type: 'lowpass', f: 520, f1: 120, q: 0.6, peak: 0.42, decay: 0.38 });
    // Hydraulic exhale as the foot takes the weight.
    k.noise({ at: 0.12, type: 'highpass', f: 2600, peak: 0.07, attack: 0.04, decay: 0.28 });
  }
};

export const death = size => k => {
  const group = size >= 8 ? 'death-boss' : size >= 1.8 ? 'death-heavy' : 'death';
  if (k.sample?.(group, { size: size / (size >= 8 ? 10 : size >= 1.8 ? 2 : 1) })) return;
  const p = pitchOf(size) * k.rnd(0.93, 1.06);
  if (size >= 8) {
    for (let i = 0; i < 6; i++) {
      k.noise({ at: i * 0.7, type: 'lowpass', f: 900, f1: 90, q: 0.6, peak: 0.42, attack: 0.02, decay: 1.3 });
      bell(k, [147, 175, 131, 196, 110, 98][i], 0.4, 3.2, 0.25 + i * 0.75);
    }
    k.tone({ f: 70, f1: 19, peak: 0.66, attack: 0.05, hold: 1.5, decay: 4 });
    k.tone({ type: 'sawtooth', f: 148, f1: 36, glide: 5, peak: 0.12, attack: 0.3, hold: 2, decay: 2.8 });
    return;
  }
  const len = 0.35 + 0.28 * Math.min(size, 5);
  // Ceramic shatter, then the servos running down.
  k.noise({ type: 'highpass', f: 2600 * p, peak: 0.3, decay: 0.16 + len * 0.15 });
  k.noise({ at: 0.03, type: 'bandpass', f: 1500 * p, f1: 380 * p, q: 0.9, peak: 0.34, decay: len * 0.75 });
  k.tone({ type: 'sawtooth', f: 660 * p, f1: 58 * p, peak: 0.1, attack: 0.01, decay: len });
  if (size >= 1.8) {
    k.tone({ f: 125 * p, f1: 28, peak: 0.65, attack: 0.008, decay: len });
    k.tone({ at: 0.18, type: 'triangle', f: 430 * p, f1: 300 * p, peak: 0.12, decay: len * 1.3 });
    k.noise({ at: 0.24, type: 'lowpass', f: 620, f1: 90, peak: 0.42, attack: 0.02, decay: len });
  }
};

/** A servo winding up before a strike or a volley. */
export const windup = size => k => {
  if (k.sample?.('windup', { size })) return;
  const p = pitchOf(size) * k.rnd(0.95, 1.05);
  const len = 0.25 + 0.2 * Math.min(size, 4);
  k.tone({ type: 'sawtooth', f: 150 * p, f1: 720 * p, peak: 0.1, attack: len * 0.8, decay: len * 0.3 });
  k.noise({ type: 'bandpass', f: 900 * p, f1: 3200 * p, q: 5, peak: 0.1, attack: len * 0.8, decay: len * 0.3 });
};

export const blade = () => k => {
  if (k.sample?.('blade')) return;
  k.noise({ type: 'bandpass', f: 900, f1: 4200, q: 1.8, peak: 0.34, attack: 0.07, decay: 0.16 });
  k.tone({ at: 0.09, type: 'triangle', f: 2350, f1: 2180, peak: 0.1, decay: 0.42 });
  k.tone({ at: 0.09, f: 3520, peak: 0.05, decay: 0.28 });
};

export const bite = size => k => {
  if (k.sample?.('bite', { size })) return;
  const p = pitchOf(size);
  k.noise({ type: 'bandpass', f: 2600 * p, q: 3, peak: 0.3, decay: 0.05 });
  k.tone({ at: 0.02, type: 'square', f: 540 * p, f1: 210 * p, peak: 0.09, decay: 0.1 });
};

export const drill = () => k => {
  if (k.sample?.('drill')) return;
  const grind = k.filter('bandpass', 780, 1.1);
  const osc = k.tone({ dest: grind, type: 'sawtooth', f: 92, f1: 126, peak: 0.55, attack: 0.12, hold: 0.7, decay: 0.45 });
  k.lfo(osc.frequency, { dur: 1.27, rate: 27, depth: 18 });
  k.noise({ type: 'bandpass', f: 2300, q: 1.4, peak: 0.2, attack: 0.15, hold: 0.6, decay: 0.45 });
};

export const ram = size => k => {
  if (k.sample?.('ram', { size })) return;
  const p = pitchOf(size);
  k.noise({ type: 'lowpass', f: 180, f1: 900, glide: 1.3, q: 1, peak: 0.55, attack: 0.9, hold: 0.4, decay: 0.7 });
  const out = k.filter('lowpass', 520, 2);
  k.tone({ dest: out, type: 'sawtooth', f: 46 * p * 2, f1: 115 * p * 2, glide: 1.4, peak: 0.42, attack: 0.8, hold: 0.5, decay: 0.7 });
};

export const jet = size => k => {
  if (k.sample?.('jet', { size })) return;
  k.noise({ type: 'bandpass', f: 520, f1: 2100, glide: 0.5, q: 0.7, peak: 0.42, attack: 0.06, hold: 0.35, decay: 0.75 });
  k.tone({ type: 'sawtooth', f: 180 * pitchOf(size), f1: 520 * pitchOf(size), glide: 0.6, peak: 0.07, attack: 0.08, hold: 0.3, decay: 0.55 });
};

export const scrape = () => k => {
  if (k.sample?.('scrape')) return;
  const s = k.noise({ type: 'bandpass', f: 1900, q: 4.5, peak: 0.2, attack: 0.08, hold: 0.3, decay: 0.3 });
  k.lfo(s.filter.frequency, { dur: 0.7, rate: 11, depth: 620 });
};

export const groan = size => k => {
  if (k.sample?.('groan', { size })) return;
  const p = pitchOf(size) * k.rnd(0.92, 1.05);
  const out = k.filter('lowpass', 900, 5);
  const osc = k.tone({ dest: out, type: 'sawtooth', f: 165 * p, f1: 72 * p, peak: 0.26, attack: 0.08, hold: 0.25, decay: 0.9 });
  k.lfo(osc.frequency, { dur: 1.25, rate: 5.2, depth: 14 * p });
  k.noise({ type: 'bandpass', f: 1300 * p, q: 3, peak: 0.12, attack: 0.05, decay: 0.6 });
};

export const pipes = size => k => {
  if (k.sample?.('pipes', { size })) return;
  const root = size >= 8 ? 73.4 : 110;
  [1, 1.19, 1.5, 2].forEach((ratio, i) => {
    k.tone({ type: 'sawtooth', f: root * ratio, peak: 0.11, attack: 0.35 + i * 0.06, hold: 0.9, decay: 1.3, detune: k.rnd(-18, 18) });
    k.tone({ type: 'triangle', f: root * ratio * 2.005, peak: 0.07, attack: 0.45, hold: 0.8, decay: 1.2 });
  });
  k.noise({ type: 'bandpass', f: root * 8, q: 2, peak: 0.1, attack: 0.3, hold: 0.8, decay: 1.2 });
};

export const toll = size => k => {
  if (k.sample?.('toll', { size })) return;
  bell(k, 392 * pitchOf(size), 0.5, 2.4);
};

/** A hatch drops open and something is let out. */
export const hatch = size => k => {
  if (k.sample?.('hatch', { size })) return;
  const p = pitchOf(size);
  k.tone({ type: 'square', f: 240 * p, f1: 90 * p, peak: 0.16, decay: 0.16 });
  k.noise({ type: 'bandpass', f: 1400 * p, q: 2, peak: 0.24, decay: 0.12 });
  k.noise({ at: 0.14, type: 'highpass', f: 2200, peak: 0.16, attack: 0.05, decay: 0.55 });
};

/** A tracked part (knee, turret) is shot off. */
export const partBreak = size => k => {
  if (k.sample?.('part-break', { size })) return;
  const p = pitchOf(size);
  k.noise({ type: 'bandpass', f: 1800 * p, f1: 340 * p, q: 0.9, peak: 0.55, decay: 0.45 });
  k.tone({ f: 150 * p, f1: 36, peak: 0.55, decay: 0.55 });
  k.tone({ at: 0.06, type: 'triangle', f: 980 * p, f1: 760 * p, peak: 0.12, decay: 0.8 });
  for (let i = 0; i < 4; i++) k.noise({ at: 0.15 + i * k.rnd(0.07, 0.13), type: 'highpass', f: k.rnd(3500, 6000), peak: 0.11, decay: 0.07 });
};

// ---------------------------------------------------------------- walls
export const wallCrack = (stage, metal) => k => {
  if (k.sample?.(`wall-${stage >= 2 ? 'break' : 'crack'}-${metal ? 'steel' : 'stone'}`)) return;
  const n = stage >= 2 ? 7 : 4;
  for (let i = 0; i < n; i++) {
    const at = i === 0 ? 0 : k.rnd(0.04, 0.75);
    k.noise({ at, type: 'bandpass', f: metal ? k.rnd(1600, 3400) : k.rnd(900, 2400), q: metal ? 5 : 1.6, peak: k.rnd(0.25, 0.5), decay: k.rnd(0.035, 0.1) });
  }
  if (metal) {
    k.tone({ type: 'triangle', f: 640, f1: 410, peak: 0.19, decay: 0.9 });
    k.tone({ at: 0.04, f: 1310, f1: 960, peak: 0.08, decay: 0.7 });
  } else {
    k.tone({ f: 118, f1: 47, peak: stage >= 2 ? 0.5 : 0.32, decay: 0.45 });
  }
  if (stage >= 2) {
    // Loose stones coming out of the face and hitting the ground.
    for (let i = 0; i < 6; i++) {
      const at = k.rnd(0.35, 1.25);
      k.tone({ at, type: 'triangle', f: k.rnd(150, 310), f1: k.rnd(60, 110), peak: k.rnd(0.12, 0.26), decay: k.rnd(0.07, 0.16) });
    }
    k.noise({ at: 0.3, type: 'lowpass', f: 700, f1: 150, peak: 0.26, attack: 0.1, decay: 1 });
  }
};

export const wallCollapse = metal => k => {
  if (k.sample?.(metal ? 'wall-collapse-steel' : 'wall-collapse-stone')) return;
  k.tone({ f: 96, f1: 25, peak: 0.66, attack: 0.01, decay: 1.6 });
  k.noise({ type: 'lowpass', f: 900, f1: 90, q: 0.6, peak: 0.6, attack: 0.03, hold: 0.5, decay: 1.9 });
  k.noise({ type: 'bandpass', f: metal ? 2600 : 1500, f1: 480, q: 0.8, peak: 0.45, decay: 0.7 });
  for (let i = 0; i < 12; i++) {
    const at = 0.15 + Math.pow(k.random(), 1.6) * 1.9;
    if (metal) k.tone({ at, type: 'triangle', f: k.rnd(380, 1500), f1: k.rnd(280, 700), peak: k.rnd(0.07, 0.17), decay: k.rnd(0.12, 0.5) });
    else k.tone({ at, type: 'triangle', f: k.rnd(120, 340), f1: k.rnd(48, 105), peak: k.rnd(0.12, 0.3), decay: k.rnd(0.07, 0.2) });
  }
  // Dust settling.
  k.noise({ at: 0.7, type: 'highpass', f: 3200, peak: 0.07, attack: 0.4, decay: 1.9 });
};

export const wallMend = metal => k => {
  if (k.sample?.(metal ? 'wall-mend-steel' : 'wall-mend-stone')) return;
  for (let i = 0; i < 3; i++) {
    const at = i * 0.19;
    k.noise({ at, type: 'bandpass', f: metal ? 2900 : 1700, q: 3, peak: 0.25, decay: 0.05 });
    k.tone({ at, type: 'triangle', f: metal ? 1240 : 520, f1: metal ? 1100 : 300, peak: 0.13, decay: metal ? 0.35 : 0.11 });
  }
};

// ---------------------------------------------------------------- towers going up (fx/assembly.js)
/** Something heavy is set on the ground. */
export const foundation = () => k => {
  if (k.sample?.('foundation')) return;
  k.tone({ f: 104, f1: 38, peak: 0.5, attack: 0.004, decay: 0.32 });
  k.noise({ type: 'lowpass', f: 900, f1: 160, q: 0.7, peak: 0.42, decay: 0.3 });
  k.noise({ at: 0.05, type: 'bandpass', f: 2100, q: 1.2, peak: 0.1, attack: 0.03, decay: 0.28 });
};

/** A welding arc: a mains hum that spits. */
export const weld = () => k => {
  if (k.sample?.('weld')) return;
  const dur = k.rnd(0.28, 0.6), out = k.filter('bandpass', 2600, 0.8);
  k.tone({ dest: out, type: 'sawtooth', f: 100, peak: 0.3, attack: 0.01, hold: dur, decay: 0.06 });
  k.noise({ type: 'highpass', f: 3800, q: 0.6, peak: 0.1, attack: 0.01, hold: dur, decay: 0.08 });
  for (let at = 0; at < dur; at += k.rnd(0.03, 0.09)) k.noise({ at, type: 'bandpass', f: k.rnd(2600, 6800), q: 2.4, peak: k.rnd(0.12, 0.4), decay: k.rnd(0.012, 0.04) });
};

/** The gun head drops onto its ring: thud, plate ring, bolts running home. */
export const craneLand = half => k => {
  const w = clamp(half / 1.4, 0.7, 1.4);
  if (k.sample?.('crane-land', { rate: 1 / w, gain: Math.sqrt(w) })) return;
  k.tone({ f: 92 / w, f1: 27, peak: 0.72, attack: 0.003, decay: 0.75 * w });
  k.noise({ type: 'lowpass', f: 1500, f1: 160, q: 0.6, peak: 0.55, decay: 0.45 });
  for (const [f, peak, decay] of [[412, 0.2, 1.1], [663, 0.13, 0.8], [1107, 0.1, 0.55], [1723, 0.06, 0.35]]) {
    k.tone({ type: 'triangle', f: f / w * k.rnd(0.98, 1.02), peak, attack: 0.002, decay: decay * w });
  }
  for (let i = 0; i < 4; i++) k.noise({ at: 0.24 + i * 0.075, type: 'bandpass', f: 3100, q: 5, peak: 0.24, decay: 0.03 });
};

/** A servo running a barrel out. */
export const servoRun = seconds => k => {
  const dur = clamp(seconds, 0.2, 3);
  if (k.sample?.('servo-run', { seconds: dur })) return;
  const out = k.filter('lowpass', 2400, 2);
  k.tone({ dest: out, type: 'sawtooth', f: 210, f1: 480, glide: dur, peak: 0.13, attack: 0.05, hold: dur * 0.7, decay: 0.12 });
  k.tone({ dest: out, type: 'square', f: 424, f1: 965, glide: dur, peak: 0.05, attack: 0.05, hold: dur * 0.7, decay: 0.12 });
  k.noise({ at: dur, type: 'bandpass', f: 1500, q: 2.5, peak: 0.32, decay: 0.06 });
};

/** The gun comes alive: two rising blips over a short sweep of its servos. */
export const gunBoot = () => k => {
  if (k.sample?.('gun-boot')) return;
  k.tone({ type: 'triangle', f: 740, peak: 0.17, attack: 0.004, hold: 0.05, decay: 0.07 });
  k.tone({ at: 0.13, type: 'triangle', f: 1110, peak: 0.17, attack: 0.004, hold: 0.07, decay: 0.16 });
  const out = k.filter('lowpass', 1800, 2);
  k.tone({ at: 0.2, dest: out, type: 'sawtooth', f: 190, f1: 330, glide: 0.35, peak: 0.1, attack: 0.05, hold: 0.25, decay: 0.12 });
  k.tone({ at: 0.66, dest: out, type: 'sawtooth', f: 330, f1: 180, glide: 0.35, peak: 0.1, attack: 0.05, hold: 0.25, decay: 0.12 });
};

export const arcZap = () => k => {
  if (k.sample?.('arc-zap')) return;
  SHOTS.arc(1.4)(k);
};

/** A field module locks onto the gun. */
export const clampOn = () => k => {
  if (k.sample?.('clamp-on')) return;
  k.noise({ type: 'bandpass', f: 2300, q: 2.2, peak: 0.42, decay: 0.05 });
  k.tone({ f: 190, f1: 70, peak: 0.4, attack: 0.002, decay: 0.2 });
  k.tone({ at: 0.01, type: 'triangle', f: 880, peak: 0.12, decay: 0.45 });
  for (let i = 0; i < 3; i++) k.noise({ at: 0.16 + i * 0.06, type: 'bandpass', f: 3600, q: 6, peak: 0.2, decay: 0.025 });
};

/** A giant's foot through a hedge (0), a fence or tree (1), masonry (2). */
export const crush = material => k => {
  if (k.sample?.(material === 0 ? 'crush-hedge' : material === 1 ? 'crush-wood' : 'crush-stone')) return;
  const cracks = material === 0 ? 5 : 4;
  for (let i = 0; i < cracks; i++) {
    const at = i === 0 ? 0 : k.rnd(0.03, 0.4);
    k.noise({ at, type: 'bandpass', f: material === 0 ? k.rnd(3200, 6000) : material === 1 ? k.rnd(900, 2100) : k.rnd(500, 1400),
      q: material === 0 ? 0.8 : 1.8, peak: k.rnd(0.14, 0.34), decay: k.rnd(0.04, material === 0 ? 0.2 : 0.11) });
  }
  if (material === 1) k.tone({ type: 'triangle', f: 310, f1: 95, peak: 0.24, decay: 0.28 });
  if (material === 2) {
    k.tone({ f: 130, f1: 40, peak: 0.45, decay: 0.55 });
    k.noise({ type: 'lowpass', f: 650, f1: 120, peak: 0.32, attack: 0.02, decay: 0.7 });
  }
};

/** A house or tower of the map coming down. */
export const buildingCollapse = size => k => {
  const w = clamp(size / 12, 0.6, 2);
  if (k.sample?.('building-collapse', { rate: w ** -0.48, gain: w ** 0.28 })) return;
  wallCollapse(false)(k);
  k.tone({ f: 58, f1: 19, peak: 0.32, attack: 0.1, hold: 0.7 * w, decay: 2.2 * w });
  k.noise({ type: 'lowpass', f: 380, f1: 60, q: 0.6, peak: 0.3, attack: 0.15, hold: w, decay: 2.6 * w });
};

/** Sustained hiss of a rocket in flight: the caller owns gain and position. */
export const FLIGHT = Object.freeze({ band: 1500, q: 0.9, whine: 410, noise: 0.22, tone: 0.035 });

// ---------------------------------------------------------------- alerts (in the head)
/** Air-raid wail for a breached line. */
export const siren = () => k => {
  if (k.sample?.('siren')) return;
  const dur = 3.6;
  const out = k.filter('lowpass', 2100, 1.2);
  for (const [f, type, peak, detune] of [[590, 'sawtooth', 0.15, 0], [594, 'triangle', 0.17, 9]]) {
    const osc = k.tone({ dest: out, type, f, peak, attack: 0.35, hold: dur - 1.35, decay: 1, detune });
    k.lfo(osc.frequency, { dur, rate: 0.56, depth: 175, type: 'triangle' });
  }
};

/** Two short blasts: another breach while the siren is running, or a contested post. */
export const klaxon = low => k => {
  if (k.sample?.(low ? 'klaxon-low' : 'klaxon')) return;
  const out = k.filter('lowpass', 1700, 2);
  for (let i = 0; i < 2; i++) {
    k.tone({ dest: out, at: i * 0.32, type: 'square', f: low ? 330 : 440, peak: 0.1, attack: 0.02, hold: 0.14, decay: 0.09 });
    k.tone({ dest: out, at: i * 0.32, type: 'square', f: low ? 334 : 446, peak: 0.08, attack: 0.02, hold: 0.14, decay: 0.09 });
  }
};

/** The Choir's war horn as a wave starts. Miniboss and boss waves get a deeper call with bells. */
export const horn = heavy => k => {
  if (k.sample?.(heavy ? 'horn-heavy' : 'horn')) return;
  const root = heavy ? 65.4 : 98;
  const len = heavy ? 4.2 : 2.6;
  const out = k.filter('lowpass', 420, 1.6);
  out.frequency.setValueAtTime(220, k.t0);
  out.frequency.exponentialRampToValueAtTime(heavy ? 1250 : 1600, k.t0 + 0.9);
  for (const [ratio, peak] of [[1, 0.2], [1.004, 0.16], [1.498, 0.12], [2.003, 0.09], [heavy ? 1.189 : 1.335, 0.07]]) {
    k.tone({ dest: out, type: 'sawtooth', f: root * ratio * 0.96, f1: root * ratio, glide: 0.5, peak, attack: 0.55, hold: len - 1.7, decay: 1.15 });
  }
  k.noise({ dest: out, type: 'bandpass', f: root * 6, q: 1.5, peak: 0.07, attack: 0.5, hold: len - 1.7, decay: 1 });
  if (heavy) for (let i = 0; i < 3; i++) bell(k, 147, 0.34, 3, 1 + i * 1.15);
};

export const allClear = () => k => {
  if (k.sample?.('all-clear')) return;
  [523.25, 659.25, 783.99].forEach((f, i) => {
    k.tone({ at: i * 0.16, type: 'triangle', f, peak: 0.13, attack: 0.012, decay: 0.85 });
    k.tone({ at: i * 0.16, f: f * 2, peak: 0.04, attack: 0.012, decay: 0.5 });
  });
};

export const lineLost = () => k => {
  if (k.sample?.('line-lost')) return;
  const out = k.filter('lowpass', 1050, 1.3);
  [[196, 0], [174.6, 0.55], [130.8, 1.1]].forEach(([f, at]) => {
    k.tone({ dest: out, at, type: 'sawtooth', f, peak: 0.18, attack: 0.09, hold: 0.35, decay: 1 });
    k.tone({ dest: out, at, type: 'sawtooth', f: f * 1.006, peak: 0.14, attack: 0.09, hold: 0.35, decay: 1 });
  });
  bell(k, 98, 0.42, 3.4, 1.25);
};

export const lineRetaken = () => k => {
  if (k.sample?.('line-retaken')) return;
  const out = k.filter('lowpass', 2400, 0.9);
  [[196, 0], [246.9, 0.22], [293.7, 0.44], [392, 0.7]].forEach(([f, at]) => {
    k.tone({ dest: out, at, type: 'sawtooth', f, peak: 0.12, attack: 0.05, hold: 0.3, decay: 0.95 });
  });
};

export const bossArrives = () => k => {
  if (k.sample?.('boss-arrives')) return;
  horn(true)(k);
  k.tone({ f: 41, f1: 27, peak: 0.38, attack: 0.6, hold: 2, decay: 2.6 });
  pipes(10)(k);
};

export const ending = won => k => {
  if (k.sample?.(won ? 'ending-win' : 'ending-loss')) return;
  const chord = won ? [130.8, 196, 261.6, 329.6, 392] : [110, 130.8, 164.8, 196, 220];
  const out = k.filter('lowpass', won ? 2800 : 900, 0.9);
  chord.forEach((f, i) => {
    k.tone({ dest: out, at: i * (won ? 0.18 : 0.3), type: 'sawtooth', f, f1: won ? undefined : f * 0.82, glide: 4.5,
      peak: 0.09, attack: 0.25, hold: 2.2, decay: 2.4, detune: k.rnd(-8, 8) });
  });
  if (!won) bell(k, 87, 0.42, 4.5, 1.5);
};

// ---------------------------------------------------------------- support calls
export const jetApproach = seconds => k => {
  const dur = clamp(seconds, 1, 8);
  if (k.sample?.('jet-approach', { seconds: dur })) return;
  k.noise({ type: 'bandpass', f: 260, f1: 1900, glide: dur, q: 0.8, peak: 0.5, attack: dur, decay: 1.8 });
  k.tone({ type: 'sawtooth', f: 620, f1: 300, glide: dur + 1.4, peak: 0.07, attack: dur, decay: 1.6 });
};

export const chute = seconds => k => {
  const dur = clamp(seconds, 0.6, 6);
  if (k.sample?.('chute', { seconds: dur })) return;
  const flap = k.noise({ type: 'bandpass', f: 520, q: 1.1, peak: 0.2, attack: 0.25, hold: dur, decay: 0.5 });
  k.lfo(flap.filter.frequency, { dur: dur + 0.75, rate: 7.5, depth: 210 });
};

// ---------------------------------------------------------------- launches of the `lob` and `missile` rows
/** A shell out of its tube: the thump, propellant gas and the round climbing away. */
export const lobLaunch = size => k => {
  if (k.sample?.('lob-launch', { size })) return;
  SHOTS.mortar(size)(k);
  const p = pitchOf(size) * k.rnd(0.94, 1.06);
  k.noise({ at: 0.03, type: 'highpass', f: 2400, peak: 0.13, attack: 0.02, decay: 0.5 });
  k.tone({ at: 0.09, f: 520 * p, f1: 1250 * p, glide: 0.8, peak: 0.07, attack: 0.12, decay: 0.75 });
  k.noise({ at: 0.09, type: 'bandpass', f: 800 * p, f1: 2300 * p, glide: 0.8, q: 5, peak: 0.09, attack: 0.1, decay: 0.7 });
};

/** Ignition crack and backblast, then the motor pulling away. */
export const missileLaunch = size => k => {
  if (k.sample?.('missile-launch', { size })) return;
  SHOTS.rocket(size)(k);
  const p = pitchOf(size) * k.rnd(0.94, 1.06);
  k.noise({ type: 'highpass', f: 3100, peak: 0.34, decay: 0.07 });
  k.noise({ at: 0.015, type: 'lowpass', f: 1600, f1: 180, q: 0.7, peak: 0.38, decay: 0.42 });
  k.tone({ at: 0.06, type: 'sawtooth', f: 110 * p, f1: 290 * p, glide: 0.7, peak: 0.06, attack: 0.15, decay: 0.7 });
};

// ---------------------------------------------------------------- stomps
/** A foot or a falling body hitting the ground with `radius` metres of effect. */
export const stompBoom = radius => k => {
  const w = clamp(radius / 6, 0.35, 1.8), loud = Math.min(1.2, 0.55 + 0.4 * w);
  if (k.sample?.('stomp-boom', { rate: w ** -0.39, gain: loud })) return;
  const long = 0.55 + 0.85 * w;
  k.tone({ f: 92 / Math.sqrt(w), f1: 22, peak: 0.72 * loud, attack: 0.005, decay: long });
  k.noise({ type: 'lowpass', f: 620, f1: 70, q: 0.7, peak: 0.58 * loud, attack: 0.008, decay: long * 0.9 });
  k.noise({ type: 'bandpass', f: 1500, f1: 330, q: 0.9, peak: 0.3 * loud, decay: 0.14 + 0.1 * w });
  // Clods and stones coming back down.
  const stones = Math.round(3 + 4 * w);
  for (let i = 0; i < stones; i++) {
    k.tone({ at: k.rnd(0.18, 0.45 + 0.6 * w), type: 'triangle', f: k.rnd(140, 330), f1: k.rnd(55, 110), peak: k.rnd(0.07, 0.17) * loud, decay: k.rnd(0.06, 0.15) });
  }
  if (w >= 1.2) k.noise({ at: 0.1, type: 'lowpass', f: 260, f1: 55, q: 0.6, peak: 0.34, attack: 0.12, hold: 0.3, decay: 1.6 * w });
};

// ---------------------------------------------------------------- war damage
/**
 * A stage of a war-damage piece coming down. weight 1: a cut wall or floor gives way, 2: the piece
 * collapses; `topple` puts the creak first and the landing last.
 */
export const warRumble = (weight, topple) => k => {
  const heavy = weight >= 2, lead = topple ? 1.1 : 0;
  if (k.sample?.(topple ? 'war-topple' : heavy ? 'war-collapse' : 'war-cut', { gain: heavy ? 1 : 0.8 })) return;
  if (topple) {
    const out = k.filter('lowpass', 760, 4);
    const osc = k.tone({ dest: out, type: 'sawtooth', f: 118, f1: 54, glide: 1.5, peak: 0.24, attack: 0.35, hold: 0.55, decay: 0.7 });
    k.lfo(osc.frequency, { dur: 1.6, rate: 4.3, depth: 13 });
    for (let i = 0; i < 5; i++) k.noise({ at: k.rnd(0.1, 1.2), type: 'bandpass', f: k.rnd(900, 2300), q: 2.2, peak: k.rnd(0.16, 0.32), decay: k.rnd(0.04, 0.1) });
  }
  const long = heavy ? 3.4 : 1.9, loud = heavy ? 1 : 0.68;
  k.tone({ at: lead, f: 68, f1: 18, peak: 0.6 * loud, attack: 0.08, hold: heavy ? 0.7 : 0.25, decay: long });
  const body = k.noise({ at: lead, type: 'lowpass', f: heavy ? 520 : 720, f1: 65, q: 0.6, peak: 0.55 * loud, attack: 0.06, hold: heavy ? 0.9 : 0.3, decay: long });
  k.lfo(body.filter.frequency, { at: lead, dur: long, rate: 5.5, depth: 90 });
  k.noise({ at: lead, type: 'bandpass', f: 1450, f1: 420, q: 0.8, peak: 0.36 * loud, decay: heavy ? 0.9 : 0.55 });
  const stones = heavy ? 16 : 8;
  for (let i = 0; i < stones; i++) {
    k.tone({ at: lead + 0.15 + Math.pow(k.random(), 1.5) * long * 0.75, type: 'triangle', f: k.rnd(110, 320), f1: k.rnd(45, 100), peak: k.rnd(0.1, 0.26) * loud, decay: k.rnd(0.07, 0.2) });
  }
  if (topple) {
    // The mass hits the ground beside its footing.
    k.tone({ at: lead + 0.95, f: 105, f1: 21, peak: 0.8, attack: 0.008, decay: 2.2 });
    k.noise({ at: lead + 0.95, type: 'lowpass', f: 1050, f1: 90, q: 0.6, peak: 0.58, attack: 0.015, decay: 1.8 });
  }
  k.noise({ at: lead + 0.8, type: 'highpass', f: 3100, peak: 0.06 * loud, attack: 0.5, decay: long * 0.8 });
};

// ---------------------------------------------------------------- outposts
/** A fabricator overloading: the core winds up for `seconds` while charges cook off along its walls. */
export const outpostCharge = seconds => k => {
  const dur = clamp(seconds, 0.6, 6);
  if (k.sample?.('outpost-charge', { seconds: dur })) return;
  const out = k.filter('lowpass', 500, 2.4);
  out.frequency.setValueAtTime(500, k.t0);
  out.frequency.exponentialRampToValueAtTime(5200, k.t0 + dur);
  for (const detune of [-9, 12]) {
    const osc = k.tone({ dest: out, type: 'sawtooth', f: 58, f1: 540, glide: dur, peak: 0.17, attack: dur * 0.94, decay: dur * 0.06, detune });
    k.lfo(osc.frequency, { dur, rate: 13, depth: 24 });
  }
  k.tone({ f: 34, f1: 72, glide: dur, peak: 0.34, attack: dur * 0.94, decay: dur * 0.06 });
  k.noise({ type: 'bandpass', f: 320, f1: 5200, glide: dur, q: 3, peak: 0.2, attack: dur * 0.94, decay: dur * 0.06 });
  for (let share = 0.12; share < 0.9; share += 0.155) {
    const at = dur * share;
    k.noise({ at, type: 'bandpass', f: k.rnd(900, 1900), f1: 240, q: 0.9, peak: 0.34 + share * 0.2, decay: 0.24 });
    k.tone({ at, f: k.rnd(120, 165), f1: 38, peak: 0.34 + share * 0.2, decay: 0.3 });
  }
};

/** The main charge and what follows: the kiln bursts, pipes and plate come down, stores cook off. */
export const outpostCollapse = () => k => {
  if (k.sample?.('outpost-collapse')) return;
  k.noise({ type: 'highpass', f: 2300, peak: 0.42, decay: 0.3 });
  k.tone({ f: 88, f1: 17, peak: 0.85, attack: 0.006, hold: 0.35, decay: 3.8 });
  k.noise({ type: 'lowpass', f: 1300, f1: 70, q: 0.6, peak: 0.7, attack: 0.015, hold: 0.7, decay: 3.6 });
  for (const at of [0.35, 0.75, 1.2, 1.75]) {
    k.tone({ at, f: k.rnd(105, 145), f1: 30, peak: k.rnd(0.3, 0.46), decay: 0.6 });
    k.noise({ at, type: 'bandpass', f: k.rnd(800, 1500), f1: 210, q: 0.8, peak: k.rnd(0.24, 0.38), decay: 0.45 });
  }
  for (let i = 0; i < 10; i++) {
    k.tone({ at: 0.45 + Math.pow(k.random(), 1.4) * 2.6, type: 'triangle', f: k.rnd(340, 1400), f1: k.rnd(240, 620), peak: k.rnd(0.06, 0.15), decay: k.rnd(0.15, 0.6) });
  }
  // An organ pipe strikes the ground and rings out.
  bell(k, 131, 0.3, 3.4, 1.35);
  k.noise({ at: 1.1, type: 'highpass', f: 3000, peak: 0.06, attack: 0.6, decay: 2.8 });
};
