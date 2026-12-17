// WARDEN. Shield bearer. It walks in front of the other units behind a tower door that soaks
// bullets, turns that door slowly toward whoever is shooting and answers up close with a shield
// shove (SPECIAL2) and a scatter gun (WINDUP, ATTACK). The answers to it: get behind it (weak core,
// it turns at 2 rad/s and reacts late), punish the gun (the door drops while it aims, the head
// shows, and the aim locks 0.3 s before the shot), or break the door (explosives go through).
// Once the door is gone it staggers, then charges in a marked lane (WINDUP, SPECIAL) and stands
// winded afterwards. STAGGER is used for the break only: the model blows the door apart on it.
import def from '../../../../../../shared/invasion/units/warden.js';
import { UNIT_STATE as S } from '../../../../../../shared/invasion/wire.js';
import { throwVeil } from './_veil.js';

export const TUNING = Object.freeze({
  sight: 38,
  chase: 18,
  /** Stops walking at an enemy this close. */
  stopAt: 5.5,
  turn: 2,
  turnBroken: 4.5,
  /** A new attacker or target is noticed this late. */
  reactMs: 500,
  threatMs: 2500,
  /** Share of a bullet on the door that still reaches the body. */
  leak: 0.05,
  brokenSpeed: 1.35,
  gun: Object.freeze({ range: 12, cone: 0.6, windupMs: 900, lockMs: 420, attackMs: 1150, cooldownMs: 2900,
    pellets: 7, damage: 7, spread: 0.075,
    // The drawn muzzle of the raised gun: an offset that swings with the aim around a point at pivotX.
    muzzle: Object.freeze([0.25, 1.545, -1.41]), pivotX: 0.18 }),
  gunBroken: Object.freeze({ windupMs: 750, cooldownMs: 2100 }),
  bash: Object.freeze({ range: 1.7, cone: 0.9, hitMs: 480, durationMs: 950, cooldownMs: 3000,
    damage: 22, knockback: 13, wallFactor: 1.4, wallEveryMs: 1400 }),
  charge: Object.freeze({ range: 30, windupMs: 1000, speed: 9.5, maxDist: 22, overshoot: 4, width: 2.4,
    structureDamage: 350, damage: 48, knockback: 13, winded: 1900 }),
  escort: Object.freeze({ radius: 16, everyMs: 600, catchUp: 1.45, wait: 0.7, maxLead: 9 }),
});

// Hit volumes follow the model: the door is lowered and swung aside and the arm reaches out while the gun
// is up, and the door is gone once it is broken. The variants keep the def's zone ids; only
// UnitBody.unitDef (what rays are tested against) changes.
const box = (z, min, max) => Object.freeze({ ...z, min: Object.freeze(min), max: Object.freeze(max) });
function variant(door, firing) {
  const zones = [], part = def.zones.find(z => z.hp), arm = def.zones.find(z => z.id === 'armR');
  if (door && firing) zones.push(box(part, [-0.75, 0.02, -0.7], [0.45, 1.3, -0.43]),
    box({ id: 'shield', bullets: part.bullets }, [-0.62, 1.3, -0.7], [0.02, 1.88, -0.43]));
  for (const z of def.zones) {
    if (z.id === 'shield') { if (door && !firing) zones.push(z); }
    else if (z.id !== 'armR' || !firing) zones.push(z);
    else if (z === arm) zones.push(box(z, [0.26, 1.29, -1.43], [0.58, 1.78, 0.19]));
  }
  return Object.freeze({ ...def, zones: Object.freeze(zones) });
}
/** No door, everything above the hips bent forward over them: the charge, and heaving after it. */
function leaned(lean, drop) {
  const c = Math.cos(lean), s = Math.sin(lean), zones = [], arm = def.zones.find(z => z.id === 'armR');
  for (const z of def.zones) {
    if (z.id === 'shield' || (z.id === 'armR' && z !== arm)) continue;
    if (z.id === 'legs') { zones.push(z); continue; }
    const cy = (z.min[1] + z.max[1]) / 2 - 1, cz = (z.min[2] + z.max[2]) / 2;
    const dy = cy * (c - 1) - cz * s - drop, dz = cy * s + cz * (c - 1);
    zones.push(box(z, [z.min[0], z.min[1] + dy, z.min[2] + dz], [z.max[0], z.max[1] + dy, z.max[2] + dz]));
  }
  return Object.freeze({ ...def, zones: Object.freeze(zones) });
}
const FIRING = variant(true, true), BROKEN = variant(false, false), BROKEN_FIRING = variant(false, true);
const CHARGING = leaned(-0.48, 0.1), WINDED = leaned(-0.34, 0.11);
const VARIANTS = new Set([FIRING, BROKEN, BROKEN_FIRING, CHARGING, WINDED]);
const GUARD_DROP_MS = 300, GUARD_BACK_MS = 800;

const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const flat = (u, t) => Math.hypot(t.x - u.x, t.z - u.z);
const offAngle = (u, x, z) => Math.abs(wrap(Math.atan2(u.x - x, u.z - z) - u.yaw));
const aimY = target => (target.kind === 'vehicle' ? 1.4 : 1.1);

const broken = (u, api) => !!u.data.broken || api.partLost(u, 'shield');

function syncShape(u, api) {
  const t = api.now - u.stateSince, gun = u.data.act === 'gun' || u.data.act === 'recoil';
  const firing = gun && ((u.state === S.WINDUP && t >= GUARD_DROP_MS) || (u.state === S.ATTACK && t < GUARD_BACK_MS));
  let shape = u.def;
  if (broken(u, api)) shape = u.motion?.kind === 'charge' ? CHARGING : u.data.act === 'winded' ? WINDED : firing ? BROKEN_FIRING : BROKEN;
  else if (firing) shape = FIRING;
  else if (!VARIANTS.has(u.body.unitDef)) return;
  if (u.body.unitDef === shape) return;
  u.body.unitDef = shape;
  for (const sample of u.body.hist) sample.unitDef = shape;
}

function stand(u, api, dt) {
  api.moveToward(u, dt, u.x, u.z);
  u.vx = u.vz = 0;
}

/** Whom the door turns to: a recent attacker first, else the enemy in sight. */
function focusOf(u, api, enemy) {
  const d = u.data, now = api.now, threat = d.threat;
  if (threat && now < threat.until && threat.ref.state === 'alive') return threat.ref;
  d.threat = null;
  return enemy;
}

/** Turn toward `focus` at the unit's rate, late when the focus is new; else toward `fallbackYaw`. */
function turnDoor(u, api, dt, focus, fallbackYaw) {
  const d = u.data, now = api.now, rate = broken(u, api) ? TUNING.turnBroken : TUNING.turn;
  if (!focus) {
    d.focusId = null;
    const delta = wrap(fallbackYaw - u.yaw), max = rate * dt;
    u.yaw = wrap(u.yaw + Math.max(-max, Math.min(max, delta)));
    return;
  }
  const id = String(focus.id);
  if (id !== d.focusId) {
    d.focusId = id;
    // Something already in front of the door needs no thinking time.
    d.focusAt = offAngle(u, focus.x, focus.z) < 0.6 ? now : now + TUNING.reactMs;
  }
  if (now >= d.focusAt) api.face(u, focus.x, focus.z, rate, dt);
}

function startGun(u, api, enemy) {
  const d = u.data, g = TUNING.gun, ms = broken(u, api) ? TUNING.gunBroken.windupMs : g.windupMs;
  d.act = 'gun';
  d.actUntil = api.now + ms;
  d.victim = enemy;
  d.locked = false;
  d.aimAt = [enemy.x, enemy.y + aimY(enemy), enemy.z];
  api.setState(u, S.WINDUP, ms);
}

function muzzleOf(u, api) {
  const g = TUNING.gun, [lx, ly, lz] = g.muzzle, a = 0.935 * clamp(wrap(u.aimYaw - u.yaw), -1.1, 1.1);
  const c = Math.cos(a), s = Math.sin(a);
  return api.localToWorld(u, [g.pivotX + lx * c + lz * s, ly + 1.2 * clamp(u.aimPitch, -0.7, 0.8), -lx * s + lz * c]);
}

function fire(u, api) {
  const d = u.data, g = TUNING.gun, from = muzzleOf(u, api);
  // The muzzle stands well ahead: with a wall or a body between, fire from the chest.
  const chest = [u.x, u.y + 1.5, u.z];
  const blocked = [0.5, 1].some(k => api.solid(chest[0] + (from[0] - chest[0]) * k, chest[1] + (from[1] - chest[1]) * k, chest[2] + (from[2] - chest[2]) * k));
  const origin = blocked || Math.hypot(d.aimAt[0] - u.x, d.aimAt[2] - u.z) < 1.8 ? chest : from;
  for (let i = 0; i < g.pellets; i++) {
    api.hitscan(u, { from: origin, to: d.aimAt, damage: g.damage, spread: i ? g.spread : g.spread * 0.3, style: 'bolt', range: g.range + 8 });
  }
  d.act = 'recoil';
  d.actUntil = api.now + g.attackMs;
  d.fireAt = api.now + (broken(u, api) ? TUNING.gunBroken.cooldownMs : g.cooldownMs);
  api.setState(u, S.ATTACK, g.attackMs);
}

function startBash(u, api, target) {
  const d = u.data, b = TUNING.bash;
  d.act = 'bash';
  d.actUntil = api.now + b.durationMs;
  d.hitAt = api.now + b.hitMs;
  d.victim = target;
  d.bashAt = api.now + b.cooldownMs;
  api.setState(u, S.SPECIAL2, b.durationMs);
}

function startWallBash(u, api, structure) {
  startBash(u, api, null);
  u.data.wall = structure;
  u.data.bashAt = api.now + TUNING.bash.wallEveryMs;
}

/** Runs the running action to its end. Returns true while the unit is busy. */
function act(u, api, dt) {
  const d = u.data, now = api.now;
  if (!d.act) return false;
  const v = d.victim;
  switch (d.act) {
    case 'gun': {
      stand(u, api, dt);
      const g = TUNING.gun;
      if (now < d.actUntil - g.lockMs) {
        if (v.ref.state === 'alive' || v.kind === 'vehicle') {
          d.aimAt = [v.ref.x, v.ref.y + aimY(v), v.ref.z];
          api.face(u, v.ref.x, v.ref.z, broken(u, api) ? TUNING.turnBroken : TUNING.turn, dt);
        }
      } else if (!d.locked) {
        // From here the shot goes where the ring is: step out of it.
        d.locked = true;
        api.telegraph(d.aimAt[0], d.aimAt[1] - aimY(v), d.aimAt[2], 1.5, d.actUntil - now, 'bolt');
      }
      api.aim(u, d.aimAt[0], d.aimAt[1], d.aimAt[2]);
      if (now >= d.actUntil) fire(u, api);
      return true;
    }
    case 'bash': {
      stand(u, api, dt);
      if (d.wall) api.face(u, d.wall.x + 0.5, d.wall.z + 0.5, TUNING.turn * 2, dt);
      if (d.hitAt && now >= d.hitAt) {
        const b = TUNING.bash;
        d.hitAt = 0;
        if (d.wall) {
          if (d.wall.stage < 3) api.damageStructure(d.wall, u.def.wallDps * b.wallFactor, u);
        } else if (v && offAngle(u, v.ref.x, v.ref.z) <= b.cone + 0.15) {
          api.melee(u, v, { damage: b.damage, range: b.range + 0.3, knockback: b.knockback });
        }
      }
      if (now < d.actUntil) return true;
      break;
    }
    default: {
      // recoil after the shot, or winded after the charge: rooted, turning only slowly.
      stand(u, api, dt);
      if (d.act === 'recoil') {
        const enemy = api.findEnemy(u, { range: TUNING.sight, los: true });
        if (enemy) api.face(u, enemy.x, enemy.z, TUNING.turn * 0.6, dt);
      }
      if (now < d.actUntil) return true;
    }
  }
  d.act = null;
  d.victim = null;
  d.wall = null;
  api.setState(u, S.IDLE);
  return false;
}

function startCharge(u, api) {
  const d = u.data, c = TUNING.charge;
  const enemy = api.findEnemy(u, { range: c.range, los: true }) ?? api.findEnemy(u, { range: c.range - 0.5, los: false });
  const goal = enemy ?? api.objective();
  const dist = flat(u, goal);
  d.charged = true;
  if (!(dist > 0.6)) return false;
  const reach = Math.min(c.maxDist, dist + c.overshoot);
  const dx = (goal.x - u.x) / dist, dz = (goal.z - u.z) / dist;
  if (enemy) api.aim(u, enemy.x, enemy.y + aimY(enemy), enemy.z);
  const started = api.charge(u, {
    x: u.x + dx * reach, z: u.z + dz * reach, windupMs: c.windupMs, speed: c.speed, maxDist: reach, width: c.width,
    structureDamage: c.structureDamage, damage: c.damage, knockback: c.knockback, stunMs: 1,
    onEnd: (unit, a) => {
      // Winded instead of the api's stun: STAGGER belongs to the door breaking.
      a.setState(unit, S.IDLE);
      unit.data.act = 'winded';
      unit.data.actUntil = a.now + c.winded;
    },
  });
  if (!started) return false;
  // api.charge marks the end of the lane; mark the rest of it too.
  for (let k = 1.6; k < reach - 1; k += 2.4) {
    api.telegraph(u.x + dx * k, u.y, u.z + dz * k, c.width / 2, c.windupMs, 'stomp');
  }
  return true;
}

/** It leads the push: hurries while others are ahead of it, waits when they fall behind. */
function escort(u, api) {
  const d = u.data, now = api.now, e = TUNING.escort;
  if (now < (d.escortAt ?? 0)) return;
  d.escortAt = now + e.everyMs;
  const goal = api.objective(), mine = flat(u, goal);
  let ahead = 0, lead = Infinity;
  for (const o of api.unitsNear(u.x, u.z, e.radius)) {
    if (o === u || !o.alive || o.def.nav === 'air' || o.type === u.type) continue;
    const theirs = flat(o, goal);
    if (theirs < mine - 1) ahead++;
    else lead = Math.min(lead, theirs - mine);
  }
  api.speedMul(u, 'escort', ahead ? e.catchUp : lead > e.maxLead && lead < Infinity ? e.wait : 1);
}

function update(u, api, dt) {
  const d = u.data;
  syncShape(u, api);
  if (api.staggered(u, dt)) {
    // A stun (door break, rockfall) ends the action: it would otherwise fire unmarked the moment it wears off.
    d.act = d.victim = d.wall = null;
    return;
  }
  if (act(u, api, dt)) return;
  const isBroken = broken(u, api);
  if (isBroken && !d.charged && startCharge(u, api)) return;

  const enemy = api.findEnemy(u, { range: TUNING.sight, los: true });
  u.target = enemy?.id ?? null;
  if (!isBroken && throwVeil(u, api, enemy)) return stand(u, api, dt);
  const focus = focusOf(u, api, enemy);
  let dist = Infinity;
  if (enemy) {
    dist = flat(u, enemy);
    api.aim(u, enemy.x, enemy.y + aimY(enemy), enemy.z);
    const off = offAngle(u, enemy.x, enemy.z), level = Math.abs(enemy.y - u.y);
    const b = TUNING.bash;
    if (!isBroken && enemy.kind === 'soldier' && dist <= u.def.radius + b.range && level < 2
        && off < b.cone && api.now >= (d.bashAt ?? 0)) {
      startBash(u, api, enemy);
      return;
    }
    if (dist <= TUNING.gun.range && level < 5 && off < TUNING.gun.cone && api.now >= (d.fireAt ?? 0)) {
      startGun(u, api, enemy);
      return;
    }
  } else if (!isBroken) escort(u, api);

  const yaw0 = u.yaw;
  let walking = true, heading = yaw0;
  if (enemy && dist <= TUNING.chase && Math.abs(enemy.y - u.y) < 4) {
    heading = Math.atan2(u.x - enemy.x, u.z - enemy.z);
    if (dist > TUNING.stopAt) {
      // Someone seen over a parapet: whatever stops the door on the way gets bashed.
      u.yaw = heading;
      const wall = api.structureAhead(u, 0.9);
      u.yaw = yaw0;
      if (!wall) walking = api.moveToward(u, dt, enemy.x, enemy.z);
      else if (api.now >= (d.bashAt ?? 0)) { startWallBash(u, api, wall); return; }
      else { stand(u, api, dt); walking = false; }
    } else { stand(u, api, dt); walking = false; }
  } else {
    const move = api.advance(u, dt);
    if (move.status === 'blocked' && move.structure) {
      if (api.now >= (d.bashAt ?? 0)) { startWallBash(u, api, move.structure); return; }
      walking = false;
    } else walking = move.status === 'moving';
    if (u.vx * u.vx + u.vz * u.vz > 0.04) heading = Math.atan2(-u.vx, -u.vz);
    else heading = u.yaw;
  }
  // The movement helpers snap the yaw; a warden turns at its own pace, so it can be flanked.
  u.yaw = yaw0;
  turnDoor(u, api, dt, focus, heading);
  const want = walking ? S.MOVE : S.IDLE;
  if (u.state !== want && api.now >= u.stateUntil) api.setState(u, want);
}

export default {
  spawn(u, api) {
    u.data.fireAt = api.now + 700 + api.rand() * 900;
  },
  update,
  whileMotion(u, api) { syncShape(u, api); },
  onDamage(u, hit, api) {
    const d = u.data, now = api.now, by = hit.attacker;
    if (by && !by.unitBody && by.state === 'alive' && Number.isFinite(by.x)) {
      if (d.threat && d.threat.ref === by) d.threat.until = now + TUNING.threatMs;
      else if (!d.threat || now >= d.threat.until) d.threat = { ref: by, until: now + TUNING.threatMs };
    }
    if (hit.zone === 'shield' && !hit.explosive && hit.cls !== 'fire' && !broken(u, api)) {
      // The door takes it: system.damage subtracts the full amount from the door and from hp.
      u.hp += hit.amount * (1 - TUNING.leak);
    }
    return hit.amount;
  },
  onPartDestroyed(u, zoneId, api) {
    if (zoneId !== 'shield') return;
    const d = u.data;
    d.broken = true;
    d.act = null;
    d.victim = null;
    d.wall = null;
    syncShape(u, api);
    api.speedMul(u, 'escort', 1);
    api.speedMul(u, 'broken', TUNING.brokenSpeed);
    api.custom(u, 'shieldBreak');
  },
  onDeath() {},
};
