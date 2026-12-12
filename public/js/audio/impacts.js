// Short contacts. Only unloaded material banks need a complete synthetic hit.
// The same profiles also supply a quiet edge to a recorded wall strike.
export const IMPACT_PARAMS = Object.freeze({
  stone: { f: 1050, q: 1.1, dec: .115, knock: 235, grit: 2850 },
  wood: { f: 620, q: 1.4, dec: .135, knock: 155, grit: 1460 },
  metal: { f: 2200, q: 1.25, dec: .08 },
  glass: { f: 4730, q: 1.4, dec: .085 },
  grass: { f: 1800, q: .6, dec: .155, grit: 3220 },
  gravel: { f: 1350, q: .8, dec: .125, grit: 2600 },
  sand: { f: 960, q: .45, dec: .18, grit: 2400 },
  cloth: { f: 425, q: .6, dec: .14 },
  water: { f: 850, q: .8, dec: .24, grit: 3700 },
  flesh: { f: 380, q: .75, dec: .1, knock: 127, cap: .45 },
});

// Skip the body of each fracture. The offset finds splinters and loose
// grit already in the recordings. A high-pass leaves room for the hit.
const CHIPS = Object.freeze({
  wood: { hp: 365, gain: .5, offset: [.017, .041], rate: [.87, 1.08] },
  stone: { hp: 510, gain: .53, offset: [.048, .095], rate: [.92, 1.22] },
  rubble: { hp: 310, gain: .46, offset: [.056, .116], rate: [.9, 1.1] },
  metal: { hp: 410, gain: .21, offset: [.022, .067], rate: [.95, 1.22] },
  glass: { hp: 1380, gain: .15, offset: [.068, .135], rate: [.88, 1.08] },
  earth: { hp: 510, gain: .18, offset: [.031, .063], rate: [.84, 1.08] },
});

export function renderChips(out, voice, samples, addCleanup, material, slot, strength) {
  const shape = CHIPS[material];
  if (!shape || !samples.getBuffer(slot)) return;
  const delay = voice.rnd(.004, material === 'wood' ? .012 : .022);
  const at = voice.nowT(delay);
  const filter = voice.biquad('highpass', shape.hp, .67);
  const level = voice.createGain();
  // Fade both cut points, especially when starting inside a loud transient.
  level.gain.value = 0;
  level.gain.setValueAtTime(0, at);
  level.gain.linearRampToValueAtTime(shape.gain * strength, at + .003);
  level.gain.setValueAtTime(shape.gain * strength, at + .05);
  level.gain.linearRampToValueAtTime(0, at + .19);
  filter.connect(level).connect(out);
  addCleanup(out, () => { filter.disconnect(); level.disconnect(); });
  samples.play(slot, filter, { cleanupOwner: out, delay, offset: voice.rnd(...shape.offset), rate: voice.rnd(...shape.rate) });
}

export function impactGlass(out, voice, volume, t0 = voice.nowT()) {
  // A brittle fracture followed by smaller shards. Keep the resonances
  // stationary, with irregular spacing instead of a pitched glissando.
  voice.hiss(out, { t0, filter: 'bandpass', f: 4200, q: .5, dec: .105, g: .5 * volume });
  let at = t0;
  for (let i = 0; i < 4; i++) {
    const weight = volume * .68 ** i;
    const hz = voice.rnd(2200, 6200);
    voice.tone(out, { t0: at, f0: hz, att: .001, dec: voice.rnd(.075, .19), g: weight * .067 });
    if (i) voice.hiss(out, { t0: at, filter: 'bandpass', f: hz * .87, q: .9, dec: .048, g: weight * .28 });
    at += voice.rnd(.019, .064);
  }
}

export function impactMetal(out, voice, volume, t0 = voice.nowT()) {
  // A lower plate resonance, with the upper modes damped much sooner.
  const scale = voice.rnd(.87, 1.14);
  voice.hiss(out, { t0, filter: 'bandpass', f: 1640 * scale, q: .5, dec: .085, g: .53 * volume });
  voice.hiss(out, { t0, filter: 'highpass', f: 4100, dec: .028, g: .19 * volume });
  for (const [hz, dec, gain] of [[335, .24, .132], [807, .19, .092], [1733, .128, .06], [3129, .072, .04]]) {
    voice.tone(out, { t0, f0: hz * scale, att: .001, dec, g: gain * volume, detune: voice.rnd(-9, 9) });
  }
}

export function genericImpact(out, voice, params, volume, t0 = voice.nowT()) {
  const scale = voice.rnd(.89, 1.12);
  const hz = params.f * scale;
  voice.hiss(out, { t0, filter: 'bandpass', f: hz, sweepTo: hz * .5, sweepMs: params.dec * .35,
    q: params.q, dec: params.dec, g: volume * .78 });
  if (params.knock) {
    voice.tone(out, { t0, f0: params.knock * scale, f1: params.knock * .66,
      att: .0015, dec: .09, g: .22 * volume });
  }
  if (params.grit) {
    // Separate the trailing grit from the dry first contact.
    const wet = params === IMPACT_PARAMS.water;
    voice.hiss(out, { t0: t0 + voice.rnd(.006, .017), f: params.grit * scale, q: .8,
      att: wet ? .025 : .003, dec: wet ? .33 : .08, g: .33 * volume });
    if (wet) voice.hiss(out, { t0: t0 + .072, f: 1900 * scale, q: .65, att: .027, dec: .32, g: .27 * volume });
  }
}

/** Short clack of a small object settling in the hand. */
export function handlingClick(out, voice, at, frequency, gain) {
  const hz = frequency * voice.rnd(.95, 1.05);
  voice.hiss(out, { t0: at, f: hz * 2.4, q: .86, att: .001, dec: .041, g: .42 * gain });
  voice.tone(out, { t0: at, f0: hz, att: .001, dec: .047, g: .11 * gain });
  voice.tone(out, { t0: at + .003, f0: hz * 2.32, att: .001, dec: .032, g: .041 * gain });
}

/** Hand movement. The long low whoosh peaks before the shorter cloth edge. */
export function handlingRustle(out, voice, at, strength, pan = 0) {
  voice.hiss(out, { t0: at, f: 470 + 260 * strength, sweepTo: 250, sweepMs: .13,
    q: .73, att: .043, dec: .34, g: .74 * strength, pan });
  voice.hiss(out, { t0: at + .036, f: voice.rnd(1650, 2200), sweepTo: 780, sweepMs: .1,
    q: .72, att: .022, dec: .19, g: .21 * strength, pan });
}

/** Sustained smoke and fire need air after the initial burst. A single
 * exponential noise envelope loses almost all its energy within 200 ms. */
export function ventNoise(out, voice, at, fire) {
  const level = fire ? .74 : .34;
  voice.hiss(out, { t0: at, filter: 'lowpass', f: fire ? 1800 : 3900, sweepTo: 610,
    sweepMs: .33, q: .7, att: .018, dec: .93, g: level });
  voice.hiss(out, { t0: at + .018, f: fire ? 540 : 1800, sweepTo: fire ? 180 : 740,
    sweepMs: 1.03, q: .7, att: .17, dec: fire ? 1.04 : 1.7, g: level * .78 });
  if (!fire) {
    voice.hiss(out, { t0: at + .21, f: 1260, q: .65, att: .46, dec: 1.35, g: .17 });
    return;
  }
  for (let i = 0; i < 6; i++) {
    voice.hiss(out, { t0: at + .08 + .157 * i + voice.rnd(0, .13),
      f: voice.rnd(1250, 3900), q: 1.3, dec: voice.rnd(.037, .095), g: voice.rnd(.09, .2) });
  }
}

/** Pressure and scattered reflections for the base bank. Keep the authored
 * onset and pitch, with a different roll of low air on repeated blasts. */
export function renderBlast(out, voice, at, profile, sampled, distant) {
  // Keep the crossover stable against the separately delayed distant roll.
  const pitch = distant ? 1 : voice.rnd(.92, 1.07);
  const weight = profile.low * (sampled ? .42 : 1);
  const low = profile.lowHz * pitch;
  const electric = profile.electric;
  if (!sampled || electric) {
    voice.hiss(out, { t0: at, f: profile.crackHz * pitch, q: .57, dec: .115, g: profile.crack * 1.65 });
    voice.hiss(out, { t0: at + .004, filter: 'lowpass', f: 1170, sweepTo: 230, sweepMs: .14,
      q: .6, dec: .64, g: .97 });
    voice.tone(out, { t0: at, f0: low * 1.26, f1: low * .51, att: .004, dec: .39, g: .48 * profile.low });
  }
  const swell = distant ? .035 : voice.rnd(.022, .051);
  voice.hiss(out, { t0: at + .012, f: low * 3.4, sweepTo: low * 1.25, sweepMs: .32, q: .77,
    att: swell, dec: profile.lifetime * .79, g: weight * 1.28 });
  if (electric) {
    // Broad electrical arc with a few irregular discharges.
    voice.hiss(out, { t0: at + .012, f: 6400, sweepTo: 1350, sweepMs: .116,
      q: 1.8, att: .002, dec: .31, g: .47 });
    voice.hiss(out, { t0: at + .08, f: 570, sweepTo: 1950, sweepMs: .21,
      q: 1.36, att: .06, dec: .42, g: .65 });
    for (let i = 0; i < 3; i++) {
      voice.hiss(out, { t0: at + .06 + .078 * i + voice.rnd(0, .051), f: voice.rnd(2600, 5400),
        q: .88, att: .001, dec: .085, g: .29 * .69 ** i });
    }
  } else if (!sampled) {
    voice.hiss(out, { t0: at + swell, f: 725 * pitch, q: .68, att: .035,
      dec: profile.lifetime * .61, g: .57 });
  }
}
