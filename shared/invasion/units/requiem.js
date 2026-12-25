/**
 * REQUIEM stats and hit volumes: the battleship of the last wave (server/modes/conquest/invasion/extras/flagship/ flies
 * it, the numbers of what it does are in shared/invasion/extras/flagship.js). Local space: metres, forward = -Z, origin at
 * the lowest point. `static`, `overhead`, `ownWreck`, `span` and `bar` as in ./evensong.js.
 */
import { PARTS } from '../extras/flagship.js';

const zone = (id, min, max, extra = {}) => Object.freeze({ id, min: Object.freeze(min), max: Object.freeze(max), ...extra });
const around = (p, w, h, d, extra) => zone(p.id, [p.x - w, p.y - h, p.z - d], [p.x + w, p.y + h, p.z + d], extra);

export default Object.freeze({
  id: 'requiem',
  name: 'REQUIEM',
  armor: 'medium',
  hp: 12000,
  speed: 7,
  radius: 11,
  span: 48,
  height: 46,
  nav: 'air',
  flyHeight: 33,
  cost: 60,
  unlockWave: 99,
  maxAlive: 1,
  supply: 900,
  boss: false,
  bar: Object.freeze([...PARTS.guns.map(g => [g.id, [g.id]]), ['flak', PARTS.flaks.map(f => f.id)]]),
  static: true,
  overhead: true,
  ownWreck: true,
  wallDps: 0,
  zones: Object.freeze([
    ...PARTS.guns.map(g => around(g, 3.4, 2.4, 4, { hp: 2400, weak: 1.6 })),
    ...PARTS.flaks.map(f => around(f, 1.8, 1.7, 1.8, { hp: 700 })),
    // The eye is only bare while it charges and burns (UNIT_STATE.SPECIAL).
    around(PARTS.eye, 3, 2.9, 3, { weak: 2.4, states: Object.freeze([4]), closed: 0.4 }),
    zone('hull', [-9, 5.4, -30], [9, 19, 36]),
    zone('hull', [-5.6, 7.4, -40], [5.6, 17.6, -30]),
    zone('hull', [-2.6, 10, -48], [2.6, 16, -40]),
    zone('hull', [-6.6, 7.2, 36], [6.6, 18, 46]),
    zone('tower', [-4.4, 19, -12], [4.4, 26, 24]),
    zone('tower', [-2.6, 26, 2], [2.6, 42, 8.5]),
    zone('tower', [-4.2, 26, -11], [4.2, 38, -8]),
  ]),
});
