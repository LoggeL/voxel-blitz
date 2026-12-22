// The end of the EVENSONG: ten seconds of falling, the keel rolling out over whatever is there, and the ribs that
// stay standing. Where it comes down follows from what was shot: a burning bow makes it dive ahead, a burning stern
// makes it slide back, missing engines on one side swing it toward them.
import { AIRSHIP, wreckFeet } from '../../../../../../shared/invasion/extras/airship.js';
import { AIR, CORRUGATED_STEEL } from '../../../../../../shared/world/blocks.js';
import { UNIT_STATE } from '../../../../../../shared/invasion/wire.js';
import { round2, yaw256 } from './ship.js';

const C = AIRSHIP.crash, W = AIRSHIP.wreck, KEY = 'choir_airship';
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const smooth = k => { const t = clamp(k, 0, 1); return t * t * (3 - 2 * t); };

export function createCrash(ship) {
  const { engine, api, policy, u } = ship;
  let from = null, joint = 0, ends = 0, swing = 0, way = 0, ground = 0, y0 = 0, yaw0 = 0, t = 0;

  /** Where the middle is at k 0..1 of the fall. */
  function place(k) {
    const a = yaw0 + swing * k / 2, d = way * (1 - (1 - k) ** 1.6) * (Math.abs(swing * k) > 0.01 ? Math.sin(swing * k / 2) / (swing * k / 2) : 1);
    return [from.x - Math.sin(a) * d, from.z - Math.cos(a) * d];
  }

  return {
    get joint() { return joint; },
    begin(engines) {
      from = { x: u.x, z: u.z };
      y0 = u.y; yaw0 = u.yaw; t = 0;
      ends = ship.first <= 1 ? 1 : ship.first >= 3 ? -1 : 0;
      joint = ends > 0 ? 1 : ends < 0 ? 2 : ship.rand() < 0.5 ? 1 : 2;
      swing = clamp((engines.starboard - engines.port) * C.turn, -1.1, 1.1) + ship.turn * 2;
      way = ship.speed * C.way + (ends > 0 ? C.lunge : ends < 0 ? -C.slide : 0);
      // Never off the map.
      const area = policy.mapMeta?.conquest?.combatArea ?? { minX: 0, maxX: 1024, minZ: 0, maxZ: 320 };
      let [x, z] = place(1);
      const cx = clamp(x, area.minX + 30, area.maxX - 30), cz = clamp(z, area.minZ + 34, area.maxZ - 34);
      from.x += cx - x; from.z += cz - z;
      ship.shift = [u.x - from.x, u.z - from.z];
      [x, z] = [cx, cz];
      ground = Math.min(...[-20, 0, 20].map(d => api.groundY(x + Math.sin(yaw0 + swing) * d, z + Math.cos(yaw0 + swing) * d)));
      api.setState(u, UNIT_STATE.SPECIAL);
      ship.fx('down', joint, x, z, yaw256(yaw0 + swing), C.ms, ship.by ? String(ship.by.id) : '');
    },
    fall(dt) {
      t += dt * 1000;
      const k = Math.min(1, t / C.ms), [x, z] = place(k), fade = 1 - smooth(k * 1.4);
      const nx = x + ship.shift[0] * fade, nz = z + ship.shift[1] * fade;
      // The gas that is left holds it for a moment, then less and less.
      const y = y0 + (ground - C.sunk - y0) * (0.25 * k * k + 0.75 * k ** 3.2);
      u.vx = (nx - u.x) / dt; u.vy = (y - u.y) / dt; u.vz = (nz - u.z) / dt;
      u.x = nx; u.y = y; u.z = nz;
      u.yaw = yaw0 + swing * k;
      u.aimPitch = -(ends || 0.25) * 0.36 * smooth(k / 0.55) * (1 - smooth((k - 0.84) / 0.16));
      u.aimYaw = u.yaw + (joint === 1 ? 1 : -1) * 0.5 * smooth((k - C.foldAt) / (0.95 - C.foldAt));
      if (k >= 1) ship.crashed(createWreck(ship, { x, y: ground, z, yaw: u.yaw, joint, ends }));
    },
  };
}

/** The keel hits, the ribs stay. Lives on without the unit until the wave is over. */
function createWreck(ship, { x, y, z, yaw, joint, ends }) {
  const { engine, api, policy, u } = ship, bornAt = engine.now, s = Math.sin(yaw), c = Math.cos(yaw), credit = ship.credit;
  const by = credit?.attacker ?? null;
  let cells = [], ribs = 0, placed = false, burnAt = bornAt + C.rollMs, gone = false;

  ship.fx('crash', x, y, z, yaw256(yaw), joint, C.rollMs);
  for (let i = 0; i < C.blasts; i++) {
    // From the end that comes down first to the other one.
    const d = (i / (C.blasts - 1) - 0.5) * 58 * (ends < 0 ? -1 : 1), px = x + s * d, pz = z + c * d;
    api.explode(px, api.groundY(px, pz) + 1.2, pz, { radius: C.radius, damage: C.damage, structureDamage: C.structureDamage, units: C.units,
      style: 'airship', weapon: KEY, owner: u, credit: by, delayMs: 1 + i * C.rollMs / (C.blasts - 1) });
  }

  const block = (bx, by_, bz) => engine.world.getBlock(bx, by_, bz);
  function clearOf(px, pz) {
    const near = (p, r) => (p.x - px) ** 2 + (p.z - pz) ** 2 < r * r;
    return !policy.lines.lines.some(({ def }) => near(def.post, W.post) || (def.deploy ?? []).some(p => near(p, W.deploy)) || (def.vehiclePads ?? []).some(p => near(p, W.pad)))
      && !policy.structures.blockingAt(px, pz);
  }
  function set(bx, by_, bz) {
    if (block(bx, by_, bz) !== AIR || policy.structures.atCell(bx, by_, bz) || policy.structures.bodyIn(bx, by_, bz)) return false;
    if (engine.world.setBlock(bx, by_, bz, CORRUGATED_STEEL) === false) return false;
    engine.pushBlockDelta(bx, by_, bz, CORRUGATED_STEEL);
    cells.push([bx, by_, bz]);
    return true;
  }
  /** Two columns a foot: head high and hip high. Metres of open ground lie between the feet: nobody is walled in. */
  function stand() {
    placed = true;
    wreckFeet(x, z, yaw, joint).forEach((foot, bit) => {
      if (!clearOf(foot.x, foot.z)) return;
      const bx = Math.floor(foot.x), bz = Math.floor(foot.z), top = api.topY(foot.x, foot.z);
      if (Math.abs(top - y) > 6) return;
      let n = 0;
      for (let h = 0; h < 2; h++) if (set(bx, top + h, bz)) n++; else break;
      const ex = Math.floor(foot.x + s * 1.02), ez = Math.floor(foot.z + c * 1.02);
      if (n && (ex !== bx || ez !== bz) && api.topY(ex + 0.5, ez + 0.5) === top) set(ex, top, ez);
      if (n) ribs |= 1 << bit;
    });
  }

  function burn(now) {
    if (now < burnAt || now > bornAt + C.burnMs) return;
    burnAt = now + C.burnTickMs;
    const under = p => { const dx = p.x - x, dz = p.z - z; return Math.abs(dx * c - dz * s) < 5.2 && Math.abs(dx * s + dz * c) < 31 && Math.abs(p.y - y) < 4; };
    for (const p of [...engine.entities.values()]) {
      if (p.state !== 'alive' || p.vehicleId || !under(p)) continue;
      if (p.takeDamage(C.burn, false, u.body, KEY)) engine.killPlayer(p, u.body, KEY, false);
    }
    for (const o of ship.units.grid.query(x, z, 33)) {
      if (!o.alive || o === u || o.def.nav === 'air' || !under(o)) continue;
      o.body.markHit(null, null, 'fire');
      if (o.body.takeDamage(C.burnUnits, false, by, KEY)) engine.killPlayer(o.body, by, KEY, false);
    }
  }

  return {
    bornAt, x, y, z, yaw, get cells() { return cells; }, get ribs() { return ribs; },
    tick() {
      const now = engine.now;
      if (gone) return;
      if (!placed && now >= bornAt + W.afterMs) stand();
      burn(now);
    },
    clear() {
      if (gone) return;
      gone = true;
      for (const [bx, by_, bz] of cells) {
        if (block(bx, by_, bz) !== CORRUGATED_STEEL || policy.structures.atCell(bx, by_, bz)) continue;
        engine.world.setBlock(bx, by_, bz, AIR);
        engine.pushBlockDelta(bx, by_, bz, AIR);
      }
      cells = [];
      ship.fx('clear', x, z);
    },
    snapshot: () => ({ w: [round2(x), y, round2(z), yaw256(yaw), joint, ribs] }),
  };
}
