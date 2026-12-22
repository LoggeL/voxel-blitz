// HORNETS: a crate lets thirty tiny drones loose. They hunt in packs of five from machine to machine, go for joints
// and sensors, and love flyers. A machine with hornets in its sensors sees nobody; the drones do little to armour but
// a lot to parts. What is left of a pack goes off on its last victim.
// fx: ['sup_hivew', serial, x, y, z, ms until the crate lands], ['sup_hive', serial, x, y, z, ms until it opens],
//     ['sup_sting', serial, pack, x, y, z, part lost 0|1], ['sup_hivex', serial, [[x, y, z, drones] ...]].
// match.conquest.invasion.calls.hornets.active: [[serial, x, y, z, openAt, until, [x, y, z, drones, unit number | 0, ...] per pack]].
import { HORNETS } from '../../../../../../shared/invasion/extras/calls.js';
import { callerOf, groundUnder, hurtUnit, round2 } from '../blast.js';

const KEY = 'hornets';
const round1 = n => Math.round(n * 10) / 10;

/** The next victim: near, flying, with parts left, and not already taken by another pack. */
function choose(pack, call, ctx) {
  const taken = new Set(call.data.packs.filter(p => p !== pack && p.target?.alive).map(p => p.target));
  let best = null, least = Infinity;
  for (const u of ctx.units.units.values()) {
    if (!u.alive) continue;
    const d = Math.hypot(u.x - pack.x, u.y - pack.y, u.z - pack.z);
    if (d > HORNETS.range || Math.hypot(u.x - call.x, u.z - call.z) > HORNETS.range * 1.4) continue;
    const parts = u.hpZones.length && u.hpZones.some((_, i) => !((u.parts >> i) & 1));
    const score = (d + 4) * (u.def.nav === 'air' ? 0.45 : 1) * (parts ? 0.8 : 1.5) * (taken.has(u) ? 4 : 1) * (u === pack.last ? 8 : 1);
    if (score < least) { least = score; best = u; }
  }
  return best;
}

function sting(pack, call, ctx, now) {
  const u = pack.target, air = u.def.nav === 'air', k = pack.drones * (air ? HORNETS.air : 1);
  pack.stings++;
  pack.stingAt = now + HORNETS.stingMs;
  // The first part that is still on, and they stay at it until it is off.
  const zone = u.hpZones.find((_, i) => !((u.parts >> i) & 1));
  let lost = 0;
  if (zone) {
    const owner = callerOf(call, ctx);
    if (owner) u.data._credit = { attacker: owner, weapon: KEY };
    ctx.api.hurtPart(u, zone.id, HORNETS.part * k);
    lost = ctx.api.partLost(u, zone.id) ? 1 : 0;
  }
  u.data._blindUntil = now + HORNETS.blindMs;
  if (air) ctx.api.speedMul(u, 'hornets', HORNETS.slow, HORNETS.blindMs);
  const [x, y, z] = pack.at;
  if (lost || pack.stings % 3 === 1) ctx.fx('sup_sting', call.serial, pack.i, round2(x), round2(y), round2(z), lost);
  // Body damage in bites of three, so the caller's hitmarker does not buzz as well.
  if (pack.stings % 3 === 0) hurtUnit(ctx, u, HORNETS.body * 3 * k, callerOf(call, ctx), KEY, { cls: 'small', from: [x, y, z] });
  if (pack.stings >= HORNETS.stings || !u.alive) {
    // Every victim costs a drone its sting.
    pack.last = u;
    pack.target = null;
    pack.stings = 0;
    pack.drones = Math.max(1, pack.drones - 1);
  }
}

function fly(pack, call, ctx, dt, now) {
  if (pack.target && !pack.target.alive) { pack.last = null; pack.target = null; pack.stings = 0; }
  if (!pack.target && now >= pack.chooseAt) { pack.target = choose(pack, call, ctx); pack.chooseAt = now + 350; }
  const u = pack.target, at = pack.at;
  if (u) { at[0] = u.x; at[1] = u.y + u.def.height * 0.72; at[2] = u.z; }
  else { const a = now / 900 + pack.i; at[0] = call.x + Math.cos(a) * 6; at[1] = call.data.y + 5 + Math.sin(a * 1.7); at[2] = call.z + Math.sin(a) * 6; }
  const dx = at[0] - pack.x, dy = at[1] - pack.y, dz = at[2] - pack.z, d = Math.hypot(dx, dy, dz) || 1;
  const reach = u ? u.def.radius + 0.5 : 0, step = Math.min(Math.max(0, d - reach * 0.4), HORNETS.speed * dt);
  pack.x += dx / d * step; pack.y += dy / d * step; pack.z += dz / d * step;
  // Over walls, not through them.
  const { engine } = ctx;
  for (let i = 0; i < 3 && engine.solidAt(Math.floor(pack.x), Math.floor(pack.y), Math.floor(pack.z)); i++) pack.y += 0.7;
  if (u && d <= reach + 1.2 && now >= pack.stingAt) sting(pack, call, ctx, now);
}

export default {
  id: 'hornets',
  announce(call, { engine, fx }) {
    fx('sup_hivew', call.serial, round2(call.x), call.y, round2(call.z), Math.round(call.at - engine.now));
  },
  execute(call, ctx) {
    const now = ctx.engine.now, y = groundUnder(ctx.api, call.x, call.y, call.z), n = HORNETS.packs;
    Object.assign(call.data, { y, openAt: now + HORNETS.openMs, until: now + HORNETS.openMs + HORNETS.lifeMs,
      packs: Array.from({ length: n }, (_, i) => ({ i, x: call.x, y: y + 1.4, z: call.z, at: [call.x, y + 4, call.z], drones: HORNETS.drones / n,
        target: null, last: null, stings: 0, stingAt: 0, chooseAt: now + HORNETS.openMs + i * 90 })) });
    ctx.fx('sup_hive', call.serial, round2(call.x), y, round2(call.z), HORNETS.openMs);
    return true;
  },
  tick(call, dt, ctx) {
    const d = call.data, now = ctx.engine.now;
    if (now < d.openAt) return true;
    if (now < d.until) { for (const pack of d.packs) fly(pack, call, ctx, dt, now); return true; }
    ctx.fx('sup_hivex', call.serial, d.packs.map(p => [round1(p.x), round1(p.y), round1(p.z), p.drones]));
    for (const p of d.packs) if (p.target?.alive && Math.hypot(p.target.x - p.x, p.target.z - p.z) < p.target.def.radius + 2.5) {
      hurtUnit(ctx, p.target, HORNETS.last * p.drones, callerOf(call, ctx), KEY, { point: [p.x, p.y, p.z], from: [p.x, p.y, p.z] });
    }
    return false;
  },
  row(call) {
    const d = call.data;
    return [call.serial, round2(call.x), d.y, round2(call.z), Math.round(d.openAt), Math.round(d.until),
      d.packs.flatMap(p => [round1(p.x), round1(p.y), round1(p.z), p.drones, p.target?.n ?? 0])];
  },
};
