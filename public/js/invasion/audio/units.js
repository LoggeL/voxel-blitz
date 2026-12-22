/**
 * Sound of the living units: footfalls from the distance each unit has walked, cues on state
 * changes, and a small pool of sustained loops (servos, wings, turbines, rotors, treads) that
 * follows the most audible machines. Reads the presented records of UnitView (`units.units`).
 */
import { UNIT_STATE } from '../../../../shared/invasion/wire.js';
import { isQuiet } from '../../../../shared/invasion/extras/bestiary.js';
import { byLoad } from '../../engine/load-level.js';
import { clamp, distanceGain, airCutoff, createPanner, placePanner } from './mixer.js';
import { startLoop } from './bank.js';
import { profileFor } from './profiles.js';
import * as S from './synth.js';

export const LOOP_SLOTS = 6;
const ASSIGN_S = 0.15;
const RELEASE_S = 0.7;
const LOOP_GAIN = { servo: 0.34, buzz: 0.42, turbine: 0.6, rotor: 0.62, treads: 0.59 };
const BASE_HZ = { servo: 420, buzz: 235, turbine: 92, rotor: 128, treads: 72 };

function loopRate({ unit, prof, pace }) {
  const detune = 2 ** (((unit.seed ?? 0.5) - 0.5) / 10);
  return detune * (prof.f / BASE_HZ[prof.loop]) ** 0.36 * (0.85 + 0.35 * pace);
}

/** Per loop kind: oscillator level and shape, second oscillator ratio, noise bed, tremolo. */
const LOOPS = Object.freeze({
  servo: { tone: 0.05, type: 'sawtooth', ratio: 1.503, noise: 0.02, nf: 4, trem: 6, depth: 0.3 },
  buzz: { tone: 0.075, type: 'sawtooth', ratio: 1.012, noise: 0.025, nf: 10, trem: 31, depth: 0.5 },
  turbine: { tone: 0.085, type: 'sawtooth', ratio: 2.01, noise: 0.14, nf: 9, trem: 3.2, depth: 0.15 },
  rotor: { tone: 0.1, type: 'triangle', ratio: 0.5, noise: 0.16, nf: 5, trem: 13, depth: 0.75 },
  treads: { tone: 0.11, type: 'sawtooth', ratio: 0.502, noise: 0.15, nf: 16, trem: 9, depth: 0.55 },
});

const at = (unit, share) => [unit.x, unit.y + (unit.def.height || 2) * share, unit.z];

/** Play options of a footfall. */
export function stepOptions(unit, prof) {
  if (prof.gait === 'boss') {
    return { cat: 'boss', pos: at(unit, 0.05), gain: 1, ref: 45, max: prof.range, rolloff: 0.6, priority: 3, travel: true };
  }
  return { cat: 'step', pos: at(unit, 0.05), gain: prof.size < 0.6 ? 0.55 : Math.min(1, 0.55 + prof.size * 0.12),
    ref: 3 + prof.size * 2.5, max: prof.range, priority: 0.6 + prof.size * 0.25, travel: true };
}

function stateRecipe(state, unit, prof) {
  const size = prof.size;
  switch (state) {
    case UNIT_STATE.WINDUP:
      return unit.def.id === 'bellringer' ? S.bellTicks(1.2) : S.windup(size);
    case UNIT_STATE.ATTACK:
      if (prof.melee === 'blade') return S.blade();
      if (prof.melee === 'bite') return S.bite(size);
      if (prof.melee === 'drill') return S.drill();
      if (prof.melee === 'ram') return S.ram(size);
      return null;
    case UNIT_STATE.SPECIAL:
      if (unit.def.id === 'bellringer') return S.toll(size);
      if (prof.pipes) return S.pipes(size);
      if (prof.melee === 'ram') return S.ram(size);
      if (prof.melee === 'drill') return S.drill();
      if (prof.jet) return S.jet(size);
      return S.windup(size);
    case UNIT_STATE.SPECIAL2:
      return size >= 1.8 ? S.hatch(size) : null;
    case UNIT_STATE.JUMP:
      return prof.jet || prof.gait === 'fly' ? S.jet(size) : S.windup(size);
    case UNIT_STATE.CLIMB:
      return S.scrape();
    case UNIT_STATE.STAGGER:
      return size >= 1.8 ? S.groan(size) : null;
    default:
      return null;
  }
}

export class UnitSounds {
  constructor(mixer) {
    this.mixer = mixer;
    this.track = new Map();
    this.slots = [];
    this.releasing = [];
    this.generation = -1;
    this.acc = 0;
    this.frame = 0;
    this.steps = [];
  }

  update(dt, units) {
    if (!units) return;
    const ctx = this.mixer.ready();
    if (ctx && this.generation !== this.mixer.generation) {
      // The master bus can also change without closing the context.
      for (const slot of [...this.slots, ...this.releasing]) this._free(slot);
      this.slots.length = 0; this.releasing.length = 0;
      this.generation = this.mixer.generation;
    }
    const mark = ++this.frame;
    const steps = this.steps;
    steps.length = 0;
    for (const unit of units.values()) {
      if (!unit.present) continue;
      const prof = profileFor(unit.def);
      if (!prof) continue;
      let rec = this.track.get(unit.n);
      if (!rec || rec.code !== unit.code) {
        rec = { code: unit.code, state: unit.state, step: prof.stride ? Math.floor(unit.walk / prof.stride) : 0, mark };
        this.track.set(unit.n, rec);
        continue;
      }
      rec.mark = mark;
      if (unit.state !== rec.state) {
        rec.state = unit.state;
        if (ctx) this._stateCue(unit, prof);
      }
      if (prof.stride) {
        const step = Math.floor(unit.walk / prof.stride);
        if (step > rec.step) {
          rec.step = step;
          const s = unit.state;
          if (ctx && s !== UNIT_STATE.DYING && s !== UNIT_STATE.JUMP && s !== UNIT_STATE.CLIMB) steps.push(unit);
        }
      }
    }
    if (this.track.size > units.size) {
      for (const [n, rec] of this.track) if (rec.mark !== mark) this.track.delete(n);
    }
    if (steps.length) this._footfalls(steps);
    if (!ctx) return;
    this._reap(ctx.currentTime);
    this.acc += dt;
    if (this.acc < ASSIGN_S) return;
    this.acc = 0;
    this._assign(ctx, units);
  }

  _footfalls(steps) {
    // The nearest heavy feet first; a crowd never spends more than a few voices per frame.
    const ranked = steps.map(unit => {
      const opts = stepOptions(unit, profileFor(unit.def));
      return { unit, opts, score: opts.priority * distanceGain(this.mixer.distanceTo(opts.pos), opts.ref, opts.max, opts.rolloff) };
    }).sort((a, b) => b.score - a.score);
    for (let i = 0; i < ranked.length && i < byLoad(3, 2, 2, 1); i++) {
      if (!(ranked[i].score > 0)) break;
      const { unit, opts } = ranked[i], prof = profileFor(unit.def);
      this.mixer.play(S.footstep(prof.size, prof.gait), opts);
    }
  }

  _stateCue(unit, prof) {
    const recipe = stateRecipe(unit.state, unit, prof);
    if (!recipe) return;
    const boss = prof.gait === 'boss';
    this.mixer.play(recipe, { cat: boss ? 'boss' : 'unit', pos: at(unit, 0.6), gain: 0.75,
      ref: boss ? 45 : 4 + prof.size * 3, max: prof.range * (boss ? 1 : 1.3), rolloff: boss ? 0.6 : 1,
      priority: 0.8 + prof.size * 0.2, travel: true });
  }

  _assign(ctx, units) {
    const ear = this.mixer.listener();
    const held = new Set();
    for (const slot of this.slots) held.add(slot.n);
    const best = [];
    if (ear) {
      for (const unit of units.values()) {
        if (!unit.present || unit.state === UNIT_STATE.DYING || isQuiet(unit.def.id, unit.flags)) continue;
        const prof = profileFor(unit.def);
        if (!prof || !LOOPS[prof.loop]) continue;
        const dx = unit.x - ear[0], dy = unit.y - ear[1], dz = unit.z - ear[2];
        const range = prof.range * (prof.loop === 'servo' && prof.gait !== 'boss' ? 0.7 : 1);
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= range * range) continue;
        const d = Math.sqrt(d2);
        const pace = clamp((unit.speed || 0) / Math.max(0.5, unit.def.speed * 0.6), 0, 1);
        // Servos are silent on a standing machine; engines and rotors idle on.
        const activity = prof.loop === 'servo' ? 0.12 + 0.88 * pace : prof.loop === 'treads' ? 0.4 + 0.6 * pace : 0.75 + 0.25 * pace;
        const gain = activity * distanceGain(d, 3 + prof.size * 3, range, prof.gait === 'boss' ? 0.6 : 1);
        if (gain < 0.01) continue;
        best.push({ unit, prof, d, pace, gain, score: gain * (0.6 + prof.size * 0.4) * (held.has(unit.n) ? 1.3 : 1) });
      }
    }
    best.sort((a, b) => b.score - a.score);
    if (best.length > LOOP_SLOTS) best.length = LOOP_SLOTS;
    const now = ctx.currentTime;
    const wanted = new Map(best.map(c => [c.unit.n, c]));
    for (let i = this.slots.length - 1; i >= 0; i--) {
      const slot = this.slots[i], c = wanted.get(slot.n);
      if (c && c.unit.code === slot.code && (slot.sample || !this.mixer.bank?.loop(c.prof.loop))) continue;
      this.slots.splice(i, 1);
      this._release(slot, now);
    }
    for (const c of best) {
      let slot = this.slots.find(s => s.n === c.unit.n);
      if (!slot) {
        slot = this._build(ctx, c);
        if (!slot) continue;
        this.slots.push(slot);
      }
      this._tune(slot, c, ctx);
    }
  }

  _build(ctx, c) {
    const bus = this.mixer.bus, kind = LOOPS[c.prof.loop];
    if (!bus) return null;
    const amp = ctx.createGain();
    amp.gain.value = 0;
    const air = ctx.createBiquadFilter();
    air.type = 'lowpass'; air.frequency.value = airCutoff(c.d); air.Q.value = 0.5;
    const panner = createPanner(ctx, at(c.unit, 0.6));
    amp.connect(air);
    if (panner) air.connect(panner).connect(bus); else air.connect(bus);
    const buffer = this.mixer.bank?.loop(c.prof.loop);
    if (buffer) {
      const sample = startLoop(ctx, buffer, amp, loopRate(c), c.unit.seed ?? 0);
      return { n: c.unit.n, code: c.unit.code, ctx, amp, air, panner, sample, sources: [sample],
        nodes: [amp, air, sample, ...(panner ? [panner] : [])] };
    }
    const trem = ctx.createGain();
    trem.gain.value = 1 - kind.depth / 2;
    trem.connect(amp);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = kind.trem;
    const depth = ctx.createGain();
    depth.gain.value = kind.depth / 2;
    lfo.connect(depth);
    depth.connect(trem.gain);
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass'; tone.frequency.value = Math.min(9000, c.prof.f * 9); tone.Q.value = 1.4;
    const toneGain = ctx.createGain();
    toneGain.gain.value = kind.tone;
    tone.connect(toneGain);
    toneGain.connect(trem);
    const osc1 = ctx.createOscillator(), osc2 = ctx.createOscillator();
    osc1.type = kind.type; osc2.type = 'triangle';
    osc1.frequency.value = c.prof.f; osc2.frequency.value = c.prof.f * kind.ratio;
    // Units of one type are never quite in tune with each other.
    const spread = ((c.unit.seed ?? 0.5) - 0.5) * 120;
    osc1.detune.value = spread; osc2.detune.value = spread;
    osc1.connect(tone); osc2.connect(tone);
    const noise = ctx.createBufferSource();
    noise.buffer = this.mixer.noise; noise.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass'; band.frequency.value = Math.min(9000, c.prof.f * kind.nf); band.Q.value = 1.3;
    const noiseGain = ctx.createGain();
    noiseGain.gain.value = kind.noise;
    noise.connect(band); band.connect(noiseGain); noiseGain.connect(trem);
    const now = ctx.currentTime;
    osc1.start(now); osc2.start(now); lfo.start(now); noise.start(now, (c.unit.seed ?? 0) * 0.8);
    return { n: c.unit.n, code: c.unit.code, ctx, amp, air, panner, osc1, osc2, kind,
      sources: [osc1, osc2, lfo, noise],
      nodes: [amp, air, trem, lfo, depth, tone, toneGain, osc1, osc2, noise, band, noiseGain, ...(panner ? [panner] : [])] };
  }

  _tune(slot, c, ctx) {
    const now = ctx.currentTime;
    slot.amp.gain.setTargetAtTime(c.gain * (slot.sample ? LOOP_GAIN[c.prof.loop] : 1), now, 0.12);
    slot.air.frequency.setTargetAtTime(airCutoff(c.d), now, 0.15);
    if (slot.sample) slot.sample.playbackRate.setTargetAtTime(loopRate(c), now, 0.2);
    else {
      const f = c.prof.f * (0.85 + 0.35 * c.pace);
      slot.osc1.frequency.setTargetAtTime(f, now, 0.2);
      slot.osc2.frequency.setTargetAtTime(f * slot.kind.ratio, now, 0.2);
    }
    if (slot.panner) placePanner(slot.panner, at(c.unit, 0.6), ctx, true);
  }

  _release(slot, now) {
    const p = slot.amp.gain;
    p.cancelScheduledValues(now);
    p.setTargetAtTime(0, now, 0.15);
    for (const source of slot.sources) { try { source.stop(now + RELEASE_S); } catch { /* closed */ } }
    slot.until = now + RELEASE_S + 0.1;
    this.releasing.push(slot);
    while (this.releasing.length > LOOP_SLOTS * 2) this._free(this.releasing.shift());
  }

  _reap(now) {
    for (let i = this.releasing.length - 1; i >= 0; i--) {
      if (now <= this.releasing[i].until) continue;
      this._free(this.releasing[i]);
      this.releasing.splice(i, 1);
    }
  }

  _free(slot) {
    for (const source of slot.sources) { try { source.stop(); } catch { /* closed */ } }
    for (const node of slot.nodes) { try { node.disconnect(); } catch { /* gone */ } }
  }

  dispose() {
    for (const slot of this.slots) this._free(slot);
    for (const slot of this.releasing) this._free(slot);
    this.slots.length = 0;
    this.releasing.length = 0;
    this.track.clear();
  }
}
