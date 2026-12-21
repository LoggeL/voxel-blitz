// AEGIS PYLON. It feeds the shield dome of the fabricator it stands beside (fabricator/defence.js reads
// `feeding`) and does nothing else: it cannot shoot back, so whoever gets a line on its coil breaks it.
//   SPECIAL   it unfolds for 2.4 s after it was put down: no power yet.
//   IDLE      it feeds.
import { UNIT_STATE as S } from '../../../../../../shared/invasion/wire.js';
import { settle } from './_static.js';

export const AEGIS = Object.freeze({ deployMs: 2400 });

const round2 = n => Math.round(n * 100) / 100;

/** Does this pylon give power right now? Not while it unfolds, and not while an EMP STRIKE holds it. */
export const feeding = u => u.alive && u.state !== S.SPECIAL && !u.data._emp;

export default {
  spawn(u, api) { api.setState(u, S.SPECIAL, AEGIS.deployMs); },
  update(u, api, dt) {
    settle(u, api, dt);
    if (u.state === S.SPECIAL ? api.now >= u.stateUntil : u.state !== S.IDLE) api.setState(u, S.IDLE);
  },
  onDeath(u, api) { api.fx('boom', round2(u.x), round2(u.y + 2.2), round2(u.z), 3.2, 'core'); },
};
