// GRAVITY ENGINE. It hangs over a fabricator and does nothing but keep LOW GRAVITY going (extras/litany/engine.js puts it
// there and ends the litany with it).
//   SPECIAL   the dome under it stands: nothing gets through.
//   IDLE      the dome is down: the core is open.
import { UNIT_STATE as S } from '../../../../../../shared/invasion/wire.js';

const round2 = n => Math.round(n * 100) / 100;

export default {
  spawn(u, api) { api.setState(u, S.SPECIAL); },
  update(u, api) {
    u.vx = u.vy = u.vz = 0;
    const want = u.data.covered?.() ? S.SPECIAL : S.IDLE;
    if (u.state !== want) api.setState(u, want);
  },
  /** An EMP finds nothing to blind. */
  onEmp: () => true,
  onDamage: (u, hit) => (u.state === S.SPECIAL ? 0 : hit.amount),
  onDeath(u, api) { api.fx('boom', round2(u.x), round2(u.y + 3), round2(u.z), 6, 'core'); },
};
