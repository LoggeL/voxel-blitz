// Titan movement and combat events through the production presenters, budget and voice pool.
import assert from 'node:assert/strict';
import { Group } from '../public/js/vendor/three.module.js';
import { METAL } from '../shared/world/blocks.js';
import { TITAN_PHASE, TITAN_ABILITIES } from '../shared/titan-contract.js';
import { VEHICLE_WEAPONS } from '../shared/vehicle-defs.js';
import { VoicePool } from '../public/js/audio/voices.js';
import { VehicleAudio, TITAN_AUDIO } from '../public/js/vehicles/vehicle-audio.js';
import * as presentation from '../public/js/titanfall/titan-presentation.js';
import { TITAN_EVENT_FX } from '../public/js/titanfall/titan-ability-events.js';
import * as projectiles from '../public/js/titanfall/titan-projectile-views.js';
import * as drop from '../public/js/titanfall/titanfall-drop-fx.js';

const listener = [50, 0, 100], near = [55, 0, 103];
const row = { id: 'hull', x: 55, y: 0, z: 103, type: 'titan_ion', seatOccupants: { driver: 'me' },
  mounts: [[0, 0, 1, 0, 0, 0]], tw: [0, 0, 0, 0, 0, TITAN_PHASE.idle] };
const item = { id: row.id, root: new Group(), row, model: { chassis: 'atlas' } };
item.root.position.fromArray(near);
const view = { item: () => item, mountWorldPose: () => ({ origin: [0, 0, -3] }) };
const calls = [];
const sink = Object.fromEntries(['titanShot', 'titanCue', 'titanImpact', 'titanFootfall', 'titanLanding']
  .map(name => [name, (...args) => calls.push([name, ...args])]));
presentation.setTitanWorld({ view, selfId: () => 'me', audio: sink, getBlock: (_x, y) => y < 0 ? METAL : 0 });
projectiles.setProjectileSinks({ audio: sink });
try {
  const shot = { kind: 'shoot', vehicleId: row.id, vehicleWeapon: 'splitter', o: [0, 0, 0] };
  const path = [{ o: shot.o, end: [0, 0, -VEHICLE_WEAPONS.splitter.range] }];
  presentation.onEvent({ ...shot, paths: [path] });
  assert.equal(calls.length, 1, 'a maximum-range trace must stay silent at its endpoint, even during arm recoil');
  presentation.onEvent({ kind: 'titan_ability', ability: 'vortexThrow', vehicleId: row.id });
  presentation.onEvent({ ...shot, ability: 'vortexThrow', paths: [path, path] });
  assert.equal(calls.length, 2, 'the ability and its shoot event give a single sound');
  assert.equal(calls[1][3].ability, 'vortexThrow');
  assert.equal(calls[1][3].split, false, 'returned shots are not an ADS split');
  assert.deepEqual(calls[1][2], shot.o, 'the ability follows the event anchor');
  calls.length = 0;
  presentation.onEvent({ kind: 'titan_ability', ability: 'cluster', vehicleId: row.id });
  presentation.onEvent({ kind: 'projectileLaunch', type: 'cluster', vehicleId: row.id, o: near });
  assert.deepEqual(calls, [['titanCue', 'cluster', near, { self: true }]]);
  calls.length = 0;
  const melee = { kind: 'titan_ability', ability: 'melee', vehicleId: 'other' };
  presentation.onEvent({ ...melee, target: null });
  presentation.onEvent({ ...melee, target: row.id });
  presentation.onEvent({ ...melee, target: row.id, ability: 'execution' });
  presentation.onEvent({ ...melee, target: row.id, executed: true });
  assert.deepEqual(calls, [TITAN_EVENT_FX.melee.strike, TITAN_EVENT_FX.melee.executionStrike]
    .map(delay => ['titanCue', 'meleeHit', near, { self: true, delay }]), 'misses stay silent and executions strike once');
  calls.length = 0;
  presentation.onEvent({ kind: 'titan_ability', ability: 'tripwireTrigger', vehicleId: row.id, mines: [[1, 0, 0], near, [2, 0, 0]] });
  presentation.onEvent({ kind: 'titan_ability', ability: 'phaseDash', vehicleId: row.id, x: 8, y: 1, z: 2 });
  assert.deepEqual(calls, [['titanCue', 'tripwireTrigger', near], ['titanCue', 'phaseDash', [8, 1, 2], { self: true }]]);
  calls.length = 0;
  projectiles.onEvent({ kind: 'projectileExplode', type: 'flightRocket', x: 5, y: 1, z: 2, radius: 2.5 });
  projectiles.onEvent({ kind: 'projectileExplode', type: 'cluster', x: 6, y: 1, z: 2, radius: 4 });
  for (let frame = 0; frame < 20; frame++) projectiles.frame(0.25);
  assert.deepEqual(calls.map(c => c[1]), ['flightRocket', 'cluster',
    ...Array(TITAN_ABILITIES.titan_northstar.ordnance.bursts - 1).fill('clusterBurst')]);
  calls.length = 0;
  for (const type of ['flightRocket', 'cluster', 't203']) {
    projectiles.onEvent({ kind: 'projectileExplode', type, x: 5, y: -3, z: 2, radius: 0.15 });
  }
  for (let frame = 0; frame < 20; frame++) projectiles.frame(0.25);
  assert.equal(calls.length, 0, 'out-of-world removals cannot start a blast or leave audible sub-bursts');
  item.model.animate = (_, state) => state.events.push({ type: 'footfall', x: 55, y: 0, z: 103 });
  presentation.update(item, row, 1 / 60);
  assert.equal(calls.pop()[3].surface, 'metal', 'surface under the planted foot reaches audio');
  item.model.animate = (_, state) => state.events.push({ type: 'land', x: 55, y: 0, z: 103 });
  row.tw[5] = TITAN_PHASE.landed;
  presentation.update(item, row, 1 / 60);
  drop.impact(item);
  drop.impact(item);
  assert.equal(calls.length, 1, 'rig, touchdown and landed row share one drop');
  assert.equal(calls[0][3].surface, 'metal');
  assert.ok(calls[0][3].titanfall && calls[0][3].delay > 0);
} finally {
  projectiles.dispose();
  presentation.dispose();
}

// Minimal recording context. The same VoicePool used by sfx owns all transient outputs.
const nodes = [], materials = [], routes = [];
class Param {
  events = [];
  setValueAtTime(...args) { this.events.push(['set', ...args]); }
  linearRampToValueAtTime(...args) { this.events.push(['ramp', ...args]); }
  exponentialRampToValueAtTime(...args) { this.events.push(['exp', ...args]); }
  setTargetAtTime(...args) { this.events.push(['target', ...args]); }
  cancelScheduledValues() {}
}
function node(kind) {
  const n = { kind, connect(target) { return target; }, disconnect() { this.closed = true; },
    start(time, offset) { this.startAt = time; this.offset = offset; }, stop(time) { this.stopAt = time; } };
  for (const key of ['gain', 'frequency', 'detune', 'playbackRate', 'Q', 'positionX', 'positionY', 'positionZ']) n[key] = new Param();
  nodes.push(n);
  return n;
}
const ctx = { state: 'running', currentTime: 0, sampleRate: 48000, createPanner: () => node('panner'),
  createGain: () => node('gain'), createBiquadFilter: () => node('filter'), createOscillator: () => node('osc'),
  createBufferSource: () => node('buffer'), decodeAudioData: async () => ({ duration: 1.6 }) };
const engine = { ctx, bus: node('bus'), noiseBuffer: { duration: 1 }, ensure: () => true, _registerVoicePool() {},
  environmentGraph(opts) { routes.push(opts); return null; } };
const pool = new VoicePool(engine);
const samples = { getBuffer: () => ({}), play(slot, _out, opts) { materials.push({ slot, ...opts }); return true; } };
const audio = new VehicleAudio({ objectiveAudio: () => ({ engine, pool, samples }) });
const titan = audio.titan;
try {
  titan.listener = listener;
  for (let i = 0; i < TITAN_AUDIO.impactBudget; i++) audio.titanImpact('leadwall', [500, 0, 0]);
  audio.titanImpact('leadwall', near);
  assert.equal(routes.length, 1, 'out-of-range pellets do not consume local impact slots');
  assert.ok(routes[0].environment);
  for (const key of ['positionX', 'positionY', 'positionZ']) {
    const panner = nodes.find(n => n.kind === 'panner');
    assert.equal(panner[key].events[0][0], 'set', 'a moving source starts in place');
  }
  for (let i = 0; i < 2; i++) audio.titanFootfall(near, 1, { chassis: 'ogre', surface: 'wood' });
  const steps = materials.filter(take => take.slot.startsWith('movement.footstep.wood.'));
  assert.equal(steps.length, 2);
  assert.notEqual(steps[0].slot, steps[1].slot);
  assert.ok(steps.every(take => take.rate < 0.65));
  assert.ok(materials.some(take => take.slot.startsWith('pickaxe.dig.metal.') && take.delay > 0.04));
  audio.titanLanding(near, 2, { surface: 'metal', titanfall: true, delay: 0.25 });
  assert.ok(materials.slice(-2).every(take => take.delay >= 0.25), 'contact and suspension share the drop delay');
  const beforeRocket = nodes.length;
  audio.titanImpact('flightRocket', near);
  assert.ok(nodes.slice(beforeRocket).some(n => n.kind === 'osc'), 'rockets have a voice while their bank loads');
  const beforeMelee = nodes.length;
  audio.titanCue('meleeHit', near, { delay: TITAN_EVENT_FX.melee.strike });
  assert.ok(nodes.slice(beforeMelee).some(n => n.kind === 'osc' && n.startAt >= TITAN_EVENT_FX.melee.strike));
  await audio.loadTitanBank({ 'tf.railgun.hold.1': '/hold', 'tf.railgun.charge.1': '/charge' },
    async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(16) }));
  const present = (value, self = true) => titan.update([{ row: { type: 'titan_northstar', mounts: [[0, 0, 1, 0, 0, value]] },
    id: 'hull', pos: near, distance: 6, self }], listener, ctx.currentTime);
  present(100);
  const old = titan.weapon.get('hull').hold;
  assert.ok(old.source.loop);
  audio.titanShot('railgun', near, { vehicleId: 'hull', self: true, charge: 1 });
  present(100);
  assert.ok(Number.isFinite(old.source.stopAt));
  assert.equal(titan.weapon.get('hull').hold, null, 'a stale snapshot after firing must not restore the hold');
  present(0);
  present(100);
  const next = titan.weapon.get('hull').hold;
  assert.ok(next && next !== old);
  present(100, false);
  assert.ok(Number.isFinite(next.source.stopAt), 'leaving the seat retires the dry voice');
  const remote = titan.weapon.get('hull'), route = remote.route;
  assert.ok(route && remote.sink === titan.loops.get('hull').sink, 'remote charge and drive share a moving route');
  const remoteHold = remote.hold;
  assert.equal(routes.filter(v => v.acousticKind === 'titanDrive').length, 1);
  present(100, false);
  assert.equal(remote.route, route, 'refresh keeps the previous route');
  pool.release(route);
  ctx.currentTime += 0.3;
  present(100, false);
  assert.ok(remote.route && remote.route !== route && remote.hold === remoteHold, 'reacquiring a stolen route preserves the loop');
  const fan = titan.loops.get('hull').fan;
  audio.unloadTitanBank();
  assert.ok(Number.isFinite(fan.stopAt));
  assert.equal(titan.outputs.size, 0);
  assert.equal(pool._voices.length, 0, 'no transients after leaving the mode');
  present(100);
  const fallback = titan.weapon.get('hull').wind;
  assert.ok(fallback.synth && fallback.air.loop, 'the synth fills in when the bank is absent');
  present(0);
  assert.ok(Number.isFinite(fallback.source.stopAt) && fallback.air.stopAt === fallback.source.stopAt);
} finally {
  audio.dispose();
  pool.disposeAll();
}
console.log('Titan audio passed for planted surfaces, delayed drop, ability dispatch, cluster scatter, position, charge and voice cleanup.');
