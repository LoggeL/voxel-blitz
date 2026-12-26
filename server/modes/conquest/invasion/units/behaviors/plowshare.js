// PLOWSHARE, the siege ram. It picks a wall from a distance, backs off for a run-up and squares up to it,
// revs for two seconds behind a telegraphed lane (WINDUP), charges and tears the segments in its width
// (ATTACK), then stands stunned with the radiator open (STAGGER) and vents for a moment (SPECIAL2).
// Up close, and against a wall between charges, it heaves (SPECIAL): the blade digs in, then rips upward.
// Answers: step out of the lane or around the blade; shoot the radiator while it revs to stall it; let it
// hit TANK TRAPS or a wall that holds; get behind it while it is stunned.
// Parts: a track shot off slows it, staggers it and makes the engine vent through the open radiator now and then;
// with both gone it sits where it is (heave only). No blade: the ram only dents walls and bullets bite. No eye:
// it revs longer and charges off the line (the rings show the real lane).
import { BUILD_FACINGS } from '../../../../../../shared/invasion/build.js';
import { UNIT_STATE } from '../../../../../../shared/invasion/wire.js';
import { yawToward } from '../util.js';

export const PLOW = Object.freeze({
  scan: 38,                 // m: walls this close are looked at for a charge
  runUps: [22, 16, 11],     // m: run-up distances tried, longest first
  revMs: 2000,
  speed: 17, startSpeed: 7, accelSec: 0.8,
  width: 11,                // m: breach width, about three WALL segments
  overrun: 7,               // m it keeps going after the first contact (a second row falls too)
  maxRun: 44, maxBreak: 6,
  wallDamage: 2600,         // a WALL (2400) falls, a GATE (3000) or STEEL WALL (5500) holds and stops it
  crackDamage: 850,         // segments just outside the breach are cracked
  trapDamage: 0.6,          // share of the traps' health the impact takes
  damage: 90, vehicleDamage: 350, knockback: 16, bodyHalf: 2.5,
  stunMs: 4500, trapStunMs: 6500, ventMs: 1200,
  cooldownMs: 7000,
  stallDamage: 90,          // post-armour damage to the radiator during the rev that stalls the charge
  stallStunMs: 3200,
  frontExplosive: 0.5,      // explosives on the blade, while it stands
  // Blade shot off: share of the wall damage of charge, cracks and grind, and of the heave's blow.
  bladeless: { wall: 0.3, heave: 0.6 },
  blind: { revMs: 3000, spread: 0.3 },  // eye gone: longer rev, charge line off by up to this many radians
  // Strained engine (tracks gone): it vents (SPECIAL2, radiator open) this often, by number of tracks lost.
  strain: { firstMs: 2500, everyMs: [Infinity, 9000, 5500], ventMs: 2200 },
  // One SPECIAL: the blow lands at strikeMs (the model rips the blade up then), on whoever is still in front.
  heave: { damage: 55, range: 2.2, strikeMs: 900, totalMs: 1900, cooldownMs: 3200, knockback: 14, arcCos: 0.2 },
  grind: { everyMs: 2200, factor: 0.8 },
  chase: { range: 20, giveUpSec: 2.5, restMs: 6000 },
});

const TRACKS = ['trackL', 'trackR'];
/** Both tracks gone: it cannot move at all. */
const immobile = (u, api) => api.partsLost(u, TRACKS) >= TRACKS.length;
/** What is left of the ram's wall damage: the blade does the breaking. */
const wallShare = (u, api) => (api.partLost(u, 'blade') ? PLOW.bladeless.wall : 1);
const revMs = (u, api) => (api.partLost(u, 'eye') ? PLOW.blind.revMs : PLOW.revMs);
const blocking = s => s.stage < 3 && s.def.blocksNav;

/** Standing height in column (x, z) within a step or two of y, or null (cliff, wall, pit). */
function floorNear(api, x, z, y) {
  for (let fy = Math.floor(y + 0.01) + 2, end = fy - 6; fy >= end; fy--) {
    if (api.solid(x, fy - 1, z) && !api.solid(x, fy, z)) return fy;
  }
  return null;
}
const headBlocked = (api, x, z, floor) => api.solid(x, floor + 1.5, z) || api.solid(x, floor + 2.5, z);

/** Can the ram run `len` metres from (x, y, z) along (dx, dz) without meeting a cliff or a house? */
function laneClear(api, x, y, z, dx, dz, len) {
  let floor = y;
  for (let k = 1; k <= len; k++) {
    const px = x + dx * k, pz = z + dz * k, f = floorNear(api, px, pz, floor);
    if (f === null || Math.abs(f - floor) > 1.2) return false;
    floor = f;
    if (headBlocked(api, px - dz * 1.5, pz + dx * 1.5, floor) || headBlocked(api, px + dz * 1.5, pz - dx * 1.5, floor)) return false;
  }
  return true;
}

function settle(u, api, dt) {
  const f = floorNear(api, u.x, u.z, u.y);
  if (f === null) u.y -= 12 * dt;
  else u.y = f > u.y ? Math.min(f, u.y + 10 * dt) : Math.max(f, u.y - 20 * dt);
}

/** A wall worth charging and the spot to charge it from, or null. */
function planCharge(u, api) {
  const goal = api.objective(), activeZone = (goal.radius ?? 12) + 85;
  const gd = Math.hypot(goal.x - u.x, goal.z - u.z) || 1, gx = (goal.x - u.x) / gd, gz = (goal.z - u.z) / gd;
  const walls = api.structuresNear(u.x, u.z, PLOW.scan)
    .filter(s => blocking(s) && !(s.standard && s.line && s.line < goal.line))
    .map(s => ({ s, x: (s.bounds.x0 + s.bounds.x1) / 2, z: (s.bounds.z0 + s.bounds.z1) / 2 }));
  // Only walls between it and the post inside the active front zone: skip abandoned fallen-sector barriers unless physically blocking advance().
  const near = walls.filter(w => {
    const dGoal = Math.hypot(w.x - goal.x, w.z - goal.z);
    return (w.x - u.x) * gx + (w.z - u.z) * gz > -3 && dGoal < gd && dGoal <= activeZone;
  }).sort((a, b) => Math.hypot(a.x - u.x, a.z - u.z) - Math.hypot(b.x - u.x, b.z - u.z)).slice(0, 4);
  for (const w of near) {
    const { along, across } = BUILD_FACINGS[w.s.facing];
    const sign = (w.x - u.x) * along[0] + (w.z - u.z) * along[1] < 0 ? -1 : 1;
    const dx = along[0] * sign, dz = along[1] * sign;
    // Centre the lane on the segments of this row that fit into the breach.
    let sum = 0, n = 0;
    for (const o of walls) {
      const off = (o.x - w.x) * across[0] + (o.z - w.z) * across[1];
      if (Math.abs((o.x - w.x) * dx + (o.z - w.z) * dz) < 2 && Math.abs(off) <= PLOW.width / 2 + 2.5) { sum += off; n++; }
    }
    const off = n ? sum / n : 0, ax = w.x + across[0] * off, az = w.z + across[1] * off;
    for (const back of PLOW.runUps) {
      const px = ax - dx * back, pz = az - dz * back, y = floorNear(api, px, pz, u.y);
      if (y === null || !laneClear(api, px, y, pz, dx, dz, back - 2.5)) continue;
      return { px, pz, ax, az, dx, dz, deadline: api.now + 10000, best: Infinity, stuck: 0, ready: false };
    }
  }
  return null;
}

function finishCharge(u, api, reason) {
  const d = u.data, ms = reason === 'trap' ? PLOW.trapStunMs : PLOW.stunMs;
  d.readyAt = api.now + ms + PLOW.cooldownMs;
  d.vent = PLOW.ventMs;
  u.vx = u.vz = 0;
  api.custom(u, 'slam', reason);
  api.stagger(u, ms);
}

function stepCharge(u, api, m, dt) {
  m.t += dt;
  const rev = m.rev, { dx, dz } = m, share = wallShare(u, api);
  if (m.t < rev) {
    settle(u, api, dt);
    u.vx = u.vz = 0;
    return false;
  }
  if (u.state !== UNIT_STATE.ATTACK) api.setState(u, UNIT_STATE.ATTACK);
  const ramp = Math.min(1, (m.t - rev) / PLOW.accelSec);
  const speed = (PLOW.startSpeed + (PLOW.speed - PLOW.startSpeed) * ramp) * api.speedOf(u) / u.def.speed;
  const move = speed * dt, nose = u.def.radius + 1.5, reach = nose + move + 0.6, half = PLOW.width / 2;

  let stop = null, fresh = 0;
  for (const s of api.structuresNear(u.x + dx * reach * 0.5, u.z + dz * reach * 0.5, half + reach)) {
    if (m.hit.has(s.id) || s.stage >= 3) continue;
    const lane = s.kind === 'traps' ? PLOW.bodyHalf : half;
    const inside = s.cells.some(([cx, cy, cz]) => {
      const rx = cx + 0.5 - u.x, rz = cz + 0.5 - u.z, along = rx * dx + rz * dz;
      return along > -0.5 && along < reach && Math.abs(rx * dz - rz * dx) <= lane && cy < u.y + u.def.height && cy > u.y - 2;
    });
    if (!inside) continue;
    m.hit.add(s.id);
    if (s.kind === 'traps') {
      api.damageStructure(s, s.maxHp * PLOW.trapDamage * share, u);
      stop = 'trap';
      continue;
    }
    api.damageStructure(s, PLOW.wallDamage * share, u);
    fresh++;
    if (s.stage < 3 && s.def.blocksNav) stop ??= 'wall';
    else m.broken++;
  }
  if (fresh && m.stopAt === null) {
    // First contact: the masonry around the breach cracks and the ground under it is chewed up.
    m.stopAt = m.run + PLOW.overrun;
    const ix = u.x + dx * nose, iz = u.z + dz * nose;
    for (const s of api.structuresNear(ix, iz, half + 4)) {
      if (m.hit.has(s.id) || s.stage >= 3 || s.kind === 'traps') continue;
      api.damageStructure(s, PLOW.crackDamage * share, u);
    }
    api.explode(ix, u.y + 1.2, iz, { radius: 5, damage: 25, terrain: 2.2, style: 'shell', owner: u });
    api.custom(u, 'breach');
  }

  for (const t of api.enemiesNear(u.x + dx * 2, u.y, u.z + dz * 2, 5)) {
    const key = t.kind + t.id;
    if (m.hit.has(key)) continue;
    const rx = t.x - u.x, rz = t.z - u.z, along = rx * dx + rz * dz;
    if (along < -0.5 || along > nose + 1.2 || Math.abs(rx * dz - rz * dx) > PLOW.bodyHalf + (t.kind === 'vehicle' ? 1.2 : 0)) continue;
    m.hit.add(key);
    api.melee(u, t, { damage: t.kind === 'vehicle' ? PLOW.vehicleDamage : PLOW.damage, range: 4, knockback: PLOW.knockback });
  }

  if (stop || m.broken >= PLOW.maxBreak) { finishCharge(u, api, stop ?? 'done'); return false; }
  const nx = u.x + dx * move, nz = u.z + dz * move;
  const f = floorNear(api, nx + dx * 1.2, nz + dz * 1.2, u.y);
  if (f === null || f - u.y > 1.6 || headBlocked(api, nx + dx * 1.2, nz + dz * 1.2, Math.max(f, u.y))) {
    finishCharge(u, api, 'terrain');
    return false;
  }
  u.x = nx; u.z = nz;
  settle(u, api, dt);
  u.vx = dx * speed; u.vz = dz * speed;
  m.run += move;
  api.crush(u, dt, { structureDps: 0, reach: 1.2 });
  if (m.run >= m.maxRun || (m.stopAt !== null && m.run >= m.stopAt)) finishCharge(u, api, 'done');
  return false;
}

function startRev(u, api, dx, dz, len) {
  if (api.partLost(u, 'eye')) {
    // Blind, it squares up on where the wall was: the lane is whatever it ends up facing.
    const turn = (api.rand() < 0.5 ? -1 : 1) * PLOW.blind.spread * (0.5 + 0.5 * api.rand()), c = Math.cos(turn), s = Math.sin(turn);
    [dx, dz] = [dx * c - dz * s, dx * s + dz * c];
  }
  u.yaw = yawToward(dx, dz);
  const ms = revMs(u, api);
  api.setState(u, UNIT_STATE.WINDUP, ms);
  const maxRun = Math.min(PLOW.maxRun, len + PLOW.overrun), half = PLOW.width / 2;
  // The lane lights up as a row of rings from the blade to the far side of the wall.
  for (let k = u.def.radius + half * 0.8; k < maxRun; k += half) {
    const x = u.x + dx * k, z = u.z + dz * k;
    api.telegraph(x, floorNear(api, x, z, u.y) ?? u.y, z, half, ms, 'stomp');
  }
  api.custom(u, 'rev', ms);
  u.data.stall = 0;
  u.motion = { kind: 'charge', plowshare: true, t: 0, rev: ms / 1000, run: 0, broken: 0, stopAt: null, maxRun, dx, dz, hit: new Set(),
    step(unit, dt) { return stepCharge(unit, api, this, dt); } };
}

/** Drive to the run-up spot, square up, rev. Returns false once the plan is off and the unit is free. */
function followPlan(u, api, dt, plan) {
  const d = u.data, now = api.now;
  const drop = () => { d.plan = null; d.scanAt = now + 1500; return false; };
  if (now > plan.deadline || !api.structuresNear(plan.ax, plan.az, 3).some(blocking)) return drop();
  const dist = Math.hypot(plan.px - u.x, plan.pz - u.z);
  if (!plan.ready && dist > 1.2) {
    const yaw = u.yaw;
    api.moveToward(u, dt, plan.px, plan.pz, { speed: u.def.speed * 0.9 });
    // Backing off, the blade stays on the wall.
    if ((plan.px - u.x) * plan.dx + (plan.pz - u.z) * plan.dz < -1) { u.yaw = yaw; api.face(u, u.x + plan.dx, u.z + plan.dz, 2.5, dt); }
    if (dist < plan.best - 0.05) { plan.best = dist; plan.stuck = 0; }
    else if ((plan.stuck += dt) > 1.5) plan.ready = true;
    if (u.state !== UNIT_STATE.MOVE) api.setState(u, UNIT_STATE.MOVE);
    return true;
  }
  plan.ready = true;
  api.moveToward(u, dt, u.x, u.z);
  if (u.state !== UNIT_STATE.IDLE) api.setState(u, UNIT_STATE.IDLE);
  if (!api.face(u, plan.ax, plan.az, 2.2, dt)) return true;
  const len = Math.hypot(plan.ax - u.x, plan.az - u.z), dx = (plan.ax - u.x) / len, dz = (plan.az - u.z) / len;
  if (!(len > 5) || !laneClear(api, u.x, u.y, u.z, dx, dz, len - 2.5)) return drop();
  d.plan = null;
  startRev(u, api, dx, dz, len);
  return true;
}

function strike(u, api, s) {
  api.custom(u, 'heave');
  if (s.wall) {
    if (s.wall.stage < 3) api.damageStructure(s.wall, u.def.wallDps * wallShare(u, api) * PLOW.grind.everyMs / 1000 * PLOW.grind.factor, u);
    return;
  }
  const h = PLOW.heave, t = s.enemy.ref, dx = t.x - u.x, dz = t.z - u.z, dist = Math.hypot(dx, dz);
  if (dist > 1e-3 && (-dx * Math.sin(u.yaw) - dz * Math.cos(u.yaw)) / dist < h.arcCos) return; // got around the blade
  api.melee(u, s.enemy, { damage: h.damage * (api.partLost(u, 'blade') ? PLOW.bladeless.heave : 1), range: h.range + 1, knockback: h.knockback });
}

/** It does not park next to defenders it can see: it rolls at them until they are in blade reach. */
function chase(u, api, dt, t) {
  const d = u.data, c = PLOW.chase, now = api.now;
  if (now < (d.chaseOffAt ?? 0)) return false;
  const dist = Math.hypot(t.x - u.x, t.z - u.z);
  if (dist > c.range || Math.abs(t.y - u.y) > u.def.height + 1) return false;
  if (d.chaseId !== t.id) { d.chaseId = t.id; d.chaseBest = Infinity; d.chaseStuck = 0; }
  let want = UNIT_STATE.MOVE;
  if (dist <= u.def.radius + PLOW.heave.range - 0.3) {
    // In reach, waiting for the next heave: keep the blade on them.
    api.moveToward(u, dt, u.x, u.z);
    api.face(u, t.x, t.z, 2.5, dt);
    want = UNIT_STATE.IDLE;
    d.chaseStuck = 0;
  } else {
    api.moveToward(u, dt, t.x, t.z);
    if (dist < d.chaseBest - 0.3) { d.chaseBest = dist; d.chaseStuck = 0; }
    else if ((d.chaseStuck += dt) > c.giveUpSec) { d.chaseOffAt = now + c.restMs; d.chaseId = null; return false; }
  }
  if (u.state !== want) api.setState(u, want);
  return true;
}

export default {
  spawn(u, api) {
    u.data.readyAt ??= api.now + 2500;
  },

  update(u, api, dt) {
    const d = u.data, now = api.now;
    if (api.staggered(u, dt)) { d.strike = null; d.plan = null; return; }
    if (d.vent) { api.setState(u, UNIT_STATE.SPECIAL2, d.vent); d.vent = 0; }
    if (u.state === UNIT_STATE.SPECIAL2) {
      if (now < u.stateUntil) { api.moveToward(u, dt, u.x, u.z); return; }
      api.setState(u, UNIT_STATE.IDLE);
    }
    api.pushOut(u);
    api.crush(u, dt, { structureDps: 0, reach: 1.2 });

    const enemy = api.findEnemy(u, { range: 40, los: true });
    u.target = enemy?.id ?? null;
    if (enemy) api.aim(u, enemy.x, enemy.y + 1.1, enemy.z);

    const h = PLOW.heave;
    if (u.state === UNIT_STATE.SPECIAL && now < u.stateUntil) {
      api.moveToward(u, dt, u.x, u.z);
      const s = d.strike;
      if (s) {
        // It follows its victim for the first part of the dig, then the blow is committed.
        if (s.enemy && now < s.at - 350) api.face(u, s.enemy.ref.x, s.enemy.ref.z, 4, dt);
        if (now >= s.at) { d.strike = null; strike(u, api, s); }
      }
      return;
    }
    d.strike = null;
    // A strained engine (tracks gone) keeps venting through the open radiator.
    const lost = api.partsLost(u, TRACKS);
    if (lost && now >= (d.ventAt ?? Infinity) && !u.motion) {
      d.ventAt = now + PLOW.strain.everyMs[lost];
      d.vent = PLOW.strain.ventMs;
      return;
    }
    if (enemy && now >= (d.meleeAt ?? 0) && Math.hypot(enemy.x - u.x, enemy.z - u.z) <= u.def.radius + h.range + (enemy.kind === 'vehicle' ? 2 : 0)
        && Math.abs(enemy.y - u.y) <= u.def.height + 1) {
      d.meleeAt = now + h.cooldownMs;
      d.strike = { enemy, at: now + h.strikeMs };
      d.plan = null;
      api.setState(u, UNIT_STATE.SPECIAL, h.totalMs);
      return;
    }

    if (immobile(u, api)) {
      // It can only turn on the spot toward whoever is nearest; the heave above still answers what comes within reach.
      api.moveToward(u, dt, u.x, u.z);
      if (enemy) api.face(u, enemy.x, enemy.z, 1.2, dt);
      if (u.state !== UNIT_STATE.IDLE && u.stateUntil <= now) api.setState(u, UNIT_STATE.IDLE);
      return;
    }
    if (d.plan && followPlan(u, api, dt, d.plan)) return;
    if (!d.plan && now >= (d.readyAt ?? 0) && now >= (d.scanAt ?? 0)) {
      d.scanAt = now + 700 + (u.n % 5) * 60;
      d.plan = planCharge(u, api);
      if (d.plan) return;
    }
    if (enemy && enemy.kind !== 'structure' && chase(u, api, dt, enemy)) return;

    const move = api.advance(u, dt);
    if (move.status === 'blocked' && move.structure) {
      if (now >= (d.grindAt ?? 0)) {
        d.grindAt = now + PLOW.grind.everyMs;
        d.strike = { wall: move.structure, at: now + h.strikeMs };
        api.setState(u, UNIT_STATE.SPECIAL, h.totalMs);
      } else if (u.state !== UNIT_STATE.IDLE) api.setState(u, UNIT_STATE.IDLE);
      return;
    }
    if (u.stateUntil > now) return;
    const want = move.status === 'arrived' ? UNIT_STATE.IDLE : UNIT_STATE.MOVE;
    if (u.state !== want) api.setState(u, want);
  },

  onDamage(u, hit, api) {
    let amount = hit.amount;
    if (hit.explosive && hit.zone === 'blade' && !api.partLost(u, 'blade')) amount *= PLOW.frontExplosive;
    if (u.state === UNIT_STATE.WINDUP && u.motion?.plowshare) {
      // Enough into the radiator while it revs (or a heavy blast into its flank) stalls the engine.
      if (hit.zone === 'radiator') u.data.stall += amount;
      else if (hit.explosive && hit.zone !== 'blade') u.data.stall += amount * 0.2;
      if (u.data.stall >= PLOW.stallDamage) {
        u.data.readyAt = api.now + PLOW.stallStunMs + PLOW.cooldownMs;
        u.data.vent = PLOW.ventMs;
        api.custom(u, 'stall');
        api.stagger(u, PLOW.stallStunMs);
      }
    }
    return amount;
  },

  onPartDestroyed(u, zoneId, api) {
    const d = u.data, now = api.now;
    // The zone's own stagger has just cut off any charge or heave: it does not pick up where it was.
    d.plan = null;
    d.strike = null;
    d.readyAt = Math.max(d.readyAt ?? 0, now + PLOW.cooldownMs);
    if (TRACKS.includes(zoneId)) d.ventAt = now + PLOW.strain.firstMs;
  },

  onDeath(u, api, hit) {
    // The boiler goes a moment after the hull drops; the Choir around it feels that more than the defenders.
    api.explode(u.x, u.y + 1.6, u.z, { radius: 5.5, damage: 25, units: 160, style: 'shell', owner: u, credit: hit?.attacker ?? null, delayMs: 500 });
  },
};
