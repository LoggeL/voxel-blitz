// Mesh pieces of Flag E: Glacier Hydro (`fjord`), matching `mesh-pieces/index.js`:
//   - 1:1 lattice & cylindrical steelwork drawn from the exact `hydroParts()`
//     lists carved as collision twins in `shared/world/fjord-sites/shapes/hydro.js`:
//       * bridge overhead spillway gantry trusses (`gantry`)
//       * east spillway portal crane `glacier-hydro-gantry` (`crane`)
//       * 4 tapered HV switchyard lattice busbar towers (`tower`)
//       * 4 road-crossing overhead catenary power cables (`cable`)
//       * 4 massive angled cylindrical cliffside steel penstock pipes (`penstock`)
//       * interior powerhouse elevated steel catwalks & handrails (`catwalk`)
//   - 3 smooth revolved cylindrical hydro turbine generator housings & patinated
//     copper exciter domes (`turbine`, via `revolve.js` `drawParts`);
//   - standing-seam patinated arctic copper roofs (`TERRACOTTA_ROOF`) on the
//     West Powerhouse, East Generator Hall & Central Intake Crown (`roof`, via
//     `roofs.js` `roofSkins`).
//
// Pure data (no three.js) so node verification tools can generate & budget it.

import { TERRACOTTA_ROOF } from '../../../../../shared/world/blocks.js';
import { HYDRO_ROOF_BOXES, hydroParts } from '../../../../../shared/world/fjord-sites/shapes/hydro.js';
import { drawPartsSteps } from '../lattice.js';
import { drawParts as drawRevolveParts } from '../revolve.js';
import { roofSkins } from '../roofs.js';

export const ENABLED = true;

/** Lattice/tube groups drawn through `lattice.js` (cell-disjoint buckets). */
const LATTICE_KEYS = Object.freeze(['gantry', 'crane', 'tower', 'cable', 'penstock', 'catwalk']);

export function* addPieces(b, tier) {
  const courses = tier !== 'planes';
  const all = hydroParts();

  // 1. Lattice steelwork, portal crane, HV busbar towers, catenary cables,
  //    cylindrical cliffside penstocks, and interior powerhouse catwalks
  const wantedLattice = LATTICE_KEYS.filter((key) => b.want(key));
  if (wantedLattice.length) {
    const buckets = [
      all.bridgeGantry,
      all.crane,
      all.towers,
      all.cables,
      all.penstocks,
      all.catwalks,
    ];
    for (const list of buckets) {
      const parts = list.filter((part) => wantedLattice.includes(part.group));
      if (parts.length) yield* drawPartsSteps(b, parts, { every: 8 });
      yield;
    }
  }

  // 2. Smooth revolved cylindrical hydro turbine drums & patinated copper domes
  if (b.want('turbine') && all.turbines.length) {
    drawRevolveParts(b, all.turbines, { courses, group: 'turbine' });
    yield;
  }

  // 3. Standing-seam patinated copper roofs on Powerhouses & Intake Gatehouse
  //    (use plain planes on the wide industrial halls to stay well inside the
  //    45,000-tri budget; keep courses on the hero Intake Crown in 'full' tier!)
  if (b.want('roof')) {
    for (const box of HYDRO_ROOF_BOXES) {
      const roofCourses = courses && box.name === 'intake-crown-roof';
      yield* roofSkins(b, box, {
        courses: roofCourses,
        materials: [TERRACOTTA_ROOF],
        group: 'roof',
      });
    }
  }
}
