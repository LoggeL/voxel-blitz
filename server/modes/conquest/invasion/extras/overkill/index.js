// Extra 'overkill', the style meter: every human soldier has a rank that varied, daring kills raise and that drains
// when nothing happens. Tricks are recognised in ./tricks.js; names and numbers: shared/invasion/extras/overkill.js.
// The top rank pulls ALL STOPS OUT for that soldier, enough good ranks at once are a TUTTI for the whole line.
// It only plays during assaults; every wave starts at D.
import { OVERKILL, RANKS, TOP_RANK, TRICKS, TRICK_INDEX, barAt, rankAt } from '../../../../../../shared/invasion/extras/overkill.js';
import { INVASION_ELITES, killFactor } from '../../../../../../shared/invasion/rules.js';
import { CALLS, DEFENCE, isHoleInOne, isWater, readTricks, recordKill } from './tricks.js';

const R = OVERKILL;

export function create(policy) {
  let meters = new Map(), wounds = new WeakMap(), kills = [], extra = [];
  let tuttiUntil = 0, tuttiRest = 0, handsAt = 0, waveBest = null, matchBest = null, bestRank = null, hold = false;
  /** Supply paid in this wave, and the most soldiers at once: coming back as somebody new opens no new purse. */
  let purse = 0, crowd = 0;

  const now = () => policy.now;
  const human = who => !!who && !who.bot && !who.npcRole && !who.unitBody && who.id !== undefined && policy._entities?.get(String(who.id)) === who;
  const playing = () => policy.phase === 'live' && policy.waves?.phase === 'assault' && !policy.finale?.locked;

  function meterOf(id) {
    const entity = policy._entities?.get(String(id));
    if (!human(entity)) return null;
    let m = meters.get(entity.id);
    if (!m) {
      meters.set(entity.id, m = { id: String(entity.id), value: 0, rank: 0, chain: 0, lastAt: -Infinity, hp: entity.hp, deadAt: -Infinity,
        stopsUntil: 0, restUntil: 0, paid: 0, last: [], done: new Map(), runs: new Map(), tools: new Map(), domino: null });
    }
    m.name = String(entity.name ?? entity.id);
    crowd = Math.max(crowd, policy.humanCount());
    return m;
  }

  // --- the meter -----------------------------------------------------------

  function set(m, value) {
    m.value = Math.max(0, Math.min(R.max, value));
    m.rank = rankAt(m.value);
    if (m.rank > (bestRank?.rank ?? 0)) bestRank = { rank: m.rank, name: m.name };
  }

  /** Style shown: the chain grows, nothing drains for a moment. */
  function shine(m, points) {
    m.chain = now() - m.lastAt < R.chainMs ? m.chain + 1 : 1;
    m.lastAt = now();
    set(m, m.value + points);
  }

  /** What a kill with `key` is worth: the same weapon over and over bores the audience. */
  function freshness(m, key) {
    const same = m.last.filter(k => k === key).length;
    m.last.push(key);
    if (m.last.length > R.boredom.memory) m.last.shift();
    return Math.max(R.boredom.floor, 1 - R.boredom.cut * same);
  }

  /** `worth`: supply the machines in it paid; undefined for the tricks of other extras. */
  function award(m, id, { n = 0, worth, more = false } = {}) {
    const index = TRICK_INDEX[id], t = TRICKS[index], at = now();
    if (!t) return false;
    let done = m.done.get(id);
    if (!done || at - done.at > R.forgetMs) m.done.set(id, done = { n: 0, at });
    // The next step of a run that is still growing is the same trick, not a repetition.
    const worn = R.repeat[Math.min(R.repeat.length - 1, more ? Math.max(0, done.n - 1) : done.n)];
    if (!more) done.n++;
    done.at = at;
    const size = t.points + t.per * Math.max(0, n - (t.steps?.[0] ?? n)), points = Math.round((more ? size - t.points * 0.5 : size) * worn);
    shine(m, points);
    const due = Math.min(t.supply * worn, worth === undefined ? t.supply : worth * R.supply.share, R.supply.perWave - m.paid, R.supply.perWave * crowd - purse);
    const paid = due >= 1 ? policy.economy.income(due) : 0;
    m.paid += paid;
    purse += paid;
    policy.fx.push(['x_overkill_trick', m.id, index, points, n, paid]);
    const show = { id: m.id, name: m.name, trick: index, n, size };
    if (!waveBest || size > waveBest.size) waveBest = show;
    if (!matchBest || size > matchBest.size) matchBest = show;
    return true;
  }

  // --- the top of it -------------------------------------------------------

  /** Whose hands are twice as fast right now. Only on a change: the engine reads player.reloadRate at every reload. */
  function hands() {
    const at = now(), all = tuttiUntil > at;
    for (const p of policy._entities?.values() ?? []) {
      if (p.unitBody || p.npcRole) continue;
      const rate = all || (meters.get(p.id)?.stopsUntil ?? 0) > at ? R.stops.reload : 1;
      if (rate !== 1 || p.overkillHands) p.reloadRate = rate;
      p.overkillHands = rate !== 1;
    }
  }

  function pullStops(m) {
    m.stopsUntil = Math.round(now() + R.stops.ms);
    m.restUntil = m.stopsUntil + R.stops.restMs;
    policy.fx.push(['x_overkill_stops', m.id, R.stops.ms]);
    hands();
  }

  function endStops(m) {
    m.stopsUntil = 0;
    set(m, Math.min(m.value, R.stops.after));
    hands();
  }

  /** Enough of the squad near the top at the same moment, and everybody plays. */
  function tutti(force = false) {
    const at = now(), humans = policy.humanCount();
    if (!force) {
      if (at < tuttiRest || tuttiUntil > at || !humans) return;
      const need = Math.min(R.tutti.soldiers, humans), from = humans === 1 ? TOP_RANK : R.tutti.rank;
      let high = 0;
      for (const m of meters.values()) if (m.rank >= from && policy._entities.get(m.id)?.state === 'alive') high++;
      if (high < need) return;
    }
    tuttiUntil = Math.round(at + R.tutti.ms);
    tuttiRest = tuttiUntil + R.tutti.restMs;
    policy.fx.push(['x_overkill_tutti', R.tutti.ms, humans, policy.economy.income(R.tutti.supply)]);
    hands();
  }

  // --- reading the fight ---------------------------------------------------

  function flush() {
    if (extra.length) { for (const [m, id, worth] of extra) award(m, id, { worth }); extra = []; }
    if (!kills.length) return;
    const list = kills, byMeter = new Map();
    kills = [];
    for (const k of list) { const mine = byMeter.get(k.m); if (mine) mine.push(k.row); else byMeter.set(k.m, [k.row]); }
    for (const [m, rows] of byMeter) {
      let points = 0;
      for (const k of rows) {
        const base = R.kill[k.def.boss ? 'boss' : k.def.armor] ?? R.kill.light;
        points += base * (CALLS.has(k.key) ? R.call : freshness(m, k.choir ? 'choir' : k.key));
      }
      shine(m, points);
      m.chain += rows.length - 1;
      for (const t of readTricks(m, rows, now())) award(m, t.id, t);
    }
  }

  const worthOf = u => (u.def.supply ?? 0) * (u.elite ? INVASION_ELITES.supply : 1) * killFactor(policy.waves.wave, policy.waves.scale);

  function endWave() {
    for (const m of meters.values()) {
      Object.assign(m, { value: 0, rank: 0, chain: 0, lastAt: -Infinity, stopsUntil: 0, restUntil: 0, paid: 0, last: [], domino: null });
      m.done.clear(); m.runs.clear(); m.tools.clear();
    }
    kills = []; extra = []; waveBest = null; hold = false;
    purse = crowd = 0;
    tuttiUntil = tuttiRest = 0;
    hands();
  }

  return {
    api: {
      /** Another extra's toy did something worth a name. False outside an assault, for bots and for unknown ids. */
      trick(playerId, id) {
        const m = playing() && TRICK_INDEX[id] !== undefined ? meterOf(playerId) : null;
        return !!m && award(m, id);
      },
      /** For the after-action report: { trick: { id, n, name } | null, rank: { rank, name } | null }, or null. */
      report: () => (matchBest || bestRank ? {
        trick: matchBest ? { id: TRICKS[matchBest.trick].id, n: matchBest.n, name: matchBest.name } : null, rank: bestRank } : null),
    },

    reset() {
      endWave();
      meters = new Map(); wounds = new WeakMap();
      matchBest = bestRank = null;
    },

    onWave(n, phase) { if (phase === 'build') endWave(); },

    onUnitDamage(u, info, value) {
      const by = info.attacker;
      if (!by || by.bot || by.unitBody || !(value > 0) || DEFENCE.has(info.weapon) || !human(by)) return;
      const wound = wounds.get(u);
      if (wound) { wound.id = by.id; wound.at = now(); } else wounds.set(u, { id: by.id, at: now() });
      if (info.explosive && playing() && isHoleInOne(u, info, value)) {
        const m = meterOf(by.id);
        if (!extra.some(row => row[0] === m && row[1] === 'holeinone')) extra.push([m, 'holeinone', worthOf(u)]);
      }
    },

    onPartDestroyed(u, zoneId, info) {
      if (playing() && human(info?.attacker) && !DEFENCE.has(info.weapon)) shine(meterOf(info.attacker.id), R.part);
    },

    onUnitDead(u, { silent, killer, weapon }) {
      if (silent || !playing()) return;
      const wound = wounds.get(u);
      if (isWater(weapon)) {
        const m = wound && now() - wound.at <= R.woundMs ? meterOf(wound.id) : null;
        if (m && !extra.some(row => row[0] === m && row[1] === 'baptism')) extra.push([m, 'baptism', worthOf(u)]);
        return;
      }
      // A built gun's kills are its builder's for the score, not for the show.
      if (!human(killer) || DEFENCE.has(weapon)) return;
      const m = meterOf(killer.id);
      if (killer.state !== 'alive' && now() - m.deadAt > R.graveMs) return;
      kills.push({ m, row: Object.assign(recordKill(u, killer, weapon, { now: now(), hurtAt: wound?.at ?? now() }), { worth: worthOf(u) }) });
    },

    onSoldierDown(victim) {
      const m = meters.get(victim.id);
      if (!m) { if (human(victim)) meterOf(victim.id).deadAt = now(); return; }
      m.deadAt = now();
      m.chain = 0;
      if (m.stopsUntil) endStops(m);
      set(m, m.value * R.death);
    },

    tick(seconds) {
      const at = now();
      flush();
      if (tuttiUntil && at >= tuttiUntil) { tuttiUntil = 0; hands(); }
      // Somebody who joins or comes back in the middle of it plays along.
      else if (tuttiUntil && at >= handsAt) { handsAt = at + 500; hands(); }
      if (!meters.size) return;
      const open = playing();
      for (const [id, m] of meters) {
        const p = policy._entities.get(id);
        if (!p) { meters.delete(id); continue; }
        if (p.hp < m.hp && p.state === 'alive') set(m, m.value - (m.hp - p.hp) * R.hurt);
        m.hp = p.hp;
        if (m.stopsUntil && at >= m.stopsUntil) endStops(m);
        if (hold) continue;
        if (!m.stopsUntil && !tuttiUntil && m.value > 0 && at - m.lastAt > R.graceMs) set(m, m.value - RANKS[m.rank].drain * seconds);
        if (at - m.lastAt > R.chainMs) m.chain = 0;
        if (open && m.rank === TOP_RANK && !m.stopsUntil && at >= m.restUntil && p.state === 'alive') pullStops(m);
      }
      if (open && !hold) tutti();
    },

    onWaveCleared(n) {
      flush();
      if (waveBest) policy.fx.push(['x_overkill_wave', n, waveBest.trick, waveBest.n, waveBest.id]);
    },

    /** overkill_<d|c|b|a|s|ss> sets the rank and stops the drain, overkill_<trick>[_<n>], overkill_stops, _tutti, _wave, _go (drain again). */
    debug([what, count], player) {
      const m = meterOf(player.id), rank = RANKS.findIndex(r => r.letter.toLowerCase() === what);
      if (!m) return { ok: false, reason: 'arg' };
      if (rank >= 0) {
        hold = true;
        m.lastAt = now();
        set(m, (RANKS[rank].at * 2 + (RANKS[rank + 1]?.at ?? R.max)) / 3);
      } else if (TRICK_INDEX[what] !== undefined) award(m, what, { n: Math.trunc(Number(count)) || 0 });
      else if (what === 'stops') { set(m, R.max); pullStops(m); }
      else if (what === 'tutti') tutti(true);
      else if (what === 'wave') this.onWaveCleared(policy.waves.wave);
      else if (what === 'go') hold = false;
      else return { ok: false, reason: 'arg' };
      return { ok: true, reason: null };
    },

    snapshot() {
      const rows = [];
      for (const m of meters.values()) if (m.value > 0 || m.stopsUntil) rows.push([m.id, m.rank, Math.round(barAt(m.value) * 100), m.chain, m.stopsUntil]);
      return rows.length || tuttiUntil ? { r: rows, t: tuttiUntil } : null;
    },
  };
}
