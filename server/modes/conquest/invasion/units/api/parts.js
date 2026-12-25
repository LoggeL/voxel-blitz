// Parts, stagger and state of a unit.
import { INVASION_RULES } from '../../../../../../shared/invasion/rules.js';
import { UNIT_STATE } from '../../../../../../shared/invasion/wire.js';
import { yawToward } from '../util.js';

/** How a giant takes blow after blow (jolt). */
const JOLT = Object.freeze({ memoryMs: 20000, most: 3 });

export function installParts(kit) {
  const { policy, engine, api, settle } = kit;

  Object.assign(api, {
    /** Damage into the health of part `id`, breaking it like a hit on its zone does. Returns what the part took. */
    hurtPart(u, id, amount) {
      const i = u.hpZones.findIndex(zone => zone.id === id);
      if (i < 0 || (u.parts >> i) & 1 || !(amount > 0)) return 0;
      const zone = u.hpZones[i], dealt = Math.min(amount, u.partHp[id]);
      u.partHp[id] -= dealt;
      if (u.partHp[id] <= 1e-6) {
        u.partHp[id] = 0;
        u.parts |= 1 << i;
        u.behavior?.onPartDestroyed?.(u, id, u.api ?? api);
        if (zone.stagger > 0) api.stagger(u, zone.stagger);
        if (zone.slow > 0) api.speedMul(u, `part:${id}`, zone.slow);
      }
      return dealt;
    },

    aim(u, x, y, z) {
      const dx = x - u.x, dy = y - (u.y + u.def.height * 0.75), dz = z - u.z;
      u.aimYaw = yawToward(dx, dz);
      u.aimPitch = Math.atan2(dy, Math.hypot(dx, dz));
    },

    setState(u, state, ms = 0) {
      u.state = state;
      u.stateSince = engine.now;
      u.stateUntil = ms > 0 ? engine.now + ms : 0;
    },

    fx(kind, ...args) { policy.fx.push([kind, ...args]); },
    custom(u, name, ...args) { policy.fx.push(['custom', u.n, u.code, name, ...args]); },

    partLost(u, zoneId) {
      const bit = u.hpZones.findIndex(zone => zone.id === zoneId);
      return bit >= 0 && ((u.parts >> bit) & 1) === 1;
    },
    partsLost(u, ids = null) {
      let n = 0;
      u.hpZones.forEach((zone, bit) => { if ((u.parts >> bit) & 1 && (!ids || ids.includes(zone.id))) n++; });
      return n;
    },
    partHealth(u, zoneId) {
      const zone = u.hpZones.find(z => z.id === zoneId);
      return zone ? u.partHp[zoneId] / (zone.hp * (u.hpScale ?? 1)) : 0;
    },

    /** STAGGER for `ms` (a longer running stagger is kept). Cancels a charge or climb. */
    stagger(u, ms) {
      if (!u.alive || u.motion?.kind === 'crash' || u.motion?.kind === 'leap' || u.motion?.kind === 'hop' || u.motion?.kind === 'fling') return;
      u.motion = null;
      const until = u.state === UNIT_STATE.STAGGER ? Math.max(u.stateUntil, engine.now + ms) : engine.now + ms;
      api.setState(u, UNIT_STATE.STAGGER, until - engine.now);
    },
    /**
     * A blow from outside (a bell, a falling house, a freight train) makes it reel for `ms`. A giant finds its feet
     * sooner every time: each one within `memoryMs` of the last lasts half as long, and the fourth does nothing.
     */
    jolt(u, ms) {
      if (u.def.boss || u.def.id === INVASION_RULES.director.miniboss) {
        const d = u.data, now = engine.now;
        if (now - (d._joltAt ?? -Infinity) > JOLT.memoryMs) d._jolts = 0;
        d._joltAt = now;
        ms *= 0.5 ** d._jolts++;
        if (d._jolts > JOLT.most) return;
      }
      api.stagger(u, ms);
    },
    /** True while the unit is staggered (it then only falls); returns it to IDLE afterwards. */
    staggered(u, dt) {
      if (u.state !== UNIT_STATE.STAGGER) return false;
      if (engine.now >= u.stateUntil) { api.setState(u, UNIT_STATE.IDLE); return false; }
      if (u.def.nav !== 'air') { settle(u, dt); u.vx = u.vz = 0; }
      return true;
    },
  });
}
