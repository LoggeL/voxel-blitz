// MASON, the Choir's combat engineer. It marches with the wave and looks for work on the way
// (masonry.js): a blown bridge deck to lay again, a crater or a heap on a lane to level. With
// nothing to fix it now and then stops to weld a VIGIL together on the approach.
//
//   MOVE     marching, or walking to its work.
//   SPECIAL  welding: it stands, faces the work and the voxels change a few at a time. Kill it and the work stops.
//   WINDUP / ATTACK  the torch, for anybody who comes within reach. It does not chase.
// Shoot the torch arm off (armR) and it is only a walker: no work, no gun, no torch, and its wall bashing is weak.
import { UNIT_STATE as S } from '../../../../../../shared/invasion/wire.js';
import { MASONRY } from '../../masonry.js';

export const MASON = Object.freeze({
  sight: 26,
  torch: Object.freeze({ range: 2.2, damage: 22, windupMs: 650, cooldownMs: 1600, knockback: 5 }),
  lookMs: 1100,
  weldMs: 260,
  /** No closer to the work, or no cell done, for this long: it leaves the job and marches on. */
  giveUpMs: 9000, restMs: 14000,
  /** A field gun: the first one no sooner than this, then this long between two of its own. */
  gun: Object.freeze({ firstMs: 5000, spreadMs: 7000, everyMs: 32000, buildMs: 5500, reach: 3.4 }),
});

const M = MASON;
/** Share of its wall damage a MASON without its arm still does. */
const ARMLESS_WALL = 0.4;
const WALL_SWING_MS = 500;
const round2 = n => Math.round(n * 100) / 100;
const gunKey = u => `mason:${u.n}`;

function enter(u, api, state) {
  if (u.state !== state && u.stateUntil <= api.now) api.setState(u, state);
}

function weld(u, api, x, y, z) {
  const d = u.data;
  if (api.now < (d.weldAt ?? 0)) return;
  d.weldAt = api.now + M.weldMs;
  api.custom(u, 'weld', round2(x), round2(y), round2(z));
}

function drop(u, api, restMs) {
  const d = u.data;
  if (d.gun?.at) api.fx('tend', gunKey(u));
  d.job = null;
  d.gun = null;
  d.lookAt = api.now + restMs;
  if (u.state === S.SPECIAL) api.setState(u, S.IDLE);
}

/** Walk toward (x, z); false once it has made no headway for too long. */
function approach(u, api, dt, x, z) {
  const d = u.data, now = api.now, dist = Math.hypot(x - u.x, z - u.z);
  if (!(dist > (d.best ?? Infinity) - 0.6)) { d.best = dist; d.bestAt = now; }
  api.moveToward(u, dt, x, z);
  enter(u, api, S.MOVE);
  return now - (d.bestAt ?? now) < M.giveUpMs;
}

function doJob(u, api, dt) {
  const d = u.data, masonry = api.masonry, job = d.job, cell = masonry.next(job);
  if (!cell) { masonry.finished(job); drop(u, api, 300); return; }
  const cx = cell.x + 0.5, cz = cell.z + 0.5, dist = Math.hypot(cx - u.x, cz - u.z);
  if (dist > MASONRY.reach - 0.8) {
    // Far from a bridge it heads for the bank first: the deck is laid from there.
    const bank = job.approach, far = bank && u.x > bank.x + 6 && dist > 16;
    if (!approach(u, api, dt, far ? bank.x : cx, far ? bank.z : cz)) drop(u, api, M.restMs);
    return;
  }
  d.best = Infinity;
  api.moveToward(u, dt, u.x, u.z);
  api.face(u, cx, cz, 6, dt);
  if (u.state !== S.SPECIAL) { api.setState(u, S.SPECIAL); d.didAt = api.now; d.credit = 0; }
  d.credit += (job.kind === 'bridge' ? MASONRY.bridgeRate : MASONRY.laneRate) * dt;
  const due = Math.floor(d.credit);
  if (due > 0) {
    if (masonry.work(u, job, due) > 0) d.didAt = api.now;
    d.credit -= due;
  }
  if (api.now - d.didAt > M.giveUpMs) { drop(u, api, M.restMs); return; }
  weld(u, api, cx, cell.y + (cell.id ? 1 : 0.5), cz);
}

function buildGun(u, api, dt) {
  const d = u.data, g = d.gun, G = M.gun, { x, y, z } = g.site;
  if (!g.at) {
    if (Math.hypot(x - u.x, z - u.z) > G.reach) {
      if (!approach(u, api, dt, x, z)) drop(u, api, M.restMs);
      return;
    }
    g.at = api.now + G.buildMs;
    api.fx('telegraph', round2(x), y, round2(z), 1.6, G.buildMs, 'bolt', gunKey(u));
    api.setState(u, S.SPECIAL);
  }
  api.moveToward(u, dt, u.x, u.z);
  api.face(u, x, z, 6, dt);
  if (u.state !== S.SPECIAL && u.stateUntil <= api.now) api.setState(u, S.SPECIAL);
  weld(u, api, x, y + 0.3 + 2 * (1 - (g.at - api.now) / G.buildMs), z);
  if (api.now < g.at) return;
  api.masonry.erect(x, y, z);
  d.gun = null;
  d.gunAt = api.now + G.everyMs;
  api.setState(u, S.IDLE);
}

function march(u, api, dt) {
  const d = u.data, now = api.now;
  const move = api.advance(u, dt);
  if (move.status === 'blocked' && move.structure) {
    if (now >= (d.wallAt ?? 0)) {
      d.wallAt = now + WALL_SWING_MS;
      api.damageStructure(move.structure, u.def.wallDps * WALL_SWING_MS / 1000 * (api.partLost(u, 'armR') ? ARMLESS_WALL : 1), u);
      api.setState(u, S.ATTACK, WALL_SWING_MS);
    }
    return;
  }
  enter(u, api, move.status === 'arrived' ? S.IDLE : S.MOVE);
}

/** The torch: true while it is swinging at somebody. */
function fight(u, api, dt) {
  const d = u.data, now = api.now, T = M.torch;
  if (d.strike) {
    api.moveToward(u, dt, u.x, u.z);
    api.face(u, d.strike.x, d.strike.z, 10, dt);
    if (now < u.stateUntil) return true;
    api.melee(u, d.strike, { damage: T.damage, range: T.range + 0.6, knockback: T.knockback });
    d.strike = null;
    api.setState(u, S.ATTACK, 400);
    return true;
  }
  const enemy = api.findEnemy(u, { range: M.sight, los: true });
  u.target = enemy?.id ?? null;
  if (!enemy) { u.aimYaw = u.yaw; u.aimPitch = 0; return false; }
  api.aim(u, enemy.x, enemy.y + 1.1, enemy.z);
  const reach = u.def.radius + T.range + (enemy.kind === 'vehicle' ? 2 : 0);
  if (Math.hypot(enemy.x - u.x, enemy.z - u.z) > reach || Math.abs(enemy.y - u.y) > u.def.height + 1) return false;
  api.moveToward(u, dt, u.x, u.z);
  api.face(u, enemy.x, enemy.z, 10, dt);
  if (now >= (d.torchAt ?? 0)) {
    d.torchAt = now + T.cooldownMs;
    d.strike = enemy;
    api.setState(u, S.WINDUP, T.windupMs);
  }
  return true;
}

export default {
  spawn(u, api) {
    u.data.lookAt = api.now + 600 + (u.n % 7) * 120;
    u.data.gunAt = api.now + M.gun.firstMs + api.rand() * M.gun.spreadMs;
  },

  update(u, api, dt) {
    if (api.staggered(u, dt)) return;
    const d = u.data, now = api.now;
    const armed = !api.partLost(u, 'armR');
    if (!armed) u.target = null;
    else if (fight(u, api, dt)) return;
    if (armed && !d.job && !d.gun && now >= (d.lookAt ?? 0) && api.masonry) {
      d.lookAt = now + M.lookMs + (u.n % 5) * 70;
      d.job = api.masonry.findJob(u);
      if (!d.job && now >= (d.gunAt ?? 0)) {
        const site = api.masonry.site(u);
        if (site) d.gun = { site, at: 0 };
        else d.gunAt = now + 4000;
      }
      if (d.job || d.gun) { d.best = Infinity; d.bestAt = now; }
    }
    if (d.job) doJob(u, api, dt);
    else if (d.gun) buildGun(u, api, dt);
    else march(u, api, dt);
  },

  onDamage(_u, hit) { return hit.amount; },

  onPartDestroyed(u, zoneId, api) {
    // The work in hand (and a half-built gun) is lost with the arm.
    drop(u, api, 0);
    u.data.strike = null;
    api.custom(u, 'part', zoneId);
  },

  onDeath(u, api) {
    if (u.data.gun?.at) api.fx('tend', gunKey(u));
    api.fx('boom', round2(u.x), round2(u.y + 1.6), round2(u.z), 2.2, 'core');
  },
};
