// Verify the handoff from authoritative match/shot events to the game mixer.
// Separate from audio:mix, which renders the actual resulting PCM in Chromium.
import assert from 'node:assert/strict';
import { evHit } from '../server/protocol/events.js';
import { CombatFeedback } from '../public/js/combat/feedback.js';
import { playKillcamShot } from '../public/js/player/killcam.js';
import { SndAudio } from '../public/js/audio/snd-audio.js';
import { LocalSampleBank } from '../public/js/audio/samples.js';
import { chargeLedOn } from '../public/js/fx/charge-model.js';

const heard = [];
const log = (event) => (...args) => heard.push([event, ...args]);
const sfx = Object.fromEntries(['fire', 'impact', 'pain', 'fieldCue', 'explosion'].map(name => [name, log(name)]));
const take = () => heard.splice(0);
const self = '1';
const feedback = new CombatFeedback({
  sfx, hud: { powerup() {}, setPainImpulse() {} },
  effects: { impact() {}, gore: log('gore'), shoot() {} },
  player: { alive: true, applyHit: ev => ({ damage: ev.dmg, healthDamage: ev.healthDamage }) },
  getMyId: () => self, getPlayersCache: () => [], getSelfRow: () => null,
  roster: { hit() {} }, isRunning: () => true,
});
const pos = [3, 2, 1];
const hit = (victim, healthDamage, lethal = false) => ({
  ...evHit('2', victim, 40, false, pos, { healthDamage, lethal, overkill: 0 }), from: null,
});
feedback.handleEvent(hit('3', 0));
assert.deepEqual(take(), [['impact', 'metal', .35, { pos, armor: true }]], 'a plate hit rings without a fracture or voice');
feedback.handleEvent(hit('3', 8));
const remote = take();
assert.equal(remote[0][0], 'gore');
assert.deepEqual(remote[1], ['pain', { damage: 8, victim: '3', headshot: false, lethal: false, pos, local: false }]);
feedback.handleEvent(hit('3', 12, true));
assert.deepEqual(take(), [['pain', { damage: 12, victim: '3', headshot: false, lethal: true, pos, local: false }]]);
feedback.handleEvent(hit(self, 0));
assert.deepEqual(take(), [['impact', 'metal', .35, null]]);
feedback.handleEvent(hit(self, 22, true));
assert.deepEqual(take().map(([name]) => name), ['impact'], 'the following local death owns the vocal');
feedback.handleEvent(hit(self, 7));
assert.deepEqual(take().map(([name]) => name), ['impact', 'pain']);
for (const id of ['2', self]) feedback.handleEvent({ kind: 'powerup', type: 'health', id });
assert.deepEqual(take(), [['fieldCue', 'powerup', null, { type: 'health' }]]);

for (const w of ['bubble', 'longarc', 'lance', 'chargerifle']) {
  for (const charge of [0, .35, 1]) {
    const event = { kind: 'shoot', id: '2', w, charge, o: pos, hitVictims: [self] };
    feedback.handleEvent({ ...event, id: self });
    assert.equal(take().length, 0, 'predicted shot does not echo from the server');
    feedback.handleEvent(event);
    playKillcamShot(event, { audio: sfx });
    const [live, replay] = take();
    assert.deepEqual(live, replay);
    assert.deepEqual(live[2].pos, pos);
    assert.equal(live[2].charge, charge, 'the remote and replayed sample use the recorded charge');
  }
}
feedback.dispose();

const snd = new SndAudio(sfx);
for (const id of ['rival', 1]) {
  snd.handleEvent({ kind: 'bomb_pickup', id }, self);
  snd.handleEvent({ kind: 'interaction_start', action: 'plant', id }, self);
}
assert.deepEqual(take(), [['fieldCue', 'bomb_pickup'], ['fieldCue', 'interaction_start', null, { action: 'plant' }]]);
const at = { x: 3, y: 2, z: 1 };
for (const kind of ['bomb_drop', 'bomb_plant', 'bomb_defuse', 'bomb_explode']) snd.handleEvent({ kind, ...at }, self);
assert.deepEqual(take(), [
  ['fieldCue', 'bomb_drop', pos], ['fieldCue', 'bomb_plant'], ['fieldCue', 'bomb_defuse'], ['explosion', pos, 'frag'],
]);
snd.handleEvent({ kind: 'bomb_drop' }, self);
snd.handleEvent({ kind: 'bomb_explode', x: NaN }, self);
const match = { mode: 'snd', phase: 'live', bomb: { state: 'planted', explodeAt: 16_000, ...at } };
for (const fps of [30, 60, 144]) {
  const ticks = new SndAudio(sfx);
  let count = 0, urgent = 0;
  for (let frame = 0; frame < 16 * fps; frame++) {
    const now = frame * 1000 / fps;
    ticks.update(match, now, now, false);
    ticks.update(match, now, now, false);
    const calls = take();
    if (!calls.length) continue;
    const left = match.bomb.explodeAt - now;
    assert.ok(chargeLedOn(now, left), 'a tick coincides with the lit LED');
    assert.deepEqual(calls, [['fieldCue', 'bomb_tick', pos, { urgent: left <= 10000 }]]);
    count++;
    if (left <= 10000) urgent++;
  }
  assert.equal(count, 37, 'each beat is rendered once at '+fps+' fps');
  assert.equal(urgent, 32);
}
snd.update(match, 1, 1, false);
snd.update(match, 4000, 4000, false);
assert.equal(take().length, 1, 'missed beats never replay in a burst');
snd.update(match, 5000, 5000, true);
snd.update(match, 6000, 6000, false);
snd.update(match, 16000, 16000, false);
snd.update({ ...match, phase: 'post' }, 1000, 1000, false);
snd.update({ ...match, bomb: { ...match.bomb, state: 'defused' } }, 2000, 2000, false);
assert.deepEqual(take(), [], 'skip spectators in replay, late clocks, defused and expired objectives');

// A cancelled voice must never notify its owner again at the end of the buffer.
let source, cleanup;
const node = () => ({ connect(next) { return next; }, disconnect() {}, gain: {} });
const ctx = { state: 'running', currentTime: 0, decodeAudioData: async () => ({ duration: .15 }),
  createBufferSource: () => (source = { ...node(), playbackRate: {}, start() {}, stop() {} }), createGain: node };
const bank = new LocalSampleBank({ getContext: () => ctx, addCleanup: (_, fn) => { cleanup = fn; } });
const requests = [];
const fetch = async url => {
  requests.push(url);
  return { ok: url !== 'retry' || requests.length > 2, arrayBuffer: async () => new ArrayBuffer(8) };
};
const slots = { full: 'ok', partial: 'retry' };
assert.deepEqual(await bank.load(slots, fetch), { loaded: 1, failed: 1 });
const full = bank.getBuffer('full');
assert.deepEqual(await bank.loadMissing(slots, fetch), { loaded: 1, failed: 0 });
assert.deepEqual(requests, ['ok', 'retry', 'retry']);
assert.equal(bank.getBuffer('full'), full);
let ended = 0;
for (const cancelled of [false, true]) {
  assert.ok(bank.play('full', node(), { onEnd: () => ended++ }));
  const callback = source.onended;
  if (cancelled) cleanup();
  callback();
  callback();
  assert.equal(ended, 1);
}
console.log('Audio gameplay: authoritative shots, armor, wound, pickup, LED sync and sample lifecycle passed.');
