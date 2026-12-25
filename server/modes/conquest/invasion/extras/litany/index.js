/**
 * LITANY: from wave 3 on, about two of three waves are sung to a rule that changes all of it. It is announced when the
 * build phase before the wave begins, holds until the last machine of that wave is down, and pays a little supply.
 * The rules live in ./rules/, one file each; the table and the numbers in shared/invasion/extras/litany.js.
 *
 * A rule is `create(kit, def)` and returns any of
 *   plan(plan)               before the wave: change what comes (director.js planWave)
 *   mould(def)               a unit is about to be built: { scale, hp, damage, worth }
 *   start(), stop()          stop leaves no trace on the units that are still about
 *   tick(seconds), spawn(u, opts), damage(u, info, value) -> number, dead(u, info), snapshot() -> extra fields
 *   toll()                   debug: whatever the rule does every now and then, now
 *   broken()                 its machine was destroyed (`engine` in the table, ./engine.js); stop() follows
 *
 * Wire: ['x_litany_next', index, wave] announced, ['x_litany_on', index, wave] in force,
 * ['x_litany_done', index, supply] paid; index is the place in LITANIES. What a rule sends is listed in its file.
 * State: x.litany = { id, wave, on: 0 | 1, ... } (shared/invasion/extras/litany.js).
 * Debug: inv:debug:x:litany_<id> (now, or for the wave to come), litany_off, litany_toll.
 */
import { LITANIES, LITANY_RULES, litanyDef } from '../../../../../../shared/invasion/extras/litany.js';
import { UNIT_FLAG } from '../../../../../../shared/invasion/wire.js';
import { LitanyDraw } from './draw.js';
import { create as createEngine } from './engine.js';
import * as gravity from './rules/gravity.js';
import * as helium from './rules/helium.js';
import * as giants from './rules/giants.js';
import * as martyrdom from './rules/martyrdom.js';
import * as vigil from './rules/vigil.js';
import * as hour from './rules/hour.js';
import * as procession from './rules/procession.js';
import * as oil from './rules/oil.js';

const RULES = { gravity, helium, giants, martyrdom, vigil, hour, procession, oil };
/** They change their hit boxes or keep their own spacing: never resized. With the thief they also keep out of a column. */
const SHAPED = new Set(['rosary', 'mimic']), LONERS = new Set([...SHAPED, 'tithe']);
const round2 = n => Math.round(n * 100) / 100;

export function create(policy) {
  const units = policy.units, draw = new LitanyDraw();
  const kit = {
    policy, units, api: units.api, engine: policy.engine,
    get now() { return policy.now; },
    rand: () => units.rand(),
    between: ([a, b]) => a + (b - a) * units.rand(),
    fx: (what, ...args) => policy.fx.push([`x_litany_${what}`, ...args.map(n => (Number.isFinite(n) ? round2(n) : n))]),
    /** Does this unit take part? Emplacements and bosses keep their own script. */
    common: u => u.alive && !u.def.static && !u.def.boss,
    loner: u => LONERS.has(u.type),
    act(u, on) { if (on) u.marks |= UNIT_FLAG.act; else u.marks &= ~UNIT_FLAG.act; },
  };
  const rules = Object.fromEntries(LITANIES.map(def => [def.id, RULES[def.id].create(kit, def)]));
  /** The machine is down: what it held up falls, and the supply for the litany is paid at once. */
  const engine = createEngine(kit, () => {
    const { id, wave } = on;
    rules[id].broken?.();
    stop();
    return pay(id, wave);
  });
  const indexOf = id => LITANIES.findIndex(def => def.id === id);

  /** In force, announced, and just over but not paid yet: { id, wave } or null. */
  let on = null, next = null, done = null;
  let forced = null, seeded = null;

  const pick = (wave, character = null) => {
    if (seeded !== policy.waves.seed) draw.reset(seeded = policy.waves.seed);
    return forced !== null ? forced || null : draw.of(wave, character);
  };

  function start(id, wave) {
    on = { id, wave };
    next = null;
    policy.bodyRules = litanyDef(id).body;
    rules[id].start?.();
    if (litanyDef(id).engine) engine.start();
    kit.fx('on', indexOf(id), wave);
  }

  function pay(id, wave) {
    const { base, perWave } = LITANY_RULES.bonus, paid = policy.economy.income(base + perWave * wave);
    kit.fx('done', indexOf(id), paid);
    return paid;
  }

  function stop() {
    if (!on) return;
    const { id } = on;
    on = null;
    policy.bodyRules = null;
    engine.stop();
    rules[id].stop?.();
    for (const u of units.units.values()) {
      units.api.speedMul(u, 'litany', 1);
      kit.act(u, false);
    }
  }

  const replan = () => {
    const waves = policy.waves;
    if (waves.phase === 'build' && waves.plan) waves.plan = waves._plan(waves.wave + 1);
  };

  function announce(wave, character) {
    const id = pick(wave, character);
    next = id ? { id, wave } : null;
    if (id) kit.fx('next', indexOf(id), wave);
  }

  /** Sing `id` (null: nothing): at once while a wave is on, else to the wave to come. Also holds for the next wave that starts. */
  function force(id) {
    if (id !== null && !rules[id]) return false;
    forced = id ?? '';
    const { phase, wave, plan } = policy.waves;
    if (phase === 'assault') {
      stop();
      if (id) start(id, wave);
    } else if (phase === 'build') {
      replan();
      announce(wave + 1, plan?.character);
    }
    return true;
  }

  return {
    reset() {
      stop();
      engine.reset();
      on = next = done = forced = seeded = null;
      for (const rule of Object.values(rules)) rule.reset?.();
    },

    onPlan(plan) {
      const id = pick(plan.wave, plan.character);
      if (id) rules[id].plan?.(plan);
    },

    onWave(n, phase) {
      const character = policy.waves.plan?.character ?? null;
      if (phase === 'build') {
        // The director opens the next build phase before the policy hears that the wave is over: the bonus follows then.
        if (on) { done = on; stop(); }
        announce(n, character);
        return;
      }
      stop();
      done = null;
      const id = pick(n, character);
      forced = null;
      next = null;
      if (id) start(id, n);
    },

    onWaveCleared(n) {
      if (on?.wave === n) { done = on; stop(); }
      if (done?.wave !== n) return;
      pay(done.id, n);
      done = null;
    },

    tick(seconds) {
      if (!on) return;
      // The Choir has lost its voice: nothing new starts while it goes down (finale.js).
      if (policy.finale.active) { done = on; stop(); return; }
      rules[on.id].tick?.(seconds);
      engine.tick();
    },

    onMould: def => (on && !def.static && !def.boss && !SHAPED.has(def.id) ? rules[on.id].mould?.(def) ?? null : null),
    onUnitSpawn(u, opts) { if (on && kit.common(u)) rules[on.id].spawn?.(u, opts); },
    onUnitDamage: (u, info, value) => (on ? rules[on.id].damage?.(u, info, value) : undefined),
    onUnitDead(u, info) { if (on && !engine.dead(u, info)) rules[on.id].dead?.(u, info); },

    debug([what]) {
      if (what === 'off') return { ok: force(null), reason: 'arg' };
      if (what === 'toll') { if (on) rules[on.id].toll?.(); return { ok: !!on, reason: 'phase' }; }
      return { ok: !!rules[what] && force(what), reason: 'arg' };
    },

    snapshot: () => (on ? { ...on, on: 1, ...rules[on.id].snapshot?.(), ...engine.snapshot() } : next ? { ...next, on: 0 } : null),

    api: Object.freeze({
      /** The id in force, or null. */
      current: () => on?.id ?? null,
      /** The id announced for the wave to come, or null. */
      next: () => next?.id ?? null,
      list: Object.freeze(LITANIES.map(def => def.id)),
      force,
      /** The id the book gives `wave`, or null for a silent one. Waves past the twelfth may name their `character`. */
      draw(wave, character = null) {
        if (seeded !== policy.waves.seed) draw.reset(seeded = policy.waves.seed);
        return draw.of(wave, character);
      },
    }),
    /** Tests. */
    rules, engine,
  };
}
