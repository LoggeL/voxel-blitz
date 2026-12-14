// Mesh pieces of Kessler Works (frontier, package S-FE):
//   - Steelwork (`pipe-rack`, `conveyor`, `catwalk`, `crane`, `flues`, `water-crane`)
//     drawn by the lattice rule (`drawPartsSteps`) from the EXACT same parts lists
//     carved by `shared/world/frontier-sites/shapes/works.js` (`worksSteelParts()`);
//   - Revolved bodies (`cooling`, `chimney`, `stack`, `tank`) drawn by
//     `revolve.drawParts` from `worksRevolveParts()` (hyperbolic cooling tower,
//     twin 78 m soot-brick chimneys, boiler-house stacks & yard gas tanks);
//   - Smelter Hall pitched corrugated steel roof drawn by the roof rule (`roofSkins`).
//
// Pure data (no three.js): safe for both browser worker and Node tests.

import { CORRUGATED_STEEL } from '../../../../../shared/world/blocks.js';
import {
  WORKS_ROOF_BOX, worksRevolveParts, worksSteelParts,
} from '../../../../../shared/world/frontier-sites/shapes/works.js';
import { drawPartsSteps } from '../lattice.js';
import { drawParts as drawRevolveParts } from '../revolve.js';
import { roofSkins } from '../roofs.js';

export const ENABLED = true;

const STEEL_GROUPS = Object.freeze([
  ['pipeRack', ['pipe-rack']],
  ['conveyor', ['conveyor']],
  ['hallSteel', ['catwalk', 'crane']],
  ['flues', ['flues']],
  ['waterCrane', ['water-crane']],
]);

const REVOLVE_GROUPS = Object.freeze(['cooling', 'chimney', 'stack', 'tank']);

export function* addPieces(b, tier) {
  const courses = tier !== 'planes';

  // 1. Disjoint lattice steelwork groups
  const wantAnySteel = STEEL_GROUPS.some(([, groups]) => groups.some((g) => b.want(g)));
  if (wantAnySteel) {
    const steel = worksSteelParts();
    for (const [key, groups] of STEEL_GROUPS) {
      const wanted = groups.filter((g) => b.want(g));
      if (!wanted.length) continue;
      const list = steel[key];
      const parts = wanted.length === groups.length ? list : list.filter((p) => wanted.includes(p.group));
      if (parts.length) yield* drawPartsSteps(b, parts, { every: 8 });
      yield;
    }
  }

  // 2. Smooth revolved cooling tower, twin smokestacks, boiler stacks & gas tanks
  const wantedRev = REVOLVE_GROUPS.filter((g) => b.want(g));
  if (wantedRev.length) {
    const all = worksRevolveParts();
    for (const group of wantedRev) {
      const parts = all.filter((p) => p.group === group);
      if (parts.length) drawRevolveParts(b, parts, { courses: false, group });
      yield;
    }
  }

  // 3. Smooth pitched corrugated steel gable roof of the Smelter Hall
  if (b.want('roof')) {
    yield* roofSkins(b, WORKS_ROOF_BOX, { courses, materials: [CORRUGATED_STEEL], group: 'roof' });
    yield;
  }
}
