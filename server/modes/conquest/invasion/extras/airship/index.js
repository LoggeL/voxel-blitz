/**
 * airship: the EVENSONG, an organ airship that crosses the front in two waves of a match (docs/invasion-extras/airship.md).
 * This file decides when it comes and goes; ship.js flies it. Numbers: shared/invasion/extras/airship.js.
 */
import { AIRSHIP, PARTS } from '../../../../../../shared/invasion/extras/airship.js';
import { mulberry32 } from '../../../../../../shared/noise.js';
import { hurtUnit } from '../../support/blast.js';
import { createShip, round2 } from './ship.js';

const A = AIRSHIP;

export function create(policy) {
  let rand = mulberry32(1), waves = [], due = 0, ship = null, wreck = null, wreckUntil = 0;

  function plan() {
    rand = mulberry32(((policy.waves?.seed ?? policy.matchSeed ?? 1) ^ 0x3e7e5) >>> 0);
    // Not in the wave of the walking kitchen (extras/strider): one giant at a time.
    const kitchen = policy.extras?.get('strider')?.waveOf?.();
    waves = A.waves.map(row => { const free = row.filter(n => n !== kitchen); return free[Math.floor(rand() * free.length)]; });
  }

  function launch() {
    if (ship || policy.finale?.locked || !policy.lines.frontLine()) return false;
    clearWreck();
    ship = createShip(policy, { side: rand() < 0.5 ? -1 : 1, rand });
    if (ship) ship.crashed = made => { wreck = made; wreckUntil = Infinity; land(); };
    return !!ship;
  }

  /** The fall is over: the unit goes, with the kill for whoever brought it down. */
  function land() {
    const { u, credit } = ship, by = credit?.attacker ?? null;
    if (by) policy.engine.killPlayer(u.body, by, credit.weapon, false);
    if (u.alive) policy.units.kill(u);
  }

  function clearWreck() { wreck?.clear(); wreck = null; }

  return {
    /** Tests and tools. */
    get ship() { return ship; },
    get wreck() { return wreck; },
    get waves() { return waves; },
    reset() { due = 0; ship = null; wreck = null; waves = []; policy.units?.marked?.clear(); },
    onWave(n, phase) {
      due = 0;
      // The director draws the match seed right before it opens the first build phase.
      if (phase === 'build' && n === 1) plan();
      if (phase !== 'assault') return;
      clearWreck();
      if (waves.includes(n) && !policy.finale?.locked) due = policy.now + 1000 * (A.arriveS[0] + rand() * (A.arriveS[1] - A.arriveS[0]));
    },
    onWaveCleared() {
      due = 0;
      ship?.leave();
      if (wreck) wreckUntil = Math.max(policy.now + 1500, wreck.bornAt + A.wreck.keepS * 1000);
    },
    tick(seconds) {
      const now = policy.now;
      if (due && now >= due) { due = 0; launch(); }
      if (ship) {
        ship.bells.settle();
        if (!ship.u.alive) { if (!ship.bells.falling) ship = null; }
        else {
          // The front it came for is gone, or the match is being decided: not its business any more.
          if (policy.finale?.locked || policy.lines.objective().x !== ship.post.x) ship.leave();
          ship.tick(seconds);
        }
      }
      if (!wreck) return;
      wreck.tick();
      if (now >= wreckUntil) clearWreck();
    },
    debug([what, arg]) {
      if (what === 'go') return { ok: launch(), reason: 'busy' };
      if (what === 'clear') { clearWreck(); return { ok: true, reason: null }; }
      if (!ship?.flying) return { ok: false, reason: 'no airship' };
      const { u } = ship, part = u.hpZones.find(zone => zone.id.toLowerCase() === String(what).toLowerCase());
      if (what === 'down') { ship.first = Number.isFinite(Number(arg)) && arg !== undefined ? Number(arg) - 1 : 2; ship.bringDown(); }
      else if (what === 'leave') ship.leave();
      else if (what === 'fire') ship.ignite(Number(arg || 3) - 1);
      else if (what === 'open') ship.bells.now();
      else if (what === 'ropes') ship.singers.lower();
      else if (what === 'run') ship.skip();
      else if (part) policy.units.api.hurtPart(u, part.id, Infinity);
      else return { ok: false, reason: `go down_<cell> leave fire_<cell> open ropes run clear ${PARTS.engines.map(e => e.id).join(' ')} ...` };
      return { ok: true, reason: null };
    },
    snapshot() {
      if (ship?.u.alive) return wreck ? { ...ship.snapshot(), ...wreck.snapshot() } : ship.snapshot();
      return wreck ? wreck.snapshot() : null;
    },
    api: {
      /** A bomb on its way to (x, z) meets the hull first: it bursts up there. */
      stopsBomb(ctx, owner, x, z, { radius, damage, key, style, cls = 'he' }) {
        const at = ship?.over(x, z);
        if (!at) return false;
        const { u } = ship, point = [round2(x), round2(u.y + 21), round2(z)];
        hurtUnit(ctx, u, damage, owner, key, { cls, zone: `cell${at.cell + 1}`, point });
        ctx.fx('boom', ...point, radius, style);
        return true;
      },
    },
  };
}
