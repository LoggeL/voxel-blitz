import { combatDamage } from '../../shared/combat-balance.js';
import { collectNearMisses, applyNearMisses, suppressExplosion } from './suppression.js';
import { rayPlayerHitboxes, vehicleBounds } from '../../shared/player-hitboxes.js';
import { chaosLevel, chaosWeaponDef } from '../../shared/chaos.js';
import { chaosGlaiveContact } from './chaos-combat.js';
// Room-scoped authoritative projectile simulation: five throwable types, the
// rocket, the DANDELION seed pod, the LONGARC bolt, the RIPTIDE disc and the
// SUDSBLASTER bubble. One system owns flight, claymore mounting, bubble clinging,
// detonation, blast damage, knockback, concussion, terrain carving, sympathetic (chain)
// detonation, bolt ricochets and disc returns so every projectile follows the
// same rules.

import {
  AIR,
  BLOCK_HP,
  GRENADE_RESISTANCE,
  worldDimensions,
} from '../../shared/worlddata.js';
import { raycastVoxels } from '../../shared/raycast.js';
import { carveBlastFringe, impactAt, raySolid, voxelPoint } from './voxel-damage.js';
import {
  WEAPONS,
  WEAPON_IDS,
  chargeDamageMult,
  damageAtDistance,
} from '../../shared/combatmath.js';
import {
  evGlaiveStock,
  evHit,
  evProjectileExplode,
  evProjectileLaunch,
  evProjectileStick,
  evProjectileUpdate,
  hitFrom,
} from '../protocol/events.js';
import { fwdFromYawPitch, markLaunched } from './player.js';
import {
  GRENADE_THROW_COOLDOWN_MS,
  GRENADE_TYPES,
  GRENADE_TYPE_IDS,
  clampGrenadeCook,
  clampGrenadeType,
  grenadeLaunch,
  grenadeThrowFuseMs,
  stepGrenade,
} from '../../shared/grenade-rules.js';
import { ROCKET_RULES, rocketLaunch, stepRocket } from '../../shared/rocket-rules.js';
import { vehicleWeaponBlast } from '../../shared/weapon-aircraft-projectiles.js';
import { VEHICLE_WEAPONS, CONQUEST_ROCKET_PROFILE, STINGER_RULES, BEAM_JAM_RULES } from '../../shared/vehicle-defs.js';
import { infantryDamageClass } from '../../shared/vehicle-armor.js';
import { nearestHullPoint, vehicleHullParts } from '../../shared/vehicle-collision.js';
import { flakFuse } from './flak-fuse.js';
import { clusterFuse } from './cluster-fuse.js';
import { occupantShielded, occupantExposed, occupantHitPose, occupantBodyCenter, occupantDamageScale } from './vehicle-damage.js';
import { SEED_RULES, seedLaunch, stepSeed } from '../../shared/seed-rules.js';
import { BOLT_RULES, boltLaunch, stepBolt } from '../../shared/bolt-rules.js';
import {
  glaiveCanThrow,
  glaiveFlip,
  glaiveLaunch,
  glaiveLegDamage,
  glaivePickupReached,
  glaiveSeek,
  glaiveTarget,
  stepGlaive,
  trimGlaiveAmmo,
} from '../../shared/glaive-rules.js';
import { BUBBLE_RULES, bubbleBlastRules, bubbleLaunch, bubbleMix, bubbleProfile, stepBubble } from '../../shared/bubble-rules.js';
import { sweepPlayers, touchesPlayer } from './projectile-contact.js';
import { SmokeSystem } from './smoke.js';
import { MolotovFireSystem } from './molotov-fire.js';
import { TitanfallProjectiles } from './titanfall/index.js';
import { CLAYMORE_RULES, rayClaymore, placeClaymore, claymoreProfile, claymoreBeam, crossesClaymore } from '../../shared/claymore-rules.js';
import { AT_MINE_RULES, placeAtMine, rayAtMine } from '../../shared/at-mine-rules.js';
import { atMineTriggeredBy } from '../../shared/at-mine-trigger.js';

/** Persistent placed mines: the wall claymore (`limpet`) and the Conquest AT MINE. */
const isMine = projectile => projectile.type === 'limpet' || projectile.type === 'atmine';

/** Live projectiles per room; launches beyond it are refused. */
export const MAX_ACTIVE_PROJECTILES = 192;
/**
 * Slots only paid launches (a fired rocket or bolt, a thrown grenade) may fill:
 * Chaos side projectiles and cluster children stop short of them, so a shot
 * whose ammunition is already spent always gets its projectile.
 */
export const PRIMARY_PROJECTILE_RESERVE = 32;
/** An impact projectile ignores its own thrower for this long after release. */
const OWNER_GRACE_MS = 220;
/** Chain detonation reaches this fraction of the blast radius. */
const CHAIN_REACH = 0.8;
/** A bolt contact ends in this tiny "blast" — a pop, never a real explosion. */
const BOLT_FIZZLE_RADIUS = 0.5;
/** An AT round glances off tank plates at most this often; the next contact detonates. */
const MAX_RICOCHETS = 2;
/** The RIPTIDE's fixed weapon slot: catches and fabrications land here in any hand. */
const GLAIVE_SLOT = WEAPON_IDS.indexOf('glaive');
/** Every returning or seeking disc re-publishes its steered path this often (ms). */
const GLAIVE_SYNC_MS = 100;
/** How far past the swept contact the disc centre line is probed for the hit zone (m). */
const GLAIVE_ZONE_DEPTH = 0.8;

/** The owner's live RIPTIDE definition, Chaos ladder included, whatever is in hand. */
export function glaiveDef(player) {
  return chaosWeaponDef(player, WEAPONS.glaive);
}

/** Damage class a blast deals to hulls when its rules carry none (shared/vehicle-armor.js). */
const HULL_BLAST_CLASSES = Object.freeze({ rocket: 'at', seed: 'explosive', frag: 'explosive', limpet: 'explosive',
  pulse: 'explosive', bubble: 'explosive', atmine: 'explosive' });

/** Blast profile per projectile type, read by tests and the explosion path alike. */
export const PROJECTILE_RULES = Object.freeze({
  frag: GRENADE_TYPES.frag,
  limpet: GRENADE_TYPES.limpet,
  pulse: GRENADE_TYPES.pulse,
  molotov: GRENADE_TYPES.molotov,
  smoke: GRENADE_TYPES.smoke,
  // Infantry splash from the pouch profile; `cls` is the belly charge's class (AT_MINE_RULES).
  atmine: Object.freeze({ ...GRENADE_TYPES.atmine, cls: AT_MINE_RULES.hullCls }),
  rocket: Object.freeze({
    id: 'rocket',
    name: 'RX-8 HAVOC',
    fuseMs: ROCKET_RULES.lifetimeMs,
    damage: ROCKET_RULES.splashDamage,
    damageRadius: ROCKET_RULES.damageRadius,
    damageFalloffExponent: ROCKET_RULES.damageFalloffExponent,
    selfDamage: ROCKET_RULES.selfDamage,
    knockback: ROCKET_RULES.knockback,
    selfKnockback: ROCKET_RULES.selfKnockback,
    knockbackRadius: ROCKET_RULES.knockbackRadius,
    knockbackFalloff: ROCKET_RULES.knockbackFalloff,
    terrainRadius: ROCKET_RULES.terrainRadius,
    terrainPower: ROCKET_RULES.terrainPower,
    maxDestroyedBlocks: ROCKET_RULES.maxDestroyedBlocks,
    concussMs: 0,
    concussPanic: 0,
    directDamage: ROCKET_RULES.directDamage,
  }),
  seed: Object.freeze({
    id: 'seed',
    name: 'SP-9 DANDELION',
    fuseMs: SEED_RULES.fuseMs,
    damage: 0,
    damageRadius: 0,
    damageFalloffExponent: SEED_RULES.damageFalloffExponent,
    selfDamage: SEED_RULES.selfDamage,
    knockback: 0,
    selfKnockback: 0,
    knockbackRadius: 0,
    knockbackFalloff: SEED_RULES.knockbackFalloff,
    terrainRadius: 0,
    terrainPower: 0,
    maxDestroyedBlocks: 0,
    concussMs: 0,
    concussPanic: 0,
    directDamage: 0,
  }),
  // Static Soap Shot profile: the fallback for scatter/chaos spreads. Every live
  // bubble carries its own charge-interpolated `blastRules`.
  bubble: Object.freeze(bubbleBlastRules(bubbleProfile(0))),
});

/** Blast profile every burst seedlet carries (Chaos 2 widens it; see seedletBlastRules). */
const SEEDLET_PROFILE = Object.freeze({
  id: 'seed',
  name: 'SP-9 DANDELION seedlet',
  fuseMs: SEED_RULES.seedletFuseMs,
  damage: SEED_RULES.seedletDamage,
  damageRadius: SEED_RULES.seedletRadius,
  damageFalloffExponent: SEED_RULES.damageFalloffExponent,
  selfDamage: SEED_RULES.selfDamage,
  knockback: SEED_RULES.knockback,
  selfKnockback: SEED_RULES.knockback,
  knockbackRadius: SEED_RULES.knockbackRadius,
  knockbackFalloff: SEED_RULES.knockbackFalloff,
  terrainRadius: SEED_RULES.seedletTerrainRadius,
  terrainPower: SEED_RULES.seedletTerrainPower,
  maxDestroyedBlocks: SEED_RULES.seedletMaxBlocks,
  concussMs: 0,
  concussPanic: 0,
  directDamage: 0,
});

/** The seedlet blast profile; Chaos 2 ("Wide burst") hits harder and reaches farther. */
function seedletBlastRules(wide = false) {
  return wide ? Object.freeze({ ...SEEDLET_PROFILE,
    damage: SEED_RULES.seedletDamage * 1.15,
    damageRadius: SEED_RULES.seedletRadius + 0.3,
    knockbackRadius: SEED_RULES.seedletRadius + 0.3 }) : SEEDLET_PROFILE;
}

const finitePoint = (x, y, z) =>
  Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z);

/** What a bolt or disc bounced off, for fine damage: the cast that found `contact`. */
function bounceImpact(ctx, cast, contact, type) {
  if (!ctx.fineDamage || !cast?.hit || cast.hit.x !== contact.x || cast.hit.y !== contact.y
    || cast.hit.z !== contact.z) return null;
  const length = Math.hypot(...cast.d) || 1, d = cast.d.map(v => v / length);
  return impactAt(cast.hit, cast.o.map((v, i) => v + d[i] * cast.hit.t), d, type);
}

/**
 * Grenade solidity: voxels plus every solid hull except the thrower's own seat.
 * The smooth ground rides along as .groundField (stepGrenade bounces off it).
 */
function grenadeSolid(ctx, ignoreId = null) {
  const solidAt = (x, y, z) => voxelPoint(ctx, x, y, z) || !!ctx.vehicles?.hullContains?.(x, y, z, ignoreId);
  solidAt.groundField = () => (ctx.solidAt ?? ctx.getBlock)?.groundField?.() ?? null;
  return solidAt;
}

/**
 * Voxel DDA plus solid vehicle hulls (live hulls and fresh ground wrecks), so
 * the shared integrators bounce or stop on a hull exactly like on a wall.
 * `probe.ignoreId` is the launcher's own hull; `probe.hull` keeps the hull
 * contact of the latest cast (null when a voxel or nothing was nearer).
 */
function hullRaycast(ctx, probe) {
  const solidAt = raySolid(ctx);
  return (ox, oy, oz, dx, dy, dz, max) => {
    const voxel = raycastVoxels(solidAt, ox, oy, oz, dx, dy, dz, max);
    probe.voxel = { hit: voxel, o: [ox, oy, oz], d: [dx, dy, dz] };
    probe.hull = null;
    const length = Math.hypot(dx, dy, dz);
    if (!ctx.vehicles?.projectileHit || !(length > 0)) return voxel;
    const hull = ctx.vehicles.projectileHit([ox, oy, oz], [dx / length, dy / length, dz / length],
      voxel ? voxel.t : max, probe.ignoreId ?? null);
    if (!hull) return voxel;
    probe.hull = { id: hull.id, point: hull.point, live: !hull.wreck };
    probe.first ??= probe.hull;
    const [nx, ny, nz] = hull.normal;
    return { x: Math.floor(hull.point[0]), y: Math.floor(hull.point[1]), z: Math.floor(hull.point[2]),
      nx, ny, nz, t: hull.distance, vehicleId: hull.id };
  };
}

/** Where a homing round steers: chest height, or the middle of a Bastion vehicle hull. */
const homingHeight = v => v.y + (v.npcVehicle ? vehicleBounds(v)?.cy ?? 1 : 1);

function visibleTo(ctx, origin, target, endMargin = 0.18) {
  const dx = target[0] - origin[0];
  const dy = target[1] - origin[1];
  const dz = target[2] - origin[2];
  const distance = Math.hypot(dx, dy, dz);
  if (distance <= endMargin) return true;
  return !raycastVoxels(
    raySolid(ctx),
    origin[0], origin[1], origin[2], dx, dy, dz,
    distance - endMargin,
  );
}

/** Past the map (and its airspace apron, where aircraft fight) by 2 m. */
function outsideWorld(p, ctx) {
  const { sx: SX, sz: SZ } = worldDimensions(ctx), edge = 2 + (ctx.airLimit || 0);
  return !finitePoint(p.x, p.y, p.z) ||
    p.y < -2 || p.x < -edge || p.z < -edge || p.x > SX + edge || p.z > SZ + edge;
}

export class ProjectileSystem {
  constructor() {
    this.active = new Map();
    this.fire = new MolotovFireSystem();
    this.smoke = new SmokeSystem();
    this._nextId = 1;
    this._homingCandidates = [];
    this._glaiveSeekBodies = [];
    this._stepping = [];
    this._previousPlayers = new Map();
    /** Embedded RIPTIDE discs keyed by the disc id that embedded: owner-only pickups. */
    this.glaivePickups = new Map();
    this._glaiveFlying = new Map();
    /** Titanfall router (inert unless a projectile carries `tf`). */
    this.titanfall = new TitanfallProjectiles(this);
  }

  _hasRoom(secondary = false) {
    return this.active.size < MAX_ACTIVE_PROJECTILES - (secondary ? PRIMARY_PROJECTILE_RESERVE : 0);
  }

  clear() {
    this.active.clear();
    this.glaivePickups.clear();
    this._glaiveFlying.clear();
    this.fire.clear();
    this.smoke.clear();
    this._previousPlayers.clear();
    this._stepping.length = 0;
    this._homingCandidates.length = 0;
    this._glaiveSeekBodies.length = 0;
  }

  step(dt, ctx) {
    this.fire.step(dt, ctx);
    this.smoke.step(ctx);
    for (const player of ctx.entities.values()) {
      if (!player.grenadeEdgeQueued) continue;
      player.grenadeEdgeQueued = false;
      const charge = player.grenadeChargeQueued;
      const typeIndex = player.grenadeTypeQueued;
      const cook = player.grenadeCookQueued;
      const aim = player.grenadeAimQueued;
      player.grenadeChargeQueued = 0;
      player.grenadeTypeQueued = 0;
      player.grenadeCookQueued = 0;
      player.grenadeAimQueued = null;
      if (player.state !== 'alive' || !ctx.canThrow(player)) continue;
      if (!(player.grenades[typeIndex] > 0)) continue;
      // Minimum interval between throws: an edge inside the cooldown is
      // dropped and spends nothing, so tap-spam cannot empty the pouch.
      if (ctx.now < (player.nextThrowAt || 0)) continue;
      const type = GRENADE_TYPES[GRENADE_TYPE_IDS[typeIndex]];
      const launched = type.cook && clampGrenadeCook(cook, type) >= type.fuseMs
        ? this.detonateInHand(player, ctx, typeIndex)
        : this.throw(player, ctx, charge, typeIndex, cook, aim);
      if (launched) player.nextThrowAt = ctx.now + GRENADE_THROW_COOLDOWN_MS;
    }

    const substeps = 2;
    const stepSeconds = Math.max(0, Math.min(0.05, dt)) / substeps;
    // Snapshot membership before flight: an explosion can delete siblings and
    // spawn children, whose first integration belongs to the following tick.
    const stepping = this._stepping;
    stepping.length = 0;
    for (const projectile of this.active.values()) stepping.push(projectile);
    for (const projectile of stepping) {
      if (!this.active.has(projectile.id)) continue;
      if (projectile.tf) { this.titanfall.step(projectile, stepSeconds, substeps, ctx); continue; }
      if (projectile.type === 'limpet') {
        this._stepClaymore(projectile, ctx);
        continue;
      }
      if (projectile.type === 'atmine') {
        this._stepAtMine(projectile, ctx);
        continue;
      }
      if (projectile.type === 'glaive' && !this._glaiveOwnerLive(projectile, ctx)) {
        // A dead or departed owner loses the disc outright; respawn refills the gun.
        this._endGlaive(projectile, ctx, 'owner');
        continue;
      }
      if (projectile.chaosHoming && !projectile.stuck) this._home(projectile, dt, ctx);
      if (projectile.guidance) this._guide(projectile, stepSeconds * substeps, ctx);
      if (projectile.beam) this._rideBeam(projectile, stepSeconds * substeps, ctx);
      if (projectile.type === 'pulse' && projectile.chaosLevel >= 1 && !projectile.child) this._pull(projectile, dt, ctx);
      const flakFrom = projectile.flak ? [projectile.x, projectile.y, projectile.z] : null;
      if (projectile.type === 'rocket') this._flyRocket(projectile, stepSeconds * substeps, ctx);
      else if (projectile.type === 'seed') this._flySeed(projectile, stepSeconds, substeps, ctx);
      else if (projectile.type === 'bolt') this._flyBolt(projectile, stepSeconds * substeps, ctx);
      else if (projectile.type === 'glaive') this._flyGlaive(projectile, stepSeconds * substeps, ctx);
      else if (projectile.type === 'bubble') this._flyBubble(projectile, stepSeconds * substeps, ctx);
      else this._flyGrenade(projectile, stepSeconds, substeps, ctx);
      if (!this.active.has(projectile.id)) continue;
      if (projectile.guidance && this._proximity(projectile, ctx)) continue;
      if (flakFrom && flakFuse(this, projectile, flakFrom, ctx)) continue;
      if (projectile.cluster && clusterFuse(this, projectile, ctx)) continue;
      // Returning discs steer toward a live owner and seeking discs bend onto a
      // body, so remote presentation needs the same 100 ms correction stream that
      // Chaos projectiles already use. Bubbles never steer and the client runs the
      // same exact integrator, so launch and stick events carry the full state.
      if (((projectile.chaosLevel && projectile.type !== 'bubble') || projectile.guidance || projectile.beam || (projectile.type === 'glaive' && (projectile.phase === 'back' || projectile.seeking)))
          && ctx.now >= (projectile.syncAt || 0)) {
        projectile.syncAt = ctx.now + GLAIVE_SYNC_MS;
        const update = evProjectileUpdate(projectile.id,
          [projectile.x, projectile.y, projectile.z],
          [projectile.vx, projectile.vy, projectile.vz], projectile.bouncesLeft);
        if (projectile.type === 'glaive') update.phase = projectile.phase;
        ctx.pushEvent(update);
      }
      if (ctx.now >= projectile.explodeAt || outsideWorld(projectile, ctx)) this.explode(projectile, ctx);
    }
    stepping.length = 0;
    this._stepGlaiveStock(ctx);
    this._previousPlayers.clear();
    for (const p of ctx.entities.values()) {
      if (p.state === 'alive') this._previousPlayers.set(p.id, { x: p.x, y: p.y, z: p.z, now: ctx.now });
    }
  }

  nearestClaymore(origin, direction, limit, minT = 0, radius = 0) {
    let best = null;
    for (const mine of this.active.values()) {
      if (!isMine(mine)) continue;
      const t = (mine.type === 'atmine' ? rayAtMine : rayClaymore)(mine, origin, direction, best?.t ?? limit, minT, radius);
      if (t !== null) best = {mine, t};
    }
    return best;
  }

  /** A round of `by` struck a placed mine: it goes off, credited to `by` as its clearer. */
  shootMine(mine, by, ctx) {
    mine.clearedBy = by;
    return this.explode(mine, ctx);
  }

  /**
   * AT MINE: removed with its floor voxel; once armed (and while the round is
   * live) it detonates under an enemy ground hull. Chained or shot mines go
   * off through `explodeAt` like any other explosive.
   */
  _stepAtMine(mine, ctx) {
    if (ctx.now >= mine.explodeAt) return this.explode(mine, ctx);
    if (!mine.mount || ctx.getBlock(...mine.mount) === AIR) {
      this.active.delete(mine.id);
      return;
    }
    if (ctx.now < mine.armedAt || (ctx.canAffectWorld && !ctx.canAffectWorld())) return;
    if (this._atMineHull(mine, ctx)) return this.explode(mine, ctx);
  }

  /** The enemy ground hull over `mine`, recorded as the belly charge's target; else null. */
  _atMineHull(mine, ctx) {
    for (const v of ctx.vehicles?.vehicles?.values?.() ?? []) {
      if (!atMineTriggeredBy(mine, v)) continue;
      mine.directVehicleId = v.id;
      mine.directPoint = [mine.x, mine.y, mine.z];
      mine.directDir = [0, 1, 0];
      mine.hullDirect = AT_MINE_RULES.hullDamage;
      return v;
    }
    return null;
  }

  _placeAtMine(player, ctx, direction, index) {
    const placement = placeAtMine({ x: player.eyeX ?? player.x, eyeY: player.eyeY, z: player.eyeZ ?? player.z, dir: direction },
      raySolid(ctx));
    if (!placement || !(player.grenades[index] > 0)) return null;
    // Per-owner cap across lives: the oldest live mine makes room (map order is placement order).
    const owned = [...this.active.values()].filter(p => p.type === 'atmine' && p.ownerId === String(player.id));
    for (let i = 0; i <= owned.length - AT_MINE_RULES.maxPerOwner; i++) this.active.delete(owned[i].id);
    const team = ctx.vehicles?.teamOf?.(player) ?? player.team ?? null;
    const mine = { ...placement, id: `g${this._nextId++}`, ownerId: String(player.id), owner: player, team,
      stuck: true, launchedAt: ctx.now, armedAt: ctx.now + AT_MINE_RULES.armMs, explodeAt: Infinity, chaosLevel: 0 };
    player.grenades[index]--;
    player.spawnProtectedUntil = 0;
    player.spawnProtected = false;
    this.active.set(mine.id, mine);
    ctx.pushEvent(this._mineRow(mine, ctx.now));
    return mine;
  }

  /** Launch-shaped row of a persistent mine (placement event and `mineSnapshot`). */
  _mineRow(mine, now) {
    if (mine.type === 'limpet') return this._claymoreRow(mine, now);
    return { ...evProjectileLaunch(mine.ownerId, mine.id, 'atmine', [mine.x, mine.y, mine.z], [0, 0, 0], 0),
      n: [0, 1, 0], armMs: Math.max(0, mine.armedAt - now), team: mine.team };
  }

  _stepClaymore(mine, ctx) {
    if (ctx.now >= mine.explodeAt) return this.explode(mine, ctx);
    if (!mine.mount || ctx.getBlock(...mine.mount) === AIR) {
      this.active.delete(mine.id);
      return;
    }
    if (ctx.now < mine.armedAt || (ctx.canAffectWorld && !ctx.canAffectWorld())) return;
    const beam = claymoreBeam(mine, raySolid(ctx));
    for (const victim of ctx.entities.values()) {
      if (victim === mine.owner || victim.state !== 'alive' || victim.spawnProtectedUntil > ctx.now
        || !ctx.canDamage(mine.owner, victim)) continue;
      const previous = this._previousPlayers.get(victim.id);
      if (crossesClaymore(beam, victim, previous?.now >= mine.armedAt ? previous : null)) {
        return this.explode(mine, ctx);
      }
    }
  }

  _placeClaymore(player, ctx, direction, index) {
    const placement = placeClaymore({ x: player.eyeX ?? player.x, eyeY: player.eyeY, z: player.eyeZ ?? player.z, dir: direction },
      raySolid(ctx));
    if (!placement || !(player.grenades[index] > 0)) return null;
    const owned = [...this.active.values()].filter(p => p.type === 'limpet' && p.ownerId === String(player.id));
    if (owned.length >= CLAYMORE_RULES.maxPerOwner) this.active.delete(owned[0].id);
    const level = chaosLevel(player, 'limpet');
    const profile = claymoreProfile(level);
    const mine = { ...placement, id: `g${this._nextId++}`, ownerId: String(player.id), owner: player,
      stuck: true, launchedAt: ctx.now, armedAt: ctx.now + profile.armMs,
      explodeAt: Infinity, laserRange: profile.laserRange, chaosLevel: level };
    player.grenades[index]--;
    player.spawnProtectedUntil = 0;
    player.spawnProtected = false;
    this.active.set(mine.id, mine);
    ctx.pushEvent(this._claymoreRow(mine, ctx.now));
    return mine;
  }

  _claymoreRow(mine, now) {
    return { ...evProjectileLaunch(mine.ownerId, mine.id, 'limpet', [mine.x, mine.y, mine.z], [0, 0, 0], 0),
      n: [...mine.n], armMs: Math.max(0, mine.armedAt - now), laserRange: mine.laserRange, chaos: mine.chaosLevel };
  }

  /**
   * Drop persistent mines: every one when a round ends, or one owner's when that
   * player leaves. Clients remove any mine missing from `mineSnapshot`.
   */
  clearMines(ownerId = null) {
    const owner = ownerId == null ? null : String(ownerId);
    for (const [id, projectile] of this.active) {
      if (isMine(projectile) && (owner === null || projectile.ownerId === owner)) this.active.delete(id);
    }
  }

  /** Full persistent mine state also reaches players who join after placement. */
  mineSnapshot(now) {
    return [...this.active.values()].filter(p => isMine(p) && p.mount)
      .map(p => this._mineRow(p, now));
  }

  _flyGrenade(projectile, stepSeconds, substeps, ctx) {
    const type = GRENADE_TYPES[projectile.type];
    for (let i = 0; i < substeps; i++) {
      stepGrenade(projectile, stepSeconds, projectile.isSolid);
      if (type.impact && !(projectile.child && projectile.type === 'pulse')) {
        const victim = this._contactVictim(projectile, type.physics.radius, ctx);
        if (victim || projectile.hitSolid) return this.explode(projectile, ctx);
      }
    }
    return false;
  }

  _flyRocket(projectile, seconds, ctx) {
    const prev = { x: projectile.x, y: projectile.y, z: projectile.z };
    stepRocket(projectile, seconds, projectile.raycast);
    const delta = [projectile.x - prev.x, projectile.y - prev.y, projectile.z - prev.z];
    const distance = Math.hypot(...delta);
    // After a ricochet the round ignores the hull it glanced off (it leaves that plate).
    const ignore = projectile.ricochetHullId ?? projectile.vehicleId;
    const hull = distance > 0 ? ctx.vehicles?.rayHit([prev.x, prev.y, prev.z], delta.map(v => v / distance), distance, ignore) : null;
    const contact = this._sweepVictim(prev, projectile, ROCKET_RULES.radius, ctx, projectile);
    if (hull && hull.id !== ignore && (!contact || hull.distance <= Math.hypot(contact.x-prev.x, contact.y-prev.y, contact.z-prev.z))) {
      const point = [prev.x, prev.y, prev.z].map((v,i) => v + delta[i] * hull.distance / distance);
      const cls = projectile.hullCls ?? projectile.blastRules?.cls ?? null;
      // An AT round on a tank plate past its ricochet angle glances off instead of detonating.
      const glance = hull.vehicle?.hp > 0 && cls === 'at' && !(projectile.ricochets >= MAX_RICOCHETS)
        ? ctx.vehicles?.ricochet?.(hull.id, point, [projectile.vx, projectile.vy, projectile.vz], projectile.owner, { cls, weapon: projectile.weaponKey ?? projectile.type })
        : null;
      if (glance) {
        [projectile.x, projectile.y, projectile.z] = glance.point;
        [projectile.vx, projectile.vy, projectile.vz] = glance.velocity;
        projectile.ricochetHullId = hull.id;
        projectile.ricochets = (projectile.ricochets ?? 0) + 1;
        projectile.hit = null;
        // A glanced sight-guided missile tumbles off the plate: its guidance is lost.
        projectile.beam = null;
        ctx.pushEvent(evProjectileUpdate(projectile.id, glance.point, glance.velocity));
        return false;
      }
      [projectile.x, projectile.y, projectile.z] = point;
      projectile.directVehicleId = hull.vehicle?.hp > 0 ? hull.id : null;
      projectile.directPoint = point;
      projectile.directDir = delta.map(v => v / distance);
      return this.explode(projectile, ctx);
    }
    if (contact) {
      projectile.x = contact.x; projectile.y = contact.y; projectile.z = contact.z;
      projectile.directVictim = contact.victim;
      return this.explode(projectile, ctx);
    }
    if (projectile.hit) return this.explode(projectile, ctx);
    return false;
  }

  /**
   * One DANDELION pod or seedlet on the shared seed integrator. Unarmed, both
   * bank off solid faces harmlessly. Armed, a body, hull or solid contact ends
   * the carrier in a burst (no blast of its own) and a seedlet in its blast.
   */
  _flySeed(projectile, stepSeconds, substeps, ctx) {
    if (projectile.explodeAt <= ctx.now) return projectile.child ? this.explode(projectile, ctx) : this._burstSeed(projectile, ctx);
    for (let i = 0; i < substeps; i++) {
      const from = { x: projectile.x, y: projectile.y, z: projectile.z };
      const before = projectile.bouncesLeft;
      projectile.armed = ctx.now >= (projectile.armedAt ?? Infinity);
      if (projectile.hullProbe) projectile.hullProbe.first = null;
      stepSeed(projectile, stepSeconds, projectile.raycast);
      if (projectile.bouncesLeft !== before || projectile.bounced) {
        ctx.pushEvent(evProjectileUpdate(projectile.id,
          [projectile.x, projectile.y, projectile.z],
          [projectile.vx, projectile.vy, projectile.vz], projectile.bouncesLeft));
      }
      if (!projectile.armed) continue;
      // An unarmed pod skips off a hull like any face; an armed one bursts on
      // it, exactly like on an armed body contact. A seedlet blasts instead.
      const detonate = () => { projectile.burstDirect = true; return projectile.child ? this.explode(projectile, ctx) : this._burstSeed(projectile, ctx); };
      const hull = projectile.hullProbe?.first;
      const contact = this._sweepVictim(from, projectile, SEED_RULES.radius, ctx, projectile);
      const reach = point => Math.hypot(point[0] - from.x, point[1] - from.y, point[2] - from.z);
      if (contact && !(hull && reach(hull.point) < reach([contact.x, contact.y, contact.z]))) {
        projectile.x = contact.x; projectile.y = contact.y; projectile.z = contact.z;
        projectile.directVictim = contact.victim;
        return detonate();
      }
      if (hull) {
        [projectile.x, projectile.y, projectile.z] = hull.point;
        projectile.directVehicleId = hull.live ? hull.id : null;
        projectile.directPoint = [...hull.point];
        return detonate();
      }
      if (projectile.hitSolid) return detonate();
    }
    return false;
  }

  /**
   * The carrier bursts: an explode event with no blast of its own (the
   * cluster-fuse pattern), then `seedletCount` seedlets fan around the
   * carrier's velocity on one shared salvo, staggered fuses. A carrier with
   * a burstHook (the titanfall seed pod) hands the burst to that hook instead
   * of spawning children.
   */
  _burstSeed(carrier, ctx) {
    if (!this.active.delete(carrier.id)) return false;
    const origin = [carrier.x, carrier.y, carrier.z];
    const owner = carrier.owner || ctx.entities?.get?.(carrier.ownerId) || null;
    const burst = evProjectileExplode(owner?.id ?? carrier.ownerId, carrier.id,
      carrier.eventType || carrier.type, origin, SEED_RULES.seedletRadius);
    burst.burst = 1;
    if (carrier.vehicleWeapon) burst.vehicleWeapon = carrier.vehicleWeapon;
    if (carrier.tf) burst.tf = carrier.tf;
    ctx.pushEvent(burst);
    if (carrier.burstHook) return carrier.burstHook(this, carrier, ctx);
    if (!owner || (typeof ctx.canAffectWorld === 'function' && !ctx.canAffectWorld())) return true;
    // A contact burst lands its payload at the burst point before the seedlets
    // scatter (a fuse burst carries no payload; the TF hook returned above).
    if (carrier.burstDirect) this._damagePlayers(owner, origin, {
      damage: SEED_RULES.burstDamage, damageRadius: SEED_RULES.burstRadius,
      damageFalloffExponent: SEED_RULES.damageFalloffExponent, selfDamage: SEED_RULES.selfDamage,
      knockback: 5, knockbackRadius: SEED_RULES.burstRadius, knockbackFalloff: SEED_RULES.knockbackFalloff,
      directDamage: 0, concussMs: 0,
    }, carrier, ctx);
    const count = carrier.seedletCount ?? SEED_RULES.seedletCount;
    const salvo = `seed:${carrier.id}`;
    const rules = carrier.seedletBlastRules || seedletBlastRules((carrier.chaosLevel || 0) >= 2);
    const speed = Math.hypot(carrier.vx, carrier.vy, carrier.vz);
    const dir = speed > 0.1 ? [carrier.vx / speed, carrier.vy / speed, carrier.vz / speed] : [0, 0, -1];
    const ref = Math.abs(dir[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const uRaw = [dir[1] * ref[2] - dir[2] * ref[1], dir[2] * ref[0] - dir[0] * ref[2], dir[0] * ref[1] - dir[1] * ref[0]];
    const uLen = Math.hypot(...uRaw) || 1, u = uRaw.map(n => n / uLen);
    const v = [dir[1] * u[2] - dir[2] * u[1], dir[2] * u[0] - dir[0] * u[2], dir[0] * u[1] - dir[1] * u[0]];
    for (let i = 0; i < count && this._hasRoom(true); i++) {
      const angle = i / count * Math.PI * 2;
      const spread = SEED_RULES.seedletSpreadSpeed;
      const velocity = [
        dir[0] * speed * SEED_RULES.seedletCarrierFactor + (u[0] * Math.cos(angle) + v[0] * Math.sin(angle)) * spread,
        dir[1] * speed * SEED_RULES.seedletCarrierFactor + (u[1] * Math.cos(angle) + v[1] * Math.sin(angle)) * spread + 2,
        dir[2] * speed * SEED_RULES.seedletCarrierFactor + (u[2] * Math.cos(angle) + v[2] * Math.sin(angle)) * spread];
      const id = `s${this._nextId++}`;
      const child = {
        id, type: 'seed', child: true, salvo,
        ownerId: carrier.ownerId, owner, vehicleId: carrier.vehicleId ?? null,
        x: origin[0], y: origin[1], z: origin[2],
        vx: velocity[0], vy: velocity[1], vz: velocity[2],
        bouncesLeft: 0, armed: false, radius: SEED_RULES.radius,
        launchedAt: ctx.now, armedAt: ctx.now + SEED_RULES.seedletArmMs,
        explodeAt: ctx.now + SEED_RULES.seedletFuseMs + i * SEED_RULES.seedletStaggerMs,
        blastRules: rules, chaosLevel: carrier.chaosLevel || 0, chaosHoming: false,
        hit: null, hitSolid: false, directVictim: null, stuck: false, chained: false,
        hullProbe: carrier.hullProbe, raycast: carrier.raycast,
      };
      this.active.set(id, child);
      ctx.pushEvent(Object.assign(evProjectileLaunch(child.ownerId, id, 'seed',
        [child.x, child.y, child.z], [child.vx, child.vy, child.vz], child.explodeAt - ctx.now, 0),
        { arm: SEED_RULES.seedletArmMs, chaos: child.chaosLevel || 0, child: true }));
    }
    return true;
  }

  /**
   * One SUDSBLASTER bubble drifts on the exact buoyant integrator. The first body it
   * touches (its owner too, after the grace window: the soap trampoline) takes a
   * direct pop, and a Big Bubble's film reaches for visible enemies within its
   * `proximity`; terrain pops it, or under Clingfilm sticks it to a wall or ceiling.
   */
  _flyBubble(b, seconds, ctx) {
    // Already marked to pop (bullet, chain, cap eviction, blocked launch): pop now,
    // never fly on into a wall and cling with a fresh fuse.
    if (b.explodeAt <= ctx.now) return this.explode(b, ctx);
    if (b.stuck) return this._stepClungBubble(b, ctx);
    const prev = { x: b.x, y: b.y, z: b.z };
    stepBubble(b, seconds, b.raycast);
    const contact = this._sweepVictim(prev, b, b.radius, ctx, b);
    if (contact) {
      b.x = contact.x; b.y = contact.y; b.z = contact.z;
      b.directVictim = contact.victim;
      return this.explode(b, ctx);
    }
    if (b.proximity > 0.05) {
      const near = this._contactVictim(b, b.radius + b.proximity, ctx, b, true);
      if (near && visibleTo(ctx, [b.x, b.y, b.z], [near.x, near.y + 1.05, near.z])) {
        b.directVictim = near;
        return this.explode(b, ctx);
      }
    }
    if (b.hit) {
      // Walls and ceilings only: a floor contact still pops, which keeps bubble jumps.
      // A hull is no mount: the film pops on it instead of clinging.
      if (!b.child && (b.chaosLevel || 0) >= 2 && !(b.hit.ny > 0.5) && !b.hullProbe?.hull) return this._clingBubble(b, ctx);
      return this.explode(b, ctx);
    }
    return false;
  }

  /** Chaos 2 "Clingfilm": the bubble sticks as a proximity mine with a fresh fuse. */
  _clingBubble(b, ctx) {
    if (b.explodeAt <= ctx.now) return this.explode(b, ctx);
    const cling = BUBBLE_RULES.cling;
    const hit = b.hit;
    b.stuck = true;
    b.vx = b.vy = b.vz = 0;
    b.mount = [hit.x, hit.y, hit.z];
    b.explodeAt = ctx.now + cling.ms;
    b.clungAt = ctx.now;
    let clung = 0, oldest = null;
    for (const other of this.active.values()) {
      if (other.type !== 'bubble' || !other.stuck || other.owner !== b.owner || other.explodeAt <= ctx.now) continue;
      clung++;
      if (other !== b && (!oldest || other.clungAt < oldest.clungAt)) oldest = other;
    }
    if (clung > cling.perOwner && oldest) oldest.explodeAt = ctx.now;
    ctx.pushEvent(evProjectileStick(b.ownerId, b.id, [b.x, b.y, b.z], cling.ms, [hit.nx, hit.ny, hit.nz]));
    return true;
  }

  /** A clung bubble pops when its mount goes, or when a visible enemy body comes close. */
  _stepClungBubble(b, ctx) {
    if (!b.mount || ctx.getBlock(...b.mount) === AIR) return this.explode(b, ctx);
    const cling = BUBBLE_RULES.cling;
    const reach = cling.reachSmall + (cling.reachBig - cling.reachSmall) * bubbleMix(b.charge);
    const victim = this._contactVictim(b, reach, ctx, b, true);
    if (victim && visibleTo(ctx, [b.x, b.y, b.z], [victim.x, victim.y + 1.05, victim.z])) return this.explode(b, ctx);
    return false;
  }

  /**
   * Hitscan rays pop the bubbles they cross (the ray is never stopped). Only the
   * shooter's own bubbles and those of players the shooter may damage pop; an
   * enemy Big Bubble needs `BUBBLE_RULES.tough.hits` rays.
   */
  popBubblesOnRay(shooter, origin, d, t0, t1, pad, ctx) {
    let popped = 0;
    const end = Number.isFinite(t1) ? t1 : Infinity;
    for (const b of this.active.values()) {
      if (b.type !== 'bubble' || b.explodeAt <= ctx.now) continue;
      if (b.owner !== shooter && !ctx.canDamage(shooter, b.owner)) continue;
      const cx = b.x - origin[0], cy = b.y - origin[1], cz = b.z - origin[2];
      const t = Math.max(t0, Math.min(end, cx * d.x + cy * d.y + cz * d.z));
      const px = cx - d.x * t, py = cy - d.y * t, pz = cz - d.z * t;
      const reach = b.radius + (pad || 0);
      if (px * px + py * py + pz * pz > reach * reach) continue;
      const tough = BUBBLE_RULES.tough;
      b.bulletHits = (b.bulletHits || 0) + 1;
      if (b.owner !== shooter && !b.child && bubbleMix(b.charge) >= tough.mix && b.bulletHits < tough.hits) continue;
      b.explodeAt = ctx.now;
      b.chained = true;
      popped++;
    }
    return popped;
  }

  /**
   * One bolt flies on the shared integrator: every wall contact chips the voxel
   * it bounced from, the first body it touches (never its owner) takes falloff
   * damage measured along its entire flight path, and a spent bolt always fizzles.
   */
  _flyBolt(projectile, seconds, ctx) {
    stepBolt(projectile, seconds, projectile.raycast, {
      onTravel: (from, to) => {
        let contact = this._sweepVictim(from, to, BOLT_RULES.radius, ctx, projectile, true);
        const length = Math.hypot(to.x-from.x, to.y-from.y, to.z-from.z);
        const dir = length > 0 ? {x:(to.x-from.x)/length,y:(to.y-from.y)/length,z:(to.z-from.z)/length} : null;
        // Hulls stop bolts at their face like hitscan rounds. Only an open
        // hull's own exposed crew can still be struck inside its boxes.
        const hull = dir ? ctx.vehicles?.projectileHit?.([from.x, from.y, from.z], [dir.x, dir.y, dir.z], length, projectile.vehicleId ?? null) ?? null : null;
        if (hull && (!contact || Math.hypot(contact.x-from.x, contact.y-from.y, contact.z-from.z) > hull.distance)) {
          contact = null;
          if (hull.open) {
            const exit = { x: from.x + dir.x * hull.exit, y: from.y + dir.y * hull.exit, z: from.z + dir.z * hull.exit };
            const crew = this._sweepVictim(from, exit, BOLT_RULES.radius, ctx, projectile, true);
            if (crew && crew.victim.vehicleId === hull.id) contact = crew;
          }
          if (!contact) {
            const mine = this.nearestClaymore([from.x,from.y,from.z], dir, hull.distance, 0, BOLT_RULES.radius);
            if (mine) { this.shootMine(mine.mine, projectile.ownerId, ctx); this._fizzleBolt(projectile, ctx); return true; }
            [projectile.x, projectile.y, projectile.z] = hull.point;
            applyNearMisses(collectNearMisses(projectile.owner, [from.x, from.y, from.z], hull.point, ctx), null, ctx);
            const traveled = (projectile.traveled || 0) + hull.distance;
            const damage = damageAtDistance(WEAPONS.longarc, traveled) * chargeDamageMult(WEAPONS.longarc, projectile.charge01);
            ctx.vehicles.damage(hull.id, damage, projectile.owner, { cls: infantryDamageClass(WEAPONS.longarc), point: [...hull.point] });
            this._fizzleBolt(projectile, ctx);
            return true;
          }
        }
        const mine = dir && this.nearestClaymore([from.x,from.y,from.z],dir,
          contact ? Math.hypot(contact.x-from.x,contact.y-from.y,contact.z-from.z) : length, 0, BOLT_RULES.radius);
        if (mine) {
          this.shootMine(mine.mine,projectile.ownerId,ctx);
          this._fizzleBolt(projectile,ctx);
          return true;
        }
        const end = contact || to;
        applyNearMisses(collectNearMisses(projectile.owner,
          [from.x, from.y, from.z], [end.x, end.y, end.z], ctx),
          contact ? new Set([contact.victim]) : null, ctx);
        if (!contact) return false;
        const { victim, x, y, z } = contact;
        const traveled = (projectile.traveled || 0) + Math.hypot(x - from.x, y - from.y, z - from.z);
        projectile.x = x; projectile.y = y; projectile.z = z;
        const hs = contact.zone === 'head';
        let dmg = damageAtDistance(WEAPONS.longarc, traveled)
          * chargeDamageMult(WEAPONS.longarc, projectile.charge01);
        if (hs) dmg *= WEAPONS.longarc.headMult;
        dmg = combatDamage(Math.round(dmg * 10) / 10);
        const lethal = victim.takeDamage(dmg, hs, projectile.owner, 'longarc');
        ctx.pushEvent(evHit(projectile.ownerId, victim.id, dmg, hs, [x, y, z], victim.lastDamage));
        if (lethal) ctx.killPlayer(victim, projectile.owner, projectile.weaponKey || WEAPONS.longarc.id, hs, {});
        this._fizzleBolt(projectile, ctx);
        return true;
      },
      onBounce: (contact) => {
        if (typeof ctx.canAffectWorld === 'function' && !ctx.canAffectWorld()) return;
        if (projectile.chaosLevel >= 3) this.chaosBlast(projectile.owner, [projectile.x, projectile.y, projectile.z], 'pulse', 3, 25, 12, ctx, projectile.weaponKey);
        const type = ctx.getBlock(contact.x, contact.y, contact.z);
        if (BLOCK_HP[type] != null) {
          ctx.damageBlock?.(contact.x, contact.y, contact.z, type, BOLT_RULES.blockDamage, projectile.ownerId,
            bounceImpact(ctx, projectile.voxelCast, contact, type));
        }
      },
    });
    if (!this.active.has(projectile.id)) return true;
    if (projectile.hit || ctx.now >= projectile.explodeAt || outsideWorld(projectile, ctx)) {
      return this._fizzleBolt(projectile, ctx);
    }
    return false;
  }

  _fizzleBolt(projectile, ctx) {
    if (!this.active.delete(projectile.id)) return false;
    ctx.pushEvent(evProjectileExplode(projectile.ownerId, projectile.id, 'bolt',
      [projectile.x, projectile.y, projectile.z], BOLT_FIZZLE_RADIUS));
    return true;
  }

  /**
   * One RIPTIDE disc flies on the shared integrator. Unlike a bolt it never stops at
   * a body: every traveled segment is swept repeatedly so each victim takes at most
   * one hit per leg, up to the leg's pierce limit. The out-leg reflection chips its
   * voxel and turns the disc home; a return-leg wall embeds it as an owner pickup.
   */
  _flyGlaive(disc, seconds, ctx) {
    const owner = disc.owner;
    const rules = disc.rules;
    if (disc.phase === 'out') disc.seeking = this._seekGlaive(disc, seconds, ctx) || disc.seeking;
    stepGlaive(disc, seconds, disc.raycast, glaiveTarget(owner), {
      now: ctx.now,
      rules,
      onTravel: (from, to) => { this._cutGlaive(disc, from, to, ctx); return false; },
      onBounce: (contact) => {
        if (typeof ctx.canAffectWorld === 'function' && !ctx.canAffectWorld()) return;
        const type = ctx.getBlock(contact.x, contact.y, contact.z);
        if (BLOCK_HP[type] != null) {
          ctx.damageBlock?.(contact.x, contact.y, contact.z, type, rules.blockDamage, owner?.id,
            bounceImpact(ctx, disc.hullProbe?.voxel, contact, type));
        }
        chaosGlaiveContact(owner, [disc.x, disc.y, disc.z], this._chaosPort(ctx));
      },
    });
    if (!this.active.has(disc.id)) return true;
    if (disc.expired) return this._endGlaive(disc, ctx, 'expire');
    if (disc.caught) return this._endGlaive(disc, ctx, 'catch');
    // A disc stopped by a hull cannot leave a pickup on it: it fabricates back.
    if (disc.hit) return this._endGlaive(disc, ctx, disc.hullProbe?.hull ? 'expire' : 'embed');
    if (disc.flipped) this._publishGlaiveFlip(disc, ctx, disc.flipped);
    return false;
  }

  /**
   * Out-leg seeking toward the torso of a damageable body the disc has not cut on
   * this leg and can see. True when the heading bent this step.
   */
  _seekGlaive(disc, seconds, ctx) {
    const bodies = this._glaiveSeekBodies;
    bodies.length = 0;
    for (const victim of (ctx.targets || ctx.entities).values()) {
      if (disc.hitOut.has(victim) || !this._canContact(victim, disc, ctx, true)) continue;
      // Friendly fire may let a disc cut a teammate, but it never hunts one.
      if (disc.owner.team != null && victim.team === disc.owner.team) continue;
      bodies.push(victim);
    }
    const origin = [0, 0, 0], end = [0, 0, 0];
    const target = glaiveSeek(disc, seconds, bodies, disc.rules, (point) => {
      origin[0] = disc.x; origin[1] = disc.y; origin[2] = disc.z;
      end[0] = point.x; end[1] = point.y; end[2] = point.z;
      return visibleTo(ctx, origin, end);
    });
    bodies.length = 0;
    return !!target;
  }

  /** Damage every eligible body along one traveled disc segment (see `_flyGlaive`). */
  _cutGlaive(disc, from, to, ctx) {
    const leg = disc.phase === 'back' ? 'back' : 'out';
    const cut = leg === 'back' ? disc.hitBack : disc.hitOut;
    const rules = disc.rules;
    const limit = Math.max(1, Math.trunc(rules.pierce) || 1);
    const owner = disc.owner;
    const hits = new Set();
    const end = { x: to.x, y: to.y, z: to.z };
    // Point-blank guard: a body cut on the out leg cannot take the return cut
    // until `legGapMs` later, so a disc bouncing off the wall behind it only hits once.
    const canCut = (victim) => !cut.has(victim)
      && !(leg === 'back' && ctx.now - (disc.lastHitAt.get(victim) ?? -Infinity) < rules.legGapMs)
      && this._canContact(victim, disc, ctx, true);
    while (cut.size < limit) {
      const contact = sweepPlayers(from, end, rules.radius, ctx.targets || ctx.entities, canCut);
      if (!contact) break;
      const { victim, x, y, z } = contact;
      // The 0.22 m disc reaches the inflated torso box before the head, so the zone
      // comes from the disc's centre line through the body (hitscan preferCore), probed
      // a body depth past the contact because the centre line may cross it next step.
      const span = Math.hypot(end.x - from.x, end.y - from.y, end.z - from.z) || 1;
      // Only a centre line through the head box is a headshot (hitscan `coreHit`);
      // a radius-only graze over the helmet cuts as a body hit.
      const probe = rayPlayerHitboxes([from.x, from.y, from.z],
        { x: (end.x - from.x) / span, y: (end.y - from.y) / span, z: (end.z - from.z) / span },
        victim, contact.t * span + GLAIVE_ZONE_DEPTH,
        { radius: rules.radius, preferCore: true });
      const hs = !!probe?.coreHit && probe.zone === 'head';
      const dmg = combatDamage(glaiveLegDamage(leg, cut.size, hs, rules));
      cut.add(victim);
      hits.add(victim);
      disc.lastHitAt.set(victim, ctx.now);
      if (leg === 'out') disc.lastOutHitAt = ctx.now;
      const lethal = victim.takeDamage(dmg, hs, owner, 'glaive');
      // `w` lets clients play the disc's slice (and headshot ring) cue.
      ctx.pushEvent(Object.assign(evHit(owner.id, victim.id, dmg, hs, [x, y, z], victim.lastDamage), { w: 'glaive' }));
      if (lethal) ctx.killPlayer(victim, owner, 'glaive', hs, {});
    }
    const length = Math.hypot(end.x - from.x, end.y - from.y, end.z - from.z);
    if (length > 0) {
      const dir = { x: (end.x - from.x) / length, y: (end.y - from.y) / length, z: (end.z - from.z) / length };
      const mine = this.nearestClaymore([from.x, from.y, from.z], dir, length, 0, rules.radius);
      if (mine) this.shootMine(mine.mine, disc.ownerId, ctx);
    }
    applyNearMisses(collectNearMisses(owner,
      [from.x, from.y, from.z], [end.x, end.y, end.z], ctx), hits.size ? hits : null, ctx);
  }

  _publishGlaiveFlip(disc, ctx, reason) {
    disc.syncAt = ctx.now + GLAIVE_SYNC_MS;
    ctx.pushEvent(Object.assign(evProjectileUpdate(disc.id,
      [disc.x, disc.y, disc.z], [disc.vx, disc.vy, disc.vz], disc.bouncesLeft),
    { phase: disc.phase, flip: reason }));
  }

  /** The disc's owner still exists and is alive; otherwise the disc is lost. */
  _glaiveOwnerLive(disc, ctx) {
    const owner = disc.owner;
    return !!owner && owner.state === 'alive' && ctx.entities.get(String(owner.id)) === owner;
  }

  _chaosPort(ctx) {
    return { chaosBlast: (p, origin, type, radius, damage, knockback, weaponKey) =>
      this.chaosBlast(p, origin, type, radius, damage, knockback, ctx, weaponKey) };
  }

  /**
   * Retire one disc. `catch` seats it in the owner's RIPTIDE slot, `embed` leaves an
   * owner-only pickup that fabricates after `regenMs`, `expire` (lifetime or out of
   * the world) queues a fabrication with no pickup, and `owner`/`clear` lose it.
   */
  _endGlaive(disc, ctx, reason) {
    if (!this.active.delete(disc.id)) return false;
    const owner = disc.owner;
    const live = this._glaiveOwnerLive(disc, ctx);
    const point = [disc.x, disc.y, disc.z];
    ctx.pushEvent(Object.assign(evProjectileExplode(owner?.id ?? disc.ownerId, disc.id, 'glaive', point, 0),
      { caught: reason === 'catch', reason }));
    if (!live) return true;
    if (reason === 'catch') {
      owner.mag[GLAIVE_SLOT] = Math.max(0, owner.mag[GLAIVE_SLOT] | 0) + 1;
      chaosGlaiveContact(owner, point, this._chaosPort(ctx));
    } else if (reason === 'embed') {
      const hit = disc.hit;
      this.glaivePickups.set(disc.id, {
        id: disc.id, owner, x: disc.x, y: disc.y, z: disc.z,
        cell: hit ? [hit.x, hit.y, hit.z] : null,
        expiresAt: ctx.now + disc.rules.regenMs,
      });
      if (!(typeof ctx.canAffectWorld === 'function' && !ctx.canAffectWorld())) {
        chaosGlaiveContact(owner, point, this._chaosPort(ctx));
      }
      this._publishGlaiveStock(owner, ctx);
    } else if (reason === 'expire') {
      (owner.glaiveFab ??= []).push(ctx.now + disc.rules.regenMs);
      this._publishGlaiveStock(owner, ctx);
    }
    return true;
  }

  _publishGlaiveStock(owner, ctx, restored = null) {
    const pickups = [];
    for (const pickup of this.glaivePickups.values()) {
      if (pickup.owner === owner) pickups.push({ ...pickup, regen: pickup.expiresAt - ctx.now });
    }
    ctx.pushEvent(evGlaiveStock(owner.id, (owner.glaiveFab || []).map((at) => at - ctx.now), pickups, restored));
  }

  /** Discs of `player` still in the air (the fire gate's `inFlight`). */
  glaiveInFlight(player) {
    let count = 0;
    for (const projectile of this.active.values()) {
      if (projectile.type === 'glaive' && projectile.owner === player) count++;
    }
    return count;
  }

  /** Discs `player` owns outside the hand: flying, embedded or queued for fabrication. */
  glaiveStock(player) {
    let count = this.glaiveInFlight(player) + (player?.glaiveFab?.length || 0);
    for (const pickup of this.glaivePickups.values()) if (pickup.owner === player) count++;
    return count;
  }

  /** Fire gate: a seated disc and fewer than `magSize` discs already flying. */
  canThrowGlaive(player) {
    return glaiveCanThrow(player.mag?.[GLAIVE_SLOT], this.glaiveInFlight(player), glaiveDef(player).magSize);
  }

  /**
   * R on the RIPTIDE: every disc the player owns that is still on its out leg turns
   * home now. Nothing about reloading changes. Returns how many discs turned.
   */
  returnDiscs(player, ctx) {
    let turned = 0;
    for (const disc of this.active.values()) {
      if (disc.type !== 'glaive' || disc.owner !== player || disc.phase !== 'out') continue;
      if (!glaiveFlip(disc, ctx.now, 'return', disc.rules)) continue;
      this._publishGlaiveFlip(disc, ctx, 'return');
      turned++;
    }
    return turned;
  }

  /**
   * Per-owner disc bookkeeping after flight: embedded pickups (proximity pickup,
   * destroyed anchor block, `regenMs` fabrication), due fabrications and then the
   * one ammo normaliser for every combatant.
   */
  _stepGlaiveStock(ctx) {
    if (GLAIVE_SLOT < 0) return;
    const changed = new Map();
    for (const pickup of this.glaivePickups.values()) {
      const owner = pickup.owner;
      if (!owner || owner.state !== 'alive' || ctx.entities.get(String(owner.id)) !== owner) {
        this.glaivePickups.delete(pickup.id);
        // Publish the empty stock so the owner's client drops the pickup and its ghost.
        if (owner && !changed.has(owner)) changed.set(owner, null);
        continue;
      }
      if (ctx.now >= pickup.expiresAt || glaivePickupReached(pickup, owner, glaiveDef(owner).glaive)) {
        this.glaivePickups.delete(pickup.id);
        owner.mag[GLAIVE_SLOT] = Math.max(0, owner.mag[GLAIVE_SLOT] | 0) + 1;
        changed.set(owner, ctx.now >= pickup.expiresAt ? 'fab' : 'pickup');
      } else if (pickup.cell && ctx.getBlock(...pickup.cell) === AIR) {
        // The anchor block is gone: the disc drops out of the world, and the
        // launcher still fabricates it on the pickup's original schedule.
        this.glaivePickups.delete(pickup.id);
        (owner.glaiveFab ??= []).push(pickup.expiresAt);
        if (!changed.has(owner)) changed.set(owner, null);
      }
    }
    const flying = this._glaiveFlying;
    flying.clear();
    for (const disc of this.active.values()) {
      if (disc.type === 'glaive') flying.set(disc.owner, (flying.get(disc.owner) || 0) + 1);
    }
    for (const player of ctx.entities.values()) {
      if (!Array.isArray(player.mag)) continue;
      const fab = player.glaiveFab;
      if (fab?.length) {
        let due = 0;
        for (let i = fab.length - 1; i >= 0; i--) {
          if (ctx.now >= fab[i]) { fab.splice(i, 1); due++; }
        }
        if (due) {
          player.mag[GLAIVE_SLOT] = Math.max(0, player.mag[GLAIVE_SLOT] | 0) + due;
          changed.set(player, 'fab');
        }
      }
      if (this.normalizeGlaiveAmmo(player, ctx, flying.get(player) || 0) && !changed.has(player)) {
        changed.set(player, null);
      }
    }
    for (const [owner, restored] of changed) this._publishGlaiveStock(owner, ctx, restored);
    flying.clear();
  }

  /**
   * The ammo invariant `mag + inFlight + embedded + fab <= magSize`, enforced in one
   * place so every refill path (spawn, round reset, Gun Game, loadouts) stays honest.
   * Excess comes off queued fabrications first, then embedded pickups, then the seated
   * count; discs in the air always outrank discs in hand. Returns true when the
   * owner's pickup or fabrication stock changed.
   */
  normalizeGlaiveAmmo(p, ctx, inFlight = this.glaiveInFlight(p)) {
    if (GLAIVE_SLOT < 0 || !Array.isArray(p.mag)) return false;
    // Discs are the only ammunition: a spare pool would let a reload conjure discs.
    if (Array.isArray(p.reserve) && p.reserve[GLAIVE_SLOT]) p.reserve[GLAIVE_SLOT] = 0;
    const fab = p.glaiveFab || [];
    let embedded = 0;
    for (const pickup of this.glaivePickups.values()) if (pickup.owner === p) embedded++;
    const trim = trimGlaiveAmmo({ magSize: glaiveDef(p).magSize,
      mag: p.mag[GLAIVE_SLOT], inFlight, embedded, fab: fab.length });
    p.mag[GLAIVE_SLOT] = trim.mag;
    if (!trim.dropFab && !trim.dropEmbedded) return false;
    // Keep the soonest fabrications and the freshest pickups.
    if (trim.dropFab) { fab.sort((a, b) => a - b); fab.length -= trim.dropFab; }
    let drop = trim.dropEmbedded;
    for (const pickup of [...this.glaivePickups.values()].filter((row) => row.owner === p)
      .sort((a, b) => a.expiresAt - b.expiresAt)) {
      if (drop-- <= 0) break;
      this.glaivePickups.delete(pickup.id);
    }
    return true;
  }

  /**
   * Fresh life, round reset or departure: delete the owner's discs and pickups and
   * clear queued fabrications. A respawn under the Third plate seats its extra disc.
   */
  resetGlaive(player, ctx) {
    if (!player) return;
    let touched = !!player.glaiveFab?.length;
    for (const disc of [...this.active.values()]) {
      if (disc.type === 'glaive' && disc.owner === player) touched = this._endGlaive(disc, ctx, 'clear') || touched;
    }
    for (const pickup of [...this.glaivePickups.values()]) {
      if (pickup.owner === player) { this.glaivePickups.delete(pickup.id); touched = true; }
    }
    player.glaiveFab = [];
    const base = WEAPONS.glaive.magSize;
    const cap = glaiveDef(player).magSize;
    if (GLAIVE_SLOT >= 0 && Array.isArray(player.mag) && cap > base && player.mag[GLAIVE_SLOT] === base) {
      player.mag[GLAIVE_SLOT] = cap;
    }
    if (touched) this._publishGlaiveStock(player, ctx);
  }

  _canContact(victim, projectile, ctx, ignoreOwner = false) {
    if (occupantShielded(victim) || victim.state !== 'alive') return false;
    if (victim === projectile.owner) {
      return !ignoreOwner && ctx.now - projectile.launchedAt >= OWNER_GRACE_MS;
    }
    return ctx.canDamage(projectile.owner, victim);
  }

  _sweepVictim(from, to, radius, ctx, projectile, ignoreOwner = false) {
    const source = ctx.targets || ctx.entities;
    // Exposed crew are swept at their crouched seat pose, exactly like hitscan.
    const poses = new Map();
    const bodies = { *values() {
      for (const victim of source.values()) {
        if (!occupantExposed(victim)) { yield victim; continue; }
        const pose = occupantHitPose(victim);
        poses.set(pose, victim);
        yield pose;
      }
    } };
    const contact = sweepPlayers(from, to, radius, bodies,
      (body) => this._canContact(poses.get(body) ?? body, projectile, ctx, ignoreOwner));
    if (contact && poses.has(contact.victim)) contact.victim = poses.get(contact.victim);
    return contact;
  }

  _contactVictim(point, radius, ctx, projectile = point, ignoreOwner = false) {
    for (const victim of (ctx.targets || ctx.entities).values()) {
      if (!this._canContact(victim, projectile, ctx, ignoreOwner)) continue;
      if (touchesPlayer(point, radius, occupantHitPose(victim))) return victim;
    }
    return null;
  }

  /** Release-edge throw. `typeIndex` selects the grenade; `cookMs` shortens a timed fuse. */
  throw(player, ctx, charge = 0.5, typeIndex = 0, cookMs = 0, aim = null) {
    if (!this._hasRoom()) return null;
    const index = clampGrenadeType(typeIndex);
    const type = GRENADE_TYPES[GRENADE_TYPE_IDS[index]];
    const direction = fwdFromYawPitch(aim?.yaw ?? player.yaw, aim?.pitch ?? player.pitch);
    if (type.wallMine) return this._placeClaymore(player, ctx, direction, index);
    if (type.groundMine) return this._placeAtMine(player, ctx, direction, index);
    // The Conquest spawn beacon is laid by the mode's recon system (null: refused, nothing spent).
    if (type.reconGadget === 'beacon') return ctx.placeBeacon?.(player, direction, index) ?? null;
    const launch = grenadeLaunch({
      x: player.eyeX ?? player.x, y: player.y, z: player.eyeZ ?? player.z, eyeY: player.eyeY,
      vx: player.vx, vy: player.vy, vz: player.vz,
      dir: direction, charge, type: type.id, solidAt: raySolid(ctx),
    });
    const fuseMs = grenadeThrowFuseMs(type, cookMs);
    const id = `g${this._nextId++}`;
    const projectile = {
      id,
      type: type.id,
      ownerId: String(player.id),
      owner: player,
      x: launch.x, y: launch.y, z: launch.z,
      vx: launch.vx, vy: launch.vy, vz: launch.vz,
      charge: launch.charge,
      launchedAt: ctx.now,
      explodeAt: ctx.now + fuseMs,
      stuck: false,
      hitSolid: false,
      // Hulls are solid to a thrown grenade, except a passenger's own seat.
      vehicleId: player.vehicleId ?? null,
      isSolid: grenadeSolid(ctx, player.vehicleId ?? null),
    };
    player.grenades[index]--;
    player.spawnProtectedUntil = 0;
    player.spawnProtected = false;
    this._configureChaos(projectile);
    this.active.set(id, projectile);
    ctx.pushEvent(Object.assign(evProjectileLaunch(
      player.id,
      id,
      type.id,
      [projectile.x, projectile.y, projectile.z],
      [projectile.vx, projectile.vy, projectile.vz],
      fuseMs,
    ), { chaos: projectile.chaosLevel || 0 }));
    return projectile;
  }

  /** A fuse cooked to the end: the grenade goes off in the thrower's hand. */
  detonateInHand(player, ctx, typeIndex = 0) {
    const index = clampGrenadeType(typeIndex);
    const type = GRENADE_TYPES[GRENADE_TYPE_IDS[index]];
    const id = `g${this._nextId++}`;
    const projectile = {
      id,
      type: type.id,
      ownerId: String(player.id),
      owner: player,
      x: player.eyeX ?? player.x, y: player.eyeY - 0.2, z: player.eyeZ ?? player.z,
      vx: 0, vy: 0, vz: 0,
      charge: 0,
      launchedAt: ctx.now,
      explodeAt: ctx.now,
      stuck: true,
      hitSolid: false,
      isSolid: (x, y, z) => voxelPoint(ctx, x, y, z),
    };
    player.grenades[index]--;
    player.spawnProtectedUntil = 0;
    player.spawnProtected = false;
    this._configureChaos(projectile);
    this.active.set(id, projectile);
    ctx.pushEvent(Object.assign(evProjectileLaunch(
      player.id, id, type.id,
      [projectile.x, projectile.y, projectile.z], [0, 0, 0], 0,
    ), { chaos: projectile.chaosLevel || 0 }));
    this.explode(projectile, ctx);
    return projectile;
  }

  /**
   * A rocket leaves the tube from the shooter's eye along the spread-sampled `dir`.
   * `weaponKey` credits a Chaos side effect to the weapon that fired it;
   * `secondary` side effects leave the paid-launch reserve free.
   */
  launchRocket(player, ctx, dir, { weaponKey = null, secondary = false, origin = null, vehicleId = player?.vehicleId ?? null } = {}) {
    if (!this._hasRoom(secondary)) return null;
    const launch = rocketLaunch({ x: origin?.[0] ?? player.eyeX ?? player.x, y: origin?.[1] ?? player.eyeY, z: origin?.[2] ?? player.eyeZ ?? player.z, dir });
    const lifetimeMs = ROCKET_RULES.lifetimeMs;
    const id = `r${this._nextId++}`;
    const projectile = {
      id,
      type: 'rocket',
      // A passenger's own hull never stops the rocket it fires.
      vehicleId,
      ownerId: String(player.id),
      owner: player,
      x: launch.x, y: launch.y, z: launch.z,
      vx: launch.vx, vy: launch.vy, vz: launch.vz,
      launchedAt: ctx.now,
      explodeAt: ctx.now + lifetimeMs,
      stuck: false,
      hit: null,
      directVictim: null,
      raycast: (ox, oy, oz, dx, dy, dz, max) => raycastVoxels(raySolid(ctx), ox, oy, oz, dx, dy, dz, max),
    };
    if (weaponKey) projectile.weaponKey = weaponKey;
    // Conquest: the RX-8 is the Engineer's dumb-fire AT weapon (hull numbers at
    // the AT class, softer infantry splash). Locks belong to the AX-9 STINGER.
    if (ctx.vehicles?.combatProfile === 'conquest' || ctx.vehicles?.combatProfile === 'titanfall') {
      Object.assign(projectile, { hullDirect: CONQUEST_ROCKET_PROFILE.hullDirect, hullSplash: CONQUEST_ROCKET_PROFILE.hullSplash,
        hullCls: CONQUEST_ROCKET_PROFILE.cls, infantrySplashScale: CONQUEST_ROCKET_PROFILE.infantrySplashScale });
      projectile.chaosLevel = 0;
      projectile.chaosHoming = false;
    } else this._configureChaos(projectile);
    this.active.set(id, projectile);
    ctx.pushEvent(Object.assign(evProjectileLaunch(
      player.id,
      id,
      'rocket',
      [projectile.x, projectile.y, projectile.z],
      [projectile.vx, projectile.vy, projectile.vz],
      lifetimeMs,
    ), { chaos: projectile.chaosLevel || 0 }));
    return projectile;
  }

  /**
   * AX-9 STINGER launch: only with a complete lock (`targetId`, checked by the
   * caller through VehicleLocks.lockedTarget). The missile leaves the tube along
   * the aim and homes on the hull by proportional navigation; flares hand it a
   * decoy (VehicleLocks.breakLocks). It presents as the jet's AA missile (smoke
   * trail, no gravity) but credits kills to `stinger`. Returns the projectile,
   * or null when refused (no lock, no room), which keeps the round.
   */
  launchStinger(player, ctx, dir, targetId) {
    const rules = STINGER_RULES;
    const d = Array.isArray(dir) ? dir : [dir?.x, dir?.y, dir?.z];
    if (!player || !ctx || !targetId || !d.every(Number.isFinite) || !this._hasRoom()) return null;
    const target = ctx.vehicles?.vehicles?.get?.(targetId);
    if (!target || !(target.hp > 0)) return null;
    const length = Math.hypot(d[0], d[1], d[2]) || 1, unit = d.map(n => n / length);
    const eye = [player.eyeX ?? player.x, player.eyeY ?? player.y + 1.6, player.eyeZ ?? player.z];
    const origin = [eye[0] + unit[0] * rules.launchForward, eye[1] - 0.12 + unit[1] * rules.launchForward, eye[2] + unit[2] * rules.launchForward];
    const id = `r${this._nextId++}`;
    const projectile = {
      id, type: 'rocket', eventType: 'rocket', vehicleId: player.vehicleId ?? null,
      vehicleWeapon: rules.presentation, weaponKey: rules.key,
      ownerId: String(player.id), owner: player,
      x: origin[0], y: origin[1], z: origin[2],
      vx: unit[0] * rules.speed, vy: unit[1] * rules.speed, vz: unit[2] * rules.speed,
      gravity: rules.gravity,
      launchedAt: ctx.now, explodeAt: ctx.now + rules.lifetimeMs,
      stuck: false, hit: null, directVictim: null,
      blastRules: vehicleWeaponBlast(rules), chaosLevel: 0, chaosHoming: false,
      hullSplash: 0, hullCls: rules.cls, hullDamageByType: rules.hullDamage,
      guidance: { targetId, turnRate: rules.turnRate, navConstant: rules.navConstant, proximity: rules.proximity },
      raycast: (ox, oy, oz, dx, dy, dz, max) => raycastVoxels(raySolid(ctx), ox, oy, oz, dx, dy, dz, max),
    };
    this.active.set(id, projectile);
    ctx.pushEvent(Object.assign(evProjectileLaunch(player.id, id, 'rocket', origin,
      [projectile.vx, projectile.vy, projectile.vz], rules.lifetimeMs),
    { chaos: 0, vehicleWeapon: rules.presentation, weapon: rules.key, g: projectile.gravity, target: String(targetId) }));
    return projectile;
  }

  /**
   * A mounted shell, rocket or missile leaves a vehicle muzzle. `weapon` is a
   * VEHICLE_WEAPONS key; blast and flight come from that table (never Chaos).
   * `targetId` (a locked hull) adds proportional-navigation guidance;
   * `beam` ({seatId, mountId}: the gunner's seat and sight mount on hull
   * `vehicleId`) makes a sight-guided missile ride that seat's sight (see
   * _rideBeam; its numbers are the weapon's `beam`). A dropped store (a jet bomb, which has no muzzle speed) passes its release
   * `velocity` instead of flying `dir` at the weapon's speed. The launch
   * event type is the weapon's presentation family, plus `vehicleId`,
   * `vehicleWeapon` and the shell gravity `g`.
   */
  launchVehicleProjectile(owner, { weapon, origin, dir, velocity = null, vehicleId = null, targetId = null, beam = null, salvo = null } = {}, ctx) {
    const rules = typeof weapon === 'string' && Object.hasOwn(VEHICLE_WEAPONS, weapon) ? VEHICLE_WEAPONS[weapon] : null;
    if (!owner || !ctx || !rules || rules.kind === 'hitscan' || !Array.isArray(origin) || !Array.isArray(dir)
      || origin.length !== 3 || dir.length !== 3 || ![...origin, ...dir].every(Number.isFinite)
      || Math.abs(Math.hypot(...dir) - 1) > 0.001 || !this._hasRoom()) return null;
    if (velocity != null && !(Array.isArray(velocity) && velocity.length === 3 && velocity.every(Number.isFinite)
      && Math.hypot(...velocity) <= 400)) return null;
    const launch = velocity ?? dir.map(n => n * rules.speed);
    const id = `r${this._nextId++}`;
    const projectile = {
      id, type: 'rocket', eventType: rules.presentation, vehicleId, vehicleWeapon: weapon, weaponKey: weapon,
      ownerId: String(owner.id), owner,
      x: origin[0], y: origin[1], z: origin[2],
      vx: launch[0], vy: launch[1], vz: launch[2],
      gravity: rules.gravity ?? 0,
      launchedAt: ctx.now, explodeAt: ctx.now + rules.lifetimeMs,
      stuck: false, hit: null, directVictim: null,
      blastRules: vehicleWeaponBlast(rules), chaosLevel: 0, chaosHoming: false,
      raycast: (ox, oy, oz, dx, dy, dz, max) => raycastVoxels(raySolid(ctx), ox, oy, oz, dx, dy, dz, max),
    };
    if (targetId) projectile.guidance = { targetId, turnRate: rules.turnRate, navConstant: rules.navConstant, proximity: rules.proximity };
    if (rules.infantrySplashScale != null) projectile.infantrySplashScale = rules.infantrySplashScale;
    // A cluster carrier's burst fuse (cluster-fuse.js); its bomblets share one salvo.
    if (rules.cluster) projectile.cluster = rules.cluster;
    if (salvo != null) projectile.salvo = salvo;
    if (rules.flak) {
      // Radar proximity fuse (flak-fuse.js): armed past armDistance, blind to the firing team's aircraft.
      projectile.flak = rules.flak;
      projectile.flakOrigin = [...origin];
      projectile.flakTeam = ctx.vehicles?.vehicles?.get?.(vehicleId)?.team ?? ctx.vehicles?.teamOf?.(owner) ?? owner.team ?? null;
    }
    if (rules.beam && beam && vehicleId != null) {
      projectile.beam = { vehicleId, seatId: String(beam.seatId), mountId: String(beam.mountId), operatorId: String(owner.id),
        lead: rules.beam.lead, turnRate: rules.beam.turnRate, steerAt: ctx.now + rules.beam.delay * 1000 };
    }
    this.active.set(id, projectile);
    ctx.pushEvent(Object.assign(evProjectileLaunch(owner.id, id, rules.presentation, origin,
      [projectile.vx, projectile.vy, projectile.vz], rules.lifetimeMs),
    { chaos: 0, vehicleId: String(vehicleId), vehicleWeapon: weapon, g: projectile.gravity, ...(targetId ? { target: targetId } : {}),
      ...(projectile.beam ? { beam: 1 } : {}) }));
    return projectile;
  }

  /** Proportional navigation toward a hull (or, after flares, the decoy cloud). */
  _guide(projectile, dt, ctx) {
    const g = projectile.guidance, speed = Math.hypot(projectile.vx, projectile.vy, projectile.vz);
    if (!(speed > 0.1) || !(dt > 0)) return;
    let target = null, velocity = [0, 0, 0];
    if (g.targetId) {
      const v = ctx.vehicles?.vehicles?.get(g.targetId);
      if (!v || !(v.hp > 0)) g.targetId = null;
      else { target = ctx.vehicles.hullCenter(v); velocity = [v.vx || 0, v.vy || 0, v.vz || 0]; }
    }
    if (!target && g.decoy) {
      const d = g.decoy;
      d.vy -= 3 * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
      target = [d.x, d.y, d.z]; velocity = [d.vx, d.vy, d.vz];
    }
    if (!target) return;
    const vm = [projectile.vx, projectile.vy, projectile.vz];
    const r = [target[0] - projectile.x, target[1] - projectile.y, target[2] - projectile.z];
    const rr = r[0] * r[0] + r[1] * r[1] + r[2] * r[2];
    if (rr < 1e-6) return;
    const vr = [velocity[0] - vm[0], velocity[1] - vm[1], velocity[2] - vm[2]];
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const omega = cross(r, vr).map(n => n / rr);
    const accel = cross(omega, vm).map(n => n * (g.navConstant ?? 4));
    // Off-boresight launches also need a pursuit term to swing onto the line of sight.
    const rl = Math.sqrt(rr), los = r.map(n => n / rl), heading = vm.map(n => n / speed);
    const along = los[0] * heading[0] + los[1] * heading[1] + los[2] * heading[2];
    const pursuit = los.map((n, i) => (n - heading[i] * along) * speed * 2);
    let next = vm.map((n, i) => n + (accel[i] + pursuit[i]) * dt);
    const length = Math.hypot(...next);
    if (!(length > 0)) return;
    next = next.map(n => n / length);
    const cos = Math.max(-1, Math.min(1, next[0] * heading[0] + next[1] * heading[1] + next[2] * heading[2]));
    const angle = Math.acos(cos), limit = (g.turnRate ?? 2) * dt;
    if (angle > limit && angle > 1e-6) {
      // Rotate the heading toward the commanded direction by at most the turn rate.
      const t = limit / angle, mix = heading.map((n, i) => n * (1 - t) + next[i] * t), ml = Math.hypot(...mix);
      next = mix.map(n => n / ml);
    }
    projectile.vx = next[0] * speed; projectile.vy = next[1] * speed; projectile.vz = next[2] * speed;
  }

  /**
   * Sight guidance (SACLOS): the missile steers onto its gunner's sight ray,
   * the sight mount's live pose (the chin gimbal the heli gunner looks
   * through, the TOW tube). The aim point lies `lead` m beyond the missile's
   * projection onto the ray, so a missile off the ray converges onto it and
   * then flies down it; the heading turns at most `turnRate` rad/s. Guidance
   * ends for good (the missile flies straight on) once the gunner left that
   * seat, died, or the hull is destroyed; a last correction goes out then.
   * No target id, no lock. Aircraft flares can blind the tracker for a moment
   * (`blind`, VehicleLocks.blindBeams): the missile then steers `breakOff` m
   * beside the flaring hull, and once past that point holds its heading until
   * the tracker reacquires it.
   */
  _rideBeam(projectile, dt, ctx) {
    const b = projectile.beam;
    if (!(dt > 0) || ctx.now < b.steerAt) return;
    const vehicles = ctx.vehicles, v = vehicles?.vehicles?.get?.(b.vehicleId);
    const gunner = v && v.hp > 0 ? vehicles.seatOccupant?.(v, b.seatId) : null;
    const pose = gunner && String(gunner.id) === b.operatorId && gunner.state === 'alive' ? vehicles.mountPose?.(v, b.seatId, b.mountId) : null;
    if (!pose?.pivot || !pose.dir) {
      projectile.beam = null;
      ctx.pushEvent(evProjectileUpdate(projectile.id, [projectile.x, projectile.y, projectile.z], [projectile.vx, projectile.vy, projectile.vz]));
      return;
    }
    const speed = Math.hypot(projectile.vx, projectile.vy, projectile.vz);
    if (!(speed > 0.1)) return;
    if (b.blind && ctx.now >= b.blind.until) b.blind = null;
    let want;
    if (b.blind && ctx.now >= b.blind.from) {
      const target = vehicles.vehicles.get(b.blind.targetId);
      if (!target) return;
      const center = vehicles.hullCenter(target), side = b.blind.side;
      want = [center[0] + side[0] * BEAM_JAM_RULES.breakOff - projectile.x, center[1] + side[1] * BEAM_JAM_RULES.breakOff - projectile.y,
        center[2] + side[2] * BEAM_JAM_RULES.breakOff - projectile.z];
      if (want[0] * projectile.vx + want[1] * projectile.vy + want[2] * projectile.vz <= 0) return;
    } else {
      const o = pose.pivot, d = pose.dir, p = [projectile.x - o[0], projectile.y - o[1], projectile.z - o[2]];
      const along = Math.max(0, p[0] * d[0] + p[1] * d[1] + p[2] * d[2]) + b.lead;
      want = [o[0] + d[0] * along - projectile.x, o[1] + d[1] * along - projectile.y, o[2] + d[2] * along - projectile.z];
    }
    const wl = Math.hypot(...want);
    if (!(wl > 1e-6)) return;
    const heading = [projectile.vx / speed, projectile.vy / speed, projectile.vz / speed], next = want.map(n => n / wl);
    const angle = Math.acos(Math.max(-1, Math.min(1, heading[0] * next[0] + heading[1] * next[1] + heading[2] * next[2])));
    let out = next;
    const limit = b.turnRate * dt;
    if (angle > limit) {
      // Rotate the heading toward the wanted direction by the turn limit (a
      // wanted direction straight behind turns about any perpendicular).
      let side = next.map((n, i) => n - heading[i] * Math.cos(angle)), sl = Math.hypot(...side);
      if (sl < 1e-6) { side = Math.abs(heading[1]) < 0.9 ? [heading[2], 0, -heading[0]] : [1, 0, 0]; sl = Math.hypot(...side); }
      out = heading.map((n, i) => n * Math.cos(limit) + side[i] / sl * Math.sin(limit));
    }
    projectile.vx = out[0] * speed; projectile.vy = out[1] * speed; projectile.vz = out[2] * speed;
  }

  /** Proximity fuse against the guided target hull. */
  _proximity(projectile, ctx) {
    const g = projectile.guidance;
    if (!g?.targetId || !(g.proximity > 0)) return false;
    const v = ctx.vehicles?.vehicles?.get(g.targetId);
    if (!v || !(v.hp > 0)) return false;
    const point = [projectile.x, projectile.y, projectile.z];
    for (const part of vehicleHullParts(v)) {
      const nearest = nearestHullPoint(part, point);
      if (Math.hypot(nearest[0] - point[0], nearest[1] - point[1], nearest[2] - point[2]) <= g.proximity) {
        projectile.directVehicleId = v.id;
        projectile.directPoint = nearest;
        this.explode(projectile, ctx);
        return true;
      }
    }
    return false;
  }

  /** Launch one bank-then-burst seed pod from the DANDELION. */
  launchSeed(player, ctx, dir) {
    if (!this._hasRoom()) return null;
    const launch = seedLaunch({
      x: player.eyeX ?? player.x, y: player.eyeY, z: player.eyeZ ?? player.z, dir,
    });
    const id = `s${this._nextId++}`;
    const projectile = {
      ...launch,
      id,
      ownerId: String(player.id),
      owner: player,
      launchedAt: ctx.now,
      armedAt: ctx.now + SEED_RULES.armMs,
      explodeAt: ctx.now + SEED_RULES.fuseMs,
      directVictim: null,
      vehicleId: player.vehicleId ?? null,
    };
    projectile.hullProbe = { ignoreId: projectile.vehicleId, hull: null };
    projectile.raycast = hullRaycast(ctx, projectile.hullProbe);
    this._configureChaos(projectile);
    // Chaos 1 "Extra seed" bursts one more seedlet; Chaos 2 "Wide burst"
    // widens every seedlet's blast (stored for the burst's children).
    projectile.seedletCount = SEED_RULES.seedletCount + (projectile.chaosLevel >= 1 ? 1 : 0);
    projectile.seedletBlastRules = seedletBlastRules(projectile.chaosLevel >= 2);
    this.active.set(id, projectile);
    ctx.pushEvent(Object.assign(evProjectileLaunch(
      player.id, id, 'seed', [projectile.x, projectile.y, projectile.z],
      [projectile.vx, projectile.vy, projectile.vz], SEED_RULES.fuseMs, projectile.bouncesLeft,
    ), { arm: SEED_RULES.armMs, chaos: projectile.chaosLevel || 0, seedlets: projectile.seedletCount }));
    return projectile;
  }

  /**
   * A SUDSBLASTER bubble leaves the wand ring below the shooter's eye along the
   * spread-sampled `dir`, sized by the release `charge01`. Each owner keeps at most
   * `maxPerOwner` live bubbles (the oldest airbursts); a full room evicts the owner's
   * oldest bubble and only refuses (null) when the owner has none to evict. A twin
   * is a secondary launch: it stays out of the paid-launch reserve and never evicts.
   * Chaos 1 "Double bubble" blows a free, never-adopted `twin` off to one side.
   */
  launchBubble(player, ctx, dir, charge01 = 0, twin = false) {
    const now = ctx.now;
    let owned = 0, oldest = null;
    for (const other of this.active.values()) {
      if (other.type !== 'bubble' || other.child || other.owner !== player || other.explodeAt <= now) continue;
      owned++;
      if (!oldest || other.launchedAt < oldest.launchedAt) oldest = other;
    }
    if (!this._hasRoom(twin)) {
      // Only the paid primary may evict: a free twin must never pop the shot it rides with.
      if (twin || !oldest) return null;
      this.explode(oldest, ctx);
      if (!this._hasRoom()) return null;
      owned--;
      oldest = null;
      for (const other of this.active.values()) {
        if (other.type !== 'bubble' || other.child || other.owner !== player || other.explodeAt <= now) continue;
        if (!oldest || other.launchedAt < oldest.launchedAt) oldest = other;
      }
    }
    if (owned >= BUBBLE_RULES.maxPerOwner && oldest) oldest.explodeAt = now;
    const charge = Math.max(0, Math.min(1, Number.isFinite(charge01) ? charge01 : 0));
    const hullProbe = { ignoreId: player.vehicleId ?? null, hull: null }, raycast = hullRaycast(ctx, hullProbe);
    const launch = bubbleLaunch({ x: player.eyeX ?? player.x, y: player.eyeY, z: player.eyeZ ?? player.z,
      dir, charge01: charge, raycast });
    const id = `u${this._nextId++}`;
    const projectile = {
      ...launch,
      id,
      type: 'bubble',
      ownerId: String(player.id),
      owner: player,
      launchedAt: now,
      explodeAt: now + (launch.blocked ? 0 : launch.lifetimeMs),
      stuck: false,
      mount: null,
      hit: null,
      directVictim: null,
      twin: !!twin,
      proximity: bubbleProfile(charge).proximity,
      bulletHits: 0,
      blastRules: bubbleBlastRules(bubbleProfile(charge)),
      raycast,
      hullProbe,
    };
    this._configureChaos(projectile);
    this.active.set(id, projectile);
    ctx.pushEvent(Object.assign(evProjectileLaunch(
      player.id,
      id,
      'bubble',
      [projectile.x, projectile.y, projectile.z],
      [projectile.vx, projectile.vy, projectile.vz],
      launch.lifetimeMs,
    ), { chaos: projectile.chaosLevel || 0, charge: Math.round(charge * 1000) / 1000, ...(twin ? { twin: 1 } : {}) }));
    if (!twin && (projectile.chaosLevel || 0) >= 1) {
      const angle = ((player.shotSeq | 0) % 2 ? 1 : -1) * BUBBLE_RULES.twin.yawRad;
      this.launchBubble(player, ctx, {
        x: dir.x * Math.cos(angle) - dir.z * Math.sin(angle), y: dir.y,
        z: dir.x * Math.sin(angle) + dir.z * Math.cos(angle),
      }, charge, true);
    }
    return projectile;
  }

  /** A bolt leaves the coil from the shooter's eye along the spread-sampled `dir`. */
  launchBolt(player, ctx, dir, charge01 = 1, satellite = false, { weaponKey = WEAPONS.longarc.id, secondary = false } = {}) {
    if (!this._hasRoom(satellite || secondary)) return null;
    const launch = boltLaunch({ x: player.eyeX ?? player.x, y: player.eyeY, z: player.eyeZ ?? player.z, dir });
    const id = `b${this._nextId++}`;
    const projectile = {
      id,
      type: 'bolt',
      weaponKey,
      ownerId: String(player.id),
      owner: player,
      x: launch.x, y: launch.y, z: launch.z,
      vx: launch.vx, vy: launch.vy, vz: launch.vz,
      charge01: Math.max(0, Math.min(1, Number.isFinite(charge01) ? charge01 : 1)),
      bouncesLeft: launch.bouncesLeft,
      launchedAt: ctx.now,
      explodeAt: ctx.now + BOLT_RULES.lifetimeMs,
      hit: null,
      bounced: null,
      // Accumulated path length includes every reflection for damage falloff.
      traveled: 0,
      // A passenger's own hull never stops the bolt it fires.
      vehicleId: player.vehicleId ?? null,
      raycast: (ox, oy, oz, dx, dy, dz, max) => {
        const hit = raycastVoxels(raySolid(ctx), ox, oy, oz, dx, dy, dz, max);
        projectile.voxelCast = { hit, o: [ox, oy, oz], d: [dx, dy, dz] };
        return hit;
      },
    };
    this._configureChaos(projectile);
    this.active.set(id, projectile);
    ctx.pushEvent(Object.assign(evProjectileLaunch(
      player.id,
      id,
      'bolt',
      [projectile.x, projectile.y, projectile.z],
      [projectile.vx, projectile.vy, projectile.vz],
      BOLT_RULES.lifetimeMs,
      projectile.bouncesLeft,
    ), { chaos: projectile.chaosLevel || 0 }));
    if (!satellite && chaosLevel(player, 'longarc') >= 2 && player.def.id === 'longarc') {
      for (const angle of [-0.18, 0.18]) this.launchBolt(player, ctx, {
        x: dir.x * Math.cos(angle) - dir.z * Math.sin(angle), y: dir.y,
        z: dir.x * Math.sin(angle) + dir.z * Math.cos(angle),
      }, charge01, true, { weaponKey });
    }
    return projectile;
  }

  /**
   * A RIPTIDE disc leaves the spindle from the shooter's eye along the spread-sampled
   * `dir`. Its rules (out leg, pierce) are frozen from the owner's Chaos ladder.
   */
  launchGlaive(player, ctx, dir) {
    if (!this._hasRoom()) return null;
    const rules = glaiveDef(player).glaive;
    const launch = glaiveLaunch({ x: player.eyeX ?? player.x, y: player.eyeY, z: player.eyeZ ?? player.z, dir, now: ctx.now, rules });
    const id = `d${this._nextId++}`;
    const projectile = {
      ...launch,
      id,
      ownerId: String(player.id),
      owner: player,
      rules,
      explodeAt: launch.expiresAt,
      hit: null,
      bounced: null,
      traveled: 0,
      // One cut per victim per leg; `lastHitAt` feeds the leg gap and the bots.
      hitOut: new Set(),
      hitBack: new Set(),
      lastHitAt: new Map(),
      lastOutHitAt: -Infinity,
      hullProbe: { ignoreId: player.vehicleId ?? null, hull: null },
    };
    projectile.raycast = hullRaycast(ctx, projectile.hullProbe);
    this._configureChaos(projectile);
    this.active.set(id, projectile);
    ctx.pushEvent(Object.assign(evProjectileLaunch(
      player.id,
      id,
      'glaive',
      [projectile.x, projectile.y, projectile.z],
      [projectile.vx, projectile.vy, projectile.vz],
      rules.lifetimeMs,
      projectile.bouncesLeft,
    ), { chaos: projectile.chaosLevel || 0, phase: 'out', flip: rules.outMs }));
    return projectile;
  }

  _configureChaos(projectile) {
    if (projectile.child) return;
    const p = projectile.owner;
    projectile.chaosLevel = chaosLevel(p, projectile.type === 'bolt' ? 'longarc' : projectile.type === 'seed' ? 'mgl' : projectile.type);
    if (projectile.type === 'bolt' && p?.chaosUpgrades && (projectile.chaosLevel > 0 || p.def.id !== 'longarc')) {
      projectile.chaosLevel = Math.max(1, projectile.chaosLevel);
      projectile.bouncesLeft = 8;
    }
    projectile.chaosHoming = (projectile.type === 'rocket' && (projectile.chaosLevel >= 2
      || chaosLevel(p, 'smg') >= 3 && p.def.id === 'smg'
      || chaosLevel(p, 'lmg') >= 3 && p.def.id === 'lmg'));
    if (projectile.chaosHoming) projectile.chaosLevel = Math.max(1, projectile.chaosLevel);
  }

  _home(projectile, dt, ctx) {
    const speed = Math.hypot(projectile.vx, projectile.vy, projectile.vz);
    if (speed < 0.1) return;
    const candidates = this._homingCandidates;
    candidates.length = 0;
    for (const v of ctx.entities.values()) {
      if (v === projectile.owner || v.state !== 'alive' || !ctx.canDamage(projectile.owner, v)) continue;
      const dx = v.x - projectile.x, dy = homingHeight(v) - projectile.y, dz = v.z - projectile.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < 0.01 || d2 >= 42 * 42) continue;
      const d = Math.sqrt(d2);
      if ((dx * projectile.vx + dy * projectile.vy + dz * projectile.vz) / (d * speed) < 0.15) continue;
      candidates.push({ v, dx, dy, dz, d });
    }
    // The nearest visible candidate wins. Near-first traversal avoids raycasting
    // every progressively closer enemy; stable sorting preserves distance ties.
    candidates.sort((a, b) => a.d - b.d);
    for (const { v, dx, dy, dz, d } of candidates) {
      if (!visibleTo(ctx, [projectile.x, projectile.y, projectile.z], [v.x, homingHeight(v), v.z])) continue;
      const t = Math.min(1, Math.max(0, dt) * 5);
      const x = projectile.vx / speed * (1 - t) + dx / d * t;
      const y = projectile.vy / speed * (1 - t) + dy / d * t;
      const z = projectile.vz / speed * (1 - t) + dz / d * t;
      const scale = speed / (Math.hypot(x, y, z) || 1);
      projectile.vx = x * scale; projectile.vy = y * scale; projectile.vz = z * scale;
      break;
    }
    candidates.length = 0;
  }

  _pull(projectile, dt, ctx) {
    for (const v of ctx.entities.values()) {
      if (v === projectile.owner || v.state !== 'alive' || !ctx.canDamage(projectile.owner, v)) continue;
      const dx = projectile.x - v.x, dy = projectile.y - (v.y + 1), dz = projectile.z - v.z;
      const distance = Math.hypot(dx, dy, dz);
      if (distance < 0.5 || distance > 9 || !visibleTo(ctx, [projectile.x, projectile.y, projectile.z], [v.x, v.y + 1, v.z])) continue;
      const force = Math.min(0.05, Math.max(0, dt)) * 32 / distance;
      v.vx += dx * force; v.vy += Math.max(0.15, dy) * force; v.vz += dz * force;
      markLaunched(v);
    }
  }

  _scatter(source, count, ctx) {
    if (source.type === 'bubble') return this._foamParty(source, ctx);
    const type = source.type === 'rocket' ? 'frag' : source.type;
    for (let i = 0; i < count && this._hasRoom(true); i++) {
      const angle = i / count * Math.PI * 2;
      const id = `g${this._nextId++}`;
      const child = { ...source, id, type, child: true, stuck: false,
        hitSolid: false, directVictim: null, chained: false,
        x: source.x, y: source.y + 0.2, z: source.z,
        vx: Math.cos(angle) * (count > 6 ? 10 : 7), vy: 8 + i % 3, vz: Math.sin(angle) * (count > 6 ? 10 : 7),
        launchedAt: ctx.now, explodeAt: ctx.now + (type === 'frag' ? 1500 : 700) + i * 65,
        chaosHoming: false,
        isSolid: grenadeSolid(ctx),
      };
      this.active.set(id, child);
      ctx.pushEvent(Object.assign(evProjectileLaunch(child.ownerId, id, type,
        [child.x, child.y, child.z], [child.vx, child.vy, child.vz], child.explodeAt - ctx.now),
        { chaos: child.chaosLevel, child: true }));
    }
  }

  /** Chaos 3 "Foam party": a non-child pop scatters mini bubbles that never scatter again. */
  _foamParty(source, ctx) {
    const foam = BUBBLE_RULES.foam;
    const prof = bubbleProfile(0, true);
    for (let i = 0; i < foam.count && this._hasRoom(true); i++) {
      const angle = i / foam.count * Math.PI * 2;
      const id = `u${this._nextId++}`;
      const child = { ...source, id, type: 'bubble', child: true, twin: false, stuck: false,
        mount: null, hit: null, directVictim: null, chained: false, proximity: 0, bulletHits: 0,
        x: source.x, y: source.y + 0.1, z: source.z,
        vx: Math.cos(angle) * foam.speed, vy: foam.up, vz: Math.sin(angle) * foam.speed,
        drag: prof.drag, rise: prof.rise, radius: prof.radius, charge: 0,
        lifetimeMs: prof.lifetimeMs, blocked: false,
        launchedAt: ctx.now, explodeAt: ctx.now + foam.lifetimeMs + i * foam.stepMs,
        chaosHoming: false,
        blastRules: bubbleBlastRules(prof),
      };
      this.active.set(id, child);
      ctx.pushEvent(Object.assign(evProjectileLaunch(child.ownerId, id, 'bubble',
        [child.x, child.y, child.z], [child.vx, child.vy, child.vz], child.explodeAt - ctx.now),
      { chaos: child.chaosLevel || 0, child: true, charge: 0 }));
    }
  }

  chaosBlast(owner, origin, type, radius, damage, knockback, ctx, weaponKey = null) {
    const id = `c${this._nextId++}`;
    const projectile = { id, type, owner, ownerId: String(owner.id),
      x: origin[0], y: origin[1], z: origin[2], child: true,
      blastRules: { ...PROJECTILE_RULES[type], damageRadius: radius, damage,
        knockback, terrainRadius: 0, selfDamage: 0, selfKnockback: 0 } };
    if (weaponKey) projectile.weaponKey = weaponKey;
    this.active.set(id, projectile);
    return this.explode(projectile, ctx);
  }

  explode(projectile, ctx) {
    if (projectile.type === 'bolt') return this._fizzleBolt(projectile, ctx);
    if (projectile.type === 'glaive') return this._endGlaive(projectile, ctx, 'expire');
    // A seed carrier never blasts: fuse, chain or expiry all burst it instead.
    if (projectile.type === 'seed' && !projectile.child) return this._burstSeed(projectile, ctx);
    if (!this.active.delete(projectile.id)) return false;
    const baseRules = PROJECTILE_RULES[projectile.type] || PROJECTILE_RULES.frag;
    const level = projectile.chaosLevel || 0;
    const giant = projectile.type === 'rocket' && level >= 1;
    const radiusScale = giant ? 1.8 : projectile.type === 'limpet' && level >= 3 ? 1.3 : projectile.child && level >= 3 ? 1.3 : 1;
    const rules = projectile.blastRules || { ...baseRules,
      damageRadius: baseRules.damageRadius * radiusScale,
      knockbackRadius: (baseRules.knockbackRadius ?? baseRules.damageRadius) * radiusScale,
      damage: baseRules.damage * (projectile.type === 'limpet' && level >= 3 ? 1.3 : 1),
      terrainRadius: Math.min(7, baseRules.terrainRadius * (giant ? 1.7 : level >= 3 ? 1.4 : 1)),
      selfKnockback: projectile.type === 'pulse' && level >= 2 ? 64 : baseRules.selfKnockback,
      knockback: projectile.type === 'pulse' && level >= 2 ? 64 : baseRules.knockback * (level >= 3 ? 1.8 : 1),
    };
    const origin = [projectile.x, projectile.y, projectile.z];
    const owner = projectile.owner || ctx.entities.get(projectile.ownerId) || null;
    const ownerId = owner?.id == null ? projectile.ownerId : String(owner.id);
    const explodeEvent = evProjectileExplode(
      ownerId,
      projectile.id,
      projectile.eventType || projectile.type,
      origin,
      rules.damageRadius,
    );
    if (projectile.vehicleWeapon) explodeEvent.vehicleWeapon = projectile.vehicleWeapon;
    ctx.pushEvent(explodeEvent);
    if (typeof ctx.canAffectWorld === 'function' && !ctx.canAffectWorld()) return true;
    if (projectile.type === 'smoke') {
      this.smoke.deploy(projectile, ctx);
      return true;
    }
    if (projectile.type === 'molotov') {
      this.fire.ignite(projectile, ctx);
      return true;
    }
    // A settled motion sensor becomes the Conquest recon system's (no blast).
    if (projectile.type === 'sensor') {
      ctx.deploySensor?.(projectile);
      return true;
    }
    // A shot or chained AT MINE still lands its belly charge on a hull standing over it.
    if (projectile.type === 'atmine' && !projectile.directVehicleId) this._atMineHull(projectile, ctx);
    if (projectile.clearedBy != null) ctx.mineCleared?.(projectile, projectile.clearedBy);
    const hitVictims = new Set();
    this._damagePlayers(owner, origin, rules, projectile, ctx, hitVictims);
    if (ctx.grenadeDamage !== false || projectile.type === 'rocket' || projectile.type === 'seed') {
      // Hull classes come from the weapon (vehicle rounds), the Conquest rocket
      // profile, or the blast type; the zone follows the blast or impact point.
      const splashCls = projectile.hullCls ?? rules.splashCls ?? HULL_BLAST_CLASSES[projectile.type] ?? 'explosive';
      const directCls = projectile.hullCls ?? rules.cls ?? splashCls;
      const splash = projectile.hullSplash ?? rules.damage;
      // Per-airframe hull damage (the STINGER) applies to the fused hull only.
      const directHull = projectile.hullDamageByType && projectile.directVehicleId
        ? ctx.vehicles?.vehicles?.get?.(projectile.directVehicleId) : null;
      const direct = projectile.hullDamageByType ? (directHull ? projectile.hullDamageByType[directHull.type] ?? 0 : 0)
        : projectile.hullDirect ?? rules.directDamage;
      if (splash > 0) ctx.vehicles?.explosion(origin, rules.damageRadius, splash, owner, { cls: splashCls });
      if (projectile.directVehicleId && Number.isFinite(direct) && direct > 0) {
        ctx.vehicles?.damage(projectile.directVehicleId, direct, owner, { cls: directCls, point: projectile.directPoint ?? origin,
          dir: projectile.directDir ?? null, weapon: projectile.weaponKey ?? projectile.type });
      }
    }
    if (ctx.grenadeDamage !== false || projectile.type === 'rocket' || projectile.type === 'seed'
      || projectile.type === 'pulse' || projectile.type === 'bubble') {
      suppressExplosion(owner, origin, rules.damageRadius, hitVictims, ctx);
    }
    if (rules.terrainRadius > 0) this._destroyTerrain(origin, rules, ctx, owner?.id ?? null);
    ctx.onBlast?.(origin, { key: projectile.weaponKey || projectile.type, radius: rules.damageRadius, ownerId: ownerId ?? null,
      ...(projectile.salvo != null ? { salvo: projectile.salvo } : {}) });
    // A burning blast (the jet's bomb) lights its crater and rim once the
    // crater is dug; burn damage and kills carry the weapon's kill key.
    if (rules.burn) {
      this.fire.ignite({ id: projectile.id, x: origin[0], y: origin[1], z: origin[2], ownerId, owner, chaosLevel: 0 }, ctx,
        { ...rules.burn, key: projectile.weaponKey ?? projectile.type });
    }
    this._chainDetonate(projectile, origin, rules, ctx);
    if (!projectile.child) {
      const count = projectile.type === 'frag' && level >= 1 ? (level >= 2 ? 12 : 6)
        : projectile.type === 'rocket' && level >= 3 ? 6
        : projectile.type === 'pulse' && level >= 3 ? 8
        : projectile.type === 'bubble' && level >= 3 ? BUBBLE_RULES.foam.count : 0;
      if (count) this._scatter(projectile, count, ctx);
    }
    return true;
  }

  _damagePlayers(owner, origin, rules, projectile, ctx, hitVictims = new Set()) {
    const damageEnabled = ctx.grenadeDamage !== false || projectile.type === 'rocket'
      || projectile.type === 'seed' || projectile.type === 'bubble';
    if (!damageEnabled && projectile.type !== 'pulse') return;
    // Damage rules key on the blast type; kill credit goes to the source weapon.
    const weaponKey = projectile.weaponKey || projectile.type;
    for (const victim of (ctx.targets || ctx.entities).values()) {
      if (occupantShielded(victim) || victim.state !== 'alive') continue;
      if (Number.isFinite(victim.spawnProtectedUntil) &&
          victim.spawnProtectedUntil > ctx.now) continue;
      const isSelf = !!owner && victim.id === owner.id;
      if (!isSelf && !ctx.canDamage(owner, victim)) continue;
      // Exposed crew are a crouched body in their seat: centre, share and no shove.
      const seated = !!victim.vehicleId;
      const target = occupantBodyCenter(victim);
      const dx = target[0] - origin[0];
      const dy = target[1] - origin[1];
      const dz = target[2] - origin[2];
      const distance = Math.hypot(dx, dy, dz);
      const direct = projectile.directVictim === victim;
      if (!direct && (distance >= rules.damageRadius || !visibleTo(ctx, origin, target))) continue;
      const falloff = direct
        ? 1
        : Math.pow(1 - distance / rules.damageRadius, rules.damageFalloffExponent ?? 1.22);
      let damage = rules.damage * falloff * (projectile.infantrySplashScale ?? 1);
      if (direct && Number.isFinite(rules.directDamage)) damage += rules.directDamage;
      damage *= occupantDamageScale(victim);
      // Soaked by an earlier bubble: this pop lands harder.
      if (projectile.type === 'bubble' && !isSelf && victim.soakedUntil > ctx.now) damage *= BUBBLE_RULES.soakedDamageMult;
      // NPC rockets retain the real flight/blast/terrain simulation, with a
      // readable profile-damage attack instead of the player rocket's lethal impact.
      if (Number.isFinite(owner?.npcRocketDamage) && projectile.type === 'rocket') damage = owner.npcRocketDamage * falloff;
      damage = Math.round(damage * (isSelf ? rules.selfDamage : 1) * 10) / 10;
      let lethal = false;
      if (damageEnabled && damage > 0) {
        hitVictims.add(victim);
        damage = combatDamage(damage);
        lethal = victim.takeDamage(damage, false, owner, projectile.type);
        const hit = evHit(owner?.id || '', victim.id, damage, false, target, victim.lastDamage);
        // A blast comes from where it went off, not from whoever threw it.
        hit.from = hitFrom(origin[0], origin[2]);
        // `soak` lets the victim's client predict the bubble slow instead of rubber-banding.
        if (projectile.type === 'bubble' && rules.concussMs > 0 && !isSelf) hit.soak = Math.round(rules.concussMs);
        ctx.pushEvent(hit);
      }
      const strength = victim.objective || seated ? 0 : isSelf && Number.isFinite(rules.selfKnockback)
        ? rules.selfKnockback
        : rules.knockback;
      // Pressure falls off more gently than damage for displacement-focused blasts.
      const pressure = direct ? 1 : Math.pow(Math.max(0, 1 - distance / (rules.knockbackRadius ?? rules.damageRadius)),
        rules.knockbackFalloff ?? 1.22);
      const impulse = Math.max(0, strength * pressure);
      const invDistance = distance > 0.01 ? 1 / distance : 0;
      // A grounded acceleration step or an in-progress vault must not swallow the launch.
      if (impulse > 0) markLaunched(victim);
      victim.vx += dx * invDistance * impulse;
      victim.vy += Math.max(0.8, dy * invDistance + 0.35) * impulse;
      victim.vz += dz * invDistance * impulse;
      if (projectile.type === 'pulse' && projectile.chaosLevel >= 2 && impulse > 0) victim.vy = Math.max(victim.vy, impulse);
      // Bubble pops soak only victims they actually damaged (always paired with `evHit.soak`).
      if (rules.concussMs > 0 && !isSelf && (projectile.type !== 'bubble' || hitVictims.has(victim))) {
        victim.concussedUntil = Math.max(victim.concussedUntil || 0, ctx.now + rules.concussMs);
        if (projectile.type === 'bubble') victim.soakedUntil = Math.max(victim.soakedUntil || 0, ctx.now + rules.concussMs);
        // The ambient blast pass provides bounded panic for uninjured targets.
        // Injured targets already receive panic through takeDamage.
      }
      if (lethal) ctx.killPlayer(victim, owner, weaponKey, false, null);
    }
  }

  _destroyTerrain(origin, rules, ctx, cause = null) {
    const { sx: SX, sy: SY, sz: SZ } = worldDimensions(ctx);
    const radius = rules.terrainRadius;
    const radiusSquared = radius * radius;
    const candidates = [];
    // Fine-damage maps: cells the blast leaves standing may still lose sub-voxels.
    const fine = ctx.fineDamage === true;
    const fringe = [];
    const solidAt = raySolid(ctx);
    const minX = Math.max(0, Math.floor(origin[0] - radius));
    const maxX = Math.min(SX - 1, Math.ceil(origin[0] + radius));
    const minY = Math.max(1, Math.floor(origin[1] - radius));
    const maxY = Math.min(SY - 1, Math.ceil(origin[1] + radius));
    const minZ = Math.max(0, Math.floor(origin[2] - radius));
    const maxZ = Math.min(SZ - 1, Math.ceil(origin[2] + radius));
    for (let y = minY; y <= maxY; y++) {
      for (let z = minZ; z <= maxZ; z++) {
        for (let x = minX; x <= maxX; x++) {
          const dx = x + 0.5 - origin[0], dy = y + 0.5 - origin[1], dz = z + 0.5 - origin[2];
          // Reject the bounding cube's corners before touching world storage.
          // Keep the original distance calculation for ordering and damage.
          if (dx * dx + dy * dy + dz * dz > radiusSquared + 1e-9) continue;
          const type = ctx.getBlock(x, y, z);
          const resistance = GRENADE_RESISTANCE[type];
          // A hard coarse cell may still hold softer sub-voxels.
          const hard = !Number.isFinite(resistance);
          if (hard && (!fine || type === AIR)) continue;
          const distance = Math.hypot(dx, dy, dz);
          if (distance > radius) continue;
          const power = rules.terrainPower * Math.pow(Math.max(0, 1 - distance / radius), 0.58);
          if (!hard && power >= resistance) candidates.push({ x, y, z, distance });
          else if (fine) fringe.push({ x, y, z, distance });
        }
      }
    }
    candidates.sort((left, right) => left.distance - right.distance);
    // The blast reaches a cell when no other stands on the way to its centre.
    const reaches = (block) => {
      const hit = raycastVoxels(
        solidAt,
        origin[0], origin[1], origin[2],
        block.x + 0.5 - origin[0], block.y + 0.5 - origin[1], block.z + 0.5 - origin[2],
        block.distance + 0.2,
      );
      return !hit || (hit.x === block.x && hit.y === block.y && hit.z === block.z);
    };
    let destroyed = 0;
    for (const block of candidates) {
      if (destroyed >= rules.maxDestroyedBlocks) break;
      if (!reaches(block)) continue;
      if (ctx.destroyBlock(block.x, block.y, block.z, cause)) destroyed++;
    }
    if (fringe.length) carveBlastFringe(fringe, origin, rules, cause, ctx, reaches);
  }

  /** Any other live explosive inside the blast (with line of sight) goes off next tick. */
  _chainDetonate(source, origin, rules, ctx) {
    const reach = rules.damageRadius * CHAIN_REACH;
    for (const other of this.active.values()) {
      if (other === source || other.type === 'bolt' || other.type === 'glaive' || other.explodeAt <= ctx.now) continue;
      // A bubble stream (and its Double-bubble twin) never pops its own siblings.
      if (other.type === 'bubble' && source.type === 'bubble' && other.ownerId === source.ownerId) continue;
      // Rounds of one scripted salvo (a map event's bomber run or barrage) never set each other off in the air.
      if (other.salvo != null && other.salvo === source.salvo) continue;
      const distance = Math.hypot(other.x - origin[0], other.y - origin[1], other.z - origin[2]);
      if (distance > reach) continue;
      if (!visibleTo(ctx, origin, [other.x, other.y, other.z])) continue;
      other.explodeAt = ctx.now;
      other.chained = true;
      // A mine set off by a blast was cleared by that blast's owner; a chain of mines keeps the first clearer.
      if (isMine(other)) other.clearedBy = isMine(source) ? source.clearedBy : source.ownerId;
    }
  }
}
