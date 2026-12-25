/**
 * One-shot cues from the Invasion fx stream (docs/pve-invasion-contract.md, "Events") and from the
 * match state: unit fire by style, telegraphs, deaths, walls, breaches, waves, lines, support calls.
 * The game's own handlers already voice unit explosions (projectileExplode) and hits on units.
 */
import { unitDef } from '../../../../shared/invasion/units/index.js';
import { airCutoff, clamp, createPanner, distanceGain, finitePos, placePanner } from './mixer.js';
import { profileFor } from './profiles.js';
import { startLoop } from './bank.js';
import * as S from './synth.js';

/** Level and carrying distance of each weapon style. */
const SHOT_MIX = Object.freeze({
  bolt: { gain: 0.6, max: 150 }, shell: { gain: 1, max: 300 }, rocket: { gain: 0.85, max: 240 }, seeker: { gain: 1, max: 320 },
  arc: { gain: 0.65, max: 150 }, flame: { gain: 0.7, max: 110 }, mortar: { gain: 0.85, max: 270 },
  flak: { gain: 0.75, max: 330 },
  beam: { gain: 0.7, max: 230 }, bell: { gain: 0.7, max: 190 }, core: { gain: 0.7, max: 170 },
});
const SHOT_GAP_S = Object.freeze({ beam: 0.095, flame: 0.4, arc: 0.11 });
const TRACERS = new Set(['bolt', 'arc', 'beam', 'flak']);
/** Launch voices of the `lob` and `missile` rows for their own styles; other styles keep their shot sound. */
const LOB_LAUNCH = Object.freeze({ mortar: S.lobLaunch });
const MISSILE_LAUNCH = Object.freeze({ rocket: S.missileLaunch, seeker: S.missileLaunch });
const CHARGED = new Set(['beam', 'arc', 'lance', 'pulse']);
const SLAMS = new Set(['stomp', 'slam', 'core', 'ram', 'quake']);
const FLIGHT_SLOTS = 4;
const FLIGHT_MAX_S = 9;
const METAL = new Set(['steelwall', 'gate', 'traps', 'wire', 'mgturret', 'atturret', 'tesla', 'flame', 'railgun', 'springplate', 'thresher', 'wreckarm', 'trebuchet']);

/** Unit-specific `custom` events are recognised by name; unknown names stay silent. */
const CUSTOM = [
  [/part|sever|shatter/, size => S.partBreak(size)],
  [/spawn|drop|deploy|birth|release/, size => S.hatch(size)],
  [/stomp|slam|quake|land/, size => S.footstep(size, size >= 8 ? 'boss' : 'walk')],
  [/bell|toll|ring/, size => S.toll(size)],
  [/horn|roar|rally/, size => S.horn(size >= 4)],
  [/jet|leap|jump|boost|pounce/, size => S.jet(size)],
  [/charge|ram|rush/, size => S.ram(size)],
  [/drill|grind/, () => S.drill()],
  [/slash|blade|cut|chop/, () => S.blade()],
  [/bite|snap/, size => S.bite(size)],
  [/pipe|organ|sing|salvo/, size => S.pipes(size)],
  [/crash|topple|collapse/, size => S.death(size)],
  [/windup|aim|prime|arm/, size => S.windup(size)],
  [/stagger|groan|kneel/, size => S.groan(size)],
];

/** Closest point of the segment a..b to p, with the distance. */
export function closestOnSegment(a, b, p) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], len = dx * dx + dy * dy + dz * dz;
  const t = len > 0 ? clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy + (p[2] - a[2]) * dz) / len, 0, 1) : 0;
  const point = [a[0] + dx * t, a[1] + dy * t, a[2] + dz * t];
  return { point, t, distance: Math.hypot(point[0] - p[0], point[1] - p[1], point[2] - p[2]), length: Math.sqrt(len) };
}

export class Cues {
  constructor(ctx, mixer) {
    this.ctx = ctx;
    this.mixer = mixer;
    this.gates = new Map();
    this.walls = new Map();
    this.kinds = new Map();
    this.lost = new Set();
    this.dead = new Set();
    this.parts = new Map();
    this.phase = null;
    this.boss = false;
    this.primed = false;
    this.lostAt = -Infinity;
    this.flights = new Map();
  }

  /** True at most once per `gap` seconds of audio time and key. */
  _gate(key, gap) {
    const now = this.mixer.ctx.currentTime;
    const last = this.gates.get(key);
    if (last !== undefined && now - last < gap && now >= last) return false;
    if (this.gates.size > 600) this.gates.clear();
    this.gates.set(key, now);
    return true;
  }

  onFx(entry) {
    const kind = entry[0];
    // Bookkeeping that must not miss events while audio is still locked.
    if (kind === 'wall') return this._wall(entry);
    if (kind === 'line') return this._line(entry);
    if (kind === 'mend') return this._land(entry[1]);
    if (!this.mixer.ready()) return;
    switch (kind) {
      case 'shot': return this._shot(entry);
      case 'lob': return this._launch(entry[1], [entry[2], entry[3], entry[4]], entry[9], 'mortar', LOB_LAUNCH);
      case 'missile': return this._missile(entry);
      case 'mpos': return this._steer(entry);
      case 'crush': return this._crush(entry);
      case 'collapse': return this._collapse(entry);
      case 'boom': return this._boom(entry);
      case 'telegraph': return this._telegraph(entry);
      case 'death': return this._death(entry);
      case 'custom': return this._custom(entry);
      case 'breach': return this._breach(entry);
      case 'wave': return this._wave(entry);
      case 'call': return this._call(entry);
      case 'turret_shot': return this._turret(entry);
      case 'mine_boom': return this._boom(['boom', entry[3], entry[4], entry[5], 5, 'mine']);
      case 'crate_use': return this._gate(`crate:${entry[1]}`, 1.5) ? this.mixer.play(S.hatch(1), { cat: 'structure', gain: 0.35, priority: 0.6 }) : undefined;
      case 'core_take': return this._coreTake(entry);
      default: return undefined;
    }
  }

  /** The report of one unit weapon at its muzzle. Returns the style key that played. */
  _launch(n, from, style, fallback = 'bolt', own = null) {
    if (!finitePos(from)) return null;
    const key = Object.hasOwn(SHOT_MIX, style) ? style : fallback;
    if (!this._gate(`shot:${n}:${key}`, SHOT_GAP_S[key] ?? 0.07)) return null;
    const unit = this.ctx.units?.get?.(n);
    const size = (unit && profileFor(unit.def)?.size) || 1;
    const mix = SHOT_MIX[key];
    this.mixer.play((own?.[key] ?? S.shotFor(key))(size), { cat: 'weapon', pos: from, gain: mix.gain,
      ref: 8 + Math.min(size, 6) * 2.5, max: mix.max + Math.min(size, 6) * 15, rolloff: 0.95,
      priority: 1 + Math.min(size, 6) * 0.15, travel: true });
    return key;
  }

  _missile([, n, id, x, y, z, tx, ty, tz, speed, style]) {
    const from = [x, y, z], to = [tx, ty, tz];
    this._launch(n, from, style, 'rocket', MISSILE_LAUNCH);
    if (!finitePos(from) || !finitePos(to) || this.flights.has(id) || this.flights.size >= FLIGHT_SLOTS) return;
    if (this.mixer.distanceTo(from) > 220) return;
    const ctx = this.mixer.ctx, now = ctx.currentTime;
    const amp = ctx.createGain();
    amp.gain.value = 0;
    const air = ctx.createBiquadFilter();
    air.type = 'lowpass'; air.frequency.value = 12000; air.Q.value = 0.5;
    const panner = createPanner(ctx, from);
    amp.connect(air);
    if (panner) air.connect(panner).connect(this.mixer.bus); else air.connect(this.mixer.bus);
    const d = Math.hypot(tx - x, ty - y, tz - z) || 1, v = Number(speed) || 30;
    const flight = { ctx, amp, air, panner, pos: from, vel: [(tx - x) / d * v, (ty - y) / d * v, (tz - z) / d * v],
      generation: this.mixer.generation, born: now, sources: [], nodes: [amp, air, ...(panner ? [panner] : [])] };
    this.flights.set(id, flight);
    if (this._motorSample(flight)) return;
    const noise = ctx.createBufferSource();
    noise.buffer = this.mixer.noise; noise.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass'; band.frequency.value = S.FLIGHT.band; band.Q.value = S.FLIGHT.q;
    const noiseGain = ctx.createGain();
    noiseGain.gain.value = S.FLIGHT.noise;
    noise.connect(band); band.connect(noiseGain); noiseGain.connect(amp);
    const osc = ctx.createOscillator();
    osc.type = 'triangle'; osc.frequency.value = S.FLIGHT.whine;
    const toneGain = ctx.createGain();
    toneGain.gain.value = S.FLIGHT.tone;
    osc.connect(toneGain); toneGain.connect(amp);
    noise.start(now); osc.start(now);
    flight.gains = [noiseGain, toneGain];
    flight.sources.push(noise, osc);
    flight.nodes.push(noise, band, noiseGain, osc, toneGain);
  }

  _motorSample(flight) {
    const buffer = this.mixer.bank?.loop('flight');
    if (!buffer) return false;
    const { ctx, amp } = flight, now = ctx.currentTime;
    for (const g of flight.gains ?? []) g.gain.setTargetAtTime(0, now, 0.035);
    for (const source of flight.sources) source.stop(now + 0.2);
    const level = ctx.createGain();
    level.gain.value = 0;
    level.gain.setTargetAtTime(0.61, now, 0.035);
    level.connect(amp);
    flight.sample = startLoop(ctx, buffer, level, 0.95 + this.mixer.random() * 0.1, this.mixer.random());
    flight.sources.push(flight.sample);
    flight.nodes.push(flight.sample, level);
    return true;
  }

  _steer([, id, x, y, z]) {
    const flight = this.flights.get(id);
    if (!flight || !finitePos([x, y, z])) return;
    flight.pos = [x, y, z];
  }

  _land(id, immediate = false) {
    const flight = this.flights.get(id);
    if (!flight) return;
    this.flights.delete(id);
    const free = () => {
      for (const node of flight.nodes) { try { node.disconnect(); } catch { /* gone */ } }
    };
    if (flight.sample && !immediate && flight.ctx.state === 'running') {
      const now = flight.ctx.currentTime;
      flight.amp.gain.setTargetAtTime(0, now, 0.006);
      flight.sample.onended = free;
      flight.sample.stop(now + 0.04);
    } else {
      for (const source of flight.sources) { try { source.stop(); } catch { /* closed */ } }
      free();
    }
  }

  /** Per frame: rockets in flight follow their path until `mend` (or give up after FLIGHT_MAX_S). */
  update(dt) {
    if (!this.flights.size) return;
    const ctx = this.mixer.ready();
    for (const [id, flight] of this.flights) {
      if (!ctx || this.mixer.generation !== flight.generation || ctx.currentTime - flight.born > FLIGHT_MAX_S) { this._land(id); continue; }
      if (!flight.sample) this._motorSample(flight);
      for (let i = 0; i < 3; i++) flight.pos[i] += flight.vel[i] * dt;
      const d = this.mixer.distanceTo(flight.pos);
      flight.amp.gain.setTargetAtTime(distanceGain(d, 10, 220), ctx.currentTime, 0.06);
      flight.air.frequency.setTargetAtTime(airCutoff(d), ctx.currentTime, 0.1);
      if (flight.panner) placePanner(flight.panner, flight.pos, ctx, true);
    }
  }

  /** A defence gun firing: the AT turret reports like a shell, everything else like a bolt. */
  _turret([, id, x, y, z]) {
    const heavy = this.kinds.get(id) === 'atturret', from = [x, y, z];
    if (!finitePos(from) || !this._gate(`turret:${id}`, heavy ? 0.3 : 0.1)) return;
    const key = heavy ? 'shell' : 'bolt', mix = SHOT_MIX[key];
    this.mixer.play(S.shotFor(key)(heavy ? 3 : 1), { cat: 'weapon', pos: from, gain: mix.gain * 0.75,
      ref: 10, max: mix.max, rolloff: 0.95, priority: 0.9, travel: true });
  }

  _coreTake([, , playerId]) {
    if (String(playerId) !== String(this.ctx.selfId)) return;
    this.mixer.play(S.allClear(), { cat: 'alert', gain: 0.3, priority: 1.5 });
  }

  _crush([, x, y, z, material]) {
    const pos = [x, y + 1, z];
    if (!finitePos(pos) || !this._gate(`crush:${material}`, 0.18)) return;
    this.mixer.play(S.crush(material | 0), { cat: 'structure', pos, gain: 0.7, ref: 9, max: material === 2 ? 170 : 110,
      priority: material === 2 ? 1.2 : 0.7, travel: true });
  }

  _collapse([, x, y, z, size]) {
    const pos = [x, y + 2, z];
    if (!finitePos(pos) || !this._gate(`collapse:${Math.round(x / 12)}:${Math.round(z / 12)}`, 1)) return;
    this.mixer.play(S.buildingCollapse(Number(size) || 12), { cat: 'structure', pos, gain: 1, ref: 28, max: 400,
      rolloff: 0.8, priority: 3, travel: true });
  }

  /** A shot the unit blocked outright (hit tag `block`, shared/invasion/hit-fx.js): it grinds off the plate. */
  onHit(event) {
    if (event?.kind !== 'hit' || event.uf !== 'block') return;
    const pos = [Number(event.vx), Number(event.vy), Number(event.vz)];
    if (!finitePos(pos) || this.mixer.distanceTo(pos) > 70 || !this._gate('block', 0.28)) return;
    this.mixer.play(S.scrape(), { cat: 'impact', pos, gain: 0.3, ref: 4, max: 70, priority: 0.8 });
  }

  _shot([, n, x, y, z, tx, ty, tz, style]) {
    const from = [x, y, z];
    const key = this._launch(n, from, style);
    if (!key || !TRACERS.has(key)) return;
    const to = [tx, ty, tz], ear = this.mixer.listener();
    if (!finitePos(to) || !ear) return;
    const pass = closestOnSegment(from, to, ear);
    if (pass.distance < 3 && pass.length > 6 && pass.t > 0.15 && this._gate('whiz', 0.35)) {
      this.ctx.sfx?.bulletWhiz?.(0.45, { pos: pass.point });
    }
    if (this.mixer.distanceTo(to) < 40 && this._gate('impact', 0.08)) {
      this.mixer.play(S.impactTick(key), { cat: 'impact', pos: to, gain: 0.55, ref: 4, max: 45, priority: 0.5 });
    }
  }

  _boom([, x, y, z, radius, style]) {
    const pos = [x, y, z], r = Number(radius) || 3;
    if (!finitePos(pos)) return;
    if (style === 'stomp') return this._stomp(pos, r);
    if (style === 'flak') {
      if (this._gate('boom:flak', 0.12)) this.mixer.play(S.flakBurst(), { cat: 'boom', pos, gain: 0.55, ref: 18, max: 260, rolloff: 0.9, priority: 1.6, travel: true });
      return;
    }
    if (r < 4.5 && style !== 'arc' && style !== 'bell' && style !== 'lance') return;
    if (!this._gate(`boom:${style}`, 0.09)) return;
    this.mixer.play(S.boomLayer(r, style), { cat: 'boom', pos, gain: 0.85, ref: 25 + r * 3, max: 420, rolloff: 0.8,
      priority: 2 + r * 0.05, travel: true });
  }

  /** Stomps are no projectile explosions: the game voices nothing for them, at any radius. */
  _stomp(pos, r) {
    if (!this._gate(`stomp:${Math.round(pos[0] / 6)}:${Math.round(pos[2] / 6)}`, 0.25)) return;
    this.mixer.play(S.stompBoom(r), { cat: r >= 8 ? 'boss' : 'boom', pos, gain: Math.min(1, 0.6 + r * 0.05),
      ref: 10 + r * 3, max: 130 + r * 32, rolloff: 0.8, priority: 2 + r * 0.1, travel: true });
  }

  _telegraph([, x, y, z, radius, ms, style]) {
    const pos = [x, y + 2, z], r = Number(radius) || 3, seconds = (Number(ms) || 0) / 1000;
    if (!finitePos(pos) || !(seconds > 0.15)) return;
    if (!this._gate(`tele:${style}:${Math.round(x / 8)}:${Math.round(z / 8)}`, 0.25)) return;
    let recipe, fill;
    if (style === 'bell') { fill = Math.min(seconds, 6); recipe = S.bellTicks(fill); }
    else if (CHARGED.has(style)) { fill = Math.min(seconds, 4); recipe = S.charge(fill); }
    else if (SLAMS.has(style)) { fill = Math.min(seconds, 3); recipe = S.rumbleUp(fill); }
    else { fill = Math.min(seconds, 3.2); recipe = S.whistle(fill, r); }
    // A warning: no travel delay, and it ends on the impact.
    this.mixer.play(recipe, { cat: 'whistle', pos, gain: 0.75, ref: 20 + r * 2.5, max: 230, rolloff: 0.85,
      priority: 2.5, delay: Math.max(0, seconds - fill) });
  }

  _death([, n, code, x, y, z]) {
    if (this.dead.has(n)) return;
    if (this.dead.size > 2000) this.dead.clear();
    this.dead.add(n);
    const def = unitDef(code), prof = def && profileFor(def);
    if (!prof) return;
    const size = prof.size, boss = prof.gait === 'boss';
    const pos = [x, y + (def.height || 2) * 0.5, z];
    if (!finitePos(pos)) return;
    this.mixer.play(S.death(size), { cat: boss ? 'boss' : 'death', pos, gain: boss ? 1 : Math.min(1, 0.6 + size * 0.1),
      ref: boss ? 55 : 5 + size * 4, max: boss ? 460 : 60 + size * 38, rolloff: boss ? 0.55 : 1,
      priority: boss ? 4 : 1 + size * 0.3, travel: true });
  }

  _custom([, n, code, name]) {
    if (typeof name !== 'string') return;
    const unit = this.ctx.units?.get?.(n);
    const def = unit?.def ?? unitDef(code), prof = def && profileFor(def);
    if (!unit || !prof) return;
    const key = name.toLowerCase();
    const row = CUSTOM.find(([pattern]) => pattern.test(key));
    if (!row || !this._gate(`custom:${n}:${key}`, 0.3)) return;
    const boss = prof.gait === 'boss';
    this.mixer.play(row[1](prof.size), { cat: boss ? 'boss' : 'unit',
      pos: [unit.x, unit.y + (def.height || 2) * 0.5, unit.z], gain: 0.85,
      ref: boss ? 45 : 5 + prof.size * 3.5, max: boss ? prof.range : prof.range * 1.5, rolloff: boss ? 0.6 : 1,
      priority: 1 + prof.size * 0.25, travel: true });
  }

  _wall([, id, stage, x, y, z]) {
    const before = this.walls.get(id);
    if (this.walls.size > 4000) this.walls.clear();
    this.walls.set(id, stage);
    if (before === stage || !this.mixer.ready()) return;
    const pos = [x + 0.5, y + 1.5, z + 0.5];
    if (!finitePos(pos)) return;
    const metal = METAL.has(this.kinds.get(id));
    if (stage >= 3) {
      const voice = this.mixer.play(S.wallCollapse(metal), { cat: 'structure', pos, gain: 1, ref: 16, max: 280, rolloff: 0.9, priority: 2.5, travel: true });
      // The game's structure bank adds nearby rubble under the fall.
      if (voice) this.ctx.sfx?.structureCrumble?.(pos, { n: 12, material: metal ? 'metal' : 'stone' });
    } else if (before === undefined ? stage > 0 : stage > before) {
      this.mixer.play(S.wallCrack(stage, metal), { cat: 'structure', pos, gain: 0.85, ref: 9, max: 130, priority: 1.2 + stage * 0.3, travel: true });
    } else if (before !== undefined && before < 3 && this._gate(`mend:${id}`, 0.8)) {
      this.mixer.play(S.wallMend(metal), { cat: 'structure', pos, gain: 0.6, ref: 6, max: 60, priority: 0.8 });
    }
  }

  _breach([, , , x, y, z]) {
    const pan = this.mixer.panOf([x, y, z]);
    if (this._gate('siren', 8)) {
      this.gates.set('klaxon', this.mixer.ctx.currentTime);
      this.mixer.play(S.siren(), { cat: 'alert', gain: 0.6, priority: 3.5, pan });
    } else if (this._gate('klaxon', 1.8)) {
      this.mixer.play(S.klaxon(false), { cat: 'alert', gain: 0.5, priority: 2.5, pan });
    }
  }

  _wave([, n, phase]) {
    if (phase === 'assault') {
      if (!this._gate(`wave:${n}:assault`, 5)) return;
      this.mixer.play(S.horn(n === 6 || n >= 12), { cat: 'alert', gain: 0.7, priority: 3.5 });
    } else if (phase === 'build' && n > 1) {
      if (!this._gate(`wave:${n}:build`, 5)) return;
      this.mixer.play(S.allClear(), { cat: 'alert', gain: 0.5, priority: 2 });
    }
  }

  _line([, n, state]) {
    const ready = !!this.mixer.ready();
    if (state === 'lost') {
      const known = this.lost.has(n) && ready && !this._gate(`lost:${n}`, 3);
      this.lost.add(n);
      if (!ready || known) return;
      this.lostAt = this.mixer.ctx.currentTime;
      this.gates.set(`lost:${n}`, this.lostAt);
      this.mixer.play(S.lineLost(), { cat: 'alert', gain: 0.7, priority: 4 });
    } else if (state === 'held') {
      if (!this.lost.delete(n) || !ready) return;
      this.mixer.play(S.lineRetaken(), { cat: 'alert', gain: 0.6, priority: 3 });
    } else if (state === 'contested') {
      if (!ready || this.mixer.ctx.currentTime - this.lostAt < 4 || !this._gate(`contest:${n}`, 12)) return;
      this.mixer.play(S.klaxon(true), { cat: 'alert', gain: 0.45, priority: 2.5 });
    }
  }

  _call([, id, x, y, z, , ms]) {
    const pos = [x, y, z], seconds = (Number(ms) || 0) / 1000;
    if (!finitePos(pos) || !(seconds > 0) || !this._gate(`call:${id}:${x}:${z}`, 0.5)) return;
    const far = { cat: 'whistle', ref: 40, max: 450, rolloff: 0.7, priority: 2.5 };
    if (id === 'airstrike' || id === 'napalm') this.mixer.play(S.jetApproach(seconds), { ...far, pos, gain: 0.85 });
    else if (id === 'lance' || id === 'emp') this.mixer.play(S.charge(seconds), { ...far, pos, gain: 0.85 });
    else if (id === 'resupply') this.mixer.play(S.chute(seconds), { ...far, ref: 15, max: 140, pos: [x, y + 8, z], gain: 0.6, priority: 1 });
    else if (id === 'sentry') {
      const fill = Math.min(seconds, 2.6);
      this.mixer.play(S.whistle(fill, 4), { ...far, ref: 25, max: 260, pos: [x, y + 2, z], gain: 0.75, delay: seconds - fill });
    }
  }

  onState(state) {
    if (!state) return;
    if (Array.isArray(state.structures)) {
      for (const row of state.structures) if (Array.isArray(row)) this.kinds.set(row[0], row[1]);
    }
    // A rematch starts with every line held: nothing of the last match is left to retake.
    if ((this.phase === 'victory' || this.phase === 'defeat') && state.phase === 'build' && state.wave === 0) this.lost.clear();
    if (Array.isArray(state.lines)) {
      for (const line of state.lines) if (line?.state === 'lost') this.lost.add(line.n);
    }
    const ready = !!this.mixer.ready();
    const phase = state.phase ?? null;
    if (phase !== this.phase) {
      if (ready && this.primed && (phase === 'victory' || phase === 'defeat')) {
        this.mixer.play(S.ending(phase === 'victory'), { cat: 'alert', gain: 0.65, priority: 5 });
      }
      this.phase = phase;
    }
    const boss = state.boss ?? null;
    // The airship brings its own music (audio/extras/airship.js).
    if (boss && !this.boss && boss.name !== 'EVENSONG' && ready && this.primed && this._gate('boss', 30)) {
      this.mixer.play(S.bossArrives(), { cat: 'alert', gain: 0.75, priority: 4.5 });
    }
    if (boss && Array.isArray(boss.parts)) {
      for (const part of boss.parts) {
        if (this.parts.get(part.id) === true && !part.alive && ready) {
          this.mixer.play(S.partBreak(6), { cat: 'alert', gain: 0.55, priority: 3 });
        }
        this.parts.set(part.id, !!part.alive);
      }
    } else if (!boss) this.parts.clear();
    this.boss = !!boss;
    this.primed = true;
  }

  dispose() {
    for (const id of [...this.flights.keys()]) this._land(id, true);
    this.gates.clear();
    this.walls.clear();
    this.kinds.clear();
    this.lost.clear();
    this.dead.clear();
    this.parts.clear();
  }
}
