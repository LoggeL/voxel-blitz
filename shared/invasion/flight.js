// Longwatch's short-field interceptor. Steering requests a *turn*, not an
// unlimited aileron roll. Integrate the rates here and let VehicleSystem do
// its normal compound hull sweeps, edge recovery, impacts and crew sync.
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const mix = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const approach = (a, b, d) => a + clamp(b - a, -d, d);
export const FALKE_PADS = Object.freeze({
  'falke-1': Object.freeze({ x:38.5, y:42.02, z:132.5, yaw:-Math.PI/2 }),
  'falke-2': Object.freeze({ x:33.5, y:42.02, z:220.5, yaw:-Math.PI/2 }),
});
export const FALKE_LOCK = Object.freeze({ range: 350, cone: 16 * Math.PI / 180, seconds: 0.55 });
export const isFalke = v => v?.type === 'plane' && (v.id === 'falke-1' || v.id === 'falke-2');
export const nearKeep = v => v.x >= -40 && v.x < 152 && v.z >= 0 && v.z <= 320;
export const falkeTurnRate = speed => clamp(2.42 - .017 * (speed - 20), 1.32, 2.3);
export function stepFalkeFlight(v, input, dt) {
  if (!(dt > 0) || !Number.isFinite(dt)) return;
  const { grounded, steer, throttle, lift, rudder, brake } = input;
  const stick = Number.isFinite(input.rollControl) || Number.isFinite(input.pitchControl);
  const slow = Math.max(0, brake, -throttle, input.speedBrake || 0);
  const boost = input.boost && slow < .1;
  const launch = (throttle > .05 || lift > .05 || boost) && brake < .1;
  // S + brake within the Keep engages a short vertical recovery. It uses
  // the actual pad and terrain, not a teleport or a mid-air ammo refill.
  const pad = v.spawn;
  const land = !grounded && nearKeep(v) && brake > .5 && throttle < -.5 && !v.autopilot;
  const dx = pad.x - v.x, dz = pad.z - v.z, dist = Math.hypot(dx, dz);
  const speed = Math.hypot(v.vx, v.vz);
  const rising = !land && dist < 18 && v.y < pad.y + 21 && (grounded || v.vy > 0);
  // Cross the keep's high radar and spires above the tallest voxel.
  const approachHeight = 102;
  const clear = dist < 8 || v.y >= approachHeight - 1;
  const targetSpeed = rising ? (grounded && !launch ? 0 : 6) : land ? (clear ? Math.min(49, dist * 2.8) : 0) :
    boost ? 78 : 46 + 10 * Math.max(0, throttle) - 18 * slow;
  const forward = approach(speed, targetSpeed, dt * (land ? 125 : grounded ? 48 : boost ? 33 : slow ? 36 : 24));
  const takeoff = grounded && launch;
  const maxTurn = grounded ? 0 : falkeTurnRate(forward);
  const roll = input.rollControl ?? steer;
  const turn = Math.abs(roll) > .015 ? -roll * maxTurn :
    stick ? 0 : clamp(wrap(input.yaw - v.yaw) * 5, -maxTurn, maxTurn);
  const yaw = land ? clamp(wrap(pad.yaw - v.yaw) * 3, -1.6, 1.6) :
    clamp(turn - (input.yawControl ?? rudder) * 1.35, -maxTurn, maxTurn);
  v.yawRate = grounded ? 0 : mix(v.yawRate, yaw, Math.abs(yaw) < .02 ? 14 : 9, dt);
  v.yaw = wrap(v.yaw + v.yawRate * dt);
  const low = clamp((input.agl - 2) / 9, 0, 1);
  const bank = land || grounded ? 0 : clamp(v.yawRate * .5, -.98, .98) * low;
  v.rollRate = clamp((bank - v.roll) * 7, -3.2, 3.2);
  v.roll += v.rollRate * dt;
  // Stick and touch request an angle just like mouse aim. A released UP
  // button must not leave the jet climbing forever after a short launch.
  const requested = Math.abs(lift) > .01 ? lift * .78 :
    stick ? (input.pitchControl || 0) * .92 : input.pitch;
  const pitch = grounded ? (launch ? .12 : 0) : land ? 0 : clamp(requested, -.98, .92);
  v.pitchRate = clamp((pitch - v.pitch) * 8, -1.65, 1.65);
  v.pitch += v.pitchRate * dt;
  v.bankYawRate = v.yawRate;
  v.rudderRate = 0;
  let vy = forward * Math.sin(v.pitch);
  const minClimb = clamp(-(input.groundSinkLimit ?? Infinity), -60, 33);
  // A routine auto-climb on departure isn't a dive warning. Warn when
  // a commanded descent would actually cut into the clearance envelope.
  v.gpws = !grounded && !land && !rising && vy < -3 && vy < minClimb ? 1 : 0;
  // Keep the gun on the sight even when the proximity system is arresting
  // descent. A steep aim never pushes the aircraft nose through the road.
  vy = Math.max(vy, minClimb);
  if (rising) vy = Math.max(18, vy);
  if (land && dist < 2) vy = -clamp((v.y - pad.y) * 1.9, 2, 19);
  else if (land) vy = Math.max(minClimb, clamp((approachHeight - v.y) * 3, -18, 30));
  v.vy = grounded ? (takeoff ? 5 : 0) : approach(v.vy, vy, dt * 56);
  v.vx = land ? dx / Math.max(1, dist) * forward : -Math.sin(v.yaw) * forward;
  v.vz = land ? dz / Math.max(1, dist) * forward : -Math.cos(v.yaw) * forward;
  v.speed = v.airspeed = Math.hypot(v.vx, v.vy, v.vz);
  v.enginePower = v.throttle = grounded && !launch ? 0 : boost ? 1 : clamp(forward / 60, .2, 1);
  v.afterburner = mix(v.afterburner, boost ? 1 : 0, 8, dt);
  v.airbrake = mix(v.airbrake, slow, 8, dt);
  v.angleOfAttack = v.pitch - Math.atan2(v.vy, forward);
  v.gLoad = grounded ? 1 : Math.hypot(1, v.yawRate * forward / 9.81);
  v.stalled = false;
}
