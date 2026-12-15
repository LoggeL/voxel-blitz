import assert from 'node:assert/strict';
import { PLANE_RULES as rules, PILOT_ASSISTS, stepPlaneFlight } from '../shared/vehicle-handling/plane.js';

const ground = 11;
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const numericFields = ['yaw', 'pitch', 'roll', 'pitchRate', 'rollRate', 'rudderRate', 'yawRate', 'vx', 'vy', 'vz', 'speed', 'airspeed', 'throttle', 'enginePower', 'afterburner', 'airbrake', 'angleOfAttack', 'gLoad', 'gpws'];
const manual = { active: true, grounded: false, pitchControl: 0, rollControl: 0, yawControl: 0 };
function run(seconds, input, state = {}, hz = 120) {
  for (let i = 0; i < Math.round(seconds * hz); i++) stepPlaneFlight(state, input, 1 / hz);
  return state;
}
// The engine owns position and ground contact. This small flat runway adapter
// exercises that contract, including positive velocity leaving real contact.
function simulate(seconds, controls, state = { x: 0, y: ground, z: 0 }, hz = 120) {
  let touchdown = null, takeoff = null;
  for (let i = 0; i < Math.round(seconds * hz); i++) {
    const grounded = state.y <= ground + 1e-8;
    const input = typeof controls === 'function' ? controls(state, grounded, i / hz) : controls;
    stepPlaneFlight(state, { active: true, ...input, grounded }, 1 / hz);
    state.x += state.vx / hz; state.z += state.vz / hz;
    const y = state.y + state.vy / hz;
    if (grounded && y > ground && !takeoff) takeoff = { distance: Math.hypot(state.x, state.z), speed: state.speed, time: i / hz };
    if (!grounded && y <= ground && !touchdown) touchdown = { speed: state.speed, vy: state.vy, time: i / hz };
    state.y = Math.max(ground, y);
  }
  return { state, takeoff, touchdown };
}

assert(Object.isFrozen(rules));
assert.equal(rules.hp, 450);
assert(rules.radius >= Math.hypot(rules.width / 2, rules.length / 2), 'Broadphase radius contains wing and tail corners');
assert.equal(rules.ceiling, 180);

const parked = run(5, { active: true, grounded: true, lift: 1, steer: 1, pitch: 10 });
assert.equal(parked.speed, 0, 'Pitch and lift without thrust cannot move or hover');
assert.equal(parked.vy, 0);
assert.equal(parked.yaw, 0, 'A stationary jet cannot pivot on its landing gear');
assert.equal(parked.roll, 0);

const taxi = run(1, { active: true, grounded: true, throttle: 1, pitch: 0, lift: 1 });
assert(taxi.speed > 5 && taxi.speed < 10, `Engine spool gives a crisp, gradual launch (${taxi.speed.toFixed(2)} m/s)`);
assert(taxi.speed < rules.takeoffSpeed && taxi.vy === 0, 'Airspeed below rotation speed stays on the runway');
const takeoff = simulate(4, { throttle: 1, lift: 1, pitch: 0, yaw: 0 });
assert(takeoff.takeoff && takeoff.takeoff.distance < 300, 'Jet rotates within the available runway');
assert(takeoff.takeoff.speed >= rules.takeoffSpeed && takeoff.takeoff.time > 1);
assert(takeoff.state.y > ground + 5 && takeoff.state.vy > 5, 'Nose-up lift continues climbing after rotation');
const level = simulate(12, { throttle: 1, pitch: 0, yaw: 0 }, takeoff.state).state;
assert.equal(rules.cruiseSpeed, 60);
assert.equal(rules.afterburnerSpeed, 76);
assert.equal(rules.maxSpeed, 76);
assert.deepEqual([rules.cornerSpeedMin, rules.cornerSpeedMax], [36, 48]);
assert(level.speed > rules.cruiseSpeed - 3 && level.speed <= rules.cruiseSpeed + 1.5, `military full throttle cruises near ${rules.cruiseSpeed} m/s (${level.speed.toFixed(1)})`);
assert(Math.abs(level.vy) < 0.15, `a level aim cruises level at full power (${level.vy.toFixed(2)} m/s)`);
assert(level.z < -600 && !level.stalled && level.afterburner === 0);
const burner = simulate(10, { throttle: 1, boost: true, pitch: 0, yaw: 0 }, { ...level }).state;
assert(burner.speed > rules.afterburnerSpeed - 2 && burner.speed <= rules.afterburnerSpeed + 1.5, `afterburner accelerates to ~${rules.afterburnerSpeed} m/s (${burner.speed.toFixed(1)})`);
assert(burner.afterburner > 0.99 && Math.abs(burner.vy) < 0.15 && !burner.stalled, 'afterburner holds level flight');
// Steep dive gains real energy beyond cruise/afterburner with soft overspeed drag.
const diveGain = run(4, { active: true, grounded: false, yaw: 0, pitch: -0.9, throttle: 0 }, { speed: 60, vz: -60, throttle: 1, enginePower: 1 });
assert(diveGain.speed > 70 && diveGain.speed <= rules.diveMaxSpeed + 1e-8, `dive builds speed beyond cruise (${diveGain.speed.toFixed(1)} m/s)`);

const right = run(2, { active: true, grounded: false, throttle: 1, steer: 1, yaw: 0, pitch: 0 }, { speed: 50, throttle: 1, enginePower: 1 });
const left = run(2, { active: true, grounded: false, throttle: 1, steer: -1, yaw: 0, pitch: 0 }, { speed: 50, throttle: 1, enginePower: 1 });
assert(right.yaw < -0.8 && left.yaw > 0.8, 'Held A/D continues banking despite unchanged mouse yaw');
assert(right.vx > 0 && left.vx < 0, 'Velocity follows the bank into the turn');
assert(Math.abs(right.roll + rules.maxBank) < 0.05);
assert(Math.abs(left.roll - rules.maxBank) < 0.05);
assert(Math.abs(right.yawRate) <= rules.turn + 1e-6 && right.vy > -2, 'Bank turn remains bounded and loses only modest height');
const aimed = run(1, { active: true, grounded: false, throttle: 1, yaw: 0.6, pitch: 0.12 }, { speed: 50, throttle: 1, enginePower: 1 });
assert(aimed.yaw > 0.25 && aimed.yaw < 0.58, `Mouse heading turns the aircraft crisply (${aimed.yaw.toFixed(3)})`);
run(2.5, { active: true, grounded: false, throttle: 1, yaw: 0.6, pitch: 0.12 }, aimed);
assert(Math.abs(aimed.yaw - 0.6) < 0.01 && Math.abs(aimed.roll) < 0.02, 'The nose settles on the aim with the wings level');
assert(Math.abs(aimed.pitch - 0.12) < 0.002 && aimed.vy > 3);
// Upgraded agile envelope & mouse-aim responsiveness: tighter turn settle
// times with crisp micro-aim rudder priority and near-zero counter-bank.
assert.deepEqual([rules.maxBank, rules.bankRate, rules.turn, rules.maxLiftLoad, rules.pitchRate, rules.minPitch, rules.maxPitch], [1.42, 5.0, 1.25, 6.5, 1.75, -1.05, 0.95]);
const cruise = (speed, power) => run(20, { active: true, grounded: false, yaw: 0, pitch: 0 }, { speed, vz: -speed, throttle: power, enginePower: power }, 60);
// Cruise trim (mouse aim): the flight path follows the nose on the aim, so a
// level aim holds the altitude (before: +1.5 m/s at top speed). Stick flight
// keeps the plain wing, which still climbs with a level nose.
for (const [power, aim] of [[1, 0], [0.55, 0], [1, -0.1], [1, 0.12]]) {
  const s = cruise(55, power), height = [];
  for (let i = 0, y = 0; i < 10 * 60; i++) { stepPlaneFlight(s, { active: true, grounded: false, yaw: 0, pitch: aim }, 1 / 60); height.push(y += s.vy / 60); }
  const path = Math.atan2(s.vy, Math.hypot(s.vx, s.vz));
  assert(Math.abs(s.pitch - aim) < 0.001 && Math.abs(path - aim) < 0.002, `aim ${aim} at ${s.speed.toFixed(0)} m/s: nose ${s.pitch.toFixed(4)}, path ${path.toFixed(4)}`);
  if (!aim) assert(Math.max(...height.map(Math.abs)) < 0.5, `a level aim at ${s.speed.toFixed(0)} m/s drifts ${height.at(-1).toFixed(1)} m in 10 s`);
}
for (const input of [manual, { active: true, grounded: false, yaw: 0, pitch: 0, plainWing: true }])
  assert(run(4, input, { speed: 60, vz: -60, throttle: 1, enginePower: 1 }).vy > 1, 'stick flight and the safety pilot (plainWing) keep the untrimmed wing');
{
  for (const [degrees, limit] of [[10, 0.6], [30, 1.4], [90, 2.6], [179, 4.1]]) {
    const s = cruise(rules.cruiseSpeed, 1), target = degrees * Math.PI / 180;
    let settled = null, counter = 0;
    for (let i = 0; i < 9 * 60; i++) {
      stepPlaneFlight(s, { active: true, grounded: false, yaw: target, pitch: 0 }, 1 / 60);
      counter = Math.max(counter, -s.roll);
      if (Math.abs(target - s.yaw) < 3 * Math.PI / 180) settled ??= (i + 1) / 60; else settled = null;
    }
    assert(settled !== null && settled < limit, `a ${degrees}° aim change settles in ${settled?.toFixed(2)} s (< ${limit} s)`);
    assert(counter < 0.06, `roll-out counter-bank ${counter.toFixed(3)} rad`);
  }
  // Micro-aim strafing correction (3°): rudder-priority settles quickly with minimal roll wobble.
  {
    const s = cruise(55, 1), target = -3 * Math.PI / 180;
    let maxRoll = 0, settled = null;
    for (let i = 0; i < 3 * 60; i++) {
      stepPlaneFlight(s, { active: true, grounded: false, yaw: target, pitch: 0 }, 1 / 60);
      maxRoll = Math.max(maxRoll, Math.abs(s.roll));
      if (Math.abs(target - s.yaw) < 0.5 * Math.PI / 180) settled ??= (i + 1) / 60; else settled = null;
    }
    assert(settled !== null && settled < 0.45 && maxRoll < 0.1, `3° strafe micro-aim settles in ${settled?.toFixed(2)} s with ${(maxRoll * 180 / Math.PI).toFixed(1)}° bank`);
  }
  const s = cruise(50, 0.55);
  let climb = 0, turned = 0;
  for (let i = 0; i < 12 * 60; i++) {
    const before = s.yaw;
    stepPlaneFlight(s, { active: true, grounded: false, yaw: s.yaw - 2, pitch: 0 }, 1 / 60);
    climb += s.vy / 60; turned += Math.abs(Math.atan2(Math.sin(s.yaw - before), Math.cos(s.yaw - before)));
  }
  assert(turned > 2 * Math.PI * 1.1, `a held turn at 50 m/s comes round in 12 s (${turned.toFixed(2)} rad)`);
  assert(Math.abs(climb) < 25, `a held turn keeps its height (${climb.toFixed(1)} m)`);
}
// Sustained mouse-aim turn & cornering-speed sweet spot: corner speed (44 m/s)
// turns sharply faster and tighter than afterburner (76 m/s); high-G sustained
// military turns naturally bleed excess cruise speed into the corner band.
const turnStats = {};
for (const [hold, minRate, maxRadius, boost] of [[rules.afterburnerSpeed, 42, 95, true], [rules.cruiseSpeed, 55, 58, false], [44, 60, 42, false]]) {
  const s = cruise(hold, 1);
  let swept = 0, speedSum = 0, height = 0, maxG = 0;
  for (let i = 0; i < 16 * 60; i++) {
    const before = s.yaw, throttle = s.speed < hold - 1 ? 1 : s.speed > hold + 1 ? -1 : 0;
    stepPlaneFlight(s, { active: true, grounded: false, yaw: s.yaw - 2, pitch: 0, throttle, boost }, 1 / 60);
    if (i >= 6 * 60) { swept += Math.abs(Math.atan2(Math.sin(s.yaw - before), Math.cos(s.yaw - before))); speedSum += s.speed; height += s.vy / 60; maxG = Math.max(maxG, s.gLoad); }
    assert(!s.stalled, `a sustained ${hold} m/s turn never stalls`);
  }
  const rate = swept / 10, radius = speedSum / (10 * 60) / rate;
  turnStats[hold] = { rate, radius, maxG };
  assert(rate > minRate * Math.PI / 180, `sustained turn at ${hold} m/s: ${(rate * 180 / Math.PI).toFixed(1)}°/s`);
  assert(radius < maxRadius, `turn radius at ${hold} m/s: ${radius.toFixed(0)} m`);
  assert(height > -20, `a held ${hold} m/s turn sinks ${(-height).toFixed(1)} m in 10 s`);
}
assert(turnStats[44].rate > turnStats[rules.afterburnerSpeed].rate * 1.2 && turnStats[44].radius < turnStats[rules.afterburnerSpeed].radius * 0.65,
  'cornering speed turns much faster and tighter than afterburner');
{
  const bleed = cruise(rules.cruiseSpeed, 1);
  for (let i = 0; i < 8 * 60; i++) stepPlaneFlight(bleed, { active: true, grounded: false, yaw: bleed.yaw - 2, pitch: 0 }, 1 / 60);
  assert(bleed.speed < rules.cruiseSpeed - 6 && bleed.speed >= rules.cornerSpeedMin, `high-G sustained turn bleeds cruise speed into corner band (${bleed.speed.toFixed(1)} m/s)`);
  assert(bleed.gLoad > 4.5, `high-G turn exposes authoritative gLoad (${bleed.gLoad.toFixed(1)} G)`);
}
// Nose response: a 0.4 rad aim-pitch step settles within 0.75 s (2026-10-19:
// 0.65 s; before 0.95 s), and the nose dives to minPitch (46°, was 31°).
{
  for (const aim of [-0.4, 0.4, -1.3]) {
    const s = { speed: 60, vz: -60, throttle: 1, enginePower: 1 }, target = clamp(aim, rules.minPitch, rules.maxPitch);
    let settled = null;
    for (let i = 0; i < 3 * 60; i++) {
      stepPlaneFlight(s, { active: true, grounded: false, yaw: 0, pitch: aim }, 1 / 60);
      if (Math.abs(s.pitch - target) < 0.03) settled ??= (i + 1) / 60; else settled = null;
    }
    assert(settled !== null && settled < (aim === -1.3 ? 1.2 : 0.75), `aim pitch ${aim} settles in ${settled?.toFixed(2)} s`);
  }
}
// Ground proximity (mouse aim, groundClearance from the server): a 46° dive
// at 60 m/s held at the ground pulls out on its own (wings level) above 8 m,
// starting below 100 m so a bomb run still has its dive; without the clearance
// the same dive hits the ground. A fast low pass climbs back toward 10 m; an
// idle approach still lands softly.
{
  const dive = (agl, clearance) => {
    const p = -rules.minPitch, s = { speed: 60, pitch: -p, vx: 0, vy: -60 * Math.sin(p), vz: -60 * Math.cos(p), throttle: 1, enginePower: 1 };
    let y = agl, lowest = Infinity, pull = null;
    for (let i = 0; i < 10 * 60 && y > 0; i++) {
      stepPlaneFlight(s, { active: true, grounded: false, yaw: 0, pitch: -1.3, ...(clearance ? { groundClearance: y } : {}) }, 1 / 60);
      y += s.vy / 60; lowest = Math.min(lowest, y);
      if (pull === null && s.pitchRate > 0.05) pull = y;
    }
    return { lowest, pull, s, y };
  };
  for (const agl of [70, 150]) {
    const assisted = dive(agl, true);
    assert(assisted.lowest > 8 && Math.abs(assisted.s.roll) < 0.01 && Math.abs(assisted.s.vy) < 1, `a ${agl} m dive bottoms out at ${assisted.lowest.toFixed(1)} m`);
    assert(assisted.pull < 100, `the pull-up starts at ${assisted.pull.toFixed(0)} m`);
    assert(dive(agl, false).y <= 0, 'without a clearance the dive reaches the ground');
  }
  const low = { speed: 60, vz: -60, throttle: 1, enginePower: 1 };
  let y = 4;
  for (let i = 0; i < 6 * 60; i++) { stepPlaneFlight(low, { active: true, grounded: false, yaw: 0, pitch: -0.1, groundClearance: y }, 1 / 60); y += low.vy / 60; }
  assert(y > 8, `a low pass at full power climbs back to ${y.toFixed(1)} m`);
  const approach = simulate(16, (state, grounded) => ({ throttle: 0, pitch: grounded ? 0 : -0.09, brake: grounded ? 1 : 0, groundClearance: state.y - ground }),
    { x: 0, y: 45, z: 0, speed: 45, yaw: 0, pitch: 0, throttle: 0.35, enginePower: 0.35 });
  assert(approach.touchdown && approach.touchdown.vy > -5 && approach.state.speed === 0, 'an idle mouse-aim approach still lands');
}
// Stall guard power: aiming straight up at idle, the instructor spools the
// engine (the throttle setting stays 0) and the jet climbs without stalling
// (before: it sank 116 m in 15 s); a closing throttle (S) is never overridden.
{
  const zoom = throttle => {
    const s = { speed: 45, vz: -45, throttle: 0, enginePower: 0 };
    let height = 0, stalled = false;
    for (let i = 0; i < 15 * 60; i++) {
      stepPlaneFlight(s, { active: true, grounded: false, yaw: 0, pitch: 1.3, throttle, groundClearance: 300 }, 1 / 60);
      height += s.vy / 60; stalled ||= s.stalled;
    }
    return { s, height, stalled };
  };
  const idle = zoom(0);
  assert(!idle.stalled && idle.height > 100 && idle.s.throttle === 0 && idle.s.enginePower > 0.3, `idle zoom climbs ${idle.height.toFixed(0)} m`);
  assert.equal(zoom(-1).s.enginePower, 0, 'S keeps the engine at idle');
}
// Alpha limiter (stick flight): a full pull at 30 m/s in a 60° bank stalled
// for 1.2 s (AoA 0.37) before; now the wing stays below the stall angle.
{
  const s = { speed: 30, vz: -30, roll: -1.05, throttle: 0.5, enginePower: 0.5 };
  let alpha = 0;
  for (let i = 0; i < 4 * 60; i++) {
    stepPlaneFlight(s, { ...manual, pitchControl: 1 }, 1 / 60);
    alpha = Math.max(alpha, s.angleOfAttack);
    assert(!s.stalled, 'a full stick pull in a slow bank never stalls');
  }
  assert(alpha < rules.stallAngle && alpha > PILOT_ASSISTS.alphaFade, `peak angle of attack ${alpha.toFixed(3)}`);
}
const down = run(2, { active: true, grounded: false, throttle: 1, pitch: 0, lift: -1 }, { speed: 50, throttle: 1, enginePower: 1 });
assert(Math.abs(down.pitch + 0.35) < 0.002);
assert(down.vy < -10, 'Negative lift noses down rather than applying a helicopter descent force');
// Airborne airbrake (Ctrl) sheds speed crisply WITHOUT wiping persistent throttle;
// holding S cuts throttle smoothly without phantom-braking into a stall.
{
  const airbrake = run(2, { active: true, grounded: false, yaw: 0, pitch: 0, brake: 1 }, { speed: 72, vz: -72, throttle: 0.85, enginePower: 0.85 });
  assert(airbrake.speed < 48 && Math.abs(airbrake.throttle - 0.85) < 1e-6 && airbrake.airbrake > 0.9,
    `airborne airbrake slows cleanly while preserving throttle (spd ${airbrake.speed.toFixed(1)}, thr ${airbrake.throttle})`);
  const sCut = run(5, { active: true, grounded: false, yaw: 0, pitch: 0, throttle: -1 }, { speed: 60, vz: -60, throttle: 1, enginePower: 1 });
  assert(sCut.throttle === 0 && !sCut.stalled && sCut.speed > rules.stallSpeed,
    `holding S cuts throttle to idle without stalling (${sCut.speed.toFixed(1)} m/s)`);
}

const stalled = run(2, { active: true, grounded: false, pitch: 0.5, lift: 1 }, { speed: 10, pitch: 0, vy: 0 });
assert(stalled.stalled && stalled.vy < -10, 'Low forward airspeed sinks despite nose-up controls');
const falling = run(2, { active: true, grounded: false, pitch: 0, lift: 1 }, { speed: 0, vy: -30 });
assert(falling.stalled && falling.vy < -30 && Math.hypot(falling.vx, falling.vz) === 0, 'Vertical falling speed cannot create wing lift or hover');

const throttle = run(1.5, { active: true, grounded: true, throttle: 1 });
assert.equal(throttle.throttle, 1);
run(1, { active: true, grounded: true, throttle: 0 }, throttle);
assert.equal(throttle.throttle, 1, 'Released W preserves the engine throttle setting');
const beforeSlow = throttle.speed;
run(1, { active: true, grounded: true, throttle: -1 }, throttle);
assert(throttle.speed < beforeSlow && throttle.throttle === 0, 'S reduces power and brakes forward travel');
run(4, { active: true, grounded: true, throttle: -1 }, throttle);
assert.equal(throttle.speed, 0, 'The jet never accelerates in reverse');
const brake = run(3, { active: true, grounded: true, throttle: 1, brake: 1 }, { speed: 40, throttle: 1, enginePower: 1 });
assert.equal(brake.speed, 0, 'Wheel brakes stop taxi travel despite W being held');
assert.equal(brake.throttle, 0);

const landing = simulate(16, (state, grounded) => ({ throttle: 0, pitch: grounded ? 0 : -0.09, brake: grounded ? 1 : 0 }),
  { x: 0, y: 45, z: 0, speed: 45, yaw: 0, pitch: 0, throttle: 0.35, enginePower: 0.35 });
assert(landing.touchdown && landing.touchdown.vy > -5, 'A shallow powered approach touches down at a safe descent rate');
assert.equal(landing.state.y, ground);
assert.equal(landing.state.speed, 0, 'Landing brakes bring the jet to rest');
const empty = run(4, { active: false, grounded: false, throttle: 1, lift: 1, pitch: 1 }, { speed: 60, throttle: 1, enginePower: 1 });
assert.equal(empty.enginePower, 0);
assert.equal(empty.throttle, 0);
assert(empty.vy < 0 && empty.vy > -5 && empty.speed > 25 && empty.speed < 50, 'An unoccupied fast jet retains aerodynamic lift while losing power and airspeed');
const emptyGround = run(3, { active: false, grounded: true }, { speed: 30, vy: -20, pitch: 0.4, roll: 0.5, throttle: 1, enginePower: 1 });
assert.equal(emptyGround.speed, 0);
assert.equal(emptyGround.vy, 0, 'Ground contact prevents abandoned aircraft sinking through the floor');
assert.equal(emptyGround.roll, 0);

const pulse = run(0.5, { ...manual, pitchControl: 0.3, rollControl: 0.4 }, { speed: 50, throttle: 1, enginePower: 1 });
assert(pulse.pitch > 0.08 && pulse.pitch < 0.3 && pulse.roll < -0.2, 'Signed elevator and aileron input moves attitude smoothly');
assert(pulse.pitchRate > 0 && pulse.pitchRate <= rules.pitchRate && pulse.rollRate < 0 && Math.abs(pulse.rollRate) <= rules.bankRate);
const released = run(1.5, manual, { ...pulse });
assert(released.pitch > pulse.pitch && released.roll < pulse.roll, 'Angular inertia continues briefly after control release');
assert(released.pitch - pulse.pitch < 0.08 && Math.abs(released.roll - pulse.roll) < 0.16, 'Crisp stop damping prevents floaty overshoot on release');
assert(Math.abs(released.pitchRate) < 0.002 && Math.abs(released.rollRate) < 0.005, 'Released control surfaces damp angular velocity');
// Bank-and-pull turning (stick/KB/pad): banking 78° and pulling back carves a
// tight level high-G turn instead of pitching skyward!
{
  const neutralBank = run(3, manual, { speed: 48, roll: -1.36, throttle: 1, enginePower: 1 });
  const pullBank = run(3, { ...manual, pitchControl: 1 }, { speed: 48, roll: -1.36, throttle: 1, enginePower: 1 });
  assert(Math.abs(pullBank.yaw) > Math.abs(neutralBank.yaw) * 1.8 && pullBank.pitch < 0.3 && pullBank.gLoad > 3.8,
    `bank-and-pull carves a tight high-G horizontal turn (pull yaw ${pullBank.yaw.toFixed(2)} vs neutral ${neutralBank.yaw.toFixed(2)}, pitch ${pullBank.pitch.toFixed(2)}, ${pullBank.gLoad.toFixed(1)}G)`);
}
const held = run(2, { ...manual, yaw: 2, pitch: -0.5, steer: -1 }, { ...released });
assert(Math.abs(held.pitch - released.pitch) < 0.001 && Math.abs(held.roll - released.roll) < 0.001, 'Released manual controls retain pitch and bank despite legacy aim values');
assert(held.yaw < released.yaw - 0.05, 'A retained right bank continues its aerodynamic turn');
const ignoredAim = run(1, { ...manual, yaw: 2, pitch: 0.6, steer: 1 }, { speed: 50, throttle: 1, enginePower: 1 });
assert.equal(ignoredAim.yaw, 0, 'Manual zero fields never request an absolute mouse heading');
assert.equal(ignoredAim.pitch, 0); assert.equal(ignoredAim.roll, 0);

const pitchUp = run(0.5, { ...manual, pitchControl: 1 }, { speed: 50, throttle: 1, enginePower: 1 });
const pitchDown = run(0.5, { ...manual, pitchControl: -1 }, { speed: 50, throttle: 1, enginePower: 1 });
assert(pitchUp.pitch > 0.15 && pitchDown.pitch < -0.15, 'Elevator has both signed directions');
const manualTakeoff = simulate(4, { ...manual, throttle: 1, lift: 1 });
assert(manualTakeoff.takeoff && manualTakeoff.takeoff.distance < 54 && manualTakeoff.takeoff.speed >= rules.takeoffSpeed, 'Manual elevator assist rotates within the authored runway');
assert(manualTakeoff.state.y > ground + 5 && manualTakeoff.state.vy > 5);
const manualParked = run(5, { ...manual, grounded: true, pitchControl: 1, rollControl: 1, yawControl: 1, lift: 1 });
assert.equal(manualParked.speed, 0); assert.equal(manualParked.yaw, 0); assert.equal(manualParked.roll, 0); assert.equal(manualParked.vy, 0);
const taxiRudder = run(1, { ...manual, grounded: true, yawControl: 1 }, { speed: 12 });
assert(taxiRudder.yaw < -0.2 && taxiRudder.roll === 0, 'Moving landing gear steers without banking the hull');

const bank = 0.65;
const slowBank = run(2, manual, { speed: 50, roll: bank, throttle: 0.6, enginePower: 0.6 });
const fastBank = run(2, manual, { speed: 70, roll: bank, throttle: 0.95, enginePower: 0.95 });
for (const state of [slowBank, fastBank]) {
  const flow = -Math.sin(state.yaw) * state.vx - Math.cos(state.yaw) * state.vz;
  assert(Math.abs(state.yawRate - rules.gravity * Math.tan(bank) / flow) < 0.002, 'Banked heading rate follows gravity, bank and forward airspeed');
}
assert(slowBank.yawRate > fastBank.yawRate && slowBank.speed / slowBank.yawRate < fastBank.speed / fastBank.yawRate, 'Faster airspeed widens the same-bank turn');
const levelWing = run(2, manual, { speed: 50, throttle: 0.6, enginePower: 0.6 });
const steepBank = run(2, manual, { speed: 50, roll: 0.9, throttle: 0.6, enginePower: 0.6 });
assert(steepBank.vy < levelWing.vy - 1, 'Banking spends vertical lift without elevator compensation');
const rudder = run(2, { ...manual, yawControl: 1 }, { speed: 50, throttle: 1, enginePower: 1 });
const velocityYaw = Math.atan2(-rudder.vx, -rudder.vz);
assert(rudder.yaw < -0.2 && rudder.roll === 0 && Math.abs(rudder.yawRate) <= rules.rudderRate, 'Rudder provides a smaller flat turn without supplying bank');
assert(Math.abs(rudder.yaw - velocityYaw) > 0.04 && Math.abs(rudder.yaw - velocityYaw) < 0.2, 'Rudder turns the nose ahead of the retained flight path, producing bounded sideslip');

const idleStart = { speed: 60, pitch: -0.06, throttle: 0, enginePower: 0 };
const idleGlide = run(4, manual, { ...idleStart });
const unoccupiedGlide = run(4, { active: false, grounded: false }, { ...idleStart });
assert(idleGlide.speed > rules.stallSpeed && idleGlide.vy < 0 && idleGlide.vy > -5 && !idleGlide.stalled, 'An engine-off shallow glide retains forward aerodynamic lift');
for (const field of numericFields) assert(Math.abs(idleGlide[field] - unoccupiedGlide[field]) < 1e-9, `Pilot presence cannot change aerodynamic ${field}`);
const idleLanding = simulate(12, (_state, grounded) => ({ ...manual, brake: grounded ? 1 : 0 }),
  { x: 0, y: 25, z: 0, speed: 50, pitch: -0.06, throttle: 0, enginePower: 0 });
assert(idleLanding.touchdown && idleLanding.touchdown.vy > -5 && idleLanding.touchdown.speed > rules.stallSpeed, 'An idle jet can glide onto its landing gear safely');
assert.equal(idleLanding.state.speed, 0);
const flowingWing = run(1 / 120, manual, { speed: 50, pitch: 0.1, vx: 0, vy: 0, vz: -50, enginePower: 0, throttle: 0 });
const stalledWing = run(1 / 120, manual, { speed: 50, pitch: rules.maxPitch, vx: 0, vy: 0, vz: -50, enginePower: 0, throttle: 0 });
assert(flowingWing.vy > 0.1 && stalledWing.vy < 0 && stalledWing.stalled, 'Excessive angle of attack loses wing lift despite high airspeed');
const manualStall = run(2, manual, { speed: 10, pitch: 0.5, vy: 0 });
assert(manualStall.stalled && manualStall.vy < -10, 'Manual nose-up attitude cannot hover below stall speed');
assert(manualStall.pitch < 0.25, `Aerodynamic stall stability naturally drops the nose (${manualStall.pitch.toFixed(2)} rad)`);
const recovery = run(5, { ...manual, pitchControl: -1 }, { ...manualStall });
const recoveryFlow = -Math.cos(recovery.pitch) * recovery.vz + Math.sin(recovery.pitch) * recovery.vy;
assert(recovery.pitch < -0.4 && recoveryFlow > rules.stallSpeed, 'Reduced tail authority permits nose-down recovery after the stalled axial flow reverses');
const normalBank = run(0.25, manual, { speed: 50, roll: 0.65, pitch: 0, vx: 0, vy: 0, vz: -50 });
const stalledBank = run(0.25, manual, { speed: 50, roll: 0.65, pitch: rules.maxPitch, vx: 0, vy: 0, vz: -50 });
assert(stalledBank.stalled && stalledBank.yawRate < normalBank.yawRate * 0.6, 'A stalled wing reduces its bank-driven heading turn');
const manualFall = run(2, manual, { speed: 0, vy: -30 });
assert(manualFall.stalled && manualFall.vy < -30 && Math.hypot(manualFall.vx, manualFall.vz) === 0, 'Vertical speed does not supply forward wing flow');

const initial = { speed: 45, yaw: 0, pitch: 0, throttle: 0.35, enginePower: 0.35 };
const reference = run(4, { active: true, grounded: false, throttle: 1, steer: 0.6, pitch: 0.12 }, { ...initial }, 120);
for (const hz of [30, 60, 144]) {
  const actual = run(4, { active: true, grounded: false, throttle: 1, steer: 0.6, pitch: 0.12 }, { ...initial }, hz);
  for (const field of numericFields) assert(Math.abs(actual[field] - reference[field]) < 0.02, `Consistent ${field} at ${hz} Hz`);
}
const rateInput = { ...manual, throttle: 1, pitchControl: 0.12, rollControl: 0.2, yawControl: 0.3 };
const rateReference = run(4, rateInput, { ...initial }, 120);
const taxiInput = { ...manual, grounded: true, throttle: 1, yawControl: 1 };
const taxiInitial = { speed: 30, throttle: 1, enginePower: 1 };
const taxiReference = run(3, taxiInput, { ...taxiInitial }, 120);
for (const hz of [30, 60, 144]) {
  const actual = run(4, rateInput, { ...initial }, hz);
  for (const field of numericFields) assert(Math.abs(actual[field] - rateReference[field]) < 0.02, `Consistent manual ${field} at ${hz} Hz`);
  assert(actual.speed <= rules.diveMaxSpeed + 1e-8);
  const actualTaxi = run(3, taxiInput, { ...taxiInitial }, hz);
  for (const field of numericFields) assert(Math.abs(actualTaxi[field] - taxiReference[field]) < 0.02, `Consistent taxi ${field} at ${hz} Hz`);
}
const invalid = Object.fromEntries(numericFields.map((field, i) => [field, i % 2 ? Infinity : NaN]));
Object.assign(invalid, { x: 17, y: 11, z: 29 });
stepPlaneFlight(invalid, { active: true, grounded: false, throttle: Infinity, steer: NaN, lift: -Infinity, brake: NaN, yaw: Infinity, pitch: NaN }, 0.25);
assert(numericFields.every(field => Number.isFinite(invalid[field])));
stepPlaneFlight(invalid, { ...manual, pitchControl: Infinity, rollControl: NaN, yawControl: -Infinity }, 0.25);
assert(numericFields.every(field => Number.isFinite(invalid[field])));
assert.deepEqual([invalid.x, invalid.y, invalid.z], [17, 11, 29], 'Flight handler never integrates position');
const unchanged = { ...invalid };
for (const dt of [0, -1, Infinity, NaN]) stepPlaneFlight(invalid, { throttle: 1 }, dt);
assert.deepEqual(invalid, unchanged);
assert.deepEqual(stepPlaneFlight({ ...initial }, { throttle: 1, steer: 1 }, 100), stepPlaneFlight({ ...initial }, { throttle: 1, steer: 1 }, 0.25));
const seam = run(1, { active: true, grounded: false, throttle: 1, yaw: -Math.PI + 0.05, pitch: 0 },
  { speed: 50, yaw: Math.PI - 0.05, throttle: 1, enginePower: 1 });
assert(Math.abs(Math.atan2(Math.sin(seam.yaw + Math.PI - 0.05), Math.cos(seam.yaw + Math.PI - 0.05))) < 0.12, 'Mouse heading crosses the yaw seam by the short path');
console.log(`Conquest jet handling: ${manualTakeoff.takeoff.distance.toFixed(1)} m manual takeoff, surface rates/inertia, retained attitude, bank turns/slip, AoA stall, idle glide/landing, autopilot, brakes and frame rates passed.`);
