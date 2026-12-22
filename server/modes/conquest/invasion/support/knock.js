// What the extra calls do to bodies besides damage: machines that are thrown, tolls that stagger them and open their
// weak points, soldiers that are swept off their feet. A thrown unit is a motion of its own ('flung') and is hurt
// where it comes down, credited to the caller.
import { markLaunched } from '../../../../sim/player.js';
import { UNIT_STATE } from '../../../../../shared/invasion/wire.js';
import { groundUnder, hurtUnit, round2 } from './blast.js';

const GRAVITY = 24, MAX_AIR_S = 4;
const TAU = Math.PI * 2;
/** World heading (dx, dz) in 1/256 turns. */
export const dir256 = (dx, dz) => Math.round((((Math.atan2(-dx, -dz) % TAU) + TAU) % TAU) / TAU * 256) & 255;
export const isGiant = def => def.boss === true || def.armor === 'siege';

/**
 * Throw a unit with velocity (vx, vy, vz). It tumbles, stops at walls and takes `damage` on landing.
 * Emits ['sup_fling', n, dir256, ms] for the client's tumble. Returns false for what cannot be thrown.
 */
export function fling(ctx, u, vx, vy, vz, { owner = null, key, damage = 0, staggerMs = 900 } = {}) {
  if (!u.alive || u.def.static || u.motion?.kind === 'crash' || u.motion?.kind === 'flung' || u.data._emp) return false;
  const { engine, api } = ctx, solid = (x, y, z) => engine.solidAt(Math.floor(x), Math.floor(y), Math.floor(z));
  const size = engine.world.dimensions, spin = (vx * 0.6 + vz) > 0 ? 5 : -5;
  let age = 0;
  api.setState(u, UNIT_STATE.JUMP, MAX_AIR_S * 1000);
  ctx.fx('sup_fling', u.n, dir256(vx, vz), Math.round(vy / GRAVITY * 2000));
  u.motion = { kind: 'flung', step(unit, dt) {
    age += dt;
    vy = Math.max(-40, vy - GRAVITY * dt);
    const nx = unit.x + vx * dt, nz = unit.z + vz * dt;
    if (nx > 2 && nz > 2 && nx < size.sx - 2 && nz < size.sz - 2 && !solid(nx, unit.y + 0.9, nz)) { unit.x = nx; unit.z = nz; }
    else { vx *= -0.25; vz *= -0.25; }
    unit.y += vy * dt;
    unit.yaw += spin * dt;
    unit.vx = vx; unit.vy = vy; unit.vz = vz;
    if (vy > 0) return false;
    const floor = groundUnder(api, unit.x, unit.y, unit.z);
    if (unit.y > floor && age < MAX_AIR_S) return false;
    unit.y = floor;
    return true;
  }, onLand(unit) {
    ctx.fx('sup_thud', unit.n, round2(unit.x), round2(unit.y), round2(unit.z));
    if (damage > 0 && hurtUnit(ctx, unit, damage, owner, key, { from: [unit.x - vx, unit.y, unit.z - vz] })) return;
    api.stagger(unit, staggerMs);
  } };
  return true;
}

/** Sweep the living soldiers on foot within `radius` of (x, y, z) away from it. No damage. Returns who flew. */
export function sweepSoldiers(ctx, x, y, z, radius, speed, up) {
  const out = [];
  for (const p of ctx.engine.entities.values()) {
    if (p.state !== 'alive' || p.vehicleId || Math.abs(p.y - y) > 4) continue;
    const dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz);
    if (d > radius) continue;
    throwBody(p, d > 0.05 ? dx / d : 1, d > 0.05 ? dz / d : 0, speed, up);
    out.push(p);
  }
  return out;
}

export function throwBody(p, dx, dz, speed, up) {
  markLaunched(p);
  p.vx += dx * speed; p.vz += dz * speed; p.vy = Math.max(p.vy, 0) + up;
}

/** True while a toll keeps the unit's weak points open (units/system.js asks). */
export const isBared = (u, now) => u.data._baredUntil > now;

/**
 * One toll at (x, y, z): staggers what stands around and opens its weak points for `rule.openMs`.
 * fx: ['sup_toll', serial, x, y, z, radius, openMs, impact 0|1, [unit numbers]].
 */
export function toll(ctx, call, x, y, z, rule, impact = false) {
  const now = ctx.engine.now, bared = [];
  for (const u of ctx.units.grid.query(x, z, rule.radius, [])) {
    if (!u.alive || Math.abs(u.y - y) > rule.radius) continue;
    const near = 1 - 0.45 * Math.min(1, Math.hypot(u.x - x, u.z - z) / rule.radius);
    const ms = u.def.static ? 0 : isGiant(u.def) ? rule.bossMs : rule.staggerMs * near;
    if (ms > 0 && u.motion?.kind !== 'flung') ctx.api.stagger(u, ms);
    if (!u.def.zones.some(zone => zone.weak)) continue;
    u.data._baredUntil = Math.max(u.data._baredUntil ?? 0, now + rule.openMs);
    bared.push(u.n);
  }
  ctx.fx('sup_toll', call.serial, round2(x), round2(y), round2(z), rule.radius, rule.openMs, impact ? 1 : 0, bared);
  return bared.length;
}
