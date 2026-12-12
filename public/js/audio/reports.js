// Procedural firearm report graphs. The caller owns output voice lifetime and
// injects the primitive builders; this module never owns an AudioContext.

import { releaseQuarry } from './quarry.js';
import { MINIGUN_REPORT } from './minigun-motor.js';

// One audible identity per weapon. Sample gain compensates the measured source
// peaks, playback rate follows cadence/weight, and layerGain keeps the synthetic
// transient/mechanics audible without doubling the full report.
const FIRE_REPORT_PROFILES = Object.freeze({
  rifle: Object.freeze({ lifetime: .36, sampleGain: .94, sampleRate: 1, layerGain: .26 }),
  smg: Object.freeze({ lifetime: .23, sampleGain: .94, sampleRate: 1, layerGain: .25 }),
  shotgun: Object.freeze({ lifetime: .83, sampleGain: .98, sampleRate: 1, layerGain: .29 }),
  sniper: Object.freeze({ lifetime: 1.36, sampleGain: .98, sampleRate: 1, layerGain: .27 }),
  kraber: Object.freeze({ lifetime: 1.43, sampleGain: 1, sampleRate: 1, layerGain: .32 }),
  lmg: Object.freeze({ lifetime: .48, sampleGain: .96, sampleRate: 1, layerGain: .28 }),
  minigun: Object.freeze({
    lifetime: MINIGUN_REPORT.lifetime, sampleGain: MINIGUN_REPORT.gain,
    sampleRate: MINIGUN_REPORT.rate, layerGain: MINIGUN_REPORT.layerGain,
  }),
  revolver: Object.freeze({ lifetime: .85, sampleGain: .94, sampleRate: 1, layerGain: .27 }),
  longarc: Object.freeze({ lifetime: .45, sampleGain: .99, sampleRate: 1, layerGain: .24 }),
  lance: Object.freeze({ lifetime: .73, sampleGain: 1.05, sampleRate: 1.04, layerGain: .21 }),
  chargerifle: Object.freeze({ lifetime: .96, sampleGain: 1, sampleRate: 1, layerGain: .23 }),
  stinger: Object.freeze({ lifetime: .95, sampleGain: .92, sampleRate: 1, layerGain: .22 }),
  archer: Object.freeze({ lifetime: 1.15, sampleGain: 1, sampleRate: 1, layerGain: .23 }),
  knife: Object.freeze({
    lifetime: 0.4, sampleGain: 0.55, sampleRate: 1, layerGain: 0,
  }),
  flamethrower: Object.freeze({ lifetime: 0.5, sampleGain: 1, sampleRate: 1, layerGain: 1 }),
  rocket: Object.freeze({
    lifetime: 1.6, sampleGain: 0.99, sampleRate: 0.9, layerGain: 0.18,
  }),
  // A light throw, not a discharge: short, quiet layer and no low boom.
  glaive: Object.freeze({
    lifetime: .66, sampleGain: .79, sampleRate: .96, layerGain: .27,
  }),
  // SB-1 SUDSBLASTER: a squeeze and a bloop, not a discharge; the Big Bubble deepens it.
  bubble: Object.freeze({
    lifetime: .64, sampleGain: .92, sampleRate: 1, layerGain: .41,
  }),
  quarry: Object.freeze({
    lifetime: 0.68, sampleGain: 0.92, sampleRate: 1, layerGain: 0.27,
  }),
  thunderbolt: Object.freeze({
    lifetime: 0.85, sampleGain: 1, sampleRate: 1, layerGain: 0.3,
  }),
  // SP-2 DOPPLER: the recording already holds both reports of the doublet.
  doppler: Object.freeze({
    lifetime: 0.82, sampleGain: 0.82, sampleRate: 1, layerGain: 0.2,
  }),
});

export function fireReportProfile(key) {
  return FIRE_REPORT_PROFILES[key] || FIRE_REPORT_PROFILES.rifle;
}

// The recording is a full discharge. Early release must reduce the recorded
// layer as well as the procedural voice, including remote positional shots.
export function fireSampleProfile(key, charge = 1) {
  const profile = fireReportProfile(key);
  const held = Math.max(0, Math.min(1, Number.isFinite(charge) ? charge : 1));
  const strength = key === 'longarc' ? 0.16 + 0.84 * held * held
    : key === 'lance' || key === 'chargerifle' ? 0.45 + 0.55 * held : 1;
  const rate = key === 'bubble' ? 1.11 - .40 * held ** 2 : profile.sampleRate;
  return { gain: profile.sampleGain * strength, rate };
}

/** Gap between the two reports of an SP-2 doublet (WEAPONS.doppler.doublet.gapMs). */
const DOPPLER_GAP_S = 0.033;

/**
 * SP-2 DOPPLER: two pressure fronts `DOPPLER_GAP_S` apart (the second a shade lower,
 * fired with the unit already moving), then the unit meeting its buffer and running home.
 * `rounds` 1 is the magazine's last odd round: one report, a short stroke.
 */
export function shotDoppler(out, primitives, rounds = 2, includeMechanics = true) {
  const t0 = primitives.nowT();
  const reports = rounds >= 2 ? 2 : 1;
  for (let index = 0; index < reports; index++) {
    const at = t0 + index * DOPPLER_GAP_S;
    const drop = index ? 0.93 : 1;
    primitives.hiss(out, { t0: at, filter: 'highpass', f: 2500, q: .68, dec: .049, g: .41 });
    primitives.hiss(out, { t0: at + .002, f: 950 * drop, sweepTo: 250, sweepMs: .054, q: .73,
      rate: primitives.rnd(.94, 1.06), dec: .146, g: .68 });
    primitives.tone(out, { t0: at, f0: 127 * drop, f1: 49, dec: .13, g: .38, att: .001 });
  }
  primitives.hiss(out, { t0: t0 + .029, f: 490, q: .68, att: .029, dec: .43, g: .46 });
  if (!includeMechanics) return;
  const buffer = t0 + (reports === 2 ? 0.047 : 0.018);
  primitives.tone(out, { t0: buffer, type: 'triangle', f0: 310, f1: 150, dec: 0.045, g: 0.12 });
  primitives.hiss(out, { t0: buffer, filter: 'bandpass', f: 1500, q: 2.2, dec: 0.03, g: 0.14 });
  primitives.hiss(out, { t0: buffer + .118, filter: 'bandpass', f: 2410, q: 1.2, dec: .038, g: .13 });
}

// Body centre, air cutoff, envelope length and time of the return contact.
// Only the light air edge and action sit on a decoded take. Manual cycles
// have their own rig callbacks and must never be baked into the release.
const ACTION = Object.freeze({
  smg: [163, 4850, .13, .042],
  rifle: [120, 3300, .21, .066],
  lmg: [86, 2070, .27, .053],
  revolver: [112, 1950, .4, .078],
  shotgun: [73, 960, .47, 0],
  sniper: [82, 2460, .59, 0],
  kraber: [58, 1580, .68, 0],
});

function ballisticReport(key, out, p, sampled) {
  const [hz, band, decay, contact] = ACTION[key] || ACTION.rifle;
  const t0 = p.nowT();
  const pitch = p.rnd(.955, 1.045);
  p.hiss(out, { t0, filter: 'highpass', f: band * pitch, q: .7, rate: pitch, dec: .029, g: .37 });
  p.hiss(out, { t0: t0 + .004, filter: 'bandpass', f: band * .42, q: .63, sweepTo: hz * 2.6,
    sweepMs: decay * .35, rate: pitch, att: .003, dec: decay, g: .64 });
  if (contact) p.hiss(out, { t0: t0 + contact, f: 1.32 * band * pitch, q: 1.9, att: .001,
    dec: .03, g: key === 'lmg' ? .42 : .29 });
  if (sampled) return;
  p.tone(out, { t0: t0 + .002, f0: hz * 1.43, f1: hz * .53, att: .001, dec: decay * .7, g: .46 });
  p.hiss(out, { t0: t0 + .006, f: hz * 2, q: .58, att: .006, dec: decay * 1.27, g: 1.27 });
  p.hiss(out, { t0: t0 + .02, f: band * .32, q: .85, att: .012, dec: decay, g: .46 });
}

// echoIn is the engine-owned persistent echo input. addCleanup is the narrow
// VoicePool cleanup capability; neither owner object crosses this seam.
export function sendEcho(out, primitives, gain, echoIn, addCleanup, cleanupOwner = out) {
  if (!echoIn) return;
  const send = primitives.createGain();
  send.gain.value = gain;
  out.connect(send).connect(echoIn);
  addCleanup(cleanupOwner, () => send.disconnect());
}

/** LONGARC repeats every 200 ms. The bank settles before the next pulse. */
export function shotLongarc(out, p, charge = 1) {
  const held = Math.max(0, Math.min(1, Number.isFinite(charge) ? charge : 1));
  const strength = .16 + .84 * held ** 2;
  const t0 = p.nowT();
  p.hiss(out, { t0, f: 3700, q: 1.3, sweepTo: 620, sweepMs: .054, dec: .122, g: .65 * strength });
  p.tone(out, { t0, f0: 163, f1: 76, att: .001, dec: .147, g: .4 * strength });
  p.hiss(out, { t0: t0 + .017, f: 415, q: .6, att: .005, dec: .192, g: .56 * strength });
  p.tone(out, { t0: t0 + .025, f0: 710, f1: 455, att: .002, dec: .074, g: .071 * strength });
}

/** The front dissipates first, leaving a slower, lower turbulent rush. */
export function shotRocket(out, p, key = 'rocket') {
  const t0 = p.nowT();
  const weight = key === 'stinger' ? .72 : key === 'archer' ? 1.24 : 1;
  p.hiss(out, { t0, filter: 'highpass', f: 2640, q: .6, dec: .043, g: .38 });
  p.tone(out, { t0, f0: 106 / weight, f1: 42, dec: .33 * weight, g: .55, att: .002 });
  p.hiss(out, { t0: t0 + .006, f: 760 / weight, sweepTo: 220, sweepMs: .3,
    q: .65, att: .009, dec: .55 * weight, g: .83 });
  p.hiss(out, { t0: t0 + .039, f: 1860 / weight, sweepTo: 875, sweepMs: .28,
    q: .78, att: .038, dec: .56 * weight, g: .36 });
}

/** TB-4 release: capacitor snap, resonant orb pulse and a decaying electric trail. */
export function shotThunderbolt(out, primitives) {
  const t0 = primitives.nowT();
  primitives.hiss(out, {
    t0, filter: 'bandpass', f: 4700, sweepTo: 1400, sweepMs: 0.055,
    q: 2.2, dec: 0.065, g: 0.34,
  });
  primitives.tone(out, {
    t0, type: 'triangle', f0: 760, f1: 2100, att: 0.002, dec: 0.045, g: 0.14,
  });
  // The low, rounded body belongs to an energy sphere leaving the cage.
  primitives.tone(out, {
    t0: t0 + 0.018, type: 'sine', f0: 190, f1: 62, att: 0.006, dec: 0.38, g: 0.46,
  });
  primitives.tone(out, {
    t0: t0 + 0.028, type: 'sine', f0: 910, f1: 185, att: 0.012, dec: 0.56, g: 0.17,
  });
  primitives.hiss(out, {
    t0: t0 + 0.045, filter: 'bandpass', f: 2600, sweepTo: 520,
    sweepMs: 0.52, q: 3.8, att: 0.02, dec: 0.58, g: 0.14,
  });
  // Separate sparks keep the tail granular instead of sounding like rocket exhaust.
  [0.075, 0.14, 0.235, 0.36].forEach((delay, index) => {
    primitives.hiss(out, {
      t0: t0 + delay, filter: 'bandpass', f: 5700 - index * 850,
      q: 3.2, dec: 0.018 + index * 0.005, g: 0.14 * 0.7 ** index,
    });
  });
}

/** GV-4 RIPTIDE throw: a pneumatic spindle puff, a rising blade whoosh and a thin steel tick. */
export function shotGlaive(out, primitives) {
  const t0 = primitives.nowT();
  primitives.tone(out, {
    t0, type: 'sine', f0: 150, f1: 70, att: 0.001, dec: 0.07, g: 0.34,
  });
  primitives.hiss(out, {
    t0, filter: 'bandpass', f: 700, sweepTo: 2200, sweepMs: 0.2, q: 1.3, att: 0.02, dec: 0.2, g: 0.36,
  });
  primitives.tone(out, {
    t0: t0 + 0.012, type: 'triangle', f0: 3150, f1: 2900, dec: 0.06, g: 0.08,
  });
}

/**
 * SB-1 SUDSBLASTER release: a bulb squeak, an air push through the nozzle and the soap
 * "bloop" as the film lets go. `charge` (0..1) bends the bloop into a deep Big-Bubble
 * "bwomp" with a low release thump.
 */
export function shotBubble(out, primitives, charge = 0) {
  const r = primitives.rnd(0.94, 1.08);
  const m = Math.max(0, Math.min(1, Number(charge) || 0)) ** 2;
  const t0 = primitives.nowT();
  primitives.tone(out, { t0, type: 'triangle', f0: 1900 * r, f1: 2600 * r, att: 0.002, dec: 0.035, g: 0.05 });
  primitives.hiss(out, {
    t0, filter: 'bandpass', f: 900, sweepTo: 2600, sweepMs: 0.06, q: 1.6, att: 0.004, dec: 0.07 + 0.1 * m, g: 0.22,
  });
  primitives.tone(out, {
    t0: t0 + 0.03, type: 'sine', f0: (320 - 140 * m) * r, f1: (900 - 380 * m) * r,
    att: 0.004, dec: 0.075 + 0.065 * m, g: 0.38,
  });
  primitives.tone(out, { t0: t0 + 0.036, type: 'sine', f0: 640 * r, f1: 1500 * r, dec: 0.05, g: 0.12 * (1 - m) });
  primitives.hiss(out, { t0: t0 + 0.05, filter: 'lowpass', f: 1400, sweepTo: 500, dec: 0.12 + 0.1 * m, g: 0.1 });
  if (m > 0.5) primitives.tone(out, { t0, type: 'sine', f0: 140, f1: 90, dec: 0.09, g: 0.2 * m });
}

/**
 * SB-1 SUDSBLASTER pop: the film snaps (a rising sine), tears ("tss"), a tiny thump and a
 * spritz of droplets. `big` adds a splash and three droplet blips; `child` (Foam-party
 * minis) plays higher and quieter, so a burst reads "pip-pip-pip".
 */
export function bubblePop(out, primitives, { big = false, child = false } = {}) {
  const q = primitives.rnd(0.85, 1.2) * (child ? 1.5 : 1);
  const k = child ? 0.5 : 1;
  const t0 = primitives.nowT();
  primitives.tone(out, { t0, type: 'sine', f0: 700 * q, f1: 1900 * q, att: 0.001, dec: 0.045, g: 0.42 * k });
  primitives.hiss(out, { t0, filter: 'highpass', f: 3000, att: 0.0005, dec: 0.025, g: 0.35 * k });
  primitives.tone(out, { t0, type: 'sine', f0: 180, f1: 110, dec: 0.06, g: 0.18 * k });
  primitives.hiss(out, { t0: t0 + 0.01, filter: 'bandpass', f: 5200, q: 2, dec: 0.14, g: 0.06 * k });
  if (!big) return;
  primitives.hiss(out, { t0: t0 + 0.01, filter: 'lowpass', f: 900, dec: 0.2, g: 0.25 });
  for (let i = 0; i < 3; i++) {
    const f = primitives.rnd(2000, 4000);
    primitives.tone(out, { t0: t0 + 0.06 + i * 0.04, type: 'sine', f0: f, f1: f * 1.3, dec: 0.03, g: 0.09 });
  }
}

// Voice lifetime (seconds) of each RIPTIDE disc event cue rendered below.
export const GLAIVE_CUES = Object.freeze({
  bounce: 0.35, slice: 0.3, return: 0.45, catch: 0.7, embed: 0.8, pickup: 0.45, fizzle: 0.4,
});

/**
 * Render one RIPTIDE disc event. `cue` is a GLAIVE_CUES key:
 * - bounce: wall tink plus a stone chip;
 * - slice: blade through a body (`head` adds a bright ring);
 * - return: the local "vwomp" as the disc turns home;
 * - catch: the horns clack shut and the disc rings on the spindle;
 * - embed: a heavy thunk with a short wobble as the disc bites into a wall;
 * - pickup: a steel "shlink" as a walked-over disc snaps back into the cassette;
 * - fizzle: a lifetime expiry, a dull falling ring without impact.
 */
export function renderGlaiveCue(cue, out, primitives, { head = false } = {}) {
  const t0 = primitives.nowT();
  if (cue === 'bounce') {
    primitives.tone(out, { t0, type: 'triangle', f0: 3600, f1: 3300, dec: 0.08, g: 0.2 });
    primitives.tone(out, { t0, type: 'sine', f0: 5150, detune: 9, dec: 0.05, g: 0.08 });
    primitives.hiss(out, { t0, filter: 'bandpass', f: 1500, q: 1.2, dec: 0.05, g: 0.34 });
    primitives.hiss(out, { t0: t0 + 0.02, filter: 'highpass', f: 2600, q: 0.7, dec: 0.08, g: 0.12 });
  } else if (cue === 'slice') {
    primitives.hiss(out, {
      t0, filter: 'bandpass', f: 2600, sweepTo: 900, sweepMs: 0.08, q: 1.6, dec: 0.09, g: 0.36,
    });
    primitives.tone(out, { t0, type: 'sine', f0: 160, f1: 80, att: 0.001, dec: 0.05, g: 0.22 });
    if (head) {
      primitives.tone(out, { t0: t0 + 0.004, type: 'sine', f0: 4200, f1: 4050, dec: 0.22, g: 0.1 });
      primitives.tone(out, { t0: t0 + 0.004, type: 'sine', f0: 6300, detune: 7, dec: 0.14, g: 0.05 });
    }
  } else if (cue === 'return') {
    primitives.tone(out, { t0, f0: 453, f1: 293, att: .009, dec: .16, g: .056 });
    primitives.hiss(out, {
      t0, filter: 'bandpass', f: 2400, sweepTo: 520, sweepMs: 0.22, q: 2.2, att: 0.02, dec: 0.24, g: 0.22,
    });
  } else if (cue === 'catch') {
    primitives.hiss(out, { t0: t0 + .013, f: 1190, q: .74, dec: .048, g: .29 });
    primitives.hiss(out, { t0, filter: 'bandpass', f: 2100, q: 4, dec: 0.03, g: 0.3 });
    primitives.tone(out, { t0: t0 + 0.004, type: 'sine', f0: 92, f1: 55, att: 0.001, dec: 0.06, g: 0.3 });
    [2870, 4380, 6130].forEach((hz, index) => primitives.tone(out, {
      t0: t0 + .01, f0: hz, detune: 4 * index, dec: .31 - index * .07, g: .039 - index * .01,
    }));
  } else if (cue === 'embed') {
    primitives.tone(out, { t0, type: 'sine', f0: 120, f1: 48, att: 0.001, dec: 0.12, g: 0.46 });
    primitives.hiss(out, { t0, filter: 'lowpass', f: 1100, q: 0.8, dec: 0.07, g: 0.42 });
    // Wobble: a decaying ring whose repeated taps read as the disc quivering.
    for (let i = 0; i < 5; i++) {
      primitives.tone(out, {
        t0: t0 + 0.05 + i * 0.045, type: 'triangle', f0: 1900 - i * 60, dec: 0.04, g: 0.07 * 0.72 ** i,
      });
    }
  } else if (cue === 'pickup') {
    primitives.hiss(out, {
      t0, filter: 'bandpass', f: 1800, sweepTo: 5200, sweepMs: 0.12, q: 2.4, att: 0.01, dec: 0.13, g: 0.24,
    });
    primitives.tone(out, { t0: t0 + 0.11, type: 'sine', f0: 3400, f1: 3280, dec: 0.2, g: 0.08 });
    primitives.hiss(out, { t0: t0 + .11, f: 1040, q: 1.15, dec: .032, g: .25 });
  } else if (cue === 'fizzle') {
    primitives.tone(out, { t0, type: 'sine', f0: 2870, f1: 1100, dec: 0.3, g: 0.06 });
    primitives.hiss(out, { t0, filter: 'bandpass', f: 1400, sweepTo: 400, sweepMs: 0.3, q: 1.4, dec: 0.3, g: 0.12 });
  } else return false;
  return true;
}

/** Chain-arc zap: a short electric crackle between two bodies. */
export function arcZap(out, primitives) {
  const t0 = primitives.nowT();
  primitives.hiss(out, {
    t0, filter: 'bandpass', f: 5200, sweepTo: 1800, sweepMs: 0.1, q: 2.4, dec: 0.12, g: 0.4,
  });
  for (const delay of [.006, .021, .049]) primitives.hiss(out, {
    t0: t0 + delay * primitives.rnd(.85, 1.16), f: primitives.rnd(2200, 5450),
    q: 1.33, dec: .022, g: .29,
  });
  primitives.tone(out, { t0: t0 + .011, f0: 185, f1: 80, dec: .124, g: .21, att: .001 });
}

/** VOLTLANCE shears sharply. LONGBOW has a heavier, delayed ceramic ring. */
export function shotLance(out, p, charge = 1, heavy = false) {
  const held = Math.max(0, Math.min(1, Number.isFinite(charge) ? charge : 1));
  const level = .45 + .55 * held;
  const t0 = p.nowT(), edge = heavy ? 3120 : 5100;
  p.hiss(out, { t0, filter: 'highpass', f: edge, q: .62, dec: .032, g: .54 * level });
  p.hiss(out, { t0, filter: 'bandpass', f: edge, sweepTo: 870, sweepMs: .094,
    q: 1.4, dec: .23, g: .66 * level });
  p.tone(out, { t0, f0: heavy ? 98 : 148, f1: 58, att: .002, dec: heavy ? .38 : .16, g: .49 * level });
  p.hiss(out, { t0: t0 + .009, f: heavy ? 470 : 810, q: .68, att: .01, dec: .33, g: .63 * level });
  p.tone(out, { t0: t0 + .018, f0: heavy ? 812 : 1267, f1: heavy ? 784 : 1110,
    dec: heavy ? .27 : .13, g: .102 * level });
  for (const delay of [.009, .032, heavy ? .11 : .067]) {
    p.hiss(out, { t0: t0 + delay, f: p.rnd(2700, 6200), dec: .017, g: .19 * level });
  }
}

/**
 * Air-only fallback. A missed swing never contains an impact or an attack tick.
 */
export function shotKnife(out, primitives) {
  const t0 = primitives.nowT();
  primitives.hiss(out, {
    t0, filter: 'bandpass', f: 900, q: 0.55, att: 0.045, dec: 0.15, g: 0.27,
  });
}

/** Render the weapon-specific synthetic transient and mechanical tail. */
export function renderFireReport(
  key,
  out,
  primitives,
  echoIn,
  addCleanup,
  cleanupOwner = out,
  { includeMechanics = true, charge = 1, rounds = 2, sampled = false, block = 0 } = {},
) {
  if (key === 'flamethrower') {
    primitives.hiss(out, { filter: 'lowpass', f: 1800, sweepTo: 450, sweepMs: 0.3, dec: 0.32, att: 0.025, g: 0.6 });
    primitives.tone(out, { type: 'sine', f0: 75, f1: 40, dec: 0.25, att: 0.02, g: 0.2 });
  } else if (key === 'sniper' || key === 'kraber') {
    ballisticReport(key, out, primitives, sampled);
    sendEcho(out, primitives, .29, echoIn, addCleanup, cleanupOwner);
  }
  else if (key === 'longarc') shotLongarc(out, primitives, charge);
  else if (key === 'lance' || key === 'chargerifle') shotLance(out, primitives, charge, key === 'chargerifle');
  else if (key === 'knife') shotKnife(out, primitives);
  else if (key === 'rocket' || key === 'stinger' || key === 'archer') shotRocket(out, primitives, key);
  else if (key === 'quarry') releaseQuarry(out, primitives, block, sampled);
  else if (key === 'thunderbolt') shotThunderbolt(out, primitives);
  else if (key === 'glaive') shotGlaive(out, primitives);
  else if (key === 'bubble') shotBubble(out, primitives, charge);
  else if (key === 'doppler') shotDoppler(out, primitives, rounds, includeMechanics);
  else ballisticReport(key, out, primitives, sampled);
}
