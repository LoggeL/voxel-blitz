import { isFalke, nearKeep } from '../../../shared/invasion/flight.js';
import { CONQUEST_RULES, COUNTERMEASURES, seatWeaponList, vehicleMountOrder } from '../../../shared/conquest-contract.js';
import { vehicleEnterDistance } from '../../../shared/vehicles.js';
import { vehicleSeats, vehicleSeatDefinition, vehicleSeatOccupantId, vehicleHasFreeSeat, vehicleBoardable } from '../../../shared/vehicle-seats.js';
import { isBotId } from '../../../shared/conquest.js';
import { isTypingTarget, matchesBinding } from '../keybindings.js';
import { VehicleCamera, VEHICLE_CAMERA } from './vehicle-camera.js';
import { isTitanType } from '../../../shared/titan-contract.js';
import { mortarAim, mortarSnapTargets } from '../../../shared/mortar-rules.js';
import { artilleryTargetRefusal, indirectFireRules } from '../../../shared/artillery-rules.js';
import { VEHICLE_DEFS, vehicleDef, clampMountAim } from '../../../shared/vehicle-defs.js';
/**
 * Upper look limit of a ground seat: `floor` (a driver 0.65 rad, a gunner
 * 0.9), or higher when the seat lays a gun that elevates further: a driver's
 * turret gun (the mobile AA's twin 35 mm to 1.35), any aimed mount of a
 * gunner (the AA commander's .50 to 1.1).
 */
function seatLookMaxPitch(type, seat, floor, { turretOnly = false } = {}) {
  const mounts = vehicleDef(type)?.mounts ?? {};
  let max = floor;
  for (const id of seat?.mounts ?? []) {
    const mount = mounts[id];
    if (!mount || mount.fixed || (turretOnly && !mount.turret) || !Number.isFinite(mount.pitchLimit?.[1])) continue;
    max = Math.max(max, mount.pitchLimit[1]);
  }
  return max;
}

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const finite = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;
const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle));
const AIRCRAFT = new Set(['helicopter', 'gunship', 'transport', 'plane']);
const aircraft = type => AIRCRAFT.has(type);
const ROTORCRAFT = new Set(['helicopter', 'gunship', 'transport']);
// Look deltas arrive in radians per frame. Treat pointer motion as a virtual
// flight stick with a deadzone + expo response curve for crisp fine aiming and
// full authority at the rim, without accumulating unbounded aim.
const FLIGHT_LOOK_RATE = 2;
export const FLIGHT_DEADZONE = 0.045;
export const FLIGHT_EXPO = 1.35;
export const flightAxis = (value, { deadzone = FLIGHT_DEADZONE, expo = FLIGHT_EXPO } = {}) => {
  const axis = clamp(finite(value), -1, 1), magnitude = Math.abs(axis);
  if (magnitude <= deadzone) return 0;
  const linear = (magnitude - deadzone) / (1 - deadzone);
  return Math.sign(axis) * Math.pow(linear, expo);
};

/**
 * Virtual mouse-flight stick ('mouse' mode). Mouse motion displaces a circular
 * stick that springs smoothly back to centre when idle and reverses quickly on
 * counter-input (killing level-out PIO): steady motion of `rate` rad/s of look
 * (at flight sensitivity 1) holds full deflection, `spring` sets the return
 * rate, and `counterGain` accelerates reversing across centre.
 * Jet: Y pitch, X roll (A/D also roll, Q/E rudder). Helicopters: Y pitch, X yaw.
 */
export const MOUSE_FLIGHT = Object.freeze({ rate: 1.65, spring: 7.5, counterGain: 1.8 });
const TOUCH_FLIGHT_STICK = Object.freeze({ rate: 1.8, spring: 9.0, counterGain: 1.6 });
/** Longest frame a look delta is converted over (main.js caps frame time at 0.25 s). */
const LOOK_STEP_MAX = 0.25;
const DEFAULT_FLIGHT_OPTIONS = Object.freeze({ mode: 'keyboard', mouse: false, aim: false, sensitivity: 1, invertY: false });
/**
 * Mouse aim (War Thunder-style instructor, the desktop default). The mouse
 * moves a world aim direction that the chase camera looks along; the pilot's
 * input yaw/pitch carry it and the server flies the nose toward it (jet:
 * bank-to-turn instructor in shared/vehicle-handling/plane.js; rotors: the nose
 * follows the aim yaw, W/S/A/D tilt the disk, released = hover).
 * pitch: aim pitch limits aligned to the jet flight envelope;
 * nudge: rad/s Q/E rudder aim yaw slaving; overrideSlaveRate / autopilotSlaveRate:
 * how smoothly aim tracks the jet during manual A/D/Space overrides or autopilot.
 */
export const MOUSE_AIM = Object.freeze({
  pitch: Object.freeze([-1.08, 0.98]),
  rotorPitch: Object.freeze([-1.1, 0.8]),
  nudge: 0.9,
  overrideSlaveRate: 7,
  autopilotSlaveRate: 4.5,
});

function stepVirtualStick(stick, { dx = 0, dy = 0 } = {}, dt = 1 / 60, options = DEFAULT_FLIGHT_OPTIONS, tune = MOUSE_FLIGHT) {
  // dt must be the real frame time the pointer delta covers (main.js passes
  // its 0.25 s-capped frame time); a shorter step would scale the gain up.
  const step = clamp(Number.isFinite(dt) && dt > 0 ? dt : 1 / 60, 1 / 240, LOOK_STEP_MAX);
  const sens = clamp(finite(options?.sensitivity, 1), 0.05, 10);
  const invert = options?.invertY ? -1 : 1;
  const decay = Math.exp(-tune.spring * step);
  const prevX = finite(stick.x), prevY = finite(stick.y);
  // Pointer down (dy > 0) is look down, so it lowers the nose unless inverted.
  const vx = (finite(dx) * sens) / step;
  const vy = (-finite(dy) * sens * invert) / step;
  const gainX = (vx * prevX < 0 ? tune.counterGain : 1) / tune.rate;
  const gainY = (vy * prevY < 0 ? tune.counterGain : 1) / tune.rate;
  const targetX = clamp(vx * gainX, -1e3, 1e3);
  const targetY = clamp(vy * gainY, -1e3, 1e3);
  let nx = targetX + (prevX - targetX) * decay;
  let ny = targetY + (prevY - targetY) * decay;
  const radius = Math.hypot(nx, ny);
  if (radius > 1) { nx /= radius; ny /= radius; }
  stick.x = nx;
  stick.y = ny;
  return stick;
}

/**
 * Advance a mouse-flight stick `{x, y}` (x: right, y: nose up, radial norm <= 1)
 * by one frame of pointer motion in look radians (Input.consumeDelta's mouseDx/mouseDy).
 * Exact first-order spring over the frame, so a steady mouse speed gives the same
 * deflection at any frame rate. Mutates and returns `stick`.
 */
export function stepMouseFlightStick(stick, delta = {}, dt = 1 / 60, options = DEFAULT_FLIGHT_OPTIONS) {
  return stepVirtualStick(stick, delta, dt, options, MOUSE_FLIGHT);
}
/** F1..F5 pick seats in topology order (not rebindable: F keys are not bindable codes). */
export const SEAT_KEYS = Object.freeze(['F1', 'F2', 'F3', 'F4', 'F5']);
/** Enter/exit is a tap: releasing T before this starts a support hold instead (repair). */
export const INTERACT_TAP_MS = CONQUEST_RULES.repairHoldStartMs;
const MAX_QUEUED_ACTIONS = 4;
/** A seat a human may ask for: free, or held by a bot (the server puts the bot out or swaps it). */
const seatTakeable = (row, seatId) => { const occupant = vehicleSeatOccupantId(row, seatId); return occupant == null || isBotId(occupant); };
const hullTakeable = row => vehicleHasFreeSeat(row) || vehicleSeats(row.type ?? row.kind).some(seat => isBotId(vehicleSeatOccupantId(row, seat.id)));
const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
/**
 * Titanfall walkers (docs/titanfall.md §3.6, §8.2): embark is a held interact
 * (tap still disembarks), the driver pitch is the mount's limit, and seated
 * titan keys belong to the titan controller (public/js/titanfall/titan-controller.js).
 */
export const WALKER_CONTROLS = Object.freeze({ embarkHoldMs: 300, pitch: Object.freeze([-1.15, 0.7]) });
const VEHICLE_CONTEXT_ACTIONS = Object.freeze(['vehicleCamera', 'vehicleView', 'vehicleCountermeasure', 'vehicleWeaponNext']);

/**
 * Authoritative seating, device-independent vehicle commands and the per-seat
 * camera. Seats, mounts and weapons come from the shared topology; every
 * action is a request the server validates (enter, exit, seat, cm, weapon).
 */
export class VehicleController {
  constructor({ camera, raycast, eventTarget = typeof window !== 'undefined' ? window : null, onPresent = () => {},
    cameraShake = null, getBaseFov = null, now = nowMs, inputBlocked = () => false, conquestMeta = null } = {}) {
    this.camera = camera; this.raycast = raycast || (() => null); this.eventTarget = eventTarget;
    this.inputBlocked = inputBlocked;
    this.conquestMeta = conquestMeta;
    this.onPresent = onPresent; this.enabled = false; this.self = null; this.rows = [];
    this.sortieGun = null; this.falkeDock = null;
    this.vehicle = null; this.seat = null; this.nearest = null; this.renderRow = null; this._actions = [];
    // Local stick / brake intent for the driving display. Speed and heading
    // always come from the presented hull, never from dead reckoning here.
    this.driveInput = null;
    this.yaw = 0; this.pitch = -0.2; this._seeded = false;
    this.now = now;
    this.view = new VehicleCamera({ camera, raycast: (origin, direction, distance) => this.raycast(origin, direction, distance),
      shake: cameraShake, getBaseFov });
    this.freeLook = false;
    this.flight = DEFAULT_FLIGHT_OPTIONS;
    this._flightSource = DEFAULT_FLIGHT_OPTIONS;
    this._stick = { x: 0, y: 0 };
    this._touchStick = { x: 0, y: 0 };
    /** Mouse-aim pilot's world aim { yaw, pitch } (null until seated in aim mode). */
    this._aim = null;
    this._rollOverride = 0;
    this._boostHeld = false;
    this._brakeHeld = false;
    this._firingHeld = false;
    this._wasAutopilot = false;
    this._flightCmd = { pitch: 0, roll: 0, rudder: 0 };
    this._rideYaw = NaN;
    this.opticHeld = false;
    this._opticListeners = new Set();
    this._interactDownAt = null;
    this._padInteractAt = null;
    /** Titanfall: a T press another handler owns (battery insert, rodeo) returns true here. */
    this.interactClaim = null;
    /** Walker controls of the last controls() sample: { fwd, side, aimYaw, aimPitch, sprint, reload }. */
    this.walker = null;
    this._embarkQueuedFor = null;
    this._key = event => this._keyDown(event);
    this._keyUp = event => this._keyRelease(event);
    this._mouseDown = event => {
      if (event.button !== 2 || this.inputBlocked()) return;
      // An indirect-fire seat's RMB (the mortar, the rocket truck's launcher) lays the tube on the spotted enemy nearest the aimed impact.
      if (this.indirect) { this.snapMortar(); return; }
      this._setOptic(true);
    };
    /**
     * Mortar RMB snap: optional () => [[x, y, z], ...] override of the candidates
     * (default: the spotted enemies of the last synced roster); the last snap { target, at }.
     */
    this.mortarTargets = null;
    this.mortarSnap = null;
    this._launcherTap = false;
    this._watchHeld = false;
    this._watchAt = null;
    this.players = [];
    this._mouseUp = event => { if (event.button === 2) this._setOptic(false); };
    this._blur = () => {
      this.freeLook = false;
      this._launcherTap = false;
      this._watchHeld = false;
      this._watchAt = null;
      this.driveInput = null;
      this._stick.x = this._stick.y = 0;
      this._touchStick.x = this._touchStick.y = 0;
      this._rollOverride = 0;
      this._boostHeld = false;
      this._brakeHeld = false;
      this._firingHeld = false;
      this._flightCmd.pitch = this._flightCmd.roll = this._flightCmd.rudder = 0;
      this._setOptic(false);
      this.cancelInteraction();
    };
    eventTarget?.addEventListener('keydown', this._key, true);
    eventTarget?.addEventListener('keyup', this._keyUp, true);
    eventTarget?.addEventListener('mousedown', this._mouseDown, true);
    eventTarget?.addEventListener('mouseup', this._mouseUp, true);
    eventTarget?.addEventListener('blur', this._blur);
  }

  get active() { return !!this.vehicle; }
  /** Active desktop/device aircraft control mode ('aim' | 'mouse' | 'keyboard'). */
  get flightMode() { return this.flight.mode; }
  /** True when this seat flies with the mouse-stick layout this frame. */
  get mouseFlight() { return !!this.flight.mouse && this.isDriver && aircraft(this.type); }
  /** True when this seat flies with mouse aim (the instructor) this frame. */
  get aimFlight() { return !!this.flight.aim && this.isDriver && aircraft(this.type); }
  /** The mouse-aim pilot's world aim { yaw, pitch } for the camera and HUD, else null. */
  get flightAim() { return this.aimFlight && this._aim ? { yaw: this._aim.yaw, pitch: this._aim.pitch } : null; }
  /** Current mouse-flight stick deflection (x right, y nose up), for HUD and tests. */
  get stick() { return { x: this._stick.x, y: this._stick.y }; }
  /** Active manual A/D roll override (-1..1) while in mouse-aim mode, else 0. */
  get rollOverride() { return this._rollOverride; }
  /** True while jet afterburner boost (Shift / pad L3 or RB) is held. */
  get boostHeld() { return this._boostHeld; }
  /** True while jet airbrake (Ctrl / pad LT or B) is held. */
  get brakeHeld() { return this._brakeHeld; }

  /**
   * Pilot preferences from Input.flightOptions(): { mode, mouse, aim, sensitivity,
   * invertY }. mode 'aim' (or aim: true) flies with mouse aim, 'mouse' (or
   * mouse: true) with the spring-centred mouse stick; anything else keeps the
   * keyboard layout.
   */
  setFlightOptions(options = null) {
    const next = options && typeof options === 'object' ? options : DEFAULT_FLIGHT_OPTIONS;
    // Input hands back the same frozen object until something changes.
    if (next === this._flightSource) return;
    this._flightSource = next;
    const aim = next.aim === true || next.mode === 'aim';
    const mouse = !aim && (next.mouse === true || next.mode === 'mouse');
    this.flight = Object.freeze({ mode: aim ? 'aim' : mouse ? 'mouse' : 'keyboard', mouse, aim,
      sensitivity: clamp(finite(next.sensitivity, 1), 0.05, 10), invertY: next.invertY === true });
    if (!this.flight.mouse) this._stick.x = this._stick.y = 0;
    if (!aim) this._aim = null;
  }
  get seatId() { return this.seat?.id ?? null; }
  get role() { return this.seat?.role ?? null; }
  get isDriver() { return !!this.seat?.drives; }
  /** Fire-control rules of an indirect-fire seat (shared/artillery-rules.js: the mortar, the rocket truck's launcher), else null. */
  get indirect() { return this.active ? indirectFireRules(this.type, this.seatId) : null; }
  get launcher() { return this.type === 'artillery' && this.seatId === 'launcher'; }
  get type() { return this.vehicle ? this.vehicle.type ?? this.vehicle.kind : null; }
  /** True while seated in a titanfall walker. */
  get titan() { return isTitanType(this.type); }
  /**
   * True while the seat looks through a mount sight (the chin gunner's gimbal
   * sensor, a held tank sight): the HUD draws the sensor overlay and
   * VehicleView hides the own hull.
   */
  get sightActive() { return this.active && this.view.sightFor(this.type, this.seatId, this.opticHeld); }
  /** Every seat that owns a mount fires its own selected weapon; personal-weapon seats fire infantry guns. */
  get soloSalvage() {
    return this.vehicle?.id === 'elster' && !!this.sortieGun && this.isDriver && vehicleSeatOccupantId(this.vehicle, 'gunner') == null;
  }
  get canFire() { return !!this.vehicle && (!!this.seat?.weapons || !!this.seat?.personalWeapons || this.soloSalvage); }
  /** True when the seat's own mounts fire (not a passenger's personal weapon). */
  get mountedFire() { return !!this.vehicle && (!!this.seat?.weapons || this.soloSalvage); }

  /** Milliseconds T has been held (0 when released); WP7/WP8 use it for repair holds. */
  interactHeldMs() {
    return this._interactDownAt == null ? 0 : Math.max(0, this.now() - this._interactDownAt);
  }

  /** The seat's selected weapon: { mount, weapon, index, count } or null. */
  selectedWeapon() {
    if (!this.vehicle || !this.seatId) return null;
    const list = seatWeaponList(this.type, this.seatId);
    if (!list.length) return null;
    const index = clamp(finite(this.vehicle.sel?.[this.seatId], 0) | 0, 0, list.length - 1);
    return { ...list[index], index, count: list.length };
  }

  /** Subscribe to optic (RMB zoom) changes: cb({ active, zoom, seatId }). Returns an unsubscribe. */
  onOptic(cb) {
    if (typeof cb !== 'function') return () => {};
    this._opticListeners.add(cb);
    return () => this._opticListeners.delete(cb);
  }

  _setOptic(held) {
    const next = !!held && this.active;
    const active = next && this._opticFactor() > 1;
    if (next === this.opticHeld) return;
    this.opticHeld = next;
    for (const cb of this._opticListeners) {
      try { cb({ active, zoom: active ? this._opticFactor() : 1, seatId: this.seatId }); } catch (error) { console.warn('[vb] optic listener', error); }
    }
  }

  _opticFactor() {
    const seat = this.vehicle && vehicleSeatDefinition(this.type, this.seatId);
    return Math.max(1, finite(seat?.camera?.optic, 1));
  }

  _keyDown(event) {
    if (!this.enabled || event.defaultPrevented || isTypingTarget(event.target)) return;
    const blocked = this.inputBlocked();
    const seatIndex = SEAT_KEYS.indexOf(event.code);
    if (seatIndex >= 0) {
      // F5 would reload the page: always swallow seat keys while near or seated.
      if (this.vehicle || this.nearest) event.preventDefault();
      if (!blocked && !event.repeat) this.requestSeat(seatIndex);
      return;
    }
    if (blocked) return;
    if (matchesBinding(event, 'interact')) {
      if (!this.vehicle && this.interactClaim?.(event) === true) return;
      if (!event.repeat && this._interactDownAt == null) { this._interactDownAt = this.now(); this._embarkQueuedFor = null; }
      if (this.vehicle || this.nearest) event.preventDefault();
      return;
    }
    if (!this.vehicle) return;
    // A titan's Q/E/G/V/C/X/F/H are titan-context keys (titan-controller.js).
    if (this.titan && VEHICLE_CONTEXT_ACTIONS.some(action => matchesBinding(event, action))) return;
    if (matchesBinding(event, 'vehicleCamera')) { this.freeLook = true; event.preventDefault(); return; }
    // V (on foot the quick melee key, which a seat never uses) cycles the seat's camera views.
    if (matchesBinding(event, 'vehicleView')) { if (!event.repeat) this.cycleView(); event.preventDefault(); return; }
    if (event.repeat) return;
    if (matchesBinding(event, 'vehicleCountermeasure')) { if (this.queueCountermeasure()) event.preventDefault(); return; }
    if (matchesBinding(event, 'vehicleWeaponNext')) {
      // In a pilot seat the lean keys are the rudder (Input maps leanLeft/leanRight
      // to flightYaw*): a key bound to both steers and never flips the weapon
      // mid-turn. The slot keys still pick the jet's cannon, missiles or bombs directly.
      const rudder = aircraft(this.type) && this.isDriver && (matchesBinding(event, 'leanLeft') || matchesBinding(event, 'leanRight'));
      if (!rudder && this.queueWeaponNext()) event.preventDefault();
      return;
    }
    // Weapon slot keys pick a seat weapon directly (the jet's Q is also its rudder).
    for (let index = 0; index < 5; index++) {
      if (matchesBinding(event, `slot${index + 1}`)) { if (this.queueWeapon(index)) event.preventDefault(); return; }
    }
  }

  _keyRelease(event) {
    if (matchesBinding(event, 'vehicleCamera')) this.freeLook = false;
    if (matchesBinding(event, 'interact') && this._interactDownAt != null) {
      const held = this.now() - this._interactDownAt;
      this._interactDownAt = null;
      // A tap enters or leaves; a longer hold was a repair/revive and never exits.
      // A titan is entered by holding (holdInteract), never by a tap.
      if (this.enabled && !this.inputBlocked() && held < INTERACT_TAP_MS && !this._walkerEmbark() && this.queueInteract()) event.preventDefault?.();
    }
  }

  cancelInteraction() {
    this._interactDownAt = this._padInteractAt = null;
  }

  /**
   * The pad's Interact (D-pad left), polled once per frame from Input.padButtons:
   * like T, a press released before INTERACT_TAP_MS enters or leaves, and a
   * longer hold stays a repair or revive hold. While disabled (menus, deploy
   * screen, dead) a hold is dropped without acting on its release.
   */
  padInteract(buttons = {}, enabled = true) {
    if (!enabled || !this.enabled || this.inputBlocked()) {
      this.cancelInteraction();
      return false;
    }
    // A disconnected pad cancels only its own hold. Keyboard taps across
    // frames must still work when there is no controller attached.
    if (!buttons) { this._padInteractAt = null; return false; }
    const { pressed, held } = buttons;
    if (pressed && this._padInteractAt == null) this._padInteractAt = this.now();
    if (held || this._padInteractAt == null) return false;
    const heldMs = this.now() - this._padInteractAt;
    this._padInteractAt = null;
    return heldMs < INTERACT_TAP_MS && !this._walkerEmbark() && this.queueInteract();
  }

  /** True while the nearest enterable hull is a titan (held interact enters it). */
  _walkerEmbark() { return !this.vehicle && isTitanType(this.nearest?.type ?? this.nearest?.kind); }

  /**
   * Titanfall embark (§8.2): once T (or the pad's interact) has been held for
   * WALKER_CONTROLS.embarkHoldMs next to the own titan, queue the enter once.
   * Called per frame by the titanfall UI. Returns the hold progress 0..1 (0 when idle).
   */
  holdInteract() {
    if (!this.enabled || !this._walkerEmbark()) return 0;
    const since = this._interactDownAt ?? this._padInteractAt;
    if (since == null) return 0;
    const progress = Math.min(1, (this.now() - since) / WALKER_CONTROLS.embarkHoldMs);
    if (progress >= 1 && this._embarkQueuedFor !== this.nearest.id) {
      this._embarkQueuedFor = this.nearest.id;
      this._queue({ type: 'enter', vehicleId: this.nearest.id });
    }
    return progress;
  }

  _queue(action) {
    if (!this.enabled || this.inputBlocked()) return false;
    // A newer request of the same type replaces the older one.
    this._actions = this._actions.filter(queued => queued.type !== action.type);
    this._actions.push(action);
    if (this._actions.length > MAX_QUEUED_ACTIONS) this._actions.shift();
    return true;
  }

  sync({ self, vehicles = [], players = null, enabled = false } = {}) {
    const oldId = this.vehicle?.id, oldSeatId = this.seatId;
    // The roster of the snapshot: the mortar's RMB snap reads the spotted enemies from it.
    if (Array.isArray(players)) this.players = players;
    this.enabled = !!enabled && self?.state === 'alive'; this.self = self;
    this.rows = this.enabled && Array.isArray(vehicles) ? vehicles : [];
    this.vehicle = null; this.seat = null;
    for (const row of this.rows) {
      if (row.hp <= 0 || row.wreck || self?.id == null) continue;
      const type = row.type ?? row.kind;
      const seat = vehicleSeats(type).find(candidate => {
        const occupantId = vehicleSeatOccupantId(row, candidate.id);
        return occupantId != null && occupantId === String(self.id);
      });
      // Older snapshot/replay frames have only the driver alias. A canonical
      // seat map takes priority, so stale player vehicleId cannot retain a seat.
      const legacy = !row.seatOccupants && String(row.id) === String(self.vehicleId) ? vehicleSeatDefinition(type, 'driver') : null;
      if (seat || legacy) { this.vehicle = row; this.seat = seat || legacy; break; }
    }
    this.nearest = null;
    let distance = Infinity;
    if (this.enabled && !this.vehicle) for (const row of this.rows) {
      // Own hulls, or an enemy hull nobody crews (boarding hijacks it).
      if (row.hp <= 0 || row.wreck || !hullTakeable(row) || (row.team && !vehicleBoardable(row, self.team))) continue;
      // Titanfall: only the own titan, and not while it falls or is doomed (tw[5] phase 1 / 6).
      if (isTitanType(row.type ?? row.kind)
        && (String(row.own) !== String(self.id) || [1, 6].includes(Array.isArray(row.tw) ? row.tw[5] | 0 : 0))) continue;
      const d = Math.hypot(row.x - self.x, row.y - self.y, row.z - self.z);
      if (d <= vehicleEnterDistance(row.type ?? row.kind) && d < distance) { distance = d; this.nearest = row; }
    }
    const seatChanged = this.vehicle?.id !== oldId || this.seatId !== oldSeatId;
    if (seatChanged) {
      this._seeded = false;
      this.mortarSnap = null;
      this._blur();
      this.renderRow = null;
      this._stick.x = this._stick.y = 0;
      this._touchStick.x = this._touchStick.y = 0;
      this._aim = null;
      this._wasAutopilot = false;
      this._rideYaw = NaN;
      this.walker = null;
      if (this.vehicle) {
        // Resolve the new seat before the first draw so the first-person
        // head and the previous seat's zoom cannot flash during a swap.
        this.view.begin(this.type, this.seatId);
        this._seedAim();
      } else {
        this.view.end();
      }
      // Seat changes settle every pending request; a new hull starts clean.
      if (this.vehicle?.id !== oldId || this.type === 'tank') this._actions = [];
      else this._actions = this._actions.filter(action => action.type !== 'seat');
    }
    if (!this.enabled) {
      this._actions = [];
      this.cancelInteraction();
    }
    this.onPresent({ active: this.active, vehicle: this.vehicle, seat: this.seat, seatId: this.seatId, role: this.role,
      isDriver: this.isDriver, canFire: this.canFire, nearest: this.nearest, canInteract: !!(this.vehicle || this.nearest),
      weapon: this.selectedWeapon() });
  }

  /** Seed the look from the seat's mount aim, or the hull for drivers and passengers. */
  _seedAim() {
    const row = this.vehicle, type = this.type;
    const hullLook = (aircraft(type) || isTitanType(type)) && this.isDriver;
    if (hullLook) { this.yaw = wrap(finite(row.yaw)); this.pitch = finite(row.pitch); return; }
    const mountId = this.seat?.mounts?.[0];
    const aim = mountId && Array.isArray(row.mounts) ? this._mountAim(mountId) : null;
    if (aim) {
      this.yaw = aim.yaw;
      // Only seed once. A truck parked on a slope can legitimately aim below the flat-ground limit.
      this.pitch = this.launcher && aim.pitch < this.indirect.minPitch ? this.indirect.restPitch : aim.pitch;
      return;
    }
    if (type === 'tank' && Number.isFinite(row.turretYaw) && this.isDriver) { this.yaw = row.turretYaw; this.pitch = finite(row.turretPitch); return; }
    this.yaw = wrap(finite(row.yaw)); this.pitch = 0;
  }

  _mountAim(mountId) {
    const index = vehicleMountOrder(this.type).indexOf(`${this.seatId}:${mountId}`);
    const state = index >= 0 ? this.vehicle.mounts?.[index] : null;
    return Array.isArray(state) && Number.isFinite(state[0]) ? { yaw: state[0], pitch: finite(state[1]) } : null;
  }

  /** T tap: exit when seated, else enter the nearest hull's first free seat. */
  queueInteract() {
    if (!this.enabled) return false;
    if (this.vehicle) return this._queue({ type: 'exit' });
    if (this.nearest) return this._queue({ type: 'enter', vehicleId: this.nearest.id });
    return false;
  }

  /** F1..F5: switch to that seat (free or bot-held), or enter the nearby hull straight into it. */
  requestSeat(index) {
    if (!this.enabled) return false;
    const row = this.vehicle || this.nearest;
    if (!row) return false;
    const seat = vehicleSeats(row.type ?? row.kind)[index];
    if (!seat) return false;
    if (this.vehicle) {
      if (seat.id === this.seatId || !seatTakeable(row, seat.id)) return false;
      return this._queue({ type: 'seat', seatId: seat.id });
    }
    if (!seatTakeable(row, seat.id)) return false;
    return this._queue({ type: 'enter', vehicleId: row.id, seatId: seat.id });
  }

  /** X: flares or smoke, for the hull's driving seat when the type carries one. */
  queueCountermeasure() {
    if (!this.vehicle || !this.isDriver || !COUNTERMEASURES[this.type]) return false;
    return this._queue({ type: 'cm' });
  }

  /** Slot keys: select one weapon of a multi-weapon seat by index (the jet's cannon, missiles or bombs, in the air too). */
  queueWeapon(index) {
    const selected = this.selectedWeapon();
    if (!selected || selected.count < 2 || !(index >= 0 && index < selected.count) || index === selected.index) return false;
    return this._queue({ type: 'weapon', index });
  }

  /** Q / touch WEAPON: next weapon of a multi-weapon seat (tank AP/HE/coax, jet cannon/missiles/bombs). */
  queueWeaponNext() {
    const selected = this.selectedWeapon();
    if (!selected || selected.count < 2) return false;
    return this._queue({ type: 'weapon', index: (selected.index + 1) % selected.count });
  }

  consumeAction() { return this._actions.shift() || null; }

  /**
   * V / pad D-pad down: the seat's next camera view (chase, action, cockpit,
   * flyby, ...), remembered per hull type and seat. Returns the new view.
   */
  cycleView() {
    if (!this.vehicle || !this.seatId || !this.enabled || this.inputBlocked()) return null;
    const next = this.view.cycleView(this.type, this.seatId);
    // The jeep driver's head starts facing the bonnet.
    if (this.view.hullLook) { this.yaw = wrap(finite(this.vehicle.yaw)); this.pitch = 0; }
    this._rideYaw = NaN;
    return next;
  }

  /** The seat's current camera view state for the HUD ({ view, label, views, changedAt }) or null. */
  viewState() { return this.active ? this.view.viewState() : null; }

  /** Preserve a quick tap between vehicle input packets. A menu, seat or mode change drops it. */
  launcherTrigger(tapped, held, enabled, canWatch = false) {
    // Holding after a cluster's bonus window zooms the existing view. Never
    // carry that hold into a replenished rack or a switch back to HE.
    const live = enabled && this.launcher && !this.inputBlocked() && !this.freeLook;
    this._watchHeld = !!held && (this._watchHeld || (live && canWatch));
    this._watchAt = this._watchHeld && live && canWatch ? this._watchAt ?? this.now() : null;
    if (!live || canWatch || this._watchHeld) {
      this._launcherTap = false;
      return false;
    }
    this._launcherTap ||= tapped;
    return held || this._launcherTap;
  }

  clearLauncherTap() { this._launcherTap = false; }

  get watchingCluster() { return this.launcher && this._watchAt != null && this.now() - this._watchAt >= 120; }

  controls(keys = {}, look = null, fire = false, dt = 1 / 60) {
    if (!this.active) return null;
    keys = keys && typeof keys === 'object' ? keys : {};
    const type = this.type, flying = aircraft(type);
    const dx = finite(look?.dx), dy = finite(look?.dy);
    const wantsFire = this.canFire && !!fire && !this.freeLook;
    const indirect = this.isDriver ? null : this.indirect;
    if (indirect) {
      // Mortar and rocket pod: mouse X traverses, mouse forward lowers the tube toward
      // 45 degrees (farther), back raises it (nearer), at a reduced look rate for fine laying.
      if (this.freeLook) this.view.addFreeLook(dx, dy);
      else {
        // A held sweep walks the next rockets across the map more slowly for fine control.
        const gain = this.launcher && (wantsFire || this.watchingCluster) ? 0.48 : 1;
        this.yaw = wrap(finite(this.yaw) - dx * gain);
        const pitch = finite(this.pitch, indirect.restPitch);
        const base = !this.launcher && pitch < indirect.minPitch ? indirect.restPitch : pitch;
        this.pitch = clamp(base + dy * indirect.lookScale * gain, indirect.minPitch, indirect.maxPitch);
        // On a slope the mount's limits tilt with the hull: hold the aim where the server's clamp will put the tube.
        this.pitch = clampMountAim(this.vehicle, indirect.mount, this.yaw, this.pitch).pitch;
      }
      return { yaw: this.yaw, pitch: this.pitch, wantFire: wantsFire };
    }
    if (!this.isDriver) {
      // Gunners aim their mount; passengers look around (and aim personal weapons).
      if (this.freeLook) this.view.addFreeLook(dx, dy);
      else {
        this.yaw = wrap(finite(this.yaw) - dx);
        this.pitch = clamp(finite(this.pitch) - dy, -1.1, seatLookMaxPitch(type, this.seat, 0.9));
      }
      return { yaw: this.yaw, pitch: this.pitch, wantFire: wantsFire };
    }
    const steerKey = Number(!!(keys.right ?? keys.r)) - Number(!!(keys.left ?? keys.l));
    const driveKey = Number(!!(keys.forward ?? keys.f)) - Number(!!(keys.back ?? keys.b));
    // Preserve signed analog stick travel for all drivable vehicles (gamepad/touch).
    const steer = clamp(finite(keys.vehicleSteer, steerKey), -1, 1);
    // Touch and keyboard recovery send the same normal controls as holding S + brake.
    if (this.falkeDock && (this.vehicle.id !== this.falkeDock || !isFalke(this.vehicle) || !nearKeep(this.vehicle) || this.vehicle.grounded !== false)) this.falkeDock = null;
    const drive = this.falkeDock ? -1 : clamp(finite(keys.vehicleThrottle, driveKey), -1, 1);
    if (isTitanType(type)) {
      // Walker (§3.6): throttle = forward/back, steer = strafe, yaw/pitch = aim; the hull
      // turns 1:1 with the aim on the server. Sprint and reload ride titanHold (titan-ui).
      this.yaw = wrap(finite(this.yaw) - dx);
      this.pitch = clamp(finite(this.pitch) - dy, WALKER_CONTROLS.pitch[0], WALKER_CONTROLS.pitch[1]);
      // The crosshair ray as last rendered (cockpit or chase camera): the server converges the arm gun on
      // what it hits. Free look keeps the gun's aim, so it sends none (the server uses the cockpit eye).
      const m = !this.freeLook && this.view?.seated ? this.camera?.matrixWorld?.elements : null;
      const titanSight = m && [m[12], m[13], m[14], -m[8], -m[9], -m[10]].every(Number.isFinite)
        ? [m[12], m[13], m[14], Math.atan2(m[8], m[10]), Math.asin(clamp(-m[9], -1, 1))] : undefined;
      this.walker = { fwd: drive, side: steer, aimYaw: this.yaw, aimPitch: this.pitch, sprint: !!keys.sprint, reload: !!keys.reload, titanSight };
      return { vehicleThrottle: drive, vehicleSteer: steer, vehicleBrake: 0, vehicleLift: 0, yaw: this.yaw, pitch: this.pitch, wantFire: wantsFire,
        ...(titanSight ? { titanSight } : {}) };
    }
    const plane = type === 'plane';
    const mouseFlight = flying && this.mouseFlight;
    const aimFlight = flying && this.aimFlight;
    const rotor = ROTORCRAFT.has(type);
    const padActive = flying && !!keys.flightPadLook;
    // Jet: Space pulls full nose-up, Shift triggers afterburner (never nose-down!),
    // Ctrl / pad LT holds airbrake, touch DOWN button pitches nose-down.
    // Rotors keep Space/Shift as collective up/down.
    const up = !!(keys.flightUp || keys.jump);
    const down = plane ? !!keys.flightPitchDown : !!(keys.flightDown ?? keys.sprint);
    const boost = plane && !!(keys.flightBoost || keys.sprint);
    // Mouse-stick helicopters put the collective on W/S as well as Space/Shift.
    const keyLift = Number(up) - Number(down) + (mouseFlight && rotor ? drive : 0);
    const lift = Number.isFinite(keys.vehicleLift) ? clamp(keys.vehicleLift, -1, 1) : clamp(keyLift, -1, 1);
    const brake = Number(flying ? !!(this.falkeDock || keys.flightBrake || keys.brake || keys.crouch || (plane && keys.flightPadBrake)) : !!(keys.jump || keys.brake));
    const keyRudder = Number(!!(keys.flightYawRight ?? keys.leanRight)) - Number(!!(keys.flightYawLeft ?? keys.leanLeft));
    const padRudder = plane && padActive ? flightAxis(keys.flightPadRudder, { deadzone: 0.02, expo: 1.3 }) : 0;
    const rudder = keyRudder !== 0 ? keyRudder : padRudder;
    const steerRoll = plane && padActive ? 0 : steer;
    let flightControls = {};
    if (aimFlight) {
      // Mouse aim: the mouse moves the world aim (the camera looks along it);
      // the input yaw/pitch carry it and the server's instructor flies the
      // nose toward it. Q/E apply crisp rudder yaw and slave the aim; A/D roll
      // override and Space pull-up slave the aim smoothly so releasing never snaps back.
      const frameStep = clamp(Number.isFinite(dt) && dt > 0 ? dt : 1 / 60, 0, LOOK_STEP_MAX);
      const hullYaw = wrap(finite(this.vehicle.yaw)), hullPitch = finite(this.vehicle.pitch);
      const [low, high] = rotor ? MOUSE_AIM.rotorPitch : MOUSE_AIM.pitch;
      if (!this._aim) this._aim = { yaw: hullYaw, pitch: rotor ? 0 : clamp(hullPitch, low, high) };
      const opticScale = this.opticHeld ? 1 / this._opticFactor() : 1;
      const gain = this.flight.sensitivity * opticScale, invert = this.flight.invertY ? -1 : 1;
      if (this.freeLook) this.view.addFreeLook(dx, dy);
      else if (plane && this.view.firstPerson && Math.abs(finite(this.vehicle.roll)) > 1e-4) {
        // 1P cockpit rolls with the airframe: rotate screen-space mouse deltas
        // by the cockpit roll so moving the mouse up/right moves on-screen up/right.
        const roll = finite(this.vehicle.roll), cr = Math.cos(roll), sr = Math.sin(roll);
        const screenRight = dx * gain, screenUp = -dy * gain * invert;
        const worldRight = screenRight * cr - screenUp * sr;
        const worldUp = screenRight * sr + screenUp * cr;
        this._aim.yaw = wrap(this._aim.yaw - worldRight);
        this._aim.pitch = clamp(this._aim.pitch + worldUp, low, high);
      } else {
        this._aim.yaw = wrap(this._aim.yaw - dx * gain);
        this._aim.pitch = clamp(this._aim.pitch - dy * gain * invert, low, high);
      }
      const overrideRoll = plane && Math.abs(steerRoll) > 0.01;
      const overridePitch = plane && Math.abs(lift) > 0.01;
      const autopilot = plane && this.vehicle.autopilot === true;
      this._rollOverride = overrideRoll ? steerRoll : 0;
      if (plane) {
        const clampedHullPitch = clamp(hullPitch, low, high);
        if (this._wasAutopilot && !autopilot && Math.abs(wrap(this._aim.yaw - hullYaw)) > 0.5) {
          this._aim.yaw = hullYaw;
          this._aim.pitch = clampedHullPitch;
        } else if (autopilot && Math.hypot(dx, dy) < 1e-4) {
          const k = 1 - Math.exp(-frameStep * MOUSE_AIM.autopilotSlaveRate);
          this._aim.yaw = wrap(this._aim.yaw + wrap(hullYaw - this._aim.yaw) * k);
          this._aim.pitch = clamp(this._aim.pitch + (clampedHullPitch - this._aim.pitch) * k, low, high);
        }
        if (overrideRoll || overridePitch) {
          // Longwatch's fast coordinated turns need the sight on the nose
          // when the pilot lets go, even with a delayed hull snapshot.
          const k = isFalke(this.vehicle) ? 1 : 1 - Math.exp(-frameStep * MOUSE_AIM.overrideSlaveRate);
          if (overrideRoll) this._aim.yaw = wrap(this._aim.yaw + wrap(hullYaw - this._aim.yaw) * k);
          if (overridePitch) this._aim.pitch = clamp(this._aim.pitch + (clampedHullPitch - this._aim.pitch) * k, low, high);
        }
        this._wasAutopilot = autopilot;
      }
      if (rudder) this._aim.yaw = wrap(this._aim.yaw - rudder * MOUSE_AIM.nudge * frameStep);
      // The ground crew points the nose back down the launch lane. A
      // previous return bearing must never turn a second takeoff around.
      if (isFalke(this.vehicle)) {
        if (this.vehicle.grounded !== false || this.falkeDock || (brake && drive < -.5 && nearKeep(this.vehicle))) {
          this._aim.yaw = hullYaw;
          this._aim.pitch = 0;
        } else if (this._falkeLift && !overridePitch && Math.abs(dy) < .001) this._aim.pitch = 0;
        this._falkeLift = overridePitch;
      }
      this.yaw = this._aim.yaw; this.pitch = this._aim.pitch;
      // Rotors: W/S and A/D are the assisted cyclic (a tilt while held, the
      // auto-hover once released); the omitted yaw axis lets the nose follow
      // the aim yaw. Jet: no stick axes at all, so the server's attitude
      // instructor flies to the aim; A/D override bank, Q/E kick rudder.
      if (rotor) {
        flightControls = {
          vehiclePitchControl: Object.hasOwn(keys, 'vehiclePitchControl') ? flightAxis(keys.vehiclePitchControl) : 0,
          vehicleRollControl: Object.hasOwn(keys, 'vehicleRollControl') ? flightAxis(keys.vehicleRollControl) : steer,
        };
      } else if (plane) {
        flightControls = { vehicleRudder: rudder };
      }
    } else if (flying) {
      this._rollOverride = 0;
      this._wasAutopilot = false;
      this.yaw = wrap(finite(this.vehicle.yaw));
      this.pitch = finite(this.vehicle.pitch);
      // dt is the real frame time (main.js caps it at 0.25 s). The mouse stick
      // converts the pointer motion of that whole frame, so its gain and spring
      // stay frame-rate independent down to 4 fps. Pad look is generated per
      // 0.05 s-capped simulation step, so the legacy pointer share keeps that cap.
      const frameStep = Number.isFinite(dt) && dt > 0 ? dt : 1 / 60;
      const step = clamp(frameStep, 1 / 240, 0.05);
      // Mouse flight reads only the pointer share; pad and touch look (the rest)
      // keep their direct/smoothed stick mapping below.
      const mouseDx = mouseFlight ? finite(look?.mouseDx) : 0, mouseDy = mouseFlight ? finite(look?.mouseDy) : 0;
      const opticScale = this.opticHeld ? 1 / this._opticFactor() : 1;
      const gain = this.flight.sensitivity * opticScale, invert = this.flight.invertY ? -1 : 1;
      // Free look turns the camera and leaves the virtual sticks centred.
      if (this.freeLook) {
        this.view.addFreeLook(dx, dy);
        this._stick.x = this._stick.y = 0;
        this._touchStick.x = this._touchStick.y = 0;
      } else if (mouseFlight) stepMouseFlightStick(this._stick, { dx: mouseDx, dy: mouseDy }, frameStep,
        opticScale < 1 ? { ...this.flight, sensitivity: gain } : this.flight);
      const axisOpts = plane ? undefined : { deadzone: 0.02, expo: 1 };
      let pointerPitch = 0, pointerRoll = 0;
      if (!this.freeLook) {
        if (padActive) {
          // Gamepad right stick (already deadzoned + expo-curved in GamepadInput).
          pointerRoll = clamp(finite(keys.flightPadLook.x) * gain, -1, 1);
          pointerPitch = clamp(-finite(keys.flightPadLook.y) * gain * invert, -1, 1);
        } else if (keys.flightTouch) {
          stepVirtualStick(this._touchStick, { dx: dx - mouseDx, dy: dy - mouseDy }, frameStep, this.flight, TOUCH_FLIGHT_STICK);
          pointerRoll = flightAxis(this._touchStick.x, axisOpts);
          pointerPitch = flightAxis(this._touchStick.y, axisOpts);
        } else {
          pointerPitch = flightAxis((-(dy - mouseDy) * gain * invert) / (step * FLIGHT_LOOK_RATE), axisOpts);
          pointerRoll = flightAxis(((dx - mouseDx) * gain) / (step * FLIGHT_LOOK_RATE), axisOpts);
        }
      }
      let pitchAxis = pointerPitch, rollAxis = clamp(steerRoll + pointerRoll, -1, 1), yawAxis = rudder;
      if (mouseFlight) {
        const stickX = flightAxis(this._stick.x, axisOpts), stickY = flightAxis(this._stick.y, axisOpts);
        pitchAxis = clamp(stickY + pointerPitch, -1, 1);
        // Jet: mouse X + A/D roll the airframe, Q/E drive rudder.
        // Helicopters: mouse X is the pedals and A/D bank (strafe).
        if (rotor) yawAxis = clamp(stickX + rudder, -1, 1);
        else { rollAxis = clamp(stickX + steerRoll + pointerRoll, -1, 1); yawAxis = rudder; }
      }
      // All axes, including explicit neutral, distinguish human stick control
      // from the absolute world-attitude requests used by aircraft bots.
      const explicitAxis = value => flightAxis(value, { deadzone: 0.02, expo: 1 });
      const resolvedPitch = Object.hasOwn(keys, 'vehiclePitchControl') ? explicitAxis(keys.vehiclePitchControl) : pitchAxis;
      const resolvedRoll = Object.hasOwn(keys, 'vehicleRollControl') ? explicitAxis(keys.vehicleRollControl) : rollAxis;
      const resolvedYaw = Object.hasOwn(keys, 'vehicleYawControl') ? explicitAxis(keys.vehicleYawControl) : yawAxis;
      flightControls = {
        vehiclePitchControl: resolvedPitch,
        vehicleRollControl: resolvedRoll,
        vehicleYawControl: resolvedYaw,
        ...(plane ? { vehicleRudder: resolvedYaw } : {}),
      };
      // A mouse-flown helicopter keeps the attitude the pilot set instead of
      // levelling itself whenever the springing stick returns to centre.
      if (mouseFlight && rotor) flightControls.vehicleAttitudeHold = true;
    } else {
      this._rollOverride = 0;
      this._wasAutopilot = false;
      // In the jeep's first-person view the look rides the hull: it turns with
      // the jeep and the mouse turns the head relative to it.
      const ride = this.view.hullLook && !this.soloSalvage;
      const hullYaw = wrap(finite(this.vehicle.yaw));
      if (ride && Number.isFinite(this._rideYaw)) this.yaw = wrap(finite(this.yaw) + wrap(hullYaw - this._rideYaw));
      this._rideYaw = ride ? hullYaw : NaN;
      if (this.freeLook) this.view.addFreeLook(dx, dy);
      else {
        this.yaw = wrap(finite(this.yaw) - dx);
        this.pitch = clamp(finite(this.pitch) - dy, -0.35, seatLookMaxPitch(type, this.seat, 0.65, { turretOnly: true }));
      }
      if (ride) this.yaw = wrap(hullYaw + clamp(wrap(this.yaw - hullYaw), -VEHICLE_CAMERA.driverHeadYaw, VEHICLE_CAMERA.driverHeadYaw));
    }
    this._boostHeld = boost;
    this._brakeHeld = plane && brake > 0;
    this._firingHeld = wantsFire;
    this._flightCmd.pitch = plane ? clamp(finite(flightControls.vehiclePitchControl, 0) + lift, -1, 1) : 0;
    this._flightCmd.roll = plane ? clamp(finite(flightControls.vehicleRollControl, steerRoll), -1, 1) : 0;
    this._flightCmd.rudder = plane ? rudder : 0;
    if (type === 'tank') {
      const input = this.driveInput ??= {};
      input.throttle = drive;
      input.steer = steer;
      input.brake = brake;
    }
    // The gunship pilot's crosshair ray (camera eye and aim): the server lays his guns on the point under it.
    const eye = type === 'gunship' && aimFlight && !this.freeLook && this.view?.seated ? this.camera?.matrixWorld?.elements : null;
    const titanSight = eye && [eye[12], eye[13], eye[14]].every(Number.isFinite) ? [eye[12], eye[13], eye[14], this.yaw, this.pitch] : null;
    return { ...(titanSight ? { titanSight } : {}), vehicleThrottle: mouseFlight && rotor ? 0 : drive,
      // A mouse-aim rotor banks through its roll axis (steer would be ignored).
      vehicleSteer: aimFlight && rotor ? 0 : steerRoll,
      vehicleBrake: brake,
      vehicleLift: flying ? lift : 0,
      ...(plane ? { vehicleBoost: boost } : {}),
      ...flightControls, yaw: this.yaw, pitch: this.pitch, wantFire: wantsFire };
  }

  /**
   * Mortar RMB: lay the tube on the spotted enemy (`mortarTargets()`) nearest
   * the aimed flat impact, within MORTAR_RULES.snapRadius m, with the shared
   * arc solve (mortarAim). Returns the snap { target, at } or null.
   */
  snapMortar() {
    const rules = this.indirect;
    if (!rules) return null;
    const impact = this.view.mortarImpact;
    let targets = [];
    try {
      targets = typeof this.mortarTargets === 'function' ? this.mortarTargets() || []
        : mortarSnapTargets({ players: this.players, vehicles: this.rows, team: this.self?.team ?? null });
    } catch (_) { targets = []; }
    if (!impact) return null;
    const nearest = (points, radius) => {
      let best = null;
      for (const target of points) {
        if (!Array.isArray(target) || target.length !== 3 || !target.every(Number.isFinite)) continue;
        const distance = Math.hypot(target[0] - impact[0], target[2] - impact[2]);
        if (distance > radius || (this.launcher && artilleryTargetRefusal(this.conquestMeta, target[0], target[2]))) continue;
        const aim = mortarAim(this.vehicle, VEHICLE_DEFS[rules.type].mounts[rules.mount], target, rules);
        if (!Number.isFinite(aim?.pitch)) continue;
        best = { target, aim }; radius = distance;
      }
      return best;
    };
    let best = nearest(targets, rules.snapRadius);
    // With no scout marks, the truck can still snap to a public capture point.
    if (!best && this.launcher && this.conquestMeta?.flags) {
      const points = this.conquestMeta.flags.map(f => [f.x, finite(f.y, this.vehicle.y), f.z]);
      best = nearest(points, rules.flagSnapRadius);
    }
    return best ? this.aimIndirect(best.target, best.aim) : null;
  }

  /** Both the tactical map and the snap button move the local aim. Neither requests a shot. */
  aimIndirect(target, aim) {
    const rules = this.indirect;
    if (!rules || !Number.isFinite(aim?.yaw) || !Number.isFinite(aim?.pitch)) return null;
    const laid = clampMountAim(this.vehicle, rules.mount, aim.yaw, aim.pitch);
    this.yaw = laid.yaw;
    this.pitch = laid.pitch;
    this._launcherTap = false;
    this.mortarSnap = { target: [...target], at: this.now() };
    return this.mortarSnap;
  }

  /** Pose the camera for the current seat (renderVehicle = the presented hull row). */
  updateCamera(dt = 0, renderVehicle = null) {
    if (!this.active || !this.camera) return false;
    if (renderVehicle?.id != null && String(renderVehicle.id) !== String(this.vehicle.id)) renderVehicle = null;
    const row = renderVehicle ? { ...this.vehicle, ...renderVehicle } : this.vehicle;
    // The hull as drawn this frame: the HUD's tank hull indicator turns with it.
    this.renderRow = renderVehicle ?? null;
    const posed = this.view.update(dt, { row, seatId: this.seatId, aimYaw: this.yaw, aimPitch: this.pitch,
      freeLook: this.freeLook, optic: this.opticHeld, clusterZoom: this.watchingCluster, flightAim: this.flightAim ?? null,
      flightInput: this.type === 'plane' && this.isDriver ? {
        boost: this._boostHeld, brake: this._brakeHeld, firing: this._firingHeld,
        pitch: this._flightCmd.pitch, roll: this._flightCmd.roll, rudder: this._flightCmd.rudder,
      } : null });
    this._seeded = true;
    return posed;
  }

  /** Chase focus of the last camera pose (tests and HUD projections). */
  get _focus() { return this.view.focus; }

  reset() { this.falkeDock = this.sortieGun = null; this.sync({ enabled: false }); this._seeded = false; this.view.end(); }

  dispose() {
    this.eventTarget?.removeEventListener('keydown', this._key, true);
    this.eventTarget?.removeEventListener('keyup', this._keyUp, true);
    this.eventTarget?.removeEventListener('mousedown', this._mouseDown, true);
    this.eventTarget?.removeEventListener('mouseup', this._mouseUp, true);
    this.eventTarget?.removeEventListener('blur', this._blur);
    this._opticListeners.clear();
    this.reset();
  }
}
