// Mesh pieces of Flag C: Valkyrie Viaduct (`fjord`, SITE_BOXES.viaduct):
//   - the monumental steelwork (Warren approach trusses, twin pier portal
//     catenary towers, and soaring central tied-arch spanning the glacial fjord)
//     drawn by the lattice rule (`drawPartsSteps`) from the EXACT same parts
//     list carved by `shared/world/fjord-sites/shapes/viaduct.js`
//     (`viaductSteelParts()`), ensuring 1:1 visual/collision alignment;
//   - all four pitched Nordic slate & patinated-copper roofs (West Gatehouse
//     Signal Tower, West Maintenance Lodge, East Overwatch Signal Blockhouse,
//     East Railway Crew Lodge) rendered as smooth tiled roof skins (`roofSkins`).
//
// Pure data (no three.js): safe for both browser worker and Node tests.

import { ROOF, TERRACOTTA_ROOF } from '../../../../../shared/world/blocks.js';
import { VIADUCT_LAYOUT } from '../../../../../shared/world/fjord-sites/viaduct.js';
import { viaductSteelParts } from '../../../../../shared/world/fjord-sites/shapes/viaduct.js';
import { drawPartsSteps } from '../lattice.js';
import { roofSkins } from '../roofs.js';

export const ENABLED = true;

const STEEL_GROUPS = Object.freeze(['truss', 'portal', 'arch']);

const ROOF_BOXES = Object.freeze([
  VIADUCT_LAYOUT.westGatehouse,
  VIADUCT_LAYOUT.westLodge,
  VIADUCT_LAYOUT.eastSignalHouse,
  VIADUCT_LAYOUT.eastLodge,
].map((b) => Object.freeze({
  x0: b.minX - 2,
  x1: b.maxX + 2,
  z0: b.minZ - 2,
  z1: b.maxZ + 2,
  y0: b.eave + 1,
  y1: b.ridge + 2,
})));

export function* addPieces(b, tier) {
  // 1. Unified steelwork CSG union (approach trusses, pier portal towers & central tied-arch)
  const wantedSteel = STEEL_GROUPS.filter((key) => b.want(key));
  if (wantedSteel.length) {
    const all = viaductSteelParts();
    const parts = wantedSteel.length === STEEL_GROUPS.length
      ? all
      : all.filter((part) => wantedSteel.includes(part.group));
    if (parts.length) yield* drawPartsSteps(b, parts, { every: 12 });
    yield;
  }

  // 2. Smooth tiled Nordic slate & patinated-copper gable roof skins
  if (b.want('roof')) {
    const courses = tier !== 'planes';
    for (const box of ROOF_BOXES) {
      yield* roofSkins(b, box, {
        courses,
        materials: [ROOF, TERRACOTTA_ROOF],
        group: 'roof',
      });
    }
  }
}
