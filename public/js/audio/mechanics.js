// The rig owns the local action clock. Remote manual cycles share the report's
// positional graph so all three contacts stay at the shooter and fade with it.
import { WEAPONS } from '../../../shared/combatmath.js';
import { reloadQuarry } from './quarry.js';

export const WEP_TONE = Object.freeze({
  rifle: 1, smg: 1.16, shotgun: .86, sniper: 1.05, lmg: .78, minigun: .7,
  revolver: 1.27, doppler: .94, longarc: 1.08, lance: 1.22, chargerifle: .92,
  rocket: .79, archer: .72, stinger: .91, glaive: 1.24, bubble: 1.35,
  thunderbolt: 1.18, quarry: .79, flamethrower: .87, kraber: .84, knife: 1.13,
});

// Finish at the grip, with a little time for the recording to die away.
export const DRAW_LEN = Object.freeze(Object.fromEntries(
  Object.entries(WEAPONS).map(([id, def]) => [id, def.deployTime * .76]),
));

const MANUAL = Object.freeze({
  // Mirrored from CYCLE_FRACS, PUMP_MS and the two model cycle lengths.
  shotgun: { offsets: [.0602, .215, .3698], hz: [845, 1110, 2040], pitch: .86 },
  sniper: { offsets: [.12, .5, .92], hz: [2210, 1480, 2090], pitch: .96 },
  kraber: { offsets: [.126, .525, .966], hz: [2150, 1250, 2400], pitch: .83 },
});

function knock(out, p, at, hz, pitch, level, sliding = false) {
  p.hiss(out, { t0: at, filter: 'bandpass', f: hz, q: sliding ? .8 : 1.35,
    rate: pitch, att: .001, dec: sliding ? .092 : .045, g: level });
  p.tone(out, { t0: at + .001, f0: 175 * pitch, f1: 94 * pitch,
    att: .001, dec: sliding ? .084 : .048, g: level * .61 });
}

export function cycleActionClick(out, p, bank, weapon, step, delay = 0) {
  const profile = MANUAL[weapon];
  const i = step - 1;
  if (!Number.isInteger(i) || i < 0 || i > 2) return;
  const at = p.nowT(delay);
  if (!profile) {
    // Energy cell indexing, where a model supplies that callback.
    if (weapon === 'thunderbolt' || weapon === 'longarc') {
      knock(out, p, at, [2150, 1250, 3220][i], 1.15, .22, i === 1);
    }
    return;
  }
  const pitch = profile.pitch * p.rnd(.967, 1.033) * (i === 2 ? .89 : 1);
  const level = [.61, .71, .47][i] * (weapon === 'kraber' ? 1.12 : 1);
  const sampled = bank.play(`weapons.handling.cycle.${step}`, out,
    { rate: pitch, gain: level, delay });
  knock(out, p, at, profile.hz[i], pitch, level * (sampled ? .17 : .61), i === 1);
}

export function remoteCycle(out, p, bank, weapon) {
  const profile = MANUAL[weapon];
  if (!profile) return;
  profile.offsets.forEach((delay, i) => cycleActionClick(out, p, bank, weapon, i + 1, delay));
}

/** The trigger bottoms out, with no slide, load or release cue. */
export function dryContact(out, p, bank, weapon) {
  const pitch = (WEP_TONE[weapon] || 1) * p.rnd(.965, 1.035);
  if (!bank.play('weapons.handling.trigger', out, { rate: pitch, gain: .89 })) {
    knock(out, p, p.nowT(), 2650 * pitch, pitch, .21);
  }
  p.hiss(out, { t0: p.nowT(.013), f: 1560 * pitch, q: 2, dec: .018, g: .15 });
}

function reloadBody(out, p, step, pitch, level) {
  const at = p.nowT();
  const band = step === 1 ? 1870 : step === 2 ? 960 : 2860;
  knock(out, p, at, band * pitch, pitch, level, step === 2);
  if (step === 1) {
    p.hiss(out, { t0: at + .014, f: 1350 * pitch, sweepTo: 570, sweepMs: .079,
      q: .72, att: .029, dec: .162, g: level * .85 });
  } else {
    p.hiss(out, { t0: at + (step === 2 ? .028 : .014), f: 2180 * pitch, q: 1.75, dec: .029, g: level * .65 });
  }
}

/** One gesture per callback. A tube reload repeats a seat, never a full cycle. */
export function reloadContact(out, p, bank, weapon, step) {
  if (!Number.isInteger(step) || step < 1 || step > 3) return;
  const at = p.nowT();
  const pitch = (WEP_TONE[weapon] || 1) * p.rnd(.975, 1.025);
  const belt = weapon === 'lmg' || weapon === 'minigun';
  const launcher = weapon === 'rocket' || weapon === 'stinger' || weapon === 'archer';
  const slot = weapon === 'minigun' ? 'lmg' : weapon === 'kraber' ? 'sniper' : weapon;
  const rate = weapon === 'minigun' || weapon === 'kraber' ? .87 : p.rnd(.977, 1.023);
  if (bank.play(`weapons.${slot}.reload.${step}`, out, { rate, gain: weapon === 'quarry' ? 1 : .79 })) return;
  if (weapon === 'quarry') return reloadQuarry(out, p, step, at);
  if (weapon === 'shotgun') return reloadBody(out, p, 2, pitch, .36);
  // A soft contact behind the sliding surfaces stays audible on small speakers.
  const part = step === 1 ? 'pull' : step === 2 ? 'cycle.2' : 'latch';
  const sampled = bank.play(`weapons.handling.${part}`, out, { rate: pitch, gain: .63 });
  reloadBody(out, p, step, pitch, sampled ? .12 : .33);
  if (belt || weapon === 'revolver') {
    // Independent rattling links or short chamber clinks.
    const spacing = belt ? .032 : .019;
    for (let i = 1; i <= 3; i++) {
      p.hiss(out, { t0: at + spacing * i + p.rnd(-.003, .003), f: p.rnd(1750, 4270) * pitch,
        q: 2.8, dec: .032, g: .21 * .81 ** i });
    }
  } else if (launcher || weapon === 'flamethrower') {
    p.hiss(out, { t0: at, f: step === 2 ? 510 : 1060, sweepTo: 195,
      sweepMs: .092, q: .68, att: .009, dec: step === 2 ? .28 : .13, g: .43 });
    if (step === 2) p.tone(out, { t0: at + .008, f0: 112, f1: 68, dec: .15, g: .26 });
  } else if (weapon === 'glaive') {
    p.hiss(out, { t0: at, f: 1200, sweepTo: 4800, sweepMs: .092,
      q: 2, att: .021, dec: .18, g: .21 });
    if (step === 3) p.tone(out, { t0: at, f0: 2850, dec: .175, g: .033 });
  } else if (weapon === 'bubble') {
    p.hiss(out, { t0: at, f: 475, q: .67, att: .013, dec: .22, g: .32 });
    for (const delay of [.02, .067]) {
      const hz = p.rnd(270, 660);
      p.tone(out, { t0: at + delay, f0: hz, f1: hz * 2.8, dec: .079, g: .108 });
    }
  } else if (['thunderbolt', 'longarc', 'lance', 'chargerifle'].includes(weapon)) {
    const latch = step === 3;
    p.hiss(out, { t0: at, f: latch ? 680 : 1880, sweepTo: latch ? 2440 : 680,
      sweepMs: .084, q: 2.47, att: .035, dec: .23, g: .19 });
    if (latch) p.tone(out, { t0: at + .005, f0: 377 * pitch, f1: 486 * pitch, dec: .17, g: .053 });
  }
}

/** Fabrication grows out of the bearing sound and ends on the disc seating. */
export function glaiveFabricate(out, p, done = false, t0 = p.nowT()) {
  if (!done) {
    p.tone(out, { t0, f0: 115, f1: 226, att: .25, dec: .62, g: .07 });
    p.hiss(out, { t0, f: 520, sweepTo: 1480, sweepMs: .8, q: 1.7, att: .3, dec: .5, g: .19 });
    return;
  }
  knock(out, p, t0, 2310, 1.29, .31);
  p.tone(out, { t0: t0 + .015, f0: 2715, dec: .142, g: .045 });
}

export function drawCloth(out, p, bank, weapon) {
  const t0 = p.nowT();
  const length = DRAW_LEN[weapon] || .26;
  const pitch = (WEP_TONE[weapon] || 1) * p.rnd(.965, 1.035);
  const mass = Math.min(1, (WEAPONS[weapon]?.weightKg || 3) / 8);
  p.hiss(out, { t0, filter: 'bandpass', f: 1110 * pitch, sweepTo: 410,
    sweepMs: length * .5, q: .58, att: length * .17, dec: length * .72,
    rate: pitch, g: .18 + .14 * mass, pan: .15 });
  p.hiss(out, { t0: t0 + length * .32, f: 425 * pitch, sweepTo: 1250,
    sweepMs: length * .6, q: .65, att: length * .37, dec: length * .48, g: .21 });
  if (weapon === 'quarry') {
    for (const delay of [.327, .358]) knock(out, p, t0 + delay, 1840, .98, .21);
  } else {
    const sampled = bank.play('weapons.handling.trigger', out,
      { delay: length * .88, gain: .4 + .25 * mass, rate: pitch * .82 });
    knock(out, p, t0 + length * .88, 1210 * pitch, pitch, sampled ? .12 : .27);
    if (weapon === 'glaive') {
      p.hiss(out, { t0: t0 + .067, f: 560, sweepTo: 2320, sweepMs: .22, q: 2.1, att: .104, dec: .23, g: .19 });
    }
  }
}
