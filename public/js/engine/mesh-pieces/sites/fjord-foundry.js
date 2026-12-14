// Mesh pieces of Flag G: Borealis Metro East (`fjord`):
//   - Smooth lattice steelwork (`drawPartsSteps` from `lattice.js`) drawn from the EXACT same
//     `foundrySteel()` parts lists that `shared/world/fjord-sites/shapes/foundry.js` carves as its
//     collision twin (Krag Avenue & Skarvheim Plaza elevated Warren-truss skybridges, Borealis
//     Clock & Radio Spire crown, and sleek Metro streetlamp stanchions);
//   - Smooth bodies of revolution (`drawRevolveParts` from `revolve.js`) drawn from the EXACT same
//     `foundryRevolve()` list (Twin Heritage Soot-Brick Smokestacks with steel hoop bands);
//   - Smooth pitched corrugated steel roofs (`roofSkins` from `roofs.js`) across the West Foundry
//     Lofts penthouse, Glacier Trade Tower crown, and South Motor-Court Transit Shelter.
//
// Contract (`public/js/engine/mesh-pieces/index.js`):
//   export const ENABLED = true;
//   export function* addPieces(b, tier)

import { CORRUGATED_STEEL } from '../../../../../shared/world/blocks.js';
import {
  FOUNDRY_ROOF_BOXES, foundryRevolve, foundrySteel,
} from '../../../../../shared/world/fjord-sites/shapes/foundry.js';
import { drawPartsSteps } from '../lattice.js';
import { drawParts as drawRevolveParts } from '../revolve.js';
import { roofSkins } from '../roofs.js';

export const ENABLED = true;

const STEEL_GROUPS = Object.freeze([
  ['kragSkybridge', 'krag-bridge'],
  ['skarvheimSkybridge', 'skarvheim-bridge'],
  ['clockSpire', 'clock-spire'],
  ['streetMasts', 'street-mast'],
]);

const ROOF_RUNS = Object.freeze([
  [FOUNDRY_ROOF_BOXES.westLoftsCrown,  [CORRUGATED_STEEL], 'roof', false],
  [FOUNDRY_ROOF_BOXES.southTradeCrown, [CORRUGATED_STEEL], 'roof', false],
  [FOUNDRY_ROOF_BOXES.transitShelter,  [CORRUGATED_STEEL], 'roof', true],
]);

export function* addPieces(b, tier) {
  const courses = tier !== 'planes';

  // 1. Disjoint lattice steelwork groups (skybridges, radio spire, streetlamp masts)
  const steel = foundrySteel();
  for (const [key, group] of STEEL_GROUPS) {
    if (!b.want(group)) continue;
    const parts = steel[key];
    if (parts?.length) yield* drawPartsSteps(b, parts, { every: 8 });
    yield;
  }

  // 2. Smooth revolved Twin Heritage Soot-Brick Smokestacks
  if (b.want('chimney')) {
    const rev = foundryRevolve();
    if (rev.length) {
      drawRevolveParts(b, rev, { courses: false, group: 'chimney' });
      yield;
    }
  }

  // 3. Smooth pitched corrugated steel penthouse & transit-shelter roofs
  if (b.want('roof')) {
    for (const [box, materials, group, allowCourses] of ROOF_RUNS) {
      yield* roofSkins(b, box, { courses: courses && allowCourses, materials, group });
      yield;
    }
  }
}
