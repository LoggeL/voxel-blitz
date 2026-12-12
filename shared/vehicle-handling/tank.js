/** Shared heavy arcade tank simulation. Aim angles are world-space radians. */
export const TANK_RULES = Object.freeze({
  hp: 850, speed: 13, reverse: 5, acceleration: 3.45, brake: 8,
  drag: 1.5, turn: 0.85, turnAcceleration: 2.8, pivotTurn: 0.72,
  // launchSpeed and brakeKnee in m/s, drag slopes in 1/s. Steering ramps
  // are in rad/s², cruiseTurn is the fraction of full turn at top speed.
  driveResponse: Object.freeze({
    launchSpeed: 0.72, coastPerSpeed: 0.26, brakeKnee: 6, brakePerSpeed: 0.95,
    turnRelease: 3.8, counterSteer: 5.4, cruiseTurn: 0.86,
  }),
  radius: 2.65, height: 2.65, length: 5.1, width: 3.7, seatHeight: 1.9,
  maxStep: 1, maxSlope: 1.1, respawnSeconds: 25, fireSeconds: 2.5,
  turretRate: 1.05, turretPitchRate: 0.65,
  turretMinPitch: -0.18, turretMaxPitch: 0.55,
  turretForward: 0.19, gunPivotHeight: 2.06, gunPivotForward: 1, barrelLength: 3.2405,
});

const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const finite = (n, fallback = 0) => Number.isFinite(n) ? n : fallback;
const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle));
const approach = (value, target, amount) => value + clamp(target - value, -amount, amount);
const duration = dt => clamp(finite(dt), 0, 0.25);
const smooth = value => value * value * (3 - 2 * value);

// The lighter AA chassis keeps its linear response and its own speed limits.
function linearDrive(state, targetSpeed, steer, brake, dt, rules) {
  const opposing = state.speed * targetSpeed < 0;
  const target = brake > 0 || opposing ? 0 : targetSpeed;
  const slowing = Math.abs(target) < Math.abs(state.speed);
  const rate = brake > 0 ? rules.brake * brake :
    (targetSpeed === 0 ? rules.drag : (opposing || slowing ? rules.brake : rules.acceleration));
  state.speed = approach(state.speed, target, rate * dt);
  const moving = clamp(Math.abs(state.speed) / 4, 0, 1);
  const targetTurn = -steer * (rules.pivotTurn + (rules.turn - rules.pivotTurn) * moving);
  const oldRate = state.yawRate;
  state.yawRate = approach(oldRate, targetTurn, rules.turnAcceleration * dt);
  state.yaw = wrap(state.yaw + (oldRate + state.yawRate) * 0.5 * dt);
}

// Exact loss over dt for dv/dt = -(base + slope * v).
const loss = (speed, base, slope, dt) => slope > 0
  ? (base / slope + speed) * -Math.expm1(-slope * dt) : base * dt;

function driveSpeed(speed, target, brake, grade, dt, rules) {
  if (speed === (brake ? 0 : target)) return speed;
  const response = rules.driveResponse;
  let v = Math.abs(speed);
  const reversing = speed * target < 0;
  if (brake || reversing || v > Math.abs(target)) {
    // Easing off an analog stick coasts down to its new set point. Reserve
    // hard braking for the brake control or a deliberate direction change.
    const pedal = brake || (reversing ? 1 : 0);
    const floor = reversing || brake ? 0 : Math.abs(target);
    // At low pedal pressure retain rolling resistance so the slightest
    // brake never makes the hull coast further.
    const rolling = Math.max(0, 1 - 2 * pedal);
    const base = rules.brake * pedal + rules.drag * rolling * (1 + grade * Math.sign(speed));
    const drag = response.coastPerSpeed * rolling;
    const knee = response.brakeKnee;
    if (v > knee && pedal) {
      // Extra bite at cruising speed. Integrate exactly to the crossover so
      // a short tap at 30 Hz and one at 144 Hz scrub the same amount of speed.
      const slope = drag + response.brakePerSpeed * pedal;
      const atKnee = base + drag * knee;
      const above = v - knee;
      const drop = loss(above, atKnee, slope, dt);
      if (drop < above) return Math.sign(speed) * (v - drop);
      dt -= Math.log1p(above * slope / atKnee) / slope;
      v = knee;
    }
    const left = v - loss(v, base, drag, dt);
    if (!reversing || brake || left > 0) return Math.sign(speed) * Math.max(floor, left) || 0;
    // Reverse held through the stop. Use the rest of this substep to launch
    // in the new direction, without carrying momentum across zero.
    dt = Math.max(0, dt - v / base);
    v = 0;
  }
  // A short tap gets an immediate pull. Integrate dv/dt = a(1 + exp(-v/s))
  // over the remaining time. No launch timer survives a collision or exit.
  const delta = rules.acceleration * dt * (1 - 0.5 * grade * Math.sign(target));
  const scale = response.launchSpeed;
  const pull = scale * Math.log1p(-Math.expm1(-delta / scale) * Math.exp(-v / scale));
  return Math.sign(target) * Math.min(Math.abs(target), v + delta + pull) || 0;
}

function turnHull(state, steer, dt, rules) {
  if (!steer && !state.yawRate) return;
  const response = rules.driveResponse;
  const speed = Math.abs(state.speed);
  const moving = smooth(Math.min(1, speed / 4));
  const cruise = smooth(clamp((speed / rules.speed - 0.55) / 0.45, 0, 1));
  // Direction is independent of reverse. Give a pivot full authority at low
  // speed, then temper the turn near cruise for small corrections on bridges.
  const limit = rules.pivotTurn + (rules.turn - rules.pivotTurn) * moving;
  const target = -steer * limit * (1 - (1 - response.cruiseTurn) * cruise);
  let rate = state.yawRate;
  if (rate * target < 0) {
    const stop = Math.abs(rate) / response.counterSteer;
    const t = Math.min(dt, stop);
    const next = stop <= dt ? 0 : approach(rate, 0, response.counterSteer * t);
    state.yaw += (rate + next) * 0.5 * t;
    rate = next;
    dt -= t;
  }
  const accel = Math.abs(target) < Math.abs(rate) ? response.turnRelease : rules.turnAcceleration;
  state.yawRate = approach(rate, target, accel * dt);
  state.yaw = wrap(state.yaw + (rate + state.yawRate) * 0.5 * dt);
}

/** Tracked locomotion only. No camera or aim state contributes to the drive. */
export function stepTankDrive(state, input, dt = 0, rules = TANK_RULES) {
  const throttle = clamp(finite(input?.throttle), -1, 1);
  const steer = clamp(finite(input?.steer), -1, 1);
  const brake = clamp(finite(input?.brake), 0, 1);
  state.speed = clamp(finite(state.speed), -rules.reverse, rules.speed);
  state.yaw = wrap(finite(state.yaw));
  state.yawRate = clamp(finite(state.yawRate), -rules.turn, rules.turn);
  const target = throttle * (throttle >= 0 ? rules.speed : rules.reverse);
  // The fitted terrain pitch is positive uphill. Ignore tiny changes in the
  // fitted surface and bound steep grades. A parked hull never drifts.
  const pitch = finite(state.pitch);
  const grade = Math.sign(pitch) * clamp(Math.abs(pitch) - 0.06, 0, 0.36);
  for (let remaining = duration(dt); remaining > 1e-10;) {
    const step = Math.min(remaining, 1 / 120);
    remaining -= step;
    if (!rules.driveResponse) {
      linearDrive(state, target, steer, brake, step, rules);
      continue;
    }
    state.speed = driveSpeed(state.speed, target, brake, grade, step, rules);
    turnHull(state, steer, step, rules);
  }
  state.leftTrackSpeed = state.speed - state.yawRate * rules.width * 0.5;
  state.rightTrackSpeed = state.speed + state.yawRate * rules.width * 0.5;
  return state;
}

/** Turret rotation takes the shortest angular path and can turn through 360
 * degrees independently of hull orientation. Elevation respects gun limits. */
export function stepTankTurret(state, { yaw, pitch } = {}, dt = 0) {
  const rules = TANK_RULES;
  state.turretYaw = wrap(finite(state.turretYaw, finite(state.yaw)));
  state.turretPitch = clamp(finite(state.turretPitch), rules.turretMinPitch, rules.turretMaxPitch);
  const elapsed = duration(dt);
  const targetYaw = wrap(finite(yaw, state.turretYaw));
  const targetPitch = clamp(finite(pitch, state.turretPitch), rules.turretMinPitch, rules.turretMaxPitch);
  state.turretYaw = wrap(state.turretYaw + clamp(wrap(targetYaw - state.turretYaw), -rules.turretRate * elapsed, rules.turretRate * elapsed));
  state.turretPitch = approach(state.turretPitch, targetPitch, rules.turretPitchRate * elapsed);
  return state;
}
