/**
 * Small rigid body solver for what is left of an Iron Choir unit: thrown parts, ragdolls, scrap.
 *
 * A body is the bounding box of one model part. It bounces, slides and topples on its corners until it lies
 * flat, so nothing has to be told which side is down. Joints hold the parts of a ragdoll at their pivots.
 * The ground is one plane per body, looked up when the body enters another cell; a column that rises higher
 * than the body is a wall. Bodies fall asleep and then cost nothing but a rare look at the ground beneath
 * them (`watch`), which drops them into a crater and lifts them onto a heap.
 *
 *   const rigid = new RigidField(planeAt);   planeAt(x, y, z, out) -> out { y, sx, sz } (height and slopes)
 *   const body = rigid.add(box, matrix, ground)
 *   rigid.joint(a, b, x, y, z)               hold a and b together at that world point
 *   rigid.step(dt)                           moves every awake body and writes body.matrix
 *   rigid.kick(x, y, z, radius, speed)       a blast throws what lies there
 */
import * as THREE from '../../vendor/three.module.js';
import { byLoad } from '../../engine/load-level.js';

export const RIGID = Object.freeze({
  gravity: 16,          // m/s2: heavier than life, light enough that a tower's plates look big
  substep: 1 / 50, maxSubsteps: 3,
  active: 460,          // awake bodies; the oldest are put to sleep beyond it
  lookups: 220,         // ground lookups per frame while things move
  watch: 5,             // sleeping bodies looked at per frame
  sleepAfter: 0.3, tiredAfter: 4, giveUpAfter: 11,
  bounce: 0.24, friction: 0.55,
});
const NONE = -1e6;
const STEP_UP = 0.55;     // a rise of the ground above the body's centre that stops it
const ITERATIONS = 5;
const JOINT_ANGLE = 1.55; // how far a joint bends from the model's rest pose
const _plane = { y: 0, sx: 0, sz: 0 };
const _position = new THREE.Vector3(), _scale = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4();

export class Body {
  constructor() {
    this.x = this.y = this.z = 0;
    this.qx = this.qy = this.qz = 0; this.qw = 1;
    this.vx = this.vy = this.vz = 0;
    this.wx = this.wy = this.wz = 0;
    this.cx = this.cy = this.cz = 0;      // centre of the box in part space
    this.hx = this.hy = this.hz = 0;      // half extents, scaled
    this.scale = 1;
    this.im = 1; this.ii = 1;
    this.ground = NONE; this.sx = 0; this.sz = 0; this.px = 0; this.pz = 0;   // the plane under it, given at (px, pz)
    this.cellX = NaN; this.cellZ = NaN; this.gx = 0; this.gz = 0; this.nextLook = 0;
    this.rest = false; this.still = 0; this.age = 0; this.touching = false; this.held = false;
    this.hit = 0;                         // speed of this frame's hardest contact
    this.radius = 1;
    this.matrix = new THREE.Matrix4();
    this.flat = null;                     // crushed: a fixed matrix, only its height moves
    this.gone = false;
    this.shifted = false;                 // moved in its sleep (_shift) and nobody drew it since
  }

  /** Impulse as a velocity change `v` (m/s) at a point relative to the centre. */
  push(vx, vy, vz, rx = 0, ry = 0, rz = 0) {
    this.vx += vx; this.vy += vy; this.vz += vz;
    const k = this.ii / this.im;
    this.wx += (ry * vz - rz * vy) * k; this.wy += (rz * vx - rx * vz) * k; this.wz += (rx * vy - ry * vx) * k;
  }

  write() {
    const m = this.matrix;
    m.compose(_position.set(this.x, this.y, this.z), _q.set(this.qx, this.qy, this.qz, this.qw), _scale.setScalar(this.scale));
    const e = m.elements;
    e[12] -= e[0] * this.cx + e[4] * this.cy + e[8] * this.cz;
    e[13] -= e[1] * this.cx + e[5] * this.cy + e[9] * this.cz;
    e[14] -= e[2] * this.cx + e[6] * this.cy + e[10] * this.cz;
  }
}

export class RigidField {
  constructor(planeAt) {
    this.planeAt = planeAt;
    /** Share of the usual gravity (an extra's LOW GRAVITY). */
    this.pull = 1;
    this.awake = [];
    this.joints = [];
    this.asleep = [];
    this.cursor = 0;
    this.budget = 0;
    this.stats = { awake: 0, asleep: 0, joints: 0, lookups: 0 };
    this.onBounce = null;
  }

  /** `box` = the part's bounding box (part space), `matrix` its world matrix, `ground` the height it may count on. */
  add(box, matrix, ground = NONE) {
    const b = new Body();
    b.cx = (box.min.x + box.max.x) / 2; b.cy = (box.min.y + box.max.y) / 2; b.cz = (box.min.z + box.max.z) / 2;
    _m.copy(matrix).decompose(_position, _q, _scale);
    b.scale = Math.max(1e-3, _scale.x);
    b.hx = Math.max(0.015, (box.max.x - box.min.x) / 2 * b.scale);
    b.hy = Math.max(0.015, (box.max.y - box.min.y) / 2 * b.scale);
    b.hz = Math.max(0.015, (box.max.z - box.min.z) / 2 * b.scale);
    _position.set(b.cx, b.cy, b.cz).applyMatrix4(matrix);
    b.x = b.gx = b.px = _position.x; b.y = _position.y; b.z = b.gz = b.pz = _position.z;
    b.ground = ground;
    b.qx = _q.x; b.qy = _q.y; b.qz = _q.z; b.qw = _q.w;
    const size2 = b.hx * b.hx + b.hy * b.hy + b.hz * b.hz;
    b.radius = Math.sqrt(size2);
    // Mass by area: plates and shells, and a joint chain never mixes extremes.
    const mass = Math.max(0.03, size2);
    b.im = 1 / mass;
    b.ii = 2.4 / (mass * Math.max(4e-3, size2));
    b.matrix.copy(matrix);
    if (this.awake.length >= RIGID.active) this._sleep(this.awake.shift());
    this.awake.push(b);
    return b;
  }

  joint(a, b, x, y, z) {
    const at = body => {
      // World offset into the body's frame.
      const dx = x - body.x, dy = y - body.y, dz = z - body.z;
      _position.set(dx, dy, dz).applyQuaternion(_q.set(-body.qx, -body.qy, -body.qz, body.qw));
      return [_position.x, _position.y, _position.z];
    };
    const [ax, ay, az] = at(a), [bx, by, bz] = at(b);
    const joint = { a, b, ax, ay, az, bx, by, bz, rax: 0, ray: 0, raz: 0, rbx: 0, rby: 0, rbz: 0, ex: 0, ey: 0, ez: 0, k: 0, ima: 0, imb: 0, iia: 0, iib: 0 };
    this.joints.push(joint);
    return joint;
  }

  /** A body that was pressed into the ground: it keeps `matrix` as it is and only follows the ground's height. */
  flatten(b, matrix) {
    this.awake.splice(this.awake.indexOf(b), 1);
    b.flat = matrix.clone();
    b.y = b.ground > NONE ? b.ground + 0.05 : b.y;
    this._sleep(b);
  }

  _sleep(b) {
    b.rest = true;
    b.vx = b.vy = b.vz = b.wx = b.wy = b.wz = 0;
    if (!b.flat) b.write();
    this.asleep.push(b);
  }

  wake(b) {
    if (!b.rest || b.gone || b.flat) return false;
    b.rest = false; b.still = 0; b.age = 0; b.nextLook = 0; b.cellX = NaN;
    this.asleep.splice(this.asleep.indexOf(b), 1);
    this.awake.push(b);
    return true;
  }

  /** Forget a body: it is not simulated or watched any more. */
  remove(b) { b.gone = true; }

  _look(b, x, z) {
    // Off the integers: a world without a block in that column answers with the height it was asked for.
    const from = b.y + 1e-3;
    this.stats.lookups++;
    this.budget--;
    this.planeAt(x, from, z, _plane);
    return _plane.y === from ? NONE : _plane.y;
  }

  _ground(b) {
    const cx = Math.floor(b.x), cz = Math.floor(b.z), same = cx === b.cellX && cz === b.cellZ;
    if ((same && b.age < b.nextLook) || this.budget <= 0) return;
    const y = this._look(b, b.x, b.z), fresh = b.cellX !== b.cellX;
    b.nextLook = b.age + 0.5;
    if (y > b.y + STEP_UP && !same) {
      if (fresh) { b.cellX = cx; b.cellZ = cz; return; }
      // A wall: back into the old cell and off it.
      if (cx !== b.cellX) { b.x = b.gx; b.vx *= -0.35; }
      if (cz !== b.cellZ) { b.z = b.gz; b.vz *= -0.35; }
      b.wx *= 0.7; b.wz *= 0.7;
      return;
    }
    // The same cell higher than before is a heap growing under the body.
    if (same && y > b.y + 14) return;
    b.cellX = cx; b.cellZ = cz;
    b.gx = b.x; b.gz = b.z;
    if (y === NONE) return;
    b.ground = y; b.px = b.x; b.pz = b.z;
    b.sx = _plane.sx || 0; b.sz = _plane.sz || 0;
  }

  _solveJoints(h) {
    const joints = this.joints;
    let keep = 0;
    for (const j of joints) {
      const { a, b } = j;
      if (a.gone || b.gone || (a.rest && b.rest)) continue;
      // A partner that already sleeps is an anchor.
      const ima = a.rest ? 0 : a.im, imb = b.rest ? 0 : b.im, iia = a.rest ? 0 : a.ii, iib = b.rest ? 0 : b.ii;
      joints[keep++] = j;
      // What hangs on a part that lies on the ground comes to rest with it.
      if (a.rest || a.touching) b.held = true;
      if (b.rest || b.touching) a.held = true;
      // Offsets of the pivot from both centres, in the world.
      let qx = a.qx, qy = a.qy, qz = a.qz, qw = a.qw;
      let tx = 2 * (qy * j.az - qz * j.ay), ty = 2 * (qz * j.ax - qx * j.az), tz = 2 * (qx * j.ay - qy * j.ax);
      j.rax = j.ax + qw * tx + qy * tz - qz * ty; j.ray = j.ay + qw * ty + qz * tx - qx * tz; j.raz = j.az + qw * tz + qx * ty - qy * tx;
      qx = b.qx; qy = b.qy; qz = b.qz; qw = b.qw;
      tx = 2 * (qy * j.bz - qz * j.by); ty = 2 * (qz * j.bx - qx * j.bz); tz = 2 * (qx * j.by - qy * j.bx);
      j.rbx = j.bx + qw * tx + qy * tz - qz * ty; j.rby = j.by + qw * ty + qz * tx - qx * tz; j.rbz = j.bz + qw * tz + qx * ty - qy * tx;
      const bias = 0.25 / h;
      j.ex = (b.x + j.rbx - a.x - j.rax) * bias; j.ey = (b.y + j.rby - a.y - j.ray) * bias; j.ez = (b.z + j.rbz - a.z - j.raz) * bias;
      const e = Math.hypot(j.ex, j.ey, j.ez);
      if (e > 7) { const k = 7 / e; j.ex *= k; j.ey *= k; j.ez *= k; }
      j.ima = ima; j.imb = imb; j.iia = iia; j.iib = iib;
      j.k = 1 / (ima + imb + (j.rax * j.rax + j.ray * j.ray + j.raz * j.raz) * iia + (j.rbx * j.rbx + j.rby * j.rby + j.rbz * j.rbz) * iib);

      // Rusty hinges: they damp the swing between the two, and bend only so far from the rest pose.
      const share = 1 / (iia + iib), damp = 0.16;
      let dx = (b.wx - a.wx) * damp, dy = (b.wy - a.wy) * damp, dz = (b.wz - a.wz) * damp;
      let rx = b.qw * -a.qx + b.qx * a.qw + b.qy * -a.qz - b.qz * -a.qy;
      let ry = b.qw * -a.qy - b.qx * -a.qz + b.qy * a.qw + b.qz * -a.qx;
      let rz = b.qw * -a.qz + b.qx * -a.qy - b.qy * -a.qx + b.qz * a.qw;
      const rw = b.qw * a.qw + b.qx * a.qx + b.qy * a.qy + b.qz * a.qz;
      if (rw < 0) { rx = -rx; ry = -ry; rz = -rz; }
      const s = Math.hypot(rx, ry, rz), angle = 2 * Math.atan2(s, Math.abs(rw));
      if (angle > JOINT_ANGLE && s > 1e-6) {
        const k = Math.min(9, (angle - JOINT_ANGLE) * 0.2 / h) / s;
        dx += rx * k; dy += ry * k; dz += rz * k;
      }
      dx *= share; dy *= share; dz *= share;
      a.wx += dx * iia; a.wy += dy * iia; a.wz += dz * iia;
      b.wx -= dx * iib; b.wy -= dy * iib; b.wz -= dz * iib;
    }
    joints.length = keep;
    for (let i = byLoad(ITERATIONS, 4, 3, 3); i > 0; i--) {
      for (const j of joints) {
        const { a, b, ima, imb, iia, iib } = j;
        const x = b.vx + b.wy * j.rbz - b.wz * j.rby - a.vx - a.wy * j.raz + a.wz * j.ray + j.ex;
        const y = b.vy + b.wz * j.rbx - b.wx * j.rbz - a.vy - a.wz * j.rax + a.wx * j.raz + j.ey;
        const z = b.vz + b.wx * j.rby - b.wy * j.rbx - a.vz - a.wx * j.ray + a.wy * j.rax + j.ez;
        const px = -x * j.k, py = -y * j.k, pz = -z * j.k;
        a.vx -= px * ima; a.vy -= py * ima; a.vz -= pz * ima;
        a.wx -= (j.ray * pz - j.raz * py) * iia; a.wy -= (j.raz * px - j.rax * pz) * iia; a.wz -= (j.rax * py - j.ray * px) * iia;
        b.vx += px * imb; b.vy += py * imb; b.vz += pz * imb;
        b.wx += (j.rby * pz - j.rbz * py) * iib; b.wy += (j.rbz * px - j.rbx * pz) * iib; b.wz += (j.rbx * py - j.rby * px) * iib;
      }
    }
  }

  /** The eight corners of the box against the plane under it. */
  _contacts(b, h) {
    b.touching = false;
    if (b.ground === NONE) return;
    const { qx, qy, qz, qw } = b;
    // The rotation's columns, scaled by the half extents.
    const xx = (1 - 2 * (qy * qy + qz * qz)) * b.hx, xy = 2 * (qx * qy + qz * qw) * b.hx, xz = 2 * (qx * qz - qy * qw) * b.hx;
    const yx = 2 * (qx * qy - qz * qw) * b.hy, yy = (1 - 2 * (qx * qx + qz * qz)) * b.hy, yz = 2 * (qy * qz + qx * qw) * b.hy;
    const zx = 2 * (qx * qz + qy * qw) * b.hz, zy = 2 * (qy * qz - qx * qw) * b.hz, zz = (1 - 2 * (qx * qx + qy * qy)) * b.hz;
    const base = b.ground + (b.x - b.px) * b.sx + (b.z - b.pz) * b.sz;
    const low = Math.abs(xy) + Math.abs(yy) + Math.abs(zy);
    if (b.y - low - Math.abs(b.sx) - Math.abs(b.sz) > base) return;
    const nl = 1 / Math.sqrt(1 + b.sx * b.sx + b.sz * b.sz), nx = -b.sx * nl, ny = nl, nz = -b.sz * nl;
    let deepest = 0;
    for (let c = 0; c < 8; c++) {
      const sx = c & 1 ? 1 : -1, sy = c & 2 ? 1 : -1, sz = c & 4 ? 1 : -1;
      // Boxes stand for rounded parts: the corners are pulled in a little.
      const rx = (xx * sx + yx * sy + zx * sz) * 0.88, ry = (xy * sx + yy * sy + zy * sz) * 0.88, rz = (xz * sx + yz * sy + zz * sz) * 0.88;
      const depth = (base + rx * b.sx + rz * b.sz - b.y - ry) * ny;
      if (depth <= 0) continue;
      b.touching = true;
      if (depth > deepest) deepest = depth;
      const ux = b.vx + b.wy * rz - b.wz * ry, uy = b.vy + b.wz * rx - b.wx * rz, uz = b.vz + b.wx * ry - b.wy * rx;
      const vn = ux * nx + uy * ny + uz * nz;
      if (vn >= 0) continue;
      if (-vn > b.hit) b.hit = -vn;
      const tx = ry * nz - rz * ny, ty = rz * nx - rx * nz, tz = rx * ny - ry * nx;
      const j = -(1 + (vn < -2 ? RIGID.bounce : 0)) * vn / (b.im + (tx * tx + ty * ty + tz * tz) * b.ii);
      let px = nx * j, py = ny * j, pz = nz * j;
      const fx = ux - nx * vn, fy = uy - ny * vn, fz = uz - nz * vn, slide = Math.hypot(fx, fy, fz);
      if (slide > 1e-4) {
        const jt = Math.min(RIGID.friction * j, slide / (b.im + (rx * rx + ry * ry + rz * rz) * b.ii)) / slide;
        px -= fx * jt; py -= fy * jt; pz -= fz * jt;
      }
      b.vx += px * b.im; b.vy += py * b.im; b.vz += pz * b.im;
      b.wx += (ry * pz - rz * py) * b.ii; b.wy += (rz * px - rx * pz) * b.ii; b.wz += (rx * py - ry * px) * b.ii;
    }
    if (deepest > 0.004) b.y += Math.min(deepest - 0.003, 0.35 * deepest + 2 * h);
  }

  _substep(h) {
    const g = RIGID.gravity * this.pull * h;
    for (const b of this.awake) { b.vy -= g; b.held = false; }
    if (this.joints.length) this._solveJoints(h);
    for (const b of this.awake) {
      this._contacts(b, h);
      const top = 26 / Math.max(1, b.radius), spin = Math.hypot(b.wx, b.wy, b.wz);
      // Lying around makes tired: what still trembles after a while comes to rest.
      const k = (b.touching ? 1 - Math.min(0.5, (3.2 + Math.max(0, b.age - 1) * 7) * h) : 1 - 0.35 * h) * (spin > top ? top / spin : 1);
      b.wx *= k; b.wy *= k; b.wz *= k;
      if (b.touching && b.age > 1.2) { const drag = 1 - Math.min(0.4, (b.age - 1.2) * 5 * h); b.vx *= drag; b.vz *= drag; }
      b.x += b.vx * h; b.y += b.vy * h; b.z += b.vz * h;
      const x = b.wx * h * 0.5, y = b.wy * h * 0.5, z = b.wz * h * 0.5, { qx, qy, qz, qw } = b;
      let nx = qx + x * qw + y * qz - z * qy, ny = qy + y * qw + z * qx - x * qz;
      let nz = qz + z * qw + x * qy - y * qx, nw = qw - x * qx - y * qy - z * qz;
      const l = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz + nw * nw);
      b.qx = nx * l; b.qy = ny * l; b.qz = nz * l; b.qw = nw * l;
      this._ground(b);
      const slow = (b.touching || b.held) && b.vx * b.vx + b.vy * b.vy + b.vz * b.vz < 0.12 && (b.wx * b.wx + b.wy * b.wy + b.wz * b.wz) * Math.min(1, b.radius * b.radius) < 0.2;
      b.still = slow ? b.still + h : 0;
    }
  }

  step(dt) {
    const stats = this.stats;
    stats.lookups = 0;
    this.budget = RIGID.lookups;
    if (this.awake.length) {
      const steps = Math.min(RIGID.maxSubsteps, Math.max(1, Math.round(dt / RIGID.substep))), h = Math.min(dt / steps, 1 / 30);
      for (const b of this.awake) b.hit = 0;
      for (let i = 0; i < steps; i++) this._substep(h);
      let keep = 0;
      const awake = this.awake;
      for (const b of awake) {
        if (b.gone) continue;
        b.age += dt;
        if (b.still > RIGID.sleepAfter || ((b.touching || b.held) && b.age > byLoad(RIGID.tiredAfter, 3, 2.2, 1.6)) || b.age > RIGID.giveUpAfter) { this._sleep(b); continue; }
        awake[keep++] = b;
        b.write();
        if (b.hit > 2.5 && this.onBounce) this.onBounce(b, b.hit);
      }
      awake.length = keep;
    }
    if (this.asleep.length) this._watch();
    stats.awake = this.awake.length; stats.asleep = this.asleep.length; stats.joints = this.joints.length;
  }

  /** A few sleeping bodies a frame: is the ground still where they lie? */
  _watch() {
    const list = this.asleep;
    for (let n = Math.min(RIGID.watch, list.length); n > 0 && list.length; n--) {
      if (this.cursor >= list.length) this.cursor = 0;
      const b = list[this.cursor];
      if (b.gone) { list[this.cursor] = list[list.length - 1]; list.pop(); continue; }
      this.cursor++;
      // Asked from well above it, so a rubble heap that grew over it is found as well.
      const from = b.y + 6;
      this.stats.lookups++;
      this.planeAt(b.x, from + 1e-3, b.z, _plane);
      if (_plane.y === from + 1e-3 || b.ground === NONE) continue;
      const change = _plane.y - (b.ground + (b.x - b.px) * b.sx + (b.z - b.pz) * b.sz);
      if (change < -0.3) {
        if (b.flat) { this._shift(b, change); continue; }
        this.cursor--;
        this.wake(b);
        b.wx = Math.random() - 0.5; b.wz = Math.random() - 0.5;
      } else if (change > 0.3 && change < 14 && _plane.y > b.y) this._shift(b, change);
    }
  }

  _shift(b, dy) {
    b.y += dy; b.ground += dy;
    if (b.flat) b.flat.elements[13] += dy;
    b.matrix.elements[13] += dy;
    b.shifted = true;
  }

  /** A blast: up to `most` sleeping bodies inside the radius jump. Returns how many. */
  kick(x, y, z, radius, speed, most = 14) {
    let n = 0;
    for (let i = this.asleep.length - 1; i >= 0 && n < most; i--) {
      const b = this.asleep[i];
      if (b.gone || b.flat) continue;
      const dx = b.x - x, dy = b.y - y, dz = b.z - z, d = Math.hypot(dx, dy, dz);
      if (d > radius || this.awake.length >= RIGID.active) continue;
      const k = speed * (1 - 0.7 * d / radius) / Math.max(0.6, Math.sqrt(b.radius)), l = 1 / Math.max(0.3, Math.hypot(dx, dz));
      if (!this.wake(b)) continue;
      b.push(dx * l * k, k * 0.8, dz * l * k);
      b.wx += (Math.random() - 0.5) * 9; b.wy += (Math.random() - 0.5) * 9; b.wz += (Math.random() - 0.5) * 9;
      n++;
    }
    return n;
  }

  clear() {
    this.awake.length = this.joints.length = this.asleep.length = 0;
    this.cursor = 0;
  }
}
