/**
 * The Choir's drone: a detuned minor chord through two vowel formants. It swells with the number
 * and size of the enemies around the listener, leans toward them in stereo, and gains a sub note
 * when the Cathedral is near. Built on first need, torn down after a few seconds of quiet.
 */
import { UNIT_STATE } from '../../../../shared/invasion/wire.js';
import { clamp } from './mixer.js';
import { startLoop } from './bank.js';
import { profileFor } from './profiles.js';

const CHORD = [[73.42, 0.22], [110, 0.18], [146.83, 0.15], [174.61, 0.12], [220, 0.08]];
const TICK_S = 0.1;
const QUIET_S = 4;
export const CHOIR_LEVEL = 0.17;

/** Pure: how loud the Choir sings for a listener at `ear`, and where from. */
export function choirLevel(units, ear) {
  const out = { intensity: 0, boss: 0, pos: null };
  if (!units || !ear) return out;
  let sum = 0, x = 0, y = 0, z = 0;
  for (const unit of units.values()) {
    if (!unit.present || unit.state === UNIT_STATE.DYING) continue;
    const prof = profileFor(unit.def);
    if (!prof) continue;
    const boss = prof.gait === 'boss';
    const range = boss ? 280 : 140 + prof.size * 12;
    const d = Math.hypot(unit.x - ear[0], unit.y - ear[1], unit.z - ear[2]);
    if (d >= range) continue;
    const near = (1 - d / range) ** 2;
    const w = (boss ? 16 : Math.pow(prof.size, 0.9)) * near;
    if (boss) out.boss = Math.max(out.boss, near);
    sum += w; x += unit.x * w; y += unit.y * w; z += unit.z * w;
  }
  if (sum > 0) {
    out.intensity = 1 - Math.exp(-sum / 7);
    out.pos = [x / sum, y / sum, z / sum];
  }
  return out;
}

export class ChoirDrone {
  constructor(mixer) {
    this.mixer = mixer;
    this.nodes = null;
    this.dead = [];
    this.generation = -1;
    this.acc = TICK_S;
    this.quiet = 0;
  }

  update(dt, units) {
    this.acc += dt;
    if (this.acc < TICK_S) return;
    const step = Math.min(this.acc, 1);
    this.acc = 0;
    const ctx = this.mixer.ready();
    if (!ctx) {
      if (this.nodes) { this._free(this.nodes); this.nodes = null; }
      return;
    }
    if (this.generation !== this.mixer.generation) {
      if (this.nodes) this._free(this.nodes);
      this.nodes = null;
      for (const set of this.dead) this._free(set);
      this.dead.length = 0;
      this.generation = this.mixer.generation;
    }
    const now = ctx.currentTime;
    for (let i = this.dead.length - 1; i >= 0; i--) {
      if (now <= this.dead[i].until) continue;
      this._free(this.dead[i]);
      this.dead.splice(i, 1);
    }
    const { intensity, boss, pos } = choirLevel(units, this.mixer.listener());
    const choir = this.mixer.bank?.loop('choir'), pedal = this.mixer.bank?.loop('pedal');
    if (this.nodes && (this.nodes.choir !== choir || this.nodes.pedal !== pedal)) {
      this._retire(now);
    }
    if (!this.nodes) {
      if (intensity < 0.02) return;
      this.nodes = this._build(ctx, choir, pedal);
      this.quiet = 0;
      if (!this.nodes) return;
    }
    const n = this.nodes;
    n.amp.gain.setTargetAtTime(CHOIR_LEVEL * Math.pow(intensity, 0.8), now, 0.9);
    n.low.frequency.setTargetAtTime(380 + 2100 * intensity, now, 0.9);
    n.ah?.gain.setTargetAtTime(0.25 + 0.75 * intensity, now, 0.9);
    n.oo?.gain.setTargetAtTime(1 - 0.6 * intensity, now, 0.9);
    for (const depth of n.detunes) depth.gain.setTargetAtTime(6 + 28 * intensity, now, 0.9);
    n.sub.gain.setTargetAtTime((pedal ? 0.4 : 0.16) * boss, now, 1.2);
    if (n.pan && pos) n.pan.pan.setTargetAtTime(clamp(this.mixer.panOf(pos) * 0.75, -1, 1), now, 0.5);
    this.quiet = intensity < 0.01 ? this.quiet + step : 0;
    if (this.quiet > QUIET_S) this._retire(now);
  }

  _retire(now) {
    const n = this.nodes;
    for (const g of [n.amp, n.sub]) g.gain.setTargetAtTime(0, now, 0.21);
    for (const source of n.sources) { try { source.stop(now + 1.2); } catch { /* closed */ } }
    n.until = now + 1.4;
    this.dead.push(n);
    this.nodes = null;
    this.quiet = 0;
  }

  _build(ctx, choir, pedal) {
    const bus = this.mixer.outlet('ambience');
    if (!bus) return null;
    const nodes = [], sources = [], detunes = [];
    const gain = (value, dest) => { const g = ctx.createGain(); g.gain.value = value; g.connect(dest); nodes.push(g); return g; };
    const filter = (type, f, q, dest) => {
      const b = ctx.createBiquadFilter();
      b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(dest); nodes.push(b);
      return b;
    };
    const osc = (type, f) => {
      const o = ctx.createOscillator();
      o.type = type; o.frequency.value = f; nodes.push(o); sources.push(o);
      o.start(ctx.currentTime);
      return o;
    };
    let pan = null, dest = bus;
    if (typeof ctx.createStereoPanner === 'function') {
      pan = ctx.createStereoPanner();
      pan.connect(bus); nodes.push(pan); dest = pan;
    }
    const amp = gain(0, dest);
    const low = filter('lowpass', 500, 0.7, amp);
    const sub = gain(0, dest);
    if (pedal) {
      const source = startLoop(ctx, pedal, sub);
      nodes.push(source); sources.push(source);
    } else osc('sine', 36.71).connect(sub);
    const set = { amp, low, sub, pan, detunes, nodes, sources, choir, pedal, until: 0 };
    if (choir) {
      const source = startLoop(ctx, choir, low);
      nodes.push(source); sources.push(source);
      return set;
    }
    const oo = gain(1, low), ah = gain(0.25, low), dry = gain(0.12, low);
    const ooBand = filter('bandpass', 430, 4, oo), ahBand = filter('bandpass', 860, 5, ah);
    const mix = ctx.createGain();
    mix.gain.value = 1;
    mix.connect(ooBand); mix.connect(ahBand); mix.connect(dry);
    nodes.push(mix);
    CHORD.forEach(([f, level], i) => {
      const voice = osc('sawtooth', f);
      voice.connect(gain(level, mix));
      const wobble = osc('sine', 0.07 + 0.041 * i);
      const depth = ctx.createGain();
      depth.gain.value = 6;
      wobble.connect(depth);
      depth.connect(voice.detune);
      nodes.push(depth);
      detunes.push(depth);
    });
    return { ...set, oo, ah };
  }

  _free(set) {
    for (const source of set.sources) { try { source.stop(); } catch { /* closed */ } }
    for (const node of set.nodes) { try { node.disconnect(); } catch { /* gone */ } }
  }

  dispose() {
    if (this.nodes) this._free(this.nodes);
    for (const set of this.dead) this._free(set);
    this.nodes = null;
    this.dead.length = 0;
  }
}
