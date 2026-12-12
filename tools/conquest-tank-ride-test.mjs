// The driver's real device bridge, seat handoff and camera use the same
// signed inputs and presented positions as a Conquest round.
import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3 } from '../public/js/vendor/three.module.js';
import { Input } from '../public/js/engine/input.js';
import { NetClient } from '../public/js/engine/netclient.js';
import { CameraShake } from '../public/js/engine/camera-shake.js';
import { VehicleController } from '../public/js/session/vehicle-controller.js';
import { WeaponWheelController } from '../public/js/session/weapon-wheel-controller.js';
import { VehicleCamera, seatEyeWorld } from '../public/js/session/vehicle-camera.js';
import { setVehicleGeometryOverride } from '../public/js/vehicles/voxel-model/geometry-profile.js';
import { stepTankDrive } from '../shared/vehicle-handling/tank.js';
import { vehicleDef } from '../shared/vehicle-defs.js';
import { WEAPON_IDS } from '../shared/combatmath.js';

const row = { id: 'track', type: 'tank', team: 'alpha', x: 0, y: 7, z: 0, yaw: 0, pitch: 0, speed: 0, hp: 750 };
const frame = { row, seatId: 'driver' };
const camera = () => new PerspectiveCamera(70, 16 / 9, 0.1, 150);
const near = (a, b, e = 1e-8) => assert.ok(Math.abs(a - b) < e, `${a} vs ${b} (tolerance ${e})`);
const select = (view, name) => view.setView('tank', 'driver', name, { remember: false });

// Keep analogue corrections through the client and on the wire, including
// values below the infantry movement threshold. The pad is a standard stick.
{
  const input = new Input({});
  const events = new EventTarget();
  const controller = new VehicleController({ eventTarget: events, camera: camera(), inputBlocked: () => input.wheelActive });
  const net = new NetClient(), sent = [];
  net.ws = { readyState: 1, send: data => sent.push(JSON.parse(data)) };
  const enter = seat => {
    controller.sync({ self: { id: 'me', state: 'alive', vehicleId: row.id }, enabled: true,
      vehicles: [{ ...row, seatOccupants: { [seat]: 'me' } }] });
    input.setTouchContext({ vehicleSeated: true, vehicleType: 'tank', vehicleId: row.id,
      vehicleSeatId: seat, vehicleRole: seat, vehicleCanDrive: controller.isDriver });
  };
  const drive = () => controller.controls(input.getKeys());
  try {
    input.fallback = true;
    controller.sync({ self: { id: 'me', state: 'alive', team: 'alpha', x: 0, y: 7, z: 1 }, enabled: true, vehicles: [row] });
    const key = (type, code) => events.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { code }));
    key('keydown', 'KeyT');
    input._requestWheel('key');
    assert.ok(input.wheelActive);
    key('keyup', 'KeyT');
    key('keydown', 'F1');
    assert.equal(key('keydown', 'F5'), false, 'a blocked seat key must not reload the page');
    assert.equal(controller.consumeAction(), null, 'the first wheel frame owns the pending tap and seat keys');
    input.setWeaponWheelOpen(true);
    key('keydown', 'KeyT');
    key('keyup', 'KeyT');
    assert.equal(controller.queueInteract(), false);
    assert.equal(controller.padInteract({ pressed: true, held: true }), false);
    input.setWeaponWheelOpen(false);
    controller.padInteract();
    assert.equal(controller.consumeAction(), null, 'the wheel cannot leave a delayed board request');
    key('keydown', 'KeyT');
    key('keyup', 'KeyT');
    assert.deepEqual(controller.consumeAction(), { type: 'enter', vehicleId: row.id });
    enter('driver');
    assert.ok(controller.view.firstPerson, 'seat visibility must be right before the first frame');
    input._requestWheel('key');
    events.dispatchEvent(Object.assign(new Event('mousedown'), { button: 2 }));
    assert.equal(controller.opticHeld, false);
    input.setWeaponWheelOpen(false);
    input._onTouchMove({ x: -0.13, y: -0.64, magnitude: 0.65 });
    input._onTouchHold('jump', true);
    net.sendInput({ keys: {}, ...drive() });
    const cmd = sent.at(-1);
    assert.equal(cmd.vehicleThrottle, 0.64);
    assert.equal(cmd.vehicleSteer, -0.13);
    assert.equal(cmd.vehicleBrake, 1);
    assert.deepEqual(controller.driveInput, { throttle: 0.64, steer: -0.13, brake: 1 });
    input._onTouchHold('jump', false);
    input._onTouchMove({});
    const pad = { id: 'pad', connected: true, mapping: 'standard', axes: [0.45, 0.58, 0, 0], buttons: [] };
    input._pad.navigator = { getGamepads: () => pad.connected ? [pad] : [] };
    input.poll(1000, 1 / 60);
    const partial = drive();
    assert.ok(partial.vehicleThrottle < 0 && partial.vehicleThrottle > -1);
    assert.ok(partial.vehicleSteer > 0 && partial.vehicleSteer < 1);
    input.keys.forward = true;
    assert.equal(drive().vehicleThrottle, 1);
    assert.equal(drive().vehicleSteer, partial.vehicleSteer);
    input.keys.forward = false;
    pad.connected = false;
    input.poll(1017, 1 / 60);
    assert.equal(drive().vehicleSteer, 0);
    assert.equal(drive().vehicleThrottle, 0);
    const clamped = controller.controls({ vehicleSteer: 6, vehicleThrottle: NaN, back: true, jump: false, brake: true });
    assert.deepEqual([clamped.vehicleSteer, clamped.vehicleThrottle, clamped.vehicleBrake], [1, -1, 1]);
    events.dispatchEvent(new Event('blur'));
    assert.equal(controller.driveInput, null);
    select(controller.view, 'chase');
    controller.controls({ forward: true });
    controller._setOptic(true);
    controller.updateCamera(1 / 60, row);
    assert.ok(controller.requestSeat(1));
    enter('commander');
    assert.equal(controller.view.firstPerson, true);
    assert.equal(controller.renderRow, null);
    assert.equal(controller.opticHeld, false);
    assert.equal(controller.view.zoom, 1);
    assert.equal(controller.driveInput, null);
    assert.equal(controller.consumeAction(), null);
    assert.ok(!('vehicleThrottle' in controller.controls({ forward: true, vehicleThrottle: 1 })));
    controller.updateCamera(1 / 60, { ...row, id: 'old', x: 100 });
    assert.equal(controller.renderRow, null, 'discard an old hull during a seat hand-off');
    assert.ok(Math.abs(controller.camera.position.x) < 3);
    controller.reset();
    near(controller.camera.fov, 70);
  } finally { controller.dispose(); input.dispose(); }
}

// The vehicle listens in capture phase, before Input. Run both handlers on
// the same event, including a complete wheel gesture between two frames.
{
  const input = new Input({});
  input.fallback = input._locked = true;
  const self = { id: 'guest', state: 'alive', team: 'alpha', x: 0, y: 7, z: 1, owned: ['rifle', 'revolver', 'knife'] };
  let now = 0, enabled = true;
  const controller = new VehicleController({ eventTarget: null, camera: camera(), now: () => now,
    inputBlocked: () => !enabled || input.wheelActive || input.uiCaptured });
  const picks = [];
  const wheel = new WeaponWheelController({ input,
    hud: { weaponWheelRadius: () => 100, weaponWheelHighlight: () => 0, setWeaponWheelState() {} },
    getContext: () => ({ self, enabled, alive: true, match: { mode: 'conquest', phase: 'live' },
      weapon: { slot: 0, ammoOf: () => ({ mag: 2, reserve: 2 }), forceWeapon: slot => picks.push(WEAPON_IDS[slot]) } }) });
  const key = (code, down) => {
    const event = { code, repeat: false, preventDefault() { this.defaultPrevented = true; } };
    if (down) { controller._keyDown(event); input._onKeyDown(event); }
    else { controller._keyRelease(event); input._onKeyUp(event); }
  };
  const tick = () => {
    input.poll(now);
    if (input.wheelActive || !enabled || input.uiCaptured) controller.cancelInteraction();
    wheel.sync();
    controller.padInteract(null, enabled);
  };
  const gameplay = value => { enabled = value; input.setGameplayEnabled(value); };
  const nearby = { self, enabled: true, vehicles: [row] };
  try {
    controller.sync(nearby);
    key('KeyT', true);
    now = 12;
    key('KeyK', true);
    key('Digit2', true);
    key('KeyK', false);
    assert.ok(input.wheelActive);
    now = 22;
    tick();
    assert.deepEqual(picks, ['revolver']);
    assert.ok(!input.wheelActive);
    now = 35;
    key('KeyT', false);
    key('Digit2', false);
    assert.equal(controller.consumeAction(), null, 'a one-frame wheel choice cannot also board a nearby vehicle');

    now = 200;
    gameplay(false);
    key('KeyT', true);
    tick();
    now = 290;
    gameplay(true);
    key('KeyT', false);
    assert.equal(controller.consumeAction(), null, 'menu keydown does not arm a tap on resume');
    key('KeyT', true);
    controller.padInteract({}, false);
    key('KeyT', false);
    assert.equal(controller.consumeAction(), null, 'disabled input cancels a held keyboard interaction');
    key('KeyT', true);
    controller.padInteract({ pressed: true, held: true });
    controller.sync({ ...nearby, self: { ...self, state: 'dead' } });
    controller.sync(nearby);
    key('KeyT', false);
    controller.padInteract({});
    assert.equal(controller.consumeAction(), null, 'death on foot clears both holds');
    key('KeyT', true);
    tick();
    key('KeyT', false);
    assert.deepEqual(controller.consumeAction(), { type: 'enter', vehicleId: row.id }, 'guest without a pad can board across frames');
    controller.sync({ ...nearby, vehicles: [{ ...row, seatOccupants: { driver: self.id } }] });
    gameplay(false);
    key('KeyV', true);
    key('KeyV', false);
    assert.equal(controller.view.view, 'cockpit', 'settings block the camera shortcut');
    gameplay(true);
    input.setUiCapture({});
    key('KeyV', true);
    key('KeyV', false);
    assert.equal(controller.view.view, 'cockpit');
    assert.equal(controller.queueInteract(), false);
    input.setUiCapture(null);
    assert.ok(controller.requestSeat(1), 'touch seat selection works once the overlay is dismissed');
    assert.deepEqual(controller.consumeAction(), { type: 'seat', seatId: 'commander' });
  } finally { controller.dispose(); input.dispose(); }
}

// Framing and collision. The level horizon is independent of inertial motion.
{
  setVehicleGeometryOverride({ roundDetail: 'full' });
  const cam = camera();
  let wall = false;
  const view = new VehicleCamera({ camera: cam, raycast: (origin, dir) =>
    wall && dir.z > 0 && origin.x > 0.05 ? { t: 1.8 } : null });
  select(view, 'action');
  view.update(1 / 60, frame);
  const level = cam.position.y, close = view.focus.distanceTo(cam.position);
  view.update(1 / 60, { ...frame, aimPitch: -0.3 });
  assert.ok(cam.position.y > level + 1.8, 'looking down raises the eye above the rear of the body');
  near(cam.rotation.x, -0.3);
  cam.aspect = 390 / 844;
  for (let i = 0; i < 60; i++) view.update(1 / 60, frame);
  assert.ok(view.focus.distanceTo(cam.position) > close + 2, 'portrait framing clears the broad sides');
  const { halfLength, halfWidth } = vehicleDef('tank').collider;
  for (const yaw of [0, Math.PI / 3, Math.PI / 2]) {
    view.update(1 / 60, { ...frame, row: { ...row, yaw } });
    for (const x of [-halfWidth, halfWidth]) for (const z of [-halfLength, halfLength]) {
      const corner = new Vector3(x, 0, z).applyAxisAngle(new Vector3(0, 1, 0), yaw);
      corner.y += row.y;
      assert.ok(Math.abs(corner.project(cam).x) < 0.95, 'the entire turn fits in the phone viewport');
    }
  }
  cam.aspect = 16 / 9;
  select(view, 'chase');
  view.update(1 / 60, frame);
  assert.ok(view.focus.distanceTo(cam.position) > close);
  wall = true;
  view.update(1 / 60, frame);
  near(view.focus.distanceTo(cam.position), 1.5);
  assert.ok(cam.position.y > row.y + 3.3, 'a corner retracts the camera above the cabin');
  wall = false;
  view.update(1 / 60, frame);
  const recovering = view.focus.distanceTo(cam.position);
  assert.ok(recovering > 1.5 && recovering < 4, 'release softly after the obstacle');
  view.update(1 / 60, { ...frame, optic: true });
  view.update(1 / 60, frame);
  near(view.focus.distanceTo(cam.position), 9.5);
  const shake = new CameraShake();
  const beside = new VehicleCamera({ camera: camera(), shake, raycast: (origin, dir) =>
    dir.z > 0 && origin.x > 0.6 && origin.y < row.y + 2.5 ? { t: 4 } : null });
  select(beside, 'action');
  for (let i = 0; i < 60; i++) beside.update(1 / 60, frame);
  assert.ok(beside.focus.x < -0.5 && beside.focus.x > -0.8, 'a low wall nudges the camera toward the open side');
  near(beside.camera.rotation.y, 0);
  shake.setReducedMotion(true);
  beside.update(1 / 60, frame);
  near(beside.focus.x, 0);
  setVehicleGeometryOverride({ roundDetail: 'low' });
  let rays = 0;
  const low = new VehicleCamera({ camera: camera(), raycast: () => { rays++; return null; } });
  select(low, 'chase');
  low.update(1 / 30, frame);
  assert.equal(rays, 2, 'low-detail keeps the centre and floor checks');
  setVehicleGeometryOverride(null);
}

// The same drive at several frame rates should produce the same direction
// and scale of suspension response, with no bob when parked.
function ride(hz) {
  const cam = camera(), view = new VehicleCamera({ camera: cam }), state = { ...row };
  select(view, 'chase');
  view.update(1 / hz, frame);
  const segment = input => {
    for (let i = 0; i < hz / 2; i++) {
      stepTankDrive(state, input, 1 / hz);
      // Real snapshots publish the two track speeds rather than yawRate.
      const { yawRate, ...snapshot } = state;
      view.update(1 / hz, { ...frame, row: snapshot });
      near(cam.rotation.z, 0);
      near(cam.rotation.y, 0);
      assert.ok(Math.abs(view.focus.x) < 0.34 && Math.abs(view.focus.z) < 0.34);
    }
    return view.focus.clone();
  };
  const launch = segment({ throttle: 1 });
  const corner = segment({ throttle: 1, steer: 1 });
  const stop = segment({ brake: 1 });
  assert.ok(launch.z > 0.04 && stop.z < -0.04);
  assert.ok(corner.x < -0.04);
  state.x = 100;
  state.speed = state.yawRate = 0;
  view.update(1 / hz, { ...frame, row: state });
  near(view.focus.x, state.x);
  near(view.focus.z, 0);
  return [launch, corner, stop];
}
const baseline = ride(60);
for (const hz of [24, 30, 144]) ride(hz).forEach((value, i) => assert.ok(value.distanceTo(baseline[i]) < 0.025));

{
  const cam = camera(), shake = new CameraShake(), view = new VehicleCamera({ camera: cam, shake });
  const bounce = { ...row, cabPitch: 0.045, cabRoll: -0.03, cabHeave: 0.05, speed: 11 };
  const eye = new Vector3(...seatEyeWorld(bounce, 'driver'));
  view.update(1 / 60, { ...frame, row: bounce });
  const movement = eye.distanceTo(cam.position);
  assert.ok(movement > 0.01 && movement < 0.08);
  near(cam.rotation.z, 0);
  shake.setReducedMotion(true);
  for (let i = 0; i < 120; i++) view.update(1 / 60, { ...frame, row: bounce });
  near(eye.distanceTo(cam.position), 0);
  near(cam.fov, 70, 0.001);
  select(view, 'driver');
  view.update(1 / 60, { ...frame, row: bounce });
  near(cam.rotation.x, 0);
  near(cam.rotation.z, 0);
}
console.log('Tank ride: device input, handoff, framing, wall clearance, motion at 24/30/60/144 Hz and reduced motion passed.');
