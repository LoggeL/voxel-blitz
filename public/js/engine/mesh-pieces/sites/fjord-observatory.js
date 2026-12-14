// Mesh pieces of Flag F — Frostpeak Observatory (`fjord`):
//   - Geodesic Observatory Dome: smooth revolved patinated-copper dome (`TERRACOTTA_ROOF`)
//     via the ring-stack rule (R2, `ringStacks`), fitted 1:1 to its `revolve` twin;
//   - Arctic Early-Warning Radar Tower (`radar`): 30 m steel lattice mast & railed
//     catwalk decks drawn by the lattice rule (R3) from the exact same `observatorySteel()`
//     parts list that `shapes/observatory.js` carves (Gate G1 zero drift);
//   - Alpine Cableway (`cableway`, `cable`, `bullwheel`): twin down-ridge steel pylons,
//     4 sagging catenary cable spans, and the summit terminal's giant horizontal bullwheel;
//   - Alpine Roofs (`roof`): smooth corrugated Arctic steel roof (`CORRUGATED_STEEL`) on the
//     Cableway Summit Terminal and patinated Arctic copper roof (`TERRACOTTA_ROOF`) on
//     the Heated Polar Research Barracks via the roof rule (R1, `roofSkins`).
//
// Pure data (no three.js); matches `public/js/engine/mesh-pieces/index.js` contract.

import { CORRUGATED_STEEL, TERRACOTTA_ROOF } from '../../../../../shared/world/blocks.js';
import {
  OBSERVATORY_MESH_BOXES, observatorySteel,
} from '../../../../../shared/world/fjord-sites/shapes/observatory.js';
import { drawPartsSteps } from '../lattice.js';
import { roofSkins } from '../roofs.js';
import { ringStacks } from '../revolve.js';

export const ENABLED = true;

export function* addPieces(b, tier) {
  const courses = tier !== 'planes';

  // 1. Smooth Revolved Geodesic Observatory Dome (patinated arctic copper, R2 ringStacks)
  if (b.want('dome')) {
    ringStacks(b, OBSERVATORY_MESH_BOXES.dome, {
      ids: [TERRACOTTA_ROOF],
      variant: 'round',
      group: 'dome',
      courses: false,
    });
    yield;
  }

  // 2. 1:1 Lattice Steelwork: Radar Tower, Cableway Pylons + Catenary Cables, Bullwheel
  const steelKeys = ['radar', 'cableway', 'cable', 'bullwheel'].filter((k) => b.want(k));
  if (steelKeys.length) {
    for (const list of Object.values(observatorySteel())) {
      const parts = list.filter((part) => steelKeys.includes(part.group));
      if (parts.length) yield* drawPartsSteps(b, parts, { every: 8 });
      yield;
    }
  }

  // 3. Smooth Alpine Roofs (Cableway Summit Terminal corrugated steel + Research Barracks copper)
  if (b.want('roof')) {
    yield* roofSkins(b, OBSERVATORY_MESH_BOXES.terminalRoof, {
      courses, materials: [CORRUGATED_STEEL], group: 'roof',
    });
    yield;
    yield* roofSkins(b, OBSERVATORY_MESH_BOXES.barracksRoof, {
      courses, materials: [TERRACOTTA_ROOF], group: 'roof',
    });
  }
}
