// BELLRINGER, the wall breaker (docs/pve-invasion.md). It runs for the nearest wall between it and the
// command post (or the post itself), plants, tolls faster and faster for `fuseMs` (WINDUP) and detonates
// (ATTACK). Two answers: shoot it dead through the body and the charge is a dud, or break the bell (or kill
// it with explosives) and it goes off at once, on the Choir units around it. Later in the toll that costs
// the wall more.
import { UNIT_STATE } from '../../../../../../shared/invasion/wire.js';
import def from '../../../../../../shared/invasion/units/bellringer.js';
import { nearestCell } from './_common.js';

export const BELLRINGER = Object.freeze({
  fuseMs: def.fuse.ms,
  /** The last stretch of the fuse gets a second, hot ring. */
  finalMs: def.fuse.finalMs,
  /** The burst animation plays this long before the body is removed. */
  burstMs: 650,
  seek: 26,
  sprintRange: 12,
  sprint: 1.3,
  /** It plants with this much room between its hull and the wall. */
  reach: 1.2,
  /** Less than `moved` metres in `checkMs`: it climbs out, or runs a detour of `detourMs` (longer each time). */
  stuck: Object.freeze({ checkMs: 1200, moved: 0.9, detourMs: 1100 }),
  toll: def.fuse.toll,
  /** Where the bell hangs, unit space: both blasts burst from it. */
  bell: Object.freeze([0, 1.75, 0.3]),
  /** Planted charge: `wall` on the segment it was set against, `splash` on the ones next to it. */
  charge: Object.freeze({ radius: 6.5, damage: 150, wall: 2900, splash: 1000, splashRange: 5 }),
  /** Bell broken: structure damage grows by `primed` over the length of the toll. */
  cookoff: Object.freeze({ radius: 6, damage: 90, units: 420, structure: 600, primed: 1200, delayMs: 140 }),
});

const B = BELLRINGER;
/** Weapon key of both blasts: classed as explosive by units/body.js. */
const KEY = 'choir_shell';

const standing = (api, s) => s.stage < 3 && api.structuresNear(s.x + 0.5, s.z + 0.5, 1).includes(s);

/** Enough charges are already tolling against this structure to bring it down. */
function spokenFor(u, api, s) {
  let charge = 0;
  for (const o of api.unitsNear(s.x, s.z, 10)) {
    if (o !== u && o.type === u.type && o.data.fuseAt && o.data.wall === s) charge += B.charge.wall;
  }
  return charge >= s.hp;
}

function pickWall(u, api) {
  const d = u.data, goal = api.objective(), post = Math.hypot(goal.x - u.x, goal.z - u.z);
  const activeZone = (goal.radius ?? 12) + 85;
  let best = null, bestScore = Infinity;
  for (const s of api.structuresNear(u.x, u.z, B.seek)) {
    if (s.stage >= 3 || !s.def.blocksNav || Math.abs(s.y - u.y) > 4 || d.skip?.get(s.id) > api.now) continue;
    // Skip fallen-line standard fieldworks and non-blocking abandoned barriers far behind the active front;
    // anything physically blocking the route is still detonated on via advance().
    if (s.standard && s.line && s.line < goal.line) continue;
    const c = nearestCell(s, u.x, u.z);
    const distGoal = Math.hypot(goal.x - c.x, goal.z - c.z);
    // Not the ones behind it, and not non-blocking passive barriers far outside the active front zone; walls and gates before sandbags and turrets.
    if (distGoal > post + 2 || distGoal > activeZone || spokenFor(u, api, s)) continue;
    const score = c.dist * (s.def.breach ? 1 : 1.6);
    if (score < bestScore) { bestScore = score; best = s; }
  }
  return best;
}

function plant(u, api, wall) {
  const d = u.data;
  d.wall = wall;
  d.fuseAt = api.now + B.fuseMs;
  d.tollAt = api.now;
  d.tollGap = B.toll.firstMs;
  d.tolls = 0;
  d.final = false;
  if (wall) {
    const c = nearestCell(wall, u.x, u.z);
    u.yaw = Math.atan2(u.x - c.x, u.z - c.z);
  }
  u.vx = u.vz = 0;
  api.speedMul(u, 'sprint', 1);
  api.setState(u, UNIT_STATE.WINDUP, B.fuseMs);
  api.telegraph(u.x, u.y, u.z, B.charge.radius, B.fuseMs, 'bell');
}

function detonate(u, api) {
  const d = u.data, c = B.charge, x = u.x, z = u.z;
  d.fuseAt = 0;
  d.blown = true;
  d.goneAt = api.now + B.burstMs;
  api.setState(u, UNIT_STATE.ATTACK, B.burstMs);
  const [bx, by, bz] = api.localToWorld(u, B.bell);
  api.explode(bx, by, bz, { radius: c.radius, damage: c.damage, style: 'shell', weapon: KEY, owner: u });
  const near = api.structuresNear(x, z, c.splashRange)
    .map(s => [s, Math.max(0, nearestCell(s, x, z).dist - 0.5)])
    .sort((a, b) => a[1] - b[1]);
  let primary = near.length && near[0][1] <= u.def.radius + B.reach + 0.5 ? near[0][0] : null;
  if (d.wall && near.some(([s]) => s === d.wall)) primary = d.wall;
  for (const [s, dist] of near) {
    const amount = s === primary ? c.wall : c.splash * (1 - dist / c.splashRange);
    if (amount > 0) api.damageStructure(s, amount, u);
  }
}

function toll(u, api, dt) {
  const d = u.data, now = api.now, left = d.fuseAt - now;
  if (left <= 0) return detonate(u, api);
  if (u.state !== UNIT_STATE.WINDUP) api.setState(u, UNIT_STATE.WINDUP, left);
  api.moveToward(u, dt, u.x, u.z);
  if (now >= d.tollAt) {
    api.custom(u, 'toll', d.tolls++);
    d.tollAt = now + d.tollGap;
    d.tollGap = Math.max(B.toll.minMs, d.tollGap * B.toll.shrink);
  }
  if (!d.final && left <= B.finalMs) {
    d.final = true;
    api.telegraph(u.x, u.y, u.z, B.charge.radius, left, 'core');
  }
}

/** Terrain pockets the flow field cannot walk it out of. True while the unit is busy freeing itself. */
function unstick(u, api, dt) {
  const d = u.data, now = api.now, k = B.stuck;
  if (now >= (d.checkAt ?? 0)) {
    const post = api.objective(), away = Math.hypot(u.x - post.x, u.z - post.z);
    if (away < (d.closest ?? Infinity) - 3) { d.closest = away; d.stuck = 0; }
    if (d.checkAt && !d.detour && Math.hypot(u.x - d.px, u.z - d.pz) < k.moved) {
      const goal = d.wall ? nearestCell(d.wall, u.x, u.z) : post;
      const n = d.stuck = (d.stuck ?? 0) + 1;
      // Never over a wall: that is what the charge is for.
      if (!api.structureAhead(u, 4) && api.tryClimb(u, { maxHeight: 3.3, speed: 2.5, toward: goal })) return true;
      const turn = [1.3, -1.3, 2.2, -2.2][(n - 1) % 4] * (u.n & 1 ? 1 : -1);
      const a = Math.atan2(goal.z - u.z, goal.x - u.x) + turn, reach = 6 + n;
      d.detour = { x: u.x + Math.cos(a) * reach, z: u.z + Math.sin(a) * reach, until: now + k.detourMs + Math.min(n, 6) * 400 };
    }
    d.px = u.x; d.pz = u.z; d.checkAt = now + k.checkMs;
  }
  if (!d.detour) return false;
  if (now >= d.detour.until) {
    d.detour = null;
    d.checkAt = 0;
    d.directAt = now + 5000;
    return false;
  }
  api.moveToward(u, dt, d.detour.x, d.detour.z);
  if (u.state !== UNIT_STATE.MOVE) api.setState(u, UNIT_STATE.MOVE);
  return true;
}

function run(u, api, dt) {
  const d = u.data, now = api.now;
  if (now >= (d.seekAt ?? 0) || (d.wall && !standing(api, d.wall))) {
    d.seekAt = now + 450 + (u.n % 6) * 40;
    const wall = pickWall(u, api);
    if (wall !== d.wall) { d.wall = wall; d.best = Infinity; d.bestAt = now; }
  }
  const wall = d.wall;
  if (wall) {
    const c = nearestCell(wall, u.x, u.z);
    if (c.dist <= u.def.radius + 0.5 + B.reach && Math.abs(wall.y - u.y) < 3.5) return plant(u, api, wall);
    if (unstick(u, api, dt)) return;
    api.speedMul(u, 'sprint', c.dist <= B.sprintRange ? B.sprint : 1);
    if (c.dist < d.best - 0.4) { d.best = c.dist; d.bestAt = now; }
    else if (now - d.bestAt > 3000) {
      // Cannot be walked to: leave it to the flow field for a while.
      (d.skip ??= new Map()).set(wall.id, now + 8000);
      d.wall = null;
      d.seekAt = 0;
    }
    const k = Math.max(0, c.dist - 0.9) / c.dist;
    if (d.wall && c.dist < 16 && now >= (d.directAt ?? 0) && api.canSee(u, u.x + (c.x - u.x) * k, u.y + 1.2, u.z + (c.z - u.z) * k)
        && api.moveToward(u, dt, c.x, c.z)) {
      if (u.state !== UNIT_STATE.MOVE) api.setState(u, UNIT_STATE.MOVE);
      return;
    }
  } else {
    api.speedMul(u, 'sprint', 1);
    if (unstick(u, api, dt)) return;
  }
  const move = api.advance(u, dt);
  if (move.status === 'blocked' && move.structure) {
    if (!move.structure.def.breach && api.tryClimb(u, { maxHeight: 1.6 })) return;
    return plant(u, api, move.structure);
  }
  if (move.status === 'arrived') return plant(u, api, null);
  if (u.state !== UNIT_STATE.MOVE) api.setState(u, UNIT_STATE.MOVE);
}

export default {
  update(u, api, dt) {
    const d = u.data;
    if (d.blown) {
      if (api.now >= d.goneAt) api.kill(u, { silent: true });
      return;
    }
    if (api.staggered(u, dt)) {
      if (d.fuseAt) d.fuseAt += dt * 1000;
      return;
    }
    if (d.fuseAt) toll(u, api, dt);
    else run(u, api, dt);
  },

  onDamage(u, hit) {
    const d = u.data;
    // The charge has gone off; what is left is the fireball.
    if (d.blown) return 0;
    // A hit that breaks the bell or kills through it, and any explosive kill (so bells chain), sets the charge off.
    // It is made lethal: the attacker gets the kill and onDeath the blast.
    const kills = hit.amount >= u.hp;
    if (hit.amount > 0 && (hit.zone === 'bell' ? kills || hit.amount >= u.partHp.bell : kills && hit.explosive)) {
      d.cooked = true;
      return Math.max(hit.amount, u.hp, u.partHp.bell);
    }
    return hit.amount;
  },

  onPartDestroyed(u, zoneId, api) {
    api.custom(u, 'part', zoneId);
  },

  onDeath(u, api, hit) {
    const d = u.data;
    if (d.blown || !d.cooked) return;
    d.blown = true;
    const c = B.cookoff;
    const primed = d.fuseAt ? Math.min(1, Math.max(0, 1 - (d.fuseAt - api.now) / B.fuseMs)) : 0;
    const [x, y, z] = api.localToWorld(u, B.bell);
    // Delayed by a beat, so bells caught in the blast go off one after the other.
    api.explode(x, y, z, { radius: c.radius, damage: c.damage, structureDamage: c.structure + c.primed * primed,
      units: c.units, credit: hit?.attacker ?? null, delayMs: c.delayMs, style: 'shell', weapon: KEY, owner: u });
  },
};
