// Mesh pieces of Copperhead Mine (redrock), package S-RB of _meta/bldg-study/plan.md:
//   - the steelwork (head frame legs, Warren ring girders, head platform and rail, sheave wheels and posts, back legs,
//     hoist rope, belt gallery) drawn by the lattice rule from the SAME parts list the shape file carves as its
//     collision twin (shared/world/redrock-sites/shapes/mine.js mineParts), so picture and collision agree (gate G1);
//   - the mill's corrugated roof through the roof rule (R1: plane sheets instead of the 0.25 m stair of roofPitch);
//   - the round brick boiler stack through the ring-stack rule (R2), fitted to its shaped cells.
// The winding drum (inside the hoist house) keeps its shaped cells: it lies on its side, the ring-stack rule only
// revolves about a vertical axis.

import { BRICK, CONCRETE, CORRUGATED_STEEL, METAL } from '../../../../../shared/world/blocks.js';
import { MINE_LAYOUT, mineSteel } from '../../../../../shared/world/redrock-sites/shapes/mine.js';
import { drawPartsSteps } from '../lattice.js';
import { roofSkins } from '../roofs.js';
import { ringStacks } from '../revolve.js';

export const ENABLED = true;

const { hoist, mill } = MINE_LAYOUT;
/** The mill roof (shapes/mine.js roofPitch box: eave overhang one cell all round, up to the ridge). */
const MILL_ROOF = Object.freeze({ x0: mill.minX - 1, x1: mill.maxX + 1, z0: mill.minZ - 1, z1: mill.maxZ + 1, y0: mill.eave + 1, y1: mill.eave + 9 });
/** The boiler stack on the hoist house roof (shapes/mine.js boilerStack: 2 x 2 cells, six layers). */
const STACK = Object.freeze({ x0: hoist.maxX - 2, x1: hoist.maxX - 1, z0: hoist.maxZ - 2, z1: hoist.maxZ - 1, y0: hoist.eave + 2, y1: hoist.eave + 7 });

export function* addPieces(b, tier) {
  // The two lists share no cell, so each is drawn on its own (shorter slices for the async build).
  const keys = ['headframe', 'rope', 'conveyor'].filter((key) => b.want(key));
  for (const list of keys.length ? Object.values(mineSteel()) : []) {
    const parts = list.filter((part) => keys.includes(part.group));
    if (parts.length) yield* drawPartsSteps(b, parts, { every: 8 });
    yield;
  }
  if (b.want('roof')) yield* roofSkins(b, MILL_ROOF, { courses: tier !== 'planes', materials: [CORRUGATED_STEEL], group: 'roof' });
  if (b.want('stack')) {
    ringStacks(b, STACK, { ids: [BRICK], mats: [BRICK, CONCRETE, METAL], variant: 'round', group: 'stack', courses: false });
  }
}
