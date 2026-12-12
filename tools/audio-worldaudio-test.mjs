// Snapshot and listener transitions for world audio. Check the scheduled
// targets on a tiny graph, with no speakers, network, timers or full game.
import assert from 'node:assert/strict';
import { MC_WATER, MC_STONE } from '../shared/world/blocks.js';
import { MapSoundscape } from '../public/js/audio/map-soundscape.js';
import { ConquestSoundscape, soundscapeTargets } from '../public/js/audio/conquest-soundscape.js';
import { createObjectiveCues } from '../public/js/audio/objective-cues.js';
import { fieldTake } from '../public/js/audio/field-cues.js';
import { SupplyAudio } from '../public/js/audio/supply-audio.js';

function param() {
  function set(value) { assert.ok(Number.isFinite(value)); this.value = value; }
  return { value: 1, setTargetAtTime: set, setValueAtTime: set, linearRampToValueAtTime: set,
    exponentialRampToValueAtTime: set, cancelScheduledValues() {} };
}
function node() {
  return { gain: param(), frequency: param(), playbackRate: param(), pan: param(), Q: param(),
    connect(to) { this.to = to; return to; }, disconnect() { this.to = null; },
    start(time) { this.startAt = time; }, stop() { this.stopped = true; } };
}
function audio() {
  const sources = [];
  const ctx = { state: 'running', currentTime: 0, createGain: node, createOscillator: node,
    createBiquadFilter: node, createStereoPanner: node,
    createBuffer(channels, length) { const data = new Float32Array(length); return { getChannelData: () => data }; },
    createBufferSource() { const n = node(); sources.push(n); return n; } };
  const engine = { ctx, bus: node(), noiseBuffer: {}, listenerPos: () => [0, 0, 0] };
  return { engine, sources, getBuffer: slot => ({ slot, duration: 2 }), pick: group => group + '.1' };
}
function stream() {
  return { source: node(), play() { this.playing = true; }, pause() { this.playing = false; },
    dispose() { this.released = true; } };
}
const view = { position: { x: 0, y: 3, z: 0 }, matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] } };

{
  const { engine, sources } = audio();
  const { ctx } = engine;
  let roof = false;
  const getBlock = (x, y) => roof && y === 2 ? MC_STONE : (x > 0 && y === 1 ? MC_WATER : 0);
  engine.sampleAcoustics = () => ({ enclosure: roof ? 1 : 0 });
  const scene = new MapSoundscape({ engine, mapId: 'waterworld', getBlock, createStream: stream });
  ctx.state = 'suspended';
  scene.update(0.1, view);
  assert.equal(scene.beds.size, 0, 'no downloads before unlock');
  ctx.state = 'running';
  scene.update(0.1, view);
  const river = scene.beds.get('river');
  const shore = river.level;
  assert.ok(river.stream.playing && river.side > 0 && scene.air.to === engine.bus);
  roof = true;
  ctx.currentTime += 0.3;
  scene.update(0.1, view);
  assert.ok(river.level < shore && river.side === 0, 'solid floor hides the water below');
  assert.ok(scene.cover.frequency.value < 2000 && scene.air.gain.value < 0.6, 'sheltered');
  roof = false;
  engine.listenerUnderwater = true;
  scene.update(0.01, view);
  assert.ok(scene.cover.frequency.value < 500 && scene.air.gain.value < 0.4, 'water overrides the probe interval');
  engine.listenerUnderwater = false;
  scene.update(0.01, view);
  assert.ok(scene.cover.frequency.value > 10000 && scene.air.gain.value === 1, 'surfaced');
  assert.equal(scene.beds.size, 1);
  assert.equal(sources.length, 2, 'one diffuse stereo layer');
  ctx.state = 'closed';
  scene.dispose();
  assert.ok(river.stream.released && sources.every(s => s.stopped && !s.to));
  assert.equal(scene.beds.size, 0);
}

{
  const bank = audio();
  const { ctx } = bank.engine;
  const scene = new ConquestSoundscape({ audio: bank, createStream: stream, random: () => 0.5 });
  scene.update(0.1, view);
  assert.ok(scene.artillery([343, 3, 0]));
  const [delayed] = scene.shots;
  assert.ok(delayed.pan.pan.value > 0);
  ctx.currentTime += 0.25;
  scene.update(0.1, { ...view, matrixWorld: { elements: [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1] } });
  assert.ok(delayed.pan.pan.value < 0 && delayed.source.startAt === 1, 'listener turned before the delayed cue arrived');
  bank.getBuffer = () => null;
  assert.ok(scene.thunder({ pos: [0, 3, 686], distance: 686 }), 'rolling thunder also works while the bank loads');
  const roll = bank.sources.at(-1), samples = roll.buffer.getChannelData(0);
  assert.equal(roll.startAt, 2.25, 'roll follows the flash by 2 seconds');
  assert.ok(samples.every(n => Math.abs(n) < 1) && samples.some(n => n > 0.06));
  assert.ok(samples[0] === 0 && samples.at(-1) === 0, 'quiet roll boundaries');
  ctx.state = 'closed';
  scene.dispose();
  assert.ok(delayed.source.stopped && roll.stopped && !scene.oneShots && !scene.artillery([343, 3, 0]));
  const aircraft = soundscapeTargets({ pos: [392, 150, 272] });
  assert.equal(aircraft.river.gain + aircraft.rapids.gain, 0, 'the ford is below audible range');
  assert.equal(soundscapeTargets({ pos: [232, 30, 248], rain: 1 }).birdsFarm.gain, 0, 'birds quiet during the storm');
}

{
  const bank = audio(), calls = [];
  let now = 0;
  const cues = createObjectiveCues({ audioContext: bank.engine, bank, fetchImpl: null, now: () => now,
    announcer: { play: id => calls.push(id) } });
  const self = { state: 'alive', x: 232, z: 248 };
  const zone = control => ({ mode: 'conquest', phase: 'live', conquest: { flags: [['A', control, 'bravo', 'neutralizing', 1, 0]] } });
  cues.syncMatch(zone(-95), 'alpha', self);
  const tick = bank.sources.at(-1), first = tick.playbackRate.value;
  cues.syncMatch(zone(-2), 'alpha', self);
  assert.ok(tick.loop && tick.playbackRate.value > first, 'tick accelerates towards neutral');
  cues.syncMatch(zone(-1), 'alpha', { ...self, cq: [0, 1, 1] });
  assert.ok(tick.stopped && !cues.capturing, 'a downed player has left the capture');
  cues.handleEvent({ kind: 'flag_captured', flag: 'A', team: 'alpha' }, 'alpha');
  cues.handleEvent({ kind: 'sector_captured', team: 'alpha' }, 'alpha');
  assert.deepEqual(cues.played, ['captured'], 'one chord for a simultaneous capture');
  const end = { mode: 'conquest', phase: 'post', winner: 'alpha' };
  const event = { kind: 'match_end', winner: 'alpha' };
  cues.handleEvent(event, 'alpha');
  now += 700;
  cues.syncMatch(end, 'alpha');
  cues.syncMatch(zone(-95), 'alpha', null);
  cues.syncMatch(end, 'alpha');
  now += 700;
  cues.handleEvent(event, 'alpha');
  assert.equal(calls.filter(id => id === 'victory').length, 2, 'one spoken result in either delivery order');
  assert.equal(cues.played.filter(id => id === 'victory').length, 2);
  cues.dispose();
}

{
  const heard = [], sfx = { fieldCue: (...args) => heard.push(args) };
  const classic = new SupplyAudio(sfx, { classic: true });
  const row = (n, remaining = 1) => ({ id: 'a', team: 'alpha', state: 'alive', x: 1, y: 2, z: 3,
    medkit: { remaining }, reserve: [n] });
  classic.sync(row(10));
  classic.update({ active: true, progress: 0 });
  classic.update({ active: true, progress: 0.34 });
  classic.sync(row(20, 0));
  classic.sync({ ...row(30), deaths: 1 });
  assert.deepEqual(heard.map(([id]) => id), ['medkit_open', 'bandage_wrap', 'bandage_clip']);
  const mapMeta = { conquest: { flags: [{ id: 'A', cache: { x: 1, y: 2, z: 3 } }] } };
  for (const [owner, attackers, pos] of [['bravo', 0, null], ['alpha', 1, null], ['alpha', 0, [1, 2.5, 3]]]) {
    const supply = new SupplyAudio(sfx);
    const match = { phase: 'live', conquest: { flags: [['A', 100, owner, 'idle', attackers, 1]] } };
    supply.sync(row(1), { match, mapMeta });
    supply.sync(row(2), { match, mapMeta });
    assert.deepEqual(heard.at(-1), ['resupply', pos], 'only a friendly active cache can be the source');
  }
  assert.equal(fieldTake('bridge_down', { water: false }), null);
  assert.equal(fieldTake('bridge_down', { water: true })[0], 'cq.wade.splash.1');
  assert.notEqual(fieldTake('powerup', { type: 'armor' })[0], fieldTake('powerup', { type: 'ammo' })[0]);
}
console.log('World audio: map beds, listener transitions, weather, delayed panning, objectives and supply passed.');
