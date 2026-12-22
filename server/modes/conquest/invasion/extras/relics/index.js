// RELICS: a heavy, ascended or siege machine sometimes leaves a piece of itself that still works. It stands in the
// field under a shaft of light until somebody walks over it; from then on it is carried in both hands, the gun is
// away, and it is used until its charge is gone. Numbers, state and effects: shared/invasion/extras/relics.js.
//
//   inv:x:relics:use:a[:0]    the primary use (press), inv:x:relics:use:r the letting go of a held one
//   inv:x:relics:use:b[:0]    the secondary (press, and :0 when it is let go of)
//   inv:x:relics:drop         put it down, with the charge it has left
//   inv:debug:x:relics_<id>   one in the sender's hands; relics_lay_<id> in front of the sender; relics_charge_<n>
//
// Every relic (clapper.js, organ.js, saw.js, censer.js) has use(c, what, on) -> { cost } or a refusal, hold(c) per tick
// in the hands, tick(dt) for what it has in the air, and begin / end / idle / busy where it needs them.
import { DEFENDER_TEAM } from '../../../../../../shared/invasion/rules.js';
import { RELICS, RELIC_IDS, RELIC_RULES as RULES } from '../../../../../../shared/invasion/extras/relics.js';
import { round2 } from '../../units/util.js';
import { createKit } from './kit.js';
import { createToss } from './toss.js';
import { createClapper } from './clapper.js';
import { createOrgan } from './organ.js';
import { createSaw } from './saw.js';
import { createCenser } from './censer.js';

const SOLDIER = Object.freeze({ def: Object.freeze({ nav: 'infantry', height: 2 }) });
const SETTLE_MS = 500;
/** A press that arrives this much before the last blow is over still counts: the clocks are not that good. */
const EARLY_MS = 110;

export function create(policy) {
  const kit = createKit(policy);
  const toss = createToss(kit, { onFar });
  const kinds = { clapper: createClapper(kit, toss), organ: createOrgan(kit, toss), saw: createSaw(kit, toss), censer: createCenser(kit, toss) };
  /** id -> { id, relic, x, y, z, charge, level, armedAt, expiresAt, settleAt, by, byUntil } */
  const lying = new Map();
  /** player id -> { player, relic, charge, level, busyUntil, blow, data, gone } */
  const carried = new Map();
  let nextId = 1, left = 0, luck = 0, last = '';

  function onFar(player, u, metres) {
    if (metres < RULES.farMetres) return;
    kit.push('far', String(player.id), metres);
    policy.extras.get('overkill')?.trick?.(player.id, 'homerun');
  }

  const inPlay = id => [...lying.values(), ...carried.values()].some(row => row.relic.id === id);

  function lay(relic, x, y, z, from, extra = {}) {
    const spot = toss.floorNear(SOLDIER, x, y, z) ?? [x, y, z], now = kit.now;
    const row = { id: nextId++, relic, x: spot[0], y: spot[1], z: spot[2], charge: RULES.charge, level: 0,
      armedAt: now + RULES.armMs, expiresAt: now + RULES.lifeMs, settleAt: now + SETTLE_MS, by: null, byUntil: 0, ...extra };
    lying.set(row.id, row);
    kit.push('drop', row.id, relic.code, ...from, row.x, row.y, row.z);
    return row;
  }

  function give(player, relic, charge = RULES.charge, level = 0) {
    const c = { player, relic, charge, level, busyUntil: kit.now + 350, blow: null, data: {}, gone: false };
    carried.set(String(player.id), c);
    kinds[relic.id].begin?.(c);
    if (relic.id === 'saw') c.level = level;
    return c;
  }

  function letGo(c) {
    c.gone = true;
    carried.delete(String(c.player.id));
    kinds[c.relic.id].end?.(c);
  }

  /** Out of the hands and onto the ground, by choice or because they are dead. */
  function putDown(c) {
    letGo(c);
    const p = c.player;
    if (!(c.charge > 3) || ![p.x, p.y, p.z].every(Number.isFinite)) return void kit.push('spent', String(p.id), c.relic.code, p.x, p.y + 1, p.z);
    lay(c.relic, p.x, p.y, p.z, [p.x, p.y + 1.1, p.z], { charge: c.charge, level: c.level, by: String(p.id), byUntil: kit.now + RULES.dropperMs });
  }

  function step(c, seconds) {
    const p = c.player, kind = kinds[c.relic.id];
    if (p.state !== 'alive' || p.vehicleId || policy.engine.entities.get(p.id) !== p) return putDown(c);
    c.charge -= RULES.drain * seconds;
    kind.hold(c);
    if (c.charge > 0) return;
    c.charge = 0;
    if (c.relic.id === 'organ' && c.data.since) kind.use(c, 'r');
    if (kind.busy?.(c) || c.blow || c.data.saw) return;
    letGo(c);
    kit.push('spent', String(p.id), c.relic.code, p.x, p.y + 1.2, p.z);
  }

  function collector(row, now) {
    let best = null, near = RULES.reach;
    for (const p of policy.engine.entities.values()) {
      if (p.bot || p.state !== 'alive' || p.vehicleId || p.npcRole || carried.has(String(p.id))) continue;
      if (row.by === String(p.id) && now < row.byUntil) continue;
      const dy = p.y - row.y, d = Math.hypot(p.x - row.x, p.z - row.z);
      if (d < near && dy >= -RULES.below && dy <= RULES.above && policy.teamFor(p) === DEFENDER_TEAM) { near = d; best = p; }
    }
    return best;
  }

  function lie(row, now) {
    if (now >= row.expiresAt) { lying.delete(row.id); kit.push('gone', row.id); return; }
    if (now >= row.settleAt) {
      // A crater opened under it, or something was built on it.
      row.settleAt = now + SETTLE_MS;
      if (!kit.solid(row.x, row.y - 0.5, row.z) || kit.solid(row.x, row.y + 0.3, row.z)) {
        const spot = toss.floorNear(SOLDIER, row.x, row.y, row.z);
        if (spot) [row.x, row.y, row.z] = spot;
      }
    }
    const p = now >= row.armedAt ? collector(row, now) : null;
    if (!p) return;
    lying.delete(row.id);
    give(p, row.relic, row.charge, row.level);
    kit.push('take', row.id, row.relic.code, String(p.id));
  }

  /** What a wreck leaves, if it leaves anything. */
  function leave(u) {
    const great = kit.great(u);
    if (left <= 0 || policy.finale?.active || policy.finale?.locked || !(great || u.def.armor === 'heavy' || u.elite)) return;
    luck += RULES.chanceStep;
    if (kit.rand() > (great ? RULES.siegeChance : RULES.chance) + luck - RULES.chanceStep) return;
    const free = RELIC_IDS.filter(id => !inPlay(id)), fresh = free.filter(id => id !== last), pool = fresh.length ? fresh : free;
    if (!pool.length) return;
    left--; luck = 0;
    last = pool[Math.floor(kit.rand() * pool.length) % pool.length];
    const y = u.def.nav === 'air' ? policy.units.api.groundY(u.x, u.z) : u.y;
    lay(RELICS[last], u.x - Math.min(3, u.def.radius + 1), y, u.z, [u.x, u.y + u.def.height * 0.6, u.z]);
  }

  return {
    reset() {
      lying.clear();
      for (const c of carried.values()) c.gone = true;
      carried.clear();
      left = luck = 0;
      last = '';
      kit.reset();
      for (const kind of Object.values(kinds)) kind.reset();
    },
    tick(seconds) {
      const now = kit.now;
      for (const row of lying.values()) lie(row, now);
      for (const c of carried.values()) step(c, seconds);
      for (const kind of Object.values(kinds)) kind.tick(seconds);
    },
    onWave(n, phase) {
      if (phase !== 'assault') return;
      const humans = policy.humanCount();
      left = humans ? RULES.perWave[humans > RULES.soloHumans ? 1 : 0] : 0;
    },
    onUnitDamage: (u, info, value) => kit.onUnitDamage(u, value),
    onUnitDead(u, { silent }) { if (!silent) leave(u); },
    onAction(player, verb, args) {
      const c = carried.get(String(player.id));
      if (!c) return { ok: false, reason: 'empty' };
      if (verb === 'drop') { putDown(c); return { ok: true, reason: null }; }
      if (verb !== 'use') return { ok: false, reason: 'action' };
      const [what, on] = args, kind = kinds[c.relic.id];
      if (!['a', 'b', 'r'].includes(what) || player.vehicleId || player.chute > 0) return { ok: false, reason: 'action' };
      if (!(c.charge > 0) && !kind.busy?.(c) && !c.data.saw && !c.data.since) return { ok: false, reason: 'charge' };
      if ((c.blow || kit.now < c.busyUntil - EARLY_MS) && !kind.idle?.(c, what)) return { ok: false, reason: 'cooldown' };
      const done = kind.use(c, what, on);
      if (typeof done === 'string') return { ok: false, reason: done };
      c.charge -= done.cost ?? 0;
      if (!done.quiet) kit.push('use', String(player.id), c.relic.code, what, on === '0' ? 0 : 1);
      return { ok: true, reason: null };
    },
    debug([what, arg], player) {
      if (what === 'charge') {
        const c = carried.get(String(player.id));
        if (c && Number.isFinite(+arg)) c.charge = Math.max(0, Math.min(RULES.charge, +arg));
        return { ok: !!c, reason: c ? null : 'empty' };
      }
      const id = what === 'lay' ? arg : what;
      if (!Object.hasOwn(RELICS, id ?? '')) return { ok: false, reason: 'arg' };
      if (what === 'lay') {
        const x = player.x - Math.sin(player.yaw) * 7, z = player.z - Math.cos(player.yaw) * 7;
        lay(RELICS[id], x, player.y, z, [x, player.y + 5, z]);
        return { ok: true, reason: null };
      }
      if (player.state !== 'alive') return { ok: false, reason: 'dead' };
      const c = carried.get(String(player.id));
      if (c) letGo(c);
      give(player, RELICS[id]);
      kit.push('take', 0, RELICS[id].code, String(player.id));
      return { ok: true, reason: null };
    },
    snapshot() {
      if (!lying.size && !carried.size) return null;
      const out = {};
      if (lying.size) out.l = [...lying.values()].map(r => [r.id, r.relic.code, round2(r.x), r.y, round2(r.z), Math.round(r.expiresAt)]);
      if (carried.size) out.c = [...carried.values()].map(c => [String(c.player.id), c.relic.code, Math.ceil(c.charge), c.level]);
      return out;
    },
    api: {
      /** Both hands are full: no gun, no grenade, no melee (policy.canFire). */
      carrying: player => carried.has(String(player?.id ?? player)),
      /** Share of the Choir's damage that reaches this soldier: it does not like shooting at its own bells. */
      guard: player => (carried.get(String(player?.id))?.relic.guard ? RULES.guard : 1),
    },
    /** Tests. */
    lying, carried, toss,
  };
}
