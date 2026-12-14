// Procedural mesh pieces of Flag A: Nordhavn Shipyard (`fjord`).
//
// Drawn 1:1 from the exact same data exported by `shared/world/fjord-sites/shapes/shipyard.js`:
//   - Steelwork (`crane`, `truss`, `catwalk`): towering red-steel portal dockyard gantry crane
//     (straddle legs, portal girders, knee braces, A-frame mast, cantilevered lattice jib boom,
//     backstay & hoist ropes), drydock boathouse overhead Warren bridge-crane gantry truss, and
//     harbor master watchtower observation catwalk railings + marine radio mast — all drawn by
//     `drawPartsSteps()` clipped strictly to the accepted collision twin cells (`twinCells`).
//   - Pitched roofs (`roof`): smooth watertight tiled/standing-seam roof skins (`roofSkins`) over
//     the Drydock Boathouse, Customs House, Marine Warehouse, Pilots' Lodge, Watchtower copper
//     pyramid roof, Pump House, and Assembly Hall pitched monitor roof.
//
// Pure data: no three.js, matching `public/js/engine/mesh-pieces/index.js` contract.

import { SHIPYARD_ROOFS, shipyardSteel } from '../../../../../shared/world/fjord-sites/shapes/shipyard.js';
import { drawPartsSteps } from '../lattice.js';
import { roofSkins } from '../roofs.js';

export const ENABLED = true;

const STEEL_KEYS = Object.freeze(['crane', 'truss', 'catwalk']);

export function* addPieces(b, tier) {
  const courses = tier !== 'planes';

  // 1. 1:1 lattice steelwork: each list shares zero cells, so draw one by one with async yield points.
  const wanted = STEEL_KEYS.filter((key) => b.want(key));
  if (wanted.length) {
    const steel = shipyardSteel();
    for (const key of wanted) {
      const parts = steel[key];
      if (parts && parts.length) yield* drawPartsSteps(b, parts, { every: 8 });
      yield;
    }
  }

  // 2. Smooth pitched & pyramid roofs via R1 roof rule (courses in 'full' tier, planes in 'planes' tier).
  if (b.want('roof')) {
    for (const roof of SHIPYARD_ROOFS) {
      yield* roofSkins(b, roof.box, {
        courses: courses && roof.courses,
        materials: roof.materials,
        group: 'roof',
      });
      yield;
    }
  }
}
