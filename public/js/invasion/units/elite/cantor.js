// ASCENDED CANTOR, client side: the tell of DA CAPO. Only the encore goes from ATTACK straight back into WINDUP;
// while the pipes relight, their mouths burn and throw embers. The trick itself is in the server's elite/cantor.js.
import { UNIT_STATE } from '../../../../../shared/invasion/wire.js';

const { WINDUP, ATTACK } = UNIT_STATE;
// Pipe mouths in model space, as in models/cantor.js.
const MOUTHS = [
  ['pipe0', [-0.34, 2.525, 0.205]], ['pipe1', [-0.172, 2.56, 0.205]], ['rack', [0, 2.6, 0.205]],
  ['pipe3', [0.172, 2.56, 0.205]], ['pipe4', [0.34, 2.525, 0.205]],
];
/** After this long without a frame (off screen) the last seen state says nothing. */
const STALE_MS = 500;

export default {
  frame(u, dt, ctx) {
    const d = u.data, now = performance.now(), prev = now - (d.capoSeen ?? 0) < STALE_MS ? d.capoState : null;
    d.capoSeen = now;
    d.capoState = u.state;
    if (u.state !== WINDUP) { d.capo = false; return; }
    if (prev === ATTACK) { d.capo = true; d.capoAt = 0; }
    if (!d.capo || !ctx?.fx || !ctx.partPoint || u.dist > 140 || u.lost?.('rack')) return;
    d.capoAt -= dt;
    if (d.capoAt > 0) return;
    // Faster as the brace fills.
    d.capoAt = Math.max(0.06, 0.16 - (u.stateTime ?? 0) * 0.05);
    d.capoPipe = ((d.capoPipe ?? 0) + 2) % MOUTHS.length;
    const [part, local] = MOUTHS[d.capoPipe], at = ctx.partPoint(part, local);
    if (!at) return;
    ctx.fx.emit('fire', at, { count: 3, scale: 0.6 });
    if (u.dist < 90) ctx.fx.sparks(at[0], at[1], at[2], 8, { speed: 3.6, size: 0.07, life: 0.6 });
  },
};
