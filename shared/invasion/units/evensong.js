/**
 * EVENSONG stats and hit volumes: the organ airship (server/modes/conquest/invasion/extras/airship/ flies it, the
 * numbers of what it does are in shared/invasion/extras/airship.js). Local space: metres, forward = -Z, origin at the
 * lowest point of the machine. It is no unit of a wave: `static` keeps it out of the wave's count and caps.
 *   `span`       half its length, for what looks further than `radius` (support calls, culling)
 *   `overhead`   too high to threaten the ground it is over: deploy points stay open under it
 *   `ownWreck`   its module stages the death and leaves the wreck
 *   `bar`        it gets the boss bar without being a boss, with these chips: [name, its zones]
 */
import { CELL_EDGES, HULL, PARTS, hullRadius } from '../extras/airship.js';

const r2 = n => Math.round(n * 100) / 100;
const zone = (id, min, max, extra = {}) => Object.freeze({ id, min: Object.freeze(min.map(r2)), max: Object.freeze(max.map(r2)), ...extra });
const around = (p, w, h, d, extra) => zone(p.id, [p.x - w, p.y - h, p.z - d], [p.x + w, p.y + h, p.z + d], extra);

/** A slice of the envelope as two crossed boxes that together stay inside the round hull. */
function slice(id, z0, z1, extra = {}) {
  const r = (hullRadius(z0) + hullRadius(z1) + hullRadius((z0 + z1) / 2)) / 3, y = HULL.axis;
  return [zone(id, [-r * 0.93, y - r * 0.55, z0], [r * 0.93, y + r * 0.55, z1], extra),
    zone(id, [-r * 0.6, y - r * 0.92, z0], [r * 0.6, y + r * 0.92, z1])];
}
function cell(i) {
  const a = CELL_EDGES[i], b = CELL_EDGES[i + 1], mid = i === 0 ? a + 4.5 : i === 4 ? b - 5 : null, id = `cell${i + 1}`, hp = { hp: 1000 };
  return mid === null ? slice(id, a, b, hp) : i === 0 ? [...slice(id, mid, b, hp), ...slice(id, a, mid)] : [...slice(id, a, mid, hp), ...slice(id, mid, b)];
}

export default Object.freeze({
  id: 'evensong',
  name: 'EVENSONG',
  armor: 'medium',
  hp: 9000,
  speed: 5.4,
  radius: 9,
  span: 36,
  height: 24.5,
  nav: 'air',
  flyHeight: 26,
  cost: 40,
  unlockWave: 99,
  maxAlive: 1,
  supply: 450,
  boss: false,
  bar: Object.freeze([['gas', CELL_EDGES.slice(1).map((_, i) => `cell${i + 1}`)], ['engines', PARTS.engines.map(e => e.id)], ['lamps', PARTS.lamps.map(l => l.id)],
    ['rack', ['rack']], ['gondola', ['gondola']]]),
  static: true,
  overhead: true,
  ownWreck: true,
  wallDps: 0,
  zones: Object.freeze([
    ...PARTS.engines.map(e => around(e, 1.25, 1.35, 2.3, { hp: 760, weak: 1.5 })),
    ...PARTS.lamps.map(l => around(l, 1.05, 1.05, 1.05, { hp: 130 })),
    around(PARTS.gondola, 2.3, 1.5, 5.4, { hp: 1000 }),
    // The bells are only bare while it drops them (UNIT_STATE.ATTACK).
    around(PARTS.rack, 2.6, 1.5, 6, { hp: 1100, weak: 2, states: Object.freeze([3]), closed: 0.5 }),
    ...[0, 1, 2, 3, 4].flatMap(cell),
    zone('organ', [-3.4, 0, -6.4], [3.4, 6, 5.4]),
    zone('hull', [-1.4, 5.2, -26], [1.4, 7, 24]),
    zone('fin', [-0.5, 14, 24.5], [0.5, 24.5, 34.5]),
    zone('fin', [-10.2, 13.8, 24.5], [10.2, 15.4, 34.5]),
  ]),
});
