// Support calls paid from team supply (shared/invasion/rules.js SUPPORT_CALLS).
// This module owns target validation, price, cooldown and the delay; what a call
// does lives in support/calls/<id>.js. Calls that stay on the field appear as
// `match.conquest.invasion.calls[id].active` (row layouts atop each call file).
import { SUPPORT_CALLS } from '../../../../../shared/invasion/rules.js';
import { callFor } from './calls/index.js';

/** A call may be placed this far from the soldier who asks for it (horizontal metres). */
export const CALL_RANGE = 260;

/** The aimed floor when one can stand there (under a tree, under a bridge), else the top of the column. */
function landingY(api, x, aimed, z) {
  for (const y of [aimed, aimed + 1, aimed - 1]) if (y > 0 && api.solid(x, y - 1, z) && !api.solid(x, y, z) && !api.solid(x, y + 1, z)) return y;
  return api.groundY(x, z);
}

export function createSupport(policy) {
  const engine = policy.engine;
  const readyAt = new Map();
  const costOf = rule => Math.round(rule.cost * (policy.terms?.callPrice ?? 1));
  let pending = [], running = [], serial = 0;
  const ctx = {
    engine, policy,
    get units() { return policy.units; },
    get api() { return policy.units.api; },
    fx: (kind, ...args) => policy.fx.push([kind, ...args]),
    running: id => running.filter(call => call.id === id),
  };
  /** Announce a paid (or free) call whose target is settled. */
  function launch(by, id, x, y, z, turn) {
    const rule = SUPPORT_CALLS[id], module = callFor(id);
    const call = { serial: ++serial, id, x, y, z, yaw: turn / 256 * Math.PI * 2, by, at: engine.now + rule.delayMs, data: {} };
    pending.push(call);
    policy.fx.push(['call', id, Math.floor(x), y, Math.floor(z), turn, rule.delayMs]);
    module.announce?.(call, ctx, turn);
    return call;
  }
  // What stands on the field may care about every blast around it (the bell rings, rubber pops).
  const baseBlast = policy.onBlast?.bind(policy);
  policy.onBlast = (origin, blast) => {
    baseBlast?.(origin, blast);
    if (blast && Array.isArray(origin)) for (const call of running) callFor(call.id)?.onBlast?.(call, origin, blast, ctx);
  };
  return {
    reset() {
      for (const call of running) callFor(call.id)?.end?.(call, ctx);
      readyAt.clear();
      pending = [];
      running = [];
    },

    /** `inv:call:...` of `player`. Returns { ok, reason }. */
    onAction(player, action) {
      if (action.type !== 'call') return null;
      // Own keys only: `constructor` resolves through the prototype to a free call.
      if (!Object.hasOwn(SUPPORT_CALLS, action.id)) return { ok: false, reason: 'call' };
      const rule = SUPPORT_CALLS[action.id], module = callFor(action.id);
      if (!rule || !module) return { ok: false, reason: 'call' };
      if (player.state !== 'alive') return { ok: false, reason: 'dead' };
      if (!policy.callsOf(player.id).includes(action.id)) return { ok: false, reason: 'belt' };
      const x = action.x + 0.5, z = action.z + 0.5, size = engine.world.dimensions;
      if (size && (x < 1 || z < 1 || x > size.sx - 1 || z > size.sz - 1)) return { ok: false, reason: 'bounds' };
      if (Math.hypot(player.x - x, player.z - z) > CALL_RANGE) return { ok: false, reason: 'range' };
      const now = engine.now;
      if (now < (readyAt.get(action.id) ?? 0)) return { ok: false, reason: 'cooldown' };
      if (!policy.economy.spend(costOf(rule))) return { ok: false, reason: 'supply' };
      readyAt.set(action.id, now + rule.cooldownMs * (policy.terms?.callPace ?? 1));
      const y = landingY(policy.units.api, x, action.y, z);
      launch(player, action.id, x, y, z, action.yaw);
      return { ok: true, reason: null };
    },

    /** One call for free (debug): `turn` is its heading in 1/256 turns. */
    place(player, id, x, z, turn) {
      if (!Object.hasOwn(SUPPORT_CALLS, id)) return { ok: false, reason: 'call' };
      const cx = Math.floor(x) + 0.5, cz = Math.floor(z) + 0.5;
      launch(player, id, cx, policy.units.api.groundY(cx, cz), cz, turn & 255);
      return { ok: true, reason: null };
    },

    tick(dt) {
      const now = engine.now;
      if (pending.length) {
        const due = pending.filter(call => call.at <= now);
        if (due.length) {
          pending = pending.filter(call => call.at > now);
          for (const call of due) {
            // A module that returns true from execute keeps running through tick().
            if (callFor(call.id)?.execute(call, ctx) === true) running.push(call);
          }
        }
      }
      if (running.length) running = running.filter(call => callFor(call.id)?.tick?.(call, dt, ctx) === true);
    },

    snapshot() {
      const out = {};
      for (const [id, rule] of Object.entries(SUPPORT_CALLS)) out[id] = { cost: costOf(rule), readyAt: Math.round(readyAt.get(id) ?? 0) };
      for (const call of running) {
        const row = callFor(call.id)?.row?.(call);
        if (row && out[call.id]) (out[call.id].active ??= []).push(row);
      }
      return out;
    },
  };
}
