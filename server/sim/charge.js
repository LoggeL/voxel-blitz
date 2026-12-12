import { AIR } from '../../shared/world/blocks.js';

/**
 * Reset the shared charge state on spawn or interruption. A held block has
 * already changed the world and spent its cell, so dropping it never refunds.
 */
export function cancelCharge(p) {
  p.charging = false;
  p.chargeT = 0;
  p.charge = 0;
  p.chargeReleasedT = 0;
  p.quarryBlock = AIR;
  p.quarryReleaseAim = null;
}
