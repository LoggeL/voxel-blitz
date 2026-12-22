// GRAND BERTHA, the railway gun of the home side: numbers and geometry that server and client share.
// Server: server/modes/conquest/invasion/extras/bertha/, client: public/js/invasion/extras/bertha/.

export const BERTHA = Object.freeze({
  charge: Object.freeze({
    /** Percent for a wave whose line held, and for one that cost a line. */
    held: 16, lost: 8,
    /** Damage to heavy, siege and boss machines that is worth 100 percent, per human strength of the team. */
    damage: 45000,
    /** Percent for a core that was picked up, by tier (heavy, siege, boss), divided by the same strength. */
    cores: Object.freeze([0, 3, 6, 12]),
  }),
  /** Somebody may hold the fire control this long. */
  aimMs: 30000,
  /** From the order to the shot (the crew lays her), and from the shot to the impact. */
  countMs: 3000, flightMs: 4500,
  /** The bots take over after this long without a single human on his feet. */
  botAfterMs: 25000,
  /** Where a mark may lie: metres west and east of the front post, and off the map's edges. */
  reach: Object.freeze({ west: 28, east: 235, edge: 18 }),
  /** The track runs along the northern ridge; she stands `back` metres west of the front post, at least at `minX`. */
  track: Object.freeze({ z: 4, y: 67, back: 185, minX: -38 }),
});

/**
 * The shells. `radius`: how far the pressure reaches, `core`: where it is worst. `unlock` tells the fire control what
 * a locked one waits for.
 */
export const SHELLS = Object.freeze([
  Object.freeze({ id: 'he', name: 'HIGH EXPLOSIVE', note: 'FLATTENS EVERYTHING', color: '#ffb45a', radius: 30, core: 11, crater: 11, depth: 5, unlock: '' }),
  Object.freeze({ id: 'shovel', name: 'SHOVEL', note: 'DIGS A PIT ACROSS THE LANE', color: '#7fe0a0', radius: 15, core: 7, long: 16, wide: 3.6, depth: 7, unlock: 'HOLD WAVE 3' }),
  Object.freeze({ id: 'bell', name: "CHOIRMASTER'S OWN", note: 'THEY FIGHT EACH OTHER, 9 S', color: '#a9c8ff', radius: 28, core: 5, ms: 9000, unlock: 'BRING DOWN AN ABBOT' }),
]);
export const SHOVEL_WAVE = 3;

export const shellIndex = id => SHELLS.findIndex(shell => shell.id === id);

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Where she stands while `post` (of the front line) is held: the middle of her carriage. */
export function stationOf(post) {
  const { z, y, back, minX } = BERTHA.track;
  return { x: Math.max(minX, Math.round(post.x - back)), y, z };
}

/** A mark brought into her field of fire. */
export function clampMark(post, x, z, size) {
  const { west, east, edge } = BERTHA.reach;
  return {
    x: clamp(x, Math.max(edge, post.x - west), Math.min(size.sx - edge, post.x + east)),
    z: clamp(z, edge, size.sz - edge),
  };
}

/** Unit vector along the pit of a SHOVEL at (x, z): square to the nearest lane, so the pit lies across it. */
export function pitAxis(lines, x, z) {
  let best = Infinity, ax = 0, az = 1;
  for (const line of lines ?? []) for (const lane of line.lanes ?? []) {
    const points = lane.points ?? [];
    for (let i = 1; i < points.length; i++) {
      const [px, pz] = points[i - 1], dx = points[i][0] - px, dz = points[i][1] - pz, len2 = dx * dx + dz * dz;
      if (len2 < 1) continue;
      const k = clamp(((x - px) * dx + (z - pz) * dz) / len2, 0, 1), d = Math.hypot(px + dx * k - x, pz + dz * k - z);
      if (d >= best) continue;
      best = d;
      const len = Math.sqrt(len2);
      ax = -dz / len; az = dx / len;
    }
  }
  return az < 0 ? { x: -ax, z: -az } : { x: ax, z: az };
}

/** Place of the shell at `k` (0 muzzle, 1 impact) of its flight. Returns `out` [x, y, z]. */
export function flightPoint(from, to, k, out = [0, 0, 0]) {
  const rise = 55 + Math.hypot(to[0] - from[0], to[2] - from[2]) * 0.16;
  out[0] = from[0] + (to[0] - from[0]) * k;
  out[2] = from[2] + (to[2] - from[2]) * k;
  out[1] = from[1] + (to[1] - from[1]) * k + rise * 4 * k * (1 - k);
  return out;
}
