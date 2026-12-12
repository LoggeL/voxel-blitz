import { chaosLevel } from '../shared/chaos.js';
import { QUARRY_RULES, canQuarryBlock, quarryProfile, quarryRange } from '../shared/quarry-rules.js';
import { raycastVoxels } from '../shared/raycast.js';

// Leave a small margin at the end of a pressure ring's flight for a retreating target.
const pulse = quarryProfile();
export const QUARRY_TAP_RANGE = pulse.speed * pulse.lifetimeMs / 1000 * 0.96;
const PROBES = [[0, 0.85], [-1, 0.8], [1, 0.8], [-1.4, 0], [1.4, 0], [0, 1.4]];
const GRAB_GRACE_MS = 140;
const TURN_BACK_MS = 550;

/**
 * Check the cover just below and to either side of the visible contact. Only
 * aim at the first face along a short ray. Don't excavate flat paths, smooth
 * terrain or the block the bot is standing on. The server still decides which
 * block (if any) the actual crosshair catches once the jaws spin up.
 */
function findCover(game, p, eye, target, level) {
  const dx = target[0] - eye[0], dz = target[2] - eye[2], flat = Math.hypot(dx, dz);
  if (flat < 6 || flat > QUARRY_TAP_RANGE) return null;
  const reach = Math.min(quarryRange(level), flat - 0.55);
  const x = dx / flat, z = dz / flat;
  const dy = (target[1] - eye[1]) * reach / flat;
  for (const [side, below] of PROBES) {
    const dir = [x * reach - z * side, dy - below, z * reach + x * side];
    const hit = raycastVoxels(game.solidAt, ...eye, ...dir, reach);
    if (!hit || hit.ground || hit.t < 2.5 || hit.y <= 0 || hit.y + 1 <= p.y + 0.15) continue;
    const type = game.world.getBlock(hit.x, hit.y, hit.z);
    if (!canQuarryBlock(type) || !canQuarryBlock(hit.mat ?? type)) continue;
    // A shaped block's centre may be a hole. Keep the point on the visible part.
    const point = hit.sub ? eye.map((v, i) => v + dir[i] * hit.t / Math.hypot(...dir))
      : [hit.x + 0.5, hit.y + 0.5, hit.z + 0.5];
    if (!game.projectiles.smoke?.blocksSight(eye, point, game.now)) return { point, x: hit.x, y: hit.y, z: hit.z };
  }
  return null;
}

/**
 * Stick with one patch through the wind-up, even when strafing. After a
 * successful pluck or a missed grab, turn back to the contact. No cover,
 * no ammunition or a close fight means no wind-up. A failed search is cheap
 * and throttled, and a successful one is followed by quick pressure taps.
 */
export function quarryPlan(game, br, p, eye, now) {
  const level = chaosLevel(p, 'quarry');
  const profile = quarryProfile(p.quarryBlock, level);
  const seek = !p.quarryBlock && br.noticeProgress >= 1 && p.mag[p.weapon] > 0
    && !p.reloading && !p.vault && p.chargeT < QUARRY_RULES.chargeMs + GRAB_GRACE_MS;
  const source = br.quarrySource;
  if (source) {
    if (!seek || source.id !== br.enemyId || now >= source.until) br.quarrySource = null;
    else {
      // The cover can disappear in the wind-up. Don't keep aiming into the
      // resulting hole and excavate the next surface behind it.
      const dir = source.point.map((v, i) => v - eye[i]);
      const hit = raycastVoxels(game.solidAt, ...eye, ...dir, quarryRange(level));
      if (!hit || hit.x !== source.x || hit.y !== source.y || hit.z !== source.z
          || game.projectiles.smoke?.blocksSight(eye, source.point, now)) br.quarrySource = null;
    }
  }
  if (seek && !br.quarrySource && !p.charging && p.deployT <= 0 && p.cooldown <= 0
      && now >= br.pauseUntil && now >= br.quarrySearchAt) {
    const patch = findCover(game, p, eye, br.sighting.aimPoint, level);
    if (patch) br.quarrySource = { ...patch, id: br.enemyId, until: now + QUARRY_RULES.chargeMs + TURN_BACK_MS };
    br.quarrySearchAt = now + (patch ? 1900 - br.skill * 600 : 400);
  }
  const cover = br.quarrySource?.point;
  // Start the reaction beat on the actual grab, which can arrive several
  // ticks after full charge. Let the extraction finish as the aim turns back.
  if (!p.quarryBlock) br.quarryReadyAt = 0;
  else if (!br.quarryReadyAt) br.quarryReadyAt = now + 190 + (1 - br.skill) * 100;
  const ready = now >= br.quarryReadyAt;
  // A loaded last cell has already left the pack. Keep holding until the
  // eased aim catches up, but never let a blocked shot auto-fire at timeout.
  const realigning = p.charging && br.noticeProgress >= 1
    && p.chargeT < QUARRY_RULES.chargeMs + GRAB_GRACE_MS + TURN_BACK_MS;
  return { profile, cover, ready, realigning };
}
