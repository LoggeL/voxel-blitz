/**
 * Invasion branches of the vehicle system (server/sim/vehicles.js): contact
 * between ground hulls and Iron Choir units, and the pad states of the motor
 * pool (server/modes/conquest/invasion/vehicles.js).
 *
 * Small units (light and medium plating) are run over: the unit takes a
 * collision hit, the hull keeps driving. Big units (heavy and siege plating)
 * are rammed: both take damage, the hull bounces off and cannot drive
 * through them.
 */
import { combatDamage } from '../../shared/combat-balance.js';
import { rayPlayerHitboxes } from '../../shared/player-hitboxes.js';
import { raycastVoxels } from '../../shared/raycast.js';
import { VEHICLE_LIFECYCLE, VEHICLE_WEAPONS, mountPose, vehicleDef, vehicleDirection, vehicleLocalPoint, vehicleMaxHp } from '../../shared/vehicle-defs.js';
import { evHit, evVehicleShoot, hitFrom } from '../protocol/events.js';
import { nearestVictim } from './combat.js';

export const UNIT_CONTACT_RULES = Object.freeze({
  /** One blow per hull and unit in this time. */
  pairSeconds: 0.7,
  margin: 0.2,
  /** How hard each hull hits; the heavier one also takes less from a ram. */
  mass: Object.freeze({ jeep: 1, jeep_at: 1.05, artillery: 1.5, aa: 1.8, tank: 2.2 }),
  /** Run over: damage before the unit's armour factor, at `minSpeed` and per m/s above it. */
  crush: Object.freeze({ minSpeed: 4, base: 70, perSpeed: 24, mediumSlow: 0.9, mediumDent: 14 }),
  /** Ram: share of the hull's max hp lost between `safeSpeed` and `fullSpeed` of closing speed. */
  ram: Object.freeze({ safeSpeed: 3, fullSpeed: 21, maxShare: 0.6, heavy: 0.75, siege: 1, unitPerSpeed: 90, bounce: 0.25 }),
});

export const isBigUnit = def => def.armor === 'heavy' || def.armor === 'siege';

const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));

function scaleSpeed(v, factor) {
  v.speed *= factor;
  if (Number.isFinite(v.leftTrackSpeed)) v.leftTrackSpeed *= factor;
  if (Number.isFinite(v.rightTrackSpeed)) v.rightTrackSpeed *= factor;
}

function strikeUnit(system, v, u, driver, amount) {
  const engine = system.engine, body = u.body, damage = combatDamage(Math.round(amount));
  const point = [u.x, u.y + Math.min(1.2, u.def.height * 0.5), u.z];
  body.markHit(null, null, 'collision');
  const lethal = body.takeDamage(damage, false, driver, 'vehicle');
  if (driver) {
    const event = evHit(driver.id, u.id, damage, false, point, body.lastDamage);
    event.from = hitFrom(v.x, v.z);
    engine.tickEvents?.push(event);
  }
  if (lethal) engine.killPlayer?.(body, driver, 'vehicle', false);
  return lethal;
}

function crush(system, v, u, driver, speed, ready) {
  const rules = UNIT_CONTACT_RULES.crush, pace = Math.abs(speed);
  if (!driver || pace < rules.minSpeed || !ready()) return;
  strikeUnit(system, v, u, driver, (rules.base + rules.perSpeed * (pace - rules.minSpeed)) * (UNIT_CONTACT_RULES.mass[v.type] ?? 1));
  if (u.def.armor !== 'medium') return;
  scaleSpeed(v, rules.mediumSlow);
  if (vehicleDef(v).armor !== 'heavy') system.damage(v.id, rules.mediumDent, u.body, { cls: 'collision' });
}

function ram(system, v, u, driver, contact, ready) {
  const rules = UNIT_CONTACT_RULES.ram, mass = UNIT_CONTACT_RULES.mass[v.type] ?? 1, speed = v.speed;
  const closing = speed * contact.along / contact.distance;
  if (!(closing > 0.05)) return;
  // The hull never drives into a big body: back out of the overlap and stop (or bounce).
  const back = -Math.sign(contact.along) * Math.min(0.6, contact.depth);
  const x = v.x + contact.fx * back, z = v.z + contact.fz * back;
  if (system.clearHull(v, x, v.y, z)) { v.x = x; v.z = z; }
  scaleSpeed(v, closing > rules.safeSpeed ? -rules.bounce : 0);
  if (closing <= rules.safeSpeed || !ready()) return;
  if (driver) strikeUnit(system, v, u, driver, closing * rules.unitPerSpeed * mass);
  const share = clamp((closing - rules.safeSpeed) / (rules.fullSpeed - rules.safeSpeed), 0, rules.maxShare) * rules[u.def.armor] / Math.sqrt(mass);
  system.damage(v.id, vehicleMaxHp(v) * share, u.body,
    { cls: 'collision', impactVelocity: { vx: contact.fx * speed, vy: 0, vz: contact.fz * speed } });
}

/** After the hulls moved: every moving ground hull against the units it overlaps. */
export function stepUnitContacts(system) {
  const choir = system.engine.mode?.policy?.choir;
  if (!choir?.aliveCount || !choir.grid) return;
  const clock = system.contactClock, seen = system.unitContacts ??= new Map();
  if (seen.size > 256) for (const [key, at] of seen) if (!(clock - at < UNIT_CONTACT_RULES.pairSeconds)) seen.delete(key);
  const near = [];
  for (const v of system.vehicles.values()) {
    if (!(v.hp > 0) || v.padInactive || !(Math.abs(v.speed) > 0.2)) continue;
    const def = vehicleDef(v);
    if (def.handling !== 'wheeled' && def.handling !== 'tracked') continue;
    let driver = system.momentumDriver(v);
    if (driver?.state !== 'alive') driver = null;
    const { halfWidth, halfLength } = def.collider, dir = vehicleDirection(v.yaw), fx = dir[0], fz = dir[2];
    near.length = 0;
    for (const u of choir.grid.query(v.x, v.z, Math.hypot(halfWidth, halfLength), near)) {
      if (!(v.hp > 0)) break;
      if (!u.alive || u.def.nav === 'air' || u.y > v.y + def.height || u.y + u.def.height < v.y) continue;
      const dx = u.x - v.x, dz = u.z - v.z, r = u.def.radius + UNIT_CONTACT_RULES.margin;
      const along = dx * fx + dz * fz, across = -dx * fz + dz * fx;
      if (Math.abs(along) > halfLength + r || Math.abs(across) > halfWidth + r || along * v.speed <= 0) continue;
      const key = `${v.id}|${u.id}`;
      const ready = () => {
        if (clock - (seen.get(key) ?? -Infinity) < UNIT_CONTACT_RULES.pairSeconds) return false;
        seen.set(key, clock);
        return true;
      };
      if (isBigUnit(u.def)) ram(system, v, u, driver,
        { fx, fz, along, distance: Math.max(1e-3, Math.hypot(dx, dz)), depth: halfLength + r - Math.abs(along) }, ready);
      else crush(system, v, u, driver, v.speed, ready);
    }
  }
}

// ---- tank recovery ----------------------------------------------------------

/**
 * A tracked hull wedged in a blast crater (radius 5 and up: the rim is a wall to its tracks) is hauled out onto
 * the first standing ground ahead once the driver has held the throttle for `seconds` without progress.
 * Only inside a pit (the rim stands `rim` above the hull on `sides` of 8 points `ring` m out), so a wall is no shortcut.
 */
export const PIT_RULES = Object.freeze({ seconds: 1.5, throttle: 0.5, progress: 0.1, ring: 9, rim: 1.5, sides: 5, reach: Object.freeze([3, 16]) });

export function haulOutOfPit(system, v, controls, previous, dt) {
  const R = PIT_RULES;
  if (vehicleDef(v).handling !== 'tracked' || Math.abs(controls.throttle) < R.throttle || Math.hypot(v.x - previous.x, v.z - previous.z) >= R.progress * dt) { v.pitFor = 0; return false; }
  if ((v.pitFor = (v.pitFor || 0) + dt) < R.seconds) return false;
  v.pitFor = 0;
  let high = 0;
  for (let i = 0; i < 8; i++) {
    const top = system.ground(v.x + Math.cos(i * Math.PI / 4) * R.ring, v.z + Math.sin(i * Math.PI / 4) * R.ring, v.y, 8, 1);
    if (top != null && top >= v.y + R.rim) high++;
  }
  if (high < R.sides) return false;
  const [near, far] = R.reach, dir = vehicleDirection(v.yaw), sign = Math.sign(controls.throttle);
  for (let d = near; d <= far; d++) {
    const x = v.x + dir[0] * d * sign, z = v.z + dir[2] * d * sign, top = system.ground(x, z, v.y, 8, 1);
    if (top == null) continue;
    const floor = system.placement({ ...v, y: top }, x, z);
    if (floor == null || !system.clearHull(v, x, floor, z)) continue;
    Object.assign(v, { x, y: floor, z, speed: 0, leftTrackSpeed: 0, rightTrackSpeed: 0 });
    system.fallSpeeds.delete(v.id);
    return true;
  }
  return false;
}

// ---- gunship crosshair ------------------------------------------------------

/**
 * The pilot's crosshair ray is traced `range` m. The client's sight ray
 * (`input.titanSight` [x, y, z, yaw, pitch]: camera eye and aim) is used within
 * `maxOffset` of the hull and `maxAngle` of the input aim; a point closer than
 * `minConverge` is taken at `fallback` so the guns do not slew into the floor.
 */
export const GUNSHIP_SIGHT = Object.freeze({ range: 400, maxOffset: 30, maxAngle: 0.8, minConverge: 7, fallback: 120 });

/** World point under the pilot's crosshair: the first unit or voxel along his sight. */
export function crosshairPoint(system, v, operator, input) {
  const rules = GUNSHIP_SIGHT, aim = vehicleDirection(input.yaw, Number.isFinite(input.pitch) ? input.pitch : 0);
  const centre = vehicleLocalPoint(v, 0, 1.5, -1);
  let origin = centre, dir = aim, skip = 0;
  const sight = input.titanSight;
  if (Array.isArray(sight) && sight.length === 5 && sight.every(Number.isFinite)) {
    const eye = sight.slice(0, 3), look = vehicleDirection(sight[3], sight[4]);
    const off = [centre[0] - eye[0], centre[1] - eye[1], centre[2] - eye[2]];
    if (Math.hypot(...off) <= rules.maxOffset && look[0] * aim[0] + look[1] * aim[1] + look[2] * aim[2] >= Math.cos(rules.maxAngle)) {
      // From a chase camera the ray starts level with the hull: what lies behind the gunship is not a target.
      origin = eye; dir = look; skip = Math.max(0, off[0] * look[0] + off[1] * look[1] + off[2] * look[2]);
    }
  }
  const start = [origin[0] + dir[0] * skip, origin[1] + dir[1] * skip, origin[2] + dir[2] * skip];
  const ctx = system.combatContext();
  const hit = ctx?.solidAt ? raycastVoxels(ctx.solidAt, ...start, ...dir, rules.range) : null;
  let t = hit ? hit.t : rules.range;
  const victim = operator && ctx?.canDamage ? nearestVictim(operator, start, { x: dir[0], y: dir[1], z: dir[2] }, t, ctx) : null;
  if (victim) t = victim.t;
  else if (t < rules.minConverge) t = rules.fallback;
  return [start[0] + dir[0] * t, start[1] + dir[1] * t, start[2] + dir[2] * t];
}

const crosshairs = new WeakMap();
/** Aim { yaw, pitch } that lays a `converge` mount on its operator's crosshair point (one trace per input and pose). */
export function convergeAim(system, v, operator, input, mount) {
  let memo = crosshairs.get(v);
  if (!memo || memo.input !== input || memo.x !== v.x || memo.y !== v.y || memo.z !== v.z || memo.hullYaw !== v.yaw) {
    memo = { input, x: v.x, y: v.y, z: v.z, hullYaw: v.yaw, point: crosshairPoint(system, v, operator, input) };
    crosshairs.set(v, memo);
  }
  const base = vehicleLocalPoint(v, ...mount.pivot), p = memo.point;
  const dx = p[0] - base[0], dy = p[1] - base[1], dz = p[2] - base[2];
  return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
}

// ---- railguns ---------------------------------------------------------------

/**
 * An Invasion tank's AP slot is a railgun: an instant beam that goes through
 * `pierce` units in a line, each one taking `falloff` of the last. It charges
 * for `reloadSeconds` on its own timer; the breech is free for HE after `breechSeconds`.
 */
export const TANK_RAIL = Object.freeze({ weapon: 'tankRail', reloadSeconds: 6, breechSeconds: 1,
  damage: 2200, cls: 'at', range: 260, pierce: 6, falloff: 0.8, radius: 0.35 });

/** Whether a hull's AP slot fires the railgun (spawn rows of the Invasion motor pool). */
export const railHull = v => v.type === 'tank' && v.spawn?.rail === true;

/**
 * One rail shot from `origin` along the unit vector `dir`: it stops at terrain
 * and goes through up to `spec.pierce` hostile units. Returns { end, struck }
 * and puts `['rail_beam', ox, oy, oz, ex, ey, ez, source]` on the fx stream
 * (source: 0 for a hull, else the emplacement's structure id).
 * A gun without an operator passes `credit` (who gets the kills, may be null),
 * its own `solid` test, the drawn muzzle `from` and `onSurvive(body)`.
 */
export function railStrike(engine, ctx, owner, origin, dir, spec, source, { credit = owner, solid = ctx.solidAt, from = origin, onSurvive = null } = {}) {
  const wall = solid ? raycastVoxels(solid, ...origin, ...dir, spec.range) : null;
  const reach = wall ? wall.t : spec.range;
  const d = { x: dir[0], y: dir[1], z: dir[2] };
  const at = t => [origin[0] + dir[0] * t, origin[1] + dir[1] * t, origin[2] + dir[2] * t];
  const line = [];
  for (const body of (ctx.targets || ctx.entities).values()) {
    if (!body.unitBody || body.state !== 'alive' || !ctx.canDamage(owner, body)) continue;
    const hit = rayPlayerHitboxes(origin, d, body, reach, { radius: spec.radius, preferCore: true });
    if (hit) line.push({ body, t: hit.t, zone: hit.zone });
  }
  line.sort((a, b) => a.t - b.t);
  let damage = spec.damage, struck = 0;
  for (const { body, t, zone } of line.slice(0, spec.pierce)) {
    const point = at(t), amount = Math.round(damage);
    body.markHit(zone, point, spec.cls);
    const lethal = body.takeDamage(amount, false, credit, spec.weapon);
    if (credit) ctx.pushEvent(Object.assign(evHit(credit.id, body.id, amount, false, point, body.lastDamage), { from: hitFrom(origin[0], origin[2]) }));
    if (lethal) ctx.killPlayer(body, credit, spec.weapon, false);
    else onSurvive?.(body);
    damage *= spec.falloff;
    struck++;
  }
  const end = at(struck === spec.pierce ? line[struck - 1].t : reach);
  const fx = engine.mode?.policy?.fx;
  fx?.push(['rail_beam', ...from.map(n => Math.round(n * 10) / 10), ...end.map(n => Math.round(n * 10) / 10), source]);
  return { end, struck };
}

/** VehicleMounts.fire for the AP slot of a rail hull. */
export function fireTankRail(mounts, v, seat, operator, mountId, state) {
  if (state.weapon !== 'tankAP' || state.cooldown > 1e-9 || state.railT > 0) return false;
  const pose = mountPose(v, seat.id, mountId);
  if (!pose || mounts.obstructed(pose)) return false;
  const engine = mounts.engine;
  railStrike(engine, mounts.system.combatContext(), operator, pose.origin, pose.dir, TANK_RAIL, 0);
  state.railT = TANK_RAIL.reloadSeconds;
  state.cooldown = TANK_RAIL.breechSeconds;
  state.shots++;
  operator.firing = true;
  operator.spawnProtectedUntil = 0;
  operator.spawnProtected = false;
  engine.tickEvents?.push(evVehicleShoot(operator.id, pose.origin, pose.dir, VEHICLE_WEAPONS.tankAP.presentation,
    { vehicleId: v.id, mount: mountId, vehicleWeapon: 'tankAP' }));
  return true;
}

// ---- motor pool pads --------------------------------------------------------

/** Whether a hull's pad serves it. A pad that stops serving keeps its live hull until it is lost or retired. */
export function setPadServing(system, vehicleId, serving) {
  const v = system.vehicles.get(String(vehicleId));
  if (!v) return false;
  v.padHeld = !serving;
  if (serving && v.padInactive) {
    const team = system.padTeam(v);
    if (team != null) Object.assign(v, { padInactive: false, respawnIn: 0, wreckAge: Infinity, team });
  }
  return true;
}

/** Take a crewless live hull off the field without a blast; its pad brings it back once it serves. */
export function retireHull(system, vehicleId) {
  const v = system.vehicles.get(String(vehicleId));
  if (!v || !(v.hp > 0) || system.crew(v).length) return false;
  Object.assign(v, { hp: 0, padInactive: true, wreckAge: Infinity, respawnIn: 0, engineOn: false, speed: 0,
    occupantId: null, disabled: false, burning: false, disabledBy: null });
  system.locks?.breakLocks?.(v);
  return true;
}

/** Whether a hull still stands at its pad. */
export function hullAtPad(system, v) {
  const pad = system.padPosition(v, v.team);
  return Math.hypot(v.x - pad.x, v.z - pad.z) <= VEHICLE_LIFECYCLE.padSwitchDistance;
}
