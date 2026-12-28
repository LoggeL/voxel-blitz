/**
 * Per-seat weapon mounts. Each mount slews toward its seat occupant's aim at
 * its own rates and limits, fires along the barrel (no alignment gate), and
 * routes shells/rockets/missiles to the projectile system and hitscan guns to
 * combat.fireMountedRay. Every accepted shot emits a `shoot` event.
 */
import { isFalke, nearKeep } from '../../shared/invasion/flight.js';
import { VEHICLE_DAMAGE_RULES, VEHICLE_WEAPONS, vehicleDef, mountPose, clampMountAim, seatWeaponList, bombReleaseVelocity } from '../../shared/vehicle-defs.js';
import { TANK_SUBSYSTEMS } from '../../shared/tank-armor.js';
import { raycastVoxels } from '../../shared/raycast.js';
import { solidPoint } from '../../shared/world/ground-field.js';
import { ARTILLERY_RULES, CLUSTER_BEAT, artilleryFlatImpact, artilleryRackAmmo, artilleryTargetRefusal } from '../../shared/artillery-rules.js';
import { fireMountedRay } from './combat.js';
import { evVehicleShoot } from '../protocol/events.js';
import { isTitanType } from '../../shared/titan-contract.js';
import { stepTitanMounts, fireTitanMount, titanMountRows, selectTitanWeapon } from './titanfall/titan-mounts.js';
import { mountMagazine, mountSeconds, upgradedHitscan } from './vehicle-upgrades.js';
import { TANK_RAIL, convergeAim, fireTankRail, railHull } from './vehicles-invasion.js';

const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle));
const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));
const finite = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;
const round = (value, scale) => Math.round(finite(value) * scale) / scale;
/**
 * clampMountAim is a pure function of the hull type, the mount, the requested
 * aim and the hull attitude (yaw, pitch, roll). Each mount keeps its two most
 * recent results; an idle or parked hull asks the same question every tick.
 */
const aimMemo = new WeakMap();
function clampAim(vehicle, mountId, yaw, pitch) {
  let byMount = aimMemo.get(vehicle);
  if (!byMount) aimMemo.set(vehicle, byMount = new Map());
  let entries = byMount.get(mountId);
  if (!entries) byMount.set(mountId, entries = []);
  for (const e of entries) if (e.type === vehicle.type && e.kind === vehicle.kind && Object.is(e.yaw, yaw) && Object.is(e.pitch, pitch)
    && Object.is(e.hullYaw, vehicle.yaw) && Object.is(e.hullPitch, vehicle.pitch) && Object.is(e.hullRoll, vehicle.roll)) return e.result;
  const result = clampMountAim(vehicle, mountId, yaw, pitch);
  entries.unshift({ type: vehicle.type, kind: vehicle.kind, yaw, pitch, hullYaw: vehicle.yaw, hullPitch: vehicle.pitch, hullRoll: vehicle.roll, result });
  if (entries.length > 2) entries.pop();
  return result;
}

/** A stowing mount counts as laid within this many radians of its operator's clamped aim. */
const STOW_LAID = 0.012;

// Keep the newest sequence even if the batched release is an older packet.
const podInputSeq = input => Math.max(0, input?.seq ?? 0, input?.launcherTapSeq ?? 0);

// Each missing pod charge gets one timer. HE joins the back of the queue,
// so switching modes and taking single shots preserve a partly filled rack.
function spendPodCharge(state, salvo) {
  const rack = ARTILLERY_RULES.rack;
  if (state.weapon === 'artyCluster') {
    state.cooldown = VEHICLE_WEAPONS.artyCluster.cooldown;
    for (let i = 0; i < rack.capacity; i++) state.rearm.push(rack.firstRefillSeconds + i * rack.refillSeconds);
  } else {
    state.rearm.push((state.rearm.at(-1) ?? 0) + rack.refillSeconds);
    // The opening delay starts on an accepted shot, even when the trigger
    // was held while the mount was coming up. Only follow-ups carry credit.
    state.cooldown = state.ripple ? rack.rippleGap + Math.min(0, state.cooldown) : rack.firstGap;
  }
  state.ammo = artilleryRackAmmo(state.weapon, state.rearm.length);
  state.ripple = state.ammo ? salvo : null;
}

/** Advance only the rearm timers. A bonus uses the same expiry rules as a tick. */
function advanceRearm(state, seconds, magazine) {
  const pod = state.mountId === ARTILLERY_RULES.mount;
  for (let i = 0; i < state.rearm.length; i++) state.rearm[i] -= seconds;
  while (state.rearm.length && state.rearm[0] <= (pod ? 1e-9 : 0)) {
    state.rearm.shift();
    state.ammo = pod ? artilleryRackAmmo(state.weapon, state.rearm.length) : Math.min(magazine, state.ammo + 1);
  }
}

/** Remaining wait for the selected mode in the standard reload field. */
function podReload100(state) {
  const rack = ARTILLERY_RULES.rack;
  if (state.weapon === 'artyCluster') {
    const pending = state.rearm.length;
    if (!pending) return 0;
    // Keep quantisation inside this charge's interval (artilleryRackPending).
    // The empty rack also includes the cluster's longer first refill.
    const step = 100 * rack.refillSeconds / rack.clusterSeconds;
    return clamp(Math.round(100 * state.rearm.at(-1) / rack.clusterSeconds),
      Math.floor((pending - 1) * step) + 1, pending === rack.capacity ? 100 : Math.floor(pending * step));
  }
  const wait = state.ammo ? state.cooldown / rack.firstGap : state.rearm[0] / rack.firstRefillSeconds;
  return wait > 1e-9 ? clamp(Math.round(100 * wait), 1, 100) : 0;
}

/** Small deterministic spread generator per mount (xorshift on a seeded state). */
function nextRandom(state) {
  let x = state.rng >>> 0 || 0x9e3779b9;
  x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
  state.rng = x;
  return x / 4294967296;
}
function seed(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}
function spreadDirection(dir, degrees, state) {
  if (!(degrees > 0)) return dir;
  const cone = degrees * Math.PI / 180, a = nextRandom(state) * Math.PI * 2, r = Math.sqrt(nextRandom(state)) * Math.tan(cone);
  const up = Math.abs(dir[1]) < 0.95 ? [0, 1, 0] : [1, 0, 0];
  let u = [dir[1] * up[2] - dir[2] * up[1], dir[2] * up[0] - dir[0] * up[2], dir[0] * up[1] - dir[1] * up[0]];
  const ul = Math.hypot(...u); u = u.map(n => n / ul);
  const w = [dir[1] * u[2] - dir[2] * u[1], dir[2] * u[0] - dir[0] * u[2], dir[0] * u[1] - dir[1] * u[0]];
  const out = dir.map((n, i) => n + (u[i] * Math.cos(a) + w[i] * Math.sin(a)) * r), l = Math.hypot(...out);
  return out.map(n => n / l);
}

export class VehicleMounts {
  constructor(system) { this.system = system; }
  get engine() { return this.system.engine; }

  /** Fresh mount states in vehicleMountOrder order. */
  create(vehicle) {
    const def = vehicleDef(vehicle);
    return def.mountOrder.map(key => {
      const mountId = key.slice(key.indexOf(':') + 1), mount = def.mounts[mountId], weapon = VEHICLE_WEAPONS[mount.weapons[0]];
      const yaw = wrap(finite(vehicle.yaw) + (mount.yawLimit ? mount.yawLimit[0] : 0));
      return { key, seatId: mount.seatId, mountId, yaw, pitch: 0, weapon: mount.weapons[0], cooldown: 0,
        ammo: Number.isFinite(weapon.magazine) ? weapon.magazine : -1, reloadT: 0, heat: 0, overheated: false, overheatT: 0,
        rearm: [], side: 0, shots: 0, held: false, rng: seed(`${vehicle.id}:${key}`) };
    });
  }
  reset(vehicle) {
    vehicle.mounts = this.create(vehicle);
    vehicle.sel = {};
    if (vehicle.podBeat) vehicle.podBeat = null;
    const main = this.state(vehicle, 'main');
    if (main) { vehicle.turretYaw = main.yaw; vehicle.turretPitch = main.pitch; }
  }
  state(vehicle, mountId) {
    const index = vehicleDef(vehicle)?.mounts[mountId]?.index;
    return Number.isInteger(index) ? vehicle.mounts?.[index] ?? null : null;
  }

  /** Index into seatWeaponList for a seat (0 by default). */
  selectedIndex(vehicle, seatId) {
    const list = seatWeaponList(vehicle.type, seatId);
    const index = vehicle.sel?.[seatId] | 0;
    return list.length ? clamp(index, 0, list.length - 1) : -1;
  }
  selected(vehicle, seatId) {
    const list = seatWeaponList(vehicle.type, seatId), index = this.selectedIndex(vehicle, seatId);
    return index >= 0 ? list[index] : null;
  }
  /**
   * The weapon action: pick an entry of the seat's weapon list. Every entry
   * is available at any time, in the air too (the jet's AA missiles and bombs
   * hang on their own pylons with their own ammo and re-arm).
   */
  select(vehicle, seatId, index) {
    if (isTitanType(vehicle.type)) return selectTitanWeapon(this, vehicle, seatId, index);
    const list = seatWeaponList(vehicle.type, seatId);
    if (!list.length || !Number.isInteger(index) || index < 0 || index >= list.length) return false;
    const { mount, weapon } = list[index], state = this.state(vehicle, mount);
    vehicle.sel[seatId] = index;
    if (state && state.weapon !== weapon) {
      state.weapon = weapon;
      // Loading a different shell into the shared breech restarts its reload.
      const cooldown = VEHICLE_WEAPONS[weapon].cooldown;
      if (VEHICLE_WEAPONS[weapon].sharedCooldown) state.cooldown = Math.max(state.cooldown, Math.min(cooldown, 1));
      if (mount === ARTILLERY_RULES.mount) {
        state.ammo = artilleryRackAmmo(weapon, state.rearm.length);
        state.ripple = null;
        vehicle.podBeat = null;
      }
    }
    return true;
  }

  /** Shared expiry for the simulation and snapshots, including a depot
   * restoring a charge after the mount tick but before the next snapshot. */
  activePodBeat(vehicle, now = this.system.nowMs()) {
    const beat = vehicle.podBeat;
    if (!beat || !(vehicle.hp > 0)) return null;
    const operator = this.system.seatOccupant(vehicle, ARTILLERY_RULES.seat);
    if (operator?.id !== beat.ownerId || !this.system.canOperate(operator)) return null;
    const state = this.state(vehicle, ARTILLERY_RULES.mount);
    if (state?.weapon !== 'artyCluster' || state.ammo) return null;
    if (beat.result) return Math.round(now - beat.resultAt) < CLUSTER_BEAT.resultMs ? beat : null;
    return state.rearm.length === ARTILLERY_RULES.rack.capacity && Math.round(now - beat.start) <= CLUSTER_BEAT.closeMs ? beat : null;
  }

  /** Consume only the first fresh mounted press after launch. A held trigger
   * and the initiating tap cannot score. The window uses server time only. */
  stepPodBeat(vehicle, input, tapped) {
    const now = this.system.nowMs();
    const beat = this.activePodBeat(vehicle, now);
    if (!beat) { vehicle.podBeat = null; return; }
    if (beat.result || input?.vehicleControlId !== vehicle.id || input.vehicleControlSeatId !== ARTILLERY_RULES.seat) return;
    // A batched release can have a newer sequence than the actual press.
    // Sequence zero is the legacy unnumbered input stream.
    const fresh = !beat.seq || input.launcherTapSeq > beat.seq;
    beat.seq = Math.max(beat.seq, podInputSeq(input));
    if (!tapped || !fresh) return;
    beat.resultAt = now;
    beat.result = Math.round(now - beat.start) >= CLUSTER_BEAT.openMs ? 1 : -1;
    if (beat.result === 1) advanceRearm(this.state(vehicle, ARTILLERY_RULES.mount), CLUSTER_BEAT.bonusSeconds, VEHICLE_WEAPONS.artyCluster.magazine);
  }

  /** Slew, cool, reload, rearm and fire every mount of one live hull. */
  step(vehicle, dt) {
    if (isTitanType(vehicle.type)) return stepTitanMounts(this, vehicle, dt);
    const def = vehicleDef(vehicle);
    if (!def || !vehicle.mounts?.length) return;
    const slewScale = vehicle.disabled ? VEHICLE_DAMAGE_RULES.disabledSlew : 1;
    // A damaged turret ring (tank subsystem) slows the turret's own traverse and elevation.
    const ringScale = vehicle.subsystems && this.system.subsystemBroken?.(vehicle, 'turret') ? TANK_SUBSYSTEMS.turret.slew : 1;
    for (const state of vehicle.mounts) this.tickTimers(state, dt, vehicle);
    for (const seat of def.seats) {
      if (!seat.mounts.length) continue;
      const operator = this.system.seatOccupant(vehicle, seat.id);
      const input = operator?.input || null;
      for (const mountId of seat.mounts) {
        const mount = def.mounts[mountId], state = this.state(vehicle, mountId);
        if (!state || mount.slavedTo) continue;
        if (mount.fixed) { state.yaw = finite(vehicle.yaw); state.pitch = finite(vehicle.pitch); continue; }
        const desired = input && Number.isFinite(input.yaw)
          ? mount.converge ? convergeAim(this.system, vehicle, operator, input, mount) : { yaw: input.yaw, pitch: finite(input.pitch) }
          : { yaw: state.yaw, pitch: state.pitch };
        // An unmanned stowing mount (the rocket truck's pod) lies down along the hull, outside its firing limits.
        const stowed = mount.stow && !operator;
        const target = stowed ? { yaw: finite(vehicle.yaw), pitch: finite(vehicle.pitch) } : clampAim(vehicle, mountId, desired.yaw, desired.pitch);
        const ring = mount.turret ? ringScale : 1;
        const yawStep = mount.yawRate * slewScale * ring * dt, pitchStep = mount.pitchRate * slewScale * ring * dt;
        state.yaw = wrap(state.yaw + clamp(wrap(target.yaw - state.yaw), -yawStep, yawStep));
        state.pitch = state.pitch + clamp(target.pitch - state.pitch, -pitchStep, pitchStep);
        // The hull may have turned under a limited mount: stay inside the arc.
        if (mount.stow) continue;
        const held = clampAim(vehicle, mountId, state.yaw, state.pitch);
        state.yaw = held.yaw; state.pitch = held.pitch;
      }
      for (const mountId of seat.mounts) {
        const mount = def.mounts[mountId], state = this.state(vehicle, mountId);
        if (!state || !mount.slavedTo) continue;
        const master = this.state(vehicle, mount.slavedTo);
        state.yaw = master.yaw; state.pitch = master.pitch;
      }
      if (seat.mounts.includes('main')) {
        const main = this.state(vehicle, 'main');
        vehicle.turretYaw = main.yaw; vehicle.turretPitch = main.pitch;
      }
      const tapped = seat.id === ARTILLERY_RULES.seat && input?.launcherTap;
      if (tapped) input.launcherTap = false; // A blocked attempt must not fire later.
      if (vehicle.podBeat && seat.id === ARTILLERY_RULES.seat) this.stepPodBeat(vehicle, input, tapped);
      const trigger = !!(operator && (input?.wantFire || tapped) && this.system.canOperate(operator));
      for (const mountId of seat.mounts) {
        const state = this.state(vehicle, mountId);
        if (!state) continue;
        state.held = trigger;
        if (!trigger && state.ripple) state.ripple = null;
      }
      // Invasion: a recovered ceramic cannon physically replaces the
      // ELSTER's pintle until its finite salvage magazine is spent.
      if (!trigger || (vehicle.sortieCargo && vehicle.id === 'elster' && seat.id === 'gunner')) continue;
      const choice = this.selected(vehicle, seat.id);
      if (choice) this.fire(vehicle, seat, operator, choice.mount, choice.weapon);
    }
  }

  /** `vehicle` sizes the magazine (a hull upgrade may add rounds, server/sim/vehicle-upgrades.js). */
  tickTimers(state, dt, vehicle = null) {
    const weapon = VEHICLE_WEAPONS[state.weapon];
    const magazine = vehicle ? mountMagazine(vehicle, state) : weapon.magazine;
    // While the trigger stays held, carry at most one tick of credit so fast
    // guns keep their real cadence instead of rounding each shot up to a tick.
    state.cooldown = Math.max(state.held ? -dt : 0, state.cooldown - dt);
    if (state.railT > 0) state.railT = Math.max(0, state.railT - dt);
    if (state.overheated) {
      state.overheatT = Math.max(0, state.overheatT - dt);
      if (state.overheatT === 0) { state.overheated = false; state.heat = 0; }
    } else if (weapon.heatPerShot) state.heat = Math.max(0, state.heat - weapon.coolPerSecond * dt);
    if (state.reloadT > 0) {
      state.reloadT = Math.max(0, state.reloadT - dt);
      if (state.reloadT === 0 && Number.isFinite(weapon.magazine)) state.ammo = magazine;
    }
    if (state.rearm.length) {
      // Only FALKE missiles need the ground crew. Bombs keep their own
      // timers in flight and get the same fast service as missiles on the pad.
      const falke = isFalke(vehicle);
      if (falke && vehicle.grounded && nearKeep(vehicle)) advanceRearm(state, dt * 10, magazine);
      else if (!falke || state.weapon !== 'aaMissile') advanceRearm(state, dt, magazine);
    }
    // Rounds above a shrunk upgraded magazine (server/sim/vehicle-upgrades.js) keep re-arming off the rack.
    if (state.heldRearm) for (let i = 0; i < state.heldRearm.length; i++) state.heldRearm[i] = Math.max(0, state.heldRearm[i] - dt);
  }

  /** The barrel between its pivot and muzzle must not pass through terrain. */
  obstructed(pose) {
    const solid = this.system.airBodySolidAt;   // shaped cells and smooth ground count
    const delta = pose.origin.map((n, i) => n - pose.pivot[i]), length = Math.hypot(...delta);
    if (solidPoint(solid, ...pose.origin)) return true;
    return length > 0.05 && !!raycastVoxels(solid, ...pose.pivot, ...delta.map(n => n / length), length);
  }

  fire(vehicle, seat, operator, mountId, weaponKey) {
    if (isTitanType(vehicle.type)) return fireTitanMount(this, vehicle, seat, operator, mountId, weaponKey);
    const state = this.state(vehicle, mountId), weapon = VEHICLE_WEAPONS[weaponKey];
    if (weaponKey === 'tankAP' && state && railHull(vehicle)) return fireTankRail(this, vehicle, seat, operator, mountId, state);
    if (!state || !weapon || state.weapon !== weaponKey || state.cooldown > 1e-9 || state.overheated || state.reloadT > 0
      || Number.isFinite(weapon.magazine) && state.ammo <= 0) return false;
    const mount = vehicleDef(vehicle).mounts[mountId];
    // Bombs drop only from an airborne hull (never onto the runway under it).
    if (weapon.kind === 'bomb' && vehicle.grounded !== false) return false;
    // A stowing mount (the rocket truck's pod) fires only once it is raised and laid on its operator's aim.
    if (mount.stow) {
      const input = operator?.input, laid = clampAim(vehicle, mountId, finite(input?.yaw, state.yaw), finite(input?.pitch, state.pitch));
      if (Math.abs(wrap(laid.yaw - state.yaw)) > STOW_LAID || Math.abs(laid.pitch - state.pitch) > STOW_LAID) return false;
    }
    const pose = mountPose(vehicle, seat.id, mountId, { side: state.side });
    if (!pose || this.obstructed(pose)) return false;
    // The rocket truck never shells an HQ (shared/artillery-rules.js).
    if (mount.stow && artilleryTargetRefusal(this.engine.mapMeta?.conquest, ...artilleryFlatImpact(pose.origin, state.yaw, state.pitch))) return false;
    const engine = this.engine;
    // Rockets of the same held volley must not chain-detonate in midair.
    const salvo = weaponKey === 'artyRocket' ? state.ripple ?? `pod:${vehicle.id}:${state.shots}` : null;
    let result = null, dir = pose.dir;
    if (weapon.kind === 'bomb') {
      const velocity = bombReleaseVelocity(vehicle), speed = Math.hypot(...velocity);
      dir = velocity.map(n => n / speed);
      result = engine.projectiles?.launchVehicleProjectile?.(operator,
        { weapon: weapon.key, origin: pose.origin, dir, velocity, vehicleId: vehicle.id }, this.system.projectileContext());
      if (!result) return false;
    } else if (weapon.kind === 'hitscan') {
      dir = spreadDirection(pose.dir, weapon.spreadDeg, state);
      result = fireMountedRay(operator, pose.origin, dir, upgradedHitscan(vehicle, mountId, weapon), this.system.combatContext(), { vehicleId: vehicle.id });
    } else {
      const targetId = weapon.key === 'aaMissile' ? this.system.locks.lockedTarget(operator, 'aaMissile') : null;
      // FALKE carries only two seekers. A held trigger waits for the
      // server lock instead of wasting both during its acquisition time.
      if (isFalke(vehicle) && weapon.key === 'aaMissile' && !targetId) return false;
      // A sight-guided missile rides its gunner's sight: the mount's `sight` mount (the heli's chin gimbal), else the launcher.
      const beam = weapon.beam ? { seatId: seat.id, mountId: mount.sight ?? mountId } : null;
      // A scattering tube (the Support mortar's `spreadDeg`) throws each round a little off the bore.
      if (weapon.spreadDeg > 0) dir = spreadDirection(pose.dir, weapon.spreadDeg, state);
      result = engine.projectiles?.launchVehicleProjectile?.(operator,
        { weapon: weapon.key, origin: pose.origin, dir, vehicleId: vehicle.id, targetId, beam, salvo }, this.system.projectileContext());
      if (!result) return false;
    }
    state.shots++;
    // Hull upgrades scale the mount's timers (an autoloader, a quick TOW reload, a quick rearm).
    if (mountId === ARTILLERY_RULES.mount) {
      spendPodCharge(state, salvo);
      if (weaponKey === 'artyCluster') vehicle.podBeat = { ownerId: operator.id, start: this.system.nowMs(),
        result: 0, resultAt: 0, seq: podInputSeq(operator.input) };
    } else {
      state.cooldown = mountSeconds(vehicle, state, 'cooldown') + Math.min(0, state.cooldown);
      if (Number.isFinite(weapon.magazine)) {
        state.ammo--;
        if (weapon.rearmSeconds) state.rearm.push(mountSeconds(vehicle, state, 'rearm'));
        else if (state.ammo <= 0 && weapon.reloadSeconds) state.reloadT = mountSeconds(vehicle, state, 'reload');
      }
    }
    if (weapon.heatPerShot) {
      state.heat = Math.min(1, state.heat + weapon.heatPerShot);
      if (state.heat >= 1) { state.overheated = true; state.overheatT = weapon.overheatSeconds; }
    }
    const side = mount.sides ? state.side : null;
    if (mount.sides) state.side = (state.side + 1) % mount.sides.length;
    operator.firing = true;
    operator.spawnProtectedUntil = 0;
    operator.spawnProtected = false;
    const tracer = weapon.kind === 'hitscan' ? (state.shots - 1) % 3 === 0 : false;
    engine.tickEvents?.push(evVehicleShoot(operator.id, pose.origin, dir, weapon.presentation, {
      vehicleId: vehicle.id, mount: mountId, vehicleWeapon: weapon.fx ?? weapon.key, tracer, side,
      ...(weapon.kind === 'hitscan' && result ? { end: result.end, hit: result.hit } : {}),
    }));
    return true;
  }

  /** Snapshot rows: [yaw, pitch, ammo (-1 unlimited), heat100, reload100 (remaining)]; titans add charge100 (titan-mounts.js). */
  rows(vehicle) {
    if (isTitanType(vehicle.type)) return titanMountRows(vehicle);
    return (vehicle.mounts || []).map(state => {
      if (state.mountId === ARTILLERY_RULES.mount) return [round(state.yaw, 1000), round(state.pitch, 1000), state.ammo, 0, podReload100(state)];
      const weapon = VEHICLE_WEAPONS[state.weapon];
      let reload = 0;
      if (state.reloadT > 0) reload = state.reloadT / mountSeconds(vehicle, state, 'reload');
      else if (state.rearm.length && state.ammo <= 0) reload = state.rearm[0] / mountSeconds(vehicle, state, 'rearm');
      else if (weapon.cooldown >= 1 && state.cooldown > 0) reload = state.cooldown / mountSeconds(vehicle, state, 'cooldown');
      if (state.weapon === 'tankAP' && railHull(vehicle)) reload = (state.railT || 0) / TANK_RAIL.reloadSeconds;
      return [round(state.yaw, 1000), round(state.pitch, 1000), state.ammo,
        state.overheated ? 100 : Math.round(clamp(state.heat, 0, 1) * 100), Math.round(clamp(reload, 0, 1) * 100)];
    });
  }
}
