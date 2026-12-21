// TEMPLAR. Siege knight; the geometry is in _templar-body.js.
// Rig: pelvis > torso > (head, portcullis, drum, upper arms, cannon > barrels), pelvis > two IK legs. The shield hangs
// on the unit root, so it is where its hit boxes are; the left arm reaches for its grip. The cannon turns around
// the elbow with the aim, exactly where the server fires from. Feet stay planted: they carry the walk along its
// real direction (it walks sideways behind the shield) and step round one after the other when the body turns.
// States: WINDUP spin-up, ATTACK burst, SPECIAL2 vent, SPECIAL shove; without the cannon WINDUP and SPECIAL are
// the charge. One leg lost: it kneels, except while it hobbles (MOVE).
import { kit as K } from '../kit.js';
import { ARC, KNEEL_DROP } from '../../../../../shared/invasion/units/templar.js';
import { ANKLE, ELBOW, FURNACE, GRIP, GUN, HAND, HIP, KNEE, MUZZLE, PELVIS, SHIELD, SHOULDER, TORSO, DRUM, build } from './_templar-body.js';

const { THREE } = K;
const A = K.anim, S = A.STATE, PI = Math.PI;
const STRIDE = 1.7, DUTY = 0.64, STEP_S = 0.34, COOK_S = 0.9, SCUTTLE_S = 2.4;
const lerp = A.lerp, smooth = A.smooth;
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);

// ---- two-bone IK, module scratch ---------------------------------------------------------------------
const V = () => new THREE.Vector3();
const _a = V(), _b = V(), _c = V(), _x = V(), _y = V(), _z = V(), _t = V(), _p = V();
const _m = new THREE.Matrix4(), _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();
const _qp = new THREE.Quaternion(), _qt = new THREE.Quaternion(), _inv = new THREE.Quaternion();
const _e = new THREE.Euler();

function chain(side, root, joint, tip, bendZ, names) {
  const at = v => new THREE.Vector3(side * v[0], v[1], v[2]);
  const s = at(root), j = at(joint), u0 = j.clone().sub(s), f0 = at(tip).sub(j), l1 = u0.length(), l2 = f0.length();
  u0.normalize(); f0.normalize();
  const n0 = new THREE.Vector3(0, 0, bendZ);
  n0.addScaledVector(u0, -n0.dot(u0)).normalize();
  return { side, s, f0, l1, l2, rest: new THREE.Matrix4().makeBasis(u0, n0, u0.clone().cross(n0)).transpose(), upper: names[0], lower: names[1], end: names[2] };
}
const ARM = chain(-1, SHOULDER, ELBOW, HAND, 1, ['upperL', 'foreL']);
const LEGS = [chain(1, HIP, KNEE, ANKLE, -1, ['thighR', 'shinR', 'footR']), chain(-1, HIP, KNEE, ANKLE, -1, ['thighL', 'shinL', 'footL'])];
const UPPER_R = new THREE.Vector3(GUN[0] - SHOULDER[0], GUN[1] - SHOULDER[1], GUN[2] - SHOULDER[2]).normalize();

/** Puts the tip of `c` on `target` (the parent's rest space), the joint toward the pole. Leaves the lower bone's rotation in _q3. */
function reach(p, c, target, px, py, pz) {
  _a.copy(target).sub(c.s);
  let d = _a.length();
  if (d < 1e-4) { _a.set(0, -1, 0); d = 1e-4; } else _a.multiplyScalar(1 / d);
  d = clamp(d, 0.2, c.l1 + c.l2 - 0.004);
  const ca = clamp((c.l1 * c.l1 + d * d - c.l2 * c.l2) / (2 * c.l1 * d), -1, 1), sa = Math.sqrt(1 - ca * ca);
  _b.set(px, py, pz).addScaledVector(_a, -(px * _a.x + py * _a.y + pz * _a.z));
  if (_b.lengthSq() < 1e-8) _b.set(1, 0, 0);
  _b.normalize();
  _x.copy(_a).multiplyScalar(ca).addScaledVector(_b, sa);
  _y.copy(_b).multiplyScalar(ca).addScaledVector(_a, -sa);
  _z.crossVectors(_x, _y);
  _q1.setFromRotationMatrix(_m.makeBasis(_x, _y, _z).multiply(c.rest));
  _e.setFromQuaternion(_q1, 'YXZ');
  p.rot(c.upper, _e.x, _e.y, _e.z);
  _c.copy(_a).multiplyScalar(d).addScaledVector(_x, -c.l1).normalize();
  _c.applyQuaternion(_q2.copy(_q1).invert());
  _q2.setFromUnitVectors(c.f0, _c);
  _e.setFromQuaternion(_q2, 'YXZ');
  p.rot(c.lower, _e.x, _e.y, _e.z);
  _q3.copy(_q1).multiply(_q2);
}

// ---- state kept per unit -------------------------------------------------------------------------------

/** [x, y, z, pitch, yaw, roll] of the shield off its rest place, per stance. They match the hit boxes of the def. */
const HELD = {
  guard: [0, 0, 0, 0.03, 0.1, 0],
  fire: [-0.2, -0.05, 0, 0.02, 0.2, 0.02],
  open: [-0.74, -0.33, 0.7, 0.05, 1.25, 0.07],
  wind: [0.02, 0.06, 0.16, 0.16, 0.2, 0.06],
  shove: [0.12, -0.04, -0.4, -0.12, -0.05, -0.04],
  front: [0.24, -0.04, -0.06, -0.1, 0, 0],
  run: [0.24, -0.08, -0.14, -0.2, 0, 0],
};

function track(u, t) {
  const d = u.data;
  if (d.t === undefined) {
    d.t = t; d.fresh = true;
    d.x = u.x; d.z = u.z; d.yaw = u.yaw; d.turn = 0;
    d.mx = 0; d.mz = -1;
    d.feet = [u.yaw, u.yaw]; d.step = [0, 0]; d.from = [0, 0];
    d.sh = HELD.guard.slice();
    d.kneel = d.aim = d.open = d.lean = d.sink = 0;
    d.spin = d.angle = d.heat = 0;
    d.dt = 0;
    return d;
  }
  const dt = clamp(t - d.t, 0, 0.1);
  d.dt = dt; d.t = t;
  if (dt > 0.001) {
    const dx = u.x - d.x, dz = u.z - d.z, moved = Math.hypot(dx, dz);
    if (moved > 0.002 && moved < 3) {
      // walking direction in the body's frame
      const c = Math.cos(u.yaw), s = Math.sin(u.yaw), k = 1 - Math.exp(-dt * 9);
      d.mx += ((dx * c - dz * s) / moved - d.mx) * k;
      d.mz += ((dx * s + dz * c) / moved - d.mz) * k;
      const l = Math.hypot(d.mx, d.mz);
      if (l > 1e-3) { d.mx /= l; d.mz /= l; } else { d.mx = 0; d.mz = -1; }
    }
    d.x = u.x; d.z = u.z;
    d.turn += (clamp(wrap(u.yaw - d.yaw) / dt, -3, 3) - d.turn) * (1 - Math.exp(-dt * 7));
    d.yaw = u.yaw;
  }
  return d;
}

function pose(p, u, t) {
  const st = u.state, T = u.stateTime, d = track(u, t), dt = d.dt;
  const seed = u.seed * 6.283, g = A.gait(u, STRIDE), k = g.k;
  const ease = rate => (d.fresh ? 1 : 1 - Math.exp(-dt * rate));
  const dying = st === S.DYING;
  const noGun = u.lost('gun'), noShield = u.lost('shield'), noDrum = u.lost('drum');
  const badR = u.lost('legR'), badL = u.lost('legL'), lame = badR || badL;
  const scuttle = d.scuttleAt !== undefined && !dying ? clamp((t - d.scuttleAt) / SCUTTLE_S, 0, 1) : 0;
  const winding = st === S.WINDUP, firing = st === S.ATTACK, venting = st === S.SPECIAL2, staggered = st === S.STAGGER;
  const charging = noGun && (winding || (st === S.SPECIAL && u.speed > 3)), shoving = st === S.SPECIAL && !charging;

  // ---- smoothed weights
  const run = charging && st === S.SPECIAL ? 1 : 0;
  d.kneel += ((lame && st !== S.MOVE && !scuttle && !dying ? 1 : 0) - d.kneel) * ease(6);
  d.aim += ((!noGun && (winding || firing) ? 1 : 0) - d.aim) * ease(7);
  d.open += ((venting || staggered || dying ? 1 : 0) - d.open) * ease(venting ? 11 : 6);
  d.lean += ((run ? 1 : charging ? 0.55 : 0) - d.lean) * ease(7);
  d.sink += ((scuttle || dying ? 1 : 0) - d.sink) * ease(5);
  d.spin += ((dying || noGun ? 0 : winding ? 30 * smooth(T / 0.95) : firing ? 34 : 0) - d.spin) * ease(winding ? 9 : firing ? 14 : 1.6);
  d.angle = (d.angle + d.spin * dt) % (PI * 2);
  d.heat = clamp(d.heat + (firing ? dt / 2.6 : venting ? -dt / 2.4 : -dt / 5), 0, 1);
  const kneel = d.kneel, aim = d.aim, lean = d.lean, sink = d.sink;

  const breath = Math.sin(t * 1.3 + seed), recoil = dying ? 0 : A.recoil(u, 20), flinch = dying ? 0 : A.flinch(u, 9);
  const rattle = firing && !noGun && u.shotTime < 0.16 ? 1 : 0;
  const stag = staggered && !scuttle ? Math.exp(-T * 1.9) * smooth(T / 0.07) : 0;
  const slack = staggered && !scuttle ? smooth(T / 0.3) : venting ? smooth(T / 0.35) * (0.75 + 0.25 * Math.sin(t * 5 + seed)) : 0;
  const shWind = shoving ? smooth(T / 0.26) * (1 - smooth((T - 0.3) / 0.12)) : 0;
  const shHit = shoving ? smooth((T - 0.3) / 0.12) * (1 - smooth((T - 0.6) / 0.4)) : 0;
  const scan = Math.sin(t * 0.43 + seed) * (1 - k) * (1 - aim) * (1 - sink);

  // death: jolt, onto both knees, the weight goes forward over the shield and down
  const side = u.seed < 0.5 ? -1 : 1;
  const jolt = dying ? A.bump(T / 0.35) : 0;
  const fall = dying ? clamp((T - 0.85) / 0.75, 0, 1) ** 2.2 : 0;
  const thud = dying ? A.bump((T - 1.6) / 0.24) * 0.05 : 0;

  // ---- pelvis: heavy, sinks at every step, over the standing foot
  const walk = k * (1 - kneel) * (1 - sink), limp = lame ? walk : 0;
  const cyc = g.ph / (PI * 2);
  const bob = Math.cos(g.ph * 2 + 0.5);
  const limpDip = limp * Math.max(0, Math.sin(g.ph + (badR ? 0 : PI))) * 0.16;
  let py = -0.08 + breath * 0.008 * (1 - k) - walk * (0.045 + 0.035 * bob) - aim * 0.05 - lean * 0.12 - limpDip - slack * 0.05
    - stag * 0.08 - shWind * 0.06 - shHit * 0.1;
  let px = -g.c * 0.05 * walk, pz = aim * 0.06 + stag * 0.16 + shWind * 0.12 - shHit * 0.28 - lean * 0.05;
  py = lerp(py, -KNEEL_DROP, kneel);
  py = lerp(py, -0.72, sink);
  let prx = -lean * 0.22 - shHit * 0.1, pry = -g.s * 0.09 * walk + clamp(-d.turn * 0.07, -0.15, 0.15), prz = g.c * 0.035 * walk + limpDip * 0.5 * (badR ? -1 : 1);
  if (dying) { py = lerp(py, -0.98, fall) + thud; pz = lerp(pz, -0.2, fall); prx = -1.38 * fall; prz = side * 0.2 * fall; }
  p.move('pelvis', px, py, pz);
  p.rot('pelvis', prx, pry, prz);

  // ---- torso
  const ay = clamp(u.aimYaw, -ARC, ARC), ap = clamp(u.aimPitch, -0.7, 0.8);
  const shake = rattle * Math.sin(t * 97) * 0.012 + scuttle * Math.sin(t * 61) * 0.03;
  const trx = -0.03 + breath * 0.01 - 0.07 * walk - aim * 0.03 + ap * 0.12 * aim + flinch * 0.05 + stag * 0.42 - slack * 0.17
    + shWind * 0.14 - shHit * 0.2 - lean * 0.26 + shake - sink * 0.22 * (1 - fall) + jolt * 0.34 + scuttle * 0.12 * (1 + Math.sin(t * 7)) + recoil * 0.014;
  const tryw = g.s * 0.13 * walk - pry * 0.6 + shWind * 0.42 - shHit * 0.5 - clamp(d.turn * 0.09, -0.2, 0.2) + stag * Math.sin(T * 9) * 0.22 + scan * 0.05;
  const trz = -g.c * 0.03 * walk - prz * 0.5 + stag * 0.1 * side + scuttle * Math.sin(t * 43) * 0.02 + side * 0.1 * fall;
  p.rot('torso', trx, tryw, trz);
  const head = lerp(clamp(u.aimYaw, -1, 1) * 0.8, 0, sink) - tryw * 0.8 + scan * 0.6;
  p.rot('head', -trx * 0.7 + ap * 0.4 - slack * 0.24 + stag * 0.35 - fall * 0.3 + flinch * 0.1, head, stag * 0.2 * side);

  // ---- furnace: the portcullis drops, the coals flare
  p.move('shutter', 0, -0.41 * d.open, -0.02 * d.open);
  p.rot('shutter', 0.16 * d.open, 0, 0);

  // ---- cannon: on the aim while it works, hanging at the hip otherwise, slumped while it vents
  const loose = 1 - aim;
  let gx = lerp(-0.2 + g.s * 0.05 * walk + breath * 0.012, 0, aim), gy = lerp(0.12 + scan * 0.1, 0, aim);
  gx = lerp(gx, ap - trx - prx, aim) - slack * 0.62 * loose - stag * 0.3 + shWind * 0.2;
  gy = lerp(gy, ay - tryw - pry, aim);
  gx = lerp(lerp(gx, -0.95 - trx, sink * 0.8) + jolt * 0.9, 1.42 - trx, fall);
  // Without the shield the left hand holds the cannon too, and it sits closer to the body.
  const braced = noShield ? aim : 0;
  p.rot('gun', gx + recoil * 0.02 + shake, gy, rattle * Math.sin(t * 83) * 0.02 + lerp(0.12, 0, aim));
  const kick = recoil * 0.05 + rattle * 0.012 * Math.sin(t * 71);
  p.move('gun', 0, 0, kick);
  p.rot('barrels', 0, 0, d.angle);
  _t.set(GUN[0] - SHOULDER[0], GUN[1] - SHOULDER[1], GUN[2] - SHOULDER[2] + kick).normalize();
  if (noGun) _t.set(0.3 + g.c * 0.02, -1, 0.05 + g.s * 0.3 * walk + stag * 0.4).normalize();
  _e.setFromQuaternion(_q1.setFromUnitVectors(UPPER_R, _t), 'YXZ');
  p.rot('upperR', _e.x, _e.y, _e.z);

  // ---- shield: on the root; it swings after the turning body
  const want = dying || venting || staggered ? HELD.open : charging ? (run ? HELD.run : HELD.front) : shWind > 0.4 ? HELD.wind : shoving && T < 0.72 ? HELD.shove
    : noGun ? HELD.front : winding || firing ? HELD.fire : HELD.guard;
  const swing = ease(shoving ? 24 : venting || staggered ? 8 : 7), h = d.sh;
  for (let i = 0; i < 6; i++) h[i] += (want[i] - h[i]) * swing;
  const lag = clamp(-d.turn * 0.13, -0.3, 0.3);
  const ground = kneel * -0.3 + lean * -0.02;
  let sx = h[0] + px * 0.5, sy = h[1] + ground + walk * bob * 0.018 + breath * 0.006, sz = h[2] - flinch * -0.03 + rattle * 0.006 * Math.sin(t * 77);
  let srx = h[3] + flinch * 0.05 + walk * g.c * 0.012, sry = h[4] + lag, srz = h[5] + walk * g.s * 0.02;
  if (dying) { const tip = clamp((T - 0.5) / 0.9, 0, 1) ** 2; srx = lerp(srx, 1.5, tip); sy = lerp(sy, -1.18, tip); sx -= tip * 0.35; sz += 0.1 * tip; }
  p.move('shield', sx, sy, sz);
  p.rot('shield', srx, sry, srz);

  // ---- left arm: the grip of the shield, the cannon when the shield is gone, or hanging
  _qp.setFromEuler(_e.set(prx, pry, prz, 'YXZ'));
  _qt.setFromEuler(_e.set(trx, tryw, trz, 'YXZ'));
  if (!noShield && !dying) {
    _t.set(GRIP[0] - SHIELD[0], GRIP[1] - SHIELD[1], GRIP[2] - SHIELD[2]).applyEuler(_e.set(srx, sry, srz, 'YXZ'));
    _t.x += SHIELD[0] + sx; _t.y += SHIELD[1] + sy; _t.z += SHIELD[2] + sz;
    toTorso(_t, px, py, pz);
  } else {
    _t.set(-0.86 - 0.1 * fall, 1.34 + sink * 0.1, -0.12 - g.s * 0.26 * walk - lean * 0.25 + stag * 0.3 - fall * 0.2);
    if (braced > 0.01) {
      _c.set(-0.16, -0.2, -0.42).applyEuler(_e.set(gx, gy, 0, 'YXZ'));
      _t.lerp(_c.set(_c.x + GUN[0], _c.y + GUN[1], _c.z + GUN[2]), braced);
    }
    if (shoving) _t.set(-0.3, 1.9 + shWind * 0.5, -0.5 - shHit * 0.3 + shWind * 0.4);
  }
  reach(p, ARM, _t, -1, -0.55, 0.45);

  // ---- legs
  const swingOff = STRIDE * DUTY * 0.5 * Math.min(1, k * 1.8) * (lame ? 0.7 : 1);
  _inv.copy(_qp).invert();
  for (let i = 0; i < 2; i++) {
    const L = LEGS[i], sgn = L.side, bad = i ? badL : badR;
    let phase = cyc + (i ? 0.5 : 0);
    phase -= Math.floor(phase);
    let along, lift = 0, toe = 0;
    const swingT = phase < DUTY ? 0 : (phase - DUTY) / (1 - DUTY);
    if (!swingT) along = swingOff * (1 - 2 * phase / DUTY);
    else {
      along = swingOff * (2 * smooth(swingT) - 1);
      lift = Math.sin(swingT * PI) * 0.2 * Math.min(1, k * 2.5) * (bad ? 0.35 : 1);
      toe = Math.sin(swingT * PI * 2) * -0.3 * Math.min(1, k * 2);
    }
    // planted yaw: turns only while the foot is in the air
    const error = wrap(u.yaw - d.feet[i]);
    if (k > 0.15) { if (swingT) d.feet[i] += error * ease(14); d.step[i] = 0; }
    else if (d.step[i] > 0) {
      d.step[i] = Math.max(0, d.step[i] - dt / STEP_S);
      d.feet[i] = d.from[i] + wrap(u.yaw - d.from[i]) * smooth(1 - d.step[i]);
      lift = Math.max(lift, Math.sin((1 - d.step[i]) * PI) * 0.13);
    } else if (Math.abs(error) > 0.24 && !(d.step[1 - i] > 0) && !kneel) { d.step[i] = 1; d.from[i] = d.feet[i]; }
    if (kneel > 0.5 || sink > 0.5 || Math.abs(error) > 1.1) d.feet[i] = u.yaw;
    const fy = wrap(d.feet[i] - u.yaw);
    // home of the foot: wider and one behind the other in the firing stance
    let hx = sgn * (ANKLE[0] + 0.05 + aim * 0.05 + lean * 0.02), hz = ANKLE[2] + sgn * (0.06 + aim * 0.17 + shHit * 0.16 + slack * 0.05) * (1 - k * 0.7);
    if (stag) hz += stag * 0.28 * (sgn > 0 ? 1 : 0);
    const cy = Math.cos(fy), sy_ = Math.sin(fy);
    let fx = hx * cy + hz * sy_ + d.mx * along, fz = -hx * sy_ + hz * cy + d.mz * along, fh = ANKLE[1] + lift;
    let polex = sgn * 0.22, poley = 0, polez = -1, pitch = toe, yawF = fy - sgn * 0.14;
    if (kneel > 0.01) {
      // On the bad knee, the good foot planted in front of it.
      fx = lerp(fx, sgn * (bad ? 0.3 : 0.36), kneel); fz = lerp(fz, bad ? 0.55 : -0.42, kneel); fh = lerp(fh, bad ? 0.2 : ANKLE[1], kneel);
      poley = lerp(poley, bad ? -0.9 : 0.4, kneel); pitch = lerp(pitch, bad ? -1.15 : 0, kneel);
    }
    if (sink > 0.01) {
      fx = lerp(fx, sgn * 0.36, sink); fz = lerp(fz, 0.62, sink); fh = lerp(fh, 0.2, sink);
      poley = lerp(poley, -0.8, sink); pitch = lerp(pitch, -1.2, sink);
      if (fall) { fz = lerp(fz, 0.95, fall); fh = lerp(fh, 0.24, fall); }
    }
    if (st === S.JUMP) { fh += 0.25; fz += sgn * 0.12; }
    if (st === S.CLIMB) { fh += 0.3 + 0.25 * Math.sin(t * 5 + i * PI); fz -= 0.2; }
    _t.set(fx, fh, fz);
    toPelvis(_t, px, py, pz);
    _p.set(polex, poley, polez).applyQuaternion(_inv);
    reach(p, L, _t, _p.x, _p.y, _p.z);
    // the foot keeps its own angle to the ground
    _q2.copy(_inv).multiply(_q1.setFromEuler(_e.set(pitch, yawF, 0, 'YXZ')));
    _e.setFromQuaternion(_q3.invert().multiply(_q2), 'YXZ');
    p.rot(L.end, _e.x, _e.y, _e.z);
  }
  p.rot('tabard', 0.05 + walk * (0.16 + 0.12 * Math.abs(g.s)) + kneel * 0.75 + sink * 0.9 * (1 - fall) + lean * -0.25 - prx + breath * 0.012, 0, g.s * 0.05 * walk);

  // ---- glow
  if (dying) {
    const flick = 0.5 + 0.5 * Math.sign(Math.sin(T * 27 + seed) + Math.sin(T * 15));
    p.glowAll(Math.max(0.05, (1 - smooth((T - 0.2) / 1.2)) * flick));
  } else {
    const hurt = u.hp < 0.33 ? 0.72 + 0.28 * Math.sin(t * 21 + seed) * Math.sin(t * 6.7) : 1;
    const surge = scuttle ? 1 + scuttle * 3 * (0.6 + 0.4 * Math.sin(t * (12 + scuttle * 30))) : 1;
    const cook = d.cookAt !== undefined && t - d.cookAt < COOK_S ? 1 : 0;
    p.glow('torso', (0.7 + d.open * 2.6 + d.heat * 0.5) * hurt * surge + cook);
    p.glow('head', (0.85 + aim * 0.6 + flinch) * hurt * surge);
    p.glow('gun', 0.5 + d.heat * 2.2 + (winding ? smooth(T / 0.9) : 0));
    p.glow('barrels', 0.12 + d.heat * 2.6 + recoil * 0.5);
    p.glow('drum', (0.6 + (winding || firing ? 0.7 : 0) + recoil * 0.4) * hurt);
    p.glow('shield', (0.5 + aim * 0.3 + lean * 1.2 + shWind + flinch * 0.8) * hurt * surge);
  }
  if (u.parts) {
    if (noShield) p.hide('shield');
    if (noGun) p.hide('gun');
    if (noDrum) p.hide('drum');
  }
  d.fresh = false;
}

/** Root space -> rest space of the pelvis' children. */
function toPelvis(v, px, py, pz) {
  v.x -= PELVIS[0] + px; v.y -= PELVIS[1] + py; v.z -= PELVIS[2] + pz;
  v.applyQuaternion(_c4.copy(_qp).invert());
  v.x += PELVIS[0]; v.y += PELVIS[1]; v.z += PELVIS[2];
  return v;
}
const _c4 = new THREE.Quaternion();
/** Root space -> rest space of the torso's children. */
function toTorso(v, px, py, pz) {
  toPelvis(v, px, py, pz);
  v.x -= TORSO[0]; v.y -= TORSO[1]; v.z -= TORSO[2];
  v.applyQuaternion(_c4.copy(_qt).invert());
  v.x += TORSO[0]; v.y += TORSO[1]; v.z += TORSO[2];
  return v;
}

/** Runs `n` times per second of `dt` on average, scaled down with distance. */
function due(d, key, dt, perSecond) {
  d[key] = (d[key] ?? 0) + dt * perSecond;
  if (d[key] < 1) return false;
  d[key] = Math.min(1, d[key] - 1);
  return true;
}

export default {
  id: 'templar',
  build,
  pose,
  deathTime: 2,
  breaks: { shield: ['shield'], gun: ['gun'], drum: ['drum'], legL: [], legR: [] },

  custom(name, args, ctx) {
    const fx = ctx?.fx, u = ctx?.unit;
    if (name === 'scuttle' && u?.data?.t !== undefined) u.data.scuttleAt = u.data.t;
    if (!fx || !ctx.partPoint) return;
    if (name === 'part') {
      if (args[0] === 'drum' && u?.data?.t !== undefined) u.data.cookAt = u.data.t;
      const at = args[0] === 'gun' ? ctx.partPoint('torso', GUN) : args[0] === 'drum' ? ctx.partPoint('torso', DRUM)
        : args[0] === 'legL' ? ctx.partPoint('shinL', [-KNEE[0], KNEE[1], -0.1]) : args[0] === 'legR' ? ctx.partPoint('shinR', [KNEE[0], KNEE[1], -0.1]) : null;
      if (at) { fx.sparks(at[0], at[1], at[2], 26, { color: 0xff7a1a, speed: 6, life: 0.6 }); fx.emit('smoke', at, { count: 5, scale: 0.8 }); }
    } else if (name === 'cookoff') {
      const at = ctx.partPoint('torso', DRUM);
      if (!at) return;
      fx.sparks(at[0], at[1], at[2], 40, { color: 0xffa040, speed: 10, life: 0.7 });
      fx.emit('fire', at, { count: 8, scale: 1.2 });
      fx.emit('smoke', at, { count: 8, scale: 1.5 });
    }
  },

  // Dust under the feet, the heat of the vent, rounds cooking off in the drum's cradle, the furnace before it blows.
  frame(u, dt, ctx) {
    const fx = ctx?.fx, d = u.data;
    if (!fx || d.t === undefined || u.dist > 120) return;
    const far = u.dist > 60 ? 0.4 : 1;
    if (u.speed > 0.4) {
      const step = Math.floor((u.walk / STRIDE + u.seed) * 2 + 0.02);
      if (d.dust !== undefined && step !== d.dust && far === 1) {
        const at = ctx.partPoint(step & 1 ? 'footR' : 'footL', [step & 1 ? ANKLE[0] : -ANKLE[0], 0.03, -0.1]);
        if (at) fx.emit('dust', at, { count: 4, scale: 0.7, speed: 1.2 });
      }
      d.dust = step;
    }
    if (u.state === S.SPECIAL2 && due(d, 'ventFx', dt, 22 * far)) {
      const at = ctx.partPoint('torso', [(Math.random() - 0.5) * 0.24, FURNACE[1] + (Math.random() - 0.3) * 0.2, FURNACE[2] - 0.12]);
      if (at) { fx.emit('ember', at, { count: 2, scale: 0.5 }); if (Math.random() < 0.5) fx.emit('smoke', at, { count: 1, scale: 0.55, speed: 1.2 }); }
      const tip = u.lost('gun') ? null : ctx.partPoint('barrels', [MUZZLE[0], MUZZLE[1], MUZZLE[2] + Math.random() * 0.6]);
      if (tip) fx.emit('smoke', tip, { count: 1, scale: 0.4, speed: 0.6 });
    }
    if (d.cookAt !== undefined && d.t - d.cookAt < COOK_S && due(d, 'cookFx', dt, 16 * far)) {
      const at = ctx.partPoint('torso', [(Math.random() - 0.5) * 0.4, DRUM[1] + (Math.random() - 0.5) * 0.3, DRUM[2] - 0.2]);
      if (at) { fx.sparks(at[0], at[1], at[2], 7, { color: 0xffb050, speed: 8, life: 0.4 }); fx.emit('fire', at, { count: 1, scale: 0.6 }); }
    }
    if (d.scuttleAt !== undefined && due(d, 'scuttleFx', dt, 26 * far)) {
      const at = ctx.partPoint('torso', [(Math.random() - 0.5) * 0.6, 1.7 + Math.random() * 0.7, -0.35]);
      if (at) { fx.emit('fire', at, { count: 1, scale: 0.8 }); fx.emit('ember', at, { count: 2, scale: 0.7 }); }
    }
  },
};
