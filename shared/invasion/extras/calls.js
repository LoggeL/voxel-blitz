// Numbers and names of the four extra support calls (BELL DROP, FREIGHT 404, DECOY REGIMENT, HORNETS), shared by the
// server (support/calls/<id>.js), the client (public/js/invasion/support/<id>.js) and the hotbar.
// Price, cooldown and delay live in SUPPORT_CALLS (shared/invasion/rules.js). Metres, milliseconds, damage before
// the global combat scale.

/** Calls per page of the hotbar; page 1 is what Invasion had before, page 2 the rest. */
export const CALLS_PER_PAGE = 6;
export const callPages = ids => Array.from({ length: Math.ceil(ids.length / CALLS_PER_PAGE) }, (_, i) => ids.slice(i * CALLS_PER_PAGE, (i + 1) * CALLS_PER_PAGE));
/** The two pages of the hotbar. */
export const PAGE_NAMES = Object.freeze(['STANDARD', 'SPECIAL']);

/** Calls that are aimed as a line: the second click sets the heading. */
export const LINE_CALLS = Object.freeze(new Set(['airstrike', 'napalm', 'freight']));

export const BELL = Object.freeze({
  radius: 6.5, damage: 2600, crush: 3.4, structureDamage: 1600,
  /** The toll of the impact. Weak points that are otherwise closed stay open for `openMs`. */
  toll: Object.freeze({ radius: 26, staggerMs: 3200, bossMs: 1100, openMs: 6500 }),
  /** What the cracked bell answers a hard knock with, and how often it does so before it bursts. */
  ring: Object.freeze({ radius: 14, staggerMs: 1300, bossMs: 0, openMs: 2600, gapMs: 2200, max: 7, hurl: 11 }),
  /** Blasts of at least this radius, reaching the bell, and hulls at least this wide make it ring. */
  knock: Object.freeze({ blast: 2.5, hull: 1.05 }),
  lifeMs: 75000,
  burst: Object.freeze({ radius: 8, damage: 700 }),
  /** The mesh the hidden cover has to stay inside: lip radius, height and lean. */
  shape: Object.freeze({ lip: 3.4, height: 5.4, lean: 0.1 }),
});

/** Cells of the cover inside the bell, relative to its centre column: [dx, dy, dz]. */
export const BELL_CELLS = Object.freeze((() => {
  const out = [];
  for (let y = 0; y < 4; y++) for (let x = -1; x <= 1; x++) for (let z = -1; z <= 1; z++) {
    if ((y >= 2 && x && z) || (y >= 3 && (x || z))) continue;
    out.push(Object.freeze([x, y, z]));
  }
  return out;
})());

export const FREIGHT = Object.freeze({
  half: 56, step: 4, speed: 34, cars: 5, carLength: 9.4, gap: 0.8,
  /** Loading gauge: half width and height above the rails. Whatever is not ground is cut out of it. */
  gauge: Object.freeze({ half: 1.9, height: 4.6 }), cutsPerTick: 90, cutsTotal: 1500,
  /** Steepest grade of the rails; where the ground falls away faster they stand on trestles. */
  grade: 0.22,
  /** It is late, and sometimes later than that. */
  late: Object.freeze({ chance: 0.4, minMs: 1200, maxMs: 2600 }),
  hornMs: 2300,
  damage: 1700, heavyDamage: 2300, landing: 260,
  /** Units up to `light` metres of radius are thrown, wider ones shoved aside, from `block` on they stop the train. */
  light: 1.0, block: 2.4, blockDamage: 3600,
  derail: Object.freeze({ radius: 11, damage: 1300, staggerMs: 1800 }),
  structureShare: 0.55,
  soldier: Object.freeze({ damage: 8, side: 30, up: 13 }), hull: 260,
});
export const freightLength = FREIGHT.cars * (FREIGHT.carLength + FREIGHT.gap) + FREIGHT.carLength;
/** How long the train needs from the first to the last metre of its line. */
export const freightRunMs = length => (length + freightLength) / FREIGHT.speed * 1000;

export const DECOYS = Object.freeze({
  soldiers: 10, lifeMs: 55000, popMs: 900,
  /** Hits an inflatable soldier takes before it takes off; two within `hitGapMs` count once. */
  patches: 4, tankPatches: 16, hitGapMs: 220,
  /** Machines take an inflatable for this much nearer than it is. */
  lure: 0.5,
  tank: Object.freeze({ units: 4, reach: 7, fuseMs: 1100, radius: 9.5, damage: 1250, weight: Object.freeze({ heavy: 2, siege: 4 }) }),
});

/** Where the inflatables stand: [metres to the right, metres ahead] of the crate. Index 0..9 soldiers, 10 the tank. */
export const DECOY_LAYOUT = Object.freeze([[-1.2, 6.2], [1.6, 5.9], [-4.1, 5.2], [4.6, 5], [-7, 3.6], [7.3, 3.9], [-3, 2.4], [3.4, 2.2], [-5.8, 0.4], [6, 0.2], [0, 0]]
  .map(p => Object.freeze(p)));
export const DECOY_TANK = 10;
export function decoySpot(x, z, yaw, i) {
  const [side, ahead] = DECOY_LAYOUT[i], c = Math.cos(yaw), s = Math.sin(yaw);
  return [x + c * side - s * ahead, z - s * side - c * ahead];
}

export const HORNETS = Object.freeze({
  drones: 30, packs: 6, lifeMs: 15000, openMs: 700, range: 60, speed: 15,
  stingMs: 320, part: 11, body: 4, air: 2.2, stings: 7,
  /** A unit with hornets in its sensors sees nobody; flyers also slow down. */
  blindMs: 700, slow: 0.55,
  /** What is left of a pack goes off on its last victim. */
  last: 45,
});

export const LAUNCHES = Object.freeze(['bell', 'freight', 'decoys', 'hornets']);
