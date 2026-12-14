// Procedural mesh pieces of Ironfjord's six non-flag tactical combat pockets
// (`warden-depot`, `krag-depot`, `skald-crossing`, `avalanche-gallery`,
// `rime-quarry`, `pylon-ridge`).
//
// Draws smooth, anti-blocky 3D triangles 1:1 from the exact same shared lists
// and roof boxes that `shared/world/fjord-sites/shapes/locations.js` writes as
// the collision twin (zero drift, Gate G1 clean, per-cell destruction ownership):
//   - `krag-tanks`:   3 smooth revolved upright cylindrical arctic fuel tanks
//                     with welded steel hoops & beveled dome caps (`revolve.drawParts`)
//   - `warden-tanks`: 3 smooth 16-sided horizontal cylindrical pressure vessels
//                     with welded steel hoops (`drawPartsSteps`)
//   - `depot-steel`:  Warden & Krag cylindrical overhead fuel transfer pipes,
//                     vehicle service canopy steel H-columns & checkpoint gantries
//   - `quarry-steel`: Rime Quarry Warren conveyor steel truss, grounded stanchions
//                     & Crusher Tower tall structural steel portal legs
//   - `pylon-steel`:  Pylon Ridge twin towering stepped alpine cableway towers,
//                     ring girders, cross-arms & substation overhead busbar portal
//   - `roof`:         Smooth pitched Norwegian dark-slate & corrugated steel
//                     `roofSkins` across all 7 pitched outpost roofs (3D tile
//                     courses on `'full'` tier, crisp planes on `'planes'` tier)
//
// Contract (`public/js/engine/mesh-pieces/index.js`):
//   export const ENABLED = true;
//   export function* addPieces(b, tier)

import {
  LOCATION_ROOF_BOXES, locationRevolveParts, locationSteelGroups,
} from '../../../../../shared/world/fjord-sites/shapes/locations.js';
import { drawPartsSteps } from '../lattice.js';
import { drawParts as drawRevolveParts } from '../revolve.js';
import { roofSkins } from '../roofs.js';

export const ENABLED = true;

const STEEL_RUNS = Object.freeze([
  ['wardenTanks', 'warden-tanks'],
  ['depotSteel',  'depot-steel'],
  ['quarrySteel', 'quarry-steel'],
  ['pylonSteel',  'pylon-steel'],
]);

export function* addPieces(b, tier) {
  const courses = tier !== 'planes';

  // 1. Smooth revolved upright cylindrical fuel storage tanks at Krag Depot
  if (b.want('krag-tanks')) {
    drawRevolveParts(b, locationRevolveParts(), { courses: false, group: 'krag-tanks' });
    yield;
  }

  // 2. Smooth 16-sided horizontal fuel vessels, quarry conveyor/crusher, cableway pylons & depot steel
  const steel = locationSteelGroups();
  for (const [key, group] of STEEL_RUNS) {
    if (!b.want(group)) continue;
    const parts = steel[key];
    if (parts?.length) yield* drawPartsSteps(b, parts, { every: 12 });
    yield;
  }

  // 3. Smooth pitched Norwegian dark-slate & industrial corrugated roofs across all 7 outpost buildings
  if (b.want('roof')) {
    for (const r of LOCATION_ROOF_BOXES) {
      yield* roofSkins(b, r, { courses: courses && r.courses, materials: r.materials, group: 'roof' });
      yield;
    }
  }
}
