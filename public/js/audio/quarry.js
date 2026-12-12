// The QV-6 carries one local rotor. Fracture and impact are separate world
// contacts, both in the actual material that the server released.
import { quarryMaterial } from '../../../shared/quarry-rules.js';

const RESONANCE = Object.freeze({ earth: 183, wood: 413, stone: 713, metal: 1490, glass: 3020 });

export function quarrySampleFiles(root) {
  const files = {
    fire: 'fire', 'fire.2': 'fire-loaded', grab: 'grab', loop: 'rotor',
    'reload.1': 'reload-1', 'reload.2': 'reload-2', 'reload.3': 'reload-3',
  };
  for (const material of Object.keys(RESONANCE)) files[`fracture.${material}`] = `fracture-${material}`;
  return Object.fromEntries(Object.entries(files).map(([cue, name]) =>
    [`weapons.quarry.${cue}`, `${root}/weapons/quarry/${name}.ogg`]));
}

/** A moving air edge rides the sampled report. Without the bank, include
 * the shell, pressure front and the shoes returning to their stops as well. */
export function releaseQuarry(out, voice, block, sampled) {
  const t0 = voice.nowT();
  const material = quarryMaterial(block), loaded = material !== 'air';
  voice.hiss(out, { t0, filter: 'bandpass', f: loaded ? 1350 : 2100, sweepTo: 320, sweepMs: .084,
    rate: voice.rnd(.92, 1.08), q: .8, att: .008, dec: .265, g: .49 });
  if (loaded) {
    const hz = RESONANCE[material] * voice.rnd(.97, 1.03);
    voice.tone(out, { t0: t0 + .009, f0: hz, f1: hz * .94, att: .001, dec: .11, g: .19 });
    voice.hiss(out, { t0: t0 + .022, filter: 'bandpass', f: hz * 2, q: .95, dec: .072, g: .24 });
  }
  if (sampled) return;
  voice.tone(out, { t0, f0: loaded ? 107 : 157, f1: loaded ? 44 : 69, att: .002, dec: loaded ? .39 : .23, g: .51 });
  voice.hiss(out, { t0, filter: 'highpass', f: 1900, q: .6, dec: .048, g: .33 });
  voice.hiss(out, { t0, filter: 'lowpass', f: 740, q: .7, att: .004, dec: .36, g: .68 });
  voice.hiss(out, { t0: t0 + (loaded ? .177 : .102), f: 1840, q: 1.5, dec: .038, g: .19 });
}

/** All dry layers of a grab or impact share a single spatial voice. */
export function quarryContact(out, voice, samples, material, grabbing) {
  const t0 = voice.nowT();
  if (material === 'air') {
    // The pressure ring folds in on itself without shedding fragments.
    voice.hiss(out, { t0, filter: 'bandpass', f: 1350, sweepTo: 225, sweepMs: .056, q: .7, dec: .2, g: .43 });
    voice.tone(out, { t0, f0: 138, f1: 61, dec: .15, g: .29 });
    return;
  }
  if (grabbing && !samples.play('weapons.quarry.grab', out, { gain: .82, rate: voice.rnd(.97, 1.03) })) {
    voice.hiss(out, { t0, filter: 'bandpass', f: 1550, sweepTo: 260, sweepMs: .15, q: .6, att: .14, dec: .024, g: .76 });
    voice.tone(out, { t0: t0 + .157, f0: 142, f1: 82, dec: .12, g: .33 });
  }
  const pitch = voice.rnd(.96, 1.04);
  const gain = grabbing ? .52 : .9;
  if (!samples.play(`weapons.quarry.fracture.${material}`, out, { gain, rate: pitch * (grabbing ? 1.13 : 1) })) {
    const hz = RESONANCE[material] * pitch;
    voice.hiss(out, { t0, filter: 'bandpass', f: hz * 1.7, q: .5, dec: .17, g: .54 * gain });
    voice.tone(out, { t0, f0: hz, att: .001, dec: hz > 1000 ? .25 : .1, g: .195 * gain });
    voice.hiss(out, { t0: t0 + .052, f: hz, att: .008, dec: .21, g: .32 * gain });
  }
  if (!grabbing) voice.hiss(out, { t0, f: 150, q: .65, dec: .27, g: .66 });
}

/** Fallback for missing cartridge contacts. Each call comes from the rig. */
export function reloadQuarry(out, voice, step, t0) {
  const seat = step === 2;
  voice.hiss(out, { t0, f: seat ? 720 : 2580, q: 1.3, att: .001, dec: .049, g: .32 });
  voice.tone(out, { t0, f0: seat ? 145 : 680, f1: seat ? 77 : 420, dec: seat ? .18 : .048, g: seat ? .4 : .18 });
  if (step === 1) {
    voice.hiss(out, { t0: t0 + .032, f: 820, sweepTo: 460, q: .6, att: .042, dec: .22, g: .29 });
  } else {
    voice.hiss(out, { t0: t0 + (seat ? .026 : .039), f: seat ? 1780 : 3600, q: 1.7, dec: .052, g: .32 });
  }
}
