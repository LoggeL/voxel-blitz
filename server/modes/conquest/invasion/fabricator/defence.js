// What defends a fabricator: a shield dome fed by AEGIS PYLONS that stand outside it, and BULWARK point-defence
// guns inside it (units/behaviors/{aegis,bulwark}.js; both are ordinary static units).
//
// The dome stops what comes from outside: a rocket, grenade or shell goes off on it, a bullet ends on it. What is
// fired inside it, and anybody who walks in, is not stopped. Its charge pays for all it stops and comes back once
// nothing has hit it for a while; at zero it is down for `brokenMs`. Every pylon carries a share of the charge,
// so breaking one weakens the dome and breaking all of them switches it off. The Choir shoots out of it freely.
//
// The ways in: rifle the pylons, then put anything explosive on the hull (the BULWARKs have to be out-shot or
// jammed); walk in with charges and grenades (a BULWARK does not engage closer than its `min`); or overload the
// dome with a volley, a tank, a LANCE or an AIRSTRIKE and use the gap. An EMP STRIKE opens it for its duration.
//
// Broken pylons and guns are replaced in a build phase, but not before a whole wave has passed without them.
//
// fx: ['op_shield', id, charge 0..1, pylons feeding, pylons it was built with, state, back at (server ms, 0)]
//       on change and with every keyframe of the fabricator (SHIELD_STATE, shared/invasion/fabricator.js)
//     ['op_dome', id, x, y, z, size]   something was stopped there (size 0 bullet, 1 blast, 2 the dome bursts)
import { evHit } from '../../../../protocol/events.js';
import { DOME, SHIELD_STATE, domeEntry, insideDome } from '../../../../../shared/invasion/fabricator.js';
import { BULWARK, readyRounds } from '../units/behaviors/bulwark.js';
import { feeding } from '../units/behaviors/aegis.js';

export const DEFENCE = Object.freeze({
  /** [from this wave on, machines]. */
  pylons: Object.freeze([[1, 2], [4, 3]].map(row => Object.freeze(row))),
  guns: Object.freeze([[2, 1], [7, 2]].map(row => Object.freeze(row))),
  /** Blast damage (OUTPOST_RULES.blasts) one feeding pylon lets the dome take. */
  chargePerPylon: 800,
  regenPerPylon: 65, regenDelayMs: 4500,
  /** Share of a bullet's damage that comes off the charge. */
  bullets: 0.3,
  brokenMs: 15000, lanceMs: 25000,
  /** The charge a dome comes back with. */
  returnShare: 0.45,
  /** Pylons stand outside the rim in full view of the approach; bearings off due west, in the order they are tried. */
  pylonRings: Object.freeze([14.5, 13, 16.5]),
  pylonBearings: Object.freeze([
    Object.freeze([0.95, 0.7, 1.25, 1.55]), Object.freeze([-0.95, -0.7, -1.25, -1.55]), Object.freeze([Math.PI, 2.6, -2.6, 2.2, -2.2]),
  ]),
  gunRings: Object.freeze([8, 7.3]),
  gunBearings: Object.freeze([Object.freeze([0.45, -0.45, 0.8, -0.8, 0.1]), Object.freeze([2.5, -2.5, 2.1, -2.1, Math.PI])]),
  /** The first machine goes up this long after the building, the others follow. */
  raiseMs: 1800, stepMs: 700, retryMs: 2500, tries: 10,
  emitMs: 200, hitsPerTick: 8,
  /** When the fabricator blows, what is left of its defence goes with it, one after the other. */
  chainMs: 420,
});
const D = DEFENCE;
/** Ordnance a dome lets through: it harms nobody, or it has an owner to come back to. */
const PASSES = new Set(['smoke', 'sensor', 'beacon', 'glaive', 'quarry', 'bubble']);
const round2 = n => Math.round(n * 100) / 100;
const countAt = (table, wave) => { let n = 0; for (const [from, count] of table) if (wave >= from) n = count; return n; };

export function createDefence(policy, { waveNow }) {
  const engine = policy.engine;
  /** Defended fabricators: { rec, slots: [{ type, k, u, lostAt, at, tries }], charge, downUntil, hitAt, state, dirty, sentAt }. */
  let sites = [];
  let chain = [], hits = 0;

  const units = () => policy.units;
  const pylonsOf = s => s.slots.reduce((n, slot) => n + (slot.type === 'aegis' && slot.u && feeding(slot.u) ? 1 : 0), 0);
  const siteOf = rec => sites.find(s => s.rec === rec) ?? null;
  const up = s => s.state === SHIELD_STATE.UP;

  // --- putting it up ------------------------------------------------------------

  function wanted(site, now) {
    const wave = waveNow();
    for (const [type, table] of [['aegis', D.pylons], ['bulwark', D.guns]]) {
      const have = site.slots.filter(slot => slot.type === type).length;
      for (let k = have; k < countAt(table, wave); k++) {
        site.slots.push({ type, k, u: null, lostAt: null, at: now + D.raiseMs + site.slots.length * D.stepMs, tries: D.tries });
      }
    }
  }

  /** Where slot `slot` of `site` can stand, or null. */
  function spotFor(site, slot) {
    const em = policy.emplacements, rec = site.rec, pylon = slot.type === 'aegis';
    if (!em) return null;
    const rings = pylon ? D.pylonRings : D.gunRings, bearings = (pylon ? D.pylonBearings : D.gunBearings)[slot.k % (pylon ? 3 : 2)];
    for (const r of rings) {
      for (const bearing of bearings) {
        const x = Math.floor(rec.x - Math.cos(bearing) * r) + 0.5, z = Math.floor(rec.z + Math.sin(bearing) * r) + 0.5;
        const y = em.floorAt(x, z, rec.y);
        if (y === null || Math.abs(y - rec.y) > (pylon ? 5 : 3) || !em.clear(x, y, z)) continue;
        // Not where its own dome would cover it.
        if (pylon && insideDome(rec, x, y + 2, z, -0.8)) continue;
        return { x, y, z };
      }
    }
    return null;
  }

  function raise(site, slot, now) {
    const at = spotFor(site, slot);
    if (!at) {
      slot.at = now + D.retryMs;
      if (--slot.tries <= 0) slot.at = Infinity;
      return;
    }
    const post = policy.lines.get(site.rec.line)?.def.post ?? { x: at.x - 1, z: at.z };
    slot.u = units().spawn(slot.type, at.x, at.y, at.z, { yaw: Math.atan2(at.x - post.x, at.z - post.z), elite: false, force: true, data: { guard: site.rec.id } });
    slot.lostAt = null;
    slot.at = Infinity;
    site.dirty = true;
  }

  // --- the dome -----------------------------------------------------------------

  function emit(site, now) {
    const built = site.slots.reduce((n, slot) => n + (slot.type === 'aegis' ? 1 : 0), 0);
    site.dirty = false;
    site.sentAt = now;
    policy.fx.push(['op_shield', site.rec.id, round2(site.capacity ? site.charge / (built * D.chargePerPylon) : 0), site.feeding, built,
      site.state, site.state === SHIELD_STATE.BROKEN ? Math.round(site.downUntil) : 0]);
  }

  function mark(site, x, y, z, size) {
    if (size < 2 && ++hits > D.hitsPerTick) return;
    policy.fx.push(['op_dome', site.rec.id, round2(x), round2(y), round2(z), size]);
  }

  function stepShield(site, dt, now) {
    const n = pylonsOf(site);
    if (n !== site.feeding) { site.feeding = n; site.dirty = true; }
    site.capacity = n * D.chargePerPylon;
    if (site.state === SHIELD_STATE.OFF) {
      // Power is back after a moment: a new pylon, or the end of an EMP STRIKE.
      if (!n) { site.powerAt = 0; return; }
      site.powerAt ||= now + 1500;
      if (now < site.powerAt) return;
      site.state = SHIELD_STATE.UP;
      site.charge = site.capacity * (site.fresh ? 1 : D.returnShare);
      site.fresh = false;
      site.dirty = true;
      return;
    }
    if (!n) {
      if (up(site)) mark(site, site.rec.x, site.rec.y + DOME.rise + DOME.radius, site.rec.z, 2);
      site.state = SHIELD_STATE.OFF; site.powerAt = 0; site.charge = 0; site.dirty = true;
      return;
    }
    if (site.state === SHIELD_STATE.BROKEN) {
      if (now < site.downUntil) return;
      site.state = SHIELD_STATE.UP;
      site.charge = site.capacity * D.returnShare;
      site.dirty = true;
      return;
    }
    const before = site.charge;
    if (now - site.hitAt > D.regenDelayMs) site.charge += n * D.regenPerPylon * dt;
    site.charge = Math.min(site.charge, site.capacity);
    if (site.charge !== before) site.dirty = true;
  }

  /** The dome of `site` stops `amount` at (x, y, z). */
  function absorb(site, amount, x, y, z, { size = 1, downMs = D.brokenMs } = {}) {
    const now = engine.now;
    site.charge -= amount;
    site.hitAt = now;
    site.dirty = true;
    if (site.charge > 0) { mark(site, x, y, z, size); return; }
    site.charge = 0;
    site.state = SHIELD_STATE.BROKEN;
    site.downUntil = now + downMs;
    mark(site, x, y, z, 2);
    emit(site, now);
  }

  const upAt = rec => { const site = siteOf(rec); return site && up(site) ? site : null; };

  return {
    /** A fabricator went up: it gets its defence. */
    add(rec) {
      const site = { rec, slots: [], charge: 0, capacity: 0, feeding: 0, downUntil: 0, hitAt: -Infinity, powerAt: 0, fresh: true,
        state: SHIELD_STATE.OFF, dirty: true, sentAt: -Infinity };
      sites.push(site);
      wanted(site, engine.now);
    },
    /** The fabricator is gone. `quiet`: its line fell, so its defence just leaves; else it goes up with it. */
    remove(rec, { quiet = false } = {}) {
      const site = siteOf(rec);
      if (!site) return;
      sites = sites.filter(s => s !== site);
      let k = 0;
      for (const { u } of site.slots) {
        if (!u?.alive) continue;
        if (quiet) units().kill(u, { silent: true });
        else chain.push({ u, at: engine.now + 900 + k++ * D.chainMs });
      }
    },
    /** A new build phase: machines lost a whole wave ago are replaced, and a later wave brings more of them. */
    onBuildPhase() {
      const now = engine.now, wave = waveNow();
      for (const site of sites) {
        wanted(site, now);
        for (const slot of site.slots) {
          if (slot.u?.alive || slot.at < Infinity) continue;
          if (slot.lostAt === null || wave > slot.lostAt + 1) { slot.at = now + D.raiseMs + slot.k * D.stepMs; slot.tries = D.tries; }
        }
      }
    },
    tick(dt) {
      const now = engine.now;
      hits = 0;
      for (const site of sites) {
        for (const slot of site.slots) {
          if (slot.u && !slot.u.alive) { slot.u = null; slot.lostAt = waveNow(); site.dirty = true; }
          if (!slot.u && now >= slot.at) raise(site, slot, now);
        }
        stepShield(site, dt, now);
        if (site.dirty && now - site.sentAt >= D.emitMs) emit(site, now);
      }
      if (chain.length) {
        for (const job of chain) if (now >= job.at) units().kill(job.u);
        chain = chain.filter(job => now < job.at && job.u.alive);
      }
    },
    /** With the fabricator's own keyframe, for whoever joined late. */
    keyframe(rec) { const site = siteOf(rec); if (site) emit(site, engine.now); },
    reset() { sites = []; chain = []; hits = 0; },

    /**
     * An explosion of `damage` with reach `radius` at (x, y, z). True when the dome of `rec` kept it off the hull.
     * `fromAbove`: the lance, whose reach is horizontal.
     */
    stops(rec, x, y, z, radius, damage, fromAbove = false) {
      const site = upAt(rec);
      if (!site) return false;
      if (!fromAbove && insideDome(rec, x, y, z, 0.4)) return false;
      const d = fromAbove ? Math.hypot(x - rec.x, z - rec.z) - DOME.radius
        : Math.hypot(x - rec.x, y - rec.y - DOME.rise, z - rec.z) - DOME.radius;
      if (d < radius) {
        absorb(site, damage * Math.pow(1 - Math.max(0, d) / radius, 0.7), x, fromAbove ? rec.y + DOME.rise + DOME.radius : y, z,
          { downMs: fromAbove ? D.lanceMs : D.brokenMs });
      }
      return true;
    },

    /** Where a defender's ray first meets a standing dome from outside: a gadget for ctx.nearestGadget, or null. */
    ray(origin, d, limit) {
      let best = null, t = limit;
      for (const site of sites) {
        if (!up(site)) continue;
        const at = domeEntry(site.rec, origin[0], origin[1], origin[2], d.x, d.y, d.z, t);
        if (at !== null && at < t) { t = at; best = site; }
      }
      return best && { t, gadget: { kind: 'dome', site: best, x: origin[0] + d.x * t, y: origin[1] + d.y * t, z: origin[2] + d.z * t } };
    },

    /** A round ended on the dome: a little charge, and the shooter reads BLOCKED on a pylon that feeds it. */
    shot({ site, x, y, z }, damage, shooter) {
      const feeder = site.slots.find(slot => slot.type === 'aegis' && slot.u && feeding(slot.u))?.u;
      if (feeder && shooter) {
        engine.tickEvents.push(evHit(shooter.id, feeder.id, 0, false, [x, y, z],
          { healthBefore: feeder.hp, healthDamage: 0, lethal: false, overkill: 0, unitDamage: 0, unitFx: 'block' }));
      }
      if (up(site)) absorb(site, damage * D.bullets, x, y, z, { size: 0 });
    },

    /** A projectile about to fly on for `seconds`: true when a dome is in its way and set it off. */
    guard(p, seconds) {
      if (!sites.length || p.stuck || p.tf || PASSES.has(p.type)) return false;
      if (!p.owner || p.owner.unitBody || policy.teamFor(p.owner) !== 'alpha') return false;
      const speed = Math.hypot(p.vx, p.vy, p.vz);
      if (!(speed > 0.5)) return false;
      for (const site of sites) {
        if (!up(site)) continue;
        const t = domeEntry(site.rec, p.x, p.y, p.z, p.vx / speed, p.vy / speed, p.vz / speed, speed * seconds + 0.1);
        if (t === null) continue;
        const k = Math.max(0, t - 0.15) / speed;
        p.x += p.vx * k; p.y += p.vy * k; p.z += p.vz * k;
        engine.projectiles.explode(p, engine.contexts.projectiles);
        return true;
      }
      return false;
    },

    /** Is unit `u` under a standing dome that `by` (a soldier) is outside of? */
    covers(u, by) {
      return sites.some(site => up(site) && insideDome(site.rec, u.x, u.y + 1, u.z) && !insideDome(site.rec, by.x, by.y + 1, by.z));
    },

    /** One bomb of an AIRSTRIKE on its way to (x, y, z): shot down by a BULWARK, or stopped by a dome. */
    stopsBomb(x, y, z, damage) {
      for (const site of sites) {
        const d = Math.hypot(x - site.rec.x, z - site.rec.z);
        if (d > BULWARK.range) continue;
        const gun = site.slots.find(slot => slot.type === 'bulwark' && slot.u && readyRounds(slot.u) > 0 && engine.now >= (slot.u.data.nextAt ?? 0))?.u;
        if (gun && d > BULWARK.min) {
          gun.behavior.spend?.(gun, units().api, x, y + 13, z);
          return true;
        }
        if (up(site) && d < DOME.radius) {
          absorb(site, damage, x, site.rec.y + DOME.rise + Math.sqrt(DOME.radius ** 2 - d * d), z);
          return true;
        }
      }
      return false;
    },

    /** Would a rocket from `from` at `to` ([x, y, z]) be stopped? For bots: a dome in the way, or a gun with rounds that sees it. */
    wasted(from, to) {
      const dx = to[0] - from[0], dy = to[1] - from[1], dz = to[2] - from[2], d = Math.hypot(dx, dy, dz) || 1;
      for (const site of sites) {
        if (up(site) && domeEntry(site.rec, from[0], from[1], from[2], dx / d, dy / d, dz / d, d + 1) !== null) return true;
        for (const { u } of site.slots) {
          if (u?.type !== 'bulwark' || !readyRounds(u)) continue;
          const r = Math.hypot(to[0] - u.x, to[1] - u.y, to[2] - u.z);
          if (r > BULWARK.min && r < BULWARK.range * 0.8 && units().api.canSee(u, to[0], to[1], to[2])) return true;
        }
      }
      return false;
    },

    /** Tests and tools: the defence of fabricator `id`. */
    get(id) {
      const s = sites.find(x => x.rec.id === id);
      return s && { state: s.state, charge: s.charge, capacity: s.capacity, feeding: s.feeding, downUntil: s.downUntil,
        pylons: s.slots.filter(x => x.type === 'aegis' && x.u).map(x => x.u), guns: s.slots.filter(x => x.type === 'bulwark' && x.u).map(x => x.u) };
    },
  };
}
