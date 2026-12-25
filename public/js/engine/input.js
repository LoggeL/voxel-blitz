// Voxel Blitz — pointer-lock first-person input manager (client-side).
//
// Owns raw device reading ONLY: key state edges, accumulated look deltas,
// pointer-lock lifecycle, fire/ADS intents and weapon-switch intents, across
// mouse/keyboard, trackpad, gamepad, and touch. Player physics owns movement
// integration; LocalPlayer owns look integration. This module only accumulates
// sensitivity-scaled pointer deltas using the canonical convention shared by the
// camera and authority:
//   yaw   -= dx  (mouse right => turn right)
//   pitch -= dy  (mouse down  => look down)
//   fwd = (-sin(yaw)*cos(pitch), sin(pitch), -cos(yaw)*cos(pitch))

import {
  ADS_MODES,
  INPUT_PREF_KEYS,
  MOUSE_SENSITIVITY,
  POINTER_MODES,
  SENSITIVITY_PREF_KEY,
  FLIGHT_MODES,
  readFlightMode,
  TOUCH_HANDS,
  TOUCH_SIZES,
  TRACKPAD_LOOK_SCALE,
  TRACKPAD_SMOOTHING,
  WHEEL_SWITCH,
  clampFlightSensitivity,
  clampMouseSensitivity,
  clampPadSensitivity,
  clampTouchSensitivity,
  normalizeChoice,
  wheelSwitchStep,
} from '../input-settings.js';
import {
  GRENADE_DEFAULT_POWER_INDEX,
  GRENADE_POUCH_HOLD_MS,
  GRENADE_POWER_STEPS,
  GRENADE_TAP_MS,
  GRENADE_THROW_COOLDOWN_MS,
  GRENADE_THROW_COOLDOWN_CLIENT_SLACK_MS,
  GRENADE_TYPE_IDS,
  autoReadyGrenade,
  grenadeCookFromHold,
  grenadePowerAt,
  grenadeTypeAt,
  nextStockedGrenade,
} from '../../../shared/grenade-rules.js';
import {
  TOUCH_MOVE_THRESHOLD,
  TouchControls,
  shouldEnableTouchControls,
  touchSprintActive,
} from './touch-controls.js';
import { GamepadInput } from './gamepad.js';
import { readKeybindings, subscribeKeybindings, isTypingTarget } from '../keybindings.js';
import { WHEEL_DEAD_ZONE, wheelAngleForSlot, wheelSlotFromVector } from '../ui/weapon-wheel/geometry.js';
import { WheelGesture, WHEEL_VECTOR_RADIUS_PX } from './wheel-gesture.js';

// Touch drags travel far fewer pixels than a mouse, so thumb-look runs hotter than
// the mouse scale (default 0.003 rad/px × 1.4 ≈ 0.0042 rad/px, about 72° per 300 px).
export const TOUCH_LOOK_SENSITIVITY_SCALE = 1.4;
/** Aim assist never removes more than this much of pad/touch look speed near a target. */
export const AIM_ASSIST_MAX_SLOWDOWN = 0.5;
/** Quick pad crouch press latches; a longer hold releases with the button. */
const PAD_TOGGLE_TAP_MS = 260;
/** Pad Y hold that opens the weapon wheel; a quick Y tap keeps swapping/cycling. */
export const PAD_WHEEL_HOLD_MS = 260;
export { WHEEL_VECTOR_RADIUS_PX };

function eventTime(event) {
  if (Number.isFinite(event?.timeStamp)) return event.timeStamp;
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function readPref(key) {
  try { return localStorage.getItem(key); } catch (_) { return null; }
}

function writePref(key, value) {
  try {
    if (value == null || value === '') localStorage.removeItem(key);
    else localStorage.setItem(key, String(value));
  } catch (_) {}
}

/** Quick-key action ids -> GRENADE_TYPE_IDS index (limpet is the wall claymore). */
const GRENADE_QUICK_KEYS = Object.freeze({
  grenadeFrag: 0, grenadeClaymore: 1, grenadePulse: 2, grenadeMolotov: 3, grenadeSmoke: 4, grenadeAtMine: 5,
});

const MOVEMENT_KEYS = ['forward', 'back', 'left', 'right', 'jump', 'sprint', 'crouch', 'prone', 'leanLeft', 'leanRight', 'interact'];

export class Input {
  /**
   * @param {HTMLCanvasElement} canvas element pointer lock attaches to
   */
  constructor(canvas) {
    this.canvas = canvas;
    // ?headless=1 lets browser-driven checks bypass pointer lock, but never
    // bypasses explicit gameplay suppression (settings, death, teardown).
    const search = typeof location === 'undefined' ? '' : location.search;
    this.fallback = new URLSearchParams(search).has('headless');
    this.sens = MOUSE_SENSITIVITY.default; // rad per pixel of movementX/Y
    this.invertY = false;
    // Sensitivity override (client-side preference). Guarded so the module
    // stays importable in Node (no localStorage).
    const storedSens = parseFloat(readPref(SENSITIVITY_PREF_KEY));
    if (Number.isFinite(storedSens) && storedSens > 0) this.sens = clampMouseSensitivity(storedSens);

    // Device options (all persisted, all optional).
    this._options = {
      adsMode: normalizeChoice(readPref(INPUT_PREF_KEYS.adsMode), ADS_MODES, ''),
      pointerMode: normalizeChoice(readPref(INPUT_PREF_KEYS.pointerMode), POINTER_MODES, 'auto'),
      padSensitivity: clampPadSensitivity(readPref(INPUT_PREF_KEYS.padSensitivity)),
      touchSensitivity: clampTouchSensitivity(readPref(INPUT_PREF_KEYS.touchSensitivity)),
      touchSize: normalizeChoice(readPref(INPUT_PREF_KEYS.touchSize), TOUCH_SIZES, 'medium'),
      touchHand: normalizeChoice(readPref(INPUT_PREF_KEYS.touchHand), TOUCH_HANDS, 'right'),
      aimAssist: readPref(INPUT_PREF_KEYS.aimAssist) !== '0',
      flightMode: readFlightMode(readPref),
      flightSensitivity: clampFlightSensitivity(readPref(INPUT_PREF_KEYS.flightSensitivity)),
      flightInvertY: readPref(INPUT_PREF_KEYS.flightInvert) === '1',
    };
    this._flightOptions = null;

    // Internal edge/accumulator state.
    this._bindings = readKeybindings();
    this._keyboardHeld = new Set();
    this._keyboardFire = false;
    this._keyboardAds = false;
    this._unsubscribeBindings = subscribeKeybindings(bindings => {
      this._bindings = bindings;
      this.clearTransient();
      this._syncKeyboardLock();
    });
    this._bound = false;
    this._locked = false;
    this._gameplayEnabled = true;
    this._focused = true;
    this._spectatorEnabled = false;
    this._disposed = false;
    this._touchMode = shouldEnableTouchControls();
    this._touchControls = null;
    this._vehicleSeatContext = null;
    this._vehicleSeatKey = '';
    this._padFireBlocked = false;
    this._padAdsBlocked = false;
    this._padLookBlocked = false;
    this._padInteractBlocked = false;
    this._padCrouchBlocked = false;
    this._padMove = null;
    this._touchMove = null;
    this._pauseHandler = null;
    this._touchTapHandler = null;
    this._accDX = 0;          // pending scaled look delta (radians)
    this._accDY = 0;
    // The pointer (mouse/trackpad) share of _accDX/_accDY. Mouse flight turns only
    // this share into a stick; pad and touch look keep their own flight mapping.
    this._mouseDX = 0;
    this._mouseDY = 0;
    this._mouseFire = false;
    this._mouseAds = false;
    this._touchFire = false;
    this._touchAds = false;
    this._adsLatched = false; // toggle-mode ADS latch (mouse/keyboard)
    this._fireTapQueued = false;
    this._reloadQueued = false;
    this._quickMeleeQueued = false;
    this._medkitQueued = false;
    this._grenadeThrowQueued = null; // {charge, cookMs, type, tap} released this frame
    this._grenadeHeld = false;
    this._grenadeHoldStartedAt = 0;
    // Quick-draw pouch: one ready type that is always stocked, locked for the whole hold.
    this._readyGrenade = 0;    // ready throwable (index into GRENADE_TYPE_IDS), -1 when empty
    this._preferredGrenade = -1; // last manual pick, preferred by auto-advance
    this._grenadeCounts = null; // authoritative counts from setGrenadeCounts; null = unknown
    this._grenadeHoldType = -1; // type locked at the press; -1 while nothing is held
    this._grenadeHoldSource = null; // action that began the hold (only it can release)
    this._grenadePower = Array(GRENADE_TYPE_IDS.length).fill(GRENADE_DEFAULT_POWER_INDEX);
    this._lastGrenadeReleaseAt = -Infinity; // client mirror of the authority throw cooldown
    this._grenadeReleasePrevAt = -Infinity; // restored when a queued release is cancelled
    this._grenadeUiEvents = []; // {kind:'denied'|'advanced'|'cancel'|'readied', type, id, reason}
    this._pouchOpen = false;
    this._pouchSlot = -1;      // hovered pouch slot, always a stocked type (or -1)
    this._pouchCursorX = 0;    // clamped virtual cursor (px) that steers the pouch hover
    this._pouchCursorY = 0;
    this._pouchKeyHeld = false; // H tap/hold split: holding H opens the pouch
    this._pouchKeyDownAt = 0;
    this._pouchKeySpent = false; // the H gesture already opened, confirmed, or was consumed by G
    this._padPouchHeld = false; // pad d-pad-down tap/hold split
    this._padPouchDownAt = 0;
    this._padPouchSpent = false;
    this._switchQueue = 0;     // wheel steps accumulated (+/-1)
    this._wheel = { acc: 0, lastAt: -Infinity };
    this._pendingSlot = null;  // direct Digit1..9/0 pick (0..9) or null
    this._lastWeaponReq = false;
    this._handsTaken = this._handsDrop = this._handsTap = false; // setHandsTaken
    this._hands = { fire: false, ads: false };
    this._buyMenuQueued = false;
    this._buyMenuHeld = false; // physical B latch suppresses repeat/re-entry
    // Bastion build mode: LMB places instead of firing, R rotates instead of
    // reloading, N cycles the blueprint. The build controller owns the mode.
    this._buildMode = false;
    this._placeQueued = false;
    this._buildToggleQueued = false;
    this._buildRotateQueued = false;
    this._buildExitQueued = false;
    this._zoomStepQueue = 0;   // scope zoom steps (KeyZ, R3)
    // HUD overlay seam (setUiCapture): the Conquest comm rose and the full-map order cursor.
    this._uiCapture = null;
    this._selection = new WheelGesture();
    this._wheelKeyHeld = false;
    this._wheelKeyArmed = false;
    this._padYHeld = false;    // pad Y tap/hold split: holding Y opens the wheel
    this._padYDownAt = 0;
    this._padYWheelFired = false;
    this._trackpadEvidence = 0;
    this._trackpadDetected = false;
    this._aimAssist = 0;       // 0..1 strength supplied by the composition root
    this.keys = {
      forward: false, back: false, left: false, right: false,
      jump: false, sprint: false, crouch: false, prone: false, leanLeft: false, leanRight: false, interact: false,
    };
    // Touch and keyboard holds survive the other device's release on hybrids.
    this._touchKeys = { forward: false, back: false, left: false, right: false,
      jump: false, sprint: false, crouch: false, interact: false, flightUp: false, flightDown: false, flightBrake: false };

    // Gamepad state lives beside the keyboard so both can be held at once.
    this._pad = new GamepadInput();
    this._padKeys = {
      forward: false, back: false, left: false, right: false,
      jump: false, sprint: false, crouch: false, prone: false, leanLeft: false, leanRight: false, interact: false,
    };
    this._padFire = false;
    this._padAds = false;
    this._padBoost = false;
    this._padFlightLook = null;
    this._padCrouchLatched = false;
    this._padCrouchUnlatch = false;
    this._padCrouchSince = 0;
    this._padSprintLatched = false;
    this._padScoreboard = false;
    /** This frame's pad buttons ({held, pressed}) for mode HUDs; null without a readable pad. */
    this._padButtons = null;
    this._lastPollAt = 0;

    // Pre-bound handlers so dispose() can remove them exactly.
    this._hKeyDown = (e) => this._onKeyDown(e);
    this._hKeyUp = (e) => this._onKeyUp(e);
    this._hMouseMove = (e) => this._onMouseMove(e);
    this._hMouseDown = (e) => this._onMouseDown(e);
    this._hMouseUp = (e) => this._onMouseUp(e);
    this._hWheel = (e) => this._onWheel(e);
    this._hContext = (e) => { e.preventDefault(); };
    this._hBlur = () => { this._focused = false; this.clearTransient(); };
    this._hFocus = () => { this._focused = true; };
    this._hVis = () => { if (document.hidden) this.clearTransient(); };
    this._hFullscreenChange = () => this._syncKeyboardLock();
    this._hLockChange = () => {
      if (this._touchMode) {
        this._locked = false;
        return;
      }
      this._locked = document.pointerLockElement === this.canvas;
      if (!this._locked) this.clearTransient();
      this._syncKeyboardLock();
      if (this.onLockChange) this.onLockChange(this._locked);
    };
  }

  /* ----------------------------------------------------------- held intents */

  /** LMB / RT / touch fire held; reads false while the weapon wheel or grenade pouch is open. */
  get wantFireHeld() { return !this._handsTaken && this._fireHeld; }
  get _fireHeld() { return !this._selection.active && !this._pouchOpen && !this._buildMode && !this._uiCapture &&
    (!this._vehicleSeatContext || this._vehicleSeatContext.canFire) &&
    (this._mouseFire || this._keyboardFire || this._touchFire || this._padFire); }

  /** RMB / F / LT / touch ADS held or latched; reads false while the weapon wheel or pouch is open. */
  get wantAdsHeld() { return !this._handsTaken && this._adsHeld; }
  get _adsHeld() { return !this._selection.active && !this._pouchOpen && !this._uiCapture && (this._mouseAds || this._keyboardAds || this._adsLatched || this._touchAds || (this._padAds && !(this._buildMode && this.padBuildClaim))); }
  set wantAdsHeld(value) {
    this._mouseAds = !!value;
    if (!value) this._adsLatched = this._touchAds = false;
  }

  /**
   * Something carried in both hands instead of the gun (Invasion relics): while it is on, the gun reads fire and aim as
   * idle, `hands` and consumeHandsTap() read them for that thing, and every way to change the weapon becomes
   * consumeHandsDrop(), the wish to put it down. The mouse wheel does nothing: too easily turned in a swing.
   */
  setHandsTaken(on) {
    if (this._handsTaken === !!on) return;
    this._handsTaken = !!on;
    this._handsDrop = this._handsTap = this._fireTapQueued = false;
    this._switchQueue = 0;
    this._pendingSlot = null;
    this._lastWeaponReq = false;
  }
  get handsTaken() { return this._handsTaken; }
  get hands() {
    const taken = this._handsTaken && !this._buildMode;
    this._hands.fire = taken && this._fireHeld;
    this._hands.ads = taken && this._adsHeld;
    return this._hands;
  }
  consumeHandsTap() { const q = this._handsTap || (this._handsTaken && this._fireTapQueued); this._handsTap = this._fireTapQueued = false; return q; }
  consumeHandsDrop() { const q = this._handsDrop; this._handsDrop = false; return q; }

  /**
   * A HUD overlay that owns the aim while it is up (the Conquest comm rose and
   * the full-map order cursor): `{ move(dx, dy, source), stick(x, y, dt), press(button, source) }`.
   * Locked mouse pixels and the pad look stick steer it instead of the camera;
   * LMB / RT reach `press` and never fire. Null releases it.
   */
  setUiCapture(capture) {
    this._uiCapture = capture && typeof capture === 'object' ? capture : null;
    if (this._uiCapture) {
      this._padFireBlocked ||= this._padFire;
      this._padFire = this._mouseFire = this._keyboardFire = this._touchFire = this._fireTapQueued = false;
    }
    return !!this._uiCapture;
  }
  get uiCaptured() { return !!this._uiCapture; }

  /** Back/Select on a pad holds the scoreboard, like Tab. */
  get scoreboardHeld() { return this._padScoreboard; }

  /**
   * Held buttons and press edges of the last poll, by PAD_BUTTONS action, for
   * mode controls outside LocalPlayer (Conquest seats, spot, map, deploy).
   * Null while no pad is connected or the page cannot read devices.
   */
  get padButtons() { return this.wheelActive ? null : this._padButtons; }

  /**
   * Attaches all DOM listeners. Safe to call once; extra calls are ignored.
   * @param {(locked:boolean)=>void} [cb] onLockChange passthrough
   */
  bind(cb) {
    if (this._disposed) return;
    if (this._bound) {
      if (cb) this.onLockChange = cb;
      return;
    }
    this._bound = true;
    this._locked = document.pointerLockElement === this.canvas;
    if (cb) this.onLockChange = cb;
    window.addEventListener('keydown', this._hKeyDown);
    window.addEventListener('keyup', this._hKeyUp);
    window.addEventListener('blur', this._hBlur);
    window.addEventListener('focus', this._hFocus);
    document.addEventListener('visibilitychange', this._hVis);
    document.addEventListener('mousemove', this._hMouseMove);
    document.addEventListener('mouseup', this._hMouseUp);
    document.addEventListener('pointerlockchange', this._hLockChange);
    document.addEventListener('fullscreenchange', this._hFullscreenChange);
    document.addEventListener('wheel', this._hWheel, { passive: false });
    this.canvas.addEventListener('mousedown', this._hMouseDown);
    this.canvas.addEventListener('contextmenu', this._hContext);
    this._mountTouchControls();
  }

  /** True while the game canvas owns the pointer. */
  isLocked() { return this._locked; }

  /** Mobile/coarse-pointer mode never depends on pointer lock. */
  usesTouchControls() { return this._touchMode; }
  requiresPointerLock() { return !this._touchMode; }

  setPauseHandler(handler) {
    this._pauseHandler = typeof handler === 'function' ? handler : null;
  }

  /** Short touch taps on the world, as (clientX, clientY), for tappable HUD readouts. */
  setTouchTapHandler(handler) {
    this._touchTapHandler = typeof handler === 'function' ? handler : null;
  }

  requestLock() {
    if (this._disposed || (!this._gameplayEnabled && !this._spectatorEnabled)) return;
    if (this._touchMode) return;
    const canvas = this.canvas;
    if (!canvas || typeof canvas.requestPointerLock !== 'function') return;
    // Raw (unaccelerated) deltas where the browser offers them; older engines
    // reject the options bag, so fall back to the plain request.
    let request = null;
    try {
      request = canvas.requestPointerLock({ unadjustedMovement: true });
    } catch (_) {
      request = null;
    }
    if (request && typeof request.catch === 'function') {
      request.catch(() => {
        try {
          const plain = canvas.requestPointerLock();
          if (plain && typeof plain.catch === 'function') plain.catch(() => {});
        } catch (_) {}
      });
    } else if (!request) {
      try {
        const plain = canvas.requestPointerLock();
        if (plain && typeof plain.catch === 'function') plain.catch(() => {});
      } catch (_) {}
    }
    this._requestFullscreen();
  }

  // Pointer lock must be requested first: fullscreen consumes user activation.
  _requestFullscreen() {
    if (this.fallback || typeof document === 'undefined' || document.fullscreenElement) return;
    if (typeof navigator !== 'undefined' && navigator.userActivation?.isActive === false) return;
    try {
      const request = document.documentElement?.requestFullscreen?.();
      request?.catch?.(() => {}); // Denial/unsupported browsers keep windowed play usable.
    } catch (_) {}
  }

  _syncKeyboardLock() {
    const keyboard = typeof navigator === 'undefined' ? null : navigator.keyboard;
    if (!keyboard) return;
    const active = !this._disposed && (this._gameplayEnabled || this._spectatorEnabled) && this._locked
      && typeof document !== 'undefined'
      && document.fullscreenElement === document.documentElement;
    try {
      if (active) keyboard.lock?.([...new Set(Object.values(this._bindings).flat())])?.catch?.(() => {});
      else keyboard.unlock?.();
    } catch (_) {}
  }

  /** Release pointer lock. */
  exit() {
    if (
      typeof document !== 'undefined' &&
      document.pointerLockElement === this.canvas &&
      document.exitPointerLock
    ) {
      document.exitPointerLock();
    }
  }

  /** Enables or suppresses every gameplay input path, including headless. */
  setGameplayEnabled(enabled) {
    const next = !!enabled && !this._disposed;
    if (next === this._gameplayEnabled) return;
    this._gameplayEnabled = next;
    this._syncKeyboardLock();
    this._syncTouchControls();
    if (!next) this.clearTransient();
  }

  /** Spectators keep mouse, pad and touch look while movement and combat stay disabled. */
  setSpectatorEnabled(enabled) {
    const next = !!enabled && !this._disposed;
    if (next === this._spectatorEnabled) return;
    this._spectatorEnabled = next;
    this.clearTransient();
    this._syncKeyboardLock();
    this._syncTouchControls();
  }

  /** Touch controls stay up for spectators, reduced to the look zone and pause. */
  _syncTouchControls() {
    const controls = this._touchControls;
    if (!controls) return;
    controls.setSpectating(!this._gameplayEnabled && this._spectatorEnabled);
    controls.setEnabled(this._gameplayEnabled || this._spectatorEnabled);
  }

  /**
   * Sets look sensitivity (mouse rad per pixel, controller multiplier relative
   * to the default) and persists it under SENSITIVITY_PREF_KEY.
   * @param {number} v
   */
  setSensitivity(v) {
    const s = Number(v);
    if (!Number.isFinite(s) || s <= 0) return;
    this.sens = clampMouseSensitivity(s);
    writePref(SENSITIVITY_PREF_KEY, this.sens);
  }

  /** Current sensitivity in rad per pixel. */
  getSensitivity() {
    return this.sens;
  }

  /* ---------------------------------------------------------- device options */

  /** Persisted device options (copy). */
  getOptions() {
    return { ...this._options };
  }

  /**
   * Apply and persist device options; unknown keys are ignored and invalid values
   * fall back to the current setting. Touch layout changes reach the mounted controls.
   */
  setOptions(next = {}) {
    if (!next || typeof next !== 'object') return this.getOptions();
    const o = this._options;
    if ('adsMode' in next) o.adsMode = normalizeChoice(next.adsMode, ADS_MODES, '');
    if ('pointerMode' in next) o.pointerMode = normalizeChoice(next.pointerMode, POINTER_MODES, o.pointerMode);
    if ('padSensitivity' in next) o.padSensitivity = clampPadSensitivity(next.padSensitivity, o.padSensitivity);
    if ('touchSensitivity' in next) {
      o.touchSensitivity = clampTouchSensitivity(next.touchSensitivity, o.touchSensitivity);
    }
    if ('touchSize' in next) o.touchSize = normalizeChoice(next.touchSize, TOUCH_SIZES, o.touchSize);
    if ('touchHand' in next) o.touchHand = normalizeChoice(next.touchHand, TOUCH_HANDS, o.touchHand);
    if ('aimAssist' in next) o.aimAssist = next.aimAssist !== false && next.aimAssist !== '0';
    if ('flightMode' in next) o.flightMode = normalizeChoice(next.flightMode, FLIGHT_MODES, o.flightMode);
    if ('flightSensitivity' in next) {
      o.flightSensitivity = clampFlightSensitivity(next.flightSensitivity, o.flightSensitivity);
    }
    if ('flightInvertY' in next) o.flightInvertY = next.flightInvertY === true || next.flightInvertY === '1';
    this._flightOptions = null;
    writePref(INPUT_PREF_KEYS.adsMode, o.adsMode);
    writePref(INPUT_PREF_KEYS.pointerMode, o.pointerMode);
    writePref(INPUT_PREF_KEYS.padSensitivity, o.padSensitivity);
    writePref(INPUT_PREF_KEYS.touchSensitivity, o.touchSensitivity);
    writePref(INPUT_PREF_KEYS.touchSize, o.touchSize);
    writePref(INPUT_PREF_KEYS.touchHand, o.touchHand);
    writePref(INPUT_PREF_KEYS.aimAssist, o.aimAssist ? '1' : '0');
    writePref(INPUT_PREF_KEYS.flightMode, o.flightMode);
    writePref(INPUT_PREF_KEYS.flightSensitivity, o.flightSensitivity);
    writePref(INPUT_PREF_KEYS.flightInvert, o.flightInvertY ? '1' : '0');
    if (this.adsMode() === 'hold') this._adsLatched = false;
    this._touchControls?.setOptions({ size: o.touchSize, hand: o.touchHand });
    return this.getOptions();
  }

  /** Effective ADS mode: the explicit preference, else toggle on trackpads, hold otherwise. */
  adsMode() {
    if (this._options.adsMode) return this._options.adsMode;
    return this.pointerKind() === 'trackpad' ? 'toggle' : 'hold';
  }

  /** 'mouse' | 'trackpad' after the preference and the wheel-stream heuristic. */
  pointerKind() {
    if (this._options.pointerMode === 'trackpad') return 'trackpad';
    if (this._options.pointerMode === 'mouse') return 'mouse';
    return this._trackpadDetected ? 'trackpad' : 'mouse';
  }

  /** Device facts for settings copy and the composition root. */
  deviceInfo(now = eventTime(null)) {
    return {
      touch: this._touchMode,
      pointerKind: this.pointerKind(),
      trackpadDetected: this._trackpadDetected,
      padActive: this._pad.isActive(now),
      adsMode: this.adsMode(),
    };
  }

  /**
   * Aircraft pilot options for VehicleController.setFlightOptions: { mode, aim,
   * mouse, sensitivity, invertY }. Mouse aim ('aim') and the mouse stick
   * ('mouse') apply only on desktop while no pad is in use, so pad and touch
   * pilots keep their own (keyboard) layout; the object is reused while nothing
   * changes.
   */
  flightOptions(now = eventTime(null)) {
    const o = this._options;
    const desktop = !this._touchMode && !this._pad.isActive(now);
    const mode = desktop ? o.flightMode : 'keyboard';
    const cached = this._flightOptions;
    if (cached && cached.mode === mode) return cached;
    this._flightOptions = Object.freeze({ mode, aim: mode === 'aim', mouse: mode === 'mouse',
      sensitivity: o.flightSensitivity, invertY: o.flightInvertY });
    return this._flightOptions;
  }

  /** Aim assist only ever applies to pad and touch look, never to a mouse. */
  aimAssistEligible(now = eventTime(null)) {
    return this._options.aimAssist && (this._touchMode || this._pad.isActive(now));
  }

  /** 0..1 slowdown strength near a target, supplied per frame by the composition root. */
  setAimAssist(strength) {
    const value = Number(strength);
    this._aimAssist = Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
  }

  _assistScale() {
    return 1 - AIM_ASSIST_MAX_SLOWDOWN * this._aimAssist;
  }

  /** Per-frame contextual visibility for the touch buttons; cheap when unchanged. */
  setTouchContext(context) {
    const seated = context?.vehicleSeated === true;
    const next = seated ? {
      canDrive: context.vehicleCanDrive ?? (!context.vehicleRole || ['driver', 'pilot'].includes(context.vehicleRole)),
      canFire: context.vehicleRole === 'passenger'
        ? context.vehiclePersonalWeapons === true && context.vehicleCanFire === true
        : (context.vehicleCanFire ?? context.canFire) === true,
      role: context.vehicleRole,
    } : null;
    const key = seated ? `${context.vehicleType || ''}:${context.vehicleId || ''}:${context.vehicleSeatId || ''}` : '';
    if (key !== this._vehicleSeatKey) {
      this.clearTransient();
    }
    else if (this._vehicleSeatContext?.canFire && !next?.canFire) {
      this._padFireBlocked ||= this._padFire;
      this._mouseFire = this._keyboardFire = this._touchFire = this._padFire = false;
      this._fireTapQueued = false;
    }
    this._vehicleSeatKey = key;
    this._vehicleSeatContext = next;
    this._touchControls?.setContext(context);
  }

  /* ------------------------------------------------------------ build mode */

  /** Bastion build mode: entering clears fire/reload intents so no shot leaks. */
  setBuildMode(active) {
    const next = !!active;
    if (next === this._buildMode) return;
    this._buildMode = next;
    this._placeQueued = false;
    this._buildRotateQueued = false;
    this._buildExitQueued = false;
    if (next) {
      this._mouseFire = false;
      this._touchFire = false;
      this._keyboardFire = false;
      this._padFire = false;
      this._fireTapQueued = false;
      this._reloadQueued = false;
      // Build mode owns G/H: a held grenade goes back in the pouch and the pouch closes.
      this.cancelGrenade('build');
      this._closeGrenadePouch();
      this._pouchKeyHeld = false;
      this._pouchKeySpent = false;
    }
  }

  isBuildMode() { return this._buildMode; }

  /** One placement per LMB press / fire chip tap while build mode is active. */
  consumePlaceRequest() {
    const queued = this._placeQueued;
    this._placeQueued = false;
    return this._canReadGameplay() && this._buildMode && queued;
  }

  /** Build key pressed since the last call: 'next' cycles, 'exit' (Escape) leaves. */
  consumeBuildToggle() {
    const next = this._buildToggleQueued, exit = this._buildExitQueued;
    this._buildToggleQueued = false;
    this._buildExitQueued = false;
    if (!this._canReadGameplay()) return null;
    return exit ? 'exit' : next ? 'next' : null;
  }

  /** Reload key pressed while build mode is active: rotate the blueprint. */
  consumeBuildRotate() {
    const queued = this._buildRotateQueued;
    this._buildRotateQueued = false;
    return this._canReadGameplay() && this._buildMode && queued;
  }

  /* ----------------------------------------------------------- weapon wheel */

  // Reserve the entire gesture up front, including events that arrive between
  // a key press and the next animation frame. A refusal clears the reservation.
  _requestWheel(source) {
    if (this._handsTaken) { this._handsDrop = true; return; }
    if (this._buildMode || this._uiCapture || !this._selection.request(source)) return;
    this._wheel.acc = 0;
    this._wheel.lastAt = -Infinity;
  }

  /** Accept the queued gesture and release combat holds, or discard it in full. */
  setWeaponWheelOpen(open) {
    if (open) {
      this._selection.accept();
      this._padYWheelFired ||= this._padYHeld;
      this._accDX = 0;
      this._accDY = 0;
      this._mouseDX = 0;
      this._mouseDY = 0;
      this._mouseFire = false;
      this._touchFire = false;
      this._touchAds = false;
      this._keyboardFire = false;
      this._keyboardAds = false;
      this._fireTapQueued = false;
      this._blockPadHolds();
      this._padFire = this._padAds = false;
      this._padButtons = null;
      this._padPouchHeld = this._padPouchSpent = false;
      this._buildToggleQueued = false;
      this._buyMenuQueued = false;
      this.keys.interact = this._touchKeys.interact = this._padKeys.interact = false;
      this._mouseAds = false;
      this._adsLatched = false;
      this._reloadQueued = false;
      this._placeQueued = false;
      this._buildRotateQueued = false;
      this._quickMeleeQueued = false;
      this._medkitQueued = false;
      // Cancel a held grenade without throwing it; the pouch and the wheel are exclusive.
      this.cancelGrenade('wheel');
      this._grenadeThrowQueued = null;
      this._closeGrenadePouch();
      this._pouchKeyHeld = false;
      this._pouchKeySpent = false;
      this._zoomStepQueue = 0;
      this._switchQueue = 0;
      this._pendingSlot = null;
      this._lastWeaponReq = false;
      return;
    }
    this._selection.reset();
    this._wheelKeyArmed = false;
    // Drop partial travel, but keep the notch cooldown so the tail of a
    // touchpad scroll cannot immediately switch away from the chosen slot.
    this._wheel.acc = 0;
  }

  get wheelSource() { return this._selection.source; }
  /** Capture-phase mode listeners must yield even before the HUD opens. */
  get wheelActive() { return this._selection.active; }
  isWeaponWheelPending() { return this._selection.active && !this._selection.open; }
  isWeaponWheelOpen() { return this._selection.open; }
  isWeaponWheelClosing() { return this._selection.closing; }
  cancelWeaponWheel() { this._selection.finish('cancel'); }

  /* ---------------------------------------------------------------- gamepad */

  /**
   * Poll the gamepad once per frame. `dt` scales stick look; button edges are folded
   * into the same queues the keyboard uses so LocalPlayer never sees a second device.
   */
  poll(now = eventTime(null), dt = 1 / 60) {
    if (this._disposed) return null;
    // The H tap/hold split is time based, so it resolves here even without a pad.
    this._updatePouchKeyHold(now);
    const frame = this._pad.poll(now);
    this._padButtons = null;
    if (!frame) return null;
    if (!frame.held.fire) this._padFireBlocked = false;
    if (!frame.held.ads) this._padAdsBlocked = false;
    if (!frame.held.interact) this._padInteractBlocked = false;
    if (!frame.held.crouch) this._padCrouchBlocked = false;
    if (!frame.look.magnitude) this._padLookBlocked = false;
    if (frame.connected === false) {
      // Losing a controller cancels holds. Synthetic releases must not throw a
      // grenade, equip a weapon, or latch crouch as though the user tapped it.
      if (frame.released.grenade && this._grenadeHoldSource === 'pad') this.cancelGrenade('disconnect');
      if (this._padPouchHeld && this._pouchOpen) this._closeGrenadePouch();
      this._padPouchHeld = false;
      this._padPouchSpent = false;
      if (this.wheelSource === 'gamepad') this.cancelWeaponWheel();
      this._padYHeld = false;
      this._padYWheelFired = false;
      this._clearPadState();
      return frame;
    }
    // Poll edges while backgrounded so a hidden press cannot become a fresh
    // action when the tab returns, but never rebuild gameplay holds there.
    if (!this._canReadDevices()) {
      this._blockPadHolds(frame.held);
      this._clearPadState();
      return frame;
    }
    this._padButtons = { held: frame.held, pressed: frame.pressed };
    if (!this._gameplayEnabled) {
      // Deployment menus still receive the actual pad edges and held levels.
      // Gameplay must wait for release before adopting any of these holds.
      this._blockPadHolds(frame.held);
      if (frame.pressed.pause) this._pauseHandler?.();
      this._clearPadState();
      // Back mirrors the keyboard scoreboard key, which also works while dead.
      this._padScoreboard = !!frame.held.scoreboard;
      // Spectators orbit with the right stick; aim assist has no target to slow toward.
      if (this._spectatorEnabled && frame.look.magnitude > 0) this._padLook(frame.look, dt, 1);
      return frame;
    }
    // A comm rose pick can release capture synchronously in press(). Claim
    // this trigger before dispatch so it stays consumed through physical up.
    if (this._uiCapture && frame.held.fire) {
      this._padFireBlocked = true;
      if (frame.pressed.fire) this._padButtons.pressed = { ...frame.pressed, fire: false };
    }
    // Mode listeners share the release guard. Keep the physical frame intact
    // because GamepadInput needs it to identify the next genuine press.
    if (this._padFireBlocked || this._padAdsBlocked || this._padInteractBlocked || this._padCrouchBlocked) {
      this._padButtons.held = {
        ...frame.held,
        fire: frame.held.fire && !this._padFireBlocked,
        ads: frame.held.ads && !this._padAdsBlocked,
        interact: frame.held.interact && !this._padInteractBlocked,
        crouch: frame.held.crouch && !this._padCrouchBlocked,
      };
    }
    const pk = this._padKeys;
    const move = frame.move;
    this._padMove = this._vehicleSeatContext?.canDrive ? move : null;
    pk.left = move.x < -TOUCH_MOVE_THRESHOLD;
    pk.right = move.x > TOUCH_MOVE_THRESHOLD;
    pk.forward = move.y < -TOUCH_MOVE_THRESHOLD;
    pk.back = move.y > TOUCH_MOVE_THRESHOLD;
    if (frame.pressed.sprint) this._padSprintLatched = true;
    if (move.magnitude === 0 || !pk.forward) this._padSprintLatched = false;
    pk.sprint = !!this._padSprintLatched || (pk.forward && move.magnitude >= 0.98);
    pk.jump = frame.held.jump;
    pk.interact = frame.held.interact && !this._padInteractBlocked;
    this._padBoost = !!this._vehicleSeatContext?.canDrive && !!(frame.held.sprint || frame.held.grenade);

    // Y opens on hold and cycles on tap. Resolve it before RT and the D-pad,
    // so the frame that crosses the hold threshold already belongs to the wheel.
    this._pollWheelButton(frame, now);
    if (this._selection.active) {
      this._pollWheelControls(frame);
      return frame;
    }

    // Crouch: a quick tap latches, the next tap releases, a long hold follows the button.
    // Seated in a vehicle, B is a momentary brake/airbrake hold and never latches on tap.
    if (this._pouchOpen) {
      if (frame.pressed.crouch) {
        this._closeGrenadePouch();
        this._padPouchSpent = true;
      }
    } else if (this._vehicleSeatContext) {
      this._padCrouchLatched = false;
      this._padCrouchUnlatch = false;
      pk.crouch = frame.held.crouch && !this._padCrouchBlocked;
    } else if (frame.pressed.crouch) {
      this._padCrouchSince = now;
      this._padCrouchUnlatch = this._padCrouchLatched;
      this._padCrouchLatched = false;
      pk.crouch = !this._padCrouchUnlatch;
    } else if (frame.released.crouch) {
      if (!this._padCrouchUnlatch && now - this._padCrouchSince < PAD_TOGGLE_TAP_MS) {
        this._padCrouchLatched = true;
      }
      this._padCrouchUnlatch = false;
      pk.crouch = this._padCrouchLatched;
    } else {
      pk.crouch = (frame.held.crouch && !this._padCrouchBlocked && !this._padCrouchUnlatch) || this._padCrouchLatched;
    }

    if (frame.pressed.fire && this._uiCapture) this._uiCapture.press?.(0, 'pad');
    else if (frame.pressed.fire && !this._padFireBlocked && !this._pouchOpen) {
      if (this._buildMode) this._placeQueued = true;
      else this._fireTapQueued = true;
    }
    this._padFire = frame.held.fire && !this._padFireBlocked;
    this._padAds = frame.held.ads && !this._padAdsBlocked;
    // X while a grenade is held puts the pin back; the swallowed press never reloads.
    if (frame.pressed.reload && this._grenadeHeld) this.cancelGrenade('pinBack');
    else if (frame.pressed.reload) {
      if (this._buildMode) this._buildRotateQueued = true;
      else this._reloadQueued = true;
    }
    // D-pad steps power while RB holds a grenade and the pouch selection while open.
    if (this._grenadeHeld) {
      if (frame.pressed.slotUp) this.stepGrenadePower(1);
      if (frame.pressed.grenadePouch) this.stepGrenadePower(-1);
    } else if (this._pouchOpen) {
      if (frame.pressed.slotUp) this._stepGrenadePouch(-1);
      if (frame.pressed.grenadePouch) this._stepGrenadePouch(1);
    } else {
      // Invasion takes D-pad up for build mode (public/js/invasion/build).
      if (frame.pressed.slotUp) { if (this.padBuildClaim?.()) this._buildToggleQueued = true; else this._switchQueue -= 1; }
      // Seated, D-pad down is the vehicle camera view (ConquestHud.padInput), not the pouch.
      if (frame.pressed.grenadePouch && !this._buildMode && !this._vehicleSeatContext) {
        this._padPouchHeld = true;
        this._padPouchDownAt = now;
        this._padPouchSpent = false;
      }
    }
    if (this._padPouchHeld && !this._padPouchSpent && !this._pouchOpen
        && now - this._padPouchDownAt >= PAD_WHEEL_HOLD_MS) {
      this._padPouchSpent = true;
      this.setGrenadePouchOpen(true);
    }
    if (frame.released.grenadePouch) {
      if (this._padPouchHeld) {
        if (this._pouchOpen) this.setGrenadePouchOpen(false, { confirm: true });
        else if (!this._padPouchSpent) this.cycleGrenadeType(1);
      }
      this._padPouchHeld = false;
      this._padPouchSpent = false;
    }
    if (frame.pressed.lastWeapon && !(this._buildMode && this.padBuildClaim)) this._lastWeaponReq = true;
    // With the claim, D-pad right is SPOT alone.
    if (frame.pressed.buy && !this.padBuildClaim?.()) this._buyMenuQueued = true;
    if (frame.pressed.zoom) this._zoomStepQueue += 1;
    if (frame.pressed.pause) this._pauseHandler?.();
    this._padScoreboard = frame.held.scoreboard;
    if (frame.pressed.grenade && !this._grenadeHeld && !this._vehicleSeatContext) {
      // RB with the pouch up readies the hovered slot and begins the hold in one press.
      if (this._pouchOpen) {
        this.setGrenadePouchOpen(false, { confirm: true });
        if (this._padPouchHeld) this._padPouchSpent = true;
      }
      this._beginGrenadeHold(now, this._readyGrenade, 'pad');
    } else if (frame.released.grenade && this._grenadeHeld && this._grenadeHoldSource === 'pad') {
      this._releaseGrenade(now);
    }

    const look = frame.look;
    this._padFlightLook = this._vehicleSeatContext?.canDrive && this._pad.isActive(now) && !this._uiCapture && !this._pouchOpen && !this._padLookBlocked
      ? { x: look.x, y: look.y } : null;
    if (look.magnitude > 0) {
      if (this._uiCapture) {
        // Pad look steers the HUD overlay; the camera stays put.
        this._uiCapture.stick?.(look.x, look.y, dt);
      } else if (this._pouchOpen) {
        // Pad look steers the pouch hover; the camera stays put.
        this._steerGrenadePouch(look.x * WHEEL_VECTOR_RADIUS_PX, look.y * WHEEL_VECTOR_RADIUS_PX);
      } else if (!this._padLookBlocked) {
        this._padLook(look, dt, this._assistScale());
      }
    }
    return frame;
  }

  _pollWheelButton(frame, now) {
    if (frame.pressed.weapon) {
      if (this._selection.active) this.cancelWeaponWheel();
      else {
        this._padYHeld = true;
        this._padYDownAt = now;
        this._padYWheelFired = false;
      }
    }
    if (!this._padYHeld) return;
    if (!this._padYWheelFired && now - this._padYDownAt >= PAD_WHEEL_HOLD_MS) {
      this._requestWheel('gamepad');
      this._padYWheelFired = true;
    }
    if (frame.released.weapon) {
      if (!this._selection.active && !this._padYWheelFired) this._switchQueue += 1;
      this._padYHeld = false;
    }
  }

  _pollWheelControls({ look, held, pressed }) {
    // Movement remains live. Combat and mode actions may resume only with a
    // fresh press. RT often stays down for several frames after confirmation.
    this._padButtons = null;
    this._padScoreboard = held.scoreboard;
    this._padKeys.interact = false;
    this._padKeys.crouch = this._padCrouchLatched;
    if (pressed.crouch || pressed.pause) this.cancelWeaponWheel();
    if (held.crouch) {
      this._padCrouchBlocked = true;
      this._padCrouchSince = -Infinity;
    }
    if (look.magnitude >= WHEEL_DEAD_ZONE) {
      this._selection.stick(look.x / look.magnitude, look.y / look.magnitude);
      this._padLookBlocked = true;
    } else this._selection.stick(0, 0);
    if (pressed.slotUp) this._selection.step(-1);
    if (pressed.grenadePouch) this._selection.step(1);
    if (pressed.fire && !this._padFireBlocked) this._selection.finish('release');
    this._blockPadHolds(held);
    this._padFire = this._padAds = false;
  }

  // A tab or menu can suspend and resume between polls. Keep the last known
  // holds blocked until poll() observes each physical button being released.
  _blockPadHolds(held = this._padButtons?.held) {
    this._padFireBlocked ||= held?.fire ?? this._padFire;
    this._padAdsBlocked ||= held?.ads ?? this._padAds;
    this._padInteractBlocked ||= held?.interact ?? this._padKeys.interact;
  }

  _padLook(look, dt, assistScale) {
    const step = Math.max(0, Math.min(0.05, Number(dt) || 0));
    const sensitivityScale = this.sens / MOUSE_SENSITIVITY.default;
    const rate = this._options.padSensitivity * sensitivityScale * assistScale * step;
    this._accDX += look.x * rate;
    this._accDY += look.y * rate * (this.invertY ? -1 : 1);
  }

  _clearPadState() {
    this._padMove = null;
    const pk = this._padKeys;
    for (const name of MOVEMENT_KEYS) pk[name] = false;
    this._padFire = false;
    this._padAds = false;
    this._padBoost = false;
    this._padFlightLook = null;
    this._padCrouchLatched = false;
    this._padCrouchUnlatch = false;
    this._padSprintLatched = false;
    this._padScoreboard = false;
  }

  /* ---------------------------------------------------------------- readers */

  /**
   * Movement/weapon intents snapshot. Booleans are fresh each call, read
   * straight from current edge state. `reload` is an EDGE: true exactly once
   * per physical R press (first call after the press consumes it).
   * @returns {{forward:boolean,back:boolean,left:boolean,right:boolean,jump:boolean,
   *   sprint:boolean,crouch:boolean,interact:boolean,reload:boolean}}
   */
  getKeys() {
    const k = this.keys;
    const p = this._padKeys;
    const t = this._touchKeys;
    const out = {
      forward: k.forward || p.forward || t.forward,
      back: k.back || p.back || t.back,
      left: k.left || p.left || t.left,
      right: k.right || p.right || t.right,
      jump: k.jump || p.jump || t.jump,
      sprint: k.sprint || p.sprint || t.sprint,
      flightUp: !!(k.jump || p.jump || t.flightUp),
      flightDown: !!(k.sprint || this._padAds || t.flightDown),
      flightBrake: !!(k.crouch || p.crouch || t.flightBrake),
      flightBoost: !!(k.sprint || this._padBoost || t.sprint),
      flightPadBrake: !!this._padAds,
      flightPitchDown: !!t.flightDown,
      flightYawLeft: !!k.leanLeft,
      flightYawRight: !!k.leanRight,
      crouch: k.crouch || p.crouch || !!t.crouch,
      prone: !!k.prone,
      leanLeft: !!k.leanLeft,
      leanRight: !!k.leanRight,
      interact: k.interact || p.interact || t.interact,
      reload: this._reloadQueued,
    };
    if (this._vehicleSeatContext?.canDrive) {
      // Preserve signed stick travel for vehicles. A keyboard key overrides
      // only its own axis, so e.g. W can be paired with partial steering.
      const move = this._touchMove ?? this._padMove;
      out.vehicleSteer = k.left || k.right ? Number(k.right) - Number(k.left) : (move?.x || 0);
      out.vehicleThrottle = k.forward || k.back ? Number(k.forward) - Number(k.back) : (-move?.y || 0);
      if (this._padFlightLook) out.flightPadLook = this._padFlightLook;
      if (this._padMove) out.flightPadRudder = this._padMove.x || 0;
      if (this._touchMode && !this._padMove) out.flightTouch = true;
    } else if (this._vehicleSeatContext) {
      for (const name of ['forward', 'back', 'left', 'right', 'jump', 'sprint', 'crouch', 'prone',
        'leanLeft', 'leanRight', 'flightUp', 'flightDown', 'flightBrake', 'flightBoost', 'flightPadBrake', 'flightPitchDown',
        'flightYawLeft', 'flightYawRight']) out[name] = false;
    }
    this._reloadQueued = false;
    return out;
  }

  /**
   * Drains accumulated pointer-look motion since the last call.
   * Units: radians of intended look (already sensitivity-scaled and
   * invertY-adjusted). The local player applies the returned angles directly
   * to immediate camera/authority aim: yaw -= dx, pitch -= dy.
   * `mouseDx`/`mouseDy` are the pointer (mouse/trackpad) share of dx/dy, which
   * mouse flight reads; the remainder came from pad or touch look.
   * @returns {{dx:number,dy:number,mouseDx:number,mouseDy:number}} zeroes the accumulators
   */
  consumeDelta() {
    let dx = this._accDX;
    let dy = this._accDY;
    let mouseDx = this._mouseDX;
    let mouseDy = this._mouseDY;
    if (this.pointerKind() === 'trackpad' && !this._touchMode) {
      // Trackpads jitter: release most of the pending motion and carry the rest.
      dx *= TRACKPAD_SMOOTHING;
      dy *= TRACKPAD_SMOOTHING;
      mouseDx *= TRACKPAD_SMOOTHING;
      mouseDy *= TRACKPAD_SMOOTHING;
      this._accDX -= dx;
      this._accDY -= dy;
      this._mouseDX -= mouseDx;
      this._mouseDY -= mouseDy;
      if (Math.abs(this._accDX) < 1e-6) this._accDX = 0;
      if (Math.abs(this._accDY) < 1e-6) this._accDY = 0;
      if (Math.abs(this._mouseDX) < 1e-6) this._mouseDX = 0;
      if (Math.abs(this._mouseDY) < 1e-6) this._mouseDY = 0;
      return { dx, dy, mouseDx, mouseDy };
    }
    this._accDX = 0;
    this._accDY = 0;
    this._mouseDX = 0;
    this._mouseDY = 0;
    return { dx, dy, mouseDx, mouseDy };
  }

  /** One quick chop per physical V press. */
  consumeQuickMelee() {
    const requested = this._quickMeleeQueued;
    this._quickMeleeQueued = false;
    return this._canReadGameplay() && !this._selection.active && requested;
  }

  consumeMedkit() {
    const requested = this._medkitQueued;
    this._medkitQueued = false;
    return this._canReadGameplay() && !this._selection.active && requested;
  }

  /** Consumes one queued LMB tap (semi-auto / single-action shots). */
  consumeFireTap() {
    const q = this._fireTapQueued;
    this._fireTapQueued = false;
    if (this._handsTaken) { this._handsTap ||= q; return false; }
    return q && (!this._vehicleSeatContext || this._vehicleSeatContext.canFire);
  }

  /**
   * Net wheel cycling accumulated as an integer (typically -1/0/+1..n).
   * The caller applies the result modulo its live weapon roster length.
   * @returns {number}
   */
  consumeWeaponSwitch() {
    const q = this._switchQueue;
    this._switchQueue = 0;
    if (this._handsTaken) { this._handsDrop ||= q !== 0; return 0; }
    return q;
  }

  /**
   * Direct slot picked with Digit1..9 (slots 0..8) or Digit0 (slot 9), or null if none pending.
   * Consumed on read.
   * @returns {number|null}
   */
  consumeWeaponSlot() {
    const s = this._pendingSlot;
    this._pendingSlot = null;
    if (this._handsTaken) { this._handsDrop ||= s !== null; return null; }
    return s;
  }

  /** Previous-weapon request from touch controls since the last call. */
  consumeLastWeaponRequest() {
    const q = this._lastWeaponReq;
    this._lastWeaponReq = false;
    if (this._handsTaken) { this._handsDrop ||= q; return false; }
    return q;
  }

  /** B pressed once since last call; physical repeats never enqueue again. */
  consumeBuyMenuRequest() {
    const queued = this._buyMenuQueued;
    this._buyMenuQueued = false;
    return queued;
  }

  /** Scope zoom steps (Z / R3) since the last call. */
  consumeZoomStep() {
    const q = this._zoomStepQueue;
    this._zoomStepQueue = 0;
    return q;
  }

  /** One-shot transitions. Once accepted, changes drain in device event order. */
  takeWheelOpenRequest() { return this._selection.takeRequest(); }
  takeWheelCancelRequest() { return this._selection.takeDecision('cancel'); }
  takeWheelRelease() { return this._selection.takeDecision('release'); }
  takeWheelDirectSlot() { return this._selection.takeSlot(); }
  takeWheelChanges(radiusPx) { return this._selection.takeChanges(radiusPx); }

  /** Individual readers for consumers that do not need interleaved steps and motion. */
  takeWheelVector(radiusPx) { return this._selection.takeVector(radiusPx); }
  takeWheelSteps() { return this._selection.takeSteps(); }

  /* --------------------------------------------------------- grenade pouch */

  /** True when type `index` can be drawn; unknown counts defer to the authority. */
  _grenadeStocked(index) {
    if (!Number.isInteger(index) || index < 0 || index >= GRENADE_TYPE_IDS.length) return false;
    return !this._grenadeCounts || this._grenadeCounts[index] > 0;
  }

  _emitGrenadeUi(kind, type = this._readyGrenade, reason = null) {
    this._grenadeUiEvents.push({ kind, type, id: GRENADE_TYPE_IDS[type] ?? null, reason });
    // Presentation drains this every frame; never let an idle queue grow.
    if (this._grenadeUiEvents.length > 16) this._grenadeUiEvents.shift();
  }

  /** The type the next hold would draw: the locked type while held, else the ready one. */
  _activeGrenade() {
    return this._grenadeHeld ? this._grenadeHoldType : this._readyGrenade;
  }

  /**
   * Authoritative per-type counts (the self row's `grenades`), fed every frame. Keeps the
   * ready type stocked through autoReadyGrenade and reports the change: 'advanced' when
   * the ready type ran out, 'readied' when an empty pouch gains a type (pickup, respawn).
   */
  setGrenadeCounts(counts) {
    if (!counts || typeof counts.length !== 'number') return;
    const next = GRENADE_TYPE_IDS.map((_, i) => Math.max(0, Math.trunc(Number(counts[i]) || 0)));
    const prev = this._grenadeCounts;
    if (prev && next.every((count, i) => count === prev[i])) return;
    this._grenadeCounts = next;
    const before = this._readyGrenade;
    const ready = autoReadyGrenade(next, before, this._preferredGrenade);
    if (this._pouchOpen && !this._grenadeStocked(this._pouchSlot)) this._pouchSlot = this._snapPouchSlot(this._pouchSlot);
    if (ready === before) return;
    this._readyGrenade = ready;
    if (ready < 0) return;
    const advanced = !!prev && before >= 0;
    this._emitGrenadeUi(advanced ? 'advanced' : 'readied', ready, advanced ? 'empty' : 'stocked');
  }

  /** Copy of the last authoritative counts, or null before the first setGrenadeCounts. */
  getGrenadeCounts() {
    return this._grenadeCounts ? [...this._grenadeCounts] : null;
  }

  /** Count of type `index` from the authoritative row, or null while counts are unknown. */
  getGrenadeCount(index) {
    if (!this._grenadeCounts) return null;
    return this._grenadeCounts[index] ?? 0;
  }

  /**
   * Starts a hold of `typeIndex` (default: the ready type). Returns false and reports
   * 'denied' in build mode, for an empty type, or inside the throw cooldown; otherwise
   * the type is locked until the release or a cancel.
   */
  _beginGrenadeHold(at, typeIndex = this._readyGrenade, source = 'grenade') {
    if (this._grenadeHeld) return false;
    const reason = this._buildMode ? 'build'
      : !this._grenadeStocked(typeIndex) ? 'empty'
        : at - this._lastGrenadeReleaseAt < GRENADE_THROW_COOLDOWN_MS + GRENADE_THROW_COOLDOWN_CLIENT_SLACK_MS
          ? 'cooldown' : null;
    if (reason) {
      this._emitGrenadeUi('denied', typeIndex, reason);
      return false;
    }
    this._grenadeHeld = true;
    this._grenadeHoldStartedAt = at;
    this._grenadeHoldType = typeIndex;
    this._grenadeHoldSource = source;
    return true;
  }

  _clearGrenadeHold() {
    this._grenadeHeld = false;
    this._grenadeHoldStartedAt = 0;
    this._grenadeHoldType = -1;
    this._grenadeHoldSource = null;
  }

  /** Tap and hold release alike: the remembered power step and the cook since the pin. */
  _releaseGrenade(at) {
    const type = this._grenadeHoldType;
    const held = Math.max(0, at - this._grenadeHoldStartedAt);
    this._grenadeThrowQueued = {
      charge: grenadePowerAt(this._grenadePower[type]),
      cookMs: grenadeCookFromHold(held, grenadeTypeAt(type)),
      type,
      tap: held < GRENADE_TAP_MS,
    };
    this._grenadeReleasePrevAt = this._lastGrenadeReleaseAt;
    this._lastGrenadeReleaseAt = at;
    this._clearGrenadeHold();
  }

  /**
   * The released throw `{charge, cookMs, type, tap}`, or null when no release is pending.
   * `charge` is the type's remembered power step, `cookMs` counts from the pin pull (zero
   * for non-cook types), `type` indexes GRENADE_TYPE_IDS, `tap` marks a quick throw.
   */
  consumeGrenadeThrow() {
    const queued = this._grenadeThrowQueued;
    this._grenadeThrowQueued = null;
    return queued;
  }

  /** The pending release without consuming it (presentation vets claymore placement). */
  peekGrenadeThrow() {
    return this._grenadeThrowQueued;
  }

  /** Presentation-driven release (a fuse cooked to the end): queues the throw as if let go. */
  forceGrenadeRelease(now = eventTime(null)) {
    if (!this._grenadeHeld) return false;
    this._releaseGrenade(now);
    return true;
  }

  /**
   * Pin back: drops the held grenade, or a release not yet consumed, without throwing or
   * spending anything, and reports 'cancel' with `reason`. False when nothing was held.
   */
  cancelGrenade(reason = 'pinBack') {
    let type = -1;
    if (this._grenadeHeld) {
      type = this._grenadeHoldType;
      this._clearGrenadeHold();
    } else if (this._grenadeThrowQueued) {
      type = this._grenadeThrowQueued.type;
      this._grenadeThrowQueued = null;
      this._lastGrenadeReleaseAt = this._grenadeReleasePrevAt;
    } else {
      return false;
    }
    this._emitGrenadeUi('cancel', type, reason);
    return true;
  }

  /** True while the grenade key/button is held (charge may still read 0 on the first ms). */
  isGrenadeCharging() {
    return this._grenadeHeld;
  }

  /** Throw charge of the held grenade (its power step) for presentation; 0 while not held. */
  getGrenadeCharge(now = eventTime(null)) {
    return this._grenadeHeld ? this.getGrenadePower() : 0;
  }

  /** Milliseconds the grenade has been held; 0 while not held. */
  getGrenadeHoldMs(now = eventTime(null)) {
    if (!this._grenadeHeld) return 0;
    return Math.max(0, now - this._grenadeHoldStartedAt);
  }

  /** Cook burned off a timed fuse since the pin pull; 0 while not held or for non-cook types. */
  getGrenadeCookMs(now = eventTime(null)) {
    if (!this._grenadeHeld) return 0;
    return grenadeCookFromHold(now - this._grenadeHoldStartedAt, grenadeTypeAt(this._grenadeHoldType));
  }

  /** Locked type of the held grenade, or -1 while nothing is held. */
  getGrenadeHoldType() {
    return this._grenadeHeld ? this._grenadeHoldType : -1;
  }

  /** Ready type index, or -1 when the pouch is empty. */
  getReadyGrenade() {
    return this._readyGrenade;
  }

  /** Held type while a grenade is held, else the ready type (0 when the pouch is empty). */
  getGrenadeType() {
    return Math.max(0, this._activeGrenade());
  }

  /** Remembered power step index of `type` (default: the held or ready type). */
  getGrenadePowerIndex(type = this._activeGrenade()) {
    return this._grenadePower[type] ?? GRENADE_DEFAULT_POWER_INDEX;
  }

  /** Throw charge (0..1) of the remembered power step of `type`. */
  getGrenadePower(type = this._activeGrenade()) {
    return grenadePowerAt(this.getGrenadePowerIndex(type));
  }

  /** Steps the held (or ready) type's power, `dir` > 0 = farther. Returns the new index. */
  stepGrenadePower(dir = 1) {
    const step = dir < 0 ? -1 : 1;
    return this.setGrenadePowerIndex(this.getGrenadePowerIndex() + step);
  }

  /** Sets the held (or ready) type's power step, clamped; remembered for the session. */
  setGrenadePowerIndex(index) {
    const type = this._activeGrenade();
    if (type < 0 || !Number.isFinite(index)) return this.getGrenadePowerIndex();
    this._grenadePower[type] = Math.max(0, Math.min(GRENADE_POWER_STEPS.length - 1, Math.trunc(index)));
    return this._grenadePower[type];
  }

  /**
   * Readies type `index`. Refused while a grenade is held (the type is locked) and for
   * empty types. A manual pick becomes the auto-advance preference. Reports 'readied'.
   */
  selectGrenadeType(index, { manual = true } = {}) {
    if (this._grenadeHeld || !this._grenadeStocked(index)) return false;
    const changed = index !== this._readyGrenade;
    this._readyGrenade = index;
    if (manual) this._preferredGrenade = index;
    if (changed) this._emitGrenadeUi('readied', index, manual ? 'pick' : 'auto');
    return true;
  }

  /**
   * Readies the next stocked type in `direction` (roster order, wrapping). Ignored while a
   * grenade is held; reports 'denied' when no other type is stocked.
   */
  cycleGrenadeType(direction = 1) {
    if (this._grenadeHeld) return this.getGrenadeType();
    const step = Math.trunc(direction) < 0 ? -1 : 1;
    const count = GRENADE_TYPE_IDS.length;
    const next = this._grenadeCounts
      ? nextStockedGrenade(this._grenadeCounts, this._readyGrenade, step)
      : ((Math.max(0, this._readyGrenade) + step) % count + count) % count;
    if (next < 0) this._emitGrenadeUi('denied', this._readyGrenade, 'noOther');
    else this.selectGrenadeType(next);
    return this.getGrenadeType();
  }

  /** Pending pouch/ready events since the last call (HUD flags and sfx). Consumed on read. */
  consumeGrenadeUiEvents() {
    const events = this._grenadeUiEvents;
    this._grenadeUiEvents = [];
    return events;
  }

  /** True while the grenade pouch routes pointer, scroll and stick input. */
  isGrenadePouchOpen() {
    return this._pouchOpen;
  }

  /** Hovered pouch slot (always a stocked type), or -1. */
  getGrenadePouchHover() {
    return this._pouchOpen ? this._pouchSlot : -1;
  }

  /** Hover a pouch slot directly (overlay pointer, touch); empty slots snap to stocked ones. */
  setGrenadePouchHover(index) {
    if (!this._pouchOpen || !Number.isInteger(index)) return this.getGrenadePouchHover();
    this._pouchSlot = this._snapPouchSlot(index);
    return this._pouchSlot;
  }

  /**
   * Opens or closes the pouch. Opening is refused while a grenade is held, in build mode,
   * with the weapon wheel up or queued, or when nothing is stocked (that reports 'denied').
   * Closing with `confirm` readies the hovered slot. Returns whether the state changed.
   */
  setGrenadePouchOpen(open, { confirm = false } = {}) {
    if (!open) {
      if (!this._pouchOpen) return false;
      const slot = this._pouchSlot;
      this._closeGrenadePouch();
      if (confirm && slot >= 0) this.selectGrenadeType(slot);
      return true;
    }
    if (this._pouchOpen) return false;
    if (this._grenadeHeld || this._buildMode || this._selection.active || !this._gameplayEnabled) return false;
    const first = this._grenadeStocked(this._readyGrenade) ? this._readyGrenade
      : GRENADE_TYPE_IDS.findIndex((_, i) => this._grenadeStocked(i));
    if (first < 0) {
      this._emitGrenadeUi('denied', this._readyGrenade, 'empty');
      return false;
    }
    this._pouchOpen = true;
    this._pouchSlot = first;
    this._pouchCursorX = 0;
    this._pouchCursorY = 0;
    // The pouch also owns all combat intents.
    this._mouseFire = false;
    this._touchFire = false;
    this._keyboardFire = false;
    this._padFire = false;
    this._mouseAds = this._keyboardAds = this._touchAds = this._padAds = this._adsLatched = false;
    this._fireTapQueued = false;
    this._accDX = 0;
    this._accDY = 0;
    this._mouseDX = 0;
    this._mouseDY = 0;
    return true;
  }

  _closeGrenadePouch() {
    this._pouchOpen = false;
    this._pouchSlot = -1;
    this._pouchCursorX = 0;
    this._pouchCursorY = 0;
  }

  /** Nearest stocked slot to `index` by angle (the pointer never rests on an empty one). */
  _snapPouchSlot(index, angle = wheelAngleForSlot(index, GRENADE_TYPE_IDS.length)) {
    if (this._grenadeStocked(index)) return index;
    let best = -1;
    let bestGap = Infinity;
    for (let i = 0; i < GRENADE_TYPE_IDS.length; i++) {
      if (!this._grenadeStocked(i)) continue;
      const gap = Math.abs(((wheelAngleForSlot(i, GRENADE_TYPE_IDS.length) - angle + 540) % 360) - 180);
      if (gap < bestGap) { best = i; bestGap = gap; }
    }
    return best;
  }

  /** Mouse or stick motion (px) steers a clamped cursor; inside the dead zone the hover stays. */
  _steerGrenadePouch(dx, dy) {
    const radius = WHEEL_VECTOR_RADIUS_PX;
    let x = this._pouchCursorX + (Number(dx) || 0);
    let y = this._pouchCursorY + (Number(dy) || 0);
    const length = Math.hypot(x, y);
    if (length > radius) { x *= radius / length; y *= radius / length; }
    this._pouchCursorX = x;
    this._pouchCursorY = y;
    const slot = wheelSlotFromVector(x / radius, y / radius, GRENADE_TYPE_IDS.length);
    if (slot < 0) return;
    const angle = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
    const snapped = this._snapPouchSlot(slot, angle);
    if (snapped >= 0) this._pouchSlot = snapped;
  }

  /** Scroll / d-pad step through the stocked pouch slots. */
  _stepGrenadePouch(dir) {
    if (!this._pouchOpen) return;
    const count = GRENADE_TYPE_IDS.length;
    const next = this._grenadeCounts
      ? nextStockedGrenade(this._grenadeCounts, this._pouchSlot, dir)
      : ((this._pouchSlot + (dir < 0 ? -1 : 1)) % count + count) % count;
    if (next >= 0) this._pouchSlot = next;
  }

  /** H held for GRENADE_POUCH_HOLD_MS opens the pouch (a shorter tap readies the next type). */
  _updatePouchKeyHold(now) {
    if (!this._pouchKeyHeld || this._pouchKeySpent || now - this._pouchKeyDownAt < GRENADE_POUCH_HOLD_MS) return;
    this._pouchKeySpent = true;
    if (this._grenadeHeld || this._selection.active) return;
    this.setGrenadePouchOpen(true);
  }

  /** Clears all held keys/taps/intents/queues (window blur, tab hide, etc). */
  clearTransient() {
    this._keyboardHeld.clear();
    this._keyboardFire = false;
    this._keyboardAds = false;
    const k = this.keys;
    k.forward = k.back = k.left = k.right = false;
    k.jump = k.sprint = k.crouch = k.prone = k.leanLeft = k.leanRight = k.interact = false;
    this._mouseFire = false;
    this._mouseAds = false;
    this._touchFire = false;
    this._touchAds = false;
    for (const name of Object.keys(this._touchKeys)) this._touchKeys[name] = false;
    this._adsLatched = false;
    this._fireTapQueued = false;
    this._reloadQueued = false;
    this._quickMeleeQueued = false;
    this._medkitQueued = false;
    // Pin back and close the pouch; counts, the ready type and power steps survive.
    this.cancelGrenade('reset');
    this._grenadeThrowQueued = null;
    this._closeGrenadePouch();
    this._pouchKeyHeld = false;
    this._pouchKeySpent = false;
    this._padPouchHeld = false;
    this._padPouchSpent = false;
    this._lastWeaponReq = false;
    this._buyMenuQueued = false;
    this._buyMenuHeld = false;
    this._placeQueued = false;
    this._buildToggleQueued = false;
    this._buildRotateQueued = false;
    this._buildExitQueued = false;
    this._switchQueue = 0;
    this._wheel.acc = 0;
    this._pendingSlot = null;
    this._zoomStepQueue = 0;
    this._accDX = 0;
    this._accDY = 0;
    this._mouseDX = 0;
    this._mouseDY = 0;
    this._selection.reset();
    this._wheel.lastAt = -Infinity;
    this._touchMove = null;
    this._wheelKeyHeld = false;
    this._wheelKeyArmed = false;
    this._padYHeld = false;
    this._padYDownAt = 0;
    this._padYWheelFired = false;
    this._blockPadHolds();
    this._padButtons = null;
    this._clearPadState();
    this._touchControls?.reset(false);
  }

  /** Removes every listener this instance attached. Idempotent and terminal. */
  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this._unsubscribeBindings?.();
    this._syncKeyboardLock();
    this._gameplayEnabled = false;
    this.clearTransient();
    this._pad.reset();
    const ownedPointerLock =
      typeof document !== 'undefined' && document.pointerLockElement === this.canvas;
    if (this._bound) {
      this._bound = false;
      window.removeEventListener('keydown', this._hKeyDown);
      window.removeEventListener('keyup', this._hKeyUp);
      window.removeEventListener('blur', this._hBlur);
      window.removeEventListener('focus', this._hFocus);
      document.removeEventListener('visibilitychange', this._hVis);
      document.removeEventListener('mousemove', this._hMouseMove);
      document.removeEventListener('mouseup', this._hMouseUp);
      document.removeEventListener('pointerlockchange', this._hLockChange);
      document.removeEventListener('fullscreenchange', this._hFullscreenChange);
      document.removeEventListener('wheel', this._hWheel);
      this.canvas?.removeEventListener('mousedown', this._hMouseDown);
      this.canvas?.removeEventListener('contextmenu', this._hContext);
    }
    this.onLockChange = null;
    this._pauseHandler = null;
    this._touchTapHandler = null;
    this._touchControls?.dispose();
    this._touchControls = null;
    this._locked = false;
    if (ownedPointerLock && document.exitPointerLock) document.exitPointerLock();
  }

  // ----- internal handlers (also exercised by headless tests) -----
  _canReadDevices() {
    return this._focused && (typeof document === 'undefined' || !document.hidden);
  }

  _canReadGameplay() {
    return this._canReadDevices() && this._gameplayEnabled && (this._locked || this.fallback || this._touchMode);
  }

  _mountTouchControls() {
    if (!this._touchMode || this._touchControls || typeof document === 'undefined') return;
    this._touchControls = new TouchControls({
      onMove: (vector) => this._onTouchMove(vector),
      onLook: (dx, dy) => this._onTouchLook(dx, dy),
      onHold: (action, held, at) => this._onTouchHold(action, held, at),
      onPulse: (action) => this._onTouchPulse(action),
      onPause: () => {
        if (this._gameplayEnabled || this._spectatorEnabled) this._pauseHandler?.();
      },
      onTap: (x, y) => {
        if ((this._gameplayEnabled || this._spectatorEnabled) && !this._selection.active) this._touchTapHandler?.(x, y);
      },
    });
    this._touchControls.mount(document.body);
    this._touchControls.setOptions({
      size: this._options.touchSize,
      hand: this._options.touchHand,
    });
    this._syncTouchControls();
  }

  _onTouchMove({ x = 0, y = 0, magnitude = 0 } = {}) {
    if (!this._canReadDevices() || !this._gameplayEnabled) return;
    const keys = this._touchKeys;
    this._touchMove = this._vehicleSeatContext?.canDrive && (x || y)
      ? { x: Math.min(1, Math.max(-1, x)), y: Math.min(1, Math.max(-1, y)) } : null;
    if (this._vehicleSeatContext && !this._vehicleSeatContext.canDrive) {
      keys.left = keys.right = keys.forward = keys.back = keys.sprint = false;
      return;
    }
    keys.left = x < -TOUCH_MOVE_THRESHOLD;
    keys.right = x > TOUCH_MOVE_THRESHOLD;
    keys.forward = y < -TOUCH_MOVE_THRESHOLD;
    keys.back = y > TOUCH_MOVE_THRESHOLD;
    keys.sprint = touchSprintActive({ y, magnitude });
  }

  _onTouchLook(dx, dy) {
    // A HUD overlay (comm rose, map order cursor) freezes the touch look while it is up.
    if (!this._canReadDevices() || (!this._gameplayEnabled && !this._spectatorEnabled) || this._selection.active || this._pouchOpen || this._uiCapture) return;
    if (this._vehicleSeatContext?.role === 'passenger' && !this._vehicleSeatContext.canFire) return;
    const scale = this.sens * TOUCH_LOOK_SENSITIVITY_SCALE *
      this._options.touchSensitivity * (this._gameplayEnabled ? this._assistScale() : 1);
    this._accDX += (Number(dx) || 0) * scale;
    this._accDY += (Number(dy) || 0) * scale * (this.invertY ? -1 : 1);
  }

  /**
   * Touch hold edges. For 'grenade' a press returns whether a hold actually began, so the
   * button can drop its held overlay when the press is denied (cooldown, empty, build).
   */
  _onTouchHold(action, held, at = eventTime(null)) {
    const down = !!held;
    if ((!this._canReadDevices() || !this._gameplayEnabled || this._selection.active || (this._pouchOpen && action !== 'grenade')) && down) return false;
    if (down && this._vehicleSeatContext &&
        ((action === 'fire' && !this._vehicleSeatContext.canFire) ||
         (['jump', 'flightUp', 'flightDown', 'flightBrake'].includes(action) && !this._vehicleSeatContext.canDrive))) return false;
    switch (action) {
      case 'grenade':
        // Press readies (a pouch pick first) and begins; lifting throws. PIN BACK pulses cancel.
        if (down) {
          if (this._grenadeHeld) return this._grenadeHoldSource === 'touch';
          this.setGrenadePouchOpen(false, { confirm: true });
          return this._beginGrenadeHold(at, this._readyGrenade, 'touch');
        } else if (this._grenadeHeld && this._grenadeHoldSource === 'touch') {
          this._releaseGrenade(at);
        }
        break;
      case 'fire':
        if (down && this._uiCapture) return false;
        if (this._buildMode) { if (down) this._placeQueued = true; break; }
        if (down && !this._touchFire) this._fireTapQueued = true;
        this._touchFire = down;
        break;
      case 'ads': this._touchAds = down; break;
      case 'jump': this._touchKeys.jump = down; break;
      case 'crouch': this._touchKeys.crouch = down; break;
      case 'flightUp': this._touchKeys.flightUp = down; break;
      case 'flightDown': this._touchKeys.flightDown = down; break;
      case 'flightBrake': this._touchKeys.flightBrake = down; break;
      case 'interact': this._touchKeys.interact = down; break;
      default: break;
    }
  }

  _onTouchPulse(action) {
    if (!this._canReadDevices() || !this._gameplayEnabled || this._selection.active) return;
    if (action === 'reload') {
      if (this._grenadeHeld) this.cancelGrenade('pinBack');
      else if (this._buildMode) this._buildRotateQueued = true;
      else this._reloadQueued = true;
    }
    else if (action === 'medkit') this._medkitQueued = true;
    else if (action === 'weapon') this._switchQueue += 1;
    else if (action === 'lastWeapon') this._lastWeaponReq = true;
    else if (action === 'weaponWheel' && !this._pouchOpen) this._requestWheel('touch');
    else if (action === 'melee') this._quickMeleeQueued = true;
    else if (action === 'buy') this._buyMenuQueued = true;
    else if (action === 'build') this._buildToggleQueued = true;
    else if (action === 'grenadeCancel') this.cancelGrenade('pinBack');
    else if (action === 'pouch') {
      if (this._pouchOpen) this.setGrenadePouchOpen(false);
      else this.setGrenadePouchOpen(true);
    } else if (action === 'pouchClose') this.setGrenadePouchOpen(false);
    else if (typeof action === 'string' && action.startsWith('grenadePower:')) {
      // Power stops only mean something in hand; never rewrite the ready type's step blind.
      if (this._grenadeHeld) this.setGrenadePowerIndex(Number(action.slice(13)));
    } else if (typeof action === 'string' && action.startsWith('pouchSlot:')) {
      // A tap on a stocked slot readies it; empty slots are never picked.
      const slot = Number(action.slice(10));
      if (this._pouchOpen && this._grenadeStocked(slot)) {
        this._pouchSlot = slot;
        this.setGrenadePouchOpen(false, { confirm: true });
      }
    }
  }

  _toggleAds(down) {
    if (this.adsMode() === 'toggle') {
      if (down) {
        this._adsLatched = !this._adsLatched;
        this._mouseAds = false;
      }
      return;
    }
    this._adsLatched = false;
    this._mouseAds = down;
  }

  _keyboardAction(code) {
    // Spectator/replay actions have their own context and listeners.
    return Object.keys(this._bindings).find(action => !action.startsWith('spectate')
      && action !== 'skipReplay' && this._bindings[action].includes(code));
  }

  _actionHeld(action) {
    return this._bindings[action].some(code => this._keyboardHeld.has(code));
  }

  _onKeyDown(e) {
    // A hardware keyboard on a touch device earns the keyboard settings tab back (style.css).
    if (this._touchMode && e.code && !isTypingTarget(e.target)) globalThis.document?.documentElement?.classList?.add('vb-keyboard-seen');
    if (this._disposed || !this._canReadDevices() || e.defaultPrevented || isTypingTarget(e.target) || e.target?.closest?.('#settings-overlay')) return;
    const action = this._keyboardAction(e.code);
    if (this._canReadGameplay() && action) e.preventDefault();
    if (action === 'buy') {
      e.preventDefault();
      if (!e.repeat && !this._buyMenuHeld && !this._selection.active) this._buyMenuQueued = true;
      this._buyMenuHeld = true;
      return;
    }
    if (!this._canReadGameplay()) return;
    this._keyboardHeld.add(e.code);
    switch (action || e.code) {
      // Seated, X is the countermeasure key (VehicleController): it must not
      // toggle a prone that the pilot finds waiting on exit.
      case 'prone': if (!e.repeat && !this._selection.active && !this._vehicleSeatContext) this.keys.prone = !this.keys.prone; break;
      case 'forward': case 'back': case 'left': case 'right': case 'sprint': case 'crouch':
      case 'leanLeft': case 'leanRight':
        this.keys[action] = true;
        break;
      case 'jump':
        if (e.repeat) break;
        // Consume this press to get up; jumping requires a fresh press.
        if (this.keys.prone) {
          this.keys.prone = false;
          this.keys.jump = false;
        } else this.keys.jump = true;
        break;
      case 'interact': if (!e.repeat && !this._selection.active) this.keys.interact = true; break;
      case 'fire':
        if (!e.repeat && !this._selection.active && !this._uiCapture) {
          if (!this._keyboardFire) this._fireTapQueued = true;
          this._keyboardFire = true;
        }
        break;
      case 'quickMelee': if (!e.repeat && !this._selection.active) this._quickMeleeQueued = true; break;
      case 'medkit': if (!e.repeat && !this._selection.active) this._medkitQueued = true; break;
      case 'reload': case 'grenadeCancel':
        // While a grenade is held R is PIN BACK; the swallowed press never queues a reload.
        if (this._grenadeHeld) {
          if (!e.repeat) this.cancelGrenade('pinBack');
          break;
        }
        if (action === 'reload' && !e.repeat && !this._selection.active) {
          if (this._buildMode) this._buildRotateQueued = true;
          else this._reloadQueued = true;
        }
        break;
      case 'build': if (!e.repeat && !this._selection.active) this._buildToggleQueued = true; break;
      case 'ads':
        if (!e.repeat && !this._selection.active) {
          if (this.adsMode() === 'toggle') this._toggleAds(true);
          else this._keyboardAds = true;
        }
        break;
      case 'zoom': if (!e.repeat && !this._selection.active) this._zoomStepQueue += 1; break;
      case 'grenade':
        if (e.repeat || this._selection.active || this._grenadeHeld) break;
        // G with the pouch up readies the hovered slot and begins: flick-then-G is one gesture.
        if (this._pouchOpen) {
          this.setGrenadePouchOpen(false, { confirm: true });
          this._pouchKeySpent = true;
        }
        this._beginGrenadeHold(eventTime(e), this._readyGrenade, 'grenade');
        break;
      case 'grenadeType':
        // Tap readies the next stocked type on release; a hold opens the pouch in poll().
        if (e.repeat) { this._updatePouchKeyHold(eventTime(e)); break; }
        if (this._selection.active || this._grenadeHeld || this._buildMode || this._pouchKeyHeld) break;
        this._pouchKeyHeld = true;
        this._pouchKeyDownAt = eventTime(e);
        this._pouchKeySpent = this._pouchOpen;
        break;
      case 'grenadePrevious':
        if (!e.repeat && !this._selection.active && !this._buildMode && !this._pouchOpen) this.cycleGrenadeType(-1);
        break;
      case 'grenadeFrag': case 'grenadeClaymore': case 'grenadePulse':
      case 'grenadeMolotov': case 'grenadeSmoke': case 'grenadeAtMine': {
        if (e.repeat || this._selection.active || this._grenadeHeld) break;
        const type = GRENADE_QUICK_KEYS[action];
        if (this.setGrenadePouchOpen(false)) this._pouchKeySpent = true;
        // An empty type is refused by the hold itself, which reports the dry click.
        if (!this._buildMode) this.selectGrenadeType(type);
        this._beginGrenadeHold(eventTime(e), type, action);
        break;
      }
      case 'previousWeapon': case 'nextWeapon':
        if (!e.repeat) {
          const step = action === 'previousWeapon' ? -1 : 1;
          if (this._selection.active) this._selection.step(step);
          else this._switchQueue += step;
        }
        break;
      case 'weaponWheel':
        if (!e.repeat && !this._wheelKeyHeld) {
          this._wheelKeyHeld = true;
          this._requestWheel('key');
          this._wheelKeyArmed = this._selection.active;
        }
        break;
      case 'Escape':
        if (this._selection.active) {
          this.cancelWeaponWheel();
          e.preventDefault();
        } else if (this._pouchOpen) {
          this.setGrenadePouchOpen(false);
          this._pouchKeySpent = true;
          e.preventDefault();
        } else if (this._buildMode) {
          this._buildExitQueued = true;
          e.preventDefault();
        }
        break;
      default:
        if (action?.startsWith('slot') && !e.repeat) {
          const slot = Number(action.slice(4)) - 1;
          if (this._selection.active) this._selection.finish(slot);
          else this._pendingSlot = slot;
        }
        break;
    }
  }

  _onKeyUp(e) {
    const action = this._keyboardAction(e.code);
    this._keyboardHeld.delete(e.code);
    if (!this._disposed && this._canReadGameplay() && action) e.preventDefault();
    if (action === 'buy') { this._buyMenuHeld = false; return; }
    if (action === 'weaponWheel') {
      if (!this._disposed && this._canReadGameplay() && this._wheelKeyArmed
          && !this._actionHeld(action)) {
        this._selection.finish('release');
      }
      this._wheelKeyHeld = this._actionHeld(action);
      if (!this._wheelKeyHeld) this._wheelKeyArmed = false;
      return;
    }
    if (this._disposed || !this._canReadGameplay()) return;
    switch (action) {
      case 'forward': case 'back': case 'left': case 'right': case 'jump':
      case 'sprint': case 'crouch': case 'leanLeft': case 'leanRight': case 'interact':
        this.keys[action] = this._actionHeld(action);
        break;
      case 'fire': this._keyboardFire &&= this._actionHeld(action); break;
      case 'ads': this._keyboardAds &&= this._actionHeld(action); break;
      case 'grenade': case 'grenadeFrag': case 'grenadeClaymore': case 'grenadePulse':
      case 'grenadeMolotov': case 'grenadeSmoke': case 'grenadeAtMine':
        // Only the action that began the hold releases it.
        if (this._grenadeHeld && this._grenadeHoldSource === action && !this._actionHeld(action)) {
          this._releaseGrenade(eventTime(e));
        }
        break;
      case 'grenadeType': {
        if (!this._pouchKeyHeld || this._actionHeld(action)) break;
        const at = eventTime(e);
        this._updatePouchKeyHold(at);
        this._pouchKeyHeld = false;
        if (this._pouchOpen) this.setGrenadePouchOpen(false, { confirm: true });
        else if (!this._selection.active && !this._buildMode && !this._pouchKeySpent && at - this._pouchKeyDownAt < GRENADE_POUCH_HOLD_MS) {
          this.cycleGrenadeType(1);
        }
        this._pouchKeySpent = false;
        break;
      }
      default: break;
    }
  }

  _onMouseMove(e) {
    if (this._disposed || !this._canReadDevices() || (!this._gameplayEnabled && !this._spectatorEnabled)
        || (!this._locked && !this.fallback)) return;
    if (this._uiCapture) {
      if (this._locked) this._uiCapture.move?.(e.movementX || 0, e.movementY || 0, 'mouse');
      return;
    }
    if (this._selection.active) {
      if (this._locked) this._selection.move(e.movementX || 0, e.movementY || 0);
      else this._selection.point(e.clientX, e.clientY);
      return;
    }
    if (this._pouchOpen) {
      if (this._locked) this._steerGrenadePouch(e.movementX || 0, e.movementY || 0);
      return;
    }
    const scale = this.sens * (this.pointerKind() === 'trackpad' ? TRACKPAD_LOOK_SCALE : 1);
    const dx = (e.movementX || 0) * scale;
    const dy = (e.movementY || 0) * scale * (this.invertY ? -1 : 1);
    this._accDX += dx;
    this._accDY += dy;
    this._mouseDX += dx;
    this._mouseDY += dy;
  }

  _onMouseDown(e) {
    if (this._disposed || !this._canReadDevices() || (!this._gameplayEnabled && !this._spectatorEnabled)) return;
    if (!this._locked && !this.fallback) {
      if (e.isTrusted) this.requestLock();
      return;
    }
    if (!this._gameplayEnabled) return;
    if (this._uiCapture) {
      if (this._locked) this._uiCapture.press?.(e.button, 'mouse');
      if (e.button !== 0) e.preventDefault?.();
      return;
    }
    if (this._selection.active) {
      if (e.button === 0) this._selection.finish('release');
      if (e.button === 1 || e.button === 2) {
        this.cancelWeaponWheel();
        e.preventDefault?.();
      }
      return;
    }
    if (this._pouchOpen) {
      this.setGrenadePouchOpen(false, { confirm: e.button === 0 });
      this._pouchKeySpent = true;
      if (e.button !== 0) e.preventDefault?.();
      return;
    }
    if (this._buildMode && e.button === 0) {
      // Build mode owns LMB: one placement per click, never a shot.
      this._placeQueued = true;
      return;
    }
    if (e.button === 0) {
      this._mouseFire = true;
      this._fireTapQueued = true;
    } else if (e.button === 1) {
      e.preventDefault?.();
      this._requestWheel('toggle');
    } else if (e.button === 2) {
      this._toggleAds(true);
      e.preventDefault();
    }
  }

  _onMouseUp(e) {
    if (e.button === 1) return;
    if (e.button === 0) this._mouseFire = false;
    else if (e.button === 2 && this.adsMode() === 'hold') this._mouseAds = false;
  }

  _onWheel(e) {
    if (!this._canReadDevices() || !this._gameplayEnabled || (!this._locked && !this.fallback)) return;
    if (e.deltaY === 0) return;
    e.preventDefault();
    if (this._selection.closing) return;
    // A stream of small pixel deltas is a trackpad; notched wheels never look like this.
    if ((e.deltaMode ?? 0) === 0 && Math.abs(e.deltaY) <= WHEEL_SWITCH.trackpadDeltaPx) {
      if (++this._trackpadEvidence >= WHEEL_SWITCH.trackpadEvidence) this._trackpadDetected = true;
    } else {
      this._trackpadEvidence = 0;
    }
    const step = wheelSwitchStep(this._wheel, e, eventTime(e));
    if (step === 0) return;
    if (this._selection.active) {
      this._selection.step(step);
      return;
    }
    // Pouch up: scroll steps its slots. Grenade held: scroll up throws farther. The
    // scroll never switches weapons or types during a hold.
    if (this._pouchOpen) this._stepGrenadePouch(step);
    else if (this._grenadeHeld) this.stepGrenadePower(-step);
    else if (!this._handsTaken) this._switchQueue += step;
  }
}
