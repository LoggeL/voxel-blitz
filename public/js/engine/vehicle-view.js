import * as THREE from '../vendor/three.module.js';
import { vehicleStatus } from '../../../shared/conquest-contract.js';
import { vehicleDef, mountAim, vehicleDirection } from '../../../shared/vehicle-defs.js';
import { vehicleOccupiedSeats } from '../../../shared/vehicle-seats.js';
import { groundAttitude } from '../../../shared/vehicle-attitude.js';
import { makeJeepModel, makeAtJeepModel } from '../vehicles/models/jeep.js';
import { makeTankModel } from '../vehicles/models/tank.js';
import { makeAaModel } from '../vehicles/models/aa.js';
import { makeArtilleryModel } from '../vehicles/models/artillery.js';
import { makeHelicopterModel } from '../vehicles/models/helicopter.js';
import { makeGunshipModel } from '../vehicles/models/gunship.js';
import { makeTransportModel } from '../vehicles/models/transport.js';
import { makePlaneModel } from '../vehicles/models/plane.js';
import { makeMortarModel } from '../vehicles/models/mortar.js';
import { makeFpvModel } from '../vehicles/models/fpv.js';
import { makeBoatModel } from '../vehicles/models/boat.js';
import { boatSwell } from '../../../shared/vehicle-handling/boat.js';
import { JeepDriver } from '../vehicles/jeep-driver.js';
import { AircraftPilot } from '../vehicles/aircraft-pilot.js';
import * as cockpitOverlay from '../vehicles/cockpit-overlay.js';
import { createVehicleFragments, fragmentMaterial } from '../vehicles/vehicle-fragments.js';
import { addFrontFaces, createVehicleMaterial, createVehicleGlassMaterial, createRotorBlurMaterial, setVehicleMaterialState } from '../vehicles/voxel-model/material.js';
import { canonicalMountKey, isAircraftType, rowMaxHp, mountIndex, TITAN_TYPES, isWalkerType } from '../vehicles/voxel-model/anchors.js';
import { prewarmVehicleGeometry, prioritize as prioritizePrewarm, vehiclePrewarmStats } from '../vehicles/voxel-model/prewarm.js';

// Titanfall walkers (docs/titanfall.md §7): the lazily loaded titanfall client installs its
// presentation `{ createModel(type, options), update(item, row, dt) }` here
// (titan-presentation.js install()), so no other mode downloads or parses it. Until then
// titan rows are not presented.
let walkerPresentation = null;
/** Install (or with null remove) the walker presentation; returns the previous one. */
export function setWalkerPresentation(presentation = null) {
  const previous = walkerPresentation;
  walkerPresentation = typeof presentation?.createModel === 'function' && typeof presentation?.update === 'function' ? presentation : null;
  return previous;
}
export const walkerPresentationInstalled = () => walkerPresentation !== null;

const angleDelta = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const finite = value => Number.isFinite(value) ? value : 0;
const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));
export const VEHICLE_MODEL_FACTORIES = Object.freeze({
  jeep: makeJeepModel, tank: makeTankModel, helicopter: makeHelicopterModel, gunship: makeGunshipModel, transport: makeTransportModel, plane: makePlaneModel,
  jeep_at: makeAtJeepModel, aa: makeAaModel, boat: makeBoatModel, artillery: makeArtilleryModel,
  // Support mortar (deployable, shared/mortar-rules.js).
  mortar: makeMortarModel,
  // Engineer FPV drone (deployable, shared/fpv-rules.js).
  fpv: makeFpvModel,
  // Titanfall walkers: the installed walker presentation picks the model (docs/titanfall.md §7).
  ...Object.fromEntries(TITAN_TYPES.map(type => [type, (options) => {
    if (!walkerPresentation) throw new Error(`vehicle-view: no walker presentation installed for ${type}`);
    return walkerPresentation.createModel(type, options);
  }])),
});
const modelFactories = VEHICLE_MODEL_FACTORIES;
/** Mounts whose loaded rounds the model shows (`railAmmo`): jet missile rails, heli wingtip missiles, the TOW tube, the rocket pod. */
const RAIL_MOUNTS = Object.freeze({ plane: 'rails', gunship: 'atgm', helicopter: 'atgm', jeep_at: 'pintle', artillery: 'pod' });
/** The jet's bomb pylons (`bombAmmo`), shown beside the missiles. */
const BOMB_MOUNTS = Object.freeze({ plane: 'bombs' });
/** A row kind VehicleView can present now (walkers only once their presentation is installed). */
const presentable = kind => Object.hasOwn(modelFactories, kind) && (walkerPresentation !== null || !isWalkerType(kind));

/** Presentation tuning (no gameplay values). */
export const VEHICLE_VIEW = Object.freeze({
  follow: 18,              // position/yaw smoothing rate
  mountSlew: 14,           // presented mount smoothing toward the authoritative aim
  attitudeRate: 7,         // ground attitude smoothing
  attitudeResample: 0.2,   // seconds between voxel support refits at rest
  spring: 70, damping: 0.55,
  tankRock: 0.035,         // 2 degrees of hull rock per main-gun shot
  rockImpulse: 18.5,       // spring velocity per radian of rock (peak ~= tankRock)
  tankRecoil: 0.6,         // barrel recoil travel, metres
  recoilReturn: 0.22,      // seconds time constant
  wheelFitRange: 70,       // metres: each wheel and link follows the ground up to here
  hpBarRange: 80,          // friendly crewed hulls only
  wreckTilt: 0.09,
  // NetClient keeps this many raw snapshots for event draining (RING_LEN). A
  // destruction whose owning snapshot left that ring undrained (long boot,
  // hidden tab) can never be presented, so the hull turns into a wreck then.
  destructionHorizon: 32,
  insideGlassOpacity: 0.07, // canopy glass seen from the local first-person seat
  parkedSettle: 1.5,        // seconds a far, empty, unmoved hull keeps updating every frame
  parkedEvery: 12,          // then one frame in this many
  prewarmPriorityHp: 0.3,   // below this hp ratio a hull's wreck and fragments are prebuilt first
});

const destructionEvent = event => event?.kind === 'vehicle_destroyed' || (event?.kind === 'explosion' && event.type === 'vehicle');
const eventKey = event => Number.isFinite(event?.seq) ? `${event.kind}:${event.seq}` : event;
function eventFeet(event, kind) {
  const pos = Array.isArray(event?.pos) ? event.pos : event?.pos && [event.pos.x, event.pos.y, event.pos.z];
  if (!pos || pos.length !== 3 || !pos.every(Number.isFinite)) return null;
  const height = vehicleDef(kind)?.height ?? 2;
  return new THREE.Vector3(pos[0], pos[1] - (event.kind === 'explosion' ? height * 0.5 : 0), pos[2]);
}
const teamKey = team => team === 'alpha' || team === 'bravo' ? team : 'neutral';

const hpBarMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, depthWrite: false, transparent: true, opacity: 0.92, fog: false });
hpBarMaterial.name = 'vehicle-hp-bar';
function createHpBar() {
  const geometry = new THREE.BufferGeometry();
  // Background quad then fill quad; the fill's right edge moves with HP.
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    -0.75, -0.07, 0, 0.75, -0.07, 0, -0.75, 0.07, 0, 0.75, 0.07, 0,
    -0.7, -0.04, 0.001, 0.7, -0.04, 0.001, -0.7, 0.04, 0.001, 0.7, 0.04, 0.001,
  ], 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Array(24).fill(0.1), 3));
  geometry.setIndex([0, 1, 2, 2, 1, 3, 4, 5, 6, 6, 5, 7]);
  const mesh = new THREE.Mesh(geometry, hpBarMaterial);
  mesh.name = 'vehicle-hp-bar';
  mesh.renderOrder = 4;
  mesh.visible = false;
  mesh.frustumCulled = false;
  return mesh;
}
function setHpBar(mesh, ratio) {
  const position = mesh.geometry.attributes.position, color = mesh.geometry.attributes.color;
  const right = -0.7 + 1.4 * clamp(ratio, 0, 1);
  position.setX(5, right); position.setX(7, right);
  const c = ratio > 0.5 ? [0.39, 0.89, 0.63] : ratio > 0.25 ? [1, 0.72, 0.3] : [1, 0.33, 0.33];
  for (let i = 4; i < 8; i++) color.setXYZ(i, c[0], c[1], c[2]);
  for (let i = 0; i < 4; i++) color.setXYZ(i, 0.06, 0.08, 0.08);
  position.needsUpdate = true; color.needsUpdate = true;
}

function clearCrew(item) {
  for (const actor of item.crew.values()) actor.dispose();
  item.crew.clear(); item.driver = null;
}

/**
 * Snapshot-driven Conquest hulls: voxel models in team camouflage, mount rigs
 * following the authoritative aim, ground attitude with spring suspension,
 * damage and wreck states from hp/st, visible exposed crew, and a contact
 * blob per wheel or track pair. Independent of terrain chunk visibility.
 */
export class VehicleView {
  constructor({ getBlock = null } = {}) {
    this.group = new THREE.Group(); this.group.name = 'conquest-vehicles';
    this.items = new Map();
    this.getBlock = typeof getBlock === 'function' ? getBlock : null;
    this.selfId = null; this.selfTeam = null;
    /** The local player's first-person seat { id, seatId } (setLocalView), or null. */
    this.localView = null;
    /** Client-predicted poses by vehicle id (own titan, setPredictedPose). */
    this.predicted = new Map();
    /**
     * Walker cockpit override (titan-transit.js): `(item, inside) => boolean | null`; true/false
     * forces the first-person cockpit overlay on or off (embark and exit camera moves), null keeps `inside`.
     */
    this.cockpitOverride = null;
    this._disposed = false;
    this._position = new THREE.Vector3();
    this._quaternion = new THREE.Quaternion(); this._cameraRotation = new THREE.Quaternion();
    this._direction = new THREE.Vector3(); this._vector = new THREE.Vector3();
    this._a = new THREE.Vector3(); this._b = new THREE.Vector3();
    this._up = new THREE.Vector3(0, 1, 0); this._invQ = new THREE.Quaternion();
    this._cockpitCtx = { dt: 0, seatId: null, sight: false, clock: 0, time: 0, model: null, team: null, camera: null, firing: null,
      pitchRate: 0, rollRate: 0, yawRate: 0, contacts: [], stick: null, seated: false };
    this._cockpitContacts = [];
    this._warmup = this._createWarmup();
    /** Idle geometry prebuild (prewarmGeometry): types handed to it, its promise, last stats or error. */
    this._prewarm = { types: new Set(), promise: null, runs: 0, finished: new Set(), error: null };
  }

  /**
   * Prebuild the geometry (intact for every team, then wreck, then fragment variants) of `types`,
   * by default the kinds of the hulls on the map, when the page is idle (prewarm.js, plan D4).
   * main.js calls it after the first spawn; hulls of a new kind join the running prebuild.
   * Walkers are left to their own presentation. Never throws: a failing prebuild leaves today's
   * synchronous build at destruction time.
   */
  prewarmGeometry(types = null, options = {}) {
    if (this._disposed) return null;
    const state = this._prewarm;
    const wanted = (types ?? [...this.items.values()].map(item => item.kind))
      .filter(kind => typeof kind === 'string' && !isWalkerType(kind) && Object.hasOwn(modelFactories, kind));
    for (const kind of wanted) state.types.add(kind);
    state.runs++;
    const promise = prewarmVehicleGeometry([...new Set(wanted)], {
      factories: modelFactories,
      modelFor: (kind, team) => { for (const item of this.items.values()) if (item.kind === kind && item.team === team) return item.model; return null; },
      isActive: () => !this._disposed,
      ...options,
    }).then(stats => { if (stats) state.finished.add(stats); return stats; },
      error => { state.error = error; console.warn('vehicle-view: geometry prebuild failed', error); return null; });
    state.promise = promise;
    return promise;
  }

  /** True once prewarmGeometry ran in this view (one view per match). */
  get prewarmStarted() { return this._prewarm.runs > 0; }

  /**
   * Prebuild progress for tests and window.__vb.stats (null before it started): the latest job's
   * stats (live while it runs), plus `jobs` and `total` over this view's finished jobs (a kind that
   * shows up after the first job finished runs a small job of its own).
   */
  get prewarmStats() {
    const state = this._prewarm;
    if (!state.runs) return null;
    const finished = [...state.finished];
    const total = { built: 0, units: 0, slices: 0, workMs: 0, maxSliceMs: 0, maxUnitMs: 0 };
    for (const stats of finished) {
      for (const key of ['built', 'units', 'slices', 'workMs']) total[key] += stats[key] || 0;
      total.maxSliceMs = Math.max(total.maxSliceMs, stats.maxSliceMs || 0);
      total.maxUnitMs = Math.max(total.maxUnitMs, stats.maxUnitMs || 0);
    }
    return { ...(vehiclePrewarmStats() || finished.at(-1) || {}), runs: state.runs, jobs: finished.length, total,
      types: [...state.types], error: state.error ? String(state.error?.message || state.error) : null };
  }

  /** The group to register with worldview.addCharacterRoots (voxel lighting). */
  lightingRoot() { return this.group; }

  setGetBlock(getBlock) { this.getBlock = typeof getBlock === 'function' ? getBlock : null; }

  /** Retired: hulls are voxel models in team camouflage, not a painted texture. */
  setPaintTexture(texture, { owned = false } = {}) { if (owned) texture?.dispose?.(); }
  async loadPaintTexture() { return null; }

  /**
   * One hidden mesh per program variant (hull, instanced wheels, glass, rotor
   * blur, HP bar, charred chunks). three.js compiles hidden objects too, so
   * warmShaders links them all at load instead of on the first destruction.
   */
  _createWarmup() {
    const group = new THREE.Group();
    group.name = 'vehicle-shader-warmup';
    group.visible = false;
    const glassMaterial = createVehicleGlassMaterial(), blurMaterial = createRotorBlurMaterial();
    const model = makeJeepModel({ team: 'neutral', material: createVehicleMaterial({ name: 'vehicle-warmup' }), glass: glassMaterial, blur: blurMaterial });
    const fragment = new THREE.Mesh(model.kit.parts[0].mesh.geometry, fragmentMaterial());
    fragment.name = 'vehicle-warmup-fragment';
    const blur = new THREE.Mesh(new THREE.CircleGeometry(1, 8), blurMaterial);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), glassMaterial);
    addFrontFaces(blur); addFrontFaces(glass);
    const bar = createHpBar();
    bar.visible = true;
    // The jeep interior is built on first use mid-match: its textured steel program links here.
    // Also warm aircraft/custom cockpit material families so first cockpit entry compiles nothing.
    const cockpits = typeof cockpitOverlay.warmupCockpitOverlays === 'function'
      ? (cockpitOverlay.warmupCockpitOverlays() || []).filter(Boolean)
      : [cockpitOverlay.makeCockpitOverlay('jeep'), cockpitOverlay.hasCockpitOverlay('plane') ? cockpitOverlay.makeCockpitOverlay('plane') : null].filter(Boolean);
    group.add(model.group, fragment, blur, glass, bar);
    for (const overlay of cockpits) group.add(overlay.group);
    this.group.add(group);
    return { group, model, cockpits, materials: [model.kit.material, blur.material, glass.material], geometries: [blur.geometry, glass.geometry, bar.geometry] };
  }

  sync(rows = [], players = [], self = null, { events = [], snapSeq = null } = {}) {
    if (this._disposed) return;
    const seq = Number.isFinite(snapSeq) ? snapSeq : null;
    if (self) { this.selfId = self.id != null ? String(self.id) : null; this.selfTeam = self.team ?? null; }
    const destructions = new Map();
    for (const event of Array.isArray(events) ? events : []) {
      if (!destructionEvent(event) || event.vehicleId == null || !presentable(event.vehicleType) || !eventFeet(event, event.vehicleType)) continue;
      const id = String(event.vehicleId);
      if (!destructions.has(id)) destructions.set(id, []);
      destructions.get(id).push(event);
    }
    const occupants = new Map((players instanceof Map ? [...players.values()] : Array.isArray(players) ? players : [])
      .filter(player => player?.id != null).map(player => [String(player.id), player]));
    if (self?.id != null) occupants.set(String(self.id), self);
    const retained = new Set();
    for (const source of Array.isArray(rows) ? rows : []) {
      const row = source && { ...source, kind: source.type ?? source.kind };
      if (!row || !presentable(row.kind) || row.id == null || ![row.x, row.y, row.z, row.yaw].every(Number.isFinite)) continue;
      const aircraft = isAircraftType(row.kind);
      row.pitch = finite(row.pitch); row.roll = finite(row.roll);
      const id = String(row.id); retained.add(id);
      let item = this.items.get(id);
      // A pad capture repaints the hull: camouflage is baked per team.
      if (item && (item.kind !== row.kind || item.team !== teamKey(row.team))) { this.remove(id); item = null; }
      const created = !item;
      if (!item) {
        item = this.create(row.kind, teamKey(row.team));
        item.id = id;
        this.items.set(id, item); this.group.add(item.root);
        // A kind that appears after the prebuild started (a deployed mortar) joins it.
        if (this._prewarm.runs && !this._prewarm.types.has(item.kind)) this.prewarmGeometry([item.kind]);
        item.root.position.set(row.x, row.y, row.z);
        item.root.rotation.set(aircraft ? row.pitch : 0, row.yaw, aircraft ? row.roll : 0, 'YXZ');
      }
      const prevRow = item.row;
      if (!prevRow || prevRow.x !== row.x || prevRow.y !== row.y || prevRow.z !== row.z || (seq != null && seq !== item.lastSnapSeq)) {
        item.syncAge = 0;
        item.lastSnapSeq = seq;
      }
      item.row = { ...row, ...(row.seatOccupants ? { seatOccupants: { ...row.seatOccupants } } : {}) };
      const wreck = !!row.wreck || row.hp <= 0 || vehicleStatus(row).wreck;
      // A respawn received before the view clock catches up cancels that life.
      if (!wreck && item.pendingDestruction) this._cancelDestruction(item);
      const owningEvents = (destructions.get(id) || []).filter(event => event.vehicleType === row.kind);
      if (wreck && !item.wreck && !item.pendingDestruction && owningEvents.length) {
        const primary = owningEvents.find(event => event.kind === 'vehicle_destroyed') || owningEvents[0];
        const position = eventFeet(primary, row.kind);
        if (created) item.root.position.copy(position);
        item.pendingDestruction = { position, quaternion: item.root.quaternion.clone(), keys: new Set(owningEvents.map(eventKey)), snapSeq: seq, age: 0 };
      } else if (item.pendingDestruction && this._destructionExpired(item.pendingDestruction, seq)) {
        // Its owning snapshot was evicted before presentation: the blast will
        // never be drained. Wreck the hull now and reject any stray copy.
        this._cancelDestruction(item);
      }
      // Raw hp updates arrive before NetClient presents their effect events.
      // Retain the intact, frozen visible hull until that exact event is drained.
      if (item.pendingDestruction) continue;
      this._damagePresentation(item, row, wreck);
      this._syncCrew(item, row, wreck, occupants, id);
    }
    for (const id of this.items.keys()) if (!retained.has(id)) this.remove(id);
  }

  /** Snapshots consumed since the owning one (snapSeq when present, else a count). */
  _destructionExpired(pending, seq) {
    pending.age++;
    const elapsed = seq != null && pending.snapSeq != null ? seq - pending.snapSeq : pending.age;
    return elapsed >= VEHICLE_VIEW.destructionHorizon;
  }

  _cancelDestruction(item) {
    for (const key of item.pendingDestruction.keys) {
      item.cancelledDestructions.add(key);
      if (item.cancelledDestructions.size > 128) item.cancelledDestructions.delete(item.cancelledDestructions.values().next().value);
    }
    item.pendingDestruction = null;
  }

  _syncCrew(item, row, wreck, occupants, id) {
    const visibleSeats = new Map();
    const def = vehicleDef(row.kind);
    if (!wreck) for (const seat of vehicleOccupiedSeats(row)) {
      const seatDef = def?.seats.find(entry => entry.id === seat.id) || seat;
      // Sealed ground crew stay hidden inside the hull; aircraft crew show through glass.
      if (!seatDef.exposed && !isAircraftType(row.kind)) continue;
      const player = occupants.get(seat.occupantId);
      if (player?.state !== 'alive' || player.hp <= 0 ||
          (player.vehicleId != null && String(player.vehicleId) !== id) ||
          (player.vehicleSeatId != null && player.vehicleSeatId !== seat.id)) continue;
      visibleSeats.set(seat.id, { seat: seatDef, player });
    }
    for (const [seatId, actor] of item.crew) {
      const occupant = visibleSeats.get(seatId);
      if (!occupant || actor.playerId !== String(occupant.player.id)) { actor.dispose(); item.crew.delete(seatId); }
    }
    for (const [seatId, { seat, player }] of visibleSeats) {
      let actor = item.crew.get(seatId);
      if (!actor) {
        const rig = Object.values(item.model.mounts).find(mount => mount.seatId === seatId && mount.grips) || null;
        actor = seat.exposed
          ? new JeepDriver(item.model, player, seat, item.model.seatAnchors[seatId], rig)
          : new AircraftPilot(item.model, player, seat);
        item.crew.set(seatId, actor);
      } else actor.sync(player);
      actor.update(finite(item.row.visualSteer));
    }
    item.driver = item.crew.get('driver') || null;
  }

  create(kind, team = 'neutral') {
    const root = new THREE.Group();
    root.name = `conquest-${kind}`;
    const materials = { material: createVehicleMaterial(), glass: createVehicleGlassMaterial(), blur: createRotorBlurMaterial() };
    const model = modelFactories[kind]({ team, ...materials });
    root.add(model.group);
    const hpBar = createHpBar();
    hpBar.position.y = (vehicleDef(kind)?.height ?? 2.5) + 0.7;
    root.add(hpBar);
    // Rest pose of every articulated mount, so a hull without aim data looks right.
    const restYaw = new Map();
    for (const mount of Object.values(model.mounts)) restYaw.set(mount.yawNode, mount.yawNode.rotation.y);
    return {
      kind, team, root, model, materials, hpBar, hull: model.group, turret: model.turret, gun: model.gun,
      wheels: model.wheels, row: null, wreck: false, wreckAge: 0, idle: 0, lampLevel: 1, walker: isWalkerType(kind),
      crew: new Map(), driver: null, pendingDestruction: null, cancelledDestructions: new Set(),
      mounts: new Map(), restYaw, recoil: new Map(), sideRecoil: new Map(), spinners: new Map(),
      animState: {
        speed: 0, visualSteer: 0, leftTrackSpeed: 0, rightTrackSpeed: 0, rotorSpeed: 0,
        throttle: 0, ab: 0, collective: 0, grounded: true, wreck: false, engine: false,
        railAmmo: null, bombAmmo: null, yawRate: 0, pitchRate: 0, rollRate: 0, gLoad: 1, time: 0,
        mountPitch: Object.create(null), mountYaw: Object.create(null), firing: Object.create(null),
      },
      syncAge: 0, lastSnapSeq: null,
      motion: { yaw: 0, pitch: 0, roll: 0, vx: 0, vy: 0, vz: 0, yawRate: 0, pitchRate: 0, rollRate: 0, gLoad: 1, sampleDt: 0, seeded: false },
      attitude: { pitch: 0, roll: 0, targetPitch: 0, targetRoll: 0, x: NaN, z: NaN, yaw: NaN, age: Infinity, seeded: false },
      spring: { pitch: 0, roll: 0, heave: 0, vp: 0, vr: 0, vh: 0, speed: 0, yaw: 0, seeded: false },
    };
  }

  _damagePresentation(item, row, wreck) {
    const status = vehicleStatus(row);
    if (wreck !== item.wreck) {
      item.wreck = wreck;
      item.wreckAge = 0;
      item.root.userData.wreck = wreck;
      item.model.setWreck(wreck);
      if (wreck) clearCrew(item);
    }
    const ratio = clamp(Number.isFinite(row.hp) ? row.hp / rowMaxHp(row) : 1, 0, 1);
    // Scorch blotches spread below three-quarters HP (half the hull by the
    // time it burns); a wreck is charred all over.
    let soot = wreck ? 1 : Math.max(0, (0.75 - ratio) / 0.75) * 0.55 + (status.burning ? 0.15 : 0);
    // A doomed titan (tw[3] doom timer) chars to partial blotches, not all over (titanfall art review 2).
    if (!wreck && isWalkerType(item.kind) && Array.isArray(row.tw) && row.tw[3] > 0) soot = Math.min(soot, 0.35);
    const occupied = vehicleOccupiedSeats(row).length > 0;
    const engine = status.engine || row.engineOn === true || occupied;
    item.lampLevel = wreck ? 0 : engine ? 1 : 0.18;
    setVehicleMaterialState(item.materials.material, { soot, lamps: item.lampLevel });
    item.ratio = ratio;
    // A badly hit hull meshes its wreck and fragments next, ahead of the rest of the prebuild.
    if (!wreck && ratio < VEHICLE_VIEW.prewarmPriorityHp) {
      if (!item.prewarmPriority && this._prewarm.runs) { item.prewarmPriority = true; prioritizePrewarm(item.kind, item.team); }
    } else if (!wreck) item.prewarmPriority = false;
    item.status = status;
    item.occupied = occupied;
    // A ground wreck slumps onto its burst left side: the right wheels or
    // track stay on the ground instead of the hull hovering above it. A
    // landed aircraft wreck has lost its gear or skids and sits on its belly.
    const aircraft = isAircraftType(item.kind);
    // A boat wreck lists by the published roll as it sinks (server/sim/boat.js).
    const tilt = wreck && !aircraft && item.kind !== 'boat' ? VEHICLE_VIEW.wreckTilt : 0;
    const grounded = row.grounded ?? (row.st != null ? status.grounded : true);
    const belly = wreck && aircraft && grounded ? finite(item.model.wreckDrop) : 0;
    item.model.group.rotation.z = tilt;
    item.model.group.position.y = -Math.sin(tilt) * (vehicleDef(item.kind)?.collider?.halfWidth ?? 1) - belly;
  }

  /** Recoil, barrel spin impulse, and hull rock from an authoritative shot (VehicleFx calls this). */
  kick(id, mount, strength = 1, { side = 0 } = {}) {
    const item = this.items.get(String(id));
    if (!item || item.wreck) return false;
    const key = canonicalMountKey(item.kind, mount);
    const rig = key && item.model.mounts[key];
    if (!rig) return false;
    const mag = clamp(strength, 0, 2);
    item.animState.firing[rig.mountId] = 1;
    item.animState.firing[key] = 1;
    const travel = (rig.recoilTravel ?? VEHICLE_VIEW.tankRecoil) * mag;
    if (rig.recoilNodes?.length) {
      const slot = Math.abs(Math.floor(finite(side))) % rig.recoilNodes.length;
      const node = rig.recoilNodes[slot];
      if (node) {
        item.sideRecoil.set(`${key}:${slot}`, { key, node, amount: travel, returnTime: rig.recoilReturn ?? VEHICLE_VIEW.recoilReturn });
        item.recoil.set(key, travel);
      }
    } else if (rig.recoilNode) {
      item.recoil.set(key, travel);
    }
    const rockScale = rig.hullRock ?? (
      item.kind === 'tank' && rig.recoilNode ? 1
        : item.kind === 'aa' && (rig.recoilNode || rig.recoilNodes) ? 0.14
          : item.kind === 'artillery' && rig.mountId === 'pod' ? 0.55
            : item.kind === 'jeep_at' && rig.mountId === 'pintle' ? 0.2
              : 0
    );
    if (rockScale > 0) {
      // Rock the hull away from the barrel: the turret/mount yaw picks the axis.
      const yaw = rig.yawNode?.rotation.y ?? item.model.turret?.rotation.y ?? 0;
      const impulse = VEHICLE_VIEW.tankRock * VEHICLE_VIEW.rockImpulse * mag * rockScale;
      item.spring.vp += Math.cos(yaw) * impulse;
      item.spring.vr += -Math.sin(yaw) * impulse;
    }
    return true;
  }

  update(dt = 0, camera = null) {
    const step = Math.max(0, Math.min(0.1, finite(dt))), alpha = 1 - Math.exp(-step * VEHICLE_VIEW.follow);
    this._clock = finite(this._clock) + step;
    this._frame = finite(this._frame) + 1;
    if (camera) camera.getWorldQuaternion(this._cameraRotation);
    const cameraPosition = camera ? camera.getWorldPosition(this._vector) : null;
    for (const item of this.items.values()) {
      const row = item.row; if (!row) continue;
      if (item.pendingDestruction) { this._billboard(item, camera); continue; }
      if (this._parked(item, row, cameraPosition)) {
        item.idle += step;
        item.root.still = item.idle > VEHICLE_VIEW.parkedSettle && (this._frame + item.root.id) % VEHICLE_VIEW.parkedEvery !== 0;
        if (item.root.still) continue;
      } else { item.idle = 0; item.root.still = false; }
      // The FPV drone flies like an aircraft: the row's pitch and roll tilt it.
      const root = item.root, aircraft = isAircraftType(item.kind) || item.kind === 'fpv';
      // A predicted pose (own titan) is already smooth: it is presented as is.
      const predicted = item.walker && !item.wreck ? this.predicted.get(item.id) : null;
      const airborneAircraft = aircraft && !item.wreck && row.grounded === false;
      const airAlpha = airborneAircraft ? 1 - Math.exp(-step * 22) : alpha;
      if (predicted) root.position.set(predicted.x, predicted.y, predicted.z);
      else if (airborneAircraft) {
        // Velocity-assisted dead-reckoning between snapshots (capped at 60 ms)
        // eliminates the 3-5 m steady-state exponential drag lag on fast jets.
        const vx = finite(row.vx), vy = finite(row.vy), vz = finite(row.vz);
        const prevAge = finite(item.syncAge);
        const nextAge = Math.min(0.06, prevAge + step);
        const adv = Math.max(0, nextAge - prevAge);
        item.syncAge = nextAge;
        this._position.set(row.x + vx * nextAge, row.y + vy * nextAge, row.z + vz * nextAge);
        if (root.position.distanceToSquared(this._position) > 625) root.position.copy(this._position);
        else {
          if (adv > 0) { root.position.x += vx * adv; root.position.y += vy * adv; root.position.z += vz * adv; }
          root.position.lerp(this._position, airAlpha);
        }
      } else root.position.lerp(this._position.set(row.x, row.y, row.z), alpha);
      const rotAlpha = airborneAircraft ? airAlpha : alpha;
      const yaw = predicted ? predicted.yaw : root.rotation.y + angleDelta(row.yaw, root.rotation.y) * rotAlpha;
      if (aircraft) {
        root.rotation.set(root.rotation.x + angleDelta(row.pitch, root.rotation.x) * rotAlpha, yaw,
          root.rotation.z + angleDelta(row.roll, root.rotation.z) * rotAlpha, 'YXZ');
      } else if (item.walker) {
        // Walkers stand upright; titan-presentation.js poses the rig (legs, pelvis, hatch).
        root.rotation.set(0, yaw, 0, 'YXZ');
        walkerPresentation?.update(item, row, step);
      } else if (item.kind === 'boat') {
        // Afloat: the published trim and heel (never a voxel fit: the bed lies
        // under the water) plus a presentation-only swell on the live hull.
        this._groundAttitude(item, row, step, false);
        const swell = item.wreck ? null : boatSwell(this._clock, row.x, row.z, row.speed);
        root.position.y += swell ? swell.heave * alpha : 0;
        root.rotation.set(item.attitude.pitch + (swell?.pitch ?? 0), yaw, item.attitude.roll + (swell?.roll ?? 0), 'YXZ');
        this._suspension(item, row, step);
      } else {
        this._groundAttitude(item, row, step);
        root.rotation.set(item.attitude.pitch, yaw, item.attitude.roll, 'YXZ');
        this._suspension(item, row, step, cameraPosition);
      }
      if (item.wreck) item.wreckAge += step;
      setVehicleMaterialState(item.materials.material, { burn: item.wreck ? Math.max(0, 1 - item.wreckAge / 40) : item.status?.burning ? 0.5 : 0 });
      root.updateMatrixWorld(true);
      if (!item.wreck) this._aimMounts(item, row, step);
      this._recoil(item, step);
      const motion = this._motionRates(item, row, step);
      const railIndex = RAIL_MOUNTS[item.kind] ? mountIndex(item.kind, RAIL_MOUNTS[item.kind]) : -1;
      const bombIndex = BOMB_MOUNTS[item.kind] ? mountIndex(item.kind, BOMB_MOUNTS[item.kind]) : -1;
      const loaded = index => (index >= 0 && Array.isArray(row.mounts?.[index]) ? row.mounts[index][2] : null);
      const handling = vehicleDef(item.kind)?.handling;
      // Zeroes are omitted on the wire. If just one belt has a speed, the
      // other is stopped. A speed-only row still drives the pair together.
      const beltFallback = handling === 'tracked' && (row.leftTrackSpeed != null || row.rightTrackSpeed != null) ? 0 : row.speed;
      const anim = item.animState;
      const decay = step > 0 ? Math.exp(-step * 5.5) : 1;
      for (const k in anim.firing) {
        const next = anim.firing[k] * decay;
        anim.firing[k] = next < 0.01 ? 0 : next;
      }
      anim.speed = finite(row.speed);
      anim.visualSteer = finite(row.visualSteer);
      anim.leftTrackSpeed = finite(row.leftTrackSpeed ?? beltFallback);
      anim.rightTrackSpeed = finite(row.rightTrackSpeed ?? beltFallback);
      anim.rotorSpeed = this._rotorSpeed(item, row);
      anim.throttle = clamp(finite(row.enginePower ?? row.throttle), 0, 1);
      anim.ab = Number.isFinite(row.ab) ? clamp(row.ab, 0, 1)
        : (row.gearDown === undefined && anim.throttle > 0.78 ? clamp((anim.throttle - 0.78) / 0.22, 0, 1) : 0);
      anim.collective = clamp(finite(row.collective), 0, 1);
      anim.grounded = row.grounded ?? (row.st != null ? item.status?.grounded : true);
      anim.wreck = item.wreck;
      anim.engine = !item.wreck && (item.status?.engine || row.engineOn === true || item.occupied) && row.engineOn !== false;
      anim.railAmmo = loaded(railIndex);
      anim.bombAmmo = loaded(bombIndex);
      anim.yawRate = motion.yawRate;
      anim.pitchRate = motion.pitchRate;
      anim.rollRate = motion.rollRate;
      anim.gLoad = motion.gLoad;
      anim.time = this._clock;
      if (!item.walker) {
        item.model.animate(step, anim);
        this._animateHooks(item, anim, step);
      }
      const local = this.localView, inside = !!local && local.id === item.id;
      for (const actor of item.crew.values()) {
        actor.update(finite(row.visualSteer), { throttle: anim.throttle, pitchRate: anim.pitchRate, rollRate: anim.rollRate,
          stick: inside && local.seatId === actor.seatId ? local.stick : null });
        // First person from this seat: the own head and chest would fill the near plane.
        actor.setFirstPerson?.(inside && local.seatId === actor.seatId);
      }
      // From inside, the canopy glass is a faint tint instead of the exterior sheen.
      const glass = item.materials.glass;
      glass.userData.baseOpacity ??= glass.opacity;
      const opacity = inside ? VEHICLE_VIEW.insideGlassOpacity : glass.userData.baseOpacity;
      if (glass.opacity !== opacity) glass.opacity = opacity;
      const forced = item.walker ? this.cockpitOverride?.(item, inside) ?? null : null;
      this._cockpitOverlay(item, (forced ?? inside) && !item.wreck, step, camera, local);
      // A mount sight (chin gimbal, tank gunner's sight) looks from inside the
      // gun: the own hull, crew and rotor would fill the lens, so they hide.
      const sight = inside && local.sight === true && !item.wreck;
      if (item.model.group.visible === sight) item.model.group.visible = !sight;
      this._hpBar(item, row, cameraPosition);
      this._billboard(item, camera);
    }
  }

  /** Empty, whole, unmoved and out of the wheels' own range: nothing on it moves until its row does. */
  _parked(item, row, cameraPosition) {
    if (!cameraPosition || item.wreck || item.occupied || item.crew.size || item.walker || item.status?.burning || item.status?.engine) return false;
    if (item.kind === 'boat' || item.kind === 'fpv' || isAircraftType(item.kind) || row.engineOn || row.speed || item.hpBar.visible) return false;
    const { position, rotation } = item.root;
    return Math.abs(row.x - position.x) < 0.01 && Math.abs(row.y - position.y) < 0.01 && Math.abs(row.z - position.z) < 0.01
      && Math.abs(angleDelta(row.yaw, rotation.y)) < 0.002 && cameraPosition.distanceToSquared(position) > VEHICLE_VIEW.wheelFitRange ** 2;
  }

  _motionRates(item, row, step) {
    const m = item.motion;
    const yaw = finite(row.yaw), pitch = finite(row.pitch), roll = finite(row.roll);
    const vx = finite(row.vx), vy = finite(row.vy), vz = finite(row.vz);
    const hasAuthoritativeG = Number.isFinite(row.gLoad);
    if (!m.seeded) {
      m.yaw = yaw; m.pitch = pitch; m.roll = roll; m.vx = vx; m.vy = vy; m.vz = vz;
      m.yawRate = m.pitchRate = m.rollRate = 0; m.gLoad = hasAuthoritativeG ? clamp(row.gLoad, 0, 12) : 1;
      m.sampleDt = 0; m.seeded = true;
      return m;
    }
    if (step > 1e-4) {
      const blend = 1 - Math.exp(-step * 12);
      m.sampleDt += step;
      const changed = yaw !== m.yaw || pitch !== m.pitch || roll !== m.roll || vx !== m.vx || vy !== m.vy || vz !== m.vz;
      if (changed) {
        const dtSample = Math.max(step, m.sampleDt);
        const rawYaw = clamp(angleDelta(yaw, m.yaw) / dtSample, -8, 8);
        const rawPitch = clamp(angleDelta(pitch, m.pitch) / dtSample, -8, 8);
        const rawRoll = clamp(angleDelta(roll, m.roll) / dtSample, -10, 10);
        m.yawRate += (rawYaw - m.yawRate) * blend;
        m.pitchRate += (rawPitch - m.pitchRate) * blend;
        m.rollRate += (rawRoll - m.rollRate) * blend;
        if (!hasAuthoritativeG) {
          const ax = (vx - m.vx) / dtSample, ay = (vy - m.vy) / dtSample + 9.81, az = (vz - m.vz) / dtSample;
          const g = clamp(Math.hypot(ax, ay, az) / 9.81, 0, 12);
          m.gLoad += (g - m.gLoad) * blend;
        }
        m.yaw = yaw; m.pitch = pitch; m.roll = roll; m.vx = vx; m.vy = vy; m.vz = vz;
        m.sampleDt = 0;
      } else if (m.sampleDt >= 0.05) {
        m.yawRate += (0 - m.yawRate) * blend;
        m.pitchRate += (0 - m.pitchRate) * blend;
        m.rollRate += (0 - m.rollRate) * blend;
        if (!hasAuthoritativeG) m.gLoad += (1 - m.gLoad) * blend;
      }
      if (hasAuthoritativeG) m.gLoad += (clamp(row.gLoad, 0, 12) - m.gLoad) * blend;
    }
    return m;
  }

  _rotorSpeed(item, row) {
    if (item.kind === 'fpv') return item.wreck ? 0 : 1;
    if (!(item.kind === 'helicopter' || item.kind === 'gunship' || item.kind === 'transport') || item.wreck) return 0;
    if (Number.isFinite(row.rotorSpeed)) return clamp(row.rotorSpeed, 0, 1);
    // Authoritative rows (they always carry `st` for aircraft) omit a zero
    // rotorSpeed: a stopped rotor must not spin up from the crew heuristic.
    if (row.st != null) return 0;
    const running = item.occupied || row.airborne || Math.abs(row.speed || 0) > 0.1 || Math.abs(row.verticalSpeed || 0) > 0.1;
    item.fallbackRotor = finite(item.fallbackRotor) + ((running ? 1 : 0) - finite(item.fallbackRotor)) * 0.05;
    return item.fallbackRotor;
  }

  /** Optional model-declared animation hooks (spinners, radars, pistons, control surfaces, afterburners, props). */
  _animateHooks(item, anim, step) {
    const model = item.model, hooks = model.anim;
    // 1. Mount rotary barrel spinners (model.anim.spinners takes precedence over rig.spinNode; never double-step).
    const spinTick = (item._spinTick = (item._spinTick || 0) + 1);
    if (hooks?.spinners) {
      for (const s of hooks.spinners) {
        if (!s?.node) continue;
        const active = anim.wreck ? 0 : (s.mountId ? (anim.firing[s.mountId] || 0) : (anim.engine ? 1 : 0));
        this._stepSpinner(item, s.node, active, s.axis || 'z', s.maxRate ?? 45, step, spinTick);
      }
    }
    for (const rig of Object.values(model.mounts)) {
      if (rig.spinNode) this._stepSpinner(item, rig.spinNode, anim.wreck ? 0 : (anim.firing[rig.mountId] || 0), 'z', 48, step, spinTick);
    }
    // 2. Radars (opt-in list; models that already animate model.radar in animate() don't register here).
    if (hooks?.radars && !anim.wreck && step > 0) {
      for (const r of hooks.radars) {
        if (!r?.node) continue;
        const axis = r.axis || 'y';
        r.node.rotation[axis] = (r.node.rotation[axis] - (r.rate ?? 2.4) * step) % (Math.PI * 2);
      }
    }
    // 3. Hydraulic elevation pistons (aim cylinder + telescoping rod between baseAnchor and tipAnchor).
    if (hooks?.pistons) {
      for (const p of hooks.pistons) {
        if (!p?.cylinder || !p.baseAnchor || !p.tipAnchor) continue;
        const parent = p.cylinder.parent;
        if (!parent) continue;
        parent.updateWorldMatrix(true, false);
        p.baseAnchor.getWorldPosition(this._a);
        p.tipAnchor.getWorldPosition(this._b);
        parent.worldToLocal(this._a);
        parent.worldToLocal(this._b);
        this._direction.subVectors(this._b, this._a);
        const dist = Math.max(0.05, this._direction.length());
        this._direction.divideScalar(dist);
        p.cylinder.position.copy(this._a);
        p.cylinder.quaternion.setFromUnitVectors(this._up, this._direction);
        if (p.rod) {
          p.rod.position.copy(this._a);
          p.rod.quaternion.copy(p.cylinder.quaternion);
          p.rod.scale.y = dist / Math.max(0.05, p.restLength || 1);
        } else if (p.restLength > 0) {
          p.cylinder.scale.y = dist / p.restLength;
        }
      }
    }
    // 4. Aircraft aerodynamic control surfaces (pivoted at hinge line).
    if (hooks?.surfaces && !anim.wreck) {
      const s = hooks.surfaces, k = step > 0 ? 1 - Math.exp(-step * 14) : 1;
      const aileron = clamp(anim.rollRate * 0.25, -0.42, 0.42);
      const elevator = clamp(-anim.pitchRate * 0.28, -0.38, 0.38);
      const rudder = clamp(anim.yawRate * 0.3, -0.38, 0.38);
      const flap = anim.grounded ? 0.3 : anim.speed < 28 ? 0.18 : 0;
      if (s.aileronLeft) s.aileronLeft.rotation.x += (aileron - s.aileronLeft.rotation.x) * k;
      if (s.aileronRight) s.aileronRight.rotation.x += (-aileron - s.aileronRight.rotation.x) * k;
      if (s.elevatorLeft) s.elevatorLeft.rotation.x += (elevator - s.elevatorLeft.rotation.x) * k;
      if (s.elevatorRight) s.elevatorRight.rotation.x += (elevator - s.elevatorRight.rotation.x) * k;
      if (s.rudderLeft) s.rudderLeft.rotation.y += (rudder - s.rudderLeft.rotation.y) * k;
      if (s.rudderRight) s.rudderRight.rotation.y += (rudder - s.rudderRight.rotation.y) * k;
      if (s.flaps) s.flaps.rotation.x += (flap - s.flaps.rotation.x) * k;
    }
    // 5. Jet afterburner glow nodes (unified on authoritative row.ab with throttle fallback).
    if (hooks?.afterburners) {
      const power = anim.engine && !anim.wreck ? clamp(anim.ab, 0, 1) : 0;
      const lit = power > 0.02;
      const flicker = lit ? 0.88 + 0.12 * Math.sin(anim.time * 67 + item.root.id) : 0;
      for (const node of hooks.afterburners) {
        if (!node) continue;
        node.visible = lit;
        if (lit) node.scale.set(0.85 + power * 0.2, 0.85 + power * 0.2, (0.45 + power * 0.85) * flicker);
      }
    }
    // 6. Boat propellers (spin about local Z with speed + idle when engine is on).
    const propellers = hooks?.propellers || model.propellers;
    if (propellers && !anim.wreck && step > 0) {
      const spin = Math.abs(anim.speed) > 0.1 ? anim.speed * 3.8 : anim.engine ? 6 : 0;
      if (spin) for (let i = 0; i < propellers.length; i++) {
        const node = propellers[i];
        if (node) node.rotation.z = (node.rotation.z + spin * (i % 2 ? -1 : 1) * step) % (Math.PI * 2);
      }
    }
    // 7. FPV quadrotor props (spin alternating CW/CCW around local Y while alive).
    const props = hooks?.props || model.props;
    if (props && !anim.wreck && step > 0) {
      const spin = 65 * anim.rotorSpeed;
      for (let i = 0; i < props.length; i++) {
        const node = props[i];
        if (node) node.rotation.y = (node.rotation.y + spin * (i === 0 || i === 3 ? 1 : -1) * step) % (Math.PI * 2);
      }
    }
  }

  _stepSpinner(item, node, active, axis, maxRate, step, tick) {
    let state = item.spinners.get(node);
    if (!state) { state = { rate: 0, tick: -1 }; item.spinners.set(node, state); }
    if (state.tick === tick) return;
    state.tick = tick;
    const target = active > 0.05 ? maxRate : 0;
    const response = target > state.rate ? 18 : 4.5;
    state.rate += (target - state.rate) * (step > 0 ? 1 - Math.exp(-step * response) : 0);
    if (state.rate < 0.05) { state.rate = 0; return; }
    node.rotation[axis] = (node.rotation[axis] + state.rate * step) % (Math.PI * 2);
  }

  /** Pitch and roll fitted to the voxel support (the server's own function). */
  _groundAttitude(item, row, step, voxelFit = true) {
    const state = item.attitude;
    state.age += step;
    if (voxelFit && this.getBlock && !item.wreck) {
      const moved = Math.hypot(row.x - state.x, row.z - state.z) > 0.05 || Math.abs(angleDelta(row.yaw, state.yaw)) > 0.01;
      if (moved || state.age >= VEHICLE_VIEW.attitudeResample || !Number.isFinite(state.x)) {
        const fit = groundAttitude(this.getBlock, item.kind, row.x, row.z, row.yaw, row.y);
        state.targetPitch = fit.pitch; state.targetRoll = fit.roll;
        state.x = row.x; state.z = row.z; state.yaw = row.yaw; state.age = 0;
      }
    } else {
      // Without a world (captures, tests) trust the row's published attitude.
      state.targetPitch = finite(row.pitch); state.targetRoll = finite(row.roll);
    }
    const k = state.seeded ? 1 - Math.exp(-step * VEHICLE_VIEW.attitudeRate) : 1;
    state.pitch += (state.targetPitch - state.pitch) * k;
    state.roll += (state.targetRoll - state.roll) * k;
    state.seeded = true;
  }

  /** Spring body over the running gear: squat, dive, lean, terrain heave and shot rock. */
  _suspension(item, row, step, cameraPosition) {
    const spring = item.spring, body = item.model.body;
    const handling = vehicleDef(item.kind)?.handling;
    const tracked = handling === 'tracked';
    if (!body || item.wreck) {
      if (body) body.rotation.set(0, 0, 0);
      if (body && (tracked || handling === 'wheeled')) body.position.y = 0;
      return;
    }
    const speed = finite(row.speed);
    if (!spring.seeded) { spring.speed = speed; spring.yaw = row.yaw; spring.seeded = true; }
    if (step <= 0) return;
    const accel = clamp((speed - spring.speed) / step, -20, 20);
    const yawRate = angleDelta(row.yaw, spring.yaw) / step;
    spring.speed = speed; spring.yaw = row.yaw;
    // Sample the residual under individual links/wheels only up close. The root and
    // its authoritative ground attitude remain independent of this spring.
    const near = !cameraPosition || cameraPosition.distanceToSquared(item.root.position) < VEHICLE_VIEW.wheelFitRange ** 2;
    const sampler = tracked ? item.model.suspension : item.model.wheelSuspension;
    const support = sampler?.update(near ? this.getBlock : null, item.root, step) ?? null;
    const scale = tracked ? 0.75 : item.kind === 'boat' ? 0.3 : item.kind === 'artillery' ? 0.85 : 1;
    // Subtle speed-scaled chassis bounce on moving wheeled vehicles (zero when parked).
    const move = handling === 'wheeled' && !support ? clamp((Math.abs(speed) - 1.5) / 11, 0, 1) : 0;
    const phase = this._clock * (9 + Math.abs(speed) * 0.6) + item.root.id * 1.7;
    const rumblePitch = move * Math.sin(phase) * 0.0055;
    const rumbleRoll = move * Math.cos(phase * 1.37) * 0.007;
    const rumbleHeave = move * (Math.sin(phase * 1.8) * 0.014 + Math.cos(phase * 0.9) * 0.008);
    const targetPitch = clamp(accel * 0.004 * scale + (support?.pitch || 0) * 0.6 + rumblePitch, -0.05, 0.05);
    const targetRoll = clamp(-yawRate * speed * 0.004 * scale + (support?.roll || 0) * 0.65 + rumbleRoll, -0.06, 0.06);
    const targetHeave = support ? support.heave * 0.65 : rumbleHeave;
    const k = VEHICLE_VIEW.spring, c = 2 * Math.sqrt(k) * VEHICLE_VIEW.damping;
    // Short substeps keep a dropped frame from snapping the cab to its stop.
    const ticks = tracked || support ? Math.ceil(step * 90) : 1, dt = step / ticks;
    for (let i = 0; i < ticks; i++) {
      spring.vp += (k * (targetPitch - spring.pitch) - c * spring.vp) * dt;
      spring.vr += (k * (targetRoll - spring.roll) - c * spring.vr) * dt;
      spring.pitch = clamp(spring.pitch + spring.vp * dt, -0.12, 0.12);
      spring.roll = clamp(spring.roll + spring.vr * dt, -0.12, 0.12);
      if (support || handling === 'wheeled') {
        spring.vh += (k * (targetHeave - spring.heave) - c * spring.vh) * dt;
        spring.heave = clamp(spring.heave + spring.vh * dt, -0.08, 0.10);
      }
    }
    if (support || handling === 'wheeled') body.position.y = spring.heave;
    body.rotation.set(spring.pitch, 0, spring.roll);
  }

  /** Slew every articulated mount toward the authoritative world aim. */
  _aimMounts(item, row, step) {
    const k = 1 - Math.exp(-step * VEHICLE_VIEW.mountSlew);
    const driven = new Set();
    for (const rig of Object.values(item.model.mounts)) {
      if (rig.fixed) continue;
      const aim = mountAim(row, rig.mountId);
      if (!aim) continue;
      const state = item.mounts.get(rig.key) || { yaw: 0, pitch: 0, seeded: false };
      item.mounts.set(rig.key, state);
      // World aim -> the yaw node's parent frame.
      const dir = vehicleDirection(aim.yaw, aim.pitch);
      rig.yawNode.parent.getWorldQuaternion(this._quaternion).invert();
      this._direction.set(dir[0], dir[1], dir[2]).applyQuaternion(this._quaternion);
      const localYaw = Math.atan2(-this._direction.x, -this._direction.z);
      const localPitch = Math.atan2(this._direction.y, Math.hypot(this._direction.x, this._direction.z));
      if (!Number.isFinite(localYaw) || !Number.isFinite(localPitch)) continue;
      if (!state.seeded) { state.yaw = localYaw; state.pitch = localPitch; state.seeded = true; }
      else { state.yaw += angleDelta(localYaw, state.yaw) * k; state.pitch += (localPitch - state.pitch) * k; }
      if (!driven.has(rig.yawNode)) {
        rig.yawNode.rotation.y = state.yaw;
        rig.yawNode.updateWorldMatrix(false, true);
        driven.add(rig.yawNode);
      }
      if (rig.pitchNode !== rig.yawNode) { rig.pitchNode.rotation.x = state.pitch; rig.pitchNode.updateWorldMatrix(false, true); }
      item.animState.mountYaw[rig.mountId] = state.yaw;
      item.animState.mountPitch[rig.mountId] = state.pitch;
    }
  }

  _recoil(item, step) {
    for (const [slotKey, entry] of item.sideRecoil) {
      const node = entry.node;
      if (!node) { item.sideRecoil.delete(slotKey); continue; }
      const base = node.userData.restZ ??= node.position.z;
      const next = entry.amount * Math.exp(-step / entry.returnTime);
      node.position.z = base + next;
      if (next < 0.002) { node.position.z = base; item.sideRecoil.delete(slotKey); }
      else entry.amount = next;
    }
    for (const [key, amount] of item.recoil) {
      const rig = item.model.mounts[key];
      if (!rig?.recoilNode) {
        if (rig?.recoilNodes?.length) {
          let maxSide = 0;
          for (const entry of item.sideRecoil.values()) {
            if (entry.key === key && entry.amount > maxSide) maxSide = entry.amount;
          }
          if (maxSide >= 0.002) item.recoil.set(key, maxSide);
          else item.recoil.delete(key);
        } else {
          item.recoil.delete(key);
        }
        continue;
      }
      const base = rig.recoilNode.userData.restZ ??= rig.recoilNode.position.z;
      const tau = rig.recoilReturn ?? VEHICLE_VIEW.recoilReturn;
      const next = amount * Math.exp(-step / tau);
      rig.recoilNode.position.z = base + next;
      if (next < 0.002) { rig.recoilNode.position.z = base; item.recoil.delete(key); }
      else item.recoil.set(key, next);
    }
  }

  /** Friendly crewed hulls within range show HP; never your own or parked ones. */
  _hpBar(item, row, cameraPosition) {
    const own = this.selfId != null && vehicleOccupiedSeats(row).some(seat => seat.occupantId === this.selfId);
    const friendly = this.selfTeam != null && row.team === this.selfTeam;
    const near = cameraPosition ? cameraPosition.distanceTo(item.root.position) <= VEHICLE_VIEW.hpBarRange : true;
    const show = !item.wreck && item.occupied && !own && friendly && near && item.ratio < 0.999;
    item.hpBar.visible = show;
    if (show) setHpBar(item.hpBar, item.ratio);
  }

  _billboard(item, camera) {
    if (!camera || !item.hpBar.visible) return;
    item.root.getWorldQuaternion(this._quaternion);
    item.hpBar.quaternion.copy(this._quaternion.invert().multiply(this._cameraRotation));
  }

  /** First-person cockpit dressing (frames, panel, displays) on the local hull only, built on first use. */
  _cockpitOverlay(item, wanted, step = 0, camera = null, local = null) {
    if (wanted && !item.cockpit && cockpitOverlay.hasCockpitOverlay(item.kind)) {
      item.cockpit = cockpitOverlay.makeCockpitOverlay(item.kind, { team: item.team, model: item.model, seatId: local?.seatId ?? null });
      if (item.cockpit) {
        const host = item.cockpit.frame === 'turret' && item.model.turret ? item.model.turret : (item.model.body || item.model.group);
        host.add(item.cockpit.group);
        if (item.cockpit.turretGroup && item.model.turret) item.model.turret.add(item.cockpit.turretGroup);
      }
    }
    if (item.cockpit) {
      item.cockpit.group.visible = wanted;
      if (item.cockpit.turretGroup) item.cockpit.turretGroup.visible = wanted;
    }
    // Live cockpits (MFDs, gauges, HUDs, warning lamps) follow the presented row and seat context.
    if (wanted && item.cockpit?.update) {
      const ctx = this._cockpitCtx;
      ctx.dt = step; ctx.seatId = local?.seatId ?? null; ctx.sight = local?.sight === true;
      ctx.clock = this._clock ?? 0; ctx.time = this._clock ?? 0;
      ctx.model = item.model; ctx.team = item.team; ctx.camera = camera; ctx.firing = item.animState.firing;
      ctx.pitchRate = item.animState.pitchRate;
      ctx.rollRate = item.animState.rollRate;
      ctx.yawRate = item.animState.yawRate;
      ctx.stick = local?.stick ?? null;
      ctx.seated = !!local && local.id === item.id;
      const contacts = this._cockpitContacts;
      contacts.length = 0;
      if (item.kind === 'plane') {
        for (const other of this.items.values()) {
          if (other === item || other.wreck || !other.row || !(other.row.hp > 0)) continue;
          const airborne = isAircraftType(other.kind) && other.row.grounded === false;
          const friendly = item.row?.team != null && other.row.team === item.row.team;
          const spotted = other.row.sp === 1;
          if (!airborne && !friendly && !spotted) continue;
          contacts.push({
            id: other.id, x: other.root.position.x, y: other.root.position.y, z: other.root.position.z,
            team: other.row.team ?? null, type: other.kind,
          });
        }
      }
      ctx.contacts = contacts;
      item.cockpit.update(item.row, ctx);
    }
    // Voxel parts the dressing replaces or that would box in a first-person seat fold away.
    // Two-pass restore-then-hide so a node shared across multiple seats or lists is never clobbered.
    const hiddenAll = item.model.firstPersonHidden;
    const hiddenBySeat = item.model.firstPersonHiddenBySeat;
    if (hiddenAll) for (const node of hiddenAll) if (node) node.visible = true;
    if (hiddenBySeat) {
      for (const seatId in hiddenBySeat) {
        const nodes = hiddenBySeat[seatId];
        if (nodes) for (const node of nodes) if (node) node.visible = true;
      }
    }
    if (wanted) {
      if (hiddenAll) for (const node of hiddenAll) if (node) node.visible = false;
      const seatNodes = hiddenBySeat && local?.seatId ? hiddenBySeat[local.seatId] : null;
      if (seatNodes) for (const node of seatNodes) if (node) node.visible = false;
    }
  }

  /**
   * The local player's seat while its camera is first person (VehicleCamera
   * cockpit view or a mount sight): { id, seatId, sight } or null. That seat's
   * crew avatar drops its head from the next update on; with `sight` the
   * whole hull model hides (the camera looks from inside the gun).
   */
  setLocalView(view = null) {
    this.localView = view && view.id != null && view.seatId
      ? { id: String(view.id), seatId: String(view.seatId), sight: view.sight === true, stick: view.stick ?? null } : null;
  }

  presentedRow(id) {
    const item = this.items.get(String(id));
    const predicted = item?.walker && !item.wreck ? this.predicted.get(item.id) : null;
    if (predicted && item.row) return { ...item.row, x: predicted.x, y: predicted.y, z: predicted.z, yaw: predicted.yaw, pitch: 0, roll: 0 };
    if (!item?.row) return null;
    const pose = { ...item.row, x: item.root.position.x, y: item.root.position.y, z: item.root.position.z,
      yaw: item.root.rotation.y, pitch: item.root.rotation.x, roll: item.root.rotation.z };
    if (item.kind === 'tank' || item.kind === 'aa') {
      pose.cabPitch = item.model.body.rotation.x;
      pose.cabRoll = item.model.body.rotation.z;
      pose.cabHeave = item.model.body.position.y;
    }
    return pose;
  }

  /**
   * Client-predicted pose `{ x, y, z, yaw }` for one walker (titan-predict.js, §5.1),
   * used by update() and presentedRow() instead of the eased row; null clears it.
   */
  setPredictedPose(id, pose = null) {
    if (id == null) return false;
    const key = String(id);
    if (!pose || ![pose.x, pose.y, pose.z, pose.yaw].every(Number.isFinite)) { this.predicted.delete(key); return false; }
    this.predicted.set(key, { x: pose.x, y: pose.y, z: pose.z, yaw: pose.yaw });
    return true;
  }

  /** World muzzle pose of a mount from the rendered rig: { origin, dir }. */
  mountWorldPose(id, mount, { side = 0 } = {}) {
    const item = this.items.get(String(id));
    const key = item && canonicalMountKey(item.kind, mount);
    const rig = key && item.model.mounts[key];
    if (!rig) return null;
    const muzzle = rig.muzzles[side % rig.muzzles.length] || rig.muzzle;
    muzzle.updateWorldMatrix(true, false);
    const origin = muzzle.getWorldPosition(new THREE.Vector3());
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(muzzle.getWorldQuaternion(new THREE.Quaternion()));
    return { origin: origin.toArray(), dir: dir.toArray(), key };
  }

  /** The rendered item (model, emitters, presented root) for FX consumers. */
  item(id) { return this.items.get(String(id)) || null; }

  fragmentSource(id) { const item = this.items.get(String(id)); return item?.row ? { root: item.root, row: item.row } : null; }

  destructionFragments(id, options = {}) {
    const item = this.items.get(String(id)); if (!item?.row) return [];
    const event = options.event;
    if (event && item.cancelledDestructions.has(eventKey(event))) return false;
    if (!event) return createVehicleFragments(item.model, options);
    const position = eventFeet(event, item.kind); if (!position) return [];
    const pending = item.pendingDestruction;
    // Extract the tagged chunks at the blast's authoritative position, before
    // the wreck geometry drops them.
    item.root.position.copy(position);
    if (pending) item.root.quaternion.copy(pending.quaternion);
    item.root.updateMatrixWorld(true);
    const pieces = createVehicleFragments(item.model, options);
    item.pendingDestruction = null;
    this._damagePresentation(item, { ...item.row, hp: 0 }, true);
    return pieces;
  }

  /** Contact blobs per wheel or track pair (ContactShadows.add). */
  addContactShadows(shadows) {
    for (const item of this.items.values()) {
      if (!item.row || !item.root.visible) continue;
      const yaw = item.root.rotation.y;
      for (const contact of item.model.contacts || []) {
        this._vector.set(contact.x, 0, contact.z).applyQuaternion(item.root.quaternion).add(item.root.position);
        shadows.add(this._vector.x, item.root.position.y + 0.1, this._vector.z, contact.radius,
          (contact.strength ?? 0.5) * (item.wreck ? 0.8 : 1), contact.stretch ?? 1, yaw + (contact.across ? Math.PI / 2 : 0));
      }
    }
  }

  remove(id) {
    id = String(id); const item = this.items.get(id); if (!item) return;
    clearCrew(item);
    item.cockpit?.turretGroup?.removeFromParent?.();
    item.cockpit?.dispose(); item.cockpit = null;
    item.hpBar.geometry.dispose();
    for (const mesh of item.model.kit.extraMeshes) if (mesh.userData.ownedGeometry) mesh.geometry.dispose();
    for (const material of Object.values(item.materials)) material.dispose();
    item.root.removeFromParent(); this.items.delete(id); this.predicted.delete(id);
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    for (const id of [...this.items.keys()]) this.remove(id);
    for (const entry of this._warmup.model?.kit?.instanced || []) entry.mesh?.dispose?.();
    for (const mesh of this._warmup.model?.kit?.extraMeshes || []) if (mesh.userData?.ownedGeometry) mesh.geometry?.dispose?.();
    for (const overlay of this._warmup.cockpits || []) overlay.dispose?.();
    for (const material of this._warmup.materials) material.dispose();
    for (const geometry of this._warmup.geometries) geometry.dispose();
    this._warmup.group.removeFromParent();
    this.group.removeFromParent();
  }
}
