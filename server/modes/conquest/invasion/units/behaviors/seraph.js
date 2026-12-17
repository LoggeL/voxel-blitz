// SERAPH. Gunship. The loop a defender learns:
//   MOVE    circles east of the front post, then flies to one end of a lane parallel to the line
//   WINDUP  hangs there, nose down the lane, while a ring fills on every spot a rocket will hit
//   ATTACK  flies the lane and empties both rocket boxes onto the rings, north-south along the walls
//   MOVE    banks away east and circles again
// Answers: step out of the rings. A destroyed rotor or box staggers it and breaks off the run; a lost
// box takes its half of the salvo with it. Two lost rotors (or a killing blow) drop it in a spiral,
// with a ring where the wreck will hit, on whoever stands there, Choir included. With both boxes
// gone it has one move left: a telegraphed dive into the defenders.
// While it circles it also answers an aircraft in the air: it turns on it, locks it (the pilot hears
// it) and sends a homing rocket from each box it still has, on the Choir's shared budget (_antiair.js).
import { UNIT_STATE } from '../../../../../../shared/invasion/wire.js';
import { PODS, muzzleOf } from '../../../../../../shared/invasion/units/seraph.js';
import { ANTI_AIR, claim, findAircraft, holdLock, launch, release, warn } from './_antiair.js';

export const TUNE = Object.freeze({
  sight: 150,
  orbit: Object.freeze({ ahead: 34, radius: 26, altitude: 17, firstMs: 2500, everyMs: Object.freeze([6500, 9500]) }),
  run: Object.freeze({ length: 40, rockets: 8, lead: 8, standoff: 16, altitude: 13, speed: 13,
    approachMs: 14000, windupMs: 1800, openMs: 350 }),
  rocket: Object.freeze({ speed: 32, damage: 55, radius: 3.5, structureDamage: 420 }),
  bank: Object.freeze({ ms: 2600, out: 28, along: 12, altitude: 20, speed: 15 }),
  rotor: Object.freeze({ staggerMs: 1100, slow: 0.78 }),
  box: Object.freeze({ staggerMs: 900 }),
  sag: Object.freeze({ speed: 2.5, floor: 7 }),
  crash: Object.freeze({ damage: 120, radius: 6, structureDamage: 900, units: 260 }),
  dive: Object.freeze({ windupMs: 1900, speed: 26, damage: 130, radius: 6, structureDamage: 1400, units: 200 }),
  air: Object.freeze({ range: 110, lockMs: 1600, gapMs: 520, everyMs: 7000,
    speed: 30, damage: 110, radius: 3.5, homing: 1.8 }),
});

export const ROTORS = Object.freeze(['fanFL', 'fanFR', 'fanRL', 'fanRR']);
/** Rocket boxes; rockets alternate between them. muzzleOf() gives the tube face in the firing pose. */
export const BOXES = Object.freeze([Object.freeze({ id: 'podL' }), Object.freeze({ id: 'podR' })]);
const BOX_IDS = BOXES.map(b => b.id);

/** Where to hurt the defence: the nearest defender, else the nearest standing structure, else the post. */
function targetPoint(u, api) {
  const t = api.findEnemy(u, { range: TUNE.sight, los: false });
  if (t) return { x: t.x, z: t.z, id: t.id };
  const goal = api.objective();
  let best = null, bestSq = Infinity;
  for (const s of api.structuresNear(goal.x, goal.z, 90)) {
    if (s.stage >= 3) continue;
    const sq = (s.x - u.x) ** 2 + (s.z - u.z) ** 2;
    if (sq < bestSq) { bestSq = sq; best = s; }
  }
  return best ? { x: best.x + 0.5, z: best.z + 0.5, id: null } : { x: goal.x, z: goal.z, id: null };
}

function circle(u, api, ms) {
  const d = u.data;
  d.mode = 'orbit';
  d.run = null;
  d.next = api.now + ms;
  u.target = null;
  api.setState(u, UNIT_STATE.MOVE);
}

function planRun(u, api) {
  const t = targetPoint(u, api), r = TUNE.run;
  // Start at the nearer end of the lane.
  const dir = u.z <= t.z ? 1 : -1;
  u.data.run = { x: t.x, z: t.z, dir, px: t.x + r.standoff, sz: t.z - dir * (r.length / 2 + r.lead),
    until: api.now + r.approachMs, t: 0, shots: [] };
  u.data.mode = 'approach';
  u.target = t.id;
  api.setState(u, UNIT_STATE.MOVE);
}

/** The run is locked in: fix every impact point and show its ring until the moment its rocket lands. */
function lineUp(u, api) {
  const run = u.data.run, r = TUNE.run, step = r.length / (r.rockets - 1);
  const flightMs = Math.hypot(r.standoff, r.lead, r.altitude) / TUNE.rocket.speed * 1000;
  run.shots = [];
  for (let i = 0; i < r.rockets; i++) {
    const box = BOXES[i & 1];
    if (api.partLost(u, box.id)) continue;
    const along = i * step, x = run.x, z = run.sz + run.dir * (r.lead + along), y = api.topY(x, z);
    run.shots.push({ box, along, x, y, z, fired: false });
    api.telegraph(x, y, z, TUNE.rocket.radius, r.windupMs + r.openMs + along / r.speed * 1000 + flightMs, 'rocket');
  }
  u.data.mode = 'windup';
  api.setState(u, UNIT_STATE.WINDUP, r.windupMs);
}

function flyRun(u, api, dt) {
  const run = u.data.run, r = TUNE.run, total = r.length + r.lead * 2;
  run.t += dt;
  const open = run.t * 1000 >= r.openMs, end = run.sz + run.dir * total;
  api.hover(u, dt, { x: run.px, z: open ? end : run.sz, altitude: r.altitude, speed: r.speed, face: false });
  api.face(u, run.px, end + run.dir * 12, 4, dt);
  const progress = (u.z - run.sz) * run.dir;
  let aimAt = null;
  for (const shot of run.shots) {
    if (shot.fired) continue;
    if (!open || progress < shot.along - 0.25) { aimAt ??= shot; continue; }
    shot.fired = true;
    if (api.partLost(u, shot.box.id)) continue;
    api.aim(u, shot.x, shot.y, shot.z);
    api.missile(u, { from: api.localToWorld(u, muzzleOf(shot.box.id, u.aimPitch)), target: [shot.x, shot.y, shot.z], ...TUNE.rocket, style: 'rocket' });
    api.custom(u, 'launch', shot.box.id);
  }
  if (aimAt) api.aim(u, aimAt.x, aimAt.y, aimAt.z);
  if (progress >= total - 1.5 || run.t > 14) {
    u.data.bank = { x: u.x + TUNE.bank.out, z: u.z + run.dir * TUNE.bank.along, until: api.now + TUNE.bank.ms };
    u.data.mode = 'bank';
    u.data.run = null;
    api.setState(u, UNIT_STATE.MOVE);
  }
}

/** Horizontal velocity of the death spiral, `t` seconds into the fall. */
function spiral(t, dir) {
  const a = dir * (2.4 * t + 0.9 * t * t), s = 7 * Math.min(1, t * 1.4);
  return [Math.cos(a) * s, Math.sin(a) * s];
}

/** Shot down: api.crash with a spiral laid over the fall, and a ring where the wreck will hit. */
function goDown(u, api) {
  if (u.motion?.kind === 'crash') return true;
  const dir = u.n & 1 ? 1 : -1, vx = u.vx * 0.7, vz = u.vz * 0.7;
  let vy = Math.min(0, u.vy);
  if (!api.crash(u, { ...TUNE.crash, spin: dir * 4 })) return false;
  u.data.mode = 'crash';
  u.data.run = null;
  const motion = u.motion, fall = motion.step.bind(motion);
  let age = 0;
  motion.step = (unit, dt) => {
    age += dt;
    const [sx, sz] = spiral(age, dir);
    unit.x += sx * dt; unit.z += sz * dt;
    return fall(unit, dt);
  };
  let x = u.x, y = u.y, z = u.z, t = 0;
  const h = 1 / 60;
  do {
    t += h;
    const [sx, sz] = spiral(t, dir);
    vy = Math.max(-38, vy - 16 * h);
    x += (vx + sx) * h; y += vy * h; z += (vz + sz) * h;
  } while (t < 7 && !api.solid(x, y, z));
  api.telegraph(x, api.topY(x, z), z, TUNE.crash.radius, t * 1000, 'rocket');
  api.custom(u, 'crash');
  return true;
}

function startAntiAir(u, api) {
  const d = u.data, now = api.now, o = TUNE.air;
  if (now < (d.airAt ?? 0) || now < (d.airScanAt ?? 0)) return false;
  d.airScanAt = now + ANTI_AIR.scanMs;
  const boxes = BOXES.length - api.partsLost(u, BOX_IDS);
  if (boxes <= 0) return false;
  const hull = findAircraft(u, api, o.range);
  if (!hull) return false;
  const count = claim(api, u, hull, boxes, o.lockMs + boxes * o.gapMs + 800);
  if (!count) return false;
  d.air = { hull, count, fired: 0, fireAt: now + o.lockMs };
  d.mode = 'intercept';
  u.target = hull.id;
  warn(hull, 1);
  api.setState(u, UNIT_STATE.WINDUP, o.lockMs);
  return true;
}

function dropAntiAir(u, api) {
  if (!u.data.air) return;
  release(api, u, u.data.air.hull);
  u.data.air = null;
}

function intercept(u, api, dt) {
  const d = u.data, a = d.air, v = a.hull, now = api.now, o = TUNE.air;
  api.hover(u, dt, { altitude: TUNE.orbit.altitude, face: false });
  if (!holdLock(u, api, dt, a, o.range, a.fireAt - now < o.lockMs / 2 ? 2 : 1)) {
    dropAntiAir(u, api);
    d.airAt = now + 2500;
    circle(u, api, Math.max(1500, d.next - now));
    return;
  }
  api.face(u, v.x, v.z, 4, dt);
  api.aim(u, v.x, v.y + 1.4, v.z);
  if (now < a.fireAt) return;
  if (u.state === UNIT_STATE.WINDUP) api.setState(u, UNIT_STATE.ATTACK);
  const left = BOXES.filter(box => !api.partLost(u, box.id));
  if (a.fired < a.count && left.length) {
    const box = left[a.fired % left.length];
    launch(u, api, v, { from: api.localToWorld(u, muzzleOf(box.id, u.aimPitch)), speed: o.speed, damage: o.damage, radius: o.radius, homing: o.homing });
    api.custom(u, 'launch', box.id);
    a.fired++;
    a.fireAt = now + o.gapMs;
    return;
  }
  dropAntiAir(u, api);
  d.airAt = now + o.everyMs;
  circle(u, api, Math.max(1500, d.next - now));
}

function startDive(u, api) {
  const t = targetPoint(u, api), D = TUNE.dive, y = api.topY(t.x, t.z);
  const flightMs = Math.hypot(t.x - u.x, y - u.y, t.z - u.z) / D.speed * 1000;
  u.data.dive = { x: t.x, y: y + 1, z: t.z, flightMs, until: 0 };
  u.data.mode = 'diveAim';
  u.target = t.id;
  api.telegraph(t.x, y, t.z, D.radius, D.windupMs + flightMs, 'rocket');
  api.setState(u, UNIT_STATE.WINDUP, D.windupMs);
}

export default {
  spawn(u, api) {
    u.data.mode = 'orbit';
    u.data.next = api.now + TUNE.orbit.firstMs + (u.n % 3) * 1500;
  },

  update(u, api, dt) {
    const d = u.data, now = api.now;
    if (api.staggered(u, dt)) {
      // A hit that staggers it breaks off whatever it was doing; it sags while it recovers.
      if (d.mode !== 'orbit') { dropAntiAir(u, api); d.mode = 'orbit'; d.run = null; d.next = now + 3000; }
      const y = Math.max(Math.min(u.y, api.topY(u.x, u.z) + TUNE.sag.floor), u.y - TUNE.sag.speed * dt);
      u.vx = u.vz = 0; u.vy = (y - u.y) / dt; u.y = y;
      return;
    }
    switch (d.mode) {
      case 'intercept':
        intercept(u, api, dt);
        return;
      case 'approach': {
        const run = d.run;
        const left = api.hover(u, dt, { x: run.px, z: run.sz, altitude: TUNE.run.altitude });
        if (left < 1.2) lineUp(u, api);
        else if (now >= run.until) circle(u, api, 2000);
        return;
      }
      case 'windup': {
        const run = d.run;
        api.hover(u, dt, { x: run.px, z: run.sz, altitude: TUNE.run.altitude, face: false });
        api.face(u, run.px, run.sz + run.dir * 12, 3.5, dt);
        const first = run.shots[0];
        if (first) api.aim(u, first.x, first.y, first.z);
        if (now >= u.stateUntil) { d.mode = 'run'; api.setState(u, UNIT_STATE.ATTACK); }
        return;
      }
      case 'run':
        flyRun(u, api, dt);
        return;
      case 'bank': {
        api.hover(u, dt, { x: d.bank.x, z: d.bank.z, altitude: TUNE.bank.altitude, speed: TUNE.bank.speed });
        if (now >= d.bank.until) {
          const [min, max] = TUNE.orbit.everyMs;
          circle(u, api, min + api.rand() * (max - min));
        }
        return;
      }
      case 'diveAim': {
        api.hover(u, dt, { altitude: TUNE.orbit.altitude, face: false });
        api.face(u, d.dive.x, d.dive.z, 4, dt);
        api.aim(u, d.dive.x, d.dive.y, d.dive.z);
        if (now >= u.stateUntil) {
          d.mode = 'dive';
          d.dive.until = now + d.dive.flightMs + 2500;
          api.setState(u, UNIT_STATE.SPECIAL);
        }
        return;
      }
      case 'dive': {
        const D = TUNE.dive;
        if (api.dive(u, dt, { x: d.dive.x, y: d.dive.y, z: d.dive.z, speed: D.speed }) || now >= d.dive.until) {
          u.vx = u.vy = u.vz = 0;
          if (api.crash(u, { damage: D.damage, radius: D.radius, structureDamage: D.structureDamage, units: D.units })) d.mode = 'crash';
        }
        return;
      }
      default: {
        if (u.state !== UNIT_STATE.MOVE) api.setState(u, UNIT_STATE.MOVE);
        const goal = api.objective(), O = TUNE.orbit;
        api.orbit(u, dt, { x: goal.x + O.ahead, z: goal.z, radius: O.radius, altitude: O.altitude });
        if (startAntiAir(u, api)) return;
        if (now < d.next) return;
        if (api.partsLost(u, BOX_IDS) >= BOX_IDS.length) startDive(u, api);
        else planRun(u, api);
      }
    }
  },

  onDamage(_u, hit) { return hit.amount; },

  onPartDestroyed(u, zoneId, api) {
    api.custom(u, 'part', zoneId);
    if (ROTORS.includes(zoneId)) {
      if (api.partsLost(u, ROTORS) >= 2) { goDown(u, api); return; }
      api.speedMul(u, 'rotor', TUNE.rotor.slow);
      api.stagger(u, TUNE.rotor.staggerMs);
      return;
    }
    const box = BOXES.find(b => b.id === zoneId);
    if (!box) return;
    const [x, y, z] = api.localToWorld(u, PODS[box.id].muzzle);
    api.fx('boom', Math.round(x * 100) / 100, Math.round(y * 100) / 100, Math.round(z * 100) / 100, 2.2, 'shell');
    api.stagger(u, TUNE.box.staggerMs);
  },

  onLethal(u, _hit, api) { dropAntiAir(u, api); return goDown(u, api); },

  onDeath(u, api) { dropAntiAir(u, api); },
};
