// AIRSTRIKE: two jets cross the target along the caller's facing and lay a
// carpet of bombs that walks away from him: 8 rows of 2 over 56 m.
// fx at the request: ['sup_air', serial, x, y, z, yaw256, ms, [[x, y, z, t], ...]]
// (t = ms after `ms` at which that bomb lands).
import { blast, callerOf, round2 } from '../blast.js';

export const AIRSTRIKE = Object.freeze({
  rows: 8, spacing: 8, rowMs: 170, lane: 3.2, radius: 7, damage: 420, crater: 2.6, blocks: 18,
});

/** The bomb pattern: [{ x, z, t }] in landing order. */
export function bombPattern(x, z, yaw, serial = 0) {
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw), out = [];
  for (let row = 0; row < AIRSTRIKE.rows; row++) {
    const along = (row - (AIRSTRIKE.rows - 1) / 2) * AIRSTRIKE.spacing;
    for (let side = -1; side <= 1; side += 2) {
      const h = Math.sin((serial * 31 + row * 7 + side * 3) * 12.9898) * 43758.5453, j = h - Math.floor(h);
      const a = along + (j - 0.5) * 3 + side * 1.4, s = side * (AIRSTRIKE.lane + (j - 0.5) * 2.4);
      out.push({ x: x + fx * a - fz * s, z: z + fz * a + fx * s, t: row * AIRSTRIKE.rowMs + (side > 0 ? 70 : 0) });
    }
  }
  return out;
}

export default {
  id: 'airstrike',
  announce(call, { api, engine, fx }, yaw256) {
    call.data.bombs = bombPattern(call.x, call.z, call.yaw, call.serial);
    fx('sup_air', call.serial, round2(call.x), call.y, round2(call.z), yaw256, Math.round(call.at - engine.now),
      call.data.bombs.map(b => [round2(b.x), api.groundY(b.x, b.z), round2(b.z), b.t]));
  },
  execute(call) {
    call.data.bombs ??= bombPattern(call.x, call.z, call.yaw, call.serial);
    call.data.dropped = 0;
    return true;
  },
  tick(call, _dt, ctx) {
    const d = call.data, now = ctx.engine.now;
    while (d.dropped < d.bombs.length && now >= call.at + d.bombs[d.dropped].t) {
      const b = d.bombs[d.dropped++], y = ctx.api.groundY(b.x, b.z) + 1.2;
      // A fabricator's BULWARK shoots a few out of the air, its dome takes the ones that fall on it.
      if (ctx.policy.outposts?.stopsBomb(b.x, y, b.z)) continue;
      // A ship of the Choir is in the way of whatever falls on what it is over.
      if (['airship', 'flagship'].some(id => ctx.policy.extras?.get(id)?.stopsBomb(ctx, callerOf(call, ctx), b.x, b.z, { radius: AIRSTRIKE.radius, damage: AIRSTRIKE.damage, key: 'airstrike', style: 'airstrike' }))) continue;
      blast(ctx, callerOf(call, ctx), b.x, y, b.z, { radius: AIRSTRIKE.radius,
        damage: AIRSTRIKE.damage, key: 'airstrike', style: 'airstrike', terrain: AIRSTRIKE.crater, blocks: AIRSTRIKE.blocks });
    }
    return d.dropped < d.bombs.length;
  },
};
