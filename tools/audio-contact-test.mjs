import assert from 'node:assert/strict';
import { installGlobals } from './lib/install-globals.mjs';
import { bulletSurfaceFor } from '../public/js/weapons/impacts.js';
import { BUILTIN_SAMPLE_MANIFEST } from '../public/js/audio/samples.js';
import { STRUCTURE_SAMPLE_MANIFEST } from '../public/js/audio/conquest-bank.js';
import { DEBRIS_SOUND, STRUCTURE_SOUND, sfx } from '../public/js/audio/sfx.js';
import { PICKAXE_DIG_SLOTS, PickaxeDigVariations } from '../public/js/audio/pickaxe.js';
import * as block from '../shared/world/blocks.js';

for (const [type, surface] of [
  ['GLASS', 'glass'], ['MC_WATER', 'water'], ['PLANK', 'wood'], ['METAL', 'metal'],
  ['GRASS', 'grass'], ['SAND', 'sand'], ['MC_GHOST_DIRT', 'gravel'], ['MC_GHOST_WOOL_RED', 'cloth'],
]) assert.equal(bulletSurfaceFor(block[type]), surface, type);

const choices = new PickaxeDigVariations();
for (const [material, slots] of Object.entries(PICKAXE_DIG_SLOTS)) {
  const turn = () => choices.dig(material, false, () => 0).slot;
  const cycle = slots.map(turn);
  assert.deepEqual(new Set(cycle), new Set(slots), 'each material uses its whole bank before repeating');
  assert.notEqual(turn(), cycle.at(-1), 'no immediate repeat across the cycle boundary');
}

// Observe the actual facade and voice pool. Only the sound device and decode
// are replaced. Each mock buffer carries its manifest slot for inspection.
class Param {
  setValueAtTime(value) { this.value = value; }
  linearRampToValueAtTime() {}
  exponentialRampToValueAtTime() {}
  cancelScheduledValues() {}
}
class Node {
  constructor(kind) {
    this.kind = kind;
    for (const key of ['gain', 'frequency', 'playbackRate', 'Q', 'detune', 'pan', 'threshold', 'knee', 'ratio',
      'attack', 'release', 'delayTime', 'positionX', 'positionY', 'positionZ']) this[key] = new Param();
    ctx.nodes.push(this);
  }
  connect(node) { return node; }
  disconnect() { this.disconnected = true; }
  start(time = ctx.currentTime, offset = 0) { this.started = time; this.offset = offset; }
  stop() {}
}
let ctx;
class RecordingContext {
  constructor() {
    ctx = this;
    this.nodes = [];
    this.state = 'running';
    this.sampleRate = 48000;
    this.currentTime = 0;
    this.destination = {};
  }
  createGain() { return new Node('gain'); }
  createOscillator() { return new Node('osc'); }
  createPanner() { return new Node('panner'); }
  createBufferSource() { return new Node('source'); }
  createBiquadFilter() { return new Node('filter'); }
  createDynamicsCompressor() { return new Node('compressor'); }
  createDelay() { return new Node('delay'); }
  createBuffer(_, length) { return { getChannelData: () => new Float32Array(length) }; }
  async decodeAudioData(slot) { return { slot, duration: .6 }; }
  async close() { this.state = 'closed'; }
}
const restore = installGlobals({ window: { AudioContext: RecordingContext } });
const fresh = callback => {
  const first = ctx.nodes.length;
  callback();
  return ctx.nodes.slice(first);
};
const panners = nodes => nodes.filter(n => n.kind === 'panner');
const samples = nodes => nodes.filter(n => n.buffer?.slot && n.started != null);
const slots = nodes => samples(nodes).map(n => n.buffer.slot);
const at = [2, 0, -4];
const burst = () => { for (let i = 0; i < 32; i++) sfx.impact('stone', .8, at); };
try {
  assert.equal(await sfx.unlock(), true);
  sfx.setListener({ pos: [0, 0, 0], fwd: [0, 0, -1] });
  assert.equal(panners(fresh(burst)).length, DEBRIS_SOUND.budget, 'bounded even while banks decode');
  const files = Object.keys({ ...BUILTIN_SAMPLE_MANIFEST, ...STRUCTURE_SAMPLE_MANIFEST });
  const result = await sfx.loadSamples(Object.fromEntries(files.map(slot => [slot, slot])),
    async slot => ({ ok: true, arrayBuffer: async () => slot }));
  assert.equal(result.failed, 0);

  ctx.currentTime = 2;
  const blast = samples(fresh(() => sfx.explosion(at, 'frag')))[0];
  const debris = samples(fresh(burst));
  assert.equal(debris.length, DEBRIS_SOUND.budget);
  assert.ok(debris.every((node, i) => node.buffer.slot.startsWith('structure.debris.stone.')
    && (i === 0 || node.started > debris[i - 1].started)), 'staggered shared rubble');
  assert.ok(!blast.disconnected && blast.buffer.slot === 'grenades.frag.explosion');
  assert.match(slots(fresh(() => sfx.impact('metal', .6, { pos: at, armor: true })))[0],
    /^pickaxe\.attack\.armor\./, 'armour is not a block break and survives the debris budget');
  assert.equal(fresh(() => sfx.impact('wood', 1, [0, 0, -500])).length, 0);
  ctx.currentTime += 2;
  for (const [surface, expected] of [['stone', 'structure.bullet.stone'], ['wood', 'structure.bullet.wood'],
    ['metal', 'structure.bullet.metal'], ['glass', 'pickaxe.dig.glass'], ['water', 'structure.bullet.water'],
    ['cloth', 'pickaxe.dig.cloth'], ['sand', 'structure.bullet.dirt']]) {
    const hit = fresh(() => assert.equal(sfx.bulletImpact(surface, at), true));
    assert.equal(panners(hit).length, 1, 'chips share the impact position');
    assert.ok(slots(hit)[0].startsWith(expected + '.'), surface);
    if (surface === 'wood' || surface === 'stone') {
      assert.ok(samples(hit).some(source => source.offset > 0 && source.started > ctx.currentTime),
        'the late chip skips the original fracture attack');
    }
    ctx.currentTime += .3;
  }
  const pellets = fresh(() => { for (let i = 0; i < 20; i++) sfx.bulletImpact('wood', at); });
  assert.equal(panners(pellets).length, 2, 'pellets arriving at once do not fill the pool');
  assert.equal(sfx.bulletImpact('wood', [1, 0, -80]), false);
  assert.equal(sfx.bulletImpact('wood', [NaN, 0, 1]), false);

  ctx.currentTime += 3;
  for (const material of ['wood', 'stone', 'glass', 'metal']) {
    const groan = slots(fresh(() => sfx.structureCreak(at, { material, n: 130 })));
    assert.equal(groan.includes('structure.creak.1'), material === 'metal');
    const land = fresh(() => sfx.structureImpact(at, { material, n: 130, speed: 11 }));
    assert.equal(panners(land).length, 1, 'one positional voice per landing');
    assert.equal(new Set(slots(land)).size, 2, 'two distinct takes for heavy debris');
    ctx.currentTime += 2;
  }
  const falls = fresh(() => {
    for (let i = 0; i < 30; i++) sfx.structureImpact([0, 0, -320], { n: 200 });
  });
  assert.equal(panners(falls).length, STRUCTURE_SOUND.budget, 'distant rolls obey the collapse cap');
  ctx.currentTime += 4;
  const volley = fresh(() => {
    for (let i = 0; i < 12; i++) { sfx.explosion(at, 'frag'); ctx.currentTime += .065; }
  });
  assert.equal(samples(volley).length, 12, 'preserve each actual explosion');
  assert.equal(volley.filter(n => n.kind === 'osc' && n.frequency.value > 2400).length, 1,
    'one quiet ear ring for the whole volley');
  ctx.currentTime += 2;
  const submerged = slots(fresh(() => sfx.explosion(at, 'frag', { fluid: true })));
  assert.ok(submerged.some(slot => slot.startsWith('structure.bullet.water.')));
  assert.ok(slots(fresh(() => sfx.explosion(at, 'molotov'))).some(slot => slot.startsWith('pickaxe.break.glass.')));
  assert.deepEqual(slots(fresh(() => sfx.explosion(at, 'smoke'))), []);
  for (const type of ['t203', 'leadwall', 'cluster', 'flightRocket']) {
    assert.equal(fresh(() => sfx.explosion(at, type)).length, 0, type + ' belongs to the Titan presenter');
  }
} finally {
  await sfx.dispose();
  restore();
}
console.log('Audio contacts: material banks, chips, debris and collapse caps, throwables and blast overlap passed.');
