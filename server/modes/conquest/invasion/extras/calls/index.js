// Extra 'calls': hooks are documented in ../index.js. The four calls themselves live in support/calls/; this module
// only places them for free: inv:debug:x:calls_<bell|freight|decoys|hornets>[_<metres ahead>[_<quarter turns>]].
import { LAUNCHES } from '../../../../../../shared/invasion/extras/calls.js';

/** Metres in front of the sender, and the heading relative to his (1/256 turns): the train crosses his view. */
const PLACES = Object.freeze({ bell: [24, 0], freight: [26, 64], decoys: [14, 0], hornets: [10, 0] });

export function create(policy) {
  return {
    debug([id, metres, quarters], player) {
      if (!LAUNCHES.includes(id) || player.state !== 'alive') return { ok: false, reason: 'arg' };
      const [ahead, turn] = PLACES[id], d = Number(metres) || ahead;
      const yaw256 = Math.round(player.yaw / (Math.PI * 2) * 256) + (quarters === undefined ? turn : Number(quarters) * 64 || 0);
      return policy.support.place(player, id, player.x - Math.sin(player.yaw) * d, player.z - Math.cos(player.yaw) * d, yaw256);
    },
  };
}
