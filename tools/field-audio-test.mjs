// The procedural Conquest field sounds (audio/field-cues.js, supply-audio.js) on
// a recording mock AudioContext: nothing is played. Patrol boat outboards with
// the bank decoded, every one-shot and loop ending in the master bus (volume),
// range culls and budgets, the flak, the rain take, and the supply detector.
import assert from 'node:assert/strict';
import { installGlobals } from './lib/install-globals.mjs';
import { FIELD_CUES, FIELD_LOOPS, RAIN_BED, createRainStream, renderRainSamples } from '../public/js/audio/field-cues.js';
import { SUPPLY_AUDIO, SupplyAudio } from '../public/js/audio/supply-audio.js';
import { ConquestSoundscape } from '../public/js/audio/conquest-soundscape.js';

// The mock refuses what a real AudioContext throws on: non-finite values, an exponential ramp to zero,
// a negative time, a second start and a stop before start.
const finite = (...values) => values.forEach(value => assert.ok(Number.isFinite(value), `non-finite audio value ${value}`));
const timed = (value, time = 0) => { finite(value, time); assert.ok(time >= 0, `negative audio time ${time}`); };
class Param {
  constructor(value = 0) { this._value = value; this.targets = []; this.ramps = []; }
  get value() { return this._value; }
  set value(value) { finite(value); this._value = value; }
  setValueAtTime(value, time) { timed(value, time); this._value = value; }
  linearRampToValueAtTime(value, time) { timed(value, time); this.ramps.push(value); }
  exponentialRampToValueAtTime(value, time) { timed(value, time); assert.notEqual(value, 0, 'exponential ramp to zero'); }
  setTargetAtTime(value, time, constant) { timed(value, time); timed(constant); this.targets.push(value); }
  setValueCurveAtTime() {}
  cancelScheduledValues(time) { timed(0, time); }
}
class Node {
  constructor(ctx, kind) {
    this.kind = kind; this.connections = []; this.starts = 0;
    for (const key of ['gain', 'frequency', 'Q', 'detune', 'delayTime', 'playbackRate', 'pan', 'positionX', 'positionY', 'positionZ',
      'threshold', 'knee', 'ratio', 'attack', 'release']) this[key] = new Param(key === 'gain' || key === 'playbackRate' ? 1 : 0);
    ctx.nodes.push(this);
  }
  connect(target) { this.connections.push(target); return target; }
  disconnect() {}
  start(time = 0) { timed(0, time); assert.equal(this.starts, 0, 'a source starts once'); this.starts++; }
  stop(time = 0) { timed(0, time); assert.equal(this.starts, 1, 'stop before start'); }
}
class Ctx {
  static last = null;
  constructor() {
    this.nodes = []; this.currentTime = 1; this.state = 'running'; this.sampleRate = 8000; this.listener = {};
    for (const key of ['positionX', 'positionY', 'positionZ', 'forwardX', 'forwardY', 'forwardZ', 'upX', 'upY', 'upZ']) this.listener[key] = new Param();
    this.destination = new Node(this, 'destination');
    Ctx.last = this;
  }
  createBuffer(channels, length) { const data = new Float32Array(length); return { duration: length / this.sampleRate, getChannelData: () => data }; }
  decodeAudioData() { return Promise.resolve({ duration: 2 }); }
  addEventListener() {} removeEventListener() {}
  async close() { this.state = 'closed'; }
}
for (const [method, kind] of Object.entries({ createGain: 'gain', createOscillator: 'oscillator', createBufferSource: 'source',
  createBiquadFilter: 'filter', createPanner: 'panner', createStereoPanner: 'stereo', createWaveShaper: 'shaper',
  createDynamicsCompressor: 'compressor', createConvolver: 'convolver', createDelay: 'delay' })) {
  Ctx.prototype[method] = function () { return new Node(this, kind); };
}

const restore = installGlobals({ window: { AudioContext: Ctx } });
const { sfx } = await import('../public/js/audio/sfx.js');
const { CONQUEST_SAMPLE_MANIFEST } = await import('../public/js/audio/conquest-bank.js');
sfx.setMasterVolume(0);
sfx.vehicleLoop('warm', [0, 0, 0], 'walker', {});
const ctx = Ctx.last;
const bank = await sfx.loadConquestBank(CONQUEST_SAMPLE_MANIFEST, async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }));
assert.ok(bank.loaded > 0 && bank.failed === 0, 'bank stub decoded');
sfx.stopVehicleLoops();
sfx.setListener({ pos: [0, 2, 0], fwd: [0, 0, -1] });
const engine = sfx.conquestAudio().engine;
const bus = engine.bus;
assert.equal(bus.gain.value, 1, 'the summing bus stays at unity ahead of the limiter');
assert.equal(engine.masterGain.gain.value, 0, 'the post-limiter master gain follows the volume setting');

const reaches = (node, target, seen = new Set()) => node === target
  || (!!node?.connections && !seen.has(node) && (seen.add(node), node.connections.some(next => reaches(next, target, seen))));
const fresh = call => { const from = ctx.nodes.length; const result = call(); return Object.assign(ctx.nodes.slice(from), { result }); };
const sources = nodes => nodes.filter(node => (node.kind === 'source' || node.kind === 'oscillator') && node.starts);
const audible = (nodes, label) => {
  // LFOs drive parameters rather than the signal path, so at least one source must reach the bus.
  assert.ok(sources(nodes).some(node => reaches(node, bus)), `${label} plays into the master bus`);
  assert.ok(!nodes.some(node => node.connections.includes(ctx.destination)), `${label} never bypasses the master bus`);
};
const panners = nodes => nodes.filter(node => node.kind === 'panner').length;

// --- Patrol boat: its own outboards (it used to be silent once the bank had decoded: zero layer gains).
{
  const nodes = fresh(() => sfx.vehicleLoop('boat', [0, 0, -12], 'boat', { speed: 0, occupied: true }));
  audible(nodes, 'boat');
  assert.equal(sources(nodes).filter(node => node.kind === 'source' && node.buffer?.duration === 2).length, 0, 'no bank take stands in');
  const voiceGain = nodes.find(node => node.kind === 'gain' && node.gain.ramps.some(value => value > 0.05));
  assert.ok(voiceGain, 'the voice ramps to an audible level');
  const port = nodes.find(node => node.kind === 'oscillator');
  assert.equal(fresh(() => sfx.vehicleLoop('boat', [0, 0, -14], 'boat', { speed: 20, occupied: true })).length, 0, 'the loop refreshes');
  assert.ok(port.frequency.targets.at(-1) > port.frequency.targets[0] * 2.5, 'revs climb with speed');
  assert.equal(panners(fresh(() => sfx.vehicleLoop('own', [0, 0, -1], 'boat', { speed: 5, self: true }))), 0, 'the crew hears it in the head');
  assert.ok(sources(fresh(() => sfx.vehicleLoop('jeep', [0, 0, -12], 'jeep', { speed: 8 }))).length >= 4, 'bank hulls are unchanged');
  sfx.stopVehicleLoops();
}

// --- One-shots: all into the bus, culled past their range, budgeted.
for (const kind of Object.keys(FIELD_CUES)) {
  ctx.currentTime += 6;
  audible(fresh(() => sfx.fieldCue(kind, [0, 2, -20], { seconds: 2, size: 1, water: true })), kind);
  assert.equal(fresh(() => sfx.fieldCue(kind, [0, 2, -(FIELD_CUES[kind].range + 5)])).length, 0, `${kind} is culled`);
}
ctx.currentTime += 6;
let shots = 0;
for (let i = 0; i < 10; i++) shots += fresh(() => sfx.fieldCue('flak_shot', [0, 2, -30])).some(node => node.kind === 'panner') ? 1 : 0;
assert.equal(shots, FIELD_CUES.flak_shot.budget, 'a stream of shots is budgeted');
assert.equal(panners(fresh(() => sfx.fieldCue('flak_shot', [0, 2, -1], { self: true }))), 0, 'the own gun is in the head and unbudgeted');
assert.equal(fresh(() => sfx.fieldCue('no_such_cue')).length, 0);
assert.equal(sfx.fieldCue('crate_placed', [Number.NaN, 0, 0]), false, 'a broken position never reaches a panner');
assert.equal(sfx.airRaidSiren('broken', [0, Number.POSITIVE_INFINITY, 0]), false);
ctx.currentTime += 6;
{
  const nodes = fresh(() => sfx.explosion([0, 20, -60], 'seed', { vehicleWeapon: 'flak35' }));
  audible(nodes, 'flak burst');
  assert.ok(!nodes.some(node => node.kind === 'source' && node.buffer?.duration === 2), 'no autocannon take for a flak burst');
}
ctx.currentTime += 6;
audible(fresh(() => sfx.vehicleHatch([0, 1, -5], { enter: true }, 'boat')), 'boat boarding');

// --- Loops: siren (with its map-wide share) and flood roar.
ctx.currentTime += 6;
const siren = fresh(() => sfx.airRaidSiren('dam', [0, 30, -100], { carry: true }));
audible(siren, 'siren');
assert.equal(panners(siren), 1, 'one positional wail, one in the head');
assert.equal(fresh(() => sfx.airRaidSiren('dam', [0, 30, -100], { carry: true })).length, 0, 'per-frame calls do not stack');
ctx.currentTime += 1;
assert.equal(fresh(() => sfx.airRaidSiren('dam', [0, 30, -100], { carry: true })).length, 0, 'refreshed, not rebuilt');
audible(fresh(() => sfx.floodRoar('front', [0, 23, -50], 1)), 'flood');
assert.equal(sfx.floodRoar('far', [0, 23, -(FIELD_LOOPS.flood.range + 5)], 1), false);
sfx.stopVehicleCues();

// --- Rain: a deterministic, seamless, quiet generated take, used by the soundscape instead of the river loop.
{
  const take = renderRainSamples(8000), again = renderRainSamples(8000);
  assert.equal(take.length, Math.round(8000 * RAIN_BED.seconds));
  assert.deepEqual(take.slice(0, 200), again.slice(0, 200));
  const rms = Math.sqrt(take.reduce((sum, v) => sum + v * v, 0) / take.length);
  assert.ok(rms > 0.06 && rms <= RAIN_BED.rms + 1e-3 && take.every(v => Math.abs(v) <= 0.9), `rain rms ${rms}`);
  const stream = createRainStream(ctx);
  assert.equal(fresh(() => {}).length, 0);
  const playing = fresh(() => stream.play()).filter(node => node.kind === 'source');
  assert.ok(playing.length === 2 && playing.every(node => node.loop && node.starts === 1 && reaches(node, stream.source)));
  stream.pause();
  stream.dispose();
  const streamed = [];
  let rains = 0;
  const fake = () => ({ source: ctx.createGain(), play: () => Promise.resolve(), pause() {}, dispose() {} });
  const scape = new ConquestSoundscape({ audio: sfx.conquestAudio(), createStream: (c, url) => { streamed.push(url); return fake(); },
    createRain: () => { rains++; return fake(); } });
  scape.setWeather({ from: 'storm', to: 'storm', blend: 1, rain: 1 });
  const camera = { position: { x: 384, y: 30, z: 384 } };
  scape.update(0.1, camera);
  scape.update(0.1, camera);
  assert.equal(rains, 1, 'one generated rain bed');
  assert.equal(new Set(streamed).size, streamed.length, 'the river loop is not played a second time as rain');
  const nest = scape.sites.plan.flags.find(flag => scape.sites.birds.includes(flag.id));
  const contact = { kind: 'projectileExplode', type: 'quarry', x: nest.x, y: 30, z: nest.z };
  scape.handleEvent({ ...contact, expired: true });
  assert.ok(scape.combat === 0 && scape.calm[nest.id] === 1,
    'a dissolving pressure ring neither raises battle ambience nor scares birds');
  scape.handleEvent(contact);
  assert.ok(scape.combat > 0 && scape.calm[nest.id] === 0, 'nearby QUARRY impacts still disturb the birds');
  scape.dispose();
}

// --- Supply: read from the authoritative own state.
{
  const calls = [];
  let now = 0;
  const supply = new SupplyAudio({ fieldCue: (kind, pos) => calls.push([kind, pos]) }, { now: () => now });
  const take = () => calls.splice(0).map(([kind]) => kind);
  const rules = { bandage: true };
  supply.update({ rules: { bandage: false }, active: true, progress: 0.9 });
  assert.deepEqual(take(), [], 'the classic medkit is not a bandage');
  for (const progress of [0, 0.1, 0.3, 0.3, 0.6, 0.8, 0.99]) supply.update({ rules, active: true, progress });
  supply.update({ rules, active: false, progress: 0 });
  assert.deepEqual(take(), ['bandage_wrapper', 'bandage_wrap', 'bandage_wrap', 'bandage_wrap']);

  const row = (extra = {}) => ({ id: 'me', team: 'alpha', state: 'alive', deaths: 0, x: 10, y: 5, z: 10,
    reserve: [30, 0], grenades: [1], medkit: { remaining: 2 }, ...extra });
  supply.sync(row());
  supply.sync(row({ medkit: { remaining: 1 } }));
  assert.deepEqual(take(), ['bandage_clip'], 'a spent bandage');
  const match = { conquest: { crates: [['c1', 'x', 0, 0, 11, 5, 10, 0, 100, 0]] } };
  supply.sync(row({ medkit: { remaining: 1 }, reserve: [60, 0] }), { match });
  assert.equal(calls[0][0], 'resupply');
  assert.ok(Math.abs(calls[0][1][0] - 11) < 1e-9, 'heard at the crate in reach');
  take();
  supply.sync(row({ medkit: { remaining: 1 }, reserve: [90, 0] }), { match });
  assert.deepEqual(take(), [], 'rate limited');
  now += SUPPLY_AUDIO.resupplyEvery + 0.1;
  supply.sync(row({ medkit: { remaining: 1 }, reserve: [120, 0] }), { events: [{ kind: 'ammo_pouch', id: 'me' }] });
  assert.deepEqual(take(), [], 'the pouch has its own sound');
  now += SUPPLY_AUDIO.resupplyEvery + 0.1;
  supply.sync(row({ state: 'dead', deaths: 1, reserve: [0, 0] }));
  supply.sync(row({ deaths: 1, reserve: [200, 0] }));
  assert.deepEqual(take(), [], 'a respawn is not a resupply');
  supply.sync(row({ deaths: 1, reserve: [200, 0], grenades: [2] }));
  assert.deepEqual(calls.splice(0), [['resupply', null]], 'an aura grant with nothing in reach is in the head');

  // A bandage handed back is medical, never ammunition: heard at a medical crate only.
  const both = { conquest: { crates: [['c1', 'x', 0, 0, 11, 5, 10, 0, 100, 0], ['c2', 'y', 0, 1, 9, 5, 10, 0, 100, 0]] } };
  const next = extra => row({ deaths: 1, reserve: [200, 0], grenades: [2], ...extra });
  now += SUPPLY_AUDIO.resupplyEvery + 0.1;
  supply.sync(next({ medkit: { remaining: 3 } }), { match: both });
  assert.equal(calls[0][0], 'bandage_restock');
  assert.ok(Math.abs(calls[0][1][0] - 9) < 1e-9, 'at the medical crate');
  take();
  // ADRENALINE (a bandage and a grenade for an own kill) is silent; an FPV drone handed back is not.
  now += SUPPLY_AUDIO.resupplyEvery + 0.1;
  supply.sync(next({ medkit: { remaining: 4 }, grenades: [3] }), { events: [{ kind: 'kill', killer: 'me', victim: 'them' }] });
  assert.deepEqual(take(), [], 'a kill reward is not a supply');
  supply.sync(next({ medkit: { remaining: 4 }, grenades: [3], cqf: 0 }));
  supply.sync(next({ medkit: { remaining: 4 }, grenades: [3], cqf: 1 }));
  assert.deepEqual(take(), ['resupply'], 'a drone handed back');
  // Outside a live round nothing is a supply, nor is the refill of a rematch.
  now += SUPPLY_AUDIO.resupplyEvery + 0.1;
  supply.sync(next({ medkit: { remaining: 4 }, grenades: [3] }), { match: { phase: 'post' } });
  supply.sync(next({ medkit: { remaining: 4 }, grenades: [9] }), { match: { phase: 'live' } });
  assert.deepEqual(take(), [], 'a rematch refill is silent');
}

await sfx.dispose();
restore();
console.log('Field audio checks passed (mock AudioContext; nothing auditioned).');
