import { applyAttachmentModel } from './attachment-model.js';
import { applyStattrakModule } from './stattrak-module.js';
import { applyWeaponDisplay, weaponDisplayInView, WEAPON_DISPLAY_IN_VIEW } from './weapon-display.js';
import { applyGunCosmetics } from '../cosmetics/skins.js';
// First-person viewmodel facade: public gunfeel API plus one rig-owned
// material cache and one action-state owner.
import { weaponSwapProfile } from '../../../shared/weapon-swap.js';
import { WEAPONS } from '../../../shared/combatmath.js';
import * as THREE from '../vendor/three.module.js';
import { animateHeavyWeapon } from './heavy-weapon-animation.js';
import { animateChargeRifle } from './chargerifle-animation.js';
import { animateVoltlance } from './voltlance-animation.js';
import { glaivePresentationFor } from './glaive-presentation.js';
import { bubblePresentationFor } from './bubble-presentation.js';
import { stingerPresentationFor } from './stinger-presentation.js';
import { thunderboltAnimationFor } from './thunderbolt-animation.js';
import { SelvedgeMotion, selvedgeDrawOffset } from './selvedge-presentation.js';
import { DOPPLER_BUFFER_S, dopplerPresentationFor } from './doppler-presentation.js';
import { BOB, DEPLOY, TIMERS } from './defs.js';
import { FootstepCadence } from '../audio/footsteps.js';
import { buildGun, disposeGunModels } from './assemble.js';
import { createAdsStockTuck } from './ads-stock-tuck.js';
import { createAdsSightMount } from './ads-sight-mount.js';
import { fitHands } from './hand-fit.js';
import { WeaponActions, syncArcherAmmo, syncSkipjackAmmo } from './actions.js';
import { syncRocketAmmo } from './rocket-presentation.js';
import { MaterialCache } from './kit.js';
import { D2R, HIP, VM_FOV_BASE } from './models/common.js';
import { kickMassScale } from './defs.js';
import { WeaponTurnInertia } from './turn-inertia.js';
import { SPRINT_AIM_DIP } from './weapon-aim.js';
import { VaultHands } from './vault-hands.js';
import { ViewmodelArms } from './viewmodel-arms.js';
import { ThrowableHands } from './throwable-hands.js';
import { MedkitHands } from './medkit-hands.js';
import { FpvHandset } from './fpv-handset.js';
import { InteractHands } from './interact-hands.js';
import { QUICK_MELEE_SECONDS } from '../../../shared/quick-melee.js';
import { PICKAXE_SWING_SECONDS as SWING_S, pickaxeSwingPose } from './pickaxe-swing.js';

// Quick melee (V) presentation inside QUICK_MELEE_SECONDS: the pick pulls in
// from below, swings, stows; the returning weapon then rises (cosmetic only).
const QUICK_IN_S = 0.08, QUICK_OUT_S = 0.14, QUICK_RETURN_S = 0.14;

// Weapons with a running motor: its 0..1 level drives the hold's machine tremor.
// The rotary barrel reads the authoritative spin; the RIPTIDE flywheel reads the
// presentation's armed level, which dips on each throw and spins back up.
const MOTOR_IDS = Object.freeze({
  minigun: Object.freeze({ level: (rig) => rig._minigunState?.spin || 0, tremor: 0.0012 }),
  glaive: Object.freeze({ level: (rig) => rig._glaiveMotion?.motor || 0, tremor: 0.0003 }),
});

export class ViewmodelRig {

  /** Parented to the MAIN camera at (0,0,0). Builds nothing until setWeapon(). */
  constructor(camera) {
    this.camera = camera;
    this.root = new THREE.Group();
    this.root.matrixAutoUpdate = true;
    this.root.renderOrder = 10;
    this.posG = new THREE.Group();                                 // dynamic translation layer
    this.pivot = new THREE.Group();                                // static pos + dynamic ROTATION
    this.pivot.rotation.order = 'YXZ';
    this.comp = new THREE.Group();                                 // cancels pivot -> rotation about grip
    this.content = new THREE.Group();                              // animated base pose (hip<->ADS)
    camera.add(this.root);
    this.root.add(this.posG); this.posG.add(this.pivot);
    this.pivot.add(this.comp); this.comp.add(this.content);
    this._vaultHands = new VaultHands(this.root);
    this._medkitHands = new MedkitHands(this.root);
    // The Engineer's FPV handset (raised on a drone launch, lowered on link loss): ctx.fpvHandset.
    this._fpvHandset = new FpvHandset(this.root);
    this._fpvStowed = false;
    // Hold-to-use interactions (plant, defuse, revive, repair, hack): ctx.interact, an InteractAnim frame.
    this._interactHands = new InteractHands(this.root);
    this._interactStowed = false;
    this._throwableHands = new ThrowableHands(this.root, (event) => this.onGrenadeCue?.(event));
    // Arms live in the same camera-local, fov-counter-scaled space as the gun,
    // so they follow the held weapon's gloves through every bob, kick and aim.
    this._arms = new ViewmodelArms(this.root);
    // Arm-worn gear ({ standIn(content, hip, hipYaw), place(arms) }, the titanfall pilot's wrist display): rides the
    // posed forearm.
    this.armGear = null;

    this._disposed = false;
    this._models = {};                 // lazily-built gun cache keyed by weapon id
    this._materials = new MaterialCache();
    this._mastery = {};                // per-weapon {kills,headshots} from the welcome payload
    this._chargeOrb = new THREE.Group();
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.012, 16, 12),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0xddefff).multiplyScalar(3), transparent: true, opacity: 0.18,
        blending: THREE.AdditiveBlending, depthTest: true, depthWrite: false, toneMapped: false }));
    this._chargeOrb.add(core);
    for (let i = 0; i < 2; i++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.019 + i * 0.007, 0.0008, 4, 32),
        new THREE.MeshBasicMaterial({ color: i ? 0x86edff : 0xc9a2ff,
          transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending,
          depthTest: true, depthWrite: false, toneMapped: false }));
      ring.rotation.x = i * Math.PI / 2;
      this._chargeOrb.add(ring);
    }
    this._chargeOrb.visible = false;
    this._cur = null;                  // active model bundle
    this._glaive = null;               // GlaivePresentation for the drawn RIPTIDE, else null
    this._glaiveMotion = null;         // last presentation layers {pushZ, tiltYaw, tiltPitch, motor}
    this._glaiveState = null;          // authoritative {discs, magSize, fab01} from WeaponState
    this._bubble = null;               // BubblePresentation for the drawn SUDSBLASTER, else null
    this._bubbleState = null;          // authoritative {mag, magSize} from WeaponState
    this._stinger = null;              // seeker lamps and launch-cover presentation
    this._stingerState = null;         // frame-authoritative {mag, lockProgress, reloading}
    this._thunderbolt = null;          // four-orb drum and electric discharge presentation
    this._thunderboltState = null;     // ammunition/reload state, never filled by an animation
    this._selvedge = null;
    this._doppler = null;              // recoiling unit, sheaves and cartridge stack of the drawn SP-2
    this._dopplerState = null;         // {mag, magSize} from WeaponState
    this._skipjackState = null;        // total chambered + cassette rounds from WeaponState
    this._archerState = null;          // chambered missile count from WeaponState
    this._rocketState = null;          // chambered warhead count from WeaponState
    this._weaponDisplay = null;        // titanfall on-gun display model (weapon-display.js), else null
    this._weaponDisplayInView = true;  // the drawn gun's counter on screen at its last settled pose
    this._id = null;
    this._now = 0;                     // rig-local clock, advanced only by update()
    this._queue = [];                  // deferred timer-boundary events {at, fn}

    this._spr = { pitch: { p: 0, v: 0 }, yaw: { p: 0, v: 0 }, push: { p: 0, v: 0 } }; // kick springs
    this._turn = new WeaponTurnInertia(); // camera-independent, weight-limited weapon orientation
    this._air = { p: 0, v: 0 };         // damped vertical inertia across takeoff/landing
    this._nadeThrowT = 0;               // seconds left in the throw lunge
    this._flinchPending = 0;            // latched startle strength, landed in update()
    this._swingT = 0;                   // seconds left in the pickaxe chop (T.melee only)
    this._swingContact = false;          // accepted contact for this swing: false or the progress it arrived at
    this._swingPose = {};                // reused pickaxeSwingPose output
    this._quickReturnT = 0;              // seconds left in the post-quick-melee weapon rise
    this._chargeT = 0;                  // held capacitor charge 0..1 (coil glow floor + squeeze)
    this._lean = { p: 0, v: 0 };        // lagged lateral lean (m) from strafing, mass-scaled
    this._surge = { p: 0, v: 0 };       // lagged fore/aft surge (m) from acceleration
    this._wasGrounded = true;
    this._landingLoad = 0;
    this._bobVal = 0;                  // public bobAmt readback for HUD/audio glue
    this._gait = 0;
    this._swim = 0;                    // 0..1 floating blend: the carried gun rides low and sways
    this._sprint = 0;
    this._crouchBlend = 0;
    this._yawFlip = 1;                 // alternating yaw kick sign (wobble seeds it)
    this._rngState = 0xB041;           // mulberry-lite seed, reseeded per magazine below

    this._adsTarget = 0; this._adsSmooth = 0; this._fovScale = 1;
    this._depT = 99;                   // deploy timeline cursor (>=1 == settled)
    this._lockUntil = 0;               // rof-referenced fire gate
    this._stallUntil = Infinity;       // anti-wedge: auto-pumps if mode never calls back
    this._flashT = -1; this._lightT = -1;

    // Timing hooks for the effects/UI/audio agents. All optional; invoked strictly at
    // TIMERS boundary crossings so external glue stays decoupled from internals.
    this.onShellEject = null;   // ({pos:[xyz], vel:[xyz], spin:[xyz]}) — world-space toss recipe
    this.onMuzzleFlash = null;  // (posWorld:{x,y,z}, quatWorld) — first-fire-frame world anchor
    this.onBoltClack = null;    // (stepNum: 1|2|3)  — staged mechanical crossing cues
    this.onReloadClick = null;  // (n:int>=1)       — drop/insert/tap or tube thunk counter
    this.onGrenadeCue = null;   // ({cue,type,charge}) — draw, pin/ignite, ready, throw contacts

    this._tmpV = new THREE.Vector3(); this._tmpQ = new THREE.Quaternion();
    this._aimQ = new THREE.Quaternion();
    this._cameraQ = new THREE.Quaternion();
    this._cosmeticQ = new THREE.Quaternion();
    this._aimEuler = new THREE.Euler(0, 0, 0, 'YXZ');
    this._actions = new WeaponActions({
      onBoltClack: (step) => this.onBoltClack?.(step),
      onShellEject: () => this._emitShell(),
      onReloadClick: (step) => {
        // SUDSBLASTER prime: the fresh tank's click pumps the bulb and re-forms the film.
        if (step === 3) this._bubble?.prime();
        this.onReloadClick?.(step);
      },
      onPumpImpulse: (amount) => { this._spr.push.v += amount; },
    });
  }

  /* ------------------------------------ public API ----------------------------------------- */

  /** Keep the outgoing model attached until it has reached the holster. */
  equipWeapon(id) {
    // WeaponState can end a chop on its wall clock before this rig's capped frame clock does;
    // restore the real weapon now so a later cancelQuickMelee cannot discard the swap.
    if (this._quickMelee) this.cancelQuickMelee();
    if (!this._cur) { this.setWeapon(id); return; }
    const profile = weaponSwapProfile(WEAPONS[id]);
    this._swap = { id, elapsed: this._swap?.elapsed || 0, ...profile };
    this._actions.reset(this._cur);
    this._stinger?.reset({ ...this._stingerState, lockProgress: 0, reloading: false });
    if (this._thunderboltState) this._thunderboltState.reloading = false;
    this._thunderbolt?.reset({ ...this._thunderboltState, reloading: false });
    this._queue.length = 0;
    this._adsTarget = 0;
    this.flashOff(true);
  }

  setCosmetics(loadout) {
    this._cosmetics = loadout;
    this._vaultHands.setCosmetics(loadout);
    this._throwableHands.setCosmetics(loadout);
    this._medkitHands.setCosmetics(loadout);
    this._fpvHandset.setCosmetics(loadout);
    this._interactHands.setCosmetics(loadout);
    this._arms.setCosmetics(loadout);
    for (const [weapon, model] of Object.entries(this._models)) applyGunCosmetics(model, weapon, loadout);
  }

  /** Admission-time kill counts; a detached copy since the welcome payload is frozen. */
  setMastery(value) {
    const next = {};
    if (value && typeof value === 'object') for (const id of Object.keys(value)) {
      const row = value[id];
      if (WEAPONS[id] && row && Number.isSafeInteger(row.kills) && row.kills >= 0
        && Number.isSafeInteger(row.headshots) && row.headshots >= 0 && row.headshots <= row.kills)
        next[id] = { kills: row.kills, headshots: row.headshots };
    }
    this._mastery = next;
  }

  /** Optimistic StatTrak bump for a counted kill; the next admission refreshes authority. */
  noteKill(weapon, headshot) {
    if (!WEAPONS[weapon]) return;
    const row = this._mastery[weapon] || (this._mastery[weapon] = { kills: 0, headshots: 0 });
    row.kills++;
    if (headshot === true) row.headshots++;
  }

  /** Lazily builds `id`, swaps visibility, resets transient motion state, replays equip dip. */
  setWeapon(id) {
    this._quickMelee = null;
    this._quickReturnT = 0;
    this._swap = null;
    this._swapDraw = false;
    const key = TIMERS[id] ? id : 'rifle';                           // forgiving: bad key stays playable
    if (!this._models[key]) {
      const model = buildGun(key, this._materials);
      fitHands(model, key);                                         // first-person only, like the tuck
      model.adsMount = createAdsSightMount(model, key);             // first-person only, like the tuck
      model.adsTuck = createAdsStockTuck(model, key);               // first-person only
      this._models[key] = model;
    }
    const next = this._models[key];
    applyGunCosmetics(next, key, this._cosmetics);
    if (this._thunderboltState) this._thunderboltState.reloading = false;
    this._thunderbolt?.reset({ ...this._thunderboltState, reloading: false });
    this._actions.reset(this._cur);
    this._actions.reset(next);
    if (this._cur && this._cur !== next) this.content.remove(this._cur.root);
    this._cur = next; this._id = key;
    this.content.add(next.root);
    this._glaive = key === 'glaive' ? glaivePresentationFor(next) : null;
    this._glaiveMotion = null;
    if (this._glaive) this._glaive.reset(this._glaiveState?.discs);
    this._bubble = key === 'bubble' ? bubblePresentationFor(next) : null;
    if (this._bubble) this._bubble.reset(this._bubbleState?.mag, this._bubbleState?.magSize);
    this._stinger = key === 'stinger' ? stingerPresentationFor(next) : null;
    if (this._stinger) this._stinger.reset({ ...this._stingerState, lockProgress: 0, reloading: false });
    this._thunderbolt = key === 'thunderbolt'
      ? thunderboltAnimationFor(next, (step) => this.onBoltClack?.(step)) : null;
    this._thunderbolt?.reset(this._thunderboltState);
    this._selvedge = key === 'selvedge'
      ? next.selvedgeMotion ??= new SelvedgeMotion(next.extra.userData.selvedge) : null;
    this._selvedge?.reset();
    this._doppler = key === 'doppler' ? dopplerPresentationFor(next) : null;
    this._doppler?.reset(this._dopplerState?.mag, this._dopplerState?.magSize);
    this._restoreSkipjack();
    if (this._archerState) this.setArcher(this._archerState);
    if (this._rocketState) this.setRocket(this._rocketState);
    next.muzzleMarker.add(this._chargeOrb);
    this._chargeOrb.visible = false;
    this.pivot.position.copy(next.pivotCam);
    this.comp.position.copy(next.pivotCam).negate();

    this._spr.pitch = { p: 0, v: 0 }; this._spr.yaw = { p: 0, v: 0 }; this._spr.push = { p: 0, v: 0 };
    this._turn.reset(this.camera?.rotation?.y, this.camera?.rotation?.x);
    this._nadeWind = 0; this._nadeThrowT = 0;
    this._swingT = 0; this._swingContact = false;                     // no mid-swap slash residue
    this._lean.p = this._lean.v = 0;
    this._surge.p = this._surge.v = 0;
    this._chargeT = 0;
    if (key === 'chargerifle') animateChargeRifle(next.body, 0);
    if (key === 'lance') animateVoltlance(next.body, 0);
    this._flameActive = false;
    this._flameFuel = 1;
    this._fallSpeed = 0;
    this._queue.length = 0;
    this._lockUntil = this._now; this._stallUntil = Infinity;
    this._rngState = (0xB041 ^ (key.charCodeAt(0) * 7919)) | 0;      // deterministic-ish per-mag seed
    this._yawFlip = this._rng() < 0.5 ? 1 : -1;
    this._uniSet(1, 0);                                              // fresh draw: glow pop, cold barrel
    this.flashOff(true);
    this._depT = 0;                                                  // replay DEPLOY raise/settle curve
    this._applyBasePose();                                           // snap content pose immediately
  }

  quickMelee() {
    if (!this._cur || this.grenadeActive || this._swap || this._quickMelee) return false;
    // The pick is already in hand: V is one plain swing, no stow-and-raise dip.
    if (this._id === 'knife') return this.fire();
    const weapon = this._id;
    this.setWeapon('knife');
    this._depT = 1;
    if (!this.fire()) { this.setWeapon(weapon); this._depT = 1; return false; }
    this._quickMelee = { weapon, remaining: QUICK_MELEE_SECONDS };
    return true;
  }

  cancelQuickMelee() {
    if (!this._quickMelee) return;
    if (this._quickMelee.weapon === 'knife') { this._quickMelee = null; return; }
    this.setWeapon(this._quickMelee.weapon);
    this._depT = 1;
    this._quickReturnT = QUICK_RETURN_S;
  }

  /** Only accepted local contacts (block or player) add the wrist rebound; misses follow through. */
  pickaxeContact() {
    if (this._id === 'knife' && this._swingT > 0 && this._swingContact === false) {
      this._swingContact = 1 - this._swingT / SWING_S;
    }
  }
  /** A nearby crack startles the hold. Latched: the impulse lands in update()
   * under ADS damping and reduced-motion suppression, like every other layer. */
  flinch(strength = 1) {
    if (!(strength > 0)) return;
    this._flinchPending = Math.max(this._flinchPending || 0, Math.min(1, strength));
  }

  /**
   * One accepted/enqueued shot envelope: spring impulses from WEAPONS canonical recoil (mirrored
   * into TIMERS viewKick by defs.js), glow+heat shader spikes, 60ms billboard flash + 80ms muzzle light,
   * timer-driven choreography enqueues, rof lockout, callback dispatch. Returns false when busy.
   */
  fire(def = WEAPONS[this._id]) {
    const cur = this._cur; if (!cur || this.grenadeActive || this._swap || (this._swapDraw && this._depT < 1)) return false;
    const T = cur.T;
    const now = this._now;
    // Rotary cadence is metered by WeaponState, like the continuous nozzle.
    // A second frame-rounded rate gate would turn 1200 RPM into 900 at 30fps.
    if (this._id === 'minigun' ? this._actions.cycling || this._actions.reloading : this.isBusy(now)) return false;
    // The weapon state meters continuous fuel. Heating the nozzle does not cycle
    // a bolt or repeatedly kick/flash like individual firearm discharges.
    if (T.continuous) {
      this._uniSet(1, Math.min(1, cur.uni.uHeat.value + 0.12));
      return true;
    }
    // Melee uses the hand-pivot chop and contact rebound instead of gun recoil.
    // The rate cap paces swings; muzzle flash and barrel heat remain inactive.
    if (T.melee) {
      this._swingContact = false;
      this._swingT = SWING_S;
      this._lockUntil = Math.max(this._lockUntil, now + 60000 / T.rof / 1000);
      return true;
    }


    const mass = kickMassScale(T.weightKg);                          // <1 heavy, >1 light
    const wn = Math.sqrt(T.kick.stiffness * mass);
    const flip = (this._yawFlip = -this._yawFlip);
    const jitter = 0.8 + this._rng() * 0.4;                          // seeded wobble multiplier
    const pr = (def?.recoil?.pitch ?? T.viewKick.pitchDeg) * D2R;
    const yr = (def?.recoil?.yaw ?? T.viewKick.yawDeg) * D2R * T.kick.yawWobble * jitter * flip;
    // Velocity kicks scaled by sqrt(k): a light gun snaps up and back fast, a heavy one
    // lifts less but on a slower spring, so the muzzle is still climbing when the next
    // round leaves and sustained fire visibly wallows instead of buzzing.
    // SP-2 DOPPLER, shifted pulse: both rounds of a doublet are gone before the recoiling
    // unit meets its buffer, so the gun kicks late and once. A last single round kicks at once.
    const doublet = this._doppler ? Math.max(1, Math.min(2, this._dopplerState?.mag ?? 2)) : 0;
    const kick = () => {
      this._spr.pitch.v += pr * wn * 0.9;
      this._spr.yaw.v += yr * wn * 0.9;
      this._spr.push.v += ((this._selvedge ? 0.075 : this._id === 'minigun' ? 0.10 : 0.35) + pr * 1.1) * Math.sqrt(mass);
    };
    if (doublet === 2) {
      // The first round only nudges the hold; the buffer delivers the rest.
      this._spr.push.v += 0.12 * Math.sqrt(mass);
      this._enqueue(DOPPLER_BUFFER_S, kick);
    } else kick();

    this._uniSet(1, Math.min(1, cur.uni.uHeat.value + 0.5)); // burst heat accumulator, capped
    // The disc leaves a pneumatic spindle: no muzzle flash, the presentation plays the throw.
    if (this._glaive) this._glaive.throw(def?.glaive?.outMs);
    else if (this._bubble) this._bubble.fire();   // soap, not powder: the film releases, no flash
    else if (this._selvedge) this._selvedge.release();
    else if (this._thunderbolt) this._thunderbolt.fire();
    else this.revealFlash();
    if (this._doppler) {
      this._doppler.fire(doublet, T.doubletGap);
      if (doublet === 2) this._enqueue(T.doubletGap, () => { if (this._id === 'doppler') this.revealFlash(); });
    }
    this._stinger?.fire();

    const cycMs = 60000 / T.rof;          // rpm-referenced gate — literally the fire-cap definition
    this._lockUntil = Math.max(this._lockUntil, now + cycMs / 1000);

    if (T.cycleBack) {
      // Mode owns rechambering (rig.pumpAnim()/boltAnim()); deadline prevents a lost event wedging
      // the busy gate forever. The bolt length itself is T.cycleMs, read by WeaponActions.beginCycle.
      this._stallUntil = now + cycMs / 1000 + 0.15;
    } else if (this._bubble) {
      // The bulb plunger jerks back; there is no bolt to clack.
      this._enqueue(0.014, () => this._actions.startJerk(this._id, this._cur, T.boltTravel, 0.05));
    } else if (this._thunderbolt) {
      // The drum presentation owns its latch/index/lock contacts at .06/.17/.30 s.
      this._enqueue(0.014, () => this._actions.startJerk(this._id, this._cur, T.boltTravel, 0.05));
    } else if (this._selvedge || this._id === 'minigun') {
      // The spool and rotary feed each use their own mechanical cycle.
      if (T.ejectOnFire) this._enqueue(0.025, () => this._emitShell());
    } else if (this._stinger) {
      // The uncaging switch settles after launch; a launcher has no rifle bolt.
      this._enqueue(0.014, () => this._actions.startJerk(this._id, this._cur, T.boltTravel, 0.18));
    } else if (this._doppler) {
      // The carrier cycles once per round inside the sliding unit; the second case
      // leaves while the first is still in the air, then the unit clacks back into battery.
      const cycle = at => {
        this._enqueue(at + 0.006, () => { if (this._id === 'doppler') this._actions.startJerk(this._id, this._cur, T.boltTravel, 0.026); });
        this._enqueue(at + 0.020, () => { if (this._id === 'doppler') this._emitShell(); });
      };
      cycle(0);
      if (doublet === 2) cycle(T.doubletGap);
      this._enqueue(0.010, () => { if (this.onBoltClack) this.onBoltClack(1); });
      this._enqueue(DOPPLER_BUFFER_S + 0.10, () => { if (this.onBoltClack) this.onBoltClack(2); });
    } else {
      this._enqueue(0.010, () => { if (this.onBoltClack) this.onBoltClack(1); }); // rack back
      this._enqueue(0.014, () => {
        this._actions.startJerk(this._id, this._cur, T.boltTravel, 0.05);
      });       // snappy reciprocation
      this._enqueue(Math.max(0.030, T.rechargeDur * 0.8), () => {
        if (this.onBoltClack) this.onBoltClack(2);                               // snapped home
      });
      if (T.ejectOnFire) this._enqueue(0.045, () => this._emitShell());          // bolt-clear moment
    }

    if (this.onMuzzleFlash && !this._selvedge) {
      cur.muzzleMarker.updateWorldMatrix(true, false);
      cur.muzzleMarker.getWorldPosition(this._tmpV);
      cur.muzzleMarker.getWorldQuaternion(this._tmpQ);
      this.onMuzzleFlash(this._tmpV.clone(), this._tmpQ.clone());
    }
    if (this._id === 'mgl') this._actions.beginSkipjackShot(cur, this._skipjackState?.mag);
    if (this._id === 'archer' && cur.extra.userData.archer?.round) {
      this.setArcher({ mag: Math.max(0,
        (this._archerState?.mag ?? cur.extra.userData.archer.authoritativeMag) - 1) });
    }
    if (this._id === 'rocket' && cur.extra.userData.rocketReload) {
      this.setRocket({ mag: Math.max(0,
        (this._rocketState?.mag ?? cur.extra.userData.rocketReload.authoritativeMag) - 1) });
    }
    return true;
  }

  setMinigun(state) { this._minigunState = { ...state }; }

  /** RIPTIDE authority each frame: discs in hand (mag), magSize, optional fabricate 0..1. */
  setGlaive(state) {
    this._glaiveState = state ? { discs: state.discs, magSize: state.magSize, fab01: state.fab01 ?? null } : null;
    if (this._glaive && state) this._glaive.setDiscs(state.discs, state.magSize, state.fab01 ?? null);
  }

  /**
   * A RIPTIDE return: R (every disc out) or one own disc turning home (`all:false`).
   * `world` {x,y,z} is the turning disc; its screen side sets the view-tilt direction.
   */
  glaiveReturn({ world = null, all = true } = {}) {
    if (!this._glaive) return;
    let screenX = 0;
    if (world && Number.isFinite(world.x) && this.camera?.matrixWorldInverse) {
      this.camera.updateMatrixWorld();
      const view = this._tmpV.set(world.x, world.y, world.z).applyMatrix4(this.camera.matrixWorldInverse);
      // In front of the eye (-z) the projected x is the screen side; behind it, keep centre.
      if (view.z < 0) screenX = this._tmpV.set(world.x, world.y, world.z).project(this.camera).x;
    }
    this._glaive.returnLeg({ screenX, all });
  }

  /** The authoritative `caught:true` event for one of the local player's discs. */
  glaiveCatch() { this._glaive?.caught(); }

  /** SUDSBLASTER authority each frame: rounds in the soap tank (the suds level). */
  setBubble(state) {
    this._bubbleState = state ? { mag: state.mag, magSize: state.magSize } : null;
    if (this._bubble && state) this._bubble.setMag(state.mag, state.magSize);
  }

  /** The AX-9 seeker only shows the live lock while a launch tube is loaded. */
  setStinger(state) {
    this._stingerState = state ? { mag: state.mag, lockProgress: state.lockProgress, reloading: !!state.reloading } : null;
    this._stinger?.setState(this._stingerState);
  }

  /** Titanfall on-gun display model (weapon-display.js) or null; null strips every built gun's panel. */
  setWeaponDisplay(model) {
    this._weaponDisplay = model || null;
    if (!this._weaponDisplay) for (const [id, bundle] of Object.entries(this._models)) applyWeaponDisplay(bundle, id, null);
  }

  /**
   * The drawn gun carries a panel, the viewmodel is shown (not scoped, seated or spectating), the panel is on
   * screen at its last settled pose (not off the edge of a portrait phone) and, for a panel the sight picture
   * hides, not aiming down sights:
   * titanfall hides the floating ammo card (titan-ui.js). Swaps and throws keep it, so the card never flickers.
   */
  get weaponDisplayLive() {
    // A counter the sight picture hides (the ARCHER housing: mount.adsHidden, or a seat on folded-away stock)
    // hands back to the card in ADS.
    const hiddenInAds = this._displayHiddenInAds(this._cur);
    return !!(this._weaponDisplay && this._cur?.weaponDisplay && this.root.visible && this._weaponDisplayInView && !hiddenInAds);
  }

  _displayHiddenInAds(cur) {
    const mount = cur?.body.userData.displayMount;
    return !!mount && this._adsSmooth > 0.5 && (mount.adsHidden === true || cur.adsTuck?.carries(mount) === true);
  }

  /** Ammo updates never replace a rocket while the loading hand still owns it. */
  setArcher(state) {
    if (!state) return;
    if (!this._archerState) this._archerState = { mag: 0 };
    this._archerState.mag = Math.max(0, Math.trunc(Number(state.mag) || 0));
    const archer = this._models.archer?.extra.userData.archer;
    if (archer?.round) syncArcherAmmo(archer, this._archerState.mag);
  }

  /** RX-8 HAVOC warhead follows authoritative/predicted ammunition and reload seating. */
  setRocket(state) {
    if (!state) return;
    if (!this._rocketState) this._rocketState = { mag: 0 };
    this._rocketState.mag = Math.max(0, Math.trunc(Number(state.mag) || 0));
    const rocket = this._models.rocket?.extra.userData.rocketReload;
    if (rocket) syncRocketAmmo(rocket, this._rocketState.mag);
  }

  /** One round is already chambered; the cassette shows only the remaining rounds. */
  setSkipjack(state) {
    if (!state) {
      this._skipjackState = null;
      return;
    }
    if (!this._skipjackState) this._skipjackState = { mag: 0, magSize: 0 };
    this._skipjackState.mag = state.mag;
    this._skipjackState.magSize = state.magSize;
    const skipjack = this._models.mgl?.extra.userData.skipjack;
    if (!skipjack) return;
    // A running transfer keeps its traveling shell visible until it seats;
    // divergent authority cancels the transfer and restores the real count.
    syncSkipjackAmmo(skipjack, state.mag);
  }

  /** SP-2 cartridge stack follows the accepted/predicted magazine. */
  setDoppler(state) {
    this._dopplerState = state ? { mag: state.mag, magSize: state.magSize } : null;
    if (this._doppler && state) this._doppler.setMag(state.mag, state.magSize);
  }

  /** TB-4 orbs follow the same accepted/predicted ammunition as the HUD. */
  setThunderbolt(state) {
    this._thunderboltState = state ? { mag: state.mag, magSize: state.magSize,
      reloading: !!state.reloading } : null;
    const animation = thunderboltAnimationFor(this._models.thunderbolt);
    if (animation && state) animation.setState(state);
  }

  /** An empty trigger pull: the SUDSBLASTER film forms weakly and pops. */
  dryFire() { this._bubble?.dryFire(); this._stinger?.dryFire(); }

  setFlame(active, fuel = 1) {
    this._flameActive = !!active;
    this._flameFuel = Math.max(0, Math.min(1, fuel));
  }

  /**
   * Charge weapons: live 0..1 capacitor charge, including any retained energy. Drives the coil
   * glow floor and a slight rearward squeeze; presentation only, it never gates fire.
   */
  setCharge(t01) {
    this._chargeT = Math.max(0, Math.min(1, Number(t01) || 0));
    if (this._chargeT === 0) this._chargeOrb.visible = false;
    this._bubble?.setCharge(this._chargeT);
  }

  /** External button-hold ramp reaches us pre-normalized (0..1); we ease-polish + expose readback. */
  ads(t01) {
    this._adsTarget = Math.max(0, Math.min(1, Number(t01) || 0));
  }

  /** Magazine, belt box, tube, stripper, or cylinder reload choreography. */
  reload(dur, type, stages = null, elapsed = 0) {
    if (!this._cur) return;
    const skipjack = this._cur.extra.userData.skipjack;
    if (skipjack) {
      skipjack.shot = null;
      syncSkipjackAmmo(skipjack, this._skipjackState?.mag);
      // The slots still show the pre-swap reserve here; one round rides in the
      // chamber. A tactical swap keeps it; an empty swap strips a fresh round.
      const shown = skipjack.rounds.filter((round) => round.visible).length;
      const magSize = Math.max(1, Math.floor(Number(this._skipjackState?.magSize) || WEAPONS.mgl.magSize));
      const chambered = Math.floor(Number(this._skipjackState?.mag) || 0) > 0;
      skipjack.reload = { shown,
        fresh: Math.min(skipjack.rounds.length, magSize - (chambered ? 1 : 0)),
        chambered, fullLoad: magSize };
    }
    const started = this._actions.startReload(this._now - elapsed, dur, type, this._cur.T, stages,
      this._selvedge ? elapsed : 0);
    if (started && this._selvedge && elapsed > 0) {
      this._actions.update(this._now, 0, this._cur, this._cur.T);
    }
    const archer = this._cur.extra.userData.archer;
    if (started && archer?.round) {
      archer.reloading = true;
      archer.chambered.visible = false;
      // Seek immediately when recovering an already running server reload.
      this._actions.update(this._now, 0, this._cur, this._cur.T);
    }
    const rocketReload = this._cur.extra.userData.rocketReload;
    if (started && rocketReload) {
      rocketReload.reloading = true;
      rocketReload.seated = false;
      syncRocketAmmo(rocketReload, rocketReload.authoritativeMag);
      this._actions.update(this._now, 0, this._cur, this._cur.T);
    }
    this._bubble?.reload(dur, this._cur.T.magTimeline, elapsed);
    this._doppler?.reload(dur, elapsed);
    this._stinger?.setState({ ...this._stingerState, lockProgress: 0, reloading: true });
    this._thunderbolt?.reload();
  }

  /** Return the held gun smoothly while moving parts and ammunition restore immediately. */
  cancelReload() {
    if (!this._cur) return false;
    this._bubble?.cancelReload();
    this._doppler?.cancelReload();
    this._thunderbolt?.cancelReload();
    if (this._thunderbolt && this._thunderboltState) this._thunderboltState.reloading = false;
    const cancelled = this._actions.cancelReload(this._cur, { smooth: true });
    this._stinger?.reset({ ...this._stingerState, lockProgress: 0, reloading: false });
    this._restoreSkipjack();
    if (this._archerState) this.setArcher(this._archerState);
    if (this._rocketState) this.setRocket(this._rocketState);
    return cancelled;
  }

  /** Drop a SKIPJACK swap plan and show the authoritative reserve again. */
  _restoreSkipjack() {
    const skipjack = this._models.mgl?.extra.userData.skipjack;
    if (!skipjack) return;
    skipjack.reload = null;
    if (this._skipjackState) this.setSkipjack(this._skipjackState);
  }

  /**
   * `t01` is the selected throw power (a GRENADE_POWER_STEPS value): it sets the
   * gun wind-up, the hands' cock-back depth and the LOB underhand pose.
   * Explicit active supports the first held frame at zero charge. holdMs advances
   * draw/pin contacts even when a render frame is skipped; numeric-only callers remain valid.
   * The hands keep the type they drew until the hold ends.
   */
  grenadeCharge(t01, type = 0, holdMs = null, active = Number(t01) > 0) {
    this._nadeTarget = active ? Math.max(0, Math.min(1, Number(t01) || 0)) : 0;
    this._throwableHands.setCharge(t01, type, holdMs, active);
  }

  /** Release: a short forward lunge with a muzzle dip, then the springs settle it. */
  grenadeThrow(charge = 0.5, type = this._throwableHands.type) {
    this._throwableHands.throw(charge, type);
    const strength = 0.6 + Math.max(0, Math.min(1, Number(charge) || 0)) * 0.4;
    this._nadeThrowT = 0.34;
    this._nadeThrowStrength = strength;
    this._spr.push.v -= 0.9 * strength;                     // forward surge
    this._spr.pitch.v -= 0.12 * Math.sqrt(this._cur?.T.kick.stiffness || 200) * strength;
    this._nadeTarget = 0;
  }

  /**
   * `{reseat: true}` is the pin back: the hands put the pin back and drop over
   * THROWABLE_TIMING.reseat while the gun eases back. Without it the throwable
   * vanishes at once (death, lifecycle).
   */
  cancelGrenade(opts = {}) {
    this._throwableHands.cancel(opts);
    this._nadeTarget = this._nadeThrowT = 0;
    if (opts?.reseat && this._throwableHands.reseatElapsed !== null) return;
    this._nadeWind = 0;
    this.content.visible = true;
  }

  get grenadeActive() {
    const hands = this._throwableHands;
    return hands.held || hands.throwElapsed !== null || hands.returnElapsed !== null
      || hands.reseatElapsed !== null;
  }

  /** Manual staged cycles (mode-driven). Ignored when cycling already or gun lacks the linkage. */
  pumpAnim() { this._actions.beginCycle('pump', false, this._cur?.T); }
  boltAnim() { this._actions.beginCycle('bolt', false, this._cur?.T); }

  isBusy(now) { return (now ?? this._now) < this._lockUntil || this._actions.cycling; }

  get bobAmt() { return this._bobVal; }              // 0..~1 normalized walk-bob magnitude
  get currentAdsT01() { return this._adsSmooth; }    // HUD scope-opacity readback
  get turnLag() { return this._turn.readModel; }      // gun-only angular follower readback

  /** Read-only capture diagnostics; no animation state can be changed through this copy. */
  stressDiagnostics() {
    const actions = this._actions;
    const reload = actions._reload;
    return {
      stress: actions._stress,
      gripBeat: actions._gripBeat,
      reload: reload ? { phase: reload.lastFrac, durationSeconds: reload.dur, variant: reload.variant } : null,
      motion: { ...actions._motion },
    };
  }

  /** Live muzzle world position (uses the actual Object3D — correct through every nested shift). */
  getMuzzleWorldPos(out) {
    const o = out || new THREE.Vector3();
    if (!this._cur) return o.set(0, 0, 0);
    this._cur.muzzleMarker.getWorldPosition(o);
    return o;
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this.camera.remove(this.root);
    this._vaultHands.dispose();
    this._medkitHands.dispose();
    this._fpvHandset.dispose();
    this._interactHands.dispose();
    this._throwableHands.dispose();
    this._arms.dispose();

    this._chargeOrb.removeFromParent();
    for (const mesh of this._chargeOrb.children) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    this._actions.reset(this._cur);   // a mid-reload hand gets its own finger geometry back for disposal
    disposeGunModels(this._models, this._materials);
    this.content.clear();
    this.root.clear();
    this._queue.length = 0;
    this._actions.dispose(this._cur);
    this._models = {};
    this._cur = null;
    this._id = null;
  }

  /* ------------------------------------- simulation ---------------------------------------- */

  /**
   * @param dt      elapsed seconds; action clocks advance while spring steps stay capped at 0.033
   * @param ctx     {speed,grounded,groundContact,verticalVelocity,lateralSpeed,forwardSpeed,isSprinting,crouch,
   *                 panic,exhaustion,pain,aimSwayScale}
   *                Camera orientation is observed, never delayed or modified by this rig.
   */
  update(dt, ctx = {}) {
    if (!(dt > 0)) return;
    const elapsed = Math.min(dt, 0.25);
    let drawElapsed = elapsed;
    if (this._quickMelee) {
      this._quickMelee.remaining -= elapsed;
      if (this._quickMelee.remaining <= 1e-6) this.cancelQuickMelee();
    }
    dt = Math.min(dt, 0.033);
    if (this._swap) {
      this._swap.elapsed += elapsed;
      if (this._swap.elapsed >= this._swap.holster) {
        const pending = this._swap;
        drawElapsed = pending.elapsed - pending.holster;
        this.setWeapon(pending.id);
        this._swapDraw = true;
        this._swapDrawSeconds = pending.draw;
      }
    }
    const cur = this._cur;
    // The state's def already names the incoming gun while the outgoing one holsters, and
    // stays on the gun during a quick-melee knife: dress the shown model from its own loadout.
    const ownDef = ctx.weaponDef?.id === this._id ? ctx.weaponDef : null;
    const attachments = ownDef ? ownDef.attachments : ctx.weaponLoadout?.[this._id];
    if (cur) applyAttachmentModel(cur, this._id, attachments);
    // A mounted or removed foregrip moves the support hand; the attachment key says when.
    if (cur && cur.handFitKey !== cur.attachmentKey) {
      cur.handFitKey = cur.attachmentKey;
      fitHands(cur, this._id, cur.attachmentKey.split('/')[1]);
    }
    if (cur) applyStattrakModule(cur, this._id, attachments, this._mastery?.[this._id]?.kills);
    // A counter about to be built seats on the gun at rest, not on its bent aimed shape.
    if (cur && !cur.weaponDisplay && this._weaponDisplay?.id === this._id && cur.body.userData.displayMount) cur.adsMount?.apply(0);
    if (cur) applyWeaponDisplay(cur, this._id, this._weaponDisplay);
    if (cur) animateHeavyWeapon(cur.body, { dt: elapsed, time: this._now,
      minigun: this._minigunState, flameActive: this._flameActive, fuel: this._flameFuel });
    if (cur && this._id === 'chargerifle') animateChargeRifle(cur.body, this._chargeT, this._now, !!ctx.reducedMotion);
    if (cur && this._id === 'lance') animateVoltlance(cur.body, this._chargeT, this._now, !!ctx.reducedMotion);
    const speed = ctx.speed || 0, grounded = ctx.grounded !== false;
    // Floating swimmers are never grounded, so the jump/land springs and the
    // airborne dampen must not fire; the shared stance rule is swimming && !grounded.
    const swimming = !!ctx.swimming && !grounded;
    const airborne = !grounded && !swimming;
    const verticalVelocity = Number.isFinite(ctx.verticalVelocity) ? ctx.verticalVelocity : 0;
    const lateralSpeed = Number.isFinite(ctx.lateralSpeed) ? ctx.lateralSpeed : 0;
    const forwardSpeed = Number.isFinite(ctx.forwardSpeed) ? ctx.forwardSpeed : 0;
    const sprinting = !!ctx.isSprinting, crouching = !!ctx.crouch;
    const vaulting = !!ctx.vaulting;
    // Camera orientation is fixed for this frame: the vault and bandaging arms hang
    // from pitch-following shoulders, and the shot pose below reads the same basis.
    this.camera.getWorldQuaternion(this._cameraQ);
    this._aimEuler.setFromQuaternion(this._cameraQ, 'YXZ');
    const viewPitch = this._aimEuler.x;
    const vaultBlend = this._vaultHands.update(elapsed, vaulting, ctx.vaultProgress, viewPitch);
    const throwableBlend = this._throwableHands.update(elapsed, { suppressed: vaulting, pitch: viewPitch });
    const healing = !!ctx.medkitActive && !vaulting;
    const medkitBlend = this._medkitHands.update(elapsed, healing, ctx.medkitProgress, ctx.reducedMotion, viewPitch);
    // The FPV handset (FpvTransition frame): the gun stays stowed from the launch until the handset is down,
    // then draws again with the deploy curve.
    const fpv = ctx.fpvHandset;
    this._fpvHandset.update(elapsed, fpv || {}, viewPitch);
    const fpvStowed = !!fpv?.weaponHidden;
    if (this._fpvStowed && !fpvStowed) this._depT = 0;
    this._fpvStowed = fpvStowed;
    // An interaction hold (InteractAnim frame): the gun stays stowed until the hands are gone, then draws again.
    const interact = ctx.interact;
    this._interactHands.update(elapsed, interact, viewPitch, { reducedMotion: !!ctx.reducedMotion, nowMs: ctx.nowMs ?? 0 });
    const interactStowed = !!interact?.weaponHidden;
    if (this._interactStowed && !interactStowed) this._depT = 0;
    this._interactStowed = interactStowed;
    this.content.visible = throwableBlend < 0.92 && !healing && medkitBlend < 0.05 && !fpvStowed && !interactStowed;
    this._now += elapsed;
    this._drainQueue();

    /* fov counter-scale trick — apparent size locked while WEAPONS.adsFov zooms the real camera */
    const live = (this.camera && this.camera.fov) || VM_FOV_BASE;
    const target = Math.tan((VM_FOV_BASE / 2) * D2R) / Math.tan((live / 2) * D2R);
    this._fovScale += (Math.max(0.75, Math.min(3.2, target)) - this._fovScale) * Math.min(1, dt * 18);
    this.root.scale.setScalar(this._fovScale);

    if (!cur) { this._decayFx(dt, null); return; }
    const T = cur.T;

    /* springs: semi-implicit Euler, 4 equal substeps (h <= 8.25ms, omega^2*h safe for k<=300).
       Mass scaling lowers the natural frequency for heavy guns while keeping the damping ratio. */
    const mass = kickMassScale(T.weightKg);
    const K = T.kick.stiffness * mass, C = T.kick.damping * Math.sqrt(mass);
    const h = dt / 4;
    for (let i = 0; i < 4; i++) {
      this._spring(this._spr.pitch, K, C, h);
      this._spring(this._spr.yaw, K, C, h);
      this._spring(this._spr.push, K * 1.2, C * 1.4, h);            // stiffer shove settles faster
    }

    /* vertical inertia: camera follows physics immediately, the carried gun trails on a damped spring */
    let contact = ctx.groundContact;
    if (!contact) {
      contact = this._previewContacts ??= new FootstepCadence();
      contact.update(elapsed, ctx);
    }
    if (airborne && this._wasGrounded && !vaulting && verticalVelocity > 0.5) this._air.v -= BOB.jumpTakeoffImpulse;
    this._wasGrounded = !airborne;
    this._air.v -= BOB.landImpactImpulse * contact.landing;
    // A harder catch takes longer to settle back to ready.
    this._landingLoad = Math.max(contact.landing, this._landingLoad * Math.exp(-5 * elapsed));
    const recovery = 1 / (1 + this._landingLoad * 0.5);
    const airTarget = !airborne ? 0 : Math.max(
      -BOB.airOffsetClamp,
      Math.min(BOB.airOffsetClamp, -verticalVelocity * BOB.airVelocityLag),
    );
    for (let i = 0; i < 4; i++) {
      this._springTo(
        this._air,
        airTarget,
        BOB.airSpringStiffness * recovery ** 2,
        BOB.airSpringDamping * recovery,
        h,
      );
    }

    const turn = ctx.weaponAim?.turn || this._turn.update(dt, {
      yaw: this.camera?.rotation?.y,
      pitch: this.camera?.rotation?.x,
      weightKg: T.weightKg,
      handling: ownDef?.handling || WEAPONS[this._id]?.handling,
      ads: this._adsSmooth,
    });

    /* body-motion inertia: the carried mass trails strafes and stops on a loose, heavy spring */
    const leanTarget = Math.max(-1, Math.min(1, -lateralSpeed / 6.2)) * BOB.leanMax * (1 - this._adsSmooth * 0.7);
    const surgeTarget = Math.max(-1, Math.min(1, forwardSpeed / 6.2)) * BOB.surgeMax * (1 - this._adsSmooth * 0.7);
    const bodyK = BOB.bodySpringStiffness * mass, bodyC = BOB.bodySpringDamping * Math.sqrt(mass);
    for (let i = 0; i < 4; i++) {
      this._springTo(this._lean, leanTarget, bodyK, bodyC, h);
      this._springTo(this._surge, surgeTarget, bodyK, bodyC, h);
    }

    /* The hold dips on either boot plant and shifts toward the supporting foot. */
    const follow = 1 - Math.exp(-12 * elapsed);
    this._swim += ((swimming ? 1 : 0) - this._swim) * follow;
    this._gait += ((grounded && !vaulting ? Math.min(1, speed / 4.4) : 0) - this._gait) * follow;
    this._sprint += ((sprinting && grounded && !crouching && !vaulting ? 1 : 0) - this._sprint) * follow;
    this._crouchBlend += ((crouching ? 1 : 0) - this._crouchBlend) * follow;
    const spdN = this._gait;
    const ampMul = (1 + (BOB.sprintAmpMul - 1) * this._sprint)
      * (1 + (BOB.crouchDampen - 1) * this._crouchBlend) * (1 - vaultBlend);
    const carryMotion = (ctx.reducedMotion ? 0.15 : 1) * (1 - 0.8 * this._adsSmooth);
    const bobX = -Math.sin(contact.phase) * BOB.walkHorz * ampMul * spdN * carryMotion;
    const bobY = Math.cos(contact.phase * 2) * BOB.walkVert * ampMul * spdN * (0.8 + this._sprint * 0.2) * carryMotion;
    const airOffset = this._air.p * carryMotion;
    this._bobVal = Math.min(1, Math.abs(bobY) / (BOB.walkVert * BOB.sprintAmpMul) +
                                Math.abs(bobX) / (BOB.walkHorz * BOB.sprintAmpMul));

    /* ADS polish: approach rate inverted from canonical adsTime, smoothstep the eased value */
    const rate = 2.2 / Math.max(0.05, T.adsTime);
    this._adsSmooth += (this._adsTarget - this._adsSmooth) * Math.min(1, rate * dt);
    const adsE = this._smooth01(this._adsSmooth);

    /* deploy timeline: rise over DEPLOY.raise slice, spring overshoot, quenched by settleBy */
    this._depT = Math.min(1.0001, this._depT + drawElapsed / Math.max(0.05, this._swapDraw ? this._swapDrawSeconds : T.deployTime));

    /* Baseline idle life plus hidden condition motion. Both are deterministic rig-clock functions. */
    const panic = Math.max(0, Math.min(1, Number(ctx.panic) || 0));
    const exhaustion = Math.max(0, Math.min(1, Number(ctx.exhaustion) || 0));
    const cosmeticMotion = ctx.reducedMotion ? 0 : 1;
    const distress = panic * cosmeticMotion;
    const aimSwayScale = Number.isFinite(ctx.aimSwayScale)
      ? Math.max(0, Math.min(2, ctx.aimSwayScale))
      : 1;
    const condDamp = 1 - adsE * 0.35;
    const phase = cur.conditionPhase;
    const breathe = Math.sin(this._now * (BOB.idleFreq + panic * 0.45) * Math.PI * 2) * BOB.idleAmp *
      (1 - adsE * 0.6) * aimSwayScale * (1 + panic * 0.7) * cosmeticMotion;
    const exhaustedBreath = Math.sin(this._now * (3.2 + exhaustion * 0.9) + phase) *
      BOB.idleAmp * 1.8 * exhaustion * condDamp * aimSwayScale * cosmeticMotion;
    const tremorX = (Math.sin(this._now * 7 + phase) * 0.00045 +
      Math.sin(this._now * 11 + phase * 1.7) * 0.00025) * distress * condDamp * aimSwayScale;
    const tremorY = (Math.sin(this._now * 8 + phase * 0.7) * 0.00040 +
      Math.sin(this._now * 12 + phase * 1.3) * 0.00020) * distress * condDamp * aimSwayScale;
    const conditionPitch = (Math.sin(this._now * 13 + phase) * 0.0015 * distress +
      Math.sin(this._now * 3.4 + phase) * 0.0030 * exhaustion) * condDamp * aimSwayScale * cosmeticMotion;
    const conditionYaw = Math.sin(this._now * 19 + phase * 0.8) * 0.0012 *
      distress * condDamp * aimSwayScale;
    // Grip-shift: slow positional drift as the hold resettles, on periods far
    // from breathing and tremor so the layers never phase-lock. Positional
    // only (sub-2mm), damped in ADS, per-weapon phase. Deterministic clock.
    const shiftScale = (1 - adsE * 0.8) * aimSwayScale * cosmeticMotion;
    const shiftX = (Math.sin(this._now * (Math.PI * 2 / 11) + phase) * 0.0016 +
      Math.sin(this._now * (Math.PI * 2 / 7.3) + phase * 1.3) * 0.0009) * shiftScale;
    const shiftY = (Math.sin(this._now * (Math.PI * 2 / 13) + phase * 0.7) * 0.0013 +
      Math.sin(this._now * (Math.PI * 2 / 8.1) + phase * 2.1) * 0.0008) * shiftScale;
    // Fear shake: visible high-frequency shudder on the hold so panic reads at a
    // glance, damped in ADS so aimed shots stay usable. Periods sit clear of the
    // breathing, tremor, grip-shift, and charge layers. Deterministic clock.
    const fearScale = distress * (1 - adsE * 0.75) * aimSwayScale * cosmeticMotion;
    const fearX = (Math.sin(this._now * 29 + phase * 1.3) * 0.0022 +
      Math.sin(this._now * 71 + phase * 0.6) * 0.0011) * fearScale;
    const fearY = (Math.sin(this._now * 37 + phase * 2.1) * 0.0018 +
      Math.sin(this._now * 59 + phase * 1.1) * 0.0009) * fearScale;
    const fearPitch = (Math.sin(this._now * 41 + phase * 0.9) * 0.006 +
      Math.sin(this._now * 67 + phase * 1.9) * 0.003) * fearScale;
    const fearYaw = (Math.sin(this._now * 31 + phase * 1.7) * 0.005 +
      Math.sin(this._now * 23 + phase * 0.4) * 0.0025) * fearScale;

    // Startle: a close crack jerks the hold down and in through the recoil
    // springs, so it reads on the gun without touching authoritative aim.
    if (this._flinchPending > 0) {
      const startle = Math.min(1, this._flinchPending) * (1 - adsE * 0.75) * cosmeticMotion;
      this._spr.pitch.v -= 0.18 * startle;
      this._spr.push.v += 0.08 * startle;
      this._flinchPending = 0;
    }
    /* ---------- choreography states ---------- */
    // Portrait screens frame the launchers tighter; the HAVOC reload also stages its round nearer the bore.
    const narrowScreen = this._smooth01(Math.max(0, Math.min(1, (1 - (this.camera?.aspect || 1)) / 0.54)));
    const rocketReload = this._id === 'rocket' ? cur.extra.userData.rocketReload : null;
    if (rocketReload) rocketReload.narrow = narrowScreen;
    const actionMotion = this._actions.update(this._now, elapsed, cur, T, ctx);
    const reloadDip = actionMotion.dip;
    const reloadRock = actionMotion.rock;
    // RIPTIDE disc states run after the reload/jerk layer so their visibility writes win.
    this._glaiveMotion = this._glaive ? this._glaive.update(elapsed) : null;
    const glaivePush = this._glaiveMotion?.pushZ || 0;
    const glaiveYaw = (this._glaiveMotion?.tiltYaw || 0) * cosmeticMotion;
    const glaivePitch = (this._glaiveMotion?.tiltPitch || 0) * cosmeticMotion;
    // SUDSBLASTER film, bulb and tank run after the reload layer too (the tank turns inside the mag).
    this._bubble?.update(elapsed, { speed01: this._sprint, leanX: this._lean.p * cosmeticMotion, adsT: adsE });
    this._stinger?.update(elapsed, { reloading: this._actions.reloading });
    this._thunderbolt?.update(elapsed, { reducedMotion: ctx.reducedMotion });
    // The unit slide runs after the reload/jerk layer: the carrier rides it.
    this._doppler?.update(elapsed);
    this._selvedge?.update(elapsed, this._depT, ctx.reducedMotion, ctx.stitchPinMs > 0);

    /* grenade wind-up + throw lunge (mass-scaled: a heavy gun is slower to pull aside) */
    const windRate = 9 * Math.sqrt(mass);
    this._nadeWind += (Math.max(this._nadeTarget || 0, throwableBlend) - this._nadeWind) * Math.min(1, dt * windRate);
    const wind = this._smooth01(this._nadeWind);
    let lunge = 0;
    if (this._nadeThrowT > 0) {
      this._nadeThrowT = Math.max(0, this._nadeThrowT - dt);
      lunge = Math.sin(Math.PI * (1 - this._nadeThrowT / 0.34)) * (this._nadeThrowStrength || 1);
    }
    /* capacitor charge: the gun creeps back into the shoulder and hums with a fine tremor */
    const chargeT = this._chargeT;
    const strain = (this._id === 'lance' ? chargeT ** 3 : chargeT * 0.12) * cosmeticMotion;
    const chargeZ = 0.045 * chargeT + Math.sin(this._now * 61) * 0.009 * strain;
    const chargeY = Math.sin(this._now * 47) * 0.007 * strain;
    const nadeX = -0.035 * wind + 0.02 * lunge + Math.sin(this._now * 73) * 0.006 * strain;
    const nadeY = -0.42 * wind - 0.03 * lunge + chargeY;
    const nadeZ = 0.03 * wind - 0.06 * lunge + chargeZ;
    const nadeRx = -0.14 * wind - 0.16 * lunge + Math.sin(this._now * 53) * 0.018 * strain;
    const nadeRz = 0.20 * wind + 0.08 * lunge;

    // The pick rides in the diagonal carry and chops down-inward about the fist.
    let swingX = 0, swingY = 0, swingZ = 0, swingRx = 0, swingRy = 0, swingRz = 0;
    if (this._swingT > 0) this._swingT = Math.max(0, this._swingT - elapsed);
    if (this._id === 'knife') {
      const pose = pickaxeSwingPose(this._swingT > 0 ? 1 - this._swingT / SWING_S : 1, this._swingContact,
        this._swingPose, this.camera?.aspect);
      swingX = pose.x; swingY = pose.y; swingZ = pose.z;
      swingRx = pose.rx; swingRy = pose.ry; swingRz = pose.rz;
    }
    // Quick melee: pull in from below, stow before the timer ends, then the
    // returning weapon rises. Never gates fire; the timers stay authoritative.
    let quickDip = 0;
    if (this._quickMelee && this._id === 'knife') {
      const t = QUICK_MELEE_SECONDS - this._quickMelee.remaining;
      quickDip = Math.max(1 - this._smooth01(Math.min(1, t / QUICK_IN_S)),
        this._smooth01(Math.max(0, Math.min(1, (t - QUICK_MELEE_SECONDS + QUICK_OUT_S) / QUICK_OUT_S))));
    }
    if (this._quickReturnT > 0) {
      this._quickReturnT = Math.max(0, this._quickReturnT - elapsed);
      quickDip = Math.max(quickDip, (this._quickReturnT / QUICK_RETURN_S) ** 2);
    }
    if (quickDip > 0) {
      swingX += 0.08 * quickDip; swingY -= 0.34 * quickDip; swingZ += 0.08 * quickDip;
      swingRx -= 0.55 * quickDip; swingRz -= 0.30 * quickDip;
    }

    /* sprint cant + counter-roll + inertia roll composition */
    const proneMotion = Math.sin(Math.PI * Math.max(0, Math.min(1, ctx.proneT || 0)));
    this._vaultDip = vaultBlend;
    const carry = this._sprint * (1 - adsE) * (1 - vaultBlend);
    const aimYaw = ctx.weaponAim?.yaw ?? turn.yaw;
    const aimPitch = ctx.weaponAim?.pitch ?? turn.pitch - SPRINT_AIM_DIP * this._sprint * (1 - adsE);
    const cant = BOB.sprintTiltZ * carry;
    const roll = bobX / (BOB.walkHorz || 1) * BOB.counterRoll * (1 - adsE * 0.5)
      + turn.roll
      + this._lean.p * BOB.leanRollPerMeter;
    const motorProfile = MOTOR_IDS[this._id];
    const motor = motorProfile ? motorProfile.level(this) : 0;
    const pressure = this._id === 'flamethrower' && this._flameActive ? 1 : 0;
    const machineTremor = Math.sin(this._now * (35 + motor * 55)) * motor * (motorProfile?.tremor || 0);

    /* ---------- compose transforms (condition offsets never touch the authoritative camera) ---------- */
    this.posG.position.set(
      turn.x + this._lean.p + bobX + tremorX + machineTremor + shiftX + fearX,
      turn.y + bobY + airOffset + breathe + exhaustedBreath + tremorY + Math.sin(this._now * 43) * pressure * 0.0008 + shiftY + fearY,
      this._spr.push.p + this._surge.p + pressure * 0.006
    );
    // World-space yaw/pitch offsets are not camera-local Euler offsets when the
    // player looks steeply up/down. Transform the actual shot orientation back
    // into camera space, then layer the short decorative recoil/carry motion.
    const shotYaw = Number.isFinite(ctx.shotYaw) ? ctx.shotYaw : this._aimEuler.y + aimYaw;
    const shotPitch = Number.isFinite(ctx.shotPitch) ? ctx.shotPitch : this._aimEuler.x + aimPitch;
    // The peek-lean cant rolls the view about the eye; the carried gun must share
    // it, or the counter-roll about the grip swings the sight off the shot ray.
    const shotRoll = Number.isFinite(ctx.viewRoll) ? ctx.viewRoll : 0;
    this._aimQ.setFromEuler(this._aimEuler.set(shotPitch, shotYaw, shotRoll, 'YXZ'));
    this._aimQ.premultiply(this._cameraQ.invert());
    this._cosmeticQ.setFromEuler(this._aimEuler.set(
      this._spr.pitch.p + airOffset * BOB.airPitchPerMeter + conditionPitch + fearPitch + glaivePitch,
      this._spr.yaw.p + conditionYaw + fearYaw + glaiveYaw,
      roll + cant + nadeRz, 'YXZ'));
    this.pivot.quaternion.copy(this._aimQ).multiply(this._cosmeticQ);

    /* base hip pose eased toward adsOffset absolute pose; dips layered on top */
    const dep = this._deployOffset();
    // Floating: the gun rides 5 cm lower with a slow lateral scull; ADS lifts it back.
    const swimCarry = this._swim * (1 - adsE);
    // Stowed (Conquest parachute / ejection seat): the gun drops out of the
    // frame muzzle-down, so the view reads "can't shoot" while the hands work the risers.
    this._stow = (this._stow || 0) + ((ctx.stowed ? 1 : 0) - (this._stow || 0)) * (1 - Math.exp(-7 * elapsed));
    const stow = this._smooth01(this._stow);
    const swimSway = Math.sin(this._now * 2.4) * 0.01 * swimCarry;
    const hip = T.hipOffset || HIP;
    // The top-loaded missile needs horizontal room on a portrait phone. Move
    // the hip presentation inward and away; aiming returns to the same sight
    // line and scale as desktop, without changing the weapon's local anchors.
    const launcherNarrow = this._id === 'archer' || this._id === 'rocket' || this._selvedge ? narrowScreen * (1 - adsE) : 0;
    this.content.position.set(
      hip.x + (T.adsOffset.x - hip.x) * adsE + nadeX + swingX + (dep.x || 0) - carry * 0.055 + (actionMotion.x || 0) + swimSway - 0.10 * launcherNarrow,
      hip.y + (T.adsOffset.y - hip.y - (cur.attachmentSightOffset || 0)) * adsE + reloadDip + dep.y + nadeY + swingY - this._vaultDip * 0.55 - proneMotion * 0.12 - carry * 0.065 - swimCarry * 0.05 - stow * 0.34,
      hip.z + (T.adsOffset.z - hip.z) * adsE + nadeZ + swingZ + (dep.z || 0) + carry * 0.045 + vaultBlend * 0.1 + (actionMotion.push || 0) + glaivePush + stow * 0.08 - 0.22 * launcherNarrow
    );
    this.content.rotation.set(dep.rx + reloadRock + nadeRx + swingRx - this._vaultDip * 0.65 - proneMotion * 0.22 - stow * 0.95,
      swingRy + (dep.ry || 0) + (actionMotion.yaw || 0) + (T.hipYaw || 0) * (1 - adsE) + (T.adsYaw || 0) * adsE,
      swingRz + (dep.rz || 0) + this._vaultDip * 0.18 + (actionMotion.roll || 0) + swimCarry * 0.06 + stow * 0.35);
    this.content.scale.setScalar(this._id === 'knife' ? this._swingPose.s || 1 : 1 - 0.28 * launcherNarrow);
    // The aimed gun settles below its sights; the sights move up by the same amount and keep the camera axis.
    const mount = cur.adsMount?.apply(adsE);
    if (mount) { this.content.position.x += mount.x; this.content.position.y += mount.y; this.content.position.z += mount.z; }
    cur.adsTuck?.apply(adsE);
    // A counter whose seat folded away with the stock goes with it.
    if (cur.weaponDisplay && cur.adsTuck?.carries(cur.body.userData.displayMount)) {
      cur.weaponDisplay.mesh.visible = !this._displayHiddenInAds(cur);
    }

    /* arms: two-bone reach from each glove back to the player's own shoulders.
       Runs after the pose is composed, so it reads the final hand transforms. */
    const gear = this.armGear;
    // Worn gear lends the left arm a stand-in fist for a gun without a support glove while no other hands are busy;
    // the fist follows a damped share of this pose (hip rest -> current).
    this._arms.offHand = gear && vaultBlend + throwableBlend + medkitBlend < 0.01
      ? gear.standIn?.(this.content, hip, T.hipYaw || 0) ?? null : null;
    this._arms.update(cur, viewPitch, this.content.visible, elapsed);
    // The narrow-screen pick shrinks its fist; the sleeve thins with it so the cuff never swallows the glove.
    for (const arm of this._arms.arms) arm.segments.forearm.scale.x = arm.segments.forearm.scale.y = this.content.scale.x;
    gear?.place(this._arms);
    // On-gun counter on screen, measured on a settled pose only (no swap, reload, throw, vault, medkit or stow), so
    // a dip never flickers the ammo card while a gun held off the view's edge keeps it.
    if (this._weaponDisplay && cur.weaponDisplay && !this._swap && !this._actions.reloading
      && vaultBlend + throwableBlend + medkitBlend + stow < 0.01) {
      this._weaponDisplayInView = weaponDisplayInView(cur, this.camera) >= WEAPON_DISPLAY_IN_VIEW;
    }

    /* shader slot decays: fast capacitor pop, slower ember heat (tau 0.6s per spec) */
    this._decayFx(dt, cur, !!ctx.reducedMotion);

    /* anti-stall catch-up: keeps the busy gate honest even if a server event got dropped */
    if (T.cycleBack && !this._actions.cycling && this._now > this._stallUntil) {
      this._stallUntil = Infinity;
      this._actions.beginCycle(T.cycleKind || 'bolt', true, T);
    }
  }

  /* ----------------------------------- private internals ----------------------------------- */

  _rng() {                                                             // mulberry-lite, seeded per mag
    this._rngState = (this._rngState + 0x6D2B79F5) | 0;
    let t = this._rngState;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  _spring(s, k, c, h) {
    s.v += (-k * s.p - c * s.v) * h;
    s.p += s.v * h;
  }

  _springTo(s, target, k, c, h) {
    s.v += (-k * (s.p - target) - c * s.v) * h;
    s.p += s.v * h;
  }

  _smooth01(t) { return t * t * (3 - 2 * t); }

  _enqueue(delayS, fn) { this._queue.push({ at: this._now + delayS, fn }); }
  _drainQueue() {
    if (!this._queue.length) return;
    this._queue.sort((a, b) => a.at - b.at);
    const keep = [];
    for (const e of this._queue) (e.at <= this._now) ? e.fn() : keep.push(e);
    this._queue = keep;
  }

  get flashLight() {
    const shot = this._cur?.flash.light || null;
    if (!this._cur || shot?.intensity > 0 || (this._id !== 'chargerifle' && this._id !== 'lance')) return shot;
    const charge = this._cur.chargeLight ??= this._cur.body.getObjectByName(`${this._id}_charge_light`);
    return charge?.intensity > 0 ? charge : shot;
  }

  _uniSet(glow, heat) {
    if (!this._cur) return;
    this._cur.uni.uGlow.value = glow; this._cur.uni.uHeat.value = heat;
  }

  _decayFx(dt, cur, reducedMotion = false) {
    if (!cur) return;
    const u = cur.uni;
    const tauG = Math.max(0.004, cur.T.rechargeDur / 3);
    u.uGlow.value *= Math.exp(-dt / tauG);
    // A held charge keeps the coils lit at the charge level (plus a fast flicker near full).
    if (this._chargeT > 0) {
      const flicker = !reducedMotion && this._chargeT > 0.85 ? 0.85 + 0.15 * Math.sin(this._now * 90) : 1;
      u.uGlow.value = Math.max(u.uGlow.value, this._chargeT * flicker * (this._id === 'lance' ? 2.5 : 1));
    }
    u.uHeat.value *= Math.exp(-dt / 0.6);
    u.uT.value = this._now;
    if (this._flashT >= 0) {
      this._flashT -= dt;
      const k = Math.max(0, this._flashT / 0.06);                      // linear 60ms fade
      for (const m of cur.flash.mats) m.opacity = k;
      if (this._flashT < 0) this.flashOff(false);
    }
    if (this._lightT >= 0) {
      this._lightT -= dt;
      cur.flash.light.intensity = 2.4 * Math.max(0, this._lightT / 0.08); // 80ms exponential-feel falloff
      if (this._lightT < 0) cur.flash.light.intensity = 0;
    }
    // A growing energy corona at the muzzle accompanies the charging rails.
    if (this._id === 'lance' && this._chargeT > 0) {
      const energy = this._chargeT ** 2;
      const pulse = reducedMotion ? 1 : 0.96 + 0.04 * Math.sin(this._now * (14 + 36 * energy));
      this._chargeOrb.visible = true;
      this._chargeOrb.scale.setScalar((0.25 + energy * 1.8) * pulse);
      this._chargeOrb.rotation.set(reducedMotion ? 0 : this._now * 0.4,
        reducedMotion ? 0 : this._now * 0.6, reducedMotion ? 0 : this._now * 0.8);
      this._chargeOrb.children.forEach((mesh, index) => {
        mesh.material.opacity = (index === 0 ? 0.12 + energy * 0.68 : 0.04 + energy * 0.14) * pulse;
      });
    } else if (this._flashT < 0 && this._lightT < 0) {
      cur.flash.grp.visible = false;
      cur.flash.light.intensity = 0;
    }
    // Flagged glow cells (railgun arc coils, cyber-scope rails) idle dim and
    // brighten with the lance cell. Re-collected when attachments rebuild.
    if (cur._glowKey !== cur.attachmentKey) {
      cur._glowKey = cur.attachmentKey;
      cur._glowMats = [];
      const seenMats = new Set();
      cur.body.traverse(o => {
        const mats = [].concat(o.material || []);
        for (const m of mats) {
          if (m?.userData?.chargeGlow && !m.userData.voltlanceGlow && !seenMats.has(m)) {
            seenMats.add(m);
            cur._glowMats.push(m);
          }
        }
      });
    }
    if (cur._glowMats.length) {
      const glow = 0.5 + 2.4 * this._chargeT ** 3 +
        (reducedMotion ? 0 : Math.sin(this._now * 36) * 0.12 * this._chargeT);
      for (const m of cur._glowMats) m.emissiveIntensity = Math.max(0.15, glow);
    }
  }

  revealFlash() {
    const cur = this._cur; if (!cur) return;
    const g = cur.flash.grp;
    // One seeded draw drives size, atlas frame and star roll, so the per-magazine
    // sequence behind recoil wobble and shell spin stays unchanged.
    const r = this._rng();
    const s = 0.85 + r * 0.5;                                          // seeded size flicker
    g.scale.setScalar(s);
    // The group keeps the bore frame (local -z down the barrel): the star lies across
    // the bore and the plume rolls about it toward the eye (the camera-local origin).
    g.quaternion.identity();
    if (cur.flash.pose) {
      const bits = Math.floor(r * 4294967296);
      g.updateWorldMatrix(true, false);
      const eye = g.worldToLocal(this.camera.getWorldPosition(this._flashEye ||= new THREE.Vector3()));
      cur.flash.pose(bits & 3, ((bits >>> 2) & 3) * Math.PI / 2, Math.atan2(-eye.x, eye.y));
    }
    g.visible = true;
    for (const m of cur.flash.mats) m.opacity = 1;
    cur.flash.light.intensity = 2.4;
    this._flashT = 0.06; this._lightT = 0.08;
  }

  flashOff(all) {
    if (!this._cur) return;
    const f = this._cur.flash;
    f.grp.visible = false;
    for (const m of f.mats) m.opacity = 0;
    if (all) { f.light.intensity = 0; this._flashT = this._lightT = -1; }
  }

  /** World-space shell-toss recipe handed to the effects agent via onShellEject. */
  _emitShell() {
    if (!this._cur || typeof this.onShellEject !== 'function') return;
    const cur = this._cur, T = cur.T;
    const cam = this.camera;
    const right = new THREE.Vector3(), up = new THREE.Vector3(), fwd = new THREE.Vector3();
    right.setFromMatrixColumn(cam.matrixWorld, 0);                     // TRUE screen-right basis
    up.setFromMatrixColumn(cam.matrixWorld, 1);
    fwd.setFromMatrixColumn(cam.matrixWorld, 2).negate();
    const port = this.getMuzzleWorldPos(new THREE.Vector3())
      .addScaledVector(fwd, 0.24)                                      // port sits back along receiver
      .addScaledVector(up, T.portY * 0.35);
    // def.ejectRight sign kept verbatim; emission flips onto true-right so ports fling correctly.
    const vr = Math.abs(T.ejectRight) * 30;
    const vel = new THREE.Vector3()
      .addScaledVector(right, vr)
      .addScaledVector(up, 1.6 + this._rng() * 0.6)
      .addScaledVector(fwd, 0.4);
    const spin = [(this._rng() - 0.5) * 30, (this._rng() - 0.5) * 30, (this._rng() - 0.5) * 20];
    this.onShellEject({ pos: port.toArray(), vel: vel.toArray(), spin });
  }

  /** Equip dip: rise out of DEPLOY.startDrop across `raise` slice, overshoot settle, tilt ease. */
  _deployOffset() {
    if (this._swap) {
      const t = this._smooth01(Math.min(1, this._swap.elapsed / this._swap.holster));
      return { x: 0.22 * t, y: -0.72 * t, z: 0.18 * t,
        rx: -0.65 * t, ry: 0.3 * t, rz: -0.65 * t };
    }
    const p = this._depT;
    if (this._selvedge && p < 1) return selvedgeDrawOffset(p, this._swapDraw);
    if (this._swapDraw && p < 1) {
      const t = this._smooth01(Math.min(1, p / 0.86));
      const settle = Math.sin(Math.max(0, (p - 0.75) / 0.25) * Math.PI) * 0.014;
      return { x: 0.16 * (1 - t), y: -0.72 * (1 - t) + settle,
        z: 0.18 * (1 - t), rx: -0.55 * (1 - t), ry: -0.2 * (1 - t), rz: -0.4 * (1 - t) };
    }
    if (p >= 1) return { y: 0, rx: 0 };
    const rise = this._smooth01(Math.min(1, p / DEPLOY.raise));
    const osc = p < DEPLOY.settleBy
      ? Math.sin(((p - DEPLOY.raise) / (DEPLOY.peak - DEPLOY.raise)) * Math.PI * 0.5) *
        Math.exp(-(p - DEPLOY.raise) / (DEPLOY.settleBy - DEPLOY.raise) * 3.2) * (DEPLOY.overshoot - 1)
      : 0;
    const tilt = DEPLOY.startTilt * (1 - rise);
    return { y: DEPLOY.startDrop * (1 - rise) + osc * 0.08, rx: tilt };
  }

  /** Snap base pose without waiting for next update tick (setWeapon-time correctness). */
  _applyBasePose() {
    const hip = this._models[this._id]?.T.hipOffset || HIP;
    this.content.position.set(hip.x, hip.y, hip.z);
    this.content.rotation.set(DEPLOY.startTilt, 0, 0);
    this.posG.position.set(0, 0, 0);
  }
}
