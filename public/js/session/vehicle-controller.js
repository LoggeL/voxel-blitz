import { CONQUEST_RULES, COUNTERMEASURES, seatWeaponList, vehicleMountOrder } from '../../../shared/conquest-contract.js';
import { vehicleEnterDistance } from '../../../shared/vehicles.js';
import { vehicleSeats, vehicleSeatDefinition, vehicleSeatOccupantId, vehicleHasFreeSeat, vehicleBoardable } from '../../../shared/vehicle-seats.js';
import { isBotId } from '../../../shared/conquest.js';
import { isTypingTarget, matchesBinding } from '../keybindings.js';
import { VehicleCamera, VEHICLE_CAMERA } from './vehicle-camera.js';
import { isTitanType } from '../../../shared/titan-contract.js';
import { mortarAim, mortarSnapTargets } from '../../../shared/mortar-rules.js';
import { indirectFireRules } from '../../../shared/artillery-rules.js';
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
const AIRCRAFT = new Set(['helicopter', 'transport', 'plane']);
const aircraft = type => AIRCRAFT.has(type);
const ROTORCRAFT = new Set(['helicopter', 'transport']);
// Look deltas arrive in radians per frame. Treat pointer motion as a spring-
// centred flight stick, preserving device sensitivity without accumulating aim.
const FLIGHT_LOOK_RATE = 2;
const FLIGHT_DEADZONE = 0.015;
const flightAxis = value => {
  const axis = clamp(finite(value), -1, 1), magnitude = Math.abs(axis);
  return magnitude <= FLIGHT_DEADZONE ? 0 : Math.sign(axis) * (magnitude - FLIGHT_DEADZONE) / (1 - FLIGHT_DEADZONE);
};

/**
 * Battlefield-style mouse flight (the desktop default). Mouse motion deflects a
 * virtual stick that springs back to centre: steady motion of `rate` rad/s of
 * look (at flight sensitivity 1) holds full deflection, and the stick relaxes
 * with a 1/`spring` s time constant once the mouse stops. The stick is a rate
 * command, so the total attitude change follows mouse travel. Jet: Y pitch,
 * X roll. Helicopters: Y pitch, X yaw.
 */
export const MOUSE_FLIGHT = Object.freeze({ rate: FLIGHT_LOOK_RATE, spring: 8 });
/** Longest frame a look delta is converted over (main.js caps frame time at 0.25 s). */
const LOOK_STEP_MAX = 0.25;
const DEFAULT_FLIGHT_OPTIONS = Object.freeze({ mode: 'keyboard', mouse: false, aim: false, sensitivity: 1, invertY: false });
/**
 * Mouse aim (War Thunder-style instructor, the desktop default). The mouse
 * moves a free world aim direction that the chase camera looks along; the
 * pilot's input yaw/pitch carry it and the server flies the nose toward it
 * (jet: bank-to-turn instructor in shared/vehicle-handling/plane.js; rotors:
 * the nose follows the aim yaw, W/S/A/D tilt the disk, released = hover).
 * pitch: aim pitch limits (jet / rotor, the rotor's only moves the camera);
 * nudge: rad/s Q/E turn the aim.
 */
export const MOUSE_AIM = Object.freeze({ pitch: Object.freeze([-1.3, 1.3]), rotorPitch: Object.freeze([-1.1, 0.8]), nudge: 0.9 });

/**
 * Advance a mouse-flight stick `{x, y}` (x: right, y: nose up, each -1..1) by one
 * frame of pointer motion in look radians (Input.consumeDelta's mouseDx/mouseDy).
 * Exact first-order spring over the frame, so a steady mouse speed gives the same
 * deflection at any frame rate. Mutates and returns `stick`.
 */
export function stepMouseFlightStick(stick, { dx = 0, dy = 0 } = {}, dt = 1 / 60, options = DEFAULT_FLIGHT_OPTIONS) {
  // dt must be the real frame time the pointer delta covers (main.js passes
  // its 0.25 s-capped frame time); a shorter step would scale the gain up.
  const step = clamp(Number.isFinite(dt) && dt > 0 ? dt : 1 / 60, 1 / 240, LOOK_STEP_MAX);
  const gain = clamp(finite(options?.sensitivity, 1), 0.05, 10) / (MOUSE_FLIGHT.rate * step);
  const decay = Math.exp(-MOUSE_FLIGHT.spring * step);
  const invert = options?.invertY ? -1 : 1;
  // Pointer down (dy > 0) is look down, so it lowers the nose unless inverted.
  const targetX = clamp(finite(dx) * gain, -1e3, 1e3), targetY = clamp(-finite(dy) * gain * invert, -1e3, 1e3);
  stick.x = clamp(targetX + (finite(stick.x) - targetX) * decay, -1, 1);
  stick.y = clamp(targetY + (finite(stick.y) - targetY) * decay, -1, 1);
  return stick;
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
    cameraShake = null, getBaseFov = null, now = nowMs, inputBlocked = () => false } = {}) {
    this.camera = camera; this.raycast = raycast || (() => null); this.eventTarget = eventTarget;
    this.inputBlocked = inputBlocked;
    this.onPresent = onPresent; this.enabled = false; this.self = null; this.rows = [];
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
    /** Mouse-aim pilot's world aim { yaw, pitch } (null until seated in aim mode). */
    this._aim = null;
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
    this.players = [];
    this._mouseUp = event => { if (event.button === 2) this._setOptic(false); };
    this._blur = () => {
      this.freeLook = false;
      this.driveInput = null;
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
  /** True when this seat flies with the mouse-stick layout this frame. */
  get mouseFlight() { return !!this.flight.mouse && this.isDriver && aircraft(this.type); }
  /** True when this seat flies with mouse aim (the instructor) this frame. */
  get aimFlight() { return !!this.flight.aim && this.isDriver && aircraft(this.type); }
  /** The mouse-aim pilot's world aim { yaw, pitch } for the camera and HUD, else null. */
  get flightAim() { return this.aimFlight && this._aim ? { yaw: this._aim.yaw, pitch: this._aim.pitch } : null; }
  /** Current mouse-flight stick deflection (x right, y nose up), for HUD and tests. */
  get stick() { return { x: this._stick.x, y: this._stick.y }; }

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
  get canFire() { return !!this.vehicle && (!!this.seat?.weapons || !!this.seat?.personalWeapons); }
  /** True when the seat's own mounts fire (not a passenger's personal weapon). */
  get mountedFire() { return !!this.vehicle && !!this.seat?.weapons; }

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
      this._blur();
      this.renderRow = null;
      this._stick.x = this._stick.y = 0;
      this._aim = null;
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
    if (aim) { this.yaw = aim.yaw; this.pitch = aim.pitch; return; }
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
        this.yaw = wrap(finite(this.yaw) - dx);
        const pitch = finite(this.pitch, indirect.restPitch);
        this.pitch = clamp((pitch < indirect.minPitch ? indirect.restPitch : pitch) + dy * indirect.lookScale, indirect.minPitch, indirect.maxPitch);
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
    // Preserve the stick's travel rather than mapping a tiny course
    // correction to a full turn. The server still owns all drive physics.
    const steer = type === 'tank' ? clamp(finite(keys.vehicleSteer, steerKey), -1, 1) : steerKey;
    const drive = type === 'tank' ? clamp(finite(keys.vehicleThrottle, driveKey), -1, 1) : driveKey;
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
    const mouseFlight = flying && this.mouseFlight;
    const aimFlight = flying && this.aimFlight;
    const rotor = ROTORCRAFT.has(type);
    let flightControls = {};
    if (aimFlight) {
      // Mouse aim: the mouse moves the world aim (the camera looks along it);
      // the input yaw/pitch carry it and the server's instructor flies the
      // nose toward it. Q/E nudge the aim; free look (C) leaves it in place.
      const frameStep = clamp(Number.isFinite(dt) && dt > 0 ? dt : 1 / 60, 0, LOOK_STEP_MAX);
      if (!this._aim) this._aim = { yaw: wrap(finite(this.vehicle.yaw)), pitch: rotor ? 0 : finite(this.vehicle.pitch) };
      const gain = this.flight.sensitivity, invert = this.flight.invertY ? -1 : 1;
      const [low, high] = rotor ? MOUSE_AIM.rotorPitch : MOUSE_AIM.pitch;
      if (this.freeLook) this.view.addFreeLook(dx, dy);
      else {
        this._aim.yaw = wrap(this._aim.yaw - dx * gain);
        this._aim.pitch = clamp(this._aim.pitch - dy * gain * invert, low, high);
      }
      const rudder = Number(!!(keys.flightYawRight ?? keys.leanRight)) - Number(!!(keys.flightYawLeft ?? keys.leanLeft));
      if (rudder) this._aim.yaw = wrap(this._aim.yaw - rudder * MOUSE_AIM.nudge * frameStep);
      this.yaw = this._aim.yaw; this.pitch = this._aim.pitch;
      // Rotors: W/S and A/D are the assisted cyclic (a tilt while held, the
      // auto-hover once released); the omitted yaw axis lets the nose follow
      // the aim yaw. Jet: no stick axes at all, so the server's attitude
      // instructor flies to the aim; A/D (steer) override its bank.
      if (rotor) {
        flightControls = {
          vehiclePitchControl: Object.hasOwn(keys, 'vehiclePitchControl') ? flightAxis(keys.vehiclePitchControl) : 0,
          vehicleRollControl: Object.hasOwn(keys, 'vehicleRollControl') ? flightAxis(keys.vehicleRollControl) : steer,
        };
      }
    } else if (flying) {
      this.yaw = wrap(finite(this.vehicle.yaw));
      this.pitch = finite(this.vehicle.pitch);
      // dt is the real frame time (main.js caps it at 0.25 s). The mouse stick
      // converts the pointer motion of that whole frame, so its gain and spring
      // stay frame-rate independent down to 4 fps. Pad look is generated per
      // 0.05 s-capped simulation step, so the legacy pointer share keeps that cap.
      const frameStep = Number.isFinite(dt) && dt > 0 ? dt : 1 / 60;
      const step = clamp(frameStep, 1 / 240, 0.05);
      // Mouse flight reads only the pointer share; pad and touch look (the rest)
      // keep their direct stick mapping below.
      const mouseDx = mouseFlight ? finite(look?.mouseDx) : 0, mouseDy = mouseFlight ? finite(look?.mouseDy) : 0;
      // Free look turns the camera and leaves the stick centred.
      if (this.freeLook) {
        this.view.addFreeLook(dx, dy);
        this._stick.x = this._stick.y = 0;
      } else if (mouseFlight) stepMouseFlightStick(this._stick, { dx: mouseDx, dy: mouseDy }, frameStep, this.flight);
      const pointerPitch = this.freeLook ? 0 : flightAxis(-(dy - mouseDy) / (step * FLIGHT_LOOK_RATE));
      const pointerRoll = this.freeLook ? 0 : flightAxis((dx - mouseDx) / (step * FLIGHT_LOOK_RATE));
      const rudder = Number(!!(keys.flightYawRight ?? keys.leanRight)) - Number(!!(keys.flightYawLeft ?? keys.leanLeft));
      let pitchAxis = pointerPitch, rollAxis = clamp(steer + pointerRoll, -1, 1), yawAxis = rudder;
      if (mouseFlight) {
        const stickX = flightAxis(this._stick.x), stickY = flightAxis(this._stick.y);
        pitchAxis = clamp(stickY + pointerPitch, -1, 1);
        // Jet: mouse X is the aileron and A/D join Q/E on the rudder.
        // Helicopters: mouse X is the pedals and A/D bank (strafe).
        if (rotor) yawAxis = clamp(stickX + rudder, -1, 1);
        else { rollAxis = clamp(stickX + pointerRoll, -1, 1); yawAxis = clamp(steer + rudder, -1, 1); }
      }
      // All axes, including explicit neutral, distinguish human stick control
      // from the absolute world-attitude requests used by aircraft bots.
      flightControls = {
        vehiclePitchControl: Object.hasOwn(keys, 'vehiclePitchControl') ? flightAxis(keys.vehiclePitchControl) : pitchAxis,
        vehicleRollControl: Object.hasOwn(keys, 'vehicleRollControl') ? flightAxis(keys.vehicleRollControl) : rollAxis,
        vehicleYawControl: Object.hasOwn(keys, 'vehicleYawControl') ? flightAxis(keys.vehicleYawControl) : yawAxis,
      };
      // A mouse-flown helicopter keeps the attitude the pilot set instead of
      // levelling itself whenever the springing stick returns to centre.
      if (mouseFlight && rotor) flightControls.vehicleAttitudeHold = true;
    } else {
      // In the jeep's first-person view the look rides the hull: it turns with
      // the jeep and the mouse turns the head relative to it.
      const ride = this.view.hullLook;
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
    // Space/Shift are flight inputs only while seated in an aircraft. Mobile
    // lift holds are separate from the stick's infantry auto-sprint state.
    const up = !!(keys.flightUp || keys.jump);
    const down = !!(keys.flightDown ?? keys.sprint);
    // Mouse-stick helicopters put the collective on W/S as well as Space/Shift.
    const keyLift = Number(up) - Number(down) + (mouseFlight && rotor ? drive : 0);
    const lift = Number.isFinite(keys.vehicleLift) ? clamp(keys.vehicleLift, -1, 1) : clamp(keyLift, -1, 1);
    const brake = Number(flying ? !!(keys.flightBrake || keys.brake || keys.crouch) : !!(keys.jump || keys.brake));
    if (type === 'tank') {
      const input = this.driveInput ??= {};
      input.throttle = drive;
      input.steer = steer;
      input.brake = brake;
    }
    return { vehicleThrottle: mouseFlight && rotor ? 0 : drive,
      // A mouse-aim rotor banks through its roll axis (steer would be ignored).
      vehicleSteer: aimFlight && rotor ? 0 : steer,
      vehicleBrake: brake,
      vehicleLift: flying ? lift : 0,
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
    if (!impact || !targets.length) return null;
    let best = null, bestDistance = rules.snapRadius;
    for (const target of targets) {
      if (!Array.isArray(target) || !target.every(Number.isFinite)) continue;
      const distance = Math.hypot(target[0] - impact[0], target[2] - impact[2]);
      if (distance > bestDistance) continue;
      const aim = mortarAim(this.vehicle, VEHICLE_DEFS[rules.type].mounts[rules.mount], target, rules);
      if (!Number.isFinite(aim?.pitch)) continue;
      best = { target, aim }; bestDistance = distance;
    }
    if (!best) return null;
    this.yaw = wrap(best.aim.yaw); this.pitch = clampMountAim(this.vehicle, rules.mount, this.yaw, best.aim.pitch).pitch;
    this.mortarSnap = { target: [...best.target], at: this.now() };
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
      freeLook: this.freeLook, optic: this.opticHeld, flightAim: this.flightAim ?? null });
    this._seeded = true;
    return posed;
  }

  /** Chase focus of the last camera pose (tests and HUD projections). */
  get _focus() { return this.view.focus; }

  reset() { this.sync({ enabled: false }); this._seeded = false; this.view.end(); }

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
