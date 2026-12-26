// CANTOR: rocket trooper. He keeps 40-70 m, braces while his organ pipes light up (WINDUP), looses five
// slow unguided rockets onto a ring that is telegraphed before the first one leaves (ATTACK), then pumps
// the pipes down again (SPECIAL2). Turrets and walls come before soldiers.
// Answers: step out of the ring or behind cover, run him down during the reload or inside his minimum
// range, or shoot the rack: without it he only has a sidearm, and a loaded rack cooks off in his own line.
// An aircraft in the air comes before all of that: he locks it (the pilot hears it) and sends up to
// `air.seekers` homing rockets, within the Choir's shared budget for that aircraft (_antiair.js).
import { UNIT_STATE } from '../../../../../../shared/invasion/wire.js';
import { ANTI_AIR, airborne, claim, findAircraft, holdLock, launch, release, warn } from './_antiair.js';
import { throwVeil } from './_veil.js';
import { present } from './_common.js';
import { flat } from '../util.js';

// States as the model reads them: WINDUP / ATTACK / SPECIAL2 are always rockets, SPECIAL is always the carbine.
const { IDLE, MOVE, WINDUP, ATTACK, SPECIAL, SPECIAL2 } = UNIT_STATE;

export const CANTOR = Object.freeze({
  sight: 78,
  far: 70,               // closes in until the target is this near
  flee: 32,              // a visible soldier inside this makes him give ground
  fleeMs: 3500,
  standMs: 5500,         // and then he stands for this long: he can be run down
  backSpeed: 2.4,
  retargetMs: 450,
  minRange: Object.freeze({ soldier: 16, vehicle: 14, structure: 10 }),
  weight: Object.freeze({ railgun: 0.3, tesla: 0.3, mortar: 0.3, flame: 0.35, atturret: 0.3, mgturret: 0.35, trebuchet: 0.35, wreckarm: 0.45, thresher: 0.6, gate: 0.65, wall: 0.7, steelwall: 0.75, ammo: 0.8, sandbags: 1, vehicle: 0.85, soldier: 1 }),
  windupMs: 1700,
  lockMs: 550,           // the aim freezes and the ring appears this long before the first rocket
  attackMs: 1200,
  reloadMs: 3600,
  pauseMs: Object.freeze([900, 2400]),
  batteryRange: 30,      // at most `battery` cantors this close to each other fire at the same time
  battery: 2,
  // Launch offsets and times match the five pipes of the model.
  fireAtMs: Object.freeze([60, 190, 320, 450, 580]),
  // Pipe mouths of the model in the firing brace, the instant before each one kicks.
  pipes: Object.freeze([[-0.37, 2.5, 0.15], [-0.18, 2.5, 0.23], [0, 2.48, 0.26], [0.19, 2.49, 0.27], [0.37, 2.46, 0.27]].map(p => Object.freeze(p))),
  rocket: Object.freeze({ speed: 24, damage: 30, radius: 3, structureDamage: 130 }),
  scatter: Object.freeze({ soldier: 3.2, vehicle: 1.8, structure: 1.1 }),
  vehicleHoming: 0.6,
  air: Object.freeze({ range: 85, seekers: 2, lockMs: 1400, gapMs: 520, reloadMs: 2600, pauseMs: Object.freeze([700, 1800]),
    speed: 46, damage: 95, radius: 3.5, pipes: Object.freeze([0, 4]) }),
  cookoff: Object.freeze({ radius: 5, damage: 28, units: 170, delayMs: 140 }),
  sidearm: Object.freeze({ range: 32, hold: 20, damage: 6, burst: 3, gapMs: 150, everyMs: 2300, windupMs: 450, spread: 0.055,
    muzzle: Object.freeze([0.22, 1.46, -0.69]) }),
  disarmedSpeed: 1.2,
  wallSwingMs: 600,
});

const C = CANTOR;
/** Height above a target's `y` that he looks at to decide whether he sees it. */
const sightY = t => (t.kind === 'structure' ? t.top + 0.35 : t.y + (t.kind === 'vehicle' ? 1.4 : 1.1));

function structureTarget(s) {
  let x = 0, z = 0, top = -Infinity, low = Infinity;
  for (const [cx, cy, cz] of s.cells) {
    x += cx + 0.5; z += cz + 0.5;
    top = Math.max(top, cy + 1); low = Math.min(low, cy);
  }
  return { kind: 'structure', id: String(s.id), x: x / s.cells.length, y: low, z: z / s.cells.length, top, ref: s };
}

/** Picks the rocket target (turrets and walls first) and the nearest soldier he can see. */
function scan(u, api) {
  const d = u.data, now = api.now;
  if (now < (d.scanAt ?? 0) && (!d.tgt || present(d.tgt)) && (!d.threat || present(d.threat))) {
    for (const t of [d.tgt, d.threat]) if (t && t.kind !== 'structure') { t.x = t.ref.x; t.y = t.ref.y; t.z = t.ref.z; }
    return;
  }
  d.scanAt = now + C.retargetMs + (u.n % 8) * 25;
  const found = [], last = d.tgt?.id;
  const add = t => {
    const kind = t.kind === 'structure' ? t.ref.kind : t.kind, dist = flat(u, t);
    let score = dist * C.weight[kind];
    if (t.id === last) score *= 0.8;
    if (dist < C.minRange[t.kind]) score += 200;
    found.push({ t, dist, score });
  };
  // Aircraft in the air are not for the salvo: they get seekers, or nothing until it is his turn.
  for (const t of api.enemiesNear(u.x, u.y, u.z, C.sight)) if (!airborne(t)) add(t);
  const soldiers = found.filter(c => c.t.kind === 'soldier').sort((a, b) => a.dist - b.dist);
  const goal = api.objective(), activeZone = (goal.radius ?? 12) + 85;
  for (const s of api.structuresNear(u.x, u.z, C.sight)) {
    if (s.stage >= 3 || !C.weight[s.kind] || !s.cells?.length) continue;
    const gun = !!(s.data?.turret || s.data?.gun);
    // Don't stall far behind the active front shelling abandoned barriers from fallen sectors;
    // live turrets stay valid targets and anything physically blocking the route is handled by advance().
    if (!gun && s.standard && s.line && s.line < goal.line) continue;
    const t = structureTarget(s);
    if (!gun && flat(t, goal) > activeZone) continue;
    if (flat(u, t) <= C.sight) add(t);
  }
  found.sort((a, b) => a.score - b.score);
  d.tgt = null;
  for (let i = 0; i < found.length && i < 5; i++) {
    const t = found[i].t;
    if (api.canSee(u, t.x, sightY(t), t.z)) { d.tgt = t; break; }
  }
  d.threat = null;
  for (let i = 0; i < soldiers.length && i < 3; i++) {
    const t = soldiers[i].t;
    if (t === d.tgt || api.canSee(u, t.x, sightY(t), t.z)) { d.threat = t; break; }
  }
  // Five better-scored targets behind cover must not leave him idle in front of a soldier he can see.
  d.tgt ??= d.threat;
}

function stand(u, api, dt) {
  api.moveToward(u, dt, u.x, u.z);
  if (u.state !== IDLE) api.setState(u, IDLE);
}

/** Walk away from (x, z) while facing it. False when there is nowhere to go. */
function backOff(u, api, dt, x, z) {
  const d = Math.hypot(u.x - x, u.z - z) || 1;
  const moved = api.moveToward(u, dt, u.x + (u.x - x) / d * 4, u.z + (u.z - z) / d * 4, { speed: C.backSpeed });
  api.face(u, x, z, 18, dt);
  if (u.state !== MOVE) api.setState(u, MOVE);
  return moved;
}

function aimPoint(t) {
  if (t.kind === 'structure') return [t.x, t.y + Math.min(1.6, (t.top - t.y) * 0.6), t.z];
  return [t.x, t.y + (t.kind === 'vehicle' ? 1.2 : 0.7), t.z];
}

function batteryBusy(u, api) {
  let firing = 0;
  for (const o of api.unitsNear(u.x, u.z, C.batteryRange)) {
    if (o !== u && o.alive && o.type === 'cantor' && o.data.salvo) firing++;
  }
  return firing >= C.battery;
}

function startSalvo(u, api, t) {
  u.data.salvo = { target: t, aim: aimPoint(t), fireAt: api.now + C.windupMs, locked: false, fired: 0, points: null };
  u.data.side = null;
  api.setState(u, WINDUP, C.windupMs);
}

/** Freeze the aim point, roll the five impact points and show the player where they will land. */
function lockSalvo(u, api, s) {
  s.locked = true;
  const [x, y, z] = s.aim, kind = s.target.kind, r = C.scatter[kind], turn = api.rand() * Math.PI * 2;
  // Walls get a row of hits along their face, everything else a loose ring around the first rocket.
  const dist = Math.hypot(x - u.x, z - u.z) || 1, ax = -(z - u.z) / dist, az = (x - u.x) / dist;
  s.points = C.pipes.map((_, i) => {
    if (kind === 'structure') { const k = (i - 2) / 2 * r; return [x + ax * k, y, z + az * k]; }
    if (i === 0) return [x, y, z];
    const a = turn + i * Math.PI / 2, k = r * (0.55 + 0.45 * api.rand());
    return [x + Math.cos(a) * k, y, z + Math.sin(a) * k];
  });
  const flightMs = dist / C.rocket.speed * 1000;
  api.telegraph(x, kind === 'structure' ? s.target.y : y - (kind === 'vehicle' ? 1.2 : 0.7), z,
    r + C.rocket.radius * 0.6, Math.max(0, s.fireAt - api.now) + C.fireAtMs[2] + flightMs, 'rocket');
}

function runSalvo(u, api, dt) {
  const d = u.data, s = d.salvo, now = api.now;
  if (u.state !== WINDUP && u.state !== ATTACK) { d.salvo = null; return; }
  api.moveToward(u, dt, u.x, u.z);
  if (!s.locked) {
    const t = s.target;
    if (present(t) && t.kind !== 'structure') { t.x = t.ref.x; t.y = t.ref.y; t.z = t.ref.z; }
    // He follows what he can still see; a target that ducks away is shelled where it was last seen.
    if (present(t) && now >= (s.seeAt ?? 0)) {
      s.seeAt = now + 150;
      s.seen = t.kind === 'structure' || api.canSee(u, t.x, sightY(t), t.z);
    }
    if (present(t) && s.seen) s.aim = aimPoint(t);
    if (now >= s.fireAt - C.lockMs) lockSalvo(u, api, s);
  }
  api.face(u, s.aim[0], s.aim[2], s.locked ? 8 : 4.5, dt);
  api.aim(u, s.aim[0], s.aim[1], s.aim[2]);
  if (now < s.fireAt) return;
  if (u.state === WINDUP) api.setState(u, ATTACK, C.attackMs);
  const t = now - u.stateSince;
  while (s.fired < C.fireAtMs.length && t >= C.fireAtMs[s.fired]) {
    const i = s.fired++, tracked = s.target.kind === 'vehicle' && present(s.target) && !airborne(s.target);
    api.missile(u, { from: api.localToWorld(u, C.pipes[i]), target: tracked ? s.target : s.points[i],
      speed: C.rocket.speed, damage: C.rocket.damage, radius: C.rocket.radius, structureDamage: C.rocket.structureDamage,
      homing: tracked ? C.vehicleHoming : 0, style: 'rocket' });
  }
  if (s.fired >= C.fireAtMs.length && t >= C.attackMs) {
    d.salvo = null;
    d.salvoAt = now + C.reloadMs + C.pauseMs[0] + api.rand() * (C.pauseMs[1] - C.pauseMs[0]);
    api.setState(u, SPECIAL2, C.reloadMs);
  }
}

/** Starts a lock on an aircraft he can see, if the Choir has seekers to spare for it. */
function startAntiAir(u, api) {
  const d = u.data, now = api.now, o = C.air;
  if (now < (d.salvoAt ?? 0) || now < (d.airScanAt ?? 0)) return false;
  d.airScanAt = now + ANTI_AIR.scanMs + (u.n % 8) * 30;
  const hull = findAircraft(u, api, o.range);
  if (!hull) return false;
  const count = claim(api, u, hull, o.seekers, o.lockMs + o.seekers * o.gapMs + 800);
  if (!count) return false;
  d.air = { hull, count, fired: 0, fireAt: now + o.lockMs };
  d.side = null;
  u.target = hull.id;
  warn(hull, 1);
  api.setState(u, WINDUP, o.lockMs);
  return true;
}

function dropAntiAir(u, api) {
  if (!u.data.air) return;
  release(api, u, u.data.air.hull);
  u.data.air = null;
}

function runAntiAir(u, api, dt) {
  const d = u.data, a = d.air, v = a.hull, now = api.now, o = C.air;
  api.moveToward(u, dt, u.x, u.z);
  // Once the first seeker is away he finishes the pair unless the aircraft is gone.
  const held = holdLock(u, api, dt, a, o.range, a.fireAt - now < o.lockMs / 2 ? 2 : 1);
  if ((u.state !== WINDUP && u.state !== ATTACK) || !held) {
    dropAntiAir(u, api);
    d.salvoAt = now + 1500;
    if (u.state === WINDUP || u.state === ATTACK) api.setState(u, IDLE);
    return;
  }
  api.face(u, v.x, v.z, 6, dt);
  api.aim(u, v.x, v.y + 1.4, v.z);
  if (now < a.fireAt) return;
  if (u.state === WINDUP) api.setState(u, ATTACK, a.count * o.gapMs);
  if (a.fired < a.count) {
    launch(u, api, v, { from: api.localToWorld(u, C.pipes[o.pipes[a.fired % o.pipes.length]]),
      speed: o.speed, damage: o.damage, radius: o.radius });
    a.fired++;
    a.fireAt = now + o.gapMs;
    return;
  }
  dropAntiAir(u, api);
  d.salvoAt = now + o.reloadMs + o.pauseMs[0] + api.rand() * (o.pauseMs[1] - o.pauseMs[0]);
  api.setState(u, SPECIAL2, o.reloadMs);
}

/**
 * The sidearm, at a visible soldier, with or without the rack: SPECIAL from the moment he swings the carbine
 * up (windupMs before the first bolt) to the end of the burst. Returns true while a burst runs.
 */
function sidearm(u, api, dt, t) {
  const d = u.data, o = C.sidearm, now = api.now;
  if (d.side) {
    const b = d.side, e = b.target;
    if (!present(e)) { d.side = null; api.setState(u, IDLE); return false; }
    api.moveToward(u, dt, u.x, u.z);
    api.face(u, e.ref.x, e.ref.z, 9, dt);
    api.aim(u, e.ref.x, e.ref.y + 1.1, e.ref.z);
    if (now < b.shotAt) return true;
    if (b.left <= 0) { d.side = null; api.setState(u, IDLE); return false; }
    b.left--;
    b.shotAt = now + (b.left ? o.gapMs : 250);
    api.hitscan(u, { from: api.localToWorld(u, o.muzzle), to: [e.ref.x, e.ref.y + 1.1, e.ref.z],
      damage: o.damage, spread: o.spread, style: 'bolt', range: o.range + 15 });
    return true;
  }
  if (!t || now < (d.sideAt ?? 0) || flat(u, t) > o.range) return false;
  d.sideAt = now + o.everyMs;
  d.side = { target: t, left: o.burst, shotAt: now + o.windupMs };
  api.setState(u, SPECIAL, o.windupMs + o.burst * o.gapMs + 250);
  api.face(u, t.x, t.z, 9, dt);
  return true;
}

function hitWall(u, api, structure) {
  const d = u.data, now = api.now;
  if (now < (d.wallAt ?? 0)) return;
  d.wallAt = now + C.wallSwingMs;
  api.damageStructure(structure, u.def.wallDps * C.wallSwingMs / 1000, u);
  // Point blank with the carbine: the bolt is for show, the damage is above.
  const r = v => Math.round(v * 100) / 100;
  api.fx('shot', u.n, ...api.localToWorld(u, C.sidearm.muzzle).map(r),
    ...api.localToWorld(u, [(api.rand() - 0.5) * 0.7, 1 + api.rand() * 0.6, -(u.def.radius + 1)]).map(r), 'bolt');
  if (u.state !== SPECIAL) api.setState(u, SPECIAL, C.wallSwingMs);
  else u.stateUntil = now + C.wallSwingMs;
}

/** Without the rack: close to pistol range, otherwise walk for the post like any trooper. */
function disarmedUpdate(u, api, dt) {
  const d = u.data, t = d.threat;
  if (t && flat(u, t) <= C.sidearm.hold) {
    stand(u, api, dt);
    api.face(u, t.x, t.z, 8, dt);
    return;
  }
  if (t && flat(u, t) <= C.sidearm.range + 8 && Math.abs(t.y - u.y) < 4 && api.moveToward(u, dt, t.x, t.z)) {
    if (u.state !== MOVE) api.setState(u, MOVE);
    return;
  }
  const move = api.advance(u, dt);
  if (move.status === 'blocked' && move.structure) return hitWall(u, api, move.structure);
  if (d.wallAt > api.now) return;
  const want = move.status === 'arrived' ? IDLE : MOVE;
  if (u.state !== want) api.setState(u, want);
}

const loaded = u => (!!u.data.salvo && u.data.salvo.fired < C.fireAtMs.length) || (!!u.data.air && u.data.air.fired < u.data.air.count);

function cookOff(u, api) {
  const [x, y, z] = api.localToWorld(u, [0, 2.1, 0.3]);
  api.explode(x, y, z, { radius: C.cookoff.radius, damage: C.cookoff.damage, units: C.cookoff.units,
    credit: u.data._credit?.attacker ?? null, delayMs: C.cookoff.delayMs, style: 'shell', owner: u });
}

export default {
  spawn(u, api) {
    u.data.salvoAt = api.now + 1500 + api.rand() * 2500;
  },

  update(u, api, dt) {
    const d = u.data, now = api.now;
    if (api.staggered(u, dt)) {
      // An interrupted salvo is lost; he has to brace again.
      if (d.salvo || d.air) d.salvoAt = now + 2500;
      dropAntiAir(u, api);
      d.salvo = null; d.side = null;
      return;
    }
    if (d.salvo) {
      return runSalvo(u, api, dt);
    }
    if (d.air) return runAntiAir(u, api, dt);
    if (u.state === SPECIAL2 && now < u.stateUntil) { api.moveToward(u, dt, u.x, u.z); return; }
    if (!api.partLost(u, 'rack') && startAntiAir(u, api)) return;

    scan(u, api);
    const disarmed = api.partLost(u, 'rack');
    const t = d.tgt, threat = d.threat;
    u.target = (disarmed ? threat : t ?? threat)?.id ?? null;
    if (throwVeil(u, api, threat ?? t)) return stand(u, api, dt);
    if (d.side && sidearm(u, api, dt, null)) return;
    if (disarmed) {
      if (!sidearm(u, api, dt, threat)) disarmedUpdate(u, api, dt);
      return;
    }

    if (threat) {
      const near = flat(u, threat);
      if (near < C.flee && now >= (d.fleeReadyAt ?? 0)) {
        d.fleeUntil = now + C.fleeMs;
        d.fleeReadyAt = now + C.fleeMs + C.standMs;
      }
      if (now < (d.fleeUntil ?? 0) && near < C.flee + 8) {
        if (!backOff(u, api, dt, threat.x, threat.z)) d.fleeUntil = 0;
        api.aim(u, threat.x, threat.y + 1.1, threat.z);
        return;
      }
    }
    if (t) {
      const dist = flat(u, t);
      api.aim(u, t.x, sightY(t), t.z);
      if (dist >= C.minRange[t.kind] && dist <= C.far) {
        if (now >= (d.salvoAt ?? 0)) {
          if (!batteryBusy(u, api)) return startSalvo(u, api, t);
          d.salvoAt = now + 500 + api.rand() * 600;
        }
        stand(u, api, dt);
        api.face(u, t.x, t.z, 6, dt);
        return;
      }
      if (dist < C.minRange[t.kind]) {
        // Too close for rockets: a wall is backed away from, a soldier gets the pistol.
        if (t.kind === 'structure') {
          if (now >= (d.corneredUntil ?? 0)) {
            if (backOff(u, api, dt, t.x, t.z)) return;
            d.corneredUntil = now + 2500;
          }
          // Nowhere to back off to and nobody to shoot: he breaks it, or he would stand here forever.
          if (!threat) {
            api.moveToward(u, dt, u.x, u.z);
            api.face(u, t.x, t.z, 8, dt);
            return hitWall(u, api, t.ref);
          }
        }
        if (threat && sidearm(u, api, dt, threat)) return;
        stand(u, api, dt);
        if (threat) api.face(u, threat.x, threat.z, 8, dt);
        return;
      }
    }
    if (threat && flat(u, threat) < C.minRange.soldier && sidearm(u, api, dt, threat)) return;
    if (now < (d.backUntil ?? 0)) {
      if (backOff(u, api, dt, d.backX, d.backZ)) return;
      d.backUntil = 0;
    }
    const move = api.advance(u, dt);
    if (move.status === 'blocked' && move.structure) {
      // He does not punch walls while he has rockets: step back far enough to shell it.
      d.backX = move.structure.x + 0.5; d.backZ = move.structure.z + 0.5;
      if (now < (d.backRetryAt ?? 0)) return hitWall(u, api, move.structure);
      d.backUntil = now + 4500;
      d.backRetryAt = now + 12000;
      d.scanAt = 0;
      return;
    }
    if (move.status === 'arrived' && t && flat(u, t) > C.far) api.moveToward(u, dt, t.x, t.z);
    if (u.stateUntil > now && u.state === SPECIAL) return;
    const want = move.status === 'arrived' && !(t && flat(u, t) > C.far) ? IDLE : MOVE;
    if (u.state !== want) api.setState(u, want);
  },

  onDamage(_u, hit) { return hit.amount; },

  onPartDestroyed(u, zoneId, api) {
    api.custom(u, 'part', zoneId);
    if (zoneId !== 'rack') return;
    if (loaded(u)) cookOff(u, api);
    dropAntiAir(u, api);
    u.data.salvo = null;
    u.data.side = null;
    api.speedMul(u, 'disarmed', C.disarmedSpeed);
  },

  onDeath(u, api) {
    // Killed with lit pipes: the rockets go off where he falls.
    if (loaded(u) && !api.partLost(u, 'rack')) cookOff(u, api);
    dropAntiAir(u, api);
  },
};
