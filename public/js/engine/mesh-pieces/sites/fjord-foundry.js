// Mesh pieces of Flag G: Borealis Foundry (`fjord`):
//   - Smooth lattice steelwork (`drawPartsSteps` from `lattice.js`) drawn from the EXACT same
//     `foundrySteel()` parts lists that `shared/world/fjord-sites/shapes/foundry.js` carves as its
//     collision twin (overhead ore-conveyor truss, twin-chimney exhaust bridge, hall-to-annex
//     pipe bridge, smelter hall catwalks & overhead bridge crane, silo catwalk, rail-yard portal
//     bridge gantry, slewing portal crane, substation power conductors);
//   - Smooth bodies of revolution (`drawRevolveParts` from `revolve.js`) drawn from the EXACT same
//     `foundryRevolve()` list (twin towering stepped-taper soot-brick smokestacks with steel hoop
//     bands + battery of 4 cylindrical ore & fuel silos with vent cupolas);
//   - Smooth pitched corrugated & Norwegian slate roofs (`roofSkins` from `roofs.js`) across the
//     Blast Furnace Hall slopes, East Boiler Annex, 2-Storey Worker Dispatch Hall & Covered Freight
//     Loading Platform.
//
// Contract (`public/js/engine/mesh-pieces/index.js`):
//   export const ENABLED = true;
//   export function* addPieces(b, tier)

import { CORRUGATED_STEEL, ROOF } from '../../../../../shared/world/blocks.js';
import {
  FOUNDRY_ROOF_BOXES, foundryRevolve, foundrySteel,
} from '../../../../../shared/world/fjord-sites/shapes/foundry.js';
import { drawPartsSteps } from '../lattice.js';
import { drawParts as drawRevolveParts } from '../revolve.js';
import { roofSkins } from '../roofs.js';

export const ENABLED = true;

const STEEL_GROUPS = Object.freeze([
  ['conveyor', 'conveyor'],
  ['flueBridge', 'flue-bridge'],
  ['pipeBridge', 'pipe-bridge'],
  ['hallCatwalks', 'catwalk'],
  ['hallCrane', 'hall-crane'],
  ['siloCatwalk', 'silo-catwalk'],
  ['railGantry', 'gantry'],
  ['portalCrane', 'crane'],
  ['cables', 'cables'],
  ['floodMasts', 'flood-mast'],
]);

// Hero foreground corrugated roofs keep courses on 'full' (1 sheet course/m = lean tris);
// Annex & Dispatch Hall draw crisp planar sheets (matching frontier-village.js tri budget!).
const ROOF_RUNS = Object.freeze([
  [FOUNDRY_ROOF_BOXES.hallNorth, [CORRUGATED_STEEL], 'roof', true],
  [FOUNDRY_ROOF_BOXES.hallSouth, [CORRUGATED_STEEL], 'roof', true],
  [FOUNDRY_ROOF_BOXES.annex,     [CORRUGATED_STEEL], 'roof', false],
  [FOUNDRY_ROOF_BOXES.dispatch,  [ROOF],             'roof', false],
  [FOUNDRY_ROOF_BOXES.platform,  [CORRUGATED_STEEL], 'roof', false],
]);

export function* addPieces(b, tier) {
  const courses = tier !== 'planes';

  // 1. Disjoint lattice steelwork groups (zero shared cells across groups -> fast async slices)
  const steel = foundrySteel();
  for (const [key, group] of STEEL_GROUPS) {
    if (!b.want(group)) continue;
    const parts = steel[key];
    if (parts?.length) yield* drawPartsSteps(b, parts, { every: 8 });
    yield;
  }

  // 2. Smooth revolved twin towering smokestacks & 4 cylindrical ore/fuel silos
  const wantsChimney = b.want('chimney');
  const wantsSilo = b.want('silo');
  if (wantsChimney || wantsSilo) {
    const rev = foundryRevolve();
    if (wantsChimney) {
      drawRevolveParts(b, rev.filter((p) => p.group === 'chimney'), { courses: false, group: 'chimney' });
      yield;
    }
    if (wantsSilo) {
      drawRevolveParts(b, rev.filter((p) => p.group === 'silo'), { courses: false, group: 'silo' });
      yield;
    }
  }

  // 3. Smooth pitched corrugated steel & Norwegian dark slate roofs
  if (b.want('roof')) {
    for (const [box, materials, group, allowCourses] of ROOF_RUNS) {
      yield* roofSkins(b, box, { courses: courses && allowCourses, materials, group });
      yield;
    }
  }
}
