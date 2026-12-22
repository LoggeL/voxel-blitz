// HOLY OIL. The ground is anointed and nobody has a footing on it. Soldiers skate (bodyRules.grip, the same on the client);
// light and medium machines lose their feet, slide, and take whoever stands in the way with them. An explosion that
// finds a machine sets the ground under it alight. Heavies are too heavy to slip.
import { UNIT_STATE } from '../../../../../../../shared/invasion/wire.js';

export function create({ policy, units, engine, api, between, rand, act, common }, def) {
  let fireAt = 0, serial = 0;
  const near = [];
  const slips = u => common(u) && u.def.nav !== 'air' && (u.def.armor === 'light' || u.def.armor === 'medium') && u.def.radius < 1.4;

  function slip(u, dx, dz, speed) {
    const lie = between(def.lieMs) / 1000, [, end] = def.slide;
    let v = speed, down = 0;
    api.setState(u, UNIT_STATE.STAGGER, 4000);
    act(u, true);
    u.motion = { kind: 'slip', quiet: true, step(unit, dt) {
      if (v <= end) { unit.vx = unit.vz = 0; return (down += dt) >= lie; }
      // Every other tick is enough to see who is in the way.
      if ((units.tick + unit.n) % 2 === 0 && v > 2.6) {
        near.length = 0;
        units.grid.query(unit.x, unit.z, unit.def.radius + def.bowl, near);
        for (const o of near) {
          if (o === unit || o.motion || !slips(o) || (o.x - unit.x) * dx + (o.z - unit.z) * dz < 0) continue;
          const turn = (rand() - 0.5) * 1.1, c = Math.cos(turn), s = Math.sin(turn);
          slip(o, dx * c - dz * s, dx * s + dz * c, v * 0.92);
          v *= 0.8;
        }
      }
      const m = unit.motion;
      unit.motion = null;
      const moved = api.moveToward(unit, dt, unit.x + dx * 0.09, unit.z + dz * 0.09, { speed: v });
      if (unit.alive) unit.motion = m;
      v = moved ? v - 4.4 * dt : end;
      return false;
    }, onLand(unit) { act(unit, false); } };
  }

  return {
    start() { fireAt = 0; },
    tick() {
      const now = policy.now;
      for (const u of units.units.values()) {
        const d = u.data;
        if (d._slipAt > now) continue;
        const first = d._slipAt === undefined;
        d._slipAt = now + between(def.slipMs);
        if (first || u.motion || u.state !== UNIT_STATE.MOVE || !slips(u)) continue;
        const v = Math.hypot(u.vx, u.vz);
        if (v > 1) slip(u, u.vx / v, u.vz / v, Math.max(def.slide[0], v * 1.2));
      }
    },
    damage(u, info, value) {
      if (info.explosive && info.point && policy.now >= fireAt && u.def.nav !== 'air') {
        fireAt = policy.now + def.fire.everyMs;
        const owner = info.attacker && !info.attacker.unitBody ? info.attacker : null, { radius, durationMs, damagePerSecond } = def.fire;
        engine.projectiles.fire.ignite({ id: `oil-${++serial}`, x: info.point.x, y: Math.max(info.point.y, u.y) + 0.4, z: info.point.z,
          ownerId: owner ? String(owner.id) : '', owner, chaosLevel: 0 }, engine.contexts.projectiles, { radius, durationMs, damagePerSecond, maxCells: 26 });
      }
      return u.motion?.kind === 'slip' ? value * def.down : value;
    },
    toll() { for (const u of units.units.values()) u.data._slipAt = 0; },
  };
}
