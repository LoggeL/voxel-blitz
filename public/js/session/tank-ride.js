// Presentation only. All motion is measured on the hull the player sees.
// Neither the local stick nor the camera changes the simulated vehicle.
const finite = value => Number.isFinite(value) ? value : 0;
const limit = (value, max = 1) => Math.max(-max, Math.min(max, value));

export class TankRide {
  constructor() { this.reset(); }

  reset() {
    this.ready = false;
    this.surge = this.sway = this.heave = this.sideRoom = 0;
    this.cabPitch = this.cabRoll = this.cabHeave = 0;
  }

  update(row, dt, width) {
    const speed = finite(row.speed), y = finite(row.y);
    // Drop old forces when switching hulls or resynchronising after a warp.
    if (!this.ready || row.id !== this.id || Math.abs(y - this.y) > 2 ||
        Math.abs(row.x - this.x) > 4 || Math.abs(row.z - this.z) > 4) {
      this.reset();
      this.ready = true;
      this.id = row.id;
      this.fast = this.slow = speed;
      this.y = y;
    }
    this.x = row.x;
    this.z = row.z;

    // Differencing two low-pass speeds ignores single-frame noise and gives
    // a signed kick on launch and braking without differentiating packets.
    const fast = -Math.expm1(-17 * dt), slow = -Math.expm1(-5 * dt);
    this.fast += (speed - this.fast) * fast;
    this.slow += (speed - this.slow) * slow;
    this.surge += (limit((this.fast - this.slow) / 1.1) - this.surge) * fast;
    const yawRate = Number.isFinite(row.yawRate) ? row.yawRate :
      (finite(row.rightTrackSpeed) - finite(row.leftTrackSpeed)) / width;
    this.sway += (limit(this.fast * yawRate / 5) - this.sway) * slow;
    // Let the external view absorb small steps. The eye inside the vehicle
    // follows the model's suspension instead, so the frame stays in place.
    this.y += (y - this.y) * fast;
    this.heave = limit(this.y - y, 0.14);
    this.cabPitch = limit(finite(row.cabPitch), 0.055);
    this.cabRoll = limit(finite(row.cabRoll), 0.045);
    this.cabHeave = limit(finite(row.cabHeave), 0.065);
  }

  /** Offset the eye in the hull's local frame without rotating the horizon. */
  offset(point, yaw, exterior, action = false) {
    const side = exterior ? this.sway * (action ? 0.31 : 0.23) : this.sway * 0.028 - this.cabRoll * 0.55;
    const back = exterior ? this.surge * (action ? 0.28 : 0.22) : this.surge * 0.03 + this.cabPitch * 0.55;
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    point.x += cos * side + sin * back;
    point.z += cos * back - sin * side;
    point.y += exterior ? this.heave + this.surge * 0.065 : this.cabHeave * 0.6;
  }
}
