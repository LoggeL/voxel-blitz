import { falkeTurnRate, isFalke, stepFalkeFlight } from '../../shared/invasion/flight.js';
import { hullFootprint, footprintCells, footprintsOverlap, footprintContact, vehicleHullParts, vehicleSupportOffset, hullBoxesOverlap, voxelHullBox, rayHullPartSpan, nearestHullPoint, solidHull, solidWreck, blocksHulls } from '../../shared/vehicle-collision.js';
import { isSolidBlock } from '../../shared/worlddata.js';
import { RAM_CLASS, RAM_HARDNESS, BLOCK_HARDNESS, MC_WATER } from '../../shared/world/blocks.js';
import { VEHICLE_RULES, isAircraft, vehicleEnterDistance, vehicleDirection, vehicleSeatPose, vehicleLocalPoint } from '../../shared/vehicles.js';
import { vehicleSeats, vehicleSeatDefinition, vehicleSeatOccupantId, vehicleWeaponSeatId, vehicleDriverSeat } from '../../shared/vehicle-seats.js';
import { VEHICLE_DAMAGE_RULES, VEHICLE_LIFECYCLE, VEHICLE_MASS, WRECK_PUSH_RULES, VEHICLE_RAM, RAM_RULES, WALL_CRASH_RULES, HULL_CRASH_RULES, WADE_RULES, vehicleDef, vehicleMaxHp,
  mountPose as sharedMountPose } from '../../shared/vehicle-defs.js';
import { VEHICLE_STATUS } from '../../shared/conquest-contract.js';
import { groundAttitude } from '../../shared/vehicle-attitude.js';
import { playerHullContact, vehiclePlayerPush, infantryHeight } from '../../shared/player-vehicle-collision.js';
import { evHit, evVehicleHijacked } from '../protocol/events.js';
import { PHYSICS, boxCollides, slidePlayerAxis } from '../../shared/player-movement.js';
import { boxHitsShape, usesShapes, withShapes } from '../../shared/world/voxel-shapes.js';
import { raycastVoxels } from '../../shared/raycast.js';
import { restOnGround } from '../../shared/world/ground-field.js';
import { SMOOTH_HULL_RULES, aircraftOver, floorCell, floorOver, hullFloor, smoothUnder, surfaceOver, tiltedFloor, tiltsOnGround } from './vehicle-ground.js';
import { vehicleDestructionBlast } from './vehicle-destruction.js';
import { VehicleDamageModel, occupantShielded as shieldedOccupant, subsystemBroken } from './vehicle-damage.js';
import { TANK_SUBSYSTEMS, ricochetVelocity, tankArmorHit } from '../../shared/tank-armor.js';
import { VehicleMounts } from './vehicle-mounts.js';
import { VehicleLocks } from './vehicle-locks.js';
import { stepJeepDrive } from '../../shared/vehicle-handling/jeep.js';
import { stepTankDrive } from '../../shared/vehicle-handling/tank.js';
import { stepHelicopterFlight } from '../../shared/vehicle-handling/helicopter.js';
import { stepPlaneFlight } from '../../shared/vehicle-handling/plane.js';
import { CHUTE, EJECTION } from '../../shared/parachute.js';
import { markLaunched } from './player.js';
import { TitanSystem } from './titans.js';
import { isTitanfall } from '../../shared/modes.js';
import { isTitanType } from '../../shared/titan-contract.js';
import { isBoatType } from '../../shared/vehicle-defs.js';
import { MortarSystem } from './mortars.js';
import { FpvSystem } from './fpv-drones.js';
import { upgradeCode, upgradeScale } from '../../shared/vehicle-upgrades.js';
import { advanceBoat, boatPlacement, boatSwimExit, sinkBoatWreck, updateBoatAttitude } from './boat.js';
import { haulOutOfPit, stepUnitContacts } from './vehicles-invasion.js';

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, Number.isFinite(n) ? n : 0));
const finite = (n, fallback = 0) => Number.isFinite(n) ? n : fallback;
const q = (value, scale) => Math.round(finite(value) * scale) / scale;
/**
 * Handling dispatch: ground drive steppers and flight steppers by def.handling.
 * Ground steppers get (v, input, dt, rules, tune): the tracked stepper drives on
 * the hull's own rules (the tank's or the mobile AA's), the wheeled one on the
 * jeep rules scaled by the upgrade tune.
 */
const GROUND_STEPPERS = Object.freeze({
  wheeled: (v, input, dt, rules, tune) => stepJeepDrive(v, input, dt, tune, rules),
  tracked: (v, input, dt, rules) => stepTankDrive(v, input, dt, rules),
});
// Only for seats already obtained from vehicleSeats(v): no second lookup
// in the seat index, including on every empty seat in a parked hull.
function knownSeatOccupantId(v, id) {
  const seats = v.seatOccupants;
  const raw = seats && Object.hasOwn(seats, id) ? seats[id] : id === 'driver' ? v.occupantId : null;
  return typeof raw === 'string' || typeof raw === 'number' ? String(raw) : null;
}

/** Drive tuning of a hull's upgrade (a jeep's turbo); the tracked stepper ignores it (the boat's waterjet: server/sim/boat.js). */
const groundTune = v => ({ speed: upgradeScale(v, 'speed'), acceleration: upgradeScale(v, 'acceleration') });
const FLIGHT_STEPPERS = Object.freeze({
  rotor: (v, input, dt, def) => stepHelicopterFlight(v, input, dt, def.rules),
  fixedwing: (v, input, dt) => stepPlaneFlight(v, input, dt),
});
const flightRest = () => ({ pitch: 0, roll: 0, pitchRate: 0, rollRate: 0, rudderRate: 0, bankYawRate: 0, vx: 0, vy: 0, vz: 0, grounded: false, throttle: 0,
  rotorSpeed: 0, collective: 0, enginePower: 0, throttlePower: 0, afterburner: 0, airbrake: 0, gLoad: 1, gpws: 0, angleOfAttack: 0,
  airspeed: 0, stalled: false, gearDown: true, attitudeHeld: false });
const rest = v => Object.assign(v,{speed:0,yawRate:0,visualSteer:0,leftTrackSpeed:0,rightTrackSpeed:0,vx:0,vy:0,vz:0},isAircraft(v.type)?flightRest():{});
const angleDelta = (a,b) => Math.atan2(Math.sin(a-b),Math.cos(a-b));
const spawnRoutes = spawn => Object.fromEntries(['walkingRoute','exitRoute'].flatMap(key => {
  const route = spawn[key];
  return Array.isArray(route) && route.length <= 256 && route.every(point => point && [point.x,point.y,point.z].every(Number.isFinite))
    ? [[key, route.map(({x,y,z}) => ({x,y,z}))]] : [];
}));
const padAlternate = spawn => Number.isFinite(spawn.altX) && Number.isFinite(spawn.altZ)
  ? { x: spawn.altX, y: finite(spawn.altY, spawn.y), z: spawn.altZ, yaw: finite(spawn.altYaw, finite(spawn.yaw)) } : null;
/** A human who takes a driving seat of an airborne aircraft gets this long of
 * neutral stick (hold attitude, keep throttle) until their client's first
 * mounted control packet arrives, so the hull never lurches or drops. */
export const SEAT_TAKEOVER_GRACE_SECONDS = 1;
const TAKEOVER_HOLD_INPUT = Object.freeze({ keys: Object.freeze({}), vehicleThrottle: 0, vehicleSteer: 0, vehicleLift: 0, vehicleBrake: 0,
  vehicleBoost: false, vehicleRudder: 0, vehiclePitchControl: 0, vehicleRollControl: 0, vehicleYawControl: 0 });
const EJECTION_TYPES = new Set(EJECTION.types);
/** Height of the thin box that feels for a dismounted body's footing: one sub-voxel. */
const FOOTING_PROBE = 0.25;
const PAD_RETRY_SECONDS = 0.25;
export const RUNOVER_RULES = Object.freeze({ minSpeed: 5, maxDamage: 100, cooldownSeconds: 0.75, separateSeconds: 0.12 });
export const VEHICLE_MOMENTUM_RULES = Object.freeze({ driverCreditSeconds: 5, exitHorizontalSpeed: 16, ejectHorizontalSpeed: 36, ejectVerticalSpeed: 20 });
/** Heavy hulls below this speed shove a pinned body sideways instead of stopping. */
export const HEAVY_PUSH_RULES = Object.freeze({ maxSpeed: 6, reach: 4.5, step: 0.15 });
/** Wall contact keeps the tangential motion; scraping bleeds speed by the normal share. */
export const WALL_SLIDE_RULES = Object.freeze({ scrape: 1.6 });
/** Everything a ground hull's collision/support pass reads from or writes to the
 * hull after its drive stepper (see advanceGround's rest replay). */
const GROUND_REST_INPUTS = Object.freeze(['x','y','z','yaw','pitch','roll','gearDown','speed','yawRate','leftTrackSpeed','rightTrackSpeed',
  'vx','vy','vz','scraping','stuckFor','disabled']);
const GROUND_REST_OUTPUTS = Object.freeze(['x','y','z','yaw','speed','yawRate','leftTrackSpeed','rightTrackSpeed','vx','vy','vz','scraping','stuckFor']);
/** An aircraft wreck's sweep inputs and its outputs. */
const WRECK_REST_INPUTS = Object.freeze(['x','y','z','vx','vy','vz','yaw','pitch','roll','gearDown']);
const WRECK_REST_OUTPUTS = Object.freeze(['x','y','z','vx','vy','vz','speed','airspeed','grounded']);
// All hull distance tests use at most two sums of radius and height plus
// the resting hull's two metres of slack. Reject distant axes before
// reading the neighbour's state. Near the boundary keep the exact test.
const HULL_REACH = Math.ceil(2 * Math.max(...Object.values(VEHICLE_RULES).map(r => r.radius + r.height)) + 2);
const distantHull = (other, x, z) => Math.abs(x - other.x) > HULL_REACH || Math.abs(z - other.z) > HULL_REACH;
const readFields = (v, fields) => { const values = new Array(fields.length); for (let i = 0; i < fields.length; i++) values[i] = v[fields[i]]; return values; };
const fieldsMatch = (v, fields, values) => { for (let i = 0; i < fields.length; i++) if (!Object.is(v[fields[i]], values[i])) return false; return true; };
const cross = (a,b,c) => (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const byPoint = (a,b) => a[0]-b[0] || a[1]-b[1];
/** Monotone-chain hull of the contact points; true when (x, z) lies inside it. */
function balancedSupport(points, x, z) {
  const sorted = points.slice().sort(byPoint), n = sorted.length;
  if (n < 3) return false;
  const lower = [], upper = [];
  for (let i = 0; i < n; i++) {
    const p = sorted[i];
    while (lower.length > 1 && cross(lower[lower.length-2], lower[lower.length-1], p) <= 1e-9) lower.pop();
    lower.push(p);
  }
  for (let i = n - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length > 1 && cross(upper[upper.length-2], upper[upper.length-1], p) <= 1e-9) upper.pop();
    upper.push(p);
  }
  const polygon = lower; polygon.pop();
  for (let i = 0; i < upper.length - 1; i++) polygon.push(upper[i]);
  const count = polygon.length;
  if (count < 3) return false;
  for (let i = 0; i < count; i++) {
    const a = polygon[i], b = polygon[(i+1)%count];
    if (!((b[0]-a[0])*(z-a[1])-(b[1]-a[1])*(x-a[0]) >= -1e-8)) return false;
  }
  return true;
}
/** True when contact patches under all four footprint corners bear: the centre then lies inside their hull. */
function bearsAllCorners(hull, cells, heights, spans, supportY, slopeSpan) {
  const corners = hull.corners;
  let borne = 0;
  for (let i = 0; i < heights.length; i++) {
    if (!(supportY - heights[i] <= slopeSpan + spans[i])) continue;
    // Clipping preserves an original corner iff it lies on or inside all
    // four cell edges. No polygons are needed until a corner loses support.
    const bx = cells[2*i], bz = cells[2*i+1];
    for (let k = 0; k < 4; k++) {
      const point = corners[k];
      if (point[0] >= bx && point[0] <= bx + 1 && point[1] >= bz && point[1] <= bz + 1) borne |= 1 << k;
    }
    if (borne === 15) return true;
  }
  return false;
}
/** The corners of every contact patch that bears. */
function bearingPoints(hull, cells, heights, spans, supportY, slopeSpan) {
  const points = [];
  for (let i = 0; i < heights.length; i++) if (supportY - heights[i] <= slopeSpan + spans[i])
    for (const point of cellPatch(hull, cells, 2*i)) points.push(point);
  return points;
}
/** Support patches per footprint, aligned with footprintCells (read-only). */
const patchLists = new WeakMap();
function cellPatch(hull, cells, i) {
  let patches = patchLists.get(hull);
  if (!patches) patchLists.set(hull, patches = new Array(cells.length >> 1));
  return patches[i >> 1] ??= supportPatch(hull, cells[i], cells[i + 1]);
}
/**
 * The floorCell of footprint cell i under `plane` (VehicleSystem.groundPlane),
 * sampled once per floor shape. A cell the tilted floor misses takes its height
 * range from the flat footprint's patch.
 */
function planeCell(plane, hull, cells, i) {
  return plane.cells[i >> 1]
    ?? (plane.cells[i >> 1] = floorCell(plane.field, cells[i], cells[i + 1], plane.floor.corners, plane.a, plane.b,
      () => cellPatch(hull, cells, i)));
}
/**
 * Before clipping a turned floor to one cell, try the whole unit square.
 * The floor and both surface triangles are affine: their gap is smallest at
 * one of the four corners. Test an expanded height interval too. Anything
 * close to contact falls through to the original clipped polygon test.
 */
function clearFloorSquare(plane, bx, bz, height, world) {
  const { field, a, b, c } = plane;
  const x0 = a * bx, x1 = a * (bx + 1), z0 = b * bz, z1 = b * (bz + 1);
  const margin = 1e-7, tolerance = SMOOTH_HULL_RULES.overlap - margin;
  const ground = field.topAt(bx, bz);
  if (ground >= 0 && (field.cornerY(bx, bz) - (x0 + z0 + c) > tolerance
      || field.cornerY(bx + 1, bz) - (x1 + z0 + c) > tolerance
      || field.cornerY(bx, bz + 1) - (x0 + z1 + c) > tolerance
      || field.cornerY(bx + 1, bz + 1) - (x1 + z1 + c) > tolerance)) return false;
  let low = Math.floor(Math.min(x0, x1) + Math.min(z0, z1) + c + 0.03 - margin);
  const high = Math.floor(Math.max(x0, x1) + Math.max(z0, z1) + c + height - 0.01 + margin);
  if (low <= ground) low = Math.max(low, field.topY(bx, bz) + 1);
  for (let y = low; y <= high; y++) if (isSolidBlock(world.getBlock(bx, y, bz))) return false;
  return true;
}
/** Clip the oriented footprint to one supporting voxel's actual top face. */
function supportPatch(hull, bx, bz) {
  let polygon = [hull.corners[0],hull.corners[1],hull.corners[3],hull.corners[2]];
  // Clip edges in order: x >= bx, x <= bx+1, z >= bz, z <= bz+1.
  for (let k = 0; k < 4; k++) {
    const axis = k < 2 ? 0 : 1, edge = k === 0 ? bx : k === 1 ? bx+1 : k === 2 ? bz : bz+1, sign = k & 1 ? -1 : 1;
    const next=[];
    for(let i=0;i<polygon.length;i++) {
      const a=polygon[i], b=polygon[(i+1)%polygon.length];
      const da=(a[axis]-edge)*sign, db=(b[axis]-edge)*sign;
      if(da>=0)next.push(a);
      if((da>=0)!==(db>=0)) {const t=da/(da-db);next.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]);}
    }
    polygon=next;
    if(!polygon.length)break;
  }
  return polygon;
}

/**
 * Conquest hulls: finite crew seats, per-seat mounts, the armour damage model,
 * locks and countermeasures, terrain-fitted ground attitude, wrecks, pads and
 * respawn. Dispatch goes through vehicleDef(type).handling; no type switches.
 */
/** Strictly inside one oriented hull box (a point on a face is outside). */
function insideHullPart(part, point, margin = 1e-6) {
  const delta = point.map((n, i) => n - part.center[i]);
  return part.axes.every((axis, i) => Math.abs(delta[0]*axis[0] + delta[1]*axis[1] + delta[2]*axis[2]) < part.half[i] - margin);
}
/** Outward normal of the box face a surface point lies on. */
function hullFaceNormal(part, point) {
  const delta = point.map((n, i) => n - part.center[i]);
  let best = 0, ratio = -Infinity, sign = 1;
  part.axes.forEach((axis, i) => {
    const local = delta[0]*axis[0] + delta[1]*axis[1] + delta[2]*axis[2], r = Math.abs(local) / Math.max(1e-9, part.half[i]);
    if (r > ratio) { ratio = r; best = i; sign = local < 0 ? -1 : 1; }
  });
  return part.axes[best].map(n => n * sign);
}

export class VehicleSystem {
  constructor(engine) {
    this.engine = engine; this.vehicles = new Map();
    this.damageModel = new VehicleDamageModel(this);
    this.mounts = new VehicleMounts(this);
    this.locks = new VehicleLocks(this);
    this.padOwners = new Map();
    this.contactClock = 0; this.clockAnchor = 0; this.anchoredNow = null; this.padTurnTick = -1;
    // Rest replay: a hull at rest whose collision pass would see exactly the
    // inputs of its last pass replays that pass's result (see advanceGround).
    this.restMemos = new WeakMap(); this.attitudeKeys = new WeakMap(); this.infantryTouches = 0;
    this.airPockets = new WeakMap();
    this.bodySolidAt = this.shapedSolid(false); this.airBodySolidAt = this.shapedSolid(true);
    this.groundBlock = (x, y, z) => this.engine.world.getBlock(x, y, z);
    this.groundBlock.groundField = () => this.groundView();
    this.reset();
  }
  /** Simulation milliseconds: the engine clock plus substep progress within its tick. */
  nowMs() {
    const now = this.engine.now;
    if (!Number.isFinite(now)) return this.contactClock * 1000;
    if (now !== this.anchoredNow) { this.anchoredNow = now; this.clockAnchor = this.contactClock; }
    return now + (this.contactClock - this.clockAnchor) * 1000;
  }
  teamOf(p) { return p ? this.engine.mode?.teamFor?.(p) ?? p.team : null; }
  canOperate(p) { return !!p && p.state === 'alive' && (!this.engine.mode?.canFire || this.engine.mode.canFire(p)); }
  reset(spawns = this.engine.mapMeta?.conquest?.vehicleSpawns || []) {
    this.contactClock = 0; this.clockAnchor = 0; this.anchoredNow = null; this.padTurnTick = -1;
    this.infantryContacts = new Map();
    this.hullCrashes = new Map();
    this.trackPressure = new WeakMap();
    this.fallSpeeds = new Map();
    this.boundaryAvoidance = new Map();
    this.lastDrivers = new Map();
    this.destructionQueue = [];
    this.detonating = false;
    this.combatProfile = isTitanfall(this.engine.mode?.mode) ? 'titanfall'
      : (this.engine.mode?.mode === 'conquest' || spawns.length ? 'conquest' : null);
    this.titans = this.combatProfile === 'titanfall' ? (this.titans ?? new TitanSystem(this)) : null;
    this.titans?.reset();
    // Support mortars (shared/mortar-rules.js): deployed hulls, Conquest only.
    this.mortars = this.combatProfile === 'conquest' ? (this.mortars ?? new MortarSystem(this)) : null;
    this.mortars?.reset();
    // Engineer FPV drones (shared/fpv-rules.js): flown hulls, Conquest only.
    this.fpv = this.combatProfile === 'conquest' ? (this.fpv ?? new FpvSystem(this)) : null;
    this.fpv?.reset();
    this.ramGuards = this.ramGuardZones();
    for (const p of this.engine.entities.values()) if (p.vehicleId || p.vehicleSeatId) this.release(p);
    this.lastDrivers.clear();
    this.vehicles.clear();
    this.padOwners.clear();
    this.damageModel?.reset();
    this.locks?.reset();
    for (const s of spawns) {
      if (!s || !vehicleDef(s.type) || ![s.x, s.y, s.z].every(Number.isFinite) || typeof s.id !== 'string' || this.vehicles.has(s.id)) continue;
      if (typeof s.flag === 'string' && !this.padOwners.has(s.flag)) this.padOwners.set(s.flag, s.team ?? null);
      const yaw = Number.isFinite(s.yaw) ? s.yaw : 0, def = vehicleDef(s.type);
      const v = { id: s.id, type: s.type, team: s.team ?? null, x: s.x, y: s.y, z: s.z, yaw, pitch: 0, roll: 0,
        ...(isAircraft(s.type) ? flightRest() : {}),
        turretYaw: yaw, turretPitch: 0, speed: 0, yawRate: 0, visualSteer: 0, leftTrackSpeed: 0, rightTrackSpeed: 0, vx: 0, vy: 0, vz: 0,
        hp: def.hp, occupantId: null, seatOccupants: this.emptySeats(s.type),
        respawnIn: 0, engineOn: false, wreckAge: 0,
        spawn: { x: s.x, y: s.y, z: s.z, yaw, team: s.team ?? null, ...(typeof s.flag === 'string' ? { flag: s.flag } : {}),
          // Invasion motor pool: this tank's AP slot is a railgun (server/sim/vehicles-invasion.js).
          ...(s.rail === true ? { rail: true } : {}),
          ...(padAlternate(s) ? { alt: padAlternate(s) } : {}), ...spawnRoutes(s) } };
      this.freshCondition(v);
      this.mounts.reset(v);
      this.liftOnto(v);
      if (v.spawn.flag && (s.team == null)) Object.assign(v, { hp: 0, padInactive: true, wreckAge: Infinity });
      // A held pad (`held`, setPadHeld; Invasion's motor pool holds flag pads too) starts empty and waits for its release.
      else if (s.held === true && (!v.spawn.flag || s.invasion === true)) Object.assign(v, { hp: 0, padInactive: true, padHeld: true, wreckAge: Infinity });
      this.vehicles.set(s.id, v);
    }
    for (const v of this.vehicles.values()) if (isAircraft(v.type) && v.hp > 0) {
      const floor = this.placement(v, v.x, v.z);
      v.grounded = floor != null && Math.abs(v.y - floor) < 0.08;
    }
  }
  freshCondition(v) {
    Object.assign(v, { disabled: false, burning: false, disabledBy: null, lastDamagedAt: -Infinity, damageLog: new Map(),
      lk: 0, msl: null, spotted: {}, cmReadyAt: 0, flaresUntil: 0, smokeUntil: 0, crewlessFor: 0, padBlockedFor: 0, padWaitUntil: 0, stuckFor: 0, crewRepairUntil: 0,
      depotServiceUntil: 0, scraping: false, padInactive: false, sleepRevision: null });
  }
  /** Metres of airspace beyond the map rectangle (shared/world/airspace.js), 0 without an apron. */
  airLimit() { return this.engine.world.apron?.limit ?? 0; }
  /** The map rectangle grown by `gap` metres. */
  mapRect(gap = 0) {
    const d = this.engine.world.dimensions;
    return d ? { minX: -gap, maxX: d.sx + gap, minZ: -gap, maxZ: d.sz + gap } : null;
  }
  /** Whether x, z lies on the map rectangle (true for a boundless world). */
  onMap(x, z) {
    const d = this.engine.world.dimensions;
    return !d || (x >= 0 && z >= 0 && x < d.sx && z < d.sz);
  }
  /** Highest voxel data at a column: the map's height, or the apron's ground beyond it. */
  columnTop(x, z) {
    const d = this.engine.world.dimensions;
    return this.onMap(x, z) ? d?.sy ?? Infinity : this.engine.world.apron?.top ?? 0;
  }
  /** Aircraft fly over the airspace apron up to its limit; everything else stays on the map. */
  solid(x, y, z, aircraft = false) {
    const d = this.engine.world.dimensions, limit = aircraft ? this.airLimit() : 0;
    if (d && (x < -limit || z < -limit || x >= d.sx + limit || z >= d.sz + limit || y < 0)) return true;
    if (d && y >= this.columnTop(x, z)) return !aircraft && this.onMap(x, z);
    return isSolidBlock(this.engine.world.getBlock(Math.floor(x), Math.floor(y), Math.floor(z)));
  }
  /**
   * `solid` for bodies on foot: the same cells, carrying their shapes
   * (shared/world/voxel-shapes.js), so a body stands in the carved part of a
   * cell. Hulls keep reading whole cells (solid, ground, clearHull).
   */
  shapedSolid(aircraft) {
    const solidAt = (x, y, z) => this.solid(x, y, z, aircraft);
    solidAt.shapeAt = (x, y, z) => this.engine.world.shapeAt?.(x, y, z) ?? null;
    solidAt.hasShapes = () => this.engine.world.hasShapes === true;
    solidAt.groundField = () => this.engine.world.groundField?.() ?? null;
    return solidAt;
  }
  /**
   * Feet height of a body set down on the coarse support `top` (a cell face):
   * where shaped cells open that cell up, the surface really under the body.
   */
  footing(x, top, z) {
    const solidAt = this.bodySolidAt;
    let y = top;
    if (usesShapes(solidAt)) {
      const probe = { x, y: top, z };
      if (slidePlayerAxis(probe, 'y', -1.01, solidAt, FOOTING_PROBE)) y = probe.y;
    }
    return restOnGround(this.engine.world, x, y, z, PHYSICS.halfW);
  }

  // ---- smooth ground (server/sim/vehicle-ground.js) -------------------------

  /** The world's smooth ground, or null (shared/world/ground-field.js). */
  groundView() { return this.engine.world?.groundField?.() ?? null; }
  /** True for a wheeled or tracked hull with smooth ground under it. */
  onSmooth(v) {
    const field = this.groundView();
    return !!field && tiltsOnGround(v) && smoothUnder(field, footprintCells(hullFootprint(v.type, v.x, v.z, v.yaw)));
  }
  /**
   * The tilted floor a wheeled or tracked hull has at a pose over smooth ground,
   * or null where it plays by whole cells: its own attitude where it stands, the
   * one fitted to the ground at a point probed further away.
   */
  groundPlane(v, y, hull, yaw, cells) {
    const field = this.groundView();
    if (!field || !tiltsOnGround(v) || !smoothUnder(field, cells)) return null;
    let { pitch, roll } = v;
    const { x, z } = hull;
    if (Math.abs(x - v.x) + Math.abs(z - v.z) > 1 || Math.abs(angleDelta(yaw, v.yaw)) > 0.25)
      ({ pitch, roll } = groundAttitude(this.groundBlock, v.type, x, z, yaw, y));
    return tiltedFloor(field, hull, cells.length >> 1, v.type, y, yaw, pitch, roll);
  }
  /** The surface under an aircraft's boxes at (x, v.y, z): per column and the highest, or null off smooth ground. */
  aircraftSupport(v, x, z, cells) {
    const field = this.groundView();
    if (!field || !smoothUnder(field, cells)) return null;
    const over = new Map();
    return { field, cells: over, over: aircraftOver(field, vehicleHullParts(v, x, v.y, z, v.yaw), 3, over) };
  }
  /** The root height at which a hull, at its present attitude, touches the smooth ground under it; -Infinity without any. */
  surfaceRest(v) {
    const field = this.groundView();
    if (!field) return -Infinity;
    if (isAircraft(v.type)) return v.y + aircraftOver(field, vehicleHullParts(v), 3);
    if (!tiltsOnGround(v)) return -Infinity;
    const cells = footprintCells(hullFootprint(v.type, v.x, v.z, v.yaw));
    const plane = hullFloor(v.type, v.x, v.y, v.z, v.yaw, v.pitch, v.roll);
    let over = -Infinity;
    for (let i = 0; i < cells.length; i += 2)
      over = Math.max(over, surfaceOver(field, cells[i], cells[i + 1], supportPatch(plane.floor, cells[i], cells[i + 1]), plane));
    return v.y + over;
  }
  /** Pads, spawns and probes are given on the voxels: tilt a ground hull with the slope and raise it onto the surface (never lowers). */
  liftOnto(v) {
    if (this.onSmooth(v)) Object.assign(v, groundAttitude(this.groundBlock, v.type, v.x, v.z, v.yaw, v.y));
    const rest = this.surfaceRest(v);
    if (rest > v.y && rest - v.y <= 1.25) v.y = rest;
    return v;
  }
  /** A rolling tank can turn onto the same step it can climb straight on.
   * A stationary pivot still can't lift the hull up a vertical kerb. */
  rideUp(v, turning = false) {
    const rolling = turning && v.type === 'tank' && Math.abs(v.speed) > 0.1 && !this.fallSpeeds.has(v.id);
    const limit = this.onSmooth(v) ? SMOOTH_HULL_RULES.rideUp : rolling ? VEHICLE_RULES.tank.maxStep : 0;
    if (!limit) return false;
    let floor = this.placement(v, v.x, v.z);
    if (rolling && this.rollingOverStep(v, floor)) {
      // The outside corner can meet a crate before the forward sweep does.
      const outcome = this.ramVoxels(v, v.x, v.z, VEHICLE_RAM.tank, false, { stepping: true });
      if (outcome === 'hold' || v.hp <= 0) return false;
      if (outcome === 'clear') floor = this.placement(v, v.x, v.z);
    }
    if (floor == null || floor < v.y || floor - v.y > limit) return false;
    v.y = floor;
    return true;
  }
  /** The lean of a parked aircraft with the smooth ground under it, or null off it. */
  slopeUnder(v) {
    const field = this.groundView();
    if (!field || !isAircraft(v.type) || !smoothUnder(field, footprintCells(hullFootprint(v.type, v.x, v.z, v.yaw)))) return null;
    const fit = groundAttitude(this.groundBlock, v.type, v.x, v.z, v.yaw, v.y), limit = SMOOTH_HULL_RULES.aircraftTilt;
    return { pitch: clamp(fit.pitch, -limit, limit), roll: clamp(fit.roll, -limit, limit) };
  }
  /** An aircraft wreck coming to rest lies along the slope. Once it does, it is left where its
   * sweep stopped: the support height can lie a little above that, and lifting it again every
   * time would keep the wreck bouncing for ever. */
  leanWreck(v) {
    const slope = this.slopeUnder(v);
    if (!slope || (slope.pitch === v.pitch && slope.roll === v.roll)
        || !(Math.abs(v.pitch) < 0.5 && Math.abs(v.roll) < 0.5)) return;
    const before = { pitch: v.pitch, roll: v.roll, y: v.y };
    Object.assign(v, slope);
    const y = this.placement(v, v.x, v.z);
    if (y == null) Object.assign(v, before); else v.y = y;
  }
  ground(x, z, around, rise = 1, fall = 3) {
    const world = this.engine.world, d = world.dimensions;
    let cap = d?.sy ?? Infinity;
    if (d && (x < 0 || z < 0 || x >= d.sx || z >= d.sz)) {
      const apron = world.apron, limit = apron?.limit ?? 0;
      if (x < -limit || z < -limit || x >= d.sx + limit || z >= d.sz + limit) return null;
      cap = apron?.top ?? 0;
    }
    // The column and every probed y are in bounds: solid() is isSolidBlock(getBlock()).
    const bx = Math.floor(x), bz = Math.floor(z);
    for (let y = Math.floor(around + rise - 0.001); y >= Math.floor(around - fall); y--)
      if (y >= 0 && y < cap && isSolidBlock(world.getBlock(bx, y, bz))) return y + 1;
    return null;
  }
  /** Other hulls a pose must avoid: live hulls and fresh ground wrecks. */
  obstacles(v) {
    const result = [];
    for (const other of this.vehicles.values()) if (other !== v && other.id !== v.id && blocksHulls(other)) result.push(other);
    return result;
  }
  clearHull(v, x, y, z, yaw = v.yaw) {
    if (isAircraft(v.type)) return this.clearAircraftHull(v,x,y,z,yaw);
    const h = VEHICLE_RULES[v.type].height, hull = hullFootprint(v.type, x, z, yaw);
    const d = this.engine.world.dimensions;
    if (!(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z) && Number.isFinite(yaw))
      || (d && (hull.minX < 0 || hull.minZ < 0 || hull.maxX > d.sx || hull.maxZ > d.sz || y < 0 || y + h > d.sy))) return false;
    // Every probed voxel lies inside the bounds checked above (or the world has
    // none), where solid() is exactly isSolidBlock(getBlock()).
    const cells = footprintCells(hull), world = this.engine.world;
    // Over smooth ground the floor tilts with the hull: each column is tested
    // against its own slice of the box, the terrain by its surface.
    const plane = this.groundPlane(v, y, hull, yaw, cells);
    for (let i = 0; i < cells.length; i += 2) {
      let bottom = Math.floor(y + 0.03), top = Math.floor(y + h - 0.01);
      if (plane) {
        if (!plane.cells[i >> 1] && clearFloorSquare(plane, cells[i], cells[i + 1], h, world)) continue;
        // The terrain under a smooth surface (below its top voxel + 1) is not among the voxel layers.
        const cell = planeCell(plane, hull, cells, i);
        bottom = Math.floor(cell.low + plane.c + 0.03);
        top = Math.floor(cell.high + plane.c + h - 0.01);
        // The live column is read only where it can change the answer.
        const dug = floorOver(cell, plane.c) > SMOOTH_HULL_RULES.overlap;
        if (dug || !(bottom > plane.field.topAt(cells[i], cells[i + 1]))) {
          const ground = plane.field.topY(cells[i], cells[i + 1]);
          if (ground >= 0 && dug) return false;
          bottom = Math.max(ground + 1, bottom);
        }
      }
      for (let by = bottom; by <= top; by++)
        if (isSolidBlock(world.getBlock(cells[i], by, cells[i + 1]))) return false;
    }
    for (const other of this.vehicles.values()) {
      if (other === v || distantHull(other, x, z) || other.id === v.id || !blocksHulls(other)) continue;
      if(Math.hypot(x-other.x,z-other.z)>VEHICLE_RULES[v.type].radius+VEHICLE_RULES[other.type].radius+VEHICLE_RULES[other.type].height)continue;
      if (isAircraft(other.type)) {
        const box=vehicleHullParts(v,x,y,z,yaw)[0];
        if(vehicleHullParts(other).some(part=>hullBoxesOverlap(box,part)))return false;
      } else if (y < other.y + VEHICLE_RULES[other.type].height && other.y < y + h && footprintsOverlap(hull, hullFootprint(other.type, other.x, other.z, other.yaw))) return false;
    }
    return true;
  }
  clearAircraftHull(v,x,y,z,yaw=v.yaw) {
    if (!(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z) && Number.isFinite(yaw)
      && Number.isFinite(v.pitch ?? 0) && Number.isFinite(v.roll ?? 0))) return false;
    const parts=vehicleHullParts(v,x,y,z,yaw),world=this.engine.world,d=world.dimensions,limit=this.airLimit();
    const field=this.groundView(), pocket=this.airPockets.get(v);
    const empty=pocket?.empty && pocket.world===world && pocket.read===world.getBlock && pocket.revision===world.mutationCount;
    if(field && aircraftOver(field,parts) > SMOOTH_HULL_RULES.airOverlap) return false;
    for(const part of parts) {
      const hull=part.hull;
      if(part.minY < -1e-7 || part.maxY > (VEHICLE_RULES[v.type].ceiling??180)+1e-7 || (d && (hull.minX<-limit||hull.maxX>d.sx+limit||hull.minZ<-limit||hull.maxZ>d.sz+limit)))return false;
      if (empty && hull.minX >= pocket.x0 && hull.maxX <= pocket.x1 && hull.minZ >= pocket.z0
          && hull.maxZ <= pocket.z1 && part.minY >= pocket.y0 && part.maxY <= pocket.y1) continue;
      // Voxel data ends at the map's height; beyond the map, at the apron's highest ground.
      const onMap=!d||hull.minX>=0&&hull.maxX<=d.sx&&hull.minZ>=0&&hull.maxZ<=d.sz;
      const cap=!d?Infinity:onMap?d.sy:Math.max(d.sy,world.apron?.top??0);
      if(part.minY>=cap)continue;
      const bottom=Math.floor(part.minY+1e-5),top=Math.min(Math.floor(part.maxY-1e-5),cap-1);
      for(let bx=Math.floor(hull.minX);bx<Math.ceil(hull.maxX);bx++)
        for(let bz=Math.floor(hull.minZ);bz<Math.ceil(hull.maxZ);bz++)
          for(let by=bottom;by<=top;by++) {
            // In bounds by the checks above: getBlock answers the map and the apron.
            if(isSolidBlock(world.getBlock(bx,by,bz))&&hullBoxesOverlap(part,voxelHullBox(bx,by,bz)))return false;
          }
    }
    for(const other of this.vehicles.values()) {
      if (other === v || distantHull(other, x, z) || other.id === v.id || !blocksHulls(other)) continue;
      if(Math.hypot(x-other.x,z-other.z)>VEHICLE_RULES[v.type].radius+VEHICLE_RULES[other.type].radius+VEHICLE_RULES[v.type].height+VEHICLE_RULES[other.type].height)continue;
      const otherParts=vehicleHullParts(other);
      for (const part of parts) for (const body of otherParts) if (hullBoxesOverlap(part,body)) return false;
    }
    return true;
  }
  /** A flying hull probes almost the same air twice per substep. Certify a
   * padded volume against live voxels, only for worlds that track edits.
   * An occupied volume merely sends us through the original exact probes. */
  overOpenAir(v, hull, feet, step) {
    const world = this.engine.world, d = world.dimensions, revision = world.mutationCount;
    if (!d || !Number.isSafeInteger(revision) || !world.getBlock.solidVoxel) return false;
    const prev = this.airPockets.get(v);
    if (prev && prev.world === world && prev.read === world.getBlock && prev.revision === revision
        && hull.minX >= prev.x0 && hull.maxX <= prev.x1 && hull.minZ >= prev.z0 && hull.maxZ <= prev.z1
        && feet - 3 >= prev.y0 && feet + step <= prev.y1) return prev.empty;
    const x0 = Math.floor(hull.minX) - 3, x1 = Math.ceil(hull.maxX) + 3;
    const z0 = Math.floor(hull.minZ) - 3, z1 = Math.ceil(hull.maxZ) + 3;
    const y0 = Math.floor(feet) - 5, y1 = Math.ceil(feet + step) + 5;
    if (x0 < 0 || z0 < 0 || x1 > d.sx || z1 > d.sz || y0 < 0) return false;
    const pocket = { world, read: world.getBlock, revision, x0, x1, z0, z1, y0, y1, empty: false };
    this.airPockets.set(v, pocket);
    const solid = world.getBlock.solidVoxel, end = Math.min(d.sy, y1);
    for (let y = y0; y < end; y++) for (let z = z0; z < z1; z++)
      for (let x = x0; x < x1; x++) if (solid(x, y, z)) return false;
    pocket.empty = true;
    return true;
  }
  placement(v, x, z) {
    // A boat rides the water surface (server/sim/boat.js); its wreck rests on the bed.
    if (isBoatType(v.type)) return boatPlacement(this, v, x, z);
    const def = VEHICLE_RULES[v.type], hull = hullFootprint(v.type, x, z, v.yaw);
    const maxStep = def.maxStep ?? 0.25, maxSlope = def.maxSlope ?? 0.1;
    const aircraft = isAircraft(v.type), offset = aircraft ? vehicleSupportOffset(v) : 0;
    if (aircraft && !v.grounded && this.overOpenAir(v, hull, v.y + offset, maxStep)) return null;
    const cells=footprintCells(hull), heights=new Array(cells.length >> 1), spans=new Array(cells.length >> 1);
    // On smooth ground a column's support is the root height at which the hull
    // (tilted floor, or aircraft boxes) touches its surface or its voxel top.
    const plane=aircraft ? null : this.groundPlane(v,v.y,hull,v.yaw,cells);
    // A craft over open air has no support to refine. Defer the full
    // underside sweep until at least one column has a ground candidate.
    let air = aircraft ? undefined : null;
    // A missing centre or corner is a hole, not proof that the whole chassis
    // lacks ground. Contact patches include both tracks/wheels at every yaw.
    let supportY=-Infinity;
    for(let i=0;i<cells.length;i+=2) {
      const bx=cells[i], bz=cells[i+1];
      let height, rise=0;
      if(plane) {
        const cell=planeCell(plane,hull,cells,i), low=cell.low+plane.c, high=cell.high+plane.c;
        const top=this.ground(bx+0.5,bz+0.5,(low+high)/2,maxStep);
        const smooth=top!=null && top===plane.field.topY(bx,bz)+1;
        if(top!=null) height=v.y+(smooth?floorOver(cell,plane.c):top-low);
        if(height===-Infinity) continue;   // terrain beside the tilted floor
        // Plain blocks bear as they would with the support on blocks too: the
        // surface may have raised it by its wedge (a bank climbed out of a ford).
        if(!smooth) rise=1;
      } else {
        height=this.ground(bx+0.5,bz+0.5,v.y+offset,maxStep);
        if (height != null && air === undefined) air = this.aircraftSupport(v, x, z, cells);
        if(air && height!=null && height===air.field.topY(bx,bz)+1) {
          const over=air.cells.get(bz*air.field.sx+bx);
          height=over===undefined?null:v.y+over+offset;
        }
      }
      if(height==null)continue;
      heights[i >> 1] = height;
      spans[i >> 1] = rise;
      supportY=Math.max(supportY,height);
    }
    if(supportY===-Infinity)return null;
    const y=air?Math.max(supportY-offset,v.y+air.over):supportY-offset;
    const slopeSpan=(plane||air?Math.max(maxSlope,SMOOTH_HULL_RULES.balanceSlope):maxSlope)*Math.min(hull.halfWidth,hull.halfLength)*2;
    // Deep pit floors do not bear load while the opposite rim bridges the gap.
    // If the remaining contact patches cannot balance the centre, it must fall.
    // A full step read off a tilted floor may come out a hair over it.
    if (!(bearsAllCorners(hull,cells,heights,spans,supportY,slopeSpan) || balancedSupport(bearingPoints(hull,cells,heights,spans,supportY,slopeSpan),x,z))
        || y-v.y>maxStep+1e-6 || !this.clearHull(v,x,y,z)) return null;
    // Heights read off the smooth surface wobble in the last bits: a resting hull keeps its y
    // exactly, or its rest memo never hits and it is simulated every substep.
    return Math.abs(y - v.y) < 1e-6 ? v.y : y;
  }
  /** Gravity for an unsupported ground hull. Landing above 9 m/s costs hp*(vy-9)/25. */
  settle(v, floor, dt) {
    if(floor!=null && floor>=v.y-1e-8) {this.landed(v);return floor;}
    // Smooth ground falls away under a driving hull faster than gravity takes it down: it stays on it.
    const run = Math.max(Math.abs(v.speed||0), Math.hypot(v.vx||0, v.vz||0)) * dt;
    if(floor!=null && !this.fallSpeeds.has(v.id) && v.y-floor<=run*1.3+0.03 && this.onSmooth(v)) return floor;
    const speed=Math.min(60,(this.fallSpeeds.get(v.id)||0)+PHYSICS.gravity*dt);
    this.fallSpeeds.set(v.id,speed);
    const destination=Math.max(floor??0,v.y-speed*dt), distance=v.y-destination;
    const steps=Math.max(1,Math.ceil(distance/0.1));
    let safe=v.y;
    for(let i=1;i<=steps;i++) {
      const y=v.y-distance*i/steps;
      if(!this.clearHull(v,v.x,y,v.z)) {
        let blocked=y;
        for(let j=0;j<20;j++) {const middle=(safe+blocked)/2;if(this.clearHull(v,v.x,middle,v.z))safe=middle;else blocked=middle;}
        this.landed(v,speed);return safe;
      }
      safe=y;
    }
    if(floor!=null && safe<=floor+1e-8)this.landed(v,speed);
    if(floor==null && safe<=1e-8) {
      const dir=vehicleDirection(v.yaw);
      this.damage(v.id,vehicleMaxHp(v),null,{cls:'collision',impactVelocity:{vx:dir[0]*v.speed,vy:-speed,vz:dir[2]*v.speed}});
    }
    return safe;
  }
  landed(v, speed = 0) {
    this.fallSpeeds.delete(v.id);
    const rules = VEHICLE_DAMAGE_RULES;
    if (speed > rules.fallDamageSpeed && v.hp > 0) {
      const dir = vehicleDirection(v.yaw);
      this.damage(v.id, vehicleMaxHp(v) * (speed - rules.fallDamageSpeed) / rules.fallDamageScale, null,
        { cls: 'collision', impactVelocity: { vx: dir[0] * v.speed, vy: -speed, vz: dir[2] * v.speed } });
    }
  }

  // ---- crew ---------------------------------------------------------------

  enter(p, id, requestedSeatId = null) {
    const v = this.vehicles.get(id);
    if (!p || this.engine.entities.get(String(p.id)) !== p || p.state !== 'alive' || p.vehicleId || !v || !(v.hp > 0) || v.padInactive
      || Math.hypot(p.x-v.x,p.y-v.y,p.z-v.z) > vehicleEnterDistance(v.type)) return false;
    const team = this.teamOf(p);
    if (team !== v.team && !this.hijackable(v, team)) return false;
    if (p.chute) { p.chute = CHUTE.none; p.chuteT = 0; }
    if (this.engine.mode?.canFire && !this.engine.mode.canFire(p)) return false;
    if (this.titans && !this.titans.canEnter(v, p)) return false;
    if (team !== v.team) this.hijack(v, p, team);
    this.cleanCrew(v);
    const free = seat => vehicleSeatOccupantId(v, seat.id) == null;
    // A human takes a seat a bot holds (the requested one, else a free seat
    // first, then the first bot seat in F-key order); the bot is put out.
    const takeable = seat => !free(seat) && !!this.botTakeover(p, v, seat.id);
    const seats = vehicleSeats(v);
    const seat = requestedSeatId != null ? seats.find(item => item.id === requestedSeatId && (free(item) || takeable(item)))
      : seats.find(free) ?? seats.find(takeable);
    if (!seat) return false;
    const bot = free(seat) ? null : this.botTakeover(p, v, seat.id);
    if (bot) this.exit(bot);
    if (!free(seat)) return false;
    const airborne = isAircraft(v.type) && !v.grounded;
    v.seatOccupants[seat.id] = String(p.id);
    if (seat.drives) { this.lastDrivers.delete(v.id); v.occupantId = String(p.id); v.engineOn = true; this.takeoverGrace(p, v, airborne); }
    p.vehicleId = v.id; p.vehicleSeatId = seat.id; p.ghostVehicleId = null;
    this.sync(p,v); return true;
  }
  /** An enemy hull nobody crews may be boarded by `team`; titans never (shared/vehicle-seats.js vehicleBoardable). */
  hijackable(v, team) {
    if (!v || v.team == null || team == null || v.team === team || isTitanType(v.type) || vehicleDef(v)?.deployable) return false;
    this.cleanCrew(v);
    return this.crew(v).length === 0;
  }
  /**
   * Boarding an empty enemy hull takes it over: the hull changes team at once
   * (clients repaint it), old spots, locks and driver credit lapse. Its pad
   * keeps the team it was built for (padTeam), so a wreck respawns at home.
   */
  hijack(v, p, team) {
    const from = v.team;
    v.team = team;
    v.spotted = {};
    this.lastDrivers.delete(v.id);
    this.locks?.breakLocks?.(v);
    this.engine.tickEvents?.push(evVehicleHijacked(v.id, v.type, p.id, from, team));
  }
  /** The bot a human `p` may put out of `seatId` (never a human, never for a bot), or null. */
  botTakeover(p, v, seatId) {
    if (!p || p.bot) return null;
    const occupant = this.seatOccupant(v, seatId);
    return occupant && occupant !== p && occupant.bot === true && this.teamOf(occupant) === this.teamOf(p) ? occupant : null;
  }
  /** Neutral controls for a human taking the stick of an airborne aircraft (see SEAT_TAKEOVER_GRACE_SECONDS). */
  takeoverGrace(p, v, airborne) {
    p.seatGraceUntil = airborne && !p.bot ? this.contactClock + SEAT_TAKEOVER_GRACE_SECONDS : 0;
    p.seatGraceVehicleId = v.id;
  }
  /** Move a seated player to another free seat of the same hull at once. */
  switchSeat(p, seatId) {
    const v = this.vehicles.get(p?.vehicleId), from = this.seatFor(p, v), to = v && vehicleSeatDefinition(v, seatId);
    if (!from || !to || from.id === to.id || !(v.hp > 0) || p.state !== 'alive') return false;
    // A bot in the wanted seat swaps into the human's seat instead of blocking it.
    const bot = vehicleSeatOccupantId(v, to.id) != null ? this.botTakeover(p, v, to.id) : null;
    if (vehicleSeatOccupantId(v, to.id) != null && !bot) return false;
    const airborne = isAircraft(v.type) && !v.grounded;
    if (v.podBeat && (v.podBeat.ownerId === p.id || v.podBeat.ownerId === bot?.id)) v.podBeat = null;
    v.seatOccupants[from.id] = null;
    if (from.drives) {
      this.trackPressure.delete(v);
      if (!bot) this.lastDrivers.set(v.id, { player:p, team:this.teamOf(p), deaths:p.deaths, expires:this.contactClock + VEHICLE_MOMENTUM_RULES.driverCreditSeconds });
      v.occupantId = null; v.engineOn = false;
    }
    if (bot) {
      v.seatOccupants[from.id] = String(bot.id);
      bot.vehicleSeatId = from.id;
      if (from.drives) { v.occupantId = String(bot.id); v.engineOn = true; }
      this.clearSeatStance(bot);
    }
    v.seatOccupants[to.id] = String(p.id);
    if (to.drives) { this.lastDrivers.delete(v.id); v.occupantId = String(p.id); v.engineOn = true; this.takeoverGrace(p, v, airborne); }
    p.vehicleSeatId = to.id;
    this.clearSeatStance(p);
    this.sync(p, v);
    if (bot) this.sync(bot, v);
    return true;
  }
  /** Exit never fails: eight angles around the hull, then the roof, then a forced eject. */
  exit(p) {
    const v = this.vehicles.get(p?.vehicleId), seat = this.seatFor(p, v);
    if (!seat) return false;
    if (this.titans && isTitanType(v.type)) return this.titans.onExit(v, p);
    if (isAircraft(v.type) && (!v.grounded || v.speed > 4)) return this.eject(p, v);
    const spot = this.exitSpot(p, v, seat, false);
    const velocity = this.exitVelocity(v);
    this.release(p);
    Object.assign(p,{x:spot.x,y:spot.y,z:spot.z,...velocity,grounded:spot.grounded,coyote:0,jumpGroundY:null,vault:null,slide:null});
    if (spot.ghost) this.ghost(p, v);
    return true;
  }
  eject(p, v = this.vehicles.get(p?.vehicleId)) {
    const seat = this.seatFor(p, v);
    if (!seat) return false;
    if (this.titans && isTitanType(v.type)) return this.titans.eject(v, p);
    if (seat.drives && EJECTION_TYPES.has(v.type) && !v.grounded) return this.ejectionSeat(p, v, seat);
    const spot = this.exitSpot(p, v, seat, true);
    this.release(p);
    Object.assign(p, { x: spot.x, y: spot.y, z: spot.z, ...this.exitVelocity(v, true), grounded: false, coyote: 0, jumpGroundY: null, vault: null, slide: null });
    // Clients adopt the inherited velocity at once (the impulse sequence).
    markLaunched(p);
    if (spot.ghost) this.ghost(p, v);
    return true;
  }
  /**
   * Jet ejection (shared/parachute.js EJECTION): the seat leaves the cockpit
   * along the airframe's up axis blended with world up, keeps part of the jet's
   * momentum, rides ballistic for EJECTION.seatSeconds and then opens the
   * canopy. The empty jet flies on without a pilot until it crashes.
   */
  ejectionSeat(p, v, seat) {
    const pose = vehicleSeatPose(v, seat.id);
    const origin = vehicleLocalPoint(v, 0, 0, 0), up = vehicleLocalPoint(v, 0, 1, 0);
    let ux = up[0] - origin[0], uy = up[1] - origin[1] + 1, uz = up[2] - origin[2];
    const length = Math.hypot(ux, uy, uz) || 1;
    ux /= length; uy /= length; uz /= length;
    const carry = EJECTION.carry, hx = finite(v.vx) * carry, hz = finite(v.vz) * carry, horizontal = Math.hypot(hx, hz);
    const scale = horizontal > EJECTION.maxCarry ? EJECTION.maxCarry / horizontal : 1;
    const velocity = { vx: hx * scale + ux * EJECTION.launchSpeed, vy: finite(v.vy) * carry + uy * EJECTION.launchSpeed, vz: hz * scale + uz * EJECTION.launchSpeed };
    this.release(p);
    Object.assign(p, { x: pose.x, y: pose.y, z: pose.z, ...velocity, grounded: false, coyote: 0, jumpGroundY: null, vault: null, slide: null,
      chute: CHUTE.seat, chuteT: EJECTION.seatSeconds });
    markLaunched(p);
    // The seat clears the canopy frame and the tail it climbs past.
    this.ghost(p, v);
    this.engine.tickEvents?.push({ t: 'ev', kind: 'ejection', id: String(p.id), vehicleId: v.id,
      pos: [q(pose.x, 100), q(pose.y, 100), q(pose.z, 100)], vel: [q(velocity.vx, 100), q(velocity.vy, 100), q(velocity.vz, 100)], yaw: q(v.yaw, 1000) });
    return true;
  }
  ghost(p, v) { p.ghostVehicleId = v.id; p.ghostUntil = this.contactClock + VEHICLE_LIFECYCLE.exitNoCollideSeconds; }
  bodyClear(x, y, z, aircraft = false) {
    const solidAt = aircraft ? this.airBodySolidAt : this.bodySolidAt, shaped = usesShapes(solidAt);
    const x0 = x - PHYSICS.halfW, x1 = x + PHYSICS.halfW, z0 = z - PHYSICS.halfW, z1 = z + PHYSICS.halfW;
    const y0 = y + 0.01, y1 = y + PHYSICS.height - 0.05;
    for (let bx=Math.floor(x0);bx<=Math.floor(x1);bx++)
      for(let bz=Math.floor(z0);bz<=Math.floor(z1);bz++)
        for(let by=Math.floor(y0);by<=Math.floor(y1);by++) {
          if(!solidAt(bx,by,bz)) continue;
          // A shaped cell is in the way only where its sub-voxels meet the body.
          const shape = shaped ? solidAt.shapeAt(bx,by,bz) : null;
          if(!shape || boxHitsShape(shape,x0-bx,y0-by,z0-bz,x1-bx,y1-by,z1-bz)) return false;
        }
    return !solidAt.groundField?.()?.boxHits(x0,y0,z0,x1,y1,z1);
  }
  /** Candidate dismount point: 8 angles (seat side first), the roof, then forced. */
  exitSpot(p, v, seat, airborne) {
    const def = vehicleDef(v), { halfWidth, halfLength } = def.collider, left = seat.position[0] < 0;
    const angles = left ? [-Math.PI/2, Math.PI/2, 0, Math.PI, -Math.PI/4, Math.PI/4, -3*Math.PI/4, 3*Math.PI/4]
      : [Math.PI/2, -Math.PI/2, 0, Math.PI, Math.PI/4, -Math.PI/4, 3*Math.PI/4, -3*Math.PI/4];
    const free = (x, y, z) => {
      const probe = { ...p, vehicleId: null, ghostVehicleId: null, state: 'alive', x, y, z, proneT: 0 };
      return this.bodyClear(x, y, z, airborne) && ![...this.vehicles.values()].some(other => playerHullContact(probe, other, PHYSICS.height));
    };
    const seatY = airborne ? v.y + (VEHICLE_RULES[v.type].seatHeight ?? 1.4) : null;
    for (const angle of angles) {
      const lx = Math.sin(angle), lz = Math.cos(angle);
      const reach = Math.min(Math.abs(lx) > 1e-6 ? halfWidth / Math.abs(lx) : Infinity, Math.abs(lz) > 1e-6 ? halfLength / Math.abs(lz) : Infinity);
      const r = reach + PHYSICS.halfW + 0.45, point = vehicleLocalPoint({ ...v, pitch: 0, roll: 0 }, lx * r, 0, lz * r);
      const x = point[0], z = point[2], top = airborne ? seatY : this.ground(x, z, v.y + 0.5, 1.5, 3);
      if (top == null) continue;
      const y = airborne ? top : this.footing(x, top, z);
      if (!free(x, y, z)) continue;
      return { x, y, z, grounded: !airborne };
    }
    // A boat in open water puts its crew into the river beside the seat (they swim).
    const swim = isBoatType(v.type) ? boatSwimExit(this, v, seat) : null;
    if (swim) return swim;
    const top = Math.max(...vehicleHullParts(v).map(part => part.maxY)) + 0.02;
    if (free(v.x, top, v.z)) return { x: v.x, y: top, z: v.z, grounded: !airborne };
    // Forced eject: the seat column, with a brief hull no-collide to walk clear.
    const pose = vehicleSeatPose(v, seat.id);
    const support = airborne ? null : this.ground(pose.x, pose.z, v.y + 0.5, 1.5, 3);
    const y = airborne ? pose.y : Math.max(v.y + 0.02, support == null ? v.y : this.footing(pose.x, support, pose.z));
    return { x: pose.x, y, z: pose.z, grounded: !airborne, ghost: true };
  }
  exitVelocity(v, airborne = false) {
    const dir = vehicleDirection(v.yaw);
    let vx = isAircraft(v.type) ? v.vx : dir[0] * v.speed;
    let vz = isAircraft(v.type) ? v.vz : dir[2] * v.speed;
    const horizontal = Math.hypot(vx || 0, vz || 0), maximum = airborne ? VEHICLE_MOMENTUM_RULES.ejectHorizontalSpeed : VEHICLE_MOMENTUM_RULES.exitHorizontalSpeed;
    const scale = horizontal > maximum ? maximum / horizontal : 1;
    return { vx: (vx || 0) * scale, vy: airborne ? clamp(v.vy, -VEHICLE_MOMENTUM_RULES.ejectVerticalSpeed, VEHICLE_MOMENTUM_RULES.ejectVerticalSpeed) : 0, vz: (vz || 0) * scale };
  }
  clearSeatStance(p) {
    if (p?.seatCrouch) { p.crouch = false; p.seatCrouch = false; }
  }
  release(p) {
    const v = this.vehicles.get(p?.vehicleId);
    if(v && p) {
      if (v.podBeat?.ownerId === p.id) v.podBeat = null;
      if (!v.seatOccupants) v.seatOccupants = this.emptySeats(v.type);
      for (const seat of vehicleSeats(v)) if (vehicleSeatOccupantId(v, seat.id) === String(p.id)) {
        v.seatOccupants[seat.id] = null;
        if (seat.drives) {
          this.trackPressure.delete(v);
          if(v.hp > 0 && p.state === 'alive') this.lastDrivers.set(v.id, { player:p, team:this.teamOf(p),
            deaths:p.deaths, expires:this.contactClock + VEHICLE_MOMENTUM_RULES.driverCreditSeconds });
          v.occupantId=null; v.engineOn=false;
        }
      }
    }
    if(p) { p.vehicleId=null; p.vehicleSeatId=null; p.vehicleSeatExposed=false; this.clearSeatStance(p); }
  }
  /** Bot takeover: the seats (and driver slot) follow the body to its new id, so the hull keeps its crew. */
  renameOccupant(priorId, nextId) {
    const prior = String(priorId), next = String(nextId);
    for (const v of this.vehicles.values()) {
      if (v.occupantId === prior) v.occupantId = next;
      for (const seatId of Object.keys(v.seatOccupants || {})) if (v.seatOccupants[seatId] === prior) v.seatOccupants[seatId] = next;
    }
  }
  emptySeats(type) { return Object.fromEntries(vehicleSeats(type).map(seat => [seat.id, null])); }
  seatFor(p, v = this.vehicles.get(p?.vehicleId)) {
    if (!p || !v || p.vehicleId !== v.id || typeof p.vehicleSeatId !== 'string') return null;
    const seat = vehicleSeatDefinition(v, p.vehicleSeatId);
    return seat && vehicleSeatOccupantId(v, seat.id) === String(p.id) ? seat : null;
  }
  seatOccupant(v, seatId) {
    const id = vehicleSeatOccupantId(v, seatId), p = id == null ? null : this.engine.entities.get(id);
    // The seat lookup above already established that this ID holds the seat.
    return p && p.vehicleId === v.id && p.vehicleSeatId === seatId && String(p.id) === id ? p : null;
  }
  /** Clear invalid references individually, leaving every other crew member seated. */
  cleanCrew(v) {
    if (!v.seatOccupants) v.seatOccupants = this.emptySeats(v.type);
    let seen;
    for (const seat of vehicleSeats(v)) {
      const id = knownSeatOccupantId(v, seat.id);
      if (id == null) continue;
      const p = this.engine.entities.get(id);
      if (!p || seen?.has(id) || p.state !== 'alive' || p.vehicleId !== v.id || p.vehicleSeatId !== seat.id || this.teamOf(p) !== v.team) {
        v.seatOccupants[seat.id] = null;
        if (p?.vehicleId === v.id && p.vehicleSeatId === seat.id) { p.vehicleId = null; p.vehicleSeatId = null; p.vehicleSeatExposed = false; this.clearSeatStance(p); }
      } else (seen ??= new Set()).add(id);
    }
    v.occupantId = vehicleSeatOccupantId(v, vehicleDriverSeat(v)?.id ?? 'driver');
    if (v.occupantId == null) v.engineOn = false;
  }
  /** Seated, valid crew in seat order (vehicleOccupiedSeats without its seat copies). */
  crew(v) {
    const result = [];
    for (const seat of vehicleSeats(v)) {
      const id = knownSeatOccupantId(v, seat.id);
      if (id == null) continue;
      const p = this.engine.entities.get(id);
      if (this.seatFor(p, v)) result.push(p);
    }
    return result;
  }
  syncCrew(v) { for (const p of this.crew(v)) this.sync(p,v); }
  /** Legacy view: occupant of the primary mount's seat. */
  weaponOperator(v) {
    const seatId = vehicleWeaponSeatId(v);
    return seatId == null ? null : this.seatOccupant(v, seatId);
  }
  /** True when the player's seat owns at least one mount. */
  canUseWeapon(p,v) { return !!this.seatFor(p,v)?.mounts.length; }
  momentumDriver(v, current = this.seatOccupant(v, vehicleDriverSeat(v)?.id ?? 'driver')) {
    if(current && this.teamOf(current) === v.team) return current;
    const record = this.lastDrivers.get(v.id), p = record?.player;
    if(!p || record.expires < this.contactClock || this.engine.entities.get(String(p.id)) !== p || p.state !== 'alive'
      || (p.vehicleId && p.vehicleId !== v.id) || p.deaths !== record.deaths || this.teamOf(p) !== record.team || record.team !== v.team) {
      this.lastDrivers.delete(v.id); return null;
    }
    return p;
  }
  /** Vehicle actions: enter {vehicleId, seatId?} | exit | seat {seatId} | cm | weapon {index}. */
  action(p, a) {
    switch (a?.type) {
      case 'enter': return this.enter(p, a.vehicleId, a.seatId ?? null);
      case 'exit': return this.exit(p);
      case 'seat': return typeof a.seatId === 'string' && this.switchSeat(p, a.seatId);
      case 'cm': {
        const v = this.vehicles.get(p?.vehicleId);
        return !!(this.seatFor(p, v) && this.canOperate(p) && this.locks.countermeasure(v));
      }
      case 'weapon': {
        const v = this.vehicles.get(p?.vehicleId), seat = this.seatFor(p, v);
        return !!seat && this.mounts.select(v, seat.id, a.index);
      }
      default: return false;
    }
  }
  seatedPose(p) { const v=this.vehicles.get(p?.vehicleId), seat=this.seatFor(p,v); return seat ? vehicleSeatPose(v,seat.id) : null; }
  sync(p,v) {
    const seat = this.seatFor(p, v), pose = seat ? vehicleSeatPose(v, seat.id) : null;
    if (!pose) return;
    Object.assign(p,{x:pose.x,y:pose.y,z:pose.z,vx:0,vy:0,vz:0,grounded:isAircraft(v.type)?v.grounded:true});
    p.vehicleSeatExposed = !!seat.exposed;
    if (seat.exposed) { p.crouch = true; p.seatCrouch = true; }
  }
  /** Occupants of personal-weapon seats may fire infantry weapons within ±100° of hull yaw. */
  seatAllowsPersonalWeapons(p, yaw = p?.input?.yaw ?? p?.yaw) {
    const v = this.vehicles.get(p?.vehicleId), seat = this.seatFor(p, v);
    return !!seat?.personalWeapons && v.hp > 0 && Number.isFinite(yaw) && Math.abs(angleDelta(yaw, v.yaw)) <= PERSONAL_WEAPON_ARC;
  }
  occupantShielded(victim) { return shieldedOccupant(victim); }
  mountPose(v, seatId, mountId, options) { return sharedMountPose(v, seatId, mountId, options); }
  hullCenter(v) { return vehicleLocalPoint(v, 0, VEHICLE_RULES[v.type].height / 2, 0); }
  /** A credit-worthy player for delayed hull deaths (burning), or null. */
  creditablePlayer(p, v) {
    return p && this.engine.entities.get(String(p.id)) === p && this.teamOf(p) !== v.team ? p : null;
  }
  combatContext() {
    if (this.engine.contexts?.combat) return this.engine.contexts.combat;
    const engine = this.engine, system = this, solidAt = this.airBodySolidAt;
    return this.fallbackCombat ??= {
      get entities() { return engine.combatants || engine.entities; }, get now() { return system.nowMs(); },
      get vehicles() { return system; },
      // Rays see shaped cells, as with the engine's own context.
      solidAt, getBlock: withShapes((x, y, z) => engine.world.getBlock(x, y, z), solidAt), blockHp: new Map(),
      canDamage: (attacker, target) => engine.mode?.canDamage?.(attacker, target) ?? this.teamOf(attacker) !== this.teamOf(target),
      killPlayer: (victim, killer, weapon, headshot, markers) => engine.killPlayer?.(victim, killer, weapon, headshot, markers),
      pushEvent: event => engine.tickEvents?.push(event),
    };
  }
  projectileContext() { return this.engine.contexts?.projectiles ?? null; }

  // ---- respawn pads ---------------------------------------------------------

  /** Pad position for a team; flag C uses the bank nearer to the owner's HQ. */
  padPosition(v, team = v.team) {
    const spawn = v.spawn, primary = { x: spawn.x, y: spawn.y, z: spawn.z, yaw: spawn.yaw };
    if (!spawn.alt) return primary;
    const base = this.engine.mapMeta?.conquest?.bases?.[team];
    if (base && Number.isFinite(base.x) && Number.isFinite(base.z)) {
      const d = pad => Math.hypot(pad.x - base.x, pad.z - base.z);
      return d(spawn.alt) < d(primary) ? spawn.alt : primary;
    }
    return team === 'bravo' ? spawn.alt : primary;
  }
  /** The pad itself plus three alternates: either side, then behind. */
  padCandidates(v, pad) {
    const def = vehicleDef(v), side = def.collider.halfWidth * 2 + 1.5, back = def.collider.halfLength * 2 + 2;
    const at = (lx, lz) => { const point = vehicleLocalPoint({ x: pad.x, y: pad.y, z: pad.z, yaw: pad.yaw }, lx, 0, lz); return { x: point[0], y: pad.y, z: point[2], yaw: pad.yaw }; };
    return [pad, at(side, 0), at(-side, 0), at(0, back)];
  }
  /** Team owning the pad now: a flag pad follows the flag, an HQ pad keeps its own team (a hijacked hull goes home). */
  padTeam(v) {
    return v.spawn.flag ? this.padOwners.get(v.spawn.flag) ?? null : v.spawn.team !== undefined ? v.spawn.team : v.team;
  }
  canRespawn(v, pose = this.padPosition(v)) {
    const hull = { ...v, ...(isAircraft(v.type) ? flightRest() : {}), ...pose, pitch: 0, roll: 0, hp: vehicleMaxHp(v) };
    this.liftOnto(hull);
    if (!this.clearHull(hull, hull.x, hull.y, hull.z, hull.yaw)) return false;
    if(this.placement(hull,hull.x,hull.z)==null)return false;
    for (const p of this.engine.entities.values()) if (p.state === 'alive' && !p.vehicleId && playerHullContact(p, hull)) return false;
    return true;
  }
  /** Place a fresh hull at a pad pose for a team; no events (quiet). */
  respawnAt(v, pose, team) {
    rest(v);
    Object.assign(v, { x: pose.x, y: pose.y, z: pose.z, yaw: pose.yaw, pitch: 0, roll: 0, team,
      hp: vehicleMaxHp(v), turretYaw: pose.yaw, turretPitch: 0, engineOn: false, wreckAge: 0, respawnIn: 0,
      occupantId: null, seatOccupants: this.emptySeats(v.type) });
    this.freshCondition(v);
    this.liftOnto(v);
    this.mounts.reset(v);
    this.lastDrivers.delete(v.id); this.fallSpeeds.delete(v.id); this.boundaryAvoidance.delete(v.id);
    if (isAircraft(v.type)) v.grounded = true;
    if (isBoatType(v.type)) Object.assign(v, { course: pose.yaw, boatRest: null });
  }
  /**
   * The seconds a pad's try to set its hull down stands for, 0 while it has to wait. Invasion opens a whole
   * line of pads at once: there one pad tries per tick, and one that is blocked lets the others go first.
   */
  padTurn(v, dt) {
    if (!this.engine.mode?.policy?.choir) return dt;
    if (this.padTurnTick === this.ramTickId || v.padWaitUntil > this.contactClock) return 0;
    this.padTurnTick = this.ramTickId;
    v.padWaitUntil = this.contactClock + PAD_RETRY_SECONDS;
    return PAD_RETRY_SECONDS;
  }
  /** Try the pad and its alternates; after a long block, nudge infantry off the pad. */
  tryRespawn(v, dt) {
    if (isTitanType(v.type)) return false;
    const team = this.padTeam(v);
    if (team == null) return false;
    const pad = this.padPosition(v, team);
    for (const pose of this.padCandidates(v, pad)) if (this.canRespawn(v, pose)) { this.respawnAt(v, pose, team); return true; }
    v.padBlockedFor = (v.padBlockedFor || 0) + dt;
    if (v.padBlockedFor >= VEHICLE_LIFECYCLE.padNudgeSeconds) this.nudgeFromPad(v, pad);
    return false;
  }
  nudgeFromPad(v, pad) {
    const hull = { ...v, ...(isAircraft(v.type) ? flightRest() : {}), ...pad, pitch: 0, roll: 0, hp: vehicleMaxHp(v) };
    const solidAt = this.bodySolidAt, others = this.obstacles(v);
    for (const p of this.engine.entities.values()) {
      if (p.state !== 'alive' || p.vehicleId || !playerHullContact(p, hull)) continue;
      const push = vehiclePlayerPush(p, hull, solidAt, others);
      if (push && !push.blocked) { Object.assign(p, push.position, { vx: 0, vz: 0, vault: null, slide: null }); continue; }
      const alternate = this.alternatePush(p, hull, solidAt, others);
      if (alternate) Object.assign(p, alternate, { vx: 0, vz: 0, vault: null, slide: null });
    }
  }
  /** Flag pads follow the flag owner; called by the mode on capture and neutralize. */
  setPadOwner(flagId, team) {
    if (typeof flagId !== 'string') return false;
    const owner = team === 'alpha' || team === 'bravo' ? team : null;
    this.padOwners.set(flagId, owner);
    for (const v of this.vehicles.values()) {
      if (v.spawn.flag !== flagId) continue;
      if (v.padInactive) {
        // An Invasion pad that does not serve yet stays empty when its line changes hands.
        if (owner && !v.padHeld) { v.team = owner; v.padInactive = false; v.respawnIn = 0; v.wreckAge = Infinity; }
        continue;
      }
      if (!owner || !(v.hp > 0) || this.crew(v).length) continue;
      const pad = this.padPosition(v, v.team);
      if (Math.hypot(v.x - pad.x, v.z - pad.z) <= VEHICLE_LIFECYCLE.padSwitchDistance) v.team = owner;
    }
    return true;
  }
  /**
   * Hold or release an HQ pad (Breakthrough's 'lane' hulls, server/modes/conquest/breakthrough.js).
   * A held pad never respawns its hull; an uncrewed live hull at the pad is retired at once,
   * one out in the field stays until it is lost. A release spawns the hull on the next step.
   */
  setPadHeld(vehicleId, held) {
    const v = this.vehicles.get(String(vehicleId));
    if (!v || v.spawn.flag) return false;
    if (!held) {
      if (!v.padHeld) return false;
      v.padHeld = false;
      if (v.padInactive) Object.assign(v, { padInactive: false, respawnIn: 0, wreckAge: Infinity, team: v.spawn.team ?? v.team });
      return true;
    }
    if (v.padHeld) return false;
    v.padHeld = true;
    if (v.hp > 0 && !this.crew(v).length) {
      const pad = this.padPosition(v, v.team);
      if (Math.hypot(v.x - pad.x, v.z - pad.z) <= VEHICLE_LIFECYCLE.padSwitchDistance) Object.assign(v, { hp: 0, padInactive: true, wreckAge: Infinity });
    }
    return true;
  }
  /** Mark a hull spotted for a team until `untilMs` (engine clock). */
  spot(vehicleId, team, untilMs) {
    const v = this.vehicles.get(vehicleId);
    if (!v || !(v.hp > 0) || typeof team !== 'string' || !Number.isFinite(untilMs)) return false;
    v.spotted[team] = Math.max(v.spotted[team] ?? 0, untilMs);
    return true;
  }
  repair(vehicleId, hp, byPlayer = null) { return this.damageModel.repair(this.vehicles.get(vehicleId), hp, byPlayer); }

  // ---- infantry contact -------------------------------------------------------

  /** Shove a pinned body sideways along the hull's axes, the nearest free way out. */
  alternatePush(body, v, solidAt, hulls) {
    const height = infantryHeight(body), dirs = [];
    for (const angle of [Math.PI / 2, -Math.PI / 2, 0, Math.PI]) {
      const dir = vehicleDirection(v.yaw + angle);
      dirs.push([dir[0], dir[2]]);
    }
    let best = null;
    for (const [nx, nz] of dirs) {
      let free = null;
      for (let d = HEAVY_PUSH_RULES.step; d <= HEAVY_PUSH_RULES.reach; d += HEAVY_PUSH_RULES.step) {
        const x = body.x + nx * d, z = body.z + nz * d;
        if (boxCollides(solidAt, x, body.y, z, height)) break;
        const probe = { ...body, x, z };
        if (hulls.some(other => other !== v && playerHullContact(probe, other, height))) break;
        if (!playerHullContact(probe, v, height)) { free = { x, y: body.y, z, d }; break; }
      }
      if (free && (!best || free.d < best.d)) best = free;
    }
    return best && { x: best.x, y: best.y, z: best.z };
  }
  /** The bodies resolveInfantry considers for a hull at its current pose. */
  infantryInReach(v, body) {
    if (body.state !== 'alive' || body.vehicleId || body.ghostVehicleId === v.id) return false;
    const dx = body.x - v.x, dz = body.z - v.z, reach = VEHICLE_RULES[v.type].radius + 2;
    return !(Math.abs(dx) > reach || Math.abs(dz) > reach || Math.hypot(dx, dz) > reach);
  }
  /** Plan every push before changing a body. A pinned pedestrian stops a light
   * chassis; a slow heavy hull shoves them sideways instead when it can. */
  resolveInfantry(v, previous, driver, dt) {
    const pushes = [], def = vehicleDef(v);
    const solidAt = isAircraft(v.type) ? this.airBodySolidAt : this.bodySolidAt;
    let blocked = false, hulls = null;
    for (const body of this.engine.entities.values()) {
      if (!this.infantryInReach(v, body)) continue;
      // Hull list as of the call: nothing changes before the first body in reach.
      hulls ??= [...this.vehicles.values()].filter(solidHull);
      this.infantryTouches++;
      const push = vehiclePlayerPush(body, v, solidAt, hulls);
      if (!push) continue;
      const { contact } = push;
      const yawSpeed = angleDelta(v.yaw, previous.yaw) / dt;
      // Yaw increases rotate the forward vector toward negative X.
      const vx = (v.x - previous.x) / dt + yawSpeed * (body.z - v.z);
      const vz = (v.z - previous.z) / dt - yawSpeed * (body.x - v.x);
      const impactSpeed = Math.max(0, vx * contact.nx + vz * contact.nz, isAircraft(v.type) ? -v.vy : 0);
      this.runover(v, body, driver, impactSpeed);
      if (body.state !== 'alive') continue;
      if (push.blocked && def.handling === 'tracked' && Math.abs(v.speed) < HEAVY_PUSH_RULES.maxSpeed) {
        const alternate = this.alternatePush(body, v, solidAt, hulls);
        if (alternate) { pushes.push({ body, position: alternate }); continue; }
      }
      blocked ||= push.blocked;
      if (!push.blocked) pushes.push({ body, position: push.position });
    }
    if (blocked) return false;
    for (const { body, position } of pushes) {
      Object.assign(body, position, { vx: 0, vz: 0, vault: null, slide: null });
      // Vehicles advance before foot movement; the next movement sample records
      // this pushed pose in the ordinary authoritative rewind trail.
    }
    return true;
  }

  // ---- flight -------------------------------------------------------------------

  /** A parked, crewless, grounded aircraft at rest skips its flight substeps
   * until terrain changes or someone boards (the profiled CPU hog). */
  asleep(v) {
    const resting = v.grounded && !v.occupantId && !vehicleSeats(v).some(seat => knownSeatOccupantId(v, seat.id) != null) && !(v.rotorSpeed > 1e-4) && !(v.enginePower > 1e-4)
      && !(v.throttle > 1e-4) && Math.abs(v.vx) < 1e-6 && Math.abs(v.vy) < 1e-6 && Math.abs(v.vz) < 1e-6 && !(Math.abs(v.speed) > 1e-6);
    if (!resting) { v.sleepRevision = null; return false; }
    const revision = this.groundRevision(v);
    if (v.sleepRevision === revision) return true;
    v.sleepRevision = revision;
    return false;
  }
  /** Rectangle the map-edge flight guidance keeps aircraft `v` inside: the
   * airspace limit (the map without an apron), or for a bot pilot the combat
   * apron less its margin, so bots never run the out-of-bounds timer. */
  flightArea(v, driver = this.momentumDriver(v)) {
    const apron = this.engine.world.apron;
    // Start the assisted turn well inside Longwatch's combat airspace.
    if (apron && isFalke(v)) return this.mapRect(Math.min(apron.combat - 40, 260));
    return this.mapRect(!apron ? 0 : driver?.bot ? Math.max(0, apron.combat - apron.botMargin) : apron.limit);
  }
  /** Pose a resting or scraping aircraft at `pose` (attitude fields). Where
   * the new attitude would meet a voxel or the map edge, ease the airframe up
   * a little and toward the map centre (up to a metre when wedged). False
   * (and unchanged) when no nearby pose is clear. */
  easePose(v, pose, dt, driver) {
    const start={x:v.x,y:v.y,z:v.z,yaw:v.yaw,pitch:v.pitch,roll:v.roll},dimensions=this.engine.world.dimensions;
    const cx=dimensions?dimensions.sx/2-v.x:0,cz=dimensions?dimensions.sz/2-v.z:0,length=Math.max(1e-6,Math.hypot(cx,cz));
    for(const [up,inward] of [[0,0],[.05,0],[0,.1],[.1,.1],[.1,.25],[.15,.5],[.15,1]]) {
      Object.assign(v,pose,{x:start.x+cx/length*inward,y:start.y+up,z:start.z+cz/length*inward});
      if(this.clearHull(v,v.x,v.y,v.z)&&this.resolveInfantry(v,start,driver,dt))return true;
    }
    Object.assign(v,start);
    return false;
  }
  /** Aircraft move through the same voxel world, with sky above the voxel data.
   * Small spatial sweeps include descending roofs, wings and living hulls. */
  advanceAircraft(v, p, input, controls, dt) {
    const def = VEHICLE_RULES[v.type], handling = vehicleDef(v).handling, driver = this.momentumDriver(v, p);
    const fixedWing = handling === 'fixedwing';
    if (this.asleep(v)) return;
    const flightCeiling=def.ceiling??180,ceilingGap=1e-5;
    for (const axis of ['x','y','z']) if (!Number.isFinite(v[axis])) v[axis] = v.spawn[axis];
    for (const axis of ['yaw','pitch','roll','vx','vy','vz','pitchRate','rollRate','rudderRate','yawRate']) if (!Number.isFinite(v[axis])) v[axis] = 0;
    const floor = this.placement(v, v.x, v.z);
    // Near smooth ground: the lean it asks for, and a contact gap wide enough for a hull taxiing downhill.
    const slope = floor == null ? null : this.slopeUnder(v);
    const contactGap = () => slope ? Math.max(0.08, Math.hypot(v.vx, v.vz) * dt * 0.5 + 0.02) : 0.08;
    v.grounded = floor != null && Math.abs(v.y - floor) < contactGap() && v.vy <= 0.2 && v.vy >= -4;
    if (v.grounded) v.y = floor;
    let groundClearance=Infinity, groundSinkLimit=Infinity, agl=Infinity;
    if(fixedWing) {
      const dataHeight=this.engine.world.dimensions?this.columnTop(v.x,v.z):180;
      const terrain=this.ground(v.x,v.z,Math.min(v.y+0.01,dataHeight),0,dataHeight);
      const clearance=terrain==null?Infinity:v.y-terrain;
      agl=clearance;
      const previousGear=v.gearDown;
      const slowApproach=Math.hypot(v.vx,v.vz)<def.takeoffSpeed*1.85;
      if(v.grounded||clearance<5&&v.vy<=1||clearance<9&&v.vy<=1&&slowApproach)v.gearDown=true;
      else if(clearance>10||clearance>5&&!slowApproach)v.gearDown=false;
      // Deployment adds wheels and struts below the stowed hull. Keep the
      // existing clear configuration until those real boxes fit at this pose.
      if(v.gearDown!==previousGear&&!this.clearHull(v,v.x,v.y,v.z))v.gearDown=previousGear;
      // Slope-based ground proximity (GPWS): sample finer lookahead points
      // (0.5..3 s) so close obstacles are caught without distant hills
      // hijacking strafing passes.
      groundClearance=clearance;
      if(clearance<Infinity) groundSinkLimit=(clearance-10)/1.5;
      // The Keep and Staustufe have narrow towers. The ordinary half-second
      // centreline samples can skip an entire tower between two frames.
      // Sweep a forward fan over the wing span, including the next turn.
      if (isFalke(v) && controls.allowed && !v.grounded && v.y < dataHeight + 15) {
        const speed = Math.max(12, Math.hypot(v.vx, v.vz)), reach = speed * 1.15 + 7;
        for (let d = 5; d <= reach; d += 2.5) {
          const t = d / speed;
          const a = v.yaw + v.yawRate * Math.min(.38, t * .5), sn = Math.sin(a), cs = Math.cos(a);
          for (const wing of [-4.5, 0, 4.5]) {
            const x = v.x - sn * d + cs * wing, z = v.z - cs * d - sn * wing;
            const top = this.columnTop(x, z);
            if (top < v.y - 14) continue;
            const h = this.ground(x, z, top, 0, top - v.y + 14);
            if (h == null || h < v.y - 10) continue;
            groundSinkLimit = Math.min(groundSinkLimit, (v.y - h - 10) / Math.max(.22, t - .3));
          }
        }
      }
      for(const t of [0.5,1,1.5,2,2.5,3]) {
        const x=v.x+v.vx*t,z=v.z+v.vz*t,top=this.engine.world.dimensions?this.columnTop(x,z):180,h=this.ground(x,z,top,0,top);
        if(h==null)continue;
        const gap=v.y-(h+10);
        if(t<=1.5) {
          groundClearance=Math.min(groundClearance,v.y-h);
          groundSinkLimit=Math.min(groundSinkLimit,gap<0?gap/Math.max(0.6,t):gap/1.5);
        } else if(gap<0) {
          groundClearance=Math.min(groundClearance,v.y-h);
          groundSinkLimit=Math.min(groundSinkLimit,gap/t);
        }
      }
    }
    const safeAttitude={yaw:v.yaw,pitch:v.pitch,roll:v.roll,y:v.y};
    const power = v.disabled ? VEHICLE_DAMAGE_RULES.disabledPower : 1;
    const lift = controls.allowed ? clamp(input.vehicleLift ?? ((input.keys?.jump ? 1 : 0) - (!fixedWing && input.keys?.sprint ? 1 : 0)), -1, 1) : 0;
    const flightInput = { ...controls, throttle: controls.throttle * power, active: controls.allowed, grounded: v.grounded,
      lift: lift > 0 ? lift * power : lift,
      yaw: input.yaw ?? p?.yaw ?? v.yaw, pitch: input.pitch ?? p?.pitch ?? v.pitch };
    for (const axis of ['Pitch','Roll','Yaw']) {
      const field = `vehicle${axis}Control`;
      if (input[field] !== undefined) flightInput[`${axis.toLowerCase()}Control`] = controls.allowed ? clamp(input[field], -1, 1) : 0;
    }
    flightInput.attitudeHold = input.vehicleAttitudeHold === true;
    if(fixedWing) {
      flightInput.boost = controls.allowed && !v.disabled && input.vehicleBoost === true;
      flightInput.rudder = controls.allowed ? clamp(input.vehicleRudder, -1, 1) : 0;
      flightInput.groundClearance = groundClearance;
      if (Number.isFinite(groundSinkLimit)) flightInput.groundSinkLimit = groundSinkLimit;
      flightInput.agl = agl;
    }
    // Map-edge guidance has two layers. A soft steer-back blends in only
    // inside a band near the edge while the aircraft moves outward: it pulls a
    // mouse-aim/attitude request toward the map centre, adds a centre turn to a
    // manual stick (the pilot keeps the rest of the authority) and rotors brake
    // toward a hover. The hard recovery (which takes the controls) engages only
    // when the hull would reach the edge within a second or so.
    // The guarded area is the airspace limit (the map without an apron); a
    // bot pilot is kept inside the combat apron less its margin instead.
    const dimensions = this.engine.world.dimensions, area = dimensions && this.flightArea(v, driver);
    if (dimensions && !v.grounded && controls.allowed) {
      const horizontal=Math.hypot(v.vx,v.vz), bank=Math.min(def.maxBank,1.28), size=Math.min(area.maxX-area.minX,area.maxZ-area.minZ);
      const rate=isFalke(v)?falkeTurnRate(horizontal):fixedWing?Math.min(def.turn,def.gravity*Math.tan(bank)/Math.max(def.takeoffSpeed,horizontal)):def.turn;
      const radius=horizontal/Math.max(.1,rate);
      let pressure=0,steep=0,threatened=false,tight=false;
      for (const [position,velocity,low,high] of [[v.x,v.vx,area.minX,area.maxX],[v.z,v.vz,area.minZ,area.maxZ]]) {
        const outward=velocity<-.1?-velocity:velocity>.1?velocity:0;
        if(!outward)continue;
        const distance=velocity<0?position-low:high-position;
        if(fixedWing) {
          // A jet needs radius x (1 - sin a) to turn parallel to an edge it
          // approaches at angle a from the normal (nothing when skimming along
          // it, the whole radius head-on), plus roll-in travel. The soft steer
          // ramps in ahead of that need; inside 60 % of it the safety pilot
          // takes over (a jet pinned against the edge cannot bank away).
          const cosine=outward/Math.max(outward,horizontal),along=Math.sqrt(Math.max(0,1-cosine*cosine));
          const need=radius*(1-along)+horizontal*.8+15,soft=need+60+horizontal*.5;
          const p=clamp((soft-distance)/(soft-need),0,1);
          pressure=Math.max(pressure,p);steep=Math.max(steep,p>0?cosine:0);
          threatened||=distance<need*.6;
          // Hand-back hysteresis: the full turn need, not just the takeover line.
          tight||=distance<need;
        } else {
          // Rotors: hover-brake once the outward drift needs the room left
          // (counter tilt at the pitch limit, plus a margin), easing in 40 m early.
          const stop=outward*outward/(2*def.gravity*Math.tan(Math.min(def.maxPitch,.4)));
          pressure=Math.max(pressure,clamp(1-(distance-15-stop*1.3)/40,0,1));
          threatened||=distance-outward<8;
        }
      }
      const pathYaw=horizontal>1?Math.atan2(-v.vx,-v.vz):v.yaw;
      // Room left by the turn circle on each side (+1: yaw increasing).
      const clearance=sign=>{
        const cx=v.x-sign*Math.cos(pathYaw)*radius,cz=v.z+sign*Math.sin(pathYaw)*radius;
        return Math.min(cx-radius-area.minX,area.maxX-cx-radius,cz-radius-area.minZ,area.maxZ-cz-radius);
      };
      const dx=dimensions.sx/2-v.x,dz=dimensions.sz/2-v.z,centerYaw=Math.atan2(-dx,-dz);
      // The turn sense (+1: yaw increasing) that keeps the jet further from
      // the edges: both turns are flown ahead (a second of roll-in, then the
      // bank turn until the nose points at the centre) and the larger closest
      // approach wins; 0 when they are alike (head-on). On a compact map a
      // fast jet's full turn circle leaves the map either way, and in a corner
      // turning away from the nearest edge alone can lead into the other one.
      const escapeSense=()=>{
        const margin=sign=>{
          let x=v.x,z=v.z,yaw=pathYaw,closest=Infinity;
          for(let t=0;t<12;t+=.1) {
            if(t>=1) {
              if(Math.abs(angleDelta(Math.atan2(x-dimensions.sx/2,z-dimensions.sz/2),yaw))<.4)break;
              yaw+=sign*rate*.1;
            }
            x-=Math.sin(yaw)*horizontal*.1;z-=Math.cos(yaw)*horizontal*.1;
            closest=Math.min(closest,x-area.minX,area.maxX-x,z-area.minZ,area.maxZ-z);
          }
          return closest;
        };
        const room=margin(1)-margin(-1);
        return Math.abs(room)>5?Math.sign(room):0;
      };
      // Heading change toward the centre. With the centre well behind, the
      // shorter way can lead through the edge, so the soft steer turns away
      // from it, capped below a half turn so the attitude instructor (which
      // always turns the short way) keeps that side.
      const centreTurn=()=>{
        let turn=angleDelta(centerYaw,v.yaw);
        const away=fixedWing&&Math.abs(turn)>Math.PI/2?escapeSense():0;
        if(away&&Math.sign(turn)!==away)turn-=Math.sign(turn)*2*Math.PI;
        return clamp(turn,-2,2);
      };
      let recovery = this.boundaryAvoidance.get(v.id);
      if(threatened&&!recovery) {
        // Away from the edge reached first; head-on, a turn the soft steer (or
        // the pilot) already began, else the side whose turn circle has more
        // room. Keeping the begun turn blindly could swing the nose straight
        // into the edge.
        const begun=Math.abs(v.yawRate||0)>.05?Math.sign(v.yawRate):0;
        const turnSense=(fixedWing&&escapeSense())||begun||(clearance(1)>clearance(-1)?1:-1);
        recovery={turnSense,turning:fixedWing,radius,throttle:fixedWing?finite(v.throttle):null,
          altitude:clamp(v.y,Math.min(this.columnTop(v.x,v.z)+15,def.ceiling-40),def.ceiling-35)};
        this.boundaryAvoidance.set(v.id,recovery);
      }
      if(recovery) {
        // The safety pilot turns toward the map centre (the instructor's bank
        // law converges without an orbit) and hands back once the jet is
        // inward on a course the soft steer would leave alone, wings near level.
        const safeMargin=Math.min(Math.max(fixedWing?60:20,recovery.radius*.3+20),size*.25);
        const inward=v.vx*dx+v.vz*dz>0;
        const interior=v.x>area.minX+safeMargin&&v.x<area.maxX-safeMargin&&v.z>area.minZ+safeMargin&&v.z<area.maxZ-safeMargin;
        const targetYaw=centerYaw,error=angleDelta(targetYaw,v.yaw);
        const leveled=fixedWing&&Math.abs(error)<.6&&Math.abs(v.roll)<.3&&Math.abs(v.rollRate||0)<.6;
        const rotorAligned=!fixedWing&&inward&&Math.abs(error)<.55&&Math.abs(v.roll)<.4;
        // Once the jet flies an inward course with room to turn (the hand-back
        // hysteresis), the pilot gets it back without the full turn to the
        // centre, which held the jet in a bank for ~10 s on Frontier. A
        // mouse-aim (attitude request) jet levels itself through the
        // instructor, so it is handed back as soon as its pilot aims back
        // into the map; a stick jet keeps its bank on a released stick, so
        // the safety pilot levels the wings first.
        const aimPilot=fixedWing&&!['pitchControl','rollControl','yawControl'].some(field=>Object.hasOwn(flightInput,field));
        const clearCourse=fixedWing&&!tight&&inward&&Math.abs(error)<Math.PI/2&&pressure<.5;
        const aimInward=aimPilot&&Number.isFinite(flightInput.yaw)&&Math.abs(angleDelta(flightInput.yaw,centerYaw))<Math.PI/2;
        const stickLevel=!aimPilot&&Math.abs(v.roll)<.3&&Math.abs(v.rollRate||0)<.6;
        // Hand back only on a course the soft steer would leave alone.
        if(clearCourse&&(aimInward||stickLevel)||interior&&(leveled||rotorAligned)&&pressure<.05) {
          // Hand the jet back with the pilot's own throttle setting, not the
          // safety pilot's speed management.
          if(fixedWing&&Number.isFinite(recovery.throttle))v.throttle=recovery.throttle;
          this.boundaryAvoidance.delete(v.id); recovery=null;
        }
        else {
          // The safety pilot requests bounded attitudes through the same rate
          // controller and dynamics as a human. Explicit neutral manual axes
          // must not mask this temporary heading/altitude request.
          delete flightInput.pitchControl;delete flightInput.rollControl;delete flightInput.yawControl;
          if(Math.abs(error)<.2)recovery.turning=false;
          flightInput.yaw=targetYaw;
          // A jet sinking fast (after a stall at the edge) unloads the bank
          // so the wings can arrest the sink before the turn goes on.
          const unload=fixedWing?clamp(1+(v.vy+4)/12,.35,1):1;
          flightInput.steer=recovery.turning?-recovery.turnSense*Math.min(1,Math.abs(error)/.5)*unload:0;
          // A jet scrubbed slow (an edge graze) cannot bank without falling:
          // wings level along its heading until it has flying speed again.
          // On a clear inward course a stick jet levels out for the hand-back.
          if(fixedWing&&(horizontal<def.takeoffSpeed*1.18||clearCourse&&!aimPilot)){flightInput.yaw=v.yaw;flightInput.steer=0;}
          if(fixedWing) {
            const desiredClimb=clamp((recovery.altitude-v.y)*.4,-6,8);
            const verticalAcceleration=clamp((desiredClimb-v.vy)*1.2,-3,5);
            const cosBank=Math.max(.4,Math.cos(v.roll));
            const pressure=(Math.max(def.takeoffSpeed,horizontal)/def.takeoffSpeed)**2;
            const coefficient=(def.gravity+verticalAcceleration)/(def.gravity*pressure*cosBank);
            const aoa=clamp((coefficient-def.liftIncidence)/def.liftSlope,-.12,.2);
            const flightPath=Math.atan2(v.vy,Math.max(1,horizontal));
            flightInput.pitch=clamp(flightPath+aoa/cosBank,def.minPitch,def.maxPitch);
            // That pitch law assumes the untrimmed wing (plane.js cruise trim).
            flightInput.plainWing=true;
            flightInput.lift=0;
            // Let speedBrake shed excess speed while keeping throttle spooled so
            // any edge graze accelerates straight back into cornering speed.
            flightInput.boost=horizontal<def.takeoffSpeed*1.45&&!steep;
            flightInput.rudder=0;
            flightInput.throttle=v.speed<40?1:0;
            flightInput.brake=0;
          } else {
            flightInput.throttle=1;flightInput.lift=0;
            flightInput.pitch=0;
            flightInput.brake=Math.abs(error)>.5?1:0;
          }
        }
      }
      v.edgeSteer=recovery?1:pressure;
      // A fast jet heading steeply at the edge airbrakes (its throttle setting stays).
      const edgeBrakeSpeed = def.cornerSpeedMax ?? 48;
      if(fixedWing&&horizontal>edgeBrakeSpeed&&(recovery||pressure>.3)&&steep>.4)
        flightInput.speedBrake=recovery?clamp((horizontal-edgeBrakeSpeed)/12,.4,1):clamp((pressure-.3)/.4,0,1);
      if(!recovery&&pressure>0) {
        if(fixedWing) {
          if(pressure>.3)flightInput.boost=false;
          const manualStick=Object.hasOwn(flightInput,'pitchControl')||Object.hasOwn(flightInput,'rollControl')||Object.hasOwn(flightInput,'yawControl');
          if(manualStick) {
            // Blend a moderate centre-turn bank into the pilot's own stick and,
            // deeper in the band, an elevator that holds the flight path level
            // (a banked jet on a neutral stick would sink).
            const error=centreTurn(),speed=Math.max(def.takeoffSpeed,horizontal);
            const bankTarget=clamp(Math.atan(error*speed/def.gravity),-1.1,1.1);
            const auto=clamp(-((bankTarget-v.roll)*7.5-(v.rollRate||0)*1.1)/def.bankRate,-1,1);
            flightInput.rollControl=clamp(finite(flightInput.rollControl)*(1-pressure)+auto*pressure,-1,1);
            if(Object.hasOwn(flightInput,'yawControl'))flightInput.yawControl=finite(flightInput.yawControl)*(1-pressure);
            const cosBank=Math.max(.4,Math.cos(v.roll)),dynamic=(speed/def.takeoffSpeed)**2;
            const coefficient=(def.gravity+clamp(-v.vy*1.2,-3,5))/(def.gravity*dynamic*cosBank);
            const aoa=clamp((coefficient-def.liftIncidence)/def.liftSlope,-.12,.2);
            const pitchTarget=clamp(Math.atan2(v.vy,Math.max(1,horizontal))+aoa/cosBank,def.minPitch,def.maxPitch);
            const elevator=clamp(((pitchTarget-v.pitch)*6/Math.max(.35,cosBank*cosBank)-(v.pitchRate||0)*.8)/def.pitchRate,-1,1),deep=pressure*pressure;
            flightInput.pitchControl=clamp(finite(flightInput.pitchControl)*(1-deep)+elevator*deep,-1,1);
            if(pressure>.15)v.edgeUnwind=true;
          } else {
            // Mouse aim and attitude requests: pull the aim toward the centre.
            const aimYaw=Number.isFinite(flightInput.yaw)?flightInput.yaw:v.yaw;
            flightInput.yaw=v.yaw+angleDelta(aimYaw,v.yaw)*(1-pressure)+centreTurn()*pressure;
            flightInput.steer=finite(flightInput.steer)*(1-pressure);
          }
        } else {
          // Rotors brake toward a hover (counter tilt) while drifting outward.
          flightInput.brake=Math.max(finite(flightInput.brake),Math.min(1,pressure*3));
        }
      } else if (fixedWing && !recovery && v.edgeUnwind) {
        // After soft edge steer banks a manual-stick jet inward, smoothly level
        // the wings back out unless the pilot is actively rolling.
        const pilotRoll = Math.abs(finite(flightInput.rollControl));
        if (pilotRoll > 0.05 || Math.abs(v.roll) < 0.04) v.edgeUnwind = false;
        else if (Object.hasOwn(flightInput, 'rollControl')) {
          flightInput.rollControl = clamp(-((-v.roll) * 6 - (v.rollRate || 0) * 1.1) / def.bankRate, -1, 1);
        }
      }
    } else { this.boundaryAvoidance.delete(v.id); v.edgeSteer=0; v.edgeUnwind=false; }
    // A slow jet lying on a wingtip, its nose or its tail (a slope, a roof,
    // the foot of the map edge or a corner of it) is not level on its gear
    // and has no airflow over its control surfaces: its attitude would stay
    // frozen for good. Gravity tips it back onto its wheels, where it can
    // taxi and take off again.
    const lean=slope?.roll??0;
    const tipping=fixedWing&&Math.hypot(v.vx,v.vy,v.vz)<4&&(v.grounded?Math.abs(v.roll-lean)>.02:!this.clearHull(v,v.x,v.y-2,v.z));
    if (isFalke(v) && controls.allowed && !v.disabled) stepFalkeFlight(v, flightInput, dt);
    else FLIGHT_STEPPERS[handling](v, flightInput, dt, vehicleDef(v));
    // The tip itself is posed after the attitude sweep below. The dug-in
    // wingtip or nose holds the airframe in place until it is on its gear,
    // and it settles there rather than dropping onto it.
    if(tipping) {
      Object.assign(v,safeAttitude);v.pitchRate=v.rollRate=v.yawRate=v.rudderRate=0;v.vy=clamp(v.vy,-2,0);
      if(Math.abs(v.roll-lean)>.02||Math.abs(v.pitch)>.02)v.vx=v.vz=0;
    }
    if(v.grounded) {
      // Rotation is around the wheel contact, so raising the nose lifts the
      // aircraft root enough to keep its actual rear tire above the runway.
      if(fixedWing)v.pitch=controls.allowed?clamp(v.pitch,-0.08,0.16):0;
      // On smooth ground a parked hull leans with it (the stepper holds a grounded rotor level).
      const ease=SMOOTH_HULL_RULES.aircraftEase*dt;
      if(slope&&!fixedWing){v.pitch=safeAttitude.pitch+clamp(slope.pitch-safeAttitude.pitch,-ease,ease);v.pitchRate=0;}
      v.roll=slope?safeAttitude.roll+clamp(slope.roll-safeAttitude.roll,-ease,ease):0;
      const pivotHeight=this.placement(v,v.x,v.z);
      if(pivotHeight!=null)v.y=pivotHeight;
    }
    v.throttle = clamp(fixedWing ? v.throttle : Math.abs(controls.throttle), 0, 1);
    if (handling === 'rotor') v.enginePower = v.rotorSpeed;
    v.airspeed = Math.max(0, Number.isFinite(v.airspeed) && fixedWing ? v.airspeed : Math.hypot(v.vx, v.vz));
    for (const field of ['yaw','pitch','roll','vx','vy','vz','speed','yawRate','pitchRate','rollRate','rudderRate','bankYawRate','rotorSpeed','collective','enginePower','throttle','throttlePower','afterburner','airbrake','gpws','angleOfAttack','airspeed'])
      if (!Number.isFinite(v[field])) v[field] = 0;
    if (!Number.isFinite(v.gLoad)) v.gLoad = 1;
    // A long wing or tail can pass through a voxel during a turn even when
    // both endpoint attitudes are clear. Sweep its actual compound boxes.
    const requestedAttitude = { yaw: v.yaw, pitch: v.pitch, roll: v.roll, y: v.y };
    const yawDelta = angleDelta(requestedAttitude.yaw, safeAttitude.yaw);
    const arc = Math.abs(yawDelta) + Math.abs(requestedAttitude.pitch-safeAttitude.pitch) + Math.abs(requestedAttitude.roll-safeAttitude.roll);
    const attitudeSteps = Math.max(1, Math.ceil(arc * (def.radius + def.height) * 2 / 0.12));
    // Hull boxes read only type, gear and pose: probe with those, not a copy of the hull.
    const probe = pose => ({ type: v.type, gearDown: v.gearDown, x: v.x, y: pose.y, z: v.z, yaw: pose.yaw, pitch: pose.pitch, roll: pose.roll });
    const supportY = v.grounded ? safeAttitude.y + vehicleSupportOffset(probe(safeAttitude)) : null;
    const attitudeAt = t => {
      const pose = { yaw: safeAttitude.yaw + yawDelta*t,
        pitch: safeAttitude.pitch + (requestedAttitude.pitch-safeAttitude.pitch)*t,
        roll: safeAttitude.roll + (requestedAttitude.roll-safeAttitude.roll)*t,
        y: safeAttitude.y + (requestedAttitude.y-safeAttitude.y)*t };
      // A tilting grounded hull keeps its lowest part's height, on smooth ground its contact with it.
      if (v.grounded) pose.y = (slope && this.placement({ ...v, ...pose }, v.x, v.z)) ?? supportY - vehicleSupportOffset(probe(pose));
      else if(pose.y+def.radius+def.height>=flightCeiling-ceilingGap) {
        // Ceiling contact constrains the root height, not all rotation. Sweep
        // the resulting downward pivot so terrain still blocks the airframe.
        const top=Math.max(...vehicleHullParts(probe(pose)).map(part=>part.maxY));
        pose.y-=Math.max(0,top-flightCeiling+ceilingGap);
      }
      return pose;
    };
    let safeFraction = 0;
    Object.assign(v, safeAttitude);
    for (let i=1;i<=attitudeSteps;i++) {
      const fraction=i/attitudeSteps, before={x:v.x,y:v.y,z:v.z,yaw:v.yaw}, pose=attitudeAt(fraction);
      Object.assign(v,pose);
      if (!this.clearHull(v,v.x,v.y,v.z)) {
        let low=safeFraction, high=fraction;
        for(let j=0;j<18;j++) {
          const middle=(low+high)/2;Object.assign(v,attitudeAt(middle));
          if(this.clearHull(v,v.x,v.y,v.z))low=middle;else high=middle;
        }
        Object.assign(v,attitudeAt(low));
        v.yawRate=v.pitchRate=v.rollRate=v.rudderRate=0;
        break;
      }
      if (!this.resolveInfantry(v,before,driver,dt/attitudeSteps)) {
        Object.assign(v,attitudeAt(safeFraction));v.yawRate=v.pitchRate=v.rollRate=v.rudderRate=0;
        break;
      }
      safeFraction=fraction;
    }
    if(tipping) {
      // Level a step toward the gear.
      const tip=1.5*dt;
      this.easePose(v,{pitch:v.pitch+clamp(-v.pitch,-tip,tip),roll:v.roll+clamp(lean-v.roll,-tip,tip)},dt,driver);
    }
    // Soft high-altitude ceiling cushion for jets: gently damp high climb rates
    // in the final 8 m before ceiling contact so reaching 180 m feels aerodynamic.
    if (fixedWing && !v.grounded && v.vy > 4 && v.y > flightCeiling - 12) {
      const headroom = clamp((flightCeiling - 3 - v.y) / 9, 0, 1);
      const cushion = 1 - Math.exp(-(1 - headroom) * 3.5 * dt);
      v.vy -= (v.vy - 4) * cushion;
      v.speed = v.airspeed = Math.hypot(v.vx, v.vy, v.vz);
    }
    const destination = { x: v.x + v.vx * dt, y: v.y + v.vy * dt, z: v.z + v.vz * dt };
    if(Math.max(v.y,destination.y)+def.radius+def.height>=flightCeiling-ceilingGap) {
      const hullTop=Math.max(...vehicleHullParts(v).map(part=>part.maxY));
      const ceilingRoot=v.y+flightCeiling-ceilingGap-hullTop;
      if(destination.y>ceilingRoot) {
        // Project only the blocked upward component. Tangential flight and
        // descending/elevator escape continue with the real current attitude.
        destination.y=ceilingRoot;v.vy=Math.min(0,v.vy);
        if(fixedWing)v.speed=v.airspeed=Math.hypot(v.vx,v.vy,v.vz);
      }
    }
    // A hull taxiing up smooth ground follows it: the rise ahead is no wall.
    if (v.grounded && slope) {
      const run = Math.hypot(destination.x - v.x, destination.z - v.z);
      const ahead = run > 1e-6 ? this.placement(v, destination.x, destination.z) : null;
      if (ahead != null && ahead > destination.y && ahead - v.y <= run * 1.2 + 0.03) destination.y = ahead;
    }
    // Collide and slide. Each contact removes only the velocity along the
    // blocked axes (voxels are axis aligned), so a graze keeps its tangential
    // motion and only the closing speed into the obstacle counts as a crash.
    // A landing needs the vertical axis itself to have stopped a descent.
    const travel = Math.hypot(destination.x - v.x, destination.y - v.y, destination.z - v.z);
    const taxiing = fixedWing && v.grounded, blockedAxes = new Set(), closing = {}, approach = { vx: v.vx, vy: v.vy, vz: v.vz };
    let target = destination, contact = false, stopped = false, crashSquared = 0, edgeScrape = false;
    for (let pass = 0; pass < 3 && !stopped; pass++) {
      const start = { x: v.x, y: v.y, z: v.z };
      const distance = Math.hypot(target.x - start.x, target.y - start.y, target.z - start.z);
      if (distance < 1e-9) break;
      const steps = Math.max(1, Math.ceil(distance / 0.18));
      let safe = start, hit = null;
      for (let i = 1; i <= steps; i++) {
        const point = { x: start.x + (target.x - start.x) * i / steps,
          y: start.y + (target.y - start.y) * i / steps, z: start.z + (target.z - start.z) * i / steps };
        if (!this.clearHull(v, point.x, point.y, point.z)) {
          let low = 0, high = 1;
          const from = safe;
          for (let j = 0; j < 18; j++) {
            const t = (low + high) / 2;
            if (this.clearHull(v, from.x + (point.x - from.x) * t, from.y + (point.y - from.y) * t, from.z + (point.z - from.z) * t)) low = t; else high = t;
          }
          safe = { x: from.x + (point.x - from.x) * low, y: from.y + (point.y - from.y) * low, z: from.z + (point.z - from.z) * low };
          Object.assign(v, safe);
          hit = point;
          break;
        }
        const before = { x: v.x, y: v.y, z: v.z, yaw: v.yaw };
        Object.assign(v, point);
        if (!this.resolveInfantry(v, before, driver, dt * distance / Math.max(travel, 1e-9) / steps)) {
          const impactVelocity={vx:v.vx,vy:v.vy,vz:v.vz}, speed = travel / dt;
          Object.assign(v, safe); v.vx = v.vy = v.vz = v.speed = v.airspeed = 0;
          // A taxiing jet nudged by a pedestrian never destroys itself.
          const safeTaxi = fixedWing && v.grounded && speed < VEHICLE_LIFECYCLE.plainCollisionSafeSpeed;
          if (speed > 8 && !safeTaxi) this.damage(v.id, def.hp * clamp((speed - 8) / 20, 0, 1), null, { cls: 'collision', impactVelocity });
          stopped = true;
          break;
        }
        safe = point;
      }
      if (stopped || !hit) break;
      contact = true;
      const collisionParts = vehicleHullParts(v, hit.x, hit.y, hit.z);
      const wall = dimensions && this.mapRect(this.airLimit());
      const boundary = wall && collisionParts.some(({hull})=>hull.minX<wall.minX||hull.maxX>wall.maxX||hull.minZ<wall.minZ||hull.maxZ>wall.maxZ);
      edgeScrape ||= boundary;
      const ceiling = collisionParts.some(part=>part.maxY>flightCeiling);
      // The contact normal is every axis whose own share of the blocked
      // remainder is obstructed; a pure edge/corner hit blocks all of them.
      const moving = ['x','y','z'].filter(axis => hit[axis] !== safe[axis]);
      let axes = moving.filter(axis => !this.clearHull(v, axis === 'x' ? hit.x : safe.x, axis === 'y' ? hit.y : safe.y, axis === 'z' ? hit.z : safe.z));
      if (!axes.length) axes = moving;
      for (const axis of axes) {
        const component = v[`v${axis}`];
        if (!blockedAxes.has(axis)) closing[axis] = component;
        blockedAxes.add(axis);
        // Map edges and the sky ceiling stop motion without crash damage.
        if (!boundary && !ceiling) crashSquared += component * component;
        v[`v${axis}`] = 0;
      }
      target = Object.fromEntries(['x','y','z'].map(axis => [axis, blockedAxes.has(axis) ? v[axis] : target[axis]]));
    }
    if (contact && !stopped) {
      const landingFloor = this.placement(v, v.x, v.z);
      const landing = blockedAxes.has('y') && closing.y <= 0 && landingFloor != null && Math.abs(landingFloor - v.y) < 0.2;
      const impact = Math.sqrt(crashSquared);
      const gentle = landing && impact <= (fixedWing ? 10.5 : 6.5) && Math.abs(v.pitch) < (fixedWing ? 0.48 : 0.4) && Math.abs(v.roll) < (fixedWing ? 0.58 : 0.5);
      const firmRollout = fixedWing && landing && !gentle && impact <= 16 && Math.abs(v.roll) < 0.7;
      if (landing) { v.y = landingFloor; v.vy = 0; v.grounded = true; }
      // A firm jet touchdown bleeds speed into a roll-out; a severe crash stops dead.
      if (firmRollout) { v.vx *= 0.55; v.vz *= 0.55; }
      else if (landing && !gentle) { v.vx = 0; v.vz = 0; }
      v.speed = v.airspeed = fixedWing ? Math.hypot(v.vx, v.vy, v.vz) : Math.hypot(v.vx, v.vz);
      // Taxi bumps below the pedestrian-nudge speed are scrapes; glancing jet grazes are forgiving.
      const threshold = taxiing ? VEHICLE_LIFECYCLE.plainCollisionSafeSpeed : fixedWing ? (firmRollout ? 10.5 : 7) : 4;
      const span = fixedWing ? (firmRollout ? 14 : 18) : 12;
      if (!gentle && impact > threshold) this.damage(v.id, def.hp * clamp((impact - threshold) / span, 0, 1), null,
        { cls: 'collision', impactVelocity: approach });
    }
    if (v.hp <= 0) return;
    if (fixedWing && edgeScrape && !v.grounded && Math.hypot(v.vx, v.vz) > 1) {
      // The map edge stops only the outward axis, so a jet that met it nose
      // first would slide along it with the nose still in the wall: no
      // airflow, no control authority, stalled for good. The fin swings the
      // nose into the remaining (along-edge) motion instead.
      const along = Math.atan2(-v.vx, -v.vz), yaw = v.yaw + clamp(angleDelta(along, v.yaw), -1.5 * dt, 1.5 * dt);
      if (this.easePose(v, { yaw }, dt, driver)) v.yawRate = 0;
    }
    const supported = this.placement(v, v.x, v.z);
    v.grounded = supported != null && Math.abs(v.y - supported) < contactGap() && v.vy <= 0.2 && v.vy >= -4;
    if (v.grounded) { v.y = supported; v.vy = Math.max(0, v.vy); }
    // A hull still leaning onto smooth ground stays awake (asleep).
    if (slope && (v.pitch !== safeAttitude.pitch || v.roll !== safeAttitude.roll)) v.sleepRevision = null;
    if (p) this.sync(p, v);
  }

  // ---- ground -------------------------------------------------------------------

  /** Blocked by a wall: keep the tangential axis motion (voxel walls are axis aligned). */
  wallSlide(v, x, z) {
    let best = null;
    for (const [cx, cz] of [[x, v.z], [v.x, z]]) {
      const length = Math.hypot(cx - v.x, cz - v.z);
      if (length < 1e-6) continue;
      const floor = this.placement(v, cx, cz);
      if (floor == null && !this.clearHull(v, cx, v.y, cz)) continue;
      if (!best || length > best.length) best = { x: cx, z: cz, floor, length };
    }
    return best;
  }
  advanceGround(v, p, controls, dt) {
    const def = VEHICLE_RULES[v.type], handling = vehicleDef(v).handling, driver = this.momentumDriver(v, p);
    const previous = { x: v.x, y: v.y, z: v.z, yaw: v.yaw }, startSpeed = v.speed;
    // Broken tracks stop the hull outright (no drive, no pivot); a damaged engine caps the drive.
    const now = this.nowMs(), tracks = v.subsystems && subsystemBroken(v, 'tracks', now);
    const drive = (v.disabled ? VEHICLE_DAMAGE_RULES.disabledDrive : 1)
      * (tracks ? 0 : v.subsystems && subsystemBroken(v, 'engine', now) ? TANK_SUBSYSTEMS.engine.drive : 1);
    // Deeper water than the hull wades (WADE_RULES): the engine floods, the hull only crawls.
    const flooded = this.flooded(v);
    GROUND_STEPPERS[handling](v, { throttle: controls.throttle * (flooded ? 0 : drive), steer: tracks ? 0 : controls.steer, brake: controls.brake }, dt, def, handling === 'wheeled' ? groundTune(v) : null);
    if (flooded && Math.abs(controls.throttle) > 0.05 && !tracks) v.speed = Math.sign(controls.throttle) * Math.min(WADE_RULES.crawl, Math.abs(controls.throttle) * WADE_RULES.crawl);
    else if (flooded) v.speed = clamp(v.speed, -WADE_RULES.crawl, WADE_RULES.crawl);
    if (v.sortieLimit > 0) v.speed = clamp(v.speed, -v.sortieLimit, v.sortieLimit);
    v.flooded = flooded;
    // A driverless hull at rest with no body in reach: its collision pass is a
    // pure function of the fields, terrain and nearby hulls it reads, so when
    // they all equal the previous pass's inputs, that pass's result is reused.
    const restable = !p && controls.throttle === 0 && v.speed === 0 && !this.fallSpeeds.has(v.id) && !this.infantryNear(v);
    if (restable && this.replayRest(v, 'ground', previous, dt)) return;
    const memo = restable ? this.beginRest(v, 'ground', previous, dt) : null;
    this.moveGround(v, previous, controls, def, driver, dt, startSpeed);
    if (memo) this.endRest(v, memo);
    else this.restMemos.delete(v);
  }
  /**
   * Water (m) standing over a ground hull's floor at its centre: top of the
   * highest water voxel in that column minus its y, or a running flood
   * field's level there when it stands higher (shared/world/flood-field.js).
   */
  waterDepth(v) {
    const world = this.engine.world, bx = Math.floor(v.x), bz = Math.floor(v.z);
    let y = Math.floor(v.y + 0.05), top = null;
    while (y < (world.dimensions?.sy ?? 80) && world.getBlock(bx, y, bz) === MC_WATER) top = ++y;
    const voxel = top == null ? 0 : top - v.y;
    const level = world.flood?.active ? world.flood.level(v.x, v.z) : NaN;
    return level === level ? Math.max(voxel, level - v.y) : voxel;
  }
  /**
   * Move a ground hull by (dx, dz) without driving it (a flood carrying a
   * jeep): the full step, else either axis alone, wherever it fits and has
   * support or room to fall. Returns true when it moved.
   */
  drift(v, dx, dz) {
    if (!(v.hp > 0) || isAircraft(v.type) || !(Math.abs(dx) + Math.abs(dz) > 1e-6)) return false;
    for (const [x, z] of [[v.x + dx, v.z + dz], [v.x + dx, v.z], [v.x, v.z + dz]]) {
      if (x === v.x && z === v.z) continue;
      const floor = this.placement(v, x, z);
      if (floor == null && !this.clearHull(v, x, v.y, z)) continue;
      v.x = x; v.z = z;
      if (floor != null && floor >= v.y - 1e-8) v.y = floor;
      return true;
    }
    return false;
  }
  /** True while a ground hull stands deeper than it wades (WADE_RULES.depth by type; hulls without a depth never flood). */
  flooded(v) {
    const limit = WADE_RULES.depth[v.type];
    return Number.isFinite(limit) && this.waterDepth(v) > limit;
  }
  /** Ignore small changes on smooth slopes. Only scan for loose blocks when
   * a step would otherwise lift a moving, grounded tank. */
  rollingOverStep(v, floor) {
    return v.type === 'tank' && floor != null && floor - v.y > 0.15
      && Math.abs(v.speed) >= VEHICLE_RAM.tank.classes.brush && !this.fallSpeeds.has(v.id);
  }
  moveGround(v, previous, controls, def, driver, dt, startSpeed = v.speed) {
    const driveSpeed = v.speed;
    if (!this.clearHull(v, v.x, v.y, v.z) && !this.rideUp(v, v.yaw !== previous.yaw)) {
      v.yaw = previous.yaw;
      v.yawRate = 0;
      v.leftTrackSpeed = v.rightTrackSpeed = v.speed;
    }
    if (v.hp <= 0) return;
    const dir = vehicleDirection(v.yaw), x = v.x + dir[0] * v.speed * dt, z = v.z + dir[2] * v.speed * dt;
    let floor = this.placement(v, x, z), open = floor != null || this.clearHull(v, x, v.y, z), held = false;
    const stepping = this.rollingOverStep(v, floor);
    // A glancing hit (normal share under RAM_RULES.glancingNormal) scrapes along walls and only breaks brush.
    let slide;
    if ((!open || stepping) && v.speed !== 0) {
      const travel = Math.abs(v.speed) * dt;
      slide = !open && travel > 1e-6 ? this.wallSlide(v, x, z) : null;
      const glancing = !!slide && 1 - (slide.length / travel) ** 2 < RAM_RULES.glancingNormal ** 2;
      const outcome = stepping ? this.ramVoxels(v, x, z, VEHICLE_RAM.tank, false, { stepping })
        : this.ramAhead(v, x, z, controls, startSpeed, dt, glancing);
      if (v.hp <= 0) return;
      if (outcome === 'clear') {
        floor = this.placement(v, x, z);
        open = floor != null || this.clearHull(v, x, v.y, z);
        slide = undefined;
      } else if (outcome === 'hold') {
        open = false;
        held = true;
      }
    }
    if(open) {
      Object.assign(v,{x,z});
      v.y=this.settle(v,floor,dt);
      v.scraping=false;
    } else if (held) {
      // Breaking through: this tick's block cap is spent, so the hull waits in place with its speed.
      v.y=this.settle(v,this.placement(v,v.x,v.z),dt);
    } else {
      // A ram that broke nothing left the speed and the slide probe untouched.
      const travel = Math.abs(v.speed) * dt;
      if (slide === undefined) slide = travel > 1e-6 ? this.wallSlide(v, x, z) : null;
      const impact=Math.abs(v.speed), threshold=Math.max(8,def.speed*0.55);
      const crash = WALL_CRASH_RULES[v.type], crashHp = def.hp * (crash?.maxShare ?? 1);
      // Another hull in the way is no wall: the crash is shared by mass.
      const hullHit = this.hullCrash(v, x, z, dir, driver);
      if (slide) {
        const normal = Math.sqrt(Math.max(0, 1 - (slide.length / travel) ** 2)), normalImpact = impact * normal;
        Object.assign(v, { x: slide.x, z: slide.z });
        v.y = this.settle(v, slide.floor, dt);
        if (!hullHit && !v.scraping && normalImpact > threshold) this.damage(v.id, crashHp*clamp((normalImpact-threshold)/(def.speed-threshold),0,1), null, { cls: 'collision',
          impactVelocity: { vx: dir[0]*impact, vy: -(this.fallSpeeds.get(v.id)||0), vz: dir[2]*impact } });
        v.speed *= Math.exp(-WALL_SLIDE_RULES.scrape * normal * dt);
        v.scraping = true;
      } else {
        // A hard head-on hit rebounds (WALL_CRASH_RULES.bounce); a soft one stops dead.
        const rebound = !hullHit && impact > threshold ? -v.speed * (crash?.bounce ?? 0) : 0;
        v.speed=rebound; v.leftTrackSpeed= rebound - v.yawRate * (def.width || 0) / 2; v.rightTrackSpeed= rebound + v.yawRate * (def.width || 0) / 2;
        if(!hullHit && impact>threshold && !v.scraping)this.damage(v.id,crashHp*clamp((impact-threshold)/(def.speed-threshold),0,1),null,{cls:'collision',
          impactVelocity:{vx:dir[0]*impact,vy:-(this.fallSpeeds.get(v.id)||0),vz:dir[2]*impact}});
        v.scraping = false;
        v.y=this.settle(v,this.placement(v,v.x,v.z),dt);
      }
    }
    if(v.hp<=0)return;
    if (!this.resolveInfantry(v, previous, driver, dt)) {
      Object.assign(v, previous);
      rest(v);
      this.fallSpeeds.delete(v.id);
    }
    // Keep both tracks in phase with the speed after the impact, even on
    // the last substep sent to the client.
    if (v.type === 'tank' && v.speed !== driveSpeed) {
      const turn = v.yawRate * def.width * 0.5;
      v.leftTrackSpeed = v.speed - turn;
      v.rightTrackSpeed = v.speed + turn;
    }
    Object.assign(v,{vx:(v.x-previous.x)/dt,vy:(v.y-previous.y)/dt,vz:(v.z-previous.z)/dt});
    // A disabled hull that cannot move under throttle reports immobilized.
    if (v.disabled && Math.abs(controls.throttle) > 0.1 && Math.hypot(v.x - previous.x, v.z - previous.z) < 0.02 * dt) v.stuckFor += dt;
    else v.stuckFor = 0;
    if (this.engine.mode?.policy?.choir) haulOutOfPit(this, v, controls, previous, dt);
  }
  /** Damage a ground hull and every hull blocking its pose (x, z) by each
   * one's share of the closing speed (HULL_CRASH_RULES). True when a hull,
   * not only voxels, blocks the pose; the wall crash is then skipped. */
  hullCrash(v, x, z, dir, driver) {
    const rules = VEHICLE_RULES[v.type], H = HULL_CRASH_RULES, hull = hullFootprint(v.type, x, z, v.yaw);
    const mv = VEHICLE_MASS[v.type] ?? 1, vx = dir[0] * v.speed, vz = dir[2] * v.speed;
    let blocked = false;
    if (this.hullCrashes.size > 64) for (const [key, at] of this.hullCrashes) if (this.contactClock - at >= H.pairSeconds) this.hullCrashes.delete(key);
    for (const other of this.vehicles.values()) {
      if (other === v || other.id === v.id || !blocksHulls(other)) continue;
      const or = VEHICLE_RULES[other.type];
      if (Math.hypot(x - other.x, z - other.z) > rules.radius + or.radius + or.height) continue;
      let nx, nz;
      if (isAircraft(other.type)) {
        const box = vehicleHullParts(v, x, v.y, z, v.yaw)[0];
        if (!vehicleHullParts(other).some(part => hullBoxesOverlap(box, part))) continue;
        const d = Math.hypot(other.x - x, other.z - z) || 1;
        nx = (other.x - x) / d; nz = (other.z - z) / d;
      } else {
        if (!(v.y < other.y + or.height && other.y < v.y + rules.height)) continue;
        const contact = footprintContact(hull, hullFootprint(other.type, other.x, other.z, other.yaw));
        if (!contact) continue;
        nx = contact.nx; nz = contact.nz;
      }
      blocked = true;
      const otherIn = -((other.vx || 0) * nx + (other.vz || 0) * nz), closing = vx * nx + vz * nz + otherIn;
      const key = v.id < other.id ? `${v.id}|${other.id}` : `${other.id}|${v.id}`;
      if (!(closing > H.safeSpeed) || this.contactClock - (this.hullCrashes.get(key) ?? -Infinity) < H.pairSeconds) continue;
      this.hullCrashes.set(key, this.contactClock);
      const mo = VEHICLE_MASS[other.type] ?? 1, live = other.hp > 0, friendly = live && other.team === v.team;
      const scale = friendly ? H.friendlyScale : 1, otherDriver = live ? this.momentumDriver(other) : null;
      const share = (hit, deltaV) => scale * vehicleMaxHp(hit) * clamp((deltaV - H.safeSpeed) / (H.fullSpeed - H.safeSpeed), 0, 1);
      const impactVelocity = { vx: nx * closing, vy: 0, vz: nz * closing };
      // The struck hull is credited to the rammer; the rammer only to a hull that drove into it.
      if (live) this.damage(other.id, share(other, closing * mv / (mv + mo)), friendly ? null : driver,
        { cls: 'collision', impactVelocity });
      if (v.hp > 0) this.damage(v.id, share(v, closing * mo / (mv + mo)), !friendly && otherIn > H.creditSpeed ? otherDriver : null,
        { cls: 'collision', impactVelocity: { vx: -impactVelocity.vx, vy: 0, vz: -impactVelocity.vz } });
    }
    return blocked;
  }
  infantryNear(v) {
    for (const body of this.engine.entities.values()) if (this.infantryInReach(v, body)) return true;
    return false;
  }

  // ---- ramming ------------------------------------------------------------------

  /** Map areas a ram never breaks: the HQ bases and the flag pads (mapMeta.conquest). */
  ramGuardZones() {
    const conquest = this.engine.mapMeta?.conquest, zones = [];
    for (const base of Object.values(conquest?.bases ?? {})) if (Number.isFinite(base?.x) && Number.isFinite(base?.z) && base.radius > 0)
      zones.push({ x: base.x, z: base.z, r2: (base.radius + RAM_RULES.baseGuardMargin) ** 2 });
    for (const flag of conquest?.flags ?? []) if (Number.isFinite(flag?.x) && Number.isFinite(flag?.z))
      zones.push({ x: flag.x, z: flag.z, r2: RAM_RULES.flagGuardRadius ** 2 });
    return zones;
  }
  ramGuarded(bx, bz) {
    for (const zone of this.ramGuards ?? []) if ((bx + 0.5 - zone.x) ** 2 + (bz + 0.5 - zone.z) ** 2 < zone.r2) return true;
    return false;
  }
  /** 'clear' means the scene changed and the target pose must be rechecked.
   * 'hold' waits for the next tick's block budget. Null leaves the hull blocked. */
  ramAhead(v, x, z, controls, startSpeed, dt, glancing = false) {
    const ram = VEHICLE_RAM[v.type];
    if (!ram) return null;
    const voxels = this.ramVoxels(v, x, z, ram, glancing, { controls, dt });
    if (voxels !== 'free') return voxels;
    return this.pushWrecks(v, x, z, ram, controls, startSpeed, dt) ? 'clear' : null;
  }
  /** Exclude suspended decks and continuous floors. A loose step rests on
   * the ground and doesn't belong to any solid 2x2 patch at its own level. */
  looseStep(x, y, z) {
    const world = this.engine.world, d = world.dimensions;
    if (d && (x <= 0 || z <= 0 || x >= d.sx - 1 || z >= d.sz - 1)) return false;
    if (!isSolidBlock(world.getBlock(x, y - 1, z))) return false;
    for (let dx = -1; dx <= 1; dx += 2) {
      if (!isSolidBlock(world.getBlock(x + dx, y, z))) continue;
      for (let dz = -1; dz <= 1; dz += 2) {
        if (isSolidBlock(world.getBlock(x, y, z + dz)) && isSolidBlock(world.getBlock(x + dx, y, z + dz))) return false;
      }
    }
    return true;
  }
  /** A driver pinned against a fence can keep pushing. Only continuous
   * contact with the same cell counts, and it never adds speed to the hull. */
  pressObstacle(v, x, y, z, controls, dt) {
    if (!v.engineOn || v.occupantId == null || v.disabled || v.flooded || this.fallSpeeds.has(v.id)
        || controls?.brake || !(Math.abs(controls?.throttle) > 0.5) || controls.throttle * v.speed <= 0
        || this.engine.contexts?.projectiles?.canAffectWorld?.() === false) return 0;
    const prior = this.trackPressure.get(v), sign = Math.sign(v.speed);
    const continuous = prior && prior.driver === v.occupantId && prior.sign === sign
      && prior.x === x && prior.y === y && prior.z === z && Math.abs(this.contactClock - prior.at - dt) < 1e-6;
    const load = Math.min(VEHICLE_RAM.tank.classes.wood,
      (continuous ? prior.load : 0) + VEHICLE_RULES.tank.acceleration * Math.abs(controls.throttle) * dt);
    this.trackPressure.set(v, { x, y, z, driver: v.occupantId, sign, at: this.contactClock, load });
    return load;
  }
  /** Resolve the target volume by material and speed. A tank can shatter a
   * window beside a solid pillar; the remaining pillar still blocks movement.
   * All removals use destroyBlock for the block delta, events and support checks. */
  ramVoxels(v, x, z, ram, glancing = false, { controls, dt, stepping = false } = {}) {
    const rules = VEHICLE_RULES[v.type], world = this.engine.world, d = world.dimensions, hull = hullFootprint(v.type, x, z, v.yaw);
    if (d && (hull.minX < 0 || hull.minZ < 0 || hull.maxX > d.sx || hull.maxZ > d.sz || v.y < 0 || v.y + rules.height > d.sy)) return null;
    const speed = Math.abs(v.speed), cells = footprintCells(hull), tank = v.type === 'tank';
    let found = null, blocked = false, pressure;
    const field = this.groundView();
    // Over smooth ground the box that meets things is tilted and rides up onto the
    // surface (clearHull): ram what that box covers, or a branch over its raised
    // end stops the hull like masonry.
    const plane = this.groundPlane(v, v.y, hull, v.yaw, cells);
    let lift = 0;
    if (plane) for (let i = 0; i < cells.length; i += 2) {
      if (plane.field.topY(cells[i], cells[i + 1]) >= 0) lift = Math.max(lift, floorOver(planeCell(plane, hull, cells, i), plane.c));
    }
    for (let i = 0; i < cells.length; i += 2) {
      const bx = cells[i], bz = cells[i + 1];
      let bottom = Math.floor(v.y + 0.03), top = Math.floor(v.y + rules.height - 0.01);
      if (plane) {
        const cell = planeCell(plane, hull, cells, i);
        bottom = Math.max(plane.field.topY(bx, bz) + 1, Math.floor(cell.low + plane.c + lift + 0.03));
        top = Math.floor(cell.high + plane.c + lift + rules.height - 0.01);
      }
      if (stepping) top = bottom;
      for (let by = bottom; by <= top; by++) {
        const type = world.getBlock(bx, by, bz);
        // The terrain under a smooth surface is ground to drive on, never something to break.
        if (!isSolidBlock(type) || field && by <= field.topY(bx, bz)) continue;
        const kind = RAM_CLASS[type], need = glancing && kind !== 'brush' ? undefined : ram.classes[kind];
        // Invasion walls and turrets stop a hull; their own health decides when they fall.
        let breaks = need != null && by > 0 && !this.ramGuarded(bx, bz) && !this.engine.mode?.policy?.structures?.atCell?.(bx, by, bz);
        // A wall at one corner must not open a hole in a deck at another.
        if (breaks && tank && by === bottom && (stepping || !isSolidBlock(world.getBlock(bx, by + 1, bz))))
          breaks = this.looseStep(bx, by, bz);
        if (breaks && !(speed >= need)) {
          const soft = tank && !stepping && !glancing && (kind === 'brush' || kind === 'wood');
          if (soft) pressure ??= this.pressObstacle(v, bx, by, bz, controls, dt);
          breaks = soft && pressure >= need;
        }
        if (!breaks) {
          if (by === bottom) continue;
          if (!tank) return null;
          blocked = true;
          continue;
        }
        (found ??= []).push({ x: bx, y: by, z: bz, type, d: (bx + 0.5 - v.x) ** 2 + (bz + 0.5 - v.z) ** 2 });
      }
    }
    if (!found) return blocked ? null : 'free';
    const port = this.engine.contexts?.projectiles;
    if (typeof port?.destroyBlock !== 'function' || port.canAffectWorld?.() === false) return null;
    if (v.ramTickId !== this.ramTickId) { v.ramTickId = this.ramTickId; v.ramTickLeft = ram.perTick; }
    const clock = this.contactClock;
    v.ramBudget = Math.min(ram.burst, (v.ramBudget ?? ram.burst) + Math.max(0, clock - (v.ramBudgetAt ?? clock)) * ram.refill);
    v.ramBudgetAt = clock;
    const allowed = Math.min(v.ramTickLeft, Math.floor(v.ramBudget));
    // Out of blocks for this tick: wait for the next. Out of budget: the wall stops it.
    if (allowed <= 0) return !blocked && v.ramBudget >= 1 ? 'hold' : null;
    found.sort((a, b) => a.d - b.d || a.y - b.y);
    let broken = 0, hardness = 0, harm = 0;
    for (const block of found) {
      if (broken >= allowed) break;
      if (!port.destroyBlock(block.x, block.y, block.z, v.occupantId ?? null)) continue;
      const h = RAM_HARDNESS[block.type] ?? BLOCK_HARDNESS[block.type] ?? 0;
      broken++; hardness += h; harm += Math.max(0, h - ram.armor);
    }
    if (!broken) return null;
    v.ramTickLeft -= broken; v.ramBudget -= broken;
    v.speed = Math.sign(v.speed) * Math.max(0, speed - hardness * RAM_RULES.speedLoss / VEHICLE_MASS[v.type]);
    if (harm > 0) {
      const dir = vehicleDirection(v.yaw), sign = Math.sign(v.speed) || 1;
      this.damage(v.id, harm * RAM_RULES.damage, null, { cls: 'collision', impactVelocity: { vx: dir[0] * speed * sign, vy: 0, vz: dir[2] * speed * sign } });
    }
    // Re-test a partial impact against the surviving pillar immediately.
    return blocked || broken === found.length ? 'clear' : 'hold';
  }
  /** Shove the ground wrecks in the target hull volume out of the way. The
   * impact is perfectly inelastic along the contact normal (mass ratio); while
   * the driver keeps throttling, VEHICLE_RAM.pushForce keeps shoving, and the
   * wreck's own ground friction (slideWreck) brakes the pair. Neither hull ever
   * ends faster than the pusher alone. False leaves the hull blocked: a live
   * hull, an aircraft, a too-heavy wreck, a glancing contact, or a wreck that
   * cannot move (wall, another hull, a pinned body). */
  pushWrecks(v, x, z, ram, controls, startSpeed, dt) {
    const speed = v.speed, sign = Math.sign(speed);
    if (!sign) return false;
    const rules = VEHICLE_RULES[v.type], hull = hullFootprint(v.type, x, z, v.yaw), dir = vehicleDirection(v.yaw);
    const W = WRECK_PUSH_RULES, mp = VEHICLE_MASS[v.type], mx = dir[0] * sign, mz = dir[2] * sign;
    const plans = [];
    for (const w of this.vehicles.values()) {
      if (w === v || w.id === v.id || !blocksHulls(w)) continue;
      const wr = VEHICLE_RULES[w.type];
      if (Math.hypot(x - w.x, z - w.z) > rules.radius + wr.radius + wr.height) continue;
      if (isAircraft(w.type)) {
        const box = vehicleHullParts(v, x, v.y, z, v.yaw)[0];
        if (vehicleHullParts(w).some(part => hullBoxesOverlap(box, part))) return false;
        continue;
      }
      const footprint = hullFootprint(w.type, w.x, w.z, w.yaw);
      if (!(v.y < w.y + wr.height && w.y < v.y + rules.height) || !footprintsOverlap(hull, footprint)) continue;
      const mw = VEHICLE_MASS[w.type];
      if (!solidWreck(w) || !(mw <= ram.maxPushMass)) return false;
      const contact = footprintContact(hull, footprint);
      if (!contact) continue;
      const along = mx * contact.nx + mz * contact.nz;
      if (!(along >= W.minAlignment)) return false;
      const vn0 = Math.max(0, startSpeed * sign) * along, vn1 = Math.abs(speed) * along;
      const wn = Math.max(0, (w.vx || 0) * contact.nx + (w.vz || 0) * contact.nz);
      const force = controls.throttle * sign > 0 ? ram.pushForce : mp * Math.min(0, vn1 - vn0) / dt;
      const u = Math.min(vn1, W.maxSpeed, (mp * vn0 + mw * wn + force * dt) / (mp + mw));
      if (!(u >= W.minSpeed)) return false;
      const reach = contact.depth + 1e-3, nx = w.x + contact.nx * reach, nz = w.z + contact.nz * reach;
      const floor = this.placement(w, nx, nz);
      if (floor == null && !this.clearHull(w, nx, w.y, nz)) return false;
      plans.push({ w, nx, nz, floor, u, wn, contact, along, vn1 });
    }
    if (!plans.length) return false;
    for (const plan of plans) {
      const w = plan.w;
      plan.before = { x: w.x, y: w.y, z: w.z, yaw: w.yaw };
      Object.assign(w, { x: plan.nx, z: plan.nz });
      if (plan.floor != null && plan.floor > w.y) w.y = plan.floor;
      // A body the wreck cannot push aside (pinned against a wall) stops the shove.
      if (this.infantryNear(w) && !this.resolveInfantry(w, plan.before, null, dt)) {
        for (const moved of plans) { if (moved.before) Object.assign(moved.w, moved.before); if (moved === plan) break; }
        return false;
      }
    }
    let loss = 0;
    for (const { w, contact, u, wn, along, vn1 } of plans) {
      w.vx = (w.vx || 0) + (u - wn) * contact.nx; w.vz = (w.vz || 0) + (u - wn) * contact.nz;
      w.wreckRestRevision = null; this.restMemos.delete(w);
      loss = Math.max(loss, (vn1 - u) / along);
    }
    v.speed = sign * Math.max(0, Math.abs(speed) - loss);
    return true;
  }
  /** A shoved ground wreck slides with WRECK_PUSH_RULES friction, along a wall
   * when it meets one, and stops dead when it cannot move. True while sliding. */
  slideWreck(w, dt) {
    const W = WRECK_PUSH_RULES, vx = w.vx || 0, vz = w.vz || 0, speed = Math.hypot(vx, vz);
    const next = Math.max(0, Math.min(W.maxSpeed, speed) - W.friction * W.gravity * dt);
    if (!(next > 0)) { w.vx = w.vz = 0; return false; }
    const fx = vx * next / speed, fz = vz * next / speed, x = w.x + fx * dt, z = w.z + fz * dt;
    const before = { x: w.x, y: w.y, z: w.z, yaw: w.yaw };
    for (const [cx, cz, kx, kz] of [[x, z, 1, 1], [x, w.z, 1, 0], [w.x, z, 0, 1]]) {
      if (cx === w.x && cz === w.z) continue;
      if (this.placement(w, cx, cz) == null && !this.clearHull(w, cx, w.y, cz)) continue;
      Object.assign(w, { x: cx, z: cz });
      if (this.infantryNear(w) && !this.resolveInfantry(w, before, null, dt)) { Object.assign(w, before); break; }
      w.vx = fx * kx; w.vz = fz * kz;
      return true;
    }
    w.vx = w.vz = 0;
    return false;
  }
  /** The block revision of the ground a hull at (x, z) can touch: a crater elsewhere does not wake it. */
  groundRevision(v) {
    const rules = VEHICLE_RULES[v.type], reach = rules.radius + rules.height + 4;
    return this.engine.revisionNear ? this.engine.revisionNear(v.x, v.z, reach) : this.engine.blockRevision ?? 0;
  }
  /** Solid hulls a resting hull's collision pass can touch, with their poses. */
  restNeighbors(v, list = null) {
    const own = VEHICLE_RULES[v.type], reach = own.radius + own.height + 2;
    let j = 0;
    for (const other of this.vehicles.values()) {
      if (other === v || distantHull(other, v.x, v.z) || other.id === v.id || !blocksHulls(other)) continue;
      const rules = VEHICLE_RULES[other.type];
      if (Math.hypot(v.x - other.x, v.z - other.z) > reach + rules.radius + rules.height) continue;
      if (!list) { (this.neighborScratch ??= []).push(other, other.x, other.y, other.z, other.yaw, other.pitch, other.roll, other.gearDown); continue; }
      if (list[j] !== other || !Object.is(list[j+1], other.x) || !Object.is(list[j+2], other.y) || !Object.is(list[j+3], other.z)
        || !Object.is(list[j+4], other.yaw) || !Object.is(list[j+5], other.pitch) || !Object.is(list[j+6], other.roll) || list[j+7] !== other.gearDown) return false;
      j += 8;
    }
    if (list) return j === list.length;
    const result = this.neighborScratch; this.neighborScratch = null;
    return result ?? [];
  }
  beginRest(v, kind, previous, dt) {
    const fields = kind === 'ground' ? GROUND_REST_INPUTS : WRECK_REST_INPUTS;
    return { kind, dt, world: this.engine.world, revision: this.groundRevision(v), hp: v.hp, touches: this.infantryTouches,
      pre: previous ? [previous.x, previous.y, previous.z, previous.yaw] : null, inputs: readFields(v, fields), neighbors: this.restNeighbors(v), outputs: null };
  }
  endRest(v, memo) {
    if (!Object.is(v.hp, memo.hp) || memo.touches !== this.infantryTouches || this.fallSpeeds.has(v.id)) { this.restMemos.delete(v); return; }
    // Already matched input fields need writing only when the pass changed
    // them. A settled hull usually has nothing to write back at all.
    const ground = memo.kind === 'ground', inputs = ground ? GROUND_REST_INPUTS : WRECK_REST_INPUTS;
    const writes = [];
    for (const field of ground ? GROUND_REST_OUTPUTS : WRECK_REST_OUTPUTS) {
      const i = inputs.indexOf(field);
      if (i < 0 || !Object.is(memo.inputs[i], v[field])) writes.push(field, v[field]);
    }
    memo.outputs = writes;
    this.restMemos.set(v, memo);
  }
  replayRest(v, kind, previous, dt) {
    const memo = this.restMemos.get(v);
    if (!memo || memo.kind !== kind || memo.dt !== dt || memo.world !== this.engine.world || memo.revision !== this.groundRevision(v)) return false;
    if (previous && !(Object.is(memo.pre[0], previous.x) && Object.is(memo.pre[1], previous.y) && Object.is(memo.pre[2], previous.z) && Object.is(memo.pre[3], previous.yaw))) return false;
    if (!fieldsMatch(v, kind === 'ground' ? GROUND_REST_INPUTS : WRECK_REST_INPUTS, memo.inputs) || !this.restNeighbors(v, memo.neighbors)) return false;
    for (let i = 0; i < memo.outputs.length; i += 2) {
      const field = memo.outputs[i], value = memo.outputs[i + 1];
      if (value !== undefined || Object.hasOwn(v, field)) v[field] = value;
    }
    return true;
  }
  runover(v, victim, driver, impactSpeed) {
    // Iron Choir units are run over or rammed by stepUnitContacts (vehicles-invasion.js).
    if (victim.unitBody) return;
    const key = `${v.id}:${victim.id}`, prior = this.infantryContacts.get(key);
    const renewed = !prior || this.contactClock - prior.lastContact > RUNOVER_RULES.separateSeconds;
    const contact = prior || { vehicleId: v.id, playerId: String(victim.id), lastDamage: -Infinity };
    contact.lastContact = this.contactClock;
    this.infantryContacts.set(key, contact);
    if (!(impactSpeed >= RUNOVER_RULES.minSpeed) || !driver || driver === victim
        || driver.state !== 'alive' || this.engine.entities.get(String(driver.id)) !== driver
        || this.engine.mode?.canFire?.(driver) === false
        || this.teamOf(driver) === this.teamOf(victim)
        || this.engine.mode?.canDamage?.(driver, victim) === false
        || (!renewed && Number.isFinite(contact.lastDamage))
        || this.contactClock - contact.lastDamage < RUNOVER_RULES.cooldownSeconds
        || typeof victim.takeDamage !== 'function') return;
    const damage = Math.min(RUNOVER_RULES.maxDamage, 12 + (impactSpeed - RUNOVER_RULES.minSpeed) * 8);
    contact.lastDamage = this.contactClock;
    const lethal = victim.takeDamage(damage, false, driver, 'vehicle');
    this.engine.tickEvents?.push(evHit(driver.id, victim.id, damage, false,
      [victim.x, victim.y + 0.8, victim.z], victim.lastDamage));
    if (lethal) this.engine.killPlayer?.(victim, driver, 'vehicle', false);
  }

  // ---- tick ---------------------------------------------------------------------

  step(dt) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this.nowMs();
    // Fixed maximum substep prevents thin voxel walls being crossed at low rates.
    const duration=Math.min(dt,0.25), steps=Math.ceil(duration*120), h=duration/steps;
    // Each hull's VEHICLE_RAM.perTick block cap restarts with every server tick.
    this.ramTickId = (this.ramTickId || 0) + 1;
    for(let i=0;i<steps;i++) this.advance(h);
    if (this.engine.mode?.policy?.choir) stepUnitContacts(this);
    for (const v of this.vehicles.values()) {
      if (!(v.hp > 0)) continue;
      // Walkers and emplacements (the mortar's level baseplate) keep their own attitude and never go home.
      const handling = vehicleDef(v).handling;
      const own = handling === 'walker' || handling === 'emplacement' || handling === 'drone';
      if (!own) this.updateAttitude(v, duration);
      this.mounts.step(v, duration);
      if (!own) this.checkAbandoned(v, duration);
      if (v.hp > 0) this.syncCrew(v);
    }
    this.titans?.step(duration);
    this.locks.step(duration);
    this.damageModel.flush();
    for (const p of this.engine.entities.values()) if (p.ghostVehicleId != null && !(p.ghostUntil > this.contactClock)) { p.ghostVehicleId = null; p.ghostUntil = 0; }
  }
  /** Ground hulls pitch and roll with the voxel support under them. */
  updateAttitude(v, dt) {
    if (isAircraft(v.type)) return;
    if (isBoatType(v.type)) return updateBoatAttitude(this, v, dt);
    const revision = this.groundRevision(v), seen = this.attitudeKeys.get(v);
    // An identical pose and revision rebuild the identical key string.
    if (!(seen && seen.key === v.attitudeKey && Object.is(seen.x, v.x) && Object.is(seen.y, v.y) && Object.is(seen.z, v.z)
        && Object.is(seen.yaw, v.yaw) && seen.revision === revision)) {
      const key = `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)},${v.yaw.toFixed(4)},${revision}`;
      if (key !== v.attitudeKey) {
        v.attitudeKey = key;
        v.attitudeTarget = groundAttitude(this.groundBlock, v.type, v.x, v.z, v.yaw, v.y);
      }
      this.attitudeKeys.set(v, { key, x: v.x, y: v.y, z: v.z, yaw: v.yaw, revision });
    }
    const target = v.attitudeTarget ?? { pitch: 0, roll: 0 }, blend = Math.min(1, dt * 12);
    const pitch = v.pitch, roll = v.roll;
    v.pitch = finite(v.pitch) + (target.pitch - finite(v.pitch)) * blend;
    v.roll = finite(v.roll) + (target.roll - finite(v.roll)) * blend;
    if (Math.abs(v.pitch - target.pitch) < 1e-4) v.pitch = target.pitch;
    if (Math.abs(v.roll - target.roll) < 1e-4) v.roll = target.roll;
    // The new tilt moves the floor of a hull on smooth ground: seat it again, so that no pose it is
    // published with digs in or hovers. A tilt with no clear seat (low overhead) is not taken.
    if ((v.pitch !== pitch || v.roll !== roll) && this.onSmooth(v)) {
      const floor = this.fallSpeeds.has(v.id) ? null : this.placement(v, v.x, v.z);
      if (floor != null && Math.abs(floor - v.y) < SMOOTH_HULL_RULES.rideUp) v.y = floor;
      else if (!this.clearHull(v, v.x, v.y, v.z)) {
        // Unless the old tilt has no seat either: then keeping it would hold the hull stuck.
        const next = { pitch: v.pitch, roll: v.roll };
        Object.assign(v, { pitch, roll });
        if (!this.clearHull(v, v.x, v.y, v.z)) Object.assign(v, next);
      }
    }
  }
  /** Crewless hulls far from their pad, undamaged for a while, return to it quietly. */
  checkAbandoned(v, dt) {
    if (this.crew(v).length) { v.crewlessFor = 0; return; }
    // An Invasion pad that stopped serving never pulls its hull home; the motor pool retires it.
    if (v.padHeld && v.spawn.flag) return;
    v.crewlessFor = (v.crewlessFor || 0) + dt;
    const rules = VEHICLE_LIFECYCLE;
    if (v.crewlessFor < rules.abandonSeconds || this.nowMs() - (v.lastDamagedAt ?? -Infinity) < rules.abandonUndamagedSeconds * 1000) return;
    const team = this.padTeam(v);
    if (team == null) return;
    const pad = this.padPosition(v, team);
    if (Math.hypot(v.x - pad.x, v.z - pad.z) <= rules.abandonDistance) return;
    for (const pose of this.padCandidates(v, pad)) if (this.canRespawn(v, pose)) { this.respawnAt(v, pose, team); return; }
  }
  advanceWreck(v, dt) {
    v.wreckAge += dt;
    // A boat wreck sinks onto the river bed (server/sim/boat.js).
    if (isBoatType(v.type)) return sinkBoatWreck(this, v, dt);
    if(!isAircraft(v.type)) {
      // A ground wreck keeps the hull's gravity: one killed mid-air or over its
      // own crater falls until it rests, then sleeps until terrain changes.
      const revision = this.groundRevision(v);
      if (v.wreckRestRevision === revision) return;
      // A shoved wreck (pushWrecks) slides on with ground friction first.
      const y = v.y, pitch = v.pitch, roll = v.roll, sliding = (v.vx || v.vz) ? this.slideWreck(v, dt) : false;
      v.y = this.settle(v, this.placement(v, v.x, v.z), dt);
      // A wreck shoved or dropped on smooth ground lies along it.
      if (!this.fallSpeeds.has(v.id) && this.onSmooth(v)) this.updateAttitude(v, 1);
      v.wreckRestRevision = !sliding && v.y === y && v.pitch === pitch && v.roll === roll && !this.fallSpeeds.has(v.id) ? revision : null;
      return;
    }
    // A wreck at rest replays its last sweep while its inputs are unchanged.
    const restable = !v.vx && !v.vy && !v.vz;
    if (restable && this.replayRest(v, 'wreck', null, dt)) return;
    const memo = restable ? this.beginRest(v, 'wreck', null, dt) : null;
    this.moveWreck(v, dt);
    if (memo) this.endRest(v, memo);
    else this.restMemos.delete(v);
  }
  moveWreck(v, dt) {
    const def=VEHICLE_RULES[v.type];
    v.vx=(v.vx || 0)*Math.exp(-0.12*dt); v.vz=(v.vz || 0)*Math.exp(-0.12*dt);
    v.vy=Math.max(-60,(v.vy || 0)-(def.gravity || 9.81)*dt);
    const start={x:v.x,y:v.y,z:v.z}, destination={x:v.x+v.vx*dt,y:v.y+v.vy*dt,z:v.z+v.vz*dt};
    const distance=Math.hypot(destination.x-start.x,destination.y-start.y,destination.z-start.z), steps=Math.max(1,Math.ceil(distance/0.16));
    let safe=start;
    for(let i=1;i<=steps;i++) {
      const point={x:start.x+(destination.x-start.x)*i/steps,y:start.y+(destination.y-start.y)*i/steps,z:start.z+(destination.z-start.z)*i/steps};
      if(!this.clearHull(v,point.x,point.y,point.z)) {
        let low=0,high=1;
        for(let j=0;j<20;j++) {
          const t=(low+high)/2;
          if(this.clearHull(v,safe.x+(point.x-safe.x)*t,safe.y+(point.y-safe.y)*t,safe.z+(point.z-safe.z)*t))low=t;else high=t;
        }
        v.x=safe.x+(point.x-safe.x)*low; v.y=safe.y+(point.y-safe.y)*low; v.z=safe.z+(point.z-safe.z)*low;
        v.vx=v.vy=v.vz=v.speed=v.airspeed=0;
        const floor=this.placement(v,v.x,v.z);
        v.grounded=floor!=null&&Math.abs(v.y-floor)<0.08;
        if(v.grounded)this.leanWreck(v);
        return;
      }
      Object.assign(v,point);safe=point;
    }
    v.grounded=false;v.speed=v.airspeed=Math.hypot(v.vx,v.vy,v.vz);
  }
  advance(dt) {
    this.contactClock += dt;
    for (const v of this.vehicles.values()) this.cleanCrew(v);
    for (const p of this.engine.entities.values()) if ((p.vehicleId || p.vehicleSeatId) && !this.seatFor(p)) this.release(p);
    for (const [key, contact] of this.infantryContacts) {
      const body = this.engine.entities.get(contact.playerId), v = this.vehicles.get(contact.vehicleId);
      if (!body || body.state !== 'alive' || body.vehicleId || !v || v.hp <= 0
          || this.contactClock - contact.lastContact > RUNOVER_RULES.cooldownSeconds * 2) this.infantryContacts.delete(key);
    }
    for(const v of this.vehicles.values()) {
      if(!(v.hp>0)) {
        if (v.padInactive) continue;
        // A hull its pad has yet to set down has no wreck.
        if (v.wreckAge !== Infinity) this.advanceWreck(v,dt);
        if (this.titans?.wreckDone(v) || this.mortars?.wreckDone(v) || this.fpv?.wreckDone(v)) { this.vehicles.delete(v.id); continue; }
        v.respawnIn=Math.max(0,v.respawnIn-dt);
        // A held pad (setPadHeld) takes the wreck away instead of respawning it.
        if(v.respawnIn===0) { if (v.padHeld) v.padInactive = true; else { const turn = this.padTurn(v, dt); if (turn) this.tryRespawn(v, turn); } }
        continue;
      }
      this.damageModel.step(v, dt);
      if (!(v.hp > 0)) continue;
      const p=this.seatOccupant(v, vehicleDriverSeat(v)?.id ?? 'driver');
      let input=p?.input || {};
      // A fresh human pilot of an airborne hull holds the stick neutral until
      // their client's first mounted packet (vehicleControlId) arrives.
      if (p && p.seatGraceUntil > this.contactClock && p.seatGraceVehicleId === v.id && input.vehicleControlId !== v.id) input = TAKEOVER_HOLD_INPUT;
      const handling = vehicleDef(v).handling;
      if (this.titans && handling === 'walker') { this.titans.advance(v, p, input, dt); if (v.hp > 0) this.syncCrew(v); continue; }
      if (handling === 'emplacement') { this.mortars?.advance(v, dt); if (v.hp > 0) this.syncCrew(v); continue; }
      if (handling === 'drone') { this.fpv?.advance(v, dt); continue; }
      const k=input.keys || {};
      const allowed = this.canOperate(p);
      v.engineOn=allowed;
      const throttle=allowed ? clamp(input.vehicleThrottle ?? ((k.f?1:0)-(k.b?1:0)),-1,1) : 0;
      if (handling === 'rotor' || handling === 'fixedwing') {
        const steer = allowed ? clamp(input.vehicleSteer ?? ((k.r?1:0)-(k.l?1:0)),-1,1) : 0;
        this.advanceAircraft(v, p, input, { allowed, throttle, steer, brake: allowed ? clamp(input.vehicleBrake ?? (k.crouch ? 1 : 0), 0, 1) : 0 }, dt);
      } else {
        // An abandoned wheeled hull lets its steering unwind instead of snapping straight.
        const coastSteer = !allowed && handling === 'wheeled' && v.visualSteer
          ? clamp(v.visualSteer * Math.exp(-2.8 * dt) / (0.43 / (1 + (Math.abs(v.speed) / 15) ** 2)), -1, 1) : 0;
        const steer=allowed ? clamp(input.vehicleSteer ?? ((k.r?1:0)-(k.l?1:0)),-1,1) : coastSteer;
        const brake = allowed ? clamp(input.vehicleBrake ?? (k.jump ? 1 : 0), 0, 1) : 0;
        if (handling === 'boat') advanceBoat(this, v, p, { throttle, steer, brake }, dt);
        else this.advanceGround(v, p, { throttle, steer, brake }, dt);
      }
      if (v.hp > 0) this.syncCrew(v);
    }
  }

  // ---- damage -------------------------------------------------------------------

  /** Damage one hull. opts.cls is a contract damage class (or 'collision');
   * legacy callers pass explosive:true for unmitigated physical damage.
   * `dir` and `weapon` (a direct round's world direction and key) set the
   * plate angle and ricochet limit on a tank. */
  damage(id, amount, attacker, { explosive = false, cls = null, point = null, origin = null, dir = null, weapon = null, impactVelocity = null, sourceTeam = null } = {}) {
    return this.damageModel.apply(this.vehicles.get(id), amount, attacker,
      { cls: cls ?? (explosive ? 'collision' : 'small'), point, origin, dir, weapon, impactVelocity, sourceTeam });
  }
  /**
   * A flying AT round meets a tank plate: when the plate is too steep for it
   * (shared/tank-armor.js), the round glances off. Returns null for a hit
   * that lands (the caller detonates it), else { point, velocity }: where the
   * round leaves the plate and its reflected velocity. The ricochet is
   * reported as a zero-damage `vehicle_hit` with `res: 'rico'`.
   */
  ricochet(id, point, velocity, attacker, { cls = 'at', weapon = null } = {}) {
    const v = this.vehicles.get(id);
    if (!v || !(v.hp > 0) || vehicleDef(v)?.armorModel !== 'tank' || cls !== 'at') return null;
    const speed = Math.hypot(...velocity);
    if (!(speed > 0)) return null;
    const dir = velocity.map(n => n / speed), hit = tankArmorHit(v, point, { dir, cls, weapon });
    if (hit?.outcome !== 'rico') return null;
    if (!this.damageModel.ricochet(v, attacker, { cls, part: hit.part, facing: hit.facing, point: hit.point })) return null;
    return { point: hit.point.map((n, i) => n + hit.normal[i] * 0.15), velocity: ricochetVelocity(velocity, hit.normal, weapon), part: hit.part };
  }
  /** Whether a tank subsystem ('tracks' | 'engine' | 'turret') of hull `v` is broken now. */
  subsystemBroken(v, id, now = this.nowMs()) { return subsystemBroken(v, id, now); }
  /** Hull death: crew die once, events fire once, the wreck blast queues.
   * `crewKey` overrides the crew's kill key (an aircraft lost to the
   * out-of-bounds timer: 'restricted'). */
  destroy(v, attacker, { sourceTeam = null, crewKey: forcedKey = null } = {}) {
    const physicalImpact=v.impactVelocity;
    const killer=attacker || (sourceTeam==null && physicalImpact ? this.momentumDriver(v) : null), dir=vehicleDirection(v.yaw), velocity=physicalImpact ||
      (isAircraft(v.type) ? {vx:v.vx || 0,vy:v.vy || 0,vz:v.vz || 0} : {vx:dir[0]*v.speed,vy:-(this.fallSpeeds.get(v.id)||0),vz:dir[2]*v.speed});
    delete v.impactVelocity;
    // A ground hull killed mid-fall keeps its fall speed as a wreck.
    if (isAircraft(v.type)) this.fallSpeeds.delete(v.id);
    v.wreckRestRevision = null;
    this.boundaryAvoidance.delete(v.id);this.lastDrivers.delete(v.id);
    v.hp=0; v.respawnIn=vehicleDef(v).respawnSeconds;v.wreckAge=0;v.engineOn=false;
    if(isAircraft(v.type)) Object.assign(v,velocity,{throttle:0,enginePower:0,throttlePower:0,afterburner:0,airbrake:0,gpws:0,gLoad:1,rotorSpeed:0,collective:0,yawRate:0,pitchRate:0,rollRate:0,rudderRate:0,bankYawRate:0});
    else rest(v);
    const crew=this.crew(v);
    let crewKilled=0;
    // An emplacement's operator (the Support mortar) is put beside it, not killed with it.
    if (vehicleDef(v).crewSurvives) { for (const p of crew) this.exit(p); crew.length = 0; }
    // A hull lost to its own crash (no enemy behind it) kills its crew with the
    // kill key 'crash' and no killer, never a "roadkill" of the driver itself.
    const crashed = !attacker && sourceTeam == null && !!physicalImpact;
    for(const p of crew) {
      this.release(p);
      if(p.state==='alive') {
        const enemyKiller = killer && this.teamOf(killer) !== v.team ? killer : null;
        const crewKey = forcedKey ?? (crashed && !enemyKiller ? 'crash' : 'vehicle');
        const crewKiller = crewKey === 'crash' ? null : killer && (killer === p || this.teamOf(killer) !== v.team) ? killer : null;
        if(typeof p.takeDamage==='function') {
          const crewDamage=Math.max(1,(Number.isFinite(p.hp)?p.hp:100)+(Number.isFinite(p.armor)?Math.max(0,p.armor):0));
          p.takeDamage(crewDamage,false,crewKiller,crewKey);
          this.engine.tickEvents?.push(evHit(crewKiller?.id || '',p.id,crewDamage,false,[p.x,p.y+0.8,p.z],p.lastDamage));
        }
        this.engine.killPlayer?.(p,crewKiller,crewKey,false);
        if (p.state !== 'alive') crewKilled++;
      }
    }
    v.occupantId=null; v.seatOccupants=this.emptySeats(v.type);
    const assists = this.damageModel.assists(v, killer);
    this.damageModel.flushVehicle(v);
    this.damageModel.emit('vehicle_destroyed', {t:'ev',kind:'vehicle_destroyed',vehicleId:v.id,vehicleType:v.type,type:v.type,team:v.team,
      pos:[q(v.x,100),q(v.y,100),q(v.z,100)],velocity:[q(velocity.vx,100),q(velocity.vy,100),q(velocity.vz,100)],blastRadius:vehicleDef(v).destruction.radius,
      attacker:killer?.id ?? null,assists,crewKilled}, v);
    Object.assign(v, { disabled: false, burning: false, disabledBy: null, lk: 0, msl: null, subsystems: null });
    v.damageLog.clear();
    this.locks.breakLocks(v);
    this.titans?.onDestroyed(v, killer);
    this.mortars?.onDestroyed(v, killer);
    this.fpv?.onDestroyed(v, killer);
    this.destructionQueue.push({vehicle:v,attacker:killer,sourceTeam:sourceTeam ?? v.team});
    // Marking every hull dead before adding it to this queue prevents both
    // recursive call stacks and a chain returning to the original chassis.
    if(!this.detonating) {
      this.detonating=true;
      try { for(let i=0;i<this.destructionQueue.length;i++) {
        const blast=this.destructionQueue[i];vehicleDestructionBlast(this,blast.vehicle,blast.attacker,{sourceTeam:blast.sourceTeam});
      } } finally {this.destructionQueue.length=0;this.detonating=false;}
    }
  }
  /** Blast damage to every hull in reach with an unobstructed line; the zone
   * comes from the blast direction. */
  explosion(origin,radius,damage,attacker,{cls='explosive',sourceTeam=null,ignoreId=null}={}) {
    if(!Array.isArray(origin)||!origin.every(Number.isFinite)||!(radius>0)||!(damage>0))return;
    for(const v of this.vehicles.values()) {
      if(!(v.hp>0) || v.id===ignoreId || (!attacker && sourceTeam!=null && v.team===sourceTeam))continue;
      const points=vehicleHullParts(v).map(part=>nearestHullPoint(part,origin));
      let distance=Infinity;
      for(const point of points) {
        const delta=point.map((n,i)=>n-origin[i]),d=Math.hypot(...delta);
        if(d>=radius||d>=distance)continue;
        if(d>0.04&&raycastVoxels(this.airBodySolidAt,...origin,...delta,d-0.03))continue;
        distance=d;
      }
      if(distance<radius)this.damageModel.apply(v,damage*(1-distance/radius),attacker,{cls,origin,sourceTeam});
    }
  }
  /** Nearest hull (live or fresh ground wreck) along a ray. `exit` is where the
   * ray leaves an open hull's boxes (def.openCrew): exposed crew inside a jeep
   * or a transport cabin can still be struck. A closed hull's exit is its face. */
  rayHit(origin,dir,maxDistance,ignoreId = null) {
    if(!Array.isArray(origin)||origin.length!==3||!Array.isArray(dir)||dir.length!==3||![...origin,...dir].every(Number.isFinite)||!(maxDistance>=0))return null;
    let best=null;
    for(const v of this.vehicles.values()) {
      if(!solidHull(v) || v.id === ignoreId)continue;
      const reach=VEHICLE_RULES[v.type].radius+VEHICLE_RULES[v.type].height;
      const ox=v.x-origin[0],oy=v.y-origin[1],oz=v.z-origin[2],along=ox*dir[0]+oy*dir[1]+oz*dir[2];
      if(along<-reach||along>maxDistance+reach||ox*ox+oy*oy+oz*oz-along*along>(reach+1)*(reach+1))continue;
      let near=Infinity,exit=-Infinity;
      for(const part of vehicleHullParts(v)) {
        const span=rayHullPartSpan(part,origin,dir,maxDistance);
        if(span){near=Math.min(near,span.near);exit=Math.max(exit,span.far);}
      }
      if(near<Infinity&&(!best||near<best.distance))best={vehicle:v,id:v.id,distance:near,exit:vehicleDef(v).openCrew&&v.hp>0?exit:near,wreck:!(v.hp>0)};
    }return best;
  }
  /** Flying-projectile contact with a solid hull along a segment: the nearest
   * entry, where it leaves the hull's boxes, and the struck face's outward
   * normal. A hull the segment starts inside (a passenger's own seat, a hull
   * parked over a resting grenade) never catches it, so nothing is trapped. */
  projectileHit(origin,dir,maxDistance,ignoreId = null) {
    if(!Array.isArray(origin)||origin.length!==3||!Array.isArray(dir)||dir.length!==3||![...origin,...dir].every(Number.isFinite)||!(maxDistance>=0))return null;
    let best=null;
    for(const v of this.vehicles.values()) {
      if(!solidHull(v) || v.id === ignoreId)continue;
      const reach=VEHICLE_RULES[v.type].radius+VEHICLE_RULES[v.type].height;
      const ox=v.x-origin[0],oy=v.y-origin[1],oz=v.z-origin[2],along=ox*dir[0]+oy*dir[1]+oz*dir[2];
      if(along<-reach||along>maxDistance+reach||ox*ox+oy*oy+oz*oz-along*along>(reach+1)*(reach+1))continue;
      const parts=vehicleHullParts(v);
      if(parts.some(part=>insideHullPart(part,origin)))continue;
      let near=Infinity,exit=-Infinity,struck=null;
      for(const part of parts) {
        const span=rayHullPartSpan(part,origin,dir,maxDistance);
        if(!span)continue;
        exit=Math.max(exit,span.far);
        if(span.near<near){near=span.near;struck=part;}
      }
      if(near<Infinity&&(!best||near<best.distance)) {
        const point=origin.map((n,i)=>n+dir[i]*near);
        best={vehicle:v,id:v.id,distance:near,exit,point,normal:hullFaceNormal(struck,point),wreck:!(v.hp>0),open:!!vehicleDef(v).openCrew&&v.hp>0};
      }
    }
    return best;
  }
  /** Whether a point lies inside a solid hull other than ignoreId (grenade contact). */
  hullContains(x,y,z,ignoreId = null) {
    if(![x,y,z].every(Number.isFinite))return false;
    for(const v of this.vehicles.values()) {
      if(!solidHull(v) || v.id === ignoreId)continue;
      const reach=VEHICLE_RULES[v.type].radius+VEHICLE_RULES[v.type].height+1;
      if((x-v.x)**2+(y-v.y)**2+(z-v.z)**2>reach*reach)continue;
      if(vehicleHullParts(v).some(part=>insideHullPart(part,[x,y,z],0)))return true;
    }
    return false;
  }

  // ---- snapshot -------------------------------------------------------------------

  status(v, now) {
    const S = VEHICLE_STATUS;
    let st = 0;
    if (v.engineOn) st |= S.engine;
    if (v.disabled) st |= S.disabled;
    if (v.burning) st |= S.burning;
    if (v.stuckFor > 1) st |= S.immobilized;
    if (v.subsystems) {
      if (subsystemBroken(v, 'tracks', now)) st |= S.tracksHit;
      if (subsystemBroken(v, 'engine', now)) st |= S.engineHit;
      if (subsystemBroken(v, 'turret', now)) st |= S.turretHit;
    }
    if (v.flaresUntil > now) st |= S.flares;
    if (v.smokeUntil > now) st |= S.smoke;
    if (isAircraft(v.type) ? v.grounded : !this.fallSpeeds.has(v.id)) st |= S.grounded;
    if (!(v.hp > 0)) st |= S.wreck;
    if (v.hp > 0 && v.crewRepairUntil > now) st |= S.repairing;
    if (v.hp > 0 && v.depotServiceUntil > now) st |= S.servicing;
    return st;
  }
  /**
   * Quantized rows (spec §3.3): positions/velocities 2 dp, angles 3 dp, hp
   * integer. Zero-valued presentation numbers and defaults are omitted
   * (readers default them to 0/null): engineOn appears only as false,
   * grounded only as false (aircraft in flight), vx/vy/vz only for aircraft
   * and only when non-zero, sel only for a non-default selection.
   * seatOccupants lists occupied seats only. lk/sp/st are omitted at 0; cmr
   * only for countermeasure hulls; msl only while a sight-guided missile comes in.
   */
  row(v, now) {
    const def = vehicleDef(v), air = isAircraft(v.type), handling = def.handling;
    const row = { id: v.id, type: v.type, team: v.team, x: q(v.x, 100), y: q(v.y, 100), z: q(v.z, 100), yaw: q(v.yaw, 1000),
      hp: v.hp > 0 ? Math.ceil(v.hp) : 0 };
    // Readers treat a missing engineOn as running (st carries the engine bit), so only a stopped engine is spelled out.
    if (!v.engineOn) row.engineOn = false;
    const put = (key, value, scale) => { const rounded = q(value, scale); if (rounded !== 0) row[key] = rounded; };
    put('pitch', v.pitch, 1000); put('roll', v.roll, 1000); put('speed', v.speed, 100);
    if (v.occupantId != null) row.occupantId = v.occupantId;
    row.seatOccupants = {};
    for (const [seatId, occupant] of Object.entries(v.seatOccupants || {})) if (occupant != null) row.seatOccupants[seatId] = occupant;
    if (v.spawn?.rail) row.rail = 1;
    if (handling === 'tracked') {
      row.turretYaw = q(v.turretYaw, 1000); put('turretPitch', v.turretPitch, 1000);
      put('leftTrackSpeed', v.leftTrackSpeed, 100); put('rightTrackSpeed', v.rightTrackSpeed, 100);
    }
    if (handling === 'wheeled' || handling === 'boat') put('visualSteer', v.visualSteer, 1000);
    if (air) {
      put('vx', v.vx, 100); put('vy', v.vy, 100); put('vz', v.vz, 100);
      // Landed is the default (st grounded bit); flight is spelled out as grounded:false.
      if (!v.grounded) row.grounded = false;
      put('throttle', v.throttle, 100); put('enginePower', v.enginePower, 100);
      if (handling === 'rotor') { put('rotorSpeed', v.rotorSpeed, 100); put('collective', v.collective, 100); }
      else {
        put('airspeed', v.airspeed, 100); row.gearDown = v.gearDown !== false;
        if (v.stalled) row.stalled = true;
        const gLoad = q(finite(v.gLoad, 1), 10);
        if (!v.grounded && gLoad !== 1) row.gLoad = gLoad;
        put('aoa', v.angleOfAttack, 1000);
        const ab = q(v.afterburner, 100);
        if (ab !== 0 || v.enginePower > 0.65) row.ab = ab;
        put('airbrake', v.airbrake, 100);
        put('gpws', v.gpws, 100);
      }
      // Map-edge guidance for the pilot HUD: the safety pilot holds the
      // controls (autopilot) or the soft steer is pulling hard (edgeSteer).
      if (this.boundaryAvoidance.has(v.id)) row.autopilot = true;
      else if (v.edgeSteer > 0.5) row.edgeSteer = q(v.edgeSteer, 100);
    }
    if (v.mounts?.length) row.mounts = this.mounts.rows(v);
    if (v.podBeat) {
      const beat = this.mounts.activePodBeat(v, now);
      if (beat) row.podBeat = [Math.round(beat.start), beat.result, Math.round(beat.resultAt)];
    }
    // sel lists multi-weapon seats whose selection differs from the default index 0.
    for (const seat of def.seats) {
      if (seat.mounts.reduce((n, id) => n + def.mounts[id].weapons.length, 0) < 2) continue;
      const index = this.mounts.selectedIndex(v, seat.id);
      if (index > 0) (row.sel ??= {})[seat.id] = index;
    }
    const st = this.status(v, now); if (st) row.st = st;
    if (v.lk > 0) row.lk = v.lk;
    // Incoming sight-guided missile: [metres, time to impact in 1/100 s, x, z, tracker blinded 0|1].
    const msl = v.msl;
    if (msl) row.msl = [Math.round(msl.distance), Math.round(msl.tti * 100), Math.round(msl.x), Math.round(msl.z), msl.jammed ? 1 : 0];
    const enemy = v.team === 'alpha' ? 'bravo' : v.team === 'bravo' ? 'alpha' : null;
    if (enemy && v.spotted?.[enemy] > now) row.sp = 1;
    const cmr = this.locks.readiness(v); if (cmr != null) row.cmr = cmr;
    if (v.spawn.flag) row.flag = v.spawn.flag;
    // The driver's vehicle upgrade (shared/vehicle-upgrades.js): 1-based index in the type's list, omitted when stock.
    const upg = v.upgrade ? upgradeCode(v.type, v.upgrade) : 0; if (upg) row.upg = upg;
    if (!(v.hp > 0)) row.wreckAge = Number.isFinite(v.wreckAge) ? q(v.wreckAge, 10) : 0;
    this.titans?.rowExtras(v, row);
    this.mortars?.rowExtras(v, row);
    this.fpv?.rowExtras(v, row);
    return row;
  }
  snapshot() {
    const now = this.nowMs(), rows = [];
    for (const v of this.vehicles.values()) if (!v.padInactive && v.wreckAge !== Infinity) rows.push(this.row(v, now));
    return rows;
  }
}
/** Personal-weapon arc either side of the hull's nose. */
export const PERSONAL_WEAPON_ARC = 100 * Math.PI / 180;
export { solidWreck };
