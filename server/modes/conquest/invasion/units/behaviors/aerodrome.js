// The Forge's service station is a static unit, so all weapon families
// (including a human gunner's hitscan and a pilot's bombs) share one body.
import { UNIT_STATE as S } from '../../../../../../shared/invasion/wire.js';
import { findAircraft } from './_antiair.js';

export default {
  spawn(u, api) { u.data.next = api.now + 1600; },
  update(u, api, dt) {
    const d = u.data, now = api.now;
    if (api.partLost(u, 'flak') || api.staggered(u, dt) || now < d.next) return;
    const v = findAircraft(u, api, 157);
    if (!v || v.flaresUntil > now) { d.next = now + 240; api.setState(u, S.IDLE); return; }
    api.aim(u, v.x, v.y + 1, v.z);
    if (u.state !== S.ATTACK && u.state !== S.WINDUP) {
      d.lock = v.id; d.next = now + 1080; d.rounds = 0;
      api.setState(u, S.WINDUP, 1080);
      api.fx('banner', 'airstrip-flak', 'FORGE • FLAK LOCK', 'BREAK AWAY OR DROP FLARES', 'danger', 1600, u.x, u.z, 0, 2);
      return;
    }
    if (d.lock !== v.id) { api.setState(u, S.IDLE); return; }
    if (!d.rounds) api.setState(u, S.ATTACK, 1050);
    api.hitscan(u, { from: [u.x, u.y + 7, u.z], to: [v.x, v.y + 1.1, v.z], range: 196,
      damage: 22, spread: .015, style: 'flak' });
    d.next = now + 155;
    if (++d.rounds >= 7) { d.next = now + 3500; api.setState(u, S.IDLE); }
  },
  onPartDestroyed(u, id, api) {
    api.setState(u, S.SPECIAL);
    api.fx('banner', 'airstrip-flak', 'FLAK DOWN', 'HIT THE ORANGE FUEL PIPE', 'own', 2800, u.x, u.z, 0, 2);
  },
};
