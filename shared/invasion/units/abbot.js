/**
 * ABBOT stats and hit volumes. Local space: metres, origin at ground contact, +Y up, forward = -Z.
 *
 * Zones turn with the hull only, so the drum and the narrower mitre on it (two boxes, it tapers) are near square
 * around the turret ring and the barrel is no zone. The furnace on the stern is a weak core only while its shutters
 * are open: while it lays and fires the cannon, staggered, and while it vents (SPECIAL2). The tracks are the
 * destructible parts (boss bar segments): in practice only explosives break them, each one staggers and slows it,
 * and its box goes with it, leaving the chassis rail and the fender armour that stay on the hull.
 * The sponsons (twin pipe guns either side of the glacis) are parts too: shot off, that side goes quiet.
 * `hull` stays the largest box: allied bots aim at the largest one.
 */
import { UNIT_STATE as S } from '../wire.js';

const zone = (id, min, max, extra = {}) => Object.freeze({ id, min: Object.freeze(min), max: Object.freeze(max), ...extra });
const TRACK = { hp: 900, stagger: 1500, slow: 0.6, dropOnBreak: true };
// `bullets: 3` against siege plating's 0.1: rifle fire does 30 % to a sponson, so it is not an explosives-only part.
const SPONSON = { hp: 500, bullets: 3, stagger: 800, dropOnBreak: true };

export default Object.freeze({
  id: 'abbot',
  name: 'ABBOT',
  armor: 'siege',
  hp: 9500,
  speed: 3.0,
  turnRate: 1.0,
  radius: 2.0,
  height: 4.2,
  nav: 'heavy',
  flyHeight: 0,
  cost: 40,
  unlockWave: 6,
  maxAlive: 2,
  supply: 320,
  boss: false,
  wallDps: 300,
  zones: Object.freeze([
    zone('core', [-0.65, 0.95, 3.1], [0.65, 2.05, 3.6], { weak: 3, states: Object.freeze([S.WINDUP, S.ATTACK, S.STAGGER, S.SPECIAL2]), closed: 1 }),
    zone('trackL', [-1.95, 0, -3.25], [-1.15, 1.6, 3.25], TRACK),
    zone('trackR', [1.15, 0, -3.25], [1.95, 1.6, 3.25], TRACK),
    zone('hull', [-1.15, 0.35, -3.2], [1.15, 2.45, 3.15]),
    zone('railL', [-1.48, 0.38, -2.5], [-1.15, 0.95, 2.5]),
    zone('railR', [1.15, 0.38, -2.5], [1.48, 0.95, 2.5]),
    zone('fenders', [-1.9, 1.3, -2.95], [1.9, 1.78, 2.98]),
    zone('deck', [-1.58, 1.78, -2.35], [1.58, 2.45, 2.98]),
    zone('sponsonL', [-1.78, 1.78, -3.07], [-1.2, 2.3, -1.15], SPONSON),
    zone('sponsonR', [1.2, 1.78, -3.07], [1.78, 2.3, -1.15], SPONSON),
    zone('turret', [-1.38, 2.45, -1.5], [1.38, 3.12, 1.4]),
    zone('mitre', [-0.9, 3.12, -0.95], [0.9, 3.75, 0.9]),
    zone('mitreTop', [-0.6, 3.75, -0.6], [0.6, 4.25, 0.55]),
  ]),
});
