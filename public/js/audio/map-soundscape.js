// Small maps reuse one existing recording each, without loading the Conquest
// sample bank. The battlefield uses the same stream handover and shelter mix.
import { CONQUEST_STREAMS } from './conquest-bank.js';
import { createRainStream } from './field-cues.js';
import { channelBus } from './sound-mix.js';
import { assetUrl } from '../boot/asset-url.js';
import { MC_WATER, isSolidBlock } from '../../../shared/world/blocks.js';

/** Equal-power crossfade (s) between the two media elements of a streamed bed at its loop point. */
export const STREAM_CROSSFADE = 0.6;

/**
 * Media-element bed (browser only). The compressed file is fetched once into a
 * Blob, so the elements can seek and restart without Range requests or a
 * re-fetch, and only the Opus bytes (not decoded PCM) stay in memory.
 * Media elements do not loop sample-accurately (`loop = true` can leave a gap
 * or click at the seam), so two elements share the Blob and hand over with an
 * equal-power crossfade shortly before the playing one ends. The beds are
 * noise-like, so the overlap of the end and the start is inaudible.
 */
function defaultStream(ctx, url) {
  if (typeof Audio !== 'function' || typeof ctx?.createMediaElementSource !== 'function'
    || typeof fetch !== 'function' || typeof URL?.createObjectURL !== 'function') return null;
  const output = ctx.createGain();
  const fadeIn = new Float32Array(32), fadeOut = new Float32Array(32);
  for (let i = 0; i < 32; i++) {
    fadeIn[i] = Math.sin((i / 31) * Math.PI / 2);
    fadeOut[i] = Math.cos((i / 31) * Math.PI / 2);
  }
  let objectUrl = null, disposed = false, wanted = false, active = 0;
  const voices = [0, 1].map(index => {
    const element = new Audio();
    element.preload = 'auto';
    const source = ctx.createMediaElementSource(element);
    const gain = ctx.createGain();
    gain.gain.value = index === 0 ? 1 : 0;
    source.connect(gain).connect(output);
    const voice = { element, source, gain, handing: false };
    // timeupdate fires every 15-250 ms, also while the tab is hidden.
    element.addEventListener?.('timeupdate', () => { if (index === active) handover(); });
    // A missed handover (throttled timers): restart from the top rather than fall silent.
    element.addEventListener?.('ended', () => {
      if (index !== active || !wanted || disposed) return;
      element.currentTime = 0;
      element.play()?.catch?.(() => {});
    });
    return voice;
  });
  const ramp = (param, curve) => {
    const now = ctx.currentTime;
    try {
      param.cancelScheduledValues(now);
      param.setValueCurveAtTime(curve, now, STREAM_CROSSFADE);
    } catch { param.value = curve[curve.length - 1]; }
  };
  function handover() {
    const from = voices[active];
    const { duration, currentTime } = from.element;
    if (!wanted || disposed || from.handing || !(duration > STREAM_CROSSFADE * 4)) return;
    if (currentTime < duration - STREAM_CROSSFADE - 0.3) return;
    from.handing = true;
    active = 1 - active;
    const to = voices[active];
    to.handing = false;
    to.element.currentTime = 0;
    Promise.resolve(to.element.play()).then(() => {
      if (disposed || !wanted || voices[active] !== to) return;
      ramp(to.gain.gain, fadeIn);
      ramp(from.gain.gain, fadeOut);
      setTimeout(() => { if (voices[active] !== from) { from.element.pause(); from.handing = false; } }, (STREAM_CROSSFADE + 0.4) * 1000);
    }).catch(() => {
      // Autoplay refused: keep the old element and let it loop on its own.
      if (disposed || !wanted || voices[active] !== to) return;
      active = 1 - active;
      from.handing = false;
      from.element.loop = true;
    });
  }
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const ready = fetch(assetUrl(url), { signal: controller?.signal }).then(response => (response.ok ? response.blob() : null)).then(blob => {
    if (!blob || disposed) return;
    objectUrl = URL.createObjectURL(blob);
    for (const voice of voices) voice.element.src = objectUrl;
  }).catch(() => { /* stays silent */ });
  const start = () => {
    if (!objectUrl || disposed || !wanted) return undefined;
    voices.forEach((voice, index) => {
      voice.gain.gain.cancelScheduledValues?.(ctx.currentTime);
      voice.gain.gain.value = index === active ? 1 : 0;
    });
    return voices[active].element.play();
  };
  return {
    voices, source: output,
    // A rejected play() (autoplay policy) lets the soundscape retry a few seconds later.
    play: () => { wanted = true; return objectUrl ? start() : ready.then(start); },
    pause: () => {
      wanted = false;
      for (const voice of voices) { voice.element.pause(); voice.handing = false; }
    },
    dispose: () => {
      disposed = true;
      controller?.abort();
      wanted = false;
      for (const voice of voices) {
        try { voice.element.pause(); voice.element.removeAttribute('src'); voice.element.load(); } catch { /* gone */ }
        try { voice.source.disconnect(); voice.gain.disconnect(); } catch { /* gone */ }
      }
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    },
  };
}

/** Streams live on the shared master, outside the positional voice pool. */
export class AmbientBeds {
  constructor({ engine, mix, createStream = defaultStream, createRain = createRainStream }) {
    this.engine = engine;
    this.mix = mix;
    this.createStream = createStream;
    this.createRain = createRain;
    this.ctx = null;
    this.bus = null;
    this.beds = new Map();
    this.disposed = false;
  }

  _ready() {
    const engine = this.engine;
    const ctx = engine?.ctx;
    if (this.disposed || !ctx || ctx.state !== 'running' || !engine.bus) return null;
    if (this.ctx !== ctx) {
      this._teardown();
      this.ctx = ctx;
      this.bus = ctx.createGain();
      this.bus.gain.value = 0;
      this.cover = ctx.createBiquadFilter();
      this.cover.type = 'lowpass';
      this.cover.frequency.value = 14000;
      this.cover.Q.value = -2;
      this.air = ctx.createGain();
      this.bus.connect(this.cover).connect(this.air).connect(channelBus(engine, 'ambience'));
      this.nextProbe = 0;
      this.submerged = null;
      this.enclosure = 0;
      this.bus.gain.setTargetAtTime(this.mix.level, ctx.currentTime, this.mix.fadeIn / 3);
    }
    return ctx;
  }

  // Use the shared listener probe. A sustained ambience should change colour
  // with the room even while the player stands still and no effects are active.
  _shelter(ctx) {
    const now = ctx.currentTime;
    const underwater = !!this.engine.listenerUnderwater;
    if (now < this.nextProbe && this.submerged === underwater) return;
    this.nextProbe = now + 0.18;
    const pos = this.engine.listenerPos?.();
    const sample = pos && this.engine.sampleAcoustics?.(pos);
    if (!sample?.budgetLimited && !sample?.deferred) {
      this.enclosure = Math.max(0, Math.min(1, ((sample?.enclosure ?? 0) - 0.35) / 0.65));
    }
    const time = this.submerged !== underwater ? 0.045 : 0.2;
    this.submerged = underwater;
    this.cover.frequency.setTargetAtTime(underwater ? 370 : 14000 * 0.09 ** this.enclosure, now, time);
    this.air.gain.setTargetAtTime(underwater ? 0.38 : 1 - 0.55 * this.enclosure, now, time);
  }

  _bed(key, target, ctx) {
    let bed = this.beds.get(key);
    const audible = target.gain > 0.002;
    if (!bed) {
      const rawUrl = CONQUEST_STREAMS[key];
      const url = rawUrl ? assetUrl(rawUrl) : null;
      if (!audible || (!url && key !== 'rain')) return;
      let stream = null;
      try { stream = url ? this.createStream(ctx, url) : this.createRain(ctx); } catch { stream = null; }
      if (!stream) { this.beds.set(key, { failed: true }); return; }
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const pan = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
      stream.source.connect(gain);
      if (pan) gain.connect(pan).connect(this.bus); else gain.connect(this.bus);
      bed = { stream, gain, pan, playing: false, quietFor: 0, retryAt: 0 };
      this.beds.set(key, bed);
    }
    if (bed.failed) return;
    const now = ctx.currentTime;
    if (bed.level !== target.gain) {
      bed.level = target.gain;
      bed.gain.gain.setTargetAtTime(target.gain, now, this.mix.smoothing);
    }
    if (bed.side !== target.pan) {
      bed.side = target.pan;
      bed.pan?.pan.setTargetAtTime(target.pan, now, 0.2);
    }
    if (audible) {
      bed.quietFor = 0;
      if (!bed.playing && now >= bed.retryAt) {
        bed.playing = true;
        try {
          Promise.resolve(bed.stream.play()).catch(() => { bed.playing = false; bed.retryAt = (this.ctx?.currentTime || 0) + 3; });
        } catch { bed.playing = false; bed.retryAt = now + 3; }
      }
    } else if (bed.playing && (bed.quietFor += this._step || 0) > this.mix.pauseAfter) {
      bed.playing = false;
      try { bed.stream.pause(); } catch { /* gone */ }
    }
  }

  _teardown() {
    for (const bed of this.beds.values()) {
      if (bed.failed) continue;
      try { bed.stream.dispose(); } catch { /* gone */ }
      try { bed.stream.source.disconnect(); bed.gain.disconnect(); bed.pan?.disconnect(); } catch { /* gone */ }
    }
    this.beds.clear();
    try { this.bus?.disconnect(); } catch { /* gone */ }
    this.cover?.disconnect();
    this.air?.disconnect();
    this.cover = this.air = null;
    this.bus = null;
    this.ctx = null;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    const ctx = this.ctx;
    if (ctx && this.bus && ctx.state === 'running' && typeof setTimeout === 'function') {
      // A short fade so leaving the match does not click, then release the streams.
      try { this.bus.gain.setTargetAtTime(0, ctx.currentTime, 0.08); } catch { /* gone */ }
      setTimeout(() => this._teardown(), 350);
      return;
    }
    this._teardown();
  }
}

// No ambient shots or footsteps in the arenas. In particular S&D and TTT
// players must be able to trust a directional cue in an otherwise quiet room.
const lightWind = ['windBed', 0.095];
const mapBeds = Object.freeze({
  dust2: lightWind, solstice: lightWind, killhouse: lightWind,
  canyon: ['windRidge', 0.095], depot: ['windGusty', 0.078],
  citadel: ['birdsFarm', 0.16], nuketown: ['birdsVillage', 0.14], minecraft_b5: ['birdsVillage', 0.15],
  reactor: ['industrial', 0.095], foundry: ['industrial', 0.085],
  caldera: ['wreckFire', 0.09], ashfall: ['wreckFire', 0.055],
  harbor: ['river', 0.08], causeway: ['river', 0.075], waterworld: ['river', 0.09], bikini_bottom: ['river', 0.06],
});
const MAP_MIX = Object.freeze({ level: 1, fadeIn: 2, smoothing: 0.5, pauseAfter: 3 });
const WATER_PROBES = [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]];

/** Lake or pool under the camera and around the listener. Never a player query. */
function waterNear(getBlock, camera) {
  if (!getBlock) return { amount: 0, pan: 0 };
  const { x, y, z } = camera.position;
  const e = camera.matrixWorld?.elements;
  let amount = 0, side = 0;
  for (const [dx, dz] of WATER_PROBES) {
    for (let h = 0; h <= 4; h++) {
      const block = getBlock(Math.floor(x) + dx, Math.floor(y) - h, Math.floor(z) + dz);
      if (isSolidBlock(block)) break;
      if (block !== MC_WATER) continue;
      amount += (dx || dz ? 0.15 : 0.4) * Math.min(1, (5 - h) / 3);
      if (e) side += (dx * e[0] + dz * e[2]) / 3;
      break;
    }
  }
  return { amount, pan: side * 0.25 };
}

export class MapSoundscape extends AmbientBeds {
  constructor({ engine, mapId, getBlock = null, createStream, createRain } = {}) {
    super({ engine, createStream, createRain, mix: MAP_MIX });
    this.getBlock = getBlock;
    this.mapId = mapId;
    [this.key, this.level] = Object.hasOwn(mapBeds, mapId) ? mapBeds[mapId] : lightWind;
    this.wind = [];
  }

  // A low diffuse layer gives mono recordings width and keeps some room tone
  // on browsers without Opus media playback. No extra sample buffer or timer.
  _wind(ctx) {
    if (!this.engine.noiseBuffer || this.wind.length) return;
    for (const side of [-1, 1]) {
      const source = ctx.createBufferSource();
      source.buffer = this.engine.noiseBuffer;
      source.loop = true;
      source.playbackRate.value = side > 0 ? 0.73 : 0.59;
      const body = ctx.createBiquadFilter(), air = ctx.createBiquadFilter();
      body.type = 'highpass';
      body.frequency.value = 58;
      air.type = 'lowpass';
      air.frequency.value = 360;
      air.Q.value = -3;
      const level = ctx.createGain();
      level.gain.value = 0.018;
      const pan = ctx.createStereoPanner?.();
      source.connect(body).connect(air).connect(level);
      if (pan) { pan.pan.value = side * 0.64; level.connect(pan).connect(this.bus); }
      else level.connect(this.bus);
      source.start(ctx.currentTime, side < 0 ? 0.3 : 0.7);
      this.wind.push({ source, body, air, level, pan, side });
    }
  }

  update(dt, camera) {
    const p = camera?.position;
    if (!p || ![p.x, p.y, p.z].every(Number.isFinite)) return;
    const ctx = this._ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now < this.nextProbe && this.submerged === !!this.engine.listenerUnderwater) return;
    this._shelter(ctx);
    this._wind(ctx);
    const water = this.key === 'river' ? waterNear(this.getBlock, camera) : null;
    this._bed(this.key, { gain: this.level + (water?.amount ?? 0) * 0.1, pan: water?.pan ?? 0 }, ctx);
    if (this.mapId === 'causeway') this._bed('rain', { gain: 0.058, pan: 0 }, ctx);
    for (const { source, air, level, side } of this.wind) {
      const gust = Math.sin(now * (0.53 + 0.09 * side)) * 0.55 + Math.sin(now * 0.23 + side) * 0.45;
      source.playbackRate.setTargetAtTime(0.66 + side * 0.07 + 0.045 * gust, now, 0.6);
      air.frequency.setTargetAtTime(this.submerged ? 245 : 410 + 105 * gust, now, 0.45);
      level.gain.setTargetAtTime(this.submerged ? 0.13 : 0.022 + 0.006 * gust, now, 0.25);
    }
  }

  _teardown() {
    for (const { source, body, air, level, pan } of this.wind) {
      try { source.stop(); } catch { /* context closed */ }
      source.disconnect(); body.disconnect(); air.disconnect(); level.disconnect(); pan?.disconnect();
    }
    this.wind.length = 0;
    super._teardown();
  }
}
