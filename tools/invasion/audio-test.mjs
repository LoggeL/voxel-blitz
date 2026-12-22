// Invasion audio against a stubbed Web Audio graph (no sound is produced): unlock, routing into the
// engine bus, voice caps, distance, styles, telegraph timing, walls, alerts, loops, choir, dispose.
//   node tools/invasion/audio-test.mjs
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { create } from '../../public/js/invasion/audio.js';
import { InvasionBank, INVASION_AUDIO_URLS } from '../../public/js/invasion/audio/bank.js';
import { Kit, Mixer, CAPS, MAX_VOICES, distanceGain } from '../../public/js/invasion/audio/mixer.js';
import { UnitSounds, LOOP_SLOTS, stepOptions } from '../../public/js/invasion/audio/units.js';
import { ChoirDrone, choirLevel } from '../../public/js/invasion/audio/choir.js';
import { Cues } from '../../public/js/invasion/audio/cues.js';
import { WarSounds, FIRE_SLOTS, OUTPOST_BLAST_S } from '../../public/js/invasion/audio/war.js';
import { EXTRA_SOUNDS } from '../../public/js/invasion/audio/extras/index.js';
import { SHOTS } from '../../public/js/invasion/audio/synth.js';
import { PROFILES, profileFor } from '../../public/js/invasion/audio/profiles.js';
import { UNIT_DEFS, UNIT_IDS, unitCode, unitDef } from '../../shared/invasion/units/index.js';
import { UNIT_STATE } from '../../shared/invasion/wire.js';

// ---- strict Web Audio stub: rejects what a browser would reject
const finite = (v, what) => assert.ok(Number.isFinite(v), `${what} must be finite, got ${v}`);
class Param {
  constructor(owner, value = 0) { this.owner = owner; this.value = value; this.last = value; }
  _at(v, t) { finite(v, 'param value'); finite(t, 'param time'); assert.ok(t >= 0); this.last = v; this.time = t; return this; }
  setValueAtTime(v, t) { return this._at(v, t); }
  linearRampToValueAtTime(v, t) { return this._at(v, t); }
  exponentialRampToValueAtTime(v, t) { assert.ok(v > 0, `exponential ramp to ${v}`); return this._at(v, t); }
  setTargetAtTime(v, t, tau) { assert.ok(tau > 0); return this._at(v, t); }
  cancelScheduledValues(t) { finite(t, 'cancel time'); return this; }
}
class Node {
  constructor(ctx, kind) { this.ctx = ctx; this.kind = kind; this.outs = []; ctx.nodes.push(this); }
  connect(dest) {
    assert.ok(dest instanceof Node || dest instanceof Param, `${this.kind} connected to ${dest}`);
    this.outs.push(dest);
    return dest instanceof Node ? dest : undefined;
  }
  disconnect() { this.outs.length = 0; }
}
class Source extends Node {
  constructor(ctx, kind) { super(ctx, kind); this.startAt = null; this.stopAt = null; ctx.sources.push(this); }
  start(t = 0, offset = 0) { assert.equal(this.startAt, null, 'started twice'); finite(t, 'start'); finite(offset, 'offset'); assert.ok(t >= 0 && offset >= 0); this.startAt = t; this.offset = offset; }
  stop(t = this.ctx.currentTime) { if (this.startAt === null) throw new Error('InvalidStateError'); finite(t, 'stop'); this.stopAt = t; }
}
class Ctx {
  constructor(state = 'running') { this.state = state; this.currentTime = 1; this.sampleRate = 48000; this.nodes = []; this.sources = []; this.destination = new Node(this, 'destination'); }
  createGain() { const n = new Node(this, 'gain'); n.gain = new Param(n, 1); return n; }
  createBiquadFilter() { const n = new Node(this, 'biquad'); n.frequency = new Param(n, 350); n.Q = new Param(n, 1); return n; }
  createOscillator() { const n = new Source(this, 'osc'); n.frequency = new Param(n, 440); n.detune = new Param(n, 0); return n; }
  createBufferSource() { const n = new Source(this, 'noise'); n.playbackRate = new Param(n, 1); return n; }
  createBuffer(channels, length, rate) {
    const data = new Float32Array(length);
    return { duration: length / rate, getChannelData: () => data };
  }
  createStereoPanner() { const n = new Node(this, 'stereo'); n.pan = new Param(n, 0); return n; }
  createPanner() { const n = new Node(this, 'panner'); n.positionX = new Param(n); n.positionY = new Param(n); n.positionZ = new Param(n); return n; }
}
function makeEngine(state) {
  const ctx = new Ctx(state);
  return { ctx, bus: ctx.createGain(), noiseBuffer: { duration: 1 }, ear: [0, 0, 0], listenerPos() { return this.ear; } };
}
const reaches = (node, target, seen = new Set()) => {
  if (node === target) return true;
  if (seen.has(node)) return false;
  seen.add(node);
  return node.outs.some(out => reaches(out instanceof Param ? out.owner : out, target, seen));
};

let engine = makeEngine('suspended');
const sfxCalls = [];
const sfx = {
  objectiveAudio: () => ({ engine }),
  bulletWhiz: (...a) => sfxCalls.push(['whiz', ...a]),
  structureCrumble: (...a) => sfxCalls.push(['crumble', ...a]),
};
const units = new Map();
const ctx = { sfx, camera: null, units: { units, get: n => units.get(n) ?? null } };
const unit = (n, type, x, z, extra = {}) => {
  const def = unitDef(type);
  const u = { n, code: unitCode(type), def, x, y: 0, z, walk: 0, speed: 0, state: UNIT_STATE.MOVE, present: true, seed: 0.3, ...extra };
  units.set(n, u);
  return u;
};
const mixer = new Mixer({ getEngine: () => engine });
const cues = new Cues(ctx, mixer);
const tick = s => { engine.ctx.currentTime += s; mixer.prune(); };
const settle = () => tick(20);
const fx = (...entry) => cues.onFx(entry);
const playedBy = fn => { const before = mixer.stats.played; fn(); return mixer.stats.played - before; };
let n = 0;
const test = (name, fn) => { fn(); n++; };

test('every unit type has a sound profile', () => {
  for (const id of UNIT_IDS) assert.ok(PROFILES[id], `no profile for ${id}`);
  for (const def of UNIT_DEFS) assert.ok(profileFor(def).range > 0);
});

test('locked context: nothing is created or queued', () => {
  const before = engine.ctx.nodes.length;
  fx('shot', 1, 5, 1, 0, 20, 1, 0, 'bolt');
  fx('breach', 1, 'north', 5, 1, 5);
  fx('wave', 3, 'assault');
  fx('telegraph', 5, 0, 5, 4, 2000, 'mortar');
  cues.onState({ phase: 'assault', lines: [] });
  assert.equal(engine.ctx.nodes.length, before);
  assert.equal(mixer.stats.played, 0);
  assert.doesNotThrow(() => { const m = new Mixer({ getEngine: () => null }); assert.equal(m.play(() => {}, { cat: 'step' }), null); });
  engine.ctx.state = 'running';
});

test('each fx style has its own positional voice, routed only through the engine bus', () => {
  const signatures = new Set();
  for (const style of ['bolt', 'shell', 'rocket', 'arc', 'flame', 'mortar', 'beam']) {
    settle();
    let voice = null;
    const play = mixer.play.bind(mixer);
    mixer.play = (recipe, opts) => { const v = play(recipe, opts); if (opts.cat === 'weapon') voice = v; return v; };
    fx('shot', 900, 6, 2, -3, 300, 2, -3, style);
    mixer.play = play;
    assert.ok(voice, `${style} played`);
    const panner = voice.nodes.find(node => node.kind === 'panner');
    assert.deepEqual([panner.positionX.last, panner.positionY.last, panner.positionZ.last], [6, 2, -3]);
    for (const src of voice.sources) {
      assert.ok(reaches(src, engine.bus), `${style}: a source does not reach the bus`);
      assert.ok(src.stopAt > src.startAt, `${style}: a source never stops`);
    }
    signatures.add(JSON.stringify([voice.sources.map(s => s.kind).join(), voice.nodes.filter(x => x.kind === 'biquad').map(x => x.type)]));
  }
  assert.equal(signatures.size, 7);
  assert.equal(Object.keys(SHOTS).filter(k => ['bolt', 'shell', 'rocket', 'arc', 'flame', 'mortar', 'beam'].includes(k)).length, 7);
  const direct = engine.ctx.nodes.filter(node => node.outs.includes(engine.bus));
  assert.deepEqual(direct, [mixer.bus], 'master volume: only the submix touches engine.bus');
  assert.ok(!engine.ctx.nodes.some(node => node.outs.includes(engine.ctx.destination)));
});

test('distance: far fire is culled, gain falls monotonically', () => {
  settle();
  assert.equal(playedBy(() => fx('shot', 901, 2000, 0, 0, 2010, 0, 0, 'bolt')), 0);
  let last = Infinity;
  for (let d = 0; d <= 160; d += 5) { const g = distanceGain(d, 10, 150); assert.ok(g <= last); last = g; }
  assert.equal(distanceGain(150, 10, 150), 0);
});

test('a near miss asks the game for a bullet whiz', () => {
  settle();
  sfxCalls.length = 0;
  fx('shot', 902, -40, 1, 1, 40, 1, 1, 'bolt');
  assert.equal(sfxCalls.filter(c => c[0] === 'whiz').length, 1);
});

test('voice caps hold under a volley, and a near shot still gets through', () => {
  settle();
  for (let i = 0; i < 400; i++) fx('shot', 2000 + i, 90 + (i % 30), 2, 40, 90, 2, 300, 'shell');
  assert.equal(mixer.count('weapon'), CAPS.weapon);
  assert.equal(playedBy(() => fx('shot', 5000, 4, 1, 4, 4, 1, 300, 'shell')), 1);
  assert.equal(mixer.count('weapon'), CAPS.weapon);
  for (const cat of Object.keys(CAPS)) for (let i = 0; i < 40; i++) mixer.play(k => k.tone({}), { cat, gain: 0.5 + i / 100 });
  assert.ok(mixer.voices.length <= MAX_VOICES, `${mixer.voices.length} voices`);
  settle();
  assert.equal(mixer.voices.length, 0);
  assert.equal(mixer.fading.length, 0);
});

test('telegraph whistle ends on the impact', () => {
  for (const [style, ms] of [['mortar', 2200], ['shell', 2600], ['mortar', 5200], ['beam', 1500], ['stomp', 1200], ['bell', 1800]]) {
    settle();
    const t0 = engine.ctx.currentTime;
    fx('telegraph', 30, 0, 10, 5, ms, style);
    const voice = mixer.voices.at(-1);
    assert.equal(voice.cat, 'whistle');
    assert.ok(Math.abs(voice.end - (t0 + ms / 1000)) < 0.45, `${style} ${ms}: ends after ${(voice.end - t0).toFixed(2)} s`);
  }
  settle();
  fx('telegraph', 30, 0, 10, 5, 5200, 'mortar');
  assert.ok(mixer.voices.at(-1).start - engine.ctx.currentTime > 1.9, 'a long flight whistles only at its end');
});

test('walls crack per stage, collapse with rubble, and clink when repaired', () => {
  settle();
  sfxCalls.length = 0;
  cues.onState({ structures: [[7, 'steelwall', 1, 10, 0, 10, 0, 100, 100, 0]] });
  assert.equal(playedBy(() => fx('wall', 7, 1, 10, 0, 10)), 1);
  assert.equal(playedBy(() => fx('wall', 7, 1, 10, 0, 10)), 0);
  tick(1);
  assert.equal(playedBy(() => fx('wall', 7, 2, 10, 0, 10)), 1);
  tick(1);
  assert.equal(playedBy(() => fx('wall', 7, 1, 10, 0, 10)), 1);
  assert.equal(sfxCalls.length, 0);
  settle();
  assert.equal(playedBy(() => fx('wall', 7, 3, 10, 0, 10)), 1);
  assert.equal(mixer.voices.at(-1).cat, 'structure');
  assert.ok(mixer.voices.at(-1).end - engine.ctx.currentTime > 2, 'a collapse rumbles');
  assert.deepEqual(sfxCalls, [['crumble', [10.5, 1.5, 10.5], { n: 12, material: 'metal' }]]);
});

test('breach siren with cooldown, klaxon in between', () => {
  settle();
  assert.equal(playedBy(() => fx('breach', 2, 'north', 40, 0, 0)), 1);
  assert.ok(mixer.voices.at(-1).end - engine.ctx.currentTime > 3);
  tick(0.5);
  assert.equal(playedBy(() => fx('breach', 2, 'north', 44, 0, 0)), 0);
  tick(2);
  assert.equal(playedBy(() => fx('breach', 2, 'south', 48, 0, 0)), 1);
  assert.ok(mixer.voices.at(-1).end - engine.ctx.currentTime < 1);
  tick(9);
  assert.equal(playedBy(() => fx('breach', 2, 'south', 48, 0, 0)), 1);
});

test('wave horn, line lost, line retaken, victory and boss', () => {
  settle();
  assert.equal(playedBy(() => fx('wave', 1, 'build')), 0);
  assert.equal(playedBy(() => fx('wave', 3, 'assault')), 1);
  assert.equal(playedBy(() => fx('wave', 3, 'assault')), 0);
  settle();
  assert.equal(playedBy(() => fx('wave', 4, 'build')), 1);
  settle();
  assert.equal(playedBy(() => fx('line', 1, 'lost')), 1);
  assert.equal(playedBy(() => fx('line', 2, 'held')), 0, 'falling back is not a victory');
  settle();
  assert.equal(playedBy(() => fx('line', 1, 'held')), 1);
  settle();
  cues.onState({ phase: 'assault', boss: null });
  assert.equal(playedBy(() => cues.onState({ phase: 'assault', boss: { parts: [{ id: 'kneeFL', alive: true }] } })), 1);
  assert.equal(playedBy(() => cues.onState({ phase: 'assault', boss: { parts: [{ id: 'kneeFL', alive: false }] } })), 1);
  settle();
  assert.equal(playedBy(() => cues.onState({ phase: 'victory', boss: null })), 1);
  assert.equal(playedBy(() => cues.onState({ phase: 'victory', boss: null })), 0);
});

test('deaths, custom unit events and support calls', () => {
  settle();
  assert.equal(playedBy(() => fx('death', 11, unitCode('acolyte'), 10, 0, 5, 0)), 1);
  assert.equal(playedBy(() => fx('death', 11, unitCode('acolyte'), 10, 0, 5, 0)), 0);
  assert.equal(playedBy(() => fx('death', 12, unitCode('cathedral'), 320, 0, 0, 0)), 1);
  assert.equal(mixer.voices.at(-1).cat, 'boss');
  unit(77, 'ark', 30, 0);
  assert.equal(playedBy(() => fx('custom', 77, unitCode('ark'), 'spawn', 'acolyte')), 1);
  assert.equal(playedBy(() => fx('custom', 77, unitCode('ark'), 'part', 'engineL')), 1);
  assert.equal(playedBy(() => fx('custom', 77, unitCode('ark'), 'zzz')), 0);
  units.clear();
  for (const id of ['airstrike', 'lance', 'resupply', 'sentry']) {
    settle();
    assert.equal(playedBy(() => fx('call', id, 40, 0, 10, 0, 2500)), 1, id);
  }
  settle();
  assert.equal(playedBy(() => fx('boom', 30, 0, 0, 3, 'rocket')), 0, 'small blasts belong to the game');
  assert.equal(playedBy(() => fx('boom', 30, 0, 0, 12, 'lance')), 1);
  assert.doesNotThrow(() => { fx('shot', 1); fx('death', 99, 999); fx('telegraph'); fx('boom'); fx('call', 'x'); fx('wall', 1); fx('nope'); });
});

test('lobbed shells, rockets in flight, crushed terrain and collapsing houses', () => {
  settle();
  assert.equal(playedBy(() => fx('lob', 31, 40, 5, 0, 10, 0, 0, 2200, 'mortar')), 1);
  assert.equal(mixer.voices.at(-1).cat, 'weapon');
  assert.equal(playedBy(() => fx('missile', 32, 5, 50, 3, 0, 5, 1, 0, 26, 'rocket')), 1);
  const flight = cues.flights.get(5);
  assert.ok(flight && flight.sources.every(src => reaches(src, engine.bus)));
  cues.update(0.5);
  assert.ok(flight.pos[0] < 40, 'it flies toward its target');
  fx('mpos', 5, 20, 2, 0, -1, 0, 0);
  cues.update(0);
  assert.equal(flight.panner.positionX.last, 20);
  fx('mend', 5);
  assert.equal(cues.flights.size, 0);
  assert.ok(flight.sources.every(src => src.stopAt !== null));
  settle();
  assert.equal(playedBy(() => fx('crush', 12, 0, 3, 2)), 1);
  assert.equal(playedBy(() => fx('collapse', 30, 0, 3, 16)), 1);
  assert.equal(mixer.voices.at(-1).cat, 'structure');
});

test('footsteps follow distance walked and size; the boss carries 300 m', () => {
  settle();
  const sounds = new UnitSounds(mixer);
  const count = (type, x, metres) => {
    units.clear();
    const u = unit(1, type, x, 0, { walk: 0.01 });
    sounds.update(0.016, units);
    sounds.update(0.016, units);
    const seen = [];
    const play = mixer.play.bind(mixer);
    mixer.play = (recipe, opts) => { if (opts.cat === 'step' || (opts.cat === 'boss' && opts.priority === 3)) { const v = play(recipe, opts); if (v) seen.push(v); return v; } return null; };
    for (let w = 0; w < metres; w += 0.05) { u.walk += 0.05; engine.ctx.currentTime += 0.3; mixer.prune(); sounds.update(0.016, units); }
    mixer.play = play;
    sounds.track.clear();
    settle();
    return seen;
  };
  const acolyte = count('acolyte', 6, 9);
  assert.ok(acolyte.length >= 9 && acolyte.length <= 10, `${acolyte.length} acolyte steps`);
  assert.ok(count('mite', 6, 9).length > acolyte.length * 2);
  assert.equal(count('acolyte', 200, 9).length, 0);
  assert.equal(count('moth', 6, 9).length, 0, 'flyers have no feet');
  const boss = count('cathedral', 300, 7);
  assert.ok(boss.length >= 2, 'boss footfalls at 300 m');
  assert.ok(boss[0].gain > 0.25, `boss gain at 300 m: ${boss[0].gain}`);
  const u = unit(3, 'cathedral', 300, 0);
  const t0 = engine.ctx.currentTime;
  const v = mixer.play(k => k.tone({}), stepOptions(u, profileFor(u.def)));
  assert.ok(Math.abs(v.start - t0 - 300 / 343) < 0.06, 'sound arrives at the speed of sound');
});

test('state changes voice melee and jumps', () => {
  settle();
  const sounds = new UnitSounds(mixer);
  units.clear();
  const u = unit(5, 'scythe', 8, 0);
  sounds.update(0.016, units);
  u.state = UNIT_STATE.ATTACK;
  assert.equal(playedBy(() => sounds.update(0.016, units)), 1);
  assert.equal(playedBy(() => sounds.update(0.016, units)), 0);
  u.state = UNIT_STATE.MOVE;
  assert.equal(playedBy(() => sounds.update(0.016, units)), 0);
  sounds.dispose();
});

test('servo loops are capped, go to the nearest machines and are released', () => {
  settle();
  const sounds = new UnitSounds(mixer);
  units.clear();
  for (let i = 0; i < 120; i++) unit(100 + i, 'sexton', 5 + i, 0, { speed: 2.6 });
  sounds.update(0.2, units);
  sounds.update(0.2, units);
  assert.equal(sounds.slots.length, LOOP_SLOTS);
  assert.ok(sounds.slots.every(slot => slot.n < 100 + LOOP_SLOTS + 2), 'nearest first');
  assert.ok(sounds.slots.every(slot => slot.sources.every(src => reaches(src, engine.bus))));
  const old = sounds.slots.flatMap(slot => slot.sources);
  units.clear();
  sounds.update(0.2, units);
  assert.equal(sounds.slots.length, 0);
  assert.ok(old.every(src => src.stopAt !== null));
  tick(3);
  sounds.update(0.2, units);
  assert.equal(sounds.releasing.length, 0);
  sounds.dispose();
});

test('the choir swells with number and size, and falls silent again', () => {
  const at = (type, count, d) => {
    const m = new Map();
    for (let i = 0; i < count; i++) m.set(i, { n: i, def: unitDef(type), x: d, y: 0, z: i * 0.1, present: true, state: 1 });
    return choirLevel(m, [0, 0, 0]);
  };
  assert.equal(at('acolyte', 0, 20).intensity, 0);
  assert.ok(at('acolyte', 4, 30).intensity < at('acolyte', 40, 30).intensity);
  assert.ok(at('acolyte', 4, 30).intensity < at('abbot', 4, 30).intensity);
  assert.ok(at('acolyte', 10, 30).intensity > at('acolyte', 10, 110).intensity);
  assert.ok(at('cathedral', 1, 90).boss > 0);
  assert.ok(at('cathedral', 1, 90).intensity < 1);
  settle();
  const drone = new ChoirDrone(mixer);
  units.clear();
  for (let i = 0; i < 3; i++) unit(i, 'acolyte', 40, i);
  drone.update(0.2, units);
  const few = drone.nodes.amp.gain.last;
  assert.ok(few > 0 && reaches(drone.nodes.sources[0], engine.bus));
  for (let i = 3; i < 90; i++) unit(i, i % 5 ? 'acolyte' : 'stilt', 25, i * 0.2);
  drone.update(0.2, units);
  assert.ok(drone.nodes.amp.gain.last > few);
  const sources = drone.nodes.sources;
  units.clear();
  for (let i = 0; i < 8; i++) { drone.update(1, units); tick(1); }
  assert.equal(drone.nodes, null);
  assert.ok(sources.every(src => src.stopAt !== null));
  drone.dispose();
});

test('stomps boom at any radius; lobs and missiles have their own launch', () => {
  settle();
  assert.equal(playedBy(() => fx('boom', 10, 0, 0, 2.6, 'stomp')), 1);
  assert.equal(mixer.voices.at(-1).cat, 'boom');
  assert.equal(playedBy(() => fx('boom', 10.5, 0, 0, 2.6, 'stomp')), 0, 'one boom per spot');
  assert.equal(playedBy(() => fx('boom', 60, 0, 0, 10, 'stomp')), 1);
  assert.equal(mixer.voices.at(-1).cat, 'boss');
  const sourcesOf = entry => { settle(); assert.equal(playedBy(() => fx(...entry)), 1, entry[0]); return mixer.voices.at(-1).sources.length; };
  assert.ok(sourcesOf(['lob', 41, 20, 5, 0, 10, 0, 0, 2200, 'mortar']) > sourcesOf(['shot', 42, 20, 5, 0, 300, 5, 0, 'mortar']));
  assert.ok(sourcesOf(['missile', 43, 61, 20, 5, 0, 10, 0, 0, 26, 'rocket']) > sourcesOf(['shot', 44, 20, 5, 0, 300, 5, 0, 'rocket']));
  fx('mend', 61);
});

test('war damage rumbles once per collapsing stage, silent for a late joiner', () => {
  settle();
  const sectors = [{ sector: 't', pieces: [{ id: 'tower', stages: [
    { ops: [['erode', 0.1]] }, { ops: [['cut', [0, 0, 0, 1, 1, 1]]] }, { ops: [['topple', 'west']] },
  ] }] }];
  const war = new WarSounds(ctx, mixer, { sectors });
  war.onState({ wave: 0, phase: 'build' });
  const report = (stage, fire = 1) => playedBy(() => war.onFx(['war', 't:tower', stage, fire, 30, 4, 0]));
  assert.equal(report(1), 0, 'erosion brings nothing down');
  assert.equal(report(2), 1);
  assert.equal(mixer.voices.at(-1).cat, 'structure');
  assert.equal(report(2), 0, 'resends are silent');
  settle();
  assert.equal(report(3), 1);
  assert.ok(mixer.voices.at(-1).end - engine.ctx.currentTime > 3.5, 'a topple creaks, falls and lands');
  assert.ok(mixer.voices.at(-1).sources.every(src => reaches(src, engine.bus)));
  const late = new WarSounds(ctx, mixer, { sectors });
  late.onState({ wave: 7, phase: 'assault' });
  assert.equal(playedBy(() => late.onFx(['war', 't:tower', 3, 2, 30, 4, 0])), 0);
  war.dispose();
  late.dispose();
});

test('fires crackle on the nearest burning pieces, capped, and stop when they are out', () => {
  settle();
  const war = new WarSounds(ctx, mixer, { sectors: [] });
  war.onState({ wave: 0, phase: 'build' });
  war.onFx(['war', 't:cold', 1, 0, 5, 0, 0]);
  war.onFx(['war', 't:far', 1, 3, 900, 0, 0]);
  war.update(0.3);
  assert.equal(war.slots.length, 0);
  for (let i = 0; i < 8; i++) war.onFx(['war', `t:f${i}`, 1, 2, 8 + i * 6, 0, 0]);
  war.update(0.3);
  assert.equal(war.slots.length, FIRE_SLOTS);
  assert.deepEqual(war.slots.map(s => s.key).sort(), ['t:f0', 't:f1', 't:f2']);
  assert.ok(war.slots.every(s => s.sources.every(src => reaches(src, engine.bus))));
  const loops = war.slots.flatMap(s => s.sources);
  assert.ok(loops.every(src => src.stopAt === null));
  for (let i = 0; i < 8; i++) war.onFx(['war', `t:f${i}`, 1, 0, 8 + i * 6, 0, 0]);
  war.update(0.3);
  assert.equal(war.slots.length, 0);
  assert.ok(loops.every(src => src.stopAt !== null));
  tick(3);
  war.update(0.3);
  assert.equal(war.releasing.length, 0);
  war.onFx(['war', 't:f0', 1, 3, 8, 0, 0]);
  war.update(0.3);
  const last = war.slots.flatMap(s => s.sources);
  war.dispose();
  assert.ok(last.length > 0 && last.every(src => src.stopAt !== null));
});

test('outpost_down winds up and collapses with the main blast', () => {
  settle();
  const war = new WarSounds(ctx, mixer, { sectors: [] });
  const t0 = engine.ctx.currentTime;
  assert.equal(playedBy(() => war.onFx(['outpost_down', 'o1', 34.3, 0, 0])), 2);
  const [charge, collapse] = mixer.voices.slice(-2);
  assert.deepEqual([charge.cat, collapse.cat], ['whistle', 'structure']);
  assert.ok(Math.abs(collapse.start - charge.start - OUTPOST_BLAST_S) < 0.05);
  assert.ok(charge.start - t0 < 0.3 && collapse.end - t0 > 4);
  assert.equal(playedBy(() => war.onFx(['outpost_down', 'o1', 34.3, 0, 0])), 0);
  war.dispose();
  settle();
});

test('a new AudioContext rebinds the submix', () => {
  const old = mixer.bus, generation = mixer.generation;
  engine = makeEngine('running');
  assert.ok(mixer.ready());
  assert.notEqual(mixer.bus, old);
  assert.equal(mixer.generation, generation + 1);
  assert.equal(old.outs.length, 0);
  assert.ok(mixer.bus.outs.includes(engine.bus));
});

test('the module runs a frame loop through the client hooks and disposes clean', () => {
  engine = makeEngine('running');
  units.clear();
  const mod = create(ctx);
  for (let i = 0; i < 120; i++) unit(i, UNIT_IDS[i % UNIT_IDS.length], 8 + i * 0.7, i % 9, { speed: 3 });
  for (let f = 0; f < 240; f++) {
    for (const u of units.values()) { u.walk += 0.06; if (f % 40 === u.n % 40) u.state = f % 10; }
    mod.onEvent(['shot', f % 120, 10, 2, 3, 2, 1, 0, ['bolt', 'shell', 'rocket', 'arc', 'flame', 'mortar', 'beam'][f % 7]]);
    if (f % 30 === 0) mod.onEvent(['telegraph', 15, 0, 3, 5, 1800, 'mortar']);
    if (f % 25 === 0) mod.onEvent(['wall', f, 1 + (f / 25) % 3 | 0, 12, 0, 4]);
    if (f % 50 === 0) mod.onEvent(['war', 'x:p', 1 + f / 100 | 0, 2, 12, 0, 4]);
    if (f === 200) mod.onEvent(['outpost_down', 'o9', 20, 0, 5]);
    mod.onState({ phase: 'assault', lines: [] });
    mod.update(1 / 60);
    engine.ctx.currentTime += 1 / 60;
  }
  const live = engine.ctx.sources.filter(src => src.stopAt === null || src.stopAt > engine.ctx.currentTime);
  assert.ok(live.length > 0 && live.length < 700, `${live.length} live sources`);
  mod.dispose();
  assert.ok(engine.ctx.sources.every(src => src.stopAt !== null && src.stopAt <= engine.ctx.currentTime), 'every source is stopped');
  assert.ok(!engine.ctx.nodes.some(node => node.outs.includes(engine.bus)), 'nothing left on the engine bus');
  const nodes = engine.ctx.nodes.length;
  mod.onEvent(['breach', 1, 'north', 0, 0, 0]);
  mod.update(0.2);
  assert.equal(engine.ctx.nodes.length, nodes);
});

test('Invasion manifest and provenance cover the shipped mono Opus bank within 6.5 MB and 100 MiB decoded', () => {
  const dir = new URL('../../public/assets/audio/invasion/', import.meta.url);
  const files = readdirSync(dir);
  const oggs = files.filter(f => f.endsWith('.ogg')).sort();
  assert.deepEqual([...INVASION_AUDIO_URLS].sort(), oggs.map(f => `/assets/audio/invasion/${f}`));
  const index = JSON.parse(readFileSync(new URL('sources.json', dir)));
  assert.deepEqual(Object.keys(index.files).sort(), oggs);
  const frames = oggs.reduce((n, file) => n + Math.round(index.files[file].seconds * 48000), 0);
  assert.ok(frames * Float32Array.BYTES_PER_ELEMENT <= 100 * 1024 ** 2);
  assert.ok(files.reduce((n, file) => n + statSync(new URL(file, dir)).size, 0) <= 6_500_000);
  for (const file of oggs) {
    const data = readFileSync(new URL(file, dir)), header = data.indexOf('OpusHead');
    assert.ok(header > 0 && data[header + 9] === 1 && data.readUInt32LE(header + 12) === 48000, file);
    const take = index.files[file];
    assert.equal(createHash('sha256').update(data).digest('hex'), take.sha256, file);
    assert.ok(take.peak4x <= -1 && take.onsetMs < 5, file);
    if (file.startsWith('loop-')) assert.ok(take.seam <= take.step99, file);
    for (const key of take.sources) {
      const credits = index.sources[key]?.credits;
      assert.ok(credits?.length && credits.every(c => c.license === 'CC0 1.0'), file + ' ' + key);
    }
  }
});

// A full, silent extra bank. The loader still gives all the original takes priority.
{
  const { ctx: ac, noiseBuffer, bus } = makeEngine('running'), bank = new InvasionBank();
  const index = JSON.parse(readFileSync(new URL('../../public/assets/audio/invasion/sources.json', import.meta.url)));
  const files = Object.keys(index.files), requested = [];
  const play = (name, ...args) => {
    const k = new Kit(ac, noiseBuffer, bus, 1, () => 0.37, bank);
    EXTRA_SOUNDS[name](...args)(k);
    assert.ok(k.sources.length && k.sources.every(s => reaches(s, bus)), name);
    return k;
  };
  const approx = (x, y) => assert.ok(Math.abs(x - y) < 1e-6, `${x} != ${y}`);
  const fetchTake = async url => {
    const file = url.split('/').pop();
    requested.push(file);
    return { ok: true, arrayBuffer: async () => file };
  };
  ac.decodeAudioData = async file => ({ file, duration: index.files[file].seconds });
  const loading = bank.load(ac, fetchTake);
  assert.ok(play('berthaShot').sources.every(s => !s.buffer?.file));
  await loading;
  test('extras wait for base takes, and every new file has verified recorded layers', () => {
    const split = files.indexOf('bertha-shot-1.ogg');
    assert.ok(split >= 180);
    assert.deepEqual(requested.slice(0, split).sort(), files.slice(0, split).sort());
    assert.deepEqual(requested.slice(split).sort(), files.slice(split).sort());
    for (const f of files.slice(split)) assert.ok(index.files[f].sources.length, f);
  });
  test('warnings land on the game clock, with an independent tail where needed', () => {
    for (const [name, s] of [['callsBellFall', 0.23], ['callsTrain', 9.6], ['airshipDying', 10],
      ['berthaClods', 0.4], ['airshipFall', 0.21],
      ['strider_boil', 3.2], ['contraptionsWinch', 0.25], ['relicsWell', 1.65], ['litanyDeflate', 0.87]]) {
      const k = play(name, s), [src] = k.sources;
      assert.ok(src.buffer?.file, name);
      approx(k.end - k.t0, s);
      approx(src.offset + s * src.playbackRate.value, src.buffer.duration);
    }
    for (const [name, args, marker, end] of [['berthaPass', [0.35, 1.2], 2.15, 1.2],
      ['berthaPass', [3.1, 4.4], 2.15, 4.4], ['berthaLay', [1.5], 3, 1.84],
      ['airshipCrash', [0.7], 1.9, 4.79], ['strider_pour', [0.95], 1.5, 2.04]]) {
      const k = play(name, ...args), [src] = k.sources;
      approx(src.playbackRate.time - k.t0, args[0]);
      approx(src.offset + args[0] * src.playbackRate.value, marker);
      approx(k.end - k.t0, end);
    }
  });
  test('fixed takes and keyed parts stay in tune and keep the original bar times', () => {
    for (let rank = 1; rank <= 5; rank++) {
      const [s] = play('overkillRank', rank).sources;
      assert.equal(s.buffer.file, `overkill-rank-${rank}.ogg`);
      assert.equal(s.playbackRate.value, 1);
    }
    for (const [i, step] of [0, 0, 3, 0, 5, 3].entries()) {
      approx(play('overkillPipe', i).sources[0].playbackRate.value, 2 ** (step / 12));
      const ratio = [1, 1.25, 1.5, 1.6818, 2, 2.5][i], notes = play('relicsNote', ratio, i).sources;
      approx(notes[0].playbackRate.value, ratio);
      assert.equal(notes.length, i === 5 ? 3 : 1);
    }
    for (let v = 0; v < 3; v++) {
      const full = play('airshipVerse', v, 0), flat = play('airshipVerse', v, 1);
      assert.equal(full.sources.length, 25);
      full.sources.forEach((s, i) => {
        approx(flat.sources[i].playbackRate.value, 0.91 * s.playbackRate.value);
        approx(flat.sources[i].startAt, s.startAt);
      });
      approx(full.sources[12].startAt - full.t0, 3 * 1.9);
    }
  });
  const slim = new InvasionBank({ whole: false }), before = requested.length;
  await slim.load(ac, fetchTake);
  test('a phone loads the base bank only', () => {
    assert.equal(requested.length - before, files.indexOf('bertha-shot-1.ogg'));
    assert.equal(slim.take('bertha-shot', () => 0) ?? null, null);
  });
  slim.clear();
  bank.clear();
  ac.decodeAudioData = async file => {
    if (file === 'airship-solo-1.ogg' || file === 'overkill-rank-4.ogg') throw new Error('bad take');
    return { file, duration: index.files[file].seconds };
  };
  await bank.load(ac, fetchTake);
  test('missing stops and specific ranks fall back in full', () => {
    for (const k of [play('airshipVerse', 1, 0.2), play('overkillRank', 4)]) {
      assert.ok(k.sources.some(s => s.kind === 'osc') && k.sources.every(s => !s.buffer?.file));
    }
    assert.equal(play('overkillRank', 3).sources[0].buffer.file, 'overkill-rank-3.ogg');
  });
  bank.clear();
}

// Exercise the actual ctx.sound path with late, missing and corrupt files. No network or playback.
{
  engine = makeEngine('suspended');
  units.clear();
  const previous = globalThis.fetch, requested = [];
  globalThis.fetch = async url => {
    requested.push(url);
    return { ok: !url.includes('/siren-'), arrayBuffer: async () => url };
  };
  engine.ctx.decodeAudioData = async url => {
    if (url.includes('/weld-')) throw new Error('bad Opus');
    return { url, duration: 2 };
  };
  const mod = create(ctx);
  try {
    mod.update(0.1);
    assert.equal(requested.length, 0);
    engine.ctx.state = 'running';
    const sound = (name, ...args) => ctx.sound(name, null, { args, cat: 'weapon' });
    const synth = v => v.sources.some(s => s.kind === 'osc' || s.buffer === engine.noiseBuffer);
    assert.ok(synth(sound('snapBy', 1)));
    unit(1, 'cathedral', 5, 0);
    mod.onEvent(['war', 't:fire', 1, 2, 4, 0, 0]);
    mod.onEvent(['missile', 2, 5, 8, 3, 0, 5, 1, 0, 26, 'rocket']);
    mod.update(0.25);
    const pending = engine.ctx.sources.filter(s => s.stopAt === null);
    assert.ok(pending.length && pending.every(s => !s.buffer?.url));
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(requested.sort(), [...INVASION_AUDIO_URLS].sort());
    test('decoded takes rotate and respect durations, failed slots still synthesize', () => {
      const a = sound('snapBy', 1), b = sound('snapBy', 1);
      assert.ok(!synth(a) && reaches(a.sources[0], engine.bus));
      assert.notEqual(a.sources[0].buffer.url, b.sources[0].buffer.url);
      const v = sound('whistle', 0.8, 6);
      assert.ok(!synth(v) && Math.abs(v.end - v.start - 0.8) < 1e-6);
      assert.match(sound('shotFor', 'bolt', 1).sources[0].buffer.url, /shot-bolt-/);
      assert.ok(synth(sound('siren')) && synth(sound('weld')));
      mod.update(0.25);
      assert.ok(pending.every(s => s.stopAt !== null), 'procedural loops retire after decode');
      for (const kind of ['servo', 'fire', 'choir', 'pedal', 'flight']) {
        assert.ok(engine.ctx.sources.some(s => s.loop && s.buffer?.url?.includes(`/loop-${kind}-`) && reaches(s, engine.bus)), kind);
      }
    });
  } finally {
    globalThis.fetch = previous;
    mod.dispose();
  }
  assert.ok(engine.ctx.sources.every(s => s.stopAt !== null));
}

console.log(`invasion audio: ${n} checks ok`);
