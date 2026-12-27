import { isFalke } from '../../../shared/invasion/flight.js';
import { vehicleOccupiedSeats } from '../../../shared/vehicle-seats.js';
import { VEHICLE_WEAPONS, vehicleDef, vehicleMaxHp, mountAim } from '../../../shared/vehicle-defs.js';
import { vehicleStatus, vehicleMountOrder, decodeConquestPlayer, vehicleHullType } from '../../../shared/conquest-contract.js';
import { isTitanType, decodeTitanRow, TITAN_CHASSIS, TITAN_PHASE } from '../../../shared/titan-contract.js';
import { FOOTSTEP_SLOTS, footstepMaterial } from '../audio/footsteps.js';
import { ASPHALT, MUD, isSolidBlock } from '../../../shared/world/blocks.js';
import { PICKAXE_DIG_SLOTS } from '../audio/pickaxe.js';
import { createVoices } from '../audio/primitives.js';
import { channelBus } from '../audio/sound-mix.js';
import { riverSurfaceAt } from '../../../shared/world/battlefield-plans.js';
import { LocalSampleBank } from '../audio/samples.js';

/** Presentation limits for the state-driven vehicle sounds (metres, counts). */
export const VEHICLE_AUDIO = Object.freeze({
  groundRange: 90, airRange: 170, maxEngineLoops: 4,
  burnRange: 70, maxBurnLoops: 2, wreckBurnSeconds: 14,
  hatchRange: 40, alarmFraction: 0.3,
  // Rotor spool cues: wind-up leaving rest, spool-down once an empty rotor slows.
  spoolRange: 170, spoolStart: 0.05, spoolDownFrom: 0.6,
  // Jet pass: a fast plane whose closest approach is near and imminent.
  flybyRange: 110, flybySpeed: 45, flybyLead: 4.6, flybyCooldown: 8,
  // Turret servo: traverse rate (rad/s) at full whine, hold after the last change.
  turretRange: 40, turretFullRate: 0.9, turretHold: 0.14,
  // Wading: hull within the river corridor near the surface; jeep skid on hard turns.
  wadeRange: 70, wadeDepth: 2.6, skidSpeed: 7, skidYawRate: 1.1, skidCooldown: 2.5,
  // FPV drone buzz: heard this far (the defender's warning).
  droneRange: 80,
});
const AIRCRAFT = new Set(['helicopter', 'gunship', 'transport', 'plane']);
const ROTORCRAFT = new Set(['helicopter', 'gunship', 'transport']);
const wrapAngle = angle => Math.atan2(Math.sin(angle), Math.cos(angle));

/** Horizontal distance from (x, z) to a polyline of [x, z] points. */
export function polylineDistance(x, z, points) {
  let best = Infinity;
  for (let i = 1; i < (points?.length || 0); i++) {
    const [ax, az] = points[i - 1], [bx, bz] = points[i];
    const dx = bx - ax, dz = bz - az, len = dx * dx + dz * dz;
    const t = len > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len)) : 0;
    best = Math.min(best, Math.hypot(x - (ax + dx * t), z - (az + dz * t)));
  }
  return best;
}

/**
 * Closest approach of a body at `pos` moving with `vel` to `listener`:
 * { time (s, may be negative), distance (m), point }.
 */
export function closestApproach(pos, vel, listener) {
  const rx = pos[0] - listener[0], ry = pos[1] - listener[1], rz = pos[2] - listener[2];
  const vv = vel[0] * vel[0] + vel[1] * vel[1] + vel[2] * vel[2];
  const time = vv > 1e-6 ? -(rx * vel[0] + ry * vel[1] + rz * vel[2]) / vv : 0;
  const point = [pos[0] + vel[0] * time, pos[1] + vel[1] * time, pos[2] + vel[2] * time];
  return { time, distance: Math.hypot(point[0] - listener[0], point[1] - listener[1], point[2] - listener[2]), point };
}
const clock = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()) / 1000;

const finite = value => Number.isFinite(value) ? value : 0;
const listenerOf = value => Array.isArray(value) ? value : [value?.x, value?.y ?? 0, value?.z];
const distanceTo = (pos, listener) => Math.hypot(pos[0] - listener[0], pos[1] - listener[1], pos[2] - listener[2]);
const LOCK_MODES = Object.freeze([null, 'locking', 'locked', 'inbound']);

// Hard surfaces transmit the links and shoes. Loose ground trades their top
// end for rolling debris. Each side can be on a different material by a road.
const TRACK_SURFACE = Object.freeze({
  pavement: { hardness: 0.76, grit: 0 }, stone: { hardness: 0.9, grit: 0.13 },
  metal: { hardness: 1, grit: 0 }, wood: { hardness: 0.56, grit: 0.15 },
  gravel: { hardness: 0.54, grit: 1 }, grass: { hardness: 0.23, grit: 0.48 },
  sand: { hardness: 0.15, grit: 0.72 }, mud: { hardness: 0.05, grit: 0.35 },
});

function trackSurfaceAt(getBlock, x, y, z) {
  // Match the short ground probe used for the rendered track marks. Smooth
  // terrain can put the standing point above the topmost solid cell.
  const bx = Math.floor(x), bz = Math.floor(z), top = Math.floor(y + 0.5);
  for (let by = top; by >= top - 2; by--) {
    const block = getBlock(bx, by, bz);
    if (!block || !isSolidBlock(block)) continue;
    if (block === ASPHALT) return TRACK_SURFACE.pavement;
    if (block === MUD) return TRACK_SURFACE.mud;
    return TRACK_SURFACE[footstepMaterial(block)] ?? TRACK_SURFACE.pavement;
  }
  return TRACK_SURFACE.pavement;
}

function treadMotion(state, row, getBlock, now) {
  const left = finite(row.leftTrackSpeed), right = finite(row.rightTrackSpeed);
  const pitch = finite(row.pitch), roll = finite(row.roll);
  if (getBlock && now >= (state.nextProbe ?? 0) && (left || right || row.speed)) {
    // Sample only the four audible engines, at most ten times per second.
    state.nextProbe = now + 0.1;
    const yaw = finite(row.yaw);
    const dx = 1.3 * Math.cos(yaw), dz = -1.3 * Math.sin(yaw), dy = 1.3 * Math.sin(roll);
    const a = trackSurfaceAt(getBlock, row.x - dx, row.y - dy, row.z - dz);
    const b = trackSurfaceAt(getBlock, row.x + dx, row.y + dy, row.z + dz);
    state.road = { hardness: (a.hardness + b.hardness) / 2, grit: (a.grit + b.grit) / 2 };
  }
  return { left, right, pitch, roll, y: row.y, road: state.road ?? TRACK_SURFACE.pavement };
}

/**
 * Owns the Conquest vehicle sounds that follow snapshot state: engine loops
 * (any occupied seat keeps a hull's engine running, so a jeep carrying only
 * passengers still drones), burning crackle, hatch slams when seats change,
 * reload clunks and, for the local crew, the damage alarm and lock tones.
 * Weapon reports come from authoritative shoot events (VehicleFx).
 */
export class VehicleAudio {
  /** `river`: optional { points, width, surfaceY, reservoir? } (conquestPlanFor(map).river) for the wading cue. */
  constructor(sfx, { river = null, getBlock = null } = {}) {
    this.sfx = sfx;
    this.river = river && Array.isArray(river.points) ? river : null;
    this.getBlock = typeof getBlock === 'function' ? getBlock : null;
    this.active = new Set();
    this.burning = new Set();
    this.seats = new Map();     // vehicleId -> crew ids (changing seats keeps the hatch closed)
    this.reloads = new Map();   // 'vehicleId:mountKey' -> reload100 last frame
    this.motion = new Map();    // vehicleId -> per-hull cue state (rotor, flyby, turret, wade, skid)
    this.turrets = new Set();
    this.wading = new Set();
    this._cues = false;
    this.jetCockpit = new JetCockpitAudio(sfx); // seated jet pilot envelope cues (wind, G-buffet, AB/airbrake, stall/GPWS, touchdown)
    this.titan = new TitanSynth(sfx);   // titanfall walkers: synthesized loops and one-shots (docs/titanfall.md §7.4)
  }

  // Titan one-shots (titan-presentation.js calls these from rig events and authoritative events).
  titanFootfall(pos, strength = 1, options) { this.titan.footfall(pos, strength, options); }
  titanLanding(pos, strength = 1, options) { this.titan.landing(pos, strength, options); }
  titanDash(pos, { self = false } = {}) { this.titan.dash(pos, { self }); }
  titanShot(weapon, pos, { self = false, charge = 0, split = false, ability = false, vehicleId = null } = {}) {
    this.titan.shot(weapon, pos, { self, charge, split, ability, vehicleId });
  }
  titanCue(kind, pos, options) { this.titan.cue(kind, pos, options); }
  /** Where a titan primary round, a T-203 shell or a Leadwall pellet hit. */
  titanImpact(weapon, pos) { this.titan.impact(weapon, pos); }
  titanRicochet(pos) { this.titan.ricochet(pos); }
  /** Own rounds landing on armour ('hit') or dooming a titan ('doom'), heard in the head. */
  titanConfirm(kind = 'hit') { this.titan.confirm(kind); }
  /** The titan weapon bank (audio/titan-bank.js), decoded in the background; the synth stands in until then. */
  loadTitanBank(manifest, fetchImpl) { return this.titan.loadBank(manifest, fetchImpl); }
  unloadTitanBank() { this.titan.unloadBank(); }

  /**
   * rows: snapshot vehicle rows; listenerPosition: camera position;
   * context.self: the local player row (lock tones, alarm, reload clunks);
   * context.groundFires: snapshot fire fields (the jet's bomb fires, the
   * coarse-grid ones, roar like a burning hull).
   */
  update(rows, listenerPosition, { self = null, now = clock(), groundFires = null } = {}) {
    const listener = listenerOf(listenerPosition);
    const audible = listener.every(Number.isFinite);
    this.titan.listener = audible ? listener : null;
    const list = Array.isArray(rows) ? rows : [];
    const selfId = self?.id != null ? String(self.id) : null;
    const candidates = [], fires = [], titans = [];
    let ownHull = null, ownSeat = null;
    const presentSeats = new Map();
    for (const row of list) {
      const def = vehicleDef(row);
      if (!row || row.id == null || !def) continue;
      const pos = [row.x, row.y, row.z];
      if (!pos.every(Number.isFinite)) continue;
      const id = String(row.id);
      const alive = row.hp > 0 && !row.wreck;
      const seats = alive ? vehicleOccupiedSeats(row) : [];
      presentSeats.set(id, new Set(seats.map(seat => seat.occupantId)));
      if (selfId) {
        const mine = seats.find(seat => String(seat.occupantId) === selfId);
        if (mine) { ownHull = row; ownSeat = mine.id; }
      }
      if (!audible) continue;
      const distance = distanceTo(pos, listener);
      const status = vehicleStatus(row);
      this._motionCues(row, id, pos, distance, listener, seats, alive, selfId, now, status.grounded);
      // Burning hulls and fresh wrecks crackle.
      const wreckAge = Number.isFinite(row.wreckAge) ? row.wreckAge : 0;
      if ((alive && status.burning) || (!alive && wreckAge < VEHICLE_AUDIO.wreckBurnSeconds)) {
        if (distance <= VEHICLE_AUDIO.burnRange) fires.push({ id, pos, distance, intensity: alive ? 0.8 : 1 - wreckAge / VEHICLE_AUDIO.wreckBurnSeconds });
      }
      if (!alive) continue;
      // Titans: their own reactor and servo loops instead of a vehicle engine loop.
      if (isTitanType(row.type)) { if (distance <= TITAN_AUDIO.loopRange) titans.push({ row, id, pos, distance, self: seats.some(seat => String(seat.occupantId) === selfId) }); continue; }
      const speed = Math.abs(finite(row.speed));
      const trackSpeed = Math.max(Math.abs(finite(row.leftTrackSpeed)), Math.abs(finite(row.rightTrackSpeed)));
      const occupied = seats.length > 0;
      const rotorSpeed = Math.max(0, Math.min(1, finite(row.rotorSpeed)));
      const enginePower = Math.max(0, Math.min(1, finite(row.enginePower)));
      const handling = def.handling;
      // A deployed mortar has no engine: no loop.
      if (handling === 'emplacement') continue;
      // An FPV drone buzzes while its motors run (a cut link falls silent).
      if (handling === 'drone') {
        if (row.engineOn !== false && distance <= VEHICLE_AUDIO.droneRange) candidates.push({ row, id, pos, distance, speed, trackSpeed: 0, occupied: true, rotorSpeed: 1, enginePower: 1 });
        continue;
      }
      const flying = handling === 'rotor' || handling === 'fixedwing';
      if (handling === 'rotor' ? rotorSpeed <= 0.01
        : handling === 'fixedwing' ? !occupied || row.engineOn === false || enginePower <= 0.01
          : !occupied && Math.max(speed, trackSpeed) < 0.15) continue;
      if (distance > (flying ? VEHICLE_AUDIO.airRange : VEHICLE_AUDIO.groundRange)) continue;
      candidates.push({ row, id, pos, distance, speed, trackSpeed, occupied, rotorSpeed, enginePower });
    }
    for (const id of [...this.motion.keys()]) if (!presentSeats.has(id)) this._forget(id);
    // The chase camera can put other vehicles closer than the player's own.
    // Keep an interior engine in the same four-slot budget in traffic.
    candidates.sort((a, b) => (b.row === ownHull) - (a.row === ownHull) || a.distance - b.distance || a.id.localeCompare(b.id));
    const selected = candidates.slice(0, VEHICLE_AUDIO.maxEngineLoops);
    const next = new Set(selected.map(({ id }) => `conquest:${id}`));
    for (const key of this.active) if (!next.has(key)) this.sfx.stopVehicleLoop(key);
    for (const { row, id, pos, speed, trackSpeed, occupied, rotorSpeed, enginePower } of selected) {
      const state = this.motion.get(id);
      // Ground snapshots carry signed speed along the hull instead of vx/vz.
      const yaw = row.yaw, signed = finite(row.speed);
      const velocity = AIRCRAFT.has(row.type) ? [finite(row.vx), finite(row.vy), finite(row.vz)]
        : row.type === 'fpv' ? state?.velocity
          : Number.isFinite(yaw) ? [-Math.sin(yaw) * signed, 0, -Math.cos(yaw) * signed] : null;
      this.sfx.vehicleLoop(`conquest:${id}`, pos, row.type,
        { speed, trackSpeed, occupied, rotorSpeed, enginePower, engineOn: row.engineOn !== false, self: row === ownHull, velocity,
          treads: row.type === 'tank' ? treadMotion(state, row, this.getBlock, now) : null,
          reverse: signed < 0, wading: this.wading.has(id), collective: finite(row.collective) });
    }
    this.active = next;
    if (titans.length || this.titan.loops.size || this.titan.weapon.size || this.titan.bursts.size) this.titan.update(titans, listener, now);

    if (audible) for (const field of Array.isArray(groundFires) ? groundFires : []) {
      if (!(field?.cellSize > 1) || field.id == null) continue;
      const pos = [field.x, field.y, field.z], distance = pos.every(Number.isFinite) ? distanceTo(pos, listener) : Infinity;
      if (distance <= VEHICLE_AUDIO.burnRange) fires.push({ id: `field:${field.id}`, pos, distance, intensity: 1 });
    }
    fires.sort((a, b) => a.distance - b.distance || a.id.localeCompare(b.id));
    const burning = new Set();
    for (const fire of fires.slice(0, VEHICLE_AUDIO.maxBurnLoops)) {
      burning.add(fire.id);
      this.sfx.vehicleBurning?.(`burn:${fire.id}`, fire.pos, fire.intensity);
    }
    for (const id of this.burning) if (!burning.has(id)) this.sfx.stopVehicleBurning?.(`burn:${id}`);
    this.burning = burning;

    // Hatch cues when a nearby hull gains or loses crew.
    if (audible) for (const row of list) {
      if (row?.id == null || isTitanType(row.type) || row.type === 'mortar') continue;
      const id = String(row.id), now = presentSeats.get(id), before = this.seats.get(id);
      if (!now || !before) continue;
      const pos = [row.x, row.y, row.z];
      if (!pos.every(Number.isFinite) || distanceTo(pos, listener) > VEHICLE_AUDIO.hatchRange) continue;
      const entered = [...now].some(crew => !before.has(crew)), left = [...before].some(crew => !now.has(crew));
      if (entered) this.sfx.vehicleHatch?.(pos, { enter: true, self: now.has(selfId) }, row.type);
      else if (left && row.hp > 0 && !row.wreck && !(row.type === 'plane' && row.grounded === false)) {
        this.sfx.vehicleHatch?.(pos, { enter: false, self: now.has(selfId) }, row.type);
      }
    }
    this.seats = presentSeats;

    this._crewCues(ownHull, ownSeat, self);
    this.jetCockpit.update(audible && ownHull?.type === 'plane' ? ownHull : null, now);
  }

  /** Alarm, lock tones and reload clunks for the local crew. */
  _crewCues(row, seatId, self) {
    if (!row) {
      if (this._cues) this.sfx.vehicleAlarm?.(false);
      this.sfx.vehicleLockTone?.(this._lockerMode(self));
      this._cues = false;
      this.reloads.clear();
      return;
    }
    this._cues = true;
    const ratio = finite(row.hp) / Math.max(1, vehicleMaxHp(row));
    const alarm = ratio > 0 && ratio < VEHICLE_AUDIO.alarmFraction;
    // Aircraft sound a master-caution chime, ground hulls a klaxon.
    if (alarm && AIRCRAFT.has(row.type)) this.sfx.vehicleAlarm?.(true, { air: true });
    else this.sfx.vehicleAlarm?.(alarm);
    // A lock on the own hull outranks the own seeker.
    // An incoming sight-guided missile (row `msl`) sounds like a missile inbound.
    const threat = row.msl ? 'inbound' : LOCK_MODES[Math.max(0, Math.min(3, finite(row.lk) | 0))];
    this.sfx.vehicleLockTone?.(threat || this._lockerMode(self));
    // TitanSynth synchronizes the dedicated reload take to its own mount.
    if (isTitanType(row.type)) { this.reloads.clear(); return; }
    // Reload complete: the seat's mount reload counter returns to zero.
    const order = vehicleMountOrder(row.type);
    const seen = new Set();
    order.forEach((key, index) => {
      if (!key.startsWith(`${seatId}:`)) return;
      const state = Array.isArray(row.mounts?.[index]) ? row.mounts[index] : null;
      const reload = state ? finite(state[4]) : 0;
      const slot = `${row.id}:${key}`;
      seen.add(slot);
      const before = this.reloads.get(slot);
      if (Number.isFinite(before) && before > 0 && reload <= 0) {
        this.sfx.vehicleReload?.([row.x, row.y, row.z], { self: true, heavy: row.type === 'tank' && key.endsWith(':main') });
      }
      this.reloads.set(slot, reload);
    });
    for (const slot of this.reloads.keys()) if (!seen.has(slot)) this.reloads.delete(slot);
  }

  /**
   * Per-hull cues derived from successive snapshot rows: rotor spool-up and
   * spool-down, jet passes at closest approach, turret traverse, wading and
   * jeep skids. Every cue is presentation of authoritative row fields.
   */
  _motionCues(row, id, pos, distance, listener, seats, alive, selfId, now, grounded) {
    if (!alive) { this._forget(id); return; }
    let state = this.motion.get(id);
    if (!state) { state = { t: now, yaw: finite(row.yaw), rotor: finite(row.rotorSpeed), spooled: false, flybyAt: -Infinity,
      turret: null, turretAt: -Infinity, turretRate: 0, wade: false, skidAt: -Infinity }; this.motion.set(id, state); }
    const dt = Math.max(0, now - state.t);
    const self = selfId != null && seats.some(seat => String(seat.occupantId) === selfId);
    const kind = vehicleHullType(row.type);

    if (kind === 'fpv') {
      // FPV rows omit velocity. Use the last travel direction at the reported
      // speed so repeated snapshots don't alternate between motion and rest.
      if (state.pos) {
        const dx = pos[0] - state.pos[0], dy = pos[1] - state.pos[1], dz = pos[2] - state.pos[2];
        const step = Math.hypot(dx, dy, dz);
        if (step > 0.001) {
          const scale = finite(row.speed) / step;
          state.velocity = [dx * scale, dy * scale, dz * scale];
        } else if (!row.speed) state.velocity = null;
      }
      state.pos = pos;
    }

    if (ROTORCRAFT.has(kind)) {
      const rotor = Math.max(0, Math.min(1, finite(row.rotorSpeed)));
      if (self || distance <= VEHICLE_AUDIO.spoolRange) {
        if (state.rotor <= VEHICLE_AUDIO.spoolStart && rotor > VEHICLE_AUDIO.spoolStart) {
          this.sfx.vehicleRotorSpool?.(pos, 'up', { self, kind, id });
          state.spooled = false;
        } else if (!state.spooled && (!seats.length || row.engineOn === false) && state.rotor >= VEHICLE_AUDIO.spoolDownFrom && rotor < state.rotor - 1e-3) {
          this.sfx.vehicleRotorSpool?.(pos, 'down', { self, kind, id });
          state.spooled = true;
        }
      }
      if (rotor > state.rotor + 1e-3) {
        if (state.spooled) this.sfx.stopAircraftCue?.(id);
        state.spooled = false;
      }
      if (rotor <= 0.01 && state.rotor > 0.01) this.sfx.stopAircraftCue?.(id);
      else if (rotor > 0.01) this.sfx.moveAircraftCue?.(id, pos);
      state.rotor = rotor;
    }

    if (kind === 'plane') {
      // Match the visible plume threshold (authoritative `row.ab` when present,
      // else legacy enginePower > 0.8). A hull first seen lit hasn't just lit
      // its afterburner, and small corrections don't re-trigger light-off.
      const power = seats.length && row.engineOn !== false ? finite(row.enginePower) : 0;
      const hasAb = Number.isFinite(row.ab);
      const burnerOn = seats.length && row.engineOn !== false && (hasAb ? row.ab > 0.05 : power > 0.8);
      const burnerOff = !seats.length || row.engineOn === false || (hasAb ? row.ab <= 0.01 : power <= 0.72);
      if (state.burner === false && burnerOn && (self || distance <= VEHICLE_AUDIO.airRange)) {
        this.sfx.jetBurnerOn?.(pos, { self });
      }
      if (state.burner == null || burnerOff || burnerOn) state.burner = burnerOn;
      const vel = [finite(row.vx), finite(row.vy), finite(row.vz)];
      const flying = !self && seats.length && row.engineOn !== false && row.grounded !== true && !grounded
        && Math.hypot(...vel) >= VEHICLE_AUDIO.flybySpeed;
      const pass = flying && closestApproach(pos, vel, listener);
      if (state.passAt > now && (!pass || pass.distance > VEHICLE_AUDIO.flybyRange + 12
        || pass.time > VEHICLE_AUDIO.flybyLead + 0.4 || pass.time < -0.15 && state.passAt - now > 0.12)) {
        this.sfx.stopAircraftCue?.(id);
        state.passAt = 0;
        state.flybyAt = -Infinity;
      }
      if (pass && now - state.flybyAt > VEHICLE_AUDIO.flybyCooldown && pass.time > 0
        && pass.time <= VEHICLE_AUDIO.flybyLead && pass.distance <= VEHICLE_AUDIO.flybyRange) {
        if (this.sfx.jetFlyby?.(pass.point, { delay: pass.time, id, from: pos }) !== false) {
          state.flybyAt = now;
          state.passAt = now + pass.time;
        }
      }
      if (state.passAt && state.passAt + 3 < now) state.passAt = 0;
      if (state.passAt) this.sfx.moveAircraftCue?.(id, pos);
    }

    if (kind === 'tank') {
      const aim = mountAim(row, 'main');
      const turret = aim ? wrapAngle(aim.yaw - finite(row.yaw)) : null;
      if (turret != null && state.turret != null) {
        const change = Math.abs(wrapAngle(turret - state.turret));
        if (change > 0.003) {
          // Rate over the snapshot interval (a long rest counts as one ~20 Hz tick).
          const since = now - state.turretAt;
          state.turretRate = change / (since > 0.25 || !(since > 0) ? 1 / 20 : since);
          state.turretAt = now;
          state.turret = turret;
        }
      } else if (turret != null) state.turret = turret;
      const moving = now - state.turretAt <= VEHICLE_AUDIO.turretHold;
      if (moving && (self || distance <= VEHICLE_AUDIO.turretRange)) {
        this.turrets.add(id);
        // Looking straight ahead during a pivot produces another sustained
        // motor sound. Let the driver hear the running gear underneath it.
        if (self && row.type === 'tank' && Math.abs(finite(row.rightTrackSpeed) - finite(row.leftTrackSpeed)) > 0.1) state.turnAt = now;
        const steering = self && now - (state.turnAt ?? -Infinity) <= VEHICLE_AUDIO.turretHold;
        this.sfx.vehicleTurret?.(`turret:${id}`, pos, Math.min(1, state.turretRate / VEHICLE_AUDIO.turretFullRate), { self, steering });
      } else if (this.turrets.delete(id)) this.sfx.vehicleTurret?.(`turret:${id}`, pos, 0, { self });
    }

    if ((kind === 'tank' || kind === 'jeep' || kind === 'boat') && this.river) {
      const speed = Math.abs(finite(row.speed));
      // A boat is always in the water: its hull rush is this loop (no boat bank yet).
      // North of Redrock Dam the reservoir sits higher than the canyon river (riverSurfaceAt).
      const near = polylineDistance(pos[0], pos[2], this.river.points) <= this.river.width / 2 + (kind === 'boat' ? 12 : 1.5);
      const inWater = near && (kind === 'boat' || finite(row.y) <= riverSurfaceAt(this.river, pos[2]) + VEHICLE_AUDIO.wadeDepth);
      const audible = self || distance <= VEHICLE_AUDIO.wadeRange;
      if (inWater && audible && speed > 0.4) {
        if (!state.wade) this.sfx.vehicleWadeSplash?.(pos, { self, speed });
        state.wade = true;
        this.wading.add(id);
        this.sfx.vehicleWade?.(`wade:${id}`, pos, Math.min(1, 0.2 + speed / 18), { self });
      } else {
        if (!inWater) state.wade = false;
        if (this.wading.delete(id)) this.sfx.stopVehicleWade?.(`wade:${id}`);
      }
    }

    if (kind === 'jeep' && !state.wade && dt > 0 && dt < 0.5) {
      const yawRate = Math.abs(wrapAngle(finite(row.yaw) - state.yaw)) / dt;
      if (Math.abs(finite(row.speed)) >= VEHICLE_AUDIO.skidSpeed && yawRate >= VEHICLE_AUDIO.skidYawRate
        && now - state.skidAt > VEHICLE_AUDIO.skidCooldown && (self || distance <= VEHICLE_AUDIO.wadeRange)) {
        state.skidAt = now;
        this.sfx.vehicleSkid?.(pos, { self });
      }
    }
    if (finite(row.yaw) !== state.yaw || dt > 0.25) { state.yaw = finite(row.yaw); state.t = now; }
  }

  _stopHullCues(id) {
    if (this.turrets.delete(id)) this.sfx.stopVehicleTurret?.(`turret:${id}`);
    if (this.wading.delete(id)) this.sfx.stopVehicleWade?.(`wade:${id}`);
  }

  _forget(id) {
    this._stopHullCues(id);
    const state = this.motion.get(id);
    if (state?.rotor > 0 || state?.passAt) this.sfx.stopAircraftCue?.(id);
    this.motion.delete(id);
  }

  _lockerMode(self) {
    const progress = decodeConquestPlayer(self)?.lockProgress ?? 0;
    return progress >= 1 ? 'lock' : progress > 0 ? 'acquire' : null;
  }

  dispose() {
    for (const id of [...this.motion.keys()]) this._forget(id);
    for (const key of this.active) this.sfx.stopVehicleLoop(key);
    this.active.clear();
    for (const id of this.burning) this.sfx.stopVehicleBurning?.(`burn:${id}`);
    this.burning.clear();
    this.sfx.vehicleAlarm?.(false);
    this.sfx.vehicleLockTone?.(null);
    this.jetCockpit.dispose();
    this.titan.dispose();
    this.seats.clear();
    this.reloads.clear();
  }
}

/** Titan audio tuning (metres, gains, counts; presentation only). */
export const TITAN_AUDIO = Object.freeze({
  loopRange: 110, maxLoops: 2, oneShotRange: 170, maxOneShots: 14, selfGain: 0.55,
  // Weapon bank voices have their own budget, so a Predator burst never starves the footfalls.
  weaponRange: 280, maxWeaponVoices: 20, maxRounds: 5, selfWeaponGain: 0.8,
  // Others' shots lose their top end with distance: low-pass from `lowpassFrom` m down to `lowpassFar` Hz at weaponRange.
  lowpassFrom: 22, lowpassFar: 1800,
  impactRange: 90, impactWindow: 0.12, impactBudget: 3, ricochetRange: 60, ricochetWindow: 0.15, ricochetBudget: 2,
  // Charge whine and barrel spin of other titans within this range (the own titan always).
  windRange: 55, confirmGap: 0.07, predatorTailAfter: 0.16, casingEvery: 4, bankRetries: Object.freeze([5, 20]),
});
/**
 * Bank gains before distance, occlusion and the master bus. Split takes already include three
 * discharges. Sustained sounds leave room for the contact transients and the pilot's alerts.
 */
export const TITAN_WEAPON_MIX = Object.freeze({
  fire: 0.71, railFire: 0.94, split: 0.66, tail: 0.4, mech: 0.43, pump: 0.39, impact: 0.5, pellet: 0.24, burn: 0.3, ricochet: 0.29, reload: 0.42,
  charge: 0.4, hold: 0.2, ready: 0.4, rounds: 0.49, casings: 0.24, spinUp: 0.36, spin: 0.19, spinDown: 0.34,
  confirm: 0.32, doom: 0.57,
});
const WEAPON_VOICE = Object.freeze({
  splitter: 'splitter', t203: 't203', railgun: 'railgun', leadwall: 'leadwall', predatorClose: 'predator', predatorLong: 'predator', titanMelee: 'melee',
});

const chassisPitch = chassis => chassis === 'ogre' ? 0.83 : chassis === 'stryder' ? 1.16 : 1;
const validPoint = pos => Array.isArray(pos) && pos.length === 3 && pos.every(Number.isFinite);

/** Walker movement and combat share the game's output bus. The two nearest hulls own
 * sustained reactor voices. One-shots use the shared world acoustics and voice limits. */
export class TitanSynth {
  constructor(sfx) {
    this.sfx = sfx;
    this.loops = new Map();     // vehicle id -> reactor and fan voices
    this.oneShots = [];         // end times of live one-shots (budget)
    this.listener = null;
    this.outputs = new Map();   // outputs to release on teardown, including delayed drop impacts
    this._voices = null; this._ctx = null;
    // Weapon bank (audio/titan-bank.js) and its voices.
    this.bank = null; this._bankGeneration = 0; this._bankTimer = 0; this.bankSlots = [];
    this.lastTake = new Map();  // group -> previous take
    this.weaponVoices = [];     // end times of live weapon voices (budget)
    this.rounds = [];           // end times of live Predator rounds
    this.bursts = new Map();    // vehicle id -> Predator burst { count, at, pos, self }
    this.weapon = new Map();    // vehicle id -> charge / spin / reload state
    this.budgets = new Map();   // impact and ricochet windows
    this.confirmAt = -Infinity;
  }

  _engine() {
    const { engine, pool, samples } = this.sfx?.objectiveAudio?.() ?? {};
    const ctx = engine?.ctx;
    if (!ctx || ctx.state !== 'running' || !engine.bus || !engine.noiseBuffer) return null;
    if (this._ctx !== ctx) {
      if (this._ctx) this.dispose();
      try { this._voices = createVoices(engine); this._ctx = ctx; } catch { return null; }
    }
    return { engine, ctx, pool, samples, v: this._voices };
  }

  _panner(ctx, pos, far = false) {
    const panner = ctx.createPanner();
    panner.panningModel = 'HRTF'; panner.distanceModel = 'inverse';
    panner.refDistance = far ? 14 : 8; panner.maxDistance = far ? 400 : 170; panner.rolloffFactor = far ? 0.9 : 1.05;
    this._place(panner, pos, ctx, true);
    return panner;
  }

  _place(panner, pos, ctx, initial = false) {
    if (!panner.positionX) { panner.setPosition?.(...pos); return; }
    // A new panner starts at (0,0,0). Smoothing its first placement loses the attack or
    // briefly plays it on the wrong side of the listener on maps away from the origin.
    for (const [i, p] of [panner.positionX, panner.positionY, panner.positionZ].entries()) {
      if (initial) p.setValueAtTime(pos[i], ctx.currentTime);
      else p.setTargetAtTime(pos[i], ctx.currentTime, 0.025);
    }
  }

  _distance(pos) {
    const listener = this.listener ?? this.sfx?.objectiveAudio?.()?.engine?.listenerPos?.();
    return validPoint(listener) ? distanceTo(pos, listener) : 0;
  }

  _trackOutput(pool, out) {
    this.outputs.set(out, () => pool.release(out));
    pool.addCleanup(out, () => this.outputs.delete(out));
    return this.outputs.has(out);
  }

  /** Keep a few slots for local actions during a distant battle. Cull before taking a slot. */
  _out(pos, { self = false, life = 1, far = false, gain = 1, delay = 0, priority = 1,
    range = far ? 400 : TITAN_AUDIO.oneShotRange, weapon = false, environment = true } = {}) {
    const audio = this._engine();
    if (!audio || !validPoint(pos)) return null;
    const { engine, ctx, pool, v } = audio, now = ctx.currentTime;
    const distance = self ? 0 : this._distance(pos);
    if (distance > range) return null;
    const key = weapon ? 'weaponVoices' : 'oneShots';
    const max = weapon ? TITAN_AUDIO.maxWeaponVoices : TITAN_AUDIO.maxOneShots;
    const ends = this[key] = this[key].filter(end => end > now);
    if (ends.length >= max - (self || priority === 3 ? 0 : 2)) return null;
    const k = Math.max(0, Math.min(1, (distance - TITAN_AUDIO.lowpassFrom) / (TITAN_AUDIO.weaponRange - TITAN_AUDIO.lowpassFrom)));
    const lowpass = k ? 15000 * (TITAN_AUDIO.lowpassFar / 15000) ** Math.sqrt(k) : 0;
    const duration = life + delay;
    const opts = { pos: self ? null : pos, range: far ? 'far' : 'near', priority, lowpass,
      environment, acousticKind: weapon ? 'titanWeapon' : 'titan', channel: weapon ? null : 'vehicles' };
    const out = pool ? pool.acquire(opts, duration) : ctx.createGain();
    if (pool) {
      if (!this._trackOutput(pool, out)) return null;
    } else {
      // Early in a match the engine may be live before the shared pool is installed.
      let last = out;
      const nodes = [out];
      if (lowpass) { last = last.connect(v.biquad('lowpass', lowpass, 0.55)); nodes.push(last); }
      if (!self) { last = last.connect(this._panner(ctx, pos, far)); nodes.push(last); }
      last.connect(weapon ? engine.bus : channelBus(engine, 'vehicles'));
      const release = () => {
        clearTimeout(timer);
        this.outputs.delete(out);
        for (const node of nodes) node.disconnect();
      };
      const timer = setTimeout(release, (duration + 0.5) * 1000);
      this.outputs.set(out, release);
    }
    ends.push(now + duration);
    const cockpit = weapon ? TITAN_AUDIO.selfWeaponGain : TITAN_AUDIO.selfGain;
    out.gain.value = gain * (self ? cockpit : 1);
    return { ...audio, out, distance, t: v.nowT(delay) };
  }

  // Only reuse already decoded material recordings. No extra loading on a step.
  _material({ pool, samples, out, t, ctx }, slots, rate, gain, delay = 0) {
    if (!pool || !samples) return false;
    const active = slots.filter(slot => samples.getBuffer(slot));
    if (!active.length) return false;
    const previous = this.lastTake.get(slots);
    const choices = active.length > 1 ? active.filter(slot => slot !== previous) : active;
    const slot = choices[Math.floor(Math.random() * choices.length)];
    this.lastTake.set(slots, slot);
    return samples.play(slot, out, { gain, rate, delay: Math.max(0, t - ctx.currentTime + delay) });
  }

  // Use the surface beneath the rig's planted foot and slow the tread for weight.
  _ground(o, surface, pitch, strength) {
    const { out, v, t } = o;
    const slots = FOOTSTEP_SLOTS[surface] ?? FOOTSTEP_SLOTS.stone;
    if (this._material(o, slots, pitch * v.rnd(0.58, 0.69), strength)) return;
    const soft = surface === 'sand' || surface === 'grass' || surface === 'cloth';
    v.hiss(out, { t0: t, filter: 'bandpass', f: soft ? 650 : 1650, sweepTo: 300, q: 0.8,
      g: 0.44 * strength, att: 0.003, dec: soft ? 0.31 : 0.19 });
  }

  /** Two chassis resonances and the delayed clack of the suspension taking the load. */
  _plate(o, delay, pitch, strength) {
    const { out, v, t } = o;
    const at = t + delay, hz = pitch * v.rnd(0.96, 1.04);
    v.hiss(out, { t0: at, filter: 'bandpass', f: 1050 * hz, q: 0.72, sweepTo: 290 * hz, sweepMs: 0.085,
      g: 0.38 * strength, att: 0.002, dec: 0.27 });
    v.tone(out, { t0: at, f0: 161 * hz, f1: 134 * hz, g: 0.115 * strength, att: 0.003, dec: 0.24 });
    v.tone(out, { t0: at + 0.004, f0: 391 * hz, f1: 380 * hz, g: 0.04 * strength, att: 0.001, dec: 0.16 });
    const clack = v.rnd(0.05, 0.087);
    if (!this._material(o, PICKAXE_DIG_SLOTS.metal, 0.57 * hz, 0.18 * strength, delay + clack)) {
      v.hiss(out, { t0: at + clack, filter: 'bandpass', f: 2300 * hz, sweepTo: 950 * hz,
        q: 1.5, g: 0.19 * strength, att: 0.002, dec: 0.16 });
    }
  }

  footfall(pos, strength = 1, { self = false, chassis = null, skid = false, surface = 'stone' } = {}) {
    const s = Math.sqrt(Math.max(0.3, Math.min(2, strength))), pitch = chassisPitch(chassis);
    const o = this._out(pos, { self, life: skid ? 0.26 : 0.62, gain: s * (self ? 0.86 : 0.74) });
    if (!o) return;
    const { out, v, t } = o;
    if (skid) {
      // The rig supplies drag contacts at 14 Hz. Overlap grains without retriggering a stomp.
      const grit = surface === 'metal' ? 2180 : surface === 'gravel' ? 1200 : 820;
      v.hiss(out, { t0: t, filter: 'bandpass', f: grit * v.rnd(0.8, 1.25), q: 0.85, sweepTo: grit * 0.48,
        rate: v.rnd(0.7, 1.1), g: 0.21, att: 0.025, dec: 0.21 });
      return;
    }
    this._ground(o, surface, pitch, 0.68);
    this._plate(o, v.rnd(0.014, 0.033), pitch, 0.93);
    v.tone(out, { t0: t + 0.006, f0: 93 * pitch, f1: 41 * pitch, g: 0.235, att: 0.006, dec: 0.36 });
    v.hiss(out, { t0: t + 0.065, filter: 'bandpass', f: 1680 * pitch, q: 1.2, sweepTo: 520, g: 0.09, att: 0.04, dec: 0.4 });
  }

  landing(pos, strength = 1, { self = false, titanfall = false, chassis = null, surface = 'stone', delay = 0 } = {}) {
    const s = Math.sqrt(Math.max(0.4, Math.min(2.5, strength))), pitch = chassisPitch(chassis);
    const o = this._out(pos, { self, life: titanfall ? 2.9 : 0.96, far: titanfall, gain: s * 0.8,
      delay, priority: titanfall ? 3 : 2 });
    if (!o) return;
    const { out, v, t } = o;
    this._ground(o, surface, pitch, 0.85);
    this._plate(o, 0.014, pitch * 0.91, 1.05);
    v.tone(out, { t0: t + 0.008, f0: 81 * pitch, f1: 34 * pitch, g: 0.33, att: 0.006, dec: titanfall ? 0.86 : 0.55 });
    v.hiss(out, { t0: t, filter: 'lowpass', f: 2300, sweepTo: 145, sweepMs: 0.17, q: 0.55, g: 0.58, att: 0.004, dec: 0.68 });
    v.hiss(out, { t0: t + 0.094, filter: 'bandpass', f: 1730, q: 0.85, sweepTo: 490, g: 0.21, att: 0.035, dec: titanfall ? 1.28 : 0.7 });
    if (!titanfall) return;
    // A distant slam shares the travel delay with its debris and ground roll.
    this._take('tf.t203.tail', out, { gain: 0.55, rate: v.rnd(0.73, 0.87), delay: delay + 0.05 });
    v.hiss(out, { t0: t + 0.04, filter: 'lowpass', f: 310, sweepTo: 110, q: 0.6, g: 0.8, att: 0.08, dec: 2.65 });
    this._plate(o, 0.18, pitch * 0.76, 0.45);
  }

  dash(pos, { self = false } = {}) {
    const o = this._out(pos, { self, life: 0.75, gain: 0.82 });
    if (!o) return;
    const { out, v, t } = o;
    // Ignition, sustained pressurised exhaust and the abrupt brake vent.
    v.hiss(out, { t0: t, filter: 'lowpass', f: 1700, sweepTo: 310, sweepMs: 0.095, q: 0.7, g: 0.62, att: 0.005, dec: 0.34 });
    v.hiss(out, { t0: t + 0.01, filter: 'bandpass', f: 420, sweepTo: 1670, sweepMs: 0.15, q: 0.7, g: 0.37, att: 0.095, dec: 0.5 });
    v.tone(out, { t0: t, f0: 128, f1: 64, g: 0.155, att: 0.011, dec: 0.37 });
    v.hiss(out, { t0: t + 0.157, filter: 'bandpass', f: 3100, sweepTo: 720, q: 0.7, g: 0.17, att: 0.019, dec: 0.42 });
  }

  // ---- titan weapon bank (audio/titan-bank.js) -------------------------------------------------

  /** Decode the titan weapon bank in the background; failed slots are retried (TITAN_AUDIO.bankRetries). */
  loadBank(manifest, fetchImpl = globalThis.fetch) {
    const engine = this.sfx?.objectiveAudio?.()?.engine;
    if (!manifest || typeof manifest !== 'object' || !engine?.ensure?.() || !engine.ctx) return Promise.resolve(Object.freeze({ loaded: 0, failed: 0 }));
    this.bank ??= new LocalSampleBank({
      getContext: () => this.sfx?.objectiveAudio?.()?.engine?.ctx ?? null,
      addCleanup: (out, cleanup) => this.sfx?.objectiveAudio?.()?.pool?.addCleanup(out, cleanup),
    });
    this.bankSlots = Object.keys(manifest);
    const generation = ++this._bankGeneration, bank = this.bank;
    const attempt = (slots, retry) => bank.load(slots, fetchImpl).then(result => {
      const missing = Object.fromEntries(Object.entries(slots).filter(([slot]) => !bank.getBuffer(slot)));
      const wait = TITAN_AUDIO.bankRetries[retry];
      if (Object.keys(missing).length && Number.isFinite(wait) && generation === this._bankGeneration) {
        this._bankTimer = setTimeout(() => { if (generation === this._bankGeneration) attempt(missing, retry + 1); }, wait * 1000);
      }
      return result;
    }).catch(() => Object.freeze({ loaded: 0, failed: Object.keys(slots).length }));
    return attempt(manifest, 0);
  }

  unloadBank() {
    this._bankGeneration++;
    clearTimeout(this._bankTimer);
    this.bank?.clear();
    this.bank = null;
    this.bankSlots = [];
    this.lastTake.clear();
    this.dispose();
  }

  /** Decoded takes of a bank group, in slot order. */
  _takes(group) {
    return this.bankSlots.filter(slot => slot.startsWith(`${group}.`) && this.bank?.getBuffer(slot));
  }
  has(group) { return this._takes(group).length > 0; }

  /** A random take of `group` that never repeats the previous one. */
  pick(group, random = Math.random) {
    const takes = this._takes(group);
    if (takes.length <= 1) return takes[0] ?? null;
    let index = Math.floor(random() * takes.length) % takes.length;
    if (takes[index] === this.lastTake.get(group)) index = (index + 1) % takes.length;
    this.lastTake.set(group, takes[index]);
    return takes[index];
  }

  _weaponOut(pos, { self = false, life = 1, gain = 1, range = TITAN_AUDIO.weaponRange, priority = 2,
    environment = true } = {}) {
    return this._out(pos, { self, life, gain, range, far: range > TITAN_AUDIO.oneShotRange, priority, weapon: true, environment });
  }

  /** Play a take of `group` into `out`: { gain, rate, delay (s), offset (s) }. False when nothing has decoded. */
  _take(group, out, { gain = 1, rate = 1, delay = 0, offset = 0, slot = null } = {}) {
    const take = slot ?? this.pick(group);
    return !!take && !!this.bank?.play(take, out, { gain, rate, delay, offset });
  }

  /** Seconds of the first take of `group` (0 when not decoded). */
  _duration(group) { return this.bank?.getBuffer(this._takes(group)[0])?.duration ?? 0; }

  /**
   * A titan primary report. `charge`: the railgun's event charge; `split`: an ION split shot;
   * `ability`: an ability ray borrowing the weapon's look (no mechanics, no burst bookkeeping).
   */
  shot(weapon, pos, { self = false, charge = 0, split = false, ability = false, vehicleId = null } = {}) {
    const voice = WEAPON_VOICE[weapon];
    if (!voice || !validPoint(pos)) return;
    if (ability === 'laserShot' || ability === 'vortexThrow' || ability === 'powerShot') {
      // These events borrow another weapon's tracer. The mount's charge field
      // is unrelated (e.g. LEGION spin would otherwise set Power Shot volume).
      this.cue(ability, pos, { self });
      return;
    }
    // Firing consumes the charge even if a sample is missing or the report budget is full.
    if (voice === 'railgun' && vehicleId != null && !ability) {
      const id = String(vehicleId), state = this.weapon.get(id);
      this._stopWind(id, 0.012);
      if (state) state.spent = true;
    }
    if (!self && this._distance(pos) > TITAN_AUDIO.weaponRange) return;
    if (voice !== 'melee' && this.has(`tf.${voice}.fire`)) {
      this._sampledShot(voice, pos, { self, charge, split, ability, vehicleId, long: weapon === 'predatorLong' });
      return;
    }
    this._synthShot(voice, pos, { self, charge });
  }

  _sampledShot(voice, pos, { self, charge, split, ability, vehicleId, long }) {
    const M = TITAN_WEAPON_MIX, jitter = () => 0.97 + Math.random() * 0.06;
    const id = vehicleId != null ? String(vehicleId) : null;
    if (voice === 'predator') {
      // One heavy round per shot (at most maxRounds overlapping), brass every few rounds, the tail when the burst ends.
      const now = this._engine()?.ctx.currentTime;
      if (!Number.isFinite(now)) return;
      this.rounds = this.rounds.filter(end => end > now);
      if (this.rounds.length < TITAN_AUDIO.maxRounds) {
        const rate = jitter() * (long ? 0.89 : 1);
        const life = this._duration('tf.predator.fire') / rate;
        const o = this._weaponOut(pos, { self, life, gain: M.rounds * (long ? 1.14 : 1) });
        if (o && this._take('tf.predator.fire', o.out, { rate })) this.rounds.push(now + life);
      }
      if (id && !ability) {
        const burst = this.bursts.get(id) ?? { count: 0 };
        burst.count++; burst.at = now; burst.pos = pos; burst.self = self;
        this.bursts.set(id, burst);
        if (burst.count % TITAN_AUDIO.casingEvery === 1 && (self || (this.listener && distanceTo(pos, this.listener) < 40))) {
          const o = this._weaponOut(pos, { self, life: 1.1, gain: M.casings, priority: 0 });
          if (o) this._take('tf.predator.casings', o.out, { delay: 0.18 + Math.random() * 0.12, rate: jitter() });
        }
      }
      return;
    }
    const k = voice === 'railgun' ? 0.45 + 0.55 * Math.max(0, Math.min(1, Number.isFinite(charge) ? charge : 1)) : 1;
    const life = Math.max(this._duration(`tf.${voice}.fire`), 0.03 + this._duration(`tf.${voice}.tail`),
      voice === 't203' ? 0.58 + this._duration('tf.t203.mech') : voice === 'leadwall' ? 0.32 + this._duration('tf.leadwall.pump') : 0,
      split ? this._duration('tf.splitter.split') : 0) / 0.94 + 0.05;
    const o = this._weaponOut(pos, { self, life, gain: 1 });
    if (!o) return;
    const near = self || o.distance < 45;
    // Close up the dry report leads; far away the tail carries the shot.
    const tail = M.tail * (self ? 0.7 : 0.8 + Math.min(1, o.distance / 120) * 0.6);
    const splitPlayed = voice === 'splitter' && split && this._take('tf.splitter.split', o.out, { gain: M.split, rate: jitter() });
    const fire = voice === 'railgun' ? M.railFire : M.fire;
    this._take(`tf.${voice}.fire`, o.out, { gain: fire * k * (splitPlayed ? 0.45 : 1), rate: voice === 'railgun' ? 0.94 + 0.06 * k : jitter() });
    this._take(`tf.${voice}.tail`, o.out, { gain: tail * k * (voice === 'splitter' ? 0.65 : 1), rate: jitter(), delay: 0.03 });
    if (ability || !near) return;
    // Both T-203 takes end in a latch about half a second in, during the 1.4 s reload.
    if (voice === 't203') this._take('tf.t203.mech', o.out, { gain: M.mech, delay: 0.5 + Math.random() * 0.08 });
    if (voice === 'leadwall') this._take('tf.leadwall.pump', o.out, { gain: M.pump, delay: 0.1 + Math.random() * 0.01 });
  }

  /** A short pressure pulse and filtered transients until the weapon bank decodes. */
  _synthShot(voice, pos, { self = false, charge = 0 } = {}) {
    const o = this._weaponOut(pos, { self, life: voice === 'predator' ? 0.18 : 0.62, gain: voice === 'predator' ? 0.55 : 0.83 });
    if (!o) return;
    const { out, v, t } = o;
    switch (voice) {
      case 'splitter':
        v.tone(out, { t0: t, f0: 1120, f1: 420, g: 0.05, att: 0.001, dec: 0.085 });
        v.hiss(out, { t0: t, filter: 'bandpass', f: 3400, sweepTo: 620, sweepMs: 0.06, q: 1.2, g: 0.36, att: 0.001, dec: 0.23 });
        v.tone(out, { t0: t, type: 'sine', f0: 160, f1: 80, g: 0.18, att: 0.001, dec: 0.09 });
        break;
      case 't203':
        v.tone(out, { t0: t, type: 'sine', f0: 130, f1: 55, g: 0.42, att: 0.002, dec: 0.2 });
        v.hiss(out, { t0: t, filter: 'lowpass', f: 1600, sweepTo: 500, g: 0.3, att: 0.002, dec: 0.32 });
        break;
      case 'railgun': {
        const c = 0.45 + 0.55 * Math.max(0, Math.min(1, finite(charge)));
        v.hiss(out, { t0: t, filter: 'bandpass', f: 2600 * c, sweepTo: 190, sweepMs: 0.19, q: 3, g: 0.52 * c, att: 0.002, dec: 0.38 });
        v.hiss(out, { t0: t, filter: 'bandpass', f: 5200, q: 0.9, sweepTo: 1400, g: 0.26 * c, att: 0.001, dec: 0.45 });
        v.tone(out, { t0: t, type: 'sine', f0: 70, f1: 40, g: 0.4 * c, att: 0.003, dec: 0.5 });
        break;
      }
      case 'leadwall':
        v.hiss(out, { t0: t, filter: 'lowpass', f: 2400, q: 0.6, g: 0.55, att: 0.001, dec: 0.24 });
        v.tone(out, { t0: t, type: 'sine', f0: 96, f1: 48, g: 0.45, att: 0.002, dec: 0.22 });
        v.hiss(out, { t0: t + 0.03, filter: 'bandpass', f: 4200, q: 2, g: 0.08, att: 0.001, dec: 0.12 });
        break;
      case 'predator':
        v.tone(out, { t0: t, type: 'triangle', f0: v.rnd(190, 218), f1: 88, g: 0.21, att: 0.001, dec: 0.11 });
        v.hiss(out, { t0: t, filter: 'bandpass', f: v.rnd(1900, 2450), q: 0.75, sweepTo: 490, g: 0.36, att: 0.001, dec: 0.14 });
        break;
      default:   // melee swing
        v.hiss(out, { t0: t, filter: 'bandpass', f: 360, q: 0.8, sweepTo: 1280, g: 0.34, att: 0.074, dec: 0.26 });
        v.hiss(out, { t0: t + 0.08, filter: 'lowpass', f: 1100, sweepTo: 280, g: 0.4, att: 0.035, dec: 0.38 });
    }
  }

  /** A cluster stick, one of its smaller bursts, or a rapidly repeated flight rocket.
   * Keep their tails short. Only the T-203 leaves a burning patch. */
  _rocketImpact(kind, pos) {
    const cluster = kind === 'cluster', burst = kind === 'clusterBurst';
    const range = burst ? TITAN_AUDIO.impactRange : TITAN_AUDIO.weaponRange;
    if (this._distance(pos) > range || !this._budget('rockets', 0.13, 3)) return;
    const o = this._weaponOut(pos, { range, priority: burst ? 1 : 2, life: cluster ? 1.4 : burst ? 0.5 : 1,
      gain: cluster ? 0.65 : burst ? 0.35 : 0.45 });
    if (!o) return;
    const { out, v, t } = o;
    const rate = (burst ? 1.13 : cluster ? 1.12 : 1.62) * v.rnd(0.94, 1.08);
    this._take(burst ? 'tf.leadwall.impact' : 'tf.t203.impact', out, { gain: burst ? 0.61 : 0.76, rate });
    v.hiss(out, { t0: t, filter: 'lowpass', f: burst ? 3600 : 2100, sweepTo: 260, sweepMs: 0.12, g: 0.52, att: 0.002, dec: burst ? 0.27 : 0.51 });
    v.tone(out, { t0: t + 0.006, f0: burst ? 165 : 92, f1: burst ? 65 : 38, g: burst ? 0.21 : 0.27, att: 0.002, dec: burst ? 0.19 : 0.39 });
  }

  /** Cull inaudible contacts before they can consume a nearby pellet's budget. */
  impact(weapon, pos) {
    if (!validPoint(pos)) return;
    if (weapon === 'cluster' || weapon === 'clusterBurst' || weapon === 'flightRocket') return this._rocketImpact(weapon, pos);
    const voice = WEAPON_VOICE[weapon];
    if (!voice || voice === 'melee') return;
    const shell = voice === 't203';
    const range = shell ? TITAN_AUDIO.weaponRange : TITAN_AUDIO.impactRange;
    if (this._distance(pos) > range || (!shell && !this._budget('impact', TITAN_AUDIO.impactWindow, TITAN_AUDIO.impactBudget))) return;
    const group = `tf.${voice}.impact`;
    if (this.has(group)) {
      const gain = voice === 'leadwall' ? TITAN_WEAPON_MIX.pellet : TITAN_WEAPON_MIX.impact;
      const life = shell ? 3.1 : this._duration(group) / 0.95 + 0.05;
      const o = this._weaponOut(pos, { life, gain, range, priority: shell ? 2 : 1 });
      if (!o) return;
      this._take(group, o.out, { rate: 0.95 + Math.random() * 0.1 });
      if (shell) this._take('tf.t203.burn', o.out, { gain: TITAN_WEAPON_MIX.burn / TITAN_WEAPON_MIX.impact, delay: 0.12 });
      return;
    }
    const o = this._weaponOut(pos, { life: shell ? 1.4 : 0.4, range, gain: shell ? 1 : 0.5, priority: shell ? 2 : 1 });
    if (!o) return;
    const { out, v, t } = o;
    if (shell) {
      v.tone(out, { t0: t, type: 'sine', f0: 90, f1: 34, g: 0.5, att: 0.003, dec: 0.5 });
      v.hiss(out, { t0: t, filter: 'lowpass', f: 2200, sweepTo: 500, q: 0.6, g: 0.45, att: 0.002, dec: 0.6 });
      v.hiss(out, { t0: t + 0.1, filter: 'highpass', f: 3000, q: 0.7, g: 0.12, att: 0.05, dec: 1.1, rate: 1.4 });
    } else {
      v.hiss(out, { t0: t, filter: 'bandpass', f: voice === 'splitter' || voice === 'railgun' ? 3600 : 1500, q: 1, g: 0.25, att: 0.001, dec: 0.09 });
      v.tone(out, { t0: t, type: 'sine', f0: 140, f1: 70, g: 0.15, att: 0.002, dec: 0.08 });
    }
  }

  /** A Leadwall pellet off a voxel: a ricochet whine (budgeted). */
  ricochet(pos) {
    if (!validPoint(pos) || this._distance(pos) > TITAN_AUDIO.ricochetRange) return;
    if (!this._budget('ricochet', TITAN_AUDIO.ricochetWindow, TITAN_AUDIO.ricochetBudget)) return;
    if (this.has('tf.leadwall.ricochet')) {
      const o = this._weaponOut(pos, { life: 0.65, gain: TITAN_WEAPON_MIX.ricochet, range: TITAN_AUDIO.ricochetRange, priority: 1 });
      if (o) this._take('tf.leadwall.ricochet', o.out, { rate: 0.9 + Math.random() * 0.25 });
      return;
    }
    const o = this._weaponOut(pos, { life: 0.5, gain: 0.4, range: TITAN_AUDIO.ricochetRange, priority: 1 });
    if (!o) return;
    const f = 2400 + Math.random() * 1800;
    o.v.tone(o.out, { t0: o.t, type: 'sine', f0: f, f1: f * 0.55, g: 0.06, att: 0.004, dec: 0.32 });
    o.v.hiss(o.out, { t0: o.t, filter: 'bandpass', f: 3200, q: 2, g: 0.08, att: 0.001, dec: 0.06 });
  }

  /** Own hits, enemy doom and confirmed destruction. Heavy confirms bypass the hit cooldown. */
  confirm(kind = 'hit') {
    const doom = kind === 'doom' || kind === 'kill';
    const now = this._engine()?.ctx.currentTime;
    if (!Number.isFinite(now)) return;
    if (!doom && now - this.confirmAt < TITAN_AUDIO.confirmGap) return;
    this.confirmAt = now;
    const group = kind === 'kill' ? 'tf.hit.kill' : doom ? 'tf.hit.doom' : 'tf.hit.confirm';
    if (this.has(group)) {
      const o = this._weaponOut([0, 0, 0], { self: true, life: doom ? 0.78 : 0.15, environment: false,
        priority: doom ? 3 : 2, gain: doom ? TITAN_WEAPON_MIX.doom : TITAN_WEAPON_MIX.confirm });
      if (o) this._take(group, o.out, { rate: doom ? 1 : 0.96 + Math.random() * 0.08 });
      return;
    }
    const o = this._out([0, 0, 0], { self: true, life: 0.6, environment: false, gain: doom ? 0.9 : 0.5 });
    if (!o) return;
    o.v.tone(o.out, { t0: o.t, type: 'triangle', f0: doom ? 520 : 1900, f1: doom ? 260 : 1500, g: doom ? 0.12 : 0.05, att: 0.001, dec: doom ? 0.4 : 0.05 });
    if (doom) o.v.tone(o.out, { t0: o.t, type: 'sine', f0: 110, f1: 55, g: 0.4, att: 0.002, dec: 0.5 });
  }

  /** Sliding budget per sound family. */
  _budget(name, window, budget) {
    const now = this._engine()?.ctx.currentTime;
    if (!Number.isFinite(now)) return false;
    const list = (this.budgets.get(name) || []).filter(at => now - at <= window);
    if (list.length >= budget) { this.budgets.set(name, list); return false; }
    list.push(now);
    this.budgets.set(name, list);
    return true;
  }

  // Share one moving position and acoustic path per remote hull. Keep a stable
  // input so a stolen route can rejoin a sustained sound without restarting it.
  _hullRoute(state, pos, { ctx, engine, pool }) {
    if (state.self) { state.sink = channelBus(engine, 'vehicles'); return; }
    state.sink ??= ctx.createGain();
    if (!pool) {
      if (state.panner) this._place(state.panner, pos, ctx);
      else {
        state.panner = this._panner(ctx, pos);
        state.sink.connect(state.panner).connect(channelBus(engine, 'vehicles'));
      }
      return;
    }
    if (state.panner) { state.sink.disconnect(state.panner); state.panner.disconnect(); state.panner = null; }
    if (state.route && pool.refresh(state.route, { pos }, 0.6)) return;
    if (ctx.currentTime < state.retryAt) return;
    const out = pool.acquire({ pos, priority: 1, acousticKind: 'titanDrive', channel: 'vehicles' }, 0.6);
    if (!this._trackOutput(pool, out)) { state.retryAt = ctx.currentTime + 0.25; return; }
    state.route = out;
    out.gain.setValueAtTime(0.0001, ctx.currentTime);
    out.gain.setTargetAtTime(1, ctx.currentTime, 0.012);
    state.sink.connect(out);
    pool.addCleanup(out, () => {
      state.route = null;
      state.retryAt = ctx.currentTime + 0.09;
      state.sink.disconnect(out);
    });
  }

  /**
   * Charge whine (railgun) and barrel spin (Predator) from mount field 6 of a presented row, plus
   * the own magazine reload and the end of a Predator burst. `entry`: { row, id, pos, distance, self }.
   */
  _weaponState(entry, audio, reactor) {
    const { row, id, pos, self } = entry;
    const mount = Array.isArray(row.mounts?.[0]) ? row.mounts[0] : null;
    const kind = row.type === 'titan_northstar' ? 'charge' : row.type === 'titan_legion' ? 'spin' : null;
    let state = this.weapon.get(id);
    if (state && (state.self !== self || state.type !== row.type)) {
      this._forgetWeapon(id);
      state = null;
    }
    if (!state) {
      state = { self, type: row.type, value: 0, reload: 0, retryAt: 0, wind: null, hold: null, ready: false, spent: false };
      this.weapon.set(id, state);
    }
    const value = mount ? Math.max(0, Math.min(1, finite(mount[5]) / 100)) : 0;
    const audible = self || entry.distance <= TITAN_AUDIO.windRange;
    if (reactor || (kind && audible && (value > 0 || state.value > 0))) this._hullRoute(state, pos, audio);
    // The shot and interpolated rows can arrive on different frames. A consumed
    // charge may not restart its loop until the mount has returned to idle.
    if (value <= 0.02) { state.spent = false; state.ready = false; }
    if (kind && audible && !state.spent) this._wind(kind, id, state, value, pos, audio);
    else if (state.wind || state.hold) this._stopWind(id);
    state.value = audible ? value : 0;
    // Own magazine reload starting (not the one-round T-203, its breech is in the shot).
    const reload = mount ? finite(mount[4]) : 0;
    if (self && reload > 0 && !(state.reload > 0) && row.type !== 'titan_scorch') {
      const voice = { titan_ion: 'splitter', titan_ronin: 'leadwall', titan_legion: 'predator' }[row.type];
      const key = voice === 'predator' ? 'predatorClose' : voice;
      const seconds = VEHICLE_WEAPONS[key]?.reloadSeconds ?? 0;
      const duration = voice ? this._duration(`tf.${voice}.reload`) : 0;
      const remaining = Math.max(0, Math.min(1, reload / 100));
      const o = seconds > 0 && duration > 0 ? this._weaponOut(pos, { self: true, life: seconds * remaining + 0.2,
        environment: false, gain: TITAN_WEAPON_MIX.reload }) : null;
      if (o && this._take(`tf.${voice}.reload`, o.out, { rate: duration / seconds, offset: duration * (1 - remaining) })) state.reloadOut = o.out;
    }
    if (state.reloadOut && reload <= 0) { this._releaseReload(state); }
    state.reload = reload;
  }

  _wind(kind, id, state, value, pos, audio) {
    const { ctx } = audio, { self } = state, M = TITAN_WEAPON_MIX, prev = state.value;
    const rising = value > prev + 1e-3, falling = value < prev - 1e-3;
    if (kind === 'charge') {
      if (value <= 0.02) { if (state.wind || state.hold) this._stopWind(id, 0.03); state.ready = false; return; }
      if (state.hold && value < 1) { this._stopWind(id, 0.018); state.ready = false; }
      if (!state.wind && value < 1) {
        const seconds = VEHICLE_WEAPONS.railgun?.chargeSeconds ?? 1.6, dur = this._duration('tf.railgun.charge');
        state.wind = dur > 0
          ? this._windVoice(ctx, self, 'tf.railgun.charge', { gain: M.charge, rate: dur / seconds, offset: value * dur, loop: false }, state)
          : this._windSynth(audio, 'charge', state);
      }
      if (state.wind?.synth) this._tuneSynthWind(state.wind, ctx, kind, value);
      if (value >= 1 && !state.ready) {
        state.ready = true;
        const o = this._weaponOut(pos, { self, life: 1, gain: M.ready * (self ? 1 : 0.6) });
        if (o && !this._take('tf.railgun.ready', o.out)) this._readySynth(o);
      }
      if (value >= 1 && !state.hold) {
        if (this.has('tf.railgun.hold')) {
          this._stopWind(id, 0.012);
          state.hold = this._windVoice(ctx, self, 'tf.railgun.hold', { gain: M.hold, rate: 1, offset: 0, loop: true }, state);
        } else if (!state.wind?.synth) {
          this._stopWind(id, 0.012);
          state.wind = this._windSynth(audio, 'charge', state);
          this._tuneSynthWind(state.wind, ctx, kind, value);
        }
      }
      return;
    }
    // Spin: the spin-up take follows a rising spin, the loop holds full spin, the spin-down follows the barrels down.
    if (rising && state.wind?.group === 'tf.predator.spinDown') this._stopWind(id, 0.02);
    if (rising && !state.wind && !state.hold && value < 0.98) {
      const seconds = VEHICLE_WEAPONS.predatorClose?.spinUpSeconds ?? 0.6, dur = this._duration('tf.predator.spinUp');
      state.wind = dur > 0
        ? this._windVoice(ctx, self, 'tf.predator.spinUp', { gain: M.spinUp, rate: dur / seconds, offset: value * dur, loop: false }, state)
        : this._windSynth(audio, 'spin', state);
    }
    if (state.wind?.synth) this._tuneSynthWind(state.wind, ctx, kind, value);
    if (!falling && value >= 0.98 && !state.hold && this.has('tf.predator.spin')) {
      this._stopWind(id, 0.012);
      state.hold = this._windVoice(ctx, self, 'tf.predator.spin', { gain: M.spin, rate: 1, offset: Math.random(), loop: true }, state);
    } else if (!falling && value >= 0.98 && !state.hold && !state.wind?.synth) {
      this._stopWind(id, 0.012);
      state.wind = this._windSynth(audio, 'spin', state);
      this._tuneSynthWind(state.wind, ctx, kind, value);
    }
    if (falling && (state.hold || (state.wind && !state.wind.synth && state.wind.group !== 'tf.predator.spinDown'))) {
      // If the snapshot skips straight to zero, play a short braking tail,
      // never wrap an offset of exactly one duration to the start.
      const from = Math.max(0.1, value);
      this._stopWind(id, 0.06);
      const duration = this._duration('tf.predator.spinDown'), seconds = VEHICLE_WEAPONS.predatorClose.spinDownSeconds;
      state.wind = duration > 0
        ? this._windVoice(ctx, self, 'tf.predator.spinDown', { gain: M.spinDown * from, rate: duration / seconds, offset: (1 - from) * duration, loop: false }, state)
        : this._windSynth(audio, 'spin', state);
    }
    if (value <= 0.01 && state.wind?.synth) this._stopWind(id, 0.1);
  }

  /** A take as a held voice (a loop or a one-shot that can be cut). */
  _windVoice(ctx, self, group, { gain, rate, offset, loop }, state) {
    const buffer = this.bank?.getBuffer(this._takes(group)[0]);
    if (!buffer) return null;
    const source = ctx.createBufferSource();
    source.buffer = buffer; source.loop = loop;
    source.playbackRate.value = Math.max(0.25, Math.min(4, rate));
    const level = ctx.createGain();
    level.gain.value = gain * (self ? TITAN_AUDIO.selfWeaponGain : 1);
    // Joining a charge or a spinning loop can start in the middle of a waveform.
    level.gain.setValueAtTime(0.0001, ctx.currentTime);
    level.gain.linearRampToValueAtTime(gain * (self ? TITAN_AUDIO.selfWeaponGain : 1), ctx.currentTime + 0.012);
    source.connect(level).connect(state.sink);
    source.start(ctx.currentTime, Math.max(0, Math.min(buffer.duration - 0.01, loop ? offset % buffer.duration : offset)));
    source.onended = () => { source.disconnect(); level.disconnect(); };
    return { source, level, group };
  }

  /** While the bank loads, pulse the motor noise at the current drive speed. */
  _windSynth({ ctx, engine, v }, kind, state) {
    const charge = kind === 'charge';
    const air = ctx.createBufferSource();
    air.buffer = engine.noiseBuffer; air.loop = true;
    const osc = ctx.createOscillator(); osc.frequency.value = charge ? 156 : 12;
    const filter = v.biquad('bandpass', charge ? 520 : 270, charge ? 1.6 : 1);
    const pulse = ctx.createGain(); pulse.gain.value = 1;
    const depth = ctx.createGain(); depth.gain.value = charge ? 0.33 : 0.82;
    const motor = ctx.createGain(); motor.gain.value = charge ? 0.073 : 0.038;
    const level = ctx.createGain(); level.gain.value = 0.0001;
    air.connect(filter).connect(pulse).connect(level).connect(state.sink);
    osc.connect(depth).connect(pulse.gain);
    osc.connect(motor).connect(level);
    air.start(ctx.currentTime, Math.random() * air.buffer.duration);
    osc.start();
    osc.onended = () => { for (const n of [osc, air, filter, pulse, depth, motor, level]) n.disconnect(); };
    return { synth: true, source: osc, air, filter, level };
  }

  _tuneSynthWind(wind, ctx, kind, value) {
    const t = ctx.currentTime, charge = kind === 'charge';
    wind.source.frequency.setTargetAtTime(charge ? 156 + 212 * value : 12 + 45 * value, t, 0.065);
    wind.filter.frequency.setTargetAtTime(charge ? 520 + 1530 * value : 270 + 610 * value, t, 0.065);
    wind.level.gain.setTargetAtTime(charge ? 0.062 + 0.072 * value : 0.049 + 0.086 * value, t, 0.05);
  }

  _readySynth(o) {
    this._plate(o, 0, 1.17, 0.48);
    o.v.tone(o.out, { t0: o.t, f0: 780, f1: 830, g: 0.074, att: 0.004, dec: 0.32 });
    o.v.tone(o.out, { t0: o.t + 0.006, f0: 1300, f1: 1340, g: 0.038, att: 0.004, dec: 0.22 });
  }

  /** Cut the charge / spin voices of hull `id` with a short fade. */
  _stopWind(id, fade = 0.04) {
    const state = this.weapon.get(id);
    if (!state) return;
    const ctx = this._ctx;
    for (const key of ['wind', 'hold']) {
      const voice = state[key];
      if (!voice) continue;
      state[key] = null;
      try {
        if (ctx && ctx.state !== 'closed') {
          const gain = voice.level.gain;
          if (gain.cancelAndHoldAtTime) gain.cancelAndHoldAtTime(ctx.currentTime);
          else gain.cancelScheduledValues(ctx.currentTime);
          gain.setTargetAtTime(0.0001, ctx.currentTime, fade);
          voice.source.stop(ctx.currentTime + fade * 6);
          voice.air?.stop(ctx.currentTime + fade * 6);
        }
      } catch { /* context gone */ }
    }
  }

  _releaseReload(state) {
    const release = this.outputs.get(state.reloadOut);
    if (release && this._ctx?.state !== 'closed') {
      state.reloadOut.gain.setTargetAtTime(0.0001, this._ctx.currentTime, 0.008);
      setTimeout(release, 50);
    }
    state.reloadOut = null;
  }

  /** Hull `id` left: its wind voices and its panner. */
  _forgetWeapon(id) {
    this._stopWind(id, 0.02);
    const state = this.weapon.get(id);
    if (state?.reloadOut) this._releaseReload(state);
    if (state?.panner) setTimeout(() => { try { state.panner.disconnect(); } catch { /* gone */ } }, 400);
    this.weapon.delete(id);
    this.bursts.delete(id);
  }

  /** A Predator burst that stopped: the tail of the last rounds. */
  _burstTails(now) {
    for (const [id, burst] of [...this.bursts]) {
      if (now - burst.at < TITAN_AUDIO.predatorTailAfter) continue;
      this.bursts.delete(id);
      if (burst.count < 3 || !this.has('tf.predator.tail')) continue;
      const o = this._weaponOut(burst.pos, { self: burst.self, life: 1.8, gain: TITAN_WEAPON_MIX.tail * Math.min(1, burst.count / 12) });
      if (o) this._take('tf.predator.tail', o.out);
    }
  }

  cue(kind, pos, { self = false, delay = 0 } = {}) {
    const missile = kind === 'cluster' || kind === 'flightRocket';
    const weapon = missile || kind === 'laserShot' || kind === 'vortexThrow' || kind === 'powerShot';
    const flame = kind === 'firewall' || kind === 'thermal' || kind === 'trapIgnite';
    const life = kind === 'drop' ? 3 : kind === 'flightRocket' ? 0.6 : flame ? 2.4 : 1.25;
    const o = weapon ? this._weaponOut(pos, { self, life, gain: 0.8 })
      : this._out(pos, { self, life, delay, far: kind === 'drop', gain: 0.83 });
    if (!o) return;
    const { out, v, t } = o;
    switch (kind) {
      case 'drop':
        v.hiss(out, { t0: t, filter: 'bandpass', f: 420, q: 0.8, sweepTo: 1650, sweepMs: 2.6, g: 0.35, att: 2.4, dec: 0.42 });
        break;
      case 'core':
        this._plate(o, 0, 0.74, 0.88);
        v.hiss(out, { t0: t + 0.01, filter: 'bandpass', f: 280, sweepTo: 2150, sweepMs: 0.35, q: 1.5, g: 0.36, att: 0.17, dec: 0.93 });
        v.tone(out, { t0: t, f0: 64, f1: 118, g: 0.15, att: 0.11, dec: 0.95 });
        this._take('tf.railgun.charge', out, { gain: 0.19, rate: 1.32 });
        // The rising take normally joins a sustained tone. Here the reactor takes over.
        out.gain.setTargetAtTime(0.0001, t + 0.65, 0.105);
        break;
      case 'eject':
        this._plate(o, 0, 1.23, 1.1);
        v.hiss(out, { t0: t, filter: 'lowpass', f: 3000, sweepTo: 400, g: 0.47, att: 0.001, dec: 0.6 });
        v.tone(out, { t0: t, f0: 110, f1: 40, g: 0.3, att: 0.002, dec: 0.4 });
        v.hiss(out, { t0: t + 0.08, filter: 'bandpass', f: 2000, sweepTo: 800, g: 0.22, att: 0.02, dec: 0.9 });
        break;
      case 'embark': // The own hatch lock comes from the actual cockpit boot timeline.
        this._plate(o, 0, 0.84, 0.85);
        v.hiss(out, { t0: t + 0.02, filter: 'bandpass', f: 840, q: 0.9, sweepTo: 2650, sweepMs: 0.42, g: 0.22, att: 0.23, dec: 0.83 });
        if (!self) this._plate(o, 0.9, 0.76, 1.1);
        break;
      case 'rip':
        this._plate(o, 0, 1.23, 0.7);
        this._take('tf.splitter.impact', out, { gain: 0.35, rate: 1.25, delay: 0.042 });
        v.hiss(out, { t0: t + 0.045, filter: 'bandpass', f: 4500, sweepTo: 740, q: 0.8, g: 0.22, att: 0.001, dec: 0.35, rate: 1.6 });
        break;
      case 'insert': // The seat lock and the power relay have separate attacks.
        this._plate(o, 0, 0.91, 1.15);
        v.tone(out, { t0: t + 0.105, f0: 535, f1: 542, g: 0.044, att: 0.008, dec: 0.21 });
        v.tone(out, { t0: t + 0.18, f0: 800, f1: 806, g: 0.033, att: 0.009, dec: 0.31 });
        break;
      case 'tether': case 'tripwire': case 'incendiaryTrap': case 'modeSwitch': case 'block':
        this._plate(o, 0, kind === 'block' ? 0.83 : 1.17, 0.96);
        if (kind === 'modeSwitch') this._take('tf.leadwall.pump', out, { rate: 1.34, gain: 0.26 });
        else v.hiss(out, { t0: t + 0.01, filter: 'bandpass', f: 2120, sweepTo: 620, g: 0.26, att: 0.028, dec: 0.29 });
        break;
      case 'meleeHit':
        this._plate(o, 0, 0.73, 1.3);
        this._take('tf.predator.impact', out, { gain: 0.39, rate: 0.72, delay });
        v.tone(out, { t0: t, f0: 114, f1: 42, g: 0.33, att: 0.002, dec: 0.44 });
        break;
      case 'phaseDash':
        v.hiss(out, { t0: t, filter: 'bandpass', f: 370, sweepTo: 4600, sweepMs: 0.095, q: 1.2, g: 0.38, att: 0.075, dec: 0.19 });
        v.hiss(out, { t0: t + 0.09, filter: 'lowpass', f: 2700, sweepTo: 210, sweepMs: 0.14, g: 0.65, att: 0.002, dec: 0.58 });
        v.tone(out, { t0: t + 0.09, f0: 129, f1: 56, g: 0.23, att: 0.006, dec: 0.23 });
        break;
      case 'tripwireTrigger': case 'tetherTrigger': {
        const blast = kind === 'tripwireTrigger';
        this._take('tf.splitter.impact', out, { rate: blast ? 0.82 : 1.2, gain: 0.49 });
        v.hiss(out, { t0: t, filter: 'bandpass', f: 4500, sweepTo: blast ? 260 : 930, q: 0.9, g: 0.42, att: 0.002, dec: 0.44 });
        if (blast) v.tone(out, { t0: t, f0: 97, f1: 38, g: 0.35, att: 0.007, dec: 0.52 });
        else this._plate(o, 0.08, 1.25, 0.86);
        break;
      }
      case 'hover': case 'smoke':
        v.hiss(out, { t0: t, filter: 'lowpass', f: 1250, sweepTo: 190, g: 0.69, att: 0.018, dec: 0.73 });
        v.hiss(out, { t0: t + 0.02, filter: 'bandpass', f: kind === 'hover' ? 690 : 3360, q: 0.85, sweepTo: 1020,
          g: 0.35, att: 0.085, dec: 1.05 });
        break;
      case 'thermal': case 'firewall': case 'trapIgnite':
        if (kind === 'trapIgnite') v.tone(out, { t0: t, f0: 128, f1: 38, g: 0.32, att: 0.008, dec: 0.54 });
        this._take('tf.t203.burn', out, { gain: 0.59, rate: kind === 'thermal' ? 1.38 : 1.2 });
        v.hiss(out, { t0: t, filter: 'lowpass', f: 1980, sweepTo: 440, g: 0.68, att: 0.03, dec: 1.37 });
        break;
      case 'gunShield': case 'vortex':
        this._plate(o, 0, 1.16, 0.82);
        v.hiss(out, { t0: t + 0.032, filter: 'bandpass', f: 340, sweepTo: 2700, sweepMs: 0.26, q: 3, g: 0.42, att: 0.14, dec: 0.8 });
        v.tone(out, { t0: t + 0.04, f0: kind === 'vortex' ? 135 : 94, f1: 183, g: 0.12, att: 0.04, dec: 0.65 });
        break;
      case 'cluster': case 'flightRocket': {
        const small = kind === 'flightRocket';
        this._take('tf.t203.fire', out, { gain: small ? 0.29 : 0.48, rate: small ? v.rnd(1.38, 1.58) : 1.15 });
        v.hiss(out, { t0: t, filter: 'lowpass', f: 970, sweepTo: 260, g: small ? 0.35 : 0.56, att: 0.009, dec: 0.32 });
        v.hiss(out, { t0: t + 0.024, filter: 'bandpass', f: v.rnd(730, 1040), sweepTo: 2800, sweepMs: 0.19,
          q: 0.85, g: small ? 0.19 : 0.31, att: 0.061, dec: small ? 0.39 : 0.76 });
        break;
      }
      case 'laserShot': case 'vortexThrow': case 'powerShot': case 'arcWave': {
        const power = kind === 'powerShot', laser = kind === 'laserShot';
        const group = power ? 'tf.leadwall.fire' : laser ? 'tf.railgun.fire' : kind === 'arcWave' ? 'tf.splitter.impact' : 'tf.splitter.split';
        this._take(group, out, { gain: power ? 0.78 : 0.64, rate: laser ? 1.23 : power ? 0.92 : 0.81 });
        v.hiss(out, { t0: t, filter: 'bandpass', f: power ? 1810 : 4200, sweepTo: 410, sweepMs: laser ? 0.075 : 0.24,
          q: 1.1, g: 0.34, att: 0.004, dec: 0.46 });
        v.tone(out, { t0: t + 0.007, f0: laser ? 170 : 96, f1: 54, g: 0.2, att: 0.004, dec: 0.39 });
        break;
      }
    }
  }

  /** Reactor hum and servo whine for the closest titans (`rows`: [{ row, id, pos, distance, self }]). */
  update(rows, listener) {
    this.listener = listener;
    const audio = this._engine();
    const pick = rows.slice().sort((a, b) => (b.self - a.self) || a.distance - b.distance || a.id.localeCompare(b.id)).slice(0, TITAN_AUDIO.maxLoops);
    const keep = new Set(pick.map(entry => entry.id));
    for (const id of [...this.loops.keys()]) if (!audio || !keep.has(id)) this._stopLoop(id);
    // Weapon state of every titan in range (charge whine, barrel spin, own reloads, burst tails).
    const present = new Set(audio ? rows.map(entry => entry.id) : []);
    for (const id of [...this.weapon.keys()]) if (!present.has(id)) this._forgetWeapon(id);
    if (!audio) return;
    for (const entry of rows) this._weaponState(entry, audio, keep.has(entry.id));
    this._burstTails(audio.ctx.currentTime);
    const { engine, ctx } = audio;
    for (const { row, id, self } of pick) {
      let loop = this.loops.get(id);
      const { sink } = this.weapon.get(id);
      if (!loop || loop.self !== self || loop.sink !== sink) {
        if (loop) this._stopLoop(id);
        const gain = ctx.createGain(); gain.gain.value = 0.0001;
        const hum = [ctx.createOscillator(), ctx.createOscillator()];
        hum[0].type = 'triangle'; hum[0].frequency.value = 52;
        hum[1].type = 'sine'; hum[1].frequency.value = 114;
        const humGain = ctx.createGain(); humGain.gain.value = 0.049;
        // Air moving through the drive: a broad moving resonance in place of
        // a fixed buzzy oscillator. Offset the noise so two walkers cannot phase-lock.
        const fan = ctx.createBufferSource();
        fan.buffer = engine.noiseBuffer; fan.loop = true;
        const vent = audio.v.biquad('bandpass', 240, 1.1);
        const fanGain = ctx.createGain(); fanGain.gain.value = 0;
        for (const osc of hum) osc.connect(humGain);
        humGain.connect(gain);
        fan.connect(vent).connect(fanGain).connect(gain);
        gain.connect(sink);
        for (const osc of hum) osc.start();
        fan.start(ctx.currentTime, Math.random() * fan.buffer.duration);
        loop = { self, gain, sink, hum, fan, vent, fanGain, sources: [...hum, fan], nodes: [gain, humGain, vent, fanGain] };
        this.loops.set(id, loop);
      }
      const t = ctx.currentTime, titan = decodeTitanRow(row);
      const move = Math.min(1, Math.abs(finite(row.speed)) / 8);
      const core = titan?.coreActive, hover = titan?.hover;
      const pitch = chassisPitch(TITAN_CHASSIS[row.type]);
      const load = (titan?.doomed ? 44 : 52) + move * 6 + (core ? 11 : 0);
      const dormant = titan?.phase === TITAN_PHASE.ejected || titan?.phase === TITAN_PHASE.dropping;
      loop.gain.gain.setTargetAtTime((self ? 0.23 : 0.3) * (dormant ? 0.08 : 1), t, 0.17);
      loop.hum[0].frequency.setTargetAtTime(load * pitch, t, 0.26);
      loop.hum[1].frequency.setTargetAtTime((load * 2.18 + move * 14) * pitch, t, 0.21);
      loop.vent.frequency.setTargetAtTime((205 + move * 370 + (core ? 490 : 0) + (hover ? 650 : 0)) * pitch, t, 0.13);
      loop.fanGain.gain.setTargetAtTime(0.27 + move * 0.19 + (hover || core ? 0.21 : 0), t, 0.13);
      loop.fan.playbackRate.setTargetAtTime((0.71 + move * 0.19) * pitch, t, 0.18);
    }
  }

  _stopLoop(id) {
    const loop = this.loops.get(id);
    if (!loop) return;
    this.loops.delete(id);
    const ctx = this._ctx;
    try {
      if (ctx && ctx.state !== 'closed') loop.gain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.08);
      for (const source of loop.sources) source.stop(ctx ? ctx.currentTime + 0.4 : 0);
    } catch { /* context gone */ }
    setTimeout(() => { for (const node of [...loop.sources, ...loop.nodes]) try { node?.disconnect(); } catch { /* gone */ } }, 600);
  }

  dispose() {
    for (const id of [...this.loops.keys()]) this._stopLoop(id);
    for (const id of [...this.weapon.keys()]) this._forgetWeapon(id);
    for (const release of this.outputs.values()) release();
    this.outputs.clear();
    this.oneShots.length = 0;
    this.weaponVoices.length = 0;
    this.confirmAt = -Infinity;
    this.rounds.length = 0;
    this.bursts.clear();
    this.budgets.clear();
  }
}

/**
 * Seated jet pilot cockpit & aerodynamic audio: one reusable head-locked graph
 * (2 broadband noise layers + 1 gated sine alert, zero per-frame allocations)
 * for airspeed wind rush, airbrake whoosh, high-G / AoA airframe buffet,
 * afterburner cabin rumble, stall/GPWS tone cues, and runway touchdown thump.
 */
const JET_COCKPIT_HOLD = 0.45, JET_COCKPIT_FADE = 0.14, JET_COCKPIT_LEVEL = 0.085;
class JetCockpitAudio {
  constructor(sfx) {
    this.sfx = sfx;
    this.loop = null;
    this.hullId = null;
    this.wasAirborne = false;
    this.oneShots = new Set();
  }

  _audio() {
    const { engine, pool } = this.sfx?.objectiveAudio?.() ?? {};
    const ctx = engine?.ctx;
    if (!ctx || ctx.state !== 'running' || !engine.bus || !engine.noiseBuffer) return null;
    return { engine, ctx, pool };
  }

  _stopLoop() {
    const loop = this.loop;
    if (!loop) return;
    this.loop = null;
    if (loop.pool && loop.output) {
      loop.pool.release(loop.output);
    } else {
      loop.cleanup();
    }
  }

  _createLoop(audio) {
    const { engine, ctx, pool } = audio;
    const at = ctx.currentTime;
    const life = JET_COCKPIT_HOLD + JET_COCKPIT_FADE;
    const output = pool ? pool.acquire({ priority: 1, channel: 'vehicles' }, life) : ctx.createGain();
    if (!pool) output.connect(channelBus(engine, 'vehicles'));
    const master = ctx.createGain();
    master.gain.value = 0;
    master.connect(output);

    const makeNoise = (type, freq, q, offset) => {
      const source = ctx.createBufferSource();
      source.buffer = engine.noiseBuffer;
      source.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = freq;
      filter.Q.value = q;
      const mix = ctx.createGain();
      mix.gain.value = 0;
      source.connect(filter).connect(mix).connect(master);
      source.start(at, offset);
      return { source, filter, mix };
    };
    const wind = makeNoise('bandpass', 420, 0.9, 0.07);
    const rumble = makeNoise('lowpass', 110, 1.3, 0.29);
    const alert = ctx.createOscillator();
    alert.type = 'sine';
    alert.frequency.value = 520;
    const alertGain = ctx.createGain();
    alertGain.gain.value = 0;
    alert.connect(alertGain).connect(master);
    alert.start(at);

    const sources = [wind.source, rumble.source, alert];
    const nodes = [wind.filter, wind.mix, rumble.filter, rumble.mix, alertGain, master];
    if (!pool) nodes.push(output);
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      for (const s of sources) { try { s.stop(); } catch {} try { s.disconnect(); } catch {} }
      for (const n of nodes) { try { n.disconnect(); } catch {} }
      if (this.loop === loop) this.loop = null;
    };
    const loop = { ctx, pool, output, master, wind, rumble, alert, alertGain, sources, nodes, end: at + life, cleanup };
    if (pool) pool.addCleanup(output, cleanup);
    return loop;
  }

  _touchdown(audio, speed) {
    const { engine, ctx, pool } = audio;
    const at = ctx.currentTime, life = 0.3;
    const strength = Math.max(0.35, Math.min(1, speed / 45));
    const output = pool ? pool.acquire({ priority: 1, channel: 'vehicles' }, life) : ctx.createGain();
    if (!pool) output.connect(channelBus(engine, 'vehicles'));
    const thump = ctx.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(92, at);
    thump.frequency.exponentialRampToValueAtTime(38, at + 0.16);
    const thumpGain = ctx.createGain();
    thumpGain.gain.setValueAtTime(0.0001, at);
    thumpGain.gain.linearRampToValueAtTime(0.08 * strength, at + 0.006);
    thumpGain.gain.exponentialRampToValueAtTime(0.0001, at + 0.19);
    thump.connect(thumpGain).connect(output);
    thump.start(at); thump.stop(at + 0.21);

    const chirp = ctx.createBufferSource();
    chirp.buffer = engine.noiseBuffer;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.setValueAtTime(1950, at);
    band.frequency.exponentialRampToValueAtTime(1050, at + 0.14);
    band.Q.value = 3.2;
    const chirpGain = ctx.createGain();
    chirpGain.gain.setValueAtTime(0.0001, at);
    chirpGain.gain.linearRampToValueAtTime(0.045 * strength, at + 0.008);
    chirpGain.gain.exponentialRampToValueAtTime(0.0001, at + 0.16);
    chirp.connect(band).connect(chirpGain).connect(output);
    chirp.start(at); chirp.stop(at + 0.18);

    const sources = [thump, chirp], nodes = [thumpGain, band, chirpGain];
    if (!pool) nodes.push(output);
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      this.oneShots.delete(cleanup);
      for (const s of sources) { try { s.stop(); } catch {} try { s.disconnect(); } catch {} }
      for (const n of nodes) { try { n.disconnect(); } catch {} }
    };
    this.oneShots.add(cleanup);
    if (pool) pool.addCleanup(output, cleanup);
  }

  update(row, now = 0) {
    if (!row || !(row.hp > 0) || row.wreck || row.engineOn === false) {
      this._stopLoop();
      this.hullId = null;
      this.wasAirborne = false;
      return;
    }
    const audio = this._audio();
    if (!audio) { this._stopLoop(); return; }
    const { ctx } = audio, at = ctx.currentTime;
    const id = String(row.id);
    const airborne = row.grounded === false;
    const speed = Number.isFinite(row.airspeed) ? row.airspeed : Math.hypot(finite(row.vx), finite(row.vy), finite(row.vz));
    if (this.hullId === id && this.wasAirborne && !airborne && speed > 10) {
      this._touchdown(audio, speed);
    }
    this.hullId = id;
    this.wasAirborne = airborne;

    if (this.loop && (this.loop.ctx !== ctx || at >= this.loop.end)) this._stopLoop();
    if (!this.loop) this.loop = this._createLoop(audio);
    const loop = this.loop;
    const tune = (param, value, tau = 0.07) => {
      param.cancelScheduledValues(at);
      param.setTargetAtTime(value, at, tau);
    };

    const air = Math.max(0, Math.min(1, (speed - 14) / 62));
    const ab = Number.isFinite(row.ab) ? Math.max(0, Math.min(1, row.ab)) : (finite(row.enginePower) > 0.85 ? (finite(row.enginePower) - 0.85) / 0.15 : 0);
    const airbrake = airborne && Number.isFinite(row.airbrake) ? Math.max(0, Math.min(1, row.airbrake)) : 0;
    const gLoad = airborne && Number.isFinite(row.gLoad) ? Math.max(0, row.gLoad) : 1;
    const aoa = airborne && Number.isFinite(row.aoa) ? Math.abs(row.aoa) : 0;
    const stalled = airborne && row.stalled === true;
    const gpws = airborne && Number.isFinite(row.gpws) ? Math.max(0, Math.min(1, row.gpws)) : 0;

    // 1. Airspeed wind rush + airbrake drag whoosh.
    tune(loop.wind.filter.frequency, 360 + air * 1350 + airbrake * 320, 0.07);
    tune(loop.wind.filter.Q, Math.max(0.45, 0.95 - airbrake * 0.4), 0.08);
    tune(loop.wind.source.playbackRate, 0.72 + air * 0.58 + airbrake * 0.12, 0.08);
    tune(loop.wind.mix.gain, Math.min(1, air * air * 0.42 + airbrake * 0.58 * Math.min(1, speed / 32)), 0.06);

    // 2. High-G / AoA / stall airframe buffet + afterburner bass + runway roll rumble.
    const gBuffet = Math.max(0, Math.min(1, (gLoad - 2.2) / 3.2));
    const aoaBuffet = Math.max(0, Math.min(1, (aoa - 0.16) / 0.14));
    const buffet = Math.max(gBuffet, aoaBuffet, stalled ? 0.85 : 0);
    const runwayRoll = !airborne && speed > 4 ? Math.min(0.35, speed / 40) : 0;
    tune(loop.rumble.filter.frequency, 88 + buffet * 155 + ab * 55 + runwayRoll * 60, 0.06);
    tune(loop.rumble.filter.Q, 1.2 + buffet * 1.4, 0.08);
    tune(loop.rumble.source.playbackRate, 0.62 + buffet * 0.32 + ab * 0.18, 0.08);
    tune(loop.rumble.mix.gain, Math.min(1, buffet * 0.78 + ab * 0.42 + runwayRoll), 0.06);

    // 3. Soft sine cockpit warning tone (GPWS pull-up > stall chime > pre-stall pip).
    const preStall = airborne && !isFalke(row) && !stalled && (aoa > 0.22 || (speed > 2 && speed < 24.5));
    const tClock = Number.isFinite(now) ? now : at;
    let alertHz = 520, alertLevel = 0;
    if (gpws > 0.3) {
      const phase = (tClock * 5.5) % 1;
      alertHz = phase < 0.5 ? 740 : 980;
      alertLevel = phase < 0.82 ? 0.24 : 0;
    } else if (stalled) {
      alertHz = 520;
      alertLevel = ((tClock * 4) % 1) < 0.48 ? 0.2 : 0;
    } else if (preStall) {
      alertHz = 440;
      alertLevel = ((tClock * 2.2) % 1) < 0.28 ? 0.085 : 0;
    }
    tune(loop.alert.frequency, alertHz, 0.025);
    tune(loop.alertGain.gain, alertLevel, 0.02);

    const g = loop.master.gain;
    const prev = at >= loop.end ? 0 : g.value;
    loop.end = at + JET_COCKPIT_HOLD + JET_COCKPIT_FADE;
    g.cancelScheduledValues(at);
    g.setValueAtTime(prev, at);
    g.linearRampToValueAtTime(JET_COCKPIT_LEVEL, at + 0.08);
    g.setValueAtTime(JET_COCKPIT_LEVEL, at + JET_COCKPIT_HOLD);
    g.linearRampToValueAtTime(0, loop.end);
    for (const s of loop.sources) s.stop(loop.end + 0.05);
    loop.pool?.refresh(loop.output, null, JET_COCKPIT_HOLD + JET_COCKPIT_FADE);
  }

  dispose() {
    this._stopLoop();
    for (const cleanup of [...this.oneShots]) cleanup();
    this.oneShots.clear();
    this.hullId = null;
    this.wasAirborne = false;
  }
}
