import assert from 'node:assert/strict';
import { TANK_RULES as rules, stepTankDrive, stepTankTurret } from '../shared/vehicle-handling/tank.js';
import { AA_RULES } from '../shared/vehicle-handling/aa.js';

const run = (seconds, input, state = {}, hz = 60) => {
  for (let i = 0; i < Math.round(seconds * hz); i++) stepTankDrive(state, input, 1 / hz);
  return state;
};
assert(Object.isFrozen(rules));
const drive = run(1, { throttle: 1 });
assert(drive.speed > 3 && drive.speed < 4, 'Heavy hull builds speed gradually');
run(4, { throttle: 1 }, drive);
assert.equal(drive.speed, rules.speed);
run(0.5, { throttle: -1 }, drive);
assert(drive.speed > 0 && drive.speed < 10, 'Reverse input brakes before reversing');
run(4, { throttle: -1 }, drive);
assert.equal(drive.speed, -rules.reverse);
run(4, {}, drive);
assert.equal(drive.speed, 0, 'Released controls coast to a stop');
const braking = run(0.5, { throttle: 1, brake: 1 }, { speed: 6 });
assert(Math.abs(braking.speed - 2) < 1e-8, 'Space brake overrides held throttle');
run(1, { throttle: -1, brake: 1, steer: 1 }, braking);
assert.equal(braking.speed, 0, 'Brake holds hull stationary even with reverse throttle');
assert(braking.yawRate < 0, 'Brake permits differential track pivot');
const partialBrake = run(0.5, { throttle: 1, brake: 0.5 }, { speed: 6 });
assert(Math.abs(partialBrake.speed - 4) < 1e-8, 'Analog brake scales deceleration');

const right = run(1, { steer: 1 });
const left = run(1, { steer: -1 });
assert.equal(right.speed, 0);
assert(right.yaw < 0 && left.yaw > 0);
assert(-Math.sin(right.yaw) > 0, 'D turns the forward vector toward world +X');
assert(right.leftTrackSpeed > 0 && right.rightTrackSpeed < 0, 'Right pivot counter-rotates tracks');
assert(left.leftTrackSpeed < 0 && left.rightTrackSpeed > 0);
const yawBefore = right.yaw;
run(0.1, {}, right);
assert(right.yaw < yawBefore && right.yawRate < 0, 'Hull steering inertia persists briefly after release');
run(1, {}, right);
assert.equal(right.yawRate, 0);

// Short key taps should move immediately, then merge smoothly into the heavy
// acceleration already checked above. A parked vehicle must stay parked.
assert(Object.isFrozen(rules.driveResponse));
const tap = run(0.1, { throttle: 1 });
assert(tap.speed > 0.5 && tap.speed < 0.7);
assert.equal(run(0.1, { throttle: -1 }).speed, -tap.speed);
assert.equal(run(0.5, {}, { pitch: -0.5 }).speed, 0);
const grade = (pitch, throttle) => run(1, { throttle }, { pitch }).speed;
const flat = grade(0, 1), uphill = grade(0.3, 1), downhill = grade(-0.3, 1);
assert.equal(grade(0.035, 1), flat, 'small changes in ground fit do not modulate drive');
assert(flat > uphill && uphill > flat * 0.8 && flat < downhill && downhill < flat * 1.2);
assert.equal(grade(-0.3, -1), -uphill, 'reversing up the same grade takes the same effort');
assert.equal(grade(0.3, -1), -downhill);
assert(run(0.5, {}, { pitch: 0.3, speed: 7 }).speed < run(0.5, {}, { pitch: -0.3, speed: 7 }).speed);
assert.equal(run(0.1, { throttle: 0.2 }, { speed: 9 }).speed, run(0.1, {}, { speed: 9 }).speed,
  'partial analog lift rolls down to the requested speed without applying full brake');
assert.equal(run(3, { throttle: 0.2 }, { speed: 9 }).speed, 0.2 * rules.speed);

function stoppingDistance(brake) {
  const state = { speed: rules.speed };
  let distance = 0;
  for (let i = 0; i < 10 * 120 && state.speed > 0; i++) {
    const before = state.speed;
    stepTankDrive(state, { brake }, 1 / 120);
    assert(state.speed >= 0 && state.speed < before);
    distance += (before + state.speed) / 240;
  }
  assert.equal(state.speed, 0);
  return distance;
}
const stops = [0, 0.05, 0.25, 0.5, 0.75, 1].map(stoppingDistance);
assert(stops[0] > 21 && stops[0] < 27, 'neutral still coasts but stops within a short street');
assert(stops.at(-1) > 7 && stops.at(-1) < 9, 'full-speed stop is decisive without snapping');
assert(stops.every((d, i) => !i || d < stops[i - 1]), 'more analog brake always shortens the roll');
const changeDirection = run(1.35, { throttle: -1 }, { speed: rules.speed });
assert(changeDirection.speed > 0 && changeDirection.speed < 1);
assert(run(0.1, { throttle: -1 }, changeDirection).speed < 0, 'reverse picks up across the zero crossing');

const cruising = run(1, { throttle: 1, steer: 1 }, { speed: rules.speed });
const midTurn = run(1, { throttle: 0.4, steer: 1 }, { speed: 0.4 * rules.speed });
assert(cruising.yawRate < 0 && cruising.yawRate > midTurn.yawRate, 'steering settles at cruise');
const released = run(0.25, { throttle: 1 }, { ...cruising });
assert.equal(released.yawRate, 0);
const extraDegrees = (cruising.yaw - released.yaw) * 180 / Math.PI;
assert(extraDegrees > 2 && extraDegrees < 5, 'brief inertia on release keeps corrections precise');
const pivot = run(1, { steer: 1 });
assert(run(0.1, { steer: -1 }, pivot).yawRate < 0, 'counter steering carries some inertia');
assert(run(0.05, { steer: -1 }, pivot).yawRate > 0, 'opposite turn responds in under 150 ms');
assert(run(1, { throttle: -1, steer: 1 }).yawRate < 0, 'steering direction is independent of reverse');

// Equal elapsed time, including non-frame-aligned brake and reverse transitions.
function manoeuvre(hz) {
  const state = { speed: rules.speed, yaw: Math.PI - 0.05, pitch: 0.18 };
  const trace = [];
  for (const [seconds, throttle, steer, brake] of [
    [0.83, 0, -1, 0.33], [1.507, -1, 0.67, 0], [0.172, 0, 1, 1],
    [0.415, 1, -0.5, 0], [1.813, 1, 0.9, 0], [0.963, 0, 0, 0],
  ]) {
    for (let left = seconds; left > 1e-10; left -= 1 / hz) {
      stepTankDrive(state, { throttle, steer, brake }, Math.min(left, 1 / hz));
      assert(Math.abs(state.yaw) <= Math.PI && Math.abs(state.yawRate) <= rules.turn);
      assert(state.speed >= -rules.reverse && state.speed <= rules.speed);
    }
    trace.push({ ...state });
  }
  return trace;
}
const referenceTrace = manoeuvre(120);
for (const hz of [15, 30, 60, 90, 144, 240]) {
  manoeuvre(hz).forEach((actual, i) => {
    const ref = referenceTrace[i];
    for (const field of ['speed', 'yawRate', 'leftTrackSpeed', 'rightTrackSpeed']) {
      assert(Math.abs(actual[field] - ref[field]) < 1e-8, `${field} at ${hz} Hz, step ${i}`);
    }
    assert(Math.abs(actual.yaw - ref.yaw) < 0.001, `yaw at ${hz} Hz, step ${i}`);
  });
}
const light = stepTankDrive({}, { throttle: 1, steer: 1 }, 0.1, AA_RULES);
assert(Math.abs(light.speed - AA_RULES.acceleration * 0.1) < 1e-8);
assert(Math.abs(light.yawRate + AA_RULES.turnAcceleration * 0.1) < 1e-8);

for (const hz of [30, 60, 144]) {
  const reference = run(3, { throttle: 1, steer: 0.6 }, {}, 120);
  const actual = run(3, { throttle: 1, steer: 0.6 }, {}, hz);
  assert(Math.abs(actual.speed - reference.speed) < 1e-8);
  assert(Math.abs(actual.yaw - reference.yaw) < 0.001, `Consistent hull turn at ${hz} Hz`);
}
const turret = { yaw: 1.4, turretYaw: Math.PI - 0.05, turretPitch: 0 };
stepTankTurret(turret, { yaw: -Math.PI + 0.05, pitch: 10 }, 0.1);
assert(Math.abs(turret.turretYaw - (-Math.PI + 0.05)) < 1e-8, 'Turret crosses angular seam by shortest path');
assert.equal(turret.yaw, 1.4);
assert(turret.turretPitch > 0 && turret.turretPitch < rules.turretMaxPitch);
for (let i = 0; i < 100; i++) stepTankTurret(turret, { yaw: 0, pitch: 10 }, 1 / 60);
assert.equal(turret.turretPitch, rules.turretMaxPitch);
stepTankDrive(turret, { throttle: 1, steer: 1 }, 0.1);
const worldAim = turret.turretYaw;
stepTankTurret(turret, { yaw: worldAim, pitch: -10 }, 0.1);
assert.equal(turret.turretYaw, worldAim, 'Turning hull does not drag world-space turret aim');
for (let i = 0; i < 100; i++) stepTankTurret(turret, { pitch: -10 }, 1 / 60);
assert.equal(turret.turretPitch, rules.turretMinPitch);

const invalid = { speed: NaN, yaw: Infinity, yawRate: -Infinity, turretYaw: NaN, turretPitch: Infinity };
stepTankDrive(invalid, { throttle: NaN, steer: Infinity }, NaN);
stepTankTurret(invalid, { yaw: Infinity, pitch: NaN }, Infinity);
assert(Object.values(invalid).every(Number.isFinite));
const noTime = { speed: 2, yaw: 0.3 };
stepTankDrive(noTime, { throttle: 1, steer: 1 }, -1);
assert.equal(noTime.speed, 2);
assert(Math.abs(noTime.yaw - 0.3) < 1e-10);
console.log('Conquest tank handling passed at 15 to 240 Hz, including short taps, grades, analog braking, pivots, reverse, tracks, inertia, turret and finite inputs.');
