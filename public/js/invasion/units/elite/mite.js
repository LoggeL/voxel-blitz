// ASCENDED MITE, client side: embers off the flared furnace while it winds up its rebound (SPECIAL).
// The trick: server/modes/conquest/invasion/units/elite/mite.js
import { UNIT_STATE } from '../../../../../shared/invasion/wire.js';

const EMBER = { color: 0xff9a2e, speed: 3.6, size: 0.85, life: 0.4 };

export default {
  frame(u, dt, ctx) {
    if (u.state !== UNIT_STATE.SPECIAL) { u.data.emberAt = 0; return; }
    u.data.emberAt = (u.data.emberAt ?? 0) - dt;
    if (u.data.emberAt > 0) return;
    u.data.emberAt = 0.09;
    ctx.fx?.sparks?.(u.x, u.y + 0.55, u.z, 4, EMBER);
  },
};
