// Fast contracts for the cues that the held item, rig and remote shooter share.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { WEAPONS, WEAPON_IDS } from '../shared/combatmath.js';
import { TIMERS } from '../public/js/guns/defs.js';
import { CYCLE_FRACS, PUMP_MS, SNIPER_BOLT_MIN_S } from '../public/js/guns/models/common.js';
import { BUILTIN_SAMPLE_MANIFEST as manifest } from '../public/js/audio/samples.js';
import { infantryFireSlot, infantrySampleFiles } from '../public/js/audio/infantry-samples.js';
import { cycleActionClick, dryContact, reloadContact, remoteCycle } from '../public/js/audio/mechanics.js';
import { fireSampleProfile, shotDoppler } from '../public/js/audio/reports.js';
import { ChargeLoop } from '../public/js/audio/charge.js';
import { VoicePool } from '../public/js/audio/voices.js';

const reports = WEAPON_IDS.map(id => manifest[`weapons.${id}.${id === 'flamethrower' ? 'loop' : 'fire'}`]);
assert.ok(reports.every(Boolean), 'every primary release has a take');
assert.equal(new Set(reports).size, reports.length, 'each item has its own report');
const files = infantrySampleFiles('/assets/audio');
for (const [slot, url] of Object.entries(files)) assert.equal(manifest[slot], url, slot);
for (const directory of ['infantry', 'minigun']) {
  const base = new URL(`../public/assets/audio/weapons/${directory}/`, import.meta.url);
  const { files: records } = JSON.parse(readFileSync(new URL('sources.json', base)));
  const hashes = new Set();
  for (const [name, record] of Object.entries(records)) {
    const bytes = readFileSync(new URL(name, base));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), record.sha256, name);
    assert.ok(Object.values(manifest).includes(`/assets/audio/weapons/${directory}/${name}`), name);
    assert.ok(record.onsetMs <= 10 && record.peak < .91 && record.rms > .007, name);
    if (directory === 'minigun' || name === 'longarc.ogg') {
      const id = directory === 'minigun' ? directory : 'longarc';
      assert.ok(record.energy90Ms < 60000 / WEAPONS[id].rpm, `${name} leaves space for the next shot`);
    }
    hashes.add(record.sha256);
  }
  assert.equal(hashes.size, Object.keys(records).length, 'takes are unique');
}

// Missed downloads must not cause repeated dead beats or suppress valid alternates.
const loaded = { getBuffer: slot => manifest[slot] };
for (const id of ['rifle', 'smg', 'lmg', 'sniper', 'shotgun', 'revolver']) {
  const slots = Object.keys(files).filter(key => key.startsWith(`weapons.${id}.fire`));
  assert.ok(slots.length >= 2 && slots.length <= 3, id);
  assert.deepEqual(slots.map(() => infantryFireSlot(loaded, id)), slots);
  assert.equal(infantryFireSlot(loaded, id), slots[0]);
  const partial = { getBuffer: slot => slot === slots[1] };
  assert.ok(slots.every(() => infantryFireSlot(partial, id) === slots[1]));
}
for (const id of ['quarry', 'doppler']) {
  for (let i = 0; i < 4; i++) assert.equal(infantryFireSlot(loaded, id), `weapons.${id}.fire`);
}
assert.ok(fireSampleProfile('bubble', 1).rate < fireSampleProfile('bubble', 0).rate);

const calls = [];
const bank = { play(slot, output, options) {
  if (!manifest[slot]) return false;
  calls.push({ slot, output, ...options });
  return true;
} };
const p = { nowT: (d = 0) => d, rnd: (a, b) => (a + b) / 2, hiss() {}, tone() {} };
const output = {};
// The rendered take and the fallback must keep the rig's doublet spacing.
const doppler = JSON.parse(readFileSync(new URL('../public/assets/audio/weapons/doppler/sources.json', import.meta.url)));
const gap = WEAPONS.doppler.doublet.gapMs / 1000;
assert.equal(doppler.doublet_gap_seconds / fireSampleProfile('doppler').rate, gap);
for (const rounds of [1, 2]) {
  const starts = [];
  shotDoppler(output, { ...p, tone: (_, { t0 }) => starts.push(t0) }, rounds, false);
  assert.deepEqual(starts, rounds === 1 ? [0] : [0, gap]);
}
for (const id of ['shotgun', 'sniper', 'kraber']) {
  calls.length = 0;
  remoteCycle(output, p, bank, id);
  const { cycleKind, cycleMs } = TIMERS[id];
  const duration = cycleKind === 'pump' ? PUMP_MS / 1000 : Math.max(SNIPER_BOLT_MIN_S, cycleMs / 1000);
  assert.equal(calls.length, 3);
  calls.forEach(({ delay, output: target }, i) => {
    assert.equal(target, output, 'remote mechanisms stay with the shooter');
    assert.ok(Math.abs(delay - duration * CYCLE_FRACS[cycleKind][`s${i + 1}`]) < 1e-6);
  });
  calls.length = 0;
  cycleActionClick(output, p, bank, id, 2);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].delay, 0, 'local rig already owns the timing');
}
calls.length = 0;
for (const i of [1, 2, 3]) reloadContact(output, p, bank, 'shotgun', i);
assert.deepEqual(calls.map(x => x.slot), [1, 2, 3].map(n => `weapons.shotgun.reload.${n}`));
for (const id of WEAPON_IDS) {
  calls.length = 0;
  dryContact(output, p, bank, id);
  assert.deepEqual(calls.map(x => x.slot), ['weapons.handling.trigger'], 'no reload on a dry trigger');
}

// A dropped refresh ends on the audio clock even if no JS timers run.
class Param {
  setTargetAtTime(v) { this.target = v; }
  setValueAtTime() {}
  cancelScheduledValues() {}
  linearRampToValueAtTime(v, t) { this.ramp = [v, t]; }
}
const nodes = [];
function node() {
  const item = { frequency: new Param(), gain: new Param(), Q: new Param(), playbackRate: new Param(),
    connect(to) { return to; }, start() { this.started = true; }, stop(t) { this.end = t; },
    disconnect() { this.disconnected = true; } };
  nodes.push(item);
  return item;
}
const ctx = { currentTime: 0, state: 'running', createGain: node, createOscillator: node,
  createBiquadFilter: node, createBufferSource: node };
const engine = { ctx, bus: {}, noiseBuffer: {}, _registerVoicePool() {} };
const pool = new VoicePool(engine);
const loop = new ChargeLoop(engine, pool, loaded);
try {
  const timbres = new Set();
  for (const id of ['lance', 'chargerifle', 'bubble', 'quarry']) {
    assert.ok(loop.refresh(id, .08, 0));
    const voice = loop.voice, count = nodes.length;
    for (let frame = 1; frame <= 90; frame++) {
      ctx.currentTime += 1 / 60;
      loop.refresh(id, Math.min(1, frame / 40), 0);
    }
    assert.equal(nodes.length, count, 'a hold reuses its graph');
    assert.ok(voice.sources.every(s => s.started && s.end < ctx.currentTime + .2));
    assert.deepEqual(voice.volume.gain.ramp, [0, voice.end]);
    timbres.add(voice.sources.map(s => s.frequency.target).join());
    loop.stop();
    ctx.currentTime += .01;
    loop.refresh(id, .2, 0);
    assert.ok(loop.voice === voice && voice.end > ctx.currentTime + .1);
    ctx.state = 'suspended';
    assert.equal(loop.refresh(id, 1, 0), false);
    assert.ok(voice.end <= ctx.currentTime + .022);
    ctx.state = 'running';
    ctx.currentTime += .2;
    loop.refresh(id, 1, 0);
    assert.ok(voice.sources.every(s => s.disconnected));
  }
  assert.equal(timbres.size, 4);
} finally {
  loop.dispose();
  pool.disposeAll();
}
assert.ok(nodes.every(n => n.disconnected), 'pool disposal disconnects the entire charge graph');
console.log('Infantry audio passed: shipped banks, take rotation, cadence, remote/local timing, trigger, charge and disposal.');
