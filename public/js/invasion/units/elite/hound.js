// ASCENDED HOUND, client side. Its rebound is the only crouch that follows a jump without a pause: while it
// lasts the core spits embers, so the second pounce can be told from a skid at a glance.
import { kit as K } from '../kit.js';

export default {
  frame(u, dt, ctx) {
    const d = u.data, S = K.anim.STATE;
    if (!d) return;
    if (u.state !== d.ascState) {
      d.ascRebound = u.state === S.WINDUP && d.ascState === S.JUMP;
      d.ascState = u.state;
      d.ascIn = 0;
    }
    if (!d.ascRebound || u.state !== S.WINDUP || u.dist > 70 || !ctx?.fx || !ctx.partPoint) return;
    d.ascIn -= dt;
    if (d.ascIn > 0) return;
    d.ascIn = 0.09;
    const at = ctx.partPoint('body', [0, 1.12, -0.45]);
    if (!at) return;
    ctx.fx.sparks?.(at[0], at[1], at[2], 8, { speed: 5, size: 1, life: 0.45 });
    ctx.fx.emit?.('ember', at, { count: 2, scale: 0.5 });
  },
};
