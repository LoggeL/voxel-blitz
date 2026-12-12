// Vehicle presentation only. Exercise the actual generated PCM and the
// snapshot-to-sound transitions shared by Conquest and the other modes.
import assert from 'node:assert/strict';
import { bastionSpeed, driveState, heavyMotorTexture, motorTexture, tankDriveMix } from '../public/js/audio/vehicle-engines.js';
import { VehicleAudio, VEHICLE_AUDIO } from '../public/js/vehicles/vehicle-audio.js';
import { VEHICLE_STATUS } from '../shared/conquest-contract.js';
import { AIR, ASPHALT, CORRUGATED_STEEL, GRAVEL, MUD } from '../shared/world/blocks.js';

function texture(pcm) {
  let energy = 0, changes = 0, sum = 0;
  for (let i = 0; i < pcm.length; i++) {
    energy += pcm[i] ** 2;
    changes += (pcm[i] - pcm[i ? i - 1 : pcm.length - 1]) ** 2;
    sum += pcm[i];
  }
  const rms = Math.sqrt(energy / pcm.length);
  const step = Math.sqrt(changes / pcm.length);
  assert.ok(rms > 0.15 && rms < 0.35, 'audible, with headroom for modulation');
  assert.ok(Math.abs(sum / pcm.length) < 0.01, 'low DC offset');
  assert.ok(Math.abs(pcm[0] - pcm.at(-1)) < 2 * step, 'no large step at the loop point');
  return step / rms;
}
assert.ok(texture(motorTexture(true)) > texture(motorTexture(false)) * 1.6, 'drone blades have more high-frequency energy than exhaust');
texture(heavyMotorTexture());

{
  const voice = { kind: 'jeep', last: 0 };
  for (const speed of [5.9, 6.1, 5.9, 6.1]) {
    const drive = driveState(voice, speed, false, voice.last += 0.05);
    assert.equal(drive.shift, 0, 'quantization around the gear boundary does not cause repeated shifts');
  }
  const up = driveState(voice, 6.8, false, 0.25);
  assert.ok(up.shift > 0 && up.load > 0);
  assert.ok(driveState(voice, 6.8, false, 0.27).load > 0, 'a repeated snapshot preserves acceleration');
  assert.equal(driveState(voice, 6.8, false, 0.6).load, 0);
  assert.ok(driveState(voice, 5.9, false, 0.65).load < 0);
  assert.equal(voice.gear, 1, 'coasting just below the upshift threshold keeps the gear');
  driveState(voice, 4.8, false, 0.7);
  assert.equal(voice.gear, 0);
  assert.equal(driveState(voice, 8, true, 0.75).shift, 0, 'no reverse upshift');

  const walker = { last: 0 };
  assert.equal(bastionSpeed(walker, [0, 0, 0], 0), 0);
  assert.equal(bastionSpeed(walker, [0.5, 0, 0], 0.125), 4);
  assert.equal(bastionSpeed(walker, [10, 0, 0], 1), 0, 'no movement inferred after a long pause');
}

// Exercise the same motion model for the sampled engine and the fallback.
function tank(self = true) {
  const voice = { kind: 'tank', self };
  return (at, speed, extra = {}, options = {}) => {
    const treads = { left: speed, right: speed, y: 1, pitch: 0, roll: 0, ...extra };
    const mix = tankDriveMix(voice, Math.abs(speed), Math.max(Math.abs(treads.left), Math.abs(treads.right)),
      { reverse: speed < 0, treads, ...options }, at);
    voice.last = at;
    return mix;
  };
}
{
  const accelerate = tank(), slow = tank();
  assert.equal(accelerate(0, 3.8).jolt, 0, 'entering an already moving hull has no suspension hit');
  slow(0, 4.2);
  const pull = accelerate(0.05, 4), brake = slow(0.05, 4), cruise = tank()(0, 4);
  assert.ok(pull.rev > cruise.rev && brake.rev < cruise.rev && pull.rpm > brake.rpm);
  assert.equal(pull.trackRate, brake.trackRate, 'rolling sound stays at road speed on lift-off');
  assert.ok(brake.scrape > pull.scrape && brake.tracks > pull.tracks);
  const coast = tank()(0, 4, {}, { occupied: false });
  assert.ok(coast.idle === 0 && coast.rev === 0 && coast.tracks > 0);
  assert.ok(tank()(0, 4, { pitch: 0.2 }).power > cruise.power);
  assert.ok(tank()(0, -4, { pitch: -0.2 }).power > tank()(0, -4, { pitch: 0.2 }).power);
  const turn = { left: -1.3, right: 1.3 };
  const pivot = tank()(0, 0, turn);
  assert.ok(pivot.tracks > 0 && pivot.scrape > 0 && pivot.power > 0 && pivot.balance > 0);
  assert.ok(tank()(0, 0, { left: 1.3, right: -1.3 }).balance < 0);
  assert.ok(tank()(0, -5, { left: -6, right: -4 }).balance < 0, 'faster track on the left when reversing');
  assert.equal(tank(false)(0, 0, turn).balance, 0, 'the exterior world panner owns direction');
}
{
  const drive = tank();
  assert.equal(drive(0, 0).tracks, 0);
  assert.ok(drive(0.1, 0.6).jolt > 0);
  assert.equal(drive(0.15, 0.6, { y: 1.5 }).jolt, 0, 'no rapid rattle after take-up');
  assert.equal(drive(0.2, 0.6, { y: 1.5 }).jolt, 0);
  assert.ok(drive(0.4, 0.6).jolt > 0, 'vertical travel on a rough road');
  assert.ok(drive(0.6, 0.3).jolt === 0 && drive(0.75, 0).jolt > 0);
  for (const [i, speed] of [0.1, 0, 0.12, 0].entries()) assert.equal(drive(0.8 + i * 0.1, speed).jolt, 0);
  assert.equal(drive(1.7, 0.8).jolt, 0, 'no onset from a stale or discontinuous snapshot');
  assert.equal(drive(1.75, 12).jolt, 0);
}

function fixture(options) {
  const calls = [];
  const sfx = new Proxy({}, { get: (_, name) => (...args) => { calls.push([name, ...args]); } });
  const scene = new VehicleAudio(sfx, options);
  return {
    tick(now, ...rows) { scene.update(rows, [0, 0, 0], { now, self: { id: 'me' } }); },
    named(name) { return calls.filter(c => c[0] === name).map(c => c.slice(1)); },
  };
}

{
  let probes = 0, terrain;
  const { tick, named } = fixture({ getBlock(x, y) {
    probes++;
    return y === 0 ? terrain ?? (x < 0 ? ASPHALT : GRAVEL) : AIR;
  } });
  const rig = { type: 'tank', id: 't', hp: 300, x: 0, y: 1, z: -7, yaw: 0, speed: 0, occupantId: 'me' };
  const steer = { ...rig, leftTrackSpeed: -1, rightTrackSpeed: 1 };
  const latest = () => named('vehicleLoop').at(-1)[3].treads;
  tick(0, rig, { ...steer, id: 'far', z: -600, occupantId: 'other' });
  assert.equal(probes, 0, 'parked and inaudible vehicles skip terrain probes');
  tick(0.02, steer);
  const mixed = latest();
  assert.ok(mixed.left === -1 && mixed.right === 1 && mixed.road.grit === 0.5, 'both contacts sampled during pivot');
  assert.equal(probes, 4);
  terrain = MUD;
  tick(0.06, steer);
  assert.equal(probes, 4, 'multiple presentations reuse the same terrain');
  tick(0.14, steer);
  const mud = latest();
  terrain = CORRUGATED_STEEL;
  tick(0.26, steer);
  const steel = latest();
  assert.ok(mud.road.hardness < mixed.road.hardness && mixed.road.hardness < steel.road.hardness);
  const soft = tank()(0, 0, mud), hard = tank()(0, 0, steel), ford = tank()(0, 0, mud, { wading: true });
  assert.ok(soft.grit > hard.grit && soft.tracks < hard.tracks && soft.scrape < hard.scrape);
  assert.ok(ford.grit === 0 && ford.tracks < soft.tracks && ford.scrape < soft.scrape);

  // A fixed view during a pivot starts a second motor loop. Prevent it
  // from drowning out the treads or jumping up as steering is released.
  tick(0.31, { ...steer, yaw: 0.04, turretYaw: 0 });
  assert.ok(named('vehicleTurret').at(-1)[3].steering);
  tick(0.36, { ...rig, yaw: 0.04, turretYaw: 0 });
  assert.ok(named('vehicleTurret').at(-1)[3].steering);
  tick(0.8, { ...rig, yaw: 0.04, turretYaw: 0.1 });
  assert.equal(named('vehicleTurret').at(-1)[3].steering, false, 'stationary view movement keeps its normal mix');
}

const jeep = { id: 'j', type: 'jeep', hp: 300, x: 0, y: 0, z: -10, yaw: 0, speed: -6, occupantId: 'me' };
{
  const { tick, named } = fixture();
  const traffic = Array.from({ length: 5 }, (_, i) => ({ ...jeep, id: i, occupantId: i, z: -1 - i }));
  tick(0, ...traffic, jeep);
  const engines = named('vehicleLoop');
  assert.equal(engines.length, VEHICLE_AUDIO.maxEngineLoops);
  const own = engines.find(c => c[0] === 'conquest:j')[3];
  assert.ok(own.self && own.reverse && own.velocity[2] === 6, 'own cabin survives nearby traffic and has signed motion');
  tick(0.1, { ...jeep, occupantId: null, seatOccupants: { 'front-passenger': 'me' } });
  assert.equal(named('vehicleHatch').length, 0, 'no door on a seat switch');
  tick(0.2, { ...jeep, seatOccupants: { 'front-passenger': 'other' } });
  tick(0.3, jeep);
  assert.deepEqual(named('vehicleHatch').map(c => c[1]), [{ enter: true, self: true }, { enter: false, self: true }]);
}

{
  const { tick, named } = fixture({ river: { points: [[-15, 33], [15, 33]], width: 20, surfaceY: 21 } });
  const ford = { ...jeep, z: 33, y: 21, speed: 12 };
  tick(0, ford);
  tick(0.05, { ...ford, yaw: 0.3 });
  assert.equal(named('vehicleWadeSplash').length, 1);
  assert.equal(named('vehicleWadeSplash')[0][1].speed, 12);
  assert.ok(named('vehicleLoop').at(-1)[3].wading);
  assert.equal(named('vehicleSkid').length, 0, 'no gravel in the river');
  tick(0.1, { ...ford, yaw: 0.6, z: 19 });
  assert.equal(named('vehicleSkid').length, 1);
  assert.equal(named('stopVehicleWade').length, 1);
}

{
  const { tick, named } = fixture();
  const drone = { type: 'fpv', id: 'f', hp: 10, x: 1, y: 2, z: 3, speed: 10 };
  tick(0, drone);
  const next = { ...drone, x: 4, y: 6 };
  tick(0.05, next);
  tick(0.07, next);
  for (const [, , , opts] of named('vehicleLoop').slice(-2)) assert.deepEqual(opts.velocity, [6, 8, 0]);
  tick(0.1, { ...next, engineOn: false });
  assert.deepEqual(named('stopVehicleLoop'), [['conquest:f']]);
}

const jet = { type: 'plane', id: 'p', hp: 350, x: -120, y: 12, z: -5, vx: 60, enginePower: 1, occupantId: 'other' };
{
  const { tick, named } = fixture();
  tick(0, { ...jet, grounded: true });
  tick(0.05, { ...jet, st: VEHICLE_STATUS.grounded });
  tick(0.1, { ...jet, occupantId: null });
  assert.equal(named('jetFlyby').length, 0);
  tick(0.15, jet);
  tick(0.2, { ...jet, x: -117 });
  assert.equal(named('jetFlyby').length, 1);
  assert.deepEqual(named('jetFlyby')[0][1], { id: 'p', delay: 2, from: [-120, 12, -5] });
  assert.deepEqual(named('moveAircraftCue').at(-1), ['p', [-117, 12, -5]]);
  tick(0.25, { ...jet, vx: -60 });
  assert.deepEqual(named('stopAircraftCue'), [['p']], 'turning back cancels an imminent pass');
  tick(0.3, jet);
  assert.equal(named('jetFlyby').length, 2, 'aborting does not consume the next pass');
  tick(0.35);
  assert.equal(named('stopAircraftCue').length, 2);
}

{
  const { tick, named } = fixture();
  [1, 0.88, 0.72, 0.84, 0.79, 0.83, 0.64, 1].forEach((enginePower, i) => {
    tick(i * 0.05, { ...jet, x: 0, occupantId: 'me', enginePower, grounded: false });
  });
  assert.equal(named('jetFlyby').length, 0);
  assert.equal(named('jetBurnerOn').length, 2, 'only a real throttle rise, no chatter or ignition on first sight');
  tick(0.4, { ...jet, x: 0, occupantId: null, grounded: false });
  assert.equal(named('vehicleHatch').length, 0, 'no closing canopy on ejection');
}

{
  const { tick, named } = fixture();
  const rotor = { ...jeep, type: 'transport', collective: 0.67 };
  tick(0, { ...rotor, rotorSpeed: 0 });
  tick(0.1, { ...rotor, rotorSpeed: 0.1 });
  tick(1, { ...rotor, rotorSpeed: 1 });
  tick(1.2, { ...rotor, rotorSpeed: 0.91, occupantId: null });
  tick(1.3, { ...rotor, rotorSpeed: 0.98 });
  assert.deepEqual(named('vehicleRotorSpool').map(c => c[1]), ['up', 'down']);
  assert.equal(named('vehicleLoop').at(-1)[3].collective, 0.67);
  assert.deepEqual(named('stopAircraftCue'), [['j']], 'restarting stops a recorded spin-down');
}

console.log('Vehicle audio passed (motor PCM, load and gearing, tread contact, suspension, cabin selection, fords, FPV motion, flyby cancellation and rotor restart).');
