// Short, bounded layers on the same spatial output as the collapse recordings.
export const STRUCTURE_GROAN = Object.freeze({
  wood: Object.freeze({ f: 92, res: 4.2, q: 5, tickF: 1180, rubF: 470, weight: .78 }),
  stone: Object.freeze({ tickF: 2010, rubF: 295, weight: 1 }),
  metal: Object.freeze({ f: 138, res: 5.5, q: 8, tickF: 3020, rubF: 910, weight: .87 }),
  glass: Object.freeze({ tickF: 4980, rubF: 1860, weight: .38 }),
});

/** A beam sticks, bends and slips. Gate its resonance with the same uneven
 * pulses as the cracks. Masonry and glass only grind or chip under load. */
export function renderStructureGroan(output, voice, addCleanup,
  { seconds = .45, material = 'stone', size = .3, gain = 1 } = {}) {
  if (!(gain > 0) || !Number.isFinite(gain)) return;
  const shape = STRUCTURE_GROAN[material] || STRUCTURE_GROAN.stone;
  const t0 = voice.nowT();
  const mass = Math.max(.01, Math.min(1, Number.isFinite(size) ? size : .3));
  const dur = Math.max(.15, Math.min(3, Number.isFinite(seconds) ? seconds : .45));
  const strength = gain * (.62 + .5 * mass);
  const slips = Math.min(18, Math.round(3 + 5 * mass + dur * 6));
  let bend;
  if (shape.f) {
    const hz = shape.f * (1.15 - .35 * mass) * voice.rnd(.96, 1.04);
    const osc = voice.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(hz, t0);
    osc.frequency.exponentialRampToValueAtTime(hz * .78, t0 + dur);
    const band = voice.biquad('bandpass', hz * shape.res, shape.q);
    band.frequency.setValueAtTime(hz * shape.res, t0);
    band.frequency.exponentialRampToValueAtTime(hz * shape.res * .67, t0 + dur);
    const level = voice.createGain();
    bend = level.gain;
    bend.setValueAtTime(.0001, t0);
    osc.connect(band).connect(level).connect(output);
    osc.start(t0);
    osc.stop(t0 + dur + .4);
    addCleanup(output, () => {
      try { osc.stop(); } catch {}
      osc.disconnect(); band.disconnect(); level.disconnect();
    });
  }
  // The gaps shorten toward the release, with jitter bounded inside each gap.
  const moment = k => t0 + dur * (1 - (1 - k) ** 1.47);
  for (let i = 0; i < slips; i++) {
    const k = i / slips;
    const at = moment((i + voice.rnd(.04, .4)) / slips);
    const gap = moment((i + 1) / slips) - at;
    const level = strength * (.42 + .65 * k) * voice.rnd(.7, 1.15);
    if (bend) {
      bend.linearRampToValueAtTime(.115 * level, at + gap * .22);
      bend.exponentialRampToValueAtTime(.007 * level, at + gap);
    }
    voice.hiss(output, { t0: at, f: shape.tickF * voice.rnd(.68, 1.22), q: 1.13,
      att: .0015, dec: voice.rnd(.036, .107), g: .27 * level });
    if (i % 3 === 0) {
      voice.hiss(output, { t0: at, f: shape.rubF * voice.rnd(.84, 1.15),
        q: .73, att: .035, dec: .38, g: .45 * level });
    }
  }
  bend?.exponentialRampToValueAtTime(.0001, t0 + dur + .15);
}

/** Light fragments scatter quickly. A heavy landing also excites a low
 * resonance and a slower, broader roll as the weight settles. */
export function renderStructureThump(output, voice,
  { size = .5, hard = .6, material = 'stone', gain = 1, delay = 0 } = {}) {
  const t0 = voice.nowT(delay);
  const shape = STRUCTURE_GROAN[material] || STRUCTURE_GROAN.stone;
  const mass = Math.min(1.6, Math.max(.1, size));
  const level = gain * (.5 + .5 * hard);
  const weight = level * shape.weight * (.37 + .46 * mass);
  if (mass > .28) {
    voice.tone(output, { t0, f0: (95 - 28 * Math.min(mass, 1)) * voice.rnd(.94, 1.06),
      f1: 34, att: .006, dec: .25 + .26 * mass, g: .29 * weight });
    voice.hiss(output, { t0: t0 + voice.rnd(.032, .075), f: 295, sweepTo: 96, sweepMs: .31,
      q: .62, att: .047, dec: .52 + .56 * mass, g: .93 * weight });
  }
  voice.hiss(output, { t0, filter: 'lowpass', f: 510 + 510 * hard, sweepTo: 175,
    sweepMs: .18 + .1 * mass, q: .6, att: .004, dec: .25 + .44 * mass, g: .95 * weight });
  const count = Math.round(2 + 5 * Math.min(1, mass));
  let at = t0;
  for (let i = 0; i < count; i++) {
    at += voice.rnd(.027, .083) * (1.12 - i / count * .57);
    voice.hiss(output, { t0: at, f: shape.tickF * voice.rnd(.49, 1.23),
      q: 1.25, att: .002, dec: voice.rnd(.055, .134), g: .2 * level * (1 - i / count) });
  }
}
