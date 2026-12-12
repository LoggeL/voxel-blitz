import assert from 'node:assert/strict';
import { BUILTIN_SAMPLE_MANIFEST } from '../public/js/audio/samples.js';
import { MINIGUN_REPORT, MINIGUN_REPORT_SLOTS, minigunReportChoice } from '../public/js/audio/minigun-motor.js';
import { fireSampleProfile } from '../public/js/audio/reports.js';
import { PICKAXE_ATTACK_KINDS, PICKAXE_ATTACK_SLOTS, PICKAXE_BREAK_SLOTS, PICKAXE_DIG_SLOTS } from '../public/js/audio/pickaxe.js';
import { GLASS, GRASS, METAL, MC_GRAVEL, MC_WOOL_RED, PLANK, SAND, STONE } from '../shared/world/blocks.js';
import { sfx } from '../public/js/audio/sfx.js';

class Param {
  constructor() { this.value = 0; this.events = []; }
  setValueAtTime(value, at) { this.value = value; this.events.push(['set', value, at]); }
  linearRampToValueAtTime(value, at) { this.events.push(['ramp', value, at]); }
  exponentialRampToValueAtTime() {}
  setTargetAtTime() {}
  cancelScheduledValues() {}
}
class AudioNode {
  constructor(ctx, kind) {
    this.kind = kind;
    this.connections = [];
    for (const key of ['gain', 'frequency', 'Q', 'playbackRate', 'detune',
      'threshold', 'knee', 'ratio', 'attack', 'release', 'delayTime',
      'positionX', 'positionY', 'positionZ']) this[key] = new Param();
    ctx.nodes.push(this);
  }
  connect(target) { this.connections.push(target); return target; }
  disconnect() { this.disconnected = true; }
  start(at) { this.startedAt = at; }
  stop(at) { this.stoppedAt = at; }
}
let ctx;
class AudioContext {
  constructor() {
    ctx = this;
    this.nodes = [];
    this.currentTime = 0;
    this.state = 'running';
    this.sampleRate = 48000;
    this.destination = {};
  }
  createGain() { return new AudioNode(this, 'gain'); }
  createBufferSource() { return new AudioNode(this, 'source'); }
  createBiquadFilter() { return new AudioNode(this, 'filter'); }
  createDynamicsCompressor() { return new AudioNode(this, 'compressor'); }
  createDelay() { return new AudioNode(this, 'delay'); }
  createPanner() { return new AudioNode(this, 'panner'); }
  createOscillator() { return new AudioNode(this, 'oscillator'); }
  createBuffer(channels, length) { return { getChannelData: () => new Float32Array(length) }; }
  async decodeAudioData(data) { return { url: new TextDecoder().decode(data) }; }
  async close() { this.state = 'closed'; }
}
const originalWindow = globalThis.window;
const originalFetch = globalThis.fetch;
globalThis.window = { AudioContext };
globalThis.fetch = async (url) => ({ ok: true, arrayBuffer: async () => new TextEncoder().encode(url) });

function sampledCue(play, slot) {
  const before = ctx.nodes.length;
  play();
  const sources = ctx.nodes.slice(before).filter((node) => node.kind === 'source' && node.buffer?.url);
  assert.deepEqual(sources.map((node) => node.buffer.url), [BUILTIN_SAMPLE_MANIFEST[slot]], slot);
  return sources[0];
}

/** Exactly one recording from `slots`; returns the source for rate/gain/route checks. */
function sampledFrom(play, slots, label) {
  const before = ctx.nodes.length;
  play();
  const sources = ctx.nodes.slice(before).filter((node) => node.kind === 'source' && node.buffer?.url);
  assert.equal(sources.length, 1, label);
  assert.ok(slots.some((slot) => BUILTIN_SAMPLE_MANIFEST[slot] === sources[0].buffer.url), label);
  return sources[0];
}
const routedTo = (node, kind) => {
  for (let seen = 0; node && seen < 8; seen++, node = node.connections?.[0]) if (node.kind === kind) return node;
  return null;
};

try {
  await sfx.init();
  for (const headshot of [false, true]) {
    for (const [method, slot] of [
      ['hitmark', `ui.hitmark.${headshot ? 'head' : 'body'}`],
      ['killConfirm', `ui.kill.${headshot ? 'head' : 'body'}`],
    ]) {
      const before = ctx.nodes.length;
      sampledCue(() => sfx[method](headshot), slot);
      assert.equal(ctx.nodes.slice(before).filter((node) =>
        node.kind === 'source' || node.kind === 'oscillator').length, 1,
      'a loaded hit confirmation has one recording and no synthetic clap or chirp layer');
    }
  }
  sampledCue(() => sfx.impact('flesh', 0.45), 'impact.flesh');
  for (const type of ['frag', 'limpet', 'pulse', 'rocket']) {
    assert.ok(BUILTIN_SAMPLE_MANIFEST[`grenades.${type}.explosion`]);
    const source = sampledCue(() => sfx.explosion([0, 0, 0], type), `grenades.${type}.explosion`);
    assert.equal(source.playbackRate.value, 1, 'explosions retain their authored timing');
  }
  sampledCue(() => sfx.grenadePin(), 'combat.grenadePin');
  sampledCue(() => sfx.grenadeThrow(1), 'combat.grenadeThrow');
  const remoteThrow = sampledCue(() => sfx.grenadeThrow(0.5, { pos: [10, 2, 5] }), 'combat.grenadeThrow');
  const throwPanner = remoteThrow.connections[0].connections[0].connections[0];
  assert.equal(throwPanner.kind, 'panner', 'remote throw routes through world attenuation and direction');
  assert.equal(throwPanner.positionX.value, 10);
  assert.equal(throwPanner.positionY.value, 2);
  assert.equal(throwPanner.positionZ.value, 5);
  // A full hold with no captured material still fires air. The owner and
  // observers use the same material and only differ in spatial routing.
  const air = sampledCue(() => sfx.fire('quarry', { charge: 1, block: 0 }), 'weapons.quarry.fire');
  assert.equal(routedTo(air, 'panner'), null);
  const loaded = sampledCue(() => sfx.fire('quarry', { block: STONE, pos: [1, 0, -2] }), 'weapons.quarry.fire.2');
  assert.equal(routedTo(loaded, 'panner')?.positionX.value, 1);
  for (const [block, family] of [[STONE, 'stone'], [PLANK, 'wood'], [SAND, 'earth'], [METAL, 'metal'], [GLASS, 'glass']]) {
    const key = `weapons.quarry.fracture.${family}`;
    const mark = ctx.nodes.length;
    sfx.quarryGrab(block, [3, 0, -4]);
    const grab = ctx.nodes.slice(mark).filter(node => node.buffer?.url);
    assert.deepEqual(grab.map(node => node.buffer.url),
      [BUILTIN_SAMPLE_MANIFEST['weapons.quarry.grab'], BUILTIN_SAMPLE_MANIFEST[key]]);
    assert.equal(routedTo(grab[0], 'panner'), routedTo(grab[1], 'panner'));
    const impact = sampledCue(() => sfx.quarryImpact(block, [4, 0, -4]), key);
    assert.equal(routedTo(impact, 'panner')?.positionX.value, 4);
    assert.ok(impact.playbackRate.value < grab[1].playbackRate.value, 'fracture has more weight at impact');
  }
  for (const step of [1, 2, 3]) {
    sampledCue(() => sfx.reloadClick(step, 'quarry'), `weapons.quarry.reload.${step}`);
  }
  const rotor = sampledCue(() => sfx.weaponCharge(.3, true, 'quarry'), 'weapons.quarry.loop');
  assert.equal(rotor.loop, true);
  assert.equal(routedTo(rotor, 'panner'), null, 'the rotor sits in the local hands');
  const rotorNodes = ctx.nodes.length;
  ctx.currentTime += .05;
  sfx.weaponCharge(1, true, 'quarry', METAL);
  assert.equal(ctx.nodes.length, rotorNodes, 'the transition to loaded uses the running bearing');
  sfx.weaponCharge(0, false);
  assert.ok(rotor.stoppedAt <= ctx.currentTime + .025, 'the motor brakes on release');
  ctx.currentTime += .01;
  sfx.weaponCharge(.1, true, 'quarry');
  assert.ok(ctx.nodes.length === rotorNodes && rotor.stoppedAt > ctx.currentTime + .1,
    'a quick re-press extends the live rotor instead of stacking another one');
  ctx.state = 'suspended';
  assert.equal(sfx.weaponCharge(.5, true, 'quarry'), false);
  assert.ok(rotor.stoppedAt <= ctx.currentTime + .025, 'a suspended engine never queues or sustains a stale motor');
  ctx.state = 'running';
  ctx.currentTime += .25;
  sfx.weaponCharge(0, false);
  sfx.weaponCharge(.1, true, 'quarry');
  assert.ok(rotor.disconnected, 'a later charge cannot restart an expired sample');
  sfx.weaponCharge(0, false);
  const knife = sampledCue(() => sfx.fire('knife'), 'weapons.knife.fire');
  assert.equal(knife.playbackRate.value, fireSampleProfile('knife').rate);
  // Mining plays the block's own dig take: quiet and low while mining, full on the break.
  for (const [type, material] of [[STONE, 'stone'], [PLANK, 'wood'], [MC_GRAVEL, 'gravel'], [GRASS, 'grass'],
    [SAND, 'sand'], [MC_WOOL_RED, 'cloth'], [GLASS, 'glass'], [METAL, 'metal']]) {
    const hit = sampledFrom(() => sfx.mine(type, false, [4, 1, -2]), PICKAXE_DIG_SLOTS[material], `${material} mining hit`);
    assert.ok(hit.playbackRate.value < 0.95 && hit.connections[0].gain.value < 0.5, `${material} hit is low and quiet`);
    assert.equal(routedTo(hit, 'panner')?.positionX.value, 4, `${material} contact sits at the block`);
    const broken = sampledFrom(() => sfx.mine(type, true, [4, 1, -2]),
      PICKAXE_BREAK_SLOTS[material] || PICKAXE_DIG_SLOTS[material], `${material} break`);
    assert.ok(broken.playbackRate.value >= 0.96 && broken.playbackRate.value <= 1.04
      && broken.connections[0].gain.value === 1, `${material} break plays full near the recorded pitch`);
  }
  // Player hits: one attack take per kind; positional unless the listener is involved.
  for (const kind of PICKAXE_ATTACK_KINDS) {
    const remote = sampledFrom(() => sfx.meleeHit({ kind, pos: { x: 3, y: 1, z: 2 } }), PICKAXE_ATTACK_SLOTS[kind], kind);
    assert.equal(routedTo(remote, 'panner')?.positionZ.value, 2, `${kind} hit is placed on the victim`);
    const own = sampledFrom(() => sfx.meleeHit({ kind, pos: [3, 1, 2], local: true }), PICKAXE_ATTACK_SLOTS[kind], kind);
    assert.equal(routedTo(own, 'panner'), null, `local ${kind} hit plays in the head`);
  }
  sampledFrom(() => sfx.meleeHit({ kind: 'bogus' }), PICKAXE_ATTACK_SLOTS.strong, 'unknown kinds read as strong');
  const minigun = sampledCue(() => sfx.fire('minigun'), 'weapons.minigun.fire');
  assert.equal(minigun.playbackRate.value, MINIGUN_REPORT.rate);
  assert.equal(minigun.connections[0].gain.value, MINIGUN_REPORT.gain);
  assert.deepEqual(minigun.connections[0].connections[0].gain.events.at(-1),
    ['ramp', 0, minigun.startedAt + MINIGUN_REPORT.lifetime], 'rotary output expires audibly before a pool cleanup timer runs');
  assert.deepEqual(fireSampleProfile('minigun'), { gain: MINIGUN_REPORT.gain, rate: MINIGUN_REPORT.rate },
    'offline audit uses the same rotary report profile as live fire');
  for (let shot = 1; shot < 80; shot++) {
    ctx.currentTime = minigun.startedAt + shot / 20;
    const choice = minigunReportChoice(shot);
    const report = sampledCue(() => sfx.fire('minigun'), choice.slot);
    assert.equal(report.playbackRate.value, choice.rate);
    assert.ok(report.playbackRate.value >= 0.98 && report.playbackRate.value <= 1.02);
  }
  const rotarySources = ctx.nodes.filter((node) => node.kind === 'source'
    && MINIGUN_REPORT_SLOTS.some((slot) => node.buffer?.url === BUILTIN_SAMPLE_MANIFEST[slot]));
  assert.equal(rotarySources.length, 80, 'each authoritative discharge starts exactly one variant at 1200 RPM');
  assert.ok(rotarySources.filter((source) => !source.disconnected
    && ctx.currentTime - source.startedAt < MINIGUN_REPORT.lifetime).length <= 6,
    'four seconds of minigun fire keeps the existing six-report voice budget');
  const flame = sampledCue(() => sfx.fire('flamethrower'), 'weapons.flamethrower.loop');
  assert.equal(flame.loop, true);
  ctx.currentTime += 0.05;
  const beforeRefresh = ctx.nodes.length;
  sfx.fire('flamethrower');
  assert.equal(ctx.nodes.length, beforeRefresh, 'flame facade refreshes the loaded loop without a new source');
  sfx.stopFlame();
  assert.equal(flame.stoppedAt, ctx.currentTime + 0.04);

  const beforeBolt = ctx.nodes.length;
  sfx.explosion([0, 0, 0], 'bolt');
  const boltNodes = ctx.nodes.slice(beforeBolt);
  assert.ok(boltNodes.some((node) => node.kind === 'source'), 'bolt expiry has an electric fallback cue');
  assert.ok(boltNodes.every((node) => !node.buffer?.url), 'nonexplosive bolt expiry never plays a grenade blast');

  const blast = sampledCue(() => sfx.explosion([0, 0, 0], 'frag'), 'grenades.frag.explosion');
  for (let i = 0; i < 80; i++) sfx.mine(1, true, [i, 0, 0]);
  assert.equal(blast.disconnected, undefined, 'facade assigns enough priority to survive same-frame terrain debris');
  await sfx.dispose();
  assert.ok(blast.disconnected);

  globalThis.fetch = async (url) => ({
    ok: !url.endsWith('fire-2.ogg') && !url.endsWith('fire-3.ogg'),
    arrayBuffer: async () => new TextEncoder().encode(url),
  });
  await sfx.init();
  for (let shot = 0; shot < 6; shot++) sampledCue(() => sfx.fire('minigun'), 'weapons.minigun.fire');
  await sfx.dispose();

  globalThis.fetch = async (url) => ({
    ok: !url.includes('/weapons/minigun/'),
    arrayBuffer: async () => new TextEncoder().encode(url),
  });
  await sfx.init();
  const lmgFallback = sampledCue(() => sfx.fire('minigun'), 'weapons.lmg.fire');
  assert.deepEqual(lmgFallback.connections[0].connections[0].gain.events.at(-1),
    ['ramp', 0, MINIGUN_REPORT.lifetime], 'long optional LMG fallback cannot accumulate beyond the rotary report budget');
  await sfx.dispose();

  globalThis.fetch = async () => ({ ok: false });
  await sfx.init();
  for (const headshot of [false, true]) {
    for (const method of ['hitmark', 'killConfirm']) {
      const before = ctx.nodes.length;
      sfx[method](headshot);
      const voices = ctx.nodes.slice(before).filter((node) => ['source', 'oscillator'].includes(node.kind));
      assert.equal(voices.length, 2, 'missing hit recording uses one soft noise and one rounded tone');
      assert.ok(voices.filter((node) => node.kind === 'oscillator').every((node) => node.type === 'triangle'),
        'fallback hit cues do not contain square-wave or delayed melodic chirps');
      assert.ok(voices.every((node) => node.stoppedAt - node.startedAt < 0.11),
        'fallback confirmations cannot ring across several automatic-fire hits');
    }
  }
  for (const type of ['frag', 'limpet', 'pulse', 'rocket']) sfx.explosion([0, 0, 0], type);
  sfx.grenadePin();
  sfx.grenadeThrow(1);
  sfx.fire('knife');
  sfx.fire('minigun');
  sfx.fire('flamethrower');
  assert.ok(ctx.nodes.some((node) => node.kind === 'source'), 'failed downloads retain audible synthesis');
  assert.ok(ctx.nodes.every((node) => !node.buffer?.url), 'no unavailable sample is scheduled');
} finally {
  await sfx.dispose();
  if (originalWindow === undefined) delete globalThis.window;
  else globalThis.window = originalWindow;
  globalThis.fetch = originalFetch;
}
console.log('Sound samples: explosion identity, grenade handling, knife, pickaxe dig/attack banks, minigun, sustained flame, blast priority, bolt expiry and failed-fetch fallbacks passed.');
