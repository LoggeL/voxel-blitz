// Mesh pieces of Palmera Oasis (redrock):
//   - `windpump`, `bell-iron`, `stalls`: smooth steel/timber work drawn by
//     `lattice.js` from `oasisSteel()` (windpump tower + 12-spoke wheel,
//     mission cross, radar mast, market stall posts — Gate G1 clean);
//   - `mission-bell`: smooth flared bronze mission bell inside the belfry
//     (`revolve.js` `drawParts` from `oasisRevolve()`);
//   - `roof`: smooth hipped terracotta bell-tower roof (`roofs.js`).

import { TERRACOTTA_ROOF } from '../../../../../shared/world/blocks.js';
import {
  BELL_ROOF, oasisRevolve, oasisSteel,
} from '../../../../../shared/world/redrock-sites/shapes/oasis.js';
import { drawPartsSteps } from '../lattice.js';
import { drawParts as drawRevolveParts } from '../revolve.js';
import { roofSkins } from '../roofs.js';

export const ENABLED = true;

const STEEL_GROUPS = Object.freeze([
  ['windpump', 'windpump'],
  ['spireWork', 'bell-iron'],
  ['stalls', 'stalls'],
]);

export function* addPieces(b, tier) {
  const steel = oasisSteel();
  for (const [key, group] of STEEL_GROUPS) {
    if (!b.want(group)) continue;
    const parts = steel[key];
    if (parts?.length) yield* drawPartsSteps(b, parts, { every: 8 });
    yield;
  }

  if (b.want('mission-bell')) {
    drawRevolveParts(b, oasisRevolve(), { courses: false, group: 'mission-bell' });
    yield;
  }

  if (b.want('roof')) {
    yield* roofSkins(b, BELL_ROOF, {
      courses: tier !== 'planes',
      materials: [TERRACOTTA_ROOF],
      group: 'roof',
    });
  }
}
