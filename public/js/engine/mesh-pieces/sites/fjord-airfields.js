// Mesh pieces of Ironfjord HQ Airbases (Koldvik Alpha + Skarvheim Bravo):
// Draws the 1:1 smooth triangle picture from the exact same `airfieldPartGroups()`
// lists that `shared/world/fjord-sites/shapes/airfields.js` writes as the
// collision twin (`lattice-parts.js` writeParts), so picture and collision
// agree within 0.125 m (Gate G1):
//   - `hangar-ribs`: 7 curved structural steel arch ribs + west portal beam on each hangar
//   - `fuel-tanks`: 6 horizontal 12-sided cylindrical pressure vessels with steel hoops
//   - `airfield-masts`: tower radar masts, bunker radio masts, motor-shed H-columns,
//     tapered windsocks, and AA pit twin gun barrels.

import { airfieldPartGroups } from '../../../../../shared/world/fjord-sites/shapes/airfields.js';
import { drawPartsSteps } from '../lattice.js';

export const ENABLED = true;

export function* addPieces(b, tier) {
  const groups = airfieldPartGroups();
  for (const [key, list] of [
    ['hangar-ribs', groups.ribs],
    ['fuel-tanks', groups.tanks],
    ['airfield-masts', groups.masts],
  ]) {
    if (!b.want(key)) continue;
    yield* drawPartsSteps(b, list, { every: 12 });
    yield;
  }
}
