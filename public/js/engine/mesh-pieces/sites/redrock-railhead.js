// Mesh pieces of Sulphur Railhead (redrock):
//   - `water-tower`, `canopy`, `crane`: smooth steelwork drawn by `lattice.js`
//     from the EXACT same parts lists that `shapes/railhead.js` carves as its
//     collision twin (zero drift, Gate G1 clean);
//   - `water-tank`: smooth revolved circular water tower deck, banded yellow &
//     rust hollow stave tank, conical sheet-iron roof, and lightning finial
//     (`revolve.js` `drawParts` from `railheadRevolve()`);
//   - `roof`: smooth pitched corrugated steel engine-shed roof (`roofs.js`).

import { CORRUGATED_STEEL } from '../../../../../shared/world/blocks.js';
import {
  ENGINE_SHED_ROOF, railheadRevolve, railheadSteel,
} from '../../../../../shared/world/redrock-sites/shapes/railhead.js';
import { drawPartsSteps } from '../lattice.js';
import { drawParts as drawRevolveParts } from '../revolve.js';
import { roofSkins } from '../roofs.js';

export const ENABLED = true;

const STEEL_GROUPS = Object.freeze([
  ['trestle', 'water-tower'],
  ['canopy', 'canopy'],
  ['crane', 'crane'],
]);

export function* addPieces(b, tier) {
  const steel = railheadSteel();
  for (const [key, group] of STEEL_GROUPS) {
    if (!b.want(group)) continue;
    const parts = steel[key];
    if (parts?.length) yield* drawPartsSteps(b, parts, { every: 8 });
    yield;
  }

  if (b.want('water-tank')) {
    drawRevolveParts(b, railheadRevolve(), { courses: false, group: 'water-tank' });
    yield;
  }

  if (b.want('roof')) {
    yield* roofSkins(b, ENGINE_SHED_ROOF, {
      courses: tier !== 'planes',
      materials: [CORRUGATED_STEEL],
      group: 'roof',
    });
  }
}
