// EMP STRIKE: every unit within 18 m of the target freezes for 5 s: its behavior
// is suspended and running motions (leap, hop, climb, charge) break off. Whatever
// is in the air drops to the ground and is hurt by the fall. Soldiers and
// defender structures are not touched.
// fx at the request: ['sup_empw', serial, x, y, z, ms, radius];
// at the strike: ['sup_emp', serial, x, y, z, radius, ms, [unit numbers]].
// match.conquest.invasion.calls.emp.active: [[serial, until, [unit numbers]]].
import { COMBAT_DAMAGE_SCALE } from '../../../../../../shared/combat-balance.js';
import { callerOf, groundUnder, hurtUnit, round2 } from '../blast.js';

export const EMP = Object.freeze({
  radius: 18, below: 12, above: 48, freezeMs: 5000, gravity: 24, maxFall: 38,
  /** Share of max health a fall costs, per metre beyond `safe`. */
  fall: Object.freeze({ safe: 3, perMetre: 0.025, max: 0.4 }),
  /** A unit that has not reached the ground this long after its freeze ended is let go anyway. */
  graceMs: 4000,
});

/** The unit's own behavior with its thinking switched off; damage and death hooks stay its own. */
function suspended(inner) {
  const held = Object.create(inner ?? null);
  held.update = () => {};
  held.whileMotion = () => {};
  return held;
}

function freeze(u, now) {
  const until = now + EMP.freezeMs;
  let rec = u.data._emp;
  if (rec) { rec.until = Math.max(rec.until, until); return; }
  rec = u.data._emp = { since: now, until, inner: u.behavior, held: null, vy: Math.min(0, u.vy || 0), top: u.y };
  u.behavior = rec.held = suspended(u.behavior);
  if (u.motion && u.motion.kind !== 'crash') u.motion = null;
  u.vx = u.vz = 0;
}

function thaw(u, rec, now) {
  if (u.behavior === rec.held) u.behavior = rec.inner;
  delete u.data._emp;
  // A windup that was running picks up where it stopped.
  const held = now - rec.since;
  if (u.stateUntil > rec.since) u.stateUntil += held;
  if (u.stateSince <= rec.since) u.stateSince += held;
}

/** One tick of a frozen unit. Returns false once it is free (or gone). */
function hold(call, u, rec, dt, ctx) {
  if (!u.alive || u.data._emp !== rec) return false;
  if (u.motion?.kind === 'crash') return true;
  // A hit can make a behavior start a leap or a charge; the pulse does not allow that.
  if (u.motion) u.motion = null;
  u.vx = u.vz = 0;
  const now = ctx.engine.now, floor = groundUnder(ctx.api, u.x, u.y, u.z);
  if (u.y > floor + 0.08) {
    rec.vy = Math.max(-EMP.maxFall, rec.vy - EMP.gravity * dt);
    u.y = Math.max(floor, u.y + rec.vy * dt);
    u.vy = rec.vy;
  }
  if (u.y <= floor + 0.08) {
    const drop = rec.top - u.y;
    rec.vy = u.vy = 0;
    rec.top = u.y;
    if (drop > EMP.fall.safe) {
      const share = Math.min(EMP.fall.max, (drop - EMP.fall.safe) * EMP.fall.perMetre);
      ctx.fx('boom', round2(u.x), round2(u.y + 0.6), round2(u.z), round2(1.5 + u.def.radius), 'emp');
      hurtUnit(ctx, u, share * u.maxHp / COMBAT_DAMAGE_SCALE, callerOf(call, ctx), 'emp');
      if (!u.alive) return false;
    }
    if (now >= rec.until) { thaw(u, rec, now); return false; }
  } else if (now >= rec.until + EMP.graceMs) { thaw(u, rec, now); return false; }
  return true;
}

export default {
  id: 'emp',
  announce(call, { engine, fx }) {
    fx('sup_empw', call.serial, round2(call.x), call.y, round2(call.z), Math.round(call.at - engine.now), EMP.radius);
  },
  execute(call, ctx) {
    const now = ctx.engine.now, y = groundUnder(ctx.api, call.x, call.y, call.z);
    const hit = [];
    for (const u of ctx.units.list()) {
      if (!u.alive || u.motion?.kind === 'crash') continue;
      if (Math.hypot(u.x - call.x, u.z - call.z) > EMP.radius + (u.def.span ?? u.def.radius)) continue;
      if (u.y < y - EMP.below || u.y > y + EMP.above) continue;
      // Something that hangs from seventy metres of gas has its own way of taking it.
      if (u.behavior?.onEmp?.(u) === true) continue;
      freeze(u, now);
      hit.push(u);
    }
    call.data.held = hit.map(u => ({ u, rec: u.data._emp }));
    ctx.fx('sup_emp', call.serial, round2(call.x), y, round2(call.z), EMP.radius, EMP.freezeMs, hit.map(u => u.n));
    ctx.fx('boom', round2(call.x), round2(y + 1.5), round2(call.z), 6, 'emp');
    return hit.length > 0;
  },
  tick(call, dt, ctx) {
    const d = call.data;
    d.held = d.held.filter(({ u, rec }) => hold(call, u, rec, dt, ctx));
    return d.held.length > 0;
  },
  row(call) {
    const held = call.data.held;
    return [call.serial, Math.round(held.reduce((t, h) => Math.max(t, h.rec.until), 0)), held.map(h => h.u.n)];
  },
};
