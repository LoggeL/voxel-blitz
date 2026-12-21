// ASCENDED TEMPLAR, client side: while it vents, heat pours along the ground until the exhaust ring goes off
// (server/modes/conquest/invasion/units/elite/templar.js).
import { UNIT_STATE as S } from '../../../../../shared/invasion/wire.js';

const TELL_S = 1;

export default {
  frame(u, dt, ctx) {
    if (u.state !== S.SPECIAL2 || u.stateTime > TELL_S || u.lost('drum') || u.dist > 90 || !ctx.fx) return;
    u.data.exhaustFx = (u.data.exhaustFx ?? 0) - dt;
    if (u.data.exhaustFx > 0) return;
    u.data.exhaustFx = 0.07;
    const a = Math.random() * Math.PI * 2, r = 0.6 + 3.6 * u.stateTime / TELL_S * Math.random();
    ctx.fx.emit?.('ember', [u.x + Math.cos(a) * r, u.y + 0.2, u.z + Math.sin(a) * r], { count: 2, scale: 0.6 });
    ctx.fx.emit?.('smoke', [u.x + Math.cos(a) * r, u.y + 0.15, u.z + Math.sin(a) * r], { count: 1, scale: 0.5, speed: 0.5 });
  },
};
