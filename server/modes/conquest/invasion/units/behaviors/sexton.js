// SEXTON, the driller. It walks straight at the nearest wall between it and the command post instead of
// taking the gap, spins its drills up (WINDUP, ring on the wall) and bores through (ATTACK). Soldiers in
// front of it get a swat: WINDUP with a ring where it will land, then SPECIAL (right arm) or SPECIAL2
// (left), and the blow falls where it aimed when the windup began.
//
// The answers: step out of the ring, get behind it for the core (it stays on the wall for a moment before
// it whirls round), shoot an arm off (stagger, drilling halved) or jolt it with a heavy explosion.
import { UNIT_STATE as S } from '../../../../../../shared/invasion/wire.js';
import { hitShape } from '../../../../../../shared/invasion/units/sexton.js';

export const SEXTON = Object.freeze({
  sight: 36,
  chase: 12,
  /** rad/s it turns toward somebody outside its front arc. Slow on purpose: flanking works. */
  turnRate: 2.3,
  seek: Object.freeze({ range: 16, everyMs: 500, giveUpMs: 2500, pauseMs: 5000 }),
  drill: Object.freeze({
    reach: 1.6, spinUpMs: 900, resumeMs: 450, tickMs: 250,
    /** Share of def.wallDps with 0, 1 and 2 arms lost. */
    arms: Object.freeze([1, 0.5, 0.2]),
    /** A soldier standing at its back this long makes it leave the wall and turn. */
    backMs: 2400,
  }),
  swat: Object.freeze({
    /** hitMs is when the swinging arm crosses its front in the model's SPECIAL animation. */
    range: 2.6, windupMs: 750, hitMs: 540, durationMs: 1650, cooldownMs: 1900,
    damage: 60, vehicleDamage: 170, knockback: 13,
    /** Cosines: it starts a swat at targets within 100 degrees and hits within 80 of the locked aim. */
    startCos: -0.17, hitCos: 0.17,
    /** Without arms it can only shoulder people away. */
    armless: 0.4,
  }),
  jolt: Object.freeze({ amount: 140, ms: 700, cooldownMs: 6000 }),
});

const ARMS = ['armR', 'armL'];
const WALL_RUN = 'wall';
const yawToward = (dx, dz) => Math.atan2(-dx, -dz);
const round2 = n => Math.round(n * 100) / 100;

function nearestCell(s, x, z) {
  let best = null, bestSq = Infinity;
  for (const [cx, , cz] of s.cells) {
    const sq = (cx + 0.5 - x) ** 2 + (cz + 0.5 - z) ** 2;
    if (sq < bestSq) { bestSq = sq; best = { x: cx + 0.5, z: cz + 0.5 }; }
  }
  return best && { ...best, d: Math.sqrt(bestSq) };
}

const atHeight = (u, s) => Math.min(s.y, s.cells[0][1]) < u.y + u.def.height && s.y + 4 > u.y;
const standing = (u, api, s) => !!s && s.stage < 3 && api.structuresNear(u.x, u.z, 24).includes(s);
const facingCos = (u, t, yaw = u.yaw) => {
  const dx = t.x - u.x, dz = t.z - u.z, d = Math.hypot(dx, dz);
  return d < 1e-4 ? 1 : (-Math.sin(yaw) * dx - Math.cos(yaw) * dz) / d;
};

function enter(u, api, state) {
  if (u.state !== state) api.setState(u, state);
}
function hold(u, api, dt) {
  api.moveToward(u, dt, u.x, u.z);
}
/** Rays are tested against the boxes of the pose that is drawn, minus arms that have come off. */
function syncShape(u, api) {
  const shape = hitShape(u.state === S.ATTACK ? 'drill' : u.state === S.WINDUP ? 'windup' : 'rest', ARMS.filter(id => api.partLost(u, id)));
  if (u.body.unitDef === shape) return;
  u.body.unitDef = shape;
  for (const sample of u.body.hist) sample.unitDef = shape;
}
function reachOf(u, api) {
  return u.def.radius + SEXTON.swat.range * (api.partsLost(u, ARMS) >= 2 ? 0.6 : 1);
}

/** The nearest wall between the unit and the post, within seek range and roughly on the way. */
function findWall(u, api) {
  const goal = api.objective();
  const gx = goal.x - u.x, gz = goal.z - u.z, gd = Math.hypot(gx, gz) || 1;
  let best = null, bestD = Infinity;
  for (const s of api.structuresNear(u.x, u.z, SEXTON.seek.range)) {
    if (s.stage >= 3 || s.def?.run !== WALL_RUN || !atHeight(u, s)) continue;
    const c = nearestCell(s, u.x, u.z);
    if (!c || c.d >= bestD) continue;
    const along = ((c.x - u.x) * gx + (c.z - u.z) * gz) / gd, side = Math.abs((c.x - u.x) * gz - (c.z - u.z) * gx) / gd;
    if (along <= 0 || along > gd || side > along + 1.5) continue;
    best = s; bestD = c.d;
  }
  return best;
}

function startSwat(u, api, target) {
  const d = u.data, W = SEXTON.swat;
  const dx = target.x - u.x, dz = target.z - u.z;
  const lostR = api.partLost(u, 'armR'), lostL = api.partLost(u, 'armL');
  let right = dx * Math.cos(u.yaw) - dz * Math.sin(u.yaw) >= 0;
  if (right && lostR && !lostL) right = false;
  else if (!right && lostL && !lostR) right = true;
  d.act = 'swatWindup';
  d.aimYaw = yawToward(dx, dz);
  d.swatState = right ? S.SPECIAL : S.SPECIAL2;
  api.setState(u, S.WINDUP, W.windupMs);
  const reach = reachOf(u, api), at = reach * 0.55;
  d.ring = { x: u.x - Math.sin(d.aimYaw) * at, z: u.z - Math.cos(d.aimYaw) * at, r: reach * 0.7 };
  api.telegraph(d.ring.x, u.y + 0.05, d.ring.z, d.ring.r, W.windupMs + W.hitMs, 'stomp');
}

function landSwat(u, api) {
  const d = u.data, W = SEXTON.swat, reach = reachOf(u, api);
  const power = api.partsLost(u, ARMS) >= 2 ? W.armless : 1;
  for (const t of api.enemiesNear(u.x, u.y, u.z, reach + 3)) {
    const dist = Math.hypot(t.x - u.x, t.z - u.z);
    if (dist > reach + (t.kind === 'vehicle' ? 2 : 0.3) || Math.abs(t.y - u.y) > u.def.height) continue;
    if (dist > u.def.radius && facingCos(u, t, d.aimYaw) < W.hitCos) continue;
    // Outside the ring that was shown is safe.
    if (t.kind === 'soldier' && (Math.hypot(t.x - d.ring.x, t.z - d.ring.z) > d.ring.r + 0.3 || !api.canSee(u, t.x, t.y + 1.1, t.z))) continue;
    api.melee(u, t, { damage: (t.kind === 'vehicle' ? W.vehicleDamage : W.damage) * power, range: reach - u.def.radius + 0.6, knockback: W.knockback * power });
  }
}

/** A soldier or hull close enough to swat, in sight, or null. */
function closeEnemy(u, api) {
  const t = api.findEnemy(u, { range: SEXTON.sight, los: true });
  u.target = t?.id ?? null;
  if (t) api.aim(u, t.x, t.y + 1.1, t.z);
  else { u.aimYaw = u.yaw; u.aimPitch = 0; }
  if (!t || t.kind === 'structure') return { enemy: null, near: null, dist: Infinity, shooter: t?.ref ?? null };
  const dist = Math.hypot(t.x - u.x, t.z - u.z);
  const near = dist <= reachOf(u, api) + (t.kind === 'vehicle' ? 2 : 0) && Math.abs(t.y - u.y) <= u.def.height;
  return { enemy: t, near: near ? t : null, dist };
}

function stopDrilling(u, api) {
  u.data.act = null;
  u.data.backSince = 0;
  api.setState(u, S.IDLE);
}

function drillUpdate(u, api, dt) {
  const d = u.data, now = api.now, D = SEXTON.drill;
  const wall = d.wall;
  if (!standing(u, api, wall)) { d.wall = null; d.seekAt = 0; stopDrilling(u, api); return; }
  const { near } = closeEnemy(u, api);
  if (near) {
    if (facingCos(u, near) >= SEXTON.swat.startCos) {
      d.backSince = 0;
      if (now >= (d.swatAt ?? 0)) { startSwat(u, api, near); return; }
    } else {
      d.backSince ||= now;
      if (now - d.backSince >= D.backMs) { stopDrilling(u, api); return; }
    }
  } else d.backSince = 0;
  const c = nearestCell(wall, u.x, u.z);
  if (c.d > u.def.radius + D.reach + 1.5) { stopDrilling(u, api); return; }
  api.face(u, c.x, c.z, 6, dt);
  // The torso and drills stay on the wall, whoever else is in sight.
  api.aim(u, c.x, u.y + u.def.height * 0.75, c.z);
  hold(u, api, dt);
  if (d.act === 'spin') {
    if (now < u.stateUntil) return;
    d.act = 'drill';
    d.drillAt = now;
    api.setState(u, S.ATTACK);
    return;
  }
  enter(u, api, S.ATTACK);
  if (now - d.drillAt < D.tickMs) return;
  const span = Math.min(0.6, (now - d.drillAt) / 1000);
  d.drillAt = now;
  api.damageStructure(wall, u.def.wallDps * D.arms[api.partsLost(u, ARMS)] * span, u);
  if (wall.stage >= 3) { d.wall = null; d.seekAt = 0; stopDrilling(u, api); }
}

function startDrilling(u, api, wall, cell) {
  const d = u.data, D = SEXTON.drill;
  // Coming back to a wall it already opened takes half the spin-up.
  const ms = d.bitten === wall.id ? D.resumeMs : D.spinUpMs;
  d.bitten = wall.id;
  d.wall = wall;
  d.act = 'spin';
  d.backSince = 0;
  api.setState(u, S.WINDUP, ms);
  api.telegraph(cell.x, u.y + 0.05, cell.z, 2.2, ms, 'core');
}

function walkUpdate(u, api, dt) {
  const d = u.data, now = api.now, K = SEXTON.seek;
  const { enemy, near, dist, shooter } = closeEnemy(u, api);
  if (!standing(u, api, d.wall)) d.wall = null;
  if (near) {
    if (facingCos(u, near) >= SEXTON.swat.startCos) {
      if (now >= (d.swatAt ?? 0)) { startSwat(u, api, near); return; }
      // Between swats it keeps working on the wall in front of it.
      const c = d.wall && nearestCell(d.wall, u.x, u.z);
      if (c && c.d <= u.def.radius + SEXTON.drill.reach) { startDrilling(u, api, d.wall, c); return; }
    }
    // Somebody is on it: turn to face them, slowly enough that they can keep circling.
    api.face(u, near.x, near.z, SEXTON.turnRate, dt);
    hold(u, api, dt);
    enter(u, api, S.IDLE);
    return;
  }
  if (now >= (d.seekAt ?? 0) && now >= (d.noSeekUntil ?? 0)) {
    d.seekAt = now + K.everyMs;
    const found = findWall(u, api);
    if (found && found !== d.wall) { d.wall = found; d.bestD = Infinity; d.progressAt = now; }
  }
  // With no wall to open, the defence that shot it is drilled like one.
  if (!d.wall && shooter?.stage < 3 && atHeight(u, shooter) && now >= (d.noSeekUntil ?? 0) && nearestCell(shooter, u.x, u.z).d <= K.range) {
    d.wall = shooter; d.bestD = Infinity; d.progressAt = now;
  }
  if (d.wall) {
    const c = nearestCell(d.wall, u.x, u.z);
    if (c.d <= u.def.radius + SEXTON.drill.reach) { startDrilling(u, api, d.wall, c); return; }
    if (c.d < (d.bestD ?? Infinity) - 0.3) { d.bestD = c.d; d.progressAt = now; }
    if (now - (d.progressAt ?? now) < K.giveUpMs) {
      api.moveToward(u, dt, c.x, c.z);
      enter(u, api, S.MOVE);
      return;
    }
    // Terrain is in the way: follow the flow field for a while.
    d.wall = null;
    d.noSeekUntil = now + K.pauseMs;
  }
  if (enemy && dist <= SEXTON.chase && Math.abs(enemy.y - u.y) < 3 && now >= (d.noChaseUntil ?? 0)) {
    if (enemy.id !== d.chaseId || dist < d.chaseD - 0.3) { d.chaseId = enemy.id; d.chaseD = dist; d.chaseAt = now; }
    if (now - d.chaseAt < K.giveUpMs && api.moveToward(u, dt, enemy.x, enemy.z)) {
      enter(u, api, S.MOVE);
      return;
    }
    // Something it cannot walk through is between them: the flow field leads round it, or onto what to drill.
    d.chaseId = null;
    d.noChaseUntil = now + K.pauseMs;
  }
  const move = api.advance(u, dt);
  if (move.status === 'blocked' && move.structure && move.structure.stage < 3) {
    startDrilling(u, api, move.structure, nearestCell(move.structure, u.x, u.z));
    return;
  }
  enter(u, api, move.status === 'arrived' ? S.IDLE : S.MOVE);
}

export default {
  spawn() {},

  update(u, api, dt) {
    this.think(u, api, dt);
    syncShape(u, api);
  },

  think(u, api, dt) {
    const d = u.data, now = api.now;
    if (api.staggered(u, dt)) { d.act = null; d.backSince = 0; d.progressAt = now; return; }
    switch (d.act) {
      case 'swatWindup':
        api.face(u, u.x - Math.sin(d.aimYaw), u.z - Math.cos(d.aimYaw), 7, dt);
        hold(u, api, dt);
        if (now < u.stateUntil) return;
        d.act = 'swat';
        d.hitAt = now + SEXTON.swat.hitMs;
        api.setState(u, d.swatState, SEXTON.swat.durationMs);
        return;
      case 'swat':
        hold(u, api, dt);
        if (d.hitAt && now >= d.hitAt) { d.hitAt = 0; landSwat(u, api); }
        if (now < u.stateUntil) return;
        d.act = null;
        d.swatAt = now + SEXTON.swat.cooldownMs;
        d.progressAt = now;
        api.setState(u, S.IDLE);
        return;
      case 'spin':
      case 'drill':
        drillUpdate(u, api, dt);
        return;
      default:
        walkUpdate(u, api, dt);
    }
  },

  onDamage(u, hit, api) {
    const d = u.data, J = SEXTON.jolt;
    if (hit.explosive && hit.amount >= J.amount && hit.amount < u.hp && u.state !== S.STAGGER && api.now >= (d.joltAt ?? 0)) {
      d.joltAt = api.now + J.cooldownMs;
      api.stagger(u, J.ms);
    }
    return hit.amount;
  },

  onPartDestroyed(u, zoneId, api) {
    syncShape(u, api);
    api.custom(u, 'part', zoneId);
    const [x, y, z] = api.localToWorld(u, [zoneId === 'armL' ? -1.1 : 1.1, 1.7, -0.4]);
    api.fx('boom', round2(x), round2(y), round2(z), 1.3, 'core');
  },

  onDeath(u, api) {
    const [x, y, z] = api.localToWorld(u, [0, 1.9, 0.7]);
    api.fx('boom', round2(x), round2(y), round2(z), 2.4, 'core');
  },
};
