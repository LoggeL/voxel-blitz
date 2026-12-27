/**
 * Lock-on and countermeasures. Three lockers exist: an Engineer aiming down the
 * sights of the AX-9 STINGER at an airborne enemy aircraft (the RX-8 AT rocket
 * is dumb-fire), a jet pilot with the AA missile rails selected, and (titanfall only)
 * a pilot aiming down the sights of the AT-12 ARCHER at an enemy titan. Line of sight is re-checked at 10 Hz
 * per locker and smoke blocks it. Locked launches home by proportional
 * navigation on a vehicle id (never Chaos homing). Flares decoy and reset
 * locks; tank smoke lays three SmokeSystem fields and breaks locks.
 *
 * Sight-guided missiles (TOW, GUIDED MSL) have no lock. An aircraft they come
 * for gets a missile approach warning (`msl`), and its flares blind the
 * gunner's tracker for a moment (BEAM_JAM_RULES).
 */
import { FALKE_LOCK } from '../../shared/invasion/flight.js';
import { LOCK_RULES, COUNTERMEASURE_RULES, BEAM_JAM_RULES, vehicleDef, isAircraftType, vehicleDirection, vehicleLocalPoint } from '../../shared/vehicle-defs.js';
import { isTitanType } from '../../shared/titan-contract.js';
import { isPerceivable } from './titanfall/perception.js';
import { raycastVoxels } from '../../shared/raycast.js';
import { evCountermeasure, evBeamJammed } from '../protocol/events.js';
import { upgradeCmCharges, upgradeScale } from '../../shared/vehicle-upgrades.js';
import { isAirUnit, unitCenter } from './unit-targets.js';

const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));
const fwd = (yaw, pitch) => vehicleDirection(yaw, pitch);

export class VehicleLocks {
  constructor(system) {
    this.system = system;
    /** playerId -> { source, targetId, progress, losAt, los } */
    this.lockers = new Map();
  }
  get engine() { return this.system.engine; }
  get choir() { return this.engine?.mode?.policy?.choir ?? null; }
  /** Everything a source may search for a target: hulls, and for the STINGER the Invasion units. */
  *lockable(info) {
    yield* this.system.vehicles.values();
    if ((info.source === 'stinger' || info.source === 'aaMissile') && this.choir) yield* this.choir.bodies();
  }
  targetFor(id) { return this.system.vehicles.get(id) ?? this.choir?.body(id) ?? null; }
  reset() {
    for (const id of this.lockers.keys()) {
      const p = this.engine.entities?.get(id);
      if (p) { p.lockProgress = 0; p.lockTargetId = null; }
    }
    this.lockers.clear();
  }

  /** The lock source a player currently presents, with its eye and aim. */
  sourceFor(p) {
    if (!p || p.state !== 'alive') return null;
    let rideId = null;
    if (p.vehicleId) {
      const v = this.system.vehicles.get(p.vehicleId), seat = this.system.seatFor(p, v);
      if (!seat || !(v.hp > 0)) return null;
      if (seat.mounts.includes('rails')) {
        const choice = this.system.mounts.selected(v, seat.id);
        if (choice?.weapon !== 'aaMissile') return null;
        return { source: 'aaMissile', eye: vehicleLocalPoint(v, 0, 1.4, -5), aim: vehicleDirection(v.yaw, v.pitch), vehicleId: v.id };
      }
      // An Engineer in an open personal-weapons seat locks with the STINGER like on foot.
      if (!this.system.seatAllowsPersonalWeapons(p)) return null;
      rideId = v.id;
    }
    // Titanfall: the AT-12 ARCHER locks enemy titans (LOCK_RULES.archer); `titans` exists only there.
    const source = p.def?.projectile === 'archer' && this.system.titans ? 'archer' : 'stinger';
    if (p.def?.projectile !== source || !p.ads || !this.system.canOperate(p)) return null;
    return { source, eye: [p.eyeX ?? p.x, p.eyeY ?? p.y + 1.6, p.eyeZ ?? p.z], aim: fwd(p.yaw, p.pitch), vehicleId: rideId };
  }

  /**
   * A hull a source may lock: hostile, alive, airborne aircraft without active flares
   * (the STINGER also takes a flying Invasion unit); for the ARCHER (titanfall) an enemy titan that is landed, not phased, not in its
   * electric smoke and perceivable.
   */
  candidate(p, v, info, rules, now) {
    if (v?.unitBody) {
      if ((info.source !== 'stinger' && info.source !== 'aaMissile') || !isAirUnit(v)) return null;
    } else if (info.source === 'archer') {
      if (!v || !(v.hp > 0) || !isTitanType(v.type) || v.dropping || v.id === info.vehicleId) return null;
      if (v.team == null || v.team === this.system.teamOf(p)) return null;
      if ((v.tfMove?.phasedUntil ?? 0) > now || (v.tfAbility?.smokeUntil ?? 0) > now || !isPerceivable(p, v, now)) return null;
    } else if (!v || !(v.hp > 0) || v.padInactive || v.id === info.vehicleId || !isAircraftType(v) || v.grounded) return null;
    if (v.team == null || v.team === this.system.teamOf(p) || v.flaresUntil > now) return null;
    const center = v.unitBody ? unitCenter(v) : this.system.hullCenter(v);
    const delta = center.map((n, i) => n - info.eye[i]), distance = Math.hypot(...delta);
    if (!(distance > 0.5) || distance > rules.range) return null;
    const cos = (delta[0] * info.aim[0] + delta[1] * info.aim[1] + delta[2] * info.aim[2]) / distance;
    const angle = Math.acos(clamp(cos, -1, 1));
    return angle <= rules.cone ? { angle, distance, center } : null;
  }

  lineOfSight(eye, center, distance) {
    const dir = center.map((n, i) => (n - eye[i]) / distance);
    if (raycastVoxels(this.system.airBodySolidAt, ...eye, ...dir, Math.max(0, distance - 2.5))) return false;
    return !this.engine.projectiles?.smoke?.blocksSight?.(eye, center, this.system.nowMs());
  }

  /** Once per tick: progress every locker and publish `lk` and lockProgress. */
  step(dt) {
    const now = this.system.nowMs(), seen = new Set();
    // Conquest weather shortens the STINGER and AA missile lock range (fog, storm: `lock`).
    const lockScale = this.engine.mode?.weatherEffects?.()?.lock;
    const scaled = Number.isFinite(lockScale) && lockScale > 0 && lockScale !== 1 ? lockScale : 1;
    for (const v of this.system.vehicles.values()) { v.lk = 0; v.msl = null; }
    for (const p of this.engine.entities?.values?.() ?? []) {
      const info = this.sourceFor(p), id = String(p.id);
      if (!info) { if (this.lockers.delete(id) || p.lockProgress) { p.lockProgress = 0; p.lockTargetId = null; } continue; }
      seen.add(id);
      const base = this.choir && info.source === 'aaMissile' ? FALKE_LOCK : LOCK_RULES[info.source];
      const rules = scaled !== 1 && info.source !== 'archer' ? { ...base, range: base.range * scaled } : base;
      let lock = this.lockers.get(id);
      if (!lock || lock.source !== info.source) { lock = { source: info.source, targetId: null, progress: 0, losAt: -Infinity, los: false }; this.lockers.set(id, lock); }
      let current = lock.targetId ? this.candidate(p, this.targetFor(lock.targetId), info, { ...rules, cone: rules.cone * 1.5 }, now) : null;
      if (!current) {
        let best = null;
        for (const v of this.lockable(info)) {
          const found = this.candidate(p, v, info, rules, now);
          if (found && (!best || found.angle < best.found.angle)) best = { v, found };
        }
        lock.targetId = best?.v.id ?? null; lock.progress = 0; lock.losAt = -Infinity;
        current = best?.found ?? null;
      }
      if (current && now - lock.losAt >= LOCK_RULES.losIntervalMs) {
        lock.los = this.lineOfSight(info.eye, current.center, current.distance); lock.losAt = now;
      }
      // An ECM upgrade on the target stretches the time to a full lock.
      const target = lock.targetId ? this.system.vehicles.get(lock.targetId) : null;
      lock.need = rules.seconds * (target ? upgradeScale(target, 'lockTime') : 1);
      if (!current || !lock.los) { lock.progress = 0; if (!current) lock.targetId = null; }
      else lock.progress = Math.min(lock.need, lock.progress + dt);
      p.lockProgress = lock.targetId ? clamp(lock.progress / lock.need, 0, 1) : 0;
      p.lockTargetId = lock.targetId;
      if (target && lock.targetId && lock.los) target.lk = Math.max(target.lk, lock.progress >= lock.need ? 2 : 1);
    }
    for (const id of this.lockers.keys()) if (!seen.has(id)) this.lockers.delete(id);
    for (const projectile of this.engine.projectiles?.active?.values?.() ?? []) {
      const target = projectile.guidance?.targetId ? this.system.vehicles.get(projectile.guidance.targetId) : null;
      if (target && target.hp > 0) target.lk = 3;
      if (projectile.beam) this.warnBeam(projectile, now);
    }
  }

  /**
   * A sight-guided missile coming for aircraft `v`: an enemy round still under
   * guidance, closing on the hull, whose gunner holds the hull near his sight
   * line (BEAM_JAM_RULES cone). Returns {distance, tti} or null.
   */
  beamThreat(projectile, v) {
    const beam = projectile?.beam;
    if (!beam || !(v?.hp > 0) || v.padInactive || vehicleDef(v)?.countermeasure !== 'flares') return null;
    const team = this.system.teamOf(projectile.owner);
    if (v.team == null || v.team === team) return null;
    const launcher = this.system.vehicles.get(beam.vehicleId);
    if (!launcher || launcher === v) return null;
    const center = this.system.hullCenter(v);
    const to = [center[0] - projectile.x, center[1] - projectile.y, center[2] - projectile.z], distance = Math.hypot(...to);
    if (!(distance > 0.01)) return null;
    const closing = (to[0] * (projectile.vx - (v.vx || 0)) + to[1] * (projectile.vy - (v.vy || 0)) + to[2] * (projectile.vz - (v.vz || 0))) / distance;
    if (!(closing > 1)) return null;
    const pose = this.system.mountPose(launcher, beam.seatId, beam.mountId);
    if (!pose?.pivot || !pose.dir) return null;
    const rel = center.map((n, i) => n - pose.pivot[i]);
    const along = rel[0] * pose.dir[0] + rel[1] * pose.dir[1] + rel[2] * pose.dir[2];
    if (!(along > 0)) return null;
    const off = Math.sqrt(Math.max(0, rel[0] * rel[0] + rel[1] * rel[1] + rel[2] * rel[2] - along * along));
    if (off > Math.max(BEAM_JAM_RULES.radius, along * Math.tan(BEAM_JAM_RULES.cone))) return null;
    return { distance, tti: distance / closing };
  }

  /** Publish the soonest incoming sight-guided missile on each aircraft (`msl`, for the pilot HUD and bots). */
  warnBeam(projectile, now) {
    for (const v of this.system.vehicles.values()) {
      const threat = this.beamThreat(projectile, v);
      if (!threat || v.msl && v.msl.tti <= threat.tti) continue;
      const blind = projectile.beam.blind;
      v.msl = { pid: projectile.id, distance: threat.distance, tti: threat.tti, x: projectile.x, z: projectile.z,
        jammed: !!blind && now < blind.until };
    }
  }

  /**
   * The unit vector across a missile's approach toward which a blinded round is
   * thrown wide of hull `v`: the side it already passes on, else down with the
   * falling flares, else (a steep dive or climb) level across its track. The
   * flares fall behind the hull, so steering at them could cross the hull.
   */
  breakSide(projectile, v) {
    const center = this.system.hullCenter(v);
    const track = [projectile.vx - (v.vx || 0), projectile.vy - (v.vy || 0), projectile.vz - (v.vz || 0)];
    const speed = Math.hypot(...track) || 1, u = track.map(n => n / speed);
    const across = a => { const along = a[0] * u[0] + a[1] * u[1] + a[2] * u[2]; return a.map((n, i) => n - along * u[i]); };
    const unit = (a, min) => { const length = Math.hypot(...a); return length > min ? a.map(n => n / length) : null; };
    return unit(across([projectile.x - center[0], projectile.y - center[1], projectile.z - center[2]]), 2)
      ?? unit(across([0, -1, 0]), 0.7)
      ?? unit([u[2], 0, -u[0]], 1e-6) ?? [1, 0, 0];
  }

  /**
   * Flares blind the trackers of the sight-guided missiles coming for this
   * hull: after the bloom each round is thrown wide of it until its tracker
   * reacquires it (ProjectileSystem._rideBeam). A second salvo extends a
   * running blind without giving the tracker a new look.
   */
  blindBeams(vehicle, now) {
    const from = now + BEAM_JAM_RULES.bloomSeconds * 1000, until = from + BEAM_JAM_RULES.blindSeconds * 1000;
    for (const projectile of this.engine.projectiles?.active?.values?.() ?? []) {
      if (!this.beamThreat(projectile, vehicle)) continue;
      const running = projectile.beam.blind?.until > now ? projectile.beam.blind : null;
      projectile.beam.blind = { from: Math.min(from, running?.from ?? from), until, targetId: vehicle.id,
        side: this.breakSide(projectile, vehicle) };
      this.engine.tickEvents?.push(evBeamJammed(projectile.id, projectile.ownerId, vehicle.id, until - now));
    }
  }

  /** Locked target id for a player and source, or null. */
  lockedTarget(p, source) {
    const lock = this.lockers.get(String(p?.id));
    return lock && lock.source === source && lock.targetId && lock.progress >= (lock.need ?? LOCK_RULES[source].seconds) ? lock.targetId : null;
  }

  /** Reset every lock on a hull and break missiles tracking it. */
  breakLocks(vehicle, decoy = null) {
    for (const [id, lock] of this.lockers) {
      if (lock.targetId !== vehicle.id) continue;
      lock.targetId = null; lock.progress = 0;
      const p = this.engine.entities?.get(id);
      if (p) { p.lockProgress = 0; p.lockTargetId = null; }
    }
    for (const projectile of this.engine.projectiles?.active?.values?.() ?? []) {
      if (projectile.guidance?.targetId !== vehicle.id) continue;
      projectile.guidance.targetId = null;
      if (decoy) projectile.guidance.decoy = { ...decoy };
    }
  }

  /**
   * Countermeasure salvos of a hull: one ready time per charge (an extra-flares
   * upgrade adds a charge). `cmReadyAt` stays the soonest of them, so a hull
   * with a charge in hand reads ready. Charges follow the hull's upgrade: a
   * lost charge is the latest one and waits in `cmHeld` until a charge comes
   * back; a gained charge with nothing held starts as late as the latest. So
   * the next pilot keeps the ready salvo, and leaving and re-entering never
   * refreshes a spent one.
   */
  cmSlots(vehicle) {
    const charges = upgradeCmCharges(vehicle);
    if (!Array.isArray(vehicle.cmSlots) || vehicle.cmSlotsFor !== vehicle.cmReadyAt) { vehicle.cmSlots = [vehicle.cmReadyAt ?? 0]; vehicle.cmHeld = []; }
    const held = vehicle.cmHeld ??= [];
    while (vehicle.cmSlots.length < charges) vehicle.cmSlots.push(held.length ? held.pop() : Math.max(...vehicle.cmSlots));
    if (vehicle.cmSlots.length > charges) held.push(...vehicle.cmSlots.sort((a, b) => a - b).splice(charges));
    vehicle.cmReadyAt = vehicle.cmSlotsFor = Math.min(...vehicle.cmSlots);
    return vehicle.cmSlots;
  }

  /** Cooldown of the hull's countermeasure in seconds (a flare-reload upgrade shortens it). */
  cmCooldownSeconds(vehicle, kind) {
    return COUNTERMEASURE_RULES[kind].cooldownSeconds * upgradeScale(vehicle, 'cmCooldown');
  }

  /** Fire the hull's countermeasure. Returns the kind fired or null. */
  countermeasure(vehicle) {
    const kind = vehicleDef(vehicle)?.countermeasure, now = this.system.nowMs();
    if (!kind || !(vehicle.hp > 0)) return null;
    const slots = this.cmSlots(vehicle), slot = slots.findIndex(at => !(at > now));
    if (slot < 0) return null;
    const rules = COUNTERMEASURE_RULES[kind];
    slots[slot] = now + this.cmCooldownSeconds(vehicle, kind) * 1000;
    vehicle.cmReadyAt = vehicle.cmSlotsFor = Math.min(...slots);
    if (kind === 'flares') {
      vehicle.flaresUntil = now + rules.durationSeconds * 1000;
      // The flare cloud falls behind the airframe; missiles that lost the hull chase it.
      const velocity = [vehicle.vx || 0, vehicle.vy || 0, vehicle.vz || 0];
      const cloud = { x: vehicle.x - velocity[0] * 0.4, y: vehicle.y - rules.decoyDrop, z: vehicle.z - velocity[2] * 0.4,
        vx: velocity[0] * 0.2, vy: -4, vz: velocity[2] * 0.2 };
      this.breakLocks(vehicle, cloud);
      this.blindBeams(vehicle, now);
    } else {
      vehicle.smokeUntil = now + rules.durationSeconds * 1000;
      const smoke = this.engine.projectiles?.smoke;
      for (let i = 0; i < rules.fields; i++) {
        const offset = (i - (rules.fields - 1) / 2) * rules.spread, dir = vehicleDirection(vehicle.yaw + offset);
        smoke?.deployField?.({ id: `cm-${vehicle.id}-${now}-${i}`, x: vehicle.x + dir[0] * rules.distance,
          y: vehicle.y + rules.height, z: vehicle.z + dir[2] * rules.distance, radius: rules.radius,
          durationMs: rules.durationSeconds * 1000 }, now);
      }
      this.breakLocks(vehicle);
    }
    this.engine.tickEvents?.push(evCountermeasure(vehicle.id, kind));
    return kind;
  }

  /** Countermeasure readiness 0..100 for the snapshot row. */
  readiness(vehicle) {
    const kind = vehicleDef(vehicle)?.countermeasure;
    if (!kind) return null;
    this.cmSlots(vehicle);
    const remaining = Math.max(0, (vehicle.cmReadyAt ?? 0) - this.system.nowMs());
    return Math.round(clamp(1 - remaining / (this.cmCooldownSeconds(vehicle, kind) * 1000), 0, 1) * 100);
  }
}
