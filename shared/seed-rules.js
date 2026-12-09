/**
 * SP-9 DANDELION: shared authority and client flight contract.
 * A launched seed pod follows a real lobbed arc, banks harmlessly off solid
 * faces while unarmed (two bounces), and once armed bursts on the first
 * solid, hull or body contact — or at its fuse — into a ring of slower
 * seedlets. A contact burst also lands a small payload at the burst point;
 * a fuse burst does not. The seedlets arm shortly after the burst, then
 * explode on contact or at their own fuse.
 */
export const SEED_RULES = Object.freeze({
  speed: 34,
  gravity: 9,
  radius: 0.13,
  fuseMs: 1400,
  armMs: 150,
  preArmBounces: 2,
  bounce: 0.55,
  seedletCount: 5,
  seedletDamage: 55,
  seedletRadius: 3.1,
  seedletFuseMs: 480,
  seedletStaggerMs: 45,
  seedletArmMs: 120,
  seedletTerrainRadius: 1.6,
  seedletTerrainPower: 150,
  seedletMaxBlocks: 10,
  seedletSpreadSpeed: 3.2,
  seedletCarrierFactor: 0.18,
  burstDamage: 38,
  burstRadius: 2.1,
  damageFalloffExponent: 1.15,
  selfDamage: 0.35,
  knockback: 7,
  knockbackRadius: 3.1,
  knockbackFalloff: 0.65,
  floorFriction: 0.78,
  wallDamping: 0.86,
  muzzleForward: 0.55,
  muzzleDrop: 0.10,
  color: '#a678ff',
});

/** Spawn a seed pod just ahead of the eye along the already spread-sampled aim. */
export function seedLaunch({ x, y, z, dir }) {
  const d = dir || { x: 0, y: 0, z: -1 };
  const length = Math.hypot(d.x || 0, d.y || 0, d.z || 0) || 1;
  return {
    type: 'seed',
    x: x + d.x / length * SEED_RULES.muzzleForward,
    y: y - SEED_RULES.muzzleDrop + d.y / length * SEED_RULES.muzzleForward,
    z: z + d.z / length * SEED_RULES.muzzleForward,
    vx: d.x / length * SEED_RULES.speed,
    vy: d.y / length * SEED_RULES.speed,
    vz: d.z / length * SEED_RULES.speed,
    bouncesLeft: SEED_RULES.preArmBounces,
    armed: false,
  };
}

/**
 * Low-arc launch angle (radians) for a stationary target at horizontal
 * distance `horizontal` and height difference `vertical`, or null when the
 * target is out of range. The caller sets `round.armed` before each call.
 */
export function seedAimPitch(horizontal, vertical) {
  const x = Math.max(0.35, horizontal);
  const speed2 = SEED_RULES.speed ** 2;
  const discriminant = speed2 ** 2 - SEED_RULES.gravity
    * (SEED_RULES.gravity * x ** 2 + 2 * vertical * speed2);
  if (discriminant < 0) return null;
  return Math.atan((speed2 - Math.sqrt(discriminant)) / (SEED_RULES.gravity * x));
}

/**
 * Advance one seed pod or seedlet using a short swept step per voxel contact.
 * Mutates `round`. An armed round sets `hitSolid` on any contact. An unarmed
 * round bounces while its budget lasts; with the budget spent it settles
 * harmlessly (velocity reflected and damped, never `hitSolid`), so a seedlet
 * resting on the ground only goes off once it has armed and gravity presses
 * it into the next contact. Server and client share this integrator.
 */
export function stepSeed(round, dt, raycast) {
  const duration = Number.isFinite(dt) ? Math.max(0, Math.min(0.05, dt)) : 0;
  round.hit = null;
  round.hitSolid = false;
  round.bounced = false;
  if (!duration) return round;
  const speed = Math.hypot(round.vx, round.vy, round.vz) + SEED_RULES.gravity * duration;
  const count = Math.max(1, Math.ceil(speed * duration / Math.max(0.035, SEED_RULES.radius * 0.65)));
  const step = duration / count;
  for (let i = 0; i < count; i++) {
    round.vy -= SEED_RULES.gravity * step;
    const dx = round.vx * step, dy = round.vy * step, dz = round.vz * step;
    const length = Math.hypot(dx, dy, dz);
    if (length < 1e-7) continue;
    const hit = raycast(round.x, round.y, round.z, dx / length, dy / length, dz / length,
      length + SEED_RULES.radius);
    if (!hit) {
      round.x += dx; round.y += dy; round.z += dz;
      continue;
    }
    const t = Math.max(0, Math.min(length, (Number(hit.t) || 0) - SEED_RULES.radius));
    round.x += dx / length * t;
    round.y += dy / length * t;
    round.z += dz / length * t;
    const normalLength = Math.hypot(hit.nx || 0, hit.ny || 0, hit.nz || 0);
    const n = normalLength > 0
      ? { x: hit.nx / normalLength, y: hit.ny / normalLength, z: hit.nz / normalLength }
      : { x: 0, y: 1, z: 0 };
    const velocityDot = round.vx * n.x + round.vy * n.y + round.vz * n.z;
    round.hit = { x: hit.x, y: hit.y, z: hit.z, nx: n.x, ny: n.y, nz: n.z, t };
    if (round.armed) {
      round.hitSolid = true;
      round.vx = round.vy = round.vz = 0;
      break;
    }
    if (round.bouncesLeft > 0) round.bouncesLeft--;
    round.bounced = true;
    if (velocityDot < 0) {
      const impulse = (1 + SEED_RULES.bounce) * velocityDot;
      round.vx -= impulse * n.x;
      round.vy -= impulse * n.y;
      round.vz -= impulse * n.z;
    }
    if (n.y > 0.5) {
      round.vx *= SEED_RULES.floorFriction;
      round.vz *= SEED_RULES.floorFriction;
      if (round.vy < 0.65) round.vy = 0;
      if (Math.hypot(round.vx, round.vz) < 0.4) round.vx = round.vz = 0;
    } else {
      round.vx *= SEED_RULES.wallDamping;
      round.vz *= SEED_RULES.wallDamping;
    }
    // The remaining fraction of this tiny sweep is resolved next substep. This avoids
    // a second collision being silently skipped at sharp voxel corners.
    break;
  }
  return round;
}
