import { BreathHold, recoverConditions, steadyEligible } from '../../shared/conditions.js';
import { advanceReload, reloadPhase } from '../../shared/reload.js';
// Authoritative movement, collision, timers, and hidden-condition integration.

import { PRONE, stanceHeight } from '../../shared/player-stance.js';
import { leanBlocked, leanInput, stepBodyLean } from '../../shared/player-lean.js';
import { CONDITION_RULES } from '../../shared/combatmath.js';
import { ladderContact } from '../../shared/worlddata.js';
import { clamp01 } from './player.js';
import { PHYSICS, MOVEMENT_RULES, SWIM_RULES, fluidContact, swimVerticalVelocity, slidePlayerAxis, solidBelow, stepPlayerProne, canClimb, canStartVault, findVault, findSwimExit, stepVault, swimStepAhead } from '../../shared/player-movement.js';
import { slideTerrainAxis, settleStepDown } from '../../shared/terrain-steps.js';
import { slideContact, stepSlideRide } from '../../shared/slide-rules.js';
import { slidePlayerVehicleAxis, constrainPlayerVehicleMotion } from '../../shared/player-vehicle-collision.js';
import { CHUTE, stepChuteState, stepChuteVelocity } from '../../shared/parachute.js';
import { createPilotState, pilotJumpSeq, pilotPreStep, pilotSpeedFor, pilotAccel, pilotVertical, pilotPostCollide,
  resetPilotMotion } from '../../shared/pilot-movement.js';

// Shooter-side rewind reads up to maxViewAgeMs (450 ms) back; at 60 Hz that
// needs 27 samples, so 32 keeps a full window plus headroom.
const HISTORY_SAMPLES = 32;

const WALK_SPEED = PHYSICS.walk;
const SPRINT_SPEED = PHYSICS.sprint;
const CROUCH_SPEED = PHYSICS.crouch;
const JUMP_VELOCITY = PHYSICS.jump;
const GRAVITY = PHYSICS.gravity;
const ACCEL_GROUND = PHYSICS.accelGround;
const ACCEL_AIR = PHYSICS.accelAir;

const COYOTE_S = MOVEMENT_RULES.coyoteS;
const CONCUSSED_SPEED_MULT = MOVEMENT_RULES.concussedSpeedMult;
const LADDER_UP_SPEED = MOVEMENT_RULES.ladderUp;
const LADDER_DOWN_SPEED = MOVEMENT_RULES.ladderDown;
const TERMINAL_VY = MOVEMENT_RULES.terminalVy;
const DEAD_FALL_Y = -24;
const IDLE_KEYS = Object.freeze({});

/** Advance weapon, deploy, coyote, bloom, and reload timers. */
export function updateTimers(p, dt) {
  if (p.quickMeleeT > 0) p.quickMeleeT = Math.max(0, p.quickMeleeT - dt);
  p.cooldown = Math.max(-dt, p.cooldown - dt);
  if (p.deployT > 0) p.deployT = Math.max(0, p.deployT - dt);
  if (p.coyote > 0) p.coyote -= dt;
  const def = p.def;
  if (p.bloom > 0) p.bloom = Math.max(0, p.bloom - def.bloomRecover * dt);

  if (p.reloading) {
    // Older fixtures may supply only the legacy magazine timer.
    p.reloadState ??= { staged: false, seconds: Math.max(0, p.reloadT), elapsed: 0, done: false };
    const ammo = { mag: p.mag[p.weapon], reserve: p.reserve[p.weapon] };
    advanceReload(p.reloadState, def, ammo, dt, p.infiniteMagazines);
    p.mag[p.weapon] = ammo.mag;
    p.reserve[p.weapon] = ammo.reserve;
    p.reloadT = Math.max(0, p.reloadState.seconds - p.reloadState.elapsed);
    p.reloadStage = reloadPhase(p.reloadState);
    if (p.reloadState.done) clearReload(p);
  }
}

export function clearReload(p) {
  p.reloading = false;
  p.reloadState = null;
  p.reloadT = 0;
  p.reloadStage = null;
  p.reloadLoose = 0;
}

/** A reload request carrying a client sequence id (acknowledged via `reloadAck`). */
export function reloadIdentified(inp) {
  return Number.isSafeInteger(inp?.reloadId) && inp.reloadId > 0;
}

/**
 * A new reload request this tick: an unacknowledged id, or a legacy press edge.
 * Movement reserves the hands and weapon intent starts the reload from this one
 * predicate, so it must be read before `reloadPrev` is updated.
 */
export function reloadRequestEdge(p, inp) {
  return !!inp?.reload && (reloadIdentified(inp) ? inp.reloadId > (p.reloadAck || 0) : !p.reloadPrev);
}

/** Advance pain, panic, and exhaustion after movement for this tick. */
export function updateCondition(p, dt) {
  const keys = p.input?.keys || IDLE_KEYS;
  p.breath ??= new BreathHold();
  const breath = p.breath.update(dt, {
    pressed: !!keys.sprint,
    eligible: steadyEligible({
      alive: p.state === 'alive', grounded: p.grounded,
      stationary: Math.hypot(p.vx, p.vz) < 0.18 && !keys.f && !keys.b && !keys.l && !keys.r && !keys.jump,
      ads: p.adsT,
      handlingAllowed: p.ads && !p.reloading && !p.vault && p.deployT <= 0 &&
        !p.input?.grenadeHandling && !p.grenadeHandlingQueued && !p.input?.reload &&
        (!Number.isInteger(p.input?.switchTo) || p.input.switchTo === p.weapon),
    }),
  });
  recoverConditions(p, dt, { hp: p.hp, burning: p.burning, sprinting: p.sprint,
    holdingBreath: breath.holdingBreath, crouching: p.crouch || p.proneT > 0 });
  // Bastion juggernauts ignore suppression: their aim never degrades under fire.
  if (p.noPanic) p.panic = 0;
}

function slideAxis(player, axis, amount, solidAt, mapMeta = null, canStep = false, vehicles = []) {
  const height = stanceHeight(PHYSICS.height, player.proneT);
  const start = player[axis];
  const terrainCollision = canStep
    ? slideTerrainAxis(player, axis, amount, solidAt, mapMeta, true, height)
    : slidePlayerAxis(player, axis, amount, solidAt, height);
  const collided = slidePlayerVehicleAxis(player, axis, start, vehicles, height) || terrainCollision;
  if (collided) player[`v${axis}`] = 0;
  return collided;
}

function stepPlayerLean(p, request, dt, solidAt) {
  p.leanT = stepBodyLean(p.leanT || 0, request, dt, solidAt,
    { x: p.x, z: p.z, eyeY: p.uprightEyeY ?? p.eyeY, yaw: p.yaw, crouch: p.crouch, scale: p.bodyScale || 1 });
}

function recordPose(p, now) {
  p.hist.push({ x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch,
    crouch: p.crouch, proneT: p.proneT, leanT: p.leanT || 0, ads: p.ads, reloading: p.reloading, weapon: p.weapon,
    vx: p.vx, vz: p.vz, bodyScale: p.bodyScale, combatBox: p.combatBox, t: now });
  // Bastion vehicles rewind their hull boxes, not a humanoid body.
  if (p.npcVehicle) Object.assign(p.hist.at(-1), { npcVehicle: true, npcRole: p.npcRole });
  if (p.hist.length > HISTORY_SAMPLES) p.hist.shift();
}

/**
 * Integrate one living entity for one fixed simulation step.
 *
 * ctx = { solidAt(x,y,z), fluidAt?(x,y,z), mapMeta, now, movementLocked,
 *         onFall(entity, reason), airRules?, onLand?(entity, impactSpeed) } where
 *         reason is 'invalid' (non-finite state) or 'void'. With `airRules`
 *         (Conquest) the parachute and ejection seat fly (shared/parachute.js)
 *         and every landing reports its downward impact speed to `onLand`.
 */
export function stepMovement(p, dt, ctx) {
  const inp = p.input;

  // NaN paranoia: corrupted state never propagates.
  if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) {
    ctx.onFall(p, 'invalid');
    return;
  }

  if (inp) { p.yaw = inp.yaw; p.pitch = inp.pitch; }
  p.ads = !!inp?.wantAds && !inp?.grenadeHandling && !p.grenadeHandlingQueued && !(p.quickMeleeT > 0) && p.deployT <= 0;
  const previousAdsT = p.adsT;
  const adsStep = dt / Math.max(0.001, p.def.adsTime);
  p.adsT = Math.max(0, Math.min(1, p.adsT + (p.ads ? adsStep : -adsStep)));

  if (ctx.movementLocked) {
    p.vault = null;
    p.jumpWasHeld = !!inp?.keys?.jump;
    p.vx = 0;
    p.vy = 0;
    p.vz = 0;
    p.crouch = false;
    p.proneT = stepPlayerProne(p.proneT, false, dt, ctx.solidAt, p);
    stepPlayerLean(p, 0, dt, ctx.solidAt);
    p.sprint = false;
    p.coyote = 0;
    p.grounded = solidBelow(ctx.solidAt, p.x, p.y, p.z);
    p.chute = CHUTE.none;
    if (ctx.pilotRules && p.pilot) { resetPilotMotion(p.pilot); pilotJumpSeq(p.pilot, inp?.jumpSeq, true); }
    recordPose(p, ctx.now);
    return;
  }

  const kf = inp ? inp.keys : IDLE_KEYS;
  // Titanfall pilot state (shared/pilot-movement.js); the jumpSeq counter keeps short presses (§3.6).
  const pilot = ctx.pilotRules && !p.npcRole ? (p.pilot ??= createPilotState()) : null;
  const seqPress = pilot ? pilotJumpSeq(pilot, inp?.jumpSeq) : false;
  const jumpPressed = (!!kf.jump && !p.jumpWasHeld) || seqPress;
  p.jumpWasHeld = !!kf.jump;
  const fwdAmt = (kf.f ? 1 : 0) - (kf.b ? 1 : 0);
  const strafe = (kf.r ? 1 : 0) - (kf.l ? 1 : 0);
  const ladderHere = ladderContact(ctx.mapMeta, p.x, p.y, p.z, 0, ctx.solidAt);
  const swimming = fluidContact(ctx.fluidAt, p.x, p.y, p.z);
  // A water slide carries the body on rails: a swimmer never starts a ride,
  // but a rider keeps sliding through the splash lane to the end of the path.
  const ride = swimming && !p.slide ? null : slideContact(ctx.mapMeta, p.x, p.y, p.z, p.slide);
  // Movement precedes weapon intents. Reserve hands for a valid new reload
  // immediately, but do not keep blocking on an already acknowledged request.
  const reloadEdge = reloadRequestEdge(p, inp);
  // R on the RIPTIDE only turns discs home and never occupies the hands.
  const pendingReload = reloadEdge && p.def.mode !== 'melee' && !p.def.glaive &&
    p.mag?.[p.weapon] < p.def.magSize && (p.infiniteMagazines || p.reserve?.[p.weapon] > 0);
  const chuteBefore = ctx.airRules ? p.chute | 0 : CHUTE.none;
  const handsFree = !chuteBefore && canClimb({ reloading: p.reloading || pendingReload,
    grenadeHandling: inp?.grenadeHandling || p.grenadeHandlingQueued,
    quickMelee: p.quickMeleeT > 0 || !!p.quickMeleeQueued,
    deploying: p.deployT > 0, healing: p.medkit?.active });
  if (!handsFree) p.vault = null;
  p.proneT = stepPlayerProne(p.proneT, !!ride || (!!kf.prone && !p.vault && !ladderHere), dt, ctx.solidAt, p);
  const low = !!kf.prone || p.proneT > 0;
  p.crouch = !!kf.crouch;
  p.sprint = !!kf.sprint && fwdAmt > 0 && !p.crouch && !low && !p.ads;
  stepPlayerLean(p, leanBlocked({ sprint: kf.sprint, forward: fwdAmt > 0, crouch: p.crouch, prone: low,
    swimming, vaulting: !!p.vault, ladder: ladderHere, riding: !!ride }) ? 0 : leanInput(kf), dt, ctx.solidAt);

  // Normalized wish direction prevents diagonal movement from gaining speed.
  const movementYaw = Number.isFinite(inp?.viewYaw) ? inp.viewYaw : p.yaw;
  let wx = 0, wz = 0;
  if (fwdAmt !== 0 || strafe !== 0) {
    const sy = Math.sin(movementYaw), cy = Math.cos(movementYaw);
    wx = -sy * fwdAmt + cy * strafe;
    wz = -cy * fwdAmt - sy * strafe;
    const length = Math.hypot(wx, wz);
    wx /= length; wz /= length;
  }
  p.swimming = swimming;
  if (ride) {
    p.vault = null;
    p.chute = CHUTE.none;
    const previous = { x: p.x, y: p.y, z: p.z };
    const velocity = { x: p.vx, y: p.vy, z: p.vz };
    p.slide = stepSlideRide(p, velocity, ride, dt, { x: wx, z: wz });
    p.vx = velocity.x;
    p.vy = velocity.y;
    p.vz = velocity.z;
    if (constrainPlayerVehicleMotion(p, previous, [...(ctx.vehicles || [])])) {
      p.slide = null;
      p.vx = p.vy = p.vz = 0;
    }
    p.grounded = false;
    p.coyote = 0;
    p.sprint = false;
    p.jumpGroundY = null;
    if (pilot) resetPilotMotion(pilot);
    recordPose(p, ctx.now);
    return;
  }
  p.slide = null;
  if (p.grounded) p.jumpGroundY = p.y;
  // Titanfall pilot movement (shared/pilot-movement.js): double jump, wall-jump, slide entry.
  const pilotLadder = handsFree && !low && ladderHere;
  const pilotJump = !!pilot && pilotPreStep(pilot, p, { jump: !!kf.jump && !low, jumpPressed: jumpPressed && !low, crouch: p.crouch,
    wishX: wx, wishZ: wz, yaw: movementYaw, bot: !!p.bot, ladder: pilotLadder, swim: swimming }, ctx, dt);
  const deliberateGrab = !pilotJump && !p.grounded && jumpPressed && !low && !chuteBefore;
  // Pilot mantle: an airborne pilot's automatic grab reaches from the feet, not the takeoff (bots keep the stock grab).
  const reachFromFeet = deliberateGrab || (!!pilot && !p.bot && !p.grounded);
  if (handsFree && !p.vault && swimming) {
    p.vault = findSwimExit(ctx.solidAt, p, { x: wx, z: wz }, !!kf.jump, p.crouch || low, movementYaw);
  } else if (handsFree && !p.vault && !swimming && canStartVault(p.grounded, p.grounded ? kf.jump : deliberateGrab,
      fwdAmt, p.crouch || low, p.y, p.jumpGroundY)) {
    p.vault = findVault(ctx.solidAt, p, { x: wx, z: wz },
      reachFromFeet ? p.y : p.jumpGroundY, movementYaw, reachFromFeet ? 0 : 1);
  }
  if (ctx.airRules) {
    // A ledge grab wins over opening the canopy; bots never toggle it by hand.
    const next = stepChuteState(p, { jumpPressed: jumpPressed && !p.bot && !p.vault && !(p.coyote > 0), auto: !!p.bot,
      blocked: !!p.vault || swimming, dt, solidAt: ctx.solidAt, fluidAt: ctx.fluidAt });
    p.chute = next.chute; p.chuteT = next.chuteT;
  } else if (p.chute) p.chute = CHUTE.none;
  if (p.vault) {
    const previous = { x: p.x, y: p.y, z: p.z };
    const active = stepVault(p, p.vault, dt, ctx.solidAt);
    const hullBlocked = constrainPlayerVehicleMotion(p, previous, [...(ctx.vehicles || [])]);
    p.vx = p.vy = p.vz = 0;
    p.ads = false;
    p.adsT = Math.max(0, previousAdsT - adsStep);
    p.grounded = !active && solidBelow(ctx.solidAt, p.x, p.y, p.z);
    p.coyote = 0;
    if (!active || hullBlocked) p.vault = null;
    if (pilot) resetPilotMotion(pilot);
    recordPose(p, ctx.now);
    return;
  }
  let speed = low ? PRONE.speed : p.crouch ? CROUCH_SPEED : (p.sprint ? SPRINT_SPEED : WALK_SPEED);
  if (swimming) speed = Math.min(speed, SWIM_RULES.speed);
  if (p.npcRole) speed *= p.npcSpeed || 1;
  // A pulse concussion drags the legs: 60% speed until the deadline passes.
  if (Number.isFinite(p.concussedUntil) && p.concussedUntil > ctx.now) speed *= CONCUSSED_SPEED_MULT;
  if (pilot) speed = pilotSpeedFor(pilot, { sprint: !!p.sprint, crouch: !!p.crouch, ads: !!p.ads,
    stim: (p.pilotTac?.stimUntil ?? 0) > ctx.now }, speed);
  const accel = 1 - Math.exp(-(p.grounded ? ACCEL_GROUND * (ctx.bodyRules?.grip ?? 1) : ACCEL_AIR) * dt);
  if (!p.chute && !(pilot && pilotAccel(pilot, p, { x: wx, z: wz, speed, accel, ladder: pilotLadder, swim: swimming }, ctx, dt))) {
    p.vx += (wx * speed - p.vx) * accel;
    p.vz += (wz * speed - p.vz) * accel;
  }

  const onLadder = handsFree && !low && ladderHere;
  const ladderUp = onLadder && (kf.jump || (kf.f && !kf.b));
  const ladderDown = onLadder && !ladderUp && (kf.crouch || (kf.b && !kf.f));
  const ladderDirected = ladderUp || ladderDown;

  if (p.chute === CHUTE.open) {
    const vel = { x: p.vx, y: p.vy, z: p.vz };
    stepChuteVelocity(vel, movementYaw, wx, wz, dt, ctx.chuteDrift);
    p.vx = vel.x; p.vy = vel.y; p.vz = vel.z;
    p.sprint = false;
  } else if (p.chute === CHUTE.seat) {
    // The ejection seat flies ballistic: no air control until the canopy opens.
    p.vy = Math.max(TERMINAL_VY, p.vy - GRAVITY * dt);
  } else if (ladderDirected) {
    p.vy = ladderUp ? LADDER_UP_SPEED : -LADDER_DOWN_SPEED;
    p.grounded = false;
    p.coyote = 0;
  } else if (swimming) {
    p.vy = swimVerticalVelocity(p.vy, !!kf.jump, !!kf.crouch, dt, ctx.fluidAt, p.x, p.y, p.z);
    p.coyote = 0;
  } else if (pilot && pilotVertical(pilot, p, ctx, dt)) {
    // Pilot jumps (ground, double), wallrun and grapple replaced the stock jump and gravity.
    if (pilot.jumped === 1) p.exhaustion = clamp01(p.exhaustion + CONDITION_RULES.exhaustionJumpGain);
  } else {
    // Jump with a short coyote window.
    if (!low && kf.jump && (p.grounded || p.coyote > 0) && p.vy <= 0.01) {
      p.vy = JUMP_VELOCITY;
      p.grounded = false;
      p.coyote = 0;
      p.exhaustion = clamp01(p.exhaustion + CONDITION_RULES.exhaustionJumpGain);
    }
    p.vy = Math.max(TERMINAL_VY, p.vy - GRAVITY * (ctx.bodyRules?.gravity ?? 1) * dt);
  }

  // X and Z always collide. Upward travel crosses the solid tower deck.
  // Downward travel bypasses only while its destination remains in-volume,
  // so the ordinary collision path catches the floor at the ladder foot.
  const canStepTerrain = p.grounded && !kf.jump && !p.vault && !ladderDirected && p.vy <= 0.01;
  const pushX = p.vx, pushZ = p.vz;
  const hitX = slideAxis(p, 'x', p.vx * dt, ctx.solidAt, ctx.mapMeta, canStepTerrain, ctx.vehicles);
  const hitZ = slideAxis(p, 'z', p.vz * dt, ctx.solidAt, ctx.mapMeta, canStepTerrain, ctx.vehicles);
  // A swimmer stopped by an underwater step keeps its push and rides up onto it (as the client).
  if (swimming && !kf.crouch && !ladderDirected && (hitX || hitZ)) {
    const height = stanceHeight(PHYSICS.height, p.proneT);
    if (hitX && swimStepAhead(ctx.solidAt, ctx.fluidAt, p, 'x', pushX, height)) { p.vx = pushX; p.vy = Math.max(p.vy, SWIM_RULES.ledgeRise); }
    if (hitZ && swimStepAhead(ctx.solidAt, ctx.fluidAt, p, 'z', pushZ, height)) { p.vz = pushZ; p.vy = Math.max(p.vy, SWIM_RULES.ledgeRise); }
  }
  // Walking down a ledge on shaped terrain stays on the ground.
  if (canStepTerrain && !onLadder && !swimming && !p.chute) {
    const from = p.y;
    if (settleStepDown(p, ctx.solidAt, stanceHeight(PHYSICS.height, p.proneT))) {
      slidePlayerVehicleAxis(p, 'y', from, ctx.vehicles, stanceHeight(PHYSICS.height, p.proneT));
    }
  }
  const dy = p.vy * dt;
  const impactVy = p.vy, wasAirborne = !p.grounded;
  const ladderBypass = ladderUp
    || (ladderDown && ladderContact(ctx.mapMeta, p.x, p.y + dy, p.z, 0, ctx.solidAt));
  const hitY = ladderBypass ? false : slideAxis(p, 'y', dy, ctx.solidAt, null, false, ctx.vehicles);
  if (ladderBypass) {
    const start = p.y;
    p.y += dy;
    if (slidePlayerVehicleAxis(p, 'y', start, ctx.vehicles)) p.vy = 0;
    if (ladderUp && !ladderContact(ctx.mapMeta, p.x, p.y, p.z, 0, ctx.solidAt)) p.vy = 0;
  }

  // Ground bookkeeping. Upward head impacts are not landings.
  if (!ladderBypass && hitY && dy < 0) {
    p.grounded = true;
  } else if (!ladderBypass && p.vy <= 0.001 && solidBelow(ctx.solidAt, p.x, p.y, p.z)) {
    p.grounded = true;
    p.vy = 0;
  } else {
    if (!ladderDirected && p.grounded) p.coyote = COYOTE_S;
    p.grounded = false;
  }
  if (pilot) pilotPostCollide(pilot, p, ctx, { x: hitX, z: hitZ, y: hitY, dy }, dt);

  if (p.grounded && wasAirborne && !ladderBypass) {
    p.chute = CHUTE.none; p.chuteT = 0;
    // Conquest fall damage: the mode decides from the downward impact speed.
    if (ctx.airRules && impactVy < 0) ctx.onLand?.(p, -impactVy);
  }

  // Keep the authoritative trail used by shooter-side rewind.
  recordPose(p, ctx.now);

  if (p.y < DEAD_FALL_Y) ctx.onFall(p, 'void');
}
