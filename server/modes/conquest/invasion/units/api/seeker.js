// How a Choir seeker flies at an aircraft. It is faster than anything it chases, so running from it does not
// work, and it reads the curve its target is flying, so neither does a steady turn. Its weakness: `commitS`
// before it gets there it settles on where that curve ends and steers no more. Feint one way, let it read
// that, and break the other way as it commits.
//
//   o     the missile: x, y, z, dx, dy, dz (unit heading), speed, seek (its rules), and what this file keeps on it:
//         vx, vy, vz the last velocity seen, ax, ay, az the curve it believes in, lost
//   ref   the target: x, y, z, vx, vy, vz (without a velocity it counts as standing still)
export const SEEKER = Object.freeze({
  /** rad/s at most, and the seconds until a new curve is believed. */
  turn: 1.2, readS: 0.35,
  /** Seconds before the hit at which it commits, and the longest look ahead it applies the curve to. */
  commitS: 1.2, aheadS: 1.6,
  /** It steers at least this long after launch, however near the target is. */
  guideS: 0.7,
  /** m/s² of a curve it can read at most. */
  curve: 9,
  /** Degrees off its nose at which it loses the target for good. */
  lostDeg: 75,
  /** It goes off this near to the middle of the hull. */
  fuse: 2.6,
});

/** Turn the heading of `o` toward `ref` for `dt` seconds. */
export function steerSeeker(o, ref, height, dt) {
  if (o.lost) return;
  const s = o.seek, vx = ref.vx || 0, vy = ref.vy || 0, vz = ref.vz || 0;
  if (o.vx === undefined) Object.assign(o, { vx, vy, vz, ax: 0, ay: 0, az: 0, flown: 0 });
  o.flown += dt;
  const k = 1 - Math.exp(-dt / s.readS);
  o.ax += ((vx - o.vx) / dt - o.ax) * k; o.ay += ((vy - o.vy) / dt - o.ay) * k; o.az += ((vz - o.vz) / dt - o.az) * k;
  o.vx = vx; o.vy = vy; o.vz = vz;
  const rx = ref.x - o.x, ry = ref.y + height - o.y, rz = ref.z - o.z, d = Math.hypot(rx, ry, rz) || 1;
  if ((rx * o.dx + ry * o.dy + rz * o.dz) / d < Math.cos(s.lostDeg * Math.PI / 180)) { o.lost = true; return; }
  // Seconds until it is there, by how fast the gap closes.
  const closing = Math.max(o.speed * 0.3, ((o.dx * o.speed - vx) * rx + (o.dy * o.speed - vy) * ry + (o.dz * o.speed - vz) * rz) / d);
  const t = d / closing, c = Math.min(t, s.aheadS), a = Math.hypot(o.ax, o.ay, o.az), g = 0.5 * c * c * (a > s.curve ? s.curve / a : 1);
  let wx = rx + vx * t + o.ax * g, wy = ry + vy * t + o.ay * g, wz = rz + vz * t + o.az * g;
  const w = Math.hypot(wx, wy, wz) || 1;
  wx /= w; wy /= w; wz /= w;
  const angle = Math.acos(Math.max(-1, Math.min(1, wx * o.dx + wy * o.dy + wz * o.dz))), max = s.turn * dt;
  const m = angle > max ? max / angle : 1;
  o.dx += (wx - o.dx) * m; o.dy += (wy - o.dy) * m; o.dz += (wz - o.dz) * m;
  const n = Math.hypot(o.dx, o.dy, o.dz) || 1;
  o.dx /= n; o.dy /= n; o.dz /= n;
  if (t <= s.commitS && o.flown >= s.guideS) o.lost = true;
}

/** Unit heading from `from` that meets `ref` if it flies on as it does now. */
export function leadHeading(from, ref, height, speed) {
  const rx = ref.x - from[0], ry = ref.y + height - from[1], rz = ref.z - from[2];
  const vx = ref.vx || 0, vy = ref.vy || 0, vz = ref.vz || 0;
  let t = Math.hypot(rx, ry, rz) / speed;
  for (let i = 0; i < 3; i++) t = Math.min(4, Math.hypot(rx + vx * t, ry + vy * t, rz + vz * t) / speed);
  const wx = rx + vx * t, wy = ry + vy * t, wz = rz + vz * t, n = Math.hypot(wx, wy, wz) || 1;
  return [wx / n, wy / n, wz / n];
}

/** Closest approach of the step `length` long to the middle of the target: { t, d }. */
export function passBy(o, ref, height, length) {
  const rx = ref.x - o.x, ry = ref.y + height - o.y, rz = ref.z - o.z;
  const t = Math.max(0, Math.min(length, rx * o.dx + ry * o.dy + rz * o.dz));
  return { t, d: Math.hypot(rx - o.dx * t, ry - o.dy * t, rz - o.dz * t) };
}
