import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { installGlobals } from './lib/install-globals.mjs';
import { Scene } from '../public/js/vendor/three.module.js';
import { AvatarRoster } from '../public/js/avatar/avatar-roster.js';
import { AIR, GRASS, MC_LAVA, MC_WATER, METAL, WOOD } from '../shared/world/blocks.js';
import { FootstepCadence, FootstepVariations, footstepSurfaceAt, inLava, WaterCadence } from '../public/js/audio/footsteps.js';
import { PanicBreathCadence } from '../public/js/audio/panic-breath.js';
import { painSampleChoice, reactionRate, PAIN_SAMPLE_SLOTS } from '../public/js/audio/pain-moans.js';
import { BUILTIN_SAMPLE_MANIFEST } from '../public/js/audio/samples.js';
import { sfx } from '../public/js/audio/sfx.js';

// A raised smooth surface and two materials in one carved block.
const slope = (_, y) => y === 3 ? GRASS : AIR;
slope.groundField = () => ({ topY: () => 3, surfaceY: () => 4.7 });
const player = { x: .25, y: 4.7, z: .25 };
assert.equal(footstepSurfaceAt(slope, player), 'grass');
assert.equal(footstepSurfaceAt(slope, { ...player, y: 4.1 }), 'stone', 'ignore unrelated support below a gap');
const stair = () => METAL;
stair.shapeAt = () => ({ res: 2, cells: [AIR, AIR, WOOD, METAL, AIR, AIR, AIR, AIR] });
assert.equal(footstepSurfaceAt(stair, player), 'wood');
assert.equal(footstepSurfaceAt(stair, player, { x: .75, z: .25 }), 'metal');
const steps = new FootstepVariations();
const available = id => !id.endsWith('.2');
const draw = () => steps.next('wood', null, () => 0, available).slot;
assert.deepEqual([draw(), draw(), draw()].map(slot => slot.at(-1)), ['1', '3', '1']);
assert.equal(steps.next('wood', null, () => 0, () => false).slot, undefined);
assert.equal(new Set(Array.from({ length: 3 }, () => steps.next('metal', null, () => 0).slot)).size, 3);

for (const fps of [30, 60, 144]) {
  const feet = new FootstepCadence();
  const wet = { grounded: true, speed: 2.4, swimming: true };
  const frame = motion => feet.update(1 / fps, motion);
  frame({ grounded: false, verticalVelocity: -9 });
  assert.equal(frame(wet), 0);
  assert.equal(feet.water.event, 'splash');
  assert.equal(feet.landing, 0);
  let contacts = 0;
  for (let i = 0; i < fps * 2; i++) {
    assert.equal(frame(wet), 0);
    if (!feet.water) continue;
    assert.equal(feet.water.event, 'wade');
    assert.ok(feet.planted, 'wading follows the grounded boot');
    contacts++;
  }
  assert.ok(contacts >= 3 && contacts <= 5, 'wading cadence follows the same gait at ' + fps + ' fps');
  for (let i = 0; i < fps; i++) {
    frame({ ...wet, crouch: true });
    assert.equal(feet.water, null);
  }
  feet.reset();
  frame(wet);
  assert.equal(feet.water, null, 'spawning in water never replays a fall');
}
const water = new WaterCadence();
const stroke = (swimPhase, speed = 2) => water.update(.1, { speed, swimPhase, swimming: true, grounded: false });
assert.equal(stroke(1.5), null);
assert.equal(stroke(1.6).event, 'swim');
assert.equal(stroke(1.7), null);
assert.equal(stroke(3), null);
assert.equal(stroke(4.8, 0), null, 'floating at rest');
water.update(.1, { grounded: false, verticalVelocity: -12 });
assert.equal(water.update(1, { swimming: true }), null);
assert.equal(stroke(5), null, 'no late splash after a stalled tab');
assert.equal(inLava(() => MC_LAVA, player), true);
assert.equal(inLava(() => MC_WATER, player), false);

// Exercise the live remote pose with fresh snapshots and a delayed grounded bit.
const restoreDocument = installGlobals({ document: { createElement: () => ({ getContext: () =>
  new Proxy({}, { get: (object, key) => object[key] ?? (() => {}) }) }) } });
const contacts = [];
let block = MC_WATER, frame = 0;
const roster = new AvatarRoster({ scene: new Scene(), getBlock: () => block,
  footstep: () => contacts.push('step'), landing: (_, intensity) => contacts.push(intensity),
  waterMovement: (_, cue) => contacts.push(cue.event) });
try {
  const row = { id: 'guest', name: 'Guest', x: 4, y: 8, z: 3, yaw: 0, pitch: 0, weapon: 0,
    state: 'alive', grounded: false, swimming: false, moveSpeed: 0 };
  function run(frames, opts, dy = 0) {
    Object.assign(row, opts);
    for (let i = 0; i < frames; i++) {
      row.y += dy;
      roster.sync(new Map([[row.id, { ...row }]]), 1 / 60, frame++ * 1000 / 60);
    }
  }
  run(10, {}, -.12);
  run(2, {});
  run(5, { grounded: true });
  assert.equal(contacts.length, 1, 'one positional landing without needing horizontal speed');
  assert.ok(contacts.pop() > .4);
  run(10, { grounded: false }, -.12);
  run(120, { swimming: true, moveSpeed: 3.8 });
  run(120, { grounded: true });
  assert.equal(contacts.shift(), 'splash');
  assert.ok(contacts.filter(event => event === 'swim').length >= 2);
  assert.ok(contacts.filter(event => event === 'wade').length >= 4);
  assert.ok(contacts.every(event => event === 'swim' || event === 'wade'), 'no second splash or dry contact');
  contacts.length = 0;
  block = MC_LAVA;
  run(120, {});
  run(10, { swimming: false, grounded: false, moveSpeed: 0 }, -.12);
  run(30, { vehicleId: 'seat' });
  run(40, { vehicleId: null, grounded: true });
  assert.deepEqual(contacts, [], 'no water sounds in lava and no stale landing after leaving a seat');
} finally {
  roster.dispose();
  restoreDocument();
}

const panic = new PanicBreathCadence();
assert.equal(panic.update(1, 0), null);
assert.equal(panic.update(1, 300).event, 'inhale');
assert.equal(panic.update(1, 5000), null, 'a long pause never queues a breath');
assert.equal(panic.update(1, 5300).event, 'inhale');
assert.equal(panic.update(1, 5900).event, 'exhale');
assert.equal(panic.update(1, 6000, { holding: true }), null);
assert.equal(panic.update(1, 7000), null);
assert.equal(panic.update(1, 0), null);
assert.equal(reactionRate(null), 1);
assert.equal(reactionRate(22), reactionRate('22'));
assert.notEqual(reactionRate(22), reactionRate(23));
assert.equal(painSampleChoice(.2, 0, id => id.endsWith('.3')).slot, 'human.pain.light.3');
assert.equal(painSampleChoice(.6, 0, id => id.includes('light')), null, 'fallback stays in the correct severity tier');

// Tie the measured decode to the exact shipped bytes, without requiring the raw generation archive.
for (const bank of ['footstep', 'pain']) {
  const file = new URL('../public/assets/audio/elevenlabs-' + bank + '-sources.json', import.meta.url);
  const { selections } = JSON.parse(readFileSync(file, 'utf8'));
  assert.equal(new Set(selections.map(take => take.slot)).size, bank === 'footstep' ? 21 : 9);
  for (const { slot, output, output_sha256, final_metrics: m, tier } of selections) {
    assert.equal('public' + BUILTIN_SAMPLE_MANIFEST[slot], output);
    const bytes = readFileSync(new URL('../' + output, import.meta.url));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), output_sha256, slot);
    assert.ok(m.onset_seconds_2pct_peak < .01 && m.last_20ms_rms < .001, slot);
    assert.equal(m.clipping_samples_at_0_999, 0, slot);
    assert.ok(m.duration_seconds <= ({ light: .35, medium: .5, heavy: .7 }[tier] ?? .33), slot);
  }
}

// Track actual sample starts and releases through the facade and voice pool.
const started = [];
class Voice {
  constructor() {
    for (const key of ['gain', 'frequency', 'Q', 'playbackRate', 'threshold', 'knee', 'ratio',
      'attack', 'release', 'delayTime', 'positionX', 'positionY', 'positionZ']) {
      this[key] = { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {},
        exponentialRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} };
    }
  }
  start() { started.push(this); }
  stop() { this.stopped = true; }
  connect(node) { return node; }
  disconnect() {}
}
class AudioContext {
  state = 'running';
  currentTime = 0;
  sampleRate = 48000;
  destination = {};
  createBuffer(_, length) { return { getChannelData: () => new Float32Array(length) }; }
  async decodeAudioData(bytes) { return { url: new TextDecoder().decode(bytes), duration: .4 }; }
  async close() { this.state = 'closed'; }
}
for (const kind of ['Gain', 'BufferSource', 'BiquadFilter', 'DynamicsCompressor', 'Delay', 'Panner', 'Oscillator']) {
  AudioContext.prototype['create' + kind] = () => new Voice();
}
const restore = installGlobals({ window: { AudioContext } });
try {
  assert.ok(await sfx.unlock());
  const { engine } = sfx.objectiveAudio();
  const manifest = Object.fromEntries(PAIN_SAMPLE_SLOTS.map(slot => [slot, BUILTIN_SAMPLE_MANIFEST[slot]]));
  const result = await sfx.loadSamples(manifest, async url => ({ ok: true, arrayBuffer: async () => new TextEncoder().encode(url) }));
  assert.equal(result.loaded, 9);
  const vocals = () => started.filter(voice => voice.buffer?.url);
  for (const damage of [0, -1, NaN, undefined]) sfx.pain({ damage, local: true });
  assert.equal(vocals().length, 0);
  for (let i = 0; i < 5; i++) {
    engine.ctx.currentTime = i * .1;
    sfx.pain({ damage: 5, local: true });
    sfx.pain({ damage: 20, victim: 12, pos: [1, 0, 0] });
  }
  assert.equal(vocals().length, 2, 'one reaction per victim during a burst');
  assert.match(vocals()[0].buffer.url, /pain-light/);
  assert.match(vocals()[1].buffer.url, /pain-medium/);
  sfx.pain({ damage: 10, victim: 13, pos: [2, 0, 0] });
  sfx.pain({ lethal: true, victim: 13, pos: [2, 0, 0] });
  assert.ok(vocals()[2].stopped, 'a simultaneous death replaces its injury');
  sfx.deathSelf();
  sfx.deathSelf();
  assert.equal(vocals().length, 5);
  assert.match(vocals().at(-1).buffer.url, /pain-heavy/);
  assert.equal(sfx.panicBreath(1, 400), false);
  assert.equal(sfx.panicBreath(1, 700), false);
  engine.ctx.currentTime = 3;
  engine.listenerUnderwater = true;
  const before = started.length;
  sfx.breath('inhale');
  for (let i = 0; i < 20; i++) {
    sfx.panicBreath(1, 3000 + i * 100);
    sfx.painMoan(1, 3000 + i * 100);
  }
  assert.equal(started.length, before, 'submerged listeners have no ambient breathing or moans');
  sfx.setListener({ pos: [0, 0, 0], fwd: [0, 0, -1] });
  sfx.landing(.7, { pos: [0, 0, -60] });
  sfx.footstep(.7, { pos: [0, 0, -60] });
  sfx.pain({ damage: 70, victim: 4, pos: [0, 0, -70] });
  sfx.pain({ damage: 25, victim: 5, pos: [NaN, 0, 0] });
  assert.equal(started.length, before, 'invalid and distant contacts use no voices');
  sfx.landing(.7, { pos: [0, 0, -5] });
  assert.ok(started.length > before, 'nearby landings still play');
  assert.equal(sfx.waterMovement({ event: 'swim', strength: 1 }, { pos: [0, 0, -28] }), false);
  assert.equal(sfx.waterMovement({ event: 'splash', strength: 1 }, { pos: [0, 0, -28] }), true);
  engine.ctx.state = 'suspended';
  assert.equal(sfx.waterMovement({ event: 'wade', strength: 1 }), false);
} finally {
  await sfx.dispose();
  restore();
}
console.log('ok: terrain and water contacts, sampled wound reactions, breathing and 30 decoded asset records');
