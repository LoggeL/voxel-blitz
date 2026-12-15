/** Launcher overlay on the ordinary Conquest map. A pick changes the operator's aim only. */
import { ARTILLERY_RULES as rules, artilleryFlatImpact, artilleryTargetRefusal } from '../../../../shared/artillery-rules.js';
import { mortarAim, mortarRangeEnvelope } from '../../../../shared/mortar-rules.js';
import { clampMountAim, mountPose, VEHICLE_DEFS } from '../../../../shared/vehicle-defs.js';

const pod = VEHICLE_DEFS.artillery.mounts.pod;
const envelope = mortarRangeEnvelope(rules);
const AMBER = '#ffd166', CYAN = '#68eafa', RED = '#ff7465';
const refusalText = { near: 'TOO CLOSE', far: 'OUT OF RANGE', hq: 'HQ PROTECTED', slope: 'MOVE TO LEVEL GROUND', outside: 'OUTSIDE MAP' };
const circle = (ctx, x, z, r) => { ctx.beginPath(); ctx.arc(x, z, r, 0, Math.PI * 2); };

/** Use the surface of the actual voxel column, including roofs and collapsed structures. */
export function launcherMapAim(row, x, z, { meta, size, raycast } = {}) {
  if (!row || row.type !== rules.type || !Number.isFinite(x) || !Number.isFinite(z)
    || x < 0 || z < 0 || x >= size?.x || z >= size?.z) return { reason: 'outside' };
  const range = Math.round(Math.hypot(x - row.x, z - row.z));
  const result = { x, z, range };
  if (artilleryTargetRefusal(meta, x, z)) return { ...result, reason: 'hq' };
  const top = Math.max(row.y + 128, size?.y || 0);
  const surface = raycast?.({ x, y: top, z }, { x: 0, y: -1, z: 0 }, top + 1);
  const target = [x, Number.isFinite(surface?.t) ? top - surface.t : row.y, z];
  const aim = mortarAim(row, pod, target, rules);
  if (!Number.isFinite(aim?.pitch)) return { ...result, reason: aim?.reason || 'far' };
  if (Math.abs(clampMountAim(row, rules.mount, aim.yaw, aim.pitch).pitch - aim.pitch) > 0.001) {
    return { ...result, reason: 'slope' };
  }
  // The server also checks the level-ground projection from the raised pod on this hull.
  const mounts = [];
  mounts[pod.index] = [aim.yaw, aim.pitch];
  const pose = mountPose({ ...row, mounts }, rules.seat, rules.mount);
  const reason = artilleryTargetRefusal(meta, ...artilleryFlatImpact(pose.origin, aim.yaw, aim.pitch));
  return { ...result, target, aim, reason };
}

/** Incoming marks stay at their own predicted points. Pulses use explosion events only. */
export function paintRocketTracks(ctx, tracks, place, unit) {
  if (!tracks?.flights.length && !tracks?.impacts.length && !tracks?.pieces) return;
  ctx.save();
  ctx.lineWidth = 1.8 * unit;
  ctx.strokeStyle = CYAN;
  ctx.shadowColor = '#00151d'; ctx.shadowBlur = 3;
  for (const flight of tracks.flights) {
    if (flight.weapon === 'artyCluster' && tracks.pieces) continue;
    const { x, y } = place(flight);
    const start = place(flight.from);
    // One moving pip per launch, even when the predicted landing rings coincide.
    // Progress starts where the shot left the truck, even if it has driven off.
    const u = flight.progress;
    ctx.globalAlpha = 0.95;
    ctx.fillStyle = CYAN;
    circle(ctx, start.x + (x - start.x) * u, start.y + (y - start.y) * u, 2.5 * unit); ctx.fill();
    ctx.globalAlpha = 0.7;
    circle(ctx, x, y, (6 + 5 * (1 - u)) * unit); ctx.stroke();
  }
  if (tracks.pieces) {
    ctx.globalAlpha = 1;
    ctx.fillStyle = CYAN;
    for (const piece of tracks.pieces) {
      const { x, y } = place(piece);
      circle(ctx, x, y, 1.65 * unit); ctx.fill();
    }
  }
  for (const hit of tracks.impacts) {
    const { x, y } = place(hit);
    const progress = hit.age / 1.4;
    ctx.globalAlpha = Math.max(0, 1 - progress);
    ctx.strokeStyle = '#ffba58'; ctx.fillStyle = '#fff5c3';
    circle(ctx, x, y, (hit.small ? 1.5 : 2.5) * unit); ctx.fill();
    circle(ctx, x, y, (2 + 13 * progress) * unit * (hit.small ? 0.5 : 1)); ctx.stroke();
  }
  ctx.restore();
}

export class LauncherMap {
  constructor(onAim, raycast) {
    this.onAim = onAim;
    this.raycast = raycast;
    this.reset();
  }

  reset() { this.squad = false; this.hover = null; }
  get active() { return !!this.row && !this.squad; }

  sync(seated, cq) {
    const row = seated?.row?.type === rules.type && seated.seat?.id === rules.seat ? seated.row : null;
    if (this.row?.id !== row?.id) this.reset();
    this.row = row;
    this.meta = cq?.meta;
    this.size = cq?.size;
  }

  hint() {
    if (this.hover?.reason) return refusalText[this.hover.reason];
    return 'PICK A POINT TO AIM' + (this.hover ? ' · ' + this.hover.range + ' M' : '');
  }

  hoverAt(x, z) {
    this.hover = this.active && Number.isFinite(x) ? launcherMapAim(this.row, x, z, this) : null;
  }

  pick(x, z) {
    if (!this.active) return false;
    this.hoverAt(x, z);
    if (this.hover?.aim && !this.hover.reason) this.onAim(this.hover.target, this.hover.aim);
    // Even a refused point belongs to the launcher. Never send a squad order with that click.
    return true;
  }

  paint(ctx, { px }) {
    const { x, z } = this.row;
    const unit = Math.min(3, 1 / px);
    ctx.lineWidth = 1.5 * unit;
    ctx.strokeStyle = '#fff2bdc9'; ctx.setLineDash([6 * unit, 5 * unit]);
    for (const r of [envelope.min, envelope.max]) {
      circle(ctx, x, z, r); ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.strokeStyle = '#ff7465ad'; ctx.fillStyle = '#ca3b302b';
    for (const base of Object.values(this.meta?.bases ?? {})) {
      circle(ctx, base.x, base.z, (base.radius ?? 0) + rules.hqPad); ctx.fill(); ctx.stroke();
    }
    const p = this.hover ?? (this.sight && { x: this.sight.impact[0], z: this.sight.impact[2] });
    if (p && Number.isFinite(p.x)) {
      const r = Math.max(this.sight?.blastRadius || 0, 9 * unit);
      ctx.strokeStyle = p.reason ? RED : AMBER; ctx.lineWidth = 2 * unit;
      ctx.shadowColor = '#080d12'; ctx.shadowBlur = 3;
      ctx.beginPath(); ctx.moveTo(x, z); ctx.lineTo(p.x, p.z); ctx.stroke();
      circle(ctx, p.x, p.z, r); ctx.stroke();
      ctx.beginPath();
      for (const sign of [-1, 1]) {
        ctx.moveTo(p.x + sign * r * 0.55, p.z); ctx.lineTo(p.x + sign * (r + 6 * unit), p.z);
        ctx.moveTo(p.x, p.z + sign * r * 0.55); ctx.lineTo(p.x, p.z + sign * (r + 6 * unit));
      }
      ctx.stroke();
    }
    paintRocketTracks(ctx, this.sight?.tracks, mark => ({ x: mark.x, y: mark.z }), unit);
  }
}
