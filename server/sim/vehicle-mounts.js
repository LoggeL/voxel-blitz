/**
 * Per-seat weapon mounts. Each mount slews toward its seat occupant's aim at
 * its own rates and limits, fires along the barrel (no alignment gate), and
 * routes shells/rockets/missiles to the projectile system and hitscan guns to
 * combat.fireMountedRay. Every accepted shot emits a `shoot` event.
 */
import { VEHICLE_DAMAGE_RULES, VEHICLE_WEAPONS, vehicleDef, mountPose, clampMountAim, seatWeaponList, bombReleaseVelocity } from '../../shared/vehicle-defs.js';
import { TANK_SUBSYSTEMS } from '../../shared/tank-armor.js';
import { raycastVoxels } from '../../shared/raycast.js';
import { solidPoint } from '../../shared/world/ground-field.js';
import { artilleryFlatImpact, artilleryTargetRefusal } from '../../shared/artillery-rules.js';
import { fireMountedRay } from './combat.js';
import { evVehicleShoot } from '../protocol/events.js';
import { isTitanType } from '../../shared/titan-contract.js';
import { stepTitanMounts, fireTitanMount, titanMountRows, selectTitanWeapon } from './titanfall/titan-mounts.js';
import { mountMagazine, mountSeconds, upgradedHitscan } from './vehicle-upgrades.js';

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
      // Swapping the store of a magazine mount (the rocket truck's pod): the pod is empty until the new store's full reload is done.
      if (VEHICLE_WEAPONS[weapon].swapReload) { state.ammo = 0; state.rearm.length = 0; state.reloadT = mountSeconds(vehicle, state, 'reload'); }
    }
    return true;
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
        const desired = input && Number.isFinite(input.yaw) ? { yaw: input.yaw, pitch: finite(input.pitch) } : { yaw: state.yaw, pitch: state.pitch };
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
      const trigger = !!(operator && input?.wantFire && this.system.canOperate(operator));
      for (const mountId of seat.mounts) { const state = this.state(vehicle, mountId); if (state) state.held = trigger; }
      if (!trigger) continue;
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
    if (state.overheated) {
      state.overheatT = Math.max(0, state.overheatT - dt);
      if (state.overheatT === 0) { state.overheated = false; state.heat = 0; }
    } else if (weapon.heatPerShot) state.heat = Math.max(0, state.heat - weapon.coolPerSecond * dt);
    if (state.reloadT > 0) {
      state.reloadT = Math.max(0, state.reloadT - dt);
      if (state.reloadT === 0 && Number.isFinite(weapon.magazine)) state.ammo = magazine;
    }
    if (state.rearm.length) {
      for (let i = 0; i < state.rearm.length; i++) state.rearm[i] -= dt;
      while (state.rearm.length && state.rearm[0] <= 0) { state.rearm.shift(); state.ammo = Math.min(magazine, state.ammo + 1); }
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
      // A sight-guided missile rides its gunner's sight: the mount's `sight` mount (the heli's chin gimbal), else the launcher.
      const beam = weapon.beam ? { seatId: seat.id, mountId: mount.sight ?? mountId } : null;
      // A scattering tube (the Support mortar's `spreadDeg`) throws each round a little off the bore.
      if (weapon.spreadDeg > 0) dir = spreadDirection(pose.dir, weapon.spreadDeg, state);
      result = engine.projectiles?.launchVehicleProjectile?.(operator,
        { weapon: weapon.key, origin: pose.origin, dir, vehicleId: vehicle.id, targetId, beam }, this.system.projectileContext());
      if (!result) return false;
    }
    state.shots++;
    // Hull upgrades scale the mount's timers (an autoloader, a quick TOW reload, a quick rearm).
    state.cooldown = mountSeconds(vehicle, state, 'cooldown') + Math.min(0, state.cooldown);
    if (weapon.heatPerShot) {
      state.heat = Math.min(1, state.heat + weapon.heatPerShot);
      if (state.heat >= 1) { state.overheated = true; state.overheatT = weapon.overheatSeconds; }
    }
    if (Number.isFinite(weapon.magazine)) {
      state.ammo--;
      if (weapon.rearmSeconds) state.rearm.push(mountSeconds(vehicle, state, 'rearm'));
      else if (state.ammo <= 0 && weapon.reloadSeconds) state.reloadT = mountSeconds(vehicle, state, 'reload');
    }
    const side = mount.sides ? state.side : null;
    if (mount.sides) state.side = (state.side + 1) % mount.sides.length;
    operator.firing = true;
    operator.spawnProtectedUntil = 0;
    operator.spawnProtected = false;
    const tracer = weapon.kind === 'hitscan' ? (state.shots - 1) % 3 === 0 : false;
    engine.tickEvents?.push(evVehicleShoot(operator.id, pose.origin, dir, weapon.presentation, {
      vehicleId: vehicle.id, mount: mountId, vehicleWeapon: weapon.key, tracer, side,
      ...(weapon.kind === 'hitscan' && result ? { end: result.end, hit: result.hit } : {}),
    }));
    return true;
  }

  /** Snapshot rows: [yaw, pitch, ammo (-1 unlimited), heat100, reload100 (remaining)]; titans add charge100 (titan-mounts.js). */
  rows(vehicle) {
    if (isTitanType(vehicle.type)) return titanMountRows(vehicle);
    return (vehicle.mounts || []).map(state => {
      const weapon = VEHICLE_WEAPONS[state.weapon];
      let reload = 0;
      if (state.reloadT > 0) reload = state.reloadT / mountSeconds(vehicle, state, 'reload');
      else if (state.rearm.length && state.ammo <= 0) reload = state.rearm[0] / mountSeconds(vehicle, state, 'rearm');
      else if (weapon.cooldown >= 1 && state.cooldown > 0) reload = state.cooldown / mountSeconds(vehicle, state, 'cooldown');
      return [round(state.yaw, 1000), round(state.pitch, 1000), state.ammo,
        state.overheated ? 100 : Math.round(clamp(state.heat, 0, 1) * 100), Math.round(clamp(reload, 0, 1) * 100)];
    });
  }
}
