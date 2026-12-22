// The impact of a shell of GRAND BERTHA: a pressure front that runs outward and takes every machine, soldier, hull and
// wall when it gets there. That spreads the kills of a full field over ticks as well.
import { UNIT_STATE } from '../../../../../../shared/invasion/wire.js';
import { INVASION_RULES } from '../../../../../../shared/invasion/rules.js';
import { evHit, hitFrom } from '../../../../../protocol/events.js';
import { markLaunched } from '../../../../../sim/player.js';
import { groundUnder, hurtUnit } from '../../support/blast.js';

/** Weapon key of every kill (units/body.js reads "shell" as an explosive; the kill feed names it). */
export const WEAPON = 'bertha_shell';

export const IMPACT = Object.freeze({
  /** Metres per second of the front, and the most machines it takes in one tick. */
  front: 58, perTick: 9,
  /** Damage to a machine in the core, and what is left of it at the rim, by shell (before the global combat scale; the bell has no rim). */
  damage: Object.freeze({ he: 7500, shovel: 6000, bell: 900 }), rim: 0.07,
  /** Bosses lose parts: how many in the core, and at most this share of their health. */
  boss: Object.freeze({ parts: 2, share: 0.16 }),
  /** Machines up to this radius that live through it fly: metres per second out and up at the core. */
  fling: Object.freeze({ radius: 1.35, out: 17, up: 15, reach: 0.95, gravity: 22, stunMs: 1700 }),
  stunMs: 2600,
  /** Soldiers: worst damage, how far it hurts, how far it throws, and the health it always leaves. */
  soldier: Object.freeze({ damage: 72, hurts: 17, throws: 25, out: 21, up: 11, leaves: 9 }),
  hull: Object.freeze({ damage: 420, reach: 15 }),
  walls: Object.freeze({ he: [15, 2600], shovel: [8, 2600], bell: [5, 500] }),
});

export const isBoss = u => u.def.boss || u.type === INVASION_RULES.director.miniboss;

/** Throw a machine: it flies, comes down somewhere and needs a moment to get up. */
export function fling(policy, u, dx, dz, out, up) {
  const { api } = policy.units, rules = IMPACT.fling, size = policy.engine.world.dimensions;
  if (!u.alive || u.def.static || u.motion?.kind === 'crash') return false;
  const d = Math.hypot(dx, dz) || 1;
  let vx = dx / d * out, vz = dz / d * out, vy = up, age = 0;
  u.motion = null;
  api.setState(u, UNIT_STATE.STAGGER, 9000);
  u.motion = {
    kind: 'flung',
    step(unit, dt) {
      age += dt;
      vy -= rules.gravity * dt;
      const nx = Math.max(2, Math.min((size?.sx ?? 1e6) - 2, unit.x + vx * dt)), nz = Math.max(2, Math.min((size?.sz ?? 1e6) - 2, unit.z + vz * dt));
      if (api.solid(nx, unit.y + 0.6, nz)) { vx *= -0.25; vz *= -0.25; } else { unit.x = nx; unit.z = nz; }
      const floor = groundUnder(api, unit.x, unit.y + 0.4, unit.z);
      unit.y = Math.max(floor, unit.y + vy * dt);
      unit.vx = vx; unit.vy = vy; unit.vz = vz;
      return (vy < 0 && unit.y <= floor + 0.02) || age > 6;
    },
    onLand(unit) { api.stagger(unit, rules.stunMs); },
  };
  return true;
}

export function createImpact(policy, ground) {
  const { engine } = policy;
  const ctx = { engine, policy, get units() { return policy.units; }, get api() { return policy.units.api; }, fx: (...row) => policy.fx.push(row) };
  let run = null;

  function boss(u, x, y, z, near, by) {
    const { api } = policy.units, whole = u.hpZones.filter(zone => !api.partLost(u, zone.id));
    // The parts that face the impact go first.
    const c = Math.cos(u.yaw), s = Math.sin(u.yaw);
    const far = zone => {
      const lx = (zone.min[0] + zone.max[0]) / 2, lz = (zone.min[2] + zone.max[2]) / 2;
      return Math.hypot(u.x + lx * c + lz * s - x, u.y + (zone.min[1] + zone.max[1]) / 2 - y, u.z - lx * s + lz * c - z);
    };
    const parts = near > 0.35 ? whole.sort((a, b) => far(a) - far(b)).slice(0, near > 0.7 ? IMPACT.boss.parts : 1) : [];
    for (const zone of parts) api.hurtPart(u, zone.id, 1e9);
    run.parts += parts.length;
    // Its shell takes the rest: never more than a share of its health, never the last of it.
    const amount = Math.min(u.maxHp * IMPACT.boss.share * near, u.hp - 1);
    if (amount > 0) hurtUnit(ctx, u, amount / 0.8, by, WEAPON, { cls: 'explosive', from: [x, y, z] });
    if (u.alive) api.stagger(u, IMPACT.stunMs * (0.4 + near));
  }

  function machine(u, by) {
    const { x, y, z, shell } = run, d = Math.max(0, Math.hypot(u.x - x, u.z - z) - u.def.radius);
    const k = d <= shell.core ? 1 : Math.max(0, 1 - (d - shell.core) / (shell.radius - shell.core));
    const height = u.y - y, thin = height > 14 ? Math.max(0, 1 - (height - 14) / 26) : 1;
    const near = k * thin;
    if (!(near > 0)) return;
    if (isBoss(u)) { boss(u, x, y, z, near, by); return; }
    // The bell is meant to be heard: it kills only what it falls on.
    if (shell.id === 'bell' && d > shell.core) return;
    const amount = IMPACT.damage[shell.id] * (IMPACT.rim + (1 - IMPACT.rim) * near ** 1.7);
    if (hurtUnit(ctx, u, amount, by, WEAPON, { point: [x, y, z], from: [x, y, z] })) { run.kills++; return; }
    if (shell.id === 'bell' || !u.alive) return;
    const f = IMPACT.fling;
    if (u.def.radius <= f.radius && u.def.nav !== 'air' && d < shell.radius * f.reach) {
      if (fling(policy, u, u.x - x, u.z - z, f.out * (0.4 + 0.6 * near), f.up * (0.45 + 0.55 * near))) run.flung.push(u.n);
    } else policy.units.api.stagger(u, IMPACT.stunMs * (0.4 + 0.6 * near));
  }

  function soldier(p, x, y, z) {
    const s = IMPACT.soldier, d = Math.hypot(p.x - x, (p.y + 1 - y) * 0.7, p.z - z), weak = run.shell.id === 'he' ? 1 : 0.5;
    if (d >= s.throws * weak || p.vehicleId) return;
    if (d < s.hurts * weak) {
      const amount = Math.min(s.damage * (1 - d / (s.hurts * weak)), p.hp - s.leaves);
      if (amount > 0) {
        p.takeDamage(amount, false, null, WEAPON);
        const event = evHit('', p.id, amount, false, [p.x, p.y + 1, p.z], p.lastDamage);
        event.from = hitFrom(x, z);
        engine.tickEvents.push(event);
      }
    }
    if (p.state !== 'alive') return;
    const k = 1 - d / (s.throws * weak), l = Math.hypot(p.x - x, p.z - z) || 1;
    markLaunched(p);
    p.vx += (p.x - x) / l * s.out * k; p.vz += (p.z - z) / l * s.out * k; p.vy += s.up * (0.35 + 0.65 * k);
  }

  return {
    get busy() { return !!run; },
    reset() { run = null; },
    /** The shell is down. `done(kills, parts, by)` once the front has run out. */
    start(shot, shell, axis, done) {
      const { x, y, z } = shot, by = shot.by == null ? null : engine.entities.get(String(shot.by)) ?? null;
      run = { x, y, z, shell, by, r: 0, kills: 0, parts: 0, flung: [], hit: new Set(), men: new Set(), tick: 0, done };
      let ends = null;
      if (shell.id === 'he') ground.bowl(x, y, z, shell, by?.id ?? null);
      else if (shell.id === 'shovel') ends = ground.pit(x, y, z, shell, axis, by?.id ?? null);
      return ends;
    },
    tick(dt) {
      if (!run) return;
      const { x, y, z, shell } = run;
      run.r = Math.min(shell.radius, run.r + IMPACT.front * dt);
      run.tick++;
      let left = IMPACT.perTick, waiting = false;
      for (const u of policy.units.list()) {
        if (!u.alive || run.hit.has(u)) continue;
        const slack = run.r + u.def.radius;
        if ((u.x - x) ** 2 + (u.z - z) ** 2 > slack * slack) continue;
        if (left <= 0) { waiting = true; break; }
        run.hit.add(u);
        left--;
        machine(u, run.by);
      }
      for (const p of engine.entities.values()) {
        if (p.state !== 'alive' || run.men.has(p) || Math.hypot(p.x - x, p.z - z) > run.r) continue;
        run.men.add(p);
        soldier(p, x, y, z);
      }
      // Walls and hulls a moment after the shell itself, one kind per tick.
      if (run.tick === 2) policy.structures.blast(x, y + 0.5, z, ...IMPACT.walls[shell.id], null);
      if (run.tick === 4) {
        const h = IMPACT.hull;
        for (const v of [...(engine.vehicles?.vehicles?.values?.() ?? [])]) {
          const d = Math.hypot(v.x - x, v.z - z);
          if (v.hp > 0 && v.team === 'alpha' && d < h.reach) engine.vehicles.damage(v.id, h.damage * (1 - d / h.reach), null, { cls: 'he', point: [x, y, z] });
        }
      }
      // Houses of the map around it topple the way they do for any heavy shell (destruction.js).
      if (run.tick === 6 && shell.id !== 'bell') policy.onBlast?.([x, y + 0.5, z], { radius: shell.id === 'he' ? 15 : 8, key: WEAPON, ownerId: run.by?.id ?? null });
      if (run.r < shell.radius || waiting || run.tick < 7) return;
      const ended = run;
      run = null;
      if (ended.flung.length) policy.fx.push(['x_bertha_flung', ended.flung]);
      ended.done?.(ended.kills, ended.parts, ended.by);
    },
  };
}
