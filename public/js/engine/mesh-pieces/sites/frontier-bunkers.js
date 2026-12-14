// Mesh pieces of Ridge Bunkers (frontier, package S-FD):
//   - `obs-tower`: the ridge observation tower's 4 steel legs, 3 ring girders,
//     6 exact 45-degree diagonal cross-braces & roof antenna mast drawn by the
//     lattice rule (`drawPartsSteps`) from `bunkerSteelParts()`;
//   - `radome`: the ridge geodesic radar dome hemisphere drawn by
//     `revolve.drawParts` from `bunkerRevolveParts()`.
//
// Pure data (no three.js): safe for both browser worker and Node tests.

import {
  bunkerRevolveParts, bunkerSteelParts,
} from '../../../../../shared/world/frontier-sites/shapes/bunkers.js';
import { drawPartsSteps } from '../lattice.js';
import { drawParts as drawRevolveParts } from '../revolve.js';

export const ENABLED = true;

export function* addPieces(b, tier) {
  void tier;
  if (b.want('obs-tower')) {
    const parts = bunkerSteelParts();
    if (parts.length) yield* drawPartsSteps(b, parts, { every: 12 });
    yield;
  }
  if (b.want('radome')) {
    drawRevolveParts(b, bunkerRevolveParts(), { courses: false, group: 'radome' });
    yield;
  }
}
