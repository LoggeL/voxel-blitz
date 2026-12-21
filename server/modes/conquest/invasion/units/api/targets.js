// Who and what a unit can see: soldiers, crewed hulls, structures, other units.
import { raycastVoxels } from '../../../../../../shared/raycast.js';
import { occupantShielded } from '../../../../../sim/vehicle-damage.js';

/** findEnemy answers are reused this long per unit and query (LOS is the expensive part). */
const TARGET_CACHE_MS = 250;
const LOS_CANDIDATES = 4;

export function installTargets(kit) {
  const { system, policy, engine, api, structures } = kit;

  function soldierTarget(p) {
    return { kind: 'soldier', id: String(p.id), x: p.x, y: p.y, z: p.z, ref: p };
  }
  function vehicleTarget(v) {
    return { kind: 'vehicle', id: String(v.id), x: v.x, y: v.y, z: v.z, ref: v };
  }
  function structureTarget(s) {
    return { kind: 'structure', id: String(s.id), x: s.x + 0.5, y: s.y, z: s.z + 0.5, ref: s };
  }

  function* hostiles() {
    for (const p of engine.entities.values()) {
      if (p.state !== 'alive' || occupantShielded(p) || policy.teamFor(p) !== 'alpha') continue;
      if (p.spawnProtectedUntil > engine.now || policy.roles?.isDown?.(p) === true) continue;
      yield soldierTarget(p);
    }
    for (const v of engine.vehicles?.vehicles?.values?.() ?? []) {
      if (!(v.hp > 0) || v.team !== 'alpha') continue;
      if (!v.occupantId && !Object.values(v.seatOccupants ?? {}).some(id => id != null)) continue;
      yield vehicleTarget(v);
    }
  }

  const aimHeight = target => (target.kind === 'vehicle' ? 1.4 : target.kind === 'structure' ? 1.5 : 1.1);
  const alive = target => (target.kind === 'soldier' ? target.ref.state === 'alive'
    : target.kind === 'vehicle' ? target.ref.hp > 0 : target.ref.stage < 3 && structures().get(target.id) === target.ref);

  Object.assign(kit, { soldierTarget, structureTarget, hostiles, aimHeight, alive, LOS_CANDIDATES });

  Object.assign(api, {
    objective() { return policy.lines.objective(); },

    findEnemy(u, { range = 40, los = true, prefer = null } = {}) {
      const cache = u.data._enemy, now = engine.now;
      if (cache && now < cache.until && cache.range === range && cache.prefer === prefer) {
        const t = cache.target;
        if (!t) return null;
        if (alive(t)) {
          t.x = t.kind === 'structure' ? t.x : t.ref.x; t.y = t.ref.y; t.z = t.kind === 'structure' ? t.z : t.ref.z;
          return t;
        }
      }
      const found = [];
      for (const t of hostiles()) {
        const d = Math.hypot(t.x - u.x, t.y - u.y, t.z - u.z);
        if (d <= range) found.push({ t, score: d * (prefer && t.kind !== prefer ? 2.5 : 1) });
      }
      if (prefer === 'structure') for (const s of structures().near(u.x, u.z, range)) {
        if (s.stage < 3) found.push({ t: structureTarget(s), score: Math.hypot(s.x - u.x, s.z - u.z) });
      }
      found.sort((a, b) => a.score - b.score);
      let target = null;
      for (let i = 0; i < found.length && i < LOS_CANDIDATES; i++) {
        const t = found[i].t;
        if (!los || t.kind === 'structure' || api.canSee(u, t.x, t.y + aimHeight(t), t.z)) { target = t; break; }
      }
      // Staggered by unit number, so a wave does not rescan on the same tick.
      u.data._enemy = { until: now + TARGET_CACHE_MS + (u.n % 8) * 30, range, prefer, target };
      return target;
    },

    enemiesNear(x, y, z, r) {
      const out = [];
      for (const t of hostiles()) if (Math.hypot(t.x - x, t.y - y, t.z - z) <= r) out.push(t);
      return out;
    },

    canSee(u, x, y, z) {
      const ex = u.x, ey = u.y + u.def.height * 0.8, ez = u.z;
      const dx = x - ex, dy = y - ey, dz = z - ez, d = Math.hypot(dx, dy, dz);
      if (d < 0.5) return true;
      if (engine.projectiles?.smoke?.blocksSight?.([ex, ey, ez], [x, y, z], engine.now)) return false;
      return !raycastVoxels(engine.solidAt, ex, ey, ez, dx / d, dy / d, dz / d, d - 0.3);
    },

    structureAhead(u, range = 2.5) {
      const fx = -Math.sin(u.yaw), fz = -Math.cos(u.yaw);
      for (let k = 0.2; k <= u.def.radius + range; k += 0.4) {
        const s = structures().blockingAt(u.x + fx * k, u.z + fz * k);
        if (s) return s;
      }
      return null;
    },
    structuresNear: (x, z, r) => structures().near(x, z, r),

    vehiclesNear(x, z, r) {
      const out = [];
      for (const t of hostiles()) if (t.kind === 'vehicle' && Math.hypot(t.x - x, t.z - z) <= r) out.push(t);
      return out;
    },
    /** The nearest crewed defender hull in range (and in sight unless los is false), or null. */
    findVehicle(u, { range = 60, los = true } = {}) {
      const list = api.vehiclesNear(u.x, u.z, range).sort((a, b) => Math.hypot(a.x - u.x, a.z - u.z) - Math.hypot(b.x - u.x, b.z - u.z));
      for (const t of list.slice(0, LOS_CANDIDATES)) if (!los || api.canSee(u, t.x, t.y + aimHeight(t), t.z)) return t;
      return null;
    },

    unitsNear(x, z, r) { return system.grid.query(x, z, r, []); },
    countOf: type => system.countOf(type),
  });
}
