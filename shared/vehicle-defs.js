/**
 * Vehicle registry for Conquest v2. Seat and mount order come from the frozen
 * contract topology; this module adds every number: handling rules, armour,
 * colliders, seat hips, mount anchors and limits, weapons, destruction,
 * countermeasures and lifecycle timers. Balance tuning edits data here only.
 *
 * Frames: metres, hull-local +X right, +Y up, forward is -Z. World yaw follows
 * vehicleDirection (yaw 0 faces -Z, positive yaw turns toward -X / left).
 */
import { VEHICLE_TOPOLOGY, COUNTERMEASURES, VEHICLE_TYPE_IDS, DEPLOYABLE_TYPE_IDS, INVASION_TYPE_IDS, vehicleMountOrder, seatWeaponList, vehicleWeaponMeta, vehicleHullType } from './conquest-contract.js';
import { TITAN_TYPE_IDS, TITAN_TOPOLOGY, isTitanType } from './titan-contract.js';
import { TITAN_DEFS_INPUT } from './vehicle-handling/titan.js';
import { TITAN_WEAPONS } from './vehicle-handling/titan-weapons.js';
import { JEEP_RULES } from './vehicle-handling/jeep.js';
import { TANK_RULES } from './vehicle-handling/tank.js';
import { AA_RULES } from './vehicle-handling/aa.js';
import { HELICOPTER_RULES } from './vehicle-handling/helicopter.js';
import { TRANSPORT_RULES } from './vehicle-handling/transport.js';
import { PLANE_RULES } from './vehicle-handling/plane.js';
import { BOAT_RULES } from './vehicle-handling/boat.js';
import { ARTILLERY_TRUCK_RULES } from './vehicle-handling/artillery.js';
import { ARTILLERY_RULES } from './artillery-rules.js';
import { FPV_RULES } from './fpv-rules.js';

const freeze = value => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const item of Object.values(value)) freeze(item);
    Object.freeze(value);
  }
  return value;
};
const finite = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;
const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));
const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle));

/** Damage-state, regen and repair rules shared by every hull (spec F4). */
export const VEHICLE_DAMAGE_RULES = freeze({
  disabledFraction: 0.25, disableHitFraction: 0.3,
  burnFractionPerSecond: 0.02, repairClearFraction: 0.3,
  regenDelaySeconds: 8, regenFractionPerSecond: 0.02, regenCapFraction: 0.6,
  disabledDrive: 0.4, disabledSlew: 0.5, disabledPower: 0.5,
  hitMergeMs: 100, repairEventMs: 500, assistWindowMs: 15000,
  fallDamageSpeed: 9, fallDamageScale: 25,
});

/** Hull lifecycle: wreck solidity, abandonment and spawn pads. */
export const VEHICLE_LIFECYCLE = freeze({
  wreckSolidSeconds: 12,
  abandonSeconds: 90, abandonDistance: 60, abandonUndamagedSeconds: 30,
  padNudgeSeconds: 10, padSwitchDistance: 30,
  exitNoCollideSeconds: 1,
  plainCollisionSafeSpeed: 15,
});

/** Hull mass in tonnes: momentum transfer when a hull shoves a wreck. */
export const VEHICLE_MASS = freeze({ jeep: 2.5, tank: 45, gunship: 6.5, helicopter: 6, transport: 8, plane: 9, jeep_at: 2.7, mortar: 0.12, aa: 30, boat: 3.5, fpv: 0.002, artillery: 14,
  ...Object.fromEntries(TITAN_TYPE_IDS.map(type => [type, TITAN_DEFS_INPUT[type].mass])) });

/**
 * Ground wrecks shoved by a driving hull (see VehicleSystem.pushWrecks). A
 * wreck drags on the ground at `friction`·g; a pusher keeps shoving it only
 * while its loaded `pushForce` (VEHICLE_RAM, t·m/s²) beats that drag. A hull
 * moves no wreck heavier than its `maxPushMass`; an impact shares momentum by
 * mass (perfectly inelastic) and never makes either hull faster.
 */
export const WRECK_PUSH_RULES = freeze({ friction: 1.2, gravity: 9.81, maxSpeed: 14, minSpeed: 0.05, minAlignment: 0.2 });

/**
 * Ground hulls driving into voxels. `classes` maps a RAM_CLASS (shared/world/
 * blocks.js) to the speed (m/s) needed to break it; a class missing here never
 * breaks for that hull. Each broken block costs `speedLoss`·hardness/mass m/s
 * and (hardness − `armor`)·`damage` hull points. At most `perTick` blocks per
 * server tick, drawn from a `burst` budget refilled at `refill` per second.
 */
export const VEHICLE_RAM = freeze({
  jeep: { pushForce: 0, maxPushMass: 3, classes: { brush: 2, wood: 8 }, armor: 12, perTick: 4, burst: 12, refill: 6 },
  jeep_at: { pushForce: 0, maxPushMass: 3, classes: { brush: 2, wood: 8 }, armor: 12, perTick: 4, burst: 12, refill: 6 },
  // The 14 t rocket truck: brush, fences and sheds give way, masonry stops it.
  artillery: { pushForce: 120, maxPushMass: 16, classes: { brush: 1, wood: 4, thin: 9 }, armor: 22, perTick: 5, burst: 18, refill: 8 },
  tank: { pushForce: 600, maxPushMass: 60, classes: { brush: 1, wood: 2, thin: 3, masonry: 7 }, armor: 55, perTick: 8, burst: 40, refill: 16 },
  // The 30 t AA: flattens brush, fences and thin sheet, but no masonry.
  aa: { pushForce: 360, maxPushMass: 40, classes: { brush: 1, wood: 3, thin: 5 }, armor: 35, perTick: 6, burst: 28, refill: 12 },
});
/** A hit whose share into the wall is under `glancingNormal` (30°) scrapes along it and breaks only brush. */
export const RAM_RULES = freeze({ speedLoss: 0.15, damage: 0.5, glancingNormal: 0.5, flagGuardRadius: 5, baseGuardMargin: 0 });
/**
 * A ground hull stopped by a wall it cannot break. The crash costs up to
 * `maxShare` of max hp at top speed (linear from the crash threshold), and the
 * hull rebounds at `bounce` of its impact speed. A hull missing here takes its
 * full hp at top speed and stops dead. A 45 t tank rocks back off a wall and
 * loses at most a tenth of its hull.
 */
export const WALL_CRASH_RULES = freeze({ tank: { maxShare: 0.1, bounce: 0.3 }, aa: { maxShare: 0.15, bounce: 0.25 },
  // A boat driven into a bank, a pier or an island at speed: a quarter of its hull at most, a short
  // rebound, and one strike per `crashSeconds` (a hull glancing back into the same bank pays once).
  boat: { maxShare: 0.25, bounce: 0.25, crashSeconds: 1 } });

/**
 * Ground hulls in deep water (a flooded ford, a hull driven off a bank into
 * the river). The depth is the water standing over the hull's floor at its
 * centre (top of the highest water voxel in that column minus the hull's y).
 * A hull deeper than its `depth` (m) floods its engine: its drive is cut and
 * it crawls at `crawl` m/s at most, either way, until it is out or the water
 * drops. The fords' authored metre of water passes every hull; three
 * metres over a ford (a washed-out ford, a flood) stall them all. Boats float
 * (server/sim/boat.js), aircraft and titans keep their own rules.
 */
export const WADE_RULES = freeze({ depth: freeze({ jeep: 1.4, jeep_at: 1.4, aa: 1.7, tank: 1.9, artillery: 1.6 }), crawl: 1 });

/**
 * A ground hull driving into another hull. The contact is perfectly inelastic
 * along its normal, so each hull's crash speed is its share of the closing
 * speed, Δv = v_close · m_other / (m_self + m_other) (VEHICLE_MASS): a 45 t
 * tank rear-ending a 2.5 t jeep at 13 m/s feels 0.7 m/s, the jeep 12.3 m/s.
 * Each hull loses (Δv − `safeSpeed`) / (`fullSpeed` − `safeSpeed`) of its max
 * hp; hulls of one team take `friendlyScale` of that. A pair crashes at most
 * once per `pairSeconds`, however many of its ticks keep touching.
 */
export const HULL_CRASH_RULES = freeze({ safeSpeed: 4, fullSpeed: 44, friendlyScale: 0.25, pairSeconds: 0.75, creditSpeed: 1 });

/**
 * Lock-on sources (spec F4 locks). Cones are full half-angles in radians. The
 * Engineer's AX-9 STINGER is the only infantry locker; the RX-8 AT rocket is
 * dumb-fire. Only airborne enemy aircraft can be locked.
 */
export const LOCK_RULES = freeze({
  stinger: { range: 320, cone: 7 * Math.PI / 180, seconds: 1.4 },
  aaMissile: { range: 350, cone: 10 * Math.PI / 180, seconds: 1.5 },
  // Titanfall Archer (docs/titanfall.md §5.6): locks enemy titans only; consumer is WP4.
  archer: { range: 180, cone: 6 * Math.PI / 180, seconds: 1.2 },
  losIntervalMs: 100,
});

/** Countermeasure timings by kind. */
export const COUNTERMEASURE_RULES = freeze({
  flares: { cooldownSeconds: 18, durationSeconds: 3, decoyDrop: 6 },
  smoke: { cooldownSeconds: 25, durationSeconds: 12, fields: 3, distance: 6, spread: 0.5, radius: 4.5, height: 1.4 },
});

/**
 * Aircraft flares against the sight-guided missiles (TOW, GUIDED MSL). The
 * launcher steers its round by tracking the flare in the round's tail, and an
 * aircraft's flare burst near that line of sight blinds the tracker:
 * - a missile is `coming for` an aircraft when it is closing on the hull and
 *   the hull lies within `cone` (at least `radius` m) of its gunner's sight line;
 * - flares popped then bloom for `bloomSeconds`, after which the tracker is
 *   blind for `blindSeconds`: the round is thrown wide, toward a point
 *   `breakOff` m beside the hull (below it with the falling flares; sideways
 *   against a steep dive; never across the hull);
 * - then the tracker reacquires it and it flies back onto the sight line.
 * So the pilot has to time it: too early and the round has time to come back,
 * too late and it is already on him. `window` is the time to impact (s) in
 * which flares reliably beat a missile (measured, docs/conquest.md "Flares
 * against guided missiles"); the pilot HUD marks it. The gunner's answer is
 * to fire again while the flares reload.
 */
export const BEAM_JAM_RULES = freeze({ cone: 6 * Math.PI / 180, radius: 10, bloomSeconds: 0.25, blindSeconds: 1.6, breakOff: 12, window: [0.7, 1.8] });

/**
 * Weapon numbers before the armour matrix (spec §5.2). `cooldown` is seconds
 * between shots; `magazine` rounds before `reloadSeconds`; `rearmSeconds`
 * refills one round per rail after each launch; heat weapons lock out for
 * `overheatSeconds` at heat 1 and cool by `coolPerSecond`.
 */
const weapon = (key, numbers) => ({ key, ...vehicleWeaponMeta(key), ...numbers });
export const VEHICLE_WEAPONS = freeze({
  tankAP: weapon('tankAP', { cooldown: 3.5, sharedCooldown: 'main', damage: 400, splash: 60, splashRadius: 2.5, splashCls: 'at',
    terrainRadius: 2.5, terrainPower: 160, maxDestroyedBlocks: 40, lifetimeMs: 4000, knockback: 14 }),
  tankHE: weapon('tankHE', { cooldown: 3.5, sharedCooldown: 'main', damage: 160, splash: 120, splashRadius: 5.5, splashCls: 'he',
    terrainRadius: 4, terrainPower: 220, maxDestroyedBlocks: 140, lifetimeMs: 4000, knockback: 26 }),
  coaxMG: weapon('coaxMG', { cooldown: 1 / 10, damage: 14, heatPerShot: 0.05, coolPerSecond: 0.35, overheatSeconds: 3,
    range: 300, spreadDeg: 0.35, headMult: 1.4 }),
  hmg: weapon('hmg', { cooldown: 1 / 8, damage: 24, heatPerShot: 0.07, coolPerSecond: 0.35, overheatSeconds: 3,
    range: 350, spreadDeg: 0.6, headMult: 1.4 }),
  helicopterRocket: weapon('helicopterRocket', { cooldown: 0.2, magazine: 14, reloadSeconds: 6, damage: 70, splash: 80, splashRadius: 4,
    splashCls: 'he', terrainRadius: 2.5, terrainPower: 150, maxDestroyedBlocks: 60, lifetimeMs: 5000, knockback: 20, convergence: 120 }),
  chinCannon: weapon('chinCannon', { cooldown: 1 / 5, damage: 30, splash: 25, splashRadius: 2, splashCls: 'autocannon',
    heatPerShot: 0.06, coolPerSecond: 0.35, overheatSeconds: 3, terrainRadius: 1, terrainPower: 70, maxDestroyedBlocks: 6,
    lifetimeMs: 2500, knockback: 6 }),
  doorMinigun: weapon('doorMinigun', { cooldown: 1 / 18, damage: 13, heatPerShot: 0.04, coolPerSecond: 0.35, overheatSeconds: 3,
    range: 300, spreadDeg: 1, headMult: 1.4 }),
  planeCannon: weapon('planeCannon', { cooldown: 1 / 14, damage: 26, heatPerShot: 0.05, coolPerSecond: 0.35, overheatSeconds: 3,
    range: 350, spreadDeg: 0.5, headMult: 1.4 }),
  aaMissile: weapon('aaMissile', { cooldown: 1, magazine: 2, rearmSeconds: 15, damage: 300, splash: 40, splashRadius: 3, splashCls: 'aa',
    terrainRadius: 0, terrainPower: 0, maxDestroyedBlocks: 0, lifetimeMs: 6000, knockback: 10,
    turnRate: 2.4, navConstant: 4, proximity: 3 }),
  // Inner wing pylons: two free-fall bombs, each re-armed 10 s after its
  // release. A direct hit is AT (a tank's deck takes 500 x 1.3), the blast is
  // HE. A bomb leaves the pylon with the airframe's velocity plus `eject` m/s
  // straight down. `burn` leaves a ground fire on the impact (the molotov
  // field, server/sim/molotov-fire.js): `radius` m on a `cellSize` m grid,
  // searched from `rise` m above the blast down into its crater, only when
  // ground lies within `drop` m below the blast.
  jetBomb: weapon('jetBomb', { cooldown: 0.5, magazine: 2, rearmSeconds: 10, damage: 500, splash: 420, splashRadius: 13, splashCls: 'he',
    terrainRadius: 6, terrainPower: 300, maxDestroyedBlocks: 300, lifetimeMs: 15000, knockback: 30, eject: 3,
    burn: { radius: 6.5, durationMs: 8000, damagePerSecond: 30, cellSize: 1.5, rise: 1.5, drop: 8 } }),
  // Invasion gunship (mountAnchors.gunship), built against heavy units: a 30 mm that overheats after
  // about 6 s, a 24-round salvo and four Hellfires. `fx`: events name the Conquest weapon it looks and sounds like.
  gunshipCannon: weapon('gunshipCannon', { fx: 'chinCannon', cooldown: 1 / 8, damage: 55, splash: 45, splashRadius: 2.8, splashCls: 'autocannon',
    heatPerShot: 0.065, coolPerSecond: 0.35, overheatSeconds: 2.2, terrainRadius: 1, terrainPower: 70, maxDestroyedBlocks: 6,
    lifetimeMs: 2500, knockback: 6 }),
  gunshipRocket: weapon('gunshipRocket', { fx: 'helicopterRocket', cooldown: 0.14, magazine: 24, reloadSeconds: 5.5, damage: 90, splash: 110, splashRadius: 5,
    splashCls: 'he', terrainRadius: 2.5, terrainPower: 150, maxDestroyedBlocks: 50, lifetimeMs: 5000, knockback: 20 }),
  gunshipMissile: weapon('gunshipMissile', { fx: 'guidedMissile', cooldown: 1.1, magazine: 4, rearmSeconds: 6, damage: 750, splash: 250, splashRadius: 4,
    splashCls: 'at', terrainRadius: 1.5, terrainPower: 120, maxDestroyedBlocks: 20, lifetimeMs: 8000, knockback: 12,
    beam: { lead: 8, delay: 0.15, turnRate: 2.2 } }),
  // Sight-guided AT missiles (SACLOS). `beam` steers the missile onto the
  // gunner's sight ray (the mount anchor's `sight` mount, else the launcher
  // itself): after `delay` s of free flight it aims `lead` m beyond its own
  // projection onto the ray, turning at most `turnRate` rad/s. A crossing
  // target pulls the missile about lead x crossing speed / missile speed
  // behind the sight, so `lead` stays short (8 m; 30 m missed every crossing
  // hull, docs/conquest.md "Vehicle balance"). Guidance ends
  // when the gunner leaves the seat or dies or the hull is destroyed. AT
  // numbers like the RX-8: a jeep dies to one hit, a heli to three, a tank to
  // four on the front plate (360 x ~0.75-0.85), three on the side.
  guidedMissile: weapon('guidedMissile', { cooldown: 1.5, magazine: 2, rearmSeconds: 12, damage: 300, splash: 60, splashRadius: 3,
    splashCls: 'at', terrainRadius: 1.5, terrainPower: 120, maxDestroyedBlocks: 20, lifetimeMs: 8000, knockback: 12,
    beam: { lead: 8, delay: 0.2, turnRate: 1.8 } }),
  // AT jeep TOW: three in the box, the box reloaded once empty; slower and
  // longer than the heli's missile, the same warhead.
  towMissile: weapon('towMissile', { cooldown: 3, magazine: 3, reloadSeconds: 12, damage: 300, splash: 60, splashRadius: 3,
    splashCls: 'at', terrainRadius: 1.5, terrainPower: 120, maxDestroyedBlocks: 20, lifetimeMs: 9000, knockback: 12,
    beam: { lead: 8, delay: 0.15, turnRate: 1.5 } }),
  // Support mortar (shared/mortar-rules.js): five rounds, then the box reloads.
  // A light HE bomb on a high arc: a small crater, a blast that kills infantry
  // only on a near hit (~55 at 2 m, ~20 at 4 m after the Conquest x0.8) and a
  // jeep in three direct hits; armour shrugs it off (heavy x0.35). `spreadDeg`
  // scatters each round so a salvo walks around the aim point.
  mortarHE: weapon('mortarHE', { cooldown: 2, magazine: 5, reloadSeconds: 8, damage: 60, splash: 120, splashRadius: 5.5, splashCls: 'he',
    terrainRadius: 1.6, terrainPower: 90, maxDestroyedBlocks: 14, lifetimeMs: 14000, knockback: 12, spreadDeg: 0.6 }),
  // Mobile AA twin 35 mm, the left and right gun in turn. `flak` is the radar
  // proximity fuse (server/sim/flak-fuse.js): past `armDistance` m of flight a
  // shell bursts once it passes within `proximity` m of an airborne enemy
  // aircraft's hull, so the burst's splash falls off with the miss distance.
  // A shell that meets nothing airbursts at the end of its life (~470 m).
  // Sustained fire overheats in ~3.2 s (26 shots: 8 x 0.07 against 0.25 cooling a second).
  // `aa` class: a heli takes ~24 direct hits or more near bursts (bot crews need two
  // heat bars, about 6 s; tools/conquest-aa-ttk.mjs), a tank shrugs it off.
  flak35: weapon('flak35', { cooldown: 1 / 8, damage: 12, splash: 16, splashRadius: 4, splashCls: 'aa',
    heatPerShot: 0.07, coolPerSecond: 0.25, overheatSeconds: 3.5, terrainRadius: 0.8, terrainPower: 40, maxDestroyedBlocks: 2,
    lifetimeMs: 1500, knockback: 3, infantrySplashScale: 0.5, flak: { proximity: 3, armDistance: 25 } }),
  // The truck's HE and cluster modes draw from one rack. The first shot has
  // a longer cooldown than the rest of a held volley (vehicle-mounts.js).
  artyRocket: weapon('artyRocket', { cooldown: ARTILLERY_RULES.rack.firstGap, magazine: ARTILLERY_RULES.rack.capacity,
    rearmSeconds: ARTILLERY_RULES.rack.refillSeconds, damage: 220, splash: 180, splashRadius: 8,
    splashCls: 'he', terrainRadius: 3.2, terrainPower: 200, maxDestroyedBlocks: 90, lifetimeMs: 16000, knockback: 24, spreadDeg: 0.5 }),
  // The cluster carrier: one round, a long reload. `cluster` is its fuse (server/sim/cluster-fuse.js):
  // on the way down, `height` m over the ground, it bursts into `count` bomblets (`weapon`) thrown
  // sideways at up to `spread` m/s, so they cover a ~20 m circle. A carrier that hits something
  // before the burst goes off as one warhead.
  artyCluster: weapon('artyCluster', { cooldown: 0.8, magazine: 1, rearmSeconds: ARTILLERY_RULES.rack.clusterSeconds,
    damage: 250, splash: 150, splashRadius: 6,
    splashCls: 'he', terrainRadius: 2.5, terrainPower: 160, maxDestroyedBlocks: 50, lifetimeMs: 16000, knockback: 20,
    cluster: { height: 30, count: 14, weapon: 'artyBomblet', spread: 9, sink: 6 } }),
  artyBomblet: weapon('artyBomblet', { cooldown: 1, damage: 90, splash: 110, splashRadius: 5, splashCls: 'he',
    terrainRadius: 1.8, terrainPower: 100, maxDestroyedBlocks: 16, lifetimeMs: 8000, knockback: 12 }),
  // Titan mount weapons (shared/vehicle-handling/titan-weapons.js, WP3 numbers).
  ...TITAN_WEAPONS,
});

/**
 * A bomb's release velocity: the airframe's own (a row's or a live hull's
 * vx/vy/vz) plus the pylon's downward kick (VEHICLE_WEAPONS.jetBomb.eject).
 * Bombs drop only from an airborne hull.
 */
export function bombReleaseVelocity(hull) {
  const n = value => Number.isFinite(value) ? value : 0;
  return [n(hull?.vx), n(hull?.vy) - VEHICLE_WEAPONS.jetBomb.eject, n(hull?.vz)];
}

/**
 * Infantry RX-8 rocket in Conquest: the Engineer's dumb-fire AT launcher. Hull
 * numbers at the AT class (a direct hit adds `hullDirect` to the full
 * `hullSplash`), so with the heavy facing zones a full tank takes 4 front hits
 * (380 x 0.75 = 285), 3 on the side and 2 in the rear (570, and the first rear
 * hit disables it). A jeep (light, 320 HP) dies to one hit, a helicopter
 * (air x0.8 = 304) to three. Infantry splash is scaled by 0.7.
 */
export const CONQUEST_ROCKET_PROFILE = freeze({ hullDirect: 320, hullSplash: 60, cls: 'at', infantrySplashScale: 0.7 });

/**
 * AX-9 STINGER missile (Engineer AA gadget). Launched only with a complete
 * lock; flies like the jet's AA missile (no gravity, proportional navigation,
 * proximity fuse) and is decoyed by flares. Hull damage is per airframe type
 * at the `aa` class: a helicopter or transport takes 2 hits, a jet 3. Ground
 * hulls are never locked; a decoyed or expired missile only splashes infantry.
 */
export const STINGER_RULES = freeze({
  key: 'stinger', label: 'AX-9 STINGER', kind: 'missile', cls: 'aa', presentation: 'aaMissile',
  speed: 120, gravity: 0, lifetimeMs: 6000, launchForward: 0.9,
  turnRate: 2.6, navConstant: 4, proximity: 3,
  hullDamage: { gunship: 360, helicopter: 360, transport: 330, plane: 170 },
  // Infantry splash only (hulls take hullDamage on the fused target).
  damage: 0, splash: 35, splashRadius: 3, splashCls: 'aa', knockback: 8,
  terrainRadius: 0, terrainPower: 0, maxDestroyedBlocks: 0,
});

const seatHips = {
  jeep: { driver: [-0.4, 1.15, 0.13], gunner: [0, 1.55, 1.05], 'front-passenger': [0.4, 1.15, 0.13], 'rear-left': [-0.45, 1.205, 1.25] },
  tank: { driver: [-0.64, 0.9, -1.3], commander: [0.6, 2.2, 0.4] },
  aa: { driver: [-0.6, 0.9, -1.55], commander: [0.6, 2.4, 0.55] },
  helicopter: { driver: [-0.36, 1.4, -0.95], gunner: [0.36, 1.4, -0.95] },
  transport: { driver: [-0.36, 1.4, -0.95], 'door-left': [-0.95, 1.35, 0.4], 'door-right': [0.95, 1.35, 0.4], 'rear-left': [-0.45, 1.4, 1.2], 'rear-right': [0.45, 1.4, 1.2] },
  plane: { driver: [0, 1.4, -1.17] },
  // Rocket truck: driver and launcher operator side by side in the cab, the hatch gunner standing behind them.
  artillery: { driver: [-0.5, 1.7, -2.5], launcher: [0.5, 1.7, -2.5], 'top-gunner': [0, 2.4, -1.9] },
  // The mortar operator crouches behind the baseplate (hip 0.45 m above the ground).
  mortar: { operator: [0.25, 0.45, 0.62] },
  // Helm console amidships, the bow tub gunner standing, two benches in the aft cockpit.
  boat: { driver: [-0.35, 1.35, -0.3], gunner: [0, 1.35, -2.3], 'rear-left': [-0.6, 1.0, 1.7], 'rear-right': [0.6, 1.0, 1.7] },
};
/** Seats whose hip anchor rides the turret ring (rotates with turretYaw). */
const turretSeats = { tank: ['commander'] };
const seatLabels = { driver: 'DRIVER', pilot: 'PILOT', gunner: 'GUNNER', passenger: 'PASSENGER' };
const seatNames = { operator: 'MORTAR', launcher: 'LAUNCHER', 'top-gunner': 'TOP GUNNER', commander: 'COMMANDER', 'door-left': 'LEFT DOOR', 'door-right': 'RIGHT DOOR', 'front-passenger': 'PASSENGER',
  'rear-left': 'REAR LEFT', 'rear-right': 'REAR RIGHT' };
/**
 * Per-seat camera profile (WP6 reads it). optic = RMB zoom factor. `views` is
 * the V-key cycle (the first entry is the default): cockpit (first person from
 * the seat's eye: the default of every seat), chase, action (a close, low
 * chase), flyby (aircraft cinematic), or the seat's own mount / gimbal /
 * passenger camera. The attack helicopter gunner's default is its gimbal: the
 * chin turret's sensor sight. `eye` is the first-person eye in the hull frame,
 * the turret frame (eyeFrame:'turret') or the seat's first mount
 * (eyeFrame:'mount': right, up, back of the pivot in the gun's yaw and pitch
 * frame, so the gun keeps its place on screen); without it the eye sits above
 * the seat hip. `sight` places a mount sight (the chin gimbal, the tank's RMB
 * gunner sight): right, up, forward of the first mount's pivot in the gun
 * frame. The local hull is hidden while a sight is up. `periscope` is the tank
 * driver's own eye (the DRIVER view): the driver's vision blocks at the front
 * of the hull, in the hull frame, below the turret's sweep.
 */
const DRIVE_VIEWS = ['cockpit', 'chase', 'action'], FLY_VIEWS = ['cockpit', 'chase', 'action', 'flyby'];
const seatCameras = {
  jeep: { driver: { mode: 'chase', distance: 7, height: 2.6, views: DRIVE_VIEWS, eye: [-0.4, 1.78, 0.12] },
    gunner: { mode: 'mount', distance: 4.5, height: 1.6, optic: 1.5, views: ['cockpit', 'mount'], eye: [-0.22, 0.74, 0.6], eyeFrame: 'mount' },
    'front-passenger': { mode: 'passenger', distance: 6, height: 2.2, views: ['cockpit', 'passenger'], eye: [0.4, 1.78, 0.12] },
    'rear-left': { mode: 'passenger', distance: 6, height: 2.2, views: ['cockpit', 'passenger'], eye: [-0.76, 1.95, 1.1] } },
  tank: { driver: { mode: 'chase', distance: 9.5, height: 3.4, optic: 3, views: [...DRIVE_VIEWS, 'driver'], eye: [0, 3.35, 0.3], eyeFrame: 'turret',
    sight: [0, 0.3, 0], periscope: [-0.6, 1.5, -2.55] },
    commander: { mode: 'mount', distance: 5, height: 1.4, optic: 1.5, views: ['cockpit', 'mount'], eye: [-0.3, 0.6, 0.55], eyeFrame: 'mount' } },
  // AA: the driver lays the guns from a turret eye between them; RMB is the
  // gun sight (2.5x) on the trunnion line.
  aa: { driver: { mode: 'chase', distance: 10, height: 3.6, optic: 2.5, views: DRIVE_VIEWS, eye: [0, 3.25, 0.7], eyeFrame: 'turret',
    sight: [0, 0.4, 0.2] },
    commander: { mode: 'mount', distance: 5, height: 1.4, optic: 1.5, views: ['cockpit', 'mount'], eye: [-0.3, 0.6, 0.55], eyeFrame: 'mount' } },
  helicopter: { driver: { mode: 'chase', distance: 13, height: 3.6, views: FLY_VIEWS },
    gunner: { mode: 'gimbal', distance: 0, height: 0, optic: 4, views: ['gimbal', 'cockpit'], sight: [0, 0.22, 0.25] } },
  gunship: { driver: { mode: 'chase', distance: 13, height: 3.6, views: FLY_VIEWS },
    gunner: { mode: 'gimbal', distance: 0, height: 0, optic: 4, views: ['gimbal', 'cockpit'], sight: [0, -0.1, 0.45] } },
  transport: { driver: { mode: 'chase', distance: 15, height: 4.2, views: FLY_VIEWS },
    'door-left': { mode: 'mount', distance: 2.5, height: 0.9, optic: 1.5, views: ['cockpit', 'mount'], eye: [-0.22, 0.38, 0.45], eyeFrame: 'mount' },
    'door-right': { mode: 'mount', distance: 2.5, height: 0.9, optic: 1.5, views: ['cockpit', 'mount'], eye: [0.22, 0.38, 0.45], eyeFrame: 'mount' } },
  plane: { driver: { mode: 'chase', distance: 17, height: 4.4, optic: 1.6, views: FLY_VIEWS } },
  // Rocket truck: the launcher operator gets the indirect-fire view (the mortar's, shared/artillery-rules.js).
  artillery: { driver: { mode: 'chase', distance: 10.5, height: 3.8, views: DRIVE_VIEWS, eye: [-0.5, 2.4, -2.55] },
    launcher: { mode: 'mortar', distance: 11, height: 6, views: ['mortar'], eye: [0.5, 2.4, -2.55] },
    'top-gunner': { mode: 'mount', distance: 4.5, height: 1.6, optic: 1.5, views: ['cockpit', 'mount'], eye: [-0.22, 0.6, 0.6], eyeFrame: 'mount' } },
  // The mortar's own view (public/js/session/vehicle-camera.js): raised behind the tube, toward the aimed impact.
  mortar: { operator: { mode: 'mortar', distance: 5.5, height: 3.2, views: ['mortar'], eye: [0.25, 1.0, 0.55] } },
  boat: { driver: { mode: 'chase', distance: 9, height: 3, views: DRIVE_VIEWS, eye: [-0.35, 2.1, -0.4] },
    gunner: { mode: 'mount', distance: 4.5, height: 1.6, optic: 1.5, views: ['cockpit', 'mount'], eye: [-0.22, 0.62, 0.62], eyeFrame: 'mount' },
    'rear-left': { mode: 'passenger', distance: 7, height: 2.4, views: ['cockpit', 'passenger'], eye: [-0.6, 1.75, 1.55] },
    'rear-right': { mode: 'passenger', distance: 7, height: 2.4, views: ['cockpit', 'passenger'], eye: [0.6, 1.75, 1.55] } },
};
const defaultCamera = { mode: 'passenger', distance: 6, height: 2.2, views: ['cockpit', 'passenger'] };

/**
 * Mount anchors in the hull frame (or the turret frame for frame:'turret').
 * pivot = yaw/pitch pivot, muzzle = barrel length beyond it. A mount with
 * fixed:true always fires along the hull's nose. yawLimit is relative to hull
 * yaw ([centre, halfRange]); null means 360 degrees. pitchLimit is relative
 * to the hull slope along the aim.
 */
const T = TANK_RULES, A = AA_RULES;
const aaGunZ = -A.turretForward - A.gunPivotForward;
const mountAnchors = {
  jeep: { pintle: { pivot: [0, 2.15, 0.75], muzzle: 1, yawLimit: null, pitchLimit: [-0.3, 0.75], yawRate: 3, pitchRate: 2.4 } },
  // The TOW launcher on the jeep's pintle post: its own tube is the sight.
  jeep_at: { pintle: { pivot: [0, 2.15, 0.75], muzzle: 1, yawLimit: null, pitchLimit: [-0.3, 0.6], yawRate: 2.2, pitchRate: 1.8 } },
  tank: {
    main: { frame: 'turret', pivot: [0, T.gunPivotHeight, -T.turretForward - T.gunPivotForward], muzzle: T.barrelLength,
      yawLimit: null, pitchLimit: [T.turretMinPitch, T.turretMaxPitch], yawRate: T.turretRate, pitchRate: T.turretPitchRate, turret: true },
    coax: { frame: 'turret', pivot: [0.38, T.gunPivotHeight - 0.06, -T.turretForward - T.gunPivotForward], muzzle: 1.25,
      yawLimit: null, pitchLimit: [T.turretMinPitch, T.turretMaxPitch], yawRate: T.turretRate, pitchRate: T.turretPitchRate, slavedTo: 'main' },
    rws: { frame: 'turret', pivot: [0.75, 2.75, 0.45], muzzle: 1.1, yawLimit: null, pitchLimit: [-0.35, 0.9], yawRate: 2.2, pitchRate: 1.6 },
  },
  // The twin 35 mm on the turret flanks share one trunnion (`pivot`); `sides`
  // are the two guns, fired in turn. `main` drives turretYaw/turretPitch.
  aa: {
    main: { frame: 'turret', pivot: [0, A.gunPivotHeight, aaGunZ], sides: [[-A.gunSide, A.gunPivotHeight, aaGunZ], [A.gunSide, A.gunPivotHeight, aaGunZ]],
      muzzle: A.barrelLength, yawLimit: null, pitchLimit: [A.turretMinPitch, A.turretMaxPitch], yawRate: A.turretRate, pitchRate: A.turretPitchRate,
      turret: true },
    rws: { frame: 'turret', pivot: [0.7, 2.95, 0.55], muzzle: 1.1, yawLimit: null, pitchLimit: [-0.35, 1.1], yawRate: 2.4, pitchRate: 1.8 },
  },
  helicopter: {
    pods: { fixed: true, sides: [[-1.235, 1.13, -0.742], [1.235, 1.13, -0.742]], pivot: [0, 1.13, -0.742], muzzle: 0, yawRate: 0, pitchRate: 0 },
    chin: { pivot: [0, 0.55, -2.4], muzzle: 0.9, yawLimit: [0, 1.9], pitchLimit: [-1.05, 0.17], yawRate: 2.2, pitchRate: 1.8, gimbal: true },
    // Wingtip launch rails (missile noses): launched along the nose, then
    // steered onto the chin gimbal's sight ray (`sight`).
    atgm: { fixed: true, sides: [[-1.7, 1.3, -1.0], [1.7, 1.3, -1.0]], pivot: [0, 1.3, -1.0], muzzle: 0, yawRate: 0, pitchRate: 0, sight: 'chin' },
  },
  // Invasion gunship. `converge`: the mount lays itself on the point under the pilot's crosshair
  // (server/sim/vehicles-invasion.js) instead of parallel to his aim.
  gunship: {
    chin: { pivot: [0, 0.55, -2.4], muzzle: 1.45, yawLimit: [0, 1.9], pitchLimit: [-1.2, 0.6], yawRate: 4, pitchRate: 3, gimbal: true, converge: true },
    pods: { sides: [[-1.235, 1.13, -0.742], [1.235, 1.13, -0.742]], pivot: [0, 1.13, -0.742], muzzle: 0.4, yawLimit: [0, 0.4], pitchLimit: [-0.95, 0.4],
      yawRate: 3.5, pitchRate: 2.8, gimbal: true, converge: true },
    atgm: { fixed: true, sides: [[-1.7, 1.3, -1.0], [1.7, 1.3, -1.0]], pivot: [0, 1.3, -1.0], muzzle: 0, yawRate: 0, pitchRate: 0, sight: 'chin' },
    belly: { pivot: [0, 0.32, 0.55], muzzle: 0.95, yawLimit: null, pitchLimit: [-1.35, 0.12], yawRate: 3, pitchRate: 2.4, gimbal: true },
  },
  transport: {
    'door-left': { pivot: [-1.25, 1.55, 0.1], muzzle: 1, yawLimit: [Math.PI / 2, 1.4], pitchLimit: [-1, 0.5], yawRate: 3, pitchRate: 2.4, gimbal: true },
    'door-right': { pivot: [1.25, 1.55, 0.1], muzzle: 1, yawLimit: [-Math.PI / 2, 1.4], pitchLimit: [-1, 0.5], yawRate: 3, pitchRate: 2.4, gimbal: true },
  },
  plane: {
    nose: { fixed: true, pivot: [0, 1, -5.05], muzzle: 0, yawRate: 0, pitchRate: 0 },
    rails: { fixed: true, sides: [[-2.6, 0.7, 0.6], [2.6, 0.7, 0.6]], pivot: [0, 0.7, 0.6], muzzle: 0, yawRate: 0, pitchRate: 0 },
    // Inner wing pylons between the gear and the missile rails: one bomb each.
    bombs: { fixed: true, sides: [[-1.8, 0.8, 0.4], [1.8, 0.8, 0.4]], pivot: [0, 0.8, 0.4], muzzle: 0, yawRate: 0, pitchRate: 0 },
  },
  // Rocket truck: the six-tube pod on the bed pivots at its rear trunnion (full traverse, elevation
  // 45..80 degrees, shared/artillery-rules.js). `stow`: unmanned, the pod lies flat along the hull and
  // fires only once it is raised into its limits (server/sim/vehicle-mounts.js). The .50 rides a ring on the cab roof.
  artillery: {
    pod: { pivot: [0, 2.15, 2.35], muzzle: 3.5, yawLimit: null, pitchLimit: [ARTILLERY_RULES.minPitch, ARTILLERY_RULES.maxPitch], yawRate: 1.45, pitchRate: 1.05, stow: true },
    ring: { pivot: [0, 3.2, -2.5], muzzle: 1, yawLimit: null, pitchLimit: [-0.3, 0.8], yawRate: 3, pitchRate: 2.4 },
  },
  // The tube on its bipod: full traverse, elevation 45..85 degrees (shared/mortar-rules.js).
  mortar: { tube: { pivot: [0, 0.22, 0.12], muzzle: 1.05, yawLimit: null, pitchLimit: [Math.PI / 4, 85 * Math.PI / 180], yawRate: 0.9, pitchRate: 0.5 } },
  // The bow tub's .50 on its ring: 270 degrees ahead and abeam (the helm console is behind it).
  boat: { bow: { pivot: [0, 1.95, -2.75], muzzle: 1, yawLimit: [0, 2.35], pitchLimit: [-0.3, 0.7], yawRate: 3, pitchRate: 2.4 } },
};

/** Compound boxes [[lo],[hi]] for aircraft; ground hulls use one box. */
const HELICOPTER_BOXES = [
  [[-.9, .55, -3.1], [.9, 2.7, 1.4]],
  [[-.34, 1.15, 1.05], [.34, 2.15, 3.65]],
  [[-.9, 1.9, 2.45], [.9, 2.99, 3.68]],
  [[-1.5, .84, -1.15], [1.5, 1.45, .6]],
  [[-1.13, 0, -2.66], [1.13, .3, 1.68]],
  [[-.7, .7, -1.38], [.7, .86, .55]],
  [[-.25, 2.65, -.25], [.25, 3.2, .25]],
];
const PLANE_BOXES = [
  [[-.5, .86, -5.05], [.5, 1.5, -2.55]],
  [[-.87, .83, -2.55], [.87, 2.55, 1.65]],
  [[-.87, .86, 1.65], [.87, 1.65, 3.55]],
  [[-.64, .96, 3.55], [.64, 1.58, 4.65]],
  [[-4.5, 1.15, -.94], [4.5, 1.35, 2.08]],
  [[-1.95, 1.36, 2.56], [1.95, 1.5, 4.28]],
  [[-.09, 1.48, 1.82], [.09, 2.8, 4.22]],
  [[-1.16, 0, .79], [1.16, 1.14, 1.46]],
  [[-.15, 0, -2.98], [.15, 1.14, -2.38]],
  [[-3.7, .53, .09], [3.7, 1.2, 2.04]],
];

const handlingRules = {
  jeep: { ...JEEP_RULES, hp: 320, respawnSeconds: 15, enterDistance: 4 },
  tank: { ...TANK_RULES, hp: 1000, respawnSeconds: 30, enterDistance: 4.5 },
  aa: { ...AA_RULES, hp: 600, respawnSeconds: 30, enterDistance: 4.5 },
  helicopter: { ...HELICOPTER_RULES, hp: 650, respawnSeconds: 35, enterDistance: 5.5 },
  transport: { ...TRANSPORT_RULES, hp: 600, respawnSeconds: 35, enterDistance: 6 },
  gunship: { ...HELICOPTER_RULES, hp: 1400, respawnSeconds: 35, enterDistance: 5.5 },
  plane: { ...PLANE_RULES, hp: 450, respawnSeconds: 40, enterDistance: 7.5 },
  artillery: { ...ARTILLERY_TRUCK_RULES, hp: 520, respawnSeconds: 45, enterDistance: 5 },
  // Deployed, never respawned at a pad (server/sim/mortars.js removes the wreck).
  mortar: { hp: 150, respawnSeconds: Infinity, enterDistance: 2.6, radius: 0.75, height: 1.15, maxStep: 0.5, maxSlope: 0.6, speed: 0 },
  boat: { ...BOAT_RULES, hp: 360, respawnSeconds: 20, enterDistance: 5 },
  // Deployed and flown by its operator (server/sim/fpv-drones.js), never boarded or respawned.
  fpv: { hp: FPV_RULES.hp, respawnSeconds: Infinity, enterDistance: 0, radius: 0.4, height: 0.3, maxStep: 0, maxSlope: 0,
    speed: FPV_RULES.flight.topSpeed, gravity: FPV_RULES.flight.gravity },
};
/**
 * openCrew: the hull is an open cab (jeep) or open cabin (transport doors), so a
 * round may pass its collider face and still strike exposed crew inside it.
 * Closed hulls stop every round at the face: a turned-out tank commander is
 * only hit where his body rises above the armour.
 */
const shapes = {
  jeep: { handling: 'wheeled', armor: 'light', openCrew: true, collider: { halfWidth: 1.15, halfLength: 2.12 } },
  tank: { handling: 'tracked', armor: 'heavy', armorModel: 'tank', openCrew: false, collider: { halfWidth: 1.95, halfLength: 2.6 } },
  // Medium armour, one box: no plate-angle model (the AT zones still apply).
  aa: { handling: 'tracked', armor: 'medium', openCrew: false, collider: { halfWidth: 1.7, halfLength: 2.7 } },
  helicopter: { handling: 'rotor', armor: 'air', openCrew: false, collider: { halfWidth: 1.5, halfLength: 3.5 }, hullBoxes: HELICOPTER_BOXES },
  transport: { handling: 'rotor', armor: 'air', openCrew: true, collider: { halfWidth: 1.5, halfLength: 3.5 }, hullBoxes: HELICOPTER_BOXES },
  plane: { handling: 'fixedwing', armor: 'air', openCrew: false, collider: { halfWidth: 4.5, halfLength: 5 }, hullBoxes: PLANE_BOXES, gearBoxes: [7, 8] },
  // The rocket truck: a closed cab (only the hatch gunner is exposed), light armour.
  artillery: { handling: 'wheeled', armor: 'light', openCrew: false, collider: { halfWidth: 1.35, halfLength: 3.6 } },
  // An emplacement: static, crushed by hulls rather than blocking them, and its
  // operator survives its loss (crewSurvives: he is put beside it).
  mortar: { handling: 'emplacement', armor: 'light', openCrew: true, crewSurvives: true, deployable: true, collider: { halfWidth: 0.45, halfLength: 0.55 } },
  // Floats (shared/vehicle-handling/boat.js, server/sim/boat.js): an open fibreglass hull, light armour.
  boat: { handling: 'boat', armor: 'light', openCrew: true, collider: { halfWidth: 1.25, halfLength: 3.4 } },
  // The FPV drone: a 0.7 m frame (a little over the drawn props, so rounds can find it) that
  // flies itself (handling 'drone'), blocks no hull and breaks to any round (armour 'drone').
  fpv: { handling: 'drone', armor: 'drone', openCrew: false, deployable: true, collider: { halfWidth: 0.36, halfLength: 0.36 } },
};
/** Wreck blasts keep terrain intact so cover survives chain reactions. */
const destruction = {
  jeep: { radius: 7, damage: 150, damageFalloffExponent: 1.22 },
  tank: { radius: 9, damage: 220, damageFalloffExponent: 1.22 },
  aa: { radius: 8, damage: 190, damageFalloffExponent: 1.22 },
  helicopter: { radius: 9, damage: 180, damageFalloffExponent: 1.22 },
  transport: { radius: 9, damage: 190, damageFalloffExponent: 1.22 },
  plane: { radius: 10, damage: 200, damageFalloffExponent: 1.22 },
  mortar: { radius: 3, damage: 40, damageFalloffExponent: 1.22 },
  artillery: { radius: 9, damage: 200, damageFalloffExponent: 1.22 },
  boat: { radius: 7, damage: 140, damageFalloffExponent: 1.22 },
  // A drone shot down only pops: the shaped charge fires on impact or the trigger (shared/fpv-rules.js).
  fpv: { radius: 1.5, damage: 20, damageFalloffExponent: 1.22 },
};

/** Titan definitions (docs/titanfall.md §2.5) from TITAN_DEFS_INPUT. */
function buildTitanDef(type) {
  const input = TITAN_DEFS_INPUT[type], rules = input.rules, order = vehicleMountOrder(type);
  const seats = TITAN_TOPOLOGY[type].map((seat, index) => ({
    id: seat.id, index, role: seat.role, drives: seat.drives, exposed: seat.exposed, personalWeapons: seat.personalWeapons,
    mounts: seat.mounts.map(m => m.id), weapons: seat.mounts.length > 0, position: input.seatHip, mount: 'hull',
    label: seatLabels[seat.role] ?? seat.role.toUpperCase(), camera: input.camera,
  }));
  const mounts = {};
  for (const seat of TITAN_TOPOLOGY[type]) for (const [index, mount] of seat.mounts.entries()) {
    const key = `${seat.id}:${mount.id}`;
    mounts[mount.id] = { id: mount.id, key, seatId: seat.id, order: index, index: order.indexOf(key),
      weapons: [...mount.weapons], frame: 'hull', fixed: false, slavedTo: null, ...input.mountAnchors[mount.id] };
  }
  return {
    type, handling: 'walker', armor: 'titan', damageClass: 'titan', openCrew: false, collider: input.collider, hullBoxes: input.hullBoxes,
    chassis: input.chassis, hp: rules.hp, respawnSeconds: rules.respawnSeconds, rules, height: rules.height, radius: rules.radius,
    countermeasure: null, seats, mounts, mountOrder: order, destruction: input.destruction,
  };
}

function buildDef(type) {
  if (isTitanType(type)) return buildTitanDef(type);
  // A hull variant (the AT jeep) borrows every per-hull table of its hull.
  const hull = vehicleHullType(type);
  const rules = handlingRules[type] ?? handlingRules[hull];
  const seats = VEHICLE_TOPOLOGY[type].map((seat, index) => ({
    id: seat.id, index, role: seat.role, drives: seat.drives, exposed: seat.exposed, personalWeapons: seat.personalWeapons,
    mounts: seat.mounts.map(m => m.id), weapons: seat.mounts.length > 0,
    position: (seatHips[type] ?? seatHips[hull])[seat.id],
    mount: (turretSeats[hull] || []).includes(seat.id) ? 'turret' : 'hull',
    label: seatNames[seat.id] ?? seatLabels[seat.role] ?? seat.role.toUpperCase(),
    camera: (seatCameras[type] ?? seatCameras[hull])?.[seat.id] ?? defaultCamera,
  }));
  const mounts = {};
  for (const seat of VEHICLE_TOPOLOGY[type]) for (const [order, mount] of seat.mounts.entries()) {
    const key = `${seat.id}:${mount.id}`;
    mounts[mount.id] = { id: mount.id, key, seatId: seat.id, order, index: vehicleMountOrder(type).indexOf(key),
      weapons: [...mount.weapons], frame: 'hull', fixed: false, slavedTo: null, ...mountAnchors[type][mount.id] };
  }
  return {
    type, hull, ...(shapes[type] ?? shapes[hull]), hp: rules.hp, respawnSeconds: rules.respawnSeconds, rules,
    height: rules.height, radius: rules.radius,
    countermeasure: COUNTERMEASURES[type] ?? null,
    seats, mounts, mountOrder: vehicleMountOrder(type),
    destruction: destruction[type] ?? destruction[hull],
  };
}

/** Conquest roster first (VEHICLE_TYPE_IDS stays conquest-only), then the titans, then the deployables. */
const DEF_TYPE_IDS = [...VEHICLE_TYPE_IDS, ...TITAN_TYPE_IDS, ...DEPLOYABLE_TYPE_IDS, ...INVASION_TYPE_IDS];
export const VEHICLE_DEFS = freeze(Object.fromEntries(DEF_TYPE_IDS.map(type => [type, buildDef(type)])));
export const VEHICLE_HANDLING = freeze(Object.fromEntries(DEF_TYPE_IDS.map(type => [type, VEHICLE_DEFS[type].handling])));
export const VEHICLE_RULES = freeze(Object.fromEntries(DEF_TYPE_IDS.map(type => [type, VEHICLE_DEFS[type].rules])));

const typeOf = value => typeof value === 'object' && value !== null ? value.type ?? value.kind : value;
/** Definition for a type string or any row/hull carrying `type` (or legacy `kind`). */
export function vehicleDef(value) {
  const type = typeOf(value);
  return typeof type === 'string' && Object.hasOwn(VEHICLE_DEFS, type) ? VEHICLE_DEFS[type] : null;
}
export const isAircraftType = value => ['rotor', 'fixedwing'].includes(vehicleDef(value)?.handling);
/** The Engineer's FPV drone (handling 'drone', shared/fpv-rules.js). */
export const isDroneType = value => vehicleDef(value)?.handling === 'drone';
/** Static emplacements (the Support mortar): handling 'emplacement'. */
export const isEmplacementType = value => vehicleDef(value)?.handling === 'emplacement';
/** Titan walkers (handling 'walker'). */
export const isWalkerType = value => vehicleDef(value)?.handling === 'walker';
/** Floating hulls (handling 'boat'): they ride the water surface, never the bed. */
export const isBoatType = value => vehicleDef(value)?.handling === 'boat';
/** Maximum hull points for a row, hull or type. */
export const vehicleMaxHp = value => vehicleDef(value)?.hp ?? 0;
export const vehicleSeatList = value => vehicleDef(value)?.seats ?? [];
export const vehicleDriverSeatOf = value => vehicleSeatList(value).find(seat => seat.drives) ?? null;
/** Weapon list a seat cycles through; contract order. */
export const vehicleSeatWeapons = (value, seatId) => seatWeaponList(typeOf(value), seatId);
export const vehicleWeapon = key => Object.hasOwn(VEHICLE_WEAPONS, key) ? VEHICLE_WEAPONS[key] : null;

/** Apply the renderer's YXZ attitude to a physical local attachment. */
export function vehicleLocalPoint(vehicle, x, y, z) {
  const yaw = finite(vehicle.yaw), pitch = finite(vehicle.pitch), roll = finite(vehicle.roll);
  const cr = Math.cos(roll), sr = Math.sin(roll), cp = Math.cos(pitch), sp = Math.sin(pitch), cy = Math.cos(yaw), sy = Math.sin(yaw);
  const rx = x * cr - y * sr, ry = x * sr + y * cr;
  const py = ry * cp - z * sp, pz = ry * sp + z * cp;
  return [finite(vehicle.x) + rx * cy + pz * sy, finite(vehicle.y) + py, finite(vehicle.z) - rx * sy + pz * cy];
}
/** Inverse of vehicleLocalPoint: a world point in the hull's local frame. */
export function vehicleWorldToLocal(vehicle, point) {
  const yaw = finite(vehicle.yaw), pitch = finite(vehicle.pitch), roll = finite(vehicle.roll);
  const cr = Math.cos(roll), sr = Math.sin(roll), cp = Math.cos(pitch), sp = Math.sin(pitch), cy = Math.cos(yaw), sy = Math.sin(yaw);
  const dx = point[0] - finite(vehicle.x), dy = point[1] - finite(vehicle.y), dz = point[2] - finite(vehicle.z);
  const rx = dx * cy - dz * sy, pz = dx * sy + dz * cy, py = dy;
  const ry = py * cp + pz * sp, z = -py * sp + pz * cp;
  return [rx * cr + ry * sr, -rx * sr + ry * cr, z];
}
/** World direction of a hull-local direction (attitude only). */
export function vehicleLocalDirection(vehicle, x, y, z) {
  // vehicleLocalPoint of the attitude alone, placed at the origin.
  return vehicleLocalPoint({ x: 0, y: 0, z: 0, yaw: vehicle.yaw, pitch: vehicle.pitch, roll: vehicle.roll }, x, y, z);
}
export function vehicleDirection(yaw, pitch = 0) {
  yaw = finite(yaw); pitch = finite(pitch);
  const cp = Math.cos(pitch);
  return [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
}
const normalize = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

/** Elevation of the hull's deck plane along a horizontal world yaw. */
export function hullSlopeAlong(vehicle, worldYaw) {
  if (!finite(vehicle.pitch) && !finite(vehicle.roll)) return 0;
  const forward = vehicleLocalDirection(vehicle, 0, 0, -1), right = vehicleLocalDirection(vehicle, 1, 0, 0);
  const d = [-Math.sin(worldYaw), -Math.cos(worldYaw)];
  const fh = Math.hypot(forward[0], forward[2]) || 1, rh = Math.hypot(right[0], right[2]) || 1;
  const along = (d[0] * forward[0] + d[1] * forward[2]) / fh, across = (d[0] * right[0] + d[1] * right[2]) / rh;
  return Math.atan(along * forward[1] / fh + across * right[1] / rh);
}

/** Mount aim state [yaw, pitch] from a server hull (objects) or a snapshot row (arrays). */
export function mountAim(vehicle, mountId) {
  const def = vehicleDef(vehicle), mount = def?.mounts[mountId];
  if (!mount) return null;
  if (mount.fixed) return { yaw: finite(vehicle.yaw), pitch: finite(vehicle.pitch) };
  if (mount.slavedTo) return mountAim(vehicle, mount.slavedTo);
  if (mount.turret && Number.isFinite(vehicle.turretYaw)) return { yaw: vehicle.turretYaw, pitch: finite(vehicle.turretPitch) };
  const state = vehicle.mounts?.[mount.index];
  if (Array.isArray(state)) return { yaw: finite(state[0], finite(vehicle.yaw)), pitch: finite(state[1]) };
  if (state && typeof state === 'object') return { yaw: finite(state.yaw, finite(vehicle.yaw)), pitch: finite(state.pitch) };
  const centre = mount.yawLimit ? mount.yawLimit[0] : 0;
  return { yaw: wrap(finite(vehicle.yaw) + centre), pitch: 0 };
}

/** Hull-local point of a turret-frame anchor at the current turret rotation. */
export function turretLocal(vehicle, [x, y, z]) {
  const relative = finite(vehicle.turretYaw, finite(vehicle.yaw)) - finite(vehicle.yaw), c = Math.cos(relative), s = Math.sin(relative);
  const pivotZ = -TANK_RULES.turretForward, localZ = z - pivotZ;
  return [x * c + localZ * s, y, -x * s + localZ * c + pivotZ];
}

/**
 * Physical muzzle pose of one mount: { origin, dir } in world space. `side`
 * (0/1) selects the left/right rail or pod; the pods converge at the
 * weapon's convergence distance ahead of the nose.
 */
export function mountPose(vehicle, seatId, mountId, { side = 0 } = {}) {
  const def = vehicleDef(vehicle), mount = def?.mounts[mountId];
  if (!mount || mount.seatId !== seatId) return null;
  const local = mount.sides ? mount.sides[side % mount.sides.length] : mount.pivot;
  const pivot = mount.frame === 'turret' ? turretLocal(vehicle, local) : local;
  const base = vehicleLocalPoint(vehicle, ...pivot);
  let dir;
  if (mount.fixed) {
    dir = normalize(vehicleLocalDirection(vehicle, 0, 0, -1));
    const convergence = vehicleWeapon(mount.weapons[0])?.convergence;
    if (convergence && mount.sides) {
      const nose = vehicleLocalPoint(vehicle, ...mount.pivot);
      dir = normalize([nose[0] + dir[0] * convergence - base[0], nose[1] + dir[1] * convergence - base[1], nose[2] + dir[2] * convergence - base[2]]);
    }
  } else {
    const aim = mountAim(vehicle, mountId);
    dir = vehicleDirection(aim.yaw, aim.pitch);
  }
  const length = finite(mount.muzzle);
  return { origin: [base[0] + dir[0] * length, base[1] + dir[1] * length, base[2] + dir[2] * length], dir, pivot: base };
}

/** Clamp a desired world aim into a mount's limits for the hull's current attitude. */
export function clampMountAim(vehicle, mountId, yaw, pitch) {
  const mount = vehicleDef(vehicle)?.mounts[mountId];
  if (!mount) return { yaw: finite(yaw), pitch: finite(pitch) };
  let outYaw = wrap(finite(yaw, finite(vehicle.yaw)));
  if (mount.yawLimit) {
    const centre = wrap(finite(vehicle.yaw) + mount.yawLimit[0]);
    outYaw = wrap(centre + clamp(wrap(outYaw - centre), -mount.yawLimit[1], mount.yawLimit[1]));
  }
  const limit = mount.pitchLimit ?? [-Math.PI / 2, Math.PI / 2];
  const slope = mount.gimbal ? finite(vehicle.pitch) : hullSlopeAlong(vehicle, outYaw);
  return { yaw: outYaw, pitch: clamp(finite(pitch), limit[0] + slope, limit[1] + slope) };
}

export { vehicleMountOrder, seatWeaponList };
