// Contraptions: the four machines that move other machines (spring plate, thresher, wrecking arm, junk trebuchet).
// Numbers and geometry both sides read. The server decides (server/.../structures/kinds/), the client draws
// (public/js/invasion/extras/contraptions/). Catalog entries: shared/invasion/build.js.

export const CONTRAPTION_KINDS = Object.freeze(['springplate', 'thresher', 'wreckarm', 'trebuchet']);

/** [along x, along z] and [across x, across z] of each facing 0..3, as BUILD_FACINGS. */
const ALONG = [[1, 0], [0, 1], [-1, 0], [0, -1]], ACROSS = [[0, 1], [-1, 0], [0, -1], [1, 0]];

/** World point `along` metres ahead of (x, z) and `across` metres beside it. */
export function offsetOf(facing, x, z, along, across) {
  const [lx, lz] = ALONG[facing], [ax, az] = ACROSS[facing];
  return [x + lx * along + ax * across, z + lz * along + az * across];
}
/** The reverse: { along, across } of the world offset (dx, dz). */
export function localOf(facing, dx, dz) {
  const [lx, lz] = ALONG[facing], [ax, az] = ACROSS[facing];
  return { along: dx * lx + dz * lz, across: dx * ax + dz * az };
}

/** Modes on the wire: row = [structure id, mode, server ms the mode began at, ...numbers of the kind]. */
export const MODE = Object.freeze({
  ready: 0,
  /** Spring plate: winding down again / a hull is standing on it. */
  winding: 1, jammed: 2,
  /** Thresher: a soldier in the gap has tripped the bar / choked / running backwards to clear itself. */
  barred: 1, choked: 2, clearing: 3,
  /** Wrecking arm: the ball swings / is winched back up. */
  swinging: 1, winching: 2,
  /** Trebuchet: the arm is winding for a throw / being hauled down again. */
  aiming: 1, hauling: 2,
});

export const SPRINGPLATE = Object.freeze({
  weapon: 'springplate', half: 1.5,
  /** From the first foot on the plate to the snap, and until it is wound down again. */
  fuseMs: 170, windMs: 4200, jamMs: 7000,
  /** How far and how high it throws, by armour class. Heavier hulls only jam it. */
  throws: Object.freeze({ light: Object.freeze({ dist: 20, apex: 6.5 }), medium: Object.freeze({ dist: 13, apex: 4.4 }) }),
  most: 5,
  jamDamage: Object.freeze({ heavy: 70, siege: 220 }), jamDps: 28,
  /** A soldier who jumps on it: launch speeds in m/s. Up 15.5 comes down again without a broken leg. */
  soldier: Object.freeze({ up: 15.5, ahead: 21 }),
});

/** What a fall costs a machine that was thrown by any of the four. */
export const FALL = Object.freeze({
  base: 34, perMetre: 11, slam: 70, staggerMs: 1500,
  /** Whoever it lands on. */
  bowl: 60, bowlRadius: 1.1, bowlMs: 900,
});

export const THRESHER = Object.freeze({
  weapon: 'thresher',
  /** The open gap between the posts, the drum's radius and the height of its axle. */
  half: 2, drumRadius: 0.95, axle: 1.15, reach: 0.9, stepMs: 100,
  bite: Object.freeze({ light: 130, medium: 34, heavy: 330, siege: 330 }), partBite: 260,
  /** Load 0..1: what each meal adds, what the drum digests a second, and where it chokes (ruined: `worn`). */
  load: Object.freeze({ light: 0.13, medium: 0.3, holding: 0.12 }), digest: 0.1, worn: 0.6,
  chokeDamage: 120, chokedMs: 6500, clearingMs: 1500, spit: Object.freeze({ dist: 7, apex: 2.6 }),
  /** A soldier in the gap trips the bar: the drum stands still until this long after. */
  barMs: 700,
});

export const WRECKARM = Object.freeze({
  weapon: 'wreckarm',
  /** The jib's tip: metres ahead of the plinth and over its foot. The chain hangs from it. */
  reach: 11, height: 14.2, chain: Object.freeze([8, 15]), clearance: 0.75,
  radius: 1.3, gravity: 13, damping: 0.06,
  /** The winch holds the ball at this angle, to one side and then the other. */
  hold: 1.12, stepMs: 1000 / 120, stopAngle: 0.34, mostMs: 24000, winchMs: 5200, firstWinchMs: 1800,
  scanMs: 160, crowd: 5, laneHalf: 7.5, crowdDepth: 2.6,
  damage: 44, partDamage: 78, bossShare: 0.6, throwSpeed: 1.25, hitAgainMs: 1100, soldierPush: 0.85,
  /** What is left of its swing after a hit; heavies throw it back. */
  keep: Object.freeze({ light: 0.94, medium: 0.86, heavy: -0.25, siege: -0.35, wall: -0.35 }),
  wallDamage: 130, /** Shot down it falls the way it faces, mast and jib, and is on the ground after `ms`. */
  topple: Object.freeze({ damage: 260, half: 1.8, length: 23, ms: 1700 }),
});

export const TREBUCHET = Object.freeze({
  weapon: 'trebuchet', range: 125, minRange: 26, axle: 5.2, arm: 6.4,
  windMs: 1500, haulMs: 5200, scanMs: 500, skyClear: 26,
  /** The pile beside it. The engineers bring the first pieces along. */
  pile: 8, first: Object.freeze([0, 1]),
  /** Scrap it can reach: wrecks and loose rubble around it. */
  gather: 24, rubbleReach: 14, rubbleMs: 1500, rubbleBelow: 3,
  /** Share of a load a wreck is worth; what goes through a thresher counts double. */
  worth: Object.freeze({ light: 0.34, medium: 0.5, heavy: 1, siege: 1 }), thresherFactor: 2,
  /** 0 rubble, 1 a bundle of scrap, 2 what is left of something big: it bounces on along the throw. */
  loads: Object.freeze([
    Object.freeze({ damage: 120, radius: 3.6, bounces: 0 }),
    Object.freeze({ damage: 150, radius: 4.3, bounces: 0 }),
    Object.freeze({ damage: 330, radius: 5, bounces: 2 }),
  ]),
  bounce: Object.freeze({ step: 6.5, ms: 520, share: 0.55 }),
  minValue: 3, value: Object.freeze({ light: 1, medium: 1.8, heavy: 3, siege: 4 }),
  scatter: 1.6, safety: 8,
  /** A light machine that comes this close to a wound arm goes back where it came from. */
  sender: Object.freeze({ radius: 3.4, dist: 42, apex: 13 }),
});

export const throwMs = d => Math.round(Math.max(2100, Math.min(3900, 1900 + d * 16)));

// --- the pendulum -----------------------------------------------------------------------

/** One fixed step (WRECKARM.stepMs) of the ball: s = { theta, omega } in rad, rad/s. Both sides run the same steps. */
export function swingStep(s, length) {
  const h = WRECKARM.stepMs / 1000;
  s.omega += (-WRECKARM.gravity / length * Math.sin(s.theta) - WRECKARM.damping * s.omega) * h;
  s.theta += s.omega * h;
}
/** The highest angle the ball still reaches with the energy it has. */
export function swingAmplitude(s, length) {
  const c = Math.cos(s.theta) - s.omega * s.omega * length / (2 * WRECKARM.gravity);
  return c <= -1 ? Math.PI : Math.acos(Math.min(1, c));
}
/** A quarter of a full swing in seconds, with the stretch a wide angle gives it. */
export const quarterSwing = length => Math.PI / 2 * Math.sqrt(length / WRECKARM.gravity) * (1 + WRECKARM.hold ** 2 / 16);

/** The winch pulls the ball from `from` to `to` with a soft start and stop; share 0..1 of the way. */
export const winchAngle = (from, to, share) => { const k = Math.max(0, Math.min(1, share)); return from + (to - from) * k * k * (3 - 2 * k); };

/** World point of the jib's tip of an arm whose foot is at (x, y, z). */
export function jibTip(facing, x, y, z) {
  const [px, pz] = offsetOf(facing, x, z, WRECKARM.reach, 0);
  return [px, y + WRECKARM.height, pz];
}
/** Centre of the ball at angle `theta` (positive: to the arm's `across` side), hanging from `tip`. */
export function ballAt(facing, tip, theta, length) {
  const [ax, az] = ACROSS[facing], s = Math.sin(theta) * length;
  return [tip[0] + ax * s, tip[1] - Math.cos(theta) * length, tip[2] + az * s];
}
