/**
 * flagship: the REQUIEM battleship(s) (docs/invasion-extras/flagship.md).
 * This file decides when ships descend — a lone vanguard in Wave 9, a two-ship battle squadron in the Wave 12 finale,
 * and recurring ships/squadrons in Encore — while ship.js flies each hull, fires its guns and cuts blocks with its eye.
 * Numbers: shared/invasion/extras/flagship.js.
 */
import { FLAGSHIP } from '../../../../../../shared/invasion/extras/flagship.js';
import { INVASION_RULES } from '../../../../../../shared/invasion/rules.js';
import { mulberry32 } from '../../../../../../shared/noise.js';
import { hurtUnit } from '../../support/blast.js';
import { createShip, round2 } from './ship.js';

const F = FLAGSHIP;
const TAGS = Object.freeze(['I', 'II', 'III']);

export function create(policy) {
  /** Pending launches for this wave: [{ cue, slot, hpFactor, tag, at: null | number, hold: boolean }]. */
  let pending = [], ships = [], rand = mulberry32(1), launchedCount = 0;

  const isVanguard = n => n === F.vanguard.wave;
  const isFinale = n => n === INVASION_RULES.waves;
  const inEncore = n => n >= F.encore.from && (n - F.encore.from) % F.encore.every === 0;

  function freeSlot(preferred = null) {
    const used = new Set(ships.filter(s => s.u.alive).map(s => s.slot));
    if (preferred !== null && !used.has(preferred)) return preferred;
    const order = ships.length === 0 ? [0, 1, 2, 3] : [1, 2, 3, 0];
    for (const s of order) if (!used.has(s)) return s;
    return 0;
  }

  function launch(opts = {}) {
    if (ships.length >= F.maxShips || policy.finale?.active || !policy.lines.frontLine()) return null;
    const slot = freeSlot(opts.slot ?? null);
    const created = createShip(policy, { rand, slot, hpFactor: opts.hpFactor ?? 1, tag: opts.tag ?? '' });
    if (!created) return null;
    ships.push(created);
    launchedCount++;
    return created;
  }

  function bossState() {
    let seen = false, below = false, dying = false;
    for (const u of policy.units.units.values()) {
      if (u.type !== INVASION_RULES.director.boss) continue;
      seen = true;
      if (u.hp <= u.maxHp * F.bossBelow) below = true;
      if (u.data.mode === 'dying') dying = true;
    }
    return { seen, below, dying, felled: !seen && !!policy.finale?.felled };
  }

  /** Whether a queued ship's tactical cue has fired. */
  function cued(entry) {
    const { waves, units } = policy;
    const empty = !waves.queue.length && !units.mobileCount;
    if (empty) return true;
    if (entry.cue === 'vanguard') return waves.pushIndex >= F.vanguard.push;
    if (entry.cue === 'finale1') {
      const b = bossState();
      return waves.pushIndex >= F.push || b.below || b.dying || b.felled;
    }
    if (entry.cue === 'finale2') {
      const b = bossState();
      // Second ship joins on the final push, when the CATHEDRAL is hurt/falling, or once Ship I is going down / gone.
      const firstDown = launchedCount > 0 && !ships.some(s => s.flying);
      return waves.pushIndex >= F.secondPush || b.below || b.dying || b.felled || firstDown;
    }
    return false;
  }

  return {
    /** Tests and tools. */
    get ship() { return ships[0] ?? null; },
    get ships() { return ships; },
    get due() {
      if (!pending.length) return null;
      return pending[0].at !== null ? pending[0].at : 'waiting';
    },
    get queued() { return pending.length; },
    /** Tests & debug skip: this wave goes without unlaunched ships. */
    skip() { pending = []; },
    reset() { pending = []; ships = []; launchedCount = 0; },
    onWave(n, phase) {
      pending = [];
      launchedCount = 0;
      if (phase !== 'assault') return;
      rand = mulberry32(((policy.waves.seed ?? 1) ^ Math.imul(n, 0x5e9)) >>> 0);
      if (isVanguard(n)) {
        pending.push({ cue: 'vanguard', slot: 0, hpFactor: F.vanguard.hpFactor, tag: '', at: null, hold: true });
      } else if (isFinale(n)) {
        pending.push({ cue: 'finale1', slot: 1, hpFactor: F.finaleHpFactor, tag: 'I', at: null, hold: true });
        if (F.finaleShips >= 2) {
          pending.push({ cue: 'finale2', slot: 2, hpFactor: F.finaleHpFactor, tag: 'II', at: null, hold: true });
        }
      } else if (inEncore(n)) {
        const pair = n >= F.encore.pairFrom;
        pending.push({ cue: 'timed', slot: pair ? 1 : 0, hpFactor: pair ? F.finaleHpFactor : 1, tag: pair ? 'I' : '', at: policy.now + F.encore.afterMs, hold: false });
        if (pair) {
          pending.push({ cue: 'timed', slot: 2, hpFactor: F.finaleHpFactor, tag: 'II', at: policy.now + F.encore.afterMs + F.encore.pairGapMs, hold: false });
        }
      }
    },
    // Campaign flagship waves (Wave 9 vanguard & Wave 12 finale) hold until their ship(s) are brought down.
    // Encore waves cleared before a timed ship arrives go without it; an already-flying ship always holds the wave.
    onHold: () => pending.some(e => e.hold) || ships.some(s => s.u.alive),
    tick(seconds) {
      for (let i = 0; i < pending.length; i++) {
        const entry = pending[i];
        if (entry.at === null && cued(entry)) entry.at = policy.now + F.delayMs;
      }
      if (pending.length) {
        const ready = [];
        pending = pending.filter(entry => {
          if (entry.at !== null && policy.now >= entry.at) { ready.push(entry); return false; }
          return true;
        });
        for (const entry of ready) launch(entry);
      }
      for (let i = ships.length - 1; i >= 0; i--) {
        const s = ships[i];
        if (s.u.alive) s.tick(seconds);
        else ships.splice(i, 1);
      }
    },
    debug([what, arg]) {
      if (what === 'go') {
        if (ships.length) return { ok: false, reason: 'busy' };
        return { ok: !!launch({ slot: 0 }), reason: 'busy' };
      }
      if (what === 'add') {
        if (ships.length >= F.maxShips) return { ok: false, reason: 'full' };
        // When spawning a second ship alongside an untagged solo ship, tag both cleanly.
        if (ships.length === 1 && !ships[0].u.data.bossTag) { ships[0].tag = 'I'; ships[0].u.data.bossTag = 'I'; }
        const tag = TAGS[ships.length] ?? String(ships.length + 1);
        return { ok: !!launch({ slot: ships.length === 0 ? 1 : ships.length === 1 ? 2 : 3, tag }), reason: 'full' };
      }
      if (what === 'fleet') {
        const want = Math.max(2, Math.min(F.maxShips, Number(arg) || 2));
        let made = 0;
        for (let i = ships.length; i < want; i++) {
          const slot = i === 0 ? 1 : i === 1 ? 2 : 3;
          if (launch({ slot, hpFactor: F.finaleHpFactor, tag: TAGS[i] ?? String(i + 1) })) made++;
        }
        return { ok: made > 0, reason: 'full' };
      }
      const flying = ships.filter(s => s.flying);
      if (!flying.length) return { ok: false, reason: 'no flagship' };
      if (what === 'down') flying.forEach(s => s.bringDown());
      else if (what === 'run') flying.forEach(s => s.skip());
      else if (what === 'eye') {
        if (arg === 'all') flying.forEach(s => s.openEye());
        else flying[0].openEye();
      } else if (what === 'salvo') flying.forEach(s => s.salvo());
      else if (what === 'pods') flying[0].pods();
      else if (what === 'near') flying.forEach(s => s.closer());
      else if (what === 'gun') policy.units.api.hurtPart(flying[0].u, `gun${String(arg ?? 'a').toUpperCase()}`, Infinity);
      else return { ok: false, reason: 'go add fleet run eye salvo pods near gun_<a|b|c> down' };
      return { ok: true, reason: null };
    },
    snapshot() {
      const alive = ships.filter(s => s.u.alive);
      if (!alive.length) return null;
      return {
        n: alive[0].u.n, p: alive[0].phase,
        ships: alive.map(s => ({ n: s.u.n, p: s.phase, ...(s.tag ? { tag: s.tag } : {}) })),
      };
    },
    api: {
      /** Campaign waves are not over while any ship is still pending or flying. */
      get pending() { return pending.length > 0 || ships.some(s => s.flying); },
      get sinking() { return ships.some(s => s.u.alive && !s.flying); },
      get count() { return ships.filter(s => s.u.alive).length; },
      /** A bomb on its way to (x, z) meets a hull first: it bursts up there. */
      stopsBomb(ctx, owner, x, z, { radius, damage, key, style, cls = 'he' }) {
        const hit = ships.find(s => s.over(x, z));
        if (!hit) return false;
        const { u } = hit, point = [round2(x), round2(u.y + 20), round2(z)];
        hurtUnit(ctx, u, damage, owner, key, { cls, zone: 'hull', point });
        ctx.fx('boom', ...point, radius, style);
        return true;
      },
    },
  };
}
