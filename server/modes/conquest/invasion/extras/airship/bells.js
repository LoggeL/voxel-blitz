// The bell rack. Over the trench its shutters open, and it lets go of its bells one after another: a ring on the
// ground, a whistle, a very large bell. While it is open the bells hang bare, and a hit rack goes off with all of them.
import { AIRSHIP, PARTS, PHASE } from '../../../../../../shared/invasion/extras/airship.js';
import { UNIT_STATE } from '../../../../../../shared/invasion/wire.js';

const B = AIRSHIP.bell, ALL = PARTS.bells.length;

export function createBells(ship) {
  const { engine, api, policy, u, rand } = ship;
  let left = ALL, open = false, until = 0, of = 1, nextAt = 0, volley = 0, falling = [], stopped = false;

  function setOpen(on, ms) {
    open = on;
    until = engine.now + ms; of = ms;
    api.setState(u, on ? UNIT_STATE.ATTACK : UNIT_STATE.MOVE);
    ship.fx('rack', on ? 1 : 0, left);
  }

  /** Under the rack, or on somebody who is nearly under it. */
  function aimFrom(x, z, loose) {
    let best = null, bestD = B.aim;
    if (!loose && rand() < 0.75) for (const p of engine.entities.values()) {
      if (p.state !== 'alive' || p.team === u.team || policy.roles?.isDown?.(p) === true) continue;
      const d = Math.hypot(p.x - x, p.z - z) + rand() * 3;
      if (d < bestD) { best = [p.x, p.z]; bestD = d; }
    }
    if (!best && !loose) {
      const s = policy.structures?.near(x, z, B.aim).find(row => row.stage < 3);
      if (s) best = [s.x + 0.5, s.z + 0.5];
    }
    return best ?? [x + (rand() - 0.5) * 8, z + (rand() - 0.5) * 4];
  }

  /** A bell lets go. The blast is an ordinary shell of the unit system: the ring, the bots and the damage know it. */
  function drop(loose = false) {
    const slot = ALL - left, [lx, lz] = PARTS.bells[slot], from = ship.at([lx, PARTS.bellY, lz]);
    left--;
    const [x, z] = aimFrom(from[0], from[2], loose), y = api.topY(x, z), at = engine.now + B.fallMs;
    const shell = { kind: 'lob', owner: u, at, x, y, z, damage: B.damage, radius: B.radius, structureDamage: B.structureDamage, terrain: 0, units: B.units, style: 'airship_bell' };
    ship.units.ordnance.push(shell);
    api.telegraph(x, y, z, B.radius, B.fallMs, 'airship_bell');
    ship.fx('bell', slot, x, y, z, B.fallMs);
    falling.push(shell);
  }

  /** Whoever stands exactly in the middle is inside when it lands. The others get nothing of it either: it is muffled. */
  function land(shell) {
    for (const p of engine.entities.values()) {
      if (p.state !== 'alive' || p.vehicleId || Math.hypot(p.x - shell.x, p.z - shell.z) > B.inside || Math.abs(p.y - shell.y) > 2) continue;
      shell.damage = 0;
      ship.fx('inside', String(p.id));
      return;
    }
  }

  return {
    get open() { return open; },
    get count() { return left; },
    get left() { return Math.max(0, until - engine.now); },
    get of() { return of; },
    get falling() { return falling.length; },
    /** Open now, wherever it is (debug). */
    now() { if (ship.alive('rack') && !open && left) { volley = Math.min(left, B.volley); nextAt = engine.now + B.openMs; setOpen(true, B.openMs + volley * B.gapMs); } },
    /** Bells in the air, also after the ship has gone down. */
    settle() {
      if (!falling.length) return;
      const now = engine.now;
      for (const shell of falling) if (!shell.done && now >= shell.at - 40) { shell.done = true; land(shell); }
      falling = falling.filter(shell => !shell.done);
    },
    tick() {
      const now = engine.now;
      if (stopped || !ship.alive('rack')) return;
      if (open) {
        if (now >= nextAt && left > 0 && volley > 0) {
          drop();
          volley--;
          nextAt = now + B.gapMs;
          if (!left || !volley) until = now + 1400;
        }
        if (now >= until && (!left || !volley)) { setOpen(false, B.closeMs); nextAt = now + B.closeMs; }
        return;
      }
      if (ship.phase !== PHASE.RUN || ship.along < B.from || !left || now < nextAt || now < ship.emp) return;
      volley = Math.min(left, B.volley);
      nextAt = now + B.openMs;
      setOpen(true, B.openMs + volley * B.gapMs);
    },
    /** The current that holds them is gone: all of them at once. */
    spill() {
      if (!ship.alive('rack')) return;
      while (left > 0) drop(true);
      if (open) setOpen(false, B.closeMs);
    },
    cookOff() {
      const n = left;
      left = 0; open = false;
      api.setState(u, UNIT_STATE.MOVE);
      ship.fx('cook', n);
      for (let i = 0; i < Math.min(4, n); i++) {
        const [x, y, z] = ship.at([(i % 2 ? 1.5 : -1.5), PARTS.bellY, PARTS.rack.z - 4 + i * 2.7]);
        api.fx('boom', Math.round(x * 100) / 100, Math.round(y * 100) / 100, Math.round(z * 100) / 100, 5.5, 'airship_bell');
      }
    },
    stop() { stopped = true; open = false; },
  };
}
