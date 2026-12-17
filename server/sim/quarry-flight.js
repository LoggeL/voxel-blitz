// QV-6 QUARRY. Only the server can give the player a block. Once released,
// the payload and Chaos tier travel with the shot, independent of the next
// weapon, kit or upgrade. Both modes stop on first contact, without splash.
import { chaosLevel } from '../../shared/chaos.js';
import { combatDamage } from '../../shared/combat-balance.js';
import { WEAPONS } from '../../shared/combatmath.js';
import { rayPlayerHitboxes } from '../../shared/player-hitboxes.js';
import { canQuarryBlock, quarryLaunch, quarryProfile, stepQuarry, sweepQuarryWall } from '../../shared/quarry-rules.js';
import { raycastVoxels } from '../../shared/raycast.js';
import { infantryDamageClass } from '../../shared/vehicle-armor.js';
import { AIR, BLOCK_HP } from '../../shared/world/blocks.js';
import { evHit, evProjectileExplode, evProjectileLaunch, hitFrom } from '../protocol/events.js';
import { markLaunched } from './player.js';
import { occupantDamageScale, occupantHitPose } from './vehicle-damage.js';
import { impactAt, raySolid } from './voxel-damage.js';

export function launchQuarry(system, player, ctx, dir, block) {
  if (!dir || !system._hasRoom() || (block !== AIR && !canQuarryBlock(block))) return null;
  const x = player.eyeX ?? player.x, y = player.eyeY, z = player.eyeZ ?? player.z;
  const chaos = chaosLevel(player, 'quarry');
  const launch = quarryLaunch({ x, y, z, dir, block, chaos });
  if (!launch || ![launch.vx, launch.vy, launch.vz].every(Number.isFinite)) return null;
  const id = `q${system._nextId++}`;
  const p = {
    ...launch, id, type: 'quarry', ownerId: String(player.id), owner: player,
    vehicleId: player.vehicleId ?? null, from: hitFrom(x, z),
    launchedAt: ctx.now, explodeAt: ctx.now + launch.lifetimeMs,
  };
  system.active.set(id, p);
  ctx.pushEvent({ ...evProjectileLaunch(p.ownerId, id, p.type, [x, y, z],
    [p.vx, p.vy, p.vz], p.lifetimeMs), block, chaos });
  return p;
}

function finish(system, p, ctx, point, normal, expired) {
  if (!system.active.delete(p.id)) return false;
  [p.x, p.y, p.z] = point;
  const event = evProjectileExplode(p.ownerId, p.id, p.type, point, 0);
  event.block = p.block;
  event.chaos = p.chaos;
  if (expired) event.expired = true;
  if (normal && Math.hypot(...normal) > 0) event.n = normal.map(n => Math.round(n * 1000) / 1000);
  ctx.pushEvent(event);
  return true;
}

export function expireQuarry(system, p, ctx) {
  return finish(system, p, ctx, [p.x, p.y, p.z], null, true);
}

function hitBody(p, ctx, victim, start, dir, point, rules, distance, zone) {
  if (victim.spawnProtectedUntil > ctx.now) return;
  // A glancing touch by the outer edge (or an empty pressure ring) is a
  // body hit. Only the core's centre line through the helmet gets a bonus.
  const straight = p.block && rayPlayerHitboxes(start, dir, occupantHitPose(victim), distance + 0.8);
  const hs = straight?.zone === 'head' && !raycastVoxels(raySolid(ctx), ...start, dir.x, dir.y, dir.z, straight.t);
  const damage = combatDamage(rules.damage * (hs ? WEAPONS.quarry.headMult : 1) * occupantDamageScale(victim));
  // An Invasion unit takes the hit on the zone touched, with the weapon's class (armour applies).
  if (victim.unitBody) victim.markHit(zone ?? null, point, infantryDamageClass(WEAPONS.quarry));
  const lethal = victim.takeDamage(damage, hs, p.owner, 'quarry');
  if (victim.lastDamage?.cancelled) return;
  if (!victim.objective && !victim.vehicleId && !victim.npcVehicle) {
    markLaunched(victim);
    victim.vx += dir.x * rules.knockback;
    victim.vy += dir.y * rules.knockback + rules.lift;
    victim.vz += dir.z * rules.knockback;
  }
  ctx.pushEvent({ ...evHit(p.ownerId, victim.id, damage, hs, point, victim.lastDamage), w: 'quarry', from: p.from });
  if (lethal) ctx.killPlayer(victim, p.owner, 'quarry', hs, null);
}

/** Resolve one arc chord. The earliest obstruction gates all further queries. */
function sweep(system, p, ctx, from, solidAt) {
  const dx = p.x - from.x, dy = p.y - from.y, dz = p.z - from.z;
  const length = Math.hypot(dx, dy, dz);
  if (!(length > 0)) return false;
  const start = [from.x, from.y, from.z], dir = [dx / length, dy / length, dz / length];
  const wall = sweepQuarryWall(solidAt, start, dir, length, p.radius);
  const limit = wall?.t ?? length;
  let hull = ctx.vehicles?.projectileHit?.(start, dir, limit + p.radius, p.vehicleId);
  let hullT = hull ? Math.max(0, hull.distance - p.radius) : Infinity;
  const body = system._sweepVictim(from, p, p.radius, ctx, p, true);
  const bodyT = body ? body.t * length : Infinity;
  // Open cabs use coarse hull boxes containing their exposed crew. As with
  // LONGARC, only an occupant of this very hull can take its place.
  if (hull?.open && hullT < bodyT && hullT <= limit && Number.isFinite(hull.exit)) {
    // The seat can lie beyond this substep. Keep its extra sightline clear
    // too, so a partition inside the open boxes still screens the crew.
    const cover = wall ?? sweepQuarryWall(solidAt, start, dir, hull.exit, p.radius);
    const exit = Math.min(hull.exit, cover?.t ?? Infinity);
    const end = { x: from.x + dir[0] * exit, y: from.y + dir[1] * exit, z: from.z + dir[2] * exit };
    const crew = system._sweepVictim(from, end, p.radius, ctx, p, true);
    if (crew?.victim.vehicleId === hull.id) {
      // Allow entry, then let the ordinary sweep reach the seat in its own
      // time. A core can still fall short or the occupant can move away.
      hull = null;
      hullT = Infinity;
    }
  }
  const vector = { x: dir[0], y: dir[1], z: dir[2] };
  const mine = system.nearestClaymore(start, vector, Math.min(limit, hullT, bodyT), 0, p.radius);
  if (!mine && !wall && !hull && !body) return false;
  if (mine) {
    finish(system, p, ctx, start.map((v, i) => v + mine.t * dir[i]), null, false);
    system.shootMine(mine.mine, p.ownerId, ctx);
    return true;
  }
  const rules = quarryProfile(p.block, p.chaos);
  if (wall && limit <= bodyT && limit <= hullT) {
    const { point, hit } = wall;
    finish(system, p, ctx, point, [hit.nx, hit.ny, hit.nz], false);
    const type = ctx.getBlock(hit.x, hit.y, hit.z);
    if (hit.y > 0 && BLOCK_HP[type] && rules.blockDamage > 0) {
      ctx.damageBlock?.(hit.x, hit.y, hit.z, type, rules.blockDamage, p.ownerId,
        impactAt(hit, point, dir, type));
    }
    // Test the struck cell's centre for Conquest supports. A surface point
    // on a shared face could otherwise give credit for an adjacent cell.
    if (p.block) ctx.onBlast?.([hit.x + 0.5, hit.y + 0.5, hit.z + 0.5],
      { key: 'quarry', ownerId: p.ownerId, radius: 0 });
  } else if (hull && hullT <= bodyT) {
    finish(system, p, ctx, hull.point, hull.normal, false);
    if (!hull.wreck && rules.hullDamage > 0) {
      ctx.vehicles.damage(hull.id, rules.hullDamage, p.owner,
        { cls: infantryDamageClass(WEAPONS.quarry), weapon: 'quarry', point: hull.point, dir });
    }
  } else {
    const point = [body.x, body.y, body.z];
    finish(system, p, ctx, point, null, false);
    hitBody(p, ctx, body.victim, start, vector, point, rules, bodyT, body.zone);
  }
  return true;
}

export function flyQuarry(system, p, stepSeconds, substeps, ctx) {
  // The room advances its clock before movement. Sweep the portion of the
  // final tick *before* expiry, even if the tick ends just after the deadline.
  const remaining = (p.explodeAt - ctx.now) / 1000 + stepSeconds * substeps;
  if (remaining <= 0 || ctx.canAffectWorld?.() === false) return expireQuarry(system, p, ctx);
  const solidAt = raySolid(ctx);
  for (let i = 0; i < substeps && i * stepSeconds < remaining; i++) {
    const from = { x: p.x, y: p.y, z: p.z };
    stepQuarry(p, Math.min(stepSeconds, remaining - i * stepSeconds));
    if (sweep(system, p, ctx, from, solidAt)) return true;
  }
  // Fractional tick periods can leave the clock a few ulps shy of expiry.
  return p.explodeAt - ctx.now <= 1e-6 ? expireQuarry(system, p, ctx) : false;
}
