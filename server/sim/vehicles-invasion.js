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
import { VEHICLE_LIFECYCLE, vehicleDef, vehicleDirection, vehicleMaxHp } from '../../shared/vehicle-defs.js';
import { evHit, hitFrom } from '../protocol/events.js';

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
