// RELICS: weapons torn out of dead Choir machines. Numbers and names both sides read; what they do lives in
// server/modes/conquest/invasion/extras/relics/, how they look in public/js/invasion/extras/relics/.
//
// State (match.conquest.invasion.x.relics), left out while there is none:
//   { l: [[id, code, x, y, z, expiresAt], ...],          lying in the field
//     c: [[playerId, code, charge, level], ...] }        in somebody's hands; charge 0..100
// Effects (inv_fx):
//   x_relics_drop   id, code, fromX, fromY, fromZ, x, y, z     torn out of a wreck, or put down
//   x_relics_take   id, code, playerId          x_relics_gone  id            x_relics_spent  playerId, code, x, y, z
//   x_relics_use    playerId, code, what (a primary, b secondary, r let go of a), 0..1 extra
//   x_relics_toss   n, vx, vy, vz               a machine leaves the ground    x_relics_land n, x, y, z, speed, broken
//   x_relics_far    playerId, metres            a machine that flew a long way
//   x_relics_toll   playerId, x, y, z           the wave of THE CLAPPER starts here
//   x_relics_volley playerId, firstId, x, y, z, yaw, pitch, notes, targets...   (unit numbers, 0 none)
//   x_relics_pop    id, x, y, z, note           x_relics_chord x, y, z
//   x_relics_saw    playerId, x, y, z, dx, dy, dz, level       thrown
//   x_relics_ping   playerId, x, y, z, dx, dy, dz, what (0 wall, 1 armour, 2 cut, 3 turns back)
//   x_relics_catch  playerId, clean, level
//   x_relics_lob    playerId, x, y, z, vx, vy, vz
//   x_relics_well   playerId, x, y, z, ms       it opens             x_relics_crush playerId, x, y, z, held, share

export const RELIC_IDS = Object.freeze(['clapper', 'organ', 'saw', 'censer']);

export const RELIC_RULES = Object.freeze({
  /** Relics a wave may leave behind: up to `soloHumans` people one, otherwise two. */
  perWave: Object.freeze([1, 2]), soloHumans: 2,
  /** Chance that the wreck leaves one; every wreck that did not raises it for the next. */
  chance: 0.34, chanceStep: 0.22, siegeChance: 0.85,
  lifeMs: 75000, warnMs: 12000,
  /** Pickup: horizontal reach, feet within [-below, above] of its floor. */
  reach: 1.7, below: 1.6, above: 2.4, armMs: 900,
  /** Whoever put it down does not pick it up again at once. */
  dropperMs: 2500,
  charge: 100,
  /** Charge lost per second in the hands, used or not. */
  drain: 1.2,
  /** Choir damage that still reaches somebody who carries a relic you have to get close with. */
  guard: 0.7,
  farMetres: 25,
});

/** Everything that flies through the air here falls this fast (m/s2). */
export const TOSS_GRAVITY = 22;

const relic = data => Object.freeze({ ...data, code: RELIC_IDS.indexOf(data.id) });
export const RELICS = Object.freeze({
  clapper: relic({
    id: 'clapper', key: 'relicClapper', name: 'THE CLAPPER', from: 'BELL', a: 'SWING', b: 'TOLL', guard: true,
    sweep: Object.freeze({ cost: 2, hitMs: 130, everyMs: 600, reach: 4.1, halfArc: 1.35, damage: 95, heavy: 170, part: 130,
      speed: 17, lift: 8.5, farCone: 0.26, farSpeed: 27, farLift: 12.5, staggerMs: 750, staggerEveryMs: 2600 }),
    toll: Object.freeze({ cost: 8, hitMs: 420, everyMs: 1500, ahead: 1.7, radius: 11, speed: 27, damage: 70, heavy: 130, part: 90,
      lift: 11.5, push: 5, staggerMs: 3000, staggerEveryMs: 7000 }),
  }),
  organ: relic({
    id: 'organ', key: 'relicOrgan', name: 'THE PIPE ORGAN', from: 'ORGAN', a: 'HOLD A CHORD', b: 'ALL ON ONE',
    notes: 6, noteMs: 170, cost: 1.5, everyMs: 520, range: 95, cone: 0.5, focusCone: 0.2,
    rocket: Object.freeze({ speed: 13, top: 48, thrust: 62, turn: 3.4, turnGain: 7, lifeMs: 3600, radius: 3.4, damage: 125, part: 60 }),
    chord: Object.freeze({ radius: 7.5, damage: 240, toss: 9, staggerMs: 1600 }),
  }),
  saw: relic({
    id: 'saw', key: 'relicSaw', name: 'THE HALO SAW', from: 'HALO', a: 'THROW · CATCH', b: 'CUT', guard: true,
    cost: 3, throwMs: 90, speed: 31, levelSpeed: 0.14, levelDamage: 0.16, levels: 5, outMs: 1700, bounces: 7, seek: 15,
    damage: 150, heavy: 120, part: 240, againMs: 420, width: 0.75,
    /** FIRE this long before it is back in the hands is a clean catch. */
    catchMs: 420, catchAt: 1.5, fumbleMs: 520,
    grind: Object.freeze({ reach: 3, dot: 0.8, everyMs: 100, damage: 24, part: 46, cost: 0.55 }),
  }),
  censer: relic({
    id: 'censer', key: 'relicCenser', name: 'THE COLLECTION', from: 'CENSER', a: 'THROW · LET GO', b: 'LET GO',
    cost: 13, throwMs: 180, everyMs: 900, speed: 21, lift: 4.5, gravity: 15, flyMs: 1300, height: 3.6, crowd: 3, crowdRadius: 5,
    holdMs: 2700, radius: 10.5, held: 14, damage: 230, heavy: 110, part: 80, toss: 15,
  }),
});
export const relicOf = code => RELICS[RELIC_IDS[code]] ?? null;
/** Kill feed names by weapon key. */
export const RELIC_KILL_NAMES = Object.freeze(Object.fromEntries(Object.values(RELICS).map(r => [r.key, r.name])));

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** How many notes `heldMs` of trigger have sounded. */
export const notesFor = heldMs => clamp(1 + Math.floor(heldMs / RELICS.organ.noteMs), 1, RELICS.organ.notes);

/** Rocket `i` of `n` as it leaves its pipe: fanned out over the aim. `out` gets x y z (kept), dx dy dz, speed, age. */
export function launchPipe(out, i, n, yaw, pitch) {
  const side = n > 1 ? i / (n - 1) * 2 - 1 : 0;
  const a = yaw - side * 0.62, b = clamp(pitch + 0.42 + (1 - side * side) * 0.3, -1.2, 1.3);
  out.dx = -Math.sin(a) * Math.cos(b); out.dy = Math.sin(b); out.dz = -Math.cos(a) * Math.cos(b);
  out.speed = RELICS.organ.rocket.speed;
  out.age = 0;
  return out;
}

/** One step of a pipe's rocket toward (tx, ty, tz), or straight on without a target. Same on both sides. */
export function steerPipe(r, tx, ty, tz, dt) {
  const R = RELICS.organ.rocket;
  r.age += dt;
  if (Number.isFinite(tx) && r.age > 0.12) {
    let x = tx - r.x, y = ty - r.y, z = tz - r.z;
    const d = Math.hypot(x, y, z) || 1;
    x /= d; y /= d; z /= d;
    const dot = clamp(r.dx * x + r.dy * y + r.dz * z, -1, 1), angle = Math.acos(dot);
    if (angle > 1e-3) {
      const k = Math.min(1, (R.turn + R.turnGain * r.age) * dt / angle);
      r.dx += (x - r.dx) * k; r.dy += (y - r.dy) * k; r.dz += (z - r.dz) * k;
      const n = Math.hypot(r.dx, r.dy, r.dz) || 1;
      r.dx /= n; r.dy /= n; r.dz /= n;
    }
  }
  r.speed = Math.min(R.top, r.speed + R.thrust * dt);
  r.x += r.dx * r.speed * dt; r.y += r.dy * r.speed * dt; r.z += r.dz * r.speed * dt;
  return r;
}

/** Speed of a saw of this level. */
export const sawSpeed = level => RELICS.saw.speed * (1 + RELICS.saw.levelSpeed * level);
