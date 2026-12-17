// ASCENDED ACOLYTE, client side: continuous effects of its trick. See server/modes/conquest/invasion/units/elite/README.md
// CENSURE tell: while the rifle is raised at the sky, embers gather at the muzzle, faster as the shell nears.
import { UNIT_STATE as S } from '../../../../../shared/invasion/wire.js';

// The server raises it to 0.9 rad; an ordinary volley at a soldier stays well below this.
const SKY = 0.72, WINDUP_S = 0.95;
const MUZZLE = [0.13, 1.362, -1];

export default {
  frame(u, dt, ctx) {
    if (!ctx.fx?.sparks || !ctx.partPoint) return;
    if ((u.state !== S.WINDUP && u.state !== S.ATTACK) || !(u.aimPitch > SKY) || (u.parts && u.lost?.('gun'))) {
      u.data.censureAt = 0;
      return;
    }
    u.data.censureAt = (u.data.censureAt ?? 0) - dt;
    if (u.data.censureAt > 0) return;
    const charge = u.state === S.ATTACK ? 1 : Math.min(1, Math.max(0, u.stateTime / WINDUP_S));
    u.data.censureAt = 0.14 - 0.09 * charge;
    const at = ctx.partPoint('gun', MUZZLE);
    if (!at) return;
    ctx.fx.sparks(at[0], at[1], at[2], 4 + Math.round(9 * charge), { color: 0xffb030, speed: 2 + 3.5 * charge, size: 0.9 + 0.6 * charge, life: 0.45 });
  },
};
