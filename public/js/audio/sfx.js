import { CosmeticAudio } from './cosmetics.js';
import { playConfirmation } from './confirmations.js';
import { vehicleHullType } from '../../../shared/conquest-contract.js';
import { bastionSpeed, createMotorVoice, driveState, tankDriveMix, tankSuspension, tuneMotorVoice } from './vehicle-engines.js';
import { AnnouncerVoice } from './announcer.js';
import { PanicBreathCadence } from './panic-breath.js';
import { PainMoanCadence, PAIN_MOAN_THRESHOLD, painSampleChoice, reactionRate, renderPainMoan } from './pain-moans.js';
import { renderBreath } from './breath.js';
// Public procedural-audio facade. AudioEngine owns the one AudioContext and
// master graph; VoicePool owns every bounded output graph; synthesis modules
// are pure graph builders.
import { AudioEngine } from './engine.js';
import { byLoad } from '../engine/load-level.js';
import { quarryMaterial } from '../../../shared/quarry-rules.js';
import { quarryContact } from './quarry.js';
import { ChargeLoop } from './charge.js';
import { infantryFireSlot } from './infantry-samples.js';
import { VoicePool } from './voices.js';
import { soundMix } from './sound-mix.js';
import { DEFAULT_MUSIC_VOLUME } from './music-volume.js';
import { FlameLoops } from './flame-loop.js';
import { MinigunMotor, MINIGUN_REPORT, minigunReportChoice, renderMinigunReport } from './minigun-motor.js';
import {
  PickaxeDigVariations, pickaxeDigMaterial, pickaxeSampleChoice, pickaxeMaterial, renderMeleeHitFallback,
  renderPickaxeContact,
} from './pickaxe.js';
import { createVoices } from './primitives.js';
import { BUILTIN_SAMPLE_MANIFEST, LocalSampleBank } from './samples.js';
import { MenuMusicLoop } from './music.js';
import { FootstepVariations, renderWaterContact } from './footsteps.js';
import { bodyImpact, heartbeat, synthPainVoice } from './human.js';
import {
  IMPACT_PARAMS, genericImpact, handlingClick, handlingRustle, impactGlass, impactMetal, renderBlast, renderChips, ventNoise,
} from './impacts.js';
import { renderStructureGroan, renderStructureThump } from './structure.js';
import { FIELD_CUES, FIELD_LOOPS, buildFloodRoar, buildSiren, createBoatVoice, fieldTake, tuneBoatVoice } from './field-cues.js';
import {
  DRAW_LEN,
  cycleActionClick,
  drawCloth,
  dryContact,
  glaiveFabricate,
  reloadContact,
  remoteCycle,
} from './mechanics.js';
import {
  GLAIVE_CUES,
  arcZap,
  bubblePop,
  fireReportProfile,
  fireSampleProfile,
  renderFireReport,
  renderGlaiveCue,
  sendEcho,
} from './reports.js';

/** Titanfall AT blasts reuse a stock blast profile (the THUNDERBOLT orb also crackles). */
// The AT MINE goes off with the rocket's heavy blast (profile and Conquest bank).
const BLAST_ALIAS = Object.freeze({ archer: 'rocket', arcball: 'pulse', atmine: 'rocket' });
const engine = new AudioEngine();
soundMix.subscribe((kind, level) => engine.setChannelLevel(kind, level));
/** Engines, rotors, tracks and hull mechanics have their own volume; their guns, blasts and warnings do not. */
const VEHICLES = 'vehicles';
const cosmeticAudio = new CosmeticAudio(engine);
let pool = null;
let primitives = null;
let samples = null;
const announcer = new AnnouncerVoice(engine, cue => samples?.getBuffer(`announcer.${cue}`));
let builtInSamplesPromise = null;
let liveSamplesPromise = null;
let menuMusic = null;
let menuMusicVolume = DEFAULT_MUSIC_VOLUME / 100;
let footstepVariations = new FootstepVariations();
const SOLE_SCUFF = Object.freeze({
  metal: [2650, .09], gravel: [1850, .16], stone: [1180, .09], wood: [630, .1],
  grass: [1420, .15], sand: [2180, .23], cloth: [370, .12],
});
let heartbeatAt = -Infinity;
const panicBreaths = new PanicBreathCadence();
const painMoans = new PainMoanCadence();
let painMoanVoice = null;
let localVocalUntil = 0;
let painHitVariant = -1;
const localVictim = Symbol('local');
const reactions = new Map();
let breathVoice = null;
let chargeLoop = null;
let flameLoops = null;
let minigunMotor = null;
let minigunReportIndex = 0;
let pickaxeSwingIndex = 0;
let pickaxeImpactIndex = 0;
let pickaxeVariations = new PickaxeDigVariations();
let bulletWhizIndex = 0;
const vehicleLoops = new Map();
const glaiveLoops = new Map();

/** Mechanical pulse rates. These modulate the engine texture, not the output pitch. */
const VEHICLE_DRONE = Object.freeze({ buggy: 140, apc: 90, walker: 60, jeep: 115, tank: 48, fpv: 190 });
/** FPV drone buzz (procedural, no bank): the motor pitch climbs this many Hz per m/s. */
const FPV_BUZZ_HZ_PER_MS = 7;
// Keep the diffuse propeller warning audible beside an idling engine.
const FPV_LEVEL = 0.28;
const VEHICLE_HOLD = 0.6;
const VEHICLE_FADE = 0.3;
const VEHICLE_LEVEL = 0.16;
const MAX_VEHICLE_LOOPS = 6;
const vehicleUnit = value => Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
/** Rotorcraft share the blade-pass voice; the transport is a heavier tuning of it. */
const ROTOR_KINDS = new Set(['helicopter', 'gunship', 'transport']);
const AIRCRAFT_KINDS = new Set(['helicopter', 'gunship', 'transport', 'plane']);

/** Broadband rotor wash and jet exhaust share the normal positional output. */
function createAircraftVehicleVoice(ctx, output, key, kind, at) {
  const gain = ctx.createGain();
  gain.gain.value = 0;
  gain.connect(output);
  const makeNoise = (type, frequency, level, offset) => {
    const source = ctx.createBufferSource();
    source.buffer = engine.noiseBuffer;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = 0.65;
    const mix = ctx.createGain();
    mix.gain.value = level;
    source.connect(filter).connect(mix);
    source.start(at, offset);
    return { source, filter, mix };
  };
  const rotor = ROTOR_KINDS.has(kind);
  const body = makeNoise('lowpass', rotor ? 150 : 650, 0.85, 0);
  const wash = makeNoise('bandpass', rotor ? 450 : 1250, 0.55, 0.173);
  body.filter.Q.value = rotor ? 2 : 3.5;
  wash.filter.Q.value = 1.1;
  const tone = ctx.createOscillator();
  tone.type = 'sine';
  tone.frequency.value = rotor ? 45 : 230;
  const toneGain = ctx.createGain();
  toneGain.gain.value = rotor ? 0.16 : 0.06;
  tone.connect(toneGain).connect(gain);
  const sources = [body.source, wash.source, tone];
  const nodes = [body.filter, body.mix, wash.filter, wash.mix, toneGain, gain];
  const voice = { ctx, output, key, gain, kind, body, wash, tone, toneGain, sources, nodes,
    last: at, end: at };
  if (rotor) {
    // The blade-pass oscillator modulates broadband air, never the output.
    // This produces a rounded chop without an audible square-wave buzz.
    const pulse = ctx.createGain();
    pulse.gain.value = 0.54;
    const rotorPulse = ctx.createOscillator();
    rotorPulse.type = 'triangle';
    rotorPulse.frequency.value = 4;
    const pulseDepth = ctx.createGain();
    pulseDepth.gain.value = 0.46;
    rotorPulse.connect(pulseDepth).connect(pulse.gain);
    body.mix.connect(pulse);
    wash.mix.connect(pulse);
    pulse.connect(gain);
    rotorPulse.start(at);
    sources.push(rotorPulse);
    nodes.push(pulse, pulseDepth);
    Object.assign(voice, { pulse, rotorPulse, pulseDepth });
  } else {
    body.mix.connect(gain);
    wash.mix.connect(gain);
  }
  tone.start(at);
  return voice;
}

function tuneAircraftVehicleVoice(voice, options, speed, at, doppler) {
  const tune = (param, value) => {
    param.cancelScheduledValues(at);
    param.setTargetAtTime(value, at, 0.12);
  };
  if (ROTOR_KINDS.has(voice.kind)) {
    const rotor = vehicleUnit(options?.rotorSpeed);
    const moving = Math.min(1, speed / 34);
    const collective = vehicleUnit(options?.collective);
    // The transport's bigger two-blade rotor chops slower and lower.
    const heavy = voice.kind === 'transport' ? 0.72 : 1;
    tune(voice.rotorPulse.frequency, (3 + rotor * 21) * heavy * doppler);
    tune(voice.body.filter.frequency, (100 + rotor * 140) * heavy);
    // Narrow filtering removes most of the noise energy. Restore the low
    // rotor body so an asynchronously loaded cabin take can fade in smoothly.
    tune(voice.body.mix.gain, 4.1 + 1.95 * collective);
    tune(voice.body.source.playbackRate, (0.74 + 0.2 * rotor) * doppler);
    tune(voice.wash.filter.frequency, (250 + rotor * 490 + moving * 250) * (voice.self ? 0.76 : 1));
    tune(voice.wash.mix.gain, 1.34 + moving * 0.54 + collective * 0.81);
    tune(voice.tone.frequency, (25 + rotor * 26) * doppler);
    tune(voice.toneGain.gain, 0.17 * rotor);
    return VEHICLE_LEVEL * rotor * (0.7 + moving * 0.3);
  }
  const power = vehicleUnit(options?.enginePower);
  const moving = Math.min(1, speed / 100);
  tune(voice.body.filter.frequency, 230 + power * 460);
  tune(voice.body.mix.gain, 1.68 + power * 0.51);
  tune(voice.body.source.playbackRate, (0.67 + 0.28 * power) * doppler);
  tune(voice.wash.filter.frequency, (680 + power * 1180 + moving * 420) * (voice.self ? 0.75 : 1));
  tune(voice.wash.mix.gain, 0.48 + power * 0.39 + moving * 0.25);
  tune(voice.tone.frequency, (190 + power * 570 + moving * 120) * doppler);
  tune(voice.toneGain.gain, 0.014 + power * 0.022);
  return VEHICLE_LEVEL * power * (0.85 + moving * 0.15);
}

/** A retired output must stop its motors, including ones refused by a full pool. */
function ownVehicleSources(voice) {
  pool.addCleanup(voice.output, () => {
    voice.cleaned = true;
    for (const source of voice.sources) {
      try { source.stop(); } catch {}
      source.disconnect();
    }
    for (const node of voice.nodes) node.disconnect();
    if (vehicleLoops.get(voice.key) === voice) vehicleLoops.delete(voice.key);
  });
}

function positionFrom(value) {
  const pos = positionOf(value);
  if (pos) return pos.slice(0, 3);
  return value && Number.isFinite(value.x) && Number.isFinite(value.z)
    ? [value.x, Number.isFinite(value.y) ? value.y : 0, value.z] : null;
}

function releaseVehicleLoop(key, voice) {
  if (!voice) return;
  const ctx = voice.ctx;
  const at = ctx && ctx.state !== 'closed' ? ctx.currentTime : 0;
  try {
    voice.gain.gain.cancelScheduledValues(at);
    voice.gain.gain.setValueAtTime(voice.gain.gain.value, at);
    voice.gain.gain.linearRampToValueAtTime(0, at + VEHICLE_FADE);
  } catch {}
  for (const source of voice.sources) {
    try { source.stop(at + VEHICLE_FADE + 0.05); } catch {}
  }
  if (vehicleLoops.get(key) === voice) vehicleLoops.delete(key);
  pool?.refresh(voice.output, null, VEHICLE_FADE);
}

/**
 * RIPTIDE in-flight whirr: a faint bearing under a pulsing air jet. The
 * return leg sits 20% higher so a listener can tell an incoming disc apart,
 * and Doppler follows the disc's radial speed relative to the listener.
 */
const GLAIVE_FLIGHT = Object.freeze({
  hz: 366, bandHz: 1680, q: 1.05, tremoloHz: 30, depth: .39, level: .19,
  backPitch: 1.2, hold: 0.25, fade: 0.12, maxLoops: 8, soundSpeed: 343,
});

function releaseGlaiveLoop(key, voice) {
  if (!voice) return;
  const ctx = voice.ctx;
  const at = ctx && ctx.state !== 'closed' ? ctx.currentTime : 0;
  try {
    voice.gain.gain.cancelScheduledValues(at);
    voice.gain.gain.setValueAtTime(voice.gain.gain.value, at);
    voice.gain.gain.linearRampToValueAtTime(0, at + GLAIVE_FLIGHT.fade);
    for (const osc of voice.sources) osc.stop(at + GLAIVE_FLIGHT.fade + 0.05);
  } catch {}
  if (glaiveLoops.get(key) === voice) glaiveLoops.delete(key);
  pool?.refresh(voice.output, null, GLAIVE_FLIGHT.fade);
}

/** Doppler ratio for a source moving at `velocity` as heard from `listener` (clamped). */
function dopplerRatio(pos, velocity, listener) {
  if (!Array.isArray(listener) || !velocity) return 1;
  const dx = pos[0] - listener[0];
  const dy = pos[1] - listener[1];
  const dz = pos[2] - listener[2];
  const distance = Math.hypot(dx, dy, dz);
  if (!(distance > 0.05)) return 1;
  // Positive radial speed means the disc is moving away from the listener.
  const radial = (velocity[0] * dx + velocity[1] * dy + velocity[2] * dz) / distance;
  const ratio = GLAIVE_FLIGHT.soundSpeed / (GLAIVE_FLIGHT.soundSpeed + radial);
  return Math.max(0.8, Math.min(1.25, ratio));
}

/**
 * Conquest vehicle weapons, hull and crew cues (presentation only; every call
 * comes from an authoritative event or snapshot field). Distances in metres.
 */
export const VEHICLE_SOUND = Object.freeze({
  farRange: 400,        // heavy sources are culled beyond this
  thumpFrom: 150,       // the low-passed far layer starts here
  crackTo: 260,         // the bright near crack is gone beyond this
  gunHold: 0.16, gunFade: 0.09, maxGunLoops: 6,
  burnHold: 0.7, burnFade: 0.5, maxBurnLoops: 3, burnLevel: 0.22,
  missileHold: 0.25, missileFade: 0.15, maxMissileLoops: 4,
  cueHold: 0.35, cueFade: 0.08,
});
/** Gun loop voicing per hitscan weapon: band (Hz), body (Hz), level, rounds/s. */
const VEHICLE_GUNS = Object.freeze({
  coaxMG: Object.freeze({ band: 1500, q: 0.9, body: 130, level: 0.42, rate: 10 }),
  hmg: Object.freeze({ band: 1050, q: 0.8, body: 92, level: 0.55, rate: 8 }),
  doorMinigun: Object.freeze({ band: 2100, q: 1.1, body: 150, level: 0.42, rate: 18 }),
  planeCannon: Object.freeze({ band: 820, q: 0.75, body: 70, level: 0.62, rate: 14 }),
});
/** Lock and alarm cue loops: carrier Hz, gate Hz (0 = steady), level. */
const VEHICLE_CUES = Object.freeze({
  locking: Object.freeze({ hz: 980, gate: 4, level: 0.07 }),
  locked: Object.freeze({ hz: 1180, gate: 0, level: 0.06 }),
  inbound: Object.freeze({ hz: 1460, gate: 11, level: 0.085 }),
  acquire: Object.freeze({ hz: 880, gate: 2.5, level: 0.05 }),
  lock: Object.freeze({ hz: 1320, gate: 0, level: 0.05 }),
  alarm: Object.freeze({ hz: 620, gate: 1.6, level: 0.06 }),
  alarmAir: Object.freeze({ hz: 760, gate: 2.4, level: 0.055 }),
});
const gunLoops = new Map();
const burnLoops = new Map();
const missileLoops = new Map();
const cueLoops = new Map();
const sirenLoops = new Map();
const floodLoops = new Map();

/**
 * Refresh one procedural field loop (FIELD_LOOPS, audio/field-cues.js) at
 * `pos` (null: in the head), at most every `rules.every` seconds, so callers
 * may call it each frame. Culled past its range; the voice fades on its own.
 */
function fieldLoop(map, key, pos, rules, level, build) {
  if (pos && (!pos.every(Number.isFinite) || listenerDistance(pos) > rules.range)) return false;
  if (!engine.ensure() || engine.ctx.state !== 'running') return false;
  run('fieldLoop', () => {
    const live = map.get(key);
    if (live && live.ctx === engine.ctx && engine.ctx.currentTime - live.last < rules.every) return;
    refreshLoop(map, key, {
      pos, priority: rules.priority, range: 'far', hold: rules.hold, fade: rules.fade, max: rules.max,
      level: rules.level * level, create: (voice, at) => build(voice, at, engine.noiseBuffer),
    });
  });
  return true;
}

/**
 * Distance from the audio listener to a world point. An unknown listener or
 * position counts as at the listener (0): the cue plays normally and neither
 * the 400 m cull nor the far layer applies.
 */
function listenerDistance(pos) {
  const listener = engine.listenerPos?.();
  if (!Array.isArray(pos) || !Array.isArray(listener) || !pos.every(Number.isFinite) || !listener.every(Number.isFinite)) return 0;
  return Math.hypot(pos[0] - listener[0], pos[1] - listener[1], pos[2] - listener[2]);
}

/**
 * The muffled "far layer" of a heavy source: a low-passed rumble that grows
 * as the bright near layer rolls off past VEHICLE_SOUND.thumpFrom.
 */
function farLayer(pos, { gain = 0.8, low = 52, lifetime = 2.4, delay = 0, group = 'cq.distant' } = {}) {
  const distance = listenerDistance(pos);
  if (!(distance > VEHICLE_SOUND.thumpFrom) || distance > VEHICLE_SOUND.farRange) return false;
  const weight = Math.min(1, (distance - VEHICLE_SOUND.thumpFrom) / VEHICLE_SOUND.thumpFrom);
  if (cqHas(group)) {
    // Conquest bank: a recorded distant boom with its rolling valley tail,
    // arriving after the flash (distance / 343 m/s).
    // The voice is held for FAR_BOOM_HOLD only: the 4.5-6.5 s recordings would
    // otherwise keep a priority-3 positional voice that gunfire can never evict.
    run('farLayer', () => {
      cqOneShot(group, { pos: pos.slice(0, 3), priority: 3, range: 'far', lowpass: 2600 }, {
        gain: CONQUEST_MIX.distant * gain * (0.55 + 0.45 * weight), rate: 0.92 + Math.random() * 0.14,
        delay: delay + distance / SOUND_SPEED, hold: FAR_BOOM_HOLD,
      });
    });
    return true;
  }
  run('farLayer', () => {
    const arrival = delay + distance / SOUND_SPEED;
    const output = pool.acquire({ pos: pos.slice(0, 3), priority: 3, range: 'far', lowpass: 320 }, lifetime + arrival);
    const at = primitives.nowT(arrival);
    primitives.tone(output, { t0: at, type: 'sine', f0: low, f1: 24, att: 0.02, dec: lifetime * 0.55, g: gain * (0.45 + 0.55 * weight) });
    primitives.hiss(output, { t0: at, filter: 'lowpass', f: 240, q: 0.5, att: 0.03, dec: lifetime * 0.6, g: gain * 0.5 * (0.4 + 0.6 * weight) });
    sendEcho(output, primitives, 0.35, engine.echoIn, addCleanup);
  });
  return true;
}

/**
 * Near take of a heavy source inside the far-layer band (VEHICLE_SOUND.thumpFrom
 * to crackTo): it is delayed like the far layer (distance / 343 m/s) so the two
 * land together, and its gain fades toward the far edge. Closer, it plays at
 * once and in full.
 */
export function nearHandover(distance) {
  const from = VEHICLE_SOUND.thumpFrom, to = VEHICLE_SOUND.crackTo;
  if (!(distance > from)) return { gain: 1, delay: 0 };
  const t = Math.min(1, (distance - from) / (to - from));
  return { gain: Math.cos(t * Math.PI / 2), delay: distance / SOUND_SPEED };
}

/** Stop and forget one refreshed loop voice (gun, burn, missile, cue). */
function releaseLoop(map, key, voice, fade) {
  if (!voice) return;
  const ctx = voice.ctx;
  const at = ctx && ctx.state !== 'closed' ? ctx.currentTime : 0;
  try {
    voice.gain.gain.cancelScheduledValues(at);
    voice.gain.gain.setValueAtTime(voice.gain.gain.value, at);
    voice.gain.gain.linearRampToValueAtTime(0, at + fade);
  } catch {}
  for (const source of voice.sources) {
    try { source.stop(at + fade + 0.05); } catch {}
  }
  if (map.get(key) === voice) map.delete(key);
  pool?.refresh(voice.output, null, fade);
}

/**
 * Shared refresh for sustained cue voices: create on demand (evicting the
 * stalest past `max`), hold the level for `hold`, then fade unless refreshed.
 */
function refreshLoop(map, key, { pos = null, priority = 1, range = 'near', channel = null, hold, fade, max, level, create, retune, take = null }) {
  const ctx = engine.ctx;
  if (!ctx || ctx.state !== 'running') return null;
  const at = ctx.currentTime;
  let voice = map.get(key);
  // Boarding, leaving and a newly decoded take change the routing or source.
  if (voice && (voice.ctx !== ctx || at >= voice.end || voice.positional !== !!pos || voice.take !== take)) {
    releaseLoop(map, key, voice, Math.min(0.08, fade)); voice = null;
  }
  if (!voice) {
    while (map.size >= max) {
      const [oldKey, oldest] = [...map.entries()].reduce((a, b) => (a[1].last <= b[1].last ? a : b));
      releaseLoop(map, oldKey, oldest, fade);
    }
    const output = pool.acquire(pos ? { pos, priority, range, channel } : { priority, channel }, hold + fade);
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.connect(output);
    voice = { ctx, output, gain, sources: [], nodes: [gain], last: at, end: at, positional: !!pos, take };
    create(voice, at);
    // Sampled loops may start part-way into their buffer (loopOffset).
    for (const source of voice.sources) {
      if (source.loopOffset > 0) source.start(at, source.loopOffset);
      else source.start(at);
    }
    map.set(key, voice);
    pool.addCleanup(output, () => {
      for (const source of voice.sources) { source.onended = null; try { source.stop(); } catch {} source.disconnect(); }
      for (const node of voice.nodes) node.disconnect();
      if (map.get(key) === voice) map.delete(key);
    });
    if (map.get(key) !== voice) return null;
  }
  retune?.(voice, at);
  const current = at >= voice.end ? 0 : voice.gain.gain.value;
  voice.last = at;
  voice.end = at + hold + fade;
  const g = voice.gain.gain;
  g.cancelScheduledValues(at);
  g.setValueAtTime(current, at);
  g.linearRampToValueAtTime(level, at + 0.03);
  g.setValueAtTime(level, at + hold);
  g.linearRampToValueAtTime(0, voice.end);
  for (const source of voice.sources) source.stop(voice.end + (source.onended ? 0 : 0.05));
  pool.refresh(voice.output, pos ? { pos } : null, hold + fade);
  return voice;
}

/** Looping noise source through a filter into `dest`. */
function loopNoise(voice, type, frequency, q, level, dest = voice.gain) {
  const ctx = voice.ctx;
  const source = ctx.createBufferSource();
  source.buffer = engine.noiseBuffer;
  source.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = frequency;
  filter.Q.value = q;
  const mix = ctx.createGain();
  mix.gain.value = level;
  source.connect(filter).connect(mix).connect(dest);
  voice.sources.push(source);
  voice.nodes.push(filter, mix);
  return { source, filter, mix };
}

/** Blast voice per explosive type: gain, low weight, and crack brightness. */
const EXPLOSION_PROFILES = Object.freeze({
  frag: Object.freeze({ gain: 1.08, lifetime: 1.25, low: 0.72, lowHz: 78, crack: 0.34, crackHz: 1850, echo: 0.22 }),
  limpet: Object.freeze({ gain: 1.18, lifetime: 2.2, low: 0.9, lowHz: 64, crack: 0.42, crackHz: 1500, echo: 0.28 }),
  pulse: Object.freeze({ gain: 1.0, lifetime: 1.2, low: 0.36, lowHz: 110, crack: 0.5, crackHz: 3400, echo: 0.16, electric: true }),
  rocket: Object.freeze({ gain: 1.22, lifetime: 2.2, low: 0.95, lowHz: 58, crack: 0.4, crackHz: 1600, echo: 0.3 }),
  seed: Object.freeze({ gain: 0.95, lifetime: 1.15, low: 0.86, lowHz: 78, crack: 0.34, crackHz: 2600, echo: 0.16 }),
  autocannon: Object.freeze({ gain: 1.08, lifetime: 1.45, low: 0.82, lowHz: 68, crack: 0.4, crackHz: 2350, echo: 0.2 }),
});

function copyOptions(value) {
  if (Array.isArray(value)) return value.slice(0, 3);
  if (!value || typeof value !== 'object') return value;
  return {
    ...value,
    pos: Array.isArray(value.pos) ? value.pos.slice(0, 3) : value.pos,
  };
}

/** A cue that waits for the context to start must not follow later changes; one that sounds now needs no copy. */
function heldOptions(value) {
  return engine.ctx?.state === 'running' ? value : copyOptions(value);
}

function positionOf(value) {
  if (Array.isArray(value)) return value;
  return value && Array.isArray(value.pos) ? value.pos : null;
}

function outputOptions(value) {
  return {
    pos: positionOf(value),
    muffled: !!(value && !Array.isArray(value) && value.muffled),
  };
}

function worldOutputOptions(value, acousticKind) {
  return { ...outputOptions(value), environment: true, acousticKind };
}

function footstepSample(options) {
  const choice = footstepVariations.next(options?.surface, options?.body,
    Math.random, slot => samples.getBuffer(slot));
  if (!choice.slot && samples.getBuffer('movement.footstep')) choice.slot = 'movement.footstep';
  return choice;
}

// Fade the last metres before culling so a distant crowd cannot occupy the
// nearby footstep and human voice pools.
function foleyLevel(pos, range = 50) {
  if (!pos) return 1;
  if (pos.length !== 3 || !pos.every(Number.isFinite)) return 0;
  return Math.max(0, Math.min(1, (range - listenerDistance(pos)) / 15));
}

function stopBreath() {
  if (breathVoice) fadeVoice(breathVoice.output, .018);
  breathVoice = null;
}

function startBreath(event, gain, panic) {
  stopBreath();
  const output = pool.acquire(null, event === 'gasp' ? .9 : .6);
  output.gain.value = gain;
  breathVoice = { output, panic };
  addCleanup(output, () => {
    if (breathVoice?.output === output) breathVoice = null;
  });
  renderBreath(output, primitives, event);
}

/** Repeated damage to one body cannot start a chorus. A lethal reaction can
 * replace an injury. The pool owns both the voice and its short-lived key. */
function playReaction({ damage, headshot, lethal, pos, local, victim, distant = false, gain = 1 }) {
  if (!local && !distant) {
    gain *= foleyLevel(pos, 65);
    if (!gain) return;
  }
  const key = local ? localVictim : victim;
  const previous = reactions.get(key);
  if (previous?.until > engine.now) {
    if (!lethal || previous.lethal) return;
    if (previous.start === engine.now) pool.release(previous.output);
    else fadeVoice(previous.output, .018);
  }
  painHitVariant = painHitVariant < 0 ? Math.floor(Math.random() * 3)
    : (painHitVariant + 1 + Math.floor(Math.random() * 2)) % 3;
  const special = lethal ? (local ? 'human.death.self' : 'human.death.far')
    : headshot ? 'human.pain.head' : null;
  const custom = special && samples.getBuffer(special);
  const choice = custom ? { slot: special, rate: 1 }
    : painSampleChoice(lethal || headshot ? 1 : damage / 50, painHitVariant, slot => samples.getBuffer(slot));
  // The shipped bank has three severe vocal takes. Let the final reaction sit
  // lower in the throat than a hit, with its own weight settling afterwards.
  if (choice && !custom) {
    choice.rate *= reactionRate(local ? null : victim);
    if (lethal) choice.rate *= headshot ? .95 : .90;
  }
  const recorded = choice && samples.getBuffer(choice.slot).duration / choice.rate;
  const lifetime = Math.max(lethal ? 1.35 : .82, recorded || 0) + .05;
  if (local) {
    sfx.stopPainMoans();
    stopBreath();
    localVocalUntil = engine.now + lifetime;
  }
  const routing = local ? { priority: 1 } : distant ? { lowpass: 1550 } : worldOutputOptions(pos, 'voice');
  const output = pool.acquireHuman(routing, lifetime);
  output.gain.value = gain * (local ? .52 : .4) * (lethal ? 1.12 : 1);
  if (key != null) {
    reactions.set(key, { output, lethal, start: engine.now, until: engine.now + lifetime });
    addCleanup(output, () => {
      if (reactions.get(key)?.output === output) reactions.delete(key);
    });
  }
  if (!choice || !samples.play(choice.slot, output, choice)) {
    synthPainVoice(output, primitives, addCleanup, { damage, headshot, lethal, self: local });
  }
  if (lethal && !custom) {
    const delay = headshot ? .43 : primitives.rnd(.52, .68);
    bodyImpact(output, primitives, primitives.nowT(delay), local ? .88 : .7);
  }
  if (distant) sendEcho(output, primitives, .1, engine.echoIn, addCleanup);
}

function soleFallback(output, surface, gain, pan = 0) {
  const [frequency, duration] = SOLE_SCUFF[surface];
  const at = primitives.nowT();
  primitives.hiss(output, { t0: at, filter: 'lowpass', f: 310, q: .7, att: .009,
    sweepTo: 130, sweepMs: .08, dec: .145, g: .8 * gain, pan });
  primitives.hiss(output, { t0: at + .009, filter: 'bandpass', f: frequency, q: 1.2,
    rate: primitives.rnd(.85, 1.13), att: duration * .17, dec: duration,
    g: (surface === 'cloth' ? .13 : .32) * gain, pan });
}

function ensureAudioModules() {
  if (!engine.ctx || engine.ctx.state === 'closed') return false;
  if (!pool) pool = new VoicePool(engine);
  if (!flameLoops) {
    flameLoops = new FlameLoops(engine, pool,
      () => samples?.getBuffer('weapons.flamethrower.loop'));
  }
  if (!minigunMotor) minigunMotor = new MinigunMotor(engine, pool);
  if (!primitives) primitives = createVoices(engine);
  if (!samples) {
    samples = new LocalSampleBank({
      getContext: () => engine.ctx,
      addCleanup,
    });
  }
  if (!menuMusic) {
    menuMusic = new MenuMusicLoop({
      getContext: () => engine.ctx,
      getDestination: () => engine.musicDestination,
      volume: menuMusicVolume,
    });
  }
  return true;
}

function run(kind, callback) {
  return engine.queueOrRun(kind, () => {
    if (ensureAudioModules()) callback();
  });
}

function playQuarryContact(block, position, grabbing) {
  const pos = positionFrom(position);
  if (!pos || pos.length !== 3 || !pos.every(Number.isFinite)) return false;
  const material = quarryMaterial(block);
  if (material === 'air' && (grabbing || block !== 0)) return false;
  return run('impact', () => {
    const output = pool.acquire({ ...worldOutputOptions(pos, 'impact'), priority: 1 }, .72);
    quarryContact(output, primitives, samples, material, grabbing);
  });
}

function loadBuiltInSamples() {
  if (!samples) return Promise.resolve(Object.freeze({ loaded: 0, failed: 0 }));
  if (!builtInSamplesPromise) {
    builtInSamplesPromise = samples.load(BUILTIN_SAMPLE_MANIFEST).catch(() =>
      Object.freeze({ loaded: 0, failed: Object.keys(BUILTIN_SAMPLE_MANIFEST).length }));
  }
  return builtInSamplesPromise;
}

// A transient download or decode failure while the menu warms up must not
// leave an entire match on the procedural fallback. Reuse complete buffers
// and retry only missing slots once, even if several gestures call init().
function prepareLiveSamples() {
  const bank = samples;
  liveSamplesPromise ??= loadBuiltInSamples().then(result => {
    if (!result.failed || bank !== samples) return result;
    return bank.loadMissing(BUILTIN_SAMPLE_MANIFEST);
  });
  return liveSamplesPromise;
}

function addCleanup(output, cleanup) {
  pool.addCleanup(output, cleanup);
}

// The synthetic layer sits 12 dB under its recording. Across the field the recording covers it, and it is most
// of a shot's graph. The bolt guns keep theirs: it carries their echo.
function layerLost(key, options) {
  if (key === 'sniper' || key === 'kraber') return false;
  return !!positionOf(options) && listenerDistance(positionOf(options)) > byLoad(40, 32, 20, 10);
}

function createReportLayer(output, gain) {
  const layer = primitives.createGain();
  layer.gain.value = Math.max(0, Math.min(1, Number(gain) || 0));
  layer.connect(output);
  addCleanup(output, () => layer.disconnect());
  return layer;
}

// ---------------------------------------------------------------------------
// Conquest sample bank (slots `cq.<group>.<n>` from audio/conquest-bank.js,
// decoded only for a Conquest match). Each Conquest cue prefers a decoded
// variant and keeps its procedural voice as the fallback, so the menu, the
// other modes and a match whose bank is still loading sound as before.
// ---------------------------------------------------------------------------
const CQ_PREFIX = 'cq.';
const CQ_MAX_VARIANTS = 8;
const cqLastVariant = new Map();
let conquestBankPromise = null;
let conquestBankGeneration = 0;
/** Seconds before each retry of the Conquest files that failed to fetch or decode. */
export const CONQUEST_BANK_RETRIES = Object.freeze([5, 20]);

/**
 * Load `manifest` into the sample bank; files that fail are retried in the
 * background (CONQUEST_BANK_RETRIES) until the bank is unloaded. Resolves with
 * the first attempt's result.
 */
function loadConquestSlots(manifest, fetchImpl, generation, attempt) {
  return samples.load(manifest, fetchImpl)
    .catch(() => Object.freeze({ loaded: 0, failed: Object.keys(manifest).length }))
    .then(result => {
      if (result.failed > 0 && attempt < CONQUEST_BANK_RETRIES.length && typeof setTimeout === 'function') {
        const timer = setTimeout(() => {
          if (generation !== conquestBankGeneration || !samples) return;
          const missing = Object.fromEntries(Object.entries(manifest).filter(([slot]) => !samples.getBuffer(slot)));
          if (Object.keys(missing).length) void loadConquestSlots(missing, fetchImpl, generation, attempt + 1);
        }, CONQUEST_BANK_RETRIES[attempt] * 1000);
        timer?.unref?.();
      }
      return result;
    });
}
/** Decoded mix levels (bank loops sit near -18 LUFS, one-shots peak at -3.5 dBFS). */
export const CONQUEST_MIX = Object.freeze({
  tank: 0.55, jeep: 0.42, rotor: 0.62, plane: 0.62,
  cannon: 1.2, cannonSelf: 0.9, distant: 0.85, blast: 1, gunShot: 0.85, gunLoop: 0.5, chin: 0.62, chinSelf: 0.5,
  burning: 0.5, cue: 0.32, missile: 0.5, turret: 0.38, wade: 0.5, descent: 0.35, bullet: 0.7, debris: 0.85,
});
/**
 * Per-take level trims (dB, by variant index) from the loudest 100 ms of each
 * file, so one-shots of a group land near a common level: coax shots about
 * -13 dB and HMG shots about -11 dB (the infantry rifle sits near -10 dB), the
 * AA airbursts within 1 dB of each other and closer to the rocket blasts, and
 * the CIWS-sourced jet burst level with its ground-heard take. The master
 * limiter catches the hotter peaks.
 */
export const CONQUEST_TRIM_DB = Object.freeze({
  'cq.gun.coaxMG': Object.freeze([7.5, 8, 7]),
  'cq.gun.hmg': Object.freeze([6, 6.5, 5.5]),
  'cq.blast.airburst': Object.freeze([5, 6]),
  'cq.gun.planeCannon': Object.freeze([1.5]),
});
/** Seconds a recorded distant boom keeps its voice (the old procedural far layer lasted 2.4-3 s). */
export const FAR_BOOM_HOLD = 3;
/** Hull-hit sounds per window, like the bullet-impact and debris budgets. */
export const HULL_HIT_SOUND = Object.freeze({ window: 0.25, budget: 4, selfBudget: 6 });
/** Engine loop layers per hull kind: [layer, bank group]. */
const SAMPLED_VEHICLE_LAYERS = Object.freeze({
  tank: Object.freeze([['idle', 'cq.tank.idle'], ['rev', 'cq.tank.rev'], ['tracks', 'cq.tank.tracks'], ['pivot', 'cq.tank.pivot']]),
  jeep: Object.freeze([['idle', 'cq.jeep.idle'], ['drive', 'cq.jeep.drive'], ['tyres', 'cq.jeep.tyres'], ['rattle', 'cq.jeep.rattle']]),
  helicopter: Object.freeze([['ext', 'cq.heli.ext'], ['distant', 'cq.heli.distant'], ['cabin', 'cq.heli.cockpit']]),
  gunship: Object.freeze([['ext', 'cq.heli.ext'], ['distant', 'cq.heli.distant'], ['cabin', 'cq.heli.cockpit']]),
  transport: Object.freeze([['ext', 'cq.transport.ext'], ['distant', 'cq.heli.distant'], ['cabin', 'cq.transport.cabin']]),
  plane: Object.freeze([['ext', 'cq.jet.ext'], ['low', 'cq.jet.low'], ['burner', 'cq.jet.burner']]),
  // The boat's outboards are procedural. The wade loop supplies the water rush.
});
/** Hatch takes per hull kind: [enter, exit]. */
const HATCH_GROUPS = Object.freeze({
  tank: ['cq.hatch.tankEnter', 'cq.hatch.tankExit'], jeep: ['cq.hatch.jeepEnter', 'cq.hatch.jeepExit'],
  transport: ['cq.hatch.cabin', 'cq.hatch.cabin'], helicopter: ['cq.hatch.canopy', 'cq.hatch.canopy'], gunship: ['cq.hatch.canopy', 'cq.hatch.canopy'], plane: ['cq.hatch.canopy', 'cq.hatch.canopy'],
});
const DESTRUCTION_GROUPS = Object.freeze({ tank: 'cq.destroy.tank', jeep: 'cq.destroy.jeep', helicopter: 'cq.destroy.heli', gunship: 'cq.destroy.heli',
  transport: 'cq.destroy.heli', plane: 'cq.destroy.jet', boat: 'cq.destroy.jeep' });
const BULLET_SURFACES = Object.freeze({ grass: 'dirt', gravel: 'dirt', sand: 'dirt', wood: 'wood', metal: 'metal',
  water: 'water', stone: 'stone', glass: 'glass', cloth: 'cloth' });
/** Bullet impacts: audible radius (m), budget per window, ricochet share of stone/metal hits. */
export const BULLET_IMPACT_SOUND = Object.freeze({ range: 45, window: 0.25, budget: 8, ricochetRange: 30, ricochet: 0.12 });
export const DEBRIS_SOUND = Object.freeze({ window: 0.15, budget: 5, range: 90 });
/**
 * Creaks, debris and wall contacts use the Conquest groups when decoded,
 * or the smaller structure bank already loaded in all other modes.
 */
function structureGroup(name) {
  const conquest = name === 'creak' ? 'cq.amb.creak' : `cq.${name}`;
  if (cqHas(conquest) || cqSlots(conquest).length) return conquest;
  const shared = `structure.${name}`;
  return cqHas(shared) || cqSlots(shared).length ? shared : null;
}

/** Loose material and whole-block breaks use the shared debris takes when
 * available. A contact with intact glass uses a tap, never a shatter. */
function fractureSlot(kind) {
  const group = structureGroup(`debris.${kind}`);
  if (group) return cqPick(group);
  if (samples.getBuffer(`impact.${kind}`)) return `impact.${kind}`;
  return (kind === 'glass' && cqPick('pickaxe.break.glass')) || cqPick(`pickaxe.dig.${kind}`);
}

function fractureFallback(output, kind, gain, delay = 0) {
  const at = primitives.nowT(delay);
  if (kind === 'glass') impactGlass(output, primitives, gain, at);
  else if (kind === 'metal') impactMetal(output, primitives, gain, at);
  else genericImpact(output, primitives, IMPACT_PARAMS[kind] || IMPACT_PARAMS.stone, gain, at);
}
/** Collapse sounds: creaks heard within `creakRange` m, at most `budget` landings per `window` s. */
export const STRUCTURE_SOUND = Object.freeze({ creakRange: 90, window: 0.2, budget: 3, creakBudget: 2 });
const STRUCTURE_MATERIALS = Object.freeze({
  stone: Object.freeze({ rate: .69, lowpass: 2150 }), wood: Object.freeze({ rate: .78, lowpass: 3200 }),
  metal: Object.freeze({ rate: .97, lowpass: 4400 }), glass: Object.freeze({ rate: .92, lowpass: 7400 }),
});

/** An entire landing shares one positional voice, including the late chips.
 * Count far rolls against the same budget as landings in hearing range. */
function structureLanding(pos, n, speed, material, crumble) {
  const at = positionFrom(pos);
  if (!at || at.length !== 3 || !at.every(Number.isFinite)) return;
  if (!Object.hasOwn(STRUCTURE_MATERIALS, material)) material = 'stone';
  const distance = listenerDistance(at);
  if (distance > VEHICLE_SOUND.farRange) return;
  const size = Math.max(.1, Math.min(1.6, Math.sqrt(Math.max(1, Number(n) || 1)) / 12));
  const hard = crumble ? .4 : Math.max(.2, Math.min(1.4, (Number(speed) || 0) / 10));
  const heavy = !crumble && size > .6;
  if (!heavy && distance > VEHICLE_SOUND.thumpFrom) return;
  run(crumble ? 'structureCrumble' : 'structureImpact', () => {
    if (!cqBudget('structureImpact', STRUCTURE_SOUND.window, STRUCTURE_SOUND.budget)) return;
    if (heavy) farLayer(at, { gain: .35 * size, low: 44, lifetime: 2 });
    if (distance >= VEHICLE_SOUND.crackTo) return;
    const handover = nearHandover(distance);
    const level = Math.min(1.35, (.45 + .55 * size) * (.55 + .45 * hard)) * handover.gain;
    const delay = handover.delay + (cqBudgets.get('structureImpact').length - 1) * primitives.rnd(.026, .046);
    const output = pool.acquire({ pos: at, priority: heavy ? 2 : 1, range: 'far', acousticKind: 'impact' }, 1.8 + delay);
    const slot = fractureSlot(material);
    const rate = (1 - .19 * Math.min(1, size)) * primitives.rnd(.92, 1.05);
    if (!slot || !samples.play(slot, output, { gain: CONQUEST_MIX.debris * level, rate, delay })) {
      fractureFallback(output, material, level, delay);
    } else if (heavy) {
      // The next piece is smaller, later and higher. Never double the
      // identical recording on the single-take mobile bank.
      const next = fractureSlot(material);
      if (next && next !== slot) samples.play(next, output, { gain: .39 * level, rate: rate * 1.19,
        delay: delay + primitives.rnd(.09, .24) });
    }
    renderStructureThump(output, primitives, {
      size: size * (crumble ? .55 : 1), hard, material, gain: level * (crumble ? .53 : 1), delay,
    });
  });
}
/** Jet flyby takes: seconds from the start of each file to its loudest pass. */
export const JET_FLYBY_PEAKS = Object.freeze([3.1, 2.1, 4.5]);
const SOUND_SPEED = 343;
const turretLoops = new Map();
const wadeLoops = new Map();
const chuteLoops = new Map();
const gunShots = new Map();
const cqBudgets = new Map();
/** Pending shell pass voices by projectile id: { output, passAt } (audio clock). */
const shellPasses = new Map();
const aircraftCues = new Map();

/** Decoded variants of a bank group, in slot order. */
function cqSlots(group) {
  const slots = [];
  if (!samples) return slots;
  for (let i = 1; i <= CQ_MAX_VARIANTS; i++) {
    const slot = `${group}.${i}`;
    if (samples.getBuffer(slot)) slots.push(slot);
  }
  return slots;
}

function cqHas(group) {
  return !!samples?.getBuffer(`${group}.1`);
}

/** Random variant that never repeats the previous pick of the same group. */
function cqPick(group, random = Math.random) {
  const slots = cqSlots(group);
  if (slots.length <= 1) return slots[0] || null;
  let index = Math.floor(random() * slots.length) % slots.length;
  if (slots[index] === cqLastVariant.get(group)) index = (index + 1) % slots.length;
  cqLastVariant.set(group, slots[index]);
  return slots[index];
}

/** Sliding budget so a burst of block breaks or bullet hits cannot flood the pool. */
function cqBudget(name, window, budget) {
  const now = engine.now;
  const list = cqBudgets.get(name) || [];
  while (list.length && now - list[0] > window) list.shift();
  if (list.length >= budget) { cqBudgets.set(name, list); return false; }
  list.push(now);
  cqBudgets.set(name, list);
  return true;
}

/**
 * One random variant of `group` as its own pooled voice (`voice`: VoicePool
 * options). Returns the output, or null when nothing has decoded (the caller
 * then plays its procedural voice).
 */
function cqOneShot(group, voice, { gain = 1, rate = 1, delay = 0, offset = 0, echo = 0, slot: forced = null, hold = Infinity } = {}) {
  const slot = forced || cqPick(group);
  const buffer = slot ? samples.getBuffer(slot) : null;
  if (!buffer) return null;
  const speed = Math.max(0.25, Math.min(4, rate));
  const skip = Math.max(0, Math.min(buffer.duration - 0.01, offset));
  const wait = Math.max(0, delay);
  const length = Math.max(0.05, (buffer.duration - skip) / speed);
  // `hold`: the voice ends (with a 0.6 s fade) after this many seconds of sound.
  const held = Number.isFinite(hold) && hold > 0.7 && hold < length;
  const output = pool.acquire(voice, (held ? hold : length) + wait + 0.05);
  const trim = CONQUEST_TRIM_DB[group]?.[Number(slot.slice(group.length + 1)) - 1] || 0;
  if (!samples.play(slot, output, { gain: gain * 10 ** (trim / 20), rate: speed, delay: wait, offset: skip })) return null;
  // Passes, mechanical tails and cockpit cues can start mid-waveform.
  const level = output.gain.value;
  if (skip > 0) {
    output.gain.setValueAtTime(0, engine.now + wait);
    output.gain.linearRampToValueAtTime(level, engine.now + wait + 0.008);
  }
  if (held) {
    try {
      const end = engine.now + wait + hold;
      output.gain.setValueAtTime(level, end - 0.6);
      output.gain.linearRampToValueAtTime(0, end);
    } catch { /* closed */ }
  }
  if (echo > 0) sendEcho(output, primitives, echo, engine.echoIn, addCleanup);
  return output;
}

/** A looping BufferSource of `group` (variant `variant`) for refreshLoop voices. */
function cqLoopSource(voice, group, { variant = 1, level = 1, rate = 1, dest = voice.gain, offset = 0 } = {}) {
  const buffer = samples?.getBuffer(`${group}.${variant}`) || samples?.getBuffer(`${group}.1`);
  if (!buffer) return null;
  const source = voice.ctx.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  source.playbackRate.value = rate;
  source.loopOffset = Math.max(0, Math.min(buffer.duration - 0.01, offset));
  const mix = voice.ctx.createGain();
  mix.gain.value = level;
  source.connect(mix).connect(dest);
  voice.sources.push(source);
  voice.nodes.push(mix);
  return { source, mix };
}

/** The engine can run before the optional road, cabin or burner takes arrive. */
function sampledVehicleReady(kind) {
  const layers = SAMPLED_VEHICLE_LAYERS[kind];
  return !!layers && cqHas(layers[0][1]) && (ROTOR_KINDS.has(kind) || cqHas(layers[1][1]));
}

const CABIN_CUTOFF = Object.freeze({ tank: 1550, jeep: 4900, gunship: 3500, helicopter: 3500, transport: 5100, plane: 1370 });
const TRACK_GRIT = [['grit', 'cq.jeep.tyres']];

/** Sampled engine voice: looped layers (random start points) into a tone filter and the level gain. */
function createSampledVehicleVoice(ctx, output, key, kind, at, self) {
  const gain = ctx.createGain();
  gain.gain.value = 0;
  const tone = ctx.createBiquadFilter();
  tone.type = 'lowpass';
  // Boarding changes the output graph. Start the new one at cabin tone
  // immediately so a late decode never sweeps in from the exterior sound.
  tone.frequency.value = self ? CABIN_CUTOFF[kind] : 18000;
  tone.Q.value = 0.5;
  tone.connect(gain).connect(output);
  return { ctx, output, key, kind, self, sampled: true, gain, tone, layers: {}, sources: [], nodes: [tone, gain], last: at, end: at };
}

function addVehicleLayers(voice, at, groups) {
  const { ctx, tone, layers, sources, nodes } = voice;
  for (const [name, group] of groups) {
    if (layers[name]) continue;
    const buffer = samples.getBuffer(`${group}.1`);
    if (!buffer) continue;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const level = ctx.createGain();
    level.gain.value = 0;
    const belt = voice.shoes && (name === 'tracks' || name === 'pivot' || name === 'grit');
    source.connect(level).connect(belt ? voice.shoes : tone);
    // The full jeep take contains three clunks unrelated to game events.
    // Two steady sections have matching waveform edges at these 48 kHz frames.
    if (group === 'cq.jeep.drive' && buffer.duration > 5.86) {
      const [start, end] = Math.random() < 0.5 ? [18984, 114503] : [191000, 280816];
      source.loopStart = start / 48000;
      source.loopEnd = end / 48000;
    }
    // Identical hulls side by side must not phase.
    const from = source.loopStart || 0, to = source.loopEnd || buffer.duration;
    source.start(at, from + Math.random() * Math.max(0, to - from - 0.05));
    layers[name] = { source, level };
    sources.push(source);
    nodes.push(level);
  }
}

// Keep a single transmission path through the hull and the spatial pool.
// In the cabin the running gear shifts subtly toward the faster tread. To
// listeners outside, the panner alone determines which side it comes from.
function fitRunningGear(voice) {
  const { ctx, self, tone, nodes } = voice;
  const filter = voice.shoes = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = -2;
  filter.frequency.value = self ? 1450 : 8000;
  nodes.push(filter);
  if (self && ctx.createStereoPanner) {
    voice.lean = ctx.createStereoPanner();
    nodes.push(voice.lean);
    filter.connect(voice.lean).connect(tone);
  } else filter.connect(tone);
}

/**
 * Drive the sampled layers from the snapshot state: speed crossfades idle and
 * load loops and pitches them, track speed runs the track clatter (pivot
 * squeal when the tracks turn faster than the hull moves), rotor speed and
 * engine power pitch the aircraft, and Doppler bends a passing aircraft.
 * Returns the voice level.
 */
function tuneSampledVehicleVoice(voice, options, speed, trackSpeed, at, pos, doppler, treads) {
  // An optional gravel layer can decode before the running gear. Count
  // the named layers so it cannot hide a missing required loop.
  if (!voice.loaded) {
    const required = SAMPLED_VEHICLE_LAYERS[voice.kind];
    addVehicleLayers(voice, at, required);
    voice.loaded = required.every(([name]) => voice.layers[name]);
  }
  const layers = voice.layers;
  const set = (layer, level, rate) => {
    if (!layer) return;
    layer.level.gain.cancelScheduledValues(at);
    layer.level.gain.setTargetAtTime(Math.max(0, level), at, 0.08);
    if (rate) {
      layer.source.playbackRate.cancelScheduledValues(at);
      layer.source.playbackRate.setTargetAtTime(Math.max(0.3, Math.min(2.5, rate * doppler)), at, 0.09);
    }
  };
  const quarter = Math.PI / 2;
  // An empty coasting vehicle keeps its running gear. With only passengers
  // left aboard it keeps a quiet idle until the driver returns.
  const running = options?.engineOn !== false && options?.occupied !== false;
  const idle = running ? 1 : options?.occupied ? 0.62 : 0;
  if (treads) {
    // Let the exterior retain sharp detail close by. In-cabin, put the
    // low chassis response ahead of the sound outside the closed hull.
    const { power, rpm, rolling, turn, hardness, balance } = treads;
    const near = voice.self ? 1 : Math.max(0, 1 - listenerDistance(pos) / 75);
    voice.shoes.frequency.cancelScheduledValues(at);
    voice.shoes.frequency.setTargetAtTime(voice.self ? 620 + 1770 * hardness : 1300 + near * 9200 * hardness, at, 0.1);
    if (voice.lean) {
      voice.lean.pan.cancelScheduledValues(at);
      voice.lean.pan.setTargetAtTime(balance, at, 0.08);
    }
    if (treads.grit && !layers.grit) addVehicleLayers(voice, at, TRACK_GRIT);
    set(layers.idle, treads.idle, 0.92 + power * 0.24);
    set(layers.rev, treads.rev, rpm);
    set(layers.tracks, treads.tracks, treads.trackRate);
    set(layers.pivot, treads.scrape, 0.72 + 0.22 * turn + 0.17 * rolling);
    set(layers.grit, treads.grit, 0.55 + rolling * 0.61);
    return CONQUEST_MIX.tank * treads.level;
  }
  if (voice.kind === 'tank') {
    const drive = driveState(voice, speed, options?.reverse, at);
    // At full neutral steer each track moves only about 1.33 m/s.
    const pivot = vehicleUnit((trackSpeed - speed - 0.16) / 1.18) * vehicleUnit(1 - speed / 5);
    const load = running ? vehicleUnit(speed / 12 + pivot * 0.45 + drive.load * 0.21) : 0;
    const tracks = Math.sqrt(vehicleUnit(trackSpeed / 10));
    const scale = voice.chassis === 'aa' ? 1.095 : 1;
    set(layers.idle, idle * Math.cos(load * quarter), scale * (1 + load * 0.24));
    set(layers.rev, Math.sin(load * quarter) * 0.95, scale * (0.78 + load * 0.39));
    set(layers.tracks, tracks * (options?.wading ? 0.32 : voice.self ? 0.51 : 0.75), 0.52 + tracks * 0.74);
    set(layers.pivot, pivot * (options?.wading ? 0.19 : 0.74), 0.8 + pivot * 0.24);
    return CONQUEST_MIX.tank * (voice.self ? 0.68 : 1) * (0.72 + 0.28 * Math.max(load, tracks));
  }
  if (voice.kind === 'jeep') {
    const drive = driveState(voice, speed, options?.reverse, at);
    const load = running ? vehicleUnit(speed / 5 + drive.load * 0.24) : 0;
    const truck = voice.chassis === 'artillery';
    const scale = truck ? 0.8 : 1;
    const road = vehicleUnit(speed / 18);
    set(layers.idle, idle * Math.cos(load * quarter), scale * (1 + load * 0.23));
    set(layers.drive, Math.sin(load * quarter) * (0.86 + 0.17 * drive.load - 0.31 * drive.shift), drive.rate * scale);
    set(layers.tyres, options?.wading ? 0 : Math.sqrt(road) * (voice.self ? 0.34 : 0.53), 0.63 + road * 0.61);
    set(layers.rattle, vehicleUnit(speed / 9) * (truck ? 0.23 : 0.16), 0.76 + road * 0.33);
    return CONQUEST_MIX.jeep * (voice.self ? 0.81 : 1) * (0.76 + 0.24 * road);
  }
  if (ROTOR_KINDS.has(voice.kind)) {
    const rotor = vehicleUnit(options?.rotorSpeed);
    const far = voice.self || !layers.distant ? 0 : vehicleUnit((listenerDistance(pos) - 60) / 90);
    const load = vehicleUnit(options?.collective);
    const rate = 0.32 + 0.68 * rotor;
    const cabin = voice.self && layers.cabin;
    set(layers.ext, cabin ? 0.16 + 0.34 * load : Math.cos(far * quarter), rate);
    set(layers.distant, Math.sin(far * quarter) * 0.79, rate * (voice.kind === 'transport' ? 0.85 : 1));
    set(layers.cabin, cabin ? 1 : 0, 0.43 + 0.57 * rotor);
    const strain = 0.72 + 0.16 * vehicleUnit(speed / 34) + 0.26 * load;
    return CONQUEST_MIX.rotor * rotor * strain * (voice.self ? 0.62 : 1);
  }
  const power = vehicleUnit(options?.enginePower);
  const ram = vehicleUnit(speed / 60);
  set(layers.low, Math.cos(power * quarter), 0.78 + power * 0.19);
  set(layers.ext, Math.sin(power * quarter), 0.83 + power * 0.24 + ram * 0.04);
  set(layers.burner, vehicleUnit((power - 0.8) / 0.2) * (voice.self ? 0.51 : 0.9), 0.92 + ram * 0.12);
  return CONQUEST_MIX.plane * (0.36 + 0.54 * power + 0.1 * ram);
}

/** One faint aftertone per nearby volley. Leave the leading edge clear. */
function flashbangRing(pos) {
  if (!pos || !engine.listenerPos?.()) return;
  const proximity = Math.max(0, 1 - listenerDistance(pos) / 15);
  if (!proximity) return;
  run('flashbang', () => {
    if (!cqBudget('earRing', 1.15, 1)) return;
    const output = pool.acquire(null, 1.15);
    const at = primitives.nowT(.06);
    const hz = primitives.rnd(2700, 3060);
    primitives.tone(output, { t0: at, f0: hz, f1: hz * .983, att: .077,
      dec: .4 + proximity * .55, g: .024 * proximity ** 2 });
    primitives.hiss(output, { t0: at, f: hz, q: 2.4, att: .062, dec: .62, g: .055 * proximity });
  });
}

/**
 * Conquest bank group of a blast: water geyser over a fluid block, tank AP
 * (2.5 m) or HE (5.5 m) shell, AA airburst, jet bomb (HE take), rocket,
 * 25 mm pop, limpet, frag.
 */
export function conquestBlastGroup(type, detail = null) {
  if (detail?.fluid && type !== 'pulse') return 'cq.blast.water';
  const weapon = detail?.vehicleWeapon;
  if (type === 'shell') return weapon === 'tankAP' || (!weapon && Number(detail?.radius) > 0 && Number(detail.radius) < 4)
    ? 'cq.blast.ap' : 'cq.blast.he';
  if (weapon === 'aaMissile' || type === 'stinger') return 'cq.blast.airburst';
  // Rocket truck: a cluster carrier opening in the air (its burst event, radius 4) pops like an airburst; an HE rocket lands like an HE shell.
  if (weapon === 'artyCluster' && Number(detail?.radius) <= 4) return 'cq.blast.airburst';
  if (weapon === 'artyRocket' || weapon === 'artyCluster') return 'cq.blast.he';
  // The jet's bomb lands with the heaviest take the bank has: the HE shell's.
  if (type === 'bomb') return 'cq.blast.he';
  // Vehicle shells present as 'seed' (chin cannon, flak): keep their autocannon pop.
  if (type === 'seed' && (weapon === 'chinCannon' || weapon === 'flak35')) return 'cq.blast.autocannon';
  return { rocket: 'cq.blast.rocket', seed: 'cq.blast.frag', frag: 'cq.blast.frag', limpet: 'cq.blast.limpet' }[type] || null;
}

/** Retire a pooled one-shot early with a short fade. */
function fadeVoice(output, fade = 0.2) {
  const ctx = engine.ctx;
  if (!output || !ctx || ctx.state === 'closed') return;
  try {
    output.gain.cancelScheduledValues(ctx.currentTime);
    output.gain.setValueAtTime(output.gain.value, ctx.currentTime);
    output.gain.linearRampToValueAtTime(0, ctx.currentTime + fade);
  } catch {}
  pool?.refresh(output, null, fade);
}

/** A rotor transient and a flyby both belong to the moving airframe. */
function bindAircraftCue(id, output, lifetime) {
  if (id == null || !output) return;
  const previous = aircraftCues.get(id);
  if (previous) fadeVoice(previous.output, 0.11);
  aircraftCues.set(id, { output, until: engine.now + lifetime });
  pool.addCleanup(output, () => {
    if (aircraftCues.get(id)?.output === output) aircraftCues.delete(id);
  });
}

/**
 * Conquest bank gun voices. Coax and HMG play one recorded round per
 * authoritative shot. Rotary sounds stay attached to the moving mount and
 * use one sustained loop with a single mechanical release on the audio clock.
 */
function sampledGun(key, at, weapon, self, heat) {
  const pos = self ? null : at;
  if (weapon === 'coaxMG' || weapon === 'hmg') {
    const group = `cq.gun.${weapon}`;
    if (!cqHas(group)) return false;
    run('vehicleGun', () => {
      const output = cqOneShot(group, { pos, priority: 2 }, {
        gain: CONQUEST_MIX.gunShot * (self ? 0.8 : 1),
        rate: 0.97 + Math.random() * 0.06 + heat * 0.03,
      });
      if (!output) return;
      const shots = gunShots.get(key) || [];
      shots.push(output);
      while (shots.length > 3) fadeVoice(shots.shift(), 0.03);
      gunShots.set(key, shots);
      pool.addCleanup(output, () => {
        const index = shots.indexOf(output);
        if (index >= 0) shots.splice(index, 1);
        if (!shots.length && gunShots.get(key) === shots) gunShots.delete(key);
      });
    });
    return true;
  }
  const jet = weapon === 'planeCannon';
  if (!jet && weapon !== 'doorMinigun') return false;
  const last = gunLoops.get(key)?.take;
  const boundary = last === 'cq.gun.planeCannonFar' ? 110 : last === 'cq.gun.planeCannon' ? 130 : 120;
  const far = jet && !self && listenerDistance(at) > boundary && cqHas('cq.gun.planeCannonFar');
  const take = far ? 'cq.gun.planeCannonFar' : `cq.gun.${weapon}`;
  if (!cqHas(take)) return false;
  run('vehicleGun', () => {
    const trim = CONQUEST_TRIM_DB[take]?.[0] ?? 0;
    refreshLoop(gunLoops, key, {
      take, pos, priority: 2, range: jet ? 'far' : 'near', hold: 0.13, fade: 0.065, max: VEHICLE_SOUND.maxGunLoops,
      level: (jet ? 0.84 : CONQUEST_MIX.gunLoop) * (self ? 0.82 : 1) * 10 ** (trim / 20),
      create: (voice) => {
        const { source } = cqLoopSource(voice, take, { offset: jet ? 0 : Math.random() * 2 });
        if (jet) {
          // Start with the attack, then cycle the steady section of the 48 kHz recording.
          source.loopStart = (far ? 9676 : 11720) / 48000;
          source.loopEnd = (far ? 43217 : 64755) / 48000;
        }
        source.onended = () => {
          if (gunLoops.get(key) !== voice || !pool || voice.ctx.state !== 'running') return;
          // Skip the live rounds at the front of the spin-down recording.
          if (!far) cqOneShot(jet ? take : 'cq.gun.doorMinigunStop', { pos: voice.origin, priority: 1 }, {
            gain: self ? 0.48 : 0.57, offset: jet ? 1.72 : 0.43,
          });
          pool.release(voice.output);
        };
      },
      retune: (voice, now) => {
        voice.origin = pos;
        voice.sources[0].playbackRate.setTargetAtTime(0.988 + heat * 0.036, now, 0.12);
      },
    });
  });
  return true;
}

/**
 * Line a pass-by take up with the closest approach: `delay` is the time until
 * the pass, `peak` the loudest moment in the file. Returns { delay, offset }.
 */
export function alignPeak(delay, peak) {
  const until = Math.max(0, Number(delay) || 0);
  return until >= peak ? { delay: until - peak, offset: 0 } : { delay: 0, offset: peak - until };
}

export const sfx = {
  init() {
    if (!engine.ensure()) return Promise.resolve(this);
    ensureAudioModules();
    void cosmeticAudio.preload();
    return Promise.all([engine.resume(), prepareLiveSamples()]).then(() => this);
  },

  unlock() {
    if (!engine.ensure()) return Promise.resolve(false);
    ensureAudioModules();
    return engine.resume();
  },

  /**
   * Fetch and decode the built-in sample bank in the background. Decoding does
   * not need a running context, so the menu can warm the bank before any
   * gesture; init() and later calls reuse the same one-shot load.
   */
  preloadSamples() {
    if (!engine.ensure()) return Promise.resolve(Object.freeze({ loaded: 0, failed: 0 }));
    ensureAudioModules();
    return loadBuiltInSamples();
  },

  playCosmetic(id, cue) { return cosmeticAudio.play(id, cue); },
  stopCosmetics(cue) { cosmeticAudio.stop(cue); },

  // No queued unlock replay: a stale multikill should never speak over a new life.
  announceKill(cue) { return announcer.play(cue); },
  /** Conquest objective cues render on the shared engine and the single announcer voice. */
  objectiveAudio() { return { engine, announcer, pool, samples }; },
  stopAnnouncer() { announcer.stop(); },

  async dispose() {
    announcer.stop();
    cosmeticAudio.clear();
    this.stopPainMoans();
    localVocalUntil = 0;
    painHitVariant = -1;
    chargeLoop?.dispose();
    chargeLoop = null;
    this.stopVehicleLoops();
    this.stopGlaiveFlights();
    flameLoops?.dispose();
    flameLoops = null;
    minigunMotor?.dispose();
    minigunMotor = null;
    minigunReportIndex = 0;
    pickaxeSwingIndex = 0;
    pickaxeImpactIndex = 0;
    pickaxeVariations = new PickaxeDigVariations();
    menuMusic?.dispose();
    menuMusic = null;
    pool = null;
    primitives = null;
    this.stopVehicleCues();
    samples?.clear();
    samples = null;
    builtInSamplesPromise = null;
    liveSamplesPromise = null;
    conquestBankPromise = null;
    cqLastVariant.clear();
    cqBudgets.clear();
    footstepVariations = new FootstepVariations();
    heartbeatAt = -Infinity;
    panicBreaths.reset();
    await engine.dispose();
  },

  setMasterVolume(value) {
    engine.setMasterVolume(value);
  },

  setMenuMusicVolume(value) {
    const next = Number(value);
    if (Number.isFinite(next)) menuMusicVolume = Math.max(0, Math.min(1, next));
    menuMusic?.setVolume(menuMusicVolume);
  },

  startMenuMusic(fetchImpl) {
    if (!engine.ensure()) return Promise.resolve(false);
    ensureAudioModules();
    void engine.resume();
    return menuMusic.start(fetchImpl);
  },

  stopMenuMusic(fadeSeconds) {
    return menuMusic?.stop(fadeSeconds) || false;
  },

  async loadSamples(manifest, fetchImpl) {
    if (!engine.ensure()) return Object.freeze({ loaded: 0, failed: 0 });
    ensureAudioModules();
    return samples.load(manifest, fetchImpl);
  },

  fire(key, options) {
    const deferred = heldOptions(options);
    if (key === 'flamethrower') {
      if (!engine.ensure()) return;
      ensureAudioModules();
      if (engine.ctx.state !== 'running') { void engine.resume(); return; }
      flameLoops.refresh({ ...worldOutputOptions(deferred, 'fire'), shooterId: deferred?.shooterId });
      return;
    }
    run('fire', () => {
      if (key === 'minigun') {
        // Share the six-output rapid-fire budget; the rotary report has its own
        // recording rate, gain and short transient so it stays clear at 1200 RPM.
        const output = pool.acquireFire('lmg', worldOutputOptions(deferred, 'fire'), MINIGUN_REPORT.lifetime);
        if (!pool.live(output)) return;
        const at = engine.ctx.currentTime;
        output.gain.setValueAtTime(output.gain.value, at);
        output.gain.setValueAtTime(output.gain.value, at + MINIGUN_REPORT.lifetime - 0.025);
        output.gain.linearRampToValueAtTime(0, at + MINIGUN_REPORT.lifetime);
        const choice = minigunReportChoice(minigunReportIndex++);
        const sampled = samples.play(choice.slot, output, choice)
          || (choice.slot !== 'weapons.minigun.fire'
            && samples.play('weapons.minigun.fire', output, choice))
          || samples.play('weapons.lmg.fire', output, choice);
        if (sampled && layerLost(key, deferred)) return;
        const reportOutput = sampled ? createReportLayer(output, MINIGUN_REPORT.layerGain) : output;
        renderMinigunReport(reportOutput, primitives, { sampled });
        return;
      }
      const profile = fireReportProfile(key);
      const charge = deferred && !Array.isArray(deferred) && Number.isFinite(deferred.charge)
        ? deferred.charge : 1;
      const output = pool.acquireFire(key, worldOutputOptions(deferred, 'fire'), profile.lifetime);
      if (!pool.live(output)) return;
      if (key === 'knife') {
        const choice = { ...pickaxeSampleChoice(pickaxeSwingIndex++), gain: profile.sampleGain };
        if (samples.play(choice.slot, output, choice)
          || (choice.slot !== 'weapons.knife.fire' && samples.play('weapons.knife.fire', output, choice))) return;
        renderFireReport(key, output, primitives, engine.echoIn, addCleanup, output);
        return;
      }
      // SP-2 DOPPLER: `rounds` 1 is a magazine's last odd round (one report instead of the doublet).
      const rounds = deferred && !Array.isArray(deferred) && deferred.rounds === 1 ? 1 : 2;
      const block = deferred?.block ?? 0;
      const alternate = key === 'doppler' && rounds === 1 || key === 'quarry' && quarryMaterial(block) !== 'air';
      const slot = alternate ? `weapons.${key}.fire.2` : infantryFireSlot(samples, key);
      const take = fireSampleProfile(key, charge);
      // DOPPLER's two recorded pulses must stay exactly 33 ms apart.
      if (key !== 'doppler') take.rate *= primitives.rnd(.978, 1.022);
      const sampled = samples.play(slot, output, take);
      const remote = !!positionOf(deferred);
      if (remote) remoteCycle(output, primitives, samples, key);
      if (sampled && layerLost(key, deferred)) return;
      const reportOutput = sampled
        ? createReportLayer(output, profile.layerGain)
        : output;
      renderFireReport(key, reportOutput, primitives, engine.echoIn, addCleanup, output, {
        includeMechanics: remote,
        charge,
        rounds,
        sampled,
        block,
      });
    });
  },

  stopFlame(shooterId = null) {
    flameLoops?.stop(shooterId);
  },

  stopFlames() {
    flameLoops?.dispose();
  },

  /** Refresh local rotary drive/thermal audio; inactive calls fade it immediately. */
  minigunMotor(spin01, heat01, active = true, overheated = false) {
    if (!active) return minigunMotor?.refresh(spin01, heat01, false, overheated) || false;
    if (!engine.ctx || engine.ctx.state !== 'running') {
      minigunMotor?.stop();
      return false;
    }
    ensureAudioModules();
    return minigunMotor.refresh(spin01, heat01, true, overheated);
  },

  /**
   * Refresh one held item from the current input frame. A release or cancel
   * ends the active voice even if the player already changed slots.
   */
  weaponCharge(level01, active = true, weaponId = null, block = 0) {
    if (!active || engine.ctx?.state !== 'running') {
      chargeLoop?.stop();
      return false;
    }
    if (!ensureAudioModules()) return false;
    chargeLoop ??= new ChargeLoop(engine, pool, samples);
    const level = Math.max(0, Math.min(1, Number(level01) || 0));
    return chargeLoop.refresh(weaponId, level, block);
  },

  quarryGrab(block, position) {
    return playQuarryContact(block, position, true);
  },

  quarryImpact(block, position) {
    return playQuarryContact(block, position, false);
  },

  /** Bolt wall-ricochet crackle at a world position (client-derived from the shared integrator). */
  arcZap(pos) {
    const deferredPos = Array.isArray(pos) ? pos.slice(0, 3) : pos;
    run('arcZap', () => {
      const output = pool.acquire({ pos: deferredPos }, 0.4);
      output.gain.value = 0.9;
      arcZap(output, primitives);
    });
  },

  /** Bastion events share the field voices and their range and priority limits. */
  bastionCue(kind, pos = null, event = {}) {
    // The director emits stage + regroup + supply on a retreat, and
    // extract + wave + lane on the last push. Play one directive per change.
    if (kind === 'bastion_lane' || (kind === 'bastion_stage' && event?.index > 0)) return false;
    if (kind === 'bastion_pickup') return sfx.fieldCue('resupply');
    if (kind === 'bastion_buy') return sfx.fieldCue('powerup', null, { type: event?.item === 'armor' ? 'armor' : 'ammo' });
    if (kind === 'bastion_regroup' || kind === 'bastion_supply') {
      if (!cqBudget('bastion.break', 0.18, 1)) return false;
    } else if (kind === 'bastion_extract' || kind === 'bastion_wave') {
      if (!cqBudget('bastion.wave', 0.18, 1)) return false;
    }
    return sfx.fieldCue(kind, pos, event);
  },

  /** A field cue and its optional recorded texture share one positional voice. */
  fieldCue(kind, pos = null, options = null) {
    if (!Object.hasOwn(FIELD_CUES, kind)) return false;
    const cue = FIELD_CUES[kind];
    const self = !!options?.self;
    const at = self ? null : positionFrom(pos);
    if (!self && pos != null && (!at || at.length !== 3 || !at.every(Number.isFinite))) return false;
    const distance = at ? listenerDistance(at) : 0;
    if (distance > cue.range) return false;
    // Timed cues must not accumulate while the context is locked.
    if (kind === 'bomb_tick' && engine.ctx?.state !== 'running') return false;
    run('fieldCue', () => {
      if (!self && cue.budget && !cqBudget(`field.${kind}`, cue.window, cue.budget)) return;
      const late = cue.range >= VEHICLE_SOUND.farRange && distance > VEHICLE_SOUND.thumpFrom ? distance / SOUND_SPEED : 0;
      const life = (typeof cue.life === 'function' ? cue.life(options) : cue.life) + late;
      const output = pool.acquire({ pos: at, priority: cue.priority, ...(cue.range > 170 ? { range: 'far' } : {}),
        ...(late ? { lowpass: 1600 } : {}), ...(kind === 'boat_board' ? { channel: VEHICLES } : {}) }, life);
      output.gain.value = cue.gain;
      cue.render(output, primitives, options ?? {}, primitives.nowT(late));
      const take = fieldTake(kind, options);
      if (!take) return;
      const [slot, gain, delay] = take;
      if (samples.play(slot, output, { gain, rate: primitives.rnd(0.92, 1.08), delay: late + delay })) {
        // Fade the long splash take within the event's existing lifetime.
        const end = engine.now + life;
        output.gain.setValueAtTime(cue.gain, end - Math.min(0.36, (life - late) * 0.28));
        output.gain.linearRampToValueAtTime(0, end);
      }
    });
    return true;
  },

  /**
   * Air-raid siren at `pos` (refresh while the warning runs); `carry` adds the
   * quiet in-head share of a siren the whole battlefield must hear.
   */
  airRaidSiren(id, pos, { carry = false } = {}) {
    const at = positionFrom(pos);
    if (!at || at.length !== 3 || !at.every(Number.isFinite)) return false;
    const near = fieldLoop(sirenLoops, String(id), at, FIELD_LOOPS.siren, 1, buildSiren);
    return (carry && fieldLoop(sirenLoops, `${id}:carry`, null, FIELD_LOOPS.sirenFar, 1, buildSiren)) || near;
  },

  /** Rushing flood water at `pos` (a breach, a bore front): refresh while it runs, `intensity` 0..1. */
  floodRoar(id, pos, intensity = 1) {
    const at = positionFrom(pos);
    if (!at || at.length !== 3 || !at.every(Number.isFinite)) return false;
    return fieldLoop(floodLoops, String(id), at, FIELD_LOOPS.flood, vehicleUnit(intensity), buildFloodRoar);
  },

  /**
   * Refresh a positional engine drone for one vehicle; call every frame it is
   * heard. A loop that stops being refreshed fades out on the audio clock.
   */
  vehicleLoop(id, pos, kind = 'buggy', options = null) {
    const chassis = kind;
    kind = vehicleHullType(kind); // a hull variant (the AT jeep) sounds like its hull
    // Refreshed every frame, so a suspended context skips it instead of filling
    // the unlock queue with stale drones that would push out real cues.
    if (!engine.ensure() || engine.ctx.state !== 'running') return;
    const key = String(id);
    const deferredPos = positionFrom(pos);
    const aircraft = AIRCRAFT_KINDS.has(kind);
    if (aircraft && (!deferredPos || (ROTOR_KINDS.has(kind)
      ? vehicleUnit(options?.rotorSpeed) <= 0.01
      : !options?.occupied || options?.engineOn === false || vehicleUnit(options?.enginePower) <= 0.01))) {
      this.stopVehicleLoop(key);
      return;
    }
    run('vehicleLoop', () => {
      const ctx = engine.ctx;
      if (!ctx || ctx.state !== 'running') return;
      const at = ctx.currentTime;
      const ground = kind === 'jeep' || kind === 'tank' || kind === 'boat';
      const speed = Math.min(aircraft ? 140 : 30,
        Number.isFinite(options?.speed) ? Math.abs(options.speed) : 0);
      const trackSpeed = Math.min(24, Math.max(speed, Math.abs(options?.trackSpeed || 0)));
      const rpm = ground ? 1 + speed / (kind === 'tank' ? 15 : 12) : 1;
      const fpv = kind === 'fpv';
      const hz = fpv ? VEHICLE_DRONE.fpv + speed * FPV_BUZZ_HZ_PER_MS : (VEHICLE_DRONE[kind] ?? 100) * rpm;
      let targetLevel = fpv ? FPV_LEVEL : VEHICLE_LEVEL;
      const sampled = sampledVehicleReady(kind);
      const outboard = kind === 'boat';
      const self = !!options?.self;
      const doppler = !self && deferredPos ? dopplerRatio(deferredPos, options?.velocity, engine.listenerPos?.()) : 1;
      let voice = vehicleLoops.get(key);
      if (voice && (voice.ctx !== ctx || at >= voice.end || voice.chassis !== chassis
        || !!voice.sampled !== sampled || voice.self !== self)) {
        releaseVehicleLoop(key, voice); voice = null;
      }
      if (!voice) {
        while (vehicleLoops.size >= MAX_VEHICLE_LOOPS) {
          const [oldKey, oldest] = [...vehicleLoops.entries()].reduce((a, b) => (a[1].last <= b[1].last ? a : b));
          releaseVehicleLoop(oldKey, oldest);
        }
        const output = pool.acquire(self ? { priority: 1, channel: VEHICLES } : deferredPos ? { pos: deferredPos, priority: 1, channel: VEHICLES } : { channel: VEHICLES },
          VEHICLE_HOLD + VEHICLE_FADE);
        if (sampled) voice = createSampledVehicleVoice(ctx, output, key, kind, at, self);
        else if (aircraft) voice = createAircraftVehicleVoice(ctx, output, key, kind, at);
        else {
          voice = outboard ? createBoatVoice(ctx, output, engine.noiseBuffer, at)
            : createMotorVoice(ctx, output, kind, at, hz, trackSpeed, chassis === 'tank');
          Object.assign(voice, { key, kind, last: at, end: at });
        }
        ownVehicleSources(voice);
        if (voice.cleaned) return;
        voice.self = self;
        voice.chassis = chassis;
        if (sampled && chassis === 'tank') fitRunningGear(voice);
        vehicleLoops.set(key, voice);
      }
      const treads = chassis === 'tank' ? tankDriveMix(voice, speed, trackSpeed, options, at) : null;
      if (voice.sampled) targetLevel = tuneSampledVehicleVoice(voice, options, speed, trackSpeed, at, deferredPos, doppler, treads);
      else if (outboard) targetLevel = tuneBoatVoice(voice, speed, at);
      else if (aircraft) targetLevel = tuneAircraftVehicleVoice(voice, options, speed, at, doppler);
      else {
        const motion = options ? speed : bastionSpeed(voice, deferredPos, at);
        tuneMotorVoice(voice, motion, trackSpeed, hz, doppler, at, treads);
        if (treads) targetLevel = VEHICLE_LEVEL * treads.level *
          ((1.2 - 0.38 * treads.rolling) * treads.idle + treads.rev + 0.4 * treads.rolling);
        else if (ground) targetLevel = VEHICLE_LEVEL * (0.73 + Math.min(1, speed / 12) * 0.42) * (options?.engineOn === false ? 0.42 : 1);
        if (kind === 'walker' && motion > 0.25 && at >= voice.thudAt) {
          voice.thudAt = at + Math.max(0.35, 0.84 - 0.075 * motion);
          primitives.tone(voice.output, { t0: at, type: 'sine', f0: 78, f1: 32, att: 0.004, dec: 0.29, g: 0.3 });
          primitives.hiss(voice.output, { t0: at + 0.018, filter: 'bandpass', f: 670, q: 1.1, dec: 0.16, g: 0.24 });
        }
      }
      if (treads?.jolt) tankSuspension(voice, primitives, treads);
      const level = at >= voice.end ? 0 : voice.gain.gain.value;
      voice.last = at;
      voice.end = at + VEHICLE_HOLD + VEHICLE_FADE;
      const g = voice.gain.gain;
      g.cancelScheduledValues(at);
      g.setValueAtTime(level, at);
      g.linearRampToValueAtTime(targetLevel, at + 0.12);
      g.setValueAtTime(targetLevel, at + VEHICLE_HOLD);
      g.linearRampToValueAtTime(0, voice.end);
      // WebAudio permits replacing a future stop deadline until the source ends.
      for (const source of voice.sources) source.stop(voice.end + 0.05);
      pool.refresh(voice.output, deferredPos && !voice.self ? { pos: deferredPos } : null, VEHICLE_HOLD + VEHICLE_FADE);
    });
  },

  stopVehicleLoop(id) {
    const key = String(id);
    releaseVehicleLoop(key, vehicleLoops.get(key));
  },

  stopVehicleLoops() {
    for (const [key, voice] of [...vehicleLoops]) releaseVehicleLoop(key, voice);
    vehicleLoops.clear();
  },

  /**
   * Refresh the positional whirr of one RIPTIDE disc in flight; call every frame
   * it is visible with its world `pos`. `phase` is 'out' or 'back' (the return
   * leg is pitched up 20%). `velocity` ([x,y,z] m/s) drives Doppler; without it
   * the velocity is estimated from successive positions. A loop that stops
   * being refreshed fades out on its own.
   */
  glaiveFlight(id, pos, { phase = 'out', velocity = null } = {}) {
    const key = String(id);
    const deferredPos = positionFrom(pos);
    if (!deferredPos || engine.ctx?.state !== 'running') return;
    const deferredVelocity = Array.isArray(velocity) && velocity.length >= 3
      && velocity.slice(0, 3).every(Number.isFinite) ? velocity.slice(0, 3) : null;
    run('glaiveFlight', () => {
      const ctx = engine.ctx;
      if (!ctx || ctx.state !== 'running') return;
      const at = ctx.currentTime;
      let voice = glaiveLoops.get(key);
      if (voice && (voice.ctx !== ctx || at >= voice.end)) { releaseGlaiveLoop(key, voice); voice = null; }
      if (!voice) {
        while (glaiveLoops.size >= GLAIVE_FLIGHT.maxLoops) {
          const [oldKey, oldest] = [...glaiveLoops.entries()].reduce((a, b) => (a[1].last <= b[1].last ? a : b));
          releaseGlaiveLoop(oldKey, oldest);
        }
        const lifetime = GLAIVE_FLIGHT.hold + GLAIVE_FLIGHT.fade;
        const output = pool.acquire({ pos: deferredPos, priority: 1 }, lifetime);
        const bearing = ctx.createOscillator();
        bearing.frequency.value = GLAIVE_FLIGHT.hz;
        const air = ctx.createBufferSource();
        air.buffer = engine.noiseBuffer;
        air.loop = true;
        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.value = GLAIVE_FLIGHT.bandHz;
        filter.Q.value = GLAIVE_FLIGHT.q;
        // Tremolo: gain = (1 - depth) + depth * sin(30 Hz), the spinning teeth chopping the air.
        const tremolo = ctx.createGain();
        tremolo.gain.value = 1 - GLAIVE_FLIGHT.depth;
        const lfo = ctx.createOscillator();
        lfo.frequency.value = GLAIVE_FLIGHT.tremoloHz;
        const lfoDepth = ctx.createGain();
        lfoDepth.gain.value = GLAIVE_FLIGHT.depth;
        lfo.connect(lfoDepth).connect(tremolo.gain);
        const gain = ctx.createGain();
        gain.gain.value = 0;
        bearing.connect(filter);
        air.connect(filter);
        filter.connect(tremolo).connect(gain).connect(output);
        const sources = [bearing, air, lfo];
        bearing.start(at);
        air.start(at, Math.random() * .6);
        lfo.start(at);
        voice = {
          ctx, output, bearing, lfo, filter, gain, sources,
          last: at, end: at, pos: deferredPos, velocity: null,
        };
        glaiveLoops.set(key, voice);
        pool.addCleanup(output, () => {
          for (const osc of sources) {
            try { osc.stop(); } catch {}
            osc.disconnect();
          }
          filter.disconnect(); tremolo.disconnect(); lfoDepth.disconnect(); gain.disconnect();
          if (glaiveLoops.get(key) === voice) glaiveLoops.delete(key);
        });
        if (!glaiveLoops.has(key)) return;
      }
      // Estimate velocity from the previous refresh when the caller has none.
      let motion = deferredVelocity;
      const dt = at - voice.last;
      if (!motion && dt > 0.004) {
        const sample = [0, 1, 2].map((axis) => (deferredPos[axis] - voice.pos[axis]) / dt);
        motion = voice.velocity
          ? voice.velocity.map((value, axis) => value + (sample[axis] - value) * 0.5) : sample;
      }
      if (motion) voice.velocity = motion;
      const pitch = (phase === 'back' ? GLAIVE_FLIGHT.backPitch : 1)
        * dopplerRatio(deferredPos, voice.velocity, engine.listenerPos?.());
      const level = at >= voice.end ? 0 : voice.gain.gain.value;
      voice.last = at;
      voice.pos = deferredPos;
      voice.end = at + GLAIVE_FLIGHT.hold + GLAIVE_FLIGHT.fade;
      const g = voice.gain.gain;
      g.cancelScheduledValues(at);
      g.setValueAtTime(level, at);
      g.linearRampToValueAtTime(GLAIVE_FLIGHT.level, at + 0.04);
      g.setValueAtTime(GLAIVE_FLIGHT.level, at + GLAIVE_FLIGHT.hold);
      g.linearRampToValueAtTime(0, voice.end);
      for (const osc of voice.sources) osc.stop(voice.end + 0.05);
      voice.bearing.frequency.setTargetAtTime(GLAIVE_FLIGHT.hz * pitch, at, 0.03);
      voice.lfo.frequency.setTargetAtTime(GLAIVE_FLIGHT.tremoloHz * pitch, at, 0.03);
      voice.filter.frequency.setTargetAtTime(GLAIVE_FLIGHT.bandHz * pitch, at, 0.03);
      pool.refresh(voice.output, { pos: deferredPos }, GLAIVE_FLIGHT.hold + GLAIVE_FLIGHT.fade);
    });
  },

  stopGlaiveFlight(id) {
    const key = String(id);
    releaseGlaiveLoop(key, glaiveLoops.get(key));
  },

  stopGlaiveFlights() {
    for (const [key, voice] of [...glaiveLoops]) releaseGlaiveLoop(key, voice);
    glaiveLoops.clear();
  },

  /**
   * One RIPTIDE disc event. `cue` is bounce | slice | return | catch | embed |
   * pickup | fizzle | fabricate | fabricated. `options` is a world position
   * ([x,y,z] or { pos }) for positional cues, plus `head` for a headshot slice.
   * Without a position the cue plays in the listener's head (own catch, R return,
   * fabricate).
   */
  glaiveCue(cue, options = null) {
    const deferred = heldOptions(options);
    const head = !!(deferred && !Array.isArray(deferred) && deferred.head);
    if (cue === 'fabricate' || cue === 'fabricated') {
      run('glaiveCue', () => {
        const output = pool.acquire(outputOptions(deferred), cue === 'fabricate' ? 1 : 0.3);
        glaiveFabricate(output, primitives, cue === 'fabricated');
      });
      return;
    }
    if (!GLAIVE_CUES[cue]) return;
    run('glaiveCue', () => {
      const output = pool.acquire(outputOptions(deferred), GLAIVE_CUES[cue]);
      renderGlaiveCue(cue, output, primitives, { head });
    });
  },

  cycleClick(step, weapon) {
    run('cycle', () => {
      const output = pool.acquire({ priority: 1 }, .36);
      cycleActionClick(output, primitives, samples, weapon, step);
    });
  },

  impact(kind, volume = 1, options) {
    if (kind === 'dirt') kind = 'gravel';
    if (!Object.hasOwn(IMPACT_PARAMS, kind) || !Number.isFinite(volume) || volume <= 0) return;
    const deferred = heldOptions(options);
    const pos = positionOf(deferred);
    if (pos && (pos.length !== 3 || !pos.every(Number.isFinite))) return;
    const armor = kind === 'metal' && (!pos || deferred.armor);
    const debris = pos && kind !== 'flesh' && !armor;
    if (debris && listenerDistance(pos) > DEBRIS_SOUND.range) return;
    run('impact', () => {
      // One prompt fracture, then a short cascade. Apply the same budget
      // before allocating voices in every mode, even while files decode.
      if (debris && !cqBudget('debris', DEBRIS_SOUND.window, DEBRIS_SOUND.budget)) return;
      const index = debris ? cqBudgets.get('debris').length - 1 : 0;
      const delay = index ? .023 * index + primitives.rnd(-.006, .006) : 0;
      const level = Math.min(IMPACT_PARAMS[kind].cap ?? 1, volume);
      let gain = level * (debris ? CONQUEST_MIX.debris / Math.sqrt(1 + 1.8 * index) : 1);
      // Armour and body contacts must survive a busy debris window.
      const slot = kind === 'flesh' ? 'impact.flesh' : armor
        ? cqPick('pickaxe.attack.armor') : fractureSlot(kind);
      // The second wood recording is a whole door crashing, much more
      // sustained than the first take's dry branch snap.
      if (slot?.endsWith('.debris.wood.2')) gain *= .59;
      const rate = primitives.rnd(.92, 1.08);
      const lifetime = (samples.getBuffer(slot)?.duration || .45) / rate + delay + .035;
      const output = pool.acquire({ ...outputOptions(deferred), priority: debris ? 0 : 1, acousticKind: 'impact' }, lifetime);
      if (!pool.live(output)) return;
      if (slot && samples.play(slot, output, { gain, rate, delay })) return;
      fractureFallback(output, kind, gain, delay);
    });
  },

  /** A support under strain. Only metal gets the industrial creak. */
  structureCreak(pos, { n = 1, material = 'stone', seconds = .45 } = {}) {
    const at = positionFrom(pos);
    if (!at || at.length !== 3 || !at.every(Number.isFinite) || listenerDistance(at) > STRUCTURE_SOUND.creakRange) return;
    if (!Object.hasOwn(STRUCTURE_MATERIALS, material)) material = 'stone';
    run('structureCreak', () => {
      if (!cqBudget('structureCreak', STRUCTURE_SOUND.window, STRUCTURE_SOUND.creakBudget)) return;
      const duration = Math.max(.15, Math.min(3, Number.isFinite(seconds) ? seconds : .45));
      const size = Math.min(1, Math.sqrt(Math.max(1, Number(n) || 1)) / 20);
      const shape = STRUCTURE_MATERIALS[material];
      const output = pool.acquire({ pos: at, priority: 1, lowpass: shape.lowpass * (1 - .24 * size),
        acousticKind: 'impact' }, duration + .5);
      const group = material === 'metal' && structureGroup('creak');
      const slot = cqPick(group || `pickaxe.dig.${material}`);
      if (slot) {
        samples.play(slot, output, { gain: (.25 + .22 * size) * (group ? .82 : 1),
          rate: shape.rate * (1 - .14 * size) * primitives.rnd(.96, 1.04),
          delay: group ? 0 : duration * primitives.rnd(.53, .78) });
      }
      // A long clank must fade into the fall even when the warning is short.
      output.gain.setValueAtTime(1, engine.now + duration * .83);
      output.gain.linearRampToValueAtTime(0, engine.now + duration + .23);
      renderStructureGroan(output, primitives, addCleanup, { seconds: duration, material, size });
    });
  },

  structureImpact(pos, { n = 1, speed = 8, material = 'stone' } = {}) {
    structureLanding(pos, n, speed, material, false);
  },

  structureCrumble(pos, { n = 1, material = 'stone' } = {}) {
    structureLanding(pos, n, 0, material, true);
  },

  mine(type, broken, pos) {
    const deferred = heldOptions(pos);
    run('impact', () => {
      // The block's own dig take first; the generic contact chain stays as fallback.
      const has = (slot) => !!samples.getBuffer(slot);
      const surface = pickaxeDigMaterial(type);
      const dig = pickaxeVariations.dig(surface, !!broken, Math.random, has);
      const lifetime = dig ? (samples.getBuffer(dig.slot).duration || .5) / dig.rate + .025 : .4;
      const voice = { ...outputOptions(deferred), priority: 1, acousticKind: 'impact' };
      // Dull the scratch on partial contacts. Leave the bright break intact.
      if (!broken && !voice.muffled) voice.lowpass = surface === 'cloth' ? 1400 : surface === 'glass' ? 9300 : 6500;
      const output = pool.acquire(voice, lifetime);
      if (dig && samples.play(dig.slot, output, dig)) return;
      const material = pickaxeMaterial(type);
      let contact = output;
      if (material === 'soft' || material === 'glass') {
        contact = primitives.biquad(material === 'soft' ? 'lowpass' : 'highpass',
          material === 'soft' ? 1250 : 900, 0.6);
        contact.connect(output);
        addCleanup(output, () => contact.disconnect());
      }
      const variation = pickaxeSampleChoice(pickaxeImpactIndex++, true);
      const choice = { ...variation,
        rate: variation.rate
          * (material === 'soft' ? 0.86 : material === 'glass' ? 1.18 : material === 'metal' ? 0.94 : 0.97),
        gain: (material === 'soft' ? 0.82 : material === 'glass' ? 0.7 : 0.92)
          * (broken ? 1 : 0.58), cleanupOwner: output };
      const sampled = samples.play(choice.slot, contact, choice)
        || (choice.slot !== 'pickaxe.impact' && samples.play('pickaxe.impact', contact, choice));
      renderPickaxeContact(contact, primitives, material, { sampled, broken: !!broken });
    });
  },

  dryFire(weapon) {
    run('dryFire', () => {
      dryContact(pool.acquire({ priority: 1 }, .4), primitives, samples, weapon);
    });
  },

  reloadClick(step, weapon) {
    run('reload', () => {
      reloadContact(pool.acquire({ priority: 1 }, .45), primitives, samples, weapon, step);
    });
  },

  /**
   * IRON PICK player hit. `kind` is strong | crit | knockback | backstab |
   * armor; `pos` ([x,y,z] or {x,y,z}) places it in the world unless `local`
   * (the listener dealt or took the hit) plays it in the head.
   */
  meleeHit({ kind = 'strong', pos = null, local = false } = {}) {
    const at = local ? null : positionFrom(pos);
    run('meleeHit', () => {
      const choice = pickaxeVariations.attack(kind, Math.random, (slot) => !!samples.getBuffer(slot));
      const lifetime = choice.slot ? (samples.getBuffer(choice.slot).duration || 0.5) / choice.rate + 0.02 : 0.3;
      const output = pool.acquire({ pos: at, priority: local ? 2 : 1, acousticKind: 'impact' }, lifetime);
      if (choice.slot && samples.play(choice.slot, output, { ...choice, cleanupOwner: output })) return;
      renderMeleeHitFallback(output, primitives, choice.kind);
    });
  },

  hitmark(headshot) {
    run('hitmark', () => playConfirmation(pool, samples, primitives, headshot, false));
  },

  killConfirm(headshot = false) {
    run('killConfirm', () => playConfirmation(pool, samples, primitives, headshot, true));
  },

  /** Deliberate breath-hold transition cues. */
  breath(event) {
    if (engine.listenerUnderwater) { stopBreath(); return; }
    if (!['inhale', 'exhale', 'gasp'].includes(event)
      || reactions.get(localVictim)?.until > engine.now
      || engine.ctx?.state !== 'running' || !ensureAudioModules()) return;
    this.stopPainMoans();
    localVocalUntil = engine.now + (event === 'gasp' ? .86 : .55);
    startBreath(event, 1, false);
  },

  /** Ambient pain is local, bounded to one voice, and never queued on unlock. */
  painMoan(level, now, options = {}) {
    const active = options.active !== false && engine.ctx?.state === 'running' && !engine.listenerUnderwater;
    if (!active || options.holding || !Number.isFinite(level) || level < PAIN_MOAN_THRESHOLD) {
      this.stopPainMoans();
      return false;
    }
    const cue = painMoans.update(level, now, {
      ...options, active: engine.now >= localVocalUntil,
    });
    if (!cue || !ensureAudioModules()) return false;
    if (painMoanVoice) pool.release(painMoanVoice.output);
    stopBreath();
    const choice = painSampleChoice(cue.pain, cue.variant, slot => samples.getBuffer(slot));
    const duration = (choice && samples.getBuffer(choice.slot).duration / choice.rate) || cue.duration;
    const output = pool.acquireHuman(null, duration + 0.15);
    output.gain.value = cue.gain;
    painMoanVoice = { output, until: engine.now + duration + 0.15 };
    addCleanup(output, () => {
      if (painMoanVoice?.output === output) painMoanVoice = null;
    });
    if (!choice || !samples.play(choice.slot, output, choice)) renderPainMoan(output, primitives, addCleanup, cue);
    return true;
  },

  stopPainMoans() {
    painMoans.reset();
    if (painMoanVoice) pool?.release(painMoanVoice.output);
    painMoanVoice = null;
  },

  panicBreath(level, now, options = {}) {
    // Ambient cues must never queue behind the browser's audio unlock boundary.
    const active = options.active !== false && engine.ctx?.state === 'running'
      && engine.now >= localVocalUntil && !engine.listenerUnderwater
      && !(painMoanVoice && engine.now < painMoanVoice.until);
    if (breathVoice?.panic && (!active || options.holding || !(level >= .15))) stopBreath();
    const cue = panicBreaths.update(level, now, { ...options, active });
    if (!cue || !ensureAudioModules()) return false;
    startBreath(cue.event, cue.gain, true);
    return true;
  },

  /** Frame-driven danger heartbeat; silent at zero danger. */
  dangerPulse(level01, now = Date.now()) {
    const level = Math.max(0, Math.min(1, Number(level01) || 0));
    if (level <= 0 || !Number.isFinite(now) || engine.ctx?.state !== 'running') {
      heartbeatAt = -Infinity;
      return false;
    }
    const interval = 1150 - level * 560;
    if (now >= heartbeatAt && now - heartbeatAt < interval) return false;
    heartbeatAt = now;
    run('heartbeat', () => {
      const output = pool.acquire({ muffled: true }, 0.5);
      output.gain.value = 0.3 + level * 0.5;
      if (samples.play('human.heartbeat', output)) return;
      heartbeat(output, primitives, level);
    });
    return true;
  },

  pain({ damage = 0, headshot = false, lethal = false, pos, local = false, victim } = {}) {
    const numeric = Number(damage);
    if (!lethal && !(Number.isFinite(numeric) && numeric > 0)) return;
    const at = positionFrom(pos);
    run('pain', () => playReaction({
      damage: lethal ? 100 : Math.min(100, numeric), headshot, lethal, pos: at, local, victim,
    }));
  },

  deathSelf({ headshot = false } = {}) {
    this.stopPainMoans();
    run('deathSelf', () => playReaction({ damage: 100, headshot, lethal: true, local: true }));
  },

  deathFar(volume = 0.4) {
    if (!Number.isFinite(volume) || volume <= 0) return;
    run('deathFar', () => playReaction({
      damage: 100, lethal: true, distant: true, gain: Math.min(1, volume),
    }));
  },

  /**
   * One footfall. With `pos` the step is placed in the world (another
   * player's body); without, it is the listener's own step and alternates
   * gently left/right.
   */
  footstep(volume = 0.45, options = null) {
    if (!Number.isFinite(volume) || volume <= 0) return;
    volume = Math.min(1, volume);
    const deferred = heldOptions(options);
    run('footstep', () => {
      const pos = positionOf(deferred);
      const positional = !!pos;
      volume *= foleyLevel(pos);
      if (!volume) return;
      const choice = footstepSample(deferred);
      const side = deferred?.side;
      const bootPan = side === -1 || side === 1 ? side * 0.1 : choice.pan;
      const pan = positional ? 0 : bootPan;
      const { slot } = choice;
      const lifetime = slot ? samples.getBuffer(slot).duration / choice.rate : 0.3;
      const output = pool.acquire(worldOutputOptions(deferred, 'footstep'), lifetime);
      if (!pool.live(output)) return;
      if (slot) {
        let target = output;
        if (!positional && engine.ctx.createStereoPanner) {
          target = engine.ctx.createStereoPanner();
          target.pan.value = pan;
          target.connect(output);
          addCleanup(output, () => target.disconnect());
        }
        if (samples.play(slot, target, { gain: volume * choice.gain,
          rate: choice.rate, cleanupOwner: output })) return;
      }
      soleFallback(output, choice.surface, volume * choice.gain, pan);
    });
  },

  /** One short contact per entry, boot plant or moving swim stroke. */
  waterMovement(cue, options = null) {
    if (!cue || !['splash', 'swim', 'wade'].includes(cue.event)
      || !Number.isFinite(cue.strength) || cue.strength <= 0
      || engine.ctx?.state !== 'running' || !ensureAudioModules()) return false;
    const splash = cue.event === 'splash';
    const pos = positionOf(options);
    const level = foleyLevel(pos, splash ? 45 : 24);
    if (!level) return false;
    const output = pool.acquire(worldOutputOptions(options, 'footstep'), splash ? .8 : .55);
    output.gain.value = level * Math.min(1, cue.strength) * (splash ? .41 : .15) * (pos ? 1.45 : 1);
    renderWaterContact(output, primitives, engine.ctx, addCleanup, cue.event);
    return true;
  },

  /** The surface recording and a deeper thud share one output, centered on
   * the listener for local landings or at a remote player's feet. */
  landing(intensity, options = null) {
    if (!Number.isFinite(intensity) || intensity <= 0) return;
    const weight = Math.min(1, intensity);
    const deferred = heldOptions(options);
    run('footstep', () => {
      const level = foleyLevel(positionOf(deferred));
      if (!level) return;
      const choice = footstepSample(deferred);
      const { slot } = choice;
      const rate = choice.rate * (1 - 0.13 * weight);
      const gain = choice.gain * (0.22 + 0.48 * weight);
      const lifetime = slot ? samples.getBuffer(slot).duration / rate : 0.3;
      const output = pool.acquire(worldOutputOptions(deferred, 'footstep'), lifetime);
      output.gain.value = level;
      if (!slot || !samples.play(slot, output, { gain, rate })) {
        soleFallback(output, choice.surface, gain);
      }
      // Weight settles into the knees just after the sole hits. Leave the
      // transient to the recording rather than putting a kick drum over it.
      const at = primitives.nowT(.019);
      primitives.tone(output, {
        t0: at, type: 'sine', f0: 96 - 22 * weight, f1: 61 - 16 * weight,
        att: .012, dec: .08 + .08 * weight, g: .009 + .052 * weight * weight,
      });
      primitives.hiss(output, {
        t0: at + .01, filter: 'lowpass', f: 330, q: .7, sweepTo: 130, sweepMs: .13,
        att: .02, dec: .16 + .11 * weight, g: .39 * weight,
      });
    });
  },

  draw(weapon) {
    run('draw', () => {
      const output = pool.acquire({ priority: 1 }, (DRAW_LEN[weapon] || .26) + .42);
      if (samples.play(`weapons.${weapon}.draw`, output)) return;
      drawCloth(output, primitives, samples, weapon);
    });
  },

  bulletWhiz(volume = 0.5, options = null) {
    if (!Number.isFinite(volume) || volume <= 0) return;
    const deferred = heldOptions(options);
    run('bulletWhiz', () => {
      // The three takes last 250 to 270 ms. A partial bank still rotates
      // between every available recording, at the authored playback rate.
      const slots = ['combat.bulletWhiz', 'combat.bulletWhiz.2', 'combat.bulletWhiz.3']
        .filter(slot => samples.getBuffer(slot));
      const slot = slots.length ? slots[bulletWhizIndex++ % slots.length] : null;
      const lifetime = (samples.getBuffer(slot)?.duration || .27) + .04;
      const output = pool.acquire({ ...outputOptions(deferred), priority: 1, acousticKind: 'impact' }, lifetime);
      if (!pool.live(output)) return;
      if (slot && samples.play(slot, output, { gain: volume })) return;
      const at = primitives.nowT();
      const pan = positionOf(deferred) ? 0 : (Math.random() < .5 ? -1 : 1) * primitives.rnd(.6, .95);
      primitives.hiss(output, { t0: at, f: 1870, sweepTo: 4370, sweepMs: .045, q: .9,
        att: .039, dec: .076, g: .46 * volume, pan });
      primitives.hiss(output, { t0: at + .038, f: 3300, sweepTo: 980, sweepMs: .081, q: 1.3,
        att: .002, dec: .178, g: .56 * volume, pan });
    });
  },

  /** Cloth movement as the throwable is raised into view. */
  grenadeDraw() {
    run('grenadeDraw', () => {
      const output = pool.acquire(null, .46);
      handlingRustle(output, primitives, primitives.nowT(), .41, .18);
    });
  },

  molotovIgnite() {
    run('molotovIgnite', () => {
      const output = pool.acquire(null, .74);
      const at = primitives.nowT();
      handlingClick(output, primitives, at, 970, .54);
      primitives.hiss(output, { t0: at + .012, filter: 'highpass', f: 3900, att: .007, dec: .08, g: .21 });
      primitives.hiss(output, { t0: at + .049, f: 540, sweepTo: 1490, sweepMs: .14,
        q: .7, att: .029, dec: .52, g: .4 });
      primitives.hiss(output, { t0: at + .14, f: 2800, q: .62, att: .023, dec: .46, g: .09 });
    });
  },

  grenadePin() {
    run('grenadePin', () => {
      const output = pool.acquire({ lowpass: 8800 }, .34);
      const at = primitives.nowT();
      primitives.hiss(output, { t0: at, f: 1700, sweepTo: 3300, sweepMs: .048, q: 1.2,
        att: .012, dec: .102, g: .19, pan: -.14 });
      if (!samples.play('combat.grenadePin', output, { rate: primitives.rnd(.88, .96), gain: .74, delay: .022 })) {
        handlingClick(output, primitives, at + .024, 1770, .74);
      }
      handlingClick(output, primitives, at + .085, 815, .35);
    });
  },

  /** A closed, dull pouch tap when a throw is unavailable. */
  grenadeEmpty() {
    run('grenadeEmpty', () => {
      const output = pool.acquire(null, .19);
      const at = primitives.nowT();
      primitives.hiss(output, { t0: at, f: 490, q: .75, dec: .11, g: .32 });
      handlingClick(output, primitives, at + .009, 490, .55);
    });
  },

  grenadeReady() {
    run('grenadeReady', () => {
      const output = pool.acquire(null, .16);
      handlingClick(output, primitives, primitives.nowT(), 980, .42);
    });
  },

  grenadePinBack() {
    run('grenadePinBack', () => {
      const output = pool.acquire(null, .3);
      const at = primitives.nowT();
      primitives.hiss(output, { t0: at, f: 2470, sweepTo: 1210, sweepMs: .1, q: 1.2,
        att: .025, dec: .12, g: .21, pan: -.15 });
      handlingClick(output, primitives, at + .093, 750, .72);
    });
  },

  /** Keep the urgent tick higher and louder, without a pitched beep. */
  grenadeFuseTick(rate = 1) {
    const urgency = Math.max(.5, Math.min(2, Number(rate) || 1));
    run('grenadeFuseTick', () => {
      const output = pool.acquire(null, .09);
      handlingClick(output, primitives, primitives.nowT(), 620 + 510 * urgency, .27 + .095 * urgency);
    });
  },

  claymoreClamp() {
    run('claymoreClamp', () => {
      const output = pool.acquire(null, .3);
      const at = primitives.nowT();
      genericImpact(output, primitives, IMPACT_PARAMS.wood, .75);
      handlingClick(output, primitives, at + .067, 1050, .95);
    });
  },

  atMineArm(pos) {
    const deferredPos = positionFrom(pos);
    run('atMineArm', () => {
      const output = pool.acquire({ pos: deferredPos, priority: 2 }, .25);
      const at = primitives.nowT();
      handlingClick(output, primitives, at, 725, .96);
      handlingClick(output, primitives, at + .074, 1490, .64);
    });
  },

  /**
   * Recon gadget cue (procedural): a laid SPAWN BEACON chirps two rising beeps,
   * a MOTION SENSOR going live pings once like sonar.
   */
  reconGadget(pos, gadget = 'beacon') {
    const deferredPos = Array.isArray(pos) ? pos.slice(0, 3) : null;
    run('reconGadget', () => {
      const output = pool.acquire(deferredPos ? { pos: deferredPos, priority: 2 } : null, 0.5);
      const at = primitives.nowT();
      if (gadget === 'sensor') {
        primitives.tone(output, { t0: at, type: 'sine', f0: 1850, f1: 1620, att: 0.002, dec: 0.32, g: 0.07 });
        primitives.hiss(output, { t0: at, filter: 'bandpass', f: 3200, q: 5, dec: 0.02, g: 0.12 });
        return;
      }
      primitives.tone(output, { t0: at, type: 'sine', f0: 1180, f1: 1180, att: 0.002, dec: 0.07, g: 0.06 });
      primitives.tone(output, { t0: at + 0.11, type: 'sine', f0: 1570, f1: 1570, att: 0.002, dec: 0.09, g: 0.06 });
    });
  },

  /** Release: an arm swing whoosh whose weight scales with the charge. */
  grenadeThrow(charge = 0.5, options) {
    const strength = Math.max(0, Math.min(1, Number(charge) || 0));
    const deferred = heldOptions(options);
    run('grenadeThrow', () => {
      const output = pool.acquire({ ...outputOptions(deferred), priority: 1 }, .5);
      const at = primitives.nowT();
      // The short recorded puff carries only the release. The sleeve travels
      // before and past it, even when the recording is unavailable.
      handlingRustle(output, primitives, at, .47 + strength * .48, positionOf(deferred) ? 0 : .18);
      samples.play('combat.grenadeThrow', output, { gain: .21 + strength * .17,
        rate: .83 + .19 * strength, delay: .044 - .015 * strength });
    });
  },

  /**
   * Blast at a world position. `type` is frag | limpet | pulse | rocket (frag by default).
   * A RIPTIDE disc ending (`type` 'glaive') is never a blast: `detail.caught` plays the
   * catch clack, `detail.embedded` the wall thunk, and anything else a lifetime fizzle.
   */
  explosion(pos, type = 'frag', detail = null) {
    const deferredPos = positionFrom(pos);
    // Titan projectile views own both primary impacts and airborne sub-bursts.
    if (type === 't203' || type === 'leadwall' || type === 'cluster' || type === 'flightRocket') return;
    if (type === 'quarry') {
      if (!detail?.expired) this.quarryImpact(detail?.block ?? 0, deferredPos);
      return;
    }
    // The mobile AA's 35 mm: a dry airburst of its own (a shell into water keeps the geyser blast).
    if (detail?.vehicleWeapon === 'flak35' && !detail.fluid) {
      this.fieldCue('flak_burst', deferredPos);
      return;
    }
    if (type === 'arcball') this.arcZap(deferredPos);
    type = BLAST_ALIAS[type] ?? type;
    // Conquest bank (when decoded): per-weapon blast takes, near/distant by range.
    const conquestGroup = conquestBlastGroup(type, detail);
    // A Conquest tank shell (and a jet bomb) bursts with the rocket's heavy blast bank.
    if (type === 'shell' || type === 'bomb' || type === 'stinger') type = 'rocket';
    // Bolt expiry shares the projectile event channel, but has no blast radius.
    if (type === 'bolt') return this.arcZap(deferredPos);
    if (type === 'glaive') {
      if (detail?.id != null) this.stopGlaiveFlight(detail.id);
      const cue = detail?.caught ? 'catch' : detail?.embedded ? 'embed' : 'fizzle';
      return this.glaiveCue(cue, Array.isArray(deferredPos) ? { pos: deferredPos } : null);
    }
    if (type === 'bubble') {
      // SUDSBLASTER pop: soap, not powder, so never the frag sample. The blast radius tells
      // a Big Bubble (> 3 m) from a Soap Shot and a Foam-party mini (< 2.15 m).
      const radius = Number(detail?.radius) || 2.2;
      run('bubblePop', () => {
        const output = pool.acquire({ pos: deferredPos, priority: 1 }, 0.35);
        bubblePop(output, primitives, { big: radius > 3, child: radius < 2.15 });
      });
      return;
    }
    if (type === 'sensor' || type === 'beacon') return this.reconGadget(deferredPos, type);
    if (type === 'smoke' || type === 'molotov') {
      const fire = type === 'molotov';
      run(fire ? 'molotovBreak' : 'smokeRelease', () => {
        const output = pool.acquire({ pos: deferredPos, priority: 2, acousticKind: 'impact' }, fire ? 1.5 : 2.2);
        const at = primitives.nowT();
        if (fire) {
          const slot = cqPick('pickaxe.break.glass') || fractureSlot('glass');
          if (!slot || !samples.play(slot, output, { rate: primitives.rnd(.79, .92), gain: .93 })) {
            impactGlass(output, primitives, 1);
          }
        } else handlingClick(output, primitives, at, 620, .78);
        ventNoise(output, primitives, at + .028, fire);
      });
      return;
    }
    const automatic = detail?.vehicleWeapon === 'chinCannon' || detail?.vehicleWeapon === 'flak35';
    const profile = automatic ? EXPLOSION_PROFILES.autocannon : (EXPLOSION_PROFILES[type] || EXPLOSION_PROFILES.frag);
    const distance = listenerDistance(deferredPos);
    if (distance > VEHICLE_SOUND.farRange) return;
    // The dry report and distant roll travel together. The same handover
    // applies before decoding, in a small-bank match and in Conquest.
    const handover = nearHandover(distance);
    const wet = !!detail?.fluid && !profile.electric;
    run('explosion', () => {
      // Keep the first pressure front intact. Fragments landing within a
      // fraction of a second each add less sustained low end.
      const level = profile.gain * (cqBudget('blastLead', .18, 1) ? 1 : .63);
      if (distance > VEHICLE_SOUND.thumpFrom && cqBudget('farBlast', .19, 4)) {
        farLayer(deferredPos, { gain: level * .75, low: profile.lowHz, lifetime: profile.lifetime + .4 });
      }
      if (distance >= VEHICLE_SOUND.crackTo) return;
      const voice = { pos: deferredPos, priority: 2, range: 'far', acousticKind: 'explosion' };
      if (conquestGroup && deferredPos && cqOneShot(conquestGroup, voice, {
        gain: CONQUEST_MIX.blast * level * .85 * handover.gain, rate: primitives.rnd(.95, 1.05),
        echo: profile.echo * .4, delay: handover.delay,
      })) return;

      const output = pool.acquire(voice, profile.lifetime + handover.delay);
      output.gain.value = level * handover.gain;
      const at = primitives.nowT(handover.delay);
      let body = output;
      if (profile.electric || wet) {
        // Keep the resonant body of the pulse recording under its short
        // electrical crack. A submerged blast loses the dry high edge.
        body = primitives.biquad('lowpass', wet ? 720 : 1450, .62);
        if (profile.electric) {
          body.frequency.setValueAtTime(1450, at);
          body.frequency.exponentialRampToValueAtTime(118, at + .095);
        }
        body.connect(output);
        addCleanup(output, () => body.disconnect());
      }
      const sampleType = Object.hasOwn(EXPLOSION_PROFILES, type) ? type : 'frag';
      const opts = { gain: profile.electric ? .58 : .95, delay: handover.delay, cleanupOwner: output };
      const sampled = !automatic && (samples.play(`grenades.${sampleType}.explosion`, body, opts)
        || (!profile.electric && samples.play('combat.grenadeExplosion', body, opts)));
      renderBlast(wet ? body : output, primitives, at, profile, sampled, handover.delay > 0);
      if (wet) {
        const group = structureGroup('bullet.water');
        if (group) samples.play(cqPick(group), output, { gain: .84, rate: .72, delay: handover.delay + .052 });
        else genericImpact(output, primitives, IMPACT_PARAMS.water, .86, at + .052);
      }
      sendEcho(output, primitives, profile.echo * (sampled ? .45 : .8), engine.echoIn, addCleanup);
    });
    if (!automatic && !wet) flashbangRing(deferredPos);
  },

  /**
   * Tank main gun: a supersonic crack and chest thump near the gun, a
   * low-passed far thump beyond 150 m, culled past 400 m. `self` (the
   * listener rides that hull) plays in the head with the breech clank.
   * Returns which layers played.
   */
  vehicleCannon(pos, { self = false, weapon = 'tankAP' } = {}) {
    const at = positionFrom(pos);
    const distance = self ? 0 : listenerDistance(at);
    if (!self && distance > VEHICLE_SOUND.farRange) return { near: false, far: false };
    const near = self || distance <= VEHICLE_SOUND.crackTo;
    const he = weapon === 'tankHE';
    if (cqHas('cq.cannon.near')) {
      // Conquest bank: interior take for the crew, the near crack-boom with its
      // slapback in range, and the recorded distant report past 150 m.
      if (near) run('vehicleCannon', () => {
        if (self && cqOneShot('cq.cannon.interior', { priority: 3 }, { gain: CONQUEST_MIX.cannonSelf, echo: 0.12 })) return;
        const handover = self ? { gain: 1, delay: 0 } : nearHandover(distance);
        cqOneShot('cq.cannon.near', { pos: self ? null : at, priority: 3, range: 'far' }, {
          gain: CONQUEST_MIX.cannon * handover.gain, rate: (he ? 0.94 : 1) + Math.random() * 0.06, echo: 0.22,
          delay: handover.delay,
        });
      });
      const far = !self && farLayer(at, { gain: 1, low: 46, lifetime: 2.6, group: cqHas('cq.cannon.distant') ? 'cq.cannon.distant' : 'cq.distant' });
      return { near, far };
    }
    if (near) run('vehicleCannon', () => {
      const handover = nearHandover(distance);
      const output = pool.acquire({ pos: self ? null : at, priority: 3, range: 'far' }, 2.6 + handover.delay);
      output.gain.value = 1.2 * handover.gain;
      const t = primitives.nowT(handover.delay);
      const crack = Math.max(0, 1 - distance / VEHICLE_SOUND.crackTo);
      primitives.hiss(output, { t0: t, filter: 'highpass', f: 2600, q: 0.7, dec: 0.08, g: 0.75 * (0.35 + 0.65 * crack) });
      primitives.hiss(output, { t0: t, filter: 'bandpass', f: he ? 900 : 1300, q: 0.7, dec: 0.22, g: 0.62 });
      primitives.tone(output, { t0: t, type: 'sine', f0: he ? 64 : 72, f1: 26, att: 0.001, dec: 0.7, g: 0.95 });
      primitives.hiss(output, { t0: t + 0.004, filter: 'lowpass', f: 700, q: 0.5, dec: 0.55, g: 0.72 });
      if (self) {
        // Breech kick and the spent stub hitting the turret floor.
        primitives.tone(output, { t0: t + 0.05, type: 'square', f0: 220, f1: 120, att: 0.001, dec: 0.07, g: 0.12 });
        primitives.tone(output, { t0: t + 0.62, type: 'triangle', f0: 640, f1: 410, att: 0.001, dec: 0.12, g: 0.07 });
      }
      sendEcho(output, primitives, 0.32, engine.echoIn, addCleanup);
    });
    const far = !self && farLayer(at, { gain: 1, low: 46, lifetime: 2.6 });
    return { near, far };
  },

  /** A hollow pressure pulse with a short resonant mouth and a soft air tail. */
  vehicleMortar(pos, { self = false } = {}) {
    const at = positionFrom(pos);
    if (!self && listenerDistance(at) > VEHICLE_SOUND.farRange) return false;
    run('vehicleMortar', () => {
      const delay = self ? 0 : listenerDistance(at) / SOUND_SPEED;
      const output = pool.acquire({ pos: self ? null : at, priority: 2, range: 'far' }, 1.2 + delay);
      const t = primitives.nowT(delay), pitch = 0.95 + Math.random() * 0.1;
      primitives.hiss(output, { t0: t, filter: 'bandpass', f: 1170 * pitch, q: 0.6, dec: 0.084, g: 0.57 });
      primitives.hiss(output, { t0: t + 0.003, filter: 'lowpass', f: 680, sweepTo: 180, q: 1.4, dec: 0.43, g: 1.1 });
      primitives.tone(output, { t0: t + 0.002, type: 'sine', f0: 111 * pitch, f1: 39, att: 0.004, dec: 0.39, g: 0.56 });
      primitives.hiss(output, { t0: t + 0.014, filter: 'bandpass', f: 270 * pitch, sweepTo: 175, q: 4.8, dec: 0.38, g: 2.1 });
      primitives.hiss(output, { t0: t + 0.045, filter: 'bandpass', f: 950, sweepTo: 320, q: 0.65, att: 0.04, dec: 0.72, g: 0.25 });
      sendEcho(output, primitives, 0.19, engine.echoIn, addCleanup);
    });
    return true;
  },

  /** Chin autocannon round: a hard pop and a short body thump. */
  vehicleAutocannon(pos, { self = false } = {}) {
    const at = positionFrom(pos);
    if (!self && listenerDistance(at) > VEHICLE_SOUND.farRange) return false;
    run('vehicleAutocannon', () => {
      if (cqOneShot('cq.chin', { pos: self ? null : at, priority: 2, range: 'far' }, {
        gain: self ? CONQUEST_MIX.chinSelf : CONQUEST_MIX.chin, rate: 0.96 + Math.random() * 0.08 })) return;
      const output = pool.acquire({ pos: self ? null : at, priority: 2, range: 'far' }, 0.5);
      const t = primitives.nowT();
      primitives.hiss(output, { t0: t, filter: 'bandpass', f: 1700, q: 0.9, dec: 0.06, g: 0.5 });
      primitives.tone(output, { t0: t, type: 'sine', f0: 120, f1: 48, att: 0.001, dec: 0.16, g: 0.5 });
    });
    return true;
  },

  /**
   * Sustained hitscan mount loop (coax, HMG, door minigun, jet cannon).
   * Refresh on every authoritative shot; the loop holds ~0.16 s after the
   * last round. `heat` (0..1) brightens the report and adds a barrel sizzle.
   */
  vehicleGun(id, pos, weapon = 'hmg', { heat = 0, self = false } = {}) {
    const voicing = VEHICLE_GUNS[weapon] || VEHICLE_GUNS.hmg;
    const at = positionFrom(pos);
    const key = String(id);
    const hot = vehicleUnit(heat);
    if (!engine.ensure() || engine.ctx.state !== 'running') return false;
    if (!self && listenerDistance(at) > 260) { releaseLoop(gunLoops, key, gunLoops.get(key), VEHICLE_SOUND.gunFade); return false; }
    if (sampledGun(key, at, weapon, self, hot)) return true;
    run('vehicleGun', () => {
      refreshLoop(gunLoops, key, {
        pos: self ? null : at, priority: 2, hold: VEHICLE_SOUND.gunHold, fade: VEHICLE_SOUND.gunFade,
        max: VEHICLE_SOUND.maxGunLoops, level: voicing.level,
        create: (voice) => {
          const ctx = voice.ctx;
          // Each round is a pulse: a sawtooth at the fire rate gates the noise and body.
          const gate = ctx.createGain();
          gate.gain.value = 0.15;
          gate.connect(voice.gain);
          const pulse = ctx.createOscillator();
          pulse.type = 'sawtooth';
          pulse.frequency.value = voicing.rate;
          const depth = ctx.createGain();
          depth.gain.value = 0.85;
          pulse.connect(depth).connect(gate.gain);
          voice.report = loopNoise(voice, 'bandpass', voicing.band, voicing.q, 1, gate);
          const body = ctx.createOscillator();
          body.type = 'triangle';
          body.frequency.value = voicing.body;
          const bodyGain = ctx.createGain();
          bodyGain.gain.value = 0.55;
          body.connect(bodyGain).connect(gate);
          voice.sizzle = loopNoise(voice, 'highpass', 5200, 0.7, 0);
          voice.sources.push(pulse, body);
          voice.nodes.push(gate, depth, bodyGain);
        },
        retune: (voice, t) => {
          voice.report.filter.frequency.setTargetAtTime(voicing.band * (1 + hot * 0.18), t, 0.05);
          voice.sizzle.mix.gain.setTargetAtTime(hot * hot * 0.3, t, 0.1);
        },
      });
    });
    return true;
  },

  stopVehicleGun(id) { releaseLoop(gunLoops, String(id), gunLoops.get(String(id)), VEHICLE_SOUND.gunFade); },

  /**
   * Missile or rocket launch: an ignition crack and a tearing whoosh (kind 'aa', 'pod' or 'atgm': the slower, heavier guided AT round;
   * 'arty' / 'cluster': the rocket truck's HE rocket and its cluster carrier, heard across the map).
   */
  vehicleMissileLaunch(pos, { self = false, kind = 'aa' } = {}) {
    const at = positionFrom(pos);
    if (!self && listenerDistance(at) > VEHICLE_SOUND.farRange) return false;
    const pod = kind === 'pod', atgm = kind === 'atgm', arty = kind === 'arty' || kind === 'cluster';
    run('vehicleMissileLaunch', () => {
      if (arty && cqOneShot(kind === 'cluster' ? 'cq.arty.cluster' : 'cq.arty.launch', { pos: self ? null : at, priority: 3, range: 'far' }, {
        gain: kind === 'cluster' ? 1.15 : 1, rate: 0.96 + Math.random() * 0.08, echo: 0.2 })) return;
      if (cqOneShot(pod ? 'cq.pod' : 'cq.aa.launch', { pos: self ? null : at, priority: 2, range: 'far' }, {
        gain: pod ? 0.85 : atgm ? 1 : 0.95, rate: (atgm ? 0.78 : 0.95) + Math.random() * 0.1, echo: pod ? 0.08 : 0.15 })) return;
      const output = pool.acquire({ pos: self ? null : at, priority: 2, range: 'far' }, pod ? 0.6 : 1.2);
      const t = primitives.nowT();
      primitives.hiss(output, { t0: t, filter: 'bandpass', f: pod ? 1900 : 1400, q: 0.8, dec: 0.05, g: 0.4 });
      primitives.hiss(output, { t0: t + 0.01, filter: 'bandpass', f: pod ? 2600 : 1800, sweepTo: pod ? 900 : 600,
        sweepMs: pod ? 0.35 : 0.9, q: 0.7, att: 0.01, dec: pod ? 0.4 : 0.95, g: pod ? 0.32 : 0.45 });
      primitives.tone(output, { t0: t, type: 'sine', f0: 90, f1: 40, att: 0.002, dec: 0.2, g: 0.3 });
    });
    return true;
  },

  /** A bomb leaving the jet's pylon: the release latch clunk and a short rush of air (procedural). */
  vehicleBombRelease(pos, { self = false } = {}) {
    const at = positionFrom(pos);
    if (!self && listenerDistance(at) > 120) return false;
    run('vehicleBombRelease', () => {
      const output = pool.acquire({ pos: self ? null : at, priority: 1 }, 0.7);
      const t = primitives.nowT();
      primitives.tone(output, { t0: t, type: 'square', f0: 180, f1: 70, att: 0.001, dec: 0.08, g: 0.22 });
      primitives.tone(output, { t0: t, type: 'sine', f0: 95, f1: 45, att: 0.002, dec: 0.18, g: 0.32 });
      primitives.hiss(output, { t0: t + 0.02, filter: 'bandpass', f: 900, sweepTo: 400, sweepMs: 0.5, q: 0.7, att: 0.02, dec: 0.45, g: 0.2 });
    });
    return true;
  },

  /** Positional rocket-motor roar for one missile in flight; refresh each frame. */
  missileFlight(id, pos) {
    const at = positionFrom(pos);
    if (!at || !engine.ensure() || engine.ctx.state !== 'running') return false;
    const key = String(id);
    run('missileFlight', () => {
      const sampled = cqHas('cq.aa.flight');
      refreshLoop(missileLoops, key, {
        pos: at, priority: 1, range: 'far', hold: VEHICLE_SOUND.missileHold, fade: VEHICLE_SOUND.missileFade,
        take: sampled ? 'cq.aa.flight' : null,
        max: VEHICLE_SOUND.maxMissileLoops, level: sampled ? CONQUEST_MIX.missile : 0.2,
        create: (voice) => {
          if (cqLoopSource(voice, 'cq.aa.flight', { offset: Math.random() })) return;
          loopNoise(voice, 'bandpass', 1400, 0.6, 1); loopNoise(voice, 'lowpass', 300, 0.5, 0.6);
        },
      });
    });
    return true;
  },

  stopMissileFlight(id) { releaseLoop(missileLoops, String(id), missileLoops.get(String(id)), VEHICLE_SOUND.missileFade); },

  /** Flares: a string of pops and hiss; smoke: the launcher thumps and a rushing cloud. */
  vehicleCountermeasure(pos, kind = 'flares', { self = false } = {}) {
    const at = positionFrom(pos);
    if (!self && listenerDistance(at) > 260) return false;
    run('vehicleCountermeasure', () => {
      if (cqOneShot(kind === 'smoke' ? 'cq.smoke' : 'cq.flares', { pos: self ? null : at, priority: 2 }, {
        gain: 0.85, rate: 0.96 + Math.random() * 0.08 })) return;
      const output = pool.acquire({ pos: self ? null : at, priority: 2 }, 1.8);
      const t = primitives.nowT();
      if (kind === 'smoke') {
        for (let i = 0; i < 3; i++) primitives.tone(output, { t0: t + i * 0.07, type: 'sine', f0: 150, f1: 60, att: 0.001, dec: 0.12, g: 0.4 });
        primitives.hiss(output, { t0: t + 0.2, filter: 'lowpass', f: 1800, sweepTo: 500, sweepMs: 1.2, q: 0.6, att: 0.05, dec: 1.3, g: 0.3 });
      } else {
        for (let i = 0; i < 6; i++) {
          primitives.hiss(output, { t0: t + i * 0.09, filter: 'bandpass', f: 2400, q: 1.1, dec: 0.05, g: 0.32 });
          primitives.tone(output, { t0: t + i * 0.09, type: 'sine', f0: 260, f1: 110, att: 0.001, dec: 0.06, g: 0.16 });
        }
        primitives.hiss(output, { t0: t + 0.05, filter: 'highpass', f: 3200, q: 0.6, att: 0.04, dec: 1.4, g: 0.12 });
      }
    });
    return true;
  },

  /**
   * Round on a hull. Effective hits ring the plate per zone (front glacis
   * deeper, rear and top thinner); ineffective small-arms hits only ping.
   */
  vehicleHullHit(pos, { zone = 'side', eff = 1, dmg = 0, self = false, cls = null, type = null } = {}) {
    type = vehicleHullType(type);
    const at = positionFrom(pos);
    if (!self && listenerDistance(at) > 170) return false;
    const pitch = { front: 0.8, side: 1, rear: 1.15, top: 1.25, bottom: 0.9 }[zone] ?? 1;
    const weight = Math.max(0.2, Math.min(1, (Number(dmg) || 0) / 120 + 0.25));
    // Budgeted like bullet impacts: sustained HMG fire on a hull cannot crowd out weapon reports.
    if (!cqBudget(self ? 'hullSelf' : 'hull', HULL_HIT_SOUND.window, self ? HULL_HIT_SOUND.selfBudget : HULL_HIT_SOUND.budget)) return false;
    run('vehicleHullHit', () => {
      // Conquest bank: AT/HE/AA rounds crunch the plate (muffled interior take
      // for the crew); rounds that cannot hurt it ping off, sheet metal on a jeep.
      const heavy = eff && (cls ? ['at', 'he', 'aa'].includes(cls) : weight >= 0.6);
      const group = heavy ? (self ? 'cq.hull.heavyIn' : 'cq.hull.heavy') : type === 'jeep' || type === 'boat' ? 'cq.hull.light' : 'cq.hull.small';
      if (cqOneShot(group, { pos: self ? null : at, priority: eff ? 2 : 0 }, {
        gain: heavy ? 0.95 : 0.55 + weight * 0.3, rate: pitch > 1 ? 1 + (pitch - 1) * 0.3 : 1 - (1 - pitch) * 0.3,
      })) return;
      const output = pool.acquire({ pos: self ? null : at, priority: eff ? 2 : 0 }, 0.9);
      if (!eff) {
        primitives.tone(output, { t0: primitives.nowT(), type: 'triangle', f0: 2600 * pitch, f1: 1900 * pitch, att: 0.001, dec: 0.08, g: 0.14 });
        return;
      }
      impactMetal(output, primitives, weight);
      const t = primitives.nowT();
      primitives.tone(output, { t0: t, type: 'triangle', f0: 420 * pitch, f1: 300 * pitch, att: 0.001, dec: 0.35 + weight * 0.3, g: 0.22 * weight });
      primitives.tone(output, { t0: t, type: 'sine', f0: 140 * pitch, f1: 70, att: 0.001, dec: 0.25, g: 0.35 * weight });
    });
    return true;
  },

  /** A round glancing off a tank plate: the ricochet whine over a light plate ping (the crew hears it inside). */
  vehicleRicochet(pos, { self = false } = {}) {
    const at = positionFrom(pos);
    if (!self && listenerDistance(at) > 170) return false;
    if (!cqBudget(self ? 'hullSelf' : 'hull', HULL_HIT_SOUND.window, self ? HULL_HIT_SOUND.selfBudget : HULL_HIT_SOUND.budget)) return false;
    run('vehicleRicochet', () => {
      const t0 = cqOneShot('cq.hull.small', { pos: self ? null : at, priority: 2 }, { gain: 0.8, rate: 0.85 });
      if (cqOneShot('cq.ricochet', { pos: self ? null : at, priority: 2 }, { gain: 1.1, rate: 0.75 + Math.random() * 0.15, delay: 0.02 }) || t0) return;
      const output = pool.acquire({ pos: self ? null : at, priority: 2 }, 0.7);
      const t = primitives.nowT();
      primitives.tone(output, { t0: t, type: 'triangle', f0: 2400, f1: 900, att: 0.002, dec: 0.45, g: 0.2 });
      primitives.tone(output, { t0: t, type: 'sine', f0: 520, f1: 380, att: 0.001, dec: 0.2, g: 0.18 });
    });
    return true;
  },

  /** Positional burning crackle for a burning hull or a fresh wreck; refresh each frame. */
  vehicleBurning(id, pos, intensity = 1) {
    const at = positionFrom(pos);
    if (!at || !engine.ensure() || engine.ctx.state !== 'running') return false;
    const key = String(id);
    run('vehicleBurning', () => {
      const sampled = cqHas('cq.burning');
      refreshLoop(burnLoops, key, {
        pos: at, priority: 1, channel: VEHICLES, hold: VEHICLE_SOUND.burnHold, fade: VEHICLE_SOUND.burnFade,
        max: VEHICLE_SOUND.maxBurnLoops, take: sampled ? 'cq.burning' : null,
        level: (sampled ? CONQUEST_MIX.burning : VEHICLE_SOUND.burnLevel) * vehicleUnit(intensity),
        create: (voice) => {
          // Conquest bank: one of the fire roar loops, picked per key so a wreck keeps its voice.
          const variant = 1 + ([...key].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 2);
          if (cqLoopSource(voice, 'cq.burning', { variant, offset: Math.random() * 4 })) return;
          const ctx = voice.ctx;
          const crackle = ctx.createGain();
          crackle.gain.value = 0.2;
          crackle.connect(voice.gain);
          const flicker = ctx.createOscillator();
          flicker.type = 'sawtooth';
          flicker.frequency.value = 9;
          const depth = ctx.createGain();
          depth.gain.value = 0.6;
          flicker.connect(depth).connect(crackle.gain);
          loopNoise(voice, 'lowpass', 420, 0.6, 0.9);
          loopNoise(voice, 'bandpass', 2600, 1.4, 0.7, crackle);
          voice.sources.push(flicker);
          voice.nodes.push(crackle, depth);
        },
      });
    });
    return true;
  },

  stopVehicleBurning(id) { releaseLoop(burnLoops, String(id), burnLoops.get(String(id)), VEHICLE_SOUND.burnFade); },

  /** Hatch slam (enter) or latch and creak (exit). */
  vehicleHatch(pos, { enter = true, self = false } = {}, type = null) {
    type = vehicleHullType(type);
    const at = positionFrom(pos);
    if (!self && listenerDistance(at) > 60) return false;
    // An open patrol boat has no door: a deck knock and slosh.
    if (type === 'boat') return this.fieldCue('boat_board', at, { self });
    run('vehicleHatch', () => {
      const group = HATCH_GROUPS[type]?.[enter ? 0 : 1];
      // The sliding door's latch is 2.47 s into the take. Keep the final
      // slide on boarding and just the opening movement on disembarking.
      const offset = group === 'cq.hatch.cabin' ? (enter ? 2.08 : 0)
        : group === 'cq.hatch.canopy' ? (enter ? 0.79 : 0.03) : 0;
      if (group && cqOneShot(group, { pos: self ? null : at, priority: 0, channel: VEHICLES }, {
        gain: (self ? 0.56 : 0.72) * (group === 'cq.hatch.canopy' ? 0.63 : 1),
        rate: (enter ? 0.97 : 1.04) + Math.random() * 0.06, offset,
        hold: !enter && AIRCRAFT_KINDS.has(type) ? 0.84 : Infinity,
      })) return;
      const output = pool.acquire({ pos: self ? null : at, priority: 0, channel: VEHICLES }, 0.8);
      const t = primitives.nowT();
      if (enter) {
        primitives.tone(output, { t0: t, type: 'square', f0: 180, f1: 90, att: 0.001, dec: 0.08, g: 0.16 });
        primitives.hiss(output, { t0: t, filter: 'bandpass', f: 900, q: 1.1, dec: 0.12, g: 0.3 });
      } else {
        primitives.tone(output, { t0: t, type: 'triangle', f0: 1400, f1: 1100, att: 0.001, dec: 0.05, g: 0.1 });
        primitives.hiss(output, { t0: t + 0.06, filter: 'bandpass', f: 600, sweepTo: 420, sweepMs: 0.3, q: 2.5, att: 0.03, dec: 0.3, g: 0.12 });
      }
    });
    return true;
  },

  /** Local arcade cue. A single high note opens the timing window, then
   * an ascending pair acknowledges a bonus accepted by the server. */
  clusterCue(phase) {
    if (phase !== 'gold' && phase !== 'success') return false;
    run('clusterCue', () => {
      const output = pool.acquire({ pos: null, priority: 1 }, 0.45);
      const start = primitives.nowT();
      const notes = phase === 'gold' ? [740] : [988, 1480];
      notes.forEach((f, i) => primitives.tone(output, { t0: start + 0.09 * i, type: 'sine',
        f0: f, f1: f, att: 0.007, dec: 0.12, g: 0.08 }));
    });
    return true;
  },

  /** Reload complete: the breech or feed tray clunks home. */
  vehicleReload(pos, { self = false, heavy = false } = {}) {
    const at = positionFrom(pos);
    if (!self && listenerDistance(at) > 50) return false;
    run('vehicleReload', () => {
      const group = heavy ? 'cq.reload.heavy' : 'cq.reload.light';
      const slot = cqPick(group);
      if (slot && cqOneShot(group, { pos: self ? null : at, priority: 0, channel: VEHICLES }, {
        slot, gain: self ? 0.62 : 0.8, rate: 0.96 + Math.random() * 0.08,
        offset: slot === 'cq.reload.heavy.1' ? 0.335 : 0,
      })) return;
      const output = pool.acquire({ pos: self ? null : at, priority: 0, channel: VEHICLES }, 0.6);
      const t = primitives.nowT();
      primitives.tone(output, { t0: t, type: 'square', f0: heavy ? 150 : 260, f1: heavy ? 80 : 160, att: 0.001, dec: 0.06, g: 0.14 });
      primitives.hiss(output, { t0: t + 0.08, filter: 'bandpass', f: heavy ? 700 : 1300, q: 1.6, dec: 0.08, g: 0.22 });
      primitives.tone(output, { t0: t + 0.09, type: 'sine', f0: heavy ? 90 : 140, f1: 60, att: 0.001, dec: 0.12, g: 0.22 });
    });
    return true;
  },

  /**
   * Cockpit cue loop for locks: 'locking' beeps, 'locked' steady tone,
   * 'inbound' fast warble (the hull is being locked or targeted), 'acquire' /
   * 'lock' for the shooter's own seeker, or null/'off' to silence. Refresh
   * each frame while the state holds.
   */
  vehicleLockTone(mode) {
    this._cueLoop('lock', mode);
  },

  /** Damage alarm (own hull below 30 %); refresh each frame while active. */
  vehicleAlarm(active, { air = false } = {}) {
    this._cueLoop('alarm', active ? (air ? 'alarmAir' : 'alarm') : null);
  },

  _cueLoop(slot, mode) {
    const cue = mode && VEHICLE_CUES[mode];
    const voice = cueLoops.get(slot);
    if (!cue) { if (voice) releaseLoop(cueLoops, slot, voice, VEHICLE_SOUND.cueFade); return false; }
    if (!engine.ensure() || engine.ctx.state !== 'running') return false;
    if (voice && voice.mode !== mode) releaseLoop(cueLoops, slot, voice, 0.02);
    const sampled = cqHas(`cq.cue.${mode}`);
    run('vehicleCue', () => {
      refreshLoop(cueLoops, slot, {
        take: sampled ? mode : null,
        priority: 2, hold: VEHICLE_SOUND.cueHold, fade: VEHICLE_SOUND.cueFade, max: 2, level: sampled ? CONQUEST_MIX.cue : cue.level,
        create: (next) => {
          const ctx = next.ctx;
          next.mode = mode;
          if (sampled && cqLoopSource(next, `cq.cue.${mode}`)) return;
          const tone = ctx.createOscillator();
          tone.type = 'square';
          tone.frequency.value = cue.hz;
          const shape = ctx.createBiquadFilter();
          shape.type = 'lowpass';
          shape.frequency.value = cue.hz * 3;
          const gate = ctx.createGain();
          gate.gain.value = cue.gate ? 0.5 : 1;
          tone.connect(shape).connect(gate).connect(next.gain);
          next.sources.push(tone);
          next.nodes.push(shape, gate);
          if (cue.gate) {
            const lfo = ctx.createOscillator();
            lfo.type = 'square';
            lfo.frequency.value = cue.gate;
            const depth = ctx.createGain();
            depth.gain.value = 0.5;
            lfo.connect(depth).connect(gate.gain);
            next.sources.push(lfo);
            next.nodes.push(depth);
          }
        },
      });
    });
    return true;
  },

  /**
   * A hull blowing up: a heavy boom with debris rattle near it and a far
   * rumble beyond 150 m. Cook-offs (`secondary`) are shorter and sharper.
   */
  vehicleDestruction(pos, type = 'jeep', { secondary = false } = {}) {
    type = vehicleHullType(type);
    const at = positionFrom(pos);
    const distance = listenerDistance(at);
    if (distance > VEHICLE_SOUND.farRange) return { near: false, far: false };
    // A boat goes up on the water: its spray over the blast.
    if (type === 'boat' && !secondary) this.fieldCue('water_burst', at, { size: 0.8 });
    const heavy = type === 'tank' ? 1 : type === 'jeep' || type === 'boat' ? 0.7 : 0.85;
    const near = distance <= VEHICLE_SOUND.crackTo;
    const handover = nearHandover(distance);
    const group = secondary ? 'cq.cookoff' : DESTRUCTION_GROUPS[type];
    if (group && cqHas(group)) {
      // Conquest bank: per-class fuel and ammo blast (airborne breakup and crash
      // for aircraft) or a cook-off crackle, plus the recorded distant boom.
      if (near) run('vehicleDestruction', () => {
        cqOneShot(group, { pos: at, priority: 3, range: 'far' }, {
          gain: (secondary ? 0.85 : CONQUEST_MIX.blast * 1.1) * handover.gain, delay: handover.delay,
          rate: 0.96 + Math.random() * 0.08, echo: secondary ? 0.1 : 0.25,
        });
      });
      const far = farLayer(at, { gain: secondary ? 0.6 : 1.1, low: 44, lifetime: secondary ? 1.6 : 3 });
      return { near, far };
    }
    if (near) run('vehicleDestruction', () => {
      const output = pool.acquire({ pos: at, priority: 3, range: 'far' }, (secondary ? 1.4 : 3.2) + handover.delay);
      output.gain.value = (secondary ? 0.9 : 1.25) * handover.gain;
      const t = primitives.nowT(handover.delay);
      if (!secondary && samples.play('grenades.rocket.explosion', output, { gain: 0.9, rate: 0.82, delay: handover.delay })) {
        primitives.tone(output, { t0: t, type: 'sine', f0: 52, f1: 22, att: 0.002, dec: 1.2, g: 0.6 * heavy });
      } else {
        primitives.hiss(output, { t0: t, filter: 'lowpass', f: secondary ? 1100 : 620, q: 0.55, dec: secondary ? 0.35 : 0.9, g: 0.85 });
        primitives.tone(output, { t0: t, type: 'sine', f0: secondary ? 88 : 50, f1: 24, att: 0.001, dec: secondary ? 0.4 : 1.1, g: 0.9 * heavy });
        primitives.hiss(output, { t0: t + 0.01, filter: 'bandpass', f: 1500, q: 0.8, dec: 0.2, g: 0.4 });
      }
      if (!secondary) {
        // Metal rain: a few delayed clatters as fragments land.
        for (let i = 0; i < 5; i++) {
          primitives.tone(output, { t0: t + 0.6 + i * 0.23 + Math.random() * 0.1, type: 'triangle',
            f0: 900 + Math.random() * 900, f1: 500, att: 0.001, dec: 0.08, g: 0.05 });
        }
      }
      sendEcho(output, primitives, 0.4, engine.echoIn, addCleanup);
    });
    const far = farLayer(at, { gain: secondary ? 0.6 : 1.1, low: 44, lifetime: secondary ? 1.6 : 3 });
    return { near, far };
  },

  /**
   * Turret servo whine while the main gun traverses (`speed01` = traverse
   * rate 0..1, refreshed each frame); 0 stops it with the stop clunk. Quiet
   * outside, full for the crew (self). Conquest bank only.
   */
  vehicleTurret(id, pos, speed01, { self = false, steering = false } = {}) {
    const key = String(id);
    const at = positionFrom(pos);
    const rate = vehicleUnit(speed01);
    const voice = turretLoops.get(key);
    if (rate <= 0.02) {
      if (!voice) return false;
      releaseLoop(turretLoops, key, voice, 0.1);
      if (cqHas('cq.tank.turretStop')) {
        // The loop already covers the servo whine before the brake engages.
        // A small aim correction should only produce a quiet catch.
        run('vehicleTurret', () => cqOneShot('cq.tank.turretStop', { pos: self ? null : at, priority: 0, channel: VEHICLES }, {
          offset: 0.276, gain: (self ? (voice.steering ? 0.24 : 0.43) : 0.35) * (0.25 + 0.75 * voice.speed),
          rate: 0.96 + Math.random() * 0.08,
        }));
      }
      return true;
    }
    if (!cqHas('cq.tank.turret') || !engine.ensure() || engine.ctx.state !== 'running') return false;
    if (!self && listenerDistance(at) > 40) return false;
    run('vehicleTurret', () => {
      const cutoff = steering ? 1660 : 18000;
      refreshLoop(turretLoops, key, {
        pos: self ? null : at, priority: 1, channel: VEHICLES, hold: 0.15, fade: 0.12, max: 2,
        level: CONQUEST_MIX.turret * (self ? (steering ? 0.62 : 1) : 0.5) * (0.45 + 0.55 * rate),
        create: (next) => {
          if (self) {
            const filter = next.cabin = next.ctx.createBiquadFilter();
            filter.type = 'lowpass';
            filter.Q.value = -2;
            filter.frequency.value = cutoff;
            filter.connect(next.gain);
            next.nodes.push(filter);
          }
          next.whine = cqLoopSource(next, 'cq.tank.turret', { rate: 0.7, offset: Math.random() * 2, dest: next.cabin ?? next.gain });
        },
        retune: (next, t) => {
          next.speed = rate;
          // A long chassis turn would otherwise mask the tread contact in
          // the cabin. Ease out more slowly as the driver centers the turn.
          if (next.cabin && next.steering !== steering) {
            next.cabin.frequency.setTargetAtTime(cutoff, t, steering ? 0.035 : 0.4);
          }
          next.steering = steering;
          next.whine?.source.playbackRate.setTargetAtTime(0.8 + 0.4 * rate, t, 0.08);
        },
      });
    });
    return true;
  },

  stopVehicleTurret(id) { releaseLoop(turretLoops, String(id), turretLoops.get(String(id)), 0.1); },

  /** Turbine wind-up ('up') or blades slowing ('down') of a rotorcraft. Conquest bank only. */
  vehicleRotorSpool(pos, direction = 'up', { self = false, kind = 'helicopter', id = null } = {}) {
    const group = direction === 'down' ? 'cq.rotor.spoolDown' : 'cq.rotor.spoolUp';
    const at = positionFrom(pos);
    if (!cqHas(group) || (!self && listenerDistance(at) > VEHICLE_SOUND.crackTo)) return false;
    // The full takes last 4.2 / 6.6 s. Use only the turbine sweeps and
    // hand them over to the live rotor before the recorded blades take over.
    const down = direction === 'down', heavy = kind === 'transport';
    const hold = down ? (heavy ? 2 : 1.82) : (heavy ? 1.53 : 1.35);
    run('vehicleRotorSpool', () => {
      const output = cqOneShot(group, { pos: self ? null : at, priority: 1, channel: VEHICLES, lowpass: self ? 2500 : 5500 }, {
        gain: (self ? 0.27 : 0.39) * (down ? 0.71 : 1), rate: heavy ? 0.92 : 1.03, offset: down ? 2.95 : 0.27, hold,
      });
      bindAircraftCue(id, output, hold);
    });
    return true;
  },

  /** One short light-off at the power transition. The continuous roar is in vehicleLoop. */
  jetBurnerOn(pos, { self = false } = {}) {
    const at = positionFrom(pos);
    if (!cqHas('cq.jet.burnerOn') || (!self && (!at || listenerDistance(at) > 170))) return false;
    run('jetBurnerOn', () => cqOneShot('cq.jet.burnerOn', { pos: self ? null : at, priority: 1, channel: VEHICLES, lowpass: self ? 1350 : 8600 }, {
      gain: self ? 0.28 : 0.52, rate: 0.98 + Math.random() * 0.04, hold: 0.94,
    }));
    return true;
  },

  /**
   * Jet pass: `pos` is the closest-approach point and `delay` the seconds
   * until the jet gets there; the take's loudest moment lands on the pass.
   */
  jetFlyby(pos, { delay = 0, id = null, from = null } = {}) {
    const at = positionFrom(pos);
    if (!at || !cqHas('cq.jet.flyby') || listenerDistance(at) > VEHICLE_SOUND.farRange) return false;
    run('jetFlyby', () => {
      const slot = cqPick('cq.jet.flyby');
      const index = Math.max(0, Number(slot?.split('.').pop()) - 1) || 0;
      const timing = alignPeak(delay, JET_FLYBY_PEAKS[index] ?? 3);
      const hold = delay - timing.delay + 3;
      const output = cqOneShot('cq.jet.flyby', { pos: positionFrom(from) || at, priority: 2, range: 'far', channel: VEHICLES }, {
        slot, gain: 0.82, hold, ...timing,
      });
      bindAircraftCue(id, output, hold + timing.delay);
    });
    return true;
  },

  /** Move an existing take without extending its deadline or re-triggering it. */
  moveAircraftCue(id, pos) {
    const cue = aircraftCues.get(id);
    if (!cue) return;
    const left = cue.until - engine.now;
    if (left <= 0 || !pool?.refresh(cue.output, { pos }, left)) aircraftCues.delete(id);
  },

  stopAircraftCue(id) {
    const cue = aircraftCues.get(id);
    if (cue) fadeVoice(cue.output, 0.12);
    aircraftCues.delete(id);
  },

  /** Tank shell passing the listener: AP supersonic crack, HE incoming whistle, aligned to the pass. */
  shellFlyby(pos, { he = false, delay = 0, id = null } = {}) {
    const group = he ? 'cq.shell.he' : 'cq.shell.ap';
    const at = positionFrom(pos);
    if (!at || !cqHas(group)) return false;
    run('shellFlyby', () => {
      const output = cqOneShot(group, { pos: at, priority: 2 }, {
        gain: he ? 0.7 : 0.9, rate: 0.96 + Math.random() * 0.08, ...alignPeak(delay, he ? 1.6 : 0.16) });
      if (!output || id == null) return;
      const now = engine.now;
      for (const [key, entry] of shellPasses) if (entry.passAt < now) shellPasses.delete(key);
      shellPasses.set(String(id), { output, passAt: now + Math.max(0, Number(delay) || 0) });
    });
    return true;
  },

  /** The shell `id` burst before its pass: silence its pending whistle or crack. */
  cancelShellFlyby(id) {
    const entry = shellPasses.get(String(id));
    if (!entry) return false;
    shellPasses.delete(String(id));
    if (engine.now >= entry.passAt) return false;
    fadeVoice(entry.output, 0.05);
    return true;
  },

  /** Jeep skid on a hard turn (gravel). Conquest bank only. */
  vehicleSkid(pos, { self = false } = {}) {
    const at = positionFrom(pos);
    if (!cqHas('cq.jeep.skid') || (!self && listenerDistance(at) > 70)) return false;
    run('vehicleSkid', () => cqOneShot('cq.jeep.skid', { pos: self ? null : at, priority: 0, channel: VEHICLES }, {
      gain: self ? 0.36 : 0.54, rate: 0.92 + Math.random() * 0.16, offset: 0.115,
    }));
    return true;
  },

  /** Tracks or tyres churning through a ford; refresh each frame while wading. */
  vehicleWade(id, pos, intensity = 1, { self = false } = {}) {
    const at = positionFrom(pos);
    if (!at || !cqHas('cq.wade.loop') || !engine.ensure() || engine.ctx.state !== 'running') return false;
    if (!self && listenerDistance(at) > 70) return false;
    const key = String(id);
    run('vehicleWade', () => {
      const wash = vehicleUnit(intensity);
      refreshLoop(wadeLoops, key, {
        pos: self ? null : at, priority: 1, channel: VEHICLES, hold: 0.4, fade: 0.4, max: 2,
        level: CONQUEST_MIX.wade * wash * (self ? 0.61 : 0.83),
        create: (voice) => { voice.wash = cqLoopSource(voice, 'cq.wade.loop', { offset: Math.random() * 2 }); },
        retune: (voice, t) => voice.wash?.source.playbackRate.setTargetAtTime(0.74 + 0.43 * wash, t, 0.13),
      });
    });
    return true;
  },

  stopVehicleWade(id) { releaseLoop(wadeLoops, String(id), wadeLoops.get(String(id)), 0.3); },

  /** Bow splash as a hull drives into the water. */
  vehicleWadeSplash(pos, { self = false, speed = 10 } = {}) {
    const at = positionFrom(pos);
    if (!cqHas('cq.wade.splash') || (!self && listenerDistance(at) > 70)) return false;
    const surge = vehicleUnit(speed / 15);
    run('vehicleWadeSplash', () => cqOneShot('cq.wade.splash', { pos: self ? null : at, priority: 0, channel: VEHICLES }, {
      gain: (self ? 0.37 : 0.53) * (0.25 + 0.75 * surge), offset: 1.16, hold: 0.85 + surge * 0.65,
      rate: 1.08 + Math.random() * 0.14 - 0.23 * surge,
    }));
    return true;
  },

  /** Ejection seat fired: canopy bolts, canopy tear and the seat rocket. */
  ejectionSeat(pos, { self = false } = {}) {
    const at = positionFrom(pos);
    if (!cqHas('cq.eject') || (!self && listenerDistance(at) > VEHICLE_SOUND.crackTo)) return false;
    run('ejectionSeat', () => cqOneShot('cq.eject', { pos: self ? null : at, priority: 2, range: 'far' }, { gain: 0.9 }));
    return true;
  },

  /** Canopy snapping open. */
  parachuteOpen(pos, { self = false } = {}) {
    const at = positionFrom(pos);
    if (!cqHas('cq.chute.open') || (!self && listenerDistance(at) > 80)) return false;
    run('parachuteOpen', () => cqOneShot('cq.chute.open', { pos: self ? null : at, priority: 0 }, { gain: self ? 0.8 : 0.7 }));
    return true;
  },

  /** Wind and canopy flutter under an open chute; refresh each frame. */
  parachuteDescent(id, pos, { self = false } = {}) {
    const at = positionFrom(pos);
    if (!at || !cqHas('cq.chute.descent') || !engine.ensure() || engine.ctx.state !== 'running') return false;
    if (!self && listenerDistance(at) > 30) return false;
    const key = String(id);
    run('parachuteDescent', () => {
      refreshLoop(chuteLoops, key, {
        pos: self ? null : at, priority: 1, hold: 0.3, fade: 0.5, max: 2, level: CONQUEST_MIX.descent * (self ? 1 : 0.5),
        create: (voice) => { cqLoopSource(voice, 'cq.chute.descent', { offset: Math.random() * 3 }); },
      });
    });
    return true;
  },

  stopParachuteDescent(id) { releaseLoop(chuteLoops, String(id), chuteLoops.get(String(id)), 0.4); },

  /**
   * Bullet hitting the world (`surface`: dirt/grass/gravel/sand, stone, wood,
   * metal, glass, cloth, water). Short taps use the decoded material takes
   * outside Conquest as well. A pellet burst shares one small contact budget.
   */
  bulletImpact(surface, pos) {
    const kind = surface === 'dirt' ? 'gravel' : Object.hasOwn(BULLET_SURFACES, surface) ? surface : 'stone';
    const at = positionFrom(pos);
    if (!at || at.length !== 3 || !at.every(Number.isFinite) || !samples) return false;
    const distance = listenerDistance(at);
    if (distance > BULLET_IMPACT_SOUND.range) return false;
    const recorded = structureGroup(`bullet.${BULLET_SURFACES[kind]}`);
    const bank = recorded || `pickaxe.dig.${kind}`;
    if (!recorded && kind !== 'water' && !builtInSamplesPromise && !cqSlots(bank).length) return false;
    if (!cqBudget(`bullet.${kind}`, .024, 2)) return false;
    if (!cqBudget('bullet', BULLET_IMPACT_SOUND.window, BULLET_IMPACT_SOUND.budget)) return false;
    run('bulletImpact', () => {
      const hard = kind === 'stone' || kind === 'metal';
      const glance = hard && distance <= BULLET_IMPACT_SOUND.ricochetRange
        && Math.random() < BULLET_IMPACT_SOUND.ricochet && cqBudget('ricochet', .23, 1);
      // Take four already has a glancing whine. Don't get a ricochet on a
      // distant or direct impact just because it was next in the rotation.
      let slot = cqPick(bank);
      if (!glance && slot === 'cq.bullet.stone.4') slot = cqPick(bank);
      const rate = recorded ? primitives.rnd(.93, 1.07) : primitives.rnd(1.05, 1.22);
      const soil = BULLET_SURFACES[kind] === 'dirt';
      const chip = soil ? 'earth' : kind;
      const fracture = `weapons.quarry.fracture.${chip}`;
      const close = kind === 'stone' || samples.getBuffer(fracture)
        ? Math.max(0, Math.min(1, (32 - distance) / 12)) : 0;
      // The dry knock of a small wood hit is very resonant. Make room for
      // the splinter layer if it is available at this range.
      const body = 1 - close * (kind === 'wood' ? .6 : soil ? .26 : 0);
      const gain = CONQUEST_MIX.bullet * (recorded && hard ? 1.06 : .78) * body;
      const length = (samples.getBuffer(slot)?.duration || .46) / rate;
      const output = pool.acquire({ pos: at, priority: 0, acousticKind: 'impact' },
        Math.max(length, glance ? .83 : .24) + .035);
      if (!pool.live(output)) return;
      if (!slot || !samples.play(slot, output, { gain, rate })) {
        fractureFallback(output, kind, gain);
        return;
      }
      if (close) {
        const rubble = kind === 'stone' && (Math.random() < .5 || !samples.getBuffer(fracture))
          && structureGroup('debris.stone');
        renderChips(output, primitives, samples, addCleanup, rubble ? 'rubble' : chip, rubble ? cqPick(rubble) : fracture, close);
      }
      if (hard) {
        // The small hard-surface takes are mostly a high tick. A low chip
        // carries their onset, including on laptop speakers.
        primitives.hiss(output, { f: primitives.rnd(590, 990), q: .64, dec: .085, g: .42 * gain });
        if (kind === 'stone') primitives.hiss(output, { t0: primitives.nowT(.013), f: primitives.rnd(2050, 3400),
          q: .8, att: .003, dec: .098, g: .2 * gain });
      } else if (recorded && soil) {
        // All three ground types share the same short dirt impact. The
        // material-specific spray distinguishes leaves, sand and gravel.
        const grit = IMPACT_PARAMS[kind];
        primitives.hiss(output, { t0: primitives.nowT(.005), f: grit.f, q: grit.q,
          att: .008, dec: grit.dec, g: .45 * gain });
      }
      if (glance && slot !== 'cq.bullet.stone.4' && cqHas('cq.ricochet')) {
        samples.play(cqPick('cq.ricochet'), output, { gain: gain * .64, rate: primitives.rnd(.93, 1.1), delay: .015 });
      }
    });
    return true;
  },

  /**
   * Decode the Conquest bank (audio/conquest-bank.js manifest) in the
   * background. Every cue keeps its procedural voice until its take decodes.
   */
  loadConquestBank(manifest, fetchImpl) {
    if (!manifest || typeof manifest !== 'object' || !engine.ensure()) return Promise.resolve(Object.freeze({ loaded: 0, failed: 0 }));
    ensureAudioModules();
    conquestBankPromise ??= loadConquestSlots(manifest, fetchImpl, conquestBankGeneration, 0);
    return conquestBankPromise;
  },

  /**
   * Decode the few licensed collapse takes (creak, debris) every mode uses;
   * slots already decoded are skipped. Conquest's own bank carries them too.
   */
  loadStructureBank(manifest, fetchImpl) {
    if (!manifest || typeof manifest !== 'object' || !engine.ensure()) return Promise.resolve(Object.freeze({ loaded: 0, failed: 0 }));
    ensureAudioModules();
    return samples.loadMissing(manifest, fetchImpl);
  },

  /** Release the Conquest bank's decoded PCM after a Conquest match. */
  unloadConquestBank() {
    conquestBankPromise = null;
    conquestBankGeneration++;
    shellPasses.clear();
    cqLastVariant.clear();
    cqBudgets.clear();
    return samples?.unload(CQ_PREFIX) || 0;
  },

  /** The shared engine and decoded bank for the Conquest soundscape and objective cues. */
  conquestAudio() {
    return { engine, getBuffer: slot => samples?.getBuffer(slot) || null, pick: group => cqPick(group), has: group => cqHas(group) };
  },

  stopVehicleCues() {
    for (const id of aircraftCues.keys()) this.stopAircraftCue(id);
    for (const map of [gunLoops, burnLoops, missileLoops, cueLoops, turretLoops, wadeLoops, chuteLoops, sirenLoops, floodLoops]) {
      for (const [key, voice] of [...map]) releaseLoop(map, key, voice, 0.05);
      map.clear();
    }
    for (const { output } of shellPasses.values()) fadeVoice(output, 0.04);
    shellPasses.clear();
    gunShots.clear();
  },

  setListener(listener) {
    engine.setListener(listener);
  },

  setWorld(world) { engine.setWorld(world); },
  invalidateAcoustics() { engine.invalidateAcoustics(); },
  acousticsDiagnostics(options) { return engine.acousticsDiagnostics(options); },
};
