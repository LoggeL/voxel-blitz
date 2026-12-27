/**
 * The extras of Invasion: self-contained pieces of content, one folder each. InvasionPolicy creates them all and
 * calls their hooks; none of them knows the others.
 *
 * extras/<id>/index.js exports `create(policy)` and returns an object with any of
 *   reset()                               a new match (the policy's other systems are already reset)
 *   tick(seconds)                         every live tick, after the other systems
 *   onWave(n, phase)                      phase 'build' (n = the wave to come) or 'assault' (n has begun)
 *   onLineLost(line, next)                the front fell and the previous line can be evacuated
 *   onWaveCleared(n, held)                before the wave bonus is paid
 *   onPlan(plan)                          director.js planWave() has written the plan of plan.wave: change it in place. Asked
 *                                         for the forecast of the build phase and again when the assault begins, so the same
 *                                         match seed has to give the same change.
 *   onMould(def, opts)                    a unit is about to be built: { scale, hp, damage, worth } as factors, or nothing.
 *                                         The first extra that answers has it; hit zones and picture follow the scale.
 *   onVictory(n)                          the last wave is down; return true to keep the match going
 *   onHold()                              true while the wave must not end although no unit of it is left (director.js)
 *   onOverrun(n)                          the last line fell in wave n; return true when the module ends the match itself
 *   onUnitSpawn(u, opts)                  a unit has entered (behavior.spawn has run)
 *   onUnitDamage(u, info, value)          return a number to replace the damage; info as in behavior.onDamage
 *   onPartDestroyed(u, zoneId, info)
 *   onUnitDead(u, { silent, killer, weapon })
 *   onSoldierDown(victim, killer, context)
 *   onAction(player, verb, args)          `inv:x:<id>:<verb>[:<arg>...]`; return { ok, reason }.
 *                                         The player is in the match, and alive unless `whileDead` lists the verb.
 *   debug(args, player)                   `inv:debug:x:<id>[_<arg>...]`; return { ok, reason }
 *   snapshot()                            small plain value for match.conquest.invasion.x.<id>, or null to stay out of it
 * and optionally `api`: what other code may call, as policy.extras.get('<id>').
 *
 * A hook that throws is logged and does not take the room's tick down.
 */
import * as litany from './litany/index.js';
import * as overkill from './overkill/index.js';
import * as calls from './calls/index.js';
import * as contraptions from './contraptions/index.js';
import * as bestiary from './bestiary/index.js';
import * as airship from './airship/index.js';
import * as flagship from './flagship/index.js';
import * as strider from './strider/index.js';
import * as bertha from './bertha/index.js';
import * as relics from './relics/index.js';
import * as encore from './encore/index.js';
import * as sortie from './sortie/index.js';

const MODULES = Object.freeze({ litany, overkill, calls, contraptions, bestiary, airship, flagship, strider, bertha, relics, encore, sortie });
export const EXTRA_IDS = Object.freeze(Object.keys(MODULES));

export function createExtras(policy) {
  const entries = EXTRA_IDS.map(id => ({ id, instance: MODULES[id].create(policy) ?? {}, errors: 0 }));
  const byId = new Map(entries.map(entry => [entry.id, entry]));
  const run = (entry, hook, args) => {
    const fn = entry.instance[hook];
    if (typeof fn !== 'function') return undefined;
    try { return fn.apply(entry.instance, args); } catch (error) {
      if (++entry.errors <= 5) console.error(`[invasion] extras/${entry.id}.${hook}:`, error);
      extras.lastError = error;
      return undefined;
    }
  };
  const extras = {
    lastError: null,
    get: id => byId.get(id)?.instance.api ?? null,
    /** The module itself (tests). */
    module: id => byId.get(id)?.instance ?? null,
    call(hook, ...args) { for (const entry of entries) run(entry, hook, args); },
    /** True as soon as one module answers true; the others are not asked. */
    any(hook, ...args) { return entries.some(entry => run(entry, hook, args) === true); },
    /** The first answer that is not null or undefined; the others are not asked. */
    first(hook, ...args) {
      for (const entry of entries) { const value = run(entry, hook, args); if (value !== undefined && value !== null) return value; }
      return null;
    },
    /** Every module may change the value in turn. */
    fold(hook, value, ...args) {
      for (const entry of entries) {
        const next = run(entry, hook, [...args, value]);
        if (Number.isFinite(next)) value = next;
      }
      return value;
    },
    onAction(player, action) {
      const entry = byId.get(action.id);
      if (!entry?.instance.onAction) return { ok: false, reason: 'action' };
      if (player.state !== 'alive' && !entry.instance.whileDead?.includes(action.verb)) return { ok: false, reason: 'dead' };
      return run(entry, 'onAction', [player, action.verb, action.args]) ?? { ok: false, reason: 'action' };
    },
    debug(arg, player) {
      const [id, ...args] = String(arg ?? '').split('_'), entry = byId.get(id);
      if (!entry?.instance.debug) return { ok: false, reason: 'arg' };
      return run(entry, 'debug', [args, player]) ?? { ok: false, reason: 'arg' };
    },
    snapshot() {
      let out = null;
      for (const entry of entries) {
        const value = run(entry, 'snapshot', []);
        if (value !== undefined && value !== null) (out ??= {})[entry.id] = value;
      }
      return out ? { x: out } : {};
    },
  };
  return extras;
}
