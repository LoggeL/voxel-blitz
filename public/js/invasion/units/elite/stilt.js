// ASCENDED STILT, client side: embers pour off the muzzle while it cranks its gun at the sky for the
// flush shell. Read from the pose (settling with the gun raised), no event needed. See
// server/modes/conquest/invasion/units/elite/stilt.js
import { UNIT_STATE } from '../../../../../shared/invasion/wire.js';

const MUZZLE = [1.3, 5.02, -3.6];
const EMBER = { color: 0xff9a2e, speed: 3.5, size: 1.2, life: 0.55 };

export default {
  frame(u, dt, ctx) {
    if (u.state !== UNIT_STATE.WINDUP || !(u.aimPitch > 0.55) || u.dist > 140) return;
    if (!ctx?.fx?.sparks || !ctx.partPoint) return;
    const d = u.data;
    if ((d.flushEmber = (d.flushEmber ?? 0) - dt) > 0) return;
    d.flushEmber = 0.08;
    const at = ctx.partPoint('barrel', MUZZLE);
    if (at) ctx.fx.sparks(at[0], at[1], at[2], 6, EMBER);
  },
};
