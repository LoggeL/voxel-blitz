// NAPALM RUN: a jet crosses the target along the caller's facing and drops a row
// of canisters. The strip catches fire from the near end to the far end and every
// patch burns for 10 s; units standing in it take fire damage twice a second
// (armour applies). Soldiers and defender structures are not touched.
// fx at the request: ['sup_napalm', serial, x, y, z, yaw256, ms, burnMs, [[x, y, z, t], ...]]
// (t = ms after `ms` at which that patch ignites).
// match.conquest.invasion.calls.napalm.active: [[serial, x, y, z, yaw256, igniteAt, burnMs, patches]].
import { callerOf, groundUnder, hurtUnit, round2 } from '../blast.js';

export const NAPALM = Object.freeze({
  patches: 12, spacing: 4, width: 9, spreadMs: 900, burnMs: 10000,
  tickMs: 500, dps: 90,
  /** A unit burns while its feet are this far below or above a patch: walls and flyers are safe. */
  below: 3.5, above: 3.2,
  /** Every n-th patch lands with a fireball. */
  flashEvery: 3,
});

/** The burning strip: [{ x, z, t }] in ignition order, walking along the facing. */
export function firePatches(x, z, yaw) {
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw), n = NAPALM.patches, out = [];
  for (let i = 0; i < n; i++) {
    const along = (i - (n - 1) / 2) * NAPALM.spacing;
    out.push({ x: x + fx * along, z: z + fz * along, t: Math.round(i * NAPALM.spreadMs / (n - 1)) });
  }
  return out;
}

function patchesOf(call, api) {
  return call.data.patches ??= firePatches(call.x, call.z, call.yaw).map(p =>
    ({ x: round2(p.x), y: groundUnder(api, p.x, call.y + 4, p.z), z: round2(p.z), t: p.t }));
}

const rows = patches => patches.map(p => [p.x, p.y, p.z, p.t]);

/** Is `u` standing in one of the patches that burn `age` ms after the first ignition? */
export function burns(call, u, age) {
  const fx = -Math.sin(call.yaw), fz = -Math.cos(call.yaw), r = u.def.radius;
  const dx = u.x - call.x, dz = u.z - call.z;
  const along = dx * fx + dz * fz, side = Math.abs(dx * fz - dz * fx), n = NAPALM.patches, s = NAPALM.spacing;
  if (side > NAPALM.width / 2 + r || Math.abs(along) > n * s / 2 + r) return false;
  const patches = call.data.patches, mid = along / s + (n - 1) / 2, reach = 0.5 + r / s;
  for (let i = Math.max(0, Math.ceil(mid - reach)); i <= Math.min(n - 1, Math.floor(mid + reach)); i++) {
    const p = patches[i];
    if (age < p.t || age > p.t + NAPALM.burnMs) continue;
    if (u.y >= p.y - NAPALM.below && u.y <= p.y + NAPALM.above) return true;
  }
  return false;
}

export default {
  id: 'napalm',
  announce(call, { api, engine, fx }, yaw256) {
    call.data.yaw256 = yaw256;
    fx('sup_napalm', call.serial, round2(call.x), call.y, round2(call.z), yaw256, Math.round(call.at - engine.now),
      NAPALM.burnMs, rows(patchesOf(call, api)));
  },
  execute(call, ctx) {
    patchesOf(call, ctx.api);
    Object.assign(call.data, { lit: 0, hurtAt: call.at + NAPALM.tickMs / 2, endAt: call.at + NAPALM.spreadMs + NAPALM.burnMs });
    return true;
  },
  tick(call, _dt, ctx) {
    const d = call.data, now = ctx.engine.now;
    while (d.lit < d.patches.length && now >= call.at + d.patches[d.lit].t) {
      const i = d.lit++, p = d.patches[i];
      for (const id of ['airship', 'flagship']) ctx.policy.extras?.get(id)?.stopsBomb(ctx, callerOf(call, ctx), p.x, p.z, { radius: 4.5, damage: NAPALM.dps * 2, key: 'napalm', style: 'napalm', cls: 'fire' });
      if (i % NAPALM.flashEvery === 1) ctx.fx('boom', p.x, p.y + 1, p.z, 4.5, 'napalm');
    }
    while (now >= d.hurtAt && d.hurtAt <= d.endAt) {
      const age = d.hurtAt - call.at, owner = callerOf(call, ctx);
      d.hurtAt += NAPALM.tickMs;
      for (const u of ctx.units.list()) {
        if (u.alive && burns(call, u, age)) hurtUnit(ctx, u, NAPALM.dps * NAPALM.tickMs / 1000, owner, 'napalm', { cls: 'fire' });
      }
    }
    return now < d.endAt;
  },
  row(call) {
    const d = call.data;
    return [call.serial, round2(call.x), call.y, round2(call.z), d.yaw256 ?? 0, Math.round(call.at), NAPALM.burnMs, rows(d.patches)];
  },
};
