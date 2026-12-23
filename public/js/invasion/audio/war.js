/**
 * Sound of the battlefield coming apart, from the same fx rows the visuals use:
 *
 *   ['war', key, stage, fire, x, y, z]   a rumble when a stage brings part of the piece down, and a
 *                                        crackling loop on the most audible burning pieces
 *   ['outpost_down', id, x, y, z]        the fabricator winding up, then collapsing with its main blast
 *
 * The server resends every damaged piece each 5 s. Only a stage not heard yet rumbles, and a late
 * joiner hears nothing of the damage done before it arrived.
 */
import { airCutoff, clamp, createPanner, distanceGain, finitePos, placePanner } from './mixer.js';
import * as S from './synth.js';
import { startLoop } from './bank.js';

export const FIRE_SLOTS = 3;
/** Seconds from outpost_down to the main blast (MAIN_BLAST_S in fx/outposts.js). */
export const OUTPOST_BLAST_S = 1.7;
const ASSIGN_S = 0.25;
const RELEASE_S = 0.9;
const SETTLE_S = 6.5;
/** A piece the server stopped reporting while the match runs belongs to an earlier match. */
const STALE_S = 22;
const PIECE_CAP = 128;

/** Level and reach of a fire of strength 1..3. */
export const fireMix = fire => ({ gain: 0.2 + fire * 0.12, ref: 4 + fire * 2.5, max: 32 + fire * 24 });

/**
 * What a stage sounds like: weight 0 nothing comes down, 1 part of the piece, 2 a collapse.
 * Reads the authored ops the way fx/wardamage.js weighs its dust.
 */
export function stageWeight(piece, stage) {
  const ops = piece?.stages?.[stage - 1]?.ops;
  if (!Array.isArray(ops)) return { weight: clamp(stage - 1, 0, 2), topple: false };
  let cut = false;
  for (const op of ops) {
    if (op?.[0] === 'topple') return { weight: 2, topple: true };
    if (op?.[0] === 'cut') cut = true;
  }
  return { weight: cut ? (stage >= 3 ? 2 : 1) : stage >= 3 ? 1 : 0, topple: false };
}

/** A loop of irregular snaps with the odd loud pop, or null where buffers cannot be created. */
function crackleBuffer(ctx, random) {
  if (typeof ctx.createBuffer !== 'function') return null;
  const rate = ctx.sampleRate || 48000, length = Math.floor(rate * 2.9);
  const buffer = ctx.createBuffer(1, length, rate);
  const data = buffer.getChannelData(0);
  for (let i = 0; ;) {
    i += 1 + Math.floor(-Math.log(1 - random() * 0.999) * rate / 38);
    if (i >= length) return buffer;
    const pop = random() < 0.07;
    const amp = pop ? 0.6 + random() * 0.4 : 0.06 + random() * random() * 0.4;
    const tau = rate * (pop ? 0.0025 + random() * 0.004 : 0.0004 + random() * 0.0016);
    const n = Math.min(length - i, Math.ceil(tau * 6));
    for (let j = 0; j < n; j++) data[i + j] += (random() * 2 - 1) * amp * Math.exp(-j / tau);
  }
}

const firePos = piece => [piece.x + 0.5, piece.y + 1.5, piece.z + 0.5];

export class WarSounds {
  /** `options.sectors` replaces the authored sector list (tests); by default it is loaded from shared/. */
  constructor(ctx, mixer, { sectors = null, random = Math.random } = {}) {
    this.ctx = ctx;
    this.mixer = mixer;
    this.random = random;
    this.pieces = new Map();
    this.outposts = new Map();
    this.authored = new Map();
    this.slots = [];
    this.releasing = [];
    this.generation = -1;
    this.crackle = null;
    this.clock = 0;
    this.acc = 0;
    this.settleUntil = null;
    this.wave = 0;
    this.phase = null;
    this.queued = 0;
    this.queuedAt = -Infinity;
    this.disposed = false;
    const learn = list => {
      for (const sector of list ?? []) {
        for (const piece of sector?.pieces ?? []) this.authored.set(`${sector.sector}:${piece.id}`, piece);
      }
    };
    this.loaded = sectors ? Promise.resolve(learn(sectors))
      : import('../../../../shared/invasion/wardamage/index.js')
        .then(module => { if (!this.disposed) learn(module.WAR_SECTORS); })
        .catch(() => {}); // without the authored ops a stage is weighed by its number
  }

  onFx(entry) {
    if (this.disposed) return;
    if (entry[0] === 'war') this._war(entry);
    else if (entry[0] === 'outpost_down') this._outpost(entry);
  }

  _war([, key, reported, strength, x, y, z]) {
    if (typeof key !== 'string' || !(reported >= 1) || !finitePos([x, y, z])) return;
    const stage = Math.min(3, Math.floor(reported)), fire = clamp(Math.floor(strength) || 0, 0, 3);
    const settling = this.settleUntil === null || this.clock < this.settleUntil;
    let piece = this.pieces.get(key), fresh;
    if (piece) {
      // A lower stage than we know is a new match on the same map.
      fresh = stage > piece.stage || (stage < piece.stage && !settling);
    } else {
      if (this.pieces.size >= PIECE_CAP) return;
      fresh = !settling;
      this.pieces.set(key, piece = {});
    }
    Object.assign(piece, { stage, fire, x, y, z, seen: this.clock });
    if (fresh) this._rumble(key, piece);
  }

  _rumble(key, piece) {
    if (!this.mixer.ready()) return;
    const { weight, topple } = stageWeight(this.authored.get(key), piece.stage);
    if (!weight) return;
    // Pieces that go at once (a wave starts, a line falls) rumble in sequence, like their dust.
    if (this.clock - this.queuedAt > 2.4) { this.queued = 0; this.queuedAt = this.clock; }
    const heavy = weight >= 2, pos = [piece.x + 0.5, piece.y, piece.z + 0.5];
    const voice = this.mixer.play(S.warRumble(weight, topple), { cat: 'structure', pos, gain: heavy ? 1 : 0.8,
      ref: heavy ? 30 : 18, max: heavy ? 430 : 260, rolloff: 0.8, priority: heavy ? 3 : 2,
      delay: Math.min(2.4, this.queued++ * 0.22), travel: true });
    if (voice && heavy && !topple) this.ctx.sfx?.structureCrumble?.(pos, { n: 14, material: 'stone' });
  }

  _outpost([, id, x, y, z]) {
    if (!finitePos([x, y, z])) return;
    const key = String(id), last = this.outposts.get(key);
    if (last && this.clock - last.at < 8 && Math.abs(last.x - x) < 1 && Math.abs(last.z - z) < 1) return;
    if (this.outposts.size > 64) this.outposts.clear();
    this.outposts.set(key, { at: this.clock, x, z });
    if (!this.mixer.ready()) return;
    const pos = [x + 0.5, y + 6, z + 0.5];
    this.mixer.play(S.outpostCharge(OUTPOST_BLAST_S), { cat: 'whistle', pos, gain: 0.85, ref: 32, max: 380,
      rolloff: 0.75, priority: 3, travel: true });
    this.mixer.play(S.outpostCollapse(), { cat: 'structure', pos, gain: 1, ref: 45, max: 520,
      rolloff: 0.7, priority: 4, delay: OUTPOST_BLAST_S, travel: true });
  }

  onState(state) {
    if (!state || this.disposed) return;
    const wave = state.wave || 0;
    if (this.settleUntil === null) {
      // Joining a match that is already running: the first resends describe old damage.
      this.settleUntil = wave > 1 || (wave === 1 && state.phase === 'assault') ? this.clock + SETTLE_S : this.clock;
    } else if (wave < this.wave && wave <= 1) {
      this.pieces.clear();
      this.outposts.clear();
    }
    this.wave = wave;
    this.phase = state.phase ?? null;
  }

  update(dt) {
    if (this.disposed) return;
    this.clock += dt;
    this.acc += dt;
    const ctx = this.mixer.ready();
    if (ctx) {
      if (this.generation !== this.mixer.generation) {
        // A new context or bus: the loops hang off the old one.
        this._freeAll();
        this.crackle = null;
        this.generation = this.mixer.generation;
      }
      for (let i = this.releasing.length - 1; i >= 0; i--) {
        if (ctx.currentTime <= this.releasing[i].until) continue;
        this._free(this.releasing[i]);
        this.releasing.splice(i, 1);
      }
    }
    if (this.acc < ASSIGN_S) return;
    const step = this.acc;
    this.acc = 0;
    const running = this.phase === 'build' || this.phase === 'assault';
    for (const [key, piece] of this.pieces) {
      if (!running) piece.seen += step;
      else if (this.clock - piece.seen > STALE_S) this.pieces.delete(key);
    }
    if (ctx) this._assign(ctx);
  }

  _assign(ctx) {
    const best = [];
    if (this.mixer.listener()) {
      for (const [key, piece] of this.pieces) {
        if (!(piece.fire >= 1)) continue;
        const mix = fireMix(piece.fire), d = this.mixer.distanceTo(firePos(piece));
        const gain = mix.gain * distanceGain(d, mix.ref, mix.max);
        if (gain < 0.01) continue;
        best.push({ key, piece, d, gain, score: gain * (this.slots.some(s => s.key === key) ? 1.25 : 1) });
      }
    }
    best.sort((a, b) => b.score - a.score);
    if (best.length > FIRE_SLOTS) best.length = FIRE_SLOTS;
    const now = ctx.currentTime;
    for (let i = this.slots.length - 1; i >= 0; i--) {
      const slot = this.slots[i];
      if (best.some(c => c.key === slot.key) && (slot.sample || !this.mixer.bank?.loop('fire'))) continue;
      this.slots.splice(i, 1);
      this._release(slot, now);
    }
    for (const c of best) {
      let slot = this.slots.find(s => s.key === c.key);
      if (!slot) {
        slot = this._build(ctx, c);
        if (!slot) continue;
        this.slots.push(slot);
      }
      slot.amp.gain.setTargetAtTime(c.gain * (slot.sample ? 0.65 : 1), now, 0.25);
      slot.air.frequency.setTargetAtTime(airCutoff(c.d), now, 0.2);
      if (slot.sample) slot.sample.playbackRate.setTargetAtTime(slot.rate + 0.055 * c.piece.fire, now, 0.5);
      else slot.low.frequency.setTargetAtTime(230 + 70 * c.piece.fire, now, 0.5);
      if (slot.panner) placePanner(slot.panner, firePos(c.piece), ctx, true);
    }
  }

  /** Roar (flickering low noise) and crackle (snaps) into one positioned gain. */
  _build(ctx, c) {
    const bus = this.mixer.outlet('ambience');
    if (!bus) return null;
    const amp = ctx.createGain();
    amp.gain.value = 0;
    const air = ctx.createBiquadFilter();
    air.type = 'lowpass'; air.frequency.value = airCutoff(c.d); air.Q.value = 0.5;
    const panner = createPanner(ctx, firePos(c.piece));
    amp.connect(air);
    if (panner) air.connect(panner).connect(bus); else air.connect(bus);

    const buffer = this.mixer.bank?.loop('fire');
    if (buffer) {
      const rate = 0.81 + this.random() * 0.17;
      const sample = startLoop(ctx, buffer, amp, rate + 0.055 * c.piece.fire, this.random());
      return { key: c.key, amp, air, panner, rate, sample, sources: [sample],
        nodes: [amp, air, sample, ...(panner ? [panner] : [])] };
    }
    this.crackle ??= crackleBuffer(ctx, this.random);
    const roar = ctx.createBufferSource();
    roar.buffer = this.mixer.noise; roar.loop = true;
    const low = ctx.createBiquadFilter();
    low.type = 'lowpass'; low.frequency.value = 230 + 70 * c.piece.fire; low.Q.value = 0.7;
    const roarGain = ctx.createGain();
    roarGain.gain.value = 0.3;
    roar.connect(low); low.connect(roarGain); roarGain.connect(amp);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 1.7 + this.random() * 2.4;
    const depth = ctx.createGain();
    depth.gain.value = 0.11;
    lfo.connect(depth); depth.connect(roarGain.gain);

    const snap = ctx.createBufferSource();
    snap.buffer = this.crackle ?? this.mixer.noise; snap.loop = true;
    snap.playbackRate.value = 0.88 + this.random() * 0.26;
    const high = ctx.createBiquadFilter();
    high.type = 'highpass'; high.frequency.value = 850; high.Q.value = 0.6;
    const snapGain = ctx.createGain();
    snapGain.gain.value = this.crackle ? 0.85 : 0.05;
    snap.connect(high); high.connect(snapGain); snapGain.connect(amp);

    const now = ctx.currentTime;
    roar.start(now, this.random() * 0.8); lfo.start(now); snap.start(now, this.random() * 0.8);
    return { key: c.key, amp, air, low, panner, sources: [roar, lfo, snap],
      nodes: [amp, air, roar, low, roarGain, lfo, depth, snap, high, snapGain, ...(panner ? [panner] : [])] };
  }

  _release(slot, now) {
    const p = slot.amp.gain;
    p.cancelScheduledValues(now);
    p.setTargetAtTime(0, now, 0.2);
    for (const source of slot.sources) { try { source.stop(now + RELEASE_S); } catch { /* closed */ } }
    slot.until = now + RELEASE_S + 0.1;
    this.releasing.push(slot);
    while (this.releasing.length > FIRE_SLOTS * 3) this._free(this.releasing.shift());
  }

  _free(slot) {
    for (const source of slot.sources) { try { source.stop(); } catch { /* closed */ } }
    for (const node of slot.nodes) { try { node.disconnect(); } catch { /* gone */ } }
  }

  _freeAll() {
    for (const slot of this.slots) this._free(slot);
    for (const slot of this.releasing) this._free(slot);
    this.slots.length = 0;
    this.releasing.length = 0;
  }

  dispose() {
    this.disposed = true;
    this._freeAll();
    this.pieces.clear();
    this.outposts.clear();
    this.authored.clear();
    this.crackle = null;
  }
}
