import { bastionWeaponDef } from '../../../shared/bastion.js';
import { QUICK_MELEE_SECONDS } from '../../../shared/quick-melee.js';
import { beginReload, advanceReload } from '../../../shared/reload.js';
import { OPTICS, configuredWeapon, normalizeAttachments, normalizeWeaponLoadout } from '../../../shared/weapon-attachments.js';
import { isScopeActive } from './scope-state.js';
import { createMinigunState, stepMinigun, heatMinigun, minigunDamageMult } from '../../../shared/minigun.js';
import { chaosLevel, chaosWeaponDef } from '../../../shared/chaos.js';
import { usesOwnedLoadout as usesAuthoritativeOwnedWeapons } from '../../../shared/modes.js';
import { glaiveCanThrow } from '../../../shared/glaive-rules.js';
import { canQuarryBlock, quarryProfile, quarryRange, QUARRY_RULES } from '../../../shared/quarry-rules.js';
import { kitDigitWeapon } from '../../../shared/conquest-kits.js';
import { titanWeaponRole, TITANFALL_DIGIT_ROLES } from '../../../shared/titan-contract.js';
// Client weapon state machine. The composition root owns frame order; this module owns
// every weapon transition and receives only narrow adapters for its side effects.
import {
  CONDITION_RULES,
  WEAPONS,
  WEAPON_IDS,
  computeRecoilKickDeg,
  computeSpreadConeDeg,
  reloadPlan,
  samplePelletDirection,
  shotRounds,
  chargeProfile,
  chargeFromHold,
  chargeAfterRelease,
  chargeReleaseFires,
  chargeShotProfile,
} from '../../../shared/combatmath.js';
import { weaponSwapProfile } from '../../../shared/weapon-swap.js';

const EMPTY_AMMO = Object.freeze({ mag: 0, reserve: 0 });
// An unacknowledged RIPTIDE return request stops being sent after this long.
const GLAIVE_RETURN_TIMEOUT_MS = 1500;
const DEFAULT_MODE = 'fun';

/** One visibility rule shared by scoped weapon state and spectator presentation. */
export function shouldShowViewmodel({ spectating = false, scopeActive = false } = {}) {
  return !spectating && !scopeActive;
}

function clamp01(value) {
  return Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
}

function forwardFromAngles(yaw, pitch) {
  const cp = Math.cos(pitch);
  return {
    x: -Math.sin(yaw) * cp,
    y: Math.sin(pitch),
    z: -Math.cos(yaw) * cp,
  };
}

function requireMethod(owner, name) {
  if (!owner || typeof owner[name] !== 'function') {
    throw new TypeError(`WeaponState dependency must implement ${name}()`);
  }
}

/**
 * Adapter interface:
 * - rig: setWeapon, fire, reload, pumpAnim, boltAnim, ads
 * - audio: draw, fire, optional dryFire
 * - effects: shoot
 * - network: isCurrentGeneration, isRunning
 * - feedback: addExhaustion, addRecoil
 */
export class WeaponState {
  constructor({
    rig,
    audio,
    effects,
    network,
    feedback,
    now = () => performance.now(),
    random = Math.random,
    setTimer = (fn, delay) => setTimeout(fn, delay),
    clearTimer = (timer) => clearTimeout(timer),
  }) {
    for (const name of [
      'setWeapon',
      'fire',
      'reload',
      'pumpAnim',
      'boltAnim',
      'ads',
    ]) requireMethod(rig, name);
    for (const name of ['draw', 'fire']) requireMethod(audio, name);
    requireMethod(effects, 'shoot');
    for (const name of ['isCurrentGeneration', 'isRunning']) requireMethod(network, name);
    for (const name of ['addExhaustion', 'addRecoil']) requireMethod(feedback, name);
    if (typeof now !== 'function' || typeof random !== 'function' ||
        typeof setTimer !== 'function' || typeof clearTimer !== 'function') {
      throw new TypeError('WeaponState clock, random, and timer dependencies must be functions');
    }

    this._rig = rig;
    this._audio = audio;
    this._effects = effects;
    this._network = network;
    this._feedback = feedback;
    this._now = now;
    this._random = random;
    this._setTimer = setTimer;
    this._clearTimer = clearTimer;

    this._emptyReloadTimer = null;
    this._disposed = false;
    /** How many times as fast the hands reload: the authority's player.reloadRate, set by whoever grants it. */
    this.reloadRate = 1;
    this.menuReset();
  }

  get def() {
    const id = WEAPON_IDS[this._slot];
    const selection = this._weaponLoadout?.[id];
    const optic = selection?.optic ?? 'standard';
    const grip = selection?.grip ?? 'standard';
    const counter = selection?.counter ?? 'standard';
    const context = this._definitionContext;
    context.chaosUpgrades = this._mode === 'chaos' ? this._chaosUpgrades : null;
    context.bastionUpgrades = this._mode === 'bastion' ? this._bastionUpgrades : null;
    const chaos = chaosLevel(context, id);
    const reload = !!context.bastionUpgrades?.reload;
    const cached = this._definitionCache;
    // Snapshots recreate upgrade/attachment objects. Compare their effective
    // values so every getter in a frame shares one definition until it changes.
    if (cached && cached.id === id && cached.optic === optic && cached.grip === grip &&
        cached.counter === counter && cached.chaos === chaos && cached.reload === reload) {
      return cached.def;
    }
    const def = bastionWeaponDef(context, chaosWeaponDef(context, configuredWeapon(id, this._weaponLoadout)));
    this._definitionCache = { id, optic, grip, counter, chaos, reload, def };
    return def;
  }
  setLoadout(value) { this._weaponLoadout = normalizeWeaponLoadout(value); }
  get weaponLoadout() { return this._weaponLoadout; }
  get quickMeleeActive() { return this._now() < this._quickMeleeUntil; }
  get quickMeleeRequest() { return this._quickMeleeRequest; }
  acknowledgeQuickMelee() { this._quickMeleeRequest = null; }
  get slot() { return this._slot; }
  get bloomDeg() { return this._bloomDeg; }
  get adsT() { return this._adsT; }
  get wantAds() { return this._wantAds; }
  get scopeActive() { return this._scopeActive; }
  get reloadId() { return this._reloadId || 0; }
  get reloadRequested() { return this.isReloading || this._completedReloadWeapon !== null; }
  /** The wire's reload flag: a real reload, or a pending RIPTIDE return (R) awaiting its ack. */
  get reloadIntent() { return this.reloadRequested || this._glaiveReturn !== null; }
  get isDeploying() { return this._now() < this._deployUntil; }
  get isReloading() { return this._reloadState !== null; }
  get flameFiring() {
    // Presentation reads one simulation decision even when rendering takes longer
    // than the keepalive. The next fire update still expires a stalled emitter.
    return this.def.id === 'flamethrower' && this._flameActive && this._allowFire && this._alive &&
      !this._reloadState && this._pendingShotIntent?.held === true &&
      this._flameFrameAt >= this._deployUntil && this._flameFrameAt - this._flameLastShotAt <= 125;
  }
  /** Live capacitor energy, including a released bank's brief retention and decay. */
  get charge01() { return this._chargeAt(this._now()); }
  _chargeAt(now, def = this.def) {
    if (this._chargeStart !== null) return chargeFromHold(def, now - this._chargeStart);
    return this._chargeReleasedAt === null ? 0
      : chargeAfterRelease(def, this._chargeStored, now - this._chargeReleasedAt);
  }
  get isCharging() { return this._chargeStart !== null; }
  get coneDeg() {
    return computeSpreadConeDeg(
      this.def,
      this._bloomDeg,
      this._speedXZ,
      this._adsT,
      this._panic,
      this._exhaustion,
      this._crouching,
      this._pain,
    );
  }

  ammoOf(weaponId) {
    const ammo = this._ammo[weaponId];
    return ammo ? { mag: ammo.mag, reserve: ammo.reserve } : { mag: 0, reserve: 0 };
  }

  _reloadProgress(now) {
    const reload = this._reloadState;
    return reload
      ? clamp01((now - reload.startedAt) / reload.dur)
      : (this._completedReloadWeapon ? 1 : null);
  }

  /** Weapon-owned portion of the exact HUD read model. */
  readModel(now = this._now()) {
    const def = this.def;
    const ammo = this._ammo[def.id] || EMPTY_AMMO;
    const quarryLevel = def.id === 'quarry' ? chaosLevel(this._definitionContext, def.id) : 0;
    return {
      mag: ammo.mag,
      reserve: ammo.reserve,
      infiniteMagazines: this._mode === 'gungame',
      wname: def.name,
      wid: def.id,
      crosshairConeDeg: this.coneDeg,
      crosshairHitRadius: chargeShotProfile(def, this._chargeAt(now, def)).hitRadius,
      reloading01: this._reloadProgress(now),
      reloadStaged: !!this._reloadState?.staged,
      adsT01: this._adsT,
      scopeActive: this._scopeActive,
      zoom: def.zoom,
      opticName: OPTICS[def.attachments?.optic || "standard"].name,
      heat01: def.id === 'minigun' ? this._minigun.heat : null,
      spin01: this._minigun.spin,
      minigunSpinningUp: def.id === 'minigun' && this._minigun.spin > 0 && this._minigun.spin < 1 &&
        !this._minigun.overheated && this._allowFire && (!!this._pendingShotIntent?.held || this._wantAds),
      minigunPrimed: def.id === 'minigun' && this._minigun.spin >= 1 && !this._minigun.overheated &&
        this._wantAds && !this._pendingShotIntent?.held,
      overheated: this._minigun.overheated,
      heatDamageMult: minigunDamageMult(this._minigun),
      fuel01: def.flame ? ammo.mag / def.magSize : null,
      fuelSeconds: def.flame ? ammo.mag * 60 / def.rpm : null,
      flameFiring: this.flameFiring,
      charge01: def.mode === 'charge'
        ? this._chargeAt(now, def)
        : null,
      ...(def.id === 'quarry' ? {
        quarryBlock: this._quarryBlock,
        quarryOptic: def.attachments?.optic ?? 'standard',
        quarryLevel,
        quarryHold01: this.isCharging ? clamp01((now - this._chargeStart) / def.charge.holdMaxMs) : 0,
        quarryRange: quarryRange(quarryLevel),
      } : {}),
      melee01: this._meleeReady01(def, now),
      glaive: def.glaive ? {
        discs: ammo.mag,
        magSize: def.magSize,
        inFlight: this._glaiveServer?.inFlight ?? null,
        fab01: this._glaiveFab01(def, now),
        returning: this._glaiveReturn !== null,
      } : null,
    };
  }

  /**
   * Allocation-free subset of readModel for the titanfall on-gun display
   * (weapon-display.js), refilled into `out` every frame: the drawn weapon's
   * predicted magazine and reserve, reload progress (and whether it is a staged
   * tube reload that seats rounds one at a time), capacitor charge and
   * `ready01`, the fire cadence (bolt, pump, refire or vent) since the last shot.
   */
  readDisplay(out, now = this._now()) {
    const def = this.def;
    const ammo = this._ammo[def.id] || EMPTY_AMMO;
    out.wid = def.id;
    out.mag = ammo.mag;
    out.reserve = ammo.reserve;
    out.reloading01 = this._reloadProgress(now);
    out.reloadStaged = !!this._reloadState?.staged;
    out.charge01 = def.mode === 'charge' ? this._chargeAt(now, def) : 0;
    // A draw pushes _nextFireAt up to _deployUntil; only a shot's cadence that outlasts the draw is a bolt,
    // pump or vent (the draw itself shows the weapon ready).
    const wait = this._nextFireAt > (this._deployUntil || 0) ? this._nextFireAt - now : 0;
    out.ready01 = Math.max(0, Math.min(1, 1 - wait / (60000 / def.rpm)));
    return out;
  }

  /**
   * IRON PICK attack indicator: 0 right after a swing (or a draw / quick hit),
   * 1 once the next swing is accepted. Reads the same timers that gate
   * _tryMeleeFire, whose cadence is the authoritative 60/rpm.
   */
  _meleeReady01(def, now) {
    if (def.mode !== 'melee') return null;
    const wait = Math.max(this._nextFireAt || 0, this._deployUntil || 0, this._quickMeleeUntil || 0) - now;
    return Math.max(0, Math.min(1, 1 - wait / (60000 / def.rpm)));
  }

  /**
   * Owner-only RIPTIDE stock (the `glaiveStock` event, or a snapshot row of the same
   * shape): `fab` ms until each queued fabrication, `pickups[].regen` ms until each
   * embedded disc fabricates instead, optional `inFlight`. Drives the fabricate gauge.
   */
  adoptGlaiveStock({ fab, pickups, inFlight } = {}, now = this._now()) {
    const timers = [
      ...(Array.isArray(fab) ? fab : []),
      ...(Array.isArray(pickups) ? pickups.map(pickup => pickup?.regen) : []),
    ].filter(Number.isFinite);
    this._glaiveServer = {
      inFlight: Number.isFinite(inFlight) ? Math.max(0, Math.trunc(inFlight)) : this._glaiveServer?.inFlight ?? null,
      fabDueAt: timers.length ? now + Math.max(0, Math.min(...timers)) : null,
      pickups: Array.isArray(pickups) ? pickups.length : 0,
    };
  }

  /** Fabricate progress of the next RIPTIDE disc, when the owner stock carries it. */
  _glaiveFab01(def, now = this._now()) {
    const dueAt = this._glaiveServer?.fabDueAt;
    // A due time well past means the restoring stock event is still in flight.
    if (!def.glaive || !Number.isFinite(dueAt) || dueAt < now - 250) return null;
    return clamp01(1 - (dueAt - now) / def.glaive.regenMs);
  }

  /**
   * R on the RIPTIDE: never a reload. Bump the identified request so the authority runs
   * returnDiscs (and acks it), and play the return flare on the rig. No _reloadState.
   */
  _requestGlaiveReturn(now) {
    if (this.quickMeleeActive || this._grenadeHandling || !this._alive) return false;
    this._reloadId = (this._reloadId || 0) + 1;
    this._glaiveReturn = { id: this._reloadId, at: now };
    const def = this.def;
    // Predict the turn on the own out-leg discs; each predicted flip also leans the rig.
    const turned = this._effects.glaiveReturn?.() ?? 0;
    if (!turned && (this._ammo[def.id]?.mag ?? def.magSize) < def.magSize) this._rig.glaiveReturn?.();
    return true;
  }

  /** Drop a capacitor charge without firing (switch, reload, death, blocked mode). */
  cancelCharge() {
    if (this._chargeStart === null && this._chargeReleasedAt === null) return false;
    this._chargeStart = null;
    this._chargeReleasedAt = null;
    this._chargeStored = 0;
    if (this._quarryBlock) {
      this._quarryBlock = 0;
      this._syncQuarry();
    }
    this._rig.setCharge?.(0);
    this._audio.weaponCharge?.(0, false);
    return true;
  }


  /** Fill canonical active magazines/spare-mag counts without changing selection. */
  resetToLoadout() {
    this._ammo = Object.create(null);
    this._minigun = createMinigunState();
    this._thermalAt = null;
    for (const weaponId of WEAPON_IDS) {
      const def = WEAPONS[weaponId];
      this._ammo[weaponId] = { mag: def.magSize, reserve: (def.spareRounds ?? def.spareMags) };
    }
    this._rig.setArcher?.({ mag: this._ammo.archer.mag });
    this._rig.setRocket?.({ mag: this._ammo.rocket.mag });
  }

  /** Apply authoritative ammo arrays in canonical WEAPON_IDS order. */
  adoptServerAmmo(mag, reserve) {
    if (!Array.isArray(mag) || !Array.isArray(reserve)) return;
    for (let index = 0; index < WEAPON_IDS.length; index++) {
      const weaponId = WEAPON_IDS[index];
      let ammo = this._ammo[weaponId];
      if (!ammo) {
        const def = WEAPONS[weaponId];
        ammo = this._ammo[weaponId] = { mag: def.magSize, reserve: (def.spareRounds ?? def.spareMags) };
      }
      if (Number.isFinite(mag[index])) ammo.mag = mag[index];
      if (Number.isFinite(reserve[index])) ammo.reserve = reserve[index];
    }
    this._rig.setArcher?.({ mag: this._ammo.archer.mag });
    this._rig.setRocket?.({ mag: this._ammo.rocket.mag });
    if (this.def.id === 'stinger') this._syncStinger();
  }

  _setAuthority(mode, owned) {
    if (mode !== undefined) this._mode = mode;
    if (owned === undefined) return;
    if (!Array.isArray(owned)) {
      this._owned = null;
      return;
    }
    if (this._mode === 'ttt' && !owned.includes('knife')) owned = [...owned, 'knife'];
    const unchanged = Array.isArray(this._owned) &&
      this._owned.length === owned.length &&
      this._owned.every((weaponId, index) => weaponId === owned[index]);
    if (!unchanged) this._owned = owned.slice();
  }

  /** Select a weapon, enforcing mode-owned loadouts such as S&D and Gun Game. */
  forceWeapon(slot, { mode, owned, now = this._now() } = {}) {
    this._setAuthority(mode, owned);
    if (now < this._quickMeleeUntil) return false;
    if (!Number.isInteger(slot) || slot < 0 || slot >= WEAPON_IDS.length || slot === this._slot) {
      return false;
    }
    if (usesAuthoritativeOwnedWeapons(this._mode) && Array.isArray(this._owned) &&
        !this._owned.includes(WEAPON_IDS[slot])) {
      return false;
    }
    if (!this._slotSelectable(slot)) return false;

    this._cancelEmptyReload();
    this._stopFlame();
    this._audio.minigunMotor?.(0, 0, false);
    this._minigun.spin = 0;
    this._lastSlot = this._slot;
    this._slot = slot;
    this._lockProgress = 0;
    this._lockReady = false;
    this.cancelCharge();
    this._resetRecoilPattern();
    this.cancelReload();
    this._reloadState = null;
    this._completedReloadWeapon = null;
    // A pending R belongs to the RIPTIDE; sent after the switch it would reload the new gun.
    this._glaiveReturn = null;
    this._deployUntil = now + weaponSwapProfile(this.def).total * 1000;
    this._adsT = 0;
    this._scopeActive = false;
    if (this._rig.root) this._rig.root.visible = true;
    this._nextFireAt = Math.max(this._nextFireAt, this._deployUntil);
    if (this._rig.equipWeapon) this._rig.equipWeapon(WEAPON_IDS[slot]);
    else this._rig.setWeapon(WEAPON_IDS[slot]);
    this._syncStinger();
    this._audio.draw(WEAPON_IDS[slot]);
    return true;
  }

  /**
   * Weapon slot a direct slot key (`slotN`, index N-1) raises, or null for none.
   * Conquest keys are kit-relative and follow the authoritative owned list
   * (`kitDigitWeapon`: 1 primary, 2 sidearm, 3 gadget, 4 melee, the rest
   * nothing); before the first owned list arrives they do nothing. Other modes
   * keep the global WEAPON_IDS slot of the key.
   */
  _directSlot(slot) {
    if (this._mode === 'titanfall') {
      // Titanfall kit digits (docs/titanfall.md §6.2): 1 primary, 2 revolver, 3 AT, 4 knife.
      const role = TITANFALL_DIGIT_ROLES[slot];
      const id = role && Array.isArray(this._owned)
        ? this._owned.find(owned => WEAPON_IDS.includes(owned) && titanWeaponRole(owned) === role) : null;
      return id ? WEAPON_IDS.indexOf(id) : null;
    }
    if (this._mode !== 'conquest') return slot;
    const id = kitDigitWeapon(this._owned, slot);
    return id ? WEAPON_IDS.indexOf(id) : null;
  }

  /** Kit-only gadgets (the STINGER) are selectable only when an authoritative kit owns them. */
  _slotSelectable(slot) {
    const id = WEAPON_IDS[slot];
    if (!WEAPONS[id]?.gadgetOnly) return true;
    return usesAuthoritativeOwnedWeapons(this._mode) && Array.isArray(this._owned) && this._owned.includes(id);
  }

  cycleWeapon(direction, { mode, owned, now = this._now() } = {}) {
    this._setAuthority(mode, owned);
    if (!Number.isFinite(direction) || direction === 0) return false;

    const authoritativeOwned = usesAuthoritativeOwnedWeapons(this._mode) &&
      Array.isArray(this._owned);
    let availableCount = 0;
    let currentIndex = -1;
    for (let slot = 0; slot < WEAPON_IDS.length; slot++) {
      if (authoritativeOwned && !this._owned.includes(WEAPON_IDS[slot])) continue;
      if (!this._slotSelectable(slot)) continue;
      if (slot === this._slot) currentIndex = availableCount;
      availableCount++;
    }
    if (availableCount === 0) return false;

    const origin = currentIndex >= 0 ? currentIndex : 0;
    const targetIndex = (
      (origin + Math.trunc(direction)) % availableCount + availableCount
    ) % availableCount;
    let seen = 0;
    for (let slot = 0; slot < WEAPON_IDS.length; slot++) {
      if (authoritativeOwned && !this._owned.includes(WEAPON_IDS[slot])) continue;
      if (!this._slotSelectable(slot)) continue;
      if (seen === targetIndex) return this.forceWeapon(slot, { now });
      seen++;
    }
    return false;
  }

  /**
   * Apply already-consumed input edges. Ordering matches LocalPlayer._sampleMovement:
   * wheel, direct slot, last weapon, reload, then fire tap/hold staging.
   */
  applyIntents({
    switchDelta = 0,
    slot = null,
    lastWeapon = false,
    reload = false,
    quickMelee = false,
    fireTap = false,
    fireHeld = false,
    wantAds = false,
    grenadeHandling = false,
    medkitActive = false,
  }, now, {
    allowFire = false,
    allowMelee = allowFire,
    alive = this._alive,
    mode,
    owned,
  } = {}) {
    this._alive = !!alive;
    this._allowFire = !!allowFire;
    this._allowMelee = !!allowMelee;
    this._grenadeHandling = !!grenadeHandling || !!medkitActive;
    this._setAuthority(mode, owned);
    this._quickMeleePending = !!quickMelee && this._alive && this._allowMelee && !this._grenadeHandling;
    this._wantAds = !!wantAds && !this._grenadeHandling && !this.quickMeleeActive;
    if (!fireHeld || !this._alive || !this._allowFire) this._stopFlame();

    if (this._grenadeHandling) {
      this.cancelCharge();
      this._chargeHeldPrev = false;
      this._stopFlame();
      this._scopeActive = false;
      this._pendingShotIntent = { tap: false, held: false };
      return;
    }

    if (switchDelta) this.cycleWeapon(switchDelta, { now });
    const direct = slot === null ? null : this._directSlot(slot);
    if (direct !== null) this.forceWeapon(direct, { now });
    if (lastWeapon) this.forceWeapon(this._lastSlot, { now });
    // Melee never reloads: a manual request with a no-magazine weapon drawn is a no-op.
    if (reload && !quickMelee && !this.quickMeleeActive && this._alive && this.def.glaive) {
      // The authority holds an identified request across the draw, so no local queue.
      this._requestGlaiveReturn(now);
    } else if (reload && !quickMelee && !this.quickMeleeActive && this._alive && this.def.mode !== 'melee') {
      this._queuedReload = now < this._deployUntil;
      if (!this._queuedReload) this.startReload(now);
    }

    this._pendingShotIntent = {
      tap: this._allowFire && !reload && !!fireTap,
      held: this._allowFire && !!fireHeld,
    };
  }

  _stopFlame() {
    this._rig.setFlame?.(false, 0);
    const wasActive = this._flameActive;
    this._flameActive = false;
    this._flameFrameAt = 0;
    this._flameLastShotAt = -Infinity;
    if (wasActive) this._audio.stopFlame?.();
  }

  clearIntents() {
    this._lockProgress = 0;
    this._lockReady = false;
    this._syncStinger();
    this._quickMeleePending = false;
    this._glaiveReturn = null;
    this._quickMeleeRequest = null;
    this._stopFlame();
    this._audio.minigunMotor?.(0, 0, false);
    this._pendingShotIntent = null;
    this._wantAds = false;
    this._allowFire = false;
    this._grenadeHandling = false;
    this._audio.weaponCharge?.(0, false);
    this._chargeHeldPrev = false;
    this.cancelCharge();
  }

  startReload(now = this._now()) {
    if (this.quickMeleeActive || this._grenadeHandling || this._reloadState || this._completedReloadWeapon === this.def.id || !this._alive || now < this._deployUntil) return false;
    const def = this.def;
    if (def.mode === 'melee') return false; // a knife has no magazine to refill
    if (def.glaive) return false;           // discs come back by catch or fabricate, never by reload
    const ammo = this._ammo[def.id];
    if (!ammo || ammo.mag >= def.magSize || (this._mode !== 'gungame' && ammo.reserve <= 0)) return false;

    this._stopFlame();
    this._audio.minigunMotor?.(0, 0, false);
    this._cancelEmptyReload();
    const predictedAmmo = { ...ammo };
    const plan = beginReload(def, predictedAmmo, this._mode === 'gungame', this._panic, this.reloadRate);
    if (!plan) return false;
    this._reloadId = (this._reloadId || 0) + 1;
    const dur = plan.seconds * 1000;
    const type = plan.staged ? 'tube' : 'magswap';
    this._reloadState = {
      startedAt: now, acknowledged: false, until: now + dur, dur,
      type, weapon: def.id, staged: plan.staged,
      simulation: plan, predictedAmmo, def,
    };
    if (def.id === 'stinger') { this._lockProgress = 0; this._lockReady = false; }
    Object.assign(ammo, predictedAmmo);
    this.cancelCharge();
    this._resetRecoilPattern();
    this._syncThunderbolt();
    if (def.id === 'archer') this._rig.setArcher?.({ mag: ammo.mag });
    if (def.id === 'rocket') this._rig.setRocket?.({ mag: ammo.mag });
    this._rig.reload(dur / 1000, type, plan.staged ? {
      startSeconds: plan.startSeconds,
      perRoundSeconds: plan.perRoundSeconds,
      rounds: plan.rounds,
    } : null);
    if (def.id === 'stinger') this._syncStinger();
    return true;
  }

  /** Staged (tube) reloads seat rounds as the authority does; a shot interrupts them. */
  cancelReload() {
    const reload = this._reloadState;
    if (!reload && !this._completedReloadWeapon) return false;
    this._cancelledReloadId = this.reloadId;
    this._reloadState = null;
    this._completedReloadWeapon = null;
    if (this.def.id === 'archer') this._rig.setArcher?.({ mag: this._ammo.archer?.mag ?? 0 });
    if (this.def.id === 'rocket') this._rig.setRocket?.({ mag: this._ammo.rocket?.mag ?? 0 });
    this._rig.cancelReload?.();
    if (reload?.weapon === 'stinger') {
      this._lockProgress = 0;
      this._lockReady = false;
      this._syncStinger();
    }
    this._syncThunderbolt();
    return true;
  }

  tickReload(now) {
    if (this._glaiveReturn && now - this._glaiveReturn.at > GLAIVE_RETURN_TIMEOUT_MS) this._glaiveReturn = null;
    if (this._queuedReload && now >= this._deployUntil && !this._grenadeHandling) {
      this._queuedReload = false;
      this.startReload(now);
    }
    const reload = this._reloadState;
    if (!reload) return false;
    const elapsed = Math.max(0, (now - reload.startedAt) / 1000);
    let advanced = false;
    if (reload.simulation) {
      advanced = advanceReload(reload.simulation, reload.def, reload.predictedAmmo,
        elapsed - reload.simulation.elapsed, this._mode === 'gungame');
      // Snapshot ammo is authoritative once the request is acknowledged. Before
      // then, simulate against an isolated copy so stale snapshots cannot cause
      // duplicate insertions or reserve consumption.
      if (!reload.acknowledged) Object.assign(this._ammo[reload.weapon], reload.predictedAmmo);
    }
    if (now < reload.until) return advanced;
    this._reloadState = null;
    this._completedReloadWeapon = reload.weapon;
    this._syncThunderbolt();
    return true;
  }

  /** Bloom recovery and ADS are intentionally separate from the pre-send reload/fire phase. */
  settleFrame(dt, { vaulting = false } = {}) {
    if (this._disposed) return;
    const def = this.def;
    this._bloomDeg = Math.max(0, this._bloomDeg - def.bloomRecover * dt);
    this._adsT += (
      (this._wantAds && this._alive && !vaulting && !this.quickMeleeActive && !this._grenadeHandling && !this.reloadRequested && this._now() >= this._deployUntil) ? 1 : -1
    ) * dt / Math.max(0.08, def.adsTime);
    this._adsT = Math.max(0, Math.min(1, this._adsT));
    this._scopeActive = isScopeActive({ weapon: def.id, scoped: def.scoped, ads: this._adsT,
      alive: this._alive, vaulting, grenadeHandling: this._grenadeHandling,
      reloading: this.reloadRequested, deploying: this._now() < this._deployUntil });
    if (this._rig.root) {
      this._rig.root.visible = shouldShowViewmodel({ scopeActive: this._scopeActive });
    }
  }

  /** Call at the original rig-update point, after camera/body updates. */
  syncRigAds() {
    const def = this.def;
    this._rig.ads(this._adsT);
    this._syncStinger();
    this._rig.setFlame?.(this.flameFiring, def.flame ? (this._ammo[def.id]?.mag ?? 0) / def.magSize : 0);
    if (def.id === 'quarry') this._syncQuarry();
    if (def.id === 'archer') {
      this._rig.setArcher?.({ mag: this._ammo.archer?.mag ?? 0 });
    }
    if (def.id === 'rocket') {
      this._rig.setRocket?.({ mag: this._ammo.rocket?.mag ?? 0 });
    }
    if (def.id === 'doppler') this._rig.setDoppler?.({ mag: this._ammo.doppler?.mag ?? 0, magSize: def.magSize });
    this._syncThunderbolt();
  }

  _syncThunderbolt() {
    if (this.def.id !== 'thunderbolt') return;
    this._rig.setThunderbolt?.({ mag: this._ammo.thunderbolt?.mag ?? 0,
      magSize: this.def.magSize, reloading: this._reloadState?.weapon === 'thunderbolt' });
  }

  _syncQuarry() {
    this._rig.setQuarry?.({ mag: this._ammo.quarry?.mag ?? 0, magSize: WEAPONS.quarry.magSize,
      block: this._quarryBlock, charge: this.charge01 });
  }

  /** Lamp state and the launch gate share the current lock and loaded-tube gate. */
  _syncStinger() {
    const active = this.def.id === 'stinger';
    const mag = this._ammo.stinger?.mag ?? 0;
    const reloading = active && this.reloadRequested;
    if (!active || !this._alive || mag <= 0 || reloading) {
      this._lockProgress = 0;
      this._lockReady = false;
    }
    this._rig.setStinger?.({ mag, lockProgress: active ? this._lockProgress : 0, reloading });
  }

  /** Direct fire transition for callers that keep the former split tick/fire frame order. */
  tryFire(now, context) {
    if (context) this._acceptFrameContext(context);
    return this._tryFire(now);
  }

  _tryFire(now) {
    if (now >= this._quickMeleeUntil) this._rig.cancelQuickMelee?.();
    const quickMelee = this._quickMeleePending;
    this._quickMeleePending = false;
    if (quickMelee && this._allowMelee && this._alive && !this._grenadeHandling &&
        now >= this._deployUntil && now >= this._quickMeleeUntil &&
        (this.def.mode !== 'melee' || now >= this._nextFireAt) && this._rig.quickMelee?.()) {
      this._cancelEmptyReload();
      this.cancelReload();
      this.cancelCharge();
      this._stopFlame();
      this._minigun.spin = 0;
      this._audio.minigunMotor?.(0, 0, false);
      this._adsT = 0;
      this._scopeActive = false;
      this._wantAds = false;
      this._quickMeleeUntil = now + QUICK_MELEE_SECONDS * 1000;
      this._nextFireAt = Math.max(this._nextFireAt, this._quickMeleeUntil);
      this._quickMeleeRequest = { yaw: this._yaw, pitch: this._pitch };
      this._audio.fire('knife');
      // The quick hit punches the view like a drawn swing, a little lighter.
      this.shakeView(WEAPONS.knife, now, 0.6);
    }
    if (now < this._quickMeleeUntil) return false;
    this._flameFrameAt = now;
    const thermalDt = this._thermalAt === null ? 0 : Math.max(0, (now - this._thermalAt) / 1000);
    this._thermalAt = now;
    const canSpin = this.def.id === 'minigun' && this._allowFire && !this._grenadeHandling && this._alive &&
      !this._reloadState && !this._completedReloadWeapon &&
      now >= this._deployUntil && this._ammo.minigun?.mag > 0;
    const driving = canSpin && !!(this._pendingShotIntent?.held || this._pendingShotIntent?.tap);
    const ready = stepMinigun(this._minigun, thermalDt, driving, canSpin && this._wantAds);
    this._rig.setMinigun?.(this._minigun);
    const drawn = this.def;
    if (drawn.glaive) {
      this._rig.setGlaive?.({ discs: this._ammo[drawn.id]?.mag ?? 0, magSize: drawn.magSize,
        fab01: this._glaiveFab01(drawn, now) });
    }
    // SUDSBLASTER suds level follows the authoritative tank.
    if (drawn.projectile === 'bubble') {
      this._rig.setBubble?.({ mag: this._ammo[drawn.id]?.mag ?? 0, magSize: drawn.magSize });
    }
    if (this.def.id === 'minigun') {
      this._audio.minigunMotor?.(this._minigun.spin, this._minigun.heat,
        canSpin, this._minigun.overheated);
    }
    // Authority is deliberately the first gate.
    if (!this._allowFire || !this._alive || this._grenadeHandling) {
      if (drawn.id === 'quarry') this._chargeHeldPrev = false;
      this.cancelCharge();
      return false;
    }
    const def = this.def;
    const weaponId = def.id;
    if (this._completedReloadWeapon === weaponId) return false;
    if (def.mode === 'charge') return this._tryChargeFire(now, def, weaponId);
    if (def.mode === 'melee') return this._tryMeleeFire(now, def, weaponId);
    if (now < this._nextFireAt || now < this._deployUntil) return false;
    const ammo = this._ammo[weaponId];
    if (!ammo) return false;
    const reload = this._reloadState;
    if (reload) {
      const wantsShot = !!(this._pendingShotIntent &&
        this._pendingShotIntent.tap);
      // Tube reload yields to the trigger: whatever is seated fires now.
      if (!(reload.staged && wantsShot && ammo.mag > 0)) return false;
      this.cancelReload();
    }
    if (ammo.mag <= 0) {
      if (this._pendingShotIntent && this._pendingShotIntent.tap) {
        this._audio.dryFire?.(weaponId);
        this._rig.dryFire?.();
      }
      // An empty RIPTIDE waits for its discs; R stays a deliberate return, never automatic.
      if (!def.glaive) this.startReload(now);
      return false;
    }
    // Fire gate: a disc in hand and fewer than magSize in the air (owner snapshot).
    if (def.glaive && !glaiveCanThrow(ammo.mag,
      this._glaiveServer?.inFlight ?? this._effects.glaivesInFlight?.() ?? 0, def.magSize)) return false;

    // Empty-magazine handling must remain reachable while the rotor is stopped.
    if (weaponId === 'minigun' && !ready) return false;

    const input = this._pendingShotIntent;
    if (!input) return false;
    // AX-9 STINGER: no lock, no launch (the server refuses it too); a tap only clicks.
    if (def.projectile === 'stinger' && !this._lockReady) {
      if (input.tap) { this._audio.dryFire?.(weaponId); this._rig.dryFire?.(); }
      return false;
    }
    const mode = def.mode;
    if (mode === 'auto') {
      if (!input.held && !input.tap) return false;
    } else if (!input.tap) {
      return false;
    }
    return this._commitShot(now, def, weaponId, ammo, 1);
  }

  /**
   * Charge weapons: the press starts the capacitor, the hold is presented on the rig and
   * as a rising whine, and the slug leaves on release (or when the bank vents at holdMaxMs).
   * Mirrors the authoritative `resolveChargeIntent` so the predicted shot matches.
   */
  _tryChargeFire(now, def, weaponId) {
    const input = this._pendingShotIntent || { tap: false, held: false };
    const heldPrev = this._chargeHeldPrev;
    this._chargeHeldPrev = !!input.held;
    const profile = chargeProfile(def);
    const ammo = this._ammo[weaponId];
    // The server spends a QUARRY cell at extraction. Its last captured voxel
    // still belongs in the jaws even when the remaining pack reads zero.
    if (this._reloadState || now < this._deployUntil || !ammo || (ammo.mag <= 0 && !this._quarryBlock)) {
      this.cancelCharge();
    }
    if (this._chargeStart === null) {
      const stored = this._chargeAt(now, def);
      if (this._chargeReleasedAt !== null) {
        if (stored <= 0) this.cancelCharge();
        else this._rig.setCharge?.(stored);
      }
      const pressed = input.tap || (input.held && !heldPrev);
      if (!pressed || (def.charge?.fullOnly && !input.held)) return false;
      if (now < this._nextFireAt || now < this._deployUntil) return false;
      if (!ammo || this._reloadState) return false;
      if (ammo.mag <= 0) {
        this._audio.dryFire?.(weaponId);
        this._rig.dryFire?.();
        this.startReload(now);
        return false;
      }
      // A click wholly inside this frame is an immediate pressure ring.
      if (weaponId === 'quarry' && !input.held) return this._commitShot(now, def, weaponId, ammo, 0);
      if (weaponId === 'quarry') this._quarryPressSeq = this._nextInputSeq;
      this._chargeStart = now - stored * profile.ms;
      this._chargeReleasedAt = null;
      this._chargeStored = 0;
      this._rig.setCharge?.(stored);
      this._audio.weaponCharge?.(stored, true, weaponId);
      return false;
    }
    const heldMs = now - this._chargeStart;
    const charge = chargeFromHold(def, heldMs);
    const vent = heldMs >= profile.holdMaxMs;
    if (input.held && !vent) {
      this._rig.setCharge?.(charge);
      this._audio.weaponCharge?.(charge, true, weaponId, this._quarryBlock);
      return false;
    }
    if (!input.held && !chargeReleaseFires(def, charge) && profile.decayMs > 0) {
      this._chargeStart = null;
      this._chargeStored = charge;
      this._chargeReleasedAt = now;
      this._rig.setCharge?.(charge);
      this._audio.weaponCharge?.(charge, false, weaponId);
      return false;
    }
    if (this._quarryBlock) {
      // Fire while the rig still carries the core, then drop the local latch.
      const released = this._commitShot(now, def, weaponId, ammo, charge, this._quarryBlock);
      this.cancelCharge();
      return released;
    }
    this.cancelCharge();
    // Mirrors the authority: the CR-6 never shoots at a partial charge.
    if (!chargeReleaseFires(def, charge)) return false;
    if (!ammo || ammo.mag <= 0 || this._reloadState) return false;
    return this._commitShot(now, def, weaponId, ammo, charge);
  }

  /**
   * Melee (IRON PICK): a swing is free — no magazine, no reload, no ballistics.
   * A tap edge or a held trigger swings on the rpm cadence alone; the reach cone
   * (and its backstab/crit/knockback kinds) is resolved by the authority, so the
   * client only replays the swing, the report and the view punch.
   */
  _tryMeleeFire(now, def, weaponId) {
    const input = this._pendingShotIntent;
    if (!input || (!input.tap && !input.held)) return false;
    if (now < this._nextFireAt || now < this._deployUntil) return false;
    if (this._reloadState) return false;
    if (!this._rig.fire(def)) return false;
    this._nextFireAt = now + 60000 / def.rpm;
    this._audio.fire(weaponId);
    this.shakeView(def, now, 1);
    return true;
  }

  /** The accepted local shot: ammo, prediction, tracer/rocket FX, report, and recoil. */
  _commitShot(now, def, weaponId, ammo, charge = 1, block = 0) {
    const mode = def.mode;
    this._syncThunderbolt();
    if (!this._rig.fire(def)) return false;

    if (weaponId === 'minigun') heatMinigun(this._minigun);
    // A hyperburst (SP-2 DOPPLER) spends two rounds per pull; its last odd round fires alone.
    const rounds = shotRounds(def, ammo.mag);
    if (!block) ammo.mag -= rounds.spend;
    if (weaponId === 'quarry' && !block) this._syncQuarry();
    if (weaponId === 'stinger') this._syncStinger();
    if (weaponId === 'archer') this._rig.setArcher?.({ mag: ammo.mag });
    if (weaponId === 'rocket') this._rig.setRocket?.({ mag: ammo.mag });
    this._syncThunderbolt();
    // Every direction uses the pre-shot bloom and exhaustion values.
    const fwd = forwardFromAngles(this._yaw, this._pitch);
    const spreadCone = computeSpreadConeDeg(
      def,
      this._bloomDeg,
      this._speedXZ,
      this._adsT,
      this._panic,
      this._exhaustion,
      this._crouching,
      this._pain,
    );
    const pellets = [];
    for (let index = 0; index < rounds.pellets; index++) {
      pellets.push(samplePelletDirection(def, fwd, this._random, spreadCone, index, pellets[0]));
    }

    this._bloomDeg = Math.min(def.bloomMaxDeg, this._bloomDeg + def.bloomDeg);
    const exhaustionGain = CONDITION_RULES.exhaustionShotGain * (def.flame ? 0.25 : 1);
    this._exhaustion = clamp01(this._exhaustion + exhaustionGain);
    this._feedback.addExhaustion(exhaustionGain);

    // The wire/prediction origin is the eye (the crosshair ray). The FX layer anchors
    // local tracers to the live rig muzzle and converges them on this ray's endpoint.
    const origin = [this._cameraX, this._cameraY, this._cameraZ];
    this._effects.shoot({
      o: origin,
      d: [fwd.x, fwd.y, fwd.z],
      w: weaponId,
      ...(def.ballistic && this._nextInputSeq != null ? { inputSeq: this._nextInputSeq } : {}),
      spread: pellets[0],
      pellets,
      chaos: this._mode === 'chaos',
      ...(weaponId === 'quarry' ? { block, chaosLevel: chaosLevel(this._definitionContext, weaponId) } : {}),
      charge: mode === 'charge' ? charge : undefined,
    }, { local: true, deferWallImpact: !def.projectile });

    if (def.flame) {
      this._flameActive = true; this._flameLastShotAt = now;
      this._rig.setFlame?.(true, ammo.mag / def.magSize);
    }
    this._finishShot(now, def, ammo, charge, block, rounds.spend);
    return true;
  }

  _finishShot(now, def, ammo, charge, block, spend) {
    const { id: weaponId, mode } = def;
    const period = 60000 / def.rpm;
    // Preserve continuous fuel/rotary cadence across frame boundaries without catching up
    // missed shots after a pause or a stalled frame.
    this._nextFireAt = (def.flame || weaponId === 'minigun') && now - this._nextFireAt < period
      ? this._nextFireAt + period : now + period;
    this._audio.fire(weaponId, weaponId === 'quarry' ? { charge, block }
      : mode === 'charge' ? { charge } : weaponId === 'doppler' ? { rounds: spend } : undefined);
    // The pressure ring always has the light tap kick. A lifted voxel adds
    // recoil in proportion to its impulse, with metal at the full profile.
    const impulse = weaponId === 'quarry'
      ? (block ? quarryProfile(block).knockback / QUARRY_RULES.profiles.metal.knockback : 0)
      : charge;
    this.shakeView(def, now, mode === 'charge' ? 0.45 + 0.55 * impulse : 1);
    if (mode === 'pump') this._rig.pumpAnim();
    if (mode === 'bolt') this._rig.boltAnim();

    if (ammo.mag === 0 && !def.glaive) this._scheduleEmptyReload(weaponId, this._generation);
  }

  shakeView(def, now, scale = 1) {
    if (now - this._lastRecoilAt > def.recoil.resetMs) this._recoilIndex = 0;
    const kick = computeRecoilKickDeg(def, this._recoilIndex, this._adsT, this._random());
    this._recoilIndex++;
    this._lastRecoilAt = now;
    this._feedback.addRecoil(
      kick.pitch * (Math.PI / 180) * scale,
      kick.yaw * (Math.PI / 180) * scale,
      def.weightKg,
      def.recoil,
      now,
    );
  }

  _resetRecoilPattern() {
    this._recoilIndex = 0;
    this._lastRecoilAt = -Infinity;
  }

  /** Ammo -> authoritative mode switch -> reload synchronization. */
  reconcileServer({ bastionUpgrades,
    mag,
    reserve,
    mode,
    owned,
    chaosUpgrades,
    minigun,
    glaive,
    quarryBlock,
    quarryInputSeq,
    quarryShot,
    weapon,
    attachments,
    reloading,
    reloadAck,
    reloadState: serverReload,
    alive = this._alive,
  }, now = this._now()) {
    if (WEAPON_IDS[weapon] && attachments) this._weaponLoadout = { ...this._weaponLoadout, [WEAPON_IDS[weapon]]: normalizeAttachments(WEAPON_IDS[weapon], attachments) };
    this._alive = !!alive;
    this._chaosUpgrades = chaosUpgrades ? { ...chaosUpgrades } : null;
    this.adoptServerAmmo(mag, reserve);
    if (minigun) {
      this._minigun = { ...minigun };
      // A snapshot from before our weapon switch must not restore a spun-up
      // rotor during the new draw. Heat and the overheat lock remain authoritative.
      if (this.def.id !== 'minigun' || now < this._deployUntil) this._minigun.spin = 0;
      this._thermalAt = now;
    }
    this._bastionUpgrades = bastionUpgrades || {};
    if (glaive && typeof glaive === 'object') this.adoptGlaiveStock(glaive, now);
    if (this._glaiveReturn && Number.isSafeInteger(reloadAck) && reloadAck >= this._glaiveReturn.id) {
      this._glaiveReturn = null;
    }
    const tttPickup = mode === 'ttt' && Array.isArray(owned) &&
      owned.some(id => !this._owned?.includes(id));
    this._setAuthority(mode, owned);

    if (
      usesAuthoritativeOwnedWeapons(this._mode) && Array.isArray(this._owned) &&
      (!this._owned.includes(WEAPON_IDS[this._slot]) || tttPickup) &&
      Number.isInteger(weapon) && WEAPON_IDS[weapon]
    ) {
      this.forceWeapon(weapon, { now });
    }

    if (!this._alive) { this.cancelCharge(); this.cancelReload(); return; }
    // Only the active pull may accept a server-confirmed voxel. Late rows
    // following release, a swap or a cancelled pull must not restore it.
    if (this.isCharging && WEAPON_IDS[this._slot] === 'quarry' && weapon === this._slot) {
      const block = !reloading && canQuarryBlock(quarryBlock) ? quarryBlock : 0;
      // Old held rows can arrive after a wheel cancel and rapid re-press.
      // Server and render clocks need not reach full charge on the same frame.
      const stale = Number.isSafeInteger(this._quarryPressSeq) &&
        Number.isSafeInteger(quarryInputSeq) && quarryInputSeq < this._quarryPressSeq;
      if (!reloading && !block && quarryShot?.charge === 1 && this._chargeAt(now) === 1) {
        // A server vent can beat the next render frame. Its launch event
        // already owns the flight and the row already includes the debit.
        const fired = canQuarryBlock(quarryShot.block) ? quarryShot.block : 0;
        this._rig.fire(this.def);
        this._finishShot(now, this.def, this._ammo.quarry, 1, fired, 1);
        this.cancelCharge();
      } else if (reloading || (this._quarryBlock && !block)) this.cancelCharge();
      else if (block && block !== this._quarryBlock && !stale) {
        this._quarryBlock = block;
        this._chargeStart = Math.min(this._chargeStart, now - this.def.charge.ms);
        this._syncQuarry();
      }
    }
    // A late snapshot for the previous weapon says nothing about this request.
    if (typeof reloading !== 'boolean' ||
        (Number.isInteger(weapon) && weapon !== this._slot)) return;
    const identified = Number.isSafeInteger(reloadAck);
    if (identified && reloadAck < this.reloadId) {
      if (this._reloadState?.predictedAmmo) {
        Object.assign(this._ammo[this._reloadState.weapon], this._reloadState.predictedAmmo);
      }
      return;
    }
    if (identified && reloading && reloadAck === this._cancelledReloadId) return;
    if (!reloading) {
      if (identified || this._reloadState?.acknowledged) this.cancelReload();
      this._completedReloadWeapon = null;
    } else if (this._reloadState) {
      this._reloadState.acknowledged = true;
    } else if (this._completedReloadWeapon !== this.def.id) {
      const def = this.def;
      const ammo = this._ammo[def.id];
      const plan = serverReload || reloadPlan(def, ammo?.mag || 0, ammo?.reserve, this._panic);
      const elapsed = serverReload?.elapsed || 0;
      const dur = plan.seconds * 1000;
      this._reloadState = {
        startedAt: now - elapsed * 1000, acknowledged: true,
        until: now + Math.max(0, plan.seconds - elapsed) * 1000,
        dur, type: plan.staged ? 'tube' : 'magswap', weapon: def.id,
        staged: plan.staged,
      };
      this._resetRecoilPattern();
      this._rig.reload(plan.seconds, this._reloadState.type, plan.staged ? plan : null, elapsed);
    }
  }

  deathReset() {
    this._rig.cancelQuickMelee?.();
    this._quickMeleeUntil = -Infinity;
    this._cancelEmptyReload();
    this._alive = false;
    this.cancelCharge();
    this.cancelReload();
    this._reloadState = null;
    this._completedReloadWeapon = null;
    this._adsT = 0;
    this._scopeActive = false;
    this._resetRecoilPattern();
    this.clearIntents();
    if (this._rig.root) this._rig.root.visible = true;
  }

  respawn({ mode = this._mode, weapon, now = this._now() } = {}) {
    this._cancelEmptyReload();
    this._alive = true;
    this._quickMeleeUntil = -Infinity;
    this._minigun = createMinigunState();
    this._thermalAt = null;
    this._mode = mode;
    this.cancelReload();
    this._reloadState = null;
    this._completedReloadWeapon = null;
    this._adsT = 0;
    this._scopeActive = false;
    this._bloomDeg = 0;
    this._resetRecoilPattern();
    this.clearIntents();

    if (!usesAuthoritativeOwnedWeapons(mode)) {
      // Keep the equipped and quick-swap slots across lives.
      this.resetToLoadout();
    } else if (Number.isInteger(weapon) && WEAPON_IDS[weapon]) {
      this._slot = weapon;
    }

    this._deployUntil = now + this.def.deployTime * 1000;
    this._nextFireAt = this._deployUntil;
    this._rig.setWeapon(WEAPON_IDS[this._slot]);
    if (this._rig.root) this._rig.root.visible = true;
  }

  /** Full state reset, used by the constructor (and tests); not tied to any menu. */
  menuReset() {
    if (this._chargeStart != null || this._chargeReleasedAt != null) this.cancelCharge();
    this._lockProgress = 0;
    this._lockReady = false;
    this._definitionCache = null;
    this._definitionContext = { chaosUpgrades: null, bastionUpgrades: null };
    this._weaponLoadout = {};
    this._glaiveReturn = null;
    this._glaiveServer = null;
    this._quickMeleeUntil = -Infinity;
    this._quickMeleeRequest = null;
    this._quickMeleePending = false;
    this._stopFlame();
    this._audio.minigunMotor?.(0, 0, false);
    this._cancelEmptyReload();
    this._slot = 0;
    this._lastSlot = 1;
    this._ammo = Object.create(null);
    this._minigun = createMinigunState();
    this._thermalAt = null;
    this._nextFireAt = 0;
    this._deployUntil = 0;
    this.cancelReload();
    this._reloadState = null;
    this._completedReloadWeapon = null;
    this._bloomDeg = 0;
    this._resetRecoilPattern();
    this._adsT = 0;
    this._wantAds = false;
    this._scopeActive = false;
    this._pendingShotIntent = null;
    this._chargeStart = null;
    this._chargeReleasedAt = null;
    this._chargeStored = 0;
    this._chargeHeldPrev = false;
    this._quarryBlock = 0;
    this._quarryPressSeq = null;
    this._allowFire = false;
    this._grenadeHandling = false;
    this._alive = true;
    this._mode = DEFAULT_MODE;
    this._chaosUpgrades = null;
    this._bastionUpgrades = null;
    this._owned = null;
    this._generation = 0;
    this._yaw = 0;
    this._pitch = 0;
    this._cameraX = 0;
    this._cameraY = 0;
    this._cameraZ = 0;
    this._speedXZ = 0;
    this._panic = 0;
    this._exhaustion = 0;
    this._crouching = false;
    this._pain = 0;
  }

  dispose() {
    if (this._disposed) return;
    this._cancelEmptyReload();
    this._disposed = true;
    this._alive = false;
    this.cancelReload();
    this._reloadState = null;
    this._completedReloadWeapon = null;
    this.clearIntents();
  }

  _acceptFrameContext({
    allowFire = false,
    allowMelee = allowFire,
    grenadeHandling = this._grenadeHandling,
    alive = this._alive,
    crouching = false,
    speedXZ = 0,
    panic = 0,
    exhaustion = 0,
    pain = 0,
    yaw = 0,
    pitch = 0,
    cameraX = 0,
    cameraY = 0,
    cameraZ = 0,
    nextInputSeq,
    generation = this._generation,
    lockReady = false,
    lockProgress = lockReady ? 1 : 0,
  } = {}) {
    this._allowFire = !!allowFire;
    this._lockProgress = clamp01(lockProgress);
    this._lockReady = this._lockProgress >= 1;
    this._allowMelee = !!allowMelee;
    this._grenadeHandling = !!grenadeHandling;
    this._alive = !!alive;
    if (!this._alive || !this._allowFire) this._stopFlame();
    this._crouching = !!crouching;
    this._speedXZ = Number.isFinite(speedXZ) ? speedXZ : 0;
    this._panic = clamp01(panic);
    this._exhaustion = clamp01(exhaustion);
    this._pain = clamp01(pain);
    this._yaw = Number.isFinite(yaw) ? yaw : 0;
    this._pitch = Number.isFinite(pitch) ? pitch : 0;
    this._cameraX = Number.isFinite(cameraX) ? cameraX : 0;
    this._cameraY = Number.isFinite(cameraY) ? cameraY : 0;
    this._cameraZ = Number.isFinite(cameraZ) ? cameraZ : 0;
    this._nextInputSeq = nextInputSeq;
    this._generation = generation;
    this._syncStinger();
  }

  _cancelEmptyReload() {
    this._queuedReload = false;
    if (this._emptyReloadTimer !== null) this._clearTimer(this._emptyReloadTimer);
    this._emptyReloadTimer = null;
  }

  _scheduleEmptyReload(weaponId, generation) {
    this._cancelEmptyReload();
    this._emptyReloadTimer = this._setTimer(() => {
      this._emptyReloadTimer = null;
      if (
        this._network.isCurrentGeneration(generation) &&
        this._network.isRunning() &&
        this._alive && this._ammo[weaponId]?.mag === 0 &&
        WEAPON_IDS[this._slot] === weaponId
      ) {
        this.startReload(this._now());
      }
    }, 240);
  }
}
