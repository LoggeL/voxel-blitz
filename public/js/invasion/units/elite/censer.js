// ASCENDED CENSER, client side: embers pour out of the censer while it is feeding its coals
// (REKINDLE, see server/modes/conquest/invasion/units/elite/censer.js): through the salvo and the stoke.
import { kit as K } from '../kit.js';

const LID = [0, 1.98, 1.38];

export default {
  frame(u, dt, ctx) {
    const fx = ctx?.fx, S = K.anim.STATE, d = u.data;
    if (!fx || u.dist > 150 || u.lost('core') || (u.state !== S.ATTACK && u.state !== S.SPECIAL)) return;
    d.eliteEmbers = (d.eliteEmbers ?? 1) + dt * (u.state === S.SPECIAL ? 9 : 5) * (u.dist > 70 ? 0.5 : 1);
    if (d.eliteEmbers < 1) return;
    d.eliteEmbers %= 1;
    const at = ctx.partPoint('lid', LID);
    if (at) fx.sparks(at[0], at[1], at[2], 7, { color: 0xff6a1e, speed: 4.5, size: 1.25, life: 0.7 });
  },
};
