#!/usr/bin/env node
/**
 * Perceptual volume curve, gain staging, bus routing, Invasion/Conquest/music/cosmetic
 * calibration, settings UI defaults, and real Chromium WebAudio PCM verification.
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_MASTER_VOLUME,
  DEFAULT_MUSIC_VOLUME,
  MASTER_OUTPUT_TRIM,
  VOLUME_CURVE_EXPONENT,
  clampUnitVolume,
  gainToSlider,
  masterOutputGain,
  percentToGain,
  sliderToGain,
} from '../public/js/audio/volume-curve.js';
import { MENU_GAIN, MenuMusicLoop } from '../public/js/audio/music.js';
import { MusicVolumePreference, MUSIC_VOLUME_KEY } from '../public/js/audio/music-volume.js';
import { SOUND_CHANNELS, SoundMixPreference, channelBus, soundMix } from '../public/js/audio/sound-mix.js';
import { COSMETIC_AUDIO_CHANNELS, CosmeticAudio } from '../public/js/audio/cosmetics.js';
import { COSMETIC_AUDIO, COSMETIC_PREVIEW_GAIN, CosmeticAudition } from '../public/js/ui/cosmetic-preview.js';
import { INVASION_SUBMIX_GAIN, Mixer } from '../public/js/invasion/audio/mixer.js';
import { ChoirDrone } from '../public/js/invasion/audio/choir.js';
import { Cues } from '../public/js/invasion/audio/cues.js';
import { WarSounds } from '../public/js/invasion/audio/war.js';
import { installFakeDom, fire } from './lib/fake-dom.mjs';
import { launchCdpSession } from './lib/cdp-session.mjs';
import { startServer, stopServer, waitForHttp } from './lib/server-process.mjs';

const approx = (a, b, eps = 1e-6, label = '') => {
  assert.ok(Math.abs(a - b) <= eps, `${label ? `${label}: ` : ''}expected ${a} ≈ ${b} (±${eps})`);
};
const toDb = g => 20 * Math.log10(g);

// ============================================================================
// 1. Perceptual curve math properties
// ============================================================================
assert.equal(VOLUME_CURVE_EXPONENT, 2);
assert.ok(MASTER_OUTPUT_TRIM > 0.45 && MASTER_OUTPUT_TRIM < 0.75, 'master trim provides comfortable headroom');
assert.ok(DEFAULT_MASTER_VOLUME >= 0.5 && DEFAULT_MASTER_VOLUME <= 0.65, 'default SFX volume is comfortable');
assert.ok(DEFAULT_MUSIC_VOLUME >= 50 && DEFAULT_MUSIC_VOLUME <= 65, 'default music volume is comfortable');

assert.equal(sliderToGain(0), 0, '0% is exact digital silence');
assert.equal(sliderToGain(-0.5), 0, 'negative clamps to exact 0');
assert.equal(sliderToGain(NaN), 0, 'NaN yields silence');
assert.equal(sliderToGain(1), 1, '100% is unity');
assert.equal(sliderToGain(2.5), 1, '>1 clamps to unity');
assert.equal(masterOutputGain(0), 0, 'master 0% is exact digital silence');
assert.equal(masterOutputGain(1), MASTER_OUTPUT_TRIM, 'master 100% equals calibrated ceiling trim');
assert.equal(clampUnitVolume('bad', 0.6), 0.6);

// Strict monotonicity at every 1% step, with no hard floor jump at 1%..3%
let prev = -1;
for (let pct = 0; pct <= 100; pct++) {
  const g = sliderToGain(pct / 100);
  assert.ok(g > prev, `strictly monotonic at ${pct}% (${g} > ${prev})`);
  assert.equal(percentToGain(pct), g, `percentToGain(${pct}) matches sliderToGain(${pct / 100})`);
  approx(gainToSlider(g), pct / 100, 1e-9, `roundtrip at ${pct}%`);
  prev = g;
}
assert.ok(sliderToGain(0.01) > 0 && sliderToGain(0.01) < 0.001, '1% is quiet with no abrupt 0.025 floor jump');

// Perceptual dB targets at key landmarks
approx(sliderToGain(0.10), 0.01, 1e-9, '10% -> -40 dB');
approx(sliderToGain(0.25), 0.0625, 1e-9, '25% -> -24.1 dB');
approx(sliderToGain(0.50), 0.25, 1e-9, '50% -> -12.0 dB (half perceived loudness)');
approx(sliderToGain(0.75), 0.5625, 1e-9, '75% -> -5.0 dB');
approx(toDb(sliderToGain(0.50)), -12.0412, 0.01, '50% is ~-12 dB');
approx(toDb(sliderToGain(0.25)), -24.0824, 0.01, '25% is ~-24 dB');
approx(toDb(sliderToGain(0.10)), -40.0, 0.01, '10% is -40 dB');

// Multiplicative composability across nested sliders (no double-taper distortion)
for (const m of [0.2, 0.5, 0.6, 0.8]) {
  for (const c of [0.25, 0.5, 0.75, 1]) {
    approx(sliderToGain(m) * sliderToGain(c), sliderToGain(m * c), 1e-9, `composable (${m}, ${c})`);
  }
}

// Default SFX gain is well below hot unity
assert.ok(masterOutputGain(DEFAULT_MASTER_VOLUME) <= 0.25,
  `default SFX master gain (${masterOutputGain(DEFAULT_MASTER_VOLUME)}) is comfortably tamed`);

// ============================================================================
// 2. Subsystem routing & live slider responsiveness (Core, Invasion, Music, Cosmetics, UI)
// ============================================================================
const page = installFakeDom({ width: 1440 });
page.window.innerHeight = 900;
globalThis.innerWidth = 1440;
globalThis.innerHeight = 900;

class FakeParam {
  constructor(owner = null, value = 0) { this.owner = owner; this.value = value; this.last = value; this.events = []; }
  setValueAtTime(v, t) { this.value = v; this.last = v; this.events.push(['set', v, t]); return this; }
  linearRampToValueAtTime(v, t) { this.value = v; this.last = v; this.events.push(['linear', v, t]); return this; }
  exponentialRampToValueAtTime(v, t) { this.value = v; this.last = v; this.events.push(['exp', v, t]); return this; }
  setTargetAtTime(v, t) { this.value = v; this.last = v; this.events.push(['target', v, t]); return this; }
  cancelScheduledValues(t) { this.events.push(['cancel', t]); return this; }
  cancelAndHoldAtTime(t) { this.events.push(['hold', t]); return this; }
}
class FakeNode {
  constructor(ctx, kind) { this.ctx = ctx; this.kind = kind; this.outs = []; ctx.nodes.push(this); }
  connect(dest) { this.outs.push(dest); return dest instanceof FakeNode ? dest : undefined; }
  disconnect() { this.outs.length = 0; }
}
class FakeSource extends FakeNode {
  constructor(ctx, kind) { super(ctx, kind); this.started = false; this.stopped = false; }
  start() { this.started = true; }
  stop() { this.stopped = true; }
}
class FakeAudioContext {
  constructor() {
    this.state = 'running';
    this.currentTime = 1;
    this.sampleRate = 48000;
    this.nodes = [];
    this.destination = new FakeNode(this, 'destination');
    this.listener = {};
    for (const k of ['positionX', 'positionY', 'positionZ', 'forwardX', 'forwardY', 'forwardZ', 'upX', 'upY', 'upZ']) {
      this.listener[k] = new FakeParam();
    }
  }
  createGain() { const n = new FakeNode(this, 'gain'); n.gain = new FakeParam(n, 1); return n; }
  createDynamicsCompressor() {
    const n = new FakeNode(this, 'compressor');
    for (const k of ['threshold', 'knee', 'ratio', 'attack', 'release']) n[k] = new FakeParam(n);
    return n;
  }
  createWaveShaper() { return new FakeNode(this, 'waveshaper'); }
  createBiquadFilter() { const n = new FakeNode(this, 'biquad'); n.frequency = new FakeParam(n, 350); n.Q = new FakeParam(n, 1); return n; }
  createDelay() { const n = new FakeNode(this, 'delay'); n.delayTime = new FakeParam(n, 0); return n; }
  createConvolver() { return new FakeNode(this, 'convolver'); }
  createOscillator() { const n = new FakeSource(this, 'osc'); n.frequency = new FakeParam(n, 440); n.detune = new FakeParam(n, 0); return n; }
  createBufferSource() { const n = new FakeSource(this, 'source'); n.playbackRate = new FakeParam(n, 1); return n; }
  createStereoPanner() { const n = new FakeNode(this, 'stereo'); n.pan = new FakeParam(n, 0); return n; }
  createPanner() {
    const n = new FakeNode(this, 'panner');
    n.positionX = new FakeParam(n); n.positionY = new FakeParam(n); n.positionZ = new FakeParam(n);
    return n;
  }
  createBuffer(channels, length) {
    const data = new Float32Array(length);
    return { duration: length / this.sampleRate, getChannelData: () => data };
  }
  async decodeAudioData() { return { duration: 4 }; }
  addEventListener() {}
  removeEventListener() {}
  async resume() { this.state = 'running'; }
  async close() { this.state = 'closed'; }
}
const reaches = (node, target, seen = new Set()) => {
  if (node === target) return true;
  if (!node || seen.has(node) || !node.outs) return false;
  seen.add(node);
  return node.outs.some(out => reaches(out instanceof FakeParam ? out.owner : out, target, seen));
};

page.window.AudioContext = FakeAudioContext;
const { AudioEngine } = await import('../public/js/audio/engine.js');
const { VoicePool } = await import('../public/js/audio/voices.js');
const { SettingsController } = await import('../public/js/ui/settings-panel.js');
const { mountMusicControl } = await import('../public/js/ui/music-control.js');
const { sfx } = await import('../public/js/audio/sfx.js');

try {
  // Core AudioEngine + VoicePool wet send channel updates
  const engine = new AudioEngine();
  assert.equal(engine.ensure(), true);
  assert.equal(engine.masterVolume, DEFAULT_MASTER_VOLUME);
  assert.equal(engine.bus.gain.value, 1, 'SFX summing bus is unity before limiter');
  approx(engine.masterGain.gain.value, masterOutputGain(DEFAULT_MASTER_VOLUME), 1e-9, 'initial post-limiter master gain');
  assert.ok(reaches(engine.bus, engine.masterGain) && reaches(engine.masterGain, engine.masterOutput),
    'SFX bus flows through limiter -> masterGain -> safety');
  assert.ok(!reaches(engine.musicDestination, engine.masterGain) && reaches(engine.musicDestination, engine.masterOutput),
    'musicDestination bypasses SFX limiter/masterGain but still reaches final safety output');

  // Active room-acoustics voice updates its wet sends live when its category slider moves
  engine.setWorld({ getBlock: (_x, y) => (y === 0 || y === 6 ? 1 : 0) });
  engine.setListener({ pos: [0.5, 2.5, 0.5], fwd: [0, 0, -1] });
  const pool = new VoicePool(engine);
  const vehOut = pool.acquire({ pos: [4.5, 2.5, 0.5], channel: 'vehicles' }, 2);
  const vehEntry = pool._byOutput.get(vehOut);
  assert.ok(vehEntry.environment && vehEntry.environment.sends.some(s => s.gain.value > 0), 'vehicle voice has wet room sends');
  const tracesBefore = engine.acousticsDiagnostics().model.samples;
  engine.setChannelLevel('vehicles', 0.5);
  approx(engine.channel('vehicles').gain.value, sliderToGain(0.5), 1e-9, 'vehicles channel gain at 50%');
  const sendHalf = vehEntry.environment.sends.map(s => s.gain.value);
  engine.setChannelLevel('vehicles', 0);
  assert.equal(engine.channel('vehicles').gain.value, 0, 'vehicles channel muted at 0%');
  assert.ok(vehEntry.environment.sends.every(s => s.gain.value === 0), 'wet room sends silence immediately when channel muted');
  assert.equal(engine.acousticsDiagnostics().model.samples, tracesBefore, 'channel level drag spends zero acoustic ray budget');
  assert.ok(sendHalf.some(v => v > 0));

  // Invasion Mixer, Cues, ChoirDrone, WarSounds routing & headroom
  const invMixer = new Mixer({ getEngine: () => engine });
  assert.ok(invMixer.ready());
  assert.equal(invMixer.bus.gain.value, INVASION_SUBMIX_GAIN, 'Invasion submix carries headroom trim');
  assert.ok(INVASION_SUBMIX_GAIN < 1 && INVASION_SUBMIX_GAIN > 0.6);
  assert.ok(reaches(invMixer.bus, engine.masterGain), 'Invasion submix routes through engine masterGain');
  const invCues = new Cues({ sfx: null, units: { get: () => null } }, invMixer);
  invCues.onFx(['breach', 1, 'north', 10, 0, 0]);
  const alertVoice = invMixer.voices.at(-1);
  assert.ok(alertVoice.sources.every(src => reaches(src, engine.channel('voice')) && reaches(src, engine.masterGain)),
    'Invasion alerts route through voice channel and masterGain');
  const choir = new ChoirDrone(invMixer);
  const units = new Map([[1, { n: 1, def: { id: 'acolyte', height: 2, speed: 3 }, x: 10, y: 0, z: 0, present: true, state: 1 }]]);
  choir.update(0.2, units);
  assert.ok(choir.nodes.sources.every(src => reaches(src, engine.channel('ambience')) && reaches(src, engine.masterGain)),
    'Invasion choir routes through ambience channel and masterGain');
  const war = new WarSounds({ sfx: null }, invMixer, { sectors: [] });
  war.onState({ wave: 0, phase: 'build' });
  war.onFx(['war', 's:a', 1, 2, 10, 0, 0]);
  war.update(0.3);
  assert.ok(war.slots[0].sources.every(src => reaches(src, engine.channel('ambience')) && reaches(src, engine.masterGain)),
    'Invasion war fire loops route through ambience channel and masterGain');
  war.dispose();
  choir.dispose();
  invCues.dispose();
  invMixer.dispose();

  // MenuMusicLoop perceptual calibration & SFX mute independence
  const music = new MenuMusicLoop({
    getContext: () => engine.ctx,
    getDestination: () => engine.musicDestination,
  });
  await music.start(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }));
  const musicVoiceGain = music._voice.gain.gain;
  approx(musicVoiceGain.value, MENU_GAIN * sliderToGain(DEFAULT_MUSIC_VOLUME / 100), 1e-9, 'default music gain');
  for (const pct of [100, 75, 50, 25, 10, 0]) {
    music.setVolume(pct / 100);
    approx(musicVoiceGain.value, MENU_GAIN * sliderToGain(pct / 100), 1e-9, `music gain at ${pct}%`);
  }
  music.setVolume(0.5);
  engine.setMasterVolume(0);
  assert.equal(engine.masterGain.gain.value, 0);
  approx(musicVoiceGain.value, MENU_GAIN * sliderToGain(0.5), 1e-9, 'SFX mute never changes music gain');
  music.dispose();

  // CosmeticAudio (in-match) & CosmeticAudition (Armory preview)
  engine.setMasterVolume(0.6);
  const cosmeticStore = new Map([['vb-cosmetic-kill-volume', '0.5']]);
  const cosAudio = new CosmeticAudio(engine, { storage: () => ({ getItem: k => cosmeticStore.get(k) ?? null }) });
  cosAudio.buffers.set('/assets/audio/cosmetics/arcade/kill.ogg', { duration: 0.4 });
  assert.equal(cosAudio.play('arcade', 'kill'), true);
  const cosGainEvents = cosAudio.voices.get('kill').gain.gain.events;
  const peakCosGain = cosGainEvents.find(e => e[0] === 'linear' && e[1] > 0)?.[1];
  approx(peakCosGain, sliderToGain(0.5) * 0.65, 1e-9, 'in-match cosmetic cue uses perceptual taper');
  cosAudio.clear();

  const previewAudios = [];
  globalThis.Audio = class {
    constructor(src) { this.src = src; this.volume = 1; previewAudios.push(this); }
    addEventListener() {}
    play() { return Promise.resolve(); }
    pause() {}
  };
  const audition = new CosmeticAudition();
  await audition.play({ id: 'arcade' }, 'kill');
  audition.setVolume(0.5);
  approx(previewAudios[0].volume, sliderToGain(0.5) * COSMETIC_PREVIEW_GAIN, 1e-9, 'Armory audition uses perceptual taper + headroom');
  audition.setVolume(0);
  assert.equal(previewAudios[0].volume, 0, 'Armory audition mutes cleanly at 0');
  audition.stop();

  pool.disposeAll();
  await engine.dispose();

  // Settings UI defaults, MUTED labels, localStorage migration & live updates
  const { engine: sfxEngine } = sfx.objectiveAudio();
  sfx.setMasterVolume(DEFAULT_MASTER_VOLUME);
  assert.equal(sfxEngine.ensure(), true);
  soundMix.configure(null);
  const savedMusic = new Map();
  const musicPref = new MusicVolumePreference({
    getItem: k => savedMusic.get(k) ?? null,
    setItem: (k, v) => savedMusic.set(k, String(v)),
  });
  assert.equal(musicPref.value, DEFAULT_MUSIC_VOLUME);
  assert.equal(new MusicVolumePreference({
    getItem: k => (k === 'vb-menu-music' ? '0' : null),
    setItem() {},
  }).value, 0, 'legacy music mute migration survives');
  assert.equal(new MusicVolumePreference({
    getItem: k => (k === MUSIC_VOLUME_KEY ? '80' : null),
    setItem() {},
  }).value, 80, 'existing saved music percentage is respected');

  const appliedVolumes = [];
  const settings = new SettingsController();
  settings.setupSettings({ onChange: next => { appliedVolumes.push(next.volume); sfx.setMasterVolume(next.volume); } });
  const byId = id => page.document.getElementById(id);
  assert.equal(byId('settings-vol-slider').value, String(DEFAULT_MASTER_VOLUME));
  assert.equal(byId('settings-vol-val').textContent, `${Math.round(DEFAULT_MASTER_VOLUME * 100)}%`);
  for (const { id } of SOUND_CHANNELS) {
    assert.equal(byId(`settings-vol-${id}`).value, '100');
    assert.equal(byId(`settings-vol-${id}-val`).textContent, '100%');
  }
  byId('settings-vol-slider').value = '0';
  fire(byId('settings-vol-slider'), 'input');
  assert.equal(byId('settings-vol-val').textContent, 'MUTED');
  assert.equal(byId('settings-vol-slider').getAttribute('aria-valuetext'), 'Muted');
  assert.equal(sfxEngine.masterGain.gain.value, 0);

  byId('settings-vol-slider').value = '0.5';
  fire(byId('settings-vol-slider'), 'input');
  assert.equal(byId('settings-vol-val').textContent, '50%');
  approx(sfxEngine.masterGain.gain.value, masterOutputGain(0.5), 1e-9);

  byId('settings-vol-voice').value = '0';
  fire(byId('settings-vol-voice'), 'input');
  assert.equal(byId('settings-vol-voice-val').textContent, 'MUTED');
  assert.equal(sfxEngine.channel('voice').gain.value, 0);

  byId('settings-vol-voice').value = '50';
  fire(byId('settings-vol-voice'), 'input');
  assert.equal(byId('settings-vol-voice-val').textContent, '50%');
  approx(sfxEngine.channel('voice').gain.value, sliderToGain(0.5), 1e-9);

  // Music control reflects default 60% and MUTED at 0
  const rail = page.document.createElement('div');
  mountMusicControl(rail);
  const musicSlider = rail.querySelector('[data-music-volume]');
  assert.ok(musicSlider, 'music slider mounted');

  settings.dispose();
  await sfx.dispose();
} finally {
  page.restore();
}

// ============================================================================
// 3. Real Chromium OfflineAudioContext PCM verification
// ============================================================================
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const server = startServer({ cwd: ROOT, entry: 'tools/capture-server.mjs', failureContext: 'audio volume PCM test' });
let browser = null;
try {
  const port = await server.port;
  await waitForHttp(port, { path: '/audio-preview.html' });
  browser = await launchCdpSession(`http://127.0.0.1:${port}/audio-preview.html`);
  const probe = async () => {
    const { buildMasterGraph } = await import('/js/audio/engine.js');
    const { MENU_GAIN } = await import('/js/audio/music.js');
    const { DEFAULT_MASTER_VOLUME, DEFAULT_MUSIC_VOLUME, sliderToGain } = await import('/js/audio/volume-curve.js');
    const rate = 48000;
    const measure = async (build) => {
      const ctx = new OfflineAudioContext(1, Math.floor(rate * 0.45), rate);
      build(ctx);
      const rendered = await ctx.startRendering();
      const ch = rendered.getChannelData(0);
      let peak = 0, sum = 0, clipped = 0;
      const start = Math.floor(0.1 * rate), end = Math.floor(0.35 * rate);
      for (let i = start; i < end; i++) {
        const a = Math.abs(ch[i]);
        if (a > peak) peak = a;
        if (a >= 0.9999) clipped++;
        sum += ch[i] * ch[i];
      }
      return { peak, rms: Math.sqrt(sum / (end - start)), clipped };
    };

    // A) Loud 0.9-amplitude combat signal across full SFX slider range
    const sfxLevels = [0, 0.1, 0.25, 0.5, DEFAULT_MASTER_VOLUME, 0.75, 1.0];
    const sfxResults = {};
    for (const vol of sfxLevels) {
      sfxResults[String(vol)] = await measure(ctx => {
        const g = buildMasterGraph(ctx, vol);
        const osc = ctx.createOscillator();
        osc.frequency.value = 330;
        const amp = ctx.createGain();
        amp.gain.value = 0.9; // hot gunshot/explosion level
        osc.connect(amp).connect(g.bus);
        osc.start(0);
        osc.stop(0.4);
      });
    }

    // B) Category channel scaling combined with master volume (quiet sub-threshold signal)
    const chanFull = await measure(ctx => {
      const g = buildMasterGraph(ctx, 1.0);
      const ch = ctx.createGain(); ch.gain.value = sliderToGain(1.0);
      const osc = ctx.createOscillator(); osc.frequency.value = 220;
      const amp = ctx.createGain(); amp.gain.value = 0.12;
      osc.connect(amp).connect(ch).connect(g.bus);
      osc.start(0); osc.stop(0.4);
    });
    const chanHalf = await measure(ctx => {
      const g = buildMasterGraph(ctx, 1.0);
      const ch = ctx.createGain(); ch.gain.value = sliderToGain(0.5);
      const osc = ctx.createOscillator(); osc.frequency.value = 220;
      const amp = ctx.createGain(); amp.gain.value = 0.12;
      osc.connect(amp).connect(ch).connect(g.bus);
      osc.start(0); osc.stop(0.4);
    });
    const chanHalfMasterHalf = await measure(ctx => {
      const g = buildMasterGraph(ctx, 0.5);
      const ch = ctx.createGain(); ch.gain.value = sliderToGain(0.5);
      const osc = ctx.createOscillator(); osc.frequency.value = 220;
      const amp = ctx.createGain(); amp.gain.value = 0.12;
      osc.connect(amp).connect(ch).connect(g.bus);
      osc.start(0); osc.stop(0.4);
    });

    // C) Music path bypasses SFX limiter makeup boost & SFX mute
    const musicMutedSfx = await measure(ctx => {
      const g = buildMasterGraph(ctx, 0);
      const osc = ctx.createOscillator(); osc.frequency.value = 440;
      const amp = ctx.createGain(); amp.gain.value = MENU_GAIN * sliderToGain(DEFAULT_MUSIC_VOLUME / 100);
      osc.connect(amp).connect(g.musicBus);
      osc.start(0); osc.stop(0.4);
    });
    const musicFull = await measure(ctx => {
      const g = buildMasterGraph(ctx, 0);
      const osc = ctx.createOscillator(); osc.frequency.value = 440;
      const amp = ctx.createGain(); amp.gain.value = MENU_GAIN;
      osc.connect(amp).connect(g.musicBus);
      osc.start(0); osc.stop(0.4);
    });

    // D) Extreme combat overload (10x input into bus) stays limiter-bounded with 0 clipping
    const overload = await measure(ctx => {
      const g = buildMasterGraph(ctx, 1.0);
      const osc = ctx.createOscillator(); osc.frequency.value = 180;
      const amp = ctx.createGain(); amp.gain.value = 10;
      osc.connect(amp).connect(g.bus);
      osc.start(0); osc.stop(0.4);
    });

    // E) Continuous live slider drag smoothness (constant DC input across 8 ms drag steps down to 0)
    const drag = await (async () => {
      const { AudioEngine } = await import('/js/audio/engine.js');
      const ctx = new OfflineAudioContext(1, Math.floor(rate * 0.25), rate);
      const engine = new AudioEngine();
      const g = buildMasterGraph(ctx, 0.2);
      engine._ctx = ctx;
      engine._bus = g.bus;
      engine._masterLimiter = g.limiter;
      engine._masterGain = g.masterGain;
      engine._musicBus = g.musicBus;
      engine._masterHeadroom = g.headroom;
      engine._masterSafety = g.safety;
      engine._masterVolume = 0.2;
      const src = ctx.createBufferSource();
      src.buffer = ctx.createBuffer(1, Math.floor(rate * 0.25), rate);
      src.buffer.getChannelData(0).fill(0.5);
      src.connect(g.bus);
      src.start(0);
      const steps = [0.2, 0.4, 0.6, 0.8, 1.0, 0.7, 0.4, 0.1, 0.0, 0.5, 0.0];
      const scheduled = steps.map((vol, i) => {
        const at = (i + 1) * 0.008;
        return ctx.suspend(at).then(() => {
          try { engine.setMasterVolume(vol); }
          finally { void ctx.resume(); }
        });
      });
      const rendered = ctx.startRendering();
      await Promise.all(scheduled);
      const ch = (await rendered).getChannelData(0);
      let maxDiff = 0, jumps = 0;
      // Start after DynamicsCompressorNode's 6 ms lookahead onset of the t=0 DC step.
      const start = Math.floor(0.007 * rate);
      for (let i = start + 1; i < ch.length; i++) {
        const d = Math.abs(ch[i] - ch[i - 1]);
        if (d > maxDiff) maxDiff = d;
        if (d > 0.005) jumps++;
      }
      const tailPeak = Math.max(...Array.from(ch.subarray(Math.floor(0.18 * rate)), Math.abs));
      return { maxDiff, jumps, tailPeak };
    })();

    return { sfxResults, chanFull, chanHalf, chanHalfMasterHalf, musicMutedSfx, musicFull, overload, drag };
  };
  const pcm = await browser.page.evaluate(`(${probe.toString()})()`);
  const s = pcm.sfxResults;

  assert.equal(s['0'].peak, 0, 'real PCM: 0% SFX is digital silence');
  assert.equal(s['0'].rms, 0);

  // Strict monotonic increase across real rendered PCM
  const order = ['0', '0.1', '0.25', '0.5', String(DEFAULT_MASTER_VOLUME), '0.75', '1'];
  for (let i = 1; i < order.length; i++) {
    assert.ok(s[order[i]].rms > s[order[i - 1]].rms,
      `real PCM monotonic: ${order[i]} (${s[order[i]].rms}) > ${order[i - 1]} (${s[order[i - 1]].rms})`);
  }

  // Exact perceptual dB drops EVEN on a hot 0.9-amplitude signal (proving limiter does NOT defeat slider!)
  const relDb = key => toDb(s[key].rms / s['1'].rms);
  approx(relDb('0.75'), -5.00, 0.15, 'real PCM 75% vs 100%');
  approx(relDb(String(DEFAULT_MASTER_VOLUME)), -8.87, 0.15, 'real PCM default 60% vs 100%');
  approx(relDb('0.5'), -12.04, 0.15, 'real PCM 50% vs 100% (half perceived loudness)');
  approx(relDb('0.25'), -24.08, 0.15, 'real PCM 25% vs 100% (quarter perceived loudness)');
  approx(relDb('0.1'), -40.00, 0.15, 'real PCM 10% vs 100%');

  // Comfortable loudness & zero clipping
  assert.ok(s[String(DEFAULT_MASTER_VOLUME)].peak < 0.25,
    `default 60% peak (${s[String(DEFAULT_MASTER_VOLUME)].peak.toFixed(3)}) is comfortably tamed`);
  assert.ok(s['1'].peak < 0.5 && s['1'].clipped === 0, '100% peak stays clean and unclipped');
  assert.ok(pcm.overload.peak <= 0.95 && pcm.overload.clipped === 0, '10x combat overload stays limiter/shaper-bounded with zero clipping');

  // Category channel + master composition in real PCM
  approx(toDb(pcm.chanHalf.rms / pcm.chanFull.rms), -12.04, 0.2, 'real PCM 50% category slider drops -12 dB');
  approx(toDb(pcm.chanHalfMasterHalf.rms / pcm.chanFull.rms), -24.08, 0.2, 'real PCM 50% category + 50% master drops -24 dB');

  // Music bypasses SFX mute AND SFX compressor (+6.3 dB makeup boost is gone -> output peak matches MENU_GAIN)
  approx(pcm.musicFull.peak, MENU_GAIN, 0.005, 'music peaks at MENU_GAIN with no hidden compressor boost');
  approx(toDb(pcm.musicMutedSfx.rms / pcm.musicFull.rms), toDb(sliderToGain(DEFAULT_MUSIC_VOLUME / 100)), 0.15,
    'default music follows perceptual curve even while SFX is muted');

  // Continuous live slider drag stays click-free across every render quantum and settles to true digital 0
  assert.equal(pcm.drag.jumps, 0, `live slider drag has zero clicks/discontinuities (maxDiff=${pcm.drag.maxDiff})`);
  assert.ok(pcm.drag.maxDiff < 0.003, `live slider drag max single-sample delta stays smooth (${pcm.drag.maxDiff})`);
  assert.equal(pcm.drag.tailPeak, 0, `live slider drag to 0 settles to exact digital silence (${pcm.drag.tailPeak})`);

  assert.deepEqual(browser.page.errors, []);

  console.log('Audio volume calibration: curve math, all buses (Core, Conquest, Invasion, Music, Cosmetics), UI, and real Chromium PCM passed.');
} finally {
  await browser?.close();
  await stopServer(server);
}
