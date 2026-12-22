/**
 * EVENSONG, the organ airship of the Iron Choir: every number and name both sides use.
 * Server: server/modes/conquest/invasion/extras/airship/, client: public/js/invasion/extras/airship/,
 * unit: shared/invasion/units/evensong.js, page: docs/invasion-extras/airship.md.
 *
 * Model space as for every unit: metres, forward -Z, right +X, y 0 at the lowest point (the pipe mouths).
 * The hull runs from z -35 (bow) to z +35 (stern).
 *
 * inv_fx (all numbers rounded to two decimals)
 *   ['x_airship_come', side]                              it is coming out of the clouds
 *   ['x_airship_rack', open, bells]                       the rack opens (1) or closes (0), bells still in it
 *   ['x_airship_bell', slot, x, y, z, ms]                 bell `slot` lets go and lands at (x, y, z) after ms
 *   ['x_airship_inside', player id]                       somebody stood exactly in the middle
 *   ['x_airship_cook', bells]                             the open rack was hit: so many bells went off in it
 *   ['x_airship_mark', player id, ms]                     a searchlight has found somebody for the guns
 *   ['x_airship_ropes', [unit n, ...]]                    singers go down on cables, one per hook in turn
 *   ['x_airship_snap']                                    the winches are gone, the cables fall
 *   ['x_airship_leak', cell] ['x_airship_fire', cell] ['x_airship_gone', cell]
 *   ['x_airship_down', joint, x, z, yaw256, ms, player id | '']   it goes down: where the middle will hit
 *   ['x_airship_crash', x, y, z, yaw256, joint, ms]       the keel touches and rolls out over ms
 *   ['x_airship_clear', x, z]                             the wreck falls in on itself
 *   ['x_airship_out']                                     it turns for home, singing
 * match.conquest.invasion.x.airship (only while there is something):
 *   { n, p: PHASE, l: [x, z, held 0..100, x, z, held], b: bells left, f: burning cells (bits), k: leaking cells (bits), j: joint }
 *   { w: [x, y, z, yaw256, joint, ribs (bits)] }          the wreck
 */
const freeze = Object.freeze;
const list = (...rows) => freeze(rows.map(row => freeze(row)));

export const PHASE = freeze({ APPROACH: 1, RUN: 2, LEAVE: 3, SINK: 4 });

export const HULL = freeze({ bow: -35, stern: 35, axis: 14.6, radius: 8.3, fullest: 0.4 });

/** Radius of the envelope at z. */
export function hullRadius(z) {
  const t = Math.max(0, Math.min(1, (z - HULL.bow) / (HULL.stern - HULL.bow)));
  const k = t < HULL.fullest ? 1 - t / HULL.fullest : (t - HULL.fullest) / (1 - HULL.fullest);
  return HULL.radius * Math.max(0, t < HULL.fullest ? 1 - k ** 2.3 : 1 - k ** 2.1) ** (t < HULL.fullest ? 0.56 : 0.78);
}

/** Edges of the five gas cells, bow to stern; the bow cap and the tail cone hold no gas. */
export const CELL_EDGES = freeze([-33, -21, -7.5, 6.5, 20, 31]);
export const CELLS = CELL_EDGES.length - 1;
export const cellAt = z => { for (let i = 1; i < CELLS; i++) if (z < CELL_EDGES[i]) return i - 1; return CELLS - 1; };
/** The hull breaks between two of its three rigid pieces: joint 1 is at z -7.5, joint 2 at z 6.5. */
export const JOINT_Z = freeze([0, -7.5, 6.5]);

export const PARTS = freeze({
  /** Port is -X, starboard +X. */
  engines: list({ id: 'enginePF', x: -10.6, y: 9.2, z: -13 }, { id: 'enginePA', x: -10.4, y: 9.2, z: 13.5 },
    { id: 'engineSF', x: 10.6, y: 9.2, z: -13 }, { id: 'engineSA', x: 10.4, y: 9.2, z: 13.5 }),
  lamps: list({ id: 'lampBow', x: 0, y: 5.2, z: -27 }, { id: 'lampStern', x: 0, y: 4.6, z: 25.5 }),
  rack: freeze({ id: 'rack', x: 0, y: 4.2, z: 14 }),
  gondola: freeze({ id: 'gondola', x: 0, y: 3.6, z: -16 }),
  /** Where the bells hang, front to back; they are dropped in this order. */
  bells: list([-1.35, 9.4], [1.35, 9.4], [-1.35, 12.4], [1.35, 12.4], [-1.35, 15.4], [1.35, 15.4], [-1.35, 18.4], [1.35, 18.4]),
  bellY: 3.6,
  hooks: list([-2.3, 2.2, -19], [-2.3, 2.2, -16], [-2.3, 2.2, -13], [2.3, 2.2, -16]),
});

export const AIRSHIP = freeze({
  unit: 'evensong', name: 'EVENSONG',
  /** One wave of each group, drawn from the match seed. Neither has a boss. */
  waves: list([5, 7], [8, 9, 11]),
  /** Seconds after the assault has begun. */
  arriveS: freeze([12, 24]),
  /** Health of body and modules per human beyond the first, on top of the difficulty. */
  hpPerHuman: 0.5,

  course: freeze({
    /** Pipe mouths over the command post; how much higher it comes in, and over how many seconds it sinks. */
    height: 26, clouds: 58, descendS: 21,
    /** m/s with four engines, and the share of it with 0..4 of them. */
    speed: 5.4, runSpeed: 3.9, thrust: freeze([0.14, 0.5, 0.74, 0.9, 1]),
    /** rad/s: rudder, with a wrecked gondola, the pull of each engine that has no partner, and with one side dead. */
    rudder: 0.105, jammed: 0.035, pull: 0.014, circle: 0.1,
    /** The run: metres east of the post, and half its length along the front. */
    ahead: 13, half: 72,
    /** It gives up after this long over the front, lets go of its ballast and climbs away. */
    stayMs: 150000, climb: 2.6, leaveMs: 70000,
  }),

  lamp: freeze({
    radius: 3.1, roam: 8.5, chase: 4.3, notice: 13, reach: 80,
    /** Seconds in the light until somebody is marked, and what the light loses per second without him. */
    holdS: 1.3, decay: 0.9, lostMs: 1200, scanMs: 160, restMs: 5500,
  }),
  mark: freeze({
    ms: 7000, shells: 3, gapMs: 950, flightMs: 2300, radius: 4.2, damage: 46, structureDamage: 160, scatter: 1.1,
    /** The Choir sees somebody in the light this much nearer than he is. */
    nearer: 0.5,
  }),
  bell: freeze({
    /** Share of the run after which the rack opens for the first time. */
    from: 0.18, volley: 4, openMs: 2600, gapMs: 2300, closeMs: 6500, fallMs: 2500, radius: 5, damage: 84, structureDamage: 620, units: 150,
    /** Metres to the side it can be thrown at somebody, and from the exact middle in which it goes over him. */
    aim: 9, inside: 1.1,
  }),
  singers: freeze({ base: 3, perHuman: 1, max: 7, at: freeze([0.3, 0.68]), speed: 5.2, west: 7.5, spread: 5, fall: 0.8 }),

  gas: freeze({
    /** Bullets do this much to a cell, down to `floor` of its health; from `leak` on gas comes out. */
    bullets: 0.55, floor: 0.4, leak: 0.72,
    /** Heat (damage by fire and explosives) that lights a whole cell, and one that leaks. */
    ignite: 420, igniteLeak: 60,
    burnMs: 6500, spreadMs: 3600, share: 0.24,
    /** So many cells gone and it comes down. */
    fatal: 3,
  }),
  rack: freeze({ share: 0.1 }),
  engine: freeze({ share: 0.05 }),
  /** What support calls do beside their ordinary damage. */
  emp: freeze({ ms: 6000 }),

  crash: freeze({
    ms: 10000, foldAt: 0.3, rollMs: 1900,
    /** Metres it still makes per m/s of way; a burning bow adds `lunge`, a burning stern takes `slide`. */
    way: 6, lunge: 20, slide: 26,
    /** rad it swings toward each engine that has lost its partner. */
    turn: 0.38,
    /** How far the hull sinks into the ground: gondola and organ go first. */
    sunk: 5.8,
    blasts: 7, radius: 7.4, damage: 120, structureDamage: 850, units: 1100,
    /** What burns under the ribs right after it. */
    burnMs: 14000, burnTickMs: 500, burn: 7, burnUnits: 60,
  }),
  /** Ribs left standing, metres from one to the next, of a foot from the keel; what they keep clear of; seconds they stay at least. */
  wreck: freeze({ ribs: 10, spacing: 6.4, foot: 5.2, kink: 0.2, afterMs: 2600, deploy: 8, post: 9, pad: 8, keepS: 25 }),
});

/**
 * The feet of the ribs of a wreck at (x, z): [{ i, side, x, z }], two per rib, in the order of the bits of `ribs`.
 * The piece behind the joint lies at an angle to the other.
 */
export function wreckFeet(x, z, yaw, joint) {
  const W = AIRSHIP.wreck, out = [], jz = JOINT_Z[joint] ?? 0;
  for (let i = 0; i < W.ribs; i++) {
    const { x: cx, z: cz, yaw: a } = wreckRib(x, z, yaw, joint, i, jz), foot = W.foot * Math.min(1, hullRadius((i - (W.ribs - 1) / 2) * W.spacing) / 6.6);
    for (const side of [-1, 1]) out.push({ i, side, x: cx + side * foot * Math.cos(a), z: cz - side * foot * Math.sin(a) });
  }
  return out;
}

/** The middle of rib `i` and the way it faces. */
export function wreckRib(x, z, yaw, joint, i, jz = JOINT_Z[joint] ?? 0) {
  const W = AIRSHIP.wreck, lz = (i - (W.ribs - 1) / 2) * W.spacing, a = yaw + (lz > jz ? W.kink : 0);
  // From the joint on along the turned piece.
  const s = Math.sin(yaw), c = Math.cos(yaw), d = lz - jz;
  return lz > jz ? { x: x + jz * s + d * Math.sin(a), z: z + jz * c + d * Math.cos(a), yaw: a } : { x: x + lz * s, z: z + lz * c, yaw };
}
