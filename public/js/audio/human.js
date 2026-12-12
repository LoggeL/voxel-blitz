// When no recorded take is ready, use a short, strained expulsion of air.
// Air pressure pulses unevenly as the throat closes. Each band follows the
// same envelope so the sound stays together as the voice loses pressure.
export function vocalBurst(out, primitives, addCleanup, { t0, f0, f1, duration, gain, formants }) {
  const throat = primitives.createGain();
  const level = throat.gain;
  level.setValueAtTime(0, t0);
  for (let at = 0; at < duration; ) {
    const progress = at / duration;
    const period = primitives.rnd(.84, 1.16) / (f0 * (1 - progress) + f1 * progress);
    const pressure = gain * primitives.rnd(.68, 1.15) * (1 - progress);
    level.linearRampToValueAtTime(pressure, t0 + at + period * .3);
    level.linearRampToValueAtTime(pressure * .21, t0 + at + period);
    at += period;
  }
  throat.connect(out);
  addCleanup(out, () => throat.disconnect());
  for (const [i, hz] of formants.entries()) {
    primitives.hiss(throat, { t0, filter: 'bandpass', f: hz, q: [5, 6, 3][i],
      sweepTo: hz * .83, sweepMs: duration * .7, rate: primitives.rnd(.74, 1.13),
      att: duration * [.15, .12, .07][i], dec: duration * .8, g: [2.4, 1.15, .34][i] });
  }
}

export function synthPainVoice(out, primitives, addCleanup, { damage, headshot, lethal, self }) {
  const heavy = lethal || damage >= 35;
  const duration = primitives.rnd(.85, 1.1) * (lethal ? .82 : heavy ? .57 : .33);
  const t0 = primitives.nowT();
  const level = lethal ? .49 : heavy ? .36 : .27;
  vocalBurst(out, primitives, addCleanup, {
    t0, f0: primitives.rnd(110, 142), f1: lethal ? 68 : 100, duration, gain: level,
    formants: headshot ? [710, 1410, 2480] : [530, 1070, 2260],
  });
  primitives.hiss(out, {
    t0: t0 + duration * .08, filter: 'bandpass', f: headshot ? 1640 : 930,
    q: 1.3, sweepTo: lethal ? 520 : 690, sweepMs: duration * .65,
    rate: primitives.rnd(.78, 1.16), att: .034, dec: duration * .83,
    g: level * (self ? .42 : .34),
  });
}

export function bodyImpact(out, primitives, t0, gain = 1) {
  primitives.hiss(out, {
    t0,
    filter: 'lowpass',
    f: 410,
    q: 0.65,
    sweepTo: 95,
    sweepMs: 0.16,
    att: .007, dec: .3,
    g: .96 * gain,
  });
  primitives.tone(out, {
    t0,
    type: 'sine',
    f0: 78,
    f1: 34,
    att: .011,
    dec: .22,
    g: .17 * gain,
  });
  primitives.hiss(out, {
    t0: t0 + primitives.rnd(.028, .048),
    filter: 'bandpass',
    f: 880, q: .9, sweepTo: 410, sweepMs: .15,
    att: .024, dec: .29,
    g: .23 * gain,
  });
}

/** Close, paired heart sounds with a little tissue noise. The second beat
 * follows sooner as the heart rate rises. */
export function heartbeat(out, primitives, danger) {
  const at = primitives.nowT();
  const pitch = primitives.rnd(.95, 1.04);
  const beat = (t0, hz, level, length) => {
    primitives.hiss(out, { t0, filter: 'lowpass', f: hz * 2.8, q: .68,
      att: .012, dec: length, g: level * 2.5, rate: primitives.rnd(.78, 1.14) });
    primitives.tone(out, { t0, type: 'sine', f0: hz * pitch, f1: hz * .76,
      att: .017, dec: length, g: level * .7 });
  };
  beat(at, 62, .32, .19);
  beat(at + .24 - danger * .08, 81, .21, .14);
}
