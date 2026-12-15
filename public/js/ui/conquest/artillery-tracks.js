/** Own rocket truck shots. A launch predicts a landing, only an explosion confirms one. */
import { VEHICLE_WEAPONS } from '../../../../shared/vehicle-defs.js';
import { ballisticImpact } from './projection.js';

const cluster = VEHICLE_WEAPONS.artyCluster.cluster;
const weapons = new Set(['artyRocket', 'artyCluster', cluster.weapon]);
const IMPACT_MS = 1400;
const GRACE_MS = 500;
const MAX_TRACKS = 64;
const MAX_SPEED = 400; // ProjectileSystem.launchVehicleProjectile velocity cap.
const validId = id => (typeof id === 'string' && id.length > 0) || Number.isFinite(id);
const vector = a => Array.isArray(a) && a.length === 3 && Number.isFinite(a[0]) && Number.isFinite(a[1]) && Number.isFinite(a[2]);

/** The children use their own gravity after the carrier opens (server/sim/cluster-fuse.js). */
export function clusterFallSeconds(height = cluster.height) {
  const gravity = VEHICLE_WEAPONS[cluster.weapon].gravity;
  return (Math.sqrt(cluster.sink ** 2 + 2 * gravity * height) - cluster.sink) / gravity;
}

/** Replace the last part of the predicted carrier flight with the time its children spend falling. */
export function clusterImpactSeconds(time, vy, gravity) {
  const descent = gravity * time - vy;
  const atBurst = descent ** 2 - 2 * gravity * cluster.height;
  if (!(gravity > 0) || descent <= 0 || atBurst < 0) return time;
  return time - (descent - Math.sqrt(atBurst)) / gravity + clusterFallSeconds();
}

function forecast(ev, gravity, lifetime, raycast) {
  const speed = Math.hypot(...ev.v);
  if (!(speed > 0 && speed <= MAX_SPEED && Number.isFinite(gravity) && gravity > 0)) return null;
  const hit = ballisticImpact(ev.o, ev.v.map(v => v / speed), speed, gravity, raycast, { maxSeconds: lifetime, step: 0.1 });
  // With no picker, use the same level-ground estimate as the sight.
  const time = hit?.time ?? Math.min(lifetime, 2 * ev.v[1] / gravity);
  const [x, y, z] = hit?.point ?? [ev.o[0] + ev.v[0] * time, ev.o[1], ev.o[2] + ev.v[2] * time];
  if (!(time >= 0) || ![x, y, z].every(Number.isFinite)) return null;
  const seconds = ev.vehicleWeapon === 'artyCluster' ? clusterImpactSeconds(time, ev.v[1], gravity) : time;
  return { x, y, z, seconds };
}

/** Event and sample times share a monotonic millisecond clock. */
export class ArtilleryTracks {
  constructor() { this.shots = new Map(); }
  clear() { this.shots.clear(); this.owner = null; }

  _expire(nowMs) {
    for (const [pid, shot] of this.shots) if (nowMs > shot.until) this.shots.delete(pid);
  }

  handleEvent(ev, selfId, nowMs, raycast = null) {
    if (!weapons.has(ev?.vehicleWeapon) || !validId(selfId) || !validId(ev.id) || String(ev.id) !== String(selfId)
      || !validId(ev.pid) || !Number.isFinite(nowMs)) return;
    if (this.owner !== String(selfId)) { this.clear(); this.owner = String(selfId); }
    this._expire(nowMs);
    const pid = String(ev.pid), weapon = ev.vehicleWeapon;
    if (ev.kind === 'projectileLaunch') {
      if (this.shots.has(pid) || !validId(ev.vehicleId) || !vector(ev.o) || !vector(ev.v)) return;
      const def = VEHICLE_WEAPONS[weapon], vehicleId = String(ev.vehicleId);
      const fuse = ev.fuse ?? def.lifetimeMs;
      if (!Number.isFinite(fuse) || fuse <= 0) return;
      const lifeMs = Math.min(fuse, def.lifetimeMs);
      const shot = { pid, weapon, vehicleId, start: nowMs, until: nowMs + lifeMs + GRACE_MS };
      if (weapon === cluster.weapon) {
        // The server emits the children immediately after the burst, with the same rounded origin.
        // Keep a single flight marker for the group and skip fourteen more terrain casts.
        for (const parent of this.shots.values()) {
          if (parent.vehicleId === vehicleId && parent.burst?.every((n, i) => n === ev.o[i])) {
            shot.group = parent;
            shot.vx = ev.v[0]; shot.vz = ev.v[2];
            break;
          }
        }
      } else {
        const hit = forecast(ev, ev.g ?? def.gravity, lifeMs / 1000, raycast);
        if (!hit) return;
        const from = { x: ev.o[0], z: ev.o[2] };
        Object.assign(shot, { from, x: hit.x, y: hit.y, z: hit.z, eta: nowMs + hit.seconds * 1000 });
      }
      if (this.shots.size >= MAX_TRACKS) this.shots.delete(this.shots.keys().next().value);
      this.shots.set(pid, shot);
      return;
    }

    const shot = this.shots.get(pid);
    if (ev.kind !== 'projectileExplode' || shot?.weapon !== weapon || shot.hitAt != null || shot.burst
      || nowMs < shot.start || !Number.isFinite(ev.x) || !Number.isFinite(ev.z)) return;
    if (ev.burst === 1) {
      if (weapon !== 'artyCluster' || !Number.isFinite(ev.y)) return;
      shot.burst = [ev.x, ev.y, ev.z];
      const height = ev.y - shot.y;
      shot.eta = nowMs + clusterFallSeconds(height > 0 && height < cluster.height ? height : cluster.height) * 1000;
      return;
    }
    if (shot.group) {
      // Retire the shared countdown on the first landing. Later pieces can
      // still be in the air over uneven terrain. Keep the impact total
      // separate from the fading map pulses so it never counts backwards.
      this.shots.delete(shot.group.pid);
      shot.group.landed = (shot.group.landed ?? 0) + 1;
    }
    Object.assign(shot, { x: ev.x, z: ev.z, hitAt: nowMs, until: nowMs + IMPACT_MS });
  }

  sample(vehicleId, nowMs) {
    const flights = [], impacts = [], pieces = [];
    let landed = 0;
    if (!validId(vehicleId) || !Number.isFinite(nowMs)) return { flights, impacts };
    this._expire(nowMs);
    for (const shot of this.shots.values()) {
      if (shot.vehicleId !== String(vehicleId) || shot.start > nowMs) continue;
      const { pid, weapon, x, z, hitAt, eta, start } = shot;
      const small = weapon === cluster.weapon;
      if (hitAt != null) {
        if (nowMs >= hitAt) {
          impacts.push({ pid, weapon, x, z, small, age: (nowMs - hitAt) / 1000 });
          if (shot.group) landed = shot.group.landed;
        }
      } else if (small && shot.group) {
        const group = shot.group;
        if (nowMs <= group.eta + GRACE_MS) {
          if (group.landed) landed = group.landed;
          const age = (nowMs - start) / 1000;
          pieces.push({ x: group.burst[0] + age * shot.vx, z: group.burst[2] + age * shot.vz });
        }
      } else if (!small && nowMs <= eta + GRACE_MS) {
        flights.push({ pid, weapon, from: shot.from, x, z, remaining: Math.max(0, eta - nowMs) / 1000,
          progress: eta <= nowMs ? 1 : (nowMs - start) / (eta - start) });
      }
    }
    flights.sort((a, b) => a.remaining - b.remaining);
    impacts.sort((a, b) => a.age - b.age);
    const sample = { flights, impacts };
    if (pieces.length) sample.pieces = pieces;
    if (landed) sample.landed = landed;
    return sample;
  }
}
