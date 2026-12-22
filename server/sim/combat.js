import { canQuarryBlock, quarryRange } from '../../shared/quarry-rules.js';
import { cancelCharge } from './charge.js';
import {
  bodyMaterial, carveByDamage, carvePickaxe, cellMaxHp, contactHp, damageGlass, impactAt, isFramedGlass, raySolid, shatterGlass,
} from './voxel-damage.js';
import { combatDamage } from '../../shared/combat-balance.js';
import { collectNearMisses, applyNearMisses } from './suppression.js';
import { beginReload, reloadPhase } from '../../shared/reload.js';
import { createMinigunState, stepMinigun, heatMinigun, minigunDamageMult } from '../../shared/minigun.js';
import { rayPlayerHitboxes, vehicleBounds, nearestCombatPoint, unitBounds } from '../../shared/player-hitboxes.js';
import { chaosShot, chaosHit } from './chaos-combat.js';
import { chaosLevel, chaosWeaponDef } from '../../shared/chaos.js';
import { QUICK_MELEE_SECONDS } from '../../shared/quick-melee.js';
import { meleeHitProfile, meleeDamage, applyMeleeKnockback } from '../../shared/melee.js';
// Authoritative weapon intent, ballistics, and destructible-block damage.
// The caller owns world/entity state and exposes only the narrow operations
// needed by this hot path through `ctx`.

import { BULLET_RULES, bulletPower, bulletMaterialImpact, voxelExitDistance } from '../../shared/bullet-material.js';
import { MINING_HITS } from '../../shared/world/blocks.js';
import { weaponSwapProfile } from '../../shared/weapon-swap.js';
import { AIR, BEDROCK, GLASS, LEAVES, BLOCK_HP, ladderContact } from '../../shared/worlddata.js';
import {
  CONDITION_RULES,
  WEAPONS,
  SNIPER_SCOPE_ADS_THRESHOLD,
  isScopedWeapon,
  HITSCAN_REACH,
  PLAYER_HALF,
  damageAtDistance,
  samplePelletDirection,
  shotRounds,
  computeSpreadConeDeg,
  chargeProfile,
  chargeFromHold,
  chargeAfterRelease,
  chargeDamageMult,
  chargeShotProfile,
  chargeReleaseFires,
  railDamageMult,
} from '../../shared/combatmath.js';
import { clearReload, reloadIdentified, reloadRequestEdge } from './movement.js';
import { raycastVoxels } from '../../shared/raycast.js';
import { NETWORK_PRESENTATION } from '../../shared/networking.js';
import { evShoot, evHit, evBlock, evBullet, hitFrom } from '../protocol/events.js';
import { BALLISTIC_STEP_S, ballisticLaunch, ballisticProfile } from '../../shared/bullet-ballistics.js';
import { occupantShielded, occupantHitPose, occupantDamageScale } from './vehicle-damage.js';
import { infantryDamageClass } from '../../shared/vehicle-armor.js';
import { TF_PILOT_PROJECTILES, firePilotProjectile } from './titanfall/pilot-projectiles.js';
import {
  clamp01,
  clampWeaponSlot,
  fwdFromYawPitch,
  shotRng,
} from './player.js';

const LONG_RANGE_KILL_DISTANCE = 40;
const HISTORY_WINDOW_MS = 500;

export function computeConeDeg(p) {
  return computeSpreadConeDeg(
    p.def,
    p.bloom,
    Math.hypot(p.vx, p.vz),
    p.adsT,
    p.panic,
    p.exhaustion,
    p.crouch,
    p.pain,
  );
}

export function switchWeapon(p, slot) {
  p.mining = null;
  if (p.minigun) p.minigun.spin = 0;
  p.weapon = clampWeaponSlot(slot);
  clearReload(p);
  cancelCharge(p);
  p.cooldown = Math.max(p.cooldown, 0);
  p.deployT = weaponSwapProfile(p.def).total;
  p.ads = false;
  p.adsT = 0;
}

export function canFire(p, fireEdge, ctx) {
  const mode = p.def.mode;
  // Melee swings are free: no magazine and no semi-auto lock — the rpm cadence
  // is the only rate limiter, so a held trigger keeps swinging.
  const semi = mode !== 'auto' && mode !== 'melee';
  return ctx.canFire(p) && !p.medkit?.active && !p.vault && !p.reloading && p.deployT <= 0 &&
    p.cooldown <= 0 && (mode === 'melee' || p.mag[p.weapon] > 0) &&
    !(semi && p.triggerPrev && !fireEdge) &&
    // The AX-9 STINGER only releases on a complete lock (VehicleLocks).
    (p.def.projectile !== 'stinger' || !!ctx.stingerTarget?.(p));
}

/**
 * Consume the latest weapon intent for one living entity.
 *
 * `ctx` is the combat context from `createSimulationContexts` in
 * server/sim/context.js, the source of truth for its operations.
 */
export function resolveWeaponIntent(p, dt, ctx) {
  const inp = p.input;
  // Consume queued clicks even on blocked ticks. A tap during a vault or a
  // medkit must not turn into a delayed shot when handling becomes available.
  const fireEdge = p.fireEdgeQueued;
  const fireAim = fireEdge ? p.fireAimQueued : null;
  p.fireEdgeQueued = false;
  p.fireAimQueued = null;
  p.minigun ??= createMinigunState();
  if (p.medkit?.active || inp?.grenadeHandling || p.grenadeHandlingQueued) {
    p.quickMeleeQueued = null;
    p.grenadeHandlingQueued = false;
    p.triggerPrev = false;
    p.reloadPrev = false;
    p.mining = null;
    p.ads = false;
    cancelCharge(p);
    stepMinigun(p.minigun, dt, false, false);
    return;
  }
  const quickAim = p.quickMeleeQueued;
  p.quickMeleeQueued = null;
  if (quickAim && (ctx.canMelee?.(p) ?? ctx.canFire(p)) && !p.vault && p.deployT <= 0 && !(p.quickMeleeT > 0)
    && (p.def.mode !== 'melee' || p.cooldown <= 0)) {
    clearReload(p);
    cancelCharge(p);
    p.minigun.spin = 0;
    p.ads = false;
    p.adsT = 0;
    p.quickMeleeT = QUICK_MELEE_SECONDS;
    p.cooldown = Math.max(p.cooldown, QUICK_MELEE_SECONDS);
    meleeSwing(p, ctx, chaosWeaponDef(p, WEAPONS.knife), quickAim, true);
  }
  if (p.quickMeleeT > 0) {
    p.triggerPrev = !!inp?.wantFire;
    return;
  }
  const minigunEnabled = p.def.id === 'minigun' && inp &&
    (inp.switchTo == null || inp.switchTo === p.weapon) && !inp.reload &&
    ctx.canFire(p) && !p.vault && !p.reloading && p.deployT <= 0 && p.mag[p.weapon] > 0;
  const minigunReady = stepMinigun(p.minigun, dt,
    !!(minigunEnabled && (inp.wantFire || fireEdge)), !!(minigunEnabled && inp.wantAds));
  if (!inp?.wantFire && !fireEdge) p.mining = null;
  if (!inp) { cancelCharge(p); p.triggerPrev = false; p.reloadPrev = false; return; }
  const identifiedReload = reloadIdentified(inp);
  const reloadEdge = reloadRequestEdge(p, inp);
  p.reloadPrev = !!inp.reload;

  // A new selection interrupts the current draw and starts the selected
  // weapon's full deploy timer, matching the client-side equip contract.
  if (inp.switchTo != null &&
      inp.switchTo !== p.weapon &&
      ctx.canUseWeapon(p, inp.switchTo)) {
    switchWeapon(p, inp.switchTo);
  }

  // The client holds its reload request while prediction is active. Keep an
  // unaccepted edge pending across a draw/vault lock, so the same request starts
  // when the weapon becomes usable. Accepted requests retain their edge latch.
  if (reloadEdge && (p.vault || p.deployT > 0)) p.reloadPrev = false;
  if (p.vault) { cancelCharge(p); p.triggerPrev = !!inp.wantFire; return; }
  const def = p.def;
  if (reloadEdge && p.deployT <= 0) {
    // Acknowledge accepted and permanently rejected requests. Draw/vault locks
    // defer acknowledgment so the client keeps sending the same request.
    if (identifiedReload) p.reloadAck = inp.reloadId;
    if (def.glaive) {
      // The RIPTIDE has no reload: R turns every out-leg disc home. The ack above
      // still latches so the client's request clears; `reloading` never sets.
      if (ctx.canUseWeapon(p, p.weapon)) ctx.returnDiscs?.(p);
    } else if (ctx.canUseWeapon(p, p.weapon) && !p.reloading) {
      const ammo = { mag: p.mag[p.weapon], reserve: p.reserve[p.weapon] };
      const reload = beginReload(def, ammo, p.infiniteMagazines, p.panic, p.reloadRate);
      if (reload) {
        cancelCharge(p);
        p.reloadState = reload;
        p.reloading = true;
        p.reloadStage = reloadPhase(reload);
        p.reloadT = reload.seconds;
        p.mag[p.weapon] = ammo.mag;
      }
    }
  }

  if (def.mode === 'charge') {
    resolveChargeIntent(p, dt, inp, fireEdge, ctx, fireAim);
    p.triggerPrev = inp.wantFire;
    return;
  }
  if (def.mode === 'melee') {
    resolveMeleeIntent(p, inp, fireEdge, ctx);
    p.triggerPrev = inp.wantFire;
    return;
  }
  const wantsShot = inp.wantFire || fireEdge;
  // A staged tube reload yields to the trigger: whatever is seated fires now.
  if (!reloadEdge && (fireEdge || (inp.wantFire && !p.triggerPrev)) &&
      p.reloading && p.reloadStage && p.mag[p.weapon] > 0) clearReload(p);
  if (def.id === 'minigun' && !minigunReady) {
    p.triggerPrev = inp.wantFire;
    return;
  }
  if (wantsShot && canFire(p, fireEdge, ctx)) fireOneShot(p, ctx, 1, fireAim);
  p.triggerPrev = inp.wantFire;
}

/**
 * Charge weapons: the trigger press starts the capacitor bank, the hold time
 * becomes the shot's charge, and the slug leaves on release (or when the bank vents at
 * `holdMaxMs`). A hold that started while the weapon could not fire never charges.
 */
function resolveChargeIntent(p, dt, inp, fireEdge, ctx, fireAim) {
  const def = p.def;
  const profile = chargeProfile(def);
  // A captured block has already used its cell, including the last in a pack.
  const quarry = def.projectile === 'quarry';
  const held = inp.wantFire && !(quarry && p.quarryReleaseAim);
  if (!ctx.canFire(p) || p.reloading || p.deployT > 0 || (p.mag[p.weapon] <= 0 && !(quarry && p.quarryBlock))) {
    cancelCharge(p);
    return;
  }
  if (!p.charging) {
    if (p.chargeT > 0) {
      p.chargeReleasedT = (p.chargeReleasedT || 0) + Math.max(0, dt) * 1000;
      p.charge = chargeAfterRelease(def, chargeFromHold(def, p.chargeT), p.chargeReleasedT);
      if (p.charge <= 0) cancelCharge(p);
    }
    const pressed = fireEdge || (held && !p.triggerPrev);
    // A queued tap can already be released by this tick. It must not charge a
    // full-only bank while the trigger is up, even after a stalled frame.
    if (pressed && (!def.charge?.fullOnly || held) && canFire(p, true, ctx)) {
      // Short taps contained entirely between two ticks keep the click's aim.
      if (quarry && !held) return fireOneShot(p, ctx, 0, fireAim);
      p.charging = true;
      p.chargeT = p.charge * profile.ms;
      p.chargeReleasedT = 0;
    }
    return;
  }
  p.chargeT += Math.max(0, dt) * 1000;
  p.charge = chargeFromHold(def, p.chargeT);
  const vent = p.chargeT >= profile.holdMaxMs;
  if (held && !vent) {
    if (quarry && !p.quarryBlock && p.charge >= 1) tryQuarryGrab(p, ctx);
    return;
  }
  const charge = p.charge;
  if (!held && !chargeReleaseFires(def, charge) && profile.decayMs > 0) {
    p.charging = false;
    p.chargeReleasedT = 0;
    return;
  }
  // A full-charge-only capacitor never fires or spends ammunition below full charge.
  if (chargeReleaseFires(def, charge)) fireOneShot(p, ctx, charge, quarry ? p.quarryReleaseAim : null);
  cancelCharge(p);
}

/**
 * Look for one physical cell under the current crosshair, never coordinates
 * supplied by the client. A missed scan stays armed until release. A grab
 * commits the cell and the pack charge together, so cancelling cannot mine
 * for free or carry a block over to another weapon.
 */
function tryQuarryGrab(p, ctx) {
  if (!ctx.getBlock) return;
  const eye = [p.eyeX ?? p.x, p.eyeY, p.eyeZ ?? p.z];
  const d = fwdFromYawPitch(p.yaw, p.pitch);
  const dir = [d.x, d.y, d.z];
  const hit = raycastVoxels(raySolid(ctx), ...eye, ...dir, quarryRange(chaosLevel(p, 'quarry')));
  if (!hit || hit.y <= 0 || ctx.inMap?.(hit.x, hit.z) === false) return;
  const { x, y, z, t } = hit;
  const type = ctx.getBlock(x, y, z);
  const block = hit.mat ?? type;
  if (!canQuarryBlock(type) || !canQuarryBlock(block)) return;
  if (ctx.vehicles?.rayHit?.(eye, dir, t, p.vehicleId ?? null)
    || ctx.nearestClaymore?.(eye, d, t) || ctx.nearestGadget?.(p, eye, d, t, 0, 0)) return;

  // Use current poses, like the terrain. Allies and immune bodies also occlude.
  for (const body of (ctx.targets || ctx.entities).values()) {
    if (body === p || body.state !== 'alive' || occupantShielded(body)) continue;
    const pose = occupantHitPose(body);
    if (!segmentFar(eye, d, t, pose, 0) && rayPlayerHitboxes(eye, d, pose, t)) return;
  }
  if (ctx.fineDamage && isFramedGlass(type, block, x, y, z, ctx)) {
    // The pane comes free without deleting its surrounding frame.
    if (!shatterGlass(x, y, z, p.id, ctx).removed) return;
  } else if (!destroyBlock(x, y, z, null, ctx, p.id, 'quarry')) return;
  p.mag[p.weapon]--;
  p.quarryBlock = block;
  p.spawnProtectedUntil = 0;
  p.spawnProtected = false;
  ctx.pushEvent({ t: 'ev', kind: 'quarryGrab', id: String(p.id), o: [x + 0.5, y + 0.5, z + 0.5], block });
}

/**
 * Melee weapons (IRON PICK): every swing is free — no magazine, no reload — so
 * the press edge or a held trigger swings at the rpm cadence alone. A short
 * reach cone replaces ballistics entirely (see `meleeSwing`).
 */
function resolveMeleeIntent(p, inp, fireEdge, ctx) {
  if (!(inp.wantFire || fireEdge) || !canFire(p, true, ctx)) return;
  p.cooldown = 60 / p.def.rpm;
  meleeSwing(p, ctx);
}

/**
 * Resolve one accepted swing: the single best-angle living victim inside
 * `melee.reach` (center distance + victim radius) and the `melee.coneDeg` arc,
 * with voxel line of sight from the shooter's eye, takes the hit. A victim
 * facing along the swing direction beyond `melee.backstabDot` is a backstab; a
 * falling attacker crits and every hit shoves the victim along the swing yaw,
 * hard when sprinting (shared/melee.js). Damage flows through the same body-hit
 * event path as `fireOneShot` — kill credit included — tagged `w`/`mk`/`q` for
 * the pickaxe hit cues. Swings without an unobstructed victim mine the block.
 */
function meleeSwing(p, ctx, def = p.def, aim = p, quick = false) {
  const melee = def.melee;
  p.spawnProtectedUntil = 0;
  p.spawnProtected = false;
  p.shotSeq++;
  p.firing = true;
  const fwd = fwdFromYawPitch(aim.yaw, aim.pitch);
  const oEye = [p.eyeX ?? p.x, p.eyeY, p.eyeZ ?? p.z];
  // Same presentation origin as fireOneShot so client FX share one contract.
  const muzzle = [
    oEye[0] + fwd.x * 0.25,
    oEye[1] - 0.15 + fwd.y * 0.25,
    oEye[2] + fwd.z * 0.25,
  ];
  ctx.pushEvent(evShoot(
    p.id, muzzle, [fwd.x, fwd.y, fwd.z], def.id, [fwd.x, fwd.y, fwd.z],
  ));

  chaosShot(p, ctx, fwd, def);
  const cosHalf = Math.cos(melee.coneDeg * Math.PI / 360);
  let best = null;
  let bestDot = -Infinity;
  let bestDist = Infinity;
  for (const v of (ctx.targets || ctx.entities).values()) {
    if (occupantShielded(v) || v === p || v.state !== 'alive') continue;
    if (!ctx.canDamage(p, v)) continue;
    let dx, dy, dz, dist, contact = null;
    if (v.unitBody) {
      // Units are reached at their surface: aim at the zone point nearest the blade's path.
      contact = nearestCombatPoint([oEye[0] + fwd.x * melee.reach * 0.6, oEye[1] + fwd.y * melee.reach * 0.6, oEye[2] + fwd.z * melee.reach * 0.6], v);
      dx = contact.point[0] - oEye[0]; dy = contact.point[1] - oEye[1]; dz = contact.point[2] - oEye[2];
    } else {
      dx = v.x - oEye[0];
      dy = occupantHitPose(v).y + PLAYER_HALF.h - oEye[1];
      dz = v.z - oEye[2];
    }
    dist = Math.hypot(dx, dy, dz);
    if (dist > melee.reach + (contact ? 0 : PLAYER_HALF.x)) continue;
    const dot = dist > 0 ? (dx * fwd.x + dy * fwd.y + dz * fwd.z) / dist : 1;
    if (dot < cosHalf) continue;
    // Smallest angle to the aim ray wins; ties break to the nearer victim.
    if (dot < bestDot - 1e-9 || (dot <= bestDot + 1e-9 && dist >= bestDist)) {
      continue;
    }
    bestDot = dot;
    bestDist = dist;
    best = { victim: v, dx, dy, dz, dist, contact };
  }
  const mine = () => mineBlock(p, oEye, fwd, ctx, def.melee.reach);
  if (!best) {
    // No body in the arc: an enemy supply crate in front of the blade takes the blow (unless a wall is nearer).
    const crate = ctx.meleeGadget?.(p, oEye, fwd, melee.reach) ?? null;
    if (crate && !raycastVoxels(ctx.solidAt, ...oEye, fwd.x, fwd.y, fwd.z, Math.max(0.05, crate.t))) {
      ctx.shootGadget(crate, p, meleeDamage(def));
      return;
    }
    mine();
    return;
  }

  // Voxel line of sight: a wall between the blade and the body stops the swing.
  const dirX = best.dx / best.dist;
  const dirY = best.dy / best.dist;
  const dirZ = best.dz / best.dist;
  if (raycastVoxels(
    ctx.solidAt,
    oEye[0], oEye[1], oEye[2],
    dirX, dirY, dirZ,
    Math.max(0.05, best.dist - 0.2),
  )) { mine(); return; }

  p.mining = null;
  const victim = best.victim;
  const vFwd = fwdFromYawPitch(victim.yaw, victim.pitch);
  const backstab = vFwd.x * dirX + vFwd.y * dirY + vFwd.z * dirZ > melee.backstabDot;
  const hit = meleeHitProfile(def, p, { backstab, ladder: ladderContact(ctx.mapMeta, p.x, p.y, p.z, 0, ctx.solidAt) });
  const dmg = meleeDamage(def, hit.mult) * occupantDamageScale(victim);
  if (best.contact) victim.markHit(best.contact.zone, best.contact.point, infantryDamageClass(def));
  const lethal = victim.takeDamage(dmg, false, p, def.id);
  // `w`/`mk`/`q` let clients pick the pickaxe attack cue; fully armored hits keep
  // the lastDamage fields, from which the client derives the armor clank.
  ctx.pushEvent(Object.assign(evHit(p.id, victim.id, dmg, false, best.contact?.point ?? [victim.x, victim.eyeY, victim.z],
    victim.lastDamage), { w: 'knife', mk: hit.kind, q: quick ? 1 : 0 }));
  if (lethal) ctx.killPlayer(victim, p, def.id, false);
  else if (!victim.vehicleId && !victim.unitBody) applyMeleeKnockback(victim, aim.yaw, hit.knockback);
}

/** Accepted swings leave shared damage on the block until it is replaced. */
function mineBlock(p, eye, fwd, ctx, reach) {
  const hit = raycastVoxels(ctx.solidAt, ...eye, fwd.x, fwd.y, fwd.z, reach);
  if (!hit || hit.y <= 0) { p.mining = null; return; }
  const type = ctx.getBlock(hit.x, hit.y, hit.z);
  const swing = (from, progress) => ctx.pushEvent({ t: 'ev', kind: 'mine', id: String(p.id),
    x: hit.x, y: hit.y, z: hit.z, nx: hit.nx, ny: hit.ny, nz: hit.nz, from, progress });
  // Fine damage: a pane in a framed cell shatters on its own and counts nothing against the frame.
  if (ctx.fineDamage && hit.mat && isFramedGlass(type, hit.mat, hit.x, hit.y, hit.z, ctx)) {
    swing(hit.mat, 1);
    shatterGlass(hit.x, hit.y, hit.z, p.id, ctx);
    p.mining = null;
    return;
  }
  const body = bodyMaterial(hit.x, hit.y, hit.z, type, ctx);
  const required = MINING_HITS[body];
  if (!required) { p.mining = null; return; }
  const key = blockKey(hit.x, hit.y, hit.z);
  const mining = ctx.blockMining || (ctx.blockMining = new Map());
  const previousProgress = blockDamageProgress(hit.x, hit.y, hit.z, type, ctx);
  const hits = (mining.get(key) || 0) + 1;
  mining.set(key, hits);
  p.mining = { key, type, hits, at: ctx.now };
  swing(hit.mat ?? type, Math.min(1, hits / required));
  const point = [eye[0] + fwd.x * hit.t, eye[1] + fwd.y * hit.t, eye[2] + fwd.z * hit.t];
  if (hits >= required || (ctx.fineDamage && carvePickaxe(hit, point, p.id, ctx, {
    dir: fwd, reach: reach - hit.t, hits, required,
  }).collapsed)) {
    destroyBlock(hit.x, hit.y, hit.z, key, ctx, p.id);
    p.mining = null;
  } else {
    publishBlockDamage(hit.x, hit.y, hit.z, ctx.getBlock(hit.x, hit.y, hit.z), previousProgress, ctx);
  }
}

/** Position a human shooter saw at its bounded reported presentation age. */
function rewindVictim(v, now, viewAgeMs = NETWORK_PRESENTATION.defaultViewAgeMs) {
  const h = v.hist;
  if (!h || !h.length) return v;
  const boundedAge = Math.max(
    NETWORK_PRESENTATION.minViewAgeMs,
    Math.min(
      NETWORK_PRESENTATION.maxViewAgeMs,
      Number.isFinite(viewAgeMs) ? viewAgeMs : NETWORK_PRESENTATION.defaultViewAgeMs,
    ),
  );
  const readAt = now - boundedAge;
  for (let i = h.length - 1; i >= 0; i--) {
    if (h[i].t <= readAt || i === 0) {
      // Clamp: never use a sample older than the window start.
      if (readAt - h[i].t > HISTORY_WINDOW_MS) return v;
      return h[i];
    }
  }
  return v;
}

/** True when every hitbox of `pos` is out of reach of the segment o + d·[0, limit]. */
function segmentFar(o, d, limit, pos, radius) {
  const hull = pos.npcVehicle ? vehicleBounds(pos) : pos.unitDef ? unitBounds(pos) : null;
  const box = pos.combatBox;
  const reach = (hull ? hull.reach : box ? Math.hypot(box[0], box[1] * 2, box[2]) : 2.5 * (pos.bodyScale || 1)) + radius;
  const cx = pos.x - o[0], cy = pos.y + (hull ? hull.cy : box ? box[1] : 0.95) - o[1], cz = pos.z - o[2];
  const t = Math.max(0, Math.min(limit, cx * d.x + cy * d.y + cz * d.z));
  const dx = cx - d.x * t, dy = cy - d.y * t, dz = cz - d.z * t;
  return dx * dx + dy * dy + dz * dz > reach * reach;
}

export function nearestVictim(shooter, o, d, limit, ctx, minT = 0, radius = 0, hitVictims = null,
  viewAgeMs = shooter.input?.viewAge) {
  let best = null, bestT = limit;
  const rewoundByShooter = !shooter.bot;
  for (const v of (ctx.targets || ctx.entities).values()) {
    if (occupantShielded(v) || v === shooter || v.state !== 'alive' || hitVictims?.has(v)) continue;
    if (!ctx.canDamage(shooter, v)) continue;
    // Seated crew ride their hull: no rewind, a crouched box under the seat hip.
    const pos = v.vehicleId ? occupantHitPose(v) : rewoundByShooter ? rewindVictim(v, ctx.now, viewAgeMs) : v;
    // Broad phase: a body (any stance, lean or scale) lies within a few metres
    // of its feet anchor, so a ray or a flying-round chord skips most of the room.
    if (segmentFar(o, d, limit, pos, radius)) continue;
    const hit = rayPlayerHitboxes(o, d, pos, limit, { minT, radius, preferCore: true });
    // A corona contact whose closest approach is clipped by the segment end
    // (the wall this segment stops at) is not a real graze: it would spend the
    // victim's single hit on near-zero damage. Piercing re-evaluates the body.
    if (hit && !hit.coreHit && hit.t > limit - 1e-3) continue;
    if (hit && hit.t < bestT) {
      bestT = hit.t;
      best = { victim: v, pose: pos, ...hit };
    }
  }
  if (!best) return null;
  return { victim: best.victim, t: bestT, radialDistance: best.radialDistance, coreHit: best.coreHit, zone: best.zone, pose: best.pose };
}

export function blockKey(x, y, z) {
  return x + ',' + y + ',' + z;
}

/**
 * Remove exactly one non-air block and emit its one authoritative mutation.
 * `cause` (a combatant id) is credited for anything the removal brings down
 * (server/sim/structure.js).
 */
export function destroyBlockDirect(x, y, z, key, ctx, cause = null, action = null) {
  const damageKey = key || blockKey(x, y, z);
  const from = ctx.getBlock(x, y, z);
  if (from === BEDROCK) return false;
  if (from === AIR) {
    ctx.blockHp.delete(damageKey);
    ctx.blockMining?.delete(damageKey);
    return false;
  }
  ctx.attributeBlocks?.(cause);
  // The airspace apron beyond the map answers getBlock but is not voxel state:
  // a rejected write (out of the map) is no mutation.
  const placed = ctx.setBlock(x, y, z, AIR);
  ctx.attributeBlocks?.(null);
  if (placed === false || (action === 'quarry' && ctx.getBlock(x, y, z) !== AIR)) return false;
  ctx.blockHp.delete(damageKey);
  ctx.blockMining?.delete(damageKey);
  ctx.pushBlockDelta(x, y, z, AIR);
  const event = evBlock(x, y, z, AIR, from);
  // Only the lifted cell uses grab FX. Unsupported neighbours still shatter.
  if (action === 'quarry') event.quarry = true;
  ctx.pushEvent(event);
  return true;
}

export function destroyBlock(x, y, z, key, ctx, cause = null, action = null) {
  if (!destroyBlockDirect(x, y, z, key, ctx, cause, action)) return false;

  // Fragile chain-support: GLASS/LEAVES stacked above shatter at once (other
  // unsupported blocks creak and fall through the structure system).
  const above = ctx.getBlock(x, y + 1, z);
  if (above === GLASS || above === LEAVES) {
    destroyBlock(x, y + 1, z, null, ctx, cause);
  }
  return true;
}

/**
 * `type` is the cell's block id (getBlock). On fine-damage maps `impact`
 * ({ sub, mat, d }, voxel-damage.impactAt) names what was struck, and the
 * damage also removes sub-voxels there.
 */
export function damageBlock(x, y, z, type, dmg, ctx, cause = null, impact = null) {
  if (y <= 0 || !(dmg > 0) || !Number.isFinite(dmg) || !BLOCK_HP[type] || ctx.getBlock(x, y, z) !== type) return;
  if (ctx.inMap && !ctx.inMap(x, z)) return;
  const fine = ctx.fineDamage === true;
  if (fine && impact && isFramedGlass(type, impact.mat, x, y, z, ctx)) {
    const pane = damageGlass(x, y, z, impact.mat, dmg, cause, ctx);
    ctx.pushEvent({ t: 'ev', kind: 'blockDamage', x, y, z, v: ctx.getBlock(x, y, z), from: impact.mat, ...pane });
    return;
  }
  const key = blockKey(x, y, z);
  const previousProgress = blockDamageProgress(x, y, z, type, ctx);
  const max = cellMaxHp(x, y, z, type, ctx);
  const before = ctx.blockHp.get(key) ?? max;
  const hp = before - dmg;
  if (hp <= 0) destroyBlock(x, y, z, key, ctx, cause);
  else {
    ctx.blockHp.set(key, hp);
    if (fine && carveByDamage(x, y, z, max, before, hp, impact, cause, ctx).collapsed) {
      destroyBlock(x, y, z, key, ctx, cause);
      return;
    }
    publishBlockDamage(x, y, z, ctx.getBlock(x, y, z), previousProgress, ctx, impact?.mat);
  }
}

/** Bullet HP and mining retain their own balance, sharing one visible state. */
function blockDamageProgress(x, y, z, type, ctx) {
  const key = blockKey(x, y, z);
  const hp = ctx.blockHp.get(key);
  const bulletProgress = Number.isFinite(hp) && BLOCK_HP[type] ? 1 - hp / cellMaxHp(x, y, z, type, ctx) : 0;
  const miningProgress = (ctx.blockMining?.get(key) || 0) / (MINING_HITS[bodyMaterial(x, y, z, type, ctx)] || Infinity);
  return Math.max(0, Math.min(1, Math.max(bulletProgress, miningProgress)));
}

function publishBlockDamage(x, y, z, type, previousProgress, ctx, struck = type) {
  const progress = blockDamageProgress(x, y, z, type, ctx);
  if (progress <= previousProgress) return;
  // Keep the normal erosion feedback for protected or lightly marked whole
  // blocks. Once a cut becomes real, pushShapeDelta removes the overlay.
  if (!ctx.fineDamage || !ctx.shapeAt(x, y, z)) ctx.pushBlockDamage?.(x, y, z, type, progress);
  ctx.pushEvent({ t: 'ev', kind: 'blockDamage', x, y, z, v: type, from: ctx.fineDamage ? struck : type,
    progress, previousProgress });
}

/**
 * Resolve one accepted shot, including every pellet, in authoritative order.
 * `charge` (0..1) only applies to `charge` weapons and scales damage (and the
 * lance's wall piercing); hitscan guns pass the default full charge.
 */
export function fireOneShot(p, ctx, charge = 1, aim = null) {
  const def = p.def;
  // RIPTIDE fire gate: a seated disc and fewer than `magSize` discs in the air.
  if (def.projectile === 'glaive' && !(ctx.canThrowGlaive?.(p) ?? true)) return;
  p.spawnProtectedUntil = 0;
  p.spawnProtected = false;
  // A hyperburst (SP-2 DOPPLER) spends two rounds per pull; its last odd round fires alone.
  const rounds = shotRounds(def, p.mag[p.weapon]);
  const block = def.projectile === 'quarry' ? p.quarryBlock || AIR : AIR;
  if (!block) p.mag[p.weapon] -= rounds.spend;
  p.cooldown += 60 / def.rpm;
  p.shotSeq++;
  p.firing = true;
  const charged = def.mode === 'charge';
  const charge01 = charged ? Math.max(0, Math.min(1, Number.isFinite(charge) ? charge : 1)) : 1;
  const chargeMult = charged ? chargeDamageMult(def, charge01) : def.id === 'minigun' ? minigunDamageMult(p.minigun) : 1;
  if (def.id === 'minigun') heatMinigun(p.minigun);
  const rng = shotRng(p);
  const fwd = fwdFromYawPitch(aim?.yaw ?? p.yaw, aim?.pitch ?? p.pitch);
  // Tests inject ctx.computeConeDeg to pin or observe spread.
  const coneDeg = typeof ctx.computeConeDeg === 'function'
    ? ctx.computeConeDeg(p)
    : computeConeDeg(p);
  p.exhaustion = clamp01(p.exhaustion + CONDITION_RULES.exhaustionShotGain * (def.flame ? 0.25 : 1));
  p.bloom = Math.min(def.bloomMaxDeg, p.bloom + def.bloomDeg);
  const oEye = [p.eyeX ?? p.x, p.eyeY, p.eyeZ ?? p.z];
  // Muzzle-ish origin reported to clients: eye dropped 0.15, nudged forward.
  const muzzle = [
    oEye[0] + fwd.x * 0.25,
    oEye[1] - 0.15 + fwd.y * 0.25,
    oEye[2] + fwd.z * 0.25,
  ];

  const firstDir = samplePelletDirection(def, fwd, rng, coneDeg, 0);
  const shootEvent = evShoot(
    p.id, def.flame ? oEye : muzzle, [fwd.x, fwd.y, fwd.z], def.id,
    [firstDir.x, firstDir.y, firstDir.z],
  );
  const ballistic = ballisticProfile(def);
  if (ballistic) {
    shootEvent.roundId = p.shotSeq;
    const inputSeq = aim?.inputSeq ?? p.input?.seq;
    if (Number.isSafeInteger(inputSeq) && inputSeq > 0) shootEvent.inputSeq = inputSeq;
  }
  if (charged) shootEvent.charge = Math.round(charge01 * 1000) / 1000;
  if (def.projectile === 'quarry') shootEvent.block = block;
  ctx.pushEvent(shootEvent);
  chaosShot(p, ctx, fwd);
  if (ctx.vehicles?.titans && TF_PILOT_PROJECTILES.includes(def.id) && firePilotProjectile(p, def, firstDir, ctx)) return;
  if (def.projectile === 'rocket') {
    // The rocket is its own authoritative entity from here on.
    if (typeof ctx.launchRocket === 'function') ctx.launchRocket(p, firstDir);
    return;
  }
  if (def.projectile === 'stinger') {
    // Guided from the tube on the locked hull; a refused launch keeps the missile.
    const target = ctx.stingerTarget?.(p) ?? null;
    if (!target || !ctx.launchStinger?.(p, [fwd.x, fwd.y, fwd.z], target)) p.mag[p.weapon]++;
    return;
  }
  if (def.projectile === 'quarry') {
    // A refused pulse gets its cell back. A grab already changed the world.
    if (!ctx.launchQuarry?.(p, firstDir, block) && !block) p.mag[p.weapon]++;
    return;
  }
  if (def.projectile === 'bolt' && typeof ctx.launchBolt === 'function') {
    // The LONGARC bolt is its own authoritative entity from here on: it launches
    // and ricochets inside the projectile system, piercing neither players nor
    // walls, so none of the pierce code below may run for it.
    ctx.launchBolt(p, firstDir, charge01);
    return;
  }
  if (def.projectile === 'glaive') {
    // The disc is its own authoritative entity; a refused launch keeps the disc seated.
    if (!ctx.launchGlaive?.(p, firstDir)) p.mag[p.weapon]++;
    return;
  }
  if (def.projectile === 'bubble') {
    // Refused launch (projectile budget) keeps the round, like the RIPTIDE disc.
    if (!ctx.launchBubble?.(p, firstDir, charge01)) p.mag[p.weapon]++;
    return;
  }
  if (def.flame) { ctx.flames.launch(p, oEye, fwd, ctx); return; }
  const shot = {
    profile: chargeShotProfile(def, charge01),
    playerLimit: Math.max(1, Math.trunc(def.pierce?.players || 1)),
    playerFalloff: def.pierce?.playerFalloff ?? 1,
    noScope: isScopedWeapon(def) && p.adsT < SNIPER_SCOPE_ADS_THRESHOLD,
    nearMisses: new Map(),
    hitVictims: new Set(),
  };
  if (ballistic) {
    launchFlyingRound(p, def, ballistic, shot, oEye, firstDir, charge01, chargeMult, ctx);
    return;
  }
  // Publish the resolved polyline with the shot so clients never guess a bounce.
  shootEvent.paths = [];
  for (let pellet = 0; pellet < rounds.pellets; pellet++) {
    const d = pellet === 0 ? { ...firstDir } : samplePelletDirection(def, fwd, rng, coneDeg, pellet, firstDir);
    const round = createRound(def, shot, oEye, d, charge01, chargeMult);
    shootEvent.paths.push(round.path);
    walkRoundLeg(p, def, round, Infinity, ctx);
  }
  // Presentation suppresses a flyby when this shot already supplies hit audio.
  if (shot.hitVictims.size) shootEvent.hitVictims = [...shot.hitVictims].map((victim) => victim.id);
  applyNearMisses(shot.nearMisses, shot.hitVictims, ctx);
}

/** Per-round state (one pellet, or one flying bullet) carried across its legs. */
function createRound(def, shot, origin, d, charge01, chargeMult) {
  const round = {
    shot,
    origin: [...origin],
    segStart: null,
    d,
    traveled: 0,
    damageScale: chargeMult,
    power: bulletPower(def, charge01),
    bounces: 0,
    contacts: 0,
    playersLeft: shot.playerLimit,
    hitVictims: new Set(),
    path: [],
    flying: false,
    viewAge: undefined,
  };
  round.segStart = round.origin;
  return round;
}

const AXES = ['x', 'y', 'z'];
const along = (origin, d, t) => origin.map((value, i) => value + d[AXES[i]] * t);

/**
 * Walk one straight leg of a round in authoritative order: voxels, hulls,
 * claymores, bubbles and bodies, spending bullet power at every material
 * contact. A hitscan pellet is one unbounded leg; a flying round walks one
 * chord of its arc per tick (`legLength`). Returns true once the round has
 * stopped; otherwise `round.origin`/`round.d` continue where the leg ended.
 */
function walkRoundLeg(p, def, round, legLength, ctx) {
  const { shot } = round;
  const { profile: shotProfile, nearMisses } = shot;
  const path = round.path;
  let legLeft = legLength;
  while (round.contacts < BULLET_RULES.maxContacts) {
    const reach = Math.min(HITSCAN_REACH - round.traveled, legLeft);
    if (!(reach > 0) || round.damageScale < 0.001) return true;
    const origin = round.origin;
    const d = round.d;
    const hit = raycastVoxels(ctx.solidAt, ...origin, d.x, d.y, d.z, reach);
    // A passenger's own hull never stops their personal weapon.
    const hull = ctx.vehicles?.rayHit(origin, [d.x, d.y, d.z], hit ? hit.t : reach, p.vehicleId ?? null);
    const wallT = hull ? hull.distance : (hit ? hit.t : reach);
    // Exposed crew sit inside their own hull's box: the round may reach them
    // before it leaves that box. Nobody else is ever struck behind the hull.
    const crewT = hull ? Math.max(hull.distance, Math.min(hull.exit ?? hull.distance, hit ? hit.t : reach)) : wallT;
    let minT = 0, stopped = false;
    for (;;) {
      let tgt = nearestVictim(p, origin, d, crewT, ctx, minT, shotProfile.hitRadius, round.hitVictims,
        round.flying ? round.viewAge : p.input?.viewAge);
      if (tgt && hull && tgt.t > hull.distance && tgt.victim.vehicleId !== hull.id) tgt = null;
      const mine = ctx.nearestClaymore?.(origin, d, tgt?.t ?? wallT, minT, shotProfile.hitRadius);
      // An enemy Conquest Recon gadget (spawn beacon, motion sensor) nearer than both stops the round.
      const gadget = ctx.nearestGadget?.(p, origin, d, mine?.t ?? tgt?.t ?? wallT, minT, shotProfile.hitRadius) ?? null;
      // Bullets pop the bubbles they cross without stopping (no soap shield).
      ctx.popBubblesOnRay?.(p, origin, d, minT, gadget ? gadget.t : mine ? mine.t : (tgt?.t ?? wallT), shotProfile.hitRadius);
      if (gadget) {
        path.push({ o: round.segStart, end: along(origin, d, gadget.t) });
        ctx.shootGadget(gadget, p, combatDamage(damageAtDistance(def, round.traveled + gadget.t) * round.damageScale));
        stopped = true;
        break;
      }
      if (mine) {
        path.push({ o: round.segStart, end: along(origin, d, mine.t) });
        ctx.shootClaymore(mine.mine, p);
        stopped = true;
        break;
      }
      if (!tgt) break;
      const point = along(origin, d, tgt.t);
      if (round.playersLeft <= 0) { path.push({ o: round.segStart, end: point }); stopped = true; break; }
      const dist = round.traveled + tgt.t;
      const hs = !!tgt.coreHit && tgt.zone === 'head';
      const radialScale = shotProfile.hitRadius > 0 ? railDamageMult(shotProfile, tgt.radialDistance) : 1;
      const dmg = combatDamage(Math.round(radialScale * damageAtDistance(def, dist) * (hs ? def.headMult : 1)
        * round.damageScale * occupantDamageScale(tgt.victim) * 10) / 10);
      if (tgt.victim.unitBody) tgt.victim.markHit(tgt.zone, point, infantryDamageClass(def), tgt.pose);
      const lethal = tgt.victim.takeDamage(dmg, hs, p, def.id);
      ctx.pushEvent(evHit(p.id, tgt.victim.id, dmg, hs, point, tgt.victim.lastDamage));
      if (lethal) ctx.killPlayer(tgt.victim, p, def.id, hs, {
        longRange: dist >= LONG_RANGE_KILL_DISTANCE,
        noScope: shot.noScope,
        dist,
      });
      chaosHit(p, tgt.victim, point, ctx);
      round.hitVictims.add(tgt.victim);
      shot.hitVictims.add(tgt.victim);
      round.playersLeft--;
      if (!def.pierce?.players) { path.push({ o: round.segStart, end: point }); stopped = true; break; }
      round.damageScale *= shot.playerFalloff;
      round.power *= shot.playerFalloff;
      minT = tgt.t + 0.001;
    }
    if (stopped) {
      collectNearMisses(p, origin, path[path.length - 1].end, ctx, nearMisses);
      return true;
    }
    if (hull) {
      const point = along(origin, d, hull.distance);
      // A def hullDamage (CR-6 LONGBOW) replaces the body damage curve against hulls.
      const raw = (Number.isFinite(def.hullDamage) ? def.hullDamage : damageAtDistance(def, round.traveled + hull.distance)) * round.damageScale,
        cls = infantryDamageClass(def);
      if (!ctx.vehicles.titans?.riderHit(p, hull.vehicle, { point, raw, cls }, def.id)) ctx.vehicles.damage(hull.id, raw, p,
        { cls, point });
      path.push({ o: round.segStart, end: point });
      collectNearMisses(p, origin, point, ctx, nearMisses);
      return true;
    }
    if (!hit && round.flying) {
      // The chord ends in open air: the arc continues next tick.
      const end = along(origin, d, reach);
      collectNearMisses(p, origin, end, ctx, nearMisses);
      round.origin = end;
      round.traveled += reach;
      return !(HITSCAN_REACH - round.traveled > 0);
    }
    // Keep empty-sky presentation finite without limiting the damage ray.
    const endT = hit ? hit.t : Math.min(reach, 180);
    const point = along(origin, d, endT);
    const segment = { o: round.segStart, end: point };
    path.push(segment);
    // Damage reach may be infinite. Bound the suppression segment by the
    // furthest current player, rather than the shorter tracer presentation.
    let suppressionReach = hit ? hit.t : 0;
    if (!hit) for (const v of ctx.entities.values()) {
      suppressionReach = Math.max(suppressionReach,
        Math.hypot(v.x - origin[0], v.y + 1.05 - origin[1], v.z - origin[2]) + 2);
    }
    collectNearMisses(p, origin, along(origin, d, Math.min(reach, suppressionReach)), ctx, nearMisses);
    if (!hit) return true;
    segment.hit = { x: hit.x, y: hit.y, z: hit.z, nx: hit.nx, ny: hit.ny, nz: hit.nz };
    if (hit.y <= 0) return true;
    const type = ctx.getBlock(hit.x, hit.y, hit.z);
    const struck = hit.mat ?? type; // A shaped cell can be struck in another material than its block id.
    segment.hit.type = struck; // The block may already be gone when its impact reaches the client.
    const exit = voxelExitDistance(origin, d, hit);
    const dot = d.x * hit.nx + d.y * hit.ny + d.z * hit.nz;
    const result = bulletMaterialImpact({ type: struck, power: round.power,
      damage: damageAtDistance(def, round.traveled + hit.t) * round.damageScale,
      hp: contactHp(hit.x, hit.y, hit.z, type, struck, ctx),
      incidence: hit.nx || hit.ny || hit.nz ? Math.abs(dot) : 1,
      thickness: exit - hit.t, bounces: round.bounces });
    damageBlock(hit.x, hit.y, hit.z, type, result.damage, ctx, p?.id,
      ctx.fineDamage ? impactAt(hit, point, [d.x, d.y, d.z], type) : null);
    segment.action = result.action;
    round.power = result.power;
    round.damageScale *= result.damageScale;
    if (result.action === 'stop') return true;
    let consumed;
    if (result.action === 'ricochet') {
      round.bounces++;
      round.d = { x: d.x - 2 * dot * hit.nx, y: d.y - 2 * dot * hit.ny, z: d.z - 2 * dot * hit.nz };
      round.origin = point.map((value, i) => value + round.d[AXES[i]] * BULLET_RULES.epsilon);
      consumed = hit.t + BULLET_RULES.epsilon;
    } else {
      consumed = exit + BULLET_RULES.epsilon;
      round.origin = along(origin, d, consumed);
    }
    round.traveled += consumed;
    round.segStart = round.origin;
    round.contacts++;
    legLeft -= consumed;
  }
  return true;
}

/**
 * Launch a flying round (`def.ballistic`): it leaves the eye with the zeroed
 * bore elevation and walks one chord of its arc per tick. The first chord
 * resolves in the firing tick; the room's `flyingRounds` list carries the rest
 * (`stepFlyingRounds`). A context without that list (unit harnesses) flies the
 * whole arc at once against the current poses.
 *
 * Lag compensation: every chord tests bodies rewound by the shooter's view age
 * at the trigger, so at flight time τ the round meets each body where the
 * shooter's screen showed it τ after the shot, exactly as the local streak
 * flies. Bots shoot the live world, as with hitscan.
 */
function launchFlyingRound(p, def, ballistic, shot, oEye, dir, charge01, chargeMult, ctx) {
  const launch = ballisticLaunch(ballistic, oEye, dir);
  const round = createRound(def, shot, oEye, dir, charge01, chargeMult);
  Object.assign(round, {
    owner: p, def, ballistic, flying: true, roundId: p.shotSeq,
    viewAge: p.bot ? undefined : p.input?.viewAge,
    vx: launch.vx, vy: launch.vy, vz: launch.vz,
    age: 0, segAge: 0,
  });
  if (stepFlyingRound(round, BALLISTIC_STEP_S, ctx)) { finishFlyingRound(round, ctx); return; }
  if (Array.isArray(ctx.flyingRounds)) { ctx.flyingRounds.push(round); return; }
  while (!stepFlyingRound(round, BALLISTIC_STEP_S, ctx));
  finishFlyingRound(round, ctx);
}

/** Presentation polyline cut: one straight segment per eighth of a second of arc. */
const FLYING_SEGMENT_S = 0.125;

/** Advance one flying round by `dt` seconds; true once it has stopped or expired. */
function stepFlyingRound(round, dt, ctx) {
  const owner = round.owner;
  // A departed shooter's rounds vanish with them (no kill credit to a ghost).
  if (!owner.structure && ctx.entities?.get && ctx.entities.get(owner.id) !== owner) {
    round.cancelled = true;
    return true;
  }
  const g = round.ballistic.gravity;
  const cx = round.vx * dt, cy = round.vy * dt - 0.5 * g * dt * dt, cz = round.vz * dt;
  const length = Math.hypot(cx, cy, cz);
  if (!(length > 0)) return true;
  round.d = { x: cx / length, y: cy / length, z: cz / length };
  const bounces = round.bounces;
  const stopped = walkRoundLeg(owner, round.def, round, length, ctx);
  round.age += dt;
  if (stopped) return true;
  if (round.bounces !== bounces) {
    // A ricochet keeps the speed and leaves along the reflected chord.
    const speed = Math.hypot(round.vx, round.vy, round.vz);
    round.vx = round.d.x * speed; round.vy = round.d.y * speed; round.vz = round.d.z * speed;
  } else {
    round.vy -= g * dt;
  }
  if (round.age >= round.ballistic.maxFlightS - 1e-9 || round.origin[1] < -4) {
    round.path.push({ o: round.segStart, end: round.origin });
    return true;
  }
  if (round.age - round.segAge >= FLYING_SEGMENT_S - 1e-9) {
    round.path.push({ o: round.segStart, end: round.origin });
    round.segStart = round.origin;
    round.segAge = round.age;
  }
  return false;
}

const roundPoint = (point) => point.map((value) => Math.round(value * 100) / 100);

/** Settle a finished round: suppression for its near misses and the resolved path for clients. */
function finishFlyingRound(round, ctx) {
  if (round.cancelled) return;
  const { shot } = round;
  applyNearMisses(shot.nearMisses, shot.hitVictims, ctx);
  ctx.pushEvent(evBullet(round.owner.id, round.def.id,
    round.path.map((segment) => ({ ...segment, o: roundPoint(segment.o), end: roundPoint(segment.end) })),
    [...shot.hitVictims].map((victim) => victim.id), round.roundId));
}

/**
 * Advance every in-flight round of a room by one tick, before this tick's new
 * shots launch. Finished rounds leave the list in place (no allocation).
 */
export function stepFlyingRounds(rounds, dt, ctx) {
  if (!rounds?.length) return;
  let keep = 0;
  for (let i = 0; i < rounds.length; i++) {
    const round = rounds[i];
    if (stepFlyingRound(round, dt, ctx)) finishFlyingRound(round, ctx);
    else rounds[keep++] = round;
  }
  rounds.length = keep;
}

/**
 * One mounted hitscan round (coax, HMG, door gun, jet cannon), extracted from
 * the infantry pellet loop. `dir` is an [x,y,z] unit vector; `weapon` is a
 * VEHICLE_WEAPONS entry (damage, cls, range, headMult). Player victims are
 * rewound for human shooters exactly like infantry fire; hulls are not.
 * The firing hull (`vehicleId`) never stops its own round. Returns the end
 * point, the voxel contact and what was hit, for the shoot event path.
 * `source` is the muzzle a victim's hit names (a piercing beam restarts `origin`
 * behind each body it passes); the shooter may stand elsewhere (auto-titans).
 */
export function fireMountedRay(owner, origin, dir, weapon, ctx, { vehicleId = owner?.vehicleId ?? null, source = origin } = {}) {
  const d = { x: dir[0], y: dir[1], z: dir[2] }, reach = Number.isFinite(weapon.range) ? weapon.range : 300;
  const hit = raycastVoxels(ctx.solidAt, ...origin, d.x, d.y, d.z, reach);
  const wallT = hit ? hit.t : reach;
  const hull = ctx.vehicles?.rayHit?.(origin, dir, wallT, vehicleId) ?? null;
  const limit = hull ? Math.max(hull.distance, Math.min(hull.exit ?? hull.distance, wallT)) : wallT;
  let target = nearestVictim(owner, origin, d, limit, ctx);
  if (target && hull && target.t > hull.distance && target.victim.vehicleId !== hull.id) target = null;
  const at = t => [origin[0] + d.x * t, origin[1] + d.y * t, origin[2] + d.z * t];
  const nearMisses = new Map(), hitVictims = new Set();
  let end, result;
  const shield = ctx.shieldRay?.(owner, origin, d, target?.t ?? hull?.distance ?? wallT) ?? null;
  if (shield) {
    end = at(shield.t);
    ctx.shootGadget(shield, owner, combatDamage(weapon.damage));
    result = { end };
  } else if (target) {
    end = at(target.t);
    const headshot = !!target.coreHit && target.zone === 'head';
    const damage = combatDamage(Math.round((weapon.infantryDamage ?? weapon.damage) * (headshot ? weapon.headMult ?? 1 : 1) * occupantDamageScale(target.victim) * 10) / 10);
    if (target.victim.unitBody) target.victim.markHit(target.zone, end, weapon.cls, target.pose);
    const lethal = target.victim.takeDamage(damage, headshot, owner, weapon.key);
    ctx.pushEvent(Object.assign(evHit(owner.id, target.victim.id, damage, headshot, end, target.victim.lastDamage),
      { from: hitFrom(source[0], source[2]) }));
    if (lethal) ctx.killPlayer(target.victim, owner, weapon.key, headshot, { longRange: target.t >= LONG_RANGE_KILL_DISTANCE, noScope: false, dist: target.t });
    hitVictims.add(target.victim);
    result = { end, victimId: target.victim.id };
  } else if (hull) {
    end = at(hull.distance);
    ctx.vehicles.damage(hull.id, weapon.damage, owner, { cls: weapon.cls, point: end });
    result = { end, vehicleId: hull.id };
  } else {
    end = at(hit ? hit.t : Math.min(reach, 180));
    result = { end };
    if (hit) {
      result.hit = { x: hit.x, y: hit.y, z: hit.z, nx: hit.nx, ny: hit.ny, nz: hit.nz };
      if (hit.y > 0 && ctx.setBlock && ctx.blockHp) {
        const type = ctx.getBlock(hit.x, hit.y, hit.z);
        damageBlock(hit.x, hit.y, hit.z, type, weapon.damage, ctx, owner?.id,
          ctx.fineDamage ? impactAt(hit, end, dir, type) : null);
      }
      // A mounted round on a voxel reaches the mode as a radius-0 blast on that voxel
      // (Conquest map event targets that sustained HMG / cannon fire wears down).
      ctx.onBlast?.([hit.x + 0.5, hit.y + 0.5, hit.z + 0.5], { key: weapon.key ?? null, radius: 0, ownerId: owner?.id ?? null, bullet: true });
    }
  }
  if (ctx.entities) {
    collectNearMisses(owner, origin, end, ctx, nearMisses);
    applyNearMisses(nearMisses, hitVictims, ctx);
  }
  return result;
}
