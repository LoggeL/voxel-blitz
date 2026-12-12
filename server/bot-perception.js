import { playerCoreHitboxes } from '../shared/player-hitboxes.js';
import { pronePose } from '../shared/player-stance.js';
import { botDifficulty } from '../shared/bot-difficulty.js';
import { raycastVoxels } from '../shared/raycast.js';
import { perceptionAimMul } from './sim/titanfall/perception.js';

const HALF_FOV = 55 * Math.PI / 180;
const TRACK_HALF_FOV = 65 * Math.PI / 180;
const HALF_VERTICAL_FOV = 50 * Math.PI / 180;
const SAMPLE_WEIGHTS = [0.35, 0.2, 0.15, 0.15, 0.15];

const projected = (axis, x, y, z) => Math.abs(axis[0] * x + axis[1] * y + axis[2] * z);
function projectedArea(box, dx, dy, dz) {
  const [x, y, z] = box.half;
  return 4 * (y * z * projected(box.basis[0], dx, dy, dz) + x * z * projected(box.basis[1], dx, dy, dz)
    + x * y * projected(box.basis[2], dx, dy, dz));
}

/**
 * Current visual evidence only. Hidden positions never enter combat memory.
 * `options.sightRange` replaces the difficulty's range (aircraft see farther),
 * and inside `options.omniRange` the field-of-view gate is skipped: a crew that
 * checks all around its hull (tank 360 degree check) still needs line of sight.
 * `options.visionScale` and `options.recognitionScale` (Conquest weather,
 * server/bot-weather.js) scale that range and the detection rate.
 * `options.titanfall` adds the cloak gate (docs/titanfall.md §9): a cloaked pilot
 * is seen only within the reveal range (or while exposed), and such a sighting
 * carries `aimErrorMul` (×3) for the shooter's aim error.
 */
export function observeBotTarget(observer, target, solidAt, smoke, now, tracking = false, difficulty = undefined, options = null) {
  const profile = botDifficulty(difficulty);
  const ox = observer.x, oy = observer.eyeY, oz = observer.z;
  const dx = target.x - ox, dy = target.eyeY - oy, dz = target.z - oz;
  const flat = Math.hypot(dx, dz);
  const distance = Math.hypot(flat, dy);
  // Conquest weather (server/bot-weather.js): fog and storms shorten the sight and slow recognition.
  const maxRange = (options?.sightRange ?? profile.sightRange) * (options?.visionScale ?? 1) + (tracking ? 12 : 0);
  if (distance > maxRange) return null;
  const aimErrorMul = options?.titanfall ? perceptionAimMul(observer, target, now) : 1;
  if (!(aimErrorMul > 0)) return null;

  const yaw = Math.atan2(-dx, -dz);
  const rawOffAxis = Math.abs(Math.atan2(Math.sin(yaw - observer.yaw), Math.cos(yaw - observer.yaw)));
  const halfFov = tracking ? TRACK_HALF_FOV : HALF_FOV;
  const omni = distance <= (options?.omniRange ?? 0);
  if (flat > 0.01 && rawOffAxis > halfFov && !omni) return null;
  const offAxis = Math.min(rawOffAxis, halfFov);

  // Sample actual combat volumes, including the rotated crouch/prone body.
  // Prefer the torso for aim; a head or shoulder peeking out still counts,
  // but offers much less visual evidence than an exposed body.
  const boxes = playerCoreHitboxes(target);
  const torso = boxes.find(box => box.zone === 'torso');
  const head = boxes.find(box => box.zone === 'head');
  const hips = boxes.find(box => box.zone === 'hips');
  const center = torso.center, right = torso.basis[0], width = torso.half[0];
  const sx = right[0] * width * 0.85, sy = right[1] * width * 0.85, sz = right[2] * width * 0.85;
  const samples = [center, head.center, hips.center,
    [center[0] - sx, center[1] - sy, center[2] - sz],
    [center[0] + sx, center[1] + sy, center[2] + sz]];
  const origin = [ox, oy, oz];
  let exposure = 0;
  let aimPoint = null;
  for (let i = 0; i < samples.length; i++) {
    const point = samples[i], x = point[0] - ox, y = point[1] - oy, z = point[2] - oz;
    if ((!omni && Math.abs(Math.atan2(y, Math.hypot(x, z)) - observer.pitch) > HALF_VERTICAL_FOV)
        || smoke?.blocksSight(origin, point, now)
        || raycastVoxels(solidAt, ox, oy, oz, x, y, z, Math.hypot(x, y, z))) continue;
    exposure += SAMPLE_WEIGHTS[i];
    aimPoint ||= point;
  }
  if (!aimPoint) return null;

  const low = Math.max(target.crouch ? 0.45 : 0, pronePose(target.proneT));
  // Approximate projected body area with the three core combat volumes.
  // Their face projections can overlap, so this is a salience estimate, not
  // a pixel-perfect silhouette. Occluded samples reduce the visible fraction.
  const divisor = distance || 1, vx = dx / divisor, vy = dy / divisor, vz = dz / divisor;
  const bodyArea = projectedArea(torso, vx, vy, vz) + projectedArea(head, vx, vy, vz) + projectedArea(hips, vx, vy, vz);
  const visibleArea = bodyArea * exposure * (1 - 0.35 * low);
  const angularArea = visibleArea / Math.max(4, distance * distance);
  const peripheral = 1 - 0.55 * (offAxis / halfFov) ** 2;
  // Hazard per second. The square root compresses the distance falloff so a
  // visible player across a large arena is discoverable, with a longer wait.
  const detectionRate = Math.max(0.08, Math.min(5, 4 * Math.sqrt(angularArea / 0.001)))
    * peripheral * profile.recognition * (options?.recognitionScale ?? 1);
  const recognitionMs = profile.reactionMs + 1000 / detectionRate;
  const sighting = { aimPoint, exposure, distance, visibleArea, angularArea, detectionRate,
    reactionMs: profile.reactionMs, recognitionMs };
  if (options?.titanfall) sighting.aimErrorMul = aimErrorMul;
  return sighting;
}

/** One exponential evidence threshold per sighting, independent of tick rate. */
export function recognitionThreshold(random) {
  return -Math.log(Math.max(1e-9, 1 - Math.max(0, Math.min(1 - 1e-9, random))));
}
