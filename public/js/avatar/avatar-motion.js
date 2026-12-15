const clamp = (value, min, max) => Math.max(min, Math.min(max, Number(value) || 0));
const follow = (value, target, speed, dt) => value + (target - value) * (1 - Math.exp(-speed * dt));

/** Local body offsets in metres and radians, evaluated once before arm IK.
 * The gait clock belongs to the roster so footfalls and weight transfer agree. */
export class AvatarMotion {
  constructor(seed = 0) {
    this.seed = seed;
    this.reset();
  }

  reset() {
    this.phase = this.seed;
    this.breath = 0;
    this.air = 0;
    this.landing = 0;
    this.side = 0;
    this.forward = 0;
    this.turn = 0;
    this.drive = 0;
    this.shift = 0;
    this.lift = 0;
    this.pelvisYaw = 0;
    this.pelvisRoll = 0;
    this.chestYaw = 0;
    this.chestRoll = 0;
    this.chestPitch = 0;
    this.headYaw = 0;
    this.headRoll = 0;
    this.nod = 0;
    this.compression = 0;
    this.focus = 0;
    this.gearPitch = 0;
    this.gearRoll = 0;
    this.grounded = true;
    this.fallSpeed = 0;
    this.seeded = false;
  }

  update(dt, {
    stride = 0, swing = 0, runPhase = 0, grounded = true, verticalSpeed = 0,
    lateralSpeed = 0, forwardSpeed = 0, turnSpeed = 0,
    crouch = 0, prone = 0, swim = 0, stroke = 0, focused = false,
  } = {}) {
    // A suspended tab must not introduce a huge landing impulse or spring step.
    const frameDt = clamp(dt, 0, 0.1);
    if (!frameDt) return;
    const speed = clamp(stride, 0, 1);
    this.phase += frameDt * (1.84 + speed * 1.55);
    // A quicker inhale followed by a longer release. The seed staggers idle
    // weight shifts independently of the left/right step clock.
    this.breath = (Math.sin(this.phase) + 0.13 * Math.sin(2 * this.phase)) * (1 - speed * 0.5);
    this.focus = follow(this.focus, focused ? 1 : 0, 13, frameDt);
    if (this.seeded && grounded && !this.grounded && swim < 0.1) {
      this.landing = Math.max(this.landing, clamp(this.fallSpeed / 9, 0, 1));
    }
    this.fallSpeed = grounded || swim > 0.1 ? 0 : Math.max(this.fallSpeed, -verticalSpeed);
    this.grounded = !!grounded;
    this.seeded = true;
    this.air = follow(this.air, grounded ? 0 : 1, 11, frameDt);
    this.landing = follow(this.landing, 0, 8, frameDt);
    this.side = follow(this.side, clamp(lateralSpeed / 6, -1, 1), 8, frameDt);
    this.forward = follow(this.forward, clamp(forwardSpeed / 6, -1, 1), 8, frameDt);
    this.turn = follow(this.turn, clamp(turnSpeed / 5, -1, 1), 7, frameDt);
    // The torso continues to descend just after foot contact, before the
    // backpack catches up. The rapid and slow responses give braking its lean.
    this.compression = follow(this.compression, this.landing, 16, frameDt);
    this.drive = follow(this.drive, this.forward, 5, frameDt);
    const dry = (1 - prone) * (1 - swim);
    const loose = 1 - this.focus * 0.68;
    const gait = dry * (1 - this.air) * (1 - crouch * 0.45);
    const idle = Math.sin(this.phase * 0.59 + this.seed) * (1 - speed) * loose * gait;
    const travel = Math.hypot(this.forward, this.side);
    // Let the shoulders unwind through a direction reversal before twisting
    // the other way, even while the estimated stride is still at full speed.
    const along = this.forward / Math.max(0.02, speed * 0.75, travel);
    // At +pi/2 the left heel leads. The right shoulder advances in opposition.
    // As the legs pass, weight is over the supporting (positive X) right foot.
    const twist = swing * along * gait;
    const transfer = Math.cos(runPhase) * speed * gait;
    const load = this.compression * (1 - crouch * 0.5) * dry;
    // On the ground the supporting elbow takes the load of the opposite
    // knee. In water the chest follows the slower stroke, not the step clock.
    const crawl = clamp(swing * 5, -1, 1) * prone ** 3;
    this.shift = transfer * 0.019 + idle * 0.006 + crawl * 0.012;
    this.lift = this.breath * 0.004 * dry - load * 0.044;
    this.pelvisYaw = -twist * 0.106 - this.turn * 0.057 * dry - crawl * 0.045;
    this.pelvisRoll = transfer * 0.051 + idle * 0.012;
    this.chestYaw = (twist * 0.087 + idle * 0.028 - this.turn * 0.032 * dry + crawl * 0.05 + stroke * 0.026) * loose;
    this.chestRoll = -transfer * 0.042 - idle * 0.011 - this.side * 0.065 * dry - crawl * 0.038 - stroke * 0.023;
    // The character faces -Z. Negative pitch puts the shoulders ahead of the belt.
    this.chestPitch = -(this.forward * 0.112 + (this.forward - this.drive) * 0.108) * gait
      - load * 0.16 + this.breath * 0.012 * dry;
    this.headYaw = (this.turn * 0.061 * dry + idle * 0.038) * loose;
    this.headRoll = (transfer * 0.014 + this.side * 0.02 * dry) * loose;
    this.nod = (this.breath * 0.011 * dry - load * 0.086 - speed * gait * 0.034) * loose;
    this.gearPitch = follow(this.gearPitch,
      clamp(0.048 * Math.cos(2 * runPhase) * speed * gait + verticalSpeed * 0.005 * dry
        + load * 0.18 + this.forward * 0.035 * dry, -0.12, 0.12), 10, frameDt);
    this.gearRoll = follow(this.gearRoll,
      -(this.side * 0.075 + this.turn * 0.07) * dry - this.chestRoll, 7, frameDt);
  }
}
