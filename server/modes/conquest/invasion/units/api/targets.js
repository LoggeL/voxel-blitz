// Who and what a unit can see: soldiers, crewed hulls, structures, other units.
import { raycastVoxels } from '../../../../../../shared/raycast.js';
import { occupantShielded } from '../../../../../sim/vehicle-damage.js';

/** findEnemy answers are reused this long per unit and query (LOS is the expensive part). */
const TARGET_CACHE_MS = 250;
const LOS_CANDIDATES = 4;
/** Who shot a unit within `ms` counts as this much nearer than he is; so does whoever hurts its band most. */
const GRUDGE = Object.freeze({ ms: 4000, own: 0.6, band: 0.75 });
/** Units that turn on the turret that shoots them, a soldier in sight or not. The rest leave it to them. */
const ANSWERS_GUNS = new Set(['acolyte', 'mite', 'zealot', 'sexton']);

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

  let foes = [], foesAt = -1, foesTick = -1, foesOf = 0;
  /** Every defender that may be fought right now. Gathered once a step: 120 units ask for them. */
  function hostiles() {
    const count = engine.entities.size;
    if (foesAt === engine.now && foesTick === system.tick && foesOf === count) {
      // Who died since then goes out; the list handed out before stays as it was.
      if (foes.some(t => !alive(t))) foes = foes.filter(alive);
      for (const t of foes) { t.x = t.ref.x; t.y = t.ref.y; t.z = t.ref.z; }
      return foes;
    }
    foesAt = engine.now; foesTick = system.tick; foesOf = count;
    foes = [];
    for (const p of engine.entities.values()) {
      if (p.state !== 'alive' || occupantShielded(p) || policy.teamFor(p) !== 'alpha') continue;
      if (p.spawnProtectedUntil > engine.now || policy.roles?.isDown?.(p) === true) continue;
      foes.push(soldierTarget(p));
    }
    for (const v of engine.vehicles?.vehicles?.values?.() ?? []) {
      if (!(v.hp > 0) || v.team !== 'alpha') continue;
      if (!v.occupantId && !Object.values(v.seatOccupants ?? {}).some(id => id != null)) continue;
      foes.push(vehicleTarget(v));
    }
    // Inflatables (support/calls/decoys.js): `ref` answers like a soldier's.
    for (const b of system.bait) if (b.state === 'alive') foes.push(soldierTarget(b));
    return foes;
  }

  const aimHeight = target => (target.kind === 'vehicle' ? 1.4 : target.kind === 'structure' ? 1.5 : 1.1);
  const alive = target => (target.kind === 'soldier' ? target.ref.state === 'alive'
    : target.kind === 'vehicle' ? target.ref.hp > 0 : target.ref.stage < 3 && structures().get(target.id) === target.ref);

  /** How much nearer a defender seems for what he did: to this unit a moment ago, or to its band lately. */
  function grudge(u, t, now) {
    let k = 1;
    const by = u.lastHit?.attacker, band = u.squad?.band;
    if (by && String(by.id) === t.id && now - u.body.lastDamagedAt < GRUDGE.ms) k = GRUDGE.own;
    if (band && band.focus === t.id && now - band.focusAt < GRUDGE.ms) k *= GRUDGE.band;
    // Somebody in the searchlight of the airship (extras/airship/lamps.js).
    if (system.marked?.size) k *= system.marked.get(t.id) ?? 1;
    return k;
  }

  /** Is a defender within `r` metres of `u`, on about its level? */
  system.foeWithin = (u, r) => {
    for (const t of hostiles()) if ((t.x - u.x) ** 2 + (t.z - u.z) ** 2 <= r * r && Math.abs(t.y - u.y) < 5) return true;
    return false;
  };

  /** The hall of a walking REFECTORY in the way (extras/strider): where the segment enters it, 0..1, or null. */
  const hall = (...segment) => {
    const hallT = policy.extras?.get('strider')?.covers(...segment) ?? null;
    const shieldT = policy.extras?.get('sortie')?.covers?.(...segment) ?? null;
    return shieldT === null ? hallT : hallT === null ? shieldT : Math.min(hallT,shieldT);
  };

  Object.assign(kit, { hall, soldierTarget, structureTarget, hostiles, aimHeight, alive, LOS_CANDIDATES });

  Object.assign(api, {
    objective() { return policy.lines.objective(); },

    findEnemy(u, { range = 40, los = true, prefer = null } = {}) {
      const cache = u.data._enemy, now = engine.now;
      // Hornets in its sensors (support/calls/hornets.js).
      if (u.data._blindUntil > now) return null;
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
        if (d <= range && (!system.notices || system.notices(u, t, d))) found.push({ t, score: d * (prefer && t.kind !== prefer ? 2.5 : 1) * grudge(u, t, now) * (t.ref.lure ?? 1) });
      }
      const gun = u.data._turret;
      if (gun && now < gun.until && ANSWERS_GUNS.has(u.type) && gun.s.stage < 3 && structures().get(gun.s.id) === gun.s) {
        const d = Math.hypot(gun.s.x - u.x, gun.s.z - u.z);
        if (d <= range) found.push({ t: structureTarget(gun.s), score: d * 0.8 });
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
      if (kit.hall(ex, ey, ez, x, y, z) !== null) return false;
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
