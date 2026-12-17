// ASCENDED BELLRINGER, client side: the tell of its last rites (server/.../units/elite/bellringer.js).
// Gold embers lift off the bell once it is hurt, and pour off it while it tolls on the health it held on with.
import { UNIT_STATE as S } from '../kit.js';

export default {
  frame(u, dt, ctx) {
    if (u.dist > 70 || !(u.hp > 0 && u.hp <= 0.45) || !ctx?.fx?.sparks || !ctx.partPoint) return;
    if (u.state === S.ATTACK || u.state === S.DYING) return;
    const lit = u.state === S.WINDUP && u.hp <= 0.31;
    const d = u.data;
    d.rites = (d.rites || 0) + (lit ? 55 : 9) * dt;
    if (d.rites < 3) return;
    const count = Math.min(12, Math.floor(d.rites));
    d.rites -= count;
    const at = ctx.partPoint('bell', [0, 1.75, 0.3]);
    if (at) ctx.fx.sparks(at[0], at[1], at[2], count,
      { color: 0xffc04a, speed: lit ? 5 : 2, size: lit ? 0.09 : 0.06, life: lit ? 0.7 : 0.5 });
  },
};
