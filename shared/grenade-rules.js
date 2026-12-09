import { placeClaymore } from './claymore-rules.js';
import { placeAtMine } from './at-mine-rules.js';
import { raycastVoxels } from './raycast.js';
import { RECON_GADGET_RULES, placeBeacon } from './recon-gadgets.js';
import { molotovFireProfile } from './molotov-rules.js';
import { smokeProfile } from './smoke-rules.js';
/**
 * Shared client/server contract for the throwable roster: six throwable types with
 * one inventory, one ready-grenade pouch model (remembered power steps plus a cook
 * measured from the pin pull), and one physics integrator.
 *
 * - `frag`    M-4 FRAG         timed fuse that starts at the pin pull (cookable), bounces.
 * - `limpet`  CLAYMORE         mounts on a nearby wall and detonates when its laser is
 *                              crossed; it never flies or sticks to players.
 * - `pulse`   PULSE SHOCK      detonates on impact; light damage, huge knockback, and a
 *                              concussion that slows and panics whoever it lands on.
 * - `molotov` MOLOTOV COCKTAIL shatters on impact and leaves a persistent ground fire.
 * - `smoke`   M-18 SMOKE       timed fuse, then an optical cloud that blocks sight only.
 * - `atmine`  AT MINE          Conquest Engineer kit only (perLife 0 elsewhere): laid on the
 *                              floor, detonates under an enemy ground hull
 *                              (shared/at-mine-rules.js). Appended, so older slots keep their index.
 * - `beacon`  SPAWN BEACON     Conquest Recon gadget 0 (kit only): laid on the floor like the AT
 *                              MINE; its squad deploys on it (shared/recon-gadgets.js).
 * - `sensor`  MOTION SENSOR    Conquest Recon gadget 1 (kit only): thrown, settles after its fuse
 *                              and reveals moving enemies nearby to its team. Appended as well.
 */
export const GRENADE_TYPE_IDS = Object.freeze(['frag', 'limpet', 'pulse', 'molotov', 'smoke', 'atmine', 'beacon', 'sensor']);

/** Hold time (ms) that reaches full throw strength. Cooking continues beyond it. */
export const GRENADE_CHARGE_MS = 1200;
export const GRENADE_MIN_THROW_SPEED = 18;
export const GRENADE_MAX_THROW_SPEED = 36;
export const GRENADE_MIN_LIFT = 2.1;
export const GRENADE_MAX_LIFT = 3.5;
/** A cooked fuse never gets shorter than this once the grenade leaves the hand. */
export const GRENADE_MIN_AIR_MS = 180;

/** Release within this window is a quick throw at the type's remembered power. */
export const GRENADE_TAP_MS = 170;
/** The pin pulls this long into a hold; cooking starts here (throwable-hands arm time). */
export const GRENADE_PIN_MS = 240;
/** Holding the pouch key this long opens the pouch radial instead of stepping it. */
export const GRENADE_POUCH_HOLD_MS = 200;
/** Throw power steps (charge 0..1), stepped by the wheel and remembered per type. */
export const GRENADE_POWER_STEPS = Object.freeze([0.2, 0.4, 0.6, 0.8, 1.0]);
export const GRENADE_DEFAULT_POWER_INDEX = 2;
/** Authority minimum interval between two throws from one player. */
export const GRENADE_THROW_COOLDOWN_MS = 450;
/**
 * Client-only margin on top of the authority cooldown. The server measures it between
 * its own tick times, so jitter and tick quantization can shrink the gap it sees; the
 * client waits this much longer so it never predicts a throw the server would drop.
 */
export const GRENADE_THROW_COOLDOWN_CLIENT_SLACK_MS = 100;
/** HUD grouping, and the auto-ready fallback when the current type runs out. */
export const GRENADE_ROLES = Object.freeze({
  frag: 'lethal', molotov: 'lethal', pulse: 'tactical', smoke: 'tactical', limpet: 'gadget', atmine: 'gadget',
  beacon: 'gadget', sensor: 'tactical',
});

const FRAG_PHYSICS = Object.freeze({
  gravity: 18,
  bounce: 0.46,
  floorFriction: 0.82,
  wallDamping: 0.88,
  radius: 0.16,
});

export const GRENADE_TYPES = Object.freeze({
  smoke: Object.freeze({
    id: 'smoke', name: 'M-18 SMOKE', short: 'SMK', perLife: 1,
    fuseMs: 1800, cook: false, impact: false,
    damage: 0, damageRadius: 4, selfDamage: 0, knockback: 0,
    terrainRadius: 0, terrainPower: 0, maxDestroyedBlocks: 0,
    concussMs: 0, concussPanic: 0, color: '#c7d9db',
    physics: Object.freeze({ ...FRAG_PHYSICS, bounce: 0.24, floorFriction: 0.65 }),
  }),
  frag: Object.freeze({
    id: 'frag',
    name: 'M-4 FRAG',
    short: 'FRAG',
    perLife: 2,
    fuseMs: 5000,
    cook: true,
    impact: false,
    damage: 175,
    damageRadius: 7.5,
    selfDamage: 0.72,
    knockback: 8.5,
    terrainRadius: 3.9,
    terrainPower: 165,
    maxDestroyedBlocks: 130,
    concussMs: 0,
    concussPanic: 0,
    color: '#ffb347',
    physics: FRAG_PHYSICS,
  }),
  limpet: Object.freeze({
    id: 'limpet',
    name: 'CLAYMORE',
    short: 'CLAY',
    perLife: 1,
    wallMine: true,
    fuseMs: 0,
    cook: false,
    impact: false,
    damage: 175,
    damageRadius: 5.0,
    selfDamage: 0.72,
    knockback: 9.5,
    terrainRadius: 4.6,
    terrainPower: 200,
    maxDestroyedBlocks: 160,
    concussMs: 0,
    concussPanic: 0,
    color: '#ff5a3c',
    physics: Object.freeze({
      gravity: 16,
      bounce: 0,
      floorFriction: 0,
      wallDamping: 0,
      radius: 0.14,
    }),
  }),
  pulse: Object.freeze({
    id: 'pulse',
    name: 'PULSE SHOCK',
    short: 'PLS',
    perLife: 2,
    fuseMs: 1800,
    cook: false,
    impact: true,
    damage: 50,
    damageRadius: 7.2,
    selfDamage: 0.5,
    knockback: 42,
    selfKnockback: 48,
    knockbackFalloff: 0.65,
    terrainRadius: 0,
    terrainPower: 0,
    maxDestroyedBlocks: 0,
    /** Concussion: movement runs at 60% speed and panic spikes for this long. */
    concussMs: 2000,
    concussPanic: 0.55,
    color: '#59e8ff',
    physics: Object.freeze({
      gravity: 14,
      bounce: 0,
      floorFriction: 0,
      wallDamping: 0,
      radius: 0.15,
    }),
  }),
  molotov: Object.freeze({
    id: 'molotov',
    name: 'MOLOTOV COCKTAIL',
    short: 'MOL',
    perLife: 1,
    /** Flight failsafe; this bottle normally breaks on its first contact. */
    fuseMs: 5000,
    cook: false,
    impact: true,
    damage: 0,
    damageRadius: 3.2,
    selfDamage: 0.72,
    knockback: 0,
    terrainRadius: 0,
    terrainPower: 0,
    maxDestroyedBlocks: 0,
    concussMs: 0,
    concussPanic: 0,
    color: '#ff742b',
    physics: Object.freeze({
      gravity: 18,
      bounce: 0,
      floorFriction: 0,
      wallDamping: 0,
      radius: 0.16,
    }),
  }),
  // Infantry splash of the AT MINE; the belly charge on the hull above it is
  // AT_MINE_RULES.hullDamage. `kitOnly`: never issued per life, so it stays out
  // of the free rosters (Chaos shop, Bastion armory) and only a kit grants it.
  atmine: Object.freeze({
    id: 'atmine',
    name: 'AT MINE',
    short: 'ATM',
    perLife: 0,
    kitOnly: true,
    groundMine: true,
    fuseMs: 0,
    cook: false,
    impact: false,
    damage: 150,
    damageRadius: 5.5,
    selfDamage: 0.72,
    knockback: 10,
    terrainRadius: 3.2,
    terrainPower: 190,
    maxDestroyedBlocks: 120,
    concussMs: 0,
    concussPanic: 0,
    color: '#c9b458',
    physics: Object.freeze({
      gravity: 16,
      bounce: 0,
      floorFriction: 0,
      wallDamping: 0,
      radius: 0.14,
    }),
  }),
  // Conquest Recon gadgets (shared/recon-gadgets.js): the authority hands both to the
  // Conquest recon system instead of blasting them. Kit-only like the AT MINE.
  beacon: Object.freeze({
    id: 'beacon',
    name: 'SPAWN BEACON',
    short: 'BCN',
    perLife: 0,
    kitOnly: true,
    reconGadget: 'beacon',
    fuseMs: 0,
    cook: false,
    impact: false,
    damage: 0,
    damageRadius: 0,
    selfDamage: 0,
    knockback: 0,
    terrainRadius: 0,
    terrainPower: 0,
    maxDestroyedBlocks: 0,
    concussMs: 0,
    concussPanic: 0,
    color: '#7ef29a',
    physics: Object.freeze({ gravity: 16, bounce: 0, floorFriction: 0, wallDamping: 0, radius: 0.14 }),
  }),
  sensor: Object.freeze({
    id: 'sensor',
    name: 'MOTION SENSOR',
    short: 'MSN',
    perLife: 0,
    kitOnly: true,
    reconGadget: 'sensor',
    fuseMs: RECON_GADGET_RULES.sensor.fuseMs,
    cook: false,
    impact: false,
    damage: 0,
    // The landing preview ring shows the sensing reach.
    damageRadius: RECON_GADGET_RULES.sensor.radius,
    selfDamage: 0,
    knockback: 0,
    terrainRadius: 0,
    terrainPower: 0,
    maxDestroyedBlocks: 0,
    concussMs: 0,
    concussPanic: 0,
    color: '#ff4b4b',
    physics: Object.freeze({ ...FRAG_PHYSICS, bounce: 0.22, floorFriction: 0.6 }),
  }),
});

/** Pouch types any roster may offer; kit-only types (the AT MINE) come from a Conquest kit alone. */
export const FREE_GRENADE_TYPE_IDS = Object.freeze(GRENADE_TYPE_IDS.filter(id => !GRENADE_TYPES[id].kitOnly));

export const GRENADE_FUSE_MS = GRENADE_TYPES.frag.fuseMs;

/** Per-type inventory for a fresh life, in `GRENADE_TYPE_IDS` order. */
export function freshGrenadeLoadout() {
  return GRENADE_TYPE_IDS.map((id) => GRENADE_TYPES[id].perLife);
}

export function clampGrenadeCharge(value) {
  const charge = Number(value);
  return Number.isFinite(charge) ? Math.max(0, Math.min(1, charge)) : 0;
}

/** Type index clamped into the roster; anything unreadable is the first type. */
export function clampGrenadeType(value) {
  const index = Number.isFinite(value) ? Math.trunc(value) : 0;
  return Math.max(0, Math.min(GRENADE_TYPE_IDS.length - 1, index));
}

export function grenadeTypeAt(index) {
  return GRENADE_TYPES[GRENADE_TYPE_IDS[clampGrenadeType(index)]];
}

/**
 * Cooked milliseconds already burned off a timed fuse. Non-cookable types always report
 * zero; a cook at or beyond the fuse means the grenade detonates in the hand.
 */
export function clampGrenadeCook(value, type = GRENADE_TYPES.frag) {
  const profile = typeof type === 'string' ? GRENADE_TYPES[type] : type;
  if (!profile || !profile.cook) return 0;
  const cook = Number(value);
  if (!Number.isFinite(cook) || cook <= 0) return 0;
  return Math.min(profile.fuseMs, Math.round(cook));
}

/** Remaining fuse for a cook value; clamps so the grenade always clears the hand. */
export function grenadeFuseAfterCook(cookMs, type = GRENADE_TYPES.frag) {
  const profile = typeof type === 'string' ? GRENADE_TYPES[type] : type;
  if (!profile) return GRENADE_FUSE_MS;
  const cook = clampGrenadeCook(cookMs, profile);
  return Math.max(GRENADE_MIN_AIR_MS, profile.fuseMs - cook);
}

/** Fuse a thrown grenade leaves the hand with: cookable types burn off the cook. */
export function grenadeThrowFuseMs(type, cookMs = 0) {
  return type.cook ? grenadeFuseAfterCook(cookMs, type) : type.fuseMs;
}

/** Cook for a hold of `heldMs`: measured from the pin pull, zero for non-cook types. */
export function grenadeCookFromHold(heldMs, type) {
  const profile = typeof type === 'string' ? GRENADE_TYPES[type] : type;
  if (!profile || !profile.cook) return 0;
  const held = Number(heldMs);
  return Number.isFinite(held) ? Math.max(0, held - GRENADE_PIN_MS) : 0;
}

/** Throw charge for a power step index, clamped into `GRENADE_POWER_STEPS`. */
export function grenadePowerAt(index) {
  const last = GRENADE_POWER_STEPS.length - 1;
  const step = Number.isFinite(index) ? Math.trunc(index) : GRENADE_DEFAULT_POWER_INDEX;
  return GRENADE_POWER_STEPS[Math.max(0, Math.min(last, step))];
}

function stocked(counts, index) {
  return index >= 0 && Number(counts?.[index]) > 0;
}

/**
 * Next type index after `from` (in `dir` order, wrapping) with a count above zero.
 * `from` itself is never returned; -1 when no other type is stocked.
 */
export function nextStockedGrenade(counts, from, dir = 1) {
  const total = GRENADE_TYPE_IDS.length;
  const step = dir < 0 ? -1 : 1;
  // `from` outside the roster (nothing ready): the first stocked slot in `dir` order.
  const inRoster = Number.isInteger(from) && from >= 0 && from < total;
  const start = inRoster ? from : (step > 0 ? -1 : total);
  for (let i = 1; i <= (inRoster ? total - 1 : total); i++) {
    const index = (((start + step * i) % total) + total) % total;
    if (stocked(counts, index)) return index;
  }
  return -1;
}

/**
 * The type the pouch should have ready: `current` while stocked, then the last manual
 * pick `preferred`, then the first stocked type sharing current's role, then the first
 * stocked type in roster order. -1 when the pouch is empty.
 */
export function autoReadyGrenade(counts, current, preferred) {
  if (stocked(counts, current)) return current;
  if (stocked(counts, preferred)) return preferred;
  const role = GRENADE_ROLES[GRENADE_TYPE_IDS[current]];
  if (role) {
    const same = GRENADE_TYPE_IDS.findIndex((id, i) => GRENADE_ROLES[id] === role && stocked(counts, i));
    if (same >= 0) return same;
  }
  return GRENADE_TYPE_IDS.findIndex((_, i) => stocked(counts, i));
}

/** Radius (m) of the area a type affects, for landing-zone previews. */
export function grenadeEffectRadius(typeId, chaosLevel = 0) {
  if (typeId === 'molotov') return molotovFireProfile(chaosLevel).radius;
  if (typeId === 'smoke') return smokeProfile(chaosLevel).radius;
  return (GRENADE_TYPES[typeId] || GRENADE_TYPES.frag).damageRadius;
}

export function grenadeThrowProfile(value) {
  const charge = clampGrenadeCharge(value);
  return Object.freeze({
    charge,
    speed: GRENADE_MIN_THROW_SPEED
      + (GRENADE_MAX_THROW_SPEED - GRENADE_MIN_THROW_SPEED) * charge,
    lift: GRENADE_MIN_LIFT + (GRENADE_MAX_LIFT - GRENADE_MIN_LIFT) * charge,
  });
}

/**
 * The hand reaches further past the eye than a thin part of a shaped cell is
 * thick: a throw released behind one is pulled back in front of it. Whole cells
 * keep their release point.
 */
function releaseInFront(solidAt, eye, launch, radius) {
  const d = [launch.x - eye[0], launch.y - eye[1], launch.z - eye[2]];
  const length = Math.hypot(...d);
  if (!(length > 0)) return;
  const hit = raycastVoxels(solidAt, ...eye, ...d, length + radius);
  if (!hit?.sub) return;
  const keep = Math.max(0, hit.t - radius - 0.02) / length;
  [launch.x, launch.y, launch.z] = eye.map((v, i) => v + d[i] * keep);
}

/**
 * Launch state for a throw: release point in front of the eye plus a velocity that
 * inherits part of the thrower's body velocity. `dir` is the unit look vector.
 * Returns plain numbers so both the server entity and client prediction can copy them.
 * `solidAt` places the gadgets and keeps a release in front of thin shaped parts.
 */
export function grenadeLaunch({ x, y, z, eyeY, vx = 0, vy = 0, vz = 0, dir, charge, type = 'frag', solidAt = null }) {
  if (type === 'limpet') return placeClaymore({ x, eyeY, z, dir }, solidAt);
  if (type === 'atmine') return placeAtMine({ x, eyeY, z, dir }, solidAt);
  if (type === 'beacon') return placeBeacon({ x, eyeY, z, dir }, solidAt);
  const profile = grenadeThrowProfile(charge);
  const d = dir || { x: 0, y: 0, z: -1 };
  const typeId = GRENADE_TYPES[type] ? type : 'frag';
  const launch = {
    type: typeId,
    charge: profile.charge,
    x: x + d.x * 0.48,
    y: eyeY - 0.12 + d.y * 0.38,
    z: z + d.z * 0.48,
    vx: d.x * profile.speed + vx * 0.35,
    vy: d.y * profile.speed + profile.lift + vy * 0.2,
    vz: d.z * profile.speed + vz * 0.35,
  };
  if (solidAt) releaseInFront(solidAt, [x, eyeY, z], launch, GRENADE_TYPES[typeId].physics.radius);
  return launch;
}

function physicsFor(grenade) {
  const profile = grenade && GRENADE_TYPES[grenade.type];
  return profile ? profile.physics : FRAG_PHYSICS;
}

function moveGrenadeAxis(grenade, axis, delta, isSolid, physics) {
  if (!Number.isFinite(delta) || Math.abs(delta) < 1e-8) return false;
  const radius = physics.radius;
  const next = grenade[axis] + delta;
  const x = axis === 'x' ? next + Math.sign(delta) * radius : grenade.x;
  const y = axis === 'y' ? next + Math.sign(delta) * radius : grenade.y;
  const z = axis === 'z' ? next + Math.sign(delta) * radius : grenade.z;
  const blocked = isSolid(x, y, z) || (axis !== 'y' && isSolid(x, y + radius, z));
  if (!blocked) {
    grenade[axis] = next;
    return false;
  }
  // Move up to the surface instead of bouncing early and hovering above it.
  let low = 0, high = 1;
  for (let i = 0; i < 8; i++) {
    const fraction = (low + high) / 2;
    const sample = grenade[axis] + delta * fraction + Math.sign(delta) * radius;
    const sx = axis === 'x' ? sample : grenade.x;
    const sy = axis === 'y' ? sample : grenade.y;
    const sz = axis === 'z' ? sample : grenade.z;
    if (isSolid(sx, sy, sz) || (axis !== 'y' && isSolid(sx, sy + radius, sz))) high = fraction;
    else low = fraction;
  }
  grenade[axis] += delta * low;
  grenade['v' + axis] *= -physics.bounce;
  if (axis !== 'y') grenade['v' + axis] *= physics.wallDamping;
  return true;
}

/**
 * Keep the grenade's underside on the smooth ground (an `isSolid` carrying
 * .groundField) and bounce it along the slope's normal; on gentle ground it
 * comes to rest like on a floor. A flank it ran into from beside (more than
 * three radii under the surface) stops it like a wall. Returns true on contact.
 */
function bounceOnGround(grenade, field, physics, fromX, fromZ) {
  const cx = Math.floor(grenade.x), cz = Math.floor(grenade.z), top = field.topY(cx, cz);
  if (top < 0 || grenade.y < top + 1) return false;
  const surface = field.surfaceY(grenade.x, grenade.z);
  const lift = surface + physics.radius - grenade.y;
  if (!(lift > 1e-6)) return false;
  if (lift > 3 * physics.radius) {
    grenade.x = fromX;
    grenade.z = fromZ;
    grenade.vx *= -physics.bounce * physics.wallDamping;
    grenade.vz *= -physics.bounce * physics.wallDamping;
    return true;
  }
  grenade.y = surface + physics.radius;
  const n = field.normalAt(grenade.x, grenade.z);
  const into = grenade.vx * n.x + grenade.vy * n.y + grenade.vz * n.z;
  if (into < 0) {
    const kick = (1 + physics.bounce) * into;
    grenade.vx -= kick * n.x;
    grenade.vy -= kick * n.y;
    grenade.vz -= kick * n.z;
    grenade.vx *= physics.floorFriction;
    grenade.vz *= physics.floorFriction;
    if (n.y >= 0.7 && Math.hypot(grenade.vx, grenade.vy, grenade.vz) < 0.65) grenade.vx = grenade.vy = grenade.vz = 0;
  }
  return true;
}

/**
 * Advance one grenade `{type?,x,y,z,vx,vy,vz}` by `dt` seconds against `isSolid(x,y,z)`
 * in world coordinates. Mutates and returns the grenade; `hitFloor` reports a floor
 * contact and `hitSolid` any contact at all (impact types read it). An `isSolid`
 * that tests voxels and carries .groundField also bounces it off the smooth ground.
 */
export function stepGrenade(grenade, dt, isSolid) {
  const duration = Number.isFinite(dt) ? Math.max(0, Math.min(0.1, dt)) : 0;
  const physics = physicsFor(grenade);
  grenade.hitFloor = false;
  grenade.hitSolid = false;
  if (grenade.type === 'limpet' || grenade.type === 'atmine' || grenade.type === 'beacon' || grenade.stuck || duration === 0) return grenade;
  // Small swept steps prevent fast throws from skipping thin voxel walls.
  const speed = Math.hypot(grenade.vx, grenade.vy, grenade.vz) + physics.gravity * duration;
  const count = Math.max(1, Math.ceil(Math.max(duration * 120, speed * duration / physics.radius)));
  const step = duration / count;
  const field = isSolid.groundField?.() ?? null;
  for (let i = 0; i < count; i++) {
    grenade.vy -= physics.gravity * step;
    const falling = grenade.vy < 0;
    const fromX = grenade.x, fromZ = grenade.z;
    const hitX = moveGrenadeAxis(grenade, 'x', grenade.vx * step, isSolid, physics);
    const hitZ = moveGrenadeAxis(grenade, 'z', grenade.vz * step, isSolid, physics);
    const hitY = moveGrenadeAxis(grenade, 'y', grenade.vy * step, isSolid, physics);
    if (hitY && falling) {
      grenade.vx *= physics.floorFriction;
      grenade.vz *= physics.floorFriction;
      if (grenade.vy < 0.65) grenade.vy = 0;
      if (Math.hypot(grenade.vx, grenade.vz) < 0.15) grenade.vx = grenade.vz = 0;
    }
    const onGround = field !== null && bounceOnGround(grenade, field, physics, fromX, fromZ);
    grenade.hitFloor ||= (hitY || onGround) && falling;
    grenade.hitSolid ||= hitY || hitX || hitZ || onGround;
    if (grenade.hitSolid && GRENADE_TYPES[grenade.type]?.impact) {
      grenade.vx = grenade.vy = grenade.vz = 0;
      break;
    }
  }
  return grenade;
}

/**
 * Predicted flight path from a launch state until the fuse burns out. Returns
 * `{points:[[x,y,z],...], landing:[x,y,z], rests:boolean, bounces:[[x,y,z],...]}`;
 * `rests` is true when the grenade has effectively stopped before detonating (a settled,
 * readable landing spot). `bounces` marks each new contact the grenade survives.
 * Impact types stop at their first contact, which is where they detonate.
 */
export function predictGrenadePath(launch, isSolid, {
  fuseMs = null,
  stepSeconds = 1 / 40,
  maxPoints = 96,
} = {}) {
  const profile = GRENADE_TYPES[launch.type] || GRENADE_TYPES.frag;
  const horizon = Number.isFinite(fuseMs) ? fuseMs : grenadeThrowFuseMs(profile);
  const grenade = {
    type: profile.id,
    x: launch.x, y: launch.y, z: launch.z,
    vx: launch.vx, vy: launch.vy, vz: launch.vz,
  };
  const points = [[grenade.x, grenade.y, grenade.z]];
  const steps = Math.max(1, Math.ceil((horizon / 1000) / stepSeconds));
  const stride = Math.max(1, Math.ceil(steps / (maxPoints - 1)));
  const bounces = [];
  let contact = false;
  let touching = false;
  for (let i = 1; i <= steps; i++) {
    stepGrenade(grenade, Math.min(stepSeconds, horizon / 1000 - (i - 1) * stepSeconds), isSolid);
    if (profile.impact && grenade.hitSolid) {
      contact = true;
      points.push([grenade.x, grenade.y, grenade.z]);
      break;
    }
    // One mark per new contact; a grenade rolling or resting on the floor stays touching.
    if (grenade.hitSolid && !touching) bounces.push([grenade.x, grenade.y, grenade.z]);
    touching = grenade.hitSolid;
    if (i % stride === 0 || i === steps) points.push([grenade.x, grenade.y, grenade.z]);
  }
  const speed = Math.hypot(grenade.vx, grenade.vy, grenade.vz);
  return {
    points,
    landing: [grenade.x, grenade.y, grenade.z],
    rests: contact || speed < 1.5,
    bounces,
  };
}
