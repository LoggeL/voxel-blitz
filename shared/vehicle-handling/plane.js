/** Fixed-wing jet. Distances are metres, time seconds, angles radians. */
export const PLANE_RULES = Object.freeze({
  hp: 450, width: 9, length: 10, height: 2.8, radius: 6.75, seatHeight: 1.55,
  speed: 60, cruiseSpeed: 60, afterburnerSpeed: 76, maxSpeed: 76, diveMaxSpeed: 84,
  cornerSpeedMin: 36, cornerSpeedMax: 48,
  reverse: 0, acceleration: 13.8, afterburnerAccel: 22.0, brake: 26, airbrakeDrag: 17,
  takeoffSpeed: 24, stallSpeed: 20, ceiling: 180,
  minPitch: -1.05, maxPitch: 0.95, maxBank: 1.42,
  rudderRate: 0.48, rateResponse: 13, rateDamping: 28,
  liftSlope: 4.8, liftIncidence: 0.27, stallAngle: 0.32, maxLiftLoad: 6.5,
  pitchRate: 1.75, bankRate: 5.0, turn: 1.25, turnAcceleration: 5.5,
  taxiTurn: 0.72, throttleRate: 1.25, throttleDownRate: 1.5, spoolRate: 2.8,
  afterburnerRate: 4.5, afterburnerThreshold: 0.85,
  groundEffectHeight: 6,
  gravity: 9.8, maxFallSpeed: 68, maxClimbSpeed: 50,
  maxStep: 0.25, maxSlope: 0.08, respawnSeconds: 30, fireSeconds: 0.2,
});

/**
 * Attitude autopilot gains (mouse-aim instructor, boundary safety pilot).
 * turnGain: wanted turn rate per radian of heading error; turnDamping:
 * subtracts the turn already under way; rudder trims errors below
 * rudderWindow with priority over roll below microBankEnd so small strafe
 * adjustments snap cleanly without wing wobble; below guardHigh x stall speed
 * the stall guard limits the nose to the flight path plus a shrinking angle
 * of attack, guardDive (nose below the path) at guardLow x stall speed. In a
 * bank the nose trims the flight path toward the aim pitch (turnPathGain x
 * the error, at most turnPathMax), and the bank is never steeper than the
 * load the wing lifts at turnAlpha of the stall angle; rolling out
 * counter-banks at most counterBank; rollGain/rollDamping drive the bank loop
 * critically damped; pitchGain/pitchDamping drive the elevator onto the nose
 * target. The guard and ground* numbers are the pilot assists below.
 */
export const AIM_INSTRUCTOR = Object.freeze({
  pitchGain: 10, pitchDamping: 1.0, turnGain: 3.4, turnDamping: 0.65,
  rudderWindow: 0.22, rudderGain: 10, microBankEnd: 0.14,
  guardLow: 1.02, guardHigh: 1.42, guardDive: -0.08, guardLead: 1.35, guardPower: 1,
  turnPathGain: 9, turnPathMax: 0.48, turnAlpha: 0.88, counterBank: 0.04, rollGain: 8.5, rollDamping: 1.25,
  groundLead: 1.5, groundMargin: 10, groundSink: 4.5, groundLanding: 1.8, groundIdle: 0.3, groundGain: 4.5, groundLevel: 0.12,
});

/**
 * Pilot assists. Mouse aim: the instructor spools military power up (to full
 * at guardLow; guardPower is the guard margin where it starts) while the stall
 * guard works more than groundMargin x 2 above the ground, and in proportion
 * to the ground pull-up; the persistent throttle setting stays, and a closing
 * throttle, the airbrake or edge speedBrake turn it off. Ground proximity:
 * input.groundClearance (and optional slope-based input.groundSinkLimit from
 * the server) cap descent so terrain clearance is respected while slow/idle
 * approaches can still land smoothly. Stick flight (mouse stick, keyboard,
 * pad, touch, bots) and Space pull-up override: the alpha limiter fades a
 * nose-up elevator smoothly down to 0 between alphaFade and alphaLimit of
 * angle of attack (stall is at stallAngle), with alphaLead s of pitch-rate
 * lead, so a held pull carves peak lift without stalling or bobbing. A
 * nose-down stick is never limited.
 */
export const PILOT_ASSISTS = Object.freeze({ alphaFade: 0.20, alphaLimit: 0.30, alphaLead: 0.10 });

const finite = (n, fallback = 0) => Number.isFinite(n) ? n : fallback;
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, finite(n)));
const wrap = n => Math.atan2(Math.sin(n), Math.cos(n));
const approach = (n, target, amount) => n + clamp(target - n, -amount, amount);

/**
 * Manual controls are signed control surfaces, including released zero input.
 * Positive pitch raises the nose (and pulls into banked turns); positive
 * roll/rudder turns right, which is negative roll/yaw in the shared renderer's
 * YXZ coordinate system.
 */
function stepFlightDynamics(state, input, dt) {
  const r = PLANE_RULES, active = input?.active !== false, grounded = input?.grounded === true;
  const manual = ['pitchControl', 'rollControl', 'yawControl'].some(field => Object.hasOwn(input ?? {}, field));
  const throttle = active ? clamp(input?.throttle, -1, 1) : 0;
  const liftIn = active ? clamp(input?.lift, -1, 1) : 0;
  // Space (lift > 0) delivers full +1.0 pull authority in both stick and mouse-aim modes.
  const elevator = active ? clamp(finite(input?.pitchControl) + liftIn, -1, 1) : 0;
  const aileron = active ? clamp(input?.rollControl, -1, 1) : 0;
  const rudderIn = active ? clamp(input?.rudder, -1, 1) : 0;
  const rudder = active ? clamp(finite(input?.yawControl) + rudderIn, -1, 1) : 0;
  const brake = active ? clamp(input?.brake, 0, 1) : (grounded ? 1 : 0);
  const speedBrake = active ? clamp(input?.speedBrake, 0, 1) : 0;
  const boostReq = active && input?.boost === true && brake === 0 && speedBrake === 0;

  state.yaw = wrap(finite(state.yaw));
  state.pitch = clamp(state.pitch, grounded ? -0.08 : r.minPitch, grounded ? 0.16 : r.maxPitch);
  state.roll = grounded ? 0 : clamp(state.roll, -r.maxBank, r.maxBank);
  state.pitchRate = clamp(state.pitchRate, -r.pitchRate, r.pitchRate);
  state.rollRate = grounded ? 0 : clamp(state.rollRate, -r.bankRate, r.bankRate);
  state.rudderRate = clamp(state.rudderRate, -r.rudderRate, r.rudderRate);
  const turnLimit = grounded ? r.taxiTurn : r.turn + r.rudderRate;
  state.yawRate = clamp(state.yawRate, -turnLimit, turnLimit);
  state.bankYawRate = clamp(finite(state.bankYawRate, state.yawRate - state.rudderRate), -r.turn, r.turn);
  state.throttle = active ? clamp(state.throttle, 0, 1) : 0;
  state.enginePower = clamp(state.enginePower, 0, 1);
  state.afterburner = clamp(state.afterburner, 0, 1);
  state.airbrake = clamp(state.airbrake, 0, 1);
  const targetYaw = active && Number.isFinite(input?.yaw) ? wrap(input.yaw) : state.yaw;
  const targetPitch = clamp(finite(input?.pitch) + (liftIn < 0 ? liftIn * 0.35 : 0),
    grounded ? -0.08 : r.minPitch, grounded ? 0.16 : r.maxPitch);
  const initialSpeed = clamp(state.speed, 0, r.diveMaxSpeed), initialPitch = state.pitch;
  state.vx = clamp(finite(state.vx, -Math.sin(state.yaw) * Math.cos(initialPitch) * initialSpeed), -r.diveMaxSpeed, r.diveMaxSpeed);
  state.vy = clamp(finite(state.vy, Math.sin(initialPitch) * initialSpeed), -r.maxFallSpeed, r.maxClimbSpeed);
  state.vz = clamp(finite(state.vz, -Math.cos(state.yaw) * Math.cos(initialPitch) * initialSpeed), -r.diveMaxSpeed, r.diveMaxSpeed);

  let lastG = 1, lastGpws = 0;
  let remaining = Math.min(dt, 0.25);
  while (remaining > 1e-10) {
    const h = Math.min(remaining, 1 / 240);
    remaining -= h;
    // Persistent military throttle: wheel brakes cut throttle on the runway,
    // whereas airborne airbrakes (Ctrl) slow the jet without wiping throttle.
    if (grounded) {
      if (active && brake === 0) state.throttle = clamp(state.throttle + throttle * (throttle < 0 ? r.throttleDownRate : r.throttleRate) * h, 0, 1);
      else if (brake > 0) state.throttle = approach(state.throttle, 0, r.throttleDownRate * brake * h);
    } else if (active) {
      state.throttle = clamp(state.throttle + throttle * (throttle < 0 ? r.throttleDownRate : r.throttleRate) * h, 0, 1);
    }
    const burnerWanted = boostReq && (!grounded || state.throttle > 0.15 || throttle > 0);
    state.afterburner = approach(state.afterburner, burnerWanted ? 1 : 0, r.afterburnerRate * h);
    // assistPower: the instructor's stall / ground spool-up (mouse aim only).
    state.enginePower = approach(state.enginePower,
      active ? Math.max(state.throttle, burnerWanted ? 1 : 0, manual ? 0 : finite(state.assistPower)) : 0, r.spoolRate * h);
    const airbrakeTarget = !grounded && active ? clamp(Math.max(brake, speedBrake), 0, 1) : 0;
    state.airbrake = approach(state.airbrake, airbrakeTarget, 8 * h);

    const cp = Math.cos(state.pitch), sp = Math.sin(state.pitch), sy = Math.sin(state.yaw), cy = Math.cos(state.yaw);
    const sr = Math.sin(state.roll), cr = Math.cos(state.roll);
    const forwardSpeed = Math.max(0, -sy * cp * state.vx + sp * state.vy - cy * cp * state.vz);
    const upFlowNow = (-cy * sr + sy * sp * cr) * state.vx + cp * cr * state.vy + (sy * sr + cy * sp * cr) * state.vz;
    const alphaNow = Math.atan2(-upFlowNow, Math.max(0.001, forwardSpeed));
    const speedNow = Math.hypot(state.vx, state.vy, state.vz);
    const authority = clamp(forwardSpeed / r.takeoffSpeed, 0, 1) ** 1.6;
    // Separated flow still reaches the tail: retain reduced elevator authority
    // so a nose-high stall can always be flown down into recovery.
    const pitchAuthority = Math.max(authority, clamp(speedNow / r.takeoffSpeed, 0, 1) ** 2 * 0.4);

    let pitchControl = elevator, rollControl = aileron, yawControl = rudder;
    // Instructor's cruise flap schedule (<= 0, see below).
    let trimLift = 0, groundUrgency = 0;

    if (active && manual && !grounded && pitchControl > 0) {
      // Alpha limiter (stick flight): smoothly fades nose-up command to 0 as
      // lead-AoA nears the stall angle (never commands nose-down reversal).
      const leadAlpha = alphaNow + state.pitchRate * PILOT_ASSISTS.alphaLead;
      pitchControl = Math.min(pitchControl, clamp((PILOT_ASSISTS.alphaLimit - leadAlpha) / (PILOT_ASSISTS.alphaLimit - PILOT_ASSISTS.alphaFade), 0, 1));
    }

    if (active && !manual) {
      // Mouse-aim instructor (and boundary safety pilot): requests an attitude
      // through the same control surfaces, inertia and aerodynamics.
      const yawError = wrap(targetYaw - state.yaw), steer = clamp(input?.steer, -1, 1);
      const pathSpeed = Math.max(r.takeoffSpeed, forwardSpeed);
      const turnRate = yawError * AIM_INSTRUCTOR.turnGain - state.yawRate * AIM_INSTRUCTOR.turnDamping;
      // Sustainable bank: steepest bank the wing lifts at turnAlpha of stallAngle.
      const load = Math.min(r.maxLiftLoad, (forwardSpeed / r.takeoffSpeed) ** 2 * (r.liftIncidence + r.liftSlope * r.stallAngle * AIM_INSTRUCTOR.turnAlpha));
      const bankLimit = load > 1 ? Math.min(r.maxBank, Math.acos(1 / load)) : AIM_INSTRUCTOR.counterBank;
      const braking = turnRate * yawError < 0 ? AIM_INSTRUCTOR.counterBank : bankLimit;
      // Micro-aim rudder priority: small strafe corrections trim on rudder with
      // shallow bank instead of rolling steeply and wobbling the gun cross.
      const microScale = Math.abs(steer) > 0.01 ? 1 : clamp((Math.abs(yawError) - 0.015) / AIM_INSTRUCTOR.microBankEnd, 0, 1);
      let bankTarget = Math.abs(steer) > 0.01 ? -steer * bankLimit
        : clamp(Math.atan(turnRate * pathSpeed / r.gravity) * (0.25 + 0.75 * microScale), -braking, braking);

      let pitchTarget = targetPitch;
      // Takeoff assist: at rotation speed a level (or higher) aim lifts the nose.
      if (grounded && forwardSpeed >= r.takeoffSpeed && targetPitch > -0.05) pitchTarget = Math.max(pitchTarget, 0.12);
      const path = Math.atan2(state.vy, Math.max(1, Math.hypot(state.vx, state.vz)));
      // Ground proximity (GPWS): cap sink rate to terrain clearance slope.
      const clearance = finite(input?.groundClearance, Infinity);
      let groundFloor = -Math.PI / 2;
      if (!grounded && (clearance < Infinity || Number.isFinite(input?.groundSinkLimit))) {
        const landing = Math.max(clamp((r.takeoffSpeed * AIM_INSTRUCTOR.groundLanding - speedNow) / (r.takeoffSpeed * 0.3), 0, 1),
          clamp((AIM_INSTRUCTOR.groundIdle + 0.2 - state.throttle) / 0.2, 0, 1) * clamp((r.takeoffSpeed * 2.3 - speedNow) / (r.takeoffSpeed * 0.4), 0, 1));
        const climbOut = Number.isFinite(input?.groundSinkLimit)
          ? input.groundSinkLimit
          : (clearance - AIM_INSTRUCTOR.groundMargin) / AIM_INSTRUCTOR.groundLead;
        const allowedSink = climbOut + landing * Math.max(0, AIM_INSTRUCTOR.groundSink - climbOut);
        groundFloor = Math.asin(clamp(-allowedSink / Math.max(1, speedNow), -1, 1));
        groundUrgency = clamp((groundFloor - path) / AIM_INSTRUCTOR.groundLevel, 0, 1);
        bankTarget *= 1 - groundUrgency;
      }
      if (!grounded) {
        const bankWeight = clamp((1 - cr) / (1 - Math.cos(r.maxBank)), 0, 1);
        pitchTarget += clamp((targetPitch - path) * AIM_INSTRUCTOR.turnPathGain, -AIM_INSTRUCTOR.turnPathMax, AIM_INSTRUCTOR.turnPathMax) * bankWeight;
        if (input?.plainWing !== true) trimLift = clamp(Math.cos(path) * (r.takeoffSpeed / pathSpeed) ** 2 - r.liftIncidence, -r.liftIncidence, 0.14)
          * (1 - bankWeight) * (1 - groundUrgency);
      }
      if (groundFloor > -Math.PI / 2) {
        const trim = clamp(((r.takeoffSpeed / Math.max(1, forwardSpeed)) ** 2 - r.liftIncidence - trimLift) / r.liftSlope, -0.1, r.stallAngle * 0.8);
        pitchTarget = Math.max(pitchTarget, Math.min(path + r.stallAngle * 0.8, groundFloor + trim + (groundFloor - path) * AIM_INSTRUCTOR.groundGain));
      }
      const thrustEst = r.acceleration * state.enginePower + (r.afterburnerAccel - r.acceleration) * state.afterburner;
      const trend = thrustEst - r.gravity * Math.sin(path) - (0.6 + forwardSpeed * forwardSpeed * 0.0036);
      const heading = forwardSpeed + Math.min(0, trend) * AIM_INSTRUCTOR.guardLead;
      let stallPower = 0;
      if (!grounded && forwardSpeed > r.stallSpeed * 0.75 && heading < r.stallSpeed * AIM_INSTRUCTOR.guardHigh) {
        const margin = clamp((heading - r.stallSpeed * AIM_INSTRUCTOR.guardLow)
          / (r.stallSpeed * (AIM_INSTRUCTOR.guardHigh - AIM_INSTRUCTOR.guardLow)), 0, 1);
        pitchTarget = Math.min(pitchTarget, path + AIM_INSTRUCTOR.guardDive + (r.stallAngle * 0.8 - AIM_INSTRUCTOR.guardDive) * margin);
        if (clearance > AIM_INSTRUCTOR.groundMargin * 2) stallPower = clamp((AIM_INSTRUCTOR.guardPower - margin) / AIM_INSTRUCTOR.guardPower, 0, 1);
      }
      state.assistPower = grounded || throttle < 0 || brake > 0 || speedBrake > 0 ? 0 : Math.max(stallPower, groundUrgency);
      if (liftIn > 0.1 && !grounded) {
        // Space full pitch-up pull override in mouse aim (alpha-limited).
        pitchControl = liftIn;
      } else {
        if (grounded && liftIn > 0.1) pitchTarget = Math.max(pitchTarget, 0.16);
        pitchControl = clamp(((pitchTarget - state.pitch) * AIM_INSTRUCTOR.pitchGain - state.pitchRate * AIM_INSTRUCTOR.pitchDamping) / r.pitchRate, -1, 1);
      }
      // Alpha-limit upward pitch in mouse aim too so rapid full-stick pull-ups
      // ride peak wing lift smoothly instead of briefly AoA-stalling.
      if (!grounded && pitchControl > 0 && input?.plainWing !== true) {
        const leadAlpha = alphaNow + state.pitchRate * PILOT_ASSISTS.alphaLead;
        pitchControl = Math.min(pitchControl, clamp((PILOT_ASSISTS.alphaLimit - leadAlpha) / (PILOT_ASSISTS.alphaLimit - PILOT_ASSISTS.alphaFade), 0, 1));
      }
      rollControl = grounded ? steer
        : clamp(-((bankTarget - state.roll) * AIM_INSTRUCTOR.rollGain - state.rollRate * AIM_INSTRUCTOR.rollDamping) / r.bankRate, -1, 1);
      const aimRudder = grounded
        ? (Math.abs(steer) <= 0.01 ? clamp(-yawError * 1.5 / r.taxiTurn, -1, 1) : 0)
        : Math.abs(yawError) < AIM_INSTRUCTOR.rudderWindow && Math.abs(steer) <= 0.01 ? clamp(-yawError * AIM_INSTRUCTOR.rudderGain, -1, 1) : 0;
      yawControl = clamp(aimRudder + rudderIn, -1, 1);
    }
    lastGpws = groundUrgency;

    // Asymmetric rate response: snappy onset, even crisper stop damping on release (eliminates PIO).
    const rateStep = (cur, target) => {
      const k = (Math.abs(target) < Math.abs(cur) || target * cur < 0) ? r.rateDamping : r.rateResponse;
      return cur + (target - cur) * (1 - Math.exp(-k * h));
    };
    const oldPitchRate = state.pitchRate, oldRollRate = state.rollRate;
    state.pitchRate = rateStep(state.pitchRate, pitchControl * r.pitchRate * pitchAuthority);
    state.rollRate = grounded ? 0 : rateStep(state.rollRate, -rollControl * r.bankRate * authority);
    state.rudderRate = rateStep(state.rudderRate, -yawControl * r.rudderRate * authority);

    // Natural aerodynamic stall nose-drop (longitudinal static stability, requires horizontal airflow).
    const horizNow = Math.hypot(state.vx, state.vz);
    const stallSeverity = grounded ? 0 : clamp(Math.max((r.stallSpeed * 1.05 - forwardSpeed) / (r.stallSpeed * 0.55),
      (Math.abs(alphaNow) - r.stallAngle) / 0.25), 0, 1) * clamp(horizNow / 8, 0, 1);
    const pathPitchNow = speedNow > 2 ? Math.atan2(state.vy, Math.max(1, horizNow)) : -0.6;
    const dropTarget = Math.min(pathPitchNow, forwardSpeed < r.stallSpeed ? -0.32 : pathPitchNow);
    const stallDrop = stallSeverity > 0 ? clamp(dropTarget - state.pitch, -0.9, 0) * stallSeverity * 1.85 : 0;

    // Bank-and-pull kinematics: in stick/KB/Space-pull flight, pulling back in a
    // steep bank projects pitch into the horizontal turn while keeping world pitch
    // level (cr^2); pushing forward unloads smoothly (max(0.3, cr)).
    const useBodyPull = !grounded && (manual || liftIn > 0.1);
    const avgPitchRate = (oldPitchRate + state.pitchRate) * 0.5;
    const pitchProj = !useBodyPull ? 1 : avgPitchRate >= 0 ? cr * cr : Math.max(0.3, cr);
    state.pitch = clamp(state.pitch + (avgPitchRate * pitchProj + stallDrop) * h, grounded ? -0.08 : r.minPitch, grounded ? 0.16 : r.maxPitch);
    if (state.pitch === r.minPitch || state.pitch === r.maxPitch || grounded && (state.pitch === -0.08 || state.pitch === 0.16)) state.pitchRate = 0;
    state.roll = grounded ? 0 : clamp(state.roll + (oldRollRate + state.rollRate) * 0.5 * h, -r.maxBank, r.maxBank);
    if (grounded || Math.abs(state.roll) === r.maxBank) state.rollRate = 0;

    // Aerodynamic forces at updated attitude.
    const cosPitch = Math.cos(state.pitch), sinPitch = Math.sin(state.pitch), sinYaw = Math.sin(state.yaw), cosYaw = Math.cos(state.yaw);
    const cosRoll = Math.cos(state.roll), sinRoll = Math.sin(state.roll);
    const fx = -sinYaw * cosPitch, fy = sinPitch, fz = -cosYaw * cosPitch;
    const ux = -cosYaw * sinRoll + sinYaw * sinPitch * cosRoll, uy = cosPitch * cosRoll, uz = sinYaw * sinRoll + cosYaw * sinPitch * cosRoll;
    // Right wing axis r = f x u (for true body-frame sideslip damping).
    const rx = fy * uz - fz * uy, ry = fz * ux - fx * uz, rz = fx * uy - fy * ux;
    const flow = Math.max(0, state.vx * fx + state.vy * fy + state.vz * fz);
    const upFlow = state.vx * ux + state.vy * uy + state.vz * uz;
    const angleOfAttack = Math.atan2(-upFlow, Math.max(0.001, flow));
    const dynamicPressure = (flow / r.takeoffSpeed) ** 2;
    const stallLoss = 1 - clamp((Math.abs(angleOfAttack) - r.stallAngle) / 0.28, 0, 1) * 0.88;
    // Gentle runway ground-effect lift cushion below groundEffectHeight AGL.
    const agl = finite(input?.agl, Infinity);
    const groundEffect = !grounded && agl < r.groundEffectHeight
      ? 1 + 0.22 * (1 - clamp(agl / r.groundEffectHeight, 0, 1)) ** 2 : 1;
    const coefficient = clamp(r.liftIncidence + trimLift + r.liftSlope * angleOfAttack, -1.6, 2.4) * stallLoss * groundEffect;
    const lift = clamp(r.gravity * dynamicPressure * coefficient, -r.gravity * r.maxLiftLoad, r.gravity * r.maxLiftLoad);
    lastG = lift / r.gravity;

    const horizontalSpeed = Math.hypot(state.vx, state.vz);
    const speed = Math.hypot(horizontalSpeed, state.vy);
    const turnAuthority = clamp((flow - r.stallSpeed * 0.6) / (r.takeoffSpeed - r.stallSpeed * 0.6), 0, 1);
    let bankTurnTarget;
    if (grounded) {
      bankTurnTarget = -clamp(rollControl + yawControl, -1, 1) * r.taxiTurn * Math.min(1, horizontalSpeed / 8);
    } else if (useBodyPull) {
      // Coordinated neutral bank turn blended seamlessly into high-G body-pull turn when pulling back.
      const liftHorizTurn = (lift * sinRoll) / (Math.max(r.stallSpeed, flow) * Math.max(0.35, cosPitch));
      const coordTurn = r.gravity * Math.tan(clamp(state.roll, -0.78, 0.78)) / Math.max(r.stallSpeed, flow) * turnAuthority * stallLoss;
      const pullTurn = (state.pitchRate * sinRoll / Math.max(0.35, cosPitch)) * turnAuthority * stallLoss;
      const pulling = clamp(state.pitchRate / r.pitchRate, 0, 1);
      bankTurnTarget = clamp(coordTurn * (1 - pulling * 0.65) + pullTurn * 0.85 + liftHorizTurn * pulling * 0.55, -r.turn, r.turn);
    } else {
      bankTurnTarget = clamp(r.gravity * Math.tan(state.roll) / Math.max(r.stallSpeed, flow) * turnAuthority * stallLoss, -r.turn, r.turn);
    }
    const oldYawRate = state.yawRate;
    state.bankYawRate = approach(state.bankYawRate, bankTurnTarget, r.turnAcceleration * h);
    // Rudder bypasses bank turnAcceleration so micro-aim and Q/E kicks respond crisply.
    state.yawRate = grounded ? state.bankYawRate : clamp(state.bankYawRate + state.rudderRate, -(r.turn + r.rudderRate), r.turn + r.rudderRate);
    state.yaw = wrap(state.yaw + (oldYawRate + state.yawRate) * 0.5 * h);

    // Energy envelope: quadratic cruise drag, high-G induced turn bleed, soft dive overspeed drag.
    const gExcess = Math.max(0, Math.abs(lastG) - 1);
    const inducedDrag = 0.45 * (gExcess ** 1.45) + dynamicPressure * angleOfAttack * angleOfAttack * 6.0;
    const overspeedDrag = Math.max(0, speed - r.afterburnerSpeed) * 1.6;
    const drag = 0.6 + speed * speed * 0.0036 + inducedDrag + overspeedDrag;
    const thrust = r.acceleration * state.enginePower + (r.afterburnerAccel - r.acceleration) * state.afterburner;
    // Airbrake slows crisply (scaled to speed) without wiping throttle; S cuts throttle smoothly without stalling.
    const airbrakeSlow = state.airbrake * r.airbrakeDrag * clamp((speed - r.stallSpeed * 0.8) / 14, 0.25, 1);
    const throttleSlow = grounded ? Math.max(-throttle, 0) * 14 : Math.max(-throttle, 0) * 3.5 * clamp((speed - r.takeoffSpeed) / 16, 0, 1);
    const slowing = throttleSlow + (grounded ? brake * r.brake : airbrakeSlow);

    if (grounded) {
      const nextSpeed = clamp(horizontalSpeed + (thrust * cosPitch - drag - slowing) * h, 0, r.afterburnerSpeed);
      state.vx = -Math.sin(state.yaw) * nextSpeed; state.vz = -Math.cos(state.yaw) * nextSpeed;
      // Wheel contact supplies the runway reaction; only forward speed permits rotation.
      state.vy = active && brake < 0.2 && nextSpeed >= r.takeoffSpeed && state.pitch > 0.06 ? Math.max(0.7, nextSpeed * sinPitch * 0.55) : 0;
    } else {
      const retention = speed > 0 ? Math.max(0, 1 - (drag + slowing) * h / speed) : 0;
      // Lift is perpendicular to the flight path: it turns/climbs by redirecting
      // momentum while thrust and gravity supply kinetic energy.
      const nx = speed > 1e-8 ? state.vx / speed : fx, ny = speed > 1e-8 ? state.vy / speed : fy, nz = speed > 1e-8 ? state.vz / speed : fz;
      const projection = ux * nx + uy * ny + uz * nz;
      let lx = ux - nx * projection, ly = uy - ny * projection, lz = uz - nz * projection;
      const normalLength = Math.hypot(lx, ly, lz);
      if (normalLength > 1e-8) { lx /= normalLength; ly /= normalLength; lz /= normalLength; }
      const cY = Math.cos(state.yaw), sY = Math.sin(state.yaw);
      const fx2 = -sY * cosPitch, fy2 = sinPitch, fz2 = -cY * cosPitch;
      state.vx = state.vx * retention + (fx2 * thrust + lx * lift) * h;
      state.vy = state.vy * retention + (fy2 * thrust + ly * lift - r.gravity) * h;
      state.vz = state.vz * retention + (fz2 * thrust + lz * lift) * h;
      // True body-frame vertical-fin stability damps sideslip along the wing-span
      // axis without fighting banked-turn Angle of Attack.
      const sideFlow = state.vx * rx + state.vy * ry + state.vz * rz;
      const sideDamp = clamp(-sideFlow * authority * stallLoss * 3.8, -r.gravity * 2.2, r.gravity * 2.2) * h;
      state.vx += rx * sideDamp;
      // Fuselage keel contributes only modest vertical knife-edge lift so steep
      // uncompensated banks still trade vertical lift naturally.
      state.vy += ry * sideDamp * 0.2;
      state.vz += rz * sideDamp;
      state.vy = clamp(state.vy, -r.maxFallSpeed, r.maxClimbSpeed);
    }
    const airspeed = Math.hypot(state.vx, state.vy, state.vz);
    if (airspeed > r.diveMaxSpeed) { const factor = r.diveMaxSpeed / airspeed; state.vx *= factor; state.vy *= factor; state.vz *= factor; }
  }
  state.speed = state.airspeed = Math.hypot(state.vx, state.vy, state.vz);
  const cp = Math.cos(state.pitch), sp = Math.sin(state.pitch), sy = Math.sin(state.yaw), cy = Math.cos(state.yaw), cr = Math.cos(state.roll), sr = Math.sin(state.roll);
  const flow = Math.max(0, -sy * cp * state.vx + sp * state.vy - cy * cp * state.vz);
  const upFlow = (-cy * sr + sy * sp * cr) * state.vx + cp * cr * state.vy + (sy * sr + cy * sp * cr) * state.vz;
  state.angleOfAttack = Math.atan2(-upFlow, Math.max(0.001, flow));
  state.gLoad = grounded ? 1 : lastG;
  state.gpws = grounded ? 0 : lastGpws;
  state.stalled = !grounded && (flow < r.stallSpeed || Math.abs(state.angleOfAttack) > r.stallAngle);
  return state;
}

/**
 * Mutates attitude and velocity only; the caller owns position, contact and
 * flight ceiling. W/S adjusts persistent military throttle; boost lights
 * afterburner; Ctrl deploys airbrakes without wiping throttle while airborne.
 * Optional pitchControl, rollControl and yawControl use signed [-1, 1] control
 * surfaces with bank-and-pull turning and crisp stop damping. Mouse-aim
 * requests use the attitude instructor over the same dynamics.
 * Neither pitch nor Space can supply wing lift without forward airspeed.
 */
export function stepPlaneFlight(state, input = {}, dt = 0) {
  if (!state || !Number.isFinite(dt) || dt <= 0) return state;
  return stepFlightDynamics(state, input, dt);
}
