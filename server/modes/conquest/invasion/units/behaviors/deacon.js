// DEACON. Jump trooper: walks up to a wall, spools its halo thruster (WINDUP, with a ring on the
// ground where it will come down), hops over and lands behind the line to flank the command post.
// Between jumps it fires short arc bursts.
//
// How to fight it:
//   - hit the halo while it spools: the jump is cancelled and it staggers
//   - hit the halo while it is in the air: it falls out of the arc and lies stunned
//   - destroy the halo: it walks, slower, and has to break walls like any infantry
//   - stand at the landing ring: it needs LAND_MS before it can shoot
import { UNIT_STATE } from '../../../../../../shared/invasion/wire.js';

export const TUNE = Object.freeze({
  sight: 55,
  // Arc carbine: raises the gun (ATTACK) for aimMs, then `burst` bolts.
  range: 42, damage: 11, burst: 3, gapMs: 130, aimMs: 600, cooldownMs: 1800, spread: 0.032,
  // Muzzle of the drawn carbine in the firing pose: `reach` from `shoulder`, which aimPitch turns it around.
  muzzle: Object.freeze({ shoulder: Object.freeze([0.31, 1.555, -0.085]), reach: Object.freeze([0.14, -0.253, -0.993]) }),
  // Jetpack hop.
  spoolMs: 900,            // WINDUP before lift-off
  trigger: 6,              // a wall this close ahead makes it consider a hop (m)
  scan: 13,                // how far it looks for the far side of the wall (m)
  maxRise: 7.5,            // highest obstacle it clears (m)
  flightMsMin: 1500, flightMsMax: 2300,
  landMs: 750,             // recovery after touchdown: no shooting, no walking
  jumpCooldownMs: 6500,
  ring: 2.2,               // radius of the landing telegraph (m)
  // Counterplay.
  haloJolt: 8,             // damage on the halo that trips a spool or a flight
  spoolStaggerMs: 900,
  breakStaggerMs: 1400,
  crashStunMs: 2300,
  crashDamage: 70,         // taken on impact, never lethal by itself
  crashCooldownMs: 9000,
  walkSpeed: 3.2,
});

const WALL_SWING_MS = 500;
const aimY = target => (target.kind === 'vehicle' ? 1.4 : 1.1);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const round2 = n => Math.round(n * 100) / 100;

/** World position of the drawn muzzle. With the barrel poked into cover, the bolt leaves the body and hits the cover. */
function muzzleOf(u, api) {
  const p = clamp(u.aimPitch, -1, 1.2), c = Math.cos(p), s = Math.sin(p);
  const [, sy, sz] = TUNE.muzzle.shoulder, [x, y, z] = TUNE.muzzle.reach;
  const ly = sy + y * c - z * s, lz = sz + y * s + z * c;
  const tip = api.localToWorld(u, [x, ly, lz]), mid = api.localToWorld(u, [x, ly, lz * 0.5]);
  return api.solid(...tip) || api.solid(...mid) ? api.localToWorld(u, [0, ly, 0]) : tip;
}

/** Without the halo the unit paths and moves like plain infantry. */
const walkers = new WeakMap();
function walkerDef(def) {
  let w = walkers.get(def);
  if (!w) walkers.set(def, w = Object.freeze({ ...def, nav: 'infantry', speed: TUNE.walkSpeed }));
  return w;
}

/** The blocking structure standing in column (x, z), or null. */
function wallAt(api, x, z) {
  const cx = Math.floor(x), cz = Math.floor(z);
  for (const s of api.structuresNear(x, z, 0.5)) {
    if (s.stage >= 3 || !s.def?.blocksNav) continue;
    if (s.cells.some(([sx, , sz]) => sx === cx && sz === cz)) return s;
  }
  return null;
}

/** Feet level of a standable spot in column (x, z) near height `ref`, or null. */
function floorAt(api, x, z, ref) {
  for (let y = Math.floor(ref) + 3, end = Math.floor(ref) - 8; y >= end; y--) {
    if (api.solid(x, y - 1, z) && !api.solid(x, y, z) && !api.solid(x, y + 1, z)) return y;
  }
  return null;
}

/** Nothing solid at the top of the arc between the unit and (x, z). */
function airClear(api, u, x, y, z) {
  const top = Math.max(u.y, y) + TUNE.maxRise + 0.5;
  const n = Math.ceil(Math.hypot(x - u.x, z - u.z) / 0.75);
  for (let i = 0; i <= n; i++) if (api.solid(u.x + (x - u.x) * i / n, top, u.z + (z - u.z) * i / n)) return false;
  return true;
}

/**
 * Where to come down: behind the obstacle between the unit and the post, a few metres deep and off
 * to one side so it arrives on the defenders' flank. { to: [x, y, z], ms } or null.
 */
function planHop(u, api) {
  const goal = api.objective(), d = u.data;
  const gd = Math.hypot(goal.x - u.x, goal.z - u.z);
  const dirs = [[-Math.sin(u.yaw), -Math.cos(u.yaw)]];
  if (gd > 1) dirs.unshift([(goal.x - u.x) / gd, (goal.z - u.z) / gd]);
  for (const [dx, dz] of dirs) {
    let seen = false, exit = 0;
    for (let k = 0.4; k <= TUNE.scan; k += 0.4) {
      const px = u.x + dx * k, pz = u.z + dz * k;
      if (wallAt(api, px, pz) || api.solid(px, u.y + 1.6, pz)) { seen = true; continue; }
      if (seen) { exit = k; break; }
      if (k > TUNE.trigger + 1.5) break;
    }
    if (!exit) continue;
    d.side ??= api.rand() < 0.5 ? -1 : 1;
    const deep = exit + 3.5 + api.rand() * 2.5;
    const wide = d.side * (2.5 + api.rand() * 3.5);
    for (const [along, lateral] of [[deep, wide], [deep, -wide], [exit + 2.5, 0], [exit + 1.3, 0]]) {
      const x = u.x + dx * along - dz * lateral, z = u.z + dz * along + dx * lateral;
      if (wallAt(api, x, z)) continue;
      const y = floorAt(api, x, z, u.y);
      if (y === null || !airClear(api, u, x, y, z)) continue;
      const ms = clamp(650 + Math.hypot(x - u.x, z - u.z) * 130, TUNE.flightMsMin, TUNE.flightMsMax);
      return { to: [x, y, z], ms: Math.round(ms) };
    }
  }
  return null;
}

function landed(u, api) {
  const d = u.data;
  d.jumpAt = api.now + TUNE.jumpCooldownMs + api.rand() * 1500;
  d.landUntil = api.now + TUNE.landMs;
  d.side = -(d.side ?? 1);
  api.custom(u, 'land');
}

/** WINDUP: crouched, jets spooling, facing the landing ring. Lifts off when the state runs out. */
function spool(u, api, dt) {
  const d = u.data, plan = d.plan;
  if (u.state !== UNIT_STATE.WINDUP) { d.plan = null; return; }
  api.face(u, plan.to[0], plan.to[2], 8, dt);
  api.aim(u, plan.to[0], plan.to[1] + 1, plan.to[2]);
  api.moveToward(u, dt, u.x, u.z);
  if (api.now < u.stateUntil) return;
  d.plan = null;
  if (api.hop(u, plan.to, { maxHeight: TUNE.maxRise + 1, durationMs: plan.ms, onLand: landed })) {
    api.custom(u, 'jump');
  } else {
    d.jumpAt = api.now + 1500;
    api.setState(u, UNIT_STATE.IDLE);
  }
}

/** The halo was hit in flight: drop out of the arc (falling pose), then STAGGER where it hits the ground. */
function fallOut(u, api) {
  api.stopMotion(u);
  let vx = u.vx * 0.45, vz = u.vz * 0.45, vy = Math.min(2, u.vy), t = 0;
  api.setState(u, UNIT_STATE.SPECIAL2);
  api.custom(u, 'thruster');
  u.motion = {
    kind: 'fallout',
    step(unit, dt) {
      t += dt;
      vy = Math.max(-30, vy - 26 * dt);
      let x = unit.x + vx * dt, z = unit.z + vz * dt, y = unit.y + vy * dt, down = false;
      if (api.solid(x, unit.y + 0.6, z) || api.solid(x, unit.y + 1.8, z)) { x = unit.x; z = unit.z; vx = vz = 0; }
      if (vy < 0 && api.solid(x, y, z)) { y = Math.floor(y) + 1; down = !api.solid(x, y, z); }
      unit.vx = (x - unit.x) / dt; unit.vy = (y - unit.y) / dt; unit.vz = (z - unit.z) / dt;
      unit.x = x; unit.y = y; unit.z = z;
      return down || t > 5;
    },
    onLand(unit) {
      // Came down on a wall top: slide off it, back the way it came first.
      if (wallAt(api, unit.x, unit.z)) {
        const back = unit.yaw;
        search: for (let r = 1; r <= 3; r++) {
          for (let k = 0; k < 8; k++) {
            const a = back + k * Math.PI / 4, x = unit.x + Math.sin(a) * r, z = unit.z + Math.cos(a) * r;
            if (wallAt(api, x, z)) continue;
            const y = floorAt(api, x, z, unit.y - 2);
            if (y === null) continue;
            unit.x = x; unit.y = y; unit.z = z;
            break search;
          }
        }
      }
      api.setState(unit, UNIT_STATE.STAGGER, TUNE.crashStunMs);
      api.custom(unit, 'crash');
      unit.hp = Math.max(1, unit.hp - TUNE.crashDamage);
      unit.data.jumpAt = api.now + TUNE.crashCooldownMs;
      unit.data.burst = null;
    },
  };
}

/** One swing's worth of damage to the wall in front, shown as an arc bolt into it. */
function breach(u, api, wall) {
  api.damageStructure(wall, u.def.wallDps * WALL_SWING_MS / 1000, u);
  api.setState(u, UNIT_STATE.ATTACK, WALL_SWING_MS);
  const dx = -Math.sin(u.yaw), dz = -Math.cos(u.yaw);
  let k = 0.3;
  while (k < 3 && !wallAt(api, u.x + dx * k, u.z + dz * k)) k += 0.15;
  const to = [u.x + dx * k, u.y + 1.25, u.z + dz * k];
  api.aim(u, to[0], u.y + 1.6, to[2]);
  const from = k > 1.25 ? muzzleOf(u, api) : api.localToWorld(u, [0.14, 1.3, -Math.max(0, k - 0.15)]);
  api.fx('shot', u.n, ...from.map(round2), ...to.map(round2), 'arc');
}

/** Arc carbine. Returns true while the unit stands and fires. */
function carbine(u, api, dt, enemy) {
  const d = u.data, now = api.now, b = d.burst;
  if (b) {
    if (!enemy || now > b.giveUpAt) { d.burst = null; d.fireAt = now + 600; return false; }
    api.face(u, enemy.x, enemy.z, 9, dt);
    api.moveToward(u, dt, u.x, u.z);
    if (now < b.nextAt) return true;
    b.nextAt = now + TUNE.gapMs;
    api.hitscan(u, { from: muzzleOf(u, api), to: [enemy.x, enemy.y + aimY(enemy), enemy.z],
      damage: TUNE.damage, spread: TUNE.spread, style: 'arc', range: TUNE.range + 15 });
    if (--b.left <= 0) {
      d.burst = null;
      d.fireAt = now + TUNE.cooldownMs + api.rand() * 600;
      api.setState(u, UNIT_STATE.ATTACK, 250);
    }
    return true;
  }
  if (!enemy || now < (d.fireAt ?? 0) || Math.hypot(enemy.x - u.x, enemy.z - u.z) > TUNE.range) return false;
  d.burst = { left: TUNE.burst, nextAt: now + TUNE.aimMs, giveUpAt: now + TUNE.aimMs + 2000 };
  api.setState(u, UNIT_STATE.ATTACK, TUNE.aimMs + TUNE.burst * TUNE.gapMs + 250);
  return true;
}

export default {
  spawn(u, api) {
    // A first beat on foot, so it is seen walking before it is seen jumping.
    u.data.jumpAt = api.now + 1200;
  },

  update(u, api, dt) {
    const d = u.data, now = api.now;
    if (api.staggered(u, dt)) { d.plan = null; d.burst = null; return; }
    if (d.plan) { spool(u, api, dt); return; }
    const enemy = api.findEnemy(u, { range: TUNE.sight, los: true });
    u.target = enemy?.id ?? null;
    if (enemy) api.aim(u, enemy.x, enemy.y + aimY(enemy), enemy.z);
    if (now < (d.landUntil ?? 0)) {
      if (enemy) api.face(u, enemy.x, enemy.z, 6, dt);
      api.moveToward(u, dt, u.x, u.z);
      return;
    }
    if (carbine(u, api, dt, enemy)) return;

    const move = api.advance(u, dt);
    const wall = move.status === 'blocked' ? move.structure : null;
    if (!api.partLost(u, 'halo') && now >= (d.jumpAt ?? 0) && now >= (d.scanAt ?? 0)) {
      d.scanAt = now + 300;
      if (wall || api.structureAhead(u, TUNE.trigger)) {
        const plan = planHop(u, api);
        if (plan) {
          d.plan = plan;
          api.setState(u, UNIT_STATE.WINDUP, TUNE.spoolMs);
          api.telegraph(plan.to[0], plan.to[1], plan.to[2], TUNE.ring, TUNE.spoolMs + plan.ms, 'core');
          return;
        }
        d.scanAt = now + 900;
      }
    }
    if (wall) {
      if (now >= (d.wallAt ?? 0)) {
        d.wallAt = now + WALL_SWING_MS;
        breach(u, api, wall);
      }
      return;
    }
    if (u.stateUntil > now) return;
    const want = move.status === 'arrived' ? UNIT_STATE.IDLE : UNIT_STATE.MOVE;
    if (u.state !== want) api.setState(u, want);
  },

  whileMotion(u, api) {
    if (u.motion?.kind !== 'hop') return;
    const enemy = api.findEnemy(u, { range: TUNE.sight, los: true });
    if (enemy) api.aim(u, enemy.x, enemy.y + aimY(enemy), enemy.z);
  },

  onDamage(u, hit, api) {
    if (hit.zone === 'halo' && hit.amount >= TUNE.haloJolt && !api.partLost(u, 'halo')) {
      if (u.motion?.kind === 'hop') fallOut(u, api);
      else if (u.data.plan && u.state === UNIT_STATE.WINDUP) {
        u.data.plan = null;
        u.data.jumpAt = api.now + 3500;
        api.stagger(u, TUNE.spoolStaggerMs);
        api.custom(u, 'thruster');
      }
    }
    return hit.amount;
  },

  onLethal(u, _hit, api) {
    // Shot dead in the air: the body comes down burning instead of hanging there.
    const kind = u.motion?.kind;
    if (kind !== 'hop' && kind !== 'fallout') return false;
    u.motion = null;
    return api.crash(u, { damage: 25, radius: 2.5, structureDamage: 0, style: 'shell' });
  },

  onPartDestroyed(u, zoneId, api) {
    api.custom(u, 'part', zoneId);
    if (zoneId !== 'halo') return;
    u.data.plan = null;
    u.def = walkerDef(u.def);
    api.custom(u, 'thruster');
    if (u.motion?.kind === 'hop') fallOut(u, api);
    else if (!u.motion) api.stagger(u, TUNE.breakStaggerMs);
  },

  onDeath() {},
};
