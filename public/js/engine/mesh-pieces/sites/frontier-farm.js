// Mesh pieces of Kestrel Farm (frontier, flag A):
//   - `silo` & `silo-dome`: smooth revolved corrugated steel silo shaft with
//     three raised rust tension hoops and pale domed cap (`revolve.drawParts`,
//     1:1 from `farmRevolveParts`).
//   - `silo-steel` & `windmill-sails`: smooth lightning finial, angled rust
//     grain auger tube, and 45° timber/plank lattice X-sails (`drawPartsSteps`,
//     1:1 from `farmSteelGroups`).
//   - `roof`: smooth corrugated steel barn roof & terracotta tile roofs on the
//     stone barn, farmhouse, and windmill cap (`roofSkins`, 1:1 from
//     `FARM_ROOF_BOXES`).
//
// Every piece reads the exact same parts list / boxes that
// `shared/world/frontier-sites/shapes/farm.js` writes as its 0.25 m collision
// twin, keeping picture and collision Gate G1 exact with 0 added draw calls.

import {
  FARM_ROOF_BOXES, farmRevolveParts, farmSteelGroups,
} from '../../../../../shared/world/frontier-sites/shapes/farm.js';
import { drawPartsSteps } from '../lattice.js';
import { drawParts as drawRevolveParts } from '../revolve.js';
import { roofSkins } from '../roofs.js';

export const ENABLED = true;

export function* addPieces(b, tier) {
  const courses = tier !== 'planes';
  const idAt = (x, y, z) => b.world.getBlock(x, y, z);

  // 1. Revolved grain silo (shaft + rust hoops + dome).
  const rev = farmRevolveParts(idAt).filter((part) => b.want(part.group));
  if (rev.length) {
    drawRevolveParts(b, rev, { courses: false });
    yield;
  }

  // 2. Silo finial + grain auger tube, and windmill 45° lattice X-sails.
  const { siloSteel, windmillSails } = farmSteelGroups(idAt);
  if (b.want('silo-steel') && siloSteel.length) {
    yield* drawPartsSteps(b, siloSteel, { every: 8 });
    yield;
  }
  if (b.want('windmill-sails') && windmillSails.length) {
    yield* drawPartsSteps(b, windmillSails, { every: 12 });
    yield;
  }

  // 3. Smooth corrugated & tiled gable roofs on big barn, stone barn, farmhouse & windmill cap.
  if (b.want('roof')) {
    for (const r of FARM_ROOF_BOXES) {
      yield* roofSkins(b, r, { courses: courses && r.courses, materials: r.materials, group: 'roof' });
      yield;
    }
  }
}
