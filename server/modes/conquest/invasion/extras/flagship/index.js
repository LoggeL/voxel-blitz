/**
 * flagship: the REQUIEM, the battleship that comes down in the last wave (docs/invasion-extras/flagship.md).
 * This file decides when it comes; ship.js flies it and fires its guns. Numbers: shared/invasion/extras/flagship.js.
 * The wave does not end, and the win moment (finale.js) does not begin, before it has fallen.
 */
import { FLAGSHIP } from '../../../../../../shared/invasion/extras/flagship.js';
import { INVASION_RULES } from '../../../../../../shared/invasion/rules.js';
import { mulberry32 } from '../../../../../../shared/noise.js';
import { hurtUnit } from '../../support/blast.js';
import { createShip, round2 } from './ship.js';

const F = FLAGSHIP;

export function create(policy) {
  /** What this wave still owes: null, 'waiting' for its cue, or a server time. */
  let due = null, ship = null, rand = mulberry32(1);

  const last = () => policy.waves.wave === INVASION_RULES.waves;
  const inEncore = n => n >= F.encore.from && (n - F.encore.from) % F.encore.every === 0;

  function launch() {
    if (ship || policy.finale?.active || !policy.lines.frontLine()) return false;
    due = null;
    ship = createShip(policy, { rand });
    return !!ship;
  }

  /** The last wave: its push has come, or the CATHEDRAL is in trouble. */
  function cue() {
    const { waves, units } = policy;
    if (waves.pushIndex >= F.push || (!waves.queue.length && !units.mobileCount)) return true;
    let seen = false;
    for (const u of policy.units.units.values()) if (u.type === INVASION_RULES.director.boss) { seen = true; if (u.hp <= u.maxHp * F.bossBelow || u.data.mode === 'dying') return true; }
    return !seen && !!policy.finale?.felled;
  }

  return {
    /** Tests and tools. */
    get ship() { return ship; },
    get due() { return due; },
    /** Tests: this wave goes without it. */
    skip() { due = null; },
    reset() { due = null; ship = null; },
    onWave(n, phase) {
      due = null;
      if (phase !== 'assault') return;
      rand = mulberry32(((policy.waves.seed ?? 1) ^ Math.imul(n, 0x5e9)) >>> 0);
      if (n === INVASION_RULES.waves) due = 'waiting';
      else if (inEncore(n)) due = policy.now + F.encore.afterMs;
    },
    // An encore wave that is cleared before it has come goes without it.
    onHold: () => (due !== null && last()) || !!ship,
    tick(seconds) {
      if (due === 'waiting' && last() && cue()) due = policy.now + F.delayMs;
      if (typeof due === 'number' && policy.now >= due) launch();
      if (!ship) return;
      if (ship.u.alive) ship.tick(seconds); else ship = null;
    },
    debug([what, arg]) {
      if (what === 'go') return { ok: launch(), reason: 'busy' };
      if (!ship?.flying) return { ok: false, reason: 'no flagship' };
      if (what === 'down') ship.bringDown();
      else if (what === 'run') ship.skip();
      else if (what === 'eye') ship.openEye();
      else if (what === 'salvo') ship.salvo();
      else if (what === 'pods') ship.pods();
      else if (what === 'near') ship.closer();
      else if (what === 'gun') policy.units.api.hurtPart(ship.u, `gun${String(arg ?? 'a').toUpperCase()}`, Infinity);
      else return { ok: false, reason: 'go run eye salvo pods near gun_<a|b|c> down' };
      return { ok: true, reason: null };
    },
    snapshot: () => (ship?.u.alive ? { n: ship.u.n, p: ship.phase } : null),
    api: {
      /** The last wave is not over without it: it is still to come, or it flies. */
      get pending() { return due !== null || !!ship?.flying; },
      get sinking() { return !!ship && ship.u.alive && !ship.flying; },
      /** A bomb on its way to (x, z) meets the hull first: it bursts up there. */
      stopsBomb(ctx, owner, x, z, { radius, damage, key, style, cls = 'he' }) {
        if (!ship?.over(x, z)) return false;
        const { u } = ship, point = [round2(x), round2(u.y + 20), round2(z)];
        hurtUnit(ctx, u, damage, owner, key, { cls, zone: 'hull', point });
        ctx.fx('boom', ...point, radius, style);
        return true;
      },
    },
  };
}
