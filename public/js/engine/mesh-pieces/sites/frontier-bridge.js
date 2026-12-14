// Mesh pieces of the Iron Bridge (frontier, package S-FC):
//   - `arch`: the bowstring truss over the C deck drawn by the lattice rule
//     (`drawPartsSteps`) from the EXACT same parts list carved by
//     `shared/world/frontier-sites/shapes/bridge.js` (`bridgeSteelParts().arch`),
//     so picture and 0.25 m collision twin agree within gate G1 (bottom chord
//     cells stay protected plain blocks and are not covered);
//   - `water-tower-frame`: the water tower's braced steel leg frame, ring
//     girders, twin-stile access ladder & finial (`bridgeSteelParts().waterTowerFrame`);
//   - `water-tower`: the water tower's revolved round tank floor, drum shell &
//     conical roof (`revolve.drawParts` over `bridgeRevolveParts()`).
//
// Pure data (no three.js): safe for both browser worker and Node tests.

import {
  bridgeRevolveParts, bridgeSteelParts,
} from '../../../../../shared/world/frontier-sites/shapes/bridge.js';
import { drawPartsSteps } from '../lattice.js';
import { drawParts as drawRevolveParts } from '../revolve.js';

export const ENABLED = true;

export function* addPieces(b, tier) {
  void tier;
  const wantsArch = b.want('arch');
  const wantsFrame = b.want('water-tower-frame');
  if (wantsArch || wantsFrame) {
    const { arch, waterTowerFrame } = bridgeSteelParts();
    if (wantsArch && arch.length) {
      yield* drawPartsSteps(b, arch, { every: 16 });
      yield;
    }
    if (wantsFrame && waterTowerFrame.length) {
      yield* drawPartsSteps(b, waterTowerFrame, { every: 12 });
      yield;
    }
  }
  if (b.want('water-tower')) {
    drawRevolveParts(b, bridgeRevolveParts(), { courses: false, group: 'water-tower' });
    yield;
  }
}
