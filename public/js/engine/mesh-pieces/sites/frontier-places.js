// Mesh pieces of Frontier Places (frontier):
//   - `depot-tanks`: 3 smooth revolved upright cylindrical fuel storage tanks
//     at Hollin Fuel Depot (`revolve.drawParts`, 1:1 from `placesRevolveParts`).
//   - `tank-wagons`, `halt-steel`, `depot-steel`, `signal-mast`, `quarry-steel`,
//     `weir-steel`, `hedgehogs`: smooth 12-sided tank wagons, grain spout, pipe
//     rack, canopy H-columns, sign pylon, 32 m Signal Rock radio lattice mast &
//     floodlight poles, Aldric Quarry crusher legs & angled conveyor girders,
//     spoked sluice wheels & weir gantries, and 28 crossed 45° Czech hedgehogs
//     (`drawPartsSteps`, 1:1 from `placesSteelGroups`).
//   - `roof`: smooth terracotta tiled station roof & corrugated elevator roof
//     at Kestrel Halt (`roofSkins`, 1:1 from `PLACES_ROOF_BOXES`).
//
// Every piece reads the exact same parts list / boxes that
// `shared/world/frontier-sites/shapes/places.js` writes as its 0.25 m collision
// twin, keeping picture and collision Gate G1 exact with 0 added draw calls.

import {
  PLACES_ROOF_BOXES, placesRevolveParts, placesSteelGroups,
} from '../../../../../shared/world/frontier-sites/shapes/places.js';
import { drawPartsSteps } from '../lattice.js';
import { drawParts as drawRevolveParts } from '../revolve.js';
import { roofSkins } from '../roofs.js';

export const ENABLED = true;

const STEEL_RUNS = Object.freeze([
  ['tankWagons',  'tank-wagons'],
  ['haltSteel',   'halt-steel'],
  ['depotSteel',  'depot-steel'],
  ['signalMast',  'signal-mast'],
  ['quarrySteel', 'quarry-steel'],
  ['weirSteel',   'weir-steel'],
  ['hedgehogs',   'hedgehogs'],
]);

export function* addPieces(b, tier) {
  const courses = tier !== 'planes';
  const idAt = (x, y, z) => b.world.getBlock(x, y, z);

  // 1. Hollin Fuel Depot: 3 smooth revolved cylindrical fuel storage tanks.
  if (b.want('depot-tanks')) {
    const rev = placesRevolveParts(idAt);
    if (rev.length) drawRevolveParts(b, rev, { courses: false, group: 'depot-tanks' });
    yield;
  }

  // 2. All cell-disjoint lattice/tube steelwork groups across places, weirs & river defences.
  const steel = placesSteelGroups(idAt);
  for (const [key, group] of STEEL_RUNS) {
    if (!b.want(group)) continue;
    const parts = steel[key];
    if (parts?.length) yield* drawPartsSteps(b, parts, { every: 12 });
    yield;
  }

  // 3. Smooth pitched roofs at Kestrel Halt (station house tiles + grain elevator corrugated steel).
  if (b.want('roof')) {
    for (const r of PLACES_ROOF_BOXES) {
      yield* roofSkins(b, r, { courses: courses && r.courses, materials: r.materials, group: 'roof' });
      yield;
    }
  }
}
