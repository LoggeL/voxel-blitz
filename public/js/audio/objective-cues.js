/**
 * Conquest objective audio: procedural stingers (built from the shared
 * synthesis primitives, read-only) plus announcer calls from Gemini TTS
 * WAVs (tools/synthesize-announcer-gemini.mjs). Every cue maps 1:1 to an authoritative event:
 *
 *   flag_state  (own side starts capturing / neutralizing) → capture_start
 *   flag_state  (enemy on an own flag)                     → announcer under_attack_X
 *   flag_neutralized (we neutralized an enemy flag)         → neutralized
 *   flag_neutralized (an own flag was neutralized)          → lost + lost_X
 *   flag_captured    (own team)                             → captured + captured_X
 *   ticket_low       (own team)                             → ticket_low + tickets_low
 *   sector_captured  (Breakthrough, own / enemy attackers)  → captured + winning / lost + losing
 *   sector_overtime  (Breakthrough, own attackers)          → ticket_low + losing (defenders hear winning)
 *   match end (phase → post, winner)                       → victory / defeat
 *   bridge failing / down (Iron Bridge collapse, both teams) → ticket_low / neutralized
 *   map_event (docs/conquest.md "Map events")              → the definition's `cues`
 *                                                            (default ticket_low as it warns, neutralized as it strikes)
 *
 * Breakthrough has no sector lines of its own: the momentum calls come from
 * the Titanfall bank (BREAKTHROUGH_CUES, loaded with the objective WAVs).
 *
 * With the Conquest bank decoded (`bank` = sfx.conquestAudio()), the
 * capture-start, neutralized, captured, lost and low-tickets stingers play
 * their synthesized bank takes (project-original, see docs/audio/conquest-sfx.md),
 * and a progress tick loop runs while the local player
 * stands in a zone whose control is moving (pitch follows the control level).
 *
 * The live layer only damps repeats of the same call: the capture-start
 * stinger plays while the local player stands in that flag's zone (when the
 * integrator passes the self row to syncMatch) and at most once per
 * CAPTURE_START_REPEAT_MS per flag; "under attack" for one flag at most once
 * per UNDER_ATTACK_REPEAT_MS, because flag_state also fires on every mover
 * change (neutralizing → contested → neutralizing).
 */
import { createVoices } from './primitives.js';
import { channelBus } from './sound-mix.js';
import {
  BREAKTHROUGH_CUES, OBJECTIVE_CUES, breakthroughAnnouncerCue, objectiveAnnouncerCue, objectiveCueUrl, titanfallCueUrl,
} from '../../../shared/announcer.js';
import { CONQUEST_RULES, FRONTIER_PLAN, decodeConquestPlayer } from '../../../shared/conquest-contract.js';
import { MAP_EVENT_DEFS, mapEventDef } from '../../../shared/conquest-map-events.js';
import { conquestPlanFor } from '../../../shared/world/battlefield-plans.js';

export const OBJECTIVE_STINGERS = Object.freeze(['capture_start', 'neutralized', 'captured', 'lost', 'ticket_low', 'victory', 'defeat', 'ribbon']);
const STINGER_GAIN = 0.5;
/** Recorded stinger takes (Conquest bank groups) and their level against the announcer. */
export const OBJECTIVE_SAMPLE_CUES = Object.freeze({
  capture_start: 'cq.flag.start', neutralized: 'cq.flag.neutralized', captured: 'cq.flag.captured',
  lost: 'cq.flag.lost', ticket_low: 'cq.flag.ticketsLow',
  // A ribbon earned (own `ribbon` event) reuses the capture-start take; no dedicated sample yet.
  ribbon: 'cq.flag.start',
});
// [post-bus level, playback rate, low-pass Hz, maximum seconds]. Tame the
// long bright tails of the original synth takes under spoken objective calls.
const SAMPLE_MIX = Object.freeze({
  capture_start: [0.39, 0.86, 1850, 0.45], neutralized: [0.4, 0.81, 1460, 0.65],
  captured: [0.355, 0.89, 1750, 1.26], lost: [0.32, 0.79, 1360, 0.91],
  ticket_low: [0.41, 0.91, 2250, 1.9], ribbon: [0.31, 1.19, 2500, 0.32],
});
export const CAPTURE_LOOP = Object.freeze({ group: 'cq.flag.progress', level: 0.21, fade: 0.25, states: Object.freeze(['capturing', 'neutralizing', 'restoring']) });
export const CAPTURE_START_REPEAT_MS = 4000;
export const UNDER_ATTACK_REPEAT_MS = 20000;
const FLAG_ZONES = new Map(FRONTIER_PLAN.flags.map(f => [f.id, f]));

/**
 * True when `pos` stands inside the flag's capture zone: within its radius and,
 * when both heights are known, within CONQUEST_RULES.presenceDy of the flag
 * like the server's presence test (a pilot flying over a flag is not in it).
 * `zones` maps flag id -> {x, y?, z, radius} (default: the plan, which has no heights).
 */
export function insideFlagZone(flagId, pos, zones = FLAG_ZONES) {
  const flag = zones.get(flagId);
  if (!flag || !Number.isFinite(pos?.x) || !Number.isFinite(pos?.z)) return false;
  if (Math.hypot(pos.x - flag.x, pos.z - flag.z) > flag.radius) return false;
  return !Number.isFinite(flag.y) || !Number.isFinite(pos.y) || Math.abs(pos.y - flag.y) <= CONQUEST_RULES.presenceDy;
}

/**
 * Flag zones of the active map: its metadata flags (centres, heights, radii)
 * when it has any, else the frozen plan of `plan` (Frontier by default). A
 * metadata flag without a radius takes the plan's.
 */
export function flagZonesFrom(metaFlags, plan = FRONTIER_PLAN) {
  const planned = new Map((plan?.flags ?? []).map(f => [f.id, f]));
  const flags = (Array.isArray(metaFlags) ? metaFlags : [])
    .filter(flag => typeof flag?.id === 'string' && Number.isFinite(flag.x) && Number.isFinite(flag.z));
  if (!flags.length) return planned;
  return new Map(flags.map(flag => [flag.id, { x: flag.x, y: Number.isFinite(flag.y) ? flag.y : null, z: flag.z,
    radius: Number.isFinite(flag.radius) ? flag.radius : planned.get(flag.id)?.radius ?? 20 }]));
}

/** Flag owners at match start: the metadata flags' `home` teams, else the plan's. */
export function initialFlagOwners(metaFlags, plan = FRONTIER_PLAN) {
  const flags = (Array.isArray(metaFlags) ? metaFlags : []).filter(flag => typeof flag?.id === 'string');
  return new Map((flags.length ? flags : plan?.flags ?? []).map(f => [f.id, f.home ?? null]));
}

/** Pure: the stinger an event earns for the local team (a ribbon: for the local player), or null. */
export function stingerForEvent(ev, selfTeam, selfId = null) {
  if (!ev || !selfTeam) return null;
  switch (ev.kind) {
    case 'flag_state':
      return ev.team === selfTeam && (ev.state === 'capturing' || ev.state === 'neutralizing') ? 'capture_start' : null;
    case 'flag_neutralized':
      if (ev.prev === selfTeam && ev.team !== selfTeam) return 'lost';
      return ev.team === selfTeam ? 'neutralized' : null;
    case 'flag_captured':
      return ev.team === selfTeam ? 'captured' : null;
    case 'ticket_low':
      return ev.team === selfTeam ? 'ticket_low' : null;
    case 'sector_captured':
      return ev.team === selfTeam ? 'captured' : 'lost';
    case 'sector_overtime':
      return ev.team === selfTeam ? 'ticket_low' : null;
    case 'match_end':
      return ev.winner == null ? null : ev.winner === selfTeam ? 'victory' : 'defeat';
    case 'ribbon':
      return selfId != null && String(ev.id) === String(selfId) ? 'ribbon' : null;
    case 'bridge':
      // The Iron Bridge collapse reuses the alarm and the loss stingers (no bridge recording or announcer line yet).
      return ev.name === 'failing' ? 'ticket_low' : ev.name === 'down' ? 'neutralized' : null;
    case 'map_event':
      // Map events (docs/conquest.md "Map events") reuse them too (mapEventAudio reads the definition's cues).
      return mapEventAudio(ev, selfTeam).stinger;
    default:
      return null;
  }
}

/** Announcer cues a map event definition may name (shared/announcer.js); `under_attack` / `captured` / `lost` take its flag. */
const EVENT_FLAG_CUES = new Set(['under_attack', 'captured', 'lost']);
const EVENT_PLAIN_CUES = new Set(['tickets_low', ...BREAKTHROUGH_CUES]);

/**
 * Pure: the stinger and announcer cue of one `map_event` for the local team,
 * from the definition's `cues[<phase>]` (shared/map-events/define.js): `own`
 * when the event's team is the viewer's, `enemy` when it is the other one,
 * else `any`. Without cues the alarm stinger plays as it warns and the hit
 * as it strikes, with no announcer line. Notes stay silent.
 */
export function mapEventAudio(ev, selfTeam, defs = MAP_EVENT_DEFS) {
  const none = { stinger: null, cue: null };
  if (!ev || ev.kind !== 'map_event' || ev.note || !selfTeam) return none;
  const def = mapEventDef(ev.event, defs);
  const cues = def?.cues;
  if (!cues) return { stinger: ev.phase === 'warning' ? 'ticket_low' : ev.phase === 'active' ? 'neutralized' : null, cue: null };
  const c = cues[ev.phase];
  if (!c) return none;
  const side = ev.team ? (ev.team === selfTeam ? 'own' : 'enemy') : null;
  let cue = (side ? c[side] : null) ?? c.any ?? null;
  if (cue && EVENT_FLAG_CUES.has(cue)) cue = def.flag && OBJECTIVE_CUES[`${cue}_${def.flag}`] ? `${cue}_${def.flag}` : null;
  else if (cue && !EVENT_PLAIN_CUES.has(cue) && !OBJECTIVE_CUES[cue]) cue = null;
  const stinger = c.stinger && OBJECTIVE_STINGERS.includes(c.stinger) ? c.stinger : null;
  return { stinger, cue };
}

/** Pure: the announcer cue of a match end. */
export const matchEndCue = (winner, selfTeam) => winner == null || !selfTeam ? null : winner === selfTeam ? 'victory' : 'defeat';

/** A short felt strike and a slower low resonance. The first overtone dies
 * before the body, leaving space for the first syllable of the call. */
function score(notes, swell = 0) {
  return {
    notes: notes.flatMap(([start, hz, level, length]) => [
      [start, 'sine', hz, null, level, 0.012, length],
      [start + 0.004, 'sine', hz * 2.005, null, level * 0.34, 0.006, length * 0.53],
      [start + 0.017, 'sine', hz * 2.984, null, level * 0.135, 0.009, length * 0.35],
    ]),
    noise: swell ? [[0, 'bandpass', 480, 1380, swell, 0.64]] : [],
  };
}

// Tuned to the same tonal centre for a first capture during bank warm-up
// and for the two end-of-round cadences, which have no recorded counterparts.
export const STINGER_SCORES = Object.freeze({
  capture_start: score([[0, 440, 0.105, 0.37], [0.104, 660, 0.118, 0.47]]),
  neutralized: score([[0, 330, 0.14, 0.49], [0.15, 196, 0.14, 0.62]], 0.08),
  captured: score([[0, 196, 0.125, 0.91], [0.12, 330, 0.12, 0.63], [0.26, 523, 0.135, 0.97]], 0.07),
  lost: score([[0, 330, 0.125, 0.55], [0.17, 220, 0.15, 0.64], [0.225, 110, 0.16, 0.86]], 0.08),
  ticket_low: score([[0, 440, 0.15, 0.38], [0.18, 330, 0.14, 0.34], [0.47, 440, 0.14, 0.48]]),
  victory: score([[0, 131, 0.19, 1.64], [0.038, 196, 0.12, 0.91], [0.19, 262, 0.16, 0.75],
    [0.36, 330, 0.135, 0.88], [0.54, 392, 0.125, 1.56], [0.58, 523, 0.13, 1.64], [0.585, 131, 0.15, 1.62]], 0.11),
  defeat: score([[0, 165, 0.17, 1.28], [0.02, 330, 0.13, 0.81], [0.28, 262, 0.14, 0.82],
    [0.57, 110, 0.2, 1.55], [0.63, 165, 0.12, 1.38], [0.66, 220, 0.11, 1.45]], 0.105),
  ribbon: score([[0, 523, 0.087, 0.29], [0.07, 784, 0.093, 0.35], [0.145, 1047, 0.08, 0.47]]),
});

/**
 * Engine view: the shared AudioEngine (ctx / bus / noiseBuffer getters, read
 * live because its context starts after the first gesture) or a raw
 * AudioContext wrapped with its own output gain and white-noise buffer.
 */
function engineFrom(audioContext) {
  if (!audioContext) return () => null;
  if ('ctx' in audioContext) return () => (audioContext.ctx ? audioContext : null);
  const ctx = audioContext;
  if (typeof ctx.createGain !== 'function') return () => null;
  let wrapped = null;
  return () => {
    if (wrapped || ctx.state === 'closed') return wrapped;
    const bus = ctx.createGain();
    bus.gain.value = 0.9;
    bus.connect(ctx.destination);
    const rate = ctx.sampleRate || 44100;
    const noiseBuffer = ctx.createBuffer(1, rate, rate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    wrapped = { ctx, bus, noiseBuffer };
    return wrapped;
  };
}

/** Render one stinger score through primitives (tone / hiss) into `dest`. */
export function playStinger(voices, dest, id, at) {
  const score = STINGER_SCORES[id];
  if (!score || !voices) return false;
  for (const [start, type, f0, f1, g, att, dec] of score.notes) {
    voices.tone(dest, { t0: at + start, type, f0, f1: f1 || undefined, g, att, dec });
  }
  for (const [start, filter, f, sweepTo, g, dec] of score.noise || []) {
    voices.hiss(dest, { t0: at + start, filter, f, sweepTo, g, att: 0.02, dec });
  }
  return true;
}


/** Comm rose / squad order radio: the conquest bank's squelch, at most once per RADIO_REPEAT_MS. */
const RADIO_SAMPLE = 'cq.amb.squelch';
const RADIO_GAIN = 0.32;
const RADIO_REPEAT_MS = 700;

const defaultClock = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());

export function createObjectiveCues({ audioContext = null, announcer = null, fetchImpl = globalThis.fetch?.bind(globalThis),
  hidden = () => globalThis.document?.hidden === true, now = defaultClock, bank = null, flagZones = null, mapId = null } = {}) {
  // The active map's flags (`flagZones`: its metadata conquest.flags), its frozen plan without them.
  const plan = conquestPlanFor(mapId);
  const zones = flagZonesFrom(flagZones, plan);
  const currentEngine = engineFrom(audioContext);
  let voices = null;
  let voicesCtx = null;
  let output = null;
  // Kept current by events and snapshot syncs.
  const owners = initialFlagOwners(flagZones, plan);
  let endKey = null;
  let disposed = false;
  let loading = null;
  const played = [];
  /** Local player position from the last syncMatch; selfKnown stays false until a self row was passed (no zone gate). */
  let selfPos = null;
  let selfKnown = false;
  const lastAt = new Map();
  const repeatBlocked = (key, windowMs) => {
    const at = now();
    const last = lastAt.get(key);
    if (Number.isFinite(last) && at - last < windowMs) return true;
    lastAt.set(key, at);
    return false;
  };

  const ensureVoices = engine => {
    if (voices && voicesCtx === engine.ctx) return voices;
    voices = null;
    try { output?.disconnect(); } catch { /* old context */ }
    output = null;
    if (!engine.noiseBuffer) return null;
    try {
      voices = createVoices(engine);
      voicesCtx = engine.ctx;
      output = engine.ctx.createGain();
      output.gain.value = STINGER_GAIN;
      output.connect(channelBus(engine, 'voice') || engine.ctx.destination);
    } catch { voices = null; output = null; }
    return voices;
  };

  // Decode the objective WAVs once, as soon as a context exists, and hand them to the announcer voice.
  const load = () => {
    if (loading) return loading;
    const engine = currentEngine();
    if (!engine?.ctx || typeof fetchImpl !== 'function' || typeof announcer?.registerBuffer !== 'function') return Promise.resolve(0);
    loading = (async () => {
      let loaded = 0;
      const urls = [...Object.keys(OBJECTIVE_CUES).map(cue => [cue, objectiveCueUrl(cue)]), ...BREAKTHROUGH_CUES.map(cue => [cue, titanfallCueUrl(cue)])];
      await Promise.all(urls.map(async ([cue, url]) => {
        try {
          const response = await fetchImpl(url);
          if (!response.ok) return;
          const buffer = await engine.ctx.decodeAudioData(await response.arrayBuffer());
          if (!disposed && announcer.registerBuffer(cue, buffer)) loaded++;
        } catch { /* a missing call just stays silent */ }
      }));
      return loaded;
    })();
    return loading;
  };

  const bufferOf = group => (group && typeof bank?.getBuffer === 'function' ? bank.getBuffer(`${group}.1`) : null);
  const recent = id => {
    played.push(id);
    if (played.length > 128) played.shift();
  };
  // Radio and stingers share a finite envelope. Disposing the cues
  // also stops any tails left in the previous context.
  const active = new Set();
  const sample = (ctx, buffer, [gain, rate, cutoff, seconds]) => {
    const source = ctx.createBufferSource();
    const level = ctx.createGain();
    const tone = voices.biquad('lowpass', cutoff, 0.1);
    const at = ctx.currentTime + 0.01;
    const duration = Math.min(seconds, buffer.duration / rate);
    source.buffer = buffer;
    source.playbackRate.value = rate;
    level.gain.setValueAtTime(0, at);
    level.gain.linearRampToValueAtTime(gain / STINGER_GAIN, at + Math.min(0.007, duration * 0.1));
    level.gain.setValueAtTime(gain / STINGER_GAIN, at + duration * 0.67);
    level.gain.linearRampToValueAtTime(0, at + duration);
    source.connect(tone).connect(level).connect(output);
    source.onended = () => {
      source.onended = null;
      active.delete(source);
      source.disconnect(); tone.disconnect(); level.disconnect();
    };
    try {
      source.start(at);
      source.stop(at + duration);
      active.add(source);
    } catch (error) { source.onended(); throw error; }
  };
  const stinger = id => {
    if (!id || disposed || hidden()) return false;
    const engine = currentEngine();
    if (engine?.ctx?.state !== 'running' || !ensureVoices(engine)) return false;
    // Taking the final flag of a sector can publish both capture events in
    // one tick. Keep both announcements eligible, but play the chord once.
    if (repeatBlocked(`stinger:${id}`, 110)) return false;
    recent(id);
    const buffer = bufferOf(OBJECTIVE_SAMPLE_CUES[id]);
    if (buffer) {
      try {
        sample(engine.ctx, buffer, SAMPLE_MIX[id]);
        if (id === 'ribbon') playStinger(voices, output, id, engine.ctx.currentTime + 0.08);
        return true;
      } catch { /* fall through to the procedural score */ }
    }
    return playStinger(voices, output, id, engine.ctx.currentTime + 0.01);
  };

  // Capture progress tick loop while the local player stands in a moving zone.
  let progress = null;
  const stopProgress = () => {
    if (!progress) return;
    const { source, level, filter, ctx } = progress;
    progress = null;
    try {
      const at = ctx.currentTime;
      level.gain.cancelScheduledValues(at);
      level.gain.setValueAtTime(level.gain.value, at);
      level.gain.linearRampToValueAtTime(0, at + CAPTURE_LOOP.fade);
      source.stop(at + CAPTURE_LOOP.fade + 0.05);
      source.onended = () => { source.disconnect(); level.disconnect(); filter.disconnect(); };
    } catch { /* context closed */ }
  };
  const updateProgress = flags => {
    const buffer = bufferOf(CAPTURE_LOOP.group);
    const engine = currentEngine();
    const zone = selfPos && Array.isArray(flags)
      ? flags.find(t => Array.isArray(t) && CAPTURE_LOOP.states.includes(t[3]) && insideFlagZone(String(t[0]), selfPos, zones)) : null;
    if (!zone || !buffer || disposed || hidden() || engine?.ctx?.state !== 'running' || !ensureVoices(engine)) { stopProgress(); return; }
    const ctx = engine.ctx;
    const control = Math.min(1, Math.abs(Number(zone[1]) || 0) / 100);
    // Neutralization advances towards zero. A faster tick must still mean
    // the current stage is almost finished, whichever side owns the flag.
    const rate = 0.8 + 0.32 * (zone[3] === 'neutralizing' ? 1 - control : control);
    if (!progress || progress.ctx !== ctx) {
      stopProgress();
      const source = ctx.createBufferSource();
      const level = ctx.createGain();
      const filter = voices.biquad('lowpass', 2050, 0.1);
      source.buffer = buffer;
      source.loop = true;
      level.gain.value = 0;
      source.connect(filter).connect(level).connect(output);
      source.start(ctx.currentTime);
      level.gain.setTargetAtTime(CAPTURE_LOOP.level / STINGER_GAIN, ctx.currentTime, 0.05);
      progress = { source, level, filter, ctx };
    }
    progress.source.playbackRate.setTargetAtTime(rate, ctx.currentTime, 0.1);
  };
  const speak = cue => (cue && !disposed && typeof announcer?.play === 'function' ? announcer.play(cue) : false);
  // Radio squelch for squad orders and comm rose traffic (no voice lines yet: reuses cq.amb.squelch).
  const radio = () => {
    if (disposed || hidden() || repeatBlocked('radio', RADIO_REPEAT_MS)) return false;
    const engine = currentEngine();
    const buffer = typeof bank?.getBuffer === 'function' ? bank.getBuffer(`${RADIO_SAMPLE}.${1 + (radioCount++ % 2)}`) ?? bank.getBuffer(`${RADIO_SAMPLE}.1`) : null;
    if (!buffer || engine?.ctx?.state !== 'running' || !ensureVoices(engine)) return false;
    try {
      sample(engine.ctx, buffer, [RADIO_GAIN, 1, 4500, 0.61]);
      recent('radio');
      return true;
    } catch { return false; }
  };
  let radioCount = 0;

  return {
    /** Starts (once) and returns the WAV decode; resolves to the number of calls registered. */
    get ready() { return load(); },
    /** Stingers and announcer calls already started (for tests and diagnostics). */
    get played() { return played.slice(); },
    /**
     * Track flag owners from the authoritative snapshot (match.conquest.flags
     * tuples), the local player's position (optional self row) and match end.
     */
    syncMatch(match, selfTeam, self = undefined) {
      if (self !== undefined) {
        selfKnown = true;
        selfPos = self && (!self.state || self.state === 'alive') && !decodeConquestPlayer(self)?.down
          && Number.isFinite(self.x) && Number.isFinite(self.z)
          ? { x: self.x, y: Number.isFinite(self.y) ? self.y : null, z: self.z } : null;
      }
      if (match?.mode === 'conquest') load();
      const flags = match?.conquest?.flags;
      if (Array.isArray(flags)) for (const tuple of flags) if (Array.isArray(tuple)) owners.set(String(tuple[0]), tuple[2] ?? null);
      if (match?.phase === 'post') stopProgress();
      else if (selfKnown) updateProgress(flags);
      if (match?.mode === 'conquest' && match.phase === 'post' && selfTeam) {
        if (endKey === null) this.handleEvent({ kind: 'match_end', winner: match.winner ?? null }, selfTeam);
      } else if (endKey !== null && match?.phase && match.phase !== 'post') {
        endKey = null;
        lastAt.clear();
      }
    },
    handleEvent(ev, selfTeam, selfId = null) {
      if (!ev || disposed) return null;
      // The server publishes match_end and the post snapshot may arrive
      // before or after it. Use the latter only as a missed-event fallback.
      if (ev.kind === 'match_end' && selfTeam) {
        const key = ev.winner ?? 'draw';
        if (key === endKey) return { stinger: null, cue: null };
        endKey = key;
        stopProgress();
      }
      load();
      const ownerBefore = typeof ev.flag === 'string' ? owners.get(ev.flag) ?? null : null;
      let id = stingerForEvent(ev, selfTeam, selfId);
      let cue = ev.kind === 'match_end' ? matchEndCue(ev.winner, selfTeam)
        : ev.kind === 'sector_captured' || ev.kind === 'sector_overtime' ? breakthroughAnnouncerCue(ev, selfTeam)
          : ev.kind === 'map_event' ? mapEventAudio(ev, selfTeam).cue
            : objectiveAnnouncerCue(ev, selfTeam, ownerBefore);
      if (id === 'capture_start' && ((selfKnown && !insideFlagZone(ev.flag, selfPos, zones))
        || repeatBlocked(`start:${ev.flag}`, CAPTURE_START_REPEAT_MS))) id = null;
      if (cue && cue.startsWith('under_attack_') && repeatBlocked(cue, UNDER_ATTACK_REPEAT_MS)) cue = null;
      if (ev.kind === 'flag_captured') owners.set(ev.flag, ev.team ?? null);
      if (ev.kind === 'flag_neutralized') owners.set(ev.flag, null);
      if (id) stinger(id);
      if (cue) speak(cue);
      return { stinger: id, cue };
    },
    /** One radio squelch (a squad order, a comm rose call or an answer to one), rate limited. */
    radio() { return radio(); },
    /** True while the capture progress loop runs (tests and diagnostics). */
    get capturing() { return !!progress; },
    dispose() {
      disposed = true;
      stopProgress();
      for (const source of active) {
        try { source.stop(); } catch { /* closed */ }
        source.onended?.();
      }
      try { output?.disconnect(); } catch { /* already gone */ }
      output = null; voices = null;
    },
  };
}
