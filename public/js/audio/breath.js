/** A short intake opens at the lips, then closes at the throat. Release is
 * warmer and slower. An exhausted gasp catches before the longer exhale. */
export function renderBreath(out, primitives, event) {
  const { hiss, rnd } = primitives;
  const inhale = event === 'inhale';
  const gasp = event === 'gasp';
  const t0 = primitives.nowT();
  const length = rnd(.92, 1.06);
  const color = rnd(.93, 1.07);
  const flow = (delay, frequency, end, q, attack, decay, gain) => hiss(out, {
    t0: t0 + delay * length, filter: 'bandpass', f: frequency * color, q,
    sweepTo: end * color, sweepMs: (attack + decay * .42) * length,
    rate: rnd(.77, 1.13), att: attack * length, dec: decay * length, g: gain,
  });

  if (gasp) {
    flow(0, 1150, 1620, 2.5, .036, .26, .12);
    flow(.015, 520, 730, 3.4, .06, .31, .23);
  }
  const at = gasp ? .132 : 0;
  if (inhale) {
    flow(at, 440, 640, 3.7, .133, .32, .19);
    flow(at + .038, 1150, 1630, 4.2, .16, .23, .097);
    flow(at + .11, 2450, 2070, 2.5, .125, .2, .02);
    flow(at + .078, 660, 760, 3.2, .186, .19, .096);
  } else {
    flow(at, 630, 400, 3.6, .08, .38, gasp ? .255 : .158);
    flow(at + .035, 1300, 945, 3, .103, .34, gasp ? .094 : .068);
    flow(at + .065, 515, 320, 3.1, .14, gasp ? .42 : .29, gasp ? .158 : .132);
    flow(at + .1, 352, 255, 3.8, .166, .277, .153);
  }
}
