// Damage of the support calls. Only Choir units are hurt (no friendly fire, no
// structure damage): every hit goes through the unit damage pipeline and every
// kill through engine.killPlayer, credited to the soldier who called.
import { combatDamage } from '../../../../../shared/combat-balance.js';
import { nearestCombatPoint } from '../../../../../shared/player-hitboxes.js';
import { raycastVoxels } from '../../../../../shared/raycast.js';
import { evHit, hitFrom } from '../../../../protocol/events.js';

export const round2 = n => Math.round(n * 100) / 100;

/** Feet level of the floor at or below y in that column (above it when y is buried). */
export function groundUnder(api, x, y, z) {
  let by = Math.floor(y + 0.01);
  while (by < 95 && api.solid(x, by, z)) by++;
  while (by > 0 && !api.solid(x, by - 1, z)) by--;
  return by;
}

/** The calling soldier while he is still in the match, else null (nobody is credited). */
export function callerOf(call, { engine }) {
  const id = call.by?.id;
  return id == null ? null : engine.entities.get(String(id)) ?? null;
}

/** One hit on a unit. `amount` is before the global combat scale. Returns true when it killed. */
export function hurtUnit(ctx, u, amount, owner, key, { cls = 'explosive', zone = null, point = null, from = null } = {}) {
  if (!u.alive || !(amount > 0)) return false;
  const body = u.body, engine = ctx.engine, value = combatDamage(amount);
  body.markHit(zone, point, cls);
  const lethal = body.takeDamage(value, false, owner, key);
  const event = evHit(owner ? String(owner.id) : '', u.id, value, false,
    point ?? [u.x, u.y + u.def.height * 0.6, u.z], body.lastDamage);
  if (from) event.from = hitFrom(from[0], from[2]);
  engine.tickEvents.push(event);
  // The kill feed names weapons by key, and `lance` is the VOLTLANCE rifle.
  if (lethal) engine.killPlayer(body, owner, key === 'lance' ? 'orbital' : key, false);
  return lethal;
}

let serial = 0;

/** The crater: the engine's own blast without its damage, leaving defender structures' cells alone. */
function crater(ctx, owner, x, y, z, radius, blocks, key) {
  const { engine, policy } = ctx;
  const base = ctx.units.blastContext();
  if (typeof base?.destroyBlock !== 'function') return;
  const scoped = Object.create(base);
  const destroy = base.destroyBlock;
  scoped.destroyBlock = (bx, by, bz, cause) => (policy.structures.atCell(bx, by, bz) ? false : destroy.call(base, bx, by, bz, cause));
  const id = `support${++serial}`;
  const projectile = { id, type: 'rocket', eventType: 'choir', weaponKey: key, child: true,
    owner, ownerId: owner ? String(owner.id) : '', x, y, z, vx: 0, vy: 0, vz: 0, chaosLevel: 0,
    blastRules: { damage: 0, damageRadius: radius, damageFalloffExponent: 1, terrainRadius: radius, terrainPower: 90,
      maxDestroyedBlocks: blocks, knockback: 0, selfDamage: 0, selfKnockback: 0 } };
  engine.projectiles.active.set(id, projectile);
  engine.projectiles.explode(projectile, scoped);
}

/**
 * An explosion against the Choir at (x, y, z). With `los` a unit behind cover
 * is safe; without it (the lance comes from above) reach is horizontal.
 * Damage falls off from `damage` at the centre to `minShare` of it at the rim.
 * Returns the number of kills.
 */
export function blast(ctx, owner, x, y, z, { radius, damage, key, style, falloff = 1.1, minShare = 0, los = true, terrain = 0, blocks = 24 }) {
  const { engine } = ctx;
  let kills = 0;
  for (const u of ctx.units.list()) {
    if (!u.alive) continue;
    const slack = radius + (u.def.span ?? u.def.radius) + 6;
    if ((u.x - x) ** 2 + (u.z - z) ** 2 > slack * slack) continue;
    const contact = nearestCombatPoint([x, y, z], u.body);
    const p = contact?.point ?? [u.x, u.y + u.def.height / 2, u.z];
    const dx = p[0] - x, dy = p[1] - y, dz = p[2] - z;
    const d = los ? Math.hypot(dx, dy, dz) : Math.hypot(dx, dz);
    if (d >= radius) continue;
    if (los && d > 0.6 && raycastVoxels(engine.solidAt, x, y, z, dx / d, dy / d, dz / d, d - 0.35)) continue;
    const share = Math.max(minShare, Math.pow(1 - d / radius, falloff));
    if (hurtUnit(ctx, u, damage * share, owner, key,
      los ? { zone: contact?.zone ?? null, point: [x, y, z], from: [x, y, z] } : { from: [x, y, z] })) kills++;
  }
  if (terrain > 0) crater(ctx, owner, x, y, z, terrain, blocks, key);
  ctx.fx('boom', round2(x), round2(y), round2(z), radius, style);
  return kills;
}
