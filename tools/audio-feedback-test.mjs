import assert from 'node:assert/strict';
import { AnnouncerVoice, announcerGain } from '../public/js/audio/announcer.js';
import { playConfirmation } from '../public/js/audio/confirmations.js';
import { CosmeticAudio, cosmeticSoundUrl } from '../public/js/audio/cosmetics.js';
import { MenuMusicLoop } from '../public/js/audio/music.js';

// A call occurring alone, after a hit, and in a burst must use the same local
// routing and one recording. Simulate the game clock, not a delayed setTimeout.
let time = 0;
const plays = [];
const released = [];
const filterNode = type => ({ type, gain: {}, connect(node) { return this.output = node; } });
const pool = {
  acquire(opts) {
    assert.ok(!opts.pos && !opts.environment && opts.priority > 0);
    return {
      context: { createWaveShaper: () => filterNode('soft') },
      gain: { setValueAtTime() {}, linearRampToValueAtTime(value, at) { this.end = [value, at]; } },
    };
  },
  addCleanup() {},
  release(output) { released.push(output); },
};
const samples = {
  getBuffer: () => ({}),
  play(slot, filter, options) { plays.push({ slot, filter, ...options }); return true; },
};
const p = {
  nowT: () => time, rnd: (low, high) => (low + high) / 2,
  biquad: filterNode,
};
const mark = (head, lethal) => {
  playConfirmation(pool, samples, p, head, lethal);
  return plays.at(-1);
};
assert.equal(mark(false, true).delay, 0, 'a kill without a visible hit is immediate');
for (const head of [false, true]) {
  time++;
  const hit = mark(head, false);
  assert.equal(hit.delay, 0);
  assert.equal(hit.filter.type, head ? 'highshelf' : 'lowshelf');
  assert.ok(hit.filter.gain.value < 0);
  assert.ok(hit.cleanupOwner.gain.end[0] === 0 && hit.cleanupOwner.gain.end[1] < time + 0.11);
  time += 0.008;
  const kill = mark(head, true);
  assert.ok(kill.delay > 0.025 && kill.delay < 0.07, 'two closely spaced attacks stay distinct');
  assert.equal(kill.slot, head ? 'ui.kill.head' : 'ui.kill.body');
  const soft = kill.filter.output.output;
  assert.equal(soft.output, kill.cleanupOwner);
  assert.ok(soft.curve[0] > -0.25 && soft.curve.at(-1) < 0.25 && soft.curve.at(-1) > 0.1);
  assert.equal(soft.curve[(soft.curve.length - 1) / 2], 0, 'peak shaping introduces no DC offset at rest');
  kill.onEnd();
  assert.equal(released.at(-1), kill.cleanupOwner);
  let total = kill.gain;
  for (let i = 1; i < 8; i++) total += mark(head, true).gain;
  assert.ok(total < 1.5 * kill.gain, 'an eight-target blast cannot sum eight in-phase full-level cues');
  time++;
  const count = plays.length;
  for (let i = 0; i < 20; i++, time += 0.05) mark(head, false);
  assert.equal(plays.length - count, 20, 'rapid feedback retains all authoritative hits');
  assert.ok(plays.at(-1).gain > hit.gain / 2 && plays.at(-1).gain < hit.gain);
}

const sources = [];
const ctx = {
  state: 'running', currentTime: 0,
  decodeAudioData: async () => ({ duration: 2 }),
  createBufferSource() {
    const source = { start(at, offset) { Object.assign(this, { at, offset }); }, stop(at) { this.stopAt = at; },
      connect(node) { return this.output = node; }, disconnect() { this.closed = true; } };
    sources.push(source);
    return source;
  },
  createGain() {
    return { connect() {}, disconnect() {}, gain: {
      setValueAtTime(value, at) { this.start = [value, at]; },
      linearRampToValueAtTime(value, at) { this.end = [value, at]; },
      cancelAndHoldAtTime(at) { this.hold = at; },
    } };
  },
};
const engine = { ctx, bus: {}, get now() { return ctx.currentTime; } };
assert.equal(announcerGain('constructor'), 0);
assert.ok(announcerGain('victory') > 0 && announcerGain('eject') > 0);
let flush;
const speaker = new AnnouncerVoice(engine, () => ({ duration: 2 }), { schedule(fn) { flush = fn; return 1; } });
speaker.play('doublekill'); flush();
const first = speaker.voice;
ctx.currentTime = 0.5;
speaker.play('multikill'); flush();
const next = speaker.voice;
assert.ok(first.source.stopAt > ctx.currentTime && first.source.stopAt === next.source.at);
assert.deepEqual(first.gain.gain.end, [0, first.source.stopAt], 'the old line reaches silence before its replacement');
assert.ok(next.gain.gain.start[0] < first.gain.gain.start[0], 'the louder arena recording is attenuated');
first.source.onended();
assert.equal(speaker.voice, next);
speaker.stop();

const cosmetic = new CosmeticAudio(engine, { storage: () => null });
cosmetic.buffers.set(cosmeticSoundUrl('high-noon', 'kill'), { duration: 0.4 });
cosmetic.play('high-noon', 'kill');
const strike = sources.at(-1);
assert.ok(strike.at > ctx.currentTime && strike.output.gain.start[0] < 0.25);
cosmetic.clear();
assert.ok(strike.closed, 'leaving cancels an unplayed cosmetic attack');

const music = new MenuMusicLoop({ getContext: () => ctx, getDestination: () => engine.bus });
assert.equal(await music.start(() => { throw Error('offline'); }), false);
assert.equal(await music.start(async () => ({ ok: true, arrayBuffer() {} })), true, 'a failed request can retry');
const loop = sources.at(-1);
ctx.currentTime = 3;
music.stop(0.55);
assert.equal(loop.output.gain.hold, 3);
ctx.currentTime = 3.25;
loop.output.gain.value = 0.065;
await music.start();
assert.ok(loop.closed);
assert.equal(sources.at(-1).offset, 0.75, 'a quick return continues in phase across the loop boundary');
assert.deepEqual(sources.at(-1).output.gain.start, [0.065, 3.25], 'the music resumes at its fading level');
ctx.state = 'suspended';
music.stop();
assert.ok(sources.at(-1).closed, 'a suspended loop cannot fade over the first live game sounds on unlock');
music.dispose();
console.log('Audio feedback: hit cadence, burst headroom, speech replacement, cosmetic cancellation and music continuity passed.');
