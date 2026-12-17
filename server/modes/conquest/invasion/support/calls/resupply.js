// RESUPPLY: a crate drifts down on a parachute and stays on the field. A
// soldier who steps up to it is healed and gets magazines, grenades and
// bandages back; the crate is gone after its uses or its time.
// fx: ['sup_drop', serial, x, y, z, ms until it lands], ['sup_land', serial, x, y, z],
//     ['sup_take', serial, x, y, z, playerId], ['sup_gone', serial, x, y, z].
// match.conquest.invasion.calls.resupply.active: [[serial, x, y, z, landAt, expiresAt, uses]].
import { DEFENDER_TEAM } from '../../../../../../shared/invasion/rules.js';
import { callerOf, groundUnder, round2 } from '../blast.js';
import { supplyDefender } from '../../supply.js';

export const RESUPPLY = Object.freeze({
  descentMs: 4500, lifeMs: 60000, uses: 10, reach: 3.6, pulseMs: 300, perSoldierMs: 8000,
  grant: Object.freeze({ mags: 8, sidearm: 8, grenades: 4, gadgetRound: true, bandages: 2 }),
});

function serve(call, ctx, p, now) {
  const { policy } = ctx, d = call.data, id = String(p.id);
  if (now - (d.served.get(id) ?? -Infinity) < RESUPPLY.perSoldierMs) return false;
  const given = supplyDefender(policy, p, RESUPPLY.grant);
  const max = Number.isFinite(p.maxHp) && p.maxHp > 0 ? p.maxHp : 100;
  const heal = Math.max(0, max - p.hp);
  if (heal > 0) {
    p.hp = max;
    policy._emit?.('heal', { id, by: String(call.by?.id ?? id), hp: Math.round(heal * 10) / 10 });
  }
  if (!(heal > 0) && !given?.any) return false;
  d.served.set(id, now);
  d.uses--;
  ctx.fx('sup_take', call.serial, round2(p.x), round2(p.y), round2(p.z), id);
  const owner = callerOf(call, ctx);
  if (owner && String(owner.id) !== id && !owner.bot) policy.award?.(String(owner.id), 'resupply');
  return true;
}

export default {
  id: 'resupply',
  announce(call, { engine, fx }) {
    call.data.landAt = call.at + RESUPPLY.descentMs;
    fx('sup_drop', call.serial, round2(call.x), call.y, round2(call.z), Math.round(call.data.landAt - engine.now));
  },
  execute(call) {
    Object.assign(call.data, { landed: false, uses: RESUPPLY.uses, served: new Map(), pulseAt: 0 });
    call.data.landAt ??= call.at + RESUPPLY.descentMs;
    call.data.expiresAt = call.data.landAt + RESUPPLY.lifeMs;
    call.data.y = call.y;
    return true;
  },
  tick(call, _dt, ctx) {
    const d = call.data, { engine, policy } = ctx, now = engine.now;
    if (now < d.landAt || now < d.pulseAt) return true;
    d.pulseAt = now + RESUPPLY.pulseMs;
    d.y = groundUnder(ctx.api, call.x, d.y, call.z);
    if (!d.landed) {
      d.landed = true;
      ctx.fx('sup_land', call.serial, round2(call.x), d.y, round2(call.z));
    }
    for (const p of engine.entities.values()) {
      if (d.uses <= 0) break;
      if (p.state !== 'alive' || p.npcRole || p.vehicleId || policy.teamFor(p) !== DEFENDER_TEAM) continue;
      if (policy.roles?.isDown?.(p) === true) continue;
      if (Math.hypot(p.x - call.x, p.z - call.z) > RESUPPLY.reach || Math.abs(p.y - d.y) > 3) continue;
      serve(call, ctx, p, now);
    }
    if (d.uses > 0 && now < d.expiresAt) return true;
    ctx.fx('sup_gone', call.serial, round2(call.x), d.y, round2(call.z));
    return false;
  },
  row(call) {
    const d = call.data;
    return [call.serial, round2(call.x), d.y ?? call.y, round2(call.z), Math.round(d.landAt), Math.round(d.expiresAt), d.uses];
  },
};
