// SENTRY POD: a capsule slams into the ground, crushes what stands there and
// unfolds into an autocannon that shoots the nearest unit it can see for 90 s.
// fx: ['sup_pod', serial, x, y, z, ms until impact], ['sup_slam', serial, x, y, z, unfoldMs],
//     ['sup_shot', serial, tx, ty, tz], ['sup_gone', serial, x, y, z].
// match.conquest.invasion.calls.sentry.active: [[serial, x, y, z, armAt, expiresAt, yaw256]].
import { raycastVoxels } from '../../../../../../shared/raycast.js';
import { blast, callerOf, groundUnder, hurtUnit, round2 } from '../blast.js';

export const SENTRY = Object.freeze({
  unfoldMs: 1600, lifeMs: 90000, range: 55, muzzle: 2.25, fireMs: 170, damage: 30, turnRate: 7,
  scanMs: 300, losCandidates: 8, slam: Object.freeze({ radius: 4.5, damage: 300 }),
});

const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const aimAt = u => [u.x, u.y + u.def.height * 0.6, u.z];

function sees(engine, call, u) {
  const [tx, ty, tz] = aimAt(u), ox = call.x, oy = call.data.y + SENTRY.muzzle, oz = call.z;
  const dx = tx - ox, dy = ty - oy, dz = tz - oz, d = Math.hypot(dx, dy, dz);
  if (d > SENTRY.range + u.def.radius) return false;
  const free = d - Math.max(0.5, u.def.radius * 0.6);
  return free <= 0 || !raycastVoxels(engine.solidAt, ox, oy, oz, dx / d, dy / d, dz / d, free);
}

function acquire(call, ctx) {
  const found = [];
  for (const u of ctx.units.units.values()) {
    if (!u.alive) continue;
    const d = Math.hypot(u.x - call.x, u.z - call.z);
    if (d <= SENTRY.range + u.def.radius) found.push({ u, d });
  }
  found.sort((a, b) => a.d - b.d);
  for (let i = 0; i < found.length && i < SENTRY.losCandidates; i++) if (sees(ctx.engine, call, found[i].u)) return found[i].u;
  return null;
}

export default {
  id: 'sentry',
  announce(call, { engine, fx }) {
    fx('sup_pod', call.serial, round2(call.x), call.y, round2(call.z), Math.round(call.at - engine.now));
  },
  execute(call, ctx) {
    const y = groundUnder(ctx.api, call.x, call.y, call.z), now = ctx.engine.now;
    Object.assign(call.data, { y, armAt: now + SENTRY.unfoldMs, expiresAt: now + SENTRY.unfoldMs + SENTRY.lifeMs,
      yaw: call.yaw, target: null, scanAt: 0, fireAt: 0, shots: 0 });
    ctx.fx('sup_slam', call.serial, round2(call.x), y, round2(call.z), SENTRY.unfoldMs);
    blast(ctx, callerOf(call, ctx), call.x, y + 1, call.z, { ...SENTRY.slam, key: 'sentry', style: 'sentry' });
    return true;
  },
  tick(call, dt, ctx) {
    const d = call.data, now = ctx.engine.now;
    if (now >= d.expiresAt) {
      ctx.fx('sup_gone', call.serial, round2(call.x), d.y, round2(call.z));
      return false;
    }
    if (now < d.armAt) return true;
    if (d.target && !d.target.alive) { d.target = null; d.scanAt = 0; }
    if (now >= d.scanAt) {
      d.scanAt = now + SENTRY.scanMs;
      d.y = groundUnder(ctx.api, call.x, d.y, call.z);
      d.target = acquire(call, ctx);
    }
    const u = d.target;
    if (!u) return true;
    const want = Math.atan2(call.x - u.x, call.z - u.z), delta = wrap(want - d.yaw), max = SENTRY.turnRate * dt;
    d.yaw = wrap(d.yaw + Math.max(-max, Math.min(max, delta)));
    if (Math.abs(delta) > max + 0.12 || now < d.fireAt) return true;
    d.fireAt = now + SENTRY.fireMs;
    d.shots++;
    const [tx, ty, tz] = aimAt(u);
    ctx.fx('sup_shot', call.serial, round2(tx), round2(ty), round2(tz));
    hurtUnit(ctx, u, SENTRY.damage, callerOf(call, ctx), 'sentry', { cls: 'autocannon', from: [call.x, d.y, call.z] });
    return true;
  },
  row(call) {
    const d = call.data, turn = Math.PI * 2;
    return [call.serial, round2(call.x), d.y, round2(call.z), Math.round(d.armAt), Math.round(d.expiresAt),
      Math.round(((d.yaw % turn) + turn) % turn / turn * 256) & 255];
  },
};
