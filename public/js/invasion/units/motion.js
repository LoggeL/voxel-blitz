/**
 * Secondary motion on top of every model's pose: weight, turn lean, hit reactions, settling, planted feet.
 *
 *   stepMotion(unit, u, dt)      once per rendered frame for a live or dying unit; keeps its state in unit.mot
 *   applyMotion(type, poser, u)  after model.pose() wherever the unit is evaluated (drawing, wrecks, part points).
 *                                The first call after a step finishes that step (it needs the pose); later calls
 *                                in the same frame only read u.mot
 *
 * On top of the pose, in this order:
 *   1. a cross-fade from the last pose drawn when the state changes (never into an ATTACK: its blow is server-timed)
 *   2. the body's own weight: it leans into acceleration, braking and turns, sinks on a landing and on heavy steps,
 *      rests over the standing foot, and is knocked the way a shot pushes it
 *   3. the feet are put back on the ground they stand on (feet.js)
 * A dying unit is thrown and turned so that it falls away from what killed it (`impact`).
 *
 * From the view, if present: `unit.hitDir` (world yaw a hit pushes toward) and `unit.impact` { dir, cause, over }.
 * Without hitDir a hit pushes a unit back from where it faces. Yaw 0 looks along -Z, like everywhere.
 *
 * A model tunes this with an optional `motion` (all fields optional):
 *   legs    [{ upper, lower, foot, ankle, group, bend }]  legs with feet on the ground; `ankle` only without a foot part
 *   sway    [part, ...]  what leans; default: every root part that is no leg
 *   torso, head          parts that twist and nod on their own; default 'torso' / 'chest' and 'head'
 *   free    [part, ...]  spinning parts, left out of the cross-fade
 *   pivot   height the body leans around (default: just above the ankles)
 *   lean, hit            factors on the lean and on the hit reaction
 *   blend                factor on the cross-fade time
 *   fall    heading, relative to the unit, that its DYING pose falls toward (0 forward, PI back); null: no turning
 */
import { UNIT_STATE as S } from '../../../../shared/invasion/wire.js';
import { Spring, clamp, eulerTo, smooth, toEuler, wrapAngle } from './rig.js';
import { LEG_F, compileLegs, readFeet, solveFeet, steerFeet, stepFeet } from './feet.js';

const PI = Math.PI;
/** Beyond these distances (times the size of the unit) body weight and standing feet are too small to see. */
const NEAR_M = 48, FEET_M = 30;
/**
 * By armor class: `lean` rad per m/s2 and its limit, `hit` lean of one hit, `twist` of the torso, `push` metres,
 * `shake` metres of shudder, `w` stiffness of the body springs, `fade` factor on the cross-fade, `turn` most radians
 * a corpse is spun toward its fall.
 */
const CLASS = {
  light: { lean: 0.02, max: 0.24, hit: 0.13, twist: 0.3, push: 0.07, shake: 0, w: 13, fade: 1, turn: 2.4, drop: 0.05 },
  medium: { lean: 0.017, max: 0.17, hit: 0.07, twist: 0.17, push: 0.035, shake: 0, w: 10, fade: 1.15, turn: 1.5, drop: 0.05 },
  heavy: { lean: 0.013, max: 0.1, hit: 0.018, twist: 0.04, push: 0.012, shake: 0.006, w: 6.5, fade: 1.5, turn: 0.6, drop: 0.035 },
  siege: { lean: 0.009, max: 0.05, hit: 0.003, twist: 0, push: 0, shake: 0.009, w: 4.5, fade: 1.7, turn: 0, drop: 0.02 },
};

/** Seconds a state fades in over the pose before it. */
function fadeTime(from, to) {
  switch (to) {
    case S.ATTACK: return 0;
    case S.WINDUP: case S.SPECIAL: case S.SPECIAL2: return from === S.WINDUP ? 0.06 : 0.13;
    case S.STAGGER: case S.DYING: return 0.07;
    case S.JUMP: return 0.08;
    default: return 0.2;
  }
}

const plans = new WeakMap();

/** What motion needs to know about a unit type, worked out once. */
function planOf(type) {
  let plan = plans.get(type);
  if (plan) return plan;
  const cfg = type.model.motion ?? {}, parts = type.parts;
  const index = name => (name == null ? -1 : type.index.get(name) ?? -1);
  const legs = compileLegs(type, cfg.legs);
  const uppers = new Set(legs?.map(leg => leg.upper));
  const sway = cfg.sway ? cfg.sway.map(index).filter(i => i >= 0)
    : parts.map((part, i) => i).filter(i => parts[i].parent < 0 && !uppers.has(i));
  const torso = cfg.torso !== undefined ? index(cfg.torso) : Math.max(index('torso'), index('chest'));
  const free = new Uint8Array(parts.length);
  for (const name of cfg.free ?? []) if (index(name) >= 0) free[index(name)] = 1;
  const c = CLASS[type.def.armor] ?? CLASS.medium, air = type.def.nav === 'air';
  plan = {
    count: parts.length, legs, sway: Int32Array.from(sway), torso, head: index(cfg.head ?? 'head'), free, c, air,
    roots: Int32Array.from(parts.map((part, i) => i).filter(i => parts[i].parent < 0)),
    hips: Int32Array.from((legs ?? []).filter(leg => leg.root < 0).map(leg => leg.upper)),
    pivot: cfg.pivot ?? (legs ? legs[0].a[1] + 0.12 * legs[0].len : type.def.height * (air ? 0.5 : 0.12)),
    lean: (cfg.lean ?? (air ? 0.5 : 1)) * c.lean, max: c.max * (cfg.lean ?? 1), hit: cfg.hit ?? 1,
    blend: (cfg.blend ?? 1) * c.fade, fall: cfg.fall === undefined ? 0 : cfg.fall,
    size: Math.max(0.6, type.def.height / 1.9), leg: legs ? legs[0].len : 0,
  };
  plans.set(type, plan);
  return plan;
}

function createMotion(unit, plan) {
  const n = plan.count, seed = unit.seed ?? 0;
  const s2 = (seed * 7.31) % 1, s3 = (seed * 13.7) % 1;
  return {
    plan, seed, scale: unit.scale || 1, fresh: true, tick: false, dt: 0, near: false, drawn: false,
    // cross-fade
    last: new Float32Array(n * 7), from: new Float32Array(n * 7), state: -1, fadeT: 0, fadeS: 0,
    // body
    age: -1, x: 0, y: 0, z: 0, yaw: 0, vx: 0, vz: 0, sx: 0, sz: 0, vy: 0, turn: 0,
    pitch: new Spring(), roll: new Spring(), drop: new Spring(), side: new Spring(),
    hitP: new Spring(), hitR: new Spring(), hitY: new Spring(), pushX: new Spring(), pushZ: new Spring(), shake: 0, shakeT: 0,
    hitTime: Infinity, heading: 0, steer: 0,
    // small fixed differences in posture, so a rank does not stand like copies
    tilt: (seed - 0.5) * 0.06, twist: (s2 - 0.5) * 0.12, nod: (s3 - 0.5) * 0.1, rate: 0.85 + 0.3 * s2,
    // feet
    feet: new Float32Array((plan.legs?.length ?? 0) * LEG_F), grip: 0, plants: 0, over: 0,
    // death
    death: 0, spin: 0, slide: 0, jolt: 0, dirX: 0, dirZ: 0,
  };
}

function reset(m, unit, u) {
  m.fresh = true;
  m.scale = unit.scale || 1;
  m.x = u.x; m.y = u.y; m.z = u.z; m.yaw = u.yaw;
  m.vx = m.vz = m.sx = m.sz = m.turn = 0; m.vy = u.vy;
  m.pitch.reset(); m.roll.reset(); m.drop.reset(); m.side.reset();
  m.hitP.reset(); m.hitR.reset(); m.hitY.reset(); m.pushX.reset(); m.pushZ.reset();
  m.shake = 0; m.fadeS = 0; m.state = u.state; m.grip = 0; m.death = 0; m.drawn = false; m.plants = 0;
}

/** `dir` is a world yaw; without one the hit pushes the unit straight back. */
function takeHit(m, u, dir, strength = 1) {
  const c = m.plan.c, k = m.plan.hit * strength;
  const rel = Number.isFinite(dir) ? dir - u.yaw : PI;
  const x = -Math.sin(rel), z = -Math.cos(rel);
  // Rapid fire adds up to a limit, then it only shakes.
  const room = 1 - clamp(Math.abs(m.hitP.x) / (c.hit * 2.2), 0, 0.85);
  m.hitP.kick(z * c.hit * k * room, 11);
  m.hitR.kick(-x * c.hit * k * room, 11);
  m.hitY.kick((x !== 0 ? x : m.seed - 0.5) * c.twist * k * room + (m.seed - 0.5) * c.twist * 0.5 * room, 12);
  m.pushX.kick(x * c.push * k * room, 10);
  m.pushZ.kick(z * c.push * k * room, 10);
  m.shake = Math.min(2.4, m.shake + k);
}

function startDeath(m, u, impact) {
  const plan = m.plan, c = plan.c;
  m.death = 1; m.spin = 0; m.slide = 0; m.jolt = 0;
  if (!impact || !Number.isFinite(impact.dir) || impact.dir < -0.5) return;
  const rel = wrapAngle(impact.dir - u.yaw), over = clamp(impact.over ?? 0, 0, 4);
  const blast = impact.cause === 'blast' ? 1 : 0, calm = impact.cause === 'fire' ? 0.15 : impact.cause === 'crush' ? 0.3 : 1;
  m.dirX = -Math.sin(rel); m.dirZ = -Math.cos(rel);
  m.jolt = c.hit * (1.6 + 0.8 * Math.min(over, 2) + blast) * calm;
  m.slide = c.push * (3 + 2.5 * Math.min(over, 2) + 3 * blast) * calm;
  if (plan.fall !== null) {
    const off = wrapAngle(rel - plan.fall), most = c.turn * (0.4 + 0.3 * Math.min(over, 2) + 0.3 * blast) * calm;
    m.spin = clamp(off, -most, most);
  }
}

export function stepMotion(unit, u, dt) {
  const type = unit.type;
  if (!type?.model) { u.mot = unit.mot = null; return; }
  const plan = planOf(type);
  let m = unit.mot;
  if (!m || m.plan !== plan) m = unit.mot = createMotion(unit, plan);
  u.mot = m;
  const moved = Math.hypot(u.x - m.x, u.z - m.z);
  if (m.age < 0 || u.age - m.age > 0.25 || u.age < m.age || moved > 4 * m.scale) reset(m, unit, u);
  m.age = u.age;
  if (!(dt > 0)) return;
  m.tick = true;
  m.dt = dt;
  m.near = u.dist < NEAR_M * plan.size * m.scale;
  const c = plan.c, dying = u.state === S.DYING;

  // ---- state change: fade from the last pose drawn
  if (u.state !== m.state) {
    const seconds = fadeTime(m.state, u.state) * plan.blend * m.rate;
    if (m.state === S.JUMP && !dying) m.drop.kick(c.drop * plan.size * 1.6, c.w);
    m.state = u.state;
    if (m.drawn && seconds > 0) { m.from.set(m.last); m.fadeT = 0; m.fadeS = seconds; }
    else m.fadeS = 0;
    if (dying) startDeath(m, u, u.impact ?? unit.impact);
  } else if (m.fadeS > 0 && (m.fadeT += dt) >= m.fadeS) m.fadeS = 0;

  // ---- how it moves: velocity in its own frame, smoothed over the 20 Hz rows
  const inv = 1 / (dt * m.scale), vx = (u.x - m.x) * inv, vz = (u.z - m.z) * inv;
  const fast = 1 - Math.exp(-dt / 0.07), slow = 1 - Math.exp(-dt / 0.24);
  m.vx += (vx - m.vx) * fast; m.vz += (vz - m.vz) * fast;
  m.sx += (m.vx - m.sx) * slow; m.sz += (m.vz - m.sz) * slow;
  const rate = clamp(wrapAngle(u.yaw - m.yaw) / dt, -6, 6);
  m.turn += (rate - m.turn) * (1 - Math.exp(-dt / 0.1));
  m.x = u.x; m.z = u.z; m.yaw = u.yaw;
  const cy = Math.cos(u.yaw), sy = Math.sin(u.yaw);
  const ax = (m.vx - m.sx) / 0.24, az = (m.vz - m.sz) / 0.24;
  const lx = ax * cy - az * sy, lz = az * cy + ax * sy;
  const airborne = u.state === S.JUMP || u.state === S.CLIMB;
  const give = airborne || dying ? 0 : plan.lean;
  const limit = (v, max) => v / (1 + Math.abs(v) / max);
  const e = Math.exp(-c.w * dt);
  m.pitch.step(limit(lz * give, plan.max), c.w, dt, e);
  m.roll.step(limit(-lx * give, plan.max), c.w, dt, e);

  // ---- landing: what the fall speed had is taken by the legs
  if (m.vy < -2.5 && u.vy > m.vy * 0.4 && !dying) m.drop.kick(Math.min(0.24, c.drop * -m.vy * 0.5) * plan.size, c.w);
  m.vy += (u.vy - m.vy) * (1 - Math.exp(-dt / 0.05));
  m.drop.step(0, c.w, dt, e);

  // ---- hits
  if (u.hitTime < m.hitTime && u.hitTime < 0.25 && !dying) takeHit(m, u, unit.hitDir);
  m.hitTime = u.hitTime;
  const e11 = Math.exp(-11 * dt);
  m.hitP.step(0, 11, dt, e11); m.hitR.step(0, 11, dt, e11); m.hitY.step(0, 11, dt, e11);
  m.pushX.step(0, 11, dt, e11); m.pushZ.step(0, 11, dt, e11);
  m.shake *= Math.exp(-dt * 9); m.shakeT += dt;

  // ---- weight over the standing foot; an idle walker changes its leg now and then
  let over = m.over;
  if (u.speed < 0.3 && u.state === S.IDLE) over += Math.sin(u.age * (0.42 / Math.sqrt(plan.size)) * m.rate * 2 + m.seed * 20) * plan.leg * 0.06;
  m.side.step(m.near && !airborne && !dying ? over * 0.24 : 0, c.w * 0.8, dt);

  // ---- which way it walks, relative to where it faces
  const vlx = m.vx * cy - m.vz * sy, vlz = m.vz * cy + m.vx * sy, v = Math.hypot(vlx, vlz);
  m.heading = v > 0.5 ? Math.atan2(-vlx, -vlz) : 0;
  m.steer += wrapAngle(m.heading - m.steer) * (1 - Math.exp(-dt * 8));
  m.steer = wrapAngle(m.steer);
  const hold = plan.legs && u.dist < FEET_M * plan.size * m.scale && !airborne && !dying && Math.abs(u.vy) < 5;
  m.grip = clamp(m.grip + (hold ? dt : -dt) * 9, 0, 1);
  if (m.fresh && hold) m.grip = 1;
}

const _m = new Float64Array(9), _a = new Float64Array(9), _o = new Float64Array(9);

/** Rotate a part by _m around (qx, qy, qz) in its parent's frame and move it. */
function sway(type, poser, i, qx, qy, qz, dx, dy, dz, turnToo) {
  const p = type.parts[i].pivot, r = i * 3;
  const x = p[0] + poser.t[r] - qx, y = p[1] + poser.t[r + 1] - qy, z = p[2] + poser.t[r + 2] - qz;
  poser.t[r] = _m[0] * x + _m[1] * y + _m[2] * z + qx - p[0] + dx;
  poser.t[r + 1] = _m[3] * x + _m[4] * y + _m[5] * z + qy - p[1] + dy;
  poser.t[r + 2] = _m[6] * x + _m[7] * y + _m[8] * z + qz - p[2] + dz;
  if (!turnToo) return;
  eulerTo(_a, 0, poser.r[r], poser.r[r + 1], poser.r[r + 2]);
  for (let a = 0; a < 9; a += 3) for (let b = 0; b < 3; b++) _o[a + b] = _m[a] * _a[b] + _m[a + 1] * _a[3 + b] + _m[a + 2] * _a[6 + b];
  toEuler(_o, poser.r, r);
}

function crossFade(m, poser) {
  const { plan, from } = m, n = plan.count, k = 1 - smooth(m.fadeT / m.fadeS);
  for (let i = 0; i < n; i++) {
    const o = i * 7;
    if (plan.free[i] || poser.h[i] || from[o + 6] < 0.05 || poser.s[i] < 0.05) continue;
    const r = i * 3;
    for (let j = 0; j < 3; j++) {
      poser.r[r + j] += wrapAngle(from[o + j] - poser.r[r + j]) * k;
      poser.t[r + j] += (from[o + 3 + j] - poser.t[r + j]) * k;
    }
    poser.s[i] += (from[o + 6] - poser.s[i]) * k;
  }
}

export function applyMotion(type, poser, u) {
  const m = u.mot, plan = m.plan;
  if (!plan || plan.count !== type.parts.length) return;
  const tick = m.tick, dying = u.state === S.DYING;
  m.tick = false;
  if (u.state === m.state && m.fadeS > 0) crossFade(m, poser);
  if (tick) {
    const last = m.last;
    for (let i = 0; i < plan.count; i++) {
      const o = i * 7, r = i * 3;
      last[o] = poser.r[r]; last[o + 1] = poser.r[r + 1]; last[o + 2] = poser.r[r + 2];
      last[o + 3] = poser.t[r]; last[o + 4] = poser.t[r + 1]; last[o + 5] = poser.t[r + 2];
      last[o + 6] = poser.h[i] ? 0 : poser.s[i];
    }
    m.drawn = true;
  }
  if (dying) { fallAway(m, type, poser, u); m.fresh = false; return; }
  if (!m.near) { m.fresh = false; m.plants = 0; return; }

  const legs = plan.legs, planted = legs && m.grip > 0;
  if (planted) {
    readFeet(type, poser, legs);
    if (Math.abs(m.steer) > 0.12) steerFeet(legs, Math.cos(m.steer), Math.sin(m.steer));
    if (tick) {
      stepFeet(m, u, legs, m.dt);
      m.fresh = false;
    }
  } else m.plants = 0;

  // ---- the body on its legs
  const c = plan.c, quake = c.shake * plan.size * m.shake;
  const rx = m.pitch.x + m.hitP.x, rz = m.roll.x + m.hitR.x + (plan.air ? 0 : m.tilt * 0.3);
  const dx = m.side.x + m.pushX.x + quake * Math.sin(m.shakeT * 83), dz = m.pushZ.x + quake * Math.sin(m.shakeT * 71 + 1);
  const dy = -Math.max(0, m.drop.x) - Math.abs(m.side.x) * 0.12;
  eulerTo(_m, 0, rx, 0, rz);
  for (let i = 0; i < plan.sway.length; i++) sway(type, poser, plan.sway[i], 0, plan.pivot, 0, dx, dy, dz, true);
  for (let i = 0; i < plan.hips.length; i++) sway(type, poser, plan.hips[i], 0, plan.pivot, 0, dx, dy, dz, false);
  const calm = c.twist > 0.1 ? 1 : 0.25, lag = clamp(m.turn * 0.045, -0.16, 0.16) * calm;
  if (plan.torso >= 0) {
    const t = plan.torso * 3;
    poser.r[t] += m.hitP.x * 0.8 + m.tilt * calm;
    poser.r[t + 1] += m.hitY.x - lag + m.twist * 0.4 * calm;
    poser.r[t + 2] += m.hitR.x * 0.5 - m.roll.x * 0.35;
  }
  if (plan.head >= 0) {
    // The head keeps looking where it goes and is thrown after the body by a hit.
    const t = plan.head * 3;
    poser.r[t] += m.hitP.x * 1.3 - m.pitch.x * 0.5 + m.nod * calm;
    poser.r[t + 1] += lag * 2 - m.hitY.x * 0.4 + m.twist * calm;
    poser.r[t + 2] -= m.roll.x * 0.6;
  }
  if (planted) solveFeet(type, poser, m, u, legs, m.grip);
}

/** A corpse is thrown the way of the blow, and turned so that its fall goes there too. */
function fallAway(m, type, poser, u) {
  if (!m.jolt && !m.spin && !m.slide) return;
  const t = u.stateTime, k = 1 - Math.exp(-t * 5.5), hit = Math.exp(-t * 7) * (1 - Math.exp(-t * 45)) * 1.5 * m.jolt;
  const go = m.slide * m.plan.size * k, hop = m.plan.c.push * 2 * m.plan.size * Math.sin(PI * clamp(t / 0.34, 0, 1)) * Math.min(1, m.slide * 3);
  eulerTo(_m, 0, m.dirZ * hit, m.spin * smooth(t / 0.55), -m.dirX * hit);
  const roots = m.plan.roots;
  for (let i = 0; i < roots.length; i++) sway(type, poser, roots[i], 0, 0, 0, m.dirX * go, hop, m.dirZ * go, true);
}
