// ARK. Dropship: it comes in high over the walls, sinks onto a drop point behind the
// defences, lets a squad fall out of its belly one robot at a time and climbs away.
//
//   approach  MOVE     cruise altitude, straight for the drop point
//   windup    WINDUP   descends; a ring on the ground marks where the squad will land
//   unload    SPECIAL  hangs still and side-on with the bay open, chin gun covering
//   exit      MOVE     pulls out the way it came and leaves the map
//
// The answer to it: shoot the furnace engines. One gone and it staggers, flies and unloads
// slower; both gone (or the hull) and it crashes onto a marked spot, on its own squad if
// that is what lies below. Whatever is still in the bay never arrives.
import { UNIT_STATE } from '../../../../../../shared/invasion/wire.js';

export const ARK = Object.freeze({
  squad: Object.freeze(['scythe', 'acolyte', 'acolyte', 'scythe', 'acolyte', 'acolyte', 'scythe', 'acolyte']),
  dropAltitude: 9,
  limpAltitude: 7,
  windupMs: 2200,
  windupRange: 16,
  ring: 6,
  doorMs: 900,
  dropEveryMs: 480,
  limpEveryMs: 850,
  fallMs: 1000,
  lingerMs: 700,
  /** A bay that cannot empty (unit caps) gives up after this. */
  unloadMaxMs: 15000,
  approachMaxMs: 40000,
  exitRange: 130,
  exitMaxMs: 25000,
  /** `pivot`, `muzzle` and the arc are those of the model's gun part. */
  gun: Object.freeze({ range: 48, damage: 7, burst: 5, gapMs: 130, everyMs: 2600, firstMs: 1500, chargeMs: 450, spread: 0.05,
    pivot: Object.freeze([0, 1.25, -3.92]), muzzle: Object.freeze([0, 1.14, -5.3]), yawMax: 1.7, pitchMin: -1.25, pitchMax: 0.25 }),
  crash: Object.freeze({ damage: 120, radius: 7.5, structureDamage: 900, units: 450 }),
  /** The fuel cooking off a moment after the impact. */
  cookOff: Object.freeze({ damage: 35, radius: 5, structureDamage: 300, units: 120, delayMs: 550 }),
});

const ENGINES = ['engineL', 'engineR'];
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
// Candidate drop points around the post, east is +x: west of it and on its flanks.
const OFFSETS = [[-18, 0], [-14, -13], [-14, 13], [-24, -8], [-24, 8], [-5, -19], [-5, 19], [-9, 0], [6, -15], [6, 15]];

function setPhase(u, api, phase) {
  u.data.phase = phase;
  u.data.phaseAt = api.now;
}

function keep(u, api, state) {
  if (u.state !== state) api.setState(u, state);
}

/** A landing zone behind the defences: open ground near the post, sheltered by walls, away from soldiers. */
export function pickDrop(u, api) {
  const goal = api.objective();
  const others = api.unitsNear(goal.x, goal.z, 60).filter(o => o !== u && o.type === 'ark' && o.data.drop);
  let best = null, bestScore = -Infinity;
  for (const [dx, dz] of OFFSETS) {
    const x = goal.x + dx + (api.rand() * 4 - 2), z = goal.z + dz + (api.rand() * 4 - 2);
    const y = api.groundY(x, z);
    if (y <= 0 || Math.abs(y - goal.y) > 6 || api.structuresNear(x, z, 3).length) continue;
    let score = api.rand() * 6 - 7 * api.enemiesNear(x, y, z, 12).length;
    if (api.structuresNear(x + 22, z, 20).some(s => s.stage < 3 && s.bounds.x0 > x)) score += 5;
    if (others.some(o => Math.hypot(o.data.drop.x - x, o.data.drop.z - z) < 14)) score -= 12;
    if (score > bestScore) { bestScore = score; best = { x, y, z }; }
  }
  return best ?? { x: goal.x, y: api.groundY(goal.x, goal.z), z: goal.z };
}

const altitudeOf = (u, api) => (api.partsLost(u, ENGINES) ? ARK.limpAltitude : ARK.dropAltitude);

/** The next robot out of the bay, falling to its own spot around the drop point. */
function release(u, api) {
  const d = u.data, k = d.dropped;
  const [x, y, z] = api.localToWorld(u, [k & 1 ? 0.75 : -0.75, 0.6, -1.1 + (k % 4) * 0.8]);
  const child = api.spawn(d.cargo[0], x, y, z, { yaw: u.yaw });
  if (!child) return false;
  d.cargo.shift();
  d.dropped = k + 1;
  const a = k * 2.39996, r = 2.2 + (k % 3) * 1.3;
  const tx = d.drop.x + Math.cos(a) * r, tz = d.drop.z + Math.sin(a) * r;
  if (!api.leap(child, [tx, api.groundY(tx, tz), tz], { maxHeight: 2, durationMs: ARK.fallMs })) child.y = api.groundY(x, z);
  api.custom(u, 'drop', child.type);
  return true;
}

/** Where the chin gun's muzzle is drawn: the model turns it about its pivot by the unit's aim. */
export function gunMuzzle(u, api) {
  const { pivot: p, muzzle: m, yawMax, pitchMin, pitchMax } = ARK.gun;
  const yaw = clamp(wrap(u.aimYaw - u.yaw), -yawMax, yawMax), pitch = clamp(u.aimPitch, pitchMin, pitchMax);
  const dx = m[0] - p[0], dy = m[1] - p[1], dz = m[2] - p[2];
  const y = dy * Math.cos(pitch) - dz * Math.sin(pitch), z = dy * Math.sin(pitch) + dz * Math.cos(pitch);
  return api.localToWorld(u, [p[0] + dx * Math.cos(yaw) + z * Math.sin(yaw), p[1] + y, p[2] - dx * Math.sin(yaw) + z * Math.cos(yaw)]);
}

/** Turn side-on to `enemy` (one furnace faces it, the nose far enough round for the chin gun) and give covering fire. */
function cover(u, api, dt, enemy) {
  const d = u.data, now = api.now, g = ARK.gun;
  d.fireAt ??= now + g.firstMs;
  if (!enemy) { d.burst = 0; d.charged = false; return; }
  const dx = enemy.x - u.x, dz = enemy.z - u.z, dist = Math.hypot(dx, dz);
  const bearing = Math.atan2(-dx, -dz), want = bearing - (wrap(bearing - u.yaw) >= 0 ? 1 : -1);
  api.face(u, u.x - Math.sin(want), u.z - Math.cos(want), 1.8, dt);
  const [px, py, pz] = api.localToWorld(u, g.pivot);
  const ax = enemy.x - px, az = enemy.z - pz;
  u.aimYaw = Math.atan2(-ax, -az);
  u.aimPitch = Math.atan2(enemy.y + 1.1 - py, Math.hypot(ax, az));
  // Only what the drawn gun can point at: not behind the shoulders, not straight under the hull.
  if (dist > g.range || Math.abs(wrap(u.aimYaw - u.yaw)) > g.yawMax || u.aimPitch < g.pitchMin || u.aimPitch > g.pitchMax + 0.1) {
    d.burst = 0;
    d.charged = false;
    return;
  }
  if (!(d.burst > 0) && now >= d.fireAt - g.chargeMs) {
    if (!d.charged) {
      // The barrels flare before every burst.
      d.charged = true;
      d.fireAt = Math.max(d.fireAt, now + g.chargeMs);
      api.custom(u, 'charge');
    } else if (now >= d.fireAt) {
      d.charged = false;
      d.burst = g.burst;
      d.fireAt = now + g.everyMs;
      d.shotAt = now;
    }
  }
  if (d.burst > 0 && now >= d.shotAt) {
    d.burst--;
    d.shotAt = now + g.gapMs;
    api.hitscan(u, { from: gunMuzzle(u, api), to: [enemy.x, enemy.y + 1.1, enemy.z],
      damage: g.damage, spread: g.spread, style: 'bolt', range: g.range + 20 });
  }
}

/** Start the crash and mark where it will come down. True once the ARK is going down. */
function goDown(u, api) {
  if (u.motion?.kind === 'crash') return true;
  if (!api.crash(u, { ...ARK.crash })) return false;
  u.data.crashing = true;
  const h = Math.max(1, u.y - api.groundY(u.x, u.z)), vy = Math.min(0, u.vy);
  const t = (vy + Math.sqrt(vy * vy + 32 * h)) / 16;
  const x = u.x + u.vx * 0.7 * t, z = u.z + u.vz * 0.7 * t;
  api.telegraph(x, api.groundY(x, z), z, ARK.crash.radius, t * 1000, 'crash');
  api.custom(u, 'crash');
  return true;
}

export default {
  spawn(u, api) {
    Object.assign(u.data, { phase: 'approach', phaseAt: api.now, cargo: [...ARK.squad], dropped: 0, drop: null, entry: { x: u.x, z: u.z } });
    api.setState(u, UNIT_STATE.MOVE);
  },

  update(u, api, dt) {
    if (api.staggered(u, dt)) return;
    const d = u.data, now = api.now;
    const goal = api.objective();
    if (!d.drop || (d.phase === 'approach' && d.line !== goal.line)) {
      d.drop = pickDrop(u, api);
      d.line = goal.line;
    }

    if (d.phase === 'approach') {
      keep(u, api, UNIT_STATE.MOVE);
      u.aimYaw = u.yaw;
      const left = api.hover(u, dt, { x: d.drop.x, z: d.drop.z });
      if (left > ARK.windupRange && now - d.phaseAt < ARK.approachMaxMs) return;
      setPhase(u, api, 'windup');
      d.windupUntil = now + ARK.windupMs;
      api.setState(u, UNIT_STATE.WINDUP, ARK.windupMs);
      api.telegraph(d.drop.x, d.drop.y, d.drop.z, ARK.ring, ARK.windupMs, 'drop');
      api.custom(u, 'warn');
      return;
    }

    if (d.phase === 'windup') {
      // A stagger interrupts the animation, not the plan.
      if (u.state !== UNIT_STATE.WINDUP) api.setState(u, UNIT_STATE.WINDUP, Math.max(300, d.windupUntil - now));
      const left = api.hover(u, dt, { x: d.drop.x, z: d.drop.z, altitude: altitudeOf(u, api), speed: u.def.speed * 0.7 });
      if (now < d.windupUntil || (left > 1.5 && now < d.windupUntil + 4000)) return;
      setPhase(u, api, 'unload');
      api.setState(u, UNIT_STATE.SPECIAL);
      d.dropAt = now + ARK.doorMs;
      return;
    }

    if (d.phase === 'unload') {
      if (u.state !== UNIT_STATE.SPECIAL) {
        api.setState(u, UNIT_STATE.SPECIAL);
        d.dropAt = Math.max(d.dropAt, now + ARK.doorMs * 0.6);
      }
      api.hover(u, dt, { x: d.drop.x, z: d.drop.z, altitude: altitudeOf(u, api), speed: u.def.speed * 0.5, face: false });
      const enemy = api.findEnemy(u, { range: 60, los: true });
      u.target = enemy?.id ?? null;
      cover(u, api, dt, enemy);
      const timedOut = now - d.phaseAt > ARK.unloadMaxMs;
      if (d.cargo.length && !timedOut) {
        if (now < d.dropAt) return;
        const gap = api.partsLost(u, ENGINES) ? ARK.limpEveryMs : ARK.dropEveryMs;
        d.dropAt = now + (release(u, api) ? gap : 1000);
        return;
      }
      if (!timedOut && now < d.dropAt + ARK.lingerMs) return;
      setPhase(u, api, 'exit');
      const far = Math.hypot(d.entry.x - u.x, d.entry.z - u.z) > 60;
      d.exit = far ? { ...d.entry } : { x: u.x + ARK.exitRange, z: u.z };
      u.target = null;
      api.setState(u, UNIT_STATE.MOVE);
      return;
    }

    keep(u, api, UNIT_STATE.MOVE);
    u.aimYaw = u.yaw;
    u.aimPitch = 0;
    const age = now - d.phaseAt;
    // Lift off almost straight up first (cliffs beside the drop point), then accelerate away.
    const pace = u.def.speed * Math.min(1, Math.max(0.15, (age - 1800) / 2200));
    const left = api.hover(u, dt, { x: d.exit.x, z: d.exit.z, altitude: u.def.flyHeight + 4, speed: pace });
    if (left < 4 || age > ARK.exitMaxMs) api.kill(u, { silent: true });
  },

  onDamage(_u, hit) { return hit.amount; },

  onPartDestroyed(u, zoneId, api) {
    api.custom(u, 'part', zoneId);
    if (api.partsLost(u, ENGINES) >= ENGINES.length) goDown(u, api);
  },

  onLethal(u, _hit, api) {
    return goDown(u, api);
  },

  onDeath(u, api, hit) {
    if (!u.data.crashing) return;
    api.explode(u.x, u.y + 1.5, u.z, { ...ARK.cookOff, style: 'shell', owner: u, credit: hit?.attacker ?? null });
  },
};
