// Singers on cables: from the gondola a few Choir riflemen go down behind the wall. They hang still for the time it
// takes, and with the gondola the winches go: whoever is on a cable then arrives sooner than planned.
import { AIRSHIP, PARTS, PHASE } from '../../../../../../shared/invasion/extras/airship.js';
import { unitDef } from '../../../../../../shared/invasion/units/index.js';

const S = AIRSHIP.singers, KINDS = ['acolyte', 'acolyte', 'zealot'];

export function createSingers(ship) {
  const { engine, api, policy, units, rand, post } = ship;
  let turns = 0, roped = [];

  /** Free ground behind the wall, near the hook. */
  function landing(hook, k) {
    for (let i = 0; i < 12; i++) {
      const x = hook[0] - S.west + (rand() - 0.5) * S.spread, z = hook[2] + (k - 1.5) * 2.4 + (rand() - 0.5) * S.spread;
      const y = api.topY(x, z);
      if (Math.abs(y - post.y) > 7 || policy.structures?.blockingAt(x, z) || roped.some(r => Math.hypot(r.x - x, r.z - z) < 1.3)) continue;
      return [x, y, z];
    }
    return null;
  }

  /** Down the cable. `loose` (the cable has gone) is a fall, and it is paid for at the bottom. */
  function rope(u, from, to) {
    let vy = 0;
    const row = { u, x: to[0], z: to[2], loose: false };
    u.motion = { kind: 'rope', step(unit, dt) {
      vy = row.loose ? Math.min(32, vy + 24 * dt) : Math.min(S.speed, vy + 6 * dt);
      const y = Math.max(to[1], unit.y - vy * dt), k = (from[1] - y) / Math.max(0.1, from[1] - to[1]);
      const nx = from[0] + (to[0] - from[0]) * k, nz = from[2] + (to[2] - from[2]) * k;
      unit.vx = (nx - unit.x) / dt; unit.vy = (y - unit.y) / dt; unit.vz = (nz - unit.z) / dt;
      unit.x = nx; unit.y = y; unit.z = nz;
      return y <= to[1] + 1e-3;
    } };
    row.motion = u.motion;
    u.motion.onLand = unit => {
      roped = roped.filter(r => r !== row);
      if (!row.loose) return;
      const by = ship.credit?.attacker ?? null, key = ship.credit?.weapon ?? 'collision';
      if (unit.body.takeDamage(unit.maxHp * S.fall / 0.6, false, by, key)) engine.killPlayer(unit.body, by, key, false);
    };
    roped.push(row);
  }

  function lower() {
    const n = Math.min(S.max, S.base + S.perHuman * Math.max(1, policy.humanCount?.() ?? 1)), out = [];
    for (let i = 0; i < n; i++) {
      const hook = ship.at(PARTS.hooks[i % PARTS.hooks.length]), to = landing(hook, i % 4), type = KINDS[i % KINDS.length];
      if (!to || !unitDef(type)) continue;
      const from = [hook[0], hook[1] - Math.floor(i / 4) * 2.4, hook[2]];
      const u = units.spawn(type, from[0], from[1], from[2], { yaw: Math.PI / 2, elite: false });
      if (!u) break;
      // Extra hands, not extra pay (economy.js).
      u.data.noPay = true;
      rope(u, from, to);
      out.push(u.n);
    }
    if (out.length) ship.fx('ropes', out);
  }

  return {
    get count() { return roped.length; },
    tick() {
      if (roped.length) roped = roped.filter(r => r.u.alive && r.u.motion === r.motion);
      if (ship.phase !== PHASE.RUN || !ship.alive('gondola') || engine.now < ship.emp) return;
      if (turns < S.at.length && ship.along >= S.at[turns]) { turns++; lower(); }
    },
    lower,
    snap() {
      if (!roped.length) return;
      for (const r of roped) r.loose = true;
      ship.fx('snap');
    },
  };
}
