// The stock Iron Choir behavior. A unit's own file either calls
// defaultBehavior({...}) with its numbers or replaces it with its own logic.
//
// options:
//   sight        acquisition range (m)
//   chase        ground units leave the path for an enemy this close (m)
//   hold         ranged units stop advancing with an enemy this close (m)
//   orbit        flyers circle their target or the post at this radius (m)
//   melee        { damage, range, windupMs, cooldownMs, knockback }
//   ranged       { range, damage, intervalMs, burst, burstGapMs, spread, style, muzzle: [x,y,z] local }
//   lob          { range, minRange, damage, radius, structureDamage, flightMs, everyMs, salvo, style }
//   missile      { range, damage, radius, structureDamage, speed, homing, everyMs, style }
//   explode      { range, damage, radius, structureDamage, fuseMs } (the unit detonates itself)
//   spawner      { type, count, everyMs, max }
// Blocked by a wall, a unit uses the first of these it has before it starts hitting the wall:
//   climb        { maxHeight, speed }            api.tryClimb
//   leap         { maxHeight, range, cooldownMs } api.leapOver
//   hop          { maxHeight, range, cooldownMs, unless: zoneId } api.hopOver (not once `unless` is destroyed)
// Large units:
//   crush        { structureDps, reach }         api.crush every update
//   push         true                            api.pushOut every update
// A staggered unit does nothing until the stagger ends.
import { UNIT_STATE } from '../../../../../../shared/invasion/wire.js';

const WALL_SWING_MS = 500;
const aimY = target => (target.kind === 'vehicle' ? 1.4 : 1.1);
const flat = (u, t) => Math.hypot(t.x - u.x, t.z - u.z);

function muzzleOf(u, api, muzzle) {
  return muzzle ? api.localToWorld(u, muzzle) : [u.x, u.y + u.def.height * 0.75, u.z];
}

/** Fire whatever ranged weapons are due at `enemy`. */
function shoot(u, api, o, enemy, dist) {
  const d = u.data, now = api.now;
  const r = o.ranged;
  if (r && dist <= r.range) {
    if (!(d.burstLeft > 0) && now >= (d.fireAt ?? 0)) {
      d.burstLeft = r.burst ?? 1;
      d.fireAt = now + (r.intervalMs ?? 1500);
      d.shotAt = now;
    }
    if (d.burstLeft > 0 && now >= (d.shotAt ?? 0)) {
      d.burstLeft--;
      d.shotAt = now + (r.burstGapMs ?? 120);
      api.hitscan(u, { from: muzzleOf(u, api, r.muzzle), to: [enemy.x, enemy.y + aimY(enemy), enemy.z],
        damage: r.damage, spread: r.spread ?? 0.03, style: r.style ?? 'bolt', range: r.range + 20 });
    }
  }
  const l = o.lob;
  if (l && dist <= l.range && dist >= (l.minRange ?? 0) && now >= (d.lobAt ?? now + (l.everyMs ?? 4000) * 0.4)) {
    d.lobAt = now + (l.everyMs ?? 4000);
    for (let i = 0, n = l.salvo ?? 1; i < n; i++) {
      const spread = i ? l.radius : 0, angle = api.rand() * Math.PI * 2;
      const x = enemy.x + Math.cos(angle) * spread, z = enemy.z + Math.sin(angle) * spread;
      api.lob(u, { to: [x, enemy.y, z], flightMs: (l.flightMs ?? 2000) + i * 250, damage: l.damage, radius: l.radius,
        structureDamage: l.structureDamage, style: l.style ?? 'mortar' });
    }
  }
  if (l && d.lobAt === undefined) d.lobAt = now + (l.everyMs ?? 4000) * 0.4;
  const m = o.missile;
  if (m && dist <= m.range && now >= (d.missileAt ?? 0)) {
    d.missileAt = now + (m.everyMs ?? 4000);
    api.missile(u, { target: enemy, speed: m.speed, damage: m.damage, radius: m.radius, structureDamage: m.structureDamage,
      homing: m.homing ?? 0, style: m.style ?? 'rocket' });
  }
}

function getOver(u, api, o, structure) {
  const d = u.data, now = api.now;
  if (now < (d.overAt ?? 0)) return false;
  if (o.climb && api.tryClimb(u, o.climb)) return true;
  const jump = o.leap ?? o.hop;
  if (!jump || !structure) { d.overAt = now + 400; return false; }
  const done = o.leap ? api.leapOver(u, o.leap) : !(o.hop.unless && api.partLost(u, o.hop.unless)) && api.hopOver(u, o.hop);
  d.overAt = now + (done ? jump.cooldownMs ?? 4000 : 700);
  return done;
}

function spawnMinions(u, api, o) {
  const s = o.spawner, d = u.data, now = api.now;
  if (!s) return;
  d.spawnAt ??= now + s.everyMs * 0.5;
  if (now < d.spawnAt || (d.spawned ?? 0) >= s.max) return;
  d.spawnAt = now + s.everyMs;
  for (let i = 0; i < s.count; i++) {
    const angle = api.rand() * Math.PI * 2, r = u.def.radius + 1.5;
    const x = u.x + Math.cos(angle) * r, z = u.z + Math.sin(angle) * r;
    const y = u.def.nav === 'air' ? api.groundY(x, z) : u.y;
    if (api.spawn(s.type, x, y, z)) d.spawned = (d.spawned ?? 0) + 1;
  }
  api.custom(u, 'spawn', s.type);
}

function airUpdate(u, api, dt, o) {
  const goal = api.objective();
  const enemy = api.findEnemy(u, { range: o.sight, los: true });
  u.target = enemy?.id ?? null;
  const centre = enemy ?? goal;
  const radius = o.orbit ?? 14, angle = api.now / 4500 + u.n;
  const x = centre.x + Math.cos(angle) * radius, z = centre.z + Math.sin(angle) * radius;
  u.data.floor ??= api.groundY(u.x, u.z);
  if ((u.data.floorAt ?? 0) <= api.now) { u.data.floor = api.groundY(u.x, u.z); u.data.floorAt = api.now + 400; }
  api.fly(u, dt, { x, y: Math.max(u.data.floor, goal.y) + u.def.flyHeight, z, speed: u.def.speed });
  if (enemy) {
    api.aim(u, enemy.x, enemy.y + aimY(enemy), enemy.z);
    shoot(u, api, o, enemy, Math.hypot(enemy.x - u.x, enemy.y - u.y, enemy.z - u.z));
  }
  spawnMinions(u, api, o);
  if (u.state !== UNIT_STATE.MOVE) api.setState(u, UNIT_STATE.MOVE);
}

function groundUpdate(u, api, dt, o) {
  const d = u.data, now = api.now;
  if (d.fuseAt) {
    if (now < d.fuseAt) return;
    const e = o.explode;
    api.explode(u.x, u.y + u.def.height * 0.5, u.z, { radius: e.radius, damage: e.damage, structureDamage: e.structureDamage ?? 0, style: 'shell', owner: u });
    api.kill(u);
    return;
  }
  if (u.state === UNIT_STATE.WINDUP && d.strike) {
    api.face(u, d.strike.x, d.strike.z, 10, dt);
    if (now < u.stateUntil) return;
    api.melee(u, d.strike, { damage: o.melee.damage, range: o.melee.range + 0.6, knockback: o.melee.knockback ?? 6 });
    d.strike = null;
    api.setState(u, UNIT_STATE.ATTACK, 400);
    return;
  }
  const enemy = api.findEnemy(u, { range: o.sight, los: true });
  u.target = enemy?.id ?? null;
  spawnMinions(u, api, o);
  if (enemy) {
    const dist = flat(u, enemy);
    api.aim(u, enemy.x, enemy.y + aimY(enemy), enemy.z);
    if (o.explode && dist <= o.explode.range + u.def.radius) {
      d.fuseAt = now + (o.explode.fuseMs ?? 600);
      api.setState(u, UNIT_STATE.SPECIAL, o.explode.fuseMs ?? 600);
      return;
    }
    if (o.melee) {
      const reach = u.def.radius + o.melee.range + (enemy.kind === 'vehicle' ? 2 : 0);
      if (dist <= reach && Math.abs(enemy.y - u.y) <= u.def.height + 1) {
        api.face(u, enemy.x, enemy.z, 10, dt);
        api.moveToward(u, dt, u.x, u.z);
        if (now >= (d.meleeAt ?? 0)) {
          d.meleeAt = now + o.melee.cooldownMs;
          d.strike = enemy;
          api.setState(u, UNIT_STATE.WINDUP, o.melee.windupMs);
        }
        return;
      }
    }
    shoot(u, api, o, enemy, dist);
    if (o.hold && dist <= o.hold) {
      api.face(u, enemy.x, enemy.z, 8, dt);
      api.moveToward(u, dt, u.x, u.z);
      if (u.state !== UNIT_STATE.ATTACK) api.setState(u, UNIT_STATE.ATTACK);
      return;
    }
    if (o.chase && dist <= o.chase && Math.abs(enemy.y - u.y) < 4) {
      if (api.moveToward(u, dt, enemy.x, enemy.z)) {
        if (u.state !== UNIT_STATE.MOVE) api.setState(u, UNIT_STATE.MOVE);
        return;
      }
    }
  }
  const move = api.advance(u, dt);
  if (move.status === 'blocked' && (o.climb || o.leap || o.hop) && getOver(u, api, o, move.structure)) return;
  if (move.status === 'blocked' && move.structure) {
    if (o.explode) {
      d.fuseAt = now + (o.explode.fuseMs ?? 600);
      api.setState(u, UNIT_STATE.SPECIAL, o.explode.fuseMs ?? 600);
      return;
    }
    if (now >= (d.wallAt ?? 0)) {
      d.wallAt = now + WALL_SWING_MS;
      api.damageStructure(move.structure, u.def.wallDps * WALL_SWING_MS / 1000, u);
      api.setState(u, UNIT_STATE.ATTACK, WALL_SWING_MS);
    }
    return;
  }
  if (u.stateUntil > now) return;
  const want = move.status === 'arrived' ? UNIT_STATE.IDLE : UNIT_STATE.MOVE;
  if (u.state !== want) api.setState(u, want);
}

export function defaultBehavior(options = {}) {
  const o = { sight: 40, ...options };
  return {
    options: o,
    spawn() {},
    update(u, api, dt) {
      if (api.staggered(u, dt)) return;
      if (o.crush) api.crush(u, dt, o.crush);
      if (o.push) api.pushOut(u);
      if (u.def.nav === 'air') airUpdate(u, api, dt, o);
      else groundUpdate(u, api, dt, o);
    },
    onDamage(_u, hit) { return hit.amount; },
    onPartDestroyed(u, zoneId, api) {
      api.custom(u, 'part', zoneId);
    },
    onDeath() {},
  };
}

export default defaultBehavior();
