// ORBITAL LANCE: a warning ring for the call's delay, then a beam from orbit.
// It comes from above, so cover does not help and flyers over the ring burn too.
// fx at the request: ['sup_lance', serial, x, y, z, ms, radius]; at the strike: ['sup_beam', serial, x, y, z, radius].
import { blast, callerOf, round2 } from '../blast.js';

export const LANCE = Object.freeze({ radius: 12, damage: 4000, minShare: 0.35, crater: 4.6, blocks: 150 });

export default {
  id: 'lance',
  announce(call, { engine, fx }) {
    fx('sup_lance', call.serial, round2(call.x), call.y, round2(call.z), Math.round(call.at - engine.now), LANCE.radius);
  },
  execute(call, ctx) {
    const y = ctx.api.groundY(call.x, call.z);
    ctx.fx('sup_beam', call.serial, round2(call.x), y, round2(call.z), LANCE.radius);
    blast(ctx, callerOf(call, ctx), call.x, y + 1, call.z, { radius: LANCE.radius, damage: LANCE.damage, falloff: 0.8,
      minShare: LANCE.minShare, los: false, key: 'lance', style: 'lance', terrain: LANCE.crater, blocks: LANCE.blocks });
    return false;
  },
};
