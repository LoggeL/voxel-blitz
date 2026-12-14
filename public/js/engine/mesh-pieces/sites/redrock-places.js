// Mesh pieces of the Redrock places (Coyote Well, Juniper Trading Post & Signal Butte):
//   - `depot-tanks`: 6 smooth revolved upright cylindrical desert fuel tanks
//     (3 at Coyote Well + 3 at Juniper Trading Post) drawn by `revolve.js`;
//   - `well-windmill`: Coyote Well timber lattice windmill tower + 12-spoke wheel;
//   - `post-steel`: Juniper Trading Post roadside sign pylon pole, fuel canopy steel
//     columns, porch posts & shed posts;
//   - `butte-mast`: Signal Butte's 28 m slender steel radio relay lattice mast.
// All drawn 1:1 from the exact parts lists carved by `shapes/places.js` (Gate G1 clean).

import {
  placesRevolve, placesSteel,
} from '../../../../../shared/world/redrock-sites/shapes/places.js';
import { drawPartsSteps } from '../lattice.js';
import { drawParts as drawRevolveParts } from '../revolve.js';

export const ENABLED = true;

const STEEL_GROUPS = Object.freeze([
  ['windmill', 'well-windmill'],
  ['postSteel', 'post-steel'],
  ['butteMast', 'butte-mast'],
]);

export function* addPieces(b, tier) {
  if (b.want('depot-tanks')) {
    drawRevolveParts(b, placesRevolve(), { courses: false, group: 'depot-tanks' });
    yield;
  }

  const steel = placesSteel();
  for (const [key, group] of STEEL_GROUPS) {
    if (!b.want(group)) continue;
    const parts = steel[key];
    if (parts?.length) yield* drawPartsSteps(b, parts, { every: 12 });
    yield;
  }
}
