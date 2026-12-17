// ASCENDED WARDEN, client side: while the reckoning winds up, embers pour off the door (the server marks
// the tell with a bowed aim, see server/modes/conquest/invasion/units/elite/warden.js).
import { UNIT_STATE as S } from '../../../../../shared/invasion/wire.js';

export default {
  frame(u, dt, ctx) {
    if (u.state !== S.IDLE || !(u.aimPitch < -1.25) || u.hp <= 0 || u.lost('shield')) return;
    u.data.reckonFx = (u.data.reckonFx ?? 0) - dt;
    if (u.data.reckonFx > 0 || !ctx.fx) return;
    u.data.reckonFx = 0.09;
    const at = ctx.partPoint('shield', [(Math.random() - 0.5) * 0.9, 0.35 + Math.random() * 1.6, -0.68]);
    if (!at) return;
    ctx.fx.sparks?.(at[0], at[1], at[2], 5, { color: 0xff8a2a, speed: 3.2, size: 0.95, life: 0.5 });
    ctx.fx.emit?.('ember', at, { count: 2, scale: 0.55 });
  },
};
