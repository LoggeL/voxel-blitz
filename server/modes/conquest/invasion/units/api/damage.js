// Direct damage: bullets, blades, hulls, stomps, and what giants do to walls and terrain.
import { combatDamage } from '../../../../../../shared/combat-balance.js';
import { raycastVoxels } from '../../../../../../shared/raycast.js';
import { vehicleDef } from '../../../../../../shared/vehicle-defs.js';
import { destroyBlockDirect } from '../../../../../sim/combat.js';
import { markLaunched } from '../../../../../sim/player.js';
import { rayPlayerHitboxes, nearestCombatPoint } from '../../../../../../shared/player-hitboxes.js';
import { AIR, BEDROCK, BLOCK_HARDNESS, DIRT, GRASS, SAND } from '../../../../../../shared/world/blocks.js';
import { evHit, hitFrom } from '../../../../../protocol/events.js';
import { applyNearMisses, collectNearMisses } from '../../../../../sim/suppression.js';
import { occupantHitPose, occupantShielded } from '../../../../../sim/vehicle-damage.js';
import { round2 } from '../util.js';

/** Blocks a large unit walks through: glass, leaves, planks, crates. Never the ground itself. */
const SOFT_HARDNESS = 35;
const soft = id => BLOCK_HARDNESS[id] <= SOFT_HARDNESS && id !== AIR && id !== GRASS && id !== DIRT && id !== SAND;
/**
 * Choir small arms against a hull. Class 'mg' does nothing to heavy plating (x0) and next to nothing to medium
 * (x0.1), which made a tank immune to a whole firing line: there a bolt counts as 'he' (heavy x0.35) or 'hmg'
 * (medium x0.3). One shooter still barely scratches a tank, a dozen wear it down. Jeeps and aircraft keep 'mg'.
 */
const BOLT_CLASS = Object.freeze({ heavy: 'he', medium: 'hmg' });
const boltClass = (hull, cls) => (cls === 'mg' ? BOLT_CLASS[vehicleDef(hull)?.armor] ?? cls : cls);
/**
 * Claws, jaws and blades against heavy plating: the blow lands low on the hull next to the attacker (a tank's
 * tracks or tub, shared/tank-armor.js, so a swarm can wear its running gear down) and counts `HEAVY_MELEE` times.
 */
const HEAVY_MELEE = 1.25;

export function installDamage(kit) {
  const { system, policy, engine, api, structures, alive } = kit;

  const weaponKey = style => `choir_${style}`;

  /** A hit on a soldier body: damage, hit event with its direction, and the kill. */
  function hurtSoldier(u, p, damage, key, point) {
    // An inflatable: true, so that nobody goes on to throw what has just flown off by itself.
    if (p.decoy) { p.puncture(u, damage >= 40 ? 3 : 1); return true; }
    const amount = combatDamage(damage);
    const lethal = p.takeDamage(amount, false, u.body, key);
    const event = evHit(u.id, p.id, amount, false, point, p.lastDamage);
    event.from = hitFrom(u.x, u.z);
    engine.tickEvents.push(event);
    if (lethal) engine.killPlayer(p, u.body, key, false);
    return lethal;
  }

  function blastUnits(x, y, z, radius, amount, owner, credit, key) {
    const source = owner?.unit ?? owner;
    // `key` is what the kill feed shows, and may be the weapon that set this off; the hit remembers it was a machine's blast.
    const cause = source?.def && !key.startsWith('choir_') ? 'choir_core' : key;
    for (const o of system.grid.query(x, z, radius)) {
      if (!o.alive || o === source) continue;
      const contact = nearestCombatPoint([x, y, z], o.body);
      const at = contact?.point ?? [o.x, o.y + o.def.height / 2, o.z];
      const d = Math.hypot(at[0] - x, at[1] - y, at[2] - z);
      if (d >= radius) continue;
      o.body.markHit(contact?.zone ?? null, [x, y, z], 'explosive', null, cause);
      if (o.body.takeDamage(amount * (1 - 0.6 * d / radius), false, credit, key)) engine.killPlayer(o.body, credit, key, false);
    }
  }

  function throwSoldier(p, dx, dz, speed, up) {
    if (p.decoy || p.vehicleId || p.state !== 'alive') return;
    markLaunched(p);
    const d = Math.hypot(dx, dz) || 1;
    p.vx += dx / d * speed; p.vz += dz / d * speed; p.vy += up;
  }

  const pushedAt = new WeakMap();

  Object.assign(kit, { weaponKey, hurtSoldier, blastUnits, throwSoldier, boltClass });

  Object.assign(api, {
    /** One bullet or bolt from the unit: soldiers, then hulls, then walls. Returns { end, victim }. */
    hitscan(u, { from = null, to, damage = 10, spread = 0, style = 'bolt', range = 120, suppress = false }) {
      const o = from ?? [u.x, u.y + u.def.height * 0.75, u.z];
      let dx = to[0] - o[0], dy = to[1] - o[1], dz = to[2] - o[2];
      let d = Math.hypot(dx, dy, dz) || 1;
      dx /= d; dy /= d; dz /= d;
      if (spread > 0) {
        dx += (system.rand() * 2 - 1) * spread; dy += (system.rand() * 2 - 1) * spread; dz += (system.rand() * 2 - 1) * spread;
        const n = Math.hypot(dx, dy, dz); dx /= n; dy /= n; dz /= n;
      }
      const reach = Math.min(range, d + 40);
      const wall = raycastVoxels(engine.solidAt, o[0], o[1], o[2], dx, dy, dz, reach);
      let wallT = wall ? wall.t : reach;
      const hall = kit.hall(o[0], o[1], o[2], o[0] + dx * wallT, o[1] + dy * wallT, o[2] + dz * wallT);
      if (hall !== null) wallT *= hall;
      const hull = engine.vehicles?.rayHit?.(o, [dx, dy, dz], wallT, null) ?? null;
      const limit = hull ? Math.max(hull.distance, Math.min(hull.exit ?? hull.distance, wallT)) : wallT;
      let victim = null, t = limit;
      for (const p of engine.entities.values()) {
        if (p.state !== 'alive' || occupantShielded(p) || !policy.canDamage(u.body, p)) continue;
        const cx = p.x - o[0], cy = p.y + 1 - o[1], cz = p.z - o[2], along = cx * dx + cy * dy + cz * dz;
        if (along < -2.5 || along > t + 2.5 || cx * cx + cy * cy + cz * cz - along * along > 6.25) continue;
        const hit = rayPlayerHitboxes(o, { x: dx, y: dy, z: dz }, occupantHitPose(p), t, { preferCore: true });
        if (hit && hit.t < t && (!hull || hit.t <= hull.distance || p.vehicleId === hull.id)) { t = hit.t; victim = p; }
      }
      for (const b of system.bait) {
        const k = b.state === 'alive' ? b.ray(o, dx, dy, dz, Math.min(t, hull ? hull.distance : t)) : -1;
        if (k >= 0) { t = k; victim = b; }
      }
      const at = k => [o[0] + dx * k, o[1] + dy * k, o[2] + dz * k];
      let end;
      if (victim) {
        end = at(t);
        hurtSoldier(u, victim, damage, weaponKey(style), end);
      } else if (hull && hull.vehicle.team === 'alpha') {
        end = at(hull.distance);
        engine.vehicles.damage(hull.id, damage, u.body, { cls: boltClass(hull.vehicle, 'mg'), point: end });
      } else {
        end = at(wallT);
        const s = wall && hall === null ? structures().atCell(wall.x, wall.y, wall.z) : null;
        if (s) structures().damage(s.id, damage, u);
      }
      // Opt in: a spray that misses still rattles the soldiers it passes (shared with player fire).
      if (suppress) {
        const ctx = engine.contexts.combat;
        applyNearMisses(collectNearMisses(u.body, o, end, ctx), victim ? new Set([victim]) : null, ctx);
      }
      u.body.shotSeq++;
      api.fx('shot', u.n, round2(o[0]), round2(o[1]), round2(o[2]), round2(end[0]), round2(end[1]), round2(end[2]), style);
      return { end, victim: victim ? String(victim.id) : null };
    },

    /** One melee blow at a findEnemy result. Returns false when it is out of reach. */
    melee(u, target, { damage = 30, range = 2, knockback = 6 } = {}) {
      if (!target || !alive(target)) return false;
      const reach = u.def.radius + range;
      if (target.kind === 'structure') {
        const s = target.ref;
        if (!s.cells.some(([x, , z]) => Math.hypot(x + 0.5 - u.x, z + 0.5 - u.z) <= reach + 0.9)) return false;
        structures().damage(s.id, damage, u);
        return true;
      }
      const t = target.ref, dx = t.x - u.x, dz = t.z - u.z, d = Math.hypot(dx, dz);
      if (target.kind === 'vehicle') {
        if (d > reach + 2.5) return false;
        const heavy = vehicleDef(t)?.armor === 'heavy';
        engine.vehicles.damage(t.id, heavy ? damage * HEAVY_MELEE : damage, u.body,
          { cls: 'he', ...(heavy && { origin: [u.x, u.y + Math.min(0.7, u.def.height * 0.4), u.z] }) });
        return true;
      }
      if (d > reach + 0.5 || Math.abs(t.y - u.y) > u.def.height + 1 || !policy.canDamage(u.body, t)) return false;
      const lethal = hurtSoldier(u, t, damage, weaponKey('melee'), [t.x, t.y + 1, t.z]);
      if (!lethal && knockback > 0 && !t.vehicleId) {
        markLaunched(t);
        const k = knockback / (d || 1);
        t.vx += dx * k; t.vz += dz * k; t.vy += knockback * 0.3;
      }
      return true;
    },

    damageStructure: (structure, amount, u) => structures().damage(structure.id, amount, u),

    /** Call every update while walking: blocking walls within reach take `structureDps`, soft blocks in the body break. */
    crush(u, dt, { structureDps = u.def.wallDps, reach = 1.2, blocks = true } = {}) {
      const d = u.data;
      d._crushDt = (d._crushDt ?? 0) + dt;
      if (d._crushDt < 0.25) return 0;
      const span = d._crushDt, r = u.def.radius + reach;
      d._crushDt = 0;
      const fx = -Math.sin(u.yaw), fz = -Math.cos(u.yaw);
      let hits = 0;
      for (const s of structures().near(u.x, u.z, r)) {
        if (s.stage >= 3 || Math.min(s.y, s.cells[0][1]) > u.y + u.def.height) continue;
        if (!s.cells.some(([cx, , cz]) => {
          const rx = cx + 0.5 - u.x, rz = cz + 0.5 - u.z;
          return rx * rx + rz * rz <= (r + 0.7) ** 2 && rx * fx + rz * fz > -0.5;
        })) continue;
        structures().damage(s.id, structureDps * span, u);
        hits++;
      }
      if (blocks) {
        let budget = 40;
        const br = u.def.radius + 0.6, ctx = engine.contexts.combat;
        const y1 = Math.floor(u.y + Math.min(u.def.height, 8));
        for (let by = Math.floor(u.y + 0.01); by <= y1 && budget > 0; by++) {
          for (let bz = Math.floor(u.z - br); bz <= Math.floor(u.z + br) && budget > 0; bz++) {
            for (let bx = Math.floor(u.x - br); bx <= Math.floor(u.x + br) && budget > 0; bx++) {
              if (by < 1 || (bx + 0.5 - u.x) ** 2 + (bz + 0.5 - u.z) ** 2 > br * br) continue;
              if (!soft(engine.world.getBlock(bx, by, bz)) || structures().atCell(bx, by, bz)) continue;
              if (destroyBlockDirect(bx, by, bz, null, ctx)) { budget--; hits++; }
            }
          }
        }
      }
      return hits;
    },

    /** Area blow on the ground: soldiers take falloff damage and are thrown, hulls and walls are hit, `units` hurts the Choir. */
    stomp(u, { x = u.x, y = u.y, z = u.z, radius = 6, damage = 60, knockback = 12, structureDamage = 0,
      vehicleDamage = damage * 2, units = 0, style = 'stomp' } = {}) {
      let hits = 0;
      for (const t of api.enemiesNear(x, y, z, radius)) {
        const k = 1 - 0.6 * Math.hypot(t.x - x, t.y - y, t.z - z) / radius;
        if (t.kind === 'vehicle') { api.damageVehicle(u, t, vehicleDamage * k, { cls: 'he' }); hits++; continue; }
        if (!policy.canDamage(u.body, t.ref)) continue;
        hits++;
        if (!hurtSoldier(u, t.ref, damage * k, weaponKey(style), [t.x, t.y + 1, t.z])) throwSoldier(t.ref, t.x - x, t.z - z, knockback * k, knockback * k * 0.45);
      }
      if (structureDamage > 0) structures().blast(x, y + 1, z, radius, structureDamage, u);
      if (units > 0) blastUnits(x, y + 1, z, radius, units, u, null, weaponKey(style));
      api.fx('boom', round2(x), round2(y + 0.3), round2(z), radius, style);
      return hits;
    },

    /** Shove soldiers out of the unit's body. Cheap; safe to call every update. */
    pushOut(u, { radius = u.def.radius, strength = 6 } = {}) {
      const now = engine.now;
      for (const p of engine.entities.values()) {
        if (p.state !== 'alive' || p.vehicleId || policy.teamFor(p) !== 'alpha') continue;
        const dx = p.x - u.x, dz = p.z - u.z, min = radius + 0.35;
        if (dx * dx + dz * dz > min * min || p.y > u.y + u.def.height || p.y + 1.7 < u.y) continue;
        if ((pushedAt.get(p) ?? -Infinity) > now - 250) continue;
        pushedAt.set(p, now);
        const none = dx * dx + dz * dz < 1e-4;
        throwSoldier(p, none ? -Math.sin(u.yaw) : dx, none ? -Math.cos(u.yaw) : dz, strength, 1.5);
      }
    },

    /** `target` is a findEnemy result of kind 'vehicle' or the vehicle itself. cls: small | mg | autocannon | he | at */
    damageVehicle(u, target, amount, { cls = 'he', point = null } = {}) {
      const v = target?.ref ?? target;
      if (!v || !(v.hp > 0)) return false;
      return engine.vehicles.damage(v.id, amount, u.body, { cls: boltClass(v, cls), point, origin: [u.x, u.y + 1, u.z] });
    },

    /** Remove the blocks within `radius` of a point (giants crushing terrain); structures take damage instead. */
    breakTerrain(x, y, z, radius) {
      const ctx = engine.contexts.combat, hit = new Set();
      const r = Math.min(6, radius);
      let budget = 120;
      for (let by = Math.floor(y - r); by <= Math.floor(y + r) && budget > 0; by++) {
        for (let bz = Math.floor(z - r); bz <= Math.floor(z + r) && budget > 0; bz++) {
          for (let bx = Math.floor(x - r); bx <= Math.floor(x + r) && budget > 0; bx++) {
            if (by < 1 || (bx + 0.5 - x) ** 2 + (by + 0.5 - y) ** 2 + (bz + 0.5 - z) ** 2 > r * r) continue;
            const id = engine.world.getBlock(bx, by, bz);
            if (id === AIR || id === BEDROCK) continue;
            const s = structures().atCell(bx, by, bz);
            if (s) { hit.add(s.id); continue; }
            if (destroyBlockDirect(bx, by, bz, null, ctx)) budget--;
          }
        }
      }
      for (const id of hit) structures().damage(id, 900, null);
    },
  });
}
