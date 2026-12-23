import { isScopeActive, nextScopeZoom } from '../guns/scope-state.js';
import { EYE_HEIGHT, CONDITION_RULES, isScopedWeapon } from '../../../shared/combatmath.js';
import { stanceEye } from '../../../shared/player-stance.js';
import { LEAN, leanBlocked, leanInput, leanPose } from '../../../shared/player-lean.js';
import { canClimb, MOVEMENT_RULES } from '../../../shared/player-movement.js';
import { PlayerPhysics, moveSpeedFor } from '../player-physics.js';
import { getBlock } from '../../../shared/world/client-state.js';
import { FootstepCadence, inLava } from '../audio/footsteps.js';
import { hashInt } from '../util/hash.js';
import { clamp01, clampPitch, easeOut, nowMs, smooth01 } from '../util/math.js';
import { adsLookScale } from '../input-settings.js';
import { grenadeLaunch } from '../../../shared/grenade-rules.js';
import { medkitMovement } from '../../../shared/medkit.js';
import { MedkitState } from './medkit-state.js';
import { recoverConditions } from '../../../shared/conditions.js';
import { fwdFromAngles } from '../util/look.js';
import { withGoreDamage } from '../weapons/gore-profile.js';
import { AimSway } from './aim-sway.js';
import { WeaponAimMotion } from '../guns/weapon-aim.js';
import { resetFirstPersonBody, updateFirstPersonBody } from './first-person-body.js';
import { DeathHeadCam } from './death-head-cam.js';
import { decodeTitanfallPlayer, decodeTitanfallSelf } from '../../../shared/titan-contract.js';

const NO_LEAN = Object.freeze({ x: 0, y: 0, z: 0 });

const DEFAULT_SEND_HZ = 60;
/** The least time between two inputs, whatever is pressed. */
const MIN_SEND_GAP_S = 0.004;
const DEFAULT_FOV = 75;
// Reach 95% of the crouched camera height in about 0.2 seconds.
const CROUCH_CAMERA_FOLLOW = 15;
// How fast the camera catches up after walking up or down a ledge (1/s).
const STEP_CAMERA_DECAY = 14;
const EMPTY_RECONCILE = Object.freeze({ applied: false, transition: null });

// Camera recoil is a critically-ish damped spring driven by velocity impulses rather
// than an instant offset: the kick builds over ~40–60 ms (the frame the round leaves)
// and then the muzzle is walked back down over a weight-scaled recovery. Heavier guns
// use a slower spring, so their recoil lingers and sustained fire piles up more.
const RECOIL_REFERENCE_WEIGHT_KG = 3.4;
const RECOIL_OMEGA_REFERENCE = 24;      // rad/s natural frequency for the reference mass
const RECOIL_OMEGA_RANGE = [14, 34];
const RECOIL_DAMPING_RATIO = 0.82;     // a touch under critical: visible settle bounce
/** Fraction of each pitch kick that stays on the true aim (spray control), radians in. */
const RECOIL_AIM_CLIMB = 0.18;
/** Fraction of each yaw kick that drifts the true aim so patterns matter sideways too. */
const RECOIL_AIM_DRIFT = 0.10;
/** Camera roll coupled to lateral recoil (rad per rad of yaw kick). */
const RECOIL_ROLL_PER_YAW = -0.42;
/** Aim-climb recovery: once fire pauses for the weapon's resetMs, the weapon's `recovery`
 * fraction of the accumulated climb walks back at this rate (1/s). Mouse compensation
 * during the spray is subtracted first, so a controlled spray never over-recovers. */
const RECOIL_RECOVERY_RATE = 11;
const DEFAULT_RECOIL_PROFILE = Object.freeze({ resetMs: 280, recovery: 0.6 });
const AIM_PUNCH_FULL_DAMAGE = 55;
const AIM_PUNCH_MAX_TRAUMA = 1.55;

/** Reconciliation: the authority correction lands on the physics body at once while the
 * camera eases through a decaying visual offset, so corrections never read as a pop. */
const RECONCILE_SNAP_DISTANCE = 3.2;
const RECONCILE_DEAD_ZONE = 0.12;
const RECONCILE_CORRECTION = 0.28;
const RECONCILE_OFFSET_CLAMP = 1.6;
const RECONCILE_OFFSET_DECAY = 13;   // 1/s (~75 ms to settle a small correction)
const RECONCILE_SNAP_DECAY = 7;      // 1/s for a hard snap (~140 ms)
// Titanfall: above this position error the hidden pilot state is adopted from `tfs`.
const PILOT_ADOPT_ERROR = 0.25;
// Titanfall rodeo: a predicted grab waits this long for the authority's mount, and the
// camera glides onto the back at this rate (1/s; ~200 ms) instead of popping.
const RODEO_PENDING_MS = 600;
const RODEO_GLIDE_DECAY = 10;
const NO_PILOT_LERP = Object.freeze({ x: 0, y: 0, z: 0 });

/** Camera FOV that presents `zoom` magnification against `baseFov` (degrees). */
export function fovForZoom(zoom, baseFov = DEFAULT_FOV) {
  const z = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  const base = Number.isFinite(baseFov) ? baseFov : DEFAULT_FOV;
  const half = Math.atan(Math.tan(base * Math.PI / 360) / z);
  return half * 360 / Math.PI;
}

function recoilOmegaFor(weightKg) {
  const weight = Number.isFinite(weightKg) && weightKg > 0 ? weightKg : RECOIL_REFERENCE_WEIGHT_KG;
  const omega = RECOIL_OMEGA_REFERENCE * Math.pow(RECOIL_REFERENCE_WEIGHT_KG / weight, 0.3);
  return Math.max(RECOIL_OMEGA_RANGE[0], Math.min(RECOIL_OMEGA_RANGE[1], omega));
}

/** Velocity impulse that makes an underdamped spring peak at exactly 1 unit of displacement. */
function impulseGainFor(omega, zeta) {
  const damped = omega * Math.sqrt(Math.max(1e-6, 1 - zeta * zeta));
  const peakAt = Math.atan2(damped, zeta * omega) / damped;
  const peak = Math.exp(-zeta * omega * peakAt) * Math.sin(damped * peakAt) / damped;
  return peak > 1e-9 ? 1 / peak : omega;
}

function stepRecoilSpring(spring, omega, dt) {
  const k = omega * omega;
  const c = 2 * RECOIL_DAMPING_RATIO * omega;
  // Preserve normal-frame response, but keep large custom recoil impulses stable
  // during a render hitch by bounding each integration step to 1/240 second.
  const elapsed = Number.isFinite(dt) ? Math.max(0, Math.min(1, dt)) : 0;
  const steps = Math.max(4, Math.ceil(elapsed * 240));
  const h = elapsed / steps;
  for (let i = 0; i < steps; i++) {
    spring.v += (-k * spring.p - c * spring.v) * h;
    spring.p += spring.v * h;
  }
}

function isAllowed(value) {
  return typeof value === 'function' ? !!value() : !!value;
}

function isValidImpact(ev) {
  return !!ev && Number.isFinite(Number(ev.vx)) &&
    Number.isFinite(Number(ev.vy)) && Number.isFinite(Number(ev.vz));
}

/**
 * Owns every piece of mutable first-person player state. The composition root
 * supplies authority decisions and the weapon/network adapters for a frame;
 * neither Game nor another engine host object crosses this seam.
 */
export class LocalPlayer {
  constructor({
    physics = new PlayerPhysics(),
    input,
    sendHz = DEFAULT_SEND_HZ,
    body = null,
    baseFov = DEFAULT_FOV,
    aimSway = new AimSway(),
  } = {}) {
    if (!input || typeof input.consumeDelta !== 'function' || typeof input.getKeys !== 'function') {
      throw new TypeError('LocalPlayer requires an Input-compatible adapter');
    }
    if (!physics || typeof physics.step !== 'function' || typeof physics.eyeY !== 'function') {
      throw new TypeError('LocalPlayer requires a PlayerPhysics-compatible adapter');
    }
    if (!aimSway || typeof aimSway.update !== 'function' || typeof aimSway.reset !== 'function') {
      throw new TypeError('LocalPlayer requires an AimSway-compatible module');
    }

    this.physics = physics;
    this.groundContact = new FootstepCadence();
    this.input = input;
    this.body = body;
    this.baseFov = Number.isFinite(baseFov) ? baseFov : DEFAULT_FOV;
    this.sendHz = Number.isFinite(sendHz) && sendHz > 0 ? sendHz : DEFAULT_SEND_HZ;
    this.aimSway = aimSway;
    this._aim = aimSway.readModel;
    this._weaponAim = new WeaponAimMotion();

    this.view = { yaw: 0, pitch: 0 };
    this.keys = {};
    this.wishDir = { x: 0, z: 0 };
    this._alive = true;
    this._hp = 100;
    this.medkit = new MedkitState();
    this.panic = 0;
    this.burning = 0;
    this.exhaustion = 0;
    this.pain = 0;
    this.spawnProtected = false;
    this.currentSpeedXZ = 0;
    this._recoilSpring = { pitch: { p: 0, v: 0 }, yaw: { p: 0, v: 0 } };
    this._recoilOmega = recoilOmegaFor(RECOIL_REFERENCE_WEIGHT_KG);
    this._recoilProfile = DEFAULT_RECOIL_PROFILE;
    this._climb = { pitch: 0, yaw: 0 };
    this._climbFloor = { pitch: 0, yaw: 0 };
    this._lastRecoilAt = -Infinity;
    this._recovering = false;
    this._reconcileOffset = { x: 0, y: 0, z: 0, decay: RECONCILE_OFFSET_DECAY };
    this._lookScale = 1;
    this._scopeZoom = 0;
    this._cameraCrouch = 0;
    this._localGrenadeThrow = null;
    this.recoilPitch = 0;
    this.recoilYaw = 0;
    this.recoilRoll = 0;
    this.leanViewRoll = 0;
    this.adsT = 0;
    this.wantAds = false;
    this._movementAds = false;   // ADS as the server's sprint gate sees it
    this._concussedS = 0;        // authoritative pulse concussion remaining
    this.scopeActive = false;
    this.deathElapsed = 0;
    this.deathRoll = 0;
    this.deathPitch = 0;
    this.deathSide = 1;
    this.deathHead = new DeathHeadCam();
    /** 0..1 spin of the death head flight; the composition root lowers it for reduced motion. */
    this.deathCamMotion = 1;
    this.sendAccum = 0;
    this._sentPresses = 0;
    this.pendingShotIntent = null;
    this.fireTapLatched = false;
    this._acceptedFireSlot = null;
    this._pendingShotAim = null;
    this._quarryTrigger = null;
    this.grenadeThrowLatched = null; // {charge, cookMs, type, at, grenadeAim} awaiting a network send
    this.grenadeHandling = false;
    this._lastLocalImpact = null;
    this._lastReconciledSnapSeq = null;
    this._gameplayInputEnabled = false;
    this._disposed = false;
    // Titanfall pilot (docs/titanfall.md §4): only read while physics.pilotRules.
    // pilotCamera/pilotAnim/pilotSelfFrameFor/pilotSnapNow are installed by
    // public/js/titanfall/pilot-client.js for the match.
    this._jumpSeq = 0;            // uint8 press counter sent as `jumpSeq` (§3.6)
    this._pilotStim = false;      // tf[3] stimmed, for the predicted speed
    this._pilotRodeo = false;     // tf[5]: prediction off, the body rides the titan
    this._pilotRodeoId = null;    // tf[5] vehicle id
    this._rodeoPending = null;    // { id, until }: a predicted contact grab held until the authority confirms it
    this._rodeoPosed = false;     // the body is on a titan's back (riding or pending): the mount glide is done
    this.rodeoContactFor = null;  // (feet) -> enemy titan id an airborne body grabs (titan-ui.js)
    this.rodeoPoseFor = null;     // (id) -> rider feet on the drawn hull, or null (titan-ui.js)
    this._pilotJumpHeld = false;  // jump key state at the last frame (jumpSeq press edge)
    this._pilotAdoptPending = false;
    this.pilotCamera = null;      // { update(dt, player) -> { roll, fov } }
    this.pilotAnim = null;        // { updateBody(body, dt, player) }
    this.pilotSelfFrameFor = null; // serverNow -> raw `tfs` frame or null
    this.pilotSnapNow = null;     // serverNow of the snapshot being reconciled

    // Reused frame records avoid adding hot-path garbage beyond the objects
    // already produced by Input and the wire payload.
    this._weaponIntents = {
      switchDelta: 0,
      slot: null,
      lastWeapon: false,
      reload: false,
      reloadAt: 0,
      shot: null,
      wantAds: false,
      buyMenuRequested: false,
      blockedByBuyMenu: false,
      fireTap: false,
      fireHeld: false,
      throwGrenade: null,
      grenadeHandling: false,
    };
    this._frame = {
      jumped: false,
      weaponIntents: this._weaponIntents,
      inputSent: false,
      inputPayload: null,
    };
    this._reconcileResult = { applied: true, transition: null };
    this._conditions = {};
    Object.defineProperties(this._conditions, {
      panic: { enumerable: true, get: () => this.panic },
      exhaustion: { enumerable: true, get: () => this.exhaustion },
      pain: { enumerable: true, get: () => this.pain },
    });
    this.input.setGameplayEnabled(false);
  }

  get alive() { return this._alive; }
  /** Titanfall: on an enemy titan's back (tf[5]) or holding a predicted rodeo grab. */
  get pilotRiding() { return this._pilotRodeo || !!this._rodeoPending; }
  get hp() { return this._hp; }
  get conditions() { return this._conditions; }
  get pos() { return this.physics.pos; }
  get eyeY() { return this.physics.eyeY(); }
  get speedXZ() { return this.currentSpeedXZ; }
  get crouchBool() { return !!this.physics._crouching; }
  get gameplayInputEnabled() { return this._gameplayInputEnabled; }
  get weaponAim() { return this._weaponAim.readModel; }
  get shotYaw() { return this.aimYaw + this.recoilYaw + this.weaponAim.yaw; }
  get shotPitch() { return clampPitch(this.aimPitch + this.recoilPitch + this.weaponAim.pitch); }

  get aimYaw() { return this.view.yaw + (this._aim?.yaw || 0); }
  get aimPitch() { return clampPitch(this.view.pitch + (this._aim?.pitch || 0)); }
  get aimMotion() { return this._aim; }
  /** Accumulated aim climb still owed to recovery (radians), for HUD/debug readback. */
  get recoilClimb() { return this._climb; }
  /** Live camera offset left by the last reconciliation, decaying toward zero. */
  get reconcileOffset() { return this._reconcileOffset; }
  /** Current scope magnification (0 when the held weapon has no zoom steps). */
  get scopeZoom() { return this._scopeZoom; }

  setMapMeta(mapMeta = null) {
    this.physics.setMapMeta(mapMeta);
    return this;
  }

  setFirstPersonBody(body = null) {
    this.body = body;
    return this;
  }

  /** World-space boot on this plant, after the current leg and pilot poses. */
  plantedBootPosition() {
    if (!this.body || this.body.disposed) return null;
    const boot = (this.groundContact.side < 0 ? this.body.left : this.body.right)?.boot;
    if (!boot) return null;
    return boot.getWorldPosition(this._bootPosition ??= boot.position.clone());
  }

  setBaseFov(baseFov) {
    if (Number.isFinite(baseFov)) this.baseFov = baseFov;
  }

  /**
   * Mirrors the old input gate exactly: Input is toggled first; local edges
   * are cleared only on an actual enabled -> disabled transition.
   */
  setGameplayInputEnabled(enabled) {
    const next = !!enabled && !this._disposed;
    this.input.setGameplayEnabled(next);
    if (next === this._gameplayInputEnabled) return;
    this._gameplayInputEnabled = next;
    if (next) {
      this.input.consumeBuyMenuRequest();
      return;
    }
    this.medkit.cancel();
    this.keys = {};
    this.wishDir.x = 0;
    this.wishDir.z = 0;
    this._weaponAim.reset(this.aimYaw, this.aimPitch);
    this.pendingShotIntent = null;
    this.fireTapLatched = false;
    this._acceptedFireSlot = null;
    if (this._quarryTrigger === 'held') this._quarryTrigger = 'cancel';
    this._pendingShotAim = null;
    this.grenadeThrowLatched = null;
    this.grenadeHandling = false;
    this._localGrenadeThrow = null;
    this.wantAds = false;
    this.physics._crouching = false;
    this._cameraCrouch = 0;
    this.physics.proneT = 0;
    this.physics.wantProne = false;
    this.physics.leanT = 0;
    this.physics.wantLean = 0;
  }

  spawnAt(x, y, z) {
    if (![x, y, z].every(Number.isFinite)) return false;
    this.groundContact.reset();
    this.physics.pos.x = x;
    this.physics.pos.y = y;
    this.physics.pos.z = z;
    this.physics.vel.x = 0;
    this.physics.vel.y = 0;
    this.physics.vel.z = 0;
    this.physics.grounded = false;
    this.physics.coyote = 0;
    this.physics.vault = null;
    this.physics.jumpGroundY = null;
    this.physics.jumpWasHeld = false;
    this.physics.lastImpulseSeq = 0;
    this.physics.stepOffset = 0;
    this.physics._crouching = false;
    this._cameraCrouch = 0;
    this.physics.proneT = 0;
    this.physics.wantProne = false;
    this.physics.leanT = 0;
    this.physics.wantLean = 0;
    this.physics.resetPilot?.();
    this._pilotAdoptPending = false;
    return true;
  }

  /** Reset all player-owned state when returning to the menu. */
  resetForMenu({ physics = new PlayerPhysics(), body = null, baseFov = this.baseFov } = {}) {
    this.medkit = new MedkitState(this.medkit?.rules);
    if (!physics || typeof physics.step !== 'function' || typeof physics.eyeY !== 'function') {
      throw new TypeError('resetForMenu requires a PlayerPhysics-compatible adapter');
    }
    this.physics = physics;
    this.groundContact.reset();
    this._cameraCrouch = 0;
    this.setGameplayInputEnabled(false);
    this.body = body;
    this.baseFov = Number.isFinite(baseFov) ? baseFov : DEFAULT_FOV;
    this.view.yaw = 0;
    this.view.pitch = 0;
    this.keys = {};
    this.wishDir.x = 0;
    this.wishDir.z = 0;
    this._alive = true;
    this._hp = 100;
    this.panic = 0;
    this.burning = 0;
    this.exhaustion = 0;
    this.pain = 0;
    this.spawnProtected = false;
    this.currentSpeedXZ = 0;
    this._resetRecoil();
    this._resetReconcileOffset();
    this._scopeZoom = 0;
    this._scopeKey = null;
    this.adsT = 0;
    this.wantAds = false;
    this._movementAds = false;
    this._concussedS = 0;
    this.scopeActive = false;
    this.soakUntil = 0;
    this._tttTeleportSeq = null;
    this._portalSeq = null;
    this._jumpSeq = 0;
    this._pilotStim = false;
    this._pilotRodeo = false;
    this._pilotRodeoId = null;
    this._rodeoPending = null;
    this._rodeoPosed = false;
    this._pilotJumpHeld = false;
    this._pilotAdoptPending = false;
    this.pilotSnapNow = null;
    this.deathElapsed = 0;
    this.deathRoll = 0;
    this.deathPitch = 0;
    this.deathSide = 1;
    this.deathHead.stop();
    this.sendAccum = 0;
    this._sentPresses = 0;
    this.pendingShotIntent = null;
    this.fireTapLatched = false;
    this._acceptedFireSlot = null;
    this._quarryTrigger = null;
    this._pendingShotAim = null;
    this.grenadeThrowLatched = null;
    this.grenadeHandling = false;
    this._localGrenadeThrow = null;
    this._lastLocalImpact = null;
    this._lastReconciledSnapSeq = null;
    this._reconcileResult.transition = null;
    this._aim = this.aimSway.reset();
    this._weaponAim.reset(this.aimYaw, this.aimPitch);
  }

  /** State-only half of a local respawn. */
  respawn(ev, {
    spawnProtected = typeof ev?.spawnProtected === 'boolean' ? ev.spawnProtected : true,
  } = {}) {
    if (!ev || ![ev.x, ev.y, ev.z].every(Number.isFinite)) return null;
    this.spawnAt(ev.x, ev.y, ev.z);
    this._alive = true;
    this._hp = 100;
    this.panic = 0;
    this.burning = 0;
    this.exhaustion = 0;
    this.pain = Number.isFinite(ev.pain) ? clamp01(ev.pain) : 0;
    this.spawnProtected = typeof spawnProtected === 'boolean' ? spawnProtected : true;
    this.soakUntil = 0;
    this._lastLocalImpact = null;
    this.deathElapsed = 0;
    this.deathRoll = 0;
    this.deathPitch = 0;
    this.deathHead.stop();
    this._resetRecoil();
    this._resetReconcileOffset();
    this.currentSpeedXZ = 0;
    this.scopeActive = false;
    this.fireTapLatched = false;
    this._acceptedFireSlot = null;
    this._quarryTrigger = null;
    this._pendingShotAim = null;
    this.pendingShotIntent = null;
    this.grenadeThrowLatched = null;
    this.grenadeHandling = false;
    this._localGrenadeThrow = null;
    this.wantAds = false;
    this.adsT = 0;
    this._aim = this.aimSway.reset();
    this._weaponAim.reset(this.aimYaw, this.aimPitch);
    resetFirstPersonBody(this.body);
    return { kind: 'respawn', row: ev };
  }

  /** State-only half of local death; presentation belongs to combat feedback. */
  die(killerId, {
    impact = null,
    damageEvent = null,
    headshot = false,
    id = null,
    killerPos = null,
  } = {}) {
    if (!this._alive) return null;
    this.groundContact.reset();
    const resolvedImpact = impact || this._lastLocalImpact;
    const resolvedHeadshot = !!(headshot || resolvedImpact?.hs);
    this._alive = false;
    this.burning = 0;
    this._hp = 0;
    this.adsT = 0;
    this.scopeActive = false;
    this.spawnProtected = false;
    this.currentSpeedXZ = 0;
    this.deathElapsed = 0;
    this.deathSide = (hashInt(String(id) + '|' + String(killerId || 'world')) & 1) ? 1 : -1;
    this._impulseRecoil(
      resolvedHeadshot ? 0.2 : 0.11,
      this.deathSide * (resolvedHeadshot ? 0.14 : 0.08),
    );
    const goreImpact = withGoreDamage(isValidImpact(resolvedImpact)
      ? resolvedImpact
      : {
        vx: this.physics.pos.x,
        vy: this.physics.pos.y + 1.05,
        vz: this.physics.pos.z,
        hs: resolvedHeadshot,
      }, damageEvent);
    this._lastLocalImpact = null;
    // The camera is the head: it leaves the neck away from whoever took it.
    const pos = this.physics.pos;
    const offset = this._reconcileOffset;
    const eye = { x: pos.x + offset.x, y: this.physics.eyeY() + offset.y, z: pos.z + offset.z };
    const away = killerPos && Number.isFinite(killerPos.x) && Number.isFinite(killerPos.z)
      ? { x: eye.x - killerPos.x, z: eye.z - killerPos.z } : null;
    this.deathHead.start({ ...eye, yaw: this.aimYaw, pitch: this.aimPitch, away,
      side: this.deathSide, headshot: resolvedHeadshot, motion: this.deathCamMotion });
    return {
      kind: 'death',
      neck: { x: eye.x, y: eye.y - 0.2, z: eye.z },
      killerId: killerId || null,
      headshot: resolvedHeadshot,
      impact: resolvedImpact,
      goreImpact,
      deathSide: this.deathSide,
    };
  }

  /**
   * Dead without a death: the server holds this body unspawned (Conquest
   * deploy screen before a spawn). No head camera, recoil kick or gore; the
   * next authoritative alive row respawns it as usual.
   */
  holdUnspawned() {
    if (!this._alive) return false;
    this._alive = false;
    this._hp = 0;
    this.burning = 0;
    this.adsT = 0;
    this.scopeActive = false;
    this.spawnProtected = false;
    this.currentSpeedXZ = 0;
    this.deathElapsed = 0;
    this._lastLocalImpact = null;
    this.deathHead.stop();
    this.medkit.cancel();
    return true;
  }

  /** Apply only the player-state/view half of a non-lethal local hit. */
  applyHit(ev) {
    if (!this._alive || !ev) return null;
    if (ev.dmg > 0) this.medkit.cancel();
    this._lastLocalImpact = ev;
    const rawDamage = Number(ev.dmg);
    const damage = Number.isFinite(rawDamage) ? Math.max(0, rawDamage) : 0;
    const healthDamage = Number.isFinite(ev.healthDamage) ? Math.max(0, ev.healthDamage) : damage;
    const severity = clamp01(damage / 55);
    const injurySeverity = clamp01(healthDamage / 55);
    const painLevel = injurySeverity;
    const headshot = !!ev.hs;
    // Only this hit's post-armor damage moves the aim. Headshots already carry
    // their damage multiplier; old wounds must not amplify a small new hit.
    const trauma = clamp01(healthDamage / AIM_PUNCH_FULL_DAMAGE) * AIM_PUNCH_MAX_TRAUMA;
    const side = (hashInt(`${ev.attacker}|${ev.vx}|${ev.vz}`) & 1) ? 1 : -1;
    this.view.yaw += side * trauma * 0.045;
    this.view.pitch += trauma * 0.052;
    this.view.pitch = clampPitch(this.view.pitch);
    return {
      damage,
      healthDamage,
      severity,
      painLevel,
      headshot,
      trauma,
      side,
      painImpulse: clamp01(severity * 0.12 + injurySeverity * 0.78),
      impact: ev,
    };
  }

  addExhaustion(amount) {
    if (Number.isFinite(amount)) this.exhaustion = clamp01(this.exhaustion + amount);
  }

  /**
   * Weapon recoil, radians. The camera spring peaks at (pitch, yaw) a few frames later
   * and recovers on its own; RECOIL_AIM_CLIMB of the pitch kick stays on the authoritative
   * aim so sustained fire must be pulled down. `weightKg` slows the spring for heavy guns.
   */
  addRecoil(pitch = 0, yaw = 0, weightKg = RECOIL_REFERENCE_WEIGHT_KG, profile = null, now = nowMs()) {
    const p = Number.isFinite(pitch) ? pitch : 0;
    const y = Number.isFinite(yaw) ? yaw : 0;
    this._recoilOmega = recoilOmegaFor(weightKg);
    this._recoilProfile = profile && Number.isFinite(profile.resetMs)
      ? profile
      : DEFAULT_RECOIL_PROFILE;
    // Freeze this shot before its own recoil changes view angles. Keep it until sent.
    if (this._alive) this._pendingShotAim = { yaw: this.shotYaw, pitch: this.shotPitch };
    this._impulseRecoil(p, y);
    if (!this._alive) return;
    // A fresh shot while recovering re-arms the spray: whatever climb is still owed
    // keeps accumulating instead of being written off.
    this._recovering = false;
    this._climbFloor.pitch = 0;
    this._climbFloor.yaw = 0;
    this._lastRecoilAt = Number.isFinite(now) ? now : nowMs();
    if (p !== 0) {
      const climb = p * RECOIL_AIM_CLIMB;
      this.view.pitch = clampPitch(this.view.pitch + climb);
      this._climb.pitch += climb;
    }
    if (y !== 0) {
      const drift = y * RECOIL_AIM_DRIFT;
      this.view.yaw += drift;
      this._climb.yaw += drift;
    }
  }

  /** Walks the owed aim climb back toward its floor once the spray has paused. */
  _stepRecoilRecovery(dt, now) {
    const climb = this._climb;
    if (!this._alive || (climb.pitch === 0 && climb.yaw === 0)) return;
    if (now - this._lastRecoilAt < this._recoilProfile.resetMs) return;
    if (!this._recovering) {
      this._recovering = true;
      const keep = 1 - clamp01(this._recoilProfile.recovery);
      this._climbFloor.pitch = climb.pitch * keep;
      this._climbFloor.yaw = climb.yaw * keep;
    }
    const k = 1 - Math.exp(-dt * RECOIL_RECOVERY_RATE);
    const dPitch = (climb.pitch - this._climbFloor.pitch) * k;
    const dYaw = (climb.yaw - this._climbFloor.yaw) * k;
    this.view.pitch = clampPitch(this.view.pitch - dPitch);
    this.view.yaw -= dYaw;
    climb.pitch -= dPitch;
    climb.yaw -= dYaw;
    if (Math.abs(climb.pitch - this._climbFloor.pitch) < 1e-4 &&
        Math.abs(climb.yaw - this._climbFloor.yaw) < 1e-4) {
      // The remainder becomes permanent aim: the player owns it from here.
      climb.pitch = 0;
      climb.yaw = 0;
      this._climbFloor.pitch = 0;
      this._climbFloor.yaw = 0;
      this._recovering = false;
    }
  }

  /** Scope zoom step: alternate between the optic's full and half magnification. */
  cycleScopeZoom(weaponDef) {
    this._scopeZoom = nextScopeZoom(weaponDef, this._scopeZoom);
    return this._scopeZoom;
  }

  /** Current look-input multiplier (1 at hip, shrinks with ADS zoom). */
  get lookScale() { return this._lookScale; }

  /**
   * One-shot readback of a grenade release accepted this frame
   * (`{charge, cookMs, type, at, grenadeAim}` or null), so presentation can spawn the predicted throw
   * before the authority event returns.
   */
  consumeLocalGrenadeThrow() {
    const pending = this._localGrenadeThrow;
    this._localGrenadeThrow = null;
    return pending;
  }

  /** Peek-lean eye offset; injected physics without a lean stays upright. */
  _leanEyeOffset() {
    return this.physics.leanEyeOffset?.() ?? NO_LEAN;
  }

  /** Launch state for a local throw with the same formula authority applies. */
  grenadeLaunchState(charge, type = 'frag', grenadeAim = null) {
    const dir = fwdFromAngles(grenadeAim?.yaw ?? this.shotYaw, grenadeAim?.pitch ?? this.shotPitch);
    const pos = this.physics.pos;
    const vel = this.physics.vel;
    const lean = this._leanEyeOffset();
    return grenadeLaunch({
      x: pos.x + lean.x, y: pos.y, z: pos.z + lean.z, eyeY: this.physics.eyeY(),
      vx: vel.x, vy: vel.y, vz: vel.z,
      dir, charge, type, solidAt: this.physics._solidAt,
    });
  }

  _impulseRecoil(pitch, yaw) {
    const gain = impulseGainFor(this._recoilOmega, RECOIL_DAMPING_RATIO);
    this._recoilSpring.pitch.v += pitch * gain;
    this._recoilSpring.yaw.v += yaw * gain;
  }

  _resetRecoil() {
    this._recoilSpring.pitch.p = this._recoilSpring.pitch.v = 0;
    this._recoilSpring.yaw.p = this._recoilSpring.yaw.v = 0;
    this._recoilOmega = recoilOmegaFor(RECOIL_REFERENCE_WEIGHT_KG);
    this._climb.pitch = this._climb.yaw = 0;
    this._climbFloor.pitch = this._climbFloor.yaw = 0;
    this._lastRecoilAt = -Infinity;
    this._recovering = false;
    this.recoilPitch = 0;
    this.recoilYaw = 0;
    this.recoilRoll = 0;
  }

  _resetReconcileOffset() {
    this._reconcileOffset.x = this._reconcileOffset.y = this._reconcileOffset.z = 0;
    this._reconcileOffset.decay = RECONCILE_OFFSET_DECAY;
  }

  /**
   * Titanfall rodeo: puts the body on the titan's back (riding: tf[5]; else the
   * predicted grab) on the drawn hull when titan-ui offers that pose, else at
   * `fallback` (the authority's row). The first pose of a ride glides the camera
   * over from where the body was instead of popping.
   */
  _poseRodeo(fallback = null) {
    const id = this._pilotRodeo ? this._pilotRodeoId : this._rodeoPending?.id;
    const at = (id != null && typeof this.rodeoPoseFor === 'function' ? this.rodeoPoseFor(id) : null) ?? fallback;
    if (!at || ![at.x, at.y, at.z].every(Number.isFinite)) return false;
    const pos = this.physics.pos, offset = this._reconcileOffset;
    if (!this._rodeoPosed) {
      offset.x -= at.x - pos.x;
      offset.y -= at.y - pos.y;
      offset.z -= at.z - pos.z;
      offset.decay = Math.min(offset.decay, RODEO_GLIDE_DECAY);
      this._rodeoPosed = true;
    }
    pos.x = at.x; pos.y = at.y; pos.z = at.z;
    this.physics.vel.x = this.physics.vel.y = this.physics.vel.z = 0;
    return true;
  }

  _readLook() {
    const delta = this.input.consumeDelta();
    if (!this._alive) return;
    // Look and movement consume the full input. Carry inertia follows this view
    // later in the frame and only changes the weapon/shot direction.
    const dx = Number(delta.dx) * this._lookScale;
    const dy = Number(delta.dy) * this._lookScale;
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
    this.view.yaw -= dx;
    this.view.pitch -= dy;
    this.view.pitch = clampPitch(this.view.pitch);
    // Pulling down against the climb is compensation the recovery must not undo.
    const climb = this._climb;
    if (climb.pitch > 0 && dy > 0) climb.pitch = Math.max(0, climb.pitch - dy);
    if (climb.yaw !== 0 && Math.sign(dx) === Math.sign(climb.yaw)) {
      climb.yaw = Math.sign(climb.yaw) * Math.max(0, Math.abs(climb.yaw) - Math.abs(dx));
    }
  }

  _sampleMovement(now, intents) {
    const input = this.input;
    const weaponIntents = this._weaponIntents;
    this.keys = input.getKeys();
    weaponIntents.switchDelta = 0;
    weaponIntents.slot = null;
    weaponIntents.lastWeapon = false;
    weaponIntents.quickMelee = false;
    weaponIntents.reload = false;
    weaponIntents.reloadAt = now;
    weaponIntents.shot = this.pendingShotIntent;
    weaponIntents.wantAds = this.wantAds;
    weaponIntents.buyMenuRequested = false;
    weaponIntents.blockedByBuyMenu = false;
    weaponIntents.fireTap = false;
    weaponIntents.fireHeld = false;
    weaponIntents.throwGrenade = null;
    weaponIntents.grenadeHandling = this.grenadeHandling;

    if (input.consumeBuyMenuRequest()) {
      weaponIntents.buyMenuRequested = true;
      const menuOpen = typeof intents.toggleBuyMenu === 'function'
        ? !!intents.toggleBuyMenu()
        : !!intents.buyMenuOpen;
      if (menuOpen) {
        weaponIntents.blockedByBuyMenu = true;
        return weaponIntents;
      }
    }

    const fireAllowed = isAllowed(intents.fireAllowed);
    const meleeAllowed = intents.meleeAllowed == null ? fireAllowed : isAllowed(intents.meleeAllowed);
    const grenadeAllowed = intents.grenadeAllowed == null ? fireAllowed : isAllowed(intents.grenadeAllowed);
    const grenadeThrow = input.consumeGrenadeThrow();
    // Second defence behind Input: a type the player owns none of is never latched.
    // Counts not yet known (null) defer to the authority.
    const grenadeCount = grenadeThrow ? input.getGrenadeCount?.(grenadeThrow.type) : null;
    const grenadeStocked = typeof grenadeCount !== 'number' || grenadeCount > 0;
    if (grenadeThrow && grenadeStocked && grenadeAllowed && this._alive) {
      this.grenadeThrowLatched = {
        charge: grenadeThrow.charge,
        cookMs: grenadeThrow.cookMs,
        type: grenadeThrow.type,
        at: now,
      };
    }
    if (!grenadeAllowed || !this._alive) {
      this.grenadeThrowLatched = null;
      this._localGrenadeThrow = null;
    }
    weaponIntents.throwGrenade = this.grenadeThrowLatched;
    const externalHandling = intents.weaponHandlingAllowed == null || isAllowed(intents.weaponHandlingAllowed);
    this.grenadeHandling = this._alive && grenadeAllowed && (!externalHandling || !!this.grenadeThrowLatched);
    weaponIntents.grenadeHandling = this.grenadeHandling;
    let weaponHandling = !this.grenadeHandling;
    this.wantAds = !!input.wantAdsHeld && weaponHandling;
    weaponIntents.wantAds = this.wantAds;
    weaponIntents.switchDelta = input.consumeWeaponSwitch();
    weaponIntents.slot = input.consumeWeaponSlot();
    weaponIntents.lastWeapon = input.consumeLastWeaponRequest();
    weaponIntents.reload = !!(this.keys.reload && this._alive);
    const quickMelee = !!input.consumeQuickMelee?.();
    const rawFireTap = input.consumeFireTap();
    const medkitPressed = !!input.consumeMedkit?.();
    const conflicts = medkitMovement(this.keys) || this.keys.interact ||
      rawFireTap || input.wantFireHeld || input.wantAdsHeld || quickMelee || weaponIntents.reload ||
      weaponIntents.switchDelta || weaponIntents.slot != null || weaponIntents.lastWeapon ||
      this.grenadeHandling || input.isGrenadeCharging?.() || input.isWeaponWheelOpen?.() ||
      !this._alive || !this._gameplayInputEnabled || !fireAllowed ||
      !this.physics.grounded || this.physics.vault || this.physics.proneT > 0;
    if (conflicts || (medkitPressed && this.medkit.active)) this.medkit.cancel();
    else if (medkitPressed && this._hp < 100 && !intents.weapon?.reloadRequested &&
      !intents.weapon?.isReloading && !intents.weapon?.quickMeleeActive &&
      Math.hypot(this.physics.vel.x, this.physics.vel.z) <= 0.18 && !this.burning) this.medkit.begin();
    if (this.medkit.active) {
      weaponHandling = false;
      this.wantAds = weaponIntents.wantAds = false;
    }
    weaponIntents.medkitActive = this.medkit.active;
    if (!weaponHandling) {
      weaponIntents.switchDelta = 0;
      weaponIntents.slot = null;
      weaponIntents.lastWeapon = false;
      weaponIntents.reload = false;
    }
    weaponIntents.quickMelee = quickMelee && weaponHandling && meleeAllowed && this._alive;
    const fireTap = rawFireTap && weaponHandling;
    const fireHeld = !!input.wantFireHeld && weaponHandling;
    if (fireTap && fireAllowed) this.fireTapLatched = true;
    if (!fireAllowed || !weaponHandling) this.fireTapLatched = false;
    this.pendingShotIntent = {
      tap: fireAllowed && fireTap,
      held: fireAllowed && fireHeld,
    };
    weaponIntents.shot = this.pendingShotIntent;
    weaponIntents.fireTap = fireTap;
    weaponIntents.fireHeld = fireHeld;
    this.physics.wantProne = !!this.keys.prone;
    this.physics._crouching = !!this.keys.crouch;
    this.physics.wantLean = leanBlocked({ sprint: this.keys.sprint,
      forward: this.keys.forward && !this.keys.back, crouch: this.keys.crouch }) ? 0 : leanInput(this.keys);
    return weaponIntents;
  }

  /** A SUDSBLASTER pop soaked the local player: mirror the server's concussion slow. */
  soak(ms) {
    if (!(Number.isFinite(ms) && ms > 0)) return;
    this.soakUntil = Math.max(this.soakUntil || 0, nowMs() + ms);
    // The pop sets the server's concussion; ride the same speedScale path (after the
    // swim/prone caps, applied once) until the snapshot's concussedMs takes over.
    this._concussedS = Math.max(this._concussedS, ms / 1000);
  }

  _stepPrediction(dt, now = nowMs()) {
    const climbAxis = this.keys.forward && !this.keys.back
      ? 1
      : (this.keys.back && !this.keys.forward ? -1 : 0);
    this._concussedS = Math.max(0, this._concussedS - dt);
    this.physics.speedScale = this._concussedS > 0 ? MOVEMENT_RULES.concussedSpeedMult : 1;
    if (this.physics.pilotRules) {
      // Titanfall: the server's sprint gate and stim feed pilotSpeedFor (physics.step
      // adds the post-stance prone gate); every jump press bumps jumpSeq so a tap
      // between two sends still reaches the authority.
      const keys = this.keys, physics = this.physics;
      const ads = !!this._movementAds;
      physics.pilotInput = { sprint: !!keys.sprint && !!keys.forward && !keys.back && !keys.crouch && !ads,
        crouch: !!keys.crouch, ads, stim: this._pilotStim };
      const press = !!keys.jump && !this._pilotJumpHeld;
      this._pilotJumpHeld = !!keys.jump;
      if (this._alive && press) this._jumpSeq = (this._jumpSeq + 1) & 255;
      if (this._rodeoPending && !(this._alive && !this._pilotRodeo && now < this._rodeoPending.until)) this._rodeoPending = null;
      if (this._pilotRodeo || this._rodeoPending || !this._alive) {
        // On a titan's back (or a predicted grab waiting for it) the body rides the drawn
        // hull; the press that jumps off is the authority's, never a predicted double jump.
        physics.jumpWasHeld = !!keys.jump;
        physics.resetPilotStep?.();
        this.currentSpeedXZ = 0;
        if (this._alive) this._poseRodeo();
        return false;
      }
      this._rodeoPosed = false;
      // The authority's fixed 60 Hz step, whatever the display rate.
      if (press) physics.notePilotJumpPress?.();
      const jumped = physics.stepPilotFixed(dt, this.wishDir, moveSpeedFor(keys, this._movementAds), keys.jump,
        climbAxis, this.view.yaw);
      this.currentSpeedXZ = Math.hypot(physics.vel.x, physics.vel.z);
      // Rodeo: an airborne contact with an enemy titan's upper hull is grabbed at once (the
      // authority's rule); the body holds there until the mount arrives, so it never falls past first.
      const grab = !physics.grounded && typeof this.rodeoContactFor === 'function' ? this.rodeoContactFor(physics.pos) : null;
      if (grab != null) {
        this._rodeoPending = { id: grab, until: now + RODEO_PENDING_MS };
        this._poseRodeo();
      }
      return jumped;
    }
    const move = [dt, this.wishDir, moveSpeedFor(this.keys, this._movementAds), this.keys.jump, climbAxis, this.view.yaw];
    // `deckRide`: a deck that moves with soldiers on it takes the step (invasion/extras/strider/deck.js).
    const jumped = !this._alive ? false : this.deckRide ? this.deckRide.step(this.physics, ...move) : this.physics.step(...move);
    this.currentSpeedXZ = Math.hypot(this.physics.vel.x, this.physics.vel.z);
    return jumped;
  }

  _updateWishDirection() {
    const keys = this.keys;
    const forward = (keys.forward ? 1 : 0) - (keys.back ? 1 : 0);
    const right = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    const sin = Math.sin(this.view.yaw);
    const cos = Math.cos(this.view.yaw);
    const wx = forward * -sin + right * cos;
    const wz = forward * -cos + right * -sin;
    const length = Math.hypot(wx, wz);
    this.wishDir = length > 0
      ? { x: wx / length, z: wz / length }
      : { x: 0, z: 0 };
  }

  _lockMovement() {
    this.keys = {
      ...this.keys,
      forward: false,
      back: false,
      left: false,
      right: false,
      jump: false,
      sprint: false,
      crouch: false,
      prone: false,
      leanLeft: false,
      leanRight: false,
      interact: false,
    };
    this.wishDir.x = 0;
    this.wishDir.z = 0;
    this.physics.vel.x = 0;
    this.physics.vel.y = 0;
    this.physics.vel.z = 0;
    this.physics.coyote = 0;
    this.physics.vault = null;
    this.physics.jumpGroundY = null;
    this.physics._crouching = false;
    this._cameraCrouch = 0;
    this.physics.wantProne = false;
    this.physics.wantLean = 0;
    if (this.physics.pilotRules) this.physics.clearPilotMotion?.();
  }

  _updateConditionEstimates(dt, jumped) {
    if (!this._alive) return;
    if (jumped) {
      this.exhaustion = clamp01(this.exhaustion + CONDITION_RULES.exhaustionJumpGain);
    }
    this.burning = Math.max(0, this.burning - dt);
    const sprinting = !!(
      this.keys.sprint && this.keys.forward && !this.keys.back &&
      !this.keys.crouch && !this.keys.prone && !this.physics.proneT && !this.wantAds
    );
    recoverConditions(this, dt, {
      hp: Number.isFinite(this._hp) ? this._hp : 100, burning: this.burning,
      sprinting, holdingBreath: !!this._aim?.holdingBreath,
      crouching: !!this.physics._crouching || this.physics.proneT > 0,
    });
  }

  /** Everything a player can press or set off, one bit each. */
  _presses(intents) {
    const k = this.keys || {}, { weapon } = intents, shot = this.pendingShotIntent;
    return (k.forward ? 1 : 0) | (k.back ? 2 : 0) | (k.left ? 4 : 0) | (k.right ? 8 : 0) | (k.jump ? 16 : 0) | (k.sprint ? 32 : 0)
      | (k.crouch ? 64 : 0) | (k.prone ? 128 : 0) | (k.leanLeft ? 256 : 0) | (k.leanRight ? 512 : 0) | (k.interact ? 1024 : 0)
      | (shot?.held || this.fireTapLatched || this._acceptedFireSlot !== null ? 2048 : 0) | (this.wantAds ? 4096 : 0)
      | (weapon?.quickMeleeRequest ? 8192 : 0) | (weapon?.isReloading ?? weapon?.reloadState ? 16384 : 0)
      | (this.grenadeThrowLatched ? 32768 : 0) | (this.grenadeHandling ? 65536 : 0) | (this.medkit.pendingId ? 131072 : 0)
      // One of the slots 0..9: another one is always a new press.
      | (Number.isInteger(weapon?.slot) && weapon.slot < 10 ? 1 << (18 + weapon.slot) : 0);
  }

  _sendInputMaybe(dt, intents) {
    // A brief wheel/menu interruption may fall between network sends. Dropping
    // a held field must reach the server before it sees a trigger release.
    if (this._quarryTrigger === 'held' && !isAllowed(intents.fireAllowed)) this._quarryTrigger = 'cancel';
    // 60 slots a second. Something new is not kept waiting for its slot, which takes its place:
    // on a fast screen that is up to 16 ms earlier. A release can wait; the server must see the press first.
    const interval = 1 / this.sendHz, presses = this._presses(intents);
    this.sendAccum += dt;
    const urgent = this.sendAccum >= MIN_SEND_GAP_S && (presses & ~this._sentPresses) !== 0;
    if (this.sendAccum < interval && !urgent) return false;
    this.sendAccum = this.sendAccum < interval ? 0 : this.sendAccum % interval;

    const fireAllowed = isAllowed(intents.fireAllowed);
    const meleeAllowed = intents.meleeAllowed == null ? fireAllowed : isAllowed(intents.meleeAllowed);
    const interactAllowed = isAllowed(intents.interactAllowed);
    const discrete = ['semi', 'bolt', 'pump'].includes(intents.weapon?.def?.mode);
    const predictedDiscrete = discrete && this._discretePrediction;
    const quickMelee = intents.weapon?.quickMeleeRequest;
    const handling = fireAllowed && !this.medkit.active && !intents.weapon?.quickMeleeActive;
    if (!handling) {
      this.fireTapLatched = false;
      this._acceptedFireSlot = null;
    }
    const quarry = intents.weapon?.def?.id === 'quarry';
    const endQuarry = quarry && (this._quarryTrigger === 'tap' || this._quarryTrigger === 'cancel');
    const wantFire = predictedDiscrete
      ? handling && this._acceptedFireSlot === intents.weapon?.slot
      : !!(
      handling && !endQuarry && this.pendingShotIntent &&
      (this.pendingShotIntent.held || this.fireTapLatched)
    );
    const weapon = intents.weapon || null;
    const networkState = typeof intents.getNetworkWeaponState === 'function'
      ? intents.getNetworkWeaponState()
      : null;
    const weaponSlot = Number.isInteger(networkState?.slot)
      ? networkState.slot
      : (Number.isInteger(weapon?.slot) ? weapon.slot : 0);
    const reloading = typeof networkState?.reloading === 'boolean'
      ? networkState.reloading
      : !!(weapon?.isReloading ?? weapon?.reloadState);
    const keys = this.keys || {};
    const payload = {
      keys: {
        forward: !!keys.forward,
        back: !!keys.back,
        left: !!keys.left,
        right: !!keys.right,
        jump: !!keys.jump,
        sprint: !!keys.sprint,
        crouch: !!keys.crouch,
        prone: !!keys.prone,
        leanLeft: !!keys.leanLeft,
        leanRight: !!keys.leanRight,
        interact: !!(interactAllowed && keys.interact),
      },
      yaw: this._pendingShotAim?.yaw ?? this.shotYaw,
      pitch: this._pendingShotAim?.pitch ?? this.shotPitch,
      viewYaw: this.view.yaw,
      wantFire,
      medkitId: this._gameplayInputEnabled ? this.medkit.pendingId : 0,
      cancelMedkit: this.medkit.cancelQueued || !this._gameplayInputEnabled,
      quickMelee: !!(meleeAllowed && this._gameplayInputEnabled && quickMelee),
      meleeAim: quickMelee,
      weapon: weaponSlot,
      wantAds: this._gameplayInputEnabled && handling && this.wantAds,
      scopeZoom: this._scopeZoom || 0,
      reload: this._gameplayInputEnabled && reloading,
      reloadId: networkState?.reloadId || 0,
      throwGrenade: !!(this._gameplayInputEnabled && this.grenadeThrowLatched),
      grenadeHandling: this._gameplayInputEnabled && this.grenadeHandling,
      grenadeCharge: this._gameplayInputEnabled ? (this.grenadeThrowLatched?.charge ?? 0) : 0,
      grenadeType: this._gameplayInputEnabled ? (this.grenadeThrowLatched?.type ?? 0) : 0,
      grenadeCook: this._gameplayInputEnabled ? (this.grenadeThrowLatched?.cookMs ?? 0) : 0,
    };
    if (quarry && this._quarryTrigger === 'cancel') payload.cancelCharge = true;
    if (payload.throwGrenade) payload.grenadeAim = this.grenadeThrowLatched.grenadeAim;
    if (this.physics.pilotRules) payload.jumpSeq = this._jumpSeq;
    const sent = typeof intents.sendInput === 'function'
      ? !!intents.sendInput(payload)
      : false;
    if (sent) {
      // A sub-frame QUARRY tap needs two wire edges. Keep the pre-kick aim
      // through the release even when the server steps between them.
      this._quarryTrigger = quarry && wantFire ? (this.pendingShotIntent.held ? 'held' : 'tap') : null;
      if (this._quarryTrigger !== 'tap') this._pendingShotAim = null;
    }
    if (sent) this._sentPresses = presses;
    if (sent) this.medkit.cancelQueued = false;
    if (sent && payload.quickMelee) weapon.acknowledgeQuickMelee();
    if (sent && wantFire) {
      this.fireTapLatched = false;
      this._acceptedFireSlot = null;
    }
    if (sent && payload.throwGrenade) this.grenadeThrowLatched = null;
    this._frame.inputPayload = payload;
    return sent;
  }

  /**
   * Runs the frozen player-frame order. `onWeaponIntents` executes after all
   * input edges are consumed but before prediction; `beforeSend` is the seam
   * for reload/fire work that must precede the 60 Hz network send. Return a
   * boolean shot result there to send only accepted discrete shots.
   */
  update(dt, now = nowMs(), intents = {}) {
    if (this._disposed) return this._frame;
    this._frame.inputSent = false;
    this._frame.inputPayload = null;
    this._readLook();
    const weaponIntents = this._sampleMovement(now, intents);
    const movementAllowed = intents.movementAllowed == null
      ? true
      : isAllowed(intents.movementAllowed);
    if (!movementAllowed) this._lockMovement();
    if (!weaponIntents.blockedByBuyMenu) this._updateWishDirection();
    if (!weaponIntents.blockedByBuyMenu && typeof intents.onWeaponIntents === 'function') {
      intents.onWeaponIntents(weaponIntents, now);
    }
    this.physics.climbBlocked = !canClimb({
      reloading: intents.weapon?.reloadRequested || intents.weapon?.isReloading,
      grenadeHandling: this.grenadeHandling,
      quickMelee: intents.weapon?.quickMeleeActive || weaponIntents.quickMelee,
      deploying: intents.weapon?.isDeploying,
      healing: this.medkit.active,
    });
    // Authority drops ADS while deploying or mid quick melee and only receives
    // it when handling is allowed, so sprint prediction reads the same gate.
    this._movementAds = this.wantAds && this._gameplayInputEnabled && isAllowed(intents.fireAllowed) &&
      !intents.weapon?.isDeploying && !intents.weapon?.quickMeleeActive;
    const physics = this.physics;
    physics.landingSpeed = null;
    const jumped = this._stepPrediction(dt, now);
    this.groundContact.update(dt, {
      active: this._alive && movementAllowed && !this.pilotRiding && !physics.chute && !physics.slide &&
        !physics.pilot?.wall && !physics.pilot?.slideT,
      speed: this.currentSpeedXZ, grounded: physics.grounded, crouch: physics._crouching, prone: physics.proneT > 0,
      swimming: physics.swimming, swimPhase: this.body?.swimPhase, vaulting: !!physics.vault,
      verticalVelocity: physics.vel.y, landingSpeed: physics.landingSpeed,
    });
    if (this.groundContact.water && inLava(getBlock, physics.pos)) this.groundContact.water = null;
    this._frame.jumped = jumped;
    this._aim = this.aimSway.update(dt, {
      alive: this._alive,
      grounded: this.physics.grounded,
      stationary: this.currentSpeedXZ < 0.18 && !this.keys.forward && !this.keys.back &&
        !this.keys.left && !this.keys.right && !this.keys.jump,
      shift: !!this.keys.sprint,
      crouching: !!this.physics._crouching,
      panic: this.panic,
      pain: this.pain,
      ads: intents.weapon?.adsT ?? this.adsT,
      handlingAllowed: this._gameplayInputEnabled && !this.medkit.active && !this.grenadeHandling &&
        !this.physics.vault && !intents.weapon?.isReloading && !intents.weapon?.reloadRequested &&
        !intents.weapon?.isDeploying && this.wantAds,
      zoom: this._scopeZoom > 0 ? this._scopeZoom : (Number(intents.weapon?.def?.zoom) || 1),
      handling: intents.weapon?.def?.handling,
    });
    this._updateConditionEstimates(dt, jumped);
    const aimWeapon = intents.weapon?.def;
    this._weaponAim.update(dt, {
      weapon: aimWeapon?.id,
      yaw: this.view.yaw,
      pitch: this.view.pitch,
      weightKg: aimWeapon?.weightKg,
      handling: aimWeapon?.handling,
      ads: intents.weapon?.adsT ?? this.adsT,
      sprinting: !this.wantAds && this.keys.sprint && this.currentSpeedXZ > 4.6,
      grounded: this.physics.grounded,
      crouching: this.crouchBool || !!this.physics.proneT,
      vaulting: !!this.physics.vault,
      enabled: !!aimWeapon && this._alive && this._gameplayInputEnabled,
    });
    // Capture release after carry aim settles for this frame and before a shot
    // adds recoil. Prediction and a later network send retain this same ray.
    if (this.grenadeThrowLatched && !this.grenadeThrowLatched.grenadeAim) {
      this.grenadeThrowLatched.grenadeAim = { yaw: this.shotYaw, pitch: this.shotPitch };
      this._localGrenadeThrow = { ...this.grenadeThrowLatched };
    }
    const fired = typeof intents.beforeSend === 'function'
      ? intents.beforeSend(this._frame, now) : undefined;
    // A rejected local click must not become a silent server-only shot when
    // the render clock, bolt cycle, or reload readiness differs from authority.
    this._discretePrediction = typeof fired === 'boolean';
    if (!this._alive || !isAllowed(intents.fireAllowed) || this.grenadeHandling ||
        this._acceptedFireSlot !== intents.weapon?.slot) this._acceptedFireSlot = null;
    if (fired === true && ['semi', 'bolt', 'pump'].includes(intents.weapon?.def?.mode)) {
      this._acceptedFireSlot = intents.weapon.slot;
    }
    this._frame.inputSent = this._sendInputMaybe(dt, intents);
    this._stepRecoilRecovery(dt, now);
    stepRecoilSpring(this._recoilSpring.pitch, this._recoilOmega, dt);
    stepRecoilSpring(this._recoilSpring.yaw, this._recoilOmega, dt);
    this.recoilPitch = this._recoilSpring.pitch.p;
    this.recoilYaw = this._recoilSpring.yaw.p;
    this.recoilRoll = this.recoilYaw * RECOIL_ROLL_PER_YAW;
    return this._frame;
  }

  /**
   * Applies the player-owned portion of one authoritative self row. Weapon
   * reconciliation stays with WeaponState and the composition root.
   */
  reconcile(me, snapSeq, {
    deathEvent = null,
    impact = null,
    id = null,
    killerPos = null,
  } = {}) {
    if (!me) return EMPTY_RECONCILE;
    if (Number.isFinite(snapSeq)) {
      if (this._lastReconciledSnapSeq !== null && snapSeq <= this._lastReconciledSnapSeq) {
        return EMPTY_RECONCILE;
      }
      this._lastReconciledSnapSeq = snapSeq;
    }

    const hp = Number.isFinite(me.hp) ? me.hp : this._hp;
    this.burning = Math.max(0, Number(me.burning) || 0);
    if (this.aimSway.breath && Number.isFinite(me.breathReserve)) {
      this.aimSway.breath.reserve = clamp01(me.breathReserve);
      this.aimSway.breath.exhausted = !!me.breathExhausted;
      this.aimSway.breath.releasedFor = Math.max(0, Number(me.breathReleasedFor) || 0);
    }
    if (Number.isFinite(me.panic)) this.panic = clamp01(me.panic);
    if (Number.isFinite(me.exhaustion)) this.exhaustion = clamp01(me.exhaustion);
    if (Number.isFinite(me.pain)) this.pain = clamp01(me.pain);
    this._concussedS = Number.isFinite(me.concussedMs) ? Math.max(0, me.concussedMs) / 1000 : 0;
    this.spawnProtected = !!me.spawnProtected;

    this._reconcileResult.transition = null;
    const authoritativeAlive = me.state === 'alive' && hp > 0;
    if (authoritativeAlive && !this._alive) {
      this._reconcileResult.transition = this.respawn(me, {
        spawnProtected: !!me.spawnProtected,
      });
      if (Number.isFinite(me.pain)) this.pain = clamp01(me.pain);
      this.spawnProtected = !!me.spawnProtected;
    } else if (!authoritativeAlive && this._alive) {
      this._reconcileResult.transition = this.die(deathEvent?.killer || null, {
        impact,
        damageEvent: deathEvent,
        headshot: !!(deathEvent?.hs || impact?.hs),
        id,
        killerPos,
      });
    }
    this._hp = hp;
    this.medkit.reconcile(me.medkit);
    if (!authoritativeAlive) this.medkit.cancel();
    if (authoritativeAlive && me.impulse) this.physics.adoptImpulse(me.impulse);
    // Conquest parachute / ejection seat: cq[7] (absent while not under a canopy).
    if (authoritativeAlive) this.physics.adoptChute?.(Array.isArray(me.cq) ? me.cq[7] | 0 : 0);
    // Titanfall pilot: stim and rodeo from tf, the grapple anchor tf[6] starts or ends the predicted pull.
    const pilotTf = this.physics.pilotRules && authoritativeAlive ? decodeTitanfallPlayer(me) : null;
    this._pilotStim = !!pilotTf?.stimmed;
    this._pilotRodeo = !!pilotTf?.rodeoVehicleId;
    this._pilotRodeoId = pilotTf?.rodeoVehicleId ?? null;
    if (this._pilotRodeo) this._rodeoPending = null;
    if (pilotTf) this.physics.adoptPilotGrapple?.(pilotTf.grappling ? pilotTf.grapple : null);

    // TTT teleporter returns and map portals both restart prediction at the
    // authoritative body; a portal arrival also adopts the authored heading.
    const tttSeq = me.ttt?.teleport?.seq ?? null;
    const portalSeq = Number.isSafeInteger(me.teleport) && me.teleport > 0 ? me.teleport : null;
    const teleportSeq = tttSeq === null && portalSeq === null ? null : `${tttSeq}:${portalSeq}`;
    if (authoritativeAlive && teleportSeq !== null && teleportSeq !== this._tttTeleportSeq) {
      this.spawnAt(me.x, me.y, me.z);
      this._resetReconcileOffset();
      this.physics.lastImpulseSeq = me.impulse?.seq || 0;
      if (portalSeq !== null && portalSeq !== this._portalSeq && Number.isFinite(me.yaw)) this.view.yaw = me.yaw;
    }
    this._tttTeleportSeq = teleportSeq;
    this._portalSeq = portalSeq;
    if (this._pilotRodeo && [me.x, me.y, me.z].every(Number.isFinite)) {
      // Riding a titan: the body rides the drawn hull at the authority's offset (titan-ui's
      // rodeoPoseFor, every frame), else the row itself; the mount glides the camera over.
      this._poseRodeo(me);
    } else if (this._rodeoPending && authoritativeAlive) {
      // A predicted grab keeps the body on the back until the authority's mount arrives
      // (or the hold lapses and the next row corrects it).
    } else if ([me.x, me.y, me.z].every(Number.isFinite)) {
      const pos = this.physics.pos, at = this.deckRide?.authority(me) ?? me;
      const dx = at.x - pos.x;
      const dy = at.y - pos.y;
      const dz = at.z - pos.z;
      const error = Math.hypot(dx, dy, dz);
      let cx = 0, cy = 0, cz = 0;
      let decay = RECONCILE_OFFSET_DECAY;
      if (error > RECONCILE_SNAP_DISTANCE) {
        cx = dx; cy = dy; cz = dz;
        decay = RECONCILE_SNAP_DECAY;
        this.groundContact.reset();
      } else if (error > RECONCILE_DEAD_ZONE) {
        cx = dx * RECONCILE_CORRECTION;
        cy = dy * RECONCILE_CORRECTION;
        cz = dz * RECONCILE_CORRECTION;
      }
      if (cx !== 0 || cy !== 0 || cz !== 0) {
        pos.x += cx;
        pos.y += cy;
        pos.z += cz;
        // Shaped terrain only: never leave the corrected body inside a tread or thin wall.
        const freed = at === me ? this.physics.unembed?.(me) : null;
        if (freed) {
          cx += freed.x;
          cy += freed.y;
          cz += freed.z;
        }
        if (this._alive) {
          // The camera stays put and eases into the corrected body over the next frames.
          const offset = this._reconcileOffset;
          offset.x -= cx;
          offset.y -= cy;
          offset.z -= cz;
          const magnitude = Math.hypot(offset.x, offset.y, offset.z);
          if (magnitude > RECONCILE_OFFSET_CLAMP) {
            const scale = RECONCILE_OFFSET_CLAMP / magnitude;
            offset.x *= scale;
            offset.y *= scale;
            offset.z *= scale;
          }
          offset.decay = Math.min(offset.decay, decay);
        }
      }
      // Titanfall: a diverged prediction also adopts the hidden pilot state (tfs) of this tick.
      if (this.physics.pilotRules && this._alive && error > PILOT_ADOPT_ERROR) {
        this._pilotAdoptPending = true;
        this._tryAdoptPilot();
      }
    }
    return this._reconcileResult;
  }

  /**
   * The `tfs` frame of the reconciled tick arrived (it trails the tick on the
   * socket): adopt it when that tick's position error asked for it.
   */
  adoptPilotFrame(raw) {
    if (!this._pilotAdoptPending || !raw || raw.s !== this.pilotSnapNow) return false;
    return this._tryAdoptPilot(raw);
  }

  _tryAdoptPilot(raw = null) {
    if (!this._pilotAdoptPending || !this.physics.pilotRules) return false;
    const frameRaw = raw ?? (typeof this.pilotSelfFrameFor === 'function' ? this.pilotSelfFrameFor(this.pilotSnapNow) : null);
    if (!frameRaw) return false;
    this._pilotAdoptPending = false;
    const frame = decodeTitanfallSelf(frameRaw);
    // A press the authority has not consumed yet is newer than the frame: keep the prediction.
    if (!frame || frame.jumpSeqAck !== this._jumpSeq) return false;
    return !!this.physics.adoptPilot?.(frame);
  }

  _stepReconcileOffset(dt) {
    const offset = this._reconcileOffset;
    if (offset.x === 0 && offset.y === 0 && offset.z === 0) return;
    const keep = Math.exp(-Math.max(0, dt) * offset.decay);
    offset.x *= keep;
    offset.y *= keep;
    offset.z *= keep;
    if (Math.hypot(offset.x, offset.y, offset.z) < 0.002) this._resetReconcileOffset();
  }

  /** The camera's remaining lag behind ledge steps, decayed by this frame. */
  _decayStepOffset(dt) {
    let offset = this.physics.stepOffset || 0;
    if (!offset) return 0;
    offset *= Math.exp(-Math.max(0, dt) * STEP_CAMERA_DECAY);
    if (Math.abs(offset) < 0.002) offset = 0;
    this.physics.stepOffset = offset;
    return offset;
  }

  /** Update camera, scope visibility and the first-person body in that order. */
  updateCamera(dt, camera, weaponDef, adsT = this.adsT, baseFov = this.baseFov, scopeActive = null, reducedMotion = false) {
    if (!camera || !weaponDef) return this.scopeActive;
    this.adsT = Number.isFinite(adsT) ? adsT : 0;
    this._stepReconcileOffset(dt);
    const pos = this.physics.pos;
    const offset = this._reconcileOffset;
    const crouchTarget = this.physics._crouching ? 1 : 0;
    this._cameraCrouch += (crouchTarget - this._cameraCrouch) *
      (1 - Math.exp(-CROUCH_CAMERA_FOLLOW * Math.max(0, dt)));
    // Smooth only the visual crouch offset so jumps, stairs and prone keep their timing.
    const crouchDrop = stanceEye(EYE_HEIGHT, false, this.physics.proneT) -
      stanceEye(EYE_HEIGHT, true, this.physics.proneT);
    const cameraEyeY = this.physics.eyeY() + (crouchTarget - this._cameraCrouch) * crouchDrop;
    // Peek lean: the eye swings out with the upper body and the view cants slightly.
    const lean = this._leanEyeOffset();
    const leanRoll = this._alive ? -leanPose(this.physics.leanT) * LEAN.viewRoll : 0;
    // Titanfall pilot camera (public/js/titanfall/pilot-camera.js): wallrun roll and FOV kicks.
    const pilotView = this.physics.pilotRules && this.pilotCamera ? this.pilotCamera.update(dt, this) : null;
    const pilotRoll = this._alive && Number.isFinite(pilotView?.roll) ? pilotView.roll : 0;
    this.leanViewRoll = leanRoll + pilotRoll;
    // Titanfall: the fixed-step pilot prediction presents between its last two steps.
    const lerp = this.physics.pilotRules && this.physics.pilotLerp ? this.physics.pilotLerp : NO_PILOT_LERP;
    // Titanfall: the pilot camera's offset off a wallrun wall / out of a rodeo host's mesh (0 otherwise).
    const pov = this._alive && pilotView ? pilotView : NO_PILOT_LERP;
    // Presentation only: shots and hits still start at the physics eye.
    const stepLag = this._decayStepOffset(dt);
    camera.position.set(pos.x + lean.x + offset.x + lerp.x + (pov.ox ?? 0),
      cameraEyeY + offset.y + lerp.y + (pov.oy ?? 0) + (this._alive ? stepLag : 0),
      pos.z + lean.z + offset.z + lerp.z + (pov.oz ?? 0));
    if (this._alive) {
      this.deathElapsed = 0;
      this.deathRoll = 0;
      this.deathPitch = 0;
    } else {
      this.deathElapsed = Math.min(1.4, this.deathElapsed + dt);
      const head = this.deathHead;
      if (head.active) {
        head.step(dt, this.physics._solidAt ?? ((x, y, z) => this.physics.solid(x, y, z)));
        camera.position.set(head.pos.x, head.pos.y, head.pos.z);
        this.deathPitch = 0;
        this.deathRoll = 0;
      } else {
        const impactT = smooth01(this.deathElapsed / 0.18);
        const collapseT = smooth01(this.deathElapsed / 0.86);
        const settleT = smooth01(this.deathElapsed / 1.22);
        camera.position.y -= 1.48 * collapseT + 0.12 * impactT;
        this.deathPitch = -0.18 * impactT - 0.66 * collapseT + 0.08 * settleT;
        this.deathRoll = this.deathSide * (0.26 * impactT + 1.12 * collapseT);
      }
    }

    this.scopeActive = scopeActive ?? isScopeActive({ weapon: weaponDef.id, scoped: weaponDef.scoped, ads: this.adsT,
      alive: this._alive, vaulting: !!this.physics.vault, grenadeHandling: this.grenadeHandling });
    camera.rotation.order = 'YXZ';
    if (!this._alive && this.deathHead.active) {
      camera.rotation.set(this.deathHead.pitch, this.deathHead.yaw, this.deathHead.roll);
    } else {
      camera.rotation.set(
        this.aimPitch + this.recoilPitch + this.deathPitch,
        this.aimYaw + this.recoilYaw,
        this.deathRoll + this.recoilRoll + leanRoll + pilotRoll,
      );
    }
    const bracedAim = weaponDef.id === 'minigun';
    const adsBlend = easeOut(this.adsT);
    // Bracing the minigun slows all look inputs while retaining immediate response.
    this._lookScale = adsLookScale(camera.fov, baseFov) * (bracedAim ? 1 - 0.25 * adsBlend : 1);
    const scopeKey = `${weaponDef.id}/${weaponDef.attachments?.optic || 'standard'}/${weaponDef.zoom || 0}`;
    if (this._scopeKey !== scopeKey) { this._scopeKey = scopeKey; this._scopeZoom = 0; }
    if (isScopedWeapon(weaponDef)) {
      if (!(this._scopeZoom > 0)) this._scopeZoom = Number(weaponDef.zoom) || 1;
    } else this._scopeZoom = 0;
    const adsFov = this._scopeZoom > 0 ? fovForZoom(this._scopeZoom, baseFov)
      : bracedAim ? fovForZoom(weaponDef.zoom, baseFov)
        : (Number.isFinite(weaponDef.adsFov) ? weaponDef.adsFov : baseFov);
    const stepDt = Math.max(0, Number.isFinite(dt) ? dt : 0);
    const targetFov = baseFov + (adsFov - baseFov) * adsBlend +
      (!this.wantAds && this.keys && this.keys.sprint && this.currentSpeedXZ > 5 ? 4 : 0) +
      (this._alive && Number.isFinite(pilotView?.fov) ? pilotView.fov : 0);
    if (Number.isFinite(targetFov)) camera.fov += (targetFov - camera.fov) * Math.min(1, stepDt * 14);
    camera.updateProjectionMatrix();

    updateFirstPersonBody(
      this.body,
      dt,
      lerp === NO_PILOT_LERP ? this.physics.pos : { x: pos.x + lerp.x, y: pos.y + lerp.y, z: pos.z + lerp.z },
      this.view.yaw,
      this.currentSpeedXZ,
      !!this.physics._crouching,
      this._alive,
      this.deathElapsed,
      this.deathSide,
      this.scopeActive,
      this.physics.proneT,
      { groundContact: this.groundContact, reducedMotion, grounded: this.physics.grounded, verticalVelocity: this.physics.vel.y,
        vaulting: !!this.physics.vault, swimming: !!this.physics.swimming, leanT: this.physics.leanT,
        forwardSpeed: -(this.physics.vel.x * Math.sin(this.view.yaw) + this.physics.vel.z * Math.cos(this.view.yaw)),
        lateralSpeed: this.physics.vel.x * Math.cos(this.view.yaw) - this.physics.vel.z * Math.sin(this.view.yaw) },
    );
    if (this.physics.pilotRules && this.pilotAnim) this.pilotAnim.updateBody(this.body, dt, this);
    return this.scopeActive;
  }

  dispose() {
    if (this._disposed) return;
    this.setGameplayInputEnabled(false);
    this._disposed = true;
    this.body = null;
    this.pilotCamera = null;
    this.pilotAnim = null;
    this.pilotSelfFrameFor = null;
    this.rodeoContactFor = null;
    this.rodeoPoseFor = null;
  }
}
