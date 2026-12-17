/**
 * Conquest ambient soundscape on a shared ambience bus into the master:
 *
 *  - a far-off battle bed (two streamed stereo loops crossfaded by match
 *    activity: contested flags plus recent kills and blasts),
 *  - valley wind (bed + gusty layer by the weather preset's wind, a ridge
 *    whistle with height) and occasional gust swells,
 *  - positional zones: the river along FRONTIER_PLAN.river (rapids at the
 *    fords and bridges), songbirds at Kestrel Farm (A) and St. Aldric (B) that
 *    fall silent near combat and scatter after a close blast, crows, the
 *    St. Aldric church bell (three tolls at match start and end), the Kessler
 *    Works drone with steam and clanks (E), and fire crackle at the nearest
 *    burnt-out wreck prop,
 *  - off-map artillery booms for ConquestAmbience's salvo flashes, delayed by
 *    distance / 343 m/s, and sparse radio chatter near the own HQ or aboard a
 *    vehicle,
 *  - Conquest dynamic weather (setWeather, shared/conquest-weather.js): the
 *    wind follows the mix, rain plays as a bed and thunder follows each
 *    lightning strike by distance / 343 m/s. There is no recorded rain or
 *    thunder take: the rain bed is generated (field-cues.js createRainStream),
 *    a generated thunder roll sits over a distant boom (cq.distant) and a
 *    nearby strike adds a short crack.
 *
 * Long beds play through two crossfading media elements from a fetched Blob (never decoded to PCM); one-shots
 * use the decoded Conquest bank (sfx.conquestAudio()). Zones are mixed with a
 * distance gain and a stereo pan instead of HRTF voices, so the ambience never
 * takes one of the 24 positional voices from gunfire. Without a running
 * context, a media element or the bank, the soundscape stays silent.
 */
import { AmbientBeds } from './map-soundscape.js';
import { createThunderRoll } from './field-cues.js';
import { conquestPlanFor, riverSurfaceAt } from '../../../shared/world/battlefield-plans.js';
export { STREAM_CROSSFADE } from './map-soundscape.js';
import { FRONTIER_PLAN } from '../../../shared/conquest-contract.js';
import { REDROCK_PLAN } from '../../../shared/world/redrock-plan.js';

/** Wind factor per weather preset (same values as ConquestAmbience's WEATHER looks); storm is the dynamic weather's. */
const WEATHER_WIND = Object.freeze({ golden: 1.6, mist: 0.8, overcast: 2.2, desert: 1.9, arctic: 1.8, storm: 2.2 });
/**
 * Where each battlefield's zones sit: the plan (river, crossings, flags, HQs),
 * the two songbird flags (their calm keys), the bell flag and the industrial
 * flag. Frontier: Kestrel Farm and St. Aldric birds, the St. Aldric bell, the
 * Kessler Works drone. Redrock Canyon reuses the same takes: birds at the
 * Palmera Oasis palms and the reservoir by the dam, the Palmera mission bell
 * and the Copperhead Mine machinery. Ironfjord: birds at Solberg Village (B)
 * and Frostpeak Observatory (F), the Solberg church bell (B) and the Borealis
 * Foundry industrial drone (G).
 */
const SOUND_SITES = Object.freeze({
  frontier: Object.freeze({ plan: FRONTIER_PLAN, birds: Object.freeze(['A', 'B']), bell: 'B', industrial: 'E' }),
  redrock: Object.freeze({ plan: REDROCK_PLAN, birds: Object.freeze(['A', 'C']), bell: 'A', industrial: 'B' }),
  fjord: Object.freeze({ plan: conquestPlanFor('fjord'), birds: Object.freeze(['B', 'F']), bell: 'B', industrial: 'G' }),
  longwatch: Object.freeze({ plan: conquestPlanFor('longwatch'), birds: Object.freeze(['B', 'E']), bell: 'C', industrial: 'D' }),
});
/** The sound sites of a battlefield (Frontier's for any other id). */
export const soundscapeSites = mapId => SOUND_SITES[mapId] ?? SOUND_SITES.frontier;
const siteIn = (sites, id) => sites.plan.flags.find(flag => flag.id === id);

export const SOUNDSCAPE = Object.freeze({
  level: 0.57, fadeIn: 3, smoothing: 0.6, pauseAfter: 4,
  battle: Object.freeze({ low: 0.33, high: 0.43, base: 0.15, flagWeight: 0.5, decayPerSecond: 0.05,
    events: Object.freeze({ kill: 0.08, vehicle_destroyed: 0.2, projectileExplode: 0.03, flag_captured: 0.15, flag_neutralized: 0.1 }) }),
  wind: Object.freeze({ bed: 0.28, bedPerWind: 0.12, gusty: 0.4, ridgeFrom: 38, ridgeTo: 62, ridge: 0.42, aircraftFrom: 70,
    gustEvery: Object.freeze([14, 36]), gust: 0.45 }),
  river: Object.freeze({ range: 70, level: 0.55, rapidsRange: 45, rapids: 0.6 }),
  birds: Object.freeze({ range: 100, level: 0.55, combatRadius: 90, recover: 25, scatterRadius: 70,
    crowEvery: Object.freeze([16, 42]), crowRange: 150, crow: 0.5 }),
  bell: Object.freeze({ every: Object.freeze([80, 190]), range: 520, level: 0.55, tolls: 3, tollSpacing: 4.6, startWindow: 20 }),
  industrial: Object.freeze({ range: 120, level: 0.6, every: Object.freeze([8, 22]), oneShot: 0.55 }),
  wreck: Object.freeze({ range: 35, level: 0.45 }),
  artillery: Object.freeze({ level: 0.75, range: 900, floor: 0.15, max: 4 }),
  // Dynamic weather: the rain bed (quieter aloft), storm gusts come this much more often,
  // thunder: distant-boom takes at `rate` (a low rumble) within `range`, the airburst crack inside `near` m.
  rain: Object.freeze({ level: 0.36, aloft: 0.5, gustRate: 1.8 }),
  thunder: Object.freeze({ level: 0.9, range: 1800, floor: 0.2, rate: Object.freeze([0.61, 0.76]), near: 350, crack: 0.55, max: 3 }),
  radio: Object.freeze({ every: Object.freeze([14, 34]), hqRange: 80, level: 0.21 }),
  maxOneShots: 10,
});

const clamp01 = value => Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
const falloff = (distance, range, power = 1.5) => Math.pow(clamp01(1 - distance / range), power);

/** Nearest point on a polyline of [x, z] points: { distance, x, z }. */
export function nearestOnPolyline(x, z, points) {
  let best = { distance: Infinity, x, z };
  for (let i = 1; i < (points?.length || 0); i++) {
    const [ax, az] = points[i - 1], [bx, bz] = points[i];
    const dx = bx - ax, dz = bz - az, len = dx * dx + dz * dz;
    const t = len > 0 ? clamp01(((x - ax) * dx + (z - az) * dz) / len) : 0;
    const px = ax + dx * t, pz = az + dz * t, distance = Math.hypot(x - px, z - pz);
    if (distance < best.distance) best = { distance, x: px, z: pz };
  }
  return best;
}

/**
 * Pure: target gain and pan of every streamed bed for a listener state.
 * `state` = { pos:[x,y,z], fwd:[x,y,z], wind, rain, intensity, calm:{A,B}, wrecks:[{x,y,z}] }.
 */
export function soundscapeTargets(state) {
  const S = SOUNDSCAPE;
  const sites = state.sites ?? SOUND_SITES.frontier, plan = sites.plan;
  const site = id => siteIn(sites, id);
  const pos = state.pos;
  const fwd = state.fwd || [0, 0, -1];
  const rx = -fwd[2], rz = fwd[0], rl = Math.hypot(rx, rz) || 1;
  const panTo = (x, z) => {
    const dx = x - pos[0], dz = z - pos[2], d = Math.hypot(dx, dz);
    return d < 1 ? 0 : Math.max(-0.85, Math.min(0.85, ((dx * rx + dz * rz) / rl / d) * 0.85));
  };
  const wind = clamp01((state.wind ?? 1.6) / 2.2);
  const height = pos[1];
  const ridge = clamp01((height - S.wind.ridgeFrom) / (S.wind.ridgeTo - S.wind.ridgeFrom));
  const aloft = clamp01((height - S.wind.aircraftFrom) / 60);
  const intensity = clamp01(state.intensity);
  const targets = {
    battleLow: { gain: S.battle.low * (1 - 0.45 * intensity), pan: 0 },
    battleHigh: { gain: S.battle.high * intensity, pan: 0 },
    windBed: { gain: (S.wind.bed + S.wind.bedPerWind * wind) * (1 + 0.5 * aloft), pan: 0 },
    windGusty: { gain: S.wind.gusty * wind * (0.6 + 0.4 * Math.max(ridge, aloft)), pan: 0 },
    windRidge: { gain: S.wind.ridge * Math.max(ridge, aloft * 0.8) * (0.5 + 0.5 * wind), pan: 0 },
    rain: { gain: S.rain.level * clamp01(state.rain) * (1 - S.rain.aloft * aloft), pan: 0 },
  };
  const river = plan.river;
  const bank = nearestOnPolyline(pos[0], pos[2], river.points);
  // Aircraft over the river should not hear the ford as if they were wading.
  const aboveBank = Math.max(0, height - riverSurfaceAt(river, pos[2]) - 4);
  const fromWater = Math.hypot(Math.max(0, bank.distance - river.width / 2), aboveBank);
  targets.river = { gain: S.river.level * falloff(fromWater, S.river.range, 2), pan: panTo(bank.x, bank.z) };
  let rapids = { gain: 0, pan: 0 };
  for (const crossing of plan.crossings) {
    const d = Math.hypot(pos[0] - crossing.x, pos[2] - crossing.z, aboveBank);
    const gain = S.river.rapids * falloff(d, S.river.rapidsRange, 2) * (crossing.kind === 'ford' ? 1 : 0.6);
    if (gain > rapids.gain) rapids = { gain, pan: panTo(crossing.x, crossing.z) };
  }
  targets.rapids = rapids;
  for (const [key, id] of [['birdsFarm', sites.birds[0]], ['birdsVillage', sites.birds[1]]]) {
    const flag = site(id);
    const d = Math.hypot(pos[0] - flag.x, pos[2] - flag.z);
    const activity = clamp01(state.calm?.[id] ?? 1) * (1 - aloft) * (1 - clamp01(state.rain));
    targets[key] = { gain: S.birds.level * falloff(d, S.birds.range) * activity, pan: panTo(flag.x, flag.z) };
  }
  const works = site(sites.industrial);
  targets.industrial = { gain: S.industrial.level * falloff(Math.hypot(pos[0] - works.x, pos[2] - works.z), S.industrial.range) * (1 - aloft),
    pan: panTo(works.x, works.z) };
  let wreck = { gain: 0, pan: 0 };
  for (const w of state.wrecks || []) {
    const d = Math.hypot(pos[0] - w.x, (pos[1] - (w.y ?? pos[1])) * 0.5, pos[2] - w.z);
    const gain = S.wreck.level * falloff(d, S.wreck.range, 2);
    if (gain > wreck.gain) wreck = { gain, pan: panTo(w.x, w.z) };
  }
  targets.wreckFire = wreck;
  return targets;
}

function positionOf(ev) {
  if (Array.isArray(ev?.pos) && ev.pos.length >= 3) return ev.pos;
  if (Number.isFinite(ev?.x) && Number.isFinite(ev?.z)) return [ev.x, ev.y ?? 0, ev.z];
  if (Array.isArray(ev?.o) && ev.o.length >= 3) return ev.o;
  return null;
}

export class ConquestSoundscape extends AmbientBeds {
  /**
   * @param {{ audio: {engine, getBuffer, pick}, weather?: string, wrecks?: Array<{x,y,z}>,
   *   random?: Function, createStream?: Function, createRain?: Function, mapId?: string }} options `audio` is
   *   sfx.conquestAudio(); `wrecks` the ConquestAmbience wreck props; `mapId` picks the battlefield's sound sites.
   */
  constructor({ audio = null, weather = 'golden', wrecks = [], random = Math.random, createStream, createRain, mapId = 'frontier' } = {}) {
    super({ engine: audio?.engine, createStream, createRain, mix: SOUNDSCAPE });
    this.audio = audio;
    this.sites = soundscapeSites(mapId);
    this.wind = WEATHER_WIND[weather] ?? WEATHER_WIND.golden;
    this.rain = 0;
    this.wrecks = Array.isArray(wrecks) ? wrecks.filter(w => Number.isFinite(w?.x) && Number.isFinite(w?.z)) : [];
    this.random = typeof random === 'function' ? random : Math.random;
    this.shots = new Set();
    this.nextPan = 0;
    this.groupShots = new Map();
    this.combat = 0;
    this.calm = Object.fromEntries(this.sites.birds.map(id => [id, 1]));
    this.timers = { gust: this._between(SOUNDSCAPE.wind.gustEvery), crow: this._between(SOUNDSCAPE.birds.crowEvery),
      bell: this._between(SOUNDSCAPE.bell.every), industrial: this._between(SOUNDSCAPE.industrial.every),
      radio: this._between(SOUNDSCAPE.radio.every) };
    this.phase = null;
    this.started = false;
    this.age = 0;
    this.listener = null;
    this.targets = null;
    this.played = [];
  }

  _between([lo, hi]) { return lo + (hi - lo) * this.random(); }

  get oneShots() { return this.shots.size; }

  /** Battle activity and bird calm from authoritative events (positions where they carry one). */
  handleEvent(ev) {
    if (this.disposed || !ev || typeof ev.kind !== 'string') return;
    // A pressure ring dissipating in flight has no contact to hear.
    if (ev.kind === 'projectileExplode' && ev.type === 'quarry' && ev.expired) return;
    const bump = SOUNDSCAPE.battle.events[ev.kind];
    if (bump) this.combat = Math.min(1, this.combat + bump);
    const pos = positionOf(ev);
    if (!pos) return;
    const blast = ev.kind === 'projectileExplode' || ev.kind === 'vehicle_destroyed';
    if (!blast && ev.kind !== 'shoot' && ev.kind !== 'kill') return;
    for (const id of this.sites.birds) {
      const flag = siteIn(this.sites, id);
      const d = Math.hypot(pos[0] - flag.x, pos[2] - flag.z);
      if (d > SOUNDSCAPE.birds.combatRadius) continue;
      if (blast && d <= SOUNDSCAPE.birds.scatterRadius && this.calm[id] > 0.5) {
        this._oneShot('cq.amb.scatter', [flag.x, pos[1], flag.z], { gain: 0.7 });
      }
      this.calm[id] = 0;
    }
  }

  /** One distant artillery shot at `pos` (ConquestAmbience salvo flash); the boom follows at 343 m/s. */
  artillery(pos) {
    const listener = this.listener;
    if (!Array.isArray(pos) || !listener) return false;
    const distance = Math.hypot(pos[0] - listener[0], pos[1] - listener[1], pos[2] - listener[2]);
    const gain = SOUNDSCAPE.artillery.level * Math.max(SOUNDSCAPE.artillery.floor, 1 - distance / SOUNDSCAPE.artillery.range);
    // The distance gain above is the whole attenuation: no second _oneShot range fade (salvos land past 600 m).
    return this._oneShot('cq.amb.artillery', pos, { gain, delay: distance / 343, rate: 0.9 + this.random() * 0.15,
      range: Infinity, cap: SOUNDSCAPE.artillery.max });
  }

  /**
   * Conquest dynamic weather (decodeConquestWeather of `match.conquest.wx`, or
   * null to keep the load mood): the wind blends the presets' factors, `rain` drives the rain bed.
   */
  setWeather(weather) {
    if (!weather) return;
    const k = weather.blend * weather.blend * (3 - 2 * weather.blend);
    const from = WEATHER_WIND[weather.from] ?? WEATHER_WIND.golden, to = WEATHER_WIND[weather.to] ?? from;
    this.wind = from + (to - from) * k;
    this.rain = clamp01(weather.rain);
  }

  /** Thunder for a lightning strike `{pos, distance}` (ConquestWeatherView): the rumble follows at 343 m/s. */
  thunder(strike) {
    const pos = strike?.pos, listener = this.listener;
    if (!Array.isArray(pos) || !listener) return false;
    const T = SOUNDSCAPE.thunder;
    const distance = Number.isFinite(strike.distance) ? strike.distance : Math.hypot(pos[0] - listener[0], pos[1] - listener[1], pos[2] - listener[2]);
    const gain = T.level * Math.max(T.floor, 1 - distance / T.range);
    const delay = distance / 343;
    const roll = this._oneShot('weather.roll', pos, { gain, delay, range: Infinity, cap: T.max,
      generate: ctx => createThunderRoll(ctx, distance, this.random() * 0x100000000) });
    if (distance <= T.near) this._oneShot('cq.blast.airburst', pos, { gain: gain * T.crack, delay, rate: 0.84, range: Infinity, cap: T.max });
    return this._oneShot('cq.distant', pos, { gain: gain * 0.48, delay: delay + 0.05, rate: this._between(T.rate), range: Infinity, cap: T.max }) || roll;
  }

  /**
   * Per frame: `camera` (THREE camera: position and matrixWorld), `match` (the
   * snapshot match for flag activity and match start/end), `selfTeam`, `inVehicle`.
   */
  update(dt, camera, { match = null, selfTeam = null, inVehicle = false } = {}) {
    if (this.disposed) return;
    const step = Math.max(0, Math.min(0.25, Number(dt) || 0));
    const p = camera?.position;
    if (!p || ![p.x, p.y, p.z].every(Number.isFinite)) return;
    const e = camera.matrixWorld?.elements;
    const fwd = e ? [-e[8], -e[9], -e[10]] : [0, 0, -1];
    this.listener = [p.x, p.y, p.z];
    this._fwd = fwd;
    this._step = step;
    this.combat = Math.max(0, this.combat - SOUNDSCAPE.battle.decayPerSecond * step);
    for (const id of this.sites.birds) this.calm[id] = Math.min(1, this.calm[id] + step / SOUNDSCAPE.birds.recover);
    const flags = Array.isArray(match?.conquest?.flags) ? match.conquest.flags : [];
    const active = flags.filter(t => Array.isArray(t) && t[3] && t[3] !== 'idle').length / Math.max(1, this.sites.plan.flags.length);
    const intensity = clamp01(SOUNDSCAPE.battle.base + SOUNDSCAPE.battle.flagWeight * active + this.combat);
    this.targets = soundscapeTargets({ pos: this.listener, fwd, wind: this.wind, rain: this.rain, intensity, calm: this.calm, wrecks: this.wrecks, sites: this.sites });
    const ctx = this._ready();
    if (!ctx) return;
    this._shelter(ctx);
    for (const [key, target] of Object.entries(this.targets)) this._bed(key, target, ctx);
    // A listener can turn between the flash and the sound, or during a long tail.
    if (ctx.currentTime >= this.nextPan) {
      this.nextPan = ctx.currentTime + 0.075;
      for (const shot of this.shots) {
        if (shot.pos && shot.pan) shot.pan.pan.setTargetAtTime(this._panTo(shot.pos), ctx.currentTime, 0.05);
      }
    }
    this._events(step, match, selfTeam, inVehicle);
  }

  _events(step, match, selfTeam, inVehicle) {
    const S = SOUNDSCAPE;
    const pos = this.listener;
    const phase = match?.phase ?? null;
    this.age += step;
    // Match-start tolls once the bell has decoded (the bank loads in the background), never late.
    if (!this.started && phase && phase !== 'post') {
      if (this.age > SOUNDSCAPE.bell.startWindow) this.started = true;
      else if (this.audio?.pick?.('cq.amb.bell')) { this.started = true; this._tolls(); }
    }
    if (phase === 'post' && this.phase !== 'post' && this.started) this._tolls();
    this.phase = phase;
    const t = this.timers;
    for (const key of Object.keys(t)) t[key] -= step;
    const wind = clamp01(this.wind / 2.2);
    if (t.gust <= 0) {
      t.gust = this._between(S.wind.gustEvery) / Math.max(0.4, wind) / (1 + (S.rain.gustRate - 1) * clamp01(this.rain));
      const angle = this.random() * Math.PI * 2;
      this._oneShot('cq.amb.gust', [pos[0] + Math.cos(angle) * 20, pos[1], pos[2] + Math.sin(angle) * 20], { gain: S.wind.gust * wind });
    }
    if (t.crow <= 0) {
      t.crow = this._between(S.birds.crowEvery);
      for (const id of this.sites.birds) {
        const flag = siteIn(this.sites, id);
        if (this.calm[id] > 0.3 && this.rain < 0.6 && pos[1] < S.wind.aircraftFrom &&
            Math.hypot(pos[0] - flag.x, pos[2] - flag.z) <= S.birds.crowRange) {
          this._oneShot('cq.amb.crow', [flag.x + (this.random() - 0.5) * 50, pos[1] + 8, flag.z + (this.random() - 0.5) * 50],
            { gain: S.birds.crow, range: S.birds.crowRange });
          break;
        }
      }
    }
    if (t.bell <= 0) {
      t.bell = this._between(S.bell.every);
      const church = siteIn(this.sites, this.sites.bell);
      if (Math.hypot(pos[0] - church.x, pos[2] - church.z) <= S.bell.range) this._oneShot('cq.amb.bell', [church.x, 40, church.z], { gain: S.bell.level, range: S.bell.range });
    }
    if (t.industrial <= 0) {
      t.industrial = this._between(S.industrial.every);
      const works = siteIn(this.sites, this.sites.industrial);
      if (Math.hypot(pos[0] - works.x, pos[2] - works.z) <= S.industrial.range) {
        const group = this.random() < 0.5 ? 'cq.amb.steam' : 'cq.amb.creak';
        this._oneShot(group, [works.x + (this.random() - 0.5) * 30, pos[1], works.z + (this.random() - 0.5) * 30],
          { gain: S.industrial.oneShot, range: S.industrial.range });
      }
    }
    if (t.radio <= 0) {
      t.radio = this._between(S.radio.every);
      const hq = this.sites.plan.hqs[selfTeam];
      const nearHq = hq && Math.hypot(pos[0] - hq.x, pos[2] - hq.z) <= S.radio.hqRange;
      if (nearHq || inVehicle) this._oneShot(this.random() < 0.25 ? 'cq.amb.squelch' : 'cq.amb.radio', null, { gain: S.radio.level });
    }
  }

  /** Three church-bell tolls (match start and end), heard across the valley. */
  _tolls() {
    const church = siteIn(this.sites, this.sites.bell);
    for (let i = 0; i < SOUNDSCAPE.bell.tolls; i++) {
      this._oneShot('cq.amb.bell', [church.x, 40, church.z], { gain: SOUNDSCAPE.bell.level, range: SOUNDSCAPE.bell.range,
        delay: i * SOUNDSCAPE.bell.tollSpacing, floor: 0.35 });
    }
  }

  /** One buffered take through a distance gain and pan (null pos: in the head). */
  _oneShot(group, pos, { gain = 1, delay = 0, rate = 1, range = 600, floor = 0, cap = SOUNDSCAPE.maxOneShots, generate } = {}) {
    if (this.disposed || (pos && (pos.length < 3 || !pos.every(Number.isFinite)))) return false;
    const ctx = this.ctx && this.ctx === this.audio?.engine?.ctx && this.ctx.state === 'running' ? this.ctx : this._ready();
    if (!ctx || !this.bus || this.oneShots >= SOUNDSCAPE.maxOneShots || (this.groupShots.get(group) || 0) >= cap) return false;
    const slot = generate ? null : this.audio?.pick?.(group);
    const buffer = slot ? this.audio.getBuffer(slot) : generate?.(ctx);
    if (!buffer) return false;
    let level = gain, panValue = 0;
    if (Array.isArray(pos) && this.listener) {
      const [lx, ly, lz] = this.listener;
      const d = Math.hypot(pos[0] - lx, pos[1] - ly, pos[2] - lz);
      level = gain * Math.max(floor, Number.isFinite(range) ? falloff(d, range, 1) : 1);
      panValue = this._panTo(pos);
    }
    if (level <= 0.002) return false;
    const source = ctx.createBufferSource();
    const amp = ctx.createGain();
    const pan = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
    source.buffer = buffer;
    source.playbackRate.value = rate;
    amp.gain.value = level;
    source.connect(amp);
    if (pan) { pan.pan.value = panValue; amp.connect(pan).connect(this.bus); } else amp.connect(this.bus);
    this.groupShots.set(group, (this.groupShots.get(group) || 0) + 1);
    const shot = { source, pan, pos: pos?.slice() };
    this.shots.add(shot);
    source.onended = () => {
      source.onended = null;
      this.shots.delete(shot);
      this.groupShots.set(group, Math.max(0, (this.groupShots.get(group) || 1) - 1));
      try { source.disconnect(); amp.disconnect(); pan?.disconnect(); } catch { /* gone */ }
    };
    try { source.start(ctx.currentTime + Math.max(0, delay)); } catch { source.onended(); return false; }
    this.played.push(group);
    if (this.played.length > 64) this.played.shift();
    return true;
  }

  _panTo(pos) {
    const fwd = this._fwd || [0, 0, -1];
    const [lx, , lz] = this.listener;
    const rx = -fwd[2], rz = fwd[0], rl = Math.hypot(rx, rz) || 1;
    const dx = pos[0] - lx, dz = pos[2] - lz, d = Math.hypot(dx, dz);
    return d < 1 ? 0 : Math.max(-0.85, Math.min(0.85, ((dx * rx + dz * rz) / rl / d) * 0.85));
  }

  _teardown() {
    for (const shot of this.shots) {
      try { shot.source.stop(); } catch { /* context closed */ }
      shot.source.onended?.();
    }
    this.nextPan = 0;
    super._teardown();
  }
}
