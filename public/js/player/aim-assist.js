import { isTrainingDummyId } from '../../../shared/modes.js';

/** Strongest visible enemy in the aim cone, for pad/touch look slowdown. `units`: Invasion targets. */
export function aimAssistStrength({ players, units = null, self, mode, eye, forward, isVisible }) {
  let best = 0;
  const consider = (point, target) => {
    const dx = point[0] - eye.x, dy = point[1] - eye.y, dz = point[2] - eye.z;
    const distance = Math.hypot(dx, dy, dz);
    if (distance < 0.5 || distance > 45) return;
    const cosine = (dx * forward.x + dy * forward.y + dz * forward.z) / distance;
    const window = (3.2 + Math.min(2.4, distance * 0.05)) * Math.PI / 180;
    const angle = Math.acos(Math.max(-1, Math.min(1, cosine)));
    if (angle > window) return;
    const strength = 1 - angle / window;
    // Reject covered candidates before ranking so they cannot mask a visible one.
    if (strength > best && isVisible(point, target)) best = strength;
  };
  for (const row of players) {
    if (row.local || row.id === self?.id || row.state !== 'alive') continue;
    if (self?.team && row.team === self.team) continue;
    if (mode === 'training' && !isTrainingDummyId(row.id)) continue;
    consider([row.x, row.y + 1.1, row.z], row);
  }
  if (units) for (const unit of units) consider([unit.x, unit.y + unit.height * 0.6, unit.z], unit);
  return best;
}
