// AMMO CRATE: defenders on foot standing next to it get magazines, grenades and
// gadget rounds, and heal once they have been out of fire for a moment.
// Client: ['crate_use', id] when somebody is served.
import { supplyDefender } from '../../supply.js';
import { voxelKind } from './_voxel.js';

export const AMMO_SPEC = Object.freeze({
  reach: 2.6, pulseMs: 500,
  healPerSecond: 16, healAfterHitMs: 2500,
  magEveryMs: 2000, grenadeEveryMs: 6000, gadgetEveryMs: 10000, bandageEveryMs: 8000,
  // Arriving at the crate fills the whole belt at once (the trickle alone took a magazine per two seconds); again after this long.
  fillEveryMs: 20000, fill: Object.freeze({ mags: 8, sidearm: 8, grenades: 4, gadgetRound: true }),
});

function inReach(s, p) {
  const b = s.bounds;
  if (Math.abs(p.y - s.y) > 2.2) return false;
  return Math.hypot(Math.max(b.x0 - p.x, 0, p.x - b.x1), Math.max(b.z0 - p.z, 0, p.z - b.z1)) <= AMMO_SPEC.reach;
}

function serve(s, p, ctx, now) {
  const roles = ctx.policy.roles, id = String(p.id), R = AMMO_SPEC;
  let c = s.data.served.get(id);
  if (!c) s.data.served.set(id, c = { fillAt: now, magAt: now, grenadeAt: now, gadgetAt: now, bandageAt: now + R.bandageEveryMs });
  let any = false;
  const max = p.maxHp ?? 100;
  if (p.hp < max && now - (roles?.damagedAt?.(p) ?? -Infinity) >= R.healAfterHitMs && now - (p.lastDamagedAt ?? -Infinity) >= R.healAfterHitMs) {
    p.hp = Math.min(max, p.hp + R.healPerSecond * R.pulseMs / 1000);
    any = true;
  }
  const fill = now >= c.fillAt;
  const opts = fill ? { ...R.fill, bandages: 0 } : { mags: 0, grenades: 0, gadgetRound: false, bandages: 0 };
  if (fill) {
    c.fillAt = now + R.fillEveryMs;
    c.magAt = now + R.magEveryMs; c.grenadeAt = now + R.grenadeEveryMs; c.gadgetAt = now + R.gadgetEveryMs;
  } else {
    if (now >= c.magAt) { opts.mags = 1; c.magAt = now + R.magEveryMs; }
    if (now >= c.grenadeAt) { opts.grenades = 1; c.grenadeAt = now + R.grenadeEveryMs; }
    if (now >= c.gadgetAt) { opts.gadgetRound = true; c.gadgetAt = now + R.gadgetEveryMs; }
  }
  if (now >= c.bandageAt) { opts.bandages = 1; c.bandageAt = now + R.bandageEveryMs; }
  if ((opts.mags || opts.grenades || opts.gadgetRound || opts.bandages) && supplyDefender(ctx.policy, p, opts).any) any = true;
  return any;
}

export default voxelKind('ammo', {
  // Two voxels on flat ground: a friendly rocket carving one must not take half its health.
  lossCells: 8,
  // Damage shows on the mesh; only the collapse takes the crate apart.
  look(s, i, stage) { return stage < 3 ? s.def.block : 0; },
  build(s, ctx) {
    for (const [x, y, z] of s.cells) ctx.setBlock(x, y, z, s.def.block);
    s.data.served = new Map();
    s.data.pulseAt = 0;
  },
  stage(s, stage, ctx) {
    // Through sync(): a cell somebody stands in waits, lost cells stay lost until a full repair.
    if (stage < 3) { ctx.system.sync(s); return; }
    for (const [x, y, z] of s.cells) ctx.setBlock(x, y, z, 0);
  },
  tick(s, dt, ctx) {
    const now = ctx.engine.now;
    // `robbedUntil`: a TITHE has emptied it (units/behaviors/tithe.js).
    if (s.building || now < s.data.pulseAt || now < (s.data.robbedUntil ?? 0)) return;
    s.data.pulseAt = now + AMMO_SPEC.pulseMs;
    let any = false;
    for (const p of ctx.engine.entities.values()) {
      if (p.state !== 'alive' || p.vehicleId || ctx.policy.teamFor(p) !== 'alpha' || !inReach(s, p)) continue;
      if (serve(s, p, ctx, now)) any = true;
    }
    if (any) ctx.fx('crate_use', s.id);
  },
});
