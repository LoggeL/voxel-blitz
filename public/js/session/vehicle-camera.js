// Per-seat vehicle cameras. Each seat's profile comes from shared/vehicle-defs.js
// (seat.camera: mode, distance, height, optic, views, eye):
//   chase    drivers and pilots: a wall-safe chase camera behind the look yaw
//            (ground) or the presented hull (aircraft); aircraft look at the
//            boresight point of their primary fixed mount, so the screen
//            centre is where the guns converge. The chase horizon stays level.
//   action   a closer, lower chase for drivers and pilots.
//   cockpit  first person from the seat's eye (VehicleView hides the own
//            head). Drivers and pilots look out along the hull and roll with
//            it; the jeep driver's mouse turns the head within limits, a
//            pilot's head turns with free look (C). Gunners and passengers
//            look along their aim. The tank driver's eye is at the turret
//            hatch and follows the gun aim. Aircraft keep the boresight.
//   flyby    aircraft only: a fixed point ahead of the flight path that the
//            aircraft zooms past, then a new point further on.
//   driver   the tank driver's periscope: the seat's `periscope` eye at the
//            front of the hull, looking along the hull and riding its pitch
//            and roll. The turret turns on its own; the mouse still aims the
//            gun and the HUD projects the shell marker where it points. Free
//            look (C) turns the head.
//   mount    exposed gunners (pintle, RWS, door guns): over the gun's shoulder.
//   gimbal   the attack helicopter's chin gunner: a stabilised sensor sight in
//            the chin turret (the seat's default view). The local hull is
//            hidden while it is up, so no barrel or nose fills the screen.
//   passenger  an orbit around the seat hip with free look.
//   mortar   the Support mortar's operator: raised behind the tube along its
//            azimuth, looking toward the flat-ground impact of the aimed
//            elevation (`mortarImpact`; the HUD sight solves the real arc).
// Every seat starts in first person (cockpit; the chin gunner in its gimbal).
// V (vehicleView) cycles the seat's `views`; only a V press stores a choice,
// per hull type and seat, in localStorage (VEHICLE_VIEW_PREF_KEY).
// RMB optics zoom by the seat's `optic` factor (tank 3x through the gunner's
// sight, chin 4x, door guns 1.5x). A mount sight (chin gimbal, tank RMB
// sight) sits at the seat's `sight` offset in the gun frame. Speed widens the FOV by up to 8 degrees.
// Hold C for free look: the camera orbits while the weapon keeps its aim.
import * as THREE from '../vendor/three.module.js';
import { vehicleDef, mountPose, vehicleDirection, vehicleLocalPoint, turretLocal } from '../../../shared/vehicle-defs.js';
import { vehicleSeatPose } from '../../../shared/vehicles.js';
import { mortarFlatRange } from '../../../shared/mortar-rules.js';
import { indirectFireRules } from '../../../shared/artillery-rules.js';
import { clearCameraGround } from '../../../shared/raycast.js';
import { vehicleGeometryProfile } from '../vehicles/voxel-model/geometry-profile.js';
import { TankRide } from './tank-ride.js';

/** Camera tuning (presentation only). */
export const VEHICLE_CAMERA = Object.freeze({
  speedFov: 8,            // degrees added at cruise/top speed
  fovRate: 6,             // speed-FOV easing per second
  opticRate: 22,          // optic zoom easing per second (~0.15 s)
  follow: 8,              // helicopter hull follow rate
  jetFollow: 11,          // jet hull follow rate (crisper for high-agility rolls/pulls)
  freeLookReturn: 6,      // free-look spring back rate
  freeLookPitch: [-0.9, 1.35],
  boresightRange: 160,    // aircraft aim point distance
  clearance: 0.3,
  thinFill: 0.35,         // shaped cells filled less than this (rails, posts) do not stop a boom or sight line
  thinSkips: 16,          // at most this many of them per ray
  action: { distance: 0.62, height: 0.45, focus: 0.62 },  // action chase: share of the chase distance, height and focus height
  cockpitYaw: 2.5,        // head turn limit inside a cockpit (radians either side)
  cockpitPitch: [-0.9, 1.35],
  driverHeadYaw: 1.75,    // jeep driver: mouse head turn limit
  aimHeadYaw: 1.25,       // mouse-aim pilots: how far the head follows the aim
  aimHeadPitch: [-0.65, 1.0],
  aimOrbitLift: 0.14,     // mouse-aim chase: camera this far (rad) above the aim line
  jetOrbitLift: 0.17,     // stick/keyboard jet chase: camera this far (rad) above the nose line
  eyeLift: 0.74,          // default eye above the seat hip
  eyeForward: 0.1,        // default eye ahead of the seat hip
  flyby: { lead: 2.4, minLead: 30, maxLead: 170, side: 7, lift: 2.5, maxAge: 7, pass: 22, minFov: 14 },
  jet: Object.freeze({
    boostFov: 6.5,        // extra FOV degrees at full afterburner
    overspeedFov: 2.5,    // extra FOV degrees in high-speed dive past afterburnerSpeed
    brakeFov: 3.5,        // FOV tightening degrees when airbrake is deployed
    boomBoost: 2.1,       // chase boom pullback (m) on afterburner
    boomBrake: 1.7,       // chase boom tuck-in (m) on airbrake
    turnYawMax: 0.12,     // lateral turn-sweep orbit lead (rad) in banked turns
    aimBlendMax: 0.18,    // max total boom yaw lag/sweep in mouse-aim chase (rad)
    actionRollShare: 0.14,// bank-lean share in action view only (chase stays strictly 0)
    actionRollMax: 0.20,  // max action-view camera roll (rad)
    headSinkMax: 0.05,    // max 1P cockpit G-sink (m) — keeps >0.19 m clearance
    headSurgeMax: 0.04,   // max 1P cockpit AB/brake longitudinal head shift (m)
  }),
});

/**
 * Presentation-only jet camera dynamics (mirrors TankRide): afterburner boom
 * pullback, airbrake compression, banked turn sweep, action-view subtle bank
 * lean, 1P cockpit G-load head inertia, and aerodynamic/cannon/touchdown shake.
 * Zeroed cleanly when reducedMotion is active and neutral on a static rest frame.
 */
class JetRide {
  constructor() { this.reset(); }

  reset() {
    this.ready = false;
    this.id = null;
    this.fastSpeed = 0;
    this.slowSpeed = 0;
    this.wasGrounded = true;
    this.ab = 0;
    this.airbrake = 0;
    this.boomOffset = 0;
    this.turnYaw = 0;
    this.actionRoll = 0;
    this.headSink = 0;
    this.headSurge = 0;
  }

  update(row, dt, { flightInput = null, shake = null, reducedMotion = false } = {}) {
    const speed = Math.abs(finite(row.airspeed, finite(row.speed, Math.hypot(finite(row.vx), finite(row.vy), finite(row.vz)))));
    const grounded = row.grounded !== false;
    const roll = finite(row.roll);
    const gLoad = Number.isFinite(row.gLoad) ? row.gLoad : 1;
    const aoa = Math.abs(finite(row.aoa));
    const stalled = !grounded && row.stalled === true;
    const rawAb = clamp(Math.max(finite(row.ab), flightInput?.boost && !grounded ? 0.65 : 0), 0, 1);
    const rawBrake = clamp(Math.max(finite(row.airbrake), flightInput?.brake ? 0.75 : 0), 0, 1);
    const tune = VEHICLE_CAMERA.jet;

    if (!this.ready || row.id !== this.id) {
      this.reset();
      this.ready = true;
      this.id = row.id;
      this.fastSpeed = this.slowSpeed = speed;
      this.wasGrounded = grounded;
    }

    if (reducedMotion || dt <= 0) {
      this.ab = rawAb;
      this.airbrake = rawBrake;
      if (reducedMotion) {
        this.boomOffset = this.turnYaw = this.actionRoll = this.headSink = this.headSurge = 0;
      }
      this.wasGrounded = grounded;
      return;
    }

    const fast = 1 - Math.exp(-dt * 12);
    const med = 1 - Math.exp(-dt * 6);
    const slow = 1 - Math.exp(-dt * 3.8);
    this.fastSpeed += (speed - this.fastSpeed) * fast;
    this.slowSpeed += (speed - this.slowSpeed) * slow;
    this.ab += (rawAb - this.ab) * med;
    this.airbrake += (rawBrake - this.airbrake) * med;

    const accelTerm = !grounded ? clamp((this.fastSpeed - this.slowSpeed) / 14, -0.55, 0.75) : 0;
    const targetBoom = (!grounded ? this.ab * tune.boomBoost - this.airbrake * tune.boomBrake : 0) + accelTerm;
    this.boomOffset += (targetBoom - this.boomOffset) * med;

    // Centrifugal sweep: subtle horizontal boom shift into the turn arc so the
    // inside of the turn opens up while framing the banking airframe.
    const gFactor = 0.65 + clamp(gLoad - 1, 0, 5) * 0.14;
    const targetTurnYaw = !grounded ? clamp(Math.sin(roll) * 0.095 * gFactor, -tune.turnYawMax, tune.turnYawMax) : 0;
    this.turnYaw += (targetTurnYaw - this.turnYaw) * slow;

    const targetActionRoll = !grounded ? clamp(roll * tune.actionRollShare, -tune.actionRollMax, tune.actionRollMax) : 0;
    this.actionRoll += (targetActionRoll - this.actionRoll) * med;

    // 1P cockpit pilot head inertia: gentle seat compression under G, slight aft/fwd surge on AB/airbrake.
    const targetSink = !grounded ? -clamp((gLoad - 1) * 0.011, -0.015, tune.headSinkMax) : 0;
    const targetSurge = !grounded ? clamp(this.ab * tune.headSurgeMax - this.airbrake * 0.03 + accelTerm * 0.018, -0.035, tune.headSurgeMax) : 0;
    this.headSink += (targetSink - this.headSink) * med;
    this.headSurge += (targetSurge - this.headSurge) * med;

    // Tactile flight shake & aerodynamic buffet (respecting reducedMotion via early branch above).
    if (shake) {
      if (!this.wasGrounded && grounded && speed > 6) {
        shake.add(clamp(0.16 + Math.abs(finite(row.vy)) * 0.04, 0.16, 0.4));
      }
      const abRumble = this.ab > 0.05 ? 0.11 * this.ab : 0;
      const brakeRumble = !grounded && this.airbrake > 0.05 && speed > 22 ? 0.15 * this.airbrake * clamp(speed / 60, 0.3, 1) : 0;
      const gBuffet = !grounded && gLoad > 3.2 ? clamp((gLoad - 3.2) / 3.3, 0, 1) * 0.24 : 0;
      const aoaBuffet = !grounded && aoa > 0.2 ? clamp((aoa - 0.2) / 0.12, 0, 1) * 0.25 : 0;
      const stallBuffet = stalled ? 0.34 : 0;
      const runwayRumble = grounded && speed > 8 ? clamp((speed - 8) / 30, 0, 1) * 0.12 : 0;
      const gunRumble = flightInput?.firing ? 0.13 : 0;
      const floor = Math.max(abRumble, brakeRumble, gBuffet, aoaBuffet, stallBuffet, runwayRumble, gunRumble);
      if (floor > finite(shake.trauma)) shake.add(floor - finite(shake.trauma));
    }
    this.wasGrounded = grounded;
  }

  /** Apply small G-sink and AB/brake surge to the 1P cockpit eye in hull space. */
  applyHeadOffset(position, hullQuaternion, scratch) {
    if (Math.abs(this.headSink) < 1e-6 && Math.abs(this.headSurge) < 1e-6) return;
    scratch.set(0, this.headSink, this.headSurge).applyQuaternion(hullQuaternion);
    position.add(scratch);
  }
}

/** HUD names of the views (VEHICLE_VIEW_LABELS[view]; the first-person name depends on the seat). */
export const VEHICLE_VIEW_LABELS = Object.freeze({
  chase: 'CHASE', action: 'ACTION', cockpit: 'COCKPIT', flyby: 'FLYBY', mount: 'GUN', gimbal: 'SIGHT', passenger: 'ORBIT', driver: 'DRIVER',
  mortar: 'MORTAR',
});
/** localStorage key: { [hullType]: { [seatId]: view } }. */
export const VEHICLE_VIEW_PREF_KEY = 'vb-vehicle-view-v1';

const finite = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;
const CLUSTER_ZOOM = 2.45;
const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));
const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle));
const AIRCRAFT = new Set(['rotor', 'fixedwing']);
const DEFAULT_PROFILE = Object.freeze({ mode: 'passenger', distance: 6, height: 2.2, optic: 1 });
const VIEW_IDS = new Set(Object.keys(VEHICLE_VIEW_LABELS));
// The seat definitions and the profiles are immutable. Reuse the same eye
// and view lists for the camera, crew visibility and HUD in every frame.
const seatProfiles = new WeakMap();

/** Camera profile for one seat: mode, distance, height, RMB optic factor, V views and eye. */
export function seatCameraProfile(type, seatId) {
  const def = vehicleDef(type);
  const seat = def?.seats.find(entry => entry.id === seatId);
  const cached = seatProfiles.get(seat);
  if (cached) return cached;
  const camera = seat?.camera || DEFAULT_PROFILE;
  const fallbackDistance = def ? Math.max(6, (def.collider?.halfLength ?? 3) * 2.6) : DEFAULT_PROFILE.distance;
  const mode = camera.mode || 'passenger';
  const aircraft = AIRCRAFT.has(def?.handling);
  // Views a hull can actually show: flyby is for aircraft, action for drivers,
  // the driver's periscope for a tracked driver with a periscope eye.
  const periscope = seat?.drives && def?.handling === 'tracked' && Array.isArray(camera.periscope) ? Object.freeze([...camera.periscope]) : null;
  const views = (Array.isArray(camera.views) ? camera.views : [mode])
    .filter(view => VIEW_IDS.has(view) && (view !== 'flyby' || (aircraft && seat?.drives)) && (view !== 'action' || seat?.drives)
      && (view !== 'driver' || !!periscope));
  if (!views.includes(mode)) views.unshift(mode);
  const profile = Object.freeze({
    mode,
    distance: finite(camera.distance, fallbackDistance),
    height: finite(camera.height, DEFAULT_PROFILE.height),
    optic: Math.max(1, finite(camera.optic, 1)),
    views: Object.freeze([...new Set(views)]),
    eye: Object.freeze(Array.isArray(camera.eye) ? [...camera.eye] : seatEyeDefault(seat)),
    eyeFrame: camera.eyeFrame ?? (seat?.mount === 'turret' ? 'turret' : 'hull'),
    sight: Object.freeze(Array.isArray(camera.sight) ? [...camera.sight] : [0, 0.25, 0]),
    ...(periscope ? { periscope } : {}),
  });
  if (seat) seatProfiles.set(seat, profile);
  return profile;
}

function seatEyeDefault(seat) {
  const hip = Array.isArray(seat?.position) ? seat.position : [0, 1, 0];
  return [hip[0], hip[1] + VEHICLE_CAMERA.eyeLift, hip[2] - VEHICLE_CAMERA.eyeForward];
}

/** The V-key views of a seat, default first. */
export const seatViews = (type, seatId) => seatCameraProfile(type, seatId).views;

/** HUD name of one view for a seat ("COCKPIT", "HATCH", "FIRST PERSON", ...). */
export function vehicleViewLabel(type, seatId, view) {
  if (type === 'artillery' && seatId === 'launcher' && view === 'mortar') return 'LAUNCHER';
  if (view !== 'cockpit') return VEHICLE_VIEW_LABELS[view] ?? String(view || '').toUpperCase();
  const def = vehicleDef(type), seat = def?.seats.find(entry => entry.id === seatId);
  if (AIRCRAFT.has(def?.handling) && seat?.drives) return 'COCKPIT';
  if (def?.handling === 'tracked' && seat?.drives) return 'HATCH';
  return 'FIRST PERSON';
}

/**
 * First-person look of a seat in the cockpit view: 'hull' (the head rides the
 * hull attitude: jeep and boat drivers and pilots) or 'aim' (the view follows the seat's
 * world aim: the tank hatch, gunners and passengers).
 */
export function cockpitLook(type, seatId) {
  const def = vehicleDef(type), seat = def?.seats.find(entry => entry.id === seatId);
  if (!seat?.drives) return 'aim';
  return AIRCRAFT.has(def.handling) || def.handling === 'wheeled' || def.handling === 'boat' ? 'hull' : 'aim';
}

/**
 * World point at (right, up, forward) in the frame of a gun pointing along the
 * world direction `dir` from `pivot` (no roll: right stays level).
 */
export function gunFramePoint(pivot, dir, right, up, forward) {
  const yaw = Math.atan2(-dir[0], -dir[2]), pitch = Math.asin(clamp(dir[1], -1, 1));
  const c = Math.cos(yaw), s = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  // right (c, 0, -s); forward (-s cp, sp, -c cp); up (s sp, cp, c sp).
  return [pivot[0] + right * c - forward * s * cp + up * s * sp,
    pivot[1] + forward * sp + up * cp,
    pivot[2] - right * s - forward * c * cp + up * c * sp];
}

/** World eye point of a seat's first-person view on a (presented) hull row. */
export function seatEyeWorld(row, seatId) {
  const profile = seatCameraProfile(row?.type ?? row?.kind, seatId);
  if (profile.eyeFrame === 'mount') {
    // Behind the seat's gun, turning and tilting with it about the mount
    // pivot, so the gun holds one place on screen as it traverses.
    const mountId = vehicleDef(row)?.seats.find(entry => entry.id === seatId)?.mounts?.[0];
    const pose = mountId ? mountPose(row, seatId, mountId) : null;
    if (pose) {
      const [right, up, back] = profile.eye;
      return gunFramePoint(pose.pivot, pose.dir, right, up, -back);
    }
  }
  const local = profile.eyeFrame === 'turret' && Number.isFinite(row?.turretYaw) ? turretLocal(row, profile.eye) : profile.eye;
  return vehicleLocalPoint(row, local[0], local[1], local[2]);
}

/** Top speed of a hull (m/s) for the speed FOV. */
const topSpeed = type => {
  const rules = vehicleDef(type)?.rules;
  return Math.max(1, finite(rules?.maxSpeed, finite(rules?.speed, 20)));
};

/**
 * Boresight of an aircraft's primary fixed mount (pods converge at their
 * convergence distance, the jet nose gun fires along the hull): world
 * { origin, dir } from the presented row, or null.
 */
export function aircraftBoresight(row) {
  const def = vehicleDef(row);
  if (!def || !AIRCRAFT.has(def.handling)) return null;
  const key = def.mountOrder.find(entry => def.mounts[entry.split(':')[1]]?.fixed);
  if (!key) return null;
  const [seatId, mountId] = key.split(':');
  const mount = def.mounts[mountId];
  if (mount.sides?.length > 1) {
    // Converging pods: aim at the midpoint of both sides' convergence point.
    const left = mountPose(row, seatId, mountId, { side: 0 }), right = mountPose(row, seatId, mountId, { side: 1 });
    if (!left || !right) return null;
    const origin = left.origin.map((value, i) => (value + right.origin[i]) / 2);
    const dir = left.dir.map((value, i) => value + right.dir[i]);
    const length = Math.hypot(dir[0], dir[1], dir[2]) || 1;
    return { origin, dir: dir.map(value => value / length) };
  }
  const pose = mountPose(row, seatId, mountId);
  return pose && { origin: pose.origin, dir: pose.dir };
}

function defaultStorage() {
  try { return globalThis.localStorage ?? null; } catch (_) { return null; }
}

export class VehicleCamera {
  constructor({ camera, raycast = null, shake = null, getBaseFov = null, storage = undefined } = {}) {
    this.camera = camera;
    this.raycast = typeof raycast === 'function' ? raycast : () => null;
    this.shake = shake;
    this.getBaseFov = typeof getBaseFov === 'function' ? getBaseFov : null;
    this.storage = storage === undefined ? defaultStorage() : storage;
    this.baseFov = camera?.fov ?? 70;
    this.seated = false;
    this._seeded = false;
    this._distance = 0;
    this._yaw = 0; this._pitch = 0;
    this._freeYaw = 0; this._freePitch = 0;
    this.mode = null;
    /** Selected view of the current seat (one of its profile views). */
    this.view = null;
    this.viewChangedAt = -Infinity;
    this._viewKey = null;
    this._type = null; this._seatId = null;
    this._fly = null;
    this.zoom = 1;
    /** True while the last pose was a mount sight (see sightFor). */
    this.sight = false;
    this._focus = new THREE.Vector3();
    this._direction = new THREE.Vector3();
    this._target = new THREE.Vector3();
    this._eye = new THREE.Vector3();
    this._vector = new THREE.Vector3();
    this._quaternion = new THREE.Quaternion();
    this._head = new THREE.Quaternion();
    this._identityQ = new THREE.Quaternion();
    this._euler = new THREE.Euler(0, 0, 0, 'YXZ');
    this._forward = new THREE.Vector3();
    this._from = new THREE.Vector3();
    this._probe = new THREE.Vector3();
    this._ride = new TankRide();
    this._jet = new JetRide();
    this._freeBlend = 0;
    this._lowDetail = false;
    /** Mortar view: the flat-ground impact [x, y, z] of the aimed elevation (null otherwise). */
    this.mortarImpact = null;
  }

  /** Start a new seat: capture the base FOV and drop smoothing state. */
  begin(type, seatId) {
    if (!this.seated) this.baseFov = this.getBaseFov?.() ?? this.camera?.fov ?? this.baseFov;
    this.seated = true;
    this._seeded = false;
    this._freeYaw = 0; this._freePitch = 0;
    this._fly = null;
    this.zoom = 1;
    this.sight = false;
    this._ride.reset();
    this._jet.reset();
    this._freeBlend = 0;
    this._lowDetail = vehicleGeometryProfile('tank').roundDetail === 'low';
    if (type && seatId) this._syncView(type, seatId);
  }

  /** Leaving the vehicle restores the infantry FOV. */
  end() {
    if (!this.seated) return;
    this.seated = false;
    this._seeded = false;
    if (this.camera) {
      this.camera.fov = this.getBaseFov?.() ?? this.baseFov;
      this.camera.updateProjectionMatrix?.();
    }
    this.mode = null;
    this.sight = false;
    this.view = null;
    this._viewKey = null;
    this._type = this._seatId = null;
    this._fly = null;
    this.zoom = 1;
    this._ride.reset();
    this._jet.reset();
    this._freeBlend = 0;
  }

  /** Free-look offsets (radians, camera only). */
  addFreeLook(dx, dy) {
    this._freeYaw = wrap(this._freeYaw - finite(dx));
    this._freePitch = clamp(this._freePitch - finite(dy), VEHICLE_CAMERA.freeLookPitch[0], VEHICLE_CAMERA.freeLookPitch[1]);
  }

  // ---------------------------------------------------------------- views

  _readPrefs() {
    try {
      const parsed = JSON.parse(this.storage?.getItem?.(VEHICLE_VIEW_PREF_KEY) ?? 'null');
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch (_) { return {}; }
  }

  _writePref(type, seatId, view) {
    if (!this.storage) return;
    try {
      const prefs = this._readPrefs();
      const seats = prefs[type] && typeof prefs[type] === 'object' && !Array.isArray(prefs[type]) ? prefs[type] : {};
      prefs[type] = { ...seats, [seatId]: view };
      this.storage.setItem(VEHICLE_VIEW_PREF_KEY, JSON.stringify(prefs));
    } catch (_) {}
  }

  /** The remembered (or default) view of a seat. */
  storedView(type, seatId) {
    const views = seatViews(type, seatId);
    const saved = this._readPrefs()[type]?.[seatId];
    return views.includes(saved) ? saved : views[0];
  }

  _syncView(type, seatId) {
    const key = `${type}:${seatId}`;
    if (key === this._viewKey && this.view) return;
    this._viewKey = key;
    this._type = type; this._seatId = seatId;
    this.view = this.storedView(type, seatId);
    this.viewChangedAt = -Infinity;
    this._seeded = false;
    this._freeYaw = this._freePitch = 0;
    this._ride.reset();
    this._jet.reset();
    this._freeBlend = 0;
    this._fly = null;
  }

  /** Select a view of the seat (ignored when the seat has no such view). Returns the view. */
  setView(type, seatId, view, { remember = true, nowMs = null } = {}) {
    const views = seatViews(type, seatId);
    if (!views.includes(view)) return this.view;
    const previousKey = this._viewKey;
    this._viewKey = `${type}:${seatId}`;
    this._type = type; this._seatId = seatId;
    if (view !== this.view || previousKey !== this._viewKey) {
      this.view = view;
      this._seeded = false;
      this._ride.reset();
      this._jet.reset();
      this._freeBlend = 0;
      this._fly = null;
      this._freeYaw = this._freePitch = 0;
    }
    this.viewChangedAt = Number.isFinite(nowMs) ? nowMs : (typeof performance !== 'undefined' ? performance.now() : Date.now());
    if (remember) this._writePref(type, seatId, view);
    return this.view;
  }

  /** V: the seat's next view (remembered per hull type and seat). */
  cycleView(type, seatId, options = {}) {
    const views = seatViews(type, seatId);
    if (views.length < 2) return this.view ?? views[0] ?? null;
    const current = `${type}:${seatId}` === this._viewKey && this.view ? this.view : this.storedView(type, seatId);
    const index = views.indexOf(current);
    return this.setView(type, seatId, views[(index + 1) % views.length], options);
  }

  /** True while the view is first person from the seat's eye (or the tank driver's periscope). */
  get firstPerson() { return this.seated && (this.view === 'cockpit' || this.view === 'driver'); }

  /**
   * True when the seat looks through a mount sight: the chin gimbal (its
   * default view, or RMB from first person) and a ground gunner's RMB optic
   * (tank). VehicleView hides the local hull while it is up.
   */
  sightFor(type, seatId, optic = false) {
    if (!this.seated || !type || !seatId) return false;
    const def = vehicleDef(type), seat = def?.seats.find(entry => entry.id === seatId);
    if (!seat?.mounts?.length) return false;
    const profile = seatCameraProfile(type, seatId);
    const view = `${type}:${seatId}` === this._viewKey && this.view ? this.view : this.storedView(type, seatId);
    if (profile.mode === 'gimbal') return view === 'gimbal' || !!optic;
    return !!optic && profile.optic > 1 && profile.mode === 'chase' && !AIRCRAFT.has(def.handling);
  }

  /**
   * True when a ground driver's look rides the hull (jeep cockpit): the
   * controller then carries its look yaw with the hull's turn.
   */
  get hullLook() {
    if (!this.firstPerson || !this._type) return false;
    return cockpitLook(this._type, this._seatId) === 'hull' && !AIRCRAFT.has(vehicleDef(this._type)?.handling);
  }

  /** HUD read model: { view, label, views: [{ id, label }], changedAt }. */
  viewState() {
    if (!this.seated || !this._type) return null;
    const views = seatViews(this._type, this._seatId);
    return { type: this._type, seatId: this._seatId, view: this.view, label: vehicleViewLabel(this._type, this._seatId, this.view),
      views: views.map(id => ({ id, label: vehicleViewLabel(this._type, this._seatId, id) })), changedAt: this.viewChangedAt };
  }

  // ---------------------------------------------------------------- pose

  /**
   * Pose the camera. state: { row (presented hull), seatId, aimYaw, aimPitch,
   * freeLook (bool held), optic (bool held), flightAim ({ yaw, pitch } world
   * aim of a mouse-aim pilot, or null) }.
   */
  update(dt, { row, seatId, aimYaw = 0, aimPitch = 0, freeLook = false, optic = false, clusterZoom = false, flightAim = null, flightInput = null } = {}) {
    const camera = this.camera;
    if (!camera || !row) return false;
    if (!this.seated) this.begin();
    const step = Number.isFinite(dt) ? clamp(dt, 0, 0.1) : 0;
    const type = row.type ?? row.kind, def = vehicleDef(type);
    const profile = seatCameraProfile(type, seatId);
    const aircraft = AIRCRAFT.has(def?.handling);
    const plane = type === 'plane';
    const seat = def?.seats.find(entry => entry.id === seatId);
    this._syncView(type, seatId);
    const view = this.view;
    const launcher = type === 'artillery' && seatId === 'launcher';
    const opticFactor = launcher && clusterZoom && !freeLook ? CLUSTER_ZOOM : optic ? profile.optic : 1;
    const reducedMotion = !!this.shake?.reducedMotion;
    const tank = type === 'tank', reduced = tank && reducedMotion;
    if (tank) {
      if (reduced) this._ride.reset();
      else this._ride.update(row, step, def.rules.width);
    }
    if (plane && seat?.drives) {
      this._jet.update(row, step, { flightInput, shake: this.shake, reducedMotion });
    } else if (this._jet.ready) {
      this._jet.reset();
    }
    if (!freeLook) {
      const k = 1 - Math.exp(-step * VEHICLE_CAMERA.freeLookReturn);
      this._freeYaw -= this._freeYaw * k; this._freePitch -= this._freePitch * k;
      this._freeBlend -= this._freeBlend * k;
    } else {
      this._freeBlend += (1 - this._freeBlend) * (1 - Math.exp(-step * 14));
    }

    // Speed FOV (with jet afterburner kick, dive overspeed, and airbrake tighten), then optic divides it.
    const speed = Math.abs(finite(row.airspeed, finite(row.speed, Math.hypot(finite(row.vx), finite(row.vy), finite(row.vz)))));
    const base = this.getBaseFov?.() ?? this.baseFov;
    let wide;
    if (plane && seat?.drives) {
      if (reducedMotion) wide = base;
      else {
        const rules = def?.rules;
        const cruise = Math.max(1, finite(rules?.cruiseSpeed, Math.min(60, topSpeed(type))));
        const abTop = Math.max(cruise + 1, finite(rules?.afterburnerSpeed, 76));
        const speedShare = Math.pow(clamp(speed / cruise, 0, 1), 1.35);
        const abBonus = VEHICLE_CAMERA.jet.boostFov * this._jet.ab;
        const overspeedBonus = speed > abTop ? VEHICLE_CAMERA.jet.overspeedFov * clamp((speed - abTop) / 10, 0, 1) : 0;
        const brakeTighten = VEHICLE_CAMERA.jet.brakeFov * this._jet.airbrake;
        wide = Math.max(base - 5, base + VEHICLE_CAMERA.speedFov * speedShare + abBonus + overspeedBonus - brakeTighten);
      }
    } else {
      wide = reduced ? base : base + VEHICLE_CAMERA.speedFov * clamp(speed / topSpeed(type), 0, 1);
    }
    const targetFov = wide / opticFactor;
    // Optics snap in and out quickly; the speed FOV breathes smoothly.
    const zooming = opticFactor > 1 || camera.fov < wide * 0.85;
    const rate = launcher && zooming ? 7 : zooming ? VEHICLE_CAMERA.opticRate : VEHICLE_CAMERA.fovRate;
    camera.fov = this._seeded ? camera.fov + (targetFov - camera.fov) * (1 - Math.exp(-step * rate)) : targetFov;
    this.zoom = wide / Math.max(1e-3, camera.fov);

    const mode = profile.mode;
    const gimbalSight = mode === 'gimbal' && (view === 'gimbal' || optic);
    this.sight = this.sightFor(type, seatId, optic);
    if (this.sight) {
      // Reacquire the full safe boom on release, even if the driver entered
      // the sight before the first chase frame or moved away from a wall.
      if (tank) this._distance = null;
      // Sight at the mount (chin gimbal sensor, tank gunner's sight): the
      // seat's `sight` offset in the frame of the aim, about the mount pivot.
      // The hull is hidden meanwhile (VehicleView), so no barrel or nose
      // geometry can sit in front of the lens.
      this.mode = gimbalSight ? 'gimbal' : view;
      const mountId = seat?.mounts?.[0];
      const pose = mountId ? mountPose(row, seatId, mountId) : null;
      const origin = pose?.pivot || [finite(row.x), finite(row.y) + finite(def?.height, 2), finite(row.z)];
      const yaw = wrap(aimYaw + this._freeYaw), pitch = clamp(aimPitch + this._freePitch, -1.5, 1.5);
      const [right, up, forward] = profile.sight;
      const eye = gunFramePoint(origin, vehicleDirection(yaw, pitch), right, up, forward);
      camera.position.set(eye[0], eye[1], eye[2]);
      camera.up.set(0, 1, 0);
      camera.rotation.set(pitch, yaw, 0, 'YXZ');
      this._seeded = true;
      return this._finish(step);
    }
    this.mode = view;
    this.mortarImpact = null;
    if (view === 'mortar') return this._mortar(step, { row, seatId, aimYaw, aimPitch, profile });
    if (view === 'cockpit') return this._cockpit(step, { row, seatId, aircraft, aimYaw, aimPitch, flightAim, freeLook });
    if (view === 'flyby' && aircraft) return this._flyby(step, { row, def, wide });
    if (view === 'driver' && profile.periscope) return this._periscope(step, { row, eye: profile.periscope });

    const action = view === 'action';
    let focus, lookYaw, lookPitch, distance = profile.distance, height = profile.height, aimLook = false;
    if (action) { distance *= VEHICLE_CAMERA.action.distance; height *= VEHICLE_CAMERA.action.height; }
    const focusHeight = action ? finite(def?.height, 2.25) * VEHICLE_CAMERA.action.focus : finite(def?.height, 2.25);
    if (mode === 'mount' && seat?.mounts?.length) {
      const pose = mountPose(row, seatId, seat.mounts[0]);
      const pivot = pose?.pivot || [finite(row.x), finite(row.y) + 2, finite(row.z)];
      focus = this._focus.set(pivot[0], pivot[1] + height * 0.5, pivot[2]);
      lookYaw = wrap(aimYaw + this._freeYaw);
      lookPitch = clamp(aimPitch + this._freePitch, -0.8, 0.7);
      height = 0;
    } else if (mode === 'passenger' || !seat?.drives) {
      const hip = vehicleSeatPose(row, seatId) || { x: row.x, y: row.y + 1, z: row.z };
      focus = this._focus.set(finite(hip.x), finite(hip.y) + 1.2, finite(hip.z));
      lookYaw = wrap(aimYaw + this._freeYaw);
      lookPitch = clamp(aimPitch + this._freePitch, -0.9, 0.7);
      height = 0;
    } else if (aircraft) {
      // Follow the presented hull with a small lag and a level horizon (action view adds subtle jet bank lean).
      const look = this.aircraftChaseLook(step, row, { flightAim });
      aimLook = look.aim === true;
      focus = this._focus.set(finite(row.x), finite(row.y) + focusHeight + 0.3, finite(row.z));
      lookYaw = wrap(look.yaw + this._freeYaw);
      lookPitch = aimLook ? clamp(look.pitch + this._freePitch, -1.35, 1.35)
        : plane ? clamp(look.pitch + this._freePitch, -1.15, 1.15)
        : clamp(look.pitch + this._freePitch, -0.6, 0.5);
    } else {
      // Ground drivers orbit behind their look (the tank's gun aim).
      focus = this._focus.set(finite(row.x), finite(row.y) + focusHeight + 0.3, finite(row.z));
      lookYaw = wrap(aimYaw + this._freeYaw);
      lookPitch = clamp(aimPitch + this._freePitch, -0.35, 0.65);
    }

    // Orbit: behind the look direction, a little above, wall safe.
    // Aircraft chase sits above the flight/aim pitch line so steep climbs and
    // dives never crop the airframe off the bottom or top of the viewport.
    let orbitPitch;
    const tankDriver = tank && seat?.drives;
    const jetDriver = plane && seat?.drives;
    let boomYaw = lookYaw;
    if (tankDriver) {
      // Pivot above the hatch so even a fully retracted boom clears the
      // body. Looking down raises the camera to reveal the road ahead.
      focus.y = finite(row.y) + profile.eye[1];
      this._ride.offset(focus, finite(row.yaw), true, action);
      // Fit a full pivot on narrow screens. Use the base lens so acceleration
      // widens the view without also pulling the camera back and forth.
      const halfWidth = Math.max(0.24, Math.tan(base * Math.PI / 360) * finite(camera.aspect, 1));
      const radius = Math.hypot(def.collider.halfWidth, def.collider.halfLength) + 0.1;
      const fit = radius * Math.hypot(1, 1 / (halfWidth * (action ? 0.91 : 0.81)));
      distance = Math.max(profile.distance * (action ? 0.83 : 1), fit);
      orbitPitch = clamp((action ? -0.028 : -0.15) + lookPitch * (lookPitch < 0 ? 0.96 : 0.58), -0.58, 0.045);
    } else if (aimLook) {
      orbitPitch = clamp(lookPitch - VEHICLE_CAMERA.aimOrbitLift + (action ? 0.04 : 0), -1.3, 1.3);
      if (jetDriver) {
        distance = Math.max(6, distance + this._jet.boomOffset * (action ? 0.72 : 1));
        if (!freeLook) {
          // Gently sweep the boom between aim and jet heading/bank while keeping the camera aimed 1:1 at flightAim.
          const lag = wrap(this._yaw - lookYaw) * 0.16;
          boomYaw = wrap(lookYaw + clamp(lag + this._jet.turnYaw, -VEHICLE_CAMERA.jet.aimBlendMax, VEHICLE_CAMERA.jet.aimBlendMax));
        }
      }
    } else if (jetDriver) {
      // Non-aim jet chase/action: orbit tracks the hull pitch directly (eliminating climb bottom-crop).
      distance = Math.max(6, distance + this._jet.boomOffset * (action ? 0.72 : 1));
      orbitPitch = clamp(lookPitch - (action ? 0.13 : VEHICLE_CAMERA.jetOrbitLift), -1.18, 1.18);
      if (!freeLook) boomYaw = wrap(lookYaw + this._jet.turnYaw);
    } else {
      orbitPitch = clamp(-0.18 - lookPitch * 0.35, -0.6, -0.05) - (height > 0 ? Math.atan2(height, distance) * 0.25 : 0)
        + (action ? 0.08 : 0);
    }
    this._direction.set(Math.sin(boomYaw) * Math.cos(orbitPitch), -Math.sin(orbitPitch), Math.cos(boomYaw) * Math.cos(orbitPitch));
    if (tankDriver && this._ride.ready && !this._lowDetail && camera.aspect >= 1) {
      const shift = this._sideRoom(focus, distance, lookYaw, step);
      focus.x += Math.cos(lookYaw) * shift;
      focus.z -= Math.sin(lookYaw) * shift;
      focus.y += Math.abs(shift) * 0.42;
    }
    this._boom(focus, distance, step, tankDriver ? lookYaw : null, aircraft ? 12 : 8);
    // Chase strictly preserves a level horizon (0 roll); action view adds subtle dynamic jet bank lean.
    const cameraRoll = jetDriver && action && !freeLook ? this._jet.actionRoll : 0;
    const bore = aircraft && seat?.drives && !freeLook && !aimLook ? aircraftBoresight(row) : null;
    if (bore) {
      // The crosshair sits on the guns' convergence point.
      this._target.set(bore.origin[0] + bore.dir[0] * VEHICLE_CAMERA.boresightRange,
        bore.origin[1] + bore.dir[1] * VEHICLE_CAMERA.boresightRange, bore.origin[2] + bore.dir[2] * VEHICLE_CAMERA.boresightRange);
      const to = this._eye.copy(this._target).sub(camera.position);
      const yaw = Math.atan2(-to.x, -to.z), pitch = Math.atan2(to.y, Math.hypot(to.x, to.z));
      camera.rotation.set(clamp(pitch, -1.35, 1.35), yaw, cameraRoll, 'YXZ');
    } else {
      camera.rotation.set(lookPitch, lookYaw, cameraRoll, 'YXZ');
    }
    return this._finish(step);
  }

  /**
   * Chase look of a pilot (chase and action views): yaw and pitch the orbit
   * sits behind. Follows the presented hull with a small lag and a level
   * horizon. `flightAim` is the mouse-aim pilot's world aim (or null).
   */
  aircraftChaseLook(step, row, { flightAim = null } = {}) {
    const type = row?.type ?? row?.kind;
    const hullYaw = wrap(finite(row.yaw)), hullPitch = finite(row.pitch);
    if (!this._seeded) { this._yaw = hullYaw; this._pitch = hullPitch; }
    else {
      const rate = type === 'plane' ? VEHICLE_CAMERA.jetFollow : VEHICLE_CAMERA.follow;
      const follow = 1 - Math.exp(-step * rate);
      this._yaw = wrap(this._yaw + wrap(hullYaw - this._yaw) * follow);
      this._pitch += (hullPitch - this._pitch) * follow;
    }
    // Mouse aim: the camera looks along the pilot's free aim with no hull lag
    // (the hull follow above keeps running so leaving aim mode is smooth).
    if (flightAim && Number.isFinite(flightAim.yaw) && Number.isFinite(flightAim.pitch)) {
      return { yaw: wrap(flightAim.yaw), pitch: flightAim.pitch, aim: true };
    }
    return { yaw: this._yaw, pitch: type === 'plane' ? this._pitch : -0.12 + this._pitch * 0.45 };
  }

  /** First person from the seat's eye. */
  _cockpit(step, { row, seatId, aircraft, aimYaw, aimPitch, flightAim, freeLook }) {
    const camera = this.camera, type = row.type ?? row.kind;
    const eye = seatEyeWorld(row, seatId);
    camera.position.set(eye[0], eye[1], eye[2]);
    if (type === 'tank') this._ride.offset(camera.position, finite(row.yaw), false);
    camera.up.set(0, 1, 0);
    this._seeded = true;
    if (cockpitLook(type, seatId) === 'aim') {
      const yaw = wrap(aimYaw + this._freeYaw), pitch = clamp(aimPitch + this._freePitch, -1.4, 1.4);
      camera.rotation.set(pitch, yaw, 0, 'YXZ');
      return this._finish(step);
    }
    // The head rides the hull attitude, roll included.
    const hull = this._quaternion.setFromEuler(this._euler.set(finite(row.pitch), finite(row.yaw), finite(row.roll), 'YXZ'));
    if (type === 'plane' && this._jet.ready) {
      this._jet.applyHeadOffset(camera.position, hull, this._vector);
    }
    let headYaw = this._freeYaw, headPitch = this._freePitch;
    if (aircraft) {
      const bore = !freeLook ? aircraftBoresight(row) : null;
      if (bore) {
        // Keep the screen centre on the guns' convergence point from the eye,
        // smoothly fading back in as freelook releases instead of snapping.
        const range = VEHICLE_CAMERA.boresightRange;
        this._target.set(bore.origin[0] + bore.dir[0] * range - camera.position.x,
          bore.origin[1] + bore.dir[1] * range - camera.position.y,
          bore.origin[2] + bore.dir[2] * range - camera.position.z).normalize();
        this._forward.set(0, 0, -1).applyQuaternion(hull);
        this._head.setFromUnitVectors(this._forward, this._target);
        if (this._freeBlend > 1e-3) {
          this._head.slerp(this._identityQ, clamp(this._freeBlend, 0, 1));
        }
        hull.premultiply(this._head);
      }
      const aim = flightAim && Number.isFinite(flightAim.yaw) && Number.isFinite(flightAim.pitch) ? flightAim : null;
      if (aim && !freeLook) {
        // A mouse-aim pilot's head turns toward the aim point, within limits.
        const dir = vehicleDirection(aim.yaw, aim.pitch);
        const local = this._vector.set(dir[0], dir[1], dir[2]).applyQuaternion(this._head.copy(hull).invert());
        headYaw += clamp(Math.atan2(-local.x, -local.z), -VEHICLE_CAMERA.aimHeadYaw, VEHICLE_CAMERA.aimHeadYaw);
        headPitch += clamp(Math.atan2(local.y, Math.hypot(local.x, local.z)), VEHICLE_CAMERA.aimHeadPitch[0], VEHICLE_CAMERA.aimHeadPitch[1]);
      }
    } else {
      // Jeep driver: the mouse turns the head relative to the hull.
      headYaw += clamp(wrap(finite(aimYaw) - finite(row.yaw)), -VEHICLE_CAMERA.driverHeadYaw, VEHICLE_CAMERA.driverHeadYaw);
      headPitch += finite(aimPitch);
    }
    headYaw = clamp(headYaw, -VEHICLE_CAMERA.cockpitYaw, VEHICLE_CAMERA.cockpitYaw);
    headPitch = clamp(headPitch, VEHICLE_CAMERA.cockpitPitch[0], VEHICLE_CAMERA.cockpitPitch[1]);
    camera.quaternion.copy(hull).multiply(this._head.setFromEuler(this._euler.set(headPitch, headYaw, 0, 'YXZ')));
    return this._finish(step);
  }

  /**
   * Tank driver's periscope: the eye at the front of the hull, looking along
   * the presented hull (pitch and roll included). The gun aim never moves it;
   * free look (C) turns the head within the cockpit limits.
   */
  _periscope(step, { row, eye }) {
    const camera = this.camera;
    const point = vehicleLocalPoint(row, eye[0], eye[1], eye[2]);
    camera.position.set(point[0], point[1], point[2]);
    this._ride.offset(camera.position, finite(row.yaw), false);
    camera.up.set(0, 1, 0);
    this._seeded = true;
    const hull = this._quaternion.setFromEuler(this._euler.set(finite(row.pitch) + this._ride.cabPitch * 0.32,
      finite(row.yaw), finite(row.roll) + this._ride.cabRoll * 0.32, 'YXZ'));
    const headYaw = clamp(this._freeYaw, -VEHICLE_CAMERA.cockpitYaw, VEHICLE_CAMERA.cockpitYaw);
    const headPitch = clamp(this._freePitch, VEHICLE_CAMERA.cockpitPitch[0], VEHICLE_CAMERA.cockpitPitch[1]);
    camera.quaternion.copy(hull).multiply(this._head.setFromEuler(this._euler.set(headPitch, headYaw, 0, 'YXZ')));
    return this._finish(step);
  }

  /**
   * Fly-by: a fixed point ahead of and beside the flight path. The camera
   * holds it and tracks the aircraft until it has passed and pulled away,
   * then jumps to a new point further on.
   */
  _flyby(step, { row, def, wide }) {
    const camera = this.camera, tune = VEHICLE_CAMERA.flyby;
    const target = this._target.set(finite(row.x), finite(row.y) + finite(def?.height, 2) * 0.5, finite(row.z));
    const velocity = this._vector.set(finite(row.vx), finite(row.vy), finite(row.vz));
    let speed = velocity.length();
    if (speed < 6) {
      // Hovering or rows without velocity: lead along the nose.
      const nose = vehicleDirection(finite(row.yaw), finite(row.pitch));
      velocity.set(nose[0], nose[1], nose[2]).multiplyScalar(Math.max(speed, 12));
      speed = velocity.length();
    }
    const fly = this._fly;
    if (fly) fly.age += step;
    const distance = fly ? fly.point.distanceTo(target) : Infinity;
    const passed = fly && this._forward.copy(target).sub(fly.point).dot(velocity) > 0 && distance > tune.pass;
    if (!fly || passed || fly.age > tune.maxAge || distance > tune.maxLead * 1.6) {
      const lead = clamp(speed * tune.lead, tune.minLead, tune.maxLead);
      const forward = this._forward.copy(velocity).normalize();
      const side = this._direction.set(-forward.z, 0, forward.x);
      if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
      side.normalize();
      const flip = fly ? -fly.side : 1;
      const point = new THREE.Vector3().copy(target).addScaledVector(forward, lead)
        .addScaledVector(side, flip * (tune.side + lead * 0.05)).add(this._eye.set(0, tune.lift + lead * 0.03, 0));
      // Keep a clear line of sight from the aircraft to the point.
      const to = this._eye.copy(point).sub(target);
      const length = to.length();
      const hit = length > 1e-3 ? this._sightHit(target, to.divideScalar(length), length) : null;
      if (Number.isFinite(hit?.t)) point.copy(target).addScaledVector(to, Math.max(2, hit.t - 1.5));
      this._fly = { point, age: 0, side: flip };
    }
    camera.position.copy(this._fly.point);
    camera.up.set(0, 1, 0);
    camera.lookAt(target);
    // Zoom so the airframe keeps a readable size as it closes and leaves.
    const span = Math.max(4, finite(def?.collider?.halfLength, 4) * 3.2);
    const range = Math.max(1, camera.position.distanceTo(target));
    camera.fov = clamp(2 * Math.atan2(span, range) * 180 / Math.PI, tune.minFov, wide);
    this.zoom = 1;
    this._seeded = true;
    return this._finish(step);
  }

  /**
   * Mortar: the camera rides `distance` m behind and `height` m above the tube
   * pivot on the azimuth (aim yaw), rising further with the range so a long
   * shot still shows the ground around the impact, and looks at the
   * flat-ground impact of the aimed elevation. Wall safe like the orbit.
   */
  _mortar(step, { row, seatId, aimYaw, aimPitch, profile }) {
    const camera = this.camera;
    const seat = vehicleDef(row.type ?? row.kind)?.seats.find(entry => entry.id === seatId);
    const pose = seat?.mounts?.length ? mountPose(row, seatId, seat.mounts[0]) : null;
    const pivot = pose?.pivot || [finite(row.x), finite(row.y) + 0.4, finite(row.z)];
    const yaw = wrap(aimYaw + this._freeYaw);
    // The seat's own ballistics (the mortar's bomb, the rocket truck's rocket).
    const rules = indirectFireRules(row.type ?? row.kind, seatId);
    const range = Math.max(0, mortarFlatRange(aimPitch, rules ?? undefined));
    const forward = [-Math.sin(yaw), -Math.cos(yaw)];
    const impact = [pivot[0] + forward[0] * range, finite(row.y), pivot[2] + forward[1] * range];
    this.mortarImpact = impact;
    const focus = this._focus.set(pivot[0], pivot[1] + 0.6, pivot[2]);
    // On the truck, frame the launcher off the reticle so the pod, smoke and recoil stay in view.
    const launcher = rules?.type === 'artillery';
    const aspect = finite(camera.aspect, 1);
    const side = launcher ? 4.5 * Math.min(1, aspect / 1.4) : 0;
    const lift = profile.height + (launcher ? (range - 250) * 0.004 : range * 0.03);
    this._direction.set(-forward[0] * profile.distance + Math.cos(yaw) * side, lift,
      -forward[1] * profile.distance - Math.sin(yaw) * side);
    const length = this._direction.length();
    this._direction.divideScalar(length);
    this._boom(focus, length, step, launcher ? yaw : null);
    const dx = impact[0] - camera.position.x, dz = impact[2] - camera.position.z;
    // Keep the aim above the map and MODE button on narrow portrait screens.
    const portrait = 0.14 * clamp((0.9 - aspect) / 0.4, 0, 1);
    // The voluntary zoom stays on the truck's boom, looking along the player's
    // aim. Leave space above the marker for the cluster to open in view.
    const wideTilt = clamp(0.82 - camera.fov * this.zoom * Math.PI / 360, 0.1, 0.35) + portrait;
    const closeTilt = -0.07 + portrait * 0.4;
    const tilt = launcher ? wideTilt + (closeTilt - wideTilt) * clamp((this.zoom - 1) / (CLUSTER_ZOOM - 1), 0, 1) : 0;
    const pitch = clamp(Math.atan2(impact[1] - camera.position.y, Math.hypot(dx, dz)) - tilt + this._freePitch, -0.9, 0.5);
    camera.rotation.set(pitch, launcher ? Math.atan2(-dx, -dz) : yaw, 0, 'YXZ');
    return this._finish(step);
  }

  /**
   * What stops the camera along a ray (unit `direction`). Slender shaped parts
   * (the hit's `fill`, WorldView.pickCameraRay) are looked past, so the boom
   * does not snap in at every railing it sweeps.
   */
  _sightHit(origin, direction, distance) {
    const from = this._from.copy(origin);
    let travelled = 0, hit = this.raycast(origin, direction, distance);
    for (let skip = 0; skip < VEHICLE_CAMERA.thinSkips && hit?.fill < VEHICLE_CAMERA.thinFill; skip++) {
      // On from where the ray leaves that part's matter.
      const past = (hit.exit ?? hit.t) + 1e-3;
      travelled += past;
      if (travelled >= distance) return null;
      hit = this.raycast(from.addScaledVector(direction, past), direction, distance - travelled);
    }
    return hit && travelled ? { ...hit, t: hit.t + travelled } : hit;
  }

  // A low wall beside the vehicle can cover the near side without touching
  // the lens. Ease a little toward the open side before testing the boom.
  _sideRoom(focus, distance, yaw, step) {
    const dx = Math.cos(yaw), dz = -Math.sin(yaw);
    let bias = 0;
    for (let side = -1; side <= 1; side += 2) {
      this._probe.set(focus.x + dx * side, focus.y - 1.75, focus.z + dz * side);
      const hit = this._sightHit(this._probe, this._direction, distance);
      if (Number.isFinite(hit?.t)) bias -= side * clamp(1 - hit.t / distance, 0, 1);
    }
    const target = clamp(bias * 1.3, -0.68, 0.68);
    this._ride.sideRoom += (target - this._ride.sideRoom) * -Math.expm1(-step * 5.5);
    return this._ride.sideRoom;
  }

  /**
   * Wall-safe boom (orbit and mortar views): the camera out from `focus` along
   * `_direction`, at most `distance` m and short of the first wall; it pulls in
   * at once and eases back out.
   */
  _boom(focus, distance, step, probeYaw = null, recoverRate = 8) {
    let reach = distance;
    const hit = this._sightHit(focus, this._direction, distance);
    if (Number.isFinite(hit?.t)) reach = clamp(hit.t - VEHICLE_CAMERA.clearance, 0, distance);
    if (probeYaw != null && !this._lowDetail) {
      // Wide screens can cross a wall corner before the centre ray hits.
      // Check both near-plane edges, shortening the next ray after a hit.
      const half = clamp(finite(this.camera.near, 0.1) * finite(this.camera.aspect, 1) * Math.tan(this.camera.fov * Math.PI / 360), 0.1, 0.28);
      const dx = Math.cos(probeYaw) * half, dz = -Math.sin(probeYaw) * half;
      for (let side = -1; side <= 1 && reach > 0; side += 2) {
        this._probe.set(focus.x + dx * side, focus.y, focus.z + dz * side);
        const edge = this._sightHit(this._probe, this._direction, Math.min(distance, reach + VEHICLE_CAMERA.clearance));
        if (Number.isFinite(edge?.t)) reach = clamp(edge.t - VEHICLE_CAMERA.clearance, 0, reach);
      }
    }
    if (!this._seeded || this._distance == null || reach < this._distance) this._distance = reach;
    else this._distance += (reach - this._distance) * (1 - Math.exp(-step * recoverRate));
    this._seeded = true;
    this.camera.position.copy(focus).addScaledVector(this._direction, this._distance);
    clearCameraGround(this.camera.position, this.raycast);
    this.camera.up.set(0, 1, 0);
  }

  _finish(step) {
    this.camera.updateProjectionMatrix?.();
    this.camera.updateMatrixWorld?.();
    this.shake?.apply(this.camera, step);
    return true;
  }

  /** The rendered camera focus (chase pivot) for tests and the HUD. */
  get focus() { return this._focus; }
}
